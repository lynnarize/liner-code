/*
  Whether this computer has internet, as the system tells the window (navigator.onLine): nobody is asked, so no request is made
  to find out. It is the whole computer's line and never one service that is down, whose turn says its own error.

  The engine is told too (net.online), as it changes, again each half minute while there is none, and as the engine comes back:
  it is the one that holds what was sent and carries on what was cut (engine/src/offline.ts). Always this Mac's own engine: a
  server the window looks at has a line of its own.
*/
import { useSyncExternalStore } from "react";
import { getState, rpcMac, subscribe } from "./engine";
import { textRead, wordWrite as textWrite } from "./kept.ts";

/** How often the engine hears again that there is no internet, well inside the time it takes a silent app as back (OFFLINE_STALE_MS). */
const SAY_AGAIN_MS = 30_000;

const now = () => typeof navigator === "undefined" || navigator.onLine !== false;
const say = () => void rpcMac("net.online", { online: now() }).catch(() => {});

/*
  When the line went, as this window saw it go: kept for the window alone, so a reload still knows. One that opened with no line
  never saw it go and says no time, rather than the time it opened.
*/
const SINCE = "lc:offline-since";
const markSince = () => textWrite(sessionStorage, SINCE, now() ? "" : String(Date.now()));
/** Since when there has been no internet, or undefined where that isn't known. */
export const offlineSince = (): number | undefined => (now() ? undefined : Number(textRead(sessionStorage, SINCE, null)) || undefined);

let started = false;
export function startOnline() {
  if (started || typeof window === "undefined") return;
  started = true;
  if (now()) markSince();
  window.addEventListener("online", markSince);
  window.addEventListener("offline", markSince);
  window.addEventListener("online", say);
  window.addEventListener("offline", say);
  window.setInterval(() => !now() && say(), SAY_AGAIN_MS);
  let was = false;
  subscribe(() => {
    const is = getState().connected;
    if (is && !was) say();
    was = is;
  });
}

const watch = (fn: () => void) => {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
};
/** True while this computer has internet, live. */
export const useOnline = () => useSyncExternalStore(watch, now, () => true);
