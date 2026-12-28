/*
  Bots go by themselves to a computer that stays on (engine/src/always-on.ts): this Mac's real engine and moves, and a stand-in server that
  takes them whole (always-on-rig.ts). What the person was told, what they switch off or do by hand, a restart in the middle, and that it
  costs nothing where there is no computer to go to.
*/
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { BotServer, EngineEvent } from "../../contracts/src/index.ts";
import { AlwaysOnKeeper, firstSentence } from "../src/always-on.ts";
import { aWhile, makeBot, QUICK, rig, until } from "./always-on-rig.ts";
import { boot, fake, face } from "./bots-stand-in.ts";
import { dropAnswer } from "./servers-fake.ts";
import { tmpdir } from "./temp.ts";

test("With a server the person was told about, every bot goes there by itself, one at a time, each with its whole chat, and none is ever awake on both", async (t) => {
  const r = await rig();
  t.after(r.end);
  await r.talk("Ada", "Remember the harbour photo.");
  const chat = r.chat("Ada").map((x) => x.id);
  assert.ok(chat.length > 1);
  // Each takes a while there, so two at once would show.
  const real = r.servers.rpcVia.bind(r.servers);
  r.servers.rpcVia = async (id, method, params, ms) => (method === "move.prepare" ? await new Promise((f) => setTimeout(f, 400)) : undefined, real(id, method, params, ms));
  const id = await r.add();
  await until(() => r.there().length === 3, 20_000, "all three to be there");
  assert.deepEqual([r.here(), r.there()], [[], ["Ada", "Bo", "Cy"]]);
  await until(() => r.state().bots.every((b) => b.is === "on"), 5000, "the last one to be told of");
  assert.deepEqual(r.violations, []);
  assert.deepEqual(r.srv.read().brought![r.id("Ada")].items[r.bot("Ada").threadId].map((x) => x.id), chat, "its chat is whole there");
  const s = r.state();
  assert.deepEqual([s.home, s.lacks], [{ serverId: id, name: "harbor", staysOn: true }, undefined]);
  assert.deepEqual([s.went?.serverId, s.went?.name, s.went?.bots.map((b) => b.name)], [id, "harbor", ["Ada", "Bo", "Cy"]]);
  assert.ok(r.moves().every((m) => m.byItself && m.dir === "to" && m.step === "done"));
  assert.equal(r.keeper.seen(), null);
  assert.equal(r.state().went, undefined, "put away, it is said no more");
  r.again();
  assert.equal(r.state().went, undefined, "nor after a restart");
});

test("The app is told each time what it shows changed, and never the same twice", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  await r.add();
  await until(() => r.of("Ada")?.is === "on", 20_000, "it to be there");
  await aWhile();
  const said = r.events.flatMap((e) => (e.type === "alwaysOn" ? [JSON.stringify(e.state)] : []));
  assert.ok(said.length > 1);
  assert.ok(said.every((x, i) => x !== said[i - 1]), "no two in a row are the same");
  assert.equal(said.at(-1), JSON.stringify(r.state()));
  assert.ok(said.some((x) => /"is":"moving"/.test(x)));
});

test("With a server from before, whose person was never told, nothing goes until they press Keep on, and what they pressed for is no news", async (t) => {
  const r = await rig();
  t.after(r.end);
  await r.add(false);
  await aWhile();
  assert.deepEqual([r.here(), r.state().lacks, r.state().home?.name], [["Ada", "Bo", "Cy"], "told", "harbor"]);
  assert.ok(r.state().bots.every((b) => b.is === "here"));
  assert.equal(r.moves().length, 0);
  await r.keeper.on({});
  await until(() => r.there().length === 3, 20_000, "all three to be there");
  await until(() => r.state().bots.every((b) => b.is === "on"), 5000, "the last one to be told of");
  assert.equal(r.state().went, undefined);
  assert.deepEqual(r.violations, []);
});

