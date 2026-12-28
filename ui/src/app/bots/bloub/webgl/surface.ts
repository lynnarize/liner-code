import type { AvatarColors, Frame } from "../drawing.ts";
import type { Primitives } from "./primitives.ts";

/** Presentation data for a single draw. */
interface SurfaceInput {
  /** Optical size in CSS pixels before device scaling. */
  readonly size: number;
  readonly clock: number;
}

interface Surface {
  drawBody(frame: Frame, colors: AvatarColors, pixel: number, input: SurfaceInput): void;
  dispose(): void;
}

type SurfaceFactory = (gl: WebGL2RenderingContext, primitives: Primitives) => Surface;

export type { Surface, SurfaceFactory, SurfaceInput };
