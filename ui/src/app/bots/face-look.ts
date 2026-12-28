/*
  What every face on the page shares: how it is drawn (Settings, Appearance: Matrix, Sticker or Flat), whether faces move, and whether
  the page is dark. Read once for the page, not once a face, and again when the look changes here or in another window.
*/
import { useSyncExternalStore } from "react";
import { darkNow, LOOK_KEY, readLook } from "../look";
import type { FaceStyle } from "./faces";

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
