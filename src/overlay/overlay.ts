// The overlay: a blue cursor buddy that lives next to the pointer and flies to
// the element it talks about (the flight follows Clicky's bezier arc, MIT),
// a floating command bar with a waveform and live step captions, approval
// and question cards, and page annotations. Everything is in a closed shadow
// root. In the extension the approval card only waits: the yes or no is given
// in Foxdive's own window (src/approval-view.ts). The library's in-page card
// (mountFoxdive) counts only real (trusted) clicks on an Approve that is
// really on screen under the click.
import { OVERLAY_TAG } from "../snapshot.js";
import type { AgentState, El } from "../types.js";
import { CSS, FOX_SVG, fragment } from "./styles.js";

export type MouseSpeed = "slow" | "normal" | "fast" | "instant";

export interface OverlayCallbacks {
  onSubmit?(goal: string): void;
  onStop?(): void;
  onResume?(): void;
  onMic?(down: boolean): void;
  /** The user typed in the goal box (for speculative voice/typing). */
  onDraft?(text: string): void;
}

const CURSOR_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 21 21 12 16.5 3 21Z" fill="#3380FF" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
const MIC_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-2.1a7 7 0 0 0 6-6.9Z"/></svg>`;
const STATE_TEXT: Record<AgentState, string> = { idle: "Ready", thinking: "Thinking", acting: "Acting", paused: "Paused", waiting: "Needs you", done: "Done", stopped: "Stopped", error: "Problem" };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The host's look, set from inside the shadow root. Important rules here beat
 * the page's own, even its inline !important ones, so a page cannot fade,
 * hide, move or filter the overlay (CSS cascade: inner context wins).
 */
const HOST_CSS = ":host{position:absolute!important;top:0!important;left:0!important;width:0!important;height:0!important;overflow:visible!important;z-index:2147483647!important;display:block!important;pointer-events:none!important;opacity:1!important;visibility:visible!important;transform:none!important;translate:none!important;scale:none!important;rotate:none!important;filter:none!important;backdrop-filter:none!important;clip-path:none!important;mask:none!important;mix-blend-mode:normal!important;contain:none!important}";
/** Clicks on Approve this soon after the card opens do not count (a click meant for the page under it). */
const CARD_ARM_MS = 600;

export class Overlay {
  readonly host: HTMLElement;
  private root: ShadowRoot;
  private $: <T extends Element = HTMLElement>(sel: string) => T;
  private pos = { x: -100, y: -100 };
  private mouse = { x: -100, y: -100 };
  private following = true;
  private returnTimer: ReturnType<typeof setTimeout> | undefined;
  private captions: { text: string; kind: string }[] = [];
  private card: HTMLElement | null = null;
  private cardResolve: ((v: unknown) => void) | null = null;
  private waveRaf = 0;
  speed: MouseSpeed = "normal";
  /** Last time the user touched the overlay itself (the takeover detector ignores the next moves). */
  lastOverlayInput = Number.NEGATIVE_INFINITY;
  private state: AgentState = "idle";
  /** Bumped by release(): a flight or label that started before it must not show up after it. */
  private gen = 0;

