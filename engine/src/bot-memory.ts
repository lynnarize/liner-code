/*
  A bot's own memory: a short list of lines it keeps across its chat and its work, in Liner Code's own folder
  (<home>/bots/<id>/memory.json), never in a folder it works in, so nothing it runs can rewrite it. Every change is kept as
  a change (the last 50), so the person sees it and can take it back. A line is one sentence of 300 characters at most; the
  same words are kept once; at 60 lines the next is refused in words, as nothing is dropped without the person knowing; and
  words that hold a key or a password are refused, as the memory is told to the model on every turn.
*/
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { BotMemory, BotMemoryChange } from "../../contracts/src/index.ts";
import { maskLine, secretsIn } from "./security-checks.ts";
import { uid, writeAtomic } from "./store.ts";
import { plainWords } from "./plain-words.ts";

/** The most lines a bot keeps, and the longest a line may be. */
export const BOT_MEMORY_MAX = 60;
export const BOT_LINE_MAX = 300;
/** How many changes are kept to take back. */
const CHANGES_KEPT = 50;

type Saved = { lines: BotMemory[]; changes: BotMemoryChange[] };

/** A bot's own folder in Liner Code's, with its memory; its chat works in `home` inside it, an empty folder. */
export const botDir = (home: string, botId: string) => join(home, "bots", botId.replace(/[^\w-]/g, "_"));
export const botHome = (home: string, botId: string) => join(botDir(home, botId), "home");
const fileOf = (home: string, botId: string) => join(botDir(home, botId), "memory.json");

/** What the bot remembers, oldest first, and the changes made to it, newest last. A file that doesn't read is no memory, not an error. */
export function botMemory(home: string, botId: string): Saved {
  const file = fileOf(home, botId);
  if (!existsSync(file)) return { lines: [], changes: [] };
  try {
    const s = JSON.parse(readFileSync(file, "utf8")) as Partial<Saved>;
    return { lines: Array.isArray(s.lines) ? s.lines : [], changes: Array.isArray(s.changes) ? s.changes : [] };
  } catch {
    return { lines: [], changes: [] };
  }
}

