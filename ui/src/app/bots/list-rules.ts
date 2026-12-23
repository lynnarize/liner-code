/*
  What the Bots list holds and in which order, what a row says, and what its right-click menu offers, apart from React and with no
  alias imports, so plain Node can test it (engine/test/bots-list.test.ts). The list: your pinned bots as big faces, your folders
  in your order, the bots in no folder, and those you hid, folded at the end. Every bot you haven't deleted is in exactly one of them.
*/
import type { Bot, BotFolder, BotPlan, BotRoutine, BotTalk, BotTask, Thread } from "../../../../contracts/src/index.ts";
import { botWaits, liveBots, planDot } from "./words.ts";

/** A bot's own chat, never a group's it leads (Thread.room) nor its seat in one (Thread.seat), which carry its id too. */
export const chatOf = (b: Pick<Bot, "id" | "threadId">, chats: readonly Thread[]) => chats.find((t) => t.id === b.threadId) ?? chats.find((t) => t.bot === b.id && !t.room && !t.seat);

/** The ids of the two parts that are no folder of yours. */
export const NO_FOLDER = "@none";
export const HIDDEN = "@hidden";
export type ListPart = { id: string; name: string; /** One of your folders: it can be renamed and deleted. */ own?: true; /** Drawn with its name over it. */ headed: boolean; folded: boolean; /** Folded, with a bot in it that asks you something, or whose plan waits for you. */ asks: boolean; bots: Bot[] };

/**
  The list's parts. `shut`: which of No folder and Hidden are folded (a folder of yours keeps its own). A hidden bot is under
  Hidden whatever its pin and its folder, which wait for it. The main bot leads the pinned ones. No folder is named only beside
  folders of yours, and alone it can't be folded, so no bot is ever behind a name that isn't there. Hidden never says that a bot
  in it asks: you put it out of sight, and Inbox still has its row.
*/
export function botList(s: { bots: readonly Bot[]; chats: readonly Thread[]; folders: readonly BotFolder[]; tasks: readonly BotTask[]; plans: readonly BotPlan[]; threads: readonly Thread[]; talks: readonly BotTalk[]; routines: readonly BotRoutine[]; /** The bots on your servers that wait for you, by id: their records here say nothing of it. */ needs?: ReadonlySet<string> }, shut: { none: boolean; hidden: boolean }): { pins: Bot[]; parts: ListPart[] } {
  const live = liveBots(s.bots);
  const left = new Map(live.map((b) => [b.id, b]));
  const take = (b: Bot | undefined) => (b && left.delete(b.id) ? [b] : []);
  const hidden = live.filter((b) => b.hidden).flatMap(take);
  const pins = live.filter((b) => !b.hidden && chatOf(b, s.chats)?.pinned).flatMap(take);
  pins.sort((a, b) => Number(Boolean(b.main)) - Number(Boolean(a.main)));
  const asks = (bots: Bot[]) => bots.some((b) => (b.lives ? Boolean(s.needs?.has(b.id)) : botWaits(b, chatOf(b, s.chats), s.tasks, s.plans, s) || planDot(b, chatOf(b, s.chats), s.tasks, s.plans, s.threads) !== undefined));
  const parts: ListPart[] = s.folders.map((f) => {
    const bots = f.bots.flatMap((id) => take(left.get(id)));
    return { id: f.id, name: f.name, own: true as const, headed: true, folded: Boolean(f.folded), asks: Boolean(f.folded) && asks(bots), bots };
  });
  const none = [...left.values()];
  const headed = s.folders.length > 0;
  if (none.length) parts.push({ id: NO_FOLDER, name: "No folder", headed, folded: headed && shut.none, asks: headed && shut.none && asks(none), bots: none });
  if (hidden.length) parts.push({ id: HIDDEN, name: "Hidden", headed: true, folded: shut.hidden, asks: false, bots: hidden });
  return { pins, parts };
}

/** A row's second line as it is drawn: a question of the bot's says that it is one in words as well as in amber. A plan's words say it themselves. */
export const rowSays = (line: { text: string; asks?: true; plan?: string }) => (line.asks && !line.plan && line.text.trim().endsWith("?") ? `Asks: ${line.text}` : line.text);

/** What Move up and Move down in a folder's menu make of your folders' order, every id once as the engine asks; the way there is none, the first or the last, is left out. */
export function folderMoves(folders: readonly Pick<BotFolder, "id">[], id: string): { up?: string[]; down?: string[] } {
  const ids = folders.map((f) => f.id);
  const at = ids.indexOf(id);
  const swap = (a: number, b: number) => (a < 0 || b >= ids.length ? undefined : ids.map((x, i) => (i === a ? ids[b] : i === b ? ids[a] : x)));
  return at < 0 ? {} : { up: swap(at - 1, at), down: swap(at, at + 1) };
}

/** The name a new folder comes with, until you type one: "New folder", "New folder 2". */
export function newFolderName(folders: readonly Pick<BotFolder, "name">[]): string {
  const taken = new Set(folders.map((f) => f.name.toLowerCase()));
  for (let n = 1; ; n++) {
    const name = n === 1 ? "New folder" : `New folder ${n}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/**
  What a bot's menu offers. One that lives on another computer keeps its place in this list, and only that is changed here: it is
  read, opened in a window and deleted where it lives. `windows`: this window can open another (the desktop app, on this Mac).
*/
export function botMenu(b: Pick<Bot, "hidden" | "lives">, chat: Pick<Thread, "pinned" | "unread"> | undefined, o: { inFolder: boolean; windows: boolean }) {
  return {
    pin: chat?.pinned && !b.hidden ? "Unpin" : "Pin",
    noFolder: o.inFolder,
    unread: b.lives ? undefined : chat?.unread ? "Mark as read" : "Mark as unread",
    window: o.windows && !b.lives,
    hide: b.hidden ? "Show in sidebar" : "Hide from sidebar",
    remove: !b.lives,
  };
}

/** The row a letter typed in a menu goes to: the next one after `at` whose words begin with it, round to the top. -1 for none. */
export function letterRow(words: readonly string[], at: number, letter: string): number {
  const l = letter.toLowerCase();
  for (let i = 1; i <= words.length; i++) {
    const n = (Math.max(at, -1) + i) % words.length;
    if (words[n].trim().toLowerCase().startsWith(l)) return n;
  }
  return -1;
}
