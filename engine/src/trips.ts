/*
  Sessions that go on on a server of the person's and come back (contracts/src/trips.ts), this Mac's half: by the person's press ("Go on
  on NAME", "Bring it back") and by itself as the Mac falls asleep and wakes. Never made in a server's own engine. All of it is switched
  off in the app that is given out (TRIPS_ON): a session that is away all the same is then only brought home.

  The order of a leaving is the whole of its safety, and none of its steps may change places:
  1. the turn is brought to the end of a step and every process of its tool is gone (Runtime.cutBetween);
  2. the folder is copied, now that nobody writes in it;
  3. the session is frozen and its number goes up, on disk, in one write with the trip (Store.putTrip);
  4. only then "go" is said.
  From there on the session is taken back only on the server's answer. A call that got none leaves it frozen: the server may have heard
  it. The one way round that is the person's own press on "Go on here without it", which the server hears of before anything else.

  Coming back, what the server did is whole on this disk before any of it is taken in, each step is saved before it is taken and may be
  taken twice, and the changes go into the folder whole or stay beside it (trip-copy.ts mayLand, landIn).

  Three things hold all through. One trip a session: whatever was looked at before something was waited for is looked at again in the very
  tick that acts on it, as a person presses twice and has two windows (inHand, and Store.putTrip has the last word). A server is a
  stranger: it can't take a session that lives here, write in the person's name or have anything thrown away, and what it holds that this
  Mac doesn't know is shown and left be (strays). And every step has a way out that loses nothing: what can't go into the folder is put
  whole in a folder of its own (apart), what can't come at all stays on the server and is said to, and the chat comes home either way.

  Nothing here costs a person with no server anything: with none in the list no session is looked at, no folder read and nothing called.
*/
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BotServer, EngineEvent, FileChange, Item, Thread, Trip, TripAnswer, TripCan, TripGo, TripHeld, TripNote, TripPlan, TripStay, TripStray, TripThere } from "../../contracts/src/index.ts";
import { awaits, TRIP_FRESH_MS, TRIP_SLEEP_MS, TRIP_WAIT_MS, TRIPS_OFF, tripOpen, tripsAsk, tripsAuto } from "../../contracts/src/index.ts";
import { capture, changedPaths, changes, forget, inTheWay, isRepo, restore, undo, unlike } from "./checkpoints.ts";
import { run } from "./exec.ts";
import { cloneUrlProblem, originOf } from "./land.ts";
import { patchRulesOf } from "./patches.ts";
import type { Runtime } from "./runtime.ts";
import { Lost } from "./servers.ts";
import { writeAtomic, type Store } from "./store.ts";
import { CannotGo, chatSince, commitsHere, copyOf, copyRef, landIn, mayLand, never, orBack, packed, packTo, refAt, refusal, secretSent, shared, steers, titleOf, treeAt, tripItems, tripRef, unpack, type Copy, type Landing } from "./trip-copy.ts";
import { homeNote, mayGo, needsMac, rulesAt, staysWhy, TRIP_FOLDER, type StayFacts } from "./trip-rules.ts";
import { inside, vetBack, vetItems } from "./trip-vet.ts";
import type { Vault } from "./vault.ts";

const words = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 300);
/** How long a session the person sent may take to end its step. */
const STEP_MS = 30 * 60_000;

/** What is asked of the Mac's servers (servers.ts). */
export type TripServers = {
  list(): { servers: BotServer[] };
  connected(id: string): boolean;
  rpcVia(id: string, method: string, params?: unknown, ms?: number): Promise<unknown>;
  /** Every tunnel started afresh now, rather than when its old connection is found dead. */
  hurry?(): void;
};
export type TripsOptions = {
  store: Store;
  runtime: Runtime;
  servers: TripServers;
  env: NodeJS.ProcessEnv;
  /** Whether the feature is switched on (tripsSwitch). Off, no session goes, and one that is away is brought home. */
  on: boolean;
  vault?: Pick<Vault, "varsFor">;
  /** A print of the machine this runs on, by which a home copied to another Mac is told apart (Store.tripMac). */
  machine?: () => string | undefined;
  /** Whether a session's worktree is being set up or put back. */
  settingUp?: (threadId: string) => boolean;
  now?: () => number;
  log?: (line: string) => void;
  /** For a test: how long the sleep is held, the wait a server is told, how often a recall is asked again, how fresh a copy is kept, a call's answer, and the look at what is there. */
  waits?: { sleep?: number; begin?: number; again?: number; fresh?: number; call?: number; look?: number; step?: number; later?: number };
};

/** A print of this machine's hardware, never the id itself; undefined where none is to be had. Asked once, and only for a home that has a trip or a server's yes. */
let hardware: { print?: string } | undefined;
export function machinePrint(): string | undefined {
  if (hardware) return hardware.print;
  let id: string | undefined;
  try {
    if (process.platform === "darwin") id = /"IOPlatformUUID" = "([\w-]+)"/.exec(execFileSync("/usr/sbin/ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"], { encoding: "utf8", timeout: 5000 }))?.[1];
    else if (process.platform === "linux") id = readFileSync("/etc/machine-id", "utf8").trim();
  } catch {
    // no id: this home goes by its own alone
  }
  hardware = id ? { print: createHash("sha256").update(`liner-trips ${id}`).digest("hex").slice(0, 32) } : {};
  return hardware.print;
}

/** A session's ready copy, as this Mac knows the server to have it. Only in memory: after a restart it is made anew. */
type Ready = { serverId: string; there: string; have: string[]; copy?: Copy; items?: Item[]; at: number };
/** What a server gave back, on this disk until it is taken in: `shift` is this Mac's clock less the server's. */
type Kept = { back: unknown; shift: number };
/** It stays, with why. */
class Stays extends Error {
  readonly stays: TripStay;
  readonly detail?: string;
  constructor(stays: TripStay, detail?: string) {
    super(detail ?? stays);
    this.stays = stays;
    this.detail = detail;
  }
}
/** Nothing was sent: the project's yes isn't there. */
class NotSent extends Error {}
/** The longest between two tries of what keeps failing. */
const LATER_MAX = 3_600_000;
/** The most sessions a server may say this Mac doesn't know of: past it that server isn't one to go by. */
const STRAYS = 50;

const realOf = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};
/** A remote's address without a password written in it: a sign-in stays here, and that server has its own. */
export const plainOrigin = (url: string) => url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]*@/i, (all, scheme: string) => (/^ssh:/i.test(scheme) ? all.replace(/:[^/@]*@$/, "@") : scheme));

export class Trips {
  private o: TripsOptions;
  private store: Store;
  private runtime: Runtime;
  private servers: TripServers;
  readonly on: boolean;
  private dir: string;
  private now: () => number;
  private waits: Required<NonNullable<TripsOptions["waits"]>>;
  private copies = new Map<string, Ready>();
  /** Which of those are being made now: one hand on each, or the server would end with one copy and this Mac name another. */
  private making = new Map<string, Promise<unknown>>();
  /** Trips a hand is on now: a press, a ping and a wake may all come at once. */
  private driving = new Map<string, Promise<void>>();
  private going = new Map<string, AbortController>();
  /** Between `trips.sleep` and `trips.wake`: nothing is called home to a shut Mac. */
  private asleep = false;
  private sleptAt = 0;
  /** Sessions cut for a sleep that didn't go, with what they were cut in: they go on as the Mac wakes. */
  private waiting = new Map<string, "between" | "midstep">();
  /** Why each session at work stayed as the Mac slept, said in its chat once it is awake. */
  private stayed = new Map<string, { stays: TripStay; detail?: string }>();
  private looks?: NodeJS.Timeout;
  private freshens = new Map<string, NodeJS.Timeout>();
  private looked = new Map<string, number>();
  /** What failed, by trip: how often, and when it is tried again. A press tries at once. */
  private later = new Map<string, { n: number; at: number }>();
  /** Sessions servers hold that this Mac doesn't know, or that live here too, by their trip. */
  private odd = new Map<string, TripStray & { held: TripHeld }>();
  private off: () => void;
  private stopped = false;

  constructor(o: TripsOptions) {
    this.o = o;
    this.store = o.store;
    this.runtime = o.runtime;
    this.servers = o.servers;
    this.on = o.on;
    this.now = o.now ?? Date.now;
    this.dir = join(o.store.home, "trips");
    const w = o.waits ?? {};
    this.waits = { sleep: w.sleep ?? TRIP_SLEEP_MS, begin: w.begin ?? TRIP_WAIT_MS, again: w.again ?? 2000, fresh: w.fresh ?? TRIP_FRESH_MS, call: w.call ?? 60_000, look: w.look ?? 5000, step: w.step ?? STEP_MS, later: w.later ?? 30_000 };
    this.off = this.store.on((e) => this.heard(e));
  }

