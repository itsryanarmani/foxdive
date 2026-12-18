// Runs in a worker for core.test.mjs: pause, then stop (what Esc Esc does).
// Before the fix, stop() left a resolved pause in place and the run loop spun
// forever on it, so the parent test needs a worker it can time out.
import { parentPort } from "node:worker_threads";
import { Agent, scriptedProvider } from "../dist/lib/index.js";

const driver = {
  observe: async () => ({ obs: { kind: "full", text: "Elements:\n[1] button \"Go\"", snapshot: { els: [] } }, host: "x.test" }),
  classify: async () => ({ scope: "read", why: "a click" }),
  act: async () => { await new Promise((r) => setTimeout(r, 5)); return { ok: true, note: "ok" }; },
  navigate: async () => ({ ok: true, note: "nav", navigated: true }),
  tab: async () => ({ ok: true, note: "tab" }),
  fly: async () => {}, point: async () => null, annotate: async () => ({ ok: true, note: "" }),
  caption() {}, say() {}, setState() {}, approve: async () => true, ask: async () => "yes",
};
const agent = new Agent({ provider: scriptedProvider([[{ tool: "click", ref: 1 }], [{ tool: "click", ref: 1 }], [{ tool: "finish", summary: "ok" }]], { delayMs: 20 }), driver });
const run = agent.run("go");
await new Promise((r) => setTimeout(r, 30));
agent.pause("You pressed Esc");
await new Promise((r) => setTimeout(r, 30));
agent.stop("You pressed Esc twice");
const r = await run;
// The event loop must still turn after the stop.
await new Promise((ok) => setTimeout(ok, 20));
parentPort.postMessage({ state: r.state });
