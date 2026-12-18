// The background: it runs the agent loop for a task, owns the foxgate host
// (approvals), the foxtrail log and the memory, and talks to the content
// script of the tab the task works in. One task runs at a time.
import { Agent, type Driver } from "../src/agent.js";
import { openMemories } from "../src/memory.js";
import { createProvider, PRESETS } from "../src/providers.js";
import { parseScript, scriptedProvider } from "../src/scripted.js";
import { Speculator } from "../src/speculate.js";
import { hasWebsiteContent, sendsOffDevice } from "./consent.js";
import { createApprovals } from "./approvals.js";
import { allowMessage, fromExtension } from "./policy.js";
import { openTrail, type Trail } from "../src/trail.js";
import type { Action, ActionResult, AgentEvent, ChatMessage, Provider } from "../src/types.js";
import { api, isFirefox, type Tab } from "./api.js";
import { loadSettings, type Settings } from "./settings.js";

let trailP: Promise<Trail> | null = null;
const trail = () => (trailP ??= openTrail());
let memP: ReturnType<typeof openMemories> | null = null;
const memory = () => (memP ??= openMemories());

interface Task { agent: Agent; tabId: number; goal: string; events: AgentEvent[]; done: Promise<unknown>; result?: unknown; prompts?: ChatMessage[][] }
let task: Task | null = null;
let last: Task | null = null;
let voiceTab: number | null = null;

const NOT_THERE = /Receiving end does not exist|Could not establish connection/i;
const UNLOADED = /message channel closed|message port closed|context invalidated|Conduits|destroyed before|disconnected/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- Approvals ---------------------------------------------------------------
// The yes or no comes from a small window Foxdive owns (approve.html), never
// from the page: a page can draw over its own content, not over another window.

const approvals = createApprovals({
  page: api.runtime.getURL("approve.html"),
  async open(url) {
    if (api.windows) {
      const w = await api.windows.create({ url, type: "popup", width: 480, height: 620, focused: true });
      return { windowId: w.id, tabId: w.tabs?.[0]?.id };
    }
    // Firefox for Android has no windows: a tab of its own.
    const t = await api.tabs.create({ url, active: true });
    return { tabId: t.id };
  },
  async close(h) {
    if (h.windowId !== undefined && api.windows) await api.windows.remove(h.windowId);
    else if (h.tabId !== undefined) await api.tabs.remove(h.tabId);
  },
  async focus(h) {
    if (h.windowId !== undefined && api.windows) await api.windows.update(h.windowId, { focused: true, drawAttention: true });
    else if (h.tabId !== undefined) await api.tabs.update(h.tabId, { active: true });
  },
});
api.windows?.onRemoved.addListener((windowId: number) => approvals.closed({ windowId }));

// --- Content script plumbing -------------------------------------------------

async function send<T = unknown>(tabId: number, m: Record<string, unknown>): Promise<T> {
  const r = await api.tabs.sendMessage(tabId, m, { frameId: 0 });
  if (r && typeof r === "object" && "error" in r && Object.keys(r).length === 1) throw new Error(String((r as { error: string }).error));
  return r as T;
}

async function ensureContent(tabId: number): Promise<void> {
  try {
    await send(tabId, { op: "ping" });
    return;
  } catch { /* not there yet */ }
  await api.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  const s = await loadSettings();
  await send(tabId, { op: "options", options: pageOptions(s) }).catch(() => undefined);
}

const pageOptions = (s: Settings) => ({ speed: s.speed, speak: s.speak });

function waitLoad(tabId: number, timeoutMs = 15_000): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      api.tabs.onUpdated.removeListener(on);
      clearTimeout(t);
      resolve();
    };
    const on = (id: number, info: { status?: string }) => { if (id === tabId && info.status === "complete") finish(); };
    const t = setTimeout(finish, timeoutMs);
    api.tabs.onUpdated.addListener(on);
    api.tabs.get(tabId).then((tab) => { if (tab.status === "complete") setTimeout(() => api.tabs.get(tabId).then((t2) => t2.status === "complete" && finish(), finish), 50); }, finish);
  });
}

