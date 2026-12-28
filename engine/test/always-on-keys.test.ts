/*
  The keys a bot takes along as it goes by itself to a computer that stays on (engine/src/servers.ts bySelf): kept there from then on, so it
  still thinks after that computer started again with this Mac off, unless the person said that they aren't to be. Against the stand-in
  server that takes keys (cloud-bots-fake.ts). What a kept key is on the server is cloud-bots.test.ts.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BotServer, Endpoint, ServerMayUse, ServerModels, ServerRun } from "../../contracts/src/index.ts";
import { Servers } from "../src/servers.ts";
import { modelsPackage } from "./cloud-bots-fake.ts";
import { fakeServerSsh, Owner, until } from "./servers-fake.ts";

const FIRE: Endpoint = { id: "api-fire", label: "Fireworks", url: "https://api.fire.invalid/v1", protocol: "chat", models: ["glm-5p4"] };
const TIDE: Endpoint = { id: "api-tide", label: "Tide", url: "https://tide.invalid/v1", protocol: "chat", models: ["tide-1"] };
const BOTS = [
  { id: "b1", name: "Ada", agent: "@opencode.api-fire:glm-5p4" },
  { id: "b2", name: "Bo", agent: "@opencode.api-tide:tide-1" },
  { id: "b3", name: "Cy", agent: "@claude:sonnet" },
  { id: "b4", name: "Di", agent: "@opencode.api-tide:tide-1" },
  { id: "b5", name: "Ed", agent: "@opencode.api-tide:tide-1" },
];

async function rig(t: TestContext) {
  const f = fakeServerSsh();
  const owner = new Owner(join(f.root, "mac-owner.json"), "this Mac", BOTS);
  const computer: { now?: { id: string; target: string } & ServerMayUse } = {};
  const may = {
    of: (target: string) => (computer.now?.target === target ? computer.now : undefined),
    set: (_id: string, p: Partial<ServerMayUse>) => void Object.assign(computer.now!, p),
    gives: (m: ServerMayUse): ServerModels => ({ endpoints: [FIRE, TIDE].filter((e) => m.endpoints.includes(e.id)), keys: Object.fromEntries(m.endpoints.map((id) => [`endpoint.${id}`, `not-a-${"key"}`])), opencodeGo: false, keepKeys: m.keepKeys }),
    endpoints: () => [FIRE, TIDE],
    go: () => false,
  };
  const move = Object.assign(owner, { uses: (p: { ids: string[] }) => p.ids.map((id) => ({ id, agent: owner.bot(id).agent!, also: [] })) });
  const make = () => new Servers({ home: f.macLiner, env: f.env, move, may, ownEpoch: (id) => ((b) => (b && !b.lives ? (b.epoch ?? 0) : undefined))(owner.bot(id)), emit: () => {}, log: () => {}, zone: "UTC", package: async () => modelsPackage(f.root, "0.0.1"), retryMs: { first: 100, max: 400 }, waits: { rpcMs: 4000, upMs: 15_000, pollMs: 50, pingMs: 200 } });
  let s = make();
  t.after(() => (s.stop(), f.cleanup()));
  const { runId } = s.add({ target: "harbor", told: true });
  const run = await until(() => ((r: ServerRun) => (r.serverId || r.problem ? r : undefined))(s.run({ runId })), 60_000, "the run");
  assert.ok(run.serverId, run.problem?.message);
  const id = run.serverId;
  await s.facts({ id });
  const given = () => (existsSync(join(f.liner, "given.jsonl")) ? (readFileSync(join(f.liner, "given.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) as ServerModels[]) : []);
  /** One that goes by itself, to its end. */
  const goes = async (botId: string) => {
    const got = await s.bySelf({ botId, serverId: id, dir: "to" }, () => undefined);
    assert.ok("move" in got);
    const m = await until(() => s.moves().find((x) => x.id === got.move.id && ["done", "failed", "stuck"].includes(x.step)), 30_000, "the move to end");
    assert.equal(m.step, "done", m.error);
  };
  return {
    id, given, goes, computer,
    get s() { return s; },
    server: () => s.list().servers[0],
    /** What the server says it has, whoever gave it. */
    elses: (models: unknown[]) => writeFileSync(join(f.liner, "says.json"), JSON.stringify(models)),
    /** The server takes no other keys than it has until what this gives is called, as one that is slow to answer. */
    holds: () => {
      const file = join(f.liner, "holds");
      writeFileSync(file, "");
      return () => rmSync(file, { force: true });
    },
    /** This Mac's list as an earlier Liner Code left it, read as the engine starts. */
    before: async (change: (x: BotServer) => void) => {
      s.stop();
      const file = join(f.macLiner, "servers.json");
      const j = JSON.parse(readFileSync(file, "utf8")) as { servers: BotServer[] };
      change(j.servers[0]);
      writeFileSync(file, JSON.stringify(j));
      s = make();
      s.start();
      await until(() => s.connected(id), 15_000, "the server to answer");
    },
  };
}

test("The first keys that go along with a bot by itself are kept there, and one that takes none switches nothing on", { timeout: 120_000 }, async (t) => {
  const r = await rig(t);
  await r.goes("b3");
  assert.deepEqual([r.server().mayUse, r.given()], [undefined, []]);
  await r.goes("b1");
  assert.deepEqual(r.server().mayUse, { endpoints: ["api-fire"], opencodeGo: false, keepKeys: true });
  assert.ok(r.given().every((g) => g.keepKeys), "it was never given one that wasn't to be kept");
});

