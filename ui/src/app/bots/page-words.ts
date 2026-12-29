/*
  What a bot's page works out before it draws (BotChat.tsx, BotPage.tsx, BotCards.tsx): which work rows stand on one card, how a
  question's card reads before and after you answer, what a piece of work that waits for your yes offers, and which sessions the
  profile lists. No React and no alias imports, so plain Node can test it (engine/test/bots-page.test.ts).
*/
import type { Bot, BotPick, BotPlan, BotTalk, BotTask, Item, ProviderInfo, Settings, Thread } from "../../../../contracts/src/index.ts";
import { alwaysOffered, hasOrder, isEndpoint, pickWords, runsBots, SKIPPED, strongerThan, strongPick, toolWord, usualPick, yourPick } from "../../../../contracts/src/index.ts";
import type { RowAsk } from "../inbox-list.ts";
import { andList } from "../list-words.ts";
import { LANG } from "../lang.ts";
import { levelName } from "../picker.ts";
import { OTHER, seedOf } from "../question-seed.ts";
import type { MarkState } from "../session-state.ts";
import { planRows, planTasks } from "./plan-words.ts";
import { goingTasks, tasksOf, taskMark, taskWords } from "./words.ts";

type Work = Extract<Item, { kind: "work" }>;
type Question = Extract<Item, { kind: "question" }>;

/**
  Whether the profile stands beside the chat after a press on the bot's name or on Show its profile. Both show it, also over a talk between
  bots that stands there; only the name shuts it again, and only when the profile is what you see.
*/
export const pageAfter = (press: "name" | "profile", now: { talk: boolean; page: boolean }): boolean => press === "profile" || now.talk || !now.page;

/** What a question's card says when your answer didn't go. `told`: somebody said why (the engine turned it down, or a key in your words holds it here), and then in those words. */
export const answerFailed = (e: unknown, told: boolean): string => (told && e instanceof Error && e.message ? e.message : "Your answer didn’t go through");

/** A pick in words with its level in the window's language: "Opus 5.5 High". */
export const pickSaid = (p: BotPick, providers: readonly ProviderInfo[]) => pickWords(p, providers, (x) => (LANG === "en" ? x : levelName(x)));

/** "A", "B", "C": the letter of an answer, by its place. */
export const letterOf = (i: number) => String.fromCharCode(65 + i);

/** The bots a card of your main bot's made, in its order, each by its name now. One deleted before it did any work is gone whole (no `bot`), and keeps the name it was made with. */
export function madeNames(it: Pick<Extract<Item, { kind: "botproposal" }>, "drafts" | "made" | "madeNames">, bots: readonly Bot[]): { id: string; name: string; bot?: Bot }[] {
  const ids = it.made ?? [];
  return ids.map((id, i) => {
    const bot = bots.find((b) => b.id === id);
    if (bot) return { id, name: bot.name, bot };
    // Before the names were kept: with every bot of the card made, its place says which it was.
    return { id, name: it.madeNames?.[i] ?? (ids.length === it.drafts.length ? it.drafts[i].name : "a bot you deleted") };
  });
}

/**
  The work a bot started together, by the first row's item: rows of one turn in one project with nothing of the chat between
  them (`hidden` says which items the chat doesn't draw). Each other row of a group is in no list of its own.
*/
export function workGroups(items: readonly Item[], hidden: (it: Item) => boolean): Map<string, Work[]> {
  const out = new Map<string, Work[]>();
  let open: Work[] | undefined;
  for (const it of items) {
    if (it.kind === "work") {
      if (open && open[0].turn === it.turn && open[0].projectId === it.projectId) open.push(it);
      else out.set(it.id, (open = [it]));
    } else if (!hidden(it)) open = undefined;
  }
  return out;
}

/**
  The question on a bot's card for its work that waits on you, over what that session itself asks (inbox-list.ts rowAskOf).
  `runs`: what its See exactly opens, a command that would run or a step that isn't one; none for a question.
*/
export function workAskWords(title: string, ask: Pick<RowAsk, "kind" | "command" | "question">, asking: string | undefined): { question: string; see?: string } {
  if (ask.kind === "question") return { question: `“${title}” asks: ${ask.question ?? "it has a question for you"}` };
  if (ask.kind === "plan") return { question: `“${title}” has a plan for you to read` };
  if (ask.command !== undefined) return { question: `“${title}” wants to run a command. Is that OK?`, see: "See exactly what it runs" };
  return { question: `“${title}” asks: ${asking ?? "may it go on?"}`, see: "See exactly what it does" };
}

