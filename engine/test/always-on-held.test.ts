/*
  What the person writes to a bot on its way (engine/src/always-on.ts hold): kept here, sent once and in order where the bot ends up, and
  never twice by itself when an answer is lost or Liner Code stops in the middle. Against the stand-in server (always-on-rig.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { HELD_MAX } from "../src/always-on.ts";
import { aWhile, rig, until, type Rig } from "./always-on-rig.ts";
import { dropAnswer } from "./servers-fake.ts";

/** Holds a move of the server's half at `method` until `go`; `began` once it is there. */
function gate(r: Rig, method: string) {
  let go = () => {};
  let came = () => {};
  const began = new Promise<void>((f) => (came = f));
  const wait = new Promise<void>((f) => (go = f));
  const real = r.servers.rpcVia.bind(r.servers);
  r.servers.rpcVia = async (id, m, params, ms) => {
    if (m === method) (came(), await wait);
    return real(id, m, params, ms);
  };
  return { began, go };
}
const mine = (r: Rig, name: string) => r.chat(name).flatMap((x) => (x.kind === "user" ? [x.text] : []));

test("Messages written to a bot on its way are kept, and go in order, each once and with its files, as it has arrived", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  const { threadId } = r.bot("Ada");
  const g = gate(r, "move.adopt");
  void r.add().catch(() => {});
  await g.began;
  assert.equal(r.bot("Ada").lives?.state, "leaving");
  // Any other way in still says no, as before.
  await assert.rejects(r.e.call("thread.send", { id: threadId, text: "Hello?" }), /Ada is moving to harbor now/);
  const files = [{ name: "photo.png", data: "aGFyYm91cg==" }];
  const one = r.keeper.hold({ botId: r.id("Ada"), text: "First" });
  r.keeper.hold({ botId: r.id("Ada"), text: "Second", files });
  r.keeper.hold({ botId: r.id("Ada"), text: "Third" });
  assert.deepEqual(r.state().held.map((h) => [h.botId, h.text, h.failed]), ["First", "Second", "Third"].map((x) => [r.id("Ada"), x, undefined]));
  assert.equal(r.state().held[0].id, one.id);
  const file = join(r.f.macLiner, "always-on.json");
  const folder = join(r.f.macLiner, "always-on");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(folder).map((f) => statSync(join(folder, f)).mode & 0o777), [0o600]);
  assert.equal(statSync(folder).mode & 0o777, 0o700);
  await aWhile();
  assert.deepEqual(r.sent(), [], "nothing goes while it is on its way");
  g.go();
  await until(() => !r.state().held.length, 20_000, "them to go");
  assert.deepEqual(r.sent().map((x) => [x.id, x.text, x.files]), [[threadId, "First", undefined], [threadId, "Second", files], [threadId, "Third", undefined]]);
  assert.deepEqual([readdirSync(folder), /First|Second|Third/.test(readFileSync(file, "utf8"))], [[], false], "nothing of them is left here");
  await aWhile();
  assert.equal(r.sent().length, 3);
});

test("Where the move is undone, what was written meanwhile goes to the bot here, in order", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  const g = gate(r, "move.adopt");
  void r.add().catch(() => {});
  await g.began;
  r.keeper.hold({ botId: r.id("Ada"), text: "First" });
  r.keeper.hold({ botId: r.id("Ada"), text: "Second" });
  r.srv.failNext("adopt");
  g.go();
  const m = await until(() => r.moves().find((x) => x.step === "stuck"), 20_000, "the refusal");
  await aWhile();
  assert.deepEqual([r.state().held.length, mine(r, "Ada")], [2, []], "while the person hasn't settled it, they wait");
  await r.servers.keepHere({ id: m.id });
  await until(() => !r.state().held.length, 10_000, "them to go");
  await until(() => mine(r, "Ada").length === 2, 10_000, "both to be in the chat");
  assert.deepEqual([mine(r, "Ada"), r.sent()], [["First", "Second"], []]);
});

