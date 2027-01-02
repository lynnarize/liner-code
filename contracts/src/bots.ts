/*
  Bots: a name, a face, one job, a memory of its own and one chat that never ends. A bot isn't a model and has no agent loop:
  each of its turns is an ordinary turn of Claude Code, Codex, OpenCode, Antigravity CLI or Liner Code Cli, or of an API endpoint of yours through OpenCode. Its job and its memory are Liner Code's own records, outside any
  folder a bot works in, so it can change model and stay the same bot, and nothing it runs can rewrite them.

  A bot's chat is a session of its own kind (Thread.bot) in a hidden home of its own (Project.kind "bot"), and only talks. Work
  is done in ordinary sessions (Thread.work) in your projects, which it starts one at a time.
*/
import type { Access, Item, Project, ProviderId, ProviderInfo, Thread } from "./index.ts";
import type { OnBackup } from "./bot-safety.ts";
import type { BotLives } from "./servers.ts";
import type { BotTelegram, TelegramHad } from "./telegram.ts";

/** The bodies a face can have, on a 32-unit box (ui/src/app/bots/faces.ts has their outlines). New ones go at the end: the first is the one an unknown shape falls back to, and a saved bot keeps any of them. */
export const BOT_SHAPES = ["round", "block", "arch", "leaf", "hex", "bean", "drop", "pill", "kite", "sail", "gem", "clover", "bloom", "shell", "ghost", "squircle", "triangle", "octopus", "dome", "shield", "octagon", "cloud"] as const;
export type BotShape = (typeof BOT_SHAPES)[number];
export const BOT_TINTS = ["ink", "red", "rust", "amber", "olive", "green", "teal", "navy", "violet", "plum", "slate", "lavender", "pink", "sky"] as const;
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

