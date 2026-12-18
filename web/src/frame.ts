// One simulated tab: a fixture site in a same-origin iframe (srcdoc, so it
// also works from file://), with the real Foxdive page runtime (overlay,
// cursor buddy, perception, shield, actions) and the real agent loop. It is
// mountFoxdive() from src/mount.ts, opened up so the demo can time every
// driver call for the speed HUD and show the site's made-up host name.
import { Agent, documentDriver, PageRuntime, type AgentEvent, type Approval, type Driver, type Memories, type MouseSpeed, type Provider, type RunResult, type Trail } from "../../src/index.js";

export interface Site {
  id: string;
  host: string;
  path: string;
  title: string;
  html: string;
  favicon: string;
}

export interface StepTiming {
  tool: string;
  label: string;
  /** Snapshot + shield for the look before this step (0 when the step reused it). */
  perceiveMs: number;
  classifyMs: number;
  /** DOM events + settle (click, type…) or drawing (point, annotate). */
  actMs: number;
  /** Cursor-buddy flight and label animation. Follows the mouse-speed setting. */
  animMs: number;
}

export interface RunStats {
  goal: string;
  start: number;
  end?: number;
  /** Time spent waiting for the user (approval cards, paused), excluded from steps/s. */
  humanMs: number;
  firstActionMs?: number;
  looks: number[];
  steps: StepTiming[];
  result?: RunResult;
}

export interface FrameHooks {
  trail: Trail;
  memory: Memories;
  speed: () => MouseSpeed;
  capMinor: () => number;
  instructions: () => string;
  onEvent: (e: AgentEvent, tab: FrameTab) => void;
  onStats: (s: RunStats, tab: FrameTab) => void;
  onSubmit: (goal: string, tab: FrameTab) => void;
  onMic: (down: boolean, tab: FrameTab) => void;
  /** The approval window, drawn outside the site's iframe (as the extension's own window). */
  approve: (a: Approval, tab: FrameTab) => Promise<boolean>;
  /** The site's "Show the Foxdive window" button. */
  showApproval: () => void;
}

const now = () => performance.now();

export class FrameTab {
  runtime!: PageRuntime;
  agent: Agent | null = null;
  stats: RunStats | null = null;
  provider: Provider | null = null;
  private loaded: Promise<void> = Promise.resolve();
  private lastLook = 0;
  private pendingClassify = 0;
  private pendingAnim = 0;
  private waitStart = 0;

  constructor(readonly site: Site, readonly frame: HTMLIFrameElement, private h: FrameHooks) {
    frame.addEventListener("load", () => this.mount());
  }

  get doc() { return this.frame.contentDocument as Document; }

  /** True while a goal runs (including paused or waiting for the user). */
  get busy() { return !!this.agent && ["thinking", "acting", "paused", "waiting"].includes(this.agent.current); }

  /** Loads (or reloads) the site; resolves when Foxdive is mounted on it. */
  load(): Promise<void> {
    if (this.busy) this.agent?.stop("The page was reloaded");
    this.loaded = new Promise((done) => this.frame.addEventListener("load", () => setTimeout(done, 0), { once: true }));
    // A fresh srcdoc string each time forces a real reload.
    this.frame.srcdoc = `${this.site.html}<!-- ${Date.now()} -->`;
    return this.loaded;
  }

