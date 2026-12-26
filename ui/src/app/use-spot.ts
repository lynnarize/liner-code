/*
  Going to a place in a chat: the helpers a session's own jumps use (its prompts, where you were), and useSpot, which takes a chat to
  the message the search found (message-spot.ts), in a session, a bot's chat and a scan alike.
*/
import { useEffect, useState, type RefObject } from "react";
import { getState } from "./engine";
import { onSpot, spotIn, spotWaits, takeSpot } from "./message-spot.ts";

/** useStickToBottom lets go when you scroll up; a scroll of nothing upward tells it so when the session moves you itself. */
export const letGo = (el: HTMLElement) => el.dispatchEvent(new WheelEvent("wheel", { deltaY: -1 }));
/** Room above a prompt the session scrolls to. */
export const PROMPT_PAD = 16;
const blockOf = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-item="${CSS.escape(id)}"]`);
/** Where a block of the timeline starts, in the scroller's own coordinates. */
export function topOf(el: HTMLElement, id: string) {
  const b = blockOf(el, id);
  return b ? b.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop : null;
}

/** How long the message stays marked, then how long the mark takes to fade (surfaces.css; at once with less motion). */
const MARK_MS = 1600;
const FADE_MS = 500;
/** Frames the place must hold still for before it is reached, and the most it is followed for. */
const STILL = 5;
const FRAMES = 90;

/**
  Takes the chat to the message asked for, once its timeline is in (`loaded`), and marks it for a moment. `open`: what must open
  first for the message to be drawn, given which it is. It is there at once, never on a long ride past the messages between: turns far from the view
  have only a guessed height until they are near it (surfaces.css, content-visibility), so the place is set again each frame
  until it holds. Your own scroll, key or press ends that.
*/
export function useSpot(threadId: string, scroller: RefObject<HTMLElement | null>, loaded: boolean, open?: (itemId: string) => void) {
  const [asked, setAsked] = useState(() => spotWaits(threadId));
  useEffect(() => {
    const look = () => setAsked((was) => spotWaits(threadId) ?? was);
    look();
    return onSpot(look);
  }, [threadId]);
  useEffect(() => {
    const el = scroller.current;
    if (!asked || asked.threadId !== threadId || !loaded || !el) return;
    takeSpot(asked);
    const items = getState().items[threadId] ?? [];
    // Rewound or deleted since it was found: the chat opens as it does.
    if (!items.some((x) => x.id === asked.itemId)) return;
    open?.(asked.itemId);
    let frame = 0;
    let timer = 0;
    let marked: HTMLElement | null = null;
    let still = 0;
    let n = 0;
    const unmark = () => {
      delete marked?.dataset.spot;
      marked = null;
    };
    const go = () => {
      const at = spotIn(items, asked.itemId, (id) => blockOf(el, id) !== null);
      const top = at && topOf(el, at.id);
      if (at && top !== null) {
        if (!n || !marked) letGo(el);
        const to = Math.min(Math.max(0, top - PROMPT_PAD), Math.max(0, el.scrollHeight - el.clientHeight));
        still = Math.abs(el.scrollTop - to) > 1 ? 0 : still + 1;
        if (!still) el.scrollTop = to;
        const block = at.exact ? blockOf(el, at.id) : null;
        if (block && block !== marked) {
          unmark();
          marked = block;
          block.dataset.spot = "on";
          // Counted from when it is there to see: a long chat can take a moment to draw it.
          clearTimeout(timer);
          timer = window.setTimeout(() => {
            if (marked) marked.dataset.spot = "off";
            timer = window.setTimeout(unmark, FADE_MS);
          }, MARK_MS);
        }
      }
      if (++n < FRAMES && still < STILL) frame = requestAnimationFrame(go);
    };
    go();
    const stop = (e: Event) => e.isTrusted && cancelAnimationFrame(frame);
    const ends = ["wheel", "touchmove", "keydown", "pointerdown"] as const;
    for (const k of ends) el.addEventListener(k, stop, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      unmark();
      for (const k of ends) el.removeEventListener(k, stop);
    };
  }, [asked, threadId, loaded]);
}
