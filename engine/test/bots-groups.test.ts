/*
  Group chats (engine/src/bot-groups.ts): a lead bot and one helper in one project. Making one, the plan card and only the
  person's Start, Stop and Go on, ending and Undo, the 20-message hold, and what deleting the lead or the project does.
  Claude Code is faked (bots-stand-in.ts); the repositories are throwaway ones. Run with
  `node --test engine/test/bots-groups.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BotGroup, Snapshot } from "../../contracts/src/index.ts";
import { GROUP_BETWEEN_MAX } from "../../contracts/src/index.ts";
import { GO_ON } from "../src/bot-groups.ts";
import { addProject, bootWithGroups as boot, both, fake, Gates, helperOnly, makeBot, makeGroup, planIn, repo, resultsIn, sessionsOf, tick, until, type Engine } from "./bots-stand-in.ts";

const said = (r: { content: { type: string; text?: string }[] }) => r.content.map((c) => c.text ?? "").join("\n");
const idle = (e: Engine, id: string) => !e.runtime.isRunning(id);
const group = (e: Engine, id: string) => e.store.botGroup(id);
const tasksOf = (e: Engine, g: BotGroup) => e.store.botTasks.filter((t) => t.groupId === g.id);
const notes = (e: Engine, g: BotGroup) => e.store.timeline(g.threadId).flatMap((x) => (x.kind === "groupnote" ? [x.text] : []));
/** Chats run in the bot's home; work runs in a copy of the repository. */
const inChat = (cwd: string) => cwd.includes("/bots/");

/** An engine with a project and a bot, and a group made and its first turn over. */
async function rig() {
  const e = boot();
  const dir = await repo();
  const p = await addProject(e, dir);
  const bot = await makeBot(e);
  const g = await makeGroup(e, bot, p.id);
  await until(() => e.store.thread(g.threadId).turns === 1 && idle(e, g.threadId), "the lead answered the person's first message");
  return { e, dir, p, bot, g };
}

test("Making a group gives a chat of the lead's in its hidden home, named by the first words, where the person's message is theirs", async () => {
  const f = fake((_t, sink) => sink.text("Here is my plan."));
  try {
    const { e, bot, g } = await rig();
    const chat = e.store.thread(g.threadId);
    assert.equal(chat.bot, bot.id);
    assert.equal(chat.room, g.id);
    assert.equal(chat.projectId, bot.projectId, "in the lead's home");
    assert.equal(chat.access, "read");
    assert.equal(g.name, "Fix the login form");
    assert.equal(chat.title, g.name);
    assert.equal(g.state, "on");
    assert.equal(g.between, 0);
    const first = e.store.timeline(g.threadId).find((x) => x.kind === "user");
    assert.ok(first?.kind === "user" && first.from === undefined, "the person's own message");
    assert.ok(inChat(f.texts[0].cwd));
    assert.equal(e.store.botTasks.length, 0, "nothing started");
    const s = await e.call<Snapshot>("state.get", {});
    assert.deepEqual(s.botGroups?.map((x) => x.id), [g.id]);
  } finally {
    f.restore();
  }
});

test("A group's name keeps the person's first words as they wrote them, a code name's lower case included", async () => {
  const f = fake();
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    const g = await makeGroup(e, bot, p.id, "format() in tide.js shows the wrong times");
    assert.equal(g.name, "format() in tide.js shows");
    assert.equal(e.store.thread(g.threadId).title, "format() in tide.js shows");
  } finally {
    f.restore();
  }
});

test("A group can't be made with a paused lead, or in a project that isn't the person's own", async () => {
  const f = fake();
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e, { name: "Pilot" });
    await assert.rejects(makeGroup(e, bot, bot.projectId), /project of yours/);
    await e.call("bots.update", { id: bot.id, paused: true });
    await assert.rejects(makeGroup(e, bot, p.id), /Pilot is paused\. Turn it on first\./);
    assert.equal(e.store.botGroups.length, 0);
    assert.equal(e.store.threads.filter((t) => t.room).length, 0);
  } finally {
    f.restore();
  }
});

