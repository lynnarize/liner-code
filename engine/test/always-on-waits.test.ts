/*
  What keeps a bot on this Mac for now though there is a computer it would go to (engine/src/always-on.ts): each reason, told in one
  sentence, and that it goes by itself once that is mended. Against the stand-in server (always-on-rig.ts), and the reasons a plan can give
  against a plan that says so.
*/
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { AlwaysOnBot, BotRoutine, BotServer, Item, MovePlan } from "../../contracts/src/index.ts";
import { AlwaysOnKeeper } from "../src/always-on.ts";
import { Lost } from "../src/servers.ts";
import { aWhile, makeBot, QUICK, rig, SIGNED_IN, until, type Rig } from "./always-on-rig.ts";
import { addProject, boot, fake, git, repo } from "./bots-stand-in.ts";
import { tmpdir } from "./temp.ts";

/** Waits until a bot is said to wait for `wait`, stays so for a while, and that nothing moved. */
async function waits(r: Rig, name: string, wait: AlwaysOnBot["wait"], why: string | RegExp) {
  const b = await until(() => ((x) => (x?.is === "waits" && x.wait === wait && x.why ? x : undefined))(r.of(name)), 10_000, `${name} to wait (${JSON.stringify(r.of(name))})`);
  if (typeof why === "string") assert.equal(b.why, why);
  else assert.match(b.why!, why);
  const moved = r.moves().length;
  await aWhile();
  assert.ok(r.here().includes(name));
  assert.equal(r.moves().length, moved, "no move of it was begun");
  return b;
}
const goes = (r: Rig, name: string) => until(() => r.of(name)?.is === "on", 20_000, `${name} to go (${JSON.stringify(r.of(name))})`);

test("A bot whose tool isn't there, or isn't signed in there, stays with that one reason, and goes by itself as it is signed in", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  r.tools([{ ...SIGNED_IN[0], installed: false, signedIn: undefined }, SIGNED_IN[1]]);
  await r.add();
  await waits(r, "Ada", "cant", "Claude Code isn't on harbor yet.");
  r.tools([{ ...SIGNED_IN[0], signedIn: false }, SIGNED_IN[1]]);
  const b = await waits(r, "Ada", "signin", "Claude Code isn't signed in on harbor yet.");
  assert.deepEqual(b.tool, { id: "claude", label: "Claude Code" });
  r.tools(SIGNED_IN);
  await goes(r, "Ada");
});

test("A bot that used an add-on of this Mac's lately stays, and goes once it does without it; one for which it is only on goes", async (t) => {
  const r = await rig({ bots: ["Ada", "Bo"] });
  t.after(r.end);
  Object.assign(r.e.runtime, { addons: { off: false, list: () => [{ id: "linear", name: "Linear", enabled: true, kind: "connection", by: { at: 1 } }] } });
  r.store.putItem(r.bot("Ada").threadId, { kind: "tool", id: "it_used", turn: 1, at: Date.now(), tool: "mcp__linear__list", toolKind: "other", title: "mcp__linear__list", status: "done" } as Item);
  const serverId = await r.add(false);
  const plan = await r.keeper.plan({});
  assert.deepEqual([plan.go.map((b) => b.name), plan.leaves, plan.stay.map((b) => [b.name, b.wait])], [["Bo"], ["Linear"], [["Ada", "lose"]]], "named, and in nobody's way");
  r.servers.tell(serverId);
  await goes(r, "Bo");
  await waits(r, "Ada", "lose", "Ada used Linear in the last 30 days, which is an add-on of this Mac alone.");
  r.store.putBot({ ...r.bot("Ada"), connectionsOff: ["linear"] });
  await goes(r, "Ada");
});

test("A bot with a check that runs a command here stays, and goes once that is switched off", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  const at = Date.now();
  const check = { id: "rt_1", botId: r.id("Ada"), title: "Disk v2. Space", what: "Say so.", when: { kind: "check", command: ["df"], every: 60 }, on: true, nextAt: at + 3_600_000, createdAt: at, updatedAt: at } as unknown as BotRoutine;
  r.store.putRoutine(check);
  await r.add();
  await waits(r, "Ada", "lose", "Ada's check “Disk v2. Space” runs a command on this Mac.");
  r.store.putRoutine({ ...check, on: false });
  await goes(r, "Ada");
});

