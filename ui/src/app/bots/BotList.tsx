/*
  The Bots list in Code's sidebar (sidebar B, 2026-12-17), over Sessions and in the same scroller: one row a bot, 44 high, its
  face on the sidebar's icon axis and its name on the one text column every row shares, the line under it from words.ts botLine
  (the question it asks, Paused, what its chat does, the work it is at, what came back, its job), and an amber Asks tag at the
  end while its chat asks you something. The open bot stands on the plate the open session has. No menu of its own: its page
  pauses and deletes it. Deleted bots are not listed. With no bot one quiet row makes the first one.
  Each row is a stop of the list's ↑ and ↓ (.lc-sb-stop, SideList.tsx listArrows), so the keyboard runs from the bots into the
  sessions and back; Enter opens it. No row here carries data-row: ⌘1 to ⌘9 count sessions alone.
  Styles: app.css, the block headed "Bots in the sidebar".
*/
import { memo } from "react";
import type { Bot, BotTask, Thread } from "@contracts";
import { useEngine } from "../engine";
import { I } from "../icons";
import { Tag } from "../ui";
import { listArrows } from "../SideList";
import { BotFace } from "./Face";
import { BOTS_SHOWN, botLine, botState, liveBots, shownBots } from "./words";

/** The bots the sidebar lists, and how many of them ask you something (the folded heading says so). */
export function useListedBots() {
  const bots = useEngine((s) => s.bots);
  const chats = useEngine((s) => s.chats);
  const tasks = useEngine((s) => s.botTasks);
  const threads = useEngine((s) => s.threads);
  const live = liveBots(bots);
  const chatOf = (b: Bot) => chats.find((t) => t.id === b.threadId || t.bot === b.id);
  const asks = live.filter((b) => botLine(b, chatOf(b), tasks).asks).length;
  return { live, chatOf, tasks, threads, asks };
}

export function BotList({ current, onBot, onNewBot, now, all, onAll }: { current?: string | null; onBot: (id: string) => void; onNewBot: () => void; now: number; /** Every bot, past the first six (kept, as the fold is). */ all: boolean; onAll: (all: boolean) => void }) {
  const { live, chatOf, tasks, threads } = useListedBots();
  const { shown, more } = shownBots(live, (b) => Boolean(botLine(b, chatOf(b), tasks).asks), current, all);
  if (!live.length)
    return (
      <button type="button" className="lc-sb-bot lc-sb-stop l-focus" data-first onClick={onNewBot} onKeyDown={listArrows}>
        <span className="lc-sb-bot-f" aria-hidden>
          <I.plus size={16} />
        </span>
        <span className="lc-sb-bot-t">
          <span className="lc-sb-bot-n">Make your first bot</span>
          <span className="lc-sb-bot-s">One job, and it remembers</span>
        </span>
      </button>
    );
  return (
    <div className="lc-sb-bots" role="group" aria-label="Bots">
      {shown.map((b) => (
        <BotRow key={b.id} bot={b} chat={chatOf(b)} tasks={tasks} threads={threads} open={b.id === current} now={now} onBot={onBot} />
      ))}
      {more > 0 && (
        <button type="button" className="lc-sb-bots-more lc-sb-stop l-focus" onClick={() => onAll(true)} onKeyDown={listArrows}>
          {more} more
        </button>
      )}
      {all && live.length > BOTS_SHOWN && (
        <button type="button" className="lc-sb-bots-more lc-sb-stop l-focus" onClick={() => onAll(false)} onKeyDown={listArrows}>
          Fewer
        </button>
      )}
    </div>
  );
}

const BotRow = memo(function BotRow({ bot, chat, tasks, threads, open, now, onBot }: { bot: Bot; chat: Thread | undefined; tasks: BotTask[]; threads: Thread[]; open: boolean; now: number; onBot: (id: string) => void }) {
  const line = botLine(bot, chat, tasks, { now });
  const state = botState(bot, chat, tasks, threads);
  return (
    <button
      type="button"
      className="lc-sb-bot lc-sb-stop l-focus"
      data-bot={bot.id}
      aria-current={open ? "page" : undefined}
      // Its name, then what the row says, then that it asks: the face is drawing alone.
      aria-label={`${bot.name}, ${line.text}${line.asks ? ", asks you" : ""}`}
      title={line.text}
      onClick={() => onBot(bot.id)}
      onKeyDown={listArrows}
    >
      <span className="lc-sb-bot-f">
        <BotFace face={bot.face} state={state} size={26} />
      </span>
      <span className="lc-sb-bot-t">
        <span className="lc-sb-bot-n">{bot.name}</span>
        <span className="lc-sb-bot-s" data-tone={line.tone}>
          {line.text}
        </span>
      </span>
      {line.asks && <Tag tone="warn">Asks</Tag>}
    </button>
  );
});
