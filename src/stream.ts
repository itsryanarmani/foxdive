// The streaming action parser. The planner writes one JSON object per action
// (JSON Lines, or a JSON array, or JSON inside a code fence — all work). This
// parser takes the reply chunk by chunk and hands out each action the moment
// its closing brace arrives, so the first click can run while the model is
// still writing the second one. Text outside the objects is narration.
// It also reads Clicky-style pointing tags: [POINT:x,y:label] (viewport
// pixels), [POINT:#12:label] (an element ref) and [POINT:none].
import type { Action, ToolName } from "./types.js";

const TOOLS = new Set<ToolName>([
  "navigate", "tab", "click", "type", "press", "select", "scroll", "hover", "drag",
  "wait", "extract", "read", "point", "annotate", "ask", "say", "finish",
]);

/** Short names that small models use. */
const ALIASES: Record<string, ToolName> = {
  goto: "navigate", open: "navigate", go: "navigate", fill: "type", input: "type", key: "press",
  done: "finish", answer: "finish", speak: "say", tell: "say", note: "annotate", highlight: "annotate",
  wait_for: "wait", read_page: "read", summary: "read", open_tab: "tab", switch_tab: "tab", close_tab: "tab",
};

export type Parsed = { kind: "action"; action: Action; raw: string } | { kind: "text"; text: string } | { kind: "bad"; raw: string; error: string };

export interface PointTag { ref?: number; x?: number; y?: number; label: string; none?: boolean }

