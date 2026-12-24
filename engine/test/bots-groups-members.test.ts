/*
  Groups of more than one bot (engine/src/bot-groups.ts with bots.ts): making one with up to six bots and the helper, groups
  saved before members loading as they were, the plan card with a row per bot, own job first, results heard by the lead whoever
  did the work, taking a bot out and bringing one in (the lead handed over), Try again, Use a helper, deleting a bot, pausing
  one, and work out of plan said by name. Claude Code is faked (bots-stand-in.ts). Run with
  `node --test engine/test/bots-groups-members.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bot, BotGroup, EngineEvent } from "../../contracts/src/index.ts";
import { BY_HELPER, clockOf, LEAD_PART, NOT_NEEDED, TAKEN_OUT } from "../src/bot-groups.ts";
import { Store } from "../src/store.ts";
import { addProject, bootWithGroups as boot, fake, Gates, makeBot, makeGroup, planIn, repo, resultsIn, tick, until, within, type Engine } from "./bots-stand-in.ts";

const said = (r: { content: { type: string; text?: string }[] }) => r.content.map((c) => c.text ?? "").join("\n");
const idle = (e: Engine, id: string) => !e.runtime.isRunning(id);
const group = (e: Engine, id: string) => e.store.botGroup(id);
const tasksOf = (e: Engine, g: BotGroup) => e.store.botTasks.filter((t) => t.groupId === g.id);
const notes = (e: Engine, g: BotGroup) => e.store.timeline(group(e, g.id).threadId).flatMap((x) => (x.kind === "groupnote" ? [x] : []));
const noteTexts = (e: Engine, g: BotGroup) => notes(e, g).map((x) => x.text);
const inChat = (cwd: string) => cwd.includes("/bots/");
const COME_BACK = /group's work ha(s|ve) come back/;

/** An engine with a project, three bots (Pilot leads, Keel and Gull), and a group of them made, its first turn over. */
async function rig(o: { helper?: boolean; gull?: boolean } = {}) {
  const e = boot();
  const dir = await repo();
  const p = await addProject(e, dir);
  const pilot = await makeBot(e, { name: "Pilot", job: "Plan the work and keep it moving." });
  const keel = await makeBot(e, { name: "Keel", job: "Look after the tests." });
  const gull = await makeBot(e, { name: "Gull", job: "Read pull requests.", limit: "reads" });
  const g = await makeGroup(e, pilot, p.id, "Fix the login form and add a test", { others: o.gull === false ? [keel] : [keel, gull], helper: o.helper ?? false });
  await until(() => e.store.thread(g.threadId).turns === 1 && idle(e, g.threadId), "the lead answered the person's first message");
  return { e, dir, p, pilot, keel, gull, g };
}
const keelRow = { bot: "Keel", part: "Fixes the login", title: "Fix the login", brief: "Fix the login form so it works." };

test("A group can be made with up to six bots and the helper: the first picked leads, the others follow in order, and it needs one more than its lead", async () => {
  const f = fake();
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const bots: Bot[] = [];
    for (const name of ["Pilot", "Keel", "Gull", "Tern", "Wren", "Rook", "Skua"]) bots.push(await makeBot(e, { name }));
    const [pilot, keel, gull] = bots;
    const g = await makeGroup(e, pilot, p.id, "Fix the login form", { others: [gull, keel], helper: true });
    assert.deepEqual(g.members, [pilot.id, gull.id, keel.id]);
    assert.equal(g.leadId, pilot.id);
    assert.equal(g.helper, true);
    const two = await makeGroup(e, keel, p.id, "Tidy the readme", { others: [gull] });
    assert.equal(two.helper, false, "with other bots the helper is in only when picked");
    const old = await makeGroup(e, keel, p.id, "Tidy the tests");
    assert.deepEqual([old.members, old.helper], [[keel.id], true], "a lead alone has the helper, as groups first had");
    await assert.rejects(makeGroup(e, pilot, p.id, "Too many", { others: bots.slice(1) }), /6 bots at most/);
    await assert.rejects(makeGroup(e, pilot, p.id, "Twice", { others: [keel, keel] }), /Pick each bot once/);
    await assert.rejects(makeGroup(e, pilot, p.id, "Itself", { others: [pilot] }), /Pick each bot once/);
    await assert.rejects(makeGroup(e, pilot, p.id, "Alone", { helper: false }), /needs one more/);
    assert.equal(e.store.botGroups.length, 3);
  } finally {
    f.restore();
  }
});

test("A group saved before groups had members loads as its lead alone, its plan's lead row read as the lead's own", async () => {
  const f = fake();
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const pilot = await makeBot(e, { name: "Pilot" });
    const g = await makeGroup(e, pilot, p.id);
    await until(() => idle(e, g.threadId), "the first turn ended");
    const { members: _m, ...was } = group(e, g.id);
    e.store.putBotGroup({ ...was, plan: { id: "plan_old", at: 1, rows: [{ who: "lead", part: "Reads the tests" } as never, { who: "helper", part: "Fixes it", title: "Fix", brief: "Fix the login form." }] } } as BotGroup);
    e.store.flush();
    const s = new Store(e.home);
    const back = s.botGroup(g.id);
    assert.deepEqual(back.members, [pilot.id]);
    assert.deepEqual(back.plan!.rows[0], { who: "bot", botId: pilot.id, part: "Reads the tests" });
    assert.deepEqual(back.plan!.rows[1], { who: "helper", part: "Fixes it", title: "Fix", brief: "Fix the login form." });
  } finally {
    f.restore();
  }
});

