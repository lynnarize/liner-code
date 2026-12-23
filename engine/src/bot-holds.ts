/*
  Who holds what: a bot that waits for something another one uses, only for the things Liner really knows about.

  The Browser: each session has pages of its own there, but every page shares one set of sign-ins and saved data for this Mac's
  addresses, so two bots at work in it would change each other's pages. Bots' work uses it one at a time: the next bot's call
  waits, in the order they came, and goes by itself once the one before it ends its turn or hasn't touched it for BROWSER_REST_MS.
  The person's own sessions never wait and are never waited for.

  A project's own folder: work that can't have a copy waits while another session works there (bots.ts folderHolder), and is listed
  here with whose it is.

  Kept in memory alone: after a restart no turn holds anything. The app hears the whole list as it changes (bots.holds).
*/
import type { BotHold, Thread } from "../../contracts/src/index.ts";
import type { Bots } from "./bots.ts";
import { uid, type Store } from "./store.ts";

/** A bot that hasn't touched the Browser for this long is done with it (the app lets a hidden Browser go after as long). */
export const BROWSER_REST_MS = 2 * 60_000;
/** The longest a call waits for it: a tool waits half an hour on one call of Liner's at most. */
export const BROWSER_WAIT_MS = 20 * 60_000;
/** What a call that didn't get the Browser answers its bot. */
const STOP_WAITING = "The person told you not to wait for the Browser. Do what you can without it, and say in your report what you couldn't check.";
const TOO_LONG = "Another bot has been using the Browser for a long time, so this call gave up waiting. Do other work first and try again later, or say in your report what you couldn't check.";

/** `calls`: its calls to the Browser that haven't answered yet; it never loses the Browser in the middle of one. */
type Holder = { threadId: string; botId: string; title: string; since: number; used: number; calls: number };
type Waiter = { id: string; threadId: string; botId: string; taskId: string; since: number; go: (words?: string) => void };

export class BotHolds {
  private bots: Bots;
  private store: Store;
  private holder?: Holder;
  private line: Waiter[] = [];
  private timer?: NodeJS.Timeout;
  private said = "[]";
  private folderSince = new Map<string, number>();
  /** For tests. */
  now = () => Date.now();
  restMs = BROWSER_REST_MS;
  waitMs = BROWSER_WAIT_MS;

  constructor(bots: Bots, store: Store) {
    this.bots = bots;
    this.store = store;
    store.on((e) => {
      // A turn that ended (or a session that went) holds nothing and waits for nothing.
      const id = e.type === "thread" && e.thread.status !== "running" && e.thread.status !== "waiting" ? e.thread.id : e.type === "thread.removed" ? e.id : undefined;
      if (id === undefined) return;
      for (const w of this.line.filter((x) => x.threadId === id)) this.drop(w, STOP_WAITING);
      if (this.holder?.threadId === id) this.free();
    });
  }

  /** The bot whose work a session is, while that work goes; a group's helper is a plain session. */
  private work(t: Thread | undefined) {
    if (!t?.work || t.work.helper) return undefined;
    const task = this.store.botTasks.find((x) => x.id === t.work!.taskId && x.threadId === t.id && x.state === "working");
    return task && { botId: task.botId, taskId: task.id, title: task.title };
  }

  /**
    A call to the Browser from a session (agent-tools.ts): at once for the person's own sessions and for the bot that has it; another
    bot's waits its turn. Answers with what to tell the bot when it doesn't get it. `gone`: its caller let go of the call.
  */
  async browser(threadId: string, gone?: AbortSignal): Promise<string | undefined> {
    const t = this.store.threads?.find((x) => x.id === threadId);
    const w = this.work(t);
    if (!t || !w) return undefined;
    const now = this.now();
    if (this.holder && this.holder.threadId !== threadId && this.rested(now)) this.free();
    if (!this.holder || this.holder.threadId === threadId) {
      this.holder = { threadId, botId: w.botId, title: w.title, since: this.holder?.since ?? now, used: now, calls: (this.holder?.calls ?? 0) + 1 };
      return undefined;
    }
    return new Promise<string | undefined>((resolve) => {
      const waiter: Waiter = { id: uid("hold"), threadId, botId: w.botId, taskId: w.taskId, since: now, go: (words) => (clearTimeout(late), gone?.removeEventListener("abort", left), resolve(words)) };
      const late = setTimeout(() => this.drop(waiter, TOO_LONG), this.waitMs);
      late.unref?.();
      const left = () => this.drop(waiter, STOP_WAITING);
      gone?.addEventListener("abort", left, { once: true });
      this.line.push(waiter);
      if (gone?.aborted) return left();
      this.watch();
      this.tell();
    });
  }

