/*
  The ticks for your prompts at the chat's edge (Session.tsx PromptMap): which prompt you are reading under, and how many ticks there
  is room for. The sums alone, so the tests run them (engine/test/prompt-at.test.ts).
*/

/**
  Of `count` boxes one under the other, the last whose top is at `line` or above it; -1 when none is. It halves what is left at each
  look, so a chat of a thousand turns is measured ten times and not a thousand, which a scroll does at every frame.
*/
export function lastAtOrAbove(count: number, topOf: (i: number) => number, line: number): number {
  let lo = 0;
  let hi = count - 1;
  let at = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (topOf(m) <= line) (at = m), (lo = m + 1);
    else hi = m - 1;
  }
  return at;
}

/** Ticks are 2 high: with their middles nearer than this they run into one bar. */
const APART = 5;
/**
  How many ticks a column this high has room for: one a prompt, and past that neighbours share one. One not measured yet has one each;
  one with no height left, under a tall ask over the message box, has two, where all of them ran out of the chat.
*/
export const tickCount = (prompts: number, height: number | undefined) => (height === undefined ? prompts : Math.min(prompts, Math.max(2, Math.floor(height / APART) + 1)));
/** The tick a prompt stands under: its own, or with fewer ticks than prompts the one nearest its place in the column. */
export const tickOf = (i: number, prompts: number, ticks: number) => (ticks >= prompts ? i : Math.round((i / (prompts - 1)) * (ticks - 1)));
/** The first and the last prompt of each tick, in order. */
export function tickGroups(prompts: number, ticks: number): { first: number; last: number }[] {
  const out: { first: number; last: number }[] = [];
  for (let i = 0; i < prompts; i++) {
    const m = tickOf(i, prompts, ticks);
    if (out[m]) out[m].last = i;
    else out[m] = { first: i, last: i };
  }
  return out;
}