/** True if the goal names this tab: its title, its host, or a word of its host (e.g. "github"). */
function goalNames(goal: string, t: { title?: string; url?: string }): boolean {
  const g = goal.toLowerCase();
  const title = (t.title ?? "").trim().toLowerCase();
  if (title.length >= 3 && g.includes(title)) return true;
  let host = "";
  try { host = new URL(t.url ?? "").hostname.replace(/^www\./, ""); } catch { return false; }
  if (!host) return false;
  return g.includes(host) || host.split(".").slice(0, -1).some((w) => w.length >= 4 && /^[a-z0-9-]+$/.test(w) && new RegExp(`\\b${w}\\b`).test(g));
}

/**
 * The tabs the model may see: the ones this task started on or opened, and
 * others only when the user's goal names them. Other tabs' titles can hold
 * private data (mail subjects) and are an injection target.
 */
async function tabsLine(current: number, owned: ReadonlySet<number>, goal: string): Promise<string> {
  const tab = await api.tabs.get(current);
  const tabs = await api.tabs.query({ windowId: tab.windowId });
  return tabs
    .filter((t: Tab) => t.id !== undefined && (owned.has(t.id) || goalNames(goal, t)))
    .slice(0, 8)
    .map((t: Tab) => `[${t.id}] ${(t.title ?? "").slice(0, 40)}${t.id === current ? " (current)" : ""}`)
    .join("; ");
}

