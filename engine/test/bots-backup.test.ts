/*
  A bot's backup model (bot-backup.ts): at the line kept for the person, or when its tool says it is out, its chat and new work go
  on with a model on another plan, said once in its chat, and come back at the reset. Never in the middle of a turn, never with
  more access, never on an error such as a lost sign-in, never to a tool that isn't ready, and with none it waits as it always did.
  Claude Code and Codex are both faked. Run with `node --test engine/test/bots-backup.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { basename } from "node:path";
import type { Bot, LimitWindow, ToolLimits } from "../../contracts/src/index.ts";
import type { OpenOptions, Provider, TurnSink } from "../src/providers/types.ts";
import { attachNote } from "../src/providers/attachments.ts";
import { providers } from "../src/runtime.ts";
import { addProject, boot, Gates, info, makeBot, repo, resultsIn, tick, until, type Work } from "./bots-stand-in.ts";
import { ANSWERED, asks, said, WROTE } from "./bots-team-rig.ts";
import { addRoutine, dueNow, HOUR, rig, ROUTINE, runsOf, WEDNESDAY } from "./bots-wakes-rig.ts";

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

test("The backup is given the file and the picture of the message the limit cut, and is told what came with an earlier one", async () => {
  let out = false;
  const r = await two((_t, sink, _s, _c, o) => (out && !r.codex.some((x) => x.o === o) ? sink.limited("You've hit your limit", Date.now() + HOUR) : sink.text("The mug is 12 euro.")));
  // What the backup's tool is handed beside the words: the paths.
  const handed: (string[] | undefined)[] = [];
  const was = providers.codex!;
  providers.codex = { ...was, open: (o) => ((s) => ({ ...s, turn: (text, sink, signal, files) => (handed.push(files), s.turn(text, sink, signal)) }))(was.open(o)) } as Provider;
  const file = (name: string, data: string | Buffer) => ({ name, data: Buffer.from(data).toString("base64") });
  try {
    r.clock.now = Date.now();
    await backup(r, GPT);
    await r.e.call("thread.send", { id: r.bot.threadId, text: "Keep this one for later.", files: [file("old.txt", "last year's list\n")] });
    await until(() => r.f.texts.length === 1 && !r.e.runtime.isRunning(r.bot.threadId), "an earlier message");
    out = true;
    await r.e.call("thread.send", { id: r.bot.threadId, text: "What does the mug cost in the file, and what is on the picture?", files: [file("prices.txt", "mug: 12 euro\n"), file("shot.png", Buffer.from([0x89, 0x50, 0x4e, 0x47]))] });
    await until(() => r.codex.length === 1 && !r.e.runtime.isRunning(r.bot.threadId), "the backup to go on");
    const [old, now] = r.e.store.timeline(r.bot.threadId).flatMap((x) => (x.kind === "user" ? [x.files ?? []] : []));
    assert.deepEqual([old.length, now.length], [1, 2]);
    assert.deepEqual(handed, [now], "both, and not the one of a message that was answered");
    assert.match(r.codex[0].text, /mug: 12 euro/, "a chat with nothing to open a file with gets its text");
    assert.ok(r.codex[0].text.includes(`Keep this one for later.\n(Attached to it: ${basename(old[0])})`), "the note names the earlier one, with no path that chat could not open");
  } finally {
    r.done();
  }
});

test("A message the limit cut on both models is given with its files again as the bot goes back to its own", async () => {
  let out = true;
  const r = await two((_t, sink) => (out ? sink.limited("You've hit your limit", Date.now() + HOUR) : sink.text("The mug is 12 euro.")));
  try {
    r.clock.now = Date.now();
    await backup(r, GPT);
    await r.e.call("thread.send", { id: r.bot.threadId, text: "What does the mug cost?", files: [{ name: "prices.txt", data: Buffer.from("mug: 12 euro\n").toString("base64") }] });
    await until(() => r.codex.length === 1 && r.chat().status === "limited" && !r.e.runtime.isRunning(r.bot.threadId), "out on the backup too");
    const file = r.e.store.timeline(r.bot.threadId).flatMap((x) => (x.kind === "user" ? (x.files ?? []) : []))[0];
    out = false;
    r.clock.now = Date.now() + 2 * HOUR;
    r.e.bots.backup.lookAll();
    await until(() => r.now().onBackup === undefined && !r.e.runtime.isRunning(r.bot.threadId), "back on its own model");
    assert.ok(r.f.texts.at(-1)!.text.endsWith(attachNote([file])), "its own model is given the file once more, not only told of it");
  } finally {
    r.done();
  }
});

/** The backup's rig with a second bot, Cove, beside Keel (who has the backup), and every turn told apart by whose chat it is in. */
async function withCove(turn: (x: { who: string; text: string; sink: TurnSink; on: "claude" | "codex"; call: (tool: string, args: Record<string, unknown>) => Promise<string> }) => Promise<void> | void) {
  const prompts: { who: string; on: string; text: string }[] = [];
  const r = await two(async (text, sink, _s, _c, o) => {
    const who = /^You are (\w+), a bot in Liner Code\. This chat/.exec(o.soul ?? "")?.[1] ?? "";
    const on = r.codex.some((x) => x.o === o) ? "codex" : "claude";
    if (who) prompts.push({ who, on, text });
    const chat = r.e.store.bots.find((b) => b.name === who)?.threadId ?? "";
    await turn({ who, text, sink, on, call: async (tool, args) => said(await r.e.bots.call(chat, tool, args)) });
  });
  r.clock.now = Date.now();
  const cove = await makeBot(r.e, { name: "Cove", job: "Plan the work." });
  const gull = await makeBot(r.e, { name: "Gull", job: "Read pull requests." });
  await backup(r, GPT);
  const quiet = () => [r.bot, cove, gull].every((b) => !r.e.runtime.isRunning(b.threadId));
  return { ...r, cove, gull, prompts, quiet, of: (who: string, what: RegExp) => prompts.filter((x) => x.who === who && what.test(x.text)), names: () => asks(r.e).map((a) => [r.e.store.bot(a.from).name, r.e.store.bot(a.to).name, a.hop, r.e.store.bot(a.origin!).name]) };
}
const OUT = (sink: TurnSink) => sink.limited("You've hit your limit", Date.now() + HOUR);
const CONTINUES = /Continue where you left off/;

