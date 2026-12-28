/*
  Moving bots between this Mac and a server (servers.ts move): the halves of each engine (an Owner here, the stand-in
  engine's there, each kept in a file) checked after every step, failures injected at each step by dropping an answer, and
  Try again, Keep it here and Take it back anyway. A bot is never live on both engines, except after Take it back anyway,
  and then only until the server answers; the first thing that server hears then is disown. The newer owner always wins.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { openSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MoveState, ServerRun } from "../../contracts/src/index.ts";
import { Lost, Servers } from "../src/servers.ts";
import { dropAnswer, fakeServerSsh, Owner, standInPackage, until, type FakeServer } from "./servers-fake.ts";

const BOTS = [
  { id: "b1", name: "Ada", group: "g1" },
  { id: "b2", name: "Bo", group: "g1" },
  { id: "b3", name: "Cy" },
];

/** `carryOn`: how often a move goes on by itself once its server answers again. Never unless a test says, so what the person presses is what settles it. */
async function rig(f: FakeServer, o: { serverBots?: boolean; carryOn?: number } = {}) {
  const mac = new Owner(join(f.root, "mac-owner.json"), "this Mac", o.serverBots ? [] : BOTS);
  const violations: string[] = [];
  const steps: string[] = [];
  const at: { step?: (step: string) => void } = {};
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
      epochOf: (id) => mac.bot(id)?.epoch,
      livesAt: (id) => ((l) => (l?.state === "gone" ? l.on : undefined))(mac.bot(id)?.lives),
      heldFor: (on) => Object.values(mac.read().bots).filter((b) => b.lives?.on === on).map((b) => ({ id: b.id, name: b.name })),
      emit: (e) => {
        if (e.type !== "server.move") return;
        steps.push(e.move.step);
        at.step?.(e.move.step);
        check(`after ${e.move.step}${e.move.at ? ` at ${e.move.at}` : ""}`);
      },
      zone: "UTC",
      package: async () => pkg,
      retryMs: { first: 100, max: 400 },
      waits: { rpcMs: 2000, upMs: 6000, idleMs: 20_000, pollMs: 100, pingMs: 300, carryOn: o.carryOn ?? 0 },
    });
  const s = make();
  const { runId } = s.add({ target: "harbor" });
  const run = await until(() => ((r: ServerRun) => (r.serverId || r.problem ? r : undefined))(s.run({ runId })), 30_000, "the run");
  assert.ok(run.serverId, run.problem?.message);
  srv = new Owner(join(f.liner, "owner.json"), "harbor", o.serverBots ? BOTS : []);
  return { s, mac, srv, id: run.serverId, violations, steps, /** Told each step as it is saved, before it is taken. */ at, make, check };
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

for (const [step, when] of [["adopt", "before"], ["adopt", "after"], ["live", "after"]] as const)
  test(`A move that lost one answer goes on by itself once the server answers again, with nothing pressed (${step}, lost ${when} it was done)`, async (t) => {
    const f = fakeServerSsh();
    const r = await rig(f, { carryOn: 5 });
    t.after(() => (r.s.stop(), f.cleanup()));
    dropAnswer(f.liner, `move.${step}`, when);
    const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
    await until(() => r.steps.includes("stuck"), 10_000, "the lost answer");
    await until(() => r.s.moves().find((x) => x.id === m.id)?.step === "done", 10_000, "the move to go on by itself");
    assert.deepEqual(r.srv.awake(), ["b3"]);
    assert.deepEqual(r.mac.awake(), ["b1", "b2"], "awake on the server alone");
    assert.deepEqual(r.violations, []);
  });

