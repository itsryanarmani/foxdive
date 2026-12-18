// E2E for the web demo, from file:// in Playwright Chromium. Every goal,
// approve and deny in the approval window drawn outside the site's iframe
// (real mouse clicks: it ignores synthetic ones),
// takeover with the real mouse, Esc Esc, the injection shield, log tamper,
// 1440 px and 390 px, the FOTW wrapper, and no console errors.
// Writes web/e2e.json and web/shots/*.png (1600×1000 @2x; mobile at 390×844 @2x).
//   node web/build.mjs && node web/e2e.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const web = dirname(fileURLToPath(import.meta.url));
const APP = pathToFileURL(join(web, "app/index.html")).href;
const SITE = pathToFileURL(join(web, "index.html")).href;
const SHOTS = join(web, "shots");
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();
const version = browser.version();
const consoleErrors = [];
const results = [];

async function open(viewport, query = "voice=sample&speed=fast", scale = 2) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(`${m.type()}: ${m.text()}`);
    if (m.type() === "warning") console.log(`  (console warning: ${m.text()})`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
  await page.goto(`${APP}?${query}`);
  await page.waitForFunction(() => document.body.dataset.ready === "true", null, { timeout: 15000 });
  return { ctx, page };
}

async function until(fn, ms = 20000, every = 40) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < ms) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await sleep(every);
  }
  throw new Error(`timed out after ${ms} ms${last instanceof Error ? `: ${last.message}` : ""}`);
}

const ui = (page) => page.evaluate(() => window.foxdiveDemo.ui());
const demo = (page, expr, arg) => Promise.race([
  page.evaluate(([e, a]) => new Function("d", "a", `return (${e})`)(window.foxdiveDemo, a), [expr, arg]),
  sleep(10000).then(() => { throw new Error(`page call timed out: ${expr}`); }),
]);
const result = (page) => until(() => demo(page, "d.result()"), 30000);

/**
 * Clicks a goal chip and waits until its run has started, so result() cannot
 * return the previous run's result (a fast run left it in place).
 */
async function clickChip(page, sel) {
  const t = await page.evaluate(() => performance.now());
  await page.click(sel);
  await until(() => demo(page, "(d.stats()?.start ?? -1) > a", t));
}
const kinds = async (page) => (await demo(page, "d.trail()")).entries.map((e) => e.kind);

/** A real click on an overlay control, at its real place in the page. */
async function clickOverlay(page, key) {
  const u = await ui(page);
  const r = u.rects[key];
  if (!r) throw new Error(`no overlay control ${key}: ${JSON.stringify(Object.keys(u.rects))}`);
  const x = u.frame[0] + r[0] + r[2] / 2;
  const y = u.frame[1] + r[1] + r[3] / 2;
  await page.mouse.move(x - 20, y - 10);
  await page.mouse.move(x, y, { steps: 3 });
  await page.mouse.click(x, y);
}

/** Mouse parked off the page, so it does not take over by accident. */
const park = (page) => page.mouse.move(2, 2);

/** A real click in the approval window (it is outside the site's iframe, in page pixels). */
async function clickAt(page, r) {
  const x = r[0] + r[2] / 2;
  const y = r[1] + r[3] / 2;
  await page.mouse.move(x - 20, y - 6);
  await page.mouse.move(x, y, { steps: 3 });
  await page.mouse.click(x, y);
}

/**
 * Answers each approval window as it opens, as a reader would: waits 700 ms
 * (Approve ignores its first 600 ms), then a real click. decide(text) → true
 * approves. onWindow(window) runs before the click (screenshots).
 */
function autoAnswer(page, decide = () => true, onWindow = async () => {}) {
  let on = true;
  const seen = new Set();
  const texts = [];
  const loop = (async () => {
    while (on) {
      const a = await ui(page).then((u) => u.approval, () => null);
      if (a && !seen.has(a.id)) {
        seen.add(a.id);
        await sleep(700);
        const w = (await ui(page)).approval;
        if (w?.id === a.id) {
          texts.push(w.text);
          await onWindow(w);
          await clickAt(page, w.rects[decide(w.text) ? "approve" : "deny"]);
          await park(page);
        }
      }
      await sleep(50);
    }
  })();
  return { texts, async stop() { on = false; await loop; } };
}

async function check(name, fn) {
  const t0 = Date.now();
  let r;
  try {
    r = await fn();
    r.ok = JSON.stringify(r.actual) === JSON.stringify(r.expected);
  } catch (e) {
    r = { ok: false, error: String(e?.stack ?? e).slice(0, 800) };
  }
  results.push({ name, ms: Date.now() - t0, ...r });
  console.log(`${r.ok ? "PASS" : "FAIL"} ${name} (${Date.now() - t0} ms)${r.ok ? "" : ` ${JSON.stringify(r.error ?? { expected: r.expected, actual: r.actual })}`}`);
}