test("A plan started before groups had members isn't started again as the engine starts: its lead's work keeps its old name", async () => {
  const f = fake();
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const pilot = await makeBot(e, { name: "Pilot" });
    const g = await makeGroup(e, pilot, p.id);
    await until(() => idle(e, g.threadId), "the first turn ended");
    await planIn(e, g, { lead: { part: "Reads the tests", title: "Read the tests", brief: "Read the tests and say which fail." } });
    await e.call("botGroups.start", { id: g.id });
    await until(() => tasksOf(e, g).every((t) => t.state === "done") && idle(e, g.threadId), "its work ended");
    // Back to the shape step two saved: a "lead" row and a task named g-<plan>-lead.
    const now = group(e, g.id);
    const { members: _m, ...was } = now;
    e.store.putBotGroup({ ...was, plan: { ...now.plan!, rows: now.plan!.rows.map((r) => (r.who === "bot" ? ({ who: "lead", part: r.part, title: r.title, brief: r.brief } as never) : r)) } } as BotGroup);
    const task = tasksOf(e, g)[0];
    e.store.putTask({ ...task, key: `g-${now.plan!.id}-lead` });
    e.store.flush();
    const again = boot(e.home);
    again.bots.start();
    again.bots.start();
    await tick(150);
    assert.equal(again.store.botTasks.filter((t) => t.groupId === g.id).length, 1, "nothing started twice");
  } finally {
    f.restore();
  }
});

test("A plan has a row per bot in the group's order: one given nothing is left out as not needed, the lead with nothing plans, and a name not in it is refused", async () => {
  const f = fake();
  try {
    const { e, pilot, keel, gull, g } = await rig({ helper: true });
    assert.match(said(await planIn(e, g, [{ ...keelRow, bot: "keel" }])), /sees the card with Start/);
    const rows = group(e, g.id).plan!.rows;
    assert.deepEqual(rows, [
      { who: "bot", botId: pilot.id, part: LEAD_PART },
      { who: "bot", botId: keel.id, part: "Fixes the login", title: "Fix the login", brief: "Fix the login form so it works." },
      { who: "bot", botId: gull.id, part: NOT_NEEDED, out: true },
      { who: "helper", part: NOT_NEEDED, out: true },
    ]);
    const unknown = await planIn(e, g, [{ ...keelRow, bot: "Quill" }]);
    assert.equal(unknown.isError, true);
    assert.match(said(unknown), /no bot called “Quill”.*Pilot, Keel, Gull, helper/);
    const twice = await planIn(e, g, [keelRow, keelRow]);
    assert.match(said(twice), /Keel has two rows/);
  } finally {
    f.restore();
  }
});

test("A helper row is refused in a group without the helper", async () => {
  const f = fake();
  try {
    const { e, g } = await rig();
    const r = await planIn(e, g, [{ bot: "helper", part: "Fixes it", title: "Fix", brief: "Fix the login form." }]);
    assert.equal(r.isError, true);
    assert.match(said(r), /no helper in this group/);
  } finally {
    f.restore();
  }
});

