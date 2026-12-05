/*
  Where the say bar ("Say what should change · 3 more like this") stands for a pick, so it never covers what it is about.
  A whole frame: under it, or above its name when the gap under it is short or another frame or a frame's name is there.
  Something inside a frame: outside the frame, on the side with more empty canvas, level with the pick but kept to the
  frame's width; only when the frame fills the view does it go under the pick itself. Pure, in screen pixels of the
  canvas (Canvas.tsx boxOf), so it can be checked without a page.
*/

/** A box on the canvas, in its screen pixels. */
export type Box = { left: number; top: number; width: number; height: number };

/** The bar's size as drawn (design-face.css .ld-say: 36 high; its two buttons' words about 340 wide). */
export const SAY_W = 340;
export const SAY_H = 36;
/** Between the bar and what it is beside. */
export const SAY_GAP = 10;
/** The room a frame's name takes over it (Canvas.tsx draws the label 22 above the frame). */
export const LABEL_H = 22;

const overlaps = (a: Box, b: Box) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

/**
  `pick` is what is picked (the frame itself for a whole frame), `frame` its frame, `others` what the bar must never lie
  on (the other frames and every frame's name), `floor` how far down the canvas shows above the dock. Answers the bar's
  centre `x`, its `top`, and `above`: the edge its foot goes to if the canvas still has no room under it (SayBar.tsx).
*/
export function sayPlace(o: { pick: Box; frame: Box; whole: boolean; others: Box[]; floor: number; w?: number; h?: number }): { x: number; top: number; above: number } {
  const w = o.w ?? SAY_W;
  const h = o.h ?? SAY_H;
  const { pick, frame } = o;
  const free = (x: number, top: number) => {
    const bar = { left: x - w / 2, top, width: w, height: h };
    return top >= SAY_GAP && top + h <= o.floor && !o.others.some((b) => overlaps(bar, b));
  };
  const under = frame.top + frame.height + SAY_GAP;
  // Above the frame means above its name too: the bar's foot clears the label.
  const over = frame.top - LABEL_H - SAY_GAP - h;
  if (o.whole) {
    const x = frame.left + frame.width / 2;
    const top = free(x, under) ? under : free(x, over) ? over : under;
    return { x, top, above: frame.top - LABEL_H - SAY_GAP };
  }
  // Level with the pick, but never past the frame's sides (a frame narrower than the bar: its middle).
  const mid = pick.left + pick.width / 2;
  const x = frame.width >= w ? Math.min(frame.left + frame.width - w / 2, Math.max(frame.left + w / 2, mid)) : frame.left + frame.width / 2;
  // The side with more empty canvas first.
  const roomUnder = o.floor - (frame.top + frame.height);
  const roomOver = frame.top - LABEL_H;
  const sides = roomUnder >= roomOver ? [under, over] : [over, under];
  const side = sides.find((top) => free(x, top));
  if (side !== undefined) return { x, top: side, above: side === over ? frame.top - LABEL_H - SAY_GAP : pick.top - SAY_GAP };
  // The frame fills the view: under the pick, as before (SayBar.tsx keeps it inside what shows).
  return { x: mid, top: pick.top + pick.height + SAY_GAP, above: pick.top - SAY_GAP };
}
