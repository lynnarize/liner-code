/*
  The bot file (contracts/src/bot-kit.ts BotFileDoc): writing one from a bot (Share a copy) and reading one somebody hands over.

  Writing: its face, name, job, quick asks, skills that are on, routines, and those of its files the person ticked by name. Never its
  memory, its chats, its sessions, a key, a path on this computer or the person's name: what of those its own words hold is taken
  out, and said; words that hold a key stop the copy, and so does a ticked file with one in it. A file goes as it is, so its words
  are the person's to look over. A check's command is a program for this computer, so only Liner Code's own two travel, by name.
  With files the copy is an archive of the same shape an import reads: liner-bots.json, and files/1/ beside it.

  Reading: a stranger's words. The shape is exact (a part this version doesn't know is refused rather than skipped, as the person
  would never see it), every text is limited, and nothing of it runs. bot-import.ts puts it in the review.
*/
import { homedir, userInfo } from "node:os";
import { crc32 } from "node:zlib";
import type { Bot, BotFileDoc, BotLimit, BotRoutine, BotSkill, KitRoutine, KitWhen, SkillDraft } from "../../contracts/src/index.ts";
import { BOT_DOC_BOTS, IMPORT_BYTES_MAX, IMPORT_LOOK_MAX, BOT_FILES_MAX, BOT_JOB_MAX, BOT_MEMORY_DOC_MAX, BOT_NAME_MAX, BOT_ROUTINES_MAX, BOT_SHAPES, BOT_SKILLS_MAX, BOT_TINTS, botNameOf, eventOf, QUICK_LEN, QUICK_MAX, SKILL_NAME_MAX, SKILL_TEXT_MAX, SKILL_WHEN_MAX } from "../../contracts/src/index.ts";
import { fileForChat } from "./bot-files.ts";
import { holdsSecret } from "./bot-memory.ts";
import { checkWhen } from "./bot-wakes.ts";
import { plainWords } from "./plain-words.ts";
import { secretLine } from "./bot-skills.ts";

/* Writing. */

