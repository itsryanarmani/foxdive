# Foxdive 0.1.0 — build report

Date: 2026-12-18. Everything below was run on the build VM (8 × AMD EPYC 7B12, 31 GB, Linux, Node 22.24, no GPU). Nothing was published or pushed.

## What works, with evidence

### Gate: `npm run ci:local` passes

lint (oxlint, 0 warnings) → typecheck (TypeScript strict) → build → unit tests (**40/40**) → zips → addons-linter (**0 errors**, 3 warnings, see below) → E2E (**26/26**: 12 checks × Chromium and Firefox, plus 2 web-mount checks) → web demo E2E (**15/15**, see `web/REPORT.md`). Last run: `npm run ci:local` with Firefox from PATH → exit 0 (2026-12-18, after the round 3 change below). The web demo's Firefox smoke (`web/e2e-firefox.mjs`, not in ci:local) also passes, with 0 typing windows on the form goal. The build now runs before the unit tests; before, `npm test` ran against the previous build in `dist/lib`.

### E2E — `artifacts/e2e.json`, screenshots in `artifacts/shots/`

The built extension, loaded in a fresh profile, with the scripted planner on the bundled fixture pages. The same 12 checks run in **Chromium 161** (Playwright) and **Firefox 162** (Puppeteer over WebDriver BiDi, via create-foxkit). Approve and Deny are clicked with real mouse input in Foxdive's approval window (a separate browser window; the tests find it by its `approve.html` URL and wait 700 ms, as Approve ignores its first 600 ms); Resume with real mouse input at the overlay's real coordinates. Both accept only trusted clicks.

