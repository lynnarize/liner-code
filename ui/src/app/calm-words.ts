/*
  How fast the words on a working turn's pill may change (Timeline.tsx LivePill). A very fast model starts a step every few
  hundredths of a second, and each one's words were gone before they could be read: "Running" and "Thinking" only flickered.
  So what the pill says stays long enough to read, then goes straight to what the turn is at by then, and the steps between are
  only in the list. No React in the rule itself, so plain Node can test it (engine/test/calm-words.test.ts).
*/
import { useEffect, useRef, useState } from "react";

/** How long words stay at least, once they show. */
export const WORDS_STAY = 900;
/** How long the turn must have been thinking before the pill says so: between two quick steps it thinks for a moment each time. */
export const THINKS_FOR = 400;

/** What the pill could say: `id` changes with the words; `brief` is for what only counts once it has lasted (thinking). */
export type Words = { id: string; brief?: boolean };

/** How long until `want` may take the place of what has shown since `shownAt`, when it was first wanted at `wantedAt`: 0 is now. */
export const waitFor = (want: Words, shownAt: number, wantedAt: number, now: number) => Math.max(0, shownAt + WORDS_STAY - now, want.brief ? wantedAt + THINKS_FOR - now : 0);

/** What to show of what the turn is at now: `want` itself, or for a moment longer what was shown before it. */
export function useCalm<T extends Words>(want: T): T {
  const [shown, setShown] = useState(() => ({ words: want, at: Date.now() }));
  const last = useRef(want);
  last.current = want;
  useEffect(() => {
    if (want.id === shown.words.id) return;
    const now = Date.now();
    const t = setTimeout(() => setShown({ words: last.current, at: Date.now() }), waitFor(want, shown.at, now, now));
    return () => clearTimeout(t);
  }, [want.id, shown]);
  // The same words with something else changed in them (their tooltip) need no wait.
  return want.id === shown.words.id ? want : shown.words;
}
