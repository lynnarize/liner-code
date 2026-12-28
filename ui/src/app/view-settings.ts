/*
  How the rows of each list beside the rail are drawn: compact or not, and what is shown on one. Each place keeps its own (your
  sessions, bots, designs and checks), and with Same in every tab on they all follow one. A list nobody changed is drawn as it always
  was. What a list shows and its order are its own choices, kept where they were (lc:sb-list, lc:sb-order and the like).
  No React and no alias imports, so plain Node can test it (engine/test/tab-titles.test.ts); the hook is in ViewMenu.tsx.
*/
import { keptRead, keptWrite, type Store } from "./kept.ts";
import { RAIL_PLACES, type RailPlace } from "./rail-rules.ts";

/** What a row can show beside its name: when it last moved, what it is doing, and whose model works on it. */
export type Part = "when" | "doing" | "maker";
export type RowLook = { compact: boolean; hid: readonly Part[] };
export const ROWS_KEY = "lc:sb-rows";

const ALL: readonly Part[] = ["when", "doing", "maker"];
/** A bot's row says no model. */
const PARTS: Record<RailPlace, readonly Part[]> = { code: ALL, bots: ["when", "doing"], design: ALL, security: ALL };
/** What a list is until you change it. A bot's row has never said when it last wrote. */
const FIRST: Record<RailPlace, RowLook> = { code: { compact: false, hid: [] }, bots: { compact: false, hid: ["when"] }, design: { compact: false, hid: [] }, security: { compact: false, hid: [] } };

/** The parts a list can turn on and off as it is now: a compact row has no line for what it is doing, so there that is no choice. */
export const partsOf = (place: RailPlace, look: Pick<RowLook, "compact">) => PARTS[place].filter((p) => !look.compact || p !== "doing");
export const shows = (look: Pick<RowLook, "hid">, part: Part) => !look.hid.includes(part);

/**
  How many lines a row has. Its project's stands on top where no folder over it says it, but not in a compact one. One that asks for a
  press keeps its words whatever the list is set to, since nobody can answer what they can't read. `bare`: not compact, and with no
  line of words, so the logo ends its name's line.
*/
export function rowLines(look: RowLook, row: { project: boolean; asks: boolean }): { lines: 1 | 2 | 3; bare: boolean } {
  if (row.asks || (!look.compact && shows(look, "doing"))) return { lines: row.project ? 3 : 2, bare: false };
  return look.compact ? { lines: 1, bare: false } : { lines: row.project ? 2 : 1, bare: true };
}

/** What that makes a row's height (app.css, tab-title.css), for a list that counts how many fit. */
export function rowHeight(look: RowLook, project: boolean): number {
  const { lines, bare } = rowLines(look, { project, asks: false });
  return bare ? (project ? 60 : 40) : [32, 52, 78][lines - 1];
}

type Kept = { same: boolean; all: RowLook; own: Partial<Record<RailPlace, RowLook>> };
const isLook = (v: unknown): v is RowLook => {
  const x = v as RowLook | null;
  return typeof x === "object" && x !== null && typeof x.compact === "boolean" && Array.isArray(x.hid) && x.hid.every((p) => ALL.includes(p));
};
const isKept = (v: unknown): v is Kept => {
  const x = v as Kept | null;
  return typeof x === "object" && x !== null && typeof x.same === "boolean" && isLook(x.all) && typeof x.own === "object" && x.own !== null && RAIL_PLACES.every((p) => x.own[p] === undefined || isLook(x.own[p]));
};

/** The choice with its listeners, over the window's storage (or a test's). `get` gives the same object until it changes, so rows can go by it. */
export function rowLooks(store: () => Store) {
  let now: Kept | undefined;
  const heard = new Set<() => void>();
  const read = (): Kept => {
    if (now) return now;
    const none: Kept = { same: false, all: FIRST.code, own: {} };
    try {
      now = keptRead(store(), ROWS_KEY, none, isKept);
    } catch {
      // Storage that throws as it is reached for (a private window).
      now = none;
    }
    return now;
  };
  const own = (place: RailPlace) => read().own[place] ?? FIRST[place];
  const get = (place: RailPlace) => (read().same ? read().all : own(place));
  const put = (next: Kept) => {
    now = next;
    try {
      keptWrite(store(), ROWS_KEY, next);
    } catch {
      // private window: the choice lasts until the window closes
    }
    for (const fn of heard) fn();
  };
  return {
    get,
    same: () => read().same,
    set: (place: RailPlace, patch: Partial<RowLook>) => {
      const next = { ...get(place), ...patch };
      put(read().same ? { ...read(), all: next } : { ...read(), own: { ...read().own, [place]: next } });
    },
    /** On, every list takes this one's. Off, this one stays as it is and the others go back to their own. */
    setSame: (place: RailPlace, same: boolean) => put(same ? { ...read(), same, all: get(place) } : { ...read(), same, own: { ...read().own, [place]: get(place) } }),
    on: (fn: () => void) => {
      heard.add(fn);
      return () => void heard.delete(fn);
    },
  };
}
