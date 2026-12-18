// The Firefox adapter: create-foxkit (foxmate's test kit) starts Firefox with
// a fresh profile through Puppeteer and WebDriver BiDi, and installs
// dist/firefox/ as a temporary add-on. FIREFOX=<binary> picks the build.
import { join, resolve } from "node:path";
import { launch } from "create-foxkit/e2e";

export async function firefoxAdapter({ shots, headless = true, extension = resolve("dist/firefox") }) {
  // Newer Firefox builds need this for BiDi to open moz-extension: pages (as foxmate's driver notes).
  process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS ??= "1";
  const fox = await launch({
    extension,
    headless,
    prefs: {
      // The extension asks for host access at install; grant it as a user would.
      "extensions.originControls.grantByDefault": true,
      "ui.prefersReducedMotion": 0,
    },
  });
  const control = await fox.openExtensionPage("options.html");

  let opened = 0;
  const version = await fox.browser.version();
  const b = {
    name: "firefox",
    version,
    async open(url) {
      const p = await fox.open(`${url}${url.includes("?") ? "&" : "?"}t=${++opened}`);
      await p.setViewport({ width: 1280, height: 800 }).catch(() => undefined);
      // Give the declared content script a moment to start after load.
      await new Promise((r) => setTimeout(r, 150));
      return p;
    },
    ext: (m) => control.evaluate((msg) => browser.runtime.sendMessage(msg), m),
    settings: (patch) => control.evaluate(async (p) => {
      const { settings } = await browser.storage.local.get("settings");
      await browser.storage.local.set({ settings: { ...settings, ...p } });
    }, patch),
    front: (p) => p.bringToFront(),
    async shot(p, name) {
      if (shots) await p.screenshot({ path: join(shots, `firefox-${name}.png`) });
    },
    async options(tab) {
      const p = await fox.openExtensionPage(`options.html#${tab}`);
      await p.setViewport({ width: 1280, height: 800 }).catch(() => undefined);
      return p;
    },
    close: () => fox.close(),
  };
  return b;
}
