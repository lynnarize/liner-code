/*
  What a phone may do (contracts/src/phone.ts PhoneDo), and nothing else: write to a bot, stop it, mark its chat as read, and answer what
  it asks. Each one is made out of fields that are looked at one by one, for a bot that lives here, and is asked again in the moment before
  it goes whether it still waits: the first answer wins, whichever screen it came from.

  A press can be hours on its way: a phone keeps what was written with no internet and sends it when there is some. So each says what stood
  on its screen, and is held to that and never to what stands there now. Words answer a card only where they name it, a stop ends the turn it
  was pressed for, and what came after the newest thing on the screen stays unread.

  The engine has several hundred calls and all of them are the person's own at their Mac. The six named in MAY are the ones a phone reaches,
  each with the few parameters made here. A yes from here is a yes to the one thing that was read: never "always", never a rule.
*/
import type { Bot, Item, Language, PhoneDone } from "../../../contracts/src/index.ts";
import { SKIPPED, TELEGRAM_TEXT_MAX } from "../../../contracts/src/index.ts";
import { say, sayIn } from "../say.ts";
import { maskText } from "../security-checks.ts";
import type { Store } from "../store.ts";
import { plainError } from "../telegram/private-file.ts";
import { livesHere } from "./feed.ts";
import { goesTo, labelsOf, lookAt, pathless, phoneItem, type About } from "./items.ts";
import type { SentByPhones } from "./sent.ts";

/** The engine's calls a phone's press can come to. */
const MAY = ["thread.send", "thread.stop", "thread.update", "question.answer", "telegram.answer", "apps.answer"] as const;
type May = (typeof MAY)[number];

export const SEND_MAX = 20_000;
const ANSWER_MAX = 2000;

export type DeedsOptions = {
  store: Store;
  call: (method: string, params: unknown) => Promise<unknown>;
  about: (b: Bot) => About;
  sent: SentByPhones;
  language: () => Language | undefined;
  /** Why nothing new starts here now (a restart), or undefined. */
  draining: () => string | undefined;
  /** Bots of the person's that live elsewhere. */
  others: () => { id: string; name: string }[];
};
/** `status` 200 for every PhoneDone, 400 for what is no request of ours, 503 where it wasn't looked at and may come again. */
export type Came = { status: 200 | 400 | 503; done: PhoneDone };

const text = (x: unknown, max: number): x is string => typeof x === "string" && x.length <= max;
const id = (x: unknown): x is string => typeof x === "string" && /^[\w.:-]{1,200}$/.test(x);

export class Deeds {
  private o: DeedsOptions;
  /** Messages on their way into a chat, by the phone's id: the same one asked twice at once is one, with one answer. */
  private going = new Map<string, Promise<Came>>();
  constructor(o: DeedsOptions) {
    this.o = o;
  }

  private get language(): Language | undefined {
    return this.o.language();
  }
  private get t() {
    return sayIn(this.language, "engine/src/phone/deeds.ts");
  }
  private no(why: "over" | "away" | "paused" | "other", message: string): Came {
    return { status: 200, done: { ok: false, why, message } };
  }
  private bad(): Came {
    return { status: 400, done: { ok: false, why: "other", message: this.t`That isn’t something a phone can do.` } };
  }
  private over(message?: string): Came {
    return this.no("over", message ?? this.t`That was answered already.`);
  }
  private readonly yes: Came = { status: 200, done: { ok: true } };

  /** The one way to the engine. */
  private async call(method: May, params: Record<string, unknown>) {
    if (!MAY.includes(method)) throw new Error("No.");
    return this.o.call(method, params);
  }
  /** What went wrong, in words a phone may show. */
  private words(e: unknown, b: Bot): string {
    const { home, hide } = this.o.about(b);
    const said = say(plainError(e, "").split("\n")[0].slice(0, 400), this.language);
    const clean = maskText(hide ? hide(said) : said);
    return pathless(home ? clean.split(home).join("~") : clean) || this.t`That didn’t work. Try again.`;
  }

  async do(raw: unknown): Promise<Came> {
    const p = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : undefined;
    if (!p || !id(p.bot)) return this.bad();
    const b = this.o.store.bots.find((x) => x.id === p.bot);
    if (!b || !livesHere(b)) return this.elsewhere(p.bot, b);
    try {
      switch (p.do) {
        case "send":
          return await this.send(b, p);
        case "stop":
          return await this.stop(b, p);
        case "seen":
          return await this.seen(b, p);
        case "answer":
          return await this.answer(b, p);
        case "customer":
          return await this.customer(b, p);
        case "app":
          return await this.app(b, p);
        default:
          return this.bad();
      }
    } catch (e) {
      return this.no(this.o.draining() ? "away" : "other", this.words(e, b));
    }
  }

