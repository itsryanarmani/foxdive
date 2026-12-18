// Settings, in extension storage only. API keys never leave this browser
// except in the request to the provider the user picked. Keys sit under their
// own storage key, which only the background and the options page read; the
// content script never calls storage (a test checks the bundle). The limit:
// browsers let any script of the extension, content scripts included, read
// storage.local, and setAccessLevel exists only for storage.session, so a
// bug that ran code in the content script could still ask for them.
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
  /** The user's own details, one "Label: value" per line. Typing these on the task's first site needs no approval. */
  profile: string;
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
  profile: "",
  script: JSON.stringify([[{ tool: "say", text: "Pick a model in Foxdive Settings. This is the scripted demo planner." }, { tool: "read" }], [{ tool: "finish", summary: "Scripted demo: I read the page. Choose a model in Settings to give real goals." }]]),
  speculate: true,
};

/** The storage key for API keys, apart from the other settings. */
const KEYS = "foxdive-keys";

export async function loadSettings(): Promise<Settings> {
  const got = await api.storage.local.get(["settings", KEYS]);
  const settings = { ...DEFAULTS, ...got.settings, keys: { ...got.settings?.keys, ...got[KEYS] } };
  // Older builds kept keys inside `settings`: move them out once.
  if (got.settings?.keys && Object.keys(got.settings.keys).length) await save(settings);
  return settings;
}

async function save(s: Settings) {
  const { keys, ...rest } = s;
  await api.storage.local.set({ settings: { ...rest, keys: {} }, [KEYS]: keys });
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await loadSettings()), ...patch };
  await save(next);
  return next;
}