  private mount() {
    this.runtime?.destroy();
    this.runtime = new PageRuntime(this.doc, {
      speed: this.h.speed(),
      onSubmit: (goal) => this.h.onSubmit(goal, this),
      onStop: () => this.agent?.stop("You pressed Stop"),
      onResume: () => this.agent?.resume(),
      onEscEsc: () => this.agent?.stop("You pressed Esc twice"),
      onTakeover: (why) => this.agent?.pause(why),
      onMic: (down) => this.h.onMic(down, this),
    });
    this.runtime.overlay.openBar(false);
    // The sites are single pages: links say so instead of leaving the demo.
    this.doc.addEventListener("click", (e) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a) return;
      e.preventDefault();
      this.runtime.caption(`Demo: links do not open here (${(a as HTMLAnchorElement).href}).`, "blocked");
    }, true);
    if (this.agent) {
      this.runtime.setState(this.agent.current);
      this.runtime.overlay.setGoal(this.agent.goal);
    }
  }

  setSpeed(s: MouseSpeed) { this.runtime?.setOptions({ speed: s }); }

  private driver(): Driver {
    const base = documentDriver(() => this.runtime);
    const step = (tool: string, label: string, actMs: number, animMs: number) => {
      const st = this.stats;
      if (!st) return;
      if (st.firstActionMs === undefined) st.firstActionMs = now() - st.start;
      st.steps.push({ tool, label, perceiveMs: this.lastLook, classifyMs: this.pendingClassify, actMs, animMs });
      this.lastLook = 0;
      this.pendingClassify = 0;
      this.pendingAnim = 0;
      this.h.onStats(st, this);
    };
    const human = <T>(p: Promise<T>) => {
      const t = now();
      return p.finally(() => { if (this.stats) this.stats.humanMs += now() - t; });
    };
    return {
      ...base,
      observe: async (force) => {
        const t = now();
        const r = await base.observe(force);
        const ms = now() - t;
        this.lastLook = ms;
        this.stats?.looks.push(ms);
        return { ...r, host: this.site.host };
      },
      classify: async (a) => {
        const t = now();
        const r = await base.classify(a);
        this.pendingClassify = now() - t;
        return r;
      },
      fly: async (a) => {
        const t = now();
        await base.fly(a);
        this.pendingAnim = now() - t;
      },
      act: async (a, bind) => {
        const t = now();
        const r = await base.act(a, bind);
        step(a.tool, describe(a), now() - t, this.pendingAnim);
        return r;
      },
      point: async (target, label) => {
        const t = now();
        const r = await base.point(target, label);
        step("point", `Point: ${label}`, 0, now() - t);
        return r;
      },
      annotate: async (a) => {
        const t = now();
        const r = await base.annotate(a);
        step("annotate", `Annotate “${a.name ?? a.ref}”`, now() - t, 0);
        return r;
      },
      navigate: async () => ({ ok: false, note: "The demo sites are single pages; there is nothing else to open here." }),
      tab: async () => ({ ok: false, note: "Tabs are not driven in the web demo; the extension opens and closes real tabs." }),
      // The site only shows "waiting"; the yes or no is given in the approval window.
      approve: (a) => human((async () => {
        this.runtime.overlay.waitCard(a.risk.scope, a.text, () => this.h.showApproval());
        try {
          return await this.h.approve(a, this);
        } finally {
          this.runtime.overlay.closeWaitCard();
        }
      })()),
      ask: (q) => human(base.ask(q)),
    };
  }

  /** Starts a goal with a provider. `hold`: voice, page changes wait for release(). */
  run(goal: string, provider: Provider, opts: { hold?: boolean } = {}): { agent: Agent; done: Promise<RunResult> } {
    if (this.busy) this.agent?.stop("A new goal started");
    this.runtime.overlay.clearNotes();
    this.provider = provider;
    const stats: RunStats = { goal, start: now(), humanMs: 0, looks: [], steps: [] };
    this.stats = stats;
    this.lastLook = 0;
    const agent = new Agent({
      provider,
      driver: this.driver(),
      trail: this.h.trail,
      memory: this.h.memory,
      capMinor: this.h.capMinor(),
      instructions: this.h.instructions(),
      onEvent: (e) => {
        if (e.type === "state") {
          if (e.state === "paused") this.waitStart = now();
          else if (this.waitStart) { stats.humanMs += now() - this.waitStart; this.waitStart = 0; }
        }
        this.h.onEvent(e, this);
      },
    });
    if (opts.hold) agent.holdChanges();
    this.agent = agent;
    this.runtime.overlay.setGoal(goal);
    this.h.onStats(stats, this);
    const done = agent.run(goal).then((r) => {
      stats.end = now();
      stats.result = r;
      this.h.onStats(stats, this);
      return r;
    });
    return { agent, done };
  }
}

function describe(a: { tool: string; name?: string; ref?: number; text?: string; option?: string }): string {
  const t = a.name ? `“${a.name}”` : a.ref !== undefined ? `[${a.ref}]` : "";
  if (a.tool === "type") return `Type “${(a.text ?? "").slice(0, 24)}” in ${t}`;
  if (a.tool === "select") return `Pick “${a.option ?? a.text}” in ${t}`;
  if (a.tool === "read") return "Read the page";
  if (a.tool === "extract") return "Extract text";
  return `${a.tool[0]?.toUpperCase()}${a.tool.slice(1)} ${t}`.trim();
}
