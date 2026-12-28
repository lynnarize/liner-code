/*
  A bot that answers customers on Telegram moving to a server and back (engine/src/bot-move.ts, move-along.ts, telegram/telegram.ts): its
  token, its customers' chats, what waits for the person and its place in what Telegram brings go along, in calls of their own. One engine
  reads its messages at any moment, nothing a customer wrote is lost or answered twice, and the token has one home. The Mac keeps the chats
  as they were when the bot left, as it keeps the bot's own; a server keeps nothing of a bot that went home. Two engines in one test process
  with one stand-in Telegram, driven step by step as the Mac's servers.ts drives them.
*/
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import type { MoveCarry, MovePlan, MoveTakes } from "../../contracts/src/index.ts";
import { settleAlong } from "../src/move-along.ts";
import { startServer } from "../src/server.ts";
import { Store } from "../src/store.ts";
import { telegramDir } from "../src/telegram/customers.ts";
import { TELEGRAM_KEYS_FILE } from "../src/telegram/token.ts";
import { along, begin, move, planned } from "./move-along-rig.ts";
import { fakeToken, filesIn, logged, rig, type Rig, tick, until } from "./telegram-line-rig.ts";
import { telegramFake } from "./telegram-fake.ts";
import { shortTmpdir } from "./temp.ts";

/** The person's Mac and their server, with one Telegram for both. */
async function two(o: Parameters<typeof rig>[0] = {}) {
  const tg = await telegramFake({ bots: 2 });
  const mac = await rig({ ...o, tg });
  const srv = await rig({ ...o, tg, server: true });
  return { tg, mac, srv, end: async () => (await srv.end(), await mac.end()) };
}
/** Whether an engine reads a bot's messages now. */
const reads = (r: Rig, id: string) => r.t["lines"].has(id);
const token = (r: Rig, id: string) => r.t["tokens"].get(id);
/** Every file of a computer's that has these words in it. */
const holds = (r: Rig, words: string) => filesIn(r.home).filter((f) => f.text.includes(words)).map((f) => f.path.slice(r.home.length + 1));

