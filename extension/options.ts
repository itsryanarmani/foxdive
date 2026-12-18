// The options page: model presets and keys, behavior, memory, and the
// Activity panel that shows and verifies the foxtrail log.
import { createProvider, PRESETS, type PresetId } from "../src/providers.js";
import { describeEntry } from "../src/trail.js";
import { requestWebsiteContent, sendsOffDevice } from "./consent.js";
import { api } from "./api.js";
import { DEFAULTS, loadSettings, saveSettings, type Settings } from "./settings.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
let s: Settings = DEFAULTS;

function tabTo(name: string, fromClick = false) {
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === name));
  for (const p of document.querySelectorAll<HTMLElement>(".panel")) p.hidden = p.id !== name;
  if (name === "memory") void showFacts();
  if (name === "activity") void showLog();
  if (fromClick) history.replaceState(null, "", `#${name}`);
}

function renderPresets() {
  const box = $("presets");
  box.replaceChildren();
  for (const group of ["Fastest", "Smart", "Local", "In-browser", "Scripted"] as const) {
    const g = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = group;
    g.append(legend);
    for (const p of PRESETS.filter((x) => x.group === group)) {
      const l = document.createElement("label");
      l.className = "preset";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "preset";
      input.value = p.id;
      const span = document.createElement("span");
      span.textContent = p.label;
      l.append(input, span);
      input.checked = s.preset === p.id;
      input.addEventListener("change", () => {
        const prev = s.preset;
        // Firefox: a cloud preset sends page text to the provider, so ask for the
        // websiteContent data-collection permission. The request must start in this handler.
        const allowed = sendsOffDevice(p.id, s.baseURLs[p.id]) ? requestWebsiteContent() : Promise.resolve(true);
        void allowed.then(async (ok) => {
          if (!ok) {
            const back = box.querySelector<HTMLInputElement>(`input[value="${prev}"]`);
            if (back) back.checked = true;
            $("testOut").textContent = "Firefox did not allow sending page content to a cloud provider, so Foxdive keeps your local preset.";
            return;
          }
          s = await saveSettings({ preset: p.id });
          fillPreset();
        });
      });
      g.append(l);
    }
    box.append(g);
  }
}

function fillPreset() {
  const p = PRESETS.find((x) => x.id === s.preset)!;
  $<HTMLInputElement>("key").value = s.keys[p.id] ?? "";
  $<HTMLInputElement>("key").disabled = !p.needsKey;
  $<HTMLInputElement>("modelName").value = s.models[p.id] ?? p.model;
  $<HTMLInputElement>("baseURL").value = s.baseURLs[p.id] ?? p.baseURL;
  $<HTMLInputElement>("baseURL").disabled = p.kind === "browser" || p.kind === "scripted";
  $("scriptRow").hidden = p.id !== "scripted";
  $<HTMLTextAreaElement>("script").value = s.script;
  $("hint").textContent = p.hint;
}

function bind() {
  const id = () => s.preset as PresetId;
  $("key").addEventListener("change", async (e) => { s = await saveSettings({ keys: { ...s.keys, [id()]: (e.target as HTMLInputElement).value.trim() } }); });
  $("modelName").addEventListener("change", async (e) => { s = await saveSettings({ models: { ...s.models, [id()]: (e.target as HTMLInputElement).value.trim() } }); });
  $("baseURL").addEventListener("change", (e) => {
    const url = (e.target as HTMLInputElement).value.trim();
    // A base URL off this computer sends page text there: ask Firefox first (before any await), as for a cloud preset.
    const allowed = sendsOffDevice(id(), url) ? requestWebsiteContent() : Promise.resolve(true);
    void allowed.then(async (ok) => {
      if (!ok) {
        (e.target as HTMLInputElement).value = s.baseURLs[id()] ?? PRESETS.find((x) => x.id === id())!.baseURL;
        $("testOut").textContent = "Firefox did not allow sending page content off this computer, so Foxdive keeps the local address.";
        return;
      }
      s = await saveSettings({ baseURLs: { ...s.baseURLs, [id()]: url } });
    });
  });
  $("script").addEventListener("change", async (e) => {
    const v = (e.target as HTMLTextAreaElement).value;
    try { JSON.parse(v); s = await saveSettings({ script: v }); $("testOut").textContent = "Script saved."; } catch { $("testOut").textContent = "The script is not valid JSON."; }
  });
  $("speed").addEventListener("change", async (e) => { s = await saveSettings({ speed: (e.target as HTMLSelectElement).value as Settings["speed"] }); });
  $("cap").addEventListener("change", async (e) => { s = await saveSettings({ capMinor: Math.max(0, Math.round(Number((e.target as HTMLInputElement).value) * 100)) }); });
  $("speak").addEventListener("change", async (e) => { s = await saveSettings({ speak: (e.target as HTMLInputElement).checked }); });
  $("speculate").addEventListener("change", async (e) => { s = await saveSettings({ speculate: (e.target as HTMLInputElement).checked }); });
  $("instructions").addEventListener("change", async (e) => { s = await saveSettings({ instructions: (e.target as HTMLTextAreaElement).value.slice(0, 1500) }); });
  $("profile").addEventListener("change", async (e) => { s = await saveSettings({ profile: (e.target as HTMLTextAreaElement).value.slice(0, 1500) }); });
  $("mic").addEventListener("click", () => void (api.windows ? api.windows.create({ url: api.runtime.getURL("voice.html"), type: "popup", width: 420, height: 300 }) : api.tabs.create({ url: api.runtime.getURL("voice.html") })));
  $("test").addEventListener("click", testModel);
  $("addFact").addEventListener("submit", async (e) => {
    e.preventDefault();
    const t = $<HTMLInputElement>("fact").value.trim();
    if (!t) return;
    await api.runtime.sendMessage({ op: "memory-add", text: t });
    $<HTMLInputElement>("fact").value = "";
    void showFacts();
  });
  $("reset").addEventListener("click", async () => {
    if (!confirm("Delete all saved facts, your details and the custom instructions?")) return;
    await api.runtime.sendMessage({ op: "memory-reset" });
    s = await saveSettings({ instructions: "", profile: "" });
    $<HTMLTextAreaElement>("instructions").value = "";
    $<HTMLTextAreaElement>("profile").value = "";
    void showFacts();
  });
  $("verify").addEventListener("click", () => void showLog(true));
  $("export").addEventListener("click", async () => {
    const text = (await api.runtime.sendMessage({ op: "trail-export" })) as string;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/jsonl" }));
    a.download = `foxdive-activity-${new Date().toISOString().slice(0, 10)}.jsonl`;
    a.click();
  });
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-tab]")) b.addEventListener("click", () => tabTo(b.dataset.tab as string, true));
}

