/*
  What Enter does while an agent works: queue the message for after the turn, or steer the turn now. One choice for the app, kept as
  lc:enter and changed in Settings; a queued message can still be steered from its own row (Composer.tsx). Settings lies over a session that stays open, and
  another window has boxes of its own, so everything that shows the choice reads it here and hears when it changes.
*/
import { useSyncExternalStore } from "react";
import { wordRead, wordWrite } from "./kept.ts";

export type EnterMode = "queue" | "steer";
const KEY = "lc:enter";
const FIRST: EnterMode = "queue";

/** Changed in this window where nothing can be kept: it lasts as long as the window. */
let here: EnterMode | undefined;
const hear = new Set<() => void>();

export const enterMode = (): EnterMode => here ?? (wordRead(localStorage, KEY, ["queue", "steer"], FIRST) as EnterMode);

export function setEnterMode(mode: EnterMode) {
  wordWrite(localStorage, KEY, mode);
  // Read back: a store that is shut or full kept nothing.
  here = undefined;
  if (enterMode() !== mode) here = mode;
  for (const fn of [...hear]) fn();
}

/** Hears the choice change, here or in another window. Gives the way to stop. */
export function onEnterMode(fn: () => void) {
  // An event with no key: the whole store was cleared.
  const other = (e: StorageEvent) => (e.key === KEY || e.key === null) && ((here = undefined), fn());
  hear.add(fn);
  window.addEventListener("storage", other);
  return () => (hear.delete(fn), window.removeEventListener("storage", other));
}

export const useEnterMode = () => useSyncExternalStore(onEnterMode, enterMode, () => FIRST);
