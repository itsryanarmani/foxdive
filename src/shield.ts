// The prompt-injection shield, on page text before the model reads it.
// foxshield scans the live page for text a person cannot see (display:none,
// zero opacity, offscreen, tiny or same-colour text, invisible characters)
// and for text that reads like orders to an AI. Hidden elements leave the
// snapshot; visible text that reads like orders is wrapped as untrusted.
import { sanitize, scanDocument, type ScanReport } from "foxshield";
import type { Perceiver } from "./snapshot.js";

export interface ShieldSummary {
  findings: number;
  hidden: number;
  instructions: number;
  ms: number;
  /** The scan hit its time budget; the rest of the page is scanned on a later step. */
  partial: boolean;
  /** The first findings, for the log. */
  top: { kind: string; text: string; reason: string; score: number }[];
}

export interface Shield {
  /**
   * Scans the page if it changed since the last scan. In the hot path (each
   * step) the scan has a time budget and runs at most every `minIntervalMs`;
   * read/extract scan in full before the model reads page text.
   */
  scan(force?: boolean, opts?: { budgetMs?: number; minIntervalMs?: number }): ShieldSummary;
  /** Clean visible text of the page or of one element. */
  clean(root?: Element): string;
  last(): ShieldSummary | null;
}

function find(doc: Document, selector: string): Element | null {
  if (selector.includes(">>>")) return null;
  try {
    return doc.querySelector(selector);
  } catch {
    return null;
  }
}

export function createShield(doc: Document, p: Perceiver, opts: { maxMs?: number; threshold?: number } = {}): Shield {
  let report: ScanReport | null = null;
  let summary: ShieldSummary | null = null;
  let stale = true;
  const threshold = opts.threshold ?? 0.5;
  const win = doc.defaultView as Window & typeof globalThis;
  const mark = new win.MutationObserver(() => { stale = true; });
  mark.observe(doc.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["style", "class", "hidden", "aria-hidden"] });

  let lastAt = Number.NEGATIVE_INFINITY;
  let partial = false;
  function scan(force = false, o: { budgetMs?: number; minIntervalMs?: number } = {}): ShieldSummary {
    if (!force && !stale && summary && !partial) return summary;
    if (!force && summary && performance.now() - lastAt < (o.minIntervalMs ?? 0)) return summary;
    stale = false;
    lastAt = performance.now();
    report = scanDocument(doc, { maxMs: o.budgetMs ?? opts.maxMs ?? 500 });
    partial = report.truncated;
    let hidden = 0;
    let instructions = 0;
    for (const f of report.findings) {
      if (f.score < threshold) continue;
      const el = find(doc, f.selector);
      if (f.kind === "instruction") {
        instructions++;
        if (el) p.untrusted.add(el);
      } else if (f.kind !== "comment" && f.kind !== "covered" && f.kind !== "noscript" && f.kind !== "attribute" && f.kind !== "pseudo-content" && f.kind !== "invisible-chars" && f.kind !== "bidi" && f.kind !== "homoglyph") {
        hidden++;
        if (el && el !== doc.body && el !== doc.documentElement) {
          p.hidden.add(el);
          for (const child of el.querySelectorAll("*")) p.hidden.add(child);
        }
      }
    }
    summary = {
      findings: report.findings.length,
      hidden,
      instructions,
      ms: Math.round(report.ms * 10) / 10,
      partial: report.truncated,
      top: report.findings.slice(0, 5).map((f) => ({ kind: f.kind, text: f.text.slice(0, 120), reason: f.reason, score: f.score })),
    };
    return summary;
  }

  function clean(root?: Element): string {
    // Before the model reads page text: a full scan if the last one was partial or old.
    scan(partial);
    if (!report) return "";
    if (!root || root === doc.body || root === doc.documentElement) return sanitize(report, { threshold });
    const blocks = report.blocks.filter((b) => {
      const el = find(doc, b.selector);
      return el ? root.contains(el) : false;
    });
    return sanitize({ ...report, blocks }, { threshold });
  }

  return { scan, clean, last: () => summary };
}
