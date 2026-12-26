/*
  The words of the customers' parts of a bot's chat (CustomerCard, CustomersDone, CustomersTab, CustomerChat), its row in the lists,
  and what is kept of a reply the person is writing, apart from React and with no alias imports, so plain Node can test it
  (engine/test/telegram-chat-ui.test.ts).

  A customer's name and words are a stranger's. They are only ever drawn as plain text, with what hides or turns a line taken out
  (seen), and every sentence of Liner Code's own that holds a name is made here, where the name is short and kept to its own direction.
*/
import type { Bot, BotTelegram, Customer, CustomerDone, CustomerLine, CustomerSource, Item, LineAbout, RpcParams, TelegramWay } from "../../../../../contracts/src/index.ts";
import { TELEGRAM_TEXT_MAX, withoutKeys } from "../../../../../contracts/src/index.ts";
import { locale } from "../../lang.ts";
import { andList as and } from "../../list-words.ts";
import { hhmm } from "../../when.ts";

export type Ask = Extract<Item, { kind: "customerask" }>;
export type Done = Extract<Item, { kind: "customersdone" }>;

/* ---------- A stranger's words ---------- */

/** What shows as nothing or turns the words beside it: controls, marks of direction, blank letters. The joiner and the selector an emoji is made of stay. */
const UNSEEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u206f\u2800\u3164\ufe00-\ufe0e\ufeff\uffa0\ufff9-\ufffb]|[\u{e0000}-\u{e0fff}]/gu;
/** A stranger's words as they are drawn: nothing hidden in them, and no run of empty lines that would push something out of sight or make a gap that looks like the card's own. */
export const seen = (text: string) =>
  text
    .replace(/\r\n?|[\u2028\u2029]/g, "\n")
    .replace(UNSEEN, "")
    .replace(/[ \t\u00a0]+$/gm, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
const oneLine = (text: string) => seen(text).replace(/\s+/g, " ");

/** The most of a name a sentence of Liner Code's holds: a name is a stranger's to choose, and a long one could read as a sentence itself. */
const NAME_MAX = 24;
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
/** A customer's name whole, on one line, for where it stands alone. */
export const nameOf = (name: string) => oneLine(name) || "A customer";
/** A customer's name in a sentence: short, and one that is written from right to left kept from turning what stands round it. */
export function shortName(name: string): string {
  const all = nameOf(name);
  const cut = [...all].length > NAME_MAX ? `${[...all].slice(0, NAME_MAX - 1).join("").trimEnd()}…` : all;
  return RTL.test(cut) ? `\u2068${cut}\u2069` : cut;
}
/** The letter in a customer's circle: the first letter or number of the name, else none and the circle has a face. */
export const letterOf = (name: string) => /[\p{L}\p{N}]/u.exec(nameOf(name))?.[0].toUpperCase() ?? "";
/** The circle's colour, 1 to 6 (customers.css), by the customer's id, so it stays theirs whatever they are called. */
export function hueOf(id: string): number {
  let n = 7;
  for (const c of id) n = (n * 31 + c.codePointAt(0)!) >>> 0;
  return (n % 6) + 1;
}

/** What they sent that isn't words, by the engine's name for it (engine/src/telegram/telegram.ts MEDIA), which is what is kept. */
const MEDIA: Record<string, string> = { photo: "photo", GIF: "GIF", video: "video", "video message": "video message", "voice message": "voice message", "audio file": "audio file", file: "file", sticker: "sticker", contact: "contact", location: "location", poll: "poll", story: "story", game: "game", checklist: "checklist", gift: "gift", invoice: "invoice", message: "message", "message it can't read": "message it can't read", "message with no words in it": "message with no words in it" };
/** More than one of those whose plural isn't made with an "s" at the end. */
const MANY: Record<string, string> = { "message it can't read": "messages it can't read", "message with no words in it": "messages with no words in them" };
/** "a photo and 2 voice messages", from what they sent that isn't words. `the`: at the start of a sentence about it, "The photo and 2 voice messages". */
export function mediaWords(media: readonly string[], the = false): string {
  const many = new Map<string, number>();
  for (const m of media) many.set(m, (many.get(m) ?? 0) + 1);
  const all = and([...many].map(([m, n], i) => {
    const one = MEDIA[m] ?? m;
    const some = n > 1 ? MANY[m] : undefined;
    if (some) return the && !i ? `The ${n} ${some}` : `${n} ${some}`;
    if (the && !i) return n > 1 ? `The ${n} ${one}s` : `The ${one}`;
    return n > 1 ? `${n} ${one}s` : /^[aeiou]/i.test(one) ? `an ${one}` : `a ${one}`;
  }));
  return the ? all.charAt(0).toUpperCase() + all.slice(1) : all;
}
/** What a message of theirs replies to, in the line over it: "Ini ready kak?" says nothing without it. */
export const aboutLine = (a: LineAbout) => (a.text ? `Replying to: ${oneLine(a.text)}` : `Replying to ${mediaWords([a.media ?? "message"])}`);

/* ---------- When ---------- */

const MIN = 60_000;
const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
/** "Just now", "2 min ago", then the time, with its day once that isn't today. */
export function agoWords(at: number, now: number): string {
  const min = Math.floor((now - at) / MIN);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  if (midnight(at) === midnight(now)) return hhmm(at);
  const days = Math.round((midnight(now) - midnight(at)) / 86_400_000);
  return `${days === 1 ? "Yesterday" : new Date(at).toLocaleDateString(locale("en-GB"), { weekday: "short", day: "numeric", month: "short" })} ${hhmm(at)}`;
}

/* ---------- The card ---------- */

/** What it is about, beside the name, for the ones that always come to the person. */
const TOPIC: Partial<Record<NonNullable<Ask["topic"]>, string>> = { refund: "Refund", complaint: "Complaint", discount: "Discount" };
/** When they wrote the last of it, not when the card came: it can come hours later. A card saved before that was kept has its own time. */
export const wroteAt = (it: Pick<Ask, "at"> & { wroteAt?: number }) => it.wroteAt ?? it.at;
/** Which way they write; a card saved before that was kept is of the only way whose cards could be answered in Telegram. */
export const wayOf = (it: { way?: TelegramWay }): TelegramWay => it.way ?? "account";
/** Beside the name: what it is about when that is why it came, and when they wrote. */
export const headWords = (it: Ask, now: number) => [it.why === "topic" && it.topic ? TOPIC[it.topic] : undefined, agoWords(wroteAt(it), now)].filter(Boolean).join(" · ");
/** Said while little of the time Telegram gives is left. At the bot itself there is no such end. */
const SOON_MS = 3 * 3_600_000;
export const untilWords = (it: Pick<Ask, "until"> & { way?: TelegramWay }, now: number) => (wayOf(it) === "account" && it.until > now && it.until - now <= SOON_MS ? `Telegram takes a reply until ${hhmm(it.until)}` : undefined);

/** "From Prices and shipping.txt and an answer you gave": what the reply rests on. */
export function fromWords(from: readonly CustomerSource[] | undefined): string | undefined {
  if (!from?.length) return undefined;
  const files = [...new Set(from.flatMap((x) => (x.kind === "file" ? [oneLine(x.name)] : [])))];
  const answers = from.filter((x) => x.kind === "answer").length;
  return `From ${and([...files, ...(answers ? [answers === 1 ? "an answer you gave" : `${answers} answers you gave`] : [])])}`;
}

/** What they sent that isn't words, and where it is to be seen: in your own chat with them, or, when they write to the bot itself, in yours with the bot once it was passed on there. */
export function mediaLine(it: Pick<Ask, "media" | "passedOn"> & { way?: TelegramWay }, t: Pick<BotTelegram, "username" | "phone"> | undefined): string | undefined {
  if (!it.media?.length) return undefined;
  const sent = `Sent ${mediaWords(it.media)}`;
  if (wayOf(it) === "account") return sent;
  // Only the newest of many go there.
  if (typeof it.passedOn === "number" && t) return `${sent}. The newest ${it.passedOn > 1 ? `${it.passedOn} are` : "one is"} in your chat with @${t.username}`;
  if (it.passedOn && t) return `${mediaWords(it.media, true)} ${it.media.length > 1 ? "are" : "is"} in your chat with @${t.username}`;
  return `${sent}. It can’t be shown here.${t && !t.phone ? " Turn on Ask me on my phone too to get them there." : ""}`;
}
/** After a send whose end nobody knows. */
export const unsureWords = (it: Pick<Ask, "name"> & { way?: TelegramWay }) => (wayOf(it) === "bot" ? "Telegram didn’t say whether this arrived. If you send it again they may get it twice." : `Telegram didn’t say whether this arrived. Look in your chat with ${shortName(it.name)} before you send it again.`);
/** The press that leaves them without a reply from here: in your own account you go on there yourself; at the bot itself nobody can. */
export const leaveWords = (it: { way?: TelegramWay }) => (wayOf(it) === "bot" ? { name: "Don’t answer", tip: "They get no reply to this" } : { name: "I’ll answer myself", tip: "In Telegram. It leaves this one to you" });
/** What always comes to the person, in the words of its switch. */
const ALWAYS: Partial<Record<NonNullable<Ask["topic"]>, string>> = { refund: "Refunds always come to you", complaint: "Complaints always come to you", discount: "Discounts always come to you", person: "“Are you a bot?” always comes to you" };
type Why = Pick<Ask, "name" | "topic" | "more" | "draft" | "held" | "note" | "about" | "media"> & { why?: Ask["why"]; way?: TelegramWay };
/** Why it came to the person, when that is more than that everything does, and more than the card's own field says; and, beside it, what they should know before they send. */
export function whyWords(it: Why): string | undefined {
  // Where no reply could be written the note is the reason itself.
  const note = it.why === "limit" || it.why === "failed" ? undefined : it.note;
  const why = reasonWords(it);
  return why && note ? `${why.replace(/\.$/, "")}. ${note}` : (why ?? note);
}
function reasonWords(it: Why): string | undefined {
  const who = shortName(it.name);
  if (it.held && it.draft === undefined) return it.held === "paused" ? "It’s paused, so it wrote no reply" : "It writes no replies now, so this one is yours";
  switch (it.why) {
    case "topic":
      return it.topic === "more" ? `Always comes to you: ${oneLine(it.more ?? "") || "you asked for it"}` : it.topic && ALWAYS[it.topic];
    case "media":
      if (!it.media?.length && it.about?.some((a) => !a.text)) return `It can’t see what ${who} replied to${wayOf(it) === "bot" ? "" : ". Look at it in Telegram first"}`;
      // At the bot itself there is no chat to look in: where the photo is, is said beside it (mediaLine).
      return wayOf(it) === "bot" ? undefined : `It can’t see what ${who} sent. Look at it in Telegram first`;
    case "yours":
      return `You were writing to ${who} yourself a moment ago`;
    case "many":
      return `${who} sends a lot of messages, so it writes no replies here for now. That saves your tokens`;
    case "limit":
      return it.note ?? "Your plan, or its share of it this week, is used up, so it wrote no reply";
    case "failed":
      return it.note ?? "It couldn’t write a reply this time";
    case "unknown":
      return it.draft ? "This isn’t in its knowledge" : undefined;
    default:
      return undefined;
  }
}
/** What of the words that would go isn't in its knowledge: what the person took out of them needs no look any more. */
export const oddIn = (it: Pick<Ask, "odd">, text: string) => (it.odd ?? []).filter((o) => text.includes(o));
/** The line that asks for a look before Send. `text`: what would go. A reply the checks held back without naming words says so too, until the person changed it. */
export function oddWords(it: Ask, text: string): string | undefined {
  const odd = oddIn(it, text);
  if (odd.length) return `Not in its knowledge: ${odd.map(oneLine).join(", ")}. Check it before you send.`;
  return it.why === "unsure" && !it.odd?.length && text === it.draft ? "Something in this reply may be wrong. Check it before you send." : undefined;
}
/** What the empty field of a card with no reply asks. */
export const askWords = (it: Ask) => (it.why === "unknown" ? `I don’t know this one. What should I tell ${shortName(it.name)}?` : `What should I tell ${shortName(it.name)}?`);
/** Whether another try could bring a reply. */
export const canAgain = (it: Pick<Ask, "why" | "draft">) => !it.draft && (it.why === "limit" || it.why === "failed");

/** Why these words can't go as they are, said under them. Never cut to fit: what was typed stays. */
export function tooLong(text: string): string | undefined {
  const over = text.trim().length - TELEGRAM_TEXT_MAX;
  return over > 0 ? `Too long for one message in Telegram, by ${over} ${over === 1 ? "letter" : "letters"}` : undefined;
}

/** Behind how an ask ended, once what the person said there was added (LearnCard). */
const ADDED = ", and added to its knowledge";
/** Why what is offered to its knowledge has to be changed first: every customer may be told it. */
export function checkWords(it: Pick<Ask, "name">, check: NonNullable<Ask["learn"]>["check"]): string | undefined {
  const who = shortName(it.name);
  if (check === "name") return `${who}’s name is in it. Any customer may be told this, so take it out first.`;
  if (check === "theirs") return `This is about ${who}’s own order, number or address. Take that out first.`;
  if (check === "day") return "It speaks of a day like tomorrow. Write the date instead.";
  if (check === "date") return "It names a day with no month. Write the month too.";
  return undefined;
}
/**
  The one line a settled card is, and its sign. Undefined while it is a card. A line says Sent only for an ask the engine has as
  sent: `sending` and `unsure` are cards.
*/
export function settledWords(it: Ask): { text: string; sign: "check" | "clock" | "reply" } | undefined {
  const who = shortName(it.name);
  switch (it.state) {
    case "sent":
      return { sign: "check", text: `Sent to ${who}${it.sent?.by === "phone" ? " from your phone" : ""}${it.kept ? ADDED : ""}` };
    case "mine":
      // After a send whose end nobody knows, the person said not to send it again.
      return { sign: "check", text: it.sent ? `Not sent to ${who} again` : wayOf(it) === "bot" ? `Not answered: ${who}` : `You answer ${who} yourself${it.kept ? ADDED : ""}` };
    case "answered":
      return { sign: "check", text: `You answered ${who} in Telegram${it.kept ? ADDED : ""}` };
    case "late":
      return { sign: "clock", text: `Telegram takes no reply from here after 24 hours. Write to ${who} in Telegram` };
    case "replaced":
      return { sign: "reply", text: `${who} wrote again` };
    default:
      return undefined;
  }
}

/** Whether an ask put away can wait again, as it was: only at the bot itself, where nobody can answer otherwise, and while nothing newer of theirs stands. */
export const canUndo = (it: Pick<Ask, "state"> & { way?: TelegramWay }, newer: boolean) => wayOf(it) === "bot" && it.state === "mine" && !newer;

/** Whether a card in the chat waits for the person, or still holds the words they typed for one who wrote again: the newest ask of anybody's. */
export function anyWaits(items: readonly Item[]): boolean {
  const newest = new Map<string, Ask>();
  for (const x of items) if (x.kind === "customerask") newest.set(x.customer, x);
  return [...newest.values()].some((x) => x.state === "replaced" || !settledWords(x));
}

/* ---------- What the person writes on a card ---------- */

/**
  What is typed on a customer's card. It is kept by customer, not by card: when they write again a new ask takes the place of the old
  one, and the words come along to it. `v` and `ask`: the ones the person began under, or last wrote under; `said`: what the customer
  had written then, and `of` the bot's reply then, as numbers (markOf). `open`: their words show, not the bot's.
  `older`: a newer message (`asked`) or a newer reply (`reply`) came since.
*/
export type Typed = { ask: string; v: number; said: number; of: number; text: string; open: boolean; older?: "asked" | "reply"; at: number };
/** What a customer wrote, as a number that changes with it: more of theirs can join a card that is open already, and their words aren't kept with yours. */
const markOf = (words: string) => [...words].reduce((n, c) => (n * 31 + c.codePointAt(0)!) >>> 0, 7);
export const marks = (it: Pick<Ask, "said" | "media" | "draft">) => ({ said: markOf([it.said, ...(it.media ?? [])].join("\n")), of: markOf(it.draft ?? "") });
/** What was typed, as it stands for this ask: words the person had put away don't come along to a newer one. */
export function typedFor(it: Pick<Ask, "ask" | "v" | "draft" | "said" | "media">, was: Typed | undefined): Typed | undefined {
  if (!was) return undefined;
  if (was.ask === it.ask && was.v === it.v) return was;
  if (!was.open || !was.text.trim()) return undefined;
  const now = marks(it);
  return { ...was, ask: it.ask, v: it.v, ...now, older: was.ask !== it.ask || was.said !== now.said ? "asked" : (was.older ?? (it.draft && was.of !== now.of ? "reply" : undefined)) };
}
/**
  Whether what was typed is of an ask that is over: a later one of theirs was answered since (on the phone, say, with this chat not open),
  so the words had their time and must not come back under a new message. `asks`: this customer's, oldest first.
*/
export function wordsOver(asks: readonly Pick<Ask, "ask" | "state">[], it: Pick<Ask, "ask">, typed: Pick<Typed, "ask">): boolean {
  if (typed.ask === it.ask) return false;
  const at = asks.findIndex((a) => a.ask === typed.ask);
  return at < 0 || asks.slice(at).some((a) => a.ask !== it.ask && (a.state === "sent" || a.state === "answered" || a.state === "mine"));
}
/** What you had typed for an ask that ended another way: yours to copy from its line, unless those very words went, or were the bot's. */
export function unsentWords(it: Pick<Ask, "ask" | "state" | "draft" | "sent">, typed: Typed | undefined): string | undefined {
  const text = typed?.ask === it.ask ? typed.text.trim() : "";
  if (!text || text === it.draft?.trim() || (it.state === "sent" && text === it.sent?.text.trim())) return undefined;
  return text;
}
/** The words Send would send, which are the words the card shows. */
export const wordsNow = (it: Pick<Ask, "draft">, typed: Typed | undefined) => (it.draft === undefined || typed?.open ? (typed?.text ?? "") : it.draft);
/** Whether an old card still holds words of the person's, so it stays open until the new one is there to take them. */
export const holdsWords = (it: Pick<Ask, "ask" | "draft">, typed: Typed | undefined) => Boolean(typed && typed.ask === it.ask && typed.open && typed.text.trim() && typed.text !== it.draft);
/** What a card says over words that were begun before something newer came. */
export const olderWords = (it: Pick<Ask, "name">, older: Typed["older"]) => (older === "asked" ? `${shortName(it.name)} wrote again since you began this. Read it before you send.` : older === "reply" ? "There’s a newer reply since you began this." : undefined);

/**
  How a waiting card stands: the words it shows, which are the words that go, and which presses it takes. `pressed`: a press of the
  person's the engine hasn't answered yet. `writes`: a reply is being written anew. `held`: an old card that only keeps their words.
*/
export function cardNow(it: Ask, typed: Typed | undefined, o: { pressed?: "send" | "mine" | "again" | null; writes?: boolean; held?: boolean } = {}) {
  const going = it.state === "sending" || o.pressed === "send";
  const unsure = it.state === "unsure";
  // On its way, or gone to nobody knows where: the very words that were sent, as the engine has them.
  const text = (it.state === "sending" || unsure) && it.sent ? it.sent.text : wordsNow(it, typed);
  const open = !it.tookBack && (it.draft === undefined || Boolean(typed?.open));
  const long = tooLong(text);
  const busy = Boolean(o.pressed || o.writes || o.held || it.state === "sending");
  return { text, going, unsure, long, busy, field: open && it.state !== "sending" && !unsure, sends: !busy && !it.tookBack && Boolean(text.trim()) && !long };
}
/** What a press sends to the engine: the `v` of the words on the card, and with Send those very words. */
export const pressOf = (botId: string, it: Ask, typed: Typed | undefined, what: "send" | "mine" | "again"): RpcParams<"telegram.answer"> => {
  const { text } = cardNow(it, typed);
  return { botId, ask: it.ask, v: it.v, do: what, ...(what === "send" ? { text } : {}) };
};

type Kept = Pick<Storage, "getItem" | "setItem">;
const KEPT = "lc:customer-replies:v1";
const KEPT_MAX = 50;
/**
  Kept in memory at each letter and in the window's storage, so neither leaving the chat nor a reload loses them; a key among them is
  never written down. The storage is read again before each write: the bot's own window (bot-window.ts) keeps its words there too.
*/
export function typedStore(store: () => Kept, now = () => Date.now()) {
  const here = new Map<string, Typed>();
  let stored: Record<string, Typed> | undefined;
  const load = (): Record<string, Typed> => {
    try {
      const v = JSON.parse(store().getItem(KEPT) || "{}") as Record<string, Typed> | null;
      return Object.fromEntries(Object.entries(v && typeof v === "object" ? v : {}).filter(([, x]) => x && typeof x.text === "string" && typeof x.ask === "string" && typeof x.v === "number"));
    } catch {
      return {};
    }
  };
  const save = (change: (all: Record<string, Typed>) => void) => {
    const all = load();
    change(all);
    stored = Object.fromEntries(
      Object.entries(all)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, KEPT_MAX),
    );
    try {
      store().setItem(KEPT, JSON.stringify(stored));
    } catch {
      // Full or shut: they last as long as the window.
    }
  };
  const get = (key: string): Typed | undefined => here.get(key) ?? (stored ??= load())[key];
  return {
    get,
    set: (key: string, typed: Omit<Typed, "at">) => {
      const t = { ...typed, at: now() };
      here.set(key, t);
      save((all) => void (all[key] = { ...t, text: withoutKeys(t.text) }));
    },
    /** Its ask was answered: these words did their work. Words that went on under a newer ask stay. */
    drop: (key: string, ask: string) => {
      if (get(key)?.ask !== ask) return;
      here.delete(key);
      save((all) => void delete all[key]);
    },
    /** The bot's customers are gone from here (disconnected, their chats deleted): what was typed to them goes too. */
    forget: (botId: string) => {
      const its = (k: string) => k.startsWith(`${botId}:`);
      const kept = Object.keys((stored ??= load())).some(its);
      for (const k of [...here.keys()].filter(its)) here.delete(k);
      if (kept) save((all) => Object.keys(all).filter(its).forEach((k) => delete all[k]));
    },
  };
}

