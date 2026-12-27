/*
  The person's main bot, and what a bot's sessions run on (contracts/src/bots.ts, contracts/src/bot-models.ts): the parts of
  the bots (bots.ts) that only the person decides.

  The main bot is one at most, and only the person's press makes one. It can suggest other bots (bot_propose), as a card kept in
  its chat; the press on that card makes exactly the bots it shows, and no tool makes one. One that fits a ready-made role
  (contracts/src/bot-roles.ts) starts from it, with the job, skills and routine New bot would give it. Each bot the press makes says
  hello in its own chat, as one from New bot does. It starts no turn of the main bot: that hears the answer with its next one (noteFor).

  A piece of work whose model needs the person's yes (BotTask.ask) waits in the line, and nothing starts it before
  bots.answerModel: not the line moving, not a restart, not the bot asking again under the same name.
*/
import type { Bot, BotDraft, BotFace, BotPick, BotTask, Item, ProviderId, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { alwaysOffered, asksOf, BOT_DRAFTS_MAX, BOT_JOB_MAX, BOT_NAME_MAX, BOT_NAME_TAKEN, BOT_ROLES, BOT_SHAPES, BOT_TINTS, botNamed, botNameOf, checkPick, endpointKey, endpointRef, familyOf, isEndpoint, isOwnProject, MAIN_NAME, mainBot, maySuggest, ownPick, pickReady, pickWords, roleOf, runsBots, samePlan, sameTool, strongerThan, strongPick, toolWord, usualPick } from "../../contracts/src/index.ts";
import type { McpResult } from "./agent-tools.ts";
import type { Bots, BotsRuntime } from "./bots.ts";
import { INFO_ONLY } from "./bot-words.ts";
import { say } from "./say.ts";
import { uid, type Store } from "./store.ts";

/** What a main bot looks after until the person gives it another job. */
export const MAIN_JOB = "Helps with anything: answers, starts sessions in the projects, says what came of them, and suggests a teammate when a job keeps coming back.";
/** The main bot's face: black and white, on the first body. */
export const MAIN_FACE: BotFace = { shape: "ghost", tint: "ink" };

/** How many models a bot is told of when it names one that isn't there. */
const NAMES_MAX = 40;

type Proposal = Extract<Item, { kind: "botproposal" }>;
export type Standing = { own: string; all: string };
const text = (t: string): McpResult => ({ content: [{ type: "text", text: t }] });
const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });

