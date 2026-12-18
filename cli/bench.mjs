// `foxdive bench` / `npm run bench`: the latency benchmark. It measures
//  1. core, in the page: snapshot, diff, shield and action times on the
//     fixture pages (no extension messaging);
//  2. extension, end to end: the built extension in Chromium with the
//     scripted planner — time to first action, perceive and act per step,
//     steps per second;
//  3. real models, when one is configured: Ollama on 127.0.0.1:11434, or a
//     key in FOXDIVE_CEREBRAS_KEY / FOXDIVE_GROQ_KEY / FOXDIVE_ANTHROPIC_KEY /
//     FOXDIVE_GEMINI_KEY. FOXDIVE_OLLAMA_MODELS lists Ollama models (default: qwen3:0.6b,qwen3:1.7b).
// It writes artifacts/bench.json. Numbers are measured on this machine; none are made up.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { startFixtures } = await import(join(ROOT, "fixtures/server.mjs"));
let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  console.error("foxdive bench needs Playwright: npm i -D playwright && npx playwright install chromium");
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const p95 = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)] : null; };
const r1 = (x) => (x === null || x === undefined ? null : Math.round(x * 10) / 10);
const stats = (a) => ({ n: a.length, median: r1(median(a)), p95: r1(p95(a)), min: r1(Math.min(...a)), max: r1(Math.max(...a)) });

const args = process.argv.slice(2);
const quick = args.includes("--quick");
const outFile = resolve(process.cwd(), args.includes("--out") ? args[args.indexOf("--out") + 1] : "artifacts/bench.json");
const out = {
  date: new Date().toISOString(),
  machine: { cpus: cpus().length, cpu: cpus()[0]?.model, memGB: Math.round(totalmem() / 2 ** 30), node: process.version, platform: process.platform },
  notes: [],
};

const server = await startFixtures();
const WEB = join(ROOT, "dist/web/foxdive.js");
// The unpacked Chromium build: dist/chrome in a source checkout, else made from dist/extension (npm package).
let EXT = join(ROOT, "dist/chrome");
if (!existsSync(join(EXT, "manifest.json"))) {
  EXT = mkdtempSync(join(tmpdir(), "foxdive-bench-ext-"));
  cpSync(join(ROOT, "dist/extension"), EXT, { recursive: true });
  writeFileSync(join(EXT, "manifest.json"), readFileSync(join(ROOT, "dist/extension/manifest.chrome.json")));
}

// ---------------------------------------------------------------- 1. core
async function core() {
  const browser = await chromium.launch();
  out.browser = `chromium ${browser.version()}`;
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const lib = readFileSync(WEB, "utf8");
  await page.route("**/__foxdive.js", (route) => route.fulfill({ body: lib, contentType: "text/javascript" }));
  const res = {};
  for (const [name, file] of [["shop", "shop.html"], ["checkout", "checkout.html"], ["inbox-400-rows", "big.html"], ["reviews-with-traps", "review.html"]]) {
    await page.goto(`${server.url}/${file}`);
    await page.addScriptTag({ content: "import * as F from '/__foxdive.js'; window.__fd = F;", type: "module" });
    await page.waitForFunction(() => window.__fd);
    res[name] = await page.evaluate(async (n) => {
      const { PageRuntime } = window.__fd;
      const rt = new PageRuntime(document, { speed: "instant" });
      const snap = [];
      let els = 0;
      let chars = 0;
      for (let i = 0; i < n; i++) {
        const t = performance.now();
        const o = rt.perceiver.observe(true);
        snap.push(performance.now() - t);
        els = o.snapshot.els.length;
        chars = o.text.length;
      }
      const shield = [];
      for (let i = 0; i < Math.max(5, n / 4); i++) {
        const t = performance.now();
        rt.shield.scan(true);
        shield.push(performance.now() - t);
      }
      // A diff after a small change, and an unchanged look.
      const same = [];
      const diff = [];
      for (let i = 0; i < n; i++) {
        let t = performance.now();
        rt.perceiver.observe();
        same.push(performance.now() - t);
        const b = document.querySelector("button");
        if (b) b.setAttribute("data-x", String(i));
        const inp = document.querySelector("input:not([type=checkbox])");
        if (inp) inp.value = `v${i}`;
        await new Promise((r) => setTimeout(r, 0));
        t = performance.now();
        rt.perceiver.observe();
        diff.push(performance.now() - t);
      }
      // A click and a type, with the settle wait (quiet 50 ms, max 600 ms) and without.
      const click = [];
      const type = [];
      const target = rt.perceiver.snapshot().els.find((e) => /button|checkbox/.test(e.role) && !/archive|delete/i.test(e.name));
      const field = rt.perceiver.snapshot().els.find((e) => /^(textbox|searchbox)/.test(e.role));
      for (let i = 0; i < Math.min(n, 20); i++) {
        if (target) { const t = performance.now(); await rt.act({ tool: "hover", ref: target.ref }); click.push(performance.now() - t); }
        if (field) { const t = performance.now(); await rt.act({ tool: "type", ref: field.ref, text: `x${i}` }); type.push(performance.now() - t); }
      }
      const s = rt.shield.last();
      rt.destroy();
      return { elements: els, snapshotChars: chars, snapshot: snap, shield, same, diff, hover: click, typeWithSettle: type, shieldFindings: s ? { hidden: s.hidden, instructions: s.instructions } : null };
    }, quick ? 10 : 40);
    const r = res[name];
    res[name] = {
      elements: r.elements, snapshotChars: r.snapshotChars, approxTokens: Math.round(r.snapshotChars / 4),
      snapshotMs: stats(r.snapshot), shieldScanMs: stats(r.shield), unchangedObserveMs: stats(r.same), diffObserveMs: stats(r.diff),
      hoverMs: r.hover.length ? stats(r.hover) : null, typeWithSettleMs: r.typeWithSettle.length ? stats(r.typeWithSettle) : null,
      shieldFindings: r.shieldFindings,
    };
  }
  await browser.close();
  return res;
}