/** A model and an effort a bot's sessions run on: `agent` is a bare model, as Bot.agent. */
export type BotPick = { agent: string; effort?: string };
/**
  When a bot asks before it starts a session: `every` time, only for a `stronger` model than its usual one, or `never` (it may
  use its model for tricky jobs without asking). What "stronger" goes by is bot-models.ts strongerThan.
*/
export type BotAsks = "every" | "stronger" | "never";
/**
  Settings › Bots: what holds for every bot that has no pick of its own (contracts/src/bot-models.ts reads it).
  `model`: its sessions run on the model your own new sessions start with ("yours"), or on the one the bot thinks with ("own",
  the default). `strong`: what it asks for when a job is tricky; unset, the first model its tool lists above its usual one.
  `asks`: unset is "stronger". `askOnce`: a new bot asks which model to use before its first session; on unless false.
  `message`: which bots may write to each other by themselves: any (unset), only to and from your `main` bot, or `none`.
  `pauseAfter`: how many messages go between bots before they stop and ask you, one of BETWEEN_CHOICES; unset is GROUP_BETWEEN_MAX.
*/
export type BotDefaults = { model?: "yours" | "own"; strong?: BotPick; asks?: BotAsks; askOnce?: boolean; message?: "main" | "none"; pauseAfter?: number };
/** Whether the app shows its bots (Settings.showBots): the Bots icon, Search and the New session page offer them. It stops no bot, and one that needs you is in Inbox either way. */
export const botsShown = (s: { showBots?: boolean }) => s.showBots !== false;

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
  /** The model it runs on, a bare one: "@claude:claude-opus-5-5", "@opencode:opencode-go/kimi-k3", "@opencode.api-deepseek:deepseek-v4". Only of a tool botRuns names. */
  agent: string;
  effort?: string;
  limit: BotLimit;
  /** Its hidden home (Project.kind "bot") and its chat (Thread.bot) there. */
  projectId: string;
  threadId: string;
  /**
    Your main bot, one at most: its face is black and white, and it alone is offered the tool that shows which
    projects it may work in, and makes other bots without being let to first (engine/src/bot-main-tools.ts). Only your press makes a bot main. `tintBefore`: the colour its
    face had before, given back when another is made main.
  */
  main?: true;
  tintBefore?: BotTint;
  /** Your main bot before you said what to call it: it asks in its hello, and the first name it gets clears this. */
  unnamed?: true;
  /** The turn of its chat it was to say hello in: one the engine went in before it could is said again (engine/src/bots.ts helloCut). */
  helloIn?: number;
  /**
    Your press made it, which is your yes to its hello, and it couldn't say it yet: its tool wasn't there or signed in, or was out of
    usage, there was no internet, all bots were paused, or the hello failed. It says it by itself once it can (engine/src/bots.ts owed), once: not after
    you wrote to it first. One brought in from elsewhere owes none.
  */
  owesHello?: true;
  /** The projects it may start work in, by id, as you ticked them; unset: all of yours. */
  folders?: string[];
  /** What the sessions it starts run on, when you picked it for this bot: the usual model, the one for tricky jobs, and when it asks. Unset: Settings › Bots (BotDefaults). */
  work?: BotPick;
  strong?: BotPick;
  asks?: BotAsks;
  /** It asks which model its sessions should use before its first one, once. */
  askOnce?: true;
  /** You switched Always on off for it: it stays on this Mac, and never goes to a computer that stays on by itself (contracts/src/always-on.ts). */
  staysHere?: true;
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
  /** Its backup model, on another plan ("@codex:gpt-5.5"), or "none"; unset: Settings.botBackup. `agent` stays its own model while it is on the backup. */
  backup?: string;
  /** It is on its backup now (bot-backup.ts), until its own plan resets. */
  onBackup?: OnBackup;
  /** The person switched it back before the reset: it stays on its own model until this moment. */
  backupOff?: number;
  /** A turn of it got stuck and was stopped (bot-stuck.ts): the row in its chat that says so, until the person tries again or writes there, or later work of it ends done. */
  stuck?: { item: string; at: number };
  /** At its weekly cap, the week (its Monday) the person said it may go on in, or said it should wait in. */
  capGo?: number;
  capWait?: number;
  /** Its routines don't pause themselves after posts nobody opened, or after runs that fail the same way: off by the person. */
  keepUnread?: true;
  keepFailing?: true;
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
  /**
    You put it out of the Bots list (bots.hide): it waits in the list's Hidden group. Only about the list, and only this computer's:
    it works, wakes and asks as before, and a move to a server doesn't take the mark along.
  */
  hidden?: true;
  /** How its settings page changed it (contracts/src/bot-kit.ts). `talk`: its answers are short unless this says detailed. `quick`: your own asks, as buttons under its message box. */
  talk?: "detailed";
  quick?: string[];
  /** False: it may not offer you a skill, or keep a memory of its own accord (only when you ask it to in its chat). Unset: it may. */
  skillOffers?: false;
  remembers?: false;
  /** False: it may not look up older words of its own chat and notes (bot_recall), or keeps a fact about you that isn't about the work without asking you first. Unset: it looks up, and asks. */
  looksUp?: false;
  asksAboutYou?: false;
  /** The fact about you it asked to keep, word for word, while its question waits for your answer (bot-kit.ts). */
  keepAsk?: string;
  /** Whether it may make new bots when you ask it to (bot_make). Unset: your main bot may, any other may not. */
  suggests?: boolean;
  /** Your connections (add-ons with tools) its work doesn't get. A bot's setting only ever takes away. */
  connectionsOff?: string[];
  /** When its skills or files last changed, so a page showing them reads them again (bots.skills, bots.files). */
  kitAt?: number;
  /** The skill it offers you now, by its name, while its card waits for your answer: its row says so, as a question it asks. */
  skillAsk?: string;
  /** The tool it asks to install now, by its name, while its card waits for your answer: its row says so, as a question it asks. */
  toolAsk?: string;
  /** The names of the bots it is making for you (bot_make), while the card in its chat asks what they should think with: nothing is made before you say. Its row says so, as a question it asks. */
  makeAsk?: string;
  /** The bots it suggested wait for your answer on their card in its chat, from before bots made them at once (`botproposal`): its row and Inbox say so, as a question it asks. */
  teamAsk?: true;
  /** Apps it could use on the computer it came from, by name, where the account that opens them stayed there: here it is told to ask for them. */
  appsHad?: { slug: string; name: string }[];
  /**
    What its newest open card asks about an app of the person's (contracts/src/apps.ts), so its row and Inbox say so as a question it asks:
    to `do` something there (`title`, "Send an email"), to have it connected (`connect`), or to be let into one that is (`use`).
  */
  appAsk?: { app: string; want: "do" | "connect" | "use"; title?: string };
  /** What it asks you to do on its computer (contracts/src/desk.ts): its row and Inbox say so, as a question it asks. */
  deskAsk?: string;
  /** It may not use a computer, though there is one for it. */
  desk?: false;
  /** The customers it answers on Telegram (contracts/src/telegram.ts), once a token was given; and its chat offers to connect, until the person does or says Not now. */
  telegram?: BotTelegram;
  telegramAsk?: true;
  /** It was made to answer customers (the Telegram support role): its settings offer Telegram for as long as it lives, after Not now and Disconnect too. Any other bot's do only while it is connected, or while its chat offers to (Bot.telegramAsk). */
  forCustomers?: true;
  /**
    How it was connected, on a bot that came back from its backup (engine/src/bot-backups.ts), whose token is in none: connecting it again takes
    all of it but the mode, which is `show` until the person finishes. It stays beside `telegram` until they do (telegram.update with a `mode`), to be offered.
  */
  telegramHad?: TelegramHad;
  /** The customers who wait for the person now, the one who waits longest first: how many, that one's name, and whether a reply of theirs is ready. */
  customersWait?: { count: number; name: string; ready: boolean };
  /** A customer's message has no card yet and gets a reply: it waits for them to stop typing, or writes it now. */
  customersWriting?: true;
  /** Of the last day: some customer's newest message has no answer, no card waits for it and nobody put it away. */
  customersOpen?: true;
  /** Of the last day: the customer whose time for a reply ran out last, with nothing said since. */
  customersLate?: string;
  /** When a customer's chat last changed, so a page showing them reads them again (telegram.customers, telegram.chat). */
  customersAt?: number;
  createdAt: number;
  updatedAt: number;
};