/** The key you added that a tool can run on in place of its sign-in: its maker's, or an endpoint's own. */
const keyOf = (id: ProviderId, keys?: ReadonlyMap<string, string>) => keys?.get(isEndpoint(id) ? endpointKey(id.slice(id.indexOf(".") + 1)) : ({ claude: "anthropic", codex: "openai" }[familyOf(id) as string] ?? ""));
/** Whether a tool asks for a sign-in, with no key standing in for it: a turn there would only fail. OpenCode doesn't say. */
export const signedOut = (p: ProviderInfo | undefined, keys?: ReadonlyMap<string, string>) => p?.signedIn === false && !keyOf(p.id, keys);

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
    if (tool === "bot_propose" ? !maySuggest(b) : !b.main) return fail(b.main ? "The person switched off your suggesting new bots. Say what you would suggest in words instead." : tool === "bot_propose" ? "Suggesting new bots is only for the person's main bot, and for one whose settings allow it. Say what you would suggest in words instead." : `${tool} is only for the person's main bot.`);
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
    if (tool === "bot_propose") return this.propose(chat, b, args);
    return fail(`There's no bot tool called ${tool}.`);
  }

  /** bot_propose: the drafts, checked as New bot's would be, on a card. A card still open is replaced by the new one. */
  private propose(chat: Thread, b: Bot, args: Record<string, unknown>): McpResult {
    const list = Array.isArray(args.bots) ? (args.bots as Record<string, unknown>[]) : [];
    if (!list.length || list.length > BOT_DRAFTS_MAX) return fail(`Suggest one to ${BOT_DRAFTS_MAX} bots.`);
    const drafts: BotDraft[] = [];
    for (const raw of list) {
      const x = raw && typeof raw === "object" ? raw : {};
      const name = botNameOf(String(x.name ?? ""));
      const own = String(x.job ?? "").trim();
      if (!name || name.length > BOT_NAME_MAX) return fail(`Each bot needs a name of 1 to ${BOT_NAME_MAX} characters.`);
      if (botNamed(this.store.bots, name) || drafts.some((d) => d.name.toLowerCase() === name.toLowerCase())) return fail(`The name “${name}” is taken: give each bot one of its own.`);
      const asked = String(x.role ?? "").trim().toLowerCase();
      const role = roleOf(asked);
      if (asked && asked !== "none" && !role) return fail(`There's no role “${asked.slice(0, 60)}”. Leave role out, or name one of: ${BOT_ROLES.map((r) => r.id).join(", ")}.`);
      const meant = asked ? undefined : this.roleMeant(name, own);
      if (meant) return fail(`Liner Code has a ready-made role for ${name}: ${meant.id} (${meant.line}). It brings a job, skills and a routine that a bot written from nothing doesn't have. Suggest it again with role "${meant.id}", and in job only what the person told you on top of it, or nothing. Only if the person wants something else than that role, give role "none".`);
      // The role's job as New bot fills it in, in the app's language; what the person said on top comes after it, never in its place.
      const base = role ? say(role.job, this.store.settings.language) : "";
      const job = [base, own].filter(Boolean).join("\n\n");
      if (role && job.length > BOT_JOB_MAX) return fail(`The ${role.id} role has a job of its own already: keep yours for ${name} to ${BOT_JOB_MAX - base.length - 2} characters, only what the person said on top of it, or leave it out: they can tell the new bot the rest in its chat.`);
      if (!job || job.length > BOT_JOB_MAX) return fail(`${name} needs a job, in up to ${BOT_JOB_MAX} characters.`);
      const agent = this.modelNamed(String(x.model ?? "").trim(), b);
      if (!agent) return fail(`There's no model “${String(x.model).slice(0, 60)}” a bot can run on. Leave model out, or name one of: ${this.modelNames(b)}.`);
      drafts.push({ name, job, face: this.freeFace(drafts, role ? { shape: x.shape ?? role.face.shape, colour: x.colour ?? role.face.tint } : x), agent, ...(agent === b.agent && b.effort ? { effort: b.effort } : {}), limit: x.reads_only === true ? "reads" : (role?.limit ?? "shows"), ...(role ? { role: role.id } : {}) });
    }
    for (const old of this.open(chat.id)) this.store.putItem(chat.id, { ...old, state: "declined", heard: true });
    this.store.putItem(chat.id, { kind: "botproposal", id: uid("it"), turn: chat.turns, at: Date.now(), drafts, state: "asking" });
    this.asks(b.id, true);
    return text(`Shown to the person as a card; ${drafts.length === 1 ? "it is" : "they are"} made only if they press Make. You hear their answer with your next turn.${drafts.map((d) => (d.role ? ` ${d.name} starts from the ${d.role} role: ${roleOf(d.role)!.line}.${d.role === "telegram-support" ? " Once made, its own chat has a card that connects their Telegram, so don't ask how to reach it." : ""}` : "")).join("")} Say in a sentence what ${drafts.length === 1 ? "it" : "they"} would do, then end your turn.`);
  }
  /**
    The ready-made role a suggestion that names none looks like: one of its name, or one that answers customers on Telegram. A small
    model writes such a job itself, and the bot it makes has no skills and nothing to connect Telegram with.
  */
  private roleMeant(name: string, job: string) {
    const key = name.toLowerCase();
    const named = BOT_ROLES.find((r) => [r.name, say(r.name, this.store.settings.language)].some((n) => n.toLowerCase() === key));
    const words = `${name} ${job}`;
    return named ?? (/telegram/i.test(words) && /\b(?:customers?|support|pelanggan|pembeli)\b/i.test(words) ? roleOf("telegram-support") : undefined);
  }
  /** Whether a card of its suggestions waits, on the bot itself, so its row and Inbox know without reading its chat. */
  private asks(id: string, on: boolean) {
    const { teamAsk: was, ...rest } = this.store.bot(id);
    if (Boolean(was) !== on) this.store.putBot({ ...rest, ...(on ? { teamAsk: true as const } : {}) });
  }
  private open(chatId: string) {
    return this.store.timeline(chatId).filter((x): x is Proposal => x.kind === "botproposal" && x.state === "asking");
  }

  /**
    The models a bot can run on here, by the names their tools give, the tool named where two of them have a model of one name.
    OpenCode alone may list hundreds: those of the bot's own tool come first, and NAMES_MAX are said.
  */
  private modelNames(b: Bot) {
    const tools = this.providers.filter((p) => p.available && runsBots(p)).sort((x, y) => Number(sameTool(`${y.id}:`, b.agent)) - Number(sameTool(`${x.id}:`, b.agent)));
    const all = tools.flatMap((p) => p.models.filter((m) => !m.legacy).map((m) => ({ label: m.label, p })));
    const named = all.map((m) => (all.some((x) => x.p !== m.p && x.label === m.label) ? `${m.label} (${toolWord({ agent: `@${m.p.id}:` }, this.providers)})` : m.label));
    return `${named.slice(0, NAMES_MAX).join(", ")}${named.length > NAMES_MAX ? `, and ${named.length - NAMES_MAX} more` : ""}`;
  }
  /** A model by its id or its tool's name for it (with the tool in brackets, as modelNames says one); with no words, the bot's own. Its own tool's comes before another's of the same name. */
  private modelNamed(words: string, b: Bot): string | undefined {
    if (!words) return b.agent;
    const key = words.replace(/^@/, "").toLowerCase();
    const tools = this.providers.filter((x) => x.available && runsBots(x)).sort((x, y) => Number(sameTool(`${y.id}:`, b.agent)) - Number(sameTool(`${x.id}:`, b.agent)));
    for (const p of tools) for (const m of p.models) if ([m.id, m.label, `${p.id}:${m.id}`, `${m.label} (${toolWord({ agent: `@${p.id}:` }, this.providers)})`].some((n) => n.toLowerCase() === key)) return `@${p.id}:${m.id}`;
    return undefined;
  }

  /** The face it asked for where no other bot has it, else the first body and bright colour none has. Black is the main bot's. */
  private freeFace(drafts: BotDraft[], want: Record<string, unknown>): BotFace {
    const taken = [...this.store.bots.filter((x) => !x.retired).map((x) => x.face), ...drafts.map((d) => d.face)];
    const pick = <T extends string>(all: readonly T[], asked: unknown, used: T[]): T => {
      const said = all.find((x) => x === String(asked ?? "").trim().toLowerCase());
      return said && !used.includes(said) ? said : (all.find((x) => !used.includes(x)) ?? said ?? all[0]);
    };
    // The bodies and colours New bot offers first; the older ones are only taken when asked for.
    const shapes = ["squircle", "triangle", "dome", "octopus", "hex", "leaf", "round", "pill", "shield", "octagon", "cloud", "ghost", ...BOT_SHAPES] as const;
    const tints = (["navy", "teal", "pink", "amber", "violet", "green", "red", "sky", "lavender", "rust", "plum", ...BOT_TINTS] as const).filter((t) => t !== "ink");
    return { shape: pick(shapes, want.shape, taken.map((f) => f.shape)), tint: pick(tints, want.colour, taken.map((f) => f.tint)) };
  }

  /** bots.answerProposal: the person's press on the card. Every draft is checked again before the first is made, so it is all of them or none. */
  answer(p: { threadId: string; item: string; make: { at: number; pick?: BotPick }[] }): Bot[] {
    const chat = this.store.thread(p.threadId);
    if (chat.bot === undefined || chat.room !== undefined || chat.seat !== undefined) throw new Error("That isn't a bot's own chat.");
    this.bots.live(chat.bot);
    const item = this.store.timeline(chat.id).find((x) => x.id === p.item);
    if (item?.kind !== "botproposal") throw new Error("There's no such card.");
    if (item.state !== "asking") throw new Error("That card was answered already.");
    const make = Array.isArray(p.make) ? p.make : [];
    if (!make.length) {
      this.store.putItem(chat.id, { ...item, state: "declined" });
      this.asks(chat.bot, false);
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
    this.asks(chat.bot, false);
    return made;
  }

  /** What the main bot hears with its next turn of the person's answers on its cards, each once. */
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
