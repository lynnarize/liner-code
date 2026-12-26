/*
  A running time as a mechanical stopwatch says it (Clock.tsx draws the wheels): whole seconds, so nothing moves faster than once a
  second, and two digits for what comes after the first unit, so the time keeps its width from 1m 00s to 9m 59s. Past an hour it
  says hours and minutes. It counts down to the second and never up to the next, so it says 1m 00s a full minute in and not before.
*/

/** "8s", "1m 05s", "1h 02m". */
export function stopwatch(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  const two = (n: number) => String(n).padStart(2, "0");
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${two(s % 60)}s` : `${Math.floor(m / 60)}h ${two(m % 60)}m`;
}

/** The same time by the minute, for what is not the live line's own clock: nothing under a minute, then "4m", "1h 5m". */
export function byMinute(seconds: number): string {
  const m = Math.floor(Math.max(0, seconds) / 60);
  return m < 1 ? "" : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

export type Piece = { key: string; digit: string } | { key: string; text: string };
/**
  The time's words as wheels and what stands between them. A wheel is known by what it counts ("s0" the seconds' last digit, "m1" the
  minutes' tens), never by its place in the words, so at a full minute the seconds' wheels stay the same two and roll on beside a new one.
*/
export function wheels(seconds: number): Piece[] {
  const s = Math.max(0, Math.floor(seconds));
  const counts = s < 60 ? ["s"] : s < 3600 ? ["m", "s"] : ["h", "m"];
  let unit = 0;
  // By its digits and not by its letters: the words may be in another language by now.
  return (stopwatch(s).match(/\d+|\D+/g) ?? []).flatMap((part): Piece[] => {
    if (!/\d/.test(part)) return [{ key: `after-${counts[unit - 1]}`, text: part }];
    const of = counts[unit++];
    return [...part].map((digit, i) => ({ key: `${of}${part.length - 1 - i}`, digit }));
  });
}

/** How long until the time says its next second, in ms: a tick is aimed at the second itself, so it can't drift off it and skip one. A touch past it, as a timer may come a hair early. */
export const untilNext = (since: number, now: number) => 1000 - (Math.max(0, now - since) % 1000) + 4;
