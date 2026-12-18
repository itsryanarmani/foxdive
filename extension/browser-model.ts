// The in-browser models, in their own bundle: loaded only when the user picks
// the in-browser planner (Qwen3-0.6B) or the voice window (Whisper). WebGPU
// when the browser has it, else WASM. Files come from pinned commits and are
// hash-checked (model-pins.ts). ONNX Runtime's WASM ships inside the
// extension (ort/), because MV3 allows no remote code.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { env, pipeline, TextStreamer } from "@huggingface/transformers";
import { pinModels } from "./model-pins.js";
import type { ChatMessage } from "../src/types.js";

pinModels(env as any);
const ext = (globalThis as any).browser ?? (globalThis as any).chrome;
const onnx = (env as any).backends?.onnx;
if (onnx?.wasm) onnx.wasm.wasmPaths = ext.runtime.getURL("ort/");
(env as any).allowLocalModels = false;

let gen: Promise<any> | null = null;
let loadedFor = "";

async function load(model: string): Promise<any> {
  if (gen && loadedFor === model) return gen;
  loadedFor = model;
  const gpu = typeof navigator !== "undefined" && "gpu" in navigator && (await (navigator as any).gpu.requestAdapter().catch(() => null));
  gen = pipeline("text-generation", model, gpu ? { device: "webgpu", dtype: "q4f16" } : { device: "wasm", dtype: "q4" }) as Promise<any>;
  return gen;
}

/** Streams a reply. Thinking is off, so the first action comes at once. */
export async function generate(messages: ChatMessage[], model: string, onToken: (t: string) => void, signal: AbortSignal): Promise<void> {
  const g = await load(model);
  const prompt = g.tokenizer.apply_chat_template(messages, { tokenize: false, add_generation_prompt: true, enable_thinking: false });
  const streamer = new TextStreamer(g.tokenizer, {
    skip_prompt: true,
    callback_function: (t: string) => { if (!signal.aborted) onToken(t); },
  });
  const stopping = { _call: () => [signal.aborted], call: () => [signal.aborted] };
  await g(prompt, { max_new_tokens: 512, do_sample: false, streamer, stopping_criteria: signal ? [stopping] : undefined, return_full_text: false });
}

export { whisper } from "foxvoice/browser";
