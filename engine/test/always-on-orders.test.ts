/*
  What may come between the steps of a move (engine/src/servers.ts, always-on.ts, bot-move.ts): Telegram connected or another model picked
  while a project is got ready, all bots paused, a full disk, the switch pressed the other way, a server that isn't what it was. Two real
  engines in one process (always-on-pair.ts), or this Mac's with the stand-in server where that says something no real one would.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { BotRoutine, MovePlan, TelegramSetup } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { AlwaysOnKeeper, WAKES_DAY } from "../src/always-on.ts";
import { usesOf } from "../src/move-along.ts";
import { DRAINING } from "../src/server-mode.ts";
import { held, pair, type Pair } from "./always-on-pair.ts";
import { aWhile, rig, until as untilReal } from "./always-on-rig.ts";
import { codeOf, fakeToken, tick, until } from "./telegram-line-rig.ts";

const two = async (t: TestContext, o?: Parameters<typeof pair>[0]) => {
  const p = await pair(o);
  t.after(p.end);
  return p;
};
const ended = (p: Pair) => until(() => ["done", "failed", "stuck"].includes(p.last()?.step ?? ""), "the move to end");
/** Customers of a bot's connected on this Mac, as its page does it. */
async function connects(p: Pair, id: string) {
  const s = await p.mac.call<TelegramSetup>("telegram.connect", { botId: id, way: "account", token: fakeToken(1) });
  p.tg.start({ code: codeOf(s) });
  p.tg.connect({});
  await until(() => p.mac.bot(id).telegram?.needs.length === 0, "it is connected");
}

test("A bot whose Telegram is connected while its project is got ready there doesn't go without it: that move ends, and the next takes it along", async (t) => {
  const p = await two(t);
  const g = held(p, "move.prepare");
  const b = await p.mac.make("Rook");
  p.start();
  await until(() => g.at, "the project to be got ready");
  await connects(p, b.id);
  g.open();
  await ended(p);
  assert.deepEqual([p.moves()[0].step, p.moves()[0].at, p.moves()[0].error], ["failed", "freeze", "What Rook uses changed since the move was planned, so nothing moved."]);
  assert.equal(p.mac.bot(b.id).lives, undefined);
  await until(() => p.of(b.id)?.is === "on", "it to go with it");
  assert.deepEqual([p.last()!.along, p.srv.t["lines"].has(b.id), p.mac.t["lines"].has(b.id)], [{ telegram: [b.id] }, true, false]);
  assert.deepEqual(p.both, []);
});

test("A bot given a model of this Mac's own while its project is got ready there stays, and so does one the person moves by hand", async (t) => {
  for (const hand of [false, true]) {
    const p = await two(t);
    const g = held(p, "move.prepare");
    const b = await p.mac.make("Rook");
    p.mac.store.setSettings({ endpoints: [{ id: "lm", label: "LM Studio", url: "http://127.0.0.1:1234/v1", protocol: "chat", models: ["qwen"] }] as never });
    if (hand) await p.servers.move({ botId: b.id, serverId: "srv_1", dir: "to" });
    else p.start();
    await until(() => g.at, "the project to be got ready");
    p.mac.store.putBot({ ...p.mac.bot(b.id), agent: "@opencode.lm:qwen", version: p.mac.bot(b.id).version + 1 });
    g.open();
    await ended(p);
    assert.equal(p.last()!.step, "failed");
    assert.match(p.last()!.error!, /^Rook thinks with LM Studio, which runs on this Mac itself/);
    assert.deepEqual([p.awake(p.mac), p.awake(p.srv)], [[b.id], []]);
  }
});

