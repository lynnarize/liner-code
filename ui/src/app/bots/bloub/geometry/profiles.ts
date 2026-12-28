import { DESIGN_RADIUS } from "../constants.ts";
import { sampleCubics } from "./curves.ts";
import { pathControls, roundSample } from "./path.ts";
import { SAMPLE_ANGLES, radiusAt } from "./silhouette.ts";

/** Target point count along the SVG path before measuring radii. */
const TARGET_SAMPLE_COUNT = 740;
/** Minimum samples per cubic curve. */
const MIN_STEPS_PER_SEGMENT = 10;

/** Inset from the body edge used to fit the eyes, in design units. */
const EYE_CLEARANCE = 20.2;
/** Eye inset in reference radii for custom shapes. */
const NORMALIZED_CLEARANCE = roundSample(EYE_CLEARANCE / DESIGN_RADIUS);

/** Nearest position on a ray where an eye would touch this outline point. */
function eyeLimit(along: number, across: number, clearance: number): number {
  if (along <= 0 || Math.abs(across) >= clearance) {
    return Infinity;
  }
  return along - Math.sqrt(clearance ** 2 - across ** 2);
}

/** Measure the outermost edge and the innermost eye limit along each shader direction. */
function pathProfile(path: string, unitCircle: boolean) {
  const controls = pathControls(path);
  const segments = (controls.length - 1) / 3;
  const steps = Math.max(MIN_STEPS_PER_SEGMENT, Math.ceil(TARGET_SAMPLE_COUNT / segments));
  const points = sampleCubics(controls, steps);
  const count = SAMPLE_ANGLES.length;
  const step = SAMPLE_ANGLES[1]!;
  const radius = new Float64Array(count);
  const safe = new Float64Array(count).fill(Infinity);

  // Each point only touches the directions near its own, so visit those instead of all of them.
  function near(from: number, to: number, visit: (i: number, dx: number, dy: number) => void) {
    const start = Math.floor(from / step) - 1;
    const end = Math.min(Math.ceil(to / step) + 1, start + count - 1);
    for (let k = start; k <= end; k++) {
      const i = ((k % count) + count) % count;
      visit(i, Math.cos(SAMPLE_ANGLES[i]!), Math.sin(SAMPLE_ANGLES[i]!));
    }
  }

  for (let i = 0; i < points.length; i++) {
    const { x, y } = points[i]!;
    const next = points[(i + 1) % points.length]!;
    const angle = Math.atan2(y, x);
    const distance = Math.hypot(x, y);
    const turn = Math.atan2(x * next.y - y * next.x, x * next.x + y * next.y);
    near(angle + Math.min(0, turn), angle + Math.max(0, turn), (k, dx, dy) => {
      const across = x * dy - y * dx;
      const nextAcross = next.x * dy - next.y * dx;
      if (across * nextAcross <= 0 && across !== nextAcross) {
        const t = across / (across - nextAcross);
        const along = x * dx + y * dy + t * ((next.x - x) * dx + (next.y - y) * dy);
        radius[k] = Math.max(radius[k]!, along);
      }
    });
    const reach = distance > EYE_CLEARANCE ? Math.asin(EYE_CLEARANCE / distance) : Math.PI;
    near(angle - reach, angle + reach, (k, dx, dy) => {
      safe[k] = Math.min(safe[k]!, eyeLimit(x * dx + y * dy, x * dy - y * dx, EYE_CLEARANCE));
    });
  }

  // The reference circle has an exact unit radius. Its eye limits still follow the path.
  return {
    radii: Array.from(radius, (r) => (unitCircle ? 1 : roundSample(r / DESIGN_RADIUS))),
    safeRadii: Array.from(safe, (r) => roundSample(r / DESIGN_RADIUS)),
  };
}

function resample(radii: readonly number[]): readonly number[] {
  return radii.length === SAMPLE_ANGLES.length
    ? radii
    : SAMPLE_ANGLES.map((angle) => radiusAt(radii, angle));
}

/** Custom outlines and optional clearance samples use reference radii. */
function radialProfile(radii: readonly number[], clearance?: readonly number[]) {
  const samples = resample(radii);
  if (!samples.some((radius) => radius > 0)) {
    throw new RangeError("Shape must have a positive radius after resampling");
  }
  if (clearance !== undefined) {
    return { radii: samples, safeRadii: resample(clearance) };
  }

  const points = samples.map((r, i) => ({
    x: r * Math.cos(SAMPLE_ANGLES[i]!),
    y: r * Math.sin(SAMPLE_ANGLES[i]!),
  }));

  const safeRadii = SAMPLE_ANGLES.map((angle, i) => {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let safe = samples[i]!;

    for (const point of points) {
      const along = point.x * dx + point.y * dy;
      const across = point.x * dy - point.y * dx;
      safe = Math.min(safe, eyeLimit(along, across, NORMALIZED_CLEARANCE));
    }
    return Math.max(0, safe);
  });

  return { radii: samples, safeRadii };
}

export { pathProfile, radialProfile };
