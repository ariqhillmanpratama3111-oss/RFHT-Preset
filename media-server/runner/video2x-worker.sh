#!/usr/bin/env bash
set -Eeuo pipefail
API="${RFHT_MEDIA_INTERNAL_URL:-http://media-api:8088}"
TOKEN="${RFHT_MEDIA_API_TOKEN:-}"
VERSION="Video2X-6.4.0"
if [[ -z "$TOKEN" ]]; then echo "RFHT_MEDIA_API_TOKEN is required" >&2; exit 2; fi
# Do not advertise the engine as ready on CPU-only hosts or when the Vulkan
# driver/device passthrough is broken. Software rasterizers are not accepted.
while true; do
  VULKAN_SUMMARY="$(vulkaninfo --summary 2>&1 || true)"
  if grep -Eq 'deviceType = PHYSICAL_DEVICE_TYPE_(DISCRETE|INTEGRATED)_GPU' <<<"$VULKAN_SUMMARY"; then
    echo "Vulkan GPU detected; Video2X worker can accept jobs."
    break
  fi
  echo "No usable Vulkan GPU detected. Check NVIDIA Container Toolkit or /dev/dri passthrough; retrying in 30s." >&2
  sleep 30
done
while true; do
  curl -fsS -X POST "$API/internal/heartbeat" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "{\"version\":\"$VERSION\",\"startup\":true}" >/dev/null || true
  CLAIM="$(curl -fsS -X POST "$API/internal/claim" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}')" || { sleep 5; continue; }
  ID="$(jq -r '.job.id // empty' <<<"$CLAIM")"
  if [[ -z "$ID" ]]; then sleep 3; continue; fi
  INPUT="$(jq -r '.job.input_path' <<<"$CLAIM")"
  OUTPUT="$(jq -r '.job.output_path' <<<"$CLAIM")"
  WIDTH="$(jq -r '.job.width' <<<"$CLAIM")"
  HEIGHT="$(jq -r '.job.height' <<<"$CLAIM")"
  MODEL="$(jq -r '.job.model' <<<"$CLAIM")"
  case "$MODEL" in realesr-animevideov3|realesrgan-plus-anime|realesrgan-plus|realesr-generalv3) ;; *) MODEL="realesrgan-plus" ;; esac
  mkdir -p "$(dirname "$OUTPUT")"
  echo "Starting $ID ($WIDTH x $HEIGHT / $MODEL)"
  # Keep the worker heartbeat alive during long GPU renders. Without this
  # side loop the API could consider the worker offline after 60 seconds.
  video2x -i "$INPUT" -o "$OUTPUT" -w "$WIDTH" -h "$HEIGHT" -p realesrgan --realesrgan-model "$MODEL" -c libx264 -e crf=18 -e preset=medium &
  VIDEO_PID=$!
  (
    while kill -0 "$VIDEO_PID" 2>/dev/null; do
      sleep 15
      curl -fsS -X POST "$API/internal/heartbeat" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "{\"version\":\"$VERSION\",\"job_id\":\"$ID\"}" >/dev/null || true
    done
  ) &
  HEARTBEAT_PID=$!
  if wait "$VIDEO_PID"; then
    kill "$HEARTBEAT_PID" 2>/dev/null || true
    wait "$HEARTBEAT_PID" 2>/dev/null || true
    curl -fsS -X POST "$API/internal/jobs/$ID/complete" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"success":true}' >/dev/null || true
  else
    EXIT_CODE=$?
    kill "$HEARTBEAT_PID" 2>/dev/null || true
    wait "$HEARTBEAT_PID" 2>/dev/null || true
    curl -fsS -X POST "$API/internal/jobs/$ID/complete" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"success":false,"error":"Video2X gagal. Periksa GPU Vulkan, VRAM, dan log worker."}' >/dev/null || true
  fi
done
