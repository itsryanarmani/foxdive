# NOTICE

Foxdive is MIT-licensed (see `LICENSE`). It builds on the work below. Thank you.

## Code that Foxdive uses or adapts

| Project | License | What Foxdive takes |
|---|---|---|
| [foxmate](https://github.com/itsryanarmani/foxmate) 0.1.28 — Copyright (c) 2026 Pooria Arab | MIT | `extension/model-pins.ts` is adapted from foxmate's `extension/model-pins.js` (pinned commit + SHA-256 check for in-browser model files). `extension/model-pins.json` holds foxmate's pins for `onnx-community/Qwen3-0.6B-ONNX` and `onnx-community/whisper-tiny.en`. The in-browser model and Whisper push-to-talk follow foxmate's `browser-model.js` and `voice.js`. The llama-server "fast" preset (Qwen4-35B-A3B, thinking off) follows foxmate #480. |
| [create-foxkit](https://www.npmjs.com/package/create-foxkit) — Copyright (c) 2026 Pooria Arab | MIT | The fox mascot drawing and its CSS (`src/overlay/styles.ts`), as foxmate uses them. The Firefox E2E launcher (`create-foxkit/e2e`, dev only). |
| [foxgate](https://www.npmjs.com/package/foxgate) — Copyright (c) 2026 Pooria Arab | MIT | Approval tokens bound to the exact action, spend caps (bundled). |
| [foxshield](https://www.npmjs.com/package/foxshield) — Copyright (c) 2026 Pooria Arab | MIT | Prompt-injection and hidden-text scan of live pages (bundled). |
| [foxtrail](https://www.npmjs.com/package/foxtrail) — Copyright (c) 2026 Pooria Arab | MIT | Hash-chained, HMAC-signed activity log (bundled). |
| [foxmemory](https://www.npmjs.com/package/foxmemory) — Copyright (c) 2026 Pooria Arab | MIT | Saved facts (bundled). |
| [foxpaw](https://www.npmjs.com/package/foxpaw) — Copyright (c) 2026 Pooria Arab | MIT | `risky()` labels for money, delete and account actions (bundled). |
| [foxvoice](https://www.npmjs.com/package/foxvoice), [foxmind](https://www.npmjs.com/package/foxmind) — Copyright (c) 2026 Pooria Arab | MIT | Whisper push-to-talk in the voice window (bundled in `browser-model.js`). |
| [Clicky](https://github.com/farzaa/clicky) — Copyright (c) 2026 Farza | MIT | The cursor-buddy behaviour, ported from Swift to a DOM overlay: the `[POINT:x,y:label]` tag grammar, the bezier flight arc (control point raised by `min(distance × 0.2, 80)`, duration `min(max(distance/800, 0.6), 1.4)` s, smoothstep easing, rotation along the tangent, `1 + 0.3·sin(πt)` scale), the `#3380FF` buddy colour, the label bubble, and the 3 s hold before it returns. |
| [Transformers.js](https://github.com/huggingface/transformers.js) (`@huggingface/transformers`) — Hugging Face | Apache-2.0 | In-browser model runtime, bundled unmodified into `browser-model.js` (loaded only when the user picks the in-browser planner or the voice window). |
| [@huggingface/jinja](https://github.com/huggingface/huggingface.js) — Copyright (c) 2023 Hugging Face | MIT | Chat templates (bundled via Transformers.js). |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (`onnxruntime-web`) — Microsoft | MIT | WASM runtime files in `ort/`, unmodified. |

## Web demo (`web/`, not in the extension)

| Project | License | What the demo takes |
|---|---|---|
| [Fira Sans and Fira Mono](https://github.com/mozilla/Fira) — Copyright (c) 2012–2015 The Mozilla Foundation and Telefonica S.A., via [@fontsource](https://fontsource.org/) | SIL OFL 1.1 | Self-hosted Latin `woff2` files in `web/fonts/` and `web/app/fonts/` (licence text in `web/fonts/OFL.txt`). |
| FOTW prototype template (`WEB-TEMPLATE.md`) | — | The four-tab shell of `web/index.html` (`app.js` and the token classes in `style.css`). |

The demo bundles Foxdive's own code from `src/` and the fox* packages listed above.

Dev-only tools (not shipped in the extension): TypeScript, esbuild, Playwright, Puppeteer (via create-foxkit), addons-linter, web-ext, oxlint, fflate (zip, Copyright (c) 2026 Arjun Barrett, MIT).

## Ideas, no code

Foxdive read these open-source Skydive alternatives and took ideas only. No code was copied from them.

| Project | License | Idea |
|---|---|---|
| [Abhishek764/opensky](https://github.com/Abhishek764/opensky) — Copyright (c) 2026 Abhishek and OpenSky contributors | MIT | Run each tool call as soon as it is complete while the model writes the next (`Turn.__iter__`); a numbered list of controls instead of pixels. |
| [BOT-HARI-01/opendive](https://github.com/BOT-HARI-01/opendive) — Copyright (c) 2026 BOT-HARI-01 | MIT | Dispatch streamed lines as they land; short adaptive settle waits (`src/core/latency.ts`); a stale-target check. |
| [okyssta/opendive](https://github.com/okyssta/opendive) — Copyright (c) 2026 OpenDive contributors | MIT | Batched actions per reply with a safety gate per batch; user input interrupts at once. |
| [EschatiaLabs/localdive](https://github.com/EschatiaLabs/localdive) | Apache-2.0 | Accessibility targets first, vision only as a fallback; a "show me" mode that points but never clicks. |
| [icodehq/opensky](https://github.com/icodehq/opensky) — Copyright 2026 OpenSky contributors | Apache-2.0 | An approval card anchored to the action, with Return/Esc. |
| [DeskDive](https://deskdive.org/) | MIT OR Apache-2.0 | Takeover on mouse or key; Esc-Esc stop measured in milliseconds. |

## Models (downloaded at run time, never bundled)

| Model | License | When |
|---|---|---|
| `onnx-community/Qwen3-0.6B-ONNX` (Qwen3 by Alibaba Qwen team) | Apache-2.0 | Only if the user picks the in-browser planner. Pinned commit, SHA-256 checked. |
| `onnx-community/whisper-tiny.en` (Whisper by OpenAI) | MIT (Whisper) | Only when the user opens the voice window. Pinned commit, SHA-256 checked. |

Cloud models (Cerebras, Groq, Anthropic, Google) and local servers (Ollama, llama-server) are reached with the user's own account or install; Foxdive ships none of their code.