/** Names too common to be a person's: taking them out would only break the words. */
const NOBODY = new Set(["user", "admin", "root", "home", "test", "dev", "mac", "guest", "me", "bot", "liner", "code", "work", "ubuntu", "runner"]);
const quote = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The top folders that hold a computer's own places: a path under one says whose computer it is. */
const ROOTS = "Users|home|root|private|var|tmp|opt|Volumes|mnt|srv|media|net|nfs|export|data";
/**
  The rest of a path after its first folders. A folder's name may have spaces in it ("Client Secret Plan/"), which is known by the
  slash after it; a small word that joins two things ("~/a and ~/b") ends the path instead.
*/
const SPACED = String.raw`(?:[^\s/"'` + "`" + String.raw`)\]},;]+(?: (?!(?:and|or|to|in|into|on|for|with|then|see|from|of|by|as|is|are|if|at|the)\b)[^\s/"'` + "`" + String.raw`)\]},;]+){0,5}/)*`;
const REST = `${SPACED}[^\\s"'\`)\\]},;]*`;
const PATHS = [new RegExp(`(?:file://|(?<![\\w/.]))/(?:${ROOTS})/${REST}`, "g"), new RegExp(`(?<![\\w/.~])~/${REST}`, "g"), /(?<!\w)[A-Za-z]:\\[^\s"'`)\]},;]*/g, /(?<![\w\\])\\\\[\w.-]+\\[^\s"'`)\]},;]*/g];

/** Takes a person's own traces out of words that travel: folders of this computer, email addresses and their names. `hits`: what was found, by kind. */
export function scrub(text: string, who: { names: string[]; folders: string[] }, hits: Set<"path" | "name" | "email">): string {
  let s = text;
  const swap = (re: RegExp, by: string, kind: "path" | "name" | "email") => (s = s.replace(re, () => (hits.add(kind), by)));
  const FOLDER = "(a folder on their computer)";
  // The folders known by name first, longest first, each only as a whole one: "/Users/linda" isn't inside "/Users/lin".
  for (const f of [...who.folders].filter((x) => x.length > 3).sort((a, b) => b.length - a.length)) swap(new RegExp(`(?:file://)?${quote(f.replace(/[/\\]+$/, ""))}(?:[/\\\\]${REST}|(?![\\w-]|\\.\\w))`, "g"), FOLDER, "path");
  for (const re of PATHS) swap(re, FOLDER, "path");
  swap(/[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,5}/g, "(an email address)", "email");
  for (const n of [...who.names].filter((x) => x.length > 2 && !NOBODY.has(x.toLowerCase())).sort((a, b) => b.length - a.length)) swap(new RegExp(`(?<![\\p{L}\\p{N}])${quote(n)}(?![\\p{L}\\p{N}])`, "giu"), "the person", "name");
  return s;
}

/** The names this computer knows the person by: their account's, and git's, whole, each part of it, and as an account elsewhere is made of it ("lin.hansen", "lhansen"). */
export function personNames(gitName: string, account = accountName()): string[] {
  const full = gitName.trim().replace(/\s+/g, " ");
  const parts = full.split(" ").filter(Boolean);
  const joined = parts.length > 1 ? ["", ".", "-", "_"].map((x) => parts.join(x)).concat(`${parts[0][0]}${parts.at(-1)}`, `${parts[0]}${parts.at(-1)}`) : [];
  return [...new Set([account, full, ...parts, ...joined])].filter((x) => x.length > 2);
}
function accountName() {
  try {
    return userInfo().username;
  } catch {
    // an account with no name
    return "";
  }
}

/** A routine as it may travel, or why it can't. */
export function routineOut(r: Pick<BotRoutine, "title" | "what" | "when">): KitRoutine | undefined {
  const w = r.when;
  if (w.kind === "daily") return { title: r.title, what: r.what, when: { kind: "daily", at: w.at, ...(w.days ? { days: w.days } : {}) } };
  if (w.kind === "every") return { title: r.title, what: r.what, when: { kind: "every", minutes: w.minutes } };
  const event = w.kind === "check" ? eventOf(w.command) : undefined;
  return event && w.kind === "check" ? { title: r.title, what: r.what, when: { kind: "event", event, minutes: w.minutes } } : undefined;
}

/** A copy of a bot as a file. Throws when its words hold a key. `out`: what was left out or taken out, each in a sentence. */
export function shareBot(bot: Bot, o: { skills: BotSkill[]; routines: BotRoutine[]; /** The names of the files that go with it (packShare). */ files?: string[]; names: string[]; folders: string[] }): { name: string; text: string; out: string[] } {
  const who = { names: o.names, folders: [homedir(), ...o.folders] };
  const hits = new Set<"path" | "name" | "email">();
  const clean = (what: string, text: string) => {
    const at = secretLine(text);
    if (at >= 0) throw new Error(`${what} holds a key or a password${text.includes("\n") ? ` (line ${at + 1})` : ""}. Take it out first, then share the copy.`);
    return scrub(text, who, hits);
  };
  // What stands in for a name or a folder may be longer than it: cut to what a bot here may hold after that, and said.
  let cut = false;
  const short = (what: string, text: string, max: number) => {
    const t = clean(what, text);
    if (t.length > max) cut = true;
    return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
  };
  const skills: SkillDraft[] = o.skills.filter((s) => s.on).map((s) => ({ name: short(`The skill “${s.name}”`, s.name, SKILL_NAME_MAX), when: short(`The skill “${s.name}”`, s.when, SKILL_WHEN_MAX), text: short(`The skill “${s.name}”`, s.text, SKILL_TEXT_MAX) }));
  const routines = o.routines.flatMap((r) => {
    const k = routineOut(r);
    return k ? [{ ...k, title: short(`The routine “${r.title}”`, k.title, 80), what: short(`The routine “${r.title}”`, k.what, 4000) }] : [];
  });
  const stays = o.routines.filter((r) => !routineOut(r)).map((r) => `“${r.title}”`);
  const name = short("Its name", bot.name, BOT_NAME_MAX);
  const doc: BotFileDoc = {
    liner: "bots",
    v: 1,
    bots: [{ name, face: bot.face, job: short("Its job", bot.job, BOT_JOB_MAX), limit: bot.limit, ...(bot.talk ? { talk: bot.talk } : {}), ...(bot.quick?.length ? { quick: [...new Set(bot.quick.map((q) => short("A quick ask", q, QUICK_LEN)))] } : {}), skills, routines, ...(o.files?.length ? { files: o.files } : {}) }],
  };
  const words = { path: "Folders on this computer were taken out of its words.", name: "Your name was taken out of its words.", email: "Email addresses were taken out of its words." };
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  // Read back as whoever opens it will: a copy that Import bots would refuse is never handed over.
  readBotDoc(text);
  return {
    name: `${name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().replace(/\s+/g, "-") || "bot"}.bot.json`,
    text,
    out: [...(["name", "path", "email"] as const).filter((k) => hits.has(k)).map((k) => words[k]), ...(cut ? ["Something in it got too long with that, and was cut: read the copy before you send it."] : []), ...(stays.length ? [`${stays.join(", ")} ${stays.length === 1 ? "stays" : "stay"} here: ${stays.length === 1 ? "it runs" : "they run"} once, or by a command of this computer.`] : [])],
  };
}

/** A plain archive of these, each stored as it is: what is in it is small, and nothing here has to unpack to be read. */
function stored(entries: { path: string; data: Buffer }[]): Buffer {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const e of entries) {
    const name = Buffer.from(e.path);
    // The fields both records share, from "version needed" to "extra length". Bit 11 says the name is UTF-8.
    const f = Buffer.alloc(26);
    f.writeUInt16LE(20, 0);
    f.writeUInt16LE(0x0800, 2);
    f.writeUInt16LE(0x21, 8);
    f.writeUInt32LE(crc32(e.data), 10);
    f.writeUInt32LE(e.data.length, 14);
    f.writeUInt32LE(e.data.length, 18);
    f.writeUInt16LE(name.length, 22);
    const end = Buffer.alloc(14);
    end.writeUInt32LE((0o100644 << 16) >>> 0, 6);
    end.writeUInt32LE(at, 10);
    index.push(Buffer.from("PK\x01\x02\x14\x03", "latin1"), f, end, name);
    parts.push(Buffer.from("PK\x03\x04", "latin1"), f, name, e.data);
    at += 30 + name.length + e.data.length;
  }
  const list = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}

/**
  The copy with the files the person ticked, as one archive. A file that holds a key is refused by name, wherever in it that is, and
  one too long to look through is as well; one that isn't text can't be looked into, and that is said.
*/
export function packShare(copy: { name: string; text: string; out: string[] }, files: { name: string; data: Buffer }[]): { name: string; text: string; data: string; out: string[] } {
  const closed: string[] = [];
  let look = IMPORT_LOOK_MAX;
  for (const f of files) {
    if (holdsSecret(f.name)) throw new Error(`The name “${f.name}” holds a key or a password. Untick it.`);
    if (fileForChat(f.name, f.data).kind !== "text") {
      closed.push(f.name);
      continue;
    }
    if ((look -= f.data.length) < 0) throw new Error(`“${f.name}” is too long to look through for keys, so it can't go in a copy. Untick it.`);
    const at = secretLine(f.data.toString("utf8"));
    if (at >= 0) throw new Error(`“${f.name}” holds a key or a password on line ${at + 1}. Untick it, or take the key out of it first.`);
  }
  const zip = stored([{ path: "liner-bots.json", data: Buffer.from(copy.text) }, ...files.map((f) => ({ path: `files/1/${f.name}`, data: f.data }))]);
  if (zip.length > IMPORT_BYTES_MAX) throw new Error(`The files are too big for one copy: ${IMPORT_BYTES_MAX / 1_000_000} MB at most together. Untick one.`);
  return {
    name: copy.name.replace(/\.json$/, ".zip"),
    text: copy.text,
    data: zip.toString("base64"),
    out: [...copy.out, "Files go as they are, with any names and folders written in them.", ...(closed.length ? [`Liner can't look inside ${closed.map((n) => `“${n}”`).join(", ")} for keys: check ${closed.length === 1 ? "it" : "them"} yourself.`] : [])],
  };
}

/* Reading. */

const bad = (why: string): never => {
  throw new Error(`This bot file can't be used: ${why}. Nothing was made.`);
};
type Obj = Record<string, unknown>;
const obj = (v: unknown, what: string): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : bad(`${what} isn't what it should be`));
const only = (o: Obj, keys: readonly string[], what: string) => {
  const more = Object.keys(o).find((k) => !keys.includes(k));
  if (more !== undefined) bad(`${what} holds something this Liner Code doesn't know (“${plainWords(more).slice(0, 40)}”)`);
};
const str = (v: unknown, max: number, what: string, empty = false): string => {
  if (typeof v !== "string") return bad(`${what} isn't text`);
  const s = plainWords(v).replace(/\r\n?/g, "\n").trim();
  if (!s && !empty) bad(`${what} is empty`);
  if (s.length > max) bad(`${what} is too long`);
  return s;
};
const list = (v: unknown, max: number, what: string): unknown[] => (v === undefined ? [] : Array.isArray(v) ? (v.length <= max ? v : bad(`${what} are more than ${max}`)) : bad(`${what} aren't a list`));

