/*
  A bot's backup model: when its own model's plan is at the line kept for the person (WAKE_PLAN_KEEP), or its tool answers that it is
  out, the bot goes on with a model on another plan, says so once in its chat, and comes back by itself when its plan resets.
  "None", which is what a bot has until the person picks one, keeps what always was: it waits for the reset.

  The rules it holds to:
  - Never in the middle of a turn: its chat moves only while no turn goes there. Work already in a session stays with the tool it
    started on; only the chat and new work use the backup.
  - Never more than before: the chat and new sessions keep their own access level, whichever tool runs them.
  - Never on a lost sign-in or any other error, which still asks the person, and never to a tool that isn't ready or signed in.
  - Never past the backup's own limit: with both at the line, the bot waits as with none.
  - An API endpoint, or a model OpenCode runs on a key, has no plan: only its service's answer that it is at its limit moves the
    bot, which says so in those words, and tries its own model again an hour on.
  - The conversation goes over as the note any switch of tool sends (runtime.ts handoff): the session it had is another tool's.

  Usage is what the tools themselves say (api.ts limits), as the rest of the app has it.
*/
import type { BackupChoice, BackupWhy, Bot, LimitWindow, OnBackup, ProviderId, ProviderInfo, ToolLimits } from "../../contracts/src/index.ts";
import { BOT_RUNS_ON, botRuns, mayRunBots, hostedName, LIMIT_AGAIN_MS, limitKey, planWord, runsBots, samePlan, sameTool, splitModel, WAKE_PLAN_KEEP, windowsOf } from "../../contracts/src/index.ts";
import type { Bots, BotsRuntime } from "./bots.ts";
import { uid, type Store } from "./store.ts";

const providerOf = (agent: string) => /^@([\w.-]+):/.exec(agent)?.[1] ?? "";
/** The model a bot runs on now: its own, or its backup while it is on it. */
export const agentNow = (b: Pick<Bot, "agent" | "onBackup">) => b.onBackup?.model ?? b.agent;
/** Before its reset a plan counts as having room again only at or under this share. */
const WELL_UNDER = 70;
/** A reset this much later than the one the bot waited for is another window's, not the same one said a little differently. */
const NEW_WINDOW_MS = 3_600_000;

/** The fullest window of a plan at the line, whose reset hasn't passed; undefined under it. */
export function atLine(windows: readonly LimitWindow[], now: number): LimitWindow | undefined {
  return windows.filter((w) => w.usedPercent >= WAKE_PLAN_KEEP && !(w.resetsAt !== undefined && w.resetsAt <= now)).sort((x, y) => (y.resetsAt ?? 0) - (x.resetsAt ?? 0) || y.usedPercent - x.usedPercent)[0];
}

export class BotBackup {
  private bots: Bots;
  private store: Store;
  private runtime: BotsRuntime;
  /** Each tool's plan as last heard (the app's own readings). */
  private plans = new Map<string, ToolLimits>();
  now = () => Date.now();

  constructor(bots: Bots, store: Store, runtime: BotsRuntime) {
    this.bots = bots;
    this.store = store;
    this.runtime = runtime;
    store.on((e) => {
      if (e.type === "limits") {
        for (const t of e.tools) this.plans.set(t.provider, t);
        this.lookAll();
      }
      // Its chat ran out in the middle of an answer: looked at once that turn has wound down.
      if (e.type === "thread" && e.thread.bot !== undefined && e.thread.status === "limited") queueMicrotask(() => this.later(e.thread.bot!));
    });
  }
  private later(botId: string) {
    const b = this.store.bots.find((x) => x.id === botId);
    if (b && !this.chats(b).some((id) => this.runtime.isRunning(id))) this.look(botId);
  }

  /** The backup a bot would use: its own pick, else the one for every bot; nothing for "none", for its own model, or a tool a bot can't run on. */
  of(b: Bot): string | undefined {
    const pick = b.backup ?? this.store.settings.botBackup;
    if (!pick || pick === "none" || pick === b.agent) return undefined;
    return this.can(providerOf(pick) as ProviderId) ? pick : undefined;
  }
  /** Whether a bot may run on a tool, by its id; an agent you added also has to say so where it was found (runsBots). */
  private can(provider: ProviderId) {
    const infos = this.runtime.providerInfo as ProviderInfo[];
    return botRuns(provider) || (mayRunBots(provider) && infos.some((p) => p.id === provider && runsBots(p)));
  }
  /** Whether a chat is a bot's that has a backup, so the session's own Carry on at a limit leaves it to this (runtime.ts). */
  covers(botId: string | undefined) {
    const b = botId === undefined ? undefined : this.store.bots.find((x) => x.id === botId);
    return Boolean(b && !b.retired && this.of(b));
  }