  /** Not here, or not now: on the Mac, on its way, or nobody's. */
  private elsewhere(botId: string, b: Bot | undefined): Came {
    const { t } = this;
    if (b?.lives && b.lives.state !== "gone") return this.no("away", t`${b.name} is on its way to another computer. Try again in a moment.`);
    const other = this.o.others().find((x) => x.id === botId);
    if (other) return this.no("away", t`${other.name} is on your Mac. Turn on Always on for it there, and you can write to it from here.`);
    return this.no("over", t`That bot isn’t here any more.`);
  }

  private async stop(b: Bot, p: Record<string, unknown>): Promise<Came> {
    if (p.turn !== undefined && !Number.isSafeInteger(p.turn)) return this.bad();
    const chat = this.o.store.threads.find((t) => t.id === b.threadId);
    // The turn it was pressed for is over: one that began since is none of its business.
    if (chat?.status === "running" && (p.turn === undefined || p.turn === chat.turns)) await this.call("thread.stop", { id: b.threadId });
    return this.yes;
  }
  private async seen(b: Bot, p: Record<string, unknown>): Promise<Came> {
    if (p.last !== undefined && !id(p.last)) return this.bad();
    if (!this.o.store.threads.find((t) => t.id === b.threadId)?.unread) return this.yes;
    const items = this.o.store.timeline(b.threadId);
    const at = p.last === undefined ? -1 : items.findIndex((x) => x.id === p.last);
    const about = this.o.about(b);
    const look = lookAt(items);
    // Something of the bot's came after what was on the screen, which the person hasn't seen.
    if (at >= 0 && items.slice(at + 1).some((x) => ((i) => i !== undefined && i.kind !== "me" && i.kind !== "line")(phoneItem(x, about, look)))) return this.yes;
    await this.call("thread.update", { id: b.threadId, unread: false });
    return this.yes;
  }

  /* ---------------------------------------------------------------- a message */

  private async send(b: Bot, p: Record<string, unknown>): Promise<Came> {
    if (typeof p.id !== "string" || !/^[\w-]{8,64}$/.test(p.id) || !text(p.text, SEND_MAX) || !p.text.trim() || (p.card !== undefined && !id(p.card))) return this.bad();
    const key = p.id;
    // One of a run before this one is known by the chat.
    this.o.sent.find(b.id, this.o.store.timeline(b.threadId), this.o.store.threads.find((t) => t.id === b.threadId)?.queue);
    if (this.o.sent.went(key)) return this.yes;
    const going = this.going.get(key);
    if (going) return going;
    if (this.o.draining()) return { status: 503, done: { ok: false, why: "away", message: this.t`That computer is starting again. It goes in a minute.` } };
    if (b.paused) return this.paused(b);
    const work = this.sends(b, key, p.text.trim(), p.card).finally(() => this.going.delete(key));
    this.going.set(key, work);
    return work;
  }
  private async sends(b: Bot, key: string, words: string, named: string | undefined): Promise<Came> {
    // As in the app: while a card asks one thing, what is written is its answer, which is said by naming the card. Only the one that stood on
    // the phone as it was written, whole: with none named, or that one over, it is a message, which the engine takes as no answer to
    // whatever may be open by now (runtime.ts settleAsks closes such a card as it does for a message from the Mac).
    const card = named === undefined ? undefined : this.item(b, named);
    const reply = card?.kind === "question" && card.state === "asking" && card.questions.length === 1 && phoneItem(card, this.o.about(b), lookAt([]))?.kind === "ask" ? card.id : undefined;
    this.o.sent.begin(key, b.id, words);
    try {
      await this.call("thread.send", { id: b.threadId, text: words, ...(reply ? { reply } : {}) });
    } catch (e) {
      this.o.sent.refused(key);
      throw e;
    }
    const now = reply ? this.o.store.timeline(b.threadId).find((x) => x.id === reply) : undefined;
    this.o.sent.took(key, now?.kind === "question" && now.state === "answered" ? reply : undefined);
    return this.yes;
  }
  private paused(b: Bot): Came {
    return this.no("paused", this.t`${b.name} is paused. Turn it on on your Mac to write to it.`);
  }

