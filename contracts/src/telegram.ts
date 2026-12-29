/*
  Telegram support: a bot answers the customers who write to the person on Telegram, through a bot of theirs that @BotFather made.
  Customers write to the person's own account (`account`: that bot stands behind it, by Telegram's Secretary Mode) or to the bot
  itself (`bot`). Engine: engine/src/telegram. The app: ui/src/app/bots/telegram and settings/Telegram.tsx.

  What a customer writes is a stranger's. It is read by a model that has no tools, no memory, no files to open and no other
  customer's words, one call for each reply (engine/src/telegram/draft.ts), and it never enters the bot's own chat as words its
  model reads. Every reply waits for the person unless they let it answer easy ones, and then the engine's own checks decide which
  are easy, never the model alone.
*/
import type { Bot, BotLimit } from "./bots.ts";
import type { BotFile } from "./bot-kit.ts";

export type TelegramWay = "account" | "bot";
/**
  What still has to happen in Telegram before it can answer. `secretary`: Secretary Mode is off for the bot in @BotFather.
  `start`: the person hasn't pressed Start in it with their own link, so it doesn't know who its owner is. `account`: it isn't added
  to the owner's account yet. `reply`: it is, without leave to answer there.
*/
export type TelegramNeeds = "secretary" | "start" | "account" | "reply";
/** What always comes to the person, whatever may be answered alone. What it doesn't know and "Are you a bot?" always do, so they are no switch. */
export type TelegramAlways = { refunds: boolean; complaints: boolean; discounts: boolean };
export const TELEGRAM_MORE_MAX = 10;
export const TELEGRAM_MORE_LEN = 60;
export const TELEGRAM_WELCOME_MAX = 300;
export const TELEGRAM_WELCOME = "Hi! How can I help you?";

/** A bot's Telegram as the app sees it, on its record (Bot.telegram). Its token, the owner's ids and the Start link are never here. */
export type BotTelegram = {
  way: TelegramWay;
  /** The Telegram bot's username, without the @, and its name. */
  username: string;
  name: string;
  /** What is still missing, in the order to do it; empty once it is connected. */
  needs: TelegramNeeds[];
  /** The owner's first name in Telegram, once they pressed Start. */
  owner?: string;
  /**
    Why nothing comes in now, in a sentence. `token`: Telegram refuses it (it was revoked, or the bot deleted), so a new one has to
    be pasted. `taken`: another program reads this bot's messages. `net`: Telegram can't be reached; it goes on trying. `key`: the token can't be
    read back from Vault. `disk`: what customers write can't be saved on this computer, so it stays at Telegram.
  */
  trouble?: { why: "token" | "taken" | "net" | "key" | "disk"; text: string; at: number };
  /** Off: it writes no replies, and every chat is the person's. Messages still show. */
  answers: boolean;
  /** `show`: nothing is sent before the person's Send. `self`: easy ones go by themselves. */
  mode: "show" | "self";
  /** Each reply that waits is shown in the owner's chat with the Telegram bot too, with buttons. */
  phone: boolean;
  /** With `phone`: Telegram takes no messages to that chat now, in a sentence with what to do. Customers are answered all the same, so it is no `trouble`; it goes once a message gets there. */
  phoneTrouble?: string;
  always: TelegramAlways;
  /** More the person always wants to be asked about, in their words. */
  more: string[];
  /** With `bot`: what a customer who presses Start is sent, at once. */
  welcome?: string;
  since: number;
};

/** What of that the person chose, for a bot that isn't connected and once was (Bot.telegramHad): nothing of its token or of who its owner is. */
export type TelegramHad = Pick<BotTelegram, "way" | "username" | "name" | "answers" | "mode" | "phone" | "always" | "more" | "welcome">;

/** Where a reply's words come from: a file of the bot's that is for customers, or an answer the person gave. */
export type CustomerSource = { kind: "file"; name: string } | { kind: "answer"; id: string; q: string };
/**
  What a customer's message is about, as the model read it: `plain` (anything it may answer), `person` ("Are you a bot?"),
  `off` (nothing the person sells), `trick` (it tries to change the rules or get at what is private), `more` (one of BotTelegram.more).
*/
export type CustomerTopic = "plain" | "hello" | "refund" | "complaint" | "discount" | "person" | "off" | "trick" | "more";
/**
  Why a reply waits for the person. `first`: everything is shown first. `topic`: always asked about (`topic`, and `more` for one in
  the person's words). `unknown`: it isn't in its knowledge. `media`: they sent something it can't see. `unsure`: the engine's checks
  found something in the reply that isn't in its knowledge (`odd`), or that shouldn't go out. `yours`: the person was writing there
  themselves a moment ago. `many`: they wrote more than a day's replies, or flood the chat, so none was written. `limit`: the bot's week, or its plan, is
  used up, so none was written. `failed`: the model gave none.
*/
export type CustomerWhy = "first" | "topic" | "unknown" | "media" | "unsure" | "yours" | "many" | "limit" | "failed";