/** What a work card's head says: "Starting" while one of its rows waits for your answer, else how many sessions it started, those still in line counted apart. */
export function workHead(tasks: readonly (Pick<BotTask, "state" | "ask" | "threadId"> | undefined)[]): string {
  if (tasks.some((t) => t?.ask)) return "Starting";
  const n = tasks.length;
  const waits = tasks.filter((t) => t?.state === "line").length;
  if (waits === n) return n === 1 ? "Waits its turn" : `${n} sessions wait their turn`;
  if (waits) return `Started ${n - waits} of ${n} sessions`;
  return n === 1 ? "Started a session" : `Started ${n} sessions`;
}

/** The line under a piece of work's title, when it has more to say than that it is going: amber for what only you can answer. */
export function workLine(task: BotTask, thread: Thread | undefined): { text: string; tone?: "warn" } | undefined {
  if (task.ask) return { text: task.ask.why === "stronger" ? "Waits for your OK: wants a stronger model" : task.ask.why === "every" ? "Waits for your OK" : task.ask.why === "gone" ? "Waits for your OK: its model can’t run now" : "Waits for you to pick a model", tone: "warn" };
  const words = taskWords(task, thread);
  if (words === "Working") return undefined;
  return words === "Asks you" || words === "Ready for you" ? { text: words, tone: "warn" } : { text: words };
}

/**
  The buttons of a piece of work that waits for your yes: what each says is exactly what it does. `pick` is the model the chip
  shows now, yours to change before you press. Always is there only for a stronger model, and not while Settings › Bots says
  every session is asked about.
*/
export function askButtons(ask: NonNullable<BotTask["ask"]>, pick: BotPick, o: { name: string; settings: Settings; providers: readonly ProviderInfo[] }): { yes: string; no?: string; always?: { label: string; note: string } } {
  const words = pickSaid(pick, o.providers);
  if (ask.why !== "stronger") return { yes: `Start with ${words}` };
  const same = pick.agent === ask.usual.agent && (pick.effort ?? "") === (ask.usual.effort ?? "");
  if (same) return { yes: `Use ${words}` };
  return { yes: `Use ${words}`, no: "Use my usual", ...(alwaysOffered(o.settings) ? { always: { label: `Always for ${o.name}`, note: `${o.name} uses ${words} for tricky jobs without asking. You can change it in its profile.` } } : {}) };
}
/** What "stronger" goes by, said under a card that uses the word. OpenCode and an API endpoint don't say which of their models is the stronger, so there it is only what you picked, or more effort. */
export const strongerNote = (pick: BotPick) => (hasOrder(pick) ? `Stronger goes by ${toolWord(pick)}’s own list of models.` : "Here stronger is the model you picked for tricky jobs, or the same one at a higher effort.");
/** The same in Settings › Bots, for the tools that are here: whose list says it, and that the others' don't. `none`: what a bot asks for with nothing picked. */
export function strongerWords(providers: readonly ProviderInfo[]): { note: string; none: string } {
  const here = providers.filter((p) => p.available && runsBots(p));
  const ranked = [...new Set(here.filter((p) => hasOrder({ agent: `${p.id}:` })).map((p) => toolWord({ agent: `${p.id}:` }, [])))];
  const rest = andList([here.some((p) => p.id.split(".")[0] === "opencode" && !isEndpoint(p.id)) ? "OpenCode" : "", here.some((p) => p.id.split(".")[0] === "antigravity") ? "Antigravity CLI" : "", here.some((p) => isEndpoint(p.id)) ? "your API endpoints" : ""].filter(Boolean));
  // Claude Code and Codex are the two that say it.
  const says = ranked.length > 1 ? `Stronger goes by ${ranked[0]}’s and ${ranked[1]}’s own list of models.` : ranked.length ? `Stronger goes by ${ranked[0]}’s own list of models.` : rest ? "" : "Stronger goes by the tool’s own list of models.";
  return { note: [says, rest ? `${rest.charAt(0).toUpperCase()}${rest.slice(1)} ${rest === "OpenCode" || rest === "Antigravity CLI" ? "doesn’t" : "don’t"} say which model is stronger, so a bot there asks only for one you pick.` : ""].filter(Boolean).join(" "), none: ranked.length || !rest ? "Its strongest" : "None picked" };
}

