/*
  Your server: a Linux machine you reach over SSH where bots live day and night, so they carry on with the Mac closed.

  The server runs the whole engine in a server mode (LINER_SERVER=1, its home ~/.liner-server), as your own user, as a systemd user
  service. It listens on 127.0.0.1 as every engine does and on a Unix socket in a 0700 folder there; this Mac reaches that socket
  through `ssh -N -L <socket here>:<socket there>`, socket to socket, so no TCP port is open on either end. The window sees the
  server through the Mac's engine (`/remote/<server id>/…`), which puts the server's token in place of the Mac's: the page never
  holds the server's token.

  One engine owns a bot. Moving bots between the Mac and a server is a move with an id (MoveState), the source frozen first
  (Bot.lives), so a bot is never awake on both. Sign-ins on the server are the person's own, made there.
*/
import type { Endpoint, Item, Project, Thread } from "./index.ts";
import type { SkillDraft } from "./bot-kit.ts";
import type { Bot, BotAsk, BotFace, BotGroup, BotLimit, BotPlan, BotTask } from "./bots.ts";
import type { ComputerTool, SshProblemKind } from "./computers.ts";
import type { BotTelegram } from "./telegram.ts";
import type { AppAskItem, AppChanges, AppOfferItem } from "./apps.ts";
import type { BotRoutine, WakeRun, WakeWhen } from "./wakes.ts";

/** The server engine's home under the person's home there, and the folder of the socket the tunnel reaches (0700). */
export const SERVER_HOME = ".liner-server";
export const SERVER_SOCKET = ".liner-server/run/engine.sock";
/** Where a server clones the projects bots work in, under the person's home there. */
export const SERVER_PROJECTS = "Liner Projects";
/** The longest a server engine waits for running bot turns before it quits on SIGTERM (the wake edge is 20 minutes). */
export const SERVER_DRAIN_MS = 25 * 60_000;
/** How much of the wake log goes along with a move. */
export const MOVE_RUNS_DAYS = 30;
/** The most a move's chats and memory may hold: the bundle goes in one call, and an engine takes a call's body up to 64 MiB. */
export const MOVE_BUNDLE_MAX = 48_000_000;

/** How often the Mac copies a bot that lives on a server and changed, how soon one that failed is tried again by itself, and how many copies of each it keeps. */
export const BACKUP_EVERY_MS = 24 * 3_600_000;
export const BACKUP_RETRY_MS = 3_600_000;
export const BACKUPS_KEPT = 3;

/** The steps of adding a server, in the order the pop-up lists them. */
export const SERVER_STEPS = ["reach", "node", "send", "install", "start", "link"] as const;
export type ServerStepKey = (typeof SERVER_STEPS)[number];
/** One step as the pop-up draws it: `fact` is the short grey note at its end once done ("Debian 13 · x86_64 · 7.6 GB"). */
export type ServerStep = { key: ServerStepKey; state: "waiting" | "working" | "done" | "failed"; fact?: string };
/**
  Why adding or updating a server stopped. The SSH kinds read as for environments (computers.ts SshProblemKind: host-key, key,
  unreachable, node, platform, other); `package`: this Liner Code carries no server package; `service`: the service didn't start
  (`message` holds systemd's last line); `linger`: systemd would stop the service when you log out, and `command` is the line to
  run once there (`loginctl enable-linger`), which needs your password there.
*/
export type ServerProblemKind = SshProblemKind | "service" | "linger";
export type ServerProblem = { kind: ServerProblemKind; message: string; command?: string };
/** One run of adding (or updating) a server. It ends with `serverId` or `problem`; kept a few minutes after it ends. */
export type ServerRun = { id: string; target: string; update?: boolean; steps: ServerStep[]; serverId?: string; problem?: ServerProblem };

