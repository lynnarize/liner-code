/*
  The Inbox's one list, worked out from the engine's state alone (Inbox.tsx draws it, InboxWaits.tsx its rows): what waits for
  you, under which tab, in which order, and how many. No React and no alias imports here, so plain Node can test it
  (engine/test/inbox-list.test.ts).
  - Needs you: a session that asks you something, ran into a problem or hit its plan's limit (session-state.ts statusKind, as
    the Dock and the menu bar item count them), and a bot or a group whose row says Asks.
  - Ready: a bot's work that is ready for you (bots/words.ts taskWords), and a session whose pull request passed its checks
    (the row's ready mark). A session that asks is never here as well: it is one row, under Needs you.
  - From bots: a bot's chat you haven't read since it wrote, and While you were away.
  - Pull requests and Issues: a review asked of you and an issue assigned to you, until you have read it as it stands.
  A session that finished and that you haven't opened shows in All alone. Earlier is what you have seen: it waits for nothing.
*/
import type { AwayView, Bot, BotGroup, BotPlan, BotRoutine, BotTalk, BotTask, Item, Thread } from "../../../contracts/src/index.ts";
import { GROUPS_ON, planWord, stillGoes, stoppedAt } from "../../../contracts/src/index.ts";
import { asksOf, lastTurnOf, waitingOn, type CardCall } from "./card-live-logic.ts";
import { askWords, markStateOf, prLine, statusKind } from "./session-state.ts";
import { capWords } from "./bots/safety-words.ts";
import { botLine, botWaits, liveBots, taskWords, type Stops } from "./bots/words.ts";
import { groupLine, liveGroups } from "./bots/groups.ts";
import type { ThereRow } from "./bots/server-page.ts";
import { awayRange, awaySaid } from "./bots/wake-words.ts";
import { isUnread, needsYou as workNeedsYou, type InboxItem } from "./worklists-logic.ts";

/** What of the engine's state the list is read from. */
export type InboxState = { threads: readonly Thread[]; chats: readonly Thread[]; bots: readonly Bot[]; botTasks: readonly BotTask[]; botPlans: readonly BotPlan[]; botTalks: readonly BotTalk[]; botRoutines: readonly BotRoutine[]; botGroups: readonly BotGroup[]; /** The bots on your servers that ask you or wrote to you (bots/server-page.ts thereWaits): this Mac holds no chat of theirs to read it from. */ there?: readonly ThereRow[] };
/** What else can wait: the open pull requests and issues as last read, their read marks, and the last time away with what the bots did in it. */
export type InboxMore = { work?: readonly InboxItem[]; read?: Record<string, number>; away?: { view: AwayView; seen: boolean; /** The chat that shows its card (bots/away-time.ts claim): the row opens that one, since no other has the card. */ chat?: string } };

export type InboxTab = "all" | "needs" | "ready" | "bots" | "pr" | "issue";
export type WaitRow = {
  /** One per thing, whatever it waits for now: a session that asked and is then ready keeps its row. */
  key: string;
  kind: "session" | "bot" | "far" | "group" | "away" | "pr" | "issue";
  /** Its tab; none for a session that only finished, which All alone holds. */
  tab?: Exclude<InboxTab, "all">;
  /** Under Earlier: you have seen it, and it waits for nothing. */
  seen?: true;
  at: number;
  /** The session or the bot's chat it opens. */
  threadId?: string;
  botId?: string;
  groupId?: string;
  item?: InboxItem;
  /** A bot that lives on a server: it is read and answered there. */
  far?: ThereRow;
};

/** How long what you have seen stays under Earlier, and how much of it. */
export const EARLIER_MS = 7 * 24 * 3600_000;
export const EARLIER_MAX = 12;

/** Put away: archived, settled or snoozed. Nothing of it waits. */
const putAway = (t: Thread, now: number) => Boolean(t.archived || t.done || (t.snoozedUntil && t.snoozedUntil > now));
/** Its work is ready for you: the bot's, in a copy only you land, or its pull request with every check passed. */
export const isReady = (t: Thread, task: BotTask | undefined) => t.status !== "running" && !stillGoes(t) && ((Boolean(task) && !task!.pushed && taskWords(task!, t) === "Ready for you") || markStateOf({ ...t, unread: false }) === "ready");

