// The page runtime: everything Foxdive does inside one document. Perception,
// the shield, actions, the overlay, and the user controls (takeover, Esc Esc,
// Alt+Space). The extension's content script wraps it in messages; the web
// demo calls it directly.
import { act, fingerprint, resolve } from "./actions.js";
import { Overlay, type MouseSpeed, type OverlayCallbacks } from "./overlay/overlay.js";
import { classify } from "./safety.js";
import { createShield, type Shield } from "./shield.js";
import { createPerceiver, type Perceiver } from "./snapshot.js";
import type { ViewOptions } from "./agent.js";
import type { Action, ActionResult, AgentState, El, Observation, Risk } from "./types.js";

export interface PageOptions extends OverlayCallbacks {
  speed?: MouseSpeed;
  /** Read replies aloud with speechSynthesis. */
  speak?: boolean;
  /** The user moved the mouse or pressed a key while the agent ran. */
  onTakeover?(why: string): void;
  /** Esc twice within one second. */
  onEscEsc?(): void;
  /** Alt+Space. Default: toggles the bar. */
  onToggle?(): void;
  /** Accept synthetic clicks on Approve (web demo only; never in the extension). */
  allowUntrusted?: boolean;
}

export class PageRuntime {
  readonly perceiver: Perceiver;
  readonly shield: Shield;
  private ov: Overlay | null = null;
  /** -Infinity, not 0: performance.now() starts at 0 in each new document, so 0 would make the first Esc count as a second one. */
  private lastEsc = Number.NEGATIVE_INFINITY;
  private moved = 0;
  private lastMove: { x: number; y: number } | null = null;
  private running = false;
  private teardown: (() => void)[] = [];

  constructor(readonly doc: Document, private o: PageOptions = {}) {
    this.perceiver = createPerceiver(doc);
    this.shield = createShield(doc, this.perceiver);
    this.installControls();
  }

  get overlay(): Overlay {
    if (!this.ov || !this.ov.host.isConnected) {
      this.ov = new Overlay(this.doc, this.o);
      this.ov.speed = this.o.speed ?? "normal";
      this.ov.allowUntrusted = !!this.o.allowUntrusted;
    }
    return this.ov;
  }

  setOptions(o: Partial<PageOptions>) {
    Object.assign(this.o, o);
    if (this.ov) {
      if (o.speed) this.ov.speed = o.speed;
      if (o.allowUntrusted !== undefined) this.ov.allowUntrusted = o.allowUntrusted;
    }
  }

  private installControls() {
    const win = this.doc.defaultView as Window;
    const key = (e: KeyboardEvent) => {
      if (!e.isTrusted) return;
      if (e.altKey && (e.code === "Space" || e.key === " ")) {
        e.preventDefault();
        e.stopPropagation();
        if (this.o.onToggle) this.o.onToggle();
        else this.overlay.toggleBar();
        return;
      }
      if (e.key === "Escape") {
        const now = performance.now();
        if (now - this.lastEsc < 1000) {
          this.lastEsc = Number.NEGATIVE_INFINITY;
          this.o.onEscEsc?.();
          return;
        }
        this.lastEsc = now;
        if (this.running) this.o.onTakeover?.("You pressed Esc");
        return;
      }
      if (this.running && !(this.ov && this.ov.owns(e)) && !["Shift", "Control", "Alt", "Meta"].includes(e.key)) this.o.onTakeover?.("You pressed a key");
    };
    const move = (e: PointerEvent | MouseEvent) => {
      if (!e.isTrusted || !this.running) return;
      if (this.ov && (this.ov.owns(e) || performance.now() - this.ov.lastOverlayInput < 1200)) return;
      const p = { x: e.clientX, y: e.clientY };
      if (this.lastMove) this.moved += Math.hypot(p.x - this.lastMove.x, p.y - this.lastMove.y);
      this.lastMove = p;
      // A real move, not a jitter: 24 px in total.
      if (this.moved > 24 || e.type === "pointerdown" || e.type === "wheel") {
        this.moved = 0;
        this.o.onTakeover?.(e.type === "wheel" ? "You scrolled" : e.type === "pointerdown" ? "You clicked" : "You moved the mouse");
      }
    };
    win.addEventListener("keydown", key, true);
    win.addEventListener("pointermove", move, { capture: true, passive: true });
    win.addEventListener("pointerdown", move, { capture: true, passive: true });
    win.addEventListener("wheel", move as EventListener, { capture: true, passive: true });
    this.teardown.push(() => {
      win.removeEventListener("keydown", key, true);
      win.removeEventListener("pointermove", move, true);
      win.removeEventListener("pointerdown", move, true);
      win.removeEventListener("wheel", move as EventListener, true);
    });
  }

  /** The agent runs (takeover detection on) or not. Waiting for approval does not count as running. */
  setState(s: AgentState, note?: string) {
    this.running = s === "thinking" || s === "acting";
    if (this.running) { this.moved = 0; this.lastMove = null; }
    this.overlay.setState(s, note);
  }

