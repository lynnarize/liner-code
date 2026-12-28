/*
  What the tests of Always on share (engine/src/always-on.ts): this Mac's real engine with its bots (bots-stand-in.ts), its real Servers
  wired as main.ts wires them, and a server behind the stand-in ssh (servers-fake.ts) that takes bots whole and gives them back. After each
  step of a move it is checked that no bot is awake on both. Not a test file itself.
*/
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { openSync } from "node:fs";
import { join } from "node:path";
import type { AlwaysOn, Bot, EngineEvent, Item, MoveState, ServerRun, ServerTool } from "../../contracts/src/index.ts";
import { AlwaysOnKeeper, type AlwaysOnOptions } from "../src/always-on.ts";
import { Servers, type ServersOptions } from "../src/servers.ts";
import { boot, fake, makeBot, type Engine } from "./bots-stand-in.ts";
import { fakeServerSsh, Owner, standInPackage, until, type FakeServer } from "./servers-fake.ts";

export { makeBot, until };
export const QUICK = { quietMs: 150, lookMs: 200, hourMs: 60_000, againMs: [300, 60_000], soonMs: 10 };
export const SIGNED_IN: ServerTool[] = [{ id: "claude", label: "Claude Code", installed: true, signedIn: true }, { id: "codex", label: "Codex", installed: true, signedIn: true }];

/** The Servers of an engine, as main.ts makes them. */
export function serversOf(e: Engine, f: FakeServer, pkg: Awaited<ReturnType<NonNullable<ServersOptions["package"]>>>, o: Partial<ServersOptions> = {}) {
  const { store, bots } = e;
  const bot = (id: string) => store.bots.find((b) => b.id === id);
  return new Servers({
    home: e.home,
    env: f.env,
    move: bots.move,
    emit: (x) => store.emit(x),
    livesOn: (id) => store.bots.filter((b) => !b.retired && b.lives?.on === id).length,
    ownEpoch: (id) => ((b) => (b && !b.retired && !b.lives ? (b.epoch ?? 0) : undefined))(bot(id)),
    heldFor: (id) => store.bots.filter((b) => !b.retired && b.lives?.on === id).map((b) => ({ id: b.id, name: b.name })),
    epochOf: (id) => bot(id)?.epoch,
    livesAt: (id) => ((l) => (l?.state === "gone" ? l.on : undefined))(store.bots.find((x) => x.id === id && !x.retired)?.lives),
    ownNamed: (name, id) => store.bots.find((b) => b.id !== id && !b.retired && b.name.toLowerCase() === name.toLowerCase())?.name,
    zone: "UTC",
    package: async () => pkg,
    retryMs: { first: 100, max: 300 },
    waits: { rpcMs: 3000, upMs: 8000, idleMs: 20_000, pollMs: 50, pingMs: 200, carryOn: 0 },
    log: () => {},
    ...o,
  });
}

