// RFHT Nokos: virtual-number reseller.
// Provider: SIOTP (https://siotp.org/api-docs), IDR prices, QRIS deposit on the provider side.
// Payments: Force Pay QRIS (polling only, no webhook). Storage: Cloudflare D1 (binding "DB", see schema.sql).
// Secrets: SIOTP_API_KEY, FORCEPAY_API_KEY, FORCEPAY_BASE, SECRET. Optional: FORCEPAY_WEBSITE_URL. Never expose them to the browser.

const SIOTP_BASE = "https://siotp.org/api/v1";
const COOKIE = "rfht_nk";
const SESSION_MS = 14 * 24 * 3600 * 1000;
const enc = new TextEncoder();

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const J = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });

const num = (value, fallback) => {
  if (value === undefined || value === null || String(value).trim() === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

function config(env) {
  return {
    rate: num(env.NOKOS_COST_PER_UNIT_IDR, 1),         // SIOTP prices are already IDR
    tax: num(env.NOKOS_PROVIDER_TAX_PERCENT, 0),
    markup: num(env.NOKOS_MARKUP_PERCENT, 25),
    fixedFee: num(env.NOKOS_FIXED_FEE, 0),
    minProfit: num(env.NOKOS_MIN_PROFIT, 500),         // price is never below cost + this
    rounding: Math.max(1, Math.floor(num(env.NOKOS_ROUNDING, 100))),
    minTopup: num(env.NOKOS_MIN_TOPUP, 10000),
    maxTopup: num(env.NOKOS_MAX_TOPUP, 5000000),
    cancelCooldownMs: num(env.NOKOS_CANCEL_COOLDOWN_SECONDS, 60) * 1000,
    maxPendingOrders: num(env.NOKOS_MAX_PENDING_ORDERS, 5)
  };
}

// cost = units * rate * (1 + tax); price = max(cost*(1+markup)+fixed, cost+minProfit), rounded up.
function sellPrice(units, c) {
  const cost = Math.max(0, Number(units) || 0) * c.rate * (1 + c.tax / 100);
  const raw = Math.max(cost * (1 + c.markup / 100) + c.fixedFee, cost + c.minProfit);
  return Math.ceil(raw / c.rounding) * c.rounding;
}

// ---------- crypto / session ----------
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
const b64u = (buf) => b64(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");

function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", key, enc.encode(message));
}

async function pbkdf2(password, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return b64(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256));
}

async function makeSession(env, userId) {
  const payload = b64u(enc.encode(JSON.stringify({ u: userId, e: Date.now() + SESSION_MS })));
  return payload + "." + b64u(await hmac(env.SECRET, "nokos|" + payload));
}

async function readSession(env, request) {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(new RegExp("(?:^|;\\s*)" + COOKIE + "=([^;]+)"));
  if (!match) return null;
  const [payload, sig] = match[1].split(".");
  if (!payload || !sig) return null;
  if (!safeEqual(b64u(await hmac(env.SECRET, "nokos|" + payload)), sig)) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(unb64(payload.replace(/-/g, "+").replace(/_/g, "/"))));
    return data && data.u && data.e > Date.now() ? String(data.u) : null;
  } catch { return null; }
}

