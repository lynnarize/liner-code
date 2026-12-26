/*
  Pause all bots (contracts/src/bot-safety.ts BotsPause): the person's one press that stops every bot of this engine, and Resume.
  Paused, nothing of a bot goes by itself: its running turns stop where they are (not as errors, and not as if the person had
  stopped each one), the agents it left at work in the background stop too, and routines, waits, checks and work in line hold. What
  a bot asked the person stays open, a turn that waits on such an ask stays with it (answered, that one turn goes on), and the
  person's own message to a bot still gets its answer: that wakes only that bot, for that turn. The person's own sessions are never
  touched.

  Kept in <home>/bots-paused.json, written before anything stops, with the turns it cuts and the work it holds. Resume keeps the
  file, marked as resumed, until each bot has gone on from its part of it: the bots go one after another, RESUME_GAP_MS apart, so an
  engine that quits in between finishes the rest as it starts. A bot the person paused on its own keeps its part until they turn it
  on. Each routine's missed times become one run at most (bot-wakes.ts catchUp).

  Bots on the person's servers are told the same by the api (tellServers); one that doesn't answer is told again until it does.
*/
import { stillGoes } from "../../contracts/src/index.ts";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { BotsPause, Thread } from "../../contracts/src/index.ts";
import { writeAtomic } from "./atomic.ts";
import type { Bots, BotsRuntime } from "./bots.ts";
import type { Store } from "./store.ts";

/** How far apart the bots go again after Resume, so everything held doesn't start in one moment. */
export const RESUME_GAP_MS = 4000;
/** How often a server that missed Pause all or Resume is told again. */
export const TELL_AGAIN_MS = 30_000;
/** How long after the engine starts a server that was asked and hadn't answered as it stopped is told once more: its connection comes up first. */
export const ASKED_AGAIN_MS = 5000;
/** What a turn cut by Pause all is told as it goes on. */
export const PAUSED_WORDS = "(From Liner Code: the person paused all bots while you worked, so your turn was stopped where it was, and they have resumed now. Any command or agent you had running was stopped before it finished: run again what you still need. Pick up where you left off, and redo nothing you did already.)";
/** What work in line waits for meanwhile (BotTask.after). */
export const PAUSED_AFTER = "Resume, as all bots are paused";

/** A turn the pause cut, in its session. `agents`: the turn had ended, and agents it left at work were stopped. */
type Cut = { threadId: string; turn: number; agents?: true };
/** A server that hasn't heard the person's last press yet. */
type Owed = { id: string; name: string; on: boolean };
/**
  `resumed`: the person resumed, and what is left here still has to go on. `told`: the servers this pause was told to, which must hear
  Resume. `asked`: those being told of it now, each until it answered or is owed: an engine that quits in between leaves them for the next
  one, which tells them once more and names only those that don't answer it either. `given`: turns it cut that what started them gives again (a routine's run, a message, an answer, what came back from work), so they aren't carried on:
  only what the person wrote there meanwhile waits for Resume.
*/
type Saved = { at: number; stopped: string[]; resumed?: true; cut: Cut[]; given?: Cut[]; held: string[]; owed?: Owed[]; asked?: Owed[]; told?: { id: string; name: string }[] };

export class BotPause {
  private store: Store;
  private runtime: BotsRuntime;
  private bots: Bots;
  private saved?: Saved;
  /** Bots that wait their turn to go again after Resume. */
  private later = new Set<string>();
  /** Sessions the pause stopped that still wind down, each with its end. */
  private winding = new Map<string, Promise<void>>();
  private telling?: NodeJS.Timeout;
  /** Tells a server's engine of a press (api.ts); unset where there are none. */
  tellServer?: (serverId: string, on: boolean) => Promise<unknown>;
  /** For tests. */
  gapMs = RESUME_GAP_MS;
  askedMs = ASKED_AGAIN_MS;

  constructor(bots: Bots, store: Store, runtime: BotsRuntime) {
    this.bots = bots;
    this.store = store;
    this.runtime = runtime;
    this.saved = this.read();
  }