test("A bot that answers customers takes them to a server and back: who waits still waits there, what came on the way is answered once, the token has one home, and only the Mac keeps their chats as they were", async () => {
  const { tg, mac, srv, end } = await two();
  try {
    const b = await mac.connected();
    await mac.call("telegram.update", { botId: b.id, always: { refunds: false }, more: ["wholesale"] });
    tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await mac.press(b.id, await mac.card(b.id));
    await mac.card(b.id, (a) => a.state === "sent", "Rina has her answer");
    // Something else in its chat between the two, for the cards to stand around.
    mac.store.putItem(b.threadId, { kind: "notice", id: "it_between", turn: 0, at: Date.now(), text: "Something else" });
    tg.say({ from: "Budi", text: "What does the red one cost?" });
    const waits = await mac.card(b.id, (a) => a.name === "Budi" && a.state === "waiting");
    await until(() => mac.phone().some((m) => m.text?.includes("red one")), "the person's phone has it");
    await until(() => !mac.t.busy(b.id), "nothing is on its way");
    const before = mac.cards(b.id).map((x) => [x.name, x.state, x.said, x.draft]);
    const chat = mac.store.timeline(b.threadId).map((x) => x.id);

    const m = await begin(mac, srv, b.id);
    assert.deepEqual([m.plan.stays, m.plan.staysWhy, "along" in m.plan], [undefined, undefined, false], "nothing of it stays, and the window isn't told what the engines ask each other");
    assert.deepEqual(m.give, { telegram: [b.id] });
    // The bundle is what the Mac keeps in a file for a move.
    const bundle = JSON.stringify(m.bundle);
    for (const words of [fakeToken(), "blue one", "red one", "Rina", "Budi", String(tg.owner.id)]) assert.ok(!bundle.includes(words), `the bundle has ${words}`);
    assert.equal(reads(mac, b.id), false, "its line here ended as it was frozen");
    // Nobody reads from here to the last step, and what is written meanwhile waits at Telegram.
    await tick(20);
    const frozen = tg.calls.length;
    tg.say({ from: "Citra", text: "Do you ship to Bandung?" });
    await m.adopt();
    assert.equal((await m.hand()).no, undefined);
    assert.deepEqual([reads(mac, b.id), reads(srv, b.id)], [false, false]);
    assert.equal(token(srv, b.id), fakeToken());
    for (const f of [TELEGRAM_KEYS_FILE, join("threads", `${b.threadId}.jsonl`), join("bots", b.id, "telegram", "link.json")]) assert.equal(statSync(join(srv.home, f)).mode & 0o777, 0o600, `${f} is the person's alone from the start`);
    await m.gone();
    await tick(60);
    assert.equal(tg.of("getUpdates", frozen).length, 0, "no engine asked Telegram for anything in between");
    assert.equal(token(mac, b.id), fakeToken(), "kept here until it is awake there");
    await m.live();
    assert.deepEqual([reads(mac, b.id), token(mac, b.id)], [false, undefined], "and gone from here then");

    await srv.card(b.id, (a) => a.name === "Citra" && a.state === "waiting", "what Citra wrote on the way");
    assert.deepEqual(srv.cards(b.id).filter((x) => x.name !== "Citra").map((x) => [x.name, x.state, x.said, x.draft]), before, "the cards of before, as they stood");
    assert.deepEqual(srv.store.timeline(b.threadId).filter((x) => !(x.kind === "customerask" && x.name === "Citra") && x.kind !== "botline").map((x) => x.id), chat, "each where it was in the chat");
    const t = srv.bot(b.id).telegram!;
    assert.deepEqual([t.needs, t.owner, t.always.refunds, t.more, srv.bot(b.id).telegramAsk], [[], "Sari", false, ["wholesale"], undefined]);
    assert.equal(srv.asked.length, 1, "no reply is written twice");
    // The button under the message the Mac sent to the phone works on the server.
    tg.press({ button: "Send", from: "owner", message: srv.t["chatsOf"](b.id).get(waits.customer)!.ask!.phone!.mid });
    await until(() => srv.sent().some((x) => x.text === waits.draft), "the press on the phone sent it");
    assert.equal(srv.sent().filter((x) => x.text === waits.draft).length, 1);

    // The Mac has them as they were when it left, each file the person's alone, and nothing of after. The token is gone, from Vault too.
    assert.deepEqual([mac.bot(b.id).telegram, mac.bot(b.id).telegramAsk, mac.bot(b.id).customersWait], [undefined, true, undefined]);
    assert.deepEqual(mac.cards(b.id).map((x) => [x.name, x.state, x.said, x.draft]), before);
    assert.deepEqual([holds(mac, "Bandung"), holds(mac, fakeToken())], [[], []]);
    const kept = holds(mac, "red one");
    assert.ok(kept.some((f) => f.includes("/telegram/chats/")) && kept.some((f) => f.startsWith("threads/")), kept.join());
    for (const f of [...kept, join("bots", b.id, "telegram", "link.json")]) assert.equal(statSync(join(mac.home, f)).mode & 0o777, 0o600, f);

    // And home again.
    await until(() => !srv.t.busy(b.id), "nothing is on its way there");
    const back = await begin(srv, mac, b.id);
    tg.say({ from: "Rina", text: "And the green one?" });
    await back.adopt();
    await back.rest();
    await mac.card(b.id, (a) => a.name === "Rina" && a.state === "waiting" && a.said === "And the green one?");
    assert.deepEqual([reads(srv, b.id), token(srv, b.id), existsSync(join(srv.home, TELEGRAM_KEYS_FILE))], [false, undefined, false]);
    assert.equal(token(mac, b.id), fakeToken());
    for (const words of ["blue one", "Bandung", fakeToken()]) assert.deepEqual(holds(srv, words), [], `${words} is still on the server`);
    assert.deepEqual(holds(mac, fakeToken()), [], "the token is in no file of the Mac's as it reads");
    assert.equal((await mac.call<{ lines: unknown[] }>("telegram.chat", { botId: b.id, customer: waits.customer })).lines.length, 2, "Budi's chat is whole");
    assert.equal(tg.of("sendMessage").filter((c) => c.params.chat_id !== tg.owner.id).length, 2, "each customer was written to once");
  } finally {
    await end();
  }
});

test("A move that stops at any step and goes on, with either engine started anew, hands Telegram over once and leaves one that reads", async () => {
  for (const at of ["hand", "gone", "live"] as const) {
    for (const who of ["mac", "srv"] as const) {
      const { tg, mac, srv, end } = await two();
      const say = (w: string) => `${w}, stopped after ${at} on the ${who}`;
      try {
        const b = await mac.connected();
        tg.say({ from: "Rina", text: "Do you have the blue one?" });
        const card = await mac.card(b.id);
        await until(() => !mac.t.busy(b.id), "nothing is on its way");
        const m = await begin(mac, srv, b.id);
        await m.adopt();
        tg.say({ from: "Budi", text: "What does the red one cost?" });
        await m.hand();
        if (at !== "hand") await m.gone();
        if (at === "live") await srv.call("move.live", { moveId: m.id });
        // Whichever engine it was starts on what is on its disk, and the driver takes the step it had saved again: the hand-over with `gone`, or `live`.
        ({ mac, srv })[who].again();
        assert.ok(!(reads(mac, b.id) && reads(srv, b.id)), say("both read"));
        assert.equal(token(mac, b.id), fakeToken(), say("the Mac let go too early"));
        if (at !== "live") {
          assert.equal((await m.hand()).no, undefined, say("the hand-over was refused"));
          await m.gone();
        }
        await m.live();
        await srv.card(b.id, (a) => a.name === "Budi" && a.state === "waiting", say("Budi's card"));
        assert.deepEqual([reads(mac, b.id), reads(srv, b.id), token(mac, b.id), token(srv, b.id)], [false, true, undefined, fakeToken()], say("one home"));
        assert.deepEqual(srv.cards(b.id).filter((x) => x.name === "Rina").map((x) => [x.ask, x.state]), [[card.ask, "waiting"]], say("Rina's card"));
        assert.equal(srv.sent().length, 0, say("something was sent"));
        assert.deepEqual(mac.cards(b.id).map((x) => [x.ask, x.state]), [[card.ask, "waiting"]], say("Rina's card on the Mac, as it was"));
      } finally {
        await end();
      }
    }
  }
});

