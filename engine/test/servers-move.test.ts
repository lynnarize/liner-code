/*
  Moving bots between this Mac and a server (servers.ts move): the halves of each engine (an Owner here, the stand-in
  engine's there, each kept in a file) checked after every step, failures injected at each step by dropping an answer, and
  Try again, Keep it here and Take it back anyway. A bot is never live on both engines, except after Take it back anyway,
  and then only until the server answers; the first thing that server hears then is disown. The newer owner always wins.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MoveState, ServerRun } from "../../contracts/src/index.ts";
import { Servers } from "../src/servers.ts";
import { dropAnswer, fakeServerSsh, Owner, standInPackage, until, type FakeServer } from "./servers-fake.ts";

const BOTS = [
  { id: "b1", name: "Ada", group: "g1" },
  { id: "b2", name: "Bo", group: "g1" },
  { id: "b3", name: "Cy" },
];

async function rig(f: FakeServer, o: { serverBots?: boolean } = {}) {
  const mac = new Owner(join(f.root, "mac-owner.json"), "this Mac", o.serverBots ? [] : BOTS);
  const violations: string[] = [];
  const steps: string[] = [];
  let srv: Owner | undefined;
  const check = (when: string) => {
    if (!srv) return;
    const both = mac.awake().filter((id) => srv!.awake().includes(id));
    if (both.length) violations.push(`${when}: ${both.join(", ")} live on both`);
  };
  const pkg = standInPackage(f.root, "0.0.1");
  const make = () =>
    new Servers({
      home: f.macLiner,
      env: f.env,
      move: mac,
      ownEpoch: (id) => ((b) => (b && !b.lives ? (b.epoch ?? 0) : undefined))(mac.bot(id)),
      emit: (e) => {
        if (e.type !== "server.move") return;
        steps.push(e.move.step);
        check(`after ${e.move.step}${e.move.at ? ` at ${e.move.at}` : ""}`);
      },
      zone: "UTC",
      package: async () => pkg,
      retryMs: { first: 100, max: 400 },
      waits: { rpcMs: 2000, upMs: 6000, idleMs: 20_000, pollMs: 100, pingMs: 300 },
    });
  const s = make();
  const { runId } = s.add({ target: "harbor" });
  const run = await until(() => ((r: ServerRun) => (r.serverId || r.problem ? r : undefined))(s.run({ runId })), 30_000, "the run");
  assert.ok(run.serverId, run.problem?.message);
  srv = new Owner(join(f.liner, "owner.json"), "harbor", o.serverBots ? BOTS : []);
  return { s, mac, srv, id: run.serverId, violations, steps, make, check };
}

const settled = (s: Servers, id: string, ms = 15_000) => until(() => s.moves().find((m) => m.id === id && m.step !== "prepare" && m.step !== "freeze" && m.step !== "adopt" && m.step !== "confirm" && m.step !== "live"), ms, "the move to settle") as Promise<MoveState>;
/** The methods the stand-in engine there was called with, in order. */
const calls = (f: FakeServer) => readFileSync(join(f.liner, "calls.jsonl"), "utf8").trim().split("\n").map((l) => (JSON.parse(l) as { method: string }).method);

/** The stand-in engine there started again, as systemd would. */
function startEngine(f: FakeServer) {
  const log = openSync(join(f.liner, "engine.log"), "a");
  const c = spawn(process.execPath, [join(f.liner, "app", "current", "engine", "src", "main.ts")], { env: { HOME: f.remoteHome, LINER_HOME: f.liner, LINER_SERVER: "1", PATH: process.env.PATH }, detached: true, stdio: ["ignore", log, log] });
  writeFileSync(join(f.liner, "run", "engine.pid"), String(c.pid));
  c.unref();
}

