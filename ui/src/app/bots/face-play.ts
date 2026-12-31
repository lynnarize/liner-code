/*
  What a bot's face does, on bloub's own clips and blends (bloub/): how each state looks, the blink, the look towards the pointer and
  the hop. A face at rest is one still pose: bloub's idle breathes and drifts without end, and that would have the window drawn all
  day for a list of faces, so ours only blinks, when its moment comes (blink.ts). `moving` says whether another frame would differ
  from the last, and only then is one drawn (face-live.ts). A bot at work reads across its lines, for as long as it works.

  No React, no page and no alias imports here, so plain Node can test it (engine/test/bots-faces.test.ts). Times are in seconds.
*/
import { createPlaybackEngine } from "./bloub/animation/playback.ts";
import { findExpression } from "./bloub/catalog/expressions.ts";
import { APPEARANCE_DURATION } from "./bloub/constants.ts";
import type { Frame } from "./bloub/drawing.ts";
import type { Face } from "./bloub/geometry/face.ts";
import { lerp, pulse } from "./bloub/math.ts";
import { createClip, type Clip } from "./bloub/states/define.ts";
import { lookToward } from "./bloub/states/gaze.ts";
import { hop } from "./bloub/states/hop.ts";
import { sleep } from "./bloub/states/sleep.ts";
import { think } from "./bloub/states/think.ts";
import { work } from "./bloub/states/work.ts";
import { BLINK_MS } from "./blink.ts";
import { bodyOf } from "./face-bodies.ts";
import type { FaceState } from "./faces.ts";

/** One pose, its eyes free to turn to the pointer. */
const rest = createClip({ id: "rest", duration: 1, morph: 0.3, poster: 0, follow: true, pose() {} });
/**
  bloub's sleep, held at its poster: a paused bot sleeps for days, and nothing may be drawn all that while. It leans half as far as
  bloub's and isn't flattened, with its eyes lower and nearer the middle: a ghost looked squeezed, its eyes against its side (the
  owner, 2026-12-31), and a circle was an egg.
*/
const LIES = { yaw: -1, pitch: -18, turn: -5, squash: 0 };
const asleep: Clip = {
  ...sleep,
  pose(_seconds, appearance) {
    const { gaze, stance, ...eyes } = sleep.pose(sleep.posterFor(), appearance);
    return { ...eyes, gaze: { ...gaze, yaw: LIES.yaw, pitch: LIES.pitch }, stance: { ...stance, turn: LIES.turn, squash: LIES.squash } };
  },
};
/** bloub's idle blink as a gesture of its own: shut in the first third, held a moment, and open again. */
const blink = createClip({ id: "blink", duration: BLINK_MS / 1000, morph: 0, poster: 0.4, loop: false, pose: (progress, frame) => frame.shut(shutAt(progress)) });

const PLAYS: Record<FaceState, { clip: Clip; face: Face }> = {
  awake: { clip: rest, face: findExpression("natural") },
  working: { clip: work, face: findExpression("natural") },
  thinking: { clip: think, face: findExpression("natural") },
  asleep: { clip: asleep, face: findExpression("natural") },
};
/** A face that goes on moving for as long as it stands so. */
export const loops = (state: FaceState) => state === "working" || state === "thinking";
/** How long one round of that takes, in seconds. */
export const roundOf = (state: FaceState) => PLAYS[state].clip.duration;
/** How far shut the eyes are through a blink, from 0 to 1. `progress`: of the blink, from 0 to 1. */
export const shutAt = (progress: number) => pulse(progress, 0, 0.36, 0.45, 1);

/** How fast the eyes follow the pointer, a second, and when they count as there: bloub's own (its player/sampler.ts). */
const FOLLOW_RATE = 11;
const THERE = 0.002;
type Look = { x: number; y: number; strength: number };
const AHEAD: Look = { x: 0, y: 0, strength: 0 };

