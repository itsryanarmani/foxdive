// The scripted planner: no model. It plays a fixed plan, one turn per model
// call, and streams it as JSON Lines in small chunks, so the streaming parser,
// the safety gate and the overlay run exactly as with a real model. Used by
// the E2E test, the bench and the web demo.
import type { Action, ChatMessage, Provider } from "./types.js";

export type ScriptTurn = (Partial<Action> & { tool: Action["tool"] })[] | string;

export interface ScriptOptions {
  /** Characters per chunk. Default 24. */
  chunk?: number;
  /** Delay between chunks, ms (simulates model speed). Default 0. */
  delayMs?: number;
  /** Delay before the first chunk, ms (simulates time to first token). Default 0. */
  firstTokenMs?: number;
}

export interface ScriptedProvider extends Provider {
  /** Every prompt the planner received, for tests. */
  prompts: ChatMessage[][];
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (ms <= 0) return resolve();
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason ?? new DOMException("Aborted", "AbortError")); }, { once: true });
});

export function scriptedProvider(script: ScriptTurn[], opts: ScriptOptions = {}): ScriptedProvider {
  let turn = 0;
  const prompts: ChatMessage[][] = [];
  const size = opts.chunk ?? 24;
  return {
    id: "scripted",
    label: "Scripted (no model)",
    prompts,
    async *stream(messages, signal) {
      prompts.push(messages.map((m) => ({ ...m })));
      const t = script[turn++] ?? [{ tool: "finish", summary: "The script has no more steps." }];
      const text = typeof t === "string" ? t : t.map((a) => JSON.stringify(a)).join("\n");
      await sleep(opts.firstTokenMs ?? 0, signal);
      for (let i = 0; i < text.length; i += size) {
        if (signal.aborted) return;
        yield text.slice(i, i + size);
        if (opts.delayMs) await sleep(opts.delayMs, signal);
        else if (i % (size * 8) === 0) await Promise.resolve();
      }
    },
  };
}

/** Reads a script from JSON text: an array of turns. */
export function parseScript(json: string): ScriptTurn[] {
  const v = JSON.parse(json) as unknown;
  if (!Array.isArray(v)) throw new Error("A script is a JSON array of turns.");
  return v.map((t) => (typeof t === "string" ? t : Array.isArray(t) ? t : [t])) as ScriptTurn[];
}
