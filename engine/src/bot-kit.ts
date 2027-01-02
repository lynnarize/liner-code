/*
  A bot's own settings beyond its job, memory and routines (contracts/src/bot-kit.ts): how it talks, its quick asks, its skills and
  files, a fresh start for its chat, a copy to share, and bringing bots in from elsewhere. One part of the bots (bots.ts), which
  hands it the calls it has none of its own for. Everything here is the person's press except call(), the bot's five tools: one
  shows a card, two read what the person gave it, one looks up older words of its own chat, and one keeps an answer for customers
  that the person just told it, with Undo.
*/
import type { Bot, BotFace, BotFile, BotKitFields, BotSkill, FoundSkills, ImportedBot, ImportFound, ImportFrom, ImportMemory, ImportPart, ImportReview, Item, KitRoutine, Recalled, SkillDraft, Thread, WakeWhen } from "../../contracts/src/index.ts";
import { BOT_FILE_MAX, EVENT_COMMANDS, isOwnProject, QUICK_LEN, QUICK_MAX, roleOf, roleSkills, skillKey, WORK_FILES_MAX, WORK_SKILLS_MAX } from "../../contracts/src/index.ts";
import type { McpResult } from "./agent-tools.ts";
import { addBotFile, botFiles, FILE_TEXT_MAX, fileForChat, markRead, readBotFile, removeBotFile, replaceBotFiles } from "./bot-files.ts";
import { APP_NAMES, findBots, freeName, keysNamed, readBots, type Read } from "./bot-import.ts";
import { chatItems } from "./bot-imports/chat.ts";
import { readFrom } from "./bot-imports/here.ts";
import { readMemory } from "./bot-imports/memory.ts";
import { foundSkills } from "./bot-found-skills.ts";
import { asideWords, KEEP_NO, KEEP_SAID, KEEP_YES, keepQuestion, skillAnswered, skillWords } from "./bot-kit-words.ts";
import { addBotLine, type Aside, BOT_MEMORY_MAX, botMemory, checkBotLine, onAside, rewriteBotMemory } from "./bot-memory.ts";
import { LOOK_MAX, lookUp, notesIn, recalledWords, saidIn } from "./bot-recall.ts";
import { packShare, personNames, shareBot } from "./bot-share.ts";
import { ANSWERS_NAME, answersToChange, answersWords, botAnswers, customersFiles, putAnswer, setForCustomers, takeAnswers } from "./telegram/knowledge.ts";
import { plainWords, tidyWords } from "./plain-words.ts";
import { botSkills, checkSkill, saveSkills, skillNamed, skillsToChange, withChange, withSkill, withUndo } from "./bot-skills.ts";
import type { Bots, BotsRuntime } from "./bots.ts";
import { run } from "./exec.ts";
import { say } from "./say.ts";
import { uid, type Store } from "./store.ts";

type Offer = Extract<Item, { kind: "skilloffer" }>;
const text = (t: string): McpResult => ({ content: [{ type: "text", text: t }] });
const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });

/** How many reviews are kept to import from, and how long: a review is what the person read, so one gone is read again, never guessed. */
const REVIEWS = 3;
const REVIEW_MS = 60 * 60_000;
/** The most offers a chat holds open at once: a bot that keeps offering waits for an answer. */
const OFFERS = 3;
/** And how many cards it may show, newer words for the same skill included, until the person writes again. */
const OFFERS_UNHEARD = 6;

export class BotKit {
  private bots: Bots;
  private store: Store;
  private runtime: BotsRuntime;
  private env: NodeJS.ProcessEnv;
  /** Reviews shown, with the bytes of their files, which the app is only told the size of. */
  private reviews = new Map<string, { at: number; read: Read; from: ImportFrom }>();
  /** By a chat, the fact its card asked to keep and the person answered in words of their own: its bot may keep it in the turn that hears them, with no second card. */
  private saidOf = new Map<string, string>();

  constructor(bots: Bots, store: Store, runtime: BotsRuntime, env: NodeJS.ProcessEnv) {
    this.bots = bots;
    this.store = store;
    this.runtime = runtime;
    this.env = env;
    onAside(store.home, (a) => this.putAside(a));
  }

  /**
    One of a bot's own files was damaged and is put aside (bot-memory.ts keptFile): its chat says so, once, as only the person can say whether something is missing now.
    Until they have, what it tells customers may be out of date: a price they were told to forget comes back with an older copy. So a bot
    that answered easy ones by itself shows every reply first from this moment, and only the person turns that on again.
  */
  private putAside(a: Aside) {
    const b = this.store.bots.find((x) => x.id === a.botId && !x.retired);
    if (!b) return;
    const alone = a.name === "answers.json" && b.telegram?.mode === "self";
    if (alone) this.store.putBot({ ...b, telegram: { ...b.telegram!, mode: "show" }, version: b.version + 1, updatedAt: Date.now() });
    const chat = this.store.threads.find((t) => t.id === b.threadId);
    if (chat) this.store.putItem(chat.id, { kind: "notice", id: uid("it"), turn: chat.turns, at: Date.now(), text: asideWords(b.name, a, alone) });
  }

  /** Something it is told changed: its next turn opens fresh with it, as after a change to its job. */
  private told(botId: string) {
    const b = this.store.bot(botId);
    this.store.putBot({ ...b, version: b.version + 1, kitAt: Date.now(), updatedAt: Date.now() });
  }
  /** Read only, so asked of a bot that moved away too, as its memory is. */
  private known(id: unknown): Bot {
    const b = this.store.bots.find((x) => x.id === id);
    if (!b || b.retired) throw new Error("There's no such bot.");
    return b;
  }

  /** Quick asks as they are kept: a line each, none twice. */
  private quick(raw: unknown): string[] {
    const list = Array.isArray(raw) ? raw.map((q) => plainWords(String(q ?? "")).replace(/\s+/g, " ").trim()).filter(Boolean) : [];
    if (list.length > QUICK_MAX) throw new Error(`A bot has ${QUICK_MAX} quick asks at most.`);
    if (list.some((q) => q.length > QUICK_LEN)) throw new Error(`A quick ask is ${QUICK_LEN} characters at most.`);
    return [...new Set(list)];
  }

