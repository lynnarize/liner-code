/*
  What counts as out of plan, for whom, and until when: two accounts of one tool run out apart, words of a balance count only where a
  provider refused for one, and the hour after which a limit with no time said is tried again runs from when it was said. Run with
  `node --test engine/test/bots-limit-rules.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bot, BotTask, ToolLimits } from "../../contracts/src/index.ts";
import { LIMIT_AGAIN_MS, limitPassed, samePlan } from "../../contracts/src/index.ts";
import { outOfCredit } from "../src/problems.ts";
import type { Provider, TurnSink } from "../src/providers/types.ts";
import { providers } from "../src/runtime.ts";
import { botsAtLine } from "../../ui/src/app/usage-words.ts";
import { boot, fake, info, makeBot, until } from "./bots-stand-in.ts";

test("Two accounts of one tool run out apart: work on your other account stays there while the bot is on its backup, and that account is a backup it can switch to", async () => {
  assert.deepEqual([samePlan("@claude:a", "@claude:b"), samePlan("@claude:a", "@claude.work:a"), samePlan("@codex.work:a", "@codex:a"), samePlan("@opencode.api-x:a", "@opencode.api-x:b"), samePlan("@claude:a", "@opencode.api-x:a")], [true, false, false, true, false]);
  const f = fake();
  try {
    const e = boot();
    const b = await makeBot(e);
    const all = [info("claude", ["claude-opus-5-5", "claude-haiku-5-5"]), info("claude.work", ["claude-opus-5-5"]), info("codex", ["gpt-6"])];
    e.runtime.providerInfo = all;
    const own = "@claude:claude-opus-5-5";
    const away = { ...e.store.bot(b.id), work: { agent: "@claude.work:claude-opus-5-5" }, onBackup: { model: "@codex:gpt-6", since: 1, why: "limit" } } as Bot;
    assert.deepEqual(e.bots.main.pickOf(away, {} as BotTask), { agent: "@claude.work:claude-opus-5-5" });
    assert.deepEqual(e.bots.main.pickOf({ ...away, work: { agent: "@claude:claude-haiku-5-5" } }, {} as BotTask), { agent: "@codex:gpt-6" }, "work on the plan that is out goes to the backup, as before");
    const limits: ToolLimits[] = [{ provider: "claude", label: "Claude Code", at: 1, windows: [{ label: "Weekly", kind: "weekly", usedPercent: 50 }] }];
    assert.equal(botsAtLine({ bots: [{ id: "a", name: "Pilot", agent: own, backup: "@claude.work:claude-opus-5-5" }] as Bot[], limits, providers: all }), "At 90% Pilot switches to its backup.");
  } finally {
    f.restore();
  }
});

test("A bot whose backup is its own model on another account keeps its level of effort there, and another plan's model starts at its own", async () => {
  const f = fake();
  try {
    const e = boot();
    const b = await makeBot(e);
    e.runtime.providerInfo = [info("claude", ["claude-opus-5-5"]), info("claude.work", ["claude-opus-5-5"]), info("codex", ["gpt-6"])];
    for (const [backup, effort] of [["@claude.work:claude-opus-5-5", "high"], ["@codex:gpt-6", undefined]] as const) {
      const { onBackup: _, ...rest } = e.store.bot(b.id);
      e.store.putBot({ ...rest, effort: "high", backup } as Bot);
      e.store.emit({ type: "limits", tools: [{ provider: "claude", label: "Claude Code", at: Date.now(), windows: [{ label: "Weekly", kind: "weekly", usedPercent: 95, resetsAt: Date.now() + 9e6 }] }] });
      const chat = e.store.thread(b.threadId);
      assert.deepEqual([chat.agent, chat.effort], [backup, effort]);
    }
  } finally {
    f.restore();
  }
});

test("Words of a balance or a quota say an endpoint is out of credit only where its API refused for that, never where they are a request of yours quoted back", () => {
  for (const [words, status] of [
    // Each as the tool said it for an endpoint out of credit: Claude Code, Codex, OpenCode; then Zen's empty balance, a 401.
    ["API Error: 402 Insufficient balance"],
    ["unexpected status 402 Payment Required: Insufficient balance, url: http://127.0.0.1/v1/responses"],
    ["Insufficient balance"],
    ["Insufficient balance. Manage your billing here.", 401],
    ['API Error: 401 {"type":"error","error":{"type":"CreditsError","message":"Insufficient balance."}}'],
    ["unexpected status 401 Unauthorized: Insufficient balance. Manage your billing here., url: https://x/v1/responses"],
    ["You exceeded your current quota, please check your plan and billing details."],
    ["You have exceeded your current quota."],
    ["Error: insufficient_quota"],
    ["Insufficient balance", 200],
    ['{"type":"error","error":{"type":"CreditsError","message":"No credits"}}'],
    ["API Error: 402 Add funds to keep going"],
    ["Add funds to keep going", 402],
  ] as [string, number?][]) assert.equal(outOfCredit(words, status), true, words);
  for (const [words, status] of [
    ['API Error: 400 messages.0: "why does my bank test say insufficient funds" is not valid'],
    ['unexpected status 422 Unprocessable Entity: {"input":"insufficient funds"}, url: http://x'],
    ['Invalid request: "assert insufficient funds is shown" is not valid'],
    ['"insufficient funds" is not a valid role'],
    ["Insufficient balance", 400],
    ['API Error: 400 {"error":"input: why API Error: 402 Insufficient balance"}'],
    ["API Error: 401 Invalid API key"],
    ["API Error: 403 insufficient permissions"],
    ["429 Too Many Requests"],
  ] as [string, number?][]) assert.equal(outOfCredit(words, status), false, words);
});

test("The status a tool gives with an error decides whether its words count: an endpoint's 400 is an error, and its 401 for an empty balance is a limit", async () => {
  const f = fake();
  const was = providers["opencode.api-deep"];
  let answer = (_s: TurnSink) => {};
  try {
    const e = boot();
    const b = await makeBot(e);
    // After the boot, which leaves only the endpoints in Settings.
    providers["opencode.api-deep"] = { id: "opencode.api-deep", detect: async () => info("opencode.api-deep", []), open: () => ({ close() {}, turn: async (_t, sink) => answer(sink) }) } as Provider;
    e.runtime.providerInfo = [info("opencode.api-deep", ["deep-1"])];
    e.store.putBot({ ...e.store.bot(b.id), agent: "@opencode.api-deep:deep-1" });
    e.store.patchThread(b.threadId, { agent: "@opencode.api-deep:deep-1" });
    const ask = async (words: string, status: number) => {
      answer = (sink) => sink.error(words, { status });
      const turns = e.store.thread(b.threadId).turns;
      await e.call("thread.send", { id: b.threadId, text: "hello" });
      await until(() => e.store.thread(b.threadId).turns > turns && !e.runtime.isRunning(b.threadId), "the turn");
      return e.store.thread(b.threadId).status;
    };
    assert.equal(await ask("Insufficient funds isn't a role I know", 400), "error");
    assert.equal(e.runtime.limitedTill("opencode.api-deep"), undefined);
    const before = Date.now();
    assert.equal(await ask("Your balance: insufficient funds", 401), "limited");
    const at = e.store.thread(b.threadId).limit?.at ?? 0;
    assert.ok(at >= before && at <= Date.now(), "and when it was said is kept with it");
  } finally {
    f.restore();
    if (was) providers["opencode.api-deep"] = was;
    else delete providers["opencode.api-deep"];
  }
});

test("An hour after a service's limit was said the bot tries again, though you read its chat meanwhile; a limit kept by an older Liner Code still counts from its last change", async () => {
  const f = fake();
  try {
    const e = boot();
    const b = await makeBot(e);
    const said = Date.now() - LIMIT_AGAIN_MS;
    const agent = "@opencode.api-deep:deep-1";
    const limited = (at?: number) => e.store.patchThread(b.threadId, { agent, status: "limited", limit: { message: "Insufficient balance", provider: "opencode.api-deep", ...(at ? { at } : {}) } });
    limited(said);
    // Opening it marks it read, which is a change of the thread.
    const chat = e.store.patchThread(b.threadId, { unread: false });
    assert.ok(Date.now() - chat.updatedAt < 60_000);
    assert.equal(limitPassed(chat, Date.now()), true);
    assert.equal(e.runtime.clearLimit(b.threadId), true);
    assert.equal(e.store.thread(b.threadId).status, "idle");
    limited(said + 60_000);
    assert.equal(e.runtime.clearLimit(b.threadId), false, "not before the hour");
    const old = limited();
    assert.deepEqual([limitPassed(old, old.updatedAt + LIMIT_AGAIN_MS - 1), limitPassed(old, old.updatedAt + LIMIT_AGAIN_MS)], [false, true]);
  } finally {
    f.restore();
  }
});

test("Work that ran out holds back what waits behind it for the hour after that was said, though you opened its session meanwhile, and what came back to the bot's chat isn't kept longer either", async () => {
  const f = fake();
  try {
    const e = boot();
    const b = await makeBot(e);
    const bots = e.bots as unknown as { outOfPlan(b: Bot, task: { threadId: string }, now?: number): boolean };
    // A tool with a plan that said no time, so only the hour frees it.
    const limited = (at?: number) => e.store.patchThread(b.threadId, { status: "limited", limit: { message: "Out.", provider: "claude", ...(at ? { at } : {}) } });
    const out = () => bots.outOfPlan(e.store.bot(b.id), { threadId: b.threadId });
    limited(Date.now() - LIMIT_AGAIN_MS - 1000);
    assert.equal(out(), true);
    limited(Date.now() - 60_000);
    assert.equal(out(), false);
    limited();
    assert.equal(out(), false, "one from an older Liner Code: its last change was now");
    limited(Date.now() - LIMIT_AGAIN_MS - 1000);
    e.store.putItem(b.threadId, { kind: "result", id: "r1", turn: 1, at: Date.now(), taskId: "t", title: "W", text: "Done.", files: { count: 0, added: 0, removed: 0 } } as unknown as Parameters<typeof e.store.putItem>[1]);
    assert.ok(Date.now() - e.store.thread(b.threadId).updatedAt < 60_000);
    e.bots.freeLimits();
    assert.notEqual(e.store.thread(b.threadId).status, "limited");
  } finally {
    f.restore();
  }
});