/** A server in the Mac's list. Its token is in a 0600 file in the Mac's home, never here. */
export type BotServer = {
  id: string;
  /** Its name in the app: the SSH alias ("harbor"). */
  name: string;
  /** What ssh is given: the alias or user@host. */
  target: string;
  /** The server's home, as `echo $HOME` said there, for the tunnel's far end. */
  home: string;
  /** The Liner Code version installed there. */
  version?: string;
  addedAt: number;
  /** The last facts read through the tunnel, and when: Where bots live shows them while the server can't be reached. */
  facts?: ServerFacts;
  factsAt?: number;
  /** Its bots as last read, so those made there keep their rows in the Bots list while it can't be reached: what they do is as old as this. */
  bots?: ServerBot[];
  /** Bots this Mac holds awake that run there as well, as the server last listed them (BotTwice): each one's row here says so. */
  twice?: BotTwice[];
  /**
    Which of the person's API endpoints its bots may use, whether OpenCode Go is on for them and whether the keys are kept there, for a server
    that is no computer for sessions too. One that is both has one set of switches, its Computer's (computers.ts), and these are unset.
  */
  mayUse?: ServerMayUse;
  /**
    Whether the person said themselves if the keys are kept there (ServerMayUse.keepKeys): true once they did, false where a move or a bot made there
    switched the first of them on and nobody asked. Unset: never a key there, or from before this was written down, and then a switch that is off counts as theirs.
  */
  keepChosen?: boolean;
  /** When the person was told that their bots go to live there, with their chats and the keys they think with (contracts/src/always-on.ts): as they added it, or by their press. Unset: none goes by itself. */
  told?: number;
};
/** See BotServer.mayUse. Nothing of the person's goes to a server until they switch it on. */
export type ServerMayUse = { endpoints: string[]; opencodeGo: boolean; keepKeys: boolean; /** Liner Code Cli is installed there (Computer.linerCli). */ linerCli?: boolean };
/**
  What this Mac gives a server for its bots (server.setModels): the endpoints it may use and only their keys, named as runtime.keys names them,
  and the Go key as GO_KEY names it. Sent whole as the tunnel comes up and as anything of it changes: what isn't in it is taken away there.
*/
export type ServerModels = { endpoints: Endpoint[]; keys: Record<string, string>; opencodeGo: boolean; keepKeys: boolean; /** See ServerMayUse.linerCli. */ linerCli?: boolean };
/**
  A bot awake on both computers. `old`: the server's copy has an ownership number no higher than this Mac's, as when that computer was
  put back from a backup; it is told to freeze it (move.freeze) and is asked again until it has. `newer`: the server's is higher, so
  this Mac's may be the old one (its own home put back), and nothing is frozen by itself.
*/
export type BotTwice = { id: string; kind: "old" | "newer" };
/** How the tunnel to a server stands right now. `error` is one plain sentence while it isn't connected. */
export type ServerLink = {
  state: "connected" | "connecting" | "offline";
  error?: string;
  /** Down on purpose: an Instabox computer (instabox.ts) that is asleep, or that nothing uses now. It comes up as it is used. */
  resting?: true;
};