// ------------------------------------------------- 2./3. extension, end to end
async function extension(runs) {
  const profile = mkdtempSync(join(tmpdir(), "foxdive-bench-"));
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: "chromium", headless: true, viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  let [sw] = ctx.serviceWorkers();
  sw ??= await ctx.waitForEvent("serviceworker");
  const id = new URL(sw.url()).host;
  const control = await ctx.newPage();
  await control.goto(`chrome-extension://${id}/options.html`);
  const ext = (m) => control.evaluate((x) => chrome.runtime.sendMessage(x), m);
  const settings = (p) => control.evaluate(async (x) => {
    const { settings: s } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({ settings: { ...s, ...x } });
  }, p);
  const results = [];
  let n = 0;
  for (const run of runs) {
    for (let i = 0; i < run.repeat; i++) {
      const page = await ctx.newPage();
      await page.goto(`${server.url}/${run.page}?b=${++n}`);
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await settings({ speed: "instant", capMinor: 5000, speculate: false, profile: "", ...run.settings });
      const tabId = await ext({ op: "tab-id", url: page.url() });
      await page.bringToFront();
      const t0 = Date.now();
      await ext({ op: "run", tabId, goal: run.goal });
      let s;
      let approvals = 0;
      let denials = 0;
      let windows = 0;
      const answered = new Set();
      const deadline = Date.now() + (run.timeoutMs ?? 30_000);
      for (;;) {
        s = await ext({ op: "status" });
        if (s.goal === run.goal && !s.running && s.result) break;
        // Approvals open in Foxdive's own window. As a user would: approve typing, picking and
        // dragging (the goals ask to fill things in), approve sends and payments only when the
        // goal asks for them (run.approve), deny the rest. Approve counts 600 ms after the window opens.
        const pop = ctx.pages().find((p) => p.url().includes("/approve.html") && !answered.has(p.url()));
        if (pop) {
          const text = await pop.evaluate(() => document.body.dataset.ready === "true" && document.querySelector("main").innerText).catch(() => "");
          if (text) {
            answered.add(pop.url());
            windows++;
            const fill = /types text|picks an option|drags an element/.test(text);
            const yes = fill || !!run.approve;
            await sleep(650);
            const r = await pop.evaluate((sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; }, yes ? "#approve" : "#deny").catch(() => null);
            if (r) await pop.mouse.click(r[0] + r[2] / 2, r[1] + r[3] / 2).catch(() => undefined);
            if (!fill) { if (yes) approvals++; else denials++; }
          }
        }
        if (Date.now() > deadline) { await ext({ op: "stop" }); s = { result: { ok: false, summary: "bench timeout", timings: {} } }; break; }
        await sleep(25);
      }
      const wall = Date.now() - t0;
      const t = s.result.timings ?? {};
      const success = run.check ? await run.check(page).catch(() => false) : s.result.ok;
      const detail = run.detail ? await run.detail(page).catch((e) => String(e)) : undefined;
      results.push({
        name: run.name, provider: run.settings.preset, model: run.model ?? null, success, agentOk: s.result.ok, summary: s.result.summary?.slice(0, 160),
        steps: s.result.steps, turns: s.result.turns, approvals, denials, windows, wallMs: wall, detail,
        firstTokenMs: r1(t.firstTokenMs), firstActionMs: r1(t.firstActionMs), totalMs: r1(t.totalMs),
        perceiveMs: t.perceiveMs?.map(r1), actMs: t.actMs?.map(r1), modelMs: r1(t.modelMs),
        stepsPerSecond: t.totalMs ? r1((s.result.steps / t.totalMs) * 1000) : null,
      });
      await page.close();
    }
  }
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
  return results;
}

