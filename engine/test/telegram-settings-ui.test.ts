/*
  Connecting a bot to Telegram, its page in the bot's settings, and Knowledge: what the screens say and work out from data
  (ui/src/app/bots/telegram/telegram-words.ts, open-part.ts, settings/kit-words.ts), and the rules of the screens a test can hold by
  reading them, the token's above all. Run with `node --test engine/test/telegram-settings-ui.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { BotAnswer, BotTelegram, CustomerTry, KnownFile, TelegramHad, TelegramNeeds } from "../../contracts/src/index.ts";
import { addedWords, knowledgeLine, knownLine, tryWords } from "../../ui/src/app/bots/settings/kit-words.ts";
import { onBotPart, onConnect, openBotPart, openConnect, takePart } from "../../ui/src/app/bots/telegram/open-part.ts";
import { answersLine, asBefore, asLink, endsAs, toFinish, canGoOn, connectWords, isWhole, MODES, needWords, offersConnect, SAFE_SKILL, seenBy, stepAt, stepHead, stillWords, telegramRow, todos, told, tokenIn, troubleIn, wayWords, wrongWith } from "../../ui/src/app/bots/telegram/telegram-words.ts";
import { helloSaver, typedHello } from "../../ui/src/app/bots/telegram/hello.ts";
import { phoneOff } from "../src/telegram/phone.ts";
import { BOT_ROLES, roleSkills } from "../../contracts/src/index.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
/** A made-up token in pieces, so no scanner takes it for a real one. */
const TOKEN = ["7000000001", ["FAKE", "stand-in", "token", "for", "tests", "0001"].join("_")].join(":");
const tele = (o: Partial<BotTelegram> = {}): BotTelegram => ({ way: "account", username: "yourshop_bot", name: "Your Shop", needs: [], answers: true, mode: "show", phone: true, always: { refunds: true, complaints: true, discounts: true }, more: [], since: 0, ...o });
const waits = (...needs: TelegramNeeds[]) => tele({ needs });
const trouble = (why: NonNullable<BotTelegram["trouble"]>["why"]) => ({ why, text: `Trouble of ${why}.`, at: 0 });

/* ---------- The steps ---------- */

test("Connecting closed halfway is taken up at the first step with something left to do, and from the beginning once it is all done", () => {
  assert.deepEqual([undefined, waits("secretary", "start", "account"), waits("start", "account"), waits("reply"), waits()].map((t) => stepAt(t)), [1, 2, 3, 3, 1]);
});

test("Next waits for what its step asks: the bot found the way that was picked, Secretary Mode on, and then all of Telegram's part done", () => {
  assert.equal(canGoOn(1, "account", undefined), true);
  assert.equal(canGoOn(2, "account", undefined), false, "with no token there is nothing to go on with");
  assert.equal(canGoOn(2, "account", waits("secretary", "start", "account")), false);
  assert.equal(canGoOn(2, "account", waits("start", "account")), true);
  assert.equal(canGoOn(2, "bot", waits()), false, "a bot connected the one way isn't connected the other");
  assert.equal(canGoOn(3, "account", waits("account")), false);
  assert.equal(canGoOn(3, "account", waits()), true);
});

test("The steps say what to do in Telegram in the words the owner agreed to, with one control at most for each", () => {
  assert.deepEqual([1, 2, 3, 4].map((s) => stepHead(s as 1, "account").title), ["Who do customers write to?", "Make a bot to connect your account", "Connect it to your account", "How it starts"]);
  assert.deepEqual([2, 3].map((s) => stepHead(s as 2, "bot").title), ["Make your shop’s bot", "Say hello to it"]);
  assert.equal(stepHead(2, "account").line, "Your account stays yours. The bot answers private chats only, never groups or channels, and replies go out from you.", "why a bot is made at all, for somebody who picked their own account");
  assert.deepEqual([wayWords(tele({ way: "account" })), wayWords(tele({ way: "bot" }))], ["Your account · private chats only", "@yourshop_bot · private chats only"]);
  assert.deepEqual(todos(2, "account", "", "Kept in Vault on this Mac", false).map((t) => [t.name, t.line, t.act]), [
    ["Make a bot with @BotFather", "Send it /newbot and pick a name", "botfather"],
    ["Turn on Secretary Mode", "Send /mybots, your bot, Bot Settings", undefined],
    ["Paste the token it gives you", "Kept in Vault on this Mac, never in a chat", undefined],
  ]);
  assert.deepEqual(todos(3, "account", "yourshop_bot", "", false).map((t) => [t.name, t.act]), [["In Telegram, open Chat Automation", undefined], ["Add @yourshop_bot", "username"], ["Choose the chats it may see", undefined], ["Open @yourshop_bot, press Start", "start"]]);
  assert.deepEqual(todos(3, "bot", "yourshop_bot", "", true).map((t) => [t.name, t.act]), [["Open @yourshop_bot, press Start", "start"], ["Share its link with customers", "link"]]);
});

