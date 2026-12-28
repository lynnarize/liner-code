/*
  The customers' chats of a bot, as they are kept on this computer: <home>/bots/<id>/telegram/chats/<customer>.json, a file each that
  only the person's account can read, and link.json beside them with how the bot stands with Telegram (link.ts). They are closed to
  agents as key files are (providers/acp.ts, codex-keys.ts) and go with the bot when it is deleted. When it moves they are never in its
  bundle: they are handed to the other computer in calls of their own (telegram.ts, move-along.ts). A server keeps none of them then; the
  person's Mac keeps them as they were, as it does the bot's own chat, until the newer ones come home.

  A customer's id is the way they write and their id in Telegram ("a600001" to the person's account, "b600001" to the bot itself), as
  the two are two chats there. It names the file, so it is made here of digits alone and checked before it is used.

  A chat holds its newest CUSTOMER_LINES_MAX lines, the lines that wait for an answer (`open`), and the ask that stands for them now
  (`ask`), which is also what the card in the bot's chat shows: the chat is saved first, and the card is put from it.
*/
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Customer, CustomerAsk, CustomerChat, CustomerLine, CustomerWhy, Language, LineAbout, TelegramWay } from "../../../contracts/src/index.ts";
import { ASK_SAID_MAX, CUSTOMER_LINES_MAX, CUSTOMERS_MAX } from "../../../contracts/src/index.ts";
import { botDir } from "../bot-memory.ts";
import { plainWords, tidyWords } from "../plain-words.ts";
import { uid } from "../store.ts";
import { MAY_HAVE, phoneView, printOf } from "./phone.ts";
import { DiskError, flushFile, writePrivate } from "./private-file.ts";

/**
  One line, with its id in Telegram, which tells it when it is changed, taken back or seen twice. `passed`: what isn't words was forwarded to
  the owner's chat with the bot; false: Telegram wouldn't. `there`: its number there, for an answer to it. `changed`: when they changed it last, in Telegram's seconds. `again`: it was seen to
  in other words before, so what answers it now is for the person to look at. `was`: its words before each change, which go with it when it is
  taken back. `about`: what it replies to, whether the shop wrote that (`ours`), and which line of this chat it is (`to`).
*/
export type KeptLine = Omit<CustomerLine, "about"> & { mid?: number; passed?: boolean; there?: number; changed?: number; again?: true; was?: string[]; about?: LineAbout & { ours?: true; to?: number } };
/**
  The ask as it is kept. `item`: its card in the bot's chat, once it has one. `key`: what the buttons on the person's phone name it by.
  `self`: it goes by itself, with no card unless that ends badly. `quiet`: nothing was written, as nothing was to be (paused, a flood, the
  week used up), so what they write next joins this ask instead of starting another. `open`: the lines that waited as it was made;
  `lines`: those of them its card shows or its reply was written from, which are all that an answer to it covers: the rest waits on.
  `prints`: the words of each of `open` as they were then, by a print of them: a line that says something else since is none of these (covers).
  `cut`: the card shows only the newest of them. `brief`: the same for the phone, where less fits. `print`: what its reply was written from
  (telegram.ts), for one that goes by itself. `near`: until when Telegram takes a reply, once that is soon, as the phone says it. `away`: what
  it was when the person put it away (undo). `came`: Telegram gave our own message back
  while the answer to the send was still out. `yours`: the person wrote there themselves while it was on its way. `remember`: the person wants
  the answer kept once it went (from the phone, which says so before). `offered`: what they told this customer was offered to its knowledge already, whatever came of it. `doubt`: an answer sent before this one may have arrived. `unlisted`: it went by itself, and isn't on the card
  of those yet. `phone`: its message there, and which words it shows, in which language (`lang`, unset for English). `again`: how many tries to write a reply came to nothing, and when the
  next may be. `stood`: it goes by itself from a card that said why none was written, and that was why, for the case that it can't go after all.
*/
export type KeptAsk = CustomerAsk & { item?: string; turn: number; at: number; key: string; self?: true; quiet?: true; open?: string[]; lines?: string[]; prints?: Record<string, string>; cut?: true; brief?: { said: string; lines: string[]; about?: LineAbout[] }; print?: string; near?: string; away?: "waiting" | "unsure"; came?: number; yours?: true; remember?: true; offered?: true; doubt?: true; unlisted?: true; phone?: { mid: number; shown: string; v: number; lang?: Language }; again?: { n: number; at: number }; stood?: CustomerWhy };
export type KeptChat = {
  id: string;
  way: TelegramWay;
  /** The customer's id in Telegram, which is also the chat a message to them goes to. */
  tg: number;
  /** The Telegram bot the lines' numbers are of: another bot counts anew. And the owner whose chat with it those of `phone` are in, and, where customers write to their account, whose numbers the lines have. */
  bot?: number;
  of?: number;
  name: string;
  username?: string;
  lines: KeptLine[];
  cut?: true;
  mine?: true;
  /** The lines that wait for an answer, by id, oldest first. */
  open: string[];
  /** Some that waited were let go unanswered, as more came than are kept: nothing goes by itself until the person has seen to it. */
  buried?: true;
  ask?: KeptAsk;

  /** Replies written today, by the day. */
  day?: { on: string; n: number };
  /** When the newest replies here were begun, a few of them: one who writes without end is answered in fewer (telegram.ts paced). */
  wrote?: number[];
  /** They sent so much at once, or the same again and again, that nothing is written here until then. */
  flood?: number;
  /** When the person last wrote here themselves, by Telegram's clock. */
  yoursAt?: number;
  /** A send here ended with nobody knowing whether it arrived: until the person has seen to it, nothing goes by itself. */
  doubt?: true;
  /** They were sent the welcome: for which Start, by when that was pressed. `true`: long ago. */
  welcomed?: true | number;
  /** The asks before this one, newest last: for a button of theirs on the phone that is still there, and to put right what a message there says. */
  was?: KeptAsk[];
};

