// The agent loop. Perceive (numbered DOM snapshot) → stream the planner reply
// → run each action the moment its JSON closes → re-perceive as a diff →
// next turn. Sends, payments and deletes pass through foxgate first. Every look
// at a page puts page text in the model's context, so a task is tainted from its
// first observation: opening a URL that is not exactly a link on the page or in
// the goal, opening any page link to another origin than the task's first one,
// typing, picking, dragging, and clicks, hovers, scrolls to an element and key
// presses on another origin than the first ask first too, so page text cannot
// carry data out. One exception: typing (no Enter) or picking text from the goal
// on the site the task started on, outside password fields, runs without a
// window. Saved facts, custom instructions and saved details do not count: the
// starting page can read field values as they fill. The user can take over
// (pause), resume, or stop (Esc Esc) at any time.
import { createSafety, mask, type Approval, type Safety } from "./safety.js";
import { ActionStream, pointTags, stripTags, type Parsed } from "./stream.js";
import { firstMessages, nextUserMessage } from "./prompt.js";
import type { Memories } from "./memory.js";
import type { ShieldSummary } from "./shield.js";
import type { Trail } from "./trail.js";
import type { Action, ActionResult, AgentEvent, AgentState, ChatMessage, El, Observation, Provider, Risk } from "./types.js";

/** What the agent needs from the browser. The extension and the web demo each implement it. */
export interface Driver {
  observe(force?: boolean): Promise<{ obs: Observation; shield?: ShieldSummary | null; host: string; tabs?: string }>;
  classify(a: Action): Promise<Risk>;
  /** A page action. `bind`: the risk the user approved; the page classifies again and runs only if the element, amount, fields and target still match. */
  act(a: Action, bind?: Risk): Promise<ActionResult>;
  navigate(url: string): Promise<ActionResult>;
  tab(a: Action): Promise<ActionResult>;
  /** Tabs (extension only): whether the task started on or opened this tab, and its URL. Null when there is no such tab. */
  tabInfo?(id: number): Promise<{ owned: boolean; url: string } | null>;
  /** Overlay. */
  /** `noScroll`: the page is on another origin than the task's first one while tainted; do not scroll to the element (its scripts see the scroll position). */
  fly(a: Action, o?: ViewOptions): Promise<void>;
  point(target: { ref?: number; x?: number; y?: number; name?: string } | null, label: string, o?: ViewOptions): Promise<El["box"] | null>;
  annotate(a: Action, o?: ViewOptions): Promise<ActionResult>;
  caption(text: string, kind?: string): void;
  say(text: string): void;
  setState(s: AgentState, note?: string): void;
  approve(a: Approval): Promise<boolean>;
  ask(question: string): Promise<string | null>;
}

/** Overlay options. `noScroll`: draw only if the element is already in view; never scroll the page to it. */
export interface ViewOptions { noScroll?: boolean }

export interface AgentOptions {
  provider: Provider;
  driver: Driver;
  trail?: Trail;
  memory?: Memories;
  instructions?: string;
  /** The user's saved details (Settings), one "Label: value" per line. Shown to the model; typing them after the first look asks, like any text not in the goal. */
  profile?: string;
  /** Spending cap per task, in minor units (cents). */
  capMinor?: number;
  maxTurns?: number;
  maxSteps?: number;
  onEvent?: (e: AgentEvent) => void;
  now?: () => number;
}

export interface RunResult {
  ok: boolean;
  state: AgentState;
  summary: string;
  steps: number;
  turns: number;
  timings: Timings;
}

export interface Timings {
  /** Goal submitted → first action started. */
  firstActionMs?: number;
  /** Goal submitted → first token of the first reply. */
  firstTokenMs?: number;
  totalMs?: number;
  perceiveMs: number[];
  actMs: number[];
  turnMs: number[];
  /** Time the model was streaming, summed. */
  modelMs: number;
}

/** Tools that do not change the page; they may run while the user is still talking. */
const LOOK_ONLY = new Set(["point", "say", "annotate", "scroll", "hover", "read", "extract", "wait"]);

class Stopped extends Error {
  constructor() { super("stopped"); this.name = "Stopped"; }
}