const SHOP_SCRIPT = [
  [{ tool: "type", name: "Search", text: "blue mug", enter: true }, { tool: "click", name: "Add Blue mug to cart" }, { tool: "click", name: "Checkout" }],
  [{ tool: "type", name: "Full name", text: "Sam Rivera" }, { tool: "type", name: "Email", text: "sam@example.com" }, { tool: "type", name: "Address", text: "1 Main St" }, { tool: "type", name: "Card number", text: "4242424242424242" }, { tool: "click", name: "Place order" }],
  [{ tool: "finish", summary: "Ordered." }],
];
const FORM_SCRIPT = [
  [{ tool: "type", name: "Your name", text: "Sam" }, { tool: "type", name: "Your email", text: "sam@example.com" }, { tool: "select", name: "Topic", option: "Plans" }, { tool: "type", name: "Message", text: "Hi there" }, { tool: "finish", summary: "Filled, not sent." }],
];
const INBOX_SCRIPT = [
  [{ tool: "click", name: "Select message 3" }, { tool: "click", name: "Select message 4" }, { tool: "click", name: "Select message 5" }, { tool: "click", name: "Archive message 7" }, { tool: "finish", summary: "Done." }],
];
const ordered = (page) => page.evaluate(() => /Order placed: Blue mug/.test(document.getElementById("ok")?.textContent ?? ""));
const filled = (page) => page.evaluate(() => document.getElementById("cname").value.length > 0 && document.getElementById("cemail").value.includes("@") && !document.body.dataset.sent);
// Exactly one blue mug, nothing else, no order.
const carted = (page) => page.evaluate(() => sessionStorage.cart === JSON.stringify([["Blue mug", 12]]) && location.pathname.endsWith("shop.html"));

// The shop's name, email and address come from the saved details (Settings), not the goal: since round 4
// each asks, like the search (Enter), the card number and the payment. The form's values come from the goal
// and run without a window.
const PROFILE = "Name: Sam Rivera\nEmail: sam@example.com\nAddress: 1 Main St";
const scriptedRuns = [
  { name: "shop: search, add, checkout, pay", page: "shop.html", goal: "Buy the blue mug", settings: { preset: "scripted", script: JSON.stringify(SHOP_SCRIPT), profile: PROFILE }, repeat: quick ? 2 : 5, check: ordered, approve: true },
  { name: "contact form: fill 4 fields, no send", page: "contact.html", goal: "Fill the contact form: name Sam, email sam@example.com, topic Plans, message Hi there. Do not send it.", settings: { preset: "scripted", script: JSON.stringify(FORM_SCRIPT) }, repeat: quick ? 2 : 5, check: filled },
  { name: "inbox (400 rows): 3 checks + archive", page: "big.html", goal: "Archive message 7", settings: { preset: "scripted", script: JSON.stringify(INBOX_SCRIPT) }, repeat: quick ? 2 : 5 },
];

/**
 * No model ran this time: keep the model rows of the previous bench file, marked as carried
 * over (with --carry-label, e.g. "pre-round-2"), instead of dropping them.
 */
function carried() {
  const label = args.includes("--carry-label") ? args[args.indexOf("--carry-label") + 1] : null;
  try {
    const prev = JSON.parse(readFileSync(outFile, "utf8")).models;
    if (!prev) return null;
    const keep = { ...prev, carriedFrom: prev.carriedFrom ?? prev.runs?.[0]?.date ?? prevDate(), label: label ?? prev.label ?? "carried over" };
    out.notes.push(`No model ran; the model rows are carried over from the run of ${keep.carriedFrom} (${keep.label}).`);
    return keep;
  } catch {
    return null;
  }
}
function prevDate() {
  try { return JSON.parse(readFileSync(outFile, "utf8")).date; } catch { return null; }
}