/* ---------- Those it answered by itself ---------- */

/** "Answered 3 customers by itself", or how many messages once one of them had more than one, or not all are shown. */
export function doneWords(it: Pick<Done, "list" | "count">): string {
  const who = new Set(it.list.map((x) => x.customer)).size;
  if (it.count > it.list.length || who < it.list.length) return `Answered ${it.count} messages by itself`;
  return `Answered ${who} ${who === 1 ? "customer" : "customers"} by itself`;
}
/** Under one that wasn't an ordinary question: what came of it. */
export const doneNote = (x: Pick<CustomerDone, "topic">) => (x.topic === "trick" ? "A trick, so nothing was promised" : x.topic === "off" ? "Not about what you sell" : undefined);

/* ---------- The Customers tab ---------- */

/** That a customer waits, in the words of the list and of their own chat, and the press there that leads to their card. */
export const WAITS: Record<NonNullable<Customer["waits"]>, { text: string; show: string }> = { reply: { text: "Reply ready", show: "Show the reply" }, answer: { text: "Needs your answer", show: "Write the answer" }, look: { text: "May not have arrived", show: "Show it" } };
/** A row's second line: that they wait, that their reply is being written, whose chat it is, else the last thing said. */
export function customerLine(c: Customer, way: TelegramWay = "account"): { text: string; tone?: "warn"; theirs?: true } {
  if (c.waits) return { text: WAITS[c.waits].text, tone: "warn" };
  if (c.writing) return { text: "Writing a reply" };
  const said = [c.last.media && `Sent ${mediaWords([c.last.media])}`, oneLine(c.last.text)].filter(Boolean).join(": ");
  // Taken back: nothing of it is left to show.
  if (!said) return { text: c.last.by === "customer" ? "They took back what they wrote" : "Deleted in Telegram" };
  if (c.last.by === "customer") return c.mine || c.yours ? { text: way === "bot" ? "Not answered" : "You answer this one" } : { text: said, theirs: true };
  return { text: `You: ${said}` };
}
/** Under a line of the chat, whose words they were and who sent them. The person's own need no word: they know. */
export const byWords = (by: CustomerLine["by"]) => (by === "bot" ? "Written by your bot, sent by you" : by === "self" ? "Written and sent by your bot" : undefined);

