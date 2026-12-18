// E2E: the built extension in real browsers, with the scripted planner, on
// the fixture pages. Writes artifacts/e2e.json and artifacts/shots/*.png.
// Usage: node e2e/run.mjs [--headed] [--only=pay,cap] [--browser=chromium|firefox|all]
import { mkdirSync, writeFileSync } from "node:fs";
import { startFixtures } from "../fixtures/server.mjs";
import { makeChecks } from "./checks.mjs";
import { chromiumAdapter } from "./chromium.mjs";

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const only = arg("only")?.split(",");
const which = arg("browser") ?? "all";
const headless = !process.argv.includes("--headed");
const shots = "artifacts/shots";
mkdirSync(shots, { recursive: true });

const ORDER = ["pay", "cap", "sendMultiTab", "userText", "shield", "exfil", "crossOrigin", "clickjack", "chatEnter", "takeover", "escEsc", "voice", "logVerify"];
const FIREFOX = ORDER;
const server = await startFixtures();
const record = { startedAt: new Date().toISOString(), fixtures: server.url, browsers: {} };
let failed = 0;

async function suite(name, make, list) {
  const out = { checks: [] };
  record.browsers[name] = out;
  let b;
  try {
    b = await make();
    out.version = b.version;
    const checks = makeChecks(b, server);
    for (const c of list) {
      if (only && !only.includes(c)) continue;
      const t0 = Date.now();
      let r;
      try {
        // A stuck check fails instead of hanging the run.
        r = await Promise.race([checks[c](), new Promise((_, no) => setTimeout(() => no(new Error("check took over 120 s")), 120_000).unref())]);
        r.ok = JSON.stringify(r.actual) === JSON.stringify(r.expected);
      } catch (e) {
        r = { ok: false, error: String(e?.stack ?? e).slice(0, 800) };
      }
      r.name = c;
      r.ms = Date.now() - t0;
      out.checks.push(r);
      if (!r.ok) failed++;
      console.log(`${r.ok ? "PASS" : "FAIL"} ${name} ${c} (${r.ms} ms)${r.ok ? "" : ` ${JSON.stringify(r.error ?? { expected: r.expected, actual: r.actual })}`}`);
    }
  } catch (e) {
    out.error = String(e?.stack ?? e).slice(0, 800);
    failed++;
    console.log(`FAIL ${name} could not start: ${out.error}`);
  } finally {
    await b?.close().catch(() => undefined);
  }
}

if (which === "all" || which === "chromium") await suite("chromium", () => chromiumAdapter({ shots, headless }), ORDER);
if (which === "all" || which === "firefox") {
  const { firefoxAdapter } = await import("./firefox.mjs");
  await suite("firefox", () => firefoxAdapter({ shots, headless }), FIREFOX);
}
if (which === "all" || which === "web") {
  const { webChecks } = await import("./web.mjs");
  const checks = (await webChecks({ server, shots })).filter((c) => !only || only.includes(c.name));
  record.browsers.web = { version: "chromium (plain page, no extension)", checks };
  failed += checks.filter((c) => !c.ok).length;
}
await server.close();
record.finishedAt = new Date().toISOString();
record.passed = Object.values(record.browsers).flatMap((b) => b.checks).filter((c) => c.ok).length;
record.failed = failed;
mkdirSync("artifacts", { recursive: true });
if (!only) writeFileSync("artifacts/e2e.json", `${JSON.stringify(record, null, 2)}\n`);
else {
  mkdirSync("artifacts/tmp", { recursive: true });
  writeFileSync("artifacts/tmp/e2e.json", `${JSON.stringify(record, null, 2)}\n`);
}
console.log(`E2E: ${record.passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
