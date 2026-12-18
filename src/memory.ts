// Memory, as Skydive has it: short custom instructions plus saved facts, with
// a reset. Facts live in foxmemory. The embedder is a tiny hashed
// bag-of-words that runs in microseconds: no model download, nothing leaves
// the browser. foxmemory's word index does the rest.
import { createMemory, indexedDbStore, memoryStore, type FoxMemory } from "foxmemory";

const DIM = 256;
function hash(word: string): number {
  let h = 2166136261;
  for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), 16777619);
  return (h >>> 0) % DIM;
}
const STOP = new Set(["the", "a", "an", "to", "of", "and", "or", "my", "i", "is", "in", "on", "for", "me", "it", "at", "be", "with"]);

/** A deterministic local embedder: hashed word counts, L2-normalised. */
export const hashEmbedder = {
  async embed(texts: string[]) {
    const vectors = texts.map((t) => {
      const v = Array.from({ length: DIM }, () => 0);
      for (const w of t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) if (!STOP.has(w)) v[hash(w)]! += 1;
      const n = Math.hypot(...v) || 1;
      return v.map((x) => x / n);
    });
    return { model: "foxdive-hash-256", vectors };
  },
};

export interface Memories {
  remember(text: string): Promise<void>;
  recall(goal: string, k?: number): Promise<string[]>;
  list(): Promise<{ id: string; text: string }[]>;
  forget(id: string): Promise<void>;
  reset(): Promise<void>;
}

function wrap(m: FoxMemory): Memories {
  return {
    remember: async (text) => { await m.remember(text.slice(0, 500), { kind: "fact", source: "user" }); },
    recall: async (goal, k = 5) => (await m.recall(goal, { k })).map((h) => h.memory.text),
    list: async () => (await m.list()).map((x) => ({ id: x.id, text: x.text })),
    forget: async (id) => { await m.forget(id); },
    reset: async () => { await m.clear(); },
  };
}

export const openMemories = (name = "foxdive-memory"): Memories => wrap(createMemory({ store: indexedDbStore(name), embedder: hashEmbedder }));
export const memoryMemories = (): Memories => wrap(createMemory({ store: memoryStore(), embedder: hashEmbedder }));
