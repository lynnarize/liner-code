/*
  A bot's backup model (bot-backup.ts): at the line kept for the person, or when its tool says it is out, its chat and new work go
  on with a model on another plan, said once in its chat, and come back at the reset. Never in the middle of a turn, never with
  more access, never on an error such as a lost sign-in, never to a tool that isn't ready, and with none it waits as it always did.
  Claude Code and Codex are both faked. Run with `node --test engine/test/bots-backup.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bot, LimitWindow, ToolLimits } from "../../contracts/src/index.ts";
import type { OpenOptions, Provider, TurnSink } from "../src/providers/types.ts";
import { providers } from "../src/runtime.ts";
import { addProject, Gates, info, repo, tick, until, type Work } from "./bots-stand-in.ts";
import { addRoutine, HOUR, rig, runsOf, WEDNESDAY } from "./bots-wakes-rig.ts";

const OPUS = "@claude:claude-opus-5-5";
const GPT = "@codex:gpt-6";
const plan = (provider: "claude" | "codex", usedPercent: number, resetsAt?: number): ToolLimits => ({ provider, label: provider === "claude" ? "Claude Code" : "Codex", at: Date.now(), windows: [{ label: "Weekly", kind: "weekly", usedPercent, ...(resetsAt ? { resetsAt } : {}) } as LimitWindow] });

/** The rig with Codex faked beside Claude Code, and the plans in the test's hands. */
async function two(work: Work = (_t, sink) => sink.text("OK.")) {
  const r = await rig(work);
  const codex: { text: string; o: OpenOptions }[] = [];
  const was = providers.codex;
  providers.codex = { id: "codex", detect: async () => info("codex", ["gpt-6"]), open: (o) => ({ close() {}, turn: async (text, sink, signal) => (codex.push({ text, o }), sink.session("cx"), await r.f.work(text, sink, signal, o.cwd, o)) }) } as Provider;
  r.e.runtime.providerInfo = [info("claude", ["claude-opus-5-5"]), info("codex", ["gpt-6"])];
  r.e.bots.backup.now = () => r.clock.now;
  const say = (...tools: ToolLimits[]) => r.e.store.emit({ type: "limits", tools });
  const bot = () => r.e.store.bot(r.bot.id);
  const chat = () => r.e.store.thread(r.bot.threadId);
  const rows = () => r.e.store.timeline(r.bot.threadId).flatMap((x) => (x.kind === "botbackup" ? [x] : []));
  return { ...r, codex, say, now: bot, chat, rows, done: () => (r.f.restore(), (providers.codex = was)) };
}
const backup = (r: { e: { call: <T>(m: string, p: unknown) => Promise<T> }; bot: Bot }, to: string | null) => r.e.call<Bot>("bots.backup", { id: r.bot.id, to });

test("With no backup, a plan at the line changes nothing of the bot, and its routine waits for the reset as it always did", async () => {
  const r = await two();
  try {
    r.e.bots.wakes.readPlan = async () => plan("claude", 93, r.clock.now + HOUR);
    r.say(plan("claude", 93, WEDNESDAY + HOUR));
    assert.equal(r.now().onBackup, undefined);
    const rt = await addRoutine(r.e, r.bot.id);
    await r.e.call("bots.runRoutine", { id: rt.id });
    assert.equal(runsOf(r.e, rt.id)[0].state, "waiting");
    assert.equal(r.chat().agent, OPUS);
  } finally {
    r.done();
  }
});

