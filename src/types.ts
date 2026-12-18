// Shared types for the Foxdive core. The core runs in three places: the
// extension (background + content script), a plain page (mountFoxdive for the
// web demo) and Node (the bench). Nothing here touches browser APIs.

/** One interactive element in a snapshot. `ref` is stable for the life of the element. */
export interface El {
  ref: number;
  role: string;
  name: string;
  value?: string;
  /** Input type, when it says something (email, tel, password, number, date…). */
  kind?: string;
  /** Visible text, when it differs from the accessible name (e.g. a button now reads "Added ✓"). */
  shows?: string;
  /** For links: the href, shortened. */
  href?: string;
  checked?: boolean;
  disabled?: boolean;
  /** Options of a <select> (first 12). */
  options?: string[];
  /** Viewport box: x, y, width, height (CSS px, rounded). */
  box: [number, number, number, number];
  /** False when the element is outside the viewport. */
  inView: boolean;
  /** Set by the shield when the element text looks like an injection. */
  untrusted?: boolean;
}

export interface Snapshot {
  url: string;
  title: string;
  els: El[];
  /** Headings and short visible text, for context (sanitized). */
  context: string[];
  viewport: { w: number; h: number; scrollY: number; scrollH: number };
  /** How long the snapshot took, in ms. */
  ms: number;
  /** Shield findings removed or wrapped in this snapshot. */
  shielded: number;
  /** Full hrefs of the links in `els`. A tainted task may open these (exactly) without asking. */
  links?: string[];
}

/** What the planner sees after a step: a full snapshot, or only the changes. */
export interface Observation {
  kind: "full" | "diff" | "same";
  text: string;
  snapshot: Snapshot;
}

export type ToolName =
  | "navigate" | "tab" | "click" | "type" | "press" | "select" | "scroll" | "hover" | "drag"
  | "wait" | "extract" | "read" | "point" | "annotate" | "ask" | "say" | "finish";

/** One action from the planner. Fields depend on the tool. */
export interface Action {
  tool: ToolName;
  ref?: number;
  /** Target by visible name, when no ref is known (scripted plans, voice). */
  name?: string;
  text?: string;
  url?: string;
  key?: string;
  option?: string;
  to?: number;
  dir?: "up" | "down" | "top" | "bottom";
  ms?: number;
  op?: "open" | "switch" | "close";
  tab?: number;
  label?: string;
  kind?: "box" | "arrow" | "note";
  what?: "text" | "table";
  enter?: boolean;
  question?: string;
  summary?: string;
}

export interface ActionResult {
  ok: boolean;
  /** A short line for the planner and the captions. */
  note: string;
  /** Data returned by extract / read / ask. */
  data?: string;
  /** The URL changed (or the page is loading a new one). */
  navigated?: boolean;
  /** The action could not run because the page changed. */
  stale?: boolean;
}

/** What the safety layer decides an action does. */
export interface Risk {
  /** read: looks, fill: types into fields, send: sends data, pay: spends money, danger: deletes / ends an account. */
  scope: "read" | "fill" | "send" | "pay" | "danger";
  why: string;
  /** Money in minor units, when the page states it. */
  amount?: { value: number; currency: string; text: string };
  /** For send: the form fields that will go out. */
  fields?: { name: string; value: string }[];
  /** Where the data goes (form action or page origin). */
  target?: string;
  /** The field holds a secret (password, card, CVC…): mask typed text in captions and the log. */
  sensitive?: boolean;
  /** type: the field is a password field. Typing into it always asks while the task is tainted. */
  password?: boolean;
  /** select on a <select>: the label of the option the action would pick. */
  option?: string;
  /** Identifies the element so the approved action runs on that element only. */
  fingerprint?: string;
  /** press: the focused element when classified, so the approved key goes to it. */
  ref?: number;
  /** The full URL a click goes to, when it leaves the page's origin. */
  leaves?: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** A model stream: text chunks as they arrive. */
export interface Provider {
  id: string;
  label: string;
  stream(messages: ChatMessage[], signal: AbortSignal): AsyncIterable<string>;
}

export type AgentState = "idle" | "thinking" | "acting" | "paused" | "waiting" | "done" | "stopped" | "error";

/** Events the agent emits, for the overlay, the log and tests. */
export type AgentEvent =
  | { type: "state"; state: AgentState; note?: string }
  | { type: "action"; action: Action; risk: Risk; step: number }
  | { type: "result"; action: Action; result: ActionResult; step: number; ms: number }
  | { type: "observe"; obs: Observation }
  | { type: "say"; text: string }
  | { type: "point"; box: El["box"] | null; label: string }
  | { type: "approval"; id: string; action: Action; risk: Risk; text: string }
  | { type: "approval-done"; id: string; approved: boolean }
  | { type: "ask"; id: string; question: string }
  | { type: "finish"; summary: string; ok: boolean }
  | { type: "timing"; name: string; ms: number };
