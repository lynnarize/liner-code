/*
  Two real engines in one process for the tests of what may come between the steps of a move (always-on-orders.test.ts): the Mac's with its
  Servers and Always on, and a server's, each with its bots and their Telegram (telegram-line-rig.ts). The line between them is a function
  call that can be cut before or after it is done, held, or down. After each call and each step it is looked whether a bot is awake on both.
  Not a test file itself.
*/
import type { MoveState } from "../../contracts/src/index.ts";
import { AlwaysOnKeeper, type AlwaysOnWaits } from "../src/always-on.ts";
import { Lost, Servers } from "../src/servers.ts";
import { VERSION } from "../src/version.ts";
import { rig, type Rig } from "./telegram-line-rig.ts";
import { telegramFake } from "./telegram-fake.ts";

const FACTS = { kit: true, tools: [{ id: "claude", label: "Claude Code", installed: true, signedIn: true }], models: [] };
const SERVER = { id: "srv_1", name: "harbor", target: "harbor", home: "/home/me", version: VERSION, addedAt: 1, told: 1, facts: FACTS };

export async function pair(o: { waits?: Partial<AlwaysOnWaits> } = {}) {
  const tg = await telegramFake({ bots: 2 });
  const mac = await rig({ tg });
  const srv = await rig({ tg, server: true });
  const log: string[] = [];
  /** The line: down, or what becomes of one call (`cut`), and what a call waits for first (`gate`). */
  const net: { up: boolean; cut?: (method: string) => "before" | "after" | undefined; gate?: (method: string) => Promise<void> | void | undefined } = { up: true };
  const both: string[] = [];
  const awake = (r: Rig) => r.store.bots.filter((b) => !b.retired && !b.lives).map((b) => b.id);
  const look = (when: string) => {
    const two = awake(mac).filter((id) => awake(srv).includes(id));
    if (two.length) both.push(`${when}: ${two.join(", ")}`);
  };
  const bot = (id: string) => mac.store.bots.find((b) => b.id === id && !b.retired);
  const servers = new Servers({
    home: mac.home,
    env: { HOME: mac.home, PATH: "/usr/bin:/bin" },
    move: mac.bots.move,
    emit: (x) => (mac.store.emit(x), look(x.type === "server.move" ? x.move.step : x.type)),
    ownEpoch: (id) => ((b) => (b && !b.lives ? (b.epoch ?? 0) : undefined))(bot(id)),
    epochOf: (id) => bot(id)?.epoch,
    livesAt: (id) => ((l) => (l?.state === "gone" ? l.on : undefined))(bot(id)?.lives),
    livesOn: (id) => mac.store.bots.filter((b) => !b.retired && b.lives?.on === id).length,
    heldFor: (id) => mac.store.bots.filter((b) => !b.retired && b.lives?.on === id).map((b) => ({ id: b.id, name: b.name })),
    ownNamed: (name, id) => mac.store.bots.find((b) => b.id !== id && !b.retired && b.name.toLowerCase() === name.toLowerCase())?.name,
    log: (l) => void log.push(l),
    package: async () => undefined,
    waits: { rpcMs: 1000, upMs: 1500, pingMs: 100, pollMs: 50, carryOn: 5 },
  });
  servers["saved"].servers.push(structuredClone(SERVER) as never);
  servers.connected = () => net.up;
  Object.assign(servers, { keepLink: () => ({}), wake: async () => {} });
  servers.facts = async () => ({ facts: FACTS as never, stale: !net.up });
  servers.rpcVia = async (_id, method, params) => {
    if (!net.up) throw new Lost("harbor can't be reached right now.");
    const how = net.cut?.(method);
    if (how === "before") throw new Lost("harbor can't be reached right now.");
    await net.gate?.(method);
    const list = () => srv.store.bots.filter((b) => !b.retired && !b.lives).map((b) => ({ id: b.id, name: b.name, face: b.face, now: "idle", groupIds: [], threadId: b.threadId, epoch: b.epoch ?? 0 }));
    // As over the line: nothing of one engine's is in the other's hands.
    const r = method === "server.bots" ? list() : method === "server.facts" ? FACTS : await srv.call(method, JSON.parse(JSON.stringify(params ?? {})));
    look(method);
    if (how === "after") throw new Lost("harbor stopped answering.");
    return JSON.parse(JSON.stringify(r ?? null));
  };
  const keeper = new AlwaysOnKeeper({ store: mac.store, servers, bots: mac.bots, log: (l) => void log.push(l), waits: { quietMs: 100, lookMs: 100, hourMs: 60_000, againMs: [200, 400, 800], soonMs: 10, ...o.waits } });
  mac.bots.move.listed = (id) => servers.has(id);
  /** What the line does every minute while it is up. */
  const ping = async () => {
    if (!net.up) return;
    await servers.bots({ id: "srv_1" }).catch(() => {});
    servers["carryOn"]("srv_1");
    servers.changed(true);
  };
  return {
    tg, mac, srv, log, net, both, awake, ping, servers, keeper,
    start: () => (servers.start(), keeper.start()),
    moves: (): MoveState[] => servers.moves(),
    last: () => servers.moves().at(-1),
    of: (id: string) => keeper.state().bots.find((b) => b.id === id),
    /** Looks at the line again and again until `ok`. */
    pinged: async (ok: () => unknown, what: string, tries = 80) => {
      for (let i = 0; i < tries && !ok(); i++) {
        await ping();
        await new Promise((r) => setTimeout(r, 50));
      }
      if (!ok()) throw new Error(`Waited too long for ${what}: ${JSON.stringify([keeper.state().bots, servers.moves().map((m) => [m.dir, m.step, m.at, m.error])])}`);
    },
    end: async () => {
      keeper.stop();
      servers.stop();
      await srv.end();
      await mac.end();
    },
  };
}
export type Pair = Awaited<ReturnType<typeof pair>>;
/** Holds the first call of `method` until `open`; `came` once it is there. */
export function held(p: Pair, method: string) {
  let open!: () => void;
  const wait = new Promise<void>((r) => (open = r));
  const g = { at: false, open: () => open() };
  p.net.gate = (m) => {
    if (m !== method || g.at) return;
    g.at = true;
    return wait;
  };
  return g;
}
