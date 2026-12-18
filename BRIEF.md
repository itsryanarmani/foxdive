# Foxdive — build brief (v0.1)

You build **Foxdive**: "Skydive for the browser". Open source (MIT), a Firefox + Chrome MV3 extension, an npm
package, and a CLI. It ships for real: the owner will publish it to npm, AMO and the Chrome Web Store from your output.

## Why it exists

On 2026-12-14 OpenAI launched **Skydive** in the ChatGPT Mac app: you speak or type, and it drives your computer
"at the speed of thought". It sees live screen video, clicks and types while you still talk, draws annotations on screen,
lets you take over by moving the mouse, and stops on Esc pressed twice. Settings: model speed (Default / Fastest),
mouse speed, custom instructions, memory. It is Mac-only, Pro-only ($100+/month), cloud-only, and it sends your screen
to OpenAI. Sources: https://learn.chatgpt.com/docs/features/skydive , https://www.datacamp.com/blog/openai-skydive .

Foxdive gives the same feel **inside the browser**, free, local-first, with your choice of model, and with the
safety parts that Skydive lacks (approval before any send/pay, a spending cap, a prompt-injection shield, a verifiable log).

## Read and borrow from (clone these on the VM; all are open source — check each license, credit in NOTICE.md)

- Open-source Skydive alternatives (Dec 2026): https://github.com/EschatiaLabs/localdive (decision model + "Deixis"
  pointing/clicking, local voice), https://github.com/okyssta/opendive (continuous frames + batched actions, local models),
  https://deskdive.org/ (claims ~20 actions/s, Rust), https://github.com/Abhishek764/opensky , https://github.com/BOT-HARI-01/opendive ,
  https://github.com/icodehq/opensky . Read their READMEs and key code. Take ideas, not code, unless the license allows it.
- HeyClicky / Clicky: https://github.com/farzaa/clicky (MIT). Borrow the UX: a blue **cursor buddy** that lives next to
  the pointer, flies to the element it talks about, points with a label, push-to-talk, speaks the answer. Model output tags
  like `[POINT:x,y:label]` drive the pointer. Port that to a content-script overlay.
- foxmate 0.1.28 (same owner, MIT): `ref/foxmate/` (if missing, run `git clone --depth 1 https://github.com/itsryanarmani/foxmate ref/foxmate`; ref/ is gitignored). Reuse its fox primitives from npm (foxgate approvals + spend cap,
  foxshield injection filter, foxtrail HMAC log, foxpaw page functions, foxmemory) and its in-browser model pinning
  (`extension/model-pins.json`, `browser-model.js`, `local-models.js`) and Whisper push-to-talk (`voice.js`). Foxdive is the
  fast, voice-first sibling of foxmate. Same fox mascot family (`ref/foxmate/extension/fox.css`, `fox.js`) is welcome.

## The speed thesis (this is the product — measure it)

Skydive needs screen video + a big vision model. In a browser, Foxdive reads the **DOM / accessibility tree** instead:
- Perception: a compact numbered snapshot of interactive elements (role, name, value, bbox) in < 20 ms; diff-only updates
  via MutationObserver between steps. No screenshots in the default path (optional vision fallback for canvas pages).
- Planning: text-only small models are enough. **Stream** tool calls and execute each one as soon as its JSON closes
  (do not wait for the full reply). Batch several actions per model turn. Start acting on the partial voice transcript
  when the intent is clear (like Skydive "acts while you talk"), with a cancel if the transcript changes.