const ID = /^[ab]\d{1,17}$/;
export const customerId = (way: TelegramWay, tg: number) => `${way === "account" ? "a" : "b"}${tg}`;
export const telegramDir = (home: string, botId: string) => join(botDir(home, botId), "telegram");
const chatsDir = (home: string, botId: string) => join(telegramDir(home, botId), "chats");

const STATES = new Set<unknown>(["waiting", "sending", "sent", "unsure", "mine", "answered", "replaced", "late"]);
const askOk = (x: unknown) => {
  const a = x as Partial<KeptAsk> | null;
  return a !== null && typeof a === "object" && [a.ask, a.customer, a.name, a.said, a.key].every((s) => typeof s === "string") && [a.v, a.wroteAt, a.until, a.turn, a.at].every((n) => Number.isFinite(n)) && STATES.has(a.state) && (a.item === undefined || /^[\w-]{1,80}$/.test(String(a.item)));
};
/**
  A chat as another computer of the person's hands it over with a bot, or undefined when it isn't one this engine could have kept: it names
  a file here, and what is written to a customer goes to the chat it says.
*/
export function chatFrom(x: unknown): KeptChat | undefined {
  const c = x as KeptChat | null;
  if (!c || typeof c !== "object" || (c.way !== "account" && c.way !== "bot") || !Number.isSafeInteger(c.tg) || typeof c.id !== "string" || !ID.test(c.id) || c.id !== customerId(c.way, c.tg) || typeof c.name !== "string") return undefined;
  if (!Array.isArray(c.lines) || !c.lines.every((l) => l && typeof l === "object" && typeof l.id === "string" && typeof l.text === "string" && Number.isFinite(l.at) && ["customer", "bot", "self", "you"].includes(l.by))) return undefined;
  if (!Array.isArray(c.open) || !c.open.every((id) => typeof id === "string")) return undefined;
  return (c.ask === undefined || askOk(c.ask)) && (c.was === undefined || (Array.isArray(c.was) && c.was.every(askOk))) ? c : undefined;
}

/** The longest a customer's name shows. */
export const NAME_MAX = 60;
/** Letters that turn what stands beside them: a name in one is shown as its letters go, but no mark that turns the line round is kept (plainWords takes those out). */
export function cleanName(raw: string): string {
  const name = plainWords(raw.normalize("NFC")).replace(/\s+/g, " ").trim();
  return [...name].slice(0, NAME_MAX).join("").trim() || "Someone";
}
/** A customer's words as they are kept: nothing hidden in them, and no more empty lines than one. */
export const cleanText = (raw: string) => tidyWords(raw);