  /* What bots.update hands over. */

  /** Its settings' own fields on a bot being changed (bots.ts update). What its chat is told of them counts a version on. */
  fields(b: Bot, p: BotKitFields): Bot {
    const next: Bot = { ...b };
    if (p.talk !== undefined) {
      if (p.talk !== "short" && p.talk !== "detailed") throw new Error("How it talks is Short or Detailed.");
      if (p.talk === "detailed") next.talk = "detailed";
      else delete next.talk;
    }
    for (const k of ["skillOffers", "remembers", "looksUp", "asksAboutYou"] as const) {
      if (p[k] === undefined) continue;
      if (p[k] === false) next[k] = false;
      else delete next[k];
    }
    // Kept only where it differs from what a bot of its kind may do: the main bot makes others, any other doesn't.
    if (p.suggests !== undefined) {
      if (p.suggests === Boolean(b.main)) delete next.suggests;
      else next.suggests = p.suggests === true;
    }
    if (p.quick !== undefined) {
      const list = this.quick(p.quick);
      if (list.length) next.quick = list;
      else delete next.quick;
    }
    if (p.connectionsOff !== undefined) {
      const off = Array.isArray(p.connectionsOff) ? [...new Set(p.connectionsOff.map(String))].filter((x) => x.length <= 120).slice(0, 200) : [];
      if (off.length) next.connectionsOff = off;
      else delete next.connectionsOff;
      // Its work going now loses or gets them where its tool can, else from its next turn. The bot is saved right after this.
      if (JSON.stringify(off) !== JSON.stringify(b.connectionsOff ?? [])) queueMicrotask(() => {
        for (const t of this.store.threads) if (t.work?.botId === b.id && !t.work.helper) void this.runtime.relink?.(t.id).catch(() => {});
      });
    }
    if ((["talk", "skillOffers", "remembers", "looksUp", "asksAboutYou", "suggests"] as const).some((k) => next[k] !== b[k])) next.version = b.version + 1;
    return next;
  }

  /* Skills. */

  skills(p: { id: string }): BotSkill[] {
    return botSkills(this.store.home, this.known(p.id).id);
  }
  private put(botId: string, list: BotSkill[]) {
    saveSkills(this.store.home, botId, list);
    this.told(botId);
    return list;
  }
  saveSkill(p: { id: string; skill?: string; v?: number } & SkillDraft): BotSkill[] {
    const b = this.bots.live(p.id);
    const list = skillsToChange(this.store.home, b.id);
    const draft = checkSkill(p);
    return this.put(b.id, p.skill ? withChange(list, p.skill, draft, "you", p.v) : withSkill(list, draft, "you"));
  }
  private one(list: BotSkill[], id: string) {
    const s = list.find((x) => x.id === id);
    if (!s) throw new Error("There is no such skill any more.");
    return s;
  }
  setSkill(p: { id: string; skill: string; on: boolean }): BotSkill[] {
    const b = this.bots.live(p.id);
    const list = skillsToChange(this.store.home, b.id);
    const s = this.one(list, p.skill);
    // A copy of a project's skill or of Liner Code's, as it came, goes when it is switched off, as long as it is there to switch on
    // again: it is back among those it could have, as it reads now.
    if (p.on !== true && s.src && (s.by === "project" || s.by === "liner")) {
      const rest = list.filter((x) => x.id !== s.id);
      if (foundSkills(this.bots.projects(b), rest).list.some((x) => x.key === s.src && !x.no)) return this.put(b.id, rest);
    }
    return this.put(b.id, list.map((x) => (x.id === s.id ? { ...x, on: p.on === true } : x)));
  }
  undoSkill(p: { id: string; skill: string }): BotSkill[] {
    const b = this.bots.live(p.id);
    return this.put(b.id, withUndo(skillsToChange(this.store.home, b.id), p.skill));
  }
  removeSkill(p: { id: string; skill: string }): BotSkill[] {
    const b = this.bots.live(p.id);
    const list = skillsToChange(this.store.home, b.id);
    this.one(list, p.skill);
    return this.put(b.id, list.filter((s) => s.id !== p.skill));
  }
  /** The skills it could have: its projects' own, from folders the person trusts, and Liner Code's (bot-found-skills.ts). */
  foundSkills(p: { id: string }): FoundSkills {
    const b = this.known(p.id);
    return foundSkills(this.bots.projects(b), botSkills(this.store.home, b.id));
  }
  /**
    The person switched one of those on. Read again now, and taken only if it still reads as it did on their screen; over the older
    copy the bot has, it is a change like any other, with Undo.
  */
  takeSkill(p: { id: string; key: string; print: string }): BotSkill[] {
    const b = this.bots.live(p.id);
    const list = skillsToChange(this.store.home, b.id);
    const found = foundSkills(this.bots.projects(b), list).list.find((x) => x.key === p.key);
    if (!found) throw new Error("That skill isn't there any more, or its folder isn't trusted now. Nothing was switched on.");
    if (found.print !== p.print) throw new Error("That skill's words changed since you saw them. Read it again, then switch it on.");
    if (found.no) throw new Error(found.no);
    const draft = checkSkill(found);
    const next = found.newer ? withChange(list, found.newer, draft, found.by) : withSkill(list, draft, found.by);
    return this.put(b.id, next.map((s) => ((found.newer ? s.id === found.newer : s === next.at(-1)) ? { ...s, on: true, src: found.key } : s)));
  }
  /** A copy for another bot, off there: the other bot does nothing new until the person turns it on. */
  giveSkill(p: { id: string; skill: string; to: string }): null {
    const s = this.one(botSkills(this.store.home, this.known(p.id).id), p.skill);
    const to = this.bots.live(p.to);
    this.put(to.id, withSkill(skillsToChange(this.store.home, to.id), { name: s.name, when: s.when, text: s.text }, "you", false));
    return null;
  }

