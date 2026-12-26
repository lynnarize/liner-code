/*
  Whether a customer's card stands where it stood when you aimed at it, apart from the page so plain Node can test it
  (engine/test/telegram-chat-ui.test.ts); still.ts gives it the places. Cards are alike, one customer's Send lies where another's was a
  moment ago, and a press there puts words in front of the wrong person. So a press on a card that moved under the pointer just now is
  let go by, whatever moved it. One that moved while the pointer was elsewhere was seen where it is, and its press counts.
*/

/** Where a card is on screen, and its row of buttons (`foot`), which moves by itself when the words over it change. */
export type Place = { top: number; left: number; bottom: number; right: number; foot: number };
export type Point = { x: number; y: number };
/** How long after it moved a press on it is not yet one: as long as a card that has just come takes none (ask-text.ts). */
export const MOVED_MS = 600;

const inside = (b: Place, p: Point | null) => Boolean(p && p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom);
const same = (a: Place, b: Place) => Math.abs(a.top - b.top) < 1 && Math.abs(a.left - b.left) < 1 && Math.abs(a.foot - b.foot) < 1;

export function places<K extends object>() {
  const at = new WeakMap<K, Place>();
  const moved = new WeakMap<K, number>();
  return {
    /** Says where a card is now. Called whenever something may have moved one, and once more as a press comes. */
    look(card: K, now: Place, pointer: Point | null, t: number) {
      const was = at.get(card);
      at.set(card, now);
      if (was && same(was, now)) return;
      if (inside(now, pointer) || (was && inside(was, pointer))) moved.set(card, t);
    },
    /** Whether a press on it now was aimed at what stood there before. */
    early: (card: K, t: number) => t - (moved.get(card) ?? -Infinity) < MOVED_MS,
  };
}