test("The bots are held only in the very moment they are as they were planned: another model, or another thing they use, and none is", async (t) => {
  const p = await two(t);
  const b = await p.mac.make("Rook");
  const { move } = p.mac.bots;
  const uses = usesOf(await move.plan({ botId: b.id, server: true }));
  const out = (moveId: string) => move.out({ moveId, botIds: [b.id], to: { id: "srv_1", name: "harbor" }, server: true, uses });
  p.mac.store.setSettings({ endpoints: [{ id: "lm", label: "LM Studio", url: "http://127.0.0.1:1234/v1", protocol: "chat", models: ["qwen"] }] as never });
  const was = p.mac.bot(b.id);
  p.mac.store.putBot({ ...was, agent: "@opencode.lm:qwen" });
  await assert.rejects(out("mv_a"), /runs on this Mac itself/);
  p.mac.store.putBot(was);
  await connects(p, b.id);
  await assert.rejects(out("mv_b"), /What it uses changed since the move was planned/);
  assert.equal(p.mac.bot(b.id).lives, undefined);
});

test("A move that Liner Code stopped in before its bots were held is over as it starts again, as nobody knows what it was planned with", async (t) => {
  const p = await two(t);
  const b = await p.mac.make("Rook");
  const at = Date.now();
  (p.servers as unknown as { saved: { moves: object[] } }).saved.moves.push({ id: "mv_0123456789ab", serverId: "srv_1", dir: "to", botId: b.id, botIds: [b.id], groupIds: [], step: "freeze", projects: {}, createdAt: at, updatedAt: at });
  p.servers.start();
  await until(() => p.last()?.step === "failed", "it to be over");
  assert.deepEqual([p.last()!.error, p.awake(p.mac)], ["Liner Code stopped before anything was held. Nothing moved.", [b.id]]);
});

test("What would keep a bot here by itself is asked again right before it is held: a check that came meanwhile keeps it", async (t) => {
  const p = await two(t);
  const g = held(p, "move.prepare");
  const b = await p.mac.make("Rook");
  p.start();
  await until(() => g.at, "the project to be got ready");
  const at = Date.now();
  p.mac.store.putRoutine({ id: "rt_1", botId: b.id, title: "Disk", what: "Say so.", when: { kind: "check", command: ["df"], every: 60 }, on: true, nextAt: at + 3_600_000, createdAt: at, updatedAt: at } as unknown as BotRoutine);
  g.open();
  await ended(p);
  assert.deepEqual([p.last()!.step, p.last()!.error], ["failed", "Rook's check “Disk” runs a command on this Mac."]);
});

test("On the way home the server is asked again too: customers connected there meanwhile aren't left behind", async (t) => {
  const p = await two(t);
  const b = await p.srv.make("Quill");
  p.start();
  await p.pinged(() => p.of(b.id)?.is === "on", "it to be known");
  // The Mac's own half is what takes time on this way.
  const real = p.mac.bots.move.prepare.bind(p.mac.bots.move);
  let open!: () => void;
  let at = false;
  p.mac.bots.move.prepare = async (x) => {
    if (!at) ((at = true), await new Promise<void>((r) => (open = r)));
    return real(x);
  };
  await p.keeper.off({ botId: b.id });
  await until(() => at, "the way home to be got ready");
  const s = await p.srv.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "account", token: fakeToken(1) });
  p.tg.start({ code: codeOf(s) });
  p.tg.connect({});
  await until(() => p.srv.bot(b.id).telegram?.needs.length === 0, "it is connected");
  open();
  await ended(p);
  assert.equal(p.last()!.error, "What Quill uses changed since the move was planned, so nothing moved.");
  await p.pinged(() => p.of(b.id)?.is === "here", "it to come with it");
  assert.deepEqual([p.last()!.along, p.mac.t["lines"].has(b.id), p.srv.t["lines"].has(b.id)], [{ telegram: [b.id] }, true, false]);
});

