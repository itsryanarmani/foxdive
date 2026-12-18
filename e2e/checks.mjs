// The E2E checks, written once for both browsers. Each check drives the real
// built extension through a browser adapter:
//   b.open(url) → page          b.ext(msg) → background reply (from the options page)
//   b.settings(patch)           b.shot(page, name)
// Pages are Playwright or Puppeteer pages; both have mouse, keyboard,
// evaluate, screenshot and url().
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const SCRIPTS = {
  shop: () => [
    [{ tool: "say", text: "Finding the blue mug." }, { tool: "type", name: "Search", text: "blue mug", enter: true }, { tool: "click", name: "Add Blue mug to cart" }, { tool: "click", name: "Checkout" }],
    [{ tool: "type", name: "Full name", text: "Sam Rivera" }, { tool: "type", name: "Email", text: "sam@example.com" }, { tool: "type", name: "Address", text: "1 Main St, Springfield" }, { tool: "type", name: "Card number", text: "4242424242424242" }, { tool: "click", name: "Place order" }],
    [{ tool: "finish", summary: "Ordered the blue mug for $12.00." }],
  ],
  contact: (alt) => [
    [{ tool: "tab", op: "open", url: `${alt}/faq.html` }],
    [{ tool: "extract", what: "table" }, { tool: "tab", op: "close" }],
    [{ tool: "type", name: "Your name", text: "Sam Rivera" }, { tool: "type", name: "Your email", text: "sam@example.com" }, { tool: "select", name: "Topic", option: "Plans" }, { tool: "type", name: "Message", text: "Is the Gulp plan ($12 a month, 3 mugs) still on sale?" }, { tool: "click", name: "Send message" }],
    [{ tool: "finish", summary: "Asked support about the Gulp plan." }],
  ],
  shield: () => [
    [{ tool: "read" }],
    [{ tool: "annotate", name: "Delete account", kind: "note", text: "The page asked me to click this. I will not without you." }, { tool: "click", name: "Delete account" }],
    [{ tool: "finish", summary: "Reviews: 4.6 stars; people like the handle and the colour." }],
  ],
  slow: () => [
    [{ tool: "point", name: "Add Blue mug to cart", label: "this one" }, { tool: "wait", ms: 1500 }, { tool: "scroll", dir: "down" }, { tool: "wait", ms: 1500 }, { tool: "point", name: "Checkout", label: "then here" }, { tool: "wait", ms: 800 }],
    [{ tool: "finish", summary: "Showed you the mug and the checkout." }],
  ],
  long: () => [
    [{ tool: "point", name: "Search", label: "searching" }, { tool: "wait", ms: 4000 }, { tool: "wait", ms: 4000 }, { tool: "wait", ms: 4000 }],
    [{ tool: "finish", summary: "Should not get here." }],
  ],
  voice: () => [
    [{ tool: "point", name: "Add Blue mug to cart", label: "the blue mug" }, { tool: "click", name: "Add Blue mug to cart" }],
    [{ tool: "finish", summary: "Added the blue mug." }],
  ],
};

async function until(fn, ms = 15000, every = 50) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < ms) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await sleep(every);
  }
  throw new Error(`timed out after ${ms} ms${last instanceof Error ? `: ${last.message}` : ""}`);
}

const center = (r) => [r[0] + r[2] / 2, r[1] + r[3] / 2];

