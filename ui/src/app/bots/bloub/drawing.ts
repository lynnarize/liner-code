import type { RenderedEye } from "./geometry/projection.ts";
import type { Point, Silhouette } from "./geometry/silhouette.ts";

/** Display-space red, green and blue from 0 to 1. */
type Rgb = readonly [number, number, number];

interface AvatarColors {
  readonly body: Rgb;
  readonly eyes: Rgb;
  /** Color of the matrix diodes. Derived from the body when omitted. */
  readonly lamp?: Rgb;
  /** The page behind it is dark, so the matrix casing needs a rim that shows. */
  readonly onDark?: boolean;
}

/** Translation in reference radii, unitless scale and clockwise rotation in radians. */
interface Transform extends Point {
  readonly scaleX: number;
  readonly scaleY: number;
  readonly roll: number;
}

/** Apply the same transform to the body and both projected eyes. */
interface Frame {
  readonly transform: Transform;
  readonly body: Silhouette;
  readonly eyes: readonly RenderedEye[];
}

export type { Rgb, AvatarColors, Frame, Transform };
