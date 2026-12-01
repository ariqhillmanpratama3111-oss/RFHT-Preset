# RFHT Media Engine (separate server)

This folder contains a server-side integration scaffold for the media engines and the Remotion renderer. It is **not executed by Cloudflare Workers**. Keep the media API private behind Cloudflare Tunnel or another authenticated HTTPS reverse proxy. RFHT Worker is the only public gateway and adds the `RFHT_MEDIA_API_TOKEN` secret.

## What each engine does

- **Photo upscale** (`upscale-image`): Pillow port of the supplied MatzPastiHd photo approach—progressive 1.5× Lanczos enlargement plus restrained unsharp-mask sharpening. It runs on the media server and is not AI super-resolution; the browser Canvas version remains available as a local alternative.
- **BackgroundRemover** (`remove-image`, `remove-video`): CPU-capable Python/PyTorch service using U2-Net. Still works without an NVIDIA GPU, but can be slow. `u2net` is the general-object model; `u2net_human_seg` is human-focused. Video processing is per-frame segmentation, not universal tracking of arbitrary products/vehicles. Alpha matting is enabled for images. Video defaults to WebM/VP9 alpha.
- **Video2X 6.4.0** (`upscale-video`): optional sidecar worker based on the upstream container. It requires a Vulkan-capable GPU and compatible driver (NVIDIA, AMD, or Intel); the worker will not become ready without GPU/Vulkan. Models are Real-ESRGAN. It can upscale video and preserve the source audio through the Video2X/FFmpeg pipeline. It is not a browser/WebAssembly engine.
- **Voicebox** (`/api/v1/tts`): optional self-hosted TTS API. It is local-first and exposes an OpenAI-compatible `/v1/audio/speech` endpoint. Voicebox must be reachable only on the private Docker network; do not publish port 17493 directly. Configure a usable Indonesian-capable model and default voice/profile in Voicebox before using the RFHT button.

## 1. Prepare the server

Requirements: a Linux server with Docker Compose. CPU-only server can run image/video background removal and Voicebox, but **Video2X requires Vulkan GPU support**. An inexpensive CPU-only shared host will not run Video2X. The service has no included free hosting or GPU quota. Server-side photo upscale and background removal can use CPU; Video2X AI video upscale needs a compatible Vulkan GPU.

```bash
cd media-server
cp .env.example .env
# Edit .env and set RFHT_MEDIA_API_TOKEN to a long random value.
```

Use the exact same token value as a Cloudflare Worker Secret; never commit `.env`.

## 2. Start background removal

```bash
docker compose up -d --build media-api
```

The server stores jobs under the persistent `media-data` volume. Initial image-model download happens on first use. Upload limits default to 80 MiB, 120 seconds for video, and 40 megapixels for photos. BackgroundRemover jobs are serialized to reduce peak RAM use; the default global active-job cap is two. Adjust only after considering RAM, disk and queue capacity.

## 3. Enable Video2X (GPU required)

NVIDIA with NVIDIA Container Toolkit:

```bash
docker compose -f docker-compose.yml -f docker-compose.nvidia.yml --profile video2x up -d --build
```

Intel/AMD with a host Vulkan driver and `/dev/dri` access:

```bash
docker compose -f docker-compose.yml -f docker-compose.intel-amd.yml --profile video2x up -d --build
```

Check `/api/v1/status` through the Worker; `video_upscale` becomes `true` after the worker heartbeat. If the GPU does not expose Vulkan to the container, the endpoint stays unavailable. Model choices are restricted to `realesrgan-animevideov3`, `realesrgan-plus-anime`, `realesrgan-plus`, and `realesr-generalv3`.

## 4. Enable Voicebox (optional)

Clone upstream source into this working folder, not into the RFHT web frontend:

```bash
./setup-voicebox.sh
docker compose --profile voicebox up -d --build
```

Voicebox is a full TTS service and downloads model weights on first use. Its upstream CPU Compose profile defaults to a 4-CPU / 8-GB memory limit; plan for a similarly capable host or select a smaller model. It can use CPU, but model generation is slower and memory-hungry. The Voicebox admin UI is bound to the server's loopback only at host port 17600; from your own computer, create an SSH tunnel (`ssh -L 17600:127.0.0.1:17600 user@your-server`) and open `http://127.0.0.1:17600`. Choose a model/voice that actually supports Indonesian, create a default voice profile, then set `VOICEBOX_MODEL` and optionally `VOICEBOX_DEFAULT_VOICE` in `.env`. Restart `media-api` after changing them. The default `qwen` is an engine selector, not proof that Indonesian is supported by the downloaded model; test the chosen voice before enabling it for users. Voice cloning is only for your own voice or voices used with explicit permission. Do not impersonate another person.

## 5. Enable Remotion AI Motion rendering (CPU server-side)

Remotion turns the validated RFHT storyboard into MP4 on the server using a fixed React composition, headless Chromium, and FFmpeg. The user's phone only uploads the scene data/optional audio and streams the finished MP4. The user's phone does not perform the server render.

```bash
docker compose --profile motion up -d --build media-api remotion-renderer
```

The `remotion-renderer` container is **internal-only** on the Docker network; do not publish port 3001 or route a public Tunnel hostname directly to it. Keep the public HTTPS Tunnel pointed at `http://media-api:8088`. Both services share the `media-data` volume so the renderer can read the optional audio file and write `output.mp4` into the job folder.

