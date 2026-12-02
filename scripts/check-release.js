// Static release validation: parse the inline browser code and verify Worker embedding.
const fs = require('fs');
const vm = require('vm');
const html = fs.readFileSync('index.html', 'utf8');
const worker = fs.readFileSync('worker.js', 'utf8');
const readme = fs.readFileSync('README.md', 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
if (!scripts.length) throw new Error('No inline browser script was found in index.html.');
for (let i = 0; i < scripts.length; i++) new vm.Script(scripts[i][1], { filename: `index.html:inline-script-${i + 1}` });

const catalogMatch = html.match(/const makeAgentSkill = [\s\S]*?const AGENT_SKILLS = \[[\s\S]*?\n  \];/);
if (!catalogMatch) throw new Error('AI Skills catalog declaration is missing.');
const skills = vm.runInNewContext(`${catalogMatch[0]}; AGENT_SKILLS`);
if (!Array.isArray(skills) || skills.length !== 10) throw new Error(`Expected 10 Agent Skills packages; found ${skills?.length || 0}.`);
const skillNames = new Set();
for (const skill of skills) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skill.name) || skillNames.has(skill.name)) throw new Error(`Invalid or duplicate Agent Skill name: ${skill.name}`);
  skillNames.add(skill.name);
  const manifest = skill.files?.['SKILL.md'] || '';
  if (!manifest.startsWith('---\nname: ') || !manifest.includes(`name: ${skill.name}`) || !manifest.includes('description:')) throw new Error(`Invalid SKILL.md manifest for ${skill.name}.`);
  if (!Object.keys(skill.files || {}).some(path => path.startsWith('references/') && path.endsWith('.md'))) throw new Error(`Reference file missing for ${skill.name}.`);
}
for (const name of ['anti-template-web-design', 'motion-graphics-art-direction']) {
  if (!skillNames.has(name)) throw new Error(`Required Agent Skill is missing: ${name}`);
}
if (!html.includes('AGENT_SKILLS.map') || !html.includes('data-download-skill') || !html.includes('downloadAllSkills')) throw new Error('AI Skills page or download controls are missing.');

const toolsMatch = html.match(/const TOOLS = \[[\s\S]*?\n  \];/);
if (!toolsMatch) throw new Error('Tools catalog is missing.');
const tools = vm.runInNewContext(`${toolsMatch[0]}; TOOLS`);
if (!Array.isArray(tools) || tools.length !== 19) throw new Error(`Expected 19 tool cards; found ${tools?.length || 0}.`);
const toolIds = new Set();
for (const tool of tools) {
  if (toolIds.has(tool.id)) throw new Error(`Duplicate tool ID: ${tool.id}`);
  toolIds.add(tool.id);
  if (!['ready', 'setup', 'development'].includes(tool.readiness) || !tool.readinessLabel || !tool.readinessNote) throw new Error(`Tool readiness metadata missing or invalid: ${tool.id}`);
}
for (const id of ['temp-mail', 'nokos', 'topup']) if (!toolIds.has(id)) throw new Error(`New tool is missing from the catalog: ${id}`);
for (const token of ['tempMailView', 'setupTempMail', 'nokosView', 'topupView', 'setupTopup']) if (!html.includes(token)) throw new Error(`New tool UI token missing: ${token}`);
const nokosSrc = fs.readFileSync('nokos.js', 'utf8');
for (const token of ['handleNokos', 'sweepNokos', 'FORCEPAY_API_KEY', 'FORCEPAY_BASE', 'SMSV_API_KEY', "changes() > 0"]) if (!nokosSrc.includes(token)) throw new Error(`Nokos backend token missing: ${token}`);
if (!worker.includes('/api/nokos/') || !worker.includes('sweepNokos') || !worker.includes('import("./nokos.js")')) throw new Error('Worker is not wired to the Nokos backend.');
if (!fs.readFileSync('schema.sql', 'utf8').includes('CREATE TABLE IF NOT EXISTS ledger')) throw new Error('schema.sql is incomplete.');
if (!html.includes('RFHTQR') || !html.includes('setupNokos')) throw new Error('Nokos UI or QR encoder is missing.');
for (const token of ['handleTempMail', 'TEMPMAIL_API_KEY', '/api/mail/']) if (!worker.includes(token)) throw new Error(`Email Generator Worker token missing: ${token}`);
if (!toolIds.has('auto-clipping') || !html.includes('autoClippingView') || !html.toLowerCase().includes('custom reference template')) throw new Error('Auto Clipping roadmap page is incomplete.');
for (const token of ['songMode', 'songArtist', 'sourcePageResult', 'relatedLinks', 'TAHAP PENGEMBANGAN']) if (!html.includes(token)) throw new Error(`AM Finder/readiness UI token missing: ${token}`);
for (const token of ['isTrustedBioLink', 'collectCommentTexts', 'buildSongSearchQueries', 'sourcePages', 'SERPER_API_KEY']) if (!worker.includes(token)) throw new Error(`AM Finder Worker enhancement missing: ${token}`);

const marker = 'const PAGE = ';
const pos = worker.lastIndexOf(marker);
if (pos < 0) throw new Error('Worker does not contain the embedded PAGE constant.');
const literal = worker.slice(pos + marker.length).trim();
if (!literal.endsWith(';')) throw new Error('Embedded PAGE constant is incomplete.');
const embedded = JSON.parse(literal.slice(0, -1));
if (embedded !== html) throw new Error('worker.js PAGE is out of sync with index.html. Run npm run build:worker.');

