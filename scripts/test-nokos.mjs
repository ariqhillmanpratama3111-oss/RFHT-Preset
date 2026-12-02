// Nokos backend tests: real SQL (node:sqlite stands in for D1) with mocked provider and payment APIs.
import { readFileSync, copyFileSync, mkdtempSync } from "node:fs";
import { createHmac } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let DatabaseSync;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch { console.log("Nokos tests skipped: node:sqlite needs Node 22.5+."); process.exit(0); }
const tmp = mkdtempSync(join(tmpdir(), "rfht-nokos-"));
copyFileSync(join(root, "nokos.js"), join(tmp, "nokos.mjs"));
const { handleNokos, sweepNokos } = await import(pathToFileURL(join(tmp, "nokos.mjs")).href);

const sqlite = new DatabaseSync(":memory:");
sqlite.exec(readFileSync(join(root, "schema.sql"), "utf8"));
sqlite.exec("PRAGMA foreign_keys=ON");
const mk = (sql, args = []) => ({
  sql, bind: (...a) => mk(sql, a),
  first: async () => sqlite.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
  run: async () => ({ meta: { changes: sqlite.prepare(sql).run(...args).changes } })
});
const DB = { prepare: (s) => mk(s), batch: async (list) => { sqlite.exec("BEGIN"); try { const r = []; for (const s of list) r.push(await s.run()); sqlite.exec("COMMIT"); return r; } catch (e) { sqlite.exec("ROLLBACK"); throw e; } } };

let ongoing = []; const log = []; let cancelFails = false, sandboxMode = false, invSeq = 0; const invoices = {}, fpLog = [];
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(url); const m = opts.method || "GET"; log.push(m + " " + u.pathname);
  const ok = (b, s = 200) => new Response(JSON.stringify(b), { status: s });
  if (u.host === "api.sms-virtuals.net") {
    if (opts.headers["x-api-key"] !== "SMSKEY") return ok({ message: "bad key" }, 401);
    if (u.pathname.endsWith("/countries")) return ok({ data: [{ id: "c1", code: "ID", name: "Indonesia", isActive: true }] });
    if (u.pathname.endsWith("/services/list")) return ok({ data: [{ service: { name: "WhatsApp", code: "wa" }, prices: [{ id: "p1", price: 5000, stock: 3 }, { id: "p2", price: 9000, stock: 1 }] }, { service: { name: "Empty", code: "e" }, prices: [{ id: "p3", price: 100, stock: 0 }] }] });
    if (u.pathname.endsWith("/request-single-service")) return ok({ data: { id: "po1", orderDetail: [{ id: "act" + log.length, phoneNumber: "+62812000" + log.length, price: 5000, service: { name: "WhatsApp", code: "wa" }, country: { name: "Indonesia" }, expiredTime: new Date(Date.now() + 20 * 60000).toISOString() }] } });
    if (u.pathname.endsWith("/ongoing-activation")) return ok({ data: ongoing });
    if (u.pathname.includes("/orders/cancel/")) return cancelFails ? ok({ message: "not allowed" }, 400) : new Response(null, { status: 204 });
  }
  if (u.host === "fp.test") {
    if (opts.headers["x-api-key"] !== "force-KEY") return ok({ success: false, code: "BAD_APIKEY", message: "bad" }, 401);
    const body = JSON.parse(opts.body || "{}"); fpLog.push({ path: u.pathname, origin: opts.headers.Origin });
    if (u.pathname === "/api/tools/send") { const total = body.amount + 45; invoices[`INV-${++invSeq}`] = { total, status: "WP" }; return ok({ success: true, invoice_id: `INV-${invSeq}`, amount: body.amount, unique_code: 45, total_amount: total, qris_string: "00020101QRIS" + invSeq, sandbox: sandboxMode, expired_time: new Date(Date.now() + 900000).toISOString() }); }
    const inv = invoices[body.invoice]; if (!inv) return ok({ success: false, code: "NOT_FOUND" }, 404);
    if (u.pathname === "/api/tools/check") return ok({ success: true, invoice_id: body.invoice, status: inv.status, paid: inv.status === "OK", sandbox: sandboxMode, simulated: inv.status === "SIMULATED_PAID", cancelled: inv.status === "CANCELLED", terminal: inv.status !== "WP", total_amount: inv.paidTotal ?? inv.total });
    if (u.pathname === "/api/tools/cancel") { if (inv.status === "OK") return ok({ success: false, code: "ALREADY_PAID" }, 409); inv.status = "CANCELLED"; return ok({ success: true, status: "CANCELLED" }); }
  }
  return ok({}, 404);
};

