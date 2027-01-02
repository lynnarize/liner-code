/*
  What a phone is given of a bot's own chat (contracts/src/phone.ts PhoneItem), from the chat as it is kept. Only what is named here goes
  out: the words said, what waits for an answer, and one quiet line about the rest. A thought, a call of a tool and what came of it, a
  path, a session and a diff are no line at all, and neither is a kind of item that is new: it has to be let through here first.

  A phone is somewhere else and can be lost, so what looks like a key is masked, as Liner Security masks what it shows. What the person
  says yes to has to stand there whole, though: an ask with something masked in it, or too long to be read on a phone, is one for the Mac.

  No clock, no disk and no store here: the same items give the same lines, so what the phone holds can be compared with them (feed.ts).
*/
import type { Bot, BotPlan, BotTask, BotWait, Item, Language, PhoneItem, QueuedMessage, Thread } from "../../../contracts/src/index.ts";
import { PHONE_PAGE, SKIPPED } from "../../../contracts/src/index.ts";
import { plainWords, tidyWords } from "../plain-words.ts";
import { attachedName } from "../providers/attachments.ts";
import { say, sayIn } from "../say.ts";
import { maskText } from "../security-checks.ts";
import { outcome, THINGS } from "../telegram/phone.ts";

const wordsFor = (language: Language | undefined) => sayIn(language, "engine/src/phone/items.ts");
type Words = ReturnType<typeof wordsFor>;

/** What stands beside the chat: whose it is, and what its rows are of. */
export type About = {
  bot: Pick<Bot, "id" | "name">;
  language?: Language;
  /** The person's home on this computer, which is said as ~. */
  home?: string;
  /** Known keys out of a text, as the engine takes them out of all it shows (vault.ts). */
  hide?: (s: string) => string;
  task?: (id: string) => BotTask | undefined;
  plan?: (id: string) => BotPlan | undefined;
  wait?: (id: string) => BotWait | undefined;
  nameOf?: (botId: string) => string | undefined;
  /** The ids the phone gave to what one of the person's messages is made of, and to the words that answered a question. */
  sent?: (itemId: string) => readonly string[];
};

/** The most of one message, and of one line. */
const TEXT_MAX = 40_000;
const LINE_MAX = 400;
/** The most an ask may hold to be read, and answered, on a phone. */
const ASK_MAX = 20_000;
/** The most a pick may be, and what stands under it. */
const ASK_LINE_MAX = 1000;
/** How far back the first page goes for something that still asks. */
const FAR = 300;

type Of<K extends Item["kind"]> = Extract<Item, { kind: K }>;

/* ---------- Words ---------- */

const homeless = (s: string, home: string | undefined) => (home && home.length > 1 ? s.split(home).join("~") : s);
/** What went wrong comes in a tool's own words, which name files by where they are: only their names go out. */
export const pathless = (s: string) => s.replace(/(?<=^|[\s'"`(=:])(?:~|[A-Za-z]:)?[\\/](?:[^\s'"`()\\/]+[\\/])+([^\s'"`()\\/]*)/g, "…/$1");
const mask = (s: string, about: About) => maskText(about.hide ? about.hide(s) : s);
/** Somebody's words, of several lines. */
const words = (s: string, about: About) => {
  const t = tidyWords(homeless(mask(s, about), about.home));
  return t.length > TEXT_MAX ? `${t.slice(0, TEXT_MAX).replace(/[\ud800-\udbff]$/, "")}…\n\n${wordsFor(about.language)`The rest is in Liner Code on your Mac.`}` : t;
};
/** The same on one line. */
const row = (s: string, about: About, most = LINE_MAX) => {
  const t = plainWords(homeless(mask(s, about), about.home)).replace(/\s+/g, " ").trim();
  return t.length > most ? `${t.slice(0, most - 1).replace(/[\ud800-\udbff]$/, "").trimEnd()}…` : t;
};
/**
  Whether a phone can't show somebody's words as they are, all of them and in sight: something in them is masked or hidden, a gap in them
  pushes the rest off the screen, or they are longer than `most`. Then nobody could say yes to them from what they read there.
*/
const altered = (s: string, about: About, most = ASK_MAX) => s.length > most || mask(s, about) !== s || plainWords(s) !== s || /\n(?:[^\S\n]*\n){4}|[^\S\n]{40}/.test(s.replace(/\r\n?/g, "\n"));
/** Such words, for where they stand on the phone in an ask that waits: as they are, but for the space round them and, on one line, the kind of space in them. */
const asIs = (s: string, line = false) => (line ? s.replace(/\s+/g, " ") : s.replace(/\r\n?/g, "\n")).trim();

/** A message's first words on one line, without the marks its Markdown is written in: for the list. */
export function firstWords(text: string, most = 140): string {
  const plain = text
    .slice(0, 4000)
    .replace(/^\s*(?:```|~~~).*$/gm, "")
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,3}[.)]\s+)/gm, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|~~|`)(?=\S)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])([*_])(?=\S)([^*_\n]+?)\2(?=[\s).,:;!?]|$)/g, "$1$3")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > most ? `${plain.slice(0, most - 1).replace(/[\ud800-\udbff]$/, "").trimEnd()}…` : plain;
}

function names(list: readonly string[], t: Words): string {
  if (list.length < 2) return list[0] ?? t`a bot you deleted`;
  return t`${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
}

