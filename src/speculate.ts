// Acting while the user talks (as Skydive does). Partial transcripts arrive
// while the user speaks. When the words have been stable for a moment and look
// like a whole request, a run starts on them at once: the model plans, and
// look-only actions (point, scroll, read) run, but page-changing actions wait.
// If the final transcript is the same request, the waiting actions run the
// moment the user stops talking — no model wait. If the words change, that
// run is cancelled and a new one starts.
export interface SpeculativeRun {
  holdChanges(): void;
  release(): void;
  stop(reason?: string): void;
}

export interface SpeculateOptions {
  /** Starts a run on a goal and returns its handle. */
  start(goal: string): SpeculativeRun;
  /** ms the partial words must stay the same before a run starts. Default 350. */
  stableMs?: number;
  /** Fewest words for a request. Default 3. */
  minWords?: number;
  onEvent?(e: { type: "start" | "cancel" | "commit" | "restart"; goal: string }): void;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim();

export class Speculator {
  private run: SpeculativeRun | null = null;
  private goal = "";
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private o: SpeculateOptions) {}

  /** A partial transcript. */
  partial(text: string) {
    clearTimeout(this.timer);
    const n = norm(text);
    if (this.run && !n.startsWith(norm(this.goal))) this.cancel();
    if (this.run && n === norm(this.goal)) return;
    this.timer = setTimeout(() => this.begin(text), this.o.stableMs ?? 350);
  }

  private begin(text: string) {
    const n = norm(text);
    if (n.split(" ").length < (this.o.minWords ?? 3)) return;
    if (this.run && n === norm(this.goal)) return;
    if (this.run) { this.cancel(); this.o.onEvent?.({ type: "restart", goal: text }); }
    this.goal = text;
    this.run = this.o.start(text);
    this.run.holdChanges();
    this.o.onEvent?.({ type: "start", goal: text });
  }

  /** The final transcript. Resolves which way it went. */
  final(text: string): "committed" | "restarted" {
    clearTimeout(this.timer);
    if (this.run && norm(text) === norm(this.goal)) {
      this.run.release();
      this.o.onEvent?.({ type: "commit", goal: text });
      this.run = null;
      return "committed";
    }
    this.cancel();
    this.goal = text;
    this.o.start(text);
    this.o.onEvent?.({ type: "restart", goal: text });
    return "restarted";
  }

  cancel() {
    clearTimeout(this.timer);
    if (!this.run) return;
    this.run.stop("The request changed while you talked");
    this.o.onEvent?.({ type: "cancel", goal: this.goal });
    this.run = null;
  }
}