test("The lead's row with no work can't be left out, and Bring in anyway brings a bot not needed back in", async () => {
  const f = fake();
  try {
    const { e, pilot, gull, g } = await rig();
    await planIn(e, g, [keelRow]);
    await assert.rejects(e.call("botGroups.row", { id: g.id, row: pilot.id, out: true }), /can't be left out/);
    const back = await e.call<BotGroup>("botGroups.row", { id: g.id, row: gull.id, out: false });
    assert.equal(back.plan!.rows.find((r) => r.botId === gull.id)!.out, undefined);
    assert.ok(noteTexts(e, g).includes("Gull is back in."));
  } finally {
    f.restore();
  }
});

test("At the first Start the bots left out leave the group; a later plan that gives a bot nothing leaves it in", async () => {
  const f = fake();
  try {
    const { e, pilot, keel, gull, g } = await rig();
    await planIn(e, g, [keelRow]);
    await e.call("botGroups.start", { id: g.id });
    assert.deepEqual(group(e, g.id).members, [pilot.id, keel.id]);
    assert.ok(noteTexts(e, g).includes("Gull left the group."));
    assert.ok(!tasksOf(e, g).some((t) => t.botId === gull.id));
    await until(() => tasksOf(e, g).every((t) => t.state === "done") && idle(e, g.threadId), "the first round ended");
    await planIn(e, g, [{ bot: "Pilot", part: "Reads it", title: "Read it", brief: "Read the login form again." }]);
    assert.equal(group(e, g.id).plan!.rows.find((r) => r.botId === keel.id)!.out, true);
    await e.call("botGroups.start", { id: g.id });
    assert.deepEqual(group(e, g.id).members, [pilot.id, keel.id], "a later plan leaves Keel in");
  } finally {
    f.restore();
  }
});

test("A bot's group work waits behind work of its own job and says so, the lead's note at Start names it, and its own later work still goes first", async () => {
  const gates = new Gates();
  const f = fake(async (t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    if (t.includes("pull request 43")) await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, p, keel, g } = await rig();
    const own = await within(e.bots.call(keel.threadId, "bot_work", { id: "pr-43", project: p.name, title: "Read pull request 43", brief: "Read pull request 43 and say what it changes." }), "bot_work");
    assert.match(said(own), /Started/);
    await until(() => e.store.botTasks.some((t) => t.key === "pr-43" && t.threadId && e.runtime.isRunning(t.threadId)), "its own work runs");
    await planIn(e, g, [keelRow]);
    await e.call("botGroups.start", { id: g.id });
    const piece = () => tasksOf(e, g).find((t) => t.botId === keel.id)!;
    assert.equal(piece().state, "line");
    assert.equal(piece().after, "After “Read pull request 43”, its own job");
    assert.ok(noteTexts(e, g).includes("Keel begins after “Read pull request 43”, its own job."));
    assert.equal(notes(e, g).find((x) => x.text.startsWith("Keel begins"))!.botId, keel.id);
    // Asked for after the group's work, its own job still goes first.
    await within(e.bots.call(keel.threadId, "bot_work", { id: "pr-44", project: p.name, title: "Read pull request 44", brief: "Read pull request 44 and say what it changes." }), "bot_work");
    gates.open();
    await until(() => e.store.botTasks.find((t) => t.key === "pr-44")?.state !== "line", "the next one started");
    assert.equal(piece().state, "line", "the group's piece still waits");
    assert.equal(piece().after, "After “Read pull request 44”, its own job");
    await until(() => piece().state === "done", "the group's piece ran after");
  } finally {
    f.restore();
  }
});

test("Each bot's piece is that bot's work, in its own line: its session is tagged with it and told its job and the group, and it doesn't wait for the lead's own work", async () => {
  const gates = new Gates();
  const f = fake(async (t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    if (t.includes("pilot's own")) await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, p, pilot, keel, g } = await rig();
    await within(e.bots.call(pilot.threadId, "bot_work", { id: "own", project: p.name, title: "Own work", brief: "Do the pilot's own work please." }), "bot_work");
    await planIn(e, g, [keelRow]);
    await e.call("botGroups.start", { id: g.id });
    const piece = () => tasksOf(e, g).find((t) => t.botId === keel.id)!;
    await until(() => piece().state === "done", "Keel's piece ran while Pilot's own work went on");
    const t = e.store.thread(piece().threadId!);
    assert.deepEqual(t.work, { botId: keel.id, taskId: piece().id, groupId: g.id });
    const soul = f.opened.find((o) => o.cwd === t.worktree?.path)!.soul;
    assert.match(soul, /a piece of work for Keel/);
    assert.match(soul, /Look after the tests\./);
    assert.match(soul, /This work is for the group, not for Keel's own job/);
    gates.open();
  } finally {
    f.restore();
  }
});

test("A member's result comes back into the group chat once, and the group's lead hears it, named by the bot that did it", async () => {
  const f = fake(async (_t, sink, _s, cwd) => {
    if (inChat(cwd)) return sink.text("Good.");
    sink.text("Fixed the login form.");
  });
  try {
    const { e, keel, g } = await rig();
    await planIn(e, g, [keelRow]);
    await e.call("botGroups.start", { id: g.id });
    await until(() => f.texts.some((x) => COME_BACK.test(x.text)) && idle(e, g.threadId), "the lead heard it");
    await tick(80);
    assert.equal(resultsIn(e, g.threadId).length, 1);
    assert.equal(resultsIn(e, keel.threadId).length, 0, "nothing in Keel's own chat");
    const told = f.texts.filter((x) => COME_BACK.test(x.text));
    assert.equal(told.length, 1);
    assert.match(told[0].text, /### Keel's work, Fix the login/);
  } finally {
    f.restore();
  }
});

test("A group says once that the work is done when its started plan's work has all ended, never from its bots' turns, and not again after a restart", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("Good.");
    await gates.wait(signal);
    sink.text("Done it.");
  });
  try {
    const { e, keel, gull, g } = await rig();
    const events: EngineEvent[] = [];
    e.store.on((x) => void events.push(x));
    const done = () => events.filter((x) => x.type === "notify" && x.kind === "done");
    await planIn(e, g, [keelRow, { bot: "Gull", part: "Reads the change", title: "Read the change", brief: "Read the login change and say what is risky." }]);
    await e.call("botGroups.start", { id: g.id });
    const piece = (botId: string) => tasksOf(e, g).find((t) => t.botId === botId)!;
    await until(() => [keel.id, gull.id].every((id) => Boolean(piece(id).threadId) && e.runtime.isRunning(piece(id).threadId!)), "both work");
    gates.open();
    gates.open();
    await until(() => tasksOf(e, g).every((t) => t.state === "done") && f.texts.some((x) => COME_BACK.test(x.text)) && idle(e, g.threadId), "both ended and the lead heard");
    await tick(80);
    assert.deepEqual(done().map((x) => x.type === "notify" && [x.threadId, x.title, x.body]), [[g.threadId, "Fix the login form: the work is done", "All 2 pieces of its work have ended."]], "once, for the group, and none from the work's sessions or the lead's turns");
    assert.ok(group(e, g.id).plan!.told, "kept on the plan");
    e.store.flush();
    const again = boot(e.home);
    const later: EngineEvent[] = [];
    again.store.on((x) => void later.push(x));
    again.bots.start();
    again.bots.end(again.store.botTasks.find((t) => t.id === piece(keel.id).id)!, "done");
    await tick(40);
    assert.ok(!later.some((x) => x.type === "notify" && x.kind === "done"), "not again after a restart");
  } finally {
    f.restore();
  }
});