/**
  A folder of your own in the Bots list (bots.folder.*). The folders are kept in your order, and `bots` are the ids of the bots in
  it, in yours too: a new one goes last. A bot is in one folder at most, a pinned one (Thread.pinned of its chat) and a deleted one
  in none; one in no folder is in none of these lists. Only about the list, kept on this computer.
*/
export type BotFolder = { id: string; name: string; folded?: true; bots: string[] };
export const BOT_FOLDERS_MAX = 50;
export const BOT_FOLDER_NAME_MAX = 60;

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
  /** What the session is asked, in the bot's words. Empty in a Snapshot once the work has ended, as in a plan that has started and a wait that is over (engine/src/bot-shown.ts): its session has it as its first message. */
  brief: string;
  projectId: string;
  /** Its session, once it has started. */
  threadId?: string;
  state: BotTaskState;
  /** Its copy was made from another session's work, so the project's setup hasn't run there (thread.create `asIs`): its session is told. */
  asIs?: true;
  /** This piece only reads, whatever its bot may do otherwise: its session is held at Read only and it has nothing to land. Nothing starts such a piece now; one saved from before stays held. */
  reads?: true;
  /** Works in the project's own folder, as it has no commits to copy from: you said yes to that before it started. */
  inFolder?: boolean;
  /** Files with changes you hadn't committed as its copy was made, so they aren't in the copy. */
  left?: number;
  /** What it waits for while in line, in a few words: "After Read pull request 43". */
  after?: string;
  /** The model its session runs on, once that is settled: the bot's usual one as it started, or the one you said yes to. */
  pick?: BotPick;
  /**
    It waits in line for your answer about its model, and never starts before it (bots.answerModel). `why`: the bot wants a
    `stronger` one for this job, it asks before `every` session, it is the bot's `first` one, or the model it was to run on is
    `gone` (its tool isn't ready, or its plan is at the line) and what would take its place isn't known to be no stronger.
    `want`: what you are asked about; `usual`: its usual one as it asked ("Use my usual" takes the one it has when you press).
  */
  ask?: { why: "stronger" | "every" | "first" | "gone"; want: BotPick; usual: BotPick };
  /** You said yes to exactly `pick`, as the model it was to run on couldn't: it starts on that, also while the bot is on its backup. */
  agreed?: true;
  /** The commit another copy was made from, holding this work as its own copy held it then (a check reads the change it waits for): Land keeps it, so both land without a conflict. */
  handed?: string;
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
  /**
    A row of a plan made in a bot's own chat (BotPlan, `planId`): the bot that leads it, whose chat its result goes to. Never
    beside groupId: such work goes on whether or not group chats are on.
  */
  planIn?: string;
  /** Started by a bot while it answered another bot's message (BotAsk): its answer waits for how this ends, and it stops with that chain. */
  askId?: string;
  /**
    Started in a turn that was part of a chain between bots, or that a bot woke for by itself: how far that chain had gone, the chat
    it began in and whether a wake began it. The turn that hears how this ends goes on with it, so work starts no new count.
  */
  chain?: { hop: number; origin: string; woke?: true };
  /** Its session is being made, with its copy: work the engine stopped in the middle of that starts afresh, where a session missing later was deleted. */
  making?: true;
  /** With `chain`: the bot's turn that hears how it ended is going, as "thread:turn". A restart that cuts it gives it again. */
  hearing?: string;
  /** Its copy was made from another piece's work as it stood (a check reads the change it waits for): that piece, and the commit. It lands only after it. */
  madeFrom?: { taskId: string; commit: string };
  /** The helper's row: a plain session with no name, memory or job of its own. Its `botId` is the lead's, and it is in no bot's line. */
  helper?: true;
  /** Stopped by its group's Stop or with all bots (bot-pause.ts), not ended: Go on, or Resume, carries it on. */
  held?: true;
  /** How many times the person had it try again after its turn got stuck. */
  again?: number;
  /** The skills (their ids) and files (their names) of the bot's this work was given (contracts/src/bot-kit.ts). */
  skills?: string[];
  files?: string[];
  /**
    A group's piece the person's press ended for good: the group ended (`end`), its bot was taken out (`out`), or a helper does it
    instead (`helper`). Try again isn't offered for those. A plan's piece the same: its lead was deleted (`end`), its bot was (`out`).
  */
  stoppedBy?: "end" | "out" | "helper";
  createdAt: number;
  startedAt?: number;
  endedAt?: number;
};