  private open() {
    if (!this.on) throw new Error(TRIPS_OFF);
  }
  private log(line: string) {
    (this.o.log ?? ((l: string) => console.error(l)))(`[trips] ${line}`);
  }
  private find = (id: string) => this.store.trips.find((t) => t.id === id);
  private thread = (id: string) => this.store.threads.find((t) => t.id === id);
  private project = (id: string) => this.store.projects.find((p) => p.id === id);
  private cwdOf = (t: Thread) => t.worktree?.path ?? this.project(t.projectId)?.path ?? "";
  /** The trip a session is on now, or the last one it was. */
  private tripOf = (threadId: string) => this.store.trips.findLast((t) => t.threadId === threadId && (tripOpen(t) || t.step === "packing")) ?? this.store.trips.findLast((t) => t.threadId === threadId);
  /** The server work goes to: the one asked for, else the first that answers and takes sessions, else the first there is. */
  private server(id?: string): BotServer | undefined {
    const all = this.servers.list().servers;
    return id !== undefined ? all.find((s) => s.id === id) : (all.find((s) => this.servers.connected(s.id) && s.facts?.trips) ?? all[0]);
  }
  /** A call that carries nothing of the person's code. */
  private ask<T>(serverId: string, method: string, params: Record<string, unknown>, ms = this.waits.call) {
    return this.servers.rpcVia(serverId, method, { mac: this.mac(), ...params }, ms) as Promise<T>;
  }
  /** This home's id to a server, one of its own on each machine. */
  private mac = () => this.store.tripMac((this.o.machine ?? machinePrint)());
  /** The home a trip was sent under, for every call about it. */
  private whose = (trip: Trip) => (trip.mac ? { mac: trip.mac } : {});
  /** The trip a session is on, from the press to its being home: never more than one. */
  private inHand = (threadId: string) => this.store.trips.find((x) => x.threadId === threadId && (x.step === "packing" || tripOpen(x)));
  /** Whether a session is on a trip, or something of one isn't settled: its changes wait beside, or that same server still holds it. */
  private busy = (threadId: string, serverId?: string) => this.store.trips.some((x) => x.threadId === threadId && (x.step === "packing" || tripOpen(x) || (x.step === "aside" && !x.settled) || ((x.owes === "done" || x.owes === "disown") && (serverId === undefined || x.serverId === serverId))));
  /** Another session at work in the same folder. */
  private beside = (t: Thread, cwd: string) => this.store.threads.find((x) => x.id !== t.id && x.bot === undefined && !(x.sideOf && x.access === "read") && !x.lives && this.runtime.inFolder(x.id) && realOf(this.cwdOf(x)) === realOf(cwd));
  /** Notes that something about a trip failed: the next try by itself comes later each time. */
  private put(id: string) {
    const n = (this.later.get(id)?.n ?? 0) + 1;
    this.later.set(id, { n, at: this.now() + Math.min(this.waits.later * 2 ** (n - 1), LATER_MAX) });
  }
  private due = (id: string) => this.now() >= (this.later.get(id)?.at ?? 0);
  /** Whether a project's code may go to a server: the person's yes (trip-rules.ts mayGo). */
  may = (projectId: string, serverId: string) => mayGo(this.project(projectId), serverId, tripsAsk(this.store.settings));
  /** The one way files and chats leave this Mac for a server: the yes is asked for here, right before, so no caller can forget it. */
  private carry<T>(projectId: string, serverId: string, method: "trip.put" | "trip.go", params: Record<string, unknown>, ms?: number) {
    if (!this.may(projectId, serverId)) return Promise.reject(new NotSent("That project's code may not go there."));
    return this.ask<T>(serverId, method, params, ms);
  }

  /* ---------- What the app asks ---------- */

  /** All that says why a session stays, for one that would go to `server`. Its files are looked at only where nothing else keeps it. */
  private async why(t: Thread, by: "hand" | "sleep", server: BotServer | undefined): Promise<{ stays: TripStay; detail?: string } | undefined> {
    const project = this.project(t.projectId);
    const cwd = this.cwdOf(t);
    const r = this.runtime.resolve(t);
    const items = this.store.timeline(t.id);
    const mark = items.findLast((x) => x.kind === "turn");
    const others = this.beside(t, cwd);
    const f: StayFacts = {
      by,
      auto: tripsAuto(this.store.settings),
      thread: t,
      project,
      provider: r.provider,
      named: !t.agent.startsWith("@"),
      ...((mac) => (mac ? { mac } : {}))(needsMac({ items, turns: t.turns, cwd, secrets: Boolean(this.o.vault?.varsFor(t, r.provider).print) })),
      ...(server ? { server: { id: server.id, connected: this.servers.connected(server.id), facts: server.facts } } : {}),
      asks: tripsAsk(this.store.settings),
      ...(others ? { shared: others.title } : {}),
      asking: items.some((x) => (x.kind === "approval" || x.kind === "question" || x.kind === "proposal") && x.state === "asking"),
      running: this.runtime.isRunning(t.id),
      cut: mark?.kind === "turn" && mark.status === "stopped" && mark.turn === t.turns,
      busy: this.busy(t.id, server?.id) || Boolean(this.o.settingUp?.(t.id)) || (this.runtime.isRunning(t.id) && this.runtime.runningTurn(t.id) === undefined),
    };
    // What the session is and where it works come before its files, which take git to look at, and its files before the yes.
    const first = staysWhy(f);
    if (first && first.stays !== "ask" && first.stays !== "no") return first;
    const no = (await refusal(cwd)) ?? (await this.unreachable(cwd));
    return no ? { stays: "git", detail: no.what } : first;
  }
  /** A repository no server can clone. */
  private async unreachable(cwd: string): Promise<CannotGo | undefined> {
    const origin = await originOf(cwd, this.o.env);
    if (!origin) return new CannotGo("git", "This project has no remote a server can clone.");
    const why = cloneUrlProblem(origin);
    return why ? new CannotGo("git", why) : undefined;
  }

  /** trips.plan: whether a session could go now, and what it would take. */
  async plan(p: { threadId?: unknown; serverId?: unknown }): Promise<TripPlan> {
    this.open();
    const t = this.store.thread(String(p?.threadId ?? ""));
    const s = this.server(typeof p?.serverId === "string" ? p.serverId : undefined);
    const project = this.project(t.projectId);
    const no = await this.why(t, "hand", s);
    const of: TripPlan = { ...(s ? { server: { id: s.id, name: s.name } } : {}), ...(project ? { project: { id: project.id, name: project.name } } : {}) };
    if (!no) return of;
    return no.stays === "ask" ? { ...of, ask: true } : { ...of, ...no };
  }

  /** trips.answer: the one yes or no for a project's code on a server, the last one said. A no takes what was copied there away, as soon as that server hears it. */
  answer(p: { projectId?: unknown; serverId?: unknown; yes?: unknown }): null {
    this.open();
    const project = this.store.project(String(p?.projectId ?? ""));
    const s = this.server(String(p?.serverId ?? ""));
    if (!s) throw new Error("That server isn't in Liner Code's list any more.");
    const yes = p.yes === true;
    // Before any session can go: a home put back from a backup knows its own on that server by it.
    this.mac();
    this.store.putProject({ ...project, trips: { ...project.trips, [s.id]: { yes, at: this.now(), ...(yes ? {} : { tell: true as const }) } } });
    this.store.flush();
    for (const [id, c] of this.copies) if (c.serverId === s.id && this.thread(id)?.projectId === project.id) this.copies.delete(id);
    if (!yes) void this.owed(s.id).catch(() => {});
    return null;
  }

  /**
    trips.send, Go on on NAME: it goes as its running step ends. What came of the press at once: on its way, why it can't, that its
    project's code hasn't been asked about, or what it left running that would end (`ends`, until the person says so too). Pressed again,
    from another window say, it is the same trip.
  */
  async send(p: { threadId?: unknown; serverId?: unknown; ends?: unknown }): Promise<TripPlan> {
    this.open();
    const id = String(p?.threadId ?? "");
    const on = (trip: Trip): TripPlan => ({ server: { id: trip.serverId, name: trip.server }, trip });
    const had = this.inHand(id);
    if (had) return on(had);
    const plan = await this.plan(p);
    const ends = plan.stays || plan.ask || !plan.server || p.ends === true ? [] : await this.runtime.leftRunning(id);
    // Whatever was pressed while this looked: from here to the trip's record nothing is waited for.
    const now = this.inHand(id);
    if (now) return on(now);
    if (plan.stays || plan.ask || !plan.server) return plan;
    if (ends.length) return { ...plan, ends };
    const t = this.store.thread(id);
    if (t.lives || this.busy(id, plan.server.id)) return { ...plan, stays: "busy" };
    const trip = this.begin(t, plan.server, "hand");
    void this.leave(trip.id).catch((e) => this.log(`${trip.id}: ${words(e)}`));
    return { ...plan, trip };
  }

  /** trips.back, Bring it back: as its step there ends, at once with `now`, or without its files where that server can't give those back. A press tries at once, whatever failed before. */
  async back(p: { threadId?: unknown; now?: unknown; files?: unknown }): Promise<Trip> {
    const trip = this.tripOf(String(p?.threadId ?? ""));
    if (trip?.step === "packing") {
      // Nothing of it was sent yet: it stays.
      this.going.get(trip.id)?.abort();
      return trip;
    }
    if (!trip || !tripOpen(trip)) throw new Error("That session is on this Mac already.");
    const called = p.files === false ? "chat" : p.now === true || trip.called === "now" ? "now" : "step";
    const next = trip.step === "taking" ? trip : this.store.putTrip({ ...trip, called, stuck: undefined });
    this.later.delete(trip.id);
    void this.drive(trip.id);
    return next;
  }

  /**
    trips.here, Go on here without it: while that server gives no answer, or none that gives the session back. The session's number goes
    above that trip's, so whatever runs there still is an old copy, and that server is told so before anything else is asked of it. Where
    what it did is on this disk already and won't go in, it is left beside instead, or whole in a folder of its own.
  */
  async here(p: { threadId?: unknown }): Promise<Trip> {
    const trip = this.tripOf(String(p?.threadId ?? ""));
    if (!trip || !tripOpen(trip)) throw new Error("That session is on this Mac already.");
    if (trip.step === "taking") {
      if (!trip.error && !trip.waits) throw new Error(`${trip.server} has given it back already. It is being taken in.`);
      this.later.delete(trip.id);
      return this.alone(trip.id, () => this.takeIn(trip.id, true));
    }
    // Asked with a call that changes nothing there: a recall would end its work for a press that is then refused.
    const answers = await this.ask<{ held?: unknown }>(trip.serverId, "trip.held", this.whose(trip), Math.min(this.waits.call, 10_000)).then((a) => Array.isArray(a?.held), () => false);
    if (answers && !trip.error) {
      void this.drive(trip.id);
      throw new Error(`${trip.server} answers again. Bring the session back from there instead.`);
    }
    return this.alone(trip.id, async () => {
      const at = this.find(trip.id);
      if (!at || !awaits(at, at.epoch)) throw new Error("That was settled meanwhile.");
      // It answers, and only can't give it back: its copy is stopped before this one goes on, and only where it can't do that either is the person's word enough.
      if (answers && !at.mac) {
        const epoch = (this.store.thread(at.threadId).epoch ?? at.epoch) + 1;
        for (let i = 0; i < 40; i++) {
          const r = await this.ask<{ runs?: true }>(at.serverId, "trip.disown", { ...this.whose(at), threadId: at.threadId, epoch }).catch(() => undefined);
          if (!r?.runs) break;
          if (i === 39) throw new Error(`${at.server} is still stopping it. Try again in a moment.`);
          await new Promise((ok) => setTimeout(ok, this.waits.again));
        }
      }
      const now = this.find(trip.id);
      if (!now || !awaits(now, now.epoch)) throw new Error("That was settled meanwhile.");
      const t = this.store.thread(now.threadId);
      // What another Mac sent is that one's: it hears nothing of this.
      const next = this.store.putTrip({ ...now, step: "forced", owes: now.mac ? undefined : "disown", error: undefined, unreached: undefined, stuck: undefined }, { lives: undefined, epoch: (t.epoch ?? now.epoch) + 1, ...this.unasked(t) });
      this.later.delete(next.id);
      this.note(next, "forced", {});
      this.resume(next.threadId, homeNote({ ran: false, cut: next.cut }), Boolean(next.cut));
      return next;
    });
  }
  /** A session that waited for an answer there waits no more. */
  private unasked = (t: Thread): Partial<Thread> => (t.status === "waiting" ? { status: "idle", asking: undefined } : {});

