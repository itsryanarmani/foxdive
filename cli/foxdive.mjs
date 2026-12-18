#!/usr/bin/env node
// The foxdive command.
//   foxdive try [--chrome] [--url <url>]   Firefox (web-ext) or Chromium with the extension, fresh profile
//   foxdive bench [--quick]                the latency benchmark → artifacts/bench.json
//   foxdive demo                           serve the demo pages only
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const [cmd, ...rest] = process.argv.slice(2);
const flag = (name) => rest.includes(`--${name}`);
const value = (name) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : undefined; };

const HELP = `foxdive ${pkg.version} — Skydive for the browser

  foxdive try            Open Firefox with Foxdive in a fresh profile (needs Firefox; uses web-ext)
  foxdive try --chrome   Open Chromium with Foxdive in a fresh profile (Chromium or Chrome for Testing)
       --url <url>       Start page (default: the bundled demo shop)
  foxdive bench          Latency benchmark on the bundled pages → artifacts/bench.json (needs Playwright)
       --quick           Fewer repeats
  foxdive demo           Serve the bundled demo pages
  foxdive --version

In the browser: Alt+Space (or the toolbar button) opens the command bar. Esc Esc stops.
Pick a model in Foxdive Settings; the scripted demo planner works with no model.`;

/** An unpacked extension for one browser, in a temp dir. */
function unpacked(browser) {
  const src = join(ROOT, "dist/extension");
  if (!existsSync(join(src, `manifest.${browser}.json`))) {
    console.error("The built extension is missing. In a source checkout, run: npm run build");
    process.exit(2);
  }
  const dir = mkdtempSync(join(tmpdir(), `foxdive-${browser}-`));
  cpSync(src, dir, { recursive: true });
  writeFileSync(join(dir, "manifest.json"), readFileSync(join(src, `manifest.${browser}.json`)));
  rmSync(join(dir, "manifest.firefox.json"));
  rmSync(join(dir, "manifest.chrome.json"));
  if (browser === "firefox") { rmSync(join(dir, "offscreen.html"), { force: true }); rmSync(join(dir, "offscreen.js"), { force: true }); }
  return dir;
}

async function demoServer() {
  const { startFixtures } = await import(join(ROOT, "fixtures/server.mjs"));
  return startFixtures(Number(value("port") ?? 0));
}

function findChromium() {
  const candidates = [process.env.CHROME, "chromium", "chromium-browser", "/usr/bin/chromium", "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean);
  for (const c of candidates) if (c.startsWith("/") ? existsSync(c) : true) return c;
  return null;
}

async function tryIt() {
  const server = value("url") ? null : await demoServer();
  const url = value("url") ?? `${server.url}/shop.html`;
  if (flag("chrome")) {
    const dir = unpacked("chrome");
    const profile = mkdtempSync(join(tmpdir(), "foxdive-profile-"));
    // Branded Google Chrome ignores --load-extension since version 137; Chromium and Chrome for Testing accept it.
    let child;
    try {
      const { chromium } = await import("playwright");
      console.log("Starting Chromium (Playwright) with Foxdive…");
      const ctx = await chromium.launchPersistentContext(profile, { channel: "chromium", headless: false, viewport: null, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`] });
      const page = ctx.pages()[0] ?? (await ctx.newPage());
      await page.goto(url);
      console.log(`Open: ${url}\nPress Alt+Space on the page. Close the browser to quit.`);
      await new Promise((r) => ctx.on("close", r));
    } catch {
      const bin = findChromium();
      console.log(`Starting ${bin} with Foxdive…`);
      child = spawn(bin, [`--user-data-dir=${profile}`, `--load-extension=${dir}`, "--no-first-run", "--no-default-browser-check", url], { stdio: "inherit" });
      await new Promise((r) => {
        child.on("exit", r);
        child.on("error", () => { console.error(`Could not start ${bin}. Install Chromium (or set CHROME=/path/to/chromium), or: npm i -D playwright && npx playwright install chromium`); r(); });
      });
    }
    rmSync(profile, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  } else {
    const dir = unpacked("firefox");
    console.log("Starting Firefox with Foxdive (web-ext run, fresh profile)…");
    const args = ["--yes", "web-ext@10", "run", "--source-dir", dir, "--start-url", url, "--no-reload"];
    if (process.env.FIREFOX) args.push("--firefox", process.env.FIREFOX);
    const child = spawn(process.platform === "win32" ? "npx.cmd" : "npx", args, { stdio: "inherit" });
    console.log(`Open: ${url}\nPress Alt+Space on the page.`);
    await new Promise((r) => child.on("exit", r));
    rmSync(dir, { recursive: true, force: true });
  }
  await server?.close();
}

switch (cmd) {
  case "try": await tryIt(); break;
  case "bench": {
    const child = spawn(process.execPath, [join(ROOT, "cli/bench.mjs"), ...rest], { stdio: "inherit", cwd: process.cwd() });
    child.on("exit", (code) => process.exit(code ?? 1));
    break;
  }
  case "demo": {
    const s = await demoServer();
    console.log(`Demo pages: ${s.url}/shop.html  ${s.url}/contact.html  ${s.url}/review.html  ${s.url}/big.html\nCtrl+C to stop.`);
    break;
  }
  case "--version": case "-v": console.log(pkg.version); break;
  default: console.log(HELP); if (cmd && cmd !== "--help" && cmd !== "-h") process.exitCode = 1;
}
