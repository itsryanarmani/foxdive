// The verifiable log. Every goal, action, approval, shield finding and result
// becomes one foxtrail entry: hash-chained and HMAC-signed, so an edit or a
// removed middle entry shows up when the Activity panel verifies the log.
import { IdbStore, idbKey, Log, MemoryStore, generateKey, type Entry, type Store } from "foxtrail";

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

/** A log in memory (web demo, bench, tests). The web demo passes its own store so it can show a tampered entry failing Verify. */
export async function memoryTrail(store: Store = new MemoryStore()): Promise<Trail> {
  return wrap(new Log({ store, key: await generateKey() }));
}

/** One line for an entry in an Activity panel (extension options page, web demo). */
export function describeEntry(kind: string, data: Record<string, unknown>): string {
  if (kind === "user.goal") return String(data.goal);
  if (kind === "step") {
    const a = data.action as Record<string, unknown>;
    const target = a.ref !== undefined ? ` [${a.ref}]` : a.name ? ` “${a.name}”` : a.url ? ` ${a.url}` : "";
    const scope = data.scope && data.scope !== "read" ? ` (${data.scope})` : "";
    return `${a.tool}${target}${scope}${data.note ? ` — ${data.note}` : ""}`;
  }
  if (kind === "user.stop" || kind === "user.takeover") return String(data.reason ?? "");
  if (kind === "user.resume") return "You resumed";
  if (kind.startsWith("voice.")) return String(data.goal ?? "");
  if (kind === "user.approve" || kind === "user.deny") return `request ${String(data.id).slice(0, 8)}…`;
  if (kind === "approval.ask") return String(data.text).split("\n")[0] ?? "";
  if (kind === "blocked") return String(data.reason);
  if (kind === "shield") return `${data.hidden} hidden, ${data.instructions} suspicious blocks ignored`;
  if (kind === "finish") return `${data.ok ? "done" : "not done"}: ${data.summary}`;
  return JSON.stringify(data).slice(0, 140);
}
