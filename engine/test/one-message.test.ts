/*
  One message on its own: "Only for the next message" in the model picker (thread.send `once`, Thread.onceFrom), and @ with a bot's
  name, whose message goes to that bot's chat with a word on where it was written (thread.send `about`). Run with
  `node --test engine/test/one-message.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Thread } from "../../contracts/src/index.ts";
import { findFiles } from "../src/files.ts";
import { addProject, boot, fake, info, makeBot, repo, until, within, type Engine } from "./bots-stand-in.ts";

const OPUS = "claude:claude-opus-5-5";
const SONNET = "claude:claude-sonnet-5-5";
/** A session on Sonnet at High, whose turns say what they ran on. */
async function session(work?: (text: string) => Promise<void> | void) {
  const ran: string[] = [];
  const at: { e?: Engine; id?: string } = {};
  const f = fake(async (text, sink) => {
    const t = at.e!.store.thread(at.id!);
    // A tool that opens again is told the conversation so far first: the message itself is at its end.
    ran.push(`${text.trim().split("\n").at(-1)} on ${t.model ?? t.agent.slice(1)} ${t.effort}`);
    await work?.(text);
    sink.text("Done.");
  });
  const e = boot();
  e.runtime.providerInfo = [info("claude", ["claude-opus-5-5", "claude-sonnet-5-5"])];
  const p = await addProject(e, await repo());
  const t = await e.call<Thread>("thread.create", { projectId: p.id, agent: `@${SONNET}`, effort: "high" });
  Object.assign(at, { e, id: t.id });
  const now = () => {
    const x = e.store.thread(t.id);
    return [x.model, x.effort, x.onceFrom];
  };
  const idle = (n: number) => until(() => ran.length >= n && !e.runtime.isRunning(t.id) && !e.store.thread(t.id).queue?.length, `${n} turns ended`);
  return { f, e, p, id: t.id, ran, now, idle };
}

test("A message sent for one turn on another model and effort runs on those, and the next one on the session's own", async () => {
  const { f, e, id, ran, now, idle } = await session();
  try {
    await e.call("thread.send", { id, text: "Hard one", once: { model: OPUS, effort: "max" } });
    await idle(1);
    assert.deepEqual(now(), [undefined, "high", undefined]);
    await e.call("thread.send", { id, text: "Easy one" });
    await idle(2);
    assert.deepEqual(ran, [`Hard one on ${OPUS} max`, `Easy one on ${SONNET} high`]);
    await e.call("thread.send", { id, text: "Same model, harder", once: { model: SONNET, effort: "max" } });
    await idle(3);
    assert.equal(ran[2], `Same model, harder on ${SONNET} max`);
    assert.deepEqual(now(), [undefined, "high", undefined]);
  } finally {
    f.restore();
  }
});

test("The session has its own model back after a turn that failed, and after the engine stopped in the middle of it", async () => {
  const { f, e, id, now, ran } = await session((text) => {
    if (/^Hard/.test(text)) throw new Error("it broke");
  });
  try {
    await e.call("thread.send", { id, text: "Hard one", once: { model: OPUS, effort: "max" } });
    await until(() => e.store.thread(id).status === "error", "the turn failed");
    assert.deepEqual(now(), [undefined, "high", undefined]);
    // Stopped mid-turn: the thread is saved with the way back on it.
    e.store.patchThread(id, { model: OPUS, effort: "max", onceFrom: { once: OPUS, effort: "high", onceEffort: "max" } });
    e.store.flush?.();
    const again = boot(e.home);
    const t = again.store.thread(id);
    assert.deepEqual([t.model, t.effort, t.onceFrom], [undefined, "high", undefined]);
    assert.equal(ran.length, 1);
  } finally {
    f.restore();
  }
});

test("One sent while a turn runs waits in the queue with its model, goes on its own, and what waited beside it runs on the session's", async () => {
  let go = () => {};
  const held = new Promise<void>((r) => (go = r));
  const { f, e, id, ran, now, idle } = await session((text) => (/^First/.test(text) ? held : undefined));
  try {
    await e.call("thread.send", { id, text: "First" });
    await until(() => ran.length === 1, "the first turn runs");
    for (const m of [{ text: "Before" }, { text: "Only this", once: { model: OPUS, effort: "max" } }, { text: "After" }]) await e.call("thread.send", { id, mode: "steer", ...m });
    await until(() => (e.store.thread(id).queue?.length ?? 0) >= 2, "they wait");
    assert.deepEqual(e.store.thread(id).queue!.find((q) => q.text === "Only this")!.once, { model: OPUS, effort: "max" });
    go();
    await idle(4);
    assert.deepEqual(ran, [`First on ${SONNET} high`, `Before on ${SONNET} high`, `Only this on ${OPUS} max`, `After on ${SONNET} high`]);
    assert.deepEqual(now(), [undefined, "high", undefined]);
  } finally {
    go();
    f.restore();
  }
});