test("A bot whose project has no remote stays, and goes once it has one and the person looks at the switch", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  const dir = await repo();
  const project = await addProject(r.e, dir);
  await r.e.call("bots.addRoutine", { botId: r.id("Ada"), title: "Morning note", what: "Write a note.", when: { kind: "daily", at: "07:00", days: [1, 2, 3, 4, 5] }, projectId: project.id });
  await r.add();
  const why = `“${project.name}” has no remote the server can clone.`;
  await waits(r, "Ada", "cant", why);
  assert.deepEqual((await r.keeper.plan({ botId: r.id("Ada") })).stay.map((b) => [b.name, b.why, b.wait]), [["Ada", why, "cant"]]);
  await git(dir, "remote", "add", "origin", "git@example.com:me/app.git");
  const plan = await r.keeper.plan({ botId: r.id("Ada") });
  assert.deepEqual([plan.go.map((b) => b.name), plan.stay, plan.lacks], [["Ada"], [], undefined]);
  await goes(r, "Ada");
});

test("A bot that speaks, or was spoken to a moment ago, goes at its first quiet moment", async (t) => {
  const r = await rig({ bots: ["Ada"], keeper: { waits: { quietMs: 1200 } } });
  t.after(r.end);
  await until(() => Date.now() - r.store.thread(r.bot("Ada").threadId).updatedAt > 1300, 5000, "its hello to be over");
  let done = () => {};
  const gate = new Promise<void>((f) => (done = f));
  const { threadId } = r.bot("Ada");
  const { providers } = await import("../src/runtime.ts");
  const open = providers.claude.open.bind(providers.claude);
  providers.claude = { ...providers.claude, open: (o) => ({ ...open(o), turn: async (_t: string, sink: { text(x: string): void }) => (await gate, sink.text("Done.")) }) as never };
  await r.e.call("thread.send", { id: threadId, text: "Take your time" });
  await r.add();
  await waits(r, "Ada", "quiet", "Ada is speaking now.");
  done();
  await until(() => r.of("Ada")?.why === "Ada goes as soon as your chat with it pauses.", 5000, "the pause to be waited for");
  const ended = r.store.thread(threadId).updatedAt;
  await goes(r, "Ada");
  assert.ok(r.moves()[0].createdAt - ended >= 1200, `it went ${r.moves()[0].createdAt - ended} ms after its last turn`);
});

test("A bot whose wait runs a command here goes once that has come back", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  const at = Date.now();
  const wait = { id: "w_1", botId: r.id("Ada"), for: "the build ends", request: "Say so.", command: "true", state: "waiting", until: at + 3_600_000, createdAt: at } as never;
  r.store.putWait(wait);
  await r.add();
  await waits(r, "Ada", "quiet", "Ada is waiting for “the build ends” on this Mac.");
  r.store.putWait({ ...(wait as object), state: "dropped" } as never);
  await goes(r, "Ada");
});

test("While the server can't be reached a bot waits for it, and goes as it answers again", async (t) => {
  const r = await rig({ bots: [] });
  t.after(r.end);
  await r.add();
  r.f.killEngine();
  await until(() => !r.servers.connected(r.state().home!.serverId), 10_000, "it to be away");
  await makeBot(r.e, { name: "Ada" });
  await waits(r, "Ada", "away", "harbor can't be reached right now.");
  assert.deepEqual((await r.keeper.plan({})).stay.map((b) => [b.name, b.wait]), [["Ada", "away"]]);
  r.startServer();
  await goes(r, "Ada");
});