/* ---------- What of the whole chat an item is read by ---------- */

/** One pass over a chat: turns that told nothing, messages that only carry a card's answers, and looks in one app that stand together. */
export type Look = { quiet: Set<number>; echoes: Set<string>; reads: Map<string, number>; /** Looks that stand with the one before them. */ read: Set<string> };
const UNSEEN = new Set<Item["kind"]>(["turn", "reasoning", "tool"]);
export function lookAt(items: readonly Item[]): Look {
  const look: Look = { quiet: new Set(), echoes: new Set(), reads: new Map(), read: new Set() };
  /** Answers that may come back as a message of the person's, by their words. */
  const answers = new Map<string, number>();
  let first: Of<"appuse"> | undefined;
  for (const it of items) {
    if (it.kind === "turn" && it.wake?.quiet) look.quiet.add(it.turn);
    if (it.kind === "question" && it.state === "answered" && it.answers) answers.set(Object.entries(it.answers).map(([q, a]) => `${q}\n${a}`).join("\n\n"), it.at);
    if (it.kind === "user" && !it.from && answers.has(it.text)) {
      look.echoes.add(it.id);
      answers.delete(it.text);
    }
    if (it.kind === "appuse" && it.ok && it.level === "reads") {
      if (first && first.app.slug === it.app.slug) {
        look.reads.set(first.id, (look.reads.get(first.id) ?? 1) + 1);
        look.read.add(it.id);
      } else first = it;
    } else if (!UNSEEN.has(it.kind)) first = undefined;
  }
  return look;
}

/** Whether an item waits for an answer that a phone can give: the list and the first page go by it. */
export const asks = (it: Item) => (it.kind === "question" ? it.state === "asking" : it.kind === "appask" ? it.state === "asking" : it.kind === "customerask" && it.state === "waiting" && !it.tookBack);

/* ---------- One item ---------- */

type Body = PhoneItem extends infer P ? (P extends PhoneItem ? Omit<P, "id" | "at"> : never) : never;

export function phoneItem(it: Item, about: About, look: Look): PhoneItem | undefined {
  const b = bodyOf(it, about, look);
  return b ? ({ id: it.id, at: it.at, ...b } as PhoneItem) : undefined;
}