const asksNow = (t: Thread, now: number) => statusKind(t, now) === "needs";
/** The bots and groups whose rows ask you something, as the Bots list counts them (BotList.tsx useListedBots): one that lives on another computer asks there (InboxState.there). */
const chatOf = (b: Bot, chats: readonly Thread[]) => chats.find((t) => t.id === b.threadId);
const stopsOf = (s: InboxState, now: number): Stops => ({ talks: s.botTalks, routines: s.botRoutines, now });
const groupAsks = (g: BotGroup, s: InboxState) => !s.bots.find((b) => b.id === g.leadId)?.lives && Boolean(groupLine(g, s.bots, s.chats.find((t) => t.id === g.threadId), s.botTasks, s.threads).asks);

/**
  How many need you now, the number in Inbox's name on the rail: the sessions, the bots and the groups under Needs you, the
  same rows as that tab's. It makes no list, so it is cheap enough to ask on every change. `groupsOn`: group chats are switched
  off (contracts GROUPS_ON), and then no saved one is counted or listed; a test says which way it asks.
*/
export function countNeedsYou(s: InboxState, now = Date.now(), groupsOn = GROUPS_ON): number {
  let n = 0;
  for (const t of s.threads) if (asksNow(t, now)) n++;
  for (const b of s.bots) if (!b.retired && !b.lives && botWaits(b, chatOf(b, s.chats), s.botTasks, s.botPlans, stopsOf(s, now))) n++;
  for (const b of s.there ?? []) if (b.asks) n++;
  if (groupsOn) for (const g of s.botGroups) if (!g.ended && groupAsks(g, s)) n++;
  return n;
}

/** Every row, what needs you first, then the newest first; what you have seen after them, the newest first. */
export function inboxRows(s: InboxState, more: InboxMore = {}, now = Date.now(), groupsOn = GROUPS_ON): WaitRow[] {
  const rows: WaitRow[] = [];
  const recent = (at: number) => now - at < EARLIER_MS;
  const taskOf = new Map(s.botTasks.map((t) => [t.id, t]));
  for (const t of s.threads) {
    const row = { key: `session:${t.id}`, kind: "session" as const, threadId: t.id, at: t.updatedAt };
    // One only opened from Imported waits there until you carry it on: its answer was read in its own tool.
    if (t.imported) continue;
    if (asksNow(t, now)) rows.push({ ...row, tab: "needs" });
    else if (putAway(t, now) || t.turns === 0) continue;
    else if (isReady(t, t.work && taskOf.get(t.work.taskId))) rows.push({ ...row, tab: "ready" });
    // A bot's work tells you in the bot's chat how it ended; a scan and a design have lists of their own.
    else if (statusKind(t, now) === "done" && !t.work && !t.security && !t.design) {
      if (t.unread) rows.push(row);
      else if (recent(t.updatedAt)) rows.push({ ...row, seen: true });
    }
  }
  for (const b of liveBots(s.bots)) {
    const chat = b.lives ? undefined : chatOf(b, s.chats);
    if (!chat) continue;
    const row = { key: `bot:${b.id}`, kind: "bot" as const, tab: "bots" as const, botId: b.id, threadId: chat.id, at: chat.updatedAt };
    if (botWaits(b, chat, s.botTasks, s.botPlans, stopsOf(s, now))) rows.push({ ...row, tab: "needs" });
    else if (chat.status === "running" || chat.turns === 0) continue;
    else if (chat.unread) rows.push(row);
    else if (recent(chat.updatedAt)) rows.push({ ...row, seen: true });
  }
  for (const b of s.there ?? []) rows.push({ key: `far:${b.on}:${b.id}`, kind: "far", tab: b.asks ? "needs" : "bots", botId: b.id, far: b, at: b.at });
  for (const g of groupsOn ? liveGroups(s.botGroups) : []) {
    const chat = s.chats.find((t) => t.id === g.threadId);
    if (!chat || s.bots.find((b) => b.id === g.leadId)?.lives) continue;
    const row = { key: `group:${g.id}`, kind: "group" as const, tab: "bots" as const, groupId: g.id, threadId: chat.id, at: chat.updatedAt };
    if (groupAsks(g, s)) rows.push({ ...row, tab: "needs" });
    else if (chat.status !== "running" && chat.unread) rows.push(row);
  }
  if (more.away) {
    const { view, seen, chat } = more.away;
    const botId = (chat && s.bots.find((b) => b.threadId === chat && !b.retired)?.id) || awayBot(view, s.bots);
    if (botId) rows.push({ key: "away", kind: "away", tab: "bots", botId, threadId: s.bots.find((b) => b.id === botId)?.threadId, at: view.to, ...(seen ? { seen: true as const } : {}) });
  }
  for (const it of more.work ?? []) {
    if (!workNeedsYou(it)) continue;
    const row = { key: it.key, kind: it.kind, tab: it.kind, item: it, at: it.updatedAt };
    if (isUnread(it, more.read ?? {})) rows.push(row);
    else rows.push({ ...row, seen: true });
  }
  const rank = (r: WaitRow) => (r.seen ? 2 : r.tab === "needs" ? 0 : 1);
  rows.sort((a, b) => rank(a) - rank(b) || b.at - a.at || a.key.localeCompare(b.key));
  const main = rows.filter((r) => !r.seen);
  return [...main, ...rows.slice(main.length, main.length + EARLIER_MAX)];
}

