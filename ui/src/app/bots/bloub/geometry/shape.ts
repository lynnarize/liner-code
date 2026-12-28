import { STANDARD_TRAVEL } from "../constants.ts";
import { lerp } from "../math.ts";
import { radialProfile } from "./profiles.ts";
import { blendRadii } from "./silhouette.ts";

/** All distances are in units of the reference circle's radius. */
interface ShapeGeometry {
  /** Equal angular intervals, clockwise from the positive x-axis. */
  readonly radii: readonly number[];
  readonly zoom: number;
  readonly shiftY: number;
  /** Height of the eye baseline relative to the optical center. */
  readonly faceY?: number;
  /** Maximum horizontal and vertical eye travel. */
  readonly travel?: readonly [number, number];
  /** Eye clearance limits at the same angles as the body. */
  readonly safeRadii?: readonly number[];
}

type FittedShape = Required<ShapeGeometry>;

/** Normalize each immutable shape only once, including fully sampled presets. */
const fittedShapes = new WeakMap<ShapeGeometry, FittedShape>();

function validateRadii(name: string, values: readonly number[]) {
  if (!Array.isArray(values)) {
    throw new TypeError("Expected an array for " + name);
  }
  if (values.length === 0) {
    throw new RangeError(`${name} must contain at least one radius`);
  }
  for (const value of values) {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError(`${name} must contain finite, nonnegative radii`);
    }
  }
}

function fitShape(shape: ShapeGeometry): FittedShape {
  const cached = fittedShapes.get(shape);
  if (cached) {
    return cached;
  }

  const { radii, safeRadii, zoom, shiftY, faceY = 0, travel = STANDARD_TRAVEL } = shape;
  validateRadii("radii", radii);
  if (safeRadii !== undefined) {
    validateRadii("safeRadii", safeRadii);
  }
  if (!Array.isArray(travel) || travel.length !== 2) {
    throw new TypeError("Expected a travel pair");
  }
  if (![zoom, shiftY, faceY, travel[0], travel[1]].every(Number.isFinite)) {
    throw new RangeError("Shape zoom, shiftY, faceY and travel must be finite");
  }

  if (zoom <= 0) {
    throw new RangeError("Shape must have positive zoom");
  }
  const fitted = { ...radialProfile(radii, safeRadii), zoom, shiftY, faceY, travel };
  fittedShapes.set(shape, fitted);
  return fitted;
}

function blendShapes(from: FittedShape, to: FittedShape, t: number): FittedShape {
  if (from === to || t === 0) {
    return from;
  }
  if (t === 1) {
    return to;
  }

  return {
    radii: blendRadii(from.radii, to.radii, t),
    safeRadii: blendRadii(from.safeRadii, to.safeRadii, t),
    faceY: lerp(from.faceY, to.faceY, t),
    travel: [lerp(from.travel[0], to.travel[0], t), lerp(from.travel[1], to.travel[1], t)],
    zoom: lerp(from.zoom, to.zoom, t),
    shiftY: lerp(from.shiftY, to.shiftY, t),
  };
}

export { fitShape, blendShapes };
export type { ShapeGeometry, FittedShape };
