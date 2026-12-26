/*
  The sums of the canvas's own moves (travel.ts runs them): a view between two views, and the least pan that brings something
  into sight. Pure, in the canvas's screen pixels, so the tests can run them without a page.
*/

/** A view of the canvas: how far it is zoomed, and where the plane's corner stands. */
export type CanvasView = { zoom: number; pan: { x: number; y: number } };
/** A box on the canvas as it is seen now. */
export type Seen = { left: number; top: number; width: number; height: number };

/**
  The view `t` of the way (0 to 1) from `a` to `b`. The zoom goes by equal ratios, as a pinch does, and the pan goes with it so
  that one point of the canvas stands still the whole way: set apart, the two made the design swim sideways and back.
*/
export function viewBetween(a: CanvasView, b: CanvasView, t: number): CanvasView {
  if (t >= 1) return b;
  const k = b.zoom / a.zoom;
  const now = Math.pow(k, t);
  const part = Math.abs(k - 1) < 1e-3 ? t : (now - 1) / (k - 1);
  return { zoom: a.zoom * now, pan: { x: a.pan.x + (b.pan.x - a.pan.x) * part, y: a.pan.y + (b.pan.y - a.pan.y) * part } };
}

/** How far through the move `t` of its time is, on the app's settling curve (motion.ts SETTLE, cubic-bezier(0.2, 0, 0, 1)). */
export function settleAt(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const s = (lo + hi) / 2;
    if (0.6 * s * (1 - s) * (1 - s) + s * s * s < t) lo = s;
    else hi = s;
  }
  const s = (lo + hi) / 2;
  return 3 * s * s * (1 - s) + s * s * s;
}

/** The room kept round what is brought into sight. */
export const SHOW_ROOM = 40;

/**
  The least move of the pan that shows `box` in `room` (what of the canvas nothing lies over): none when all of it is in sight
  already. One too long for the room is left where it is while half the room shows it, else its start is brought in.
*/
export function panToShow(box: Seen, room: Seen, keep = SHOW_ROOM): { x: number; y: number } {
  const one = (at: number, size: number, from: number, span: number) => {
    const edge = Math.max(0, Math.min(keep, (span - size) / 2));
    if (size > span) return Math.min(at + size, from + span) - Math.max(at, from) >= span / 2 ? 0 : from + Math.min(keep, span / 4) - at;
    if (at < from) return from + edge - at;
    if (at + size > from + span) return from + span - edge - size - at;
    return 0;
  };
  return { x: one(box.left, box.width, room.left, room.width), y: one(box.top, box.height, room.top, room.height) };
}
