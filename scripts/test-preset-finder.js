const fs = require('fs');
const vm = require('vm');
const path = require('path');

const root = path.resolve(__dirname, '..');
let source = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
if (!source.includes('export default {')) throw new Error('Worker default export not found.');
source = source.replace('export default {', 'const workerExport = {');
source += `\nglobalThis.__finderTest = {
  normalizeLinkText, cleanHttpUrl, isPresetCandidate, findPresetLinks, linkType,
  isTrustedBioLink, collectCommentTexts, buildSongSearchQueries, tiktokVideoFromUrl,
  setSearchKey(value) { SERPER_KEY = value; },
  search(params) { return handleSearch({ searchParams: new URLSearchParams(params) }); },
  find(input) { return lookup(input); }
};\n`;

const context = {
  URL, URLSearchParams, AbortSignal, Response, Request, Headers,
  TextEncoder, TextDecoder, fetch, crypto: require('crypto').webcrypto,
  setTimeout, clearTimeout, console,
};
vm.runInNewContext(source, context, { filename: 'worker.js' });
const api = context.__finderTest;
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const list = (value) => Array.from(value);

const alight = api.findPresetLinks('Preset Alight Motion: https://alight.link/AbCd123');
assert(alight.length === 1 && alight[0].includes('alight.link/AbCd123'), 'Alight share link should be found.');

const drive = api.findPresetLinks('Link preset XML Google Drive: https://drive.google.com/file/d/abc123/view');
assert(drive.length === 1 && drive[0].includes('drive.google.com'), 'Context-labelled Drive preset should be found.');

const distantContext = api.findPresetLinks('preset ini dibagikan: ' + 'detail '.repeat(24) + 'https://drive.google.com/file/d/distant123/view');
assert(distantContext.length === 1, 'Preset context earlier in a long caption/comment should remain associated with the URL.');

const xml = api.findPresetLinks('Download file: https://cdn.example.org/preset-01.xml?download=1');
assert(xml.length === 1 && api.linkType(xml[0]) === 'xml', 'XML file URL should be found and typed.');

const encoded = api.findPresetLinks('Link preset: https:\\/\\/alight.link\\/encoded-01');
assert(encoded.length === 1 && encoded[0].includes('alight.link/encoded-01'), 'JSON-escaped Alight URL should be normalized.');

const unrelated = api.findPresetLinks('Alight Motion preset video: https://www.tiktok.com/@someone/video/1234567890123');
assert(unrelated.length === 0, 'TikTok video URL must not be mistaken for a preset URL.');

const bareDomain = api.findPresetLinks('preset ada di komentar: alight.link/bare-456');
assert(bareDomain.length === 1 && bareDomain[0].includes('alight.link/bare-456'), 'Bare Alight share domains should be normalized.');

const comments = api.collectCommentTexts({ data: { comments: [
  { text: 'Preset link in comment', reply_comment: [{ text: 'https://alight.link/reply' }] },
  { content: 'XML link in another comment' },
] } });
assert(comments.length === 3 && comments.some((x) => x.includes('reply')), 'Nested TikWM/TikTok comments and replies should be collected.');

assert(api.isTrustedBioLink('https://linktr.ee/creator'), 'Known bio-link provider should be allowed.');
assert(!api.isTrustedBioLink('https://unknown-example.invalid/path'), 'Arbitrary bio host should not be fetched.');

const titleQueries = list(api.buildSongSearchQueries('Evaluasi', 'Hindia', 'title'));
const lyricQueries = list(api.buildSongSearchQueries('berjalan tanpa tujuan', 'Hindia', 'lyrics'));
assert(titleQueries.length >= 4 && titleQueries.every((q) => q.includes('Hindia')), 'Title search should expand into artist-aware queries.');
assert(lyricQueries.length >= 4 && lyricQueries.some((q) => q.includes('berjalan tanpa tujuan')), 'Lyrics search should use the supplied lyric phrase.');