export type Rig = Awaited<ReturnType<typeof rig>>;
/** The Mac with bots of these names, and nothing in its list of servers yet. */
export async function rig(o: { bots?: string[]; keeper?: Partial<AlwaysOnOptions>; servers?: Partial<ServersOptions> } = {}) {
  const f = fakeServerSsh();
  const fk = fake();
  const pkg = standInPackage(f.root, "0.0.1");
  mkdirSync(f.liner, { recursive: true, mode: 0o700 });
  const tools = (t: ServerTool[]) => writeFileSync(join(f.liner, "tools.json"), JSON.stringify(t));
  tools(SIGNED_IN);
  const srv = new Owner(join(f.liner, "owner.json"), "harbor");
  const events: EngineEvent[] = [];
  const violations: string[] = [];
  const now: { e: Engine; servers: Servers; keeper: AlwaysOnKeeper } = {} as never;
  /** Bots awake here, in the Mac's order. */
  const here = () => now.e.store.bots.filter((b) => !b.retired && !b.lives).map((b) => b.name);
  const there = () => srv.awake().map((id) => srv.bot(id).name).sort();
  const start = () => {
    const e = boot(f.macLiner);
    const servers = serversOf(e, f, pkg, o.servers);
    e.bots.move.listed = (id) => servers.has(id);
    const keeper = new AlwaysOnKeeper({ store: e.store, servers, bots: e.bots, log: () => {}, ...o.keeper, waits: { ...QUICK, ...o.keeper?.waits } });
    e.store.on((x) => {
      events.push(structuredClone(x));
      if (x.type !== "server.move") return;
      const both = here().filter((n) => there().includes(n));
      if (both.length) violations.push(`${x.move.step}: ${both.join(", ")} on both`);
      const going = servers.moves().filter((m) => !["done", "failed", "forced", "stuck"].includes(m.step));
      if (going.length > 1) violations.push(`${going.length} moves at once`);
    });
    Object.assign(now, { e, servers, keeper });
    servers.start();
    keeper.start();
  };
  start();
  const bots: Bot[] = [];
  for (const name of o.bots ?? ["Ada", "Bo", "Cy"]) bots.push(await makeBot(now.e, { name }));
  const id = (name: string) => bots.find((b) => b.name === name)?.id ?? now.e.store.bots.find((b) => b.name === name)!.id;
  const stop = () => (now.keeper.stop(), now.servers.stop());
  return {
    f, srv, events, violations, here, there, tools, id,
    get e() { return now.e; },
    get store() { return now.e.store; },
    get servers() { return now.servers; },
    get keeper() { return now.keeper; },
    state: (): AlwaysOn => now.keeper.state(),
    of: (name: string) => now.keeper.state().bots.find((b) => b.id === id(name)),
    bot: (name: string) => now.e.store.bots.find((b) => b.id === id(name))!,
    moves: (): MoveState[] => now.servers.moves(),
    chat: (name: string): Item[] => now.e.store.timeline(now.e.store.bots.find((b) => b.id === id(name))!.threadId),
    /** What was sent to chats on the server, in order. */
    sent: () => (existsSync(join(f.liner, "sent.jsonl")) ? readFileSync(join(f.liner, "sent.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { id: string; text: string; files?: { name: string; data: string }[] }) : []),
    /** Adds the server as the pop-up does. Its id. */
    add: async (told = true) => {
      const { runId } = now.servers.add({ target: "harbor", ...(told ? { told } : {}) });
      const run = await until(() => ((r: ServerRun) => (r.serverId || r.problem ? r : undefined))(now.servers.run({ runId })), 30_000, "the server to be added");
      assert.ok(run.serverId, run.problem?.message);
      return run.serverId;
    },
    /** One turn of a bot's chat, waited for. */
    talk: async (name: string, text: string) => {
      const { threadId } = now.e.store.bots.find((b) => b.id === id(name))!;
      const turns = now.e.store.thread(threadId).turns;
      await now.e.call("thread.send", { id: threadId, text });
      await until(() => !now.e.runtime.isRunning(threadId) && now.e.store.thread(threadId).turns > turns, 8000, "its answer");
    },
    /** The engine stopped and started again on the same home. */
    again: () => (stop(), start()),
    stopMac: stop,
    startMac: start,
    /** The server's engine started again, as systemd would. */
    startServer: () => {
      const log = openSync(join(f.liner, "engine.log"), "a");
      const c = spawn(process.execPath, [join(f.liner, "app", "current", "engine", "src", "main.ts")], { env: { HOME: f.remoteHome, LINER_HOME: f.liner, LINER_SERVER: "1", PATH: process.env.PATH }, detached: true, stdio: ["ignore", log, log] });
      writeFileSync(join(f.liner, "run", "engine.pid"), String(c.pid));
      c.unref();
    },
    end: () => (stop(), fk.restore(), f.cleanup()),
  };
}
/** Longer than any wait that passes here: what hasn't happened by then doesn't happen by itself. */
export const aWhile = () => new Promise((r) => setTimeout(r, 900));