const env = { DB, SECRET: "s3cret-s3cret", SMSV_API_KEY: "SMSKEY", FORCEPAY_API_KEY: "force-KEY", FORCEPAY_BASE: "https://fp.test/", FORCEPAY_WEBSITE_URL: "https://rfht.test" };
const O = "https://rfht.test";
let cookie = "";
const call = async (path, method = "GET", body, h = {}) => {
  const headers = { "CF-Connecting-IP": h.ip || "9.9.9.9", ...(cookie ? { Cookie: cookie } : {}), ...(method === "POST" && h.origin !== false ? { Origin: O } : {}), ...(h.headers || {}) };
  const res = await handleNokos(new Request(O + path, { method, headers, body: body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body)) }), env, new URL(O + path));
  const sc = res.headers.get("Set-Cookie"); if (sc) cookie = sc.split(";")[0];
  return { status: res.status, body: await res.json() };
};
let fails = 0; const t = (name, cond, extra = "") => { console.log((cond ? "PASS " : "FAIL ") + name + (cond ? "" : " " + extra)); if (!cond) fails++; };
const bal = () => sqlite.prepare("SELECT balance FROM users").get().balance;

let r = await call("/me"); t("me without session = 401", r.status === 401);
r = await call("/register", "POST", { email: "A@B.com", password: "short" }); t("weak password rejected", r.status === 400);
r = await call("/register", "POST", { email: "A@B.com", password: "longenough1" }); t("register ok + cookie", r.status === 201 && cookie.startsWith("rfht_nk="), JSON.stringify(r));
t("password not stored plain", !JSON.stringify(sqlite.prepare("SELECT * FROM users").all()).includes("longenough1"));
r = await call("/register", "POST", { email: "a@b.com", password: "longenough1" }, { ip: "8.8.8.8" }); t("duplicate email 409", r.status === 409, JSON.stringify(r));
r = await call("/me"); t("me ok", r.status === 200 && r.body.user.email === "a@b.com");
const good = cookie; cookie = good.slice(0, -3) + "AAA"; r = await call("/me"); t("tampered cookie rejected", r.status === 401); cookie = good;
r = await call("/login", "POST", { email: "a@b.com", password: "wrong-pass" }, { ip: "7.7.7.7" }); t("login wrong pass 401", r.status === 401);
r = await call("/login", "POST", { email: "a@b.com", password: "longenough1" }, { ip: "7.7.7.7" }); t("login ok", r.status === 200);
r = await call("/logout", "POST", {}); t("logout clears cookie", r.status === 200); cookie = good;
r = await call("/topups", "POST", { amount: 100 }); t("topup below min rejected", r.status === 400);
r = await call("/topups", "POST", { amount: 50000 }, { origin: false }); t("CSRF: POST without Origin = 403", r.status === 403);
r = await call("/topups", "POST", { amount: 50000 }); t("topup created with qris + unique-code total", r.status === 201 && r.body.topup.payment_code && r.body.topup.pay_amount === 50045 && r.body.topup.amount === 50000 && r.body.topup.status === "pending", JSON.stringify(r));
const topupId = r.body.topup.id;
t("sent x-api-key + Origin to gateway", fpLog[0].origin === "https://rfht.test");
r = await call("/topups/" + topupId); t("pending invoice stays pending, no credit", r.body.topup.status === "pending" && bal() === 0);
invoices["INV-1"].status = "OK"; invoices["INV-1"].paidTotal = 50000; r = await call("/topups/" + topupId);
t("paid with WRONG total is not credited", bal() === 0 && r.body.topup.status === "pending", "bal=" + bal());
invoices["INV-1"].paidTotal = 50045; r = await call("/topups/" + topupId); t("paid invoice credits base amount", r.body.topup.status === "paid" && bal() === 50000, "bal=" + bal());
r = await call("/topups/" + topupId); await call("/me"); await sweepNokos(env); t("repeat polling/me/cron never double credit", bal() === 50000);
t("ledger has one topup row", sqlite.prepare("SELECT COUNT(*) n FROM ledger WHERE type='topup'").get().n === 1);
// paid while the page was closed: /me and cron pick it up
r = await call("/topups", "POST", { amount: 20000 }); const t2 = r.body.topup; invoices["INV-2"].status = "OK";
r = await call("/me"); t("closing the tab after paying: /me settles it", r.body.user.balance === 70000, JSON.stringify(r.body));
r = await call("/topups", "POST", { amount: 10000 }); invoices["INV-3"].status = "OK"; await sweepNokos(env); t("cron settles paid top up", bal() === 80000, "bal=" + bal());
// sandbox + simulated must never credit
sandboxMode = true; r = await call("/topups", "POST", { amount: 10000 }); t("sandbox invoice refused and cancelled", r.status === 503 && /Sandbox/.test(r.body.error) && invoices["INV-4"].status === "CANCELLED", JSON.stringify(r)); sandboxMode = false;
r = await call("/topups", "POST", { amount: 10000 }); invoices["INV-5"].status = "SIMULATED_PAID"; r = await call("/topups/" + r.body.topup.id); t("SIMULATED_PAID never credits", bal() === 80000 && r.body.topup.status !== "paid");
r = await call("/topups", "POST", { amount: 10000 }); r = await call("/topups/" + r.body.topup.id + "/cancel", "POST", {}); t("cancel top up", r.status === 200 && r.body.topup.status === "cancelled");
r = await call("/topups", "POST", { amount: 10000 }); const t6 = r.body.topup; invoices["INV-7"].status = "OK"; r = await call("/topups/" + t6.id + "/cancel", "POST", {});
t("cancel after paying credits instead of losing money", r.body.topup.status === "paid" && bal() === 90000, JSON.stringify(r.body) + " bal=" + bal());
r = await call("/topups", "POST", { amount: 10000 }); invoices["INV-8"].status = "EXP"; r = await call("/topups/" + r.body.topup.id); t("expired invoice marked expired", r.body.topup.status === "expired");
const beforeKey = env.FORCEPAY_API_KEY; env.FORCEPAY_API_KEY = "force-WRONG"; r = await call("/topups", "POST", { amount: 10000 }); t("bad gateway key gives clear admin error, no leak", r.status === 502 && /FORCEPAY_API_KEY/.test(r.body.error) && !JSON.stringify(r.body).includes("force-"), JSON.stringify(r)); env.FORCEPAY_API_KEY = beforeKey;
sqlite.prepare("UPDATE users SET balance=50000").run();
r = await call("/catalog/countries"); t("countries", r.body.items?.[0]?.name === "Indonesia");
r = await call("/catalog/services?country_id=c1"); const svc = r.body.items; t("services: skips zero stock, cheapest tier", svc.length === 1 && svc[0].service_country_price_id === "p1", JSON.stringify(r.body));
t("price formula: 5000 units -> Rp12.600", svc[0].price === 12600, String(svc[0].price));
r = await call("/orders", "POST", { service_country_price_id: "../x" }); t("bad price id rejected", r.status === 400);
r = await call("/orders", "POST", { service_country_price_id: "p1" }); t("order created", r.status === 201 && r.body.order.price === 12600 && r.body.order.status === "pending", JSON.stringify(r));
t("balance debited", bal() === 50000 - 12600, "bal=" + bal());
const o1 = r.body.order; const act1 = sqlite.prepare("SELECT activation_id a FROM orders").get().a;
r = await call(`/orders/${o1.id}/cancel`, "POST", {}); t("cancel blocked during cooldown", r.status === 400 && /detik/.test(r.body.error), JSON.stringify(r));
sqlite.prepare("UPDATE orders SET cancel_available_at=0").run();
cancelFails = true; r = await call(`/orders/${o1.id}/cancel`, "POST", {}); t("provider cancel failure keeps money held", r.status === 400 && bal() === 50000 - 12600); cancelFails = false;
r = await call(`/orders/${o1.id}/cancel`, "POST", {}); t("cancel refunds", r.status === 200 && r.body.order.status === "cancelled" && bal() === 50000, "bal=" + bal());
r = await call(`/orders/${o1.id}/cancel`, "POST", {}); t("double cancel rejected, no double refund", r.status === 400 && bal() === 50000);
// OTP success path
r = await call("/orders", "POST", { service_country_price_id: "p1" }); const o2 = r.body.order; const act2 = sqlite.prepare("SELECT activation_id a FROM orders WHERE id=?").get(o2.id).a;
ongoing = [{ id: act2, orderId: "po1", status: 1, orderDetailOtp: [{ otp: "112233" }] }];
r = await call("/orders"); const got = r.body.items.find((x) => x.id === o2.id); t("OTP received -> success", got.status === "success" && got.otp_codes[0] === "112233", JSON.stringify(got));
t("no refund after success", bal() === 50000 - 12600);
// expiry path
ongoing = []; r = await call("/orders", "POST", { service_country_price_id: "p1" }); const o3 = r.body.order;
sqlite.prepare("UPDATE orders SET expires_at=1 WHERE id=?").run(o3.id);
await sweepNokos(env); t("cron sweep refunds expired order", sqlite.prepare("SELECT status,refunded FROM orders WHERE id=?").get(o3.id).status === "expired" && bal() === 50000 - 12600, "bal=" + bal());
await sweepNokos(env); t("sweep idempotent", bal() === 50000 - 12600);
// insufficient balance
sqlite.prepare("UPDATE users SET balance=100").run(); const before = log.filter((l) => l.includes("cancel")).length;
r = await call("/orders", "POST", { service_country_price_id: "p1" }); t("insufficient balance rejected + provider number cancelled", r.status === 400 && /Saldo/.test(r.body.error) && log.filter((l) => l.includes("cancel")).length === before + 1, JSON.stringify(r));
t("no negative balance", sqlite.prepare("SELECT balance FROM users").get().balance === 100);
console.log(fails ? `Nokos tests: ${fails} FAILED` : "Nokos tests passed: auth, session tampering, CSRF, Force Pay polling, wrong-amount/sandbox/simulated never credit, paid-then-closed-tab settlement, pricing, order/cancel/refund, OTP, expiry sweep, insufficient balance.");
process.exit(fails ? 1 : 0);