/** Why work whose model can't run now asks: which one it was, and that the other may be a stronger one, as far as the tool's list says. */
export function goneNote(ask: NonNullable<BotTask["ask"]>, providers: readonly ProviderInfo[]): string {
  const up = strongerThan(ask.want, ask.usual, providers);
  return `It was to run on ${pickSaid(ask.usual, providers)}, which can’t run now. ${pickSaid(ask.want, providers)} ${up ? "is a stronger one" : "may be a stronger one"}.`;
}

/** The answers of the card a new bot asks once, before its first session: your own model, the stronger one, or let you pick. */
export function firstAnswers(bot: Bot, ask: NonNullable<BotTask["ask"]>, settings: Settings, providers: readonly ProviderInfo[]): { label: string; pick?: BotPick; best?: true }[] {
  const yours = yourPick(settings, providers);
  const usual = ask.usual;
  const same = (a: BotPick, b: BotPick) => a.agent === b.agent && (a.effort ?? "") === (b.effort ?? "");
  const out: { label: string; pick?: BotPick; best?: true }[] = [{ label: yours && same(yours, usual) ? `Same as yours: ${pickSaid(usual, providers)}` : `The one I think with: ${pickSaid(usual, providers)}`, pick: usual, best: true }];
  if (yours && !same(yours, usual)) out.push({ label: `Same as yours: ${pickSaid(yours, providers)}${strongerThan(yours, usual, providers) ? ", stronger" : ""}`, pick: yours });
  const strong = strongPick(bot, settings, providers);
  if (strong && !out.some((o) => o.pick && same(o.pick, strong))) out.push({ label: `${pickSaid(strong, providers)}${strongerThan(strong, usual, providers) ? ": stronger" : ""}`, pick: strong });
  return [...out, { label: "Let me pick" }];
}

/* ---------- A question's card ---------- */

export { SKIPPED };
type Asked = Question["questions"][number];
/** What is picked on one page of a question's card: the answers pressed, your own words beside or instead of them, and whether you went past it with neither. */
export type Picked = { on: string[]; own: string; skipped?: true };
const NOTHING: Picked = { on: [], own: "" };
export const hasPick = (p: Picked) => p.on.length > 0 || p.own.trim() !== "";

/** A press on an answer: it is the one, in place of any words of yours, or one more of several, or one less. */
export function pressOn(q: Asked, p: Picked, label: string): Picked {
  if (!q.multiSelect) return { on: [label], own: "" };
  return { on: p.on.includes(label) ? p.on.filter((x) => x !== label) : [...p.on, label], own: p.own };
}
/** Your own words as you write them: the answer instead of the one you pressed, or one more of several. */
export const writeOn = (q: Asked, p: Picked, own: string): Picked => ({ on: q.multiSelect || !own.trim() ? p.on : [], own });
/** A page left as it is: with nothing on it, it was gone past. */
export const leavePage = (p: Picked): Picked => (hasPick(p) ? { on: p.on, own: p.own } : { ...NOTHING, skipped: true });
export const SKIP_PAGE: Picked = { ...NOTHING, skipped: true };

/** The answer a page says: the one, or several in the card's own order with your words last, joined as the bot reads them. */
export const answerOn = (q: Asked, p: Picked): string => (q.multiSelect ? [...q.options.map((o) => o.label).filter((l) => p.on.includes(l)), p.own.trim()].filter(Boolean).join(", ") : p.own.trim() || (p.on[0] ?? ""));
/** The other way: what was picked on a page, from the answer kept or sent for it. */
export function pickedOf(q: Asked, answer: string | undefined): Picked {
  if (!answer) return NOTHING;
  if (answer === SKIPPED && !q.options.some((o) => o.label === SKIPPED)) return SKIP_PAGE;
  const { picks, other } = seedOf([q], { [q.question]: answer });
  const own = other[q.question] ?? "";
  const on = [...(picks[q.question] ?? [])];
  // Your words stand among the picks by a name that an answer of the bot's may have too: only theirs goes.
  if (own) on.splice(on.indexOf(OTHER), 1);
  return { on, own };
}

