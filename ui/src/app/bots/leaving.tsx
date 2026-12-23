/*
  How the cards, rows and pop-ups of the bots change size when something in them comes or goes, on the app's own fold
  (motion.ts MOTION.fold and its settling curve). Two things, for what the shared fold (ui.tsx Unfold) can't hold:
  a part whose owner takes it away (a card whose question was answered elsewhere, a row that was deleted) leaves a still picture
  that fades and folds in its place, so what is under it moves up and doesn't jump; and a box whose insides are changed for others
  (a pop-up's next step) goes from the size it had to the one it has now. Nothing here runs under Reduce motion.
*/
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { prefersReducedMotion } from "@liner/lib/spring";
import { pictureOf } from "../glide";
import { EASE_IN, EXIT_SLACK, MOTION, SETTLE } from "../motion";
import { startRoom } from "./fold-room";
import "./bots.css";

/** What a gap or a margin comes to, in px. */
const px = (v: string) => parseFloat(v) || 0;
/**
  Call it as `el` goes, before it is out of the page: a picture of it takes its place, fades as a fold's insides do and gives its
  room back over the fold. Nothing is left when it stays after all, or when what holds it goes too (the chat was left). `when` is
  asked once the page has changed, and can say no.
*/
export function foldAway(el: HTMLElement, when?: () => boolean) {
  if (!el.isConnected || prefersReducedMotion()) return;
  const parent = el.parentElement;
  const h = el.offsetHeight;
  if (!parent || !h) return;
  const st = getComputedStyle(el);
  const [over, under] = [px(st.marginTop), px(st.marginBottom)];
  // The gap round it is its list's: a turn of a chat stands aside, and the gap is the timeline's (bots.css .lc-turn).
  let list: HTMLElement | null = parent;
  while (list && getComputedStyle(list).display === "contents") list = list.parentElement;
  const gap = list ? px(getComputedStyle(list).rowGap) : 0;
  const tall = list?.offsetHeight ?? 0;
  const before: Element[] = [];
  for (let n = el.previousElementSibling; n; n = n.previousElementSibling) before.push(n);
  queueMicrotask(() => {
    if (el.isConnected || !parent.isConnected || when?.() === false) return;
    const picture = pictureOf(el).el;
    Object.assign(picture.style, { marginTop: `${over}px`, marginBottom: `${under}px` });
    const box = document.createElement(el.tagName === "LI" ? "li" : "div");
    box.className = "lc-gone";
    box.dataset.picture = "";
    box.inert = true;
    box.setAttribute("aria-hidden", "true");
    box.append(picture);
    // Over what stands in its place now (the line that says how it ended), which rises to its place as this goes.
    const last = before.find((n) => n.parentElement === parent);
    parent.insertBefore(box, last ? last.nextSibling : parent.firstChild);
    // What came has its room already: this starts shorter by as much, so nothing under the two moves in the first frame.
    const start = startRoom(over + h + under, tall, list?.offsetHeight ?? tall);
    picture.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: EASE_IN, fill: "forwards" });
    const run = box.animate([{ height: `${start}px`, marginBottom: "0px" }, { height: "0px", marginBottom: `${-gap}px` }], { duration: MOTION.fold, easing: SETTLE, fill: "forwards" });
    const gone = () => (window.clearTimeout(timer), box.remove());
    const timer = window.setTimeout(gone, MOTION.fold + EXIT_SLACK);
    run.onfinish = gone;
  });
}

/**
  Drawn in a part, the last thing in it: when its owner takes the part away, it folds away. `of` is the part; left out, it is what this
  is drawn in. `when` can say no as it goes (a part that another takes the place of).
*/
export function FoldsAway({ of, when }: { of?: RefObject<HTMLElement | null>; when?: () => boolean }) {
  const here = useRef<HTMLElement>(null);
  const ask = useRef(when);
  ask.current = when;
  const el = useRef<HTMLElement | null>(null);
  useEffect(() => void (el.current = of ? of.current : (here.current?.parentElement ?? null)), []);
  useLayoutEffect(() => () => void (el.current && foldAway(el.current, () => ask.current?.() !== false)), []);
  return of ? null : <template ref={here as RefObject<HTMLTemplateElement | null>} />;
}

/**
  Whenever `key` changes, the box goes from the height it showed to the one it has now. `box` finds it (a card, a pop-up's own
  frame); the height it shows is followed all along, so a change in the middle carries on from there.
*/
export function useGrow(box: () => HTMLElement | null, key: string) {
  const seen = useRef<{ el: HTMLElement; h: number; stop: () => void } | null>(null);
  const run = useRef<Animation | null>(null);
  const was = useRef(key);
  useLayoutEffect(() => {
    const el = box();
    if (!el || seen.current?.el === el) return;
    seen.current?.stop();
    const now = { el, h: el.offsetHeight, stop: () => ro.disconnect() };
    const ro = new ResizeObserver(() => (now.h = el.offsetHeight));
    ro.observe(el);
    seen.current = now;
  });
  useLayoutEffect(() => {
    const s = seen.current;
    if (was.current === key) return;
    was.current = key;
    if (!s?.el.isConnected || prefersReducedMotion()) return;
    const from = s.h;
    run.current?.cancel();
    const to = s.el.offsetHeight;
    if (!from || Math.abs(from - to) < 2) return;
    s.el.dataset.growing = "";
    const a = s.el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: MOTION.fold, easing: SETTLE });
    run.current = a;
    a.onfinish = a.oncancel = () => run.current === a && ((run.current = null), delete s.el.dataset.growing);
  }, [key]);
  useEffect(() => () => void (seen.current?.stop(), (seen.current = null)), []);
}
/** The same for the pop-up `inside` is drawn in. */
export const useSheetGrow = (inside: RefObject<HTMLElement | null>, key: string) => useGrow(() => inside.current?.closest<HTMLElement>(".lc-sheet-frame") ?? null, key);
