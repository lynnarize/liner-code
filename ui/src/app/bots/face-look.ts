/*
  What every face on the page shares: how it is drawn (Settings, Appearance: Matrix or Sticker), whether faces move, and whether
  the page is dark. Read once for the page, not once a face, and again when the look changes here or in another window. And the
  blink, one timer a face with nothing running between blinks: a blink as an endless animation would keep the window drawing
  every frame all day, for a list of faces that stands still nine tenths of the time.
*/
import { useSyncExternalStore } from "react";
import { darkNow, LOOK_KEY, readLook } from "../look";
import type { FaceStyle } from "./faces";
import { BLINK_MS, blinkIn } from "./blink";

export type FaceLook = { style: FaceStyle; moves: boolean; dark: boolean };
const calm = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;
const read = (): FaceLook => {
  const l = readLook();
  return { style: l.faces, moves: l.facesMove && !calm?.matches, dark: darkNow() };
};
let now: FaceLook | undefined;
const fns = new Set<() => void>();
const again = () => {
  const next = read();
  if (now && next.style === now.style && next.moves === now.moves && next.dark === now.dark) return;
  now = next;
  for (const f of fns) f();
};
if (typeof window !== "undefined") {
  window.addEventListener("lc:look", again);
  // A second window on the same storage changed it.
  window.addEventListener("storage", (e) => (e.key === LOOK_KEY || e.key === null) && again());
  calm?.addEventListener("change", again);
}
const subscribe = (f: () => void) => {
  fns.add(f);
  return () => void fns.delete(f);
};
/** Whether faces move now, for what isn't a part of the page's own drawing (face-greet.ts). */
export const facesMove = () => (now ??= read()).moves;
export const useFaceLook = () => useSyncExternalStore(subscribe, () => (now ??= read()));

/** Blinks an element (a face's eyes) at its bot's own moments until the returned stop is called. Nothing while the window is hidden. */
export function blink(el: Element, who: string): () => void {
  let timer = 0;
  const next = () => {
    timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") el.animate([{ transform: "scaleY(1)", easing: "ease-in-out" }, { transform: "scaleY(.12)", offset: 0.375, easing: "ease-in-out" }, { transform: "scaleY(1)" }], BLINK_MS);
      next();
    }, blinkIn(who, performance.now()));
  };
  next();
  return () => clearTimeout(timer);
}
