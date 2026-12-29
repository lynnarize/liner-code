/*
  How fast a model writes, from the words its tool streams: when its first word came, and the words that came within WRITING_GAP_MS of
  the one before with the time between them. A word that starts a run of them (the first, or after a step ran) has no time of its own to
  be counted over, so it isn't counted. One for a session's turn and one for each brief of its sidekick (runtime.ts).
*/
import { CHARS_PER_TOKEN, WRITING_GAP_MS, WRITING_MIN_S } from "../../contracts/src/index.ts";

/** About how often a figure is said while it writes. */
const SAID_MS = 1000;

export function writingPace(now: () => number = Date.now) {
  let first = 0;
  let last = 0;
  let ms = 0;
  let chars = 0;
  let said = 0;
  return {
    /** Words came. Its speed so far, in whole tokens a second, about once a second and once there is enough to time; else undefined. */
    wrote(delta: string): number | undefined {
      const at = now();
      if (!first) first = at;
      else if (at - last < WRITING_GAP_MS) {
        ms += at - last;
        chars += delta.length;
      }
      last = at;
      if (at - said < SAID_MS || ms < WRITING_MIN_S * 1000) return undefined;
      said = at;
      return Math.round(chars / CHARS_PER_TOKEN / (ms / 1000));
    },
    /** What goes on its usage record: how long its first word took from `started`, the seconds it wrote and about how many tokens in them. Nothing of what never came. */
    record: (started: number): { first?: number; writing?: number; wrote?: number } => ({ ...(first ? { first: Math.max(0, first - started) } : {}), ...(ms ? { writing: ms / 1000, wrote: Math.round(chars / CHARS_PER_TOKEN) } : {}) }),
  };
}