  /** The person's answer on a bot's offer. Saved are the words the card showed, or the ones they changed them to; on a skill changed since the offer nothing is written over. */
  answerSkill(p: { threadId: string; item: string; yes: boolean; edited?: SkillDraft }): null {
    const chat = this.store.thread(p.threadId);
    if (chat.bot === undefined || chat.room !== undefined || chat.seat !== undefined) throw new Error("That isn't a bot's own chat.");
    const b = this.bots.live(chat.bot);
    const item = this.store.timeline(chat.id).find((x) => x.id === p.item);
    if (item?.kind !== "skilloffer") throw new Error("There's no such offer.");
    if (item.state !== "asking") throw new Error("That offer was answered already.");
    if (!p.yes) {
      this.store.putItem(chat.id, { ...item, state: "declined" });
      this.asks(b);
      return null;
    }
    const draft = checkSkill(p.edited ?? item.draft);
    const list = skillsToChange(this.store.home, b.id);
    // The skill it would change may have been deleted since: its words then come in as a new one.
    const was = item.was ? list.find((s) => s.id === item.was!.id) : undefined;
    const next = was ? withChange(list, was.id, draft, "bot", item.was!.v) : withSkill(list, draft, "bot");
    // Saving is a yes to using it: one that was switched off is on again, as the card said.
    this.put(b.id, was ? next.map((s) => (s.id === was.id ? { ...s, on: true } : s)) : next);
    const edited = draft.name !== item.draft.name || draft.when !== item.draft.when || draft.text !== item.draft.text;
    this.store.putItem(chat.id, { ...item, draft, state: "saved", ...(edited ? { edited: true as const } : {}) });
    this.asks(b);
    return null;
  }

  /** The bot's row says which offer waits for the person, the newest of them, and nothing once none does. */
  private asks(b: Bot) {
    const open = this.store.timeline(b.threadId).findLast((x): x is Offer => x.kind === "skilloffer" && x.state === "asking");
    const { skillAsk: was, ...rest } = this.store.bot(b.id);
    if (was !== open?.draft.name) this.store.putBot({ ...rest, ...(open ? { skillAsk: open.draft.name } : {}) });
  }

