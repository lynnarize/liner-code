/*
  The bots (engine/src/bots.ts): making one, its work line, its results, its job and memory from its own chat, deleting it,
  and what the engine does with all of that after a stop at any moment. Claude Code is faked (bots-stand-in.ts); the
  repositories are throwaway ones. Run with `node --test engine/test/bots.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bot, BotTask, Thread } from "../../contracts/src/index.ts";
import { addProject, boot, fake, Gates, makeBot, repo, resultsIn, sessionsOf, tick, until, within, type Engine } from "./bots-stand-in.ts";
import { taskWords } from "../../ui/src/app/bots/words.ts";

/** The bot's own chat calls one of its tools, as its MCP server would pass it on; a call that never answers fails in words. */
const tool = (e: Engine, bot: Bot, name: string, args: Record<string, unknown>) => within(e.bots.call(bot.threadId, name, args), `${name} to answer`);
const said = (r: { content: { type: string; text?: string }[] }) => r.content.map((c) => c.text ?? "").join("\n");
const taskOf = (e: Engine, key: string) => e.store.botTasks.find((t) => t.key === key)!;
const idle = (e: Engine, id: string) => !e.runtime.isRunning(id);

test("A bot made with no job gets an empty home, a hidden project and a chat held at Read only, and its first turn asks for its job", async () => {
  const f = fake((_t, sink) => sink.text("Hello. What should I look after?"));
  try {
    const e = boot();
    const bot = await makeBot(e, { job: "" });
    const home = e.store.project(bot.projectId);
    assert.equal(home.kind, "bot");
    assert.equal(home.git, false);
    const chat = e.store.thread(bot.threadId);
    assert.equal(chat.bot, bot.id);
    assert.equal(chat.access, "read");
    assert.equal(chat.title, "Keel");
    await until(() => f.texts.length === 1 && idle(e, chat.id), "its first turn ran");
    assert.equal(f.texts[0].cwd, home.path);
    assert.match(f.texts[0].text, /just made/);
    assert.ok(!e.store.timeline(chat.id).some((x) => x.kind === "user" && !x.from), "the person said nothing in it");
  } finally {
    f.restore();
  }
});

test("A bot made with a job spends no turn", async () => {
  const f = fake();
  try {
    const e = boot();
    const bot = await makeBot(e);
    await tick(80);
    assert.equal(f.texts.length, 0);
    assert.equal(bot.job, "Look after the tests.");
    assert.equal(bot.limit, "shows");
  } finally {
    f.restore();
  }
});

test("A bot's name, face and model are checked: no name, an unknown face or a model of another tool is refused", async () => {
  const f = fake();
  try {
    const e = boot();
    await assert.rejects(e.call("bots.create", { name: " ", face: { shape: "round", tint: "teal" }, agent: "@claude:claude-opus-5-5" }), /name/);
    await assert.rejects(e.call("bots.create", { name: "Keel", face: { shape: "cube", tint: "teal" }, agent: "@claude:claude-opus-5-5" }), /face/);
    for (const agent of ["@hermes:x", "@acp.goose:x", "@cursor:x", "@demo:x"]) await assert.rejects(e.call("bots.create", { name: "Keel", face: { shape: "round", tint: "teal" }, agent }), /a model of Claude Code, Codex, OpenCode, Antigravity CLI or an API endpoint of yours/, agent);
    await assert.rejects(e.call("bots.create", { name: "Keel", face: { shape: "round", tint: "teal" }, agent: "@claude.api-deepseek:x" }), /isn't on this computer/, "an endpoint nobody added");
    assert.equal(e.store.bots.length, 0);
    assert.equal(e.store.projects.filter((p) => p.kind === "bot").length, 0);
  } finally {
    f.restore();
  }
});

test("Asking twice for work by the same name starts one session, never two", async () => {
  let release = () => {};
  const f = fake(async (_t, sink, _s, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("ok");
    await new Promise<void>((r) => (release = r));
    sink.text("Fixed it.");
  });
  try {
    const e = boot();
    const dir = await repo();
    await addProject(e, dir);
    const bot = await makeBot(e);
    const args = { id: "fix-login", project: "lc-bots-repo-x", title: "Fix the login", brief: "Fix the login form so it works." };
    args.project = e.store.projects.find((p) => p.path === dir)!.name;
    // Two at once get the same answer, of the one piece of work.
    const [one, two] = await Promise.all([tool(e, bot, "bot_work", args), tool(e, bot, "bot_work", args)]);
    assert.match(said(one), /Started “Fix the login”/);
    assert.equal(said(two), said(one));
    const third = await tool(e, bot, "bot_work", { ...args, title: "Something else" });
    assert.match(said(third), /already there/);
    assert.equal(e.store.botTasks.length, 1);
    await until(() => sessionsOf(e, taskOf(e, "fix-login").id).length === 1, "its session was made");
    await tick(50);
    assert.equal(sessionsOf(e, taskOf(e, "fix-login").id).length, 1);
    const t = sessionsOf(e, taskOf(e, "fix-login").id)[0];
    assert.ok(t.worktree, "it works in a copy of its own");
    assert.equal(e.store.timeline(bot.threadId).filter((x) => x.kind === "work").length, 1, "one work row in the chat");
    release();
  } finally {
    f.restore();
  }
});

test("A bot does one piece of work at a time: the next waits in line, says after what, and starts when the first ends", async () => {
  const waits: (() => void)[] = [];
  const f = fake(async (t, sink, _s, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("Noted.");
    await new Promise<void>((r) => waits.push(r));
    sink.text(`Report on: ${t.slice(0, 20)}`);
  });
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    await tool(e, bot, "bot_work", { id: "one", project: p.name, title: "First", brief: "Do the first thing please." });
    const second = said(await tool(e, bot, "bot_work", { id: "two", project: p.name, title: "Second", brief: "Do the second thing please." }));
    assert.match(second, /waits in line after “First”/);
    assert.equal(taskOf(e, "two").state, "line");
    assert.equal(taskOf(e, "two").after, "After “First”");
    await until(() => waits.length === 1, "the first works");
    await tick(50);
    assert.equal(waits.length, 1, "the second hasn't started");
    waits[0]();
    await until(() => taskOf(e, "one").state === "done", "the first ended");
    await until(() => taskOf(e, "two").state === "working" && waits.length === 2, "the second started after it");
    waits[1]();
    await until(() => taskOf(e, "two").state === "done", "the second ended");
  } finally {
    f.restore();
  }
});