  constructor(private doc: Document, private cb: OverlayCallbacks = {}) {
    const old = doc.querySelector(OVERLAY_TAG);
    old?.remove();
    this.host = doc.createElement(OVERLAY_TAG);
    this.host.setAttribute("style", "position:absolute!important;top:0!important;left:0!important;width:0!important;height:0!important;overflow:visible!important;z-index:2147483647!important;display:block!important;pointer-events:none!important;");
    this.root = this.host.attachShadow({ mode: "closed" });
    try {
      const sheet = new (doc.defaultView as typeof globalThis).CSSStyleSheet();
      sheet.replaceSync(HOST_CSS);
      this.root.adoptedStyleSheets = [sheet];
    } catch { /* the <style> below has the same rules */ }
    this.root.append(fragment(doc, `<style>${HOST_CSS}${CSS}</style><div class="root">
      <div class="notes" part="notes"></div>
      <div class="ring"></div>
      <div class="buddy">${CURSOR_SVG}</div>
      <div class="bubble"></div>
      <div class="cards"></div>
      <div class="bar" role="dialog" aria-label="Foxdive">
        <form class="pill">
          <span class="fox" data-state="idle">${FOX_SVG}</span>
          <input class="goal" name="goal" autocomplete="off" spellcheck="false" placeholder="Tell Foxdive what to do…" aria-label="Goal" />
          <span class="state" data-s="idle" role="status">Ready</span>
          <canvas class="wave" width="128" height="52" aria-hidden="true"></canvas>
          <button type="button" class="btn mic" title="Hold to talk (or hold Alt+Space)" aria-label="Hold to talk">${MIC_SVG}</button>
          <button type="submit" class="btn go">Go</button>
          <button type="button" class="btn stop" title="Stop (Esc Esc)">Stop</button>
        </form>
        <div class="under"><ul class="caps" aria-live="polite"></ul><span class="hint">Alt+Space · Esc Esc stops</span></div>
      </div>
    </div>`));
    this.$ = <T extends Element = HTMLElement>(sel: string) => this.root.querySelector(sel) as T;
    (doc.documentElement ?? doc.body).append(this.host);
    this.wire();
  }

