// The foxdive package: the core for the extension, the web demo and Node.
export { Agent, actionLabel, userSourced, type AgentOptions, type Driver, type ViewOptions, type RunResult, type Timings } from "./agent.js";
export { approvalView, renderApproval, type ApprovalView } from "./approval-view.js";
export { act, fingerprint, resolve, settle } from "./actions.js";
export { memoryMemories, openMemories, hashEmbedder, type Memories } from "./memory.js";
export { documentDriver, mountFoxdive, type Mounted, type MountOptions } from "./mount.js";
export { Overlay, type MouseSpeed } from "./overlay/overlay.js";
export { PageRuntime, type PageOptions } from "./page.js";
export { firstMessages, nextUserMessage, SYSTEM } from "./prompt.js";
export { createProvider, isLocalURL, PRESETS, ProviderError, textProvider, type Preset, type PresetId, type ProviderConfig } from "./providers.js";
export { classify, createSafety, describeApproval, parseMoney, type Approval, type Safety } from "./safety.js";
export { parseScript, scriptedProvider, type ScriptTurn, type ScriptedProvider } from "./scripted.js";
export { createShield, type Shield, type ShieldSummary } from "./shield.js";
export { createPerceiver, formatEl, formatSnapshot, type Perceiver } from "./snapshot.js";
export { Speculator, type SpeculativeRun } from "./speculate.js";
export { ActionStream, pointTags, stripTags, toAction, type Parsed } from "./stream.js";
export { describeEntry, memoryTrail, openTrail, type Trail } from "./trail.js";
export type * from "./types.js";
