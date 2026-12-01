#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
VOICEBOX_COMMIT="af33593909dd207b35028b42961d51137e89a619"
if [[ -d "$ROOT/vendor/voicebox/.git" ]]; then
  git -C "$ROOT/vendor/voicebox" fetch --depth 1 origin "$VOICEBOX_COMMIT"
  git -C "$ROOT/vendor/voicebox" checkout --detach FETCH_HEAD
else
  mkdir -p "$ROOT/vendor"
  git clone --no-checkout https://github.com/jamiepine/voicebox.git "$ROOT/vendor/voicebox"
  git -C "$ROOT/vendor/voicebox" fetch --depth 1 origin "$VOICEBOX_COMMIT"
  git -C "$ROOT/vendor/voicebox" checkout --detach FETCH_HEAD
fi
printf '\nVoicebox source is ready at %s\n' "$ROOT/vendor/voicebox"
printf 'Review its license/model terms, then start with: docker compose --profile voicebox up -d --build\n'
