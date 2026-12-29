/*
  When a page the app shows may slow down (pace.ts has it happen, contracts/src/pace.ts is what does it in the page). No DOM
  here, so node can test it (engine/test/pace.test.ts).
*/
import { PACE_SLOW } from "../../../contracts/src/pace.ts";

/** With the app in front, how long after your last touch of it a page still moves at every refresh. */
export const WATCHED_MS = 60_000;
/** The same with another app in front, and for a page an agent works on: only for as long as you point at the page itself. */
export const TOUCHED_MS = 5_000;

/** How long a page that is to stand still may draw first: its scene comes together over its first frames. */
export const STILL_MS = 2_500;
/** Times a second for one that stands still: the next drawing is hours away. Not 0, which is every refresh. */
export const PACE_STILL = 0.0001;

/**
  What a frame says of its page in `data-pace`: "small", drawn so small that it never needs every refresh; "canvas", one of many on
  Liner Design's canvas, where Play is what shows how it moves; "still", a preview that is a picture of the page and no more: it
  draws at first and then not again; "work", its session's agent is at work, when the computer has
  better uses for its power and you are more likely to read than to watch.
*/
export type PaceKind = "small" | "canvas" | "still" | "work" | undefined;
export type Watch = { /** Since you last touched the window. */ app: number; /** Since you last touched this page. */ page: number; /** Since this page loaded. */ loaded?: number; /** The app is in front. */ front: boolean };

/** How many times a second a page may move: 0 for every refresh. */
export function paceOf(kind: PaceKind, w: Watch) {
  if (kind === "small" || kind === "canvas") return PACE_SLOW;
  if (kind === "still") return (w.loaded ?? 0) < STILL_MS ? PACE_SLOW : PACE_STILL;
  if (w.page < TOUCHED_MS) return 0;
  return kind !== "work" && w.front && w.app < WATCHED_MS ? 0 : PACE_SLOW;
}
/** How long until that changes by itself, for the timer that looks again; null when only a touch can change it. */
export function paceEnds(kind: PaceKind, w: Watch) {
  if (kind === "still") return (w.loaded ?? 0) < STILL_MS ? STILL_MS - (w.loaded ?? 0) : null;
  if (paceOf(kind, w) !== 0) return null;
  const page = TOUCHED_MS - w.page;
  return kind !== "work" && w.front ? Math.max(page, WATCHED_MS - w.app) : page;
}