  private chats(b: Bot) {
    return [b.threadId, ...this.bots.groups.chatsOf(b.id)];
  }
  /** Whether a tool can take the bot now: here, signed in as far as it says, not out, and under its own line. */
  private ready(agent: string) {
    const provider = providerOf(agent);
    const p = this.runtime.providerInfo.find((x) => x.id === provider) as { available: boolean; signedIn?: boolean } | undefined;
    if (!p?.available || p.signedIn === false) return false;
    const now = this.now();
    return (this.runtime.limitedTill?.(limitKey(agent)) ?? 0) <= now && !atLine(windowsOf(this.plans.get(provider), agent), now);
  }

  lookAll() {
    for (const b of [...this.store.bots]) if (!b.retired && !b.lives) this.look(b.id);
  }
  /**
    Whether the bot moved now, to its backup or back: looked at as plans are heard, as its chat runs out, before a wake or new work,
    and at the engine's beat. Nothing moves while a turn of its goes in any of its chats.
  */
  look(botId: string): boolean {
    const b = this.store.bots.find((x) => x.id === botId);
    // Paused, it moves once it may go again: moving would start what waits.
    if (!b || b.retired || b.lives || b.paused || this.bots.pause.holds(b.id) || this.chats(b).some((id) => this.runtime.isRunning(id))) return false;
    return b.onBackup ? this.maybeBack(b) : this.maybeGo(b);
  }

  /**
    The model a reply to a customer is written by now (telegram/draft.ts), as its chat would run: moved to its backup, or back, where
    that is due. While a turn goes in its chat nothing moves it, so one reply is then written by the backup without moving. Nothing
    when neither has usage left. The line kept for the person doesn't stop a customer's reply on a bot with no backup: only being out does.
    `busy`: one that was just asked and couldn't answer now, so the other of the two is given if there is one.
  */
  forReply(botId: string, busy?: string): string | undefined {
    this.look(botId);
    const b = this.store.bot(botId);
    const now = this.now();
    const on = agentNow(b);
    if (on !== busy && (this.runtime.limitedTill?.(limitKey(on)) ?? 0) <= now) return on;
    const to = b.onBackup ? b.agent : this.of(b);
    return to && this.ready(to) ? to : undefined;
  }

  private maybeGo(b: Bot): boolean {
    const now = this.now();
    const to = this.of(b);
    if (!to || (b.backupOff ?? 0) > now) return false;
    const provider = providerOf(b.agent);
    const chat = this.store.threads.find((t) => t.id === b.threadId);
    const w = atLine(windowsOf(this.plans.get(provider), b.agent), now);
    const till = Math.max(this.runtime.limitedTill?.(limitKey(b.agent)) ?? 0, chat?.status === "limited" ? (chat.limit?.until ?? 0) : 0);
    const out = till > now || (chat?.status === "limited" && !chat.limit?.until);
    if (!w && !out) return false;
    if (!this.ready(to)) return false;
    // The later of the two moments: a plan out for five hours and at its week's line comes back with the week.
    const until = Math.max(till, w?.resetsAt ?? 0) || undefined;
    this.move(b, { model: to, since: now, why: out ? "limit" : "plan", ...(w ? { percent: Math.round(w.usedPercent), label: w.label } : {}), ...(until ? { until } : {}) });
    return true;
  }
  private maybeBack(b: Bot): boolean {
    const now = this.now();
    const on = b.onBackup!;
    const provider = providerOf(b.agent);
    const plan = this.plans.get(provider);
    const windows = windowsOf(plan, b.agent);
    if ((this.runtime.limitedTill?.(limitKey(b.agent)) ?? 0) > now || atLine(windows, now)) return false;
    // No time was said and no plan is there to read, as with a sign-in that bills by the token, whichever tool it is: an hour on, its own model is tried again.
    if (on.until === undefined && !windows.length) return now - on.since >= LIMIT_AGAIN_MS ? (this.back(b), true) : false;
    // Its reset passed. Before that, or where the tool named none, only a reading since that shows a window begun afresh, or a plan
    // well under the line: one that wavers round it (90, 89.6) would move the bot back and forth.
    if (on.until === undefined || on.until > now) {
      if (!plan || plan.at <= on.since || !windows.length) return false;
      const afresh = on.until !== undefined && windows.some((w) => (on.label === undefined || w.label === on.label) && (w.resetsAt ?? 0) > on.until! + NEW_WINDOW_MS);
      if (!afresh && Math.max(...windows.map((w) => (w.resetsAt !== undefined && w.resetsAt <= now ? 0 : w.usedPercent))) > WELL_UNDER) return false;
    }
    this.back(b);
    return true;
  }

