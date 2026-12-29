/*
  Names from what was said in a session, by the quick model: one session's (thread.retitle) and, for sessions from before, many at once
  (titles.regenerate, Regenerate titles in the list's View menu). What the model is asked and how its answer is read is session-title.ts's;
  here is which sessions Liner may name, the run over them, and the old names, kept on disk so Undo has them after a restart too.
*/
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Thread, TitlesLook, TitlesRun, TitlesWhich } from "../../contracts/src/index.ts";
import { writeAtomic } from "./atomic.ts";
import { titleBefore, titledBy, titleForAgents } from "./memory.ts";
import type { Runtime } from "./runtime.ts";
import { talkOf, titleIn, titlePrompt } from "./session-title.ts";
import type { Store } from "./store.ts";

/** This many in a row that no model could name end a run: a plan at its limit or a sign-in that ran out would only fail for every one left. */
const FAILS_MAX = 3;
/** The look at every session lets the engine answer others once it has gone on this long, in ms: by the clock, since a slow disk makes a few sessions take as long as many. */
const LOOK_AT_ONCE = 10;
const RUN_FILE = "titles-run.json";
const UNNAMED = /^New (?:session|thread)$/;

type Named = Thread["named"];
/** A name a model took: what it was, whose, and what it became. */
type Took = { id: string; was: string; named?: Named; now: string };
type Kept = { at: number; which: TitlesWhich; /** Until the run ends: still there on starting up, Liner Code closed in the middle of it. */ open?: true; took: Took[] };
type Answer = { title: string; state: "renamed" | "kept" | "yours" };

/** Nothing was said in a session, so no model was asked: not a failure of one. */
class NothingSaid extends Error {}

/** Whether Liner may name a session along with others: the ··· menus' rule for one (row-menu.ts retitleShows), and it isn't put away. */
export const mayName = (t: Thread) => t.turns > 0 && !t.archived && !t.imported && !t.security && !t.remote && !t.lives && !t.guest && t.bot === undefined && !t.sideOf;

/**
  Whose name a session has, and whether it says little. `first`: its first message, as the person read it and as the agent was told it.
  "yours": you typed it, or, in a session from before that was kept (Thread.named), it isn't the one Liner gives by itself.
  "unclear": the start of a first message too long to be a name (over what the list had room for, memory.ts titleBefore), or none at all.
*/
export function nameIs(t: Pick<Thread, "title" | "named">, first: string[]): "yours" | "clear" | "unclear" {
  if (t.named === "you") return "yours";
  if (UNNAMED.test(t.title)) return "unclear";
  if (t.named === "model") return "clear";
  const said = first.find((text) => titledBy(t.title, text));
  if (said === undefined) return "yours";
  return titleBefore(said) === said.replace(/\s+/g, " ").trim() ? "clear" : "unclear";
}

export class Titles {
  /** The names being written, one per session: asked again while one is out, the same answer serves both. */
  private naming = new Map<string, Promise<Answer>>();
  /** What each thread.retitle took, for its own Undo. */
  private single = new Map<string, Took>();
  private seen = new Map<string, { title: string; named?: Named; is: ReturnType<typeof nameIs> }>();
  private run?: TitlesRun;
  private going?: { abort: AbortController; end: Promise<void> };
  private starting?: Promise<TitlesRun>;
  /** What the run under way took so far, as its file has it. */
  private taking?: Kept;
  private o: { store: Store; runtime: Pick<Runtime, "writerFor" | "quiet" | "labelOf">; cwd: (id: string) => string; hide: (text: string) => string };
  constructor(o: Titles["o"]) {
    this.o = o;
  }

  /** A new name for one session. A name you gave meanwhile is yours and stands. */
  one(id: string, by: { signal?: AbortSignal; run?: (took: Took) => void } = {}): Promise<Answer> {
    const out = this.naming.get(id);
    if (out) return out;
    const work = this.write(id, by).finally(() => this.naming.delete(id));
    this.naming.set(id, work);
    return work;
  }