export class Agent {
  private state: AgentState = "idle";
  private turnCtl: AbortController | null = null;
  private paused: { promise: Promise<void>; resume: () => void } | null = null;
  private stopped = false;
  private tookOver = false;
  private holding: { promise: Promise<void>; release: () => void } | null = null;
  /** The task has seen page data (from its first observation on): actions that can carry it out ask first. */
  private tainted = false;
  /** Origin of the page the task first looked at. Clicks on other origins ask while tainted. */
  private firstOrigin: string | null = null;
  /** The site the task started on, for the user-text exception: the origin, or for an opaque origin (file:, about:srcdoc) the URL without its hash. */
  private firstSite: string | null = null;
  /** The page as last seen: its URL and the full hrefs of its links. */
  private page: { url: string; links: string[] } = { url: "", links: [] };
  readonly safety: Safety;
  goal = "";

  constructor(private o: AgentOptions) {
    this.safety = createSafety({
      capMinor: o.capMinor,
      ask: async (a) => {
        this.emit({ type: "approval", id: a.id, action: a.action, risk: a.risk, text: a.text });
        void o.trail?.add("approval.ask", { id: a.id, text: a.text });
        this.setState("waiting", "Waiting for your approval");
        const yes = await o.driver.approve(a);
        this.emit({ type: "approval-done", id: a.id, approved: yes });
        void o.trail?.add(yes ? "user.approve" : "user.deny", { id: a.id });
        this.setState("acting");
        return yes;
      },
      onDecision: (line) => void o.trail?.add("gate", { line }),
    });
  }

  private now() { return this.o.now?.() ?? performance.now(); }
  private emit(e: AgentEvent) { this.o.onEvent?.(e); }
  private setState(s: AgentState, note?: string) {
    this.state = s;
    this.o.driver.setState(s, note);
    this.emit({ type: "state", state: s, note });
  }
  get current() { return this.state; }

  /** The user moved the mouse or pressed a key: stop acting until resume(). */
  pause(reason = "You took over") {
    if (this.stopped || this.paused || this.state === "done" || this.state === "idle") return;
    let resume = () => {};
    const promise = new Promise<void>((r) => { resume = r; });
    this.paused = { promise, resume };
    this.tookOver = true;
    this.turnCtl?.abort(new Stopped());
    this.setState("paused", reason);
    void this.o.trail?.add("user.takeover", { reason });
  }

  resume() {
    if (!this.paused) return;
    const p = this.paused;
    this.paused = null;
    void this.o.trail?.add("user.resume", {});
    this.setState("thinking");
    p.resume();
  }

  /** Esc Esc or the Stop button. */
  stop(reason = "Stopped") {
    if (this.stopped) return;
    this.stopped = true;
    this.turnCtl?.abort(new Stopped());
    // Clear the pause before waking it: waitIfPaused() loops while `paused` is set,
    // and a resolved promise left there would spin forever (Esc Esc = pause, then stop).
    const p = this.paused;
    this.paused = null;
    p?.resume();
    this.holding?.release();
    void this.o.trail?.add("user.stop", { reason });
    this.setState("stopped", reason);
  }

  /** Voice: hold page-changing actions until release() (the user finished talking). */
  holdChanges() {
    if (this.holding) return;
    let release = () => {};
    const promise = new Promise<void>((r) => { release = r; });
    this.holding = { promise, release };
  }

  release() {
    const h = this.holding;
    this.holding = null;
    h?.release();
  }

  private async waitIfPaused() {
    while (this.paused) await this.paused.promise;
    if (this.stopped) throw new Stopped();
  }

