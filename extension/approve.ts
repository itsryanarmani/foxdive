// The approval window. The background opens it for one action, with the
// foxgate request id and a one-use nonce in the URL. It asks the background
// for the view (only the right id and nonce get it), shows the exact action,
// and sends back Approve or Deny with the view's digest. No web page can draw
// over this window or click in it, unlike a card inside the page.
import { renderApproval, type ApprovalView } from "../src/approval-view.js";
import { api } from "./api.js";

const q = new URLSearchParams(location.search);
const id = q.get("id") ?? "";
const nonce = q.get("n") ?? "";
const root = document.getElementById("root") as HTMLElement;

function fail(text: string) {
  const main = document.createElement("main");
  main.className = "fx-approve";
  const p = document.createElement("p");
  p.textContent = text;
  main.append(p);
  root.replaceChildren(main);
  document.body.dataset.ready = "gone";
}

async function main() {
  const v = (await api.runtime.sendMessage({ op: "approval-view", id, nonce })) as ApprovalView | { error: string } | null;
  if (!v || "error" in v) {
    fail("This approval is no longer open. Nothing was approved.");
    return;
  }
  document.title = `Foxdive — ${v.title}`;
  root.replaceChildren();
  renderApproval(root, v, (yes) => {
    void api.runtime.sendMessage({ op: "approval-answer", id, nonce, digest: v.digest, yes }).finally(() => window.close());
  }, { focus: "window" });
  document.body.dataset.ready = "true";
}

void main().catch(() => fail("Foxdive could not load this approval. Nothing was approved."));
