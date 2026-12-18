# Store listing — Foxdive 0.1.0

Use the same copy on addons.mozilla.org (AMO) and the Chrome Web Store (CWS).

## Name

Foxdive

## Summary (113 characters; AMO limit 250, CWS limit 132)

Drive any web page by voice or text, fast. Your model, your keys, local-first. Approves sends and payments first.

## Description

Foxdive is an AI agent that drives the web page in front of you. Speak or type what you want, and Foxdive clicks, types, scrolls and points for you, at the speed of thought.

**Fast because it reads the page, not pixels.** Foxdive reads the page structure (buttons, links, fields) in a fraction of a millisecond on normal pages. Small, fast text models are enough, and each action runs the moment the model writes it.

**You stay in control.**
- A blue cursor buddy shows what Foxdive is about to touch, and points with a label when you ask "where is…?".
- Move your mouse or press a key, and Foxdive pauses. Press Resume to go on.
- Press Esc twice to stop everything.
- Sending a form with your data, posting, deleting, and paying always show you the exact action first. Nothing goes out until you click Approve.
- A spending cap per task (default $50) refuses payments above it.
- A prompt-injection shield hides page text you cannot see, and marks text that tries to give orders to an AI, before the model reads the page.
- Every step goes into a tamper-evident activity log that you can verify and export.

**Your model, your keys.** Pick a preset:
- Fastest: Cerebras or Groq (your API key).
- Smart: Anthropic Claude Haiku or Google Gemini Flash (your API key).
- Local: Ollama or llama-server on your computer.
- In-browser: a small model that runs inside the browser (WebGPU when available).
- Scripted: a no-model demo.

Keys stay in the extension's storage. Requests go straight from your browser to the provider you pick. There is no Foxdive server, no account, no analytics.

**Voice.** Hold the mic button to talk. In Chrome, Foxdive starts planning on your words while you are still talking (it only points and reads until you stop). In Firefox, the voice window turns speech into text with Whisper on your computer.

**Memory.** Short custom instructions, saved facts and your details (name, email, address), with a Reset button. Only text from your goal types into fields on the site a task started on without asking; your saved details and anything it would type from page text ask first.

Open source (MIT): https://github.com/itsryanarmani/foxdive

Limits in 0.1: no screenshots or vision (pages drawn on a canvas are not understood), top frame only (no iframes), and actions are synthetic events, which a few sites ignore.

## Categories

- AMO: Other (secondary: Shopping)
- CWS: Productivity → Workflow & Planning (or Tools)

## Support / homepage

- Homepage: https://github.com/itsryanarmani/foxdive
- Support: https://github.com/itsryanarmani/foxdive/issues

## Screenshots (1280×800, from the E2E run)

1. `screenshots/1-cursor-buddy.png` — The cursor buddy points at the blue mug while Foxdive explains.
2. `screenshots/2-approve-payment.png` — A payment waits for your click: amount, form data, exact action.
3. `screenshots/3-approve-send.png` — Sending a support message waits for approval; the FAQ price came from a second tab.
4. `screenshots/4-shield.png` — The page told the AI to delete your account. Foxdive marked it and asked you.
5. `screenshots/5-takeover.png` — You moved the mouse; Foxdive paused and waits for Resume.
6. `screenshots/6-activity-log.png` — The verified activity log.

## Permissions (justifications for review)

| Permission | Why |
|---|---|
| `storage` | Settings, API keys, the scripted demo plan. Local only. |
| `scripting` | Inject the content script into tabs that were open before install, so the agent can work there. |
| Host access `http://*/*`, `https://*/*` | Foxdive reads and acts on the pages you ask it to work on, in any tab it opens; and it calls the model provider you picked (Cerebras, Groq, Anthropic, Google, or Ollama/llama-server on 127.0.0.1) directly from the extension. |
| `offscreen` (Chrome only) | Runs the optional in-browser model in an offscreen document, because a service worker has no WebGPU. Not used unless the user picks the in-browser planner. |

Data collection (Firefox `data_collection_permissions`): required `none`, optional `websiteContent`. With the default and local presets nothing leaves the computer. Page content goes to a cloud model provider only when the user picks a cloud preset; Firefox then asks the user for the website-content permission, and if they refuse, Foxdive keeps the local preset.

## Privacy policy

See `privacy-policy.md`.
