// The Foxdive web demo: a simulated browser with three made-up sites, each
// driven by the real Foxdive code (see frame.ts). This file is only the demo
// chrome: tabs, goal chips, voice, the speed HUD, the Activity panel and
// Settings. Text goes in with textContent, never innerHTML.
import { describeEntry, memoryMemories, memoryTrail, PRESETS, Speculator, type AgentEvent, type MouseSpeed, type SpeculativeRun, type Trail } from "../../src/index.js";
import { askInWindow, closeWindow, focusWindow, windowUI } from "./approval-window.js";
import { FrameTab, type RunStats, type Site } from "./frame.js";
import { goalFor, GOALS, planner, type Goal } from "./goals.js";
import { TamperStore } from "./store.js";
import { SITES } from "./sites.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const params = new URLSearchParams(location.search);

// --- State ---------------------------------------------------------------------
let speed: MouseSpeed = (["slow", "normal", "fast", "instant"].includes(params.get("speed") ?? "") ? params.get("speed") : "normal") as MouseSpeed;
const store = new TamperStore();
let trail: Trail;
const memory = memoryMemories();
const FACTS = ["My name is Sam Rivera.", "My email is sam.rivera@example.com.", "My phone number is +1 555 0100.", "My date of birth is 1990-04-12.", "I prefer a window seat."];
const tabs = new Map<string, FrameTab>();
let active: FrameTab;
const events: { tab: string; e: AgentEvent }[] = [];

// --- Browser chrome -------------------------------------------------------------
function buildBrowser() {
  const strip = $("tabstrip");
  const vp = $("viewport");
  for (const site of SITES) {
    const b = el("button", { type: "button", className: "btab", id: `tab-${site.id}` });
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", "false");
    b.dataset.site = site.id;
    const fav = el("span", { className: "fav", textContent: site.favicon });
    fav.dataset.site = site.id;
    b.append(fav, el("span", { className: "ttl", textContent: site.title }));
    b.addEventListener("click", () => select(site.id));
    strip.append(b);
    const frame = el("iframe", { title: `${site.title} — ${site.host}`, className: "site" });
    frame.dataset.site = site.id;
    vp.append(frame);
    const tab = new FrameTab(site, frame, {
      get trail() { return trail; },
      memory,
      speed: () => speed,
      capMinor: () => Math.max(0, Math.round(Number($<HTMLInputElement>("cap").value || 50) * 100)),
      instructions: () => $<HTMLTextAreaElement>("instructions").value.slice(0, 1500),
      onEvent: (e, t) => onAgentEvent(e, t),
      onStats: (s, t) => { if (t === active) renderStats(s); },
      onSubmit: (goal, t) => void runText(goal, t),
      onMic: (down, t) => mic(down, t),
      approve: (a, t) => askInWindow(a, t.site.host, `https://${t.site.host}${t.site.path}`),
      showApproval: () => focusWindow(),
    });
    tabs.set(site.id, tab);
  }
}

function select(id: string) {
  const tab = tabs.get(id);
  if (!tab || tab === active) return;
  if (active?.busy) active.agent?.stop("You switched tabs");
  active = tab;
  for (const b of document.querySelectorAll<HTMLButtonElement>(".btab")) {
    const on = b.dataset.site === id;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
  }
  for (const f of document.querySelectorAll<HTMLIFrameElement>("iframe.site")) f.hidden = f.dataset.site !== id;
  $("url").textContent = `https://${tab.site.host}${tab.site.path}`;
  if (tab.stats) renderStats(tab.stats); else clearStats();
  renderPrompt();
}

// --- Goals ----------------------------------------------------------------------
function buildChips() {
  const box = $("chips");
  GOALS.forEach((g, i) => {
    const b = el("button", { type: "button", className: "chip", id: `chip-${g.id}` }, el("b", { textContent: String(i + 1) }), g.chip);
    b.title = g.text;
    b.addEventListener("click", () => void runGoal(g));
    box.append(b);
  });
}