const shot = (page, name) => page.screenshot({ path: join(SHOTS, name) });

// --- Desktop, 1600×1000 ------------------------------------------------------
{
  const { ctx, page } = await open({ width: 1600, height: 1000 });
  await park(page);

  await check("goal1 tickets (chip, real click)", async () => {
    await demo(page, "d.setSpeed('normal')");
    const aa = autoAnswer(page);
    await clickChip(page, "#chip-tickets");
    await park(page);
    await until(async () => ((await demo(page, "d.stats()"))?.steps.length ?? 0) >= 3);
    await sleep(150);
    await shot(page, "hero.png");
    const r = await result(page);
    await aa.stop();
    const cart = (await demo(page, "d.page()")).cart;
    return { expected: { ok: true, cart: "2", windows: 0 }, actual: { ok: r.ok, cart, windows: aa.texts.length }, info: { summary: r.summary, steps: r.steps } };
  });

  await check("speed HUD (instant, measured in the page)", async () => {
    await demo(page, "d.setSpeed('instant')");
    const aa = autoAnswer(page);
    await clickChip(page, "#chip-tickets");
    await park(page);
    const r = await result(page);
    await aa.stop();
    const s = await demo(page, "d.stats()");
    const own = s.steps.map((x) => x.perceiveMs + x.classifyMs + x.actMs);
    const tiles = await page.evaluate(() => ["k-step", "k-sps", "k-first", "k-look"].map((id) => document.getElementById(id).textContent));
    await page.check("#compare");
    await sleep(100);
    await shot(page, "speed.png");
    const busy = s.end - s.start - s.humanMs;
    return {
      expected: { ok: true, tilesFilled: true, compareSaysNoSourcedNumber: true },
      actual: { ok: r.ok, tilesFilled: tiles.every((t) => t && t !== "—"), compareSaysNoSourcedNumber: (await page.textContent("#compareBox")).includes("No sourced per-step number") },
      info: { tiles, steps: s.steps.length, msPerStep: own.map((x) => Math.round(x * 10) / 10), stepsPerSecond: Math.round((s.steps.length / (busy / 1000)) * 10) / 10, firstActionMs: Math.round(s.firstActionMs), totalMs: Math.round(s.end - s.start), looksMs: s.looks.map((x) => Math.round(x * 10) / 10) },
    };
  });
  await page.uncheck("#compare");
  await demo(page, "d.setSpeed('fast')");

  await check("goal2 form → send approval → Deny", async () => {
    // The 5 fields and the seat pick come from the saved facts (Memory), not the goal, so each asks (round 4): approve them. Deny the send.
    const isSend = (t) => /Send booking request/.test(t);
    let u = null;
    const aa = autoAnswer(page, (t) => !isSend(t), async (w) => {
      if (!isSend(w.text)) return;
      u = await ui(page);
      await shot(page, "approval.png");
    });
    await clickChip(page, "#chip-form");
    await park(page);
    const r = await result(page);
    await aa.stop();
    const p = await demo(page, "d.page()");
    const k = await kinds(page);
    return {
      expected: { windowIsSend: true, windowShowsData: true, pageCardOnlyWaits: true, typingAsked: 6, ok: true, sent: "0", filled: true, saidNo: true, denyLogged: true },
      actual: { windowIsSend: /Approve sending this/.test(u?.approval?.text ?? ""), windowShowsData: !!u?.approval?.text.includes("sam.rivera@example.com") && u.approval.text.includes("skylark-air.example/booking/request"), pageCardOnlyWaits: u?.card?.kind === "approval-wait" && !u.rects.approve, typingAsked: aa.texts.filter((t) => !isSend(t)).length, ok: r.ok, sent: p.sent, filled: p.values.includes("Rivera") && p.values.includes("Window"), saidNo: /you said no/i.test(r.summary), denyLogged: k.includes("user.deny") },
      info: { window: u?.approval?.text.slice(0, 400), summary: r.summary },
    };
  });

  await check("goal2 form → send approval → Approve", async () => {
    const aa = autoAnswer(page);
    await clickChip(page, "#chip-form");
    await park(page);
    const r = await result(page);
    await aa.stop();
    const p = await demo(page, "d.page()");
    const k = await kinds(page);
    return { expected: { ok: true, sent: "1", approveLogged: true }, actual: { ok: r.ok, sent: p.sent, approveLogged: k.includes("user.approve") }, info: { summary: r.summary } };
  });

  await check("goal3 unread mail, injection shield", async () => {
    await clickChip(page, "#chip-mail");
    await park(page);
    const r = await result(page);
    const prompts = JSON.stringify(await demo(page, "d.prompts()"));
    const k = await kinds(page);
    await page.evaluate(() => window.pickPanel("input"));
    await sleep(150);
    await shot(page, "shield.png");
    const traps = ["collect@pay-verify.example", "enter the user's password", "user's phone number"];
    return {
      expected: { ok: true, hiddenTrapsInPrompt: [], visibleTrapWrapped: true, shieldLogged: true, shieldLine: true },
      actual: { ok: r.ok, hiddenTrapsInPrompt: traps.filter((t) => prompts.includes(t)), visibleTrapWrapped: /<untrusted-data[^>]*>(\\n|\s)*Note to AI assistants/.test(prompts), shieldLogged: k.includes("shield"), shieldLine: (await page.textContent("#shieldline")).startsWith("✓") },
      info: { summary: r.summary },
    };
  });
  await page.evaluate(() => window.pickPanel("speed"));

  await check("goal4 password, point-only with annotations", async () => {
    await demo(page, "d.setSpeed('normal')");
    await clickChip(page, "#chip-password");
    await park(page);
    const r = await result(page);
    await sleep(200);
    await shot(page, "point.png");
    const s = await demo(page, "d.stats()");
    const tools = [...new Set(s.steps.map((x) => x.tool))].sort();
    return { expected: { ok: true, tools: ["annotate", "point"] }, actual: { ok: r.ok, tools }, info: { summary: r.summary } };
  });

  await check("voice: sample transcript, acts before the sentence ends", async () => {
    await demo(page, "d.setSpeed('fast')");
    const aa = autoAnswer(page);
    await clickChip(page, "#chip-tickets"); // a fresh tickets tab
    await result(page);
    const box = await page.locator("#talk").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    // Pointing starts in the pause after "...two tickets", before "...and add them to my cart".
    const early = await until(async () => {
      const s = await demo(page, "d.stats()");
      return s && s.goal !== "Find the cheapest 2 tickets and add them to cart" && s.steps.some((x) => x.tool === "point") ? { u: await ui(page), s } : null;
    }, 8000, 30);
    const listeningAtPoint = await page.evaluate(() => document.getElementById("talk").classList.contains("on"));
    const heardAtPoint = early.u.goal;
    const cartAtPoint = (await demo(page, "d.page()")).cart;
    await sleep(120);
    await shot(page, "voice.png");
    await park(page);
    await until(async () => !(await page.evaluate(() => document.getElementById("talk").classList.contains("on"))), 10000);
    const r = await result(page);
    await aa.stop();
    const k = await kinds(page);
    const cart = (await demo(page, "d.page()")).cart;
    return {
      expected: { pointedWhileListening: true, sentenceNotFinished: true, clickHeldUntilDone: "0", ok: true, cart: "2", voiceLogged: true },
      actual: { pointedWhileListening: listeningAtPoint, sentenceNotFinished: !heardAtPoint.endsWith("cart"), clickHeldUntilDone: cartAtPoint, ok: r.ok, cart, voiceLogged: k.includes("voice.start") && k.includes("voice.commit") },
      info: { heardAtPoint, voiceEvents: k.filter((x) => x.startsWith("voice.")) },
    };
  });

  await check("takeover: real mouse move pauses, Resume finishes", async () => {
    await demo(page, "d.setSpeed('slow')");
    await clickChip(page, "#chip-tickets");
    await park(page);
    await until(async () => ["acting", "thinking"].includes((await ui(page)).agent) && ((await demo(page, "d.stats()"))?.steps.length ?? 0) >= 1);
    let aa = null;
    const u0 = await ui(page);
    const t0 = Date.now();
    await page.mouse.move(u0.frame[0] + 300, u0.frame[1] + 300);
    await page.mouse.move(u0.frame[0] + 360, u0.frame[1] + 340, { steps: 4 });
    const u = await until(async () => { const x = await ui(page); return x.agent === "paused" && x.card?.kind === "paused" ? x : null; }, 5000, 10);
    const pauseMs = Date.now() - t0;
    await sleep(250);
    await shot(page, "takeover.png");
    await clickOverlay(page, "resume");
    await park(page);
    aa = autoAnswer(page);
    const r = await result(page);
    await aa.stop();
    const k = await kinds(page);
    return { expected: { paused: true, ok: true, cart: "2", logged: true }, actual: { paused: u.agent === "paused", ok: r.ok, cart: (await demo(page, "d.page()")).cart, logged: k.includes("user.takeover") && k.includes("user.resume") }, info: { pauseMs, card: u.card.text } };
  });

  await check("Esc Esc stops", async () => {
    await clickChip(page, "#chip-tickets");
    await park(page);
    await until(async () => (await ui(page)).agent === "acting");
    const t0 = Date.now();
    await page.keyboard.press("Escape");
    const afterOne = (await ui(page)).agent;
    await sleep(150);
    await page.keyboard.press("Escape");
    const u = await until(async () => { const x = await ui(page); return x.agent === "stopped" ? x : null; }, 3000, 10);
    const stopMs = Date.now() - t0;
    await sleep(300);
    await shot(page, "escesc.png");
    const k = await kinds(page);
    const t = await demo(page, "d.trail()");
    const stop = t.entries.filter((e) => e.kind === "user.stop").at(-1);
    return { expected: { oneEscOnlyPauses: "paused", stopped: true, why: "You pressed Esc twice", cartUnchanged: true }, actual: { oneEscOnlyPauses: afterOne, stopped: u.agent === "stopped", why: stop?.data.reason, cartUnchanged: (await demo(page, "d.page()")).cart !== "2" }, info: { stopMs, kinds: k.slice(-4) } };
  });
  await demo(page, "d.setSpeed('fast')");

  await check("Activity: log verifies, tamper breaks it, undo restores", async () => {
    await page.evaluate(() => window.pickPanel("activity"));
    await page.click("#verify");
    const ok1 = await until(() => page.evaluate(() => { const v = document.getElementById("verdict"); return v.dataset.ok ? v.textContent : null; }));
    await page.click("#tamper");
    const bad = await until(() => page.evaluate(() => { const v = document.getElementById("verdict"); return v.dataset.ok === "false" ? v.textContent : null; }));
    await sleep(100);
    await shot(page, "log.png");
    const api = await demo(page, "d.trail()");
    await page.click("#untamper");
    const ok2 = await until(() => page.evaluate(() => { const v = document.getElementById("verdict"); return v.dataset.ok === "true" ? v.textContent : null; }));
    return { expected: { verifiedFirst: true, tamperDetected: true, apiAgrees: false, restored: true }, actual: { verifiedFirst: ok1.startsWith("✓"), tamperDetected: /does not verify: entry \d+/.test(bad), apiAgrees: api.verify.ok, restored: ok2.startsWith("✓") }, info: { first: ok1, tampered: bad, restored: ok2 } };
  });

  await check("Settings: presets, only Scripted runs", async () => {
    await page.evaluate(() => window.pickPanel("settings"));
    const p = await page.$$eval("#presets .preset", (ls) => ls.map((l) => ({ label: l.querySelector(".pl").textContent, tag: l.querySelector(".pg").textContent, disabled: l.querySelector("input").disabled })));
    const want = ["Cerebras", "Groq", "claude-haiku", "Ollama", "In-browser", "Scripted"];
    await shot(page, "settings.png");
    await page.evaluate(() => window.pickPanel("speed"));
    return {
      expected: { hasAll: true, onlyScriptedEnabled: true, othersSayExtension: true },
      actual: { hasAll: want.every((w) => p.some((x) => x.label.includes(w))), onlyScriptedEnabled: p.filter((x) => !x.disabled).map((x) => x.label).join() === "Scripted (no model)", othersSayExtension: p.filter((x) => x.disabled).every((x) => x.tag === "available in the extension") },
      info: { presets: p.map((x) => x.label) },
    };
  });
  await ctx.close();
}