test("Only this one, on a computer the person was never told about, takes that bot alone: the others stay, and so does one made later", async (t) => {
  const r = await rig();
  t.after(r.end);
  await r.add(false);
  await r.keeper.on({ botId: r.id("Bo") });
  await until(() => r.of("Bo")?.is === "on", 20_000, "Bo to be there");
  await makeBot(r.e, { name: "Dee" });
  await aWhile();
  assert.deepEqual([r.here(), r.there()], [["Ada", "Cy", "Dee"], ["Bo"]]);
  assert.deepEqual([r.state().lacks, r.store.settings.alwaysOn], ["off", { auto: false }]);
  // All of them, said later, is all of them.
  await r.keeper.on({});
  await until(() => r.there().length === 4, 20_000, "the others too");
  assert.equal(r.store.settings.alwaysOn, undefined);
});

test("A server forgotten and added again without the word on it takes no bot by itself", async (t) => {
  const r = await rig({ bots: [] });
  t.after(r.end);
  const id = await r.add();
  assert.ok(r.servers.list().servers[0].told);
  await r.servers.forget({ id });
  await until(() => r.state().lacks === "none", 5000, "it to be gone");
  await r.add(false);
  const now = r.servers.list().servers[0];
  assert.equal(now.told, undefined);
  await makeBot(r.e, { name: "Ada" });
  await aWhile();
  await assert.rejects(r.servers.bySelf({ botId: r.id("Ada"), serverId: now.id, dir: "to" }, () => undefined), /Nobody was told yet/);
  assert.deepEqual([r.here(), r.state().lacks], [["Ada"], "told"]);
});

test("While a server is being forgotten its way in for phones is shut first, and no bot sets out for it", async (t) => {
  const r = await rig({ bots: [] });
  t.after(r.end);
  const id = await r.add();
  const shut: string[] = [];
  let go = () => {};
  r.servers.shuts = (x) => (shut.push(x), new Promise<void>((f) => (go = f)));
  const gone = r.servers.forget({ id });
  await makeBot(r.e, { name: "Ada" });
  await aWhile();
  assert.deepEqual([shut, r.here(), r.moves().length, r.servers.has(id)], [[id], ["Ada"], 0, true]);
  go();
  await gone;
  assert.deepEqual([r.servers.has(id), r.state().lacks], [false, "none"]);
});

test("A bot switched off while it lives there comes back and stays, and what the server gives back can't undo that; switched on again, it goes", async (t) => {
  const r = await rig({ bots: ["Ada", "Bo"] });
  t.after(r.end);
  await r.add();
  await until(() => r.there().length === 2, 20_000, "both to be there");
  await until(() => r.of("Bo")?.is === "on" && r.of("Ada")?.is === "on", 5000, "both on");
  assert.equal(r.srv.read().brought![r.id("Ada")].bot.staysHere, undefined);
  const s = await r.keeper.off({ botId: r.id("Ada") });
  assert.equal(r.bot("Ada").staysHere, true, "at once, on the copy here");
  assert.equal(s.bots.find((b) => b.id === r.id("Ada"))?.is, "moving");
  assert.match(s.bots.find((b) => b.id === r.id("Ada"))!.why!, /^Ada (comes|is coming) back to this Mac/);
  assert.deepEqual(s.went?.bots.map((b) => b.name), ["Bo"], "no more among those that went");
  await until(() => r.here().includes("Ada"), 20_000, "it to be back");
  await until(() => r.of("Ada")?.is === "here", 5000, "it to stay here");
  assert.equal(r.bot("Ada").staysHere, true);
  await aWhile();
  r.again();
  await aWhile();
  assert.deepEqual([r.here(), r.there()], [["Ada"], ["Bo"]]);
  await r.keeper.on({ botId: r.id("Ada") });
  await until(() => r.there().length === 2, 20_000, "it to go again");
  assert.equal(r.bot("Ada").staysHere, undefined);
  assert.deepEqual(r.violations, []);
});