test("Without the server's own word of now, a bot isn't sent by itself on what it said before", async (t) => {
  const r = await rig({ bots: ["Ada"], keeper: { waits: { quietMs: 60_000 } } });
  t.after(r.end);
  const serverId = await r.add();
  const real = r.servers.rpcVia.bind(r.servers);
  r.servers.rpcVia = (id, method, params, ms) => (method === "server.facts" ? Promise.reject(new Lost("harbor didn't answer in time.")) : real(id, method, params, ms));
  const p = { botId: r.id("Ada"), serverId, dir: "to" as const };
  await assert.rejects(r.servers.bySelf(p, () => undefined), Lost);
  assert.equal(r.moves().length, 0);
  // The person's own press may: they see what comes of it.
  assert.equal((await r.servers.planMove(p)).can, true);
});

test("A move that failed isn't tried again and again: a little later, then later still, and at once when the bot was changed", async (t) => {
  const r = await rig({ bots: ["Ada"], keeper: { waits: { againMs: [700, 60_000] } } });
  t.after(r.end);
  const real = r.servers.rpcVia.bind(r.servers);
  let refuse = true;
  // What a move changes here as it goes doesn't count as something that was mended.
  r.servers.rpcVia = (id, method, params, ms) => (method === "move.prepare" && refuse ? (r.store.emit({ type: "keys", keys: [] }), Promise.reject(new Error("The disk is full there. Make some room."))) : real(id, method, params, ms));
  await r.add();
  await until(() => r.moves().length === 1 && r.of("Ada")?.is === "waits", 20_000, "the first try");
  assert.deepEqual([r.of("Ada")?.wait, r.of("Ada")?.why], ["cant", "harbor couldn't get the projects ready: The disk is full there."]);
  await until(() => r.moves().length === 2, 5000, "the second");
  assert.ok(r.moves()[1].createdAt - r.moves()[0].updatedAt >= 650, "not at once");
  await aWhile();
  await aWhile();
  assert.equal(r.moves().length, 2);
  // Nor after a restart, which knows how often it was tried.
  r.again();
  await aWhile();
  assert.equal(r.moves().length, 2);
  refuse = false;
  r.store.putBot({ ...r.bot("Ada"), name: "Ida" });
  await until(() => r.there().includes("Ida"), 20_000, "it to go");
});

/** A keeper whose one bot goes by a plan the test gives: what its move answers, and what is said of the bot. */
async function planned(t: { after: (f: () => void) => void }, plan: Partial<MovePlan>, o: { telegram?: boolean; staysOn?: boolean } = {}) {
  const fk = fake();
  t.after(fk.restore);
  const e = boot(realpathSync(mkdtempSync(join(tmpdir(), "lc-always-plan-"))));
  const bot = await makeBot(e, { name: "Ada" });
  const whole = { botIds: [bot.id], groupIds: [], bots: [{ id: bot.id, name: "Ada", face: bot.face }], groups: [], projects: [], waits: [], routines: 0, sessions: 0, can: true, ...plan } as MovePlan;
  mock.method(e.bots.move, "plan", async () => ({ ...whole, can: true, why: undefined, stays: undefined, signIn: undefined, kitStays: undefined }));
  const server = { id: "s1", name: "harbor", target: "harbor", home: "/home/me", addedAt: 1, told: 1 } as BotServer;
  const began: unknown[] = [];
  const keeper = new AlwaysOnKeeper({
    store: e.store,
    bots: o.telegram ? new Proxy(e.bots, {}) : e.bots,
    servers: { list: () => ({ servers: [server], links: {} }), has: () => true, moves: () => [], moveOfBot: () => undefined, anyMoving: () => false, takes: () => true, bySelf: async (_p: unknown, no: (p: MovePlan) => unknown) => ((x) => (x === undefined ? (began.push(1), { move: {} }) : { no: x }))(no(whole)) } as never,
    ...(o.staysOn === undefined ? {} : { boxes: () => ({ home: () => ({ id: "m_1", plan: "paid", staysOn: o.staysOn!, awake: true }) }) as never }),
    waits: { ...QUICK, quietMs: 0 },
  });
  if (o.telegram) e.store.bots.find((b) => b.id === bot.id)!.telegram = { way: "business", username: "ada_bot", name: "Ada", needs: [] } as never;
  keeper.start();
  t.after(() => (keeper.stop(), mock.restoreAll()));
  await until(() => began.length || keeper.state().bots[0].why, 5000, "it to be looked at");
  const { is: _i, id: _d, ...said } = keeper.state().bots[0];
  return { began: began.length, said };
}

