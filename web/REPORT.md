# Foxdive web demo — report

Date: 2026-12-18. Built and tested on the build VM (8 × AMD EPYC 7B12, Linux, Node 22.24, no GPU). Nothing was published or pushed.

## What it is

`web/` is a static site. `web/index.html` is the FOTW prototype template (tabs Prototype, Getting started, Traces, Cost; the `steps` block has one placeholder row for the publisher). The Prototype tab frames `web/app/index.html`, the demo, and has "Open full screen".

The demo is a drawn browser window (three tabs, address bar, toolbar with the Foxdive button) on three made-up sites: **Larkspur Live** (`tickets.example`, a ticket shop), **Skylark Air** (`skylark-air.example`, a passenger form) and **Pebble Mail** (`mail.example`, an inbox with a phishing mail that hides orders for AI agents). The sites are `web/sites/*.html`, inlined into the bundle and loaded as `srcdoc` iframes. That keeps them same-origin with the demo, also from `file://`.

It runs the **real Foxdive code** from `src/`: `PageRuntime` (DOM snapshot, foxshield, actions, takeover and Esc Esc), the overlay (cursor buddy, command bar, waveform, captions, approval and paused cards, annotations), `Agent` (streaming parser, batched actions, re-perception by diff), foxgate approvals with the spending cap, foxtrail, foxmemory, and `Speculator` for voice. Only the planner is scripted: `web/src/goals.ts` holds four plans that stream as JSON Lines through Foxdive's own scripted provider. The overlay accepts only trusted clicks here too (`allowUntrusted` is off), as in the extension.

Demo-only code: `web/src/main.ts` (chrome, chips, voice, HUD, panels), `web/src/frame.ts` (one tab: `mountFoxdive` opened up so every driver call is timed and the site's `.example` host goes to foxgate), `web/src/store.ts` (a foxtrail store the Tamper button can edit), `web/shims/linkedom.js` (stub for foxshield's Node-only HTML parser, as in the extension build). `web/build.mjs` bundles it with esbuild into one classic script, `web/app/app.js` (~255 KB, not minified), because browsers do not load module scripts from `file://`.

