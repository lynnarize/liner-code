/*
  What Restore defaults in Settings puts back, place by place: a place's switches and choices, each to the engine's own default (engine/src/store.ts
  defaultSettings; one it has no word for goes unset, which is its default everywhere it is read). It holds no list of things a person
  made: accounts, keys, projects, permission rules, shortcuts, added models and servers are never in it, nor words they wrote. The
  engine refuses any other name (engine/src/api.ts, settings.restore).
  Some choices stay out on purpose. The language, since putting it back would load every window again in one the person may not read. The anonymous
  counts: turned off, only the person turns them on again. What a person may spend, who may come in from outside and how far panels reach: those
  go back one at a time, by the arrow beside each (BY_ITSELF). What a new session may do is on General too, and is put back only with Permissions.
  And which class each model was moved to, which is a list somebody made. What a restore still lets happen again is said in its notice
  (ui/src/app/settings/loosened.ts).
*/
import type { Settings } from "./index.ts";

export const RESTORES = {
  general: ["openIn", "start", "worktrees", "notify", "badge", "menuBar", "onLimit", "resumeAtReset", "compactAhead", "readGoKey", "precheck", "precheckModel", "shareEdits", "settleOnMerge", "settleOnRoutine", "settleDays"],
  // The rest of Appearance lives in the window, not the engine (ui/src/app/look.ts LOOK_DEFAULT).
  appearance: ["carryOn"],
  tools: ["claudeBilling", "cliSecondLook"],
  agents: ["picks", "review", "reviewRounds", "reviewSmall", "handOver", "pairEffort", "classWays", "defaultMode", "maxActiveSubagents", "swarmMaxActive", "swarmWorkerModel", "swarmReaderModel", "swarmReaderEffort", "swarmHibernateSec", "swarmWorkspace", "swarmStallMonitor", "swarmAutoPost"],
  permissions: ["defaultAccess", "guardDestructive"],
  vault: [],
  bots: ["showBots", "botDefaults", "botBackup"],
  projects: ["mergeMethod", "commitStyle", "branchPrefix", "followPrTemplates", "autoPull", "scanNewPrs", "worklistRefresh", "hosts", "trackers", "worktrees", "worktreePlace"],
  computers: ["trips", "newSessionsOn", "newBotsOn", "appSessionsOn"],
  connections: ["addonOffers"],
  plan: [],
  maintenance: ["cleanup", "updateApp", "updateTools", "keepAwake", "continueAfterRestart", "background"],
  about: ["showDemo"],
} as const satisfies Record<string, readonly (keyof Settings)[]>;

/** Settings put back only by the arrow beside their own name, never with the rest of their place. */
export const BY_ITSELF = ["budgetUsd", "capUsd", "addonNetwork", "outside", "mcpReach", "mcpStdioLevel"] as const satisfies readonly (keyof Settings)[];

/** A setting Restore defaults, or the arrow beside one setting's name, may put back. */
export type Restored = (typeof RESTORES)[keyof typeof RESTORES][number] | (typeof BY_ITSELF)[number];
/** What those settings were, for Undo: theirs alone, so nothing else of the settings is ever sent or put back with them. */
export type RestoredSettings = Partial<Pick<Settings, Restored>>;
export const RESTORED: ReadonlySet<string> = new Set([...Object.values(RESTORES).flat(), ...BY_ITSELF]);