test("A bot that is busy there when it is switched off comes back once it is done, and one that was made there comes too", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  await r.add();
  await until(() => r.of("Ada")?.is === "on", 20_000, "it to be there");
  const st = r.srv.read();
  st.busy = "Ada is speaking now. Wait for its turn to end, then move it.";
  r.srv.write(st);
  await r.keeper.off({ botId: r.id("Ada") });
  await until(() => r.of("Ada")?.why === "Ada comes back to this Mac once it has finished what it does now.", 5000, "the wait to be said");
  assert.deepEqual([r.of("Ada")?.is, r.of("Ada")?.wait, r.moves().length], ["moving", "quiet", 1]);
  const now = r.srv.read();
  delete now.busy;
  // One the server knows alone: made there, with a chat this Mac never had.
  const ada = now.brought![r.id("Ada")];
  const mine = structuredClone(ada);
  const swap = (x: string) => x.replaceAll(r.id("Ada"), "b_quill").replaceAll(r.bot("Ada").threadId, "th_quill").replaceAll(r.bot("Ada").projectId, "p_quill").replaceAll('"Ada"', '"Quill"').replace(/"id":"it_/g, '"id":"it_q');
  now.brought!.b_quill = JSON.parse(swap(JSON.stringify(mine))) as typeof mine;
  now.bots.b_quill = { id: "b_quill", name: "Quill", epoch: 1 };
  r.srv.write(now);
  await until(() => r.here().includes("Ada"), 20_000, "it to be back");
  await until(() => r.state().bots.some((b) => b.id === "b_quill" && b.is === "on"), 5000, "the one made there to be known");
  await r.keeper.off({ botId: "b_quill" });
  await until(() => r.here().includes("Quill"), 20_000, "the one made there to come");
  await until(() => r.state().bots.find((b) => b.id === "b_quill")?.is === "here", 5000, "it to stay");
  assert.deepEqual([r.there(), r.violations], [[], []]);
});

test("A bot the person brings back by hand stays, and one they move there by hand is no longer one that stays", async (t) => {
  const r = await rig({ bots: ["Ada", "Bo"] });
  t.after(r.end);
  const serverId = await r.add();
  await until(() => r.there().length === 2, 20_000, "both to be there");
  await until(() => !r.servers.anyMoving(), 5000, "the last move to end");
  await r.servers.move({ botId: r.id("Ada"), serverId, dir: "from" });
  await until(() => r.of("Ada")?.is === "here", 20_000, "it to be back");
  await aWhile();
  assert.deepEqual([r.here(), r.bot("Ada").staysHere], [["Ada"], true]);
  await r.servers.move({ botId: r.id("Ada"), serverId, dir: "to" });
  assert.equal(r.bot("Ada").staysHere, undefined);
  await until(() => r.of("Ada")?.is === "on", 20_000, "it to be there again");
});

test("Keep it here and Take it back anyway on a move that went by itself are the person's word: that bot doesn't set out again", async (t) => {
  const r = await rig({ bots: ["Ada", "Bo"] });
  t.after(r.end);
  // Its project is got ready for as long as the test wants, and then the answer to the hand-over is lost.
  let go = () => {};
  const rpc = () => {
    const real = r.servers.rpcVia.bind(r.servers);
    r.servers.rpcVia = (id, method, params, ms) => (method === "move.prepare" ? new Promise<void>((f) => (go = f)).then(() => real(id, method, params, ms)) : real(id, method, params, ms));
  };
  rpc();
  await r.add();
  const first = await until(() => r.moves().find((m) => m.step === "prepare"), 20_000, "the first to set out");
  await until(() => r.of("Ada")?.is === "moving", 2000, "it to be shown as on its way");
  assert.equal((await r.keeper.off({ botId: first.botId })).bots.find((b) => b.id === first.botId)?.is, "here", "switched off with nothing held yet, it stays where it is");
  assert.equal(r.moves().find((m) => m.id === first.id)?.step, "failed");
  go();
  const second = await until(() => r.moves().find((m) => m.step === "prepare" && m.id !== first.id), 20_000, "the next to set out");
  dropAnswer(r.f.liner, "move.adopt", "after");
  go();
  await until(() => r.moves().find((m) => m.id === second.id)?.step === "stuck", 20_000, "the lost answer");
  assert.equal(r.of("Bo")?.is, "moving", "it is the person's to settle");
  await r.servers.takeBack({ id: second.id });
  await aWhile();
  assert.deepEqual([r.here(), r.moves().length], [["Ada", "Bo"], 2]);
  assert.ok(r.bot("Ada").staysHere && r.bot("Bo").staysHere);
});

