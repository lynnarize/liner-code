/*
  The files the person gave a bot: copies in the bot's own folder in Liner Code's (<home>/bots/<id>/files). A name is one plain
  name, never a path; only plain files are listed, read or taken away, never a link; and one file, all of them and their number are
  limited. The bot only reads them: in its chat through bot_file, as its chat may have no way to open a file at all (Codex has no
  shell there), and in a piece of work as copies beside that session's attachments, so nothing it runs can change the person's.
*/
import { closeSync, constants, copyFileSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { BotFile } from "../../contracts/src/index.ts";
import { BOT_FILE_MAX, BOT_FILE_NAME_MAX, BOT_FILES_BYTES, BOT_FILES_MAX } from "../../contracts/src/index.ts";
import { botDir } from "./bot-memory.ts";
import { writeAtomic } from "./atomic.ts";
import { imageKind, isPdf } from "./providers/attachments.ts";

export const botFilesDir = (home: string, botId: string) => join(botDir(home, botId), "files");

const mb = (n: number) => `${Math.round(n / 1_000_000)} MB`;

/** A file's name as it is kept: one name, not a path, not hidden (so no .env), nothing a disk or a prompt reads another way. */
export function checkFileName(raw: unknown): string {
  const name = String(raw ?? "").normalize("NFC").trim();
  const bad = !name || name.length > BOT_FILE_NAME_MAX || Buffer.byteLength(name) > 240 || /[/\\:*?"<>|\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/.test(name) || name.startsWith(".") || name.endsWith(".") || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name);
  if (bad) throw new Error("That file's name can't be used: give it a plain name that doesn't start with a dot.");
  return name;
}

/** The folder itself, if it is one of ours: a link put in its place is no folder of the bot's. */
function dirOf(home: string, botId: string) {
  const dir = botFilesDir(home, botId);
  const s = lstatSync(dir, { throwIfNoEntry: false });
  return s?.isDirectory() ? dir : undefined;
}

/** When each was last read, by its name, beside the folder and never in it. A file that doesn't read says nothing, and no harm: it is only shown. */
type Reads = Record<string, NonNullable<BotFile["read"]>>;
const readsFile = (home: string, botId: string) => join(botDir(home, botId), "files-read.json");
function readsOf(home: string, botId: string): Reads {
  const file = readsFile(home, botId);
  const out: Reads = Object.create(null);
  try {
    const all = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as unknown) : {};
    for (const [name, r] of Object.entries(all && typeof all === "object" ? (all as Reads) : {})) if (typeof r?.at === "number" && (r.by === "chat" || r.by === "work")) out[name] = { at: r.at, by: r.by };
  } catch {
    // not a list any more
  }
  return out;
}
/** Notes that the bot read these now, in its chat or by its work getting a copy; with no `by`, forgets what was noted of them. */
export function markRead(home: string, botId: string, names: readonly string[], by?: "chat" | "work") {
  const all = readsOf(home, botId);
  if (!by && !names.some((n) => all[n])) return;
  for (const n of names) if (by) all[n] = { at: Date.now(), by };
  else delete all[n];
  writeAtomic(readsFile(home, botId), JSON.stringify(all));
}

export function botFiles(home: string, botId: string): BotFile[] {
  const dir = dirOf(home, botId);
  if (!dir) return [];
  const reads = readsOf(home, botId);
  return readdirSync(dir)
    .filter((n) => !n.startsWith("."))
    .flatMap((name) => {
      const s = lstatSync(join(dir, name), { throwIfNoEntry: false });
      return s?.isFile() ? [{ name, size: s.size, at: s.mtimeMs, ...(reads[name] ? { read: reads[name] } : {}) }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Whether a file of this size may join what the bot has; throws in words when not. The same name (whatever its capitals, as a Mac's disk sees it) is replaced, so it isn't counted twice. */
export function roomFor(have: readonly { name: string; size: number }[], name: string, size: number) {
  const rest = have.filter((f) => f.name.toLowerCase() !== name.toLowerCase());
  if (!size) throw new Error(`“${name}” is empty.`);
  if (size > BOT_FILE_MAX) throw new Error(`“${name}” is too big: one file is ${mb(BOT_FILE_MAX)} at most.`);
  if (rest.length >= BOT_FILES_MAX) throw new Error(`A bot has ${BOT_FILES_MAX} files at most. Remove one first.`);
  if (rest.reduce((n, f) => n + f.size, size) > BOT_FILES_BYTES) throw new Error(`A bot's files are ${mb(BOT_FILES_BYTES)} at most together. Remove one first.`);
}

export function addBotFile(home: string, botId: string, raw: unknown, data: Buffer): BotFile[] {
  const name = checkFileName(raw);
  roomFor(botFiles(home, botId), name, data.length);
  mkdirSync(botFilesDir(home, botId), { recursive: true });
  const dir = dirOf(home, botId);
  if (!dir) throw new Error("This bot's files folder isn't a folder any more, so nothing was added.");
  // Written beside and moved into place: a link of that name is replaced by the file, never written through.
  const old = readdirSync(dir).find((n) => n !== name && n.toLowerCase() === name.toLowerCase());
  if (old) rmSync(join(dir, old), { force: true });
  writeAtomic(join(dir, name), data);
  // Other words under a name it had: those it hasn't read.
  markRead(home, botId, old ? [name, old] : [name]);
  return botFiles(home, botId);
}

/**
  All of a bot's files at once, in place of the ones it had (a move, bot-kit.ts unpack). One this bot couldn't have is left out. They
  are written into a folder beside, which takes the other's place only once every one of them is on disk: an error of the disk's (no
  room left) is thrown, with the files it had as they were.
*/
export function replaceBotFiles(home: string, botId: string, files: readonly { name?: unknown; data?: unknown }[]) {
  const come = new Map<string, { name: string; size: number; data: Buffer }>();
  for (const f of files) {
    try {
      const name = checkFileName(f?.name);
      const data = Buffer.from(String(f.data ?? ""), "base64");
      roomFor([...come.values()], name, data.length);
      come.set(name.toLowerCase(), { name, size: data.length, data });
    } catch {
      // not a file this bot could have: left out
    }
  }
  const dir = botFilesDir(home, botId);
  const next = `${dir}.new`;
  const was = `${dir}.old`;
  // The names it had are forgotten as read before any file changes: a note there of another file's words would be wrong, and one missing isn't.
  markRead(home, botId, [...botFiles(home, botId).map((f) => f.name), ...[...come.values()].map((f) => f.name)]);
  try {
    rmSync(next, { recursive: true, force: true });
    rmSync(was, { recursive: true, force: true });
    if (come.size) mkdirSync(next, { recursive: true });
    for (const f of come.values()) writeAtomic(join(next, f.name), f.data, { sync: true });
    const had = lstatSync(dir, { throwIfNoEntry: false }) !== undefined;
    if (had) renameSync(dir, was);
    try {
      if (come.size) renameSync(next, dir);
    } catch (e) {
      if (had) renameSync(was, dir);
      throw e;
    }
  } catch (e) {
    rmSync(next, { recursive: true, force: true });
    throw e;
  }
  rmSync(was, { recursive: true, force: true });
}

export function removeBotFile(home: string, botId: string, raw: unknown): BotFile[] {
  const name = checkFileName(raw);
  const dir = dirOf(home, botId);
  const has = botFiles(home, botId).some((f) => f.name === name);
  if (!dir || !has) throw new Error("There is no such file any more.");
  rmSync(join(dir, name), { force: true });
  markRead(home, botId, [name]);
  return botFiles(home, botId);
}

/** A file's bytes, opened as the plain file it was listed as: never through a link put there since. */
export function readBotFile(home: string, botId: string, name: string): Buffer {
  const dir = dirOf(home, botId);
  if (!dir || !botFiles(home, botId).some((f) => f.name === name)) throw new Error("There is no such file any more.");
  const fd = openSync(join(dir, name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    if (!fstatSync(fd).isFile() || fstatSync(fd).size > BOT_FILE_MAX) throw new Error("That file can't be read.");
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Where a work session finds its copies: its own attachments folder, which its tool may read already (runtime.ts dirs). */
export const givenDir = (home: string, threadId: string) => join(home, "attachments", threadId);

/** Copies the files a piece of work was given into its session's attachments. One gone since is left out: the brief still goes. One that is there and can't be copied (a full disk) throws in words. */
export function giveFiles(home: string, botId: string, threadId: string, names: readonly string[]) {
  const dir = dirOf(home, botId);
  if (!dir || !names.length) return;
  const have = new Set(botFiles(home, botId).map((f) => f.name));
  const given = names.filter((n) => have.has(n)).filter((n) => {
    try {
      mkdirSync(givenDir(home, threadId), { recursive: true });
      copyFileSync(join(dir, n), join(givenDir(home, threadId), n));
      return true;
    } catch (e) {
      if (!existsSync(join(dir, n))) return false;
      console.error("[bots] files", e);
      throw new Error(`“${n}” couldn't be copied for it. Check that this computer's disk has room.`);
    }
  });
  if (given.length) markRead(home, botId, given, "work");
}

/** The most of a text file bot_file hands over in one answer. */
export const FILE_TEXT_MAX = 60_000;
export type FileRead = { kind: "text"; text: string; cut: boolean } | { kind: "image"; mime: string; data: string } | { kind: "other" };
/** What a chat can be given of a file: a text's words, a picture (up to 4 MB), or that it is neither. */
export function fileForChat(name: string, bytes: Buffer): FileRead {
  // By its bytes, not its name: a conversation that holds a picture labelled as another kind can fail on every turn after.
  const mime = imageKind(bytes);
  if (mime) return bytes.length <= 4_000_000 ? { kind: "image", mime, data: bytes.toString("base64") } : { kind: "other" };
  if (bytes.subarray(0, 8192).includes(0) || isPdf(name)) return { kind: "other" };
  const text = bytes.toString("utf8");
  return { kind: "text", text: text.slice(0, FILE_TEXT_MAX).trimEnd(), cut: text.length > FILE_TEXT_MAX };
}
