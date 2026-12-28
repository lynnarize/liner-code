/*
  A server's page, kept loaded out of sight (ServerPage.tsx draws it, ServerFrame.tsx is what is in it). Loading one takes a good third of a
  second even from this computer's own disk, and a bot of yours should open like any other: so the page of the computer your bots live on
  is there from the moment the Bots list is up, and goes back out of sight, whole, when you leave it. One at most, only while that computer
  answers, and never one of a computer that sleeps when nothing runs, which it would hold awake (always-words.ts pageToKeep). At rest it
  shows no bot, so nothing there counts as read or seen: it holds the server's list and the newest chats, and asks this Mac's engine nothing.

  A page in a frame loads anew when its frame is moved in the document, but for `moveBefore`, which keeps it as it is. A window without that
  (a browser, while developing) loads each anew, as before.
*/
import { placeUrl, SERVER_FRAME } from "../place.ts";
import { heardFrom, readToWindow, TO_PAGE, type Bar, type ToPage, type ToWindow } from "./server-page.ts";

/** What the page last said of itself, so whoever takes the frame knows it at once. `up` counts how often its code came in. */
export type FrameNow = { up: number; ready: boolean; gone: boolean; over: boolean; bar: Bar[] };
export type Frame = { id: string; el: HTMLIFrameElement; now: FrameNow; /** Set by the page that shows it, and gone while it rests. */ hear?: (m: ToWindow) => void };

const FRESH: FrameNow = { up: 0, ready: false, gone: false, over: false, bar: [] };
/** The frames there are: the one that shows, and the one that rests, which can be the same one by turns. */
const frames = new Set<Frame>();
let resting: Frame | undefined;
/** The server whose page is to be kept, as App.tsx last said. */
let keep: string | undefined;

const moves = () => typeof Element !== "undefined" && "moveBefore" in Element.prototype;
const move = (to: Element, el: Element) => (to as Element & { moveBefore(el: Element, before: Node | null): void }).moveBefore(el, null);

/** Where one rests: out of sight and reach, as large as the sheet it comes back to, so it is laid out already. */
function restroom(): HTMLElement {
  const had = document.querySelector<HTMLElement>(".lc-srvp-rest");
  if (had) return had;
  const el = document.createElement("div");
  el.className = "lc-srvp-rest";
  el.inert = true;
  el.setAttribute("aria-hidden", "true");
  document.body.append(el);
  return el;
}
const asLargeAs = (room: HTMLElement, at: Element | null) => {
  const r = at?.getBoundingClientRect();
  if (r?.width && r.height) Object.assign(room.style, { width: `${r.width}px`, height: `${r.height}px` });
};

function hear(e: MessageEvent) {
  for (const f of frames) {
    if (!heardFrom(e, f.el.contentWindow, location.origin)) continue;
    const m = readToWindow(e.data);
    if (!m) return;
    // Loaded anew, nothing is up in it, whatever the page before it had said.
    if (m.liner === "up") f.now = { ...FRESH, up: f.now.up + 1 };
    else if (m.liner === "state") f.now = { ...f.now, ready: m.ready, gone: m.gone };
    else if (m.liner === "over") f.now = { ...f.now, over: m.on };
    else if (m.liner === "bar") f.now = { ...f.now, bar: m.bar };
    return f.hear?.(m);
  }
}
function make(id: string, into: Element): Frame {
  if (!frames.size) window.addEventListener("message", hear);
  const el = document.createElement("iframe");
  el.className = SERVER_FRAME;
  el.src = placeUrl(id);
  const f: Frame = { id, el, now: FRESH };
  frames.add(f);
  into.append(el);
  return f;
}
function drop(f: Frame) {
  if (resting === f) resting = undefined;
  frames.delete(f);
  f.el.remove();
  if (!frames.size) window.removeEventListener("message", hear);
}

export const sayTo = (f: Frame | undefined, m: ToPage) => f?.el.contentWindow?.dispatchEvent(new CustomEvent(TO_PAGE, { detail: m }));
/** Whether that server's page is loaded already, so opening a bot there needs nothing in its place. */
export const pageRests = (id: string) => resting?.id === id && resting.now.up > 0;

/** Keeps that server's page loaded from now on, or none. The one that shows is left as it is, whichever it is. */
export function keepPage(id: string | undefined) {
  keep = moves() ? id : undefined;
  if (resting && resting.id !== keep) drop(resting);
  if (!keep || [...frames].some((f) => f.id === keep)) return;
  const room = restroom();
  asLargeAs(room, document.querySelector(".lc-paper"));
  resting = make(keep, room);
}

/** A server's frame, put where it shows: the one that rests, or a new one. */
export function takeFrame(id: string, into: Element): Frame {
  const had = resting?.id === id ? resting : undefined;
  if (!had) return make(id, into);
  resting = undefined;
  move(into, had.el);
  return had;
}
/** Given back as its place goes: it rests, showing no bot, where it is the one to keep, and else it is over. */
export function leaveFrame(f: Frame) {
  f.hear = undefined;
  if (!frames.has(f)) return;
  if (f.id !== keep || resting) return drop(f);
  // The keyboard goes back to the window: nothing typed after this is for a page nobody sees.
  if (document.activeElement === f.el) f.el.blur();
  const room = restroom();
  asLargeAs(room, f.el);
  try {
    move(room, f.el);
  } catch {
    // Its place is out of the document already, and its page with it.
    return drop(f);
  }
  resting = f;
  sayTo(f, { liner: "rest" });
}
