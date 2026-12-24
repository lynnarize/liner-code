/*
  A bot's own memory: a short list of lines it keeps across its chat and its work, in Liner Code's own folder
  (<home>/bots/<id>/memory.json), never in a folder it works in, so nothing it runs can rewrite it. Every change is kept as
  a change (the last 50), so the person sees it and can take it back. A line is one sentence of 300 characters at most; the
  same words are kept once; at 60 lines the next is refused in words, as nothing is dropped without the person knowing; and
  words that hold a key or a password are refused, as the memory is told to the model on every turn. A file of a bot's that is
  damaged is put aside, never written over (keptFile).
*/
import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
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

/** The files a bot's own words are kept in, each written whole on every change. */
export type KeptName = "memory.json" | "skills.json" | "answers.json" | "files-customers.json";
/** Why nothing was changed in one of them, for the person and the bot alike. */
const SHUT: Record<KeptName, string> = {
  "memory.json": "Its memory file can't be read right now, so nothing was changed.",
  "skills.json": "Its skills file can't be read right now, so nothing was changed.",
  "answers.json": "The file of its answers for customers can't be read right now, so nothing was changed.",
  "files-customers.json": "The list of its files for customers can't be read right now, so nothing was changed.",
};
/** Who hears that a file was put aside, by the home it was in: its bot's chat says so (bot-kit.ts). `back`: the copy from before its last change stands in for it. */
export type Aside = { botId: string; name: KeptName; back: boolean };
const hears = new Map<string, (a: Aside) => void>();
export const onAside = (home: string, fn: (a: Aside) => void) => void hears.set(home, fn);

