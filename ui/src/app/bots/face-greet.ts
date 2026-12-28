/*
  A bot's face notices the mouse: while the pointer is on it, or on the row, the pin or the button it is on, its eyes are on the
  pointer, and go back as it leaves. The face itself keeps still: the owner found that all one saw of the hop it once gave was the
  jump (2026-12-27). A sleeping face has no open eyes, so it does nothing. One listener for the page and nothing running once the
  eyes are there. Not with "Faces move" off (Settings, Appearance) or with
  reduced motion, nor for a sign too small to read as a face, nor by touch. The face you are making does hop, once, when you pick
  another shape or colour for it (NewBot.tsx): the answer is where you look.
*/
import { faceIn } from "./face-live";
import { facesMove } from "./face-look";
import { glance, GREETS_FROM } from "./glance";

/** What a face belongs to: pointing anywhere on it is pointing at the bot. A face that stands alone is its own (bots.css lets the pointer land on those three). */
const HOST = "[data-bot], button, a, [role='button'], .lc-pf-who, .lc-nb-shape, .lc-nb-big, .lc-ms-in > .lc-face, .lc-bc-fresh > .lc-face, .lc-bsp-who > .lc-face";

/** One hop of a face, bloub's own; a quick second one takes over from the first. Nothing with faces that don't move. */
export function hop(face: HTMLElement | null | undefined) {
  if (face && facesMove()) faceIn(face)?.hop();
}

let on: { host: Element; face: HTMLElement } | null = null;
const look = (e: PointerEvent) => {
  if (!on) return;
  const r = on.face.getBoundingClientRect();
  faceIn(on.face)?.look(glance(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)));
};
const leave = () => {
  if (!on) return;
  faceIn(on.face)?.look(undefined);
  document.removeEventListener("pointermove", look);
  on = null;
};
const over = (e: PointerEvent) => {
  const host = e.pointerType === "mouse" && e.target instanceof Element ? e.target.closest(HOST) : null;
  // Still on the same bot, or on something inside it with no face of its own.
  if (on && host && (host === on.host || on.host.contains(host)) && on.face.isConnected) return;
  leave();
  if (!host || !facesMove()) return;
  const face = host.matches(".lc-face") ? (host as HTMLElement) : host.querySelector<HTMLElement>(".lc-face");
  if (!face || face.offsetWidth < GREETS_FROM) return;
  on = { host, face };
  look(e);
  document.addEventListener("pointermove", look, { passive: true });
};
if (typeof document !== "undefined") {
  document.addEventListener("pointerover", over, { passive: true });
  document.documentElement.addEventListener("pointerleave", leave);
}