/**
  The rows under their days, the newest day first, each in the engine's order. One who waits since before today stands over the
  days: under yesterday's name, below everyone answered since, nobody would find them.
*/
export function customerDays(list: readonly Customer[], day: (at: number, now: number) => string, now: number): { name: string; rows: Customer[] }[] {
  const old = list.filter((c) => c.waits && midnight(c.last.at) < midnight(now));
  const days = new Map<number, Customer[]>();
  for (const c of list) if (!old.includes(c)) days.set(midnight(c.last.at), [...(days.get(midnight(c.last.at)) ?? []), c]);
  return [...(old.length ? [{ name: "Still waiting", rows: old }] : []), ...[...days].sort((a, b) => b[0] - a[0]).map(([at, rows]) => ({ name: day(at, now), rows }))];
}

/* ---------- The bot's row ---------- */

/** "Rina waits for you", "2 customers wait for you", while anyone does. */
export const waitWords = (w: Bot["customersWait"]) => (!w || w.count < 1 ? undefined : w.count === 1 ? `${shortName(w.name)} waits for you` : `${w.count} customers wait for you`);
/** What the row of a connected bot says while nobody waits: that Telegram is out of reach, that it writes to someone, that one got no reply in time, or that all of the last day are answered, which is never said while one of them isn't. Nothing while it isn't set up whole, or answers nobody. */
export function calmWords(b: Pick<Bot, "telegram" | "customersAt" | "customersWriting" | "customersOpen" | "customersLate">): { text: string; tone?: "warn" } | undefined {
  const t = b.telegram;
  if (!t) return undefined;
  if (t.trouble) {
    // The disk's trouble is this computer's, not Telegram's (in the words its settings have for it).
    const why: string = t.trouble.why;
    return why === "net" ? { text: "Can’t reach Telegram now" } : { text: why === "disk" ? "Can’t save messages" : "Telegram stopped working", tone: "warn" };
  }
  if (t.needs.length) return { text: "Telegram isn’t connected yet" };
  if (b.customersWriting) return { text: "Writing a reply" };
  if (b.customersLate) return { text: `No reply to ${shortName(b.customersLate)} in time` };
  if (b.customersOpen) return { text: "Connected" };
  // Connecting alone can set the time their chats changed: until one wrote after it, nobody was answered.
  return t.answers ? { text: (b.customersAt ?? 0) > t.since ? "Every customer has an answer" : "Connected. Ready to learn." } : undefined;
}
/** Where its customers write, for the Work tab. */
export const viaWords = (t: NonNullable<Bot["telegram"]>) => (t.needs.length ? "Not finished yet" : t.way === "account" ? "Through your account" : `Through @${t.username}`);