/** The answers so far, kept on the item (question.partial) so a card you come back to is as you left it: a page you went past says so. */
export const partialOf = (questions: readonly Asked[], picks: readonly Picked[]): Record<string, string> => Object.fromEntries(questions.flatMap((q, i) => (hasPick(picks[i]) ? [[q.question, answerOn(q, picks[i])]] : picks[i].skipped ? [[q.question, SKIPPED]] : [])));
/** What goes back to the bot: every question with its answer, one you went past said as such; nothing at all when no page has an answer, which skips the card. */
export const answersFrom = (questions: readonly Asked[], picks: readonly Picked[]): Record<string, string> | undefined => (picks.some(hasPick) ? Object.fromEntries(questions.map((q, i) => [q.question, hasPick(picks[i]) ? answerOn(q, picks[i]) : SKIPPED])) : undefined);
/** The page a card opens on when nothing says which was left: the first one with nothing said yet, or the last. */
export function firstPage(it: Pick<Question, "questions" | "partial">): number {
  const at = it.questions.findIndex((q) => !it.partial?.[q.question]);
  return at < 0 ? it.questions.length - 1 : at;
}

/**
  How a question's card reads. Open: every answer, to press. Answered: only what you picked, with its letter; so are your own words
  beside other answers or on a card of several questions (`own`). Words alone to its one question aren't one of its answers, so they
  stand as your message instead (`said`), but for a card that was answered as you sent something else (`kept`), whose words no
  message says. Skipped, gone past or let go: every answer, with nothing to press (`none`).
*/
export function questionRows(it: Question): { question: string; options: { label: string; letter: string }[]; own?: { label: string; letter: string }; said?: string; none?: true }[] {
  return it.questions.map((q) => {
    const all = q.options.map((o, i) => ({ label: o.label, letter: letterOf(i) }));
    if (it.state === "asking") return { question: q.question, options: all };
    const a = it.state === "answered" ? pickedOf(q, it.answers?.[q.question]) : NOTHING;
    if (!hasPick(a)) return { question: q.question, options: all, none: true };
    const picked = all.filter((o) => a.on.includes(o.label));
    if (!a.own) return { question: q.question, options: picked };
    return it.questions.length === 1 && !picked.length && !it.kept ? { question: q.question, options: [], said: a.own } : { question: q.question, options: picked, own: { label: a.own, letter: letterOf(all.length) } };
  });
}
/** Your message that only carries the answers of a card back to the bot ("question\nanswer"): the card shows them, so the message isn't drawn again. */
export function answersOf(it: Question): string | undefined {
  return it.state === "answered" && it.answers ? Object.entries(it.answers).map(([q, a]) => `${q}\n${a}`).join("\n\n") : undefined;
}

/** How many of its sessions the profile shows before Show more. */
export const SESSIONS_SHOWN = 5;
/** The sessions in a bot's profile: what is going or waits first, then what came back, newest first. */
export function profileTasks(bot: Bot, tasks: readonly BotTask[]): BotTask[] {
  const going = goingTasks(bot, tasks);
  const waits = going.filter((t) => t.ask);
  const over = tasksOf(bot, tasks)
    .filter((t) => t.state !== "working" && t.state !== "line")
    .sort((a, b) => (b.endedAt ?? b.createdAt) - (a.endedAt ?? a.createdAt));
  return [...waits, ...going.filter((t) => !t.ask), ...over];
}

