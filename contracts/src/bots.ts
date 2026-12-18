/*
  Bots: a name, a face, one job, a memory of its own and one chat that never ends. A bot isn't a model and has no agent loop:
  each of its turns is an ordinary turn of Claude Code or Codex. Its job and its memory are Liner Code's own records, outside any
  folder a bot works in, so it can change model and stay the same bot, and nothing it runs can rewrite them.

  A bot's chat is a session of its own kind (Thread.bot) in a hidden home of its own (Project.kind "bot"), and only talks. Work
  is done in ordinary sessions (Thread.work) in your projects, which it starts one at a time.
*/
import type { Access, Project, ProviderId, Thread } from "./index.ts";
import type { BotLives } from "./servers.ts";

/** The bodies a face can have, on a 32-unit box (ui/src/app/bots/faces.ts draws them). */
export const BOT_SHAPES = ["round", "block", "arch", "leaf", "hex", "bean", "drop", "pill", "kite", "sail", "gem", "clover", "bloom", "shell"] as const;
export type BotShape = (typeof BOT_SHAPES)[number];
export const BOT_TINTS = ["ink", "red", "rust", "amber", "olive", "green", "teal", "navy", "violet", "plum", "slate"] as const;
export type BotTint = (typeof BOT_TINTS)[number];
export type BotFace = { shape: BotShape; tint: BotTint };

/**
  What a bot may do, only what Liner Code can keep:
  `reads`: Only reads. Its sessions are held at Read only, and no plan you approve and no picker raises them.
  `shows`: Shows you first. It may change files, in a copy of the project of its own, which only you can land.
*/
export type BotLimit = "reads" | "shows";
export const BOT_LIMITS: Record<BotLimit, { name: string; note: string }> = {
  reads: { name: "Only reads", note: "It reads and answers. It can't change files." },
  shows: { name: "Shows you first", note: "It works in its own copy. Nothing reaches your folder until you press Land. Where no copy can be made, it asks you first." },
};
/** The level a bot's session starts at (Thread.access). */
export const accessOfLimit = (l: BotLimit): Access => (l === "reads" ? "read" : "auto");

export const BOT_NAME_MAX = 40;
export const BOT_JOB_MAX = 2000;
/** A bot's name as it is kept: no spaces round it, one between its words. */
export const botNameOf = (name: string) => name.normalize("NFC").replace(/\s+/g, " ").trim();
/** The bot of yours that has this name already, whatever its capitals; a deleted one's name is free again. `except`: the bot being renamed. */
export const botNamed = (bots: readonly Pick<Bot, "id" | "name" | "retired">[], name: string, except?: string) => {
  const key = botNameOf(name).toLowerCase();
  return key ? bots.find((b) => !b.retired && b.id !== except && botNameOf(b.name).toLowerCase() === key) : undefined;
};
export const BOT_NAME_TAKEN = "You already have a bot with this name.";

