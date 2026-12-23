/*
  A bot's face notices the mouse (the owner's ask, 2026-12-23): as the pointer comes to it, or to the row, the pin or the button it is
  on, the face gives one small hop and its eyes turn to the pointer, following it until it leaves. A sleeping face only rocks. One
  listener for the page and nothing running between: no face knows of it. Not with "Faces move" off (Settings, Appearance) or with
  reduced motion, nor for a sign too small to read as a face, nor by touch. The face you are making hops once as well when you pick
  another shape or colour for it (NewBot.tsx): the answer is where you look.
*/
import { facesMove } from "./face-look";
import { glance, GREETS_FROM } from "./glance";

/** What a face belongs to: pointing anywhere on it is pointing at the bot. A face that stands alone is its own (bots.css lets the pointer land on those two). */
const HOST = "[data-bot], button, a, [role='button'], .lc-pf-who, .lc-nb-shape, .lc-nb-big, .lc-ms-in > .lc-face, .lc-bc-fresh > .lc-face";
const HOP: Keyframe[] = [{ transform: "none" }, { transform: "translateY(3%) scale(1.06, 0.94)", offset: 0.16 }, { transform: "translateY(-13%) scale(0.97, 1.05)", offset: 0.44 }, { transform: "translateY(0) scale(1.04, 0.96)", offset: 0.74 }, { transform: "none" }];
const ROCK: Keyframe[] = [{ transform: "none" }, { transform: "rotate(-5deg)", offset: 0.3 }, { transform: "rotate(3deg)", offset: 0.65 }, { transform: "none" }];

/** The hop each face is on, so a quick second one starts over and two never add up. */
const moving = new WeakMap<Element, Animation>();
/** One hop of a face, or a rock while it sleeps. Nothing with faces that don't move. */
export function hop(face: HTMLElement | null | undefined) {
  if (!face || !facesMove()) return;
  const asleep = face.dataset.s === "asleep";
  moving.get(face)?.cancel();
  moving.set(face, face.animate(asleep ? ROCK : HOP, { duration: asleep ? 620 : 520, easing: "ease-out" }));
}

let on: { host: Element; face: HTMLElement; eyes: HTMLElement | null } | null = null;
const look = (e: PointerEvent) => {
  if (!on?.eyes) return;
  const r = on.face.getBoundingClientRect();
  const to = glance(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), r.width);
  on.eyes.style.translate = `${to.x}px ${to.y}px`;
};
const leave = () => {
  if (!on) return;
  on.eyes?.style.removeProperty("translate");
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
  const asleep = face.dataset.s === "asleep";
  on = { host, face, eyes: asleep ? null : face.querySelector<HTMLElement>('img[data-k="eyes"]') };
  hop(face);
  document.addEventListener("pointermove", look, { passive: true });
};
if (typeof document !== "undefined") {
  document.addEventListener("pointerover", over, { passive: true });
  document.documentElement.addEventListener("pointerleave", leave);
}
