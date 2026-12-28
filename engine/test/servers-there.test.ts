/*
  What a server says of itself and its bots, and what this Mac makes of it: its room for bots from its own memory, a bot whose work
  waits for the person counted as asking, a key of its own kept in a file only the person reads, its bots kept for the list while it
  can't be reached, and a bot deleted there taken off the list here only once the server says it is gone.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { shortTmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, ServerBot, ServerFacts } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { readServerKeys, roomFor, ServerMode } from "../src/server-mode.ts";
import { cleanBots, cleanFacts, Servers } from "../src/servers.ts";
import { boot, fake, makeBot } from "./bots-stand-in.ts";
import { fakeServerSsh, Owner, standInPackage, until } from "./servers-fake.ts";
import { weekFrom } from "../../contracts/src/wakes.ts";

const GiB = 1024 ** 3;

test("A server's room is what its free memory holds with the bots at work counted, a GiB kept back, and never less than none", () => {
  assert.equal(roomFor(7 * GiB, 0), 6);
  assert.equal(roomFor(4 * GiB, 2), 5, "two at work now take up what they took");
  assert.equal(roomFor(1.5 * GiB, 0), 0);
  assert.equal(roomFor(0, 0), 0);
  assert.equal(cleanFacts({ room: 3.7, takesKeys: true, tools: [{ id: "claude", installed: true, key: true }] })?.room, 3);
  assert.equal(cleanFacts({ room: 3, tools: [{ id: "claude", installed: true, key: true }] })?.tools[0].key, true);
  for (const room of ["3", -1, Number.NaN, undefined]) assert.equal("room" in cleanFacts({ room })!, false, "a server that doesn't say it isn't guessed for");
});

test("A server's bots are kept only as bots: known fields of their kind, one of each id, and a face a bot can have", () => {
  const list = cleanBots([{ id: "a", name: "Pilot\u0007", face: { shape: "ghost", tint: "teal", x: 1 }, now: "needs", groupIds: ["g", 4], epoch: 2, threadId: "th_1", unread: true, job: "x".repeat(1e6) }, { id: "a", name: "Twice" }, { id: "../b", name: "No" }, { id: "c", name: "", face: "none", now: "dancing", unread: "yes" }, null, 7]);
  assert.deepEqual(list[0], { id: "a", name: "Pilot", face: { shape: "ghost", tint: "teal" }, now: "needs", groupIds: ["g"], epoch: 2, threadId: "th_1", unread: true });
  assert.equal(list.length, 2);
  assert.equal(list[1].now, "idle");
  assert.equal(list[1].name, "A bot");
  assert.equal("unread" in list[1], false);
  assert.deepEqual(cleanBots({ bots: [] }), []);
});

/** An engine as a server's: its api with a server mode, Claude Code faked. */
const serving = () => {
  const e = boot();
  const server = new ServerMode({ store: e.store, runtime: e.runtime, bots: e.bots, env: { ...e.env, HOME: e.home }, version: "1.0.0", quit: () => {} });
  const api = createApi(e.store, e.runtime, e.env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots: e.bots, server } as never);
  return { ...e, server, call: <T>(m: string, p: unknown) => api.call(m, p) as Promise<T> };
};

test("A key typed for a server is kept there in a file only the person reads, is used from then on and after a restart, and is told to nobody", async () => {
  const f = fake();
  try {
    const e = serving();
    await e.call("server.setKey", { tool: "claude", key: " sk-ant-test-1 " });
    const file = join(e.home, "server-keys.json");
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(e.runtime.envFor("claude").ANTHROPIC_API_KEY, "sk-ant-test-1", "Claude Code there bills to it");
    const facts = await e.call<ServerFacts>("server.facts", {});
    assert.equal(facts.tools.find((t) => t.id === "claude")?.key, true);
    assert.equal(facts.takesKeys, true);
    assert.doesNotMatch(JSON.stringify(facts), /sk-ant/);
    // A restart: a new server mode on the same home.
    e.runtime.keys.clear();
    new ServerMode({ store: e.store, runtime: e.runtime, bots: e.bots, env: e.env, version: "1.0.0", quit: () => {} });
    assert.equal(e.runtime.keys.get("anthropic"), "sk-ant-test-1");
    await assert.rejects(e.call("server.setKey", { tool: "claude", key: "two words" }), /one word/);
    await assert.rejects(e.call("server.setKey", { tool: "gh", key: "x" }), /Claude Code or Codex/);
    await e.call("server.setKey", { tool: "claude", key: null });
    assert.equal(e.runtime.envFor("claude").ANTHROPIC_API_KEY, undefined);
    assert.equal(e.store.settings.claudeBilling, "plan");
    assert.deepEqual(readServerKeys(e.home), {});
    writeFileSync(file, JSON.stringify({ anthropic: 5, PATH: "/evil", openai: "k" }));
    assert.deepEqual(readServerKeys(e.home), { openai: "k" }, "nothing else in the file is taken for a key");
  } finally {
    f.restore();
  }
});

test("Only a server's engine takes a key this way: this Mac's has the keychain", async () => {
  const f = fake();
  try {
    const e = boot();
    await assert.rejects(e.call("server.setKey", { tool: "claude", key: "k" }), /isn't a server's/);
  } finally {
    f.restore();
  }
});

