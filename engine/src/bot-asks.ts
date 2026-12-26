/*
  Direct messages between the person's bots (contracts/src/bots.ts BotAsk with `origin`), from one bot's own chat to another's, and
  the count that keeps them in bounds. A message is words from a bot, marked as such wherever it is read: never the person's, never
  an order, and it raises nothing the asked bot may do. The asked bot answers in its own chat, where the person sees it, and its
  last words go back to the one that wrote. When it starts a piece of its own work to answer (as it may by itself), its answer
  waits for how that work ends (BotTask.askId, BotAsk.working).

  Every message carries the chat it began in (`origin`): the bot the person was writing to, or that woke by itself. The hand-ons
  (GROUP_HOPS_MAX) and the messages between bots (BotTalk, betweenMax) are counted there, so a chain can't start its count
  again by going through a third bot's chat; only the person's own words in that chat do, their Start on a plan there, their Go on, and a
  run of a routine they set up once the talk before it is over. Stop there holds all of it.

  Work a bot starts in a turn of a chain carries the chain too (BotTask.chain), so hearing how it ended starts no count anew. A turn
  the person wrote in is theirs: nothing of it goes to another bot, and the message is asked again.

  A chain that began in a turn a bot woke for by itself (`woke`) stays inside what holds such a turn: the asked bot's weekly cap
  for its wakes and the last tenth of its plan (bot-wakes.ts mayTake), and its tokens count to that cap.

  Settings › Bots says which bots may write to each other (mayMessage) and how many messages go before they stop (betweenMax): both
  are read as a message is sent and as it is given, so a change holds for one still on its way.

  Kept in the store, so a restart asks what was cut once more (a second cut drops it) and gives an answer once (engineStarted).
  Group chats have asks of their own (bot-groups.ts); the two never read each other's.
*/
import type { BotAsk, BotTalk, BotTask, Item, Thread } from "../../contracts/src/index.ts";
import { betweenMax, GROUP_HOPS_MAX, mayMessage, outWords } from "../../contracts/src/index.ts";
import { WAKE_QUIET_MS, WAKE_TURN_MS } from "../../contracts/src/wakes.ts";
import type { McpResult } from "./agent-tools.ts";
import { watchTurn, type Edges } from "./bot-edges.ts";
import { askOpen, askOver, ASKED_AGAIN, ASKED_IN, ended, isHelper, madeWith, sameWords, turnsWith } from "./bot-rules.ts";
import { answerPrompt, answersPrompt, livesWords, messagePrompt } from "./bot-words.ts";
import { lastWords, type Bots, type BotsRuntime } from "./bots.ts";
import { uid, type Store } from "./store.ts";

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const text = (t: string): McpResult => ({ content: [{ type: "text", text: t }] });
const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });
/** Why a message still on its way isn't given, once the person switched it off. */
const OFF = "the person doesn't let you two write to each other any more";
/** What the chat says as the count holds. */
const heldWords = (n: number) => `Stopped after ${n} messages between bots. Go on when you're ready.`;
/** The notice a turn the person stopped leaves (runtime.ts): theirs, not a restart's or a hold's. */
const YOU_STOPPED = "You stopped this turn.";
/** Why a message is dropped whose turns the engine went in each time. */
const CUT_TWICE = "it was cut off twice as Liner Code restarted";
const stoppedByYou = (items: Item[]) => items.some((x) => x.kind === "notice" && x.text === YOU_STOPPED);
/** Liner stopped the turn as stuck (bot-stuck.ts), and its card in the chat offers Try again. A card about a piece of work has that session's id. */
const stuckIn = (items: Item[], chatId: string) => items.some((x) => x.kind === "botstuck" && x.threadId === chatId);
/** Why a bot waiting further up hears nothing from a turn that got stuck. */
const STUCK = "made no progress and was stopped";
/** The person's own words are in the turn: they steered it, or answered in it. */
const theirs = (items: Item[]) => items.some((x) => x.kind === "user" && x.from === undefined);
const wrote = (items: Item[]) => items.some((x) => (x.kind === "text" && x.text.trim()) || x.kind === "tool");
/** Out of plan before it came to its words: nothing is written after its last step. "I'll look at the tests first" isn't the answer of a turn that was cut as it looked. */
const cutMidway = (end: End, items: Item[]) => end?.status === "limited" && !items.slice(items.findLastIndex((x) => x.kind === "tool") + 1).some((x) => x.kind === "text" && x.text.trim());

/** The longest message one bot writes another. */
export const MESSAGE_MAX = 2000;
type End = { turn: number; status: string } | null;
/** A message its bot isn't answering in this moment: not given yet, or its answer waits for what that bot asked or started. */
const WAITS = new Set<BotAsk["state"]>(["waiting", "relaying"]);
/** What a turn of a bot's own chat is part of: how many hand-ons its chain has gone, whose chat it began in, and the ask whose answer waits for what this turn asks. */
export type Chain = { hop: number; origin: string; parent?: string; woke?: true };

export class BotAsks {
  private bots: Bots;
  private store: Store;
  private runtime: BotsRuntime;
  /** The edges of each turn answering a message, by the ask: in memory only, as a restart cuts the turn anyway. */
  private edges = new Map<string, Edges>();
  /** Bots whose turn between bots has begun and whose end isn't seen to yet (settling): given nothing more meanwhile (bots.ts deliver). In memory only: a restart has engineStarted. */
  private open = new Set<string>();
  /** The tokens a chat had used as a turn of a `woke` chain began there, for its bot's week. */
  private meter = new Map<string, number>();
  /** For tests: the clock those edges run on. */
  edgeTimers: { setTimeout?: typeof setTimeout; clearTimeout?: typeof clearTimeout } = {};

