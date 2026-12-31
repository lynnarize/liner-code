/*
  Answering the person's customers on Telegram (contracts/src/telegram.ts): what comes in is kept, a reply is written for it, and it
  goes out on the person's word. The line to Telegram is link.ts and tg-api.ts, the token token.ts, the chats customers.ts, the
  person's phone phone.ts, and the writing is another's (types.ts Writer), given one customer's words and nothing else.

  What this holds to:
  - A message goes to a customer in one place (deliver), after its ask was saved as `sending`, which is always reached once it was, and
    nothing that isn't `waiting` can be sent. A no from Telegram puts it back; no answer leaves it `unsure`, and only the person can send it again. An engine that stopped in
    the middle finds it `sending` and says `unsure`: it never sends to find out.
  - Who it goes to is the chat the ask is kept in, never a name, a number or an id that came with the press.
  - A press is good only for the words it was made on (`v`), and only the owner's id makes one on the phone (link.ts).
  - By itself it answers only with `self`, when the writing read every line that waits and found nothing to ask about, and everything that
    says so is looked at again in the moment of each try to send it.
  - An answer covers the lines its card showed or its reply was written from, in the words they had then, and nothing else (customers.ts
    covers): what nobody has seen waits on, and so does a line that was changed since, whatever became of the ask.
  - Any save can fail, at any step. What it leaves half done is taken up again (mend): a send with no end known, lines no reply was
    begun for, a card or a message on the phone that says what isn't so. What a chat still needs is said in one place (mendOne).
  - A customer's words stay in their chat, on the card, on the person's phone and in the one call that writes their reply. They are in
    no log, no error and no notification.
  - Nothing runs here for a bot that is deleted or lives on another computer: its record says so (store's `bot` event), and that ends
    its line in the same moment, whichever way it came to be so.
  - One computer reads a bot's messages at any moment. A bot that moves is frozen only once nothing of its is on the way to Telegram, which
    ends its line here; what is kept of it, the place in what comes included, is then handed over (packLine, takeLine), and the line opens
    there as the bot wakes. What came meanwhile waits at Telegram, and what is seen twice changes nothing. A token has one home: it goes
    from the computer the bot left. The person's Mac keeps the customers' chats as they were then (letGo), a server nothing.
*/
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Bot, BotCopyMore, BotTelegram, Customer, CustomerAsk, CustomerChat, CustomerDone, CustomerTry, CustomerWhy, Item, Language, MoveCard, MoveCarry, TelegramAlways, TelegramHad, TelegramRpc, TelegramSetup, TelegramWay } from "../../../contracts/src/index.ts";
import { ABOUT_MAX, ANSWER_A_MAX, ANSWER_Q_MAX, CodedError, CUSTOMER_DAY_MAX, DONE_SHOWN, languageOf, TELEGRAM_DAY_MAX, TELEGRAM_MORE_LEN, TELEGRAM_MORE_MAX, TELEGRAM_TEXT_MAX, TELEGRAM_WELCOME, TELEGRAM_WELCOME_MAX, WAKE_BOT_WEEK, sameWeek, weekFrom } from "../../../contracts/src/index.ts";
import { hiddenAs, HIDDEN_DOTS } from "../../../contracts/src/vault.ts";
import type { Bots, BotsRuntime } from "../bots.ts";
import { say } from "../say.ts";
import { uid, type Store } from "../store.ts";
import { onlyTheirs } from "./checks.ts";
import { aboutWithout, chatFrom, cleanName, cleanText, covers, customerId, Customers, floods, forEveryone, type KeptAsk, type KeptChat, type KeptLine, left, passedOf, saysNow, shownAsk, stale, standsFor, standsNow, telegramDir, waits, WAS_KEPT, without } from "./customers.ts";
import { connectionOf, diskTrouble, type KeptLink, linkFrom, needsOf, PACE, type Pace, type PhoneNote, Poll, QUIET_MS, readLink, removeLink, StartCode, TROUBLE, type Trouble, UPDATES, writeLink } from "./link.ts";
import { buttonData, forgetButton, forgotten, isBrief, outcome, PHONE, phoneOff, phoneView, placeholder, printOf, readButton } from "./phone.ts";
import { isDisk, plainError } from "./private-file.ts";
import { asInt, asRecord, asText, botOfToken, telegramApi, TgApi, TgError, tokenOk } from "./tg-api.ts";
import { Tokens, type TokenVault } from "./token.ts";
import { type DraftAsk, type Drafted, NoDraft, type Writer } from "./types.ts";

type P<M extends keyof TelegramRpc> = TelegramRpc[M][0];

const DAY_MS = 24 * 3_600_000;
/** How long it waits for a customer to stop typing: after their last message, and at most after their first. */
export const PAUSE_MS = 4000;
export const PAUSE_MOST_MS = 20_000;
/** Replies written at once for one bot. */
const AT_ONCE = 2;
/** Where the person wrote themselves this lately, nothing goes by itself. */
const YOURS_MS = 10 * 60_000;
/** The most lines of a chat the writing is given. */
const SAID_LINES = 60;
/** How often what a page shows of the customers is told anew, and how often what waits on time is looked at. */
const TELL_MS = 300;
const LOOK_MS = 30_000;
/** One notification for all who write within this. */
const BURST_MS = 60_000;
/** "Typing" shows for five seconds: said again a little before. */
const TYPING_MS = 4500;
/** A send of the person's told to wait this many seconds or fewer waits and goes; longer, it goes back to them. One that goes by itself has nobody to press again, so it waits as long as Telegram asks, up to SELF_WAIT_MS in all. */
const WAIT_MOST = 10;
const SELF_WAIT_MS = 5 * 60_000;
/** Between tries of a send that never left this computer. */
const AWAY_MS = [1000, 2000, 5000, 15_000];
/** When a reply that couldn't be written for a reason that passes is tried again: after the first try, the second, the third. A plan that is still out is asked at most as seldom as the last. */
const AGAIN_MS = [60_000, 5 * 60_000, 15 * 60_000];
/** How often it is saved that Telegram still answers, and how long Start is one Start. */
const WORKED_MS = 10 * 60_000;
const START_MS = 60_000;
/** A computer's clock within this of Telegram's is right enough, and one that went on by this much more or less than the time gone by was set. */
const CLOCK_MS = 5000;
/** The most Telegram gives in one answer, and the most of a customer's that is held here for the owner's Start. */
const HELD_MOST = 100;
/** How often a message to the phone that Telegram refuses is tried. */
const PHONE_TRIES = 3;
const START = /^\/start(?:@\w+)?(?:\s+(\S{1,100}))?\s*$/;
/** When it is worth saying until when Telegram takes a reply. */
const NEAR_MS = 3 * 3_600_000;
/** The most of what a customer sent that isn't words forwarded for one ask, the newest. */
const PASS_MOST = 10;
/** Accounts of Telegram's own, which send sign-in codes and notices: never a customer. */
const TELEGRAMS_OWN = new Set([777000, 42777]);
const WROTE_AGAIN = "They wrote again. Look at the new reply.";
/** Why what the person adds to its knowledge isn't for every customer yet. */
const NOT_FOR_ALL = {
  name: "Their name is in it, and every customer may be told this. Take it out first.",
  theirs: "It is about their own order, number or address, and every customer may be told this. Take that out first.",
  day: "It speaks of a day like tomorrow, which is another one next week. Write the date first.",
  date: "It names a day with no month, which comes round again. Write the month too.",
} as const;
/** Why an answer isn't kept for the next customer, behind "The answer wasn't kept: ". */
const THEIRS_ONLY = "it is about their own order, number or address. You can add it without that under Knowledge.";
const THAT_DAY = "it speaks of a day like tomorrow, which is another one next week. You can add it with the date under Knowledge.";
const THAT_DATE = "it names a date without its month, and that date comes again next month. You can add it with the month under Knowledge.";
const TOOK_BACK = "They took back what they wrote, so there is nothing to answer.";
const NO_LINE = "Telegram isn't connected for this bot now.";
/** The cards in a bot's own chat that carry customers' words. */
const CARDS = new Set<Item["kind"]>(["customerask", "customersdone"]);

/** What a message can carry that isn't words, in the word the card says. Its first found is the one named. */
export const MEDIA: [string, string][] = [["photo", "photo"], ["live_photo", "photo"], ["animation", "GIF"], ["video", "video"], ["video_note", "video message"], ["voice", "voice message"], ["audio", "audio file"], ["document", "file"], ["sticker", "sticker"], ["contact", "contact"], ["venue", "location"], ["location", "location"], ["poll", "poll"], ["story", "story"], ["dice", "sticker"], ["game", "game"], ["checklist", "checklist"], ["paid_media", "photo"], ["gift", "gift"], ["unique_gift", "gift"], ["invoice", "invoice"], ["rich_message", "message it can't read"]];

/** How a send ended. `held`: a try that was told to wait may not go any more, so it never went. `mid`: its number there, which counts only for the Telegram bot (`tg`) and the owner (`of`) it went out through. */
type End = { end: "sent" | "refused" | "lost" | "held"; mid?: number; tg?: number; of?: number; error?: TgError };

/** One bot's line while it runs here. */
type Line = {
  botId: string;
  link: KeptLink;
  chats: Customers;
  code: StartCode;
  /** The owner's Start, by its number: what they wrote before it was to a bot that didn't know them. */
  started?: number;
  api?: TgApi;
  poll?: Poll;
  /** The app says there is no internet, and tells when it is back. */
  offline?: true;
  /** Ended: whatever of it comes back later is dropped. */
  over: boolean;
  timers: Map<string, NodeJS.Timeout>;
  /** When the first of the words now waited on came. */
  first: Map<string, number>;
  jobs: Map<string, AbortController>;
  queue: { id: string; again: boolean }[];
  /** Asks whose message to the phone is to be made or put right, newest state of each. */
  want: Map<string, KeptAsk>;
  phoning: boolean;
  /** Messages on the phone by ask, for one that changed while its message was on its way. */
  mids: Map<string, NonNullable<KeptAsk["phone"]>>;
  /** Asks answered with words written on the phone: said there again below them. */
  typed: Set<string>;
  /** The owner has blocked the bot: nothing is sent there until they write. */
  deaf?: true;
  /** How often a message there was refused, by ask: past PHONE_TRIES it is left. */
  refused: Map<string, number>;
  /** What was forwarded there, by its number there (or refused), and couldn't be saved as that yet. */
  passed: Map<string, number | boolean>;
  /** Accounts that Telegram said aren't the owner's, by their connection. */
  strangers: Set<string>;
  /** The account is taken on what was known before: Telegram is still to say whether that holds. */
  asking?: true;
  /** What came before the owner's Start and could be a customer's, where Telegram had no room to show the Start behind it (first). */
  held: Record<string, unknown>[];
  /** How far Telegram's clock is ahead of this computer's, once an answer has told: what is too late goes by theirs. And both of this computer's clocks in that moment: the one on the wall, which can be set, and the one that only counts. */
  skew?: number;
  told?: { at: number; wall: number; count: number };
  /** What is wrong with the line to Telegram, and with the disk here: one of them shows. */
  wrong?: Trouble["why"];
  disk: { chats?: string; card?: string };
  /** Cards that couldn't be put, newest state of each: put as soon as they can be. */
  owed: Map<string, { threadId: string; item: Item }>;
  quiet: "paused" | "off" | undefined;
  /** When a poll last worked, by Telegram's clock. */
  worked?: number;
  /** When the app was last told, and the person notified, by the clock that only counts. */
  said: number;
  tellLater?: NodeJS.Timeout;
  notified: number;
  notifyLater?: NodeJS.Timeout;
};

/** A bot's settings for Telegram as another computer of the person's hands them over: each only as its page here would take it. Undefined when they aren't any. */
function telegramFrom(x: unknown): Omit<BotTelegram, "needs"> | undefined {
  const t = asRecord(x);
  const username = /^\w{3,40}$/.exec(asText(t?.username, 60))?.[0];
  if (!t || (t.way !== "account" && t.way !== "bot") || !username) return undefined;
  const always = asRecord(t.always);
  const more = (Array.isArray(t.more) ? t.more : []).map((m) => cleanText(asText(m, TELEGRAM_MORE_LEN)).replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, TELEGRAM_MORE_MAX);
  const welcome = cleanText(asText(t.welcome, TELEGRAM_WELCOME_MAX));
  // What isn't said is on the careful side: shown first, and always asked about.
  return { way: t.way, username, name: cleanName(asText(t.name, 200)), answers: t.answers !== false, mode: t.mode === "self" ? "self" : "show", phone: t.phone !== false, always: { refunds: always?.refunds !== false, complaints: always?.complaints !== false, discounts: always?.discounts !== false }, more, ...(welcome ? { welcome } : {}), since: typeof t.since === "number" && Number.isFinite(t.since) ? t.since : Date.now() };
}

/** How a bot was connected, as its backup or another computer says it (Bot.telegramHad), held to the same. */
export function telegramHad(x: unknown): TelegramHad | undefined {
  const t = telegramFrom(x);
  return t && (({ since: _s, trouble: _t, phoneTrouble: _p, owner: _o, ...had }) => had)(t);
}

export class Telegram {
  private bots: Bots;
  private store: Store;
  private runtime: BotsRuntime;
  private env: NodeJS.ProcessEnv;
  private writer: Writer & { tryIt(p: { botId: string; text: string }): Promise<CustomerTry> };
  private tokens: Tokens;
  private lines = new Map<string, Line>();
  private kept = new Map<string, Customers>();
  private started = false;
  private hearing = new Set<string>();
  private looking?: NodeJS.Timeout;
  private resuming?: NodeJS.Timeout;
  /** The language the phones were last told in. */
  private spoken: Language;
  /** Sends on their way, by ask; and how one ended that couldn't be saved yet. */
  private sends = new Map<string, Promise<void>>();
  private ends = new Map<string, End>();
  /** The last words to Telegram and the phones of bots that were disconnected: each tried once. */
  private parting = new Set<Promise<unknown>>();
  /** For tests: the clock on the wall, the one that only counts, and how long everything waits. */
  now = () => Date.now();
  count = () => performance.now();
  pace: Pace = PACE;
  pauseMs = PAUSE_MS;
  pauseMostMs = PAUSE_MOST_MS;
  /** At most so many replies for one customer in so long; what they write past that waits, and one reply is written for all of it. */
  pacing = { n: 6, ms: 300_000 };
  /** How long nothing is written for one who floods the chat, from their last message that did. */
  floodMs = 3_600_000;
  sendMs = 20_000;
  phoneMs = 15_000;
  selfWaitMs = SELF_WAIT_MS;
  awayMs = AWAY_MS;
  againMs = AGAIN_MS;

  constructor(bots: Bots, store: Store, runtime: BotsRuntime, env: NodeJS.ProcessEnv, writer: Telegram["writer"]) {
    this.bots = bots;
    this.store = store;
    this.runtime = runtime;
    this.env = env;
    this.writer = writer;
    this.spoken = languageOf(store.settings.language);
    this.tokens = new Tokens(store.home, { vault: () => (this.runtime.vault?.tokenOf ? (this.runtime.vault as TokenVault) : undefined), server: () => Boolean(this.bots.server) });
    store.on((e) => {
      if (e.type === "bot") this.heard(e.bot);
      if (e.type === "bot.removed") this.halt(e.id);
      if (e.type === "bots.pause") for (const b of [...this.store.bots]) if (this.lines.has(b.id)) this.heard(b);
      if (e.type === "settings" && this.spoken !== languageOf(e.settings.language)) {
        this.spoken = languageOf(e.settings.language);
        for (const l of this.lines.values()) this.reworded(l);
      }
    });
  }

  /* Starting and stopping. */

  /** As the engine starts (bots.ts start): tokens of bots that are gone go, and every bot connected here reads again. */
  start() {
    this.started = true;
    // What an engine that stopped was still to let go of, as another computer has it: before anything of it is read again.
    this.bots.move.tidy();
    this.tokens.start();
    this.tokens.only(this.store.bots.filter((b) => b.telegram && !b.retired).map((b) => b.id));
    for (const b of [...this.store.bots]) this.follow(b);
    clearInterval(this.looking);
    this.looking = setInterval(() => this.look30(), LOOK_MS);
    this.looking.unref?.();
  }
  /** As the engine goes down: nothing more is read, written or sent. Ends once the sends on their way have. */
  async stop() {
    this.started = false;
    clearInterval(this.looking);
    clearTimeout(this.resuming);
    const going = [...this.sends.values(), ...this.parting];
    for (const l of [...this.lines.values()]) this.close(l);
    this.lines.clear();
    await Promise.allSettled(going);
  }

  /**
    A bot's record changed. One that is gone or lives elsewhere ends its line in the same moment; all else is seen to once everybody has
    heard of this change: a record put from inside its own event reaches those who hear later before the older one does, and the app
    would then go by the older.
  */
  private heard(b: Bot) {
    if (this.lines.has(b.id) && !(b.telegram && !b.lives && !b.retired)) this.halt(b.id);
    if (!this.started || this.hearing.has(b.id)) return;
    this.hearing.add(b.id);
    queueMicrotask(() => {
      this.hearing.delete(b.id);
      const now = this.store.bots.find((x) => x.id === b.id);
      if (now) this.follow(now);
    });
  }
  /** Its line runs exactly while it is connected and lives here. Never called from inside a record's event. */
  private follow(b: Bot) {
    if (!this.started) return;
    const on = Boolean(b.telegram) && !b.lives && !b.retired;
    const l = this.lines.get(b.id);
    if (!on) {
      if (l) this.halt(b.id);
      // It came back from another computer without its Telegram, or was deleted: the token here is for nobody.
      if (!b.telegram) this.tokens.drop(b.id);
      return;
    }
    if (!l) this.open(b);
    else this.hush(l);
  }
  private halt(botId: string) {
    const l = this.lines.get(botId);
    if (!l) return;
    this.lines.delete(botId);
    this.close(l);
  }
  private close(l: Line) {
    l.over = true;
    l.poll?.stop();
    for (const t of l.timers.values()) clearTimeout(t);
    for (const j of l.jobs.values()) j.abort(new Error("Stopped."));
    clearTimeout(l.tellLater);
    clearTimeout(l.notifyLater);
    l.timers.clear();
    l.jobs.clear();
    l.queue = [];
    l.want.clear();
    l.chats.writing.clear();
    l.code.drop();
  }
  /** The bot is being deleted (bots.ts drop): its line ends, its token goes, and nothing of it is written again. Its chats go with its folder. */
  botGone(botId: string) {
    const l = this.lines.get(botId);
    if (l) this.part(l);
    this.halt(botId);
    this.tokens.drop(botId);
    this.kept.delete(botId);
  }
  /**
    What is still to be told as a line ends for good, one try each, with the token as it is in hand. Telegram, what was taken: it holds
    that for a day otherwise, and chats that are deleted here would come back from there when the bot is connected again. And the phone:
    the buttons go, as nobody reads a press there any more.
  */
  private part(l: Line) {
    const { api, link: { owner, offset } } = l;
    if (!api) return;
    if (offset) {
      // Once the poll that is open has ended (the caller halts the line now): two at once are refused.
      const told = Promise.resolve().then(() => api.call("getUpdates", { offset, limit: 1, timeout: 0, allowed_updates: UPDATES }, { ms: 5000 })).catch(() => {}).finally(() => this.parting.delete(told));
      this.parting.add(told);
    }
    if (!owner) return;
    const asks = l.chats.ids().flatMap((id) => ((a) => (waits(a) && (a.phone || l.mids.has(a.ask)) ? [a] : []))(l.chats.get(id)?.ask));
    const p = Promise.allSettled(asks.slice(0, 50).map((a) => api.call("editMessageText", { chat_id: owner.id, message_id: (l.mids.get(a.ask) ?? a.phone)!.mid, ...phoneView({ ...a, state: "mine" }, this.language), link_preview_options: { is_disabled: true } }, { ms: 5000 }))).finally(() => this.parting.delete(p));
    this.parting.add(p);
  }