test("Only the person starts a group's work: a plan starts nothing, and no tool in the group chat can start, land or change the job", async () => {
  const f = fake();
  try {
    const { e, p, bot, g } = await rig();
    assert.match(said(await planIn(e, g, both)), /sees the card with Start/);
    await tick(80);
    assert.equal(group(e, g.id).state, "plan");
    assert.equal(e.store.botTasks.length, 0, "a plan starts nothing");
    assert.ok(e.store.timeline(g.threadId).some((x) => x.kind === "groupplan" && x.planId === group(e, g.id).plan!.id));
    for (const tool of ["bot_work", "bot_job", "bot_remember", "bot_forget"]) {
      const r = await e.bots.call(g.threadId, tool, { id: "x", project: p.name, title: "X", brief: "Do the thing please.", job: "Other job.", fact: "A fact." });
      assert.equal(r.isError, true, tool);
      assert.match(said(r), /isn't used in a group chat/, tool);
    }
    assert.equal(e.store.botTasks.length, 0);
    assert.equal(e.store.bot(bot.id).job, "Look after the tests.");
    assert.equal(e.store.bot(bot.id).version, 1);
    // Start is the person's press, here, and nowhere else.
    await e.call("botGroups.start", { id: g.id });
    assert.equal(tasksOf(e, g).length, 2);
  } finally {
    f.restore();
  }
});

test("Pressing Start twice gives the same tasks, one per row with work, each with a row in the chat", async () => {
  const f = fake();
  try {
    const { e, g } = await rig();
    await planIn(e, g, both);
    const [a, b] = await Promise.all([e.call<BotGroup>("botGroups.start", { id: g.id }), e.call<BotGroup>("botGroups.start", { id: g.id })]);
    assert.equal(a.plan?.started !== undefined, true);
    assert.equal(b.plan?.started, a.plan?.started);
    await e.call("botGroups.start", { id: g.id });
    const tasks = tasksOf(e, g);
    assert.deepEqual(tasks.map((t) => [t.helper ?? false, t.planId]).sort(), [[false, a.plan!.id], [true, a.plan!.id]]);
    assert.equal(e.store.timeline(g.threadId).filter((x) => x.kind === "work").length, 2);
    assert.equal(notes(e, g).filter((n) => n === "You pressed Start.").length, 1);
    // The chat reads the press first, then the work it started.
    const items = e.store.timeline(g.threadId);
    const note = items.findIndex((x) => x.kind === "groupnote" && x.text === "You pressed Start.");
    assert.ok(items.every((x, i) => x.kind !== "work" || i > note), "the note comes before the work rows");
  } finally {
    f.restore();
  }
});

test("Start is refused with no plan, and with every row with work left out; a row left out starts nothing", async () => {
  const f = fake();
  try {
    const { e, g } = await rig();
    await assert.rejects(e.call("botGroups.start", { id: g.id }), /no plan waiting/);
    await planIn(e, g, helperOnly);
    await e.call("botGroups.row", { id: g.id, row: "helper", out: true });
    assert.ok(notes(e, g).includes("The helper is left out."));
    await assert.rejects(e.call("botGroups.start", { id: g.id }), /nothing to start/);
    await e.call("botGroups.row", { id: g.id, row: "helper", out: false });
    await planIn(e, g, both);
    await e.call("botGroups.row", { id: g.id, row: "helper", out: true });
    await e.call("botGroups.start", { id: g.id });
    assert.deepEqual(tasksOf(e, g).map((t) => t.helper ?? false), [false], "only the lead's row started");
  } finally {
    f.restore();
  }
});

test("A started plan can't change: its rows can't be left out, and a new group_plan makes a new plan beside it", async () => {
  const f = fake();
  try {
    const { e, g } = await rig();
    await planIn(e, g, helperOnly);
    await e.call("botGroups.start", { id: g.id });
    const first = group(e, g.id).plan!;
    await assert.rejects(e.call("botGroups.row", { id: g.id, row: "helper", out: true }), /no plan waiting/);
    await planIn(e, g, { helper: { part: "Adds a test", title: "Add a test", brief: "Add a test for the login form." } });
    const next = group(e, g.id).plan!;
    assert.notEqual(next.id, first.id);
    assert.equal(next.started, undefined);
    assert.equal(group(e, g.id).state, "plan");
    assert.ok(tasksOf(e, g).every((t) => t.planId === first.id && t.title === "Fix the login"), "the started plan's work is as it was");
    assert.equal(e.store.timeline(g.threadId).filter((x) => x.kind === "groupplan").length, 2);
  } finally {
    f.restore();
  }
});

test("group_plan checks its rows: a part, a title with a brief of 10 to 8,000 characters, and work on at least one row", async () => {
  const f = fake();
  try {
    const { e, g } = await rig();
    for (const rows of [{ lead: { part: "" } }, { helper: { part: "x".repeat(121), title: "T", brief: "A long enough brief." } }, { helper: { part: "Fix", title: "Fix", brief: "short" } }, { helper: { part: "Fix", brief: "A brief with no title." } }, { lead: { part: "Only plans" } }])
      assert.equal((await planIn(e, g, rows as never)).isError, true, JSON.stringify(rows));
    assert.equal(group(e, g.id).plan, undefined);
  } finally {
    f.restore();
  }
});

test("Stop holds the group's work without ending it, stops the turn going, keeps work in line in line, and Go on carries it on", async () => {
  const gates = new Gates();
  const f = fake(async (t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    if (t.includes(GO_ON)) return sink.text("Finished it.");
    await gates.wait(signal);
    if (signal.aborted) return;
    sink.text("Done.");
  });
  try {
    const { e, g } = await rig();
    await planIn(e, g, helperOnly);
    await e.call("botGroups.start", { id: g.id });
    const task = () => tasksOf(e, g)[0];
    await until(() => Boolean(task().threadId) && e.runtime.isRunning(task().threadId!), "the helper works");
    await e.call("botGroups.stop", { id: g.id });
    assert.equal(group(e, g.id).state, "held");
    assert.equal(group(e, g.id).heldBy, "you");
    await until(() => idle(e, task().threadId!), "its turn stopped");
    await tick(80);
    assert.equal(task().state, "working", "held, not ended");
    assert.equal(task().held, true);
    assert.equal(resultsIn(e, g.threadId).length, 0);
    assert.ok(notes(e, g).includes("Stopped by you."));
    // Start again changes nothing: the plan was started.
    await e.call("botGroups.start", { id: g.id });
    assert.equal(tasksOf(e, g).length, 1);
    await e.call("botGroups.goOn", { id: g.id });
    assert.equal(group(e, g.id).state, "on");
    assert.ok(notes(e, g).includes("Going on."));
    await until(() => task().state === "done", "it carried on and ended");
    assert.ok(f.texts.some((x) => x.text.includes(GO_ON)), "told to go on from where it stopped");
    assert.equal(task().held, undefined);
    await until(() => resultsIn(e, g.threadId).length === 1, "its result came back");
  } finally {
    f.restore();
  }
});

test("After 20 messages between bots the group holds and says so; the person writing in the group starts the count again", async () => {
  const f = fake();
  try {
    const { e, g } = await rig();
    e.store.putBotGroup({ ...group(e, g.id), between: GROUP_BETWEEN_MAX - 2 });
    await planIn(e, g, helperOnly);
    await e.call("botGroups.start", { id: g.id });
    // The brief is one, the result given to the lead the other.
    await until(() => group(e, g.id).state === "held", "it held");
    assert.equal(group(e, g.id).heldBy, "count");
    assert.equal(group(e, g.id).between, GROUP_BETWEEN_MAX);
    assert.ok(notes(e, g).includes("Stopped after 20 messages between bots. Go on when you're ready."));
    await until(() => idle(e, g.threadId), "the lead's turn ended");
    await e.call("thread.send", { id: g.threadId, text: "Thanks, what next?" });
    await until(() => group(e, g.id).between === 0, "the count starts again");
    e.store.putBotGroup({ ...group(e, g.id), between: 5 });
    await until(() => idle(e, g.threadId), "the lead answered");
    await e.call("botGroups.goOn", { id: g.id });
    assert.equal(group(e, g.id).state, "on");
    assert.equal(group(e, g.id).between, 0, "going on after the count's hold starts it again");
  } finally {
    f.restore();
  }
});

test("Ending a group stops its unfinished work for good with no result in its closed chat; Undo brings the chat back and not the work", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, g } = await rig();
    await planIn(e, g, both);
    await e.call("botGroups.start", { id: g.id });
    await until(() => tasksOf(e, g).some((t) => t.threadId && e.runtime.isRunning(t.threadId)), "work goes");
    const ended = await e.call<BotGroup>("botGroups.end", { id: g.id });
    assert.ok(ended.ended);
    assert.ok(tasksOf(e, g).every((t) => t.state === "stopped"), JSON.stringify(tasksOf(e, g)));
    await tick(80);
    assert.equal(resultsIn(e, g.threadId).length, 0, "the chat is closed");
    await assert.rejects(e.call("thread.send", { id: g.threadId, text: "Hello?" }), /This group was ended/);
    await assert.rejects(e.call("botGroups.stop", { id: g.id }), /This group was ended/);
    const back = await e.call<BotGroup>("botGroups.undoEnd", { id: g.id });
    assert.equal(back.ended, undefined);
    assert.equal(back.state, "on");
    assert.ok(tasksOf(e, g).every((t) => t.state === "stopped"), "the stopped work stays stopped");
    assert.match(notes(e, g).at(-1)!, /stays stopped/);
  } finally {
    f.restore();
  }
});