/** One agent tool as the server sees it: installed, and signed in there by the person (`undefined`: couldn't tell). `key`: it has an API key the person gave this server for it (server.setKey). */
export type ServerTool = { id: "claude" | "codex"; label: string; installed: boolean; signedIn?: boolean; version?: string; key?: true };
/** The API keys a server can be given, each for one tool there, and the longest one it takes. */
export const SERVER_KEYS = { claude: "anthropic", codex: "openai" } as const;
export const SERVER_KEY_MAX = 500;
/** What a server engine says about itself (server.facts): for the server's card in Where bots live. */
export type ServerFacts = {
  /** Its hostname. */
  host: string;
  os: string;
  arch: string;
  /** Seconds since the machine started. */
  uptime: number;
  /** Bytes. */
  memTotal: number;
  memFree: number;
  version: string;
  /** The engine's time zone (IANA), the Mac's when it was installed. */
  zone: string;
  tools: ServerTool[];
  /** Bots that live there, and how many have a turn running now. */
  bots: number;
  busy: number;
  /** Of those, the turns that really run: one that waits for the person's answer doesn't. Unset: an older engine. */
  running?: number;
  /** It takes a bot's skills and files with a move (MoveBundle.kit). Unset: an older engine, which would drop them. */
  kit?: true;
  /**
    How many bots its memory holds at work at once, worked out there from what is free now with the ones at work given back (a GiB
    kept for the system, a GiB for each). Unset: an older engine, or one that can't tell, and then the app says it isn't known.
  */
  room?: number;
  /** It takes an API key of its own (server.setKey). Unset: an older engine. */
  takesKeys?: true;
  /** What its bots can run on through OpenCode there: Go and the endpoints this Mac lets it use, each with why it can't run now. Unset: an older engine, which runs bots on Claude Code and Codex alone. */
  models?: ComputerTool[];
  /** It takes sessions that go on there while the Mac sleeps (contracts/src/trips.ts). Unset: an older engine. */
  trips?: true;
  /** It quits as soon as no bot turn runs (server.restartWhenIdle). */
  restarting?: boolean;
  /** When a routine of a bot there is next due, for a computer that sleeps meanwhile (instabox.ts); a check, which only looks, isn't counted. Unset: none, or an older engine. */
  nextWake?: number;
};
/** What a bot on a server is doing, for its row in the Mac's Bots list: the app turns it into words. */
export type ServerBotNow = "idle" | "working" | "needs" | "waking" | "paused";
/**
  `epoch` is the server's Bot.epoch: the Mac leaves out a bot it holds live with a number as high. `threadId` is its chat there, `at`
  when that last changed and `unread` that it wrote something the person hasn't looked at; an older engine says none of the three.
*/
export type ServerBot = { id: string; name: string; face: BotFace; now: ServerBotNow; groupIds: string[]; epoch?: number; threadId?: string; at?: number; unread?: true };

/**
  Where a bot went, on the engine it left: set from the moment a move freezes it (`leaving`) and kept once the other side has it
  (`gone`). On the engine a move brings it to, it is `arriving` from the adopt until the move's last step (move.live), and `on` and
  `name` are where it comes from: a target that never hears the end of the move runs nothing for it. A bot with `lives` starts no
  turn, wake or check and takes no message or change; its row opens where it lives. `on` is the server's id on the Mac, "mac" on a
  server; `name` is "harbor" or "this Mac".
*/
export type BotLives = { on: string; name: string; state: "leaving" | "arriving" | "gone"; moveId: string; at: number };

/**
  One move as the Mac keeps it, saved before each step. `dir`: "to" the server or "from" it, back to this Mac. Steps: `prepare`
  (the target finds or clones the projects; nothing frozen yet), `freeze` (the source froze the bots and gave the bundle), `adopt`
  (the target took it, arriving), `confirm` (the source marked them gone), `live` (the target wakes them), then `done`. `stuck`: a
  step's answer never came; Try again repeats it with the same id, Keep it here asks the target first. `failed`: stopped before
  anything froze, or undone. `forced`: the person took it back without the server, with a higher Bot.epoch; that server hears
  move.disown before anything else the next time it answers.
*/
export type MoveStep = "prepare" | "freeze" | "adopt" | "confirm" | "live" | "done" | "stuck" | "failed" | "forced";
export type MoveState = {
  id: string;
  serverId: string;
  dir: "to" | "from";
  /** The bot the person pressed Move on, and everything that goes with it. */
  botId: string;
  botIds: string[];
  groupIds: string[];
  /** Their names and faces as the move began, for the lists that show it: a bot this engine never held has no other record here. */
  bots?: MovePlan["bots"];
  step: MoveStep;
  /** The step that was going when it stuck or failed. */
  at?: MoveStep;
  /** It stuck because no answer came, rather than on a refusal in words (`error`). */
  unanswered?: true;
  /** Always on made it (contracts/src/always-on.ts), not the person's press on Move. */
  byItself?: true;
  /** Keep it here was pressed and the source is told so, but its answer hasn't come: from here on Try again and a restart finish that, never the move. */
  keeping?: true;
  /** The engine keeps the bots where they were by itself (`keeping` with nobody's press on Keep it here), as the target said that it doesn't have them. */
  undoing?: true;
  /** Keep it here was pressed while the other computer couldn't be asked whether it took the bots: the move never goes on by itself as that computer answers again, and is kept then if it says that it doesn't have them. */
  keepAsked?: true;
  /** It ended as the person kept them where they were, so nothing offers it again. */
  kept?: true;
  error?: string;
  /** Source project id → target project id, once prepared. */
  projects?: Record<string, string>;
  /** What the target said it takes beside the bundle, before anything froze (MoveTakes): it is handed over right before `confirm`, and a move without it leaves that where it was. */
  along?: MoveTakes;
  createdAt: number;
  updatedAt: number;
};