  observe(force = false): { obs: Observation; shield: ReturnType<Shield["scan"]> | null; host: string } {
    let summary = null;
    try {
      // Hot path: at most 40 ms, at most every 1.5 s. Small pages scan in 1–3 ms, so this only bites on huge pages.
      summary = this.shield.scan(false, { budgetMs: 40, minIntervalMs: force ? 0 : 1500 });
    } catch (e) {
      console.warn("foxdive shield:", e);
    }
    const obs = this.perceiver.observe(force || (summary !== null && (summary.hidden > 0 || summary.instructions > 0) && !this.shieldSeen));
    if (summary && (summary.hidden || summary.instructions)) this.shieldSeen = true;
    return { obs, shield: summary, host: (this.doc.defaultView as Window).location.hostname };
  }
  private shieldSeen = false;

  classify(a: Action): Risk {
    return classify(this.doc, this.perceiver, a);
  }

  private boxOf(target: { ref?: number; name?: string }): El["box"] | null {
    if (target.ref === undefined && !target.name) return null;
    const t = resolve(this.perceiver, { tool: "point", ref: target.ref, name: target.name });
    if ("error" in t) return null;
    const r = t.el.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height];
  }

  /** `bind`: the risk the user approved. Runs only if the element, the amount, the data and the target are still the same. */
  async act(a: Action, bind?: Risk): Promise<ActionResult> {
    if (bind?.fingerprint) {
      const t = resolve(this.perceiver, a);
      if ("error" in t || fingerprint(t.el) !== bind.fingerprint) return { ok: false, note: "The page changed after the approval, so I did not do it.", stale: true };
      const now = this.classify(a);
      const same = (k: "amount" | "fields" | "target" | "leaves") => JSON.stringify(now[k] ?? null) === JSON.stringify(bind[k] ?? null);
      if (!same("amount") || !same("fields") || !same("target") || !same("leaves")) return { ok: false, note: "The amount, the data or the target changed after the approval, so I did not do it.", stale: true };
    }
    if (a.tool === "click" && this.ov) this.ov.ripple();
    return act(this.doc, this.perceiver, a, { clean: (root) => this.shield.clean(root) });
  }

  /** True if some of the element is inside the viewport. */
  private inView(el: Element): boolean {
    const r = el.getBoundingClientRect();
    const win = this.doc.defaultView as Window;
    return r.bottom > 0 && r.right > 0 && r.top < win.innerHeight && r.left < win.innerWidth;
  }

  /** `noScroll` (another origin than the task's first, while tainted): never scroll; fly only to an element already in view. */
  async fly(a: Action, o: ViewOptions = {}) {
    if (a.ref === undefined && !a.name) return;
    const t = resolve(this.perceiver, a);
    if ("error" in t) return void (await this.overlay.fly(null));
    if (!this.inView(t.el)) {
      if (o.noScroll) return;
      // Bring it into view first, so the buddy flies to where the click lands.
      t.el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
    }
    await this.overlay.fly(this.boxOf(a));
  }

  /** `noScroll`: point only at an element already in view; otherwise point at nothing (null). */
  async point(target: { ref?: number; x?: number; y?: number; name?: string } | null, label: string, o: ViewOptions = {}): Promise<El["box"] | null> {
    if (!target) { this.overlay.release(); return null; }
    let box: El["box"] | null = null;
    if (target.x !== undefined && target.y !== undefined) box = [target.x - 4, target.y - 4, 8, 8];
    else {
      const t = resolve(this.perceiver, { tool: "point", ref: target.ref, name: target.name });
      if (!("error" in t)) {
        const shown = this.inView(t.el);
        if (!shown && !o.noScroll) t.el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
        if (shown || !o.noScroll) {
          const r = t.el.getBoundingClientRect();
          box = [r.x, r.y, r.width, r.height];
        }
      }
    }
    await this.overlay.point(box, label);
    return box;
  }

  /** Never scrolls. `noScroll`: draws only on an element already in view. */
  annotate(a: Action, o: ViewOptions = {}): ActionResult {
    if (o.noScroll && (a.ref !== undefined || a.name)) {
      const t = resolve(this.perceiver, a);
      if (!("error" in t) && !this.inView(t.el)) return { ok: false, note: "Not annotated: the element is not in view, and Foxdive does not scroll on a site other than the one the task started on." };
    }
    const box = this.boxOf(a);
    if (!box) return { ok: false, note: "Nothing to annotate there." };
    this.overlay.annotate(box, a.kind ?? "box", a.text ?? a.label ?? "");
    return { ok: true, note: "Annotated." };
  }

  caption(text: string, kind?: string) { this.overlay.caption(text, kind); }

  say(text: string) {
    if (!text) return;
    this.overlay.caption(text, "say");
    const win = this.doc.defaultView as Window & { speechSynthesis?: SpeechSynthesis };
    if (this.o.speak && win.speechSynthesis) {
      win.speechSynthesis.cancel();
      win.speechSynthesis.speak(new SpeechSynthesisUtterance(text.slice(0, 300)));
    }
  }

  approve(scope: string, text: string) { return this.overlay.approve(scope, text); }
  ask(q: string) { return this.overlay.ask(q); }

  destroy() {
    for (const t of this.teardown) t();
    this.perceiver.disconnect();
    this.ov?.destroy();
  }
}