test("Where the person switched Keep keys off, before any key was there or after, a bot that goes by itself takes its key along and it isn't kept", { timeout: 120_000 }, async (t) => {
  const r = await rig(t);
  r.s.mayUse({ id: r.id, keepKeys: false });
  await r.goes("b1");
  assert.deepEqual(r.server().mayUse, { endpoints: ["api-fire"], opencodeGo: false, keepKeys: false });
  r.s.mayUse({ id: r.id, keepKeys: true });
  r.s.mayUse({ id: r.id, keepKeys: false });
  await r.goes("b2");
  assert.deepEqual(r.server().mayUse, { endpoints: ["api-fire", "api-tide"], opencodeGo: false, keepKeys: false });
});

test("A move by hand keeps no key by itself, as before, and is no word against it: the next bot that goes by itself with a key has them kept", { timeout: 120_000 }, async (t) => {
  const r = await rig(t);
  const m = await r.s.move({ botId: "b1", serverId: r.id, dir: "to" });
  await until(() => r.s.moves().find((x) => x.id === m.id)?.step === "done", 30_000, "the move to end");
  assert.deepEqual(r.server().mayUse, { endpoints: ["api-fire"], opencodeGo: false, keepKeys: false });
  await r.goes("b2");
  assert.deepEqual(r.server().mayUse, { endpoints: ["api-fire", "api-tide"], opencodeGo: false, keepKeys: true });
});

test("A bot that goes by itself on a key that is there already, by a move by hand, has it kept too, unless the person said no", { timeout: 120_000 }, async (t) => {
  for (const said of [undefined, false]) {
    const r = await rig(t);
    const m = await r.s.move({ botId: "b2", serverId: r.id, dir: "to" });
    await until(() => r.s.moves().find((x) => x.id === m.id)?.step === "done", 30_000, "the move to end");
    if (said === false) r.s.mayUse({ id: r.id, keepKeys: said });
    // One on no key at all says nothing of keys.
    await r.goes("b3");
    assert.equal(r.server().mayUse!.keepKeys, false);
    await r.goes("b4");
    assert.deepEqual(r.server().mayUse, { endpoints: ["api-tide"], opencodeGo: false, keepKeys: said === undefined });
    await until(() => r.given().at(-1)?.keepKeys === (said === undefined), 5000, "the server to be told");
  }
});

test("On a server from before it was written down who switched it off, a switch that is off counts as the person's", { timeout: 120_000 }, async (t) => {
  const r = await rig(t);
  await r.before((x) => void Object.assign(x, { mayUse: { endpoints: ["api-fire"], opencodeGo: false, keepKeys: false } }));
  await r.goes("b2");
  assert.deepEqual(r.server().mayUse, { endpoints: ["api-fire", "api-tide"], opencodeGo: false, keepKeys: false });
});

test("On a computer for sessions too, one whose person doesn't have keys kept is left so, and one that only took that over from the server's own switches isn't", { timeout: 120_000 }, async (t) => {
  const r = await rig(t);
  const m = await r.s.move({ botId: "b1", serverId: r.id, dir: "to" });
  await until(() => r.s.moves().find((x) => x.id === m.id)?.step === "done", 30_000, "the move to end");
  r.computer.now = { id: "cmp_1", target: "harbor", endpoints: [], opencodeGo: false, keepKeys: true };
  r.s.given();
  await until(() => r.server().mayUse === undefined, 5000, "one set of switches");
  assert.equal(r.computer.now.keepKeys, false, "as it was for its bots");
  await r.goes("b2");
  assert.deepEqual([r.computer.now.endpoints, r.computer.now.keepKeys], [["api-fire", "api-tide"], true]);
  // Switched off on that computer's own page since.
  r.s.given();
  await until(() => r.server().keepChosen === undefined, 5000, "it to be seen on");
  Object.assign(r.computer.now, { keepKeys: false, endpoints: ["api-fire"] });
  r.s.given();
  await r.goes("b4");
  assert.deepEqual([r.computer.now.endpoints, r.computer.now.keepKeys], [["api-fire", "api-tide"], false]);
});

test("A key of this Mac's that was just switched off isn't taken for another Mac's while the server still has to hear of it, so a bot that needs it goes", { timeout: 120_000 }, async (t) => {
  const r = await rig(t);
  await r.goes("b1");
  await r.goes("b2");
  const hears = r.holds();
  r.s.mayUse({ id: r.id, endpoints: ["api-fire"] });
  const got = await r.s.bySelf({ botId: "b4", serverId: r.id, dir: "to" }, (plan) => plan.why).finally(hears);
  assert.ok("move" in got, "no" in got ? got.no : undefined);
  const m = await until(() => r.s.moves().find((x) => x.id === got.move.id && ["done", "failed", "stuck"].includes(x.step)), 30_000, "the move to end");
  assert.equal(m.step, "done", m.error);
  assert.deepEqual(r.server().mayUse!.endpoints, ["api-fire", "api-tide"]);
  // One that this Mac never gave is another's as before.
  await until(() => r.given().at(-1)?.endpoints.length === 2, 5000, "the server to be told");
  r.s.mayUse({ id: r.id, endpoints: ["api-fire"] });
  await until(() => r.given().at(-1)?.endpoints.length === 1, 5000, "the server to be told");
  await r.s.facts({ id: r.id });
  r.elses([{ id: "api-fire", kind: "endpoint", label: "Fireworks", models: [] }, { id: "api-else", kind: "endpoint", label: "Elsewhere", models: [] }]);
  await assert.rejects(r.goes("b5"), /Another Mac's bots on harbor/);
});