/** A project the moving bots work in, as the move sees it: the target needs a folder of the same repository. */
/**
  `ticked`: only a project the person lets a bot work in (Bot.folders), which nothing that moves needs: the target looks for its
  own folder of the same repository, and neither clones it nor stops the move when there is none.
*/
export type MoveProject = { projectId: string; name: string; origin?: string; branch?: string; problem?: string; ticked?: true };
/**
  What a move would take (servers.planMove), for the Move pop-up: the bots and groups that go together (a group lives on one
  computer), the projects (each needs a remote), the waits that end, the work sessions that stay, and whether it can go now.
*/
export type MovePlan = {
  botIds: string[];
  groupIds: string[];
  bots: { id: string; name: string; face: BotFace }[];
  groups: { id: string; name: string }[];
  projects: MoveProject[];
  waits: { id: string; botId: string; title: string }[];
  routines: number;
  /** Each check routine's command: on the other side it comes in switched off until the person turns it on there. */
  checks?: { id: string; title: string; command: string[] }[];
  /** Work sessions that stay where they are. */
  sessions: number;
  /** One of the bots has skills or files; `kitStays`: the other side's engine is too old to take them, so they stay on this one. */
  kit?: true;
  kitStays?: true;
  /**
    What the bots use that stays on the computer they leave, all by name: `telegram`, the bots that answer customers there through a
    Telegram bot; `apps`, the apps they may use through the person's account; `connections`, the add-ons their work gets, which is every one
    the person connected and didn't switch off for them. `used`: those of `connections` that they, or work they started, really called in the
    last 30 days. Only `telegram`, `apps` and `used` are something a bot would miss, and keep it from going by itself.
  */
  stays?: { telegram?: string[]; apps?: string[]; connections?: string[]; used?: string[] };
  /** Bots whose tool is on the server and not signed in there: they move, and start once the person signs in there. */
  signIn?: { bot: string; tool: string }[];
  /** The keys of this Mac's that the bots think with and the server hasn't been given yet, by name ("Fireworks", "OpenCode Go"): said before the press, which switches them on for it. */
  gives?: string[];
  /** Each bot whole, when it was asked for (`parts`) and the engine it lives on can say it. */
  parts?: MoveParts[];
  can: boolean;
  why?: string;
  /** What `why` says passes by itself (a turn, a wait, a due routine): asked again a little later, it may go. */
  passes?: true;
  /** Why what `stays` names can't go along, in one sentence: the engine that drives the move says it (engine/src/move-along.ts), with what would mend it. */
  staysWhy?: string;
  /** Of `stays`, what can go along in calls of its own, if the other side takes it. Only between the engines: the one that drives the move asks for it, and takes it off before the window gets the plan. */
  along?: MoveAlong;
};
/**
  What a bot uses that isn't in the bundle and can go along all the same, as the engine it leaves says it: each bot that answers customers through
  a Telegram bot, by that bot's number, and the apps, where the Composio account is opened by a key. `print`: of `salt` and that key, so an
  engine that has a key can tell whether it is this one, and one that has another learns nothing of it. `apart`: why something of `stays` can't, in one sentence.
*/
export type MoveAlong = { telegram?: { bot: string; name: string; /** Unset: it isn't connected now, and only the customers' chats kept from before go. */ tg?: number }[]; apps?: { names: string[]; salt: string; print: string }; apart?: string };
/** What the other side takes of it (move.takes): bots by id, and the apps, where it has no Composio account of its own yet (`new`: the key goes with them) or has this very one (`same`). `why`: why not, for what it doesn't. */
export type MoveTakes = { telegram: string[]; apps?: "new" | "same"; why?: string };
/**
  What goes beside the bundle (move.carry gives it, move.take takes it), some of it at a time: the token of a Telegram bot, its customers' chats
  as they are kept there and the cards that show their words, and the key and rules of the apps. It passes through the Mac's engine from one side to
  the other and is written by neither of them but where each keeps such a thing. `after`: the item a card stands behind in the bot's chat.
*/
export type MoveCarry = {
  chats?: { bot: string; list: unknown[] };
  telegram?: { bot: string; /** The three of one that is connected; of one that was, `link` alone. */ token?: string; link?: unknown; is?: Omit<BotTelegram, "trouble" | "phoneTrouble">; /** Every customer whose chat went before. */ customers: string[]; cards: MoveCard[] }[];
  apps?: { key?: string; apps: { slug: string; name: string; changes: AppChanges; bots: string[]; at?: string[]; trouble?: "signin" }[]; cards: { bot: string; kept: unknown[]; items: (Item & (AppAskItem | AppOfferItem))[] }[] };
  /** What to ask for next; unset on the last. */
  next?: string;
};
export type MoveCard = { after?: string; item: Item };
/** What the target has of it now, for the source to let go of (move.gone). */
export type MoveTook = { telegram?: string[]; apps?: true };