test("At the line the bot goes on with its backup, says so once, hands the conversation over, keeps its access, and comes back at the reset", async () => {
  const r = await two();
  try {
    await r.e.call("thread.send", { id: r.bot.threadId, text: "Remember the header is blue." });
    await until(() => r.f.texts.length === 1 && !r.e.runtime.isRunning(r.bot.threadId), "a first turn");
    r.e.store.patchThread(r.bot.threadId, { providerSession: "claude:s1" });
    await backup(r, GPT);
    const reset = WEDNESDAY + 48 * HOUR;
    r.say(plan("claude", 89, reset), plan("codex", 40));
    assert.equal(r.now().onBackup, undefined, "89% is under the line");
    r.say(plan("claude", 90, reset), plan("codex", 40));
    r.say(plan("claude", 91, reset), plan("codex", 40));
    assert.deepEqual([r.now().onBackup?.model, r.now().onBackup?.why, r.now().onBackup?.until], [GPT, "plan", reset]);
    assert.equal(r.now().agent, OPUS, "its own model stays its own");
    assert.equal(r.rows().length, 1, "said once");
    assert.equal(r.chat().access, "read");
    await r.e.call("thread.send", { id: r.bot.threadId, text: "What colour is it?" });
    await until(() => r.codex.length === 1 && !r.e.runtime.isRunning(r.bot.threadId), "Codex to answer");
    assert.equal(r.codex[0].o.access, "read", "never more than its own chat had");
    assert.match(r.codex[0].text, /the header is blue/, "with the conversation so far");
    assert.match(r.codex[0].text, /your Claude plan|Claude plan is at 90%/);
    // Not before the reset, whatever is read meanwhile of the same full window.
    r.clock.now = reset - HOUR;
    r.say(plan("claude", 95, reset), plan("codex", 60));
    assert.ok(r.now().onBackup);
    r.clock.now = reset + 1000;
    r.e.bots.backup.lookAll();
    assert.equal(r.now().onBackup, undefined);
    assert.equal(r.chat().agent, OPUS);
    assert.equal(r.rows().at(-1)?.back, true);
  } finally {
    r.done();
  }
});

test("New work starts on the backup at the bot's own level, and a session at work stays with the tool it started on", async () => {
  const gates = new Gates();
  const r = await two(async (t, sink, signal) => (/Tidy/.test(t) ? await gates.wait(signal) : undefined, sink.text("OK.")));
  try {
    const p = await addProject(r.e, await repo());
    await backup(r, GPT);
    const start = (id: string) => r.e.bots.call(r.bot.threadId, "bot_work", { id, title: id, brief: "Tidy the folder, please.", project: p.id });
    await start("one");
    await until(() => r.f.texts.length === 1, "the first work's turn");
    r.say(plan("claude", 92, WEDNESDAY + HOUR), plan("codex", 10));
    assert.ok(r.now().onBackup, "its chat is free, so it moves");
    const first = r.e.store.botTasks[0];
    assert.equal(r.e.store.thread(first.threadId!).agent, OPUS);
    assert.ok(r.e.runtime.isRunning(first.threadId!), "its turn goes on");
    gates.open();
    gates.open();
    await start("two");
    await until(() => r.e.store.botTasks[1]?.state === "done", "the second work");
    const second = r.e.store.thread(r.e.store.botTasks[1].threadId!);
    assert.equal(second.agent, GPT);
    assert.equal(second.access, r.e.store.thread(first.threadId!).access, "the same level on both tools");
  } finally {
    r.done();
  }
});

test("The bot never moves in the middle of a turn: at the line while it answers, it moves once that answer is done", async () => {
  const gates = new Gates();
  const r = await two(async (_t, sink, signal) => (await gates.wait(signal), sink.text("OK.")));
  try {
    await backup(r, GPT);
    void r.e.call("thread.send", { id: r.bot.threadId, text: "Hello" });
    await until(() => r.f.texts.length === 1, "its turn");
    r.say(plan("claude", 95, WEDNESDAY + HOUR), plan("codex", 10));
    assert.equal(r.now().onBackup, undefined);
    gates.open();
    await until(() => !r.e.runtime.isRunning(r.bot.threadId), "the answer");
    assert.ok(r.now().onBackup);
    assert.equal(r.e.store.timeline(r.bot.threadId).findLast((x) => x.kind === "turn")?.kind === "turn" && r.f.texts.length, 1);
  } finally {
    r.done();
  }
});

test("When its tool answers that it is out, the bot goes on with its backup and finishes what the person asked", async () => {
  const r = await two((_t, sink, _s, _c, o) => {
    if (r.codex.some((x) => x.o === o)) return sink.text("Here it is.");
    sink.limited("You've hit your limit", Date.now() + HOUR);
  });
  try {
    r.clock.now = Date.now();
    await backup(r, GPT);
    r.e.store.setSettings({ onLimit: "carry" });
    await r.e.call("thread.send", { id: r.bot.threadId, text: "Look at the plan" });
    await until(() => r.codex.length === 1 && !r.e.runtime.isRunning(r.bot.threadId), "the backup to go on");
    assert.equal(r.now().onBackup?.why, "limit");
    assert.equal(r.chat().agent, GPT);
    assert.equal(r.chat().model, undefined, "the session's own Carry on leaves a bot with a backup to it");
    assert.equal(r.chat().status, "done");
  } finally {
    r.done();
  }
});