export type FacePlay = ReturnType<typeof playFace>;
export function playFace(first: { shape: string | undefined; state: FaceState }, now: number) {
  let { shape, state } = first;
  const { clip, face } = PLAYS[state];
  const engine = createPlaybackEngine({ state: clip, shape: bodyOf(shape), face, now });
  /** When the last blend, blink or hop is over, and when the clip it is on began. */
  let until = now;
  let began = now;
  let to: Look = AHEAD;
  let at: Look = AHEAD;
  let last = now;
  const target = () => (state === "awake" ? to : AHEAD);
  const quick = (now: number) => now < until || at !== target();
  return {
    /** Another body or another state: bloub blends from what shows now, so the newest always wins. */
    be(next: { shape: string | undefined; state: FaceState }, now: number) {
      if (next.shape !== shape) {
        shape = next.shape;
        engine.setShape(bodyOf(shape), now);
        until = Math.max(until, now + APPEARANCE_DURATION);
      }
      if (next.state === state) return;
      const [was, is] = [PLAYS[state], PLAYS[next.state]];
      state = next.state;
      if (is.clip !== was.clip) {
        engine.setState(is.clip, now, undefined);
        began = now;
        until = Math.max(until, now + is.clip.morph);
      }
      if (is.face !== was.face) {
        engine.setFace(is.face, now);
        until = Math.max(until, now + APPEARANCE_DURATION);
      }
    },
    /** One blink, while it is awake and nothing else plays. Says whether there is one to draw. */
    blink(now: number) {
      if (state !== "awake" || now < until) return false;
      engine.play(blink, now);
      until = now + blink.duration;
      return true;
    },
    hop(now: number) {
      if (state === "asleep") return;
      engine.play(hop, now);
      until = Math.max(until, now + hop.duration);
    },
    /** Where its eyes turn to (glance.ts), each way from -1 to 1, or nothing for ahead. Only an awake face looks. */
    look(next: { x: number; y: number } | undefined) {
      to = next ? { ...next, strength: 1 } : AHEAD;
    },
    /** Whether a frame after this one would be another picture. */
    moving: (now: number) => loops(state) || quick(now),
    /** The same, but for the loop of a bot at work, which is drawn less often. */
    quick,
    /** Whether its eyes are ahead and are to stay so: a blink then is the same every time (face-strip.ts). */
    ahead: () => at === AHEAD && target() === AHEAD,
    /** When the clip it is on began. */
    began: () => began,
    frame(now: number, size: number): Frame {
      const aim = target();
      const t = 1 - Math.exp(-FOLLOW_RATE * Math.min(0.1, Math.max(0, now - last)));
      last = now;
      if (at !== aim) {
        at = { x: lerp(at.x, aim.x, t), y: lerp(at.y, aim.y, t), strength: lerp(at.strength, aim.strength, t) };
        if (Math.max(Math.abs(at.x - aim.x), Math.abs(at.y - aim.y), Math.abs(at.strength - aim.strength)) < THERE) at = aim;
        // The eyes alone: bloub leans the body too, and all one saw of a face that moved under the pointer was the jump (the owner, 2026-12-27).
        engine.setLook(lookToward(at.x, at.y, at.strength), at.x);
      }
      return engine.sample(now, size);
    },
  };
}

/** An awake face with its eyes `shut` that far, from 0 to 1, looking ahead. */
export function lidFrame(shape: string | undefined, shut: number, size: number): Frame {
  const lids = createClip({ id: "lids", duration: 1, morph: 0, poster: 0, follow: true, pose: (_progress, frame) => frame.shut(shut) });
  return createPlaybackEngine({ state: lids, shape: bodyOf(shape), face: PLAYS.awake.face }).sample(0, size);
}

/** A face as it stands when nothing moves: bloub's own poster of the state. */
export function stillFrame(shape: string | undefined, state: FaceState, size: number): Frame {
  const { clip, face } = PLAYS[state];
  return createPlaybackEngine({ state: clip, shape: bodyOf(shape), face }).sample(clip.posterFor(), size);
}