/** One bot as Import bots shows it before it moves here from a server: all of its words, so nothing comes unseen. Its files by name only. */
export type MoveParts = {
  id: string;
  agent: string;
  job: string;
  limit: BotLimit;
  talk?: "detailed";
  quick?: string[];
  skills: SkillDraft[];
  memory: string[];
  routines: { title: string; what: string; when: WakeWhen; on: boolean }[];
  files: { name: string; size: number }[];
};

/**
  What goes from one engine to the other in a move (move.out gives it, move.adopt takes it). `items` holds each moved thread's
  timeline as the source last had it; `memory` each bot's memory file as it is (bot-memory.ts), its history included; `work` the
  real projects the bots and groups use, by source id. Work sessions don't go: tasks keep their thread ids, which the target doesn't
  have, and read as "on <source>".
*/
export type MoveBundle = {
  v: 1;
  moveId: string;
  from: { name: string; zone: string };
  bots: Bot[];
  groups: BotGroup[];
  /** The bots' hidden homes (Project.kind "bot"). */
  homes: Project[];
  threads: Thread[];
  items: Record<string, Item[]>;
  memory: Record<string, unknown>;
  /** Each bot's skills and files (contracts/src/bot-kit.ts), taken only as its own page would take them. Unset from an engine that had none. */
  kit?: Record<string, unknown>;
  routines: BotRoutine[];
  runs: WakeRun[];
  asks: BotAsk[];
  tasks: BotTask[];
  /** The plans of the bots' own chats that go along (BotPlan): only those that need no bot that stays. */
  plans?: BotPlan[];
  work: MoveProject[];
};

/**
  A bot on a server as move.copy gives it for a backup on the Mac (engine/src/bot-backups.ts): what a move would take, read while the bot goes
  on working there, so nothing is frozen and nothing of it changes. `mark`: of what is in it, the same as long as nothing of the bot changed;
  the Mac sends the one it has, and gets `same` in place of the bundle. `chats`: it has customers on Telegram, whose chats come in calls of their own (BotCopyMore).
*/
export type BotCopy = { same: true; mark: string } | { same?: undefined; mark: string; bundle: MoveBundle; chats?: true };
/** The customers' chats beside it (move.copyChats), some at a time as MoveCarry has them, and on the last their cards and how the Telegram bot stood. Never its token. `next`: what to ask for after; unset on the last. */
export type BotCopyMore = Pick<MoveCarry, "chats" | "telegram" | "next">;

/**
  What this Mac has of one bot that lives on a server (servers.backups), for the window: never what is in it. `at`: when its newest copy that can
  be read was last known to be all of the bot, as a bot that didn't change isn't copied again; unset: there is none, and only the copy from before
  it moved is here, if it ever was (Bot.lives.at). `error`: why the last try came to nothing, in a sentence, and `errorAt` when; unset once one works.
*/
export type BotBackup = { serverId: string; botId: string; name: string; face: BotFace; at?: number; /** Its customers' chats are in it, and it needs its Telegram token again. */ telegram?: true; error?: string; errorAt?: number; /** It is being copied now. */ copying?: true };
