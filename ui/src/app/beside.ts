/*
  Where Open beside puts the session you pick, in its own file so the engine's tests can read it. Every way in (the title's
  ···, ⌘K, the sidebar's row menu) passes the side you are in; the one you pick takes the other side, so from a session alone
  it opens on the right.
*/

/** The split after picking `picked` from the side `side` (0 left, 1 right), and the side that gets the keys; null when it is already open there. */
export function besideView(viewId: string, besideId: string | undefined, picked: string, side: number): { id: string; beside: string; focus: number } | null {
  const keep = side === 1 && besideId ? besideId : viewId;
  if (keep === picked) return null;
  return side === 1 ? { id: picked, beside: keep, focus: 0 } : { id: keep, beside: picked, focus: 1 };
}

/** The side you are in: the one with the keys while two are open, the left (the only one) otherwise. */
export const besideSideOf = (besideId: string | undefined, sideFocus: number) => (besideId ? sideFocus : 0);