const htmlTokens = [
  'loadRfhtPiperEngine', 'RFHT_PIPER_MODEL_BASE', 'ortBases', 'phonemeBases', 'id_ID-news_tts-medium-q8.onnx',
  'splitTtsIntoChunks', 'pcmPiecesToWav', 'setupTts', 'setupDocs', 'setupMedia', 'setupMotion',
  'window.ort.env.wasm.numThreads=1', 'window.ort.env.wasm.proxy=true', 'enableMemPattern:false', 'enableCpuMemArena:false',
  '/api/media-assets/piper-wasm/piper_phonemize.js', '/api/media-assets/piper-ort/ort.min.js', '/api/media-assets/lama/model',
  'loadOpenCV', 'waitForOpenCV', 'runGrabCut', 'removeObject', 'keepObject', 'objectCanvas', 'objectBrushSize',
  'AI PICK OBJECT', 'AI ADD OBJECT +', 'AI REMOVE OBJECT · LAMA', 'SMART FILL FALLBACK', 'Xenova/slimsam-77-uniform',
  'runSamObject', 'removeObjectAI', 'synthesizePiperWav', 'news:{lengthScale', 'narrator:{lengthScale', 'promo:{lengthScale',
  'motionGenerateVoiceover', 'OPEN FREE SAM 2 VIDEO TRACKER', 'Brush', 'Lasso', 'requestVideoFrameCallback',
  'frameCount<2', 'drawSegmentedFrame', 'showInputPreview', 'PREVIEW VIDEO ASLI', 'loadedmetadata',
  '<option value="1280" selected>HD · direkomendasikan</option>', '<option value="3840">4K · perangkat yang mendukung</option>',
  'refinePersonMatte', 'bgEdgeRefine', 'manualCapture:false', 'manualCapture:true', 'isLowMemoryAndroidForPiper',
  'hardwareConcurrency', 'speechSynthesis', 'ttsDeviceVoice', 'ttsGenerateCloud', '/api/tts/cloud/status', '/api/tts/cloud',
  'getHdVideoCapability', 'updateHdVideoCapability', 'const maxSide=requested', 'videoBitsPerSecond:bitrate',
  'can4k', 'maxTexture>=4096', 'ttsVoiceboxGenerate', 'refreshVoiceboxStatus', '/api/media-engine/tts', 'mediaRemoteProcess', 'processRemote', 'bgServerVideoModel', 'upscale-image', 'photo_upscale', 'UPSCALE PHOTO · SERVER',
];
for (const token of htmlTokens) if (!html.includes(token)) throw new Error(`Required feature hook missing in index.html: ${token}`);
if (/ort-wasm(?:-simd)?\.wasm|WASM ringan non-SIMD|simd:false/.test(html + worker + readme)) throw new Error('Unsupported non-threaded/non-SIMD ONNX Runtime WASM fallback is referenced.');
for (const token of ['ort.env.wasm.proxy=true', 'InferenceSession.create(modelUrl,options)', 'pauseDuringFrame:true', 'rec.start(250);', 'await video.play();', 'canvas.captureStream(0)', 'track.requestFrame()']) {
  if (!html.includes(token)) throw new Error(`Required media synchronization hook missing in index.html: ${token}`);
}
for (const token of ['handleMediaEngine', '/api/media-engine/status', '/api/media-engine/jobs', 'RFHT_MEDIA_API_URL', 'RFHT_MEDIA_API_TOKEN', 'handleCloudTts', 'minimax/speech-2.8-turbo', 'TTS_CLOUD_ENABLED', 'env.AI.run', 'RFHT_MEDIA_ASSETS', 'handleMediaAsset', 'piper/config', 'piper/model', 'lama/model', 'piper-ort/ort.min.js', 'piper-ort/ort-wasm-simd-threaded.wasm', 'piper-ort/ort-wasm-simd-threaded.mjs', 'piper-wasm/piper_phonemize.js']) {
  if (!worker.includes(token)) throw new Error(`Required Worker hook missing: ${token}`);
}
if (/remove\.bg|removeBgApi|api\/remove-bg/i.test(html + worker + readme)) throw new Error('The removed photo API integration must not appear in this release.');
if (/OpenCV inpainting|Telea/i.test(readme + html)) throw new Error('Documentation mentions an inpainting engine that is not included in this build.');
if (!readme.includes('SAM 2') || !readme.includes('LaMa') || !readme.includes('video') || !readme.includes('Piper') || !readme.includes('Stabilitas media') || !readme.includes('Cloud TTS') || !readme.includes('Listen with device voice') || !readme.includes('MP4/H.264') || !readme.includes('4K') || !readme.includes('Remote Media Engine') || !readme.includes('Video2X') || !readme.includes('BackgroundRemover') || !readme.includes('Voicebox')) {
  throw new Error('AI media capabilities and limitations are not documented.');
}
for (const file of ['media-server/api/main.py','media-server/Dockerfile','media-server/Dockerfile.video2x-worker','media-server/docker-compose.yml','media-server/runner/video2x-worker.sh','media-server/README.md','THIRD_PARTY_NOTICES.md']) if (!fs.existsSync(file)) throw new Error(`Remote media integration file is missing: ${file}`);
console.log(`Release checks passed: ${scripts.length} inline script(s) parse; Worker PAGE matches index.html; all ${skills.length} Agent Skills packages are valid; ${tools.length} tools have readiness metadata; AM Finder and Auto Clipping roadmap are present; Cloud TTS, Voicebox TTS, remote media jobs, Video2X, BackgroundRemover, 4K gate, and media safeguards are present.`);
