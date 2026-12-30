/*
  How a reply's words come in as it is written. The library's own reveal (liner/pro/ai-kit/stream.ts) puts out a clump of two or three
  words twenty times a second, which on a screen that draws sixty or a hundred and twenty times reads as a stutter. Here each frame
  takes the words that are due by then, one or two of them, so a line fills evenly. The sums are apart from React and the page so the
  tests can run them; Streamed.tsx draws them.
*/

/** No more often than this: a word is due about every 14 ms, so a screen of 120 frames a second gains nothing from a redraw at each. */
export const LEAST_MS = 14;
/** After a gap longer than this (a busy moment, a hidden window, a wait for more words) the time starts again, or the gap's words would all land at once. */
const MOST_MS = 100;
/** How gently the pace follows the one asked for: most of the way there in a quarter of a second. */
const EASE_MS = 120;
/** How long a word's fade takes, with a little to spare (app.css .l-chunk): after it the word needs no element of its own. */
export const FADED_MS = 240;
/** Words that have faded are joined to the ones before them this many at a time: doing it one by one would redraw their line at every frame. */
export const JOIN_AT = 48;

export type Shown = {
  /** Characters shown so far. */
  end: number;
  /** Where each piece that may still be fading in begins, and when it came. */
  pieces: { at: number; came: number }[];
};
export type Clock = { last: number; carry: number; pace: number };

export const newClock = (): Clock => ({ last: 0, carry: 0, pace: 0 });

/** Where the next `take` words of `text` end, counted from `from`; the text's end when it has no more than those, or only space. */
export function wordsOn(text: string, from: number, take: number): number {
  const word = /\S+\s*/g;
  word.lastIndex = from;
  let end = from;
  for (let i = 0; i < take; i++) {
    const m = word.exec(text);
    if (!m) return text.length;
    end = m.index + m[0].length;
  }
  return end;
}

/**
  What shows at `now`, or null when nothing is due yet. `speed` is in words a second, and the pace eases to it, so a reply that has
  just ended speeds up rather than jumps. The clock is the caller's, and outlives any one text: new words come at every frame, and a
  clock begun again for each would never get to its first word.
*/
export function wordsAt(s: Shown, text: string, speed: number, clock: Clock, now: number): Shown | null {
  if (s.end >= text.length) return null;
  if (!clock.last || now - clock.last > MOST_MS) clock.last = now - LEAST_MS;
  const ms = now - clock.last;
  if (ms < LEAST_MS) return null;
  clock.last = now;
  clock.pace = clock.pace ? clock.pace + (speed - clock.pace) * (1 - Math.exp(-ms / EASE_MS)) : speed;
  clock.carry += (clock.pace * ms) / 1000;
  const take = Math.floor(clock.carry);
  if (take < 1) return null;
  clock.carry -= take;
  return { end: wordsOn(text, s.end, take), pieces: [...joined(s.pieces, now), { at: s.end, came: now }] };
}

/** The pieces that still need an element of their own: all of them until enough have faded, then only those that haven't. */
export function joined(pieces: Shown["pieces"], now: number): Shown["pieces"] {
  const fading = pieces.findIndex((p) => now - p.came < FADED_MS);
  const done = fading < 0 ? pieces.length : fading;
  return done < JOIN_AT ? pieces : pieces.slice(done);
}
