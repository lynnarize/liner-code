/*
  When the person was last here, for While you were away (AwayCard.tsx). Here means the window shows and has the focus; away
  is the window hidden or without the focus for AWAY_MS or more, or Liner Code not running. The moment is kept in
  localStorage, so a reload or a quit counts too. Coming back after such a time makes one away period, shown once: in the
  first bot chat opened (or the one showing), until its card is closed. No React and no alias imports, so plain Node can test
  the steps (engine/test/bots-wakes-ui.test.ts).
  Kept per place (place.ts hereKey): a server's page keeps its own moment, since its bots wake while the Mac's sleep.
  The person is here only while the page's engine answers (engine.ts says so, setEngineUp): a window left in front
  of an engine that is down, or of a server that doesn't answer, shows them nothing of what the bots do, so it counts as away.
*/
import { hereKey, PLACE } from "../place.ts";

/** Away this long or more makes an away period. */
export const AWAY_MS = 30 * 60_000;
/** How often the moment is written while the person is here, so a quit or a crash loses at most this much. */
export const HERE_TICK_MS = 60_000;

/**
  `here`: the last moment the person was here. `left`: when they left (the window hidden or blurred), while they are away.
  `away`: the newest away period, `chat` the bot chat it shows in once one opened, `closed` once its card was closed.
*/
export type HereState = { here: number; left?: number; away?: { since: number; to: number; chat?: string; closed?: true } };

/** The person is here now (or still is, at a tick): after an absence of AWAY_MS or more that is a new away period, which replaces the last. */
export function cameBack(s: HereState, now: number): HereState {
  const left = s.left ?? s.here;
  if (now - left >= AWAY_MS) return { here: now, away: { since: left, to: now } };
  return { here: now, ...(s.away ? { away: s.away } : {}) };
}
/** The person left (the window hidden or blurred): from now they are away, unless they already were. */
export const wentAway = (s: HereState, now: number): HereState => (s.left !== undefined ? s : { ...s, here: now, left: now });
/** The away period a chat shows: the open one, in this chat or in none yet. */
export const awayFor = (s: HereState, chat: string) => (s.away && !s.away.closed && (!s.away.chat || s.away.chat === chat) ? s.away : undefined);
/** A chat takes the open away period for itself, so it shows in no other. */
export const claim = (s: HereState, chat: string): HereState => (s.away && !s.away.closed && !s.away.chat ? { ...s, away: { ...s.away, chat } } : s);
/** Its card was closed, or there was nothing to show: seen until the next time away. */
export const seen = (s: HereState): HereState => (s.away ? { ...s, away: { ...s.away, closed: true } } : s);

/** The state as kept, or a fresh one: what isn't a moment is no state. */
export function readHere(raw: string | null, now: number): HereState {
  try {
    const v = raw ? (JSON.parse(raw) as HereState) : undefined;
    if (v && typeof v.here === "number" && Number.isFinite(v.here)) return v;
  } catch {
    // A broken value starts again from now.
  }
  return { here: now };
}

/*
  The one copy in the app: App.tsx starts watching the window once (watchHere), and each bot chat reads it (useHere in
  AwayCard.tsx). Each change is written to localStorage and heard by the chats.
*/
type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
let state: HereState | undefined;
const heard = new Set<() => void>();
let kept: Store | undefined;
/** Whether the page's engine answers now; down until its first snapshot. */
let engineUp = false;
/** Looks again whether the person is here, once watchHere has started. */
let recheck: (() => void) | undefined;
/** The engine came up or went down (engine.ts, as its stream connects or drops): the person's moment stops or goes on with it. */
export function setEngineUp(up: boolean) {
  if (engineUp === up) return;
  engineUp = up;
  recheck?.();
}
/** The key this page keeps its moment under: this Mac's, or its server's. */
let key = hereKey("");
export const hereNow = () => state;
export function subscribeHere(fn: () => void) {
  heard.add(fn);
  return () => void heard.delete(fn);
}
export function setHere(next: HereState) {
  if (state && JSON.stringify(state) === JSON.stringify(next)) return;
  state = next;
  try {
    kept?.setItem(key, JSON.stringify(next));
  } catch {
    // Storage full or off: the period still holds for this run.
  }
  for (const fn of heard) fn();
}

/**
  Watches the window: shown with the focus is here, hidden or blurred is away. On start the kept moment counts as when the
  person left, as Liner Code wasn't running since. Returns the stop.
*/
/** What watchHere needs of the window, named here so the engine's tests (which have no DOM types) can read this file. */
type Win = {
  localStorage: Store;
  document: { visibilityState: string; hasFocus(): boolean; addEventListener(type: string, fn: () => void): void; removeEventListener(type: string, fn: () => void): void };
  setInterval(fn: () => void, ms: number): number;
  clearInterval(id: number): void;
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string, fn: () => void): void;
};

/** `place`: whose moment it is, this page's own unless a test says. */
export function watchHere(win: Win, store: Store = win.localStorage, place = PLACE): () => void {
  kept = store;
  key = hereKey(place);
  const now = () => Date.now();
  const isHere = () => engineUp && win.document.visibilityState === "visible" && win.document.hasFocus();
  const was = readHere(store.getItem(key), now());
  const start = { ...was, left: was.left ?? was.here };
  // Written as it starts, here or not (the engine may not answer yet), so the place's key holds it from the first moment.
  state = undefined;
  setHere(isHere() ? cameBack(start, now()) : start);
  // Another window of the app may have been the one in front meanwhile: its moment counts as much, so the newer of the two is meant.
  const latest = () => {
    const theirs = readHere(store.getItem(key), 0);
    return theirs.here > hereNow()!.here ? theirs : hereNow()!;
  };
  const check = () => setHere(isHere() ? cameBack(latest(), now()) : wentAway(hereNow()!, now()));
  recheck = check;
  // A tick while here moves the moment on; a tick long after the last one (the Mac slept with the window in front) is a
  // time away as well.
  const tick = win.setInterval(() => isHere() && setHere(cameBack(latest(), now())), HERE_TICK_MS);
  win.addEventListener("focus", check);
  win.addEventListener("blur", check);
  win.document.addEventListener("visibilitychange", check);
  return () => {
    if (recheck === check) recheck = undefined;
    win.clearInterval(tick);
    win.removeEventListener("focus", check);
    win.removeEventListener("blur", check);
    win.document.removeEventListener("visibilitychange", check);
  };
}
