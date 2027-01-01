/*
  The person's main bot, and what a bot's sessions run on (contracts/src/bots.ts, contracts/src/bot-models.ts): the parts of
  the bots (bots.ts) that only the person decides.

  The main bot is one at most, and only the person's press makes one. It makes other bots when the person asks for them (bot_make):
  what it wrote for each is kept on a card in its chat, which asks which model they should think with, and nothing is made before the
  person says (pickModel). Where their own words of that turn named the model there is nothing to ask, and it is made at once. One
  that fits a ready-made role (contracts/src/bot-roles.ts) starts from it, with the job, skills and routine New bot would give it.
  Each new bot says hello in its own chat, as one from New bot does, and the maker has one short turn that says it is done (tell);
  where that can't start it hears of it with its next one (noteFor). Cards from before, whose Make made what a bot suggested, are
  still answered (answer).

  A piece of work whose model needs the person's yes (BotTask.ask) waits in the line, and nothing starts it before
  bots.answerModel: not the line moving, not a restart, not the bot asking again under the same name.
*/
import type { Bot, BotDraft, BotFace, BotPick, BotTask, Item, ModelInfo, ProviderId, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { alwaysOffered, asksOf, BOT_DRAFTS_MAX, BOT_JOB_MAX, BOT_NAME_MAX, BOT_NAME_TAKEN, BOT_ROLES, BOT_SHAPES, BOT_TINTS, botNamed, botNameOf, checkPick, endpointKey, endpointRef, familyOf, isEndpoint, isOwnProject, MAIN_NAME, mainBot, maySuggest, ownPick, pickReady, pickWords, roleOf, runsBots, samePlan, sameTool, splitModel, strongerThan, strongPick, toolWord, usualPick } from "../../contracts/src/index.ts";
import { begun } from "./again.ts";
import type { McpResult } from "./agent-tools.ts";
import type { Bots, BotsRuntime } from "./bots.ts";
import { INFO_ONLY, madePrompt } from "./bot-words.ts";
import { say } from "./say.ts";
import { uid, type Store } from "./store.ts";

/** What a main bot looks after until the person gives it another job. */
export const MAIN_JOB = "Helps with anything: answers, starts sessions in the projects, says what came of them, and suggests a teammate when a job keeps coming back.";
/** The main bot's face: black and white, a circle. */
export const MAIN_FACE: BotFace = { shape: "round", tint: "ink" };

/** How many models a bot is told of when it names one that isn't there. */
const NAMES_MAX = 40;

type Proposal = Extract<Item, { kind: "botproposal" }>;
type Making = Extract<Item, { kind: "botmake" }>;
export type Standing = { own: string; all: string };
const text = (t: string): McpResult => ({ content: [{ type: "text", text: t }] });
const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });

/** The key you added that a tool can run on in place of its sign-in: its maker's, or an endpoint's own. */
const keyOf = (id: ProviderId, keys?: ReadonlyMap<string, string>) => keys?.get(isEndpoint(id) ? endpointKey(id.slice(id.indexOf(".") + 1)) : ({ claude: "anthropic", codex: "openai" }[familyOf(id) as string] ?? ""));
/** Whether a tool asks for a sign-in, with no key standing in for it: a turn there would only fail. OpenCode doesn't say. */
export const signedOut = (p: ProviderInfo | undefined, keys?: ReadonlyMap<string, string>) => p?.signedIn === false && !keyOf(p.id, keys);