test("A bot doesn't move to a server that hasn't its tool, asked of the server at that moment, and moves to one where the tool only waits for a sign-in, which the plan says", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  const st = r.mac.read();
  st.bots.b3.agent = "@codex:gpt-5.6";
  r.mac.write(st);
  const plan = () => r.s.planMove({ botId: "b3", serverId: r.id, dir: "to" });
  const tools = (codex: object) => writeFileSync(join(f.liner, "tools.json"), JSON.stringify([{ id: "claude", label: "Claude Code", installed: true, signedIn: true }, { id: "codex", label: "Codex", ...codex }]));
  tools({ installed: false });
  const none = await plan();
  assert.deepEqual([none.can, none.why], [false, "Codex isn't on harbor yet. Install it in Where bots live first, then move Cy."]);
  await assert.rejects(r.s.move({ botId: "b3", serverId: r.id, dir: "to" }), /Codex isn't on harbor yet/);
  assert.ok(r.mac.awake().includes("b3"));
  tools({ installed: true, signedIn: false });
  const out = await plan();
  assert.deepEqual([out.can, out.signIn], [true, [{ bot: "Cy", tool: "Codex" }]]);
  assert.equal(out.parts, undefined, "what each bot is whole stays out of the plan");
  for (const ready of [{ installed: true, signedIn: false, key: true }, { installed: true, signedIn: true }, { installed: true }]) {
    tools(ready);
    const p = await plan();
    assert.deepEqual([p.can, p.signIn], [true, undefined], JSON.stringify(ready));
  }
});

/** Waits until the server was asked how it is `n` times more. */
async function pings(f: FakeServer, n: number) {
  const heard = () => calls(f).filter((c) => c === "server.facts").length;
  const from = heard();
  await until(() => heard() >= from + n, 15_000, "a few pings");
}

// It waited for the person's press once. A bot asleep on both computers until somebody looks answers nobody, and a refusal in words is that
// computer's own word that it doesn't have the bot: so the bot wakes where it was, and why it didn't go is said there, with Try again.
test("A move the person pressed that the server refused in words is undone as that server answers next, with why, and isn't tried again by itself", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f, { carryOn: 5 });
  t.after(() => (r.s.stop(), f.cleanup()));
  r.srv.failNext("adopt");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  const end = await until(() => r.s.moves().find((x) => x.id === m.id && x.step === "failed"), 15_000, "it to be undone");
  assert.deepEqual([end.error, end.kept], ["harbor refused adopt.", undefined]);
  assert.deepEqual([r.mac.awake(), r.srv.awake()], [["b1", "b2", "b3"], []]);
  await pings(f, 4);
  assert.equal(calls(f).filter((c) => c === "move.adopt").length, 1);
  assert.deepEqual(r.violations, []);
});

test("A move the person asked to keep here while the server was away doesn't go on when it is back: it is kept, as soon as the server says that it doesn't have the bots", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f, { carryOn: 5 });
  t.after(() => (r.s.stop(), f.cleanup()));
  const word: unknown[] = [];
  r.s.byHand = (ids, want) => void word.push([ids, want]);
  // The server goes as the bot is about to be handed over.
  r.at.step = (step) => step === "adopt" && f.killEngine();
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, m.id)).unanswered, true);
  await assert.rejects(r.s.keepHere({ id: m.id }), /can't be reached/);
  assert.equal(r.mac.bot("b3").lives?.state, "leaving", "its silence says nothing");
  startEngine(f);
  await until(() => r.s.moves().find((x) => x.id === m.id)?.step === "failed", 15_000, "it to be kept");
  assert.deepEqual([r.mac.awake(), r.srv.awake()], [["b1", "b2", "b3"], []]);
  assert.deepEqual(word, [[["b3"], "there"], [["b3"], "here"]], "the move and the keeping, both the person's word");
  assert.equal(calls(f).filter((c) => c === "move.adopt").length, 0, "and the server was given nothing");
  assert.deepEqual(r.violations, []);
});