  /**
    trips.use: what waits beside the person's files. "there" puts it in over theirs, a snapshot of theirs first; "here" leaves it be, and
    after "there" takes it back again. Either way it stays in the repository until the session is deleted, and a turn that was cut goes on.
    One that breaks halfway leaves the folder as it was.
  */
  async use(p: { tripId?: unknown; whose?: unknown }): Promise<Trip> {
    const id = String(p?.tripId ?? "");
    const whose = p?.whose;
    if (whose !== "there" && whose !== "here") throw new Error("Pick whose files stay.");
    return this.alone(id, async () => {
      const trip = this.find(id);
      const t = trip && this.thread(trip.threadId);
      if (!trip?.to || !t || trip.step !== "aside") throw new Error("Nothing of that waits beside your files.");
      if (trip.settled === whose) return trip;
      const cwd = this.cwdOf(t);
      const first = !trip.settled;
      if (whose === "there" || trip.settled === "there")
        await this.runtime.landing(cwd, async () => {
          if (t.lives || this.inHand(t.id)) throw new Error("This session is on its way to a server.");
          if (this.runtime.isRunning(t.id)) throw new Error("Stop the session before its files are changed.");
          const other = this.beside(t, cwd);
          if (other) throw new Error(`“${other.title}” works in the same folder. Wait until it ends.`);
          // Nothing of it starts while its files change.
          this.runtime.moving.add(t.id);
          try {
            await (whose === "there" ? this.over(cwd, trip) : this.unover(cwd, trip));
          } finally {
            this.runtime.moving.delete(t.id);
          }
          this.shown(trip, whose === "there");
        });
      const late = trip.beside?.why === "late";
      // As it stands now: what its server was told meanwhile stays said.
      const next = this.store.putTrip({ ...this.find(id)!, settled: whose }, { toReview: this.runtime.toReview(t.id), ...(first && this.store.thread(t.id).status === "waiting" ? { status: trip.cut && !late ? ("idle" as const) : ("done" as const) } : {}) });
      // One that went on without it has long gone on from its cut turn.
      if (first) this.resume(t.id, homeNote({ ran: true, cut: trip.cut, beside: whose === "here", left: trip.left }), Boolean(trip.cut) && !late);
      else this.runtime.letGo(t.id);
      return next;
    });
  }
  /** What of a trip can be put in when the person says so: all but what no disk here can take. */
  private async takes(cwd: string, trip: Trip) {
    const not = new Set(await never(cwd, trip.commit, trip.to!));
    return [...((await changedPaths(cwd, trip.commit, trip.to!)) ?? [])].filter((x) => inside(x) && !not.has(x));
  }
  /** The server's version of every file it changed, over the person's. What of theirs no snapshot holds (git ignores it) is put beside under another name first. */
  private async over(cwd: string, trip: Trip) {
    const [to, mine] = [trip.to!, tripRef(trip.id, "mine")];
    const paths = await this.takes(cwd, trip);
    const want = new Set(paths);
    const files = (await changes(cwd, to, trip.commit)).filter((f) => want.has(f.path) && (f.from === undefined || want.has(f.from)));
    // Looked at before a single name is touched: a link over one of these is another place's door.
    const stops = await inTheWay(cwd, files.flatMap((f) => (f.status === "added" ? [] : [f.from ?? f.path])), files.flatMap((f) => (f.status === "added" || f.status === "renamed" ? [f.path] : [])));
    if (stops) throw new Error(`${stops}, so nothing was changed.`);
    // Of the folder as it is now: one from an earlier press is of another moment.
    if (!(await capture(cwd, mine.slice("refs/liner/".length)))) throw new Error("Couldn't take a snapshot of your files first, so nothing was changed.");
    const kept = (await refAt(cwd, mine))!;
    const aside: [string, string][] = [];
    try {
      await orBack(cwd, kept, paths, async () => {
        const comes = new Set(await unlike(cwd, to, paths));
        for (const f of await unlike(cwd, kept, paths)) {
          // There already as it comes, or under a link that goes: nothing of the person's.
          if (!comes.has(f) || !existsSync(join(cwd, f)) || (await inTheWay(cwd, [], [f]))) continue;
          const at = join(cwd, f);
          let as = `${at}.mine`;
          for (let i = 2; existsSync(as); i++) as = `${at}.mine-${i}`;
          renameSync(at, as);
          aside.push([as, at]);
        }
        await restore(cwd, to, files);
        const off = await unlike(cwd, to, paths);
        if (off.length) throw new Error(`${off[0]} couldn't be written.`);
        if (!(await capture(cwd, tripRef(trip.id, "used").slice("refs/liner/".length)))) throw new Error("Couldn't take a snapshot of the files after.");
      });
    } catch (e) {
      for (const [as, at] of aside) if (!existsSync(at)) renameSync(as, at);
      throw e;
    }
  }
  /** The person's own files back, after they took the server's: nothing they changed since is written over. */
  private async unover(cwd: string, trip: Trip) {
    const was = await refAt(cwd, tripRef(trip.id, "mine"));
    const after = await refAt(cwd, tripRef(trip.id, "used"));
    if (!was || !after) throw new Error("The snapshot from before is gone from the repository.");
    const files = await changes(cwd, was, after);
    // What of theirs git passed over went beside under another name (over), so every new file here came from the server.
    const now = await undo(cwd, `trips/${trip.id}/undone`, [{ from: was, to: after, files }], false, undefined, true);
    const off = await unlike(cwd, was, [...((await changedPaths(cwd, was, after)) ?? [])]);
    if (off.length) throw new Error(`${off[0]} couldn't be put back. The files as they were are kept in ${now.slice(0, 12)}.`);
  }
  /** What was done there, as in the folder or not: what waits beside isn't counted as changed here, and can't be undone here. */
  private shown(trip: Trip, there: boolean) {
    for (const x of this.store.timeline(trip.threadId)) if (x.kind === "checkpoint" && x.id === `cp_${trip.id}` && Boolean(x.reverted) === there) this.store.putItem(trip.threadId, { ...x, reverted: !there, beside: there ? undefined : trip.server });
  }

  /* ---------- Leaving ---------- */

  private begin(t: Thread, s: { id: string; name: string }, by: Trip["by"]): Trip {
    const at = this.now();
    return this.store.putTrip({ id: `tr_${randomBytes(8).toString("hex")}`, threadId: t.id, projectId: t.projectId, serverId: s.id, server: s.name, epoch: t.epoch ?? 0, by, step: "packing", turn: t.turns, head: "", commit: "", tree: "", left: [], at, updatedAt: at });
  }

  /** The ready copy of a session on a server, brought up to date: its project made ready there the first time, then only what is new. Nothing runs for it. */
  private async freshen(t: Thread, serverId: string): Promise<Ready> {
    while (this.making.has(t.id)) await this.making.get(t.id)!.catch(() => {});
    const made = this.fresh(t, serverId);
    this.making.set(t.id, made);
    try {
      return await made;
    } finally {
      this.making.delete(t.id);
    }
  }
  private async fresh(t: Thread, serverId: string): Promise<Ready> {
    const cwd = this.cwdOf(t);
    const had = this.copies.get(t.id);
    let r = had?.serverId === serverId ? had : undefined;
    if (!r) {
      const project = this.store.project(t.projectId);
      const { provider, model } = this.runtime.resolve(t);
      const can = await this.ask<TripCan>(serverId, "trip.can", { projectId: t.projectId, name: project.name, origin: plainOrigin(await originOf(cwd, this.o.env)), tool: provider, model }, 15 * 60_000);
      if (!can?.can) throw new Stays("server", can?.why === "busy" ? "away" : (can?.why ?? "project"));
      r = { serverId, there: can.projectId, have: await shared(cwd, can.have), at: 0 };
    }
    const c = await copyOf(cwd, t.id);
    const files = await this.filesTo(cwd, t.id, c, r);
    const items = tripItems(this.store.timeline(t.id));
    const chat = chatSince(r.items, items);
    if (files || chat.items.length || chat.drop?.length || chat.whole) {
      const said = await this.carry<{ ok: boolean; words?: string }>(t.projectId, serverId, "trip.put", { threadId: t.id, projectId: r.there, from: t.projectId, ...(files ? { files } : {}), chat });
      if (said?.ok !== true) {
        this.copies.delete(t.id);
        throw new Stays("copy", said?.words);
      }
    }
    r = { ...r, ...(files ? { copy: c, have: [...r.have, c.commit, c.head] } : {}), items, at: this.now() };
    this.copies.set(t.id, r);
    return r;
  }
  /** The files as a call carries them, or nothing where the server has this very tree already. */
  private async filesTo(cwd: string, threadId: string, c: Copy, r: Ready) {
    if (r.copy && r.copy.tree === c.tree && r.copy.head === c.head) return undefined;
    const secret = await secretSent(cwd, c.head, r.have);
    if (secret) throw new CannotGo("git", `${secret} is in a commit that isn't pushed.`);
    return packed(c, await packTo(cwd, [copyRef(threadId)], r.have));
  }

