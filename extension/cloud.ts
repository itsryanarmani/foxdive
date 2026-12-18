// Which settings send page text off this computer. Kept free of browser APIs
// so the tests can load it.
import { isLocalURL, PRESETS, type PresetId } from "../src/providers.js";

const CLOUD: ReadonlySet<PresetId> = new Set<PresetId>(["cerebras", "groq", "claude", "gemini"]);

/**
 * True when the preset sends page text off this computer: a cloud preset, or
 * a local one (Ollama, llama-server) pointed at a base URL that is not loopback.
 */
export function sendsOffDevice(id: PresetId, baseURL?: string): boolean {
  if (CLOUD.has(id)) return true;
  const p = PRESETS.find((x) => x.id === id);
  if (!p || p.kind === "browser" || p.kind === "scripted") return false;
  return !isLocalURL(baseURL || p.baseURL);
}
