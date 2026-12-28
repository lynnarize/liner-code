/** Side length of the original square SVG viewBox in design units. */
const DESIGN_SIZE = 305;
/** Radius of the reference circle in design units. */
const DESIGN_RADIUS = 100;
/** Length of the shorter canvas side in reference radii. */
const VIEW_EXTENT = DESIGN_SIZE / DESIGN_RADIUS;

/** Default horizontal and vertical eye travel in reference radii. */
const STANDARD_TRAVEL = [0.74, 0.68] as const;

/** Maximum eye spacing before projection, in reference radii. */
const MAX_EYE_GAP = 2;

/** Time in seconds for a shape, expression or resting gaze change. */
const APPEARANCE_DURATION = 0.3;

/** Radians per turn. Supplies TAU in webgl/shaders/body.frag.ts, materials/outline.glsl.ts and materials/plush/shaders/common.glsl.ts. */
const TAU = Math.PI * 2;

/**
 * Sample count for RADIAL_SAMPLES in webgl/shaders/body.frag.ts and SAMPLE_COUNT in materials/outline.glsl.ts.
 * Index wrapping requires a power of two. Each vec4 holds four radii.
 */
const RADIAL_SAMPLES = 512;

/** Eye vertices per path. Supplies MAX_PATH_POINTS in webgl/shaders/path.frag.ts and materials/sticker/body.frag.ts. */
const MAX_PATH_POINTS = 80;

/**
 * Radians per second of the sticker's moving light. Its stars and its fold go at twice this, so all three come round together.
 * Supplies GLINT_SPEED and STAR_SPEED in materials/sticker/body.frag.ts.
 */
const LIGHT_SPEED = 1.08;

/** Antialiasing padding in device pixels. Covers ANTIALIAS_HALF_WIDTH in the fragment shaders. */
const EDGE_MARGIN_PIXELS = 1.5;

export {
  APPEARANCE_DURATION,
  STANDARD_TRAVEL,
  TAU,
  EDGE_MARGIN_PIXELS,
  LIGHT_SPEED,
  DESIGN_RADIUS,
  VIEW_EXTENT,
  RADIAL_SAMPLES,
  MAX_PATH_POINTS,
  MAX_EYE_GAP,
};
