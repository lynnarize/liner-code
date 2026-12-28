/*
  A bot's face on the phone: the app's own, drawn and moved by its very code (ui/src/app/bots/face-live.ts), so it is the one the Mac shows.
  In Matrix, as that is how a face looks unless the person chose another look on their Mac, which the phone isn't told. All faces share one
  surface, a face that rests draws nothing, and with reduced motion each is a still picture. Decorative: the name is beside it, and how the
  bot stands is said in words there.
*/
import "./face-box.ts";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { BotFace } from "../../../contracts/src/bots.ts";
import { openFace, type FaceNow } from "../app/bots/face-live.ts";
import type { FaceState } from "../app/bots/faces.ts";

const asked = (q: string) => {
  const m = matchMedia(q);
  return { now: () => m.matches, hear: (f: () => void) => (m.addEventListener("change", f), () => m.removeEventListener("change", f)) };
};
const dark = asked("(prefers-color-scheme: dark)");
const calm = asked("(prefers-reduced-motion: reduce)");

/** A browser that can't draw a face leaves its place empty: the name is beside it, and a chat must not fall with a picture. */
const tried = <T,>(draw: () => T): T | undefined => {
  try {
    return draw();
  } catch (e) {
    console.warn("A bot's face can't be drawn here:", e);
  }
};

export function PhoneFace({ face, state, size, who }: { face: BotFace; state: FaceState; size: number; /** The bot's id: its own moment to blink. */ who: string }) {
  const isDark = useSyncExternalStore(dark.hear, dark.now);
  const still = useSyncExternalStore(calm.hear, calm.now);
  const box = useRef<HTMLSpanElement>(null);
  const drawn = useRef<ReturnType<typeof openFace>>(undefined);
  const now: FaceNow = { shape: face.shape, tint: face.tint, state, style: "matrix", dark: isDark, moves: !still, who };
  useLayoutEffect(() => {
    if (drawn.current) tried(() => drawn.current!.wear(now));
    else drawn.current = tried(() => openFace(box.current!, now));
  }, [now.shape, now.tint, now.state, now.dark, now.moves, now.who]);
  useLayoutEffect(
    () => () => {
      drawn.current?.end();
      drawn.current = undefined;
    },
    [],
  );
  return (
    <span className="ph-face" aria-hidden="true" style={{ width: size, height: size }}>
      <span ref={box} className="ph-face-pic" />
    </span>
  );
}
