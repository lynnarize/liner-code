/*
  What passes by itself on the Telegram line (engine/src/telegram): a plan that was used up and has reset, a service that was busy, a
  short wait or a moment without internet as a reply goes, and more than a day in which nothing was heard from Telegram. What the bot may
  answer by itself still goes then, once; the person is told what they have to know, once; and what doesn't pass stays theirs.
  Against the stand-in in telegram-fake.ts.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { capAsks, CUSTOMER_DAY_MAX, WAKE_BOT_WEEK, weekFrom } from "../../contracts/src/index.ts";
import { TgError } from "../src/telegram/tg-api.ts";
import { NoDraft } from "../src/telegram/types.ts";
import { plain, rig, type Rig, tick, until } from "./telegram-line-rig.ts";

const MIN = 60_000;
const DAY = 86_400_000;
const quiet = () => tick(250);
/** Time goes by, here and at Telegram. */
const later = (r: Rig, ms: number) => {
  r.tg.clock.ahead = ms;
  r.t.now = () => Date.now() + ms;
  r.t.count = () => performance.now() + ms;
};
const run = async (work: (r: Rig) => Promise<void>, o: Parameters<typeof rig>[0] = {}) => {
  const r = await rig(o);
  try {
    await work(r);
  } finally {
    await r.end();
  }
};
const look = async (r: Rig, times = 1) => {
  for (let i = 0; i < times; i++) (r.t["look30"](), await tick(60));
};
const self = (r: Rig, id: string) => r.call("telegram.update", { botId: id, mode: "self" });
const calls = (r: Rig) => r.tg.of("sendMessage").filter((c) => c.params.chat_id !== r.tg.owner.id).length;
const busy = () => new NoDraft("failed", "Claude is busy right now, so nothing was written. Write it again in a moment.", 0, true);
/** The very next calls that would write to a customer never leave this computer. */
const noNet = (r: Rig, id: string, times: number) => {
  const api = r.t["lines"].get(id)!.api! as unknown as { call: (m: string, p: Record<string, unknown>, o: unknown) => Promise<unknown> };
  const was = api.call.bind(api);
  let left = times;
  api.call = (m, p, o) => (m === "sendMessage" && p.chat_id !== r.tg.owner.id && left-- > 0 ? Promise.reject(new TgError("away", "Telegram can't be reached now.")) : was(m, p, o));
};

/* ---------- A plan that was used up ---------- */

test("Who wrote while the plan was used up gets a reply once it has reset: by itself on the card that said none was written, or ready on it where each is shown first", async () => {
  for (const mode of ["self", "show"] as const)
    await run(async (r) => {
      const b = await r.connected();
      await r.call("telegram.update", { botId: b.id, mode });
      let out = true;
      r.box.draft = (a) => {
        if (out) throw new NoDraft("limit", "Its plan is used up until 18:00.");
        return plain(`Jawaban: ${a.said.at(-1)!.text}`);
      };
      r.tg.say({ from: "Rina", text: "Berapa harganya?" });
      const a = await r.card(b.id);
      assert.deepEqual([a.why, a.note, a.draft, r.asked.length], ["limit", "Its plan is used up until 18:00.", undefined, 1]);
      out = false;
      await look(r, 3);
      assert.equal(r.asked.length, 1, "not in the same breath");
      later(r, 2 * MIN);
      await look(r);
      const c = await r.card(b.id, (x) => (mode === "self" ? x.state === "sent" : Boolean(x.draft)), "it is written");
      await look(r, 3);
      assert.deepEqual([r.cards(b.id).length, c.ask, r.asked.length], [1, a.ask, 2], "on the same card, once");
      if (mode === "self") {
        assert.deepEqual(r.sent(), [{ to: r.tg.person("Rina").id, text: "Jawaban: Berapa harganya?" }]);
        assert.deepEqual([c.note, c.trouble], [undefined, undefined]);
        await until(() => !r.bot(b.id).customersWait, "nobody waits");
        await until(() => r.phone().some((m) => m.text!.startsWith("Rina\n") && m.text!.endsWith("Sent to Rina") && !m.reply_markup), "the phone says so");
        assert.deepEqual((await r.call<{ lines: { by: string }[] }>("telegram.chat", { botId: b.id, customer: c.customer })).lines.map((l) => l.by), ["customer", "self"]);
      } else assert.deepEqual([c.state, c.v, c.why, c.note, r.sent()], ["waiting", a.v + 1, "first", undefined, []]);
    });
});