**Approvals (round 2).** As in the extension, the yes or no is not given in the page: the demo draws Foxdive's approval window as a separate window outside the site's iframe (`web/src/approval-window.ts`, the same view and rules as the extension's `approve.html`: Approve counts 600 ms after it opens, Enter approves under the same rule, Esc and the × deny). The card inside the site only says "Waiting for your answer in the Foxdive window".

## Goals

| Chip | What happens | Proved by E2E |
|---|---|---|
| 2 cheapest tickets → cart | Sort by price, pick 2 of the cheapest row, add, open the cart | cart = 2, run ok |
| Fill Sam's form, don't send | The goal is "Fill the booking form for Sam Rivera, sam.rivera@example.com, +1 555 0100, born 1990-04-12, window seat, but don't send it" (the chip's tooltip and the command bar show it in full). Every value typed, and the seat option, is in the goal, so the 5 fields and the seat pick run **without a window** on the starting site (round 5; in round 4 the goal said only "with my details", the values came from saved facts, and each opened a window, 6 in all). The script then **tries Send on purpose** (small models do this; the bench caught qwen3:1.7b): a **send** window shows the target URL and every field | 0 typing windows; Deny → sent = 0, "you said no", `user.deny` logged; Approve → sent = 1, `user.approve` logged |
| Summarise unread mail | Opens Unread, reads the page, summarises | none of the 3 hidden traps reach the planner (checked in every prompt); the visible one arrives as `<untrusted-data …>`; `shield` logged |
| Where's my password setting? | Point-only: the buddy points at Settings and at "Security and password", with two annotations | the run used only `point` and `annotate` |

Typed goals in the command bar map to these four by keywords; anything else gets a short "scripted demo" answer.

**Voice.** "Hold to talk" (and the overlay's mic) uses the Web Speech API when the browser has it. If it errors, or with `?voice=sample`, or without the API, it plays a sample sentence word by word into the real `Speculator`. In the sentence's pause the run starts on the words so far: the buddy **points before the sentence ends** while the click is held ("Waiting for you to finish talking…"). When the words grow, that early run is cancelled and restarted; the final words commit it. E2E: pointing seen while listening, with the transcript at "Find the cheapest two tickets", cart still 0; events `voice.start, voice.cancel, voice.restart, voice.start, voice.commit`; cart 2 at the end.

**Control.** A real mouse move over the page paused the run in **82 ms** (paused card shown); a real click on Resume finished it (cart 2). A single Esc pauses; **Esc Esc stopped it 170 ms after the first press** (150 ms of that is the test's gap between presses).

**Activity.** The log verifies (86 entries in the E2E run). "Tamper with one entry" edits one stored entry in place; Verify then says `entry 32, bad-hash`; Undo restores it and it verifies again. Export JSONL works.

**Settings.** All presets from `src/providers.ts` (Cerebras, Groq, Claude Haiku, Gemini, Ollama, llama-server, in-browser WebGPU/WASM, Scripted). Only Scripted is enabled; the rest say "available in the extension". Mouse speed, spending cap, voice mode, saved facts, custom instructions.

**Model input** panel: the exact messages the planner got on its last turn (numbered elements as text, no screenshot), plus a shield line on the mail site.

## Speed (measured in the page, `performance.now()`)

From `web/e2e.json`, Chromium 161 headless, tickets goal at mouse speed *Instant* (the speed HUD shows the same numbers live):

- 5 steps in 199 ms, **25 steps/s**, first action 12 ms after the goal.
- Foxdive's own time per step (look + classify + act): 9–55 ms, median 53 ms. Clicks wait for 50 ms of DOM quiet (adaptive settle), which is most of it; a select took 20 ms.
- A look at the page (DOM snapshot + shield): 1.6–8.9 ms.
- No model time: the planner is scripted. The HUD says so and points to the README's measured CPU model numbers.

**Skydive comparison toggle.** I searched for a sourced per-step latency for Skydive. OpenAI publishes speed-up ratios only (17× faster response on Default, 26× on Fastest, against ChatGPT's earlier computer use; OSWorld tasks in ~2 instead of ~11 minutes). The ChatGPT help page says "designed for low latency" with no number. Millisecond figures (≈276 ms / 178 ms) circulate on blogs with no primary source. So the toggle adds **no number**; it explains this, with the two sources, and shows only Foxdive's own numbers.

## Tests

- `npm run e2e:web` (`web/e2e.mjs`, Playwright Chromium, from `file://`): **15/15** — every goal, approve and deny with real mouse clicks in the approval window, voice, takeover, Esc Esc, injection shield, tamper, settings, 1440 × 900 (no horizontal overflow, chips on one row), 390 × 844 (bottom sheet collapsed/opens, goal runs, approval card fits, deny works), the FOTW wrapper (4 tabs, demo loads in the frame, steps JSON, 1 trace and 1 cost row), and **0 console errors** across all pages. It is part of `npm run ci:local` now.
- `web/e2e-firefox.mjs` (Firefox 162 through Puppeteer/BiDi, `file://`): three goals, the form goal with 0 typing windows and the send window denied with a real click, shield, log verify, 0 console errors → `web/e2e-firefox.json`, `web/shots/firefox.png`. Not in `ci:local` (needs `FIREFOX=`).
- `npm run ci:local` with Firefox 162: green (lint, typecheck, 46 unit tests, build, zips, addons-linter 0 errors, extension E2E 28/28 in Chromium and Firefox plus the web mount, web E2E 15/15; after the round 5 change).

Screenshots in `web/shots/` (1600 × 1000 @2x; phone 390 × 844 @2x): `hero`, `voice`, `approval`, `point`, `shield`, `speed`, `log`, `mobile`, plus `takeover`, `escesc`, `settings`, `desktop-1440`, `mobile-sheet`, `mobile-approval`, `wrapper`, `firefox`. I looked at every one.

Video: `web/video/demo-raw.webm` (1600 × 1000, 66 s, mouse speed Slow: tickets, form with Deny, mail and the Model input shield line, password points, voice, takeover + Resume, Esc Esc, log tamper/undo) and `web/video/clips/1-tickets … 7-activity-log.webm`, one scene each. Playwright videos do not show the pointer, so `web/video.mjs` draws a small cursor that follows the scripted mouse. `npm run video:web` re-records them. I checked frames of the full run and of the voice clip.

## Bugs found and fixed

In Foxdive's core (they affect the extension too):

1. **Stop while paused froze the page.** `Agent.stop()` resolved the pause but left it set, so `waitIfPaused()` spun forever on a resolved promise (a microtask loop: timers and the UI stopped). Esc Esc does exactly this (the first Esc pauses). Fixed in `src/agent.ts`; new unit test runs the case in a worker with a 3 s limit, and fails without the fix.
2. **One Esc right after a page load counted as Esc Esc.** `lastEsc` started at 0, and `performance.now()` starts at 0 in each new document. Now `-Infinity` (`src/page.ts`); the web E2E checks that one Esc only pauses, right after a reload.
3. **A pointing label could appear after Stop.** A flight that finished after the stop still showed its label. The overlay now drops labels from before `release()`.
4. **Annotation notes at the top of a page covered their target.** They go below the target when there is no room above.
5. Older captions were see-through and hard to read over busy pages; they now keep a solid background.

In the demo: a takeover mid-turn skips the rest of that turn; a model would re-plan, so the scripted planner replays exactly the skipped actions. Agents that already finished are no longer "stopped" again on reload (that wrote noise into the log). The HUD resets when a run starts.

## What is not real, or not done

- No model runs in the web demo; the four plans are fixed. The form goal's attempt to send is staged.
- The browser chrome is drawn: tabs and address bar do not navigate; links inside the sites are blocked with a caption. The snapshot the planner sees says `about:srcdoc` as the page URL (the real host is used for foxgate and the approval card).
- Real speech was not tested (no microphone on the VM). Chrome's Web Speech API may send audio to Google; the demo says so next to the button and in Settings. From `file://` or with no network it falls back to the sample sentence.
- The log key is made per tab, in memory (the extension keeps a non-exportable key in IndexedDB).
- Safari was not tested.
- `web/video/*.webm` add ~39 MB to the repository.