test("By itself a bot goes only where it loses nothing: whatever a plan says would stay, or be missing there, keeps it here in one sentence", async (t) => {
  const says = async (plan: Partial<MovePlan>, o?: Parameters<typeof planned>[2]) => ((x) => (assert.equal(x.began, 0, JSON.stringify(plan)), x.said))(await planned(t, plan, o));
  assert.deepEqual(await says({ stays: { telegram: ["Ada"] }, staysWhy: "Liner Code on harbor is too old to take its Telegram along. Update it in Where bots live first." }), { wait: "lose", why: "Liner Code on harbor is too old to take its Telegram along." });
  assert.deepEqual(await says({ stays: { apps: ["Gmail", "Notion"] } }), { wait: "lose", why: "Ada uses Gmail and Notion, which would stay on this Mac." });
  assert.deepEqual(await says({ stays: { connections: ["Linear", "Notes"], used: ["Notes"] } }), { wait: "lose", why: "Ada uses Notes, which would stay on this Mac." });
  assert.equal((await planned(t, { stays: { connections: ["Linear"] } })).began, 1);
  assert.deepEqual(await says({ kit: true, kitStays: true }), { wait: "lose", why: "Liner Code on harbor is too old to take Ada's skills and files." });
  assert.deepEqual(await says({ signIn: [{ bot: "Ada", tool: "Codex" }] }), { wait: "signin", why: "Codex isn't signed in on harbor yet.", tool: { id: "codex", label: "Codex" } });
  assert.deepEqual(await says({ can: false, why: "Ada thinks with OpenCode Go, and there's no Go key here to give harbor. Paste yours in Settings › Agent tools first, then move it." }), { wait: "cant", why: "Ada thinks with OpenCode Go, and there's no Go key here to give harbor." });
  assert.deepEqual(await says({ can: false, passes: true, why: "“Morning note” is due now. Try again in a minute." }), { wait: "quiet", why: "“Morning note” is due now." });
  // Its customers would get no answer from a computer that is asleep.
  assert.deepEqual(await says({}, { telegram: true, staysOn: false }), { wait: "lose", why: "harbor sleeps when nothing runs, and Ada's customers on Telegram would wait." });
  assert.equal((await planned(t, {}, { telegram: true, staysOn: true })).began, 1);
  // The keys it thinks with go along on the person's yes to all of it, and are no reason to wait.
  assert.equal((await planned(t, { gives: ["Fireworks"] })).began, 1);
});

test("What the pop-up says of a press names who goes, who stays and why, and the keys that go, and changes nothing", async (t) => {
  const r = await rig({ bots: ["Ada", "Bo"] });
  t.after(r.end);
  assert.deepEqual(await r.keeper.plan({}), { lacks: "none", go: [], stay: [], gives: [] });
  const serverId = await r.add(false);
  r.tools([{ ...SIGNED_IN[0], signedIn: false }, SIGNED_IN[1]]);
  await r.servers.facts({ id: serverId });
  r.store.putBot({ ...r.bot("Bo"), agent: "@codex:gpt-5.5" });
  const plan = await r.keeper.plan({});
  assert.deepEqual([plan.home, plan.lacks, plan.go.map((b) => b.name), plan.gives], [{ serverId, name: "harbor" }, "told", ["Bo"], []]);
  assert.deepEqual(plan.stay, [{ id: r.id("Ada"), name: "Ada", face: r.bot("Ada").face, why: "Claude Code isn't signed in on harbor yet.", wait: "signin", tool: { id: "claude", label: "Claude Code" } }]);
  assert.deepEqual((await r.keeper.plan({ botId: r.id("Bo") })).go.map((b) => b.name), ["Bo"]);
  await assert.rejects(r.keeper.plan({ botId: "b_none" }), /no such bot/);
  await aWhile();
  assert.deepEqual([r.here(), r.moves().length, r.servers.list().servers[0].told], [["Ada", "Bo"], 0, undefined]);
  assert.ok(existsSync(r.f.liner));
});