  private move(b: Bot, on: OnBackup) {
    this.store.putBot({ ...b, onBackup: on, updatedAt: this.now() });
    this.say(b, { to: on.model, from: b.agent, why: on.why, percent: on.percent, label: on.label, until: on.until });
    this.rechat(b.id);
  }
  private back(b: Bot, off?: number) {
    const on = b.onBackup!;
    const { onBackup: _o, backupOff: _f, ...rest } = b;
    this.store.putBot({ ...rest, ...(off ? { backupOff: off } : {}), updatedAt: this.now() });
    this.say(b, { to: b.agent, from: on.model, why: on.why, back: true });
    this.rechat(b.id);
  }
  private say(b: Bot, x: { to: string; from: string; why: BackupWhy; percent?: number; label?: string; until?: number; back?: true }) {
    const chat = this.store.threads.find((t) => t.id === b.threadId);
    if (!chat) return;
    const clean = Object.fromEntries(Object.entries({ percent: x.percent, label: x.label, until: x.until, back: x.back }).filter(([, v]) => v !== undefined));
    this.store.putItem(chat.id, { kind: "botbackup", id: uid("it"), turn: chat.turns, at: this.now(), to: x.to.replace(/^@/, ""), from: x.from.replace(/^@/, ""), why: x.why, ...clean });
    this.telling.add(chat.id);
  }

  /** The bot's chats take the model it runs on now; one the old plan cut goes on where it was, and what waited for that plan is due. Their access stays as it is. */
  private rechat(botId: string) {
    const b = this.store.bot(botId);
    const agent = agentNow(b);
    // Its own model on another account of the tool takes the same levels, though its plan is another.
    const same = samePlan(agent, b.agent) || (sameTool(agent, b.agent) && splitModel(agent).model === splitModel(b.agent).model);
    for (const id of this.chats(b)) {
      const t = this.store.threads.find((x) => x.id === id);
      if (!t) continue;
      const cut = t.status === "limited";
      // A level of effort is its own model's: the backup starts at its tool's own.
      this.store.patchThread(id, { agent, model: undefined, effort: b.onBackup && !same ? undefined : b.effort, usage: { ...t.usage, contextWindow: undefined }, ...(cut ? { status: "idle" as const, limit: undefined } : {}) });
      void this.runtime.retool(id).catch(() => {});
      // Not a turn whose words come again by themselves (another bot's message, what its work brought back): it would answer twice.
      if (cut && id === b.threadId && !this.bots.wakes.waitsIn(b.id) && !this.bots.comesAgain(id, t.turns)) this.runtime.goOn?.(id, `(From Liner Code: your last turn stopped as ${planWord(b.agent) ? "its plan ran out" : "its model reached its limit"}. You go on now with another model, with the conversation so far.)`, this.filesCut(id, t.turns));
      // Where nothing carries on here, what the person wrote meanwhile goes now: nothing else would send it, and nothing is given to a chat with a message waiting.
      if (cut && id === b.threadId) (this.runtime.releaseQueue?.(id), this.runtime.letGo?.(id));
    }
    this.bots.wakes.goNow(b.id);
    queueMicrotask(() => {
      this.bots.deliver(b.id, true);
      this.bots.pump(b.id);
    });
  }

  /** What the person attached to the messages the limit cut, of a turn cut again on the other model too: the note of the conversation names them, but the model that takes over has to be given them. */
  private filesCut(id: string, turn: number): string[] {
    const items = this.store.timeline(id);
    const cut = new Set(items.flatMap((x) => (x.kind === "limit" ? [x.turn] : [])));
    const before = items.findLast((x) => x.kind === "turn" && x.turn < turn && !cut.has(x.turn))?.turn ?? 0;
    return [...new Set(items.flatMap((x) => (x.kind === "user" && !x.from && x.turn > before ? (x.files ?? []) : [])))];
  }