test("A move the person asked to keep here while the server was away is kept after Liner Code was started again too, and goes on where they pressed Try again since", async (t) => {
  for (const again of [false, true]) {
    const f = fakeServerSsh();
    const r = await rig(f, { carryOn: 5 });
    t.after(() => (r.s.stop(), f.cleanup()));
    r.at.step = (step) => step === "adopt" && f.killEngine();
    const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
    assert.equal((await settled(r.s, m.id)).unanswered, true);
    await assert.rejects(r.s.keepHere({ id: m.id }), /can't be reached/);
    r.s.stop();
    r.at.step = undefined;
    const next = r.make();
    t.after(() => next.stop());
    next.start();
    if (again) assert.equal((await next.retryMove({ id: m.id })).step, "stuck");
    startEngine(f);
    await until(() => next.moves().find((x) => x.id === m.id)?.step === (again ? "done" : "failed"), 15_000, "it to be settled");
    assert.deepEqual([r.mac.awake(), r.srv.awake()], again ? [["b1", "b2"], ["b3"]] : [["b1", "b2", "b3"], []]);
    assert.deepEqual(r.violations, []);
  }
});

test("A move whose answer is lost each time is tried a few times by itself, then undone once the server says that it doesn't have the bots, and that is nobody's word", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f, { carryOn: 2 });
  t.after(() => (r.s.stop(), f.cleanup()));
  const word: unknown[] = [];
  r.s.byHand = (_ids, want) => void word.push(want);
  const rpc = r.s.rpcVia.bind(r.s);
  let sent = 0;
  let silent = true;
  // The line drops each time the bundle goes, and at first when the server is asked what it has.
  r.s.rpcVia = (id, method, params, ms) => (method === "move.holds" && silent ? Promise.reject(new Lost("harbor stopped answering.")) : method === "move.adopt" ? (sent++, dropAnswer(f.liner, "move.adopt", "before"), rpc(id, method, params, ms)) : rpc(id, method, params, ms));
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  await until(() => sent === 3, 10_000, "its own try and two more");
  await pings(f, 4);
  assert.deepEqual([sent, r.s.moves().find((x) => x.id === m.id)?.step, r.mac.awake()], [3, "stuck", ["b1", "b2"]], "silence decides nothing");
  silent = false;
  const end = await until(() => r.s.moves().find((x) => x.id === m.id && x.step === "failed"), 10_000, "it to be undone");
  assert.equal(end.error, "Kept on this Mac: harbor never took the bots.");
  assert.deepEqual([r.mac.awake(), r.srv.awake(), sent, word, end.undoing, end.keeping], [["b1", "b2", "b3"], [], 3, ["there"], undefined, undefined]);
  assert.deepEqual(r.violations, []);
});

test("Where the bots arrived there and what goes beside them never gets through, the server lets its copies go before they wake here", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f, { carryOn: 2 });
  t.after(() => (r.s.stop(), f.cleanup()));
  // As a bot with customers on Telegram goes (move-along.ts), its hand-over lost each time.
  const plan = r.mac.plan.bind(r.mac);
  Object.assign(r.mac, { plan: (p: { botId: string }) => ({ ...plan(p), stays: { telegram: ["Cy"] }, along: { telegram: [{ bot: "b3", name: "Cy", tg: 1 }] } }), carry: () => ({}) });
  const rpc = r.s.rpcVia.bind(r.s);
  r.s.rpcVia = (id, method, params, ms) => (method === "move.takes" ? Promise.resolve({ telegram: ["b3"] }) : method === "move.take" ? Promise.reject(new Lost("harbor stopped answering.")) : rpc(id, method, params, ms));
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, m.id)).at, "confirm");
  assert.equal(r.srv.bot("b3").lives?.state, "arriving");
  await until(() => r.s.moves().find((x) => x.id === m.id)?.step === "failed", 15_000, "it to be undone");
  assert.deepEqual([r.mac.awake(), r.srv.bot("b3")], [["b1", "b2", "b3"], undefined]);
  assert.deepEqual(calls(f).filter((c) => c === "move.live" || c === "move.letGo"), ["move.letGo"]);
  assert.deepEqual(r.violations, []);
});

