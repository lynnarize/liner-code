import type { HeadGaze } from "../geometry/face.ts";
import { lerp } from "../math.ts";

/** Gaze applied on top of the resting face. */
interface Look {
  /** Target horizontal turn in degrees. */
  readonly yaw: number;
  /** Target vertical turn in degrees. */
  readonly pitch: number;
  /** Blend from the resting direction at 0 to the target direction at 1. */
  readonly mix: number;
  /** Extra rotation in degrees subtracted from yaw after blending. */
  readonly spin: number;
  /** Strength of the automatic gaze drift from 0 to 1. */
  readonly wander: number;
  /** Blink strength from 0 (disabled) to 1 (full). */
  readonly blink: number;
}

/** Horizontal gaze in degrees at x = 1. */
const MAX_YAW = 21;
/** Upward gaze in degrees at y = -1. */
const MAX_PITCH = 15;
/** Fraction of idle gaze drift retained while following the pointer. */
const FOLLOW_WANDER = 0.07;

/** Use the expression's own gaze with normal drift and blinking. */
const NATURAL_LOOK: Look = {
  yaw: 0,
  pitch: 0,
  mix: 0,
  spin: 0,
  wander: 1,
  blink: 1,
};

/** The damped offsets already include strength. Apply it only once in directGaze. */
function lookToward(x: number, y: number, strength: number): Look {
  if (strength === 0) {
    return NATURAL_LOOK;
  }
  return {
    ...NATURAL_LOOK,
    yaw: (x / strength) * MAX_YAW,
    pitch: (y / strength) * -MAX_PITCH,
    mix: strength,
    wander: lerp(1, FOLLOW_WANDER, strength),
  };
}

/** Turn a resting gaze toward the target of a look, then add its spin. */
function directGaze({ yaw, pitch, roll }: HeadGaze, look: Look): HeadGaze {
  return {
    yaw: lerp(yaw, look.yaw, look.mix) - look.spin,
    pitch: lerp(pitch, look.pitch, look.mix),
    roll,
  };
}

export { NATURAL_LOOK, lookToward, directGaze };
export type { Look };
