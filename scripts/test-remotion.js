const fs = require('fs');
const assert = require('assert');

const read = (file) => fs.readFileSync(file, 'utf8');
const api = read('media-server/api/main.py');
const worker = read('worker.js');
const compose = read('media-server/docker-compose.yml');
const renderer = read('media-server/remotion-renderer/server.mjs');
const composition = read('media-server/remotion-renderer/src/RFHTMotion.jsx');
const root = read('media-server/remotion-renderer/src/Root.jsx');
const dockerfile = read('media-server/remotion-renderer/Dockerfile');
const packageJson = JSON.parse(read('media-server/remotion-renderer/package.json'));
const html = read('index.html');
const readme = read('media-server/README.md');
const notices = read('THIRD_PARTY_NOTICES.md');

for (const pkg of ['remotion', '@remotion/bundler', '@remotion/renderer', '@remotion/cli']) {
  assert.strictEqual(packageJson.dependencies[pkg], '4.0.547', `${pkg} must stay pinned to one compatible Remotion version.`);
}
for (const token of [
  "from '@remotion/bundler'", "from '@remotion/renderer'", 'bundle({', 'selectComposition({', 'renderMedia({',
  'makeCancelSignal()', "codec: 'h264'", "audioCodec: 'aac'", 'onProgress:', 'cancelSignal:',
  "app.post('/internal/renders'", "app.get('/internal/renders/:id'", "app.post('/internal/renders/:id/cancel'",
  "app.get('/assets/:id'", 'RFHT_MEDIA_API_TOKEN', '8294400',
]) assert(renderer.includes(token), `Remotion renderer hook missing: ${token}`);
for (const token of ['Composition', 'calculateMetadata', 'RFHTMotion']) assert(root.includes(token), `Remotion composition root missing: ${token}`);
for (const token of ['Sequence', 'useCurrentFrame', 'interpolate', 'spring', '<Audio', 'Modern manga', 'Neon cyberpunk', 'hero', 'editorial', 'kinetic', 'quote', 'closing', 'isWipe', 'isFlash', 'isCut', 'transitionProgress' ]) {
  assert(composition.includes(token), `Motion composition feature missing: ${token}`);
}
for (const token of [
  'normalize_motion_project', 'run_remotion_render', 'create_motion_render', 'cancel_motion_render',
  'preview_motion_render', 'stream_file_range', 'Content-Range', 'Accept-Ranges', 'RFHT_MOTION_PER_IP_PER_HOUR',
  'RFHT_MOTION_GLOBAL_PER_HOUR', 'RFHT_REMOTION_MAX_ACTIVE_JOBS', 'MAX_MOTION_AUDIO_BYTES',
]) assert(api.includes(token), `Media API Remotion hook missing: ${token}`);
for (const route of [
  '/api/media-engine/motion/renders', '/api/v1/motion/renders', '/api/v1/motion/renders/${motionCancel[1]}/cancel',
  '/api/v1/motion/renders/${motion[1]}/preview', '/api/v1/jobs/${motion[1]}/result',
]) assert(worker.includes(route), `Worker Remotion route missing: ${route}`);
assert(/motionCancel[\s\S]*?request\.method === "POST"/.test(worker), 'Worker cancel route must be POST-only.');
assert(/if \(range && !isMutation\) headers\.set\("Range", range\)/.test(worker), 'Worker must forward byte-range preview requests.');
assert(/for \(const name of \[[^\]]*Content-Range[^\]]*Accept-Ranges/.test(worker), 'Worker must forward range response headers.');
assert(compose.includes('profiles: ["motion"]') || compose.includes('profiles: [\'motion\']'), 'Remotion must be opt-in through the motion profile.');
assert(compose.includes('http://remotion-renderer:3001') && compose.includes('media-data:/data'), 'Media API and Remotion must share the private data volume/network.');
assert(!/ports:\s*\n\s*-\s*["']?3001/.test(compose), 'Remotion renderer port must not be published publicly.');
assert(dockerfile.includes('npx remotion browser ensure') && dockerfile.includes('ffmpeg'), 'Docker image must install the Remotion browser and FFmpeg dependencies.');
for (const id of ['motionServerResolution', 'motionServerFps', 'motionRemoteRender', 'motionRemoteCancel', 'motionRemotePreview', 'motionRemoteDownload']) {
  assert(html.includes(`id="${id}"`), `Motion UI control missing: ${id}`);
}
for (const token of ['/api/media-engine/motion/renders', 'preview memakai streaming', 'RENDER MP4 VIA REMOTION']) {
  assert(html.toLowerCase().includes(token.toLowerCase()), `Motion UI integration missing: ${token}`);
}
assert(readme.includes('Remotion 4.0.547') && readme.includes('HTTP byte ranges') && readme.includes('fixed React composition'), 'Remotion deployment and safety documentation is incomplete.');
assert(notices.includes('Remotion') && notices.includes('remotion-dev/remotion/blob/main/LICENSE.md') && notices.includes('Automators'), 'Remotion license notice is missing.');
assert(!fs.existsSync('media-server/remotion-renderer/node_modules'), 'Do not package installed node_modules in source release.');

console.log('Remotion checks passed: pinned packages, fixed React composition, authenticated render/status/cancel, server queue, optional audio, 4K limits, range streaming, private Docker profile, Worker proxy, UI controls, and license notes.');