test("A plan that is still out is asked nothing at every look, and one whose end isn't known at most a few times an hour", () =>
  run(async (r) => {
    const b = await r.connected();
    await self(r, b.id);
    r.box.draft = () => {
      throw new NoDraft("limit", "Its plan is used up.");
    };
    r.tg.say({ from: "Rina", text: "Berapa harganya?" });
    const a = await r.card(b.id);
    // It says until when: no model can be asked before.
    const was = r.bots.backup.forReply.bind(r.bots.backup);
    r.bots.backup.forReply = () => undefined;
    later(r, 30 * MIN);
    await look(r, 6);
    assert.equal(r.asked.length, 1);
    r.bots.backup.forReply = was;
    for (let m = 31; m <= 90; m++) (later(r, m * MIN), await look(r));
    assert.ok(r.asked.length > 2 && r.asked.length <= 8, `${r.asked.length} times in an hour`);
    assert.deepEqual([r.cards(b.id).length, r.cards(b.id)[0].ask, r.cards(b.id)[0].state], [1, a.ask, "waiting"]);
  }));

test("A plan that is out takes none of the day's replies, however often who waits is tried again: once it is over they are answered, and so is who writes then", () =>
  run(async (r) => {
    const b = await r.connected({ way: "bot" });
    await self(r, b.id);
    let out = true;
    // It is known to be out only once a model said so, and several are asked by then.
    r.box.draft = async (a) => {
      await tick(5);
      if (out) throw new NoDraft("limit", "Its plan is used up.");
      return plain(`Jawaban: ${a.said.at(-1)!.text}`);
    };
    const who = ["Rina", "Dewi", "Ayu"];
    for (const from of who) r.tg.say({ from, way: "bot", text: "Berapa harganya?" });
    await until(() => r.cards(b.id).length === who.length, "a card each");
    // One day here, from just after midnight.
    const day = new Date();
    day.setHours(24, 5, 0, 0);
    const from = day.getTime() - Date.now();
    r.asked.length = 0;
    const l = r.t["lines"].get(b.id)!;
    for (let m = 0; m < 12 * 60; m += 16) {
      later(r, from + m * MIN);
      r.t["look30"]();
      await until(() => !l.queue.length && !l.jobs.size, "all were tried");
    }
    assert.ok(r.asked.length > CUSTOMER_DAY_MAX * who.length, `${r.asked.length} tries`);
    assert.deepEqual([l.link.day!.n, ...l.chats.ids().map((id) => l.chats.get(id)!.day!.n)], [0, 0, 0, 0]);
    assert.deepEqual(r.cards(b.id).map((c) => c.why), ["limit", "limit", "limit"], "and none is told that they wrote too often");
    out = false;
    later(r, from + 13 * 60 * MIN);
    await look(r);
    await until(() => r.cards(b.id).every((c) => c.state === "sent"), "they are answered");
    r.tg.say({ from: "Budi", way: "bot", text: "Masih ada?" });
    await until(() => r.tg.chat("Budi").some((m) => m.from.is_bot), "and so is a new one");
    assert.deepEqual([l.link.day!.n, l.chats.get(l.chats.ids()[0])!.day!.n], [4, 1], "a reply that was written counts");
  }));