  private chatsOf(botId: string): Customers {
    let c = this.kept.get(botId);
    if (!c) this.kept.set(botId, (c = new Customers(this.store.home, botId)));
    return c;
  }
  private apiFor(token: string, l?: Line) {
    return new TgApi(telegramApi(this.env), token, l && ((at) => {
      const ahead = at - this.now();
      l.skew = Math.abs(ahead) < CLOCK_MS ? 0 : ahead;
      l.told = { at, wall: this.now(), count: this.count() };
    }));
  }
  /** What time it is at Telegram, as far as it has told. Where this computer's clock was set since, that and the time gone by. */
  private time(l: Line) {
    return !l.told || this.sure(l) ? this.now() + (l.skew ?? 0) : l.told.at + this.count() - l.told.count;
  }
  /** Whether Telegram's time is known: it told it, and this computer's clock has gone on since as time does. One that was put right, or slept, is measured anew first (look30). */
  private sure(l: Line) {
    return l.skew !== undefined && l.told !== undefined && Math.abs(this.now() - l.told.wall - (this.count() - l.told.count)) < CLOCK_MS;
  }
  /** Whether Telegram takes no reply any more: by its own clock, so nothing is late before that is known. */
  private late(l: Line, until: number) {
    return this.sure(l) && until <= this.time(l);
  }

  private open(b: Bot) {
    const token = this.tokens.get(b.id);
    const had = readLink(this.store.home, b.id);
    // Its file is gone or damaged, or is of another Telegram bot than the token (a save that stopped halfway): it starts with nobody
    // known as the owner, who presses Start again.
    const link: KeptLink = had && (!token || had.tg === botOfToken(token)) ? had : { v: 1, tg: token ? botOfToken(token) : 0, offset: 0, secretary: false };
    const l: Line = { botId: b.id, link, chats: this.chatsOf(b.id), code: new StartCode(() => this.now()), over: false, timers: new Map(), first: new Map(), jobs: new Map(), queue: [], want: new Map(), phoning: false, mids: new Map(), typed: new Set(), refused: new Map(), passed: new Map(), strangers: new Set(), held: [], disk: {}, owed: new Map(), quiet: this.quietOf(b), said: -Infinity, notified: -Infinity };
    this.lines.set(b.id, l);
    l.chats.wrote = (e) => this.saved(l, e);
    this.stand(l);
    if (l.over) return;
    if (token) l.api = this.apiFor(token, l);
    try {
      if (link !== had) l.chats.renumber(link.tg);
    } catch (e) {
      console.error("[telegram] the chats couldn't be made ready for another bot:", plainError(e, "unknown"));
    }
    this.takeUp(l);
    if (!token) return this.trouble(l, "key");
    this.poll(l);
    // Telegram tells of an account that let the bot go for a day only: this engine may not have run then.
    void this.confirm(l);
  }
  private poll(l: Line) {
    l.poll?.stop();
    l.poll = new Poll(
      l.api!,
      {
        first: (list) => this.first(l, list),
        soon: () => l.code.live,
        take: (u) => this.take(l, u),
        ready: async (list) => {
          await this.learn(l, [...l.held, ...list]);
          this.takeHeld(l);
        },
        offset: () => ((since) => (since >= 0 && since < QUIET_MS ? l.link.offset : 0))(this.time(l) - (l.link.heard ?? -Infinity)),
        moved: (offset) => {
          l.chats.flush();
          this.saveLink(l, { offset, heard: this.time(l) });
        },
        trouble: (t) => {
          this.trouble(l, t);
          // The app hears that the internet is back before a try would find out.
          const net = this.runtime.net;
          if (t !== "net" || !net?.now || l.offline) return;
          l.offline = true;
          net.whenBack(() => {
            l.offline = undefined;
            l.poll?.kick();
          });
        },
        works: () => {
          this.quietly(l, () => this.back(l));
          if (l.want.size) this.phoneGo(l);
        },
      },
      this.pace,
    );
  }
  /**
    A poll worked, with all it brought taken. Telegram keeps what is written for a day and no longer, so after more than that without one
    (the computer was off or asleep, the token had stopped) some of it is gone, and nothing else would ever say so: it is told once.
  */
  private back(l: Line) {
    const now = this.time(l);
    const was = l.worked ?? l.link.worked;
    l.worked = now;
    if (was !== undefined && now - was > DAY_MS && l.link.owner) this.missed(l, was, now);
    const saved = l.link.worked;
    if (saved === undefined || now - saved >= WORKED_MS || now < saved) this.noteLink(l, { worked: now });
  }
  private missed(l: Line, from: number, to: number) {
    const b = this.bot(l.botId);
    const t = b?.telegram;
    if (!b || !t) return;
    const day = (at: number) => `${new Date(at).toLocaleDateString("en-GB", to - from < 6 * DAY_MS ? { weekday: "short" } : { day: "numeric", month: "short" })} ${this.clockOf(at)}`;
    const text = `Liner Code didn’t hear from Telegram from ${day(from)} to ${day(to)}. Telegram keeps messages for one day, so some customers may have to write again.${t.way === "account" ? " Look in your own Telegram for who wrote." : ""}`;
    this.put(l, b.threadId, { kind: "notice", id: uid("it"), turn: this.store.threads.find((x) => x.id === b.threadId)?.turns ?? 0, at: this.now(), text });
    if (t.phone) void this.say(l, this.said(text));
  }

  /** What an engine that stopped left: cards that say less than the chats do, and all that mend looks for. */
  private takeUp(l: Line) {
    const chat = this.bot(l.botId)!.threadId;
    const had = [...this.store.timeline(chat)];
    // Once it is read: reading a long one writes it anew.
    this.lock(chat);
    for (const x of had) {
      if (x.kind !== "customerask" || !["waiting", "sending", "unsure"].includes(x.state)) continue;
      const a = l.chats.get(x.customer)?.ask;
      if (a?.item === x.id) this.putCard(l, a);
      else this.put(l, chat, { ...x, state: "replaced" });
    }
    this.mend(l);
    this.reworded(l);
    this.tell(l);
  }

  /**
    Takes up what a save that failed, or an engine that stopped, left half done. As the engine starts, and every LOOK_MS after: nothing
    that is being seen to is touched, so with nothing wrong it does nothing.
  */
  private mend(l: Line) {
    for (const { threadId, item } of [...l.owed.values()]) this.put(l, threadId, item);
    for (const id of l.chats.unsettled()) this.quietly(l, () => this.mendOne(l, id));
    for (const id of l.chats.due()) {
      const c = l.chats.get(id);
      for (const a of [...(c?.was ?? []).filter(stale), ...(c?.ask ? [c.ask] : [])]) this.phoneWant(l, a);
    }
  }
  /**
    What a chat still needs, and its doing: the one place that says whether one is settled, for whoever looks (the start, a look on time, a
    bot that may write again, a send that ended, a message seen twice). It is while something is being done for it, while a card stands for
    every line that waits as it reads now, and where the person has it before them in their own account.
  */
  private mendOne(l: Line, id: string) {
    const c = l.chats.get(id);
    const a = c?.ask;
    if (!c || l.over) return;
    // On its way, with nobody waiting for its end: how it ended is known here, or nobody will ever know.
    if (a?.state === "sending") return void (this.sends.has(a.ask) || this.settle(l, id, a.ask, this.ends.get(a.ask) ?? { end: "lost" }));
    if (a?.unlisted) this.list(l, c);
    if (a?.item) this.putCard(l, a);
    if (!c.open.length || l.timers.has(id) || l.jobs.has(id) || l.queue.some((x) => x.id === id)) return;
    const none = this.noWriting(l, c);
    const no = none?.held;
    if (no === "off" && c.way === "account") return;
    if (!waits(a) || !standsNow(c, a)) return this.begin(l, id);
    if (a.state !== "waiting") return;
    // It says why no reply was written, and that is so no more: one is, or the card says what keeps it now.
    if (a.held ? a.held !== no : a.quiet && !a.draft && !none && this.due(l, a)) this.line(l, id);
  }
  /** Whether a reply that couldn't be written may be tried again now: a service that was busy a few times, further and further apart; a plan that was used up once it has reset, as with one still out no model can be asked. */
  private due(l: Line, a: KeptAsk) {
    const { n = 0, at = 0 } = a.again ?? {};
    if (a.why === "failed" && (!n || n > this.againMs.length)) return false;
    // A clock that was set back meanwhile puts it off no longer than the longest wait.
    if (this.now() < at && at - this.now() <= this.againMs.at(-1)!) return false;
    return a.why !== "limit" || Boolean(this.bots.backup.forReply(l.botId));
  }

  /** A save that isn't the thing itself (a note of what the phone shows, a step of mend): one that fails is told and taken up again, and stops nothing. */
  private quietly(l: Line, work: () => void) {
    try {
      work();
    } catch (e) {
      if (isDisk(e)) this.saved(l, e);
      console.error("[telegram] something couldn't be saved yet:", plainError(e, "unknown"));
    }
  }
  /** Every save says how it went: what can't be written here is told as that, and cleared by the first that can. */
  private saved(l: Line, e?: unknown, what: "chats" | "card" = "chats") {
    const disk = e === undefined ? undefined : diskTrouble(e);
    if (disk === l.disk[what]) return;
    l.disk[what] = disk;
    this.showTrouble(l);
  }
  /** A card or a line in the bot's own chat. Its log holds customers' words from then on, so it is the person's alone to read. */
  private put(l: Line, threadId: string, item: Item) {
    try {
      this.store.putItem(threadId, item);
      l.owed.delete(item.id);
      if (!l.owed.size) this.saved(l, undefined, "card");
    } catch (e) {
      l.owed.set(item.id, { threadId, item });
      if (isDisk(e)) this.saved(l, e, "card");
      console.error("[telegram] a card couldn't be saved yet:", plainError(e, "unknown"));
    }
    this.lock(threadId);
  }
  private lock(threadId: string) {
    try {
      chmodSync(join(this.store.home, "threads", `${threadId}.jsonl`), 0o600);
    } catch {
      // none yet, or a disk that has no such thing
    }
  }

  private saveLink(l: Line, patch: Partial<KeptLink>) {
    if (l.over) return;
    const next = { ...l.link, ...patch };
    for (const k of Object.keys(next) as (keyof KeptLink)[]) if (next[k] === undefined) delete next[k];
    try {
      writeLink(this.store.home, l.botId, next);
    } catch (e) {
      this.saved(l, e);
      throw e;
    }
    this.saved(l);
    l.link = next;
  }
  /** The same for what is only good to know after a restart: known here at once, and saved if it can be. */
  private noteLink(l: Line, patch: Partial<KeptLink>) {
    if (l.over) return;
    l.link = { ...l.link, ...patch };
    this.quietly(l, () => this.saveLink(l, {}));
  }

  /* The bot's record. */

  private bot(botId: string) {
    return this.store.bots.find((x) => x.id === botId && !x.retired && !x.lives);
  }
  private tg(l: Line): BotTelegram | undefined {
    return this.bot(l.botId)?.telegram;
  }
  /** Changes what the record says of Telegram. `told`: the bot's own chat is told of it, so its next turn opens with it (Bot.version). */
  private patch(botId: string, p: Partial<BotTelegram>, told = false): Bot {
    const b = this.bots.live(botId);
    const telegram = { ...b.telegram!, ...p };
    for (const k of Object.keys(telegram) as (keyof BotTelegram)[]) if (telegram[k] === undefined) delete telegram[k];
    return this.store.putBot({ ...b, telegram, ...(told ? { version: b.version + 1 } : {}) });
  }
  /** What is still missing, on the record as it stands now. Connected, the card that offers to connect goes. */
  private stand(l: Line) {
    const b = this.bot(l.botId);
    if (!b?.telegram) return;
    const needs = needsOf(b.telegram.way, l.link);
    const owner = l.link.owner?.name;
    const asked = !needs.length && b.telegramAsk;
    if (JSON.stringify(needs) === JSON.stringify(b.telegram.needs) && owner === b.telegram.owner && !asked) return;
    const { telegramAsk: _a, ...rest } = b;
    const telegram = { ...b.telegram, needs, owner };
    if (!owner) delete telegram.owner;
    this.store.putBot({ ...(asked ? rest : b), telegram, ...(!needs.length !== !b.telegram.needs.length ? { version: b.version + 1 } : {}) });
  }
  private trouble(l: Line, why: Trouble["why"] | undefined) {
    l.wrong = why;
    this.showTrouble(l);
  }
  /** One thing at a time: a token to be pasted first, then a disk that can't be written, then a line that comes back by itself. */
  private showTrouble(l: Line) {
    const t = this.tg(l);
    if (l.over || !t) return;
    const disk = l.disk.chats ?? l.disk.card;
    const why = disk && l.wrong !== "token" && l.wrong !== "key" ? "disk" : l.wrong;
    const text = why && (why === "disk" ? disk! : TROUBLE[why]);
    if (t.trouble?.why === why && t.trouble?.text === text) return;
    this.patch(l.botId, { trouble: why && { why, text: text!, at: this.now() } });
  }

  /** What a page showing the customers reads again, and the bot's row: told at most every TELL_MS. */
  private tell(l: Line) {
    if (l.over || l.tellLater) return;
    const since = this.count() - l.said;
    if (since >= TELL_MS) return this.tellNow(l);
    l.tellLater = setTimeout(() => {
      l.tellLater = undefined;
      this.tellNow(l);
    }, TELL_MS - since);
    l.tellLater.unref?.();
  }
  private tellNow(l: Line) {
    const b = this.bot(l.botId);
    if (l.over || !b?.telegram) return;
    l.said = this.count();
    const { customersWait: _w, customersWriting: _g, customersOpen: _o, customersLate: _e, ...rest } = b;
    const wait = l.chats.waiting();
    const writing = l.jobs.size > 0 || l.queue.length > 0 || [...l.timers.keys()].some((id) => ((c) => c && !this.noWriting(l, c))(l.chats.get(id)));
    this.store.putBot({ ...rest, ...(wait ? { customersWait: wait } : {}), ...(writing ? { customersWriting: true as const } : {}), ...l.chats.standing(this.time(l)), ...(l.chats.ids().length ? { customersAt: Math.max(this.now(), (b.customersAt ?? 0) + 1) } : {}) });
  }

  /** "Rina waits for you", once for all who write within a minute, with no word of theirs. */
  private notify(l: Line) {
    if (l.over || l.notifyLater) return;
    const say = () => {
      l.notifyLater = undefined;
      const b = this.bot(l.botId);
      const wait = l.chats.waiting();
      if (l.over || !b || !wait) return;
      l.notified = this.count();
      this.store.emit({ type: "notify", threadId: b.threadId, kind: "waiting", title: `${b.name} needs you`, body: wait.count > 1 ? `${wait.count} customers wait for you` : `${wait.name} waits for you` });
    };
    const more = l.notified + BURST_MS - this.count();
    if (more <= 0) return say();
    l.notifyLater = setTimeout(say, more);
    l.notifyLater.unref?.();
  }

  /* When nothing is written. */

  /** Why this bot writes nothing now: it is paused, all are, or it answers no customers. */
  private quietOf(b: Bot): Line["quiet"] {
    if (b.paused || this.bots.pause.holds(b.id)) return "paused";
    return b.telegram?.answers === false ? "off" : undefined;
  }
  /** Looks again at whether it may write. Quiet now: what is being written stops. No longer: who still waits gets a reply. */
  private hush(l: Line) {
    const b = this.bot(l.botId);
    if (!b || l.over) return;
    const was = l.quiet;
    l.quiet = this.quietOf(b);
    // After Resume the bots go on one after another, and nothing says when this one's turn has come.
    if (l.quiet === "paused" && !b.paused && !this.bots.pause.on) {
      clearTimeout(this.resuming);
      this.resuming = setTimeout(() => void [...this.lines.values()].forEach((x) => this.hush(x)), 500);
      this.resuming.unref?.();
    }
    if (was === l.quiet) return;
    if (l.quiet) {
      for (const id of [...l.jobs.keys(), ...l.queue.map((x) => x.id)]) {
        this.unwrite(l, id);
        // One that was only to be written again keeps the card it has. One that can't be saved is taken up again (mend), and stops none of the others.
        if (!waits(l.chats.get(id)?.ask)) this.quietly(l, () => this.turn(l, id));
      }
      return;
    }
    for (const id of l.chats.unsettled()) {
      const c = l.chats.get(id);
      // Too old to answer, and the person had said every chat was theirs: it isn't brought up now.
      if (c?.open.length && !c.mine && c.ask?.state !== "sending" && !waits(c.ask) && this.late(l, this.until(c))) this.quietly(l, () => void l.chats.put({ ...c, open: [] }));
      else this.quietly(l, () => this.mendOne(l, id));
    }
    this.tell(l);
  }

  /* What comes in. */

