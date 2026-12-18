// Chrome only: the in-browser model runs here, because a service worker has
// no WebGPU and cannot start the ONNX Runtime workers. The background streams
// tokens from it over a port.
import type { ChatMessage } from "../src/types.js";

const ext = (globalThis as unknown as { chrome: { runtime: { onConnect: { addListener(f: (port: Port) => void): void } } } }).chrome;
interface Port { name: string; postMessage(m: unknown): void; onMessage: { addListener(f: (m: { messages: ChatMessage[]; model: string }) => void): void }; onDisconnect: { addListener(f: () => void): void } }

ext.runtime.onConnect.addListener((port) => {
  if (port.name !== "model") return;
  const ctl = new AbortController();
  port.onDisconnect.addListener(() => ctl.abort());
  port.onMessage.addListener(async ({ messages, model }) => {
    try {
      const m = (await import("./browser-model.js" as string)) as { generate: (a: ChatMessage[], b: string, c: (t: string) => void, d: AbortSignal) => Promise<void> };
      await m.generate(messages, model, (token) => port.postMessage({ token }), ctl.signal);
      port.postMessage({ done: true });
    } catch (e) {
      port.postMessage({ error: (e as Error).message ?? String(e) });
    }
  });
});