for (const [when, step] of [["before it said or did anything", false], ["after it looked something up", true]] as const)
  test(`A bot whose plan runs out as it answers another, ${when}, is asked again on its backup and only that: what it sends stays in the same chain`, async () => {
    const r = await withCove(async ({ who, text, sink, on, call }) => {
      if (who === "Cove" && text.startsWith("Ask")) return void (await call("bot_message", { to: "Keel", message: "Are the tests green?" }), sink.text("Asked."));
      if (who === "Keel" && on === "claude") {
        if (step) sink.tool({ key: "s", tool: "bot_status", toolKind: "other", title: "Read its status", status: "done" } as never);
        return OUT(sink);
      }
      if (who === "Keel" && !ANSWERED.test(text)) return void (await call("bot_message", { to: "Gull", message: "Did you see them pass?" }), sink.text("Asking Gull."));
      sink.text(who === "Keel" ? "All green." : "Yes.");
    });
    try {
      await r.e.call("thread.send", { id: r.cove.threadId, text: "Ask Keel" });
      await until(() => Boolean(asks(r.e)[0]?.heard) && r.quiet(), "Cove hears the answer");
      await tick(80);
      assert.deepEqual(r.of("Keel", WROTE).map((x) => x.on), ["claude", "codex"], "the message once on each tool");
      assert.equal(r.of("Keel", CONTINUES).length, 0, "and no turn of its own beside it");
      assert.deepEqual(r.names(), [["Cove", "Keel", 1, "Cove"], ["Keel", "Gull", 2, "Cove"]]);
      assert.equal(asks(r.e)[0].answer, "All green.");
    } finally {
      r.done();
    }
  });

test("A bot whose plan runs out as it hears how its own work ended hears it on its backup, and the person is told once", async () => {
  const r = await withCove(({ who, text, sink, on }) => {
    if (who === "Keel" && on === "claude" && /come back|has ended/.test(text)) return OUT(sink);
    sink.text(who === "Keel" ? "The folder is tidy." : "Done.");
  });
  try {
    const p = await addProject(r.e, await repo());
    await r.e.bots.call(r.bot.threadId, "bot_work", { id: "tidy", title: "Tidy", brief: "Tidy the folder, please.", project: p.id });
    const told = () => r.e.store.timeline(r.bot.threadId).filter((x) => x.kind === "text" && /tidy/.test(x.text)).length;
    await until(() => told() > 0 && r.quiet(), "the person is told");
    await tick(120);
    assert.equal(told(), 1);
    assert.equal(r.of("Keel", CONTINUES).length, 0);
    assert.deepEqual(r.prompts.filter((x) => x.who === "Keel").map((x) => x.on), ["claude", "codex"]);
    assert.ok(resultsIn(r.e, r.bot.threadId).every((x) => x.kind === "result" && x.heard));
  } finally {
    r.done();
  }
});