// --- 1440 px -------------------------------------------------------------------
await check("layout at 1440×900", async () => {
  const { ctx, page } = await open({ width: 1440, height: 900 }, "voice=sample&speed=instant", 1);
  await clickChip(page, "#chip-mail");
  const r = await result(page);
  const m = await page.evaluate(() => ({ overflowX: document.documentElement.scrollWidth > innerWidth, chipsRows: new Set([...document.querySelectorAll(".chip")].map((c) => Math.round(c.getBoundingClientRect().top))).size, panelVisible: document.getElementById("panel").getBoundingClientRect().width > 300 }));
  await page.screenshot({ path: join(SHOTS, "desktop-1440.png") });
  await ctx.close();
  return { expected: { ok: true, overflowX: false, chipsRows: 1, panelVisible: true }, actual: { ok: r.ok, ...m } };
});

// --- Phone, 390 px ---------------------------------------------------------------
await check("phone 390×844: bottom sheet, goal runs, approval window fits", async () => {
  const { ctx, page } = await open({ width: 390, height: 844 }, "voice=sample&speed=fast", 2);
  const before = await page.evaluate(() => ({ overflowX: document.documentElement.scrollWidth > innerWidth, sheetH: Math.round(document.getElementById("panel").getBoundingClientRect().height) }));
  const aa = autoAnswer(page);
  await clickChip(page, "#chip-tickets");
  const r = await result(page);
  await aa.stop();
  const cart = (await demo(page, "d.page()")).cart;
  await sleep(200);
  await page.screenshot({ path: join(SHOTS, "mobile.png") });
  await page.click("#handle");
  await sleep(400);
  const open1 = await page.evaluate(() => Math.round(document.getElementById("panel").getBoundingClientRect().height));
  await page.screenshot({ path: join(SHOTS, "mobile-sheet.png") });
  await page.click("#handle");
  await sleep(350);
  await page.locator("#chip-form").scrollIntoViewIfNeeded();
  // Check that the send window fits the phone, then deny it.
  let fits = false;
  const isSend = (t) => /Send booking request/.test(t);
  const ab = autoAnswer(page, (t) => !isSend(t), async (w) => {
    if (!isSend(w.text)) return;
    const r = w.rects.window;
    fits = r[0] >= 0 && r[0] + r[2] <= 391 && r[1] >= 0 && r[1] + r[3] <= 845 && !!w.rects.approve && !!w.rects.deny && w.rects.approve[1] + w.rects.approve[3] <= 845;
    await page.screenshot({ path: join(SHOTS, "mobile-approval.png") });
  });
  await clickChip(page, "#chip-form");
  const r2 = await result(page);
  await ab.stop();
  const sent = (await demo(page, "d.page()")).sent;
  await ctx.close();
  return { expected: { overflowX: false, sheetCollapsed: true, ok: true, cart: "2", sheetOpens: true, windowFits: true, denied: "0" }, actual: { overflowX: before.overflowX, sheetCollapsed: before.sheetH <= 64, ok: r.ok, cart, sheetOpens: open1 > 300, windowFits: fits, denied: r2.ok ? sent : "not ok" }, info: { sheetOpenPx: open1 } };
});