test("The link for customers is given only once you pressed Start, as nobody who writes before that can be told from you", () => {
  const [, share] = todos(3, "bot", "yourshop_bot", "", false);
  assert.deepEqual(share, { name: "Share its link with customers", line: "Once you pressed Start", off: true }, "read, with nothing to copy and no address to type off");
  assert.equal(todos(3, "bot", "yourshop_bot", "", true)[1].line, "t.me/yourshop_bot");
  assert.match(ui("bots/telegram/Connect.tsx"), /`Kept in Vault on \$\{os\.here\}`, !starting, /);
});

test("What still comes to you is said of what is on alone, in the agreed words while all of it is", () => {
  const says = (refunds: boolean, complaints: boolean, discounts: boolean) => stillWords({ refunds, complaints, discounts });
  assert.deepEqual([says(true, true, true), says(true, false, true), says(false, true, false), says(false, false, false)], ["Refunds, complaints and doubts still come to you", "Refunds, discounts and doubts still come to you", "Complaints and doubts still come to you", "Doubts still come to you"]);
  assert.match(ui("bots/telegram/Connect.tsx"), /m\.id === "self" \? stillWords\(t\.always\) : m\.line/);
});

test("What customers see is the bot that is connected, by its own name, and a made-up shop only while there is none", () => {
  assert.deepEqual([seenBy("bot", undefined), seenBy("bot", tele({ name: "Cups by Sari", username: "sari_cups_bot" }))].map((s) => `${s.name} ${s.line}`), ["Your Shop @yourshop_bot", "Cups by Sari @sari_cups_bot"]);
  assert.equal(seenBy("account", tele()).name, "Your name");
});

test("With a separate bot the last step says that your first message goes out at once, and what you change it to is kept however you leave", () => {
  const pop = ui("bots/telegram/Connect.tsx");
  assert.match(pop, /\{t\.way === "bot" && <Hello bot=\{bot\} now=\{t\.welcome \?\? TELEGRAM_WELCOME\} leaves=\{hello\} \/>\}/);
  const hello = pop.slice(pop.indexOf("function Hello("));
  assert.match(hello, /New customers get your first message at once/);
  assert.match(hello, /onBlur=\{\(\) => void saver\.save\(text, now\)\}/);
  assert.match(hello, /return \(\) => \(\(leaves\.current = null\), void last\.current\(\)\);/, "whatever takes the step away saves it");
  // Done, Escape, the × and a press beside it close by onClose, and Back by its own: each waits for the save, and stays when there was none.
  assert.match(pop, /open=\{shown\}\s*onClose=\{out\}/);
  assert.match(pop, /const out = \(\) => \(setShown\(false\), void left\(\)\.then\(\(ok\) => \(ok \? onClose\(\) : setShown\(true\)\)\)\);/);
  assert.match(pop, /void left\(\)\.then\(\(ok\) => ok && setStep\(\(step - 1\) as Step\)\)/);
});

test("A first message that wasn't saved, as the person kept a key out of it or the engine didn't answer, is still in its box, and there when the step opens again", async () => {
  const KEY = "Hi! Pay with sk_live_FAKE.";
  const asked: string[] = [];
  const said: string[] = [];
  let answer: (words: string) => Promise<unknown> = async () => {};
  const saver = helloSaver("b_1", { save: (w) => (asked.push(w), answer(w)), saved: () => said.push("saved"), fail: (e) => said.push((e as Error).message) });
  const now = "Hello.";
  assert.equal(await saver.leave(null, now), true, "with nothing typed the step goes at once");
  assert.equal(await saver.leave("  Hello. ", now), true);
  assert.deepEqual(asked, []);
  // The press on the × leaves the field too: one question, and both hear its answer.
  let back!: (e: Error) => void;
  answer = () => new Promise((_ok, no) => (back = no));
  const blurred = saver.save(KEY, now);
  const left = saver.leave(KEY, now);
  assert.deepEqual(asked, [KEY]);
  back(new Error("Not sent. The key is still in your words."));
  assert.deepEqual([await blurred, await left], [false, false], "the step stays, or comes back");
  assert.equal(said.at(-1), "Not sent. The key is still in your words.");
  assert.equal(typedHello("b_1"), KEY, "and it is true");
  assert.equal(typedHello("b_2"), null, "for that bot alone");
  // Left once more as it is, nobody is asked again, and the words are there the next time.
  assert.equal(await saver.leave(KEY, now), true);
  assert.deepEqual([asked.length, typedHello("b_1")], [1, KEY]);
  // Other words are saved as ever, and nothing is left to go on with.
  answer = async () => {};
  saver.typing();
  assert.equal(await saver.leave("Hi! We write back soon.", now), true);
  assert.deepEqual([asked.at(-1), said.at(-1), typedHello("b_1")], ["Hi! We write back soon.", "saved", null]);
});