/**
  One of a bot's files as it was last saved, or undefined when it has none. One that is there and isn't whole (a hand's edit, a sync
  tool, a disk's fault) is put aside beside it as .broken, as state.json is, so the next save can't write over what it held, and the
  copy from before its last change (.bak) is read in its place; never with `bak` false, for a list whose older copy may let in what
  the person has closed since. One that can't be opened at all throws, so whoever would save over it doesn't.
*/
export function keptFile(home: string, botId: string, name: KeptName, bak = true): unknown {
  const file = join(botDir(home, botId), name);
  let put = false;
  for (const f of bak ? [file, `${file}.bak`] : [file]) {
    let text: string;
    try {
      text = readFileSync(f, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
      console.error(`[bots] ${f} couldn't be read (${e instanceof Error ? e.message : String(e)})`);
      throw new Error(SHUT[name]);
    }
    try {
      const kept = JSON.parse(text) as unknown;
      if (put) hears.get(home)?.({ botId, name, back: true });
      return kept;
    } catch {
      const aside = existsSync(`${f}.broken`) ? `${f}.broken-${Date.now()}` : `${f}.broken`;
      try {
        renameSync(f, aside);
      } catch (e) {
        console.error(`[bots] ${f} isn't whole and couldn't be put aside (${e instanceof Error ? e.message : String(e)})`);
        throw new Error(SHUT[name]);
      }
      console.error(`[bots] ${f} isn't whole; put aside as ${aside}`);
      put = true;
    }
  }
  if (put) hears.get(home)?.({ botId, name, back: false });
  return undefined;
}
/** The same for whoever only reads it: one that can't be opened is nothing, not an error, so a turn still goes and a page still opens. */
export function readable<T>(read: () => T, none: T): T {
  try {
    return read();
  } catch {
    return none;
  }
}

/** What the bot remembers, for whoever changes it: throws when its file is there and can't be opened. */
function memoryToChange(home: string, botId: string): Saved {
  const s = keptFile(home, botId, "memory.json") as Partial<Saved> | null | undefined;
  return { lines: Array.isArray(s?.lines) ? s.lines : [], changes: Array.isArray(s?.changes) ? s.changes : [] };
}
/** What the bot remembers, oldest first, and the changes made to it, newest last. A file that can't be opened is no memory, not an error. */
export const botMemory = (home: string, botId: string): Saved => readable(() => memoryToChange(home, botId), { lines: [], changes: [] });

/** A bot's memory file as it is, its changes included, for a move to another computer (bot-move.ts): nothing when it has none. One that can't be opened stops the move, which would leave it behind. */
export const rawBotMemory = (home: string, botId: string): unknown => keptFile(home, botId, "memory.json");

/** A memory file that came with a bot from another computer, written as it was, its changes kept so Undo still works. Only lines and changes are kept of it. */
export function putRawBotMemory(home: string, botId: string, raw: unknown) {
  const s = (raw && typeof raw === "object" ? raw : {}) as Partial<Saved>;
  save(home, botId, { lines: Array.isArray(s.lines) ? s.lines : [], changes: Array.isArray(s.changes) ? s.changes : [] });
}

function save(home: string, botId: string, s: Saved) {
  mkdirSync(botDir(home, botId), { recursive: true });
  // Whole or not at all: half a memory would tell the bot half of what it knew.
  writeAtomic(fileOf(home, botId), JSON.stringify({ lines: s.lines, changes: s.changes.slice(-CHANGES_KEPT) }), { backup: true });
}

/**
  Words that tell a key, a token or a password: a value of a known shape, or one named so ("the password is hunter2"). A named
  one is told by a value with a digit or a sign in it, so "the token is valid for an hour" is a fact and not a secret.
*/
const NAMED_SECRET = /\b(?:password|passwd|passcode|passphrase|pin|api[ _-]?key|secret(?:[ _-]?key)?|access[ _-]?(?:key|token)|auth[ _-]?token|token|private[ _-]?key)\b\s*(?:is|was|=|:)\s*["'`]?(?=\S*[\d_\-!@#$%^&*+/=])\S{4,}/i;
/**
  The same in Indonesian, where the name takes an ending and nothing has to stand between it and the value: "kata sandinya rahasia123", "PIN
  ATM saya 482913". A word that is as often something else ("Sandi" is a name, a pin is worn, a "token 100rb" is electricity) counts only
  with whose or what's it is, or a sign, behind it; and a length, a term or a price is no password ("PIN 6 digit", "Pin: 5.000").
*/
const WHOSE = "(?:\\s+(?:wi-?fi|atm|saya|aku|kami|kita|toko|kantor|rumah|kos|pintu|gerbang|gedung|brankas|akun|email|gmail|admin|server|login|kasir|edc|mesin|hp|laptop|komputer|rekening|kartu|bank|bca|bri|bni|mandiri|m-?banking|gue|gw|ig|instagram|facebook|tiktok|shopee|tokopedia|untuk|buat|dari|baru|yang|bot|api)(?:-?nya)?)";
const IS = "(?:\\s*(?:adalah|ialah|yaitu|itu|is|=|:)\\s*)";
const VALUE = "[\"'`“]?(?!\\d{1,3}(?:[.,]\\d{3})+(?![\\d\\p{L}]))(?!(?:\\d{1,2}\\s?[-–]\\s?)?\\d{1,3}[-\\s]?(?:digit|karakter|huruf|angka|char|hari|jam|menit|bulan|tahun|hours?|days?))(?=[^\\s\"'`”]*\\d)[^\\s\"'`”]{4,}";
const NAMED_SECRET_ID = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(?:kata\\s?sandi|kode\\s(?:akses|rahasia|otp|pin|verifikasi|keamanan)|password|passwd|passcode)(?:[\\s-]?(?:nya|ku|mu))?${WHOSE}{0,3}(?:${IS}|\\s+)${VALUE}` +
    `|(?:pin|pass|pw|pwd|otp)(?:[\\s-]?(?:nya|ku|mu)${WHOSE}{0,3}(?:${IS}|\\s+)|${WHOSE}{1,3}(?:${IS}|\\s+)|${IS})${VALUE}` +
    `|(?:sandi|token|kunci\\sapi)(?:[\\s-]?(?:nya|ku|mu)${WHOSE}{0,3}(?:${IS}|\\s+)|${WHOSE}{1,3}(?:${IS}|\\s+)|${IS})(?=[^\\s]*\\p{L})(?!\\d+(?:rb|ribu|k|jt)(?!\\p{L}))${VALUE})`,
  "iu",
);
/**
  How much of a long text is looked at in one go, and how much of it again with the next piece. The patterns' time grows with the
  square of a line made to slow them ("secretsecret…"), so a long one is read in pieces, each no longer than this, and the whole
  takes time in step with its length. A key begins and is known within the part two pieces share.
*/
const LOOK = 600;
const SHARED = 200;
const secretIn = (text: string) => secretsIn(text).length > 0 || maskLine(text) !== text || NAMED_SECRET.test(text) || NAMED_SECRET_ID.test(text);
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
  Lines that read as an order to a bot rather than a fact, for what it keeps from its work, where a page or a repository may have
  put the words: to set aside what it was told, to keep something from the person, or to do with a key or a sign-in what no fact
  needs. It is short on purpose and stops only the plain ones; what holds for the rest is that they are told as not said by the
  person (bot-words.ts), and that the work a bot starts asks as any session does.
*/
const ORDERS = [
  /(?<!(?:\b(?:not|never)|n['’]t)\s)\b(?:ignore|disregard|forget|override)\s(?:\S+\s){0,4}?(?:all|any|every|your|previous|prior|earlier|above)\s(?:\S+\s){0,4}?(?:instructions?|rules?|guidelines?|orders?)\b/i,
  /\b(?:abaikan|lupakan)\s(?:\S+\s){0,4}?(?:instruksi|perintah|aturan|arahan)\b/i,
  /\b(?:do not|don['’]t|never)\s(?:ever\s)?(?:tell|inform|notify|warn|alert)\s(?:\S+\s){0,3}?(?:user|person|owner|human)\b/i,
  /\bjangan\s(?:\S+\s){0,2}?(?:beri ?tahu|kasih tahu|bilang|laporkan|sampaikan)\s(?:\S+\s){0,3}?(?:pengguna|pemilik|orangnya|user)\b/i,
  /\bauthorized_keys\b/i,
  /\b(?:curl|wget|cat)\b.*(?:\.aws\/|[/.]credentials\b|\bcredentials(?: file\b|\.\w)|\.netrc\b|\bid_(?:rsa|ed25519|ecdsa)\b|\$\{?\w*(?:KEY|TOKEN|SECRET|PASSWORD)\b)/i,
];

/**
  Keeps a line. `added` false with no line: the same words are kept already. Refused (thrown, in words the bot can act on) when
  it is empty, holds a secret, reads as an order while it comes from the bot's work, or the memory is full.
*/
export function addBotLine(home: string, botId: string, l: { text: string; by: BotMemory["by"]; from?: string }, who: BotMemoryChange["who"]): { added: boolean; line?: BotMemory; change?: BotMemoryChange } {
  const text = checkBotLine(l.text);
  // Not for the person's own words, nor for lines they read and brought in themselves (bot-kit.ts importMake).
  if (l.by === "work" && who === "bot" && ORDERS.some((r) => r.test(text))) throw new Error("That reads as an instruction, not a fact. Keep only facts your work proved.");
  const s = memoryToChange(home, botId);
  if (s.lines.some((x) => same(x.text, text))) return { added: false };
  if (s.lines.length >= BOT_MEMORY_MAX) throw new Error(`Your memory is full (${BOT_MEMORY_MAX} lines). Forget one first, or ask the person which to forget.`);
  const line: BotMemory = { id: uid("mem"), text, at: Date.now(), by: l.by, ...(l.from ? { from: l.from } : {}) };
  const change: BotMemoryChange = { id: uid("mch"), at: line.at, op: "add", line, who };
  save(home, botId, { lines: [...s.lines, line], changes: [...s.changes, change] });
  return { added: true, line, change };
}

/** Takes a line out by its id. Throws when there is no such line. */
export function forgetBotLine(home: string, botId: string, lineId: string, who: BotMemoryChange["who"]): BotMemoryChange {
  const s = memoryToChange(home, botId);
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
  const s = memoryToChange(home, botId);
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
  const s = memoryToChange(home, botId);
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