/** A tab's rows: All has every one. */
export const inTab = (rows: readonly WaitRow[], tab: InboxTab) => (tab === "all" ? [...rows] : rows.filter((r) => r.tab === tab));
/** What each tab has waiting: what you have seen isn't counted, and All counts every row that is new. */
export function tabCounts(rows: readonly WaitRow[]): Record<InboxTab, number> {
  const out: Record<InboxTab, number> = { all: 0, needs: 0, ready: 0, bots: 0, pr: 0, issue: 0 };
  for (const r of rows) {
    if (r.seen) continue;
    out.all++;
    if (r.tab) out[r.tab]++;
  }
  return out;
}

export const TAB_NAME: Record<InboxTab, string> = { all: "All", needs: "Needs you", ready: "Ready", bots: "From bots", pr: "Pull requests", issue: "Issues" };
/**
  The tabs that show: All always, the open one always, and any other while it has something. Pull requests and Issues have
  something when their own list does, or a project whose list couldn't be read, which that page says.
*/
export function shownTabs(counts: Record<InboxTab, number>, has: { pr: boolean; issue: boolean }, open: InboxTab): InboxTab[] {
  return (["all", "needs", "ready", "bots", "pr", "issue"] as const).filter((t) => t === "all" || t === open || counts[t] > 0 || (t === "pr" && has.pr) || (t === "issue" && has.issue));
}

/** Whether a project's list couldn't be read for a reason worth a tab: gh missing, signed out or failing, not a folder that was never on GitHub. */
export const worthSaying = (list: readonly { why: string }[]) => list.some((u) => !/^(Not a Git repository|Not on GitHub)\.$/.test(u.why));

/* ---------- Held while you point at it ---------- */

export type HeldRow = WaitRow & { gone?: true };
/**
  The list as it is drawn while the pointer or the keyboard is on it: the rows it had, each in its place and in its part, with
  what each says now; one that no longer waits stays there, `gone`, until the list is let go. New rows wait beside it
  (`fresh` of them), so nothing moves under a press on its way.
*/
export function heldRows(shown: readonly HeldRow[], now: readonly WaitRow[]): { rows: HeldRow[]; fresh: number } {
  const by = new Map(now.map((r) => [r.key, r]));
  const had = new Set(shown.map((r) => r.key));
  return {
    rows: shown.map((r) => {
      const live = by.get(r.key);
      // Read elsewhere, or waiting for something else by now (it asked, and it is done): what the row was about is over.
      if (!live || live.tab !== r.tab || Boolean(live.seen) !== Boolean(r.seen)) return { ...r, gone: true as const };
      return live;
    }),
    fresh: now.filter((r) => !r.seen && !had.has(r.key)).length,
  };
}