test("A bot and its group move to the server and back, and no bot is live on both engines after any step", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  const plan = await r.s.planMove({ botId: "b1", serverId: r.id, dir: "to" });
  assert.deepEqual(plan.botIds, ["b1", "b2"], "a group goes together");
  const m = await r.s.move({ botId: "b1", serverId: r.id, dir: "to" });
  const done = await settled(r.s, m.id);
  assert.equal(done.step, "done", done.error);
  assert.deepEqual(r.steps, ["prepare", "freeze", "adopt", "confirm", "live", "done"]);
  assert.equal(r.srv.bot("b1").epoch, 1, "one number on at the adopt there");
  assert.deepEqual(done.projects, { p_app: "t_p_app" });
  assert.deepEqual(r.mac.awake(), ["b3"]);
  assert.deepEqual(r.srv.awake(), ["b1", "b2"]);
  assert.equal(r.mac.bot("b1").lives?.state, "gone");
  assert.equal(r.mac.bot("b1").lives?.on, r.id);
  assert.deepEqual((await r.s.bots({ id: r.id })).map((b) => b.id), ["b1", "b2"]);
  const back = await r.s.move({ botId: "b1", serverId: r.id, dir: "from" });
  assert.equal((await settled(r.s, back.id)).step, "done");
  assert.deepEqual(r.mac.awake(), ["b1", "b2", "b3"]);
  assert.deepEqual(r.srv.awake(), []);
  assert.equal(r.srv.bot("b1").lives?.on, "mac");
  assert.equal(r.mac.bot("b1").epoch, 2, "and one more back here");
  assert.deepEqual(r.violations, []);
});

test("A move whose projects can't be got ready there fails before anything freezes", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  r.srv.failNext("prepare");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  const end = await settled(r.s, m.id);
  assert.equal(end.step, "failed");
  assert.equal(end.at, "prepare");
  assert.deepEqual(r.mac.awake(), ["b1", "b2", "b3"]);
  assert.equal(r.mac.bot("b3").lives, undefined);
  assert.deepEqual(r.violations, []);
});

test("A move stuck at adopt after the server took the bots can't be kept here, and Try again finishes it", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  dropAnswer(f.liner, "move.adopt", "after");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  const stuck = await settled(r.s, m.id);
  assert.equal(stuck.step, "stuck");
  assert.equal(stuck.at, "adopt");
  r.check("stuck at adopt");
  await assert.rejects(r.s.keepHere({ id: m.id }), /harbor has the bots already/);
  assert.equal(r.mac.bot("b3").lives?.state, "leaving", "Keep it here unfroze nothing");
  const again = await r.s.retryMove({ id: m.id });
  assert.equal(again.step, "done", again.error);
  assert.deepEqual(r.srv.awake(), ["b3"]);
  assert.deepEqual(r.mac.awake(), ["b1", "b2"]);
  assert.deepEqual(r.violations, []);
});

test("A move stuck at adopt before the server took the bots is kept here only after the server says it doesn't hold them", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  dropAnswer(f.liner, "move.adopt", "before");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, m.id)).at, "adopt");
  assert.deepEqual(r.mac.awake(), ["b1", "b2"], "frozen here while it's stuck");
  // Refused while the server can't be asked.
  f.killEngine();
  await until(() => !r.s.list().links[r.id].state.startsWith("connected"), 5000, "the server to be seen gone");
  await assert.rejects(r.s.keepHere({ id: m.id }), /can't be reached, so Liner Code can't tell/);
  assert.equal(r.mac.bot("b3").lives?.state, "leaving");
  startEngine(f);
  await until(() => r.s.list().links[r.id].state === "connected", 10_000, "the server back");
  const kept = await r.s.keepHere({ id: m.id });
  assert.equal(kept.step, "failed");
  assert.deepEqual(r.mac.awake(), ["b1", "b2", "b3"]);
  assert.deepEqual(r.srv.awake(), []);
  assert.deepEqual(r.violations, []);
});

test("A move back stuck at freeze after the server froze the bots is kept there, and nothing is taken back without a bundle", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f, { serverBots: true });
  t.after(() => (r.s.stop(), f.cleanup()));
  dropAnswer(f.liner, "move.out", "after");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "from" });
  const stuck = await settled(r.s, m.id);
  assert.equal(stuck.at, "freeze");
  assert.equal(r.srv.bot("b3").lives?.state, "leaving");
  await assert.rejects(r.s.takeBack({ id: m.id }), /harbor answers again/);
  f.killEngine();
  f.set({ fail: "unreachable" });
  await until(() => r.s.list().links[r.id].state !== "connected", 5000, "the server gone");
  await assert.rejects(r.s.takeBack({ id: m.id }), /There is nothing here to take back yet/);
  f.set({ fail: undefined });
  startEngine(f);
  await until(() => r.s.list().links[r.id].state === "connected", 10_000, "the server back");
  const kept = await r.s.keepHere({ id: m.id });
  assert.equal(kept.step, "failed");
  assert.deepEqual(r.srv.awake(), ["b1", "b2", "b3"]);
  assert.deepEqual(r.mac.awake(), []);
  assert.deepEqual(r.violations, []);
});

