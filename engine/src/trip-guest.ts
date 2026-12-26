/*
  Sessions of the person's Mac that go on on this server (contracts/src/trips.ts), the server's half: made only in a server's engine
  (main.ts). It hears the Mac through the tunnel and never calls it.

  It runs a session only after the Mac said "go" with a number higher than any it has heard of for that session, waits a while by its own
  clock, makes a folder whose files are the very ones named, and begins. Silence starts nothing. As the Mac calls the session back it is
  brought to the end of its step, its files and chat are packed once and written down, and it is frozen here for good before it answers:
  nothing here ever starts a trip again that was given back, so the Mac may run the session as soon as it has the bundle. Once the Mac
  says it has it, the session is no longer one of this engine's: only its folder and what was packed stay, for TRIP_KEPT_MS.

  Whatever is refused has its number noted on disk first, in an answer of its own. When that can't be written there is no answer at all,
  and the Mac waits: it takes only the word "refused" as leave to go on by itself.
*/
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { MoveProject, ServerFacts, Thread, TripAnswer, TripBack, TripCan, TripChat, TripGo, TripGuest, TripHeld, TripPack, TripRules, TripThread } from "../../contracts/src/index.ts";
import { emptyUsage, hearDisown, hearGo, hearRecall, isOwnProject, splitModel, TRIP_BACK_MAX, TRIP_KEPT_MS, TRIP_WAIT_MS, TRIPS_OFF } from "../../contracts/src/index.ts";
import type { Item } from "../../contracts/src/index.ts";
import { forget } from "./checkpoints.ts";
import { run } from "./exec.ts";
import { NO_HOOKS } from "./land.ts";
import type { Runtime } from "./runtime.ts";
import { writeAtomic, type Store } from "./store.ts";
import { CannotGo, chatWith, commitsHere, copyOf, copyRef, packTo, refAt, shared, treeAt, TRIP_KINDS, tripRef, unpack } from "./trip-copy.ts";
import { levelThere, rulesAt, rulesFrom, thereNote, TRIP_FOLDER } from "./trip-rules.ts";
import { resolveWorktreePath, worktreeRootOf } from "./worktrees.ts";

/** Ids that come from the Mac name files and refs here: only these characters. */
const ID = /^[\w-]{1,80}$/;
const COMMIT = /^[0-9a-f]{40,64}$/;
const HOUR = 3_600_000;
/** How long a turn's step may take to end as its session is called back, before it is looked at again: it is never given back while it runs. */
const WIND_MS = 30 * 60_000;
const words = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 300);
const KINDS = new Set<string>(TRIP_KINDS);

/** The copy of a session the server holds ready, which runs nothing: whose it is, its files as last sent, and its chat. */
type Ready = { mac: string; from: string; projectId: string; files?: Omit<TripPack, "pack">; items: Item[]; at: number };
/** A trip that is over, by its folder here, until it goes. */
type Over = { mac: string; from: string; id: string; threadId: string; projectId: string; root?: string; branch: string; doneAt: number; /** It isn't cleaned up: it is the only place its work is, or something in it hasn't been seen yet. */ keep?: "only" | "unseen" };

export type GuestsOptions = {
  /** For a test: the most that goes back, in bytes. */
  most?: number;
  /** Whether the feature is switched on here (tripsSwitch). */
  on: boolean;
  store: Store;
  runtime: Runtime;
  /** Finds a folder of the Mac's project here, or clones it (bot-move.ts). */
  prepare: (p: { projects: MoveProject[] }) => Promise<{ map: Record<string, string>; problems: Record<string, string> }>;
  facts: () => ServerFacts;
  env: NodeJS.ProcessEnv;
  now?: () => number;
  /** For a test: the longest and shortest wait before it begins, how long what is over stays, and how long a step may take to end. */
  waits?: { begin?: number; kept?: number; wind?: number; again?: number };
  log?: (line: string) => void;
};

export class TripGuests {
  private o: GuestsOptions;
  private store: Store;
  private runtime: Runtime;
  private dir: string;
  private now: () => number;
  private waits: { begin: number; kept: number; wind: number; again: number };
  /** One hand on a session at a time: a "go", a recall and the beginning itself each wait for the one before. */
  private lines = new Map<string, Promise<unknown>>();
  private timers = new Map<string, NodeJS.Timeout>();
  /** Sessions whose packing failed, how often, and when it is tried again: a Mac asks every few seconds, and each try reads the whole folder. */
  private failed = new Map<string, { n: number; at: number }>();
  /** Those the Mac asked back without their files. */
  private apart = new Set<string>();
  private on: boolean;
  private winding = new Map<string, AbortController>();
  private hourly?: NodeJS.Timeout;
  private stopped = false;