test("A Mac that stops while it lets go of a bot's Telegram finishes that as it starts", async () => {
  const { tg, mac, srv, end } = await two();
  try {
    const b = await mac.connected();
    tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await mac.card(b.id);
    await until(() => !mac.t.busy(b.id), "nothing is on its way");
    const m = await begin(mac, srv, b.id);
    await m.adopt();
    await m.hand();
    await m.gone();
    await srv.call("move.live", { moveId: m.id });
    const drop = mac.t.letGo;
    mac.t.letGo = () => {
      throw Object.assign(new Error("EIO: /Users/someone/private"), { syscall: "write", code: "EIO" });
    };
    const log = await logged(async () => void mac.bots.move.handed({ moveId: m.id }));
    mac.t.letGo = drop;
    assert.ok(!log.includes("/Users/someone"), "no folder of theirs in the log");
    assert.equal(token(mac, b.id), fakeToken());
    mac.again();
    assert.deepEqual([token(mac, b.id), mac.bot(b.id).telegram, mac.t.asLeft(b.id), mac.t.hasChats(b.id)], [undefined, undefined, true, true]);
  } finally {
    await end();
  }
});

test("A bot whose answer to a customer is on its way waits for its end before it moves, and the plan says that this passes", async () => {
  const { tg, mac, srv, end } = await two();
  try {
    const b = await mac.connected();
    tg.say({ from: "Rina", text: "Do you have the blue one?" });
    const card = await mac.card(b.id);
    await until(() => !mac.t.busy(b.id), "the phone has it");
    tg.fault({ method: "sendMessage", status: "hang", times: 1, to: "customer" });
    await mac.press(b.id, card);
    const plan = await mac.call<MovePlan>("move.plan", { botId: b.id });
    assert.deepEqual([plan.can, plan.passes], [false, true]);
    assert.match(plan.why!, /sending something on Telegram/);
    await assert.rejects(mac.call("move.out", { moveId: "mv_x", botIds: [b.id], to: { id: "srv_1", name: "harbor" } }), /sending something on Telegram/);
    assert.equal(mac.bot(b.id).lives, undefined);
    await mac.card(b.id, (a) => a.state === "unsure", "nobody said whether it arrived");
    await until(() => !mac.t.busy(b.id), "its end is known");
    await move(mac, srv, b.id);
    await tick(80);
    assert.equal(srv.cards(b.id).at(-1)!.state, "unsure", "there too only the person sends it again");
    assert.equal(tg.of("sendMessage").filter((c) => c.params.chat_id !== tg.owner.id).length, 1);
  } finally {
    await end();
  }
});

test("What goes out between the plan and the freeze is seen at the freeze, so nothing is sent by the computer a bot has left", async () => {
  const { tg, mac, end } = await two();
  try {
    const b = await mac.connected();
    tg.say({ from: "Rina", text: "Do you have the blue one?" });
    const card = await mac.card(b.id);
    await until(() => !mac.t.busy(b.id), "the phone has it");
    tg.fault({ method: "sendMessage", status: "hang", times: 1, to: "customer" });
    const plan = mac.bots.move.plan.bind(mac.bots.move);
    mac.bots.move.plan = async (p) => {
      const x = await plan(p);
      await mac.press(b.id, card);
      return x;
    };
    await assert.rejects(mac.call("move.out", { moveId: "mv_x", botIds: [b.id], to: { id: "srv_1", name: "harbor" } }), /sending something on Telegram/);
    assert.equal(mac.bot(b.id).lives, undefined);
  } finally {
    await end();
  }
});

test("A bot whose person has the Start link open waits with moving, as that link is good on this computer alone", async () => {
  const { mac, end } = await two();
  try {
    const b = await mac.make();
    await mac.call("telegram.connect", { botId: b.id, way: "bot", token: fakeToken() });
    const plan = await mac.call<MovePlan>("move.plan", { botId: b.id });
    assert.deepEqual([plan.can, plan.passes], [false, true]);
    assert.match(plan.why!, /Press Start there first/);
  } finally {
    await end();
  }
});

