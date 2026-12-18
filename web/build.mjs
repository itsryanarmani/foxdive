// Builds the web demo: web/src (the demo chrome) + src/ (the real Foxdive core:
// agent loop, overlay, perception, shield, foxgate, foxtrail, foxmemory) →
// web/app/app.js, one classic script, because browsers do not load module
// scripts from file://. The three sites are inlined as strings. Fonts and
// icons are copied next to the pages that use them (Firefox loads file://
// fonts only from the same folder or below).
import { cpSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const web = dirname(fileURLToPath(import.meta.url));
const root = join(web, "..");
const t0 = Date.now();

await build({
  entryPoints: [join(web, "src/main.ts")],
  outfile: join(web, "app/app.js"),
  bundle: true,
  format: "iife",
  target: ["firefox128", "chrome116", "safari16"],
  loader: { ".html": "text" },
  alias: { linkedom: join(web, "shims/linkedom.js") },
  define: { "process.env.NODE_ENV": '"production"' },
  legalComments: "inline",
  logLevel: "warning",
  absWorkingDir: root,
});

for (const dir of ["app/fonts", "fonts"]) mkdirSync(join(web, dir), { recursive: true });
cpSync(join(web, "fonts"), join(web, "app/fonts"), { recursive: true });
for (const n of [32, 48]) cpSync(join(root, `extension/icons/icon-${n}.png`), join(web, `app/icon-${n}.png`));
cpSync(join(root, "extension/icons/icon-48.png"), join(web, "icon-48.png"));

const kb = (p) => `${(statSync(p).size / 1024).toFixed(1)} KB`;
console.log(`Built web/app/app.js (${kb(join(web, "app/app.js"))}) in ${Date.now() - t0} ms.`);
