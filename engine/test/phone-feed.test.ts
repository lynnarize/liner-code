/*
  What a phone reads and hears (engine/src/phone/feed.ts): the list, a chat, and what happens in them, numbered, so that a phone that was
  away gets what it missed or is told to read again. The engine is real, with Claude Code faked.
  Run with `node --test engine/test/phone-feed.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bot, Item, PhoneEvent, PhoneItem } from "../../contracts/src/index.ts";
import { boot, fake, makeBot, phoneRig, tick, until, type Rig } from "./phone-rig.ts";
import { Gates } from "./bots-stand-in.ts";

const words = (p: PhoneItem) => ("text" in p ? p.text : p.kind);
const isItem = (e: PhoneEvent): e is Extract<PhoneEvent, { type: "item" }> => e.type === "item";
let n = 0;
const say = (text: string, o: Partial<Extract<Item, { kind: "text" }>> = {}): Item => ({ id: `t${++n}`, turn: 1, at: Date.now(), kind: "text", text, streaming: false, ...o });
const talk = async (r: Rig, b: Bot, text: string) => {
  const was = r.e.store.thread(b.threadId).turns;
  await r.e.call("thread.send", { id: b.threadId, text });
  await until(() => r.e.store.thread(b.threadId).turns > was && !r.e.runtime.isRunning(b.threadId), "the turn to end");
};

test("The list has the bots that live here, and those on the Mac by name and face alone", async () => {
  const f = fake();
  const r = await phoneRig();
  const a = await makeBot(r.e, { name: "Social" });
  const hidden = await makeBot(r.e, { name: "Quiet" });
  const gone = await makeBot(r.e, { name: "Gone" });
  const moving = await makeBot(r.e, { name: "Moving" });
  r.e.store.putBot({ ...r.e.store.bot(hidden.id), hidden: true });
  r.e.store.putBot({ ...r.e.store.bot(gone.id), lives: { on: "mac", name: "this Mac", state: "gone", moveId: "m", at: 1 } });
  r.e.store.putBot({ ...r.e.store.bot(moving.id), lives: { on: "mac", name: "this Mac", state: "arriving", moveId: "m", at: 1 } });
  const cookie = await r.pair();
  r.door.others({ bots: [{ id: gone.id, name: "Gone", face: gone.face }, { id: "bot_mac", name: "Nova\u202e", face: { shape: "ghost", tint: "teal" }, job: "secret" } as never, { id: "x", name: "Bad", face: { shape: "evil", tint: "teal" } } as never, { id: a.id, name: "Old name", face: a.face }], language: "id", computer: "harbor" });
  await talk(r, a, "Plan a week");
  const s = await r.state(cookie);
  assert.equal(s.v, 1);
  assert.equal(s.computer, "harbor");
  assert.equal(s.language, "id");
  assert.deepEqual(s.bots.map((b) => [b.name, b.now]), [["Social", "idle"], ["Moving", "away"], ["Gone", "away"], ["Nova", "away"]]);
  assert.equal(s.bots[0].last, "Done.");
  assert.deepEqual(Object.keys(s.bots[3]).sort(), ["face", "id", "name", "now"]);
  const all = JSON.stringify(s);
  for (const no of ["job", "secret", "threadId", "projectId", "agent", "Look after the tests", r.e.home]) assert.equal(all.includes(no), false, no);
  for (const id of [hidden.id, gone.id, moving.id, "bot_mac", "nobody", ""]) assert.equal((await r.hit("GET", `/p/chat?bot=${id}`, { cookie })).status, 404, id);
  await r.stop();
  f.restore();
});

test("A phone hears a message go in, the answer as it is written, and the bot at work and at rest", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink) => {
    sink.text("Three posts ");
    await tick(60);
    sink.text("and one thread");
    await gates.wait();
    sink.text(".");
  });
  const r = await phoneRig();
  const b = await makeBot(r.e, { name: "Social" });
  await tick(50);
  const cookie = await r.pair();
  const s = await r.state(cookie);
  const h = await r.hear(cookie, s.seq);
  assert.equal(h.first.length, 1000, "a browser that holds small pieces back begins at once");
  void r.e.call("thread.send", { id: b.threadId, text: "Plan a week" });
  await h.until((e) => isItem(e) && e.item.kind === "me" && e.item.text === "Plan a week", "the message");
  const part = await h.until((e) => isItem(e) && e.item.kind === "bot", "the first words");
  assert.deepEqual(isItem(part) && [part.item.kind === "bot" && part.item.writing, part.bot], [true, b.id]);
  await h.until((e) => e.type === "bots" && e.bots[0].now === "working", "at work");
  gates.open();
  const last = await h.until((e) => isItem(e) && e.item.kind === "bot" && !e.item.writing, "the whole answer");
  assert.equal(isItem(last) && words(last.item), "Three posts and one thread.");
  await h.until((e) => e.type === "bots" && e.bots[0].now === "idle" && e.bots[0].last === "Three posts and one thread.", "at rest");
  const seqs = h.events.map((e) => e.seq);
  assert.deepEqual(seqs, [...new Set(seqs)].sort((x, y) => x - y), "each with a number of its own, going up");
  assert.ok(seqs[0] > s.seq);
  assert.ok(h.events.every((e) => e.type !== "again"));
  h.close();
  await r.stop();
  f.restore();
});

test("An answer that streams a thousand pieces reaches a phone in a few, each whole", async () => {
  const f = fake();
  const r = await phoneRig({ options: { waits: { gatherMs: 100 } } });
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  const h = await r.hear(cookie, (await r.state(cookie)).seq);
  const it = say("", { streaming: true });
  r.put(b, it);
  for (let i = 0; i < 1000; i++) {
    r.e.store.appendText(b.threadId, it.id, `word${i} `);
    if (i % 100 === 0) await tick(20);
  }
  r.put(b, { ...(r.e.store.item(b.threadId, it.id) as Extract<Item, { kind: "text" }>), streaming: false });
  await h.until((e) => isItem(e) && e.item.kind === "bot" && !e.item.writing, "the end");
  const pieces = h.events.filter(isItem).filter((e) => e.item.id === it.id);
  assert.ok(pieces.length >= 2 && pieces.length <= 12, `${pieces.length} pieces`);
  for (const p of pieces) assert.match(words(p.item), /^word0 .*word\d+$/, "from its beginning to a whole word");
  h.close();
  await r.stop();
  f.restore();
});

test("A phone that was away hears just what it missed, each thing as it is now and once", async () => {
  const f = fake();
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  const one = await r.hear(cookie, (await r.state(cookie)).seq);
  r.put(b, say("First"));
  const first = await one.until((e) => isItem(e) && words(e.item) === "First", "the first");
  one.close();
  const q: Item = { id: "q1", turn: 1, at: Date.now(), kind: "question", questions: [{ question: "Go on?", options: [{ label: "Yes" }] }], state: "asking" };
  r.put(b, q);
  await tick(40);
  r.put(b, { ...q, state: "answered", answers: { "Go on?": "Yes" } } as Item);
  r.put(b, say("Second"));
  await tick(40);
  const two = await r.hear(cookie, first.seq);
  await two.until((e) => isItem(e) && words(e.item) === "Second", "the rest");
  const items = two.events.filter(isItem);
  assert.deepEqual(items.map((e) => e.item.id === "q1" ? "q1" : words(e.item)), ["q1", "Second"]);
  assert.equal(items[0].item.kind === "ask" && items[0].item.open, false, "answered meanwhile");
  two.close();
  await r.stop();
  f.restore();
});

test("A number that is too old, from another run, not yet given or no number at all means: read again", async () => {
  const f = fake();
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  const { seq } = await r.state(cookie);
  for (const since of [0, 1, seq - 10_000, seq + 1000, "x", "-1", "9".repeat(30), "1e3"]) {
    const h = await r.hear(cookie, since);
    const e = await h.until(() => true, `an answer to ${since}`);
    assert.equal(e.type, "again", String(since));
    h.close();
    await tick(5);
  }
  // More than is kept: the oldest are let go of, and whoever is behind them reads again.
  for (let i = 0; i < 700; i++) {
    r.put(b, say(`Line ${i}`));
    if (i % 50 === 0) (r.door as unknown as { feed: { flush(): void } }).feed.flush();
  }
  await tick(60);
  const h = await r.hear(cookie, seq);
  assert.equal((await h.until(() => true, "an answer")).type, "again");
  r.put(b, say("After that"));
  await h.until((e) => isItem(e) && words(e.item) === "After that", "it goes on from there");
  h.close();
  await r.stop();
  // The next run begins above every number of this one, also with a clock that was put back an hour.
  const last = (await phoneRigAgain(r, () => Date.now() - 3_600_000)).seq;
  assert.ok(last > seq + 700, "no number is given twice");
  f.restore();
});
/** The same home opened once more, with a clock of its own. */
async function phoneRigAgain(r: Rig, now: () => number) {
  const door = r.make({ now });
  await door.start();
  const { seq } = (door as unknown as { feed: { seq: number } }).feed;
  await door.stop();
  return { seq };
}

