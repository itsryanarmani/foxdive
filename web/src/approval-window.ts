// The demo's stand-in for the extension's approval window. In the extension,
// Foxdive opens a small browser window of its own (approve.html) for each yes
// or no, so no web page can draw over it or click into it. Here it is drawn as
// a separate window in the demo page, outside the site's iframe, with the same
// view and the same rules (src/approval-view.ts). The card inside the site
// only says "waiting".
import { approvalView, renderApproval, type Approval } from "../../src/index.js";

let current: { el: HTMLElement; done: (yes: boolean) => void } | null = null;

/** Shows the window for one approval; resolves true only on Approve. A newer one denies the older. */
export function askInWindow(a: Approval, host: string, pageUrl: string): Promise<boolean> {
  current?.done(false);
  return new Promise((resolve) => {
    const win = document.createElement("section");
    win.className = "fxwin";
    win.id = "fxwin";
    win.dataset.id = a.id;
    win.setAttribute("role", "dialog");
    win.setAttribute("aria-label", "Foxdive approval window");
    const bar = document.createElement("div");
    bar.className = "fxwin-bar";
    const icon = Object.assign(document.createElement("img"), { src: "icon-32.png", alt: "", width: 16, height: 16 });
    const title = Object.assign(document.createElement("span"), { textContent: "Foxdive — approve?" });
    const url = Object.assign(document.createElement("span"), { className: "fxwin-url", textContent: "extension window · approve.html" });
    const close = Object.assign(document.createElement("button"), { type: "button", className: "fxwin-close", textContent: "×", title: "Close (denies)" });
    close.setAttribute("aria-label", "Close the approval window (denies)");
    bar.append(icon, title, url, close);
    const body = document.createElement("div");
    body.className = "fxwin-body";
    win.append(bar, body);
    document.body.append(win);
    let remove = () => {};
    const done = (yes: boolean) => {
      if (current?.el !== win) return;
      current = null;
      remove();
      win.remove();
      resolve(yes);
    };
    current = { el: win, done };
    close.addEventListener("click", () => done(false));
    remove = renderApproval(body, approvalView(a, host, pageUrl), done, { focus: "element" });
  });
}

/** The site's "Show the Foxdive window" button. */
export function focusWindow() {
  const w = current?.el;
  if (!w) return;
  w.classList.remove("flash");
  void w.offsetWidth;
  w.classList.add("flash");
  (w.querySelector(".fx-approve") as HTMLElement | null)?.focus();
}

/** Denies the open window (the run stopped). */
export function closeWindow() { current?.done(false); }

/** For the E2E test: the window's text and its controls, in page pixels. */
export function windowUI(): { id: string; text: string; rects: Record<string, [number, number, number, number]> } | null {
  const w = current?.el;
  if (!w) return null;
  const rects: Record<string, [number, number, number, number]> = {};
  for (const [k, sel] of Object.entries({ window: ".fxwin-body", approve: "#approve", deny: "#deny", close: ".fxwin-close" })) {
    const r = (sel === ".fxwin-body" ? w : w.querySelector(sel))?.getBoundingClientRect();
    if (r && r.width) rects[k] = [r.x, r.y, r.width, r.height];
  }
  return { id: w.dataset.id ?? "", text: (w.querySelector(".fx-approve") as HTMLElement).innerText, rects };
}
