/*
  One message on another model (the prompt check's "Use <fast model>", Precheck.tsx): the session goes on with its own after it. The
  engine keeps the way back (Thread.onceFrom), so while that message runs the box still shows, and changes, what the session itself
  runs. No React and no alias imports, so plain Node can test it.
*/
import type { Thread } from "../../../contracts/src/index.ts";

/** Who works, as the picker reads and changes it (Composer.tsx RunSettings): only what this looks at. */
export type Runs = { agent: string; sidekick?: string; model?: string; effort: string };

/** What the session runs by itself: while one message is on its way on another model, what it goes back to and not that one. `usual`: its agent's own effort, where the session has none. */
export function ownRuns<T extends Runs>(now: T, from: Thread["onceFrom"], usual = ""): T {
  if (!from) return now;
  return { ...now, ...(now.model === from.once ? { model: from.model } : {}), ...(from.onceEffort !== undefined && now.effort === from.onceEffort ? { effort: from.effort ?? usual } : {}) };
}