test("A bundle with other bots than the move named is refused, and the server keeps its bots", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f, { serverBots: true });
  t.after(() => (r.s.stop(), f.cleanup()));
  const st = r.srv.read();
  st.sneak = { id: "b9", name: "Mole" };
  r.srv.write(st);
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "from" });
  const end = await settled(r.s, m.id);
  assert.equal(end.step, "failed");
  assert.match(end.error ?? "", /other bots than the move named/);
  assert.equal(r.mac.bot("b9"), undefined, "nothing of it was taken here");
  assert.deepEqual(r.mac.awake(), []);
  assert.deepEqual(r.srv.awake(), ["b1", "b2", "b3"], "the server keeps its bots");
});

test("A move back stuck at confirm is finished by Try again, and the server marks the bots gone", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f, { serverBots: true });
  t.after(() => (r.s.stop(), f.cleanup()));
  dropAnswer(f.liner, "move.gone", "before");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "from" });
  assert.equal((await settled(r.s, m.id)).at, "confirm");
  assert.deepEqual(r.mac.awake(), [], "this Mac holds it arriving until the server let it go");
  assert.equal(r.mac.bot("b3").lives?.state, "arriving");
  assert.equal(r.srv.bot("b3").lives?.state, "leaving");
  assert.equal((await r.s.retryMove({ id: m.id })).step, "done");
  assert.equal(r.srv.bot("b3").lives?.state, "gone");
  assert.deepEqual(r.mac.awake(), ["b3"], "and wakes here after");
  assert.deepEqual(r.violations, []);
});

test("Take it back anyway adopts the bundle here, marks the move forced, and freezes the server's copy once it answers", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f, { serverBots: true });
  t.after(() => (r.s.stop(), f.cleanup()));
  r.mac.failNext("adopt");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "from" });
  const stuck = await settled(r.s, m.id);
  assert.equal(stuck.at, "adopt");
  assert.deepEqual(r.mac.awake(), []);
  f.killEngine();
  f.set({ fail: "unreachable" });
  await until(() => r.s.list().links[r.id].state !== "connected", 5000, "the server gone");
  await assert.rejects(r.s.keepHere({ id: m.id }), /can't be reached to wake the bots again/);
  const forced = await r.s.takeBack({ id: m.id });
  assert.equal(forced.step, "forced");
  assert.match(forced.error ?? "", /run on both until it answers again/);
  assert.deepEqual(r.mac.awake(), ["b3"]);
  assert.equal(r.mac.bot("b3").epoch, 2, "above both copies");
  assert.deepEqual((JSON.parse(readFileSync(join(f.macLiner, "servers.json"), "utf8")) as { disown: { moveId: string }[] }).disown.map((d) => d.moveId), [m.id]);
  assert.throws(() => r.s.forget({ id: r.id }), /still has to hear that its bots were taken back/, "forgetting it would leave its copy running");
  // Asked for its bots meanwhile: nothing comes until it has heard the disown.
  await assert.rejects(r.s.bots({ id: r.id }), /can't be reached|hasn't yet heard/);
  const heard = calls(f).length;
  f.set({ fail: undefined });
  startEngine(f);
  await until(() => r.srv.bot("b3").lives?.state === "gone", 10_000, "the server told to freeze its copy");
  assert.equal(calls(f).slice(heard)[0], "move.disown", "the first thing it hears when it comes back");
  assert.equal(r.srv.bot("b3").lives?.on, "mac");
  await until(() => (JSON.parse(readFileSync(join(f.macLiner, "servers.json"), "utf8")) as { disown: unknown[] }).disown.length === 0, 5000, "the debt to be cleared");
  assert.deepEqual(r.violations, []);
});

