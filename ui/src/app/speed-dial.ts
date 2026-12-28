/*
  Where things stand on the speed's dial (Speed.tsx): a half circle from 10 to 2000 tokens a second, each ten times as far as the last, so
  a model at 40 and one at 1300 both read. In the drawing's own px, apart from the page so it can be tested. And which turn the pop-up is of.
*/
import type { SpeedInsight, Thread } from "../../../contracts/src/index.ts";

type Last = NonNullable<SpeedInsight["last"]>;
/**
  What the pop-up says, all of one turn. It goes by the session, not by whether words come right now: a turn that runs a step between them runs
  still, and so does one that waits on you, until its record is there. A turn that runs begins with no figure, since the one the line keeps is of
  the turn before; the facts are of the turn the figure is of (speedInsight), once it is over. `fresh`: what the engine said was asked in this turn.
*/
export function ofOneTurn(t: Pick<Thread, "status" | "held" | "turns" | "speed">, info: SpeedInsight | undefined, fresh: boolean): { running: boolean; s: NonNullable<Thread["speed"]>; last?: Last } {
  const running = t.status === "running" || (t.status === "waiting" && t.held !== "review" && info?.last?.turn !== t.turns);
  const s = t.speed && (!running || t.speed.turn === t.turns) ? t.speed : { tps: 0 };
  return { running, s, ...(!running && fresh && info?.last ? { last: info.last } : {}) };
}
/** A turn's facts, in seconds and tokens, but for those that would read as 0: a first word that came at once, a turn that wrote nothing. */
export const factsOf = (last: Pick<Last, "first" | "seconds" | "outputTokens">): { first?: number; seconds?: number; wrote?: number } => ({
  ...(last.first !== undefined && last.first >= 50 ? { first: last.first / 1000 } : {}),
  ...(last.seconds >= 0.05 ? { seconds: last.seconds } : {}),
  ...(last.outputTokens > 0 ? { wrote: last.outputTokens } : {}),
});

export const LOW = 10;
export const HIGH = 2000;
export const DIAL = { w: 268, h: 158, x: 134, y: 138 } as const;

/** How far along the dial a speed is, 0 to 1. Slower than its start or faster than its end stays on it. */
export const alongOf = (tps: number) => (tps > LOW ? Math.min(1, Math.log(tps / LOW) / Math.log(HIGH / LOW)) : 0);

/** The point that far along a ring of radius `r`. */
export function pointAt(along: number, r: number): { x: number; y: number } {
  const turn = Math.PI * (1 - along);
  return { x: +(DIAL.x + r * Math.cos(turn)).toFixed(2), y: +(DIAL.y - r * Math.sin(turn)).toFixed(2) };
}

/** A ring's whole path, from its start at the left over the top to its end: the fill is as much of it as the speed is along. */
export const ringOf = (r: number) => `M${DIAL.x - r} ${DIAL.y}A${r} ${r} 0 0 1 ${DIAL.x + r} ${DIAL.y}`;

/** The short line across a ring `w` thick at the usual speed, a little out past both its edges. */
export function usualOf(tps: number, r: number, w: number): string {
  const from = pointAt(alongOf(tps), r - w / 2 - 2.5);
  const to = pointAt(alongOf(tps), r + w / 2 + 2.5);
  return `M${from.x} ${from.y}L${to.x} ${to.y}`;
}

/** The figures beside the dial, round its outside; the first stands under the ring's start. */
export const SCALE = [
  { tps: 10, x: DIAL.x - 117, y: DIAL.y + 15 },
  ...[100, 1000].map((tps) => {
    const { x, y } = pointAt(alongOf(tps), 128);
    return { tps, x, y: +(y + 2).toFixed(2) };
  }),
];