const video = api.tiktokVideoFromUrl('https://www.tiktok.com/@creator/video/1234567890123456789');
assert(video && video.id === '1234567890123456789' && video.author === 'creator', 'TikTok video candidates should be parsed.');
assert(api.tiktokVideoFromUrl('https://example.com/not-tiktok') === null, 'Non-TikTok pages must not enter TikTok inspection.');

async function integrationTests() {
  // Simulate a public TikTok page, a comment fallback, and a public link-in-bio page.
  const item = {
    id: "1234567890123456789",
    desc: "Preset video demo",
    author: { uniqueId: "creator", signature: "Preset and XML in profile", bioLink: { link: "https://linktr.ee/creator" } },
    stats: { playCount: 1200 },
    video: { cover: "https://example.test/cover.jpg" }
  };
  const pageHtml = `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">${JSON.stringify({ __DEFAULT_SCOPE__: { "webapp.video-detail": { itemInfo: { itemStruct: item } } } })}</script>`;
  context.fetch = async (input) => {
    const url = String(input);
    if (url.includes('www.tiktok.com/api/comment/list')) return new Response(JSON.stringify({ comments: [] }), { status: 200 });
    if (url.includes('www.tikwm.com/api/comment/list')) return new Response(JSON.stringify({ data: { comments: [{ text: 'Preset link in comments: alight.link/from-comment' }], hasMore: false, cursor: 0 } }), { status: 200 });
    if (url.includes('linktr.ee/creator')) return new Response('Preset XML: https://drive.google.com/file/d/bioPreset123/view', { status: 200 });
    if (url.includes('www.tiktok.com/@creator/video/')) return new Response(pageHtml, { status: 200 });
    if (url.includes('google.serper.dev/search')) return new Response(JSON.stringify({ organic: [
      { title: 'Evaluasi Hindia Alight Motion preset', snippet: 'Preset share: https://alight.link/evaluasi-verified', link: 'https://blog.example/preset-evaluasi' },
      { title: 'Unrelated TikTok video', snippet: 'random entertainment', link: 'https://www.tiktok.com/@random/video/9876543210987654321' }
    ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return new Response('', { status: 404 });
  };

  const lookupResponse = await api.find('https://www.tiktok.com/@creator/video/1234567890123456789');
  assert(lookupResponse.status === 200, 'Public TikTok lookup should return metadata.');
  assert(lookupResponse.body.links.some((link) => link.url.includes('alight.link/from-comment')), 'Preset link from fallback comments should be returned.');
  assert(lookupResponse.body.links.some((link) => link.url.includes('drive.google.com/file/d/bioPreset123')), 'Preset link on a supported public bio-link page should be returned.');
  assert(lookupResponse.body.comments.count === 1 && lookupResponse.body.comments.source === 'TikWM', 'Comment fallback source/count should be reported.');
  assert(lookupResponse.body.relatedLinks.some((link) => link.url.includes('linktr.ee/creator')), 'Bio profile page should also be surfaced as a source lead.');

  api.setSearchKey('test-key');
  const searchResponse = await api.search({ q: 'Evaluasi', artist: 'Hindia', mode: 'title' });
  const searchBody = await searchResponse.json();
  assert(searchResponse.status === 200, 'Song search should return a successful response when Serper is configured.');
  assert(searchBody.queriesUsed.length >= 4 && searchBody.query.artist === 'Hindia', 'Song search should use multiple artist-aware queries.');
  assert(searchBody.links.some((link) => link.url.includes('alight.link/evaluasi-verified')), 'Song search should return direct preset link from indexed public results.');
  assert(searchBody.videos.length === 0, 'Song search must not show unrelated TikTok video candidates without verified preset links.');
}

integrationTests().then(() => {
  console.log('Preset Finder tests passed: direct links, XML, encoded/bare links, false-positive guard, long-context links, nested comments, bio-link allowlist, song query expansion, TikTok parsing, comment fallback, bio-page extraction, and verified song-result filtering.');
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
