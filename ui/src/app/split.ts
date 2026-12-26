/*
  Splitting the page from anywhere: the ··· menu, the sidebar's row menu and ⌘K ask here, and App.tsx, which has the page, answers
  (beside.ts says what the page is then). Its own file, so a menu needs nothing of App.tsx.
*/
import type { SplitWay } from "./beside.ts";

export const SPLIT_EVENT = "lc:split";

/** Opens a second half beside (`right`) or below (`down`) the session, or turns the split it is in that way. */
export function splitSession(threadId: string, way: SplitWay): void {
  window.dispatchEvent(new CustomEvent(SPLIT_EVENT, { detail: { id: threadId, way } }));
}
