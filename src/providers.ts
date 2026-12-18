// Model providers. Each one streams the reply text as it arrives. Requests go
// straight from the extension (or the page) to the provider the user picked;
// there is no Foxdive server. Keys live only in extension storage.
import type { ChatMessage, Provider } from "./types.js";

export type PresetId = "cerebras" | "groq" | "claude" | "gemini" | "ollama" | "llama-fast" | "browser" | "scripted";

export interface Preset {
  id: PresetId;
  /** Skydive-style speed group shown in Settings. */
  group: "Fastest" | "Smart" | "Local" | "In-browser" | "Scripted";
  label: string;
  kind: "openai" | "anthropic" | "ollama" | "browser" | "scripted";
  baseURL: string;
  model: string;
  needsKey: boolean;
  /** Where to get a key, or how to start the server. */
  hint: string;
  /** Extra request body fields. */
  body?: Record<string, unknown>;
}

// Model names checked on 2026-12-18 (provider docs and model lists). All are
// editable in Settings, because providers rename and retire models often.
export const PRESETS: Preset[] = [
  { id: "cerebras", group: "Fastest", label: "Cerebras · gpt-oss-120b", kind: "openai", baseURL: "https://api.cerebras.ai/v1", model: "gpt-oss-120b", needsKey: true, hint: "Key from cloud.cerebras.ai. Other model: qwen-3.8-27b.", body: { reasoning_effort: "low" } },
  { id: "groq", group: "Fastest", label: "Groq · openai/gpt-oss-20b", kind: "openai", baseURL: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-20b", needsKey: true, hint: "Key from console.groq.com. Other model: openai/gpt-oss-120b.", body: { reasoning_effort: "low" } },
  { id: "claude", group: "Smart", label: "Anthropic · claude-haiku-5-5", kind: "anthropic", baseURL: "https://api.anthropic.com/v1", model: "claude-haiku-5-5", needsKey: true, hint: "Key from console.anthropic.com." },
  { id: "gemini", group: "Smart", label: "Google · gemini-3.8-flash", kind: "openai", baseURL: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-3.8-flash", needsKey: true, hint: "Key from aistudio.google.com." },
  { id: "ollama", group: "Local", label: "Ollama · qwen3:0.6b", kind: "ollama", baseURL: "http://127.0.0.1:11434", model: "qwen3:0.6b", needsKey: false, hint: "Run: ollama pull qwen3:0.6b, then start Ollama with OLLAMA_ORIGINS=moz-extension://*,chrome-extension://*" },
  { id: "llama-fast", group: "Local", label: "llama-server · Qwen4-35B-A3B (fast)", kind: "openai", baseURL: "http://127.0.0.1:8080/v1", model: "", needsKey: false, hint: "Run: llama-server -hf unsloth/Qwen4-35B-A3B-GGUF:UD-IQ4_XS --jinja -ngl 99 -fa on -c 32768", body: { temperature: 0, chat_template_kwargs: { enable_thinking: false } } },
  { id: "browser", group: "In-browser", label: "In-browser · Qwen3-0.6B (WebGPU/WASM)", kind: "browser", baseURL: "", model: "onnx-community/Qwen3-0.6B-ONNX", needsKey: false, hint: "Downloads about 500 MB once, from pinned, hash-checked files. Slow on CPU." },
  { id: "scripted", group: "Scripted", label: "Scripted (no model)", kind: "scripted", baseURL: "", model: "", needsKey: false, hint: "Plays a fixed plan. For demos and tests." },
];

export interface ProviderConfig {
  preset: PresetId;
  apiKey?: string;
  model?: string;
  baseURL?: string;
  /** Overrides fetch (tests, bench). */
  fetch?: typeof fetch;
}

export class ProviderError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "ProviderError";
  }
}

/** Reads a fetch body as lines. */
async function* lines(res: Response): AsyncIterable<string> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      yield buf.slice(0, i).replace(/\r$/, "");
      buf = buf.slice(i + 1);
    }
  }
  if (buf) yield buf;
}

async function check(res: Response, who: string) {
  if (res.ok) return;
  let detail = "";
  try { detail = (await res.text()).slice(0, 300); } catch { /* no body */ }
  const hint = res.status === 401 || res.status === 403 ? " Check the API key in Settings." : res.status === 404 ? " Check the model name in Settings." : res.status === 429 ? " The provider is rate-limiting you; wait a moment." : "";
  throw new ProviderError(res.status, `${who} answered ${res.status}.${hint} ${detail}`.trim());
}

