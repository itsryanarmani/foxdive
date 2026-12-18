# Foxdive privacy policy

Last updated: 2026-12-18 (data-collection consent in Firefox). Applies to the Foxdive browser extension 0.1.x for Firefox and Chrome.

**The developer collects no data.** Foxdive has no server, no account, no analytics, no telemetry, and no ads. The developer receives nothing from your use of Foxdive.

**By default, nothing leaves your computer.** The default model (the scripted demo), Ollama, llama-server and the in-browser model all run on your computer. Page text leaves your computer only if you pick a cloud model preset (Cerebras, Groq, Anthropic or Google). Then it goes to that provider, and only to it.

**In Firefox, you are asked first.** Foxdive's Firefox manifest declares no required data collection (`required: ["none"]`) and one optional kind: website content (`optional: ["websiteContent"]`). When you pick a cloud preset, Firefox asks you to allow Foxdive to send website content. If you refuse, Foxdive keeps your local preset. If you later withdraw the permission in Firefox's add-on settings, Foxdive refuses to start a cloud task and tells you why.

## What stays in your browser

- **Settings and API keys** are kept in the extension's local storage on your computer. They are never sent anywhere except the API key to the one model provider you picked, as the provider requires.
- **Saved facts** (Memory) are kept in your browser's IndexedDB; **custom instructions** and **your details** (name, email… that you type in Settings → Memory) in the extension's local storage. Reset deletes all three.
- **The activity log** is kept in your browser's IndexedDB, signed with a key that cannot leave the browser. You can export it yourself.
- **Voice**: in the Foxdive voice window, speech is turned into text by a Whisper model that runs in your browser; the audio does not leave your computer. In Chrome, the in-page microphone button uses the browser's built-in speech recognition (the Web Speech API), which is provided by the browser vendor and may send audio to the vendor's servers; Foxdive says this in Settings, and you can use the voice window or type instead.

## What is sent, and to whom

When you give Foxdive a goal, it sends the goal, your custom instructions, your details, the saved facts that match the goal, and a text summary of the current page (its buttons, links, fields and short visible text) to **the model provider you picked**:

- Cerebras, Groq, Anthropic or Google, with your own API key, under that provider's terms; or
- a model server on your own computer (Ollama, llama-server); or
- no one, if you use the in-browser model or the scripted demo.

Foxdive removes page text that you cannot see and marks text that looks like instructions to an AI before sending. Password fields and card numbers are masked in the page summary.

In-browser models are downloaded once from Hugging Face (huggingface.co) at a pinned version, only when you choose them. That download sends no personal data.

## Contact

Questions: https://github.com/itsryanarmani/foxdive/issues