/** One row under Sessions in a bot's profile. `by`: whose part of its plan it is, when it isn't the bot's own. `thread`: its session, once it has one. */
export type ProfilePart = { key: string; title: string; mark: MarkState; line?: { text: string; tone?: "warn" }; by?: string; thread?: string; task?: BotTask };
/**
  What the profile lists under Sessions: the bot's own work, and for a bot that leads a plan every part of it, whoever does it, in
  the words of the plan's own card. A plan that waits for Start lists its parts too, as what starts then; one you said not now to
  lists none. What is going or waits goes first, then what ended, newest first. A part tried again is there once, as it stands now.
*/
export function profileParts(bot: Bot, o: { bots: readonly Bot[]; tasks: readonly BotTask[]; plans: readonly BotPlan[]; threads: readonly Thread[]; talk?: BotTalk }): ProfilePart[] {
  const mine = o.plans.filter((p) => p.botId === bot.id);
  const waits: ProfilePart[] = [];
  const parts: { part: ProfilePart; task: BotTask }[] = [];
  const ofPlan = new Set<string>();
  for (const plan of mine) {
    if (plan.state !== "asking" && plan.state !== "started") continue;
    for (const t of planTasks(plan, o.tasks)) ofPlan.add(t.id);
    for (const r of planRows(plan, o)) {
      if (r.row.out) continue;
      const by = r.bot?.id === bot.id ? undefined : r.bot && !r.task?.helper ? r.bot.name : "A helper";
      const head = { key: `${plan.id}-${r.key}`, title: r.title, ...(by ? { by } : {}) };
      if (plan.state === "asking") waits.push({ ...head, mark: "new", line: { text: "Starts when you press Start" } });
      else if (r.task) parts.push({ task: r.task, part: { ...head, mark: r.mark ?? "new", ...(r.state && r.state !== "Working" ? { line: { text: r.state, ...(r.tone || r.mark === "ready" ? { tone: "warn" as const } : {}) } } : {}), ...(r.thread ? { thread: r.thread } : {}), task: r.task } });
    }
  }
  for (const task of profileTasks(bot, o.tasks)) {
    if (ofPlan.has(task.id)) continue;
    const thread = task.threadId ? o.threads.find((t) => t.id === task.threadId) : undefined;
    const line = workLine(task, thread);
    parts.push({ task, part: { key: task.id, title: task.title, mark: task.ask ? "needs" : taskMark(task, thread), ...(line ? { line } : {}), ...(thread ? { thread: thread.id } : {}), task } });
  }
  const rank = (t: BotTask) => (t.ask ? 0 : t.state === "working" ? 1 : t.state === "line" ? 2 : 3);
  parts.sort((a, b) => rank(a.task) - rank(b.task) || (rank(a.task) === 3 ? (b.task.endedAt ?? b.task.createdAt) - (a.task.endedAt ?? a.task.createdAt) : a.task.createdAt - b.task.createdAt));
  return [...waits, ...parts.map((x) => x.part)];
}

/** Under a bot's name in its profile: that it is your main one, else the tool it thinks with; on its backup, that one's tool, for now. What it does stands whole under About. */
export function whoLine(bot: Pick<Bot, "main" | "agent" | "onBackup">, providers: readonly ProviderInfo[] = []): string {
  if (bot.main) return "Your main bot";
  return bot.onBackup ? `${toolWord({ agent: bot.onBackup.model }, providers)} for now` : toolWord({ agent: bot.agent }, providers);
}

/** The shut Models row of its profile: the model it thinks with now, its backup's while it is on that, and what its sessions start on. */
export function modelsLine(bot: Pick<Bot, "agent" | "effort" | "onBackup" | "work" | "askOnce">, settings: Settings, providers: readonly ProviderInfo[]): { model: string; line: string } {
  const now: BotPick = bot.onBackup ? { agent: bot.onBackup.model } : { agent: bot.agent, ...(bot.effort ? { effort: bot.effort } : {}) };
  const model = pickSaid(now, providers);
  // A new bot asks which model its sessions run on before the first one: until then none is set.
  if (bot.askOnce && !bot.work) return { model, line: "Sessions: model not set yet" };
  return { model, line: `Sessions start on ${pickSaid(usualPick(bot, settings, providers), providers)}` };
}

/**
  Which projects a bot may work in once you tick or untick one: a list from then on, so a project added later isn't let in by itself.
  An id this computer doesn't show stays in it: a project of the computer the bot came from, or one whose folder is away.
*/
export function foldersAfter(all: readonly string[], now: readonly string[] | undefined, id: string, on: boolean): string[] {
  const had = now ?? all;
  return on ? [...new Set([...had, id])] : had.filter((x) => x !== id);
}
/** The same once you add a folder from its card: every project stays every project, so there is nothing to save. */
export const foldersWith = (now: readonly string[] | undefined, id: string): string[] | undefined => (now ? [...new Set([...now, id])] : undefined);
