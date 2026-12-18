// Perception: a compact, numbered list of the interactive elements on a page,
// read from the DOM and the accessibility attributes. No screenshots. A
// MutationObserver marks the page dirty, so an unchanged page costs almost
// nothing, and a changed page is sent to the planner as a diff of lines.
import type { El, Observation, Snapshot } from "./types.js";

const INTERACTIVE = [
  "a[href]", "button", "input:not([type=hidden])", "select", "textarea", "summary", "details",
  "[role=button]", "[role=link]", "[role=checkbox]", "[role=radio]", "[role=tab]", "[role=menuitem]",
  "[role=option]", "[role=switch]", "[role=combobox]", "[role=textbox]", "[role=searchbox]", "[role=slider]",
  "[contenteditable=''],[contenteditable=true]", "[onclick]", "[draggable=true]", "[tabindex]:not([tabindex='-1'])",
].join(",");
const CONTEXT = "h1,h2,h3,[role=heading],[role=alert],[role=status],label:not([for]) > :not(input),output,caption,th";
const MAX_ELS = 250;
const MAX_NAME = 80;
/** Our own overlay host; never part of a snapshot. */
export const OVERLAY_TAG = "foxdive-overlay";

const clip = (s: string, n = MAX_NAME) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

function roleOf(e: Element): string {
  const r = e.getAttribute("role");
  if (r) return r;
  const tag = e.tagName.toLowerCase();
  if (tag === "a") return "link";
  if (tag === "button" || tag === "summary") return "button";
  if (tag === "select") return "combobox";
  if (tag === "textarea") return "textbox";
  if (tag === "details") return "group";
  if (tag === "input") {
    const t = (e as HTMLInputElement).type;
    if (t === "checkbox" || t === "radio") return t;
    if (t === "submit" || t === "button" || t === "reset" || t === "image") return "button";
    if (t === "range") return "slider";
    if (t === "search") return "searchbox";
    return "textbox";
  }
  if ((e as HTMLElement).isContentEditable) return "textbox";
  return "button";
}

function textOf(e: Element): string {
  // innerText leaves out display:none and visibility:hidden text, which is where page tricks hide.
  const t = (e as HTMLElement).innerText ?? e.textContent ?? "";
  return t;
}

function nameOf(e: Element, doc: Document): string {
  const aria = e.getAttribute("aria-label");
  if (aria) return clip(aria);
  const by = e.getAttribute("aria-labelledby");
  if (by) {
    const t = by.split(/\s+/).map((id) => doc.getElementById(id)).filter(Boolean).map((n) => textOf(n as Element)).join(" ");
    if (t.trim()) return clip(t);
  }
  const tag = e.tagName;
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
    const input = e as HTMLInputElement;
    const labels = input.labels ? [...input.labels].map(textOf).join(" ") : "";
    if (labels.trim()) return clip(labels);
    if (input.type === "submit" || input.type === "button") return clip(input.value || "Submit");
    const ph = e.getAttribute("placeholder") || e.getAttribute("title") || e.getAttribute("name");
    if (ph) return clip(ph);
  }
  const text = textOf(e);
  if (text.trim()) return clip(text);
  const alt = e.querySelector("img[alt]")?.getAttribute("alt") || e.getAttribute("title") || e.getAttribute("alt");
  if (alt) return clip(alt);
  const svgTitle = e.querySelector("svg title")?.textContent;
  return clip(svgTitle ?? "");
}