  /**
    Until the owner is known nobody's words can be told from theirs, so none are read as a customer's. They aren't thrown away either: what
    came stays at Telegram (a day at most), asked for again and again and kept nowhere here, until the owner's Start is among it; then all
    of it is taken as what it is. What can't be a customer's (a group the bot was put in) is let go as soon as it stands first. Where a hundred
    wait, the most Telegram shows, the Start behind them would never show: the older half makes room, and what of it could be a customer's is
    held in memory till then, the newest hundred of it.
  */
  private first(l: Line, list: Record<string, unknown>[]): number {
    if (l.link.owner) return list.length;
    for (const u of list) if (u.business_connection) this.account(l, u.business_connection);
    for (const u of list) {
      const m = asRecord(u.message);
      const code = START.exec(asText(m?.text, 300))?.[1];
      const who = code ? this.from(m) : undefined;
      if (!m || !who || who.chat !== who.id || !l.code.is(code!)) continue;
      l.started = asInt(m.message_id);
      this.owned(l, who);
      return list.length;
    }
    const theirs = list.findIndex((u) => this.maybe(l, u));
    if (theirs) return theirs < 0 ? list.length : theirs;
    if (list.length < HELD_MOST) return 0;
    const held = [...l.held, ...list.slice(0, HELD_MOST / 2).filter((u) => this.maybe(l, u))];
    l.held = held.slice(-HELD_MOST);
    if (held.length > HELD_MOST) console.error(`[telegram] ${held.length - HELD_MOST} messages from before the owner pressed Start were let go unread, as more had come than are held`);
    return HELD_MOST / 2;
  }
  /** Whether something that came before the owner is known could be a customer's: a person's own words where customers write, and what became of them. */
  private maybe(l: Line, u: Record<string, unknown>) {
    const way = this.tg(l)?.way;
    if (way === "account" && u.deleted_business_messages) return true;
    const m = asRecord(way === "account" ? (u.business_message ?? u.edited_business_message) : (u.message ?? u.edited_message));
    const who = this.from(m);
    return Boolean(who) && (way === "account" ? !TELEGRAMS_OWN.has(who!.chat) : who!.chat === who!.id);
  }
  /** What was held here for the owner's Start, before what came with it. */
  private takeHeld(l: Line) {
    while (l.link.owner && l.held.length && !l.over) {
      try {
        this.take(l, l.held[0]);
      } catch (e) {
        if (isDisk(e)) throw e;
        console.error("[telegram] something that came couldn't be taken:", plainError(e, "unknown"));
      }
      l.held.shift();
    }
  }

  /**
    Accounts that messages come from and nobody told of: Telegram is asked whose each is, and the owner's is taken. Only its clear answer
    makes one a stranger's. With none (it asks to wait, has a fault, or can't be reached) all that came is asked for again, seldomer each
    time and for as long as Telegram keeps it, and the bot says that something is wrong: nothing is let go for it.
  */
  private async learn(l: Line, list: Record<string, unknown>[]) {
    const owner = l.link.owner;
    const api = l.api;
    if (!owner || this.tg(l)?.way !== "account" || !api) return;
    const told = new Set(list.map((u) => connectionOf(u.business_connection)?.id));
    const ids = [...new Set(list.map((u) => asText(asRecord(u.business_message)?.business_connection_id, 200)).filter((id) => id && id !== l.link.connection?.id && !told.has(id) && !l.strangers.has(id)))];
    let again: unknown;
    for (let i = 0; i < ids.length; i += 5) {
      const got = await Promise.all(ids.slice(i, i + 5).map(async (id) => ({ id, ...(await api.call("getBusinessConnection", { business_connection_id: id }, { ms: 10_000 }).then((r) => ({ c: connectionOf(r) }), (e: unknown) => ({ e }))) }) as { id: string; c?: ReturnType<typeof connectionOf>; e?: unknown }));
      if (l.over) return;
      for (const { id, c, e } of got) {
        const no = e instanceof TgError && e.end === "refused" && (e.status === 400 || e.status === 403);
        if (c?.on && c.id === id && c.user === owner.id) {
          this.saveLink(l, { connection: { id: c.id, user: c.user, reply: c.reply } });
          this.stand(l);
        } else if (c || no) this.stranger(l, id);
        else again ??= e ?? new TgError("lost", "Telegram answered in a way that can't be read.");
      }
    }
    if (again) throw again;
  }
  /** Whether the account that was the owner's still has the bot: asked where that is known from before. With no clear answer it stands as it was, and is asked again (look30). */
  private async confirm(l: Line) {
    const { connection: had, owner } = l.link;
    if (!had || !owner || !l.api || this.tg(l)?.way !== "account") return;
    l.asking = true;
    let c: ReturnType<typeof connectionOf>;
    try {
      c = connectionOf(await l.api.call("getBusinessConnection", { business_connection_id: had.id }, { ms: 10_000 }));
      if (!c) return;
    } catch (e) {
      if (!(e instanceof TgError) || e.end !== "refused" || (e.status !== 400 && e.status !== 403)) return;
    }
    l.asking = undefined;
    // Told otherwise meanwhile.
    if (l.over || l.link.connection?.id !== had.id) return;
    const holds = c?.on && c.id === had.id && c.user === owner.id;
    if (holds && c!.reply === had.reply) return;
    this.quietly(l, () => {
      this.saveLink(l, { connection: holds ? { ...had, reply: c!.reply } : undefined });
      this.stand(l);
    });
  }
  private stranger(l: Line, id: string) {
    if (l.strangers.size > 1000) l.strangers.clear();
    l.strangers.add(id);
  }

  private take(l: Line, u: Record<string, unknown>) {
    if (l.over) return;
    if (u.business_connection) return this.account(l, u.business_connection);
    if (u.business_message) return this.toAccount(l, asRecord(u.business_message));
    if (u.message) return this.toBot(l, asRecord(u.message));
    if (u.edited_business_message) return this.changed(l, asRecord(u.edited_business_message), "account");
    if (u.edited_message) return this.changed(l, asRecord(u.edited_message), "bot");
    if (u.deleted_business_messages) return this.takenBack(l, asRecord(u.deleted_business_messages));
    if (u.callback_query) return this.pressed(l, asRecord(u.callback_query));
  }

  private account(l: Line, x: unknown) {
    const c = connectionOf(x);
    if (!c) return;
    const { on, ...connection } = c;
    if (!l.link.owner) {
      // Before the owner is known nobody's account is taken: only which it was is kept, to be looked at when they press Start.
      const before = [...(l.link.before ?? []).filter((y) => y.id !== c.id), ...(on ? [connection] : [])].slice(-20);
      // Seen again and again while it is left at Telegram: saved once.
      if (JSON.stringify(before) !== JSON.stringify(l.link.before ?? [])) this.saveLink(l, { before: before.length ? before : undefined });
      return;
    }
    if (c.user !== l.link.owner.id) return;
    if (on) this.saveLink(l, { connection });
    else if (l.link.connection?.id === c.id) this.saveLink(l, { connection: undefined });
    this.stand(l);
  }

  /** Whoever a private message is from, when the chat is theirs and they are a person. */
  private from(m: Record<string, unknown> | undefined) {
    const from = asRecord(m?.from);
    const chat = asRecord(m?.chat);
    const id = asInt(from?.id);
    const at = asInt(chat?.id);
    if (!m || !from || !id || !at || id <= 0 || at <= 0 || chat?.type !== "private" || from.is_bot !== false) return undefined;
    const name = cleanName([asText(from.first_name, 200), asText(from.last_name, 200)].filter(Boolean).join(" "));
    const username = /^\w{3,40}$/.exec(asText(from.username, 60))?.[0];
    return { id, chat: at, name, username };
  }
  private words(m: Record<string, unknown>): { text: string; media?: string } | undefined {
    const raw = asText(m.text, TELEGRAM_TEXT_MAX * 2) || asText(m.caption, TELEGRAM_TEXT_MAX * 2);
    const text = cleanText(raw);
    const media = MEDIA.find(([k]) => m[k] !== undefined && m[k] !== null)?.[1];
    if (!text && !media) return raw ? { text: "", media: "message with no words in it" } : undefined;
    return { text, ...(media ? { media } : {}) };
  }
  /**
    What a customer's message replies to: the part they marked, else all of the message's words, else in a word what it holds. "Ini ready
    kak?" under a post says nothing without it, and at the bot itself the person has no chat to look in.
  */
  private about(l: Line, c: KeptChat, m: Record<string, unknown>): KeptLine["about"] {
    const r = asRecord(m.reply_to_message);
    const raw = asText(asRecord(m.quote)?.text, TELEGRAM_TEXT_MAX) || asText(r?.text, TELEGRAM_TEXT_MAX) || asText(r?.caption, TELEGRAM_TEXT_MAX);
    const all = cleanText(raw).replace(/\s+/g, " ").trim();
    const text = all.length > ABOUT_MAX ? `${all.slice(0, ABOUT_MAX - 1).trimEnd()}…` : all;
    const media = [r, asRecord(m.external_reply)].flatMap((x) => (x ? (MEDIA.find(([k]) => x[k] !== undefined && x[k] !== null)?.[1] ?? []) : []))[0];
    // Telegram tells of a post in another chat, and at times nothing that is in it: that there is one has to be known all the same.
    if (!text && !media) return asRecord(m.external_reply) ? { media: "message" } : undefined;
    const to = asInt(r?.message_id);
    const line = to === undefined ? undefined : c.lines.find((x) => x.mid === to);
    const by = asInt(asRecord(r?.from)?.id);
    // The shop's own words: a line of ours here, or an older one that the owner or the bot wrote before this chat was kept.
    const ours = line ? line.by !== "customer" : by !== undefined && (by === l.link.owner?.id || by === l.link.tg);
    return { ...(text ? { text } : {}), ...(media ? { media } : {}), ...(ours ? { ours: true as const } : {}), ...(line ? { to: line.mid! } : {}) };
  }
  private at(l: Line, m: Record<string, unknown>) {
    const s = asInt(m.date);
    // Telegram's own time, which this computer's clock only bounds as far as it is known to be right.
    return s && s > 0 ? Math.min(s * 1000, l.skew === undefined ? Infinity : this.time(l)) : this.time(l);
  }

  /** A message to the bot itself: the owner's start and their answers, or with way `bot` a customer's. */
  private toBot(l: Line, m: Record<string, unknown> | undefined) {
    const who = this.from(m);
    if (!m || !who || who.chat !== who.id || m.business_connection_id !== undefined) return;
    const start = START.test(asText(m.text, 300));
    // Until the owner is known nothing here is anybody's (first).
    if (!l.link.owner) return;
    if (who.id === l.link.owner.id) return void ((asInt(m.message_id) ?? 0) <= (l.started ?? 0) || this.ownerWrote(l, m, start));
    if (this.tg(l)?.way !== "bot") return;
    if (start) return this.welcome(l, who, m);
    this.wrote(l, "bot", who, m);
  }

  /** The person pressed Start with their own link: they are the owner from now on. */
  private owned(l: Line, who: { id: number; name: string }) {
    const mine = l.link.before?.findLast((c) => c.user === who.id);
    // Before they are known as that: were it left undone, what is written to them could be taken for what an owner before them had seen.
    l.chats.renumber(l.link.tg, who.id);
    this.saveLink(l, { owner: { id: who.id, name: who.name }, before: undefined, ...(mine ? { connection: mine } : {}) });
    // Only now that it is saved: a disk that couldn't take it leaves the same link good for the next try.
    l.code.drop();
    const asCustomer = customerId("bot", who.id);
    if (l.chats.has(asCustomer)) this.forget(l, asCustomer);
    this.stand(l);
    void this.say(l, this.said(PHONE.hello));
    if (mine) void this.confirm(l);
  }

  private welcome(l: Line, who: NonNullable<ReturnType<Telegram["from"]>>, m: Record<string, unknown>) {
    const id = customerId("bot", who.id);
    const c = l.chats.get(id) ?? this.newChat(l, "bot", who);
    const at = this.at(l, m);
    // Seen twice, or pressed twice in a moment, one Start greets once; who comes back is greeted again.
    if (typeof c.welcomed === "number" && at - c.welcomed < START_MS) return;
    const b = this.bot(l.botId);
    const text = b?.telegram?.welcome || this.said(TELEGRAM_WELCOME);
    // Marked before it goes: a start seen twice greets once. One pressed while the bot is quiet isn't, so the next is.
    l.chats.put(l.quiet ? c : { ...c, welcomed: at });
    this.trim(l, id);
    if (l.quiet) return;
    const before = c.lines.length;
    void l.api
      ?.call("sendMessage", { chat_id: who.id, text, link_preview_options: { is_disabled: true } }, { ms: this.sendMs })
      .then((r) => {
        const mid = asInt(asRecord(r)?.message_id);
        const now = l.over ? undefined : l.chats.get(id);
        if (!now) return;
        // Before what they wrote meanwhile, and after what an earlier bot of the shop had with them.
        l.chats.put({ ...now, lines: now.lines.toSpliced(before, 0, { id: mid ? `m${mid}` : uid("cl"), at, by: "self", text, ...(mid ? { mid } : {}) }) });
        this.tell(l);
      })
      .catch((e) => {
        // It surely never went, so whoever presses again is still to be greeted.
        const now = l.over ? undefined : l.chats.get(id);
        if (now?.welcomed === at && e instanceof TgError && (e.end === "away" || e.end === "refused")) this.quietly(l, () => void l.chats.put({ ...now, welcomed: undefined }));
      });
  }

  /** A message on an account: the owner's own is told from a customer's by its sender, and one of ours that came back by Telegram's mark. */
  private toAccount(l: Line, m: Record<string, unknown> | undefined) {
    const owner = l.link.owner;
    const conn = asText(m?.business_connection_id, 200);
    if (!m || !owner || this.tg(l)?.way !== "account" || !conn || conn !== l.link.connection?.id) return;
    const who = this.from(m);
    if (!who || who.chat === owner.id || TELEGRAMS_OWN.has(who.chat)) return;
    if (who.id === who.chat) return this.wrote(l, "account", who, m);
    if (who.id !== owner.id) return;
    const id = customerId("account", who.chat);
    const c = l.chats.get(id);
    // Whoever they write to of their own accord is no customer: such a chat isn't kept.
    if (!c) return;
    const mid = asInt(m.message_id);
    const by = asRecord(m.sender_business_bot);
    if (by && asInt(by.id) === l.link.tg) return this.cameBack(l, id, mid, asText(m.text, TELEGRAM_TEXT_MAX * 2));
    const said = this.words(m);
    if (!said || !mid || c.lines.some((x) => x.mid === mid)) return;
    const line: KeptLine = { id: `m${mid}`, mid, at: this.at(l, m), by: "you", ...said };
    // An away or a greeting message goes by itself: it answers nothing.
    if (m.is_from_offline === true) {
      l.chats.put({ ...c, lines: [...c.lines, line] });
      return this.tell(l);
    }
    this.unwrite(l, id);
    const over = waits(c.ask) || c.ask?.state === "late";
    // One of ours on its way is marked, as it happens: no two times are ever compared for it, since a clock can be set in between.
    const ask: KeptAsk | undefined = over ? { ...c.ask!, state: "answered", trouble: undefined } : c.ask?.state === "sending" ? { ...c.ask, yours: true } : undefined;
    const put: KeptChat = { ...c, lines: [...c.lines, line], open: [], yoursAt: this.time(l), doubt: undefined, buried: undefined, ...(ask ? { ask } : {}) };
    // The answer they gave there is one to the ask before it: "Sebentar ya" says nothing new, and what comes after it may.
    const offer = !said.media && put.ask && (put.ask.state === "answered" || put.ask.state === "mine") ? this.offer(l, put, put.ask, said.text, true) : {};
    const next = l.chats.put(put.ask ? { ...put, ask: { ...put.ask, ...offer } } : put);
    if (over || offer.learn) this.showAsk(l, next.ask!);
    this.tell(l);
  }

  /** What we sent, as the account it went out on shows it: the answer to a send nobody had one for. */
  private cameBack(l: Line, id: string, mid: number | undefined, text: string) {
    const c = l.chats.get(id);
    const a = c?.ask;
    if (!c || !mid || c.lines.some((x) => x.mid === mid)) return;
    const flat = (s: string) => s.replace(/\s+/g, " ").trim();
    if (!a?.sent || (a.state !== "sending" && a.state !== "unsure") || flat(text) !== flat(a.sent.text)) {
      // One nobody knew of, after they wrote again: it did arrive, so the chat shows it and nothing is in doubt.
      const said = cleanText(text);
      if (!said) return;
      const next = l.chats.put({ ...c, lines: [...c.lines, { id: `m${mid}`, mid, at: this.time(l), by: "bot", text: said }], doubt: undefined, ...(a?.doubt ? { ask: { ...a, doubt: undefined } } : {}) });
      if (a?.doubt && a.item) this.showAsk(l, next.ask!);
      return this.tell(l);
    }
    // Two of the same: one nobody knew of, and the one that was sent again for it. Both arrived, so both are in the chat.
    const first = a.came !== undefined && a.came !== mid && !c.lines.some((x) => x.mid === a.came) ? [this.ours(l, a, a.came)] : [];
    const next = l.chats.put({ ...c, lines: [...c.lines, ...first], ask: { ...a, came: mid } });
    if (a.state === "unsure") this.arrived(l, next, mid);
  }
  /** A message of ours that arrived, as a line of the chat. */
  private ours(l: Line, a: KeptAsk, mid: number | undefined): KeptLine {
    const { text } = a.sent!;
    return { id: mid ? `m${mid}` : uid("cl"), ...(mid ? { mid } : {}), at: this.time(l), by: a.self ? "self" : text === a.draft?.trim() ? "bot" : "you", text };
  }

  private newChat(l: Line, way: TelegramWay, who: { chat: number; name: string; username?: string }): KeptChat {
    return { id: customerId(way, who.chat), way, tg: who.chat, bot: l.link.tg, of: l.link.owner?.id, name: who.name, ...(who.username ? { username: who.username } : {}), lines: [], open: [] };
  }

  /** A customer wrote. Seen before, it changes nothing. */
  private wrote(l: Line, way: TelegramWay, who: NonNullable<ReturnType<Telegram["from"]>>, m: Record<string, unknown>) {
    const mid = asInt(m.message_id);
    const said = this.words(m);
    if (!mid || mid <= 0 || !said) return;
    const id = customerId(way, who.chat);
    const c = l.chats.get(id) ?? this.newChat(l, way, who);
    // Seen before: it was kept, and only what was to follow may be missing.
    if (c.lines.some((x) => x.mid === mid)) return this.mendOne(l, id);
    const about = this.about(l, c, m);
    const line: KeptLine = { id: `m${mid}`, mid, at: this.at(l, m), by: "customer", ...said, ...(about ? { about } : {}) };
    const { username: _u, ...rest } = c;
    const lines = [...c.lines, line];
    l.chats.put({ ...rest, name: who.name, ...(who.username ? { username: who.username } : {}), lines, open: [...c.open, line.id], ...(floods(lines) ? { flood: this.now() + this.floodMs } : {}) });
    this.quietly(l, () => this.trim(l, id));
    this.begin(l, id);
    this.tell(l);
  }

