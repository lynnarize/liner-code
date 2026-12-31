/*
  Rounded bars that follow your voice: each new loudness comes in at one end and moves along. Written straight to the bars, some
  twelve times a second, so nothing around them is drawn again. They stay as they are under Reduce motion.
*/
import { useEffect, useRef } from "react";

/** Who hears the loudness of what is said: listen.ts gives it, the bars on screen take it. */
export type Levels = { put: (loud: number) => void; hear: (fn: (loud: number) => void) => () => void };
export function levels(): Levels {
  const fns = new Set<(loud: number) => void>();
  return { put: (loud) => fns.forEach((fn) => fn(loud)), hear: (fn) => (fns.add(fn), () => void fns.delete(fn)) };
}

/** Nine, the newest at the right. Still bars when nobody speaks, never dots. */
const LOW = 6;
const TALL = 18;
const px = (v: number) => `${Math.round(LOW + (TALL - LOW) * v)}px`;

export function Bars({ from }: { from: Levels }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const past = new Array<number>(9).fill(0);
    let two = 0;
    let most = 0;
    return from.hear((loud) => {
      // Two pieces of 40 ms a step, by the louder.
      most = Math.max(most, loud);
      if (++two < 2) return;
      past.push(most);
      past.shift();
      two = most = 0;
      [...(box.current?.children ?? [])].forEach((b, i) => ((b as HTMLElement).style.height = px(past[i])));
    });
  }, [from]);
  return (
    <span ref={box} className="lc-vo-bars" aria-hidden>
      {Array.from({ length: 9 }, (_, i) => (
        <i key={i} style={{ height: px(0) }} />
      ))}
    </span>
  );
}