test("What Telegram said so far stands under the steps as it comes: found, Secretary Mode, who the owner is, and that it may answer", () => {
  const says = (step: 2 | 3, way: "account" | "bot", t?: BotTelegram) => told(step, way, t).map((l) => `${l.k}: ${l.text}`);
  assert.deepEqual(says(2, "account"), [], "nothing is said before there is a token");
  assert.deepEqual(says(2, "account", waits("start")), ["ok: Found @yourshop_bot", "ok: Secretary Mode is on"]);
  assert.match(says(2, "account", waits("secretary"))[1], /^wait: Secretary Mode is off\. Turn it on for @yourshop_bot in @BotFather/);
  assert.deepEqual(says(2, "bot", tele({ way: "bot", needs: ["start"] })), ["ok: Found @yourshop_bot"], "a separate bot has no Secretary Mode to turn on");
  assert.deepEqual(says(2, "bot", waits()), [], "what is so of the other way isn't said of this one");
  assert.deepEqual(says(3, "account", waits("start", "account")), ["wait: Waiting for Telegram…"]);
  assert.deepEqual(says(3, "account", waits("account")).map((x) => x.slice(0, 4)), ["ok: ", "wait"]);
  assert.match(says(3, "account", waits("start"))[1], /press Start/);
  assert.match(says(3, "account", waits("reply"))[0], /^warn: @yourshop_bot is on your account, but it may not answer there/);
  assert.deepEqual(says(3, "account", waits()), ["ok: Connected to your account and your phone"]);
  assert.deepEqual(says(3, "bot", tele({ way: "bot" })), ["ok: It knows you"]);
  assert.deepEqual(says(3, "account", tele({ needs: ["start", "account"], trouble: trouble("net") })), ["warn: Trouble of net."], "nothing is waited for with a turning ring while Telegram can't be read");
});

test("Telegram's names for the ways to answer promise only what is so: the settings don't say refunds come to you, as they can be switched off there", () => {
  assert.deepEqual(MODES.map((m) => m.name), ["Show me first", "Answer easy ones by itself"]);
  assert.match(ui("bots/settings/Telegram.tsx"), /line: m\.id === "self" \? SELF_LINE : m\.line/);
});

test("A token that stops working halfway brings connecting back to the step with its field, and nothing goes on until another is pasted", () => {
  for (const why of ["token", "key"] as const) {
    const t = tele({ needs: ["start"], trouble: trouble(why) });
    assert.equal(stepAt(t), 2, why);
    assert.equal(stepAt({ ...t, needs: [] }), 2, "connected or not");
    assert.equal(canGoOn(2, "account", t), false);
    assert.deepEqual(told(2, "account", t), [{ k: "warn", text: `Trouble of ${why}.` }], "it isn't said to be found");
  }
  assert.equal(stepAt(tele({ needs: ["start"], trouble: trouble("net") })), 3, "no internet isn't the token's fault");
  assert.match(ui("bots/telegram/Connect.tsx"), /if \(noToken && step > 2\) setStep\(2\);/);
});

/* ---------- The token ---------- */

test("The token is found in @BotFather's whole message, and words that hold none are never sent", () => {
  assert.equal(tokenIn(TOKEN), TOKEN);
  assert.equal(tokenIn(`Done! Use this token to access the HTTP API:\n${TOKEN}\nKeep your token secure`), TOKEN);
  for (const no of ["", "yourshop_bot", "https://t.me/yourshop_bot", "12:30 tomorrow", "7000000001:short"]) assert.equal(tokenIn(no), undefined, no);
});

test("A token typed by hand is asked about once it is whole and never while it is being typed, and leaving the field sends nothing", () => {
  const typed = `7000000001:${"a".repeat(35)}`;
  assert.deepEqual([typed.slice(0, -1), typed].map(isWhole), [false, true]);
  const field = ui("bots/telegram/TokenField.tsx");
  assert.match(field, /insertFrom\(Paste\|Drop\)[^\n]*\|\| isWhole\(e\.currentTarget\.value\)\) take\(\);/);
  assert.doesNotMatch(field, /onBlur/, "closing the pop-up isn't a yes");
});