  /**
    A line was written anew. What was seen of it was its words before, so it waits again whatever had become of it: answered, put away or
    about to be. One nobody here ever saw as it was (Telegram lets go of what is a day old) is news as it reads now.
  */
  private changed(l: Line, m: Record<string, unknown> | undefined, way: TelegramWay) {
    const chat = asInt(asRecord(m?.chat)?.id);
    const mid = asInt(m?.message_id);
    if (!m || !chat || !mid || this.tg(l)?.way !== way || (way === "account" && asText(m.business_connection_id, 200) !== l.link.connection?.id)) return;
    const id = customerId(way, chat);
    const c = l.chats.get(id);
    const line = c?.lines.find((x) => x.mid === mid);
    const said = this.words(m);
    if (!c || !line) {
      const who = this.from(m);
      const since = this.tg(l)!.since;
      if (who && who.id === who.chat && who.id !== l.link.owner?.id && !TELEGRAMS_OWN.has(who.id) && !START.test(asText(m.text, 300)) && (asInt(m.date) ?? 0) >= Math.floor(since / 1000)) this.wrote(l, way, who, m);
      return;
    }
    const at = asInt(m.edit_date) ?? 0;
    // Telegram tells of changes that aren't in the words too, and of an older one again after an engine that stopped.
    if (line.gone || !said || (said.text === line.text && said.media === line.media) || at < (line.changed ?? 0)) return;
    const { media: was, passed, there, ...rest } = line;
    // What it said before stays known until the line goes: cards and messages on the phone may show it still.
    const words = line.by === "customer" && line.text && line.text !== said.text ? [...(line.was ?? []), line.text].slice(-10) : line.was;
    const again = line.by === "customer" && !c.open.includes(line.id);
    const now: KeptLine = { ...rest, ...said, ...(words ? { was: words } : {}), edited: true, ...(at ? { changed: at } : {}), ...(passed !== undefined && was === said.media ? { passed, ...(there ? { there } : {}) } : {}), ...(again ? { again: true as const } : {}) };
    const lines = c.lines.map((x) => (x === line ? now : x));
    l.chats.put({ ...c, lines, ...(again ? { open: lines.filter((x) => x === now || c.open.includes(x.id)).map((x) => x.id) } : {}) });
    if (line.by === "customer") this.begin(l, id);
    this.tell(l);
  }

  /**
    Lines were taken back, so their words go here too: from the chat, from every card that shows them, from the phone, and out of the log
    the cards are kept in. A reply that is written or waits would answer them all the same: one is written for what is left, and a card
    with nothing left says so, with nothing to send.
  */
  private takenBack(l: Line, x: Record<string, unknown> | undefined) {
    const chat = asInt(asRecord(x?.chat)?.id);
    const mids = (Array.isArray(x?.message_ids) ? x.message_ids : []).map(asInt);
    if (!chat || asText(x?.business_connection_id, 200) !== l.link.connection?.id || this.tg(l)?.way !== "account") return;
    const id = customerId("account", chat);
    const c = l.chats.get(id);
    const gone = c?.lines.filter((y) => y.mid && mids.includes(y.mid) && !y.gone) ?? [];
    if (!c || !gone.length) return;
    const theirs = gone.filter((y) => y.by === "customer").flatMap((y) => [...(y.was ?? []), y.text]).filter(Boolean);
    // Also where another message of theirs quotes one of these, and what these themselves replied to.
    const quoted = [...theirs, ...gone.flatMap((y) => (y.by === "customer" ? (y.about?.text ?? []) : y.text))];
    // The shop's post stays with another message under it, and where it only has a word of theirs in it.
    const lines = c.lines.map((y): KeptLine => (gone.includes(y) ? { id: y.id, mid: y.mid!, at: y.at, by: y.by, text: "", gone: true } : y.about && (gone.some((g) => g.mid === y.about!.to) || (!y.about.ours && !aboutWithout([y.about], theirs))) ? { ...y, about: undefined } : y));
    const still = lines.flatMap((y) => y.about?.text ?? []);
    const clean = (a: KeptAsk): KeptAsk => this.unsaid(theirs.length || quoted.length ? { ...a, ...(a.brief ? { brief: { ...a.brief, said: theirs.reduce(without, a.brief.said), about: aboutWithout(a.brief.about, quoted, still) } } : {}) } : a, theirs, quoted, still);
    const open = c.open.filter((y) => !gone.some((g) => g.id === y));
    const stood = waits(c.ask) && c.ask.state === "waiting" && (c.ask.open ?? c.open).some((y) => gone.some((g) => g.id === y));
    let ask = c.ask && clean(c.ask);
    if (stood && !open.length) {
      const { draft: _d, from: _f, odd: _o, question: _q, about: _w, media: _m, again: _a, note: _n, brief: _b, cut: _c, passedOn: _p, trouble: _t, topic: _i, more: _r, quiet: _u, ...rest } = ask!;
      ask = { ...rest, said: "", tookBack: true, v: rest.v + 1, open: [], lines: [], prints: {} };
    } else if (waits(ask) && ask.said !== c.ask!.said) ask = { ...ask, v: ask.v + 1 };
    const next = l.chats.put({ ...c, open, ...(ask ? { ask } : {}), ...(c.was ? { was: c.was.map(clean) } : {}), lines });
    if (theirs.length || quoted.length) this.quietly(l, () => this.forgetWords(l, id, theirs, quoted, still));
    for (const a of next.was ?? []) if (stale(a)) this.phoneWant(l, a);
    if (next.ask?.item) this.showAsk(l, next.ask);
    const writing = l.timers.has(id) || l.jobs.has(id) || l.queue.some((y) => y.id === id);
    if (open.length < c.open.length && (writing || stood)) {
      this.unwrite(l, id);
      if (open.length) this.begin(l, id);
    }
    this.tell(l);
  }
  /** An ask, or its card, without words that were taken back (`quoted`: also where they stand as what a message replies to, but for what one that is there yet does, `still`). A reply that never went and was written from them may repeat them, so it goes too. */
  private unsaid<A extends { said: string; about?: CustomerAsk["about"]; draft?: string; question?: string; learn?: CustomerAsk["learn"]; sent?: unknown; state: string }>(whole: A, words: readonly string[], quoted: readonly string[], still: readonly string[]): A {
    const about = aboutWithout(whole.about, quoted, still);
    const { about: _a, ...bare } = whole;
    const a = (about?.length ?? 0) === (whole.about?.length ?? 0) ? whole : ({ ...bare, ...(about ? { about } : {}) } as A);
    const said = words.reduce(without, a.said);
    if (said === a.said) return a;
    // Offered under words of theirs, it goes with them; a question of the model's says nothing of who asked.
    const { draft, learn, ...rest } = a;
    return { ...rest, ...(a.sent && draft !== undefined ? { draft } : {}), ...(learn && a.question ? { learn } : {}), said } as A;
  }
  /** Takes words a customer took back off every card of theirs, and out of that chat's log, which keeps each card as it ever was: it is written anew. */
  private forgetWords(l: Line, customer: string, theirs: readonly string[], quoted: readonly string[], still: readonly string[]) {
    const b = this.bot(l.botId);
    if (!b) return;
    // What Vault keeps stands on a card by its name.
    const all = (list: readonly string[]) => [...new Set([...list, ...list.map((x) => this.hide(x))])];
    const [words, about, stays] = [all(theirs), all(quoted), all(still)];
    const had = this.store.timeline(b.threadId);
    const items = had.map((x): Item => {
      if (x.kind === "customerask" && x.customer === customer) return this.unsaid(x, words, about, stays);
      if (x.kind !== "customersdone" || !x.list.some((d) => d.customer === customer && words.reduce(without, d.said) !== d.said)) return x;
      return { ...x, list: x.list.map((d) => (d.customer === customer ? { ...d, said: words.reduce(without, d.said) } : d)) };
    });
    if (items.every((x, i) => x === had[i])) return;
    this.store.putTimeline(b.threadId, items);
    this.lock(b.threadId);
  }

  /** One chat more than are kept: the oldest goes. */
  private trim(l: Line, but: string) {
    const id = l.chats.overflow(but);
    if (id) this.forget(l, id);
  }
  private forget(l: Line, id: string) {
    this.unwrite(l, id);
    const a = l.chats.get(id)?.ask;
    if (waits(a)) this.showAsk(l, { ...a, state: "mine" });
    l.chats.remove(id);
    this.tell(l);
  }

  /* Writing a reply. */

  /** Until when Telegram takes a reply: a day after their last message to the account, and as good as always to the bot. */
  private until(c: KeptChat) {
    const last = c.lines.findLast((x) => x.by === "customer")?.at ?? this.now();
    return last + (c.way === "account" ? DAY_MS : 3650 * DAY_MS);
  }

  /** Words of theirs wait for an answer: what stood for the ones before is over, and once they stop typing a reply is written for all of them. */
  private begin(l: Line, id: string) {
    const c = l.chats.get(id);
    if (!c?.open.length || l.over) return;
    const first = l.first.get(id) ?? Date.now();
    this.unwrite(l, id);
    // One on its way ends first (settle), and then this is asked again; one whose end couldn't be saved is saved now, as this was.
    if (c.ask?.state === "sending") {
      if (!this.sends.has(c.ask.ask)) this.quietly(l, () => this.mendOne(l, id));
      return;
    }
    if (waits(c.ask) && !c.ask.quiet) {
      const next = l.chats.put({ ...c, ask: { ...c.ask, state: "replaced", trouble: undefined }, ...(c.ask.state === "unsure" ? { doubt: true } : {}) });
      this.showAsk(l, next.ask!);
    } else if (waits(c.ask) && !saysNow(c, c.ask)) {
      // A card with no reply stays the one card. What it says of them changed: at once, so that a press on the words before is refused.
      const { about: _a, media: _m, passedOn: _p, cut: _c, brief: _b, ...rest } = c.ask;
      this.showAsk(l, l.chats.put({ ...c, ask: { ...rest, ...standsFor(c, []), v: rest.v + 1 } }).ask!);
    }
    l.first.set(id, first);
    // One that can't be saved then is taken up again (mend), and ends here: nobody is above a timer to catch it.
    const timer = setTimeout(() => this.quietly(l, () => this.turn(l, id)), Math.max(0, Math.min(this.pauseMs, first + this.pauseMostMs - Date.now())));
    timer.unref?.();
    l.timers.set(id, timer);
  }
  /** Nothing is written for this chat any more, whether it was waited for, in line or on its way. */
  private unwrite(l: Line, id: string) {
    clearTimeout(l.timers.get(id));
    l.timers.delete(id);
    l.first.delete(id);
    l.queue = l.queue.filter((x) => x.id !== id);
    l.jobs.get(id)?.abort(new Error("Stopped."));
    l.jobs.delete(id);
    l.chats.writing.delete(id);
    this.tell(l);
  }

