/*
  Which engine a page talks to: this Mac's own, or one of your servers' through it (contracts/src/servers.ts).

  How the app talks to two engines at once. The window is one page and talks to this Mac's engine alone. What lives on a server
  (a bot's chat, a session it runs, the server's own settings) is a second page of the same app in a frame inside the window's
  page (bots/ServerPage.tsx draws the frame, bots/ServerFrame.tsx is the page in it), and that page talks to that one server's
  engine alone. A page's engine is set once, by its address (`?at=<server id>`), as its scripts start: never by an id, and never
  changed afterwards. Everything the app is made of (the state, the event stream, each call, a file, a picture, an answer to an
  ask, the timelines) is the page's own, so nothing has to be told which engine it is for, and nothing can be sent to the wrong one.

  Why not one state that holds both: a bot that moved keeps its ids, and this Mac keeps its frozen chat under the same ones, so
  an id says nothing of the engine it belongs to. Every one of the app's hundreds of calls and readers would have to be handed its
  place, and the first one forgotten would send your words, or your yes, to the other computer.

  The two pages say little to each other, in a few fixed words (bots/server-page.ts): what to show, a pop-up of the window's, a
  notice. Only servers.*, instabox.*, the moves, Land here, net.online and a sign-in filled from this Mac's Vault (desk.logins,
  desk.signIn) go to this Mac's own engine from a server's page (engine.ts rpcMac).
  The server's page has the base `/remote/<id>` of the Mac's engine, which puts the server's token in place of the Mac's: no page
  ever holds a server's token. engine/test/servers-ui-frame.test.ts runs both pages side by side and reads every request.

  No React and no alias imports, so plain Node can test it (engine/test/servers-ui-place.test.ts).
*/
import type { ServerLink } from "../../../contracts/src/index.ts";

/** What names the server in the address of a server's page. */
export const PLACE_PARAM = "at";
/** A server's id as the Mac's list makes it: anything else in the address is no place, and the page talks to this Mac. */
const ID = /^[A-Za-z0-9_-]{1,80}$/;

/** What of a window tells its place: its address, and which frame of which page it is in. */
type Page = { location?: { search: string }; parent?: unknown; self?: unknown; top?: unknown; frameElement?: { className: string } | null };
/** The class of the one frame the window makes for a server (bots/ServerPage.tsx). */
export const SERVER_FRAME = "lc-srvp-f";
/**
  Whether a page is in the frame the window made for a server: a frame of the window itself, which only a page of the same origin can
  see the element of. The app's page opened in any other frame (a page an agent shows, one a server names) is not one.
*/
const serverFrame = (w: Page): boolean => {
  try {
    return Boolean(w.parent) && w.parent !== w.self && w.parent === w.top && w.frameElement?.className === SERVER_FRAME;
  } catch {
    return false;
  }
};
/**
  The server a page is for, or "" for this Mac. Only a page in the frame the window made for a server has one: a window of the app is
  always this Mac's, whatever its address says, so no link or reload can turn the whole window to another engine.
*/
export function placeOf(w: Page | undefined): string {
  if (!w?.location || !serverFrame(w)) return "";
  const id = new URLSearchParams(w.location.search).get(PLACE_PARAM) ?? "";
  return ID.test(id) ? id : "";
}
/** Whether the app starts in this page at all: in a window of its own, or as a server's page. In any other frame it draws nothing and asks no engine for anything. */
export const startsIn = (w: Page): boolean => !w.parent || w.parent === w.self || placeOf(w) !== "";
/** This page's place, read once as its scripts start. */
export const PLACE = placeOf(globalThis as unknown as Page);

/** The address of a server's page, beside the window's own. */
export const placeUrl = (id: string) => `?${PLACE_PARAM}=${encodeURIComponent(id)}`;

/** Where a page's calls go: the Mac's engine itself, or its `/remote/<id>` for a server. */
export const placeBase = (macBase: string, place: string) => (place ? `${macBase}/remote/${encodeURIComponent(place)}` : macBase);

/**
  Where While you were away keeps the person's last moment here: one per place, since a server's bots wake while the Mac's
  sleep and the other way round. This Mac keeps the key it always had, so nothing resets.
*/
export const hereKey = (place: string) => (place ? `lc:bots-here:${place}` : "lc:bots-here");

/** An address on this computer itself: a page a server names there is a page of this Mac's, never the server's. */
export function onThisComputer(url: string): boolean {
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
    return h === "localhost" || h.endsWith(".localhost") || /^127\./.test(h) || h === "0.0.0.0" || h === "::" || h === "::1" || /^::ffff:(127\.|7f)/.test(h);
  } catch {
    return false;
  }
}
/** Said where a page on the server would show, and by a press that asks for one: its Browser can't reach that computer yet. */
export const noPagesWords = (server: string) => `Pages on ${server} can't be shown here yet.`;
/** What an agent on the server hears when it asks for the Browser: in the words the engine reads as none being open (agent-tools.ts NOT_HERE), so it reads its page as text and goes on. */
export const NO_BROWSER = "The Browser isn't open in Liner Code: pages on this server can't be shown there yet. Go on without it.";

/** How long the page waits on a server engine that doesn't answer before it says so, rather than showing a spinner for ever. */
export const AWAY_SAY_MS = 12_000;

/**
  What stands in a server's page while that server hasn't answered: a sentence and a line, never an endless spinner. The
  Mac's engine not answering comes first (nothing reaches a server without it), then the link down, then a link still being
  made or an engine that doesn't answer through a link that is up, each said once it has gone on for AWAY_SAY_MS.
  `macAnswers`: whether the Mac's engine answered its last servers.list (undefined before the first answer).
*/
export function awayWords(name: string, link: ServerLink | undefined, macAnswers: boolean | undefined, waited: number): { title: string; line?: string; working: boolean } {
  if (macAnswers === false) return { title: "This Mac's engine isn't answering", line: `Liner Code reaches ${name} through it. This goes on once it answers.`, working: false };
  if (link?.state === "offline") return { title: `${name} can't be reached`, line: link.error ?? "Its link is down. Liner Code tries again by itself.", working: false };
  if (!link || link.state === "connecting") {
    // The link's own sentence says more than a wait: said as soon as there is one.
    if (waited < AWAY_SAY_MS && !link?.error) return { title: `Connecting to ${name}`, working: true };
    // Reached over SSH, with no Liner Code running there for a while: on a server with no systemd it stays so until it is started.
    if (link?.error && waited >= AWAY_SAY_MS) return { title: `${name} isn't answering yet`, line: `${link.error} Start it from Where bots live, or restart it on ${name}.`, working: true };
    return { title: `${name} isn't answering yet`, line: link?.error ?? "Liner Code keeps trying. Everything on this Mac goes on meanwhile.", working: true };
  }
  if (waited < AWAY_SAY_MS) return { title: `Opening ${name}`, working: true };
  return { title: `Liner Code on ${name} isn't answering`, line: `The link is up, but its engine doesn't answer. Start it from Where bots live, or restart it on ${name}.`, working: false };
}

/**
  What the Mac's shell must not do for a server's page: open a folder picker, Finder, a terminal or an editor on this Mac's
  paths for the server's sessions, or keep a key in this Mac's keychain while the page talks to the server. Each says why in
  words where someone pressed for it (bridge.ts).
*/
export const macOnlyWords = (server: string) => `That opens on this Mac, not on ${server}.`;
export const keyRefusal = (server: string) => `Keys are kept on this Mac, never sent to ${server}.`;
