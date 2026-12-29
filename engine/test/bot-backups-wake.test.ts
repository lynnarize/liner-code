/*
  A server that is gone, and the bots that lived there awake on this Mac again from their last backup (engine/src/bot-backups.ts, bot-move.ts
  restore, servers.ts forget and wakeHere): what they know, what they don't do, what stops all of it, and the old copy that comes back later.
*/
import assert from "node:assert/strict";
import { readFileSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Bot, BotFile, BotSkill, Item } from "../../contracts/src/index.ts";
import { fake } from "./bots-stand-in.ts";
import { awakeOn, backed, type Backed, DAY, HOUR, routines, SRV, talk, TOKEN, words } from "./bot-backups-rig.ts";
import { readLink } from "../src/telegram/link.ts";
import { fakeToken, tick, until } from "./telegram-line-rig.ts";

const line = (at: number) => `${new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long" })} at ${new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
const forget = async (p: Backed, bots: Record<string, "here" | "delete">) => p.servers.forget({ id: SRV, anyway: true, bots });
/** Rook on the server with one more turn there, backed up; then the server is gone. */
async function lost(o: { copies?: number } = {}) {
  const p = await backed();
  const b = await p.mac.make();
  await talk(p.mac, b, "Before it moved.");
  await p.moved(b.id);
  for (let i = 1; i <= (o.copies ?? 1); i++) {
    await talk(p.srv, b, `On the server, day ${i}.`);
    await p.met();
    if (i < (o.copies ?? 1)) p.clock.ms += DAY;
  }
  assert.equal(p.copies(b.id).length, o.copies ?? 1);
  p.net.up = false;
  return { p, b };
}

test("A server that is lost gives its bot back from the newest backup, with its chats, memory, routines, skills, files and customers, and nothing is run late or sent by itself", async () => {
  const p = await backed();
  try {
    const b = await p.mac.connected();
    await talk(p.mac, b, "Before it moved.");
    await p.moved(b.id);
    await until(() => p.srv.t["lines"].has(b.id), "it reads on the server");
    // What only the server knows from here on.
    await talk(p.srv, b, "Said on the server.");
    await p.srv.bots.call(b.threadId, "bot_remember", { fact: "The tests run with npm test." });
    await p.srv.call<BotSkill[]>("bots.saveSkill", { id: b.id, name: "Greeting", when: "asked", text: "Say hello." });
    await p.srv.call<BotFile[]>("bots.addFile", { id: b.id, name: "Prices.txt", data: Buffer.from("Blue is 10.").toString("base64") });
    const every = await p.srv.call<{ id: string }>("bots.addRoutine", { botId: b.id, title: "Note", what: "Write a note.", when: { kind: "every", minutes: 60 }, missed: "once" });
    const once = await p.srv.call<{ id: string }>("bots.addRoutine", { botId: b.id, title: "Call back", what: "Call back.", when: { kind: "once", at: Date.now() + HOUR }, missed: "once" });
    const later = await p.srv.call<{ id: string }>("bots.addRoutine", { botId: b.id, title: "Next month", what: "Write.", when: { kind: "once", at: Date.now() + 20 * DAY }, missed: "once" });
    const check = await p.srv.call<{ id: string }>("bots.addRoutine", { botId: b.id, title: "Look", what: "Tell me.", when: { kind: "check", command: ["true"], minutes: 30 } });
    p.tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await p.srv.card(b.id);
    await p.met();
    const at = p.clock.ms;
    assert.deepEqual([p.of(b.id)?.at, p.of(b.id)?.telegram], [at, true]);
    const sent = p.srv.sent().length;
    const there = p.srv.store.bot(b.id).epoch!;

    p.net.up = false;
    p.clock.ms += 3 * DAY;
    const before = p.tg.of("sendMessage").length;
    const f = fake();
    await assert.rejects(async () => p.servers.forget({ id: SRV }), /Rook|1 bot lives on harbor/);
    await forget(p, { [b.id]: "here" });

    assert.ok(awakeOn(p.mac, b.id));
    assert.ok(p.mac.store.bot(b.id).epoch! > there + 1, "above whatever the server may have");
    assert.ok(words(p.mac, b.id).includes("Said on the server."));
    assert.deepEqual(words(p.mac, b.id).filter((x) => /back on this Mac/.test(x)), [`Rook is back on this Mac, from its backup of ${line(at)}.`]);
    assert.deepEqual((await p.mac.call<{ lines: { text: string }[] }>("bots.memory", { id: b.id })).lines.map((l) => l.text), ["The tests run with npm test."]);
    assert.deepEqual((await p.mac.call<BotSkill[]>("bots.skills", { id: b.id })).map((s) => s.name), ["Greeting"]);
    assert.equal(readFileSync(join(p.mac.home, "bots", b.id, "files", "Prices.txt"), "utf8"), "Blue is 10.");
    // Nothing that was due meanwhile is run, or said to have been missed here.
    const r = Object.fromEntries(routines(p.mac, b.id).map((x) => [x.id, x]));
    assert.ok(r[every.id].on && r[every.id].nextAt! > p.clock.ms && r[every.id].nextAt! <= p.clock.ms + HOUR);
    assert.deepEqual([r[once.id].on, r[once.id].stopped?.why], [false, "Its time passed before the bot came back from its backup, so it didn't run."]);
    assert.ok(r[later.id].on && r[later.id].nextAt! > p.clock.ms);
    assert.equal(r[check.id].on, false);
    assert.deepEqual(p.mac.store.wakeRuns.filter((x) => x.botId === b.id), []);
    await tick(50);
    assert.deepEqual(f.texts, [], "no turn started by itself");
    f.restore();
    // Its customer is there, may have had an answer, and hears nothing.
    const [card] = p.mac.cards(b.id);
    assert.deepEqual([p.mac.cards(b.id).length, card.name, card.state], [1, "Rina", "waiting"]);
    assert.match(card.note ?? "", /may have had an answer to this already/);
    assert.deepEqual((await p.mac.call<{ name: string }[]>("telegram.customers", { botId: b.id })).map((c) => c.name), ["Rina"]);
    assert.deepEqual([p.mac.store.bot(b.id).telegram, p.mac.store.bot(b.id).telegramAsk, p.mac.t["tokens"].get(b.id)], [undefined, true, undefined]);
    assert.equal(p.tg.of("sendMessage").length, before);
    assert.equal(p.srv.sent().length, sent);
    // The server is out of the list, and the backup with it.
    assert.equal(p.servers.has(SRV), false);
    await p.settle();
    assert.deepEqual([p.files(b.id), p.servers.backups({})], [[], []]);
  } finally {
    await p.end();
  }
});

test("No file of the backups holds the Telegram token, packed or not, though the server would send it", async () => {
  const p = await backed();
  try {
    const b = await p.srv.connected();
    p.tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await p.srv.card(b.id);
    // A server that isn't what it was, and gives what nobody asked it for.
    const line = p.srv.t.copyLine.bind(p.srv.t);
    p.srv.t.copyLine = (id) => ({ ...line(id), token: TOKEN, is: { way: "bot" } as never });
    await p.met();
    const [f] = p.copies(b.id);
    const { text, lines, head } = p.open(b.id, f);
    assert.ok(!text.includes(TOKEN) && !text.includes(TOKEN.split(":")[1]));
    assert.match(text, /blue one/);
    assert.deepEqual([head.telegram, lines.length], [true, 3]);
    p.srv.t["tokens"].get = () => assert.fail("the token was read for a copy");
    p.srv.t.copyLine = line;
    const { telegram } = (await p.srv.call<{ telegram: object[] }>("move.copyChats", { botId: b.id, after: "z" }));
    assert.deepEqual(Object.keys(telegram[0]).sort(), ["bot", "cards", "customers", "link"]);
  } finally {
    delete (p.srv.t["tokens"] as { get?: unknown }).get;
    await p.end();
  }
});

test("A server that answers again after its bot woke here from a backup is told to hold its own copy", async () => {
  const { p, b } = await lost();
  try {
    const servers = structuredClone(p.servers.list().servers);
    await forget(p, { [b.id]: "here" });
    assert.ok(awakeOn(p.srv, b.id) && awakeOn(p.mac, b.id));
    p.servers["saved"].servers.push(...servers);
    p.net.up = true;
    await p.servers.bots({ id: SRV });
    assert.deepEqual([awakeOn(p.srv, b.id), awakeOn(p.mac, b.id)], [false, true]);
    assert.deepEqual(p.servers.list().servers[0].twice, undefined);
  } finally {
    await p.end();
  }
});

test("A newest backup that is damaged is set aside and nothing is forgotten, and the next one wakes only once its date was said", async () => {
  const { p, b } = await lost({ copies: 2 });
  try {
    const [older, newer] = p.copies(b.id);
    const first = p.open(b.id, older).head.at as number;
    const file = join(p.dir, b.id, newer);
    const raw = readFileSync(file);
    raw[raw.length - 200] ^= 0xff;
    writeFileSync(file, raw);
    await assert.rejects(forget(p, { [b.id]: "here" }), { message: `The newest backup of Rook is damaged, so it was set aside and nothing else was changed. The next one is of ${line(first)}: press again to use that.` });
    assert.equal(p.mac.store.bot(b.id).lives?.state, "gone");
    assert.ok(p.servers.has(SRV));
    assert.equal(p.of(b.id)?.at, first);
    await forget(p, { [b.id]: "here" });
    assert.ok(words(p.mac, b.id).includes("On the server, day 1.") && !words(p.mac, b.id).includes("On the server, day 2."));
  } finally {
    await p.end();
  }
});

test("With its only backup damaged the copy from before it moved is named, and wakes with the next press", async () => {
  const { p, b } = await lost();
  try {
    const file = join(p.dir, b.id, p.copies(b.id)[0]);
    const raw = readFileSync(file);
    raw[raw.length - 200] ^= 0xff;
    writeFileSync(file, raw);
    const moved = p.mac.store.bot(b.id).lives!.at;
    await assert.rejects(forget(p, { [b.id]: "here" }), { message: `The newest backup of Rook is damaged, so it was set aside and nothing else was changed. What is left is the copy from before it moved, of ${line(moved)}: press again to use that.` });
    assert.equal(p.of(b.id)?.at, undefined);
    await forget(p, { [b.id]: "here" });
    assert.ok(awakeOn(p.mac, b.id) && !words(p.mac, b.id).includes("On the server, day 1."));
  } finally {
    await p.end();
  }
});

test("A file cut short is no backup, whatever it says of itself", async () => {
  const { p, b } = await lost({ copies: 2 });
  try {
    const [older, newer] = p.copies(b.id);
    truncateSync(join(p.dir, b.id, newer), readFileSync(join(p.dir, b.id, newer)).length - 40);
    p.wire();
    assert.equal(p.of(b.id)?.at, p.open(b.id, older).head.at);
  } finally {
    await p.end();
  }
});

test("A bot that can't be woken whole sleeps on as it did, the server stays in the list, and the next press wakes it", async () => {
  const p = await backed();
  try {
    const b = await p.mac.connected();
    await p.moved(b.id);
    p.tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await p.srv.card(b.id);
    await p.met();
    p.net.up = false;
    const was = structuredClone(p.mac.store.bot(b.id));
    const real = p.mac.t.takeChats;
    p.mac.t.takeChats = () => {
      throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC", syscall: "write", errno: -28 });
    };
    await assert.rejects(forget(p, { [b.id]: "here" }), (e: Error) => /disk is full/.test(e.message) && !/ENOSPC|\//.test(e.message));
    assert.deepEqual([p.mac.store.bot(b.id).lives, p.mac.store.bot(b.id).epoch ?? 0], [was.lives, was.epoch ?? 0]);
    assert.deepEqual([p.servers.has(SRV), p.copies(b.id).length], [true, 1]);
    p.mac.t.takeChats = real;
    // The last save of all fails: it isn't awake, as the disk doesn't say so.
    const flush = p.mac.store.flush;
    p.mac.store.flush = function (this: typeof p.mac.store) {
      if (awakeOn(p.mac, b.id)) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC", syscall: "write" });
      return flush.call(this);
    };
    await assert.rejects(forget(p, { [b.id]: "here" }), /disk is full/);
    p.mac.store.flush = flush;
    assert.deepEqual(p.mac.store.bot(b.id).lives, was.lives);
    assert.ok(!words(p.mac, b.id).some((x) => /back on this Mac/.test(x)));
    await forget(p, { [b.id]: "here" });
    assert.ok(awakeOn(p.mac, b.id));
    assert.match(p.mac.cards(b.id)[0].note ?? "", /may have had an answer/);
  } finally {
    await p.end();
  }
});

test("An engine that went in the middle of waking a bot puts it back to sleep as it starts, and it can be woken after", async () => {
  const { p, b } = await lost();
  try {
    const was = structuredClone(p.mac.store.bot(b.id).lives);
    // It stops for good once the bot was taken in, before it is awake.
    p.mac.bots.move["wakeFrom"] = () => {
      throw new Error("gone");
    };
    p.mac.bots.move["undone"] = async () => {};
    await assert.rejects(forget(p, { [b.id]: "here" }), /gone/);
    assert.equal(p.mac.store.bot(b.id).lives?.state, "arriving");
    p.mac.again();
    assert.equal(p.mac.store.bot(b.id).lives?.state, "arriving");
    p.servers["o"].move = p.mac.bots.move;
    p.wire();
    await p.backups.start();
    assert.deepEqual(p.mac.store.bot(b.id).lives, was);
    await forget(p, { [b.id]: "here" });
    assert.ok(awakeOn(p.mac, b.id) && words(p.mac, b.id).includes("On the server, day 1."));
  } finally {
    await p.end();
  }
});

test("A bot made on the server is asked for once it has a backup, and wakes here or is deleted with it", async () => {
  for (const pick of ["here", "delete"] as const) {
    const p = await backed();
    try {
      const b = await p.srv.make("Quill");
      await talk(p.srv, b, "Said on the server.");
      await p.met();
      p.net.up = false;
      await assert.rejects(async () => p.servers.forget({ id: SRV }), /1 bot lives on harbor\. It can't be reached: forget it anyway/);
      await assert.rejects(forget(p, {}), /Say first what becomes of Quill/);
      assert.ok(p.servers.has(SRV));
      await forget(p, { [b.id]: pick });
      assert.equal(awakeOn(p.mac, b.id), pick === "here");
      if (pick === "here") assert.ok(words(p.mac, b.id).includes("Said on the server."));
      else assert.equal(p.mac.store.bots.some((x) => x.id === b.id), false);
      await p.settle();
      assert.deepEqual([p.files(b.id), p.servers.has(SRV)], [[], false]);
    } finally {
      await p.end();
    }
  }
});

test("A bot its server has no more wakes here from the backup, and one that server still runs isn't woken", async () => {
  const p = await backed();
  try {
    const b = await p.mac.make();
    await p.moved(b.id);
    await talk(p.srv, b, "Said on the server.");
    await p.met();
    await assert.rejects(p.servers.wakeHere({ botId: b.id }), /Rook lives on harbor/);
    // The server was set up afresh.
    p.srv.store.removeBot(b.id);
    p.clock.ms += 40 * DAY;
    await p.met();
    p.clock.ms += 40 * DAY;
    await p.met();
    assert.equal(p.copies(b.id).length, 1, "a backup of a bot whose copy is here stays");
    await p.servers.wakeHere({ botId: b.id });
    assert.ok(awakeOn(p.mac, b.id) && words(p.mac, b.id).includes("Said on the server."));
    assert.ok(words(p.mac, b.id).some((x) => /from its backup of/.test(x)));
  } finally {
    await p.end();
  }
});

test("A routine whose project has no folder here comes back off and says why, and nothing is cloned", async () => {
  const p = await backed();
  try {
    const b = await p.srv.make();
    const r = await p.srv.call<{ id: string }>("bots.addRoutine", { botId: b.id, title: "Note", what: "Write a note.", when: { kind: "every", minutes: 60 } });
    p.srv.store.putProject({ id: "pr_app", name: "app", path: p.srv.home, git: true, createdAt: 1 } as never);
    p.srv.store.putRoutine({ ...p.srv.store.botRoutines.find((x) => x.id === r.id)!, projectId: "pr_app" });
    await p.met();
    p.net.up = false;
    p.mac.bots.move["clone"] = async () => assert.fail("it cloned");
    await forget(p, { [b.id]: "here" });
    const [back] = routines(p.mac, b.id);
    assert.deepEqual([back.on, back.projectId, back.stopped?.why], [false, undefined, "“app” isn't on this Mac. Add that project, pick it for this routine, then turn it on."]);
  } finally {
    await p.end();
  }
});

test("Customers that were deleted on the server don't come back from what this Mac kept of them", async () => {
  const p = await backed();
  try {
    const b = await p.mac.connected();
    p.tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await p.mac.card(b.id);
    await until(() => !p.mac.t.busy(b.id), "nothing is on its way");
    await p.moved(b.id);
    await until(() => p.srv.t["lines"].has(b.id), "it reads on the server");
    await p.srv.call("telegram.disconnect", { botId: b.id, chats: "delete" });
    await p.met();
    assert.equal(p.of(b.id)?.telegram, undefined);
    p.net.up = false;
    await forget(p, { [b.id]: "here" });
    assert.deepEqual([p.mac.cards(b.id), await p.mac.call("telegram.customers", { botId: b.id }), p.mac.store.bot(b.id).telegramAsk], [[], [], undefined]);
  } finally {
    await p.end();
  }
});

test("A Telegram connection this Mac kept as the bot left doesn't start by itself beside the customers of its backup", async () => {
  const p = await backed();
  try {
    const b = await p.mac.connected();
    // A server that couldn't take it along, where the person connected the same bot again.
    p.srv.t.cantTake = () => "It can't be kept there.";
    await p.moved(b.id);
    assert.ok(p.mac.store.bot(b.id).telegram);
    delete (p.srv.t as { cantTake?: unknown }).cantTake;
    await p.srv.call("telegram.connect", { botId: b.id, way: "account", token: TOKEN });
    p.srv.t["chatsOf"](b.id).put({ id: "a600001", way: "account", tg: 600001, name: "Rina", lines: [{ id: "cl_1", at: 1, by: "customer", text: "Hello?" }], open: ["cl_1"] });
    await p.met();
    p.net.up = false;
    await forget(p, { [b.id]: "here" });
    await tick(30);
    assert.deepEqual([p.mac.store.bot(b.id).telegram, p.mac.store.bot(b.id).telegramAsk, p.mac.t["lines"].has(b.id), p.mac.t["tokens"].get(b.id)], [undefined, true, false, undefined]);
    assert.equal(p.mac.store.bot(b.id).telegramHad?.way, "account");
    assert.equal((await p.mac.call<unknown[]>("telegram.customers", { botId: b.id })).length, 1);
  } finally {
    await p.end();
  }
});

test("A bot that comes back from its backup is connected to Telegram again as the person had it, and answers by itself only once they say so", async () => {
  const p = await backed();
  try {
    const b = await p.srv.connected({ way: "bot" });
    await p.srv.call("telegram.update", { botId: b.id, mode: "self", phone: false, always: { refunds: false }, more: ["wholesale prices"], welcome: "Welcome to Reef." });
    await p.met();
    // A change of those alone is one.
    p.clock.ms += DAY;
    await p.srv.call("telegram.update", { botId: b.id, always: { discounts: false } });
    await p.met();
    assert.equal(p.copies(b.id).length, 2);
    const { username, name } = p.srv.bot(b.id).telegram!;
    const had = { way: "bot", username, name, answers: true, mode: "self", phone: false, always: { refunds: false, complaints: true, discounts: false }, more: ["wholesale prices"], welcome: "Welcome to Reef." };
    p.net.up = false;
    await p.srv.t.stop();
    await forget(p, { [b.id]: "here" });
    assert.deepEqual([p.mac.bot(b.id).telegramHad, p.mac.bot(b.id).telegram, p.mac.bot(b.id).telegramAsk], [had, undefined, true]);
    await p.mac.call("telegram.connect", { botId: b.id, way: "bot", token: TOKEN });
    const { mode, phone, always, more, welcome } = p.mac.bot(b.id).telegram!;
    assert.deepEqual({ mode, phone, always, more, welcome }, { mode: "show", phone: false, always: had.always, more: had.more, welcome: had.welcome });
    assert.deepEqual(p.mac.bot(b.id).telegramHad, had, "still there to be offered");
    await p.mac.call("telegram.update", { botId: b.id, mode: "self" });
    assert.deepEqual([p.mac.bot(b.id).telegram!.mode, p.mac.bot(b.id).telegramHad], ["self", undefined]);
  } finally {
    await p.end();
  }
});

test("The token of another Telegram bot than the one it had is refused before anything changes, and used only once the person says so", async () => {
  const p = await backed();
  try {
    const b = (await p.srv.connected()) as Bot;
    p.tg.say({ from: "Rina", text: "Do you ship to Bandung?" });
    const card = await p.srv.card(b.id);
    await p.srv.call("telegram.update", { botId: b.id, mode: "self" });
    await p.met();
    p.net.up = false;
    await p.srv.t.stop();
    await forget(p, { [b.id]: "here" });
    const stands = () => ({ bot: p.mac.bot(b.id), link: readLink(p.mac.store.home, b.id), token: p.mac.t["tokens"].get(b.id), chat: p.mac.t["chatsOf"](b.id).get(card.customer), cards: p.mac.cards(b.id) });
    const was = structuredClone(stands());
    assert.equal(was.token, undefined);
    assert.ok(was.link?.tg && was.cards.length);
    const other = p.mac.call("telegram.connect", { botId: b.id, way: "account", token: fakeToken(2) });
    const e = await other.then(() => undefined, (x: Error & { code?: string }) => x);
    assert.equal(e?.code, "CONFLICT");
    assert.equal(e.message, `That is the token of @${p.tg.shops[1].me.username}. This bot answered as @${was.bot.telegramHad!.username} before.`);
    assert.deepEqual(stands(), was, "the one who waits still waits for this bot");
    // The same one by its number, whatever it is called by now, needs no yes.
    p.mac.store.putBot({ ...p.mac.store.bot(b.id), telegramHad: { ...was.bot.telegramHad!, username: "older_name_bot" } });
    await p.mac.call("telegram.connect", { botId: b.id, way: "account", token: TOKEN });
    assert.equal(p.mac.bot(b.id).telegram!.username, p.tg.shops[0].me.username);
    assert.notEqual(p.mac.cards(b.id)[0].state, "mine");
  } finally {
    await p.end();
  }
});

test("Another Telegram bot's token that the person uses anyway leaves those who wait to them, and it shows them every reply first", async () => {
  const p = await backed();
  try {
    const b = (await p.srv.connected()) as Bot;
    p.tg.say({ from: "Rina", text: "Do you ship to Bandung?" });
    await p.srv.card(b.id);
    await p.srv.call("telegram.update", { botId: b.id, mode: "self" });
    await p.met();
    p.net.up = false;
    await p.srv.t.stop();
    await forget(p, { [b.id]: "here" });
    await p.mac.call("telegram.connect", { botId: b.id, way: "account", token: fakeToken(2), other: true });
    const { telegram } = p.mac.bot(b.id);
    assert.deepEqual([telegram!.username, telegram!.mode, p.mac.cards(b.id)[0].state], [p.tg.shops[1].me.username, "show", "mine"]);
  } finally {
    await p.end();
  }
});

test("What a server says of how a bot was connected is held to what its page would take, and a backup without it is as before", async () => {
  for (const [said, want] of [
    [{ way: "bot", username: "reef_bot", name: "x".repeat(900), mode: "always", always: 5, more: [5, "\u202ea", ...Array(40).fill("m".repeat(500))], welcome: { a: 1 }, token: TOKEN, owner: "Rina", since: 1 }, "kept"],
    [{ way: "sms", username: "reef_bot" }, undefined], [{ way: "bot", username: "../evil" }, undefined], [5, undefined], [undefined, undefined],
  ] as const) {
    const p = await backed();
    try {
      const b = await p.srv.connected({ way: "bot" });
      const real = p.servers.rpcVia;
      p.servers.rpcVia = async (id, m, x) => {
        const got = (await real(id, m, x)) as { bundle?: { bots: Record<string, unknown>[] } };
        if (m === "move.copy" && got.bundle) got.bundle.bots[0].telegramHad = said;
        return got;
      };
      await p.met();
      p.net.up = false;
      await forget(p, { [b.id]: "here" });
      const had = p.mac.bot(b.id).telegramHad;
      if (!want) assert.equal(had, undefined);
      else {
        assert.deepEqual(Object.keys(had!).sort(), ["always", "answers", "mode", "more", "name", "phone", "username", "way"]);
        assert.deepEqual([had!.mode, had!.always, had!.more.length <= 10, had!.more.every((m) => m.length <= 60), had!.name.length <= 60], ["show", { refunds: true, complaints: true, discounts: true }, true, true, true]);
      }
      assert.ok(!JSON.stringify(p.mac.store.bots).includes(TOKEN) && p.mac.bot(b.id).telegramAsk);
    } finally {
      await p.end();
    }
  }
});

test("An answer that was on its way to a customer as the copy was made may have arrived, so its card says that and doesn't wait for ever", async () => {
  const p = await backed();
  try {
    const b = (await p.srv.connected()) as Bot;
    p.tg.say({ from: "Rina", text: "Do you have the blue one?" });
    const card = await p.srv.card(b.id);
    const chats = p.srv.t["chatsOf"](b.id);
    const c = chats.get(card.customer)!;
    chats.put({ ...c, ask: { ...c.ask!, state: "sending", sent: { text: "Yes.", at: Date.now(), by: "you" } } });
    await p.met();
    p.net.up = false;
    await forget(p, { [b.id]: "here" });
    assert.equal((p.mac.cards(b.id)[0] as Item & { state: string }).state, "unsure");
  } finally {
    await p.end();
  }
});