  constructor(bots: Bots, store: Store, runtime: BotsRuntime) {
    this.bots = bots;
    this.store = store;
    this.runtime = runtime;
    const was = runtime.onPersonSpoke;
    runtime.onPersonSpoke = (id) => {
      was?.(id);
      this.personSpoke(id);
    };
    // Who may write to whom is in what each bot is told and offered, so a change to it counts as one to every bot: each opens fresh
    // with its next turn. How many messages may go is only read as they go.
    let message = store.settings.botDefaults?.message;
    store.on((e) => {
      if (e.type !== "settings" || e.settings.botDefaults?.message === message) return;
      message = e.settings.botDefaults?.message;
      for (const b of store.bots) if (!b.retired && !b.lives) store.putBot({ ...b, version: b.version + 1 });
      // Messages on their way that may not go any more are dropped now, not when the asked bot is next free.
      for (const a of this.direct().filter((x) => x.state === "waiting" && !this.may(x.from, x.to))) this.drop(a, OFF);
    });
  }

  /** Every direct message kept, oldest first: a group's asks are its own. */
  private direct() {
    return this.store.botAsks.filter((a) => a.groupId === undefined).sort((x, y) => x.createdAt - y.createdAt);
  }
  private find(id: string) {
    return this.store.botAsks.find((x) => x.id === id);
  }
  nameOf(botId: string | undefined) {
    return this.store.bots.find((b) => b.id === botId)?.name ?? "A bot";
  }
  /** One of the person's bots, not deleted, by its id or its name in any case. */
  botNamed(words: string) {
    const key = words.replace(/^@/, "").replace(/\s+/g, " ").trim().toLowerCase();
    return this.store.bots.find((b) => !b.retired && (b.id === words.trim() || b.name.toLowerCase() === key));
  }
  /** A bot's own chat, while it is there. */
  private chatOf(botId: string) {
    const id = this.store.bots.find((b) => b.id === botId)?.threadId;
    return this.store.threads.find((t) => t.id === id);
  }

  /** A quiet line in a bot's own chat, put once by its id. */
  private line(botId: string, o: { id: string; what: "sent" | "got" | "note"; bots?: string[]; text?: string; askId?: string; tone?: "warn" }) {
    const chat = this.chatOf(botId);
    if (chat && !this.store.timeline(chat.id).some((x) => x.id === o.id)) this.store.putItem(chat.id, { kind: "botline", turn: chat.turns, at: Date.now(), ...o });
  }

  /* The count, Stop and Go on: one of each for each chat the person writes in. */

  talkOf(botId: string): BotTalk {
    return this.store.botTalks.find((x) => x.botId === botId) ?? { botId, between: 0 };
  }
  /** Whether what began in a bot's chat is held: the person's Stop, or the count. */
  held(botId: string | undefined) {
    return botId !== undefined && this.talkOf(botId).heldBy !== undefined;
  }

