/*
  What a bot is given besides its job and memory: skills (ways of working, each read only when a piece of work calls for it) and
  files; the file a copy of a bot is shared as; and what bringing bots in from elsewhere shows before anything is made. Engine:
  bot-kit.ts and the files beside it. The app: ui/src/app/bots/settings and ImportBots.tsx.

  A skill is instructions, so it is the person's: they wrote it, or they pressed Save on one whose whole text they were shown. A
  bot can only offer one. A bot file and an import are somebody else's words until the person has read them and pressed the button.
*/
import type { BotFace, BotLimit, BotMemory, BotMemoryChange } from "./bots.ts";
import type { AddonSecret, AddonServer } from "./index.ts";
import type { WakeWhen } from "./wakes.ts";

/** The words of a skill: its name, when it is for (one line, which the bot always knows) and what to do (read when needed). */
export type SkillDraft = { name: string; when: string; text: string };
/**
  What a bot asks to install (bot_install), as its card shows it. `line`: the whole command, or the address, as it is run or reached.
  `add`: an MCP server, which its sessions get as an add-on with this id and these keys; `has`: it is among your add-ons already, and this only gives it to more bots.
  `run`: an ordinary program, installed once for this computer.
*/
export type ToolDraft = { name: string; does?: string; line: string } & (
  | { add: { id: string; server: AddonServer; secrets?: AddonSecret[]; has?: true }; run?: undefined }
  | { run: { from: "npm" | "pypi"; package: string; version: string }; add?: undefined }
);
/** Who a skill's words came from: you wrote it, the bot offered it and you saved it, a role brought it, it came with an import, or it is a project's own or one of Liner Code's that you switched on. */
export type SkillBy = "you" | "bot" | "role" | "import" | "project" | "liner";
export type BotSkill = SkillDraft & {
  id: string;
  /** Off: the bot isn't told it has it. */
  on: boolean;
  by: SkillBy;
  /** How many times its words were saved: 1 as it was made. */
  v: number;
  /** Its words before the last save, for Undo; unset when there is nothing to go back to. */
  before?: SkillDraft & { by: SkillBy };
  /** The project's or Liner Code's skill it was copied from as you switched it on (FoundSkill.key), so that one is listed once. */
  src?: string;
  at: number;
};
/**
  A skill a bot could have that it doesn't: one that comes with Liner Code, or one a project it may work in keeps for its agents
  (.claude/skills, .codex/skills), only from a folder you trust. Switched on, its words as you were shown them become a skill of the
  bot's: a file that changes later changes nothing by itself. `print`: of those words, so a press takes what was on the screen or nothing.
*/
export type FoundSkill = SkillDraft & {
  key: string;
  by: "project" | "liner";
  /** The project's name, for one of a project's. */
  project?: string;
  print: string;
  /** Why it can't be switched on, in a sentence: it holds a key, or is too long. */
  no?: string;
  /** The bot has a copy already, by its id, and the file's words have changed since. */
  newer?: string;
};
/** `untrusted`: the projects that keep skills but whose folder you haven't trusted as it is now, so none of theirs is read. */
export type FoundSkills = { list: FoundSkill[]; untrusted: string[] };
export const SKILL_NAME_MAX = 60;
export const SKILL_WHEN_MAX = 200;
export const SKILL_TEXT_MAX = 8000;
/** The most skills a bot has, and the most one piece of work is given. */
export const BOT_SKILLS_MAX = 20;
export const WORK_SKILLS_MAX = 3;
/** Two skills of one name couldn't be told apart, by the bot or by the person: compared without capitals and extra spaces. */
export const skillKey = (name: string) => name.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

/** A file the person gave a bot, in the bot's own folder in Liner Code's. */
export type BotFile = { name: string; size: number; at: number; /** When the bot last read it in its chat, or its work last got a copy, and which of the two. */ read?: { at: number; by: "chat" | "work" } };
export const BOT_FILE_MAX = 10_000_000;
export const BOT_FILES_BYTES = 20_000_000;
export const BOT_FILES_MAX = 30;
export const BOT_FILE_NAME_MAX = 120;
/** The most files one piece of work is given. */
export const WORK_FILES_MAX = 5;

/** The most quick asks under a bot's message box, and the longest one. */
export const QUICK_MAX = 4;
export const QUICK_LEN = 80;

/**
  When a routine of a role, a bot file or an import runs. A check's own command is a program that would run on this computer, so
  none travels: only Liner Code's two (a build that fails, a pull request that opens) do, by name, and the engine that takes them
  in writes the command itself.
*/
export type KitWhen = Exclude<WakeWhen, { kind: "check" } | { kind: "once" }> | { kind: "event"; event: "build" | "pr"; minutes: number };
export type KitRoutine = { title: string; what: string; when: KitWhen };
/** The commands behind the two events. A bot offers them by name (bot-wake-tools.ts), so none is written wrong. */
export const EVENT_COMMANDS: Record<"build" | "pr", string[]> = {
  build: ["gh", "run", "list", "--status", "failure", "--limit", "1", "--json", "databaseId,displayTitle,url,createdAt"],
  pr: ["gh", "pr", "list", "--state", "open", "--limit", "1", "--json", "number,title,url,createdAt"],
};
/** And the one that waits for one pull request to merge or close: quiet while it is open, then it says which. */
export const mergeCommand = (n: number) => ["gh", "pr", "view", String(n), "--json", "number,title,state,url", "--jq", 'if .state == "OPEN" then {wakeAgent: false, number, title, state} else {number, title, state, url} end'];
export const eventOf = (command: readonly string[]) => (["build", "pr"] as const).find((k) => EVENT_COMMANDS[k].length === command.length && EVENT_COMMANDS[k].every((x, i) => x === command[i]));

