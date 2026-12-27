/*
  The person's main bot and what a bot's sessions run on (engine/src/bot-main.ts, contracts/src/bot-models.ts): only the
  person's press makes a bot, main or not; a hello is one turn that nothing repeats by itself; a stronger model never starts
  without the person's yes, whoever asks and whatever restarts. Run with `node --test engine/test/bots-main.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Bot, BotSkill, BotTask, Item, ProviderInfo } from "../../contracts/src/index.ts";
import { BOT_JOB_MAX, BOT_ROLES, checkBotDefaults, mainBot, neverSpoke, pickWords, roleOf, roleSkills, strongerThan, strongPick, usualPick } from "../../contracts/src/index.ts";
import { AgentTools } from "../src/agent-tools.ts";
import { BOT_ENV } from "../src/liner-tools.ts";
import { chatSoul, helloPrompt, mainHelloPrompt } from "../src/bot-words.ts";
import { providers } from "../src/runtime.ts";
import { addProject, boot, fake, makeBot, repo, tick, until, within, type Engine } from "./bots-stand-in.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const effort = (...ids: string[]) => ids.map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1) }));
const claude = (more: Partial<ProviderInfo> = {}): ProviderInfo => ({
  id: "claude",
  label: "Claude Code",
  available: true,
  adapter: true,
  login: "claude auth login",
  models: [
    { id: "claude-opus-5-5", label: "Opus 5.5", description: "", efforts: effort("low", "medium", "high"), defaultEffort: "medium" },
    { id: "claude-sonnet-5-5", label: "Sonnet 5.5", description: "", efforts: effort("low", "medium", "high"), defaultEffort: "medium" },
    { id: "claude-haiku-5-5", label: "Haiku 5.5", description: "" },
    { id: "claude-opus-4-8", label: "Opus 4.8", description: "", legacy: true },
  ],
  supports: { approvals: true, resume: true, effort: true, plan: true },
  ...more,
});
const codex: ProviderInfo = { ...claude(), id: "codex", label: "Codex", models: [{ id: "gpt-5.5", label: "GPT-5.5", description: "" }] };
const OPUS = { agent: "@claude:claude-opus-5-5" };
const SONNET = { agent: "@claude:claude-sonnet-5-5" };
const GHOST = { shape: "ghost", tint: "ink" } as const;

/** An engine whose Claude Code lists three models, faked. */
async function rig(more: Partial<ProviderInfo> = {}) {
  const f = fake();
  providers.claude = { ...providers.claude, detect: async () => claude(more) };
  const e = boot();
  e.runtime.providerInfo = [claude(more)];
  const project = await addProject(e, await repo());
  return { f, e, project };
}
const sonnetBot = (e: Engine, more: Record<string, unknown> = {}) => e.call<Bot>("bots.create", { name: "Pilot", face: { shape: "squircle", tint: "navy" }, agent: SONNET.agent, job: "Leads big jobs.", ...more });
const tool = async (e: Engine, bot: Bot, name: string, args: Record<string, unknown>) => {
  const r = await within(e.bots.call(bot.threadId, name, args), name);
  return { isError: r.isError, text: r.content[0].type === "text" ? r.content[0].text : "" };
};
const work = (e: Engine, bot: Bot, key: string, stronger?: boolean) => tool(e, bot, "bot_work", { id: key, project: e.store.projects.find((p) => !p.kind)!.name, title: `Do ${key}`, brief: "Do the thing that was asked for.", ...(stronger ? { stronger: true } : {}) });
const taskOf = (e: Engine, key: string) => e.store.botTasks.find((t) => t.key === key)!;
const ended = (e: Engine, key: string) => until(() => taskOf(e, key).state === "done", `${key} to end`);
const ranOn = (e: Engine, key: string) => e.store.threads.find((t) => t.id === taskOf(e, key).threadId)?.agent;
const idle = (e: Engine, bot: Bot) => until(() => !e.runtime.isRunning(bot.threadId), "the chat to be free");
const cards = (e: Engine, bot: Bot) => e.store.timeline(bot.threadId).filter((x): x is Extract<Item, { kind: "botproposal" }> => x.kind === "botproposal");

test("Stronger goes only by the tool's own list and effort levels, and a pick its tool can't place is never called weaker", () => {
  const all = [claude(), codex];
  assert.equal(strongerThan(OPUS, SONNET, all), true);
  assert.equal(strongerThan(SONNET, OPUS, all), false);
  assert.equal(strongerThan({ ...SONNET, effort: "high" }, SONNET, all), true, "above the default level");
  assert.equal(strongerThan({ ...SONNET, effort: "low" }, SONNET, all), false);
  assert.equal(strongerThan({ ...SONNET }, { ...SONNET, effort: "medium" }, all), false, "no level is the tool's default level");
  assert.equal(strongerThan({ agent: "@codex:gpt-5.5" }, SONNET, all), undefined, "two tools can't be compared");
  assert.equal(strongerThan({ agent: "@claude:my-own-model" }, SONNET, all), undefined);
  assert.equal(strongerThan({ ...SONNET, effort: "ultra" }, SONNET, all), undefined);
  assert.equal(strongerThan({ agent: "@claude:claude-opus-4-8" }, { agent: "@claude:claude-haiku-5-5" }, all), undefined, "an older model stands after the tool's list, not under its last row");
  assert.equal(pickWords({ ...OPUS, effort: "high" }, all), "Opus 5.5 High");
});

