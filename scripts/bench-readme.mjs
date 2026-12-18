// Writes the latency tables in README.md from artifacts/bench.json, between
// the <!-- bench:… --> markers. Numbers come only from the bench file.
import { readFileSync, writeFileSync } from "node:fs";

const b = JSON.parse(readFileSync("artifacts/bench.json", "utf8"));
const ms = (x) => (x === null || x === undefined ? "—" : `${x} ms`);
const core = ["| Page | Elements | Snapshot size | Full snapshot | Diff after a change | Unchanged page | Shield scan (full) | Type + settle |", "|---|---|---|---|---|---|---|---|"];
const names = { shop: "Shop (6 products)", checkout: "Checkout form", "inbox-400-rows": "Inbox, 400 rows (cap 250 elements)", "reviews-with-traps": "Reviews with 3 injection traps" };
for (const [k, v] of Object.entries(b.core)) core.push(`| ${names[k] ?? k} | ${v.elements} | ~${v.approxTokens} tokens | ${ms(v.snapshotMs.median)} (p95 ${ms(v.snapshotMs.p95)}) | ${ms(v.diffObserveMs.median)} | ${ms(v.unchangedObserveMs.median)} | ${ms(v.shieldScanMs.median)} | ${ms(v.typeWithSettleMs?.median)} |`);
const flow = (rows, model) => {
  const head = model
    ? ["| Model · goal | Success | First token | First action | Total | Steps | Denied approvals |", "|---|---|---|---|---|---|---|"]
    : ["| Task | Success | Windows | First action | Steps/s | Perceive per step | Act per step | Total |", "|---|---|---|---|---|---|---|---|"];
  const tag = model && b.models.carriedFrom ? ` *(${b.models.label}, run of ${String(b.models.carriedFrom).slice(0, 10)})*` : "";
  return [...head, ...rows.map((s) => model
    ? `| ${s.name}${tag} | ${s.success}/${s.runs} | ${ms(s.firstTokenMs.median)} | ${ms(s.firstActionMs.median)} | ${ms(s.totalMs.median)} | ${s.steps} | ${s.deniedApprovals} |`
    : `| ${s.name} | ${s.success}/${s.runs} | ${s.windows ?? "—"} | ${ms(s.firstActionMs.median)} | ${s.stepsPerSecond.median} | ${ms(s.perceiveMs.median)} | ${ms(s.actMs.median)} | ${ms(s.totalMs.median)} |`)];
};
const m = b.machine;
const meta = `Last run: **${b.date.slice(0, 16).replace("T", " ")} UTC**, on ${m.cpus} × ${m.cpu} (${m.memGB} GB, ${m.platform}, Node ${m.node}), ${b.browser}, headless. Medians.`;
let readme = readFileSync("README.md", "utf8");
const put = (key, text) => {
  const re = new RegExp(`<!-- bench:${key} -->[\\s\\S]*?<!-- /bench:${key} -->`);
  if (!re.test(readme)) throw new Error(`README has no bench:${key} markers`);
  readme = readme.replace(re, `<!-- bench:${key} -->\n${text}\n<!-- /bench:${key} -->`);
};
put("meta", meta);
put("core", core.join("\n"));
put("scripted", flow(b.scripted.summary, false).join("\n"));
put("models", b.models ? flow(b.models.summary, true).join("\n") : "No real model was configured for this run.");
writeFileSync("README.md", readme);
console.log("README latency tables updated from artifacts/bench.json");
