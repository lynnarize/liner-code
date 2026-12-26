/*
  The part of a bot's chat that is on the page (drawn-turns.ts), kept as it is while the chat goes on: worked out as the chat opens and
  taken further back only when you ask for more or go to a message before it, so nothing leaves the page while a reply comes in. It
  opens as far back as the first card that waits for you.
*/
import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Item } from "@contracts";
import { useSteady } from "../ui";
import { letGo } from "../use-spot";
import { cutHolds, DRAWN, drawnFrom, drawnOf, earlierThan } from "./drawn-turns.ts";

export function useDrawn({ chatId, items, loaded, scroller, groups, waits }: { chatId: string; items: Item[]; loaded: boolean; scroller: RefObject<HTMLElement | null>; /** What stands on one card or line, which no cut may split. */ groups: () => (readonly Item[])[]; /** The first turn with a card that waits for you. */ waits: () => number | undefined }) {
  const [cut, setCut] = useState<{ chat: string; from?: number } | null>(null);
  let now = cut?.chat === chatId && cutHolds(items, cut.from) ? cut : null;
  if (!now && loaded) setCut((now = { chat: chatId, from: drawnFrom(items, DRAWN, { upTo: waits(), groups: groups() }) }));
  const from = now?.from;
  const drawn = useMemo(() => drawnOf(items, from), [items, from]);
  // What comes in over what you are reading must not push it down: the first thing there was stays where it stood on screen. A block and
  // not a turn, which has no box of its own in this chat (bots.css).
  const stood = useRef<{ el: Element; top: number } | null>(null);
  const back = (to: number | undefined) => {
    if (from === undefined || (to !== undefined && to >= from)) return;
    const el = scroller.current;
    const first = el?.querySelector(".lc-tl [data-item]");
    // At its end the chat follows its end (useStickToBottom), and would go there as it grew.
    if (el && first) (letGo(el), (stood.current = { el: first, top: first.getBoundingClientRect().top }));
    setCut({ chat: chatId, from: to });
  };
  useLayoutEffect(() => {
    const was = stood.current;
    stood.current = null;
    if (was?.el.isConnected && scroller.current) scroller.current.scrollTop += was.el.getBoundingClientRect().top - was.top;
  }, [from]);
  return {
    drawn,
    /** Whether there is more before it. */
    more: drawn !== items,
    earlier: useSteady(() => from !== undefined && back(earlierThan(items, from, groups()))),
    /** Draws down from this turn at least. */
    reach: useSteady((turn: number) => from !== undefined && turn < from && back(drawnFrom(items, DRAWN, { upTo: turn, groups: groups() }))),
  };
}