  /** They stopped typing: a reply is written, or an ask with none is put where none is to be. */
  private turn(l: Line, id: string) {
    l.timers.delete(id);
    l.first.delete(id);
    const c = l.chats.get(id);
    this.tell(l);
    if (l.over || !c?.open.length || c.ask?.state === "sending") return;
    const no = this.noWriting(l, c);
    const rest = no ? 0 : this.paced(c);
    if (rest) {
      const timer = setTimeout(() => this.quietly(l, () => this.turn(l, id)), rest);
      timer.unref?.();
      l.timers.set(id, timer);
      return;
    }
    if (!no) return this.line(l, id);
    // On their own account the person has these before them in Telegram; at the bot this card is the only way to answer.
    if (no.held === "off" && c.way === "account") {
      if (waits(c.ask)) this.end(l, c, "mine");
      return;
    }
    this.ask(l, id, no);
  }
  /** Why no reply is to be written for this chat now; undefined when one is. */
  private noWriting(l: Line, c: KeptChat): { why: CustomerWhy; held?: "paused" | "off"; quiet: true } | undefined {
    const b = this.bot(l.botId);
    if (!b) return { why: "failed", quiet: true };
    if (l.quiet === "paused") return { why: "first", held: "paused", quiet: true };
    if (l.quiet === "off" || c.mine) return { why: "first", held: "off", quiet: true };
    const today = this.today();
    if (c.day?.on === today && c.day.n >= CUSTOMER_DAY_MAX) return { why: "many", quiet: true };
    // No longer than the longest hold, should the clock have been set back since.
    if (c.flood !== undefined && this.now() < c.flood && c.flood - this.now() <= this.floodMs) return { why: "many", quiet: true };
    const week = weekFrom(this.now());
    const spent = b.wakeWeek && sameWeek(b.wakeWeek.from, week) ? b.wakeWeek.tokens : 0;
    if ((l.link.day?.on === today && l.link.day.n >= TELEGRAM_DAY_MAX) || (!sameWeek(b.capGo, week) && spent >= (b.wakeCap ?? WAKE_BOT_WEEK))) return { why: "limit", quiet: true };
    return undefined;
  }
  /** How long this customer's next reply waits, after a few in a row. A clock that was set back since puts it off no longer than that. */
  private paced(c: KeptChat): number {
    const last = (c.wrote ?? []).slice(-this.pacing.n);
    return last.length < this.pacing.n ? 0 : Math.max(0, Math.min(this.pacing.ms, last[0] + this.pacing.ms - this.now()));
  }
  private today() {
    const d = new Date(this.now());
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  /** In line for one of the bot's two places. `again`: the person pressed for it. */
  private line(l: Line, id: string, again = false) {
    if (l.jobs.has(id) || l.queue.some((x) => x.id === id)) return;
    l.queue.push({ id, again });
    l.chats.writing.add(id);
    this.tell(l);
    this.next(l);
  }
  private next(l: Line) {
    while (!l.over && l.jobs.size < AT_ONCE && l.queue.length) {
      const { id, again } = l.queue.shift()!;
      const job = new AbortController();
      l.jobs.set(id, job);
      void this.write(l, id, job, again)
        .catch((e) => console.error("[telegram] writing:", e instanceof Error ? e.message : "unknown"))
        .finally(() => {
          if (l.jobs.get(id) === job) {
            l.jobs.delete(id);
            if (l.chats.writing.delete(id)) this.tell(l);
          }
          this.next(l);
        });
    }
  }

  /** Everything a reply is written from besides the chat: the setting, what always comes to the person, the job, the skills and what customers may know. Another print means a reply written before is of what was. */
  private printFor(l: Line) {
    const t = this.tg(l);
    return createHash("sha256").update(JSON.stringify([t?.mode, t?.always, t?.more, this.writer.stamp(l.botId)])).digest("hex").slice(0, 16);
  }

  private async write(l: Line, id: string, job: AbortController, again: boolean) {
    let got: Drafted | NoDraft;
    let print: string;
    let given: string[];
    // Written once more when what it was written from changed meanwhile (a price, a job, a new "always ask me"); changed again, the person
    // looks at it.
    for (let round = 0; ; round++) {
      let c = l.chats.get(id);
      const b = this.bot(l.botId);
      if (!c?.open.length || !b?.telegram) return;
      // Looked at once more: it may have waited in line while the last of the week was used.
      const no = again ? undefined : this.noWriting(l, c);
      if (no) return this.turn(l, id);
      if (this.late(l, this.until(c))) return this.ask(l, id, { why: "first" });
      // Counted as it begins: a customer who keeps breaking in costs what is thrown away too.
      const on = this.today();
      c = l.chats.put({ ...c, day: { on, n: (c.day?.on === on ? c.day.n : 0) + 1 }, wrote: [...(c.wrote ?? []), this.now()].slice(-this.pacing.n) });
      this.saveLink(l, { day: { on, n: (l.link.day?.on === on ? l.link.day.n : 0) + 1 } });
      const { mode, always, more } = b.telegram;
      print = this.printFor(l);
      const said = this.saidFor(c);
      given = [...c.open];
      const typing = mode === "self" && this.mayGo(l, c) ? this.typing(l, c) : undefined;
      try {
        got = await this.writer.draft({ bot: b, name: c.name, ...said, always: { ...always }, more: [...more], signal: job.signal });
      } catch (e) {
        got = e instanceof NoDraft ? e : new NoDraft("failed", "The reply couldn't be written.");
      } finally {
        clearInterval(typing);
      }
      if (got.tokens > 0) this.bots.wakes.charge(l.botId, got.tokens);
      if (job.signal.aborted || l.over || l.jobs.get(id) !== job) return;
      if (got instanceof NoDraft && got.why === "limit" && !got.tokens) this.uncount(l, id, on);
      if (got instanceof NoDraft || round > 0 || print === this.printFor(l)) {
        // How many of the oldest lines the writing didn't read: those that weren't given, or fell out of its room.
        given = given.slice(got instanceof NoDraft ? given.length : (got.unread ?? said.alsoOpen?.length ?? 0));
        break;
      }
    }
    const c = l.chats.get(id);
    if (!c?.open.length || c.ask?.state === "sending") return;
    /** The card that only says that nothing was written: it is the engine's own, so what may go by itself still goes from it. */
    const own = waits(c.ask) && c.ask.state === "waiting" && c.ask.quiet && !c.ask.held && !c.ask.draft ? c.ask : undefined;
    if (got instanceof NoDraft) {
      // Words that came or changed since have tries of their own.
      const n = (own && standsNow(c, own) ? (own.again?.n ?? 0) : 0) + 1;
      // The person is told at once; what passes by itself is tried again too (mendOne).
      return this.ask(l, id, { why: got.why, note: got.message.slice(0, 300), ...(got.why === "limit" || got.busy ? { quiet: true as const, again: { n, at: this.now() + this.againMs[Math.min(n, this.againMs.length) - 1] } } : {}) });
    }
    const { tokens: _t, unread: _u, why, ...rest } = got;
    const self = this.tg(l)?.mode === "self";
    const whole = given.length === c.open.length && !c.buried;
    // One they changed after it was seen to: whatever is said now comes on top of an answer to other words.
    const twice = c.lines.some((x) => x.again && c.open.includes(x.id));
    // What is kept in Vault may be told where the person put it in a file for customers, and never by itself.
    const names = this.inVault(got.draft ?? "");
    if (names.length) rest.odd = [...new Set([...(got.odd ?? []), ...names])];
    const clean = !why && !again && !twice && got.draft && !rest.odd?.length && ["plain", "hello", "off", "trick"].includes(got.topic) && got.draft.length <= TELEGRAM_TEXT_MAX;
    if (clean && whole && (own || !waits(c.ask)) && this.alonable(l, c, print)) return this.alone(l, c, rest, print, own);
    this.ask(l, id, { ...rest, why: why ?? (!whole || twice || names.length ? "unsure" : self && this.yours(l, c) ? "yours" : "first") }, got.draft ? given : []);
  }
  /** With the plan out no model wrote anything, and everybody who waits is tried again until that is over: it takes none of the day's replies. */
  private uncount(l: Line, id: string, on: string) {
    const less = (d: { on: string; n: number } | undefined) => (d?.on === on ? { day: { on, n: Math.max(0, d.n - 1) } } : {});
    this.quietly(l, () => {
      const c = l.chats.get(id);
      if (c) l.chats.put({ ...c, ...less(c.day) });
    });
    this.noteLink(l, less(l.link.day));
  }
  /** Whether a reply could go to this chat by itself now, whatever it says. */
  private mayGo(l: Line, c: KeptChat) {
    const t = this.tg(l);
    const b = this.bot(l.botId);
    return Boolean(l.api && t && b && !this.quietOf(b) && !c.mine && !c.doubt && !needsOf(t.way, l.link).length && t.way === c.way && !this.late(l, this.until(c)));
  }
  private yours(l: Line, c: KeptChat) {
    return c.yoursAt !== undefined && Math.abs(this.time(l) - c.yoursAt) < YOURS_MS;
  }
  /** Whether one that was written from `print` may go by itself in this very moment: the setting, the pause, the account, the chat, and nothing it rests on changed. */
  private alonable(l: Line, c: KeptChat, print: string | undefined) {
    return this.tg(l)?.mode === "self" && this.mayGo(l, c) && !this.yours(l, c) && print === this.printFor(l);
  }
  /** Shows "typing" in the customer's chat for as long as it writes. */
  private typing(l: Line, c: KeptChat) {
    const say = () => void l.api?.call("sendChatAction", { ...this.to(l, c), action: "typing" }, { ms: 5000 }).catch(() => {});
    say();
    const t = setInterval(say, TYPING_MS);
    t.unref?.();
    return t;
  }
  /** This one customer's chat as the writing is given it: the words that wait last, and nothing of anybody else's. Lines that wait and don't fit go beside it, for the checks alone. */
  private saidFor(c: KeptChat): Pick<DraftAsk, "said" | "open" | "alsoOpen"> {
    const line = (x: KeptLine) => ({ by: x.by === "customer" ? ("customer" as const) : ("us" as const), ...words(x) });
    const words = (x: KeptLine) => ({ text: x.text, ...(x.media ? { media: x.media } : {}), ...(x.about ? { about: { ...(x.about.text ? { text: x.about.text } : {}), ...(x.about.media ? { media: x.about.media } : {}), ...(x.about.ours ? { ours: true as const } : {}) } } : {}) });
    const all = c.lines.filter((x) => !x.gone);
    const waiting = all.filter((x) => c.open.includes(x.id));
    const open = waiting.slice(-SAID_LINES / 2);
    const rest = waiting.slice(0, waiting.length - open.length);
    const before = all.filter((x) => !c.open.includes(x.id)).slice(-(SAID_LINES - open.length));
    return { said: [...before, ...open].map(line), open: open.length, ...(rest.length ? { alsoOpen: rest.map(words) } : {}) };
  }

  /** An ask for the lines that wait in a chat, new or over the one before it. */
  private askFor(c: KeptChat, b: Bot, o: Partial<Drafted> & { why: CustomerWhy; held?: "paused" | "off"; note?: string; quiet?: true; again?: KeptAsk["again"] }, read: readonly string[], same?: KeptAsk): KeptAsk {
    const { tokens: _t, unread: _u, ...words } = o as Partial<Drafted> & typeof o;
    return {
      ask: same?.ask ?? uid("ask"),
      customer: c.id,
      name: c.name,
      way: c.way,
      v: (same?.v ?? 0) + 1,
      wroteAt: c.lines.findLast((x) => x.by === "customer" && c.open.includes(x.id))?.at ?? this.now(),
      ...standsFor(c, read),
      state: "waiting",
      ...words,
      ...(c.doubt ? { doubt: true as const } : {}),
      until: this.until(c),

      item: same?.item ?? uid("it"),
      turn: same?.turn ?? this.store.threads.find((t) => t.id === b.threadId)?.turns ?? 0,
      at: same?.at ?? this.now(),
      key: same?.key ?? randomBytes(9).toString("base64url"),
      ...(same?.phone ? { phone: same.phone } : {}),
    };
  }
  /** Puts the ask for what waits in a chat: a new card, or the same one with new words where it stands for the same. `read`: the lines its reply was written from. */
  private ask(l: Line, id: string, o: Partial<Drafted> & { why: CustomerWhy; held?: "paused" | "off"; note?: string; quiet?: true; again?: KeptAsk["again"] }, read: readonly string[] = []) {
    const c = l.chats.get(id);
    const b = this.bot(l.botId);
    if (!c || !b || l.over) return;
    const was = waits(c.ask) ? c.ask : undefined;
    // The words it stood for are the same (written again), or none was written then and none is now: it stays one card.
    const same = was?.state === "waiting" && ((standsNow(c, was) && saysNow(c, was)) || (was.quiet && o.quiet)) ? was : undefined;
    const late = this.late(l, this.until(c));
    const made = this.askFor(c, b, o, read, same);
    const ask: KeptAsk = { ...made, ...(late ? { state: "late" as const } : this.sure(l) && made.until - this.time(l) < NEAR_MS ? { near: this.clockOf(made.until) } : {}) };
    const over = was && !same ? { ...was, state: "replaced" as const, trouble: undefined } : undefined;
    l.chats.put({ ...c, ask, ...(late ? { open: [] } : {}), ...this.past(over ? { ...c, ask: over } : c, ask) });
    if (over) this.showAsk(l, over);
    this.showAsk(l, ask);
    this.tell(l);
    if (!late && !same) this.notify(l);
  }
  /** The ask before this one, for a button of it that is still on the phone, and for what its message there says. */
  private past(c: KeptChat, next: KeptAsk): Pick<KeptChat, "was"> {
    return !c.ask || c.ask.ask === next.ask ? {} : { was: [...(c.was ?? []), c.ask].slice(-WAS_KEPT) };
  }
  /** An ask is over without a message of ours. It takes the lines it stood for along; what came or changed since, or didn't fit where the press was made, waits on. */
  private end(l: Line, c: KeptChat, state: "mine" | "late", by?: "phone") {
    const a = c.ask!;
    const lines = by && a.brief ? a.brief.lines : a.lines;
    const open = state === "late" && this.late(l, this.until(c)) ? [] : left(c, { ...a, lines });
    const next = l.chats.put({ ...c, open, doubt: undefined, buried: undefined, ask: { ...a, lines, state, trouble: undefined, ...(state === "mine" && (a.state === "waiting" || a.state === "unsure") ? { away: a.state } : {}) } });
    this.showAsk(l, next.ask!);
    this.tell(l);
    if (open.length) this.begin(l, c.id);
  }

  /** The card in the bot's chat, from the ask as it is kept, and its message on the phone. */
  private showAsk(l: Line, a: KeptAsk) {
    this.putCard(l, a);
    this.phoneWant(l, a);
  }
  private putCard(l: Line, a: KeptAsk) {
    const b = this.bot(l.botId);
    // A send that ends after its line did (the token was changed meanwhile) still says so on its card.
    if (!a.item || !b || this.kept.get(l.botId) !== l.chats) return;
    const item: Item = { id: a.item, turn: a.turn, at: a.at, kind: "customerask", ...shownAsk(a) };
    const had = this.store.timeline(b.threadId).findLast((x) => x.id === a.item);
    // Held against what it is kept as: a value of Vault's stands there by its name, and that alone is no change.
    if (JSON.stringify(had) !== JSON.stringify(this.store.asKept(item))) this.put(l, b.threadId, item);
  }

  /* Sending. */

  private to(l: Line, c: KeptChat) {
    return { chat_id: c.tg, ...(c.way === "account" ? { business_connection_id: l.link.connection!.id } : {}) };
  }

  /** It answers by itself: saved as on its way, with no card, and sent. `own`: the card that said none was written goes along, and says how it ends. */
  private alone(l: Line, c: KeptChat, d: Omit<Drafted, "tokens" | "why" | "unread">, print: string, own?: KeptAsk) {
    const b = this.bot(l.botId)!;
    const { item, ...ask } = this.askFor(c, b, { ...d, why: "first" }, c.open, own);
    const next: KeptAsk = { ...ask, ...(own ? { item, stood: own.why } : {}), state: "sending", sent: { text: d.draft!, at: this.now(), by: "you" }, self: true, print };
    l.chats.put({ ...c, ask: next, ...this.past(c, next) }, true);
    this.deliver(l, c.id, next.ask);
    if (own) this.showAsk(l, l.chats.get(c.id)?.ask ?? next);
  }

  /**
    The person's Send, from the card or their phone. Everything is looked at before the ask is claimed, and it is claimed in the same
    moment, on the disk, before a byte goes out: a second press finds it on its way. From then on nothing keeps it from being sent.
  */
  private send(l: Line, id: string, o: { v: number; text: string; by: "you" | "phone"; remember?: boolean }) {
    const c = l.chats.get(id);
    const a = c?.ask;
    if (!c || !a?.item) throw new Error(WROTE_AGAIN);
    if (a.state === "sending") throw new Error("It's on its way already.");
    if (a.state === "sent") throw new Error(`Something was sent to ${a.name} already.`);
    if (a.state === "late" || this.late(l, a.until)) {
      if (waits(a)) this.end(l, c, "late");
      throw new Error("Over 24 hours have passed since they wrote, and Telegram takes no reply after that. Write to them in Telegram yourself.");
    }
    if (a.v !== o.v || a.state === "replaced") throw new Error(WROTE_AGAIN);
    if (a.tookBack) throw new Error(TOOK_BACK);
    // On the phone nobody can see that one may have arrived already.
    if (a.state !== "waiting" && !(a.state === "unsure" && o.by === "you")) throw new Error(outcome(a) ?? PHONE.over);
    const text = this.unhidden(o.text.trim(), a.draft?.trim());
    if (!text) throw new Error("Write what to send first.");
    if (text.length > TELEGRAM_TEXT_MAX) throw new Error(`That is too long: Telegram takes ${TELEGRAM_TEXT_MAX} characters, and this is ${text.length}.`);
    const t = this.tg(l);
    if (!l.api || !t) throw new Error(TROUBLE.key);
    if (t.way !== c.way || needsOf(t.way, l.link).some((n) => n === "account" || n === "reply")) throw new Error(l.link.connection ? "The bot may not answer in your Telegram account yet. Turn on Reply to messages for it, in Telegram's Chat Automation." : "The bot isn't connected to your Telegram account now, so nothing can be sent. Add it again in Telegram's Chat Automation.");
    const { trouble: _t, ...rest } = a;
    let next: KeptChat;
    try {
      // The phone shows fewer of their words than the card where there are many: an answer from there covers those alone.
      next = l.chats.put({ ...c, ask: { ...rest, state: "sending", sent: { text, at: this.now(), by: o.by }, ...(o.by === "phone" && a.brief ? { lines: a.brief.lines } : {}), ...(o.remember ? { remember: true } : {}) } }, true);
    } catch (e) {
      throw new Error(`${plainError(e, "It couldn't be saved.")} Nothing was sent.`);
    }
    this.unwrite(l, id);
    this.deliver(l, id, a.ask);
    this.showAsk(l, l.chats.get(id)?.ask ?? next.ask!);
    this.tell(l);
  }

  /**
    The one place a customer is written to. It goes once: only a sure no that passes, a wait that Telegram asks for or a call that never
    left this computer, is tried again, and only if it still may go then: the person may have answered themselves, paused the bot or changed
    what it says meanwhile. One with no end known never is.
  */
  private deliver(l: Line, id: string, ask: string) {
    const go = async () => {
      const from = this.count();
      for (let tries = 0; ; tries++) {
        const c = l.chats.get(id);
        const a = c?.ask;
        if (!c || a?.ask !== ask || a.state !== "sending") return;
        // One of its own that waited while they wrote on is written anew, for all of it.
        if (!this.mayStill(l, c, a) || (tries && a.self && !standsNow(c, a))) return this.settle(l, id, ask, { end: "held" });
        // Only the call itself is tried here: a save of its outcome that fails says nothing about whether it arrived.
        let end: End;
        try {
          const r = asRecord(await l.api!.call("sendMessage", { ...this.to(l, c), text: a.sent!.text, link_preview_options: { is_disabled: true } }, { ms: this.sendMs }));
          end = { end: "sent", mid: asInt(r?.message_id), tg: l.link.tg, of: l.link.owner?.id };
        } catch (e) {
          const t = e instanceof TgError ? e : new TgError("lost", "");
          end = { end: t.end === "refused" || t.end === "away" ? "refused" : "lost", error: t };
          const wait = t.end === "away" ? this.awayMs[Math.min(tries, this.awayMs.length - 1)] : t.end === "refused" && t.status === 429 ? Math.max(1, t.after, Math.min(2 * tries, 30)) * 1000 : undefined;
          if (wait !== undefined && !l.over && (a.self ? this.count() - from + wait <= this.selfWaitMs : t.end === "away" ? tries < 2 : !tries && t.after <= WAIT_MOST)) {
            await this.waitOut(l, wait);
            if (!l.over) continue;
          }
          // The engine is going down, before this no or while it was waited out: it never went, so the next one writes it anew.
          if (wait !== undefined && a.self && l.over && !this.started) end = { end: "held" };
        }
        return this.settle(l, id, ask, end);
      }
    };
    const p = go()
      .catch((e) => console.error("[telegram] after a send:", plainError(e, "unknown")))
      .finally(() => this.sends.delete(ask));
    this.sends.set(ask, p);
  }
  /** Waits, by the clock that only counts, for as long as the line runs: an engine that goes down waits for its sends. */
  private async waitOut(l: Line, ms: number) {
    for (const till = this.count() + ms; !l.over && this.count() < till; ) await new Promise((r) => setTimeout(r, Math.min(250, Math.max(1, till - this.count()))));
  }
  /** Whether a claimed send may go in this moment. The person's goes on their press, unless they have written there themselves since; one that goes by itself, only while all it answers still says what it answers. */
  private mayStill(l: Line, c: KeptChat, a: KeptAsk) {
    if (a.yours) return false;
    if (c.way === "account" && !l.link.connection) return false;
    return !a.self || (covers(c, a).length === a.lines?.length && this.alonable(l, c, a.print));
  }

  /* What Vault keeps. */

  private hide(s: string) {
    return this.runtime.vault?.hider?.text(s) ?? s;
  }
  /** The values of Vault's in a text, by their names. */
  private inVault(s: string) {
    return [...new Set((this.runtime.vault?.hider?.spots(s) ?? []).map((x) => x.name || "a value in Vault"))];
  }
  /**
    What the person wants sent, as it is to go: a card shows a value that Vault keeps by its name alone, so a reply that comes back as it was
    shown is the reply. Any other words with such a name in them can't be told for what was meant, and a customer is never sent the marks.
  */
  private unhidden(text: string, draft: string | undefined): string {
    if (!text.includes(HIDDEN_DOTS)) return text;
    if (draft !== undefined && this.hide(draft) === text) return draft;
    const name = new RegExp(`${HIDDEN_DOTS} ([A-Z][A-Z0-9_]*)`).exec(text)?.[1];
    throw new Error(name ? `“${hiddenAs(name)}” stands for a value that is kept in Vault and isn’t shown here. Write the value itself in its place, or take it out.` : `“${HIDDEN_DOTS}” stands for something that is hidden. Write it out, or take it out.`);
  }

  /** How a send ended. One that can't be saved is known here, and saved as soon as it can be (mend): it is never sent again to find out. */
  private settle(l: Line, id: string, ask: string, r: End) {
    this.ends.set(ask, r);
    this.settled(this.lines.get(l.botId) ?? l, id, ask, r);
    this.ends.delete(ask);
  }
  /** A line that has ended meanwhile (the bot moved, or its token went) still keeps it, unless the bot or its chats are gone. */
  private settled(l: Line, id: string, ask: string, r: End) {
    if (this.kept.get(l.botId) !== l.chats) return;
    const c = l.chats.get(id);
    const a = c?.ask;
    if (!c || a?.ask !== ask || a.state !== "sending") return;
    // Another bot may have been connected while it was on its way, and the chat numbered for that one: with a number of the bot before, a
    // customer's message that has the same one would be taken for seen.
    const mid = r.tg === c.bot && r.of === (c.of ?? r.of) ? r.mid : undefined;
    if (r.end === "sent" || a.came) return this.arrived(l, c, mid ?? a.came);
    const { self, came: _m, sent, trouble: _t, print: _p, yours, stood, ...rest } = a;
    if (r.end === "held") {
      // It never went. Where the person answered themselves it is over; one that was to go by itself is looked at afresh.
      if (yours) {
        const next = l.chats.put({ ...c, ask: { ...rest, state: "answered" } });
        this.showAsk(l, next.ask!);
      } else if (self && a.item) {
        // It went from a card that said no reply was written: that is so again, until another is (mendOne).
        const { draft: _d, from: _f, odd: _o, question: _q, topic: _i, more: _r, ...bare } = rest;
        const next = l.chats.put({ ...c, ask: { ...bare, state: "waiting", why: stood ?? "failed", quiet: true, v: a.v + 1, again: { n: 1, at: this.now() } } });
        this.showAsk(l, next.ask!);
      } else if (self) l.chats.put({ ...c, ask: undefined });
      else {
        const next = l.chats.put({ ...c, ask: { ...rest, state: "waiting", trouble: this.refusal(c, new TgError("refused", "", { status: 400, said: "BUSINESS_CONNECTION" })) } });
        this.showAsk(l, next.ask!);
      }
      this.tell(l);
      return this.mendOne(l, id);
    }
    const item = a.item ?? uid("it");
    if (r.end === "lost") {
      // Something was sent, so that no reply was written is over: what they write next is another ask, as after any other.
      const { held: _h, quiet: _q, ...one } = rest;
      const next = l.chats.put({ ...c, doubt: true, ask: { ...one, sent, item, state: "unsure" } });
      this.showAsk(l, next.ask!);
      this.notify(l);
    } else {
      const late = r.error?.said.includes("PEER_USAGE_MISSING") ?? false;
      // Disconnected while it waited to go: nothing can be sent from here any more, so it is the person's, as all that waited then is (release).
      const b = this.store.bots.find((x) => x.id === l.botId);
      const off = !late && b !== undefined && !b.lives && !b.telegram;
      const next = l.chats.put({ ...c, ...(late || off ? { open: [] } : {}), ask: { ...rest, item, state: late ? "late" : off ? "mine" : "waiting", ...(late || off ? {} : { trouble: this.refusal(c, r.error) }) } });
      this.showAsk(l, next.ask!);
      if (self && !late && !off) this.notify(l);
    }
    this.tell(l);
    // They wrote while it was on its way.
    this.mendOne(l, id);
  }
  private refusal(c: KeptChat, e: TgError | undefined): string {
    if (!e || e.end === "away") return "Telegram can't be reached now, so nothing was sent. Try again.";
    if (e.status === 401 || e.status === 404) return "Telegram doesn't take the bot's token any more, so nothing was sent.";
    if (e.status === 429) return `Telegram asks to wait ${e.after} seconds. Nothing was sent yet.`;
    if (e.said.includes("BUSINESS_CONNECTION")) return "The bot isn't connected to your Telegram account now, so nothing was sent. Add it again in Telegram's Chat Automation.";
    if (e.said.includes("BOT_ACCESS")) return "The bot may not answer in your Telegram account, so nothing was sent. Turn on Reply to messages for it, in Telegram's Chat Automation.";
    if (e.status === 403) return `${c.name} has blocked the bot or left Telegram, so nothing was sent.`;
    return `Telegram didn't take it, so nothing was sent.${e.said ? ` It says: ${e.said}` : ""}`;
  }

  /** It arrived: the line is in the chat, the ask is over, and what it didn't cover is next. That it arrived is saved before anything else is done with it. */
  private arrived(l: Line, c: KeptChat, mid: number | undefined) {
    const a = c.ask!;
    const sent = a.sent!;
    const { trouble: _t, came: _m, remember, print: _p, yours: _y, stood: _s, ...rest } = a;
    const alone = Boolean(a.self) && !a.item;
    const open = left(c, a);
    // Changed while it was on its way: it was seen to in other words, as one that is changed after.
    const had = c.lines.map((x): KeptLine => (open.includes(x.id) && a.lines?.includes(x.id) ? { ...x, again: true } : x));
    // The one that came back from the account may be another than the one Telegram answered for (cameBack).
    const mids = [...new Set([a.came, mid])].filter((x) => x !== undefined && !had.some((y) => y.mid === x));
    const lines = [...had, ...(mids.length || (mid && had.some((x) => x.mid === mid)) ? mids : [undefined]).map((x) => this.ours(l, a, x))];
    let next = l.chats.put({ ...c, lines, open, doubt: undefined, buried: undefined, ask: { ...rest, state: "sent", ...(alone ? { unlisted: true as const } : {}) } });
    let note: PhoneNote | undefined;
    if (remember && a.question)
      this.quietly(l, () => {
        let more: Pick<KeptAsk, "kept" | "trouble">;
        try {
          // Every customer may be given it, on any day: this one's name stays out, and so does what is theirs or holds for today alone.
          const all = forEveryone(sent.text, c);
          if (!all) throw new Error("it has their name in it. You can add it without the name under Knowledge.");
          const only = onlyTheirs(all, c.lines.filter((x) => x.by === "customer").map((x) => x.text), a.question);
          if (only) throw new Error({ day: THAT_DAY, date: THAT_DATE, theirs: THEIRS_ONLY }[only]);
          const { id, before } = this.writer.saveAnswer(l.botId, { q: a.question!, a: all });
          if (id) note = { key: randomBytes(9).toString("base64url"), customer: c.id, ask: a.ask, name: a.name, kept: { id, q: a.question!, a: all, ...(before ? { before } : {}) } };
          more = id ? { kept: id } : {};
        } catch (e) {
          more = { trouble: `The answer wasn't kept: ${plainError(e, "it couldn't be saved.")}` };
        }
        next = l.chats.put({ ...next, ask: { ...next.ask!, ...more } });
      });
    // Told by the person, and new to it: they are asked whether the next customer may be told it too.
    if (!a.self && !remember) this.quietly(l, () => ((o) => o.learn && (next = l.chats.put({ ...next, ask: { ...next.ask!, ...o } })))(this.offer(l, next, next.ask!, sent.text)));
    if (alone) this.list(l, next);
    else this.showAsk(l, next.ask!);
    if (l.typed.delete(a.ask)) this.sayKept(l, next.ask!, note);
    this.tell(l);
    if (next.open.length) this.begin(l, c.id);
  }
  /**
    What the person told a customer, as new knowledge for them to add: the answer to a question it didn't know, or words that say something
    no file and no answer of its says. Under a customer's own words only what is no matter of theirs alone. `typed`: written in Telegram
    itself, where much that is no answer is written too, so it has to say something new. Never twice for one ask.
  */
  private offer(l: Line, c: KeptChat, a: KeptAsk, text: string, typed?: true): Pick<KeptAsk, "learn" | "offered"> {
    if (a.offered || !a.item || !text || text.length > ANSWER_A_MAX) return {};
    const theirs = c.lines.filter((x) => x.by === "customer").map((x) => x.text);
    const asked = Boolean(a.question) && text !== a.draft?.trim();
    if ((!asked || typed) && !this.writer.isNew(l.botId, text, theirs)) return {};
    const all = forEveryone(text, c);
    const check = all ? onlyTheirs(all, theirs, a.question) : "name";
    if (!asked && (check || (a.topic && a.topic !== "plain"))) return {};
    // The newest of what they wrote stands for the question, where the model gave none.
    const q = asked ? a.question! : (forEveryone((a.said.split("\n").findLast((x) => x.trim()) ?? "").trim(), c) ?? "");
    if (!q || q.length > ANSWER_Q_MAX) return {};
    return { offered: true, learn: { q, a: all || text, ...(check ? { check } : {}) } };
  }
  /** The person's press on it. Their words are looked at once more, as every customer may be told them. */
  taught(p: P<"telegram.learn">): null {
    const { b, l } = this.running(p.botId);
    const card = this.store.timeline(b.threadId).findLast((x) => x.kind === "customerask" && x.ask === p.ask);
    const c = card?.kind === "customerask" ? l.chats.get(card.customer) : undefined;
    const a = [c?.ask, ...(c?.was ?? [])].find((x) => x?.ask === p.ask);
    // Pressed twice, or in another window: it is done.
    if (card?.kind !== "customerask" || !card.learn) return null;
    const learn = a?.learn ?? card.learn;
    let kept: string | undefined;
    if (p.do === "add") {
      let text = this.unhidden(String(p.a ?? learn.a).trim(), learn.a);
      let q = this.unhidden(String(p.q ?? learn.q).trim(), learn.q);
      if (c) {
        const [all, ask] = [forEveryone(text, c), forEveryone(q, c)];
        const only = all === undefined || ask === undefined ? "name" : onlyTheirs(all, c.lines.filter((x) => x.by === "customer").map((x) => x.text), ask);
        if (only) throw new Error(NOT_FOR_ALL[only]);
        // A greeting that names them comes off, as it did from what was offered.
        [text, q] = [all!, ask!];
      }
      try {
        kept = this.writer.saveAnswer(l.botId, { q, a: text }).id;
      } catch (e) {
        throw new Error(plainError(e, "It couldn't be saved."));
      }
    } else if (p.do !== "skip") throw new Error("Add it, or leave it out.");
    const over = <A extends CustomerAsk>({ learn: _l, ...x }: A) => ({ ...x, ...(kept ? { kept } : {}) }) as A;
    if (c && a) {
      const of = (x: KeptAsk) => (x.ask === a.ask ? over(x) : x);
      l.chats.put({ ...c, ...(c.ask ? { ask: of(c.ask) } : {}), ...(c.was ? { was: c.was.map(of) } : {}) });
      this.showAsk(l, over(a));
    } else this.put(l, b.threadId, over(card));
    return null;
  }
  /** Under what the owner wrote on the phone: what became of it, and, where it is kept for every customer, a button that takes it out again. */
  private sayKept(l: Line, a: KeptAsk, note?: PhoneNote) {
    const text = `✓ ${outcome(a, this.language)}`;
    if (!note) return void this.say(l, text);
    void this.say(l, text, { reply_markup: { inline_keyboard: [[{ text: forgetButton(this.language), callback_data: buttonData(note.key, 1, "forget") }]] } }).then((mid) => this.noteLink(l, { notes: [...(l.link.notes ?? []), { ...note, ...(mid ? { mid } : {}) }].slice(-20) }));
  }
  /** "Don't remember", on the phone: the answer is taken out again as the app's Undo does, and the message says so. */
  private forgetKept(l: Line, note: PhoneNote) {
    this.writer.takeBack(l.botId, note.kept);
    this.noteLink(l, { notes: l.link.notes?.filter((n) => n !== note) });
    const c = l.chats.get(note.customer);
    const of = (x: KeptChat | undefined) => [x?.ask, ...(x?.was ?? [])].find((a) => a?.ask === note.ask);
    if (c && of(c)) {
      const clean = (a: KeptAsk): KeptAsk => (a.ask === note.ask ? { ...a, kept: undefined } : a);
      this.quietly(l, () => this.showAsk(l, of(l.chats.put({ ...c, ask: c.ask && clean(c.ask), was: c.was?.map(clean) }))!));
    } else {
      const b = this.bot(l.botId);
      const card = b && this.store.timeline(b.threadId).findLast((x) => x.kind === "customerask" && x.ask === note.ask);
      if (b && card?.kind === "customerask") {
        const { kept: _k, ...rest } = card;
        this.put(l, b.threadId, rest);
      }
    }
    const owner = l.link.owner;
    if (note.mid && owner) void l.api?.call("editMessageText", { chat_id: owner.id, message_id: note.mid, text: forgotten(note.name, this.language), link_preview_options: { is_disabled: true } }, { ms: this.phoneMs }).catch(() => {});
  }

  /** One that went by itself goes on the card of those, and is marked only then: an engine that stopped in between puts it there as it starts. */
  private list(l: Line, c: KeptChat) {
    const a = c.ask!;
    this.done(l, { customer: c.id, name: c.name, said: a.said || (a.media ?? []).join(", "), sent: a.sent!.text, at: a.sent!.at, ...(a.topic ? { topic: a.topic } : {}) });
    this.quietly(l, () => void l.chats.put({ ...c, ask: { ...a, unlisted: undefined } }));
  }
  /** The card of what it answered by itself: the same one while nothing else is said in the chat, on the same day. Also for a line that has ended meanwhile, unless the bot or its chats are gone. */
  private done(l: Line, d: CustomerDone) {
    const b = this.bot(l.botId);
    if (!b || this.kept.get(l.botId) !== l.chats) return;
    if (this.store.timeline(b.threadId).some((x) => x.kind === "customersdone" && x.list.some((y) => y.customer === d.customer && y.at === d.at))) return;
    const last = this.store.timeline(b.threadId).at(-1);
    const day = (at: number) => new Date(at).toDateString();
    if (last?.kind === "customersdone" && day(last.at) === day(this.now())) this.put(l, b.threadId, { ...last, list: [...last.list, d].slice(-DONE_SHOWN), count: last.count + 1 });
    else this.put(l, b.threadId, { id: uid("it"), turn: this.store.threads.find((t) => t.id === b.threadId)?.turns ?? 0, at: this.now(), kind: "customersdone", list: [d], count: 1 });
  }

  /* The person's phone. */

  /** The language the owner reads on their phone: the app's, and on a server the one the window told it. */
  private get language() {
    return this.store.settings.language;
  }
  /** What the engine says in English, a refusal too, as the phone says it. */
  private said(text: string) {
    return say(text, this.language);
  }
  /**
    Another language was chosen: each ask that waits is said anew where it stands on the phone, and nothing new is sent there. Also as a line
    opens, as the choice may have been made while none ran here. One that reads the same is left alone (printOf).
  */
  private reworded(l: Line) {
    for (const id of l.chats.ids()) {
      const a = l.chats.get(id)?.ask;
      if (a?.state === "waiting" && (a.phone || l.mids.has(a.ask))) this.phoneWant(l, a);
    }
  }
  /** A line of ours in the owner's chat, in their language already. */
  private say(l: Line, text: string, more: Record<string, unknown> = {}): Promise<number | undefined> {
    const owner = l.link.owner;
    if (!owner || !l.api || l.over) return Promise.resolve(undefined);
    return l.api.call("sendMessage", { chat_id: owner.id, text, link_preview_options: { is_disabled: true }, ...more }, { ms: this.phoneMs }).then(
      (r) => {
        this.reached(l, true);
        return asInt(asRecord(r)?.message_id);
      },
      () => undefined,
    );
  }
  /** Whether messages to the owner's chat get there, as the bot's Telegram page says it: nobody would know otherwise why their phone is silent. */
  private reached(l: Line, yes: boolean, blocked = false) {
    const t = this.tg(l);
    if (yes) l.deaf = undefined;
    const phoneTrouble = yes || !t?.phone ? undefined : phoneOff(blocked, t.username);
    if (!l.over && t && t.phoneTrouble !== phoneTrouble) this.patch(l.botId, { phoneTrouble });
  }
  private phoneWant(l: Line, a: KeptAsk) {
    if (l.over || !a.item || a.state === "sending") return;
    // One that never showed there has nothing to put right.
    if (a.state !== "waiting" && !a.phone && !l.mids.has(a.ask) && !l.want.has(a.ask) && !l.phoning) return;
    l.want.set(a.ask, a);
    this.phoneGo(l);
  }
  private phoneGo(l: Line) {
    if (l.phoning || l.over || !l.want.size) return;
    l.phoning = true;
    void this.phoneRun(l)
      .catch((e) => console.error("[telegram] the phone:", e instanceof Error ? e.message : "unknown"))
      .finally(() => (l.phoning = false));
  }
  /** One after another, each as it stands when its turn comes. What can't be reached now is tried again as Telegram answers. */
  private async phoneRun(l: Line) {
    while (!l.over && l.want.size) {
      const owner = l.link.owner;
      const next = l.want.entries().next().value!;
      const askId = next[0];
      let a = next[1];
      l.want.delete(askId);
      if (!owner || !l.api) continue;
      const had = l.mids.get(askId) ?? a.phone;
      if (!had && (a.state !== "waiting" || a.tookBack || l.deaf || (l.refused.get(askId) ?? 0) >= PHONE_TRIES || !this.tg(l)?.phone)) continue;
      try {
        // Ahead of the message that asks about it. The ask may have changed while that went.
        if (await this.passOn(l, a, owner.id)) {
          const now = l.chats.get(a.customer)?.ask;
          if (now?.ask === askId) a = now;
          if (a.state === "sending") continue;
        }
        if (l.over) return;
        const lang = this.language;
        const view = phoneView(a, lang);
        const shown = printOf(view);
        if (had?.shown === shown) continue;
        const r = await l.api.call(had ? "editMessageText" : "sendMessage", { chat_id: owner.id, ...view, link_preview_options: { is_disabled: true }, ...(had ? { message_id: had.mid } : {}) }, { ms: this.phoneMs });
        const mid = had?.mid ?? asInt(asRecord(r)?.message_id);
        l.refused.delete(askId);
        this.reached(l, true);
        if (mid) this.phoneSaid(l, a, { mid, shown, v: a.v, ...(lang === "id" ? { lang } : {}) });
      } catch (e) {
        const t = e instanceof TgError ? e : new TgError("lost", "");
        if (l.over) return;
        if (t.end === "refused" && t.status === 429) {
          if (!l.want.has(askId)) l.want.set(askId, a);
          await new Promise((r) => setTimeout(r, Math.min(60, Math.max(1, t.after)) * 1000));
        } else if (t.end === "refused") {
          // It says this already, is gone from there, or the owner blocked the bot: nothing to do again. A new one is tried a few times more.
          const n = had ? 0 : (l.refused.get(askId) ?? 0) + 1;
          if (n) l.refused.set(askId, n);
          if (t.status === 403) l.deaf = true;
          if (t.status === 403 || n >= PHONE_TRIES) this.reached(l, false, t.status === 403);
          if (had) this.phoneSaid(l, a, { mid: had.mid, shown: printOf(phoneView(a, this.language)), v: a.v, ...(this.language === "id" ? { lang: this.language } : {}) });
        } else {
          if (!l.want.has(askId)) l.want.set(askId, a);
          return;
        }
      }
    }
  }
  /**
    What a customer sent the bot that isn't words goes on to the owner's own chat there, as nobody else can look at it: the person has no
    chat with them, and nothing is downloaded here. True when it did something. The newest PASS_MOST go; one that Telegram won't forward is
    left out. The card says how many are there (passedOf).
  */
  private async passOn(l: Line, a: KeptAsk, owner: number): Promise<boolean> {
    if (a.way !== "bot" || a.state !== "waiting" || !a.media?.length || !this.tg(l)?.phone) return false;
    const chat = l.chats.get(a.customer);
    const list = chat?.ask?.ask === a.ask ? chat.lines.filter((x) => x.media && x.mid && !x.gone && (a.open ?? []).includes(x.id)).slice(-PASS_MOST).filter((x) => x.passed === undefined) : [];
    for (const x of list) {
      const name = `${a.customer} ${x.mid}`;
      let passed = l.passed.get(name);
      if (passed === undefined) {
        passed = true;
        try {
          const r = await l.api!.call("forwardMessage", { chat_id: owner, from_chat_id: chat!.tg, message_id: x.mid, disable_notification: true }, { ms: this.phoneMs });
          passed = asInt(asRecord(r)?.message_id) || true;
        } catch (e) {
          if (!(e instanceof TgError) || e.end !== "refused" || e.status === 429) throw e;
          passed = false;
        }
        // Known here before it is saved: on a disk that can't take it, it would be forwarded again at every look.
        l.passed.set(name, passed);
      }
      const c = l.over ? undefined : l.chats.get(a.customer);
      if (!c) return true;
      this.quietly(l, () => {
        l.chats.put({ ...c, lines: c.lines.map((y) => (y.id === x.id ? { ...y, passed: Boolean(passed), ...(typeof passed === "number" ? { there: passed } : {}) } : y)) });
        l.passed.delete(name);
      });
    }
    const c = l.over ? undefined : l.chats.get(a.customer);
    const now = c?.ask?.ask === a.ask ? passedOf(c, a.open ?? []) : undefined;
    if (c && now && now.passedOn !== c.ask!.passedOn) this.quietly(l, () => this.putCard(l, l.chats.put({ ...c, ask: { ...c.ask!, passedOn: now.passedOn } }).ask!));
    return list.length > 0;
  }
  private phoneSaid(l: Line, a: KeptAsk, p: NonNullable<KeptAsk["phone"]>) {
    if (l.over) return;
    l.mids.set(a.ask, p);
    if (l.mids.size > 200) l.mids.delete(l.mids.keys().next().value!);
    const c = l.chats.get(a.customer);
    if (!c) return;
    // What it shows now is known here either way; saved, the next engine knows it too.
    this.quietly(l, () => {
      if (c.ask?.ask === a.ask) l.chats.put({ ...c, ask: { ...c.ask, phone: p } });
      else if (c.was?.some((x) => x.ask === a.ask)) l.chats.put({ ...c, was: c.was.map((x) => (x.ask === a.ask ? { ...x, phone: p } : x)) });
    });
  }

  /** A button under one of our messages. Only the owner's press is one; anybody else's gets no answer at all. */
  private pressed(l: Line, q: Record<string, unknown> | undefined) {
    const from = asInt(asRecord(q?.from)?.id);
    const qid = asText(q?.id, 200);
    const at = asInt(asRecord(asRecord(q?.message)?.chat)?.id);
    if (!q || !qid || !l.link.owner || from !== l.link.owner.id || at !== l.link.owner.id) return;
    const answer = (text?: string) => void l.api?.call("answerCallbackQuery", { callback_query_id: qid, ...(text ? { text: text.slice(0, 200), show_alert: true } : {}) }, { ms: 10_000 }).catch(() => {});
    const over = this.said(PHONE.over);
    const b = readButton(q.data);
    if (b?.act === "forget") {
      const note = l.link.notes?.find((n) => n.key === b.key);
      if (!note) return answer(over);
      try {
        this.forgetKept(l, note);
        return answer();
      } catch (e) {
        return answer(this.said(plainError(e, PHONE.over)));
      }
    }
    const id = b && l.chats.byKey(b.key);
    const c = id ? l.chats.get(id) : undefined;
    const a = c?.ask;
    if (!b || !c || !a) return answer(over);
    if (a.key !== b.key) return answer(c.was?.find((w) => w.key === b.key)?.state === "replaced" ? this.said(PHONE.again) : over);
    if (a.state !== "waiting") return answer(a.state === "sending" ? this.said("It’s on its way.") : (outcome(a, this.language) ?? over));
    if (a.v !== b.v) return answer(this.said(PHONE.again));
    try {
      if (b.act === "mine") {
        this.unwrite(l, c.id);
        this.end(l, c, "mine", "phone");
      } else if (b.act === "send") {
        if (!a.draft) return answer(over);
        this.send(l, c.id, { v: b.v, text: a.draft, by: "phone" });
      } else
        void this.say(l, this.said(PHONE.edit), { reply_markup: { force_reply: true, input_field_placeholder: placeholder(a.name, this.language) } }).then((mid) => {
          if (mid) this.noteLink(l, { prompts: [...(l.link.prompts ?? []), { mid, key: b.key, v: b.v }].slice(-50) });
        });
      answer();
    } catch (e) {
      answer(this.said(plainError(e, PHONE.over)));
    }
  }

  /** The owner wrote to the bot. Only an answer to a message of ours that asked for words goes to a customer, and to the one it was about. */
  private ownerWrote(l: Line, m: Record<string, unknown>, start: boolean) {
    // They are there: what couldn't be shown is.
    l.deaf = undefined;
    l.refused.clear();
    for (const x of l.chats.due()) ((a) => a && this.phoneWant(l, a))(l.chats.get(x)?.ask);
    const to = asInt(asRecord(m.reply_to_message)?.message_id);
    if (start || !to) return void this.say(l, this.said(start ? PHONE.hello : PHONE.howTo));
    const prompt = l.link.prompts?.find((p) => p.mid === to);
    // To the voice message itself, which was passed on above the question about it: that is an answer as well, while it waits for one.
    const passed = prompt ? undefined : l.chats.byPassed(to);
    const id = prompt ? l.chats.byKey(prompt.key) : (l.chats.byPhone(to) ?? passed?.id);
    const a = id ? l.chats.get(id)?.ask : undefined;
    if (!id || !a) return void this.say(l, this.said(prompt ? PHONE.again : PHONE.howTo));
    if (passed && (a.state !== "waiting" || !(a.open ?? []).includes(passed.line))) return void this.say(l, this.said(PHONE.over));
    if (prompt && a.key !== prompt.key) return void this.say(l, this.said(PHONE.again));
    if (!prompt && a.state === "waiting" && a.draft) return void this.say(l, this.said(PHONE.pressEdit));
    // Its message there still showed what they wrote before.
    if (!prompt && a.state === "waiting" && a.phone?.v !== a.v) return void this.say(l, this.said(PHONE.again));
    const text = asText(m.text, TELEGRAM_TEXT_MAX * 2);
    if (!text.trim()) return void this.say(l, this.said(PHONE.wordsOnly));
    try {
      l.typed.add(a.ask);
      this.send(l, id, { v: prompt?.v ?? a.v, text, by: "phone", remember: !a.draft && Boolean(a.question) && !isBrief(a) });
    } catch (e) {
      l.typed.delete(a.ask);
      void this.say(l, this.said(plainError(e, PHONE.over)));
    }
  }

  /* On time. */

  /** A moment as the owner's clock shows it: this computer's, and on a server with the zone's name, as their phone may be in another. */
  private clockOf(at: number) {
    const d = new Date(at);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}${this.bots.server ? ` (${this.bots.server.zone})` : ""}`;
  }

  private look30() {
    for (const l of [...this.lines.values()]) {
      // This computer's clock was set, or it slept: Telegram is asked for the time before anything is called late.
      if (l.told && !this.sure(l)) l.poll?.kick();
      if (l.asking) void this.confirm(l);
      if (this.sure(l))
        for (const id of l.chats.late(this.time(l))) {
          const c = l.chats.get(id);
          if (c && waits(c.ask)) this.quietly(l, () => this.end(l, c, "late"));
        }
      if (this.sure(l))
        for (const id of l.chats.near(this.time(l), NEAR_MS)) {
          const c = l.chats.get(id);
          if (c?.ask && !c.ask.near) this.quietly(l, () => this.showAsk(l, l.chats.put({ ...c, ask: { ...c.ask!, near: this.clockOf(c.ask!.until) } }).ask!));
        }
      // A day that has gone by changes what the bot's row says, though nobody wrote.
      const b = this.bot(l.botId);
      const now = l.chats.standing(this.time(l));
      if (b && (now.customersOpen !== b.customersOpen || now.customersLate !== b.customersLate)) this.tell(l);
      this.mend(l);
      if (l.want.size) this.phoneGo(l);
    }
  }

  /* The person's presses (api.ts). */

  private running(botId: unknown): { b: Bot; l: Line } {
    const b = this.bots.live(String(botId ?? ""));
    const l = this.lines.get(b.id);
    if (!l) throw new Error(NO_LINE);
    return { b, l };
  }
  private setup(botId: string): TelegramSetup {
    const bot = this.store.bot(botId);
    const l = this.lines.get(botId);
    const t = bot.telegram;
    if (!l || !t?.needs.includes("start")) return { bot };
    // From now on their Start may come any moment.
    const anew = !l.code.live;
    const start = `https://t.me/${t.username}?start=${l.code.get()}`;
    if (anew) l.poll?.kick();
    return { bot, start };
  }
  /** The bot of the person's that a Telegram bot answers for already, other than this one. */
  private takenBy(tg: number, but: string) {
    return this.store.bots.find((b) => b.id !== but && !b.retired && b.telegram && (this.lines.get(b.id)?.link.tg ?? readLink(this.store.home, b.id)?.tg) === tg);
  }

