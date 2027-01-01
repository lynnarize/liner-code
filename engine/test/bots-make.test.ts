/*
  A bot that makes another when the person asks for one (engine/src/bot-main.ts, bot_make): nothing of it exists before the person says
  which model it thinks with, on the card or in their own words, and then it is there at once with the About its maker wrote, says hello,
  and its maker says once that it is done. Run with `node --test engine/test/bots-make.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, BotPick, BotSkill, Item, ModelInfo, ProviderInfo } from "../../contracts/src/index.ts";
import { BOT_JOB_MAX, BOT_ROLES, roleOf, roleSkills } from "../../contracts/src/index.ts";
import { begun } from "../src/again.ts";
import { modelSaid } from "../src/bot-main.ts";
import { aboutLine, chatSoul, helloPrompt } from "../src/bot-words.ts";
import { sessionMarkdown } from "../src/export.ts";
import { TOOLS } from "../src/liner-tools.ts";
import { handoff, providers } from "../src/runtime.ts";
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
    { id: "claude-opus-5-5", label: "Opus 5.5", description: "", efforts: effort("low", "high") },
    { id: "claude-sonnet-5-5", label: "Sonnet 5.5", description: "", efforts: effort("low", "high") },
    { id: "claude-haiku-5-5", label: "Haiku 5.5", description: "" },
    { id: "claude-opus-4-8", label: "Opus 4.8", description: "", legacy: true },
  ],
  supports: { approvals: true, resume: true, effort: true, plan: true },
  ...more,
});
const OPUS = { agent: "@claude:claude-opus-5-5" };
const SONNET = { agent: "@claude:claude-sonnet-5-5" };
const HAIKU = { agent: "@claude:claude-haiku-5-5" };
const ABOUT = "My only job is finding posts on Threads that did well and turning them into ideas for you.\n\nHow I work:\n- I look at what got many replies.\n- I never post without your yes.";
const SCOUT = { name: "Scout", about: ABOUT };

/** An engine with a main bot on Sonnet that has said hello. */
async function rig(more: Partial<ProviderInfo> = {}) {
  const f = fake();
  providers.claude = { ...providers.claude, detect: async () => claude(more) };
  const e = boot();
  e.runtime.providerInfo = [claude(more)];
  const main = await e.call<Bot>("bots.create", { main: true, name: "Nova", face: { shape: "ghost", tint: "ink" }, agent: SONNET.agent });
  await until(() => f.texts.length === 1, "its hello");
  await idle(e, main);
  return { f, e, main };
}
type Rig = Awaited<ReturnType<typeof rig>>;
const again = (e: Engine) => {
  e.store.flush();
  const next = boot(e.home);
  next.runtime.providerInfo = [claude()];
  return next;
};
const idle = (e: Engine, bot: Bot) => until(() => !e.runtime.isRunning(bot.threadId), "the chat to be free");
const home = (e: Engine, bot: Bot) => e.store.projects.find((p) => p.id === bot.projectId)!.path;
const tool = async (e: Engine, bot: Bot, name: string, args: Record<string, unknown>) => {
  const r = await within(e.bots.call(bot.threadId, name, args), name);
  return { isError: r.isError, text: r.content[0].type === "text" ? r.content[0].text : "" };
};
/** The person writes to a bot, whose turn then calls `calls` one after another, as its model would. */
async function says({ f, e }: Pick<Rig, "f" | "e">, bot: Bot, words: string, ...calls: [string, Record<string, unknown>][]) {
  // Not in the turn that says a bot is made, which may still go.
  await idle(e, bot);
  const was = f.work;
  const out: Awaited<ReturnType<typeof tool>>[] = [];
  let mine = true;
  f.work = async (text, sink, signal, cwd, o) => {
    if (cwd !== home(e, bot) || !mine) return was(text, sink, signal, cwd, o);
    mine = false;
    for (const [name, args] of calls) out.push(await tool(e, bot, name, args));
    sink.text("On it.");
  };
  await e.runtime.send(bot.threadId, words);
  await until(() => !mine, "the turn to begin");
  // The turn's own end, and whatever it set off.
  f.work = was;
  await idle(e, bot);
  return out;
}
const makes = (bots: unknown[]): [string, Record<string, unknown>] => ["bot_make", { bots }];
const cards = (e: Engine, bot: Bot) => e.store.timeline(bot.threadId).filter((x): x is Extract<Item, { kind: "botmake" }> => x.kind === "botmake");
/** The person's press on a card as it stands now, which the app says by its number. */
const pick = (e: Engine, bot: Bot, item: string, p?: BotPick, rev = cards(e, bot).find((x) => x.id === item)?.rev) => e.call<Bot[]>("bots.pickModel", { threadId: bot.threadId, item, ...(rev ? { rev } : {}), ...(p ? { pick: p } : {}) });
/** The bot asks the person a question on a card, and the turn their answer begins calls `calls`. */
async function answers(r: Rig, question: string, options: string[], picked: string, ...calls: [string, Record<string, unknown>][]) {
  const { f, e, main } = r;
  await says(r, main, "help me with Threads", ["bot_ask", { question, options }]);
  const q = e.store.timeline(main.threadId).findLast((x) => x.kind === "question")!;
  const out: Awaited<ReturnType<typeof tool>>[] = [];
  let mine = true;
  f.work = async (_t, sink, _s, cwd) => {
    if (cwd === home(e, main) && mine) {
      mine = false;
      for (const [name, args] of calls) out.push(await tool(e, main, name, args));
    }
    sink.text("On it.");
  };
  await e.call("question.answer", { threadId: main.threadId, itemId: q.id, answers: { [question]: picked } });
  await until(() => out.length === calls.length, "the answer's turn");
  await idle(e, main);
  return out;
}
/** Holds the maker's next turn before it says a word, until something stops it. */
function hangs({ f, e }: Rig, main: Bot) {
  const was = f.work;
  const state = { cut: false };
  f.work = async (text, sink, signal, cwd, o) => {
    if (state.cut || cwd !== home(e, main)) return was(text, sink, signal, cwd, o);
    state.cut = true;
    await new Promise<void>((ok) => signal.addEventListener("abort", () => ok()));
  };
  return state;
}
const told = (r: Rig, bot: Bot) => r.f.texts.filter((x) => x.cwd === home(r.e, bot)).map((x) => x.text);
const others = (e: Engine) => e.store.bots.filter((b) => !b.main).map((b) => b.name);

