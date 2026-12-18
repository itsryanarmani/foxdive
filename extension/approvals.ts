// Pending approvals, in the background. Each one opens a small Foxdive window
// (approve.html?id=<foxgate request id>&n=<nonce>) that shows the exact action;
// only that window can answer, with the id, the nonce and the digest of the
// view it was given, once. Closing the window, or the task ending, denies.
// Free of browser APIs (the window calls are passed in) so the tests load it.
import { approvalView, type ApprovalView } from "../src/approval-view.js";
import type { Approval } from "../src/safety.js";

export interface WindowHandle { windowId?: number; tabId?: number }

export interface ApprovalsUI {
  /** runtime.getURL("approve.html"). */
  page: string;
  open(url: string): Promise<WindowHandle>;
  close(h: WindowHandle): Promise<void>;
  focus(h: WindowHandle): Promise<void>;
  nonce?: () => string;
}

interface Pending { view: ApprovalView; nonce: string; handle: WindowHandle | null; resolve: (yes: boolean) => void; done: boolean }

function randomNonce(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export function createApprovals(ui: ApprovalsUI) {
  const pending = new Map<string, Pending>();
  const nonce = ui.nonce ?? randomNonce;

  const settle = (p: Pending, yes: boolean) => {
    if (p.done) return;
    p.done = true;
    pending.delete(p.view.id);
    if (p.handle) void ui.close(p.handle).catch(() => undefined);
    p.resolve(yes);
  };
  const live = (id: unknown, n: unknown): Pending | null => {
    const p = typeof id === "string" ? pending.get(id) : undefined;
    return p && !p.done && typeof n === "string" && n === p.nonce ? p : null;
  };

  return {
    /** Opens the window for this approval; resolves true only on Approve in that window. */
    request(a: Approval, ctx: { host: string; pageUrl: string }): Promise<boolean> {
      const old = pending.get(a.id);
      if (old) settle(old, false);
      return new Promise<boolean>((resolve) => {
        const p: Pending = { view: approvalView(a, ctx.host, ctx.pageUrl), nonce: nonce(), handle: null, resolve, done: false };
        pending.set(a.id, p);
        const url = `${ui.page}?id=${encodeURIComponent(a.id)}&n=${encodeURIComponent(p.nonce)}`;
        ui.open(url).then(
          (h) => { p.handle = h; if (p.done) void ui.close(h).catch(() => undefined); },
          () => settle(p, false),
        );
      });
    },
    /** What the window shows, or null for a wrong id or nonce. */
    view(id: unknown, n: unknown): ApprovalView | null {
      return live(id, n)?.view ?? null;
    },
    /** The window's answer. True if it matched a pending approval (then it is used up). */
    answer(id: unknown, n: unknown, digest: unknown, yes: unknown): boolean {
      const p = live(id, n);
      if (!p || digest !== p.view.digest) return false;
      settle(p, yes === true);
      return true;
    },
    /** A window or tab closed: deny its approval. */
    closed(h: WindowHandle) {
      for (const p of pending.values()) {
        if (!p.handle) continue;
        if ((h.windowId !== undefined && p.handle.windowId === h.windowId) || (h.tabId !== undefined && p.handle.tabId === h.tabId)) settle(p, false);
      }
    },
    /** Brings the open approval window to the front (the in-page card's button). */
    async focus() {
      for (const p of pending.values()) if (p.handle) await ui.focus(p.handle).catch(() => undefined);
    },
    /** The task ended or stopped: deny everything still open. */
    cancelAll() {
      for (const p of pending.values()) settle(p, false);
    },
    get size() { return pending.size; },
  };
}

export type Approvals = ReturnType<typeof createApprovals>;