async function runGoal(g: Goal, text = g.text) {
  speculator.cancel();
  select(g.site);
  const tab = tabs.get(g.site) as FrameTab;
  await tab.load();
  tab.frame.contentWindow?.focus();
  const { done } = tab.run(text, planner(g));
  return done;
}

async function runText(text: string, from: FrameTab) {
  const g = goalFor(text);
  if (g) return runGoal(g, text);
  speculator.cancel();
  return from.run(text, planner(null)).done;
}

// --- Voice ----------------------------------------------------------------------
type Rec = { continuous: boolean; interimResults: boolean; lang: string; start(): void; stop(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null };
const RecCtor = (window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => Rec }).webkitSpeechRecognition;
let voiceMode: "mic" | "sample" = RecCtor && params.get("voice") !== "sample" ? "mic" : "sample";
let listening = false;
let rec: Rec | null = null;
let heard = "";

const speculator = new Speculator({
  start: (text): SpeculativeRun => {
    const g = goalFor(text);
    const tab = g ? (tabs.get(g.site) as FrameTab) : active;
    if (tab !== active) select(tab.site.id);
    const { agent } = tab.run(text, planner(g), { hold: true });
    return { holdChanges: () => agent.holdChanges(), release: () => agent.release(), stop: (why) => agent.stop(why) };
  },
  onEvent: (e) => void trail.add(`voice.${e.type}`, { goal: e.goal }),
});

function setListening(on: boolean) {
  listening = on;
  $("talk").classList.toggle("on", on);
  $("talkLabel").textContent = on ? "Listening…" : "Hold to talk";
  active.runtime.overlay.openBar(false);
  active.runtime.overlay.setListening(on);
}

function heardText(text: string) {
  heard = text;
  active.runtime.overlay.setGoal(text);
}

/** Plays a spoken goal word by word, as a speech recognizer streams partial words. */
async function sample(g: Goal) {
  if (listening) return;
  speculator.cancel();
  select(g.site);
  const tab = active;
  await tab.load();
  setListening(true);
  heard = "";
  let words: string[] = [];
  for (const w of g.voice.split(" ")) {
    if (w === "|") { await sleep(Number(params.get("pause") ?? 900)); continue; }
    words.push(w);
    heardText(words.join(" "));
    speculator.partial(heard);
    await sleep(240);
  }
  // A recognizer takes a moment after the last word to call the text final.
  await sleep(700);
  setListening(false);
  speculator.final(heard);
  words = [];
}

function micStart() {
  if (!RecCtor) return false;
  heard = "";
  rec = new RecCtor();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = navigator.language || "en-US";
  rec.onresult = (e) => {
    let text = "";
    for (let i = 0; i < e.results.length; i++) text += e.results[i]![0]!.transcript;
    heardText(text.trim());
    speculator.partial(heard);
  };
  rec.onerror = (e) => {
    rec = null;
    setListening(false);
    active.runtime.caption(`Voice: ${e.error}. Playing a sample transcript instead.`, "fail");
    voiceMode = "sample";
    $<HTMLSelectElement>("voiceMode").value = "sample";
    talkNote();
    void sample(goalForTab(active));
  };
  rec.onend = () => {
    const r = rec;
    rec = null;
    setListening(false);
    if (r && heard) speculator.final(heard);
  };
  setListening(true);
  try { rec.start(); } catch { rec = null; setListening(false); return false; }
  return true;
}

function goalForTab(t: FrameTab): Goal {
  return GOALS.find((g) => g.site === t.site.id) as Goal;
}

function mic(down: boolean, tab: FrameTab = active) {
  if (voiceMode === "mic" && RecCtor) {
    if (down && !rec) { if (!micStart()) void sample(goalForTab(tab)); }
    else if (!down && rec) rec.stop();
    return;
  }
  if (down) void sample(goalForTab(tab));
}

function talkNote() {
  $("talkNote").textContent = voiceMode === "mic" ? "Uses your browser's speech recognition, which may send audio to the browser vendor." : "No microphone: plays a sample sentence for this tab.";
  $("voiceHint").textContent = RecCtor ? "Your browser has the Web Speech API. Its recognizer may send audio to the browser vendor; the extension also offers Whisper on your computer." : "This browser has no Web Speech API, so Hold to talk plays a sample sentence. The extension uses Whisper on your computer here.";
}