const POINT = /\[POINT:(none|#(\d+)|(\d+)\s*,\s*(\d+))(?::([^\]]*))?\]/g;

/** Finds pointing tags in narration. */
export function pointTags(text: string): PointTag[] {
  const out: PointTag[] = [];
  for (const m of text.matchAll(POINT)) {
    const label = (m[5] ?? "").trim();
    if (m[1] === "none") out.push({ none: true, label });
    else if (m[2]) out.push({ ref: Number(m[2]), label });
    else out.push({ x: Number(m[3]), y: Number(m[4]), label });
  }
  return out;
}

export const stripTags = (text: string) => text.replace(POINT, "").replace(/\s+/g, " ").trim();

/** Turns a parsed object into an Action, or explains why it is not one. */
export function toAction(obj: unknown): Action | string {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return "not an object";
  const o = { ...(obj as Record<string, unknown>) };
  // Tool-call shapes: {"name":"click","arguments":{...}} or {"tool":"click","args":{...}}.
  const args = (o.args ?? o.arguments ?? o.input ?? o.parameters) as Record<string, unknown> | string | undefined;
  const named = typeof o.name === "string" && (args !== undefined || TOOLS.has(o.name.toLowerCase() as ToolName) || o.name.toLowerCase() in ALIASES);
  let name = String(o.tool ?? o.action ?? o.type ?? (named ? o.name : undefined) ?? "").toLowerCase().trim();
  if (named && !o.tool && !o.action && !o.type) delete o.name;
  if (args) {
    delete o.args; delete o.arguments; delete o.input; delete o.parameters;
    let a: unknown = args;
    if (typeof a === "string") { try { a = JSON.parse(a); } catch { return "arguments are not JSON"; } }
    Object.assign(o, a);
  }
  name = ALIASES[name] ?? name;
  if (!TOOLS.has(name as ToolName)) return `unknown tool "${name}"`;
  const a: Action = { tool: name as ToolName };
  const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && /^\s*#?\d+\s*$/.test(v) ? Number(v.replace("#", "")) : undefined);
  const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : undefined);
  const ref = num(o.ref ?? o.id ?? o.element ?? o.target);
  if (ref !== undefined) a.ref = ref;
  else if (typeof (o.target ?? o.element) === "string") a.name = String(o.target ?? o.element);
  if (str(o.name) && name !== "tab") a.name = str(o.name);
  const text = str(o.text ?? o.value ?? o.message);
  if (text !== undefined) a.text = text;
  if (str(o.url)) a.url = str(o.url);
  if (str(o.key ?? o.keys)) a.key = str(o.key ?? o.keys);
  if (str(o.option ?? o.choice)) a.option = str(o.option ?? o.choice);
  const to = num(o.to);
  if (to !== undefined) a.to = to;
  const dir = str(o.dir ?? o.direction);
  if (dir === "up" || dir === "down" || dir === "top" || dir === "bottom") a.dir = dir;
  const ms = num(o.ms ?? o.timeout);
  if (ms !== undefined) a.ms = ms;
  const op = str(o.op);
  if (op === "open" || op === "switch" || op === "close") a.op = op;
  const tab = num(o.tab ?? o.tabId);
  if (tab !== undefined) a.tab = tab;
  if (str(o.label)) a.label = str(o.label);
  const kind = str(o.kind ?? o.shape);
  if (kind === "box" || kind === "arrow" || kind === "note") a.kind = kind;
  const what = str(o.what);
  if (what === "text" || what === "table") a.what = what;
  if (o.enter === true || o.submit === true) a.enter = true;
  if (str(o.question)) a.question = str(o.question);
  if (str(o.summary ?? o.answer ?? o.result)) a.summary = str(o.summary ?? o.answer ?? o.result);
  if (o.for === "text" && a.text === undefined && str(o.value)) a.text = str(o.value);
  if (a.tool === "finish" && a.summary === undefined && a.text !== undefined) a.summary = a.text;
  // A click with no usable ref but a text: the text names the target.
  if ((a.tool === "click" || a.tool === "hover" || a.tool === "point") && a.ref === undefined && !a.name && a.text) { a.name = a.text; delete a.text; }
  if (a.tool === "ask" && a.question === undefined && a.text !== undefined) a.question = a.text;
  return a;
}

/**
 * Feed it chunks with push(); it returns what completed in that chunk.
 * end() flushes the tail.
 */
export class ActionStream {
  private depth = 0;
  private inString = false;
  private escaped = false;
  private obj = "";
  private text = "";
  /** Total characters seen, for the bench. */
  seen = 0;

  push(chunk: string): Parsed[] {
    const out: Parsed[] = [];
    this.seen += chunk.length;
    for (const ch of chunk) {
      if (this.depth === 0) {
        if (ch === "{") {
          this.flushText(out);
          this.depth = 1;
          this.obj = "{";
        } else {
          this.text += ch;
          if (ch === "\n") this.flushText(out);
        }
        continue;
      }
      // A quote right after a number value ("ref":15") is never valid JSON; small models write it. Drop it.
      if (!this.inString && ch === '"' && /:\s*-?\d+(?:\.\d+)?$/.test(this.obj)) continue;
      this.obj += ch;
      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (ch === "\\") this.escaped = true;
        else if (ch === '"') this.inString = false;
        continue;
      }
      if (ch === '"') this.inString = true;
      else if (ch === "{") this.depth++;
      else if (ch === "}") {
        this.depth--;
        if (this.depth === 0) {
          out.push(this.close(this.obj));
          this.obj = "";
        }
      }
    }
    return out;
  }

  end(): Parsed[] {
    const out: Parsed[] = [];
    if (this.depth > 0 && this.obj) out.push({ kind: "bad", raw: this.obj, error: "the reply ended inside a JSON object" });
    this.depth = 0;
    this.obj = "";
    this.flushText(out);
    return out;
  }

  private flushText(out: Parsed[]) {
    // Code fences, array brackets and commas between objects are not narration.
    const t = this.text.replace(/```(?:json|jsonl)?/gi, "").replace(/^[\s,[\]]+|[\s,[\]]+$/g, "").trim();
    this.text = "";
    if (t) out.push({ kind: "text", text: t });
  }

  private close(raw: string): Parsed {
    let obj: unknown;
    try {
      obj = JSON.parse(raw);
    } catch (e) {
      // Small models sometimes write single quotes, trailing commas, or copy a placeholder like "ref":N.
      try {
        obj = JSON.parse(raw.replace(/,\s*([}\]])/g, "$1").replace(/'([^'"\\]*)'/g, '"$1"').replace(/:\s*(?:N|M|ID|\.\.\.)\s*([,}])/g, ":null$1").replace(/:\s*(\d+)"\s*([,}])/g, ":$1$2"));
      } catch {
        return { kind: "bad", raw, error: (e as Error).message };
      }
    }
    const a = toAction(obj);
    return typeof a === "string" ? { kind: "bad", raw, error: a } : { kind: "action", action: a, raw };
  }
}
