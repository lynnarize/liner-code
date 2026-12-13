/*
  The way to Liner Design's Library (DesignHome.tsx), from the sidebar's places and its list: New design opens it at its top
  with the box focused, Library and "All N designs" open it scrolled to Your designs. It also holds how many designs there
  are, for the Library row's count (the sidebar's list reads design.all, Drawer.tsx, and says it here). Small on purpose:
  the sidebar loads it in every face, so it imports nothing of Liner Design's.
*/
import { useSyncExternalStore } from "react";
import { HOME_TAB, showTab } from "../face";

export type LibraryAt = "top" | "list";
let count: number | null = null;
let ask: { to: LibraryAt; at: number } | null = null;
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());
const hear = (f: () => void) => (subs.add(f), () => void subs.delete(f));

/** How many designs there are, said by the sidebar's list once design.all is read; null until then. */
export function setDesignCount(n: number | null) {
  if (n === count) return;
  count = n;
  tell();
}
export const useDesignCount = () => useSyncExternalStore(hear, () => count);

/** Opens the Library: at its top with the box focused, or scrolled to Your designs. */
export function openLibrary(to: LibraryAt) {
  ask = { to, at: Date.now() };
  showTab(HOME_TAB);
  tell();
}
/** The last ask to open the Library, for the page to scroll to (it keys on `at`, so the same place asked twice scrolls twice). */
export const useLibraryAsk = () => useSyncExternalStore(hear, () => ask);