  /** Takes a session from this Mac to its server, or leaves it as it was. `until`: when a sleep can't be held any longer. */
  private async leave(id: string, until?: number) {
    const abort = new AbortController();
    this.going.set(id, abort);
    const trip = () => {
      const now = this.find(id);
      // Its session was deleted as it got ready.
      if (!now) throw new Stays("here");
      return now;
    };
    const { threadId, serverId, by } = trip();
    /** What is waited for before "go" ends as the person says it stays: a server that hangs holds nobody. */
    const unless = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => (abort.signal.aborted ? no(new Stays("here")) : abort.signal.addEventListener("abort", () => no(new Stays("here")), { once: true })))]);
    /** What it was cut in, where it was: it goes on with that wherever it ends up. */
    let cut: Trip["cut"];
    /** "Go" was said and not refused: from here on only the server's answer gives the session back, whatever fails on this side. */
    let sent = false;
    const over = () => (abort.signal.aborted || this.stopped ? new Stays("here") : until !== undefined && (this.now() > until || !this.asleep) ? new Stays("copy") : undefined);
    try {
      // One being brought up to date as the Mac falls asleep is waited for: a "go" that names the copy before it would be refused.
      const making = this.making.get(threadId);
      if (making && until !== undefined) {
        let timer: NodeJS.Timeout | undefined;
        const made = await Promise.race([making.then(() => true, () => true), new Promise<false>((ok) => (timer = setTimeout(() => ok(false), Math.max(0, until - this.now()))))]).finally(() => clearTimeout(timer));
        if (!made) throw new Stays("copy");
      }
      let r = this.copies.get(threadId);
      if (by === "hand" || r?.serverId !== serverId) r = await unless(this.freshen(this.store.thread(threadId), serverId));
      if (over()) throw over()!;
      // From here on nothing of it starts here, and what is written waits.
      this.runtime.moving.add(threadId);
      const ran = this.runtime.runningTurn(threadId) !== undefined;
      if (by === "sleep" && (await this.runtime.leftRunning(threadId)).length) throw new Stays("midstep");
      const left = until === undefined ? this.waits.step : Math.max(0, until - this.now());
      const end = await this.runtime.cutBetween(threadId, { ms: left, at: by === "hand" ? "step" : "between", leave: abort.signal });
      if (end.cut) cut = end.how === "midstep" ? "midstep" : "between";
      if (end.how === "late" || (by === "sleep" && end.how === "midstep")) throw new Stays("midstep");
      const t = this.store.thread(threadId);
      // Its turn ended by itself, or by the person's Stop, as this waited: there is nothing to go on with.
      if (ran && !end.cut) throw new Stays("idle");
      if (over()) throw over()!;
      const cwd = this.cwdOf(t);
      const c = await copyOf(cwd, threadId, { ...(end.after ? { raw: end.after } : {}) });
      const files = (await this.filesTo(cwd, threadId, c, r)) ?? packed(r.copy!);
      const at = { commit: files.commit, tree: files.tree, head: files.head, ...(files.branch ? { branch: files.branch } : {}) };
      await run("git", ["update-ref", tripRef(id, "base"), at.commit], { cwd });
      const chat = chatSince(r.items, tripItems(this.store.timeline(threadId)));
      const x = this.runtime.resolve(t);
      const asAuto = t.access === "full";
      if (over()) throw over()!;
      // Frozen here, on disk, before a word of it is said. What throws here undoes itself: nothing was sent.
      const now = this.store.thread(threadId);
      if (trip().step !== "packing" || now.lives) throw new Stays("busy");
      const epoch = (now.epoch ?? 0) + 1;
      const froze = this.store.putTrip({ ...trip(), ...at, step: "leaving", epoch, turn: t.turns, left: c.left, at: this.now(), cut: cut ?? this.cutIn(threadId, t.turns), ...(asAuto ? { asAuto } : {}) }, { epoch, lives: { on: serverId, name: trip().server, state: "leaving", moveId: id, at: this.now() } });
      if (over()) throw over()!;
      const rules = rulesAt({ ...patchRulesOf(this.store.settings.permissionRules ?? [], this.store.home, this.project(t.projectId)?.path), guard: this.store.settings.guardDestructive, capUsd: this.store.settings.capUsd ?? 0 }, cwd, TRIP_FOLDER);
      let said: TripGo;
      sent = true;
      try {
        said = await this.carry<TripGo>(t.projectId, serverId, "trip.go", { id, epoch, projectId: r.there, from: t.projectId, files, chat, rules, left: c.left, wait: by === "hand" ? 0 : this.waits.begin, thread: { id: threadId, title: titleOf(t.title), agent: `@${x.provider}:${x.model}`, access: t.access, turns: t.turns, usage: t.usage, createdAt: t.createdAt, ...(x.effort ? { effort: x.effort } : {}), ...(t.spendLimit ? { spendLimit: t.spendLimit } : {}) } }, until === undefined ? 5 * 60_000 : Math.max(500, until - this.now()));
      } catch (e) {
        if (e instanceof NotSent) {
          sent = false;
          throw new Stays("no");
        }
        // No answer: the server may have it. It stays frozen, and is asked for.
        this.log(`${id}: ${words(e)}`);
        if (this.find(id)?.step === "leaving") this.store.showTrip({ ...this.find(id)!, error: words(e), unreached: true });
        return;
      } finally {
        this.copies.delete(threadId);
      }
      // The person went on without it while the answer was on its way: the server hears that instead (owed), whatever it says here.
      if (!awaits(this.find(id), epoch)) return;
      if ((said as { took?: unknown })?.took === true) {
        const gone = this.store.putTrip({ ...this.find(id)!, step: "away", there: { state: "hold", at: this.now() } }, { lives: { ...this.store.thread(threadId).lives!, state: "gone" } });
        this.note(gone, "went", asAuto ? { asAuto } : {});
        return;
      }
      if (typeof (said as { refused?: unknown })?.refused === "string") {
        sent = false;
        // Its number is lower than one that server has heard of: this home was put back from a backup, and the next leaving goes above it.
        const { seen } = said as { seen?: unknown };
        if (Number.isSafeInteger(seen) && (seen as number) > epoch) this.store.patchThread(threadId, { epoch: seen as number });
        // It may hold this very session from before: what it holds is looked at right away, not at the next ping.
        void this.met(serverId).catch(() => {});
        throw new Stays("server", "refused");
      }
      // Not a word this Mac knows: it isn't leave to go on.
      this.store.showTrip({ ...this.find(id)!, error: `${froze.server} gave an answer that isn't one.` });
    } catch (e) {
      if (sent) return void this.log(`${id}: ${words(e)}`);
      const why = e instanceof Stays ? { stays: e.stays, detail: e.detail } : e instanceof Lost ? { stays: "server" as const, detail: "away" } : e instanceof CannotGo ? { stays: e.id, detail: e.what } : { stays: "copy" as const, detail: words(e) };
      if (!(e instanceof Stays) && !(e instanceof CannotGo)) this.log(`${id}: ${words(e)}`);
      this.stay(id, why, cut);
    } finally {
      this.runtime.moving.delete(threadId);
      this.going.delete(id);
      // What was written meanwhile, where nothing took it up.
      if (this.thread(threadId) && !this.thread(threadId)!.lives && !this.waiting.has(threadId) && !this.runtime.isRunning(threadId)) this.runtime.letGo(threadId);
      // One that got no answer, that was called back as it left, or that this Mac woke before.
      const now = this.find(id);
      if (now && tripOpen(now) && !this.asleep && (now.step === "leaving" || now.called || now.by === "sleep")) void this.drive(id);
      this.watch();
    }
  }
  /** Whether a session's last turn was cut before this, by a restart or a Stop: it goes on with that one. */
  private cutIn(threadId: string, turn: number): Trip["cut"] {
    const items = this.store.timeline(threadId).filter((x) => x.turn === turn);
    const mark = items.findLast((x) => x.kind === "turn");
    return mark?.kind === "turn" && mark.status === "stopped" ? (items.some((x) => x.kind === "tool" && x.status === "stopped") ? "midstep" : "between") : undefined;
  }

  /** A session that didn't go is as it was: unfrozen, its number kept, and its cut turn goes on, at once or as the Mac wakes. */
  private stay(id: string, why: { stays: TripStay; detail?: string }, cut: Trip["cut"]) {
    const trip = this.find(id);
    if (!trip || (trip.step !== "packing" && trip.step !== "leaving")) return;
    this.runtime.moving.delete(trip.threadId);
    const next: Trip = { ...trip, step: "kept", why: why.stays, ...(why.detail ? { detail: why.detail } : {}), ...(cut ? { cut } : {}) };
    try {
      this.store.putTrip(next, this.thread(trip.threadId)?.lives?.moveId === id ? { lives: undefined } : {});
    } catch (e) {
      // Not on disk: frozen as it is, it is asked for like any other, and the server says it never had it.
      this.log(`${id}: ${words(e)}`);
      return;
    }
    if (trip.by === "hand" && !this.asleep) return cut ? void this.resume(trip.threadId, homeNote({ ran: false, cut }), true) : undefined;
    if (cut) this.waiting.set(trip.threadId, cut);
    this.stayed.set(trip.threadId, why);
    if (!this.asleep) this.awake();
  }

  /** A session lives here again: its cut turn goes on, told where it is, or what waited in its queue goes. */
  private resume(threadId: string, why: string, cut: boolean) {
    this.runtime.moving.delete(threadId);
    this.waiting.delete(threadId);
    if (cut && this.runtime.goOn(threadId, why, undefined, true)) return;
    this.runtime.releaseQueue(threadId);
    this.runtime.letGo(threadId);
  }

  /* ---------- Sleep and wake ---------- */

  /** trips.sleep: this Mac falls asleep. Every session at work that can goes, all at once, within the time the sleep is held. How many went. */
  async sleep(): Promise<{ went: number }> {
    if (!this.on || !this.servers.list().servers.length) return { went: 0 };
    this.asleep = true;
    this.sleptAt = this.now();
    const until = this.sleptAt + this.waits.sleep * 0.85;
    if (!tripsAuto(this.store.settings)) return { went: 0 };
    const left = await Promise.all(
      this.store.threads
        .filter((t) => this.runtime.isRunning(t.id) && !t.lives && !t.bot && !t.sideOf && !t.remote)
        .map(async (t) => {
          const s = this.server();
          const no = await this.why(t, "sleep", s);
          if (no || !s) return void this.stayed.set(t.id, no ?? { stays: "server", detail: "none" });
          // A first copy may take minutes: one that isn't there yet can't be made in a sleep.
          if (this.copies.get(t.id)?.serverId !== s.id) return void this.stayed.set(t.id, { stays: "copy" });
          if (this.thread(t.id)?.lives || this.busy(t.id, s.id)) return;
          const trip = this.begin(t, s, "sleep");
          let timer: NodeJS.Timeout | undefined;
          await Promise.race([this.leave(trip.id, until), new Promise<void>((r) => (timer = setTimeout(r, Math.max(0, this.waits.sleep * 0.95 - (this.now() - this.sleptAt)))))]).finally(() => clearTimeout(timer));
          return this.find(trip.id)?.step === "away";
        }),
    );
    return { went: left.filter(Boolean).length };
  }

  /** trips.wake: this Mac is awake with its display on. What didn't go goes on, and what went is called back. Nothing to do when nothing slept, so it may be said often. */
  wake(): null {
    if (!this.on) return null;
    const slept = this.asleep;
    this.asleep = false;
    if (slept) {
      this.servers.hurry?.();
      this.awake();
    }
    this.later.clear();
    for (const t of this.store.trips) if (tripOpen(t) && (t.by === "sleep" || t.step === "taking")) void this.drive(t.id);
    return null;
  }
  /** What the sleep stopped here goes on, each said why it stayed. */
  private awake() {
    for (const [threadId, why] of [...this.stayed]) {
      this.stayed.delete(threadId);
      const t = this.thread(threadId);
      // Reasons that hold every night are Settings', not the chat's.
      if (!t || ["off", "here", "kind", "tool", "ask", "no", "idle", "busy"].includes(why.stays)) continue;
      const mid = why.stays === "midstep" ? this.store.timeline(threadId).findLast((x): x is Extract<Item, { kind: "tool" }> => x.kind === "tool" && (x.status === "running" || x.status === "stopped"))?.title.replace(/^Run\s+/, "") : undefined;
      this.say(threadId, `tw_${this.sleptAt.toString(36)}_${threadId}`, { id: "", what: "waits", slept: true, why: why.stays, ...(mid ? { doing: mid.slice(0, 80) } : {}) });
    }
    for (const [threadId, cut] of [...this.waiting]) this.resume(threadId, homeNote({ ran: false, cut }), true);
  }

  /* ---------- Coming back ---------- */

  /** One hand on a trip at a time. */
  private async alone<T>(id: string, work: () => Promise<T>): Promise<T> {
    while (this.driving.has(id)) await this.driving.get(id);
    let over!: () => void;
    this.driving.set(id, new Promise<void>((r) => (over = r)));
    try {
      return await work();
    } finally {
      this.driving.delete(id);
      over();
    }
  }

  /** Brings a trip as far as it goes now: called back, taken in, home. What it can't do now it does at the server's next answer, ever less often where it keeps failing, and never while this Mac sleeps. */
  private async drive(id: string): Promise<void> {
    if (this.driving.has(id) || !this.due(id)) return;
    await this.alone(id, async () => {
      try {
        while (!this.stopped && !this.asleep) {
          const trip = this.find(id);
          if (!trip || !tripOpen(trip) || this.going.has(id)) return;
          // Another Mac's, by now: only the person can say that this one took its place.
          if (trip.mac && !trip.called && trip.step !== "taking") return;
          if (trip.step === "away" && !trip.called && trip.by === "hand" && this.on) return;
          if (trip.step === "taking") return void (await this.takeIn(id));
          if (!(await this.call(trip))) return;
        }
      } catch (e) {
        const trip = this.find(id);
        this.log(`${id}: ${words(e)}`);
        this.put(id);
        if (trip && tripOpen(trip)) this.store.showTrip({ ...trip, error: words(e), unreached: undefined, waits: undefined });
      }
    });
    this.watch();
  }

  /** One asking for a session, and what follows from the answer. Whether to go on at once. */
  private async call(trip: Trip): Promise<boolean> {
    if (trip.step !== "calling") trip = this.store.putTrip({ ...trip, step: "calling" });
    let a: TripAnswer;
    let b: unknown;
    try {
      a = await this.ask<TripAnswer>(trip.serverId, "trip.recall", { ...this.whose(trip), id: trip.id, threadId: trip.threadId, epoch: trip.epoch, ...(trip.called === "now" ? { now: true } : {}), ...(trip.called === "chat" ? { chat: true } : {}) });
      if (a?.is === "back") b = await this.out(trip);
    } catch (e) {
      // Never a leave to go on: it may run there. A server that answered with an error is there, and can't: not one to wait for.
      const now = this.find(trip.id);
      if (!(e instanceof Lost)) this.put(trip.id);
      if (now) this.store.showTrip({ ...now, error: words(e), ...(e instanceof Lost ? { unreached: true as const } : { unreached: undefined, stuck: true as const }) });
      return false;
    }
    const now = this.find(trip.id);
    if (!now || !awaits(now, trip.epoch) || this.asleep) return false;
    const clear = { error: undefined, unreached: undefined, stuck: undefined };
    if (a.is === "winding") {
      const there: TripThere = { state: "winding", at: this.now(), ...(typeof a.doing === "string" ? { doing: a.doing.slice(0, 200) } : {}) };
      const stuck = typeof a.words === "string" && a.words !== "";
      this.store.showTrip({ ...now, ...clear, there, ...(stuck ? { error: a.words!.slice(0, 300), stuck: true as const } : {}) });
      // It tries again by itself, now and then: asking meanwhile changes nothing.
      if (stuck) return this.put(trip.id), false;
      await new Promise((r) => setTimeout(r, this.waits.again));
      return true;
    }
    if (a.is === "back") {
      const shift = Number.isFinite(a.now) ? this.now() - a.now : 0;
      vetBack(b, now);
      this.keep(now.id, { back: b, shift });
      this.later.delete(now.id);
      this.store.putTrip({ ...now, ...clear, step: "taking" });
      return true;
    }
    if (a.is === "unstarted" || a.is === "never") {
      // It has lost nothing: its own tool's session is as it was. A server that had taken it and knows nothing of it was set up anew.
      const lost = a.is === "never" && now.there !== undefined;
      const next = this.store.putTrip({ ...now, ...clear, step: "kept", ...(lost ? { why: "server" as const } : {}), ...(a.is === "unstarted" ? { owes: "done" as const } : {}), ...(a.words ? { detail: String(a.words).slice(0, 300) } : {}) }, { lives: undefined, ...this.unasked(this.store.thread(now.threadId)) });
      this.note(next, "kept", lost ? { why: "server" } : {});
      this.resume(next.threadId, homeNote({ ran: false, cut: next.cut }), Boolean(next.cut));
      void this.owed(next.serverId).catch(() => {});
      return false;
    }
    throw new Error(`${now.server} holds a newer trip of this session than this Mac knows of.`);
  }

  /** What came back, whole on this disk before any of it is taken in, and before the server is told it may let go. */
  private keep(id: string, k: Kept) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    chmodSync(this.dir, 0o700);
    writeAtomic(this.file(id), JSON.stringify(k), { mode: 0o600 });
  }
  /** What a server packed of a trip. A repository put back from a backup, or cloned again, no longer has the copy that left, which all of it is compared with: that comes along then. */
  private async out(trip: Trip): Promise<unknown> {
    const t = this.thread(trip.threadId);
    const cwd = t ? this.cwdOf(t) : "";
    const repo = Boolean(cwd) && existsSync(cwd) && (await isRepo(cwd));
    const lacks = !repo || !(await refAt(cwd, trip.commit));
    return this.ask(trip.serverId, "trip.out", { ...this.whose(trip), id: trip.id, ...(trip.found ? { whole: true } : {}), ...(lacks ? { have: repo ? await commitsHere(cwd) : [] } : {}) }, 10 * 60_000);
  }
  /** Its files into the repository, under a name of their own: no ref that is there is written over. */
  private async unpacked(cwd: string, trip: Trip, b: ReturnType<typeof vetBack>) {
    if (!(await refAt(cwd, trip.commit)) && b.base) await unpack(cwd, Buffer.from(b.base, "base64"), [{ from: tripRef(trip.id, "base"), to: tripRef(trip.id, "base"), over: true }]);
    const there = tripRef(trip.id, "there");
    if (!(await refAt(cwd, there))) await unpack(cwd, Buffer.from(b.pack, "base64"), [{ from: copyRef(trip.threadId), to: there }]);
    if ((await refAt(cwd, tripRef(trip.id, "there"))) !== b.commit || (await treeAt(cwd, b.commit)) !== b.tree || (await refAt(cwd, `${b.commit}^1`)) !== b.head || !(await refAt(cwd, trip.commit))) throw new Error("The files that came back aren't the ones they were named as.");
  }

  private file = (id: string) => join(this.dir, `${id}.json`);

  /**
    Takes in what came back, from this disk: the files into the folder or beside it, then the chat, then the session's record and the
    trip in one write. A crash anywhere before that write goes over it again to the same end; after it the session lives here. `out`: the
    person has had enough of files that won't go in: they stay beside, and where even that can't be (the folder is gone), whole in a
    folder of their own. While another session works in the project's folder nothing goes in, and it waits for that one's end.
  */
  private async takeIn(id: string, out = false): Promise<Trip> {
    const trip = this.find(id)!;
    // Settled by a press that came first.
    if (trip.step !== "taking") return trip;
    const t = this.thread(trip.threadId);
    let kept: Kept;
    let b: ReturnType<typeof vetBack>;
    try {
      kept = JSON.parse(readFileSync(this.file(id), "utf8")) as Kept;
      b = vetBack(kept.back, trip);
    } catch {
      // Gone from this disk, or not whole on it: the server has it still, for days.
      return this.store.putTrip({ ...trip, step: "calling" });
    }
    if (!t) return this.store.putTrip({ ...trip, step: "forced", where: this.apart(trip, trip.server, b), owes: trip.mac ? undefined : "done" });
    const cwd = this.cwdOf(t);
    let may: Landing | undefined;
    let files = 0;
    let where: string | undefined;
    if (b.apart) where = b.apart.at;
    else {
      try {
        if (!existsSync(cwd)) throw new Error(`The project's folder isn't there: ${cwd}`);
        if (!(await isRepo(cwd))) throw new Error(`${cwd} isn't a git repository any more.`);
        if (!b.base && !(await refAt(cwd, trip.commit))) {
          // Asked for as it is found missing: at the first try the folder was another, or none.
          kept = { ...kept, back: await this.out(trip) };
          b = vetBack(kept.back, trip);
          this.keep(id, kept);
        }
        await this.unpacked(cwd, trip, b);
        const base = { base: trip.commit, to: b.commit };
        may = out
          ? { in: false, why: "asked", files: await this.stuck(cwd, trip.commit, b.commit) }
          : await this.runtime.landing(cwd, async () => {
              const other = this.beside(t, cwd);
              if (other) return void this.store.showTrip({ ...this.find(id)!, waits: other.title || "Another session", error: undefined });
              const can = await mayLand(cwd, { ...base, head: trip.head, ...(trip.branch ? { branch: trip.branch } : {}), thereHead: b.head });
              if (can.in) files = (await landIn(cwd, { ...base, keep: tripRef(id, "before") })).length;
              return can;
            });
        if (!may) return this.find(id)!;
        if (!may.in) files = (await changedPaths(cwd, trip.commit, b.commit))?.size ?? 0;
      } catch (e) {
        if (!out) throw e;
        this.log(`${id}: ${words(e)}`);
        where = this.apart(trip, t.title, b);
      }
    }
    const landed = may?.in === true;
    const aside = may && !may.in ? may : undefined;
    // The chat: what is here stays, and the turns done there follow it, with the line that says so.
    const own = this.store.timeline(t.id);
    const were = new Set((Array.isArray(b.items) ? (b.items as { id?: unknown }[]) : []).map((x) => String(x?.id)));
    const mine = own.filter((x) => x.turn <= trip.turn || !were.has(x.id));
    const came = vetItems(b.items, { turn: trip.found ? -1 : trip.turn, turns: b.thread.turns, had: new Set(mine.map((x) => x.id)), shift: Number.isFinite(kept.shift) ? kept.shift : 0, quote: trip.found === true, ...(b.root ? { root: b.root, cwd } : {}) });
    // What it changed, all its turns there as one, measured here: from the copy that left, which is the person's own, to the one that came.
    const did = where ? [] : await changes(cwd, trip.commit, b.commit);
    const changed: Item[] = did.length ? [{ kind: "checkpoint", id: `cp_${id}`, turn: b.thread.turns, at: this.now(), files: did, from: trip.commit, to: b.commit, ...(landed ? {} : { reverted: true, beside: trip.server }) }] : [];
    const left = !b.apart && b.left.length ? { left: b.left, ...(b.root ? { where: b.root } : {}) } : {};
    const line: TripNote = { id, what: where ? "apart" : landed ? "back" : "beside", server: trip.server, ...(trip.by === "sleep" ? { slept: true as const } : {}), ...(where ? { where, ...(b.apart ? { on: "server" as const } : {}) } : { ...(landed ? { files } : aside!.why === "changed" ? { files: aside!.files.length } : {}), ...left }) };
    const lineId = `tn_${id}_${line.what}`;
    this.store.putTimeline(t.id, [...mine.filter((x) => x.id !== lineId && x.id !== `cp_${id}`), ...came, ...changed, { kind: "notice", id: lineId, turn: b.thread.turns, at: this.now(), text: noteWords(line), trip: line }]);
    // A change nobody has read yet starts where the turn that was cut to leave began, else at what left.
    const began = landed && files && this.runtime.reviewerFor(t) ? ((trip.cut ? await refAt(cwd, `refs/liner/${t.id}/${trip.turn}-before`) : undefined) ?? trip.commit) : undefined;
    // Read last, with nothing waited for between here and the write: what the person wrote meanwhile is in its queue.
    const now = this.store.thread(t.id);
    const more = (k: "inputTokens" | "outputTokens" | "cacheReadTokens" | "costUsd") => Math.max(now.usage[k], b.thread.usage[k]);
    const started = b.thread.turns > trip.turn;
    const cut = started ? b.cut : (b.cut ?? trip.cut);
    const status: Thread["status"] = cut ? "idle" : b.thread.status === "limited" || b.thread.status === "error" ? b.thread.status : started ? "done" : "idle";
    const since = now.reviewSince ? undefined : began;
    const next = this.store.putTrip(
      { ...this.find(id)!, step: aside ? "aside" : "home", files, owes: "done", error: undefined, unreached: undefined, stuck: undefined, waits: undefined, left: b.left, ...(b.apart || where ? {} : { to: b.commit }), ...(where ? { where, ...(b.apart ? { on: "server" as const } : {}) } : {}), ...(aside ? { beside: { why: aside.why, files: aside.files, ...(aside.steers?.length ? { steers: aside.steers } : {}) } } : {}), cut: cut ?? undefined },
      { lives: undefined, turns: b.thread.turns, usage: { ...now.usage, inputTokens: more("inputTokens"), outputTokens: more("outputTokens"), cacheReadTokens: more("cacheReadTokens"), costUsd: more("costUsd") }, status: aside ? "waiting" : status, asking: undefined, stopped: cut ? true : undefined, unread: true, ...(now.access === "full" && started ? { access: "auto" as const, fullAgain: true as const } : {}), ...(status === "limited" ? { limit: b.thread.limit } : {}), ...(status === "error" ? { problem: b.thread.problem } : {}), toReview: this.runtime.toReview(t.id), ...(since ? { reviewSince: since } : {}), ...(started ? { providerSession: undefined, forkSession: undefined, sessions: undefined } : {}) },
    );
    rmSync(this.file(id), { force: true });
    this.later.delete(id);
    if (aside) this.store.emit({ type: "notify", threadId: t.id, kind: "waiting", title: `${next.server}'s changes are beside yours`, body: t.title });
    // With its changes beside, or nowhere here, what goes on would go on without them: the person says first.
    else this.resume(t.id, homeNote({ ran: started, cut, left: b.left }), Boolean(cut) && !where);
    void this.owed(next.serverId).catch(() => {});
    return next;
  }
  /** The paths of a trip that are neither as they left nor as they came, for one the person has left beside. */
  private async stuck(cwd: string, from: string, to: string) {
    const all = [...((await changedPaths(cwd, from, to)) ?? [])];
    const off = new Set(await unlike(cwd, to, all));
    return all.filter((p) => off.has(p)).slice(0, 200);
  }

  /** All a server gave back, whole in a folder of its own that nothing here cleans up: its files as git bundles, its chat to read, and how to take the files out. */
  private apart(trip: Trip, title: string, b: ReturnType<typeof vetBack>): string {
    const at = join(this.dir, "kept", `${title.replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 60) || "Session"} ${trip.id.replace(/^\w+?_/, "").slice(0, 8)}`);
    mkdirSync(at, { recursive: true, mode: 0o700 });
    const put = (name: string, v: string | Buffer) => writeFileSync(join(at, name), v, { mode: 0o600 });
    if (b.base) put("1-as-it-left.bundle", Buffer.from(b.base, "base64"));
    put("2-as-it-came-back.bundle", Buffer.from(b.pack, "base64"));
    const items = vetItems(b.items, { turn: trip.found ? -1 : trip.turn, turns: b.thread.turns, had: new Set(), shift: 0, quote: trip.found === true });
    put("chat.md", `# ${title}\n\n${items.flatMap((x) => (x.kind === "text" ? [x.text] : x.kind === "tool" ? [`- ${x.title}`] : [])).join("\n\n")}\n`);
    put("READ ME.txt", `What this session did on ${trip.server}, for a project whose folder it couldn't go into.\n\nIn a clone of the project:\n\n  for f in "${at}"/*.bundle; do git fetch "$f" "+refs/liner/*:refs/liner/*"; done\n  git switch -c from-${trip.server.replace(/[^\w.-]/g, "-")} ${b.commit}\n`);
    return at;
  }

  /* ---------- What a server is owed and what it holds ---------- */

  /**
    What a server has still to hear, first of all it is asked: that sessions were taken back without it, whose work it then gives to be
    kept beside; that it may let go of what came back whole; that the person saw what stayed there; and that a project's yes was taken
    back. What fails for one doesn't keep the others from being said, and is tried again ever less often.
  */
  async owed(serverId: string) {
    for (const { id } of this.store.trips.filter((t) => t.serverId === serverId && t.owes && !t.mac)) {
      if (!this.due(`owes ${id}`)) continue;
      try {
        await this.alone(`owes ${id}`, () => this.tell(id));
        this.later.delete(`owes ${id}`);
      } catch (e) {
        if (e instanceof Lost) throw e;
        this.put(`owes ${id}`);
        this.log(`${id}: ${words(e)}`);
      }
    }
    for (const p of this.store.projects.filter((x) => x.trips?.[serverId]?.tell)) {
      await this.ask(serverId, "trip.drop", { from: p.id });
      const now = this.project(p.id);
      const said = now?.trips?.[serverId];
      if (now && said && !said.yes) this.store.putProject({ ...now, trips: { ...now.trips, [serverId]: { yes: false, at: said.at } } });
    }
  }
  private async tell(id: string) {
    const trip = this.find(id);
    if (!trip?.owes) return;
    if (trip.owes === "seen") await this.ask(trip.serverId, "trip.done", { id, seen: true });
    else if (trip.owes === "done") await this.ask(trip.serverId, "trip.done", { id, ...(trip.left.length ? { keep: true } : {}) });
    else {
      const t = this.thread(trip.threadId);
      const r = await this.ask<{ id?: string; ran?: true; winding?: true }>(trip.serverId, "trip.disown", { threadId: trip.threadId, epoch: Math.max(trip.epoch + 1, t?.epoch ?? 0) });
      // It is still being packed there: asked again at the next look.
      if (r?.winding) return;
      // Not done until its work is here, one way or another: that server lets go of it after that.
      if (r?.id === trip.id && r.ran && t && trip.step === "forced") await this.late(trip, t);
      if (r?.id) await this.ask(trip.serverId, "trip.done", { id: r.id, ...(trip.step !== "forced" ? { keep: true } : {}) });
    }
    const now = this.find(id);
    if (!now || now.owes !== trip.owes) return;
    // Seen before that server heard it may let go: said to it next.
    const seen = trip.owes === "done" && now.left.length > 0 && this.thread(now.threadId)?.unread !== true;
    this.store.putTrip({ ...now, owes: seen ? "seen" : undefined, ...(seen ? { seen: true as const } : {}) });
    if (seen) void this.owed(now.serverId).catch(() => {});
  }
  /** The person has a session open: what its line says stayed on a server for its name is seen. */
  private read(t: Thread) {
    if (t.unread) return;
    for (const x of this.store.trips) {
      if (x.threadId !== t.id || !x.left.length || x.owes || x.mac || x.seen || (x.step !== "home" && x.step !== "aside")) continue;
      this.store.putTrip({ ...x, seen: true, owes: "seen" });
      void this.owed(x.serverId).catch(() => {});
    }
  }

  /** What a server did with a session the person had taken back without it, whenever it answers: beside their files like any other's, with the same choice, or in a folder of its own where the project's is gone. */
  private async late(trip: Trip, t: Thread) {
    const b = vetBack(await this.out(trip), trip);
    if (!this.find(trip.id) || !this.thread(t.id)) return;
    const cwd = this.cwdOf(t);
    let paths: string[] = [];
    let did: FileChange[] = [];
    let where = b.apart?.at;
    if (!b.apart)
      try {
        if (!existsSync(cwd) || !(await isRepo(cwd))) throw new Error(`The project's folder isn't there: ${cwd}`);
        await this.unpacked(cwd, trip, b);
        paths = [...((await changedPaths(cwd, trip.commit, b.commit)) ?? [])];
        did = await changes(cwd, trip.commit, b.commit);
      } catch (e) {
        this.log(`${trip.id}: ${words(e)}`);
        where = this.apart(trip, t.title, b);
      }
    const now = this.find(trip.id);
    if (!now || (!paths.length && !where)) return;
    const steer = paths.filter((p) => steers(p));
    // In the chat as changes that aren't in the folder, so Changes shows them and Undo has them once they are.
    if (did.length && !where) this.store.putItem(t.id, { kind: "checkpoint", id: `cp_${trip.id}`, turn: this.store.thread(t.id).turns, at: this.now(), files: did, from: trip.commit, to: b.commit, reverted: true, beside: trip.server });
    const next = this.store.putTrip(
      { ...now, files: paths.length, left: b.left, ...(where ? { where, ...(b.apart ? { on: "server" as const } : {}) } : { step: "aside", to: b.commit, beside: { why: "late", files: paths.slice(0, 200), ...(steer.length ? { steers: steer.slice(0, 200) } : {}) } }) },
      where || this.runtime.isRunning(t.id) || t.status === "waiting" ? undefined : { status: "waiting", unread: true },
    );
    this.note(next, "late", { files: paths.length, ...(where ? { where, ...(b.apart ? { on: "server" as const } : {}) } : {}) });
    this.store.emit({ type: "notify", threadId: t.id, kind: "waiting", title: where ? `${next.server} answers again` : `${next.server}'s changes are beside yours`, body: t.title });
  }

  /**
    A server answered (servers.ts pingLink): what it is owed, then what it holds of this Mac's. One it holds that this Mac doesn't know of,
    or that lives here, is nobody's to decide but the person's (strays): their home may have been put back from a backup, and that server
    may not be what it was. Only what was deleted here is let go of there.
  */
  async met(serverId: string) {
    const s = this.server(serverId);
    const about = this.store.trips.some((t) => t.serverId === serverId && (tripOpen(t) || t.owes));
    if (!s?.facts?.trips || this.asleep || (!about && !(this.on && (this.store.trips.some((t) => t.serverId === serverId) || this.store.projects.some((p) => p.trips?.[serverId]))))) return this.lost(serverId);
    await this.owed(serverId);
    const { held } = await this.ask<{ held: TripHeld[] }>(serverId, "trip.held", {});
    const found = new Set<string>();
    for (const h of Array.isArray(held) ? held.slice(0, 1000) : []) {
      if (!h || typeof h.id !== "string" || typeof h.threadId !== "string" || !Number.isSafeInteger(h.epoch)) continue;
      const trip = this.find(h.id);
      if (trip && tripOpen(trip)) {
        this.seen(trip, h);
        continue;
      }
      if (trip?.owes || trip?.step === "packing") continue;
      if (trip) {
        // Over here, and there still: put back from a backup of that server's. What it runs is a copy from before, and stops.
        if (h.epoch === trip.epoch) this.store.putTrip({ ...trip, owes: ["hold", "live", "winding"].includes(h.state) ? "disown" : "done" });
        continue;
      }
      if (this.store.tripGone(h.threadId)) {
        await this.ask<{ id?: string; winding?: true }>(s.id, "trip.disown", { threadId: h.threadId, epoch: h.epoch + 1 })
          .then((r) => (r?.id && !r.winding ? this.ask(s.id, "trip.done", { id: r.id }) : undefined))
          .catch((e) => this.log(`${h.id}: ${words(e)}`));
        continue;
      }
      if (found.size >= STRAYS) continue;
      found.add(h.id);
      const project = this.project(String(h.from ?? this.thread(h.threadId)?.projectId ?? ""))?.name;
      this.odd.set(h.id, { serverId: s.id, server: s.name, id: h.id, threadId: h.threadId, title: typeof h.title === "string" && h.title ? h.title.slice(0, 200) : "A session", ...(h.state === "live" || h.state === "winding" || h.state === "hold" ? { works: true as const } : {}), here: Boolean(this.thread(h.threadId)), ...(project ? { project } : {}), held: h });
    }
    this.lost(serverId, found);
    for (const t of this.store.trips) if (t.serverId === serverId && tripOpen(t)) void this.drive(t.id);
    this.watch();
  }
  /** What a server doesn't hold any more isn't shown; what it does, is said to the app as it changes. */
  private lost(serverId: string, but: ReadonlySet<string> = new Set()) {
    for (const [id, x] of this.odd) if (x.serverId === serverId && !but.has(id)) this.odd.delete(id);
    const now = JSON.stringify(this.strays());
    if (now === this.told) return;
    this.told = now;
    this.store.emit({ type: "trip.strays", strays: this.strays() });
  }
  private told = "[]";
  /** Sessions servers hold that wait for the person's word. */
  strays = (): TripStray[] => [...this.odd.values()].map(({ held: _h, ...x }) => x);

  /**
    trips.stray: the person's word on a session a server holds that this Mac doesn't know, or that lives here too. `bring`: it comes home
    from there, made anew here where there is none; `here`: what is here stays the session, and what was done there is kept beside.
  */
  async stray(p: { id?: unknown; do?: unknown }): Promise<null> {
    this.open();
    const x = this.odd.get(String(p?.id ?? ""));
    const s = x && this.server(x.serverId);
    if (!x || !s) throw new Error("That server doesn't hold that session any more.");
    const h = x.held;
    const commit = (v: unknown) => typeof v === "string" && /^[0-9a-f]{40,64}$/.test(v);
    if (!commit(h.commit) || !commit(h.head) || !commit(h.tree) || !Number.isSafeInteger(h.turn) || h.turn < 0 || !/^[\w-]{1,80}$/.test(h.id) || !/^[\w-]{1,80}$/.test(h.threadId)) throw new Error(`${s.name} doesn't say what that session is.`);
    const at = this.now();
    const trip = (t: Thread, step: Trip["step"]): Trip => ({ id: h.id, threadId: t.id, projectId: t.projectId, serverId: s.id, server: s.name, epoch: h.epoch, by: "hand", step, turn: h.turn, head: h.head, ...(typeof h.branch === "string" ? { branch: h.branch } : {}), commit: h.commit, tree: h.tree, left: [], at, updatedAt: at, there: { state: h.state, at }, ...(step === "calling" ? { called: "step" as const } : {}) });
    const lives = { on: s.id, name: s.name, state: "gone" as const, moveId: h.id, at };
    const t = this.thread(h.threadId);
    if (p.do === "here") {
      if (!t) throw new Error("That session isn't on this Mac.");
      if (t.lives || this.busy(t.id)) throw new Error("This session is on its way to a server.");
      this.store.putTrip({ ...trip(t, "forced"), owes: "disown" }, { epoch: Math.max(t.epoch ?? 0, h.epoch + 1) });
    } else if (t) {
      if (t.turns > h.turn) throw new Error("It went on on this Mac since. Keep what is here, and what it did there comes beside it.");
      if (t.lives || this.busy(t.id)) throw new Error("This session is on its way to a server.");
      this.runtime.moving.add(t.id);
      try {
        const end = await this.runtime.cutBetween(t.id, { ms: 60_000, at: "now" });
        const now = this.store.thread(t.id);
        if (end.how === "late" || now.turns > h.turn || now.lives || this.busy(t.id)) throw new Error("It is at work on this Mac. Stop it first.");
        this.store.putTrip(trip(now, "calling"), { epoch: h.epoch, lives });
      } finally {
        this.runtime.moving.delete(t.id);
      }
    } else {
      const project = this.project(String(h.from ?? ""));
      if (!project) throw new Error("Its project isn't in Liner Code on this Mac. Add it first.");
      if (typeof h.agent !== "string" || !/^@(?:claude|codex):[\w.:/@[\]-]{1,200}$/.test(h.agent)) throw new Error(`${s.name} doesn't say what that session is.`);
      const made: Thread = { id: h.threadId, projectId: project.id, title: x.title, agent: h.agent, status: "idle", access: "ask", turns: h.turn, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 }, createdAt: at, updatedAt: at } as Thread;
      this.store.putThread(made);
      this.store.putTrip({ ...trip(made, "calling"), found: true }, { epoch: h.epoch, lives });
    }
    this.odd.delete(h.id);
    this.lost("");
    if (p.do === "here") void this.owed(s.id).catch(() => {});
    else void this.drive(h.id);
    this.watch();
    return null;
  }

  private seen(trip: Trip, h: TripHeld) {
    const now = this.find(trip.id);
    if (!now || !tripOpen(now) || now.step === "taking") return;
    const over = h.ended === true || (h.state !== "hold" && h.state !== "live" && h.state !== "winding");
    const there: TripThere = { state: h.state, at: this.now(), ...(typeof h.doing === "string" ? { doing: h.doing.slice(0, 200) } : {}), ...(typeof h.status === "string" ? { status: h.status } : {}), ...(over ? { ended: true as const } : {}), ...(typeof h.problem === "string" ? { problem: h.problem.slice(0, 300) } : {}), ...(h.status === "waiting" ? { asks: String(h.asks ?? "").slice(0, 300) } : {}), ...(h.status === "error" ? { failed: String(h.failed ?? "").slice(0, 300) } : {}) };
    // It can't begin there: there is nothing to wait for. Whatever else a server says of it, it comes home as the person says so, or this Mac wakes.
    const called = !now.called && there.problem && there.state === "hold" && !now.mac ? ({ called: "step" } as const) : {};
    const was = now.there;
    this.store.showTrip({ ...now, there, ...called, ...(now.step === "away" ? { error: undefined, unreached: undefined } : {}) });
    const t = this.thread(now.threadId);
    if (!t) return;
    // What waits for the person there waits for them here, in the list and once in a notification; it is answered once it is back.
    const asks = there.status === "waiting";
    if (asks && (t.status !== "waiting" || t.asking?.text !== there.asks)) this.store.patchThread(t.id, { status: "waiting", asking: { text: there.asks || "" }, unread: true });
    if (!asks && was?.status === "waiting" && t.status === "waiting") this.store.patchThread(t.id, this.unasked(t));
    if (now.told || (!asks && there.status !== "error")) return;
    this.store.showTrip({ ...this.find(now.id)!, told: true });
    this.store.emit({ type: "notify", threadId: t.id, kind: asks ? "waiting" : "error", title: asks ? `A session asks on ${now.server}` : `A session failed on ${now.server}`, body: [t.title, asks ? there.asks : there.failed].filter(Boolean).join(": ") });
  }

  /** While a session is on a server that answers, it is asked now and then how it stands; with none away nothing is asked. What is on this disk already needs no server to be taken in. */
  private watch() {
    const open = () => this.store.trips.some((t) => (tripOpen(t) && !(t.mac && !t.called)) || (t.owes && !t.mac && this.servers.connected(t.serverId)));
    if (this.looks || this.stopped || !open()) return;
    this.looks = setInterval(() => {
      if (!open()) return void (clearInterval(this.looks), (this.looks = undefined));
      if (this.asleep) return;
      for (const t of this.store.trips) if (t.step === "taking") void this.drive(t.id);
      for (const id of new Set(this.store.trips.filter((t) => tripOpen(t) || t.owes).map((t) => t.serverId))) if (this.servers.connected(id)) void this.met(id).catch(() => {});
    }, this.waits.look);
    this.looks.unref?.();
  }

  /** Whether a server can't be forgotten: a session is there, or what one did there waits to be fetched. */
  holds = (serverId: string) => this.store.trips.some((t) => t.serverId === serverId && tripOpen(t));
  /** A server let go of for good: what it had still to hear of is over, and the answers about it go. */
  forgot(serverId: string) {
    for (const t of this.store.trips.filter((x) => x.serverId === serverId && x.owes)) this.store.putTrip({ ...t, owes: undefined });
    for (const p of this.store.projects.filter((x) => x.trips?.[serverId])) {
      const { [serverId]: _gone, ...rest } = p.trips!;
      this.store.putProject({ ...p, trips: Object.keys(rest).length ? rest : undefined });
    }
  }

  /* ---------- The chat's lines ---------- */

  private note(trip: Trip, what: TripNote["what"], more: Partial<TripNote>) {
    this.say(trip.threadId, `tn_${trip.id}_${what}`, { id: trip.id, what, server: trip.server, ...(trip.by === "sleep" ? { slept: true as const } : {}), ...more });
  }
  /** Put once, by its own id, however often its step is gone over. */
  private say(threadId: string, id: string, trip: TripNote) {
    const t = this.thread(threadId);
    if (!t || this.store.timeline(threadId).some((x) => x.id === id)) return;
    this.store.putItem(threadId, { kind: "notice", id, turn: t.turns, at: this.now(), text: noteWords(trip), trip });
  }

  /* ---------- The ready copies ---------- */

  /** A step that may have changed files ended, or a turn did: the session's ready copy is brought up to date, at most once in TRIP_FRESH_MS, and only for one that could go. */
  private heard(e: EngineEvent) {
    if (e.type === "thread.removed") return this.removed(e.id);
    if (e.type === "thread" && this.store.trips.length) this.read(e.thread);
    if (!this.on || e.type !== "item" || this.stopped || this.asleep) return;
    const x = e.item;
    if (!(x.kind === "checkpoint" || (x.kind === "tool" && x.status !== "running" && ["edit", "write", "exec", "task"].includes(x.toolKind)) || (x.kind === "turn" && x.status !== "running"))) return;
    if (this.servers.list().servers.length && tripsAuto(this.store.settings)) this.freshenSoon(e.threadId);
  }
  private freshenSoon(threadId: string) {
    if (this.freshens.has(threadId)) return;
    // Counted from the last look, also one that found it can't go: a busy session isn't looked at after each of its steps.
    const since = this.now() - (this.looked.get(threadId) ?? 0);
    const timer = setTimeout(async () => {
      this.freshens.delete(threadId);
      this.looked.set(threadId, this.now());
      const passes = await this.refresh(threadId).catch((err) => (this.log(`${threadId}: ${words(err)}`), !(err instanceof CannotGo || err instanceof NotSent)));
      // It may think for an hour before another step ends, and this Mac may sleep by then: what may be over in a minute is looked at again.
      if (passes && !this.stopped) this.freshenSoon(threadId);
    }, Math.max(1000, this.waits.fresh - since));
    timer.unref?.();
    this.freshens.set(threadId, timer);
  }
  /** Only for a session at work that could go: an idle one costs nothing. True where only the server, or something that ends by itself, kept it from having its copy. */
  async refresh(threadId: string): Promise<boolean | undefined> {
    const t = this.thread(threadId);
    const s = this.server();
    if (!t || !s || !this.on || this.asleep || !this.runtime.isRunning(threadId) || t.lives) return;
    const no = await this.why(t, "sleep", s);
    if (no) return no.stays === "server" || no.stays === "shared" || no.stays === "busy";
    while (this.making.has(threadId)) await this.making.get(threadId)!.catch(() => {});
    // It is on its way since: that has the copy in hand.
    if (this.asleep || [...this.going.keys()].some((id) => this.find(id)?.threadId === threadId)) return;
    await this.freshen(t, s.id);
  }
  /** What a deleted session's trips left in the repository goes with it, and so does what waits beside. */
  private removed(threadId: string) {
    const its = this.store.trips.filter((t) => t.threadId === threadId);
    for (const t of its) this.going.get(t.id)?.abort();
    // Remembered as deleted here: whatever a server still holds of it is let go of, and of nothing else.
    if (its.length || this.copies.has(threadId)) this.store.tripGone(threadId, true);
    for (const m of [this.copies, this.waiting, this.stayed, this.looked]) m.delete(threadId);
    if (!its.length) return;
    const path = this.project(its[0].projectId)?.path;
    if (path && existsSync(path)) void Promise.all([forget(path, copyRef(threadId).slice("refs/liner/".length)), ...its.map((t) => forget(path, `trips/${t.id}/`))]).catch(() => {});
    for (const t of its) rmSync(this.file(t.id), { force: true });
    this.store.dropTrips((t) => t.threadId === threadId && !t.owes);
  }

  /* ---------- This engine's own start and end ---------- */

  start() {
    // Whether this home was copied to another machine is known before anything of it is asked about.
    if (this.store.trips.length) this.mac();
    // What came back of a trip that is taken in by now, its chat and its files, left by a crash right after: nothing reads it any more.
    for (const f of existsSync(this.dir) ? readdirSync(this.dir) : []) if (/^tr_[\w-]+\.json/.test(f) && !this.store.trips.some((t) => t.step === "taking" && f === `${t.id}.json`)) rmSync(join(this.dir, f), { force: true });
    for (const t of this.store.trips) {
      // Stopped before anything was frozen or sent: the session is here, and carries on as any the engine cut.
      if (t.step === "packing") this.store.dropTrips((x) => x.id === t.id);
      else if (tripOpen(t)) {
        // A session the record of its trip outlived in part can't happen in one write; a home mended by hand may hold it all the same.
        const th = this.thread(t.threadId);
        if (th && th.lives?.moveId !== t.id && (th.epoch ?? 0) <= t.epoch) this.store.patchThread(t.threadId, { epoch: t.epoch, lives: { on: t.serverId, name: t.server, state: "gone", moveId: t.id, at: t.at } });
        void this.drive(t.id);
      }
    }
    this.watch();
  }
  stop() {
    this.stopped = true;
    this.off();
    clearInterval(this.looks);
    for (const t of this.freshens.values()) clearTimeout(t);
    this.freshens.clear();
    for (const a of this.going.values()) a.abort();
  }
}