test("A bot's sessions run on its own pick, else on yours when Settings says so, else on what it thinks with", () => {
  const all = [claude(), codex];
  const b = { agent: SONNET.agent };
  assert.deepEqual(usualPick(b, {}, all), SONNET);
  assert.deepEqual(usualPick(b, { start: "@claude:claude-haiku-5-5", botDefaults: { model: "yours" } }, all), { agent: "@claude:claude-haiku-5-5" });
  assert.deepEqual(usualPick(b, { start: "@opencode:x", botDefaults: { model: "yours" } }, [claude()]), OPUS, "a start that isn't ready is what a new session of yours would get");
  assert.deepEqual(usualPick({ ...b, work: OPUS }, { botDefaults: { model: "yours" }, start: "@claude:claude-haiku-5-5" }, all), OPUS);
  assert.deepEqual(usualPick({ ...b, work: { agent: "@claude.gone:x" } }, {}, all), SONNET, "a pick whose tool went away counts as none");
  assert.deepEqual(strongPick(b, {}, all), OPUS);
  assert.equal(strongPick({ agent: OPUS.agent }, {}, all), undefined, "nothing is above the top of the list");
  assert.equal(strongPick({ ...b, strong: { agent: "@claude:claude-haiku-5-5" } }, {}, all), undefined, "a weaker pick is nothing to ask about");
  assert.deepEqual(strongPick(b, { botDefaults: { strong: { agent: "@codex:gpt-5.5" } } }, all), { agent: "@codex:gpt-5.5" });
});

test("Settings › Bots keeps only the forms it knows", async () => {
  assert.deepEqual(checkBotDefaults({ model: "yours", asks: "every", askOnce: false, strong: { agent: OPUS.agent, effort: "high", more: 1 }, other: 2 }), { model: "yours", asks: "every", askOnce: false, strong: { agent: OPUS.agent, effort: "high" } });
  for (const bad of [{ model: "x" }, { asks: "sometimes" }, { askOnce: "yes" }, { strong: { agent: "@hermes:glm" } }, { strong: { agent: "claude-opus-5-5" } }]) assert.throws(() => checkBotDefaults(bad), JSON.stringify(bad));
  const { f, e } = await rig();
  try {
    await assert.rejects(e.call("settings.save", { botDefaults: { asks: "maybe" } }) as Promise<unknown>);
  } catch (err) {
    // A handler that throws at once is a refusal too.
    assert.match(String(err), /asks every time/);
  } finally {
    f.restore();
  }
});