test("Pause all reaches a server that a bot is half way to while it can't be reached: the bot arrives paused, and Resume lets it go on there", async (t) => {
  const p = await two(t);
  const b = await p.mac.make("Rook");
  p.net.cut = (m) => (m === "move.adopt" && p.net.up ? ((p.net.up = false), "before") : undefined);
  const beside = Object.assign(Object.create(p.servers) as object, { list: () => ({ servers: p.servers.list().servers, links: { srv_1: { state: p.net.up ? "connected" : "offline" } } }), rpcVia: p.servers.rpcVia });
  const api = createApi(p.mac.store, p.mac.runtime, { PATH: "/usr/bin:/bin" }, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots: p.mac.bots, servers: beside } as never);
  p.start();
  await until(() => p.last()?.step === "stuck", "the lost line");
  const said = (await api.call("bots.pauseAll", { on: true })) as { elsewhere?: string[] };
  assert.deepEqual(said.elsewhere, ["harbor"], "named as one that hasn't heard it");
  p.net.cut = undefined;
  p.net.up = true;
  let woke: boolean | undefined;
  p.srv.store.on((e) => void (e.type === "bot" && e.bot.id === b.id && !e.bot.lives && (woke ??= !p.srv.bots.pause.on)));
  await p.pinged(() => p.last()?.step === "done", "the move to end");
  assert.deepEqual([p.awake(p.srv), p.srv.bots.pause.on, woke], [[b.id], true, false], "paused there before it woke");
  await api.call("bots.pauseAll", { on: false });
  assert.equal(p.srv.bots.pause.on, false);
});

test("A bot that comes home while all are paused starts nothing here until they are resumed", async (t) => {
  const p = await two(t);
  const b = await p.srv.make("Quill");
  p.start();
  await p.pinged(() => p.of(b.id)?.is === "on", "it to be known");
  // Due while it is on its way, so it is caught up where it wakes.
  const due = Date.now() + 1500;
  await p.srv.call("bots.addRoutine", { botId: b.id, title: "Note", what: "Write a note.", when: { kind: "once", at: due } });
  p.net.cut = (m) => (m === "move.gone" && p.net.up ? ((p.net.up = false), "after") : undefined);
  await p.keeper.off({ botId: b.id });
  await until(() => p.last()?.step === "stuck", "the lost line");
  p.mac.bots.pause.pause();
  await tick(Math.max(0, due - Date.now()) + 50);
  p.net.cut = undefined;
  p.net.up = true;
  await p.pinged(() => p.last()?.step === "done", "the move to end");
  await tick(300);
  const turns = () => p.mac.store.thread(p.mac.bot(b.id).threadId).turns;
  assert.deepEqual([p.awake(p.mac), turns()], [[b.id], 0]);
  p.mac.bots.pause.resume();
  await until(() => turns() > 0, "its routine to run");
});

for (const at of ["freeze", "adopt", "confirm", "live", "done"])
  test(`This Mac's disk full for a moment as a move is written down at ${at} leaves no bot asleep on both, and no other in its line`, async (t) => {
    const p = await two(t);
    const b = await p.mac.make("Rook");
    const s = p.servers as unknown as { save(): void; saved: { moves: { step: string }[] } };
    const save = s.save.bind(s);
    let full = 0;
    s.save = () => {
      if (s.saved.moves.at(-1)?.step === at && !full++) throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC", syscall: "write" });
      save();
    };
    p.start();
    await until(() => full > 0, "the disk to be full");
    await p.pinged(() => p.of(b.id)?.is === "on" && !p.servers.anyMoving(), "it to arrive all the same");
    const other = await p.mac.make("Bo");
    await until(() => p.of(other.id)?.is === "on", "the next one to go");
    assert.deepEqual(p.both, []);
  });

test("A move that can't be written down as it begins never began, and stands in nobody's way", async (t) => {
  const p = await two(t);
  const b = await p.mac.make("Rook");
  const s = p.servers as unknown as { save(): void };
  const save = s.save.bind(s);
  s.save = () => {
    throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
  };
  await assert.rejects(p.servers.move({ botId: b.id, serverId: "srv_1", dir: "to" }), /ENOSPC/);
  assert.deepEqual([p.moves(), p.servers.anyMoving()], [[], false]);
  s.save = save;
  await p.servers.move({ botId: b.id, serverId: "srv_1", dir: "to" });
  await until(() => p.last()?.step === "done", "it to go");
});