function bodyOf(it: Item, about: About, look: Look): Body | undefined {
  const t = wordsFor(about.language);
  const line = (text: string, warn?: boolean): Body => ({ kind: "line", text, ...(warn ? { warn: true as const } : {}) });
  const mac = (title: string): Body => ({ kind: "other", open: true, title });
  switch (it.kind) {
    case "user":
      return mine(it, about, look);
    case "text": {
      if (look.quiet.has(it.turn)) return undefined;
      const text = words(it.streaming ? whole(it.text) : it.text, about);
      return text ? { kind: "bot", text, ...(it.streaming ? { writing: true as const } : {}) } : undefined;
    }
    case "question":
      return question(it, about, t);
    case "customerask":
      return customer(it, about, t);
    case "customersdone": {
      const who = new Set(it.list.map((x) => x.customer)).size;
      if (it.count > it.list.length || who < it.list.length) return line(it.count === 1 ? t`Answered 1 message by itself` : t`Answered ${it.count} messages by itself`);
      return line(who === 1 ? t`Answered 1 customer by itself` : t`Answered ${who} customers by itself`);
    }
    case "appask":
      return app(it, about, t);
    case "appoffer": {
      const name = row(it.app.name, about, 60);
      if (it.state === "added") return line(t`Connected ${name}`);
      return it.state === "asking" || it.state === "connecting" ? mac(it.connected ? t`May it use ${name}?` : t`Connect ${name}?`) : undefined;
    }
    case "deskask":
      return it.state === "asking" ? mac(row(it.what, about, 140)) : undefined;
    case "deskuse":
      return line(it.sites.length ? t`Used its computer: ${row(it.sites.join(", "), about, 120)}` : t`Used its computer`);
    case "appuse": {
      if (look.read.has(it.id)) return undefined;
      const name = row(it.app.name, about, 60);
      if (!it.ok) return line(t`${name} didn’t work`, true);
      const n = look.reads.get(it.id) ?? 1;
      return line(it.level === "reads" ? (n > 1 ? t`Looked in ${name} ${n} times` : t`Looked in ${name}`) : t`${say(row(it.title, about, 120), about.language)}, with ${name}`);
    }
    case "work": {
      const task = about.task?.(it.taskId);
      const title = row(task?.title ?? it.title, about, 160);
      if (task?.ask && task.state === "line" && !task.helper) return mac(task.ask.why === "stronger" ? t`Use a stronger model for “${title}”?` : task.ask.why === "first" ? t`Which model for “${title}”?` : t`Start “${title}”?`);
      return line(task?.state === "line" ? t`Next in line: ${title}` : t`Started: ${title}`);
    }
    case "result": {
      // Told by the row that says its turn got stuck.
      if (it.stuck) return undefined;
      const title = row(it.title, about, 160);
      return it.state === "done" ? line(t`Done: ${title}`) : it.state === "failed" ? line(t`Failed: ${title}`, true) : it.state === "stopped" ? line(t`Stopped: ${title}`) : line(t`Deleted: ${title}`);
    }
    case "botplan": {
      const plan = about.plan?.(it.planId);
      return plan?.state === "asking" ? mac(t`Start its plan?`) : plan?.state === "started" ? line(t`You started its plan`) : undefined;
    }
    case "botwait": {
      const w = about.wait?.(it.waitId);
      if (!w) return undefined;
      const what = row(w.for, about, 160).replace(/[.!]+$/, "");
      return line(w.state === "waiting" ? t`Waits for: ${what}` : t`Waited for: ${what}`);
    }
    case "botline": {
      if (it.what === "note") return it.text ? line(say(row(it.text, about), about.language), it.tone === "warn") : undefined;
      const who = (it.bots ?? []).flatMap((id) => about.nameOf?.(id) ?? []);
      return line(it.what === "sent" ? t`Messaged ${names(who, t)}` : t`Message from ${names(who, t)}`);
    }
    case "botchange": {
      if (it.what === "name") return line(t`Renamed to ${row(it.after, about, 60)}`);
      if (it.undone) return undefined;
      if (it.what === "job") return line(it.before.trim() ? t`Changed its job` : t`It has its job now`);
      if (it.what === "answer") return line(t`Saved to its answers: ${row(it.q, about, 200)}`);
      return line(it.op === "add" ? t`Will remember: ${row(it.text, about, 300)}` : t`Forgot: ${row(it.text, about, 300)}`);
    }
    case "botmake":
    case "botproposal": {
      const drafts = names(it.drafts.map((d) => row(d.name, about, 60)), t);
      if (it.state === "asking") return mac(it.kind === "botmake" ? t`Which model for ${drafts}?` : t`Make ${drafts}?`);
      const made = it.kind === "botmake" ? it.made?.map((m) => m.name) : it.madeNames;
      return it.state === "made" ? line(t`Made ${made?.length ? names(made.map((n) => row(n, about, 60)), t) : drafts}`) : undefined;
    }
    case "routineoffer": {
      const title = row(it.draft.title, about, 120);
      if (it.draft.changes) return it.state === "asking" ? mac(t`Change the routine “${row(it.draft.changes.was.title, about, 120)}”?`) : it.state === "added" ? line(t`Changed the routine “${title}”`) : undefined;
      return it.state === "asking" ? mac(t`Add the routine “${title}”?`) : it.state === "added" ? line(t`Added the routine “${title}”`) : undefined;
    }
    case "skilloffer": {
      const name = row(it.draft.name, about, 120);
      return it.state === "asking" ? mac(t`Make “${name}” a skill?`) : it.state === "saved" ? line(t`Saved as a skill: ${name}`) : undefined;
    }
    case "tooloffer": {
      const name = row(it.draft.name, about, 120);
      return it.state === "asking" || it.state === "failed" ? mac(t`Install ${name}?`) : it.state === "added" ? line(t`Installed ${name}`) : undefined;
    }
    case "botstuck":
      return line(t`${row(about.bot.name, about, 60)} was stopped, as nothing came from it any more`, true);
    case "botbackup":
      return line(it.back ? t`Back on its own model` : t`Goes on with its backup model`);
    case "botfacts":
      return line(row(it.facts.map((f) => say(f, about.language)).join(" "), about), true);
    case "approval":
      return it.state === "asking" ? mac(row(it.title, about, 200)) : undefined;
    case "proposal":
      return it.state === "asking" ? mac(row(it.title, about, 200)) : undefined;
    case "error":
    case "limit":
      return line(pathless(row(say(it.message.trim().split("\n")[0] ?? "", about.language), about)), true);
    case "notice":
      // What its tool does to its own memory of the chat says nothing to the person here.
      return it.compact || it.trip || it.handoff || !it.text.trim() ? undefined : line(row(say(it.text, about.language), about));
    default:
      return undefined;
  }
}