test("A bot made here while there is a home goes there by itself soon after", async (t) => {
  const r = await rig({ bots: [] });
  t.after(r.end);
  await r.add();
  await aWhile();
  assert.equal(r.state().home?.name, "harbor");
  await makeBot(r.e, { name: "Dee" });
  await until(() => r.of("Dee")?.is === "on", 20_000, "it to be there");
  assert.deepEqual(r.state().went?.bots.map((b) => b.name), ["Dee"]);
});

test("Liner Code stopped in the middle of a move finishes that one and then sends the others, with none awake on both", async (t) => {
  const r = await rig();
  t.after(r.end);
  const real = r.store.emit.bind(r.store);
  // Stopped as the bot is held here and not yet there.
  const cut = new Promise<void>((done) => {
    r.store.emit = (e: EngineEvent) => {
      real(e);
      if (e.type === "server.move" && e.move.step === "adopt") (r.stopMac(), done());
    };
  });
  void r.add().catch(() => {});
  await cut;
  assert.equal(r.moves().at(-1)?.step, "adopt");
  r.store.flush();
  r.startMac();
  await until(() => r.there().length === 3, 30_000, "all three to be there");
  await until(() => r.state().bots.every((b) => b.is === "on"), 5000, "the last one to be told of");
  assert.deepEqual([r.here(), r.violations], [[], []]);
});

test("While all bots are paused none goes, and each goes once they are resumed", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  await r.e.call("bots.pauseAll", { on: true });
  await r.add();
  await until(() => r.of("Ada")?.why === "All your bots are paused.", 5000, "the wait to be said");
  await aWhile();
  assert.deepEqual([r.here(), r.moves().length, r.of("Ada")?.wait], [["Ada"], 0, "quiet"]);
  await r.e.call("bots.pauseAll", { on: false });
  await until(() => r.of("Ada")?.is === "on", 20_000, "it to go");
});

test("With no computer in the list nothing is asked, timed or told, whatever the bots do", async (t) => {
  const fk = fake();
  t.after(fk.restore);
  const e = boot(realpathSync(mkdtempSync(join(tmpdir(), "lc-always-none-"))));
  const asked: string[] = [];
  const servers = { list: () => ({ servers: [], links: {} }), moves: () => [], anyMoving: () => (asked.push("anyMoving"), false), bySelf: () => asked.push("bySelf"), glance: () => asked.push("glance") } as never;
  const plan = mock.method(e.bots.move, "plan");
  // Timers this file sets, told by who asked: the engine has its own.
  const real = globalThis.setTimeout;
  let timers = 0;
  mock.method(globalThis, "setTimeout", ((f: () => void, ms?: number) => ((/always-on\.ts/.test(new Error().stack ?? "") ? timers++ : 0), real(f, ms))) as typeof setTimeout);
  t.after(() => mock.restoreAll());
  const told: EngineEvent[] = [];
  e.store.on((x) => void (x.type === "alwaysOn" && told.push(x)));
  const keeper = new AlwaysOnKeeper({ store: e.store, servers, bots: e.bots, boxes: () => (asked.push("boxes"), undefined), waits: QUICK });
  keeper.start();
  t.after(() => keeper.stop());
  const bot = await makeBot(e, { name: "Ada" });
  await e.call("thread.send", { id: bot.threadId, text: "Hello" });
  await e.call("bots.update", { id: bot.id, name: "Ida", face });
  e.store.setSettings({ name: "Me" });
  await aWhile();
  assert.deepEqual([timers, asked, plan.mock.callCount(), told], [0, [], 0, []]);
  // Asked for, it says how things are.
  assert.deepEqual(keeper.state(), { lacks: "none", bots: [{ id: bot.id, is: "here" }], held: [] });
});