function openai(p: Preset, c: ProviderConfig): Provider {
  const f = c.fetch ?? globalThis.fetch.bind(globalThis);
  const base = (c.baseURL || p.baseURL).replace(/\/+$/, "");
  const model = c.model || p.model;
  return {
    id: p.id,
    label: p.label,
    async *stream(messages, signal) {
      const res = await f(`${base}/chat/completions`, {
        method: "POST",
        signal,
        credentials: "omit",
        // A redirect would carry the key header to another host.
        redirect: "error",
        headers: { "content-type": "application/json", ...(c.apiKey ? { authorization: `Bearer ${c.apiKey}` } : {}) },
        body: JSON.stringify({ model: model || undefined, messages, stream: true, max_tokens: 1024, ...p.body }),
      });
      await check(res, p.label);
      for await (const line of lines(res)) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") return;
        try {
          const j = JSON.parse(data);
          const t = j.choices?.[0]?.delta?.content;
          if (t) yield t as string;
        } catch { /* keep-alive or partial */ }
      }
    },
  };
}

function anthropic(p: Preset, c: ProviderConfig): Provider {
  const f = c.fetch ?? globalThis.fetch.bind(globalThis);
  const base = (c.baseURL || p.baseURL).replace(/\/+$/, "");
  return {
    id: p.id,
    label: p.label,
    async *stream(messages, signal) {
      const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
      const rest = messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content }));
      const res = await f(`${base}/messages`, {
        method: "POST",
        signal,
        credentials: "omit",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          "x-api-key": c.apiKey ?? "",
          "anthropic-version": "2026-10-21",
          // Needed for a call from a browser; the key is the user's own and stays in the extension.
          "anthropic-dangerous-direct-browser-access": "true",
        },
        // Thinking off and low effort: Foxdive wants the first action fast.
        body: JSON.stringify({ model: c.model || p.model, max_tokens: 1024, system, messages: rest, stream: true, thinking: { type: "disabled" } }),
      });
      await check(res, p.label);
      for await (const line of lines(res)) {
        if (!line.startsWith("data:")) continue;
        try {
          const j = JSON.parse(line.slice(5));
          if (j.type === "content_block_delta" && j.delta?.type === "text_delta") yield j.delta.text as string;
          else if (j.type === "error") throw new ProviderError(500, `${p.label}: ${j.error?.message ?? "stream error"}`);
          else if (j.type === "message_stop") return;
        } catch (e) {
          if (e instanceof ProviderError) throw e;
        }
      }
    },
  };
}

function ollama(p: Preset, c: ProviderConfig): Provider {
  const f = c.fetch ?? globalThis.fetch.bind(globalThis);
  const base = (c.baseURL || p.baseURL).replace(/\/+$/, "").replace(/\/v1$/, "");
  return {
    id: p.id,
    label: p.label,
    async *stream(messages, signal) {
      // The native API, because it takes think:false (no hidden reasoning before the first action).
      const res = await f(`${base}/api/chat`, {
        method: "POST",
        signal,
        credentials: "omit",
        redirect: "error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: c.model || p.model, messages, stream: true, think: false, options: { temperature: 0, num_predict: 1024 } }),
      });
      if (res.status === 403) throw new ProviderError(403, "Ollama blocked the extension. Start it with OLLAMA_ORIGINS=moz-extension://*,chrome-extension://*");
      await check(res, p.label);
      for await (const line of lines(res)) {
        if (!line.trim()) continue;
        try {
          const j = JSON.parse(line);
          if (j.message?.content) yield j.message.content as string;
          if (j.done) return;
        } catch { /* partial */ }
      }
    },
  };
}

/** True for a base URL on this computer (loopback). Anything else sends page text off the device. */
export function isLocalURL(url: string): boolean {
  let host: string;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return false; }
  return host === "localhost" || host === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(host);
}

/** Makes a provider from settings. `browser` and `scripted` are built by the caller. */
export function createProvider(c: ProviderConfig): Provider {
  const p = PRESETS.find((x) => x.id === c.preset);
  if (!p) throw new Error(`Foxdive has no model preset "${c.preset}".`);
  if (p.needsKey && !c.apiKey) throw new ProviderError(401, `${p.label} needs an API key. Add it in Foxdive Settings.`);
  if (p.kind === "openai") return openai(p, c);
  if (p.kind === "anthropic") return anthropic(p, c);
  if (p.kind === "ollama") return ollama(p, c);
  throw new Error(`The ${p.label} provider is built by the host (extension or page).`);
}

/** A provider made from a function that returns the whole reply; streams it in small pieces. */
export function textProvider(id: string, label: string, run: (messages: ChatMessage[], signal: AbortSignal) => Promise<string> | AsyncIterable<string>): Provider {
  return {
    id,
    label,
    async *stream(messages, signal) {
      const out = run(messages, signal);
      if (typeof (out as AsyncIterable<string>)[Symbol.asyncIterator] === "function") yield* out as AsyncIterable<string>;
      else yield await (out as Promise<string>);
    },
  };
}
