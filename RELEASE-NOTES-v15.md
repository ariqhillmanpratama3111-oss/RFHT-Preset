# RFHT v15 — Media Input Preview

## User-facing change
- Selecting a video in Background Remover now shows an inline playable preview of the original file before processing.
- Selecting a video in HD Enhancer now shows the same kind of playable source preview.
- HD Enhancer also previews a selected source image before enhancement.
- Preview uses native browser video controls, `playsinline`, automatic metadata loading, and displays filename, dimensions, duration, and file size when metadata is available.
- The source preview remains visible while processing; after processing succeeds, the preview area switches to the generated result.
- Selecting another file or pressing Reset pauses and releases prior preview players and object URLs.

## Preservation
- No existing tools, navigation, media processing engines, API integrations, Worker endpoints, or configuration files were removed.
- Only `index.html`, the synchronized embedded `worker.js`, the static release checker, and this release note were changed from v14.

## Verification
- `npm run check` validates all inline JavaScript, server/Worker syntax, required feature hooks, and exact `index.html` / Worker PAGE synchronization.
- Static checks do not emulate Android Chrome or decode every phone-specific video codec. Preview availability depends on the browser supporting the selected file's codec.