async function testModel() {
  const out = $("testOut");
  const p = PRESETS.find((x) => x.id === s.preset)!;
  if (p.kind === "scripted" || p.kind === "browser") { out.textContent = p.kind === "scripted" ? "The scripted planner needs no test." : "The in-browser model loads on the first goal."; return; }
  out.textContent = "Asking…";
  const t0 = performance.now();
  try {
    const prov = createProvider({ preset: p.id, apiKey: s.keys[p.id], model: s.models[p.id], baseURL: s.baseURLs[p.id] });
    let first = 0;
    let text = "";
    for await (const c of prov.stream([{ role: "user", content: 'Reply with exactly: {"tool":"finish","summary":"ok"}' }], AbortSignal.timeout(20_000))) {
      if (!first) first = performance.now() - t0;
      text += c;
    }
    out.textContent = `OK. First token in ${Math.round(first)} ms, done in ${Math.round(performance.now() - t0)} ms: ${text.slice(0, 80)}`;
  } catch (e) {
    out.textContent = (e as Error).message;
  }
}

async function showFacts() {
  const list = (await api.runtime.sendMessage({ op: "memory-list" })) as { id: string; text: string }[];
  const ul = $("facts");
  ul.replaceChildren(...list.map((f) => {
    const li = document.createElement("li");
    li.textContent = f.text;
    const del = document.createElement("button");
    del.className = "btn small";
    del.textContent = "Delete";
    del.addEventListener("click", async () => { await api.runtime.sendMessage({ op: "memory-forget", id: f.id }); void showFacts(); });
    li.append(del);
    return li;
  }));
  if (!list.length) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = "No saved facts.";
    ul.append(li);
  }
}

async function showLog(verify = false) {
  const r = (await api.runtime.sendMessage({ op: "trail" })) as { entries: { seq: number; ts: number; kind: string; data: Record<string, unknown> }[]; verify: { ok: boolean; count?: number; index?: number; reason?: string; message?: string } };
  const body = $("log");
  body.replaceChildren(...r.entries.slice(-300).reverse().map((e) => {
    const tr = document.createElement("tr");
    tr.dataset.kind = e.kind;
    for (const v of [String(e.seq), new Date(e.ts).toLocaleTimeString(), e.kind, describeEntry(e.kind, e.data)]) {
      const td = document.createElement("td");
      td.textContent = v;
      tr.append(td);
    }
    return tr;
  }));
  const out = $("verifyOut");
  if (verify || out.textContent) {
    out.dataset.ok = String(r.verify.ok);
    out.textContent = r.verify.ok ? `✓ Verified: ${r.verify.count} entries, chain and signatures intact.` : `✗ The log does not verify: entry ${r.verify.index}, ${r.verify.reason}. ${r.verify.message ?? ""}`;
  }
}

(async () => {
  s = await loadSettings();
  renderPresets();
  fillPreset();
  $<HTMLSelectElement>("speed").value = s.speed;
  $<HTMLInputElement>("cap").value = String(s.capMinor / 100);
  $<HTMLInputElement>("speak").checked = s.speak;
  $<HTMLInputElement>("speculate").checked = s.speculate;
  $<HTMLTextAreaElement>("instructions").value = s.instructions;
  $<HTMLTextAreaElement>("profile").value = s.profile;
  bind();
  tabTo(location.hash.slice(1) || "model");
})();
