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
