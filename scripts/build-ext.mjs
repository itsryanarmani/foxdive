// Builds the extension: extension/ + src/ → dist/extension/ (shared files),
// then dist/firefox/ and dist/chrome/ with their own manifest.json, and with
// --zip the two store archives. Not minified, so reviewers read the source
// as built; see PUBLISHING.md for the source archive.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { zipSync } from "fflate";
import { build } from "esbuild";

const root = join(dirname(new URL(import.meta.url).pathname), "..");
process.chdir(root);
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const base = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
if (base.version !== pkg.version) {
  console.error(`extension/manifest.json has version ${base.version}, package.json has ${pkg.version}. Make them equal.`);
  process.exit(1);
}

const out = "dist/extension";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// foxshield's Node-only HTML scanner pulls in linkedom; the extension scans live pages only.
const noLinkedom = {
  name: "no-linkedom",
  setup(b) {
    b.onResolve({ filter: /^linkedom$/ }, () => ({ path: "linkedom", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export function parseHTML() { throw new Error('linkedom is not in the extension'); }" }));
  },
};
const common = { bundle: true, logLevel: "warning", target: ["firefox140", "chrome116"], legalComments: "inline", plugins: [noLinkedom], external: ["./browser-model.js"], define: { "process.env.NODE_ENV": '"production"' } };
const t0 = Date.now();
await build({ ...common, entryPoints: ["extension/content.ts"], outfile: `${out}/content.js`, format: "iife" });
await build({ ...common, entryPoints: ["extension/background.ts", "extension/options.ts", "extension/voice.ts", "extension/approve.ts", "extension/offscreen.ts"], outdir: out, format: "esm" });
await build({ ...common, external: [], entryPoints: ["extension/browser-model.ts"], outfile: `${out}/browser-model.js`, format: "esm", loader: { ".wasm": "file" } });
for (const f of readdirSync("extension")) {
  if (/\.(html|css)$/.test(f)) cpSync(`extension/${f}`, `${out}/${f}`);
}
cpSync("extension/icons", `${out}/icons`, { recursive: true });
// ONNX Runtime WASM for the in-browser models: shipped, because MV3 allows no remote code.
mkdirSync(`${out}/ort`);
const ort = "node_modules/onnxruntime-web/dist";
for (const f of ["ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"]) cpSync(join(ort, f), join(out, "ort", f));
writeFileSync(`${out}/ort/NOTICE.txt`, "ONNX Runtime Web, unmodified, from the npm package onnxruntime-web. License: MIT. Source: https://github.com/microsoft/onnxruntime\n");

function manifestFor(browser) {
  const m = structuredClone(base);
  const extra = m[`__${browser}__`];
  delete m.__firefox__;
  delete m.__chrome__;
  return { ...m, ...extra };
}
for (const browser of ["firefox", "chrome"]) writeFileSync(`${out}/manifest.${browser}.json`, `${JSON.stringify(manifestFor(browser), null, 2)}\n`);
for (const browser of ["firefox", "chrome"]) {
  const m = manifestFor(browser);
  const dir = `dist/${browser}`;
  rmSync(dir, { recursive: true, force: true });
  cpSync(out, dir, { recursive: true });
  rmSync(`${dir}/manifest.firefox.json`);
  rmSync(`${dir}/manifest.chrome.json`);
  if (browser === "firefox") { rmSync(`${dir}/offscreen.html`); rmSync(`${dir}/offscreen.js`); }
  writeFileSync(`${dir}/manifest.json`, `${JSON.stringify(m, null, 2)}\n`);
}

const size = (p) => statSync(p).size;
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(`Built dist/firefox and dist/chrome (v${pkg.version}) in ${Date.now() - t0} ms.`);
console.log(`  content.js ${kb(size(`${out}/content.js`))}, background.js ${kb(size(`${out}/background.js`))}, browser-model.js ${kb(size(`${out}/browser-model.js`))} (lazy), ort/ ${kb(size(`${out}/ort/ort-wasm-simd-threaded.asyncify.wasm`))} (lazy)`);

if (process.argv.includes("--zip")) {
  for (const browser of ["firefox", "chrome"]) {
    const zip = join(root, `dist/foxdive-${browser}.zip`);
    rmSync(zip, { force: true });
    const files = {};
    const walk = (dir, prefix = "") => {
      for (const f of readdirSync(dir).sort()) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p, `${prefix}${f}/`);
        // A fixed time, so the same source gives the same archive.
        else files[`${prefix}${f}`] = [readFileSync(p), { mtime: new Date("2026-12-18T00:00:00Z"), level: 9 }];
      }
    };
    walk(`dist/${browser}`);
    writeFileSync(zip, zipSync(files));
    console.log(`  dist/foxdive-${browser}.zip ${kb(size(zip))}`);
  }
}

// The core for web pages (the web demo and the bench): one ES module.
await build({ ...common, external: [], entryPoints: ["src/index.ts"], outfile: "dist/web/foxdive.js", format: "esm" });
console.log(`  dist/web/foxdive.js ${kb(size("dist/web/foxdive.js"))} (mountFoxdive for pages)`);