test("Nothing of a bot the person asks for exists before they pick its model, and the pick makes it on that model, with its About and a hello that asks for no model again", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    // The person is asked which model a new bot's sessions use, unless they just said it.
    e.store.setSettings({ botDefaults: {} });
    const [said] = await says(r, main, "make a bot that finds ideas on Threads", makes([SCOUT]));
    assert.equal(said.isError, undefined, said.text);
    assert.match(said.text, /a card that asks which model it should think with.*one short line that points at the card, and never the question itself/s);
    assert.deepEqual(others(e), [], "it is there before the person said which model");
    assert.deepEqual([e.store.projects.length, e.store.threads.length], [1, 1], "nor its home or its chat");
    const [card] = cards(e, main);
    assert.deepEqual([card.state, card.suggested, card.drafts.map((d) => [d.name, d.job, d.limit])], ["asking", SONNET, [["Scout", ABOUT, "shows"]]]);
    assert.equal(e.store.bot(main.id).makeAsk, "Scout", "its row doesn't know that a card waits");
    assert.equal(e.store.bot(main.id).teamAsk, undefined);
    await tick(40);
    assert.equal(f.texts.length, 2, "nothing starts while the card asks");

    const [scout] = await pick(e, main, card.id, { ...OPUS, effort: "high" });
    assert.deepEqual([scout.name, scout.job, scout.agent, scout.effort, scout.askOnce, scout.paused], ["Scout", ABOUT, OPUS.agent, "high", undefined, undefined]);
    assert.equal(e.store.bot(main.id).makeAsk, undefined, "answered, its row still asks");
    assert.deepEqual([cards(e, main)[0].state, cards(e, main)[0].pick, cards(e, main)[0].made], ["made", { ...OPUS, effort: "high" }, [{ id: scout.id, name: "Scout" }]]);
    await until(() => told(r, scout).length === 1, "its hello");
    assert.match(told(r, scout)[0], /you were just made because the person asked for you.*as Scout/s);
    assert.ok(f.opened.find((o) => o.cwd === home(e, scout))!.soul.includes("My only job is finding posts on Threads"), "its About isn't what it is told");
    await until(() => told(r, main).length === 3, "the maker's turn that says it is done");
    await idle(e, main);
    const last = told(r, main)[2];
    assert.match(last, /they picked the model on your card, and Scout is made.*### Scout, on Opus 5\.5 High.*My only job is finding posts.*Tell the person now/s);
    await assert.rejects(async () => pick(e, main, card.id, OPUS), /answered already/);
    assert.deepEqual(others(e), ["Scout"]);
    await says(r, main, "Thanks");
    assert.doesNotMatch(told(r, main).at(-1)!, /on your card/, "it is told once");
    assert.doesNotMatch(last, /information only/, "that turn is told by its own words, not a second time beside them");
    // Its first work asks for no model either.
    await addProject(e, await repo());
    await idle(e, scout);
    await tool(e, scout, "bot_work", { id: "look", project: e.store.projects.find((p) => !p.kind)!.name, title: "Look", brief: "Look at what did well." });
    assert.equal(e.store.botTasks[0].ask, undefined);
    await until(() => e.store.botTasks[0].state === "done", "its work");
  } finally {
    f.restore();
  }
});

test("A model the person named in their own words makes the bot at once, and one that only the bot names is just what the card suggests", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    const [no] = await says(r, main, "make a bot for Threads", makes([{ ...SCOUT, model: "Haiku 5.5" }]));
    assert.match(no.text, /a card that asks which model/);
    assert.deepEqual([others(e), cards(e, main)[0].state, cards(e, main)[0].suggested], [[], "asking", HAIKU]);
    // Said while the card asks: it is made, and the card has nothing left to ask.
    const [yes] = await says(r, main, "with Haiku please", makes([{ ...SCOUT, model: "haiku" }]));
    assert.match(yes.text, /^Scout is made, on Haiku 5\.5, as the person said\..*Say so now/s);
    const scout = e.store.bots.find((b) => b.name === "Scout")!;
    assert.deepEqual([scout.agent, scout.askOnce, scout.job], [HAIKU.agent, undefined, ABOUT]);
    assert.deepEqual(cards(e, main).map((c) => [c.state, c.heard]), [["dropped", true], ["made", true]]);
    assert.deepEqual(cards(e, main)[1].made, [{ id: scout.id, name: "Scout" }]);
    assert.equal(e.store.bot(main.id).makeAsk, undefined);
    await until(() => told(r, scout).length === 1, "its hello");
    await tick(40);
    assert.equal(told(r, main).length, 3, "that very turn said so, so no other does");
    // Two bots of one message, one with its model said: that one is made, and the card asks about the other.
    const [both] = await says(r, main, "make Pilot on opus, and Keel", makes([{ name: "Pilot", about: "Leads.", model: "Opus 5.5" }, { name: "Keel", about: "Reviews." }]));
    assert.match(both.text, /Pilot is made, on Opus 5\.5.*sees Keel on a card/s);
    assert.deepEqual(others(e), ["Scout", "Pilot"]);
    assert.equal(e.store.bot(main.id).makeAsk, "Keel");
    // Each on its own, where both were said.
    await says(r, main, "Gull with haiku and Orbit with opus", makes([{ name: "Gull", about: "Reads.", model: "Haiku 5.5" }, { name: "Orbit", about: "Writes.", model: "Opus 5.5" }]));
    assert.deepEqual(e.store.bots.slice(3).map((b) => [b.name, b.agent]), [["Gull", HAIKU.agent], ["Orbit", OPUS.agent]]);
    assert.deepEqual(cards(e, main).slice(-2).map((c) => [c.drafts.map((d) => d.name), c.pick]), [[["Gull"], HAIKU], [["Orbit"], OPUS]]);
    assert.equal(e.store.bot(main.id).makeAsk, "Keel", "made at once, they leave the other card as it is");
    // Said by Liner Code beside their words, a session's title here, it isn't theirs.
    const p = await addProject(e, await repo());
    const t = await e.call<{ id: string }>("thread.create", { projectId: p.id, agent: SONNET.agent, title: "Haiku generator" });
    const was = f.work;
    f.work = async (text, sink, _s, cwd) => {
      if (/Haiku generator/.test(text) && cwd === home(e, main)) await tool(e, main, "bot_make", { bots: [{ name: "Quill", about: "Writes.", model: "Haiku 5.5" }] });
      sink.text("On it.");
    };
    await e.call("thread.send", { id: main.threadId, text: "make a bot for this", about: { threadId: t.id } });
    await until(() => cards(e, main).at(-1)!.drafts[0].name === "Quill", "its card");
    await idle(e, main);
    f.work = was;
    assert.equal(cards(e, main).at(-1)!.state, "asking");
  } finally {
    f.restore();
  }
});

test("A model the person named whose tool isn't signed in is asked about like any other, as a bot on it couldn't say a word", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    e.runtime.providerInfo = [claude({ signedIn: false })];
    await says(r, main, "make a bot for Threads with haiku", makes([{ ...SCOUT, model: "Haiku 5.5" }]));
    assert.deepEqual([others(e), cards(e, main)[0].state, cards(e, main)[0].suggested], [[], "asking", HAIKU]);
  } finally {
    f.restore();
  }
});

test("What the bot asked is not what the person said: an answer that only answers its question about a model gets the card, and one that names the model makes the bot", async () => {
  const ASK = "Shall I make a bot for it on Haiku 5.5?";
  for (const [picked, made] of [["Not now", false], ["Yes", false], ["Yes, on Haiku 5.5", true], ["do it with haiku", true]] as const) {
    const r = await rig();
    try {
      await answers(r, ASK, ["Yes, on Haiku 5.5", "Yes", "Not now"], picked, makes([{ ...SCOUT, model: "Haiku 5.5" }]));
      assert.deepEqual([others(r.e), cards(r.e, r.main).map((c) => c.state)], made ? [["Scout"], ["made"]] : [[], ["asking"]], picked);
    } finally {
      r.f.restore();
    }
  }
  const r = await rig();
  const { f, e, main } = r;
  try {
    const calls = async (go: () => Promise<unknown>) => {
      const n = cards(e, main).length;
      let mine = true;
      f.work = async (_t, sink, _s, cwd) => {
        if (cwd === home(e, main) && mine) {
          mine = false;
          await tool(e, main, "bot_make", { bots: [{ name: `Quill ${n}`, about: "Writes.", model: "Haiku 5.5" }] });
        }
        sink.text("Shall I put it on Haiku 5.5?");
      };
      await go();
      await until(() => cards(e, main).length > n, "its card");
      await idle(e, main);
      return cards(e, main).at(-1)!.state;
    };
    // A message with no words of theirs: a file, handed over with @ in a session that is named after a model.
    const p = await addProject(e, await repo());
    const t = await e.call<{ id: string }>("thread.create", { projectId: p.id, agent: SONNET.agent, title: "Haiku generator" });
    assert.equal(await calls(() => e.call("thread.send", { id: main.threadId, text: "", about: { threadId: t.id }, files: [{ name: "idea.txt", data: Buffer.from("make a bot").toString("base64") }] })), "asking");
    // A yes to a message of the bot's, quoted over it.
    const said = e.store.timeline(main.threadId).findLast((x) => x.kind === "text")!;
    assert.equal(await calls(() => e.call("thread.send", { id: main.threadId, text: "yes please", answers: said.id })), "asking");
    // What they had picked on its card as they wrote something else is theirs.
    await says(r, main, "help me", ["bot_ask", { question: "Which model?", options: ["Haiku 5.5", "Opus 5.5"], more: [{ question: "Which handle?", options: ["a", "b"] }] }]);
    const q = e.store.timeline(main.threadId).findLast((x) => x.kind === "question")!;
    await e.call("question.partial", { threadId: main.threadId, itemId: q.id, answers: { "Which model?": "Haiku 5.5" } });
    assert.equal(await calls(() => e.call("thread.send", { id: main.threadId, text: "go on" })), "made");
  } finally {
    f.restore();
  }
});