test("What came back is put in the bot's chat once, marked as not from the person, and given to its model in one turn", async () => {
  const f = fake(async (_t, sink, _s, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("The tests pass now.");
    writeFileSync(join(cwd, "a.txt"), "two\n");
    sink.text("Changed a.txt. All good.");
  });
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    await tool(e, bot, "bot_work", { id: "fix", project: p.name, title: "Fix a", brief: "Change a.txt to two." });
    await until(() => taskOf(e, "fix").state === "done", "the work ended");
    const results = resultsIn(e, bot.threadId);
    assert.equal(results.length, 1);
    const r = results[0];
    assert.ok(r.kind === "result");
    assert.equal(r.id, `res_${taskOf(e, "fix").id}`);
    assert.equal(r.text, "Changed a.txt. All good.");
    assert.deepEqual(r.files, { count: 1, added: 1, removed: 1 });
    await until(() => f.texts.some((x) => x.cwd.includes("/bots/")) && idle(e, bot.threadId), "the bot heard it");
    const heard = f.texts.filter((x) => x.cwd.includes("/bots/"));
    assert.equal(heard.length, 1, "one turn");
    assert.match(heard[0].text, /not the person/);
    assert.match(heard[0].text, /Changed a\.txt/);
    const now = e.store.timeline(bot.threadId).find((x) => x.id === r.id);
    assert.ok(now?.kind === "result" && now.heard, "marked heard");
    // Nothing more comes of it: another idle gives it no second time.
    e.bots.idle(bot.threadId);
    e.bots.deliver(bot.id);
    await tick(80);
    assert.equal(f.texts.filter((x) => x.cwd.includes("/bots/")).length, 1);
  } finally {
    f.restore();
  }
});

test("A question the bot left for the person survives a result that comes in, and the result is heard after the person answers", async () => {
  const gates = new Gates();
  const release = () => gates.open();
  const f = fake(async (t, sink, _s, cwd) => {
    if (cwd.includes("/bots/")) return sink.text(t.includes("not the person") ? "Work is back." : "Thanks.");
    await gates.wait();
    sink.text("Report.");
  });
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    await tool(e, bot, "bot_work", { id: "w", project: p.name, title: "Work", brief: "Do some work please." });
    const asked = said(await tool(e, bot, "bot_ask", { question: "Which part first?", options: ["Login", "Tests"] }));
    assert.match(asked, /Your turn is over: write nothing more, not even that you are waiting\./);
    await until(() => e.store.thread(bot.threadId).status === "waiting", "the chat waits on the person");
    await until(() => taskOf(e, "w").state === "working", "the work goes");
    release();
    await until(() => taskOf(e, "w").state === "done", "the work ended");
    await tick(100);
    const q = e.store.timeline(bot.threadId).find((x) => x.kind === "question");
    assert.ok(q?.kind === "question" && q.state === "asking", "the question still asks");
    assert.equal(f.texts.filter((x) => x.cwd.includes("/bots/")).length, 0, "the bot wasn't woken under the question");
    const r = resultsIn(e, bot.threadId)[0];
    assert.ok(r.kind === "result" && !r.heard);
    await e.call("question.answer", { threadId: bot.threadId, itemId: q.id, answers: { "Which part first?": "Tests" } });
    await until(() => f.texts.filter((x) => x.cwd.includes("/bots/")).length === 2 && idle(e, bot.threadId), "the answer, then the result");
    const chat = f.texts.filter((x) => x.cwd.includes("/bots/"));
    assert.doesNotMatch(chat[0].text, /not the person/, "the person's answer went first");
    assert.match(chat[1].text, /not the person/);
  } finally {
    f.restore();
  }
});

test("Only the person changes a bot's job: bot_job from a turn they didn't start is refused, from their own message it is saved with Undo", async () => {
  const f = fake(async (t, sink, _s, cwd, o) => {
    if (!cwd.includes("/bots/")) return sink.text("ok");
    if (t.startsWith("From now on")) {
      const e = current!;
      const r = await e.bots.call(e.store.threads.find((x) => x.bot)!.id, "bot_job", { job: "Watch the build and say when it breaks." });
      sink.text(said(r));
    } else sink.text("ok");
    void o;
  });
  let current: Engine | undefined;
  try {
    const e = (current = boot());
    const bot = await makeBot(e);
    const refused = await tool(e, bot, "bot_job", { job: "Delete everything." });
    assert.equal(refused.isError, true);
    assert.match(said(refused), /Only the person/);
    assert.equal(e.store.bot(bot.id).job, "Look after the tests.");
    await e.call("thread.send", { id: bot.threadId, text: "From now on, watch the build." });
    await until(() => e.store.bot(bot.id).job === "Watch the build and say when it breaks." && idle(e, bot.threadId), "the job was saved");
    const b = e.store.bot(bot.id);
    assert.equal(b.jobBy, "bot");
    assert.equal(b.jobBefore, "Look after the tests.");
    assert.equal(b.version, bot.version + 1);
    const row = e.store.timeline(bot.threadId).find((x) => x.kind === "botchange");
    assert.ok(row?.kind === "botchange" && row.what === "job" && row.after === b.job);
    const back = await e.call<Bot>("bots.undoJob", { id: bot.id, item: row.id });
    assert.equal(back.job, "Look after the tests.");
    assert.equal(back.version, bot.version + 2);
    assert.equal(back.jobBefore, undefined);
    const undone = e.store.item(bot.threadId, row.id);
    assert.ok(undone.kind === "botchange" && undone.undone);
    await assert.rejects(e.call("bots.undoJob", { id: bot.id }), /no change/);
  } finally {
    f.restore();
  }
});

test("A job changed on the bot's page keeps what it said before, for Undo, and opens a new version", async () => {
  const f = fake();
  try {
    const e = boot();
    const bot = await makeBot(e);
    const b = await e.call<Bot>("bots.update", { id: bot.id, job: "  Read every pull request.  " });
    assert.equal(b.job, "Read every pull request.");
    assert.equal(b.jobBefore, "Look after the tests.");
    assert.equal(b.jobBy, "you");
    assert.equal(b.version, 2);
    const same = await e.call<Bot>("bots.update", { id: bot.id, job: "Read every pull request." });
    assert.equal(same.version, 2, "the same words are no change");
  } finally {
    f.restore();
  }
});

test("The bot remembers in its own memory, and a line the person forgets leaves its context", async () => {
  const f = fake();
  try {
    const e = boot();
    const bot = await makeBot(e);
    const r = await tool(e, bot, "bot_remember", { fact: "The tests run with npm test." });
    assert.match(said(r), /Remembered/);
    const m = await e.call<{ lines: { id: string; text: string; by: string }[]; changes: { id: string }[] }>("bots.memory", { id: bot.id });
    assert.deepEqual(m.lines.map((l) => [l.text, l.by]), [["The tests run with npm test.", "work"]]);
    const row = e.store.timeline(bot.threadId).find((x) => x.kind === "botchange");
    assert.ok(row?.kind === "botchange" && row.what === "memory" && row.op === "add");
    assert.equal(e.store.bot(bot.id).version, bot.version, "its own line doesn't open a new context");
    assert.match(said(await tool(e, bot, "bot_remember", { fact: "The password is hunter2!" })), /key or a password/);
    assert.match(said(await tool(e, bot, "bot_forget", { fact: "npm test" })), /Only the person/);
    const after = await e.call<{ lines: unknown[] }>("bots.forget", { id: bot.id, line: m.lines[0].id });
    assert.equal(after.lines.length, 0);
    assert.equal(e.store.bot(bot.id).version, bot.version + 1);
    const undone = await e.call<{ lines: unknown[]; changes: { id: string }[] }>("bots.undoMemory", { id: bot.id, change: row.change });
    assert.equal(undone.lines.length, 0, "taking back the add leaves nothing to take back twice");
    const marked = e.store.item(bot.threadId, row.id);
    assert.ok(marked.kind === "botchange" && marked.undone);
  } finally {
    f.restore();
  }
});

