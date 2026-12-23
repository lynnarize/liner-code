/* Where a face's eyes turn to (face-greet.ts), apart from the page so the engine's tests can run it (engine/test/bots-own-answer.test.ts). */
/** Under this a face is a sign at a row's end, and stays still. */
export const GREETS_FROM = 22;
/** How far the eyes go, as a share of the face, and how far off the pointer must be for all of it. */
const REACH = 0.055;
const FAR = 90;

/** Where the eyes stand for a pointer `dx`, `dy` from the face's middle, in px of a face `n` wide. */
export function glance(dx: number, dy: number, n: number): { x: number; y: number } {
  const far = Math.hypot(dx, dy);
  if (!far) return { x: 0, y: 0 };
  const go = Math.min(1, far / FAR) * n * REACH;
  // Up and down they have less room than to the sides.
  return { x: Math.round((dx / far) * go * 100) / 100, y: Math.round((dy / far) * go * 0.6 * 100) / 100 };
}