  private wire() {
    const form = this.$<HTMLFormElement>(".pill");
    const goal = this.$<HTMLInputElement>(".goal");
    const mark = () => { this.lastOverlayInput = performance.now(); };
    this.root.addEventListener("pointerdown", mark, true);
    this.root.addEventListener("keydown", mark, true);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = goal.value.trim();
      if (text) this.cb.onSubmit?.(text);
    });
    goal.addEventListener("input", () => this.cb.onDraft?.(goal.value));
    // Keys typed in the bar must not reach the page's own shortcuts.
    goal.addEventListener("keydown", (e) => { if (e.key !== "Escape") e.stopPropagation(); });
    this.$(".stop").addEventListener("click", (e) => { if (e.isTrusted || this.allowUntrusted) this.cb.onStop?.(); });
    const mic = this.$(".mic");
    mic.addEventListener("pointerdown", (e) => { e.preventDefault(); this.cb.onMic?.(true); });
    for (const t of ["pointerup", "pointerleave"]) mic.addEventListener(t, () => this.cb.onMic?.(false));
    const win = this.doc.defaultView as Window;
    win.addEventListener("pointermove", (e) => {
      this.mouse = { x: e.clientX, y: e.clientY };
      if (this.following && e.isTrusted) this.place(e.clientX + 18, e.clientY + 14, -35, 1);
      // Moving the mouse far cancels only the flight back (as Clicky does).
    }, { passive: true, capture: true });
  }

  /** Tests and the web demo (which drives the overlay with synthetic clicks) can allow untrusted clicks. */
  allowUntrusted = false;

  private place(x: number, y: number, rot: number, scale: number) {
    this.pos = { x, y };
    const b = this.$(".buddy");
    b.style.transform = `translate(${x - 11}px,${y - 11}px)`;
    b.style.setProperty("--rot", `${rot}deg`);
    b.style.setProperty("--sc", String(scale));
    b.style.setProperty("--glow", `${8 + (scale - 1) * 20}px`);
  }

  showBuddy(on = true) {
    this.$(".buddy").classList.toggle("on", on);
    if (on && this.pos.x < 0) {
      const w = this.doc.defaultView as Window;
      const x = this.mouse.x > 0 ? this.mouse.x + 18 : w.innerWidth / 2;
      const y = this.mouse.y > 0 ? this.mouse.y + 14 : w.innerHeight - 120;
      this.place(x, y, -35, 1);
    }
  }

  /** Flies to a viewport box along a bezier arc. Duration follows the mouse speed setting. */
  async fly(box: El["box"] | null, label?: string): Promise<void> {
    if (!box) return;
    clearTimeout(this.returnTimer);
    const gen = this.gen;
    this.following = false;
    this.showBuddy(true);
    const tx = box[0] + Math.min(box[2] * 0.5, 40) + 8;
    const ty = box[1] + Math.min(box[3] * 0.5, 20) + 12;
    const from = { ...this.pos };
    const dx = tx - from.x;
    const dy = ty - from.y;
    const dist = Math.hypot(dx, dy);
    const k = this.speed === "slow" ? 1 : this.speed === "normal" ? 0.4 : this.speed === "fast" ? 0.15 : 0;
    const ms = k * Math.min(Math.max(dist / 800, 0.6), 1.4) * 1000;
    const ring = this.$(".ring");
    ring.style.cssText = `left:${box[0] - 4}px;top:${box[1] - 4}px;width:${box[2] + 8}px;height:${box[3] + 8}px`;
    ring.classList.add("on");
    if (ms < 16 || dist < 4) {
      this.place(tx, ty, -35, 1);
    } else {
      const ctrl = { x: (from.x + tx) / 2, y: (from.y + ty) / 2 - Math.min(dist * 0.2, 80) };
      const t0 = performance.now();
      await new Promise<void>((done) => {
        const safety = setTimeout(done, ms + 80);
        const frame = (now: number) => {
          const raw = Math.min(1, (now - t0) / ms);
          const t = raw * raw * (3 - 2 * raw);
          const u = 1 - t;
          const x = u * u * from.x + 2 * u * t * ctrl.x + t * t * tx;
          const y = u * u * from.y + 2 * u * t * ctrl.y + t * t * ty;
          const ddx = 2 * u * (ctrl.x - from.x) + 2 * t * (tx - ctrl.x);
          const ddy = 2 * u * (ctrl.y - from.y) + 2 * t * (ty - ctrl.y);
          const rot = (Math.atan2(ddy, ddx) * 180) / Math.PI + 90;
          this.place(x, y, rot, 1 + 0.3 * Math.sin(Math.PI * raw));
          if (raw < 1) (this.doc.defaultView as Window).requestAnimationFrame(frame);
          else { clearTimeout(safety); done(); }
        };
        (this.doc.defaultView as Window).requestAnimationFrame(frame);
      });
      this.place(tx, ty, -35, 1);
    }
    if (label && gen === this.gen) void this.label(label, tx + 14, ty + 10);
    setTimeout(() => ring.classList.remove("on"), 700);
  }

  /** A click ripple where the buddy is. */
  ripple() {
    const r = this.doc.createElement("div");
    r.className = "ripple";
    r.style.left = `${this.pos.x - 8}px`;
    r.style.top = `${this.pos.y - 12}px`;
    this.$(".root").append(r);
    setTimeout(() => r.remove(), 500);
  }

  private async label(text: string, x: number, y: number) {
    const b = this.$(".bubble");
    const w = this.doc.defaultView as Window;
    b.style.left = `${Math.min(x, w.innerWidth - 200)}px`;
    b.style.top = `${Math.min(y, w.innerHeight - 40)}px`;
    b.textContent = "";
    b.classList.add("on");
    const gen = this.gen;
    const per = this.speed === "slow" ? 40 : this.speed === "normal" ? 12 : 0;
    if (per) for (const ch of text) { if (gen !== this.gen) return; b.textContent += ch; await sleep(per); }
    else b.textContent = text;
  }

  /** Points with a label, holds, then drifts back to the pointer. */
  async point(box: El["box"] | null, label: string) {
    if (!box) return;
    const gen = this.gen;
    await this.fly(box, label || "right here!");
    if (gen !== this.gen) return;
    clearTimeout(this.returnTimer);
    this.returnTimer = setTimeout(() => this.release(), 3000);
  }

  /** Stop pointing; the buddy follows the mouse again. */
  release() {
    this.gen++;
    this.$(".bubble").classList.remove("on");
    this.following = true;
  }

  annotate(box: El["box"], kind: "box" | "arrow" | "note", text: string) {
    const w = this.doc.defaultView as Window;
    const notes = this.$(".notes");
    const x = box[0] + w.scrollX;
    const y = box[1] + w.scrollY;
    if (kind === "box" || kind === "note") {
      const b = this.doc.createElement("div");
      b.className = "note-box";
      b.style.cssText = `left:${x - 4}px;top:${y - 4}px;width:${box[2] + 8}px;height:${box[3] + 8}px`;
      notes.append(b);
    }
    if (kind === "arrow") {
      const svg = fragment(this.doc, `<svg class="note-arrow" width="70" height="50"><defs><marker id="fd-h" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0 0 8 4 0 8Z" fill="#f97316"/></marker></defs><path d="M4 4 Q 40 4 64 44" stroke="#f97316" stroke-width="3" fill="none" marker-end="url(#fd-h)"/></svg>`).firstChild as SVGSVGElement;
      svg.style.cssText = `left:${x - 74}px;top:${y - 46}px`;
      notes.append(svg);
    }
    if (text) {
      const t = this.doc.createElement("div");
      t.className = "note-text";
      t.textContent = text;
      // Above the target when there is room; else below it, so the note never covers what it marks.
      if (box[1] < 40) {
        t.classList.add("below");
        t.style.cssText = `left:${x}px;top:${y + box[3] + 10}px`;
      } else t.style.cssText = `left:${x}px;top:${y - 8}px`;
      notes.append(t);
    }
  }

  clearNotes() { this.$(".notes").replaceChildren(); }

  // Command bar
  get barOpen() { return this.$(".bar").classList.contains("on"); }
  openBar(focus = true) {
    this.$(".bar").classList.add("on");
    this.showBuddy(true);
    if (focus) setTimeout(() => this.$<HTMLInputElement>(".goal").focus(), 0);
  }
  closeBar() { this.$(".bar").classList.remove("on"); }
  toggleBar() { if (this.barOpen) this.closeBar(); else this.openBar(); }
  setGoal(text: string) { this.$<HTMLInputElement>(".goal").value = text; }
  getGoal() { return this.$<HTMLInputElement>(".goal").value; }

  setState(s: AgentState, note?: string) {
    this.state = s;
    const running = s === "thinking" || s === "acting" || s === "paused" || s === "waiting";
    const bar = this.$(".bar");
    bar.classList.toggle("running", running);
    const st = this.$(".state");
    st.dataset.s = s;
    st.textContent = STATE_TEXT[s];
    this.$(".fox").dataset.state = s;
    if (running) this.showBuddy(true);
    if (s === "paused") this.pausedCard(note ?? "You took over.");
    else if (this.card?.dataset.kind === "paused") this.closeCard(undefined);
    if (s !== "waiting") this.closeWaitCard();
    if (s === "done" && note) this.caption(note, "done");
    if ((s === "error" || s === "stopped") && note) this.caption(note, s === "error" ? "fail" : "blocked");
    if (!running) { this.$(".ring").classList.remove("on"); this.release(); }
  }
  get current() { return this.state; }

  caption(text: string, kind = "act") {
    if (this.captions.at(-1)?.text === text) return;
    this.captions.push({ text, kind });
    this.captions = this.captions.slice(-3);
    const ul = this.$(".caps");
    ul.replaceChildren(...this.captions.map((c, i) => {
      const li = this.doc.createElement("li");
      li.textContent = c.text;
      li.dataset.kind = c.kind;
      if (i < this.captions.length - 1) li.className = "old";
      return li;
    }));
  }

  /** Captions as plain text, for tests. */
  captionText() { return this.captions.map((c) => c.text); }

  setListening(on: boolean, level?: () => number) {
    this.$(".bar").classList.toggle("listening", on);
    cancelAnimationFrame(this.waveRaf);
    if (!on) return;
    const canvas = this.$<HTMLCanvasElement>(".wave");
    const g = canvas.getContext("2d");
    const bars = Array.from({ length: 16 }, () => 0.1);
    const draw = () => {
      bars.shift();
      bars.push(Math.max(0.08, Math.min(1, level ? level() : 0.3 + Math.random() * 0.5)));
      if (g) {
        g.clearRect(0, 0, canvas.width, canvas.height);
        g.fillStyle = "#60a5fa";
        bars.forEach((v, i) => {
          const h = v * canvas.height;
          g.beginPath();
          g.roundRect(i * 8 + 1, (canvas.height - h) / 2, 5, h, 3);
          g.fill();
        });
      }
      this.waveRaf = requestAnimationFrame(draw);
    };
    draw();
  }

  // Cards
  private closeCard(value: unknown) {
    const r = this.cardResolve;
    this.cardResolve = null;
    this.card?.remove();
    this.card = null;
    this.$(".bar").classList.remove("carded");
    r?.(value);
  }

  private openCard(kind: string, html: string): HTMLElement {
    if (this.card) this.closeCard(kind === "paused" ? undefined : null);
    const c = this.doc.createElement("div");
    c.className = "card";
    c.dataset.kind = kind;
    c.append(fragment(this.doc, html));
    this.$(".cards").append(c);
    this.card = c;
    this.openBar(false);
    this.$(".bar").classList.add("carded");
    return c;
  }

  /** The approval card. Resolves true only on a real click on Approve. */
  approve(scope: string, text: string): Promise<boolean> {
    const title = scope === "pay" ? "Approve this payment?" : scope === "send" ? "Approve sending this?" : "Approve this action?";
    const c = this.openCard("approval", `<h3><span class="badge" data-scope="${scope}">${scope === "danger" ? "careful" : scope}</span><span class="t"></span></h3><pre class="exact"></pre><div class="row"><span class="fine">Only this exact action runs, once.</span><button class="btn no" type="button">Deny</button><button class="btn ok" type="button">Approve</button></div>`);
    (c.querySelector(".t") as HTMLElement).textContent = title;
    (c.querySelector(".exact") as HTMLElement).textContent = text;
    const opened = performance.now();
    // The page changed the overlay host (style, class) or removed it while the card waits: cancel, it may be hiding the card.
    const guard = new (this.doc.defaultView as typeof globalThis).MutationObserver((records) => {
      if (this.card !== c || !records.some((r) => r.type === "attributes" || !this.host.isConnected)) return;
      this.closeCard(false);
      this.caption("The page changed Foxdive's approval card while it waited for you, so I cancelled it.", "blocked");
    });
    guard.observe(this.host, { attributes: true });
    if (this.host.parentNode) guard.observe(this.host.parentNode, { childList: true });
    return new Promise((resolve) => {
      this.cardResolve = (v) => { guard.disconnect(); resolve(v === true); };
      const ok = c.querySelector(".ok") as HTMLElement;
      ok.addEventListener("click", (e) => {
        const why = this.unseen(e as MouseEvent, ok, opened);
        if (!why) this.closeCard(true);
        else if (why !== "untrusted") this.caption(`Approve did not count: ${why}. Look at the card and click again.`, "blocked");
      });
      c.querySelector(".no")?.addEventListener("click", (e) => { if ((e as MouseEvent).isTrusted || this.allowUntrusted) this.closeCard(false); });
    });
  }

  /**
   * The extension's in-page card while an approval waits: information only, with
   * no Approve button. The answer is given in Foxdive's own window, which the
   * page cannot draw over or click into. `onShow` brings that window forward.
   */
  waitCard(scope: string, text: string, onShow: () => void) {
    const c = this.openCard("approval-wait", `<h3><span class="badge" data-scope="${scope}">${scope === "danger" ? "careful" : scope}</span><span class="t">Waiting for your answer in the Foxdive window</span></h3><p class="n"></p><pre class="exact"></pre><div class="row"><span class="fine">Approve or deny in the Foxdive window. Closing it denies.</span><button class="btn ok show" type="button">Show the Foxdive window</button></div>`);
    (c.querySelector(".n") as HTMLElement).textContent = "Foxdive opened a small window of its own for this. Nothing on this page can approve it.";
    (c.querySelector(".exact") as HTMLElement).textContent = text;
    c.querySelector(".show")?.addEventListener("click", () => onShow());
  }

  closeWaitCard() {
    if (this.card?.dataset.kind === "approval-wait") this.closeCard(undefined);
  }

  /**
   * Why a click on Approve does not count, or "" if it does: it must be a real
   * click, not in the card's first 600 ms, on a card the user could see (host
   * in the page, not faded, hidden, filtered or moved) and land on the button
   * itself, not on something the page put over it.
   */
  private unseen(e: MouseEvent, btn: Element, opened: number): string {
    if (!e.isTrusted) return this.allowUntrusted ? "" : "untrusted";
    if (performance.now() - opened < CARD_ARM_MS) return "it came too soon after the card opened";
    if (!this.host.isConnected) return "the card is not on the page";
    const look = { opacityProperty: true, visibilityProperty: true };
    if ((this.host.checkVisibility && !this.host.checkVisibility(look)) || (btn.checkVisibility && !btn.checkVisibility(look))) return "the page hides the card";
    const win = this.doc.defaultView as Window;
    for (let n: Element | null = this.host; n; n = n.parentElement) {
      const cs = win.getComputedStyle(n);
      const moved = [cs.transform, cs.translate, cs.scale, cs.rotate, cs.filter, cs.clipPath, cs.maskImage].some((v) => v && v !== "none");
      if (Number(cs.opacity) < 1 || cs.visibility !== "visible" || (cs.mixBlendMode && cs.mixBlendMode !== "normal")) return "the page fades or hides the card";
      if (moved) return "the page moves, clips or filters the card";
    }
    // Keyboard activation (detail 0) has no point to test.
    if (e.detail > 0) {
      const hit = this.root.elementFromPoint(e.clientX, e.clientY);
      if (!hit || !btn.contains(hit)) return "something on the page covers the button";
    }
    return "";
  }

  /** Demo pages only (allowUntrusted): answer the open approval card from script. The extension never sets allowUntrusted. */
  answerApproval(yes: boolean) {
    if (this.allowUntrusted && this.card?.dataset.kind === "approval") this.closeCard(yes);
  }

  ask(question: string): Promise<string | null> {
    const c = this.openCard("ask", `<h3>Foxdive asks</h3><p class="q"></p><input class="a" aria-label="Your answer" /><div class="row"><button class="btn no" type="button">Skip</button><button class="btn ok" type="button">Answer</button></div>`);
    (c.querySelector(".q") as HTMLElement).textContent = question;
    const input = c.querySelector(".a") as HTMLInputElement;
    setTimeout(() => input.focus(), 0);
    input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") this.closeCard(input.value); });
    return new Promise((resolve) => {
      this.cardResolve = (v) => resolve(typeof v === "string" ? v : null);
      c.querySelector(".ok")?.addEventListener("click", () => this.closeCard(input.value));
      c.querySelector(".no")?.addEventListener("click", () => this.closeCard(null));
    });
  }

  private pausedCard(note: string) {
    const c = this.openCard("paused", `<h3><span class="badge">paused</span>You have control</h3><p class="n"></p><div class="row"><span class="fine">Esc Esc stops the task.</span><button class="btn no stop2" type="button">Stop</button><button class="btn ok resume" type="button">Resume</button></div>`);
    (c.querySelector(".n") as HTMLElement).textContent = `${note}. Foxdive waits. Resume when you are done.`;
    c.querySelector(".resume")?.addEventListener("click", () => { this.closeCard(undefined); this.cb.onResume?.(); });
    c.querySelector(".stop2")?.addEventListener("click", () => { this.closeCard(undefined); this.cb.onStop?.(); });
  }

  /** Where the overlay's controls are, in viewport pixels (tests click them with real input). */
  rects(): Record<string, [number, number, number, number]> {
    const out: Record<string, [number, number, number, number]> = {};
    const pick = { showWindow: ".card .show", approve: ".card[data-kind=approval] .ok", deny: ".card .no", resume: ".card .resume", stopCard: ".card .stop2", goal: ".goal", go: ".go", stop: ".bar .stop", mic: ".mic", card: ".card", bar: ".pill", buddy: ".buddy" };
    for (const [k, sel] of Object.entries(pick)) {
      const e = this.root.querySelector(sel);
      if (!e) continue;
      const r = e.getBoundingClientRect();
      if (r.width && r.height) out[k] = [r.x, r.y, r.width, r.height];
    }
    return out;
  }

  /** What the card says (tests), or null. */
  cardText(): { kind: string; text: string } | null {
    return this.card ? { kind: this.card.dataset.kind ?? "", text: this.card.textContent ?? "" } : null;
  }

  /** True when an event came from inside the overlay. */
  owns(e: Event) { return e.composedPath().includes(this.host); }

  destroy() {
    cancelAnimationFrame(this.waveRaf);
    this.host.remove();
  }
}
