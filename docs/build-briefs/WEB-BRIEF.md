# Foxdive web demo — brief

Read BRIEF.md, README.md and REPORT.md first. Foxdive v0.1 is built in this repo. Now build `web/`: a static demo that
anyone can open in a browser tab (it will be published on futureoftheweb.org/p) and that feels 1:1 like the real
extension, because it runs the **real Foxdive code** (overlay, cursor buddy, planner loop, tools, foxgate approvals,
foxshield, foxtrail) against fixture pages in iframes, with the scripted planner.

## Layout
- A simulated browser window (tabs, address bar, toolbar with the Foxdive button), like protos in the FOTW style.
- 2–3 fixture sites (reuse/extend `fixtures/`): e.g. a shop, a flight/booking form, a mail inbox. Made-up names, `.example`.
- Foxdive's real command bar + cursor buddy over the page. The buddy flies to each element, points with a label, clicks,
  types; step captions stream; a waveform shows when "listening".
- Voice: a "Hold to talk" button. If the browser supports Web Speech API, use it for real; otherwise (and in E2E) play a
  scripted transcript that appears word by word, and **actions start before the sentence ends** (the Skydive feel).
- Goals as chips, at least: (1) "Find the cheapest 2 tickets and add them to cart" (multi-step, fast), (2) "Fill this
  form with my details but don't send it" → approval card when it tries to send; (3) "Summarise my unread mail" with a
  hidden prompt-injection that foxshield strips; (4) "Show me where to change my password" → point-only mode (Clicky
  style) with annotations drawn on the page.
- Takeover: moving the real mouse over the page pauses; Resume. Esc Esc stops. Show both in E2E.
- A **speed HUD**: live ms per step and steps/second measured in the page (real numbers from performance.now()), and a
  "Skydive-style screenshot loop" comparison toggle that adds the published per-step latency only if research gives a
  sourced number; otherwise show only Foxdive's own measured numbers. Never invent.
- Activity panel: foxtrail log verifies; a "tamper" button shows it break.
- Settings panel showing the model presets (Scripted / Local WebGPU / Ollama / Cerebras / Groq / Claude Haiku) — in the
  web demo only Scripted runs; others say "available in the extension".
- Below 700 px: works on a phone (bottom sheet).

## Wrap in the FOTW prototype template (4 tabs)
The site root `web/index.html` must be the FOTW `prototype` template: tabs **Prototype**, **Getting started**,
**Traces**, **Cost** (the template files are in `ref/fotw-prototype-template/` — if missing, they are reproduced in
`WEB-TEMPLATE.md`). The Prototype tab shows the demo (iframe to `web/app/index.html`, plus "Open full screen").
Getting started: what it is, who it is for, how to open it, how to change it, what is not real yet. Leave the `steps`
JSON block with one placeholder trace row; the publisher fills it. Use Mozilla-neutral dark styling tokens in style.css.

## Rules
- Static, no network at runtime, file:// works, 0 console errors. Self-host fonts.
- Bundle real code from `src/` and `extension/` with esbuild (`web/build.mjs`). Keep shims small, in `web/shims/`.
- E2E (`web/e2e.mjs`, Playwright): every goal, approve + deny, takeover, Esc Esc, injection, tamper, 1440 and 390 px,
  file://. Write `web/e2e.json`. Shots to `web/shots/` (1600x1000 @2x): hero.png, voice.png, approval.png, point.png,
  shield.png, speed.png, log.png, mobile.png. Look at every shot and fix layout bugs.
- Record a **video** of the full demo run (Playwright recordVideo, 1920x1080 or 1600x1000): `web/video/demo-raw.webm`
  (all four goals, ~60–90 s, with a slow buddy speed so it reads). Also `web/video/clips/*.webm`, one per goal.
- Write `web/REPORT.md`. Commit in this repo (cbea.ms style, no AI trailers). Do not push or publish.

## Also fix in the extension (before store submission)
1. Firefox data declaration: keep `required: ["none"]` only if true for the default path. Page text goes to a cloud
   provider only when the user picks a cloud preset. Declare `optional: ["websiteContent"]` in
   `browser_specific_settings.gecko.data_collection_permissions`, and when the user selects a cloud preset in Firefox,
   call `browser.permissions.request({ data_collection: ["websiteContent"] })`; if refused, keep the local preset.
   Update store/privacy-policy.md and README to say this plainly. addons-linter must stay at 0 errors.
2. LICENSE and package.json author: "Pooria Arab" (the same holder as foxmate). Keep NOTICE.md.
3. Re-run `npm run ci:local` and keep it green.
