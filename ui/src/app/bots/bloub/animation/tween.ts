import { APPEARANCE_DURATION } from "../constants.ts";
import { ease, ramp } from "../math.ts";

type Blend<T> = (from: T, to: T, t: number) => T;

/** Repeated retargets need a nonzero initial velocity to follow a moving input. */
function appearanceWeight(now: number, start: number, redirected: boolean) {
  const end = start + APPEARANCE_DURATION;
  return redirected ? 1 - (1 - ramp(now, start, end)) ** 3 : ease(now, start, end);
}

function createTween<T>(initial: T, blend: Blend<T>) {
  let from = initial;
  let to = initial;
  let startedAt: number | undefined;
  let redirected = false;

  function moving(now: number) {
    return startedAt !== undefined && now < startedAt + APPEARANCE_DURATION;
  }

  function at(now: number) {
    if (startedAt === undefined || !moving(now)) {
      return to;
    }
    return blend(from, to, appearanceWeight(now, startedAt, redirected));
  }

  /** Omit time to apply a paused edit immediately. */
  function redirect(target: T, now?: number) {
    if (target === to) {
      return;
    }

    from = now === undefined ? target : at(now);
    redirected = now !== undefined && moving(now);
    to = target;
    startedAt = now;
  }

  return { at, redirect };
}

export { appearanceWeight, createTween };
