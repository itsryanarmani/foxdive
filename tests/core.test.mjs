// Fast unit tests for the parts that run without a page: the streaming
// parser, money parsing, the safety gate and the agent loop on a fake driver.
// Run after `npm run build` (they import dist/lib).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ActionStream, Agent, createSafety, parseMoney, pointTags, scriptedProvider, Speculator, toAction } from "../dist/lib/index.js";

test("actions come out the moment their JSON closes", () => {
  const s = new ActionStream();
  assert.deepEqual(s.push('{"tool":"click",'), []);
  const out = s.push('"ref":3}\n{"tool":"type","ref":4,"text":"a}b"');
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].action, { tool: "click", ref: 3 });
  const out2 = s.push("}");
  assert.equal(out2[0].action.text, "a}b");
});

test("fences, arrays, tool-call shapes and placeholders parse", () => {
  const s = new ActionStream();
  const got = [...s.push('```json\n[{"tool":"click","ref":"#5"},'), ...s.push(' {"name":"type","arguments":"{\\"ref\\":2,\\"text\\":\\"hi\\"}"}]\n```'), ...s.end()];
  const actions = got.filter((p) => p.kind === "action").map((p) => p.action);
  assert.deepEqual(actions, [{ tool: "click", ref: 5 }, { tool: "type", ref: 2, text: "hi" }]);
  const ph = new ActionStream().push('{"tool":"click","ref":N,"text":"Add Blue mug to cart"}');
  assert.deepEqual(ph[0].action, { tool: "click", name: "Add Blue mug to cart" });
  assert.equal(typeof toAction({ tool: "fly" }), "string");
  assert.deepEqual(new ActionStream().push('{"tool":"read","ref":15"}')[0].action, { tool: "read", ref: 15 });
});

test("pointing tags", () => {
  assert.deepEqual(pointTags("there [POINT:120,40:Save] and [POINT:#7:this one] [POINT:none]"), [
    { x: 120, y: 40, label: "Save" }, { ref: 7, label: "this one" }, { none: true, label: "" },
  ]);
});

test("money", () => {
  assert.deepEqual(parseMoney("Pay $1,234.50 now"), { value: 123450, currency: "USD", text: "$1,234.50" });
  assert.equal(parseMoney("Total: 12 EUR").value, 1200);
  assert.equal(parseMoney("no price"), undefined);
});

test("the gate: approval binds the action; the cap holds across payments", async () => {
  let asks = 0;
  const safety = createSafety({ capMinor: 2000, ask: async () => { asks++; return true; } });
  const pay = (v) => ({ scope: "pay", why: "pays", amount: { value: v, currency: "USD", text: `$${v / 100}` }, fingerprint: "button|submit|Pay|" });
  const a = { tool: "click", ref: 9 };
  const r1 = await safety.check(a, pay(1200), "shop.example");
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.action, a);
  const r2 = await safety.check(a, pay(1200), "shop.example");
  assert.equal(r2.ok, false);
  assert.match(r2.reason, /spending cap/);
  assert.equal(asks, 1);
  const no = createSafety({ ask: async () => false });
  const r3 = await no.check({ tool: "click", ref: 1 }, { scope: "send", why: "sends", fingerprint: "x" }, "mail.example");
  assert.equal(r3.ok, false);
});

function fakeDriver(log) {
  return {
    observe: async () => ({ obs: { kind: "full", text: "Elements:\n[1] button \"Go\"", snapshot: { els: [] } }, host: "x.test" }),
    classify: async () => ({ scope: "read", why: "a click" }),
    act: async (a) => { log.push(a); await new Promise((r) => setTimeout(r, 5)); return { ok: true, note: "ok" }; },
    navigate: async () => ({ ok: true, note: "nav", navigated: true }),
    tab: async () => ({ ok: true, note: "tab" }),
    fly: async () => {}, point: async () => null, annotate: async () => ({ ok: true, note: "" }),
    caption() {}, say() {}, setState() {}, approve: async () => true, ask: async () => "yes",
  };
}