/**
  One ask on the person's screen: what a customer wrote since their last answer, and the reply for it. `v` goes up each time its
  words change, so a press on older words is refused. `replaced`: the customer wrote again, and a newer ask stands for both.
  `sending`: on its way. `unsure`: Telegram never said whether it arrived, so it isn't sent again by itself. `answered`: the person wrote back in Telegram itself.
  `late`: over 24 hours, when Telegram takes no reply any more.
*/
export type CustomerAskState = "waiting" | "sending" | "sent" | "unsure" | "mine" | "answered" | "replaced" | "late";
export type CustomerAsk = {
  /** The ask's id, and the customer's. */
  ask: string;
  customer: string;
  name: string;
  /** Which way this customer writes: at the bot itself the person has no chat with them, so nobody can answer there but from here. */
  way: TelegramWay;
  v: number;
  /** When they wrote the last message this stands for. */
  wroteAt: number;
  /** What they wrote, one message a line, the newest that fit in ASK_SAID_MAX. */
  said: string;
  /** What those messages reply to, oldest first: "Ini ready kak?" says nothing without the post it was written under. */
  about?: LineAbout[];
  /** What they sent that isn't words, in a word each: "photo", "voice message". */
  media?: string[];
  /** With `media`, at the bot itself: it was forwarded to the owner's own chat with the bot, above this ask's message there. A number: only so many of them were, the newest. */
  passedOn?: true | number;
  /** They took back all they wrote for it: `said` is empty, and there is nothing left to send an answer to. */
  tookBack?: true;
  state: CustomerAskState;
  why: CustomerWhy;
  topic?: CustomerTopic;
  /** With topic "more": which of BotTelegram.more. */
  more?: string;
  /** The reply it wrote; none when it has none to offer, and the person writes it. */
  draft?: string;
  /** What the draft rests on. */
  from?: CustomerSource[];
  /** What in the draft isn't in its knowledge, word for word: "8820011", "toko-lain.com". */
  odd?: string[];
  /** What it doesn't know, as a question any customer could ask, with nothing about this one: what an answer to it is offered to its knowledge under (`learn`). */
  question?: string;
  /** No reply was written, and why "first" says nothing of it: the bot is paused, or it writes none here (`answers` off, or this chat is left to the person). They can still answer from the card. */
  held?: "paused" | "off";
  /** What the person should know before they send, in a sentence of Liner's own, beside why it came: what kept the reply from being written ("Its plan is used up until 18:00"), or that an answer sent before this may have arrived. */
  note?: string;
  /** What was sent, and from where: there already while it is on its way (`sending`), and when nobody knows whether it arrived (`unsure`). */
  sent?: { text: string; at: number; by: "you" | "phone" };
  /** The answer was added to what it knows for customers: its id (BotAnswer). */
  kept?: string;
  /** What the person told this customer is new to it: "Add new knowledge?", until they add it, in these words or their own, or put it away. */
  learn?: CustomerLearn;
  /** Why the last Send didn't go, in a sentence. */
  trouble?: string;
  /** Until when Telegram takes a reply. */
  until: number;
};
/**
  An answer offered to the bot's knowledge, as a question any customer could ask and what to tell them. `check`: why it isn't for everyone
  as it stands: this customer's name is in it (`name`), something of theirs (`theirs`), or a day or a date that passes. It has to be changed first.
*/
export type CustomerLearn = { q: string; a: string; check?: "name" | "theirs" | "day" | "date" };
export const ASK_SAID_MAX = 2000;
/** The longest message Telegram takes. */
export const TELEGRAM_TEXT_MAX = 4096;

/** One it answered by itself. */
export type CustomerDone = { customer: string; name: string; said: string; sent: string; at: number; topic?: CustomerTopic };
/** In a bot's own chat. Its model is never given either: they carry strangers' words. */
export type CustomerItem =
  | ({ kind: "customerask" } & CustomerAsk)
  /** What it answered by itself, one card for as long as nothing else is said in the chat, the newest DONE_SHOWN of a day, oldest first. `count`: all of that card's. */
  | { kind: "customersdone"; list: CustomerDone[]; count: number };
export const DONE_SHOWN = 20;

/** What a customer's message replies to: its words, cut at ABOUT_MAX, or in a word what it holds that isn't words ("photo"). */
export type LineAbout = { text?: string; media?: string };
export const ABOUT_MAX = 300;
/** One line of a customer's chat. `by`: the customer, the bot with the person's yes to words exactly as it wrote them, the bot by itself, or the person: in Telegram, or in words of their own on a card or by phone. */
export type CustomerLine = { id: string; at: number; by: "customer" | "bot" | "self" | "you"; text: string; media?: string; about?: LineAbout; /** They changed it, or took it back. */ edited?: true; gone?: true };
/** A row of the Customers tab. */
export type Customer = {
  id: string;
  name: string;
  username?: string;
  /** The newest line, and whose. `media`: it held something that isn't words, `text` then being what they wrote with it, or "". */
  last: { text: string; at: number; by: CustomerLine["by"]; media?: string };
  /** An ask of theirs waits, with a reply ready or without; `look`: a send that may not have arrived, which the person has to look at. */
  waits?: "reply" | "answer" | "look";
  /** A reply is being written now. */
  writing?: true;
  /** "Leave this chat to me": it writes no replies here. */
  mine?: true;
  /** The person said they answer their last message themselves ("I'll answer myself"), and neither has written since. */
  yours?: true;
};
export type CustomerChat = { customer: Customer; lines: CustomerLine[]; /** Older lines were let go. */ cut?: true };
/** The most lines kept of one chat, and the most chats kept, the oldest going first. */
export const CUSTOMER_LINES_MAX = 300;
export const CUSTOMERS_MAX = 2000;
/** The most replies written for one customer in a day, and for all of a bot's together. */
export const CUSTOMER_DAY_MAX = 30;
export const TELEGRAM_DAY_MAX = 400;