/** A trip's line in words, for whatever reads a chat as text: the app draws it from the record beside it. */
export function noteWords(n: TripNote): string {
  const on = n.server ?? "the server";
  const files = n.files === undefined ? "" : `${n.files} ${n.files === 1 ? "file" : "files"}`;
  if (n.what === "went") return `${n.slept ? "Your Mac went to sleep. " : ""}Moved to ${on}.${n.asAuto ? " It had Full access here and works as Auto there." : ""}`;
  if (n.what === "waits") return `Your Mac went to sleep. This waits for it.${n.doing ? ` It was in the middle of ${n.doing}.` : ""}`;
  if (n.what === "back") return `${n.slept ? "Your Mac is awake. Moved back" : `Moved back from ${on}`}${n.files ? `, with changes to ${files}` : ""}.${n.left?.length ? ` ${n.left.join(", ")} stayed on ${on}${n.where ? `, in ${n.where}` : ""}.` : ""}`;
  if (n.what === "apart") return `Moved back from ${on} without its files. They are ${n.on ? `on ${on}, ` : ""}in ${n.where}.`;
  if (n.what === "beside") return `${on}'s changes are beside yours${n.files ? `: ${files} changed here too` : ""}.`;
  if (n.what === "kept") return n.why === "server" ? `${on} doesn't have this session any more. Going on from what is here.` : n.slept ? "Your Mac is awake. Going on." : `It never began on ${on}. Going on here.`;
  if (n.what === "late") return n.where ? `${on} answers again. What it did is in ${n.where}.` : `${on} answers again. What it did is beside your files.`;
  return `Going on here without ${on}.`;
}