/** A text being written, to its last whole word: the first letters of a key are no key yet, and would stand there until the rest came. */
const whole = (s: string) => {
  const at = s.search(/\S+$/);
  return at < 0 ? s : s.slice(0, at);
};

function mine(it: Of<"user">, about: About, look: Look): Body | undefined {
  // Liner Code's own words to wake the bot, or another bot's, are never the person's.
  if (it.from || look.echoes.has(it.id)) return undefined;
  const typed = it.shown?.text ?? (it.files?.length ? it.text.replace(/\n*I attached: [^\n]*$/, "") : it.text);
  return { kind: "me", text: words(typed, about), ...filesOf(it.files, about), ...sentOf(about.sent?.(it.id)) };
}
const filesOf = (files: readonly string[] | undefined, about: About) => (files?.length ? { files: files.map((f) => row(attachedName(f), about, 120)) } : {});
const sentOf = (ids: readonly string[] | undefined) => (ids?.length ? { sent: ids[0], ...(ids.length > 1 ? { also: ids.slice(1) } : {}) } : {});

/** What waits for the turn that goes now to end (Thread.queue): in the chat as it was sent, though the bot hasn't read it yet. */
export function queued(q: QueuedMessage, about: About): PhoneItem | undefined {
  if (q.from) return undefined;
  const typed = q.shown?.text ?? (q.files?.length ? q.text.replace(/\n*I attached: [^\n]*$/, "") : q.text);
  return { id: `q_${q.id}`, at: q.at, kind: "me", text: words(typed, about), ...filesOf(q.files, about), ...sentOf(about.sent?.(`q_${q.id}`)) };
}

function question(it: Of<"question">, about: About, t: Words): Body {
  const open = it.state === "asking";
  const [one, many] = open ? [(s: string) => asIs(s, true), (s: string) => asIs(s)] : [(s: string) => row(s, about), (s: string) => words(s, about)];
  const questions = it.questions.map((q) => ({ ...(q.header ? { header: one(q.header) } : {}), q: many(q.question), options: q.options.map((o) => ({ label: one(o.label), ...(o.description ? { note: one(o.description) } : {}) })), ...(q.multiSelect ? { several: true as const } : {}) }));
  // An answer is to every word of it: what can't stand there as it was asked isn't asked there. And two picks that read the same couldn't be told apart.
  const whole = (q: Of<"question">["questions"][number]) => !altered(q.question, about) && [q.header ?? "", ...q.options.flatMap((o) => [o.label, o.description ?? ""])].every((s) => !altered(s, about, ASK_LINE_MAX));
  if (open && (JSON.stringify(it.questions).length > ASK_MAX || !it.questions.every(whole) || questions.some((q) => new Set(q.options.map((o) => o.label)).size !== q.options.length))) return { kind: "other", open: true, title: row(it.questions[0]?.question ?? "", about, 200) || t`It asks you something` };
  const answers = it.state === "answered" ? it.questions.map((q) => (it.answers?.[q.question] ?? "").replace(/^\(Skipped\)$/, "")).map((a) => words(a, about)) : undefined;
  const sent = about.sent?.(it.id)[0];
  return { kind: "ask", open, questions, ...(answers ? { answers } : {}), ...(sent ? { sent } : {}) };
}
/** The labels as the phone shows them, for an answer to be read back by (deeds.ts). */
export const labelsOf = (q: Of<"question">["questions"][number]): string[] => q.options.map((o) => asIs(o.label, true));
export { SKIPPED };

