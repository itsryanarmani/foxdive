// mountFoxdive(): the overlay and the agent on a given document or iframe,
// with no extension. The web demo uses it with the scripted planner; the bench
// uses the same driver. Everything stays in the page.
import { Agent, type Driver, type RunResult } from "./agent.js";
import { memoryTrail, type Trail } from "./trail.js";
import { PageRuntime, type PageOptions } from "./page.js";
import { scriptedProvider, type ScriptTurn, type ScriptOptions } from "./scripted.js";
import type { MouseSpeed } from "./overlay/overlay.js";
import type { AgentEvent, Provider } from "./types.js";

/** A Driver for one document (or the document inside an iframe, across navigations). */
export function documentDriver(get: () => PageRuntime, opts: { onNavigate?: (url: string) => Promise<void> } = {}): Driver {
  return {
    observe: async (force) => get().observe(force),
    classify: async (a) => get().classify(a),
    act: (a, bind) => get().act(a, bind),
    navigate: async (url) => {
      if (!/^https?:\/\//i.test(url) && !url.startsWith("/")) return { ok: false, note: "Only http(s) links can be opened." };
      if (opts.onNavigate) {
        await opts.onNavigate(url);
        return { ok: true, note: `Opened ${url}.`, navigated: true };
      }
      (get().doc.defaultView as Window).location.assign(url);
      return { ok: true, note: `Opening ${url}.`, navigated: true };
    },
    tab: async () => ({ ok: false, note: "Tabs are not available here; use navigate." }),
    fly: (a, o) => get().fly(a, o),
    point: (t, label, o) => get().point(t, label, o),
    annotate: async (a, o) => get().annotate(a, o),
    caption: (t, k) => get().caption(t, k),
    say: (t) => get().say(t),
    setState: (s, n) => get().setState(s, n),
    approve: (a) => get().approve(a.risk.scope, a.text),
    ask: (q) => get().ask(q),
  };
}

export interface MountOptions {
  /** A model provider. Default: the scripted planner with `script`. */
  provider?: Provider;
  script?: ScriptTurn[];
  scriptOptions?: ScriptOptions;
  speed?: MouseSpeed;
  speak?: boolean;
  capMinor?: number;
  instructions?: string;
  /** The user's saved details, one "Label: value" per line. */
  profile?: string;
  /** Open the command bar at once. Default true. */
  openBar?: boolean;
  /** Accept synthetic clicks on Approve. Only for demos that drive the page from script. */
  allowUntrusted?: boolean;
  onEvent?: (e: AgentEvent) => void;
}

export interface Mounted {
  run(goal: string): Promise<RunResult>;
  stop(): void;
  resume(): void;
  destroy(): void;
  readonly runtime: PageRuntime;
  readonly trail: Promise<Trail>;
  readonly agent: Agent | null;
}

/**
 * Mounts Foxdive on a document, or on an iframe's document (same origin).
 * For an iframe, it re-mounts after each navigation inside the frame.
 */
export function mountFoxdive(target: Document | HTMLIFrameElement, o: MountOptions = {}): Mounted {
  const frame = "contentDocument" in target ? target : null;
  const docOf = () => (frame ? (frame.contentDocument as Document) : (target as Document));
  let agent: Agent | null = null;
  const trail = memoryTrail();
  const pageOpts: PageOptions = {
    speed: o.speed ?? "normal",
    speak: o.speak,
    allowUntrusted: o.allowUntrusted,
    onSubmit: (goal) => void m.run(goal),
    onStop: () => agent?.stop("You pressed Stop"),
    onResume: () => agent?.resume(),
    onEscEsc: () => agent?.stop("You pressed Esc twice"),
    onTakeover: (why) => agent?.pause(why),
  };
  let runtime = new PageRuntime(docOf(), pageOpts);
  if (o.openBar !== false) runtime.overlay.openBar(false);
  const onLoad = () => {
    runtime.destroy();
    runtime = new PageRuntime(docOf(), pageOpts);
    if (o.openBar !== false) runtime.overlay.openBar(false);
    if (agent) {
      runtime.setState(agent.current);
      runtime.overlay.setGoal(agent.goal);
    }
  };
  frame?.addEventListener("load", onLoad);
  const navigate = frame
    ? (url: string) => new Promise<void>((done) => {
        frame.addEventListener("load", () => setTimeout(done, 0), { once: true });
        (frame.contentWindow as Window).location.assign(url);
      })
    : undefined;
  const driver = documentDriver(() => runtime, { onNavigate: navigate });

  const m: Mounted = {
    get runtime() { return runtime; },
    get agent() { return agent; },
    trail,
    async run(goal) {
      agent?.stop("A new goal started");
      const provider = o.provider ?? scriptedProvider(o.script ?? [[{ tool: "say", text: "I have no script for this demo." }, { tool: "finish", summary: "Nothing to do." }]], o.scriptOptions);
      agent = new Agent({ provider, driver, trail: await trail, capMinor: o.capMinor, instructions: o.instructions, profile: o.profile, onEvent: o.onEvent });
      runtime.overlay.setGoal(goal);
      return agent.run(goal);
    },
    stop: () => agent?.stop(),
    resume: () => agent?.resume(),
    destroy() {
      agent?.stop();
      frame?.removeEventListener("load", onLoad);
      runtime.destroy();
    },
  };
  return m;
}
