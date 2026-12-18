// Renders the toolbar and store icons from the fox drawing (create-foxkit
// mascot, MIT) on a blue disc with the cursor buddy. Run once; the PNGs are committed.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const { FOX_SVG, CSS } = await import("../dist/lib/overlay/styles.js");
mkdirSync("extension/icons", { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of [16, 32, 48, 96, 128]) {
  await page.setViewportSize({ width: size, height: size });
  const small = size <= 32;
  await page.setContent(`<style>${CSS.split("/* Cursor buddy */")[0]} html,body{margin:0;background:transparent}
  .disc{width:${size}px;height:${size}px;border-radius:50%;background:radial-gradient(circle at 30% 25%,#5b9bff,#2563eb 70%);position:relative;overflow:hidden}
  .f{position:absolute;left:${small ? 6 : 10}%;top:${small ? 8 : 12}%;width:${small ? 88 : 80}%;height:${small ? 88 : 80}%}
  .c{position:absolute;right:${size * 0.04}px;bottom:${size * 0.04}px;width:${size * 0.34}px;height:${size * 0.34}px;display:${small ? "none" : "block"}}
  .fox-mascot *{animation:none!important}</style>
  <div class="disc"><div class="f">${FOX_SVG}</div><svg class="c" viewBox="0 0 24 24"><path d="M12 2 21 21 12 16.5 3 21Z" transform="rotate(-35 12 12)" fill="#fff" stroke="#1e3a8a" stroke-width="1.5" stroke-linejoin="round"/></svg></div>`);
  await page.locator(".disc").screenshot({ path: `extension/icons/icon-${size}.png`, omitBackground: true });
}
await browser.close();
console.log("icons written");
