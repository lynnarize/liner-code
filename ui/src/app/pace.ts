/*
  How often the pages in this window may move. A page that draws at every refresh costs the same whether you look or not: an
  ordinary three.js scene in the Browser kept a third of an M5's graphics and two thirds of a core busy for as long as it was
  open. So a page goes at every refresh while you are at it, and at half of them while its session's agent works, once another app
  is in front, or when the window hasn't been touched for a minute; point at the page and it is back at once (pace-rules.ts). One
  drawn small (a design's card) or on Liner Design's canvas always goes at half, until you press Play there. A page out of sight needs nothing from here:
  Chromium stops it.

  Every page the app shows says it is there when it loads (contracts/src/pace.ts) and is answered with its pace, and hears each
  change of it. One that was stopped until its window had the width it is drawn for is loaded again here. A page that says nothing,
  one with no script of ours in it, is left alone.
*/
import { paceEnds, paceOf, type PaceKind } from "./pace-rules.ts";

/** The frames that said they are there: when each was last touched and loaded, and the pace it was last told. One taken off the page is dropped at the next look. */
const pages = new Map<HTMLIFrameElement, { touched: number; loaded: number; told: number }>();
let touchedAt = Date.now();
let front = true;
let timer = 0;

const watchOf = (p: { touched: number; loaded: number }) => ({ app: Date.now() - touchedAt, page: Date.now() - p.touched, loaded: Date.now() - p.loaded, front });
/** Tells every page whose pace changed, and looks again when one changes by itself. */
function look() {
  window.clearTimeout(timer);
  let next = Infinity;
  for (const [f, p] of pages) {
    if (!f.isConnected) {
      pages.delete(f);
      continue;
    }
    const kind = f.dataset.pace as PaceKind;
    const w = watchOf(p);
    const pace = paceOf(kind, w);
    if (pace !== p.told) f.contentWindow?.postMessage({ __linerPace: (p.told = pace) }, "*");
    next = Math.min(next, paceEnds(kind, w) ?? Infinity);
  }
  if (next < Infinity) timer = window.setTimeout(look, next + 50);
}
/** A frame whose `data-pace` changed is told its pace again. */
export const paceAgain = (f: HTMLIFrameElement | null) => void (f && pages.has(f) && look());

/** You touched the window. Every move of the pointer comes here, so the pages are looked at again only after a second without one. */
function touched() {
  const quiet = Date.now() - touchedAt > 1000;
  touchedAt = Date.now();
  if (quiet) look();
}

/** Pages stopped before they began, since their window wasn't as wide as it is drawn yet, and how often in a row. */
const held = new WeakMap<HTMLIFrameElement, number>();
/**
 * Loads such a page again. One whose width never comes (`right` false), or keeps not being there, starts as it is: its frame's name goes.
 * The page in a frame keeps the name the frame was put there with, whatever its attribute says later, so the frame is taken out and put
 * back in its place, which loads it too. With the attribute alone a page on a slow computer was loaded again for ever, and stayed empty.
 */
function restart(f: HTMLIFrameElement, right: boolean) {
  const n = (held.get(f) ?? 0) + 1;
  held.set(f, n);
  if (!right || n > 20) {
    f.name = "";
    const { parentNode, nextSibling } = f;
    f.remove();
    parentNode?.insertBefore(f, nextSibling);
    return;
  }
  const from = f.hasAttribute("srcdoc") ? "srcdoc" : "src";
  f.setAttribute(from, f.getAttribute(from) ?? "");
}

/** Starts it for this window; the answer stops it. */
export function startPace() {
  // Focus going into a frame blurs the window too, but the page as a whole still has it.
  const focus = () => {
    front = document.hasFocus();
    if (front) touchedAt = Date.now();
    look();
  };
  const later = () => void window.setTimeout(focus, 0);
  const heard = (e: MessageEvent) => {
    if (!e.data || typeof e.data !== "object" || !(e.data.__linerPaced === true || e.data.__linerTouched === true || typeof e.data.__linerHeld === "boolean")) return;
    const f = [...document.querySelectorAll("iframe")].find((x) => x.contentWindow === e.source);
    if (!f) return;
    if (typeof e.data.__linerHeld === "boolean") return restart(f, e.data.__linerHeld);
    // It says it is there each time it loads, and knows no pace then.
    if (e.data.__linerPaced === true) held.delete(f), pages.set(f, { touched: pages.get(f)?.touched ?? -Infinity, loaded: Date.now(), told: 0 });
    else {
      touchedAt = Date.now();
      const p = pages.get(f);
      if (p) p.touched = Date.now();
    }
    look();
  };
  const TOUCHES = ["pointermove", "pointerdown", "wheel", "keydown"] as const;
  for (const k of TOUCHES) window.addEventListener(k, touched, { capture: true, passive: true });
  window.addEventListener("focus", later);
  window.addEventListener("blur", later);
  window.addEventListener("message", heard);
  focus();
  return () => {
    for (const k of TOUCHES) window.removeEventListener(k, touched, { capture: true });
    window.removeEventListener("focus", later);
    window.removeEventListener("blur", later);
    window.removeEventListener("message", heard);
    window.clearTimeout(timer);
  };
}