  private async write(id: string, by: { signal?: AbortSignal; run?: (took: Took) => void }): Promise<Answer> {
    const { store, runtime } = this.o;
    const t = store.thread(id);
    // A sealed scan's words go to no tool but the one that holds them, and its page names every scan by what it looks at.
    if (t.security) throw new Error("Liner Security names its own sessions.");
    // Read without keeping its timeline in memory: a run goes through every session there is.
    const talk = talkOf(store.peek(id, ["user", "text"]));
    if (!talk) throw new NothingSaid("Nothing was said in this session yet, so there is nothing to name it by.");
    const model = runtime.writerFor(t);
    if (model.startsWith("demo:")) throw new Error("The Demo can't write a title. Rename it yourself, or sign in to a tool.");
    const project = store.project(t.projectId);
    // A worktree a clean-up took is gone while its session stays: a tool can't start in a folder that isn't there.
    const own = this.o.cwd(id);
    const called = titleForAgents(store, t);
    const said = await runtime.quiet(id, model, existsSync(own) ? own : project.path, this.o.hide(titlePrompt({ now: called, project: project.name, talk })), by.signal ?? new AbortController().signal, "title", 60_000);
    const now = store.threads.find((y) => y.id === id);
    // The same words typed by you while it was asked are yours too.
    if (!now || now.title !== t.title || now.named !== t.named) return { title: now?.title ?? t.title, state: "yours" };
    const title = titleIn(said);
    // What it said instead is why: a plan at its limit, a sign-in that ran out.
    if (!title) throw new Error(`${runtime.labelOf(model)} didn't give a title. ${said.trim().split("\n").at(-1)!.trim().slice(0, 200)}`.trim());
    if (title === t.title || title === called) {
      // One of many is a name Liner gave, and a model has now read it and found it good: it no longer counts as unclear.
      if (by.run) store.setTitle(id, t.title, "model");
      return { title: t.title, state: "kept" };
    }
    const took: Took = { id, was: t.title, ...(t.named ? { named: t.named } : {}), now: title };
    if (by.run) by.run(took);
    else this.single.set(id, took);
    // One you had named yourself stays among yours, whoever writes its next name.
    store.setTitle(id, title, t.named === "you" ? "you" : "model");
    return { title, state: "renamed" };
  }

  private whose(t: Thread) {
    const was = this.seen.get(t.id);
    if (was && was.title === t.title && was.named === t.named) return was.is;
    const first = t.named || UNNAMED.test(t.title) ? undefined : this.o.store.firstMessage(t.id);
    const is = nameIs(t, first ? [first.shown?.text, first.text].filter((x): x is string => Boolean(x)) : []);
    this.seen.set(t.id, { title: t.title, named: t.named, is });
    return is;
  }

  /** The sessions Liner may name, the newest first: `able`, those a model can read, and whether there are any that only the Demo could. */
  private async list() {
    const { store, runtime } = this.o;
    const out: { t: Thread; unclear: boolean; by: string }[] = [];
    let since = performance.now();
    for (const { id } of store.threads.filter(mayName).sort((a, b) => b.updatedAt - a.updatedAt)) {
      if (performance.now() - since > LOOK_AT_ONCE) {
        await new Promise((go) => setImmediate(go));
        since = performance.now();
      }
      const t = store.threads.find((x) => x.id === id);
      if (!t || !mayName(t)) continue;
      const is = this.whose(t);
      if (is !== "yours") out.push({ t, unclear: is === "unclear", by: runtime.writerFor(t) });
    }
    return { able: out.filter((x) => !x.by.startsWith("demo:")), demo: out.some((x) => x.by.startsWith("demo:")) };
  }

  async look(): Promise<TitlesLook> {
    const { able, demo } = await this.list();
    const by = new Set(able.map((x) => x.by));
    const kept = this.kept();
    const names = kept && this.run?.state !== "running" ? kept.took.filter((x) => this.back(x)).length : 0;
    return {
      unclear: able.filter((x) => x.unclear).length,
      all: able.length,
      ...(by.size === 1 ? { by: this.o.runtime.labelOf([...by][0]) } : {}),
      ...(!able.length && demo ? { demo: true as const } : {}),
      ...(this.run?.state === "running" ? { run: this.run } : {}),
      ...(names ? { back: { names, at: kept!.at, ...(kept!.open ? { cut: true as const } : {}) } } : {}),
    };
  }

  regenerate(which: TitlesWhich): Promise<TitlesRun> {
    if (which !== "unclear" && which !== "all") throw new Error("Pick which titles: unclear or all.");
    if (this.run?.state === "running") return Promise.resolve(this.run);
    return (this.starting ??= this.start(which).finally(() => (this.starting = undefined)));
  }

