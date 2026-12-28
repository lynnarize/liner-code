/*
  A bot at work in its chat, as someone writing to you: its own face and "Thinking", a light passing through the word, on the row
  after the last thing said, where its reply will stand (the owner, 2026-12-23, in place of "Working" and its clock).
*/
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Bot } from "@contracts";
import { BotFace } from "./Face";
import { foldAway } from "./leaving";

/**
  Its row goes as something else happens, and is told before it is out of the page. The bot's words come where it stood: their
  bubble has no fade of its own then (data-took, bots.css), so the place is never empty between the two; only the words fade.
  The turn ends with nothing more said: the row folds away (leaving.tsx), so the chat above doesn't drop by it.
*/
function leave(row: HTMLElement) {
  const blk = row.closest<HTMLElement>(".lc-blk");
  const turn = blk?.closest<HTMLElement>(".lc-turn");
  if (!blk || !turn) return;
  foldAway(blk, () => !turn.hasAttribute("data-running"));
  queueMicrotask(() => {
    const next = turn.lastElementChild;
    if (!blk.isConnected && turn.hasAttribute("data-running") && next?.matches(".lc-blk[data-fresh]:has(> .lc-bc-say)")) next.setAttribute("data-took", "");
  });
}

/** How long after its own words it waits: most turns end within that of their last words, and a face that came and went there would only blink. */
const AFTER_MS = 900;

export function Thinking({ bot, after, quiet }: { bot: Pick<Bot, "id" | "name" | "face"> | undefined; after: boolean; quiet?: string }) {
  const [shown, setShown] = useState(!after);
  useEffect(() => {
    if (shown) return;
    const t = window.setTimeout(() => setShown(true), AFTER_MS);
    return () => window.clearTimeout(t);
  }, [shown]);
  const row = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLDivElement | null>(null);
  useEffect(() => void (el.current = row.current), [shown, bot]);
  useLayoutEffect(() => () => void (el.current && leave(el.current)), []);
  if (!shown || !bot) return null;
  return (
    <div ref={row} className="lc-bc-think" role="status" title={quiet}>
      <BotFace face={bot.face} who={bot.id} state="thinking" size={24} />
      <span className="l-sr-only">{bot.name} is </span>
      <span className="l-shimmer">{quiet ? "Still thinking" : "Thinking"}</span>
    </div>
  );
}