/** How long after a row changed under the pointer, or came, a press is let go by: it was aimed at what was there before. */
export const PRESS_SETTLE = 450;
export const pressCounts = (now: number, movedAt: number) => now - movedAt >= PRESS_SETTLE;

/* ---------- Answering in the row ---------- */

type Ask = Extract<Item, { kind: "approval" }>;
type Fact = { label: string; value: string };
export type RowChoice = { label: string; note?: string; letter?: string; main?: boolean; call: CardCall };
/**
  What a waiting session or bot asks, as its row shows it. `command`: the whole of what would run. `inline`: it is short enough
  to stand in the title. `choices`: the answers one press gives; none when it is read and answered where it was asked.
*/
export type RowAsk = { itemId: string; kind: "approval" | "question" | "plan"; high?: true; /** The agent's own words for what the command does, when they say more than the command. */ says?: string; question?: string; command?: string; inline?: true; /** Set when it can't be shown whole here, so the row offers no yes. */ cut?: true; facts: Fact[]; why?: string; /** The reason is only how the session is set, to ask before commands: the panel under the menu bar item leaves it out. */ usual?: true; choices: RowChoice[] };

/** The most of a command a row shows: past this it is read in the session, since a row never offers a yes to words it cut. */
export const COMMAND_MAX = { chars: 1500, lines: 20 };
/** The longest command that stands in the title, on one line and never one that can't be undone. */
const INLINE_MAX = 56;
/** The longest question a row asks whole, and the most answers it letters. */
const QUESTION_MAX = 400;
const CHOICES_MAX = 4;

/** What a row can't show as it is: characters that draw nothing, or turn the words round, could make a command read as another. */
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;
const squash = (x: string) => x.replace(/\s+/g, " ").trim();

/** Why it came to you, as the ask at the message box says it: what can't be undone first when the risk is high, else the first other reason. */
const whyOf = (it: Ask) => {
  const w = it.risk === "high" ? (it.why?.find((x) => x.kind === "undo") ?? it.why?.[0]) : it.why?.find((x) => x.kind !== "undo");
  return !w ? undefined : w.kind === "undo" ? `Can't be undone: ${w.text}` : w.kind === "level" ? w.text : `It asks because ${w.text}`;
};

/** Whether that reason is only that the session is set to ask before every command: the engine puts it last, after any the command itself gives (runtime.ts whyOf). */
const usualAsk = (t: Thread, it: Ask, command: string | undefined) => {
  const others = it.why?.filter((x) => x.kind !== "undo") ?? [];
  return command !== undefined && it.risk !== "high" && (t.access === "ask" || t.access === "edits") && others.length === 1 && others[0].kind === "level";
};

/**
  What the row asks and the answers it can give, or null when nothing asks. The item is the one the sidebar's rows answer
  (card-live-logic.ts), and each answer is the call the session's own button sends: a yes is that button's plain yes, once, with
  no grant, so nothing here can allow more. A bot's question outlives its turn, so for a chat (`chat`) every turn is looked at.
  Answered in its session: an add-on's card, a plan, several questions or several answers, and anything too long to show whole.
*/
export function rowAskOf(t: Thread, items: Item[], chat = false): RowAsk | null {
  const { ask, question, plan } = waitingOn(t, asksOf(chat ? items : lastTurnOf(items)));
  if (ask) {
    const command = ask.fields.find((f) => f.label === "Command")?.value;
    const facts = ask.fields.filter((f) => f.label !== "Command");
    const whole = [command ?? "", ...facts.map((f) => f.value)].join("\n");
    const fits = whole.length <= COMMAND_MAX.chars && whole.split("\n").length <= COMMAND_MAX.lines && !HIDDEN.test(whole);
    const high = ask.risk === "high";
    const says = ask.says?.trim();
    const yes: RowChoice = { label: "Allow once", main: true, call: { method: "approval.answer", params: { threadId: t.id, itemId: ask.id, allow: true } } };
    return {
      itemId: ask.id,
      kind: "approval",
      ...(high ? { high: true as const } : {}),
      ...(says && squash(says) !== squash(command ?? "") ? { says } : {}),
      ...(command === undefined ? {} : { command }),
      ...(command !== undefined && !high && command.length <= INLINE_MAX && !/[\r\n]/.test(command) && !HIDDEN.test(command) ? { inline: true as const } : {}),
      ...(fits || ask.addon ? {} : { cut: true as const }),
      facts: ask.addon ? [] : facts,
      why: whyOf(ask),
      ...(usualAsk(t, ask, command) ? { usual: true as const } : {}),
      // A secret's card takes its value, or how you allow it, and a sign-in's which login: only the card in its session asks (vault.answer).
      choices: fits && !ask.addon && !ask.secret && !ask.login ? [yes] : [],
    };
  }
  if (question) {
    const q = question.questions[0];
    const alone = question.questions.length === 1 && q && !q.multiSelect && q.options.length > 0 && q.options.length <= CHOICES_MAX && q.question.length <= QUESTION_MAX;
    return {
      itemId: question.id,
      kind: "question",
      question: q?.question,
      facts: [],
      choices: alone ? q.options.map((o, i) => ({ label: o.label, ...(o.description ? { note: o.description } : {}), letter: "ABCD"[i], call: { method: "question.answer", params: { threadId: t.id, itemId: question.id, answers: { [q.question]: o.label } } } })) : [],
    };
  }
  return plan ? { itemId: plan.id, kind: "plan", facts: [], choices: [] } : null;
}

