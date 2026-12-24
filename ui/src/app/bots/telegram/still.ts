/*
  Keeps a customer's card still while you are at it: with the pointer or the keyboard on one, or the caret in its field, what is new in
  the chat doesn't scroll it, and the app's own Newest button says there is more. The words you are typing keep their place on screen
  whatever comes or goes over them. And a press on a card that moved under the pointer all the same is let go by (card-place.ts).
  Only while a customer waits: a chat with no such card has none of this.
*/
import { useEffect, type RefObject } from "react";
import { prefersReducedMotion } from "@liner/lib/spring";
import { notYet } from "../../fresh-press";
import { MOTION, SETTLE } from "../../motion";
import { letGo } from "../../use-spot";
import { places, type Point } from "./card-place.ts";

/** A waiting card, not the picture of one that is fading away. */
const CARD = ".lc-cu[data-asking]:not(.lc-gone *)";
/** At its end for useStickToBottom, which follows again from there. */
const END = 30;
/** Past this the chat shows Newest. */
const FAR = 80;
/** A chat that scrolled by itself this short a time ago is still on its way. */
const RIDES = 100;
/** How long a card may still be opening its field after you came to it (leaving.tsx useGrow). */
const OPENS = 400;
/** Between a card and the message box. */
const ROOM = 12;
/** How long after a wheel or a key the chat is taken to be moved by you. */
const BY_HAND = 300;

