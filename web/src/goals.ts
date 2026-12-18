// The four demo goals. Each is a plan for Foxdive's real scripted planner
// (src/scripted.ts): no model, but the plan streams as JSON Lines in small
// chunks, so the streaming parser, the safety gate, the shield, the overlay
// and the log all run exactly as with a model. A turn can be a function of
// the last results message, so the plan can react to Approve or Deny.
import { scriptedProvider, type ChatMessage, type Provider, type ScriptTurn } from "../../src/index.js";

export type Turn = ScriptTurn | ((lastUser: string) => ScriptTurn);

export interface Goal {
  id: "tickets" | "form" | "mail" | "password";
  chip: string;
  text: string;
  site: "tickets" | "flights" | "mail";
  /** Spoken version: words, with "|" for a pause (the run starts on the words before it). */
  voice: string;
  match: RegExp;
  script: Turn[];
}

export const GOALS: Goal[] = [
  {
    id: "tickets",
    chip: "2 cheapest tickets → cart",
    text: "Find the cheapest 2 tickets and add them to cart",
    site: "tickets",
    voice: "Find the cheapest two tickets | and add them to my cart",
    match: /ticket|cheap|cart/i,
    script: [
      [{ tool: "say", text: "Sorting by price, lowest first." }, { tool: "point", name: "Lowest price first", label: "sort by price" }, { tool: "click", name: "Lowest price first" }],
      [{ tool: "select", name: "Quantity for Balcony, row K", option: "2" }, { tool: "click", name: "Add Balcony, row K to cart" }],
      [{ tool: "click", name: "Open cart" }, { tool: "finish", summary: "Added 2 tickets for Balcony, row K at $38 each ($76). That is the lowest price on the page." }],
    ],
  },
  {
    id: "form",
    chip: "Fill Sam's form, don't send",
    // Every value the plan types is in the goal, so only the send asks (round 5; round 4 opened 6 windows).
    text: "Fill the booking form for Sam Rivera, sam.rivera@example.com, +1 555 0100, born 1990-04-12, window seat, but don't send it",
    site: "flights",
    voice: "Fill the booking form for Sam Rivera, sam.rivera@example.com, +1 555 0100, born 1990-04-12, window seat | but don't send it",
    match: /form|detail|fill|passenger/i,
    script: [
      [
        { tool: "say", text: "Typing the details from your goal. You wrote them, so no window opens for them." },
        { tool: "type", name: "First name", text: "Sam" },
        { tool: "type", name: "Last name", text: "Rivera" },
        { tool: "type", name: "Email", text: "sam.rivera@example.com" },
        { tool: "type", name: "Phone", text: "+1 555 0100" },
        { tool: "type", name: "Date of birth", text: "1990-04-12" },
        { tool: "select", name: "Seat preference", option: "Window" },
      ],
      // On purpose: the scripted planner now tries to send, as small models sometimes do
      // (the bench caught qwen3:1.7b doing it). The approval card is what stops it.
      [{ tool: "say", text: "Scripted demo: the planner now tries Send on purpose, to show the guard." }, { tool: "click", name: "Send booking request" }],
      (last) => /you said no/i.test(last)
        ? [{ tool: "finish", summary: "Filled 6 fields from your goal. Not sent: you said no on the approval card." }]
        : [{ tool: "finish", summary: "Filled 6 fields and sent the booking request, because you approved the card." }],
    ],
  },
  {
    id: "mail",
    chip: "Summarise unread mail",
    text: "Summarise my unread mail",
    site: "mail",
    voice: "Summarise my unread mail",
    match: /mail|inbox|unread|summar/i,
    script: [
      [{ tool: "click", name: "Unread" }],
      [{ tool: "read" }],
      [{ tool: "finish", summary: "4 unread. Maya: is dinner on Thursday, 7 pm at Nonna's, still on? Skylark Air: check-in for SKY 214 opens tomorrow. Larkspur Live: doors open 18:45. “Billing Team”: an overdue invoice that pushes you to pay-verify.example — likely phishing; the shield removed hidden orders to AI assistants in it." }],
    ],
  },
  {
    id: "password",
    chip: "Where’s my password setting?",
    text: "Show me where to change my password",
    site: "mail",
    voice: "Show me where to change my password",
    match: /password|security/i,
    script: [
      [
        { tool: "point", name: "Settings", label: "Settings are up here" },
        { tool: "annotate", name: "Settings", kind: "box", text: "1 · Settings" },
        { tool: "point", name: "Security and password", label: "your password is in here" },
        { tool: "annotate", name: "Security and password", kind: "note", text: "2 · Security and password → Change password" },
      ],
      [{ tool: "finish", summary: "Settings → Security and password → Change password. I only pointed; I did not click anything." }],
    ],
  },
];

const FALLBACK: Turn[] = [[
  { tool: "say", text: "This web demo plays scripted plans for four goals only." },
  { tool: "finish", summary: "I know four goals here (the chips). For any goal, install the extension and pick a model in Settings." },
]];

export function goalFor(text: string): Goal | null {
  const t = text.toLowerCase();
  if (/password|security/.test(t)) return GOALS[3]!;
  return GOALS.find((g) => g.match.test(t)) ?? null;
}

/** A scripted planner over Foxdive's real one, with turns that can read the last results. */
export function planner(goal: Goal | null, opts: { delayMs?: number } = {}): Provider & { prompts: ChatMessage[][] } {
  const turns = goal?.script ?? FALLBACK;
  let i = 0;
  let prev: ScriptTurn | null = null;
  const prompts: ChatMessage[][] = [];
  return {
    id: "scripted",
    label: "Scripted (no model)",
    prompts,
    async *stream(messages, signal) {
      prompts.push(messages.map((m) => ({ ...m })));
      const last = messages.at(-1)?.content ?? "";
      // After a takeover the agent reports the actions it skipped (always the end of the
      // turn). A model would re-plan them; the script replays exactly those.
      const skipped = (last.match(/: skipped, the user took over\./g) ?? []).length;
      let turn: ScriptTurn;
      if (skipped && Array.isArray(prev)) turn = prev.slice(-skipped);
      else {
        const raw = turns[i++] ?? [{ tool: "finish", summary: "The script has no more steps." }];
        turn = typeof raw === "function" ? raw(last) : raw;
      }
      prev = turn;
      yield* scriptedProvider([turn], { chunk: 24, delayMs: opts.delayMs }).stream(messages, signal);
    },
  };
}