test("A lost sign-in or any other error moves nothing, and nor does a backup that isn't signed in or is at its own line", async () => {
  const r = await two((_t, sink) => sink.error("Not logged in. Run claude login."));
  try {
    await backup(r, GPT);
    await r.e.call("thread.send", { id: r.bot.threadId, text: "Hello" });
    await until(() => r.chat().status === "error", "the error");
    await tick(20);
    assert.equal(r.now().onBackup, undefined, "a sign-in asks the person");
    r.e.runtime.providerInfo = [info("claude", ["claude-opus-5-5"]), { ...info("codex", ["gpt-6"]), signedIn: false }];
    r.say(plan("claude", 95, WEDNESDAY + HOUR), plan("codex", 10));
    assert.equal(r.now().onBackup, undefined);
    r.e.runtime.providerInfo = [info("claude", ["claude-opus-5-5"]), info("codex", ["gpt-6"])];
    r.say(plan("claude", 95, WEDNESDAY + HOUR), plan("codex", 96, WEDNESDAY + HOUR));
    assert.equal(r.now().onBackup, undefined, "both at the line: it waits as with none");
    r.say(plan("claude", 95, WEDNESDAY + HOUR), plan("codex", 10));
    assert.ok(r.now().onBackup);
  } finally {
    r.done();
  }
});

test("Switch back now holds until the reset, the default in Settings is every bot's, and None on a bot stands over it", async () => {
  const r = await two();
  try {
    await r.e.call("settings.save", { botBackup: GPT });
    const full = () => r.say(plan("claude", 95, WEDNESDAY + HOUR), plan("codex", 10));
    full();
    assert.ok(r.now().onBackup, "the default is used by a bot with none of its own");
    await r.e.call("bots.backup", { id: r.bot.id, back: true });
    full();
    assert.equal(r.now().onBackup, undefined, "the person's press isn't undone by the next reading");
    r.clock.now = WEDNESDAY + HOUR + 1;
    r.say(plan("claude", 95, WEDNESDAY + 3 * HOUR), plan("codex", 10));
    assert.ok(r.now().onBackup, "a new window counts afresh");
    await backup(r, "none");
    assert.equal(r.now().onBackup, undefined);
    assert.equal(r.chat().agent, OPUS);
    r.say(plan("claude", 96, WEDNESDAY + 3 * HOUR), plan("codex", 10));
    assert.equal(r.now().onBackup, undefined);
    await assert.rejects(backup(r, "@hermes:kimi-k3"), /A backup is a model of Claude Code, Codex, OpenCode or an API endpoint/);
    await assert.rejects(r.e.call("settings.save", { botBackup: "@demo:x" }), /A backup is a model/);
  } finally {
    r.done();
  }
});

test("A routine at the line goes on with the backup rather than wait, and one that waited is due as the bot moves", async () => {
  const r = await two();
  try {
    r.e.bots.wakes.readPlan = async (p) => (p === "claude" ? plan("claude", 94, r.clock.now + HOUR) : plan("codex", 5));
    const rt = await addRoutine(r.e, r.bot.id);
    await r.e.call("bots.runRoutine", { id: rt.id });
    assert.equal(runsOf(r.e, rt.id)[0].state, "waiting");
    r.say(plan("claude", 94, r.clock.now + HOUR), plan("codex", 5));
    await backup(r, GPT);
    await until(() => runsOf(r.e, rt.id)[0].state === "posted", "the run that waited");
    assert.equal(r.codex.length, 1);
    assert.equal(r.f.texts.length, 0, "nothing more of the plan kept for the person");
  } finally {
    r.done();
  }
});

test("Readings that waver round the line don't move the bot back and forth: before its reset only a new window, or a plan well under the line, does", async () => {
  const r = await two();
  try {
    await backup(r, GPT);
    const reset = WEDNESDAY + 48 * HOUR;
    const read = (n: number, at = reset) => ((r.clock.now += 60_000), r.say({ ...plan("claude", n, at), at: r.clock.now }));
    for (const n of [90, 89.6, 90, 89.6, 90, 89.6]) read(n);
    assert.ok(r.now().onBackup);
    assert.equal(r.rows().length, 1, "one line, once");
    read(3, reset + 7 * 24 * HOUR);
    assert.equal(r.now().onBackup, undefined, "a new window began early");
    read(92, reset + 7 * 24 * HOUR);
    assert.ok(r.now().onBackup);
    read(40, reset + 7 * 24 * HOUR);
    assert.equal(r.now().onBackup, undefined, "a bigger plan has plenty of room");
  } finally {
    r.done();
  }
});

