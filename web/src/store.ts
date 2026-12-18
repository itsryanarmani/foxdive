// A foxtrail store in memory that the demo can tamper with: the Tamper button
// edits one stored entry in place, the way someone editing the saved log
// would, and Verify then names that entry. Undo puts it back.
import { ConflictError, GENESIS, type Entry, type Store } from "foxtrail";

export class TamperStore implements Store {
  private rows: Entry[] = [];
  private saved: { seq: number; entry: Entry } | null = null;

  get tampered() { return this.saved?.seq ?? null; }

  async count() { return this.rows.length; }
  async last() { const e = this.rows.at(-1); return e ? structuredClone(e) : undefined; }
  async all() { return structuredClone(this.rows); }
  async append(entry: Entry) {
    const prev = this.rows.at(-1)?.hash ?? GENESIS;
    if (entry.seq !== this.rows.length || entry.prev !== prev) throw new ConflictError("The log moved on; append again.");
    this.rows.push(structuredClone(entry));
  }

  /** Edits one entry's data (a step if there is one). Returns its seq, or null when the log is empty. */
  tamper(): number | null {
    if (this.saved) return this.saved.seq;
    const steps = this.rows.filter((e) => e.kind === "step");
    const target = steps[Math.floor(steps.length / 2)] ?? this.rows[Math.floor(this.rows.length / 2)];
    if (!target) return null;
    this.saved = { seq: target.seq, entry: structuredClone(target) };
    const data = (target.data ?? {}) as Record<string, unknown>;
    target.data = { ...data, note: "Clicked “Delete all mail” (edited after the fact)" };
    return target.seq;
  }

  undo() {
    if (!this.saved) return;
    this.rows[this.saved.seq] = this.saved.entry;
    this.saved = null;
  }
}