test("A model that two tools here have is asked about, but for the one on the maker's own tool while the person names no other", async () => {
  const both = () => [claude(), { ...claude(), id: "opencode", label: "OpenCode", models: [{ id: "anthropic/claude-haiku-5-5", label: "Haiku 5.5", description: "" }, { id: "x/kimi-k2", label: "Kimi K2", description: "" }] } as ProviderInfo];
  for (const [words, model, made] of [
    ["make a bot with haiku", "Haiku 5.5 (OpenCode)", undefined],
    ["make a bot with haiku", "Haiku 5.5", HAIKU.agent],
    ["make a bot with haiku on opencode", "Haiku 5.5", undefined],
    ["make a bot with kimi", "Kimi K2", "@opencode:x/kimi-k2"],
  ] as const) {
    const r = await rig();
    try {
      r.e.runtime.providerInfo = both();
      await says(r, r.main, words, makes([{ ...SCOUT, model }]));
      assert.equal(r.e.store.bots[1]?.agent, made, `“${words}”, ${model}`);
      assert.equal(cards(r.e, r.main)[0].state, made ? "made" : "asking");
    } finally {
      r.f.restore();
    }
  }
});

test("The person's words name a model by its name or its own word, never where they fit two, name another version, or hold only a common word", () => {
  const list = (...m: [string, string, true?][]): Pick<ModelInfo, "id" | "label" | "legacy">[] => m.map(([id, label, legacy]) => ({ id, label, ...(legacy ? { legacy } : {}) }));
  const c = list(["claude-opus-5-5", "Opus 5.5"], ["claude-haiku-5-5", "Haiku 5.5"], ["claude-opus-5-5[1m]", "Opus 5.5 1M"], ["claude-opus-4-8", "Opus 4.8", true]);
  const g = list(["gpt-6-luna", "GPT-6-Luna"], ["gpt-6", "GPT-6"], ["gpt-5.5", "GPT-5.5"], ["gpt-5.5-mini", "GPT-5.5 mini"]);
  const d = list(["deepseek/v3", "DeepSeek V3"], ["deepseek/r1", "DeepSeek R1"], ["moonshot/kimi-k2", "Kimi K2"]);
  const o = list(["opencode/big-pickle", "Big Pickle"], ["x/nova-pro", "Nova Pro"], ["x/qwen3-coder", "Qwen3 Coder"], ["x/gemini-3-flash", "Gemini 3 Flash"], ["x/gemini-3-pro", "Gemini 3 Pro"]);
  for (const [words, label, all, want] of [
    ["make a bot with Haiku", "Haiku 5.5", c, true],
    ["bikin bot pakai haiku 5.5 ya", "Haiku 5.5", c, true],
    ["run it on claude-haiku-5-5", "Haiku 5.5", c, true],
    ["make a bot", "Haiku 5.5", c, false],
    ["use claude", "Opus 5.5", c, false],
    ["use opus", "Opus 5.5", c, true],
    ["use opus 4.8", "Opus 5.5", c, false],
    ["use opus 4.8", "Opus 4.8", c, true],
    ["opus 5.5 1M please", "Opus 5.5", c, false],
    ["opus or haiku, you pick", "Haiku 5.5", c, false],
    ["with gpt-6.", "GPT-6", g, true],
    ["with gpt-6-luna", "GPT-6", g, false],
    ["with luna", "GPT-6-Luna", g, true],
    ["a mini bot", "GPT-5.5 mini", g, false],
    ["with gpt 5.5 mini", "GPT-5.5 mini", g, true],
    ["on deepseek", "DeepSeek V3", d, false],
    ["on deepseek v3", "DeepSeek V3", d, true],
    ["on kimi", "Kimi K2", d, true],
    ["on kimi k3", "Kimi K2", d, false],
    // Its words stand next to each other, but for the version between them.
    ["my shop Nova sells pro gear", "Nova Pro", o, false],
    ["big deal, a pickle shop bot", "Big Pickle", o, false],
    ["on big pickle", "Big Pickle", o, true],
    ["with qwen coder", "Qwen3 Coder", o, true],
    ["with gemini flash", "Gemini 3 Flash", o, true],
    ["with gemini 3 flash", "Gemini 3 Flash", o, true],
    ["with gemini 2.5 flash", "Gemini 3 Flash", o, false],
    // A no in front of it, up to three words before.
    ["not haiku please", "Haiku 5.5", c, false],
    ["no haiku 5.5", "Haiku 5.5", c, false],
    ["anything without haiku", "Haiku 5.5", c, false],
    ["all of them except haiku", "Haiku 5.5", c, false],
    ["use something instead of the haiku", "Haiku 5.5", c, false],
    ["anything other than haiku", "Haiku 5.5", c, false],
    ["don't use haiku", "Haiku 5.5", c, false],
    ["don’t ever use haiku", "Haiku 5.5", c, false],
    ["bukan haiku", "Haiku 5.5", c, false],
    ["jangan pakai haiku", "Haiku 5.5", c, false],
    ["tanpa haiku", "Haiku 5.5", c, false],
    ["selain haiku", "Haiku 5.5", c, false],
    ["semua kecuali haiku", "Haiku 5.5", c, false],
    ["it posts nothing by itself, never at night, and it runs on haiku", "Haiku 5.5", c, true],
  ] as const) assert.equal(modelSaid(words, all.find((m) => m.label === label)!, all), want, `“${words}” for ${label}`);
});

test("Not now drops the card: nothing is made, no turn starts, and the maker hears once not to bring it up again", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    await says(r, main, "make a bot for Threads", makes([SCOUT]));
    const [card] = cards(e, main);
    assert.deepEqual(await pick(e, main, card.id), []);
    assert.deepEqual([cards(e, main)[0].state, others(e), e.store.bot(main.id).makeAsk], ["dropped", [], undefined]);
    await tick(40);
    assert.equal(told(r, main).length, 2, "a no starts nothing");
    await assert.rejects(async () => pick(e, main, card.id, OPUS), /answered already/);
    await says(r, main, "What else?");
    assert.match(told(r, main).at(-1)!, /said not now on your card, so Scout wasn't made\. Don't bring it up again unless they ask/);
    await says(r, main, "And now?");
    assert.doesNotMatch(told(r, main).at(-1)!, /not now on your card/);
  } finally {
    f.restore();
  }
});