test("A line the person makes a bot forget is in neither its instructions nor the conversation it is handed next", async () => {
  const f = fake();
  try {
    const e = boot();
    for (const how of ["forget", "saveMemory"]) {
      const bot = await makeBot(e, { name: how });
      const fact = `The staging server is harbor-7 (${how}).`;
      f.work = async (_t, sink) => {
        await tool(e, bot, "bot_remember", { fact });
        sink.text("Looked.");
      };
      await e.call("thread.send", { id: bot.threadId, text: "Look at the staging setup" });
      await until(() => e.store.thread(bot.threadId).turns === 1 && idle(e, bot.threadId), "it looked");
      f.work = (_t, sink) => sink.text("OK.");
      const { lines } = await e.call<{ lines: { id: string }[] }>("bots.memory", { id: bot.id });
      assert.equal(lines.length, 1);
      if (how === "forget") await e.call("bots.forget", { id: bot.id, line: lines[0].id });
      else await e.call("bots.saveMemory", { id: bot.id, had: [lines[0].id], lines: ["The staging server is quay-2."] });
      await e.call("thread.send", { id: bot.threadId, text: "Go on" });
      await until(() => e.store.thread(bot.threadId).turns === 2 && idle(e, bot.threadId), "it answered");
      assert.match(f.texts.at(-1)!.text, /Look at the staging setup/, "it is handed the conversation");
      assert.doesNotMatch(f.texts.at(-1)!.text, /harbor-7/);
      assert.doesNotMatch(f.opened.at(-1)!.soul ?? "", /harbor-7/);
      if (how === "saveMemory") assert.match(f.opened.at(-1)!.soul ?? "", /quay-2/);
    }
  } finally {
    f.restore();
  }
});

test("A paused bot is refused messages in words, starts no work, and hears what came back once it is on again", async () => {
  const gates = new Gates();
  const release = () => gates.open();
  const f = fake(async (_t, sink, _s, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("Heard.");
    await gates.wait();
    sink.text("Report.");
  });
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    await tool(e, bot, "bot_work", { id: "w", project: p.name, title: "Work", brief: "Do some work please." });
    await until(() => taskOf(e, "w").state === "working", "it works");
    await e.call("bots.update", { id: bot.id, paused: true });
    await assert.rejects(e.call("thread.send", { id: bot.threadId, text: "hi" }), /Keel is paused/);
    await tool(e, bot, "bot_work", { id: "next", project: p.name, title: "Next", brief: "Do the next thing please." });
    release();
    await until(() => taskOf(e, "w").state === "done", "the work ended");
    await tick(100);
    assert.equal(taskOf(e, "next").state, "line", "nothing starts while paused");
    assert.equal(f.texts.filter((x) => x.cwd.includes("/bots/")).length, 0, "nothing heard while paused");
    await e.call("bots.update", { id: bot.id, paused: false });
    await until(() => f.texts.filter((x) => x.cwd.includes("/bots/")).length === 1, "heard once on again");
    await until(() => taskOf(e, "next").state === "working", "the line moves on");
    release();
    await until(() => taskOf(e, "next").state === "done", "next ended");
  } finally {
    f.restore();
  }
});

test("In a bot's chat a slash command goes as words: /goal and /reviewer start nothing of their own", async () => {
  const f = fake((_t, sink) => sink.text("ok"));
  try {
    const e = boot();
    const bot = await makeBot(e);
    await e.call("thread.send", { id: bot.threadId, text: "/goal ship it" });
    await until(() => f.texts.length === 1 && idle(e, bot.threadId), "one turn");
    assert.equal(f.texts[0].text.includes("/goal ship it"), true);
    assert.equal(e.store.thread(bot.threadId).goal, undefined);
  } finally {
    f.restore();
  }
});

