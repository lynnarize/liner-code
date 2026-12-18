/*
  Which engine the window looks at: this Mac's own, or one of your servers' through it (contracts/src/servers.ts). The place is
  kept per window in sessionStorage (`lc:place`: "" or a server's id), so a reload stays where it was and another window keeps
  its own. On a server the window's base is the Mac's engine's `/remote/<id>`, which puts the server's token in place of the
  Mac's: the page keeps the Mac's token and never holds the server's. Also the words of the strip over the server view and of
  the screen shown while the server can't be reached. No React and no alias imports, so plain Node can test it
  (engine/test/servers-ui-place.test.ts).
*/
import type { ServerLink } from "../../../contracts/src/index.ts";

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };

export const PLACE_KEY = "lc:place";
/** A server's id as the Mac's list makes it: anything else kept under the key is no place, and the window looks at this Mac. */
const ID = /^[A-Za-z0-9_-]{1,80}$/;

/** The place kept for this window: a server's id, or "" for this Mac (also when storage is off or holds something else). */
export function readPlace(s: Store | undefined): string {
  try {
    const v = s?.getItem(PLACE_KEY) ?? "";
    return ID.test(v) ? v : "";
  } catch {
    return "";
  }
}

/** Where the window's calls go: the Mac's engine itself, or its `/remote/<id>` for a server. */
export const placeBase = (macBase: string, place: string) => (place ? `${macBase}/remote/${encodeURIComponent(place)}` : macBase);

/**
  Where While you were away keeps the person's last moment here: one per place, since a server's bots wake while the Mac's
  sleep and the other way round. This Mac keeps the key it always had, so nothing resets.
*/
export const hereKey = (place: string) => (place ? `lc:bots-here:${place}` : "lc:bots-here");

/** What the window opens once it has switched places: a bot's chat or a group's, as App.tsx keeps its view. */
export type PlaceOpen = { kind: "bot" | "group"; id: string };

/** How the server's link stands, in the strip's words: a word, and the link's own sentence while it is down. */
export function linkWords(link: ServerLink | undefined): { word: string; line?: string } {
  const s = link?.state ?? "connecting";
  if (s === "offline") return { word: "Offline", ...(link?.error ? { line: link.error } : {}) };
  if (s === "connecting") return { word: "Connecting" };
  return { word: "Connected" };
}

/** How long the window waits on a server engine that doesn't answer before it says so, rather than showing a spinner for ever. */
export const AWAY_SAY_MS = 12_000;

/**
  What the window shows while the server it looks at hasn't answered: a sentence and a line, never an endless spinner. The
  Mac's engine not answering comes first (nothing reaches a server without it), then the link down, then a link still being
  made or an engine that doesn't answer through a link that is up, each said once it has gone on for AWAY_SAY_MS.
  `macAnswers`: whether the Mac's engine answered its last servers.list (undefined before the first answer).
*/
export function awayWords(name: string, link: ServerLink | undefined, macAnswers: boolean | undefined, waited: number): { title: string; line?: string; working: boolean } {
  if (macAnswers === false) return { title: "This Mac's engine isn't answering", line: `Liner Code reaches ${name} through it. Go back to this Mac, and try again once it answers.`, working: false };
  if (link?.state === "offline") return { title: `${name} can't be reached`, line: link.error ?? "Its link is down. Liner Code tries again by itself.", working: false };
  if (!link || link.state === "connecting") {
    if (waited < AWAY_SAY_MS) return { title: `Connecting to ${name}`, working: true };
    return { title: `${name} isn't answering yet`, line: "Liner Code keeps trying. You can go back to this Mac meanwhile.", working: true };
  }
  if (waited < AWAY_SAY_MS) return { title: `Opening ${name}`, working: true };
  return { title: `Liner Code on ${name} isn't answering`, line: `The link is up, but its engine doesn't answer. Update it from Where bots live, or restart it on ${name}.`, working: false };
}

/**
  What the Mac's shell must not do for a server's window: open a folder picker, Finder, a terminal or an editor on this Mac's
  paths for the server's sessions, or keep a key in this Mac's keychain while the page talks to the server. Each says why in
  words where someone pressed for it (bridge.ts).
*/
export const macOnlyWords = (server: string) => `That opens on this Mac, not on ${server}.`;
export const keyRefusal = (server: string) => `Keys are kept on this Mac. Go back to this Mac to add one; ${server} keeps its own.`;

/**
  The chat a switch of place asked to open (goPlace), kept apart from the window's view so the window opens it once its bot or
  group is there, even when the list comes after the first snapshot. It waits PLACE_OPEN_MS at most, then the window stays
  where it is.
*/
export const PLACE_OPEN_KEY = "lc:place-open";
export const PLACE_OPEN_MS = 20_000;
export type PlaceOpenKept = PlaceOpen & { until: number };
export const placeOpenValue = (open: PlaceOpen, now: number) => JSON.stringify({ kind: open.kind, id: open.id, until: now + PLACE_OPEN_MS });
/** What was kept, while it still stands: a bot's or group's chat with an id, not yet past its time. Anything else is nothing. */
export function readPlaceOpen(raw: string | null, now: number): PlaceOpenKept | null {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<PlaceOpenKept>) : null;
    if (!v || (v.kind !== "bot" && v.kind !== "group") || typeof v.id !== "string" || !v.id || typeof v.until !== "number" || v.until < now) return null;
    return { kind: v.kind, id: v.id, until: v.until };
  } catch {
    return null;
  }
}
/** Whether the window holds what was asked for yet: the bot (not deleted), or the group (not ended). */
export const placeOpenThere = (o: PlaceOpen, bots: readonly { id: string; retired?: unknown }[], groups: readonly { id: string; ended?: unknown }[]) => (o.kind === "bot" ? bots.some((b) => b.id === o.id && !b.retired) : groups.some((g) => g.id === o.id && !g.ended));
/** Reads what goPlace kept and takes it out of storage, so a later reload doesn't open it again; storage that throws is nothing. */
export function takePlaceOpen(s: { getItem(k: string): string | null; removeItem(k: string): void } | undefined, now: number): PlaceOpenKept | null {
  try {
    const o = readPlaceOpen(s?.getItem(PLACE_OPEN_KEY) ?? null, now);
    s?.removeItem(PLACE_OPEN_KEY);
    return o;
  } catch {
    return null;
  }
}
