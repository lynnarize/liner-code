/*
  The width of the list beside the rail, which you set by dragging its edge: 252 by default (312 with the rail's 60), 224 at the
  least, a double-click puts it back, the arrows step 8 and 32 with Shift, and the most leaves the chat its 640 of the window,
  never past 420.

  The stylesheet holds the default (--lc-side in app.css); a width you dragged to rides on the shell as --lc-side and is
  kept in localStorage, so it is the same for every list and after a restart. A narrow window still gives the chat its
  room: the shell draws the list narrower there, down to its least, so a width kept from a wide screen never squeezes the chat.
*/

/** The rail with the window's gap before it, which is always there and never changes with the list's width (app.css --lc-rail). */
export const RAIL_W = 60;
/** The width the stylesheet gives the list until you drag it. */
export const SIDE_DEFAULT = 252;
/** As narrow as it goes. */
export const SIDE_MIN = 224;
/** As wide as it goes on a large screen. */
export const SIDE_MAX = 420;
/** What the chat keeps of the window. */
export const CHAT_KEEPS = 640;
/** Where the width you set is kept. */
export const SIDE_KEY = "lc:list-w";
/** Where the whole sidebar's width was kept before there was a rail. The sidebar was the list then, so the list takes its width as it was. */
export const OLD_SIDE_KEY = "lc:side-w";

/** The widest it can be in a window this wide: what the rail and the chat leave, never under its least. */
export const sideMax = (windowWidth: number) => Math.max(SIDE_MIN, Math.min(SIDE_MAX, Math.floor(windowWidth) - CHAT_KEEPS - RAIL_W));

/** A width held to what this window allows, in whole pixels. */
export const sideClamp = (w: number, windowWidth: number) => Math.round(Math.min(sideMax(windowWidth), Math.max(SIDE_MIN, w)));

/** The kept width, or none when nothing was kept or what was kept is not a width (then the stylesheet's default stands). */
export function sideRead(store: (Pick<Storage, "getItem"> & Partial<Pick<Storage, "setItem" | "removeItem">>) | undefined): number | undefined {
  try {
    // Once: a width kept for the whole sidebar becomes the list's, and its old place is emptied.
    const old = store?.getItem(OLD_SIDE_KEY);
    if (old && store?.setItem && store.removeItem) {
      store.removeItem(OLD_SIDE_KEY);
      const n = Math.round(Number(old));
      if (!store.getItem(SIDE_KEY) && n >= SIDE_MIN && n <= SIDE_MAX) store.setItem(SIDE_KEY, String(n));
    }
    const raw = store?.getItem(SIDE_KEY);
    if (!raw) return undefined;
    const n = Number(raw);
    return Number.isFinite(n) && n >= SIDE_MIN && n <= SIDE_MAX ? Math.round(n) : undefined;
  } catch {
    return undefined;
  }
}

/** Keeps the width, or forgets it when it is the default again, so a later change of the default reaches you. */
export function sideWrite(store: Pick<Storage, "setItem" | "removeItem"> | undefined, w: number | undefined) {
  try {
    if (w === undefined || w === SIDE_DEFAULT) store?.removeItem(SIDE_KEY);
    else store?.setItem(SIDE_KEY, String(w));
  } catch {
    // A full or blocked storage keeps the width for this run only.
  }
}

/** The arrow keys on the edge: 8 a press, 32 with Shift. Anything else is not the edge's. */
export function sideStep(key: string, shift: boolean): number | undefined {
  if (key !== "ArrowLeft" && key !== "ArrowRight") return undefined;
  return (key === "ArrowRight" ? 1 : -1) * (shift ? 32 : 8);
}
