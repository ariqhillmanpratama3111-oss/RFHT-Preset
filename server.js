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
const PRESET_RE =
  /https?:\/\/(?:www\.)?(?:alight\.link|alightcreative\.com\/am\/share|alightmotion\.com|alightmotion\.app\.link)[^\s"'<>\\)\]]*/gi;
const XML_RE = /https?:\/\/[^\s"'<>\\)\]]+?\.xml(?:\?[^\s"'<>\\)\]]*)?/gi;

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

function findPresetLinks(text) {
  if (!text) return [];
  const clean = String(text).replace(/\\u002F/gi, "/").replace(/\\\//g, "/");
  const found = [
    ...(clean.match(PRESET_RE) || []),
    ...(clean.match(XML_RE) || []),
  ].map((l) => l.replace(/[.,;:!?]+$/, ""));
  return [...new Set(found)];
}

async function fetchText(url) {
  const res = await fetch(url, {
    redirect: "follow", // handles vm.tiktok.com / vt.tiktok.com short links
    headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
    signal: AbortSignal.timeout(12000),
  });
  return { text: await res.text(), finalUrl: res.url, ok: res.ok };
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

// ---------- comments ----------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Returns an array of comment texts (top-level + replies when available).
async function fetchComments(videoId, videoUrl) {
  const texts = [];

  // 1) TikTok's own web endpoint. Works only sometimes: TikTok may demand signed params.
  if (videoId) {
    try {
      const { text } = await fetchText(
        `https://www.tiktok.com/api/comment/list/?aid=1988&aweme_id=${videoId}&count=50&cursor=0`
      );
      const d = JSON.parse(text);
      for (const c of d.comments || []) {
        texts.push(c.text);
        for (const r of c.reply_comment || []) texts.push(r.text);
      }
    } catch {
      /* fall through */
    }
  }
  if (texts.length) return texts;

  // 2) Fallback: tikwm.com public API, up to 3 pages (~150 comments), 1 req/sec.
  let cursor = 0;
  for (let i = 0; i < 3; i++) {
    try {
      const { text } = await fetchText(
        `https://www.tikwm.com/api/comment/list/?url=${encodeURIComponent(videoUrl)}&count=50&cursor=${cursor}`
      );
      const d = JSON.parse(text);
      for (const c of d?.data?.comments || []) texts.push(c.text);
      if (!d?.data?.hasMore) break;
      cursor = d.data.cursor;
    } catch {
      break;
    }
    await sleep(1100);
  }
  return texts;
}

// ---------- core lookup ----------

async function lookup(inputUrl) {
  if (!isTikTokUrl(inputUrl)) {
    return { status: 400, body: { error: "Tempel link video TikTok yang valid (tiktok.com)." } };
  }

  const sources = []; // {where, text}
  let meta = {};
  let finalUrl = inputUrl;

  // 1) The video page itself: caption + creator bio live in embedded JSON.
  try {
    const page = await fetchText(inputUrl);
    finalUrl = page.finalUrl || inputUrl;
    const item = readRehydration(page.text);
    if (item) {
      meta = {
        author: item.author?.uniqueId || "",
        caption: item.desc || "",
      };
      sources.push({ where: "caption", text: item.desc });
      sources.push({ where: "bio kreator", text: item.author?.signature });
    }
    // Fallback: scan the raw HTML in case the JSON shape changes.
    sources.push({ where: "page", text: page.text });
  } catch {
    /* fall through to oEmbed */
  }

  // 2) oEmbed: lightweight and stable, returns the caption as "title".
  try {
    const { text } = await fetchText(
      "https://www.tiktok.com/oembed?url=" + encodeURIComponent(inputUrl)
    );
    const o = JSON.parse(text);
    if (!meta.caption && o.title) meta.caption = o.title;
    if (!meta.author && o.author_unique_id) meta.author = o.author_unique_id;
    sources.push({ where: "caption", text: o.title });
  } catch {
    /* ignore */
  }

  if (!sources.length) {
    return {
      status: 502,
      body: { error: "Video tidak bisa dijangkau. Periksa linknya lalu coba lagi." },
    };
  }

  // Comments: caption and bio were pushed first, so they win the label if a link repeats.
  const videoId = (finalUrl.match(/\/video\/(\d+)/) || [])[1];
  const comments = await fetchComments(videoId, finalUrl);
  for (const c of comments) sources.push({ where: "komentar", text: c });

  // Collect, label by first place found, dedupe.
  const seen = new Map();
  for (const s of sources) {
    for (const link of findPresetLinks(s.text)) {
      if (!seen.has(link)) seen.set(link, s.where === "page" ? "halaman video" : s.where);
    }
  }

  const links = [...seen].map(([url, where]) => ({ url, where }));
  return { status: 200, body: { links, author: meta.author || null, caption: meta.caption || "" } };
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

  if (u.pathname === "/api/find") {
    const ip = req.socket.remoteAddress || "x";
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    if (limited(ip)) {
      res.statusCode = 429;
      return res.end(JSON.stringify({ error: "Terlalu banyak permintaan. Tunggu semenit." }));
    }
    try {
      const out = await lookup((u.searchParams.get("url") || "").trim());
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
