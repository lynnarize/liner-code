/*
  What a bot knows for its customers (contracts/src/telegram.ts): the files of its the person said are for them, and the answers the
  person gave. Which files those are is a list beside the files (<home>/bots/<id>/files-customers.json), never in one: a file can't
  say of itself who may read it. A file added to a bot that answers customers is for them from the start; any other stays the
  person's until they say otherwise.

  Everything here goes, whole, with each reply to every customer, so what holds a key is never among it, a file that isn't text is
  said to be closed rather than read badly, and past KNOWS_MAX whole files are left out, never half of one.
*/
import { mkdirSync } from "node:fs";
import { extname, join } from "node:path";
import type { BotAnswer, BotFile, BotKnowledge, CustomerSource, FileForCustomers, KnownFile } from "../../../contracts/src/index.ts";
import { ANSWER_A_MAX, ANSWER_Q_MAX, BOT_ANSWERS_MAX, KNOWS_MAX } from "../../../contracts/src/index.ts";
import { botFiles, checkFileName, readBotFile } from "../bot-files.ts";
import { botDir, holdsSecret, keptFile, readable } from "../bot-memory.ts";
import { plainWords, tidyWords } from "../plain-words.ts";
import { uid, writeAtomic } from "../store.ts";

const listFile = (home: string, botId: string) => join(botDir(home, botId), "files-customers.json");
const answersFile = (home: string, botId: string) => join(botDir(home, botId), "answers.json");

/* Which files are for customers. */

/** For whoever changes the list. One that isn't whole is put aside and starts empty, never read from an older copy: that could name a file closed to customers since. */
function markedToChange(home: string, botId: string): Set<string> {
  const all = keptFile(home, botId, "files-customers.json", false);
  return new Set(Array.isArray(all) ? all.filter((n): n is string => typeof n === "string") : []);
}
/** Not readable any more: nothing is for customers, which is the side to fail on. */
const forCustomers = (home: string, botId: string): Set<string> => readable(() => markedToChange(home, botId), new Set());
/** Says of one file whether it is for customers. The names of files gone since fall out with it, so a new file of an old name starts as any new one does. */
export function setForCustomers(home: string, botId: string, raw: unknown, on: boolean) {
  const name = checkFileName(raw);
  const have = botFiles(home, botId).map((f) => f.name);
  if (on && !have.includes(name)) throw new Error("There is no such file any more.");
  const list = [...markedToChange(home, botId)].filter((n) => n !== name && have.includes(n));
  mkdirSync(botDir(home, botId), { recursive: true });
  writeAtomic(listFile(home, botId), JSON.stringify(on ? [...list, name] : list));
}

/* A file's words. */

const TEXT = new Set([".txt", ".md", ".csv", ".tsv", ".json", ".html", ".xml", ".yaml"]);
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rp: "Rp", euro: "€", pound: "£", yen: "¥", copy: "©", reg: "®", ndash: "–", mdash: "—", hellip: "…", times: "×", deg: "°" };

/** A page as its reader sees it: no scripts, styles, comments or tags, and a line for each block. */
export function htmlWords(s: string): string {
  return s
    .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
    .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    .replace(/<\/(?:td|th)\s*>/gi, " | ")
    .replace(/<(?:br|hr)\b[^>]*>|<\/?(?:p|div|li|ul|ol|tr|table|h[1-6]|section|article|header|footer|main|blockquote|dd|dt)\b[^>]*>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (m, d?: string, x?: string, n?: string) => {
      const code = d ? Number(d) : x ? parseInt(x, 16) : undefined;
      if (code !== undefined) return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
      return ENTITIES[n!.toLowerCase()] ?? m;
    })
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/^ | $/gm, "");
}

