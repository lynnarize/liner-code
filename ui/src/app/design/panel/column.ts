/*
  The panel's column comes and goes as Code's panel beside a session does: its width opens over the shell's time on the
  settling curve while what it holds, laid out at the width it opens to from the first frame, fades in where it stands; shut,
  it closes quicker and fades. It is taken out of the page the moment it is shut (what it shows is gone with the pick), so what
  closes is a still picture of it. Opened again while that closes, it goes on from the width the picture had got to.
*/
import { useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "@liner/lib/spring";
import { pictureOf } from "../../glide";
import { EXIT_SLACK, MOTION, SETTLE } from "../../motion.ts";

/** Shut at Quick, as Code's panel is (app.css, the panel's width at Quick); with Full the shell's own time. */
const shutMs = () => (document.documentElement.dataset.motion === "quick" ? 180 : MOTION.sideShut);

/** What the column holds keeps `width` while the column round it moves. */
function hold(col: HTMLElement, width: number) {
  col.style.overflow = "clip";
  for (const c of col.children) if (c instanceof HTMLElement) c.style.width = `${width}px`;
}
function letGo(col: HTMLElement) {
  delete col.dataset.to;
  col.style.overflow = "";
  for (const c of col.children) if (c instanceof HTMLElement) c.style.width = "";
}

function open(col: HTMLElement) {
  const old = col.parentElement?.querySelector<HTMLElement>(":scope > .ld-insp-col[data-picture]");
  const from = old?.getBoundingClientRect().width ?? 0;
  const seen = old ? Number(getComputedStyle(old).opacity) : 0;
  old?.remove();
  const to = col.getBoundingClientRect().width;
  if (prefersReducedMotion() || to - from < 1) return;
  col.dataset.to = String(to);
  hold(col, to);
  col.firstElementChild?.animate([{ opacity: seen }, { opacity: 1 }], { duration: 240, delay: from ? 0 : 60, easing: "ease-out", fill: "backwards" });
  const run = col.animate([{ width: `${from}px` }, { width: `${to}px` }], { duration: MOTION.sideOpen, easing: SETTLE });
  const timer = window.setTimeout(() => letGo(col), MOTION.sideOpen + EXIT_SLACK);
  run.onfinish = () => (window.clearTimeout(timer), letGo(col));
}

function shut(col: HTMLElement) {
  const main = col.parentElement;
  if (!main || prefersReducedMotion()) return;
  const width = Number(col.dataset.to) || col.getBoundingClientRect().width;
  const from = col.getBoundingClientRect().width;
  const seen = Number(getComputedStyle(col.firstElementChild ?? col).opacity);
  if (from < 1) return;
  const picture = pictureOf(col);
  // Its place goes back to the canvas as the picture closes; React takes the column itself out in this same commit.
  queueMicrotask(() => {
    if (col.isConnected || !main.isConnected) return;
    const el = picture.el;
    hold(el, width);
    el.style.width = `${from}px`;
    el.style.pointerEvents = "none";
    main.append(el);
    picture.at();
    const run = el.animate([{ width: `${from}px`, opacity: seen }, { width: "0px", opacity: 0 }], { duration: shutMs(), easing: SETTLE, fill: "forwards" });
    const gone = () => (window.clearTimeout(timer), el.remove());
    const timer = window.setTimeout(gone, shutMs() + EXIT_SLACK);
    run.onfinish = gone;
  });
}

/** For the column's own element: it opens as it is put in the page and shuts as it is taken out. */
export function useColumn() {
  const col = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = col.current;
    if (!el) return;
    open(el);
    return () => shut(el);
  }, []);
  return col;
}
