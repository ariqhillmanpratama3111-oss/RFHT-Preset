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
const readme = fs.readFileSync('README.md', 'utf8');
const marker = 'const PAGE = ';
const pos = worker.lastIndexOf(marker);
if (pos < 0) throw new Error('Worker does not contain the embedded PAGE constant.');
const literal = worker.slice(pos + marker.length).trim();
if (!literal.endsWith(';')) throw new Error('Embedded PAGE constant is incomplete.');
const embedded = JSON.parse(literal.slice(0, -1));
if (embedded !== html) throw new Error('worker.js PAGE is out of sync with index.html. Run npm run build:worker.');
for (const token of ['loadRfhtPiperEngine', 'RFHT_PIPER_MODEL_BASE', 'ortBases', 'phonemeBases', 'id_ID-news_tts-medium-q8.onnx', 'splitTtsIntoChunks', 'pcmToWav', 'setupTts', 'setupDocs', 'setupMedia', 'setupMotion', 'loadOpenCV', 'waitForOpenCV', 'runGrabCut', 'removeObject', 'averageKnown', 'keepObject', 'objectCanvas', 'objectBrushSize', 'AI PICK OBJECT', 'AI ADD OBJECT +', 'AI REMOVE OBJECT · LAMA', 'SMART FILL FALLBACK', 'SamModel', 'AutoProcessor', 'Xenova/slimsam-77-uniform', 'input_boxes', 'lama_int4_int8_r4.onnx', 'runSamObject', 'removeObjectAI', 'synthesizePiperWav', 'news:{lengthScale', 'narrator:{lengthScale', 'promo:{lengthScale', 'motionGenerateVoiceover', 'OPEN FREE SAM 2 VIDEO TRACKER', 'Object Picker', 'Brush', 'Lasso', 'requestVideoFrameCallback', 'frameCount<2', 'drawSegmentedFrame', 'showInputPreview', 'data-rfht-input-preview', 'PREVIEW VIDEO ASLI', 'loadedmetadata']) {
  if (!html.includes(token)) throw new Error(`Required feature hook missing: ${token}`);
}
if (/OpenCV inpainting|Telea/i.test(readme + html)) throw new Error('Documentation mentions an inpainting engine that is not included in this build.');
if (!readme.includes('SAM 2') || !readme.includes('LaMa') || !readme.includes('video') || !readme.includes('Piper')) throw new Error('AI media capabilities and limitations are not documented.');
console.log(`Release checks passed: ${scripts.length} inline script(s) parse; Worker PAGE matches index.html; AI Object Studio, Q8 Piper TTS, Motion and video limitations are documented.`);
