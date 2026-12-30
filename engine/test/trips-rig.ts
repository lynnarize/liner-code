/*
  Two whole engines in one process for the tests of sessions that go on on a server (trips.ts, trip-guest.ts): the Mac's and a
  server's, each with its own home, store, runtime, bots and api, joined by a link that carries each call as JSON and can lose it before
  or after it is done, hold it, or be down. Not a test file itself.

  Claude Code is faked once for both. Each turn runs what the test gives it, and what is at work where is written down: a session that
  ever has a turn running on both computers is noted in `twice`, whatever else the test looks at.
*/
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Access, BotServer, Item, ServerFacts, Thread, Trip } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { Bots } from "../src/bots.ts";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Lost } from "../src/servers.ts";
import { Store } from "../src/store.ts";
import { TripGuests } from "../src/trip-guest.ts";
import { Trips } from "../src/trips.ts";
import { git, info, until, who } from "./bots-stand-in.ts";
import { temp } from "./trips-temp.ts";

export type Side = "mac" | "server";
export type Work = (t: { text: string; sink: TurnSink; signal: AbortSignal; cwd: string; side: Side; o: OpenOptions; n: number }) => Promise<void> | void;

/**
  A disk as it was saved. The one that is there is moved aside in one step and cleared there: the git of an engine that was just killed goes
  on for a moment, as it would in truth, and clearing the folder under it ended a test in its first seconds with "Directory not empty".
*/
function putBack(saved: string, to: string) {
  const old = `${to}-was-${Math.random().toString(36).slice(2)}`;
  if (existsSync(to)) renameSync(to, old);
  cpSync(saved, to, { recursive: true, verbatimSymlinks: true });
  rmSync(old, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
}

/** A step of the fake tool: shown as running until `work` is done, or the turn is stopped. */
export async function step(sink: TurnSink, signal: AbortSignal, command: string, work: Promise<unknown> | (() => void) = () => {}) {
  const key = `k${Math.random().toString(36).slice(2)}`;
  const row = { key, tool: "Bash", toolKind: "exec" as const, title: `Run ${command}`, input: JSON.stringify({ command }) };
  sink.tool({ ...row, status: "running" });
  if (typeof work === "function") work();
  else await Promise.race([work, new Promise((r) => signal.addEventListener("abort", r, { once: true }))]);
  if (signal.aborted) throw new Error("stopped");
  sink.tool({ ...row, status: "done", output: "ok" });
}
/** Thinks until it is stopped: a turn between two steps. */
export const think = (signal: AbortSignal) => new Promise<void>((_, no) => (signal.aborted ? no(new Error("stopped")) : signal.addEventListener("abort", () => no(new Error("stopped")), { once: true })));

/** Claude Code for both engines. */
export function tool() {
  const at: { side: Side; cwd: string }[] = [];
  const f = {
    work: (async ({ sink }) => sink.text("Done.")) as Work,
    /** What each turn was told, and where. */
    told: [] as { side: Side; cwd: string; text: string; access: Access; resumed: boolean }[],
    /** How long a session's process takes to end once it is closed, and how many are up now. */
    ends: 0,
    up: { mac: 0, server: 0 },
    /** Something it left in the background. */
    left: [] as string[],
    twice: [] as string[],
    homes: new Map<string, Side>(),
    restore: () => void (providers.claude = was),
  };
  const was = providers.claude;
  providers.claude = {
    id: "claude",
    detect: async () => info("claude", ["claude-opus-5-5"]),
    open: (o) => {
      const side = f.homes.get(o.home ?? "") ?? "mac";
      let up = false;
      let id = o.resume;
      return {
        leftRunning: async () => f.left,
        close: async () => {
          if (!up) return;
          if (f.ends) await new Promise((r) => setTimeout(r, f.ends));
          up = false;
          f.up[side]--;
        },
        turn: async (text, sink, signal) => {
          if (!up) ((up = true), f.up[side]++);
          f.told.push({ side, cwd: o.cwd, text, access: o.access, resumed: Boolean(o.resume) });
          id ??= `ses-${Math.random().toString(36).slice(2)}`;
          sink.session(id);
          const me = { side, cwd: o.cwd };
          if (at.some((x) => x.side !== side)) f.twice.push(`${side} while ${at.map((x) => x.side).join()}`);
          at.push(me);
          try {
            await f.work({ text, sink, signal, cwd: o.cwd, side, o, n: f.told.filter((x) => x.side === side).length });
          } finally {
            at.splice(at.indexOf(me), 1);
          }
        },
      };
    },
  };
  return f;
}
export type Tool = ReturnType<typeof tool>;

/** An engine that has died: nothing of it is written any more, whatever it still thinks it does. */
export class Crash extends Error {}
/** Stops an engine at its `n`th write, before it (nothing of it on disk) or right after. */
export function crashAt(store: Store, n: number, when: "before" | "after") {
  const at = { writes: 0, dead: false };
  const s = store as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const name of ["flush", "putTimeline", "logLine"] as const) {
    const real = s[name].bind(store);
    s[name] = (...a: unknown[]) => {
      if (at.dead) throw new Crash("dead");
      if (++at.writes === n) {
        if (when === "after") real(...a);
        at.dead = true;
        throw new Crash(`${name} ${n}`);
      }
      return real(...a);
    };
  }
  return at;
}

