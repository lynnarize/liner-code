/*
  The session's one list at the page's right (OnSession.tsx): wide, or folded to its small rail. Which one is your choice, the same for
  every session and kept across launches; a page with no room for the wide one shows the rail by itself and leaves the choice as it was.
  No React components and no alias imports, so plain Node can test it (engine/test/session-list.test.ts).
*/
import { useSyncExternalStore } from "react";

const KEY = "lc:session-list";
let small = (() => {
  try {
    return localStorage.getItem(KEY) === "small";
  } catch {
    return false;
  }
})();
const watchers = new Set<() => void>();

/** Remembers the list as small, or wide. Storage can be shut (a private window): then it lasts as long as the page. */
export function setListSmall(next: boolean) {
  if (next === small) return;
  small = next;
  try {
    localStorage.setItem(KEY, next ? "small" : "wide");
  } catch {}
  for (const w of watchers) w();
}
export const listSmall = () => small;
export function useListSmall() {
  return useSyncExternalStore(
    (w) => (watchers.add(w), () => void watchers.delete(w)),
    () => small,
  );
}

/** How much room a page has: for the wide list beside a chat still wide enough to read, for the rail only, or for neither. */
export type PageRoom = "wide" | "narrow" | "tight";
/** The page's width that holds the chat at its reading width and the wide list beside it, and the one that still holds the rail. */
export const WIDE_FROM = 860;
export const RAIL_FROM = 380;
export const roomOfPage = (width: number): PageRoom => (width >= WIDE_FROM ? "wide" : width >= RAIL_FROM ? "narrow" : "tight");

/** What stands at the page's right. `half`: one of two sessions on the page, which has the rail whatever its width. */
export const listShape = (o: { room: PageRoom; half: boolean; small: boolean }): "list" | "rail" | "none" => (o.room === "tight" ? "none" : o.half || o.room === "narrow" || o.small ? "rail" : "list");
/**
  What the chat keeps free on its right for that (session-page.css data-room), so it stands in the middle of what is left: the list's
  column, the rail's in a narrow page, and nothing for the rail in a wide one ("middle"), where a chat in the page's middle is clear of it.
*/
export const chatRoom = (shape: "list" | "rail" | "none", room: PageRoom) => (shape === "none" ? "" : shape === "rail" && room === "wide" ? "middle" : shape);

/* ---------- Its rows ---------- */

/** What the list names, in its order; the pull request only once there is one. */
export const LIST_ORDER = ["files", "changes", "pr", "terminal", "browser", "design"] as const;
/** Those a session has: `has` are a session on another computer's (remote-panel.ts), and unset has them all. */
export const listNames = (pr: boolean, has?: readonly string[]) => LIST_ORDER.filter((id) => (id !== "pr" || pr) && (!has || has.includes(id)));
/**
  The list's rows in two parts. `open`: the tabs the panel was shut with, in the order they were opened. `rows`: the rest, as an open one
  isn't said twice. The terminal is the drawer under the chat and never a tab here, though a layout kept from before may hold one.
*/
export function listRows(tabs: readonly string[], pr: boolean, has?: readonly string[]): { open: string[]; rows: string[] } {
  const open = [...new Set(tabs)].filter((t) => t !== "guide" && t !== "terminal");
  return { open, rows: listNames(pr, has).filter((id) => !open.includes(id)) };
}

/* ---------- The rows step aside while a team works ---------- */

/** How long a team is at work before the rows step aside, and at rest before they are back: one that begins or ends for a moment moves nothing. */
export const ASIDE_AFTER_MS = 400;
export const BACK_AFTER_MS = 1500;
/**
  In how many ms the list's rows step aside for its team, or come back; undefined while they stand as they should. `held`: you are in the
  list, with the pointer, the keyboard or a menu of it open, and nothing moves under your hand. `fresh`: the session has only just
  opened, so what its team does is learnt and not seen to change.
*/
export const asideIn = (o: { works: boolean; aside: boolean; held: boolean; fresh: boolean }): number | undefined => (o.works === o.aside || o.held ? undefined : !o.works ? BACK_AFTER_MS : o.fresh ? 0 : ASIDE_AFTER_MS);

/** Which rows of the list have a menu of theirs open: `tell` hears when the first opens and when the last is shut, by a row's own word, which it gives as it goes too. */
export function openMenus(tell: (any: boolean) => void) {
  const open = new Set<symbol>();
  return (row: symbol, on: boolean) => {
    if (on === open.has(row)) return;
    const was = open.size > 0;
    if (on) open.add(row);
    else open.delete(row);
    if (open.size > 0 !== was) tell(!was);
  };
}

/** How long the pointer rests on the title before its card opens, so one that only passes opens nothing, and how long it may be on its way between the two before the card goes. */
export const CARD_OPEN_MS = 90;
export const CARD_LEAVE_MS = 260;
type CardHost = { show: (open: boolean) => void; set: (run: () => void, ms: number) => unknown; clear: (timer: unknown) => void };
/**
  The card the title opens over the list while the rows are aside. Pointed at, reached with the keyboard or pressed it opens; it goes
  once you have left it, by whichever way you were in it, and never under a menu one of its rows has open. A mouse that pressed what
  its pointing had opened doesn't shut it again; a finger and a key do.
*/
export function rowsCard(host: CardHost) {
  let open = false;
  let over = false;
  let keyed = false;
  let menu = false;
  let timer: unknown;
  const rest = () => {
    if (timer !== undefined) host.clear(timer);
    timer = undefined;
  };
  const turn = (next: boolean) => {
    rest();
    if (next !== open) host.show((open = next));
  };
  const left = () => {
    rest();
    if (open && !over && !keyed && !menu) timer = host.set(() => turn(false), CARD_LEAVE_MS);
  };
  return {
    /** The pointer came onto the title or the card, or left them both. */
    point(now: boolean) {
      if (now === over) return;
      over = now;
      if (!now) return open ? left() : rest();
      rest();
      if (!open) timer = host.set(() => turn(true), CARD_OPEN_MS);
    },
    /** The keyboard came into them, or left them. `title`: onto the title, which opens it. */
    reach(now: boolean, title = false) {
      // Out already: a card that a finger opened isn't left by where the keyboard is.
      if (!now && !keyed) return;
      keyed = now;
      if (now && title) turn(true);
      else if (now) rest();
      else left();
    },
    press(by: "mouse" | "finger" | "key") {
      // The keyboard is on the title then, though Escape had shut the card there.
      if (by === "key") keyed = true;
      turn(by === "mouse" || !open);
    },
    menu(now: boolean) {
      menu = now;
      if (now) rest();
      else left();
    },
    /** Escape, a press elsewhere, or a row that took you somewhere: shut until you come to it anew. */
    shut() {
      over = keyed = menu = false;
      turn(false);
    },
  };
}

/*
  ⌘K folds or opens the list of the session on screen, which knows whether its page has room for the wide one: the page you are in takes
  the press, as it takes the key, and with none on screen only the choice turns.
*/
const pages = new Set<() => boolean>();
export function onFoldList(take: () => boolean) {
  pages.add(take);
  return () => void pages.delete(take);
}
export function foldList() {
  for (const take of pages) if (take()) return;
  setListSmall(!small);
}
/** The wide list, for whatever asks for a session's details by name. */
export const showList = () => setListSmall(false);
