/*
  What a server's bots may use of this Mac's API endpoints and OpenCode Go, the Mac's half (servers.ts): nothing until it is switched on,
  one set of switches with the computer for sessions on the same machine, given through the tunnel as it comes up and as anything of it
  changes and never otherwise, taken away with Forget, and a move that says which key goes along and switches it on. The server is a
  stand-in engine (cloud-bots-fake.ts) behind a stand-in ssh; the keys are made up. Run with `node --test engine/test/cloud-bots-mac.test.ts`.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Endpoint, MoveState, ServerMayUse, ServerModels, ServerRun } from "../../contracts/src/index.ts";
import { cleanFacts, needOf, Servers } from "../src/servers.ts";
import { modelsPackage } from "./cloud-bots-fake.ts";
import { fakeServerSsh, Owner, until, type FakeServer } from "./servers-fake.ts";

const FIRE: Endpoint = { id: "api-fire", label: "Fireworks", url: "https://api.fire.invalid/v1", protocol: "chat", models: ["glm-5p4"] };
const TIDE: Endpoint = { id: "api-tide", label: "Tide", url: "https://tide.invalid/v1", protocol: "chat", models: ["tide-1"] };
/** A model of this Mac's own. */
const LM: Endpoint = { id: "api-lm", label: "LM Studio", url: "http://localhost:1234/v1", protocol: "chat", models: ["qwen"] };
const FIRE_KEY = "fw-real-key-1234567890";
const GO_REAL = "go-real-key-1234567890";
const BOTS = [
  { id: "b1", name: "Ada", agent: "@opencode.api-fire:glm-5p4" },
  { id: "b2", name: "Bo", agent: "@opencode:opencode-go/glm-5.4" },
  { id: "b3", name: "Cy", agent: "@claude:sonnet" },
];

/** This Mac as the servers see it: its endpoints, their keys, and maybe a computer for sessions on the same machine. */
class Mac {
  endpoints: Endpoint[] = [FIRE, TIDE];
  keys: Record<string, string> = { "endpoint.api-fire": FIRE_KEY };
  go: string | undefined = GO_REAL;
  computer?: { id: string; target: string } & ServerMayUse;
  readonly may = {
    of: (target: string) => (this.computer?.target === target ? this.computer : undefined),
    set: (_id: string, p: Partial<ServerMayUse>) => void Object.assign(this.computer!, p),
    gives: (m: ServerMayUse): ServerModels => ({
      endpoints: this.endpoints.filter((e) => m.endpoints.includes(e.id)),
      keys: { ...Object.fromEntries(Object.entries(this.keys).filter(([k]) => m.endpoints.includes(k.slice("endpoint.".length)))), ...(m.opencodeGo && this.go ? { "opencode-go": this.go } : {}) },
      opencodeGo: m.opencodeGo && Boolean(this.go),
      keepKeys: m.keepKeys,
    }),
    endpoints: () => this.endpoints,
    go: () => Boolean(this.go),
  };
}