test("A move back whose bundle never gets through is undone too, and the bot is awake on the server again, also where the first word of that is lost", async (t) => {
  let unheard = 0;
  const f = fakeServerSsh();
  const r = await rig(f, { carryOn: 2, serverBots: true });
  t.after(() => (r.s.stop(), f.cleanup()));
  const rpc = r.s.rpcVia.bind(r.s);
  r.s.rpcVia = (id, method, params, ms) => (method === "move.out" ? (dropAnswer(f.liner, "move.out", "after"), rpc(id, method, params, ms)) : method === "move.keep" && !unheard++ ? Promise.reject(new Lost("harbor stopped answering.")) : rpc(id, method, params, ms));
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "from" });
  await until(() => r.s.moves().find((x) => x.id === m.id)?.step === "failed", 15_000, "it to end");
  assert.deepEqual([r.mac.awake(), r.srv.awake()], [[], ["b1", "b2", "b3"]]);
  assert.deepEqual(r.violations, []);
});

test("A move nobody pressed that the server refused in words is undone as the server answers next, with why", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f, { carryOn: 5 });
  t.after(() => (r.s.stop(), f.cleanup()));
  r.s.tell(r.id);
  r.srv.failNext("adopt");
  const got = await r.s.bySelf({ botId: "b3", serverId: r.id, dir: "to" }, () => undefined);
  assert.ok("move" in got);
  const end = await until(() => r.s.moves().find((x) => x.id === got.move.id && x.step === "failed"), 15_000, "it to be undone");
  assert.equal(end.error, "harbor refused adopt.");
  assert.deepEqual([r.mac.awake(), r.srv.awake()], [["b1", "b2", "b3"], []]);
  assert.equal(calls(f).filter((c) => c === "move.adopt").length, 1);
});

test("A move taken back leaves no file with the bot's chats and memory here, and one left by an earlier Liner Code goes as the engine starts", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  const left = () => readdirSync(join(f.macLiner, "servers", "moves"));
  dropAnswer(f.liner, "move.adopt", "after");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, m.id)).at, "adopt");
  assert.deepEqual(left(), [`${m.id}.json`], "kept while the move can still go on");
  assert.equal((await r.s.takeBack({ id: m.id })).step, "forced");
  assert.deepEqual(left(), []);
  await until(() => r.srv.bot("b3").lives?.state === "gone", 10_000, "the server told to hold its copy");
  // Another that stuck, whose file is needed, beside what is over.
  dropAnswer(f.liner, "move.adopt", "before");
  const going = await r.s.move({ botId: "b1", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, going.id)).at, "adopt");
  r.s.stop();
  for (const name of [`${m.id}.json`, "mv_aaaaaaaaaaaa.json", `mv_bbbbbbbbbbbb.json.1.abcd.tmp`]) writeFileSync(join(f.macLiner, "servers", "moves", name), "{}");
  const next = r.make();
  t.after(() => next.stop());
  next.start();
  assert.deepEqual(left(), [`${going.id}.json`]);
  await until(() => next.list().links[r.id].state === "connected", 10_000, "the link");
  const done = await next.retryMove({ id: going.id });
  assert.equal(done.step, "done", done.error);
  assert.deepEqual(left(), []);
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
  assert.equal(kept.kept, true, "it is the person's own word");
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

for (const first of ["keepHere", "retryMove"] as const)
  test(`Keep it here and Try again at once never leave a bot awake on both computers: one of them settles the move and the other is refused (${first} first)`, async (t) => {
    const f = fakeServerSsh();
    const r = await rig(f);
    t.after(() => (r.s.stop(), f.cleanup()));
    dropAnswer(f.liner, "move.adopt", "before");
    const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
    assert.equal((await settled(r.s, m.id)).at, "adopt");
    const second = first === "keepHere" ? "retryMove" : "keepHere";
    const [a, b] = await Promise.allSettled([r.s[first]({ id: m.id }), r.s[second]({ id: m.id })]);
    assert.equal(a.status, "fulfilled", a.status === "rejected" ? String(a.reason) : "");
    assert.match(b.status === "rejected" ? String(b.reason) : "", /being settled already/);
    r.check("after both");
    assert.deepEqual(r.violations, []);
    assert.equal(r.mac.awake().includes("b3") !== r.srv.awake().includes("b3"), true, "awake on exactly one");
    assert.equal(r.s.moves().find((x) => x.id === m.id)?.step, first === "keepHere" ? "failed" : "done");
  });

