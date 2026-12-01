const fs = require('fs');
const assert = require('assert');
const html = fs.readFileSync('index.html', 'utf8');
const worker = fs.readFileSync('worker.js', 'utf8');
const api = fs.readFileSync('media-server/api/main.py', 'utf8');
const compose = fs.readFileSync('media-server/docker-compose.yml', 'utf8');
const runner = fs.readFileSync('media-server/runner/video2x-worker.sh', 'utf8');
const dockerfile = fs.readFileSync('media-server/Dockerfile.video2x-worker', 'utf8');

for (const token of ['handleMediaEngine', '/api/media-engine/status', '/api/media-engine/jobs', '/api/media-engine/tts', 'RFHT_MEDIA_API_URL', 'RFHT_MEDIA_API_TOKEN', 'Origin request tidak valid']) {
  assert(worker.includes(token), `Worker media proxy missing: ${token}`);
}
for (const token of ['mediaRemoteProcess', 'processRemote', 'remove-image', 'remove-video', 'upscale-image', 'upscale-video', 'UPSCALE PHOTO · SERVER', 'ttsVoiceboxGenerate', 'Voicebox server']) {
  assert(html.includes(token), `Frontend remote integration missing: ${token}`);
}
for (const token of ['backgroundremover.bg import remove', 'alpha_matting=bool(options.get(\"alpha_matting\", True))', 'u2net_human_seg', 'video2x', '/v1/audio/speech', 'require_token', 'MAX_UPLOAD_BYTES', 'MAX_VIDEO_SECONDS', 'upscale_photo_server', 'MAX_PHOTO_OUTPUT_PIXELS', 'VOICEBOX_PROCESS_LOCK', 'RFHT_TTS_GLOBAL_PER_HOUR', 'active_job_id']) {
  assert(api.includes(token), `Media API implementation missing: ${token}`);
}
for (const token of ['media-data', 'video2x-worker', 'voicebox', 'cloudflared', 'RFHT_MEDIA_API_TOKEN', 'RFHT_MAX_PHOTO_OUTPUT_PIXELS', 'RFHT_TTS_GLOBAL_PER_HOUR']) {
  assert(compose.includes(token), `Compose service/config missing: ${token}`);
}
for (const token of ['video2x -i', '--realesrgan-model', 'heartbeat', 'VIDEO_PID', 'HEARTBEAT_PID', 'job_id', 'startup', 'vulkaninfo --summary', 'PHYSICAL_DEVICE_TYPE_(DISCRETE|INTEGRATED)_GPU', '/internal/claim', '/internal/jobs/']) {
  assert(runner.includes(token), `Video2X worker runner missing: ${token}`);
}
assert(dockerfile.includes('ghcr.io/k4yt3x/video2x:6.4.0') && dockerfile.includes('vulkan-tools'), 'Video2X container must be pinned to 6.4.0 and include Vulkan device probing.');
assert(!/remove\.bg|removeBgApi/i.test(html + worker), 'remove.bg API integration must remain absent.');
console.log('Remote media checks passed: Worker proxy, protected async jobs, BackgroundRemover, Video2X GPU worker, Voicebox TTS, Pillow photo upscale, and Docker Compose safeguards are present.');