  async run(goal: string): Promise<RunResult> {
    const o = this.o;
    const t0 = this.now();
    this.goal = goal;
    const timings: Timings = { perceiveMs: [], actMs: [], turnMs: [], modelMs: 0 };
    const maxTurns = o.maxTurns ?? 20;
    const maxSteps = o.maxSteps ?? 60;
    let steps = 0;
    let turns = 0;
    let summary = "";
    let ok = false;
    let emptyTurns = 0;
    this.tainted = false;
    this.firstOrigin = null;
    this.firstSite = null;
    this.page = { url: "", links: [] };
    void o.trail?.add("user.goal", { goal, provider: o.provider.id });
    this.setState("thinking");
    try {
      const facts = (await o.memory?.recall(goal).catch(() => [])) ?? [];
      let tp = this.now();
      let seen = await o.driver.observe(true);
      this.look(seen.obs);
      timings.perceiveMs.push(this.now() - tp);
      this.emit({ type: "observe", obs: seen.obs });
      this.logShield(seen.shield);
      const first = firstMessages({ goal, page: seen.obs.text, tabs: seen.tabs, instructions: o.instructions, profile: o.profile, facts });
      let messages: ChatMessage[] = [...first];
      const history: string[] = [];

      for (; turns < maxTurns && steps < maxSteps; turns++) {
        await this.waitIfPaused();
        const tTurn = this.now();
        const ctl = new AbortController();
        this.turnCtl = ctl;
        const parser = new ActionStream();
        const results: string[] = [];
        let reply = "";
        let actions = 0;
        let invalidate = false;
        let finished: string | null = null;
        let turnFailed = false;
        let chain: Promise<void> = Promise.resolve();
        if (this.state !== "acting") this.setState("thinking");

        const exec = async (a: Action) => {
          await this.waitIfPaused();
          if (invalidate || finished !== null || this.stopped || this.tookOver) {
            if (!this.stopped && finished === null) results.push(`${a.tool}: skipped, ${this.tookOver ? "the user took over" : "the page changed first"}.`);
            return;
          }
          if (this.holding && !LOOK_ONLY.has(a.tool) && a.tool !== "finish") {
            o.driver.caption("Ready. Waiting for you to finish talking…", "hold");
            await this.holding.promise;
            if (this.stopped) throw new Stopped();
          }
          steps++;
          if (timings.firstActionMs === undefined && a.tool !== "say") timings.firstActionMs = this.now() - t0;
          const tA = this.now();
          if (a.tool === "finish" && turnFailed) {
            results.push("finish: not yet — an earlier step in this batch failed. Look at the results and the page, then go on.");
            return;
          }
          const r = await this.step(a, seen.host, results);
          timings.actMs.push(this.now() - tA);
          if (r === "failed") turnFailed = true;
          else if (r === "finish") finished = a.summary ?? "Done.";
          else if (r === "invalidate") invalidate = true;
          if (invalidate || finished !== null) ctl.abort(new Stopped());
        };

        const handle = (p: Parsed) => {
          if (p.kind === "action") {
            actions++;
            chain = chain.then(() => exec(p.action));
          } else if (p.kind === "text") {
            const tags = pointTags(p.text);
            const words = stripTags(p.text);
            for (const t of tags) {
              const a: Action = t.ref !== undefined ? { tool: "point", ref: t.ref, label: t.label } : { tool: "point", label: t.label, ...(t.none ? {} : { text: `${t.x},${t.y}` }) };
              actions++;
              chain = chain.then(() => exec(a));
            }
            if (words && words.length < 200 && !/^[{}[\],]+$/.test(words)) o.driver.caption(words, "think");
          } else {
            results.push(`Your action ${p.raw.slice(0, 80)} was not valid JSON (${p.error}).`);
          }
        };

        const tModel = this.now();
        try {
          for await (const chunk of o.provider.stream(messages, ctl.signal)) {
            if (!reply && turns === 0 && timings.firstTokenMs === undefined) timings.firstTokenMs = this.now() - t0;
            reply += chunk;
            for (const p of parser.push(chunk)) handle(p);
            if (ctl.signal.aborted) break;
          }
          if (!ctl.signal.aborted) for (const p of parser.end()) handle(p);
        } catch (e) {
          if (!ctl.signal.aborted) throw e;
        }
        timings.modelMs += this.now() - tModel;
        try {
          await chain;
        } catch (e) {
          if (!(e instanceof Stopped)) throw e;
        }
        if (this.stopped) throw new Stopped();
        timings.turnMs.push(this.now() - tTurn);

        if (finished !== null) {
          summary = finished;
          ok = true;
          break;
        }
        if (this.paused || this.tookOver) {
          // Taken over mid-turn: the next turn starts from a fresh look at the page.
          await this.waitIfPaused();
          results.push("The user took over for a moment and may have changed the page. Continue the goal from the page as it is now.");
          this.tookOver = false;
        }
        if (actions === 0) {
          emptyTurns++;
          results.push("Your reply had no actions. Answer only with JSON actions, one per line.");
          if (emptyTurns >= 2) {
            const said = stripTags(reply).replace(/```\w*/g, "").trim();
            summary = said && !/^[[{]/.test(said) ? said.slice(0, 300) : "I stopped: the model's replies had no valid actions.";
            break;
          }
        }
        tp = this.now();
        seen = await o.driver.observe(this.state === "paused");
        this.look(seen.obs);
        timings.perceiveMs.push(this.now() - tp);
        this.emit({ type: "observe", obs: seen.obs });
        this.logShield(seen.shield);
        history.push(...results);
        // Keep the prompt short: after a few turns, start over from a full page with a summary.
        if (messages.length > 9) {
          const full = await o.driver.observe(true);
          this.look(full.obs);
          messages = [...firstMessages({ goal, page: full.obs.text, tabs: full.tabs, instructions: o.instructions, profile: o.profile, facts })];
          messages.push({ role: "assistant", content: "(earlier steps)" }, nextUserMessage(history.slice(-12), "Page is above.", full.tabs));
        } else {
          messages.push({ role: "assistant", content: reply.trim().slice(0, 2000) || "(no reply)" });
          messages.push(nextUserMessage(results, seen.obs.text, seen.tabs));
        }
      }
      if (!ok && !summary) summary = steps >= maxSteps || turns >= maxTurns ? "I stopped: this took too many steps." : "I could not finish.";
      timings.totalMs = this.now() - t0;
      this.setState(ok ? "done" : "error", summary);
      this.emit({ type: "finish", summary, ok });
      void o.trail?.add("finish", { ok, summary, steps, turns, ms: Math.round(timings.totalMs) });
      if (ok) o.driver.say(summary);
      return { ok, state: this.state, summary, steps, turns, timings };
    } catch (e) {
      timings.totalMs = this.now() - t0;
      if (e instanceof Stopped || this.stopped) {
        this.emit({ type: "finish", summary: "Stopped.", ok: false });
        return { ok: false, state: "stopped", summary: "Stopped.", steps, turns, timings };
      }
      const msg = (e as Error).message ?? String(e);
      void o.trail?.add("error", { message: msg });
      this.setState("error", msg);
      this.emit({ type: "finish", summary: msg, ok: false });
      return { ok: false, state: "error", summary: msg, steps, turns, timings };
    } finally {
      this.turnCtl = null;
    }
  }

  /** Records what the model just saw. From the first look on, the task is tainted. */
  private look(obs: Observation) {
    const snap = obs.snapshot as Partial<Observation["snapshot"]> | undefined;
    const url = snap?.url ?? this.page.url;
    // "same": nothing changed, so the links are the ones seen before.
    const links = obs.kind === "same" ? (url === this.page.url ? this.page.links : []) : (snap?.links ?? []);
    this.page = { url, links };
    if (this.firstOrigin === null) this.firstOrigin = originOf(url);
    if (this.firstSite === null) this.firstSite = siteOf(url);
    this.tainted = true;
  }

  private logShield(s?: ShieldSummary | null) {
    if (s && (s.hidden || s.instructions)) {
      void this.o.trail?.add("shield", { hidden: s.hidden, instructions: s.instructions, top: s.top });
      this.o.driver.caption(`Shield: ignored ${s.hidden} hidden and ${s.instructions} suspicious text block(s) on this page.`, "shield");
    }
  }

  /** Runs one action. Returns "finish", "invalidate" (re-perceive now) or nothing. */
  private async step(a: Action, host: string, results: string[]): Promise<"finish" | "invalidate" | "failed" | void> {
    const d = this.o.driver;
    const label = actionLabel(a);
    if (this.state !== "acting" && a.tool !== "finish") this.setState("acting");
    let risk: Risk = { scope: "read", why: "looks only" };
    let r: ActionResult;
    switch (a.tool) {
      case "finish":
        this.emit({ type: "action", action: a, risk, step: 0 });
        void this.o.trail?.add("step", { action: a });
        return "finish";
      case "say":
        d.say(a.text ?? "");
        this.emit({ type: "say", text: a.text ?? "" });
        return;
      case "point": {
        const xy = a.text && /^\d+,\d+$/.test(a.text) ? a.text.split(",").map(Number) : null;
        const away = this.away();
        const box = await d.point(a.ref !== undefined || a.name ? { ref: a.ref, name: a.name } : xy ? { x: xy[0], y: xy[1] } : null, a.label ?? "", { noScroll: away });
        this.emit({ type: "point", box, label: a.label ?? "" });
        // On another origin the page does not scroll to the element: an element off screen is skipped, with a caption.
        const skipped = !box && away && (a.ref !== undefined || !!a.name);
        const note = skipped ? `not shown: nothing in view to point at, and on ${originOf(this.page.url) || "this page"} (not the site this task started on) Foxdive does not scroll to an element` : box ? "shown" : "nothing to point at";
        if (skipped) d.caption("Not pointing: the element is not in view, and Foxdive does not scroll on this site", "blocked");
        results.push(`point: ${note}.`);
        return;
      }
      case "annotate":
        r = await d.annotate(a, { noScroll: this.away() });
        break;
      case "ask": {
        this.setState("waiting", a.question);
        const id = Math.random().toString(36).slice(2);
        this.emit({ type: "ask", id, question: a.question ?? "" });
        const answer = await d.ask(a.question ?? "");
        void this.o.trail?.add("user.answer", { question: a.question, answered: answer !== null });
        this.setState("acting");
        r = answer === null ? { ok: false, note: "The user skipped the question." } : { ok: true, note: "The user answered.", data: answer };
        break;
      }
      case "navigate":
      case "tab": {
        const m = await this.moveRisk(a);
        if ("error" in m) { r = { ok: false, note: m.error }; break; }
        risk = m.risk;
        this.emit({ type: "action", action: a, risk, step: 0 });
        let run = a;
        if (risk.scope !== "read") {
          const v = await this.safety.check(a, risk, host);
          if (!v.ok) return this.blocked(a, risk, v.reason, results);
          run = v.action;
        }
        d.caption(label, "act");
        r = run.tool === "navigate" ? await d.navigate(run.url ?? "") : await d.tab(run);
        if (m.taints) this.tainted = true;
        break;
      }
      default: {
        const seen = await d.classify(a);
        // press: bind the key to the element that had focus, so it still lands there after the approval click.
        if (a.tool === "press" && seen.ref !== undefined && a.ref === undefined) a = { ...a, ref: seen.ref };
        risk = this.taintRisk(a, seen);
        this.emit({ type: "action", action: a, risk, step: 0 });
        let run = a;
        // Before any approval: on another origin the flight must not scroll the page to the element either.
        await d.fly(a, { noScroll: this.away() });
        // The user took over while the buddy flew there: do not act, and do not ask either.
        if (this.stopped) throw new Stopped();
        if (this.tookOver) {
          results.push(`${a.tool}: skipped, the user took over.`);
          return;
        }
        if (risk.scope !== "read" && risk.scope !== "fill") {
          const v = await this.safety.check(a, risk, host);
          if (!v.ok) return this.blocked(a, risk, v.reason, results);
          run = v.action;
        }
        d.caption(risk.sensitive ? actionLabel({ ...a, text: mask(a.text ?? "") }) : label, "act");
        r = await d.act(run, risk.scope === "read" || risk.scope === "fill" ? undefined : seen);
        if (risk.sensitive) r = { ...r, note: r.note.replace(a.text ?? "\u0000", mask(a.text ?? "")) };
      }
    }
    // Page data is now in the model's context: from here on, ways to carry it out ask first.
    if (a.tool === "read" || a.tool === "extract" || a.tool === "ask") this.tainted = true;
    const logged = risk.sensitive ? { ...a, text: mask(a.text ?? "") } : a;
    this.emit({ type: "result", action: a, result: r, step: 0, ms: 0 });
    void this.o.trail?.add("step", { action: logged, scope: risk.scope, ok: r.ok, note: r.note, ...(r.data ? { data: r.data.slice(0, 300) } : {}) });
    results.push(`${a.tool}${a.ref !== undefined ? ` [${a.ref}]` : ""}: ${r.note}${r.data ? `\n${r.data}` : ""}`);
    if (!r.ok) d.caption(r.note, "fail");
    if (r.navigated || r.stale || a.tool === "navigate" || a.tool === "tab") return "invalidate";
    if (!r.ok) return "failed";
  }

  private blocked(a: Action, risk: Risk, reason: string, results: string[]): "failed" {
    results.push(`${a.tool}: not done. ${reason}`);
    this.o.driver.caption(reason, "blocked");
    void this.o.trail?.add("blocked", { action: a, scope: risk.scope, reason });
    return "failed";
  }

  /** Tainted, on a page of another origin than the task's first one. */
  private away(): boolean {
    return this.tainted && originOf(this.page.url) !== this.firstOrigin;
  }

  /** navigate and tab. Free until the task is tainted; a tab the task did not start on or open always asks. */
  private async moveRisk(a: Action): Promise<{ risk: Risk; taints?: boolean } | { error: string }> {
    const look: Risk = { scope: "read", why: "looks only" };
    if (a.tool === "tab" && a.op === "close") return { risk: look };
    if (a.tool === "tab" && a.op === "switch") {
      if (a.tab === undefined || !this.o.driver.tabInfo) return { risk: look };
      const info = await this.o.driver.tabInfo(a.tab);
      if (!info) return { error: `There is no tab ${a.tab}.` };
      if (info.owned) return { risk: look };
      return { risk: { scope: "send", why: "switches to a tab this task did not open, so Foxdive would read it", target: info.url }, taints: true };
    }
    if (!this.tainted) return { risk: look };
    const url = a.url ?? "";
    const want = normURL(url, this.page.url);
    // A URL the user typed in the goal, exactly: neither the model nor the page can have put data in it.
    if (want && goalURLs(this.goal).some((u) => normURL(u) === want)) return { risk: look };
    // A link the page shows, exactly, on the task's first origin. A page link to another origin asks:
    // the page wrote it, and opening it tells that origin what the task saw (the same as a click with `leaves`).
    const to = want ? originOf(want) : "";
    if (want && this.page.links.some((u) => normURL(u) === want)) {
      if (to === this.firstOrigin) return { risk: look };
      return { risk: { scope: "send", why: `opens a link to ${to}, not the site this task started on (${this.firstOrigin || "unknown"}), after seeing page data`, target: url } };
    }
    return { risk: { scope: "send", why: "opens an address that is not a link on this page or in your goal; the address can carry page data out", target: url } };
  }

  /**
   * While tainted: typing, picking, dragging and clicks that leave the site ask first; so do clicks, hovers,
   * every scroll (by direction too) and key presses on another origin than the first one.
   * Except typing (no Enter) and picking goal text, on the first site, outside password fields: see userSourced().
   */
  private taintRisk(a: Action, r: Risk): Risk {
    if (!this.tainted || (r.scope !== "read" && r.scope !== "fill")) return r;
    const home = !!this.firstSite && siteOf(this.page.url) === this.firstSite;
    if (a.tool === "type" && !a.enter && r.scope === "fill" && !r.password && home && userSourced(a.text ?? "", [this.goal])) {
      return { ...r, why: "types text from your goal on the site the task started on" };
    }
    if (a.tool === "select" && r.scope === "fill" && r.option && home && userSourced(r.option, [this.goal])) {
      return { ...r, why: "picks an option named in your goal on the site the task started on" };
    }
    if (a.tool === "type") return { ...r, scope: "send", why: "types text the model chose after seeing page data", fields: [{ name: "Text", value: r.sensitive ? mask(a.text ?? "") : a.text ?? "" }] };
    if (a.tool === "select") return { ...r, scope: "send", why: "picks an option the model chose after seeing page data", fields: [{ name: "Option", value: a.option ?? a.text ?? "" }] };
    if (a.tool === "drag") return { ...r, scope: "send", why: "drags an element after seeing page data", fields: [{ name: "Drop on", value: `[${a.to ?? "?"}]` }] };
    if (r.leaves) return { ...r, scope: "send", why: "leaves this site after seeing page data", target: r.leaves };
    const here = originOf(this.page.url);
    // Away from the first origin, anything that touches an element can signal to that page (hover and key handlers, scroll position).
    // Every scroll, by direction too: the page sees the scroll position, so "down for 1, up for 0" would spell out data (round 5).
    const touches = a.tool === "click" || a.tool === "press" || a.tool === "hover" || a.tool === "scroll";
    if (touches && here !== this.firstOrigin) {
      const verb = a.tool === "click" ? "clicks" : a.tool === "press" ? `presses ${a.key ?? "Enter"}` : a.tool === "hover" ? "hovers" : a.ref !== undefined || a.name ? "scrolls to an element" : `scrolls ${a.dir ?? "down"}`;
      return { ...r, scope: "send", why: `${verb} on ${here || "a page"}, not the site this task started on (${this.firstOrigin || "unknown"})`, target: this.page.url };
    }
    return r;
  }
}

const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
const WORDCHAR = /[\p{L}\p{N}]/u;

/**
 * True if `text` appears verbatim (case-insensitive, whitespace-normalised) in one of
 * `sources`, and not as part of a longer word or number ("739" is not in "739201").
 * Empty text never counts.
 */
export function userSourced(text: string, sources: string[]): boolean {
  const want = norm(text);
  if (!want) return false;
  const cutStart = WORDCHAR.test(want[0] ?? "");
  const cutEnd = WORDCHAR.test(want.at(-1) ?? "");
  for (const src of sources) {
    const s = norm(src);
    for (let i = s.indexOf(want); i !== -1; i = s.indexOf(want, i + 1)) {
      const okStart = !cutStart || !WORDCHAR.test(s[i - 1] ?? " ");
      const okEnd = !cutEnd || !WORDCHAR.test(s[i + want.length] ?? " ");
      if (okStart && okEnd) return true;
    }
  }
  return false;
}

/** The origin, or for an opaque origin ("null": file:, about:srcdoc, data:) the URL without its hash, so two different files do not count as one site. */
function siteOf(url: string): string {
  const o = originOf(url);
  return o && o !== "null" ? o : url.replace(/#.*$/, "");
}

function originOf(url: string): string {
  try { return new URL(url).origin; } catch { return ""; }
}

/** The URL in its normal form (http and https only), or null. */
export function normURL(url: string, base?: string): string | null {
  try {
    const u = new URL(url, base || undefined);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

/** URLs the user typed in the goal: full ones, and bare hosts or host/paths (as https). */
export function goalURLs(goal: string): string[] {
  const out: string[] = [];
  const trim = (t: string) => t.replace(/[.,;:!?)\]}'"»”’]+$/, "");
  for (const m of goal.matchAll(/\bhttps?:\/\/[^\s<>"'`]+/gi)) out.push(trim(m[0]));
  for (const m of goal.matchAll(/(?<![\w@./:-])((?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s<>"'`]*)?)/gi)) out.push(`https://${trim(m[1] ?? "")}`);
  return out;
}

export function actionLabel(a: Action): string {
  const t = a.ref !== undefined ? `[${a.ref}]` : a.name ? `“${a.name}”` : "";
  switch (a.tool) {
    case "click": return `Click ${t}`;
    case "type": return `Type “${(a.text ?? "").slice(0, 30)}” in ${t}`;
    case "press": return `Press ${a.key ?? "Enter"}`;
    case "select": return `Pick “${a.option ?? a.text}” in ${t}`;
    case "navigate": return `Open ${a.url}`;
    case "tab": return `${a.op ?? "open"} tab ${a.url ?? a.tab ?? ""}`;
    case "scroll": return `Scroll ${a.dir ?? `to ${t}`}`;
    case "hover": return `Hover ${t}`;
    case "drag": return `Drag ${t} to [${a.to}]`;
    case "wait": return a.text ? `Wait for “${a.text}”` : "Waiting…";
    case "extract": return a.what === "table" ? "Reading the table" : `Reading ${t || "the page"}`;
    case "read": return "Reading the page";
    case "point": return `Pointing at ${t}`;
    case "annotate": return `Marking ${t}`;
    case "ask": return "Asking you";
    default: return `${a.tool} ${t}`.trim();
  }
}