- Model presets (verify current names/endpoints by web search; make them configurable, OpenAI-compatible where possible):
  - **Fastest (cloud, BYO key):** Cerebras or Groq hosted open models (OpenAI-compatible, very high tokens/s).
  - **Smart (cloud, BYO key):** Anthropic `claude-haiku-5-5`, Gemini Flash.
  - **Local:** Ollama (`qwen3:0.6b` tiny, plus the Qwen4-35B-A3B fast preset foxmate added in #480) and **in-browser WebGPU**
    (WebLLM / transformers.js) with hash-pinned model files like foxmate.
  - **Scripted:** no model, for demos and E2E.
- Keys live only in extension storage; requests go straight from the extension to the provider the user picked. No Foxdive server.
- Ship a **latency benchmark** (`npm run bench`): perceive→act time per step, steps/second, and time-to-first-action from goal
  submit, on bundled fixture pages, with the scripted planner and (if a key or Ollama is present) real models. Write
  `artifacts/bench.json`. Put the real numbers in the README. Never invent numbers.

## Full agentic capability (v0.1 scope)

Tools: navigate, open/switch/close tab, click, type, press key, select, scroll, hover, drag (basic), wait for, extract text/table,
read page summary, point (cursor buddy only, no action), annotate (draw a box/arrow/note on the page), ask user, finish.
Multi-tab tasks. Control and safety, Skydive-style plus more:
- Overlay: the cursor buddy + a small floating command bar (Alt+Space or toolbar click) with a waveform when listening,
  live step captions, Stop. The buddy moves with configurable speed (slow = follow along, instant = fastest).
- **Takeover:** any real user mouse move or key press pauses the agent; "Resume" continues.
- **Esc Esc** within 1 s stops everything.
- **Approvals:** sends (form submit with personal data, emails, posts) and payments need a click on an approval card that shows the
  exact action (foxgate token binds the exact action that runs). Spending cap per task.
- foxshield runs on page text before the model reads it. foxtrail logs every step; an Activity panel shows and verifies the log.
- Voice: push-to-talk with in-browser Whisper (as foxmate) and Web Speech API fallback; optional spoken replies (speechSynthesis).
- Memory: short custom instructions + saved facts (foxmemory), with a reset button (as Skydive has).

## Deliverables in this repo

```
packages layout (pick one clean layout; one package is fine):
  src/            core: snapshot, planner loop, streaming tool-call parser, providers, tools, bench
  extension/      MV3 for Firefox (gecko id foxdive@itsryanarmani.com, strict_min_version per APIs used) and Chrome
  cli/            `npx foxdive try` opens Firefox (web-ext) or Chrome with the extension in a fresh profile; `foxdive bench`
  e2e/            Playwright E2E: load the built extension in Chromium (and Firefox via web-ext/playwright-firefox if feasible),
                  run 3 goals on fixture pages with the scripted planner, prove approval, takeover, Esc Esc, injection shield,
                  log verify. Write artifacts/e2e.json + artifacts/shots/*.png. Look at every shot and fix what looks wrong.
  web/            NOT in this task (another agent builds the web demo from your code later). Export what it needs:
                  a function to mount the overlay + agent on a given document/iframe with the scripted planner.
  README.md       what, why (Skydive comparison table with sources), install (npm, AMO, CWS links as placeholders),
                  quickstart, model presets, latency results from bench.json, safety model, limits. Plain short sentences.
  NOTICE.md       credits and licenses of anything borrowed.
  package.json    name "foxdive", version 0.1.0, MIT, bin foxdive, exports, files whitelist, engines node>=22,
                  scripts: build, build:ext (zips dist/foxdive-firefox.zip and dist/foxdive-chrome.zip), lint:ext
                  (addons-linter must pass with 0 errors), e2e, bench, ci:local (lint+typecheck+build+lint:ext+e2e).
  store/          AMO + Chrome listing copy (name, summary <= 132 chars, description, categories, privacy policy text:
                  no data collection; keys stay local), 1280x800 screenshots taken from E2E.
  PUBLISHING.md   exact steps you expect: npm publish, AMO upload (source archive if minified/bundled), CWS upload.
```

## Rules

- Do NOT publish anything, push anywhere, or create accounts. Leave the repo committed locally (git commit in this repo,
  cbea.ms style messages, no AI trailers).
- No telemetry, no remote code, no eval. CSP `script-src 'self' 'wasm-unsafe-eval'`. Request the fewest permissions;
  explain each in README.
- addons-linter 0 errors. TypeScript strict. Keep the bundle small.
- Honest README: state what is not done yet.
- When done, write REPORT.md: what works (with E2E/bench evidence), what is stubbed, known risks for store review.