/** When, as a file may say it: a time, a rhythm, or one of the two events. Never a command, never a zone of someone else's. */
export function checkKitWhen(raw: unknown, what: string): KitWhen {
  const w = obj(raw, what);
  if (w.kind === "event") {
    only(w, ["kind", "event", "minutes"], what);
    if (w.event !== "build" && w.event !== "pr") bad(`${what} runs on something this Liner Code doesn't know`);
    const m = Number(w.minutes ?? 15);
    if (!Number.isInteger(m) || m < 5 || m > 240) bad(`${what} runs at a pace that isn't allowed`);
    return { kind: "event", event: w.event as "build" | "pr", minutes: m };
  }
  if (w.kind !== "daily" && w.kind !== "every") return bad(`${what} runs in a way that can't travel`);
  only(w, w.kind === "daily" ? ["kind", "at", "days"] : ["kind", "minutes"], what);
  try {
    return checkWhen(w, 0) as KitWhen;
  } catch (e) {
    return bad(`${what}: ${(e instanceof Error ? e.message : String(e)).replace(/\.$/, "")}`);
  }
}

/** The longest job and memory line a file may hold: another app's may be longer than a bot's here, and are made to fit (bot-import.ts). */
const JOB_IN = 24_000;
const TEXT_IN = 24_000;