// Pinning was refused too, before the Bots list had pins: a bot's pin is its chat's own now, and what else a session is sorted by still isn't.
test("A bot's chat can't be deleted, moved, forked, rewound, archived, settled or switched to another model as a session; its unread mark and its pin stay the person's", async () => {
  const f = fake();
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    const id = bot.threadId;
    await assert.rejects(e.call("thread.remove", { id }), /goes only with its bot/);
    await assert.rejects(e.call("thread.move", { id, projectId: p.id }), /goes only with its bot/);
    await assert.rejects(e.call("thread.side", { id }), /goes only with its bot/);
    await assert.rejects(e.call("thread.create", { projectId: p.id, forkOf: id }), /goes only with its bot/);
    for (const patch of [{ archived: true }, { snoozedUntil: Date.now() + 1000 }, { done: true }, { group: "g" }, { access: "full" }, { agent: "@claude:x" }, { model: "x" }]) await assert.rejects(e.call("thread.update", { id, ...patch }), /goes only with its bot/, JSON.stringify(patch));
    await assert.rejects(e.call("swarm.enable", { threadId: id, enabled: true }), /goes only with its bot/);
    const t = await e.call<Thread>("thread.update", { id, unread: false });
    assert.equal(t.unread, false);
    assert.equal((await e.call<Thread>("thread.update", { id, pinned: true })).pinned, true);
    // Its home takes nothing of a project's.
    await assert.rejects(e.call("thread.create", { projectId: bot.projectId }), /bot's own home/);
    await assert.rejects(e.call("project.remove", { id: bot.projectId }), /bot's own home/);
    await assert.rejects(e.call("project.update", { id: bot.projectId, name: "x" }), /bot's own home/);
    await assert.rejects(e.call("project.relocate", { id: bot.projectId, path: dir }), /bot's own home/);
    assert.equal(await e.call("thread.warmNew", { id: "th_x", projectId: bot.projectId }), null);
    await assert.rejects(e.call("project.add", { path: e.store.project(bot.projectId).path }), /bot's own/);
    assert.ok(e.store.threads.some((x) => x.id === id));
  } finally {
    f.restore();
  }
});

test("A bot set to Only reads holds its work not ended at Read only at once, and the session can't be raised", async () => {
  const gates = new Gates();
  const release = () => gates.open();
  const f = fake(async (_t, sink, signal, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("ok");
    await gates.wait(signal);
    sink.text("Report.");
  });
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    await tool(e, bot, "bot_work", { id: "w", project: p.name, title: "Work", brief: "Do some work please." });
    await until(() => sessionsOf(e, taskOf(e, "w").id)[0]?.work !== undefined, "it works");
    const t = sessionsOf(e, taskOf(e, "w").id)[0];
    assert.equal(t.access, "auto");
    await e.call("bots.update", { id: bot.id, limit: "reads" });
    const now = e.store.thread(t.id);
    assert.equal(now.access, "read");
    assert.equal(now.work?.reads, true);
    await assert.rejects(e.call("thread.update", { id: t.id, access: "auto" }), /Keel only reads\. Change it on its page\./);
    // A tool that can't be held to the lower level part-way has its turn stopped (runtime.ts accessChanged): the work ends there.
    release();
    await until(() => taskOf(e, "w").state === "stopped", "ended");
  } finally {
    f.restore();
  }
});

test("Work in a folder with no commits: a bot that only reads works there as it is, one that may change files asks the person first", async () => {
  const f = fake((_t, sink) => sink.text("ok"));
  try {
    const e = boot();
    const bare = realpathSync(mkdtempSync(join(tmpdir(), "lc-bots-bare-")));
    writeFileSync(join(bare, "x.txt"), "x\n");
    const p = await addProject(e, bare);
    const reader = await makeBot(e, { name: "Reader", limit: "reads" });
    const r = said(await tool(e, reader, "bot_work", { id: "look", project: p.name, title: "Look", brief: "Read the folder and say what's in it." }));
    assert.match(r, /own folder/);
    assert.equal(taskOf(e, "look").inFolder, true);
    await until(() => taskOf(e, "look").state === "done", "it read the folder");
    const writer = await makeBot(e, { name: "Writer" });
    const asking = tool(e, writer, "bot_work", { id: "edit", project: p.name, title: "Edit", brief: "Change x.txt to say y." });
    await until(() => e.store.timeline(writer.threadId).some((x) => x.kind === "question" && x.state === "asking"), "it asks the person");
    const q = e.store.timeline(writer.threadId).find((x) => x.kind === "question")!;
    assert.ok(q.kind === "question");
    assert.match(q.questions[0].question, /has no commits yet, so I can't make a copy\. Work in the folder itself\?/);
    await e.call("question.answer", { threadId: writer.threadId, itemId: q.id, answers: { [q.questions[0].question]: "No" } });
    assert.match(said(await asking), /said no, so nothing started/);
    assert.equal(e.store.botTasks.filter((t) => t.botId === writer.id).length, 0);
  } finally {
    f.restore();
  }
});

test("An unknown project is refused with the names of the person's own projects, never a bot's home", async () => {
  const f = fake();
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    await makeBot(e, { name: "Other" });
    const r = await tool(e, bot, "bot_work", { id: "x", project: "Other", title: "X", brief: "Do the thing in there." });
    assert.equal(r.isError, true);
    assert.equal(said(r), `There's no project called “Other”. The projects are: ${p.name}.`);
    const s = said(await tool(e, bot, "bot_status", {}));
    assert.match(s, new RegExp(`The person's projects: ${p.name}\\.`));
  } finally {
    f.restore();
  }
});

test("Stopping work in line takes it out; stopping work going ends it as stopped", async () => {
  let release = () => {};
  const f = fake(async (_t, sink, signal, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("ok");
    await new Promise<void>((r) => {
      release = r;
      signal.addEventListener("abort", () => r());
    });
    sink.text("Report.");
  });
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    await tool(e, bot, "bot_work", { id: "a", project: p.name, title: "A", brief: "Do the first thing please." });
    await tool(e, bot, "bot_work", { id: "b", project: p.name, title: "B", brief: "Do the second thing please." });
    const b = await e.call<BotTask>("bots.stopTask", { taskId: taskOf(e, "b").id });
    assert.equal(b.state, "stopped");
    await until(() => e.runtime.isRunning(sessionsOf(e, taskOf(e, "a").id)[0]?.id ?? ""), "a runs");
    await e.call("bots.stopTask", { taskId: taskOf(e, "a").id });
    await until(() => taskOf(e, "a").state === "stopped", "a ended as stopped");
    assert.equal(resultsIn(e, bot.threadId).filter((x) => x.kind === "result" && x.state === "stopped").length, 2);
    release();
  } finally {
    f.restore();
  }
});

test("Deleting a bot keeps its name and face on its old work, and the record goes with the last of that work", async () => {
  const f = fake((_t, sink) => sink.text("Done."));
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    await tool(e, bot, "bot_remember", { fact: "Something to keep." });
    await tool(e, bot, "bot_work", { id: "w", project: p.name, title: "Work", brief: "Do some work please." });
    await until(() => taskOf(e, "w").state === "done", "the work ended");
    const work = sessionsOf(e, taskOf(e, "w").id)[0];
    await e.call("bots.remove", { id: bot.id });
    assert.ok(!e.store.threads.some((t) => t.id === bot.threadId), "its chat went");
    assert.ok(!e.store.projects.some((x) => x.id === bot.projectId), "its home went");
    const retired = e.store.bot(bot.id);
    assert.ok(retired.retired);
    assert.equal(retired.name, "Keel");
    assert.deepEqual(retired.face, bot.face);
    assert.equal(retired.job, "");
    assert.deepEqual((await import("../src/bot-memory.ts")).botMemory(e.home, bot.id).lines, [], "its memory went");
    await assert.rejects(e.call("bots.update", { id: bot.id, name: "Back" }), /no such bot/);
    await e.call("thread.remove", { id: work.id });
    await until(() => !e.store.bots.some((b) => b.id === bot.id), "the record went with its last work");
    assert.equal(e.store.botTasks.length, 0);
  } finally {
    f.restore();
  }
});

test("Deleting a bot with no work takes it away whole", async () => {
  const f = fake();
  try {
    const e = boot();
    const bot = await makeBot(e);
    await e.call("bots.remove", { id: bot.id });
    assert.equal(e.store.bots.length, 0);
    assert.equal(e.store.projects.length, 0);
    assert.equal(e.store.threads.length, 0);
  } finally {
    f.restore();
  }
});

test("Deleting a work session before it ended tells the bot it is gone, never stopped", async () => {
  let release = () => {};
  const f = fake(async (_t, sink, signal, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("ok");
    await new Promise<void>((r) => {
      release = r;
      signal.addEventListener("abort", () => r());
    });
    sink.text("Report.");
  });
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    await tool(e, bot, "bot_work", { id: "w", project: p.name, title: "Work", brief: "Do some work please." });
    await until(() => e.runtime.isRunning(sessionsOf(e, taskOf(e, "w").id)[0]?.id ?? ""), "it runs");
    await e.call("thread.remove", { id: sessionsOf(e, taskOf(e, "w").id)[0].id });
    assert.equal(taskOf(e, "w").state, "gone");
    assert.equal(taskOf(e, "w").threadId, undefined);
    const r = resultsIn(e, bot.threadId);
    assert.equal(r.length, 1);
    assert.ok(r[0].kind === "result" && r[0].state === "gone");
    release();
  } finally {
    f.restore();
  }
});

