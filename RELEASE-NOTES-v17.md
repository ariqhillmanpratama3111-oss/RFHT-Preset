# RFHT v17 — HD Quality Labels

## Changes
- Video quality selector now displays **HD** and **Full HD (lebih berat)** instead of numeric resolution labels.
- The HD ceiling uses a 1280-pixel long-side target (up to 1280×720 for a 16:9 landscape source); the Full HD option uses a 1920-pixel long-side target.
- On Android devices reporting 4 GB or less of device memory (or where the browser does not expose the value), Full HD is automatically capped at HD and the capture target is reduced to 24 fps to improve reliability on constrained hardware.
- Added helper text to explain the mobile fallback and that output dimensions depend on source resolution and aspect ratio.
- Existing tools and functionality are retained; no Worker routes, API secrets, external model identifiers, CV features, TTS profiles, Object Studio controls, or Motion Studio workflow were removed.

## Compatibility and limitations
- The video quality selector is a target ceiling, not an AI upscaler. Low-resolution source videos are not guaranteed to gain real detail; the pipeline uses browser interpolation and image adjustments.
- The Android performance profile may lower frame rate and resolution ceiling to reduce dropped frames. Device-specific playback/encoding still requires real-device testing.
- v16 same-origin Worker AI asset proxy and all existing fallback sources remain unchanged.

## Validation
- Run `npm run check` to parse the inline scripts, validate the release markers, and ensure `worker.js` embeds the exact current `index.html`.
- TTS and LaMa failed-download messages now include the failing upstream host/status and any structured error detail returned by the Worker proxy, making a second failure diagnosable instead of displaying only a generic `Failed to fetch` message.