Server presets are HD 720p / Full HD 1080p up to 60 seconds, 2K up to 45 seconds, and 4K UHD up to 30 seconds at 24 FPS. Maximum output is 3840 pixels on an edge and approximately 8.29 megapixels per frame. Square/4:5 4K requests are proportionally scaled down to respect the pixel budget. Concurrency defaults to one render. Per-IP and global hourly limits are configurable using `RFHT_MOTION_PER_IP_PER_HOUR`, `RFHT_MOTION_GLOBAL_PER_HOUR`, and `RFHT_REMOTION_MAX_ACTIVE_JOBS`.

Remotion uses CPU/browser rendering by default; no GPU on the visitor's phone is required. A server GPU is not required for this composition, but 2K/4K renders can be CPU-, RAM-, disk-, and time-intensive. Provision a Linux host with enough memory and free storage; set `REMOTION_CONCURRENCY=1` unless you have measured the host's capacity. This is not free hosting: any VPS/compute/storage/bandwidth bill belongs to the server operator.

RFHT passes only whitelisted JSON fields to a fixed composition. Scene layouts can vary (hero, split, editorial, kinetic, quote, closing) and use controlled fade/wipe/flash/slide transitions while sharing a consistent project palette. The API does not accept custom JSX, JavaScript, URLs, or arbitrary Remotion project uploads. Optional audio is restricted to MP3/WAV/M4A/AAC/OGG/WebM and 50 MiB by default. Job files are deleted by the existing 24-hour cleanup policy. The renderer's health state is exposed via `GET /api/v1/status` as `engines.remotion_motion`.

Remotion 4.0.547 is pinned consistently across `remotion`, `@remotion/bundler`, `@remotion/renderer`, and `@remotion/cli`. Review its special license before deploying. The current Free License covers individuals and eligible organizations up to three people for creating and automating videos, subject to restrictions. Larger companies need a Company License; the public pricing lists Automators at $0.01 per render with a $100/month minimum. This is not an MIT/Apache dependency. See `THIRD_PARTY_NOTICES.md` and the upstream terms.

## 6. Put the media server behind HTTPS

Create a Cloudflare Tunnel route to `http://media-api:8088` using the `cloudflared` profile, or use your own authenticated HTTPS reverse proxy. If using the bundled tunnel container, set `TUNNEL_TOKEN` in `.env` and configure the public hostname route in Cloudflare Zero Trust to service `http://media-api:8088`:

```bash
docker compose --profile tunnel up -d
```

The origin must not be directly exposed to the public Internet. The API requires `Authorization: Bearer <RFHT_MEDIA_API_TOKEN>` on all endpoints except `/health`. Voicebox itself is bound to host loopback at port 17493 only; use the SSH tunnel in step 4 for admin, and never add a public Tunnel route to Voicebox.

## 7. Configure Cloudflare Worker

Set these Worker variables/secrets in Cloudflare:

- Variable `RFHT_MEDIA_API_URL`: the HTTPS hostname routed to this media API, with no trailing slash.
- Secret `RFHT_MEDIA_API_TOKEN`: exactly the same long random token in the media server `.env`.

Do not add the token to `wrangler.jsonc`, HTML, JavaScript, GitHub, or a screenshot. The Worker forwards uploads to the API. Worker upload size must remain below your Cloudflare plan's request-body limit; the RFHT browser UI uses an 80 MiB ceiling by default.

## 8. API routes

- `GET /api/v1/status`
- `POST /api/v1/jobs` multipart fields: `file`, `kind` (`remove-image`, `remove-video`, `upscale-image`, `upscale-video`), `options` JSON string
- `GET /api/v1/jobs/{id}`
- `GET /api/v1/jobs/{id}/result`
- `POST /api/v1/motion/renders` multipart fields: `project` JSON and optional `audio` file
- `POST /api/v1/motion/renders/{id}/cancel`
- `GET /api/v1/motion/renders/{id}/preview` supports HTTP byte ranges for streaming MP4 preview
- `POST /api/v1/tts` JSON: `text`, `profile` (`news`, `narrator`, `promo`), optional `model`, `voice`, `speed`

Internal Video2X worker routes are protected by the same bearer token and must not be exposed publicly.

## 9. Limitations and privacy

- Photo-server enhancement is the supplied resize/sharpen pipeline ported to Pillow. It is not a neural super-resolution model; for better reconstructed details, a separate image-specific AI model and compatible GPU worker would be needed.

- Remote processing sends the selected media file to the server you configure. RFHT does not send files until the user presses a server-processing button.
- Jobs are stored on the server. Add a retention/cleanup policy before opening the service to the public. Do not let the job volume grow without limit.
- This scaffold uses a single-process SQLite queue and one Video2X worker. BackgroundRemover processing is serialized; Voicebox accepts one generation at a time and has a default global limit of 60 requests/hour (plus 15/hour per IP). The Video2X worker maintains a job-scoped heartbeat; if it restarts during a job, the API marks that job failed instead of leaving it stuck as running. It is a starter deployment, not a multi-tenant production queue. Configure server-level firewall, quotas, backups, monitoring, and job cleanup before broad public use.
- Browser preview support for transparent WebM varies by browser/editor. The output preserves alpha; use a compatible editor/player if the browser shows a black background.
- No API keys, model weights, pretrained checkpoints, or upstream application binaries are included in the RFHT ZIP. They are installed/downloaded on the server. The Remotion packages are installed during Docker build from npm.