test("The lead is told plainly whose work failed or stopped", async () => {
  const f = fake(async (_t, sink, _s, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    sink.text("Halfway.");
  });
  try {
    const { e, keel, g } = await rig();
    const gates = new Gates();
    f.work = async (_t, sink, signal, cwd) => {
      if (inChat(cwd)) return sink.text("OK.");
      await gates.wait(signal);
    };
    await planIn(e, g, [keelRow]);
    await e.call("botGroups.start", { id: g.id });
    const piece = () => tasksOf(e, g).find((t) => t.botId === keel.id)!;
    await until(() => Boolean(piece().threadId) && e.runtime.isRunning(piece().threadId!), "it works");
    await e.call("bots.stopTask", { taskId: piece().id });
    await until(() => f.texts.some((x) => COME_BACK.test(x.text)), "the lead heard it");
    const told = f.texts.find((x) => COME_BACK.test(x.text))!.text;
    assert.match(told, /### Keel's work, Fix the login.*: it was stopped/);
    assert.match(told, /Say plainly whose work didn't end well/);
  } finally {
    f.restore();
  }
});

test("Taking a bot out stops its unfinished group work for good, says so, and takes its rows out of a plan that waits", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, pilot, keel, gull, g } = await rig();
    await planIn(e, g, [keelRow, { bot: "Gull", part: "Reads it", title: "Read it", brief: "Read the login form please." }]);
    await e.call("botGroups.start", { id: g.id });
    const piece = () => tasksOf(e, g).find((t) => t.botId === keel.id)!;
    await until(() => Boolean(piece().threadId) && e.runtime.isRunning(piece().threadId!), "Keel works");
    const out = await e.call<BotGroup>("botGroups.takeOut", { id: g.id, botId: keel.id });
    assert.deepEqual(out.members, [pilot.id, gull.id]);
    assert.equal(piece().state, "stopped");
    assert.equal(piece().stoppedBy, "out");
    await until(() => idle(e, piece().threadId!), "its turn stopped");
    const r = resultsIn(e, g.threadId).find((x) => x.kind === "result" && x.taskId === piece().id);
    assert.ok(r?.kind === "result" && r.text === TAKEN_OUT);
    const note = notes(e, g).find((x) => x.text === "Keel left the group.");
    assert.equal(note?.botId, keel.id);
    await assert.rejects(e.call("botGroups.again", { id: g.id, taskId: piece().id }), /stopped for good|isn't in this group/);
    // A plan that waits loses the rows of a bot taken out.
    await until(() => idle(e, g.threadId), "the lead is quiet");
    await planIn(e, g, [{ bot: "Gull", part: "Reads more", title: "Read more", brief: "Read the login form again please." }]);
    await e.call("botGroups.takeOut", { id: g.id, botId: gull.id });
    assert.ok(!group(e, g.id).plan!.rows.some((r) => r.botId === gull.id));
    gates.open();
    gates.open();
  } finally {
    f.restore();
  }
});

test("The last bot can't be taken out, and one bot left alone with no helper is told to bring someone in", async () => {
  const f = fake();
  try {
    const { e, pilot, keel, g } = await rig({ gull: false });
    await e.call("botGroups.takeOut", { id: g.id, botId: keel.id });
    assert.ok(noteTexts(e, g).includes("Only Pilot is left. Bring someone in, or end the group."));
    await assert.rejects(e.call("botGroups.takeOut", { id: g.id, botId: pilot.id }), /A group needs a bot\. End the group instead\./);
    await assert.rejects(e.call("botGroups.takeOut", { id: g.id, botId: "helper" }), /helper isn't in this group/);
  } finally {
    f.restore();
  }
});

test("Taking out the lead makes the next bot the lead, moves the chat to its home and the helper's work to it; bringing the old lead back makes it the lead again", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, pilot, keel, g } = await rig({ helper: true, gull: false });
    await planIn(e, g, [{ bot: "Pilot", part: "Reads", title: "Read", brief: "Read the login form please." }, keelRow, { bot: "helper", part: "Adds a test", title: "Add a test", brief: "Add a test for the login." }]);
    await e.call("botGroups.start", { id: g.id });
    const helper = () => tasksOf(e, g).find((t) => t.helper)!;
    const pilots = () => tasksOf(e, g).find((t) => t.botId === pilot.id && !t.helper)!;
    await until(() => Boolean(helper().threadId) && e.runtime.isRunning(helper().threadId!) && pilots().state === "working", "the work goes");
    const out = await e.call<BotGroup>("botGroups.takeOut", { id: g.id, botId: pilot.id });
    assert.equal(out.leadId, keel.id);
    assert.deepEqual(out.members, [keel.id]);
    assert.deepEqual(out.leadBefore, pilot.id);
    const chat = e.store.thread(g.threadId);
    assert.equal(chat.bot, keel.id);
    assert.equal(chat.projectId, keel.projectId, "in Keel's home now");
    assert.equal(chat.room, g.id);
    assert.equal(helper().botId, keel.id, "the helper's work is the new lead's");
    assert.equal(helper().state, "working", "and goes on");
    assert.equal(e.store.thread(helper().threadId!).work?.botId, keel.id);
    assert.equal(pilots().state, "stopped");
    assert.ok(noteTexts(e, g).includes("Pilot left the group. Keel leads now."));
    const back = await e.call<BotGroup>("botGroups.bringIn", { id: g.id, botId: pilot.id });
    assert.equal(back.leadId, pilot.id);
    assert.deepEqual(back.members, [pilot.id, keel.id]);
    assert.equal(back.leadBefore, undefined);
    assert.equal(e.store.thread(g.threadId).bot, pilot.id);
    assert.equal(e.store.thread(g.threadId).projectId, pilot.projectId);
    assert.equal(pilots().state, "stopped", "the stopped work stays stopped");
    assert.ok(noteTexts(e, g).includes("Pilot is back, and leads again."));
    gates.open();
    gates.open();
    gates.open();
  } finally {
    f.restore();
  }
});

test("After the lead is handed over, the group chat's next turn opens fresh in the new lead's home, with the new lead's words", async () => {
  const f = fake(async (_t, sink) => sink.text("OK."));
  try {
    const { e, pilot, keel, g } = await rig();
    // As if the tool had given the chat a session to resume.
    e.store.patchThread(g.threadId, { providerSession: "claude:pilots-session" });
    const before = f.opened.length;
    await e.call("botGroups.takeOut", { id: g.id, botId: pilot.id });
    await e.call("thread.send", { id: g.threadId, text: "Who leads now?" });
    await until(() => f.texts.some((x) => x.text.includes("Who leads now?")) && idle(e, g.threadId), "the new lead answered");
    const opened = f.opened.slice(before).filter((o) => o.soul.includes("You lead the group chat"));
    assert.equal(opened.length, 1, "a session opened for the new lead");
    const o = opened[0];
    assert.equal(o.cwd, e.store.project(keel.projectId).path);
    assert.match(o.soul, /^You are Keel, a bot in Liner Code\. You lead the group chat/);
    assert.match(o.soul, /Look after the tests\./);
    assert.equal(o.resume, undefined, "fresh, not Pilot's session resumed");
  } finally {
    f.restore();
  }
});