/**
  Who a message is from when it isn't the person's: a bot (the brief of its own work), or Liner Code waking a bot (`hello`: it was
  just made, `result`: work it started has ended) or telling a session of its pull request (`pr`). Only the person's message, which has none, settles an open question or lets a
  session go on past its spending cap, and messages from different senders are never joined into one.
*/
export type Sender =
  | { kind: "bot"; botId: string; /** The work this brief is for: a group's helper session is sent more than one, each its own. */ taskId?: string }
  | { kind: "wake"; botId: string; why: "hello" | "result"; taskId?: string }
  /** In a group: a bot was asked something by another (`ask`), or the answer to its ask came back (`answer`). `botId` is the bot woken. */
  | { kind: "wake"; botId: string; why: "ask" | "answer"; askId: string }
  /** It woke by itself (contracts/src/wakes.ts): a routine's time or check (`routine`), or a wait a local command ended (`wait`). */
  | { kind: "wake"; botId: string; why: "routine" | "wait"; runId: string; routineId?: string; waitId?: string }
  /** News on the pull request a session follows (Thread.follow): Liner Code's own words, in an ordinary session. How many checks failed, whether it stopped merging, how many comments: what the chat says of it. */
  | { kind: "pr"; number: number; failed?: number; clash?: true; words?: number };
/** Whether two messages are from the same sender, so waiting ones may go as one. */
export const sameSender = (a?: Sender, b?: Sender) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** One line of a bot's memory. `by`: you wrote or confirmed it in your own words, or it learned it from work (`from`, the work's title). */
export type BotMemory = { id: string; text: string; at: number; by: "you" | "work"; from?: string };
/** A change to a bot's memory, kept so it can be taken back (bots.undoMemory); the last 50. */
export type BotMemoryChange =
  | { id: string; at: number; op: "add" | "forget"; line: BotMemory; who: "you" | "bot"; undone?: boolean }
  /** You saved its memory as a file: one change however many lines it touched. `before`: all of its lines until then, which Undo puts back. `after`: the ids it held then, so a line kept since stays. */
  | { id: string; at: number; op: "save"; before: BotMemory[]; after: string[]; who: "you"; undone?: boolean };