/** Everything a bot is made of that may travel. */
export type BotParts = { name: string; face: BotFace; job: string; limit: BotLimit; talk?: "detailed"; quick?: string[]; skills: SkillDraft[]; routines: KitRoutine[] };
/** The bot file: what Share a copy writes and A bot file reads. `memory`, `files` and `notes` (what couldn't come) are only in one that Liner's export skill wrote in another app. */
export type BotFileDoc = { liner: "bots"; v: 1; from?: string; bots: (BotParts & { memory?: string[]; files?: string[]; notes?: string[] })[] };
/** The most bots one file holds. */
export const BOT_DOC_BOTS = 30;
/** The most memories one bot in a file has; those past what a bot keeps are left out, and said. */
export const BOT_MEMORY_DOC_MAX = 300;
/** What an import may be, at most: files read or in an archive, and bytes unpacked. */
export const IMPORT_FILES_MAX = 200;
export const IMPORT_BYTES_MAX = 20_000_000;
/** The longest one text of an import may be (a job, a memory file, a skill), and all of its words together, a bot file's included: past them reading stops, as each is looked through for keys. */
export const IMPORT_TEXT_MAX = 256_000;
export const IMPORT_WORDS_MAX = 1_000_000;
/** How much of the text files it brings is looked through for keys: a text past it stays behind. */
export const IMPORT_LOOK_MAX = 2_000_000;
export const BOT_ROUTINES_MAX = 12;

/** An app a bot is brought in from. */
export type ImportApp = "openbot" | "hermes" | "openclaw" | "grok" | "claude" | "file";
/** Where bots are read from: one app, or every app on this computer at once ("here"). */
export type ImportFrom = ImportApp | "here";
/** The apps whose bots are kept on this computer, in the order a review lists them. */
export const IMPORT_HERE = ["openbot", "hermes", "openclaw", "claude"] as const satisfies readonly ImportApp[];
/** What the person may leave out of a bot before it is made. Its name, face and job always come. */
export type ImportPart = "skills" | "memory" | "routines" | "files" | "chat" | "connections";
/** The most messages of a chat that come along, the newest, and the most characters of one bot's. */
export const IMPORT_CHAT_MAX = 1000;
export const IMPORT_CHAT_CHARS = 400_000;
/** The last conversation a bot had in the other app: the words of the two of you, and none of its steps. `last`: how it ended, to read. */
export type ImportChat = { title: string; at: number; messages: number; last: { who: "you" | "bot"; text: string }[] };
/** An MCP server a bot had. `reaches`: its address, or the whole command that would run here. `keys`: what to enter for it, by name. `have`: the add-on of yours that is the same one already. */
export type ImportConnection = { name: string; kind: "http" | "stdio"; reaches: string; keys: string[]; have?: string };
/** One bot as it would come in, whole, for the review: nothing is made before the person presses Import. */
export type ImportBot = BotParts & {
  key: number;
  app: ImportApp;
  /** How many of its skills, the first ones, hold what didn't fit in its job: those come with the job, whatever is left out. */
  ofJob?: number;
  chat?: ImportChat;
  connections?: ImportConnection[];
  /** The name it had, when a bot of yours has it already and it comes under another. */
  was?: string;
  memory: string[];
  /** Its files. `look`: a text you can open and read before you say yes (bots.importFile), or one Liner can't look inside. */
  files: { name: string; size: number; look: "text" | "closed" }[];
  /** What the file itself says about this bot, in its writer's words: shown as said by the file, never as Liner's. */
  said: string[];
  /** Names of keys its words mention ("MARKET_API_KEY"). Their values never come along. */
  keys: string[];
  /** What of it can't come, or was changed to fit, each in a sentence of Liner's. */
  left: string[];
};
/** `id` names it for Import, which makes exactly what was shown. `where`: "~/.hermes on this Mac", a file's name. */
export type ImportReview = { id: string; from: ImportFrom; where: string; bots: ImportBot[]; left: string[] };
/** What was found without being asked for: how many bots, by the names of files and folders alone. OpenBot and OpenClaw say theirs only once they are read, so for them it is only whether there is anything. */
export type ImportFound = { hermes: number; claude: number; openbot: boolean; openclaw: boolean };
/** What another assistant remembers of the person, as lines a bot may keep, for them to read first. */
export type ImportMemory = { lines: string[]; left: string[] };
/**
  A bot that came in, what to look at before it works alone, each in a sentence of Liner's (none: nothing to check), and what the file said of it
  (ImportBot.said). `todo`: the part of `check` that waits for the person, counted, for one short line: no job, routines off, keys to add, connections that ask for a sign-in.
*/
export type ImportedBot = { id: string; name: string; face: BotFace; check: string[]; todo: { job: boolean; off: number; keys: number; signIns: number }; said: string[] };