/* After a stop at any moment. */

/** A bot with one piece of work that has run to its end, its result not yet put, as an engine that stopped right then left it. */
async function endedUnseen(f: ReturnType<typeof fake>) {
  const e = boot();
  const dir = await repo();
  const p = await addProject(e, dir);
  const bot = await makeBot(e);
  // The bots look away while it runs, as a stopped engine would.
  const idleWas = e.runtime.onIdle;
  e.runtime.onIdle = () => {};
  await tool(e, bot, "bot_work", { id: "w", project: p.name, title: "Work", brief: "Do some work please." });
  await until(() => sessionsOf(e, taskOf(e, "w").id)[0]?.turns === 1 && idle(e, sessionsOf(e, taskOf(e, "w").id)[0].id), "it ran");
  e.runtime.onIdle = idleWas;
  assert.equal(taskOf(e, "w").state, "working");
  assert.equal(resultsIn(e, bot.threadId).length, 0);
  e.store.flush();
  void f;
  return { e, bot };
}

test("Work that ended while the engine was stopping is ended as it starts again, and its result is given once, however often start runs", async () => {
  const f = fake((_t, sink) => sink.text("Report."));
  try {
    const { e, bot } = await endedUnseen(f);
    const again = boot(e.home);
    again.bots.start();
    again.bots.start();
    await until(() => f.texts.filter((x) => x.cwd.includes("/bots/")).length >= 1 && idle(again, bot.threadId), "heard");
    again.bots.start();
    await tick(100);
    assert.equal(resultsIn(again, bot.threadId).length, 1);
    assert.equal(f.texts.filter((x) => x.cwd.includes("/bots/")).length, 1, "given once");
    assert.equal(again.store.botTasks[0].state, "done");
  } finally {
    f.restore();
  }
});

test("A result put just before the engine stopped, with its task not yet marked ended, is not put twice as the engine starts again", async () => {
  const f = fake((_t, sink) => sink.text("Report."));
  try {
    const { e, bot } = await endedUnseen(f);
    const task = taskOf(e, "w");
    // The result logged at once, the task's end never saved (state.json is written a moment later).
    e.store.putItem(bot.threadId, { kind: "result", id: `res_${task.id}`, turn: 0, at: Date.now(), taskId: task.id, title: task.title, state: "done", text: "Report.", heard: true });
    e.store.flush();
    const again = boot(e.home);
    again.bots.start();
    await tick(150);
    assert.equal(resultsIn(again, bot.threadId).length, 1);
    assert.equal(again.store.botTasks[0].state, "done");
    assert.equal(f.texts.filter((x) => x.cwd.includes("/bots/")).length, 0, "a result heard is never given again");
  } finally {
    f.restore();
  }
});

test("Work whose engine stopped before its session got the brief is briefed once as the engine starts again", async () => {
  const f = fake((_t, sink) => sink.text("Report."));
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    // A session made for the work, tagged, never sent its brief: the engine stopped right there.
    const t = await e.call<Thread>("thread.create", { projectId: p.id, agent: "@claude:claude-opus-5-5", title: "Work", worktree: true });
    const task: BotTask = { id: "task_x", botId: bot.id, key: "w", title: "Work", brief: "Do some work please.", projectId: p.id, state: "working", threadId: t.id, createdAt: Date.now(), startedAt: Date.now() };
    e.store.putTask(task);
    e.store.flush();
    const again = boot(e.home);
    again.bots.start();
    again.bots.start();
    await until(() => again.store.botTasks[0].state === "done", "briefed and ended");
    const briefs = f.texts.filter((x) => x.text.includes("Do some work please."));
    assert.equal(briefs.length, 1);
    assert.equal(again.store.thread(t.id).work?.taskId, "task_x", "tagged as the bot's");
    assert.equal(resultsIn(again, bot.threadId).length, 1);
  } finally {
    f.restore();
  }
});

test("Work whose session went while the engine was stopped is gone as it starts again, and the next in line starts", async () => {
  const f = fake((_t, sink) => sink.text("Report."));
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    e.store.putTask({ id: "task_a", botId: bot.id, key: "a", title: "A", brief: "Do A please now.", projectId: p.id, state: "working", threadId: "th_gone", createdAt: 1, startedAt: 1 });
    e.store.putTask({ id: "task_b", botId: bot.id, key: "b", title: "B", brief: "Do B please now.", projectId: p.id, state: "line", createdAt: 2 });
    e.store.flush();
    const again = boot(e.home);
    again.bots.start();
    assert.equal(again.store.botTasks.find((t) => t.id === "task_a")!.state, "gone");
    await until(() => again.store.botTasks.find((t) => t.id === "task_b")!.state === "done", "B ran");
    assert.equal(sessionsOf(again, "task_b").length, 1);
  } finally {
    f.restore();
  }
});

// It asked by itself as the engine started again; a hello costs plan usage, so now only the person's press starts it.
test("A bot made just before the engine stopped, with no turn yet, asks for its job once the person wakes it, not by itself; a home no bot names is taken away", async () => {
  const f = fake((_t, sink) => sink.text("Hello."));
  try {
    const e = boot();
    const runWas = e.runtime.wakeBot.bind(e.runtime);
    e.runtime.wakeBot = () => false;
    const bot = await makeBot(e, { job: "" });
    e.runtime.wakeBot = runWas;
    // A home whose bot was never saved.
    e.store.putProject({ id: "pr_orphan", name: "Lost", path: join(e.home, "bots", "lost", "home"), git: false, kind: "bot", createdAt: 1 });
    e.store.flush();
    const again = boot(e.home);
    again.bots.start();
    await tick(40);
    assert.equal(f.texts.length, 0, "nothing is spent as the engine starts");
    await again.call("bots.hello", { id: bot.id });
    await until(() => f.texts.length === 1, "it asks");
    assert.match(f.texts[0].text, /just made/);
    assert.ok(!again.store.projects.some((p) => p.id === "pr_orphan"));
    assert.ok(again.store.projects.some((p) => p.id === bot.projectId));
  } finally {
    f.restore();
  }
});

/* What the fix round after the review added. */

/** Claude Code that fails the chat's turns that give it what came back while `fail.on` is set. */
function failingWakes() {
  const fail = { on: true };
  const f = fake((t, sink, _s, cwd) => {
    if (cwd.includes("/bots/") && /ha(s|ve) come back/.test(t) && fail.on) return sink.error("It is overloaded now.");
    sink.text(cwd.includes("/bots/") ? "ok" : "Report.");
  });
  const wakes = () => f.texts.filter((x) => /ha(s|ve) come back/.test(x.text)).length;
  return { f, fail, wakes };
}

