// Regression tests for the opt-in Workers AI cloud TTS route.
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const source = fs.readFileSync('worker.js', 'utf8');
const start = source.indexOf('// ---------- opt-in Cloud TTS through the Workers AI binding ----------');
const end = source.indexOf('// ---------- worker entry ----------', start);
if (start < 0 || end < 0) throw new Error('Cloud TTS handler block not found.');
let aiCalls = 0, modelInput = null, gatewayOptions = null;
const sandbox = {
  Map, URL, AbortSignal, Response, Headers, Request, Date, Math, TextDecoder, Uint8Array,
  json: (body, status = 200) => Response.json(body, { status }),
  fetch: async (url) => {
    assert.strictEqual(url, 'https://pub-04a6d208d361438ea01b797e6973bd19.r2.dev/mock.mp3');
    return new Response(Buffer.from('ID3-mock-audio'), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
  }
};
vm.runInNewContext(source.slice(start, end), sandbox);
const makeRequest = (body, ip = '203.0.113.10', origin = 'https://rfht.example') => new Request('https://rfht.example/api/tts/cloud', {
  method: 'POST', headers: { Origin: origin, 'CF-Connecting-IP': ip, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
});
async function main() {
  const handler = sandbox.handleCloudTts;
  const disabledStatus = await handler(new Request('https://rfht.example/api/tts/cloud/status'), { TTS_CLOUD_ENABLED: 'false' });
  const status = await disabledStatus.json();
  assert.strictEqual(status.enabled, false);
  const disabled = await handler(makeRequest({ text: 'Halo', profile: 'news' }), { TTS_CLOUD_ENABLED: 'false' });
  assert.strictEqual(disabled.status, 503, 'Cloud TTS must remain off by default.');
  assert.strictEqual(aiCalls, 0, 'Disabled route must never call the paid model.');
  const enabledEnv = { TTS_CLOUD_ENABLED: 'true', TTS_CLOUD_GATEWAY_ID: 'default', AI: { run: async (model, input, options) => { aiCalls++; modelInput = { model, ...input }; gatewayOptions = options; return { result: { audio: 'https://pub-04a6d208d361438ea01b797e6973bd19.r2.dev/mock.mp3' } }; } } };
  const wrongOrigin = await handler(makeRequest({ text: 'Halo' }, '203.0.113.11', 'https://evil.example'), enabledEnv);
  assert.strictEqual(wrongOrigin.status, 403);
  const missingOrigin = await handler(new Request('https://rfht.example/api/tts/cloud', { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.13', 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Halo', profile: 'news' }) }), enabledEnv);
  assert.strictEqual(missingOrigin.status, 403, 'Requests without a same-origin browser Origin must be rejected.');
  const tooLong = await handler(makeRequest({ text: 'x'.repeat(1201) }, '203.0.113.12'), enabledEnv);
  assert.strictEqual(tooLong.status, 400);
  const valid = await handler(makeRequest({ text: 'Halo, ini tes suara Indonesia.', profile: 'narrator', rate: 1 }), enabledEnv);
  assert.strictEqual(valid.status, 200);
  assert.strictEqual(valid.headers.get('Content-Type'), 'audio/mpeg');
  assert.strictEqual(valid.headers.get('X-RFHT-TTS-Model'), 'minimax/speech-2.8-turbo');
  assert.strictEqual(modelInput.model, 'minimax/speech-2.8-turbo');
  assert.strictEqual(modelInput.voice_id, 'Indonesian_CalmWoman');
  assert.strictEqual(modelInput.emotion, 'calm');
  assert.strictEqual(gatewayOptions.gateway.id, 'default');
  assert.strictEqual(gatewayOptions.gateway.collectLog, false, 'The gateway should not collect prompt logs for TTS.');
  const throttled = await handler(makeRequest({ text: 'Halo lagi' }, '203.0.113.10'), enabledEnv);
  assert.strictEqual(throttled.status, 429, 'Rapid calls should be throttled per Worker isolate/client key.');
  assert.strictEqual(aiCalls, 1);
  console.log('Cloud TTS tests passed: off-by-default guard, same-origin, text limit, voice profile, AI binding, audio proxy, and cooldown.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
