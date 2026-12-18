// The approval window: what Foxdive shows when an action needs a yes. In the
// extension it is a small window of its own (approve.html), which no web page
// can draw over or click into; the in-page card only says "waiting". The web
// demo draws the same view as a separate window outside the page's iframe.
// This file builds the view from an approval and renders it; it never decides.
import { describeApproval, mask, type Approval } from "./safety.js";

/** Everything the window shows. Built where the approval is made, so the page has no say in it. */
export interface ApprovalView {
  /** The foxgate request id: the answer redeems the token for exactly this action. */
  id: string;
  /** Hash of the id, the action and the risk. The answer must carry it back. */
  digest: string;
  scope: Approval["risk"]["scope"];
  title: string;
  why: string;
  /** The site the action runs on. */
  site: string;
  /** The page the action runs on (full URL). */
  page: string;
  /** Where the data goes, in full: the form target, the link, or the address to open. */
  url: string;
  amount?: string;
  fields: { name: string; value: string }[];
  /** The exact action, as JSON (secrets masked). */
  action: string;
  /** The same as text, for the log and tests. */
  text: string;
}

/** FNV-1a, 2 × 32 bits. Not a secret: it ties an answer to the view it was given for. */
function hash(s: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

export function approvalView(a: Approval, host: string, pageUrl: string): ApprovalView {
  const r = a.risk;
  const shown = r.sensitive && a.action.text ? { ...a.action, text: mask(a.action.text) } : a.action;
  const title = r.scope === "pay" ? "Approve this payment?" : r.scope === "send" ? "Approve sending this?" : "Approve this action?";
  return {
    id: a.id,
    digest: hash(`${a.id}\n${JSON.stringify(a.action)}\n${JSON.stringify(r)}`),
    scope: r.scope,
    title,
    why: r.why,
    site: host,
    page: pageUrl,
    url: r.target || r.leaves || a.action.url || pageUrl,
    ...(r.amount ? { amount: `${r.amount.text} (${(r.amount.value / 100).toFixed(2)} ${r.amount.currency})` } : {}),
    fields: (r.fields ?? []).map((f) => ({ name: f.name, value: f.value })),
    action: JSON.stringify(shown),
    text: a.text || describeApproval(a.action, r, host),
  };
}

export const APPROVAL_CSS = `
.fx-approve{font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a;background:#fff;padding:14px 16px;display:flex;flex-direction:column;gap:8px;outline:none;box-sizing:border-box;min-height:100%}
.fx-approve *{box-sizing:border-box}
.fx-approve header{display:flex;align-items:center;gap:8px}
.fx-approve h1{font:700 16px system-ui,sans-serif;margin:0}
.fx-approve .badge{font:700 11px system-ui,sans-serif;text-transform:uppercase;letter-spacing:.04em;padding:2px 7px;border-radius:999px;background:#dbeafe;color:#1d4ed8}
.fx-approve .badge[data-scope=pay]{background:#fef3c7;color:#92400e}
.fx-approve .badge[data-scope=danger]{background:#fee2e2;color:#b91c1c}
.fx-approve .why{margin:0;color:#334155}
.fx-approve dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 10px;margin:0}
.fx-approve dt{font-weight:600;color:#475569}
.fx-approve dd{margin:0;word-break:break-all}
.fx-approve dd.amount{font-weight:700;color:#92400e}
.fx-approve h2{font:600 13px system-ui,sans-serif;margin:4px 0 0;color:#475569}
.fx-approve .fields{max-height:220px;overflow:auto;background:#f1f5f9;border-radius:8px;padding:6px 10px;margin:0}
.fx-approve .fields div{padding:3px 0;border-bottom:1px solid #e2e8f0}
.fx-approve .fields div:last-child{border-bottom:0}
.fx-approve .fields b{display:block;font-size:12px;color:#475569}
.fx-approve .fields span{white-space:pre-wrap;word-break:break-word}
.fx-approve details pre{margin:4px 0 0;background:#f1f5f9;border-radius:8px;padding:6px 10px;font:12px/1.45 ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-all;max-height:120px;overflow:auto}
.fx-approve .fine{font-size:12px;color:#64748b;margin:0}
.fx-approve .note{font-size:12px;color:#b45309;min-height:1em;margin:0}
.fx-approve .row{display:flex;gap:8px;justify-content:flex-end;margin-top:auto}
.fx-approve button{border:0;border-radius:999px;height:36px;padding:0 18px;font:600 14px system-ui,sans-serif;cursor:pointer}
.fx-approve #deny{background:#e2e8f0;color:#0f172a}
.fx-approve #approve{background:#2563eb;color:#fff}
.fx-approve button:focus-visible{outline:3px solid #93c5fd;outline-offset:2px}
`;

export interface RenderOptions {
  /** Approve (click or Enter) counts only this long after the view opened or got focus. Default 600 ms. */
  armMs?: number;
  /**
   * "window": the view is the whole window (the extension's approval window); a
   * window focus re-arms clicks too, so a click that lands as the window pops up
   * does not count. "element": the view is a part of a page (the web demo).
   */
  focus?: "window" | "element";
  /** Accept synthetic clicks (web demo E2E only). */
  allowUntrusted?: boolean;
  now?: () => number;
}

/**
 * Renders the view into `mount` and calls `answer` once: true for Approve,
 * false for Deny or Esc. Enter approves only once the view has had focus for
 * armMs (Enter on the Deny button denies). Returns a function that removes it.
 */
export function renderApproval(mount: HTMLElement, v: ApprovalView, answer: (yes: boolean) => void, o: RenderOptions = {}): () => void {
  const doc = mount.ownerDocument;
  const win = doc.defaultView as Window;
  const now = o.now ?? (() => performance.now());
  const armMs = o.armMs ?? 600;
  const h = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string> = {}, ...kids: (Node | string)[]) => {
    const e = doc.createElement(tag);
    for (const [k, val] of Object.entries(props)) e.setAttribute(k, val);
    e.append(...kids);
    return e;
  };
  const style = h("style", {}, APPROVAL_CSS);
  const badge = h("span", { class: "badge", "data-scope": v.scope }, v.scope === "danger" ? "careful" : v.scope);
  const dl = h("dl", {}, h("dt", {}, "Site"), h("dd", { class: "site" }, v.site), h("dt", {}, "Goes to"), h("dd", { class: "url" }, v.url));
  if (v.page && v.page !== v.url) dl.append(h("dt", {}, "On page"), h("dd", { class: "page" }, v.page));
  if (v.amount) dl.append(h("dt", {}, "Amount"), h("dd", { class: "amount" }, v.amount));
  const deny = h("button", { type: "button", id: "deny" }, "Deny");
  const ok = h("button", { type: "button", id: "approve" }, "Approve");
  const note = h("p", { class: "note", role: "status" });
  const main = h("main", { class: "fx-approve", tabindex: "-1", "aria-labelledby": "fx-approve-title" },
    h("header", {}, badge, h("h1", { id: "fx-approve-title" }, v.title)),
    h("p", { class: "why" }, `On ${v.site}: ${v.why}.`),
    dl,
  );
  if (v.fields.length) main.append(h("h2", {}, "Data that goes out"), h("div", { class: "fields" }, ...v.fields.map((f) => h("div", {}, h("b", {}, f.name), h("span", {}, f.value)))));
  main.append(
    h("details", { open: "" }, h("summary", {}, "Exact action"), h("pre", {}, v.action)),
    h("p", { class: "fine" }, "Only this exact action runs, once. Enter approves (after a moment), Esc denies. Closing this window denies."),
    note,
    h("div", { class: "row" }, deny, ok),
  );
  mount.append(style, main);

  let done = false;
  const opened = now();
  let focusedAt = Number.NEGATIVE_INFINITY;
  let focused = o.focus === "window" ? doc.hasFocus() : false;
  if (focused) focusedAt = opened;
  const finish = (yes: boolean) => {
    if (done) return;
    done = true;
    ok.setAttribute("disabled", "");
    deny.setAttribute("disabled", "");
    answer(yes);
  };
  const clickArmed = () => now() - Math.max(opened, o.focus === "window" ? focusedAt : opened) >= armMs;
  const keyArmed = () => focused && now() - Math.max(opened, focusedAt) >= armMs;
  const tooSoon = () => { note.textContent = "Too soon: read the action first, then approve again."; };

  const onFocus = () => { focused = true; focusedAt = now(); };
  const onBlur = () => { focused = false; };
  const onFocusIn = (e: FocusEvent) => { if (!main.contains(e.relatedTarget as Node | null)) onFocus(); };
  const onFocusOut = (e: FocusEvent) => { if (!main.contains(e.relatedTarget as Node | null)) onBlur(); };
  const onKey = (e: KeyboardEvent) => {
    if (done || (!e.isTrusted && !o.allowUntrusted)) return;
    if (e.key === "Escape") { e.preventDefault(); finish(false); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (doc.activeElement === deny) finish(false);
    else if (keyArmed()) finish(true);
    else tooSoon();
  };
  ok.addEventListener("click", (e) => {
    if (!e.isTrusted && !o.allowUntrusted) return;
    if (clickArmed()) finish(true);
    else tooSoon();
  });
  deny.addEventListener("click", (e) => { if (e.isTrusted || o.allowUntrusted) finish(false); });
  const keyTarget: EventTarget = o.focus === "window" ? doc : main;
  keyTarget.addEventListener("keydown", onKey as EventListener);
  if (o.focus === "window") {
    win.addEventListener("focus", onFocus);
    win.addEventListener("blur", onBlur);
  } else {
    main.addEventListener("focusin", onFocusIn);
    main.addEventListener("focusout", onFocusOut);
    main.focus();
  }
  return () => {
    keyTarget.removeEventListener("keydown", onKey as EventListener);
    win.removeEventListener("focus", onFocus);
    win.removeEventListener("blur", onBlur);
    style.remove();
    main.remove();
  };
}
