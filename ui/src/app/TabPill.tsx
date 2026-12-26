/*
  The pill behind a row of tabs (the Inbox's, the Library's two halves): one part under the words that travels to the tab you pick,
  in place of a fill that goes out in one tab and on in another. It is laid out where it ends up and moved there from where it is seen,
  so a second pick halfway turns it round from there. Drawn for the first time, or when a count or the window changes a tab's width, it
  is simply in its place. A row that is put in the page again as its tab is picked (the Library's halves are two pages) takes the
  pill over from the row it replaced, by `name`; one you come back to later does not.
*/
import { useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "@liner/lib/spring";
import { SETTLE } from "./motion";

type At = { x: number; y: number; w: number };
/** Where a row's pill was as the row went, and when. */
const left = new Map<string, At & { t: number }>();
/** How soon the row that takes its place must be there to carry on from it. */
const SAME_VISIT = 250;

/** Put it first in the row, whose class is lc-tabpills with its tabs; `value` is the tab picked. */
export function TabPill({ name, value }: { name: string; value: string }) {
  const pill = useRef<HTMLElement>(null);
  const run = useRef<Animation | undefined>(undefined);
  const drawn = useRef(false);
  /** Where it is seen now, its way there included. */
  const seen = (): At => {
    const cs = getComputedStyle(pill.current!);
    const [dx = 0, dy = 0] = cs.translate === "none" ? [] : cs.translate.split(" ").map(parseFloat);
    return { x: pill.current!.offsetLeft + dx, y: pill.current!.offsetTop + dy, w: parseFloat(cs.width) };
  };
  const place = (from?: At) => {
    const el = pill.current;
    const tab = el?.parentElement?.querySelector<HTMLElement>('[aria-selected="true"], [aria-pressed="true"]');
    if (!el) return;
    el.hidden = !tab;
    if (!tab) return;
    const to = { x: tab.offsetLeft, y: tab.offsetTop, w: tab.offsetWidth };
    el.style.cssText = `left:${to.x}px;top:${to.y}px;width:${to.w}px;height:${tab.offsetHeight}px`;
    if (!from) return;
    run.current?.cancel();
    if (prefersReducedMotion() || (from.x === to.x && from.y === to.y)) return;
    run.current = el.animate([{ translate: `${from.x - to.x}px ${from.y - to.y}px`, width: `${from.w}px` }, { translate: "0 0", width: `${to.w}px` }], { duration: 200, easing: SETTLE });
  };
  useLayoutEffect(() => {
    const was = left.get(name);
    left.delete(name);
    place(drawn.current ? seen() : was && performance.now() - was.t < SAME_VISIT ? was : undefined);
    drawn.current = true;
  }, [value]);
  // A tab that comes or goes before the picked one moves it without resizing it, which no observer tells: put in its place on each draw, a glide it is on running on.
  useLayoutEffect(() => place());
  useLayoutEffect(() => {
    const row = pill.current!.parentElement!;
    // A tab that grows by a count, or the row by the window: put in its new place, a glide it is on running on.
    const ro = new ResizeObserver(() => place());
    ro.observe(row);
    for (const t of row.children) if (t !== pill.current) ro.observe(t);
    return () => {
      ro.disconnect();
      left.set(name, { ...seen(), t: performance.now() });
    };
  }, []);
  return <i ref={pill} className="lc-tabpill" aria-hidden />;
}