/**
  No, beside the row's yes, in the panel under the menu bar item alone (tray/TrayPanel.tsx): Inbox has the session's card one press
  away, with room there to say why. It is there for every approval, one that can't be shown whole too: a no runs nothing.
*/
export const denyOf = (threadId: string, ask: RowAsk): RowChoice[] => (ask.kind === "approval" ? [{ label: "Deny", call: { method: "approval.answer", params: { threadId, itemId: ask.itemId, allow: false } } }] : []);

/* ---------- Words ---------- */

/** A waiting row's title, and the short command that ends it. `who`: the session's title or the bot's name. */
export function askTitle(who: string, t: Thread, ask: RowAsk | null): { text: string; code?: string } {
  if (t.status === "error") return { text: `${who} ran into a problem` };
  if (t.status === "limited") return { text: `${who} hit its ${!t.agent || planWord(t.agent) ? "plan" : "model"}'s limit` };
  if (ask?.kind === "question" && ask.question) return { text: `${who} asks: ${ask.question}` };
  if (ask?.kind === "plan") return { text: `${who} has a plan for you to read` };
  if (ask?.command !== undefined) return ask.inline ? { text: `${who} wants to run`, code: ask.command } : { text: `${who} wants to run a command` };
  return { text: `${who} asks: ${askWords(t)}` };
}

/**
  The title of a bot that waits for you on a card in its chat rather than in a turn: a plan to read there before it starts, else what
  it asks (which model its work should use, a skill it offers, the bots it suggests), in the words of its row in the Bots list. The
  card has the answers. Undefined when it asks in a turn, or asks nothing.
*/
export function cardTitle(b: Bot, chat: Thread | undefined, tasks: readonly BotTask[], plans: readonly BotPlan[], stops: Stops): string | undefined {
  return cardWords(b, chat, tasks, plans, stops)?.title;
}
/** The same, with what it says apart from the bot's name, for a row that has the name on a line of its own (askLine). */
export function cardWords(b: Bot, chat: Thread | undefined, tasks: readonly BotTask[], plans: readonly BotPlan[], stops: Stops): { title: string; line: string } | undefined {
  if (chat?.status === "waiting" || !botWaits(b, chat, tasks, plans, stops)) return undefined;
  const line = botLine(b, chat, tasks, { plans, ...stops });
  // Not a question of its own: Liner stopped it, and the card in its chat has Go on, or whether it may go on this week.
  if (line.stop) return { title: `${b.name} ${line.stop === "limit" ? `stopped after ${stoppedAt(stops.talks.find((t) => t.botId === b.id) ?? { between: 0 })} messages between bots` : capWords(b.agent)}`, line: line.text };
  // A customer waits, not the bot: their name, and never their words, which are read on the card.
  if (line.customers) return { title: `${b.name}: ${line.text}`, line: line.text };
  return { title: line.plan ? `${b.name} has a plan: who does what` : `${b.name} asks: ${line.text}`, line: line.text };
}