/**
  Whether a bot may run on a tool, by its id: Claude Code, Codex, OpenCode or Antigravity CLI, an account of one included, and an API
  endpoint of yours, which runs on Liner Code Cli or through OpenCode. Each of them can be held to a bot's chat that only talks
  (OpenOptions.chat): its own tools for files, commands, the web and agents are left out of what the model is given. Antigravity CLI
  is held from the version engine/src/providers/agy-chat.ts names. An ACP agent you added isn't here, as its id doesn't say which
  program it is: Liner Code Cli can be held too, and says so where it was found (runsBots, mayRunBots).
*/
export const botRuns = (provider: ProviderId) => /^(?:(?:claude|codex|opencode)(?:\.[\w-]+)?|antigravity(?:\.(?!api-)[\w-]+)?)$/.test(provider);
/** Whether an id may be one a bot runs on, for a pick as it is kept: also an ACP agent you added, of which only the tool as found (runsBots) says whether it can. */
export const mayRunBots = (provider: ProviderId) => botRuns(provider) || /^acp\.[\w-]+$/.test(provider);
/** The same of a tool as it was found on this computer: one whose copy can't hold such a chat (supports.bots) isn't offered, nor an agent you added that doesn't say it can. */
export const runsBots = (p: Pick<ProviderInfo, "id"> & Partial<Pick<ProviderInfo, "supports">>) => (botRuns(p.id) ? p.supports?.bots !== false : mayRunBots(p.id) && p.supports?.bots === true);
/** What a bot can run on, for a sentence that says so. */
export const BOT_RUNS_ON = "Claude Code, Codex, OpenCode, Antigravity CLI, Liner Code Cli or an API endpoint of yours";

/** A project of the person's own, as the lists, pickers and tools mean it: not a design on its own, not a bot's home, not the Demo's stand-in. */
export const isOwnProject = (p: Pick<Project, "kind" | "demoFor" | "imported">) => !p.kind && !p.demoFor && !p.imported;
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
/** How many messages may go between bots' own chats before they stop and ask you, as Settings › Bots offers it (BotDefaults.pauseAfter). There is always a stop. */
export const BETWEEN_CHOICES = [10, 20, 40] as const;
export const betweenMax = (d: Pick<BotDefaults, "pauseAfter"> | undefined) => d?.pauseAfter ?? GROUP_BETWEEN_MAX;
/** Whether one bot may write to another by itself, as Settings › Bots says. An answer to a message isn't one: it goes back whatever this says. */
export const mayMessage = (d: Pick<BotDefaults, "message"> | undefined, from: Pick<Bot, "main">, to: Pick<Bot, "main">) => d?.message !== "none" && (d?.message !== "main" || Boolean(from.main || to.main));
/** Whether a bot may suggest new ones (Bot.suggests). */
export const maySuggest = (b: Pick<Bot, "main" | "suggests">) => b.suggests ?? Boolean(b.main);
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
  /** The group it was asked in; none for a message from one bot's own chat to another's (`origin`). */
  groupId?: string;
  /**
    A direct message (bot_message): the bot whose chat the person writes in where this chain began, which every ask of the chain
    carries on. The hand-ons and the messages between bots are counted there (BotTalk), whichever chats the chain passes through.
  */
  origin?: string;
  /** The chain began in a turn a bot woke for by itself (contracts/src/wakes.ts): it stays inside the weekly caps and the plan's last tenth, as that turn does. */
  woke?: true;
  /** A direct message whose asked bot started work for it: its turn that hears how the work ended is going, and that turn's words are the answer. */
  working?: true;
  /** Turns that heard its answer, or its work, and failed: it is given once more, and then the message that waits on it is dropped. */
  fails?: number;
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