export function useStill(scroller: RefObject<HTMLElement | null>, content: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const el = scroller.current;
    const inner = content.current;
    if (!on || !el || !inner) return;
    const where = places<Element>();
    let pointer: Point | null = null;
    let hand = -Infinity;
    // When the chat last scrolled by itself.
    let rides = -Infinity;
    let held = false;
    // What keeps its place: the field or button the keyboard is on, else the button (or the card) under the pointer.
    let kept: { el: Element; top: number; scrolled: number } | null = null;
    let looked = 0;
    // How tall the field you type in is, and its card, and when you came to it: Edit opens it over a moment.
    let tall = { field: 0, card: 0, since: 0 };
    const tallNow = (since = tall.since) => ({ field: kept?.el instanceof HTMLTextAreaElement ? kept.el.offsetHeight : 0, card: kept?.el.closest<HTMLElement>(CARD)?.offsetHeight ?? 0, since });
    const top = (x: Element) => x.getBoundingClientRect().top;
    const keep = (x: Element) => (kept = { el: x, top: top(x), scrolled: el.scrollTop });
    /*
      Room lent to the chat over and under its words, where scrolling alone can't keep the place: a card over yours went while the chat
      stood at its top, or one under it while it stood at its end. It goes, on the app's fold, once you leave the card.
    */
    const room = { over: 0, under: 0 };
    const lend = () => {
      inner.style.borderTop = room.over ? `${room.over}px solid transparent` : "";
      inner.style.borderBottom = room.under ? `${room.under}px solid transparent` : "";
    };
    const giveBack = () => {
      if (!room.over && !room.under) return;
      const was = [{ borderTopWidth: `${room.over}px`, borderBottomWidth: `${room.under}px`, borderStyle: "solid", borderColor: "transparent" }, { borderTopWidth: "0px", borderBottomWidth: "0px", borderStyle: "solid", borderColor: "transparent" }];
      room.over = room.under = 0;
      lend();
      if (!prefersReducedMotion()) inner.animate(was, { duration: MOTION.fold, easing: SETTLE });
    };
    /** Puts what you are at back where it stood on screen: `by` is how far down it went. */
    const putBack = (by: number) => {
      const less = Math.min(room.over, Math.max(0, by));
      if (less) ((room.over -= less), lend());
      const to = el.scrollTop + by - less;
      el.scrollTop = to;
      const short = to - el.scrollTop;
      if (Math.abs(short) < 1) return;
      if (short < 0) room.over -= short;
      else room.under += short;
      lend();
      if (short > 0) el.scrollTop = to;
    };
    const boxTop = () => el.closest(".lc-thread")?.querySelector(".lc-thread-foot")?.getBoundingClientRect().top ?? Infinity;
    const byHand = () => performance.now() - hand < BY_HAND;
    const left = () => el.scrollHeight - el.clientHeight - el.scrollTop;
    const look = () => {
      const t = performance.now();
      for (const card of el.querySelectorAll(CARD)) {
        const r = card.getBoundingClientRect();
        where.look(card, { top: r.top, left: r.left, bottom: r.bottom, right: r.right, foot: card.querySelector(".lc-cu-acts")?.getBoundingClientRect().top ?? r.bottom }, pointer, t);
      }
    };
    /** What you are at now: by what is really under the pointer, as the message box and the profile can lie over a card. */
    const at = (): { by: "keys" | "pointer"; el: Element } | null => {
      const focus = document.activeElement;
      if (focus && el.contains(focus) && focus.closest(CARD)) return { by: "keys", el: focus };
      const over = pointer && document.elementFromPoint(pointer.x, pointer.y);
      const card = over && el.contains(over) ? over.closest(CARD) : null;
      return card ? { by: "pointer", el: over!.closest("button") ?? card } : null;
    };
    const hold = () => {
      const now = at();
      if (!now) {
        kept = null;
        giveBack();
        // Left alone at its end, the chat follows again; away from it, it stays until Newest or your own scroll.
        if (held && left() < END) el.dispatchEvent(new Event("scroll"));
        held = false;
        return;
      }
      held = true;
      if (kept?.el !== now.el) keep(now.el), (tall = tallNow(performance.now()));
      const more = left();
      // Its end was on its way in as the pointer came to it: the last bit is there at once rather than cut off half way. A chat that
      // only stands a little short of its end stays as it is: the pointer has just come to a button there.
      if (now.by === "pointer" && more >= 1 && more < END && performance.now() - rides < RIDES) el.scrollTop += more;
      if (now.by === "keys" || more < END) letGo(el);
    };
    const onScroll = (e: Event) => {
      if (!e.isTrusted) return;
      if (!byHand()) rides = performance.now();
      look();
      if (kept) {
        const by = el.scrollTop - kept.scrolled;
        // A scroll alone takes it along, and that is its place now. With something over it changing in the same frame only your own
        // scroll does: the rest is put back once the page is laid out (below).
        if (Math.abs(top(kept.el) + by - kept.top) < 1 || byHand()) ((kept.top -= by), (kept.scrolled = el.scrollTop));
      }
      hold();
    };
    // Something in the chat took another height: what you are at goes back to where it was, before this is drawn.
    const ro = new ResizeObserver(() => {
      if (kept?.el.isConnected) {
        const by = top(kept.el) - kept.top;
        // By parts of a pixel too: a card that folds away takes its height in many small steps.
        if (Math.abs(by) >= 0.3 && !byHand()) putBack(by);
        kept.scrolled = el.scrollTop;
        // Your own words made the field taller: its card's buttons come up from under the message box, as they always did.
        const was = tall;
        tall = tallNow();
        const yours = tall.field > was.field || (tall.field > 0 && performance.now() - tall.since < OPENS);
        const under = yours && !byHand() ? kept.el.closest(CARD)!.getBoundingClientRect().bottom + ROOM - boxTop() : 0;
        const up = Math.min(under, tall.card - was.card);
        if (up > 0) ((el.scrollTop += up), keep(kept.el));
        else if (byHand()) keep(kept.el);
      }
      look();
      hold();
      // It grew and wasn't followed: useStickToBottom hears of that only by a scroll.
      if (held && left() > FAR) el.dispatchEvent(new Event("scroll"));
    });
    ro.observe(inner);
    // Where the cards are is read before the pointer's new place is taken: one that moved while it was elsewhere didn't move under it.
    const onMove = (e: PointerEvent) => {
      if (!looked) {
        look();
        looked = requestAnimationFrame(() => ((looked = 0), hold()));
      }
      pointer = e.pointerType === "touch" ? null : { x: e.clientX, y: e.clientY };
    };
    const onLeave = () => ((pointer = null), hold());
    const onHand = (e: Event) => e.isTrusted && (hand = performance.now());
    const onKey = (e: KeyboardEvent) => ["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "].includes(e.key) && !(e.target as Element).closest("textarea, input") && onHand(e);
    let downEarly = false;
    const early = (e: MouseEvent) => {
      const card = (e.target as Element).closest?.(CARD);
      if (!card) return null;
      look();
      pointer = { x: e.clientX, y: e.clientY };
      return where.early(card, performance.now()) ? card : null;
    };
    const onDown = (e: PointerEvent) => {
      // The scroller's own bar, which stands past what it holds.
      if (e.target === el && e.clientX >= el.getBoundingClientRect().left + el.clientLeft + el.clientWidth) onHand(e);
      downEarly = e.button === 0 && early(e) !== null;
      // A switch turns by the pointer itself, before any click.
      if (downEarly && (e.target as Element).closest('[role="switch"]')) e.stopPropagation();
    };
    const onClick = (e: MouseEvent) => {
      const button = (e.target as Element).closest?.("button");
      // By the keyboard it is the button you are on, wherever that is.
      if (!button || e.detail === 0 || !button.closest(CARD)) return;
      if (!early(e) && !downEarly) return;
      e.preventDefault();
      e.stopPropagation();
      notYet(button);
    };
    const onFocus = () => (look(), hold());
    const onBlur = () => requestAnimationFrame(hold);
    look();
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("wheel", onHand, { passive: true });
    el.addEventListener("touchmove", onHand, { passive: true });
    el.addEventListener("keydown", onKey);
    el.addEventListener("pointerdown", onDown, true);
    el.addEventListener("click", onClick, true);
    el.addEventListener("focusin", onFocus);
    el.addEventListener("focusout", onBlur);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      ro.disconnect();
      giveBack();
      cancelAnimationFrame(looked);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("wheel", onHand);
      el.removeEventListener("touchmove", onHand);
      el.removeEventListener("keydown", onKey);
      el.removeEventListener("pointerdown", onDown, true);
      el.removeEventListener("click", onClick, true);
      el.removeEventListener("focusin", onFocus);
      el.removeEventListener("focusout", onBlur);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      // The last one who waited is answered: the chat follows its end again if it is there.
      if (held && left() < END) el.dispatchEvent(new Event("scroll"));
    };
  }, [on]);
}
