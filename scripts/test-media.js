// Lightweight Node regression tests for media helpers that do not require a browser.
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const html = fs.readFileSync('index.html', 'utf8');

function extractBetween(source, start, end) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(`Could not extract ${start}`);
  return source.slice(a, b);
}

class FakeCanvas {
  constructor() { this.width = 0; this.height = 0; this.pixels = new Uint8ClampedArray(0); this.context = null; }
  getContext() {
    if (!this.context) {
      const canvas = this;
      this.context = {
        clearRect() { canvas.pixels = new Uint8ClampedArray(canvas.width * canvas.height * 4); },
        drawImage(source) {
          if (!source || !source.data || !source.width || !source.height) throw new Error('Invalid test mask source');
          const out = new Uint8ClampedArray(canvas.width * canvas.height * 4);
          for (let y = 0; y < canvas.height; y++) {
            for (let x = 0; x < canvas.width; x++) {
              const sx = Math.min(source.width - 1, Math.floor(x * source.width / canvas.width));
              const sy = Math.min(source.height - 1, Math.floor(y * source.height / canvas.height));
              const from = (sy * source.width + sx) * 4;
              const to = (y * canvas.width + x) * 4;
              out.set(source.data.subarray(from, from + 4), to);
            }
          }
          canvas.pixels = out;
        },
        getImageData() { return { data: canvas.pixels.slice() }; },
        putImageData(image) { canvas.pixels = image.data.slice(); }
      };
    }
    return this.context;
  }
}

async function main() {
  // Check matte refinement on a synthetic subject mask: foreground remains opaque,
  // distant background stays transparent, and the one-pixel edge recovery is bounded.
  const matteFn = extractBetween(html, '  function refinePersonMatte(', '  async function processVideoBackground(');
  const matteContext = { document: { createElement: () => new FakeCanvas() }, Math, Uint8Array, Uint8ClampedArray };
  vm.runInNewContext(matteFn, matteContext);
  const width = 100, height = 100, pixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) pixels[i * 4 + 3] = 255;
  for (let y = 30; y <= 70; y++) for (let x = 30; x <= 70; x++) pixels[(y * width + x) * 4] = 255;
  const sourceMask = { width, height, data: pixels };
  const state = { canvas: null, ctx: null, current: null, horizontal: null, filtered: null, previous: null, ready: false };
  const matte = matteContext.refinePersonMatte(sourceMask, state, 200, 200, 55);
  const alphaAt = (x, y) => matte.pixels[(y * matte.width + x) * 4 + 3];
  assert(alphaAt(50, 50) > 240, 'Foreground should remain strongly opaque.');
  assert(alphaAt(10, 10) < 8, 'Distant background should remain transparent.');
  assert(alphaAt(29, 50) > 0, 'Small edge recovery should fill a one-pixel gap.');
  assert(alphaAt(20, 50) < 8, 'Edge recovery must not spread far into background.');

  // Check streaming WAV assembly without a second joined Float32Array.
  const wavFn = extractBetween(html, '  function pcmPiecesToWav(', '  function pcmToWav(');
  const wavContext = { Blob, ArrayBuffer, DataView, Int16Array, Math, Error };
  vm.runInNewContext(wavFn, wavContext);
  const wav = wavContext.pcmPiecesToWav([new Float32Array([0, 0.5]), new Float32Array([-0.5])], 22050);
  const buffer = await wav.arrayBuffer();
  const view = new DataView(buffer);
  assert.strictEqual(new TextDecoder().decode(new Uint8Array(buffer, 0, 4)), 'RIFF');
  assert.strictEqual(new TextDecoder().decode(new Uint8Array(buffer, 8, 4)), 'WAVE');
  assert.strictEqual(view.getUint32(40, true), 6, 'WAV data length should match 3 Int16 samples.');
  assert.strictEqual(buffer.byteLength, 50, 'WAV should contain a 44-byte header plus 6 bytes of PCM.');

  // Guard against the old HD capture path accidentally requesting manual frames too.
  const recorderBody = extractBetween(html, '  async function recordVideoCanvas(', '  async function processVideoEnhance(');
  assert(recorderBody.indexOf('let manualCapture=options.manualCapture===true') < recorderBody.indexOf('const drawSourceFrame='),
    'manualCapture must be defined before the frame callback closes over it.');
  assert(recorderBody.includes('if(manualCapture&&track&&typeof track.requestFrame===\'function\')'),
    'requestFrame must only be used for the explicit manual capture mode.');

  // Low-memory Android must be detected before the Piper ONNX runtime is loaded.
  const guardFn = extractBetween(html, '  function isLowMemoryAndroidForPiper(){', '  const RFHT_PIPER_MODEL_BASE=');
  const guardContext = { navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 11)', deviceMemory: 2, hardwareConcurrency: 4 } };
  vm.runInNewContext(guardFn + ';', guardContext);
  assert.strictEqual(vm.runInNewContext('isLowMemoryAndroidForPiper()', guardContext), true, '2 GB Android profile should use safe TTS mode.');
  guardContext.navigator.deviceMemory = 8;
  guardContext.navigator.hardwareConcurrency = 8;
  assert.strictEqual(vm.runInNewContext('isLowMemoryAndroidForPiper()', guardContext), false, 'Android with reported 8 GB memory and 8 cores should retain Piper neural mode.');
  guardContext.navigator.hardwareConcurrency = 4;
  assert.strictEqual(vm.runInNewContext('isLowMemoryAndroidForPiper()', guardContext), true, 'A four-core Android device should use safe TTS mode.');
  guardContext.navigator.deviceMemory = 0;
  assert.strictEqual(vm.runInNewContext('isLowMemoryAndroidForPiper()', guardContext), true, 'Unknown Android memory should default to safe mode.');
  assert(html.includes('speechSynthesis.speak(utterance)'), 'Device voice fallback must be wired to Speech Synthesis.');
  assert(html.includes('const maxPixels=reportedMemory>=8?10000000:reportedMemory>=4?7000000:3500000'), 'Adaptive photo pixel budget must remain present.');
  assert(html.includes('Math.round(sourceW*1.5)') && html.includes("imageSmoothingQuality='high'"), 'Photo upscaling must keep the supplied progressive 1.5x Canvas pipeline.');
  assert(html.includes('durationLimit=requested>=3840?75:'), '4K duration safeguard is missing.');
  assert(html.includes('const maxSide=requested'), 'The selected output resolution must not be silently capped.');
  assert(html.includes('const k=upscale?maxSide/Math.max(video.videoWidth,video.videoHeight)'), 'Video output must scale to the selected long-edge target.');
  assert(html.includes('can4k') && html.includes('maxTexture>=4096'), '4K must be gated by basic browser/device capability signals.');
  assert(html.includes('videoBitsPerSecond:bitrate'), 'Video output bitrate must follow the selected resolution.');
  assert(html.includes('manualCapture:false,upscale:true'), 'HD must use the timed canvas capture path, not AI manual frame capture.');
  assert(html.includes('value=\"3840\"') && html.includes('4K · perangkat yang mendukung'), '4K selector is missing.');
  assert(html.includes('video/mp4;codecs=avc1.42E01E,mp4a.40.2') && html.includes('video/webm;codecs=vp8,opus'), 'Video recorder should prefer supported H.264/MP4 and retain WebM fallback.');
  assert(html.includes("videoMime==='video/mp4'?'mp4':'webm'"), 'The download extension must follow the actual recorder MIME type.');
  console.log('Media regression tests passed: matte boundaries, WAV header, low-memory TTS gating, device voice fallback, and HD capture safeguards.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