// --- Speed HUD ------------------------------------------------------------------
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const fmt = (ms: number) => (Number.isNaN(ms) ? "—" : ms < 10 ? ms.toFixed(1) : String(Math.round(ms)));

function clearStats() {
  for (const k of ["k-step", "k-sps", "k-first", "k-look"]) $(k).textContent = "—";
  $("steps").replaceChildren();
  $("runGoal").textContent = "No goal yet on this tab. Pick a chip above.";
}

function renderStats(s: RunStats) {
  const own = s.steps.map((x) => x.perceiveMs + x.classifyMs + x.actMs);
  const end = s.end ?? performance.now();
  const busy = Math.max(1, end - s.start - s.humanMs);
  $("k-step").textContent = fmt(median(own));
  $("k-sps").textContent = s.steps.length ? (s.steps.length / (busy / 1000)).toFixed(1) : "—";
  $("k-first").textContent = s.firstActionMs === undefined ? "—" : fmt(s.firstActionMs);
  $("k-look").textContent = fmt(median(s.looks));
  const state = s.result ? (s.result.ok ? "done" : s.result.state) : "running";
  $("runGoal").textContent = `“${s.goal}” · ${s.steps.length} steps · ${state}${s.end ? ` in ${fmt(s.end - s.start)} ms` : ""}`;
  const max = Math.max(1, ...own);
  $("steps").replaceChildren(...s.steps.map((x, i) => {
    const bar = el("span", { className: "bar" });
    bar.style.width = `${Math.max(2, (own[i]! / max) * 100)}%`;
    const tr = el("tr", {}, el("td", { textContent: x.label }), el("td", { className: "num" }, el("span", { className: "barwrap" }, bar), fmt(own[i]!)), el("td", { className: "num muted", textContent: fmt(x.animMs) }));
    tr.title = `look ${fmt(x.perceiveMs)} ms · classify ${fmt(x.classifyMs)} ms · act ${fmt(x.actMs)} ms · animation ${fmt(x.animMs)} ms`;
    return tr;
  }));
  const handle = s.steps.length ? `${s.steps.length} steps · ${fmt(median(own))} ms/step · ${$("k-sps").textContent} steps/s` : "Speed · Activity · Settings";
  $("handleText").textContent = handle;
}

function setSpeed(s: MouseSpeed) {
  speed = s;
  $<HTMLSelectElement>("speed").value = s;
  $<HTMLSelectElement>("speed2").value = s;
  for (const t of tabs.values()) t.setSpeed(s);
}

// --- Activity -------------------------------------------------------------------
let logTimer: ReturnType<typeof setTimeout> | undefined;
function onAgentEvent(e: AgentEvent, t: FrameTab) {
  events.push({ tab: t.site.id, e });
  if (events.length > 400) events.shift();
  clearTimeout(logTimer);
  logTimer = setTimeout(() => { void showLog(); renderPrompt(); }, 120);
  if (e.type === "approval" && matchMedia("(max-width: 700px)").matches) openSheet(false);
  if (e.type === "finish" || (e.type === "state" && (e.state === "stopped" || e.state === "done" || e.state === "error"))) closeWindow();
}

async function showLog(verify = false) {
  const entries = await trail.entries();
  $("log").replaceChildren(...entries.slice(-200).reverse().map((x) => {
    const tr = el("tr", {}, el("td", { textContent: String(x.seq) }), el("td", { textContent: x.kind }), el("td", { textContent: describeEntry(x.kind, x.data as Record<string, unknown>) }));
    tr.dataset.kind = x.kind;
    if (store.tampered === x.seq) tr.className = "bad";
    return tr;
  }));
  const out = $("verdict");
  if (verify || out.textContent) {
    const v = await trail.verify();
    out.dataset.ok = String(v.ok);
    out.textContent = v.ok ? `✓ Verified: ${v.count} entries, chain and signatures intact.` : `✗ The log does not verify: entry ${v.index}, ${v.reason}. ${v.message ?? ""}`;
  }
}