export type Rig = Awaited<ReturnType<typeof rig>>;
export async function rig(t: { after(f: () => unknown): void }, o: { on?: boolean; yes?: boolean; begin?: number; sleep?: number; step?: number; files?: Record<string, string>; /** The most a server gives back, in bytes. */ big?: number } = {}) {
  const f = tool();
  // The feature's switch, on both computers: on here unless a test says so, off in the app that is given out (TRIPS_ON).
  const sw = { mac: o.on ?? true, server: o.on ?? true, /** Which machine the Mac's home is on. */ machine: "this-mac" };
  const env = { PATH: "/usr/bin:/bin", LINER_CHROME: "none", HOME: temp("home"), LINER_ALLOW_LOCAL_ORIGIN: "1", ...who };
  const stops: (() => unknown)[] = [];
  t.after(async () => {
    for (const s of stops) await s();
    f.restore();
  });

  const dir = temp("mac-repo");
  await git(dir, "init", "-q", "-b", "main");
  for (const [p, text] of Object.entries({ "a.txt": "one\n", "b.txt": "bee\n", ".gitignore": ".env\n*.log\n", ...o.files })) (mkdirSync(dirname(join(dir, p)), { recursive: true }), writeFileSync(join(dir, p), text));
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  const bare = join(temp("origin"), "app.git");
  execFileSync("git", ["clone", "-q", "--bare", dir, bare]);
  await git(dir, "remote", "add", "origin", bare);
  await git(dir, "fetch", "-q", "origin");

  const link = { up: true, lose: new Map<string, "before" | "after">(), /** Calls that never get through. */ never: new Set<string>(), hold: new Map<string, Promise<unknown>>(), calls: [] as string[], params: [] as { method: string; params: Record<string, unknown> }[], hurried: 0, /** Looked at as a call leaves the Mac. */ leaves: undefined as ((method: string) => void) | undefined };
  const facts = (): ServerFacts => ({ host: "harbor", os: "Debian", arch: "x86_64", uptime: 1, memTotal: 8e9, memFree: 4e9, version: "1", zone: "UTC", bots: 0, busy: 0, trips: true, tools: [{ id: "claude", label: "Claude Code", installed: true, signedIn: true }] });
  const harbor: BotServer = { id: "s_1", name: "harbor", target: "harbor", home: "/home/me", addedAt: 1, facts: facts() };
  const list: BotServer[] = [harbor];
  const homes = { mac: temp("mac-home"), server: temp("server-home") };
  for (const [side, home] of Object.entries(homes)) f.homes.set(home, side as Side);
  const projectsDir = temp("server-projects");

  const engine = (home: string) => {
    const store = new Store(home);
    if (!store.settings.botDefaults) store.setSettings({ botDefaults: { askOnce: false } });
    const runtime = new Runtime(store, env);
    runtime.providerInfo = [info("claude", ["claude-opus-5-5"])];
    const bots = new Bots(store, runtime, env);
    return { home, store, runtime, bots };
  };
  const bootServer = () => {
    const e = engine(homes.server);
    e.bots.server = { name: "harbor", zone: "UTC" };
    e.bots.move.projectsDir = projectsDir;
    const guests = new TripGuests({ store: e.store, runtime: e.runtime, prepare: (p) => e.bots.move.prepare(p), facts, env, on: sw.server, ...(o.big ? { most: o.big } : {}), waits: { begin: o.begin ?? 40, wind: 20_000, again: 300 }, log: () => {} });
    const api = createApi(e.store, e.runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots: e.bots, guests, server: { name: "harbor", zone: "UTC" } } as never);
    const s = { ...e, guests, api, call: <T>(method: string, params: unknown) => api.call(method, params) as Promise<T>, dead: false };
    stops.push(() => (guests.stop(), e.runtime.shutdown().catch(() => {})));
    return s;
  };
  let server = bootServer();
  const servers = {
    list: () => ({ servers: list }),
    connected: () => link.up,
    hurry: () => void link.hurried++,
    // One not answered in its time is lost to the Mac, and may still reach the server later, as in a connection that only seems dead.
    rpcVia: (_id: string, method: string, params: unknown = {}, ms = 60_000) => {
      let timer: NodeJS.Timeout | undefined;
      const sent = servers.over(method, params);
      sent.catch(() => {});
      return Promise.race([sent, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Lost("harbor didn't answer in time.")), ms)))]).finally(() => clearTimeout(timer));
    },
    over: async (method: string, params: unknown) => {
      link.calls.push(method);
      link.leaves?.(method);
      const sent = JSON.parse(JSON.stringify(params)) as Record<string, unknown>;
      link.params.push({ method, params: sent });
      await link.hold.get(`${method} before`);
      const lose = link.lose.get(method);
      link.lose.delete(method);
      if (!link.up || lose === "before" || link.never.has(method)) throw new Lost("harbor can't be reached right now.");
      let r: unknown;
      try {
        r = await server.api.call(method, sent);
      } catch (e) {
        // An engine that died in the middle of a call answers nothing.
        if (e instanceof Crash || server.dead) throw new Lost("harbor stopped answering.");
        throw new Error(e instanceof Error ? e.message : String(e));
      }
      await link.hold.get(`${method} after`);
      if (!link.up || lose === "after" || server.dead) throw new Lost("harbor stopped answering.");
      return JSON.parse(JSON.stringify(r ?? null)) as unknown;
    },
  };
  const bootMac = () => {
    const e = engine(homes.mac);
    const trips = new Trips({ store: e.store, runtime: e.runtime, servers, env, on: sw.mac, machine: () => sw.machine, log: () => {}, waits: { again: 20, look: 60, fresh: 20, begin: o.begin ?? 40, sleep: o.sleep ?? 8000, step: o.step ?? 20_000, call: 20_000, later: 100 } });
    const api = createApi(e.store, e.runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots: e.bots, trips } as never);
    stops.push(() => (trips.stop(), e.runtime.shutdown().catch(() => {})));
    return { ...e, trips, api, call: <T>(method: string, params: unknown) => api.call(method, params) as Promise<T> };
  };
  let mac = bootMac();
  await mac.api.ready;
  const project = await mac.call<{ id: string }>("project.add", { path: dir });
  if (o.yes !== false && sw.mac) await mac.call("trips.answer", { projectId: project.id, serverId: "s_1", yes: true });

  const r = {
    f,
    /** The switch as the next engines start with it. */
    sw,
    dir,
    bare,
    link,
    list,
    homes,
    project,
    get mac() {
      return mac;
    },
    get server() {
      return server;
    },
    /** The engine there is gone as a kill leaves it, and a new one starts on what is on its disk. */
    restartServer: (saved?: string) => {
      server.guests.stop();
      server.dead = true;
      const old = server;
      crashAt(old.store, 1, "before");
      try {
        old.store.flush();
      } catch {
        // dead now
      }
      if (saved)
        for (const [name, to] of [["there", homes.server], ["projects", projectsDir]] as const) putBack(join(saved, name), to);
      server = bootServer();
      server.runtime.continueAfterRestart();
      server.guests.start();
      void old.runtime.shutdown().catch(() => {});
      return server;
    },
    /** What is on the Mac's disk now, its home and the project's folder, to go back to, and on the server's with `both`. */
    save: (both = false) => {
      const at = temp("saved");
      mac.store.flush();
      server.store.flush();
      for (const [name, from] of [["home", homes.mac], ["repo", dir], ...(both ? ([["there", homes.server], ["projects", projectsDir]] as const) : [])] as const) cpSync(from, join(at, name), { recursive: true, verbatimSymlinks: true });
      return at;
    },
    restartMac: (saved?: string) => {
      const old = mac;
      old.trips.stop();
      const d = crashAt(old.store, 1, "before");
      try {
        old.store.flush();
      } catch {
        // dead now
      }
      assert.ok(d.dead);
      if (saved)
        for (const [name, to] of [["home", homes.mac], ["repo", dir]] as const) putBack(join(saved, name), to);
      mac = bootMac();
      mac.runtime.continueAfterRestart();
      mac.trips.start();
      void old.runtime.shutdown().catch(() => {});
      return mac;
    },
    /** A session at work: made and sent to as the app does. */
    session: async (text = "Do the work", more: Partial<Thread> = {}) => {
      const th = await mac.call<Thread>("thread.create", { projectId: project.id, agent: "@claude:claude-opus-5-5", access: more.access ?? "auto" });
      void mac.call("thread.send", { id: th.id, text }).catch(() => {});
      await until(() => mac.runtime.isRunning(th.id), "the session to start");
      return th.id;
    },
    thread: (id: string) => mac.store.thread(id),
    trip: (id: string): Trip | undefined => mac.store.trips.findLast((x) => x.threadId === id),
    /** The session as the server has it. */
    guest: (id: string) => server.store.threads.find((x) => x.id === id),
    items: (id: string): Item[] => mac.store.timeline(id),
    read: (p: string) => readFileSync(join(dir, p), "utf8"),
    /** Its trip has come to one of these steps. */
    at: async (id: string, ...steps: Trip["step"][]) => {
      const ok = () => steps.includes(r.trip(id)?.step as Trip["step"]);
      for (let i = 0; i < 1500 && !ok(); i++) await new Promise((next) => setTimeout(next, 10));
      const { step, why, detail, error, there } = r.trip(id) ?? {};
      assert.ok(ok(), `the trip to be ${steps.join(" or ")}: ${JSON.stringify({ step, why, detail, error, there })}, last calls ${link.calls.slice(-6).join(" ")}`);
    },
    /** Until nothing runs anywhere. */
    quiet: (id: string) => until(() => !mac.runtime.isRunning(id) && !server.runtime.isRunning(id), "everything to be over", 1500),
    notes: (id: string) => mac.store.timeline(id).flatMap((x) => (x.kind === "notice" && x.trip ? [x.trip.what] : [])),
  };
  return r;
}
