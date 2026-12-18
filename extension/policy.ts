// Who may send which message to the background. Content scripts (in web
// pages) get only the ops the in-page bar needs; everything else (start a
// task on any tab, read the log, the memory, the UI of other tabs) only from
// Foxdive's own pages. Approvals are answered only from the approval window
// (approve.html), never from a page and not from the other extension pages.
// Free of browser APIs so the tests can load it.

/** Ops the content script sends from the in-page bar. They act on the sender's own tab. */
export const PAGE_OPS: ReadonlySet<string> = new Set(["hello", "submit", "stop", "resume", "takeover", "voice", "voice-window", "approval-focus"]);

/** Ops only the approval window may send. */
export const APPROVAL_OPS: ReadonlySet<string> = new Set(["approval-view", "approval-answer"]);

export interface Sender { tab?: { id?: number }; url?: string }

/** True if this sender may send this op. `extBase` is runtime.getURL(""). */
export function allowMessage(op: string, sender: Sender, extBase: string): boolean {
  if (APPROVAL_OPS.has(op)) return fromApprovalWindow(sender, extBase);
  if (sender.url && extBase && sender.url.startsWith(extBase)) return true;
  return !!sender.tab && PAGE_OPS.has(op);
}

/** True for a message from one of Foxdive's own pages (options, voice window). */
export const fromExtension = (sender: Sender, extBase: string) => !!sender.url && !!extBase && sender.url.startsWith(extBase);

/** True for a message from the approval window (approve.html). */
export function fromApprovalWindow(sender: Sender, extBase: string): boolean {
  if (!sender.url || !extBase) return false;
  try {
    const u = new URL(sender.url);
    return sender.url.startsWith(extBase) && u.pathname === new URL("approve.html", extBase).pathname;
  } catch {
    return false;
  }
}