test("Deleting a group's only bot ends the group, stops its work, and takes its chat with its home", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, bot, g } = await rig();
    await planIn(e, g, helperOnly);
    await e.call("botGroups.start", { id: g.id });
    await until(() => tasksOf(e, g).some((t) => t.threadId && e.runtime.isRunning(t.threadId)), "work goes");
    await e.call("bots.remove", { id: bot.id });
    assert.ok(group(e, g.id).ended, "the group ended");
    assert.ok(!e.store.threads.some((t) => t.id === g.threadId), "its chat went with the home");
    assert.ok(tasksOf(e, g).every((t) => t.state === "stopped"));
    assert.equal(sessionsOf(e, tasksOf(e, g)[0].id).length, 1, "its work stays under Sessions");
    await assert.rejects(e.call("botGroups.undoEnd", { id: g.id }), /lead was deleted/);
  } finally {
    f.restore();
  }
});

test("Removing the project a group works in ends the group, and its chat says so", async () => {
  const f = fake();
  try {
    const { e, p, g } = await rig();
    await e.call("project.remove", { id: p.id });
    await until(() => group(e, g.id).ended !== undefined, "it ended");
    assert.ok(notes(e, g).includes("Its project was removed, so the group ended."));
  } finally {
    f.restore();
  }
});

