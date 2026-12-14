/*
  A session started from Home arrives with Home's box (the mockup approved 2026-12-14): the box you wrote in travels down
  to the session's foot, the line under it going with it, and the rest of the session comes in round it. Home and the
  session are two views, so Home leaves a note of where its box stood as it hands over, and the session's box starts from
  there. The numbers and the small sums are here, apart from React and the page, so the tests can run them.
*/

/** Milliseconds. Quick halves the box's way and the bubble's; under the system's Reduce motion nothing travels. */
export const ARRIVE = {
  /** The box's way from Home's place to the session's foot. */
  move: 460,
  /** Home's headline, and the chips the session has no place for, going as the ask is sent. */
  headOut: 160,
  /** Your words: the wait before the bubble, then its fade. */
  youWait: 140,
  youIn: 260,
  /** How long Home's note stands: a session opened later than this has nothing to do with the box. */
  fresh: 1500,
} as const;

/** The curve of the way: the app's own ease-out (--l-ease-out). */
export const ARRIVE_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

export type Box = { left: number; top: number; width: number; height: number };

let note: { id: string; box: Box; at: number } | null = null;

/** Home's box as it stood when the session with this id was started from it. */
export function leaveHome(id: string, box: Box, now: number) {
  note = { id, box: { left: box.left, top: box.top, width: box.width, height: box.height }, at: now };
}

/**
  Where this session's box starts from, or null when it wasn't started from Home just now. Reading it doesn't take it:
  in development React runs a new view's effects twice, and the second run must find what the first did. arrived() takes it.
*/
export function arriving(id: string, now: number): Box | null {
  if (!note || note.id !== id) return null;
  if (now - note.at > ARRIVE.fresh || now < note.at) {
    note = null;
    return null;
  }
  return note.box;
}

/** The way is done (or was never taken): the note goes, so opening the session again moves nothing. */
export function arrived(id: string) {
  if (note?.id === id) note = null;
}

/**
  The box's first frame in the session's own layout: as tall as Home's, and brought in at each side by half of what the
  session's box is wider. A box that was shorter or wider on Home starts at the session's size and only travels.
*/
export function firstOf(from: Box, to: Box): { height: number; inset: number } {
  return { height: Math.max(from.height, to.height), inset: Math.max(0, (to.width - from.width) / 2) };
}

/** How far the box, laid out in its first frame, stands from where Home had it: the shift that puts it back there. */
export function shiftOf(from: Box, laid: Box): { x: number; y: number } {
  return { x: from.left - laid.left, y: from.top - laid.top };
}

/** How long the way takes at a Motion setting ("quick" or anything else, which is Full). */
export const arriveMs = (motion: string | undefined) => (motion === "quick" ? ARRIVE.move / 2 : ARRIVE.move);