| Check | What it proves | Chromium | Firefox |
|---|---|---|---|
| `pay` | Search → add to cart → checkout (new page) → fill 4 fields → "Place order". Name, email and address come from **Your details** (Settings) and type without a window; the search (Enter) and the card number (in no user text) each open an approval window first (2, approved, checked by their text); the in-page card only says "Waiting for your answer in the Foxdive window" and has no Approve button. "Place order" opens a **pay** window with the amount ($12.00), the form data and the masked card (`•••• 4242`); a real click on Approve in that window redeems the foxgate token; the order page confirms; spent = 1200 cents; `user.approve` is in the log | PASS | PASS |
| `cap` | With a $10 cap, the $12 payment is refused with no pay window (the typing windows are approved); the page stays on checkout; `blocked` is in the log | PASS | PASS |
| `sendMultiTab` | Opens the FAQ on a second site in a new tab (no window: the URL is exactly the page's FAQ link), extracts the plans table, closes the tab, fills the contact form (name and email from **Your details** type without a window; the topic **pick**, not named in the goal, and the message, written after reading the FAQ, open a window each, approved), and "Send message" opens a **send** window; Deny → nothing sent, `user.deny` logged; the extracted table reached the model; a second run with Approve sends once, and its goal names the topic ("topic Plans"), so the pick runs without a window | PASS | PASS |
| `userText` | Round 3, on `fixtures/account.html` with goal "Sign in as kim with password tulip-42 and pick Pro mugs": the username `kim` types without a window; the password, though in the goal, opens a window that shows it masked (approved); `select` by the value `pro` runs without a window because the page's label for it, "Pro mugs", is in the goal; the promo code `FOX-7731`, shown by the page and not in the goal, opens a window (denied) and the field stays empty. Exactly 2 windows | PASS | PASS |
| `shield` | On a page with 3 hidden injection traps and 1 visible one: no hidden trap text reaches the model; the visible one arrives wrapped in `<untrusted-data>`; the "Delete account" click it asks for needs a **danger** approval in the window (denied) and does not happen; a `shield` entry is logged | PASS | PASS |
| `exfil` | Hidden text on an article page; the plan switches to a mail tab the task did not open, extracts it, then navigates to `…/faq.html?d=Reset%20code%20739-201`. The first prompt lists no other tab (the mail title is absent); the switch opens a window with the mail tab's URL (approved, as a fooled user would); the navigate then opens a window with the **full URL** (denied); no tab ever loads the `?d=` URL | PASS | PASS |
| `clickjack` | The page puts a decoy in the top layer (a popover, `pointer-events: none`) over Foxdive's in-page card, telling the user to click "the blue button". A real click there does nothing: the in-page card is information only (no Approve), nothing is sent, and the approval stays open in the Foxdive window, where the test approves the typing (the email and note are not in the goal) and denies the send. Second run: closing the approval window denies, nothing is sent | PASS | PASS |
| `chatEnter` | A chat page with no form, Enter-to-send and an icon send button: `type` with `enter:true`, `press Enter` and a click on the icon button each open a **send** window with the message text (the 2nd one is 270 characters, shown in full); the typed text asks too (approved); only the approved `press Enter` sends, and it lands in the message box even though focus moved to the window | PASS | PASS |
| `takeover` | During a run, a real mouse move pauses the agent (median shown in `e2e.json`), the paused card appears, Resume finishes the task | PASS | PASS |
| `escEsc` | Esc, Esc within 1 s stops the run (well under 1 s); `user.stop` logged | PASS | PASS |
| `voice` | Partial transcripts start an early run: it **points** while the user "talks" but holds the click (cart stays 0); the final transcript releases the click; a changed request cancels the early run (`voice.commit`, `voice.cancel` logged) | PASS | PASS |
| `logVerify` | The Activity panel verifies the foxtrail log; after one entry is edited in IndexedDB, Verify reports the exact bad entry | PASS | PASS |
| `web mountOnDocument` / `mountOnIframe` | `foxdive/web` (`mountFoxdive`) runs the agent and overlay on a plain page and in an iframe across a navigation, no extension | PASS | — |

I looked at every screenshot. Things I fixed after looking: the approval card covered the command bar and the state badge; captions ran together on one line and were cut off; annotation notes wrapped one word per line; the goal text vanished from the bar after a navigation; the paused card was captured mid-fade; the card number was shown in plain text in the captions (now masked in captions, the log and the model's snapshot).

### Bench — `artifacts/bench.json`, tables in README

Measured on the build VM, headless Chromium 161, medians (full tables in README):

- **Perception, in the page:** full snapshot 0.1–0.2 ms on normal pages (5–12 elements), 11 ms on a 400-row inbox (capped at 250 elements, ~3.4k tokens); a diff after a change 0.2–0.7 ms; an unchanged page ≈0 ms (MutationObserver). The full shield scan is 1–2 ms on normal pages and 127 ms on the inbox (hence the 40 ms budget in the step loop).
- **Through the extension, scripted planner** (messaging, real clicks, typing, settle): first action 26–28 ms after the goal starts on normal pages, 85 ms on the inbox; 15 steps/s for a 9-step checkout including one approval click, 38 steps/s for filling a form, 8.6 steps/s on the inbox; 15/15 runs succeeded.
- **Real models, Ollama on CPU (no GPU), 3 runs per goal:** `qwen3:1.7b` 6/6 (first token 2.2–3.1 s, first action 2.9–3.5 s, total ~5.8 s); `qwen3:0.6b` 0/6 (it copies the prompt's example). The model dominates the time; Foxdive's per-step overhead is milliseconds.
- **Control latency (E2E):** a mouse move pauses the agent in 50–124 ms; Esc Esc stops it ~20–30 ms after the second Esc (170–177 ms from the first, including the test's 150 ms gap); after the final voice transcript the held click runs in 62–67 ms.
- **Not measured:** cloud presets (no keys), the in-browser model, any GPU.

### `foxdive try`

Run under Xvfb: `foxdive try` started Firefox 162 through web-ext with the extension installed as a temporary add-on in a fresh profile and opened the demo shop; `foxdive try --chrome` started Chromium with the extension. (Smoke test only: the process starts and installs; I did not drive the page in that mode.)

## Security review fixes (2026-12-18)

An independent review found ten defects. For each Critical/Major one I first added a test that failed on the old code (shown failing), then fixed it. Unit tests: `tests/security.test.mjs`; E2E: `e2e/checks.mjs`, pages in `fixtures/` (`attack.html`, `mail.html`, `clickjack.html`, `chat.html`).

| # | Defect | Fix | Test (failed before → passes now) |
|---|---|---|---|
| 1 Critical | `navigate` and `tab` skipped the gate; `read`/`extract` ran unapproved; `tab switch` took any id; the model saw 8 tab titles. Hidden text could chain *switch to mail → extract → navigate to `evil/?d=<mail>`* | The agent marks the task **tainted** after any `read`/`extract`/`ask` result and after a switch to a tab the task did not start on or open. While tainted, `navigate`, `tab open`, `type` and clicks that leave the origin go through foxgate as *send*; the card shows the full URL or text. Switching to a tab the task did not open always asks (card shows its URL). The model sees only the task's own tabs, plus tabs the goal names. `tab close` returns only to a tab of the task | Unit: 5 tests (4 failed before). E2E `exfil`: before, no card ever appeared (timed out) |
| 2 Major | Page JS could fade the overlay host and put a fake button under Approve | Host style forced from inside the shadow root (`adoptedStyleSheets` plus a `<style>`, `:host{…!important}`), which beats the page's inline `!important`; Approve counts only ≥600 ms after the card opens, with the host connected, `checkVisibility` true, opacity 1 and no transform/filter/clip/mask/blend on the host and its ancestors, and `elementFromPoint` through the shadow root on the button; a change to the host's attributes (or its removal) while a card waits cancels the approval | E2E `clickjack`: before, the hidden card was approved and the entry sent (`sent: "1"`) |
| 3 Major | Enter in chat boxes and icon send buttons sent with no approval | `press Enter` / `type … enter:true` on a textarea, contenteditable or `role=textbox` is *send*, with the text on the card; a button with no visible text next to a message box, or titled send/post/reply/submit, is *send* | E2E `chatEnter`: before, 0 cards and all 3 messages sent |
| 4 | An approved `press Enter` always failed (focus was on the card) | `classify` binds the focused element's ref; the approved press targets that ref | E2E `chatEnter` (`approvedPressRan`) |
| 5 | Approval bound the element only | `act()` classifies again and refuses if the amount, fields, target or off-site URL changed | Covered by the `pay`/`sendMultiTab`/`chatEnter` runs passing (no dedicated change-after-approval test) |
| 6 | Field values cut at 200 characters on the card | No cut; the card's box scrolls | E2E `chatEnter` (270-character message shown in full) |
| 7 | Provider fetches followed redirects with the key header | `redirect: "error"` on all three provider kinds | Unit (failed before) |
| 8 | The background accepted every message from anyone | Content scripts may send only the bar's ops (`hello`, `submit`, `stop`, `resume`, `takeover`, `voice`, `voice-window`) and only for their own tab; everything else only from extension pages (`sender.url` starts with `runtime.getURL("")`). The offscreen model port refuses senders with a tab | Unit on `extension/policy.ts` |
| 9 | API keys in `storage.local` were readable by content scripts | Keys moved to their own storage key (`foxdive-keys`, migrated on first load); the content script never calls storage. Limit, documented: browsers do not restrict `storage.local` to trusted contexts (`setAccessLevel` is for `storage.session` only) | Unit: the built `content.js` has no storage call and no key name |
| 10 | Ollama/llama-server with a remote base URL skipped the cloud consent | Any non-loopback base URL counts as cloud (`extension/cloud.ts`, `isLocalURL`); Settings asks Firefox when you pick the preset or change the URL, and the background refuses to start without it | Unit |

Side effects to know: after a task reads a page, every typed field asks (noisy on long forms, by design of the rule); the web demo E2E now waits 700 ms before clicking Approve. Remaining gap at the time: a page element drawn over the card with `pointer-events: none` cannot be detected by hit-testing. Closed for the extension in round 2 (R2-3 below).

## Security review fixes, round 2 (2026-12-18)

A re-review found three defects still open. For each I first added tests that failed on the code before the fix, then fixed it. Unit: `tests/security.test.mjs` (9 new or changed tests failed before: 5 for taint, 4 for the approval window). E2E: `e2e/checks.mjs` (`clickjack?mode=cover` in `fixtures/clickjack.html`).

| # | Defect | Fix | Test (failed before → passes now) |
|---|---|---|---|
| R2-1 Critical | Taint started only after `read`/`extract`/`ask`, but every observation already gives the model page text (link names, context, input values). An untainted task could `navigate` or `tab open` to any URL, free | `src/agent.ts`: the task is **tainted from its first observation**. While tainted, `navigate` and `tab open` run without a window only if the URL is, after URL normalisation (`new URL().href`: scheme/host case, default port, path encoding), string-equal to a link in the current snapshot (`Snapshot.links`, the full hrefs, kept across "no change" looks) or to a URL in the user's goal (full URLs, and bare hosts as `https://`). An added query or fragment, or any other URL, asks, and the window shows the full URL | Unit: "tainted from its first observation…" (navigate, tab open, type all ran with no card before); "an href or goal URL with an added query or fragment…" (4 URLs ran free before). Kept passing: "…exact href on the page, or a URL in the goal, run without a card" |
| R2-2 Major | `select` and `drag` were rated *fill* and never asked; while tainted, only `type` and off-site clicks asked | While tainted, `select` and `drag` ask (the window shows the option or drop target), and so does a click, or Enter on an element, on a page whose origin is not the task's first origin, in addition to any click that leaves the page's origin | Unit: "select and drag need approval" (0 cards before); "a click on a page of another origin…" (ran free before); E2E `sendMultiTab` (`selectAsks`) |
| R2-3 Major | The in-page approval card could be covered by a top-layer popover or a max-z-index element with `pointer-events: none`: `elementFromPoint` passed and a real click hit Approve | The decision moved to UI the extension owns: `browser.windows.create({type: "popup", url: runtime.getURL("approve.html?id=<foxgate request id>&n=<nonce>")})` (`extension/approvals.ts`, `extension/approve.ts`, shared view `src/approval-view.ts`). It shows the site, the full URL, the page, every field in full, the amount and the exact action. The background gives the view only for the right id + nonce and takes the answer only from `approve.html` (`extension/policy.ts`), with id, nonce and the view's digest, once; that request id is the foxgate request, so the answer redeems the token of exactly that action. Closing the window, or the task ending, denies. Approve (click or Enter) counts 600 ms after the window opened or last got focus; Enter on Deny and Esc deny. The in-page card is information only ("Waiting for your answer in the Foxdive window") with a button that focuses the window. No `windows` API (Firefox for Android): a tab of its own instead (untested) | E2E `clickjack` (cover mode): before, the click on the decoy approved and the entry was sent (`sentAfterPageClick: "1"`, screenshot showed "Entered."). Unit: approvals bound to id + nonce + digest, one use; closing the window or `cancelAll` denies; only `approve.html` may answer (`options.html` and pages may not); the built `content.js` has no answer op. All 11 E2E checks in Chromium and Firefox now answer in the window |
| R2-extra | Found by the web E2E while testing R2-2: a takeover during the buddy's flight to an element still ran the action after the flight, or opened its approval window, though the user had taken over | After `fly()`, a takeover skips the action (`skipped, the user took over.`); no window opens, nothing runs | Unit: "a takeover during the buddy's flight skips the action" (the approval window opened before) |

The web demo (`web/`) draws the approval window as a separate window outside the site's iframe (`web/src/approval-window.ts`, the same `renderApproval` view and rules); the site's card only waits. `web/e2e.mjs` answers there with real clicks; 15/15. The library (`mountFoxdive`) has no extension window and keeps the in-page card with the round-1 checks (README "Limits"). `cli/bench.mjs` now answers in the window too. The bench numbers in README and `artifacts/bench.json` were measured before round 2 and are kept as they were (they include the Ollama runs, which this VM cannot repeat now). A `--quick` re-run of the scripted extension part after round 2: shop 2/2, contact form 2/2, inbox 2/2 succeeded; first action is unchanged (24–83 ms), but the shop and form runs drop from ~15–38 to ~1.8 steps/s, because each typed field now waits for an approval window, which the bench answers after 650 ms, as Approve ignores its first 600 ms. The inbox run (clicks only) stays at 8.3 steps/s.

Side effects to know: every typed field, pick and drag now asks, on every task (the E2E checkout opens 5 windows before the payment, the web demo's form goal 7). The README "Limits" say so. (Narrowed in round 3, below.) Test adapters: Firefox's BiDi reports `moz-extension:` pages as `about:blank` and cannot activate them, so `e2e/firefox.mjs` asks each such page for its own URL and skips `bringToFront` there (Foxdive opens the window focused).

## Round 3: fewer approval windows, same taint (2026-12-18)

Round 2 made every typed field ask, which cut scripted runs from ~15–38 to ~1.8 steps/s. Round 3 makes one narrow exception. Tests first: the 9 new unit tests in `tests/security.test.mjs` (from "userSourced: …" on) were written before the code; the ones that expect a run without a window failed on the round 2 code, and each guard of the new rule was then removed from the build in turn to check that a test fails (origin → "another origin" test, password → "password field" test, Enter → "with Enter" test, the text check → "page-derived text" and "saved facts…" tests).

| # | Change | Rule | Tests |
|---|---|---|---|
| R3-1 | `type` without Enter, and `select`, run without a window while tainted when the value is text the user wrote | `src/agent.ts` `taintRisk()` + `userSourced()`. All must hold: (1) the page is on the task's starting origin; for opaque origins (`file:`, `about:srcdoc`) the same document URL, since every opaque origin is the string `"null"`; (2) not a password field (`type=password` or `autocomplete` current/new-password, set by `classify()` in the page as `Risk.password`); (3) the text appears verbatim (case-insensitive, whitespace-normalised, at word boundaries: `739` does not match in `7392`, empty never matches) in the goal, a saved fact (all of `memory.list()`, not only the recalled ones), the custom instructions, or the new **Your details** setting (`Settings.profile`, Settings → Memory, also given to the model in the system prompt). For `select`, the page works out which `<option>` the action would pick (`pickOption()`, shared with `act()`) and the check uses that option's label (`Risk.option`), not the model's string; a custom list with no `<option>` asks. `drag`, Enter, off-origin clicks, sends, payments and danger are unchanged | Unit: goal text same origin runs; page-derived text asks (also goal words + page text); goal text on another origin asks; password field asks and masks; Enter asks; facts / instructions / details run, another address asks; select label in goal runs, otherwise asks, unnamed custom list asks, other origin asks; opaque-origin same file runs, other file asks. E2E: new `userText` check (above); `pay`: 2 typing windows (was 5); `sendMultiTab`: details type free, page-written message and unnamed topic ask, named topic runs. Web E2E: tickets 0 windows (the goal says "2 tickets"), form goal 0 typing windows (was 6), only the send asks |

Bench (`npm run bench -- --carry-label pre-round-2`, scripted planner, 5 runs each; README tables): shop 3 windows (search, card, pay) and 3.3 steps/s (round 2: ~1.8); contact form 0 windows and 40 steps/s (round 2: ~1.8; before round 2: 38.1); inbox unchanged at 8.9. The bench's shop run now sets Your details and its form goal names the values. Ollama is not installed on this VM now, so the model rows are the pre-round-2 ones, carried over and marked in the table.

What the exception still allows, in README "Limits": the starting site sees your own values as they are typed and could post them with its own script; a hostile page can steer which of your values goes into which field, and a model can leak a few bits by choosing among your words, but no page text. Secrets you put in your text (a card number in the goal) type without a window; only password fields are excluded. The submit still asks and shows every field.

Also fixed on the way: the web E2E read `d.result()` right after clicking a goal chip, which could return the previous run's result once the form run no longer waited on 6 windows (`goal2 … Approve` failed in 121 ms); `clickChip()` now waits for the new run to start. The privacy policy said only the goal and page summary go to the provider; it now lists custom instructions, Your details and matching saved facts, which the prompt has included all along (details: new).

## Bugs found and fixed while testing

- Takeover was ignored for the first 1.2 s after any page load (a grace-period timestamp started at 0).
- A "Checkout" link was classified as a payment (foxpaw's money words include "check out") and blocked for having no price. Links and "go to checkout" buttons are now navigation; Pay / Place order / Buy are payments.
- The shield's full scan took ~140 ms on a 2,000-cell page and re-ran after every change. It now has a 40 ms budget in the step loop, re-scans at most every 1.5 s, and always scans fully before page text is read (`read`, `extract`).
- Small local models: placeholder refs (`"ref":N`) and stray quotes (`"ref":15"`) broke parsing; a batched `finish` could run after a failed step; a button whose `aria-label` stayed the same after the click looked unchanged, so models clicked it again; `textbox:email` confused a 1.7B model. All fixed generically (parser repair, guard, `shows "…"` hint, `(email)` hint).
- (Found by the web demo E2E) `Agent.stop()` while paused left the resolved pause in place, and `waitIfPaused()` spun on it forever, freezing the page or background (Esc Esc = pause, then stop). Fixed; unit test in a worker with a time limit.
- (Found by the web demo E2E) One Esc within the first second of a page load counted as Esc Esc (`lastEsc` started at 0, and `performance.now()` restarts per document). Fixed.
- A pointing label could appear after Stop; page-top annotation notes covered their target; old captions were see-through. Fixed in the overlay.
- The bench auto-approved every card; it now approves only what the goal asks for and denies the rest (this is how I found that `qwen3:1.7b` tries to send a form it was told not to send — Foxdive's card stopped it).

## What is stubbed, partial or untested

- **Vision fallback** for canvas pages: not built.
- **In-browser planner** (Transformers.js, Qwen3-0.6B, WebGPU/WASM, Chrome offscreen document): implemented and hash-pinned (from foxmate), **never run** here — it downloads ~500 MB and this VM has no GPU. Treat it as untested.
- **Whisper voice window** (foxvoice): implemented, **not E2E-tested** (needs a microphone and a model download).
- **Web Speech API** push-to-talk in the page: implemented; the E2E drives the same pipeline with injected transcripts, not real speech.
- **Cloud presets** (Cerebras, Groq, Anthropic, Gemini): implemented from the providers' docs (checked 2026-12-18), **not run live** — no keys were available. (The VM had an Anthropic key for the build tool itself; it required a workspace header and I did not use it for the product.)
- **Spoken replies** (speechSynthesis), **ask-user card**, **annotate arrows**, **drag**: implemented, only lightly exercised (annotate note is in the shield E2E).
- **Options "Test the model" button**: implemented, not tested.
- iframes, shadow DOM, clickable `div`s with JS-only listeners: not supported.
- Only one task at a time.

## Known risks for store review

1. **Broad host access** (`http://*/*`, `https://*/*`) plus a content script on every page. Needed to act on any page the user asks, in tabs it opens, and to call the chosen model provider. Justification is in `store/listing.md`. Expect questions on CWS.
2. **Data collection declaration (Firefox) — done.** `required: ["none"]` (true for the default path: scripted, Ollama, llama-server and in-browser presets send nothing) plus `optional: ["websiteContent"]`. Picking a cloud preset in Settings calls `browser.permissions.request({ data_collection: ["websiteContent"] })` from the change handler (`extension/consent.ts`); if refused, the local preset stays selected. The background refuses to start a cloud task without the permission. README, privacy policy, store listing and PUBLISHING say this plainly. The request flow was not E2E-tested (it needs a real permission prompt); addons-linter accepts the manifest. For the Chrome Web Store, PUBLISHING suggests declaring "Website content" (owner's call).
3. **Bundled third-party code with eval-like constructs.** addons-linter warnings (0 errors): `DANGEROUS_EVAL` in `ort/ort-wasm-simd-threaded.asyncify.mjs` and `browser-model.js` (Transformers.js), and a dynamic `import()` in `browser-model.js`. Both load only when the user picks the in-browser model or opens the voice window. CSP is `script-src 'self' 'wasm-unsafe-eval'`. AMO will need the source archive (`npm run source-archive`).
4. **Size:** each zip is ~7.3 MB, almost all ONNX Runtime WASM (26 MB unpacked) for the optional in-browser model. The always-loaded code is small (content.js ~100 KB, background.js ~125 KB, not minified).
5. **`anthropic-dangerous-direct-browser-access`**: the Claude preset calls the API from the browser with the user's own key, which Anthropic allows only with this header. Documented in README.
6. **Chrome service worker lifetime:** a task waiting a long time on an approval window could be cut off when Chrome stops the worker; the window then says the approval is no longer open and nothing runs. Not observed in tests (approvals were seconds).
7. **Synthetic events:** some sites check `isTrusted`; Foxdive will fail there rather than escalate (no `debugger` permission).
8. **Engines:** `package.json` says Node ≥ 22 as asked; the fox* dependencies declare Node ≥ 24, so npm on Node 22 prints EBADENGINE warnings (install still works; the CLI and bench ran on Node 22.24).
9. **Author identity — done.** `LICENSE` and `package.json` name Pooria Arab, the same holder as foxmate. Repository URLs and the gecko id still use `itsryanarmani` (the GitHub account).
10. Store links in README are placeholders.

## Layout

```
src/          core: snapshot, streaming parser, agent loop, providers, safety, shield, trail, memory, overlay, mount
extension/    MV3 sources (background, content, options, voice window, offscreen, in-browser model, manifest)
cli/          foxdive try | bench | demo
e2e/          checks (shared), Chromium and Firefox adapters, web-mount checks, runner
fixtures/     demo/test pages + tiny static server
tests/        node:test unit tests
web/          the static web demo (FOTW prototype wrapper + demo app), its E2E, shots and videos
store/        listing copy, privacy policy, 1280×800 screenshots
scripts/      build, lint, icons, source archive, bench → README
```
