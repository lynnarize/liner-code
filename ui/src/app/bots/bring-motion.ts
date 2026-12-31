/*
  How bots fly from their old apps into Liner Code in the first import (BringBots.tsx): where everything stands on a stage of
  520 by 520, the pop-up's own size, and where each bot is at a moment, as plain numbers. A window too small for it scales the stage.
  No React and no alias imports, so plain Node can test it (engine/test/bots-bring.test.ts).
*/
export const STAGE = { w: 520, h: 520 };
/** A face as it is drawn; every other size of it is a scale of this one. */
export const FACE = 64;
/** The place that a face of that size stands in. */
const SEAT = 72;
/** The most bots that fly one by one. Past that the last place says how many more came, so a long list never takes a minute. */
export const FLY_MAX = 12;
export type At = { x: number; y: number; s: number; op: number };

const c01 = (x: number) => Math.max(0, Math.min(1, x));
const mix = (a: number, b: number, x: number) => a + (b - a) * x;
const out = (x: number) => 1 - (1 - c01(x)) ** 4;
const inOut = (v: number) => {
  const x = c01(v);
  return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
};

/** The first leaves after this, each flight takes FLY_S, and the next leaves before the last has landed. */
const FIRST_S = 0.35;
const FLY_S = 1.15;
const eachS = (n: number) => Math.min(0.82, 4.4 / Math.max(1, n));
/** How many of `n` bots are drawn: those past the last place are counted there. */
export const flown = (n: number) => (n > FLY_MAX ? FLY_MAX - 1 : n);
/** When the last has landed and rested a moment, in seconds. */
export const flightS = (n: number) => FIRST_S + eachS(flown(n)) * (flown(n) - 1) + FLY_S;

/** The places they land in: one row of up to five, else two rows, the last one short. */
export function seats(n: number): { x: number; y: number; size: number }[] {
  const all = Math.min(n, FLY_MAX);
  if (all <= 5) return Array.from({ length: all }, (_, i) => ({ x: STAGE.w / 2 + (i - (all - 1) / 2) * 92, y: 216, size: SEAT }));
  const top = Math.ceil(all / 2);
  return Array.from({ length: all }, (_, i) => {
    const [row, at, of] = i < top ? [0, i, top] : [1, i - top, all - top];
    return { x: STAGE.w / 2 + (at - (of - 1) / 2) * 78, y: 178 + row * 86, size: 54 };
  });
}
/** Where the apps they leave stand, side by side. */
export const doors = (n: number) => Array.from({ length: n }, (_, i) => ({ x: STAGE.w / 2 + (i - (n - 1) / 2) * Math.min(130, 440 / n), y: 62 }));

type Way = { from: { x: number; y: number }; to: { x: number; y: number; size: number } };
/** Down a curve from its app to its place. `q`: how far the flight is, 0 to 1. */
function along({ from, to }: Way, q: number) {
  const e = inOut(q);
  const r = 1 - e;
  const bend = to.x > from.x + 1 ? -34 : to.x < from.x - 1 ? 34 : 44;
  const cy = mix(from.y, to.y, 0.4);
  return { x: r ** 3 * from.x + 3 * r * r * e * (from.x + bend) + 3 * r * e * e * to.x + e ** 3 * to.x, y: r ** 3 * from.y + 3 * r * r * e * cy + 3 * r * e * e * cy + e ** 3 * to.y, e };
}
/** How far bot `i` of `n` is, `t` seconds in: under 0 before it leaves, over 1 once it is there. */
const progress = (i: number, n: number, t: number) => (t - FIRST_S - i * eachS(flown(n))) / FLY_S;

/** How many have landed. */
export const landed = (n: number, t: number) => Array.from({ length: flown(n) }, (_, i) => i).filter((i) => progress(i, n, t) > 0.9).length;
/** The one in the air that the words name: the first that hasn't landed. */
export const flying = (n: number, t: number) => Math.min(flown(n) - 1, landed(n, t));
/** The bar under them, 0 to 1. */
export const across = (n: number, t: number) => inOut((t - FIRST_S) / (flightS(n) - FIRST_S));

export function faceAt(way: Way, i: number, n: number, t: number): At {
  const full = way.to.size / SEAT;
  const q = progress(i, n, t);
  if (q <= 0) return { ...way.from, s: 0.2, op: 0 };
  const p = along(way, q);
  // It settles with one small swell as it lands.
  const swell = Math.sin(c01((q - 0.86) / 0.14) * Math.PI) * 0.045;
  return { x: p.x, y: p.y, s: mix(0.34, full, out(p.e * 1.1)) + swell, op: c01((p.e - 0.03) / 0.09) };
}
/** How many patches of light one bot leaves behind it. */
export const TRAIL = 14;
export function trailAt(way: Way, i: number, n: number, t: number, k: number): At | null {
  const q = progress(i, n, t);
  const lag = q - (k + 1) * 0.02;
  if (lag <= 0.03 || q >= 1.25) return null;
  const p = along(way, lag);
  const near = 1 - (k + 1) / (TRAIL + 1);
  return { x: p.x, y: p.y, s: mix(0.25, 0.85, near) * mix(0.5, 1, p.e) * (way.to.size / SEAT), op: near * 0.36 * (1 - c01((lag - 0.72) / 0.26)) * c01(p.e / 0.08) };
}
/** The parts that follow the one the words name, the `k`th of them. */
export function partAt(way: Way, i: number, n: number, t: number, k: number): At | null {
  const lag = progress(i, n, t) - 0.13 - k * 0.075;
  if (lag <= 0.04 || lag >= 0.8) return null;
  const p = along(way, lag);
  return { x: p.x + (k % 2 ? 1 : -1) * 11 * Math.sin(p.e * Math.PI), y: p.y, s: 1 - 0.4 * c01((p.e - 0.8) / 0.2), op: c01((p.e - 0.05) / 0.08) * (1 - c01((p.e - 0.86) / 0.1)) };
}

/** Once they are here they rise into one line over the words, from the places they landed in. */
export const RISE_S = 1.5;
export function lineAt(way: Way, i: number, n: number, t: number): At {
  const all = flown(n);
  const gap = Math.min(76, 440 / all);
  const e = out((t - Math.min(i * 0.055, 0.45)) / 0.95);
  const full = way.to.size / SEAT;
  return { x: mix(way.to.x, STAGE.w / 2 + (i - (all - 1) / 2) * gap, e), y: mix(way.to.y, 70, e) - 12 * Math.sin(e * Math.PI), s: mix(full, Math.min(1, gap / 70), e), op: 1 };
}
export const placed = (p: At) => `translate(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px) scale(${p.s.toFixed(4)})`;
