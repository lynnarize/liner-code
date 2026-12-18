/*
  The Bots list in Code's sidebar (sidebar B, 2026-12-17), over Sessions and in the same scroller: one row a bot, 44 high, its
  face on the sidebar's icon axis and its name on the one text column every row shares, the line under it from words.ts botLine
  (the question it asks, Paused, what its chat does, the work it is at, what came back, its job), and an amber Asks tag at the
  end while its chat asks you something. The open bot stands on the plate the open session has. No menu of its own: its page
  pauses and deletes it. Deleted bots are not listed. With no bot one quiet row makes the first one.
  Each row is a stop of the list's ↑ and ↓ (.lc-sb-stop, SideList.tsx listArrows), so the keyboard runs from the bots into the
  sessions and back; Enter opens it. No row here carries data-row: ⌘1 to ⌘9 count sessions alone.
  Group chats follow the bots, one row each: up to three of its faces (its bots', then the helper's logo) one over two in the icon
  slot, the group's name, its line from groups.ts groupLine ("Start like this?" with the Asks tag, "Keel failed", "Keel is out of
  plan", "1 working", "Stopped by you", "Done, ready for you", "Quiet"). An ended group is not listed; its work stays under Sessions.
  A bot that moved to another computer (Bot.lives) keeps its row, its face and name, with where it lives under it and what it is
  doing there now (servers.bots, read every 20 seconds while the list shows and that server is linked); pressing it opens the
  window on that computer, with the bot's chat. A group whose lead moved does the same.
  Styles: app.css, the block headed "Bots in the sidebar".
*/
import { memo, useEffect } from "react";
import type { Bot, BotGroup, BotTask, Thread } from "@contracts";
import { getState, goPlace, readServerBots, useEngine } from "../engine";
import { I } from "../icons";
import { Tag } from "../ui";
import { listArrows } from "../SideList";
import { BotFace, GroupFaces, helperMark } from "./Face";
import { BOTS_SHOWN, botById, botLine, botState, liveBots, shownBots } from "./words";
import { groupFaceList, groupLine, liveGroups } from "./groups";
import { frozenLine, groupLives, nowFace } from "./server-words";

/** How often the rows of bots on a server read what those bots are doing, while the list shows. */
const SERVER_BOTS_MS = 20_000;
/** The servers bots moved to ("harbor's id,dock's id"), whose bots' rows read what those bots are doing. */
const awayKey = (bots: readonly Bot[]) => [...new Set(bots.flatMap((b) => (b.lives?.state === "gone" && b.lives.on !== "mac" ? [b.lives.on] : [])))].sort().join(",");
/**
  Reads what the bots on these servers are doing now and every SERVER_BOTS_MS while the list is on screen and the window shows,
  each server only while its link is up (a server that can't be reached has nothing to say).
*/
function useServerBots(key: string) {
  // The linked ones among them, as one string, so a link coming up reads at once rather than at the next tick.
  const links = useEngine((s) => s.serverLinks);
  const linked = key ? key.split(",").filter((id) => links[id]?.state === "connected").join(",") : "";
  useEffect(() => {
    if (!linked) return;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      for (const id of linked.split(",")) if (getState().serverLinks[id]?.state === "connected") readServerBots(id);
    };
    read();
    const t = window.setInterval(read, SERVER_BOTS_MS);
    return () => clearInterval(t);
  }, [linked]);
}
/** Opens the window where a moved bot or group lives now, on its chat. */
const openWhere = (lives: NonNullable<Bot["lives"]>, open: { kind: "bot" | "group"; id: string }) => goPlace(lives.on === "mac" ? "" : lives.on, open);

/** The bots the sidebar lists, and how many of them ask you something (the folded heading says so). */
export function useListedBots() {
  const bots = useEngine((s) => s.bots);
  const chats = useEngine((s) => s.chats);
  const tasks = useEngine((s) => s.botTasks);
  const threads = useEngine((s) => s.threads);
  const allGroups = useEngine((s) => s.botGroups);
  const live = liveBots(bots);
  // Its own chat only: a group chat has `bot` too (its lead), and is the group's row; a seat in a group (Thread.seat) is the bot's too, and is never shown.
  const chatOf = (b: Bot) => chats.find((t) => t.id === b.threadId || (t.bot === b.id && !t.room && !t.seat));
  const groups = liveGroups(allGroups);
  const groupChat = (g: BotGroup) => chats.find((t) => t.id === g.threadId);
  // A bot that lives elsewhere asks there: its frozen chat here asks nothing.
  const asks = live.filter((b) => !b.lives && botLine(b, chatOf(b), tasks).asks).length + groups.filter((g) => !groupLives(g.leadId, bots) && groupLine(g, bots, groupChat(g), tasks, threads).asks).length;
  return { live, chatOf, tasks, threads, asks, groups, groupChat, bots };
}