test("What a wake said and then turned out to be quiet about goes again, and a chat put in place of another is read anew", async () => {
  const f = fake();
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  const h = await r.hear(cookie, (await r.state(cookie)).seq);
  const turn = { id: "turn7", turn: 7, at: Date.now(), kind: "turn", agent: "x", model: "claude:x", status: "running", wake: { runId: "r1" } } as unknown as Item;
  r.put(b, turn);
  const it = say("Looking at the news", { turn: 7 });
  r.put(b, it);
  await h.until((e) => isItem(e) && e.item.id === it.id, "its words");
  r.put(b, { ...turn, status: "done", wake: { runId: "r1", quiet: true } } as Item);
  const gone = await h.until((e) => e.type === "gone", "them gone");
  assert.equal(gone.type === "gone" && gone.id, it.id);
  assert.equal((await r.chat(cookie, b.id)).items.some((x) => x.id === it.id), false);
  r.e.store.putTimeline(b.threadId, [say("Another chat")]);
  await h.until((e) => e.type === "again", "to read again");
  assert.deepEqual((await r.chat(cookie, b.id)).items.map(words), ["Another chat"]);
  h.close();
  await r.stop();
  f.restore();
});

test("A chat has older pages, and nothing of a session, a path or a tool in any of them", async () => {
  const f = fake((_t, sink) => {
    sink.tool({ key: "k", tool: "Bash", toolKind: "exec", title: "cat /home/ana/.ssh/id", input: "SECRET-INPUT", output: "SECRET-OUTPUT", status: "done" });
    sink.text("Done.");
  });
  const r = await phoneRig();
  const b = await makeBot(r.e);
  await talk(r, b, "Hello");
  for (let i = 0; i < 90; i++) r.put(b, say(`Line ${i}`));
  const cookie = await r.pair();
  const first = await r.chat(cookie, b.id);
  assert.equal(first.items.length, 40);
  assert.equal(first.more, true);
  assert.equal(first.bot.id, b.id);
  const second = await r.chat(cookie, b.id, first.items[0].id);
  const third = await r.chat(cookie, b.id, second.items[0].id);
  assert.equal(third.more, false);
  const all = [...third.items, ...second.items, ...first.items];
  assert.equal(new Set(all.map((x) => x.id)).size, all.length);
  assert.deepEqual(all.slice(-90).map(words), Array.from({ length: 90 }, (_x, i) => `Line ${i}`));
  assert.ok(all.some((x) => words(x) === "Hello"));
  for (const no of ["SECRET", ".ssh", "Bash", r.e.home, "claude"]) assert.equal(JSON.stringify([first, second, third]).includes(no), false, no);
  await r.stop();
  f.restore();
});

