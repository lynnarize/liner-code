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
export const holdsSecret = (text: string) => secretsIn(text).length > 0 || maskLine(text) !== text || NAMED_SECRET.test(text);

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
  Keeps a line. `added` false with no line: the same words are kept already. Refused (thrown, in words the bot can act on) when
  it is empty, holds a secret, or the memory is full.
*/
export function addBotLine(home: string, botId: string, l: { text: string; by: BotMemory["by"]; from?: string }, who: BotMemoryChange["who"]): { added: boolean; line?: BotMemory; change?: BotMemoryChange } {
  const text = l.text.replace(/\s+/g, " ").trim();
  if (!text) throw new Error("Say what to remember in one sentence.");
  if (text.length > BOT_LINE_MAX) throw new Error(`That is too long to remember: keep it to one sentence under ${BOT_LINE_MAX} characters.`);
  if (holdsSecret(text)) throw new Error("That holds a key or a password. Never remember those.");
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
  Takes a change back: a line added goes, a line forgotten comes back where it was in time. Once only. Taking back a
  forgetting is refused when the memory is full, as adding is; a line whose same words came back meanwhile isn't put twice.
*/
export function undoBotChange(home: string, botId: string, changeId: string): Saved {
  const s = botMemory(home, botId);
  const c = s.changes.find((x) => x.id === changeId);
  if (!c) throw new Error("That change is too old to take back.");
  if (c.undone) return s;
  let lines = s.lines;
  if (c.op === "add") lines = lines.filter((x) => x.id !== c.line.id);
  else if (!lines.some((x) => x.id === c.line.id || same(x.text, c.line.text))) {
    if (lines.length >= BOT_MEMORY_MAX) throw new Error(`Its memory is full (${BOT_MEMORY_MAX} lines). Forget one first.`);
    lines = [...lines, c.line].sort((a, b) => a.at - b.at);
  }
  const next = { lines, changes: s.changes.map((x) => (x.id === changeId ? { ...x, undone: true } : x)) };
  save(home, botId, next);
  return next;
}
