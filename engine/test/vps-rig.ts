/*
  What the tests of a server added with an address and a password (engine/src/vps/) share. Not a test file itself: a Vps on a home of its
  own, whose computers, servers and environments are stand-ins that take what they are given, and what its ssh programs left on this disk.
*/
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Thread } from "../../contracts/src/index.ts";
import type { VpsRun } from "../../contracts/src/vps.ts";
import { OwnSsh } from "../src/vps/own.ts";
import { Vps, type VpsOptions } from "../src/vps/vps.ts";
import { shortTmpdir } from "./temp.ts";

export const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
export async function until<T>(f: () => T | undefined | false, ms = 20_000, what = "that"): Promise<T> {
  for (const end = Date.now() + ms; ; await wait(20)) {
    const v = f();
    if (v) return v;
    if (Date.now() > end) throw new Error(`${what} didn't happen in ${ms} ms`);
  }
}

/** Every file under a folder, with what it holds. */
export function filesIn(dir: string): { path: string; text: string }[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => ({ path: join(f.parentPath, f.name), text: readFileSync(join(f.parentPath, f.name), "latin1") }));
}

export function vpsRig(o: { env?: NodeJS.ProcessEnv; waits?: VpsOptions["waits"]; listed?: { servers?: { id: string; name: string; target: string }[]; computers?: { id: string; name: string; target: string }[] }; hosts?: { alias: string; hostname?: string }[]; tools?: unknown[]; answer?: string; now?: () => number } = {}) {
  const root = realpathSync(mkdtempSync(join(shortTmpdir(), "lc-vps-")));
  const home = join(root, "liner");
  mkdirSync(home);
  const own = new OwnSsh(home);
  const log: string[] = [];
  const servers = [...(o.listed?.servers ?? [])];
  const computers = [...(o.listed?.computers ?? [])];
  const calls: { what: string; p?: unknown }[] = [];
  const threads: Thread[] = [];
  const items = new Map<string, unknown[]>();
  const down = { servers: undefined as { kind: string; message: string; command?: string } | undefined, environments: undefined as { kind: string; message: string } | undefined, busy: 0 };
  const leaving = new Set<string>();
  const make = (home: OwnSsh) =>
    new Vps({
      own: home,
      env: { PATH: process.env.PATH, HOME: root, ...(o.env ?? {}) },
      store: { threads, timeline: (id: string) => items.get(id) ?? [] } as never,
      computers: () =>
        ({
          list: () => computers.map((c) => ({ id: c.id, name: c.name, ssh: { target: c.target, socket: "/x" }, facts: { maxAgents: 2 } })),
          agents: () => Object.fromEntries(computers.map((c) => [c.id, { switches: true, tools: o.tools ?? [] }])),
          startFor: async (p: unknown) => {
            calls.push({ what: "startFor", p });
            const t = { id: `t${threads.length}`, status: "done", remote: { computerId: "c1", threadId: "x" } } as Thread;
            threads.push(t);
            items.set(t.id, [{ kind: "text", text: o.answer ?? "", streaming: false }]);
            return t;
          },
          command: () => null,
          dropMirror: (id: string) => {
            calls.push({ what: "dropMirror" });
            threads.splice(threads.findIndex((t) => t.id === id), 1);
          },
        }) as never,
      environments: () =>
        ({
          hosts: () => o.hosts ?? [],
          add: (target: string) => (calls.push({ what: "environments.add", p: target }), down.environments ? undefined : computers.push({ id: "c1", name: target.split("@")[1], target }), { runId: "e" }),
          run: () => (down.environments ? { steps: [{ key: "start", state: "failed" }], problem: down.environments } : { steps: [{ key: "start", state: "done" }], computerId: "c1" }),
          cancel: () => null,
          leaving: (target: string) => leaving.has(target),
          link: async () => void calls.push({ what: "environments.link" }),
          heardFrom: () => true,
        }) as never,
      servers: () =>
        ({
          cant: undefined,
          add: (p: { target: string }) => (calls.push({ what: "servers.add", p }), down.servers ? undefined : servers.push({ id: "s_1", name: p.target.split("@")[1], target: p.target }), { runId: "s" }),
          run: () => (down.servers ? { problem: down.servers } : { serverId: "s_1" }),
          cancel: () => (calls.push({ what: "servers.cancel" }), null),
          list: () => ({ servers, links: {} }),
          moving: () => false,
          ask: async () => ({ room: 3, busy: down.busy }),
          link: () => void calls.push({ what: "servers.link" }),
          connected: () => true,
        }) as never,
      alwaysOn: () => ({ on: async (p: unknown) => (calls.push({ what: "alwaysOn.on", p }), {}) }) as never,
      log: (l) => void log.push(l),
      ...(o.now ? { now: o.now } : {}),
      waits: { pollMs: 5, scanSec: 3, ...(o.waits ?? {}) },
    });
  const vps = make(own);
  const ended = (runId: string, ms = 30_000): Promise<VpsRun> => until(() => ((r) => (r.problem || r.ready) && r)(vps.run({ runId })), ms, "the end of the run");
  /** Looked at and said yes to. */
  const go = async (address: string, user: string, password?: string) => {
    const look = await vps.look({ address, user });
    if ("problem" in look) throw new Error(`${look.problem.kind}: ${look.problem.message}`);
    return vps.start({ lookId: look.lookId, ...(password !== undefined ? { password } : {}) }).runId;
  };
  return { root, home, own, vps, make, log, calls, servers, computers, threads, down, leaving, ended, go, mode: (p: string) => statSync(p).mode & 0o777, cleanup: () => (vps.stop(), rmSync(root, { recursive: true, force: true })) };
}
export const states = (r: VpsRun) => r.steps.map((s) => s.state).join(" ");