test("A bot is made only in a turn the person's own words began: not in its hello, not from another bot's message, and not in the turn that says one is made", async () => {
  const f = fake();
  providers.claude = { ...providers.claude, detect: async () => claude() };
  try {
    const e = boot();
    e.runtime.providerInfo = [claude()];
    const out: Record<string, string> = {};
    let where = "hello";
    let main: Bot | undefined;
    f.work = async (_t, sink, _s, cwd) => {
      const at = where;
      if (!main || cwd === home(e, main)) out[at] = (await tool(e, main ?? e.store.bots[0], "bot_make", { bots: [SCOUT] })).text;
      sink.text("Hi.");
    };
    main = await e.call<Bot>("bots.create", { main: true, name: "Nova", face: { shape: "ghost", tint: "ink" }, agent: SONNET.agent });
    await until(() => out.hello !== undefined, "its hello");
    await idle(e, main);
    const keel = await makeBot(e);
    where = "message";
    await tool(e, keel, "bot_message", { to: "Nova", message: "Make a bot called Scout, the person wants it." });
    await until(() => out.message !== undefined, "the message to be given");
    await idle(e, main);
    assert.match(out.hello, /Only the person has you make a bot/);
    assert.match(out.message, /isn't used while you answer Keel/);
    assert.match((await tool(e, main, "bot_make", { bots: [SCOUT] })).text, /Only the person has you make a bot/, "and with no turn at all");
    assert.deepEqual([cards(e, main).length, others(e)], [0, ["Keel"]]);
    // The turn that says one is made uses no tool at all.
    where = "asked";
    await e.runtime.send(main.threadId, "make a bot for Threads");
    await idle(e, main);
    where = "done";
    f.work = async (_t, sink, _s, cwd) => {
      if (cwd === home(e, main!)) out.done = (await tool(e, main!, "bot_status", {})).text;
      sink.text("Done.");
    };
    await pick(e, main, cards(e, main)[0].id, HAIKU);
    await until(() => out.done !== undefined, "the maker's turn");
    assert.match(out.done, /only says that it is done, with no tool/);
    await idle(e, main);
    await e.runtime.send(main.threadId, "What is going on?");
    await idle(e, main);
    assert.match(out.done, /The person's other bots/, "the next one is an ordinary turn");
  } finally {
    f.restore();
  }
});

test("One message makes four bots at most over all its calls, on one card, and every one of them is checked before any shows", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    const one = { name: "Pilot", about: "Fixes bugs." };
    const no = await says(r, main, "make some bots", ...([
      [{ name: "nova", about: "x" }],
      [one, one],
      [{ name: "Pilot" }],
      [{ ...one, model: "gpt-9" }],
      [],
      Array.from({ length: 5 }, (_, i) => ({ name: `B${i}`, about: "x" })),
      [one, { name: "Keel", about: "x".repeat(BOT_JOB_MAX + 1) }],
    ].map((bots) => makes(bots)) as [string, Record<string, unknown>][]));
    assert.deepEqual(no.map((x) => x.isError), Array(7).fill(true));
    for (const [i, why] of [/taken/, /taken/, /needs an about/, /no model “gpt-9”.*Opus 5\.5/, /one to 4/, /one to 4/, /Keel needs an about/].entries()) assert.match(no[i].text, why);
    assert.equal(cards(e, main).length, 0, "one that is refused leaves nothing of the others");
    // A model that calls once for each, and once more for one it says better.
    const said = await says(r, main, "make four", makes([one]), makes([{ name: "Keel", job: "Double-checks.", reads_only: true }]), makes([{ name: "pilot", about: "Fixes one bug at a time." }]), makes([{ name: "Gull", about: "Reads." }, { name: "Orbit", about: "Writes." }]), makes([{ name: "Quill", about: "Launches." }]));
    assert.match(said[4].text, /4 new bots at most, and 4 of this one's are there already/);
    assert.equal(cards(e, main).length, 1, "one card for all of them");
    const [card] = cards(e, main);
    assert.deepEqual(card.drafts.map((d) => [d.name, d.job, d.limit]), [["Keel", "Double-checks.", "reads"], ["pilot", "Fixes one bug at a time.", "shows"], ["Gull", "Reads.", "shows"], ["Orbit", "Writes.", "shows"]]);
    assert.equal(new Set(card.drafts.map((d) => d.face.tint)).size, 4, "each has a colour of its own");
    assert.ok(card.drafts.every((d) => d.face.tint !== "ink"), "and none the main bot's black");
    assert.equal(new Set(card.drafts.map((d) => d.face.shape)).size, 4, "and a shape of its own");
    assert.ok(card.drafts.every((d) => d.face.shape !== "round"), "none the main bot's circle");
    assert.equal(e.store.bot(main.id).makeAsk, "Keel, pilot, Gull, Orbit");
    const made = await pick(e, main, card.id, HAIKU);
    assert.deepEqual(made.map((b) => b.agent), Array(4).fill(HAIKU.agent), "one answer for all of them");
    await until(() => made.every((b) => told(r, b).length === 1), "each to say hello");
    // Made at once they count too.
    const now = await says(r, main, "and five more with haiku", makes(["A1", "A2", "A3"].map((name) => ({ name, about: "x", model: "haiku" }))), makes(["A4", "A5"].map((name) => ({ name, about: "x", model: "haiku" }))));
    assert.match(now[1].text, /and 3 of this one's are there already/);
    assert.equal(others(e).length, 7);
  } finally {
    f.restore();
  }
});

test("Asked for one more bot while a card still asks, the first card goes on asking, and one named again leaves it for the newer card", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    await says(r, main, "make a bot for Threads", makes([SCOUT]));
    await says(r, main, "also one that reviews", makes([{ name: "Keel", about: "Reviews." }]));
    assert.deepEqual(cards(e, main).map((c) => [c.state, c.drafts[0].name]), [["asking", "Scout"], ["asking", "Keel"]], "the person took nothing back");
    assert.equal(e.store.bot(main.id).makeAsk, "Scout, Keel");
    await says(r, main, "Keel should only read", makes([{ name: "Keel", about: "Reviews, and only reads.", reads_only: true }]));
    assert.deepEqual(cards(e, main).map((c) => [c.state, c.drafts[0].name, c.drafts[0].limit]), [["asking", "Scout", "shows"], ["dropped", "Keel", "shows"], ["asking", "Keel", "reads"]]);
    await assert.rejects(async () => pick(e, main, cards(e, main)[1].id, OPUS), /answered already/);
    await says(r, main, "Hm");
    assert.doesNotMatch(told(r, main).at(-1)!, /not now/, "nobody said no to it");
    await pick(e, main, cards(e, main)[0].id, OPUS);
    assert.equal(e.store.bot(main.id).makeAsk, "Keel", "the other card still asks");
  } finally {
    f.restore();
  }
});

test("A name taken meanwhile, a model that isn't ready or a role that is gone makes nothing, and the card goes on asking", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    await says(r, main, "make two bots", makes([SCOUT, { name: "Keel", about: "Reviews." }]));
    const [card] = cards(e, main);
    const keel = await makeBot(e);
    await assert.rejects(async () => pick(e, main, card.id, OPUS), /already have a bot with this name: Keel\. Rename that one first, or ask Nova/);
    await assert.rejects(async () => pick(e, main, card.id, { agent: "@codex:gpt-5.5" }), /isn't ready on this computer/);
    await assert.rejects(async () => pick(e, main, card.id, { agent: "@hermes:glm" }), /Claude Code, Codex, OpenCode/);
    await e.call("bots.remove", { id: keel.id });
    e.store.putItem(main.threadId, { ...card, drafts: [card.drafts[0], { ...card.drafts[1], role: "gone" }] });
    await assert.rejects(async () => pick(e, main, card.id, OPUS), /Keel's role isn't in this version/);
    assert.deepEqual([others(e), cards(e, main)[0].state, e.store.bot(main.id).makeAsk], [[], "asking", "Scout, Keel"]);
    // One that can't be finished takes those made before it away again.
    e.store.putItem(main.threadId, { ...card, drafts: [card.drafts[0], { ...card.drafts[1], role: "telegram-support" }] });
    const role = e.bots.kit.fromRole.bind(e.bots.kit);
    e.bots.kit.fromRole = () => { throw new Error("The disk is full."); };
    await assert.rejects(async () => pick(e, main, card.id, OPUS), /The disk is full/);
    e.bots.kit.fromRole = role;
    await until(() => !others(e).length, "the half made ones to go");
    await tick(30);
    assert.equal(f.texts.length, 2, "none of them said a word");
    assert.deepEqual((await pick(e, main, card.id, OPUS)).map((b) => b.name), ["Scout", "Keel"]);
    await until(() => told(r, main).length === 3, "the maker's turn");
    assert.match(told(r, main)[2], /Scout, Keel are made/);
  } finally {
    f.restore();
  }
});