test("Bring in adds one of your bots at the end of the group, refuses a seventh, and brings the helper in", async () => {
  const f = fake();
  try {
    const { e, pilot, keel, gull, g } = await rig({ gull: false });
    const tern = await makeBot(e, { name: "Tern" });
    const g2 = await e.call<BotGroup>("botGroups.bringIn", { id: g.id, botId: gull.id });
    assert.deepEqual(g2.members, [pilot.id, keel.id, gull.id]);
    const joined = notes(e, g).find((x) => x.text === "Gull joined. It can read what was said here.");
    assert.equal(joined?.botId, gull.id);
    assert.equal((await e.call<BotGroup>("botGroups.bringIn", { id: g.id, botId: gull.id })).members.length, 3, "twice, the same");
    const h = await e.call<BotGroup>("botGroups.bringIn", { id: g.id, botId: "helper" });
    assert.equal(h.helper, true);
    assert.ok(noteTexts(e, g).includes("The helper joined."));
    for (const name of ["Wren", "Rook"]) await e.call("botGroups.bringIn", { id: g.id, botId: (await makeBot(e, { name })).id });
    await e.call("botGroups.bringIn", { id: g.id, botId: tern.id });
    assert.equal(group(e, g.id).members.length, 6);
    const skua = await makeBot(e, { name: "Skua" });
    await assert.rejects(e.call("botGroups.bringIn", { id: g.id, botId: skua.id }), /6 bots at most/);
    await e.call("botGroups.takeOut", { id: g.id, botId: "helper" });
    assert.equal(group(e, g.id).helper, false);
    assert.ok(noteTexts(e, g).includes("The helper left the group."));
  } finally {
    f.restore();
  }
});

test("Try again gives a piece that stopped new work for the same bot with the same brief, once however often it is pressed, and not while the group is stopped", async () => {
  const gates = new Gates();
  const f = fake(async (t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    if (!t.includes("again")) await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, keel, g } = await rig();
    await planIn(e, g, [keelRow]);
    await e.call("botGroups.start", { id: g.id });
    const first = tasksOf(e, g)[0];
    await until(() => Boolean(tasksOf(e, g)[0].threadId) && e.runtime.isRunning(tasksOf(e, g)[0].threadId!), "it works");
    await e.call("bots.stopTask", { taskId: first.id });
    await until(() => tasksOf(e, g)[0].state === "stopped", "it stopped");
    await assert.rejects(e.call("botGroups.again", { id: g.id, taskId: "task_nope" }), /isn't this group's/);
    await Promise.all([e.call("botGroups.again", { id: g.id, taskId: first.id }), e.call("botGroups.again", { id: g.id, taskId: first.id })]);
    const tries = tasksOf(e, g).filter((t) => t.id !== first.id);
    assert.equal(tries.length, 1);
    assert.deepEqual([tries[0].botId, tries[0].title, tries[0].brief, tries[0].key], [keel.id, first.title, first.brief, `${first.key}-again`]);
    assert.ok(e.store.timeline(g.threadId).some((x) => x.kind === "work" && x.taskId === tries[0].id), "a work row in the chat");
    await e.call("botGroups.stop", { id: g.id });
    await assert.rejects(e.call("botGroups.again", { id: g.id, taskId: first.id }), /stopped\. Go on first/);
    gates.open();
  } finally {
    f.restore();
  }
});

test("Use a helper stops a bot's piece waiting behind its own job and gives the helper the same brief, bringing the helper in", async () => {
  const gates = new Gates();
  const f = fake(async (t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    if (t.includes("pull request 43")) await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, p, keel, g } = await rig();
    await within(e.bots.call(keel.threadId, "bot_work", { id: "pr-43", project: p.name, title: "Read pull request 43", brief: "Read pull request 43 and say what it changes." }), "bot_work");
    await planIn(e, g, [keelRow]);
    await e.call("botGroups.start", { id: g.id });
    const piece = tasksOf(e, g)[0];
    assert.equal(piece.state, "line");
    await e.call("botGroups.toHelper", { id: g.id, taskId: piece.id });
    const stopped = e.store.botTasks.find((t) => t.id === piece.id)!;
    assert.equal(stopped.state, "stopped");
    assert.equal(stopped.stoppedBy, "helper");
    assert.ok(resultsIn(e, g.threadId).some((x) => x.kind === "result" && x.taskId === piece.id && x.text === BY_HELPER));
    assert.equal(group(e, g.id).helper, true);
    assert.ok(noteTexts(e, g).includes("The helper joined."));
    const helper = tasksOf(e, g).find((t) => t.helper)!;
    assert.deepEqual([helper.title, helper.brief, helper.key, helper.botId], [piece.title, piece.brief, `${piece.key}-helper`, group(e, g.id).leadId]);
    await until(() => e.store.botTasks.find((t) => t.id === helper.id)!.state === "done", "the helper did it");
    await assert.rejects(e.call("botGroups.again", { id: g.id, taskId: piece.id }), /helper does it instead/);
    gates.open();
  } finally {
    f.restore();
  }
});