/** The Driver for a task: one current tab, which tab actions can change. */
function extensionDriver(startTab: number, s: Settings, goal: string): Driver & { tabId: () => number } {
  let tabId = startTab;
  /** Tabs this task started on or opened (or the user approved a switch to). */
  const owned = new Set<number>([startTab]);
  // Send first; inject the content script only when nothing answers (saves a round trip per step).
  const page = async <T>(m: Record<string, unknown>): Promise<T> => {
    try {
      return await send<T>(tabId, m);
    } catch (e) {
      if (!NOT_THERE.test(String(e))) throw e;
      await ensureContent(tabId);
      return send<T>(tabId, m);
    }
  };
  const settleNav = async (): Promise<void> => {
    await sleep(60);
    await waitLoad(tabId);
    await ensureContent(tabId);
    await send(tabId, { op: "open-bar", goal }).catch(() => undefined);
  };
  return {
    tabId: () => tabId,
    async observe(force) {
      const r = await page<{ obs: never; shield: never; host: string }>({ op: "observe", force });
      return { ...r, tabs: await tabsLine(tabId, owned, goal).catch(() => undefined) };
    },
    classify: (a) => page({ op: "classify", action: a }),
    async tabInfo(id) {
      const t = await api.tabs.get(id).catch(() => null);
      return t ? { owned: owned.has(id), url: t.url ?? "" } : null;
    },
    async act(a, bind) {
      try {
        const r = await page<ActionResult>({ op: "act", action: a, bind });
        if (r.navigated) await settleNav();
        return r;
      } catch (e) {
        // The page unloaded during the action: the click navigated.
        if (UNLOADED.test(String(e))) {
          await settleNav();
          return { ok: true, note: "Done. A new page loaded.", navigated: true };
        }
        throw e;
      }
    },
    async navigate(url) {
      if (!/^https?:\/\//i.test(url)) return { ok: false, note: "Only http and https links can be opened." };
      await api.tabs.update(tabId, { url });
      await settleNav();
      return { ok: true, note: `Opened ${url}.`, navigated: true };
    },
    async tab(a: Action) {
      if (a.op === "switch") {
        if (a.tab === undefined) return { ok: false, note: "Which tab? Give its id." };
        // The agent asked the user first if the task did not open this tab.
        await api.tabs.update(a.tab, { active: true });
        tabId = a.tab;
        owned.add(tabId);
        await ensureContent(tabId);
        await send(tabId, { op: "open-bar", goal }).catch(() => undefined);
        return { ok: true, note: `Switched to tab ${a.tab}.`, navigated: true };
      }
      if (a.op === "close") {
        const t = await api.tabs.get(tabId);
        // Go back only to a tab of this task (the opener first), never to some other tab in the window.
        const open = new Set((await api.tabs.query({ windowId: t.windowId })).map((x: Tab) => x.id));
        owned.delete(tabId);
        const back = [t.openerTabId, ...[...owned].reverse()].find((id) => id !== undefined && owned.has(id) && open.has(id));
        await api.tabs.remove(tabId);
        if (back === undefined) return { ok: false, note: "That was the last tab of this task." };
        tabId = back;
        await api.tabs.update(tabId, { active: true });
        await ensureContent(tabId);
        await send(tabId, { op: "open-bar", goal }).catch(() => undefined);
        return { ok: true, note: `Closed the tab; now on tab ${tabId}.`, navigated: true };
      }
      if (!a.url || !/^https?:\/\//i.test(a.url)) return { ok: false, note: "Open needs an http(s) url." };
      const t = await api.tabs.create({ url: a.url, active: true, openerTabId: tabId });
      tabId = t.id as number;
      owned.add(tabId);
      await settleNav();
      return { ok: true, note: `Opened ${a.url} in a new tab [${tabId}].`, navigated: true };
    },
    fly: (a, o) => page({ op: "fly", action: a, noScroll: !!o?.noScroll }).then(() => undefined, () => undefined),
    point: (target, label, o) => page({ op: "point", target, label, noScroll: !!o?.noScroll }),
    annotate: (a, o) => page({ op: "annotate", action: a, noScroll: !!o?.noScroll }),
    caption: (text, kind) => void page({ op: "caption", text, kind }).catch(() => undefined),
    say: (text) => void page({ op: "say", text }).catch(() => undefined),
    setState: (state, note) => {
      // The task ended: an approval window still open must not count any more.
      if (state === "done" || state === "stopped" || state === "error") approvals.cancelAll();
      void page({ op: "state", state, note }).catch(() => undefined);
    },
    async approve(a) {
      // The page only shows "waiting"; the answer comes from the approval window.
      const at = await api.tabs.get(tabId).catch(() => null);
      const pageUrl = at?.url ?? "";
      let host = "";
      try { host = new URL(pageUrl).host; } catch { /* not a URL */ }
      void page({ op: "approve-wait", scope: a.risk.scope, text: a.text }).catch(() => undefined);
      try {
        return await approvals.request(a, { host, pageUrl });
      } finally {
        void page({ op: "approve-wait-done" }).catch(() => undefined);
      }
    },
    ask: (q) => page<string | null>({ op: "ask", question: q }),
  };
}

// --- Providers ---------------------------------------------------------------

/** The in-browser model. Firefox: in this background page. Chrome: in an offscreen document. */
function browserProvider(model: string): Provider {
  return {
    id: "browser",
    label: "In-browser model",
    async *stream(messages: ChatMessage[], signal: AbortSignal) {
      if (isFirefox || !api.offscreen) {
        const m = (await import("./browser-model.js" as string)) as { generate: (msgs: ChatMessage[], model: string, onToken: (t: string) => void, signal: AbortSignal) => Promise<void> };
        const queue: string[] = [];
        let wake: (() => void) | null = null;
        let finished = false;
        let failed: unknown = null;
        m.generate(messages, model, (t) => { queue.push(t); wake?.(); }, signal).then(() => { finished = true; wake?.(); }, (e) => { failed = e; finished = true; wake?.(); });
        while (!finished || queue.length) {
          if (queue.length) yield queue.shift() as string;
          else await new Promise<void>((r) => { wake = r; });
        }
        if (failed) throw failed;
        return;
      }
      const ctx = await api.runtime.getContexts?.({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
      if (!ctx?.length) await api.offscreen.createDocument({ url: "offscreen.html", reasons: ["WORKERS"], justification: "Runs the in-browser language model the user picked." });
      const port = api.runtime.connect({ name: "model" });
      const queue: string[] = [];
      let wake: (() => void) | null = null;
      let finished = false;
      let failed: string | null = null;
      port.onMessage.addListener((msg: { token?: string; done?: boolean; error?: string }) => {
        if (msg.token) queue.push(msg.token);
        if (msg.error) failed = msg.error;
        if (msg.done || msg.error) finished = true;
        wake?.();
      });
      signal.addEventListener("abort", () => port.disconnect());
      port.postMessage({ messages, model });
      while (!finished || queue.length) {
        if (queue.length) yield queue.shift() as string;
        else await new Promise<void>((r) => { wake = r; });
      }
      if (failed) throw new Error(failed);
    },
  };
}

function makeProvider(s: Settings): Provider {
  if (s.preset === "scripted") return scriptedProvider(parseScript(s.script || "[]"), { chunk: 24 });
  if (s.preset === "browser") return browserProvider(s.models.browser || PRESETS.find((p) => p.id === "browser")!.model);
  return createProvider({ preset: s.preset, apiKey: s.keys[s.preset], model: s.models[s.preset], baseURL: s.baseURLs[s.preset] });
}

// --- Tasks -------------------------------------------------------------------

async function startTask(tabId: number, goal: string, opts: { hold?: boolean } = {}): Promise<Task> {
  task?.agent.stop("A new goal started");
  const s = await loadSettings();
  await ensureContent(tabId);
  await send(tabId, { op: "options", options: pageOptions(s) }).catch(() => undefined);
  await send(tabId, { op: "open-bar", goal }).catch(() => undefined);
  const driver = extensionDriver(tabId, s, goal);
  const events: AgentEvent[] = [];
  let provider: Provider;
  try {
    if (sendsOffDevice(s.preset, s.baseURLs[s.preset]) && !(await hasWebsiteContent())) {
      throw new Error("Firefox does not allow Foxdive to send page content off this computer (a cloud preset, or a base URL that is not on this computer). Pick the preset again in Settings to allow it, or use a local one.");
    }
    provider = makeProvider(s);
  } catch (e) {
    driver.setState("error", (e as Error).message);
    throw e;
  }
  const agent = new Agent({
    provider,
    driver,
    trail: await trail(),
    memory: memory(),
    instructions: s.instructions,
    profile: s.profile,
    capMinor: s.capMinor,
    onEvent: (e) => { events.push(e); if (events.length > 500) events.shift(); },
  });
  if (opts.hold) agent.holdChanges();
  const t: Task = { agent, tabId, goal, events, done: Promise.resolve(), prompts: (provider as { prompts?: ChatMessage[][] }).prompts };
  t.done = agent.run(goal).then((r) => { t.result = r; if (task === t) task = null; last = t; return r; });
  task = t;
  last = t;
  return t;
}

let speculator: Speculator | null = null;
let speculatorTab = -1;
function voiceFor(tabId: number): Speculator {
  if (speculator && speculatorTab !== tabId) { speculator.cancel(); speculator = null; }
  speculatorTab = tabId;
  speculator ??= new Speculator({
    start: (goal) => {
      const p = startTask(tabId, goal, { hold: true });
      return {
        holdChanges: () => void p.then((t) => t.agent.holdChanges()),
        release: () => void p.then((t) => t.agent.release()),
        stop: (why) => void p.then((t) => t.agent.stop(why)),
      };
    },
    onEvent: (e) => void trail().then((t) => t.add(`voice.${e.type}`, { goal: e.goal })),
  });
  return speculator;
}

// --- Messages ----------------------------------------------------------------

type Msg = { op: string; [k: string]: unknown };
type Sender = { tab?: Tab; url?: string };
async function handle(m: Msg, sender: Sender): Promise<unknown> {
  // A content script acts on its own tab only; Foxdive's pages may name a tab.
  const tabId = fromExtension(sender, api.runtime.getURL("")) && typeof m.tabId === "number" ? m.tabId : sender.tab?.id;
  switch (m.op) {
    case "hello": return pageOptions(await loadSettings());
    case "submit": {
      if (tabId === undefined) return { error: "no tab" };
      speculator?.cancel();
      await startTask(tabId, String(m.goal));
      return { ok: true };
    }
    case "voice": {
      if (tabId === undefined) return false;
      const s = await loadSettings();
      if (m.final) {
        if (s.speculate) voiceFor(tabId).final(String(m.text));
        else await startTask(tabId, String(m.text));
      } else if (s.speculate) voiceFor(tabId).partial(String(m.text));
      return true;
    }
    case "voice-window": {
      voiceTab = tabId ?? null;
      const url = api.runtime.getURL("voice.html");
      await (api.windows ? api.windows.create({ url, type: "popup", width: 420, height: 300 }) : api.tabs.create({ url }));
      return true;
    }
    case "voice-final": {
      if (voiceTab === null) return { error: "no tab for the voice goal" };
      await api.tabs.update(voiceTab, { active: true });
      await startTask(voiceTab, String(m.text));
      return true;
    }
    case "approval-view": return approvals.view(m.id, m.nonce);
    case "approval-answer": return approvals.answer(m.id, m.nonce, m.digest, m.yes);
    case "approval-focus": await approvals.focus(); return true;
    case "stop": task?.agent.stop(String(m.why ?? "Stopped")); speculator?.cancel(); return true;
    case "resume": task?.agent.resume(); return true;
    case "takeover": task?.agent.pause(String(m.why ?? "You took over")); return true;
    // For the options page and the E2E test.
    case "run": {
      if (tabId === undefined) return { error: "no tab" };
      const t = await startTask(tabId, String(m.goal));
      return m.wait ? t.done : { ok: true };
    }
    case "status": {
      const t = task ?? last;
      return t ? { running: task !== null, state: t.agent.current, goal: t.goal, tabId: t.tabId, events: t.events, result: t.result ?? null, spent: t.agent.safety.spent(), prompts: m.prompts ? t.prompts ?? null : undefined } : { running: false };
    }
    case "tab-id": {
      const tabs = await api.tabs.query({});
      return tabs.find((t: Tab) => t.url === m.url || (typeof m.url === "string" && t.url?.startsWith(m.url)))?.id ?? null;
    }
    case "ui": {
      const id = typeof m.tabId === "number" ? m.tabId : (task ?? last)?.tabId;
      return id === undefined ? null : send(id, { op: "ui" }).catch(() => null);
    }
    case "trail": {
      const tr = await trail();
      return { entries: await tr.entries(), verify: await tr.verify() };
    }
    case "trail-export": return (await trail()).exportJsonl();
    case "memory-list": return memory().list();
    case "memory-add": await memory().remember(String(m.text)); return true;
    case "memory-forget": await memory().forget(String(m.id)); return true;
    case "memory-reset": await memory().reset(); return true;
    default: return undefined;
  }
}

api.runtime.onMessage.addListener((m: Msg, sender: Sender, reply: (v: unknown) => void) => {
  if (!m || typeof m.op !== "string" || !allowMessage(m.op, sender, api.runtime.getURL(""))) {
    reply({ error: "Foxdive does not take this message from a web page." });
    return false;
  }
  handle(m, sender).then(reply, (e: Error) => reply({ error: e?.message ?? String(e) }));
  return true;
});

async function toggle(tab?: Tab) {
  const id = tab?.id ?? (await api.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (id === undefined) return;
  try {
    await ensureContent(id);
    await send(id, { op: "toggle" });
  } catch {
    // A page Foxdive cannot enter (browser pages, the add-on store): open Settings instead.
    await api.runtime.openOptionsPage();
  }
}
api.action.onClicked.addListener((tab: Tab) => void toggle(tab));
api.commands?.onCommand.addListener((cmd: string) => { if (cmd === "toggle-bar") void toggle(); });
api.tabs.onRemoved.addListener((id: number) => {
  approvals.closed({ tabId: id });
  if (task && task.tabId === id && task.agent.current !== "done") task.agent.stop("The tab closed");
});
api.storage.onChanged.addListener(async (changes: Record<string, unknown>) => {
  if (!("settings" in changes) || !task) return;
  const s = await loadSettings();
  void send(task.tabId, { op: "options", options: pageOptions(s) }).catch(() => undefined);
});
