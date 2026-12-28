function clamp(value: number, min = 0, max = 1): number {
  return Math.min(Math.max(value, min), max);
}

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/** Log-logistic weight for a detail at small sizes. Size and midpoint are projected CSS pixels. */
function sizeWeight(size: number, midpoint: number, slope: number): number {
  return 1 / (1 + (size / midpoint) ** slope);
}

/** Wrap a value into [0, period), including negative values. */
function wrap(value: number, period = 1): number {
  return ((value % period) + period) % period;
}

function ramp(t: number, start: number, end: number): number {
  return clamp((t - start) / (end - start));
}

/** The motion curves come to rest with zero velocity and acceleration. */
function ease(t: number, start: number, end: number): number {
  const u = ramp(t, start, end);
  // Evaluate the quintic from the nearer endpoint to keep the weight in [0, 1].
  const x = Math.min(u, 1 - u);
  const rise = x ** 3 * (10 + x * (6 * x - 15));
  return u <= 0.5 ? rise : 1 - rise;
}

/** Rise, hold and release within one cycle. */
function pulse(t: number, start: number, peak: number, release: number, end: number): number {
  return ease(t, start, peak) * (1 - ease(t, release, end));
}

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export { clamp, lerp, sizeWeight, wrap, radians, ramp, ease, pulse };