/** The words of a text, or undefined when these bytes aren't one: UTF-8, or UTF-16 that says so with its first two bytes. */
export function textOf(name: string, bytes: Buffer): string | undefined {
  const ext = extname(name).toLowerCase();
  if (!TEXT.has(ext)) return undefined;
  const as = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  let text: string;
  try {
    text = new TextDecoder(as, { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
  if (text.includes("\u0000")) return undefined;
  return tidyWords(ext === ".html" ? htmlWords(text) : text);
}

/** A file's words as last read, by its path, until it changes; or why it has none: it is no text (`closed`), or it holds a key or a password (`key`). */
type Read = { size: number; at: number; text?: string; no?: "closed" | "key" };
const reads = new Map<string, Read>();
const READS_KEPT = 200;
function wordsOf(home: string, botId: string, f: BotFile): Read {
  const key = join(botDir(home, botId), f.name);
  const had = reads.get(key);
  if (had && had.size === f.size && had.at === f.at) return had;
  let text: string | undefined;
  let no: Read["no"];
  try {
    text = textOf(f.name, readBotFile(home, botId, f.name));
    // Looked through only where it could go along at all.
    if (text !== undefined && text.length <= KNOWS_MAX && holdsSecret(text)) [text, no] = [undefined, "key"];
  } catch {
    // gone or unreadable in the meantime
  }
  const now: Read = { size: f.size, at: f.at, ...(text !== undefined ? { text } : { no: no ?? "closed" }) };
  reads.delete(key);
  reads.set(key, now);
  if (reads.size > READS_KEPT) reads.delete(reads.keys().next().value!);
  return now;
}

/* The answers. */

/** For whoever saves them changed or takes them elsewhere: throws when their file is there and can't be opened. */
export function answersToChange(home: string, botId: string): BotAnswer[] {
  const all = keptFile(home, botId, "answers.json");
  return (Array.isArray(all) ? all : []).flatMap((x: Partial<BotAnswer> | null) => (x && typeof x.id === "string" && typeof x.q === "string" && typeof x.a === "string" ? [{ id: x.id, q: x.q, a: x.a, at: typeof x.at === "number" ? x.at : 0 }] : []));
}
/** To read only: a file that can't be opened is no answers. */
export const botAnswers = (home: string, botId: string): BotAnswer[] => readable(() => answersToChange(home, botId), []);
function save(home: string, botId: string, list: BotAnswer[]) {
  mkdirSync(botDir(home, botId), { recursive: true });
  writeAtomic(answersFile(home, botId), JSON.stringify(list), { backup: true });
}

/** Two questions that read alike are one: without capitals, signs and extra spaces. */
export const questionKey = (q: string) => q.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** An answer as it may be kept, or why not, in words for the person. */
export function checkAnswer(raw: { q?: unknown; a?: unknown }): { q: string; a: string } {
  const q = plainWords(String(raw.q ?? "")).replace(/\s+/g, " ").trim();
  const a = tidyWords(String(raw.a ?? ""));
  if (!q || !questionKey(q)) throw new Error("Write the question a customer would ask.");
  if (!a) throw new Error("Write the answer to it.");
  if (q.length > ANSWER_Q_MAX) throw new Error(`A question is ${ANSWER_Q_MAX} characters at most.`);
  if (a.length > ANSWER_A_MAX) throw new Error(`An answer is ${ANSWER_A_MAX.toLocaleString("en-US")} characters at most. Put more than that in a file for customers.`);
  if (holdsSecret(q) || holdsSecret(a) || holdsSecret(`${q} ${a}`)) throw new Error("That holds a key or a password, and every customer may get an answer. It wasn't kept.");
  return { q, a };
}

/** Keeps an answer: new words over the one named, over the one that has the same question, or a new one. */
export function putAnswer(home: string, botId: string, p: { answer?: string; q: string; a: string }): { id: string; before?: BotAnswer } {
  const { q, a } = checkAnswer(p);
  const list = answersToChange(home, botId);
  const named = p.answer === undefined ? undefined : list.find((x) => x.id === p.answer);
  if (p.answer !== undefined && !named) throw new Error("That answer isn't there any more.");
  const same = list.find((x) => questionKey(x.q) === questionKey(q) && x.id !== named?.id);
  const was = named ?? same;
  if (!was && list.length >= BOT_ANSWERS_MAX) throw new Error(`A bot keeps ${BOT_ANSWERS_MAX} answers at most. Remove one first.`);
  const next: BotAnswer = { id: was?.id ?? uid("ans"), q, a, at: Date.now() };
  // One given the question of another takes its place: two answers to one question would leave it to the model which holds.
  save(home, botId, was ? list.flatMap((x) => (x.id === next.id ? [next] : x.id === same?.id ? [] : [x])) : [...list, next]);
  return { id: next.id, ...(was ? { before: was } : {}) };
}
export function dropAnswer(home: string, botId: string, id: unknown): BotAnswer {
  const list = answersToChange(home, botId);
  const was = list.find((x) => x.id === id);
  if (!was) throw new Error("That answer isn't there any more.");
  save(home, botId, list.filter((x) => x.id !== was.id));
  return was;
}
/** Puts back an answer that new words were saved over. */
export function restoreAnswer(home: string, botId: string, was: BotAnswer) {
  const list = answersToChange(home, botId);
  if (list.some((x) => x.id !== was.id && questionKey(x.q) === questionKey(was.q))) return;
  save(home, botId, list.some((x) => x.id === was.id) ? list.map((x) => (x.id === was.id ? was : x)) : [...list, was].slice(0, BOT_ANSWERS_MAX));
}

/** Answers from a move's bundle, each only as the person could have typed it here; what isn't is left out. */
export function takeAnswers(home: string, botId: string, raw: unknown) {
  const out: BotAnswer[] = [];
  for (const x of Array.isArray(raw) ? (raw as (Partial<BotAnswer> | null)[]) : []) {
    if (out.length >= BOT_ANSWERS_MAX) break;
    try {
      const { q, a } = checkAnswer(x ?? {});
      if (out.some((y) => questionKey(y.q) === questionKey(q))) continue;
      const id = typeof x?.id === "string" && /^[\w-]{1,80}$/.test(x.id) && !out.some((y) => y.id === x.id) ? x.id : uid("ans");
      out.push({ id, q, a, at: typeof x?.at === "number" && Number.isFinite(x.at) ? x.at : Date.now() });
    } catch {
      // not an answer this bot could have: left out
    }
  }
  save(home, botId, out);
}

/* All of it, as the page shows it and as a reply is given it. */

/**
  One piece of what it knows, with the short number a reply names it by. `manner`: a file of replies the person once sent, which shows
  how they write and nothing else: the prices, days and stock in it are of another day, and the names and addresses other people's.
*/
export type Known = { n: number; source: CustomerSource; title: string; text: string; manner?: true };

const OLD_REPLIES = /repl(?:y|ies)|balas|chats?\b|messages?\b|pesan|percakapan|conversations?/i;
/** Named so, but written to be sent as it stands: those are answers. */
const READY_MADE = /template|quick|canned|standard|baku|cepat|otomatis|faq|q ?(?:&|and) ?a/i;
const TO_SOMEBODY = /(?<![\p{L}\p{N}])(?:halo+|hall?o|hai|hi+|hey|hello|dear|maaf|siap|sorry|thanks?|thank you|makasih|terima kasih|waduh|kak|kaka?k?|sis|gan|mas|mbak|pak|bu)(?![\p{L}\p{N}])/iu;
/** Whether a file is the person's old replies, as the role's skill asks for one: by its name, and by most of its lines being said to somebody. */
export function isManner(name: string, text: string): boolean {
  if (!OLD_REPLIES.test(name) || READY_MADE.test(name)) return false;
  const lines = text.split("\n").filter((l) => l.trim());
  return lines.length > 0 && lines.filter((l) => TO_SOMEBODY.test(l)).length * 2 >= lines.length;
}

function look(home: string, botId: string): { files: KnownFile[]; answers: BotAnswer[]; known: Known[] } {
  const answers = botAnswers(home, botId);
  const marked = forCustomers(home, botId);
  const known: Known[] = [];
  let room = KNOWS_MAX;
  const add = (source: CustomerSource, title: string, text: string) => {
    room -= title.length + text.length;
    known.push({ n: known.length + 1, source, title, text, ...(source.kind === "file" && isManner(title, text) ? { manner: true as const } : {}) });
  };
  // The answers first: each was given for customers by itself. Newest first into the room, so what no longer fits is the oldest.
  const fit = new Set<string>();
  let left = room;
  for (const x of [...answers].sort((a, b) => b.at - a.at)) {
    left -= x.q.length + x.a.length;
    if (left < 0) break;
    fit.add(x.id);
  }
  // A key that turned up in an answer since it was kept (the file was edited by hand) stays out all the same.
  for (const x of answers) if (fit.has(x.id) && !holdsSecret(`${x.q} ${x.a}`)) add({ kind: "answer", id: x.id, q: x.q }, x.q, x.a);
  const files = botFiles(home, botId).map((f): KnownFile => {
    let customers: FileForCustomers = "no";
    if (marked.has(f.name)) {
      const { text, no } = wordsOf(home, botId, f);
      if (text === undefined) customers = no ?? "closed";
      else if (f.name.length + text.length > room) customers = "over";
      else {
        customers = "yes";
        if (text) add({ kind: "file", name: f.name }, f.name, text);
      }
    }
    return { ...f, customers };
  });
  return { files, answers, known };
}

export const knowledgeOf = (home: string, botId: string): BotKnowledge => {
  const { files, answers } = look(home, botId);
  return { files, answers };
};
export const knownOf = (home: string, botId: string): Known[] => look(home, botId).known;

/** The name its chat reads its answers under, as if they were a file of its (bot_file). */
export const ANSWERS_NAME = "Answers for customers";
/** What it has for customers, for the bot itself in its own chat: which files, and every answer on a line of its own, so none can read as more than that. */
export function answersWords(home: string, botId: string, most: number): string {
  const { files, answers } = look(home, botId);
  const line = (s: string) => s.replace(/\s+/g, " ").trim();
  const mine = files.filter((f) => f.customers === "yes").map((f) => f.name);
  const list = answers.filter((x) => !holdsSecret(`${x.q} ${x.a}`)).map((x) => `- “${line(x.q)}” ${line(x.a)}`);
  const all = [`Files for customers: ${mine.length ? mine.join(", ") : "none"}.`, list.length ? `Answers:\n${list.join("\n")}` : "Answers: none yet."].join("\n\n");
  return all.length > most ? `${all.slice(0, most).replace(/\n[^\n]*$/, "")}\n(The rest is left out: it is too long.)` : all;
}
/** The names of the files marked for customers, for a move's bundle. */
export const customersFiles = (home: string, botId: string): string[] => {
  const have = botFiles(home, botId).map((f) => f.name);
  return [...forCustomers(home, botId)].filter((n) => have.includes(n));
};
