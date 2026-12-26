/*
  The page split in two, in its own file so the engine's tests can read it: what stands in each half after you split it, pick a
  session for a half, or close one. The second half is beside the first (`right`) or below it (`down`), and holds a session, the
  question what goes there, or a new session being written. Every way in (the title's ···, ⌘K, ⌘D, the sidebar's row menu) comes
  through here.
*/

/** Which way the page is split: the second half beside the first, or below it. */
export type SplitWay = "right" | "down";

/**
  A session's page as the window keeps it. `beside` is the second half's session; with none, `other` says what the half shows
  instead: "pick" asks what goes there, "new" is a new session. `way` is said only for down, so a page kept from before there was a
  down opens as it was. `part` is the first half's share when you moved the edge between them.
*/
export type SplitPage = { kind: "session"; id: string; beside?: string; other?: "pick" | "new"; way?: "down"; part?: number };

/** The least and the most of the page either half takes, whatever the edge is dragged to. */
export const PART_MIN = 0.2;
export const partOf = (n: number) => Math.min(1 - PART_MIN, Math.max(PART_MIN, n));
/** The least a half can be read and written in, in px: wide beside the other, high over it (halves.css has the same two). */
export const HALF_LEAST: Record<SplitWay, number> = { right: 440, down: 320 };
/** A share held to what both halves need in this much `room` (their two sizes together); with no room for both, they are the same and the page scrolls. */
export function partIn(n: number, room: number, way: SplitWay): number {
  const least = HALF_LEAST[way];
  if (!(room > least * 2)) return 0.5;
  return Math.min(1 - least / room, Math.max(least / room, partOf(n)));
}
/** How far the page scrolls so a half from `from` to `to` is in view of what it shows, `start` to `end`: not at all when it is, and to its start when it is bigger than the view. */
export const intoView = (from: number, to: number, start: number, end: number) => (from < start ? from - start : to > end ? Math.min(to - end, from - start) : 0);

/** Where Open beside puts the session you pick: the split after picking `picked` from the side `side` (0 the first half, 1 the second), and the side that gets the keys; null when it is already open there. */
export function besideView(viewId: string, besideId: string | undefined, picked: string, side: number): { id: string; beside: string; focus: number } | null {
  const keep = side === 1 && besideId ? besideId : viewId;
  if (keep === picked) return null;
  return side === 1 ? { id: picked, beside: keep, focus: 0 } : { id: keep, beside: picked, focus: 1 };
}

/** The side you are in: the one with the keys while two are open, the first (the only one) otherwise. */
export const besideSideOf = (besideId: string | undefined, sideFocus: number) => (besideId ? sideFocus : 0);

const shape = (at: SplitPage | null, way: SplitWay) => ({ ...(way === "down" ? { way } : {}), ...(at?.part !== undefined && wayOf(at) === way ? { part: at.part } : {}) });
export const wayOf = (at: Pick<SplitPage, "way">): SplitWay => at.way ?? "right";

/** The page after `picked` took the half you aren't in, split as it was; null when it is already there. */
export function putBeside(at: SplitPage, picked: string, side: number): { page: SplitPage; focus: number } | null {
  const next = besideView(at.id, at.beside, picked, side);
  return next && { page: { kind: "session", id: next.id, beside: next.beside, ...shape(at, wayOf(at)) }, focus: next.focus };
}

/**
  The page after Split right or Split down on the session `id`, and the side that gets the keys. Alone on the page, a second half
  opens and asks what goes there. Already in a split, both halves stay and only the way changes. Not on the page (a row of the
  sidebar), it takes the half you aren't in. From any other page (`at` null) it opens with the question beside it.
*/
export function splitPage(at: SplitPage | null, id: string, way: SplitWay, side: number): { page: SplitPage; focus: number } {
  if (!at) return { page: { kind: "session", id, other: "pick", ...shape(null, way) }, focus: 1 };
  if (id === at.id || id === at.beside) {
    if (at.beside) return { page: { kind: "session", id: at.id, beside: at.beside, ...shape(at, way) }, focus: side };
    return { page: { kind: "session", id: at.id, other: at.other ?? "pick", ...shape(at, way) }, focus: 1 };
  }
  const put = besideView(at.id, at.beside, id, at.beside ? side : 0)!;
  return { page: { kind: "session", id: put.id, beside: put.beside, ...shape(at, way) }, focus: put.focus };
}

/** The page after × on a half: the other half's session alone. The first half closed while the second has no session leaves the first, or the page would be empty. */
export const closeHalf = (at: SplitPage, side: number): SplitPage => ({ kind: "session", id: side === 0 && at.beside ? at.beside : at.id });

/** A page read back from what the window kept: a word or a number that isn't one of its own is left out, and the session still opens. */
export function keptSplit(v: SplitPage): SplitPage {
  const beside = typeof v.beside === "string" && v.beside && v.beside !== v.id ? v.beside : undefined;
  const other = !beside && (v.other === "pick" || v.other === "new") ? v.other : undefined;
  return {
    kind: "session",
    id: v.id,
    ...(beside ? { beside } : {}),
    ...(other ? { other } : {}),
    ...(v.way === "down" && (beside || other) ? { way: "down" as const } : {}),
    ...(typeof v.part === "number" && Number.isFinite(v.part) && (beside || other) ? { part: partOf(v.part) } : {}),
  };
}

/** The sessions the empty half offers: the newest you worked in, but the one beside it, those put away, and Liner Security's, which have a page of their own. */
export const halfPicks = <T extends { id: string; updatedAt: number; archived?: boolean; security?: unknown; sideOf?: string }>(threads: T[], open: string): T[] =>
  threads
    .filter((t) => t.id !== open && !t.archived && !t.security && !t.sideOf)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 4);