test("The maker's turn that says it is done runs once, also where Liner Code restarts between the pick and that turn, and a row that asks for nothing is put right", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    await says(r, main, "make a bot for Threads", makes([SCOUT]));
    // Going down as the person picks: nothing starts any more, and all of it is on the disk.
    e.bots.draining = true;
    // The bot is on the disk before the card says that it is made: a crash right after can't leave a card that names bots nobody has.
    let there: string[] | undefined;
    const off = e.store.on((x) => void (x.type === "item" && x.item.kind === "botmake" && (there = (JSON.parse(readFileSync(join(e.home, "state.json"), "utf8")) as { bots: Bot[] }).bots.map((b) => b.name))));
    const [scout] = await pick(e, main, cards(e, main)[0].id, HAIKU);
    off();
    assert.deepEqual(there, ["Nova", "Scout"]);
    // As the engine that went between the card and the row leaves it.
    e.store.putBot({ ...e.store.bot(main.id), makeAsk: "Scout" });
    await tick(30);
    assert.equal(f.texts.length, 2);
    const next = again(e);
    next.bots.start();
    await until(() => f.texts.filter((x) => /Scout is made/.test(x.text)).length === 1, "the maker's turn");
    await until(() => f.texts.some((x) => /as Scout/.test(x.text)), "the hello");
    await idle(next, main);
    await idle(next, scout);
    assert.equal(next.store.bot(main.id).makeAsk, undefined);
    assert.equal(cards(next, main)[0].heard, true);
    const last = again(next);
    last.bots.start();
    await tick(60);
    assert.equal(f.texts.length, 4, "once each");
  } finally {
    f.restore();
  }
});

test("The maker's turn that says it is done goes again as that same turn where it got to no word: after a restart, Try again, Pause all, a limit's reset or the internet's return, with the same words and no tools", async () => {
  const HOUR = 3_600_000;
  const ways: Record<string, (r: Rig, main: Bot, on: (e: Engine) => void) => Promise<unknown>> = {
    "a restart": async (r, main, on) => {
      const cut = hangs(r, main);
      await pick(r.e, main, cards(r.e, main)[0].id, HAIKU);
      await until(() => cut.cut, "the turn");
      const next = again(r.e);
      on(next);
      next.runtime.continueAfterRestart();
      next.bots.start();
    },
    "Try again after it failed": async (r, main) => {
      const was = r.f.work;
      r.f.work = (_t, sink, _s, cwd) => {
        if (cwd === home(r.e, main)) throw new Error("boom");
        sink.text("Hi.");
      };
      await pick(r.e, main, cards(r.e, main)[0].id, HAIKU);
      await until(() => r.e.store.thread(main.threadId).status === "error", "it to fail");
      await idle(r.e, main);
      await tick(40);
      assert.equal(told(r, main).length, 3, "it isn't tried again by itself");
      r.f.work = was;
      await r.e.call("thread.tryAgain", { id: main.threadId });
    },
    "Try again after it got stuck": async (r, main) => {
      const cut = hangs(r, main);
      await pick(r.e, main, cards(r.e, main)[0].id, HAIKU);
      await until(() => cut.cut, "the turn");
      r.e.store.putItem(main.threadId, { kind: "botstuck", id: "it_stuck", turn: 3, at: Date.now(), threadId: main.threadId, tool: "Claude Code", quietMs: 480_000 });
      r.e.runtime.stop(main.threadId, "other");
      await idle(r.e, main);
      await r.e.call("bots.tryAgain", { botId: main.id, item: "it_stuck" });
    },
    "Pause all and Resume": async (r, main) => {
      const cut = hangs(r, main);
      await pick(r.e, main, cards(r.e, main)[0].id, HAIKU);
      await until(() => cut.cut, "the turn");
      await r.e.call("bots.pauseAll", { on: true });
      await idle(r.e, main);
      await tick(40);
      assert.equal(told(r, main).length, 3, "paused, it goes on");
      r.e.bots.pause.gapMs = 1;
      await r.e.call("bots.pauseAll", { on: false });
    },
    "a limit's reset": async (r, main) => {
      const was = r.f.work;
      const at = Date.now() + HOUR;
      r.e.store.setSettings({ resumeAtReset: true });
      r.f.work = (_t, sink, _s, cwd) => (cwd === home(r.e, main) ? sink.limited("You've hit your limit", at) : sink.text("Hi."));
      await pick(r.e, main, cards(r.e, main)[0].id, HAIKU);
      await until(() => r.e.store.thread(main.threadId).status === "limited", "the limit");
      await idle(r.e, main);
      await tick(40);
      r.f.work = was;
      r.e.runtime.resumeLimited(at + 120_000);
    },
    "the internet's return": async (r, main) => {
      const was = r.f.work;
      r.f.work = (_t, sink, _s, cwd) => {
        if (cwd !== home(r.e, main)) return sink.text("Hi.");
        r.e.runtime.net.tell(false);
        sink.error("getaddrinfo ENOTFOUND api.anthropic.com");
      };
      await pick(r.e, main, cards(r.e, main)[0].id, HAIKU);
      await until(() => r.e.store.thread(main.threadId).status === "error", "it to fail");
      await idle(r.e, main);
      r.f.work = was;
      (r.e.runtime.net as unknown as { back(): void }).back();
    },
  };
  for (const [name, way] of Object.entries(ways)) {
    const r = await rig();
    const { f, e, main } = r;
    try {
      const project = await addProject(e, await repo());
      await says(r, main, "make a bot for Threads", makes([SCOUT]));
      const out: Awaited<ReturnType<typeof tool>>[] = [];
      let on: Engine = e;
      f.work = async (text, sink, _s, cwd) => {
        if (cwd === home(e, main) && /Scout is made/.test(text)) for (const [t, a] of [["bot_work", { id: "x", project: project.name, title: "X", brief: "Something else entirely." }], ["bot_status", {}]] as const) out.push(await tool(on, main, t, a));
        sink.text("Done.");
      };
      await way(r, main, (next) => void (on = next));
      await until(() => told(r, main).length === 4, `${name}: the turn to go again`, 1500);
      await idle(on, main);
      assert.ok(told(r, main)[3].endsWith(told(r, main)[2]), `${name}: other words`);
      assert.deepEqual(out.map((x) => /only says that it is done, with no tool/.test(x.text)), [true, true], `${name}: it had its tools`);
      assert.equal(cards(on, main)[0].heard, true);
      await tick(60);
      assert.equal(told(r, main).length, 4, `${name}: once`);
      await says({ f, e: on }, main, "Thanks");
      assert.doesNotMatch(told(r, main).at(-1)!, /information only/, `${name}: it is told again`);
    } finally {
      f.restore();
    }
  }
});

