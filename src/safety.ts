// Safety, in two halves.
// classify() runs in the page: it looks at the element an action touches and
// says what the action does (read, fill, send, pay, danger), with the money
// and the form data that would go out. The planner never sets this.
// createSafety() runs next to the agent loop: it asks foxgate. Sends, payments
// and dangerous clicks need an approval token that binds the exact action;
// payments also count against the spending cap of the task.
import { createFoxgate, type Action as GateAction, type Decision } from "foxgate";
import { risky } from "foxpaw";
import { fingerprint, pickOption, resolve } from "./actions.js";
import type { Perceiver } from "./snapshot.js";
import type { Action, Risk } from "./types.js";

const SEND_WORDS = /\b(send|submit|post|publish|reply|tweet|share|sign ?up|register|apply|book|reserve|confirm|save|comment|message|email|subscribe|invite|transfer|continue)\b/i;
const PAY_WORDS = /\b(pay|buy|purchase|place (?:your |my )?order|order now|complete (?:purchase|order|payment)|confirm (?:purchase|order|payment)|subscribe and pay|donate)\b/i;
const PERSONAL = /\b(e-?mail|phone|tel|mobile|name|address|street|city|zip|postal|birth|ssn|passport|card|cvc|cvv|iban|account|password|message|comment|note|body)\b/i;
const SECRET = /\b(password|passcode|card ?number|card|cc-?num|cvc|cvv|security code|iban|ssn|social security|pin)\b/i;
const MONEY = /(?:([$€£¥])\s?(\d{1,3}(?:[,\s]\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?))|(?:(\d+(?:[.,]\d{1,2})?)\s?(USD|EUR|GBP|CAD|AUD|€|\$))/;
const CURRENCY: Record<string, string> = { $: "USD", "€": "EUR", "£": "GBP", "¥": "JPY", USD: "USD", EUR: "EUR", GBP: "GBP", CAD: "CAD", AUD: "AUD" };

export function parseMoney(text: string): Risk["amount"] | undefined {
  const m = MONEY.exec(text);
  if (!m) return undefined;
  const sym = m[1] ?? m[4] ?? "$";
  const num = Number((m[2] ?? m[3] ?? "0").replace(/[,\s]/g, (c) => (c === "," && /,\d{1,2}$/.test(m[3] ?? "") ? "." : "")));
  if (!Number.isFinite(num)) return undefined;
  return { value: Math.round(num * 100), currency: CURRENCY[sym] ?? "USD", text: m[0] };
}

function labelOf(el: Element): string {
  const input = el as HTMLInputElement;
  return (el.getAttribute("aria-label") || (input.type === "submit" ? input.value : "") || (el as HTMLElement).innerText || input.value || "").replace(/\s+/g, " ").trim();
}

function formFields(form: HTMLFormElement): { name: string; value: string }[] {
  const out: { name: string; value: string }[] = [];
  for (const f of [...form.elements] as HTMLInputElement[]) {
    if (!f.name && !f.id) continue;
    if (/^(submit|button|reset|image|hidden)$/.test(f.type) || f.tagName === "BUTTON") continue;
    if ((f.type === "checkbox" || f.type === "radio") && !f.checked) continue;
    const label = (f.labels?.[0]?.innerText || f.getAttribute("aria-label") || f.name || f.id).replace(/\s+/g, " ").trim().slice(0, 40);
    let value = f.tagName === "SELECT" ? ((f as unknown as HTMLSelectElement).selectedOptions[0]?.text ?? "") : f.value;
    if (f.type === "password") value = value ? "•••• (hidden)" : "";
    else if (/card|cc-number/i.test(`${f.name} ${f.autocomplete}`) && value.length > 8) value = `•••• ${value.slice(-4)}`;
    if (value) out.push({ name: label, value });
  }
  return out;
}

/** The money a pay button spends: its own label first, then a total on the form or page. */
function amountFor(el: Element, form: HTMLFormElement | null): Risk["amount"] | undefined {
  const own = parseMoney(labelOf(el)) ?? parseMoney(el.getAttribute("data-amount") ?? "");
  if (own) return own;
  const scope = form ?? el.ownerDocument.body;
  const marked = scope.querySelector("[data-total],[data-amount],.total,#total,[class*=total i],[id*=total i]");
  if (marked) {
    const m = parseMoney(marked.getAttribute("data-total") ?? marked.getAttribute("data-amount") ?? (marked as HTMLElement).innerText);
    if (m) return m;
  }
  const text = (scope as HTMLElement).innerText ?? "";
  const line = text.split("\n").find((l) => /\btotal\b/i.test(l) && MONEY.test(l));
  return line ? parseMoney(line) : undefined;
}

const TEXTBOX = "textarea,[contenteditable]:not([contenteditable=false]),[role=textbox]";
const BUTTONISH = "button,[role=button],input[type=button],input[type=submit],input[type=image]";
const SEND_HINT = /\b(send|post|reply|submit)\b/i;
const isTextbox = (el: Element) => el.matches(TEXTBOX) || (el as HTMLElement).isContentEditable;
const textOf = (el: Element) => ("value" in el && typeof (el as HTMLTextAreaElement).value === "string" ? (el as HTMLTextAreaElement).value : (el as HTMLElement).innerText ?? "");

/** The message box an icon button sits next to: a textbox within three levels up. */
function composerBox(el: Element): Element | null {
  let n: Element | null = el.parentElement;
  for (let i = 0; n && i < 3; i++, n = n.parentElement) {
    const box = n.querySelector(TEXTBOX);
    if (box) return box;
  }
  return null;
}

/** The URL a click on `el` goes to, when it is on another origin than the page. */
function leavesTo(el: Element, form: HTMLFormElement | null, win: Window): string | undefined {
  const a = el.closest("a[href]") as HTMLAnchorElement | null;
  const raw = a ? a.href : form && ((el as HTMLButtonElement).type === "submit" || el.tagName === "INPUT") ? new URL((el as HTMLButtonElement).getAttribute("formaction") || form.getAttribute("action") || win.location.href, win.location.href).href : "";
  if (!/^https?:/i.test(raw)) return undefined;
  return new URL(raw).origin !== win.location.origin ? raw : undefined;
}

/** What an action does, from the page's point of view. Runs in the page. */
export function classify(doc: Document, p: Perceiver, a: Action): Risk {
  const win = doc.defaultView as Window & typeof globalThis;
  switch (a.tool) {
    case "scroll": case "hover": {
      // Looks only, but names the element so an approval (on another origin, see the agent) binds to it.
      if (a.tool === "scroll" && a.ref === undefined && !a.name) return { scope: "read", why: "looks only" };
      const t = resolve(p, a);
      return "error" in t ? { scope: "read", why: t.error } : { scope: "read", why: "looks only", fingerprint: fingerprint(t.el) };
    }
    case "navigate": case "tab": case "wait": case "extract": case "read":
    case "point": case "annotate": case "ask": case "say": case "finish":
      return { scope: "read", why: "looks only" };
    default: break;
  }
  let el: Element | null = null;
  if (a.tool === "press") {
    // After an approval the focus is on the card, so an approved press names its element by ref.
    const t = a.ref !== undefined ? resolve(p, a) : null;
    el = t && "el" in t ? t.el : doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
    if (!el) return { scope: "read", why: "a key press" };
    // Any key: bind it to the focused element, so an approved press (another origin, see the agent) lands there.
    if (!/^enter$/i.test(a.key ?? "Enter")) return { scope: "read", why: "a key press", fingerprint: fingerprint(el), ref: p.refOf(el) };
  } else {
    const t = resolve(p, a);
    if ("error" in t) return { scope: "read", why: t.error };
    el = t.el;
  }
  const fp = fingerprint(el);
  const bound = a.tool === "press" ? { ref: p.refOf(el) } : {};
  const label = labelOf(el);
  const input = el as HTMLInputElement;
  const form = (input.form ?? el.closest("form")) as HTMLFormElement | null;
  const isSubmitter =
    (el instanceof win.HTMLButtonElement && (el.type === "submit" || !el.getAttribute("type")) && !!form) ||
    (el instanceof win.HTMLInputElement && (input.type === "submit" || input.type === "image"));
  const entersForm = (a.tool === "press" || (a.tool === "type" && a.enter)) && !!form && el.tagName === "INPUT";
  const target = form ? new URL(form.getAttribute("action") || win.location.href, win.location.href).href : win.location.href;
  const leaves = a.tool === "click" || entersForm ? leavesTo(el, form, win) : undefined;
  const where = leaves ? { leaves } : {};

  const sensitive = input.type === "password" || /^cc-|one-time-code/.test(input.autocomplete ?? "") || SECRET.test(`${input.name ?? ""} ${input.id ?? ""} ${el.getAttribute("aria-label") ?? ""} ${input.labels?.[0]?.innerText ?? ""}`);
  const password = el instanceof win.HTMLInputElement && (input.type === "password" || /\b(current|new)-password\b/.test(input.autocomplete ?? ""));
  if (a.tool === "type" && !a.enter) return { scope: "fill", why: "types into a field", fingerprint: fp, ...(sensitive ? { sensitive } : {}), ...(password ? { password } : {}) };
  // Chat boxes send on Enter with no form: Enter in a textarea, contenteditable or textbox is a send.
  if ((a.tool === "press" || a.tool === "type") && isTextbox(el)) {
    const text = a.tool === "type" ? (a.text ?? "") : textOf(el);
    return { scope: "send", why: "presses Enter in a message box, which sends it", fields: [{ name: label.slice(0, 40) || "Message", value: text }], target, fingerprint: fp, ...bound };
  }
  if (a.tool === "select" && el instanceof win.HTMLSelectElement) {
    // The label of the option that would be picked, so the agent can check where it came from.
    const o = pickOption(el, a.option ?? a.text ?? "");
    return { scope: "fill", why: "changes a field", fingerprint: fp, ...(o ? { option: o.text.replace(/\s+/g, " ").trim() } : {}) };
  }
  if (a.tool === "select" || a.tool === "drag") return { scope: "fill", why: "changes a field", fingerprint: fp };

  // Money first: a pay button needs an approval and counts against the cap.
  // "Checkout" / "Proceed to checkout" only opens the checkout page, and a
  // plain link navigates; neither spends money by itself.
  const danger = risky(label);
  const toCheckout = /^(?:proceed to |go to |continue to )?check ?-?out\b/i.test(label) && !parseMoney(label);
  const isLink = el.tagName === "A" && /^https?:/i.test((el as HTMLAnchorElement).href) && !(el as HTMLAnchorElement).getAttribute("href")?.startsWith("#");
  if (!toCheckout && !isLink && (PAY_WORDS.test(label) || danger === "spend money" || el.closest("[data-foxdive-pay]"))) {
    return { scope: "pay", why: `“${label.slice(0, 50)}” spends money`, amount: amountFor(el, form), fields: form ? formFields(form) : [], target, fingerprint: fp, ...bound };
  }
  if (danger && danger !== "spend money" && !isLink) return { scope: "danger", why: `“${label.slice(0, 50)}” would ${danger}`, target, fingerprint: fp, ...bound };
  if (isSubmitter || entersForm) {
    const fields = form ? formFields(form) : [];
    const personal = fields.some((f) => PERSONAL.test(f.name)) || form?.querySelector("textarea,input[type=email],input[type=tel],input[type=password]") !== null;
    const post = (form?.method ?? "get").toLowerCase() === "post";
    const searchy = !personal && !post && (form?.getAttribute("role") === "search" || !!form?.querySelector("input[type=search]") || fields.length <= 1);
    if (!searchy) return { scope: "send", why: personal ? "sends a form with personal data" : "sends a form", fields, target, fingerprint: fp, ...bound, ...where };
    return { scope: "read", why: "a search", fingerprint: fp, ...bound, ...where };
  }
  // An icon button (no visible text) in a composer: next to a message box, or titled send / post / reply / submit.
  if (a.tool === "click" && el.matches(BUTTONISH) && !(el as HTMLElement).innerText?.trim() && !(el.tagName === "INPUT" && input.value)) {
    const box = composerBox(el);
    if (box || SEND_HINT.test(`${el.getAttribute("aria-label") ?? ""} ${el.getAttribute("title") ?? ""}`)) {
      return { scope: "send", why: "an icon button next to a message box; it likely sends it", fields: box ? [{ name: labelOf(box).slice(0, 40) || "Message", value: textOf(box) }] : [], target, fingerprint: fp, ...bound, ...where };
    }
  }
  if (a.tool === "click" && SEND_WORDS.test(label) && /^(send|post|publish|reply|tweet|share|comment|email|transfer|invite)\b/i.test(label)) {
    return { scope: "send", why: `“${label.slice(0, 50)}” sends something`, target, fingerprint: fp, ...bound, ...where };
  }
  return { scope: "read", why: a.tool === "press" ? "a key press" : "a click", fingerprint: fp, ...bound, ...where };
}

export interface Approval {
  id: string;
  text: string;
  action: Action;
  risk: Risk;
}

export interface SafetyOptions {
  /** Spending cap for the task, in minor units. Default 5000 (50.00). */
  capMinor?: number;
  currency?: string;
  /** Asks the user. Resolves true on approve. */
  ask: (a: Approval) => Promise<boolean>;
  onDecision?: (line: string) => void;
}

export interface Safety {
  /** Resolves with the exact action to run, or a reason to skip it. */
  check(a: Action, r: Risk, host: string): Promise<{ ok: true; action: Action } | { ok: false; reason: string }>;
  spent(): number;
}

const TOOL_FOR: Record<Risk["scope"], string> = { read: "look", fill: "fill", send: "send", pay: "pay", danger: "danger" };

/** The approval card text: what runs, where, with which data. */
/** Hides a secret, keeping the last 4 characters of a long one. */
export const mask = (t: string) => (t.length > 8 ? `•••• ${t.slice(-4)}` : "••••");

export function describeApproval(a: Action, r: Risk, host: string): string {
  const lines = [`${r.scope === "pay" ? "Pay" : r.scope === "send" ? "Send" : "Do"} on ${host}: ${r.why}.`];
  if (r.amount) lines.push(`Amount: ${r.amount.text} (${(r.amount.value / 100).toFixed(2)} ${r.amount.currency})`);
  if (r.target) lines.push(`Goes to: ${r.target}`);
  for (const f of r.fields ?? []) lines.push(`  ${f.name}: ${f.value}`);
  lines.push(`Action: ${JSON.stringify(r.sensitive && a.text ? { ...a, text: mask(a.text) } : a)}`);
  return lines.join("\n");
}

/**
 * One per task. Read and fill actions pass; send, pay and danger need a
 * human. foxgate signs a one-use token for the exact canonical action, and
 * redeem() gives back the action to run, so a changed action cannot pass.
 */
export function createSafety(opts: SafetyOptions): Safety {
  const cap = opts.capMinor ?? 5000;
  const currency = opts.currency ?? "USD";
  let spent = 0;
  const { gate, host } = createFoxgate({
    tools: {
      look: "read",
      fill: "fill",
      send: "submit",
      danger: "submit",
      pay: { scope: "pay", amount: (args) => ({ value: Number((args as { minor?: number }).minor ?? 0), currency: String((args as { currency?: string }).currency ?? currency) }) },
    },
    onDecision: (e) => opts.onDecision?.(`${e.kind}: ${e.decision.decision}${e.decision.decision === "deny" ? ` (${e.decision.reason})` : ""}`),
  });
  const granted = new Set<string>();

  async function grant(scope: Risk["scope"], domain: string) {
    const key = `${scope}@${domain}`;
    if (granted.has(key)) return;
    granted.add(key);
    if (scope === "read") await host.addGrant({ scope: "read", domains: [domain], tools: ["look"], approval: "never" });
    if (scope === "fill") await host.addGrant({ scope: "fill", domains: [domain], tools: ["fill"], approval: "never" });
    if (scope === "send") await host.addGrant({ scope: "submit", domains: [domain], tools: ["send"], approval: "always" });
    if (scope === "danger") await host.addGrant({ scope: "submit", domains: [domain], tools: ["danger"], approval: "always" });
    if (scope === "pay") await host.addGrant({ scope: "pay", domains: [domain], tools: ["pay"], approval: "always", spendCap: { value: Math.max(0, cap - spent), currency } });
  }

  return {
    spent: () => spent,
    async check(a, r, rawHost) {
      const domain = (rawHost || "localhost").toLowerCase();
      if (r.scope === "pay") {
        if (!r.amount) return { ok: false, reason: "I can't see the price of this payment on the page, so I won't pay. Do it yourself, or tell me the amount." };
        if (r.amount.currency !== currency) return { ok: false, reason: `The payment is in ${r.amount.currency}; your cap is in ${currency}.` };
        if (spent + r.amount.value > cap) return { ok: false, reason: `Paying ${r.amount.text} would pass the spending cap of ${(cap / 100).toFixed(2)} ${currency} for this task (spent ${(spent / 100).toFixed(2)}).` };
      }
      await grant(r.scope, domain);
      const args: Record<string, unknown> = { action: JSON.parse(JSON.stringify(a)), fingerprint: r.fingerprint ?? "", fields: r.fields ?? [] };
      if (r.amount) { args.minor = r.amount.value; args.currency = r.amount.currency; }
      const gateAction: GateAction = { tool: TOOL_FOR[r.scope], args, domain, scope: r.scope === "send" || r.scope === "danger" ? "submit" : r.scope === "pay" ? "pay" : r.scope };
      let d: Decision = await gate.check(gateAction);
      if (d.decision === "ask") {
        const id = d.requestId;
        const text = describeApproval(a, r, domain);
        const yes = await opts.ask({ id, text, action: a, risk: r });
        if (!yes) {
          await host.reject(id).catch(() => undefined);
          return { ok: false, reason: "You said no, so I did not do it." };
        }
        const token = await host.approve(id);
        d = await gate.redeem(token, gateAction);
      }
      if (d.decision !== "allow") return { ok: false, reason: d.decision === "deny" ? `Blocked: ${d.message}` : "Blocked." };
      if (r.amount && r.scope === "pay") spent += r.amount.value;
      // Run the action foxgate approved, not our own copy.
      return { ok: true, action: (d.action.args as { action: Action }).action };
    },
  };
}
