// The voice window: push to talk with Whisper in the browser (foxvoice, as in
// foxmate). The words go to the background, which runs them as a goal on the
// tab that opened this window. Nothing is sent anywhere else.
import { createVoice, type Voice } from "foxvoice";
import { api } from "./api.js";

const $ = (id: string) => document.getElementById(id) as HTMLElement;
let voice: Voice | null = null;
let held = false;

async function ready(): Promise<Voice> {
  if (voice) return voice;
  const { whisper } = (await import("./browser-model.js" as string)) as { whisper: () => never };
  voice = createVoice({ stt: [whisper()], only: ["browser"] });
  voice.on("state", (s: string) => {
    $("talk").classList.toggle("on", s === "listening");
    $("status").textContent = s === "listening" ? "Listening… let go to stop." : s === "transcribing" ? "Turning speech into text on this computer…" : "";
  });
  return voice;
}

async function start() {
  held = true;
  $("status").textContent = "Starting the microphone…";
  try {
    const v = await ready();
    if (!held) return;
    const heard = await v.listen({ maxMs: 30_000 });
    $("heard").textContent = heard.text;
    if (heard.text.trim()) {
      await api.runtime.sendMessage({ op: "voice-final", text: heard.text.trim() });
      $("status").textContent = "Sent. Foxdive is on it.";
      setTimeout(() => window.close(), 700);
    } else $("status").textContent = "I heard nothing. Try again.";
  } catch (e) {
    const err = e as { code?: string; message?: string };
    $("status").textContent = err.code === "aborted" ? "" : `Voice problem: ${err.message ?? String(e)}`;
  }
}
function stop() { held = false; voice?.stop(); }

const talk = $("talk");
talk.addEventListener("pointerdown", (e) => { talk.setPointerCapture(e.pointerId); void start(); });
for (const t of ["pointerup", "pointercancel"]) talk.addEventListener(t, stop);
window.addEventListener("keydown", (e) => { if (e.code === "Space" && !e.repeat) { e.preventDefault(); void start(); } });
window.addEventListener("keyup", (e) => { if (e.code === "Space") stop(); });