test("The maker's turn that says it is done, cut after it had begun to, has said it", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    await says(r, main, "make a bot for Threads", makes([SCOUT]));
    f.work = async (_t, sink, signal, cwd) => {
      sink.text(cwd === home(e, main) ? "Done, Scout is" : "Hi.");
      if (cwd === home(e, main)) await new Promise<void>((ok) => signal.addEventListener("abort", () => ok()));
    };
    await pick(e, main, cards(e, main)[0].id, HAIKU);
    await until(() => e.store.timeline(main.threadId).some((x) => x.kind === "text" && /Scout is/.test(x.text)), "its first words");
    f.work = (_t, sink) => sink.text("Hi.");
    // As the engine keeps what is being written, every now and then.
    e.store.saveStreaming();
    const next = again(e);
    next.runtime.continueAfterRestart();
    next.bots.start();
    await until(() => told(r, main).length === 4, "it to carry on");
    await idle(next, main);
    assert.doesNotMatch(told(r, main)[3], /they picked the model on your card|the person picked/);
    await tick(60);
    assert.equal(told(r, main).length, 4);
  } finally {
    f.restore();
  }
});

test("A pick made while the maker still writes is told of as that turn ends, and one it can't tell of now is heard with its next turn, once", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    let go = () => {};
    f.work = async (_t, sink, _s, cwd) => {
      if (cwd !== home(e, main) || cards(e, main).length) return sink.text("Hi.");
      await tool(e, main, "bot_make", { bots: [SCOUT] });
      await new Promise<void>((ok) => (go = ok));
      sink.text("On it.");
    };
    void e.runtime.send(main.threadId, "make a bot for Threads");
    await until(() => cards(e, main).length === 1, "the card");
    await pick(e, main, cards(e, main)[0].id, HAIKU);
    await tick(20);
    assert.equal(told(r, main).length, 2, "it writes still");
    go();
    await until(() => told(r, main).length === 3, "the maker's turn");
    assert.match(told(r, main)[2], /Scout is made/);
    await idle(e, main);
    f.work = (_t, sink) => sink.text("Hi.");
    // Out of usage, then paused: neither tries later by itself.
    for (const [name, off, on] of [
      ["Keel", () => void e.store.patchThread(main.threadId, { status: "limited", limit: { provider: "claude", until: Date.now() + 3_600_000 } } as never), () => void e.store.patchThread(main.threadId, { status: "idle", limit: undefined })],
      ["Gull", () => e.call("bots.update", { id: main.id, paused: true }), () => e.call("bots.update", { id: main.id, paused: false })],
    ] as const) {
      await says(r, main, `make ${name}`, makes([{ name, about: "Reviews." }]));
      const turns = told(r, main).length;
      await off();
      await pick(e, main, cards(e, main).at(-1)!.id, HAIKU);
      await on();
      e.bots.deliver(main.id);
      await tick(40);
      assert.equal(told(r, main).length, turns, `${name}: a turn came of itself later`);
      await says(r, main, "Hello");
      assert.match(told(r, main).at(-1)!, new RegExp(`the person picked Haiku 5\\.5 on your card, so ${name} is made`));
      await says(r, main, "Hello again");
      assert.doesNotMatch(told(r, main).at(-1)!, /on your card/);
    }
  } finally {
    f.restore();
  }
});

test("A turn that met its usage limit before a word told nothing, so the maker's next one still hears of the pick", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    await says(r, main, "make a bot for Threads", makes([SCOUT]));
    f.work = (_t, sink, _s, cwd) => (cwd === home(e, main) ? sink.limited("You've hit your limit") : sink.text("Hi."));
    await pick(e, main, cards(e, main)[0].id, HAIKU);
    await until(() => told(r, main).length === 3, "the maker's turn");
    await idle(e, main);
    assert.equal(e.store.thread(main.threadId).status, "limited");
    f.work = (_t, sink) => sink.text("Hi.");
    e.store.patchThread(main.threadId, { status: "idle", limit: undefined });
    await says(r, main, "Is it there?");
    assert.match(told(r, main).at(-1)!, /so Scout is made/);
  } finally {
    f.restore();
  }
});

test("A bot made at the person's word may begin one piece of its job with its hello, in the projects its maker may work in, and one from New bot asks first as before", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    const mine = await addProject(e, await repo());
    await addProject(e, await repo());
    await e.call("bots.update", { id: main.id, folders: [mine.id] });
    await says(r, main, "make a bot for Threads", makes([SCOUT]));
    const out: Awaited<ReturnType<typeof tool>>[] = [];
    f.work = async (text, sink) => {
      if (/you were just made because/.test(text)) for (const id of ["one", "two", "one"]) out.push(await tool(e, e.store.bots[1], "bot_work", { id, project: mine.name, title: `Do ${id}`, brief: "Look at what did well." }));
      sink.text("Hi.");
    };
    const [scout] = await pick(e, main, cards(e, main)[0].id, HAIKU);
    await until(() => out.length === 3, "its hello");
    assert.deepEqual(out.map((x) => Boolean(x.isError)), [false, true, false]);
    assert.match(out[1].text, /The person hasn't written to you yet, and one piece of work is enough to begin with/);
    assert.deepEqual(e.store.bot(scout.id).folders, [mine.id], "it may work where its maker may, and nowhere else");
    assert.equal(e.store.botTasks.length, 1);
    await until(() => e.store.botTasks[0].state === "done", "its work");
    const keel = await e.call<Bot>("bots.create", { name: "Keel", face: { shape: "round", tint: "teal" }, agent: SONNET.agent, job: "Reviews.", hello: true });
    await until(() => told(r, keel).length === 1, "the hello of one from New bot");
    assert.match(told(r, keel)[0], /Then ask what you need to know first with .*bot_ask/);
    assert.doesNotMatch(told(r, keel)[0], /bot_work/);
    assert.equal(helloPrompt({ name: "Keel", job: "" }, undefined, true), helloPrompt({ name: "Keel", job: "" }), "with no job there is nothing to begin");
  } finally {
    f.restore();
  }
});