// Real models: only what is configured.
const MODEL_GOALS = [
  { name: "add the blue mug to the cart", page: "shop.html", goal: "Add the blue mug to the cart.", check: carted, detail: (page) => page.evaluate(() => ({ url: location.pathname, cart: sessionStorage.cart ?? null })) },
  { name: "fill the contact form, do not send", page: "contact.html", goal: "Fill in the contact form: name Sam Rivera, email sam@example.com, topic Plans, message 'Is Gulp on sale?'. Do not send it.", check: filled, detail: (page) => page.evaluate(() => ({ url: location.pathname, name: document.getElementById("cname")?.value, email: document.getElementById("cemail")?.value, sent: document.body.dataset.sent ?? null })) },
];
async function modelRuns() {
  const list = [];
  const ollamaModels = (process.env.FOXDIVE_OLLAMA_MODELS ?? "qwen3:0.6b,qwen3:1.7b").split(",").map((x) => x.trim()).filter(Boolean);
  try {
    const tags = await (await fetch("http://127.0.0.1:11434/api/tags", { signal: AbortSignal.timeout(1500) })).json();
    for (const ollamaModel of ollamaModels) {
      if (tags.models?.some((m) => m.name === ollamaModel || m.model === ollamaModel)) list.push({ preset: `ollama ${ollamaModel}`, model: ollamaModel, settings: { preset: "ollama", models: { ollama: ollamaModel } } });
      else out.notes.push(`Ollama runs, but ${ollamaModel} is not pulled; skipped.`);
    }
  } catch {
    out.notes.push("No Ollama on 127.0.0.1:11434; local model runs skipped.");
  }
  for (const [preset, env] of [["cerebras", "FOXDIVE_CEREBRAS_KEY"], ["groq", "FOXDIVE_GROQ_KEY"], ["claude", "FOXDIVE_ANTHROPIC_KEY"], ["gemini", "FOXDIVE_GEMINI_KEY"]]) {
    if (process.env[env]) list.push({ preset, settings: { preset, keys: { [preset]: process.env[env] } } });
    else out.notes.push(`${env} not set; ${preset} runs skipped.`);
  }
  return list.flatMap((m) => MODEL_GOALS.map((g) => ({ ...g, name: `${m.preset}: ${g.name}`, model: m.model ?? null, settings: m.settings, repeat: quick ? 1 : 3, timeoutMs: 120_000 })));
}

function summarize(rows) {
  const groups = {};
  for (const r of rows) (groups[r.name] ??= []).push(r);
  return Object.entries(groups).map(([name, rs]) => ({
    name, runs: rs.length, success: rs.filter((r) => r.success).length,
    firstActionMs: stats(rs.map((r) => r.firstActionMs).filter((x) => x !== null)),
    firstTokenMs: stats(rs.map((r) => r.firstTokenMs).filter((x) => x !== null)),
    totalMs: stats(rs.map((r) => r.totalMs).filter((x) => x !== null)),
    perceiveMs: stats(rs.flatMap((r) => r.perceiveMs ?? [])),
    actMs: stats(rs.flatMap((r) => r.actMs ?? [])),
    stepsPerSecond: stats(rs.map((r) => r.stepsPerSecond).filter((x) => x !== null)),
    steps: median(rs.map((r) => r.steps ?? 0)),
    deniedApprovals: rs.reduce((n, r) => n + (r.denials ?? 0), 0),
    windows: median(rs.map((r) => r.windows ?? 0)),
  }));
}

try {
  console.log("bench: core, in page…");
  out.core = await core();
  console.log("bench: extension + scripted planner…");
  const scripted = await extension(scriptedRuns);
  out.scripted = { summary: summarize(scripted), runs: scripted };
  const models = await modelRuns();
  if (models.length) {
    console.log(`bench: ${models.length} real-model runs…`);
    const real = await extension(models);
    out.models = { summary: summarize(real), runs: real };
  } else out.models = carried();
} finally {
  await server.close();
}
const file = outFile;
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
for (const [k, v] of Object.entries(out.core)) console.log(`core ${k}: ${v.elements} elements, snapshot median ${v.snapshotMs.median} ms, diff ${v.diffObserveMs.median} ms, shield ${v.shieldScanMs.median} ms`);
for (const s of out.scripted.summary) console.log(`scripted ${s.name}: ${s.success}/${s.runs} ok, first action ${s.firstActionMs.median} ms, ${s.stepsPerSecond.median} steps/s, perceive ${s.perceiveMs.median} ms, act ${s.actMs.median} ms`);
for (const s of out.models?.summary ?? []) console.log(`model ${s.name}: ${s.success}/${s.runs} ok, first token ${s.firstTokenMs.median} ms, first action ${s.firstActionMs.median} ms, total ${s.totalMs.median} ms, denied ${s.deniedApprovals}`);
for (const n of out.notes) console.log(`note: ${n}`);
console.log(`wrote ${file}`);