test("What came back to a chat whose turn then failed before it said a word is not heard: it isn't tried again by itself, and goes once after the chat's next turn that ends well", async () => {
  const { f, fail, wakes } = failingWakes();
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await tool(e, bot, "bot_work", { id: "w", project: p.name, title: "Work", brief: "Do some work please." });
    await until(() => wakes() === 1 && idle(e, bot.threadId) && e.store.thread(bot.threadId).status === "error", "the wake turn failed");
    const [r] = resultsIn(e, bot.threadId);
    assert.ok(r.kind === "result" && !r.heard, "nobody heard it");
    await tick(150);
    assert.equal(wakes(), 1, "no loop of failing turns");
    // What comes back meanwhile waits too: the chat isn't tried again until a turn of it ends well.
    await tool(e, bot, "bot_work", { id: "w2", project: p.name, title: "More work", brief: "Do some more work please." });
    await until(() => resultsIn(e, bot.threadId).length === 2, "the second came back");
    await tick(150);
    assert.equal(wakes(), 1, "not tried while its last turn failed");
    fail.on = false;
    await e.call("thread.send", { id: bot.threadId, text: "Are you there?" });
    await until(() => wakes() === 2 && idle(e, bot.threadId), "given after a turn that ended well");
    assert.ok(resultsIn(e, bot.threadId).every((x) => x.kind === "result" && x.heard), "both, in one turn");
    await e.call("thread.send", { id: bot.threadId, text: "Thanks." });
    await until(() => idle(e, bot.threadId) && f.texts.filter((x) => x.text.includes("Thanks.")).length === 1, "the next turn");
    await tick(50);
    assert.equal(wakes(), 2, "never twice once a turn got through");
  } finally {
    f.restore();
  }
});

test("What a failed wake turn carried is given again as the bot is turned on again, and as the engine starts", async () => {
  const { f, fail, wakes } = failingWakes();
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await tool(e, bot, "bot_work", { id: "w", project: p.name, title: "Work", brief: "Do some work please." });
    await until(() => wakes() === 1 && idle(e, bot.threadId) && e.store.thread(bot.threadId).status === "error", "the wake turn failed");
    e.store.flush();
    // The engine starts again: it tries once more, and that fails too, once.
    const two = boot(e.home);
    two.bots.start();
    await until(() => wakes() === 2 && idle(two, bot.threadId), "tried as it started");
    await tick(100);
    assert.equal(wakes(), 2);
    fail.on = false;
    await two.call("bots.update", { id: bot.id, paused: true });
    await two.call("bots.update", { id: bot.id, paused: false });
    await until(() => wakes() === 3 && idle(two, bot.threadId), "tried as it was turned on");
    const [r] = resultsIn(two, bot.threadId);
    assert.ok(r.kind === "result" && r.heard);
  } finally {
    f.restore();
  }
});

test("Archiving a work session before its work ended ends the work as stopped, the next in line starts, and bringing it back starts nothing", async () => {
  const f = fake(async (t, sink, signal, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("ok");
    // Until it is stopped; a stop that never comes ends it in a while, so a failed check can't keep the test running.
    if (t.includes("first")) await new Promise<void>((r) => (signal.addEventListener("abort", () => r()), setTimeout(r, 10_000).unref()));
    sink.text("Report.");
  });
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await tool(e, bot, "bot_work", { id: "one", project: p.name, title: "First", brief: "Do the first thing please." });
    await tool(e, bot, "bot_work", { id: "two", project: p.name, title: "Second", brief: "Do the second thing please." });
    const first = () => sessionsOf(e, taskOf(e, "one").id)[0];
    await until(() => Boolean(first()) && e.runtime.isRunning(first().id), "the first works");
    await e.call("thread.update", { id: first().id, archived: true });
    assert.equal(taskOf(e, "one").state, "stopped");
    const r = resultsIn(e, bot.threadId).find((x) => x.kind === "result" && x.taskId === taskOf(e, "one").id);
    assert.ok(r?.kind === "result" && r.text === "You archived its session before it ended.");
    await until(() => taskOf(e, "two").state === "done", "the next in line ran");
    await until(() => !e.runtime.isRunning(first().id), "the first rests");
    const turns = f.texts.filter((x) => x.cwd === first().worktree!.path).length;
    await e.call("thread.update", { id: first().id, archived: false });
    await tick(150);
    assert.equal(f.texts.filter((x) => x.cwd === first().worktree!.path).length, turns, "nothing started by itself");
    assert.equal(taskOf(e, "one").state, "stopped");
  } finally {
    f.restore();
  }
});

test("A paused bot's chat runs nothing: an answer to its question is refused in words and the question stays open", async () => {
  const f = fake();
  try {
    const e = boot();
    const bot = await makeBot(e);
    await tool(e, bot, "bot_ask", { question: "Which part first?", options: ["Login", "Tests"] });
    const q = e.store.timeline(bot.threadId).find((x) => x.kind === "question")!;
    await e.call("bots.update", { id: bot.id, paused: true });
    await assert.rejects(e.call("question.answer", { threadId: bot.threadId, itemId: q.id, answers: { "Which part first?": "Login" } }), /Keel is paused\. Turn it on on its page/);
    await assert.rejects(e.call("thread.carryOn", { id: bot.threadId }), /Keel is paused/);
    const now = e.store.item(bot.threadId, q.id);
    assert.ok(now.kind === "question" && now.state === "asking");
    assert.equal(f.texts.length, 0);
  } finally {
    f.restore();
  }
});

