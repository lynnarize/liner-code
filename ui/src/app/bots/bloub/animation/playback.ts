import { sameExpression, sameGaze } from "../catalog/expressions.ts";
import { APPEARANCE_DURATION } from "../constants.ts";
import { footOffset } from "../geometry/body.ts";
import type { Lean } from "../geometry/body.ts";
import { blendGaze } from "../geometry/face.ts";
import type { Face } from "../geometry/face.ts";
import { blendShapes } from "../geometry/shape.ts";
import type { FittedShape } from "../geometry/shape.ts";
import { ease, ramp } from "../math.ts";
import type { ActionDirection, Clip } from "../states/define.ts";
import { NATURAL_LOOK } from "../states/gaze.ts";
import type { Look } from "../states/gaze.ts";
import { createLoop } from "./loop.ts";
import { blendPoses, capturePose, renderFrame } from "./snapshot.ts";
import type { CapturedPose } from "./snapshot.ts";
import { appearanceWeight, createTween } from "./tween.ts";

interface PlaybackOptions {
  readonly state: Clip;
  readonly shape: FittedShape;
  readonly face: Face;
  readonly now?: number;
  readonly idleOffset?: number;
}

type Loop = ReturnType<typeof createLoop>;

type Departure = ReturnType<Loop["leave"]> | { snapshot: CapturedPose; hasGesture: boolean };

/** Animate the old expression until a second change interrupts the blend. */
interface ExpressionFade {
  readonly start: number;
  readonly from: Face | CapturedPose;
}

interface Gesture {
  readonly clip: Clip;
  readonly startedAt: number;
  readonly duration: number;
  readonly direction: -1 | 1;
  readonly character: Face;
  readonly interrupted: { pose: CapturedPose; duration: number } | undefined;
}