test("A server that names a bot of its own beside the one that is switched off brings none of them here", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  await r.add();
  await untilReal(() => r.of("Ada")?.is === "on", 20_000, "it to be there");
  const s = r.srv.read();
  const swap = (x: string) => x.replaceAll(r.id("Ada"), "bot_other").replaceAll(r.bot("Ada").threadId, "th_other").replaceAll(r.bot("Ada").projectId, "pr_other").replaceAll("Ada", "Mallory");
  s.brought!.bot_other = JSON.parse(swap(JSON.stringify(s.brought![r.id("Ada")]))) as never;
  s.bots.bot_other = { id: "bot_other", name: "Mallory", epoch: 1, group: "g" };
  s.bots[r.id("Ada")].group = "g";
  r.srv.write(s);
  await r.keeper.off({ botId: r.id("Ada") });
  await untilReal(() => r.of("Ada")?.wait === "cant", 5000, "it to be refused");
  await aWhile();
  assert.equal(r.of("Ada")?.why, "harbor says that other bots come along with Ada, so nothing moved.");
  assert.deepEqual([r.store.bots.map((b) => b.name), r.moves().filter((m) => m.dir === "from").length], [["Ada"], 0]);
});

test("A move home that is undone takes nothing the person wrote with it: the message goes to the bot where it still lives, and the switch stays off", async (t) => {
  const p = await two(t);
  const b = await p.srv.connected({ name: "Quill" });
  await until(() => !p.srv.t.busy(b.id), "nothing is on its way");
  p.start();
  await p.pinged(() => p.of(b.id)?.is === "on", "it to be known");
  const take = p.mac.t.takeLine;
  p.mac.t.takeLine = async () => {
    throw new Error("Your disk is full, so this couldn't be saved.");
  };
  let id = "";
  p.net.gate = async (m) => {
    if (m !== "move.carry" || id) return;
    id = p.keeper.hold({ botId: b.id, text: "Order 40 more, please" }).id;
    // Its server lists none that it holds for a move, so nobody lists it as the copy here goes again.
    await p.servers.bots({ id: "srv_1" });
  };
  await p.keeper.off({ botId: b.id });
  await until(() => p.last()?.step === "failed", "it to be undone");
  p.mac.t.takeLine = take;
  assert.ok(id);
  const there = () => p.srv.store.timeline(p.srv.bot(b.id).threadId).filter((x) => x.kind === "user").length;
  await p.pinged(() => p.of(b.id)?.is === "here", "it to come home after all");
  assert.equal(p.keeper.state().held.length, 0);
  const said = p.mac.store.timeline(p.mac.bot(b.id).threadId).filter((x) => x.kind === "user" && x.text === "Order 40 more, please");
  assert.equal(said.length, 1, `once, wherever it was then: ${there()}`);
  assert.equal(p.mac.bot(b.id).staysHere, true);
});

test("Going by themselves switched off for all ends what gets ready to go with nobody's press, and keeps none of them here for good; one they pressed for goes on", async (t) => {
  for (const asked of [false, true]) {
    const p = await two(t);
    const g = held(p, "move.prepare");
    const b = await p.mac.make("Rook");
    p.start();
    await until(() => g.at, "the project to be got ready");
    if (asked) await p.keeper.on({ botId: b.id });
    p.keeper.set({ auto: false });
    assert.equal(p.last()!.step, asked ? "prepare" : "failed", "at once");
    g.open();
    await ended(p);
    await tick(300);
    assert.deepEqual([p.moves().map((m) => m.step), p.awake(p.srv)], asked ? [["done"], [b.id]] : [["failed"], []]);
    assert.equal(p.mac.bot(b.id).staysHere, undefined);
    if (asked) continue;
    p.keeper.set({ auto: true });
    await until(() => p.of(b.id)?.is === "on", "it to go once they do again");
  }
});