export type Bot = {
  id: string;
  name: string;
  face: BotFace;
  /** Its one job, in the person's words or agreed with them in its chat; "" until it has one. Never read from a folder. */
  job: string;
  /** Who changed the job last, and when. */
  jobBy?: "you" | "bot";
  jobAt?: number;
  /** What the job said before its last change, for Undo; unset when there is nothing to go back to. */
  jobBefore?: string;
  /**
    The number of what it is told (its job, and its memory as you last changed it). A session of the bot remembers the number it
    opened with (Thread.botVersion); another number opens a fresh context on its next turn, with the conversation so far.
  */
  version: number;
  /** The model it runs on, a bare one: "@claude:claude-opus-5-5". Claude Code and Codex only (botRuns). */
  agent: string;
  effort?: string;
  limit: BotLimit;
  /** Its hidden home (Project.kind "bot") and its chat (Thread.bot) there. */
  projectId: string;
  threadId: string;
  /** You paused it: it starts nothing, and what comes back for it is shown but not read until you turn it on again. */
  paused?: boolean;
  /**
    You deleted it: its chat, its job and its memory are gone, and it is in no list. Its name and face stay, for the work it did
    under Sessions.
  */
  retired?: number;
  /** Tokens all its wakes together may use in a week (contracts/src/wakes.ts); unset: WAKE_BOT_WEEK. At it, its routines wait; it still answers you. */
  wakeCap?: number;
  /** Tokens its wakes used in the week that began at `from` (Monday 00:00, local). */
  wakeWeek?: { from: number; tokens: number };
  /** When its memory last changed, so a page showing it reads it again (bots.memory). */
  memoryAt?: number;
  /**
    It moved to another computer (contracts/src/servers.ts BotLives): this record stays frozen here, starts nothing and takes no
    change, and its row opens where it lives. Unset: it lives on this engine.
  */
  lives?: BotLives;
  /**
    Its ownership number: one higher at every adopt (bot-move.ts), and higher still when the person takes it back without the
    other computer. The newer owner always wins: a bundle or a list for it with a number no higher than a copy here is refused.
    Unset counts as 0.
  */
  epoch?: number;
  createdAt: number;
  updatedAt: number;
};

/**
  Where one piece of work stands. `line`: waits in line behind the bot's work before it, or behind another session in a folder that
  can't have copies. `working`: its session is at it, waiting on you or on its plan's limit included (read the session itself for
  those). The rest are ends, each with a name: `done`, `failed`, `stopped` (by you, or with Liner Code), `gone` (its session was
  deleted before it ended).
*/
export type BotTaskState = "line" | "working" | "done" | "failed" | "stopped" | "gone";
/** One piece of work a bot was asked for. The same id is the same work: asking twice gives this one, never a second. */
export type BotTask = {
  id: string;
  botId: string;
  /** The short name the bot gave it ("fix-login"), one per bot: what makes asking twice the same task. */
  key: string;
  title: string;
  /** What the session is asked, in the bot's words. */
  brief: string;
  projectId: string;
  /** Its session, once it has started. */
  threadId?: string;
  state: BotTaskState;
  /** Works in the project's own folder, as it has no commits to copy from: you said yes to that before it started. */
  inFolder?: boolean;
  /** Files with changes you hadn't committed as its copy was made, so they aren't in the copy. */
  left?: number;
  /** What it waits for while in line, in a few words: "After Read pull request 43". */
  after?: string;
  /** The last you landed of it in your folder. */
  landed?: { at: number; files: number; onto?: string };
  /**
    On a server, Land pushes instead (contracts/src/servers.ts): the copy's own branch as it went to the project's remote, which
    Land here on the Mac brings into its own folder of the same repository. `origin` is the remote's URL.
  */
  pushed?: { at: number; branch: string; origin: string; files: number; /** The commit pushed: Land here takes only that one. */ sha?: string };
  /** Its session stayed on the computer the bot moved from (contracts/src/servers.ts MoveBundle): that computer's name, "this Mac" or "harbor". */
  on?: string;
  /** A row of a group's plan (BotGroup): the group, the plan it came from. */
  groupId?: string;
  planId?: string;
  /** The helper's row: a plain session with no name, memory or job of its own. Its `botId` is the lead's, and it is in no bot's line. */
  helper?: true;
  /** Stopped by its group's Stop, not ended: Go on carries it on. */
  held?: true;
  /**
    A group's piece the person's press ended for good: the group ended (`end`), its bot was taken out (`out`), or a helper does it
    instead (`helper`). Try again isn't offered for those.
  */
  stoppedBy?: "end" | "out" | "helper";
  createdAt: number;
  startedAt?: number;
  endedAt?: number;
};

