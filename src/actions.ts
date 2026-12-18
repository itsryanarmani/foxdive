// Actions on a page: click, type, press, select, scroll, hover, drag, wait,
// extract and read. They run in the page (content script or the web demo),
// on the element a snapshot numbered. Events are synthetic (isTrusted is
// false); that is what lets the takeover detector tell the user's own mouse
// and keys from the agent's.
import { createPerceiver, type Perceiver } from "./snapshot.js";
import type { Action, ActionResult, El } from "./types.js";

const TEXT_ROLES = /^(textbox|searchbox|combobox)/;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Finds the element for an action: by ref, else by visible name. */
export function resolve(p: Perceiver, a: Action): { el: Element; info?: El } | { error: string; stale?: boolean } {
  if (a.ref !== undefined) {
    const el = p.element(a.ref);
    return el ? { el } : { error: `There is no element [${a.ref}] on the page now.`, stale: true };
  }
  if (!a.name) return { error: "The action needs a ref or a name." };
  const want = a.name.toLowerCase().trim();
  const snap = p.snapshot();
  const wantsText = a.tool === "type";
  const wantsSelect = a.tool === "select";
  const score = (e: El) => {
    const n = e.name.toLowerCase();
    let s = n === want ? 3 : n.startsWith(want) ? 2 : n.includes(want) ? 1 : 0;
    if (!s) return 0;
    if (wantsText && TEXT_ROLES.test(e.role)) s += 2;
    if (wantsSelect && e.role === "combobox") s += 2;
    if (!wantsText && !wantsSelect && /button|link/.test(e.role)) s += 1;
    if (e.inView) s += 0.5;
    return s;
  };
  let best: El | undefined;
  let bestScore = 0;
  for (const e of snap.els) {
    const s = score(e);
    if (s > bestScore) { best = e; bestScore = s; }
  }
  if (!best) return { error: `No element named "${a.name}" on the page.` };
  const el = p.element(best.ref);
  return el ? { el, info: best } : { error: `The element "${a.name}" went away.`, stale: true };
}

/** A short stable description of an element, bound into approvals. */
/** The <option> a select action picks: exact label or value first, then the first label that contains it. Classify and act share this. */
export function pickOption(el: HTMLSelectElement, want: string): HTMLOptionElement | undefined {
  const w = want.toLowerCase().trim();
  const opts = [...el.options];
  return opts.find((x) => x.text.trim().toLowerCase() === w || x.value.toLowerCase() === w) ?? opts.find((x) => x.text.toLowerCase().includes(w));
}

export function fingerprint(el: Element): string {
  const form = (el as HTMLButtonElement).form ?? el.closest("form");
  const name = (el.getAttribute("aria-label") || (el as HTMLElement).innerText || (el as HTMLInputElement).value || "").replace(/\s+/g, " ").trim().slice(0, 60);
  return [el.tagName.toLowerCase(), el.getAttribute("type") ?? "", name, form?.getAttribute("action") ?? ""].join("|");
}

function center(el: Element) {
  const r = el.getBoundingClientRect();
  return { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
}

function mouse(el: Element, type: string, extra: MouseEventInit = {}) {
  const win = el.ownerDocument.defaultView as Window & typeof globalThis;
  const init = { bubbles: true, cancelable: true, composed: true, view: win, ...center(el), ...extra };
  const Ctor = type.startsWith("pointer") ? win.PointerEvent ?? win.MouseEvent : win.MouseEvent;
  el.dispatchEvent(new Ctor(type, type.startsWith("pointer") ? { pointerId: 1, pointerType: "mouse", isPrimary: true, ...init } : init));
}

function ensureInView(el: Element) {
  const r = el.getBoundingClientRect();
  const win = el.ownerDocument.defaultView as Window;
  if (r.top < 0 || r.bottom > win.innerHeight || r.left < 0 || r.right > win.innerWidth) el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" as ScrollBehavior });
}

function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const win = el.ownerDocument.defaultView as Window & typeof globalThis;
  const proto = el instanceof win.HTMLTextAreaElement ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
  // The native setter, so React and other frameworks see the change.
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
}