  async connect(p: P<"telegram.connect">): Promise<TelegramSetup> {
    const b = this.bots.live(String(p.botId ?? ""));
    if (p.way !== "account" && p.way !== "bot") throw new Error("Customers write to your own account or to a separate bot: pick one.");
    if (!this.started) throw new Error("Liner Code is still starting. Try again in a moment.");
    const off = this.tokens.off();
    if (off) throw new Error(off);
    const token = p.token === undefined ? (b.telegram ? this.tokens.get(b.id) : undefined) : String(p.token).trim();
    if (!token) throw new Error("There is no token to use yet. Paste the one @BotFather gave you.");
    if (!tokenOk(token)) throw new Error("That doesn't look like a bot's token. @BotFather writes it as a number, a colon and a long row of letters: copy all of it.");
    const tg = botOfToken(token);
    const taken = () => {
      const other = this.takenBy(tg, b.id);
      if (other) throw new Error(`That Telegram bot answers for ${other.name} already. Make another one in @BotFather for ${b.name}.`);
    };
    taken();
    await this.tokens.ready();
    // One that was disconnected a moment ago is still telling Telegram what it had taken.
    await Promise.allSettled([...this.parting]);
    try {
      const { me, hook } = await this.whoIs(token);
      if (!me.username || me.id !== tg) throw new Error("Telegram doesn't know that as a bot. Copy the token again from @BotFather.");
      // Never taken off: whoever set it up still counts on it.
      if (hook) throw new Error(`@${me.username} sends its messages to another service already, so Liner Code can't read them. Make a new bot in @BotFather for this.`);
      const now = this.bots.live(b.id);
      // Asked again: another of the person's bots may have taken it while Telegram answered. Nothing waits from here to the save.
      taken();
      const old = readLink(this.store.home, b.id);
      const same = old?.tg === tg;
      const had = now.telegram;
      // One that came back from its backup goes on with the same customers only as the same Telegram bot: by its number, which a new name or a new token
      // leaves as it is. Before anything is let go of: with another one, those who wait would be left to the person (release).
      const before = now.telegramHad;
      if (!had && before && p.other !== true && !(old?.tg ? same : before.username.toLowerCase() === me.username.toLowerCase())) throw new CodedError("CONFLICT", `That is the token of @${me.username}. This bot answered as @${before.username} before.`);
      // One that came back from its backup is as the person had it, but for what goes to customers by itself: that waits until they have finished (update).
      const was = had ?? now.telegramHad;
      // How long it wasn't connected is nothing it missed. With a new token for one whose old one stopped, it is.
      const link: KeptLink = same ? { ...old, secretary: me.secretary, left: undefined, ...(had ? {} : { worked: undefined }) } : { v: 1, tg, offset: 0, secretary: me.secretary };
      const line = this.lines.get(b.id);
      if (line && !same) this.part(line);
      this.halt(b.id);
      try {
        this.release(b.id, (c) => !same || c.way !== p.way);
        this.chatsOf(b.id).renumber(tg);
        writeLink(this.store.home, b.id, link);
        // Last, and whole or not at all: whatever failed before it, or in it, the token the bot had is still the one it has.
        this.tokens.put(b.id, token);
      } catch (e) {
        try {
          if (old) writeLink(this.store.home, b.id, old);
          else removeLink(this.store.home, b.id);
        } catch {
          // the same fault; open() sees that the link and the token don't go together
        }
        throw new Error(plainError(e, "It couldn't be saved. Try again."));
      }
      const telegram: BotTelegram = {
        way: p.way,
        username: me.username,
        name: me.name,
        needs: needsOf(p.way, link),
        ...(link.owner ? { owner: link.owner.name } : {}),
        answers: was?.answers ?? true,
        mode: had?.mode ?? "show",
        phone: was?.phone ?? true,
        always: was?.always ?? { refunds: true, complaints: true, discounts: true },
        more: was?.more ?? [],
        ...(p.way === "bot" ? { welcome: was?.welcome ?? this.said(TELEGRAM_WELCOME) } : was?.welcome ? { welcome: was.welcome } : {}),
        since: had?.since ?? this.now(),
      };
      this.store.putBot({ ...this.store.bot(b.id), telegram, version: now.version + 1 });
    } finally {
      // Also when something here couldn't be saved: the line that ran before runs again.
      const now = this.store.bots.find((x) => x.id === b.id);
      if (now) this.follow(now);
    }
    return this.setup(b.id);
  }
  /**
    Asks that can't be sent from here on are the person's own, and so is what no card showed yet: it gets one that says so, as nobody will
    be told of it otherwise. One on its way ends as it does.
  */
  private release(botId: string, which: (c: KeptChat) => boolean) {
    const b = this.store.bot(botId);
    const chats = this.chatsOf(botId);
    for (const id of chats.unsettled()) {
      const c = chats.get(id);
      if (!c || !which(c) || c.ask?.state === "sending") continue;
      const put = (a: KeptAsk) => this.store.putItem(b.threadId, { id: a.item!, turn: a.turn, at: a.at, kind: "customerask", ...shownAsk(a) });
      const was = waits(c.ask) ? { ...c.ask, state: "mine" as const, trouble: undefined } : undefined;
      const unseen = was ? left(c, was) : c.open;
      const own = unseen.length && !c.mine ? { ...this.askFor({ ...c, open: unseen }, b, { why: "first" }, []), state: "mine" as const } : undefined;
      chats.put({ ...c, open: [], doubt: undefined, buried: undefined, ask: own ?? was ?? c.ask, ...(own && was ? this.past({ ...c, ask: was }, own) : {}) });
      if (was) put(was);
      if (own) put(own);
    }
  }
  /** Asks Telegram whose token this is, whether Secretary Mode is on, and whether its messages go elsewhere. */
  private async whoIs(token: string) {
    const api = this.apiFor(token);
    try {
      const me = asRecord(await api.call("getMe", {}, { ms: 15_000 }));
      const hook = asRecord(await api.call("getWebhookInfo", {}, { ms: 15_000 }));
      return { me: this.meOf(me), hook: Boolean(asText(hook?.url, 2000)) };
    } catch (e) {
      const t = e instanceof TgError ? e : undefined;
      if (t?.end === "refused" && (t.status === 401 || t.status === 404)) throw new Error("Telegram doesn't know that token. Copy it again from @BotFather.");
      if (t?.end === "refused") throw new Error(t.status === 429 ? "Telegram asks to wait a little. Try again in a minute." : "Telegram didn't take that token. Copy it again from @BotFather.");
      throw new Error(t?.end === "away" ? t.message : "Telegram didn't answer. Look at your internet, then try again.");
    }
  }
  private meOf(me: Record<string, unknown> | undefined) {
    const username = /^\w{3,40}$/.exec(asText(me?.username, 60))?.[0] ?? "";
    return { id: me?.is_bot === true ? (asInt(me.id) ?? 0) : 0, username, name: cleanName(asText(me?.first_name, 200)), secretary: me?.can_connect_to_business === true };
  }

