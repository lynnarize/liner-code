import { RADIAL_SAMPLES, TAU } from "../constants.ts";
import { lerp, wrap } from "../math.ts";

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Body outline in units of the reference circle's radius. */
interface Silhouette {
  /** Equal angular intervals clockwise from the positive x-axis. */
  readonly radii: readonly number[];
}

/** Body sample angles in radians, clockwise from the positive x-axis. */
const SAMPLE_ANGLES = Array.from({ length: RADIAL_SAMPLES }, (_, i) => (i / RADIAL_SAMPLES) * TAU);

/** Interpolate the radius between the two nearest samples. */
function radiusAt(radii: readonly number[], angle: number): number {
  const position = wrap(angle / TAU) * radii.length;
  const index = Math.floor(position);
  const from = radii[index % radii.length]!;
  const to = radii[(index + 1) % radii.length]!;

  return lerp(from, to, position - index);
}

function blendRadii(from: readonly number[], to: readonly number[], t: number): readonly number[] {
  if (from === to || t === 0) {
    return from;
  }
  if (t === 1) {
    return to;
  }
  return to.map((radius, i) => lerp(from[i]!, radius, t));
}

export { SAMPLE_ANGLES, radiusAt, blendRadii };
export type { Point, Silhouette };