/** A bot's memory file as it is, its changes included, for a move to another computer (bot-move.ts): nothing when it has none. */
export function rawBotMemory(home: string, botId: string): unknown {
  const file = fileOf(home, botId);
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

/** A memory file that came with a bot from another computer, written as it was, its changes kept so Undo still works. Only lines and changes are kept of it. */
export function putRawBotMemory(home: string, botId: string, raw: unknown) {
  const s = (raw && typeof raw === "object" ? raw : {}) as Partial<Saved>;
  save(home, botId, { lines: Array.isArray(s.lines) ? s.lines : [], changes: Array.isArray(s.changes) ? s.changes : [] });
}

function save(home: string, botId: string, s: Saved) {
  mkdirSync(botDir(home, botId), { recursive: true });
  // Whole or not at all: half a memory would tell the bot half of what it knew.
  writeAtomic(fileOf(home, botId), JSON.stringify({ lines: s.lines, changes: s.changes.slice(-CHANGES_KEPT) }));
}

/**
  Words that tell a key, a token or a password: a value of a known shape, or one named so ("the password is hunter2"). A named
  one is told by a value with a digit or a sign in it, so "the token is valid for an hour" is a fact and not a secret.
*/
const NAMED_SECRET = /\b(?:password|passwd|passcode|passphrase|pin|api[ _-]?key|secret(?:[ _-]?key)?|access[ _-]?(?:key|token)|auth[ _-]?token|token|private[ _-]?key)\b\s*(?:is|was|=|:)\s*["'`]?(?=\S*[\d_\-!@#$%^&*+/=])\S{4,}/i;
/**
  How much of a long text is looked at in one go, and how much of it again with the next piece. The patterns' time grows with the
  square of a line made to slow them ("secretsecret…"), so a long one is read in pieces, each no longer than this, and the whole
  takes time in step with its length. A key begins and is known within the part two pieces share.
*/
const LOOK = 600;
const SHARED = 200;
const secretIn = (text: string) => secretsIn(text).length > 0 || maskLine(text) !== text || NAMED_SECRET.test(text);
export const holdsSecret = (text: string) => {
  // Nothing shorter says both that it is a secret and what it is ("pin=1234").
  if (text.length < 8) return false;
  if (text.length <= LOOK) return secretIn(text);
  for (let i = 0; ; i += LOOK - SHARED) {
    if (secretIn(text.slice(i, i + LOOK))) return true;
    if (i + LOOK >= text.length) return false;
  }
};

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A line as it is kept, or why it can't be, in words the bot can act on. */
export function checkBotLine(raw: string): string {
  const text = plainWords(raw).replace(/\s+/g, " ").trim();
  if (!text) throw new Error("Say what to remember in one sentence.");
  if (text.length > BOT_LINE_MAX) throw new Error(`That is too long to remember: keep it to one sentence under ${BOT_LINE_MAX} characters.`);
  if (holdsSecret(text)) throw new Error("That holds a key or a password. Never remember those.");
  return text;
}

/**
  Keeps a line. `added` false with no line: the same words are kept already. Refused (thrown, in words the bot can act on) when
  it is empty, holds a secret, or the memory is full.
*/
export function addBotLine(home: string, botId: string, l: { text: string; by: BotMemory["by"]; from?: string }, who: BotMemoryChange["who"]): { added: boolean; line?: BotMemory; change?: BotMemoryChange } {
  const text = checkBotLine(l.text);
  const s = botMemory(home, botId);
  if (s.lines.some((x) => same(x.text, text))) return { added: false };
  if (s.lines.length >= BOT_MEMORY_MAX) throw new Error(`Your memory is full (${BOT_MEMORY_MAX} lines). Forget one first, or ask the person which to forget.`);
  const line: BotMemory = { id: uid("mem"), text, at: Date.now(), by: l.by, ...(l.from ? { from: l.from } : {}) };
  const change: BotMemoryChange = { id: uid("mch"), at: line.at, op: "add", line, who };
  save(home, botId, { lines: [...s.lines, line], changes: [...s.changes, change] });
  return { added: true, line, change };
}

/** Takes a line out by its id. Throws when there is no such line. */
export function forgetBotLine(home: string, botId: string, lineId: string, who: BotMemoryChange["who"]): BotMemoryChange {
  const s = botMemory(home, botId);
  const line = s.lines.find((x) => x.id === lineId);
  if (!line) throw new Error("There is no such line in its memory.");
  const change: BotMemoryChange = { id: uid("mch"), at: Date.now(), op: "forget", line, who };
  save(home, botId, { lines: s.lines.filter((x) => x.id !== lineId), changes: [...s.changes, change] });
  return change;
}

/**
  The whole memory as the person wrote it, a line each (its page's file view): a line there already keeps its place in time and
  where it came from, a new or reworded one is theirs. The save is one change that holds the lines as they were, so its Undo puts
  every one of them back however many went. All of it is checked before any of it is kept. `had`: the lines the editor opened with; when the bot
  remembered or forgot meanwhile, nothing is written over it.
*/
export function rewriteBotMemory(home: string, botId: string, texts: string[], had: string[]): Saved {
  const s = botMemory(home, botId);
  if (had.length !== s.lines.length || s.lines.some((l) => !had.includes(l.id))) throw new Error("Its memory changed while you were editing it. Close the file and open it again: nothing was saved.");
  const want: string[] = [];
  for (const raw of texts) {
    // A line as it is kept already stays as it is, whatever it starts with or holds: only what the person wrote is made to fit.
    const text = s.lines.some((l) => l.text === raw) ? raw : plainWords(raw).replace(/\s+/g, " ").trim();
    if (!text || want.some((x) => same(x, text))) continue;
    if (text.length > BOT_LINE_MAX) throw new Error(`“${text.slice(0, 40)}…” is too long: a line is ${BOT_LINE_MAX} characters at most.`);
    if (holdsSecret(text)) throw new Error("One line holds a key or a password. A bot never remembers those.");
    want.push(text);
  }
  if (want.length > BOT_MEMORY_MAX) throw new Error(`That is ${want.length} lines: a bot keeps ${BOT_MEMORY_MAX} at most.`);
  const at = Date.now();
  const lines = want.map((text): BotMemory => s.lines.find((l) => l.text === text) ?? { id: uid("mem"), text, at, by: "you" });
  if (lines.length === s.lines.length && lines.every((l, i) => l === s.lines[i])) return s;
  const change: BotMemoryChange = { id: uid("mch"), at, op: "save", before: s.lines, after: lines.map((l) => l.id), who: "you" };
  const next = { lines, changes: [...s.changes, change] };
  save(home, botId, next);
  return { lines, changes: next.changes.slice(-CHANGES_KEPT) };
}

/**
  Takes a change back: a line added goes, a line forgotten comes back where it was in time. Once only. Taking back a
  forgetting is refused when the memory is full, as adding is; a line whose same words came back meanwhile isn't put twice.
*/
export function undoBotChange(home: string, botId: string, changeId: string): Saved {
  const s = botMemory(home, botId);
  const c = s.changes.find((x) => x.id === changeId);
  if (!c) throw new Error("That change is too old to take back.");
  if (c.undone) return s;
  let lines = s.lines;
  if (c.op === "save") {
    // All of its lines as they were, and what it kept since the save beside them.
    const since = lines.filter((l) => !c.after.includes(l.id) && !c.before.some((b) => b.id === l.id || same(b.text, l.text)));
    if (c.before.length + since.length > BOT_MEMORY_MAX) throw new Error(`That would be more than ${BOT_MEMORY_MAX} lines. Forget one first.`);
    lines = [...c.before, ...since];
  } else if (c.op === "add") lines = lines.filter((x) => x.id !== c.line.id);
  else if (!lines.some((x) => x.id === c.line.id || same(x.text, c.line.text))) {
    if (lines.length >= BOT_MEMORY_MAX) throw new Error(`Its memory is full (${BOT_MEMORY_MAX} lines). Forget one first.`);
    lines = [...lines, c.line].sort((a, b) => a.at - b.at);
  }
  const next = { lines, changes: s.changes.map((x) => (x.id === changeId ? { ...x, undone: true } : x)) };
  save(home, botId, next);
  return next;
}
