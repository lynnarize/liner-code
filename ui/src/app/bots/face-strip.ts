/*
  What of a face is drawn ahead, on one sheet of ready pictures that is then moved behind a hole of the face's size by the graphics
  process alone (face-live.ts): the lids of a blink, and one loop of a bot at work, 30 pictures a second. A picture that would move
  nothing by a quarter of a dot is left out and the one before it stays, and each is cut to what is drawn in it over the whole loop.

  No React, no page and no alias imports here, so plain Node can test it (engine/test/bots-faces-strip.test.ts).
*/
import { LIGHT_SPEED, TAU, VIEW_EXTENT } from "./bloub/constants.ts";
import type { Frame } from "./bloub/drawing.ts";
import { SAMPLE_ANGLES } from "./bloub/geometry/silhouette.ts";
import { lidFrame, playFace, roundOf, shutAt } from "./face-play.ts";
import type { FaceState, FaceStyle } from "./faces.ts";

/** The part of a picture that is kept, in dots of it. */
export type Cut = { x: number; y: number; w: number; h: number };
/** The sheet's `seconds` go round without end. Each of its pictures is of the moment `at` (seconds), and is the one to see from `shows` on (a share of the loop). */
export type LoopPlan = { seconds: number; pictures: { frame: Frame; at: number; shows: number }[]; cut: Cut };

const A_SECOND = 30;
const STILL = 0.25;

/**
  How long a loop is and how fast the sticker's light runs in it. The light has a round of its own, and both must close at once: the
  clip goes round once or twice for one round of the light, whichever changes the light's pace least, and the light gives way.
*/
export function loopOf(state: FaceState, style: FaceStyle): { seconds: number; light: number } {
  const round = roundOf(state);
  if (style !== "sticker") return { seconds: round, light: 1 };
  const pace = (rounds: number) => TAU / LIGHT_SPEED / (rounds * round);
  const rounds = Math.abs(pace(1) - 1) <= Math.abs(pace(2) - 1) ? 1 : 2;
  return { seconds: rounds * round, light: pace(rounds) };
}

/** Radii a finish draws past the body: a panel's rim and shadow, a sticker's paper, its shadow and its corner. */
const PAST: Record<FaceStyle, number> = { matrix: 0.2, sticker: 0.3, flat: 0.02 };
/** Grows to hold every outline it is shown, in dots. */
function cutter(style: FaceStyle, px: number) {
  const k = px / VIEW_EXTENT;
  let [left, top, right, bottom] = [px, px, 0, 0];
  return {
    hold({ transform: { x, y, scaleX, scaleY, roll }, body }: Frame) {
      const [cos, sin] = [Math.cos(roll), Math.sin(roll)];
      for (let i = 0; i < body.radii.length; i += 4) {
        const dx = body.radii[i] * Math.cos(SAMPLE_ANGLES[i]) * scaleX;
        const dy = body.radii[i] * Math.sin(SAMPLE_ANGLES[i]) * scaleY;
        const [at, down] = [(x + dx * cos - dy * sin) * k + px / 2, (y + dx * sin + dy * cos) * k + px / 2];
        [left, right, top, bottom] = [Math.min(left, at), Math.max(right, at), Math.min(top, down), Math.max(bottom, down)];
      }
    },
    /**
      The graphics process works a finish's edges out for two dots by two at a time, counted from a picture's lower left corner, so each cell
      starts and ends on such a pair: a dot off, and the panel's rim comes out another shade than the face drawn as it goes has.
    */
    cut(step = 2): Cut {
      const past = PAST[style] * k + 2;
      const even = (v: number) => 2 * Math.floor(v / 2);
      const x = even(Math.max(0, left - past));
      const y = even(Math.max(0, top - past) - (px % 2)) + (px % 2);
      const to = (v: number) => step * Math.ceil(v / step);
      return { x, y, w: to(Math.min(px, right + past) - x), h: to(Math.min(px, bottom + past) - y) };
    },
  };
}

/** Where points of the outline and the eyes are, and the sticker's light, in dots: what must have moved for a picture to be another. */
function marks({ transform: { x, y, scaleX, scaleY, roll }, body, eyes }: Frame, px: number, light: number | undefined): number[] {
  const k = px / VIEW_EXTENT;
  const [cos, sin] = [Math.cos(roll), Math.sin(roll)];
  const out: number[] = light === undefined ? [] : [0.54 * Math.sin(light * LIGHT_SPEED) * k];
  const put = (px: number, py: number) => out.push((x + px * scaleX * cos - py * scaleY * sin) * k, (y + px * scaleX * sin + py * scaleY * cos) * k);
  for (let i = 0; i < body.radii.length; i += 32) put(body.radii[i] * Math.cos(SAMPLE_ANGLES[i]), body.radii[i] * Math.sin(SAMPLE_ANGLES[i]));
  for (const eye of eyes) for (let i = 0; i < eye.points.length; i += 5) put(eye.points[i].x, eye.points[i].y);
  return out;
}

/** The loop of a working or thinking face, looked through a picture at a time so that a frame can stop between two. `light`: the sticker's clock at a moment of the loop. */
export function* planLoop(o: { shape: string | undefined; state: FaceState; style: FaceStyle; px: number; size: number; light: (seconds: number) => number }): Generator<void, LoopPlan> {
  const { seconds } = loopOf(o.state, o.style);
  const n = Math.round(seconds * A_SECOND);
  const play = playFace(o, 0);
  const box = cutter(o.style, o.px);
  const pictures: LoopPlan["pictures"] = [];
  let last: number[] | undefined;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * seconds;
    const frame = play.frame(t, o.size);
    box.hold(frame);
    const now = marks(frame, o.px, o.style === "sticker" ? o.light(t) : undefined);
    if (!last || now.length !== last.length || now.some((v, j) => Math.abs(v - last![j]) >= STILL)) {
      pictures.push({ frame, at: t, shows: i / n });
      last = now;
    }
    yield;
  }
  return { seconds, pictures, cut: box.cut() };
}

/** The pictures of a blink: open first, then seven ever more shut. They serve both ways, there and back. */
const LIDS = 7;
export const LID_FRAMES = LIDS + 1;
export const lid = (shape: string | undefined, i: number, size: number) => lidFrame(shape, i / LIDS, size);
/** Which of them shows when, in twelve steps of a blink. */
export const BLINK_STEPS = Array.from({ length: 12 }, (_, i) => Math.round(shutAt((i + 0.5) / 12) * LIDS));
export function lidCut(shape: string | undefined, style: FaceStyle, px: number, size: number): Cut {
  const box = cutter(style, px);
  box.hold(lidFrame(shape, 0, size));
  // By sixteens, so that most bodies' sheets are of one size: each change of the surface's size costs as much as drawing a face.
  return box.cut(16);
}

/** How many pictures go side by side on a sheet of `n`: about as many as go down it, whichever number leaves the fewest places empty. */
export function across(n: number): number {
  const empty = (row: number) => Math.ceil(n / row) * row - n;
  let best = Math.ceil(Math.sqrt(n));
  for (let row = Math.ceil(0.7 * Math.sqrt(n)); row <= 1.4 * Math.sqrt(n); row++) if (empty(row) < empty(best)) best = row;
  return best;
}
/** What a sheet of `n` pictures takes, in bytes, its empty places too. */
export const bytesOf = (n: number, { w, h }: Cut) => across(n) * w * Math.ceil(n / across(n)) * h * 4;