/** Waits until the DOM has been quiet for `quiet` ms, at most `max` ms. Resolves true if the page started to unload. */
export function settle(doc: Document, quiet = 60, max = 600): Promise<boolean> {
  const win = doc.defaultView as Window & typeof globalThis;
  return new Promise((done) => {
    let left = false;
    let timer = setTimeout(finish, quiet);
    const hard = setTimeout(finish, max);
    const obs = new win.MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(finish, quiet);
    });
    const unload = () => { left = true; finish(); };
    obs.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    win.addEventListener("pagehide", unload);
    win.addEventListener("beforeunload", unload);
    function finish() {
      clearTimeout(timer);
      clearTimeout(hard);
      obs.disconnect();
      win.removeEventListener("pagehide", unload);
      win.removeEventListener("beforeunload", unload);
      done(left);
    }
  });
}

const KEYS: Record<string, { key: string; code: string; keyCode: number }> = {
  enter: { key: "Enter", code: "Enter", keyCode: 13 },
  tab: { key: "Tab", code: "Tab", keyCode: 9 },
  escape: { key: "Escape", code: "Escape", keyCode: 27 },
  esc: { key: "Escape", code: "Escape", keyCode: 27 },
  backspace: { key: "Backspace", code: "Backspace", keyCode: 8 },
  arrowdown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
  arrowup: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
  arrowleft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 },
  arrowright: { key: "ArrowRight", code: "ArrowRight", keyCode: 39 },
  space: { key: " ", code: "Space", keyCode: 32 },
  pagedown: { key: "PageDown", code: "PageDown", keyCode: 34 },
  pageup: { key: "PageUp", code: "PageUp", keyCode: 33 },
};

function key(target: Element, name: string) {
  const win = target.ownerDocument.defaultView as Window & typeof globalThis;
  const k = KEYS[name.toLowerCase().replace(/\s+/g, "")] ?? { key: name, code: name.length === 1 ? `Key${name.toUpperCase()}` : name, keyCode: name.toUpperCase().charCodeAt(0) };
  const init = { ...k, bubbles: true, cancelable: true, composed: true, which: k.keyCode };
  const go = target.dispatchEvent(new win.KeyboardEvent("keydown", init));
  if (k.key.length === 1) target.dispatchEvent(new win.KeyboardEvent("keypress", init));
  target.dispatchEvent(new win.KeyboardEvent("keyup", init));
  return { go, k };
}

/** Visible text of an element, as rows for tables. */
export function readTable(t: HTMLTableElement): string {
  return [...t.rows].map((r) => [...r.cells].map((c) => c.innerText.replace(/\s+/g, " ").trim().replace(/\|/g, "\\|")).join(" | ")).join("\n");
}

export interface ActOptions {
  /** Turns page text into text that is safe for the model (the shield). */
  clean?: (root: Element) => string;
  /** Settle limits, ms. */
  settleMax?: number;
}

