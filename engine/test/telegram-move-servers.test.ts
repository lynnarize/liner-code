/*
  A bot's Telegram going along in a move as the Mac really drives it (engine/src/servers.ts, move-along.ts): the Mac's own list of servers
  and its saved moves, with a server's engine whose answers are lost one call after another. Whichever call it is, the move ends with one
  engine that reads the bot's messages, everybody who wrote is there once, and neither the token nor a customer's word was in a file of the
  move's or in the log on the way.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MoveState } from "../../contracts/src/index.ts";
import { Lost, Servers } from "../src/servers.ts";
import { fakeToken, filesIn, rig, type Rig, tick, until } from "./telegram-line-rig.ts";
import { telegramFake } from "./telegram-fake.ts";

const SERVER = { id: "srv_1", name: "harbor", target: "harbor", home: "/home/me", addedAt: 1 };

/** The Mac's servers with one in the list, whose engine is called straight and not through ssh. `cut`: how a call to it goes wrong, if it does. */
function serversOf(mac: Rig, srv: Rig, log: string[], cut: (method: string) => "before" | "after" | undefined) {
  const bot = (id: string) => mac.store.bots.find((b) => b.id === id && !b.retired);
  const s = new Servers({
    home: mac.home,
    env: { HOME: mac.home, PATH: "/usr/bin:/bin" },
    move: mac.bots.move,
    emit: () => {},
    ownEpoch: (id) => ((b) => (b && !b.lives ? (b.epoch ?? 0) : undefined))(bot(id)),
    epochOf: (id) => bot(id)?.epoch,
    livesAt: (id) => ((l) => (l?.state === "gone" ? l.on : undefined))(bot(id)?.lives),
    log: (l) => void log.push(l),
    package: async () => undefined,
  });
  if (!s["saved"].servers.length) s["saved"].servers.push(structuredClone(SERVER));
  s.connected = () => true;
  s["wake"] = async () => {};
  s.facts = async () => ({ facts: { tools: [{ id: "claude", label: "Claude Code", installed: true, signedIn: true }], models: [] } as never, stale: false });
  s.rpcVia = async (_id, method, params) => {
    const how = cut(method);
    if (how === "before") throw new Lost("harbor can't be reached right now.");
    // As over the line: nothing of one engine's is in the other's hands.
    const list = () => srv.store.bots.filter((b) => !b.retired && !b.lives).map((b) => ({ id: b.id, name: b.name, face: b.face, now: "idle", groupIds: [], epoch: b.epoch ?? 0 }));
    const r = method === "server.bots" ? list() : await srv.call(method, JSON.parse(JSON.stringify(params ?? {})));
    if (how === "after") throw new Lost("harbor stopped answering.");
    return JSON.parse(JSON.stringify(r ?? null));
  };
  return s;
}
/** A move's end, or where it sticks. */
const settled = (s: Servers, id: string) => until(() => ["done", "failed", "stuck", "forced"].includes(at(s, id).step), "the move ended or stuck");
const at = (s: Servers, id: string) => s.moves().find((m) => m.id === id) as MoveState;