  /* ---------------------------------------------------------------- answers */

  /** The item a phone answers, where it is in this bot's own chat. */
  private item(b: Bot, x: unknown) {
    return id(x) ? this.o.store.timeline(b.threadId).find((it) => it.id === x) : undefined;
  }

  private async answer(b: Bot, p: Record<string, unknown>): Promise<Came> {
    const it = this.item(b, p.item);
    if (it?.kind !== "question") return this.over(this.t`That question isn’t there any more.`);
    if (it.state !== "asking") return this.over(it.state === "answered" ? undefined : this.t`It isn’t waiting for that any more.`);
    if (b.paused) return this.paused(b);
    // One that a phone can't show whole is no question it can answer.
    const about = this.o.about(b);
    if (phoneItem(it, about, lookAt([]))?.kind !== "ask") return this.no("other", this.t`Answer this one on your Mac.`);
    const lists = p.answers;
    if (!Array.isArray(lists) || lists.length !== it.questions.length || !lists.every((l) => Array.isArray(l) && l.length <= 50 && l.every((a) => text(a, ANSWER_MAX)))) return this.bad();
    const answers: Record<string, string> = {};
    let any = false;
    for (const [i, q] of it.questions.entries()) {
      const shown = labelsOf(q);
      const picks = (lists[i] as string[]).map((a) => ((n) => (n >= 0 ? q.options[n].label : a.trim()))(shown.indexOf(a))).filter(Boolean);
      if (picks.length > 1 && !q.multiSelect) return this.bad();
      if (picks.length) any = true;
      answers[q.question] = picks.length ? [...new Set(picks)].join(", ") : SKIPPED;
    }
    if (!any) return this.no("other", this.t`Pick an answer first.`);
    await this.call("question.answer", { threadId: b.threadId, itemId: it.id, answers });
    return this.yes;
  }

  private async customer(b: Bot, p: Record<string, unknown>): Promise<Came> {
    if (!id(p.key) || !Number.isSafeInteger(p.v) || (p.what !== "send" && p.what !== "mine") || (p.text !== undefined && !text(p.text, SEND_MAX))) return this.bad();
    const it = this.o.store.timeline(b.threadId).findLast((x): x is Extract<Item, { kind: "customerask" }> => x.kind === "customerask" && x.ask === p.key);
    if (!it) return this.over(this.t`That one is over.`);
    if (it.state !== "waiting" || it.tookBack) return this.over(it.state === "sending" ? this.t`It’s on its way already.` : it.state === "replaced" ? this.t`They wrote again. Look at the new reply.` : undefined);
    if (it.v !== p.v) return this.over(this.t`They wrote again. Look at the new reply.`);
    if (phoneItem(it, this.o.about(b), lookAt([]))?.kind !== "customer") return this.no("other", this.t`Answer this one on your Mac.`);
    const words = p.text === undefined ? it.draft : (p.text as string).trim();
    if (p.what === "send" && !words) return this.no("other", this.t`Write a reply first.`);
    if (p.what === "send" && words!.length > TELEGRAM_TEXT_MAX) return this.no("other", this.t`That is too long for one message in Telegram.`);
    await this.call("telegram.answer", { botId: b.id, ask: it.ask, v: it.v, do: p.what, ...(p.what === "send" ? { text: words } : {}) });
    return this.yes;
  }

  private async app(b: Bot, p: Record<string, unknown>): Promise<Came> {
    if (typeof p.yes !== "boolean") return this.bad();
    const it = this.item(b, p.item);
    if (it?.kind !== "appask") return this.over(this.t`That one is over.`);
    if (it.state !== "asking") return this.over(it.state === "running" ? this.t`It’s on its way already.` : undefined);
    if (phoneItem(it, this.o.about(b), lookAt([]))?.kind !== "app") return this.no("other", this.t`Answer this one on your Mac.`);
    // The page has no yes for it then, and neither does the door for one that comes all the same.
    if (p.yes && it.level === "sends" && !goesTo(it)) return this.no("other", this.t`Answer this one on your Mac.`);
    await this.call("apps.answer", { threadId: b.threadId, itemId: it.id, yes: p.yes });
    // Asked again as it was pressed, the gate may have said no: the card is over then, and says why.
    const now = this.item(b, it.id);
    return p.yes && now?.kind === "appask" && now.state === "closed" ? this.over(now.note ? say(now.note, this.language) : undefined) : this.yes;
  }
}