function customer(it: Of<"customerask">, about: About, t: Words): Body {
  const open = asks(it);
  const from = row(it.name, about, 80) || t`A customer`;
  const things = sayIn(about.language, "engine/src/telegram/phone.ts");
  const said = [...(it.about ?? []).map((a) => (a.text ? t`Replying to: ${row(a.text, about)}` : "")), ...it.said.split("\n").map((l) => row(l, about, 2000)), it.media?.length ? `(${it.media.map((m) => THINGS[m]?.(things) ?? m).join(", ")})` : ""].filter(Boolean);
  const reply = it.sent?.text ?? it.draft;
  // What goes out has to be what they read here.
  if (open && it.draft !== undefined && altered(it.draft, about)) return { kind: "other", open: true, title: t`Answer ${from}? Look at the reply first` };
  const note = open ? whyOf(it, from, about, t) : it.state === "sending" ? t`On its way` : outcome({ ...it, name: from }, about.language);
  return { kind: "customer", open, key: it.ask, v: it.v, from, said, ...(reply !== undefined ? { reply: open ? reply : words(reply, about) } : {}), ...(note ? { note } : {}), ...(it.way === "bot" ? { way: "bot" as const } : {}) };
}
/** Why a customer's message came to the person, where that is more than that everything does. */
function whyOf(it: Of<"customerask">, from: string, about: About, t: Words): string | undefined {
  const more: string[] = [];
  if (it.trouble) more.push(t`It didn’t go. ${say(it.trouble, about.language)}`);
  if (it.held && it.draft === undefined) more.push(it.held === "paused" ? t`It’s paused, so it wrote no reply.` : t`It writes no replies now, so this one is yours.`);
  else if (it.odd?.length) more.push(t`Not in its knowledge: ${it.odd.map((o) => row(o, about, 80)).join(", ")}. Check it before you send.`);
  else if (it.why === "unsure") more.push(t`Something in this reply may be wrong. Check it before you send.`);
  else if (it.why === "topic") more.push(it.topic === "refund" ? t`Refunds always come to you.` : it.topic === "complaint" ? t`Complaints always come to you.` : it.topic === "discount" ? t`Discounts always come to you.` : it.topic === "person" ? t`They ask whether you are a bot. That always comes to you.` : it.more ? t`Always comes to you: ${row(it.more, about, 80)}` : t`This always comes to you.`);
  else if (it.why === "media") more.push(it.way === "bot" ? t`It can’t see what ${from} sent.` : t`It can’t see what ${from} sent. Look at it in Telegram first.`);
  else if (it.why === "yours") more.push(t`You were writing to ${from} yourself a moment ago.`);
  else if (it.why === "many") more.push(t`${from} sends a lot of messages, so it writes no replies here for now.`);
  else if (it.why === "unknown") more.push(it.draft ? t`This isn’t in its knowledge.` : t`It doesn’t know this one.`);
  else if (!it.note && it.why === "limit") more.push(t`It used up what it may use for now, so it wrote no reply.`);
  else if (!it.note && it.why === "failed") more.push(t`It couldn’t write a reply this time.`);
  if (it.note) more.push(row(say(it.note, about.language), about));
  return more.join(" ") || undefined;
}

/** Who a card's yes reaches, as the engine knows it: whom its fields name, everybody, or nobody it can say. Then the yes is the Mac's. */
export const goesTo = (it: Of<"appask">): "named" | "all" | undefined => (it.fields.some((f) => f.to?.length) ? "named" : it.level === "sends" && it.public === true ? "all" : undefined);

