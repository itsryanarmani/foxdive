// The Chromium adapter: Playwright loads dist/chrome/ as an unpacked
// extension in a fresh profile (headless, new headless mode).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

export async function chromiumAdapter({ shots, headless = true, extension = resolve("dist/chrome") }) {
  const profile = mkdtempSync(join(tmpdir(), "foxdive-chrome-"));
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless,
    viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  let [sw] = context.serviceWorkers();
  sw ??= await context.waitForEvent("serviceworker");
  const id = new URL(sw.url()).host;
  const control = await context.newPage();
  await control.goto(`chrome-extension://${id}/options.html`);
  const version = context.browser()?.version() ?? (await control.evaluate(() => navigator.userAgent));
  let opened = 0;
  const b = {
    name: "chromium",
    version,
    async open(url) {
      const p = await context.newPage();
      // A unique query, so each check finds its own tab by URL.
      await p.goto(`${url}${url.includes("?") ? "&" : "?"}t=${++opened}`);
      return p;
    },
    ext: (m) => control.evaluate((msg) => chrome.runtime.sendMessage(msg), m),
    settings: (patch) => control.evaluate(async (p) => {
      const { settings } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({ settings: { ...settings, ...p } });
    }, patch),
    front: (p) => p.bringToFront(),
    pages: async () => context.pages(),
    async shot(p, name) {
      if (shots) await p.screenshot({ path: join(shots, `chromium-${name}.png`) });
    },
    async options(tab) {
      const p = await context.newPage();
      await p.goto(`chrome-extension://${id}/options.html#${tab}`);
      return p;
    },
    async close() {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    },
  };
  return b;
}