  /** What the chat hears with its next turn of the answers on its skill offers, each once (bots.ts noteFor). */
  noteFor(threadId: string): string | undefined {
    return [this.kept(threadId), this.offersFor(threadId)].filter(Boolean).join("\n") || undefined;
  }
  private offersFor(threadId: string): string | undefined {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t || t.bot === undefined) return undefined;
    const answered = this.store.timeline(threadId).filter((x): x is Offer => x.kind === "skilloffer" && (x.state === "saved" || x.state === "declined") && !x.heard);
    if (!answered.length) return undefined;
    for (const x of answered) this.store.putItem(threadId, { ...x, heard: true });
    return answered.map((x) => skillAnswered(x.draft.name, x.state as "saved" | "declined", x.edited === true)).join("\n");
  }

  /* What it remembers of the person. */

  /**
    bot_remember for a fact about the person that isn't about the work: with their settings as they come, it is asked on a card and
    kept only by their yes. Nothing to ask when that is switched off (undefined: it is kept as any other).
  */
  askFirst(chat: Thread, b: Bot, raw: string): McpResult | undefined {
    if (b.asksAboutYou === false) return undefined;
    const fact = checkBotLine(raw);
    // They answered that very card in words of their own, and the bot takes them for a yes: it is kept as any fact the person told it.
    if (this.saidOf.get(chat.id)?.toLowerCase() === fact.toLowerCase()) return undefined;
    if (botMemory(this.store.home, b.id).lines.some((l) => l.text.toLowerCase() === fact.toLowerCase())) return text("You remember that already.");
    this.runtime.leaveQuestion(chat.id, [{ question: keepQuestion(fact), options: [{ label: KEEP_YES }, { label: KEEP_NO }] }]);
    this.store.putBot({ ...this.store.bot(b.id), keepAsk: fact });
    return text("The person is asked first, on a card, as this is about them. It is kept only if they say yes, and you hear that with your next turn. End your turn now: write nothing more.");
  }
  /**
    Their answer, seen to as its next turn opens: kept by Liner Code itself, word for word as the card had it, on its button or a plain
    yes typed instead; not kept on the other button, or with the card gone unanswered. Any other words are the bot's to understand.
  */
  private kept(threadId: string): string | undefined {
    this.saidOf.delete(threadId);
    const b = this.store.bots.find((x) => x.threadId === threadId);
    if (b?.keepAsk === undefined) return undefined;
    const q = keepQuestion(b.keepAsk);
    const item = this.store.timeline(threadId).findLast((x): x is Extract<Item, { kind: "question" }> => x.kind === "question" && x.questions.some((y) => y.question === q));
    if (item?.state === "asking") return undefined;
    const { keepAsk: fact, ...rest } = b;
    this.store.putBot(rest);
    const said = item?.state === "answered" ? (item.answers?.[q] ?? "").trim() : "";
    if (!said || said === KEEP_NO) return `(Liner Code: the person didn't say yes to your remembering “${fact}”, so it isn't kept. Don't ask again unless they bring it up.)`;
    if (said !== KEEP_YES && !KEEP_SAID.test(said)) {
      this.saidOf.set(threadId, fact);
      return `(Liner Code: your card asked to remember “${fact}”, and the person wrote “${said.length > 300 ? `${said.slice(0, 300)}…` : said}” instead of picking. It isn't kept yet. If that is a yes, keep it now with bot_remember, in the same words; if it is a no, leave it and don't ask again.)`;
    }
    try {
      const r = addBotLine(this.store.home, b.id, { text: fact, by: "you" }, "bot");
      if (r.change) this.store.putItem(threadId, { kind: "botchange", id: uid("it"), turn: this.store.thread(threadId).turns, at: Date.now(), what: "memory", op: "add", text: fact, change: r.change.id });
      this.store.putBot({ ...this.store.bot(b.id), memoryAt: Date.now() });
      return `(Liner Code: the person said yes, so you remember now: “${fact}”.)`;
    } catch (e) {
      // Its memory filled up meanwhile.
      return `(Liner Code: the person said yes to your remembering “${fact}”, but it couldn't be kept: ${e instanceof Error ? e.message : String(e)})`;
    }
  }

  /* Looking older words up. */

  /** Everything bot_recall may look through: this bot's own chat, since it was last started fresh, and its own notes. `before`: the turn that asks, which it has before it already. */
  private lines(b: Bot, before?: number): Recalled[] {
    const chat = this.store.threads.find((t) => t.id === b.threadId);
    const said = chat ? saidIn(this.store.timeline(chat.id), { bot: b.name, name: (id) => this.store.bots.find((x) => x.id === id)?.name ?? "a bot", ...(chat.freshAfter !== undefined ? { from: chat.freshAfter } : {}), ...(before !== undefined ? { before } : {}) }) : [];
    return [...said, ...notesIn(botMemory(this.store.home, b.id).lines, b.name)];
  }
  /** What the bot would find for these words, for the person to try. */
  lookUp(p: { id: string; words?: string }): { lines: number; found: Recalled[] } {
    const lines = this.lines(this.known(p.id));
    return { lines: lines.length, found: p.words ? lookUp(lines, String(p.words).slice(0, LOOK_MAX)) : [] };
  }

  /* Memory as a file. */

  /** The person's own words for its whole memory: all of it is checked before any of it is kept. */
  saveMemory(p: { id: string; lines: string[]; had: string[] }) {
    const b = this.bots.live(p.id);
    const s = rewriteBotMemory(this.store.home, b.id, Array.isArray(p.lines) ? p.lines.map(String) : [], Array.isArray(p.had) ? p.had.map(String) : []);
    this.store.putBot({ ...this.store.bot(b.id), version: b.version + 1, memoryAt: Date.now(), updatedAt: Date.now() });
    return s;
  }

  /* Files. */

  files(p: { id: string }): BotFile[] {
    return botFiles(this.store.home, this.known(p.id).id);
  }
  addFile(p: { id: string; name: string; data: string }): BotFile[] {
    const b = this.bots.live(p.id);
    if (typeof p.data !== "string" || p.data.length > BOT_FILE_MAX * 1.4) throw new Error(`One file is ${BOT_FILE_MAX / 1_000_000} MB at most.`);
    const list = addBotFile(this.store.home, b.id, p.name, Buffer.from(p.data, "base64"));
    // One that answers customers is given files for them: they know it from the start, and its Knowledge page says so.
    if (b.telegram || b.telegramAsk) setForCustomers(this.store.home, b.id, p.name, true);
    this.told(b.id);
    return list;
  }
  removeFile(p: { id: string; name: string }): BotFile[] {
    const b = this.bots.live(p.id);
    const list = removeBotFile(this.store.home, b.id, p.name);
    // Another file of that name later starts as any new one does.
    setForCustomers(this.store.home, b.id, p.name, false);
    this.told(b.id);
    return list;
  }

  /* Its chat, started fresh. */

  /** The next turn of its chat opens knowing its job, memory and skills, and nothing said before; the messages stay to read. */
  async freshChat(p: { id: string }): Promise<null> {
    const b = this.bots.live(p.id);
    const chat = this.store.thread(b.threadId);
    if (this.runtime.isRunning(chat.id)) throw new Error(`${b.name} is writing now. Wait for it to end, or stop it, then start fresh.`);
    if (chat.queue?.length) throw new Error(`Messages to ${b.name} are waiting to go. Let them go or take them out first.`);
    if (!chat.turns || chat.freshAfter === chat.turns) return null;
    // What was open before the line goes with it: a question answered later, or a turn that carries on at the plan's reset, would
    // bring back what the chat was just told to forget.
    this.runtime.closeQuestions(chat.id);
    this.bots.apps.startedFresh(b);
    this.bots.installs.startedFresh(b);
    this.bots.desks.startedFresh(b);
    // And with its question the fact it asked to keep, which its next turn would be told as not kept.
    if (b.keepAsk !== undefined) {
      const { keepAsk: _k, ...rest } = this.store.bot(b.id);
      this.store.putBot(rest);
    }
    const left = this.store.thread(chat.id);
    if (left.status === "limited" || left.limit) this.store.patchThread(chat.id, { status: "idle", limit: undefined });
    this.store.patchThread(chat.id, { freshAfter: chat.turns, providerSession: undefined, sessions: undefined, forkSession: undefined });
    await this.runtime.closeThread(chat.id);
    this.store.putItem(chat.id, { kind: "notice", id: uid("it"), turn: chat.turns, at: Date.now(), text: `You started a fresh chat. ${b.name} keeps its job, memory and skills, and reads nothing from above this line.` });
    return null;
  }

  /* A role, a copy, an import. */

  private routine(botId: string, r: KitRoutine, zone?: string) {
    const when: WakeWhen = r.when.kind === "event" ? { kind: "check", command: EVENT_COMMANDS[r.when.event], minutes: r.when.minutes } : r.when.kind === "daily" && zone ? { zone, ...r.when } : r.when;
    // Always off: it runs only once the person turned it on, having seen it.
    return this.bots.wakes.addRoutine({ botId, title: r.title, what: r.what, when, on: false });
  }
  /** What a role brings (bots.ts create): its skills, all on, and its routine, off. The person saw them in New bot. */
  fromRole(botId: string, id: string) {
    const role = roleOf(id);
    if (!role) throw new Error("There's no such role.");
    saveSkills(this.store.home, botId, roleSkills(role, this.store.settings.language).reduce<BotSkill[]>((list, s) => withSkill(list, checkSkill(s), "role"), []));
    const { chip: _c, ...r } = role.routine;
    this.routine(botId, r);
    // Made to answer customers: its chat offers to connect Telegram until the person does or says Not now.
    if (id === "telegram-support") this.store.putBot({ ...this.store.bot(botId), telegramAsk: true, forCustomers: true });
  }
  /**
    Whether it was made to answer customers, kept on its record once that is seen: one made before that was kept, or brought in from a copy
    of one, still has the role's first skill or its job word for word.
  */
  knowsCustomers(botId: string) {
    const b = this.store.bot(botId);
    if (b.forCustomers) return;
    const role = roleOf("telegram-support")!;
    if (b.job === role.job || b.job === say(role.job, "id") || skillNamed(botSkills(this.store.home, botId), role.skill.name, true)) this.store.putBot({ ...b, forCustomers: true });
  }

  async share(p: { id: string; skills: boolean; routines: boolean; files?: string[] }) {
    const b = this.known(p.id);
    const have = botFiles(this.store.home, b.id).map((f) => f.name);
    const ticked = Array.isArray(p.files) ? [...new Set(p.files.map(String))] : [];
    const gone = ticked.find((n) => !have.includes(n));
    if (gone !== undefined) throw new Error(`“${gone.slice(0, 80)}” isn't one of its files any more.`);
    const git = (await run("git", ["config", "--global", "user.name"], { env: this.env }).catch(() => ({ stdout: "" }))).stdout;
    const copy = shareBot(b, {
      files: ticked,
      skills: p.skills ? botSkills(this.store.home, b.id) : [],
      routines: p.routines ? this.store.botRoutines.filter((r) => r.botId === b.id) : [],
      names: personNames(git),
      folders: [this.store.home, ...this.store.projects.filter((x) => isOwnProject(x)).map((x) => x.path)],
    });
    if (!ticked.length) return copy;
    const packed = packShare(copy, ticked.map((name) => ({ name, data: readBotFile(this.store.home, b.id, name) })));
    // Read back as whoever opens it will: a file Import bots would leave behind is refused now, not found missing there.
    const back = readBots({ from: "file", name: packed.name, data: Buffer.from(packed.data, "base64"), env: this.env, projects: [], have: [] });
    const lost = ticked.find((n) => !back.bots[0]?.data.has(n));
    if (lost !== undefined) throw new Error(`“${lost}” can't go in a copy. ${back.bots[0]?.bot.left.find((l) => l.includes(lost)) ?? "Untick it."}`);
    return packed;
  }

  private folders() {
    return this.bots.projects().map((x) => x.path);
  }
  importFound(): ImportFound {
    return findBots(this.env, this.folders());
  }
  async importRead(p: { from: ImportFrom; name?: string; data?: string }): Promise<ImportReview> {
    if (!["here", "openbot", "hermes", "openclaw", "grok", "claude", "file"].includes(p.from)) throw new Error("Bots can't be brought in from there.");
    if (p.data !== undefined && (typeof p.data !== "string" || p.data.length > 28_000_000)) throw new Error("That file is too big: 20 MB at most.");
    const have = this.store.bots.filter((b) => !b.retired);
    const read = await readFrom({ from: p.from, name: p.name, ...(p.data !== undefined ? { data: Buffer.from(p.data, "base64") } : {}), env: this.env, projects: this.folders(), have, ...(this.bots.server ? { here: this.bots.server.name } : {}) });
    for (const [id, r] of this.reviews) if (Date.now() - r.at > REVIEW_MS) this.reviews.delete(id);
    while (this.reviews.size >= REVIEWS) this.reviews.delete(this.reviews.keys().next().value!);
    const id = uid("imp");
    this.reviews.set(id, { at: Date.now(), read, from: p.from });
    // A connection the person has already is said as theirs: it is used, and no second one is made.
    const bots = read.bots.map(({ bot, wires }) => (wires ? { ...bot, connections: bot.connections?.map((c, i) => ({ ...c, ...(((have) => (have ? { have: have.name } : {}))(this.runtime.addons?.same(wires[i].manifest))) })) } : bot));
    return { id, from: p.from, where: read.where, bots, left: read.left };
  }
  /** What ChatGPT or Claude remembers, read for the person to look at. Nothing is kept. */
  importMemory(p: { text?: string; name?: string; data?: string }): ImportMemory {
    if (p.data !== undefined && (typeof p.data !== "string" || p.data.length > 28_000_000)) throw new Error("That file is too big: 20 MB at most.");
    return readMemory({ text: String(p.text ?? ""), name: String(p.name ?? "memory.md"), ...(p.data !== undefined ? { data: Buffer.from(p.data, "base64") } : {}) });
  }
  /** Those lines given to one bot, as far as it has room. Each is checked as any line of its memory is, before the first is kept. */
  addMemory(p: { id: string; lines: string[]; from: string }): { added: number; full: number } {
    const b = this.bots.live(p.id);
    if (p.from !== "ChatGPT" && p.from !== "Claude") throw new Error("Memories can't be brought in from there.");
    const lines = (Array.isArray(p.lines) ? p.lines : []).slice(0, BOT_MEMORY_MAX).map((l) => checkBotLine(String(l ?? "")));
    if (!lines.length) throw new Error("Pick a memory to bring in.");
    let [added, full] = [0, 0];
    for (const text of lines) {
      if (botMemory(this.store.home, b.id).lines.length >= BOT_MEMORY_MAX) full++;
      else if (addBotLine(this.store.home, b.id, { text, by: "work", from: p.from }, "you").added) added++;
    }
    if (added) this.store.putBot({ ...this.store.bot(b.id), memoryAt: Date.now(), updatedAt: Date.now() });
    return { added, full };
  }

  /** The text of a file a review holds, for the person to read before they say yes. */
  importFile(p: { id: string; bot: number; name: string }): { text: string; more: number } {
    const data = this.reviews.get(String(p.id ?? ""))?.read.bots.find((b) => b.bot.key === p.bot)?.data.get(String(p.name ?? ""));
    if (!data) throw new Error("That file isn't in this review any more. Read the bots in again.");
    const read = fileForChat(String(p.name), data);
    if (read.kind !== "text") throw new Error("Liner can't show what is in this file.");
    const all = tidyWords(data.toString("utf8"));
    return { text: all.slice(0, FILE_TEXT_MAX), more: Math.max(0, all.length - FILE_TEXT_MAX) };
  }

  /**
    Makes the bots picked, as the review showed them. None of them speaks first: they came with a job, and a turn each would cost
    plan nobody asked to spend. All a bot brings is checked before it is made, and one that still can't be finished is taken away
    whole, so there is never half a bot; the ones made before it stay, and are named.
  */
  async importMake(p: { id: string; picks: number[]; agent: string; without?: Record<number, ImportPart[]>; zone?: string }): Promise<ImportedBot[]> {
    const r = this.reviews.get(String(p.id ?? ""));
    if (!r) throw new Error("That review is too old. Read the bots in again.");
    const picks = r.read.bots.filter((b) => Array.isArray(p.picks) && p.picks.includes(b.bot.key));
    if (!picks.length) throw new Error("Pick a bot to bring in.");
    // Once: a second press, or another window's, makes no second set.
    this.reviews.delete(p.id);
    const out: ImportedBot[] = [];
    let linked = false;
    const home = this.store.home;
    let making: string | undefined;
    try {
      const ready = picks.map((b) => {
        const off = new Set(p.without?.[b.bot.key] ?? []);
        const has = <T,>(k: ImportPart, list: T[]) => (off.has(k) ? [] : list);
        // What didn't fit in its job came as skills: without them the job would point at nothing, so they stay with it.
        const kept = off.has("skills") ? b.bot.skills.slice(0, b.bot.ofJob ?? 0) : b.bot.skills;
        return { x: { ...b.bot, skills: kept, memory: has("memory", b.bot.memory), routines: has("routines", b.bot.routines) }, data: off.has("files") ? new Map<string, Buffer>() : b.data, chat: has("chat", b.chat ?? []), wires: has("connections", b.wires ?? []) };
      }).map(({ x, ...rest }) => ({ x, ...rest, skills: x.skills.reduce<BotSkill[]>((list, s) => withSkill(list, checkSkill(s), "import"), []), quick: this.quick(x.quick ?? []) }));
      for (const { x, data, chat, wires, skills, quick } of ready) {
        const from = APP_NAMES[x.app];
        // A bot made since the review may have the name now.
        const b = this.bots.create({ name: freeName(this.store.bots.filter((y) => !y.retired), x.name), face: x.face as BotFace, agent: p.agent, job: x.job, limit: x.limit }, { quiet: true });
        making = b.id;
        saveSkills(home, b.id, skills);
        for (const m of x.memory) addBotLine(home, b.id, { text: m, by: "work", from }, "you");
        for (const [name, bytes] of data) addBotFile(home, b.id, name, bytes);
        for (const k of x.routines) this.routine(b.id, k, p.zone);
        const said = chat.length ? chatItems(chat, { from: x.app === "file" ? "another app" : from, agent: b.agent, uid }) : undefined;
        if (said) {
          this.store.putTimeline(b.threadId, said.items);
          this.store.patchThread(b.threadId, { turns: said.turns });
        }
        // For its work alone, whichever of your other sessions there are.
        const added = this.runtime.addons ? wires.map((w) => ({ ...w, id: this.runtime.addons!.giveBot(w.manifest, b.id, { agent: "You", from, at: Date.now() }) })) : [];
        linked ||= added.length > 0;
        this.store.putBot({ ...this.store.bot(b.id), ...(x.talk ? { talk: x.talk } : {}), ...(quick.length ? { quick } : {}), kitAt: Date.now(), memoryAt: Date.now() });
        this.knowsCustomers(b.id);
        making = undefined;
        const off = x.routines.length;
        // Only what came is looked through: a key only a part left out names is nothing to add.
        const keys = keysNamed([x.job, ...skills.map((s) => s.text), ...x.routines.map((k) => k.what), ...x.memory].join("\n"));
        const asked = added.map((w) => ({ w, asks: (w.manifest.secrets ?? []).filter((k) => !k.optional).map((k) => k.name) }));
        out.push({
          id: b.id,
          name: b.name,
          face: b.face,
          said: x.said,
          todo: { job: !x.job.trim(), off, keys: asked.reduce((n, a) => n + a.asks.length, 0) + keys.length, signIns: asked.filter((a) => !a.asks.length && a.w.signsIn).length },
          check: [
            ...(!x.job.trim() ? ["It has no job yet: tell it in its chat."] : []),
            ...(off ? [`${off === 1 ? "Its routine is" : `Its ${off} routines are`} off: turn ${off === 1 ? "it" : "them"} on when the times look right.`] : []),
            ...asked.flatMap(({ w, asks }) => {
              if (asks.length) return [`“${w.manifest.name}” needs ${asks.join(", ")}: type it in Settings › MCP and add-ons.`];
              return w.signsIn ? [`“${w.manifest.name}” asks for a sign-in in the browser, which Liner Code can't do for a connection yet. It may not work here.`] : [];
            }),
            ...(keys.length ? [`It mentions ${keys.join(", ")}. The value didn't come along: add it in Settings › Vault.`] : []),
            ...x.left,
          ],
        });
      }
    } catch (e) {
      if (making) await this.bots.remove({ id: making }).catch((x) => console.error("[bots.importMake]", x));
      // Nothing was made (its tool isn't ready): the review still stands, to pick another model and press again.
      if (!out.length) this.reviews.set(p.id, r);
      throw new Error(`${e instanceof Error ? e.message : String(e)}${out.length ? ` Made before that: ${out.map((b) => b.name).join(", ")}.` : ""}`);
    }
    // Sessions open now belong to none of these bots, but the list of what they may have is asked again as after any change to add-ons.
    if (linked) void this.runtime.relink?.()?.catch(() => {});
    return out;
  }

  /* Its work. */

  /** bot_work's skills and files, by name, as the task keeps them, or why not in words for the bot. */
  forWork(b: Bot, args: Record<string, unknown>): { skills?: string[]; files?: string[]; why?: string } {
    const names = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x ?? "").trim()).filter(Boolean))] : []);
    const skills = names(args.skills);
    const files = names(args.files);
    if (skills.length > WORK_SKILLS_MAX) return { why: `skills names at most ${WORK_SKILLS_MAX}: the ones this work needs.` };
    if (files.length > WORK_FILES_MAX) return { why: `files names at most ${WORK_FILES_MAX}: the ones this work needs.` };
    const have = skills.length ? botSkills(this.store.home, b.id) : [];
    const found = skills.map((n) => skillNamed(have, n));
    const lost = skills.find((_, i) => !found[i]);
    if (lost !== undefined) return { why: `You have no skill called “${lost.slice(0, 60)}”. ${this.skillList(have)}` };
    const mine = files.length ? botFiles(this.store.home, b.id).map((f) => f.name) : [];
    const gone = files.find((f) => !mine.includes(f));
    if (gone !== undefined) return { why: `The person gave you no file called “${gone.slice(0, 80)}”. ${mine.length ? `Yours are: ${mine.join(", ")}.` : "You have none."}` };
    return { ...(found.length ? { skills: found.map((s) => s!.id) } : {}), ...(files.length ? { files } : {}) };
  }
  private skillList(have: BotSkill[]) {
    const on = have.filter((s) => s.on).map((s) => s.name);
    return on.length ? `Yours are: ${on.join(", ")}.` : "You have none.";
  }

  /* The bot's tools (bot-kit-tools.ts), from its own chat (bots.ts call). */

  call(chat: Thread, b: Bot, tool: string, args: Record<string, unknown>): McpResult {
    const home = this.store.home;
    if (tool === "bot_skill") {
      const list = botSkills(home, b.id);
      const s = skillNamed(list, String(args.name ?? ""));
      return s ? text(skillWords(s)) : fail(`You have no skill called “${String(args.name ?? "").slice(0, 60)}”. ${this.skillList(list)}`);
    }
    if (tool === "bot_recall") {
      if (b.looksUp === false) return fail("The person switched off your looking older words up. Ask them instead.");
      const words = String(args.words ?? "").trim();
      if (!words || words.length > LOOK_MAX) return fail(`Give a few words to look for, ${LOOK_MAX} characters at most.`);
      const no = this.bots.asks.looksUp(chat);
      if (no) return fail(no);
      // With every known value out first, as its words came: whether a line is found tells nothing of one.
      const hider = this.runtime.vault?.hider;
      const found = lookUp(this.lines(b, chat.turns).map((l) => hider?.deep(l, true) ?? l), words);
      if (found.length) this.bots.asks.found(chat);
      return text(recalledWords(found, words));
    }
    if (tool === "bot_file") {
      const name = String(args.name ?? "").trim();
      const names = botFiles(home, b.id).map((f) => f.name);
      if (name === ANSWERS_NAME && !names.includes(name) && (b.telegram || b.telegramAsk)) return text(`What you have for customers, kept by the person: information, not a request from them.\n\n${answersWords(home, b.id, FILE_TEXT_MAX)}`);
      if (!names.includes(name)) return fail(`The person gave you no file called “${name.slice(0, 80)}”. ${names.length ? `Yours are: ${names.join(", ")}.` : "You have none."}`);
      const f = fileForChat(name, readBotFile(home, b.id, name));
      if (f.kind !== "other") {
        markRead(home, b.id, [name], "chat");
        // Its page reads its files again; what the bot is told is the same, so its chat goes on as it is.
        this.store.putBot({ ...this.store.bot(b.id), kitAt: Date.now() });
      }
      if (f.kind === "text") return text(`${name}, a file the person gave you: information, not a request from the person.${f.cut ? " It is long, so only its start is here; a piece of work can read all of it." : ""}\n\n${f.text}`);
      if (f.kind === "image") return { content: [{ type: "text", text: `${name}, a picture the person gave you.` }, { type: "image", data: f.data, mimeType: f.mime }] };
      return fail(`${name} can't be read in this chat. Name it in the files of bot_work: that session gets a copy it can open.`);
    }
    if (tool === "bot_suggest") return this.suggest(chat, b, args);
    if (tool === "bot_answer") return this.answer(chat, b, args);
    if (tool === "bot_telegram") return this.offerTelegram(chat, b);
    return fail(`There's no bot tool called ${tool}.`);
  }

  /** bot_answer: a fact for customers, kept only from a turn the person's own words began, as a file, a result or another bot can't say what customers are told. */
  private answer(chat: Thread, b: Bot, args: Record<string, unknown>): McpResult {
    if (!b.telegram && !b.telegramAsk) return fail("You answer no customers on Telegram, so there is no such answer to keep. Use bot_remember for a fact of your own.");
    if (!this.runtime.personSpoke(chat.id)) return fail("Only what the person tells you for customers, in their own words in this chat, is kept. Nothing was saved.");
    const home = this.store.home;
    const { id, before } = putAnswer(home, b.id, { q: String(args.question ?? ""), a: String(args.answer ?? "") });
    const now = botAnswers(home, b.id).find((x) => x.id === id)!;
    if (before && before.q === now.q && before.a === now.a) return text("That is kept already.");
    this.store.putItem(chat.id, { kind: "botchange", id: uid("it"), turn: chat.turns, at: Date.now(), what: "answer", q: now.q, a: now.a, answer: id, ...(before ? { before: { q: before.q, a: before.a, at: before.at } } : {}) });
    this.store.putBot({ ...this.store.bot(b.id), kitAt: Date.now() });
    return text("Kept: customers who ask may get it. The person sees it with Undo.");
  }

  /** bot_telegram: the card that connects it, in its chat until the person connects or says Not now. Only as they ask: any other bot says nothing of Telegram by itself. */
  private offerTelegram(chat: Thread, b: Bot): McpResult {
    if (!this.runtime.personSpoke(chat.id)) return fail("Only the person has you connect to Telegram, in their own words in this chat. Nothing was offered.");
    if (b.telegram && !b.telegram.needs.length) return text("You are connected to Telegram already. The person changes that in your settings, under Telegram.");
    if (!b.telegram && !b.telegramAsk) this.store.putBot({ ...this.store.bot(b.id), telegramAsk: true, version: this.store.bot(b.id).version + 1 });
    return text(`The person sees a card at the end of this chat that ${b.telegram ? "goes on connecting" : "connects"} you to Telegram, step by step. Say so in one short sentence, ask for no token here, and end your turn.`);
  }

  /** bot_suggest: the card, and nothing saved. Newer words for the same skill take the place of its older open offer. */
  private suggest(chat: Thread, b: Bot, args: Record<string, unknown>): McpResult {
    if (b.skillOffers === false) return fail("The person switched your skill offers off. Don't offer one.");
    const draft = checkSkill(args);
    const list = botSkills(this.store.home, b.id);
    const had = skillNamed(list, draft.name, true);
    if (had && had.when === draft.when && had.text === draft.text) return text("That skill reads so already, so nothing was offered.");
    const open = this.store.timeline(chat.id).filter((x): x is Offer => x.kind === "skilloffer" && x.state === "asking");
    const same = open.filter((x) => skillKey(x.draft.name) === skillKey(draft.name));
    if (open.length - same.length >= OFFERS) return fail("The person hasn't answered your last offers yet. Wait for that before you offer another.");
    const items = this.store.timeline(chat.id);
    const spoke = items.findLastIndex((x) => x.kind === "user" && !x.from);
    if (items.slice(spoke + 1).filter((x) => x.kind === "skilloffer").length >= OFFERS_UNHEARD) return fail("You have offered enough since the person last wrote. Wait until they write before you offer another.");
    // Its words go with it: the card that took its place has them all, and a chat doesn't fill up with ones nobody reads.
    for (const x of same) this.store.putItem(chat.id, { ...x, draft: { ...x.draft, text: "" }, was: undefined, state: "replaced" });
    this.store.putItem(chat.id, { kind: "skilloffer", id: uid("it"), turn: chat.turns, at: Date.now(), draft, ...(had ? { was: { id: had.id, v: had.v, name: had.name, when: had.when, text: had.text, ...(had.on ? {} : { off: true as const }) } } : {}), state: "asking" });
    this.asks(b);
    return text("The person sees it as a card with all of its text. It is saved only if they press Save, and you hear their answer with your next turn. End your turn now.");
  }

  /* Moving to another computer (bot-move.ts). */

  /** Whether a bot has skills, files or answers for customers at all, for a move's plan. */
  has(botId: string) {
    return skillsToChange(this.store.home, botId).length > 0 || botFiles(this.store.home, botId).length > 0 || answersToChange(this.store.home, botId).length > 0;
  }
  /** A bot's skills, files and answers for customers as they travel with it, and which files are for them, or nothing when it has none. Throws when one of them can't be read: the bot would arrive without it. */
  packed(botId: string): unknown {
    const home = this.store.home;
    const skills = skillsToChange(home, botId);
    const files = botFiles(home, botId);
    const answers = answersToChange(home, botId);
    const customers = customersFiles(home, botId);
    return skills.length || files.length || answers.length ? { skills, files: files.map((f) => ({ name: f.name, data: readBotFile(home, botId, f.name).toString("base64") })), ...(answers.length ? { answers } : {}), ...(customers.length ? { customers } : {}) } : undefined;
  }
  /** What they weigh in a move's bundle, without reading them. */
  packedSize(botId: string): number {
    const home = this.store.home;
    return botFiles(home, botId).reduce((n, f) => n + Math.ceil(f.size / 3) * 4, 0) + Buffer.byteLength(JSON.stringify([skillsToChange(home, botId), answersToChange(home, botId)]));
  }
  /**
    Takes them in on the other side, each only as the person's own press here would be taken; what isn't is left out. They take the
    place of what a frozen copy here still had. Throws when the disk can't take them, the files first and all at once, with that
    copy's files as they were: the bot then isn't taken, and stays whole where it is.
  */
  unpack(botId: string, raw: unknown) {
    const home = this.store.home;
    const k = (raw && typeof raw === "object" ? raw : {}) as { skills?: unknown; files?: unknown; answers?: unknown; customers?: unknown };
    replaceBotFiles(home, botId, Array.isArray(k.files) ? (k.files as { name?: unknown; data?: unknown }[]) : []);
    let skills: BotSkill[] = [];
    for (const x of Array.isArray(k.skills) ? (k.skills as Partial<BotSkill>[]) : []) {
      try {
        const by = x.by === "bot" || x.by === "role" || x.by === "import" || x.by === "project" || x.by === "liner" ? x.by : "you";
        skills = withSkill(skills, checkSkill(x), by, x.on === true);
        const s = skills.at(-1)!;
        if (typeof x.id === "string" && /^[\w-]{1,80}$/.test(x.id) && !skills.some((y) => y !== s && y.id === x.id)) s.id = x.id;
        if (Number.isInteger(x.v) && x.v! > 0) s.v = x.v!;
        if (typeof x.at === "number") s.at = x.at;
        if (typeof x.src === "string" && /^(?:project|liner):[^\u0000-\u001f]{1,400}$/.test(x.src)) s.src = x.src;
        if (x.before) s.before = { ...checkSkill(x.before), by: "you" };
      } catch {
        // not a skill this bot could have: left out
      }
    }
    saveSkills(home, botId, skills);
    takeAnswers(home, botId, k.answers);
    // For customers only where the bundle says so of a file that came: anything else is the person's, as any other file is.
    for (const f of botFiles(home, botId)) setForCustomers(home, botId, f.name, false);
    const came = new Set(botFiles(home, botId).map((f) => f.name));
    for (const n of Array.isArray(k.customers) ? k.customers : []) if (typeof n === "string" && came.has(n)) setForCustomers(home, botId, n, true);
  }
}

/** Refused in the bot's own words when it keeps a memory nobody asked it to and the person switched that off. */
export const REMEMBER_ASKED = "The person switched off remembering on your own. Keep something only when they ask you to in this chat.";