test("The token is read from its field once, wiped before the call, and never in the page's state, a log or the message box", () => {
  const field = ui("bots/telegram/TokenField.tsx");
  assert.match(field, /type="password"/);
  assert.match(field, /autoComplete="off"/);
  assert.doesNotMatch(field, /\bvalue=\{|useState[^\n]*(token|text|value)|console\.|localStorage|sessionStorage/i, "the field keeps its own words, and only while they are typed");
  const take = field.slice(field.indexOf("const take = "), field.indexOf("return ("));
  assert.ok(take.indexOf('el.value = ""') > 0 && take.indexOf('el.value = ""') < take.indexOf('rpc("telegram.connect"'), "wiped first, then asked");
  // One place sends it. The pop-up names the way alone when the engine has a token already.
  for (const f of ["bots/telegram/Connect.tsx", "bots/telegram/ConnectCard.tsx", "bots/settings/Telegram.tsx", "bots/BotSettings.tsx"]) assert.doesNotMatch(ui(f), /telegram\.connect"[^)]*token/, f);
  assert.match(ui("bots/telegram/Connect.tsx"), /rpc\("telegram\.connect", \{ botId: bot\.id, way \}\)/);
});

test("Your own Start link opens the app's own way and can be copied, and stands nowhere once you pressed Start", () => {
  const pop = ui("bots/telegram/Connect.tsx");
  assert.match(pop, /onClick=\{\(\) => url && bridge\.openExternal\(url\)\}/);
  assert.doesNotMatch(pop, /window\.open|target="_blank"|href=/);
  assert.match(pop, /start=\{starting \? start : undefined\}/, "it is handed on only while it is still to be opened");
  assert.match(pop, /if \(act !== "start" \|\| !needed\) return null;/);
  assert.equal(asLink("t.me/yourshop_bot?start=abc"), "https://t.me/yourshop_bot?start=abc");
  assert.equal(asLink("https://t.me/x"), "https://t.me/x");
});

test("Back from Telegram the pop-up looks again at once, and by itself while Secretary Mode is off, and never once nothing is left", () => {
  const pop = ui("bots/telegram/Connect.tsx");
  assert.match(pop, /window\.addEventListener\("focus", look\);/);
  assert.match(pop, /const every = step === 2 \? \(secretary \? LOOK_MS : 0\) : starting \? LINK_MS : 0;/);
  assert.match(pop, /const looks = Boolean\(t && t\.way === way && t\.needs\.length\) && \(step === 2 \|\| step === 3\);/);
  assert.match(pop, /window\.clearInterval\(timer\), window\.removeEventListener\("focus", look\)/);
});

/* ---------- The card in the chat ---------- */

test("The card in the chat stays until all is connected or you say Not now, and the pop-up doesn't go with it", () => {
  const card = ui("bots/telegram/ConnectCard.tsx");
  assert.match(card, /\{offersConnect\(bot\) \? <Offer/);
  assert.match(card, /\{open && <Connect bot=\{bot\} onClose=\{shut\} \/>\}/, "beside the card, not in it");
  assert.match(card, /rpc\("telegram\.later", \{ botId: bot\.id \}\)/);
  assert.match(card, /<p className="lc-sko-w">\{connectWords\(bot\)\}<\/p>/);
  assert.equal(connectWords({ telegram: { way: "bot", username: "shop_bot", needs: ["start"] } as unknown as BotTelegram, customersAt: 1 }), `Not finished yet. ${needWords("start", "shop_bot")}`, "halfway, it says what is next");
  assert.match(connectWords({}), /^Customers can keep writing to your own account, or to a separate bot\./);
  assert.equal(connectWords({ customersAt: 1 }), "Paste its token again and it goes on with the same customers. It answers nobody until then.", "one that came back without its token has its customers already");
  assert.doesNotMatch(card, /data-asking|warn/, "no orange edge on a card that waits");
});

test("One that answered by itself before its backup keeps its card until the person ends connecting, and another Telegram bot never takes that over", () => {
  const had = { way: "bot", username: "reef_bot", name: "Reef", answers: true, mode: "self", phone: true, always: { refunds: true, complaints: true, discounts: false }, more: [] } as TelegramHad;
  const t = (o: Partial<BotTelegram> = {}) => ({ way: "bot", username: "reef_bot", needs: [], mode: "show", ...o }) as BotTelegram;
  const back = { telegram: t(), telegramHad: had };
  assert.equal(toFinish(back), true);
  assert.equal(offersConnect(back), true, "though nothing is left to do in Telegram");
  assert.match(connectWords(back), /shows you each reply first until you finish/);
  assert.equal(endsAs(back), "self");
  assert.equal(endsAs(back, "show"), "show", "what was picked goes first");
  for (const b of [{ telegram: t({ username: "other_bot" }), telegramHad: had }, { telegram: t({ way: "account" }), telegramHad: had }, { telegram: t(), telegramHad: { ...had, mode: "show" as const } }]) assert.deepEqual([toFinish(b), offersConnect(b), endsAs(b)], [false, false, "show"]);
  assert.deepEqual([toFinish({ telegram: t() }), toFinish({ telegramHad: had }), toFinish({ telegram: t({ needs: ["start"] }), telegramHad: had })], [false, false, false]);
  assert.match(ui("bots/telegram/Connect.tsx"), /toFinish\(bot\) \? STEPS : stepAt\(/, "Go on opens at the step that is left");
  assert.match(ui("bots/telegram/Connect.tsx"), /const had = asBefore\(bot, t\.way\);/, "and that step offers it only for the same Telegram bot");
  assert.match(ui("bots/telegram/ConnectCard.tsx"), /rpc\("telegram\.update", \{ botId: bot\.id, mode: "show" \}\)/, "Not now would take away nothing here");
  // Its token in, it isn't asked for any more.
  assert.deepEqual(stepHead(2, "bot", had, true), { title: "Its token is back", line: "@reef_bot goes on with the same customers." });
  assert.doesNotMatch(JSON.stringify([stepHead(2, "bot", had, true), todos(2, "bot", "reef_bot", "Kept in Vault on this Mac", true, had, true)]), /BotFather|come along|again/);
});

test("The token of another Telegram bot than it had is asked about by its code, and stays in the field alone meanwhile", () => {
  const field = ui("bots/telegram/TokenField.tsx");
  assert.match(field, /e instanceof RpcError && e\.code === "CONFLICT"/);
  assert.doesNotMatch(field, /message (?:===|\.includes|\.startsWith)/);
  assert.match(field, /\{ botId, way, token, \.\.\.\(anyway \? \{ other: true as const \} : \{\}\) \}/);
  assert.match(field, /"Use it anyway" : "Use it"/);
  assert.match(field, /If you use it, customers who wait now are left for you to answer\./);
  assert.doesNotMatch(field, /use(?:State|Ref)[^\n]*token\b/i);
});

test("A bot back from its backup is connected again at its token, as it was before, and answers by itself only once the person ends there", () => {
  const had = { way: "bot", username: "reef_bot", name: "Reef", answers: true, mode: "self", phone: true, always: { refunds: true, complaints: true, discounts: false }, more: [] } as TelegramHad;
  assert.equal(stepAt(undefined, had), 2);
  assert.equal(stepAt(undefined), 1);
  assert.equal(stepAt({ needs: ["start"] }, had), 3, "once its token is in, it goes on where it stands");
  assert.deepEqual(stepHead(2, "bot", had), { title: "Paste its token again", line: "@reef_bot is still there in Telegram, with the same customers. Only its token didn’t come along." });
  const rows = todos(2, "bot", "", "Kept in Vault on this Mac", true, had);
  assert.equal(rows.length, 2);
  assert.match(rows[0].name, /@reef_bot/);
  assert.doesNotMatch(rows.map((r) => r.name + r.line).join(), /Make a bot|newbot|photo/);
  assert.equal(asBefore({ telegramHad: had }, "bot"), had);
  assert.equal(asBefore({ telegramHad: had }, "account"), undefined, "the other way is a new start");
  assert.equal(asBefore({ telegramHad: had, telegram: { username: "other_bot" } as BotTelegram }, "bot"), undefined, "another bot's token was pasted");
  assert.match(connectWords({ telegramHad: had }), /^Paste its token again/);
  const pop = ui("bots/telegram/Connect.tsx");
  assert.match(pop, /rpc\("telegram\.update", \{ botId: bot\.id, mode: endsAs\(bot, picked\.current\) \}\)/);
  assert.match(pop, /step === STEPS \? finish\(done\) : next\(\)/);
  assert.match(pop, /value=\{had\?\.mode \?\? t\.mode\}/);
});

test("The chat offers to connect while that isn't done and wasn't put off, and not beside the card for a token that stopped working", () => {
  assert.deepEqual([{ telegramAsk: true as const }, { telegramAsk: true as const, telegram: waits("start") }].map(offersConnect), [true, true]);
  assert.equal(offersConnect({ telegram: waits("start") }), false, "put off, or connected from its settings");
  assert.equal(offersConnect({ telegramAsk: true, telegram: waits() }), false, "all done");
  for (const why of ["token", "key"] as const) assert.equal(offersConnect({ telegramAsk: true, telegram: tele({ needs: ["start"], trouble: trouble(why) }) }), false, why);
  assert.equal(offersConnect({ telegramAsk: true, telegram: tele({ needs: ["start"], trouble: trouble("net") }) }), true, "no internet takes no card away");
});

test("A page of the settings asked for from the chat is opened once, and only for the bot it was asked of", () => {
  const heard: string[] = [];
  const stop = onBotPart("a", () => heard.push("a"));
  openBotPart("b", "files");
  assert.deepEqual(heard, [], "another bot's");
  assert.equal(takePart("a"), undefined);
  assert.equal(takePart("b"), "files");
  assert.equal(takePart("b"), undefined, "the settings opened again later start at their list");
  openBotPart("a", "telegram");
  assert.deepEqual(heard, ["a"]);
  assert.equal(takePart("a"), "telegram");
  stop();
  openBotPart("a", "files");
  assert.equal(heard.length, 1);
  takePart("a");
});

test("Go on, from anywhere in the bot's page, opens the one pop-up its chat has, and no other bot's", () => {
  const heard: string[] = [];
  const stops = ["a", "b"].map((id) => onConnect(id, () => heard.push(id)));
  openConnect("b");
  assert.deepEqual(heard, ["b"]);
  stops.forEach((stop) => stop());
  openConnect("b");
  assert.equal(heard.length, 1);
  assert.match(ui("bots/telegram/ConnectCard.tsx"), /onConnect\(bot\.id, \(\) => setOpen\(true\)\), \[bot\.id\]/);
});

test("A bot with nothing a reply can use is said to know nothing, whatever files it was given", () => {
  assert.match(ui("bots/telegram/ConnectCard.tsx"), /!k\.answers\.length && !k\.files\.some\(\(f\) => f\.customers === "yes"\)/, "a PDF alone teaches it nothing");
});

test("A token Telegram refuses is a card in the chat with its field, another stop is one line, and a connection that is only out is said in neither", () => {
  assert.deepEqual((["token", "key", "taken", "disk", "net"] as const).map((why) => troubleIn(tele({ trouble: trouble(why) }))?.as), ["card", "line", "line", "line", undefined]);
  assert.equal(troubleIn(tele()), undefined);
  assert.equal(troubleIn(undefined), undefined);
  const card = troubleIn(tele({ trouble: trouble("token") }))!.text;
  assert.ok(/^Nothing customers write comes in, and nothing is sent\./.test(card) && /@BotFather/.test(card) && /@yourshop_bot/.test(card), "what stopped, and where the new one is");
  assert.deepEqual((["key", "taken", "disk"] as const).map((why) => troubleIn(tele({ trouble: trouble(why) }))!.settings), [true, undefined, undefined], "the way to a field only where a token helps");
  assert.match(ui("bots/telegram/ConnectCard.tsx"), /<TokenField botId=\{bot\.id\} way=\{t\.way\} words="Paste a new token"/);
  assert.match(ui("bots/BotChat.tsx"), /<TroubleCard key=\{`trouble:\$\{bot\.id\}`\} bot=\{bot\} \/>\}\s*<\/div>/, "last in the chat, and by a key of its own: with ConnectCard's, beside it, the page drew that card over and over");
});

/* ---------- Its page in the settings ---------- */

test("Telegram's row says only what is so now: not connected, unfinished, what is wrong, or who customers write to and how it answers", () => {
  assert.deepEqual([undefined, waits("account"), tele({ trouble: trouble("token") }), tele(), tele({ way: "bot", mode: "self" }), tele({ answers: false })].map((t) => { const r = telegramRow(t); return `${r.name}: ${r.line}${r.tone ? ` (${r.tone})` : ""}`; }), ["Not connected: Connect it, and your customers can write to it there", "Your account: Not finished yet (warn)", "Your account: Needs a new token (warn)", "Your account: Shows you each reply first", "@yourshop_bot: Answers easy ones by itself", "Your account: Off. Every chat is yours"]);
});

test("Messages that can't be saved on this computer are said on Telegram's row, and its page says what to do with no control that couldn't help", () => {
  // The engine's word for it may be newer than the contract here.
  const t = tele({ trouble: trouble("disk" as "net") });
  assert.deepEqual(telegramRow(t), { name: "Your account", line: "Can’t save messages", tone: "warn" });
  assert.deepEqual(wrongWith(t), { text: "Trouble of disk." });
  assert.equal(stepAt({ ...t, needs: ["start"] }), 3, "another token wouldn't help");
});

test("Answer customers never says On while the bot, or all bots, are paused", () => {
  assert.equal(answersLine(tele(), { name: "Keel" }), "On");
  assert.equal(answersLine(tele(), { name: "Keel", paused: true }), "Keel is paused. Every chat is yours");
  assert.equal(answersLine(tele(), { name: "Keel", allPaused: true }), "All your bots are paused. Every chat is yours");
  assert.equal(answersLine(tele({ answers: false }), { name: "Keel" }), "Off. Every chat is yours");
});

test("What is wrong comes with the one thing that puts it right, and with no control where only time or another program can", () => {
  assert.deepEqual((["token", "key", "taken", "net"] as const).map((why) => wrongWith(tele({ trouble: trouble(why) }))?.fix), ["paste", "paste", undefined, undefined]);
  assert.deepEqual(wrongWith(waits("start", "account")), { text: needWords("start", "yourshop_bot"), fix: "steps" });
  assert.equal(wrongWith(tele()), undefined);
  assert.equal(wrongWith(tele({ needs: ["account"], trouble: trouble("token") }))?.fix, "paste", "a token that doesn't work comes first");
});

test("What always comes to you is offered only while something may go by itself, and what can't be switched off is no switch", () => {
  const page = ui("bots/settings/Telegram.tsx");
  assert.match(page, /<Unfold open=\{t\.mode === "self" \|\| topicAsks\.asking\}>\s*<Always /);
  assert.match(page, /\{ALWAYS_FIXED\.map\(\(name\) => \(\s*<div key=\{name\} className="lc-bs-row">\s*<span className="lc-bs-nm lc-grow">\{name\}<\/span>\s*<span className="lc-bs-ln">Always<\/span>/);
});

test("A first message and a topic being typed are asked about before Back or the skill leaves with them, one after the other", () => {
  const page = ui("bots/settings/Telegram.tsx");
  assert.match(page, /useInner\(inner, typedHello \|\| typedTopic \? \(\) => leave\(onBack\) : null\);/, "the panel's back arrow asks, and leaves at once with nothing typed");
  assert.match(page, /onClick=\{\(\) => leave\(\(\) => onSkill\(safe\.id\)\)\}/);
  assert.match(page, /useLeaving\(typedHello, \(\) => \(setHello\(null\), typedTopic && then\.current \? topicAsks\.leave\(\) : go\(\)\)\);/);
  assert.equal(page.match(/asking\.asking \? asking\.stay\(\) : asking\.leave\(\)/g)?.length, 2, "Escape in either field asks too");
  assert.match(ui("bots/settings/Leaving.tsx"), /onKeyDown=\{\(e\) => e\.key === "Escape" && \(e\.preventDefault\(\), e\.stopPropagation\(\), of\.stay\(\)\)\}/, "Escape on the question keeps the words");
  assert.match(ui("bots/BotSettings.tsx"), /<Telegram bot=\{bot\} inner=\{inner\} onBack=\{\(\) => setPart\(null\)\}/);
});

test("Staying safe opens the skill the Telegram support role brings, and shows only while the bot has it on", () => {
  const role = BOT_ROLES.find((r) => r.id === "telegram-support")!;
  assert.ok(roleSkills(role).some((s) => s.name === SAFE_SKILL));
  assert.match(ui("bots/settings/Telegram.tsx"), /skills\?\.find\(\(s\) => s\.name === SAFE_SKILL && s\.on\)/);
});

test("Disconnect asks first and keeps the customers' chats unless you say otherwise", () => {
  const page = ui("bots/settings/Telegram.tsx");
  const ask = page.slice(page.indexOf("function Disconnect("));
  assert.match(ask, /const \[keep, setKeep\] = useState\(true\);/);
  assert.match(ask, /chats: keep \? "keep" : "delete"/);
  assert.equal(page.match(/telegram\.disconnect/g)?.length, 1, "from the pop-up alone");
});

test("A bot that is for customers can be connected from its settings, any other has no Telegram there, and one that customers don't write to keeps its Files page as it was", () => {
  const s = ui("bots/BotSettings.tsx");
  assert.match(s, /p !== "telegram" \|\| bot\.telegram \? setPart\(p\) : setConnecting\(true\)/);
  assert.match(s, /\{part === "files" && \(theirs \? <Knowledge [\s\S]{0,140}: <Files bot=\{bot\} list=\{kit\.files\}/);
  assert.match(ui("bots/settings/Overview.tsx"), /\{!bot\.lives && offersTelegram\(bot\) && \(\s*<Group name="Telegram">/, "one that lives elsewhere is connected there");
  assert.match(s, /\(root\.current\?\.querySelector<HTMLElement>\(`\[data-part="\$\{from\.current\}"\]`\) \?\? root\.current\)\?\.focus\(\);/, "disconnected, its row may be gone, and the focus stays on the page");
  assert.match(s, /const forCustomers = \(bot: Bot\) => !bot\.lives && Boolean\(bot\.telegram \|\| bot\.telegramAsk\);/, "and its knowledge is asked for there, where this computer's engine would refuse");
  assert.doesNotMatch(ui("bots/settings/About.tsx"), /Telegram/, "what is here isn't said to come soon");
});

test("Escape in a pop-up opened from the settings closes that pop-up alone, and not the page under it", () => {
  assert.match(ui("bots/BotSettings.tsx"), /closest\("dialog"\) \? e\.stopPropagation\(\) : \(e\.preventDefault\(\), e\.stopPropagation\(\), leave\(\)\)/);
});

/* ---------- Knowledge ---------- */

const file = (name: string, customers: KnownFile["customers"], at = 0): KnownFile => ({ name, size: 10, at, customers });

test("A file's row says when it was added, that customers aren't told of it, or why a reply can't use it", () => {
  const now = new Date(2026, 11, 24, 12).getTime();
  assert.deepEqual(knownLine(file("a.txt", "yes", now), now), { text: "Added today" });
  assert.deepEqual(knownLine(file("a.txt", "no", now), now), { text: "Not for customers · added today" });
  assert.equal(knownLine(file("a.pdf", "closed", now), now).text, "Replies can’t read it. Save it as .txt or .csv and add that.");
  assert.equal(knownLine(file("a.txt", "key", now), now).text, "It holds a password or a key, so it is never used in replies.");
  assert.match(knownLine(file("a.txt", "over", now), now).text, /^Left out/);
  assert.deepEqual([knownLine(file("a", "closed")).tone, knownLine(file("a", "key")).tone, knownLine(file("a", "over")).tone, knownLine(file("a", "no")).tone], ["warn", "warn", "warn", undefined]);
  const a: BotAnswer = { id: "1", q: "q", a: "a", at: 0 };
  assert.deepEqual([undefined, { files: [], answers: [] }, { files: [file("a", "yes")], answers: [a, a] }, { files: [], answers: [a] }].map(knowledgeLine), ["", "Nothing yet", "1 file, 2 answers", "1 answer"]);
});

test("A price list dropped in the last step that a reply can't read is said there, where it can still be put right", () => {
  assert.equal(addedWords(["Prices.txt"]), "Added Prices.txt");
  assert.equal(addedWords(["Prices.txt", "Rules.md"], [file("Prices.txt", "yes")]), "Added 2 files");
  assert.match(addedWords(["Prices.txt", "Menu.pdf"], [file("Prices.txt", "yes"), file("Menu.pdf", "closed")]), /^Added Prices\.txt\. Replies can’t read Menu\.pdf\. Save it as \.txt or \.csv and add that\.$/);
  // Alone, nothing was added that a reply can use.
  assert.match(addedWords(["Menu.pdf"], [file("Menu.pdf", "closed")]), /^Replies can’t read Menu\.pdf\./);
  assert.match(addedWords(["Prices.txt", "Bank.txt"], [file("Prices.txt", "yes"), file("Bank.txt", "key")]), /^Added Prices\.txt\. Bank\.txt holds a password or a key, so it is never used/);
});

test("Try it as a customer shows the reply and what it rests on, or why it would come to you, and never that it knows what it doesn't", () => {
  const says = (t: CustomerTry) => tryWords(t);
  assert.deepEqual(says({ draft: "2 to 3 days.", from: [{ kind: "file", name: "Prices.txt" }, { kind: "answer", id: "1", q: "q" }], topic: "plain", alone: true }), { text: "2 to 3 days.", lines: ["From Prices.txt and an answer you gave"] });
  assert.deepEqual(says({ draft: "Sorry.", topic: "refund", why: "topic", alone: false }).lines, ["Refunds always come to you"]);
  assert.match(says({ draft: "Pay to 8820011.", odd: ["8820011"], why: "unsure", alone: false }).lines[0], /^Not in its knowledge: 8820011\./);
  assert.match(says({ draft: "Maybe.", odd: [], why: "unsure", alone: false }).lines[0], /isn’t sure/);
  assert.deepEqual(says({ why: "unknown", topic: "plain", alone: false }), { none: true, text: "It doesn’t know this one, so it would ask you.", lines: ["Not in its knowledge"] });
  const person = says({ why: "topic", topic: "person", alone: false });
  assert.ok(person.none && /no reply written/.test(person.text) && /Are you a bot/.test(person.lines[0]));
  assert.match(ui("bots/settings/Knowledge.tsx"), /n === asked\.current/, "a slow answer to an older try is let go");
});

test("An answer being written is never lost to Escape or Back without a question", () => {
  const s = ui("bots/settings/Knowledge.tsx");
  assert.match(s, /useInner\(inner, leaving\.leave\);/);
  assert.match(s, /leaving\.asking \? leaving\.stay\(\) : leaving\.leave\(\)/);
});

/* ---------- All of it ---------- */

test("Nothing on these screens says that an AI helps, and what customers are said to see says it least of all", () => {
  for (const f of ["bots/telegram/telegram-words.ts", "bots/telegram/Connect.tsx", "bots/telegram/ConnectCard.tsx", "bots/settings/Telegram.tsx", "bots/settings/Knowledge.tsx"]) assert.doesNotMatch(ui(f), /\bAI\b|artificial|assistant/i, f);
});

test("Telegram's mark keeps its blue in the still picture a card leaves as it folds away", () => {
  assert.match(ui("bots/telegram/TelegramMark.tsx"), /fill=\{`url\(#\$\{id\}\) #26a5e4`\}/);
});

test("No class of these screens is another screen's, and none of them draws an orange edge or a dotted line", () => {
  const own = ["bots/telegram/connect.css", "bots/settings/settings.css"];
  const css = own.map(ui).join("\n");
  assert.doesNotMatch(ui(own[0]).replace(/\/\*[\s\S]*?\*\//g, ""), /--l-warn|dotted|dashed|radial-gradient/);
  const names = new Set([...css.matchAll(/\.(lc-(?:tg|kn)[a-z0-9-]*)/g)].map((m) => m[1]));
  const root = new URL("../../ui/src/app/", import.meta.url);
  const others = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".css") && !own.includes(f.split("\\").join("/"))).map(ui).join("\n");
  assert.deepEqual([...names].filter((n) => new RegExp(`\\.${n}(?![\\w-])`).test(others)), []);
});

test("When nothing gets to the owner's phone, its row says so in amber with what to do, and only while that is on", () => {
  const row = ui("bots/settings/Telegram.tsx").split("Ask me on my phone too</span>")[1].split("</span>")[0];
  assert.match(row, /data-tone=\{t\.phone && t\.phoneTrouble \? "warn" : undefined\}/);
  assert.match(row, /\{\(t\.phone && t\.phoneTrouble\) \|\| `In your chat with @\$\{t\.username\}`\}/);
  assert.match(ui("bots/settings/settings.css"), /\.lc-bs-ln\[data-tone="warn"\] \{\s*color: var\(--l-warn-text\);/);
  // The engine's own sentence, blocked or not.
  for (const blocked of [true, false]) assert.match(phoneOff(blocked, "yourshop_bot"), /so nothing shows on your phone\. Open @yourshop_bot there and press Start\.$/);
  assert.match(phoneOff(true, "yourshop_bot"), /^You blocked the bot in Telegram/);
});