  constructor(o: GuestsOptions) {
    this.o = o;
    this.store = o.store;
    this.runtime = o.runtime;
    this.dir = join(o.store.home, "trips");
    this.now = o.now ?? Date.now;
    this.on = o.on;
    this.waits = { begin: o.waits?.begin ?? TRIP_WAIT_MS, kept: o.waits?.kept ?? TRIP_KEPT_MS, wind: o.waits?.wind ?? WIND_MS, again: o.waits?.again ?? 60_000 };
  }

  /** Refuses a call while the feature is switched off here. `back`: one that only brings a session home is heard as long as there is one. */
  private open(back = false) {
    if (!this.on && !(back && this.store.threads.some((t) => t.guest))) throw new Error(TRIPS_OFF);
  }
  private log(line: string) {
    (this.o.log ?? ((l: string) => console.error(l)))(`[trips] ${line}`);
  }
  private line<T>(threadId: string, work: () => Promise<T>): Promise<T> {
    const p = (this.lines.get(threadId) ?? Promise.resolve()).then(work, work);
    const over = p.then(() => {}, () => {});
    this.lines.set(threadId, over);
    void over.then(() => this.lines.get(threadId) === over && this.lines.delete(threadId));
    return p;
  }

  /** The session's record here as this Mac's guest: another Mac's trips are never said or touched. */
  private guest(mac: string, threadId: string): (Thread & { guest: TripGuest }) | undefined {
    const t = this.store.threads.find((x) => x.id === threadId);
    return t?.guest && t.guest.mac === mac ? (t as Thread & { guest: TripGuest }) : undefined;
  }
  private byId(mac: string, id: string) {
    return this.store.threads.find((t): t is Thread & { guest: TripGuest } => t.guest?.id === id && t.guest.mac === mac);
  }
  private held(t: { guest: TripGuest } | undefined) {
    return t && { id: t.guest.id, epoch: t.guest.epoch, state: t.guest.state };
  }
  /** Which numbers are whose: a session's, of one Mac. */
  private key = (mac: string, threadId: string) => `${mac}/${threadId}`;
  private set(threadId: string, guest: TripGuest, more: Partial<Thread> = {}) {
    this.store.patchThread(threadId, { ...more, guest });
    this.store.flush();
  }
  private who(p: { mac?: unknown; threadId?: unknown }) {
    const mac = String(p?.mac ?? "");
    const threadId = String(p?.threadId ?? "");
    if (!ID.test(mac) || !ID.test(threadId)) throw new Error("That isn't a session this server can take.");
    return { mac, threadId };
  }

  /* ---------- The ready copy ---------- */