  /** The person's words started a turn in a bot's own chat: the count of what began there starts again. A hold stays until Go on. */
  private personSpoke(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t || t.bot === undefined || t.room !== undefined || t.seat !== undefined) return;
    const talk = this.talkOf(t.bot);
    if (talk.between !== 0) this.store.putTalk({ ...talk, between: 0 });
  }

  /** `n` more messages went between bots in what began in this bot's chat: at the most, it holds and asks the person. */
  between(botId: string | undefined, n: number) {
    if (botId === undefined || !n || !this.store.bots.some((b) => b.id === botId && !b.retired)) return;
    const talk = this.talkOf(botId);
    const between = talk.between + n;
    const holds = between >= this.most && talk.heldBy === undefined;
    this.store.putTalk({ ...talk, between, ...(holds ? { heldBy: "count" as const, most: this.most } : {}) });
    if (holds) this.saysHeld(botId);
  }
  /** The count stopped what began in this chat: a line there and one notification, as nothing of it goes on before the person says so. */
  private saysHeld(botId: string) {
    this.line(botId, { id: uid("it"), what: "note", text: heldWords(this.most) });
    const chat = this.chatOf(botId);
    if (chat) this.store.emit({ type: "notify", threadId: chat.id, kind: "waiting", title: `${this.nameOf(botId)} needs you`, body: heldWords(this.most) });
  }
  /** The person pressed Start on a plan here: their word in this chat, so the count starts again as it does with a message of theirs. A hold stays until Go on. */
  startsAfresh(botId: string) {
    const talk = this.talkOf(botId);
    if (talk.heldBy === undefined && talk.between !== 0) this.store.putTalk({ ...talk, between: 0 });
  }
  /**
    A run of a routine the person set up begins in this chat: the count starts again too, or a calm morning's two messages would add up to
    the most over ten of them. Not while something that began here still goes between bots: a talk that won't end keeps its count.
  */
  runBegins(botId: string) {
    const going = this.direct().some((a) => a.origin === botId && (a.state === "waiting" ? this.lateWhy(a.to) === undefined : askOpen(a) || a.hearing || !a.heard));
    if (!going) this.startsAfresh(botId);
  }

  /** How many messages go between bots before they stop and ask, as the person set it. */
  private get most() {
    return betweenMax(this.store.settings.botDefaults);
  }
  /** Whether the person lets one bot write to another now. */
  private may(from: string, to: string) {
    const [a, b] = [from, to].map((id) => this.store.bots.find((x) => x.id === id));
    return Boolean(a && b) && mayMessage(this.store.settings.botDefaults, a!, b!);
  }

  /** Whose Stop holds a piece of work: the lead of its plan, or the chat the chain it was started in began in. Nobody's else. */
  holderOf(task: BotTask): string | undefined {
    return task.planIn ?? (task.askId ? this.find(task.askId)?.origin : undefined) ?? task.chain?.origin;
  }
  /** Whether a piece of work in line may start as far as Stop and the count go. */
  mayStart(task: BotTask) {
    return !this.held(this.holderOf(task));
  }

  /**
    bots.talk.stop: everything between bots that began in this bot's chat holds, its plans' work included. The turns going for it
    stop; its work is held, not ended (Go on carries it on), and work in line stays in line. A turn of the person's own, in any
    of these chats, goes on: this Stop is not for that one.
  */
  stop(p: { id: string }): BotTalk {
    const b = this.bots.live(String(p.id ?? ""));
    const talk = this.talkOf(b.id);
    if (talk.heldBy === "you") return talk;
    const next = this.store.putTalk({ ...talk, heldBy: "you" });
    for (const task of this.store.botTasks.filter((x) => x.state === "working" && this.holderOf(x) === b.id)) {
      this.store.putTask({ ...task, held: true });
      if (task.threadId && this.runtime.isRunning(task.threadId)) this.runtime.stop(task.threadId, "you");
    }
    for (const a of this.direct().filter((x) => x.origin === b.id)) {
      const chat = a.state === "asking" || a.working ? this.chatOf(a.to) : a.hearing ? this.chatOf(a.from) : undefined;
      if (chat) this.cutTurn(chat.id);
    }
    if (this.bots.hearsPlan(b.threadId)) this.cutTurn(b.threadId);
    return next;
  }
  /** Stops a turn between bots in a chat, unless the person's own words are in it by now. */
  private cutTurn(chatId: string) {
    if (this.runtime.isRunning(chatId) && !this.runtime.personSpoke(chatId)) this.runtime.stop(chatId, "other");
  }

  /** bots.talk.goOn: it goes on where it stopped: held work carries on, the lines move, and what waited is asked and heard. */
  goOn(p: { id: string }): BotTalk {
    const b = this.bots.live(String(p.id ?? ""));
    const talk = this.talkOf(b.id);
    if (talk.heldBy === undefined) return talk;
    const next = this.store.putTalk({ botId: b.id, between: talk.heldBy === "count" ? 0 : talk.between });
    // Work that never got its brief is briefed; held work goes on as its bot's line lets it, one piece at a time (bots.ts pump).
    this.bots.carryOnHeld(this.store.botTasks.filter((x) => x.state === "working" && !x.held && this.holderOf(x) === b.id));
    this.bots.pump();
    for (const id of new Set([b.id, ...this.direct().filter((a) => a.origin === b.id).flatMap((a) => [a.from, a.to])])) this.bots.deliver(id, true);
    return next;
  }

  /* What the bots' one gate asks (bots.ts deliver). */

  /**
    What waits for a bot in its own chat, given in one turn when it is free: first an answer to its own message (or that it was
    dropped), then the oldest message to it. False, and nothing done, when nothing waits or it can't now.
  */
  wake(botId: string, again: boolean): boolean {
    const asks = this.direct();
    const chat = this.chatOf(botId);
    const b = this.store.bots.find((x) => x.id === botId);
    if (!chat || !b) return false;
    const goes = (a: BotAsk) => !this.held(a.origin) && (!a.woke || this.bots.wakes.mayTake(b));
    // Messages sent in one turn are heard together, once all are over; not for one to a bot that can't answer now (lateWhy), which comes later.
    const later = (a: BotAsk) => WAITS.has(a.state) && this.lateWhy(a.to) !== undefined;
    const ready = asks.find((a) => a.from === botId && askOver(a) && !a.heard && madeWith(a, asks).every((x) => askOver(x) || later(x)) && goes(a));
    // An answer whose own hearing failed isn't given again by itself while the chat stands failed, so a failing turn can't loop. One
    // another bot's answer waits on is given once more, and then that one is dropped (heardEnd): a chain never waits on a failure.
    if (ready && (again || chat.status !== "error" || !ready.fails || (ready.parent && ready.fails < 2))) {
      const set = madeWith(ready, asks);
      return this.hear(botId, chat.id, set.filter((a) => askOver(a) && !a.heard), set.filter(later));
    }
    const asked = asks.find((a) => a.to === botId && a.state === "waiting" && goes(a));
    // Sent before the person switched messages off: it isn't given any more, and the one that wrote hears why.
    if (asked && !this.may(asked.from, asked.to)) {
      this.drop(asked, OFF);
      return this.wake(botId, again);
    }
    return asked ? this.answer(botId, chat.id, asked) : false;
  }

  /** Why a bot answers nothing until something else happens, in the words its asker hears: the person paused it (or it is gone), it is out of plan, or it waits for the person's answer. None when it can. */
  private lateWhy(botId: string): string | undefined {
    const b = this.store.bots.find((x) => x.id === botId);
    if (!b || b.paused || b.retired !== undefined) return "is paused";
    const chat = this.chatOf(botId);
    if (!chat || this.runtime.isRunning(chat.id)) return undefined;
    if (chat.status === "limited") return `is ${outWords(chat.agent)}`;
    return chat.status === "waiting" ? "waits for the person's answer to a question of its own" : undefined;
  }
  /** A bot was paused, or its turn ended: if it can answer nothing now, those waiting on it beside others hear the answers already back (wake). */
  late(botId: string) {
    if (this.lateWhy(botId) === undefined) return;
    for (const from of new Set(this.direct().filter((a) => a.to === botId && WAITS.has(a.state)).map((a) => a.from))) this.bots.deliver(from);
  }

  /** A turn between bots began for a bot: until `settled`, deliver gives it nothing more. */
  settling(botId: string) {
    this.open.add(botId);
  }
  /**
    Its end is seen to by `see`, and what waits for the bot goes then. The person's own messages kept by a stop that wasn't theirs
    (a hold, an edge) go first: it wasn't for them.
  */
  settled(botId: string, chatId: string, end: End, see: () => void) {
    this.open.delete(botId);
    see();
    if (this.cutShort(chatId, end)) this.runtime.releaseQueue?.(chatId);
    this.bots.deliver(botId);
  }
  unsettled(botId: string) {
    return this.open.has(botId);
  }
  /** Whether a turn of a chat was one between bots: it gave a message, an answer, or how work of a chain ended. */
  turnWas(chatId: string, turn: number | undefined) {
    const key = `${chatId}:${turn}`;
    return this.direct().some((a) => a.turns?.includes(key)) || this.store.botTasks.some((t) => t.hearing === key);
  }
  /** Whether the words of a turn of a chat were another bot's to read, not the person's: it answered a message, or heard what its own answer to one waited for. */
  owed(chatId: string, turn: number) {
    const key = `${chatId}:${turn}`;
    return this.direct().some((a) => a.turns?.includes(key) && (a.parent !== undefined || this.chatOf(a.to)?.id === chatId));
  }
  /** Whether something of another bot's waits for a turn of this one. */
  waitsFor(botId: string) {
    return this.direct().some((a) => (a.to === botId && a.state === "waiting") || (a.from === botId && askOver(a) && !a.heard));
  }
  /** Whether a turn that heard something was cut before it could: stopped, but not in a way that counts as heard (stopHeard). */
  cutShort(chatId: string, end: End) {
    return end?.status === "stopped" && !this.stopHeard(chatId, end.turn);
  }
  /**
    Whether a stopped turn counts as having heard what it was given: the person stopped it, who saw it come, or Liner did as it got
    stuck, whose card has Try again. Given again by itself, a turn that hangs would go on so all night.
  */
  stopHeard(chatId: string, turn: number) {
    const items = this.turnOf(chatId, { turn, status: "stopped" });
    return stoppedByYou(items) || stuckIn(items, chatId);
  }

  private nextTurn(chatId: string) {
    return `${chatId}:${this.store.thread(chatId).turns + 1}`;
  }
  private drop(a: BotAsk, why: string, quiet = false) {
    this.store.putBotAsk({ ...a, state: "dropped", why, endedAt: Date.now(), ...(quiet ? { heard: true as const } : {}) });
    if (!quiet) this.bots.deliver(a.from);
  }

  /** What a turn of a `woke` chain used goes to its bot's week of wakes. */
  private startMeter(a: BotAsk, chatId: string) {
    if (a.woke) this.meter.set(chatId, this.bots.wakes.tokensOf(chatId));
  }
  private stopMeter(botId: string, chatId: string) {
    const was = this.meter.get(chatId);
    if (was === undefined) return;
    this.meter.delete(chatId);
    this.bots.wakes.charge(botId, this.bots.wakes.tokensOf(chatId) - was);
  }

  /** The asked bot's turn: the message, as another bot's words. It is cut past WAKE_TURN_MS, or after WAKE_QUIET_MS with nothing from its tool. */
  private answer(botId: string, chatId: string, a: BotAsk) {
    const again = Boolean(a.turns?.includes(ASKED_AGAIN));
    return this.runtime.wakeBot(chatId, {
      prompt: messagePrompt(a, { from: this.nameOf(a.from), name: this.bots.namer(chatId), again }),
      from: { kind: "wake", botId, why: "ask", askId: a.id },
      begins: () => {
        this.store.putBotAsk({ ...a, state: "asking", tries: a.tries + 1, turns: turnsWith(a, this.nextTurn(chatId)) });
        this.line(botId, { id: `bl_${a.id}_in`, what: "got", bots: [a.from], text: a.text, askId: a.id });
        this.startMeter(a, chatId);
        this.settling(botId);
        // The message given is one between bots; asked once more, it is the same one.
        if (!again) this.between(a.origin, 1);
        this.edges.get(a.id)?.done();
        // Once the person writes in this turn it is theirs too: its edges stop nothing then.
        const theirs = () => this.runtime.personSpoke(chatId);
        this.edges.set(a.id, watchTurn({ on: (fn) => this.store.on(fn), stop: (id) => void (theirs() || this.runtime.stop(id, "other")), threadId: chatId, maxMs: WAKE_TURN_MS, quietMs: WAKE_QUIET_MS, onCut: (why) => void (theirs() || this.cut(a.id, why)), ...this.edgeTimers }));
      },
      ended: (end) => {
        this.edges.get(a.id)?.done();
        this.edges.delete(a.id);
        this.stopMeter(botId, chatId);
        this.settled(botId, chatId, end, () => this.answered(a.id, chatId, end));
      },
    });
  }

  /** A turn answering a message was cut at its edges: the message is dropped with why, the asker hears so, and the asked bot's chat says it. */
  private cut(askId: string, why: string) {
    const a = this.find(askId);
    if (!a || a.state !== "asking") return;
    const words = `${this.nameOf(a.to)} ${why}`;
    this.line(a.to, { id: uid("it"), what: "note", text: `${words}, so ${this.nameOf(a.from)} got no answer.`, tone: "warn" });
    this.drop(a, words);
  }

  /** The words of a turn of a chat, and what it said or did. */
  private turnOf(chatId: string, end: End) {
    return end && this.store.threads.some((t) => t.id === chatId) ? this.store.timeline(chatId).filter((x) => x.turn === end.turn) : [];
  }

  /**
    The asked bot's turn ended. With words, it is answered. Cut off (a restart, a hold) or out of plan before it came to them, it waits
    to be asked again; stopped by the person, or failed with nothing said, it is dropped. A turn that wrote to other bots first,
    or started work to answer, only said so: the message is relaying, and its answer is the words of the turn that hears theirs.
  */
  private answered(askId: string, chatId: string, end: End) {
    const a = this.find(askId);
    // Dropped meanwhile (a bot of it was deleted, its edges): its end says nothing more.
    if (!a || a.state !== "asking") return;
    const back = () => {
      this.store.putBotAsk({ ...a, state: "waiting", tries: Math.max(0, a.tries - 1) });
      // Out of plan, or with a question open, it answers only later: the asker hears meanwhile what else is back.
      this.late(a.to);
    };
    if (!end) return void back();
    const items = this.turnOf(chatId, end);
    const words = lastWords(items);
    if (end.status === "stopped") {
      if (stuckIn(items, chatId)) return void this.drop(a, `${this.nameOf(a.to)} ${STUCK}`);
      if (stoppedByYou(items)) return void this.drop(a, `the person stopped ${this.nameOf(a.to)}'s turn`);
      return void back();
    }
    if (end.status === "limited" && !wrote(items)) return void back();
    // The person wrote in this turn: its words may be for them, so they go to nobody else, and it is asked again by itself.
    if (theirs(items)) return void back();
    if (this.openFor(a.id)) return void this.store.putBotAsk({ ...a, state: "relaying" });
    // Out of plan after a step but before its answer (bots often look at their status or memory first): nothing it wrote was meant for the asker.
    if (cutMidway(end, items)) return void back();
    if (end.status === "error" && !words) return void this.drop(a, `${this.nameOf(a.to)} couldn't answer: its turn failed`);
    // A turn that ended with no words at all is asked once more (not counted as a cut), and a second one drops it.
    if (!words) {
      if (a.turns?.includes(ASKED_AGAIN)) return void this.drop(a, `${this.nameOf(a.to)} gave no answer`);
      this.store.putBotAsk({ ...a, state: "waiting", tries: Math.max(0, a.tries - 1), turns: [...(a.turns ?? []), ASKED_AGAIN] });
      this.late(a.to);
      return void this.bots.deliver(a.to);
    }
    this.settle(a.id, words);
  }

  /** How much an answer still waits for: messages sent for it not heard yet, and work started for it whose end wasn't heard. */
  private openFor(askId: string) {
    const a = this.find(askId);
    const chat = a && this.chatOf(a.to);
    const heard = new Set(chat ? this.store.timeline(chat.id).flatMap((x) => (x.kind === "result" && x.heard ? [x.taskId] : [])) : []);
    return this.direct().filter((c) => c.parent === askId && !(askOver(c) && c.heard && !c.hearing)).length + this.store.botTasks.filter((t) => t.askId === askId && !heard.has(t.id)).length;
  }

  private settle(askId: string, words: string) {
    const a = this.find(askId);
    if (!a) return;
    if (!words) return void this.drop(a, `${this.nameOf(a.to)} gave no answer`);
    this.store.putBotAsk({ ...a, state: "answered", answer: words, endedAt: Date.now() });
    this.bots.deliver(a.from);
  }

  /** What the asker owes with the turn that hears these: the bot whose own message its answer waits for, and whether more is still out. */
  private owes(parent: string | undefined, now: number) {
    const owed = parent ? this.store.botAsks.find((x) => x.id === parent && x.state === "relaying") : undefined;
    return owed ? { from: this.nameOf(owed.from), text: owed.text, more: this.openFor(owed.id) > now } : undefined;
  }

  /** The asker's turn that hears the answers to its messages of one turn (or that they were dropped), all in one; each marked heard as it begins. */
  private hear(botId: string, chatId: string, list: BotAsk[], later: BotAsk[]) {
    const a = list[0];
    const owes = this.owes(a.parent, list.length);
    const o = { lead: true, ...(owes ? { owes } : {}) };
    return this.runtime.wakeBot(chatId, {
      prompt: list.length === 1 && !later.length ? answerPrompt(a, { ...o, to: this.nameOf(a.to) }) : answersPrompt(list.map((x) => ({ ask: x, to: this.nameOf(x.to) })), { ...o, later: later.map((x) => ({ ask: x, to: this.nameOf(x.to), why: this.lateWhy(x.to) })) }),
      from: { kind: "wake", botId, why: "answer", askId: a.id },
      begins: () => {
        for (const x of list) {
          const now = this.find(x.id)!;
          this.store.putBotAsk({ ...now, heard: true, hearing: true, turns: turnsWith(now, this.nextTurn(chatId)) });
          if (x.state === "answered") this.line(botId, { id: `bl_${x.id}_back`, what: "got", bots: [x.to], text: x.answer ?? "", askId: x.id });
        }
        this.startMeter(a, chatId);
        this.settling(botId);
        // Each answer given back is one message between bots; a drop is Liner Code's word, not a bot's.
        this.between(a.origin, list.filter((x) => x.state === "answered").length);
      },
      ended: (end) => {
        this.stopMeter(botId, chatId);
        this.settled(botId, chatId, end, () => this.heardEnd(list.map((x) => x.id), chatId, end));
      },
    });
  }

  /**
    The asker's turn that heard an answer ended. Cut off, failed or out of plan with nothing said, it heard nothing and is given
    it again; stopped by the person or as stuck, it isn't (stopHeard). When it was asked for another bot's message whose answer waits,
    these words are that answer once nothing else for it is out.
  */
  private heardEnd(askIds: string[], chatId: string, end: End) {
    const list = askIds.flatMap((id) => this.store.botAsks.filter((x) => x.id === id)).map(({ hearing: _w, ...rest }) => rest);
    if (!list.length) return;
    const a = list[0];
    const items = this.turnOf(chatId, end);
    const stopped = end?.status === "stopped" && this.stopHeard(chatId, end.turn);
    if (!stopped && this.nothingOf(end, items, a.parent)) {
      const fails = (a.fails ?? 0) + (end?.status === "error" ? 1 : 0);
      if (fails >= 2 && a.parent) {
        for (const x of list) this.store.putBotAsk({ ...x, heard: true, fails });
        return this.passOn(a.parent, undefined, "couldn't answer: its turns failed");
      }
      for (const x of list) {
        const { heard: _h, ...back } = x;
        this.store.putBotAsk({ ...back, ...(fails ? { fails } : {}) });
      }
      return;
    }
    for (const x of list) this.store.putBotAsk({ ...x, heard: true });
    this.passOn(a.parent, stopped ? undefined : lastWords(items), stopped && stuckIn(items, chatId) ? STUCK : undefined);
  }

  /** Whether nothing came of a turn that heard something: cut, failed or out of plan with nothing said; or, while its words were owed to another bot, out of plan before it came to them, or with the person's own in it. */
  private nothingOf(end: End, items: Item[], parent: string | undefined) {
    if (!end || end.status === "stopped" || ((end.status === "error" || end.status === "limited") && !wrote(items))) return true;
    return (theirs(items) || cutMidway(end, items)) && this.store.botAsks.some((x) => x.id === parent && x.state === "relaying");
  }

  /** A turn that heard what an answer waited for ended with `words` (none: the person stopped it): they are the answer once nothing else for it is out. */
  private passOn(parent: string | undefined, words: string | undefined, why?: string) {
    const owed = parent ? this.store.botAsks.find((x) => x.id === parent && x.state === "relaying") : undefined;
    if (!owed) return;
    if (words === undefined) this.drop(owed, why ? `${this.nameOf(owed.to)} ${why}` : `the person stopped ${this.nameOf(owed.to)}'s turn`);
    else if (!this.openFor(owed.id)) this.settle(owed.id, words);
  }

  /* Work an asked bot started to answer. */

  /** The message a piece of work was started for, while its answer still waits on it. */
  waitsOn(task: Pick<BotTask, "askId"> | undefined): BotAsk | undefined {
    const a = task?.askId ? this.find(task.askId) : undefined;
    return a?.state === "relaying" ? a : undefined;
  }
  /** What the turn that hears the end of such work is told it owes (`now`: how many pieces it hears). */
  owesFor(a: BotAsk, now: number) {
    return this.owes(a.id, now);
  }
  workHeard(askId: string, chatId: string) {
    const a = this.find(askId);
    if (!a) return;
    this.store.putBotAsk({ ...a, working: true, turns: turnsWith(a, this.nextTurn(chatId)) });
    this.startMeter(a, chatId);
  }
  /** That turn ended: true when what it heard must be given again (cut off, or nothing came of it). */
  workHeardEnd(askId: string, chatId: string, end: End): boolean {
    const a = this.find(askId);
    if (!a) return false;
    this.stopMeter(a.to, chatId);
    const { working: _w, ...rest } = a;
    this.store.putBotAsk(rest);
    const items = this.turnOf(chatId, end);
    const stopped = end?.status === "stopped" && this.stopHeard(chatId, end.turn);
    if (!stopped && this.nothingOf(end, items, askId)) {
      const fails = (a.fails ?? 0) + (end?.status === "error" ? 1 : 0);
      if (fails < 2) {
        if (fails) this.store.putBotAsk({ ...this.find(askId)!, fails });
        return true;
      }
      this.passOn(askId, undefined, "couldn't answer: its turns failed");
      return false;
    }
    this.passOn(askId, stopped ? undefined : lastWords(items), stopped && stuckIn(items, chatId) ? STUCK : undefined);
    return false;
  }

  /* The tools. */

  /**
    What the turn running now in a bot's own chat is part of, read from the asks kept in the store, so a restart keeps it: a turn
    answering a message (or hearing the work started for it) is that message's, one hearing an answer is that answer's, and its
    chain's. The person's own words in it make it the person's.
  */
  chainIn(chat: Thread): Chain {
    const me = chat.bot!;
    if (this.runtime.personSpoke(chat.id)) return { hop: 0, origin: me };
    const asks = this.direct();
    const of = (a: BotAsk): Chain => ({ hop: a.hop, origin: a.origin ?? me, ...(a.woke ? { woke: true as const } : {}) });
    const answering = asks.find((a) => a.to === me && (a.state === "asking" || a.working));
    if (answering) return { ...of(answering), parent: answering.id };
    const hearing = asks.find((a) => a.from === me && a.hearing);
    if (hearing) {
      const owed = hearing.parent ? asks.find((a) => a.id === hearing.parent && a.state === "relaying") : undefined;
      return { ...of(hearing), ...(owed ? { parent: owed.id } : {}) };
    }
    // A turn that hears how work of a chain ended goes on with that chain, as far as it had gone.
    const work = this.store.botTasks.filter((t) => t.botId === me && t.hearing && t.chain);
    if (work.length) return { hop: Math.max(...work.map((t) => t.chain!.hop)), origin: work[0].chain!.origin, ...(work[0].chain!.woke ? { woke: true as const } : {}) };
    return { hop: 0, origin: me, ...(this.bots.wakes.wokeNow(chat.id) ? { woke: true as const } : {}) };
  }
  /** The message the turn running now in a chat goes towards answering, if it does: its reader is that bot, not the person. */
  answeringIn(chat: Thread): BotAsk | undefined {
    const parent = this.chainIn(chat).parent;
    return parent ? this.find(parent) : undefined;
  }

  /** The turn of each chat that looked the person's older words up last (found). In memory only: a restart cuts the turn. */
  private looked = new Map<string, number>();
  /**
    bot_recall is asked for: why it may not be used in the turn running now, or nothing. It is for the person's own message, or a routine of the bot's, whose words stay in its chat. A
    turn between bots is none of these however the person steered it: its message is asked again, with what was found still in mind.
  */
  looksUp(chat: Thread): string | undefined {
    const me = chat.bot!;
    const turn = this.store.thread(chat.id).turns;
    const between = this.direct().some((a) => (a.to === me && (a.state === "asking" || a.working)) || (a.from === me && a.hearing)) || this.store.botTasks.some((t) => t.botId === me && t.hearing && t.chain?.hop);
    if (between || !(this.runtime.personSpoke(chat.id) || this.bots.wakes.routineNow(chat.id))) return "bot_recall is only for a turn the person's own message began, or a routine of yours. Go on with what you see here, or ask the person.";
    if (this.direct().some((a) => a.from === me && a.turns?.includes(`${ASKED_IN}${chat.id}:${turn}`))) return "You wrote to another bot in this turn, so the person's older words aren't looked up in it. Do that when the person writes next.";
    return undefined;
  }
  /** It found some, in the turn running now: from here on nothing of that turn is sent to another bot. */
  found(chat: Thread) {
    this.looked.set(chat.id, this.store.thread(chat.id).turns);
  }

  /** Whose answer the turn running now in a chat hears, by name; none for any other turn. */
  toldBy(chat: Thread): string | undefined {
    if (this.runtime.personSpoke(chat.id)) return undefined;
    const names = this.direct().filter((a) => a.from === chat.bot && a.hearing).map((a) => this.nameOf(a.to));
    return names.length ? names.join(" and ") : undefined;
  }

  /** bot_message: one bot writes to another, in words. Never the helper, never itself, and never past GROUP_HOPS_MAX hand-ons. */
  message(chat: Thread, args: Record<string, unknown>): McpResult {
    const from = chat.bot!;
    const to = String(args.to ?? "").trim();
    const words = String(args.message ?? "").trim();
    if (isHelper(to)) return fail("The helper can't be written to: it is a plain session with no name or memory. Write to a bot, or give the helper a row of a plan (bot_plan).");
    const b = this.botNamed(to);
    const others = this.store.bots.filter((x) => !x.retired && x.id !== from).map((x) => x.name);
    if (!b) return fail(others.length ? `There's no bot called “${clip(to, 40)}”. The person's other bots: ${others.join(", ")}.` : "The person has no other bot, so there is nobody to write to.");
    if (b.id === from) return fail("That is you: write to another bot.");
    if (b.lives) return fail(`${livesWords(b)} A message can't reach it from here.`);
    if (!this.may(from, b.id)) return fail(this.store.settings.botDefaults?.message === "main" ? `The person lets you write only to their main bot, so nothing was sent to ${b.name}. Say in your answer what you need from it.` : "The person doesn't let bots write to each other, so nothing was sent. Say in your answer what you need, and from which bot.");
    if (!words || words.length > MESSAGE_MAX) return fail(`Write one message, in up to ${MESSAGE_MAX.toLocaleString("en")} characters.`);
    // What bot_recall found is the person's, said to this bot: nothing of a turn that has it goes to another by itself.
    if (this.looked.get(chat.id) === this.store.thread(chat.id).turns) return fail(`You looked older words up in this turn, so nothing of it goes to another bot, and this wasn't sent. Tell the person what you found: if ${b.name} should know it, they can say so.`);
    const chain = this.chainIn(chat);
    const answering = chain.parent ? this.find(chain.parent) : undefined;
    if (answering?.from === b.id) return fail(`${b.name} is the one waiting for your answer: say it in your last words of this turn, and they go back to it. If you need something from it, ask for it there.`);
    // The same words to the same bot while the first still waits get that one: no second message, however often the model sends it.
    // In another chain the same words are another message: that one's answer goes elsewhere.
    const had = this.direct().find((x) => x.from === from && x.to === b.id && askOpen(x) && x.origin === chain.origin && x.parent === chain.parent && sameWords(x.text, words));
    if (had) return text(`You wrote this to ${b.name} already, and its answer hasn't come back yet: it was not sent again. End your turn now; don't wait for it.`);
    const hop = chain.hop + 1;
    if (hop > GROUP_HOPS_MAX) return fail(`That would be hand-on ${hop} in one chain, past the ${GROUP_HOPS_MAX} a chain may have, so it wasn't sent. Answer with what you know, or ask the person.`);
    if (!this.store.bots.some((x) => x.id === chain.origin && !x.retired)) return fail("The chat this began in was deleted, so nothing more goes between bots for it. Answer with what you know.");
    // Never more than may go before the person goes on: what waits to be given counts too. Stopped by the count, it starts from none.
    const talk = this.talkOf(chain.origin);
    const out = this.direct().filter((x) => x.origin === chain.origin && x.state === "waiting").length;
    // Past the most with nothing on its way, as when the person set it lower meanwhile: it holds now, so Go on is there to press.
    if (!out && talk.heldBy === undefined && talk.between >= this.most) {
      this.store.putTalk({ ...talk, heldBy: "count", most: this.most });
      this.saysHeld(chain.origin);
    }
    if ((talk.heldBy === "count" ? 0 : talk.between) + out >= this.most) return fail(`${this.most} messages at most go between bots before the person says go on, and that many are sent or waiting, so this wasn't sent. End your turn.`);
    const a: BotAsk = { id: uid("ask"), origin: chain.origin, ...(chain.woke ? { woke: true as const } : {}), from, to: b.id, text: words, hop, state: "waiting", tries: 0, ...(chain.parent ? { parent: chain.parent } : {}), turns: [`${ASKED_IN}${chat.id}:${this.store.thread(chat.id).turns}`], createdAt: Date.now() };
    this.store.putBotAsk(a);
    this.store.putItem(chat.id, { kind: "botline", id: `bl_${a.id}`, turn: this.store.thread(chat.id).turns, at: Date.now(), what: "sent", bots: [b.id], text: words, askId: a.id });
    // Given once this call is answered: the asked bot's line is its own.
    queueMicrotask(() => this.bots.deliver(b.id));
    const its = this.chatOf(b.id);
    const why = this.held(chain.origin)
      ? " Messages between bots are stopped, so it waits until the person goes on."
      : b.paused
        ? ` ${b.name} is paused, so it waits until the person turns it on.`
        : its?.status === "waiting"
          ? ` ${b.name} waits for the person's answer to a question of its own, so this waits too.`
          : its?.status === "limited"
            ? ` ${b.name} is ${outWords(its.agent)}, so it waits until that opens again.`
            : "";
    return text(`Sent to ${b.name}.${why} Its answer comes back to you here as a message from Liner Code, with those of any other bot you write to in this turn. End your turn now; don't wait for it.${answering ? ` You answer ${this.nameOf(answering.from)} once it is back.` : ""}`);
  }

  /** What a bot's status says of its messages: those still out, and the count. "" with none. */
  status(botId: string) {
    const lines = this.direct().flatMap((a) => {
      if (!askOpen(a) || (a.from !== botId && a.to !== botId)) return [];
      const who = a.from === botId ? `You wrote to ${this.nameOf(a.to)}` : `${this.nameOf(a.from)} wrote to you`;
      return [`- ${who}: “${clip(a.text.replace(/\s+/g, " "), 200)}” (${a.state === "waiting" ? "not given yet" : "no answer yet"})`];
    });
    const talk = this.talkOf(botId);
    const stop = talk.heldBy ? "Everything between bots that began in this chat is stopped until the person goes on." : "";
    return [lines.length ? `Messages between bots still out:\n${lines.join("\n")}` : "", stop].filter(Boolean).join("\n");
  }

  /* Bots that go, and the engine's start. */

  /**
    A bot is being deleted: messages to it drop and their senders hear so, its own have nobody to hear them, and so do those of
    other bots in a chain that began in its chat, whose count goes with it.
  */
  botGone(botId: string) {
    const why = `${this.nameOf(botId)} was deleted`;
    for (const a of this.direct().filter((x) => [x.from, x.to, x.origin].includes(botId))) {
      const now = this.find(a.id);
      if (!now) continue;
      if (askOpen(now)) this.drop(now, why, now.from === botId);
      else if (now.from === botId && !now.heard) this.store.putBotAsk({ ...now, heard: true });
    }
  }

  /** As the engine starts: how work of a chain ended, whose hearing the stop cut, is heard again. */
  private hearAgain() {
    for (const task of this.store.botTasks.filter((t) => t.hearing)) {
      const at = task.hearing!.slice(0, task.hearing!.lastIndexOf(":"));
      if (this.runtime.isRunning(at)) continue;
      const { hearing: _h, ...rest } = task;
      this.store.putTask(rest);
      // Stopped as stuck (or by the person) just before the engine went: heard, as it would have been.
      if (this.stopHeard(at, Number(task.hearing!.slice(at.length + 1)))) continue;
      // Nor again where the engine went each time it was: that would go on without end.
      if (this.store.threads.some((t) => t.id === at) && this.bots.diesIn(at)) continue;
      const r = this.store.threads.some((t) => t.id === at) ? this.store.timeline(at).find((x) => x.kind === "result" && x.taskId === task.id) : undefined;
      if (r?.kind !== "result" || !r.heard) continue;
      const { heard: _r, heardIn: _i, ...back } = r;
      this.store.putItem(at, back);
    }
  }

  /** As the engine starts, before what waits is given: a message whose turn the stop cut is asked once more, or dropped at its second cut, and what was being heard is given again. */
  engineStarted() {
    // Nothing is given before every mark is read (bots.ts start gives it all after): a turn begun meanwhile would count as the one
    // that was cut in that chat, and what that one was for would wait for good.
    this.starting = true;
    const going = (a: BotAsk) => {
      const key = a.turns?.at(-1);
      return key !== undefined && this.runtime.isRunning(key.slice(0, key.lastIndexOf(":")));
    };
    // A bot that lives on another computer is that computer's to carry on.
    const away = (a: BotAsk) => this.store.bots.some((b) => b.lives && (b.id === a.from || b.id === a.to));
    // The chats whose cut turn is given again here, read before its marks go.
    const cut = new Set(this.store.botTasks.flatMap((t) => (t.hearing ? [t.hearing.slice(0, t.hearing.lastIndexOf(":"))] : [])));
    this.hearAgain();
    for (const a of this.direct()) {
      if (away(a) || going(a)) continue;
      if (a.state === "asking" || a.hearing || a.working) {
        const key = a.turns?.at(-1) ?? "";
        const chatId = key.slice(0, key.lastIndexOf(":"));
        const turn = Number(key.slice(chatId.length + 1));
        cut.add(chatId);
        // Stopped in a way that counts as heard, and the engine went before that turn's end was seen: it ends as it would have.
        if (this.stopHeard(chatId, turn)) {
          const end = { turn, status: "stopped" };
          if (a.state === "asking") this.answered(a.id, chatId, end);
          else if (a.hearing) this.heardEnd([a.id], chatId, end);
          else this.workHeardEnd(a.id, chatId, end);
          continue;
        }
      }
      // Heard again and again, each time as the engine went: it counts as heard now, and a bot that waits for these words hears why they don't come.
      const heardIn = a.turns?.at(-1)?.replace(/:\d+$/, "");
      if ((a.hearing || a.working) && this.store.threads.some((t) => t.id === heardIn) && this.bots.diesIn(heardIn!)) {
        const { hearing: _w, working: _k, ...rest } = a;
        this.store.putBotAsk(a.hearing ? { ...rest, heard: true } : rest);
        const owed = a.working ? this.find(a.id) : a.parent ? this.find(a.parent) : undefined;
        if (owed?.state === "relaying") this.drop(owed, CUT_TWICE);
        continue;
      }
      if (a.state === "asking") {
        if (a.tries >= 2) this.drop(a, CUT_TWICE);
        else this.store.putBotAsk({ ...a, state: "waiting" });
      } else if (a.hearing) {
        const { hearing: _w, heard: _h, ...rest } = a;
        this.store.putBotAsk(rest);
      } else if (a.working) {
        const { working: _w, ...rest } = a;
        this.store.putBotAsk(rest);
        const chat = this.chatOf(a.to);
        // How the work ended is heard again, by the results its cut turn was given.
        for (const task of this.store.botTasks.filter((t) => t.askId === a.id && ended(t.state))) {
          const r = chat && this.store.timeline(chat.id).find((x) => x.kind === "result" && x.taskId === task.id);
          if (r?.kind === "result" && r.heard) {
            const { heard: _h, heardIn: _i, ...back } = r;
            this.store.putItem(chat!.id, back);
          }
        }
      } else if (a.state === "relaying" && !this.openFor(a.id)) this.store.putBotAsk({ ...a, state: "waiting" });
    }
    this.starting = false;
    // Last, as a chat at work counts as going on above.
    for (const id of cut) this.freesQueue(id);
  }
  /** While engineStarted reads what the stop cut (bots.ts deliver). */
  starting = false;
  /**
    What the person wrote in a bot's chat while a turn there went, which the restart cut and which is given again, goes first: that
    turn doesn't carry on, so nothing else would let the message go, and nothing reaches a chat with one waiting. Not where cut work
    stays where it stopped (Settings), nor for a bot that is paused or lives elsewhere.
  */
  freesQueue(chatId: string) {
    const b = this.store.bots.find((x) => x.threadId === chatId);
    if (this.store.settings.continueAfterRestart === false || !b || b.retired || b.paused || b.lives || this.bots.holdsBot(b.id)) return;
    this.runtime.releaseQueue?.(chatId);
  }
}