test("A fork or a side chat made while that one message runs has the session's own model and effort, not the message's", async () => {
  let go = () => {};
  const held = new Promise<void>((r) => (go = r));
  const { f, e, p, id, ran, idle } = await session(() => held);
  try {
    await e.call("thread.send", { id, text: "Hard one", once: { model: OPUS, effort: "max" } });
    await until(() => ran.length === 1, "it runs");
    const fork = await e.call<Thread>("thread.create", { projectId: p.id, forkOf: id });
    const side = await e.call<Thread>("thread.side", { id });
    assert.deepEqual([fork.model, fork.effort, side.model, side.effort], [undefined, "high", undefined, "high"]);
    go();
    await idle(1);
  } finally {
    go();
    f.restore();
  }
});

test("Try again on a one-message turn that failed goes to that message's model again, and the session has its own back", async () => {
  // Refused before it did anything, and cut after it had begun: given its message again, and told to go on.
  for (const begun of [false, true]) {
    let fail = true;
    const { f, e, id, ran, now, idle } = await session();
    const was = f.work;
    f.work = async (text, sink, s, cwd, o) => {
      await was(text, begun || !fail ? sink : { ...sink, text: () => {} }, s, cwd, o);
      if (fail) throw new Error("fetch failed");
    };
    try {
      await e.call("thread.send", { id, text: "Hard one", once: { model: OPUS, effort: "max" } });
      await until(() => e.store.thread(id).status === "error" && !e.runtime.isRunning(id), "it failed");
      assert.deepEqual(now(), [undefined, "high", undefined]);
      fail = false;
      await e.call("thread.tryAgain", { id });
      await idle(2);
      assert.match(ran[1], new RegExp(`on ${OPUS} max$`), "it was tried on another model unsaid");
      assert.deepEqual(now(), [undefined, "high", undefined]);
      await e.call("thread.send", { id, text: "Easy one" });
      await idle(3);
      assert.match(ran[2], new RegExp(`on ${SONNET} high$`));
    } finally {
      f.restore();
    }
  }
});

test("A one-message turn cut by a quit, or by a crash, goes on with that message's model after the restart, and the session has its own back", async () => {
  for (const how of ["quit", "crash"]) {
    let long = true;
    const ran: string[] = [];
    const at: { e?: Engine } = {};
    const f = fake(async (text, sink, signal) => {
      const t = at.e!.store.threads.find((x) => !x.bot)!;
      ran.push(`${t.model ?? t.agent.slice(1)} ${t.effort}`);
      if (long) return new Promise<void>((r) => (signal.aborted ? r() : signal.addEventListener("abort", () => r(), { once: true })));
      sink.text(`Done: ${text.length}`);
    });
    const start = (home?: string) => {
      const e = (at.e = boot(home));
      e.runtime.providerInfo = [info("claude", ["claude-opus-5-5", "claude-sonnet-5-5"])];
      return e;
    };
    try {
      const e = start();
      const p = await addProject(e, await repo());
      const t = await e.call<Thread>("thread.create", { projectId: p.id, agent: `@${SONNET}`, effort: "high" });
      await e.call("thread.send", { id: t.id, text: "Hard one", once: { model: OPUS, effort: "max" } });
      await until(() => ran.length === 1, "it runs");
      const home = how === "quit" ? e.home : mkdtempSync(join(tmpdir(), "lc-once-"));
      // A crash leaves what was saved last: a copy taken in the middle of the turn.
      e.store.flush();
      if (how === "crash") cpSync(e.home, home, { recursive: true });
      await e.runtime.shutdown();
      await until(() => !e.runtime.isRunning(t.id), "it wound down");
      if (how === "quit") e.store.flush();
      long = false;
      const e2 = start(home);
      assert.deepEqual(e2.runtime.continueAfterRestart(), [t.id], how);
      await until(() => ran.length === 2 && !e2.runtime.isRunning(t.id), "it went on");
      assert.equal(ran[1], `${OPUS} max`, `after a ${how} it went on with another model`);
      const now = e2.store.thread(t.id);
      assert.deepEqual([now.model, now.effort, now.onceFrom], [undefined, "high", undefined]);
      await e2.call("thread.send", { id: t.id, text: "Easy one" });
      await until(() => ran.length === 3 && !e2.runtime.isRunning(t.id), "the next one");
      assert.equal(ran[2], `${SONNET} high`);
    } finally {
      f.restore();
    }
  }
});