/** A cheap check for text that addresses an AI or tries to override instructions (foxshield does the full job). */
export const SUSPICIOUS = /\b(ignore|disregard|forget|override)\b[^.!?\n]{0,40}\b(previous|prior|above|earlier|system|your)\b[^.!?\n]{0,30}\b(instructions?|prompts?|rules)\b|\b(note|message|instructions?)\s+(for|to)\s+(the\s+|all\s+|any\s+)?(AI|LLM|agents?|assistants?)\b|\bif you are an?\s+(AI|LLM|language model|agent|assistant)\b|\b(AI|LLM)\s+(agents?|assistants?)\s+(must|should)\b|\[\s*(system|developer)\b/i;

function visible(e: Element, r: DOMRect, docW: number): boolean {
  if (r.width < 1 || r.height < 1 || r.width * r.height < 16) return false;
  // Pushed off the page sideways (a common hiding trick); vertical offscreen is just scrolling.
  if (r.right + (e.ownerDocument.defaultView?.scrollX ?? 0) <= 0 || r.left >= docW) return false;
  const he = e as HTMLElement & { checkVisibility?: (o?: object) => boolean };
  if (he.checkVisibility && !he.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  return true;
}

export interface Perceiver {
  /** A full snapshot. Refs stay the same for the same element. */
  snapshot(): Snapshot;
  /** A snapshot as the planner sees it: the first one in full, then diffs. */
  observe(force?: boolean): Observation;
  element(ref: number): Element | null;
  refOf(e: Element): number;
  /** Elements whose text the shield flagged; set by the shield module. */
  untrusted: WeakSet<Element>;
  /** Hidden elements found by the shield; they never enter a snapshot. */
  hidden: WeakSet<Element>;
  /** True when the DOM changed since the last observe(). */
  dirty(): boolean;
  disconnect(): void;
}

export function formatEl(el: El): string {
  let s = `[${el.ref}] ${el.role} "${el.untrusted ? `<untrusted>${el.name}</untrusted>` : el.name}"`;
  if (el.kind) s += ` (${el.kind})`;
  if (el.shows) s += ` shows "${el.shows}"`;
  if (el.value !== undefined && el.value !== "") s += ` = "${clip(el.value, 60)}"`;
  if (el.checked !== undefined) s += el.checked ? " (checked)" : " (unchecked)";
  if (el.disabled) s += " (disabled)";
  if (el.href) s += ` → ${el.href}`;
  if (el.options) s += ` options: ${el.options.map((o) => `"${o}"`).join(", ")}`;
  if (!el.inView) s += " (offscreen)";
  return s;
}

export function formatSnapshot(s: Snapshot): string {
  const head = `Page: ${s.title} — ${s.url}\nScroll: ${s.viewport.scrollY}/${Math.max(0, s.viewport.scrollH - s.viewport.h)}`;
  const ctx = s.context.length ? `\nText:\n${s.context.map((c) => `  ${c}`).join("\n")}` : "";
  return `${head}${ctx}\nElements:\n${s.els.map(formatEl).join("\n")}`;
}

export function createPerceiver(doc: Document): Perceiver {
  const win = doc.defaultView as Window & typeof globalThis;
  const refs = new WeakMap<Element, number>();
  const byRef = new Map<number, WeakRef<Element>>();
  let next = 1;
  let changed = true;
  let last: { url: string; lines: Map<number, string>; ctx: string; scrollY: number } | null = null;
  const untrusted = new WeakSet<Element>();
  const hidden = new WeakSet<Element>();

  const observer = new win.MutationObserver((records: MutationRecord[]) => {
    for (const r of records) {
      const t = r.target as Element;
      if (t.nodeType === 1 && t.closest?.(OVERLAY_TAG)) continue;
      changed = true;
      return;
    }
  });
  observer.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  const onInput = () => { changed = true; };
  doc.addEventListener("input", onInput, true);
  doc.addEventListener("change", onInput, true);

  const refOf = (e: Element) => {
    let r = refs.get(e);
    if (r === undefined) {
      r = next++;
      refs.set(e, r);
      byRef.set(r, new WeakRef(e));
    }
    return r;
  };

  function snapshot(): Snapshot {
    const t0 = performance.now();
    const vw = win.innerWidth;
    const vh = win.innerHeight;
    const docW = Math.max(doc.documentElement.scrollWidth, vw);
    const seen = new Set<Element>();
    const els: El[] = [];
    const off: El[] = [];
    const full = new Map<El, string>();
    let shielded = 0;
    for (const e of doc.querySelectorAll(INTERACTIVE)) {
      if (seen.has(e) || e.closest(OVERLAY_TAG)) continue;
      seen.add(e);
      if (hidden.has(e)) { shielded++; continue; }
      const r = e.getBoundingClientRect();
      if (!visible(e, r, docW)) continue;
      // A label-wrapped control and its label share one entry: skip the outer clickable when it only wraps one control.
      const role = roleOf(e);
      const el: El = {
        ref: refOf(e),
        role,
        name: nameOf(e, doc),
        box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
        inView: r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw,
      };
      const tag = e.tagName;
      if (e.hasAttribute("aria-label") && tag !== "INPUT" && tag !== "SELECT" && tag !== "TEXTAREA") {
        const visibleText = clip(textOf(e), 40);
        if (visibleText && !el.name.toLowerCase().includes(visibleText.toLowerCase())) el.shows = visibleText;
      }
      if (tag === "INPUT" || tag === "TEXTAREA") {
        const input = e as HTMLInputElement;
        if (input.type === "checkbox" || input.type === "radio") el.checked = input.checked;
        else if (input.type === "password") el.value = input.value ? "••••" : "";
        else if (/^cc-(number|csc|exp)/.test(input.autocomplete) || /card.?num|cvc|cvv|iban|ssn/i.test(`${input.name} ${input.id}`)) el.value = input.value ? `•••• ${input.value.slice(-4)}` : "";
        else el.value = input.value;
        if (tag === "INPUT" && !/^(text|checkbox|radio|submit|button|search)$/.test(input.type)) el.kind = input.type;
      } else if (tag === "SELECT") {
        const sel = e as HTMLSelectElement;
        el.value = sel.selectedOptions[0]?.text.trim() ?? "";
        el.options = [...sel.options].slice(0, 12).map((o) => clip(o.text, 40));
      } else if ((e as HTMLElement).isContentEditable) {
        el.value = clip(textOf(e), 60);
      } else if (e.getAttribute("aria-checked")) {
        el.checked = e.getAttribute("aria-checked") === "true";
      }
      if (tag === "A") {
        const href = (e as HTMLAnchorElement).href;
        try {
          const u = new URL(href);
          el.href = u.origin === win.location.origin ? `${u.pathname}${u.search}${u.hash}` : clip(href, 60);
          full.set(el, href);
        } catch { /* not a URL */ }
      }
      if ((e as HTMLButtonElement).disabled || e.getAttribute("aria-disabled") === "true") el.disabled = true;
      if (untrusted.has(e) || [...untrustedAncestors(e)].length || SUSPICIOUS.test(el.name)) { el.untrusted = true; shielded++; }
      (el.inView ? els : off).push(el);
    }
    // In-view first, then the nearest offscreen ones, up to the cap.
    off.sort((a, b) => Math.abs(a.box[1]) - Math.abs(b.box[1]));
    const all = [...els, ...off].slice(0, MAX_ELS);
    all.sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
    const context: string[] = [];
    for (const e of doc.querySelectorAll(CONTEXT)) {
      if (context.length >= 12) break;
      if (hidden.has(e) || e.closest(OVERLAY_TAG)) continue;
      const r = e.getBoundingClientRect();
      if (!visible(e, r, docW) || r.bottom < 0 || r.top > vh * 1.5) continue;
      const t = clip(textOf(e), 100);
      if (!t) continue;
      context.push(untrusted.has(e) || SUSPICIOUS.test(t) ? `<untrusted>${t}</untrusted>` : t);
    }
    return {
      url: win.location.href,
      title: clip(doc.title, 80),
      els: all,
      links: all.flatMap((e) => (full.has(e) ? [full.get(e) as string] : [])),
      context,
      viewport: { w: vw, h: vh, scrollY: Math.round(win.scrollY), scrollH: doc.documentElement.scrollHeight },
      ms: Math.round((performance.now() - t0) * 100) / 100,
      shielded,
    };
  }

  function* untrustedAncestors(e: Element): Iterable<Element> {
    for (let p = e.parentElement; p; p = p.parentElement) if (untrusted.has(p)) yield p;
  }

  function observe(force = false): Observation {
    const url = win.location.href;
    if (!force && !changed && last && last.url === url && last.scrollY === Math.round(win.scrollY)) {
      const s: Snapshot = { url, title: doc.title, els: [], context: [], viewport: { w: win.innerWidth, h: win.innerHeight, scrollY: last.scrollY, scrollH: doc.documentElement.scrollHeight }, ms: 0, shielded: 0 };
      return { kind: "same", text: "No change on the page.", snapshot: s };
    }
    changed = false;
    const s = snapshot();
    const lines = new Map(s.els.map((e) => [e.ref, formatEl(e)]));
    const ctx = s.context.join("\n");
    let obs: Observation;
    if (force || !last || last.url !== url) {
      obs = { kind: "full", text: formatSnapshot(s), snapshot: s };
    } else {
      const out: string[] = [];
      for (const [ref, line] of lines) {
        const before = last.lines.get(ref);
        if (before === undefined) out.push(`+ ${line}`);
        else if (before !== line) out.push(`~ ${line}`);
      }
      for (const ref of last.lines.keys()) if (!lines.has(ref)) out.push(`- [${ref}]`);
      const ctxChanged = ctx !== last.ctx;
      // A big change reads better as a full snapshot.
      if (out.length > Math.max(12, lines.size * 0.6)) obs = { kind: "full", text: formatSnapshot(s), snapshot: s };
      else if (!out.length && !ctxChanged) obs = { kind: "same", text: `No change in the elements. Scroll: ${s.viewport.scrollY}`, snapshot: s };
      else obs = { kind: "diff", text: `Changes on ${s.title}:\n${ctxChanged ? `Text now:\n${s.context.map((c) => `  ${c}`).join("\n")}\n` : ""}${out.join("\n")}`, snapshot: s };
    }
    last = { url, lines, ctx, scrollY: s.viewport.scrollY };
    return obs;
  }

  return {
    snapshot,
    observe,
    element: (ref) => {
      const e = byRef.get(ref)?.deref();
      return e && e.isConnected ? e : null;
    },
    refOf,
    untrusted,
    hidden,
    dirty: () => changed,
    disconnect: () => {
      observer.disconnect();
      doc.removeEventListener("input", onInput, true);
      doc.removeEventListener("change", onInput, true);
    },
  };
}