/** A keeper over servers and Instabox computers that are only said to be there: for which of them is the home. */
function homes(t: { after: (f: () => void) => void }, servers: Partial<BotServer>[], boxes: Record<string, { plan: "free" | "paid" | "unknown"; staysOn?: boolean }> = {}) {
  const fk = fake();
  t.after(fk.restore);
  const e = boot(realpathSync(mkdtempSync(join(tmpdir(), "lc-always-home-"))));
  const asked: string[] = [];
  const list = servers.map((s) => ({ target: s.name, home: "/home/me", told: 1, ...s }) as BotServer);
  const keeper = new AlwaysOnKeeper({
    store: e.store,
    bots: e.bots,
    servers: { list: () => ({ servers: structuredClone(list), links: {} }), has: (id: string) => list.some((s) => s.id === id), moves: () => [], moveOfBot: () => undefined, anyMoving: () => false, takes: (id: string) => (asked.push(id), false), tell: (id: string) => void (list.find((s) => s.id === id)!.told = 2) } as never,
    boxes: () => ({ home: (id: string) => boxes[id] && { id: `m_${id}`, awake: false, staysOn: false, ...boxes[id] } }) as never,
    waits: QUICK,
  });
  t.after(() => keeper.stop());
  const home = () => ((s) => [s.home?.name, s.lacks])(keeper.state());
  return { e, keeper, list, boxes, home, asked };
}

test("As Liner Code starts, the bots here are looked at once with nothing having happened, and those that wait for nothing but time again and again", async (t) => {
  const h = homes(t, [{ id: "s1", name: "harbor", addedAt: 1 }]);
  await makeBot(h.e, { name: "Ada" });
  await aWhile();
  h.keeper.start();
  const why = () => h.keeper.state().bots[0].why;
  await until(why, 2000, "it to be looked at");
  assert.equal(why(), "harbor can't be reached right now.");
  await new Promise((f) => setTimeout(f, 50));
  const n = h.asked.length;
  await until(() => h.asked.length >= n + 2, 2000, "two more looks");
});

test("Of two computers the first that suits is the home, by when each was added, until the person picks the other", async (t) => {
  const h = homes(t, [{ id: "s2", name: "port", addedAt: 2 }, { id: "s1", name: "harbor", addedAt: 1 }]);
  assert.deepEqual(h.home(), ["harbor", undefined]);
  h.keeper.set({ serverId: "s2" });
  assert.deepEqual(h.home(), ["port", undefined]);
  assert.throws(() => h.keeper.set({ serverId: "s9" }), /isn't in Liner Code's list/);
  h.keeper.set({ serverId: "" });
  await h.keeper.on({ serverId: "s1" });
  assert.equal(h.e.store.settings.alwaysOn, undefined, "named as it is anyway, it isn't picked");
  await h.keeper.on({ serverId: "s2" });
  assert.deepEqual(h.home(), ["port", undefined]);
  h.keeper.set({ serverId: "" });
  assert.deepEqual([h.home(), h.e.store.settings.alwaysOn], [["harbor", undefined], undefined]);
});