test("A server put back from a backup is told to hold its old copy of a bot that lives on this Mac, and until it has, the list of servers says it runs there too", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f, { serverBots: true });
  t.after(() => (r.s.stop(), f.cleanup()));
  const backup = readFileSync(r.srv.file, "utf8");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "from" });
  assert.equal((await settled(r.s, m.id)).step, "done");
  const kept = () => r.s.list().servers.find((x) => x.id === r.id)?.twice;
  // An engine there from before it could be told.
  const rpc = r.s.rpcVia.bind(r.s);
  let deaf = true;
  r.s.rpcVia = (id, method, ...rest) => (deaf && method === "move.freeze" ? Promise.reject(new Error("No such method: move.freeze")) : rpc(id, method, ...rest));
  writeFileSync(r.srv.file, backup);
  assert.ok(r.srv.awake().includes("b3"), "its old copy is awake there again");
  assert.equal((await r.s.bots({ id: r.id })).some((b) => b.id === "b3"), false);
  assert.deepEqual(kept(), [{ id: "b3", kind: "old" }]);
  // Asked again by itself, with no window open.
  deaf = false;
  await until(() => !r.srv.awake().includes("b3"), 10_000, "the old copy to be held");
  assert.equal((await r.s.bots({ id: r.id })).some((b) => b.id === "b3"), false);
  assert.equal(kept(), undefined, "nothing left to say");
  assert.ok(r.mac.awake().includes("b3"));
});

test("A copy on a server with a higher number than this Mac's is said and never held by itself, and a move that holds nothing there marks nothing gone", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  const there = r.srv.read();
  there.bots.b3 = { ...r.mac.read().bots.b3, epoch: 9 };
  r.srv.write(there);
  await r.s.bots({ id: r.id });
  assert.deepEqual(r.s.list().servers[0].twice, [{ id: "b3", kind: "newer" }]);
  assert.ok(r.srv.awake().includes("b3"));
  assert.throws(() => r.srv.gone({ moveId: "mv_none" }), /Nothing is held here/);
});

test("A name another bot on the server has is found before anything is held, on the way there as on the way back", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  const there = r.srv.read();
  there.bots.x9 = { ...r.mac.read().bots.b3, id: "x9", name: "cy" };
  r.srv.write(there);
  const plan = await r.s.planMove({ botId: "b3", serverId: r.id, dir: "to" });
  assert.equal(plan.can, false);
  assert.equal(plan.why, "You have a bot called cy on harbor already. Rename one of them first, then move.");
  await assert.rejects(r.s.move({ botId: "b3", serverId: r.id, dir: "to" }), /called cy on harbor already/);
  assert.ok(r.mac.awake().includes("b3"));
});

/** The server gone for good: no ssh reaches it and no engine runs there. */
async function dead(f: FakeServer, s: Servers, id: string) {
  f.set({ fail: "unreachable" });
  f.killEngine();
  await until(() => !s.connected(id), 10_000, "the tunnel to be gone");
}
const added = async (s: Servers, target: string) => {
  const { runId } = s.add({ target });
  const run = await until(() => ((r: ServerRun) => (r.serverId || r.problem ? r : undefined))(s.run({ runId })), 30_000, "the run");
  assert.ok(run.serverId, run.problem?.message);
  return run.serverId;
};

test("Keep it here whose answer is lost is finished by Try again, the bot is awake on the server alone, and it can move again", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f, { serverBots: true });
  t.after(() => (r.s.stop(), f.cleanup()));
  r.mac.failNext("adopt");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "from" });
  assert.equal((await settled(r.s, m.id)).at, "adopt");
  dropAnswer(f.liner, "move.keep", "after");
  await assert.rejects(r.s.keepHere({ id: m.id }), /can't be reached to wake the bots again/);
  const kept = r.s.moves().find((x) => x.id === m.id)!;
  assert.deepEqual([kept.step, kept.at, kept.keeping, kept.unanswered], ["stuck", "adopt", true, true], "saved, so whatever comes next finishes it");
  await until(() => r.s.connected(r.id), 10_000, "the server to answer again");
  const done = await r.s.retryMove({ id: m.id });
  assert.equal(done.step, "failed");
  assert.match(done.error ?? "", /^Kept on harbor/);
  assert.deepEqual([r.mac.awake(), r.srv.awake().includes("b3")], [[], true]);
  const again = await r.s.move({ botId: "b3", serverId: r.id, dir: "from" });
  assert.equal((await settled(r.s, again.id)).step, "done");
  assert.deepEqual(r.violations, []);
});

