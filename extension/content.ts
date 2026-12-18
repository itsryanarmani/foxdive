// The content script: the page runtime, behind messages from the background.
// It is small at rest: key and mouse listeners, and the overlay only when
// asked for. The agent loop itself runs in the background, so it survives
// navigations and spans tabs.
import { PageRuntime } from "../src/page.js";
import type { Action, Risk } from "../src/types.js";
import { api } from "./api.js";

declare global {
  interface Window { __foxdive?: boolean; webkitSpeechRecognition?: new () => SpeechRecognitionLike; SpeechRecognition?: new () => SpeechRecognitionLike }
}
interface SpeechRecognitionLike {
  continuous: boolean; interimResults: boolean; lang: string;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
}

if (!window.__foxdive) {
  window.__foxdive = true;
  const send = (m: Record<string, unknown>) => api.runtime.sendMessage(m).catch(() => undefined);
  let rec: SpeechRecognitionLike | null = null;
  let heard = "";

  const rt = new PageRuntime(document, {
    onSubmit: (goal) => void send({ op: "submit", goal }),
    onStop: () => void send({ op: "stop", why: "You pressed Stop" }),
    onResume: () => void send({ op: "resume" }),
    onTakeover: (why) => void send({ op: "takeover", why }),
    onEscEsc: () => void send({ op: "stop", why: "You pressed Esc twice" }),
    onMic: (down) => mic(down),
  });

  // Push to talk. Chrome has a speech recognizer in pages, with live partial
  // words; Foxdive starts planning on them while you talk. Where there is none
  // (Firefox), the mic opens Foxdive's voice window, which runs Whisper on
  // this computer.
  function mic(down: boolean) {
    const Rec = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Rec) {
      if (down) void send({ op: "voice-window" });
      return;
    }
    if (down && !rec) {
      heard = "";
      rec = new Rec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = navigator.language || "en-US";
      rec.onresult = (e) => {
        let text = "";
        for (let i = 0; i < e.results.length; i++) text += e.results[i]![0].transcript;
        heard = text.trim();
        rt.overlay.setGoal(heard);
        void send({ op: "voice", text: heard, final: false });
      };
      rec.onerror = (e) => rt.caption(`Voice: ${e.error}. Type instead, or use the voice window.`, "fail");
      rec.onend = () => {
        rt.overlay.setListening(false);
        if (heard) void send({ op: "voice", text: heard, final: true });
        rec = null;
      };
      rt.overlay.setListening(true);
      rec.start();
    } else if (!down && rec) {
      rec.stop();
    }
  }

  api.runtime.onMessage.addListener((m: { op: string; [k: string]: unknown }, _sender: unknown, reply: (v: unknown) => void) => {
    const a = m.action as Action;
    const answer = (p: Promise<unknown> | unknown) => {
      Promise.resolve(p).then(reply, (e: Error) => reply({ error: e?.message ?? String(e) }));
      return true;
    };
    switch (m.op) {
      case "ping": return answer({ ok: true, url: location.href });
      case "options": rt.setOptions(m.options as object); return answer(true);
      case "observe": return answer(rt.observe(!!m.force));
      case "classify": return answer(rt.classify(a));
      case "act": return answer(rt.act(a, m.bind as Risk | undefined));
      case "fly": return answer(rt.fly(a, { noScroll: m.noScroll === true }).then(() => true));
      case "point": return answer(rt.point(m.target as { ref?: number }, String(m.label ?? ""), { noScroll: m.noScroll === true }));
      case "annotate": return answer(rt.annotate(a, { noScroll: m.noScroll === true }));
      case "caption": rt.caption(String(m.text), m.kind as string | undefined); return answer(true);
      case "say": rt.say(String(m.text)); return answer(true);
      case "state": rt.setState(m.state as never, m.note as string | undefined); return answer(true);
      // Information only: the yes or no is given in Foxdive's own approval window.
      case "approve-wait": rt.overlay.waitCard(String(m.scope), String(m.text), () => void send({ op: "approval-focus" })); return answer(true);
      case "approve-wait-done": rt.overlay.closeWaitCard(); return answer(true);
      case "ask": return answer(rt.ask(String(m.question)));
      case "toggle": rt.overlay.toggleBar(); return answer(true);
      case "open-bar": rt.overlay.openBar(false); if (m.goal) rt.overlay.setGoal(String(m.goal)); return answer(true);
      case "set-goal": rt.overlay.setGoal(String(m.goal ?? "")); return answer(true);
      case "captions": return answer(rt.overlay.captionText());
      case "ui": return answer({ rects: rt.overlay.rects(), card: rt.overlay.cardText(), captions: rt.overlay.captionText(), state: rt.overlay.current, bar: rt.overlay.barOpen });
      default: return false;
    }
  });

  void send({ op: "hello" }).then((s) => { if (s && typeof s === "object") rt.setOptions(s as object); });
}
