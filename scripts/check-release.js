// Static release validation: parse the inline browser code and verify Worker embedding.
const fs = require('fs');
const vm = require('vm');
const html = fs.readFileSync('index.html', 'utf8');
const worker = fs.readFileSync('worker.js', 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
if (!scripts.length) throw new Error('No inline browser script was found in index.html.');
for (let i = 0; i < scripts.length; i++) {
  new vm.Script(scripts[i][1], { filename: `index.html:inline-script-${i + 1}` });
}
const catalogMatch = html.match(/const makeAgentSkill = [\s\S]*?const AGENT_SKILLS = \[[\s\S]*?\n  \];/);
if (!catalogMatch) throw new Error('AI Skills catalog declaration is missing.');
const skills = vm.runInNewContext(`${catalogMatch[0]}; AGENT_SKILLS`);
if (!Array.isArray(skills) || skills.length !== 10) throw new Error(`Expected 10 Agent Skills packages; found ${skills?.length || 0}.`);
const skillNames = new Set();
for (const skill of skills) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skill.name) || skillNames.has(skill.name)) {
    throw new Error(`Invalid or duplicate Agent Skill name: ${skill.name}`);
  }
  skillNames.add(skill.name);
  const manifest = skill.files?.['SKILL.md'] || '';
  if (!manifest.startsWith('---\nname: ') || !manifest.includes(`name: ${skill.name}`) || !manifest.includes('description:')) {
    throw new Error(`Invalid SKILL.md manifest for ${skill.name}.`);
  }
  if (!Object.keys(skill.files || {}).some(path => path.startsWith('references/') && path.endsWith('.md'))) {
    throw new Error(`Reference file missing for ${skill.name}.`);
  }
}
const requiredSkills = ['anti-template-web-design', 'motion-graphics-art-direction'];
for (const name of requiredSkills) {
  if (!skillNames.has(name)) throw new Error(`Required v19 Agent Skill is missing: ${name}`);
  const skill = skills.find(item => item.name === name);
  const manifest = skill.files['SKILL.md'];
  if (name === 'anti-template-web-design' && (!manifest.includes('anti-template review') || !manifest.includes('fake metrics'))) {
    throw new Error('Anti-Slop skill is missing its anti-template workflow or guardrails.');
  }
  if (name === 'motion-graphics-art-direction' && (!manifest.includes('time-coded storyboard') || !manifest.includes('continuity'))) {
    throw new Error('Motion Graphics skill is missing its timeline or continuity requirements.');
  }
}
if (!html.includes('AGENT_SKILLS.map') || !html.includes('data-download-skill') || !html.includes('downloadAllSkills')) {
  throw new Error('AI Skills page or download controls are missing.');
}
const readme = fs.readFileSync('README.md', 'utf8');
const marker = 'const PAGE = ';
const pos = worker.lastIndexOf(marker);
if (pos < 0) throw new Error('Worker does not contain the embedded PAGE constant.');
const literal = worker.slice(pos + marker.length).trim();
if (!literal.endsWith(';')) throw new Error('Embedded PAGE constant is incomplete.');
const embedded = JSON.parse(literal.slice(0, -1));
if (embedded !== html) throw new Error('worker.js PAGE is out of sync with index.html. Run npm run build:worker.');
const htmlTokens = ['loadRfhtPiperEngine', 'RFHT_PIPER_MODEL_BASE', 'ortBases', 'phonemeBases', 'id_ID-news_tts-medium-q8.onnx', 'splitTtsIntoChunks', 'pcmToWav', 'setupTts', 'setupDocs', 'setupMedia', 'setupMotion', 'desynchronized:true', 'videoBitsPerSecond', 'lowMemoryAndroid', '/api/media-assets/piper-wasm/piper_phonemize.js', '/api/media-assets/piper-ort/ort.min.js', '/api/media-assets/lama/model', 'RFHT_PIPER_MODEL_BASE+kind', 'loadOpenCV', 'waitForOpenCV', 'runGrabCut', 'removeObject', 'averageKnown', 'keepObject', 'objectCanvas', 'objectBrushSize', 'AI PICK OBJECT', 'AI ADD OBJECT +', 'AI REMOVE OBJECT · LAMA', 'SMART FILL FALLBACK', 'SamModel', 'AutoProcessor', 'Xenova/slimsam-77-uniform', 'input_boxes', 'lama_int4_int8_r4.onnx', 'runSamObject', 'removeObjectAI', 'synthesizePiperWav', 'news:{lengthScale', 'narrator:{lengthScale', 'promo:{lengthScale', 'motionGenerateVoiceover', 'OPEN FREE SAM 2 VIDEO TRACKER', 'Object Picker', 'Brush', 'Lasso', 'requestVideoFrameCallback', 'frameCount<2', 'drawSegmentedFrame', 'showInputPreview', 'data-rfht-input-preview', 'PREVIEW VIDEO ASLI', 'loadedmetadata', '<option value=\"1280\">HD</option>', '<option value=\"1920\" selected>Full HD (lebih berat)</option>', 'Mode HP ringan aktif · HD · 24 fps target', 'Math.min(requested,1280)', 'refinePersonMatte', 'bgEdgeRefine', 'pcmPiecesToWav', 'manualCapture:false', 'manualCapture:true'];
for (const token of htmlTokens) {
  if (!html.includes(token)) throw new Error(`Required feature hook missing in index.html: ${token}`);
}

for (const token of ['window.ort.env.wasm.numThreads=1','window.ort.env.wasm.proxy=true','enableMemPattern:false','enableCpuMemArena:false']) {
  if (!html.includes(token)) throw new Error(`Required TTS memory setting missing: ${token}`);
}
if (/ort-wasm(?:-simd)?\.wasm|WASM ringan non-SIMD|simd:false/.test(html + worker + readme)) {
  throw new Error('Unsupported non-threaded/non-SIMD ONNX Runtime WASM fallback is referenced.');
}
for (const token of ['ort.env.wasm.proxy=true','InferenceSession.create(modelUrl,options)','pauseDuringFrame:true','rec.start(250);','await video.play();','canvas.captureStream(0)','track.requestFrame()']) {
  if (!html.includes(token)) throw new Error(`Required v18 memory/sync hook missing in index.html: ${token}`);
}
for (const token of ['RFHT_MEDIA_ASSETS', 'handleMediaAsset', 'piper/config', 'piper/model', 'lama/model', 'piper-ort/ort.min.js', 'piper-ort/ort-wasm-simd-threaded.wasm', 'piper-ort/ort-wasm-simd-threaded.mjs', 'piper-wasm/piper_phonemize.js', 'u.pathname.startsWith("/api/media-assets/")']) {
  if (!worker.includes(token)) throw new Error(`Required Worker media proxy hook missing: ${token}`);
}
if (/OpenCV inpainting|Telea/i.test(readme + html)) throw new Error('Documentation mentions an inpainting engine that is not included in this build.');
if (!readme.includes('SAM 2') || !readme.includes('LaMa') || !readme.includes('video') || !readme.includes('Piper') || !readme.includes('Stabilitas media')) throw new Error('AI media capabilities and limitations are not documented.');
console.log(`Release checks passed: ${scripts.length} inline script(s) parse; Worker PAGE matches index.html; all ${skills.length} Agent Skills packages (including Anti-Slop and Motion Graphics) are valid; TTS, video matte refinement, and HD capture safeguards are present.`);