test("A plan read just before a routine's run, which moves the bot as it comes in, doesn't leave that run waiting for the old plan", async () => {
  const r = await two();
  try {
    await backup(r, GPT);
    // As the app's own reading does: every tool's plan goes out as an event before the read is answered.
    r.e.bots.wakes.readPlan = async (p) => (r.say(plan("claude", 94, r.clock.now + HOUR), plan("codex", 5)), p === "claude" ? plan("claude", 94, r.clock.now + HOUR) : plan("codex", 5));
    const rt = await addRoutine(r.e, r.bot.id);
    await r.e.call("bots.runRoutine", { id: rt.id });
    await until(() => runsOf(r.e, rt.id)[0]?.state === "posted", "the run on the backup");
    assert.equal(r.codex.length, 1);
  } finally {
    r.done();
  }
});

test("The picker offers models on another plan first, and says that one on the same plan runs out together", async () => {
  const r = await two();
  try {
    r.e.runtime.providerInfo = [info("claude", ["claude-opus-5-5", "claude-haiku-5-5"]), info("codex", ["gpt-6"]), info("opencode", ["opencode-go/kimi-k3"]), info("hermes", ["kimi-k3"])];
    r.say(plan("codex", 40));
    const c = await r.e.call<{ model: string; other: boolean; note: string }[]>("bots.backups", { id: r.bot.id });
    assert.deepEqual(c.map((x) => [x.model, x.other]), [[GPT, true], ["@opencode:opencode-go/kimi-k3", true], ["@claude:claude-haiku-5-5", false]], "and nothing of a tool a bot can't run on");
    assert.match(c[0].note, /ChatGPT plan, 40% used/);
    assert.match(c[2].note, /Runs out together with claude-opus-5-5/);
  } finally {
    r.done();
  }
});

/* OpenCode, whose models each run on a provider of its own, and API endpoints, which have no plan. */

const GO = "@opencode:opencode-go/glm-5";
const ZEN = "@opencode:opencode/glm-free";
/** A bot on `own`, with OpenCode and an endpoint faked beside Claude Code: `answer` says how each model's turn goes. */
async function many(own: string, answer: (model: string, sink: TurnSink) => void) {
  const r = await two();
  const was = { opencode: providers.opencode, end: providers["claude.api-deep"] };
  const asked: string[] = [];
  const fakeOf = (id: "opencode" | "claude.api-deep") => ({ id, detect: async () => info(id, []), open: (o) => ({ close() {}, turn: async (_t, sink) => (asked.push(`${id}:${o.model}`), sink.session("s"), answer(o.model, sink)) }) }) as Provider;
  providers.opencode = fakeOf("opencode");
  providers["claude.api-deep"] = fakeOf("claude.api-deep");
  r.e.runtime.providerInfo = [info("claude", ["claude-opus-5-5"]), info("codex", ["gpt-6"]), info("opencode", ["opencode-go/glm-5", "opencode-go/kimi-k3", "opencode/glm-free"]), { ...info("claude.api-deep", ["deep-1"]), label: "Deep" }];
  r.e.store.putBot({ ...r.now(), agent: own });
  r.e.store.patchThread(r.bot.threadId, { agent: own });
  const say = async (text: string) => {
    await r.e.call("thread.send", { id: r.bot.threadId, text });
    await until(() => asked.length > 0 && !r.e.runtime.isRunning(r.bot.threadId), "the turn");
    await tick(60);
  };
  return { ...r, asked, ask: say, done: () => (r.done(), (providers.opencode = was.opencode), was.end ? (providers["claude.api-deep"] = was.end) : delete providers["claude.api-deep"]) };
}