for (const [how, what] of [["on its backup", "a message"], ["on its backup", "its own work"], ["at the reset", "a message"], ["at the reset", "its own work"], ["at the reset after a restart", "a message"], ["an hour on after a restart, with no carrying on", "a message"]] as const)
  test(`What you wrote while a bot's plan ran out as it heard ${what} goes ${how}, and what it heard comes after it`, async () => {
    const gate = new Gates();
    let out = true;
    const r = await withCove(async ({ who, text, sink, call }) => {
      if (who === "Cove" && text.startsWith("Ask")) return void (await call("bot_message", { to: "Keel", message: "Is the folder tidy?" }), sink.text("Asked."));
      if (who !== "Keel" || !out) return sink.text(who === "Keel" ? "The folder is tidy." : "Done.");
      out = false;
      await gate.wait();
      return OUT(sink);
    });
    let e = r.e;
    try {
      if (how !== "on its backup") await backup(r, "none");
      if (how.startsWith("at the reset")) e.store.setSettings({ resumeAtReset: true });
      if (what === "a message") await e.call("thread.send", { id: r.cove.threadId, text: "Ask Keel" });
      else await e.bots.call(r.bot.threadId, "bot_work", { id: "tidy", title: "Tidy", brief: "Tidy the folder, please.", project: (await addProject(e, await repo())).id });
      await until(() => !out, "Keel to be at it");
      await e.call("thread.send", { id: r.bot.threadId, text: "And me?" });
      const n = r.prompts.length;
      gate.open();
      if (how !== "on its backup") {
        await until(() => r.chat().status === "limited" && r.quiet(), "its plan ran out");
        await tick(60);
        if (how.includes("restart")) {
          e.store.flush();
          e.bots.draining = true;
          e = boot(e.home, false);
          e.runtime.continueAfterRestart();
          e.bots.start();
          await tick(60);
          assert.equal(e.store.thread(r.bot.threadId).queue?.length, 1, "it waits as long as the plan is out");
        }
        if (how.startsWith("at the reset")) e.runtime.resumeLimited(Date.now() + HOUR + 2 * 60_000);
        else e.bots.freeLimits(Date.now() + HOUR + 2 * 60_000);
      }
      const went = () => r.prompts.slice(n).filter((x) => x.who === "Keel").map((x) => (/And me\?/.test(x.text) ? "you" : WROTE.test(x.text) || /come back|has ended/.test(x.text) ? "it" : "other"));
      await until(() => went().length === 2 && !e.runtime.isRunning(r.bot.threadId), "both to go");
      await tick(80);
      assert.deepEqual(went(), ["you", "it"]);
      assert.equal(e.store.thread(r.bot.threadId).queue?.length ?? 0, 0);
    } finally {
      e.bots.wakes.stop();
      r.done();
    }
  });

test("A bot whose plan runs out in the middle of telling the person what another answered goes on with that on its backup, as nothing gives it again", async () => {
  const r = await withCove(async ({ who, text, sink, on, call }) => {
    if (who === "Keel" && text.startsWith("Ask")) return void (await call("bot_message", { to: "Cove", message: "Are the tests green?" }), sink.text("Asked."));
    if (who === "Keel" && on === "claude") {
      sink.tool({ key: "s", tool: "bot_status", toolKind: "other", title: "Read its status", status: "done" } as never);
      return OUT(sink);
    }
    sink.text(who === "Keel" ? "Cove says they are green." : "They are.");
  });
  try {
    await r.e.call("thread.send", { id: r.bot.threadId, text: "Ask Cove" });
    await until(() => r.codex.length > 0 && r.quiet(), "the backup to go on");
    await tick(80);
    assert.equal(r.of("Keel", CONTINUES).length, 1);
    assert.equal(r.of("Keel", ANSWERED).length, 1, "the answer isn't given a second time");
    assert.equal(r.e.store.timeline(r.bot.threadId).filter((x) => x.kind === "text" && /says they are green/.test(x.text)).length, 1);
  } finally {
    r.done();
  }
});