test("The week's share that is used up, a customer's day that is full: once either is over the ones who waited are answered, also by the engine that starts next", async () => {
  await run(async (r) => {
    const b = await r.connected();
    await self(r, b.id);
    r.store.putBot({ ...r.bot(b.id), wakeWeek: { from: weekFrom(Date.now()), tokens: WAKE_BOT_WEEK } });
    r.tg.say({ from: "Rina", text: "Berapa harganya?" });
    assert.equal((await r.card(b.id)).why, "limit");
    r.store.putBot({ ...r.bot(b.id), wakeWeek: { from: weekFrom(Date.now()), tokens: 0 } });
    await tick(50);
    r.again();
    await r.card(b.id, (x) => x.state === "sent", "answered after the start");
    assert.deepEqual([r.sent().length, r.cards(b.id).length], [1, 1]);
  });
  await run(async (r) => {
    const b = await r.connected({ way: "bot" });
    await self(r, b.id);
    r.tg.say({ from: "Rina", way: "bot", text: "Hi" });
    await until(() => r.sent().length === 1, "the first goes");
    const c = r.t["kept"].get(b.id)!;
    const id = c.ids()[0];
    c.put({ ...c.get(id)!, day: { on: r.t["today"](), n: CUSTOMER_DAY_MAX } });
    r.tg.say({ from: "Rina", way: "bot", text: "Masih ada?" });
    await r.card(b.id, (x) => x.why === "many");
    await look(r, 2);
    assert.equal(r.asked.length, 1);
    later(r, DAY + MIN);
    await look(r);
    await r.card(b.id, (x) => x.state === "sent", "answered the next day");
    assert.equal(r.sent().at(-1)!.text, "Reply to: Masih ada?");
  });
});

test("At the bot's share of the week the person is asked whether it may go on, though it has no routine, and on their word who waited is answered", () =>
  run(async (r) => {
    const b = await r.connected();
    await self(r, b.id);
    r.store.putBot({ ...r.bot(b.id), wakeWeek: { from: weekFrom(Date.now()), tokens: WAKE_BOT_WEEK } });
    r.tg.say({ from: "Rina", text: "Berapa harganya?" });
    assert.equal((await r.card(b.id)).why, "limit");
    assert.equal(capAsks(r.bot(b.id), r.store.botRoutines, Date.now()), true);
    await look(r, 3);
    assert.equal(r.asked.length, 0);
    await r.call("bots.capAnswer", { id: b.id, goOn: true });
    assert.equal(capAsks(r.bot(b.id), r.store.botRoutines, Date.now()), false);
    await look(r);
    await r.card(b.id, (x) => x.state === "sent", "it is answered");
    assert.equal(r.sent().length, 1);
  }));

test("Who writes again on a card that says nothing was written is answered by itself too, for all of it", () =>
  run(async (r) => {
    const b = await r.connected();
    await self(r, b.id);
    let out = true;
    r.box.draft = (a) => {
      if (out) throw new NoDraft("limit", "Its plan is used up.");
      return plain(`Jawaban untuk ${a.open}`);
    };
    r.tg.say({ from: "Rina", text: "Berapa harganya?" });
    await r.card(b.id);
    out = false;
    r.tg.say({ from: "Rina", text: "Halo?" });
    await r.card(b.id, (x) => x.state === "sent");
    assert.deepEqual([r.sent().map((x) => x.text), r.cards(b.id).length], [["Jawaban untuk 2"], 1]);
  }));

/* ---------- A service that was busy ---------- */