test("A server of the person's own comes before a computer on Instabox's free plan, and after a paid one that was there first", (t) => {
  const h = homes(t, [{ id: "s1", name: "cloud", addedAt: 1 }, { id: "s2", name: "harbor", addedAt: 2 }], { s1: { plan: "free" } });
  assert.deepEqual(h.home(), ["harbor", undefined]);
  h.boxes.s1.plan = "paid";
  assert.deepEqual(h.home(), ["cloud", undefined]);
  assert.deepEqual(h.keeper.state().home, { serverId: "s1", name: "cloud", staysOn: false, box: "m_s1" });
});

test("A computer that bots went to by themselves stays the home, whatever is added or changes after", async (t) => {
  const h = homes(t, [{ id: "s1", name: "cloud", addedAt: 1 }, { id: "s2", name: "harbor", addedAt: 2 }], { s1: { plan: "paid" } });
  h.keeper.start();
  h.e.store.emit({ type: "server.move", move: { id: "mv_1", serverId: "s2", dir: "to", botId: "b1", botIds: ["b1"], groupIds: [], byItself: true, step: "done", createdAt: 1, updatedAt: 1 } });
  assert.deepEqual(h.home(), ["harbor", undefined]);
});

test("On the free plan alone, the home is named with what it lacks, and what the person was told or switched off is said after that", (t) => {
  const h = homes(t, [{ id: "s1", name: "cloud", addedAt: 1, told: undefined }], { s1: { plan: "free" } });
  assert.deepEqual(h.home(), ["cloud", "plan"]);
  h.boxes.s1.plan = "paid";
  assert.deepEqual(h.home(), ["cloud", "told"]);
  h.keeper.set({ auto: false });
  assert.deepEqual(h.home(), ["cloud", "off"]);
  h.keeper.set({ auto: true });
  assert.deepEqual(h.home(), ["cloud", "told"]);
});

test("A bot the person kept on by itself goes to the computer they said that of, and never to another they weren't told about; asked for the only bot there is, all may go", async (t) => {
  const h = homes(t, [{ id: "s1", name: "harbor", addedAt: 1, told: undefined }]);
  const ada = await makeBot(h.e, { name: "Ada" });
  await h.keeper.on({ botId: ada.id });
  assert.deepEqual([h.home(), h.e.store.settings.alwaysOn, h.list[0].told], [["harbor", undefined], undefined, 2]);
  delete h.list[0].told;
  const bo = await makeBot(h.e, { name: "Bo" });
  await h.keeper.on({ botId: bo.id });
  const is = () => h.keeper.state().bots.map((b) => b.is);
  assert.deepEqual([h.home(), is()], [["harbor", "off"], ["waits", "waits"]]);
  // Another in its place, which nobody was told about.
  h.list.splice(0, 1, { ...h.list[0], id: "s2", name: "port", told: undefined });
  assert.deepEqual([h.home(), is()], [["port", "off"], ["here", "here"]]);
});

test("Saving settings leaves Always on as it is: which computers there are is asked where it is set", async (t) => {
  const h = homes(t, [{ id: "s1", name: "harbor", addedAt: 1 }]);
  h.keeper.set({ auto: false });
  await h.e.call("settings.save", { alwaysOn: { serverId: "s_gone" }, name: "Me" });
  assert.deepEqual([h.e.store.settings.alwaysOn, h.e.store.settings.name], [{ auto: false }, "Me"]);
});

test("Why a bot waits is the first sentence of the refusal, also where a name or a title has a full stop in it", () => {
  assert.equal(firstSentence("“app” has no remote the server can clone. Push it first."), "“app” has no remote the server can clone.");
  assert.equal(firstSentence("Dr. Who is speaking now. Wait for its turn to end, then move it.", ["Dr. Who"]), "Dr. Who is speaking now.");
  assert.equal(firstSentence("“Look at v1. Then rest” is due now. Try again in a minute."), "“Look at v1. Then rest” is due now.");
  assert.equal(firstSentence("Codex 0.2 isn't on harbor yet"), "Codex 0.2 isn't on harbor yet.");
});
