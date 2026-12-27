/*
  A bot's face notices the mouse: while the pointer is on it, or on the row, the pin or the button it is on, its eyes are on the
  pointer, and glide back as it leaves (bots.css has the glide). The face itself keeps still: the owner found that all one saw of the
  hop it once gave was the jump (2026-12-27). A sleeping face has no open eyes, so it does nothing. One listener for the page and
  nothing running between two moves of the pointer: no face knows of it. Not with "Faces move" off (Settings, Appearance) or with
  reduced motion, nor for a sign too small to read as a face, nor by touch. The face you are making does hop, once, when you pick
  another shape or colour for it (NewBot.tsx): the answer is where you look.
*/
import { facesMove } from "./face-look";
import { glance, GREETS_FROM } from "./glance";

/** What a face belongs to: pointing anywhere on it is pointing at the bot. A face that stands alone is its own (bots.css lets the pointer land on those three). */
const HOST = "[data-bot], button, a, [role='button'], .lc-pf-who, .lc-nb-shape, .lc-nb-big, .lc-ms-in > .lc-face, .lc-bc-fresh > .lc-face, .lc-bsp-who > .lc-face";
const HOP: Keyframe[] = [{ transform: "none" }, { transform: "translateY(3%) scale(1.06, 0.94)", offset: 0.16 }, { transform: "translateY(-13%) scale(0.97, 1.05)", offset: 0.44 }, { transform: "translateY(0) scale(1.04, 0.96)", offset: 0.74 }, { transform: "none" }];

/** The hop each face is on, so a quick second one starts over and two never add up. */
const moving = new WeakMap<Element, Animation>();
/** One hop of a face. Nothing with faces that don't move. */
export function hop(face: HTMLElement | null | undefined) {
  if (!face || !facesMove()) return;
  moving.get(face)?.cancel();
  moving.set(face, face.animate(HOP, { duration: 520, easing: "ease-out" }));
}

/** The room round a face in each of its pictures (face-draw.ts PAD): a picture is this many times as wide as the face it draws. */
const PICTURE = 1.375;
let on: { host: Element; face: HTMLElement } | null = null;
/** Its open eyes, a picture of their own only while it is awake. Asked for each time, as its state can change under the pointer. */
const eyesOf = (face: HTMLElement) => face.querySelector<HTMLElement>('img[data-k="eyes"]');
const look = (e: PointerEvent) => {
  const eyes = on && eyesOf(on.face);
  if (!on || !eyes) return;
  const r = on.face.getBoundingClientRect();
  // By the size it is drawn at, which with Border around faces on is less than its room.
  const to = glance(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), eyes.offsetWidth / PICTURE);
  eyes.style.translate = `${to.x}px ${to.y}px`;
};
const leave = () => {
  if (!on) return;
  eyesOf(on.face)?.style.removeProperty("translate");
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
