/*
  A bot at work in its chat, as someone writing to you: its own face and "Thinking", a light passing through the word, on the row
  after the last thing said, where its reply will stand (the owner, 2026-12-23, in place of "Working" and its clock).
*/
import { useEffect, useState } from "react";
import type { Bot } from "@contracts";
import { BotFace } from "./Face";

/** How long after its own words it waits: most turns end within that of their last words, and a face that came and went there would only blink. */
const AFTER_MS = 900;

export function Thinking({ bot, after, quiet }: { bot: Pick<Bot, "id" | "name" | "face"> | undefined; after: boolean; quiet?: string }) {
  const [shown, setShown] = useState(!after);
  useEffect(() => {
    if (shown) return;
    const t = window.setTimeout(() => setShown(true), AFTER_MS);
    return () => window.clearTimeout(t);
  }, [shown]);
  if (!shown || !bot) return null;
  return (
    <div className="lc-bc-think" role="status" title={quiet}>
      <BotFace face={bot.face} who={bot.id} state="working" size={24} />
      <span className="l-sr-only">{bot.name} is </span>
      <span className="l-shimmer">{quiet ? "Still thinking" : "Thinking"}</span>
    </div>
  );
}