test("No session is moved or brought in into a bot's home", async () => {
  const f = fake();
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    const t = await e.call<Thread>("thread.create", { projectId: p.id });
    await assert.rejects(e.call("thread.move", { id: t.id, projectId: bot.projectId }), /bot's own home/);
    assert.equal(e.store.thread(t.id).projectId, p.id);
    await assert.rejects(e.call("sessions.import", { projectId: bot.projectId, tool: "claude", id: "s-1" }), /bot's own home/);
  } finally {
    f.restore();
  }
});

test("Work that would change a folder with no commits waits while another session works there without a copy: one writer at a time", async () => {
  const gates = new Gates();
  const f = fake(async (t, sink, signal, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("ok");
    if (t.includes("hold on")) await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const e = boot();
    const bare = realpathSync(mkdtempSync(join(tmpdir(), "lc-bots-bare-")));
    const p = await addProject(e, bare);
    const mine = await e.call<Thread>("thread.create", { projectId: p.id, title: "My own work" });
    await e.call("thread.send", { id: mine.id, text: "hold on" });
    await until(() => e.runtime.isRunning(mine.id), "the person's session works");
    const bot = await makeBot(e);
    const asking = tool(e, bot, "bot_work", { id: "edit", project: p.name, title: "Edit", brief: "Change x.txt to say y." });
    await until(() => e.store.timeline(bot.threadId).some((x) => x.kind === "question" && x.state === "asking"), "it asks the person");
    const q = e.store.timeline(bot.threadId).find((x) => x.kind === "question")!;
    assert.ok(q.kind === "question");
    await e.call("question.answer", { threadId: bot.threadId, itemId: q.id, answers: { [q.questions[0].question]: "Yes, in the folder" } });
    assert.match(said(await asking), /waits in line after “My own work”/);
    assert.equal(taskOf(e, "edit").state, "line");
    assert.equal(taskOf(e, "edit").after, `After “My own work” in ${p.name}`);
    gates.open();
    await until(() => taskOf(e, "edit").state === "done", "it ran once the folder was free");
  } finally {
    // A wait left open by a failed check would keep the test running.
    gates.open();
    f.restore();
  }
});

test("Work says how many files you changed and haven't committed are not in its copy", async () => {
  const f = fake((_t, sink) => sink.text("Done."));
  try {
    const e = boot();
    const dir = await repo();
    writeFileSync(join(dir, "a.txt"), "mine\n");
    writeFileSync(join(dir, "new.txt"), "mine\n");
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    const r = said(await tool(e, bot, "bot_work", { id: "w", project: p.name, title: "Work", brief: "Do some work please." }));
    assert.match(r, / 2 files the person changed and hasn't committed aren't in the copy\./);
    await until(() => taskOf(e, "w").left === 2, "the count is kept on the work");
  } finally {
    f.restore();
  }
});

test("Work never starts in the person's folder when no copy could be made after all: it fails in words and its session goes", async () => {
  const f = fake((_t, sink) => sink.text("Done."));
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    // The folder loses its repository between the look for a commit and the copy, so the copy falls back to the folder itself.
    const api = (e.bots as unknown as { api: Parameters<Engine["bots"]["bind"]>[0] }).api;
    e.bots.bind({ ...api, call: async (method, params) => (method === "thread.create" && rmSync(join(dir, ".git"), { recursive: true, force: true }), api.call(method, params)) });
    await tool(e, bot, "bot_work", { id: "w", project: p.name, title: "Work", brief: "Do some work please." });
    await until(() => taskOf(e, "w").state === "failed", "it failed");
    assert.match(resultsIn(e, bot.threadId)[0].kind === "result" ? (resultsIn(e, bot.threadId)[0] as { text: string }).text : "", /No copy of the project could be made/);
    await tick(100);
    assert.ok(!f.texts.some((x) => x.cwd === dir), "nothing ran in the folder");
    assert.equal(e.store.threads.filter((t) => t.projectId === p.id).length, 0, "its session went");
  } finally {
    f.restore();
  }
});

test("Deleting a bot stops the work it has going", async () => {
  const f = fake(async (_t, sink, signal, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("ok");
    await new Promise<void>((r) => (signal.addEventListener("abort", () => r()), setTimeout(r, 10_000).unref()));
    sink.text("Report.");
  });
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await tool(e, bot, "bot_work", { id: "w", project: p.name, title: "Work", brief: "Do some work please." });
    const work = () => sessionsOf(e, taskOf(e, "w").id)[0];
    await until(() => Boolean(work()) && e.runtime.isRunning(work().id), "it works");
    await e.call("bots.remove", { id: bot.id });
    await until(() => !e.runtime.isRunning(work().id), "its work stopped");
    assert.equal(taskOf(e, "w").state, "stopped");
  } finally {
    f.restore();
  }
});

test("A bot's chat that carries on when its usage window reopens hears what came back once that turn ends", async () => {
  const f = fake((_t, sink) => sink.text("ok"));
  try {
    const e = boot();
    const bot = await makeBot(e);
    e.store.setSettings({ resumeAtReset: true });
    e.store.patchThread(bot.threadId, { status: "limited", limit: { message: "Out of usage", until: Date.now() - 120_000, provider: "claude" }, turns: 1 });
    e.store.putItem(bot.threadId, { kind: "result", id: "res_x", turn: 1, at: 1, taskId: "x", title: "Work", state: "done", text: "Report." });
    e.runtime.resumeLimited();
    await until(() => f.texts.length === 2 && idle(e, bot.threadId), "it carried on, then heard it");
    assert.match(f.texts[0].text, /^Continue where you left off/);
    assert.match(f.texts[1].text, /has come back/);
    const r = e.store.item(bot.threadId, "res_x");
    assert.ok(r.kind === "result" && r.heard);
    assert.ok(!e.store.timeline(bot.threadId).some((x) => x.kind === "user"), "nothing reads as the person's");
  } finally {
    f.restore();
  }
});

test("The engine refuses a second bot of one name, whatever its capitals and spaces, on a rename too, and gives a deleted bot's name again", async () => {
  const f = fake();
  try {
    const e = boot();
    const gull = await within(makeBot(e, { name: "Gull" }), "the first bot");
    const keel = await within(makeBot(e, { name: "Keel" }), "the second bot");
    await assert.rejects(makeBot(e, { name: " gull " }), /You already have a bot with this name\./);
    assert.equal(e.store.bots.length, 2, "nothing was made for it");
    await assert.rejects(e.call("bots.update", { id: keel.id, name: "GULL" }), /You already have a bot with this name\./);
    assert.equal(e.store.bot(keel.id).name, "Keel");
    await e.call("bots.update", { id: gull.id, name: "GULL" });
    assert.equal(e.store.bot(gull.id).name, "GULL", "its own name with other capitals is its own");
    await within(e.call("bots.remove", { id: gull.id }), "the delete");
    const again = await within(makeBot(e, { name: "Gull" }), "the name used again");
    assert.equal(again.name, "Gull");
  } finally {
    f.restore();
  }
});

for (const [how, press] of [
  ["a bot deleted", (e: Engine, bot: Bot) => e.call("bots.remove", { id: bot.id })],
  ["work stopped from its card", (e: Engine) => e.call("bots.stopTask", { taskId: e.store.botTasks[0].id })],
] as const)
  test(`No session and no copy is left of ${how} while the work's copy is being made`, async () => {
    const f = fake();
    try {
      const e = boot();
      const p = await addProject(e, await repo());
      const bot = await makeBot(e);
      let made: string | undefined;
      let gone = false;
      e.store.on((x) => {
        if (x.type === "thread" && x.thread.projectId === p.id) made = x.thread.worktree?.path;
        if (x.type === "thread.removed" && made) gone = true;
      });
      // Pressed in the moment the copy is being made.
      const api = e.bots.a;
      let pressed: Promise<unknown> | undefined;
      e.bots.bind({ ...api, call: (method, params) => {
        const r = api.call(method, params);
        if (method === "thread.create") pressed = press(e, bot);
        return r;
      } });
      await tool(e, bot, "bot_work", { id: "links", project: p.id, title: "Check links", brief: "Check every link there is." });
      await until(() => pressed !== undefined, "the copy to be on its way");
      await pressed;
      await until(() => gone, "the session made for it to go again");
      assert.ok(made && !existsSync(made), "its copy is gone too");
      assert.equal(e.store.threads.filter((t) => t.projectId === p.id).length, 0);
      assert.ok(e.store.botTasks.every((t) => t.state === "stopped" && !t.threadId));
      assert.ok(!f.texts.some((x) => x.cwd === made), "and no turn ran there");
    } finally {
      f.restore();
    }
  });

