/*
  A bot's line to Telegram (engine/src/telegram): connecting with a token, who is taken for the owner, which account counts, what is
  said when Telegram can't be used, and that the token is in no answer, event, file, log or error. Against the stand-in in
  telegram-fake.ts, never the real one.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { TelegramSetup, VaultView } from "../../contracts/src/index.ts";
import { keyPlace } from "../src/providers/acp.ts";
import { keyPlaces } from "../src/providers/codex-keys.ts";
import { PACE, Poll, StartCode } from "../src/telegram/link.ts";
import { TgApi, TgError, telegramApi, TELEGRAM_API } from "../src/telegram/tg-api.ts";
import { telegramFake } from "./telegram-fake.ts";
import { codeOf, fakeToken, filesIn, logged, rig, tick, until } from "./telegram-line-rig.ts";

const TOKEN = fakeToken(1);
const SECRET = TOKEN.split(":")[1];
const link = (r: { home: string }, id: string) => JSON.parse(readFileSync(join(r.home, "bots", id, "telegram", "link.json"), "utf8"));

test("A token is checked with Telegram and kept in Vault, and it is in no answer, event, saved file, log line or row of the app", async () => {
  const r = await rig();
  try {
    const answers: string[] = [];
    const log = await logged(async () => {
      const b = await r.make();
      const s = await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "account", token: `  ${TOKEN}\n` });
      answers.push(JSON.stringify(s));
      assert.deepEqual([s.bot.telegram?.username, s.bot.telegram?.name, s.bot.telegram?.way, s.bot.telegram?.needs], ["yourshop_bot", "Your Shop", "account", ["start", "account"]]);
      assert.deepEqual([s.bot.telegram?.answers, s.bot.telegram?.mode, s.bot.telegram?.phone, s.bot.telegram?.always], [true, "show", true, { refunds: true, complaints: true, discounts: true }]);
      assert.match(s.start!, /^https:\/\/t\.me\/yourshop_bot\?start=[\w-]{22}$/);
      answers.push(JSON.stringify(await r.call("telegram.look", { botId: b.id })));
      // Every way a call can fail, with what is read, written to a customer and asked.
      r.tg.fault({ method: "getUpdates", status: "cut", times: 6 });
      r.tg.fault({ method: "getMe", status: "cut", times: 1 });
      answers.push(JSON.stringify(await r.call("telegram.look", { botId: b.id })));
      await until(() => r.bot(b.id).telegram?.trouble?.why === "net", "the trouble is told");
      const view = await r.call<VaultView>("vault.list", {});
      answers.push(JSON.stringify(view));
      assert.deepEqual(view.keys.map((k) => [k.id, k.label, k.what, k.place]), [[`telegram.${b.id}`, "Telegram token of Rook", "Answers customers on Telegram · goes only to api.telegram.org", "bots"]]);
      // A chat that quotes it by accident hides it.
      r.store.putItem(b.threadId, { kind: "notice", id: "n1", turn: 0, at: 1, text: `The token is ${TOKEN}.` });
      r.store.flush();
    });
    const everything = [log, ...answers, JSON.stringify(r.events), ...filesIn(r.home).map((f) => f.text)];
    for (const text of everything) assert.ok(!text.includes(SECRET), "the token's secret is in none of it");
    assert.ok(r.events.length > 5 && filesIn(r.home).some((f) => f.path.endsWith("state.json")), "there was something to look at");
    // It went to one address, and this stand-in is it.
    assert.ok(r.tg.of("getUpdates").length > 0);
  } finally {
    await r.end();
  }
});

test("A token that can't be right, that Telegram doesn't know, or that sends its messages elsewhere is refused in words, and nothing is kept of it", async () => {
  const r = await rig();
  try {
    const b = await r.make();
    const no = async (token: string | undefined, words: RegExp) => {
      const e = await r.call("telegram.connect", { botId: b.id, way: "bot", token }).then(() => undefined, (x: Error) => x);
      assert.match(e!.message, words);
      assert.ok(!e!.message.includes(SECRET) && !String(e!.stack).includes(SECRET));
      assert.equal(r.bot(b.id).telegram, undefined);
      assert.deepEqual((await r.call<VaultView>("vault.list", {})).keys, []);
    };
    await no("hello", /doesn't look like a bot's token/);
    await no(undefined, /no token to use yet/);
    // Letters that would change the address it is put in.
    await no(`${TOKEN}/../x`, /doesn't look like a bot's token/);
    await no(fakeToken(9), /Telegram doesn't know that token/);
    r.tg.shops[0].webhook = "https://other.example/hook";
    await no(TOKEN, /sends its messages to another service already/);
    assert.equal(r.tg.shops[0].webhook, "https://other.example/hook", "what is set there stays");
    assert.equal(r.tg.of("deleteWebhook").length, 0);
    r.tg.shops[0].webhook = "";
    r.tg.fault({ method: "getMe", status: "cut", times: 1 });
    await no(TOKEN, /Telegram didn't answer/);
    await assert.rejects(r.call("telegram.connect", { botId: b.id, way: "group", token: TOKEN }), /pick one/);
  } finally {
    await r.end();
  }
});

test("One Telegram bot answers for one bot of yours: a second is refused, also when both ask in the same moment or the token was made anew", async () => {
  const r = await rig();
  try {
    const a = await r.make("Rook");
    const b = await r.make("Wren");
    const both = await Promise.allSettled([a, b].map((x) => r.call("telegram.connect", { botId: x.id, way: "bot", token: TOKEN })));
    assert.deepEqual(both.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
    const other = r.bot(a.id).telegram ? b : a;
    await assert.rejects(r.call("telegram.connect", { botId: other.id, way: "bot", token: TOKEN }), /answers for (Rook|Wren) already/);
    // The same bot by its number, with another secret.
    const anew = `${TOKEN.split(":")[0]}:${"b".repeat(35)}`;
    r.tg.shops[0].token = anew;
    await assert.rejects(r.call("telegram.connect", { botId: other.id, way: "bot", token: anew }), /already/);
    assert.equal(r.bot(other.id).telegram, undefined);
  } finally {
    await r.end();
  }
});

test("Where nothing can keep the token safe, connecting says why and Telegram is never asked", async () => {
  for (const [o, words] of [[{ vaultOff: "The keychain can't be used." }, /Vault can't keep the token on this computer\. The keychain can't be used\./], [{ vault: false as const }, /no Vault here/]] as const) {
    const r = await rig(o);
    try {
      const b = await r.make();
      await assert.rejects(r.call("telegram.connect", { botId: b.id, way: "bot", token: TOKEN }), words);
      assert.equal(r.tg.calls.length, 0);
    } finally {
      await r.end();
    }
  }
});

test("On a server the token is in a file only its account reads, hidden from chats there, and gone when the bot is disconnected", async () => {
  const r = await rig({ server: true });
  try {
    const b = await r.connected({ way: "bot" });
    const file = join(r.home, "telegram-keys.json");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { [b.id]: TOKEN });
    if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
    r.store.putItem(b.threadId, { kind: "notice", id: "n1", turn: 0, at: 1, text: `It is ${TOKEN}` });
    assert.ok(!JSON.stringify(r.store.timeline(b.threadId)).includes(SECRET));
    r.again();
    // Hidden from the first moment of the next engine too.
    r.store.putItem(b.threadId, { kind: "notice", id: "n2", turn: 0, at: 1, text: `It is ${TOKEN}` });
    assert.ok(!JSON.stringify(r.store.timeline(b.threadId)).includes(SECRET));
    await r.call("telegram.disconnect", { botId: b.id, chats: "keep" });
    assert.ok(!existsSync(file));
  } finally {
    await r.end();
  }
});

test("The key file and the customers' chats are closed to agents, in the app's home, a server's and one that was moved", () => {
  const home = "/Users/x";
  for (const h of [`${home}/.liner-code`, `${home}/.liner-server`]) for (const f of ["telegram-keys.json", "bots/bot_1/telegram/link.json", "bots/bot_1/telegram/chats/a600001.json"]) assert.equal(keyPlace(join(h, f)), true, f);
  assert.equal(keyPlace(`${home}/.liner-code/bots/bot_1/files/prices.txt`), false);
  const was = process.env.LINER_HOME;
  process.env.LINER_HOME = "/data/liner";
  try {
    for (const f of ["telegram-keys.json", "bots/bot_1/telegram/chats/a1.json"]) assert.equal(keyPlace(join("/data/liner", f)), true, f);
    const closed = keyPlaces({ cwd: "/data/work", env: { HOME: home, LINER_HOME: "/data/liner" } });
    for (const h of ["/data/liner", `${home}/.liner-code`, `${home}/.liner-server`]) for (const f of ["telegram-keys.json", "bots/*/telegram", "bots/*/telegram/**"]) assert.equal(closed[join(h, f)], "deny", join(h, f));
  } finally {
    if (was === undefined) delete process.env.LINER_HOME;
    else process.env.LINER_HOME = was;
  }
});

test("Only the environment names another address for Telegram, and only one on this computer: any other gets no call", async () => {
  assert.equal(telegramApi({}), TELEGRAM_API);
  assert.equal(telegramApi({ LINER_TELEGRAM_API: "http://127.0.0.1:7801" }), "http://127.0.0.1:7801");
  for (const x of ["https://evil.example", "http://127.0.0.1.evil.example", "http://127.0.0.1@evil.example", "http://localhost:1", "https://127.0.0.1:1", "http://127.0.0.1:1/x", "nonsense"]) {
    assert.equal(telegramApi({ LINER_TELEGRAM_API: x }), undefined, x);
    await assert.rejects(new TgApi(telegramApi({ LINER_TELEGRAM_API: x }), TOKEN).call("getMe"), /has to be an address on this computer/);
  }
});

test("An error of a call to Telegram says how it ended and never holds the address, whatever went wrong", async () => {
  const r = await rig();
  try {
    const api = new TgApi(r.tg.url, TOKEN);
    const ends: Record<string, string> = {};
    // An address nobody listens on any more.
    const other = await telegramFake();
    const gone = other.url;
    await other.close();
    const fail = async (name: string, status: number | "hang" | "cut" | "lost", a = api) => {
      if (name !== "nobody") r.tg.fault({ method: "sendMessage", status, times: 1, ...(status === 400 ? { description: `Bad Request at bot${TOKEN}` } : {}) });
      const e = (await a.call("sendMessage", { chat_id: 1, text: "x" }, { ms: status === "hang" ? 150 : 5000 }).then(() => undefined, (x) => x)) as TgError;
      assert.ok(e instanceof TgError, name);
      for (const s of [e.message, String(e.stack), JSON.stringify(e), String(e.cause), e.said]) assert.ok(!s.includes(SECRET), `${name}: ${s}`);
      ends[name] = e.end;
    };
    await fail("bad", 400);
    await fail("server", 502);
    await fail("hang", "hang");
    await fail("cut", "cut");
    await fail("nobody", 0, new TgApi(gone, TOKEN));
    // Only a no that says so, and a call that never left, mean it wasn't done.
    assert.deepEqual(ends, { bad: "refused", server: "lost", hang: "lost", cut: "lost", nobody: "away" });
  } finally {
    await r.end();
  }
});

test("The owner is whoever opens the bot with the code, once: a wrong, used or old code, another chat and a plain Start make nobody the owner", async () => {
  const r = await rig();
  try {
    const b = await r.make();
    const s = await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "bot", token: TOKEN });
    const code = codeOf(s);
    // What strangers wrote stays at Telegram until the owner is known, so it is read again and again.
    const none = async (what: string) => {
      const from = r.tg.of("getUpdates").length;
      await until(() => r.tg.of("getUpdates").length > from + 2, what);
      assert.deepEqual([r.bot(b.id).telegram?.owner, link(r, b.id).owner], [undefined, undefined], what);
    };
    r.tg.start({ from: "Mallory" });
    await none("a plain Start");
    r.tg.start({ from: "Mallory", code: `${code.slice(0, -1)}${code.endsWith("A") ? "B" : "A"}` });
    await none("a code that is nearly right");
    r.tg.say({ from: "Mallory", way: "bot", text: `my code is /start ${code}` });
    await none("the code in other words");
    r.tg.say({ from: "Mallory", way: "bot", text: `/start ${code}`, chat: { id: -100123, type: "supergroup" } });
    await none("the code in a group");
    r.tg.say({ from: "Mallory", way: "bot", text: `/start ${code}`, chat: { type: "group" } });
    await none("the code in a chat that says it is no private one");
    r.tg.say({ from: { id: 777, is_bot: true, first_name: "Botty" }, way: "bot", text: `/start ${code}` });
    await none("the code from a bot");
    // Asked again, the same link is still good.
    assert.equal(codeOf(await r.call<TelegramSetup>("telegram.look", { botId: b.id })), code);
    r.tg.start({ from: "owner", code });
    await until(() => r.bot(b.id).telegram?.owner === "Sari", "the owner is known");
    assert.deepEqual(link(r, b.id).owner, { id: r.tg.owner.id, name: "Sari" });
    r.tg.start({ from: "Mallory", code });
    r.tg.say({ from: "Mallory", way: "bot", text: "I am the owner now" });
    await until(() => r.cards(b.id).some((x) => x.name === "Mallory" && x.said.endsWith("I am the owner now")), "Mallory is a customer");
    assert.equal(link(r, b.id).owner.id, r.tg.owner.id);
    assert.equal((await r.call<TelegramSetup>("telegram.look", { botId: b.id })).start, undefined, "the link is gone");
    // Mallory's own words held it, which is no use to anybody now.
    assert.ok(!filesIn(r.home).some((f) => f.text.replaceAll(`my code is /start ${code}`, "").includes(code)), "the code is only in memory and in the answer");
  } finally {
    await r.end();
  }
});

test("A Start code is good for half an hour and once, and a new one is made after that", () => {
  let now = 1000;
  const c = new StartCode(() => now);
  const first = c.get();
  assert.equal(c.get(), first);
  assert.deepEqual([c.is("x"), c.is(`${first}x`), c.is(first)], [false, false, true]);
  now += 30 * 60_000;
  assert.equal(c.is(first), false);
  const second = c.get();
  assert.notEqual(second, first);
  assert.equal(c.is(second), true);
  // Whoever acts on it lets it go once that is saved (telegram.ts owned).
  c.drop();
  assert.deepEqual([c.is(second), c.is("")], [false, false]);
});

test("Only the owner's own account counts: another's connection and what is written there are dropped, read by nobody and kept nowhere", async () => {
  const r = await rig();
  try {
    const b = await r.make();
    const s = await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "account", token: TOKEN });
    // Anybody can add any bot to their own account, also before the owner is known.
    const theirs = r.tg.connect({ user: "Mallory" });
    r.tg.start({ code: codeOf(s) });
    await until(() => r.bot(b.id).telegram?.owner === "Sari", "the owner is known");
    assert.deepEqual(r.bot(b.id).telegram?.needs, ["account"]);
    r.tg.say({ from: "Rina", conn: theirs.id, text: "words in a stranger's account" });
    // Nor when they add it, or change what it may do, now that the owner is known.
    const later = r.tg.connect({ user: "Eve" });
    r.tg.connect({ user: "Mallory" });
    r.tg.say({ from: "Rina", conn: later.id, text: "words in a stranger's account" });
    await until(() => r.tg.shops[0].updates.length === 0, "read");
    assert.deepEqual([r.bot(b.id).telegram?.needs, link(r, b.id).connection], [["account"], undefined]);
    r.tg.connect();
    await until(() => r.bot(b.id).telegram?.needs.length === 0, "it is connected");
    r.tg.connect({ user: "Eve" });
    r.tg.say({ from: "Rina", conn: theirs.id, text: "words in a stranger's account" });
    r.tg.say({ from: "Rina", conn: later.id, text: "words in a stranger's account" });
    r.tg.say({ from: "Dimas", text: "Hi" });
    const card = await r.card(b.id);
    assert.equal(card.name, "Dimas");
    assert.equal(r.cards(b.id).length, 1);
    assert.equal(r.asked.length, 1);
    assert.ok(!filesIn(r.home).some((f) => f.text.includes("stranger's account")) && !JSON.stringify(r.events).includes("stranger's account"));
    assert.equal(link(r, b.id).connection.user, r.tg.owner.id);
    // Mallory's switched off changes nothing of the owner's; the owner's own does.
    r.tg.connect({ user: "Mallory", enabled: false });
    r.tg.connect({ reply: false });
    await until(() => r.bot(b.id).telegram?.needs[0] === "reply", "it may not answer");
    r.tg.connect({ enabled: false });
    await until(() => r.bot(b.id).telegram?.needs[0] === "account", "it was taken off");
    await assert.rejects(r.press(b.id, card), /isn't connected to your Telegram account/);
    assert.deepEqual(r.sent(), []);
  } finally {
    await r.end();
  }
});

test("The account may be added before Start is pressed, and one whose news Telegram has let go is found by its first message", async () => {
  const r = await rig();
  try {
    const b = await r.make();
    const s = await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "account", token: TOKEN });
    r.tg.connect();
    await until(() => r.tg.shops[0].updates.length === 0, "it was read");
    assert.deepEqual(r.bot(b.id).telegram?.needs, ["start", "account"]);
    r.tg.start({ code: codeOf(s) });
    await until(() => r.bot(b.id).telegram?.needs.length === 0, "both are known");
    // Another bot of the shop, added while nothing ran here for more than a day: no news of it is left.
    const c = await r.make("Wren");
    const t = await r.call<TelegramSetup>("telegram.connect", { botId: c.id, way: "account", token: fakeToken(2) });
    r.tg.start({ code: codeOf(t), bot: 2 });
    await until(() => r.bot(c.id).telegram?.owner === "Sari", "the owner is known");
    r.tg.shops[1].connections.push({ id: "conn_late", user: r.tg.owner, user_chat_id: r.tg.owner.id, date: 1, rights: { can_reply: true }, is_enabled: true });
    r.tg.say({ from: "Rina", bot: 2, text: "Are you open?" });
    assert.equal((await r.card(c.id)).said, "Are you open?");
    assert.deepEqual(r.bot(c.id).telegram?.needs, []);
  } finally {
    await r.end();
  }
});

test("The offer to connect stays until all of it is done or the person says Not now, and the bot's chat is told when its standing changes", async () => {
  const r = await rig();
  try {
    const b = await r.make();
    r.store.putBot({ ...r.bot(b.id), telegramAsk: true });
    const s = await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "bot", token: TOKEN });
    assert.equal(r.bot(b.id).telegramAsk, true, "halfway it is still offered");
    const v = r.bot(b.id).version;
    r.tg.start({ code: codeOf(s) });
    await until(() => r.bot(b.id).telegram?.needs.length === 0, "connected");
    assert.equal(r.bot(b.id).telegramAsk, undefined);
    assert.equal(r.bot(b.id).version, v + 1);
    await r.call("telegram.update", { botId: b.id, phone: false, more: ["  Wholesale \n orders ", "wholesale orders"] });
    assert.deepEqual([r.bot(b.id).version, r.bot(b.id).telegram?.more], [v + 1, ["Wholesale orders"]]);
    await r.call("telegram.update", { botId: b.id, mode: "self" });
    assert.equal(r.bot(b.id).version, v + 2);
    r.tg.say({ from: "Rina", way: "bot", text: "Hi" });
    await until(() => r.sent().length === 1, "it answered");
    await tick(400);
    assert.equal(r.bot(b.id).version, v + 2, "customers who write change nothing the bot's chat is told");
    const w = await r.make("Wren");
    r.store.putBot({ ...r.bot(w.id), telegramAsk: true });
    const wv = r.bot(w.id).version;
    await r.call("telegram.later", { botId: w.id });
    assert.deepEqual([r.bot(w.id).telegramAsk, r.bot(w.id).version], [undefined, wv + 1]);
    for (const bad of [{ mode: "always" }, { answers: "no" }, { more: Array.from({ length: 11 }, (_, i) => `t${i}`) }, { more: ["x".repeat(61)] }, { welcome: "x".repeat(301) }]) await assert.rejects(r.call("telegram.update", { botId: b.id, ...bad }));
  } finally {
    await r.end();
  }
});

test("A line that blinks says nothing, one that stays away says so and clears by itself, and a wait Telegram asks for is waited out", async () => {
  const r = await rig();
  try {
    const b = await r.connected({ way: "bot" });
    const troubles = () => r.events.flatMap((e) => (e.type === "bot" && e.bot.id === b.id && e.bot.telegram?.trouble ? [e.bot.telegram.trouble.why] : []));
    // The call that is open ends first: a fault is for the calls after it.
    const kick = () => void r.tg.say({ from: "owner", way: "bot", text: "tick" });
    r.tg.fault({ method: "getUpdates", status: "cut", times: 1 });
    kick();
    await until(() => !r.tg.faults.length && r.tg.shops[0].updates.length === 0, "it went on");
    assert.deepEqual(troubles(), []);
    r.tg.fault({ method: "getUpdates", status: 503 });
    kick();
    await until(() => r.bot(b.id).telegram?.trouble?.why === "net", "it is told");
    assert.match(r.bot(b.id).telegram!.trouble!.text, /can't be reached now/);
    r.tg.faults.length = 0;
    const worked = Date.now();
    await until(() => !r.bot(b.id).telegram?.trouble, "and cleared");
    // A call is held for five seconds here: what is right again isn't told only when one ends.
    assert.ok(Date.now() - worked < 3000);
    r.tg.fault({ method: "getUpdates", status: 429, after: 1, times: 1 });
    kick();
    await until(() => !r.tg.faults.length, "it was asked to wait");
    const from = r.tg.of("getUpdates").length;
    await tick(700);
    assert.equal(r.tg.of("getUpdates").length, from, "nothing is asked meanwhile");
    await until(() => r.tg.of("getUpdates").length > from, "then it goes on");
    assert.equal(troubles().filter((x) => x !== "net").length, 0);
  } finally {
    await r.end();
  }
});

test("Another program that reads the bot's messages is named, and it is tried again until that one stops", async () => {
  const r = await rig();
  try {
    const b = await r.connected({ way: "bot" });
    r.tg.fault({ method: "getUpdates", status: 409 });
    r.tg.say({ from: "owner", way: "bot", text: "tick" });
    await until(() => r.bot(b.id).telegram?.trouble?.why === "taken", "it is told");
    assert.match(r.bot(b.id).telegram!.trouble!.text, /Another program reads this bot's messages/);
    r.tg.faults.length = 0;
    await until(() => !r.bot(b.id).telegram?.trouble, "and cleared");
  } finally {
    await r.end();
  }
});

test("A token Telegram stops taking ends the reading in words, and a new one of the same bot goes on where it was", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    r.tg.shops[0].gone = true;
    r.tg.say({ from: "Rina", text: "Hi" });
    await until(() => r.bot(b.id).telegram?.trouble?.why === "token", "it is told");
    const from = r.tg.of("getUpdates").length;
    await tick(300);
    assert.equal(r.tg.of("getUpdates").length, from, "it isn't asked for ever");
    const anew = `${TOKEN.split(":")[0]}:${"b".repeat(35)}`;
    Object.assign(r.tg.shops[0], { gone: false, token: anew });
    r.tg.say({ from: "Dimas", text: "Still there?" });
    await r.call("telegram.connect", { botId: b.id, way: "account", token: anew });
    assert.deepEqual([r.bot(b.id).telegram?.trouble, r.bot(b.id).telegram?.needs, r.bot(b.id).telegram?.owner], [undefined, [], "Sari"], "the owner and the account stay");
    await until(() => r.cards(b.id).some((c) => c.name === "Dimas"), "what was written meanwhile comes in");
    assert.equal(r.cards(b.id).filter((c) => c.name === "Rina").length <= 1, true);
  } finally {
    await r.end();
  }
});

test("A token Vault can't give back is said so, and a pasted one takes its place", async () => {
  const r = await rig();
  try {
    const b = await r.connected({ way: "bot" });
    r.crash();
    r.key = "";
    const s = await rig({ tg: r.tg, home: r.home });
    assert.equal(s.bot(b.id).telegram?.trouble?.why, "key");
    await assert.rejects(s.call("telegram.connect", { botId: b.id, way: "bot", token: TOKEN }), /Vault can't be opened/);
    await s.call("vault.startOver", {});
    await s.call("telegram.connect", { botId: b.id, way: "bot", token: TOKEN });
    assert.deepEqual([s.bot(b.id).telegram?.trouble, s.bot(b.id).telegram?.needs], [undefined, []]);
    await s.t.stop();
    await s.runtime.shutdown();
  } finally {
    await r.end();
  }
});

test("Another way for customers to write takes the token that is kept, and with none kept it says so", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    r.tg.say({ from: "Rina", text: "Hi" });
    const card = await r.card(b.id);
    const s = await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "bot" });
    assert.deepEqual([s.bot.telegram?.way, s.bot.telegram?.needs, s.bot.telegram?.welcome], ["bot", [], "Hi! How can I help you?"]);
    assert.equal(r.cards(b.id).find((c) => c.ask === card.ask)?.state, "mine", "what waited there is the person's own now");
    r.tg.say({ from: "Rina", way: "account", text: "to the account" });
    r.tg.say({ from: "Dimas", way: "bot", text: "to the bot" });
    await until(() => r.cards(b.id).some((c) => c.name === "Dimas"), "the bot is written to");
    assert.ok(!r.cards(b.id).some((c) => c.said === "to the account"), "and the account isn't read any more");
    const w = await r.make("Wren");
    await assert.rejects(r.call("telegram.connect", { botId: w.id, way: "bot" }), /no token to use yet/);
  } finally {
    await r.end();
  }
});

test("What came is saved before Telegram is told so: an engine that dies in between gets it again, and seen twice it changes nothing", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    const was = link(r, b.id).offset;
    r.tg.say({ from: "Rina", text: "Hi" });
    const card = await r.card(b.id);
    await until(() => r.tg.shops[0].updates.length === 0, "it was confirmed");
    const said = r.tg.chat("Rina")[0];
    // The same again, as after a crash before the offset was saved.
    r.crash();
    const file = join(r.home, "bots", b.id, "telegram", "link.json");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(file, JSON.stringify({ ...link(r, b.id), offset: was }));
    r.tg.shops[0].updates.push({ update_id: was, business_message: said });
    r.again();
    await until(() => r.tg.shops[0].updates.length === 0, "it was read again");
    await tick(150);
    assert.deepEqual(r.cards(b.id).map((c) => [c.ask, c.v, c.state]), [[card.ask, 1, "waiting"]]);
    assert.equal(r.asked.length, 1, "and nothing was written twice");
    assert.equal((await r.call<{ lines: unknown[] }>("telegram.chat", { botId: b.id, customer: card.customer })).lines.length, 1);
  } finally {
    await r.end();
  }
});

test("Something broken in what comes is left behind, and what can't be saved is asked for again", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    for (const x of [{ business_message: "x" }, { business_message: { message_id: "1", chat: 5 } }, { callback_query: null }, { business_message: { message_id: 1e300, from: {}, chat: {} } }, { nothing: 1 }]) r.tg.push(x as never);
    r.tg.say({ from: "Rina", text: "Hi" });
    assert.equal((await r.card(b.id)).name, "Rina");
    // The disk is full: the message stays at Telegram until it can be kept.
    const c = r.t["kept"].get(b.id)!;
    const put = c.put.bind(c);
    let full = 0;
    c.put = () => {
      full++;
      throw Object.assign(new Error("no space"), { code: "ENOSPC", syscall: "write" });
    };
    const log = await logged(async () => {
      r.tg.say({ from: "Dimas", text: "Words that can't be saved" });
      await until(() => full > 1, "it was tried again");
    });
    assert.ok(!log.includes("Words that"));
    assert.equal(r.tg.shops[0].updates.length, 1, "not confirmed");
    c.put = put;
    await until(() => r.cards(b.id).some((x) => x.name === "Dimas"), "and then it is there");
  } finally {
    await r.end();
  }
});

test("A computer that slept lets go of the call that hung through it and asks again at once, and so does one whose internet is back", async () => {
  let calls = 0;
  const api = { call: (_m: string, _p: unknown, o: { signal: AbortSignal }) => (calls++, new Promise((_, no) => o.signal.addEventListener("abort", () => no(new TgError("stopped", "Stopped."))))) } as never;
  const hooks = { take: () => {}, first: (x: unknown[]) => x.length, soon: () => true, ready: async () => {}, offset: () => 0, moved: () => {}, trouble: () => {}, works: () => {} };
  const p = new Poll(api, hooks, { ...PACE, beat: 20, slept: 500 });
  await tick(80);
  assert.equal(calls, 1, "a call that is held is left alone");
  // Nothing runs while it sleeps, timers neither.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 700);
  await until(() => calls === 2, "asked again");
  p.stop();
  await p.done;
  const r = await rig();
  try {
    const b = await r.connected({ way: "bot" });
    r.t["lines"].get(b.id)!.poll!["pace"].most = 60_000;
    r.t["lines"].get(b.id)!.poll!["pace"].first = 60_000;
    let back: (() => void) | undefined;
    Object.defineProperty(r.runtime, "net", { value: { now: true, whenBack: (go: () => void) => (back = go), stop: () => {} } });
    r.t["lines"].get(b.id)!.poll!["pace"].grace = 0;
    r.tg.fault({ method: "getUpdates", status: "cut", times: 1 });
    r.tg.say({ from: "owner", way: "bot", text: "tick" });
    await until(() => r.bot(b.id).telegram?.trouble?.why === "net" && Boolean(back), "it waits");
    const from = r.tg.of("getUpdates").length;
    await tick(200);
    assert.equal(r.tg.of("getUpdates").length, from);
    back!();
    await until(() => !r.bot(b.id).telegram?.trouble, "it is back");
  } finally {
    await r.end();
  }
});