  /** Chats whose bot hasn't heard yet that it moved: told with its next turn, once. */
  private telling = new Set<string>();
  noteFor(threadId: string): string | undefined {
    if (!this.telling.delete(threadId)) return undefined;
    const row = this.store.timeline(threadId).findLast((x) => x.kind === "botbackup");
    if (row?.kind !== "botbackup") return undefined;
    const label = this.label(row.to);
    const plan = planWord(row.back ? row.to : row.from);
    if (row.back) return `(From Liner Code, information only: ${plan ? "your plan has reset" : "your own model is tried again"}, so you are back on ${label}, your own model. The person sees a line that says so.)`;
    const why = plan ? `${plan} ${row.why === "limit" ? "ran out" : `is at ${row.percent ?? WAKE_PLAN_KEEP}%`}` : `${this.label(row.from)}, your own model, reached its limit`;
    return `(From Liner Code, information only: ${why}, so you go on with your backup, ${label}, until it ${plan ? "resets" : "answers again"}. The person sees a line that says so; you may say it in a sentence once.)`;
  }
  private label(ref: string) {
    const i = ref.indexOf(":");
    const p = this.runtime.providerInfo.find((x) => x.id === ref.slice(0, i)) as { models?: { id: string; label: string }[] } | undefined;
    return p?.models?.find((m) => m.id === ref.slice(i + 1))?.label ?? hostedName(ref.slice(i + 1)) ?? ref.slice(i + 1);
  }

  /* The person's presses (api.ts). */

  /** bots.backup: its backup, "none", or null for the one every bot has; `back`: Switch back now, which holds until the plan resets. */
  set(p: { id: string; to?: string | null; back?: true }): Bot {
    const b = this.bots.live(p.id);
    if (p.back) {
      if (!b.onBackup) throw new Error(`${b.name} is on its own model already.`);
      if (this.chats(b).some((id) => this.runtime.isRunning(id))) throw new Error(`${b.name} is in the middle of a turn. Switch it back when it is done.`);
      // Until the reset, or for five hours where the tool named none: the press isn't undone by the next reading.
      this.back(b, b.onBackup.until ?? this.now() + 5 * 3_600_000);
      return this.store.bot(b.id);
    }
    if (p.to === undefined) return b;
    if (p.to !== null && p.to !== "none") this.check(p.to, b);
    const { backup: _b, backupOff: _f, ...rest } = b;
    this.store.putBot({ ...rest, ...(p.to === null ? {} : { backup: p.to }), updatedAt: this.now() });
    // Its backup changed while it is on one: back to its own, and then to the new one if that is still needed.
    const now = this.store.bot(b.id);
    if (now.onBackup && this.of(now) !== now.onBackup.model && !this.chats(now).some((id) => this.runtime.isRunning(id))) this.back(now);
    this.look(b.id);
    return this.store.bot(b.id);
  }
  /** A model that may be a backup: of a tool bots can run on, as a bot's own is. */
  check(ref: string, b?: Bot) {
    const m = /^@([\w.-]+):(.+)$/.exec(String(ref));
    if (!m || !this.can(m[1] as ProviderId)) throw new Error(`A backup is a model of ${BOT_RUNS_ON}, as a bot's own model is.`);
    if (b && ref === b.agent) throw new Error("That is its own model already.");
    return ref;
  }

  /** What the picker offers: models on another plan first, then its own plan's, which run out together with it. */
  choices(p: { id?: string } = {}): BackupChoice[] {
    const b = p.id ? this.store.bots.find((x) => x.id === p.id) : undefined;
    const now = this.now();
    const own = b ? providerOf(b.agent) : undefined;
    const ownName = b ? this.label(b.agent.replace(/^@/, "")) : "";
    const infos = this.runtime.providerInfo as ProviderInfo[];
    const rows = infos.filter((x) => runsBots(x) && x.available).flatMap((x) => (x.models ?? []).filter((m) => !b || `@${x.id}:${m.id}` !== b.agent).map((m): BackupChoice => {
      const other = x.id !== own || !samePlan(`@${x.id}:${m.id}`, b!.agent);
      const plan = this.plans.get(x.id);
      const used = Math.max(-1, ...windowsOf(plan, `@${x.id}:${m.id}`).map((w) => (w.resetsAt !== undefined && w.resetsAt <= now ? 0 : w.usedPercent)));
      const tool = x.label ?? x.id;
      const named = planWord(`@${x.id}:${m.id}`, plan?.plan);
      const note = x.signedIn === false ? `${tool} · not signed in` : !other ? `Runs out together with ${ownName}` : used >= 0 ? `${tool} · ${named ?? "its limit"}, ${Math.round(used)}% used` : tool;
      return { model: `@${x.id}:${m.id}`, label: m.label, other, note };
    }));
    return [...rows.filter((r) => r.other), ...rows.filter((r) => !r.other)];
  }
}