test("Whichever answer of the server's is lost on the way there or back, a bot's Telegram ends on one computer with everybody who wrote, and nothing of it was in a file or a log of the move", async () => {
  for (const dir of ["to", "from"] as const) {
    for (const method of dir === "to" ? ["move.adopt", "move.take", "move.live"] : ["move.out", "move.carry", "move.gone"]) {
      for (const how of ["before", "after"] as const) {
        const say = (w: string) => `${w} (${dir}, ${method} lost ${how})`;
        const tg = await telegramFake({ bots: 2 });
        const mac = await rig({ tg });
        const srv = await rig({ tg, server: true });
        const log: string[] = [];
        let cut: { method: string; how: "before" | "after"; n: number } | undefined;
        const seen: string[] = [];
        const s = serversOf(mac, srv, log, (m) => {
          // Every file the Mac has, looked through at each call.
          for (const f of filesIn(mac.home)) if (f.text.includes(fakeToken())) seen.push(`${f.path} at ${m}`);
          for (const f of filesIn(mac.home)) if (/\/moves\/|servers\.json/.test(f.path) && /blue one|red one|Rina|Budi/.test(f.text)) seen.push(`${f.path} at ${m}`);
          return cut?.method === m && cut.n-- > 0 ? cut.how : undefined;
        });
        try {
          const b = await mac.connected();
          tg.say({ from: "Rina", text: "Do you have the blue one?" });
          await mac.card(b.id);
          await until(() => !mac.t.busy(b.id), "nothing is on its way");
          if (dir === "from") {
            const m = await s.move({ botId: b.id, serverId: "srv_1", dir: "to" });
            await settled(s, m.id);
            assert.equal(at(s, m.id).step, "done", say(String(at(s, m.id).error)));
            await until(() => srv.t["lines"].has(b.id) && !srv.t.busy(b.id), "it reads there");
          }
          cut = { method, how, n: 1 };
          const m = await s.move({ botId: b.id, serverId: "srv_1", dir });
          assert.deepEqual(m.along, { telegram: [b.id] });
          await settled(s, m.id);
          assert.equal(at(s, m.id).step, "stuck", say("it waits"));
          assert.ok(!(mac.t["lines"].has(b.id) && srv.t["lines"].has(b.id)), say("both read"));
          tg.say({ from: "Budi", text: "What does the red one cost?" });
          await s.retryMove({ id: m.id });
          assert.equal(at(s, m.id).step, "done", say(String(at(s, m.id).error)));
          const [home, left] = dir === "to" ? [srv, mac] : [mac, srv];
          await home.card(b.id, (a) => a.name === "Budi" && a.state === "waiting", say("Budi's card"));
          await tick(30);
          assert.deepEqual(home.cards(b.id).map((x) => [x.name, x.state]), [["Rina", "waiting"], ["Budi", "waiting"]], say("their cards"));
          assert.deepEqual([home.t["lines"].has(b.id), left.t["lines"].has(b.id), left.t["tokens"].get(b.id)], [true, false, undefined], say("one home"));
          // The Mac keeps them as they were when it left, a server nothing.
          assert.deepEqual(filesIn(left.home).filter((f) => (left === srv ? /blue one|red one/ : /red one/).test(f.text)).map((f) => f.path), [], say("their words where it left"));
          if (left === mac) assert.deepEqual(mac.cards(b.id).map((x) => [x.name, x.state]), [["Rina", "waiting"]], say("the Mac's own copy"));
          assert.equal(home.sent().length, 0);
          assert.deepEqual(seen, [], say("in a file on the way"));
          assert.ok(!/blue one|Rina|FAKE/.test(log.join("\n")), say("in the log"));
        } finally {
          s.stop();
          await srv.end();
          await mac.end();
        }
      }
    }
  }
});

test("A server that refuses a bot's Telegram once the bot is on its way there sends it back by itself, answering here as before", async () => {
  const tg = await telegramFake({ bots: 2 });
  const mac = await rig({ tg });
  const srv = await rig({ tg, server: true });
  const s = serversOf(mac, srv, [], () => undefined);
  try {
    const b = await mac.connected();
    tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await mac.card(b.id);
    await until(() => !mac.t.busy(b.id), "nothing is on its way");
    srv.t.takeLine = async () => {
      throw new Error("Your disk is full, so this couldn't be saved.");
    };
    const m = await s.move({ botId: b.id, serverId: "srv_1", dir: "to" });
    await settled(s, m.id);
    assert.deepEqual([at(s, m.id).step, at(s, m.id).error], ["failed", "Kept on this Mac: Your disk is full, so this couldn't be saved."]);
    await until(() => mac.t["lines"].has(b.id), "it reads here again");
    assert.equal(srv.store.bots.some((x) => x.id === b.id && !x.retired), false);
    assert.equal(mac.cards(b.id)[0].state, "waiting");
  } finally {
    s.stop();
    await srv.end();
    await mac.end();
  }
});