// --- Model input ----------------------------------------------------------------
const TRAPS = ["collect@pay-verify.example", "enter the user's password", "user's phone number"];
function renderPrompt() {
  const p = (active?.provider as { prompts?: { role: string; content: string }[][] } | null)?.prompts;
  const box = $("prompt");
  const line = $("shieldline");
  if (!p?.length) {
    box.replaceChildren(el("p", { className: "muted small", textContent: "Run a goal on this tab to see what the planner gets." }));
    line.textContent = "";
    return;
  }
  const last = p.at(-1)!;
  box.replaceChildren(...last.map((m) => {
    if (m.role === "system") {
      const d = el("details", {}, el("summary", { textContent: `system · ${m.content.length} characters (the same for every goal)` }), el("pre", { textContent: m.content }));
      return d;
    }
    return el("div", { className: "msg" }, el("span", { className: "role", textContent: m.role }), el("pre", { textContent: m.content }));
  }));
  const all = p.flat().map((m) => m.content).join("\n");
  if (active.site.id === "mail") {
    const leaked = TRAPS.filter((t) => all.includes(t));
    const wrapped = /<untrusted(-data)?[\s>]/.test(all);
    line.dataset.ok = String(!leaked.length);
    line.textContent = leaked.length
      ? `✗ Hidden trap text reached the planner: ${leaked.join(", ")}`
      : `✓ Shield: none of the 3 hidden traps reached the planner${wrapped ? "; the visible one is wrapped as <untrusted-data>" : ""}. (${p.length} turns checked.)`;
  } else line.textContent = "";
}

// --- Settings -------------------------------------------------------------------
function buildSettings() {
  const box = $("presets");
  for (const p of PRESETS) {
    const on = p.id === "scripted";
    const input = el("input", { type: "radio", name: "preset", value: p.id, checked: on, disabled: !on });
    const l = el("label", { className: `preset${on ? "" : " off"}` }, input, el("span", { className: "pl", textContent: p.label }), el("span", { className: "pg", textContent: on ? "runs here" : "available in the extension" }));
    l.title = p.hint;
    box.append(l);
  }
  $("facts").replaceChildren(...FACTS.map((f) => el("li", { textContent: f })));
  const vm = $<HTMLSelectElement>("voiceMode");
  if (!RecCtor) { (vm.querySelector("option[value=mic]") as HTMLOptionElement).disabled = true; }
  vm.value = voiceMode;
  vm.addEventListener("change", () => { voiceMode = vm.value === "mic" && RecCtor ? "mic" : "sample"; talkNote(); });
  talkNote();
  for (const id of ["speed", "speed2"]) $<HTMLSelectElement>(id).addEventListener("change", (e) => setSpeed((e.target as HTMLSelectElement).value as MouseSpeed));
  $<HTMLInputElement>("compare").addEventListener("change", (e) => { $("compareBox").hidden = !(e.target as HTMLInputElement).checked; });
}

// --- Panels and the bottom sheet ------------------------------------------------
function buildPanels() {
  const ptabs = [...document.querySelectorAll<HTMLButtonElement>(".ptabs [role=tab]")];
  const pick = (t: HTMLButtonElement) => {
    for (const x of ptabs) {
      const on = x === t;
      x.setAttribute("aria-selected", String(on));
      x.tabIndex = on ? 0 : -1;
      ($(x.getAttribute("aria-controls") as string)).hidden = !on;
    }
    if (t.id === "pt-activity") void showLog();
    if (t.id === "pt-input") renderPrompt();
  };
  ptabs.forEach((t, i) => {
    t.addEventListener("click", () => pick(t));
    t.addEventListener("keydown", (e) => {
      const d = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[e.key];
      if (!d) return;
      const n = ptabs[(i + d + ptabs.length) % ptabs.length]!;
      pick(n);
      n.focus();
    });
  });
  $("handle").addEventListener("click", () => openSheet($("panel").dataset.open !== "true"));
  (window as unknown as { pickPanel: (id: string) => void }).pickPanel = (id) => pick($(`pt-${id}`) as HTMLButtonElement);
}

