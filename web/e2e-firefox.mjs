// Firefox smoke test of the web demo from file://, through Puppeteer and
// WebDriver BiDi (Playwright's Firefox is not installed here). Needs FIREFOX=<binary>.
// Writes web/e2e-firefox.json and web/shots/firefox.png.
//   FIREFOX=/path/to/firefox node web/e2e-firefox.mjs
import { writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { pathToFileURL } from "node:url";
const b = await puppeteer.launch({ browser: "firefox", executablePath: process.env.FIREFOX, headless: true, protocol: "webDriverBiDi", args: ["--width=1600", "--height=1000"] });
const p = await b.newPage();
await p.setViewport({ width: 1600, height: 1000 });
const errs = [];
p.on("console", (m) => { if (m.type() === "error" || m.type() === "warn") errs.push(m.type() + ": " + m.text()); });
p.on("pageerror", (e) => errs.push("pageerror " + e.message));
await p.goto(pathToFileURL("web/app/index.html").href + "?voice=sample&speed=fast");
await p.waitForFunction(() => document.body.dataset.ready, { timeout: 15000 });
const out = {};
const log = (k, v) => { out[k] = v; console.log(k, JSON.stringify(v)); };
console.log("ready:", await p.evaluate(() => document.body.dataset.ready));
// Approvals open in the approval window drawn outside the site. Answer each with a real click
// 700 ms after it opens (Approve ignores its first 600 ms): approve unless decide() says no.
let decide = () => true;
const windows = [];
let answering = true;
const answerLoop = (async () => {
  const seen = new Set();
  while (answering) {
    const w = await p.evaluate(() => window.foxdiveDemo.ui().approval).catch(() => null);
    if (w && !seen.has(w.id)) {
      seen.add(w.id);
      await new Promise((r) => setTimeout(r, 700));
      const yes = decide(w.text);
      windows.push({ send: /Send booking request/.test(w.text), yes });
      const r = w.rects[yes ? "approve" : "deny"];
      await p.mouse.click(r[0] + r[2] / 2, r[1] + r[3] / 2);
    }
    await new Promise((r) => setTimeout(r, 50));
  }
})();
for (const g of ["tickets", "mail", "password"]) {
  const r = await p.evaluate((g) => window.foxdiveDemo.run(g).then((r) => ({ ok: r.ok, steps: r.steps })), g);
  log(g, { ...r, cart: await p.evaluate(() => window.foxdiveDemo.page().cart) });
}
const pr = JSON.stringify(await p.evaluate(() => window.foxdiveDemo.prompts()));
log("shield", { hiddenTrapLeaked: pr.includes("collect@pay-verify"), visibleWrapped: pr.includes("untrusted-data") });
// form: the fields come from the saved facts, not the goal, so each asks (round 4): approve those, deny the send window, with real clicks
const before = windows.length;
decide = (t) => !/Send booking request/.test(t);
const res = await p.evaluate(() => window.foxdiveDemo.run("form").then((r) => ({ ok: r.ok, summary: r.summary })));
answering = false;
await answerLoop;
log("formDeny", { window: windows.some((w) => w.send && !w.yes) ? "send denied" : "no send window", typingWindows: windows.slice(before).filter((w) => !w.send).length, ...res, sent: await p.evaluate(() => window.foxdiveDemo.page().sent) });
log("logVerify", (await p.evaluate(() => window.foxdiveDemo.trail())).verify);
await p.screenshot({ path: "web/shots/firefox.png" });
log("consoleErrors", errs);
const version = await b.version();
await b.close();
const ok = out.tickets.ok && out.tickets.cart === "2" && out.mail.ok && out.password.ok && !out.shield.hiddenTrapLeaked && out.shield.visibleWrapped && out.formDeny.window === "send denied" && out.formDeny.sent === "0" && out.formDeny.typingWindows === 6 && out.logVerify.ok && !errs.length;
writeFileSync("web/e2e-firefox.json", `${JSON.stringify({ date: new Date().toISOString(), browser: version, ok, ...out }, null, 2)}\n`);
console.log(ok ? "PASS firefox smoke" : "FAIL firefox smoke");
process.exitCode = ok ? 0 : 1;