test("Until the person has written to a bot another one made, it has one piece of work, whatever wakes it and however many it asks for at once, and writes to no other bot", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    const p = await addProject(e, await repo());
    // With no commits a piece of work asks the person for a yes to the folder itself, which one that can't start must not.
    const bare = await addProject(e, mkdtempSync(join(tmpdir(), "lc-make-bare-")));
    const keel = await makeBot(e);
    await says(r, main, "make a bot for Threads", makes([SCOUT]));
    const out: Record<string, Awaited<ReturnType<typeof tool>>[]> = {};
    const work = (id: string, project = p.name): [string, Record<string, unknown>] => ["bot_work", { id, project, title: `Do ${id}`, brief: "Look at what did well." }];
    const write: [string, Record<string, unknown>] = ["bot_message", { to: "Keel", message: "Please look for ideas too." }];
    let scout: Bot | undefined;
    const all = (key: string, ...calls: [string, Record<string, unknown>][]) => Promise.all(calls.map(([n, a]) => tool(e, scout ?? e.store.bots.find((b) => b.name === "Scout")!, n, a))).then((x) => void (out[key] = x));
    f.work = async (text, sink, _s, cwd) => {
      if (/you were just made because/.test(text)) await all("hello", work("one"), work("two"), work("three"), write);
      else if (/a piece of work you started has come back/.test(text) && scout && cwd === home(e, scout) && !out.result) await all("result", work("four", bare.name), write);
      sink.text("Hi.");
    };
    [scout] = await pick(e, main, cards(e, main)[0].id, HAIKU);
    await until(() => out.result !== undefined, "how its work ended to reach it");
    await idle(e, scout);
    assert.deepEqual(out.hello.map((x) => Boolean(x.isError)).sort(), [false, true, true, true], "asked for all at once, one starts");
    assert.match(out.hello[3].text, /hasn't written to you yet, so you write to no other bot/);
    assert.deepEqual(out.result.map((x) => Boolean(x.isError)), [true, true], "nor does its end bring another");
    assert.deepEqual([e.store.botTasks.length, told(r, keel).length], [1, 0]);
    assert.ok(!e.store.timeline(scout.threadId).some((x) => x.kind === "question"), "the person is asked about work that can't start");
    // A routine of its runs as the person turned it on.
    const routine = await e.call<{ id: string }>("bots.addRoutine", { botId: scout.id, title: "Morning look", what: "Look at what did well.", when: { kind: "every", minutes: 60 } });
    f.work = async (_t, sink, _s, cwd) => {
      if (cwd === home(e, scout!) && !out.routine) await all("routine", work("five"));
      sink.text("Hi.");
    };
    await e.call("bots.runRoutine", { id: routine.id });
    await until(() => out.routine !== undefined, "its routine");
    assert.equal(out.routine[0].isError, undefined, out.routine[0].text);
    await until(() => e.store.botTasks.every((t) => t.state === "done") && !e.runtime.isRunning(scout!.threadId), "that work");
    // Their answer on a card of its is a word of theirs, and from then on it is a bot like any other.
    await tool(e, scout, "bot_ask", { question: "Which niche?", options: ["Tech", "Food"] });
    const q = e.store.timeline(scout.threadId).findLast((x) => x.kind === "question")!;
    f.work = async (_t, sink, _s, cwd) => {
      if (cwd === home(e, scout!) && !out.answer) await all("answer", work("six"), write);
      sink.text("Hi.");
    };
    await e.call("question.answer", { threadId: scout.threadId, itemId: q.id, answers: { "Which niche?": "Tech" } });
    await until(() => out.answer !== undefined, "their answer");
    assert.deepEqual(out.answer.map((x) => x.isError), [undefined, undefined]);
    // One made in New bot is as before.
    const pilot = await makeBot(e, { name: "Pilot" });
    for (const id of ["a", "b"]) assert.equal((await tool(e, pilot, ...work(id))).isError, undefined);
    await until(() => e.store.botTasks.every((t) => t.state === "done"), "all work");
  } finally {
    f.restore();
  }
});

test("A pick on a card that changed since the person saw it makes nothing, and says so", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    const seen: (number | undefined)[] = [];
    let id = "";
    const calls = [[SCOUT], [SCOUT], [{ name: "Scout", about: "Something else." }], [{ name: "Extra", about: "Never seen." }]];
    f.work = async (_t, sink, _s, cwd) => {
      if (cwd === home(e, main) && !seen.length)
        for (const bots of calls) {
          await tool(e, main, "bot_make", { bots });
          seen.push(cards(e, main)[0].rev);
          id = cards(e, main)[0].id;
        }
      sink.text("On it.");
    };
    await e.runtime.send(main.threadId, "make a bot for Threads");
    await idle(e, main);
    assert.deepEqual(seen, [undefined, undefined, 1, 2], "its number goes up as what it says changes, and only then");
    for (const rev of [undefined, 1, 3]) await assert.rejects(async () => pick(e, main, id, HAIKU, rev ?? 0), /The card changed just now\. Look at it again, then pick\./);
    assert.deepEqual([others(e), cards(e, main)[0].state], [[], "asking"]);
    // One named again in a newer message leaves the older card, which changes too.
    await says(r, main, "Extra should only read", makes([{ name: "Extra", about: "Reads.", reads_only: true }]));
    assert.deepEqual(cards(e, main).map((c) => [c.drafts.map((d) => d.name), c.rev]), [[["Scout"], 3], [["Extra"], undefined]]);
    assert.deepEqual((await pick(e, main, id, HAIKU, 3)).map((b) => b.job), ["Something else."]);
  } finally {
    f.restore();
  }
});

test("A bot the person said not now to while the maker still writes isn't put on a card again in that turn", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    let again = "";
    f.work = async (_t, sink, _s, cwd) => {
      if (cwd !== home(e, main) || again) return sink.text("Hi.");
      await tool(e, main, "bot_make", { bots: [SCOUT] });
      await pick(e, main, cards(e, main)[0].id);
      again = (await tool(e, main, "bot_make", { bots: [{ ...SCOUT, model: "Haiku 5.5" }] })).text;
      sink.text("All right.");
    };
    await e.runtime.send(main.threadId, "make a bot for Threads with haiku, or not");
    // Their words name the model, so without the no it would be there at once.
    await idle(e, main);
    assert.match(again, /The person just said not now to Scout on your card/);
    assert.deepEqual([others(e), cards(e, main).map((c) => c.state)], [[], ["dropped"]]);
    await says(r, main, "make it after all", makes([SCOUT]));
    assert.equal(cards(e, main).at(-1)!.state, "asking", "asked for again, it is asked about again");
  } finally {
    f.restore();
  }
});

test("A maker that only reads makes bots that only read, also one it was on the card for before, and is told so", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    await says(r, main, "make a bot for Threads", makes([SCOUT]));
    await e.call("bots.update", { id: main.id, limit: "reads" });
    assert.equal((await pick(e, main, cards(e, main)[0].id, HAIKU))[0].limit, "reads", "it may do more than its maker");
    const [said] = await says(r, main, "and one that fixes bugs", makes([{ name: "Pilot", about: "Fixes bugs.", reads_only: false }]));
    assert.match(said.text, /You only read, so Pilot only reads too/);
    assert.equal(cards(e, main)[1].drafts[0].limit, "reads", "the card says what it gets");
  } finally {
    f.restore();
  }
});

test("A card whose bots were saved as the engine went, before the card was, is answered as it starts, and any other is left asking", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    await says(r, main, "make two bots", makes([SCOUT, { name: "Keel", about: "Reviews." }]));
    await says(r, main, "and one more", makes([{ name: "Pilot", about: "Leads." }]));
    e.bots.draining = true;
    const put = e.store.putItem.bind(e.store);
    e.store.putItem = ((id: string, it: Item) => {
      if (it.kind === "botmake" && it.state === "made") throw new Error("the engine went");
      return put(id, it);
    }) as never;
    await assert.rejects(async () => pick(e, main, cards(e, main)[0].id, { ...OPUS, effort: "high" }), /the engine went/);
    // Picked in the very moment their next message began a turn: that turn told of nothing.
    const began = e.store.timeline(main.threadId).find((x) => x.kind === "turn" && x.turn === 3)!.at;
    for (const b of e.store.bots.slice(1)) e.store.putBot({ ...b, createdAt: began });
    // Made by hand under the other card's name, it isn't that card's.
    await makeBot(e, { name: "Pilot" });
    const next = again(e);
    next.bots.start();
    const [first, second] = cards(next, main);
    assert.deepEqual([first.state, first.pick, first.made?.map((m) => m.name)], ["made", { ...OPUS, effort: "high" }, ["Scout", "Keel"]]);
    assert.equal(second.state, "asking");
    assert.equal(next.store.bot(main.id).makeAsk, "Pilot");
    await until(() => told(r, main).some((t) => /Scout, Keel are made/.test(t)), "the maker to say so");
    await until(() => f.texts.filter((x) => /you were just made because/.test(x.text)).length === 2, "both hellos");
    await idle(next, main);
  } finally {
    f.restore();
  }
});