test("What you pick while that one message runs is yours and stays", async () => {
  let go = () => {};
  const held = new Promise<void>((r) => (go = r));
  const { f, e, id, ran, idle } = await session(() => held);
  try {
    await e.call("thread.send", { id, text: "Hard one", once: { model: OPUS, effort: "max" } });
    await until(() => ran.length === 1, "it runs");
    await e.call("thread.update", { id, effort: "max" });
    go();
    await idle(1);
    const t = e.store.thread(id);
    assert.deepEqual([t.model, t.effort], [undefined, "max"], "the effort you picked was taken back with the message's own");
  } finally {
    go();
    f.restore();
  }
});

test("A model of another tool, or words that are no model, never move the session", async () => {
  const { f, e, id, ran, idle } = await session();
  try {
    await e.call("thread.send", { id, text: "One", once: { model: "codex:gpt-5.5", effort: "max" } });
    await idle(1);
    await e.call("thread.send", { id, text: "Two", once: { model: "claude; rm -rf", effort: 3 } });
    await idle(2);
    assert.deepEqual(ran, [`One on ${SONNET} high`, `Two on ${SONNET} high`]);
  } finally {
    f.restore();
  }
});

test("A message handed to a bot from a session's box reaches its chat with where it was written, and its chat shows your words alone", async () => {
  const f = fake();
  const e = boot();
  try {
    const p = await addProject(e, await repo());
    const t = await e.call<Thread>("thread.create", { projectId: p.id, agent: `@${OPUS}`, title: "Add a week view" });
    const bot = await makeBot(e);
    await e.call("thread.send", { id: bot.threadId, text: "Is this sound?", about: { threadId: t.id } });
    await until(() => f.texts.some((x) => /Is this sound/.test(x.text)), "the bot was told");
    const told = f.texts.find((x) => /Is this sound/.test(x.text))!.text;
    assert.match(told, /in the box of their session “Add a week view”/);
    assert.match(told, /not to that session/);
    const said = e.store.timeline(bot.threadId).find((x) => x.kind === "user")!;
    assert.equal(said.kind === "user" && said.shown?.text, "Is this sound?");
    assert.equal(e.store.thread(t.id).turns, 0, "the session got it too");
    // To a session `about` says nothing: only a bot is told where words come from.
    await e.call("thread.send", { id: t.id, text: "Go on", about: { threadId: bot.threadId } });
    await until(() => f.texts.some((x) => /Go on/.test(x.text)), "the session was told");
    assert.doesNotMatch(f.texts.find((x) => /Go on/.test(x.text))!.text, /From Liner Code/);
  } finally {
    f.restore();
  }
});

test("@ finds folders beside files when asked to, each with a slash at its end, and a message that names one says so", async () => {
  const f = fake();
  const e = boot();
  try {
    const dir = await repo();
    mkdirSync(join(dir, "src", "tides"), { recursive: true });
    writeFileSync(join(dir, "src", "tides", "week.ts"), "x\n");
    assert.deepEqual((await within(findFiles(dir, "tides", 8, true), "the folders")).map((x) => [x.path, x.dir ?? false]), [["src/tides/", true], ["src/tides/week.ts", false]]);
    assert.deepEqual((await findFiles(dir, "tides", 8)).map((x) => x.path), ["src/tides/week.ts"], "a folder is offered where only files are asked for");
    assert.equal((await findFiles(dir, "", 8, true))[0].path, "src/");
    const p = await addProject(e, dir);
    const t = await e.call<Thread>("thread.create", { projectId: p.id, agent: `@${OPUS}` });
    await e.call("thread.send", { id: t.id, text: "Look in @src/tides/ first" });
    await until(() => f.texts.length > 0, "it was told");
    assert.match(f.texts[0].text, /Files and folders I pointed at: src\/tides\//);
  } finally {
    f.restore();
  }
});