/**
  One bot as another one of yours words it (bot_make): in that bot's own words, or from a ready-made role (`role`, bot-roles.ts),
  whose job stands in it and whose skills and routine come along as from New bot. A `botproposal` card from before holds them too.
*/
export type BotDraft = { name: string; job: string; face: BotFace; agent: string; effort?: string; limit: BotLimit; role?: string };
/** The most bots one turn of a bot makes. */
export const BOT_DRAFTS_MAX = 4;
/** What your main bot is called until you say. */
export const MAIN_NAME = "Your bot";
/** Your main bot, if there is one: a deleted bot is none. */
export const mainBot = <B extends Pick<Bot, "main" | "retired">>(bots: readonly B[]): B | undefined => bots.find((b) => b.main && !b.retired);

/**
  Whether a bot hasn't said hello yet: nothing is in its chat, or only a hello that failed, was stopped or ran out of usage before a
  word. Its Wake it up shows then, and only then (bots.hello): a chat with a word of yours, a question, work or a wake in it has begun.
*/
export const neverSpoke = (items: readonly Item[]) =>
  items.every((x) => (x.kind === "turn" ? (x.status === "error" || x.status === "stopped" || ranOut(items, x.turn)) && !x.wake : !["user", "question", "work", "result", "botproposal", "botmake", "botfolders", "routineoffer", "botwait", "skilloffer", "tooloffer"].includes(x.kind)));
/** Whether a turn met its tool's usage limit before it said a word: its mark reads done, and the limit's row stands beside it. */
export const ranOut = (items: readonly Item[], turn: number) => items.some((x) => x.kind === "limit" && x.turn === turn) && !items.some((x) => x.kind === "text" && x.turn === turn && x.text.trim());
/** A hello that failed or ran out of usage this many times isn't tried again by itself, whatever starts the engine or looks at the tools. */
export const HELLO_TRIES = 3;
/** Whether a bot that never spoke has had its tries; a hello that was stopped is none. */
export const helloSpent = (items: readonly Item[]) => items.filter((x) => x.kind === "turn" && x.status !== "stopped").length >= HELLO_TRIES;
/* Bots working together from their own chats: direct messages (BotAsk with `origin`) and a plan in the lead's own chat. */

/** One row of a plan in a bot's own chat: whose it is, the work it gets at Start, and the row whose work it waits for (as GroupRow.after). */
export type PlanRow = {
  who: "bot" | "helper";
  /** The bot whose row it is, when `who` is "bot". */
  botId?: string;
  title: string;
  brief: string;
  after?: string;
  /** Left out by the person (the x on the card); nothing starts for it. */
  out?: true;
  /** Left out because the row it waits for was (that row's rowKey): it comes back with that row, or by itself when the person says so. */
  outWith?: string;
};
/**
  A plan a bot made in its own chat (bot_plan): who does what, in one of the person's projects. Nothing starts before the person's
  Start. `state`: `asking` (it waits for Start), `later` (the person pressed Not now: Start still works), `started`, `replaced`
  (the bot made another before it was started, or it can't start any more).
*/
export type BotPlan = {
  id: string;
  /** The bot that made it and leads: its chat holds the card, and the results come back there. */
  botId: string;
  projectId: string;
  rows: PlanRow[];
  state: "asking" | "later" | "started" | "replaced";
  at: number;
  started?: number;
  /** When all its work had ended; unset again while Try again has new work going. */
  ended?: number;
  /** The person was told that its work had all ended: once, also across a restart. */
  told?: number;
  /** When what was left of it stopped going on without the person (it waits for work that failed, or is out of plan): what is done can be landed since. Unset again as a press gives it new work. */
  stood?: number;
  /** The project had no commits as it was started, so its work goes in the folder itself: the person saw that before Start. */
  inFolder?: true;
  /** The lead was told, with its next turn, that the person started it (or said not now). */
  heard?: true;
  updatedAt: number;
};
/**
  What went between bots in chains that began in one bot's chat, since the person last wrote there or pressed Start on a plan, or a
  routine's run began with nothing still going between them. At betweenMax, or when the person presses Stop, it holds: nothing of those chains or of that bot's plans starts until Go on.
*/
export type BotTalk = { botId: string; between: number; heldBy?: "you" | "count"; /** Held by the count: the most there was then. Several can come back at once, so `between` may be past it. */ most?: number };
/** The number a chat held by the count says it stopped at. */
export const stoppedAt = (t: Pick<BotTalk, "between" | "most">) => t.most ?? t.between;