  private folder(threadId: string) {
    const dir = join(this.dir, threadId);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const d of [this.dir, dir]) chmodSync(d, 0o700);
    return dir;
  }
  private ready(threadId: string): Ready | undefined {
    try {
      return JSON.parse(readFileSync(join(this.dir, threadId, "copy.json"), "utf8")) as Ready;
    } catch {
      return undefined;
    }
  }
  private write(threadId: string, name: string, v: unknown) {
    writeAtomic(join(this.folder(threadId), name), JSON.stringify(v), { mode: 0o600 });
  }
  private repo(projectId: string) {
    const p = this.store.projects.find((x) => x.id === projectId && isOwnProject(x));
    if (!p || !existsSync(p.path)) throw new Error("That project isn't on this server any more.");
    return p.path;
  }

  /** trip.can: whether a session on this tool and model can work here now, its project found or cloned, and the commits this server has of it. */
  async can(p: { mac: string; projectId: string; name: string; origin: string; branch?: string; tool: "claude" | "codex"; model: string }): Promise<TripCan> {
    this.open();
    const no = (why: Extract<TripCan, { can: false }>["why"], said: string): TripCan => ({ can: false, why, words: said });
    if (this.runtime.draining) return no("busy", this.runtime.draining);
    const facts = this.o.facts();
    const tool = facts.tools.find((x) => x.id === p?.tool);
    if (!tool?.installed) return no("tool", `${tool?.label ?? "That tool"} isn't installed there.`);
    if (tool.signedIn === false && !tool.key) return no("signin", `${tool.label} isn't signed in there.`);
    const models = this.runtime.providerInfo.find((x) => x.id === p.tool)?.models ?? [];
    const model = splitModel(`${p.tool}:${String(p.model ?? "")}`).model;
    if (model && model !== "default" && models.length && !models.some((m) => m.id === model)) return no("model", `${tool.label} there doesn't have ${model}.`);
    if (facts.room === 0) return no("room", "Its memory is full.");
    const from = String(p.projectId ?? "");
    const { map, problems } = await this.o.prepare({ projects: [{ projectId: from, name: String(p.name ?? "project"), origin: String(p.origin ?? ""), ...(p.branch ? { branch: String(p.branch) } : {}) }] });
    const projectId = map[from];
    if (!projectId) return no("project", problems[from] ?? "The project couldn't be made ready there.");
    const path = this.repo(projectId);
    // What it lacks after this comes in the bundle, so a remote that can't be reached now is no reason to stop.
    await run("git", ["-c", "log.showSignature=false", ...NO_HOOKS, "fetch", "--no-tags", "origin"], { cwd: path, env: { ...this.o.env, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: this.o.env.GIT_SSH_COMMAND || "ssh -o BatchMode=yes" }, input: "", timeout: 60_000 });
    return { can: true, projectId, have: await commitsHere(path) };
  }

  /** Takes the files and the chat a call brings into the ready copy, each checked against what the Mac says it is. In words, why not. */
  private async take(p: { mac: string; threadId: string; projectId: string; from: string; files?: TripPack; chat?: TripChat }): Promise<{ ready: Ready } | { why: "copy" | "chat"; words: string }> {
    const had = this.ready(p.threadId);
    const mine = had?.mac === p.mac && had.projectId === p.projectId ? had : undefined;
    const next: Ready = { mac: p.mac, from: String(p.from ?? ""), projectId: p.projectId, items: mine?.items ?? [], at: this.now(), ...(mine?.files ? { files: mine.files } : {}) };
    const path = this.repo(p.projectId);
    if (p.files) {
      const { pack, commit, tree, head, branch } = p.files;
      if (![commit, tree, head].every((x) => COMMIT.test(String(x)))) return { why: "copy", words: "Those files aren't named as commits." };
      try {
        if (pack) await unpack(path, Buffer.from(String(pack), "base64"), [{ from: copyRef(p.threadId), to: copyRef(p.threadId), over: true }]);
        if ((await refAt(path, copyRef(p.threadId))) !== commit || (await treeAt(path, commit)) !== tree || (await refAt(path, `${commit}^1`)) !== head) return { why: "copy", words: "The files that came aren't the ones the Mac named." };
      } catch (e) {
        return { why: "copy", words: words(e) };
      }
      next.files = { commit, tree, head, ...(branch ? { branch: String(branch) } : {}) };
    }
    if (p.chat) {
      const items = Array.isArray(p.chat.items) ? chatWith(next.items, p.chat) : undefined;
      if (!items) return { why: "chat", words: "The chat that came isn't whole." };
      next.items = items.filter((x) => KINDS.has(x?.kind) && ID.test(String(x.id)));
    }
    this.write(p.threadId, "copy.json", next);
    return { ready: next };
  }

  /** trip.put: the ready copy made or brought up to date. Nothing runs for it. */
  async put(p: { mac: string; threadId: string; projectId: string; from: string; files?: TripPack; chat?: TripChat }): Promise<{ ok: true } | { ok: false; words: string }> {
    this.open();
    const { mac, threadId } = this.who(p);
    return this.line(threadId, async () => {
      // One late on its way must not change what a session here stands on.
      if (this.store.threads.some((x) => x.id === threadId)) return { ok: false, words: "That session is here already." };
      const r = await this.take({ ...p, mac, threadId, projectId: String(p.projectId ?? "") });
      return "why" in r ? { ok: false, words: r.words } : { ok: true };
    });
  }

  /* ---------- Go ---------- */

  /**
    trip.go: takes the session, once for a trip, or refuses it in words with its number noted. It is on this disk before the answer, and
    begins only after the wait. What throws here is no answer to the Mac, which then waits and asks.
  */
  async go(p: { mac: string; id: string; epoch: number; projectId: string; from: string; files: TripPack; chat: TripChat; thread: TripThread; rules: TripRules; left: string[]; wait: number }): Promise<TripGo> {
    this.open();
    const { mac, threadId } = this.who({ mac: p?.mac, threadId: p?.thread?.id });
    const id = String(p.id ?? "");
    const epoch = Number(p.epoch);
    if (!ID.test(id) || !Number.isSafeInteger(epoch) || epoch < 1) throw new Error("That isn't a trip.");
    return this.line(threadId, async () => {
      const key = this.key(mac, threadId);
      const refuse = (refused: Extract<TripGo, { refused: string }>["refused"], said: string): TripGo => {
        const seen = this.store.tripSeen(key, epoch);
        this.store.flush();
        return { refused, words: said, seen };
      };
      const t = this.store.threads.find((x) => x.id === threadId);
      const mine = this.guest(mac, threadId);
      const does = hearGo(this.store.tripSeen(key), this.held(mine), { id, epoch });
      if (does === "same") return { took: true };
      if (does === "old") return refuse("old", "This server has heard of a newer trip of that session.");
      if (does === "held" || (t && !mine)) return refuse("held", "This server still holds that session from before.");
      if (this.runtime.draining) return refuse("busy", this.runtime.draining);
      let r: Awaited<ReturnType<TripGuests["take"]>>;
      try {
        r = await this.take({ mac, threadId, projectId: String(p.projectId ?? ""), from: p.from, files: p.files, chat: p.chat });
      } catch (e) {
        return refuse("copy", words(e));
      }
      if ("why" in r) return refuse(r.why, r.words);
      const f = r.ready.files!;
      const path = this.repo(r.ready.projectId);
      // Held by a ref of its own, whatever a later copy of this session does.
      await run("git", ["update-ref", tripRef(id, "base"), f.commit], { cwd: path });
      const th = p.thread;
      const wait = Math.min(this.waits.begin, Math.max(0, Number(p.wait) || 0));
      const rules = rulesFrom(p.rules);
      const guest: TripGuest = { mac, id, epoch, state: "hold", from: r.ready.from, rules, turn: Number(th.turns) || 0, head: f.head, ...(f.branch ? { branch: f.branch } : {}), commit: f.commit, tree: f.tree, left: (Array.isArray(p.left) ? p.left : []).map(String).slice(0, 50), at: this.now(), wait };
      const agent = String(th.agent ?? "");
      const next: Thread = { id: threadId, projectId: r.ready.projectId, title: String(th.title ?? "").slice(0, 300) || "A session", agent, status: "idle", access: ["read", "ask", "edits", "auto", "review", "full"].includes(th.access) ? th.access : "ask", review: false, ...(typeof th.effort === "string" ? { effort: th.effort } : {}), turns: guest.turn, usage: { ...emptyUsage(), ...th.usage }, ...(Number(th.spendLimit) > 0 ? { spendLimit: Number(th.spendLimit) } : {}), createdAt: Number(th.createdAt) || this.now(), updatedAt: this.now(), guest };
      if (!/^@(?:claude|codex):/.test(agent)) return refuse("chat", "That session runs on a tool this server doesn't have.");
      next.access = levelThere(next.access, Boolean(this.runtime.reviewerFor(next, true)));
      this.store.putTimeline(threadId, r.ready.items);
      this.store.putThread(next);
      this.store.tripSeen(key, epoch);
      try {
        this.store.flush();
      } catch (e) {
        // Not on disk, so not taken: said to nobody, as its number isn't noted either.
        this.store.removeThread(threadId);
        throw e;
      }
      this.arm(threadId, wait);
      return { took: true };
    });
  }

  private arm(threadId: string, wait: number) {
    clearTimeout(this.timers.get(threadId));
    const t = setTimeout(() => {
      this.timers.delete(threadId);
      void this.line(threadId, () => this.begin(threadId)).catch((e) => this.log(`${threadId}: ${words(e)}`));
    }, wait);
    t.unref?.();
    this.timers.set(threadId, t);
  }

  /** The wait is over: its folder is made, and it begins only if that folder's files are the very ones named. */
  private async begin(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    const g = t?.guest;
    if (!t || !g || g.state !== "hold" || g.problem || this.stopped || this.runtime.draining) return;
    let root: string;
    try {
      root = await this.place(t, g);
    } catch (e) {
      this.log(`${threadId}: ${words(e)}`);
      // It only waits to be called back: the Mac reads why at its next look.
      return this.set(threadId, { ...g, problem: words(e) });
    }
    const said = this.store.timeline(threadId).findLast((x) => x.kind === "turn" && x.turn === g.turn);
    const midstep = said?.kind === "turn" && this.store.timeline(threadId).some((x) => x.kind === "tool" && x.turn === g.turn && x.status === "stopped");
    this.set(threadId, { ...g, state: "live", ran: true, rules: rulesAt(g.rules, TRIP_FOLDER, root) }, { worktree: { path: root, branch: this.branch(g), made: true } });
    this.runtime.goOn(threadId, thereNote(g, midstep ? "midstep" : "between"));
  }
  private branch = (g: TripGuest) => `liner/trip-${g.id.replace(/^\w+?_/, "").slice(0, 12)}`;

  /** The session's own folder: a worktree at the commit it left at, with the copy's files over it. */
  private async place(t: Thread, g: TripGuest): Promise<string> {
    const repo = this.repo(t.projectId);
    const git = async (cwd: string, args: string[]) => {
      const r = await run("git", ["-c", "log.showSignature=false", ...NO_HOOKS, ...args], { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, input: "", timeout: 300_000 });
      if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || `git ${args[0]} ended with ${r.code}`);
      return r.stdout.trim();
    };
    const root = resolveWorktreePath(await git(repo, ["rev-parse", "--show-toplevel"]), `trip-${g.id}`, worktreeRootOf(this.store.settings, this.store.home));
    // One a crash left half made: the session never began in it.
    if (existsSync(root)) await this.unplace(repo, root);
    await git(repo, ["worktree", "prune"]);
    await git(repo, ["worktree", "add", "--force", "-B", this.branch(g), root, g.head]);
    await git(root, ["restore", `--source=${g.commit}`, "--worktree", "--", ":/"]);
    if ((await copyOf(root, t.id)).tree !== g.tree) throw new Error("The files here didn't come out as they are on the Mac.");
    return root;
  }
  private async unplace(repo: string, root: string) {
    await run("git", [...NO_HOOKS, "worktree", "remove", "--force", root], { cwd: repo, input: "", timeout: 120_000 });
    rmSync(root, { recursive: true, force: true });
  }

  /* ---------- Coming back ---------- */

  /** trip.recall: the Mac is awake and wants its session. Until its step has ended the answer is `winding`; then it is given back, for good. */
  async recall(p: { mac: string; id: string; threadId: string; epoch: number; now?: boolean; chat?: true }): Promise<TripAnswer> {
    this.open(true);
    const { mac, threadId } = this.who(p);
    const call = { id: String(p.id ?? ""), epoch: Number(p.epoch) };
    if (!Number.isSafeInteger(call.epoch)) throw new Error("That isn't a trip.");
    // One that winds down is answered at once: the hand on it is packing.
    const answer = () => this.answer(mac, threadId, call, p.now === true, p.chat === true);
    return this.winding.has(threadId) ? answer() : this.line(threadId, async () => answer());
  }
  private answer(mac: string, threadId: string, call: { id: string; epoch: number }, hurry: boolean, chat: boolean): TripAnswer {
    const t = this.guest(mac, threadId);
    const now = this.now();
    const is = hearRecall(this.held(t), Boolean(t?.guest.ran), call);
    if (is === "never") {
      // Noted before it is said: the "go" of that trip may still be on its way.
      this.store.tripSeen(this.key(mac, threadId), call.epoch);
    }
    if (is === "unstarted" && t) {
      clearTimeout(this.timers.get(threadId));
      this.timers.delete(threadId);
      if (t.guest.state === "hold") this.store.patchThread(threadId, { guest: { ...t.guest, state: "back" } });
    }
    // On disk before any answer lets the Mac go on, also one that is only said again: a write that failed the first time throws here once more.
    this.store.flush();
    if (!t || is !== "wind") return { is: is === "wind" ? "never" : is, now, ...(is === "unstarted" && t?.guest.problem ? { words: t.guest.problem } : {}) };
    if (t.guest.state === "live") this.set(threadId, { ...t.guest, state: "winding" });
    // The person's own press is tried at once, whatever failed before.
    if (chat) this.apart.add(threadId);
    if (hurry || chat) this.failed.delete(threadId);
    if (now >= (this.failed.get(threadId)?.at ?? 0)) this.wind(threadId, "back", hurry);
    const doing = t.doing?.text;
    return { is: "winding", now, ...(doing ? { doing } : {}), ...(t.guest.problem ? { words: t.guest.problem } : {}) };
  }

  /** Brings a session to its step's end (at once with `hurry`), packs what it did and freezes it. Tried again at the next call when the packing failed. */
  private wind(threadId: string, to: "back" | "aside", hurry: boolean) {
    const going = this.winding.get(threadId);
    if (going) return void (hurry && going.abort());
    const ctl = new AbortController();
    if (hurry) ctl.abort();
    this.winding.set(threadId, ctl);
    void (async () => {
      let cut: TripGuest["cut"];
      // Never given back while it runs, however long that takes.
      while (!this.stopped) {
        const r = await this.runtime.cutBetween(threadId, { ms: this.waits.wind, at: "step", hurry: ctl.signal });
        if (r.how === "between" || r.how === "midstep") cut = r.how;
        if (r.how !== "late" && !this.runtime.isRunning(threadId)) break;
      }
      if (this.stopped) return;
      await this.line(threadId, () => this.pack(threadId, to, cut));
    })()
      .catch((e) => {
        this.log(`${threadId}: ${words(e)}`);
        const n = (this.failed.get(threadId)?.n ?? 0) + 1;
        // Taken back without this server, nobody is asked about it: after a few tries it goes without its files, which stay here.
        if (to === "aside" && n >= 3) this.apart.add(threadId);
        this.failed.set(threadId, { n, at: this.now() + Math.min(this.waits.again * 2 ** (n - 1), HOUR) });
        const g = this.store.threads.find((x) => x.id === threadId)?.guest;
        if (g?.state === "winding") this.set(threadId, { ...g, problem: e instanceof CannotGo && e.id === "size" ? `${e.what} is too much to bring back.` : words(e) });
      })
      .finally(() => this.winding.delete(threadId));
  }

  /** What goes back, written down once: the files as they are now, and the chat since it came. Then the session is frozen. */
  private async pack(threadId: string, to: "back" | "aside", cut: TripGuest["cut"]) {
    const t = this.store.threads.find((x) => x.id === threadId);
    const g = t?.guest;
    if (!t || !g || g.state !== "winding") return;
    const root = t.worktree?.path;
    // Called back after a crash of this engine cut its turn and before it went on: it goes on on the Mac, as from a step that was cut.
    const how = cut ?? g.cut ?? (t.turns > g.turn && this.runtime.wasToCarry(threadId) ? "midstep" : undefined);
    const files = this.apart.has(threadId) ? { commit: g.commit, tree: g.tree, head: g.head, pack: "", left: [], apart: { why: g.problem ?? "", at: root && existsSync(root) ? root : join(this.dir, threadId) } } : await this.files(t, g, root);
    const back: TripBack = {
      v: 1,
      id: g.id,
      threadId,
      epoch: g.epoch,
      ...files,
      thread: { turns: t.turns, usage: t.usage, status: t.status, ...(t.limit ? { limit: t.limit } : {}), ...(t.problem ? { problem: t.problem } : {}) },
      items: this.store.timeline(threadId).filter((x) => x.turn > g.turn),
      ...(root ? { root } : {}),
      ...(how ? { cut: how } : {}),
      now: this.now(),
    };
    this.write(threadId, "back.json", back);
    const { problem: _p, ...rest } = g;
    this.set(threadId, { ...rest, state: to, ...(how ? { cut: how } : {}) });
    this.failed.delete(threadId);
    this.apart.delete(threadId);
  }
  /** What a session did here, packed: its folder as it is now, without what a secret file made here holds. */
  private async files(t: Thread, g: TripGuest, root: string | undefined) {
    if (!root || !existsSync(root)) throw new Error("The folder it worked in is gone from this server.");
    // Taken as it is, a merge half done or a repository made inside included: what of it can go into the folder is the Mac's to see.
    const c = await copyOf(root, t.id, { any: true });
    const pack = await packTo(root, [copyRef(t.id)], [g.commit, g.head], this.o.most ?? TRIP_BACK_MAX);
    return { commit: c.commit, tree: c.tree, head: c.head, pack: pack.toString("base64"), left: c.left };
  }

  /** trip.out: what goes back, the same each time, with the copy that came for a Mac that has it no more. */
  async out(p: { mac: string; id: string; have?: string[]; whole?: true }): Promise<TripBack> {
    this.open(true);
    const t = this.byId(String(p?.mac ?? ""), String(p?.id ?? ""));
    if (!t || !t.guest.ran || (t.guest.state !== "back" && t.guest.state !== "aside")) throw new Error("That session isn't packed to go back.");
    const b = JSON.parse(readFileSync(join(this.dir, t.id, "back.json"), "utf8")) as TripBack;
    if (b.id !== t.guest.id) throw new Error("What was packed of that session is gone from this server.");
    if (p.whole === true) b.items = this.store.timeline(t.id);
    if (!Array.isArray(p.have)) return b;
    const repo = this.repo(t.projectId);
    return { ...b, base: (await packTo(repo, [tripRef(b.id, "base")], await shared(repo, p.have.map(String)), TRIP_BACK_MAX)).toString("base64") };
  }

  /**
    trip.done: the Mac has it whole on its own disk. The copy here stays a while longer, and goes at once where nothing was done in it.
    What is only here stays: files that came home without (`apart`) for good, and those left for their names until the person saw it said
    (`keep`, and then `seen`).
  */
  async done(p: { mac: string; id: string; keep?: true; seen?: true }): Promise<null> {
    this.open(true);
    const its = () => {
      const t = this.byId(String(p?.mac ?? ""), String(p?.id ?? ""));
      return t && (t.guest.state === "back" || t.guest.state === "aside") ? t : undefined;
    };
    const letGo = async () => {
      const t = its();
      let over: Over | undefined;
      if (t) {
        over = { mac: t.guest.mac, from: t.guest.from, id: t.guest.id, threadId: t.id, projectId: t.projectId, ...(t.worktree ? { root: t.worktree.path } : {}), branch: this.branch(t.guest), doneAt: this.now(), ...(this.onlyHere(t.id) ? { keep: "only" as const } : p.keep === true ? { keep: "unseen" as const } : {}) };
        this.write(t.id, `over-${over.id}.json`, over);
        const repo = this.store.projects.find((x) => x.id === t.projectId)?.path;
        if (repo && existsSync(repo)) {
          // Its turns' snapshots went along, and the next trip of the session has its own under the same name.
          const at = await refAt(repo, copyRef(t.id));
          if (at && t.guest.ran) await run("git", ["update-ref", tripRef(over.id, "there"), at], { cwd: repo });
          await forget(repo, `${t.id}/`).catch(() => {});
        }
        // Renamed already where the save after it failed, or this engine was killed right then.
        const back = join(this.dir, t.id, "back.json");
        if (t.guest.ran && existsSync(back)) renameSync(back, join(this.dir, t.id, `back-${over.id}.json`));
        this.store.removeThread(t.id);
        this.store.emit({ type: "thread.removed", id: t.id });
      }
      // On disk before it is said, whoever let go of it: asked again after a save that failed, this memory has it no more and the disk has it still.
      this.store.flush();
      if (over && !t!.guest.ran) await this.sweepOver(over);
    };
    const t = its();
    await (t ? this.line(t.id, letGo) : letGo());
    if (p?.seen === true)
      for (const threadId of this.copies())
        for (const over of this.overs(threadId)) if (over.id === p.id && over.mac === p.mac && over.keep === "unseen") this.write(threadId, `over-${over.id}.json`, { ...over, keep: undefined, doneAt: this.now() } satisfies Over);
    return null;
  }
  /** Whether what a session did stayed here as it was given back. */
  private onlyHere(threadId: string) {
    try {
      return Boolean((JSON.parse(readFileSync(join(this.dir, threadId, "back.json"), "utf8")) as TripBack).apart);
    } catch {
      return false;
    }
  }

  /**
    trip.disown: the person took the session back without this server, with a number above the trip's. What runs of it here stops at
    once and is packed to be kept beside; asked again until it is (`winding`).
  */
  async disown(p: { mac: string; threadId: string; epoch: number }): Promise<{ id?: string; ran?: true; winding?: true; runs?: true }> {
    this.open(true);
    const { mac, threadId } = this.who(p);
    const epoch = Number(p.epoch);
    if (!Number.isSafeInteger(epoch)) throw new Error("That isn't a trip.");
    const settle = async () => {
      this.store.tripSeen(this.key(mac, threadId), epoch);
      const t = this.guest(mac, threadId);
      if (t && hearDisown(this.held(t), epoch)) {
        clearTimeout(this.timers.get(threadId));
        this.timers.delete(threadId);
        if (t.guest.state === "hold") this.set(threadId, { ...t.guest, state: "aside" });
        else {
          if (t.guest.state === "live") this.set(threadId, { ...t.guest, state: "winding" });
          if (this.now() >= (this.failed.get(threadId)?.at ?? 0)) this.wind(threadId, "aside", true);
        }
      }
      this.store.flush();
      const g = this.guest(mac, threadId)?.guest;
      if (!g || g.epoch >= epoch) return {};
      return { id: g.id, ...(g.ran ? { ran: true as const } : {}), ...(g.state === "winding" ? { winding: true as const } : {}), ...(this.runtime.isRunning(threadId) ? { runs: true as const } : {}) };
    };
    return this.winding.has(threadId) ? settle() : this.line(threadId, settle);
  }

  /** trip.held: every session here of that Mac which it hasn't had back whole. */
  heldList(p: { mac: string }): { held: TripHeld[]; now: number } {
    this.open(true);
    const mac = String(p?.mac ?? "");
    const held = this.store.threads.flatMap((t): TripHeld[] => {
      const g = t.guest;
      if (!g || g.mac !== mac) return [];
      const ended = g.state === "live" && !this.runtime.isRunning(t.id);
      return [{ id: g.id, threadId: t.id, epoch: g.epoch, state: g.state, turn: g.turn, head: g.head, ...(g.branch ? { branch: g.branch } : {}), commit: g.commit, tree: g.tree, left: g.left, status: t.status, ...(t.doing ? { doing: t.doing.text } : {}), ...(ended ? { ended: true as const } : {}), ...(g.ran ? { ran: true as const } : {}), ...(g.problem ? { problem: g.problem } : {}), title: t.title, agent: t.agent, from: g.from, ...(t.status === "waiting" ? { asks: this.asked(t.id) } : {}), ...(t.status === "error" ? { failed: this.why(t) } : {}) }];
    });
    return { held, now: this.now() };
  }

  /** What a session waits for the person with, in the words of its own card. */
  private asked(threadId: string) {
    const x = this.store.timeline(threadId).findLast((i) => (i.kind === "approval" || i.kind === "question" || i.kind === "proposal") && i.state === "asking");
    return (x?.kind === "question" ? x.questions[0]?.question : x?.kind === "approval" || x?.kind === "proposal" ? x.title : "")?.slice(0, 300) ?? "";
  }
  private why(t: Thread) {
    const x = this.store.timeline(t.id).findLast((i) => i.kind === "error");
    return (t.problem?.message ?? (x?.kind === "error" ? x.message : "")).slice(0, 300);
  }

  /** trip.drop: the person took back their yes for a project. Every copy of its sessions here goes, but for one that is at work here now, which goes back first. */
  async drop(p: { mac: string; from: string }): Promise<null> {
    this.open();
    const mac = String(p?.mac ?? "");
    const its = (x: { mac: string; from: string } | undefined) => x?.mac === mac && x.from === String(p?.from ?? "");
    for (const threadId of this.copies())
      await this.line(threadId, async () => {
        for (const over of this.overs(threadId)) if (its(over) && !over.keep) await this.sweepOver(over);
        if (its(this.ready(threadId)) && !this.store.threads.some((t) => t.id === threadId)) await this.sweepCopy(threadId);
      });
    return null;
  }

  /* ---------- What is over goes ---------- */

  private copies() {
    try {
      return readdirSync(this.dir).filter((d) => ID.test(d));
    } catch {
      return [];
    }
  }
  /** The trips of a session that are over and still have their folder here. */
  private overs(threadId: string): Over[] {
    try {
      return readdirSync(join(this.dir, threadId)).filter((f) => /^over-[\w-]+\.json$/.test(f)).flatMap((f) => ((o) => (o && ID.test(String(o.id)) ? [o] : []))(JSON.parse(readFileSync(join(this.dir, threadId, f), "utf8")) as Over));
    } catch {
      return [];
    }
  }
  private repoOf(projectId: string | undefined) {
    const repo = this.store.projects.find((x) => x.id === projectId)?.path;
    return repo && existsSync(repo) ? repo : undefined;
  }
  /** The session's folder in this engine's home, once nothing is left in it. */
  private tidy(threadId: string) {
    const dir = join(this.dir, threadId);
    if (existsSync(dir) && !readdirSync(dir).length) rmSync(dir, { recursive: true, force: true });
  }
  /** The ready copy of a session that isn't here: its files and its chat. */
  private async sweepCopy(threadId: string) {
    const repo = this.repoOf(this.ready(threadId)?.projectId);
    if (repo) await forget(repo, `copy/${threadId}`).catch(() => {});
    for (const f of ["copy.json", "back.json"]) rmSync(join(this.dir, threadId, f), { force: true });
    this.tidy(threadId);
  }
  /** A trip that is over, gone from here: its folder, its branch, its copies and what was packed. */
  private async sweepOver(over: Over) {
    const repo = this.repoOf(over.projectId);
    if (repo) {
      if (over.root) await this.unplace(repo, over.root);
      await run("git", [...NO_HOOKS, "branch", "-D", over.branch], { cwd: repo, input: "" });
      await forget(repo, `trips/${over.id}/`).catch(() => {});
    }
    for (const f of [`back-${over.id}.json`, `over-${over.id}.json`]) rmSync(join(this.dir, over.threadId, f), { force: true });
    this.tidy(over.threadId);
  }
  /** What was given back longer ago than TRIP_KEPT_MS, and copies as old of sessions that aren't here. */
  async sweep(now = this.now()) {
    for (const id of this.copies())
      await this.line(id, async () => {
        for (const over of this.overs(id)) if (!over.keep && now - over.doneAt >= this.waits.kept) await this.sweepOver(over);
        const at = this.ready(id)?.at;
        if (at !== undefined && now - at >= this.waits.kept && !this.store.threads.some((t) => t.id === id)) await this.sweepCopy(id);
      }).catch((e) => this.log(words(e)));
  }

  /** As this engine starts, once the runtime has carried on what it cut: one that waited waits again, one at work goes on, one being given back is. */
  start() {
    for (const t of this.store.threads) {
      const g = t.guest;
      if (!g) continue;
      if (g.state === "hold" && !g.problem) this.arm(t.id, g.wait);
      if (g.state === "winding") this.wind(t.id, "back", false);
      if (g.state === "live" && !this.runtime.isRunning(t.id)) {
        const last = this.store.timeline(t.id).findLast((x) => x.kind === "turn");
        // A crash came between its record and its first turn. Or its turn was cut and Settings here says cut work stays, which is said of this server's own.
        if (t.turns === g.turn || (this.store.settings.continueAfterRestart === false && last?.kind === "turn" && last.status === "stopped")) this.runtime.goOn(t.id, thereNote(g));
      }
    }
    void this.sweep().catch((e) => this.log(words(e)));
    this.hourly = setInterval(() => void this.sweep().catch((e) => this.log(words(e))), HOUR);
    this.hourly.unref?.();
  }
  stop() {
    this.stopped = true;
    clearInterval(this.hourly);
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    for (const c of this.winding.values()) c.abort();
  }
}
