# Third-party engine notices

RFHT connects to these upstream projects at deployment/runtime. Their full source trees and model weights are **not** bundled in the RFHT website ZIP.

## Video2X

- Source: https://github.com/k4yt3x/video2x
- License: GNU Affero General Public License v3.0 (AGPL-3.0).
- RFHT uses the upstream `ghcr.io/k4yt3x/video2x:6.4.0` container as a separate worker and adds a polling wrapper. The Video2X binary itself is not patched in this package. Review AGPL-3.0 obligations for the way you deploy and expose the service, and make the corresponding source available where required.
- Runtime model implementations include upstream components with their own notices; preserve upstream notices inside the container.

## Voicebox

- Source: https://github.com/jamiepine/voicebox
- Application source license: MIT.
- RFHT setup pins source commit `af33593909dd207b35028b42961d51137e89a619` for reproducible setup.
- TTS engine/model weights are separately licensed. Review the license for the exact selected model before commercial/public use. Do not enable non-commercial model weights for commercial workloads.
- Voice cloning is only for your own voice or voices used with explicit permission. Do not use generated speech for impersonation or deception.

## BackgroundRemover

- Source: https://github.com/nadermx/backgroundremover
- Application source license: MIT.
- Model weights have their own upstream terms; check the model repository/notice that is downloaded at runtime. The package uses U²-Net variants (`u2net`, `u2netp`, `u2net_human_seg`).

## RFHT media adapter

The FastAPI adapter, worker wrapper, and integration glue in `media-server/` are provided as part of RFHT. They do not include proprietary credentials, upstream model weights, or upstream application binaries.

## Remotion

- Source: https://github.com/remotion-dev/remotion
- Pinned runtime packages: `remotion`, `@remotion/bundler`, `@remotion/renderer`, and `@remotion/cli` 4.0.547.
- License: Remotion License (special license; not MIT/Apache). The current Free License allows eligible individuals and organizations with up to three people to create and automate videos, subject to its conditions. Larger organizations require a Company License. Remotion for Automators is listed at US$0.01 per render with a US$100/month minimum for organizations requiring the Company License.
- RFHT uses the public Remotion APIs to bundle a fixed composition and render MP4 server-side. It passes validated storyboard data to the fixed composition; it does not execute arbitrary user-provided JSX/JavaScript.
- Review current official terms before operating RFHT for an organization or changing its commercial model. The terms may change between Remotion releases.
- Official license: https://github.com/remotion-dev/remotion/blob/main/LICENSE.md
- Official pricing: https://www.remotion.dev/docs/license/pricing



## QRCode for JavaScript (embedded in index.html)

Copyright (c) 2009 Kazuhiko Arase, MIT license (http://www.opensource.org/licenses/mit-license.php), taken from qrcode-terminal 0.12.0. Used to draw QRIS payment codes in the browser. "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.

## otpku (reference)

The sms-virtuals API request shapes used by `nokos.js` were learned from github.com/ChandraGO/otpku, used with the author's permission. No otpku source code is included.