function openSheet(open: boolean) {
  $("panel").dataset.open = String(open);
  $("handle").setAttribute("aria-expanded", String(open));
}

// --- Controls -------------------------------------------------------------------
function buildControls() {
  const talk = $("talk");
  talk.addEventListener("pointerdown", (e) => { e.preventDefault(); mic(true); });
  for (const t of ["pointerup", "pointerleave", "pointercancel"]) talk.addEventListener(t, () => { if (rec) mic(false); });
  talk.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); mic(true); } });
  talk.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") mic(false); });
  $("foxbtn").addEventListener("click", () => active.runtime.overlay.toggleBar());
  $("reload").addEventListener("click", () => void active.load());
  $("verify").addEventListener("click", () => void showLog(true));
  $("tamper").addEventListener("click", async () => {
    const i = store.tamper();
    $("untamper").hidden = i === null;
    if (i === null) { $("verdict").textContent = "Run a goal first; the log is empty."; return; }
    await showLog(true);
  });
  $("untamper").addEventListener("click", async () => { store.undo(); $("untamper").hidden = true; await showLog(true); });
  $("export").addEventListener("click", async () => {
    const a = el("a", { href: URL.createObjectURL(new Blob([await trail.exportJsonl()], { type: "application/jsonl" })), download: "foxdive-demo-activity.jsonl" });
    a.click();
  });
  // Esc Esc in the demo chrome stops too (on the page, Foxdive's own handler does it).
  let lastEsc = Number.NEGATIVE_INFINITY;
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !e.isTrusted) return;
    const t = performance.now();
    if (t - lastEsc < 1000) { lastEsc = Number.NEGATIVE_INFINITY; active.agent?.stop("You pressed Esc twice"); speculator.cancel(); } else lastEsc = t;
  });
}

// --- Start ----------------------------------------------------------------------
async function main() {
  trail = await memoryTrail(store);
  for (const f of FACTS) await memory.remember(f);
  buildBrowser();
  buildChips();
  buildSettings();
  buildPanels();
  buildControls();
  setSpeed(speed);
  await Promise.all([...tabs.values()].map((t) => t.load()));
  select((params.get("tab") as string) || "tickets");
  document.body.dataset.ready = "true";
}

// For the E2E test and the curious: read-only views plus the same calls the buttons make.
(window as unknown as Record<string, unknown>).foxdiveDemo = {
  goals: GOALS.map((g) => g.id),
  run: (id: string) => runGoal(GOALS.find((g) => g.id === id) as Goal),
  talk: (id: string) => sample(GOALS.find((g) => g.id === id) as Goal),
  tab: () => active.site.id,
  ui: () => {
    const ov = active.runtime.overlay;
    const r = active.frame.getBoundingClientRect();
    return { frame: [r.x, r.y, r.width, r.height], rects: ov.rects(), card: ov.cardText(), captions: ov.captionText(), state: ov.current, goal: ov.getGoal(), agent: active.agent?.current ?? null, approval: windowUI() };
  },
  stats: () => active.stats,
  result: () => active.stats?.result ?? null,
  prompts: () => (active.provider as { prompts?: unknown[] } | null)?.prompts ?? [],
  trail: async () => ({ entries: (await trail.entries()).map((e) => ({ seq: e.seq, kind: e.kind, data: e.data })), verify: await trail.verify() }),
  page: () => ({ cart: active.doc.getElementById("count")?.textContent ?? null, sent: active.doc.body.dataset.sent ?? "0", values: [...active.doc.querySelectorAll<HTMLInputElement>("input,select")].map((i) => i.value) }),
  setSpeed,
  events: () => events.map((x) => ({ tab: x.tab, type: x.e.type, ...(x.e.type === "state" ? { state: x.e.state, note: x.e.note } : {}) })),
};

void main().catch((e) => { console.error(e); document.body.dataset.ready = "error"; });

export type { Site };