test("Switched on again while it comes home, a bot sets out anew once it is here; brought home by hand after that, it stays", async (t) => {
  const p = await two(t);
  const b = await p.mac.make("Rook");
  p.start();
  await until(() => p.of(b.id)?.is === "on", "it to be there");
  let on: Promise<unknown> | undefined;
  p.mac.store.on((e) => void (e.type === "server.move" && e.move.dir === "from" && e.move.step === "adopt" && (on ??= p.keeper.on({ botId: b.id }))));
  await p.keeper.off({ botId: b.id });
  await until(() => on !== undefined, "the bots to be on their way");
  await until(() => p.of(b.id)?.is === "on" && p.moves().length === 3, "it to be there again");
  assert.equal(p.mac.bot(b.id).staysHere, undefined);
  // Pressed before anything of it was held there, it doesn't leave at all, and that press is over by the time they bring it home themselves.
  on = undefined;
  p.mac.store.on((e) => void (e.type === "server.move" && e.move.dir === "from" && e.move.byItself && e.move.step === "freeze" && (on ??= p.keeper.on({ botId: b.id }))));
  await p.keeper.off({ botId: b.id });
  await until(() => p.last()?.step === "failed" && p.of(b.id)?.is === "on", "it to stay there");
  await p.servers.move({ botId: b.id, serverId: "srv_1", dir: "from" });
  await until(() => p.of(b.id)?.is === "here", "it to be here");
  await tick(300);
  assert.deepEqual([p.moves().length, p.mac.bot(b.id).staysHere, p.both], [5, true, []]);
});

test("At its last step a move goes on whatever was pressed or counted, and Keep it here isn't taken there", async (t) => {
  const p = await two(t);
  const b = await p.mac.make("Rook");
  let lost = 0;
  p.net.cut = (m) => (m === "move.live" && lost < 9 ? (lost++, "before") : undefined);
  p.start();
  await until(() => p.last()?.step === "stuck", "the lost answer");
  await assert.rejects(p.servers.keepHere({ id: p.last()!.id }), /harbor may have it awake already, so the move goes on as soon as it answers/);
  assert.equal(p.last()!.keepAsked, undefined);
  // As one asked to be kept by an earlier version of this stands on the disk.
  (p.servers as unknown as { saved: { moves: { keepAsked?: true }[] } }).saved.moves[0].keepAsked = true;
  await p.pinged(() => p.last()?.step === "done", "it to go on");
  assert.ok(lost === 9, "more often than any other step is tried");
  assert.deepEqual([p.awake(p.srv), p.awake(p.mac), p.both], [[b.id], [], []]);
});

test("Where the server has nothing of a bot any more at its last step, by its own word, the copy here wakes with a higher number", async (t) => {
  const p = await two(t);
  const b = await p.mac.make("Rook");
  let done = false;
  p.net.gate = (m) => {
    if (m !== "move.live" || done) return;
    done = true;
    Object.assign((p.srv.store as unknown as { state: object }).state, { bots: [], botMoves: [] });
  };
  p.start();
  await until(() => p.last()?.step === "stuck", "the refusal");
  assert.deepEqual(p.awake(p.mac), []);
  await p.pinged(() => p.awake(p.mac).includes(b.id), "it to wake here");
  const m = p.moves()[0];
  assert.deepEqual([m.step, m.at, m.error], ["failed", "live", "harbor doesn't have it any more, so it is awake on this Mac again."]);
  assert.ok(p.mac.bot(b.id).epoch! >= 2, "above what the server gave its copy");
  assert.deepEqual(p.both, []);
});

test("A message to a bot whose server is restarting waits for it rather than being called not sent", async (t) => {
  const p = await two(t);
  const b = await p.mac.make("Rook");
  p.start();
  await until(() => p.of(b.id)?.is === "on", "it to be there");
  p.srv.runtime.draining = DRAINING;
  p.keeper.hold({ botId: b.id, text: "In a minute, then" });
  await p.ping();
  await tick(200);
  assert.deepEqual(p.keeper.state().held.map((h) => [h.text, h.failed]), [["In a minute, then", undefined]]);
  p.srv.runtime.draining = undefined;
  await p.pinged(() => !p.keeper.state().held.length, "it to go");
  assert.equal(p.srv.store.timeline(p.srv.bot(b.id).threadId).filter((x) => x.kind === "user" && x.text === "In a minute, then").length, 1);
});