test("A stronger model waits for the person's yes: the work stays in line, the rest goes on, and no answer starts it on another", async () => {
  const { f, e } = await rig();
  try {
    const bot = await sonnetBot(e);
    const said = await work(e, bot, "chart", true);
    assert.match(said.text, /waits for the person's yes to Opus 5\.5/);
    assert.deepEqual(taskOf(e, "chart").ask, { why: "stronger", want: OPUS, usual: SONNET });
    await work(e, bot, "week");
    await ended(e, "week");
    assert.equal(ranOn(e, "week"), SONNET.agent);
    assert.equal(taskOf(e, "chart").state, "line", "it isn't started by the line moving");
    e.bots.pump();
    const again = await work(e, bot, "chart");
    assert.match(again.text, /already there/, "asked again without stronger, it is the same work, still waiting");
    await tick(30);
    assert.equal(taskOf(e, "chart").threadId, undefined);
    await e.call<BotTask>("bots.answerModel", { taskId: taskOf(e, "chart").id, pick: OPUS });
    await ended(e, "chart");
    assert.equal(ranOn(e, "chart"), OPUS.agent);
    assert.equal(e.store.bot(bot.id).asks, undefined, "a yes is for this job only");
    await work(e, bot, "next", true);
    assert.ok(taskOf(e, "next").ask, "the next one asks again");
    await e.call("bots.answerModel", { taskId: taskOf(e, "next").id });
    await ended(e, "next");
    assert.equal(ranOn(e, "next"), SONNET.agent, "with no model said it runs on the usual one");
  } finally {
    f.restore();
  }
});

test("A restart doesn't start work that waits for a yes, and the answer still counts after it", async () => {
  const { f, e } = await rig();
  try {
    const bot = await sonnetBot(e);
    await work(e, bot, "chart", true);
    e.store.flush();
    const next = boot(e.home);
    next.runtime.providerInfo = [claude()];
    next.bots.start();
    await tick(40);
    assert.equal(taskOf(next, "chart").state, "line");
    assert.equal(taskOf(next, "chart").threadId, undefined);
    await next.call("bots.answerModel", { taskId: taskOf(next, "chart").id, pick: OPUS });
    await ended(next, "chart");
    assert.equal(ranOn(next, "chart"), OPUS.agent);
    await assert.rejects(async () => next.call("bots.answerModel", { taskId: taskOf(next, "chart").id, pick: OPUS }), /answered already/);
  } finally {
    f.restore();
  }
});

test("Always is this bot's alone and for the model the person said, and isn't there while Settings asks about every session", async () => {
  const { f, e } = await rig();
  try {
    const bot = await sonnetBot(e);
    e.store.setSettings({ botDefaults: { askOnce: false, asks: "every" } });
    await work(e, bot, "plain");
    assert.deepEqual(taskOf(e, "plain").ask, { why: "every", want: SONNET, usual: SONNET });
    await assert.rejects(async () => e.call("bots.answerModel", { taskId: taskOf(e, "plain").id, pick: SONNET, always: true }), /only for a stronger model/);
    await work(e, bot, "chart", true);
    await assert.rejects(async () => e.call("bots.answerModel", { taskId: taskOf(e, "chart").id, pick: OPUS, always: true }), /ask before every session/);
    e.store.setSettings({ botDefaults: { askOnce: false } });
    await e.call("bots.answerModel", { taskId: taskOf(e, "chart").id, pick: OPUS, always: true });
    assert.equal(e.store.bot(bot.id).asks, "never");
    assert.deepEqual(e.store.bot(bot.id).strong, OPUS);
    await e.call("bots.answerModel", { taskId: taskOf(e, "plain").id });
    await ended(e, "plain");
    const other = await makeBot(e, { name: "Keel" });
    assert.equal(other.asks, undefined);
    await work(e, bot, "again", true);
    await ended(e, "again");
    assert.equal(ranOn(e, "again"), OPUS.agent, "it goes ahead for its tricky jobs now");
  } finally {
    f.restore();
  }
});

test("A new bot asks once which model its sessions use, keeps the answer, and a stronger ask in the same breath is answered with it", async () => {
  const { f, e } = await rig();
  try {
    e.store.setSettings({ botDefaults: {} });
    const bot = await sonnetBot(e);
    assert.equal(bot.askOnce, true);
    await work(e, bot, "share", true);
    await work(e, bot, "second");
    assert.equal(taskOf(e, "share").ask?.why, "first");
    await e.call("bots.answerModel", { taskId: taskOf(e, "share").id, pick: { ...SONNET, effort: "high" } });
    await ended(e, "share");
    await ended(e, "second");
    const now = e.store.bot(bot.id);
    assert.equal(now.askOnce, undefined);
    assert.deepEqual(now.work, { ...SONNET, effort: "high" });
    assert.equal(e.store.threads.find((t) => t.id === taskOf(e, "second").threadId)?.effort, "high");
  } finally {
    f.restore();
  }
});

test("The answer can only name a model a bot can run on, and one that is ready here", async () => {
  const { f, e } = await rig();
  try {
    const bot = await sonnetBot(e);
    await work(e, bot, "chart", true);
    const taskId = taskOf(e, "chart").id;
    await assert.rejects(async () => e.call("bots.answerModel", { taskId, pick: { agent: "@hermes:glm" } }), /Claude Code, Codex, OpenCode, Antigravity CLI or an API endpoint/);
    await assert.rejects(async () => e.call("bots.answerModel", { taskId, pick: { agent: "@codex:gpt-5.5" } }), /isn't ready/);
    assert.ok(taskOf(e, "chart").ask, "and it still waits");
  } finally {
    f.restore();
  }
});

test("Your main bot is one, black and white, named by you, and its hello is one turn nothing repeats", async () => {
  const { f, e } = await rig();
  try {
    const bot = await e.call<Bot>("bots.create", { main: true, face: { shape: "ghost", tint: "red" }, agent: SONNET.agent });
    assert.equal(bot.name, "Your bot");
    assert.deepEqual(bot.face, GHOST);
    assert.equal(bot.main, true);
    await until(() => f.texts.length === 1, "the hello");
    await idle(e, bot);
    assert.match(f.texts[0].text, /What would you like to call me/);
    await assert.rejects(async () => e.call("bots.create", { main: true, face: GHOST, agent: SONNET.agent }), /is your main bot already/);
    await assert.rejects(async () => e.call("bots.hello", { id: bot.id }), /said hello already/);
    e.store.flush();
    const next = boot(e.home);
    next.runtime.providerInfo = [claude()];
    next.bots.start();
    await tick(40);
    assert.equal(f.texts.length, 1);
  } finally {
    f.restore();
  }
});

test("A bot made to say nothing stays quiet after a restart until the person wakes it", async () => {
  const { f, e } = await rig();
  try {
    const bot = await e.call<Bot>("bots.create", { name: "Quill", face: { shape: "dome", tint: "pink" }, agent: SONNET.agent, hello: false });
    e.store.flush();
    const next = boot(e.home);
    next.runtime.providerInfo = [claude()];
    next.bots.start();
    await tick(40);
    assert.equal(f.texts.length, 0, "a hello costs plan usage, so nothing starts it by itself");
    await next.call("bots.hello", { id: bot.id });
    await until(() => f.texts.length === 1, "the hello");
  } finally {
    f.restore();
  }
});

test("With the tool not signed in nothing is spent: the main bot isn't made, another bot waits with its hello, and a key of its maker's stands in", async () => {
  const { f, e } = await rig({ signedIn: false });
  try {
    await assert.rejects(async () => e.call("bots.create", { main: true, face: GHOST, agent: SONNET.agent }), /isn't signed in/);
    assert.equal(e.store.bots.length, 0);
    const bot = await sonnetBot(e, { hello: true });
    await tick(40);
    assert.equal(f.texts.length, 0);
    await assert.rejects(async () => e.call("bots.hello", { id: bot.id }), /isn't signed in/);
    e.runtime.keys.set("anthropic", "test");
    await e.call("bots.hello", { id: bot.id });
    await until(() => f.texts.length === 1, "the hello");
  } finally {
    f.restore();
  }
});

test("Another bot can be made main and back again, each keeping its own colour, and a bot from before is never changed by itself", async () => {
  const { f, e } = await rig();
  try {
    const one = await sonnetBot(e);
    const two = await makeBot(e, { name: "Keel" });
    assert.equal(mainBot(e.store.bots), undefined);
    await e.call("bots.makeMain", { id: one.id });
    assert.deepEqual(e.store.bot(one.id).face, { shape: "squircle", tint: "ink" });
    await e.call("bots.makeMain", { id: two.id });
    assert.equal(mainBot(e.store.bots)?.id, two.id);
    assert.deepEqual(e.store.bot(one.id).face, one.face);
    await e.call("bots.update", { id: two.id, face: { shape: "hex", tint: "red" } });
    assert.deepEqual(e.store.bot(two.id).face, { shape: "hex", tint: "ink" }, "the main bot stays black and white");
    await e.call("bots.makeMain", { id: two.id, on: false });
    assert.equal(mainBot(e.store.bots), undefined);
    assert.deepEqual(e.store.bot(two.id).face, { shape: "hex", tint: "red" });
    await e.call("bots.makeMain", { id: two.id });
    await e.call("bots.remove", { id: two.id });
    assert.equal(mainBot(e.store.bots), undefined, "deleted like any other");
  } finally {
    f.restore();
  }
});

test("A bot takes a name only from the person's own words, and only the main bot's chat has the tool", async () => {
  const { f, e } = await rig();
  try {
    const main = await e.call<Bot>("bots.create", { main: true, face: GHOST, agent: SONNET.agent });
    const other = await sonnetBot(e);
    await idle(e, main);
    assert.equal((await tool(e, main, "bot_name", { name: "Cove" })).isError, true, "no words of the person's are in a turn");
    let said: { isError?: boolean; text: string } | undefined;
    f.work = async (_t, sink) => {
      said = await tool(e, main, "bot_name", { name: "  Cove " });
      sink.text("Cove it is!");
    };
    await e.runtime.send(main.threadId, "Call yourself Cove");
    await idle(e, main);
    assert.equal(said?.isError, undefined, said?.text);
    assert.equal(e.store.bot(main.id).name, "Cove");
    assert.equal(e.store.bot(main.id).unnamed, undefined);
    assert.ok(e.store.timeline(main.threadId).some((x) => x.kind === "botchange" && x.what === "name" && x.after === "Cove"));
    f.work = async (_t, sink) => {
      said = await tool(e, main, "bot_name", { name: "pilot" });
      sink.text("Taken.");
    };
    await e.runtime.send(main.threadId, "Call yourself Pilot");
    await idle(e, main);
    assert.match(said!.text, /has a bot with that name/);
    assert.match((await tool(e, other, "bot_name", { name: "X" })).text, /only for the person's main bot/);
    const tools = new AgentTools(e.store, {});
    tools.url = "http://127.0.0.1:1";
    assert.equal(tools.serverFor(main.threadId)!.env[BOT_ENV], "main");
    assert.equal(tools.serverFor(other.threadId)!.env[BOT_ENV], "1");
  } finally {
    f.restore();
  }
});

test("The main bot can only suggest a bot: Make makes what the card shows, all of it or none, and each one it makes says hello", async () => {
  const { f, e } = await rig();
  try {
    const main = await e.call<Bot>("bots.create", { main: true, name: "Cove", face: GHOST, agent: SONNET.agent });
    await idle(e, main);
    const turns = f.texts.length;
    const bots = [{ name: "Pilot", job: "Fixes the bugs people report.", shape: "squircle", colour: "navy" }, { name: "Keel", job: "Double-checks every change.", model: "opus 5.5", reads_only: true }, { name: "Quill", job: "Looks after the launch.", colour: "navy" }];
    assert.equal((await tool(e, main, "bot_propose", { bots })).isError, undefined);
    assert.equal(e.store.bot(main.id).teamAsk, true, "its row and Inbox don't know that a card waits");
    assert.equal(e.store.bots.length, 1, "nothing is made by asking");
    const card = cards(e, main)[0];
    assert.deepEqual(card.drafts.map((d) => [d.agent, d.limit]), [[SONNET.agent, "shows"], [OPUS.agent, "reads"], [SONNET.agent, "shows"]]);
    assert.equal(new Set(card.drafts.map((d) => d.face.tint)).size, 3, "each has a colour of its own, none of them black");
    assert.ok(card.drafts.every((d) => d.face.tint !== "ink"));
    const pilot = await makeBot(e, { name: "Pilot" });
    await assert.rejects(async () => e.call("bots.answerProposal", { threadId: main.threadId, item: card.id, make: [{ at: 0 }, { at: 1 }] }), /already have a bot with this name: Pilot/);
    assert.equal(e.store.bots.length, 2, "none was made");
    await e.call("bots.remove", { id: pilot.id });
    const made = await e.call<Bot[]>("bots.answerProposal", { threadId: main.threadId, item: card.id, make: [{ at: 0 }, { at: 1, pick: SONNET }] });
    assert.deepEqual(made.map((b) => [b.name, b.job, b.agent, b.limit]), [["Pilot", bots[0].job, SONNET.agent, "shows"], ["Keel", bots[1].job, SONNET.agent, "reads"]]);
    assert.ok(made.every((b) => !b.main));
    assert.equal(e.store.bot(main.id).teamAsk, undefined, "answered, it still asks");
    await until(() => f.texts.length === turns + 2, "each says hello by itself, the press being the yes to it");
    await until(() => made.every((b) => !e.runtime.isRunning(b.threadId)), "both hellos to end");
    assert.deepEqual(f.texts.slice(turns).map((x) => /as (\w+), saying what you do/.exec(x.text)?.[1]).sort(), ["Keel", "Pilot"]);
    assert.equal(e.store.thread(main.threadId).turns, 1, "the press starts no turn of the main bot itself");
    await assert.rejects(async () => e.call("bots.answerProposal", { threadId: main.threadId, item: card.id, make: [{ at: 2 }] }), /answered already/);
    await e.runtime.send(main.threadId, "Thanks");
    await idle(e, main);
    assert.match(f.texts.at(-1)!.text, /the person pressed Make, so Pilot, Keel are there now.*They left out Quill/s);
    await e.runtime.send(main.threadId, "And now?");
    await idle(e, main);
    assert.doesNotMatch(f.texts.at(-1)!.text, /pressed Make/, "it hears that once");
    assert.deepEqual(cards(e, main)[0].madeNames, ["Pilot", "Keel"], "the card can't say who it made once one is deleted");
    // One deleted before its next turn is neither there nor one they left out.
    const put = (o: Partial<Extract<Item, { kind: "botproposal" }>>) => e.store.putItem(main.threadId, { ...cards(e, main)[0], heard: undefined, ...o });
    await e.call("bots.remove", { id: made[0].id });
    put({});
    assert.match(e.bots.main.noteFor(main.threadId)!, /pressed Make, so Keel is there now, each with a chat of its own\. They deleted Pilot since\. They left out Quill\.\)$/);
    await e.call("bots.remove", { id: made[1].id });
    put({});
    assert.match(e.bots.main.noteFor(main.threadId)!, /pressed Make\. They deleted Pilot, Keel since\. They left out Quill\.\)$/);
    put({ madeNames: undefined });
    assert.match(e.bots.main.noteFor(main.threadId)!, /pressed Make\. They deleted one of the bots, one of the bots since\.\)$/, "a card from before the names were kept doesn't guess");
  } finally {
    f.restore();
  }
});

test("A bot the main bot suggests for customers on Telegram is made from the ready-made role, with its job, skills, routine and the card that connects Telegram", async () => {
  const { f, e } = await rig();
  try {
    const main = await e.call<Bot>("bots.create", { main: true, name: "Nova", face: GHOST, agent: SONNET.agent });
    await idle(e, main);
    const role = roleOf("telegram-support")!;
    // Written from nothing, as a small model does it: it is told of the role, and no card shows.
    for (const bot of [{ name: "Telegram Support", job: "Looks after the inbox." }, { name: "Rina", job: "Answers my customers' messages on Telegram." }]) assert.match((await tool(e, main, "bot_propose", { bots: [bot] })).text, /with role "telegram-support"/, bot.name);
    assert.match((await tool(e, main, "bot_propose", { bots: [{ name: "Rina", role: "shopkeeper" }] })).text, /no role “shopkeeper”.*telegram-support/);
    assert.match((await tool(e, main, "bot_propose", { bots: [{ name: "Rina", role: role.id, job: "x".repeat(BOT_JOB_MAX) }] })).text, /has a job of its own already/);
    assert.equal(cards(e, main).length, 0);
    const shown = await tool(e, main, "bot_propose", { bots: [{ name: "Telegram Support", role: role.id, job: "I sell candles." }] });
    assert.equal(shown.isError, undefined);
    assert.match(shown.text, /its own chat has a card that connects their Telegram/);
    const card = cards(e, main)[0];
    assert.deepEqual(card.drafts.map((d) => [d.role, d.job, d.limit, d.face]), [[role.id, `${role.job}\n\nI sell candles.`, "reads", role.face]]);
    const [made] = await e.call<Bot[]>("bots.answerProposal", { threadId: main.threadId, item: card.id, make: [{ at: 0 }] });
    assert.equal(e.store.bot(made.id).telegramAsk, true, "its chat doesn't offer to connect Telegram");
    assert.deepEqual((await e.call<BotSkill[]>("bots.skills", { id: made.id })).map((s) => s.name), roleSkills(role).map((s) => s.name));
    assert.deepEqual(e.store.botRoutines.filter((r) => r.botId === made.id).map((r) => [r.title, r.on]), [[role.routine.title, false]]);
    // With the app in Indonesian the job is the one New bot would fill in.
    await e.call("settings.save", { language: "id" });
    await tool(e, main, "bot_propose", { bots: [{ name: "Toko", role: role.id }] });
    assert.match(cards(e, main).at(-1)!.drafts[0].job, /^Bantu saya menjawab pelanggan/);
  } finally {
    f.restore();
  }
});

test("The main bot is told every ready-made role, and may still write a bot of its own that only looks like one", async () => {
  const { f, e } = await rig();
  try {
    const main = await e.call<Bot>("bots.create", { main: true, name: "Nova", face: GHOST, agent: SONNET.agent });
    await idle(e, main);
    const soul = chatSoul(e.store.bot(main.id), { name: (n) => n, memory: [] });
    for (const r of BOT_ROLES) assert.ok(soul.includes(r.id), r.id);
    const job = "Posts my release notes to the Telegram channel customers read.";
    assert.match((await tool(e, main, "bot_propose", { bots: [{ name: "Herald", job }] })).text, /give role "none"/);
    assert.equal((await tool(e, main, "bot_propose", { bots: [{ name: "Herald", job, role: "none" }] })).isError, undefined);
    assert.deepEqual(cards(e, main)[0].drafts.map((d) => [d.role, d.job, d.limit]), [[undefined, job, "shows"]]);
  } finally {
    f.restore();
  }
});

test("A suggestion with a taken name, no job, an unknown model or too many bots is refused, and a second card takes the first one's place", async () => {
  const { f, e } = await rig();
  try {
    const main = await e.call<Bot>("bots.create", { main: true, name: "Cove", face: GHOST, agent: SONNET.agent });
    const one = { name: "Pilot", job: "Fixes bugs." };
    for (const [bots, why] of [
      [[{ name: "cove", job: "x" }], /taken/],
      [[one, one], /taken/],
      [[{ name: "Pilot" }], /needs a job/],
      [[{ ...one, model: "gpt-9" }], /no model/],
      [[], /one to 4/],
      [Array.from({ length: 5 }, (_, i) => ({ name: `B${i}`, job: "x" })), /one to 4/],
    ] as const) assert.match((await tool(e, main, "bot_propose", { bots })).text, why);
    await tool(e, main, "bot_propose", { bots: [one] });
    await tool(e, main, "bot_propose", { bots: [{ name: "Keel", job: "Reviews." }] });
    assert.deepEqual(cards(e, main).map((c) => c.state), ["declined", "asking"]);
    const other = await sonnetBot(e);
    assert.match((await tool(e, other, "bot_propose", { bots: [{ name: "Quill", job: "x" }] })).text, /only for the person's main bot/);
  } finally {
    f.restore();
  }
});

test("A bot starts work only in the projects the person ticked, and one taken away ends its work still in line", async () => {
  const { f, e, project } = await rig();
  try {
    const bot = await sonnetBot(e);
    assert.match((await tool(e, bot, "bot_status", {})).text, new RegExp(project.name));
    await e.call("bots.update", { id: bot.id, folders: [project.id, "pr_not_mine", project.id] });
    assert.deepEqual(e.store.bot(bot.id).folders, [project.id]);
    await work(e, bot, "chart", true);
    await e.call("bots.update", { id: bot.id, folders: [] });
    assert.equal(taskOf(e, "chart").state, "stopped");
    const no = await work(e, bot, "week");
    assert.match(no.text, /hasn't let you work in/);
    assert.equal(taskOf(e, "week"), undefined);
    assert.match((await tool(e, bot, "bot_routine", { title: "Look", what: "Look.", when: { kind: "every", minutes: 60 }, project: project.name })).text, /no project|has no projects/i);
    await e.call("bots.update", { id: bot.id, folders: null });
    assert.equal(e.store.bot(bot.id).folders, undefined);
    assert.equal((await work(e, bot, "week")).isError, undefined);
  } finally {
    f.restore();
  }
});

test("A bot can put up to four questions on one card, each with one answer or several, and never five or the same one twice", async () => {
  const { f, e } = await rig();
  try {
    const bot = await sonnetBot(e);
    const r = await tool(e, bot, "bot_ask", { question: "Which project do I work on?", options: ["a", "b"], also: { question: "Where do your issues live?", options: ["GitHub", "Linear"] } });
    assert.equal(r.isError, undefined, r.text);
    const q = e.store.timeline(bot.threadId).find((x) => x.kind === "question");
    assert.equal(q?.kind === "question" && q.questions.length, 2);
    const same = await sonnetBot(e, { name: "Two" });
    assert.equal((await tool(e, same, "bot_ask", { question: "Which?", options: ["a", "b"], also: { question: "Which?", options: ["a", "b"] } })).isError, true);
    const one = (question: string, more: object = {}) => ({ question, options: ["a", "b"], ...more });
    const refused = async (args: object, why: RegExp) => {
      const r = await tool(e, same, "bot_ask", args as Record<string, unknown>);
      assert.equal(r.isError, true, JSON.stringify(args));
      assert.match(r.text, why);
    };
    await refused({ ...one("1?"), more: [one("2?"), one("3?"), one("4?"), one("5?")] }, /four questions at most/);
    await refused({ ...one("1?"), also: one("2?"), more: [one("3?"), one("4?"), one("5?")] }, /four questions at most/);
    await refused({ ...one("1?"), more: [one("1?")] }, /none is asked twice/);
    await refused({ ...one("1?"), more: ["2?"] }, /one sentence/);
    await refused({ ...one("1?"), more: [{ question: "2?", options: ["a"] }] }, /two to four short answers/);
    await refused({ question: "1?", options: ["a", "a"] }, /each a different one/);
    assert.equal(e.store.timeline(same.threadId).some((x) => x.kind === "question"), false, "a card came of one that was refused");
    const four = await tool(e, same, "bot_ask", { ...one("1?", { several: true }), more: [one("2?"), one("3?", { several: true }), one("4?")] });
    assert.equal(four.isError, undefined, four.text);
    const card = e.store.timeline(same.threadId).find((x) => x.kind === "question");
    assert.deepEqual(card?.kind === "question" && card.questions, [
      { question: "1?", options: [{ label: "a" }, { label: "b" }], multiSelect: true },
      { question: "2?", options: [{ label: "a" }, { label: "b" }] },
      { question: "3?", options: [{ label: "a" }, { label: "b" }], multiSelect: true },
      { question: "4?", options: [{ label: "a" }, { label: "b" }] },
    ]);
  } finally {
    f.restore();
  }
});

test("What a bot is told says who chooses: a card for a stronger model, and for the main bot that only Make makes a bot", () => {
  const n = (t: string) => t;
  const plain = chatSoul({ name: "Pilot", job: "Leads.", limit: "shows" }, { name: n, memory: [] });
  assert.match(plain, /set stronger in bot_work: the person is asked first/);
  assert.doesNotMatch(plain, /bot_propose|bot_name/);
  const main = chatSoul({ name: "Your bot", job: "Helps.", limit: "shows", main: true, unnamed: true }, { name: n, memory: [] });
  assert.match(main, /You can't make one: only the person's Make does/);
  assert.match(main, /You have no name of your own yet/);
  assert.doesNotMatch(chatSoul({ name: "Cove", job: "Helps.", limit: "shows", main: true }, { name: n, memory: [] }), /no name of your own/);
  assert.match(mainHelloPrompt(n), /with bot_ask: “What would you like to call me\? You can change it later\.”/);
  assert.match(helloPrompt({ name: "Bug fixer", job: "Fix one issue at a time." }, n), /saying what you do for them, with no question in it/);
});

test("A main bot that comes from another computer is main here only while there is none", async () => {
  const { f, e } = await rig();
  try {
    const here = await sonnetBot(e);
    const came = await makeBot(e, { name: "Keel" });
    await e.call("bots.makeMain", { id: here.id });
    // As its record arrives (bot-move.ts adopt): main on the computer it left.
    e.store.putBot({ ...e.store.bot(came.id), main: true, tintBefore: "red", face: { shape: "hex", tint: "ink" } });
    e.bots.main.arrived(came.id);
    assert.equal(e.store.bot(came.id).main, undefined);
    assert.deepEqual(e.store.bot(came.id).face, { shape: "hex", tint: "red" });
    assert.equal(mainBot(e.store.bots)?.id, here.id);
  } finally {
    f.restore();
  }
});

/* What the review found, each with the case that showed it. */

const HAIKU = { agent: "@claude:claude-haiku-5-5" };

test("Where a bot asks before every session, the answer to its first question starts that one piece of work, and the others ask for themselves", async () => {
  const { f, e } = await rig();
  try {
    e.store.setSettings({ botDefaults: { asks: "every" } });
    const bot = await sonnetBot(e);
    await work(e, bot, "one");
    await work(e, bot, "two");
    await e.call("bots.answerModel", { taskId: taskOf(e, "one").id, pick: HAIKU });
    await ended(e, "one");
    await tick(40);
    assert.deepEqual(taskOf(e, "two").ask, { why: "every", want: HAIKU, usual: HAIKU });
    assert.equal(taskOf(e, "two").threadId, undefined);
  } finally {
    f.restore();
  }
});

test("The model picked in the profile answers the first question too, and is not put back by its card", async () => {
  const { f, e } = await rig();
  try {
    e.store.setSettings({ botDefaults: {} });
    const bot = await sonnetBot(e);
    await work(e, bot, "one");
    await e.call("bots.update", { id: bot.id, work: HAIKU });
    await ended(e, "one");
    assert.equal(ranOn(e, "one"), HAIKU.agent);
  } finally {
    f.restore();
  }
});

test("Use my usual is the usual model at the press, not the one it was when the bot asked", async () => {
  const { f, e } = await rig();
  try {
    const bot = await sonnetBot(e);
    await work(e, bot, "hard", true);
    await e.call("bots.update", { id: bot.id, work: HAIKU });
    await e.call("bots.answerModel", { taskId: taskOf(e, "hard").id });
    await ended(e, "hard");
    assert.equal(ranOn(e, "hard"), HAIKU.agent);
  } finally {
    f.restore();
  }
});

test("When the model picked for a bot's sessions can't run, one that may be stronger never takes its place without a yes", async () => {
  const { f, e } = await rig();
  try {
    e.runtime.providerInfo = [claude(), codex];
    const bot = await sonnetBot(e, { agent: OPUS.agent });
    await e.call("bots.update", { id: bot.id, work: { agent: "@codex:gpt-5.5" } });
    e.runtime.providerInfo = [claude(), { ...codex, available: false }];
    const said = await work(e, bot, "gone");
    assert.match(said.text, /waits for the person's yes to Opus 5\.5/);
    assert.deepEqual(taskOf(e, "gone").ask, { why: "gone", want: OPUS, usual: { agent: "@codex:gpt-5.5" } });
    await tick(40);
    assert.equal(taskOf(e, "gone").threadId, undefined);
    await e.call("bots.answerModel", { taskId: taskOf(e, "gone").id, pick: OPUS });
    await ended(e, "gone");
    assert.equal(ranOn(e, "gone"), OPUS.agent);
    // "Use my usual" on a stronger ask, with the usual one gone meanwhile, asks again rather than run on what is left.
    e.runtime.providerInfo = [claude(), codex];
    await e.call("bots.update", { id: bot.id, strong: OPUS });
    await work(e, bot, "again", true);
    e.runtime.providerInfo = [claude(), { ...codex, available: false }];
    await e.call("bots.answerModel", { taskId: taskOf(e, "again").id });
    assert.equal(taskOf(e, "again").ask?.why, "gone");
    assert.equal(taskOf(e, "again").threadId, undefined);
  } finally {
    f.restore();
  }
});

test("Work in line whose model goes away before its turn asks then, and what comes after it goes on; a weaker one just runs", async () => {
  const { f, e } = await rig();
  try {
    const work1 = { ...claude(), id: "claude.work" as const, label: "Work" };
    e.runtime.providerInfo = [claude(), work1];
    let open: () => void = () => {};
    const gate = new Promise<void>((r) => (open = r));
    f.work = async (_t, sink, _s, cwd) => {
      if (!cwd.includes("/bots/")) await gate;
      sink.text("Done.");
    };
    const bot = await sonnetBot(e, { agent: OPUS.agent });
    await work(e, bot, "first");
    await e.call("bots.update", { id: bot.id, work: { agent: "@claude.work:claude-sonnet-5-5" } });
    await work(e, bot, "second");
    assert.equal(taskOf(e, "second").ask, undefined);
    e.runtime.providerInfo = [claude()];
    open();
    await until(() => taskOf(e, "second").ask?.why === "gone", "the second to ask");
    assert.equal(taskOf(e, "second").threadId, undefined);
    // A bot whose own model is no stronger than the one picked goes on by itself.
    const low = await sonnetBot(e, { name: "Quill", agent: HAIKU.agent });
    await e.call("bots.update", { id: low.id, work: { agent: "@claude.work:claude-sonnet-5-5" } });
    e.runtime.providerInfo = [claude(), { ...work1, available: false }];
    await tool(e, low, "bot_work", { id: "low", project: e.store.projects.find((p) => !p.kind)!.name, title: "Do low", brief: "Do the thing that was asked for." });
    await ended(e, "low");
    assert.equal(ranOn(e, "low"), HAIKU.agent);
  } finally {
    f.restore();
  }
});

test("On its backup a bot's work goes to that model, and only one its own tool lists higher than what was settled asks first", async () => {
  const { f, e } = await rig();
  try {
    e.runtime.providerInfo = [claude(), codex, { ...claude(), id: "claude.work" as const, label: "Work" }];
    const bot = await sonnetBot(e);
    const on = (model: string) => e.store.putBot({ ...e.store.bot(bot.id), onBackup: { model, since: 1, why: "plan" } });
    on("@codex:gpt-5.5");
    assert.deepEqual(e.bots.main.settle(e.store.bot(bot.id), false), {}, "another tool's model was the person's pick for this");
    assert.deepEqual(e.bots.main.pickOf(e.store.bot(bot.id), {}), { agent: "@codex:gpt-5.5" });
    on("@claude.work:claude-opus-5-5");
    assert.deepEqual(e.bots.main.settle(e.store.bot(bot.id), false).ask, { why: "gone", want: { agent: "@claude.work:claude-opus-5-5" }, usual: SONNET });
    on("@claude.work:claude-haiku-5-5");
    assert.deepEqual(e.bots.main.settle(e.store.bot(bot.id), false), {});
    // What the person said on that card is what it runs on.
    on("@claude.work:claude-opus-5-5");
    assert.deepEqual(e.bots.main.pickOf(e.store.bot(bot.id), { pick: HAIKU, agreed: true }), HAIKU);
    assert.equal(e.bots.main.instead(e.store.bot(bot.id), { pick: HAIKU, agreed: true }), undefined);
  } finally {
    f.restore();
  }
});

test("A hello that failed can be given again, and once anything was said it can't", async () => {
  const { f, e } = await rig();
  try {
    f.work = (_t, sink) => sink.error("API Error: overloaded");
    const bot = await e.call<Bot>("bots.create", { main: true, face: GHOST, agent: SONNET.agent });
    await until(() => f.texts.length === 1, "the hello");
    await idle(e, bot);
    assert.ok(e.store.timeline(bot.threadId).length > 0);
    assert.equal(neverSpoke(e.store.timeline(bot.threadId)), true);
    f.work = (_t, sink) => sink.text("Hey!");
    await e.call("bots.hello", { id: bot.id });
    await until(() => f.texts.length === 2, "the second hello");
    await idle(e, bot);
    assert.match(f.texts[1].text, /What would you like to call me/);
    await assert.rejects(async () => e.call("bots.hello", { id: bot.id }), /said hello already/);
    const wake = { kind: "turn", id: "t", turn: 1, at: 1, status: "error", wake: { runId: "w" } } as Item;
    assert.equal(neverSpoke([wake]), false, "a routine's failed turn is no hello");
    assert.equal(neverSpoke([{ kind: "user", id: "u", turn: 1, at: 1, text: "Hi" } as Item]), false);
  } finally {
    f.restore();
  }
});

test("A bot made while all bots are paused starts nothing, and says hello by itself after Resume", async () => {
  const { f, e } = await rig();
  try {
    await e.call("bots.pauseAll", { on: true });
    const bot = await sonnetBot(e, { hello: true });
    await tick(40);
    assert.equal(f.texts.length, 0);
    await assert.rejects(async () => e.call("bots.hello", { id: bot.id }), /paused/);
    await e.call("bots.pauseAll", { on: false });
    await until(() => f.texts.length === 1, "the hello");
    await idle(e, bot);
    await assert.rejects(async () => e.call("bots.hello", { id: bot.id }), /said hello already/);
  } finally {
    f.restore();
  }
});

test("Ticking projects keeps those this computer doesn't know, and takes in no other unknown one", async () => {
  const { f, e, project } = await rig();
  try {
    const bot = await sonnetBot(e);
    e.store.putBot({ ...e.store.bot(bot.id), folders: ["pr_other", project.id] });
    await e.call("bots.update", { id: bot.id, folders: ["pr_other", "pr_made_up"] });
    assert.deepEqual(e.store.bot(bot.id).folders, ["pr_other"]);
  } finally {
    f.restore();
  }
});

test("Work that waits for a yes is written down in a state an older build doesn't start, and reads back as waiting", async () => {
  const { f, e } = await rig();
  try {
    const bot = await sonnetBot(e);
    await work(e, bot, "chart", true);
    e.store.flush();
    const saved = JSON.parse(readFileSync(join(e.home, "state.json"), "utf8")) as { botTasks: { key: string; state: string }[] };
    assert.equal(saved.botTasks.find((t) => t.key === "chart")?.state, "asks");
    const next = boot(e.home);
    assert.equal(taskOf(next, "chart").state, "line");
    assert.equal(taskOf(next, "chart").ask?.why, "stronger");
  } finally {
    f.restore();
  }
});