test("Keep it here whose answer is lost is finished by a restart of this engine", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f, { serverBots: true });
  r.mac.failNext("adopt");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "from" });
  await settled(r.s, m.id);
  dropAnswer(f.liner, "move.keep", "after");
  await assert.rejects(r.s.keepHere({ id: m.id }));
  r.s.stop();
  const s = r.make();
  t.after(() => (s.stop(), f.cleanup()));
  s.start();
  await until(() => s.moves().find((x) => x.id === m.id)?.step === "failed", 15_000, "the move to end as kept");
  assert.deepEqual([r.mac.awake(), r.srv.awake().includes("b3")], [[], true]);
});

test("A move whose source holds nothing for it any more ends as kept where the source runs the bot, and wakes the only copy where it doesn't have it", async () => {
  for (const has of [true, false]) {
    const f = fakeServerSsh();
    const r = await rig(f, { serverBots: true });
    try {
      const backup = r.srv.read();
      dropAnswer(f.liner, "move.gone", "before");
      const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "from" });
      assert.equal((await settled(r.s, m.id)).at, "confirm");
      // The server is put back from before the move, or set up afresh.
      r.srv.write(has ? backup : { bots: {}, adopted: {} });
      await until(() => r.s.connected(r.id), 10_000, "the server to answer again");
      const end = await r.s.retryMove({ id: m.id });
      r.check("after Try again");
      assert.deepEqual(r.violations, []);
      if (has) {
        assert.equal(end.step, "failed");
        assert.equal(end.error, "Kept on harbor.");
        assert.equal(r.mac.bot("b3"), undefined, "the copy that never woke is let go");
        assert.ok(r.srv.awake().includes("b3"));
      } else {
        assert.equal(end.step, "done");
        assert.deepEqual(r.mac.awake(), ["b3"]);
      }
    } finally {
      r.s.stop();
      f.cleanup();
    }
  }
});

test("A dead server is forgotten anyway once each bot has its pick: woken here with a higher number or deleted, and nothing stands in the way", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  const m = await r.s.move({ botId: "b1", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, m.id)).step, "done");
  await assert.rejects(async () => r.s.forget({ id: r.id, anyway: true, bots: { b1: "here", b2: "here" } }), /harbor answers/, "not while it answers");
  // And one stuck on its way there.
  dropAnswer(f.liner, "move.adopt", "after");
  const stuck = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, stuck.id)).step, "stuck");
  await dead(f, r.s, r.id);
  await assert.rejects(async () => r.s.forget({ id: r.id, anyway: true, bots: { b1: "here" } }), /Say first what becomes of Bo, Cy|Say first what becomes of Cy, Bo/);
  assert.deepEqual(r.mac.awake(), [], "nothing done before every pick is in");
  await r.s.forget({ id: r.id, anyway: true, bots: { b1: "here", b2: "delete", b3: "here" } });
  assert.deepEqual(r.mac.awake(), ["b1", "b3"]);
  assert.equal(r.mac.bot("b2"), undefined);
  assert.ok((r.mac.bot("b1").epoch ?? 0) > (r.srv.bot("b1").epoch ?? 0), "above the copy there");
  assert.deepEqual([r.s.list().servers.length, r.s.moves().find((x) => x.id === stuck.id)?.step], [0, "forced"]);

  // It lives after all and is added anew: its copies are old ones, held, but for the one deleted here, which is a bot of that server's.
  f.set({ fail: undefined });
  startEngine(f);
  const id = await added(r.s, "harbor");
  assert.notEqual(id, r.id);
  await until(async () => (await r.s.bots({ id })) && !r.srv.awake().includes("b1"), 10_000, "the old copies to be held");
  assert.deepEqual([r.srv.awake(), r.mac.awake()], [["b2"], ["b1", "b3"]]);
});