test("A reply that couldn't be written because the service was busy is tried again a few times, further and further apart, and then goes by itself; any other failure stays with the person", () =>
  run(async (r) => {
    const b = await r.connected();
    await self(r, b.id);
    let left = 2;
    r.box.draft = () => {
      if (left-- > 0) throw busy();
      return plain("Buka jam 9 kak");
    };
    r.tg.say({ from: "Rina", text: "Buka jam berapa?" });
    assert.equal((await r.card(b.id)).why, "failed");
    const wait = r.events.filter((e) => e.type === "notify").length;
    assert.equal(wait, 1, "the person is told at once");
    later(r, 0.5 * MIN);
    await look(r, 2);
    assert.equal(r.asked.length, 1);
    later(r, 1.5 * MIN);
    await look(r, 2);
    assert.equal(r.asked.length, 2, "after a minute");
    later(r, 5 * MIN);
    await look(r, 2);
    assert.equal(r.asked.length, 2, "then not before five");
    later(r, 7 * MIN);
    await look(r);
    await r.card(b.id, (x) => x.state === "sent");
    assert.deepEqual([r.sent().map((x) => x.text), r.asked.length, r.events.filter((e) => e.type === "notify").length], [["Buka jam 9 kak"], 3, 1]);

    r.box.draft = () => {
      throw busy();
    };
    r.asked.length = 0;
    r.tg.say({ from: "Dimas", text: "Hi" });
    await r.card(b.id, (x) => x.name === "Dimas" && x.state === "waiting");
    for (let m = 10; m < 200; m += 10) (later(r, m * MIN), await look(r));
    assert.equal(r.asked.length, 4, "three more at most");
    assert.equal(r.cards(b.id).filter((x) => x.name === "Dimas").length, 1, "and one card");

    r.box.draft = () => {
      throw new NoDraft("failed", "Its model gave no reply that could be used.");
    };
    r.asked.length = 0;
    r.tg.say({ from: "Ayu", text: "Hi" });
    await r.card(b.id, (x) => x.name === "Ayu" && x.state === "waiting");
    for (let m = 210; m < 300; m += 10) (later(r, m * MIN), await look(r));
    assert.equal(r.asked.length, 1);
  }));

test("A customer who writes again after the last try has tries of their own for the new words", () =>
  run(async (r) => {
    const b = await r.connected();
    await self(r, b.id);
    let out = true;
    r.box.draft = (a) => {
      if (out) throw busy();
      return plain(`Jawaban ${a.open}`);
    };
    r.tg.say({ from: "Rina", text: "Buka jam berapa?" });
    await r.card(b.id);
    for (let m = 2; m < 60; m += 6) (later(r, m * MIN), await look(r));
    assert.equal(r.asked.length, 4, "the last try was made");
    later(r, 180 * MIN);
    r.tg.say({ from: "Rina", text: "Halo kak?" });
    await until(() => r.asked.length === 5, "asked for the new words");
    await quiet();
    out = false;
    later(r, 182 * MIN);
    await look(r);
    await r.card(b.id, (x) => x.state === "sent");
    assert.deepEqual([r.sent().map((x) => x.text), r.cards(b.id).length], [["Jawaban 2"], 1]);
  }));

test("One that goes from such a card and may not go after all leaves the card as it was, and is written again when it may", () =>
  run(async (r) => {
    const b = await r.connected();
    await self(r, b.id);
    let left = 1;
    r.box.draft = (a) => {
      if (left-- > 0) throw busy();
      return plain(`Jawaban ${a.open}`);
    };
    r.tg.say({ from: "Rina", text: "Buka jam berapa?" });
    const a = await r.card(b.id);
    r.tg.fault({ method: "sendMessage", to: "customer", status: 429, after: 1, times: 1 });
    later(r, 2 * MIN);
    await look(r);
    await until(() => calls(r) === 1, "tried");
    assert.equal(r.cards(b.id)[0].state, "sending");
    // They write on while it waits: it isn't sent on top of that, one for all of it is.
    r.tg.say({ from: "Rina", text: "Hari Minggu juga?" });
    await r.card(b.id, (x) => x.state === "sent");
    assert.deepEqual([r.tg.chat("Rina").filter((m) => m.sender_business_bot).map((m) => m.text), r.cards(b.id).length, r.cards(b.id)[0].ask], [["Jawaban 2"], 1, a.ask]);
  }));