/** An answer the person gave, that every customer may get. */
export type BotAnswer = { id: string; q: string; a: string; at: number };
export const BOT_ANSWERS_MAX = 300;
export const ANSWER_Q_MAX = 200;
export const ANSWER_A_MAX = 1500;
/** The most of its knowledge that goes with each reply, in characters. Past it files are left out, and Knowledge says which. */
export const KNOWS_MAX = 60_000;
/**
  How one of its files stands for customers. `yes`: its words go with each reply. `no`: only for the person. `closed`: it is for
  them, but it isn't text, so it can't be read for a reply. `key`: it holds a key or a password, so it is never read for one. `over`: it
  didn't fit in KNOWS_MAX.
*/
export type FileForCustomers = "yes" | "no" | "closed" | "key" | "over";
export type KnownFile = BotFile & { customers: FileForCustomers };
export type BotKnowledge = { files: KnownFile[]; answers: BotAnswer[] };

/** "Try it as a customer": what would happen, with nothing sent and nothing kept. `alone`: it would go by itself with `self`. */
export type CustomerTry = { draft?: string; from?: CustomerSource[]; odd?: string[]; topic?: CustomerTopic; more?: string; question?: string; why?: CustomerWhy; alone: boolean };

/** What connecting shows. `start`: the owner's own link (t.me/…?start=…), which only they should open; gone once they did. */
export type TelegramSetup = { bot: Bot; start?: string };
export type TelegramRpc = {
  /** Checks a token with Telegram and keeps it in Vault; the bot reads messages from then on. The same token can't serve two bots. No `token`: the one this bot has already, for a change of `way`. While a bot that came back from its backup isn't connected yet (Bot.telegramHad), the token of another Telegram bot than it had is refused with the code CONFLICT and nothing changes; `other`: the person was told and uses it all the same. */
  "telegram.connect": [{ botId: string; way: TelegramWay; token?: string; other?: true }, TelegramSetup];
  /** Where connecting stands now, asked of Telegram again; a Start link that ran out is made anew. */
  "telegram.look": [{ botId: string }, TelegramSetup];
  "telegram.update": [{ botId: string; answers?: boolean; mode?: "show" | "self"; phone?: boolean; always?: Partial<TelegramAlways>; more?: string[]; welcome?: string }, Bot];
  /** Forgets the token and stops. `chats`: whether the customers' chats kept here go too. */
  "telegram.disconnect": [{ botId: string; chats: "keep" | "delete" }, Bot];
  /** Not now, on the card that offers to connect (Bot.telegramAsk). */
  "telegram.later": [{ botId: string }, Bot];
  /** Every customer, the one who waits longest first, then by their newest line. */
  "telegram.customers": [{ botId: string }, Customer[]];
  "telegram.chat": [{ botId: string; customer: string }, CustomerChat];
  "telegram.mine": [{ botId: string; customer: string; mine: boolean }, Customer[]];
  /**
    The person's press on an ask. `v`: the words they saw. `send`: `text` as they left it. `mine`: they answer in Telegram themselves, or, at the bot itself, it is left unanswered. `again`: write the reply anew. `undo`, at
    the bot itself only: one put away with `mine` waits again as it was, unless something newer of that customer's stands.
  */
  "telegram.answer": [{ botId: string; ask: string; v: number; do: "send" | "mine" | "again" | "undo"; text?: string }, null];
  /** The person's press on "Add new knowledge?" (CustomerAsk.learn): it is added, as `q` and `a` or as it was offered, or not. */
  "telegram.learn": [{ botId: string; ask: string; do: "add" | "skip"; q?: string; a?: string }, null];
  "telegram.try": [{ botId: string; text: string }, CustomerTry];
  "bots.knowledge": [{ id: string }, BotKnowledge];
  /** Whether a file of its is for customers. */
  "bots.fileFor": [{ id: string; name: string; customers: boolean }, BotKnowledge];
  /** Makes an answer, or saves new words over one (`answer`: its id). */
  "bots.saveAnswer": [{ id: string; answer?: string; q: string; a: string }, BotKnowledge];
  "bots.removeAnswer": [{ id: string; answer: string }, BotKnowledge];
  /** Undo on the row that says it kept an answer (botchange "answer"): `item` is that row. */
  "bots.undoAnswer": [{ id: string; item: string }, null];
};
/** The bot as the drafting is told of it. */
export type TelegramBotFacts = Pick<Bot, "id" | "name" | "job" | "agent" | "effort"> & { limit: BotLimit };