test("A bot whose session waits for the person is said to ask, and one that wrote something unread says so, with its chat", async () => {
  const f = fake();
  try {
    const e = serving();
    const pilot = await makeBot(e, { name: "Pilot" });
    await e.bots.a;
    const now = () => e.server.botsNow().find((b) => b.id === pilot.id)!;
    assert.equal(now().threadId, pilot.threadId);
    e.store.patchThread(pilot.threadId, { unread: true });
    assert.equal(now().unread, true);
    e.store.patchThread(pilot.threadId, { unread: false });
    assert.equal(now().unread, undefined);
    assert.equal(now().now, "idle");
    e.store.putBot({ ...e.store.bot(pilot.id), skillAsk: { name: "Release checklist" } } as never);
    assert.equal(now().now, "needs", "a card in its chat waits, as one of a bot here would");
    e.store.putBot({ ...e.store.bot(pilot.id), skillAsk: undefined, makeAsk: "Scout" });
    assert.equal(now().now, "needs", "so does one that asks which model a new bot should think with");
    e.store.putBot({ ...e.store.bot(pilot.id), makeAsk: undefined });
    assert.equal(now().now, "idle");
    // Stopped at the message limit it waits for a press as well, paused or not; and so does its week's part of the plan, used up.
    e.store.putTalk({ botId: pilot.id, between: 20, heldBy: "count" });
    assert.equal(now().now, "needs");
    e.store.putTalk({ botId: pilot.id, between: 20, heldBy: "you" });
    assert.equal(now().now, "idle", "your own Stop asks nothing of you");
    e.store.putBot({ ...e.store.bot(pilot.id), wakeWeek: { from: weekFrom(Date.now()), tokens: 9e9 } });
    assert.equal(now().now, "idle", "with no routine nothing is held");
    e.store.botRoutines.push({ id: "r1", botId: pilot.id } as never);
    assert.equal(now().now, "needs");
    e.store.botRoutines.length = 0;
    const work = { ...e.store.thread(pilot.threadId), id: "th_work", bot: undefined, work: { botId: pilot.id, taskId: "t1" }, status: "waiting" as const };
    e.store.threads.push(work as never);
    assert.equal(now().now, "needs");
  } finally {
    f.restore();
  }
});

test("A bot deleted on its server leaves this Mac's list on the person's press, and one still there or not to be asked about stays", async () => {
  const f = fake();
  try {
    const e = boot();
    const pilot = await makeBot(e, { name: "Pilot" });
    let there: ServerBot[] | Error = new Error("harbor can't be reached.");
    const api = createApi(e.store, e.runtime, e.env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots: e.bots, servers: { bots: async () => { if (there instanceof Error) throw there; return there; }, list: () => ({ servers: [{ id: "srv1", name: "harbor" }], links: {} }) } } as never);
    e.store.putBot({ ...e.store.bot(pilot.id), lives: { on: "srv1", name: "harbor", state: "gone", moveId: "m1", at: 1 } });
    await assert.rejects(api.call("bots.remove", { id: pilot.id }), /harbor can't say now whether Pilot is still there/);
    there = [{ id: pilot.id, name: "Pilot", face: pilot.face, now: "idle", groupIds: [] }];
    await assert.rejects(api.call("bots.remove", { id: pilot.id }), /harbor/);
    assert.ok(e.store.bots.some((b) => b.id === pilot.id));
    there = [];
    await api.call("bots.remove", { id: pilot.id });
    assert.ok(!e.store.bots.some((b: Bot) => b.id === pilot.id && !b.retired));
    // Where new bots live is a server in the list, or this Mac.
    await api.call("settings.save", { newBotsOn: "srv1" });
    assert.equal(e.store.settings.newBotsOn, "srv1");
    await assert.rejects(Promise.resolve().then(() => api.call("settings.save", { newBotsOn: "srv9" })), /server you added/);
    await assert.rejects(Promise.resolve().then(() => api.call("settings.save", { newSessionsOn: "c9" })), /computer you added/);
    await api.call("settings.save", { newBotsOn: "" });
    assert.equal(e.store.settings.newBotsOn, undefined);
  } finally {
    f.restore();
  }
});

test("The bots made on a server keep their rows while it can't be reached, and it isn't forgotten while it answers with any", async (t) => {
  const f = fakeServerSsh();
  const pkg = standInPackage(f.root, "0.4.0");
  const home = realpathSync(mkdtempSync(join(shortTmpdir(), "lc-srv-there-")));
  const make = () => new Servers({ home, env: f.env, move: new Owner(join(home, "mac.json"), "mac") as never, emit: () => {}, zone: "UTC", package: async () => pkg, retryMs: { first: 50, max: 200 }, waits: { upMs: 20_000, pollMs: 100 } });
  const s = make();
  t.after(() => (s.stop(), f.cleanup()));
  const { runId } = s.add({ target: "harbor" });
  const run = await until(() => ((r) => (r.serverId || r.problem ? r : undefined))(s.run({ runId })), 60_000, "the run");
  const id = run.serverId!;
  assert.ok(id, run.problem?.message);
  new Owner(join(f.liner, "owner.json"), "harbor", [{ id: "bot_made", name: "Quill" }]);
  assert.deepEqual((await s.bots({ id })).map((b) => b.name), ["Quill"]);
  assert.throws(() => s.forget({ id }), /1 bot lives on harbor/);
  const kept = JSON.parse(readFileSync(join(home, "servers.json"), "utf8")) as { servers: { bots?: ServerBot[] }[] };
  assert.deepEqual(kept.servers[0].bots?.map((b) => [b.id, b.name, b.now]), [["bot_made", "Quill", "idle"]]);
  s.stop();
  const again = make();
  t.after(() => again.stop());
  assert.deepEqual(again.list().servers[0].bots?.map((b) => b.name), ["Quill"], "known from the last time, before the server answers");
  // One that can't be reached can still be let go: there may be no server any more.
  again.forget({ id });
  assert.equal(again.list().servers.length, 0);
});
