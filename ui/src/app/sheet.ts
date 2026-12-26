/*
  A dialog's way out (the motion study, 2026-11-27): the sheet and its scrim fade together over MOTION.sheetOut
  through a closing state (data-closing on the <dialog>, app.css), and only then is the dialog closed, which gives the focus
  back to what had it. Escape, a press on the scrim and the sheet's own buttons all leave through here. Opened again while it
  leaves, it stays open as it is. Closed while it still comes in, or opened while it leaves, it turns round from what it shows
  at that moment (--lc-sheet-at, which its animations start from), never from full or from nothing.
*/
import { useLayoutEffect, type RefObject } from "react";
import { partingOf } from "./glide";
import { EXIT_SLACK, MOTION } from "./motion";

/** The exit under way for each dialog, so opening it again can stop it. */
const leaving = new WeakMap<HTMLDialogElement, () => void>();

/** How much of the sheet shows now, for its next animation to start from. */
const keepAt = (d: HTMLDialogElement) => {
  const frame = d.querySelector(".lc-sheet-frame");
  if (frame) d.style.setProperty("--lc-sheet-at", getComputedStyle(frame).opacity);
};

/** Closes `d` with its exit, then calls `then` (the caller's own "it's shut", which may take the dialog away). */
export function closeSheet(d: HTMLDialogElement | null | undefined, then?: () => void) {
  if (!d || !d.open) return void then?.();
  // Already on its way out: the one exit is enough.
  if (leaving.has(d)) return;
  keepAt(d);
  d.dataset.closing = "";
  let over = false;
  const finish = (close: boolean) => {
    if (over) return;
    over = true;
    window.clearTimeout(timer);
    d.removeEventListener("animationend", onEnd);
    leaving.delete(d);
    if (close) d.style.removeProperty("--lc-sheet-at");
    else keepAt(d);
    delete d.dataset.closing;
    if (!close) return;
    d.close();
    then?.();
  };
  // The sheet's own fade ending; the timer in case it never does (a hidden window, nothing to animate).
  const onEnd = (e: AnimationEvent) => e.animationName === "lc-sheet-out" && finish(true);
  const timer = window.setTimeout(() => finish(true), MOTION.sheetOut + EXIT_SLACK);
  d.addEventListener("animationend", onEnd);
  leaving.set(d, () => finish(false));
}

/** Opens `d` as a modal sheet, or keeps it open if it was on its way out. */
export function openSheet(d: HTMLDialogElement | null | undefined) {
  if (!d) return;
  leaving.get(d)?.();
  if (!d.open) d.showModal();
}

/**
  For a dialog whose owner may stop drawing it while it is open (a delete that takes its row and its dialog together): it would go
  in one frame, its scrim with it. A still picture of both finishes the fade instead (glide.ts partingOf), over a page that is no
  longer inert, so what comes next can have the keyboard at once. A dialog that left by closeSheet is shut by then and leaves nothing.
*/
export function useSheetParting(ref: RefObject<HTMLDialogElement | null>) {
  useLayoutEffect(() => {
    const d = ref.current;
    if (!d) return;
    return () => {
      const frame = d.open ? d.querySelector<HTMLElement>(".lc-sheet-frame") : null;
      if (!frame) return;
      const r = d.getBoundingClientRect();
      partingOf(frame, MOTION.sheetOut, {
        // Over the page, or in the dialog it was opened from, which covers the page.
        into: d.parentElement?.closest<HTMLElement>("dialog[open]") ?? document.body,
        put: (picture) => {
          const scrim = document.createElement("div");
          scrim.className = "lc-parting";
          scrim.dataset.picture = "";
          scrim.inert = true;
          scrim.setAttribute("aria-hidden", "true");
          const box = document.createElement("div");
          box.className = d.className;
          box.style.cssText = `${d.style.cssText};position:absolute;margin:0;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
          box.append(picture);
          scrim.append(box);
          return scrim;
        },
      });
    };
  }, []);
}