test("Use a helper is refused for a piece that works and isn't out of plan", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, g } = await rig();
    await planIn(e, g, [keelRow]);
    await e.call("botGroups.start", { id: g.id });
    await until(() => tasksOf(e, g)[0].state === "working", "it works");
    await assert.rejects(e.call("botGroups.toHelper", { id: g.id, taskId: tasksOf(e, g)[0].id }), /waiting in line, or out of plan/);
    gates.open();
  } finally {
    f.restore();
  }
});

test("Deleting a bot takes it out of its groups and the next bot leads; the group ends only when no bot is left", async () => {
  const f = fake();
  try {
    const { e, pilot, keel, gull, g } = await rig();
    await e.call("bots.remove", { id: pilot.id });
    assert.equal(group(e, g.id).ended, undefined, "the group goes on");
    assert.equal(group(e, g.id).leadId, keel.id);
    assert.deepEqual(group(e, g.id).members, [keel.id, gull.id]);
    assert.equal(e.store.thread(g.threadId).projectId, keel.projectId, "its chat moved out of the deleted bot's home");
    assert.ok(noteTexts(e, g).includes("Pilot left the group. Keel leads now."));
    await e.call("bots.remove", { id: gull.id });
    assert.equal(group(e, g.id).ended, undefined);
    await e.call("bots.remove", { id: keel.id });
    assert.ok(group(e, g.id).ended, "no bot left: it ended");
  } finally {
    f.restore();
  }
});

test("A paused member's group work waits while the rest of the group goes on, and goes when it is on again", async () => {
  const f = fake();
  try {
    const { e, pilot, keel, g } = await rig();
    await e.call("bots.update", { id: keel.id, paused: true });
    await planIn(e, g, [keelRow, { bot: "Pilot", part: "Reads", title: "Read", brief: "Read the login form please." }]);
    await e.call("botGroups.start", { id: g.id });
    const of = (id: string) => tasksOf(e, g).find((t) => t.botId === id)!;
    await until(() => of(pilot.id).state === "done", "the lead's piece ran");
    assert.equal(of(keel.id).state, "line", "Keel's waits while it is paused");
    await e.call("bots.update", { id: keel.id, paused: false });
    await until(() => of(keel.id).state === "done", "Keel's ran once on");
  } finally {
    f.restore();
  }
});

test("A group's work out of plan is said by name and until when, once, also after a restart, and group_status says so", async () => {
  const until0 = Date.now() + 3_600_000;
  const f = fake(async (_t, sink, _s, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    sink.limited("You've hit your limit.", until0);
  });
  try {
    const { e, keel, g } = await rig();
    await planIn(e, g, [keelRow]);
    await e.call("botGroups.start", { id: g.id });
    const words = `Keel's plan is used up until ${clockOf(until0)}. It goes on then.`;
    await until(() => noteTexts(e, g).includes(words), "it said so");
    const note = notes(e, g).find((x) => x.text === words)!;
    assert.equal(note.tone, "warn");
    assert.equal(note.botId, keel.id);
    const t = e.store.thread(tasksOf(e, g)[0].threadId!);
    e.bots.groups.limited(t);
    assert.equal(noteTexts(e, g).filter((x) => x === words).length, 1, "once per limit");
    assert.match(said(await e.bots.call(g.threadId, "group_status", {})), new RegExp(`Keel: “Fix the login”.*out of plan until ${clockOf(until0)}`));
    e.store.flush();
    const again = boot(e.home);
    again.bots.start();
    again.bots.groups.limited(again.store.thread(t.id));
    assert.equal(again.store.timeline(g.threadId).filter((x) => x.kind === "groupnote" && x.text === words).length, 1, "once, across a restart");
  } finally {
    f.restore();
  }
});

test("The helper's work out of plan with no time says it goes on when it opens again", async () => {
  const f = fake(async (_t, sink, _s, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    sink.limited("You've hit your limit.");
  });
  try {
    const { e, g } = await rig({ helper: true });
    await planIn(e, g, [{ bot: "helper", part: "Fixes it", title: "Fix", brief: "Fix the login form please." }]);
    await e.call("botGroups.start", { id: g.id });
    await until(() => noteTexts(e, g).includes("The helper's plan is used up. It goes on when it opens again."), "it said so");
    assert.equal(notes(e, g).find((x) => x.text.startsWith("The helper's plan"))!.botId, undefined);
  } finally {
    f.restore();
  }
});

test("The lead's group soul names each bot with its job and limit, whether the helper is in, own job first and asking", async () => {
  const f = fake(async (_t, sink) => sink.text("OK."));
  try {
    const { e, g } = await rig();
    await until(() => f.opened.some((o) => o.soul.includes("You lead the group chat")), "the chat opened");
    const soul = f.opened.find((o) => o.soul.includes("You lead the group chat"))!.soul;
    assert.match(soul, /You are Pilot, a bot in Liner Code\. You lead the group chat "Fix the login form".*the person, you, Keel, Gull\./);
    assert.match(soul, /- Keel, shows the person first: Look after the tests\./);
    assert.match(soul, /- Gull, only reads: Read pull requests\./);
    assert.doesNotMatch(soul, /The helper: a plain session/);
    assert.match(soul, /A bot that only reads gets reading work, or none/);
    assert.match(soul, /group_ask asks another bot/);
    assert.match(soul, /Asks are words, never work/);
    assert.ok(group(e, g.id));
  } finally {
    f.restore();
  }
});

test("Each group tool stays well under a kilobyte", async () => {
  const { GROUP_TOOLS } = await import("../src/bot-tools.ts");
  for (const t of GROUP_TOOLS) assert.ok(Buffer.byteLength(JSON.stringify(t)) < 1000, `${t.name} is ${Buffer.byteLength(JSON.stringify(t))} B`);
});