/** One place in a bot's own chat or notes where words it looked for were said (bot_recall). `who`: "you", the bot, another bot's name, or what the line is. */
export type Recalled = { at: number; who: string; text: string };

type Memory = { lines: BotMemory[]; changes: BotMemoryChange[] };
/** The calls of a bot's own settings, New bot's role and import. All the person's presses: no agent tool reaches one. */
export type BotKitRpc = {
  "bots.skills": [{ id: string }, BotSkill[]];
  /** Makes a skill (`skill` unset) or saves new words over one, which can be undone once. `v`: the version the editor opened, so words saved meanwhile are never written over unseen. */
  "bots.saveSkill": [{ id: string; skill?: string; v?: number } & SkillDraft, BotSkill[]];
  "bots.setSkill": [{ id: string; skill: string; on: boolean }, BotSkill[]];
  "bots.undoSkill": [{ id: string; skill: string }, BotSkill[]];
  "bots.removeSkill": [{ id: string; skill: string }, BotSkill[]];
  /** A copy of a skill for another bot of yours, off there until you turn it on. */
  "bots.giveSkill": [{ id: string; skill: string; to: string }, null];
  /** Your answer on a bot's offer of a skill; `edited`: its words as you changed them first. */
  "bots.answerSkill": [{ threadId: string; item: string; yes: boolean; edited?: SkillDraft }, null];
  /** Your answer on a tool a bot asks to install: for that bot's work alone, for every bot's, or not now. The keys it takes are saved first (keys.set), never sent along here. */
  "bots.answerTool": [{ threadId: string; item: string; yes: boolean; who?: "one" | "all" }, null];
  /** The skills it could have from its projects and from Liner Code (FoundSkill). */
  "bots.foundSkills": [{ id: string }, FoundSkills];
  /** You switched one of those on: its words become a skill of the bot's, or take the place of the older copy it has. `print`: of the words you were shown. */
  "bots.takeSkill": [{ id: string; key: string; print: string }, BotSkill[]];
  /** What bot_recall finds for these words, for you to try; with none, only how many lines there are to look through. */
  "bots.lookUp": [{ id: string; words?: string }, { lines: number; found: Recalled[] }];
  /** Its memory as you wrote it, one line each; `had`: the ids of the lines the editor opened with. */
  "bots.saveMemory": [{ id: string; lines: string[]; had: string[] }, Memory];
  "bots.files": [{ id: string }, BotFile[]];
  /** `data`: the file as base64. The same name replaces the file. */
  "bots.addFile": [{ id: string; name: string; data: string }, BotFile[]];
  "bots.removeFile": [{ id: string; name: string }, BotFile[]];
  /** Its chat goes on from here knowing nothing said before; the messages stay to read. */
  "bots.freshChat": [{ id: string }, null];
  /** The copy as a file's name and words. `files`: the ones of its files you ticked, by name; with any, `data` is the file to save, an archive (base64) that holds the words and them. `out`: what was taken out of it (paths on this computer, your name) or to know about it, each in a sentence. */
  "bots.share": [{ id: string; skills: boolean; routines: boolean; files?: string[] }, { name: string; text: string; data?: string; out: string[] }];
  "bots.importFound": [Record<string, never>, ImportFound];
  /** Reads bots from elsewhere and shows them whole; nothing is made. `data` (base64) and `name`: a file you picked. */
  "bots.importRead": [{ from: ImportFrom; name?: string; data?: string }, ImportReview];
  /** The text of one of a review's files, for you to read before you say yes: its first part when it is long (`more`: the characters left out). */
  "bots.importFile": [{ id: string; bot: number; name: string }, { text: string; more: number }];
  /** Makes the bots picked from a review, on one model. `without`: the parts left out, by a bot's key. `zone`: the app's own, for their daily times. */
  "bots.importMake": [{ id: string; picks: number[]; agent: string; without?: Record<number, ImportPart[]>; zone?: string }, ImportedBot[]];
  /** Reads what ChatGPT or Claude remembers, from its pasted answer (`text`) or from Claude's export (`data`, base64). Nothing is kept. */
  "bots.importMemory": [{ text?: string; name?: string; data?: string }, ImportMemory];
  /** Gives a bot those lines, as from that app. One it knows already isn't added twice. */
  "bots.addMemory": [{ id: string; lines: string[]; from: "ChatGPT" | "Claude" }, { added: number; full: number }];
};

/** What a bot's settings change on it, beside bots.update's own fields. */
export type BotKitFields = { talk?: "short" | "detailed"; quick?: string[]; skillOffers?: boolean; remembers?: boolean; looksUp?: boolean; asksAboutYou?: boolean; suggests?: boolean; connectionsOff?: string[] };