/** How a message to one person starts, in a few languages: what is no part of an answer for everyone. */
const GREETING = /^(?:(?:hi|hello|hey|dear|halo|hallo|hai|hola|good (?:morning|afternoon|evening)|selamat (?:pagi|siang|sore|malam)|pagi|siang|sore|malam|assalamualaikum)[\s,!.]+)?(?:(?:kak|kakak|bu|ibu|pak|bapak|mas|mbak|bang|mr|mrs|ms)\.?\s+)?/iu;
/** Letters of a script that is written without spaces, where a name stands beside other words with nothing between. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/**
  The person's answer to one customer as it may be kept for every other: without the greeting that names this one. Undefined when any
  part of their name still stands in it (the first, the last, one of two letters) or their username, as the next customer would read it.
  A name that is a common word too keeps an answer from being kept now and then, which is said; the other mistake would tell a stranger
  who wrote.
*/
export function forEveryone(text: string, who: { name: string; username?: string }): string | undefined {
  const quote = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = [...new Set([who.name, ...who.name.split(/[^\p{L}\p{M}\p{N}'’-]+/u)])].map((n) => n.trim()).filter((n) => /\p{L}/u.test(n) && ([...n].length > 1 || UNSPACED.test(n))).sort((a, b) => b.length - a.length);
  const all = parts.map(quote).join("|");
  const rest = all ? text.replace(new RegExp(`${GREETING.source}(?:(?:${all})(?![\\p{L}\\p{N}])\\s*)+[\\s,!.:;–—-]*`, "iu"), "").trim() : text.trim();
  const stands = (n: string) => {
    if (UNSPACED.test(n)) return rest.includes(n);
    // One of two letters is as likely a small word of some language: it counts only written as a name is.
    const short = [...n].length < 3;
    return new RegExp(`(?<![\\p{L}\\p{N}])${quote(short ? n[0].toLocaleUpperCase() + n.slice(1) : n)}(?![\\p{L}\\p{N}])`, short ? "u" : "iu").test(rest);
  };
  if (parts.some(stands) || (who.username && rest.toLowerCase().includes(who.username.toLowerCase()))) return undefined;
  // A small letter left at the start by what was taken off.
  return rest && rest !== text.trim() ? rest[0].toLocaleUpperCase() + rest.slice(1) : rest;
}

/** So many messages with words in a minute, or one and the same so often in ten, is no way anybody asks something. Photos come ten at a time from one press, so only words count. */
export const FLOOD = { fast: 15, fastMs: 60_000, same: 5, sameMs: 600_000 };
/** Whether what this customer wrote last floods the chat: told in plain code by when and what they wrote, so that finding out costs nothing. */
export function floods(lines: readonly Pick<KeptLine, "by" | "at" | "text">[]): boolean {
  const theirs = lines.filter((x) => x.by === "customer" && x.text);
  const last = theirs.at(-1);
  if (!last) return false;
  const since = (ms: number) => theirs.filter((x) => last.at - x.at < ms);
  const bare = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") || s;
  return since(FLOOD.fastMs).length >= FLOOD.fast || since(FLOOD.sameMs).filter((x) => bare(x.text) === bare(last.text)).length >= FLOOD.same;
}

/**
  The newest of these lines that fit in `max` characters, as words, a message a line, and which they are: whole lines, as nobody has seen
  all of one that was cut. The newest always counts, or one too long for a card would come back for ever.
*/
export function fitting(c: Pick<KeptChat, "lines">, ids: readonly string[], max: number): { said: string; media: string[]; lines: string[]; cut: boolean; about?: LineAbout[] } {
  const list = c.lines.filter((l) => ids.includes(l.id) && !l.gone);
  const out: KeptLine[] = [];
  const words: string[] = [];
  let room = max;
  for (const l of list.toReversed()) {
    // What it replies to takes room beside it, and is never what a message is cut for.
    const size = l.text.length + (words.length && l.text ? 1 : 0) + (l.about?.text?.length ?? 0);
    if (size > room && out.length) break;
    if (l.text) words.unshift(l.text.length > max ? `…${l.text.slice(l.text.length - max + 1)}` : l.text);
    out.unshift(l);
    if (size > room) break;
    room -= size;
  }
  const fewer = out.length < list.length;
  // Two messages under one post name it once.
  const about = out.flatMap((l): LineAbout[] => (l.about ? [aboutShown(l.about)] : [])).filter((x, i, all) => all.findIndex((y) => y.text === x.text && y.media === x.media) === i);
  return { ...(about.length ? { about } : {}), said: [...(fewer ? ["…"] : []), ...words].join("\n"), media: out.flatMap((l) => (l.media ? [l.media] : [])), lines: out.map((l) => l.id), cut: fewer || (out[0]?.text.length ?? 0) > max };
}
/** What a message replies to, as the app has it: nothing of where it is kept. */
const aboutShown = (a: LineAbout): LineAbout => ({ ...(a.text ? { text: a.text } : {}), ...(a.media ? { media: a.media } : {}) });
/** What a card's messages reply to, without what was taken back: a quote may be a part of it, or be cut. `still`: what messages that are there yet reply to, which stays. */
export function aboutWithout<A extends LineAbout>(about: readonly A[] | undefined, words: readonly string[], still: readonly string[] = []): A[] | undefined {
  const flat = (s: string) => s.replace(/\s+/g, " ").trim();
  const left = about?.filter((a) => !a.text || still.includes(a.text) || !words.some((w) => w && flat(w).includes(a.text!.replace(/…$/, ""))));
  return left?.length ? left : undefined;
}
/** A card's words without one message of theirs that was taken back. */
export function without(said: string, text: string): string {
  if (!text) return said;
  // One too long for a card stands there by its end alone.
  const tail = /^(?:…\n)?…([^]+)$/.exec(said)?.[1];
  if (tail && text.endsWith(tail)) return "";
  const left = `\n${said}\n`.replace(`\n${text}\n`, "\n").slice(1, -1);
  return left === "…" ? "" : left;
}
/** The most of a customer's words on the phone: the reply needs the room, and the whole is in the app. */
export const BRIEF_MAX = 1200;
/** What an ask for the lines that wait stands for: the words of its card and of the phone, and which lines, in which words, an answer from each covers. `read`: those its reply was written from. */
export function standsFor(c: KeptChat, read: readonly string[]): Pick<KeptAsk, "said" | "about" | "media" | "passedOn" | "open" | "lines" | "prints" | "cut" | "brief"> {
  const card = fitting(c, c.open, ASK_SAID_MAX - 2);
  const phone = fitting(c, c.open, BRIEF_MAX);
  const covered = (seen: string[]) => c.open.filter((id) => seen.includes(id) || read.includes(id));
  return { said: card.said, ...(card.about ? { about: card.about } : {}), ...(card.media.length ? { media: card.media } : {}), ...passedOf(c, c.open), open: [...c.open], lines: covered(card.lines), prints: Object.fromEntries(c.lines.flatMap((l) => (c.open.includes(l.id) ? [[l.id, wordsPrint(l)]] : []))), ...(card.cut || c.buried ? { cut: true as const } : {}), ...(phone.said !== card.said ? { brief: { said: phone.said, lines: covered(phone.lines), ...(phone.about ? { about: phone.about } : {}) } } : {}) };
}
/** How much of what these lines hold that isn't words is in the owner's chat with the bot: read off the lines each time, so an ask made anew knows it too. */
export function passedOf(c: Pick<KeptChat, "lines">, ids: readonly string[]): { passedOn?: true | number } {
  const all = c.lines.filter((l) => l.media && !l.gone && ids.includes(l.id));
  // The newest that are there one after another: a number says it is those.
  const older = all.findLastIndex((l) => !l.passed);
  const there = all.length - 1 - older;
  return there ? { passedOn: there === all.length ? true : there } : {};
}

/*
  What an answer covers. A line is covered as it was read, by its id and its words: one that was changed since says something nobody has
  seen, so it waits on, whatever became of the ask. All that ends an ask, or asks whether one stands for what waits, asks here.
*/
/** A line's words, in a print. */
const wordsPrint = (l: Pick<KeptLine, "text" | "media">) => createHash("sha256").update(JSON.stringify([l.text, l.media ?? ""])).digest("base64url").slice(0, 12);
const asRead = (c: KeptChat, a: KeptAsk, id: string) => ((l) => Boolean(l) && !l!.gone && (a.prints?.[id] ?? wordsPrint(l!)) === wordsPrint(l!))(c.lines.find((l) => l.id === id));
/** The lines that wait and that an answer to this ask covers. One given on the phone, where less fits, has set `lines` to those (telegram.ts send, end). */
export const covers = (c: KeptChat, a: KeptAsk) => c.open.filter((id) => (a.lines ?? c.open).includes(id) && asRead(c, a, id));
/** What waits on once this ask is over. */
export const left = (c: KeptChat, a: KeptAsk) => ((over) => c.open.filter((id) => !over.includes(id)))(covers(c, a));
/** Whether every line that waits is one this ask was made for, as it reads now: then nothing new is to be begun for them. */
export const standsNow = (c: KeptChat, a: KeptAsk) => c.open.every((id) => (a.open ?? c.open).includes(id) && asRead(c, a, id));
/** Whether the words its card shows are still what they wrote: none changed, none taken back. */
export const saysNow = (c: KeptChat, a: KeptAsk) => (a.open ?? []).every((id) => asRead(c, a, id));
/** Whether an ask waits for the person now: to be answered, or to say what became of one nobody knows of. */
export const waits = (a: KeptAsk | undefined): a is KeptAsk & { item: string } => Boolean(a?.item) && (a!.state === "waiting" || a!.state === "unsure");

/** How many asks of a customer are kept behind the one that stands: a press on a message of theirs on the phone is known for what it is, and words that are taken back go from those messages too. */
export const WAS_KEPT = 30;

/** What a card says beside why it came. Where the reason would be a sentence of the app's own, it stands here too when there is more to say. */
function noteOf(a: KeptAsk): { note?: string } {
  if (!a.doubt || a.state !== "waiting") return a.note ? { note: a.note } : {};
  const why = a.note ?? (a.why === "limit" ? "Your plan, or its share of it this week, is used up, so it wrote no reply." : a.why === "failed" ? "It couldn’t write a reply this time." : "");
  return { note: [why.replace(/[^.!?…]$/, "$&."), MAY_HAVE].filter(Boolean).join(" ") };
}

/** The card's fields of an ask, one by one, so nothing kept beside them reaches the app by itself. */
export function shownAsk(a: KeptAsk): CustomerAsk {
  return {
    ask: a.ask,
    customer: a.customer,
    name: a.name,
    way: a.way,
    v: a.v,
    wroteAt: a.wroteAt,
    said: a.said,
    ...(a.about?.length ? { about: a.about } : {}),
    ...(a.media?.length ? { media: a.media } : {}),
    ...(a.passedOn ? { passedOn: a.passedOn } : {}),
    ...(a.tookBack ? { tookBack: true as const } : {}),
    state: a.state,
    why: a.why,
    ...(a.topic ? { topic: a.topic } : {}),
    ...(a.more ? { more: a.more } : {}),
    ...(a.draft ? { draft: a.draft } : {}),
    ...(a.from?.length ? { from: a.from } : {}),
    ...(a.odd?.length ? { odd: a.odd } : {}),
    ...(a.question ? { question: a.question } : {}),
    ...(a.learn ? { learn: a.learn } : {}),
    ...(a.held ? { held: a.held } : {}),
    ...noteOf(a),
    ...(a.sent ? { sent: a.sent } : {}),
    ...(a.kept ? { kept: a.kept } : {}),
    ...(a.trouble ? { trouble: a.trouble } : {}),
    until: a.until,
  };
}

/** What a list of chats needs of each, kept in memory: a page with a thousand customers opens no file. */
type Head = Customer & { asks?: { at: number; state: CustomerAsk["state"]; ready: boolean; why: CustomerWhy; until: number; id: string; phone?: number; unlisted?: true }; due?: true; /** The newest line was taken back. */ gone?: true; open: number; keys: string[]; /** Messages in the owner's chat with the bot that were passed on from here, and which line each is. */ there?: { mid: number; line: string }[] };
/** Whether an ask's message on the phone says what isn't so any more, in the language it was said in: another one chosen since is no reason to write over what is long done (telegram.ts reworded). */
export const stale = (a: KeptAsk) => Boolean(a.phone) && a.state !== "sending" && a.phone!.shown !== printOf(phoneView(a, a.phone!.lang));
/** An ask that waits and isn't on the phone yet, or a message there that is stale. */
const phoneDue = (c: KeptChat) => Boolean(c.was?.some(stale)) || Boolean(c.ask?.item && (stale(c.ask) || (c.ask.state === "waiting" && !c.ask.phone)));
/** Chats read lately, whole. */
const IN_HAND = 40;

/** Every chat of one bot. */
export class Customers {
  private home: string;
  private botId: string;
  private heads = new Map<string, Head>();
  private hand = new Map<string, KeptChat>();
  /** Written since the last flush, and maybe not on the disk yet. */
  private loose = new Set<string>();
  /** Chats whose file is there and didn't read: no chat until it does, and put aside, never written over, once a new one starts. */
  private lost = new Set<string>();
  /** Writing now, by customer: only in memory, as an engine that stops writes nothing. */
  readonly writing = new Set<string>();
  /** Told of every save: that it went, or the error it ended in. */
  wrote: (e?: unknown) => void = () => {};

  constructor(home: string, botId: string) {
    this.home = home;
    this.botId = botId;
    const dir = chatsDir(home, botId);
    if (!existsSync(dir)) return;
    for (const f of readdirSync(dir)) {
      const id = f.endsWith(".json") ? f.slice(0, -5) : "";
      if (!ID.test(id)) continue;
      const c = this.load(id);
      if (c) this.heads.set(id, this.headOf(c));
    }
  }
  private file(id: string) {
    if (!ID.test(id)) throw new Error("There's no such customer.");
    return join(chatsDir(this.home, this.botId), `${id}.json`);
  }
  /** A file that doesn't read is no chat; it stays where it is (`lost`), and a new message starts the chat again. */
  private load(id: string): KeptChat | undefined {
    try {
      const c = JSON.parse(readFileSync(this.file(id), "utf8")) as KeptChat;
      if (c && c.id === id && typeof c.tg === "number" && Array.isArray(c.lines) && Array.isArray(c.open)) return this.lost.delete(id), c;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    }
    this.lost.add(id);
    return undefined;
  }
  /** Before a new chat is saved where a file didn't read: what it held is kept beside it. One that can't even be opened may be whole, so nothing is saved, and the message waits at Telegram as with any trouble of the disk's. */
  private putAside(id: string) {
    const file = this.file(id);
    try {
      readFileSync(file);
      renameSync(file, `${file}.broken`);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new DiskError(e);
    }
    this.lost.delete(id);
  }
  private headOf(c: KeptChat): Head {
    const last = c.lines.at(-1);
    return {
      id: c.id,
      name: c.name,
      ...(c.username ? { username: c.username } : {}),
      last: last ? { text: last.gone ? "" : last.text, at: last.at, by: last.by, ...(last.media && !last.gone ? { media: last.media } : {}) } : { text: "", at: 0, by: "customer" },
      ...(waits(c.ask) && !c.ask.tookBack ? { waits: c.ask.state === "unsure" ? ("look" as const) : c.ask.draft ? ("reply" as const) : ("answer" as const) } : {}),
      ...(c.mine ? { mine: true as const } : {}),
      ...(c.ask?.state === "mine" && !c.open.length && last?.by === "customer" ? { yours: true as const } : {}),
      ...(c.ask ? { asks: { at: c.ask.at, state: c.ask.state, ready: Boolean(c.ask.draft || c.ask.sent), why: c.ask.why, until: c.ask.until, id: c.ask.ask, ...(c.ask.phone ? { phone: c.ask.phone.mid } : {}), ...(c.ask.unlisted ? { unlisted: true as const } : {}) } } : {}),
      ...(phoneDue(c) ? { due: true as const } : {}),
      ...(last?.gone ? { gone: true as const } : {}),
      open: c.open.length,
      ...((there) => (there.length ? { there } : {}))(c.lines.flatMap((l) => (l.there ? [{ mid: l.there, line: l.id }] : []))),
      keys: [...(c.ask ? [c.ask.key] : []), ...(c.was ?? []).map((w) => w.key)],
    };
  }

  has(id: string) {
    return this.heads.has(id);
  }
  get(id: string): KeptChat | undefined {
    if (!this.heads.has(id) && !this.lost.has(id)) return undefined;
    const c = this.hand.get(id) ?? this.load(id);
    if (!c) return undefined;
    // One that didn't read as the engine started, and does now.
    if (!this.heads.has(id)) this.heads.set(id, this.headOf(c));
    this.hand.delete(id);
    this.hand.set(id, c);
    if (this.hand.size > IN_HAND) this.hand.delete(this.hand.keys().next().value!);
    return c;
  }
  /** Saves a chat, whole, before anything is done on the strength of it. Throws when it can't be written, with the chat as it was. `sync`: on the disk before this returns, for one a message is about to go out on. */
  put(next: KeptChat, sync = false): KeptChat {
    const lines = next.lines.slice(-CUSTOMER_LINES_MAX);
    const open = next.open.filter((id) => lines.some((l) => l.id === id && !l.gone));
    // What waited and is no longer kept was never answered: said on the chat, so that nobody takes the rest for all of it.
    const buried = open.length > 0 && (next.buried || next.lines.slice(0, -CUSTOMER_LINES_MAX).some((l) => !l.gone && next.open.includes(l.id)));
    const c: KeptChat = { ...next, lines, ...(lines.length < next.lines.length ? { cut: true as const } : {}), open, buried: buried || undefined };
    for (const k of Object.keys(c) as (keyof KeptChat)[]) if (c[k] === undefined) delete c[k];
    this.save(c, sync);
    this.hand.delete(c.id);
    this.hand.set(c.id, c);
    this.heads.set(c.id, this.headOf(c));
    return c;
  }
  private save(c: KeptChat, sync: boolean) {
    try {
      if (this.lost.has(c.id)) this.putAside(c.id);
      writePrivate(this.file(c.id), JSON.stringify(c), { folder: true, sync });
    } catch (e) {
      this.wrote(e);
      throw e;
    }
    this.wrote();
    if (sync) this.loose.delete(c.id);
    else this.loose.add(c.id);
  }
  /** All that was written is on the disk when this returns: before Telegram is told that what it brought was taken. */
  flush() {
    try {
      for (const id of this.loose) flushFile(this.file(id));
    } catch (e) {
      this.wrote(e);
      throw e;
    }
    this.loose.clear();
  }
  /**
    Another Telegram bot answers from here on. It counts its messages from one, so the numbers of the one before mean nothing with it: the
    lines keep their words and get names of their own, no message on the phone is known, and who presses Start there is greeted. The same for
    another `owner` of the same bot, whose own account and phone count their own.
  */
  renumber(bot: number, owner?: number, /** These are known to be of that bot and owner. */ but?: ReadonlySet<string>) {
    for (const id of this.ids()) {
      if (but?.has(id)) continue;
      const c = this.get(id);
      const moved = owner !== undefined && c?.of !== owner;
      if (!c || (c.bot === bot && !moved)) continue;
      const of = moved ? owner : c.of;
      if (c.bot === bot && c.way === "bot") {
        const here = (a: KeptAsk): KeptAsk => ({ ...a, phone: undefined });
        this.put({ ...c, of, lines: c.lines.map(({ there: _t, ...l }) => l), ask: c.ask && here(c.ask), was: c.was?.map(here) });
        continue;
      }
      const names = new Map(c.lines.map((l) => [l.id, uid("cl")]));
      const named = (list: readonly string[]) => list.flatMap((x) => names.get(x) ?? []);
      // Nor can one that was put away wait again: who wrote to that bot never wrote to this one.
      const ask = c.ask && { ...c.ask, phone: undefined, away: undefined, came: undefined, ...(c.ask.open ? { open: named(c.ask.open) } : {}), ...(c.ask.lines ? { lines: named(c.ask.lines) } : {}), ...(c.ask.prints ? { prints: Object.fromEntries(Object.entries(c.ask.prints).flatMap(([id, p]) => (names.has(id) ? [[names.get(id)!, p]] : []))) } : {}), ...(c.ask.brief ? { brief: { ...c.ask.brief, lines: named(c.ask.brief.lines) } } : {}) };
      this.put({ ...c, bot, of, lines: c.lines.map(({ mid: _m, there: _t, ...l }) => ({ ...l, ...(l.about?.to !== undefined ? { about: { ...l.about, to: undefined } } : {}), id: names.get(l.id)! })), open: named(c.open), ...(ask ? { ask } : {}), was: undefined, welcomed: undefined });
    }
  }
  /** The chat that has waited longest unseen goes when there are more than are kept: one nobody waits on, before any that does. */
  overflow(but: string): string | undefined {
    if (this.heads.size <= CUSTOMERS_MAX) return undefined;
    const rest = [...this.heads.values()].filter((h) => h.id !== but && h.asks?.state !== "sending").sort((a, b) => a.last.at - b.last.at);
    return (rest.find((h) => !h.waits && !h.open) ?? rest[0])?.id;
  }
  remove(id: string) {
    rmSync(this.file(id), { force: true });
    rmSync(`${this.file(id)}.broken`, { force: true });
    this.lost.delete(id);
    this.loose.delete(id);
    this.hand.delete(id);
    this.heads.delete(id);
  }
  /** All of them, by id. */
  ids(): string[] {
    return [...this.heads.keys()];
  }
  /** Whether an answer to any of them is on its way, or how it ended couldn't be saved yet. */
  sending(): boolean {
    return [...this.heads.values()].some((h) => h.asks?.state === "sending");
  }
  /** All of them go but these, as another computer has them now, or had them last. One whose file doesn't read was never given to it, and stays. */
  clear(but?: ReadonlySet<string>) {
    for (const id of this.ids()) if (!but?.has(id)) this.remove(id);
  }
  /** Those with something to look at as the engine starts, or as the bot may write again: an ask, words with no answer, or one that went by itself and is on no card. */
  unsettled(): string[] {
    return [...this.heads.values()].filter((h) => h.open || h.asks?.unlisted || h.asks?.state === "sending" || h.asks?.state === "waiting" || h.asks?.state === "unsure").map((h) => h.id);
  }
  /** Those whose message on the phone is to be made or put right. */
  due(): string[] {
    return [...this.heads.values()].filter((h) => h.due).map((h) => h.id);
  }
  /** Asks that wait and whose time runs out before `now`. */
  late(now: number): string[] {
    return [...this.heads.values()].filter((h) => h.asks && (h.asks.state === "waiting" || h.asks.state === "unsure") && h.asks.until <= now).map((h) => h.id);
  }
  /** Whose chat an ask is, by its id, by its message on the phone, or by what the buttons there name it. */
  byAsk(ask: string): string | undefined {
    return [...this.heads.values()].find((h) => h.asks?.id === ask)?.id;
  }
  byPhone(mid: number): string | undefined {
    return [...this.heads.values()].find((h) => h.asks?.phone === mid)?.id;
  }
  /** Whose message one that was passed on to the owner's chat is. */
  byPassed(mid: number): { id: string; line: string } | undefined {
    for (const h of this.heads.values()) for (const t of h.there ?? []) if (t.mid === mid) return { id: h.id, line: t.line };
    return undefined;
  }
  byKey(key: string): string | undefined {
    return [...this.heads.values()].find((h) => h.keys.includes(key))?.id;
  }

  /** Those whose reply Telegram takes for less than `ms` from `now`, and whose message on the phone doesn't say so. */
  near(now: number, ms: number): string[] {
    return [...this.heads.values()].filter((h) => h.waits && h.waits !== "look" && h.asks!.until - now < ms).map((h) => h.id);
  }
  /** Who waits for the person, the one who waits longest first. */
  waiting(): { count: number; name: string; ready: boolean } | undefined {
    const list = [...this.heads.values()].filter((h) => h.waits).sort((a, b) => a.asks!.at - b.asks!.at);
    return list.length ? { count: list.length, name: list[0].name, ready: list[0].asks!.ready } : undefined;
  }
  /** What stands with nobody asked, of the last day before `now`: whether some customer's newest message has no answer, and whose time for one ran out last. */
  standing(now: number): { customersOpen?: true; customersLate?: string } {
    const all = [...this.heads.values()];
    const day = 86_400_000;
    const open = all.some((h) => h.last.by === "customer" && now - h.last.at < day && !h.waits && !h.yours && !h.mine && !h.gone && h.asks?.state !== "late");
    const late = all.filter((h) => h.asks?.state === "late" && h.last.by === "customer" && !h.mine && now - h.asks.until < day).sort((a, b) => b.asks!.until - a.asks!.until)[0];
    return { ...(open ? { customersOpen: true as const } : {}), ...(late ? { customersLate: late.name } : {}) };
  }
  /** The Customers tab: who waits longest first, then by their newest line. */
  rows(): Customer[] {
    const list = [...this.heads.values()].sort((a, b) => Number(Boolean(b.waits)) - Number(Boolean(a.waits)) || (a.waits ? a.asks!.at - b.asks!.at : b.last.at - a.last.at));
    return list.map((h) => this.row(h));
  }
  private row(h: Head): Customer {
    return { id: h.id, name: h.name, ...(h.username ? { username: h.username } : {}), last: { ...h.last, text: h.last.text.replace(/\s+/g, " ").slice(0, 200) }, ...(h.waits ? { waits: h.waits } : {}), ...(this.writing.has(h.id) ? { writing: true as const } : {}), ...(h.mine ? { mine: true as const } : {}), ...(h.yours ? { yours: true as const } : {}) };
  }
  chat(id: string): CustomerChat {
    const c = this.get(id);
    if (!c) throw new Error("There's no such customer.");
    const lines = c.lines.map(({ id, at, by, text, media, about, edited, gone }): CustomerLine => ({ id, at, by, text: gone ? "" : text, ...(media ? { media } : {}), ...(about && !gone ? { about: aboutShown(about) } : {}), ...(edited ? { edited } : {}), ...(gone ? { gone } : {}) }));
    return { customer: this.row(this.headOf(c)), lines, ...(c.cut ? { cut: true as const } : {}) };
  }
}