test("A server that is too old to take a bot's Telegram leaves it where it was, and the plan says so with what helps", async () => {
  const { mac, srv, end } = await two();
  try {
    const b = await mac.connected();
    const old = { takes: async (): Promise<MoveTakes> => Promise.reject(new Error("Unknown method move.takes")) };
    const raw = await mac.call<MovePlan>("move.plan", { botId: b.id });
    assert.deepEqual(raw.stays, { telegram: ["Rook"] }, "a Mac too old to hand it over is told that it stays");
    const { plan, along: give } = await settleAlong(raw, old, { from: "this Mac", to: "harbor", lost: () => false });
    assert.deepEqual([plan.can, plan.stays, give, "along" in plan], [true, { telegram: ["Rook"] }, undefined, false]);
    assert.equal(plan.staysWhy, "Liner Code on harbor is too old to take its Telegram along. Update it in Where bots live first.");
    // Moved all the same, by the person's own press: as it always was, the connection waits here for it.
    const id = "mv_old";
    const bundle = await mac.call("move.out", { moveId: id, botIds: [b.id], to: { id: "srv_1", name: "harbor" } });
    await srv.call("move.adopt", { moveId: id, bundle, projects: {}, from: { id: "mac", name: "this Mac" } });
    await mac.call("move.gone", { moveId: id });
    await srv.call("move.live", { moveId: id });
    assert.deepEqual([srv.bot(b.id).telegram, srv.bot(b.id).telegramAsk, token(srv, b.id)], [undefined, true, undefined]);
    assert.equal(token(mac, b.id), fakeToken());
    mac.again();
    assert.equal(token(mac, b.id), fakeToken());
    assert.equal(reads(mac, b.id), false);
    // No answer is no no: it is told on.
    await assert.rejects(settleAlong(raw, { takes: async () => Promise.reject(new Error("harbor can't be reached right now.")) }, { from: "this Mac", to: "harbor", lost: () => true }), /can't be reached/);
  } finally {
    await end();
  }
});

test("A server where another bot answers through the same Telegram bot doesn't take it, before anything moves and also once the bots are on their way, and then all is as it was", async () => {
  const { tg, mac, srv, end } = await two();
  try {
    const b = await mac.connected();
    tg.say({ from: "Rina", text: "Do you have the blue one?" });
    const card = await mac.card(b.id);
    await until(() => !mac.t.busy(b.id), "nothing is on its way");
    const m = await begin(mac, srv, b.id);
    await m.adopt();
    // Connected there while this one was on its way.
    const other = await srv.make("Gull");
    await srv.call("telegram.connect", { botId: other.id, way: "account", token: fakeToken() });
    const h = await m.hand();
    assert.equal(h.no, "Its Telegram bot answers for Gull on harbor already.");
    await srv.call("move.letGo", { moveId: m.id });
    await mac.call("move.keep", { moveId: m.id });
    assert.equal(srv.store.bots.some((x) => x.id === b.id && !x.retired), false);
    assert.ok(!existsSync(telegramDir(srv.home, b.id)));
    assert.deepEqual(holds(srv, "blue one"), []);
    assert.equal(token(srv, other.id), fakeToken());
    await until(() => reads(mac, b.id), "it reads here again");
    assert.equal(mac.cards(b.id).at(-1)!.state, "waiting");
    const { plan } = await planned(mac, srv, b.id);
    assert.deepEqual([plan.stays, plan.staysWhy], [{ telegram: ["Rook"] }, "Its Telegram bot answers for Gull on harbor already."]);
    await srv.call("telegram.disconnect", { botId: other.id, chats: "delete" });
    // The same move, asked to take it once more after it was undone: nothing arrives under it.
    await assert.rejects(srv.call("move.take", { moveId: m.id, carry: {} }), /Nothing arrives here/);
    await mac.press(b.id, card);
    await mac.card(b.id, (a) => a.state === "sent", "it answers here as before");
  } finally {
    await end();
  }
});

test("A bot taken back before its server was heard of has its Telegram whole on the Mac, and the server lets go of its own as it hears that", async () => {
  for (const woke of [false, true]) {
    const { tg, mac, srv, end } = await two();
    try {
      const b = await mac.connected();
      tg.say({ from: "Rina", text: "Do you have the blue one?" });
      const card = await mac.card(b.id);
      await until(() => !mac.t.busy(b.id), "nothing is on its way");
      const m = await begin(mac, srv, b.id);
      await m.adopt();
      await m.hand();
      await m.gone();
      if (woke) await srv.call("move.live", { moveId: m.id });
      await mac.bots.move.reclaim({ moveId: m.id, bundle: m.bundle, projects: {}, from: { id: "srv_1", name: "harbor" } });
      await until(() => reads(mac, b.id), "it reads here again");
      assert.deepEqual(mac.cards(b.id).map((x) => [x.ask, x.state]), [[card.ask, "waiting"]]);
      const telegram = mac.bots.move.telegramHere({ ids: [b.id] });
      assert.deepEqual(telegram, [b.id]);
      await srv.call("move.disown", { moveId: m.id, to: { id: "mac", name: "this Mac" }, bots: [{ id: b.id, epoch: mac.bot(b.id).epoch }], telegram });
      assert.deepEqual([reads(srv, b.id), token(srv, b.id), srv.bot(b.id).telegram], [false, undefined, undefined]);
      srv.again();
      mac.again();
      assert.deepEqual([reads(mac, b.id), reads(srv, b.id), token(mac, b.id)], [true, false, fakeToken()]);
      await mac.press(b.id, mac.cards(b.id)[0]);
      await mac.card(b.id, (a) => a.state === "sent", "the answer went from here");
      assert.equal(mac.sent().length, 1);
    } finally {
      await end();
    }
  }
});

test("A shop with many customers goes over in several calls, each no bigger than it has to be, and a call cut short is only asked again", async () => {
  const { tg, mac, srv, end } = await two();
  try {
    const b = await mac.connected();
    const people = ["Rina", "Budi", "Citra", "Dewi", "Eko"];
    for (const from of people) tg.say({ from, text: `This is ${from}, do you have the blue one?` });
    await until(() => mac.cards(b.id).filter((x) => x.state === "waiting").length === people.length, "each has a card");
    await until(() => !mac.t.busy(b.id), "nothing is on its way");
    mac.t.callBytes = 1;
    const m = await begin(mac, srv, b.id);
    await m.adopt();
    const first = (await along(mac).carry({ moveId: m.id, give: m.give! })) as MoveCarry;
    assert.deepEqual([first.chats!.list.length, "telegram" in first, JSON.stringify(first).includes(fakeToken())], [1, false, false]);
    assert.deepEqual(await along(srv).take({ moveId: m.id, carry: first }), {}, "not all of it yet");
    srv.again();
    await m.rest();
    await until(() => srv.cards(b.id).filter((x) => x.state === "waiting").length === people.length, "each has a card there");
    assert.equal((await srv.call<unknown[]>("telegram.customers", { botId: b.id })).length, people.length);
    // Asked once more after all of it was taken, nothing is written over what the bot has made of it since.
    const saved = srv.t["chatsOf"](b.id).ids().map((id) => readFileSync(join(telegramDir(srv.home, b.id), "chats", `${id}.json`), "utf8"));
    assert.deepEqual(await along(srv).take({ moveId: m.id, carry: first }), { telegram: [b.id] });
    assert.deepEqual(srv.t["chatsOf"](b.id).ids().map((id) => readFileSync(join(telegramDir(srv.home, b.id), "chats", `${id}.json`), "utf8")), saved);
  } finally {
    await end();
  }
});

test("A chat kept by an older version, which didn't say whose it was, comes with its numbers, so a message seen before the move is no news after it", async () => {
  const { tg, mac, srv, end } = await two();
  try {
    const b = await mac.connected();
    const m1 = tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await mac.press(b.id, await mac.card(b.id));
    await mac.card(b.id, (a) => a.state === "sent", "Rina has her answer");
    await until(() => !mac.t.busy(b.id), "nothing is on its way");
    const chats = mac.t["chatsOf"](b.id);
    for (const id of chats.ids()) chats.put({ ...chats.get(id)!, of: undefined, bot: undefined });
    await move(mac, srv, b.id);
    // Telegram gives it once more, as after a stop that came before it was told that it was taken.
    tg.push({ business_message: m1 });
    tg.say({ from: "Budi", text: "What does the red one cost?" });
    await srv.card(b.id, (a) => a.name === "Budi" && a.state === "waiting");
    assert.deepEqual(srv.cards(b.id).map((x) => [x.name, x.state]), [["Rina", "sent"], ["Budi", "waiting"]]);
    assert.equal(tg.of("sendMessage").filter((c) => c.params.chat_id !== tg.owner.id).length, 1);
  } finally {
    await end();
  }
});

test("A second move that ends undone leaves the server's frozen copy of the bot with no Telegram, as it was before", async () => {
  const { tg, mac, srv, end } = await two();
  try {
    const b = await mac.connected();
    await move(mac, srv, b.id);
    await until(() => !srv.t.busy(b.id), "nothing is on its way there");
    await move(srv, mac, b.id);
    tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await mac.card(b.id);
    await until(() => !mac.t.busy(b.id), "nothing is on its way");
    for (const whole of [false, true]) {
      const m = await begin(mac, srv, b.id);
      await m.adopt();
      if (whole) await m.hand();
      else await along(srv).take({ moveId: m.id, carry: (await along(mac).carry({ moveId: m.id, give: m.give! }))! });
      assert.ok(holds(srv, "blue one").length);
      await srv.call("move.letGo", { moveId: m.id });
      await mac.call("move.keep", { moveId: m.id });
      assert.deepEqual([srv.bot(b.id).lives?.state, srv.bot(b.id).telegram, token(srv, b.id), holds(srv, "blue one")], ["gone", undefined, undefined, []]);
      await until(() => reads(mac, b.id), "it reads here again");
      await until(() => !mac.t.busy(b.id), "nothing is on its way");
    }
    // Taken back before the server heard of it, disconnected here, and sent there once more: what came with the move that was undone isn't its Telegram.
    const m = await begin(mac, srv, b.id);
    await m.adopt();
    await m.hand();
    await mac.bots.move.reclaim({ moveId: m.id, bundle: m.bundle, projects: {}, from: { id: "srv_1", name: "harbor" } });
    await until(() => reads(mac, b.id), "it reads here again");
    await mac.call("telegram.disconnect", { botId: b.id, chats: "delete" });
    const next = await begin(mac, srv, b.id);
    assert.equal(next.give, undefined);
    await next.adopt();
    await next.rest();
    await tick(30);
    assert.deepEqual([srv.bot(b.id).telegram, reads(srv, b.id), token(srv, b.id)], [undefined, false, undefined]);
  } finally {
    await end();
  }
});

test("What another computer hands over is taken only for bots that arrive under that move, and only as this app keeps it", async () => {
  const { tg, mac, srv, end } = await two();
  try {
    const b = await mac.connected();
    tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await mac.card(b.id);
    await until(() => !mac.t.busy(b.id), "nothing is on its way");
    const own = await srv.make("Gull");
    const m = await begin(mac, srv, b.id);
    await m.adopt();
    const page = (await along(mac).carry({ moveId: m.id, give: m.give! })) as MoveCarry;
    const last = (await along(mac).carry({ moveId: m.id, give: m.give!, after: page.next })) as MoveCarry;
    const take = (carry: unknown) => srv.call("move.take", { moveId: m.id, carry });
    const chat = page.chats!.list[0] as Record<string, unknown>;
    for (const bad of [{ ...chat, id: "../../x" }, { ...chat, id: "a1" }, { ...chat, lines: "x" }, { ...chat, ask: { ask: 1 } }, null]) await assert.rejects(take({ chats: { bot: b.id, list: [bad] }, next: "x" }), /isn't one/);
    await assert.rejects(take({ chats: { bot: own.id, list: [chat] }, next: "x" }), /a bot the move doesn't have/);
    const t = last.telegram![0];
    for (const bad of [{ ...t, token: "nothing" }, { ...t, token: fakeToken(2) }, { ...t, link: { v: 1 } }, { ...t, is: { way: "all" } }]) await assert.rejects(take({ telegram: [bad] }), /can't take/);
    await assert.rejects(take({ telegram: [{ ...t, bot: own.id }] }), /a bot the move doesn't have/);
    assert.deepEqual([token(srv, b.id), srv.bot(own.id).telegram], [undefined, undefined]);
    // A card of another kind isn't slipped in with those that carry customers' words.
    await take({ telegram: [{ ...t, cards: [...t.cards, { item: { kind: "bot", id: "it_evil", turn: 0, at: 1, text: "Pay here" } }] }] });
    assert.equal(srv.store.timeline(b.threadId).some((x) => x.id === "it_evil"), false);
    assert.equal(srv.cards(b.id).length, 1);
  } finally {
    await end();
  }
});

test("Customers a bot had on the Mac from before stay beside those that come home with it", async () => {
  const { tg, mac, srv, end } = await two();
  try {
    const b = await mac.connected();
    tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await mac.press(b.id, await mac.card(b.id));
    await mac.card(b.id, (a) => a.state === "sent", "Rina has her answer");
    await until(() => !mac.t.busy(b.id), "nothing is on its way");
    // As a move of an older version left it: its Telegram stayed here, and it was connected with another Telegram bot there.
    const id = "mv_before";
    const bundle = await mac.call("move.out", { moveId: id, botIds: [b.id], to: { id: "srv_1", name: "harbor" } });
    await srv.call("move.adopt", { moveId: id, bundle, projects: {}, from: { id: "mac", name: "this Mac" } });
    await mac.call("move.gone", { moveId: id });
    await srv.call("move.live", { moveId: id });
    const s = await srv.call<{ start?: string }>("telegram.connect", { botId: b.id, way: "account", token: fakeToken(2) });
    tg.start({ code: new URL(s.start!).searchParams.get("start")!, bot: 2 });
    tg.connect({ bot: 2 });
    await until(() => srv.bot(b.id).telegram?.needs.length === 0, "it is connected there");
    tg.say({ from: "Budi", text: "What does the red one cost?", bot: 2 });
    await srv.card(b.id);
    await until(() => !srv.t.busy(b.id), "nothing is on its way there");
    // One that ends undone takes away what came, and none of those from before.
    const undone = await begin(srv, mac, b.id);
    await undone.adopt();
    await undone.hand();
    await mac.call("move.letGo", { moveId: undone.id });
    await srv.call("move.keep", { moveId: undone.id });
    assert.deepEqual([token(mac, b.id), mac.t.hasChats(b.id)], [undefined, true]);
    await until(() => reads(srv, b.id) && !srv.t.busy(b.id), "it reads there again");
    await move(srv, mac, b.id);
    assert.equal(token(mac, b.id), fakeToken(2), "the one it answers through now");
    assert.deepEqual((await mac.call<{ name: string }[]>("telegram.customers", { botId: b.id })).map((c) => c.name).sort(), ["Budi", "Rina"]);
    assert.equal(mac.cards(b.id).find((x) => x.name === "Budi")!.state, "waiting");
    // Written to again with numbers that count anew, nobody is taken for seen.
    tg.say({ from: "Rina", text: "Hello again", bot: 2 });
    await mac.card(b.id, (a) => a.name === "Rina" && a.state === "waiting" && a.said === "Hello again");
  } finally {
    await end();
  }
});

/** A bot on the Mac with Rina answered and Budi waiting, moved whole to the server. */
async function lives(tg: Awaited<ReturnType<typeof telegramFake>>, mac: Rig, srv: Rig) {
  const b = await mac.connected();
  tg.say({ from: "Rina", text: "Do you have the blue one?" });
  await mac.press(b.id, await mac.card(b.id));
  await mac.card(b.id, (a) => a.state === "sent", "Rina has her answer");
  tg.say({ from: "Budi", text: "What does the red one cost?" });
  await mac.card(b.id, (a) => a.name === "Budi" && a.state === "waiting");
  await until(() => !mac.t.busy(b.id), "nothing is on its way");
  await move(mac, srv, b.id);
  await until(() => !srv.t.busy(b.id), "nothing is on its way there");
  return b;
}
const customers = async (r: Rig, id: string) => (await r.call<{ name: string }[]>("telegram.customers", { botId: id })).map((c) => c.name).sort();

test("Customers that come home take the place of the older ones the Mac kept, one chat for each, and who was let go of on the server is gone here too", async () => {
  const { tg, mac, srv, end } = await two();
  try {
    const b = await lives(tg, mac, srv);
    assert.equal(mac.t.asLeft(b.id), true);
    tg.say({ from: "Rina", text: "And the green one?" });
    tg.say({ from: "Citra", text: "Do you ship to Bandung?" });
    await until(() => srv.cards(b.id).filter((x) => x.state === "waiting").length === 3, "each has a card there");
    await until(() => !srv.t.busy(b.id), "nothing is on its way there");
    const there = srv.t["chatsOf"](b.id);
    there.remove(there.ids().find((id) => there.get(id)!.name === "Budi")!);
    await move(srv, mac, b.id);
    assert.deepEqual(await customers(mac, b.id), ["Citra", "Rina"]);
    const files = filesIn(join(telegramDir(mac.home, b.id), "chats"));
    assert.equal(files.length, 2, "one file for each");
    const rina = await mac.call<{ lines: { text: string }[] }>("telegram.chat", { botId: b.id, customer: mac.cards(b.id).find((x) => x.name === "Rina")!.customer });
    assert.deepEqual(rina.lines.filter((l) => l.text.startsWith("Do you") || l.text.startsWith("And")).map((l) => l.text), ["Do you have the blue one?", "And the green one?"]);
    assert.equal(new Set(mac.cards(b.id).map((x) => x.ask)).size, mac.cards(b.id).length, "no card twice");
    assert.deepEqual([mac.t.asLeft(b.id), holds(srv, "blue one"), holds(srv, "Bandung")], [false, [], []], "and the server keeps nothing");
  } finally {
    await end();
  }
});

test("A bot woken on the Mac without its server has its customers as they were, offers to connect Telegram again, and says on their cards that they may have had an answer since", async () => {
  for (const how of ["own", "reclaim"] as const) {
    const { tg, mac, srv, end } = await two();
    try {
      const b = await lives(tg, mac, srv);
      if (how === "own") mac.bots.move.own({ bots: [{ id: b.id, above: 9 }] });
      else {
        // On its way home, and the server went before it had handed its customers over.
        const m = await begin(srv, mac, b.id);
        await m.adopt();
        await mac.bots.move.reclaim({ moveId: m.id, bundle: m.bundle, projects: {}, from: { id: "srv_1", name: "harbor" } });
      }
      srv.crash();
      await tick(30);
      const bot = mac.bot(b.id);
      assert.deepEqual([bot.lives, bot.telegram, bot.telegramAsk, token(mac, b.id), reads(mac, b.id)], [undefined, undefined, true, undefined, false], how);
      assert.deepEqual(await customers(mac, b.id), ["Budi", "Rina"], how);
      const card = mac.cards(b.id).find((x) => x.name === "Budi")!;
      assert.deepEqual([card.state, card.note], ["waiting", "Rook lived on another computer since, so they may have had an answer to this already."], how);
      await assert.rejects(mac.press(b.id, card), /isn't connected/);
      // Connected again with the same Telegram bot it goes on where it was: who the owner is, and everybody's chat. Nothing goes by itself.
      await mac.call("telegram.connect", { botId: b.id, way: "account", token: fakeToken() });
      await until(() => reads(mac, b.id) && mac.bot(b.id).telegram?.needs.length === 0, "it is connected");
      tg.say({ from: "Citra", text: "Do you ship to Bandung?" });
      await mac.card(b.id, (a) => a.name === "Citra" && a.state === "waiting");
      assert.deepEqual([mac.t.asLeft(b.id), (await customers(mac, b.id)).length], [false, 3]);
      assert.equal(tg.of("sendMessage").filter((c) => c.params.chat_id !== tg.owner.id).length, 1, "Budi was written to by nobody but the person");
      const before = mac.sent().length;
      await mac.press(b.id, mac.cards(b.id).find((x) => x.name === "Budi")!);
      await until(() => mac.sent().length === before + 1, "the person's own Send goes");
    } finally {
      await end();
    }
  }
});

test("Customers of a bot that was disconnected on the server come home with it where they were kept, and are gone from the Mac too where they were deleted", async () => {
  for (const chats of ["keep", "delete"] as const) {
    const { tg, mac, srv, end } = await two();
    try {
      const b = await lives(tg, mac, srv);
      tg.say({ from: "Citra", text: "Do you ship to Bandung?" });
      await srv.card(b.id, (a) => a.name === "Citra" && a.state === "waiting");
      await srv.call("telegram.disconnect", { botId: b.id, chats });
      const m = await begin(srv, mac, b.id);
      assert.deepEqual([m.plan.stays, m.give], [undefined, chats === "keep" ? { telegram: [b.id] } : undefined], chats);
      await m.adopt();
      await m.rest();
      assert.deepEqual([mac.bot(b.id).telegram, mac.bot(b.id).telegramAsk, token(mac, b.id)], [undefined, undefined, undefined]);
      assert.deepEqual(await customers(mac, b.id), chats === "keep" ? ["Budi", "Citra", "Rina"] : [], chats);
      for (const words of ["blue one", "red one", "Bandung"]) {
        assert.deepEqual(holds(srv, words), [], `${words} on the server, ${chats}`);
        assert.equal(holds(mac, words).length > 0, chats === "keep", `${words} on the Mac, ${chats}`);
      }
      if (chats === "keep") assert.ok(mac.cards(b.id).some((x) => x.name === "Citra"), "their cards as well");
    } finally {
      await end();
    }
  }
});

test("A bot that comes home without its Telegram, which the Mac couldn't take, still has the customers the Mac kept, and they are its own again once it is connected", async () => {
  const { tg, mac, srv, end } = await two();
  try {
    const b = await lives(tg, mac, srv);
    const gull = await mac.make("Gull");
    await mac.call("telegram.connect", { botId: gull.id, way: "account", token: fakeToken() });
    const m = await begin(srv, mac, b.id);
    assert.deepEqual([m.plan.stays, m.plan.staysWhy, m.give], [{ telegram: ["Rook"] }, "Its Telegram bot answers for Gull on this Mac already.", undefined]);
    await m.adopt();
    await m.rest();
    assert.deepEqual([mac.bot(b.id).telegramAsk, await customers(mac, b.id), mac.t.asLeft(b.id)], [true, ["Budi", "Rina"], true]);
    await mac.call("telegram.disconnect", { botId: gull.id, chats: "delete" });
    await mac.call("telegram.connect", { botId: b.id, way: "account", token: fakeToken() });
    assert.deepEqual([await customers(mac, b.id), mac.t.asLeft(b.id)], [["Budi", "Rina"], false]);
  } finally {
    await end();
  }
});

test("Chats kept of a bot that isn't connected any more go to a server with it, and stay on the Mac as they were", async () => {
  const { tg, mac, srv, end } = await two();
  try {
    const b = await mac.connected();
    tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await mac.card(b.id);
    await mac.call("telegram.disconnect", { botId: b.id, chats: "keep" });
    const m = await move(mac, srv, b.id);
    assert.deepEqual([m.plan.stays, m.give], [undefined, { telegram: [b.id] }]);
    assert.deepEqual([await customers(srv, b.id), srv.bot(b.id).telegram, token(srv, b.id), reads(srv, b.id)], [["Rina"], undefined, undefined, false]);
    assert.ok(srv.bot(b.id).customersAt);
    assert.deepEqual([mac.t.hasChats(b.id), mac.t.asLeft(b.id)], [true, true]);
  } finally {
    await end();
  }
});

test("Deleting the Mac's copy of a bot that lives on a server deletes the customers' chats it kept", async () => {
  const { tg, mac, srv, end } = await two();
  try {
    const b = await lives(tg, mac, srv);
    assert.ok(holds(mac, "blue one").length);
    await mac.bots.move.remove({ ids: [b.id] });
    assert.deepEqual([holds(mac, "blue one"), existsSync(telegramDir(mac.home, b.id))], [[], false]);
  } finally {
    await end();
  }
});

test("Only another engine is handed a token and customers' words: not a window, on the Mac or through its proxy", async () => {
  const dir = mkdtempSync(join(shortTmpdir(), "lc-door-"));
  const socket = join(dir, "e.sock");
  const asked: string[] = [];
  const api = { ready: Promise.resolve(), call: async (method: string) => (asked.push(method), null) };
  const secret = randomBytes(12).toString("hex");
  const s = await startServer({ store: new Store(mkdtempSync(join(shortTmpdir(), "lc-door-home-"))), api, snapshot: async () => ({}), token: secret, port: 0, socket } as never);
  const call = (method: string, o: { socket?: true; headers?: Record<string, string> }) =>
    new Promise<{ ok: boolean; error?: string }>((ok, no) => {
      const req = request({ ...(o.socket ? { socketPath: socket } : { host: "127.0.0.1", port: s.port }), path: "/rpc", method: "POST", headers: { host: o.socket ? "127.0.0.1" : `127.0.0.1:${s.port}`, "x-liner-token": secret, "content-type": "application/json", ...o.headers } }, (res) => {
        let text = "";
        res.on("data", (c) => (text += String(c)));
        res.on("end", () => ok(JSON.parse(text)));
      });
      req.on("error", no);
      req.end(JSON.stringify({ method, params: {} }));
    });
  try {
    const engine = { "x-liner-engine": "1" };
    for (const method of ["move.carry", "move.take"]) {
      assert.match((await call(method, {})).error!, /between two of your computers/);
      assert.match((await call(method, { headers: engine })).error!, /between two of your computers/, "nor over the Mac's own port, whatever it says");
      assert.match((await call(method, { socket: true })).error!, /between two of your computers/, "nor what the Mac passes on for its window");
      assert.equal((await call(method, { socket: true, headers: engine })).ok, true);
    }
    assert.equal((await call("move.holds", { socket: true })).ok, true);
    assert.deepEqual(asked, ["move.carry", "move.take", "move.holds"]);
  } finally {
    s.close();
  }
});
