// The verifiable log. Every goal, action, approval, shield finding and result
// becomes one foxtrail entry: hash-chained and HMAC-signed, so an edit or a
// removed middle entry shows up when the Activity panel verifies the log.
import { IdbStore, idbKey, Log, MemoryStore, generateKey, type Entry } from "foxtrail";

export interface Trail {
  add(kind: string, data: Record<string, unknown>): Promise<void>;
  entries(): Promise<Entry[]>;
  verify(): Promise<{ ok: boolean; count?: number; index?: number; reason?: string; message?: string }>;
  exportJsonl(): Promise<string>;
}

function wrap(log: Log): Trail {
  // Appends run one at a time; a failed append must not stop the agent.
  return {
    add: (kind, data) => log.append({ actor: kind.startsWith("user.") ? "user" : "foxdive", kind, data: JSON.parse(JSON.stringify(data)) }).then(() => undefined, (e: unknown) => console.warn("foxdive trail:", e)),
    entries: () => log.entries(),
    verify: async () => {
      const v = await log.verify();
      return v.ok ? { ok: true, count: v.count } : { ok: false, index: v.index ?? undefined, reason: v.reason, message: v.message };
    },
    exportJsonl: () => log.exportJsonl(),
  };
}

/** A log in IndexedDB with a key that JavaScript cannot export (extension). */
export async function openTrail(name = "foxdive-trail"): Promise<Trail> {
  const key = await idbKey(`${name}-key`);
  const store = await IdbStore.open(name);
  return wrap(new Log({ store, key }));
}

/** A log in memory (web demo, bench, tests). */
export async function memoryTrail(): Promise<Trail> {
  return wrap(new Log({ store: new MemoryStore(), key: await generateKey() }));
}