/** The words and numbers of a text, so that a model's name reads the same however it is written: "GPT-5.5" is "gpt 5.5". A "don't" is read as the "not" in it. */
const wordsIn = (s: string): string[] => s.toLowerCase().replace(/n['’]t(?!\p{L})/gu, " not").match(/\p{L}+|\d+(?:\.\d+)*/gu) ?? [];
const isNumber = (w: string) => /^\d/.test(w);
/** Words of models' names that say whose they are, never which. */
const MAKERS = new Set(["claude", "gpt", "openai", "anthropic", "google"]);
/** And those that say what size or kind one is, which a message about anything may hold: one of these alone names no model. */
const KINDS = new Set(["pro", "mini", "max", "nano", "lite", "flash", "fast", "turbo", "preview", "latest", "default", "auto", "chat", "code", "codex", "coder", "plus", "ultra", "high", "medium", "low", "free", "large", "small", "thinking", "instruct", "vision", "beta", "context"]);
/** Words that say no to what comes right after them ("not haiku", "instead of haiku", "jangan pakai haiku"), and how near after them that is. */
const NOES = new Set(["not", "no", "never", "dont", "without", "except", "instead", "than", "but", "bukan", "jangan", "tanpa", "selain", "kecuali", "tidak", "nggak", "ngga", "gak", "ga"]);
const NO_REACH = 3;
/** Where `some` stands in `all`, word for word. */
const placesOf = (all: string[], some: string[]) => (some.length ? all.flatMap((_, i) => (some.every((w, j) => all[i + j] === w) ? [i] : [])) : []);
const holds = (all: string[], some: string[]) => placesOf(all, some).length > 0;

/**
  Whether the person's words name this model, so there is no need to ask them: its whole name or id, or the words that are its own
  ("haiku", "gemini flash") next to each other, with no other version at them. `all`: its tool's models. Never where a no stands before
  it, where they name another of those as well, or where the word fits two of them: then they are asked, which costs them one press,
  while a model they never meant would cost them plan.
*/
export function modelSaid(words: string, model: Pick<ModelInfo, "id" | "label" | "legacy">, all: readonly Pick<ModelInfo, "id" | "label" | "legacy">[]): boolean {
  const said = wordsIn(words);
  const parts = (m: { id: string; label: string }) => {
    const label = wordsIn(m.label);
    return { label, own: label.filter((w) => !isNumber(w) && w.length > 2 && !MAKERS.has(w)), ids: [m.id, m.id.slice(m.id.lastIndexOf("/") + 1)].map(wordsIn) };
  };
  /** Where its own words begin, each right after the one before but for a number or a letter of its version (K2, V3). "opus 4.8" is no word for Opus 5.5, "opus 5" may be. */
  const byWord = (label: string[], own: string[]) =>
    placesOf(said, own.slice(0, 1)).filter((from) => {
      const version = label.filter(isNumber).join(".");
      const other = (w: string) => Boolean(version) && version !== w && !version.startsWith(`${w}.`);
      let at = from;
      for (const w of [...own.slice(1), undefined]) {
        for (at++; said[at] !== undefined && said[at] !== w && (isNumber(said[at]) || said[at].length === 1); at++) if (isNumber(said[at]) && other(said[at])) return false;
        if (w !== undefined && said[at] !== w) return false;
      }
      return true;
    });
  const how = (m: { id: string; label: string }): { how: "whole" | "word"; at: number[] } | undefined => {
    const { label, own, ids } = parts(m);
    const tells = own.some((w) => !KINDS.has(w));
    const whole = tells || label.some(isNumber) ? [label, ...ids].flatMap((name) => placesOf(said, name)) : [];
    const word = tells ? byWord(label, own) : [];
    return whole.length ? { how: "whole", at: [...whole, ...word] } : word.length ? { how: "word", at: word } : undefined;
  };
  const mine = how(model);
  if (!mine || mine.at.some((i) => said.slice(Math.max(0, i - NO_REACH), i).some((w) => NOES.has(w)))) return false;
  const me = parts(model);
  return !all.some((m) => {
    const its = m.id === model.id ? undefined : how(m)?.how;
    if (!its || (m.legacy && its === "word")) return false;
    const other = parts(m);
    if (mine.how === "whole") return its === "whole" ? !holds(me.label, other.label) : other.own.some((w) => !me.own.includes(w));
    // A longer name of the same model (one with more context, say) is the same word's.
    return its === "whole" || !me.label.every((w, i) => other.label[i] === w);
  });
}

export class BotMain {
  private bots: Bots;
  private store: Store;
  private runtime: BotsRuntime;

  constructor(bots: Bots, store: Store, runtime: BotsRuntime) {
    this.bots = bots;
    this.store = store;
    this.runtime = runtime;
  }

  /** The tool of a bare model, as the runtime last found it. */
  private toolOf(agent: string) {
    const id = /^@([\w.-]+):/.exec(endpointRef(agent))?.[1];
    return this.runtime.providerInfo.find((p) => p.id === id) as ProviderInfo | undefined;
  }
  private get providers() {
    return this.runtime.providerInfo as ProviderInfo[];
  }
  /** Whether a turn on this model can't start as its tool isn't signed in. */
  signedOut(agent: string) {
    return signedOut(this.toolOf(agent), this.runtime.keys);
  }
  /** Whether a turn on this model can start now: its tool was found here, can run a bot, and asks for no sign-in. */
  ready(agent: string) {
    return pickReady({ agent }, this.providers) && !this.signedOut(agent);
  }
  /**
    How a model stands here, only ever compared. `own`: what the person changes, another model, a key or a sign-in. `all`: with it whatever
    else could make a turn that failed go well, an update or a model its tool lists now, which one look can say and the next not.
  */
  standing(agent: string): Standing {
    const p = this.toolOf(agent);
    const own = JSON.stringify([agent, p?.signedIn === false, p && keyOf(p.id, this.runtime.keys)]);
    return { own, all: JSON.stringify([own, p?.available, p?.version, p?.signedIn, p?.models?.some((m) => agent === `@${p.id}:${m.id}`)]) };
  }

  /* The main bot. */

  /** What a main bot starts as: refused while there is one, and while its tool isn't signed in, before anything is made. */
  first(agent: string): Pick<Bot, "main" | "unnamed" | "name" | "job"> {
    const had = mainBot(this.store.bots);
    if (had) throw new Error(`${had.name} is your main bot already.`);
    if (this.signedOut(agent)) throw new Error("That tool isn't signed in yet. Sign in first, then wake it up.");
    let name = MAIN_NAME;
    for (let n = 2; botNamed(this.store.bots, name); n++) name = `${MAIN_NAME} ${n}`;
    return { main: true, unnamed: true, name, job: MAIN_JOB };
  }

  /** bots.makeMain: this bot becomes the main one (or none is, with `on` false). A new version of it, as its tools change. */
  make(p: { id: string; on?: boolean }): Bot {
    const b = this.bots.live(p.id);
    const on = p.on !== false;
    if (Boolean(b.main) === on) return b;
    const was = on ? this.store.bots.find((x) => x.main && !x.retired && x.id !== b.id) : undefined;
    if (was) this.store.putBot(plain(was));
    return this.store.putBot(on ? { ...b, main: true, ...(b.face.tint === "ink" ? {} : { tintBefore: b.face.tint }), face: { ...b.face, tint: "ink" }, version: b.version + 1, updatedAt: Date.now() } : plain(b));
  }

  /** The main bot's face stays black and white: only its shape is taken from a new one, and a new colour waits for when it is main no more. */
  face(b: Bot, face: BotFace): Partial<Bot> {
    return b.main ? { face: { ...face, tint: "ink" }, ...(face.tint === "ink" ? {} : { tintBefore: face.tint }) } : { face };
  }

  /** Two engines can each have a main bot: one that comes from the other computer is main here only while there is none. */
  arrived(id: string) {
    const b = this.store.bots.find((x) => x.id === id);
    if (b?.main && this.store.bots.some((x) => x.main && !x.retired && x.id !== id)) this.store.putBot(plain(b));
  }

  /* Its tools. */

  async call(chat: Thread, b: Bot, tool: string, args: Record<string, unknown>): Promise<McpResult> {
    if (tool === "bot_make" ? !maySuggest(b) : !b.main) return fail(b.main ? "The person switched off your making new bots, so nothing was made. Say in words which bot would help: they can make it with New bot." : tool === "bot_make" ? "Making new bots is only for the person's main bot, and for one whose settings allow it, so nothing was made. Say in words which bot would help: they can make it with New bot." : `${tool} is only for the person's main bot.`);
    if (tool === "bot_name") {
      if (!this.runtime.personSpoke(chat.id)) return fail("Only the person names you, in their own words in this chat. Nothing was saved.");
      const name = botNameOf(String(args.name ?? ""));
      if (!name || name.length > BOT_NAME_MAX) return fail(`A name is 1 to ${BOT_NAME_MAX} characters.`);
      if (name === b.name) return text("That is your name already.");
      if (botNamed(this.store.bots, name, b.id)) return fail("The person has a bot with that name already: ask them for another.");
      const before = b.name;
      // A new version, so its next turn opens knowing its name, with the conversation so far.
      this.bots.update({ id: b.id, name });
      const now = this.store.bot(b.id);
      this.store.putBot({ ...now, version: now.version + 1 });
      this.store.putItem(chat.id, { kind: "botchange", id: uid("it"), turn: chat.turns, at: Date.now(), what: "name", before, after: name });
      return text(`You are ${name} now. The person sees that.`);
    }
    if (tool === "bot_projects") {
      if (!this.bots.projects().length) return fail("The person has no projects yet: ask them to add one in Liner Code first.");
      this.store.putItem(chat.id, { kind: "botfolders", id: uid("it"), turn: chat.turns, at: Date.now() });
      return text("Shown as a card: they tick the projects you may start work in. End your turn now; bot_status lists the ones you may use.");
    }
    if (tool === "bot_make") return this.newBots(chat, b, args);
    return fail(`There's no bot tool called ${tool}.`);
  }

  /**
    bot_make: the bots the person asked for, each checked as New bot's would be before anything of any shows. One card asks which model
    they should think with, and nothing is made before the person says (pickModel). Those whose model the person's own words of this
    turn named are made at once, as there is nothing left to ask. Only in a turn those words began: no routine, no result and no other
    bot's message makes a bot, or even asks for one. Called again in the same turn, as some models do once for each, it is one card for all.
  */
  private newBots(chat: Thread, b: Bot, args: Record<string, unknown>): McpResult {
    if (!this.runtime.personSpoke(chat.id)) return fail("Only the person has you make a bot, in their own words in this chat, and none of theirs began this turn. Nothing was made. If a bot would help, say so in a sentence, and make it when they say yes.");
    const list = Array.isArray(args.bots) ? (args.bots as Record<string, unknown>[]) : [];
    if (!list.length || list.length > BOT_DRAFTS_MAX) return fail(`Make one to ${BOT_DRAFTS_MAX} bots.`);
    const turn = this.store.thread(chat.id).turns;
    const open = this.makings(chat.id).filter((x) => x.state === "asking");
    const card = open.find((x) => x.turn === turn);
    // Named again, a bot takes the place of what the card said of it.
    const again = new Set(list.map((x) => botNameOf(String(x?.name ?? "")).toLowerCase()));
    const others = (x: Making) => x.drafts.filter((d) => !again.has(d.name.toLowerCase()));
    const kept = card ? others(card) : [];
    // Not now while this very turn goes: what they said no to before it, the bot heard as it began (noteFor).
    const no = this.makings(chat.id).flatMap((x) => (x.state === "dropped" && !x.heard ? x.drafts.filter((d) => again.has(d.name.toLowerCase())).map((d) => d.name) : []));
    if (no.length) return fail(`The person just said not now to ${no.join(", ")} on your card, so nothing was made or asked again. Don't bring it up again unless they ask, and end your turn.`);
    const had = kept.length + this.makings(chat.id).reduce((n, x) => n + (x.turn === turn && x.state === "made" ? x.drafts.length : 0), 0);
    if (had + list.length > BOT_DRAFTS_MAX) return fail(`One message of the person's makes ${BOT_DRAFTS_MAX} new bots at most, and ${had} of this one's ${had === 1 ? "is" : "are"} there already, so nothing more was made. Say so, and end your turn.`);
    const drafts: BotDraft[] = [];
    const named: string[] = [];
    for (const raw of list) {
      const x = raw && typeof raw === "object" ? raw : {};
      const name = botNameOf(String(x.name ?? ""));
      const own = String(x.about ?? x.job ?? "").trim();
      if (!name || name.length > BOT_NAME_MAX) return fail(`Each bot needs a name of 1 to ${BOT_NAME_MAX} characters.`);
      if (botNamed(this.store.bots, name) || drafts.some((d) => d.name.toLowerCase() === name.toLowerCase())) return fail(`The name “${name}” is taken: give each bot one of its own.`);
      const asked = String(x.role ?? "").trim().toLowerCase();
      const role = roleOf(asked);
      if (asked && asked !== "none" && !role) return fail(`There's no role “${asked.slice(0, 60)}”. Leave role out, or name one of: ${BOT_ROLES.map((r) => r.id).join(", ")}.`);
      const meant = asked ? undefined : this.roleMeant(name, own);
      if (meant) return fail(`Liner Code has a ready-made role for ${name}: ${meant.id} (${meant.line}). It brings a job, skills and a routine that a bot written from nothing doesn't have. Make it again with role "${meant.id}", and in about only what the person told you on top of it, or nothing. Only if the person wants something else than that role, give role "none".`);
      // The role's job as New bot fills it in, in the app's language; what the person said on top comes after it, never in its place.
      const base = role ? say(role.job, this.store.settings.language) : "";
      const job = [base, own].filter(Boolean).join("\n\n");
      if (role && job.length > BOT_JOB_MAX) return fail(`The ${role.id} role has a job of its own already: keep yours for ${name} to ${BOT_JOB_MAX - base.length - 2} characters, only what the person said on top of it, or leave it out: they can tell the new bot the rest in its chat.`);
      if (!job || job.length > BOT_JOB_MAX) return fail(`${name} needs an about, in up to ${BOT_JOB_MAX} characters: it is all the new bot is told of its job.`);
      const model = String(x.model ?? "").trim();
      const agent = this.modelNamed(model, b);
      if (!agent) return fail(`There's no model “${model.slice(0, 60)}” a bot can run on. Leave model out, or name one of: ${this.modelNames(b)}.`);
      if (model) named.push(name);
      drafts.push({ name, job, face: this.freeFace([...kept, ...drafts], role ? { shape: x.shape ?? role.face.shape, colour: x.colour ?? role.face.tint } : x), agent, ...(agent === b.agent && b.effort ? { effort: b.effort } : {}), limit: b.limit === "reads" || x.reads_only === true ? "reads" : (role?.limit ?? "shows"), ...(role ? { role: role.id } : {}) });
    }
    // What the bot says the person named is only its word: whether they did is read in theirs, and a model that couldn't start now is asked about too.
    const now = drafts.filter((d) => named.includes(d.name) && this.ready(d.agent) && this.personNamed(chat, b, d.agent, drafts.map((x) => x.agent)));
    const ask = drafts.filter((d) => !now.includes(d));
    const made = now.length ? this.makeAll(now, b) : [];
    for (const agent of new Set(now.map((d) => d.agent))) {
      const of = now.filter((d) => d.agent === agent);
      const pick: BotPick = { agent, ...(of[0].effort ? { effort: of[0].effort } : {}) };
      // Heard: this very answer tells the bot.
      this.store.putItem(chat.id, { kind: "botmake", id: uid("it"), turn, at: Date.now(), drafts: of, suggested: pick, state: "made", pick, made: made.filter((m) => of.some((d) => d.name === m.name)).map(({ id, name }) => ({ id, name })), heard: true });
    }
    const first = ask.find((d) => named.includes(d.name));
    const suggested: BotPick = first ? { agent: first.agent, ...(first.effort ? { effort: first.effort } : {}) } : (card?.suggested ?? ownPick(b));
    for (const x of open) {
      const left = others(x);
      // A card from an earlier message goes on asking for the bots this one doesn't name: "also a reviewer" takes nothing back.
      const drafts = x === card ? [...left, ...ask] : left;
      if (!drafts.length) this.store.putItem(chat.id, { ...x, state: "dropped", heard: true });
      // What it says changed: a press on it as it was makes nothing (pickModel).
      else if (x === card || drafts.length < x.drafts.length) this.store.putItem(chat.id, { ...x, drafts, ...(JSON.stringify(drafts) === JSON.stringify(x.drafts) ? {} : { rev: (x.rev ?? 0) + 1 }), ...(x === card ? { suggested } : {}) });
    }
    if (ask.length && !card) this.store.putItem(chat.id, { kind: "botmake", id: uid("it"), turn, at: Date.now(), drafts: ask, suggested, state: "asking" });
    this.asks(b.id);
    for (const m of made) this.bots.greets(m.id);
    const names = (some: { name: string }[]) => some.map((d) => d.name).join(", ");
    return text([
      made.length ? `${names(made)} ${made.length === 1 ? "is" : "are"} made, on ${[...new Set(now.map((d) => pickWords({ agent: d.agent }, this.providers)))].join(" and ")}, as the person said. ${made.length === 1 ? "It says" : "Each says"} hello in a chat of its own by itself.` : "",
      ask.length ? `The person now sees ${names(ask)} on a card that asks which model ${ask.length === 1 ? "it" : "they"} should think with. Nothing of ${ask.length === 1 ? "it" : "them"} is made before they pick; then it is made at once, and you hear so in a turn of its own and tell them then.` : "",
      ...drafts.flatMap((d) => (d.role ? [`${d.name} starts from the ${d.role} role: ${roleOf(d.role)!.line}.${d.role === "telegram-support" ? " Once made, its own chat has a card that connects their Telegram, so don't ask how to reach it." : ""}`] : [])),
      b.limit === "reads" ? `You only read, so ${names(drafts)} only ${drafts.length === 1 ? "reads" : "read"} too, whatever you asked for: say so where the person wanted files changed.` : "",
      ask.length ? "End your turn now. Where you can't end it without a word, one short line that points at the card, and never the question itself." : `Say so now in one to three short sentences: that it is done, and what ${made.length === 1 ? "it is" : "each is"} set up to do. Don't ask about the model.`,
    ].filter(Boolean).join(" "));
  }
  /** The cards of bots it made or makes, in its own chat. */
  private makings(chatId: string) {
    return this.store.timeline(chatId).filter((x): x is Making => x.kind === "botmake");
  }
  /**
    What the person wrote in the turn that runs, also while it went, else their last message, where the turn has none of its own (it was
    given again after a restart). Only their own words: not Liner Code's beside them (a session's title, say), and not a question of the
    bot's that a message answers, which says what the bot would do. What they picked on its card is theirs.
  */
  private theirWords(chat: Thread) {
    const items = this.store.timeline(chat.id);
    const theirs = items.flatMap((x) => (x.kind === "user" && !x.from ? [x] : []));
    const now = theirs.filter((x) => x.turn === this.store.thread(chat.id).turns);
    const asked = items.flatMap((x) => (x.kind === "question" ? x.questions.map((q) => q.question) : [])).sort((x, y) => y.length - x.length);
    return (now.length ? now : theirs.slice(-1)).map((x) => [asked.reduce((t, q) => t.split(q).join("\n"), x.shown ? x.shown.text : x.text), ...Object.values(x.answered ?? {})].join("\n")).join("\n");
  }
  /**
    Whether the person named this model in the turn that runs (theirWords). `used`: the models of the other bots of the same call, which
    they may well have named beside it. Where their words fit a model of another tool too they are asked, as each has a plan or a key of
    its own: but for one on the maker's own tool, which they talk to, while they name no other.
  */
  private personNamed(chat: Thread, b: Bot, agent: string, used: string[]) {
    const { provider, model } = splitModel(agent.slice(1));
    const all = this.providers.find((p) => p.id === provider)?.models ?? [];
    const it = all.find((m) => m.id === model);
    const words = this.theirWords(chat);
    if (!it || !modelSaid(words, it, all.filter((m) => m === it || !used.includes(`@${provider}:${m.id}`)))) return false;
    const elsewhere = this.providers.filter((p) => p.id !== provider && p.available && runsBots(p) && p.models.some((m) => modelSaid(words, m, p.models)));
    return !elsewhere.some((p) => provider !== splitModel(b.agent.slice(1)).provider || holds(wordsIn(words), wordsIn(toolWord({ agent: `@${p.id}:` }, this.providers))));
  }
  /**
    Makes the bots of a card or a call on the models they stand with: all of them or none, every one of them checked before. None speaks
    yet: the card says first that they are made (bots.greets). A bot may start work only where its maker may, as the person ticked it, and
    changes files only where its maker may.
  */
  private makeAll(drafts: BotDraft[], maker: Bot): Bot[] {
    try {
      const made = drafts.map((d) => {
        const m = this.bots.create({ name: d.name, job: d.job, face: d.face, agent: d.agent, ...(d.effort ? { effort: d.effort } : {}), limit: maker.limit === "reads" ? "reads" : d.limit, hello: true, ...(d.role ? { role: d.role } : {}) }, { made: true });
        return maker.folders ? this.store.putBot({ ...m, folders: [...maker.folders] }) : m;
      });
      // On the disk before the card says so, or a crash right after would leave a card that names bots nobody has.
      this.store.flush();
      return made;
    } catch (e) {
      for (const d of drafts) {
        const m = botNamed(this.store.bots, d.name);
        if (m) void this.bots.remove({ id: m.id }).catch((x) => console.error("[bot_make]", x));
      }
      throw e;
    }
  }
  /**
    The ready-made role a new bot that names none looks like: one of its name, or one that answers customers on Telegram. A small
    model writes such a job itself, and the bot it makes has no skills and nothing to connect Telegram with.
  */
  private roleMeant(name: string, job: string) {
    const key = name.toLowerCase();
    const named = BOT_ROLES.find((r) => [r.name, say(r.name, this.store.settings.language)].some((n) => n.toLowerCase() === key));
    const words = `${name} ${job}`;
    return named ?? (/telegram/i.test(words) && /\b(?:customers?|support|pelanggan|pembeli)\b/i.test(words) ? roleOf("telegram-support") : undefined);
  }
  /** Which of its cards wait, on the bot itself, so its row and Inbox know without reading its chat. */
  private asks(id: string) {
    const { teamAsk, makeAsk, ...rest } = this.store.bot(id);
    const team = this.store.timeline(rest.threadId).some((x) => x.kind === "botproposal" && x.state === "asking");
    const make = this.makings(rest.threadId).flatMap((x) => (x.state === "asking" ? x.drafts.map((d) => d.name) : [])).join(", ");
    if (Boolean(teamAsk) !== team || (makeAsk ?? "") !== make) this.store.putBot({ ...rest, ...(team ? { teamAsk: true as const } : {}), ...(make ? { makeAsk: make } : {}) });
  }

  /**
    The models a bot can run on here, by the names their tools give, the tool named where two of them have a model of one name.
    OpenCode alone may list hundreds: those of the bot's own tool come first, and NAMES_MAX are said.
  */
  private modelNames(b: Bot) {
    const tools = this.toolsFor(b);
    const all = tools.flatMap((p) => p.models.filter((m) => !m.legacy).map((m) => ({ label: m.label, p })));
    const named = all.map((m) => (all.some((x) => x.p !== m.p && x.label === m.label) ? `${m.label} (${toolWord({ agent: `@${m.p.id}:` }, this.providers)})` : m.label));
    return `${named.slice(0, NAMES_MAX).join(", ")}${named.length > NAMES_MAX ? `, and ${named.length - NAMES_MAX} more` : ""}`;
  }
  /** The tools a bot can run on here, the one this bot runs on first, then another account of it. */
  private toolsFor(b: Bot) {
    const near = (p: ProviderInfo) => (p.id === splitModel(b.agent.slice(1)).provider ? 2 : Number(sameTool(`${p.id}:`, b.agent)));
    return this.providers.filter((p) => p.available && runsBots(p)).sort((x, y) => near(y) - near(x));
  }
  /** A model by its id or its tool's name for it (with the tool in brackets, as modelNames says one), else by the word people say for it ("haiku"); with no words, the bot's own. Its own tool's comes before another's of the same name. */
  private modelNamed(words: string, b: Bot): string | undefined {
    if (!words) return b.agent;
    const key = words.replace(/^@/, "").toLowerCase();
    const tools = this.toolsFor(b);
    for (const p of tools) for (const m of p.models) if ([m.id, m.label, `${p.id}:${m.id}`, `${m.label} (${toolWord({ agent: `@${p.id}:` }, this.providers)})`].some((n) => n.toLowerCase() === key)) return `@${p.id}:${m.id}`;
    for (const p of tools) for (const m of p.models) if (!m.legacy && modelSaid(words, m, p.models)) return `@${p.id}:${m.id}`;
    return undefined;
  }

  /** The colour it asked for where no other bot has it, else the first bright one none has, on the body it asked for, else one no other bot has. Black is the main bot's, and so is the circle. */
  private freeFace(drafts: BotDraft[], want: Record<string, unknown>): BotFace {
    const taken = [...this.store.bots.filter((x) => !x.retired).map((x) => x.face), ...drafts.map((d) => d.face)];
    const asked = <T extends string>(all: readonly T[], want: unknown) => all.find((x) => x === String(want ?? "").trim().toLowerCase());
    // The bodies and colours New bot offers first; the older ones are only taken when asked for.
    const shapes = ["squircle", "triangle", "dome", "octopus", "hex", "leaf", "pill", "shield", "octagon", "cloud", "ghost", ...BOT_SHAPES] as const;
    const tints = (["navy", "teal", "pink", "amber", "violet", "green", "red", "sky", "lavender", "rust", "plum", ...BOT_TINTS] as const).filter((t) => t !== "ink");
    const said = asked(tints, want.colour);
    const free = (t: BotFace["tint"]) => !taken.some((f) => f.tint === t);
    const tint = said && free(said) ? said : (tints.find(free) ?? said ?? tints[0]);
    // One it asked for may be another bot's too, in another colour.
    const body = asked(shapes, want.shape) ?? shapes.find((s) => !taken.some((f) => f.shape === s)) ?? shapes[0];
    return { shape: [body, ...shapes].find((s) => !taken.some((f) => f.shape === s && f.tint === tint)) ?? body, tint };
  }

  /** The bot whose own chat this is, where the person pressed on one of its cards. */
  private inChat(threadId: string): { chat: Thread; b: Bot } {
    const chat = this.store.thread(threadId);
    if (chat.bot === undefined || chat.room !== undefined || chat.seat !== undefined) throw new Error("That isn't a bot's own chat.");
    return { chat, b: this.bots.live(chat.bot) };
  }

  /**
    bots.pickModel: the person said what the bots on a card should think with, which makes them, all of them or none; with no pick, Not
    now. All that was checked for the card is checked again, as names, roles and tools may have gone meanwhile: then the card goes on
    asking. So it does where the bot changed what it says since the person saw it (`rev`): they would get a bot they never read of. The
    maker says that it is done in a turn of its own, where its chat can take one (tell), else hears it with its next.
  */
  pickModel(p: { threadId: string; item: string; rev?: number; pick?: BotPick }): Bot[] {
    const { chat, b } = this.inChat(p.threadId);
    const item = this.store.timeline(chat.id).find((x) => x.id === p.item);
    if (item?.kind !== "botmake") throw new Error("There's no such card.");
    if (item.state !== "asking") throw new Error("That card was answered already.");
    if (!p.pick) {
      this.store.putItem(chat.id, { ...item, state: "dropped" });
      this.asks(b.id);
      return [];
    }
    if ((p.rev ?? 0) !== (item.rev ?? 0)) throw new Error("The card changed just now. Look at it again, then pick.");
    const pick = checkPick(p.pick);
    if (!pickReady(pick, this.providers)) throw new Error("That model isn't ready on this computer. Pick another.");
    for (const d of item.drafts) {
      if (botNamed(this.store.bots, d.name)) throw new Error(`${BOT_NAME_TAKEN.replace(/\.$/, "")}: ${d.name}. Rename that one first, or ask ${b.name} for another name.`);
      if (d.role !== undefined && !roleOf(d.role)) throw new Error(`${d.name}'s role isn't in this version of Liner Code. Ask ${b.name} to make it without one.`);
    }
    const made = this.makeAll(item.drafts.map(({ effort: _e, ...d }) => ({ ...d, ...pick })), b);
    this.store.putItem(chat.id, { ...item, state: "made", pick, made: made.map(({ id, name }) => ({ id, name })) });
    this.asks(b.id);
    if (!b.paused && !this.bots.pause.holds(b.id)) {
      this.untold.add(chat.id);
      this.bots.deliver(b.id);
    }
    for (const m of made) this.bots.greets(m.id);
    return made.map((m) => this.store.bot(m.id));
  }

  /** Bots' own chats whose card the person answered and that haven't said yet that it is done. Each has one try, as soon as its turn has ended. */
  private untold = new Set<string>();
  /** Those whose turn now says only that, by its number. */
  private telling = new Map<string, number>();
  /** The bots of an answered card that are still there. */
  private madeOf(x: Making) {
    return (x.made ?? []).flatMap((m) => this.store.bots.filter((b) => b.id === m.id && !b.retired));
  }
  /** The answered cards of a chat its bot hasn't told of. Every turn there takes what it hears of them as it begins (noteFor), but the one that says it: that one has told once it wrote a word. */
  private due(chatId: string) {
    return this.makings(chatId).filter((x) => x.state === "made" && !x.heard);
  }
  /** Whether a turn of a chat was the one that says a card's bots are made: the only turn begun since the pick that leaves the card unheard. */
  private toldIn(chatId: string, turn: number, x: Making) {
    const items = this.store.timeline(chatId);
    const mark = items.find((i) => i.kind === "turn" && i.turn === turn);
    // In the very same moment, one a message of the person's began was there before their pick.
    const theirs = items.some((i) => i.kind === "user" && i.turn === turn && !i.steer);
    return mark !== undefined && turn > x.turn && this.madeOf(x).some((b) => b.createdAt < mark.at || (b.createdAt === mark.at && !theirs));
  }
  /**
    Whether a turn of a chat was to say that a bot is made and ended before a word, or was cut there: what it was for is given again by
    the turn it was, with the same words and no tools (tell), never by a "Continue", which has the bot's tools (bots.ts goesWhole, comesAgain).
  */
  saidNothing(chatId: string, turn: number) {
    return this.due(chatId).some((x) => this.toldIn(chatId, turn, x)) && !begun(this.store.timeline(chatId), turn);
  }
  /** Cards whose turn had begun to write as the engine went: they are told of (started). */
  private wasTold(chatId: string) {
    const items = this.store.timeline(chatId);
    for (const x of this.due(chatId)) if (items.some((i) => i.kind === "turn" && this.toldIn(chatId, i.turn, x) && begun(items, i.turn))) this.store.putItem(chatId, { ...x, heard: true });
  }
  /**
    The maker's turn that says it is done, given once its chat is free (bots.ts deliver). One that can't start now (out of usage, no
    internet, a message or a question that waits there) isn't tried again: the next turn there hears it instead (noteFor). One that began
    and got to no word keeps its try till the chat can take it.
  */
  tell(b: Bot): boolean {
    const chat = this.store.threads.find((t) => t.id === b.threadId);
    if (!chat || !this.untold.has(chat.id)) return false;
    const due = this.due(chat.id);
    const bots = due.flatMap((x) => this.madeOf(x).map((m) => ({ name: m.name, job: m.job, on: pickWords(x.pick ?? x.suggested, this.providers) })));
    const again = this.saidNothing(chat.id, chat.turns);
    if (!again || !bots.length) this.untold.delete(chat.id);
    if (!bots.length) return false;
    return this.runtime.wakeBot(chat.id, {
      prompt: madePrompt(bots),
      from: { kind: "wake", botId: b.id, why: "result" },
      begins: () => (this.untold.delete(chat.id), void this.telling.set(chat.id, this.store.thread(chat.id).turns + 1)),
      ended: (end) => {
        this.telling.delete(chat.id);
        if (!end || !this.store.threads.some((t) => t.id === chat.id)) return;
        if (!this.saidNothing(chat.id, end.turn) || !["error", "limited", "stopped"].includes(end.status)) {
          for (const x of this.due(chat.id).filter((x) => due.some((d) => d.id === x.id))) this.store.putItem(chat.id, { ...x, heard: true });
          return;
        }
        // Out of usage, cut by Pause all or by the internet: it goes again as that is over. One that failed goes again as the person says so (tellsAgain), and one they stopped is heard of with the next turn.
        if (end.status !== "limited" && !this.bots.pause.gaveBack(chat.id, end) && !this.runtime.waitsForLine?.(chat.id)) return;
        this.untold.add(chat.id);
        this.bots.deliver(b.id);
      },
    });
  }
  /** The person pressed Try again on a chat whose last turn was to say that a bot is made and got to no word: that very turn goes again. False where it wasn't, or can't begin now. */
  tellsAgain(chatId: string): boolean {
    const b = this.store.bots.find((x) => x.threadId === chatId && !x.retired && !x.lives);
    if (!b || !this.saidNothing(chatId, this.store.thread(chatId).turns)) return false;
    this.untold.add(chatId);
    return this.tell(b);
  }
  /** Whether the turn running in a chat only says that a bot is made, with no word of the person's in it: it uses no tool (bots.ts call). */
  tellsOnly(chatId: string) {
    return this.telling.get(chatId) === this.store.thread(chatId).turns && !this.runtime.personSpoke(chatId);
  }
  /** Whether another bot made this one because the person asked for it, as that bot's card says: it may begin its job with its hello. */
  askedFor(id: string) {
    return this.store.bots.some((x) => !x.retired && x.id !== id && this.store.peek(x.threadId, ["botmake"]).some((i) => i.kind === "botmake" && i.made?.some((m) => m.id === id)));
  }
  /**
    Whether the person has yet to write a word to a bot another one made: until then it has one piece of work and writes to no other bot
    (bots.ts), whatever wakes it. A routine of its runs as the person turned it on, and an answer on its card is a word of theirs.
  */
  unmet(b: Bot) {
    return !this.store.timeline(b.threadId).some((x) => (x.kind === "user" && !x.from) || (x.kind === "question" && x.state === "answered")) && !this.bots.wakes.routineNow(b.threadId) && this.askedFor(b.id);
  }
  /** As the engine starts: a card, and what the bot's row says of its cards, are put right where the last one stopped in between, and a pick it stopped right after is still told of. */
  started() {
    for (const b of this.store.bots.filter((x) => !x.retired && !x.lives)) {
      const chat = this.store.threads.find((t) => t.id === b.threadId);
      if (!chat) continue;
      for (const x of this.makings(chat.id).filter((x) => x.state === "asking")) {
        // Its bots were saved and the card wasn't: every one of them is there, just as it says and made since, on one model.
        const made = x.drafts.map((d) => this.store.bots.find((m) => !m.retired && m.name === d.name && m.job === d.job && m.face.shape === d.face.shape && m.face.tint === d.face.tint && m.createdAt >= x.at));
        const [first] = made;
        if (!first || !made.every((m) => m && m.agent === first.agent && m.effort === first.effort)) continue;
        this.store.putItem(chat.id, { ...x, state: "made", pick: ownPick(first), made: made.map((m) => ({ id: m!.id, name: m!.name })) });
      }
      this.asks(b.id);
      this.wasTold(chat.id);
      if (!this.due(chat.id).length) continue;
      const cut = this.saidNothing(chat.id, chat.turns);
      const goes = cut ? this.store.settings.continueAfterRestart !== false && (chat.status === "limited" || this.runtime.waitsForLine?.(chat.id) || this.bots.wentNowhere(chat.id, chat.turns)) : !b.paused && !this.bots.pause.holds(b.id);
      if (goes) this.untold.add(chat.id);
    }
  }
  /** A card as it goes to another computer with its bot: what the person said on it was said here, and the bots it made stay here, so it isn't told of there. */
  static movable(it: Item): Item {
    return (it.kind === "botmake" || it.kind === "botproposal") && it.state !== "asking" && !it.heard ? { ...it, heard: true } : it;
  }

  /** bots.answerProposal: the person's press on a card from before (botproposal). Every draft is checked again before the first is made, so it is all of them or none. */
  answer(p: { threadId: string; item: string; make: { at: number; pick?: BotPick }[] }): Bot[] {
    const { chat, b } = this.inChat(p.threadId);
    const item = this.store.timeline(chat.id).find((x) => x.id === p.item);
    if (item?.kind !== "botproposal") throw new Error("There's no such card.");
    if (item.state !== "asking") throw new Error("That card was answered already.");
    const make = Array.isArray(p.make) ? p.make : [];
    if (!make.length) {
      this.store.putItem(chat.id, { ...item, state: "declined" });
      this.asks(b.id);
      return [];
    }
    const rows = make.map((m) => {
      const d = item.drafts[m.at];
      if (!d) throw new Error("That bot isn't on the card.");
      if (botNamed(this.store.bots, d.name)) throw new Error(`${BOT_NAME_TAKEN.replace(/\.$/, "")}: ${d.name}. Leave it out, or rename the other one first.`);
      const pick = m.pick === undefined ? { agent: d.agent, ...(d.effort ? { effort: d.effort } : {}) } : checkPick(m.pick);
      if (!pickReady(pick, this.providers)) throw new Error(`${d.name}'s model isn't ready on this computer. Pick another one for it.`);
      if (d.role !== undefined && !roleOf(d.role)) throw new Error(`${d.name}'s role isn't in this version of Liner Code. Leave it out.`);
      return { ...d, agent: pick.agent, effort: pick.effort };
    });
    if (new Set(make.map((m) => m.at)).size !== make.length) throw new Error("That card names a bot twice.");
    // The press is the yes to each one's hello, as the one in New bot is.
    const made = rows.map((d) => this.bots.create({ name: d.name, job: d.job, face: d.face, agent: d.agent, ...(d.effort ? { effort: d.effort } : {}), limit: d.limit, hello: true, ...(d.role ? { role: d.role } : {}) }));
    this.store.putItem(chat.id, { ...item, state: "made", made: made.map((b) => b.id), madeNames: made.map((b) => b.name) });
    this.asks(b.id);
    return made;
  }

  /** What a bot hears with its next turn of the person's answers on its cards, each once. */
  noteFor(threadId: string): string | undefined {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (t?.bot === undefined || t.room !== undefined || t.seat !== undefined) return undefined;
    const answered = this.store.timeline(threadId).filter((x): x is Proposal => x.kind === "botproposal" && x.state !== "asking" && !x.heard);
    for (const x of answered) this.store.putItem(threadId, { ...x, heard: true });
    const said = answered.map((x) => {
      // Deleted since, a bot is neither there nor one they left out. A card made before the names were kept can't always say which it was.
      const ids = x.made ?? [];
      const made = ids.map((id, i) => ({ now: this.store.bots.find((b) => b.id === id && !b.retired)?.name, was: x.madeNames?.[i] ?? (ids.length === x.drafts.length ? x.drafts[i].name : this.store.bots.find((b) => b.id === id)?.name) }));
      const names = made.flatMap((m) => m.now ?? []);
      const gone = made.filter((m) => !m.now);
      const left = made.every((m) => m.was) ? x.drafts.filter((d) => !made.some((m) => m.was === d.name)).map((d) => d.name) : [];
      return x.state === "made"
        ? `(From Liner Code, ${INFO_ONLY}: the person pressed Make${names.length ? `, so ${names.join(", ")} ${names.length === 1 ? "is" : "are"} there now, each with a chat of its own` : ""}.${gone.length ? ` They deleted ${gone.map((m) => m.was ?? "one of the bots").join(", ")} since.` : ""}${left.length ? ` They left out ${left.join(", ")}.` : ""})`
        : `(From Liner Code, ${INFO_ONLY}: the person said not now to the bots you suggested (${x.drafts.map((d) => d.name).join(", ")}). Don't suggest them again unless they ask.)`;
    });
    // The turn that says a bot is made is told so by its own words (tell).
    const picked = this.makings(threadId).filter((x) => x.state !== "asking" && !x.heard && !(x.state === "made" && this.telling.get(threadId) === t.turns));
    for (const x of picked) {
      this.store.putItem(threadId, { ...x, heard: true });
      const names = (some: { name: string }[]) => some.map((d) => d.name).join(", ");
      const there = this.madeOf(x);
      const gone = (x.made ?? []).filter((m) => !there.some((b) => b.id === m.id));
      said.push(
        x.state === "made"
          ? `(From Liner Code, ${INFO_ONLY}: the person picked ${pickWords(x.pick ?? x.suggested, this.providers)} on your card${there.length ? `, so ${names(there)} ${there.length === 1 ? "is made, with" : "are made, each with"} a chat of its own` : ""}.${gone.length ? ` They deleted ${names(gone)} since.` : ""})`
          : `(From Liner Code, ${INFO_ONLY}: the person said not now on your card, so ${names(x.drafts)} ${x.drafts.length === 1 ? "wasn't" : "weren't"} made. Don't bring it up again unless they ask.)`,
      );
    }
    return said.length ? said.join("\n") : undefined;
  }

  /* The projects it may work in. */

  /** Bot.folders as the person ticked it: only projects of theirs, once each; null for all. Work in line for one taken away ends. */
  folders(b: Bot, ids: string[] | null): string[] | undefined {
    if (ids === null) return undefined;
    if (!Array.isArray(ids)) throw new Error("A bot's projects are a list.");
    // One this computer doesn't know stays only if it was in the list already: it is a project of the computer the bot came from.
    const mine = new Set([...this.store.projects.filter(isOwnProject).map((p) => p.id), ...(b.folders ?? [])]);
    const kept = [...new Set(ids.map(String))].filter((id) => mine.has(id));
    for (const task of this.store.botTasks.filter((x) => x.botId === b.id && x.state === "line" && !x.groupId && !kept.includes(x.projectId))) this.bots.end(task, "stopped", "You took its project away from the bot before the work started.");
    return kept;
  }

  /* What a bot's sessions run on. */

  /**
    What a piece of work would run on in the place of the model it was to run on, when that can't run and the other isn't known to
    be no stronger: then the person is asked. The one it was to run on is what was settled for it, else their pick for the bot's
    sessions. While the bot is on its backup, the person's pick of that backup is their yes to a model of another tool, which no
    list compares; only one its own tool's list puts higher asks.
  */
  instead(b: Bot, task: Pick<BotTask, "pick" | "agreed" | "groupId" | "helper">): BotPick | undefined {
    if (task.groupId || task.helper || (task.agreed && task.pick && pickReady(task.pick, this.providers))) return undefined;
    const meant = task.pick ?? b.work ?? usualPick(b, this.store.settings, this.providers);
    const now = this.pickOf(b, task);
    const up = strongerThan(now, meant, this.providers);
    return (b.onBackup && now.agent === b.onBackup.model ? up === true : up !== false) ? now : undefined;
  }
  /** Asks about work whose model can't run now, as it would start (bots.ts pump). True when it waits for the person instead. */
  asksInstead(b: Bot, task: BotTask): boolean {
    const want = this.instead(b, task);
    if (!want) return false;
    const { after: _a, ...rest } = task;
    this.store.putTask({ ...rest, ask: { why: "gone", want, usual: task.pick ?? b.work ?? want } });
    // A plan's piece is answered on the plan's card, in its lead's chat.
    const lead = task.planIn === undefined ? undefined : this.store.bots.find((x) => x.id === task.planIn);
    this.store.emit({ type: "notify", threadId: (lead ?? b).threadId, kind: "waiting", title: `${(lead ?? b).name} needs you`, body: `“${task.title}”${lead && lead.id !== b.id ? `, ${b.name}'s part,` : ""} waits for your answer about its model.` });
    return true;
  }

  /** What a new piece of the bot's own work runs on, and what the person is asked first, if anything (BotTask.pick, ask). */
  settle(b: Bot, stronger: boolean): Pick<BotTask, "pick" | "ask"> {
    const s = this.store.settings;
    const usual = usualPick(b, s, this.providers);
    const strong = stronger ? strongPick(b, s, this.providers) : undefined;
    const asks = asksOf(b, s);
    if (b.askOnce && !b.work) return { ask: { why: "first", want: usual, usual } };
    if (asks === "every") return { ask: { why: strong ? "stronger" : "every", want: strong ?? usual, usual } };
    if (strong) return asks === "never" ? { pick: strong } : { ask: { why: "stronger", want: strong, usual } };
    const instead = this.instead(b, {});
    return instead ? { ask: { why: "gone", want: instead, usual: b.work ?? usual } } : {};
  }

  /** What a task's session runs on as it starts: what was settled, else the bot's usual model now. A group's work keeps the bot's own. */
  pickOf(b: Bot, task: Pick<BotTask, "pick" | "agreed" | "groupId" | "helper">): BotPick {
    const pick = task.pick && pickReady(task.pick, this.providers) ? task.pick : task.groupId || task.helper ? ownPick(b) : usualPick(b, this.store.settings, this.providers);
    // While the bot is on its backup its own plan is at the line, so new work whose model is on that same plan goes to the backup too (bot-backup.ts).
    // Not what the person said yes to while it was: they saw which model it is.
    return b.onBackup && samePlan(pick.agent, b.agent) && !(task.agreed && pick === task.pick) ? { agent: b.onBackup.model } : pick;
  }

  /**
    The person said which model the bot's sessions use, on its card or in its profile: its other work that waited for that has the
    answer. Where it asks before every session, each of them still asks for itself: one yes starts one piece of work.
  */
  firstKnown(botId: string, except?: string) {
    const b = this.store.bot(botId);
    const usual = usualPick(b, this.store.settings, this.providers);
    for (const t of this.store.botTasks.filter((x) => x.botId === botId && x.id !== except && x.state === "line" && x.ask?.why === "first"))
      this.store.putTask(asksOf(b, this.store.settings) === "every" ? { ...t, ask: { why: "every", want: usual, usual } } : answered(t));
  }

  /** What a waiting piece of work tells the bot that asked for it. */
  waitWords(task: BotTask) {
    const a = task.ask!;
    // Only a stronger model is the bot's own wish, so only that one is worth a word of its why.
    return a.why === "first"
      ? "waits for the person to pick the model your sessions use: they see a card, and it starts when they answer"
      : a.why === "stronger"
        ? `waits for the person's yes to ${pickWords(a.want, this.providers)}: they see a card, and with a no it runs on your usual model`
        : a.why === "gone"
          ? `waits for the person's yes to ${pickWords(a.want, this.providers)}, as the model it was to run on can't run now: they see a card`
          : "waits for the person's yes before it starts: they see a card";
  }

  /**
    bots.answerModel: the person's answer to a piece of work that waits. The model on the button they pressed, else the usual one.
    Asked first, their pick is the bot's from now on; `always` keeps the stronger one for its tricky jobs, for this bot alone.
  */
  answerModel(p: { taskId: string; pick?: BotPick; always?: boolean }): BotTask {
    const task = this.store.botTasks.find((x) => x.id === p.taskId);
    if (!task) throw new Error("There's no such work.");
    const b = this.bots.live(task.botId);
    const a = task.ask;
    if (!a || task.state !== "line") throw new Error("That was answered already.");
    // With none said it is the usual one as it is now, not as it was when the bot asked.
    const pick = p.pick === undefined ? usualPick(b, this.store.settings, this.providers) : checkPick(p.pick);
    if (!pickReady(pick, this.providers)) throw new Error("That model isn't ready on this computer. Pick another.");
    if (p.always && a.why !== "stronger") throw new Error("Always is only for a stronger model.");
    if (p.always && !alwaysOffered(this.store.settings)) throw new Error("Settings says bots ask before every session, so it can't always go ahead.");
    if (a.why === "first") {
      const { askOnce: _o, ...rest } = b;
      this.store.putBot({ ...rest, work: pick, updatedAt: Date.now() });
      this.firstKnown(b.id, task.id);
    } else if (p.always) this.store.putBot({ ...b, asks: "never", strong: pick, updatedAt: Date.now() });
    // "Use my usual" settles no model: the work starts on its usual one, and asks if that can't run then. A model the person said
    // because the one it was to run on couldn't is kept to, also while the bot is on its backup.
    const now = this.store.putTask({ ...answered(task), ...(p.pick === undefined ? {} : { pick, ...(a.why === "gone" ? { agreed: true as const } : {}) }) });
    this.bots.pump(b.id);
    return this.store.botTasks.find((x) => x.id === task.id) ?? now;
  }
}

/** A task with its question answered. */
function answered(task: BotTask): BotTask {
  const { ask: _a, ...rest } = task;
  return rest;
}
/** A bot that is main no more: its own colour again, and a new version, as its tools change. */
function plain(b: Bot): Bot {
  const { main: _m, tintBefore, unnamed: _u, ...rest } = b;
  return { ...rest, face: { ...b.face, tint: tintBefore ?? b.face.tint }, version: b.version + 1, updatedAt: Date.now() };
}
