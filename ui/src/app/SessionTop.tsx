/*
  The right end of a session's top row (the redesign, 2026-12-22): who runs it when a bot does, then ···, then the panel's button
  while the panel is shut. One weight, one line: what was a row of toggles and chips (the details card, the terminal, the
  Reviewer) is a row each in the ··· menu, with its state at the row's end; their keys work as before.
*/
import type { ReactNode } from "react";
import type { Thread } from "@contracts";
import { AllowedHere } from "./Allowed";
import { useEngine } from "./engine";
import { I } from "./icons";
import { Pop, Row, Sep } from "./ui";
import { BotFace } from "./bots/Face";
import { botById } from "./bots/words";
import { runsWords } from "./run-by";

/** "Pilot runs this": the bot whose work this session is, and the way to its chat. A bot you deleted is its name with nothing to press. */
export function RunBy({ thread }: { thread: Thread }) {
  const bot = useEngine((s) => botById(s.bots, thread.work?.botId));
  if (!bot || thread.work?.helper) return null;
  const inside = (
    <>
      <BotFace face={bot.face} size={16} />
      <span>{runsWords(bot)}</span>
    </>
  );
  if (bot.retired)
    return (
      <span className="lc-runby" data-still title={`${bot.name} was deleted. Its work stays here.`}>
        {inside}
      </span>
    );
  return (
    <button type="button" className="lc-runby l-focus" title={`Talk to ${bot.name}`} onClick={() => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id: bot.threadId } }))}>
      {inside}
    </button>
  );
}

/**
  The ··· menu: the session details card and the terminal, each ticked while it is up, then the Reviewer (`reviewer`, Session.tsx),
  whose word stands at its row's end, and what the session no longer asks about, while there is something (Allowed.tsx). What acts on the session itself (rename, pin, move) is the title's own menu.
*/
export function SessionMore({ thread, details, below, onBelow, reviewer }: { thread: Thread; details: { on: boolean; onToggle: () => void }; below: boolean; onBelow: () => void; reviewer: (close: () => void) => ReactNode }) {
  return (
    <Pop label="More for this session" menu align="end" triggerClass="lc-sw-b lc-top-more" tip="More" trigger={<I.more size={16} />}>
      {(close) => (
        <>
          <Row title="Session details" icon={<I.list size={14} />} on={details.on} onPick={() => (close(), details.onToggle())} />
          <Row title="Terminal" icon={<I.terminal size={14} />} on={below} onPick={() => (close(), onBelow())} />
          <Sep />
          {reviewer(close)}
          <AllowedHere thread={thread} close={close} />
        </>
      )}
    </Pop>
  );
}
