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

  console.log('Media regression tests passed: matte refinement boundaries, PCM WAV assembly, and HD/manual capture separation.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