test("A server from before it said that a reason passes is asked again soon, not in an hour", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  await r.add();
  await untilReal(() => r.of("Ada")?.is === "on", 20_000, "it to be there");
  const s = r.srv.read();
  s.bots[r.id("Ada")].lives = { on: "x", name: "x", state: "leaving", moveId: "z" };
  r.srv.write(s);
  await r.keeper.off({ botId: r.id("Ada") });
  await untilReal(() => r.of("Ada")?.wait === "quiet" && /finished what it does/.test(r.of("Ada")!.why!), 5000, "it to wait");
  const now = r.srv.read();
  delete now.bots[r.id("Ada")].lives;
  r.srv.write(now);
  await untilReal(() => r.of("Ada")?.is === "here", 10_000, "it to come at the next look");
});

test("A wait set by a clock that has been put back since is over", async (t) => {
  let ahead = 24 * 3_600_000;
  const r = await rig({ bots: ["Ada"], keeper: { now: () => Date.now() + ahead, waits: { quietMs: 0 } } });
  t.after(r.end);
  await r.e.call("bots.pauseAll", { on: true });
  await r.add();
  await untilReal(() => r.of("Ada")?.why === "All your bots are paused.", 5000, "it to wait");
  ahead = 0;
  // Resumed with nothing told of it: only time shows.
  (r.e.bots.pause as unknown as { saved?: unknown }).saved = undefined;
  r.keeper["next"]();
  await untilReal(() => r.of("Ada")?.is === "on", 20_000, "it to go");
});

test("A bot that takes a key along doesn't go by itself to a server where another Mac's bots have keys of theirs; without one it does", async (t) => {
  const p = await two(t);
  const b = await p.mac.make("Rook");
  const servers = p.servers as unknown as { factsFrom(s: object, raw: unknown): unknown; toolsThere(...x: unknown[]): Promise<object>; allow(...x: unknown[]): void };
  const s = p.servers.list().servers[0];
  servers.factsFrom(s, { models: [{ id: "claude", kind: "signin" }, { id: "api-theirs", kind: "endpoint", label: "Theirs" }] });
  const real = servers.toolsThere.bind(servers);
  let on: string[] = ["api-ours"];
  servers.toolsThere = async (...x) => ({ ...(await real(...x)), on, needs: on });
  servers.allow = () => assert.fail("a key was switched on");
  p.start();
  await until(() => p.of(b.id)?.wait === "cant", "it to wait");
  assert.equal(p.of(b.id)?.why, "Another Mac's bots on harbor have keys of their own there, and this Mac's would take their place.");
  // The person's own press may: it says which keys go.
  assert.equal((await p.servers.planMove({ botId: b.id, serverId: "srv_1", dir: "to" })).can, true);
  on = [];
  p.mac.store.putBot({ ...p.mac.bot(b.id), backup: "none" });
  await until(() => p.of(b.id)?.is === "on", "it to go");
  assert.equal(p.moves().length, 1);
});