async function rig(t: TestContext, o: { old?: boolean; also?: Record<string, string[]>; fetchMs?: number; before?: (mac: Mac) => void } = {}) {
  const f = fakeServerSsh();
  const mac = new Mac();
  o.before?.(mac);
  const owner = new Owner(join(f.root, "mac-owner.json"), "this Mac", BOTS);
  const logs: string[] = [];
  const steps: { id: string; step: string }[] = [];
  const move = Object.assign(owner, { uses: (p: { ids: string[] }) => p.ids.map((id) => ({ id, agent: owner.bot(id).agent!, also: o.also?.[id] ?? [] })) });
  const s = new Servers({ home: f.macLiner, env: f.env, move, may: mac.may, ownEpoch: (id) => ((b) => (b && !b.lives ? (b.epoch ?? 0) : undefined))(owner.bot(id)), emit: (e) => void (e.type === "server.move" && steps.push({ id: e.move.id, step: e.move.step })), log: (l) => logs.push(l), zone: "UTC", package: async () => modelsPackage(f.root, "0.0.1"), retryMs: { first: 100, max: 400 }, waits: { rpcMs: 4000, upMs: 15_000, idleMs: 20_000, pollMs: 60, pingMs: 200, carryOn: 0, fetchMs: o.fetchMs ?? 6000 } });
  t.after(() => (s.stop(), f.cleanup()));
  const { runId } = s.add({ target: "harbor" });
  const run = await until(() => ((r: ServerRun) => (r.serverId || r.problem ? r : undefined))(s.run({ runId })), 60_000, "the run");
  assert.ok(run.serverId, run.problem?.message);
  if (o.old) writeFileSync(join(f.liner, "old"), "");
  await s.facts({ id: run.serverId });
  const given = () => (existsSync(join(f.liner, "given.jsonl")) ? (readFileSync(join(f.liner, "given.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) as ServerModels[]) : []);
  const server = () => s.list().servers[0];
  return { f, mac, s, id: run.serverId, given, server, logs, owner, steps };
}
const pings = (ms = 700) => new Promise((r) => setTimeout(r, ms));
const settled = (s: Servers, id: string) => until(() => s.moves().find((m) => m.id === id && (m.step === "done" || m.step === "failed" || m.step === "stuck")), 30_000, "the move to settle") as Promise<MoveState>;
const startEngine = (f: FakeServer) => {
  const log = openSync(join(f.liner, "engine.log"), "a");
  const c = spawn(process.execPath, [join(f.liner, "app", "current", "engine", "src", "main.ts")], { env: { HOME: f.remoteHome, LINER_HOME: f.liner, LINER_SERVER: "1", PATH: process.env.PATH }, detached: true, stdio: ["ignore", log, log] });
  writeFileSync(join(f.liner, "run", "engine.pid"), String(c.pid));
  c.unref();
};

test("A server is given nothing until something is switched on for it, then exactly that with its key alone, once, and nothing again until it changes", { timeout: 120_000 }, async (t) => {
  const r = await rig(t);
  await pings();
  assert.deepEqual(r.given(), [], "nothing of the person's goes by itself");
  assert.equal(r.server().mayUse, undefined);
  r.s.mayUse({ id: r.id, endpoints: ["api-fire"] });
  await until(() => r.given().length === 1, 5000, "what was switched on");
  assert.deepEqual(r.given()[0], { endpoints: [FIRE], keys: { "endpoint.api-fire": FIRE_KEY }, opencodeGo: false, keepKeys: false });
  await until(() => r.server().facts?.models?.length === 1, 5000, "the server's word on it");
  assert.deepEqual(r.server().facts!.models!.map((m) => [m.id, m.why]), [["api-fire", undefined]]);
  await pings();
  assert.equal(r.given().length, 1, "sent once, however often the server is asked how it is");
  // A key replaced on this Mac, Go switched on, and an endpoint taken out of Settings.
  r.mac.keys["endpoint.api-fire"] = "fw-new-key-0987654321";
  r.s.given();
  await until(() => r.given().length === 2, 5000, "the new key");
  assert.equal(r.given()[1].keys["endpoint.api-fire"], "fw-new-key-0987654321");
  r.s.mayUse({ id: r.id, opencodeGo: true, keepKeys: true });
  await until(() => r.given().at(-1)?.opencodeGo === true, 5000, "Go");
  assert.deepEqual([r.given().at(-1)!.keys["opencode-go"], r.given().at(-1)!.keepKeys], [GO_REAL, true]);
  r.s.mayUse({ id: r.id, endpoints: [], opencodeGo: false });
  await until(() => r.given().at(-1)?.endpoints.length === 0, 5000, "all of it off");
  assert.deepEqual(r.given().at(-1), { endpoints: [], keys: {}, opencodeGo: false, keepKeys: true });
  // Neither the list kept on this Mac nor its log ever has a key.
  const kept = readFileSync(join(r.f.macLiner, "servers.json"), "utf8") + r.logs.join("\n");
  for (const k of [FIRE_KEY, GO_REAL, "fw-new-key-0987654321"]) assert.ok(!kept.includes(k));
});

test("What can't be given is refused in words: an endpoint that isn't in Settings, and Go with no key on this Mac", { timeout: 120_000 }, async (t) => {
  const r = await rig(t, { before: (m) => (m.go = undefined) });
  assert.throws(() => r.s.mayUse({ id: r.id, endpoints: ["api-gone"] }), /There's no endpoint api-gone in Settings/);
  assert.throws(() => r.s.mayUse({ id: r.id, opencodeGo: true }), /There's no OpenCode Go key to give it/);
  assert.throws(() => r.s.mayUse({ id: r.id, endpoints: "api-fire" }), /list of endpoint ids/);
  assert.equal(r.server().mayUse, undefined, "and nothing is switched");
});

test("A server whose engine started again without its keys is given them again behind the same tunnel, and one that comes back after a while as its tunnel comes up", { timeout: 120_000 }, async (t) => {
  const r = await rig(t);
  r.s.mayUse({ id: r.id, endpoints: ["api-fire"] });
  await until(() => r.given().length === 1, 5000, "the first time");
  r.f.killEngine();
  startEngine(r.f);
  await until(() => r.given().length === 2, 15_000, "again, as the engine there says it has none");
  await pings();
  assert.equal(r.given().length, 2);
  // Switched while it can't be reached: it waits, and goes as it answers.
  r.f.killEngine();
  await until(() => r.s.list().links[r.id].state !== "connected", 15_000, "the line down");
  r.s.mayUse({ id: r.id, endpoints: ["api-fire", "api-tide"] });
  await pings();
  assert.equal(r.given().length, 2);
  startEngine(r.f);
  await until(() => r.given().at(-1)?.endpoints.length === 2, 15_000, "what was switched meanwhile");
});

test("A server on an older Liner Code isn't sent any key, and a bot that needs one is told to have it updated first", { timeout: 120_000 }, async (t) => {
  const r = await rig(t, { old: true });
  r.s.mayUse({ id: r.id, endpoints: ["api-fire"] });
  await pings();
  assert.deepEqual(r.given(), []);
  const plan = await r.s.planMove({ botId: "b1", serverId: r.id, dir: "to" });
  assert.equal(plan.can, false);
  assert.equal(plan.why, "Ada thinks with Fireworks, which the Liner Code on harbor is too old for. Update it in Where bots live first, then move Ada.");
  assert.equal(plan.gives, undefined);
  assert.equal((await r.s.planMove({ botId: "b3", serverId: r.id, dir: "to" })).can, true, "one on Claude Code moves as before");
});

test("A machine that runs sessions too has one set of switches: its bots go by its computer's, what they had alone joins it, and stays theirs once that computer is forgotten", { timeout: 120_000 }, async (t) => {
  const r = await rig(t);
  r.s.mayUse({ id: r.id, endpoints: ["api-fire"], opencodeGo: true });
  await until(() => r.given().at(-1)?.opencodeGo === true, 5000, "its own switches");
  r.mac.computer = { id: "cmp_1", target: "harbor", endpoints: ["api-tide"], opencodeGo: false, keepKeys: true };
  r.s.given();
  await until(() => r.server().mayUse === undefined, 5000, "one set");
  assert.deepEqual({ endpoints: r.mac.computer.endpoints, go: r.mac.computer.opencodeGo, keep: r.mac.computer.keepKeys }, { endpoints: ["api-tide", "api-fire"], go: true, keep: false }, "nothing its bots had is lost, and keys that weren't to be kept there aren't");
  // The server's page and the computer's are the same switches.
  r.s.mayUse({ id: r.id, endpoints: ["api-fire"] });
  assert.deepEqual(r.mac.computer.endpoints, ["api-fire"]);
  assert.equal(r.server().mayUse, undefined);
  await until(() => r.given().at(-1)?.endpoints.map((e) => e.id).join() === "api-fire", 5000, "what the computer may use");
  delete r.mac.computer;
  r.s.given();
  await until(() => r.server().mayUse !== undefined, 5000, "its own again");
  assert.deepEqual(r.server().mayUse, { endpoints: ["api-fire"], opencodeGo: true, keepKeys: false });
  // A computer that adds nothing to what sessions had keeps its own word on keeping keys.
  r.mac.computer = { id: "cmp_2", target: "harbor", endpoints: ["api-fire", "api-tide"], opencodeGo: true, keepKeys: true };
  r.s.given();
  await until(() => r.server().mayUse === undefined, 5000, "one set again");
  assert.equal(r.mac.computer.keepKeys, true);
});

test("Forgetting a server takes back what its bots could use before anything here lets go of it", { timeout: 120_000 }, async (t) => {
  const r = await rig(t);
  r.s.mayUse({ id: r.id, endpoints: ["api-fire"], keepKeys: true });
  await until(() => r.server().facts?.models?.length === 1, 5000, "given");
  await r.s.forget({ id: r.id });
  assert.deepEqual(r.given().at(-1), { endpoints: [], keys: {}, opencodeGo: false, keepKeys: false });
  assert.deepEqual(r.s.list().servers, []);
});

test("A move says which keys go with the bot, its backup's too, and the press switches them on there before anything of it leaves", { timeout: 120_000 }, async (t) => {
  const r = await rig(t, { also: { b1: ["@opencode:opencode-go/glm-5.4", "@claude:sonnet", "@opencode.api-gone:x"] } });
  const plan = await r.s.planMove({ botId: "b1", serverId: r.id, dir: "to" });
  assert.equal(plan.can, true, plan.why);
  assert.deepEqual(plan.gives, ["Fireworks", "OpenCode Go"]);
  assert.deepEqual(r.given(), [], "looking gives nothing");
  // OpenCode is still fetched there: the bot stays awake here until it can think there.
  writeFileSync(join(r.f.liner, "why.json"), JSON.stringify({ "api-fire": "fetching" }));
  const m = await r.s.move({ botId: "b1", serverId: r.id, dir: "to" });
  assert.deepEqual(r.server().mayUse, { endpoints: ["api-fire"], opencodeGo: true, keepKeys: false });
  await until(() => r.given().length > 0, 5000, "its keys");
  await pings();
  assert.equal(r.s.moves()[0].step, "prepare");
  assert.equal(r.owner.bot("b1").lives, undefined);
  rmSync(join(r.f.liner, "why.json"));
  const done = await settled(r.s, m.id);
  assert.equal(done.step, "done", done.error);
  // On already, a second one says nothing of keys.
  const second = await r.s.planMove({ botId: "b2", serverId: r.id, dir: "to" });
  assert.deepEqual([second.can, second.gives], [true, undefined]);
});

test("A move whose server can't run the bot's model gives up in words, with the bot awake here as before", { timeout: 120_000 }, async (t) => {
  const r = await rig(t, { fetchMs: 400 });
  writeFileSync(join(r.f.liner, "why.json"), JSON.stringify({ "api-fire": "fetching", "opencode-go": "failed" }));
  const late = await settled(r.s, (await r.s.move({ botId: "b1", serverId: r.id, dir: "to" })).id);
  assert.deepEqual([late.step, late.error], ["failed", "harbor is still getting Fireworks ready, so nothing moved. Try again in a few minutes."]);
  const no = await settled(r.s, (await r.s.move({ botId: "b2", serverId: r.id, dir: "to" })).id);
  assert.deepEqual([no.step, no.error], ["failed", "OpenCode Go can't run on harbor: OpenCode 2.4.3 couldn't be fetched: no way out. Nothing moved."]);
  assert.deepEqual(r.owner.awake(), ["b1", "b2", "b3"]);
  assert.match((await r.s.planMove({ botId: "b2", serverId: r.id, dir: "to" })).why ?? "", /OpenCode Go can't run on harbor/, "and the next look says it before the press");
});

test("What couldn't run on a server is tried there once more as a bot needs it, in the pop-up and as the move waits", { timeout: 120_000 }, async (t) => {
  const r = await rig(t);
  r.s.mayUse({ id: r.id, opencodeGo: true });
  await until(() => r.server().facts?.models?.length === 1, 5000, "Go given");
  writeFileSync(join(r.f.liner, "why.json"), JSON.stringify({ "opencode-go": "failed" }));
  writeFileSync(join(r.f.liner, "heals"), "");
  const plan = await r.s.planMove({ botId: "b2", serverId: r.id, dir: "to" });
  assert.equal(plan.can, true, plan.why);
  assert.equal(r.given().length, 2, "given again, once");
  // It fails after the press: tried again there too, and the bot goes.
  writeFileSync(join(r.f.liner, "why.json"), JSON.stringify({ "opencode-go": "fetching" }));
  const m = await r.s.move({ botId: "b2", serverId: r.id, dir: "to" });
  await pings(300);
  writeFileSync(join(r.f.liner, "why.json"), JSON.stringify({ "opencode-go": "failed" }));
  const done = await settled(r.s, m.id);
  assert.equal(done.step, "done", done.error);
});

test("A model that runs on this Mac itself is never given to a server: it can't be switched on for one, its bot stays, and a backup on one is no key that goes along", { timeout: 120_000 }, async (t) => {
  const r = await rig(t, { before: (m) => void m.endpoints.push(LM), also: { b1: ["@opencode.api-lm:qwen"] } });
  assert.throws(() => r.s.mayUse({ id: r.id, endpoints: ["api-fire", "api-lm"] }), /^Error: LM Studio runs on this Mac itself, where harbor can't reach it\.$/);
  assert.equal(r.server().mayUse, undefined);
  assert.deepEqual((await r.s.planMove({ botId: "b1", serverId: r.id, dir: "to" })).gives, ["Fireworks"]);
  const s = r.owner.read();
  s.bots.b3.agent = "@opencode.api-lm:qwen";
  r.owner.write(s);
  const plan = await r.s.planMove({ botId: "b3", serverId: r.id, dir: "to" });
  assert.deepEqual([plan.can, plan.why, plan.gives], [false, "Cy thinks with LM Studio, which runs on this Mac itself, where a server can't reach it. Give it another model first, then move it.", undefined]);
  await assert.rejects(r.s.move({ botId: "b3", serverId: r.id, dir: "to" }), /which runs on this Mac itself/);
  // The computer for sessions on the same machine has it on, as each one added over SSH has every endpoint: the bots there still get none of it.
  r.mac.computer = { id: "cmp_1", target: "harbor", endpoints: ["api-fire", "api-lm"], opencodeGo: false, keepKeys: true };
  r.s.given();
  await until(() => r.given().length === 1, 5000, "what the computer may use");
  assert.deepEqual(r.given()[0].endpoints.map((e) => e.id), ["api-fire"]);
  await pings();
  assert.equal(r.given().length, 1, "and it isn't taken for something the server lacks");
});

test("A move that waits for its server to be ready ends as the person keeps the bot here, with nothing of it held", { timeout: 120_000 }, async (t) => {
  const r = await rig(t, { fetchMs: 60_000 });
  writeFileSync(join(r.f.liner, "why.json"), JSON.stringify({ "api-fire": "fetching" }));
  const m = await r.s.move({ botId: "b1", serverId: r.id, dir: "to" });
  await until(() => r.given().length === 1, 5000, "its key");
  await pings(300);
  assert.equal(r.s.moves()[0].step, "prepare");
  const kept = await r.s.keepHere({ id: m.id });
  assert.deepEqual([kept.step, kept.at, kept.error], ["failed", "prepare", "Kept on this Mac."]);
  // Ready after all: the move stays ended, and another one can start.
  rmSync(join(r.f.liner, "why.json"));
  await pings();
  assert.equal(r.s.moves()[0].step, "failed");
  assert.deepEqual(r.owner.awake(), ["b1", "b2", "b3"]);
  assert.equal((await settled(r.s, (await r.s.move({ botId: "b1", serverId: r.id, dir: "to" })).id)).step, "done");
});

test("A move that waits for its server ends at once when what the bot thinks with is switched off, or the server has it no more", { timeout: 120_000 }, async (t) => {
  const r = await rig(t, { fetchMs: 60_000 });
  writeFileSync(join(r.f.liner, "why.json"), JSON.stringify({ "api-fire": "fetching", "opencode-go": "fetching" }));
  const waits = async (botId: string) => {
    const m = await r.s.move({ botId, serverId: r.id, dir: "to" });
    await pings(300);
    assert.equal(r.s.moves().find((x) => x.id === m.id)!.step, "prepare");
    return m.id;
  };
  const first = await waits("b1");
  r.s.mayUse({ id: r.id, endpoints: [] });
  const off = await until(() => r.s.moves().find((m) => m.id === first && m.step !== "prepare"), 3000, "the move to end");
  assert.deepEqual([off.step, off.error], ["failed", "Fireworks was switched off for harbor, so nothing moved."]);
  const second = await waits("b2");
  writeFileSync(join(r.f.liner, "drops"), "");
  const gone = await until(() => r.s.moves().find((m) => m.id === second && m.step !== "prepare"), 5000, "the move to end");
  assert.deepEqual([gone.step, gone.error], ["failed", "harbor doesn't have OpenCode Go any more, so nothing moved."]);
  assert.deepEqual(r.owner.awake(), ["b1", "b2", "b3"]);
});

test("An endpoint taken out of Settings leaves a server's other switches working, and is dropped from them without a word", { timeout: 120_000 }, async (t) => {
  const r = await rig(t);
  r.s.mayUse({ id: r.id, endpoints: ["api-fire", "api-tide"] });
  r.mac.endpoints = [TIDE, { ...TIDE, id: "api-sea", label: "Sea" }];
  r.s.given();
  await until(() => r.given().at(-1)?.endpoints.length === 1, 5000, "it gone there");
  // The page sends what it has with the one that was pressed.
  r.s.mayUse({ id: r.id, endpoints: ["api-fire", "api-tide", "api-sea"] });
  assert.deepEqual(r.server().mayUse!.endpoints, ["api-tide", "api-sea"]);
  r.s.mayUse({ id: r.id, endpoints: ["api-tide"] });
  assert.deepEqual(r.server().mayUse!.endpoints, ["api-tide"]);
  assert.throws(() => r.s.mayUse({ id: r.id, endpoints: ["api-tide", "api-fire"] }), /There's no endpoint api-fire in Settings/, "one that isn't on is still refused");
  // Taken out with the switch still kept, and a bot that needs another key moves.
  r.mac.endpoints = [FIRE];
  const m = await r.s.move({ botId: "b1", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, m.id)).step, "done");
  assert.deepEqual(r.server().mayUse!.endpoints, ["api-fire"]);
});

test("A move that waits for OpenCode there doesn't hold up a bot that needs none of it, and those still go one at a time from where projects are cloned", { timeout: 120_000 }, async (t) => {
  const r = await rig(t, { fetchMs: 60_000 });
  writeFileSync(join(r.f.liner, "why.json"), JSON.stringify({ "api-fire": "fetching" }));
  const ada = await r.s.move({ botId: "b1", serverId: r.id, dir: "to" });
  const cy = await r.s.move({ botId: "b3", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, cy.id)).step, "done");
  assert.equal(r.s.moves().find((m) => m.id === ada.id)!.step, "prepare", "Ada still waits");
  rmSync(join(r.f.liner, "why.json"));
  // Ready now, it goes; one started in the same moment is never between its first and its last step at the same time.
  const bo = await r.s.move({ botId: "b2", serverId: r.id, dir: "to" });
  assert.equal((await settled(r.s, ada.id)).step, "done");
  assert.equal((await settled(r.s, bo.id)).step, "done");
  const went = r.steps.filter((x) => x.id !== cy.id && x.step !== "prepare").map((x) => x.id);
  assert.equal(went.filter((id, i) => id !== went[i - 1]).length, 2, "one whole move after the other");
});

test("A new bot's key is on its server before the bot is asked for there, and none is given where it couldn't run", { timeout: 120_000 }, async (t) => {
  const r = await rig(t, { before: (m) => void m.endpoints.push(LM) });
  const forBot = (bot: string) => r.s.mayUse({ id: r.id, bot }) as Promise<null>;
  // Claude Code's needs nothing of this Mac's.
  await forBot("claude:sonnet");
  assert.equal(r.server().mayUse, undefined);
  writeFileSync(join(r.f.liner, "why.json"), JSON.stringify({ "api-fire": "fetching" }));
  await forBot("opencode.api-fire:glm-5p4");
  assert.deepEqual(r.given().map((g) => g.endpoints.map((e) => e.id)), [["api-fire"]], "there as the press goes on, whatever OpenCode is still at");
  assert.deepEqual(r.server().mayUse, { endpoints: ["api-fire"], opencodeGo: false, keepKeys: false });
  await forBot("opencode.api-fire:glm-5p4");
  assert.equal(r.given().length, 1, "on already: nothing goes again");
  // OpenCode couldn't be fetched there, which the endpoint it has says: a key for another would be given for nothing.
  writeFileSync(join(r.f.liner, "why.json"), JSON.stringify({ "api-fire": "failed" }));
  for (const bot of ["opencode.api-tide:tide-1", "opencode:opencode-go/glm-5.4"]) await assert.rejects(forBot(bot), /^Error: (Tide|OpenCode Go) can't run on harbor: OpenCode 2\.4\.3 couldn't be fetched: no way out\. It is being tried there again now\.$/);
  assert.deepEqual(r.server().mayUse, { endpoints: ["api-fire"], opencodeGo: false, keepKeys: false });
  await until(() => r.given().length >= 2, 5000, "it tried there again");
  assert.ok(r.given().every((g) => g.endpoints.length === 1 && !g.opencodeGo));
  await assert.rejects(forBot("opencode.api-lm:qwen"), /LM Studio runs on this Mac itself, where harbor can't reach it/);
  writeFileSync(join(r.f.liner, "old"), "");
  await assert.rejects(forBot("opencode.api-tide:tide-1"), /^Error: The Liner Code on harbor is too old for a bot on Tide\. Update it in Where bots live first\.$/);
});

test("A bot that thinks with Go stays where there is no Go key to send along", { timeout: 120_000 }, async (t) => {
  const r = await rig(t, { before: (m) => (m.go = undefined) });
  const plan = await r.s.planMove({ botId: "b2", serverId: r.id, dir: "to" });
  assert.deepEqual([plan.can, plan.why], [false, "Bo thinks with OpenCode Go, and there's no Go key here to give harbor. Paste yours in Settings › Agent tools first, then move it."]);
});

test("What a server says its bots can run on is cut down to what it was given: no other endpoint, no sign-in, no model of another tool, few and short words", () => {
  const says = [
    { id: "api-fire", kind: "endpoint", label: "Fire\nworks", models: [{ ref: "opencode.api-fire:glm-5p4", label: "GLM" }, { ref: "claude:opus", label: "x" }, { ref: "opencode.api-fire:a b", label: "x" }, 7], why: "because", detail: "y".repeat(5000) },
    { id: "api-other", kind: "endpoint", label: "Other", models: [] },
    { id: "claude", kind: "signin", label: "Claude Code", models: [] },
    { id: "api-fire", kind: "endpoint", label: "Twice", models: [] },
    { id: "opencode-go", kind: "go", label: "Mine", models: Array.from({ length: 5000 }, (_, i) => ({ ref: `opencode:opencode-go/m-${i}`, label: "m" })) },
  ];
  const f = cleanFacts({ host: "harbor", models: says }, ["api-fire"])!;
  assert.deepEqual(f.models!.map((m) => m.id), ["api-fire", "opencode-go"]);
  assert.deepEqual(f.models![0].models.map((m) => m.ref), ["opencode.api-fire:glm-5p4"]);
  assert.equal(f.models![0].why, "failed");
  assert.ok(f.models![0].detail!.length <= 300);
  assert.equal(f.models![1].label, "OpenCode Go");
  assert.ok(f.models![1].models.length <= 1000);
  assert.equal(cleanFacts({ host: "harbor" })!.models, undefined, "an older engine says none, which is how it is told");
});

test("A model needs a key of this Mac's when it is an endpoint's or OpenCode Go's, by any name it was saved under", () => {
  assert.equal(needOf("@opencode.api-fire:accounts/x/models/glm"), "api-fire");
  assert.equal(needOf("@claude.api-fire:glm"), "api-fire", "one saved before endpoints went by OpenCode");
  assert.equal(needOf("@opencode:opencode-go/glm-5.4"), "opencode-go");
  for (const a of ["@opencode:anthropic/claude", "@claude:sonnet", "@codex:gpt", "@claude.work:sonnet"]) assert.equal(needOf(a), undefined, a);
});
