/*
  When a page the app shows may slow down (pace.ts has it happen, contracts/src/pace.ts is what does it in the page). No DOM
  here, so node can test it (engine/test/pace.test.ts).
*/
import { PACE_SLOW } from "../../../contracts/src/pace.ts";

/** With the app in front, how long after your last touch of it a page still moves at every refresh. */
export const WATCHED_MS = 60_000;
/** The same with another app in front, and for a page an agent works on: only for as long as you point at the page itself. */
export const TOUCHED_MS = 5_000;

/**
  What a frame says of its page in `data-pace`: "small", drawn so small that it never needs every refresh; "canvas", one of many on
  Liner Design's canvas, where Play is what shows how it moves; "work", its session's agent is at work, when the computer has
  better uses for its power and you are more likely to read than to watch.
*/
export type PaceKind = "small" | "canvas" | "work" | undefined;
export type Watch = { /** Since you last touched the window. */ app: number; /** Since you last touched this page. */ page: number; /** The app is in front. */ front: boolean };

/** How many times a second a page may move: 0 for every refresh. */
export function paceOf(kind: PaceKind, w: Watch) {
  if (kind === "small" || kind === "canvas") return PACE_SLOW;
  if (w.page < TOUCHED_MS) return 0;
  return kind !== "work" && w.front && w.app < WATCHED_MS ? 0 : PACE_SLOW;
}
/** How long until that changes by itself, for the timer that looks again; null when only a touch can change it. */
export function paceEnds(kind: PaceKind, w: Watch) {
  if (paceOf(kind, w) !== 0) return null;
  const page = TOUCHED_MS - w.page;
  return kind !== "work" && w.front ? Math.max(page, WATCHED_MS - w.app) : page;
}