test("A move to the server stuck at adopt can be taken back anyway and the server's copy never runs", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  dropAnswer(f.liner, "move.adopt", "after");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  const stuck = await settled(r.s, m.id);
  assert.equal(stuck.at, "adopt");
  assert.equal(r.srv.bot("b3").lives?.state, "arriving", "the server took it in, frozen");
  assert.deepEqual(r.srv.awake(), [], "and runs nothing of it");
  f.killEngine();
  f.set({ fail: "unreachable" });
  await until(() => r.s.list().links[r.id].state !== "connected", 5000, "the server gone");
  const forced = await r.s.takeBack({ id: m.id });
  assert.equal(forced.step, "forced");
  assert.match(forced.error ?? "", /never woke/);
  assert.deepEqual(r.mac.awake(), ["b1", "b2", "b3"]);
  assert.equal(r.mac.bot("b3").epoch, 2, "above the server's copy");
  assert.equal(r.srv.bot("b3").epoch, 1);
  await assert.rejects(r.s.retryMove({ id: m.id }), /isn't waiting to be tried again/);
  const heard = calls(f).length;
  f.set({ fail: undefined });
  startEngine(f);
  await until(() => r.srv.bot("b3").lives?.state === "gone", 10_000, "the server told to freeze its copy");
  assert.equal(calls(f).slice(heard)[0], "move.disown", "the first thing it hears when it comes back");
  assert.equal(r.srv.bot("b3").lives?.on, "mac");
  assert.deepEqual(r.srv.awake(), [], "its copy never ran");
  assert.ok(!calls(f).includes("move.live"), "it was never told to wake it");
  assert.deepEqual(r.violations, []);
});

test("Take it back anyway is refused for a move to the server that never reached it, and warns at its last step", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  r.srv.failNext("prepare");
  const failed = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, failed.id)).step, "failed");
  await assert.rejects(r.s.takeBack({ id: failed.id }), /Only a move that stuck/);
  r.srv.failNext("live");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, m.id)).at, "live", "the server refused to wake it");
  assert.equal(r.srv.bot("b3").lives?.state, "arriving");
  const forced = await r.s.takeBack({ id: m.id });
  assert.match(forced.error ?? "", /may run on both until harbor answers/);
  await until(() => r.srv.bot("b3").lives?.state === "gone", 10_000, "the server told to freeze its copy");
  assert.deepEqual(r.mac.awake(), ["b1", "b2", "b3"]);
  assert.deepEqual(r.violations, []);
});

test("A server's list leaves out a bot this Mac holds live with a number as high, and moving that bot back is refused", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, m.id)).step, "done");
  assert.deepEqual((await r.s.bots({ id: r.id })).map((b) => b.id), ["b3"]);
  // As if this Mac had taken b3 back since with a higher number, and the server still listed its older copy.
  const st = r.mac.read();
  delete st.bots.b3.lives;
  st.bots.b3.epoch = 3;
  r.mac.write(st);
  assert.deepEqual((await r.s.bots({ id: r.id })).map((b) => b.id), [], "the server's older copy isn't shown");
  const plan = await r.s.planMove({ botId: "b3", serverId: r.id, dir: "from" });
  assert.equal(plan.can, false);
  assert.match(plan.why ?? "", /Cy lives on this Mac already/);
});

test("A move cut short by a restart of this engine is tried again at start, and one cut short while getting ready is failed", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  dropAnswer(f.liner, "move.adopt", "before");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, m.id)).at, "adopt");
  r.s.stop();
  // As if the engine had stopped in the middle of the adopt step, and while another move was being got ready.
  const file = join(f.macLiner, "servers.json");
  const saved = JSON.parse(readFileSync(file, "utf8")) as { moves: MoveState[] };
  const mv = saved.moves.find((x) => x.id === m.id)!;
  mv.step = "adopt";
  delete mv.at;
  saved.moves.push({ ...mv, id: "mv_aaaaaaaaaaaa", botId: "b1", botIds: ["b1", "b2"], step: "prepare" });
  writeFileSync(file, JSON.stringify(saved));
  const again = r.make();
  t.after(() => (again.stop(), f.cleanup()));
  again.start();
  const done = await settled(again, m.id);
  assert.equal(done.step, "done", done.error);
  assert.deepEqual(r.srv.awake(), ["b3"]);
  const cut = again.moves().find((x) => x.id === "mv_aaaaaaaaaaaa")!;
  assert.equal(cut.step, "failed");
  assert.match(cut.error ?? "", /Nothing moved/);
  assert.deepEqual(r.violations, []);
});

test("A bot already moving can't start another move, and its server can't be forgotten meanwhile", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  dropAnswer(f.liner, "move.adopt", "before");
  const m = await r.s.move({ botId: "b1", serverId: r.id, dir: "to" });
  await settled(r.s, m.id);
  const plan = await r.s.planMove({ botId: "b2", serverId: r.id, dir: "to" });
  assert.equal(plan.can, false);
  await assert.rejects(r.s.move({ botId: "b2", serverId: r.id, dir: "to" }), /./);
  assert.throws(() => r.s.forget({ id: r.id }), /A move with harbor is under way/);
});