  private get file() {
    return join(this.store.home, "bots-paused.json");
  }
  /** A file that is there and can't be read still means paused: what the person stopped never starts again by a broken save. */
  private read(): Saved | undefined {
    if (!existsSync(this.file)) return undefined;
    try {
      const v = JSON.parse(readFileSync(this.file, "utf8")) as Partial<Saved>;
      const ids = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);
      const cuts = (x: unknown) => (Array.isArray(x) ? (x as Cut[]).filter((c) => c && typeof c.threadId === "string" && typeof c.turn === "number") : []);
      const cut = cuts(v.cut);
      const given = cuts(v.given);
      const servers = (x: unknown) => (Array.isArray(x) ? (x as Owed[]).filter((o) => o && typeof o.id === "string" && typeof o.name === "string" && typeof o.on === "boolean") : []);
      const owed = servers(v.owed);
      const asked = servers(v.asked);
      const told = Array.isArray(v.told) ? v.told.filter((o) => o && typeof o.id === "string" && typeof o.name === "string") : [];
      return { at: typeof v.at === "number" ? v.at : Date.now(), stopped: ids(v.stopped), ...(v.resumed === true ? { resumed: true as const } : {}), cut, ...(given.length ? { given } : {}), held: ids(v.held), ...(owed.length ? { owed } : {}), ...(asked.length ? { asked } : {}), ...(told.length ? { told } : {}) };
    } catch {
      return { at: Date.now(), stopped: [], cut: [], held: [] };
    }
  }
  /** Written whole each time; gone once the person resumed and nothing is left to go on or to tell. */
  private write(s: Saved) {
    if (s.resumed && !s.cut.length && !s.given?.length && !s.held.length && !s.owed?.length) {
      this.saved = undefined;
      return rmSync(this.file, { force: true });
    }
    this.saved = s;
    writeAtomic(this.file, JSON.stringify(s), { sync: true });
  }
  private say() {
    this.store.emit({ type: "bots.pause", pause: this.state ?? null });
  }

  /** What the app is told; undefined while bots run. */
  get state(): BotsPause | undefined {
    const s = this.on ? this.saved! : undefined;
    const missed = s?.owed?.map((o) => o.name) ?? [];
    return s && { at: s.at, stopped: s.stopped, ...(missed.length ? { elsewhere: missed } : {}) };
  }
  get on() {
    return this.saved !== undefined && !this.saved.resumed;
  }
  /** The servers the pause going now was told to, whether they answered or not. */
  get told() {
    return this.saved?.told ?? [];
  }
  /** Whether nothing of this bot goes by itself now: all are paused, or it waits its turn after Resume. */
  holds(botId: string) {
    return this.on || this.later.has(botId);
  }
  /** The bot a thread is of, for as long as it is the bot's: its chat, or work of its that hasn't ended. Work that ended is an ordinary session of the person's. */
  botOf(t: Pick<Thread, "id" | "bot" | "work">): string | undefined {
    if (t.bot !== undefined) return t.bot;
    const task = t.work && this.store.botTasks.find((x) => x.id === t.work!.taskId && x.threadId === t.id);
    return task && (task.state === "working" || task.state === "line") ? task.botId : undefined;
  }
  /** Whether nothing may start by itself in this thread now (runtime.ts botsHeld): its bot is held, or its cut turn is still this file's to carry on. */
  holdsThread(t: Thread) {
    const bot = this.botOf(t);
    return bot !== undefined && (this.holds(bot) || Boolean(this.saved?.cut.some((c) => c.threadId === t.id && c.turn === t.turns)));
  }
  /** Whether a wake's run in this chat was cut by the pause: it is due again on Resume, not stopped (bot-wakes.ts settle). */
  cuts(threadId: string) {
    return this.winding.has(threadId);
  }

  /** Whether a chat's turn is one the pause cut and Resume carries on: nothing else gives it again (bots.ts unheard). */
  cutTurn(threadId: string, turn: number) {
    return Boolean(this.saved?.cut.some((c) => c.threadId === threadId && c.turn === turn));
  }

  /** Whether it is one the pause cut that what started it gives again (a routine's run, what came back from work). */
  gives(threadId: string, turn: number) {
    return Boolean(this.saved?.given?.some((c) => c.threadId === threadId && c.turn === turn));
  }

  /** Whether a turn that ended was cut by the pause and what it was given goes back, to be given again with Resume. */
  gaveBack(threadId: string, end: { turn: number; status: string } | null) {
    return end?.status === "stopped" && this.gives(threadId, end.turn);
  }

  /** Pause all bots. Pressed again it changes nothing. */
  pause(now = Date.now()): BotsPause {
    if (this.on) return this.state!;
    // Paused again before all had gone on: what the last pause left is this one's too.
    const left = this.saved;
    this.later.clear();
    const mine = this.store.threads.filter((t) => this.botOf(t) !== undefined);
    // A turn that waits on the person's answer spends nothing: it stays, with what it asks.
    const going = mine.filter((t) => this.runtime.isRunning(t.id) && t.status !== "waiting");
    // Agents a turn left at work go on spending after it: their session is ended, and goes on with Resume.
    const agents = mine.filter((t) => stillGoes(t) && !this.runtime.isRunning(t.id));
    const held = this.store.botTasks.filter((x) => x.state === "working" && !x.held);
    // A turn a bot woke for by itself is due again as its run; every other cut turn carries on in its chat.
    const woke = new Set(going.filter((t) => this.bots.wakes.liveFor(t.id) || this.bots.givesAgain(t.id)).map((t) => t.id));
    const cut: Cut[] = [...going.filter((t) => !woke.has(t.id)).map((t) => ({ threadId: t.id, turn: t.turns })), ...agents.map((t) => ({ threadId: t.id, turn: t.turns, agents: true as const }))];
    const given: Cut[] = going.filter((t) => woke.has(t.id)).map((t) => ({ threadId: t.id, turn: t.turns }));
    const stops = [...going, ...agents];
    this.write({
      at: now,
      stopped: [...new Set(stops.map((t) => this.botOf(t)!))],
      cut: [...(left?.cut ?? []).filter((c) => !cut.some((x) => x.threadId === c.threadId)), ...cut],
      given: [...(left?.given ?? []).filter((c) => !given.some((x) => x.threadId === c.threadId)), ...given],
      held: [...new Set([...(left?.held ?? []), ...held.map((x) => x.id)])],
      // A server that hadn't heard the last Resume yet is still paused by that press: it must hear the end of this one.
      ...(left?.owed?.length ? { told: left.owed.map(({ id, name }) => ({ id, name })) } : {}),
    });
    // Held, a stopped turn doesn't end its work.
    for (const task of held) this.store.putTask({ ...task, held: true });
    this.store.flush();
    for (const t of stops) this.wind(t);
    this.say();
    this.bots.pump();
    return this.state!;
  }
  /** Stops one session's turn, and what it left at work once that turn has ended. */
  private wind(t: Thread) {
    const was = t.unread;
    if (this.runtime.isRunning(t.id)) this.runtime.stop(t.id, "other");
    const end = (async () => {
      await this.ended(t.id);
      if (stillGoes(this.store.threads.find((x) => x.id === t.id) ?? {})) await this.runtime.endAgents?.(t.id);
      const now = this.store.threads.find((x) => x.id === t.id);
      // The person pressed it, so a turn that ends by it is no news.
      if (now && now.unread && !was && now.status === "done") this.store.patchThread(t.id, { unread: undefined });
    })()
      .catch((e) => console.error("[bots] pause", e))
      .finally(() => this.winding.get(t.id) === end && this.winding.delete(t.id));
    this.winding.set(t.id, end);
  }
  private async ended(threadId: string) {
    for (let i = 0; i < 400 && this.runtime.isRunning(threadId); i++) await new Promise((r) => setTimeout(r, 25).unref?.());
  }

  /** Resume: the bots go again one after another, each from where it was. */
  resume(): null {
    if (!this.on) return null;
    const s = this.saved!;
    const bots = this.store.bots.filter((b) => !b.retired && !b.lives);
    // Those whose turn was cut first, in the order they stopped.
    const order = [...new Set([...s.stopped, ...bots.map((b) => b.id)])].filter((id) => bots.some((b) => b.id === id));
    this.later = new Set(order);
    // Work in line no longer waits for Resume, also a bot's that is paused on its own: what it waits for now is said as the lines move.
    for (const t of this.store.botTasks) if (t.state === "line" && t.after === PAUSED_AFTER) this.store.putTask({ ...t, after: undefined });
    // Nothing waits for a bot that was deleted or moved away meanwhile.
    const mine = this.mineOf(order);
    // Each server that was told of the pause is owed its end until it has heard it (tellServers), also when Liner Code quits before it answers.
    const owed = s.told?.map((t) => ({ ...t, on: false }));
    this.write({ ...s, resumed: true, cut: s.cut.filter(mine.cut), given: s.given?.filter(mine.cut), held: s.held.filter(mine.held), owed: owed?.length ? owed : undefined, asked: undefined, told: undefined });
    this.say();
    // What each routine missed becomes one run, or none, as it says; its turn still waits for its bot below. Checks go one by one.
    this.bots.wakes.catchUp(this.store.botRoutines, this.bots.wakes.now(), "while all bots were paused");
    this.bots.wakes.spreadChecks();
    this.goes(order);
    return null;
  }
  /** Lets bots go, in turn; the first at once. */
  private goes(order: string[], first = 0) {
    order.forEach((id, i) => {
      const at = first + i * this.gapMs;
      if (!at) return void this.release(id);
      setTimeout(() => void this.release(id), at).unref?.();
    });
  }
  /** Which cut turns and held work are these bots'. */
  private mineOf(ids: string[]) {
    const of = new Set(ids);
    return {
      cut: (c: Cut) => {
        const t = this.store.threads.find((x) => x.id === c.threadId);
        const bot = t && this.botOf(t);
        return bot !== undefined && of.has(bot);
      },
      held: (id: string) => of.has(this.store.botTasks.find((x) => x.id === id)?.botId ?? ""),
    };
  }

  /**
    One bot goes again: its cut turns carry on, held work is briefed, goes on or ends as it stands, and what waited is given; then
    its part leaves the file. One paused on its own keeps its part until the person turns it on (turnedOn).
  */
  private async release(botId: string) {
    const mine = this.mineOf([botId]);
    // Resumed while a turn it cut still winds down: that turn ends first, or it would neither go on nor be over.
    for (const [id, end] of this.winding) if (this.store.threads.some((t) => t.id === id && this.botOf(t) === botId)) await end;
    // Paused again meanwhile, that pause has its part. As the engine goes down nothing can go on any more: its part waits for the next one.
    if (this.on || this.bots.goingDown) return;
    this.later.delete(botId);
    const b = this.store.bots.find((x) => x.id === botId);
    if (!b || b.retired || b.lives || b.paused) return;
    const went = new Set<string>();
    for (const c of (this.saved?.cut ?? []).filter(mine.cut)) {
      const t = this.store.threads.find((x) => x.id === c.threadId)!;
      if (t.turns !== c.turn || this.runtime.isRunning(t.id)) continue;
      const mark = this.store.timeline(t.id).findLast((x) => x.kind === "turn");
      // The person stopped what it is part of meanwhile (bots.talk.stop): Go on carries it on.
      if (this.bots.stopHolds(t)) continue;
      // Or had stopped that very turn as they paused: it stays stopped.
      if (this.bots.asks.stopHeard(c.threadId, c.turn)) continue;
      if (!c.agents && (mark?.kind !== "turn" || mark.status !== "stopped")) continue;
      if (this.runtime.goOn?.(t.id, PAUSED_WORDS)) went.add(t.id);
    }
    for (const id of (this.saved?.held ?? []).filter(mine.held)) {
      const task = this.store.botTasks.find((x) => x.id === id);
      if (!task?.held || !this.bots.asks.mayStart(task)) continue;
      const { held: _h, ...rest } = task;
      this.store.putTask(rest);
      const t = task.threadId ? this.store.threads.find((x) => x.id === task.threadId) : undefined;
      if (!t || went.has(t.id)) continue;
      if (!this.bots.briefed(t, task.id)) void this.bots.brief(task.id).catch((e) => console.error("[bots] brief", e));
      else this.bots.endIfOver(this.store.botTasks.find((x) => x.id === id)!);
    }
    // On disk before its part leaves the file, so a crash here never leaves work held with nothing to let it go.
    this.store.flush();
    const given = (this.saved?.given ?? []).filter(mine.cut);
    if (this.saved) this.write({ ...this.saved, cut: this.saved.cut.filter((c) => !mine.cut(c)), given: this.saved.given?.filter((c) => !mine.cut(c)), held: this.saved.held.filter((id) => !mine.held(id)) });
    // What the person wrote while such a turn went goes first: that turn doesn't carry on, and what gives it again can't while a message waits there.
    // Not what their own Stop kept there just before they paused.
    for (const c of given) if (!this.bots.asks.stopHeard(c.threadId, c.turn) && this.store.threads.find((t) => t.id === c.threadId)?.turns === c.turn && !this.runtime.isRunning(c.threadId)) this.runtime.releaseQueue?.(c.threadId);
    for (const t of this.store.threads) if (this.botOf(t) === botId) this.runtime.letGo?.(t.id);
    this.bots.deliver(botId, true);
    this.bots.pump();
  }
  /** The person turned a bot on (bots.update): what the last pause cut or holds of it goes on now, unless all are paused. */
  turnedOn(botId: string) {
    if (!this.on && !this.later.has(botId)) void this.release(botId);
  }

  /**
    As the engine starts, before the bots look at their work. Paused: work a crash left unheld is held too, so a turn the restart cut
    doesn't end it. Resumed, with bots that hadn't gone yet: they go now, in turn. `again`: chats whose cut turn is given again by what
    started it (bots.ts start).
  */
  started(again: ReadonlySet<string> = new Set()) {
    const s = this.saved;
    if (!s) return;
    if (s.resumed) {
      // What was left for a bot deleted or moved away since is nobody's.
      const all = this.mineOf(this.store.bots.filter((b) => !b.retired && !b.lives).map((b) => b.id));
      this.write({ ...s, cut: s.cut.filter(all.cut), given: s.given?.filter(all.cut), held: s.held.filter(all.held) });
      const order = [...new Set(this.store.bots.filter((b) => !b.retired && !b.lives).map((b) => b.id))].filter((id) => {
        const mine = this.mineOf([id]);
        return s.cut.some(mine.cut) || s.given?.some(mine.cut) || s.held.some(mine.held);
      });
      this.later = new Set(order);
      // A moment on, once the bots have started.
      this.goes(order, 1);
    } else {
      const loose = this.store.botTasks.filter((x) => x.state === "working" && !x.held);
      if (loose.length) {
        const cut = loose.flatMap((x) => {
          const t = this.store.threads.find((y) => y.id === x.threadId);
          return t && !s.cut.some((c) => c.threadId === t.id) ? [{ threadId: t.id, turn: t.turns }] : [];
        });
        this.write({ ...s, held: [...new Set([...s.held, ...loose.map((x) => x.id)])], cut: [...s.cut, ...cut] });
        for (const x of loose) this.store.putTask({ ...x, held: true });
      }
      this.keepCut(again);
    }
    // One that was asked and never answered may still run its bots. It is told with the rest that are owed it, and named only if it doesn't answer this time.
    const asked = this.on ? (this.saved?.asked ?? []) : [];
    if (!asked.length) return this.tellAgain();
    clearTimeout(this.telling);
    this.telling = setTimeout(() => this.on && void this.tellServers(true, [...asked, ...(this.saved?.owed ?? []).filter((o) => !asked.some((a) => a.id === o.id))].map(({ id, name }) => ({ id, name }))), this.askedMs);
    this.telling.unref?.();
  }

  /**
    Turns the person's own messages began while all were paused, which the engine went in: nothing of a bot carries on while it is held, so
    they go on with Resume, as those the pause cut do. Not one that waited on the person (its card went with it), as after any restart, nor
    any where Settings says cut work stays where it stopped.
  */
  private keepCut(again: ReadonlySet<string>) {
    const s = this.saved!;
    if (this.store.settings.continueAfterRestart === false) return;
    const cut: Cut[] = [];
    const given: Cut[] = [];
    for (const t of this.store.threads) {
      if (this.botOf(t) === undefined || this.runtime.isRunning(t.id) || [...s.cut, ...(s.given ?? [])].some((c) => c.threadId === t.id && c.turn === t.turns)) continue;
      const of = this.store.timeline(t.id).filter((x) => x.turn === t.turns);
      const mark = of.find((x) => x.kind === "turn");
      // The engine went in it: it has no length (store.ts timeline).
      if (mark?.kind !== "turn" || mark.status !== "stopped" || mark.seconds !== undefined || mark.at < s.at) continue;
      if (of.some((x) => (x.kind === "approval" || x.kind === "question" || x.kind === "proposal") && x.state === "expired")) continue;
      (again.has(t.id) || this.bots.asks.turnWas(t.id, t.turns) ? given : cut).push({ threadId: t.id, turn: t.turns });
    }
    const others = (list: Cut[] | undefined) => (list ?? []).filter((c) => ![...cut, ...given].some((x) => x.threadId === c.threadId));
    if (cut.length || given.length) this.write({ ...s, cut: [...others(s.cut), ...cut], given: [...others(s.given), ...given] });
  }

  /**
    The person's press, told to each server that has bots of theirs. Answers the names of those that didn't hear it: they are kept,
    and told again every TELL_AGAIN_MS until they do, also after a restart.
  */
  async tellServers(on: boolean, servers: { id: string; name: string }[]): Promise<string[]> {
    const missed: Owed[] = [];
    // Kept before they are told: one may do it and its answer be lost.
    const others = <T extends { id: string }>(list: T[] | undefined, than = servers) => (list ?? []).filter((t) => !than.some((s) => s.id === t.id));
    const left = (list: Owed[]) => (list.length ? list : undefined);
    if (on && this.on && servers.length) this.write({ ...this.saved!, told: [...others(this.told), ...servers], asked: [...others(this.saved!.asked), ...servers.map((s) => ({ ...s, on }))] });
    await Promise.all(servers.map(async (s) => {
      try {
        if (!this.tellServer) throw new Error("no servers");
        await this.tellServer(s.id, on);
        // It heard: nothing is left to tell it, whenever the others answer.
        if (this.on && on && this.saved!.asked?.some((x) => x.id === s.id)) this.write({ ...this.saved!, asked: left(others(this.saved!.asked, [s])) });
      } catch {
        missed.push({ ...s, on });
      }
    }));
    // Pressed the other way meanwhile: that press tells them itself.
    if (this.on !== on) return [];
    if (this.saved || missed.length) this.write({ ...(this.saved ?? { at: Date.now(), stopped: [], resumed: true, cut: [], held: [] }), owed: left(missed), ...(this.saved?.asked ? { asked: left(others(this.saved.asked)) } : {}) });
    if (on) this.say();
    this.tellAgain();
    return missed.map((s) => s.name);
  }
  private tellAgain() {
    clearTimeout(this.telling);
    if (!this.saved?.owed?.length) return;
    this.telling = setTimeout(() => void this.retell(), TELL_AGAIN_MS);
    this.telling.unref?.();
  }
  /** Tells the servers that missed the last press again. */
  async retell() {
    const owed = this.saved?.owed ?? [];
    if (owed.length) await this.tellServers(owed[0].on, owed.map(({ id, name }) => ({ id, name })));
  }
}