/* ---------- A send that surely didn't go ---------- */

test("A reply that goes by itself waits out a moment without internet or a wait Telegram asks for, arrives once, and leaves no card", async () => {
  for (const what of ["no internet", "told to wait"]) {
    await run(async (r) => {
      const b = await r.connected();
      await self(r, b.id);
      if (what === "no internet") noNet(r, b.id, 2);
      // Longer than the person's own press would be held, and twice.
      else (r.tg.fault({ method: "sendMessage", to: "customer", status: 429, after: 2, times: 1 }), r.tg.fault({ method: "sendMessage", to: "customer", status: 429, after: 1, times: 1 }));
      r.tg.say({ from: "Rina", text: "Berapa harganya?" });
      await until(() => r.tg.chat("Rina").some((m) => m.sender_business_bot), "it arrives");
      await quiet();
      assert.deepEqual([r.tg.chat("Rina").filter((m) => m.sender_business_bot).length, r.cards(b.id).length, r.done(b.id).length], [1, 0, 1], what);
    });
  }
  // The person's own press is told soon: they are there to press again.
  await run(async (r) => {
    const b = await r.connected();
    r.t.awayMs = [20, 20, 20];
    r.tg.say({ from: "Rina", text: "Hi" });
    const a = await r.card(b.id);
    noNet(r, b.id, 3);
    await r.press(b.id, a);
    assert.match((await r.card(b.id, (x) => Boolean(x.trouble))).trouble!, /can't be reached now, so nothing was sent/);
    await r.press(b.id, r.cards(b.id)[0]);
    await r.card(b.id, (x) => x.state === "sent");
    assert.equal(r.tg.chat("Rina").filter((m) => m.sender_business_bot).length, 1);
  });
});

test("While a reply of its own waits to go the owner's own answer ends it, a wait that is too long brings it to the person, and an engine that quits isn't held up and writes it anew as it starts", async () => {
  await run(async (r) => {
    const b = await r.connected();
    await self(r, b.id);
    r.tg.fault({ method: "sendMessage", to: "customer", status: 429, after: 2, times: 1 });
    r.tg.say({ from: "Rina", text: "Berapa harganya?" });
    await until(() => calls(r) === 1, "tried");
    r.tg.say({ from: "owner", to: "Rina", text: "Aku balas sendiri ya" });
    await tick(2400);
    assert.deepEqual([calls(r), r.cards(b.id).length], [1, 0]);
  });
  await run(async (r) => {
    const b = await r.connected();
    await self(r, b.id);
    r.tg.fault({ method: "sendMessage", to: "customer", status: 429, after: 900, times: 1 });
    r.tg.say({ from: "Rina", text: "Berapa harganya?" });
    const a = await r.card(b.id);
    assert.match(a.trouble!, /asks to wait 900 seconds/);
    assert.equal(a.draft, "Reply to: Berapa harganya?");
  });
  await run(async (r) => {
    const b = await r.connected();
    await self(r, b.id);
    r.tg.fault({ method: "sendMessage", to: "customer", status: 429, after: 60, times: 1 });
    r.tg.say({ from: "Rina", text: "Berapa harganya?" });
    await until(() => calls(r) === 1, "tried");
    const at = performance.now();
    await r.t.stop();
    assert.ok(performance.now() - at < 1500, "it ends at once");
    r.again();
    await until(() => r.tg.chat("Rina").some((m) => m.sender_business_bot), "the next engine answers");
    await quiet();
    assert.deepEqual([r.tg.chat("Rina").filter((m) => m.sender_business_bot).length, r.cards(b.id).length], [1, 0]);
  });
});

test("A bot that is disconnected while a reply waits to go leaves no card that asks for a press nobody can make: the customer is the person's own", async () => {
  for (const chats of ["keep", "delete"] as const)
    await run(async (r) => {
      const b = await r.connected();
      await self(r, b.id);
      r.tg.fault({ method: "sendMessage", to: "customer", status: 429, after: 60, times: 1 });
      r.tg.say({ from: "Rina", text: "Berapa harganya?" });
      await until(() => calls(r) === 1, "tried");
      await r.call("telegram.disconnect", { botId: b.id, chats });
      await until(() => !r.t["sends"].size, "it ends");
      assert.deepEqual([calls(r), r.cards(b.id).map((c) => [c.state, c.trouble])], [1, chats === "keep" ? [["mine", undefined]] : []]);
    });
});

/* ---------- More than a day with nothing from Telegram ---------- */

test("After more than a day without Telegram the person is told once that some who wrote may have to write again, and never after a short gap or a quiet week", async () => {
  const told = (r: Rig, id: string) => r.store.timeline(r.bot(id).threadId).flatMap((x) => (x.kind === "notice" && /hear from Telegram/.test(x.text) ? [x.text] : []));
  const read = (r: Rig) => (r.t["lines"].values().next().value!.poll!.kick(), tick(150));
  await run(async (r) => {
    const b = await r.connected({ way: "bot" });
    await quiet();
    r.crash();
    later(r, 2 * 3_600_000);
    r.again();
    later(r, 2 * 3_600_000);
    await read(r);
    assert.deepEqual(told(r, b.id), [], "two hours lose nothing");
    r.crash();
    r.tg.shops[0].nextUpdate += 9;
    r.again();
    later(r, 3 * DAY);
    await read(r);
    await until(() => told(r, b.id).length === 1, "it is said");
    assert.match(told(r, b.id)[0], /^Liner Code didn’t hear from Telegram from \w{3} \d\d:\d\d to \w{3} \d\d:\d\d\. Telegram keeps messages for one day, so some customers may have to write again\.$/);
    await until(() => r.phone().filter((m) => m.text === told(r, b.id)[0]).length === 1, "and on the phone");
    await look(r, 2);
    r.again();
    later(r, 3 * DAY);
    await read(r);
    assert.equal(told(r, b.id).length, 1, "once");
    // A week in which nobody wrote, and Telegram was asked all along.
    for (let d = 3; d < 10; d += 0.5) (later(r, d * DAY), await read(r));
    assert.equal(told(r, b.id).length, 1);
    // Disconnected for days, it missed nothing: it wasn't there to hear.
    await r.call("telegram.disconnect", { botId: b.id, chats: "keep" });
    later(r, 20 * DAY);
    const s = await r.call<{ start?: string }>("telegram.connect", { botId: b.id, way: "bot", token: r.tg.shops[0].token });
    r.tg.start({ code: new URL(s.start!).searchParams.get("start")! });
    await until(() => r.bot(b.id).telegram?.needs.length === 0, "connected again");
    await read(r);
    assert.equal(told(r, b.id).length, 1);
  });
  // Its token stopped, and days later the person pastes the new one: it was connected all along, and heard nothing.
  await run(async (r) => {
    const b = await r.connected({ way: "bot" });
    await quiet();
    const shop = r.tg.shops[0];
    shop.gone = true;
    await read(r);
    await until(() => r.bot(b.id).telegram?.trouble?.why === "token", "the token stopped");
    later(r, 3 * DAY);
    shop.token = shop.token.replace("tests", "another");
    shop.gone = false;
    await r.call("telegram.connect", { botId: b.id, way: "bot", token: shop.token });
    await until(() => told(r, b.id).length === 1, "it is said");
  });
  await run(async (r) => {
    const b = await r.connected();
    await quiet();
    later(r, 1.5 * DAY);
    await read(r);
    await until(() => told(r, b.id).length === 1, "a computer that slept too");
    assert.match(told(r, b.id)[0], /Look in your own Telegram for who wrote\.$/);
  });
});
