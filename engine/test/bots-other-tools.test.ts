/*
  Bots on more than Claude Code and Codex: which tools may run one, what "stronger" means where a tool says no order, what is
  said of a limit where there is no plan, and the words the app has for all of it. Run with
  `node --test engine/test/bots-other-tools.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bot, BotPick, BotRoutine, ProviderId, ProviderInfo, ToolLimits, WakeRun } from "../../contracts/src/index.ts";
import { botRuns, checkPick, hasOrder, isEndpoint, limitKey, limitPassed, outWords, pickReady, planWord, runsBots, samePlan, sameTool, strongerThan, strongPick, toolWord, windowsOf } from "../../contracts/src/index.ts";
import { signedOut } from "../src/bot-main.ts";
import { planShares } from "../src/bot-plan-share.ts";
import { outOfCredit } from "../src/problems.ts";
import { botsAtLine } from "../../ui/src/app/usage-words.ts";
import { firstRunRow, needsSignIn, WAKE_ROWS, wakeRows, wakeTools, wakeWords, type WakeTool } from "../../ui/src/app/bots/first-run.ts";
import { strongerNote, strongerWords, whoLine } from "../../ui/src/app/bots/page-words.ts";
import { backWords, capWords, movedWords } from "../../ui/src/app/bots/safety-words.ts";
import { modelThere } from "../../ui/src/app/bots/settings/kit-words.ts";
import { lastWords } from "../../ui/src/app/bots/wake-words.ts";
import { boot, fake, info, makeBot, addProject, repo, until } from "./bots-stand-in.ts";

const tool = (id: string, label: string, models: Partial<ProviderInfo["models"][number]>[], more: Partial<ProviderInfo> = {}): ProviderInfo => ({ ...info(id as ProviderId, []), label, models: models.map((m) => ({ id: "x", label: String(m.id), description: "", ...m })), ...more });
const EFFORTS = [{ id: "low", label: "Low" }, { id: "high", label: "High" }] as ProviderInfo["models"][number]["efforts"];
const ALL = [
  tool("claude", "Claude Code", [{ id: "opus", price: { input: "$5", output: "$25" } }, { id: "haiku", price: { input: "$1", output: "$5" } }]),
  tool("codex", "Codex CLI", [{ id: "gpt-a" }, { id: "gpt-b" }]),
  tool("opencode", "OpenCode", [{ id: "opencode-go/kimi", price: { input: "$9", output: "$90" }, efforts: EFFORTS, defaultEffort: "low" }, { id: "opencode/free", price: { input: "$0", output: "$0" } }]),
  tool("opencode.api-deepseek", "DeepSeek", [{ id: "deep-1" }, { id: "deep-2" }], { endpoint: "api.deepseek.com" }),
  tool("hermes", "Hermes", [{ id: "kimi" }]),
];
const pick = (agent: string, effort?: string): BotPick => ({ agent: `@${agent}`, ...(effort ? { effort } : {}) });

test("A bot may run on Claude Code, Codex, OpenCode, Antigravity CLI, an account of one and an API endpoint of yours, never on another ACP agent or the Demo, nor on a copy that can't hold its chat", () => {
  for (const id of ["claude", "codex", "opencode", "claude.work", "opencode.work", "claude.api-deepseek", "codex.api-x", "opencode.api-x", "opencode.voucher", "antigravity", "antigravity.work"]) assert.equal(botRuns(id as ProviderId), true, id);
  for (const id of ["hermes", "cursor", "grok", "antigravity.api-x", "antigravityx", "demo", "acp.goose", "hermes.work", "opencodex", "claudex.y"]) assert.equal(botRuns(id as ProviderId), false, id);
  const old = { ...ALL[2], supports: { ...ALL[2].supports, bots: false as const } };
  assert.deepEqual([runsBots(ALL[2]), runsBots(old), pickReady(pick("opencode:opencode/free"), ALL), pickReady(pick("opencode:opencode/free"), [old]), pickReady(pick("hermes:kimi"), ALL)], [true, false, true, false, false]);
  assert.deepEqual(checkPick(pick("opencode:opencode-go/kimi", "high")), pick("opencode:opencode-go/kimi", "high"));
  assert.throws(() => checkPick(pick("hermes:kimi")), /Claude Code, Codex, OpenCode, Antigravity CLI, Liner Code Cli or an API endpoint of yours/);
});

test("Which of OpenCode's or an endpoint's models is the stronger is never guessed, not by price either: only one model's own effort levels compare", () => {
  assert.equal(strongerThan(pick("opencode:opencode-go/kimi"), pick("opencode:opencode/free"), ALL), undefined, "dearer, and first in the list");
  assert.equal(strongerThan(pick("opencode.api-deepseek:deep-1"), pick("opencode.api-deepseek:deep-2"), ALL), undefined);
  assert.equal(strongerThan(pick("claude:opus"), pick("opencode.api-deepseek:deep-1"), ALL), undefined, "an endpoint of yours isn't Claude Code");
  assert.equal(strongerThan(pick("opencode:opencode-go/kimi", "high"), pick("opencode:opencode-go/kimi"), ALL), true);
  assert.equal(strongerThan(pick("claude:opus"), pick("claude:haiku"), ALL), true, "as before where the tool says");
  for (const agent of ["@opencode:opencode/free", "@opencode.api-deepseek:deep-2"]) {
    assert.equal(strongPick({ agent }, {}, ALL), undefined, "nothing is asked for by itself");
    assert.deepEqual(strongPick({ agent, strong: pick("claude:opus") }, {}, ALL), pick("claude:opus"), "what you picked for tricky jobs is, and is asked about");
  }
  assert.deepEqual([hasOrder(pick("claude:opus")), hasOrder(pick("opencode:a/b")), hasOrder(pick("opencode.api-x:m"))], [true, false, false]);
});

test("A bot that asks for a stronger model where none is known to be one hears that its work runs on its usual model", async () => {
  const f = fake();
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    e.runtime.providerInfo = [info("claude", ["claude-opus-5-5"])];
    const r = await e.bots.call(bot.threadId, "bot_work", { id: "chart", project: p.id, title: "Fix the chart", brief: "Fix the tide chart please.", stronger: true });
    assert.match(String((r.content[0] as { text: string }).text), /No stronger model than your usual one is known here, so it runs on that one/);
    await until(() => e.store.botTasks[0]?.state === "done", "its work");
  } finally {
    f.restore();
  }
});

test("A bot that names a model that isn't there is told those of its own tool first, with the tool where two have one of the name, and not hundreds", async () => {
  const f = fake();
  try {
    const e = boot();
    const bot = await e.call<Bot>("bots.create", { main: true, face: { shape: "round", tint: "teal" }, agent: "@claude:claude-opus-5-5" });
    e.runtime.providerInfo = [ALL[0], tool("opencode", "OpenCode", [...Array(60)].map((_, i) => ({ id: `r/m${i}`, label: `M${i}` })).concat({ id: "anthropic/opus", label: "opus" })), ALL[4]];
    e.store.putBot({ ...e.store.bot(bot.id), agent: "@opencode:r/m1" });
    // Asked in a turn the person's words began, as only then it makes one (bots-make.test.ts).
    e.runtime.personSpoke = () => true;
    const ask = async (model: string) => String(((await e.bots.call(bot.threadId, "bot_make", { bots: [{ name: "Rev", about: "Reviews.", model }] })).content[0] as { text: string }).text);
    const last = () => e.store.timeline(bot.threadId).flatMap((x) => (x.kind === "botmake" ? [x] : [])).at(-1);
    const said = await ask("nothing-like-it");
    assert.match(said, /name one of: M0, M1, /);
    assert.match(said, /and \d+ more/);
    assert.equal(said.match(/\bM\d+/g)?.length, 40);
    assert.doesNotMatch(said, /kimi/, "nothing of a tool no bot runs on");
    await ask("opus (Claude Code)");
    assert.equal(last()?.suggested.agent, "@claude:opus");
    await ask("opus");
    assert.equal(last()?.suggested.agent, "@opencode:anthropic/opus", "its own tool's, where only the name is said");
  } finally {
    f.restore();
  }
});

test("Each tool is called by its own name, yours for an endpoint, and a plan is named only where there is one", () => {
  assert.deepEqual(["claude:a", "codex:a", "opencode:a/b", "opencode.api-deepseek:a"].map((a) => toolWord({ agent: `@${a}` }, ALL)), ["Claude Code", "Codex", "OpenCode", "DeepSeek"]);
  assert.equal(toolWord({ agent: "@opencode.api-gone:a" }, ALL), "gone", "one that was removed, by the name it was kept under");
  assert.deepEqual(["claude:a", "codex:a", "opencode:opencode-go/a", "opencode:openrouter/a", "opencode.api-x:a", "opencode:default"].map((a) => planWord(`@${a}`)), ["Claude plan", "ChatGPT plan", "Go plan", undefined, undefined, undefined]);
  assert.equal(planWord("@opencode.voucher:x", "Promo"), "Promo plan", "an endpoint for a plan has the name its reading gives it");
  assert.deepEqual([outWords("@claude:a"), outWords("@opencode.api-x:a"), outWords()], ["out of plan", "at its model's limit", "out of plan"]);
  assert.equal(whoLine({ agent: "@opencode.api-deepseek:deep-1" }, ALL), "DeepSeek");
  assert.equal(isEndpoint("opencode.work"), false);
});

test("What runs out together: a tool's models, but on OpenCode only those of one provider, and OpenCode Go's windows hold back Go's models alone", () => {
  assert.deepEqual(["claude:a", "claude.work:a", "opencode.api-x:a", "opencode:opencode-go/a", "opencode:openrouter/z/b", "opencode:default", "opencode.api-x:a/b"].map((a) => limitKey(`@${a}`)), ["claude", "claude.work", "opencode.api-x", "opencode:opencode-go", "opencode:openrouter", "opencode", "opencode.api-x"]);
  assert.deepEqual([samePlan("@opencode:opencode-go/a", "@opencode:opencode-go/b"), samePlan("@opencode:opencode-go/a", "@opencode:opencode/a"), samePlan("@claude:a", "@claude:b"), sameTool("@claude:a", "@opencode.api-x:a")], [true, false, true, false]);
  const go: ToolLimits = { provider: "opencode", label: "OpenCode", plan: "Go", at: 1, models: "opencode-go", windows: [{ label: "Weekly", kind: "weekly", usedPercent: 95 }] };
  assert.equal(windowsOf(go, "@opencode:opencode-go/a").length, 1);
  assert.equal(windowsOf(go, "@opencode:openrouter/a").length, 0);
  const bots = [{ id: "a", name: "Pilot", agent: "@opencode:opencode-go/a", backup: "@opencode:opencode/free" }, { id: "b", name: "Keel", agent: "@opencode:openrouter/a" }] as Bot[];
  assert.equal(botsAtLine({ bots, limits: [go], providers: ALL }), "At 90% Pilot switches to its backup.", "one on another of OpenCode's providers has room, and Keel has no plan to speak of");
  const e = boot();
  const now = Date.now();
  const use = (model: string) => e.store.logUsage({ at: now - 1000, threadId: "t", projectId: "p", agent: "", provider: "opencode", model, inputTokens: 1000, outputTokens: 1000, cacheReadTokens: 0, costUsd: 0, seconds: 1 });
  use("opencode-go/a");
  use("openrouter/a");
  assert.equal(planShares(e.store, bots[0], go, now)?.plan, "Go plan");
  assert.equal(planShares(e.store, bots[1], go, now), null, "no plan of its own to share out");
});

test("A limit whose end nobody said counts as passed an hour on, with a plan as without one, and never where a time was said", () => {
  const at = Date.now();
  const t = (agent: string, until?: number) => ({ agent, updatedAt: at - 3_600_000, limit: until ? { until } : {} });
  for (const agent of ["@opencode.api-x:a", "@claude:a", "@codex:gpt-6"]) assert.deepEqual([limitPassed(t(agent), at), limitPassed(t(agent), at - 1), limitPassed(t(agent, at + 9), at)], [true, false, false], agent);
  for (const words of ["API Error: 402 Insufficient balance", "unexpected status 402 Payment Required: x", "You exceeded your current quota, please check"]) assert.equal(outOfCredit(words), true, words);
  for (const words of ["429 Too Many Requests", "Invalid API key", "Service overloaded"]) assert.equal(outOfCredit(words), false, words);
});

test("A routine for when a plan's week starts again is refused on a model with no plan, and a bot there says what it waits for without naming one", async () => {
  const f = fake();
  try {
    const e = boot();
    const bot = await makeBot(e);
    e.store.putBot({ ...e.store.bot(bot.id), agent: "@opencode.api-deepseek:deep-1" });
    await assert.rejects(async () => e.call("bots.addRoutine", { botId: bot.id, title: "Big one", what: "Do the big job.", when: { kind: "reset" } }), /has no plan that starts a new week/);
    const r = { id: "r", on: true, title: "x", when: { kind: "every", minutes: 60 }, waiting: { until: Date.now() + 60_000, tries: 1, since: 1 } } as unknown as BotRoutine;
    const run = (note: string) => [{ id: "w", routineId: "r", state: "waiting", dueAt: 1, note }] as unknown as WakeRun[];
    assert.match(lastWords(r, run("Waits for DeepSeek's limit to pass.")).text, /^Waits for its model until/);
    assert.match(lastWords(r, run("Waits for Claude Code's usage to reset.")).text, /^Waits for your plan until/);
  } finally {
    f.restore();
  }
});

test("A bot that thinks with OpenCode, Antigravity CLI or an endpoint isn't moved to, or made on, a server, which has none of them, and is told which model would do", async () => {
  const f = fake();
  try {
    const e = boot();
    const bot = await makeBot(e);
    for (const [agent, name] of [["@opencode:zen/a", "OpenCode"], ["@antigravity:gemini-4-neon", "Antigravity CLI"], ["@opencode.api-deepseek:deep-1", "deepseek"]]) {
      e.store.putBot({ ...e.store.bot(bot.id), agent });
      const p = await e.bots.move.plan({ botId: bot.id, server: true });
      assert.equal(p.can, false);
      assert.match(p.why ?? "", new RegExp(`thinks with ${name}, and a server has only Claude Code, Codex, OpenCode Go and the API endpoints in Settings`));
      assert.equal((await e.bots.move.plan({ botId: bot.id })).why?.includes("thinks with"), undefined, "to another place it may");
    }
    assert.match(modelThere("opencode:a/b", "harbor", undefined)!.words, /This sign-in of OpenCode is set up only on this computer/);
    assert.equal(modelThere("opencode.api-x:a", "harbor", undefined, { labels: [] })!.stops, true, "nor an endpoint that isn't in Settings");
  } finally {
    f.restore();
  }
});

test("A tool that doesn't say it is signed in is ready, and an endpoint's own key isn't a maker's", () => {
  assert.equal(signedOut(ALL[2]), false);
  const out = { ...ALL[3], signedIn: false };
  assert.equal(signedOut(out, new Map([["anthropic", "k"]])), true, "Anthropic's key doesn't open someone else's endpoint");
  assert.equal(needsSignIn(out, ["anthropic"]), true);
  assert.equal(signedOut({ ...ALL[0], signedIn: false }, new Map([["anthropic", "k"]])), false);
});

test("The first page lists every tool a bot could think with, endpoints by their address, folds a long list after four, and with nothing there names what would do", () => {
  const { here } = wakeTools(ALL, []);
  assert.deepEqual(here.map((t) => [t.label, t.state, t.note]), [["Claude Code", "ready", undefined], ["Codex CLI", "ready", undefined], ["OpenCode", "ready", undefined], ["DeepSeek", "ready", "api.deepseek.com"]]);
  assert.equal(here.at(-1)?.model, "opencode.api-deepseek:deep-1");
  const many = [...Array(7)].map((_, i) => ({ id: `t${i}` })) as WakeTool[];
  assert.deepEqual([wakeRows(many, "t0", false).rows.length, wakeRows(many, "t0", false).more], [WAKE_ROWS, 3]);
  assert.deepEqual(wakeRows(many, "t6", false).rows.map((t) => t.id), ["t0", "t1", "t2", "t3", "t6"], "the one picked never folds away");
  assert.equal(wakeRows(many, "t0", true).more, 0);
  assert.equal(wakeRows(many.slice(0, 5), "t0", false).more, 0, "a fold for one row would save nothing");
  const none = wakeTools([{ ...ALL[0], available: false }, { ...ALL[2], available: false }, { ...ALL[3], available: false }], []);
  assert.deepEqual(none.missing.map((t) => t.label), ["Claude Code", "OpenCode"], "an endpoint isn't something to install");
  // On Windows without Node there is nothing to press for one, so the row says what it needs first.
  const bare = wakeTools([{ ...ALL[0], available: false, detail: "Claude Code isn't installed. It needs Node.js first, from nodejs.org." }, { ...ALL[2], available: false, install: "npm install -g opencode-ai", detail: "OpenCode isn't installed." }], []);
  assert.deepEqual(bare.missing.map((t) => t.why), ["Claude Code isn't installed. It needs Node.js first, from nodejs.org.", undefined], "a row with no Install doesn't say why");
  assert.match(wakeWords(none, "this Mac").line, /through Claude Code, Codex, OpenCode, Antigravity CLI, Liner Code Cli or an API endpoint of yours, and none is ready on this Mac/);
  const old = { ...ALL[2], supports: { ...ALL[2].supports, bots: false as const } };
  assert.equal(wakeTools([old], []).here.length, 0);
  assert.equal(firstRunRow({ bots: [], providers: [ALL[2]], keys: [] })?.line, "Pick a model to wake it.");
});

test("Settings and a bot's card say whose list tells which model is stronger, and that OpenCode's and endpoints' don't", () => {
  assert.deepEqual(strongerWords(ALL.slice(0, 2)), { note: "Stronger goes by Claude Code’s and Codex’s own list of models.", none: "Its strongest" });
  assert.match(strongerWords(ALL).note, /OpenCode and your API endpoints don’t say which model is stronger, so a bot there asks only for one you pick/);
  assert.deepEqual(strongerWords([ALL[2]]), { note: "OpenCode doesn’t say which model is stronger, so a bot there asks only for one you pick.", none: "None picked" });
  assert.match(strongerNote(pick("claude:opus")), /Claude Code’s own list/);
  assert.doesNotMatch(strongerNote(pick("opencode:a/b")), /list/);
});

test("A move to the backup from a model with no plan names its tool and its limit, never a plan or a reset", () => {
  assert.equal(movedWords({ from: "opencode.api-deepseek:deep-1", to: "claude:opus", why: "limit" }, ALL), "DeepSeek is at its limit · now on");
  assert.equal(movedWords({ from: "claude:opus", to: "opencode.api-deepseek:deep-1", why: "limit", back: true }, ALL), "Tries DeepSeek again · back on");
  assert.equal(movedWords({ from: "opencode:opencode-go/a", to: "claude:opus", why: "limit" }, ALL), "Go plan is used up · now on");
  assert.equal(backWords({}, Date.now(), "@opencode.api-deepseek:deep-1"), "Tries its own model again within the hour");
  assert.equal(capWords("@opencode.api-deepseek:deep-1"), "reached its tokens for the week");
  assert.equal(capWords("@claude:opus"), "reached its part of your plan");
});
