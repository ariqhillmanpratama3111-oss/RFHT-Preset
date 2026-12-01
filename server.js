// Alight Motion Preset Finder
// Runtime: Node.js 18+ (uses built-in fetch). No npm packages needed.
// Run:  node server.js   ->  http://localhost:3000

const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

// Alight Motion share links come in a few shapes.
const ALIGHT_HOSTS = new Set(["alight.link", "alightcreative.com", "alightmotion.com", "alightmotion.app.link"]);
const FILE_SHARE_HOSTS = new Set(["drive.google.com", "docs.google.com", "1drv.ms", "onedrive.live.com", "dropbox.com", "mediafire.com", "mega.nz", "gofile.io", "pixeldrain.com", "catbox.moe", "github.com", "raw.githubusercontent.com"]);
const SHORT_LINK_HOSTS = new Set(["bit.ly", "tinyurl.com", "t.ly", "s.id", "cutt.ly", "linktr.ee"]);
const BIO_LINK_HOSTS = new Set(["linktr.ee", "beacons.ai", "bio.site", "lynk.id", "taplink.cc", "solo.to", "campsite.bio", "linkr.bio", "stan.store", "msha.ke", "hoo.be", "sociabuzz.com", "bit.ly", "tinyurl.com", "t.ly", "s.id", "cutt.ly"]);

// ---------- helpers ----------

function isTikTokUrl(raw) {
  try {
    const u = new URL(raw);
    return (
      (u.protocol === "https:" || u.protocol === "http:") &&
      /(^|\.)tiktok\.com$/i.test(u.hostname)
    );
  } catch {
    return false;
  }
}

function normalizeLinkText(value) {
  return String(value || "")
    .replace(/\\u002f/gi, "/").replace(/\\u003a/gi, ":").replace(/\\u0026/gi, "&")
    .replace(/\\\//g, "/").replace(/&amp;/gi, "&")
    .replace(/&#x2f;|&#47;/gi, "/").replace(/&#x3a;|&#58;/gi, ":")
    .replace(/%3a/gi, ":").replace(/%2f/gi, "/");
}

function cleanHttpUrl(raw) {
  let value = String(raw || "").trim().replace(/[),.;!?]+$/g, "").replace(/[\]}]+$/g, "");
  if (/^www\./i.test(value) || /^(?:alight\.link|alightcreative\.com|alightmotion\.com|alightmotion\.app\.link|drive\.google\.com|docs\.google\.com|1drv\.ms|onedrive\.live\.com|dropbox\.com|mediafire\.com|mega\.nz|gofile\.io|pixeldrain\.com|catbox\.moe|github\.com|raw\.githubusercontent\.com|bit\.ly|tinyurl\.com|t\.ly|s\.id|cutt\.ly|linktr\.ee)\//i.test(value)) value = "https://" + value;
  try { const u = new URL(value); if (!["http:", "https:"].includes(u.protocol) || !u.hostname || u.username || u.password) return ""; return u.href; }
  catch { return ""; }
}