test("Forget it anyway takes a stuck move back and a take-back the server never heard of with it, and wakes what this Mac was given of a bot made there", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f, { serverBots: true });
  t.after(() => (r.s.stop(), f.cleanup()));
  r.mac.failNext("adopt");
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "from" });
  assert.equal((await settled(r.s, m.id)).at, "adopt");
  r.mac.failNext("adopt");
  const b = await r.s.move({ botId: "b1", serverId: r.id, dir: "from" });
  assert.equal((await settled(r.s, b.id)).at, "adopt");
  await dead(f, r.s, r.id);
  assert.equal((await r.s.takeBack({ id: b.id })).step, "forced");
  assert.throws(() => r.s.forget({ id: r.id }), /under way|still has to hear/, "the usual way is refused");
  await assert.rejects(async () => r.s.forget({ id: r.id, anyway: true }), /Say first what becomes of Cy/);
  await r.s.forget({ id: r.id, anyway: true, bots: { b3: "here" } });
  assert.deepEqual(r.mac.awake(), ["b1", "b2", "b3"]);
  assert.equal(r.s.list().servers.length, 0);
});

test("The same server added under a new address keeps its one entry, and its bots can come back from it", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, m.id)).step, "done");
  assert.equal(await added(r.s, "me@10.0.0.9"), r.id, "known by its key");
  assert.deepEqual(r.s.list().servers.map((x) => [x.id, x.name, x.target]), [[r.id, "harbor", "me@10.0.0.9"]]);
  await until(() => r.s.connected(r.id), 10_000, "the tunnel at the new address");
  const back = await r.s.move({ botId: "b3", serverId: r.id, dir: "from" });
  assert.equal((await settled(r.s, back.id)).step, "done");
  assert.ok(r.mac.awake().includes("b3"));
});

for (const use of ["there", "here"] as const)
  test(`A bot with a newer copy on a server doesn't move there, and your pick leaves one awake (${use})`, async (t) => {
    const f = fakeServerSsh();
    const r = await rig(f);
    t.after(() => (r.s.stop(), f.cleanup()));
    r.srv.write({ bots: { b3: { id: "b3", name: "Cy", epoch: 9e15 } }, adopted: {} });
    const plan = await r.s.planMove({ botId: "b3", serverId: r.id, dir: "to" });
    assert.equal(plan.can, false);
    assert.match(plan.why ?? "", /A newer copy of Cy runs on harbor\. Open Cy's chat to pick/);
    assert.ok(r.mac.awake().includes("b3") && r.srv.awake().includes("b3"), "both, until you pick");
    await r.s.settle({ id: r.id, botId: "b3", use });
    assert.deepEqual([r.mac.awake().includes("b3"), r.srv.awake().includes("b3")], use === "here" ? [true, false] : [false, true]);
    assert.equal(r.s.list().servers[0].twice, undefined);
    if (use === "there") await assert.rejects(r.s.settle({ id: r.id, botId: "b3", use }), /doesn't live on this Mac/);
    // And it still moves, the way it now can.
    const m = await r.s.move({ botId: "b3", serverId: r.id, dir: use === "there" ? "from" : "to" });
    assert.equal((await settled(r.s, m.id)).step, "done");
  });

test("The copy here of a bot its server doesn't have any more wakes on your press, and not while that server runs it", async (t) => {
  const f = fakeServerSsh();
  const r = await rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  const m = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, m.id)).step, "done");
  await assert.rejects(r.s.wakeHere({ botId: "b3" }), /Cy lives on harbor/);
  r.srv.write({ bots: {}, adopted: {} });
  await r.s.wakeHere({ botId: "b3" });
  assert.ok(r.mac.awake().includes("b3"));
  await assert.rejects(r.s.wakeHere({ botId: "b3" }), /no copy of that bot here to wake/, "once");
});