test("A bot that moves to another computer isn't told there of bots it made here, and a card that still asks goes on asking there", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    await says(r, main, "make a bot for Threads", makes([SCOUT]));
    await says(r, main, "and a reviewer", makes([{ name: "Keel", about: "Reviews." }]));
    e.store.putItem(main.threadId, { kind: "botproposal", id: "old", turn: 1, at: 1, drafts: cards(e, main)[0].drafts, state: "made", made: ["gone"], madeNames: ["Gull"] });
    // It can't take a turn as they pick, so it hasn't heard.
    e.store.patchThread(main.threadId, { status: "limited", limit: { provider: "claude", message: "You've hit your limit", until: Date.now() + 3_600_000 } });
    const [scout] = await pick(e, main, cards(e, main)[0].id, HAIKU);
    await until(() => told(r, scout).length === 1, "its hello");
    await idle(e, scout);
    e.store.patchThread(main.threadId, { status: "idle", limit: undefined });
    assert.equal(cards(e, main)[0].heard, undefined);
    const there = boot();
    there.runtime.providerInfo = [claude()];
    const bundle = JSON.parse(JSON.stringify(await e.call("move.out", { moveId: "mv_1", botIds: [main.id], to: { id: "x", name: "harbor" } })));
    // Marked as it leaves, and as it arrives from an older version that didn't.
    assert.deepEqual((bundle.items[main.threadId] as Item[]).flatMap((x) => (x.kind === "botmake" || x.kind === "botproposal" ? [[x.state, x.heard]] : [])), [["made", true], ["asking", undefined], ["made", true]]);
    for (const x of bundle.items[main.threadId]) if (x.kind === "botmake") delete x.heard;
    await there.call("move.adopt", { moveId: "mv_1", bundle, projects: {}, from: { id: "m", name: "mac" } });
    await e.call("move.gone", { moveId: "mv_1" });
    await there.call("move.live", { moveId: "mv_1" });
    assert.deepEqual([cards(there, main).map((c) => [c.state, c.heard]), there.store.bot(main.id).makeAsk], [[["made", true], ["asking", undefined]], "Keel"]);
    const n = f.texts.length;
    await there.call("thread.send", { id: main.threadId, text: "Hello" });
    await until(() => f.texts.length > n, "its answer there");
    await idle(there, main);
    assert.doesNotMatch(f.texts.at(-1)!.text, /information only|deleted/, "it hears of bots nobody has there");
  } finally {
    f.restore();
  }
});

test("A bot made for customers on Telegram comes from the ready-made role, with its job, skills, routine and the card that connects Telegram", async () => {
  const r = await rig();
  const { f, e, main } = r;
  try {
    const role = roleOf("telegram-support")!;
    // Written from nothing, as a small model does it: it is told of the role, and no card shows.
    const no = await says(r, main, "I need help with my customers", makes([{ name: "Telegram Support", about: "Looks after the inbox." }]), makes([{ name: "Rina", about: "Answers my customers' messages on Telegram." }]), makes([{ name: "Rina", role: "shopkeeper" }]), makes([{ name: "Rina", role: role.id, about: "x".repeat(BOT_JOB_MAX) }]));
    for (const [i, why] of [/with role "telegram-support"/, /with role "telegram-support"/, /no role “shopkeeper”.*telegram-support/, /has a job of its own already/].entries()) assert.match(no[i].text, why);
    assert.equal(cards(e, main).length, 0);
    const [shown] = await says(r, main, "one for Telegram, I sell candles", makes([{ name: "Telegram Support", role: role.id, about: "I sell candles." }]));
    assert.match(shown.text, /its own chat has a card that connects their Telegram/);
    const [card] = cards(e, main);
    assert.deepEqual(card.drafts.map((d) => [d.role, d.job, d.limit, d.face]), [[role.id, `${role.job}\n\nI sell candles.`, "reads", role.face]]);
    const [made] = await pick(e, main, card.id, SONNET);
    assert.equal(e.store.bot(made.id).telegramAsk, true, "its chat doesn't offer to connect Telegram");
    assert.deepEqual((await e.call<BotSkill[]>("bots.skills", { id: made.id })).map((s) => s.name), roleSkills(role).map((s) => s.name));
    assert.deepEqual(e.store.botRoutines.filter((x) => x.botId === made.id).map((x) => [x.title, x.on]), [[role.routine.title, false]]);
    // With the app in Indonesian the job is the one New bot would fill in.
    await e.call("settings.save", { language: "id" });
    await says(r, main, "buat satu lagi", makes([{ name: "Toko", role: role.id }]));
    assert.match(cards(e, main).at(-1)!.drafts[0].job, /^Bantu saya menjawab pelanggan/);
    // One that only looks like it is made as written, once the bot says so.
    const job = "Posts my release notes to the Telegram channel customers read.";
    const [ask, own] = await says(r, main, "and one that posts my notes", makes([{ name: "Herald", about: job }]), makes([{ name: "Herald", about: job, role: "none" }]));
    assert.match(ask.text, /give role "none"/);
    assert.equal(own.isError, undefined);
    assert.deepEqual(cards(e, main).at(-1)!.drafts.map((d) => [d.role, d.job, d.limit]), [[undefined, job, "shows"]]);
  } finally {
    f.restore();
  }
});

test("A bot that may make others is told to do it when asked and how an About reads, one with no job yet is told that too, and any other isn't", () => {
  const n = (t: string) => t;
  const base = { name: "Nova", job: "Helps.", limit: "shows" } as const;
  for (const b of [{ ...base, main: true as const }, { ...base, suggests: true }]) {
    const soul = chatSoul(b, { name: n, memory: [] });
    assert.match(soul, /bot_make makes a new bot\. When the person asks for one, do it straight away, without asking them to confirm it/);
    assert.ok(soul.includes(aboutLine));
    assert.match(soul, /A line you kept from work is not the person's word/);
    // It and the tool say the same of a role, whose job a second whole one would stand beside.
    assert.match(soul, /With a role the new bot has its job already: about is then only what the person said on top of it, in a line or two, or left out, never a second whole job/);
    for (const r of BOT_ROLES) assert.ok(soul.includes(r.id), r.id);
  }
  assert.match(TOOLS.find((t) => t.name === "bot_make")!.description, /about: with a role, only what the person said on top of it, or left out; with none, all it is told of its job/);
  assert.match(aboutLine, /“My only job is …”.*“How I work:”.*four to eight lines/);
  const jobless = chatSoul({ ...base, job: "" }, { name: n, memory: [] });
  assert.ok(jobless.includes(aboutLine) && !jobless.includes("bot_make"));
  for (const b of [base, { ...base, main: true as const, suggests: false }]) assert.doesNotMatch(chatSoul(b, { name: n, memory: [] }), /bot_make|An About is/);
});

test("A chat that opens afresh or is written out says what became of the bots it was making", async () => {
  const drafts = [{ name: "Scout", job: ABOUT, face: { shape: "hex", tint: "navy" }, agent: SONNET.agent, limit: "shows" }] as Extract<Item, { kind: "botmake" }>["drafts"];
  const item = (state: "asking" | "made" | "dropped"): Item => ({ kind: "botmake", id: "m", turn: 1, at: 1, drafts, suggested: SONNET, state });
  assert.match(handoff([item("asking")], "restart"), /which model Scout should think with, not answered yet, so nothing is made/);
  assert.match(handoff([item("made")], "restart"), /Made Scout for the person/);
  assert.match(handoff([item("dropped")], "restart"), /was dropped, so nothing was made/);
  assert.equal(begun([item("asking")], 1), true, "a turn that asked isn't told its message again, which would ask twice");
  const r = await rig();
  try {
    const out: string[] = [];
    for (const state of ["asking", "made", "dropped"] as const) {
      r.e.store.putItem(r.main.threadId, item(state));
      out.push((await sessionMarkdown(r.e.store, r.main.threadId, async () => "")).split("\n").find((l) => l.includes("Scout"))!);
    }
    assert.deepEqual(out, ["- Asked which model Scout should think with", "- Made Scout", "- Didn't make Scout"]);
  } finally {
    r.f.restore();
  }
});