function isPresetCandidate(raw, context = "") {
  const clean = cleanHttpUrl(raw); if (!clean) return false;
  let u; try { u = new URL(clean); } catch { return false; }
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const path = (u.pathname + u.search).toLowerCase();
  const signal = /\b(preset|xml|alight\s*motion|alightmotion|am\s*preset)\b/i.test(context);
  if (ALIGHT_HOSTS.has(host) || [...ALIGHT_HOSTS].some((h) => host.endsWith("." + h))) return true;
  if (/\.xml(?:$|[?#])/i.test(path) || /%2exml/i.test(path)) return true;
  if (FILE_SHARE_HOSTS.has(host) && signal) return true;
  if (SHORT_LINK_HOSTS.has(host) && signal) return true;
  return false;
}

function findPresetLinks(text) {
  const clean = normalizeLinkText(text);
  const matches = [...clean.matchAll(/https?:\/\/[^\s"'<>\\]+|\bwww\.[^\s"'<>\\]+|\b(?:alight\.link|alightcreative\.com|alightmotion\.com|alightmotion\.app\.link|drive\.google\.com|docs\.google\.com|1drv\.ms|onedrive\.live\.com|dropbox\.com|mediafire\.com|mega\.nz|gofile\.io|pixeldrain\.com|catbox\.moe|github\.com|raw\.githubusercontent\.com|bit\.ly|tinyurl\.com|t\.ly|s\.id|cutt\.ly|linktr\.ee)\/[^\s"'<>\\]*/gi)];
  const found = [];
  for (const match of matches) {
    const url = cleanHttpUrl(match[0]);
    const context = clean.slice(Math.max(0, match.index - 220), Math.min(clean.length, match.index + match[0].length + 160));
    if (url && isPresetCandidate(url, context) && !found.includes(url)) found.push(url);
  }
  return found;
}

function isTrustedBioLink(raw) {
  const clean = cleanHttpUrl(raw); if (!clean) return false;
  try { const u = new URL(clean), host = u.hostname.toLowerCase().replace(/^www\./, ""); return u.protocol === "https:" && (BIO_LINK_HOSTS.has(host) || [...BIO_LINK_HOSTS].some((h) => host.endsWith("." + h))); }
  catch { return false; }
}

async function fetchText(url, timeoutMs = 12000) {
  const res = await fetch(url, {
    redirect: "follow",
    headers: { "User-Agent": UA, "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { text: await res.text(), finalUrl: res.url, ok: res.ok, status: res.status };
}

function readRehydration(html) {
  const m = html.match(
    /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/
  );
  if (!m) return null;
  try {
    const data = JSON.parse(m[1]);
    const item =
      data?.__DEFAULT_SCOPE__?.["webapp.video-detail"]?.itemInfo?.itemStruct;
    return item || null;
  } catch {
    return null;
  }
}

function readProfileInfo(html) {
  const m = String(html || "").match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/i);
  if (m) {
    try {
      const data = JSON.parse(m[1]);
      const userInfo = data?.__DEFAULT_SCOPE__?.["webapp.user-detail"]?.userInfo;
      const user = userInfo?.user || userInfo?.userInfo?.user;
      if (user) return { signature: user.signature || "", bioLink: user.bioLink?.link || user.bioLink?.url || "", author: user.uniqueId || "" };
    } catch { /* try older page schema */ }
  }
  const old = String(html || "").match(/<script id="SIGI_STATE"[^>]*>([\s\S]*?)<\/script>/i);
  if (old) {
    try { const state = JSON.parse(old[1]); const user = Object.values(state.UserModule?.users || {})[0]; if (user) return { signature: user.signature || "", bioLink: user.bioLink?.link || "", author: user.uniqueId || "" }; }
    catch { /* ignore older schema */ }
  }
  return null;
}

// ---------- comments ----------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Returns comment text across common TikTok/TikWM response shapes.
function collectCommentTexts(payload) {
  const texts = [], seen = new Set(), visited = new WeakSet();
  const walk = (node, depth = 0) => {
    if (!node || depth > 7 || typeof node !== "object" || visited.has(node)) return;
    visited.add(node);
    if (Array.isArray(node)) { for (const child of node) walk(child, depth + 1); return; }
    const value = String(node.text ?? node.content ?? node.comment_text ?? node.commentText ?? "").replace(/\s+/g, " ").trim();
    if (value && !seen.has(value)) { seen.add(value); texts.push(value); }
    for (const [key, child] of Object.entries(node)) if (/comments?|comment_list|reply|replies|data|items|list/i.test(key)) walk(child, depth + 1);
  };
  walk(payload);
  return texts;
}

async function fetchComments(videoId, videoUrl) {
  if (videoId) {
    try {
      const result = await fetchText(`https://www.tiktok.com/api/comment/list/?aid=1988&aweme_id=${videoId}&count=50&cursor=0`, 6500);
      const texts = collectCommentTexts(JSON.parse(result.text));
      if (texts.length) return { texts, via: "TikTok", pages: 1 };
    } catch { /* use public fallback */ }
  }
  const texts = [];
  let cursor = "0", pages = 0;
  for (let page = 0; page < 3; page++) {
    try {
      const endpoint = `https://www.tikwm.com/api/comment/list/?url=${encodeURIComponent(videoUrl)}&count=50&cursor=${encodeURIComponent(cursor)}`;
      const result = await fetchText(endpoint, 7000);
      const payload = JSON.parse(result.text);
      texts.push(...collectCommentTexts(payload));
      pages++;
      const data = payload?.data || payload;
      const more = !!(data?.hasMore || data?.has_more);
      const next = data?.cursor ?? data?.next_cursor;
      if (!more || next == null || String(next) === cursor) break;
      cursor = String(next);
    } catch { break; }
    if (page < 2) await sleep(250);
  }
  return { texts: [...new Set(texts)], via: texts.length ? "TikWM" : "tidak tersedia", pages };
}

// ---------- core lookup ----------

async function lookup(inputUrl) {
  if (!isTikTokUrl(inputUrl)) return { status: 400, body: { error: "Tempel link video TikTok publik yang valid (tiktok.com)." } };
  const sources = [], relatedLinks = [];
  const meta = { author: "", caption: "", bioLink: "" };
  let finalUrl = inputUrl, item = null;
  try {
    const page = await fetchText(inputUrl, 10000);
    finalUrl = page.finalUrl || inputUrl;
    item = readRehydration(page.text);
    if (item) {
      meta.author = item.author?.uniqueId || "";
      meta.caption = item.desc || "";
      meta.bioLink = item.author?.bioLink?.link || item.author?.bioLink?.url || item.author?.bio_link || "";
      sources.push({ where: "caption", text: meta.caption });
      sources.push({ where: "bio kreator", text: item.author?.signature || "" });
      if (meta.bioLink) sources.push({ where: "tautan bio kreator", text: meta.bioLink });
    } else if (page.ok) sources.push({ where: "halaman video", text: page.text });
  } catch { /* try oEmbed/profile fallback */ }

  if (!meta.caption || !meta.author) {
    try {
      const embed = await fetchText("https://www.tiktok.com/oembed?url=" + encodeURIComponent(inputUrl), 7000);
      const o = JSON.parse(embed.text);
      if (!meta.caption && o.title) meta.caption = o.title;
      if (!meta.author && o.author_unique_id) meta.author = o.author_unique_id;
      if (o.title) sources.push({ where: "caption (oEmbed)", text: o.title });
    } catch { /* optional */ }
  }

  if (meta.author && (!meta.bioLink || !item?.author?.signature)) {
    try {
      const profile = await fetchText("https://www.tiktok.com/@" + encodeURIComponent(meta.author), 7000);
      const info = readProfileInfo(profile.text);
      if (info) {
        if (!meta.bioLink && info.bioLink) meta.bioLink = info.bioLink;
        if (info.signature) sources.push({ where: "bio kreator", text: info.signature });
        if (info.bioLink) sources.push({ where: "tautan bio kreator", text: info.bioLink });
      }
    } catch { /* TikTok profile can be restricted */ }
  }

  if (!sources.length && !meta.author) return { status: 502, body: { error: "Video publik tidak bisa dibaca saat ini. TikTok mungkin membatasi halaman atau meminta verifikasi." } };
  const videoId = (finalUrl.match(/\/video\/(\d+)/) || (inputUrl.match(/\/video\/(\d+)/) || []))[1];
  const commentResult = await fetchComments(videoId, finalUrl || inputUrl);
  for (const text of commentResult.texts) sources.push({ where: "komentar", text });

  const found = new Map();
  for (const source of sources) for (const url of findPresetLinks(source.text)) if (!found.has(url)) found.set(url, source.where);

  if (meta.bioLink) {
    const bioUrl = cleanHttpUrl(meta.bioLink);
    if (bioUrl && !isPresetCandidate(bioUrl, "")) relatedLinks.push({ url: bioUrl, where: "bio kreator", type: "profile-source" });
    if (bioUrl && isTrustedBioLink(bioUrl)) {
      try {
        const bioPage = await fetchText(bioUrl, 7500);
        const finalBio = cleanHttpUrl(bioPage.finalUrl || bioUrl);
        if (bioPage.ok && finalBio && (isTrustedBioLink(finalBio) || isPresetCandidate(finalBio, ""))) {
          sources.push({ where: "halaman bio kreator", text: bioPage.text });
          for (const url of findPresetLinks(bioPage.text)) if (!found.has(url)) found.set(url, "halaman bio kreator");
        }
      } catch { /* keep bio URL as a lead */ }
    }
  }

  return { status: 200, body: {
    links: [...found].map(([url, where]) => ({ url, where, type: /\.xml(?:$|[?#])/i.test(url) ? "xml" : "preset" })),
    relatedLinks,
    author: meta.author || null,
    caption: meta.caption || "",
    videoUrl: finalUrl || inputUrl,
    comments: { count: commentResult.texts.length, source: commentResult.via, pages: commentResult.pages },
    sourcesChecked: [...new Set(sources.map((source) => source.where))],
  } };
}

// Song/lyrics search for local preview mode. SERPER_API_KEY is read from the process environment.
function buildSongSearchQueries(q, artist, mode) {
  const phrase = q.replace(/["']/g, " ").replace(/\s+/g, " ").trim();
  const performer = artist.replace(/["']/g, " ").replace(/\s+/g, " ").trim();
  const extra = performer ? ` "${performer}"` : "";
  return mode === "lyrics" ? [
    `"${phrase}"${extra} "Alight Motion" preset`, `"${phrase}"${extra} "AM preset" XML`,
    `${phrase}${extra} TikTok edit preset alight link`, `"${phrase}"${extra} "preset Alight Motion" download`,
  ] : [
    `"${phrase}"${extra} "Alight Motion" preset`, `"${phrase}"${extra} TikTok AM edit preset XML`,
    `${phrase}${extra} "alight.link" OR "preset XML"`, `${phrase}${extra} Alight Motion preset download`,
  ];
}

function tiktokVideoFromUrl(raw) {
  try { const u = new URL(raw); if (!/(^|\.)tiktok\.com$/i.test(u.hostname)) return null; const m = u.pathname.match(/^\/@([^/]+)\/video\/(\d+)/i); return m ? { id: m[2], author: decodeURIComponent(m[1]), url: `https://www.tiktok.com/@${m[1]}/video/${m[2]}` } : null; }
  catch { return null; }
}

async function serperSearch(query, count = 10) {
  const key = String(process.env.SERPER_API_KEY || "").trim(); if (!key) return [];
  try {
    const response = await fetch("https://google.serper.dev/search", { method: "POST", headers: { "X-API-KEY": key, "Content-Type": "application/json" }, body: JSON.stringify({ q: query, gl: "id", hl: "id", num: count }), signal: AbortSignal.timeout(10000) });
    const data = await response.json().catch(() => null); return Array.isArray(data?.organic) ? data.organic : [];
  } catch { return []; }
}

async function handleSearch(u) {
  const q = (u.searchParams.get("q") || "").trim().slice(0, 120), artist = (u.searchParams.get("artist") || "").trim().slice(0, 80), mode = u.searchParams.get("mode") === "lyrics" ? "lyrics" : "title";
  if (q.length < 2) return { status: 400, body: { error: "Masukkan judul lagu atau potongan lirik terlebih dahulu." } };
  if (!process.env.SERPER_API_KEY) return { status: 503, body: { error: "Pencarian lagu lokal membutuhkan SERPER_API_KEY pada environment server. Untuk website live, gunakan secret SERPER_API_KEY di Cloudflare Worker." } };
  const queries = buildSongSearchQueries(q, artist, mode);
  const organic = (await Promise.all(queries.map((query) => serperSearch(query, 10)))).flat();
  const links = new Map(), pages = new Map(), candidates = new Map();
  const terms = `${q} ${artist}`.toLowerCase().split(/[^a-z0-9]+/i).filter((x) => x.length > 2);
  const phrase = q.toLowerCase().replace(/["']/g, " ").replace(/\s+/g, " ").trim();
  for (const result of organic) {
    const title = String(result.title || "").slice(0, 180), snippet = String(result.snippet || "").slice(0, 400), searchable = `${title} ${snippet}`.toLowerCase();
    const text = `${title} ${snippet} ${result.link || ""}`;
    const signal = /alight\s*motion|alightmotion|\bpreset\b|\bxml\b|am\s*edit/i.test(searchable);
    for (const url of findPresetLinks(text)) if (!links.has(url)) links.set(url, { url, where: "hasil pencarian web", type: /\.xml(?:$|[?#])/i.test(url) ? "xml" : "preset", title });
    const resultUrl = cleanHttpUrl(result.link || "");
    if (resultUrl && signal && !isTikTokUrl(resultUrl) && !pages.has(resultUrl)) pages.set(resultUrl, { url: resultUrl, title, snippet });
    const video = tiktokVideoFromUrl(result.link || "");
    if (!video) continue;
    const matched = terms.filter((term) => searchable.includes(term)).length;
    const score = matched * 2 + (phrase && searchable.includes(phrase) ? 4 : 0) + (signal ? 5 : 0);
    if (score >= 3 && (!candidates.has(video.id) || candidates.get(video.id).score < score)) candidates.set(video.id, { ...video, score });
  }
  const videos = (await Promise.all([...candidates.values()].sort((a,b)=>b.score-a.score).slice(0,6).map(async (candidate) => {
    const result = await lookup(candidate.url);
    if (result.status !== 200 || !result.body.links?.length) return null;
    for (const link of result.body.links) if (!links.has(link.url)) links.set(link.url, { ...link, sourceVideo: result.body.videoUrl, author: result.body.author });
    return { id: candidate.id, author: result.body.author || candidate.author, caption: result.body.caption || "", url: result.body.videoUrl || candidate.url, links: result.body.links, relatedLinks: result.body.relatedLinks || [] };
  }))).filter(Boolean);
  return { status: 200, body: { query: { text: q, artist: artist || null, mode }, queriesUsed: queries, links: [...links.values()], videos, sources: [...pages.values()].slice(0,8), checkedVideos: candidates.size, matchedVideos: videos.length, message: links.size ? `Ditemukan ${links.size} tautan preset/XML dari sumber publik yang diperiksa.` : pages.size ? "Belum ada link preset langsung. Ada halaman publik terkait untuk diperiksa sebagai petunjuk." : "Belum ditemukan tautan preset/XML yang bisa diverifikasi." } };
}

// ---------- tiny rate limit (per IP, 20 req/min) ----------
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > 20;
}

// ---------- server ----------

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://localhost");

  if (u.pathname === "/api/find" || u.pathname === "/api/search") {
    const ip = req.socket.remoteAddress || "x";
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    if (limited(ip)) {
      res.statusCode = 429;
      return res.end(JSON.stringify({ error: "Terlalu banyak permintaan. Tunggu semenit." }));
    }
    try {
      const out = u.pathname === "/api/find"
        ? await lookup((u.searchParams.get("url") || "").trim())
        : await handleSearch(u);
      res.statusCode = out.status;
      return res.end(JSON.stringify(out.body));
    } catch {
      res.statusCode = 500;
      return res.end(JSON.stringify({ error: "Terjadi kesalahan. Coba lagi." }));
    }
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(PAGE);
});

server.listen(PORT, () => console.log(`RFHT running on http://localhost:${PORT}`));

// ---------- front end ----------

const PAGE = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
