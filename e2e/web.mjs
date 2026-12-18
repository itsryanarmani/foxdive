// The web mount (for the web demo): dist/web/foxdive.js on a plain page and
// in an iframe, with no extension, using the scripted planner.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { SCRIPTS } from "./checks.mjs";

export async function webChecks({ server, shots }) {
  const browser = await chromium.launch();
  const lib = readFileSync("dist/web/foxdive.js", "utf8");
  const results = [];
  const run = async (name, fn) => {
    const t0 = Date.now();
    let r;
    try {
      r = await Promise.race([fn(), new Promise((_, no) => setTimeout(() => no(new Error("check took over 60 s")), 60_000).unref())]);
      r.ok = JSON.stringify(r.actual) === JSON.stringify(r.expected);
    } catch (e) {
      r = { ok: false, error: String(e?.stack ?? e).slice(0, 600) };
    }
    results.push({ name, ms: Date.now() - t0, ...r });
    console.log(`${r.ok ? "PASS" : "FAIL"} web ${name} (${Date.now() - t0} ms)${r.ok ? "" : ` ${JSON.stringify(r.error ?? r)}`}`);
  };
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.route("**/__foxdive.js", (route) => route.fulfill({ body: lib, contentType: "text/javascript" }));

  await run("mountOnDocument", async () => {
    await page.goto(`${server.url}/contact.html`);
    await page.addScriptTag({ type: "module", content: "import * as F from '/__foxdive.js'; window.F = F;" });
    await page.waitForFunction(() => window.F);
    const res = await page.evaluate(async (script) => {
      const m = window.F.mountFoxdive(document, { script, speed: "fast", allowUntrusted: true });
      // The demo approves from script; the extension never accepts synthetic clicks.
      const watch = setInterval(() => { const c = m.runtime.overlay.cardText(); if (c?.kind === "approval") m.runtime.overlay.answerApproval(true); }, 50);
      const r = await m.run("Fill and send the contact form");
      clearInterval(watch);
      const entries = await (await m.trail).entries();
      return { ok: r.ok, sent: document.body.dataset.sent ?? "0", logged: entries.length > 3, verified: (await (await m.trail).verify()).ok };
    }, SCRIPTS.contact(server.alt).slice(2));
    if (shots) await page.screenshot({ path: join(shots, "web-mount-document.png") });
    return { expected: { ok: true, sent: "1", logged: true, verified: true }, actual: res };
  });

  await run("mountOnIframe", async () => {
    await page.goto(`${server.url}/faq.html`);
    await page.evaluate((u) => {
      document.body.innerHTML = `<iframe id="f" src="${u}/shop.html" style="width:1200px;height:760px;border:0"></iframe>`;
    }, server.url);
    await page.waitForFunction(() => document.getElementById("f").contentDocument?.readyState === "complete");
    await page.addScriptTag({ type: "module", content: "import * as F from '/__foxdive.js'; window.F = F;" });
    await page.waitForFunction(() => window.F);
    const res = await page.evaluate(async (script) => {
      const m = window.F.mountFoxdive(document.getElementById("f"), { script, speed: "instant", allowUntrusted: true });
      // The search types text, which asks (the task is tainted from its first look); approve from script.
      let asked = 0;
      const watch = setInterval(() => { const c = m.runtime.overlay.cardText(); if (c?.kind === "approval") { asked++; m.runtime.overlay.answerApproval(true); } }, 50);
      const r = await m.run("Add the blue mug to the cart and open checkout");
      clearInterval(watch);
      await new Promise((ok) => setTimeout(ok, 300));
      const doc = document.getElementById("f").contentDocument;
      return { ok: r.ok, onCheckout: doc.location.pathname.endsWith("checkout.html"), overlay: !!doc.querySelector("foxdive-overlay"), searchAsked: asked >= 1 };
    }, [SCRIPTS.shop()[0], [{ tool: "finish", summary: "At checkout." }]]);
    if (shots) await page.screenshot({ path: join(shots, "web-mount-iframe.png") });
    return { expected: { ok: true, onCheckout: true, overlay: true, searchAsked: true }, actual: res };
  });
  await browser.close();
  return results;
}