  /** A call that `browser` let through has its answer (agent-tools.ts): the rest starts from here. */
  done(threadId: string) {
    if (this.holder?.threadId !== threadId) return;
    this.holder = { ...this.holder, used: this.now(), calls: Math.max(0, this.holder.calls - 1) };
  }
  private rested(now: number) {
    return !this.holder || (!this.holder.calls && now - this.holder.used >= this.restMs);
  }

  private drop(w: Waiter, words: string) {
    if (!this.line.includes(w)) return;
    this.line = this.line.filter((x) => x !== w);
    w.go(words);
    this.tell();
  }
  /** The Browser is free: the next in line has it. */
  private free() {
    this.holder = undefined;
    const next = this.line.shift();
    if (next) this.give(next);
    else clearInterval(this.timer);
    this.tell();
  }
  private give(w: Waiter) {
    const now = this.now();
    this.holder = { threadId: w.threadId, botId: w.botId, title: this.store.botTasks.find((x) => x.id === w.taskId)?.title ?? "", since: now, used: now, calls: 1 };
    w.go();
  }
  /** While someone waits, looks whether the one that has it still uses it. */
  private watch() {
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (!this.line.length) return clearInterval(this.timer);
      if (!this.holder || this.rested(this.now())) this.free();
    }, Math.min(5000, this.restMs));
    this.timer.unref?.();
  }

  /** Whether a session's running turn waits here, so its silence isn't a stuck tool's (bot-stuck.ts). */
  waiting(threadId: string) {
    return this.line.some((w) => w.threadId === threadId);
  }

  /** What bots wait for now: the Browser in line order, then the folders. */
  list(): BotHold[] {
    const h = this.holder;
    const browser = h ? this.line.map((w): BotHold => ({ id: w.id, botId: w.botId, taskId: w.taskId, threadId: w.threadId, what: "browser", by: { threadId: h.threadId, title: h.title, botId: h.botId, since: h.since }, since: w.since })) : [];
    const seen = new Set<string>();
    const folders = this.store.botTasks.filter((x) => x.state === "line" && x.inFolder).flatMap((task): BotHold[] => {
      const by = this.bots.folderHolder(task);
      if (!by) return [];
      const id = `folder_${task.id}`;
      seen.add(id);
      const since = this.folderSince.get(id) ?? this.now();
      this.folderSince.set(id, since);
      return [{ id, botId: task.botId, taskId: task.id, what: "folder", project: this.store.projects.find((p) => p.id === task.projectId)?.name, by: { ...by, since }, since }];
    });
    for (const id of this.folderSince.keys()) if (!seen.has(id)) this.folderSince.delete(id);
    return [...browser, ...folders];
  }
  /** Tells the app, when the list changed. */
  tell() {
    const holds = this.list();
    const said = JSON.stringify(holds);
    if (said === this.said) return;
    this.said = said;
    this.store.emit({ type: "bots.holds", holds });
  }

  /** The person's presses on the card: this bot first (the one that has it waits after it), or no more waiting. */
  press(p: { id: string; do: "first" | "stop" }): null {
    const w = this.line.find((x) => x.id === p.id);
    if (!w) {
      const folder = this.list().find((x) => x.id === p.id && x.what === "folder");
      if (!folder) throw new Error("It isn't waiting any more.");
      if (p.do === "first") throw new Error("Another session works in that folder. Stop that one first, or let this wait.");
      this.bots.stopTask({ taskId: folder.taskId });
      this.tell();
      return null;
    }
    if (p.do === "stop") this.drop(w, STOP_WAITING);
    else {
      this.line = this.line.filter((x) => x !== w);
      this.give(w);
      this.tell();
    }
    return null;
  }
}