/**
  Who a message is from when it isn't the person's: a bot (the brief of its own work), or Liner Code waking a bot (`hello`: it was
  just made, `result`: work it started has ended). Only the person's message, which has none, settles an open question or lets a
  session go on past its spending cap, and messages from different senders are never joined into one.
*/
export type Sender =
  | { kind: "bot"; botId: string; /** The work this brief is for: a group's helper session is sent more than one, each its own. */ taskId?: string }
  | { kind: "wake"; botId: string; why: "hello" | "result"; taskId?: string }
  /** In a group: a bot was asked something by another (`ask`), or the answer to its ask came back (`answer`). `botId` is the bot woken. */
  | { kind: "wake"; botId: string; why: "ask" | "answer"; askId: string }
  /** It woke by itself (contracts/src/wakes.ts): a routine's time or check (`routine`), or a wait a local command ended (`wait`). */
  | { kind: "wake"; botId: string; why: "routine" | "wait"; runId: string; routineId?: string; waitId?: string };
/** Whether two messages are from the same sender, so waiting ones may go as one. */
export const sameSender = (a?: Sender, b?: Sender) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** One line of a bot's memory. `by`: you wrote or confirmed it in your own words, or it learned it from work (`from`, the work's title). */
export type BotMemory = { id: string; text: string; at: number; by: "you" | "work"; from?: string };
/** A change to a bot's memory, kept so it can be taken back (bots.undoMemory); the last 50. */
export type BotMemoryChange = { id: string; at: number; op: "add" | "forget"; line: BotMemory; who: "you" | "bot"; undone?: boolean };

/** Whether a bot may run on a tool: Claude Code or Codex, an account of either included, never an API endpoint run through them. */
export const botRuns = (provider: ProviderId) => /^(?:claude|codex)(?:\.(?!api-)[\w-]+)?$/.test(provider);

/** A project of the person's own, as the lists, pickers and tools mean it: not a design on its own, not a bot's home, not the Demo's stand-in. */
export const isOwnProject = (p: Pick<Project, "kind" | "demoFor">) => !p.kind && !p.demoFor;
/** A bot's own chat, which no list of sessions holds: the Bots list opens it. */
export const isBotChat = (t: Pick<Thread, "bot">) => t.bot !== undefined;

/**
  One row of a group's plan card: who does what. `who`: a bot of the group (`botId`), or the helper (a plain session, no name,
  memory or job). Plans saved before groups had members said "lead" for the lead's row: the store reads those as the lead's
  `bot` row as it loads (rowKey still knows the old key, so a started old plan is never started again).
*/
export type GroupRow = {
  who: "bot" | "helper";
  /** The bot of the group this row is for, when `who` is "bot". */
  botId?: string;
  /** Its part, in a few words, as the card shows it: "Makes the change, in its own copy". */
  part: string;
  /** The work it is given at Start, if any: a short title and the brief its session is sent. A row without one has nothing to do ("Not needed for this", or the lead only plans). */
  title?: string;
  brief?: string;
  /** Left out by the person (the x on the card); nothing starts for it. */
  out?: boolean;
  /**
    The row it waits for (its rowKey): its work starts only once that row's work ended done, as a review waits for the change it
    reads. Unset: it starts at Start. A wait on a row left out, or with no work, is no wait.
  */
  after?: string;
};
/** What names a row in the person's presses (botGroups.row) and in its task's key: its bot's id, or "helper". */
export const rowKey = (r: Pick<GroupRow, "who" | "botId">) => (r.who === "helper" ? "helper" : (r.botId ?? ""));
/**
  A plan the lead made; the newest one is the card. `started`: the person pressed Start on it (then it can't change). `told`: when
  the person was told that its work had all ended, so they are told once, also across a restart.
*/
export type GroupPlan = { id: string; rows: GroupRow[]; at: number; started?: number; told?: number };
/**
  A group chat: 1 to 6 bots (the first leads) and maybe the helper, working in one project. `state`: `plan` (a plan waits for
  Start), `on` (work is going or there is none), `held` (the person pressed Stop, or 20 messages went between bots: nothing
  starts, Go on resumes).
*/
export type BotGroup = {
  id: string;
  name: string;
  /** The bot that leads: always `members[0]`. Its hidden home holds the group chat. */
  leadId: string;
  /** The group's bots in order, the lead first; a bot taken out leaves it, one brought in goes at the end. Groups saved before this are their lead alone (the store fills it in as it loads). */
  members: string[];
  /** Whether the helper is in the group. */
  helper: boolean;
  projectId: string;
  /** The group chat: a Thread with `bot: leadId` and `room: id`, in the lead's hidden home. It moves with the lead. */
  threadId: string;
  /** The helper's one session for the whole group, once its first work started: later work is sent there, in the same copy. */
  helperThreadId?: string;
  plan?: GroupPlan;
  state: "plan" | "on" | "held";
  /** Why it is held: "you" pressed Stop, or "count": 20 messages went between bots since the person last wrote. */
  heldBy?: "you" | "count";
  /** Messages between bots since the person last wrote in the group (briefs sent, results given to the lead). It holds at GROUP_BETWEEN_MAX. */
  between: number;
  /** The lead the person took out last, while nothing else changed in who is in it: brought back in (the toast's Undo), it leads again. */
  leadBefore?: string;
  /** Ended by the person (or with its last bot deleted): in no list; its work stays under Sessions. Undo clears it. */
  ended?: number;
  createdAt: number;
  updatedAt: number;
};
/** The most bots a group has; the helper is not a bot and isn't counted. */
export const GROUP_BOTS_MAX = 6;
/** A group's bots, for a group saved before groups had members too. */
export const membersOf = (g: Pick<BotGroup, "leadId"> & { members?: string[] }) => (g.members?.length ? g.members : [g.leadId]);
export const GROUP_BETWEEN_MAX = 20;
export const GROUP_NAME_MAX = 60;
/** A group's chat, which no list of sessions holds: the Bots list opens it. It is a bot chat too (Thread.bot is its lead). */
export const isGroupChat = (t: Pick<Thread, "room">) => t.room !== undefined;