function app(it: Of<"appask">, about: About, t: Words): Body {
  const name = row(it.app.name, about, 60);
  const title = say(row(it.title, about, 160), about.language);
  const open = it.state === "asking";
  // A field's name says what its value does, and the title what a yes is to: each is read before one says it, so each stands there whole.
  const whole = !altered(it.app.name, about, 60) && !altered(it.title, about, 160) && it.fields.every((f) => !altered(f.value, about) && !altered(f.label, about, 120) && (f.to ?? []).every((x) => !altered(x, about, ASK_LINE_MAX))) && (it.media ?? []).every((x) => !altered(x, about, ASK_LINE_MAX)) && it.fields.reduce((n, f) => n + f.value.length + f.label.length, 0) <= ASK_MAX;
  if (open && !whole) return { kind: "other", open: true, title: t`${title}, with ${name}?` };
  const fields = it.fields.map((f) => ({ label: say(open ? asIs(f.label, true) : row(f.label, about, 120), about.language), value: open ? f.value : words(f.value, about), ...(f.aside ? { aside: true as const } : {}), ...(open && f.to?.length ? { to: f.to } : {}) }));
  const note = it.note ? row(say(it.note, about.language), about) : "";
  const out =
    it.state === "asking" ? note
    : it.state === "running" ? t`On its way`
    : it.state === "done" ? t`Done`
    : it.state === "declined" ? t`You said no`
    : it.state === "failed" ? (note ? t`It didn’t work: ${note}` : t`It didn’t work`)
    : it.state === "closed" ? note || t`It is over`
    : t`Nobody knows whether this was done. Look at it on your Mac.`;
  const post = open && goesTo(it) === "all" ? { public: true as const, ...(it.media?.length ? { media: it.media } : {}) } : {};
  return { kind: "app", open, app: name, title, fields, ...(it.level === "sends" ? { sends: true as const } : {}), ...post, verb: it.verb, ...(out ? { outcome: out } : {}) };
}

/* ---------- A page of the chat ---------- */

/** What stands after the last thing said: messages that wait their turn, and work of its own that asks the person in its session. */
export function ending(o: { items: readonly Item[]; queue?: readonly QueuedMessage[]; work?: readonly { task: Pick<BotTask, "id" | "title" | "startedAt">; thread: Pick<Thread, "asking"> }[] }, about: About): PhoneItem[] {
  const last = o.items.at(-1)?.at ?? 0;
  const work = (o.work ?? []).map(({ task, thread }): PhoneItem => ({ id: `w_${task.id}`, at: Math.max(last, task.startedAt ?? 0), kind: "other", open: true, title: row(thread.asking?.text || task.title, about, 200) }));
  return [...work, ...(o.queue ?? []).flatMap((q) => queued(q, about) ?? [])];
}

/** The newest page of a chat, or the one before an item: oldest first. The newest goes back to what still asks. */
export function chatPage(items: readonly Item[], about: About, o: { before?: string; most?: number } = {}): { items: PhoneItem[]; more: boolean } {
  const most = o.most ?? PHONE_PAGE;
  const look = lookAt(items);
  const at = o.before === undefined ? -1 : items.findIndex((x) => x.id === o.before);
  const end = at < 0 ? items.length : at;
  const open = at < 0 ? items.findIndex(asks) : -1;
  const out: PhoneItem[] = [];
  for (let i = end - 1; i >= 0; i--) {
    const p = phoneItem(items[i], about, look);
    if (!p) continue;
    // One more than a page is there: that is all `more` says.
    if (out.length >= most && (open < 0 || i < open || out.length >= FAR)) return { items: out.reverse(), more: true };
    out.push(p);
  }
  return { items: out.reverse(), more: false };
}

/** What a chat's row in the list says: what it asks, else the last thing said, on one line. */
export function lastSaid(items: readonly PhoneItem[], language?: Language): { last?: string; at?: number; open?: PhoneItem } {
  const t = wordsFor(language);
  const open = items.findLast((x) => "open" in x && x.open);
  if (open) return { last: open.kind === "ask" ? firstWords(open.questions[0]?.q ?? "") : open.kind === "customer" ? t`Answer ${open.from}?` : open.kind === "app" ? t`${open.title}, with ${open.app}?` : open.kind === "other" ? open.title : "", at: open.at, open };
  const said = items.findLast((x) => (x.kind === "bot" && !x.writing) || x.kind === "me" || x.kind === "line");
  if (!said) return {};
  const text = said.kind === "bot" || said.kind === "me" || said.kind === "line" ? firstWords(said.text) : "";
  return { last: text || (said.kind === "me" && said.files?.length ? said.files.join(", ") : ""), at: said.at };
}