/** A fake whose turns in a bot's chat record whose soul heard what came back; work waits on `gates` unless `quick`. */
function heardFake(gates: Gates, o: { quick?: (text: string) => boolean } = {}) {
  const heardBy: string[] = [];
  const f = fake(async (text, sink, signal, cwd, opened) => {
    if (inChat(cwd)) {
      if (COME_BACK.test(text)) heardBy.push(/^You are (\w+)/.exec(opened.soul)?.[1] ?? "?");
      return sink.text("OK.");
    }
    if (!o.quick?.(text)) await gates.wait(signal);
    sink.text("Done.");
  });
  return { f, heardBy };
}

test("A turn that an engine of an earlier test still had on its way doesn't run in the next test's stand-in", async () => {
  const before = fake();
  const e = boot();
  const bot = await makeBot(e);
  before.restore();
  const f = fake();
  try {
    await e.call("thread.send", { id: bot.threadId, text: "Late" }).catch(() => {});
    await tick(80);
    assert.deepEqual([before.texts.length, f.texts.length], [0, 0]);
  } finally {
    f.restore();
  }
});

test("Taking out a lead with work of its own still going hands what that work says to the new lead, who hears it", async () => {
  const gates = new Gates();
  const { f, heardBy } = heardFake(gates);
  try {
    const { e, pilot, keel, g } = await rig({ gull: false });
    await planIn(e, g, [{ bot: "Pilot", part: "Reads", title: "Read", brief: "Read the login form please." }, keelRow]);
    await e.call("botGroups.start", { id: g.id });
    const pilots = () => tasksOf(e, g).find((t) => t.botId === pilot.id)!;
    await until(() => Boolean(pilots().threadId) && e.runtime.isRunning(pilots().threadId!), "Pilot's piece works");
    const turns = () => e.store.timeline(g.threadId).flatMap((x) => (x.kind === "turn" ? [x.bot] : []));
    const before = turns().length;
    await e.call("botGroups.takeOut", { id: g.id, botId: pilot.id });
    const r = () => resultsIn(e, g.threadId).find((x) => x.kind === "result" && x.taskId === pilots().id);
    await until(() => r()?.kind === "result" && Boolean(r()!.heard) && idle(e, g.threadId) && heardBy.length > 0, "its result was heard");
    await tick(60);
    assert.deepEqual(heardBy, ["Keel"], "heard by the new lead");
    assert.deepEqual(turns().slice(before), [keel.id], "no turn began as the old lead after it was taken out");
    gates.open();
    gates.open();
  } finally {
    f.restore();
  }
});

test("A new lead hears what came back while the old lead was paused, once the old lead is taken out", async () => {
  const gates = new Gates();
  const { f, heardBy } = heardFake(gates);
  try {
    const { e, pilot, g } = await rig({ gull: false });
    await planIn(e, g, [keelRow]);
    await e.call("botGroups.start", { id: g.id });
    const piece = () => tasksOf(e, g)[0];
    await until(() => piece().state === "working" && Boolean(piece().threadId) && e.runtime.isRunning(piece().threadId!), "Keel's piece works");
    await e.call("bots.update", { id: pilot.id, paused: true });
    gates.open();
    await until(() => piece().state === "done" && resultsIn(e, g.threadId).length === 1, "it came back");
    await tick(80);
    assert.deepEqual(heardBy, [], "a paused lead hears nothing");
    await e.call("botGroups.takeOut", { id: g.id, botId: pilot.id });
    await until(() => heardBy.length > 0, "the new lead heard it");
    assert.deepEqual(heardBy, ["Keel"]);
  } finally {
    f.restore();
  }
});

test("Taking out the lead closes a question it left for the person in the group chat, says so quietly, and the new lead hears what waits", async () => {
  const gates = new Gates();
  const { f, heardBy } = heardFake(gates);
  try {
    const { e, pilot, g } = await rig({ gull: false });
    await planIn(e, g, [keelRow]);
    await e.call("botGroups.start", { id: g.id });
    const piece = () => tasksOf(e, g)[0];
    await until(() => piece().state === "working" && Boolean(piece().threadId) && e.runtime.isRunning(piece().threadId!), "Keel's piece works");
    // Pilot's bot_ask, left for the person with no turn waiting on it.
    const q = e.runtime.leaveQuestion(g.threadId, [{ question: "Shall I go on?", options: [{ label: "Yes" }, { label: "No" }] }]);
    gates.open();
    await until(() => piece().state === "done" && resultsIn(e, g.threadId).length === 1, "it came back");
    await tick(80);
    assert.deepEqual(heardBy, [], "nothing wakes the chat while its question is open");
    await e.call("botGroups.takeOut", { id: g.id, botId: pilot.id });
    const item = e.store.item(g.threadId, q);
    assert.ok(item.kind === "question" && item.state === "expired", "the old lead's question is closed");
    assert.ok(noteTexts(e, g).includes("Pilot's question to you is closed, as Keel leads now."));
    assert.notEqual(e.store.thread(g.threadId).status, "waiting");
    await until(() => heardBy.length > 0, "the new lead heard what came back");
    assert.deepEqual(heardBy, ["Keel"]);
  } finally {
    f.restore();
  }
});