/**
  What a session or a bot wants, under its name in the panel under the menu bar item, where the row is shut until you press it: the
  question itself, a short command, or what the agent says a longer one does. `says` when that is the agent's own words, so an open
  row doesn't say them twice.
*/
export function askLine(t: Thread, ask: RowAsk | null): { text: string; code?: true; says?: true } {
  if (t.status === "error") return { text: "Ran into a problem" };
  if (t.status === "limited") return { text: !t.agent || planWord(t.agent) ? "Hit its plan's limit" : "Hit its model's limit" };
  if (ask?.kind === "question" && ask.question) return { text: ask.question };
  if (ask?.kind === "plan") return { text: "Has a plan for you to read" };
  if (ask?.command !== undefined && ask.inline) return { text: ask.command, code: true };
  if (ask?.says) return { text: ask.says, says: true };
  return { text: ask?.command !== undefined ? "Wants to run a command" : askWords(t) };
}

/** The bot whose chat While you were away opens: the one that did the newest thing in it, else the first that woke. */
function awayBot(v: AwayView, bots: readonly Bot[]): string | undefined {
  const there = (id: string | undefined) => bots.some((b) => b.id === id && !b.retired);
  return [...v.rows].reverse().find((r) => there(r.botId))?.botId ?? v.lanes.find((l) => l.runs.length > 0 && there(l.botId))?.botId;
}
/** "While you were away: Morning check: two things need you, and 2 more", and when it was. */
export function awayWords(v: AwayView): { title: string; when: string } {
  const last = v.rows.at(-1);
  const wakes = v.lanes.reduce((n, l) => n + l.runs.length, 0);
  const more = v.rows.length - 1;
  const said = last ? `${awaySaid(last).replace(/[.\s]+$/, "")}${more > 0 ? `, and ${more} more` : ""}` : `your bots woke ${wakes} ${wakes === 1 ? "time" : "times"}`;
  return { title: `While you were away: ${said}`, when: awayRange(v.from, v.to) };
}

/** A bot's last words on one line, without their markdown marks, cut at a word. */
export function lastWords(text: string, max = 140): string {
  const plain = text.replace(/```[\s\S]*?(```|$)/g, " ").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/^[#>\-*\s]+/gm, "").replace(/[*_`]+/g, "").replace(/\s+/g, " ").trim();
  return plain.length <= max ? plain : `${plain.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/** What a session that only finished says under its title. */
export const finishedWords = (t: Thread) => (t.stopped ? "stopped" : t.pr ? prLine(t.pr) : t.toReview ? `${t.toReview} ${t.toReview === 1 ? "file" : "files"} to review` : "answered");

/** Nothing waits, in one plain line. `tab`: the open one, empty since its last row was answered. */
export const emptyWords = (tab: InboxTab) => (tab === "needs" ? "Nothing needs you." : tab === "ready" ? "Nothing is ready to land." : tab === "bots" ? "Nothing new from your bots." : "Nothing waits for you.");
/** How the open pull requests and issues stand: `whole`, both lists are there from before; `asking`, they are being read, for the first time or because you pressed Look again; `failed`, the last read of one or both didn't go through, and why. */
export type WorkRead = { whole: boolean; asking: boolean; failed?: { what: "both" | "pr" | "issue"; why: string } };
/** What a tab with no row says. All holds the pull requests and issues too, so it says that nothing waits only once they were read, that they couldn't be if so, and meanwhile that they are asked for. */
export function noneSays(tab: InboxTab, work: WorkRead): { state: "asking" | "failed" | "none"; words: string; why?: string } {
  if (tab === "all" && work.asking && (!work.whole || work.failed)) return { state: "asking", words: "Asking for your pull requests and issues" };
  if (tab === "all" && work.failed) return { state: "failed", words: work.failed.what === "both" ? "Your pull requests and issues couldn't be read." : work.failed.what === "pr" ? "Your pull requests couldn't be read." : "Your issues couldn't be read.", why: work.failed.why };
  return { state: "none", words: emptyWords(tab) };
}
