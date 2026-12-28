import type { Face } from "../geometry/face.ts";
import { directGaze } from "./gaze.ts";
import { performanceFor } from "./performance.ts";
import { createPose } from "./poses.ts";
import type { Appearance, Performance, Pose } from "./poses.ts";

/** Maximum fraction of a gesture spent blending out its predecessor. */
const HANDOFF_LIMIT = 0.41;

type ActionDirection = "left" | "right";

interface ClipSource<Id extends string> {
  id: Id;
  /** Duration and entry blend in seconds. Poster is a fraction of the clip. */
  duration: number;
  morph: number;
  handoffLimit?: number;
  poster: number;
  loop?: boolean;
  follow?: boolean;
  allowActions?: boolean;
  direction?: "same" | "opposite";
  protectBlink?: { until: number; tail?: number };
  takeover?: number;
  adapt?: boolean;
  pose(progress: number, pose: Performance): void;
}

/** Resolved playback policy. All times, including the poster offset, are in seconds. */
interface Clip<Id extends string = string> {
  readonly id: Id;
  readonly duration: number;
  readonly morph: number;
  readonly handoffLimit: number;
  readonly follow: boolean;
  readonly allowActions: boolean;
  readonly direction: ClipSource<Id>["direction"];
  readonly protectBlink: ClipSource<Id>["protectBlink"];
  durationFor(face: Face): number;
  /** Representative time in seconds. Omit the face for the base duration. */
  posterFor(face?: Face): number;
  pose(seconds: number, appearance: Appearance): Pose;
}

function createClip<Id extends string>(source: ClipSource<Id>): Clip<Id> {
  const { id, duration, poster, loop = true, follow = false, takeover = 0, adapt = true } = source;

  function pose(seconds: number, appearance: Appearance) {
    const elapsed = Math.max(0, seconds);
    const progress = (loop ? elapsed % duration : Math.min(elapsed, duration)) / duration;
    const profile = performanceFor(appearance.character, id, loop, adapt);
    const frame = createPose(appearance, profile, { progress, duration, elapsed, takeover });
    if (follow) {
      frame.gaze = directGaze(frame.gaze, appearance.look);
    }
    source.pose(progress, frame);
    const { gaze, gap, eyes, stance } = frame;
    return { gaze, gap, eyes, stance };
  }

  function durationFor(face: Face) {
    return duration * performanceFor(face, id, loop, adapt).time;
  }

  return {
    id,
    duration,
    durationFor,
    follow,
    pose,
    posterFor: (face) => poster * (face ? durationFor(face) : duration),
    morph: source.morph,
    handoffLimit: source.handoffLimit ?? HANDOFF_LIMIT,
    allowActions: source.allowActions ?? true,
    direction: source.direction,
    protectBlink: source.protectBlink,
  };
}

export { createClip };
export type { ActionDirection, Clip };