test("A stream says now and then that it is there, ends after its time, and only so many stand open for one phone", async () => {
  const f = fake();
  const r = await phoneRig({ options: { waits: { gatherMs: 10, beatMs: 20, streamMs: 250 } } });
  const cookie = await r.pair();
  const { seq } = await r.state(cookie);
  const h = await r.hear(cookie, seq);
  await until(() => h.beats() >= 3, "a few beats");
  await until(() => h.ended(), "its end");
  const all: Awaited<ReturnType<typeof r.hear>>[] = [];
  const s = await phoneRig();
  const c = await s.pair();
  for (let i = 0; i < 6; i++) all.push(await s.hear(c, 0));
  await until(() => all.filter((x) => x.ended()).length === 2, "the two oldest to end");
  assert.deepEqual(all.map((x) => x.ended()), [true, true, false, false, false, false]);
  await r.stop();
  await s.stop();
  f.restore();
});

test("A phone that stops reading is let go of rather than kept for", async () => {
  const f = fake();
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  const { seq } = await r.state(cookie);
  const { request } = await import("node:http");
  let closed = false;
  const req = request({ host: "127.0.0.1", port: r.port, path: `/p/events?since=${seq}`, headers: { host: "phone.example.test", cookie }, agent: false }, (res) => {
    res.pause();
    res.on("close", () => (closed = true));
    res.on("error", () => {});
  });
  req.on("error", () => (closed = true));
  req.end();
  await tick(50);
  const streams = () => (r.door as unknown as { streams: Set<unknown> }).streams.size;
  assert.equal(streams(), 1);
  for (let i = 0; i < 400 && streams(); i++) {
    r.put(b, say("x".repeat(39_000)));
    await tick(5);
  }
  assert.equal(streams(), 0, "nobody took it in, so it is held no longer");
  req.destroy();
  void closed;
  await r.stop();
  f.restore();
});

test("A pause of all bots, a question and unread words show in the list", async () => {
  const f = fake();
  const e = boot();
  let now: "idle" | "paused" | "needs" = "idle";
  const b = await makeBot(e, { name: "Social" });
  const r = await phoneRig({ engine: e, options: { standing: () => [{ id: b.id, now }] } });
  const cookie = await r.pair();
  const row = async () => (await r.state(cookie)).bots[0];
  assert.equal((await row()).now, "idle");
  now = "paused";
  assert.equal((await row()).now, "paused");
  now = "needs";
  assert.deepEqual([(await row()).now, (await row()).last], ["needs", "It waits for you on your Mac"]);
  now = "idle";
  e.store.patchThread(b.threadId, { unread: true });
  e.store.putItem(b.threadId, { id: "q1", turn: 1, at: 5, kind: "question", questions: [{ question: "Send it?", options: [] }], state: "asking" });
  assert.deepEqual([(await row()).now, (await row()).last, (await row()).unread], ["needs", "Send it?", true]);
  await r.stop();
  f.restore();
});