const sessionCookie = (value, maxAge) => `${COOKIE}=${value}; Path=/api/nokos; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

// ---------- small in-memory helpers (per isolate) ----------
const rateMap = new Map();
function limited(ip, bucket, max, windowMs) {
  const now = Date.now();
  const key = bucket + ":" + ip;
  const entry = rateMap.get(key);
  if (!entry || now - entry.at > entry.windowMs) {
    if (rateMap.size > 5000) for (const [k, v] of rateMap) if (now - v.at > v.windowMs) rateMap.delete(k);
    rateMap.set(key, { at: now, n: 1, windowMs });
    return false;
  }
  entry.n += 1;
  return entry.n > max;
}

const cacheMap = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cacheMap.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = await fn();
  if (cacheMap.size > 300) cacheMap.clear();
  cacheMap.set(key, { at: Date.now(), value });
  return value;
}

// ---------- upstream providers ----------
async function upstream(base, path, { method = "GET", params, body, headers, label, timeoutMs = 20000 }) {
  const url = new URL(base + path);
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, String(v));
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch {
    throw new ApiError(502, label + " tidak dapat dihubungi. Coba lagi sebentar.");
  }
  const raw = await res.text();
  let data = {};
  if (raw) { try { data = JSON.parse(raw); } catch { data = { raw: raw.slice(0, 300) }; } }
  if (res.status >= 400) {
    const msg = data && (data.message || data.error || data.detail);
    const text = typeof msg === "object" && msg ? (msg.message || msg.error) : msg;
    const err = new ApiError(res.status === 401 || res.status === 403 ? 502 : 400, String(text || label + " error (" + res.status + ")").slice(0, 300));
    err.upstream = true;
    err.upstreamStatus = res.status;
    err.upstreamCode = data && (data.error_code || data.code);
    throw err;
  }
  return data;
}

async function siotp(env, method, path, { params, body, idempotencyKey } = {}) {
  if (!env.SIOTP_API_KEY) throw new ApiError(503, "Layanan Nokos belum dikonfigurasi oleh admin.");
  let res;
  try {
    res = await upstream(SIOTP_BASE, path, {
      method, params, body, label: "Provider nomor",
      headers: { "X-API-Key": env.SIOTP_API_KEY, ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}) }
    });
  } catch (e) {
    if (e instanceof ApiError && e.upstream && [401, 403].includes(e.upstreamStatus)) throw new ApiError(502, "API key provider nomor ditolak. Admin perlu memeriksa SIOTP_API_KEY.");
    if (e instanceof ApiError && e.upstream && e.upstreamStatus === 429) throw new ApiError(429, "Provider nomor sedang sibuk. Coba lagi sebentar.");
    throw e;
  }
  if (res && res.success === false) {
    const err = new ApiError(400, String(res.message || "Provider nomor error").slice(0, 200));
    err.upstream = true;
    err.upstreamCode = res.error_code;
    throw err;
  }
  if (res && typeof res === "object" && "data" in res) {
    // POST /orders puts the single order beside "data", not inside it.
    if (res.order && (res.data === null || typeof res.data === "object") && !(res.data && res.data.order)) return { ...(res.data || {}), order: res.order };
    return res.data;
  }
  return res;
}

let lastOrigin = "";
async function forcepay(env, action, body) {
  if (!env.FORCEPAY_API_KEY || !/^https:\/\//.test(env.FORCEPAY_BASE || "")) throw new ApiError(503, "Pembayaran QRIS belum dikonfigurasi oleh admin.");
  const origin = env.FORCEPAY_WEBSITE_URL || lastOrigin;
  const base = env.FORCEPAY_BASE.replace(/\/+$/, "");
  try {
    const data = await upstream(base, "/api/tools/" + action, {
      method: "POST", body, label: "Payment gateway",
      headers: { "x-api-key": env.FORCEPAY_API_KEY, ...(origin ? { Origin: origin } : {}) }
    });
    if (!data || data.success !== true) throw new ApiError(502, "Payment gateway mengembalikan respons tidak valid.");
    return data;
  } catch (e) {
    if (!(e instanceof ApiError) || !e.upstream) throw e;
    const code = e.upstreamCode;
    if (code === "BAD_APIKEY") throw new ApiError(502, "API key Force Pay tidak valid. Admin perlu memeriksa FORCEPAY_API_KEY.");
    if (code === "TOOLS_NOT_CONFIGURED" || code === "TOOLS_ORIGIN_DENIED") throw new ApiError(502, "Domain website belum terdaftar di panel Force Pay (menu API / IP).");
    if (code === "QUOTA_MONTHLY_EXCEEDED") throw new ApiError(503, "Kuota payment gateway bulan ini habis. Hubungi admin.");
    if (e.upstreamStatus === 429) throw new ApiError(429, "Terlalu banyak permintaan ke payment gateway. Coba lagi sebentar.");
    throw e;
  }
}

const asList = (data) => (Array.isArray(data) ? data : (data && Array.isArray(data.data) ? data.data : []));

// ---------- data access ----------
const uuid = () => crypto.randomUUID();
const db = (env) => {
  if (!env.DB) throw new ApiError(503, "Database Nokos belum dikonfigurasi oleh admin.");
  return env.DB;
};

async function userById(env, id) {
  return db(env).prepare("SELECT id, email, balance FROM users WHERE id = ?1").bind(id).first();
}

async function requireUser(env, request) {
  const uid = await readSession(env, request);
  const user = uid ? await userById(env, uid) : null;
  if (!user) throw new ApiError(401, "Silakan masuk terlebih dahulu.");
  return user;
}

const ledgerInsert = (env, type, amount, ref, note, userId) =>
  // Runs only when the previous statement in the same batch changed a row (see changes()).
  db(env).prepare("INSERT INTO ledger (id, user_id, type, amount, ref, note, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE changes() > 0")
    .bind(uuid(), userId, type, amount, ref, note, Date.now());

async function refundOrder(env, order, status, note) {
  const d = db(env);
  await d.batch([
    d.prepare("UPDATE orders SET status = ?1, refunded = 1 WHERE id = ?2 AND refunded = 0 AND status IN ('creating','pending','expired')").bind(status, order.id),
    d.prepare("UPDATE users SET balance = balance + ?1 WHERE id = ?2 AND changes() > 0").bind(order.price, order.user_id),
    ledgerInsert(env, "refund", order.price, order.id, note, order.user_id)
  ]);
  return d.prepare("SELECT * FROM orders WHERE id = ?1").bind(order.id).first();
}

async function creditTopup(env, topup) {
  const d = db(env);
  await d.batch([
    d.prepare("UPDATE topups SET status = 'paid', credited = 1, paid_at = ?1 WHERE id = ?2 AND credited = 0").bind(Date.now(), topup.id),
    d.prepare("UPDATE users SET balance = balance + ?1 WHERE id = ?2 AND changes() > 0").bind(topup.amount, topup.user_id),
    ledgerInsert(env, "topup", topup.amount, topup.id, "Isi saldo " + topup.reference, topup.user_id)
  ]);
}

// ---------- public shapes ----------
function publicOrder(o) {
  let codes = [];
  try { codes = JSON.parse(o.otp_codes || "[]"); } catch { /* keep empty */ }
  return {
    id: o.id, service_name: o.service_name, country_name: o.country_name, phone_number: o.phone_number,
    price: o.price, status: o.status, otp_codes: codes, refunded: !!o.refunded,
    created_at: o.created_at, expires_at: o.expires_at, cancel_available_at: o.cancel_available_at
  };
}

const publicTopup = (t) => ({
  id: t.id, reference: t.reference, amount: t.amount, pay_amount: t.pay_amount, status: t.status,
  payment_code: t.qris, created_at: t.created_at, expires_at: t.expires_at
});

// ---------- catalog (SIOTP is service first: a service has one offer per country) ----------
const asArray = (d, ...keys) => {
  if (Array.isArray(d)) return d;
  for (const k of keys) if (d && Array.isArray(d[k])) return d[k];
  return [];
};

async function serviceList(env) {
  return cached("services", 10 * 60 * 1000, async () => {
    const data = await siotp(env, "GET", "/services");
    return asArray(data, "services", "items", "data")
      .map((x) => ({ id: String(x.id), name: String(x.text || x.name || x.title || "").trim() }))
      .filter((x) => /^\d{1,12}$/.test(x.id) && x.name)
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  });
}

async function offerList(env, c, serviceId) {
  return cached("offers:" + serviceId, 60 * 1000, async () => {
    const data = await siotp(env, "GET", `/services/${serviceId}/countries`);
    return asArray(data, "countries", "offers", "data")
      .filter((o) => o && o.id !== undefined && o.available !== false && o.can_order !== false
        && (o.stock === undefined || o.stock === null || Number(o.stock) > 0) && Number(o.price) > 0)
      .map((o) => ({
        offer_id: String(o.id), country: String(o.name || o.iso || "-"), iso: o.iso || null,
        stock: o.stock ?? null, provider_price: Number(o.price), price: sellPrice(Number(o.price), c)
      }))
      .sort((a, b) => (b.iso === "ID") - (a.iso === "ID") || a.price - b.price)
      .slice(0, 80);
  });
}

// ---------- orders ----------
const FAILED_RE = /^(cancel+ed|expired|failed|refunded|timeout)$/i;
const GRACE_MS = 3 * 60 * 1000;      // wait this long after the provider deadline before forcing a cancel
const GIVE_UP_MS = 15 * 60 * 1000;   // then refund locally anyway: the provider refunds expired numbers itself

const pickOrder = (res) => (res && (res.order || (Array.isArray(res.results) && res.results[0] && res.results[0].order) || (Array.isArray(res.orders) && res.orders[0]) || (Array.isArray(res) && res[0]))) || res || {};

function codesOf(o) {
  const out = [];
  const add = (v) => { if (v !== undefined && v !== null && String(v).trim() && !out.includes(String(v).trim())) out.push(String(v).trim()); };
  for (const m of o.messages || []) add(m && m.code);
  add(o.latest_code);
  if (!out.length && /^(completed|success|received)$/i.test(String(o.status || ""))) {
    for (const m of o.messages || []) { const hit = String((m && m.text) || "").match(/(?<!\d)(\d{4,8})(?!\d)/); if (hit) add(hit[1]); }
  }
  return out;
}

async function createOrder(env, c, user, body) {
  const serviceId = String((body && body.service_id) || "");
  const offerId = String((body && body.offer_id) || "");
  if (!/^\d{1,12}$/.test(serviceId) || !/^\d{1,12}$/.test(offerId)) throw new ApiError(400, "Pilihan layanan tidak valid.");
  const d = db(env);
  const pending = await d.prepare("SELECT COUNT(*) AS n FROM orders WHERE user_id = ?1 AND status IN ('creating','pending')").bind(user.id).first();
  if (pending.n >= c.maxPendingOrders) throw new ApiError(429, "Terlalu banyak pesanan yang masih berjalan. Selesaikan atau batalkan dulu.");

  // The price comes from the provider catalog, never from the browser.
  const offer = (await offerList(env, c, serviceId)).find((o) => o.offer_id === offerId);
  if (!offer) throw new ApiError(400, "Layanan atau negara ini sedang tidak tersedia. Muat ulang daftar.");
  const service = (await serviceList(env)).find((x) => x.id === serviceId);
  const id = uuid();
  const now = Date.now();
  const price = offer.price;

  // 1) Reserve the money first, so a number is never bought for a user who cannot pay.
  const reserve = await d.batch([
    d.prepare("UPDATE users SET balance = balance - ?1 WHERE id = ?2 AND balance >= ?1").bind(price, user.id),
    d.prepare(`INSERT INTO orders (id, user_id, activation_id, phone_number, service_name, service_code, country_name, price, provider_price, status, otp_codes, refunded, created_at, expires_at, provider_expires_at, cancel_available_at)
               SELECT ?1, ?2, '', '', ?3, ?4, ?5, ?6, ?7, 'creating', '[]', 0, ?8, ?9, ?9, ?10 WHERE changes() > 0`)
      .bind(id, user.id, service ? service.name : "Layanan", serviceId, offer.country, price, offer.provider_price, now, now + 120000, now + c.cancelCooldownMs),
    d.prepare("INSERT INTO ledger (id, user_id, type, amount, ref, note, created_at) SELECT ?1, ?2, 'purchase', ?3, ?4, ?5, ?6 WHERE changes() > 0")
      .bind(uuid(), user.id, -price, id, "Beli nomor " + (service ? service.name : "Layanan"), now)
  ]);
  if (!reserve[0].meta.changes) throw new ApiError(400, "Saldo tidak cukup. Isi saldo terlebih dahulu.");

  // 2) Buy the number. The order id doubles as the provider idempotency key, so a retry cannot buy twice.
  let provider;
  try {
    provider = pickOrder(await siotp(env, "POST", "/orders", { body: { service_id: Number(serviceId), country: Number(offerId), quantity: 1 }, idempotencyKey: id }));
  } catch (e) {
    await refundOrder(env, { id, user_id: user.id, price }, "failed", "Refund pesanan gagal");
    if (e instanceof ApiError && [429, 502, 503].includes(e.status)) throw e;
    throw new ApiError(400, "Nomor belum tersedia untuk layanan ini. Saldo tidak terpotong. Coba negara atau layanan lain.");
  }
  const ref = String(provider.order_uuid || provider.id || "");
  const digits = String(provider.number || provider.phone || "").replace(/\D/g, "");
  if (!ref || !digits) {
    await refundOrder(env, { id, user_id: user.id, price }, "failed", "Refund pesanan gagal");
    throw new ApiError(502, "Provider tidak mengembalikan nomor. Saldo tidak terpotong.");
  }
  const remaining = Number(provider.remaining_time);
  const expiresAt = Number.isFinite(remaining) && remaining > 0 ? Date.now() + remaining * 1000 : Date.now() + 20 * 60 * 1000;
  await d.prepare("UPDATE orders SET activation_id = ?1, phone_number = ?2, provider_price = ?3, status = 'pending', expires_at = ?4, provider_expires_at = ?4 WHERE id = ?5 AND status = 'creating'")
    .bind(ref, "+" + digits, Number(provider.price) || offer.provider_price, expiresAt, id).run();
  return publicOrder(await d.prepare("SELECT * FROM orders WHERE id = ?1").bind(id).first());
}

async function refreshOrder(env, order) {
  if (order.status === "creating") {
    return Date.now() - order.created_at > 120000 ? await refundOrder(env, order, "failed", "Refund pesanan gagal diproses") : order;
  }
  if (order.status !== "pending") return order;
  const d = db(env);
  let remote = null;
  try { remote = pickOrder(await cached("ord:" + order.activation_id, 4000, () => siotp(env, "GET", "/orders/" + encodeURIComponent(order.activation_id)))); }
  catch { /* provider unreachable: fall through to the time based rules */ }
  if (remote) {
    const codes = codesOf(remote);
    if (codes.length) {
      await d.prepare("UPDATE orders SET status = 'success', otp_codes = ?1 WHERE id = ?2 AND status = 'pending'").bind(JSON.stringify(codes), order.id).run();
      return await d.prepare("SELECT * FROM orders WHERE id = ?1").bind(order.id).first();
    }
    const st = String(remote.status || "");
    if (FAILED_RE.test(st)) return await refundOrder(env, order, /expired/i.test(st) ? "expired" : "cancelled", "Refund otomatis (" + st + ")");
    if (remote.is_expired === true) return await refundOrder(env, order, "expired", "Refund pesanan kedaluwarsa");
  }
  const now = Date.now();
  if (now >= order.expires_at + GRACE_MS) {
    try { await siotp(env, "POST", `/orders/${encodeURIComponent(order.activation_id)}/cancel`); return await refundOrder(env, order, "expired", "Refund pesanan kedaluwarsa"); }
    catch { if (now >= order.expires_at + GIVE_UP_MS) return await refundOrder(env, order, "expired", "Refund pesanan kedaluwarsa"); }
  }
  return order;
}

async function listOrders(env, user) {
  const { results } = await db(env).prepare("SELECT * FROM orders WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 30").bind(user.id).all();
  const out = [];
  for (const o of results) out.push(publicOrder(["pending", "creating"].includes(o.status) ? await refreshOrder(env, o) : o));
  return out;
}

async function cancelOrder(env, user, orderId) {
  const d = db(env);
  const order = await d.prepare("SELECT * FROM orders WHERE id = ?1 AND user_id = ?2").bind(orderId, user.id).first();
  if (!order) throw new ApiError(404, "Pesanan tidak ditemukan.");
  const fresh = await refreshOrder(env, order);
  if (fresh.status !== "pending") throw new ApiError(400, "Pesanan ini tidak bisa dibatalkan.");
  const wait = fresh.cancel_available_at - Date.now();
  if (wait > 0) throw new ApiError(400, `Pembatalan baru tersedia dalam ${Math.ceil(wait / 1000)} detik.`);
  try { await siotp(env, "POST", `/orders/${encodeURIComponent(fresh.activation_id)}/cancel`); }
  catch (e) {
    if (e instanceof ApiError && e.status === 503) throw e;
    if (e.upstreamCode === "cancel_not_allowed_yet") throw new ApiError(400, "Provider belum mengizinkan pembatalan. Coba lagi beberapa detik lagi.");
    throw new ApiError(400, "Nomor belum bisa dibatalkan sekarang. Saldo kembali otomatis jika OTP tidak masuk sampai waktu habis.");
  }
  return publicOrder(await refundOrder(env, fresh, "cancelled", "Refund pembatalan"));
}

// ---------- top up (Force Pay QRIS) ----------
// Force Pay has no webhook. A payment is settled by polling /api/tools/check from three places:
// the open page, any later /me call, and the cron sweep. crediting is idempotent (credited flag).
const SETTLE_WINDOW_MS = 3 * 3600 * 1000;

function isPaid(remote, topup) {
  return remote.paid === true && remote.status === "OK" && !remote.sandbox && !remote.simulated
    && String(remote.invoice_id) === String(topup.provider_ref)
    && Number(remote.total_amount) === Number(topup.pay_amount);
}

async function settleTopup(env, topup) {
  if (topup.status !== "pending") return topup;
  const d = db(env);
  try {
    const remote = await forcepay(env, "check", { invoice: topup.provider_ref });
    if (remote.paid === true && !isPaid(remote, topup)) {
      console.error("nokos: ignored paid invoice that failed verification", topup.reference);
    } else if (isPaid(remote, topup)) {
      await creditTopup(env, topup);
    } else if (remote.cancelled || remote.status === "CANCELLED") {
      await d.prepare("UPDATE topups SET status = 'cancelled' WHERE id = ?1 AND status = 'pending'").bind(topup.id).run();
    } else if (remote.status === "EXP" || (remote.terminal && !remote.paid)) {
      await d.prepare("UPDATE topups SET status = 'expired' WHERE id = ?1 AND status = 'pending'").bind(topup.id).run();
    }
  } catch { /* keep local state; the next poll or the cron sweep will settle it */ }
  return await d.prepare("SELECT * FROM topups WHERE id = ?1").bind(topup.id).first();
}

async function settleUserTopups(env, userId) {
  const { results } = await db(env).prepare("SELECT * FROM topups WHERE user_id = ?1 AND status = 'pending' AND created_at > ?2 ORDER BY created_at DESC LIMIT 3")
    .bind(userId, Date.now() - SETTLE_WINDOW_MS).all();
  for (const t of results) await settleTopup(env, t);
}

async function createTopup(env, c, user, body) {
  const amount = Math.floor(Number(body && body.amount));
  if (!Number.isFinite(amount) || amount < c.minTopup || amount > c.maxTopup) {
    throw new ApiError(400, `Nominal harus antara Rp${c.minTopup.toLocaleString("id-ID")} dan Rp${c.maxTopup.toLocaleString("id-ID")}.`);
  }
  const d = db(env);
  const open = await d.prepare("SELECT COUNT(*) AS n FROM topups WHERE user_id = ?1 AND status = 'pending' AND expires_at > ?2").bind(user.id, Date.now()).first();
  if (open.n >= 3) throw new ApiError(429, "Masih ada pembayaran yang belum selesai. Batalkan atau tunggu kedaluwarsa.");
  const data = await forcepay(env, "send", { amount });
  if (!data.invoice_id || !data.qris_string || !Number.isFinite(Number(data.total_amount))) throw new ApiError(502, "Payment gateway tidak mengembalikan data pembayaran.");
  if (data.sandbox) {
    try { await forcepay(env, "cancel", { invoice: data.invoice_id }); } catch { /* ignore */ }
    throw new ApiError(503, "Payment gateway masih Mode Sandbox, jadi pembayaran tidak bisa dipakai. Admin perlu mengganti ke Mode Real di panel Force Pay.");
  }
  const id = uuid();
  const now = Date.now();
  const exp = Date.parse(data.expired_time || "");
  await d.prepare(`INSERT INTO topups (id, user_id, reference, amount, pay_amount, provider_ref, qris, status, credited, created_at, expires_at)
                   VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'pending', 0, ?8, ?9)`)
    .bind(id, user.id, String(data.invoice_id), amount, Number(data.total_amount), String(data.invoice_id), String(data.qris_string), now, Number.isFinite(exp) ? exp : now + 15 * 60 * 1000).run();
  return publicTopup(await d.prepare("SELECT * FROM topups WHERE id = ?1").bind(id).first());
}

async function getTopup(env, user, topupId) {
  const topup = await db(env).prepare("SELECT * FROM topups WHERE id = ?1 AND user_id = ?2").bind(topupId, user.id).first();
  if (!topup) throw new ApiError(404, "Pembayaran tidak ditemukan.");
  return publicTopup(await settleTopup(env, topup));
}

async function cancelTopup(env, user, topupId) {
  const d = db(env);
  const topup = await d.prepare("SELECT * FROM topups WHERE id = ?1 AND user_id = ?2").bind(topupId, user.id).first();
  if (!topup) throw new ApiError(404, "Pembayaran tidak ditemukan.");
  if (topup.status !== "pending") return publicTopup(topup);
  try {
    await forcepay(env, "cancel", { invoice: topup.provider_ref });
    await d.prepare("UPDATE topups SET status = 'cancelled' WHERE id = ?1 AND status = 'pending'").bind(topup.id).run();
  } catch (e) {
    if (e instanceof ApiError && e.upstreamCode === "ALREADY_PAID") return publicTopup(await settleTopup(env, topup)); // paid in the meantime: credit it
    throw e instanceof ApiError ? e : new ApiError(502, "Pembayaran belum bisa dibatalkan sekarang.");
  }
  return publicTopup(await d.prepare("SELECT * FROM topups WHERE id = ?1").bind(topup.id).first());
}

// ---------- auth ----------
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

async function register(env, ip, body) {
  if (limited(ip, "reg", 5, 3600 * 1000)) throw new ApiError(429, "Terlalu banyak pendaftaran dari jaringan ini. Coba lagi nanti.");
  const email = String((body && body.email) || "").trim().toLowerCase();
  const password = String((body && body.password) || "");
  if (email.length > 254 || !EMAIL_RE.test(email)) throw new ApiError(400, "Email tidak valid.");
  if (password.length < 8 || password.length > 128) throw new ApiError(400, "Password harus 8 sampai 128 karakter.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt);
  const id = uuid();
  try {
    await db(env).prepare("INSERT INTO users (id, email, pass_hash, salt, balance, created_at) VALUES (?1, ?2, ?3, ?4, 0, ?5)")
      .bind(id, email, hash, b64(salt), Date.now()).run();
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) throw new ApiError(409, "Email sudah terdaftar. Silakan masuk.");
    throw e;
  }
  return { id, email, balance: 0 };
}

async function login(env, ip, body) {
  if (limited(ip, "login", 10, 10 * 60 * 1000)) throw new ApiError(429, "Terlalu banyak percobaan masuk. Coba lagi beberapa menit lagi.");
  const email = String((body && body.email) || "").trim().toLowerCase();
  const password = String((body && body.password) || "").slice(0, 128);
  const row = await db(env).prepare("SELECT id, email, balance, pass_hash, salt FROM users WHERE email = ?1").bind(email).first();
  const salt = row ? unb64(row.salt) : new Uint8Array(16);
  const hash = await pbkdf2(password, salt); // always computed so timing does not reveal whether the email exists
  if (!row || !safeEqual(hash, row.pass_hash)) throw new ApiError(401, "Email atau password salah.");
  return { id: row.id, email: row.email, balance: row.balance };
}

// ---------- router ----------
export async function handleNokos(request, env, url) {
  try {
    if (!env.SECRET) throw new ApiError(503, "Nokos belum dikonfigurasi oleh admin (SECRET).");
    const route = url.pathname.replace(/^\/api\/nokos/, "") || "/";
    const method = request.method;
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const c = config(env);
    if (!lastOrigin && /^https:\/\//.test(url.origin)) lastOrigin = url.origin;

    if (method === "POST") {
      const origin = request.headers.get("Origin");
      if (!origin || origin !== url.origin) throw new ApiError(403, "Origin request tidak valid.");
    }
    const readBody = async () => { try { return await request.json(); } catch { throw new ApiError(400, "Body JSON tidak valid."); } };

    if (route === "/register" && method === "POST") {
      const user = await register(env, ip, await readBody());
      return J({ user }, 201, { "Set-Cookie": sessionCookie(await makeSession(env, user.id), SESSION_MS / 1000) });
    }
    if (route === "/login" && method === "POST") {
      const user = await login(env, ip, await readBody());
      return J({ user }, 200, { "Set-Cookie": sessionCookie(await makeSession(env, user.id), SESSION_MS / 1000) });
    }
    if (route === "/logout" && method === "POST") return J({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });

    const user = await requireUser(env, request);
    if (route === "/me" && method === "GET") {
      await settleUserTopups(env, user.id).catch(() => {}); // pick up payments made right before the page was closed
      return J({ user: await userById(env, user.id) });
    }

    if (route === "/catalog/services" && method === "GET") return J({ items: await serviceList(env) });
    if (route === "/catalog/offers" && method === "GET") {
      const serviceId = url.searchParams.get("service_id") || "";
      if (!/^\d{1,12}$/.test(serviceId)) throw new ApiError(400, "Layanan tidak valid.");
      return J({ items: (await offerList(env, c, serviceId)).map(({ provider_price, ...rest }) => rest) });
    }

    if (route === "/orders" && method === "GET") return J({ items: await listOrders(env, user) });
    if (route === "/orders" && method === "POST") {
      if (limited(ip, "order", 20, 60 * 1000)) throw new ApiError(429, "Terlalu cepat. Tunggu sebentar.");
      return J({ order: await createOrder(env, c, user, await readBody()) }, 201);
    }
    const cancelMatch = route.match(/^\/orders\/([0-9a-f-]{36})\/cancel$/);
    if (cancelMatch && method === "POST") return J({ order: await cancelOrder(env, user, cancelMatch[1]) });

    if (route === "/topups" && method === "POST") {
      if (limited(ip, "topup", 10, 3600 * 1000)) throw new ApiError(429, "Terlalu banyak pembuatan QRIS. Coba lagi nanti.");
      return J({ topup: await createTopup(env, c, user, await readBody()) }, 201);
    }
    const topupCancel = route.match(/^\/topups\/([0-9a-f-]{36})\/cancel$/);
    if (topupCancel && method === "POST") return J({ topup: await cancelTopup(env, user, topupCancel[1]) });
    const topupMatch = route.match(/^\/topups\/([0-9a-f-]{36})$/);
    if (topupMatch && method === "GET") return J({ topup: await getTopup(env, user, topupMatch[1]) });

    if (route === "/ledger" && method === "GET") {
      const { results } = await db(env).prepare("SELECT type, amount, note, created_at FROM ledger WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 50").bind(user.id).all();
      return J({ items: results });
    }
    return J({ error: "Route Nokos tidak ditemukan." }, 404);
  } catch (e) {
    if (e instanceof ApiError) return J({ error: e.message }, e.status);
    console.error("nokos error", e && e.message);
    return J({ error: "Terjadi kesalahan pada server." }, 500);
  }
}

// Cron: settle pending orders and top ups even if the user closed the page.
export async function sweepNokos(env) {
  if (!env.DB) return;
  if (env.FORCEPAY_API_KEY) {
    const { results } = await env.DB.prepare("SELECT * FROM topups WHERE status = 'pending' AND created_at > ?1 ORDER BY created_at LIMIT 50").bind(Date.now() - SETTLE_WINDOW_MS).all();
    for (const topup of results) { try { await settleTopup(env, topup); } catch (e) { console.error("nokos topup sweep", e && e.message); } }
  }
  if (!env.SIOTP_API_KEY) return;
  const { results } = await env.DB.prepare("SELECT * FROM orders WHERE status IN ('creating','pending') AND expires_at <= ?1 ORDER BY expires_at LIMIT 25").bind(Date.now()).all();
  for (const order of results) {
    try { await refreshOrder(env, order); } catch (e) { console.error("nokos sweep", e && e.message); }
  }
}
