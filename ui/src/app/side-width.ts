/*
  The sidebar's width, which you set by dragging its edge (2026-11-28: at a fixed 240 a session's title was cut to a few
  words, and its buttons under the pointer cut it to fewer). As Capy (ui/sidebar.tsx SidebarRail: 240, 224 to 330, a
  double-click puts it back, arrows step 8 and 32 with Shift) and T3 Code (256 by default, the chat keeps 640 of the
  window): the default is T3's, the least is Capy's, and the most leaves the chat its 640, never past 420.

  The stylesheet holds the default (--lc-side in app.css); a width you dragged to rides on the shell as --lc-side and is
  kept in localStorage, so it is the same in every face and after a restart. A narrow window still gives the chat its
  room: the shell draws min(--lc-side, the window less 640), so a width kept from a wide screen never squeezes the chat.
*/

/** The width the stylesheet gives the sidebar until you drag it: T3 Code's. */
export const SIDE_DEFAULT = 256;
/** As narrow as it goes: Capy's least. */
export const SIDE_MIN = 224;
/** As wide as it goes on a large screen. */
export const SIDE_MAX = 420;
/** What the chat keeps of the window, as T3 Code's sidebar leaves it. */
export const CHAT_KEEPS = 640;
/** Where the width you set is kept. */
export const SIDE_KEY = "lc:side-w";

/** The widest it can be in a window this wide: never under the default, so a small window keeps the sidebar it always had. */
export const sideMax = (windowWidth: number) => Math.max(SIDE_DEFAULT, Math.min(SIDE_MAX, Math.floor(windowWidth) - CHAT_KEEPS));

/** A width held to what this window allows, in whole pixels. */
export const sideClamp = (w: number, windowWidth: number) => Math.round(Math.min(sideMax(windowWidth), Math.max(SIDE_MIN, w)));

/** The kept width, or none when nothing was kept or what was kept is not a width (then the stylesheet's default stands). */
export function sideRead(store: Pick<Storage, "getItem"> | undefined): number | undefined {
  try {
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

/** The arrow keys on the edge: 8 a press, 32 with Shift, as Capy's rail steps. Anything else is not the edge's. */
export function sideStep(key: string, shift: boolean): number | undefined {
  if (key !== "ArrowLeft" && key !== "ArrowRight") return undefined;
  return (key === "ArrowRight" ? 1 : -1) * (shift ? 32 : 8);
}