test("Where sessions carry on at the reset, what a bot was hearing as its plan ran out is given once more then, with no Continue beside it", async () => {
  let out = true;
  const r = await withCove(({ who, text, sink }) => {
    if (who === "Keel" && out && /come back|has ended/.test(text)) return OUT(sink);
    sink.text(who === "Keel" ? "The folder is tidy." : "Done.");
  });
  try {
    await backup(r, "none");
    r.e.store.setSettings({ resumeAtReset: true });
    const p = await addProject(r.e, await repo());
    await r.e.bots.call(r.bot.threadId, "bot_work", { id: "tidy", title: "Tidy", brief: "Tidy the folder, please.", project: p.id });
    await until(() => r.chat().status === "limited" && r.quiet(), "its plan ran out");
    await tick(60);
    out = false;
    r.e.runtime.resumeLimited(Date.now() + HOUR + 2 * 60_000);
    const told = () => r.e.store.timeline(r.bot.threadId).filter((x) => x.kind === "text" && /tidy/.test(x.text)).length;
    await until(() => told() > 0 && r.quiet(), "the person is told");
    await tick(120);
    assert.equal(told(), 1);
    assert.equal(r.of("Keel", CONTINUES).length, 0);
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
    await assert.rejects(backup(r, "@hermes:kimi-k3"), /A backup is a model of Claude Code, Codex, OpenCode, Antigravity CLI, Liner Code Cli or an API endpoint/);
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

for (const where of ["on its backup", "at the reset, where sessions carry on by themselves"] as const)
  test(`A routine's run whose plan ran out in the middle goes again once, as that run, ${where}, with no Continue beside it`, async () => {
    let out = true;
    const r = await two((_t, sink) => {
      sink.tool({ key: "s", tool: "bot_status", toolKind: "other", title: "Read its status", status: "done" } as never);
      if (out) return ((out = false), sink.limited("You've hit your limit", Date.now() + HOUR));
      sink.text("Good morning.");
    });
    try {
      r.clock.now = Date.now();
      if (where === "on its backup") await backup(r, GPT);
      else r.e.store.setSettings({ resumeAtReset: true });
      const rt = await addRoutine(r.e, r.bot.id);
      await dueNow(r, rt.id);
      if (where !== "on its backup") {
        await until(() => r.chat().status === "limited" && !r.e.runtime.isRunning(r.bot.threadId), "its plan ran out");
        await tick(40);
        r.clock.now = Date.now() + HOUR + 2 * 60_000;
        r.e.runtime.resumeLimited(r.clock.now);
        await tick(40);
        r.clock.now += 10 * 60_000;
        await r.e.bots.wakes.tick(r.clock.now);
      }
      await until(() => runsOf(r.e, rt.id)[0].state === "posted" && !r.e.runtime.isRunning(r.bot.threadId), "the run to post");
      await tick(60);
      const sent = [...r.f.texts, ...r.codex].map((x) => x.text);
      assert.deepEqual(sent.map((x) => ROUTINE.test(x) && !CONTINUES.test(x)), [true, true], "the run and the run again");
      assert.equal(r.e.store.timeline(r.bot.threadId).filter((x) => x.kind === "text" && /Good morning/.test(x.text)).length, 1);
    } finally {
      r.e.bots.wakes.stop();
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
  const was = { opencode: providers.opencode, end: providers["opencode.api-deep"] };
  const asked: string[] = [];
  const fakeOf = (id: "opencode" | "opencode.api-deep") => ({ id, detect: async () => info(id, []), open: (o) => ({ close() {}, turn: async (_t, sink) => (asked.push(`${id}:${o.model}`), sink.session("s"), answer(o.model, sink)) }) }) as Provider;
  providers.opencode = fakeOf("opencode");
  providers["opencode.api-deep"] = fakeOf("opencode.api-deep");
  r.e.runtime.providerInfo = [info("claude", ["claude-opus-5-5"]), info("codex", ["gpt-6"]), info("opencode", ["opencode-go/glm-5", "opencode-go/kimi-k3", "opencode/glm-free"]), { ...info("opencode.api-deep", ["deep-1"]), label: "Deep" }];
  r.e.store.putBot({ ...r.now(), agent: own });
  r.e.store.patchThread(r.bot.threadId, { agent: own });
  const say = async (text: string) => {
    await r.e.call("thread.send", { id: r.bot.threadId, text });
    await until(() => asked.length > 0 && !r.e.runtime.isRunning(r.bot.threadId), "the turn");
    await tick(60);
  };
  return { ...r, asked, ask: say, done: () => (r.done(), (providers.opencode = was.opencode), was.end ? (providers["opencode.api-deep"] = was.end) : delete providers["opencode.api-deep"]) };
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
    assert.deepEqual(c.filter((x) => x.model.startsWith("@opencode:")).map((x) => [x.model, x.other]), [[ZEN, true], ["@opencode:opencode-go/kimi-k3", false]]);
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
  const own = "@opencode.api-deep:deep-1";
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

test("A Claude or Codex bot with no plan windows, moved after a restart with no time said, tries its own model again an hour on", async () => {
  let out = true;
  const was = providers.codex;
  const r = await rig((_t, sink) => (out ? ((out = false), sink.limited("API Error: Request rejected (429) rate limit")) : sink.text("OK.")));
  providers.codex = { id: "codex", detect: async () => info("codex", ["gpt-6"]), open: () => ({ close() {}, turn: async (_t, sink) => sink.text("From Codex.") }) } as Provider;
  const tools = [info("claude", ["claude-opus-5-5"]), info("codex", ["gpt-6"])];
  /** Claude Code on a sign-in that bills by the token: it has no plan to read. */
  const none = (e: typeof r.e) => e.store.emit({ type: "limits", tools: [{ provider: "claude", label: "Claude Code", at: Date.now(), windows: [], detail: "No plan limits: this sign-in bills by the token" }] });
  try {
    r.e.runtime.providerInfo = tools;
    none(r.e);
    await r.e.call("thread.send", { id: r.bot.threadId, text: "Hello" });
    await until(() => r.e.store.thread(r.bot.threadId).status === "limited" && !r.e.runtime.isRunning(r.bot.threadId), "it is out, and has no backup");
    await r.e.runtime.shutdown().catch(() => {});
    r.e.store.flush();
    // The hold of an hour was only in memory, so the engine that picks the backup knows of no time.
    const e = boot(r.e.home);
    e.runtime.providerInfo = tools;
    e.bots.start();
    none(e);
    await e.call("bots.backup", { id: r.bot.id, to: GPT });
    await until(() => Boolean(e.store.bot(r.bot.id).onBackup) && !e.runtime.isRunning(r.bot.threadId), "it moved");
    assert.equal(e.store.bot(r.bot.id).onBackup!.until, undefined);
    e.bots.backup.now = () => Date.now() + 30 * 60_000;
    e.bots.backup.lookAll();
    assert.equal(e.store.bot(r.bot.id).onBackup?.model, GPT, "not before the hour");
    e.bots.backup.now = () => Date.now() + HOUR + 60_000;
    e.bots.backup.lookAll();
    assert.equal(e.store.bot(r.bot.id).onBackup, undefined);
  } finally {
    r.f.restore();
    providers.codex = was;
  }
});

test("A routine's message to a bot on its backup is answered while the backup's plan has room, however full the plan it left", async () => {
  const r = await two();
  try {
    const cove = await makeBot(r.e, { name: "Cove" });
    r.f.work = async (text, sink) => {
      if (ROUTINE.test(text)) await r.e.bots.call(cove.threadId, "bot_message", { to: "Keel", message: "Anything new?" });
      sink.text("Nothing.");
    };
    const now = [plan("claude", 95, WEDNESDAY + 72 * HOUR), plan("codex", 10)] as const;
    r.e.bots.wakes.readPlan = async (provider) => (provider === "claude" ? now[0] : now[1]);
    await backup(r, GPT);
    await r.e.call("bots.backup", { id: cove.id, to: GPT });
    r.say(...now);
    assert.deepEqual([r.now().onBackup?.model, r.e.store.bot(cove.id).onBackup?.model], [GPT, GPT]);
    const rt = await addRoutine(r.e, cove.id);
    await dueNow(r, rt.id);
    await until(() => r.e.store.botAsks.length === 1, "Cove's routine wrote to Keel");
    for (let i = 0; i < 5 && !r.e.store.botAsks[0].heard; i++) (await r.e.bots.wakes.tick(r.clock.now), await tick(60));
    assert.deepEqual([r.e.store.botAsks[0].state, Boolean(r.e.store.botAsks[0].heard)], ["answered", true]);
  } finally {
    r.done();
  }
});
