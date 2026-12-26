/*
  What keeps bots in hand: pausing all of them at once, a turn that stopped getting anywhere, the plain facts Liner saw beside a
  "done", who has a thing another bot waits for, and the backup model a bot goes on with when its plan runs low.
  Nothing here is judged by a model: each is something Liner itself saw, counted or was told by the person.
*/

/**
  All bots are paused (bots.pauseAll), since `at`: no routine, wait, check, queued work or turn of a bot goes until Resume. Kept in
  a file of its own, so a restart changes nothing. Your own sessions are never touched, and a question a bot asked you stays.
  `stopped`: the bots whose turn was going and was stopped where it was. `elsewhere`: names of computers whose bots couldn't be
  reached to pause, so they may still run there.
*/
export type BotsPause = { at: number; stopped: string[]; elsewhere?: string[] };

/**
  A bot waiting for something another one has. `browser`: the Browser's pages, which share their sign-ins and saved data, so one
  bot's work uses them at a time. `folder`: a project's own folder, where another session is working and no copy can be made.
*/
export type BotHold = {
  id: string;
  /** The bot that waits, its work, and that work's session once it has one. */
  botId: string;
  taskId: string;
  threadId?: string;
  what: "browser" | "folder";
  /** The project the folder is of, for `folder`. */
  project?: string;
  /** Who has it: the session, its title, and its bot when it is a bot's. */
  by: { threadId: string; title: string; botId?: string; since: number };
  since: number;
};

/** Why a bot went on with its backup: a window of its plan at WAKE_PLAN_KEEP percent (`plan`), or its tool answered that it is out (`limit`). */
export type BackupWhy = "plan" | "limit";
/** A bot on its backup model now (Bot.onBackup): which one, since when, why, and when its own model's plan resets, if its tool said. */
export type OnBackup = { model: string; since: number; why: BackupWhy; percent?: number; label?: string; until?: number };

/** One model a bot may have as its backup, for the picker. `other`: on another plan; else it is on the same plan and runs out together with it. */
export type BackupChoice = { model: string; label: string; other: boolean; note: string };

/** What a check printed when the person pressed Test now, and whether it would wake the bot. It is never counted, noted or acted on. */
export type CheckTest = { ok: boolean; said: string; wakes: boolean; seconds: number };

/** Each bot's part of a plan window, worked out by Liner from the tokens it counted: an estimate, as the plan only says how full it is. */
export type PlanShares = { label: string; plan: string; percent: number; resetsAt?: number; bots: { botId: string; percent: number }[]; you: number };

/** The rows step 8 adds to a bot's chat, each put by Liner and never the bot's words. */
export type BotSafetyItem =
  /**
    A turn of the bot was stopped because nothing came from its tool for `quietMs`: `threadId` the session it was in (the chat itself,
    or its work's), `doing` what it was at, `command` the line it ran, if one was running. `again`: the person pressed Try again.
  */
  | { kind: "botstuck"; threadId: string; taskId?: string; title?: string; tool: string; quietMs: number; doing?: string; command?: string; again?: number }
  /** The bot went on with its backup, or came `back` to its own model. */
  | { kind: "botbackup"; to: string; from: string; why: BackupWhy; percent?: number; label?: string; until?: number; back?: true }
  /** What Liner saw that doesn't fit what the bot just said. `asked`: the person had it look again, in the chat's turn `askedIn`. */
  | { kind: "botfacts"; facts: string[]; threadId?: string; asked?: true; askedIn?: number };

/** How long a turn may say nothing before it counts as stuck, by what it is doing: thinking or answering, a step, a command that
  runs. Claude Code and Codex give up on a silent answer after five minutes and ask again by themselves: the two past that are for
  the second answer to come. */
export const STUCK_MS = 7 * 60_000;
/** A model at a high effort may think without a word for longer. */
export const STUCK_DEEP_MS = 10 * 60_000;
export const STUCK_STEP_MS = 12 * 60_000;
export const STUCK_COMMAND_MS = 30 * 60_000;
/** A routine pauses after this many posts in a row the person didn't open. */
export const UNREAD_POSTS_MAX = 5;
/** A watch that stops at its first report gives up after this many days without one. */
export const WATCH_DAYS = 30;