/** Runs one page action. Navigation, tabs, pointing and asking are not page actions. */
export async function act(doc: Document, p: Perceiver, a: Action, opts: ActOptions = {}): Promise<ActionResult> {
  const win = doc.defaultView as Window & typeof globalThis;
  const urlBefore = win.location.href;
  const clean = opts.clean ?? ((root: Element) => (root as HTMLElement).innerText ?? "");
  // Adaptive settle: actions that often start page changes (click, Enter, drag) wait for 50 ms of
  // DOM quiet; typing and picking wait 16 ms. Later changes show up in the next diff anyway.
  const quiet = a.tool === "click" || a.tool === "press" || a.tool === "drag" || a.enter ? 50 : 16;
  const after = async (note: string): Promise<ActionResult> => {
    const left = await settle(doc, quiet, opts.settleMax ?? 600);
    const navigated = left || win.location.href !== urlBefore;
    return { ok: true, note: navigated ? `${note} The page is changing.` : note, navigated };
  };

  switch (a.tool) {
    case "scroll": {
      if (a.ref !== undefined || a.name) {
        const t = resolve(p, a);
        if ("error" in t) return { ok: false, note: t.error, stale: t.stale };
        t.el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
        return { ok: true, note: "Scrolled to the element." };
      }
      const h = win.innerHeight * 0.8;
      if (a.dir === "top") win.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
      else if (a.dir === "bottom") win.scrollTo({ top: doc.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior });
      else win.scrollBy({ top: a.dir === "up" ? -h : h, behavior: "instant" as ScrollBehavior });
      await sleep(16);
      return { ok: true, note: `Scrolled ${a.dir ?? "down"} to ${Math.round(win.scrollY)}.` };
    }
    case "wait": {
      const limit = Math.min(a.ms ?? 3000, 10_000);
      if (a.text) {
        const want = a.text.toLowerCase();
        const t0 = performance.now();
        while (performance.now() - t0 < limit) {
          if ((doc.body?.innerText ?? "").toLowerCase().includes(want)) return { ok: true, note: `"${a.text}" is on the page.` };
          await sleep(50);
        }
        return { ok: false, note: `"${a.text}" did not appear in ${limit} ms.` };
      }
      if (a.ref !== undefined || a.name) {
        const t0 = performance.now();
        while (performance.now() - t0 < limit) {
          const t = resolve(p, a);
          if (!("error" in t)) return { ok: true, note: "The element is there." };
          await sleep(50);
        }
        return { ok: false, note: "The element did not appear." };
      }
      await sleep(Math.min(a.ms ?? 500, 5000));
      return { ok: true, note: `Waited ${Math.min(a.ms ?? 500, 5000)} ms.` };
    }
    case "read": {
      const main = doc.querySelector("main,[role=main],article") ?? doc.body;
      const text = clean(main).slice(0, 2000);
      return { ok: true, note: `Read the page (${text.length} characters).`, data: text };
    }
    case "extract": {
      let root: Element | null = null;
      if (a.ref !== undefined || a.name) {
        const t = resolve(p, a);
        if ("error" in t) return { ok: false, note: t.error, stale: t.stale };
        root = t.el;
      }
      if (a.what === "table") {
        const table = (root?.closest("table") ?? root?.querySelector("table") ?? doc.querySelector("table")) as HTMLTableElement | null;
        if (!table) return { ok: false, note: "There is no table on the page." };
        const text = readTable(table).slice(0, 3000);
        return { ok: true, note: `Extracted a table with ${table.rows.length} rows.`, data: text };
      }
      const text = clean(root ?? doc.querySelector("main,[role=main],article") ?? doc.body).slice(0, 3000);
      return { ok: true, note: `Extracted ${text.length} characters.`, data: text };
    }
    case "press": {
      let target = (doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : doc.body) as Element;
      // A ref (bound at approval time): press on that element, not on whatever has focus now (the Approve button).
      if (a.ref !== undefined) {
        const t = resolve(p, a);
        if ("error" in t) return { ok: false, note: t.error, stale: t.stale };
        target = t.el;
        (target as HTMLElement).focus?.({ preventScroll: true });
      }
      const name = a.key ?? "Enter";
      const { go, k } = key(target, name);
      // Synthetic keys have no default action. Do the common ones by hand.
      if (go && k.key === "Enter") {
        const form = (target as HTMLInputElement).form;
        if (form && target.tagName === "INPUT") form.requestSubmit();
        else if (target instanceof win.HTMLElement && (target.tagName === "BUTTON" || target.tagName === "A" || target.getAttribute("role") === "button")) target.click();
      } else if (go && k.key === "Tab") {
        const all = [...doc.querySelectorAll<HTMLElement>("a[href],button,input,select,textarea,[tabindex]:not([tabindex='-1'])")].filter((e) => !e.hasAttribute("disabled"));
        const i = all.indexOf(target as HTMLElement);
        all[(i + 1) % all.length]?.focus();
      } else if (go && (k.key === "PageDown" || k.key === "PageUp")) {
        win.scrollBy({ top: (k.key === "PageDown" ? 1 : -1) * win.innerHeight * 0.8, behavior: "instant" as ScrollBehavior });
      }
      return after(`Pressed ${k.key}.`);
    }
    default:
      break;
  }

  const t = resolve(p, a);
  if ("error" in t) return { ok: false, note: t.error, stale: t.stale };
  const el = t.el;
  const he = el as HTMLElement;
  if ((el as HTMLButtonElement).disabled) return { ok: false, note: "The element is disabled." };
  ensureInView(el);

  switch (a.tool) {
    case "click": {
      mouse(el, "pointerover");
      mouse(el, "pointerdown");
      mouse(el, "mousedown");
      if (he.focus) he.focus({ preventScroll: true });
      mouse(el, "pointerup");
      mouse(el, "mouseup");
      he.click();
      return after(`Clicked "${t.info?.name ?? describe(el)}".`);
    }
    case "hover": {
      for (const type of ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointermove", "mousemove"]) mouse(el, type);
      await sleep(30);
      return { ok: true, note: `Hovered "${describe(el)}".` };
    }
    case "type": {
      const text = a.text ?? "";
      he.focus?.({ preventScroll: true });
      if (el instanceof win.HTMLInputElement || el instanceof win.HTMLTextAreaElement) {
        el.dispatchEvent(new win.InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: text }));
        setValue(el, text);
        el.dispatchEvent(new win.InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
        el.dispatchEvent(new win.Event("change", { bubbles: true }));
      } else if (he.isContentEditable) {
        const sel = win.getSelection();
        sel?.selectAllChildren(he);
        if (!doc.execCommand?.("insertText", false, text)) he.textContent = text;
        he.dispatchEvent(new win.InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      } else {
        return { ok: false, note: "That element does not take text." };
      }
      if (a.enter) {
        key(el, "Enter");
        const form = (el as HTMLInputElement).form;
        if (form && el.tagName === "INPUT") form.requestSubmit();
        return after(`Typed "${short(text)}" and pressed Enter.`);
      }
      return after(`Typed "${short(text)}".`);
    }
    case "select": {
      const want = (a.option ?? a.text ?? "").toLowerCase().trim();
      if (el instanceof win.HTMLSelectElement) {
        const o = pickOption(el, want);
        if (!o) return { ok: false, note: `No option "${a.option ?? a.text}". Options: ${[...el.options].map((x) => x.text.trim()).join(", ")}` };
        el.value = o.value;
        el.dispatchEvent(new win.Event("input", { bubbles: true }));
        el.dispatchEvent(new win.Event("change", { bubbles: true }));
        return after(`Selected "${o.text.trim()}".`);
      }
      // A custom list: click the option whose text matches.
      const option = [...doc.querySelectorAll("[role=option],li,[role=menuitem]")].find((x) => (x as HTMLElement).innerText?.trim().toLowerCase() === want);
      if (option) {
        (option as HTMLElement).click();
        return after(`Picked "${want}".`);
      }
      return { ok: false, note: "That element is not a list I can pick from. Click it, then click the option." };
    }
    case "drag": {
      const target = a.to !== undefined ? p.element(a.to) : null;
      if (!target) return { ok: false, note: `There is no drop target [${a.to}].`, stale: true };
      const dt = new win.DataTransfer();
      const drag = (n: Element, type: string) => n.dispatchEvent(new win.DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: dt, ...center(n) }));
      mouse(el, "pointerdown");
      mouse(el, "mousedown");
      drag(el, "dragstart");
      drag(target, "dragenter");
      drag(target, "dragover");
      mouse(target, "pointermove");
      mouse(target, "mousemove");
      drag(target, "drop");
      drag(el, "dragend");
      mouse(target, "pointerup");
      mouse(target, "mouseup");
      return after(`Dragged "${describe(el)}" to "${describe(target)}".`);
    }
    default:
      return { ok: false, note: `"${a.tool}" is not a page action.` };
  }
}

const short = (s: string) => (s.length > 40 ? `${s.slice(0, 39)}…` : s);
export function describe(el: Element): string {
  return short(((el as HTMLElement).innerText || el.getAttribute("aria-label") || (el as HTMLInputElement).value || el.getAttribute("placeholder") || el.tagName.toLowerCase()).replace(/\s+/g, " ").trim());
}

export { createPerceiver };