test("A message whose answer was lost is said not to be sent, never goes again by itself, and goes or is taken out on the person's press", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  await r.add();
  await until(() => r.of("Ada")?.is === "on", 20_000, "it to be there");
  dropAnswer(r.f.liner, "thread.send", "after");
  const { id } = r.keeper.hold({ botId: r.id("Ada"), text: "Post it" });
  const h = await until(() => r.state().held.find((x) => x.failed), 10_000, "the lost answer");
  assert.equal(h.failed, "harbor didn't say whether it got this.");
  await until(() => r.servers.takes(r.state().home!.serverId), 10_000, "the server to answer again");
  await aWhile();
  r.again();
  await until(() => r.servers.takes(r.state().home!.serverId), 10_000, "the server to answer again");
  await aWhile();
  assert.deepEqual([r.sent().map((x) => x.text), r.state().held.map((x) => x.id)], [["Post it"], [id]]);
  // What came after it isn't kept back by it.
  r.keeper.hold({ botId: r.id("Ada"), text: "And this" });
  await until(() => r.sent().length === 2, 10_000, "the next one");
  r.keeper.held({ id, do: "send" });
  await until(() => !r.state().held.length, 10_000, "it to go on their press");
  assert.deepEqual(r.sent().map((x) => x.text), ["Post it", "And this", "Post it"]);
  dropAnswer(r.f.liner, "thread.send", "before");
  const again = r.keeper.hold({ botId: r.id("Ada"), text: "Never mind" });
  await until(() => r.state().held[0]?.failed, 10_000, "the lost answer");
  r.keeper.held({ id: again.id, do: "drop" });
  assert.deepEqual(r.state().held, []);
  assert.throws(() => r.keeper.held({ id: again.id, do: "send" }), /doesn't wait any more/);
});

test("Liner Code stopped with a message on its way doesn't send it again as it starts; one that hadn't left yet goes", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  await r.add();
  await until(() => r.of("Ada")?.is === "on", 20_000, "it to be there");
  const g = gate(r, "thread.send");
  const a = r.keeper.hold({ botId: r.id("Ada"), text: "On its way" });
  await g.began;
  r.keeper.hold({ botId: r.id("Ada"), text: "Behind it", files: [{ name: "a.txt", data: "YQ==" }] });
  assert.throws(() => r.keeper.held({ id: a.id, do: "drop" }), /on its way now/);
  r.store.flush();
  r.again();
  await until(() => r.sent().length === 1, 15_000, "the other one to go");
  await aWhile();
  assert.deepEqual(r.sent().map((x) => [x.text, x.files?.length]), [["Behind it", 1]]);
  assert.deepEqual(r.state().held.map((h) => [h.id, h.failed]), [[a.id, "Liner Code stopped while this was on its way, so it may have arrived."]]);
});

test("A message for a bot whose server answers no more waits here, and goes as it does", async (t) => {
  const r = await rig({ bots: ["Ada"] });
  t.after(r.end);
  await r.add();
  await until(() => r.of("Ada")?.is === "on", 20_000, "it to be there");
  r.f.killEngine();
  await until(() => !r.servers.connected(r.state().home!.serverId), 10_000, "it to be away");
  r.keeper.hold({ botId: r.id("Ada"), text: "When you are back" });
  await aWhile();
  assert.deepEqual([r.state().held.length, r.state().held[0].failed], [1, undefined]);
  r.startServer();
  await until(() => !r.state().held.length, 15_000, "it to go");
  assert.deepEqual(r.sent().map((x) => x.text), ["When you are back"]);
});

test("What a bot's chat refuses in words is said with those, and what isn't a message, or is one too many, isn't taken", async (t) => {
  const r = await rig({ bots: ["Ada", "Bo"] });
  t.after(r.end);
  const g = gate(r, "move.adopt");
  void r.add().catch(() => {});
  await g.began;
  const botId = r.id("Ada");
  for (let i = 0; i < HELD_MAX; i++) r.keeper.hold({ botId, text: `Message ${i}` });
  assert.throws(() => r.keeper.hold({ botId, text: "One too many" }), /20 messages wait for Ada already/);
  assert.throws(() => r.keeper.hold({ botId, text: "  " }), /nothing to send/);
  assert.throws(() => r.keeper.hold({ botId, text: "x", files: [{ name: "a" } as never] }), /isn't a message/);
  assert.throws(() => r.keeper.hold({ botId: "b_none", text: "x" }), /no such bot/);
  assert.equal(r.state().held.length, HELD_MAX);
  assert.ok(!existsSync(join(r.f.macLiner, "always-on")), "no file of one that wasn't taken");
  // One that lives here all the same is written to at once: the window may be a moment behind.
  r.keeper.hold({ botId: r.id("Bo"), text: "You too" });
  await until(() => mine(r, "Bo").includes("You too"), 10_000, "it to be in Bo's chat");
  const st = r.srv.read();
  st.fail = { ...(st.fail ?? {}), send: 1 };
  r.srv.write(st);
  g.go();
  await until(() => r.sent().length === HELD_MAX - 1, 20_000, "the rest to go");
  await until(() => r.state().held.length === 1, 5000, "one to be left");
  assert.deepEqual(r.state().held.map((h) => [h.text, h.failed]), [["Message 0", "harbor refused send."]]);
});
