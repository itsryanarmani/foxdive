// The in-browser models load only pinned files: a fixed commit, and a SHA-256
// that must match before transformers.js reads the bytes. Adapted from
// foxmate's extension/model-pins.js (MIT). Pins: extension/model-pins.json.
import PINS from "./model-pins.json";

const PINNED = PINS as Record<string, { revision: string; files: Record<string, string> }>;
const PATH_TEMPLATE = "{model}/resolve/foxdive-pinned/";
const FILE_URL = /^https:\/\/(?:huggingface\.co|hf\.co)\/([^/]+\/[^/]+)\/resolve\/[^/]+\/(.+)$/;
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const refuse = (m: string) => new Error(`${m} Foxdive loads only pinned model files, so nothing was loaded.`);

export async function modelFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const match = FILE_URL.exec(url);
  if (!match) return globalThis.fetch(input, init);
  const [, model, file] = match as unknown as [string, string, string];
  const pin = PINNED[model];
  if (!pin) throw refuse(`${model} has no pin.`);
  const want = pin.files[decodeURIComponent(file)];
  const probe = new Headers(init?.headers).has("Range");
  if (!want) {
    if (probe) return new Response(null, { status: 404, statusText: "No pin" });
    throw refuse(`${model} has no pin for ${file}.`);
  }
  const res = await globalThis.fetch(`https://huggingface.co/${model}/resolve/${pin.revision}/${file}`, init);
  if (probe || !res.ok) return res;
  const body = await res.arrayBuffer();
  const got = hex(await crypto.subtle.digest("SHA-256", body));
  if (got !== want) throw refuse(`${model} ${file} has SHA-256 ${got}, not the pinned ${want}.`);
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

export function pinModels(env: { fetch?: unknown; remotePathTemplate?: string }) {
  env.fetch = modelFetch;
  env.remotePathTemplate = PATH_TEMPLATE;
}
