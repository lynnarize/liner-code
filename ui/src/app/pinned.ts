/*
  Whether the session details card is pinned at the chat's right (Session.tsx): one choice for every
  session and every launch, so it stays where you left it as you move between sessions. Kept in localStorage, which can
  be shut (a private window): then it lasts as long as the page.
*/
import { useSyncExternalStore } from "react";

const KEY = "lc:session-card";
let pinned = (() => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
})();
const watchers = new Set<() => void>();

export function setSessionPinned(next: boolean | ((was: boolean) => boolean)) {
  const v = typeof next === "function" ? next(pinned) : next;
  if (v === pinned) return;
  pinned = v;
  try {
    localStorage.setItem(KEY, v ? "1" : "0");
  } catch {}
  for (const w of watchers) w();
}

export function useSessionPinned() {
  return useSyncExternalStore(
    (w) => (watchers.add(w), () => void watchers.delete(w)),
    () => pinned,
  );
}

/*
  The card and the right panel (the person, 2026-12-15): the card steps aside while the panel is open and comes back as
  the panel closes, so the two never crowd the chat between them. The choice itself (`pinned`) is left as it was: only
  what shows changes. Asked for while the panel is open (its toggle, its key, ⌘K, the context ring), the card shows beside
  the panel after all, until the panel next opens or closes. `over` is that ask. Unlike the choice it belongs to the
  session it was made in (`overFor`): another session whose panel is already open is not shown a card nobody asked for
  there. It is not kept past a launch.
*/
let over = false;
let overFor: string | undefined;
/** Whether an ask for the card over the panel holds in this session: one made with no session named holds anywhere. */
export const cardOverIn = (sessionId?: string) => over && (overFor === undefined || sessionId === undefined || overFor === sessionId);
/** Whether the card shows: it is on, and the panel is shut or the card was asked for over it. */
export const cardShows = (o: { pinned: boolean; panel: boolean; over: boolean }) => o.pinned && (!o.panel || o.over);
export function useCardOver(sessionId?: string) {
  return useSyncExternalStore(
    (w) => (watchers.add(w), () => void watchers.delete(w)),
    () => cardOverIn(sessionId),
  );
}
/** The panel opened or closed (Session.tsx): an ask for the card over the last panel doesn't hold for this one. */
export function panelMoved() {
  if (!over) return;
  over = false;
  overFor = undefined;
  for (const w of watchers) w();
}
/**
  The details toggle (the top row's button and its key). A card that stepped aside for the panel comes back beside it,
  rather than being shut by a press that looks like "show it"; otherwise the press turns the card on or off.
*/
export function toggleDetails(panel: boolean, sessionId?: string) {
  const aside = pinned && panel && !cardOverIn(sessionId);
  over = true;
  overFor = sessionId;
  if (!aside) return setSessionPinned((p) => !p);
  for (const w of watchers) w();
}

/*
  Whether the card's Context row is unfolded (its sources, a row each, and the note under them): one choice for every
  session while the app is open, as the card itself is one, and not kept past a launch, where the card opens lean again.
  `shown` counts the times something asked to see the Context (the message box's ring): the card scrolls its row into
  view for each.
*/
let context = { open: false, shown: 0 };
const contextWatchers = new Set<() => void>();
export function setContextOpen(open: boolean) {
  if (open === context.open) return;
  context = { ...context, open };
  for (const w of contextWatchers) w();
}
/** The two choices as they stand, outside a render (engine/test/session-card.test.ts reads them). */
export const detailsNow = () => ({ shown: pinned, over, context });
export function useContextOpen() {
  return useSyncExternalStore(
    (w) => (contextWatchers.add(w), () => void contextWatchers.delete(w)),
    () => context,
  );
}

/**
  Every way into the session's details by name (the title's menu, ⌘K, a notification that asked for the Session
  tab before it went): the card shows, whether or not the panel is open. `context` unfolds its Context row and brings it
  into view, as the message box's ring and "N% of context" ask.
*/
export function showDetails(o: { context?: boolean; session?: string } = {}) {
  // Asked for by name, it shows beside an open panel too. Said before the choice changes, so one notice covers both.
  const was = cardOverIn(o.session);
  over = true;
  overFor = o.session;
  if (pinned && !was) for (const w of watchers) w();
  setSessionPinned(true);
  if (!o.context) return;
  context = { open: true, shown: context.shown + 1 };
  for (const w of contextWatchers) w();
}
