// The source archive for AMO review (the add-on is bundled with esbuild):
// every file git tracks, minus screenshots and artifacts, as dist/foxdive-source.zip.
// Reviewers build it with: npm ci && npm run build:ext  → dist/foxdive-firefox.zip
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { zipSync } from "fflate";

const files = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter((f) => f && !f.startsWith("artifacts/") && !f.startsWith("store/screenshots/"));
const entries = {};
for (const f of files) entries[f] = [readFileSync(f), { mtime: new Date("2026-12-18T00:00:00Z"), level: 9 }];
mkdirSync("dist", { recursive: true });
writeFileSync("dist/foxdive-source.zip", zipSync(entries));
console.log(`dist/foxdive-source.zip: ${files.length} files, ${(statSync("dist/foxdive-source.zip").size / 1024).toFixed(0)} KB`);