  private async start(which: TitlesWhich): Promise<TitlesRun> {
    const ids = (await this.list()).able.filter((x) => which === "all" || x.unclear).map((x) => x.t.id);
    const abort = new AbortController();
    const first: TitlesRun = { which, state: "running", done: 0, of: ids.length, renamed: 0, ...(ids[0] ? { id: ids[0] } : {}) };
    this.run = first;
    this.going = { abort, end: this.go(which, ids, abort.signal) };
    return first;
  }

  private tell(run: TitlesRun) {
    this.run = run;
    this.o.store.emit({ type: "titles", run });
  }

  private async go(which: TitlesWhich, ids: string[], signal: AbortSignal) {
    // Written as the first new name comes, so until then the last run's old names stay on disk.
    const kept: Kept = { at: Date.now(), which, open: true, took: [] };
    this.taking = kept;
    let done = 0;
    let good = 0;
    let fails = 0;
    let why: string | undefined;
    const at = (id?: string) => ({ which, done, of: ids.length, renamed: kept.took.length, ...(id ? { id } : {}) });
    try {
      // Its start is answered first, so no end is heard before it.
      await new Promise((ok) => setImmediate(ok));
      for (const id of ids) {
        if (signal.aborted) break;
        const t = this.o.store.threads.find((x) => x.id === id);
        // Renamed, put away or deleted since the run began: it is no longer Liner's to name.
        if (t && mayName(t) && this.whose(t) !== "yours") {
          this.tell({ state: "running", ...at(id) });
          try {
            // On disk before the session has its new name, so no old name is lost whenever Liner Code closes.
            await this.one(id, { signal, run: (took) => (kept.took.push(took), this.keep(kept)) });
            fails = 0;
            good++;
          } catch (e) {
            if (signal.aborted) break;
            if (!(e instanceof NothingSaid)) {
              why = e instanceof Error ? e.message : String(e);
              if (++fails >= FAILS_MAX) break;
            }
          }
        }
        done++;
      }
    } finally {
      delete kept.open;
      this.taking = undefined;
      if (kept.took.length) this.keep(kept);
      const failed = !signal.aborted && why !== undefined && (fails >= FAILS_MAX || !good);
      this.going = undefined;
      this.tell({ state: signal.aborted ? "stopped" : failed ? "failed" : "done", ...at(), ...(failed ? { why } : {}) });
    }
  }

  /** Ends the run where it is: the session being named keeps its old name, those before it their new ones. */
  async stop() {
    await this.starting?.catch(() => {});
    this.going?.abort.abort();
    await this.going?.end;
  }

  /** Whether an old name can go back: its session is there, with the name the model gave it, and you haven't named it since. */
  private back(x: Took) {
    const t = this.o.store.threads.find((y) => y.id === x.id);
    return t && t.title === x.now && (t.named !== "you" || x.named === "you") ? t : undefined;
  }

  async undo(id?: string): Promise<{ undone: number }> {
    if (id === undefined) await this.stop();
    const kept = this.taking ?? this.kept();
    // One asked for while a run was at that very session is the run's to have named: its old name is in the run's list.
    const took = (id === undefined ? (kept?.took ?? []) : [this.single.get(id), kept?.took.find((x) => x.id === id)].filter((x) => x !== undefined)).filter((x) => this.back(x)).slice(0, id === undefined ? undefined : 1);
    for (const x of took) this.o.store.setTitle(x.id, x.was, x.named);
    if (id !== undefined) this.single.delete(id);
    if (kept && kept.took.some((x) => id === undefined || took.includes(x))) {
      kept.took = kept.took.filter((x) => id !== undefined && !took.includes(x));
      if (id === undefined) delete kept.open;
      this.keep(kept);
    }
    return { undone: took.length };
  }

  private get file() {
    return join(this.o.store.home, RUN_FILE);
  }
  private keep(k: Kept) {
    writeAtomic(this.file, JSON.stringify(k), { mode: 0o600, sync: true });
  }
  private kept(): Kept | undefined {
    try {
      const k = JSON.parse(readFileSync(this.file, "utf8")) as Kept;
      const text = (x: unknown) => typeof x === "string";
      return Array.isArray(k?.took) ? { ...k, took: k.took.filter((x) => text(x?.id) && text(x.was) && text(x.now)) } : undefined;
    } catch {
      // None yet, or one a crash left unreadable.
      return undefined;
    }
  }
}
