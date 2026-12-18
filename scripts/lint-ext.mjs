// addons-linter on the Firefox build. Fails on any error. Warnings are printed;
// the expected ones come from ONNX Runtime and transformers.js (the optional
// in-browser model, loaded only when the user picks it) and are listed in REPORT.md.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const bin = require.resolve("addons-linter/bin/addons-linter");
const r = spawnSync(process.execPath, [bin, "dist/firefox", "--output", "json"], { encoding: "utf8" });
const report = JSON.parse(r.stdout.slice(r.stdout.indexOf("{")));
for (const level of ["errors", "warnings", "notices"]) for (const m of report[level]) console.log(`${level.slice(0, -1).toUpperCase()} ${m.code} ${m.file ?? ""}${m.line ? `:${m.line}` : ""} ${m.message}`);
console.log(`addons-linter: ${report.summary.errors} errors, ${report.summary.warnings} warnings, ${report.summary.notices} notices`);
process.exitCode = report.summary.errors > 0 ? 1 : 0;
