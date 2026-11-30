# RFHT v13 — AI Object Studio + Motion/TTS Stabilization

## Object Studio (photo)
- Segment Anything SlimSAM runs locally in browser through Transformers.js. A click or the center of a drawn box prompts the model. AI Add Object unions additional masks into the current selection.
- Brush, eraser, lasso, adjustable brush width, undo, clear, manual GrabCut, and legacy Smart Fill fallback are retained.
- LaMa ONNX int4/int8 inpainting fills selected areas, using a 512×512 aspect-preserving crop, a slightly expanded mask to reduce edge halos, and a feathered composite. The compact model is approximately 37 MB and Apache-2.0.
- Foreground isolation remains available as a transparent PNG.

## Video
- The built-in RFHT background-removal video pipeline remains human segmentation (MediaPipe). Arbitrary object video tracking is not misrepresented as built-in. A clearly identified external link is provided to a free SAM 2.1 desktop browser tool; its model download is about 190 MB and mobile use is disabled by that provider due to memory/compute needs.

## TTS
- Piper now has a separate model preparation path using the library's `download()` and `stored()` APIs, then synthesizes with `predict()`.
- WAV parts are validated before concatenation. Model download reports progress in percent/MB. The same helper generates Motion Studio voice-over. No Google TTS or paid endpoint is used.

## Motion Studio
- Adds free Piper voice-over generation from the current narrative.
- Fixes repeated audio capture by caching MediaElementSource per audio element; uses native `captureStream()` when available.
- Adds cleanup for Three.js renderer, audio tracks, and previous output URLs. Preview renderer remains active until Stop; video export disposes it afterward.
- Renderer consumes scene timings and visual/action/camera fields for scene changes. It remains procedural 3D, not generative video or exact reference-video reconstruction.

## Verification
- Re-run `npm run check` after `node scripts/embed-page.js`.
- Run-time AI model download/inference still requires a browser, CDN access, and sufficient device memory. Build-time checks cannot simulate a real Android GPU, camera/video codec, WebGPU, or OPFS environment.