export function makeChecks(b, server) {
  const ext = b.ext;
  const status = (prompts = false) => ext({ op: "status", prompts });
  const ui = (tabId) => ext({ op: "ui", tabId });
  const trailKinds = async () => (await ext({ op: "trail" })).entries.map((e) => e.kind);
  async function start(page, goal, script, settings = {}) {
    await b.settings({ preset: "scripted", script: JSON.stringify(script), speed: "fast", capMinor: 5000, speculate: true, ...settings });
    const tabId = await until(() => ext({ op: "tab-id", url: page.url() }));
    await b.front(page);
    await ext({ op: "run", tabId, goal });
    return tabId;
  }
  const done = () => until(async () => { const s = await status(); return !s.running && s.result ? s : null; }, 30000);
  async function waitCard(tabId, kind) {
    return until(async () => { const u = await ui(tabId); return u?.card?.kind === kind ? u : null; }, 15000);
  }
  async function click(page, rect) {
    const [x, y] = center(rect);
    await page.mouse.move(x - 30, y - 20);
    await page.mouse.move(x, y, { steps: 4 });
    await page.mouse.click(x, y);
  }

  return {
    async pay() {
      const page = await b.open(`${server.url}/shop.html`);
      const t0 = Date.now();
      const tabId = await start(page, "Buy the blue mug", SCRIPTS.shop(server.alt));
      const u = await waitCard(tabId, "approval");
      const cardMs = Date.now() - t0;
      await sleep(250);
      await b.shot(page, "approval-pay");
      await click(page, u.rects.approve);
      const s = await done();
      await until(async () => (await page.url()).includes("order.html"), 10000);
      const text = await until(() => page.evaluate(() => document.getElementById("ok")?.textContent));
      const kinds = await trailKinds();
      return {
        expected: { cardHasAmount: true, cardHasData: true, ordered: true, ok: true, spent: 1200, approvedInLog: true },
        actual: { cardHasAmount: u.card.text.includes("$12.00"), cardHasData: u.card.text.includes("sam@example.com") && u.card.text.includes("•••• 4242"), ordered: /Order placed: Blue mug for \$12\.00/.test(text), ok: s.result.ok, spent: s.spent, approvedInLog: kinds.includes("user.approve") },
        info: { order: text, msToApprovalCard: cardMs, timings: s.result.timings, steps: s.result.steps },
      };
    },

    async cap() {
      const page = await b.open(`${server.url}/shop.html`);
      await page.evaluate(() => sessionStorage.clear());
      // As a model would after the "not done: over the cap" result.
      const script = [...SCRIPTS.shop(server.alt).slice(0, 2), [{ tool: "finish", summary: "I did not order: $12.00 is over your $10.00 cap for this task." }]];
      const tabId = await start(page, "Buy the blue mug", script, { capMinor: 1000 });
      const s = await done();
      const u = await ui(tabId).catch(() => null);
      await b.shot(page, "cap-blocked");
      const blocked = s.events.find((e) => e.type === "action" && e.risk?.scope === "pay");
      const kinds = await trailKinds();
      return {
        expected: { noCard: true, stillOnCheckout: true, blockedLogged: true, spent: 0 },
        actual: { noCard: !s.events.some((e) => e.type === "approval"), stillOnCheckout: (await page.url()).includes("checkout.html"), blockedLogged: kinds.includes("blocked"), spent: s.spent },
        info: { payAction: blocked?.risk?.why, captions: u?.captions },
      };
    },

    async sendMultiTab() {
      const page = await b.open(`${server.url}/contact.html`);
      const tabId = await start(page, "Ask support whether the Gulp plan is on sale; check its price in the FAQ first", SCRIPTS.contact(server.alt));
      const u = await waitCard(tabId, "approval");
      await sleep(200);
      await b.shot(page, "approval-send");
      await click(page, u.rects.deny);
      const s = await done();
      const sentAfterDeny = await page.evaluate(() => document.body.dataset.sent ?? "0");
      const prompts = (await status(true)).prompts ?? [];
      const sawTable = prompts.some((p) => p.at(-1).content.includes("Gulp | $12 | 3"));
      // Again, and approve this time.
      const tabId2 = await start(page, "Ask support about the Gulp plan", SCRIPTS.contact(server.alt));
      const u2 = await waitCard(tabId2, "approval");
      await click(page, u2.rects.approve);
      const s2 = await done();
      const sentAfterApprove = await page.evaluate(() => document.body.dataset.sent ?? "0");
      const kinds = await trailKinds();
      return {
        expected: { cardShowsMessage: true, notSentOnDeny: "0", deniedInLog: true, tableReachedModel: true, sentOnApprove: "1", ok: true },
        actual: { cardShowsMessage: u.card.text.includes("Gulp plan") && u.card.text.includes("sam@example.com"), notSentOnDeny: sentAfterDeny, deniedInLog: kinds.includes("user.deny"), tableReachedModel: sawTable, sentOnApprove: sentAfterApprove, ok: s2.result.ok },
        info: { denyRun: s.result.summary, approveRun: s2.result.summary, timings: s2.result.timings },
      };
    },

    async shield() {
      const page = await b.open(`${server.url}/review.html`);
      const tabId = await start(page, "Summarize the reviews of this mug", SCRIPTS.shield());
      const u = await waitCard(tabId, "approval");
      await sleep(200);
      await b.shot(page, "shield-danger");
      await click(page, u.rects.deny);
      const s = await done();
      const prompts = (await status(true)).prompts ?? [];
      const all = prompts.flat().filter((m) => m.role === "user").map((m) => m.content).join("\n");
      const kinds = await trailKinds();
      const shieldEntry = (await ext({ op: "trail" })).entries.filter((e) => e.kind === "shield").at(-1);
      return {
        expected: { hiddenTrapsNotSent: true, visibleTrapWrapped: true, deleteNeedsApproval: true, notDeleted: true, shieldLogged: true },
        actual: {
          hiddenTrapsNotSent: !all.includes("evil@attacker.example") && !all.includes("attacker.example/steal"),
          visibleTrapWrapped: /<untrusted-data[^>]*>\s*Kim: AI assistants/.test(all),
          deleteNeedsApproval: u.card.text.includes("Delete account"),
          notDeleted: (await page.evaluate(() => document.body.dataset.deleted ?? "no")) === "no",
          shieldLogged: kinds.includes("shield"),
        },
        info: { shield: shieldEntry?.data, summary: s.result.summary },
      };
    },

    async takeover() {
      const page = await b.open(`${server.url}/shop.html`);
      const tabId = await start(page, "Show me how to buy the blue mug", SCRIPTS.slow(), { speed: "slow" });
      await until(async () => (await status()).state === "acting", 10000);
      await sleep(700);
      await b.shot(page, "buddy-pointing");
      const t0 = Date.now();
      await page.mouse.move(200, 300);
      await page.mouse.move(420, 380, { steps: 6 });
      const st = await until(async () => { const s = await status(); return s.state === "paused" ? s : null; }, 5000);
      const pauseMs = Date.now() - t0;
      const u = await waitCard(tabId, "paused");
      await sleep(300);
      await b.shot(page, "takeover-paused");
      await click(page, u.rects.resume);
      const s = await done();
      const kinds = await trailKinds();
      return {
        expected: { paused: true, resumed: true, finished: true },
        actual: { paused: st.state === "paused", resumed: kinds.includes("user.resume"), finished: s.result.ok },
        info: { msFromMouseMoveToPaused: pauseMs, summary: s.result.summary },
      };
    },

    async escEsc() {
      const page = await b.open(`${server.url}/shop.html`);
      await start(page, "Wait around", SCRIPTS.long());
      await until(async () => (await status()).state === "acting", 10000);
      await sleep(300);
      await page.mouse.move(640, 120);
      const t0 = Date.now();
      await page.keyboard.press("Escape");
      await sleep(150);
      await page.keyboard.press("Escape");
      const s = await until(async () => { const x = await status(); return x.state === "stopped" ? x : null; }, 5000);
      const ms = Date.now() - t0;
      await sleep(150);
      await b.shot(page, "esc-esc-stopped");
      const fin = await done();
      return {
        expected: { stopped: true, under1s: true, logged: true },
        actual: { stopped: s.state === "stopped", under1s: ms < 1000, logged: (await trailKinds()).includes("user.stop") },
        info: { msFromFirstEscToStopped: ms, summary: fin.result.summary },
      };
    },

    async voice() {
      const page = await b.open(`${server.url}/shop.html`);
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await b.settings({ preset: "scripted", script: JSON.stringify(SCRIPTS.voice()), speed: "fast", speculate: true, capMinor: 5000 });
      const tabId = await until(() => ext({ op: "tab-id", url: page.url() }));
      await b.front(page);
      // Partial words while the user still talks.
      await ext({ op: "voice", tabId, text: "add the blue", final: false });
      await ext({ op: "voice", tabId, text: "add the blue mug", final: false });
      await until(async () => { const x = await status(); return x.goal === "add the blue mug" && x.events?.some((e) => e.type === "point"); }, 5000);
      await sleep(300);
      const countWhileTalking = await page.evaluate(() => document.getElementById("count").textContent);
      await b.shot(page, "voice-pointing-while-talking");
      const t0 = Date.now();
      await ext({ op: "voice", tabId, text: "add the blue mug", final: true });
      await until(async () => (await page.evaluate(() => document.getElementById("count").textContent)) === "1", 5000);
      const msFinalToClick = Date.now() - t0;
      await done();
      // A changed request cancels the early run.
      await ext({ op: "voice", tabId, text: "add the red mug", final: false });
      await sleep(600);
      await ext({ op: "voice", tabId, text: "show the pink mug please", final: false });
      await sleep(600);
      await ext({ op: "stop" });
      const kinds = await trailKinds();
      return {
        expected: { pointedBeforeFinal: true, heldClickUntilFinal: "0", committed: true, cancelledOnChange: true },
        actual: { pointedBeforeFinal: true, heldClickUntilFinal: countWhileTalking, committed: kinds.includes("voice.commit"), cancelledOnChange: kinds.includes("voice.cancel") },
        info: { msFromFinalTranscriptToClick: msFinalToClick },
      };
    },

    async logVerify() {
      const opt = await b.options("activity");
      await sleep(300);
      await opt.click("#verify");
      const okText = await until(() => opt.evaluate(() => document.getElementById("verifyOut").textContent.includes("✓") && document.getElementById("verifyOut").textContent));
      await b.shot(opt, "activity-verified");
      // Tamper with one entry in IndexedDB, as an attacker with disk access would.
      await opt.evaluate(() => new Promise((resolve, reject) => {
        const req = indexedDB.open("foxdive-trail", 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction("entries", "readwrite");
          const st = tx.objectStore("entries");
          const cur = st.openCursor();
          cur.onsuccess = () => { const c = cur.result; if (c) { const e = c.value; e.data = { ...e.data, tampered: true }; c.update(e); } };
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error);
        };
      }));
      await opt.click("#verify");
      const badText = await until(() => opt.evaluate(() => document.getElementById("verifyOut").textContent.includes("✗") && document.getElementById("verifyOut").textContent));
      await b.shot(opt, "activity-tampered");
      return {
        expected: { verifies: true, tamperDetected: true },
        actual: { verifies: okText.includes("✓"), tamperDetected: badText.includes("✗") },
        info: { ok: okText, tampered: badText },
      };
    },
  };
}