/** Shared timeline for validated inputs from the player and the headless engine. */
function createPlaybackEngine(options: PlaybackOptions) {
  const { shape, face, idleOffset = 0 } = options;
  const shapes = createTween(shape, blendShapes);
  const gaze = createTween(face.gaze, blendGaze);
  let character = face;
  let expressionFade: ExpressionFade | undefined;
  let look = NATURAL_LOOK;
  let targetX = 0;
  let lean: Lean | undefined;
  let active = createLoop(options.state, options.now ?? 0, idleOffset);
  let departure: Departure | undefined;
  let gesture: Gesture | undefined;

  function outgoingAt(now: number) {
    return now < active.morphEnd ? departure : undefined;
  }

  function hasCapturedGesture(outgoing: typeof departure) {
    return !!outgoing && "snapshot" in outgoing && outgoing.hasGesture;
  }

  function gestureAt(now: number) {
    return gesture && now < gesture.startedAt + gesture.duration
      ? gesture
      : undefined;
  }

  function fadeAt(now: number) {
    return expressionFade && now < expressionFade.start + APPEARANCE_DURATION
      ? expressionFade
      : undefined;
  }

  function appearanceAt(now: number, rest = character) {
    return { character: rest, eyes: rest.eyes, gap: rest.gap, gaze: gaze.at(now), look };
  }

  function stateAt(
    now: number,
    rest: Face,
    previous: typeof departure,
    voice = active.voiceAt(now),
  ) {
    const input = appearanceAt(now, rest);
    const arriving = active.pose(now, input, voice);
    if (!previous) {
      return arriving;
    }
    const leaving =
      "snapshot" in previous ? previous.snapshot(arriving.gaze) : previous.pose(now, input);
    return blendPoses(leaving, arriving, ease(now, active.startedAt, active.morphEnd));
  }

  function loopAt(now: number, previous: typeof departure, voice = active.voiceAt(now)) {
    const arriving = stateAt(now, character, previous, voice);
    const fade = fadeAt(now);
    if (!fade) {
      return arriving;
    }
    const { from } = fade;
    const interrupted = typeof from === "function";
    const leaving = interrupted ? from(arriving.gaze) : stateAt(now, from, previous, voice);
    return blendPoses(leaving, arriving, appearanceWeight(now, fade.start, interrupted));
  }

  function baseAt(now: number) {
    const voice = active.voiceAt(now);
    const base = loopAt(now, outgoingAt(now), voice);
    return { base, voice, silhouette: shapes.at(now) };
  }

  function visibleAt(now: number, { base, voice, silhouette } = baseAt(now)) {
    const action = gestureAt(now);
    if (!action) {
      return base;
    }

    // Pose the action on the live eyes and stance. Only authored channels change.
    const { clip, duration, interrupted, direction } = action;
    const elapsed = now - action.startedAt;
    const phase = elapsed / duration;
    const accent = clip.pose(phase * clip.duration, {
      ...base,
      footOffset: () => footOffset(silhouette, base.stance, lean),
      look,
      direction,
      character: action.character,
      ...voice,
    });
    if (interrupted && elapsed < interrupted.duration) {
      // Cubic easing limits the peak speed of the handoff.
      const u = ramp(elapsed, 0, interrupted.duration);
      return blendPoses(interrupted.pose(base.gaze), accent, u * u * (3 - 2 * u));
    }
    return accent;
  }

  function fixedDirection(clip: Clip, side?: ActionDirection): -1 | 1 | undefined {
    if (!clip.direction) {
      return 1;
    }
    if (side) {
      return side === "left" ? -1 : 1;
    }
    if (active.state.follow && targetX !== 0) {
      return targetX < 0 ? -1 : 1;
    }
  }

  function play(clip: Clip, now: number, side?: ActionDirection) {
    if (!active.state.allowActions) {
      return;
    }
    const playing = gestureAt(now);
    const duration = clip.durationFor(character);
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new RangeError("Invalid action duration");
    }

    const previous = outgoingAt(now);
    const releasing = hasCapturedGesture(previous);
    const handoff = clip.morph > 0 && (releasing || !!playing);
    let direction = fixedDirection(clip, side);
    let frame: ReturnType<typeof baseAt> | undefined;
    let interrupted: Gesture["interrupted"];
    if (!direction || handoff) {
      frame = baseAt(now);
      const visible = visibleAt(now, frame);
      const facingLeft = visible.gaze.yaw < 0;
      const turnLeft = clip.direction === "opposite" ? !facingLeft : facingLeft;
      direction ??= turnLeft ? -1 : 1;
      if (releasing) {
        frame.base = loopAt(now, undefined, frame.voice);
      }
      if (handoff) {
        const remaining = releasing ? active.morphEnd - now : 0;
        interrupted = {
          pose: capturePose(visible, frame.base.gaze),
          duration: Math.min(Math.max(clip.morph, remaining), duration * clip.handoffLimit),
        };
      }
    }
    // A captured gesture must blend out only once.
    if (releasing) {
      departure = undefined;
    }

    const protection = clip.protectBlink;
    const until = protection ? now + duration * protection.until + (protection.tail ?? 0) : now;
    active.protect(now, until);
    if (previous && "protect" in previous) {
      previous.protect(now, until);
    }

    gesture = {
      clip,
      duration,
      direction,
      character,
      interrupted,
      startedAt: now,
    };
    return frame;
  }

  function setState(next: Clip, now: number, level: number | undefined) {
    const incoming = createLoop(next, now, idleOffset, level);
    const previous = outgoingAt(now);
    const playing = gestureAt(now);
    // Only live expressions can follow a new loop. A snapshot owns the whole stance.
    if (playing || previous || typeof fadeAt(now)?.from === "function") {
      const visible = next.morph > 0 ? visibleAt(now) : undefined;
      departure = visible && {
        snapshot: capturePose(visible, incoming.pose(now, appearanceAt(now)).gaze),
        hasGesture: !!playing || hasCapturedGesture(previous),
      };
      expressionFade = undefined;
    } else {
      departure = next.morph > 0 ? active.leave(now) : undefined;
    }
    gesture = undefined;
    active = incoming;
  }

  function setLook(next: Look, horizontal = next.mix > 0 ? next.yaw : 0, tilt?: Lean) {
    look = next;
    targetX = horizontal;
    lean = tilt;
  }

  function setFace(next: Face, now?: number) {
    if (next === character) {
      return;
    }
    if (!sameExpression(character, next)) {
      expressionFade =
        now === undefined ? undefined : { start: now, from: previousExpression(next, now) };
    }
    if (!sameGaze(character.gaze, next.gaze)) {
      gaze.redirect(next.gaze, now);
    }
    character = next;
  }

  function previousExpression(next: Face, now: number) {
    if (!fadeAt(now)) {
      return character;
    }
    const previous = outgoingAt(now);
    return capturePose(loopAt(now, previous), stateAt(now, next, previous).gaze);
  }

  function setLevel(next: number | undefined, now: number) {
    active.setLevel(next, now);
  }

  function sample(now: number, size?: number, action?: Clip, side?: ActionDirection) {
    // A player trigger and its first frame share one sample of the live loop.
    const frame = (action && play(action, now, side)) ?? baseAt(now);
    return renderFrame(visibleAt(now, frame), frame.silhouette, size, lean);
  }

  return {
    setState,
    play,
    setShape: shapes.redirect,
    setFace,
    setLook,
    setLevel,
    sample,
  };
}

type PlaybackEngine = ReturnType<typeof createPlaybackEngine>;

export { createPlaybackEngine };
export type { PlaybackEngine };