/** A bot file's words, checked: throws in the person's words when it isn't one, or holds more than it may. */
export function readBotDoc(text: string): BotFileDoc {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return bad("it isn't a bot file");
  }
  const d = obj(raw, "it");
  if (d.liner !== "bots") bad("it isn't a bot file");
  if (d.v !== 1) bad("it was made by a newer Liner Code. Update this one first");
  only(d, ["liner", "v", "from", "bots"], "it");
  const bots = list(d.bots, BOT_DOC_BOTS, "its bots");
  if (!bots.length) bad("there is no bot in it");
  return {
    liner: "bots",
    v: 1,
    ...(d.from !== undefined ? { from: str(d.from, 40, "where it is from") } : {}),
    bots: bots.map((x, i) => {
      const b = obj(x, `bot ${i + 1}`);
      const name = botNameOf(str(b.name, 200, `the name of bot ${i + 1}`)).slice(0, BOT_NAME_MAX).trim();
      const of = `“${name}”`;
      only(b, ["name", "face", "job", "limit", "talk", "quick", "skills", "routines", "memory", "files", "notes"], of);
      const f = obj(b.face, `the face of ${of}`);
      only(f, ["shape", "tint"], `the face of ${of}`);
      if (!(BOT_SHAPES as readonly unknown[]).includes(f.shape) || !(BOT_TINTS as readonly unknown[]).includes(f.tint)) bad(`the face of ${of} isn't one a bot can have`);
      if (b.limit !== "reads" && b.limit !== "shows") bad(`what ${of} may do isn't one of the two there are`);
      if (b.talk !== undefined && b.talk !== "detailed") bad(`how ${of} talks isn't one of the two there are`);
      const quick = list(b.quick, QUICK_MAX, `the quick asks of ${of}`).map((q) => str(q, QUICK_LEN, `a quick ask of ${of}`).replace(/\s+/g, " "));
      const skills = list(b.skills, BOT_SKILLS_MAX * 5, `the skills of ${of}`).map((s) => {
        const k = obj(s, `a skill of ${of}`);
        only(k, ["name", "when", "text"], `a skill of ${of}`);
        return { name: str(k.name, 200, `the name of a skill of ${of}`).replace(/\s+/g, " "), when: str(k.when, 1000, `when a skill of ${of} is for`, true).replace(/\s+/g, " "), text: str(k.text, TEXT_IN, `a skill of ${of}`) };
      });
      const routines = list(b.routines, BOT_ROUTINES_MAX * 5, `the routines of ${of}`).map((r) => {
        const k = obj(r, `a routine of ${of}`);
        only(k, ["title", "what", "when"], `a routine of ${of}`);
        const title = str(k.title, 80, `the name of a routine of ${of}`).replace(/\s+/g, " ");
        return { title, what: str(k.what, 4000, `what “${title}” does`), when: checkKitWhen(k.when, `the routine “${title}”`) };
      });
      return {
        name,
        face: { shape: f.shape, tint: f.tint } as Bot["face"],
        job: str(b.job, JOB_IN, `the job of ${of}`, true),
        limit: b.limit as BotLimit,
        ...(b.talk ? { talk: "detailed" as const } : {}),
        ...(quick.length ? { quick } : {}),
        skills,
        routines,
        ...(b.memory !== undefined ? { memory: list(b.memory, BOT_MEMORY_DOC_MAX, `the memories of ${of}`).map((m) => str(m, 2000, `a memory of ${of}`)) } : {}),
        ...(b.files !== undefined ? { files: list(b.files, BOT_FILES_MAX, `the files of ${of}`).map((m) => str(m, 200, `a file of ${of}`)) } : {}),
        ...(b.notes !== undefined ? { notes: list(b.notes, 20, `the notes of ${of}`).map((m) => str(m, 300, `a note of ${of}`).replace(/\s+/g, " ")) } : {}),
      };
    }),
  };
}
