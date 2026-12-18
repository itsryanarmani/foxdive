// Settings, in extension storage only. API keys never leave this browser
// except in the request to the provider the user picked.
import type { MouseSpeed } from "../src/overlay/overlay.js";
import type { PresetId } from "../src/providers.js";
import { api } from "./api.js";

export interface Settings {
  preset: PresetId;
  keys: Partial<Record<PresetId, string>>;
  models: Partial<Record<PresetId, string>>;
  baseURLs: Partial<Record<PresetId, string>>;
  speed: MouseSpeed;
  /** Spending cap per task, in cents. */
  capMinor: number;
  speak: boolean;
  instructions: string;
  /** JSON script for the scripted planner. */
  script: string;
  /** Act on partial voice transcripts. */
  speculate: boolean;
}

export const DEFAULTS: Settings = {
  preset: "scripted",
  keys: {},
  models: {},
  baseURLs: {},
  speed: "normal",
  capMinor: 5000,
  speak: false,
  instructions: "",
  script: JSON.stringify([[{ tool: "say", text: "Pick a model in Foxdive Settings. This is the scripted demo planner." }, { tool: "read" }], [{ tool: "finish", summary: "Scripted demo: I read the page. Choose a model in Settings to give real goals." }]]),
  speculate: true,
};

export async function loadSettings(): Promise<Settings> {
  const { settings } = await api.storage.local.get("settings");
  return { ...DEFAULTS, ...settings };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await loadSettings()), ...patch };
  await api.storage.local.set({ settings: next });
  return next;
}
