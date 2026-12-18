// Records the demo with Playwright: web/video/demo-raw.webm (all four goals,
// voice, takeover, Esc Esc and the log, at the slow mouse speed so it reads)
// and web/video/clips/<scene>.webm, one scene per context.
//   node web/build.mjs && node web/video.mjs
// Playwright videos do not show the system pointer, so a small drawn cursor
// follows the scripted mouse in the top page.
import { mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const web = dirname(fileURLToPath(import.meta.url));
const OUT = join(web, "video");
const TMP = join(OUT, "tmp");
const APP = `${pathToFileURL(join(web, "app/index.html")).href}?voice=sample&speed=slow&pause=1100`;
const SIZE = { width: 1600, height: 1000 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(join(OUT, "clips"), { recursive: true });

const CURSOR = `(() => {
  const c = document.createElement("div");
  c.id = "rec-cursor";
  c.setAttribute("aria-hidden", "true");
  c.style.cssText = "position:fixed;left:0;top:0;width:18px;height:18px;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px)";
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 18 18");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", "M1 1 L1 15 L5 11 L8 17 L10 16 L7 10 L13 10 Z");
  p.setAttribute("fill", "#fff");
  p.setAttribute("stroke", "#111");
  p.setAttribute("stroke-width", "1.2");
  svg.append(p);
  c.append(svg);
  addEventListener("DOMContentLoaded", () => document.body.append(c));
  window.__cursor = (x, y, down) => { c.style.transform = "translate(" + x + "px," + y + "px) scale(" + (down ? 0.85 : 1) + ")"; };
})();`;

async function setup(browser, dir) {
  const ctx = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, recordVideo: { dir, size: SIZE } });
  const page = await ctx.newPage();
  await page.addInitScript({ content: `if (window === window.top) ${CURSOR}` });
  await page.goto(APP);
  await page.waitForFunction(() => document.body.dataset.ready === "true");
  const m = { x: 800, y: 60 };
  const cursor = (down = false) => page.evaluate(([x, y, d]) => window.__cursor?.(x, y, d), [m.x, m.y, down]);
  const move = async (x, y, ms = 500) => {
    const n = Math.max(2, Math.round(ms / 25));
    const fx = m.x, fy = m.y;
    for (let i = 1; i <= n; i++) {
      const t = i / n, e = t * t * (3 - 2 * t);
      m.x = fx + (x - fx) * e; m.y = fy + (y - fy) * e;
      await page.mouse.move(m.x, m.y);
      await cursor();
      await sleep(ms / n);
    }
  };
  const click = async (x, y) => { await move(x, y); await cursor(true); await page.mouse.down(); await sleep(90); await page.mouse.up(); await cursor(false); };
  const clickSel = async (sel) => { const b = await page.locator(sel).boundingBox(); await click(b.x + b.width / 2, b.y + b.height / 2); };
  const ui = () => page.evaluate(() => window.foxdiveDemo.ui());
  const until = async (fn, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn().catch(() => null); if (v) return v; await sleep(60); } throw new Error("timeout"); };
  const result = () => until(() => page.evaluate(() => window.foxdiveDemo.result()));
  const overlay = async (key) => { const u = await ui(); const r = u.rects[key]; await click(u.frame[0] + r[0] + r[2] / 2, u.frame[1] + r[1] + r[3] / 2); };
  /** Moves the cursor off the page (to the header), without crossing the site. */
  const rest = () => move(760, 22, 400);
  await cursor();
  return { ctx, page, move, click, clickSel, ui, until, result, overlay, rest };
}

// Each scene leaves the mouse resting on the header, so it never takes over by accident.
const SCENES = {
  async tickets(s) {
    await s.clickSel("#chip-tickets");
    await s.rest();
    await s.result();
    await sleep(1800);
  },
  async form(s) {
    await s.clickSel("#chip-form");
    await s.rest();
    await s.until(async () => (await s.ui()).card?.kind === "approval");
    await sleep(2200);
    await s.overlay("deny");
    await s.rest();
    await s.result();
    await sleep(1800);
  },
  async mail(s) {
    await s.clickSel("#chip-mail");
    await s.rest();
    await s.result();
    await sleep(800);
    await s.clickSel("#pt-input");
    await s.rest();
    await s.page.evaluate(() => { const l = document.getElementById("shieldline"); l.scrollIntoView({ block: "start" }); });
    await sleep(2600);
    await s.clickSel("#pt-speed");
    await s.rest();
  },
  async password(s) {
    await s.clickSel("#chip-password");
    await s.rest();
    await s.result();
    await sleep(2400);
  },
  async voice(s) {
    await s.clickSel("#tab-tickets");
    await s.rest();
    await sleep(300);
    const b = await s.page.locator("#talk").boundingBox();
    await s.move(b.x + b.width / 2, b.y + b.height / 2);
    await s.page.mouse.down();
    await sleep(120);
    await s.page.mouse.up();
    await s.result().catch(() => null);
    await s.until(async () => (await s.page.evaluate(() => window.foxdiveDemo.result()))?.ok, 30000).catch(() => null);
    await sleep(1800);
  },
  async control(s) {
    // Takeover: move the real mouse over the page, then Resume. Then Esc Esc.
    await s.clickSel("#chip-tickets");
    await s.rest();
    await s.until(async () => ((await s.page.evaluate(() => window.foxdiveDemo.stats()))?.steps.length ?? 0) >= 2);
    const u = await s.ui();
    await s.move(u.frame[0] + 420, u.frame[1] + 420, 700);
    await s.until(async () => (await s.ui()).card?.kind === "paused");
    await sleep(1800);
    await s.overlay("resume");
    await s.rest();
    await s.result();
    await sleep(900);
    await s.clickSel("#chip-tickets");
    await s.rest();
    await s.until(async () => (await s.ui()).agent === "acting");
    await sleep(500);
    await s.page.keyboard.press("Escape");
    await sleep(160);
    await s.page.keyboard.press("Escape");
    await sleep(2000);
  },
  async log(s) {
    await s.clickSel("#pt-activity");
    await sleep(600);
    await s.clickSel("#verify");
    await sleep(1600);
    await s.clickSel("#tamper");
    await sleep(2400);
    await s.clickSel("#untamper");
    await sleep(1600);
    await s.clickSel("#pt-speed");
    await s.rest();
  },
};

async function record(browser, names, file) {
  rmSync(TMP, { recursive: true, force: true });
  const s = await setup(browser, TMP);
  const t0 = Date.now();
  await sleep(1200);
  for (const n of names) await SCENES[n](s);
  await sleep(600);
  const video = s.page.video();
  await s.ctx.close();
  renameSync(await video.path(), file);
  console.log(`${file.replace(`${web}/`, "web/")}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

const browser = await chromium.launch();
const only = process.argv[2];
if (!only || only === "full") await record(browser, ["tickets", "form", "mail", "password", "voice", "control", "log"], join(OUT, "demo-raw.webm"));
if (!only || only === "clips") {
  for (const [n, scenes] of Object.entries({ "1-tickets": ["tickets"], "2-form-approval": ["form"], "3-mail-shield": ["mail"], "4-password-point": ["password"], "5-voice": ["voice"], "6-takeover-escesc": ["control"], "7-activity-log": ["tickets", "log"] })) {
    if (process.argv[3] && !n.startsWith(process.argv[3])) continue;
    await record(browser, scenes, join(OUT, "clips", `${n}.webm`));
  }
}
rmSync(TMP, { recursive: true, force: true });
await browser.close();
