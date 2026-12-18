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
for (const g of ["tickets", "mail", "password"]) {
  const r = await p.evaluate((g) => window.foxdiveDemo.run(g).then((r) => ({ ok: r.ok, steps: r.steps })), g);
  log(g, { ...r, cart: await p.evaluate(() => window.foxdiveDemo.page().cart) });
}
const pr = JSON.stringify(await p.evaluate(() => window.foxdiveDemo.prompts()));
log("shield", { hiddenTrapLeaked: pr.includes("collect@pay-verify"), visibleWrapped: pr.includes("untrusted-data") });
// form: approval card appears; deny with a real click
await p.evaluate(() => { window.__r = window.foxdiveDemo.run("form"); });
let u; for (let i = 0; i < 100; i++) { u = await p.evaluate(() => window.foxdiveDemo.ui()); if (u.card?.kind === "approval") break; await new Promise(r => setTimeout(r, 50)); }
const r = u.rects.deny; await p.mouse.click(u.frame[0] + r[0] + r[2] / 2, u.frame[1] + r[1] + r[3] / 2);
log("formDeny", { card: u.card?.kind, ...(await p.evaluate(() => window.__r.then((r) => ({ ok: r.ok, summary: r.summary })))), sent: await p.evaluate(() => window.foxdiveDemo.page().sent) });
log("logVerify", (await p.evaluate(() => window.foxdiveDemo.trail())).verify);
await p.screenshot({ path: "web/shots/firefox.png" });
log("consoleErrors", errs);
const version = await b.version();
await b.close();
const ok = out.tickets.ok && out.tickets.cart === "2" && out.mail.ok && out.password.ok && !out.shield.hiddenTrapLeaked && out.shield.visibleWrapped && out.formDeny.card === "approval" && out.formDeny.sent === "0" && out.logVerify.ok && !errs.length;
writeFileSync("web/e2e-firefox.json", `${JSON.stringify({ date: new Date().toISOString(), browser: version, ok, ...out }, null, 2)}\n`);
console.log(ok ? "PASS firefox smoke" : "FAIL firefox smoke");
process.exitCode = ok ? 0 : 1;
