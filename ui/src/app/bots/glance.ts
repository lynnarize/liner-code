/* Where a face's eyes turn to (face-greet.ts), apart from the page so the engine's tests can run it (engine/test/bots-own-answer.test.ts). */
/** Under this a face is a sign at a row's end, and stays still. */
export const GREETS_FROM = 22;
/** How far off the pointer must be for the eyes to turn as far as they go. */
const FAR = 60;

/** Where the eyes turn to for a pointer `dx`, `dy` from the face's middle: each way from -1 to 1 of as far as bloub turns them, whose own fit keeps them inside every body. */
export function glance(dx: number, dy: number): { x: number; y: number } {
  const far = Math.hypot(dx, dy);
  if (!far) return { x: 0, y: 0 };
  // Most of the way for the first steps from the middle, so they are seen to turn while the pointer is still on the face.
  const t = Math.min(1, far / FAR);
  const go = t * (2 - t);
  return { x: Math.round((dx / far) * go * 100) / 100, y: Math.round((dy / far) * go * 100) / 100 };
}