test("Renaming a group renames its chat and says so; a name too long is refused", async () => {
  const f = fake();
  try {
    const { e, g } = await rig();
    await e.call("botGroups.update", { id: g.id, name: "Login fix" });
    assert.equal(group(e, g.id).name, "Login fix");
    assert.equal(e.store.thread(g.threadId).title, "Login fix");
    assert.ok(notes(e, g).includes("Renamed to “Login fix”."));
    await assert.rejects(e.call("botGroups.update", { id: g.id, name: "x".repeat(61) }), /1 to 60/);
  } finally {
    f.restore();
  }
});

test("The Start box's facts say how many files aren't committed, or that a folder with no commits is worked in itself", async () => {
  const f = fake();
  try {
    const { e, dir, g } = await rig();
    const { writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    writeFileSync(join(dir, "a.txt"), "changed\n");
    assert.deepEqual(await e.call("botGroups.facts", { id: g.id }), { left: 1, noCommits: false });
  } finally {
    f.restore();
  }
});

test("Two sessions made in the same moment each get a copy of their own: the second copy's branch isn't refused as taken", async () => {
  const f = fake();
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    // Ids made in one millisecond share their first eight characters, the time, which names a copy's branch.
    const a = await e.call<{ worktree?: { branch: string } }>("thread.create", { id: "th_mxsame0001ab", projectId: p.id, agent: "@claude:claude-opus-5-5", worktree: true });
    const b = await e.call<{ worktree?: { branch: string } }>("thread.create", { id: "th_mxsame0002cd", projectId: p.id, agent: "@claude:claude-opus-5-5", worktree: true });
    assert.ok(a.worktree && b.worktree);
    assert.notEqual(a.worktree.branch, b.worktree.branch);
  } finally {
    f.restore();
  }
});