test("Go running out moves the bot to a backup OpenCode runs on another provider, and never to another of Go's own models", async () => {
  const until0 = Date.now() + 2 * HOUR;
  const answer = (model: string, sink: TurnSink) => (model.startsWith("opencode-go/") ? sink.limited("OpenCode Go 5 hour usage limit reached.", until0) : sink.text("Here."));
  const r = await many(GO, answer);
  try {
    r.e.bots.backup.now = () => Date.now();
    await backup(r, ZEN);
    await r.ask("hello");
    await until(() => r.asked.length === 2 && !r.e.runtime.isRunning(r.bot.threadId), "the backup to answer");
    assert.deepEqual(r.asked, ["opencode:opencode-go/glm-5", "opencode:opencode/glm-free"]);
    assert.deepEqual([r.now().onBackup?.model, r.now().onBackup?.why, r.now().onBackup?.until], [ZEN, "limit", until0]);
    assert.equal(r.e.runtime.limitedTill("opencode:opencode-go"), until0);
    assert.equal(r.e.runtime.limitedTill("opencode:opencode"), undefined, "what OpenCode runs on another provider isn't out");
    const c = await r.e.call<{ model: string; other: boolean }[]>("bots.backups", { id: r.bot.id });
    assert.deepEqual(c.filter((x) => x.model.startsWith("@opencode")).map((x) => [x.model, x.other]), [[ZEN, true], ["@opencode:opencode-go/kimi-k3", false]]);
  } finally {
    r.done();
  }
  const same = await many(GO, answer);
  try {
    same.e.bots.backup.now = () => Date.now();
    await backup(same, "@opencode:opencode-go/kimi-k3");
    await same.ask("hello");
    assert.equal(same.now().onBackup, undefined, "it ran out with it");
    assert.deepEqual(same.asked, ["opencode:opencode-go/glm-5"]);
  } finally {
    same.done();
  }
});

test("A session of the person's own isn't offered OpenCode Go's models to carry on with while Go is out, and still is OpenCode's others", async () => {
  const r = await many(GO, (_m, sink) => sink.limited("Out.", Date.now() + HOUR));
  try {
    await r.ask("hello");
    r.e.runtime.providerInfo = [info("claude", ["claude-opus-5-5"]), info("opencode", ["opencode-go/kimi-k3"])];
    assert.equal(r.e.runtime.fallbackFor("claude", "claude-opus-5-5"), undefined);
    r.e.runtime.providerInfo = [info("claude", ["claude-opus-5-5"]), info("opencode", ["opencode-go/kimi-k3", "opencode/kimi-k3"])];
    assert.equal(r.e.runtime.fallbackFor("claude", "claude-opus-5-5"), "opencode:opencode/kimi-k3");
  } finally {
    r.done();
  }
});

test("Where the model's maker is only busy the bot stays on its own model and its chat says so, as nothing of the person's ran out", async () => {
  const r = await many(GO, (model, sink) => (model.startsWith("opencode-go/") ? sink.error("Upstream request failed", { why: "overloaded" }) : sink.text("Here.")));
  try {
    await backup(r, ZEN);
    await r.ask("hello");
    assert.equal(r.now().onBackup, undefined);
    assert.equal(r.chat().status, "error");
    assert.equal(r.e.runtime.limitedTill("opencode:opencode-go"), undefined);
  } finally {
    r.done();
  }
});

test("An API endpoint out of credit moves its bot to the backup in words that name no plan, and an hour on the bot tries its own model again", async () => {
  let out = true;
  const own = "@claude.api-deep:deep-1";
  const r = await many(own, (model, sink) => (model === "deep-1" && out ? sink.error("API Error: 402 Insufficient balance") : sink.text("Here.")));
  try {
    r.e.bots.backup.now = () => Date.now();
    await backup(r, GO);
    await r.ask("hello");
    await until(() => r.asked.length === 2 && !r.e.runtime.isRunning(r.bot.threadId), "the backup to answer");
    assert.equal(r.now().onBackup?.model, GO);
    const told = r.e.bots.backup.noteFor(r.bot.threadId);
    assert.equal(told, undefined, "the backup's turn heard it");
    out = false;
    r.e.bots.backup.now = () => Date.now() + 30 * 60_000;
    assert.equal(r.e.bots.backup.look(r.bot.id), false, "not before");
    (r.e.runtime as unknown as { limitedUntil: Map<string, number> }).limitedUntil.clear();
    r.e.store.putBot({ ...r.now(), onBackup: { ...r.now().onBackup!, until: undefined } });
    assert.equal(r.e.bots.backup.look(r.bot.id), false, "with no time said, still not before the hour");
    r.e.bots.backup.now = () => Date.now() + HOUR + 60_000;
    assert.equal(r.e.bots.backup.look(r.bot.id), true);
    assert.equal(r.now().onBackup, undefined);
    const words = r.e.bots.backup.noteFor(r.bot.threadId) ?? "";
    assert.match(words, /your own model is tried again/);
    assert.doesNotMatch(words, /plan|reset/);
  } finally {
    r.done();
  }
});