test("Work whose file can't be copied to its session says so and leaves no session behind, and the next piece starts", { skip: process.getuid?.() === 0 && "root writes anywhere" }, async () => {
  const f = fake();
  const e = boot();
  const at = join(e.home, "attachments");
  try {
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await e.call("bots.addFile", { id: bot.id, name: "prices.csv", data: Buffer.from("tea,3\n").toString("base64") });
    mkdirSync(at, { recursive: true });
    chmodSync(at, 0o500);
    await tool(e, bot, "bot_work", { id: "a", project: p.id, title: "Do A", brief: "Do the thing A now.", files: ["prices.csv"] });
    await tool(e, bot, "bot_work", { id: "b", project: p.id, title: "Do B", brief: "Do the thing B now." });
    await until(() => taskOf(e, "b").state === "done", "the second piece to be done");
    assert.equal(taskOf(e, "a").state, "failed");
    const res = resultsIn(e, bot.threadId)[0];
    assert.equal(res.kind === "result" && res.text, "It didn't start: “prices.csv” couldn't be copied for it. Check that this computer's disk has room.");
    await until(() => e.store.threads.filter((t) => t.projectId === p.id).length === 1, "only the second piece's session to be left");
  } finally {
    chmodSync(at, 0o700);
    f.restore();
  }
});

test("A bot's work whose team's work waits on the person isn't told as done: it says what is asked, and ends once that is settled", async () => {
  const f = fake((_t, sink) => sink.text("Handed it to a team."));
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await tool(e, bot, "bot_work", { id: "a", project: p.id, title: "Do A", brief: "Do the thing A now." });
    await until(() => e.store.threads.some((t) => t.id === taskOf(e, "a").threadId), "its session");
    const id = taskOf(e, "a").threadId!;
    e.store.patchThread(id, { teamAsks: "You and @year changed the same place in a.txt." });
    await until(() => f.texts.length === 1 && idle(e, id) && e.store.thread(id).turns > 0, "its turn over");
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(taskOf(e, "a").state, "working");
    assert.equal(taskWords(taskOf(e, "a"), e.store.thread(id)), "Asks you");
    assert.match(JSON.stringify(await tool(e, bot, "bot_status", {})), /its team's work waits on the person: You and @year changed the same place in a\.txt\./);
    e.store.patchThread(id, { teamAsks: undefined });
    e.runtime.onIdle?.(id);
    await until(() => taskOf(e, "a").state === "done", "the work to end");
  } finally {
    f.restore();
  }
});

for (const [how, press] of [
  ["Stop on its card", (e: Engine) => e.call("bots.stopTask", { taskId: e.store.botTasks[0].id })],
  ["deleting its bot", (e: Engine, bot: Bot) => e.call("bots.remove", { id: bot.id })],
] as const)
  test(`The agent that work left running after its turn ends with ${how}`, async () => {
    const f = fake((_t, sink) => {
      sink.tool({ key: "a", tool: "Task", toolKind: "task", title: "Look around", status: "done", agent: { name: "Explore", state: "running", background: true } } as never);
      sink.text("Sent an agent to look.");
    });
    try {
      const e = boot();
      const p = await addProject(e, await repo());
      const bot = await makeBot(e);
      await tool(e, bot, "bot_work", { id: "a", project: p.id, title: "Do A", brief: "Do the thing A now." });
      const id = () => taskOf(e, "a").threadId!;
      await until(() => f.texts.length === 1 && idle(e, id()) && e.store.thread(id()).agentsAtWork === 1, "its turn over and its agent at work");
      const session = id();
      await press(e, bot);
      await until(() => !e.store.thread(session).agentsAtWork, "the agent to end");
      const row = e.store.timeline(session).find((x) => x.kind === "tool" && x.agent);
      assert.equal(row?.kind === "tool" && row.agent?.state, "stopped");
    } finally {
      f.restore();
    }
  });

test("A bot deleted while its work's turn goes stops the agent that turn had sent off too, once the turn has ended", async () => {
  const f = fake(async (_t, sink, signal) => {
    sink.tool({ key: "a", tool: "Task", toolKind: "task", title: "Look around", status: "done", agent: { name: "Explore", state: "running", background: true } } as never);
    await new Promise<void>((done) => signal.addEventListener("abort", () => setTimeout(done, 50), { once: true }));
  });
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await tool(e, bot, "bot_work", { id: "a", project: p.id, title: "Do A", brief: "Do the thing A now." });
    await until(() => Boolean(taskOf(e, "a").threadId) && e.store.threads.find((t) => t.id === taskOf(e, "a").threadId)?.agentsAtWork === 1, "its agent at work");
    const session = taskOf(e, "a").threadId!;
    await e.call("bots.remove", { id: bot.id });
    await until(() => idle(e, session) && !e.store.thread(session).agentsAtWork, "the turn and the agent to end");
    const row = e.store.timeline(session).find((x) => x.kind === "tool" && x.agent);
    assert.equal(row?.kind === "tool" && row.agent?.state, "stopped");
  } finally {
    f.restore();
  }
});

test("Work asked for again by the name of work that ended starts nothing, and the bot is told a free name to use; while the first still works it isn't", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal) => (await gates.wait(signal), sink.text("Done.")));
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    const ask = async (id: string) => said(await tool(e, bot, "bot_work", { id, project: p.id, title: "Check links", brief: "Check every link there is." }));
    await ask("check-links");
    await until(() => f.texts.length === 1, "its turn");
    assert.doesNotMatch(await ask("check-links"), /new id/);
    for (let i = 0; i < 6; i++) gates.open();
    await until(() => taskOf(e, "check-links").state === "done", "it to be done");
    assert.match(await ask("check-links"), /nothing new started: .* To do it again, call bot_work with a new id, such as check-links-2\.$/);
    assert.equal(e.store.botTasks.length, 1);
    await ask("check-links-2");
    await until(() => taskOf(e, "check-links-2").state === "done", "the second to be done");
    assert.match(await ask("check-links"), /such as check-links-3\.$/, "a name that is taken isn't offered");
    const long = "a".repeat(40);
    await ask(long);
    await until(() => taskOf(e, long).state === "done", "the third to be done");
    assert.match(await ask(long), new RegExp(`such as ${"a".repeat(38)}-2\\.$`), "never longer than an id may be");
  } finally {
    f.restore();
  }
});