  /** Where it stands, with Telegram asked once more: what changed in @BotFather shows at once. */
  async look(p: P<"telegram.look">): Promise<TelegramSetup> {
    const { b, l } = this.running(p.botId);
    if (l.api) {
      try {
        const me = this.meOf(asRecord(await l.api.call("getMe", {}, { ms: 10_000 })));
        if (!l.over && me.id === l.link.tg && me.username) {
          if (me.secretary !== l.link.secretary) this.saveLink(l, { secretary: me.secretary });
          const t = this.tg(l)!;
          if (t.username !== me.username || t.name !== me.name) this.patch(b.id, { username: me.username, name: me.name });
          this.stand(l);
          // It takes the token after all, and the poll had given up on it.
          if (t.trouble?.why === "token") {
            this.trouble(l, undefined);
            this.poll(l);
          }
        }
      } catch (e) {
        if (!l.over && e instanceof TgError && e.end === "refused" && (e.status === 401 || e.status === 404)) this.trouble(l, "token");
      }
    }
    this.bots.live(b.id);
    return this.setup(b.id);
  }

  update(p: P<"telegram.update">): Bot {
    const { b, l } = this.running(p.botId);
    const t = b.telegram!;
    const next: Partial<BotTelegram> = {};
    const flag = (x: unknown) => {
      if (typeof x !== "boolean") throw new Error("That is on or off.");
      return x;
    };
    if (p.answers !== undefined) next.answers = flag(p.answers);
    if (p.phone !== undefined) next.phone = flag(p.phone);
    if (p.mode !== undefined) {
      if (p.mode !== "show" && p.mode !== "self") throw new Error("It shows you first, or answers easy ones by itself.");
      next.mode = p.mode;
    }
    if (p.always !== undefined) {
      const always: TelegramAlways = { ...t.always };
      for (const k of ["refunds", "complaints", "discounts"] as const) if (p.always?.[k] !== undefined) always[k] = flag(p.always[k]);
      next.always = always;
    }
    if (p.more !== undefined) {
      const list = (Array.isArray(p.more) ? p.more : []).map((x) => cleanText(String(x ?? "")).replace(/\s+/g, " ").trim()).filter(Boolean);
      const more = list.filter((x, i) => list.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
      if (more.length > TELEGRAM_MORE_MAX) throw new Error(`It can always ask you about ${TELEGRAM_MORE_MAX} more things at most.`);
      const long = more.find((x) => x.length > TELEGRAM_MORE_LEN);
      if (long) throw new Error(`“${long.slice(0, 30)}…” is too long: ${TELEGRAM_MORE_LEN} characters at most.`);
      next.more = more;
    }
    if (p.welcome !== undefined) {
      const welcome = cleanText(String(p.welcome));
      if (welcome.length > TELEGRAM_WELCOME_MAX) throw new Error(`The welcome is ${TELEGRAM_WELCOME_MAX} characters at most.`);
      next.welcome = welcome || this.said(TELEGRAM_WELCOME);
    }
    // Switched, it is tried afresh.
    if (next.phone !== undefined && next.phone !== t.phone) {
      l.deaf = undefined;
      l.refused.clear();
      next.phoneTrouble = undefined;
    }
    // With the mode said, connecting is finished: what it was before is offered no more.
    if (next.mode !== undefined && b.telegramHad) this.store.putBot((({ telegramHad: _h, ...rest }) => rest)(b));
    const bot = this.patch(b.id, next, (next.answers ?? t.answers) !== t.answers || (next.mode ?? t.mode) !== t.mode);
    // Those who wait already show on the phone too from now on.
    if (next.phone && !t.phone)
      for (const id of l.chats.unsettled()) {
        const a = l.chats.get(id)?.ask;
        if (waits(a)) this.phoneWant(l, a);
      }
    return bot;
  }

  disconnect(p: P<"telegram.disconnect">): Bot {
    const b = this.bots.live(String(p.botId ?? ""));
    if (p.chats !== "keep" && p.chats !== "delete") throw new Error("Say whether the customers' chats stay.");
    if (!b.telegram) throw new Error(`${b.name} isn't connected to Telegram.`);
    const line = this.lines.get(b.id);
    if (line) this.part(line);
    this.halt(b.id);
    const old = readLink(this.store.home, b.id);
    try {
      if (p.chats === "keep") this.release(b.id, () => true);
      else {
        this.kept.delete(b.id);
        rmSync(telegramDir(this.store.home, b.id), { recursive: true, force: true });
        // Their words are on the cards too, and in that chat's log with every change of each: it is written anew without them.
        this.store.putTimeline(b.threadId, this.store.timeline(b.threadId).filter((x) => x.kind !== "customerask" && x.kind !== "customersdone"));
        this.lock(b.threadId);
      }
      // The bot is still in the owner's account, and Telegram tells of that once: which connection it is stays with the chats, so that the same
      // bot connected here again knows it (owned). No token, no word and nothing that lets anybody in: they press Start again.
      if (p.chats === "keep" && old?.connection) writeLink(this.store.home, b.id, { v: 1, tg: old.tg, offset: 0, secretary: false, before: [old.connection] });
      else removeLink(this.store.home, b.id);
    } catch (e) {
      // Said rather than half believed: it is still connected, and can be disconnected again.
      this.follow(this.store.bot(b.id));
      throw new Error(plainError(e, "It couldn't be taken off this computer. Try again."));
    }
    this.tokens.drop(b.id);
    const { telegram: _t, customersWait: _w, customersWriting: _g, customersOpen: _o, customersLate: _e, telegramAsk: _a, telegramHad: _h, customersAt, ...rest } = this.store.bot(b.id);
    const bot = this.store.putBot({ ...rest, version: b.version + 1, ...(p.chats === "keep" && customersAt ? { customersAt } : {}) });
    if (p.chats === "delete") this.saveOver();
    return bot;
  }
  /** After a bot's customers were deleted. The name of who waited was on its record: twice, as the copy kept of the last save has it until that is saved over. */
  saveOver() {
    try {
      this.store.flush();
      this.store.flush();
    } catch (e) {
      console.error("[telegram] the last save:", plainError(e, "unknown"));
    }
  }

  later(p: P<"telegram.later">): Bot {
    const b = this.bots.live(String(p.botId ?? ""));
    if (!b.telegramAsk) return b;
    const { telegramAsk: _a, ...rest } = b;
    // Its chat was told that it offers this, and has a tool for it.
    return this.store.putBot({ ...rest, version: b.version + 1 });
  }

  /* Moving to another computer (bot-move.ts). */

  /** Why a bot can't leave in this moment, in a sentence, where that ends by itself: a message of its is on its way out, whose end this engine alone will know, or the person is just connecting it. */
  busy(botId: string): string | undefined {
    const l = this.lines.get(botId);
    const name = this.store.bots.find((b) => b.id === botId)?.name ?? "It";
    if (!l) return undefined;
    if (l.phoning || l.chats.sending()) return `${name} is sending something on Telegram now. Wait a moment, then move it.`;
    return !l.link.owner && l.code.live ? `${name} is being connected to Telegram now. Press Start there first, or wait until that link has run out, then move it.` : undefined;
  }
  /** The Telegram bot a bot answers through, by its number, where all there is of it can be handed over; undefined where its token can't be read here. */
  along(botId: string): number | undefined {
    const token = this.tokens.get(botId);
    return token === undefined ? undefined : botOfToken(token);
  }
  /** Whether chats of a bot's customers are kept here, connected now or not. */
  hasChats(botId: string): boolean {
    return this.chatsOf(botId).ids().length > 0;
  }
  /** Whether they are as they were when the bot left with them: another computer has the newer. */
  asLeft(botId: string): boolean {
    return readLink(this.store.home, botId)?.left !== undefined;
  }
  /** Why this engine can't take a bot's Telegram bot, in a sentence; undefined when it can. */
  cantTake(botId: string, tg: unknown): string | undefined {
    const off = this.tokens.off();
    const n = asInt(tg);
    if (off || !n) return off ?? "That isn't a Telegram bot.";
    const other = this.takenBy(n, botId);
    return other && `Its Telegram bot answers for ${other.name} on ${this.bots.server?.name ?? "this Mac"} already.`;
  }
  /** The customers' chats of a bot that is frozen here, as they are kept, so many of them from the one after `after` on that one call stays small. */
  packChats(botId: string, after = ""): { list: unknown[]; last?: string } {
    const chats = this.chatsOf(botId);
    const list: KeptChat[] = [];
    let size = 0;
    for (const id of chats.ids().filter((x) => x > after).sort()) {
      const c = chats.get(id);
      if (!c) continue;
      size += Buffer.byteLength(JSON.stringify(c));
      if (list.length && size > this.callBytes) break;
      list.push(c);
    }
    return { list, last: list.at(-1)?.id };
  }
  /** The most of the customers' chats that goes in one call. */
  callBytes = 4_000_000;
  /**
    What else there is of it: the token, how the bot stands with Telegram, its settings, and the cards with customers' words, each behind the
    item it stands behind. Of one that was disconnected with its chats kept, those cards and what is known of its account.
  */
  packLine(botId: string): NonNullable<MoveCarry["telegram"]>[number] {
    const b = this.store.bot(botId);
    const cards = this.cardsOf(botId);
    const customers = this.chatsOf(botId).ids();
    const kept = readLink(this.store.home, botId);
    if (!b.telegram) return { bot: botId, ...(kept?.tg ? { link: { ...kept, left: undefined } } : {}), customers, cards };
    const token = this.tokens.get(botId);
    if (!token) throw new Error(`${b.name}'s Telegram token can't be read, so its Telegram can't go along. Open Settings › Vault, or paste the token again.`);
    const tg = botOfToken(token);
    const link: KeptLink = kept?.tg === tg ? kept : { v: 1, tg, offset: 0, secretary: false };
    // What was wrong here is this computer's own to say.
    const { trouble: _t, phoneTrouble: _p, ...is } = b.telegram;
    return { bot: botId, token, link, is, customers, cards };
  }
  /** The cards with customers' words in a bot's chat, each with the item it stands behind. */
  cardsOf(botId: string): MoveCard[] {
    const all = this.store.timeline(this.store.bot(botId).threadId);
    return all.flatMap((item, i) => (CARDS.has(item.kind) ? [{ ...(i ? { after: all[i - 1].id } : {}), item }] : []));
  }
  /** The same of a bot that goes on here, for its backup on the Mac (bot-move.ts copyChats): as of one that is disconnected, so with no token, which isn't even read for it. */
  copyLine(botId: string): NonNullable<BotCopyMore["telegram"]>[number] {
    const kept = readLink(this.store.home, botId);
    return { bot: botId, ...(kept?.tg ? { link: { ...kept, left: undefined } } : {}), customers: this.chatsOf(botId).ids(), cards: this.cardsOf(botId) };
  }
  /** A print of its customers' chats and of what is known of its account, but for what goes on by itself: how far Telegram was read, and when. It lets the engine go on in between, as there may be thousands. */
  async chatsPrint(botId: string): Promise<string> {
    const h = createHash("sha256");
    const chats = this.chatsOf(botId);
    for (const [i, id] of chats.ids().sort().entries()) {
      if (i % 20 === 19) await new Promise((r) => setImmediate(r));
      h.update(`${JSON.stringify(chats.get(id)) ?? id}\n`);
    }
    const { offset: _o, heard: _h, worked: _w, day: _d, ...link } = readLink(this.store.home, botId) ?? ({} as Partial<KeptLink>);
    return h.update(JSON.stringify(link)).digest("hex");
  }
  /**
    What came of a bot's customers is from its backup, as they were at `at`, and the bot isn't connected here: marked as chats are that a bot left
    with, so waking it tells of each who waited that they may have had an answer (wokeAlone). An answer that was on its way then may have arrived.
  */
  asOf(botId: string, at: number) {
    if (!this.hasChats(botId)) return;
    const b = this.store.bot(botId);
    const chats = this.chatsOf(botId);
    for (const id of chats.unsettled()) {
      const c = chats.get(id);
      if (c?.ask?.state !== "sending") continue;
      const { self: _s, came: _c, trouble: _t, print: _p, yours: _y, stood: _d, held: _h, quiet: _q, ...rest } = c.ask;
      const ask: KeptAsk = { ...rest, item: rest.item ?? uid("it"), state: "unsure" };
      chats.put({ ...c, doubt: true, ask });
      this.store.putItem(b.threadId, { id: ask.item!, turn: ask.turn, at: ask.at, kind: "customerask", ...shownAsk(ask) });
    }
    this.lock(b.threadId);
    chats.flush();
    writeLink(this.store.home, botId, { ...(readLink(this.store.home, botId) ?? { v: 1, tg: 0, offset: 0, secretary: false }), left: at });
  }
  /** Customers' chats that come with a bot: each kept as it was, over one of the same customer's from before. */
  takeChats(botId: string, list: unknown) {
    const chats = (Array.isArray(list) ? list : [undefined]).map(chatFrom);
    if (chats.some((c) => !c)) throw new Error("One of the customers' chats that came along isn't one, so nothing of it was taken.");
    const mine = this.chatsOf(botId);
    for (const c of chats) mine.put(c!);
    mine.flush();
  }
  /**
    The rest of it, for a bot that arrives here: nothing reads or sends until it wakes. `begun` is called once all of it was looked at,
    before the first of it is written. Given the same again it is the same again.
  */
  async takeLine(raw: NonNullable<MoveCarry["telegram"]>[number], begun: () => void, still: () => boolean) {
    const botId = String(raw?.bot ?? "");
    const token = typeof raw?.token === "string" && tokenOk(raw.token) ? raw.token : undefined;
    const link = linkFrom(raw?.link);
    const is = telegramFrom(raw?.is);
    const off = raw?.token === undefined && raw?.is === undefined && (raw?.link === undefined || link);
    if (!off && (!token || !link || !is || link.tg !== botOfToken(token))) throw new Error("Its Telegram came along in a way this computer can't take.");
    if (token) {
      const no = this.cantTake(botId, link!.tg);
      if (no) throw new Error(no);
      await this.tokens.ready();
    }
    if (!still()) throw new Error("That move was settled meanwhile.");
    begun();
    const came = new Set((Array.isArray(raw.customers) ? raw.customers : []).map(String));
    const chats = this.chatsOf(botId);
    // The ones of before are the same customers, as they were when it left: the newer took their place, and who was let go of there is gone here too.
    if (this.asLeft(botId)) chats.clear(came);
    // Any other this computer had of the bot, with a Telegram bot or an owner of then, go on as chats of this one.
    if (link) chats.renumber(link.tg, link.owner?.id, came);
    if (link) writeLink(this.store.home, botId, link);
    else removeLink(this.store.home, botId);
    if (token) this.tokens.put(botId, token);
    const b = this.store.bot(botId);
    const list = [...this.store.timeline(b.threadId)];
    for (const c of Array.isArray(raw.cards) ? raw.cards : []) {
      const item = c?.item;
      if (!item || !CARDS.has(item.kind) || typeof item.id !== "string" || !/^[\w-]{1,80}$/.test(item.id)) continue;
      const at = list.findIndex((x) => x.id === item.id);
      const behind = list.findIndex((x) => x.id === c.after);
      if (at >= 0) list[at] = item;
      else list.splice(c.after === undefined ? 0 : behind < 0 ? list.length : behind + 1, 0, item);
    }
    this.store.putTimeline(b.threadId, list);
    this.lock(b.threadId);
    if (!is || !link) return void (chats.ids().length && this.store.putBot({ ...b, customersAt: this.now() }));
    const { telegramAsk: _a, telegramHad: _h, ...rest } = b;
    this.store.putBot({ ...rest, telegram: { ...is, needs: needsOf(is.way, link), ...(link.owner ? { owner: link.owner.name } : {}) } });
  }
  /**
    Another computer has a bot's Telegram now, and this one lets go of the token. `left`: the person's Mac, which keeps the customers' chats, their
    cards and how it stood as they were, marked as that. `all`: a server the bot went home from, or a move that was undone: those go too, as when it
    is disconnected. `token`: only that, where what is here may be the newer. The bot is frozen here; woken without that other computer, it offers to
    connect again. The record first: whatever stops this in between, a token whose bot has no Telegram goes as the engine starts (start).
  */
  letGo(botId: string, how: "left" | "all" | "token") {
    const b = this.store.bots.find((x) => x.id === botId && !x.retired);
    if (!b) return;
    if (b.telegram) {
      const { telegram: _t, customersWait: _w, customersWriting: _g, customersOpen: _o, customersLate: _e, customersAt, ...rest } = b;
      this.store.putBot({ ...rest, telegramAsk: true, ...(how !== "all" && customersAt ? { customersAt } : {}) });
    }
    this.halt(botId);
    this.tokens.drop(botId);
    if (how === "token") return;
    if (how === "left") return void (this.hasChats(botId) && writeLink(this.store.home, botId, { ...(readLink(this.store.home, botId) ?? { v: 1, tg: 0, offset: 0, secretary: false }), left: this.now() }));
    removeLink(this.store.home, botId);
    this.chatsOf(botId).clear();
    const had = this.store.threads.some((t) => t.id === b.threadId) ? this.store.timeline(b.threadId) : [];
    if (had.some((x) => CARDS.has(x.kind))) {
      this.store.putTimeline(b.threadId, had.filter((x) => !CARDS.has(x.kind)));
      this.lock(b.threadId);
    }
    this.saveOver();
  }

  /**
    A bot came home with no Telegram and none of its customers' chats: they were deleted where it lived, so the ones kept here from when it left
    go as well. Not where that computer still has them and couldn't hand them over: then the bot offers to connect.
  */
  cameWithout(botId: string) {
    const b = this.store.bots.find((x) => x.id === botId && !x.retired);
    if (b && !b.telegram && !b.telegramAsk && this.asLeft(botId)) this.letGo(botId, "all");
  }
  /** A bot was woken here without the computer that had its Telegram: who waited as it left may have had an answer there since, and their cards say so before the person sends one. */
  wokeAlone(botId: string) {
    const b = this.store.bots.find((x) => x.id === botId && !x.retired && !x.lives);
    const link = readLink(this.store.home, botId);
    if (!b || b.telegram || !link?.left) return;
    const chats = this.chatsOf(botId);
    for (const id of chats.unsettled()) {
      const c = chats.get(id);
      if (!c || !waits(c.ask)) continue;
      const ask: KeptAsk = { ...c.ask, note: `${b.name} lived on another computer since, so they may have had an answer to this already.` };
      chats.put({ ...c, ask });
      this.store.putItem(b.threadId, { id: ask.item!, turn: ask.turn, at: ask.at, kind: "customerask", ...shownAsk(ask) });
      this.lock(b.threadId);
    }
    const { left: _l, ...rest } = link;
    if (rest.tg) writeLink(this.store.home, botId, rest);
    else removeLink(this.store.home, botId);
  }

  customers(p: P<"telegram.customers">): Customer[] {
    return this.chatsOf(this.bots.live(String(p.botId ?? "")).id).rows();
  }
  chat(p: P<"telegram.chat">): CustomerChat {
    return this.chatsOf(this.bots.live(String(p.botId ?? "")).id).chat(String(p.customer ?? ""));
  }

  /** "Leave this chat to me", on or off. */
  mine(p: P<"telegram.mine">): Customer[] {
    const { l } = this.running(p.botId);
    const c = l.chats.get(String(p.customer ?? ""));
    if (!c) throw new Error("There's no such customer.");
    if (typeof p.mine !== "boolean") throw new Error("That is on or off.");
    if (Boolean(c.mine) === p.mine) return l.chats.rows();
    // Nobody else could answer there: at the bot itself the person has no chat with them.
    if (p.mine && c.way === "bot") throw new Error("They write to the bot, not to you, so nobody would answer them. Leave it on.");
    this.unwrite(l, c.id);
    const over = p.mine && waits(c.ask);
    const { mine: _m, ...rest } = c;
    // On their own account they have all of it before them.
    const open = p.mine ? [] : c.open;
    const next = l.chats.put({ ...rest, open, ...(p.mine ? { mine: true as const, doubt: undefined, buried: undefined } : {}), ...(over ? { ask: { ...c.ask!, state: "mine" as const, trouble: undefined } } : {}) });
    if (over) this.showAsk(l, next.ask!);
    if (open.length) this.begin(l, c.id);
    this.tell(l);
    return l.chats.rows();
  }

  answer(p: P<"telegram.answer">): null {
    const { b, l } = this.running(p.botId);
    const id = l.chats.byAsk(String(p.ask ?? ""));
    const c = id ? l.chats.get(id) : undefined;
    const a = c?.ask;
    if (!c || !a?.item) throw new Error(WROTE_AGAIN);
    const v = Number(p.v);
    if (p.do === "send") {
      this.send(l, c.id, { v, text: String(p.text ?? a.draft ?? ""), by: "you" });
      return null;
    }
    if (a.state === "sending") throw new Error("It's on its way already.");
    if (a.v !== v || a.state === "replaced") throw new Error(WROTE_AGAIN);
    if (p.do === "mine") {
      if (!waits(a) && a.state !== "late") return null;
      this.unwrite(l, c.id);
      this.end(l, l.chats.get(c.id)!, "mine");
      return null;
    }
    if (p.do === "undo") return this.undo(l, c, a);
    if (p.do !== "again") throw new Error("Send it, answer it yourself, or have it written again.");
    if (a.state !== "waiting") throw new Error("That one is over.");
    if (l.quiet) throw new Error(l.quiet === "paused" ? `${b.name} is paused. Turn it on first.` : `${b.name} doesn't answer customers now. Turn that on in its settings first.`);
    if (this.late(l, a.until)) {
      this.end(l, c, "late");
      throw new Error("Over 24 hours have passed since they wrote, and Telegram takes no reply after that.");
    }
    if (a.tookBack || !c.open.length) throw new Error(TOOK_BACK);
    // The person's press is the yes to this one, also past the bot's week.
    this.line(l, c.id, true);
    return null;
  }

  /** One put away at the bot itself waits again, as it was, with a number of its own: a press on it as it was before is an old one. */
  private undo(l: Line, c: KeptChat, a: KeptAsk): null {
    if (c.way !== "bot") throw new Error("Customers write to your own account there, so you answer that one in Telegram.");
    if (this.tg(l)?.way !== c.way) throw new Error("Customers write to your own account now, so nothing can be sent to them from the bot any more.");
    if (a.state !== "mine" || !a.away) throw new Error("That one is over.");
    if (c.open.length) throw new Error(WROTE_AGAIN);
    const { away, ...rest } = a;
    const open = c.lines.filter((x) => a.lines?.includes(x.id) && !x.gone).map((x) => x.id);
    const next = l.chats.put({ ...c, open, ...(away === "unsure" ? { doubt: true as const } : {}), ask: { ...rest, state: away, v: a.v + 1 } });
    this.showAsk(l, next.ask!);
    this.tell(l);
    return null;
  }

  try(p: P<"telegram.try">): Promise<CustomerTry> {
    const b = this.bots.live(String(p.botId ?? ""));
    return this.writer.tryIt({ botId: b.id, text: String(p.text ?? "") });
  }
}