test("What came back, cut off mid-hearing by the group's Stop, is given to the lead again on Go on", async () => {
  const gates = new Gates();
  const heard: string[] = [];
  const f = fake(async (text, sink, signal, cwd) => {
    if (inChat(cwd)) {
      if (COME_BACK.test(text)) {
        heard.push(text);
        sink.text("Reading what came back.");
        if (heard.length === 1) await gates.wait(signal);
        return;
      }
      return sink.text("OK.");
    }
    sink.text("Done.");
  });
  try {
    const { e, g } = await rig({ gull: false });
    await planIn(e, g, [keelRow]);
    await e.call("botGroups.start", { id: g.id });
    await until(() => heard.length === 1 && e.runtime.isRunning(g.threadId), "the lead hears what came back");
    await e.call("botGroups.stop", { id: g.id });
    const r = () => resultsIn(e, g.threadId)[0];
    await until(() => idle(e, g.threadId) && r()?.kind === "result" && !r().heard, "cut off, it isn't heard");
    await tick(60);
    assert.equal(heard.length, 1, "not given again while the group is stopped");
    await e.call("botGroups.goOn", { id: g.id });
    await until(() => heard.length === 2, "given again on Go on");
  } finally {
    f.restore();
  }
});

test("Each turn of a group chat names the bot that led it then, also after the lead is handed over", async () => {
  const f = fake(async (_t, sink) => sink.text("OK."));
  try {
    const { e, pilot, keel, g } = await rig();
    await e.call("botGroups.takeOut", { id: g.id, botId: pilot.id });
    await e.call("thread.send", { id: g.threadId, text: "Who leads now?" });
    await until(() => e.store.thread(g.threadId).turns === 2 && idle(e, g.threadId), "the new lead answered");
    const turns = e.store.timeline(g.threadId).flatMap((x) => (x.kind === "turn" ? [x.bot] : []));
    assert.deepEqual(turns, [pilot.id, keel.id]);
    assert.equal(e.store.timeline(keel.threadId).some((x) => x.kind === "turn" && x.bot !== undefined), false, "a bot's own chat names nobody");
  } finally {
    f.restore();
  }
});

test("Turns a lead spoke before turns named their lead keep that lead's name after it is handed over", async () => {
  const f = fake(async (_t, sink) => sink.text("OK."));
  try {
    const { e, pilot, keel, g } = await rig();
    // As if the first turn was made before turns named their lead.
    const first = e.store.timeline(g.threadId).find((x) => x.kind === "turn")!;
    const { bot: _b, ...unnamed } = first as typeof first & { bot?: string };
    e.store.putItem(g.threadId, unnamed);
    await e.call("botGroups.takeOut", { id: g.id, botId: pilot.id });
    const turns = e.store.timeline(g.threadId).flatMap((x) => (x.kind === "turn" ? [x.bot] : []));
    assert.deepEqual(turns, [pilot.id]);
    assert.equal(e.store.thread(g.threadId).bot, keel.id);
  } finally {
    f.restore();
  }
});

test("As the engine starts, a group whose bots are all gone ends as an End does: its unfinished work stops for good and its asks are dropped", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, pilot, keel, g } = await rig({ helper: true, gull: false });
    await planIn(e, g, [{ bot: "helper", part: "Adds a test", title: "Add a test", brief: "Add a test for the login." }]);
    await e.call("botGroups.start", { id: g.id });
    const helper = () => tasksOf(e, g).find((t) => t.helper)!;
    await until(() => Boolean(helper()?.threadId) && e.runtime.isRunning(helper().threadId!), "the helper works");
    e.store.putBotAsk({ id: "ask_left", groupId: g.id, from: pilot.id, to: keel.id, text: "Which tests are slow?", hop: 1, state: "waiting", tries: 0, createdAt: Date.now() });
    // As if the engine stopped while both bots were being deleted.
    for (const b of [pilot, keel]) e.store.putBot({ ...e.store.bot(b.id), paused: true, retired: Date.now() });
    e.store.flush();
    const again = boot(e.home);
    again.bots.start();
    assert.ok(again.store.botGroup(g.id).ended);
    const task = again.store.botTasks.find((t) => t.id === helper().id)!;
    assert.deepEqual([task.state, task.stoppedBy], ["stopped", "end"]);
    const a = again.store.botAsks.find((x) => x.id === "ask_left")!;
    assert.deepEqual([a.state, a.heard], ["dropped", true]);
    gates.open();
  } finally {
    f.restore();
  }
});

test("A piece out of plan that is given to a helper, or whose bot is taken out, doesn't carry on by itself when the usage window reopens", async () => {
  const reset = Date.now() + 3_600_000;
  const f = fake(async (_t, sink, _s, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    sink.limited("You've hit your limit.", reset);
  });
  try {
    const { e, keel, gull, g } = await rig({ helper: true });
    e.store.setSettings({ resumeAtReset: true });
    await planIn(e, g, [keelRow, { bot: "Gull", part: "Reads it", title: "Read it", brief: "Read the login form please." }]);
    await e.call("botGroups.start", { id: g.id });
    const of = (id: string) => tasksOf(e, g).find((t) => t.botId === id && !t.helper)!;
    const out = (id: string) => e.store.threads.find((t) => t.id === of(id)?.threadId)?.status === "limited" && idle(e, of(id).threadId!);
    await until(() => out(keel.id) && out(gull.id), "both pieces are out of plan");
    const keels = of(keel.id).threadId!;
    const gulls = of(gull.id).threadId!;
    await e.call("botGroups.toHelper", { id: g.id, taskId: of(keel.id).id });
    await e.call("botGroups.takeOut", { id: g.id, botId: gull.id });
    const cwdOf = (id: string) => e.store.thread(id).worktree?.path ?? "";
    const turnsIn = (id: string) => f.texts.filter((x) => x.cwd === cwdOf(id)).length;
    const was = [turnsIn(keels), turnsIn(gulls)];
    e.runtime.resumeLimited(reset + 120_000);
    await tick(150);
    assert.deepEqual([turnsIn(keels), turnsIn(gulls)], was, "neither session carried on");
    assert.deepEqual([e.store.thread(keels).status, e.store.thread(gulls).status], ["limited", "limited"]);
  } finally {
    f.restore();
  }
});