export function BotList({ current, onBot, onNewBot, now, all, onAll }: { current?: string | null; onBot: (id: string) => void; onNewBot: () => void; now: number; /** Every bot, past the first six (kept, as the fold is). */ all: boolean; onAll: (all: boolean) => void }) {
  const { live, chatOf, tasks, threads } = useListedBots();
  const { shown, more } = shownBots(live, (b) => !b.lives && Boolean(botLine(b, chatOf(b), tasks).asks), current, all);
  useServerBots(awayKey(live));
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
  if (bot.lives) return <AwayRow bot={bot} lives={bot.lives} open={open} onBot={onBot} />;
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

/**
  A bot that lives on the other computer: its face (as it is there, once read) and name, and under it where it lives and what
  it does there. Pressed, the window opens there on its chat; one still moving opens its chat here, which says so.
*/
function AwayRow({ bot, lives, open, onBot }: { bot: Bot; lives: NonNullable<Bot["lives"]>; open: boolean; onBot: (id: string) => void }) {
  const now = useEngine((s) => s.serverBots[lives.on]?.find((b) => b.id === bot.id)?.now);
  const link = useEngine((s) => s.serverLinks[lives.on]?.state);
  const line = frozenLine(lives, now, link === undefined ? undefined : link === "connected");
  return (
    <button
      type="button"
      className="lc-sb-bot lc-sb-stop l-focus"
      data-bot={bot.id}
      data-away={lives.state}
      aria-current={open ? "page" : undefined}
      aria-label={`${bot.name}, ${line.text}${line.asks ? ", asks you" : ""}${lives.state === "gone" ? `. Opens ${lives.name}` : ""}`}
      title={lives.state === "gone" ? `Open ${bot.name} on ${lives.name}` : line.text}
      onClick={() => (lives.state === "gone" ? openWhere(lives, { kind: "bot", id: bot.id }) : onBot(bot.id))}
      onKeyDown={listArrows}
    >
      <span className="lc-sb-bot-f">
        <BotFace face={bot.face} state={nowFace(now)} size={26} />
      </span>
      <span className="lc-sb-bot-t">
        <span className="lc-sb-bot-n">{bot.name}</span>
        <span className="lc-sb-bot-s">{line.text}</span>
      </span>
      {line.asks && <Tag tone="warn">Asks</Tag>}
    </button>
  );
}

/** The group chats, under the bots: the same rows, a stop each of the list's arrows. */
export function GroupList({ current, onGroup }: { current?: string | null; onGroup: (id: string) => void }) {
  const { tasks, threads, groups, groupChat, bots } = useListedBots();
  if (!groups.length) return null;
  return (
    <div className="lc-sb-bots" role="group" aria-label="Group chats">
      {groups.map((g) => (
        <GroupRow key={g.id} group={g} bots={bots} chat={groupChat(g)} tasks={tasks} threads={threads} open={g.id === current} onGroup={onGroup} />
      ))}
    </div>
  );
}

const GroupRow = memo(function GroupRow({ group, bots, chat, tasks, threads, open, onGroup }: { group: BotGroup; bots: Bot[]; chat: Thread | undefined; tasks: BotTask[]; threads: Thread[]; open: boolean; onGroup: (id: string) => void }) {
  // A group lives where its lead does: moved away, its row says where and opens there.
  const lives = groupLives(group.leadId, bots);
  const line: { text: string; asks?: true; tone?: "warn" } = lives ? frozenLine(lives, undefined, undefined) : groupLine(group, bots, chat, tasks, threads);
  return (
    <button
      type="button"
      className="lc-sb-bot lc-sb-stop l-focus"
      data-group={group.id}
      aria-current={open ? "page" : undefined}
      aria-label={`${group.name}, group chat, ${line.text}${line.asks ? ", asks you" : ""}`}
      title={line.text}
      onClick={() => (lives?.state === "gone" ? openWhere(lives, { kind: "group", id: group.id }) : onGroup(group.id))}
      onKeyDown={listArrows}
    >
      <span className="lc-sb-bot-f">
        <GroupFaces faces={groupFaceList(group, bots)} helper={helperMark(botById(bots, group.leadId))} size={15} />
      </span>
      <span className="lc-sb-bot-t">
        <span className="lc-sb-bot-n">{group.name}</span>
        <span className="lc-sb-bot-s" data-tone={line.tone}>
          {line.text}
        </span>
      </span>
      {line.asks && <Tag tone="warn">Asks</Tag>}
    </button>
  );
});
