# RFHT v19 — Expanded Skills & Media Polish

This is a revised v19 package. It keeps the v19 AI Skills route repair and the v18 media fixes, then adds two skill packages and further local media safeguards.

## AI Skill Tools
- Expanded the catalog from 8 to 10 installable Agent Skills.
- Added **Anti-Slop Web Design**, focused on project-specific design direction, varied compositions, avoiding repetitive AI-template patterns, and an explicit anti-template quality audit.
- Added **Motion Graphics Direction**, covering creative briefs, time-coded storyboards, layer plans, keyframes, transitions, audio cues, continuity, export requirements, and production QA.
- Both new packages contain a real `SKILL.md` manifest plus a dedicated Markdown reference file.
- The existing eight packages, single-skill ZIP downloads, and combined collection download remain available.

## Background Remover
- Video person segmentation now refines the matte at reduced resolution before compositing: confidence remapping, a small 3×3 edge recovery pass, and light temporal stabilization.
- Added a **Kerapian tepi / kurangi sisa latar** control so the user can favor cleaner edges or preserve fine hair/detail.
- AI segmentation still follows people, not arbitrary object categories. The built-in video engine is not a universal object tracker; arbitrary-object video tracking continues to require a dedicated SAM 2 video workflow on a supported desktop.
- Photo SAM selection, brush/eraser/lasso, LaMa inpainting, Smart Fill fallback, and PNG isolation are preserved.

## Text to Speech
- Kept the ONNX Runtime 1.31.1-supported SIMD WASM asset set and configured it for one thread, sequential execution, basic graph optimization, disabled memory pattern/CPU arena, and the Worker proxy.
- Removed unsupported non-SIMD asset fallback references; after a real allocation failure, the model is not retried repeatedly through mirrors, avoiding repeated large allocations.
- WAV assembly now writes PCM chunks directly into the final Int16 WAV buffer instead of making an additional full-length Float32 copy.
- Synthesis chunks are smaller and the UI yields between chunks to reduce peak memory pressure and keep the page responsive.
- These measures reduce avoidable memory overhead; they cannot increase physical RAM or guarantee model loading on every mobile browser.

## Video HD & synchronization
- Video HD uses regular frame-rate canvas capture rather than combining automatic capture and manual `requestFrame` calls. Manual frame capture remains reserved for sequential AI segmentation.
- Audio tracks are still attached before playback and the recorder starts before the source video, preserving a shared real-time recording window.
- Low-memory Android uses a capped HD profile, 24 fps target, and a lower video bitrate to reduce encoder pressure.
- Output remains WebM and browser/device behavior must still be checked on the target phone.

## Validation
- Inline browser JavaScript parses; `worker.js` syntax parses.
- Worker `PAGE` is regenerated from and byte-for-byte matches `index.html`.
- Release checks validate all 10 Agent Skill manifests and their references, including the two new packages.
- Release checks also require the matte refinement, timed/manual capture split, PCM memory optimization, and the supported Worker SIMD WASM assets and single-thread configuration.
- ZIP integrity, server smoke test, and static checks are included in the release preparation.
- No live Cloudflare deployment or real Android end-to-end TTS/video playback test is claimed. The final audio quality, memory ceiling, video timing, and mask quality must be verified on the user's actual device and sample clips.
