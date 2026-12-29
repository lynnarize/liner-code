/*
  What stands before a project's name: a folder icon in the project's own colour (the default, for everyone who never chose), its
  initials, or nothing. Picked in the list's View, under Shown on a row (lc:sb-tile), and followed by the sidebar, Home's project chip and the session's header alike, at once, so
  one project never shows as a folder in one place and as letters in another. No React here, so plain Node can test it.
*/
import { wordRead, type Store } from "./kept.ts";

export type ProjectLook = "letters" | "folder" | "none";
export const PROJECT_LOOK_KEY = "lc:sb-tile";
const LOOKS: readonly ProjectLook[] = ["letters", "folder", "none"];

/** The choice with its listeners, over the window's storage (or a test's). */
export function projectLook(store: () => Store) {
  let now: ProjectLook | undefined;
  const heard = new Set<() => void>();
  return {
    get: (): ProjectLook => {
      if (now === undefined) {
        try {
          now = wordRead(store(), PROJECT_LOOK_KEY, LOOKS, "folder") as ProjectLook;
        } catch {
          // Storage that throws as it is reached for (a private window).
          now = "folder";
        }
      }
      return now;
    },
    set: (v: ProjectLook) => {
      now = v;
      try {
        store().setItem(PROJECT_LOOK_KEY, v);
      } catch {
        // private window: the choice lasts until the window closes
      }
      for (const fn of heard) fn();
    },
    on: (fn: () => void) => {
      heard.add(fn);
      return () => void heard.delete(fn);
    },
  };
}
export const look = projectLook(() => localStorage);
