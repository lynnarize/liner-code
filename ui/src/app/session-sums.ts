/*
  The sums behind how a session's page moves (session-moves.ts): which words to hold still, how far the chat rises, what a change of the
  box's foot asks for, where a tab starts from. Apart from the page, so the tests can run them (engine/test/motion-session.test.ts).
*/

/* ---------- The words you are reading ---------- */

/** What a place is picked by: a block, where it starts and ends, whether it is only a piece of a line, and what it holds. */
export type Block<T> = { is: T; top: number; bottom: number; inline: boolean; holds: () => Iterable<Block<T>> };

/**
  The block to hold still while the chat takes a new width: the first that starts in the view (`top`), and before `low`, so what is
  at the top of the page stays. One that starts above it re-wraps out of sight and would push what follows, so what it holds is
  looked through first, then what comes after it. A piece of a line is no place: it goes where its line wraps.
*/
export function firstIn<T>(blocks: Iterable<Block<T>>, top: number, low: number): T | null {
  for (const b of blocks) {
    if (b.inline || b.bottom <= top) continue;
    if (b.top >= low) return null;
    if (b.top >= top) return b.is;
    const inside = firstIn(b.holds(), top, low);
    if (inside !== null) return inside;
  }
  return null;
}

/* ---------- A fold pressed near the end ---------- */

/** Whether what opens under a pressed row has room before the message box: `foot` the row's foot, `h` what opens, `box` the box's top. */
export const hasRoom = (o: { foot: number; h: number; box: number }) => o.foot + o.h <= o.box;

/* ---------- The terminal ---------- */

/**
  How far the chat's end has to go up when `h` of the view is taken from under it: all of it in a chat longer than the view, only
  what no longer fits in a shorter one, and nothing in one you have scrolled up, whose words stay where they are.
*/
export const riseOf = (o: { text: number; view: number; top: number; h: number }): number => (o.text - o.view - o.top >= 30 ? 0 : Math.max(0, Math.min(o.h, o.text - (o.view - o.h) - o.top)));

/* ---------- The room over the message box ---------- */

/**
  What a change of the box's foot asks of the chat. `last`: its height before, 0 for one not measured yet, which is how the page
  opens, before the place you were at is put back: nothing follows it. Grown (an ask, a line more), the end of the chat keeps clear of
  it. Smaller because a card over the box went (`card`: there was one), the chat comes down as the card fades; a box emptied by Send
  leaves the chat to the message coming in.
*/
export const footAsks = (o: { last: number; now: number; card: boolean }): "follow" | "settle" | null => (!o.last || o.now === o.last ? null : o.now > o.last ? "follow" : o.card ? "settle" : null);

/* ---------- A row of tabs ---------- */

/** How far a tab must be sent back to start where it was seen: `was` and `now` where it stands on screen, `held` what a move still running keeps it off its place by. */
export const tabMove = (was: number, now: number, held: number): number => (Math.abs(was + held - now) < 1 ? 0 : was + held - now);