test("the agent streams, batches and finishes", async () => {
  const log = [];
  const provider = scriptedProvider([[{ tool: "click", ref: 1 }, { tool: "click", ref: 1 }], [{ tool: "finish", summary: "done" }]], { chunk: 5 });
  const agent = new Agent({ provider, driver: fakeDriver(log) });
  const r = await agent.run("go");
  assert.equal(r.ok, true);
  assert.equal(log.length, 2);
  assert.equal(r.turns, 1);
  assert.ok(r.timings.firstActionMs < 100);
  assert.match(provider.prompts[1].at(-1).content, /click \[1\]: ok/);
});

test("a finish after a failed step in the same batch waits for the next turn", async () => {
  const d = fakeDriver([]);
  d.act = async () => ({ ok: false, note: "No element [5]." });
  const provider = scriptedProvider([[{ tool: "click", ref: 5 }, { tool: "finish", summary: "early" }], [{ tool: "finish", summary: "after a look" }]]);
  const r = await new Agent({ provider, driver: d }).run("go");
  assert.equal(r.summary, "after a look");
});

test("stop ends a run; pause holds it until resume", async () => {
  const provider = scriptedProvider([[{ tool: "wait", ms: 50 }, { tool: "click", ref: 1 }], [{ tool: "finish", summary: "ok" }]], { delayMs: 5 });
  const log = [];
  const agent = new Agent({ provider, driver: fakeDriver(log) });
  const p = agent.run("go");
  await new Promise((r) => setTimeout(r, 2));
  agent.pause("test");
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(agent.current, "paused");
  agent.resume();
  const r = await p;
  assert.equal(r.ok, true);
  const a2 = new Agent({ provider: scriptedProvider([[{ tool: "wait", ms: 1000 }]], { delayMs: 50 }), driver: fakeDriver([]) });
  const p2 = a2.run("go");
  setTimeout(() => a2.stop(), 10);
  assert.equal((await p2).state, "stopped");
});

test("Esc Esc: stop while paused ends the run and the loop keeps turning", async () => {
  const { Worker } = await import("node:worker_threads");
  const w = new Worker(new URL("./stop-paused.worker.mjs", import.meta.url));
  try {
    const msg = await Promise.race([
      new Promise((ok, fail) => { w.once("message", ok); w.once("error", fail); }),
      new Promise((_, fail) => setTimeout(() => fail(new Error("the agent hung after stop() while paused")), 3000)),
    ]);
    assert.equal(msg.state, "stopped");
  } finally {
    await w.terminate();
  }
});

test("voice: early run holds changes until the final words, and cancels on a change", async () => {
  const events = [];
  const runs = [];
  const sp = new Speculator({
    stableMs: 10,
    start: (goal) => { const h = { goal, held: false, released: false, stopped: false, holdChanges() { this.held = true; }, release() { this.released = true; }, stop() { this.stopped = true; } }; runs.push(h); return h; },
    onEvent: (e) => events.push(e.type),
  });
  sp.partial("add the blue mug");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(runs[0].held, true);
  assert.equal(sp.final("Add the blue mug."), "committed");
  assert.equal(runs[0].released, true);
  sp.partial("add the red mug");
  await new Promise((r) => setTimeout(r, 30));
  sp.partial("show me the pink one");
  assert.equal(runs[1].stopped, true);
  assert.deepEqual(events.slice(0, 3), ["start", "commit", "start"]);
});

test("memory: saved facts come back for a related goal; reset clears them", async () => {
  const { memoryMemories } = await import("../dist/lib/index.js");
  const m = memoryMemories();
  await m.remember("My shipping address is 1 Main St, Springfield.");
  await m.remember("I prefer the cheapest shipping option.");
  await m.remember("My cat is called Miso.");
  const got = await m.recall("fill in the shipping address at checkout", 2);
  assert.ok(got.some((t) => t.includes("1 Main St")));
  assert.equal((await m.list()).length, 3);
  await m.reset();
  assert.equal((await m.list()).length, 0);
});
