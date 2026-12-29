/*
  What the Bots list holds and in which order, what a row says, and what its right-click menu offers, apart from React and with no
  alias imports, so plain Node can test it (engine/test/bots-list.test.ts). The list: your pinned bots as big faces, your folders
  in your order, the bots in no folder, and those you hid, folded at the end. Every bot you haven't deleted is in exactly one of them.
*/
import type { Bot, BotFolder, BotPlan, BotRoutine, BotTalk, BotTask, Thread } from "../../../../contracts/src/index.ts";
import { botWaits, liveBots, planDot } from "./words.ts";

/** A bot's own chat, never a group's it leads (Thread.room) nor its seat in one (Thread.seat), which carry its id too. */
export const chatOf = (b: Pick<Bot, "id" | "threadId">, chats: readonly Thread[]) => chats.find((t) => t.id === b.threadId) ?? chats.find((t) => t.bot === b.id && !t.room && !t.seat);

/** How your bots are ordered inside each part: as they were made (in a folder of yours, as you put them there), who wrote last, or by name. */
export type BotSort = "added" | "wrote" | "name";
/** Bots in that order. `at`: when one last wrote or was written to, nothing where that isn't known, which goes last. */
export function sortBots(bots: readonly Bot[], sort: BotSort, at: (b: Bot) => number | undefined): Bot[] {
  if (sort === "added") return [...bots];
  const name = (a: Bot, b: Bot) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  return [...bots].sort((a, b) => (sort === "wrote" && (at(b) ?? 0) - (at(a) ?? 0)) || name(a, b));
}

/** The ids of the two parts that are no folder of yours. */
export const NO_FOLDER = "@none";
export const HIDDEN = "@hidden";
export type ListPart = { id: string; name: string; /** One of your folders: it can be renamed and deleted. */ own?: true; /** Drawn with its name over it. */ headed: boolean; folded: boolean; /** Folded, with a bot in it that asks you something, or whose plan waits for you: said to a screen reader, and by no mark. */ asks: boolean; /** Folded, with one that wrote, asks nothing and you haven't looked: its blue dot. */ wrote: boolean; bots: Bot[] };

/**
  The list's parts. `shut`: which of No folder and Hidden are folded (a folder of yours keeps its own). A hidden bot is under
  Hidden whatever its pin and its folder, which wait for it. The main bot leads the pinned ones. No folder is named only beside
  folders of yours, and alone it can't be folded, so no bot is ever behind a name that isn't there. Hidden never says that a bot
  in it asks or wrote: you put it out of sight, and Inbox still has its row.
*/
export function botList(s: { bots: readonly Bot[]; chats: readonly Thread[]; folders: readonly BotFolder[]; tasks: readonly BotTask[]; plans: readonly BotPlan[]; threads: readonly Thread[]; talks: readonly BotTalk[]; routines: readonly BotRoutine[]; /** The bots on your servers that wait for you, by id, and those that wrote to you: their records here say nothing of it. */ needs?: ReadonlySet<string>; wrote?: ReadonlySet<string>; /** The order inside each part; as they were made without it. */ sorted?: (bots: Bot[]) => Bot[] }, shut: { none: boolean; hidden: boolean }): { pins: Bot[]; parts: ListPart[] } {
  const live = liveBots(s.bots);
  const sorted = s.sorted ?? ((bots: Bot[]) => bots);
  const left = new Map(live.map((b) => [b.id, b]));
  const take = (b: Bot | undefined) => (b && left.delete(b.id) ? [b] : []);
  const hidden = sorted(live.filter((b) => b.hidden).flatMap(take));
  const pins = sorted(live.filter((b) => !b.hidden && chatOf(b, s.chats)?.pinned).flatMap(take));
  pins.sort((a, b) => Number(Boolean(b.main)) - Number(Boolean(a.main)));
  const asks = (b: Bot) => (b.lives ? Boolean(s.needs?.has(b.id)) : botWaits(b, chatOf(b, s.chats), s.tasks, s.plans, s) || planDot(b, chatOf(b, s.chats), s.tasks, s.plans, s.threads) !== undefined);
  const unread = (b: Bot) => {
    if (b.lives) return Boolean(s.wrote?.has(b.id));
    const chat = chatOf(b, s.chats);
    return Boolean(chat?.unread) && chat!.status !== "running";
  };
  /** What a folded part says of the bots behind its name: that one asks and that one wrote, as their rows would. */
  const says = (folded: boolean, bots: Bot[]) => ({ folded, asks: folded && bots.some(asks), wrote: folded && bots.some((b) => unread(b) && !asks(b)) });
  const parts: ListPart[] = s.folders.map((f) => {
    const bots = sorted(f.bots.flatMap((id) => take(left.get(id))));
    return { id: f.id, name: f.name, own: true as const, headed: true, ...says(Boolean(f.folded), bots), bots };
  });
  const none = sorted([...left.values()]);
  const headed = s.folders.length > 0;
  if (none.length) parts.push({ id: NO_FOLDER, name: "No folder", headed, ...says(headed && shut.none, none), bots: none });
  if (hidden.length) parts.push({ id: HIDDEN, name: "Hidden", headed: true, folded: shut.hidden, asks: false, wrote: false, bots: hidden });
  return { pins, parts };
}

/** A row's second line as it is drawn: a question of the bot's says in words that it is one, as nothing else in the row does. A plan's words say it themselves. */
export const rowSays = (line: { text: string; asks?: true; plan?: string }) => (line.asks && !line.plan && line.text.trim().endsWith("?") ? `Asks: ${line.text}` : line.text);

/** Whether a row wears the blue dot: its bot wrote and you haven't looked. One that asks, or whose plan needs you, has none, as its line says that (the owner, 2026-12-27: no marks for a bot that waits). */
export const rowUnread = (line: { asks?: true; plan?: string }, unread: boolean | undefined) => Boolean(unread) && !line.asks && !line.plan;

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