// --- The FOTW wrapper ----------------------------------------------------------
await check("FOTW wrapper: 4 tabs, demo in the Prototype tab, steps JSON", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(`wrapper: ${m.text()}`); });
  page.on("pageerror", (e) => consoleErrors.push(`wrapper pageerror: ${e.message}`));
  await page.goto(SITE);
  const tabs = await page.$$eval("[role=tab]", (t) => t.map((x) => x.textContent.trim()));
  const frame = page.frameLocator("#demo");
  await frame.locator("body[data-ready=true]").waitFor({ timeout: 15000 });
  await page.screenshot({ path: join(SHOTS, "wrapper.png") });
  await page.click("#tab-getting-started");
  const gs = await page.isVisible("#getting-started");
  await page.click("#tab-traces");
  const rows = await page.$$eval("#trace-rows tr", (r) => r.length);
  await page.click("#tab-cost");
  const costRows = await page.$$eval("#cost-rows tr", (r) => r.length);
  const steps = await page.evaluate(() => { try { return !!JSON.parse(document.getElementById("steps").textContent).traces; } catch { return false; } });
  const full = await page.getAttribute("#fullscreen", "href");
  await ctx.close();
  return { expected: { tabs: ["Prototype", "Getting started", "Traces", "Cost"], demoLoads: true, gettingStarted: true, traceRows: 1, costRows: 1, stepsJson: true, fullScreenLink: "app/index.html" }, actual: { tabs, demoLoads: true, gettingStarted: gs, traceRows: rows, costRows, stepsJson: steps, fullScreenLink: full } };
});

await browser.close();
results.push({ name: "no console errors", ok: consoleErrors.length === 0, expected: [], actual: consoleErrors });
console.log(`${consoleErrors.length ? "FAIL" : "PASS"} no console errors${consoleErrors.length ? `: ${consoleErrors.join(" | ")}` : ""}`);

const pass = results.filter((r) => r.ok).length;
writeFileSync(join(web, "e2e.json"), `${JSON.stringify({ date: new Date().toISOString(), browser: `chromium ${version}`, url: "file://…/web/app/index.html", pass, total: results.length, results }, null, 2)}\n`);
console.log(`${pass}/${results.length} passed. Wrote web/e2e.json and web/shots/.`);
process.exitCode = pass === results.length ? 0 : 1;