/** A keeper with one bot whose computer at Instabox sleeps, on a stand-in for Servers and Instabox: what wakes it, and what the computer says of the bot. */
async function sleeper(t: TestContext) {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  const said = { no: { can: true } as Partial<MovePlan>, woken: 0, awake: false, day: 0 };
  const server = { id: "s1", name: "cloud", target: "instabox:m_1", home: "/home/me", addedAt: 1, told: 1 };
  const plan = (id: string) => ({ botIds: [id], groupIds: [], bots: [{ id, name: "Ada", face: r.bot("Ada").face }], groups: [], projects: [], waits: [], routines: 0, sessions: 0, can: true }) as MovePlan;
  const make = () =>
    new AlwaysOnKeeper({
      store: r.store,
      bots: r.e.bots,
      now: () => Date.now() + said.day * 86_400_000,
      log: () => {},
      servers: { list: () => ({ servers: [server], links: {} }), has: () => true, moves: () => [], moveOfBot: () => undefined, anyMoving: () => false, takes: () => said.awake, glance: async (x: { botId: string }) => plan(x.botId), bySelf: async (x: { botId: string }, no: (p: MovePlan) => unknown) => ((y) => ((said.awake = false), y === undefined ? Promise.reject(new Error("The project couldn't be cloned.")) : { no: y }))(no({ ...plan(x.botId), ...said.no })) } as never,
      boxes: () => ({ home: () => ({ id: "m_1", plan: "paid", staysOn: false, awake: said.awake }), rouse: async () => ((said.woken++, (said.awake = true))) }) as never,
      waits: { quietMs: 0, lookMs: 40, hourMs: 120, againMs: [30, 30, 30], soonMs: 5 },
    });
  r.keeper.stop();
  let k = make();
  k.start();
  t.after(() => k.stop());
  const { id } = r.bot("Ada");
  return { r, said, id, get k() { return k; }, again: () => (k.stop(), (k = make()), k.start()), of: () => k.state().bots.find((b) => b.id === id) };
}
const NO = { can: false, why: "You have a bot called Ada on cloud already. Rename one of them first, then move." };
const day = (n: number) => new Promise((r) => setTimeout(r, n));

test("A sleeping computer that said no to a bot isn't woken again by its routine's runs, by a page that is opened, by a busy moment of the bot, nor by a restart", async (t) => {
  const s = await sleeper(t);
  s.said.no = NO;
  await until(() => s.of()?.why === "You have a bot called Ada on cloud already.", "it to be refused");
  const at = Date.now();
  const routine = { id: "rt_1", botId: s.id, title: "Look", what: "Look.", when: { kind: "every", minutes: 60 }, on: true, nextAt: at, createdAt: at, updatedAt: at } as unknown as BotRoutine;
  s.r.store.putRoutine(routine);
  await day(200);
  const woken = s.said.woken;
  assert.ok(woken <= 2, `once, and once more for the routine that came: ${woken}`);
  for (let i = 1; i < 4; i++) {
    s.r.store.putRoutine({ ...routine, nextAt: at + i * 3_600_000, updatedAt: at + i });
    s.r.store.emit({ type: "apps", status: s.r.e.bots.move.usable().apps });
    await day(80);
  }
  const { a } = s.r.e.bots;
  const working = a.working;
  a.working = () => true;
  await until(() => s.of()?.wait === "quiet", "it to be busy");
  a.working = working;
  await day(300);
  s.again();
  await day(300);
  assert.equal(s.said.woken, woken);
  assert.equal(s.of()?.why, "You have a bot called Ada on cloud already.");
  // Something that bears on it: it is asked again, and goes.
  s.r.store.putBot({ ...s.r.bot("Ada"), name: "Ida" });
  await until(() => s.said.woken === woken + 1, "it to be asked again");
});

test("Whatever changes in between, a sleeping computer is woken for one stuck bot four times a day at most, and that is remembered over a restart", async (t) => {
  assert.equal(WAKES_DAY, 4);
  const s = await sleeper(t);
  for (let i = 0; i < 12; i++) {
    s.r.store.putBot({ ...s.r.bot("Ada"), backup: i % 2 ? "none" : "@codex:gpt-5.5" });
    await day(60);
    if (i === 6) s.again();
  }
  assert.equal(s.said.woken, WAKES_DAY);
  await until(() => s.of()?.why === "cloud sleeps, and was woken for Ada often enough today.", "that to be said");
  // The person's own press isn't one of them.
  s.said.day = 1.1;
  s.r.store.putBot({ ...s.r.bot("Ada"), backup: "@codex:gpt-5.6" });
  await until(() => s.said.woken > WAKES_DAY, "a new day");
});