/** The most hand-ons in one chain of asks between bots: the ask past it is refused, and the bot answers with what it knows or asks the person. */
export const GROUP_HOPS_MAX = 4;

/**
  One bot asking another in a group, in words (group_ask): never work, and only between bots (the helper can't be asked). The
  asked bot answers in the group, from its seat (the lead in the group chat itself), and the answer goes back to the one who asked.
  `hop`: 1 for an ask from a turn the person or a result started, n+1 for one made while answering an ask of hand-on n; the engine
  keeps it, so a model can't reset it. `state`: `waiting` (for the asked bot's turn: it is busy, paused or the group is held),
  `asking` (its turn is going), `relaying` (its turn asked other bots first: its answer is the asked bot's words in the turn that
  hears theirs), `answered`, `dropped` (taken out, the group ended, or cut off twice by a restart: the asker hears so).
*/
export type BotAsk = {
  id: string;
  groupId: string;
  from: string;
  to: string;
  text: string;
  hop: number;
  state: "waiting" | "asking" | "relaying" | "answered" | "dropped";
  answer?: string;
  /** The ask whose answer waits for this one's: it was asked in the turn that answered that ask, or that heard an earlier one for it. */
  parent?: string;
  /** Why it was dropped, in a few words the asker is told. */
  why?: string;
  /** Turns of the asked bot that began on it: a restart cut one, a second cut drops it. */
  tries: number;
  /** The asker was given the answer (or told it was dropped), as the turn that hears it began: given once, also across a restart. */
  heard?: true;
  /** The asker's turn that hears it is going: a restart that cuts it gives it again. */
  hearing?: true;
  /** The turns that answered it or heard it, as "thread:turn": their words go to the group chat as the ask's, never as a seat's own. */
  turns?: string[];
  createdAt: number;
  endedAt?: number;
};
/** A member's seat in a group: its hidden talk-only session there (Thread.seat), in its own hidden home. */
export const isSeat = (t: Pick<Thread, "seat">) => t.seat !== undefined;
