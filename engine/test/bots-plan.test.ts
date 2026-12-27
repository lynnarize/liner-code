/*
  A plan in a bot's own chat (engine/src/bot-plan.ts): the bot shows who does what, only the person's Start begins it, each row
  becomes that bot's own work in its own line, a row can wait for another or be left out, what comes back is heard once in the
  lead's chat, and Stop, Go on, Try again, a helper, deleted bots and a restart at each stage. Group chats are off throughout, as in
  the app. Claude Code is faked (bots-team-rig.ts). Run with `node --test engine/test/bots-plan.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, BotPlan, BotTask } from "../../contracts/src/index.ts";
import { GROUP_BETWEEN_MAX } from "../../contracts/src/index.ts";
import { Gates, git, makeBot, resultsIn, tick, until, type Engine } from "./bots-stand-in.ts";
import { again, idle, lines, rig, said, talk, write, type Rig, type Turn } from "./bots-team-rig.ts";
import { toLand } from "../../ui/src/app/bots/plan-words.ts";

const CHANGE = { bot: "Keel", title: "Add a week view", brief: "Add a week view to the tide tables." };
const REVIEW = { bot: "Gull", title: "Check the week view", brief: "Read the week view and say what is wrong.", after: "Keel" };
const NOTES = { bot: "Cove", title: "Write the release notes", brief: "Write the release notes for 0.5." };
const HELP = { bot: "helper", title: "Tidy the readme", brief: "Tidy the readme's first section." };
const BACK = /of the plan the person started ha(s|ve) come back/;

/** bot_plan from Cove's own chat, as its MCP server passes it on. */
const make = async (r: Rig, rows: unknown[], e: Engine = r.e) => said(await e.bots.call(r.cove.threadId, "bot_plan", { project: r.p.name, rows }));
const plan = (e: Engine): BotPlan => e.store.botPlans.at(-1)!;
const tasks = (e: Engine) => e.store.botTasks;
const of = (e: Engine, b: Bot): BotTask => tasks(e).filter((t) => t.botId === b.id && !t.helper).at(-1)!;
const start = (e: Engine, more: object = {}) => e.call<BotPlan>("bots.plan.start", { id: plan(e).id, ...more });
const heard = (r: Rig) => r.f.texts.filter((x) => BACK.test(x.text)).map((x) => x.text);
/** Work sessions answer "Done.", each after its gate when one is given; chats answer in a word. */
const work = (o: { gates?: Gates; fails?: (text: string) => boolean; does?: (cwd: string, text: string) => void } = {}): Turn => async ({ who, text, sink, signal, cwd }) => {
  if (who) return sink.text("OK.");
  if (o.gates) await o.gates.wait(signal);
  if (signal.aborted) return;
  if (o.fails?.(text)) return sink.error("The tool fell over.");
  o.does?.(cwd, text);
  sink.text("Done.");
};

test("A bot's plan is a card in its own chat and starts nothing: only the person's Start does, and no tool of a bot can press it", async () => {
  const r = await rig(work());
  const { f, e, cove, keel, gull, p } = r;
  try {
    assert.match(await make(r, [CHANGE, REVIEW, NOTES]), /The person sees the card with Start, and nothing starts before they press it\..*write nothing more/);
    const now = plan(e);
    assert.deepEqual([now.botId, now.projectId, now.state], [cove.id, p.id, "asking"]);
    assert.deepEqual(now.rows.map((x) => [x.botId, x.title, x.after]), [[keel.id, CHANGE.title, undefined], [gull.id, REVIEW.title, keel.id], [cove.id, NOTES.title, undefined]]);
    assert.deepEqual(e.store.timeline(cove.threadId).flatMap((x) => (x.kind === "botplan" ? [x.planId] : [])), [now.id]);
    await tick(60);
    assert.equal(tasks(e).length, 0);
    for (const tool of ["bots.plan.start", "bot_start", "bot_plan_start"]) assert.match(said(await e.bots.call(cove.threadId, tool, { id: now.id })), /There's no bot tool called/);
    assert.equal(plan(e).state, "asking");
    assert.equal(e.store.botGroups.length, 0, "nothing of a group is made");
  } finally {
    f.restore();
  }
});

test("Start gives each bot its row's work once, in its own line, tagged as the plan's and never a group's; what comes back is in the lead's chat alone, heard once when all of it has ended, and told once", async () => {
  const gates = new Gates();
  const r = await rig(work({ gates }));
  const { f, e, events, cove, keel, gull } = r;
  try {
    await make(r, [CHANGE, { ...REVIEW, after: undefined }]);
    await Promise.all([start(e), start(e)]);
    await start(e);
    assert.equal(tasks(e).length, 2, "however often it is pressed");
    assert.ok(tasks(e).every((t) => t.planIn === cove.id && t.planId === plan(e).id && t.groupId === undefined));
    await until(() => tasks(e).every((t) => t.threadId && !idle(e, t.threadId)), "both work, each in its own line");
    const session = e.store.thread(of(e, gull).threadId!);
    assert.deepEqual(session.work, { botId: gull.id, taskId: of(e, gull).id, reads: true, planIn: cove.id });
    assert.equal(session.access, "read", "a bot that only reads reads only in a plan too");
    const brief = e.store.timeline(session.id).find((x) => x.kind === "user");
    assert.ok(brief?.kind === "user" && brief.from?.kind === "bot" && brief.from.botId === cove.id, "the brief is the lead's words");
    const soul = f.opened.find((o) => o.soul.includes(`doing a piece of work for Gull`))!.soul;
    assert.match(soul, /in a plan Cove made and the person started/);
    assert.match(soul, /Your last words go back to Cove's chat as your report/);
    assert.deepEqual(lines(e, cove).map((x) => [x.what, x.bots, x.planId]), [["sent", [keel.id, gull.id], plan(e).id]]);
    gates.open();
    await until(() => tasks(e).some((t) => t.state === "done"), "one ended");
    await tick(80);
    assert.equal(heard(r).length, 0, "one that ended well waits for the rest");
    gates.open();
    await until(() => heard(r).length === 1 && idle(e, cove.threadId), "heard together");
    assert.match(heard(r)[0], /2 pieces of the plan the person started have come back\. That is all of it\./);
    assert.match(heard(r)[0], /### Keel's work, Add a week view/);
    assert.equal(resultsIn(e, cove.threadId).length, 2);
    assert.deepEqual([resultsIn(e, keel.threadId).length, resultsIn(e, gull.threadId).length], [0, 0]);
    assert.ok(plan(e).ended);
    e.bots.start();
    await tick(80);
    assert.equal(heard(r).length, 1);
    const told = events.filter((x) => x.type === "notify" && x.kind === "done");
    assert.deepEqual(told.map((x) => x.type === "notify" && [x.threadId, x.title]), [[cove.threadId, "Cove: the plan's work is done"]]);
    assert.equal(talk(e, cove).between, 4, "two briefs and two results");
  } finally {
    f.restore();
  }
});

test("A row that waits for another starts once that work ended done, in a copy that has it, committed or not", async () => {
  const gates = new Gates();
  const read: string[] = [];
  const r = await rig(async ({ who, text, sink, signal, cwd }) => {
    if (who) return sink.text("OK.");
    if (text === CHANGE.brief) {
      await gates.wait(signal);
      writeFileSync(join(cwd, "week.txt"), "seven columns\n");
    } else read.push(readFileSync(join(cwd, "week.txt"), "utf8"));
    sink.text("Done.");
  });
  const { f, e, keel, gull } = r;
  try {
    await make(r, [CHANGE, REVIEW]);
    await start(e);
    await until(() => of(e, keel).state === "working", "the change works");
    await tick(60);
    assert.deepEqual([of(e, gull).state, of(e, gull).threadId, of(e, gull).after], ["line", undefined, "After “Add a week view”, Keel's part"]);
    assert.match(said(await e.bots.call(r.cove.threadId, "bot_status", {})), /Your plan, started by the person:\n- Keel: “Add a week view”.*working\.\n- Gull: “Check the week view”.*waits in line \(after “Add a week view”, Keel's part\)/s);
    gates.open();
    await until(() => of(e, gull).state === "done", "the check ran after it");
    assert.deepEqual(read, ["seven columns\n"], "it read the change it waited for");
  } finally {
    f.restore();
  }
});

test("Nothing of the project runs by itself in a copy made from another row's work, then or as that copy is put back, and its session is told", async () => {
  let log = "";
  const r = await rig(async ({ who, text, sink, cwd }) => {
    if (who) return sink.text("OK.");
    // The first row changes what the project's setup would run.
    if (text === CHANGE.brief) writeFileSync(join(cwd, "setup.sh"), `echo ran >> ${JSON.stringify(log)}\n`);
    sink.text("Done.");
  });
  const { f, e, gull } = r;
  try {
    const dir = r.dir;
    log = join(mkdtempSync(join(tmpdir(), "lc-ran-")), "ran.log");
    writeFileSync(join(dir, "setup.sh"), "true\n");
    mkdirSync(join(dir, ".husky"));
    writeFileSync(join(dir, ".husky", "post-checkout"), `#!/bin/sh\necho hook >> ${JSON.stringify(log)}\n`, { mode: 0o755 });
    await git(dir, "config", "core.hooksPath", ".husky");
    await git(dir, "add", "-A");
    await git(dir, "commit", "-q", "-m", "setup");
    await e.call("project.update", { id: r.p.id, setup: "sh setup.sh" });
    await make(r, [CHANGE, REVIEW]);
    await start(e);
    await until(() => of(e, gull)?.state === "done", "the row that waited ended", 1500);
    assert.ok(of(e, gull).madeFrom && of(e, gull).asIs);
    const s = e.store.thread(of(e, gull).threadId!);
    assert.equal(existsSync(log), false, "the row before's setup or hook ran as you");
    assert.ok(e.store.timeline(s.id).some((x) => x.kind === "notice" && /setup didn't run here by itself/.test(x.text)));
    assert.match(JSON.stringify(f.opened.find((o) => o.cwd === s.worktree!.path)), /setup \(installing packages and the like\) hasn't run in it/);
    rmSync(s.worktree!.path, { recursive: true, force: true });
    await e.call("thread.send", { id: s.id, text: "And the tests?" });
    await until(() => e.store.thread(s.id).turns === 2 && !e.runtime.isRunning(s.id), "it answered again");
    assert.ok(existsSync(s.worktree!.path), "its copy wasn't put back");
    assert.equal(existsSync(log), false, "the setup or hook ran as the copy was put back");
  } finally {
    f.restore();
  }
});

test("A piece that fails is heard at once with the rest named as still to come; what waits for it says so, and Try again releases it", async () => {
  let fails = true;
  const r = await rig(work({ fails: (t) => t === CHANGE.brief && fails }));
  const { f, e, events, cove, keel, gull } = r;
  try {
    await make(r, [CHANGE, REVIEW]);
    await start(e);
    await until(() => heard(r).length === 1 && idle(e, cove.threadId), "the lead hears the failure");
    assert.match(heard(r)[0], /Still to come:\n- Gull: “Check the week view”/);
    assert.match(heard(r)[0], /Say plainly whose work didn't end well/);
    assert.equal(of(e, gull).after, "Waits for “Add a week view”, which failed");
    assert.equal(plan(e).ended, undefined);
    assert.equal(events.filter((x) => x.type === "notify" && x.kind === "done").length, 0);
    fails = false;
    const failed = of(e, keel);
    await e.call("bots.plan.again", { id: plan(e).id, taskId: failed.id });
    await e.call("bots.plan.again", { id: plan(e).id, taskId: failed.id });
    assert.equal(tasks(e).filter((t) => t.botId === keel.id).length, 2, "one new piece however often it is pressed");
    await until(() => of(e, gull).state === "done" && heard(r).length === 2, "the check ran and the rest was heard");
    await assert.rejects(e.call("bots.plan.again", { id: plan(e).id, taskId: of(e, gull).id }), /Only work that failed or stopped/);
  } finally {
    f.restore();
  }
});

test("Taking a piece that waits for failed work out of the line ends the plan", async () => {
  const r = await rig(work({ fails: (t) => t === CHANGE.brief }));
  const { f, e, gull } = r;
  try {
    await make(r, [CHANGE, REVIEW]);
    await start(e);
    await until(() => of(e, gull).after === "Waits for “Add a week view”, which failed", "it waits for failed work");
    await e.call("bots.stopTask", { taskId: of(e, gull).id });
    assert.ok(plan(e).ended);
    assert.equal(of(e, gull).state, "stopped");
  } finally {
    f.restore();
  }
});

const DOCS = { bot: "Wren", title: "Write the docs", brief: "Write the docs of the week view." };
/** The rig with a fourth bot, and what the person was told by a notification. */
async function withWren(turn: Turn) {
  const r = await rig(turn);
  await makeBot(r.e, { name: "Wren", job: "Write docs." });
  const told = (what: RegExp) => r.events.flatMap((x) => (x.type === "notify" && what.test(`${x.title} ${x.body}`) ? [`${x.kind}: ${x.title}. ${x.body}`] : []));
  return { ...r, told, on: (title: string) => tasks(r.e).filter((t) => t.title === title).at(-1)! };
}

test("When what is left of a plan waits for a part that failed, a part that ends well after it is heard, told once and can be landed, and Try again goes on from there", async () => {
  let fails = true;
  const gates = new Gates();
  const r = await withWren(async ({ who, text, sink, signal, cwd }) => {
    if (who) return sink.text("OK.");
    if (text === CHANGE.brief && fails) return sink.error("The tool fell over.");
    if (text === DOCS.brief) (await gates.wait(signal), writeFileSync(join(cwd, "docs.txt"), "docs\n"));
    sink.text("Done.");
  });
  const { f, e, cove, gull, on, told } = r;
  try {
    await make(r, [CHANGE, REVIEW, DOCS]);
    await start(e);
    await until(() => heard(r).length === 1 && idle(e, cove.threadId), "the lead hears the failure");
    assert.equal(plan(e).stood, undefined, "the docs still go on by themselves");
    gates.open();
    await until(() => heard(r).length === 2 && idle(e, cove.threadId), "the lead hears the docs, though the check waits");
    assert.match(heard(r)[1], /Write the docs/);
    assert.match(heard(r)[1], /Still to come:\n- Gull: “Check the week view”/);
    assert.deepEqual(told(/the plan/), ["waiting: Cove: the plan waits for you. “Check the week view” can't go on by itself. The rest has ended."]);
    assert.equal(plan(e).ended, undefined);
    assert.equal(of(e, gull).state, "line");
    const cards = () => toLand(cove.id, e.store.botPlans, tasks(e), e.store.threads);
    assert.deepEqual(cards().map((x) => x.list.map((t) => t.title)), [[DOCS.title]], "Ready to land shows what is done");
    fails = false;
    await e.call("bots.plan.again", { id: plan(e).id, taskId: on(CHANGE.title).id });
    assert.equal(plan(e).stood, undefined, "it goes on again");
    await until(() => Boolean(plan(e).ended) && heard(r).length === 3 && idle(e, cove.threadId), "the change and its check end, and are heard");
    assert.equal(told(/the plan's work is done/).length, 1);
    assert.equal(told(/the plan waits for you/).length, 1, "told once");
  } finally {
    f.restore();
  }
});

for (const [when, last, carries] of [
  ["ends after it", "docs", false],
  ["ended before it", "change", false],
  ["ends after it, where Settings carries sessions on at the reset", "docs", true],
] as const)
  test(`A part of a plan that is out of plan doesn't keep the lead from hearing one that ${when}`, async () => {
    const [change, docs] = [new Gates(), new Gates()];
    const r = await withWren(async ({ who, text, sink, signal }) => {
      if (who) return sink.text("OK.");
      await (text === CHANGE.brief ? change : docs).wait(signal);
      if (text === CHANGE.brief) return sink.limited("You've hit your limit", Date.now() + 3 * 3_600_000);
      sink.text("Done.");
    });
    const { f, e, cove, on, told } = r;
    try {
      if (carries) e.store.setSettings({ resumeAtReset: true });
      await make(r, [CHANGE, DOCS]);
      await start(e);
      await until(() => [CHANGE, DOCS].every((x) => on(x.title).threadId && !idle(e, on(x.title).threadId!)), "both work");
      const out = () => e.store.thread(on(CHANGE.title).threadId!).status === "limited";
      if (last === "docs") {
        change.open();
        await until(out, "the change ran out of plan");
        docs.open();
      } else {
        docs.open();
        await until(() => on(DOCS.title).state === "done", "the docs are done");
        await tick(60);
        assert.equal(heard(r).length, 0, "not heard alone while the change goes on");
        change.open();
      }
      await until(() => heard(r).length === 1 && idle(e, cove.threadId), "the lead hears the docs");
      assert.match(heard(r)[0], /Still to come:\n- Keel: .*out of plan until/);
      assert.equal(on(CHANGE.title).state, "working", "the person carries it on, or Liner does at the reset");
      assert.ok(plan(e).stood);
      assert.equal(told(/the plan waits for you/).length, last === "docs" && !carries ? 1 : 0, "told by the end that found nothing else going, unless it goes on at its reset");
      assert.equal(told(/Add a week view/).length > 0 || told(/limit/i).length > 0, true, "running out of plan was said by itself");
    } finally {
      f.restore();
    }
  });

for (const [when, first] of [["before the others end", true], ["after the others have ended", false]] as const)
  test(`A part whose bot is paused ${when} doesn't keep the lead from hearing them`, async () => {
    const [own, docs] = [new Gates(), new Gates()];
    const r = await withWren(async ({ who, text, sink, signal }) => {
      if (who) return sink.text("OK.");
      if (/your own job/.test(text)) await own.wait(signal);
      if (text === DOCS.brief) await docs.wait(signal);
      sink.text("Done.");
    });
    const { f, e, cove, keel, told, on, p } = r;
    try {
      // Keel is on work of its own, so its part of the plan waits in line.
      await e.bots.call(keel.threadId, "bot_work", { id: "own", project: p.name, title: "Its own work", brief: "Do the work of your own job." });
      await until(() => f.texts.some((x) => /your own job/.test(x.text)), "its own work goes");
      await make(r, [CHANGE, DOCS]);
      await start(e);
      if (first) await e.call("bots.update", { id: keel.id, paused: true });
      docs.open();
      await until(() => on(DOCS.title).state === "done", "the docs are done");
      if (!first) {
        await tick(60);
        assert.equal(heard(r).length, 0, "not heard alone while Keel gets to its part");
        await e.call("bots.update", { id: keel.id, paused: true });
      }
      await until(() => heard(r).length === 1 && idle(e, cove.threadId), "the lead hears the docs");
      assert.equal(told(/“Add a week view” can't go on by itself/).length, first ? 1 : 0, "the person isn't told of what they did themselves just now");
      await e.call("bots.update", { id: keel.id, paused: false });
      own.open();
      await until(() => Boolean(plan(e).ended) && heard(r).length === 2, "and the rest once Keel is on");
    } finally {
      f.restore();
    }
  });

test("A part that asks which model it may use says so to the lead's chat, where the card has the answer, and goes on once it is given", async () => {
  const r = await rig(work());
  const { f, e, events, cove, keel } = r;
  try {
    // The tool its sessions were set to isn't on this computer any more.
    e.store.putBot({ ...e.store.bot(keel.id), work: { agent: "@codex:gpt-6" } });
    await make(r, [CHANGE]);
    await start(e);
    await until(() => Boolean(of(e, keel).ask), "it asks");
    const told = events.flatMap((x) => (x.type === "notify" && x.kind === "waiting" ? [x] : []));
    assert.deepEqual(told.map((x) => [x.threadId, x.title, x.body]), [[cove.threadId, "Cove needs you", "“Add a week view”, Keel's part, waits for your answer about its model."]]);
    await e.call("bots.answerModel", { taskId: of(e, keel).id, pick: of(e, keel).ask!.want });
    await until(() => of(e, keel).state === "done" && Boolean(plan(e).ended), "it is done on the model that was offered");
  } finally {
    f.restore();
  }
});

test("A part that asks which model it may use doesn't keep the lead from hearing one that ended, whether it asked before that or as that one let it go", async () => {
  for (const asks of ["before", "as it goes"] as const) {
    const gate = new Gates();
    const r = await withWren(async ({ who, sink, signal }) => {
      if (who) return sink.text("OK.");
      await gate.wait(signal);
      sink.text("Done.");
    });
    const { f, e, cove, keel, gull, told, on } = r;
    try {
      e.store.putBot({ ...e.store.bot(asks === "before" ? keel.id : gull.id), work: { agent: "@codex:gpt-6" } });
      await make(r, asks === "before" ? [CHANGE, DOCS] : [CHANGE, REVIEW]);
      await start(e);
      if (asks === "before") await until(() => Boolean(on(CHANGE.title).ask), "it asks");
      assert.equal(heard(r).length, 0);
      gate.open();
      await until(() => heard(r).length === 1 && idle(e, cove.threadId), "the lead hears what is done");
      await tick(60);
      assert.equal(heard(r).length, 1);
      assert.equal(Boolean(on(asks === "before" ? CHANGE.title : REVIEW.title).ask), true, "the other still asks");
      assert.deepEqual(toLand(cove.id, e.store.botPlans, tasks(e), e.store.threads).length, 0, "nothing was changed here, so there is nothing to land");
      assert.ok(plan(e).stood);
      // One notification for the question; another only where the rest ended after it.
      assert.equal(told(/waits for your answer about its model/).length, 1);
      assert.equal(told(/the plan waits for you/).length, asks === "before" ? 1 : 0);
    } finally {
      f.restore();
    }
  }
});

test("Leaving a row out takes the rows that wait for it along and brings them back with it; one brought back by itself starts at Start", async () => {
  const r = await rig(work());
  const { f, e, keel, gull, cove } = r;
  try {
    await make(r, [CHANGE, REVIEW, NOTES]);
    const row = (row: string, out: boolean) => e.call<BotPlan>("bots.plan.row", { id: plan(e).id, row, out });
    const outs = () => plan(e).rows.map((x) => Boolean(x.out));
    await row(keel.id, true);
    assert.deepEqual(outs(), [true, true, false]);
    await row(keel.id, false);
    assert.deepEqual(outs(), [false, false, false]);
    await row(gull.id, true);
    await row(keel.id, true);
    await row(keel.id, false);
    assert.deepEqual(outs(), [false, true, false], "one the person left out itself stays out");
    await row(gull.id, false);
    await row(keel.id, true);
    await row(gull.id, false);
    assert.deepEqual(outs(), [true, false, false]);
    await start(e);
    await until(() => tasks(e).length === 2 && tasks(e).every((t) => t.state === "done"), "the two left in ran");
    assert.deepEqual(tasks(e).map((t) => t.botId).sort(), [gull.id, cove.id].sort());
    await assert.rejects(row(keel.id, false), /doesn't wait for Start any more/);
    await make(r, [CHANGE]);
    await e.call("bots.plan.row", { id: plan(e).id, row: keel.id, out: true });
    await assert.rejects(start(e), /Every row is left out/);
  } finally {
    f.restore();
  }
});

test("A new plan replaces the one that waits, which can't start then; Not now stops the asking and Start still works; the bot is told either way with its next turn", async () => {
  const r = await rig(work());
  const { f, e, cove, keel } = r;
  try {
    await make(r, [CHANGE, NOTES]);
    const first = plan(e);
    await e.call("bots.plan.row", { id: first.id, row: keel.id, out: true });
    await write(e, cove, "Give the notes to Keel instead");
    await until(() => idle(e, cove.threadId), "answered");
    const told = f.texts.at(-1)!.text;
    assert.match(told, /^Give the notes to Keel instead\n\n\(From Liner Code: your plan still waits for the person's Start\. They left out Keel\./);
    await make(r, [{ ...NOTES, bot: "Keel" }]);
    assert.equal(e.store.botPlans.find((x) => x.id === first.id)!.state, "replaced");
    await assert.rejects(e.call("bots.plan.start", { id: first.id }), /was replaced/);
    await e.call("bots.plan.later", { id: plan(e).id });
    assert.equal(plan(e).state, "later");
    await start(e);
    await until(() => Boolean(plan(e).ended) && idle(e, cove.threadId), "it ran");
    await tick(40);
    const says = f.texts.filter((x) => x.text.includes("the person pressed Start on your plan"));
    assert.equal(says.length, 0, "the turn that heard all of it needs no word that it was started");
    await write(e, cove, "Thanks");
    await until(() => f.texts.at(-1)!.text === "Thanks", "nothing more is added");
  } finally {
    f.restore();
  }
});

test("Stop holds a plan's work without ending it and Go on carries it on; nothing of it starts, is tried again or is heard meanwhile", async () => {
  const gates = new Gates();
  const r = await rig(work({ gates }));
  const { f, e, cove, keel, gull } = r;
  try {
    await make(r, [CHANGE, REVIEW]);
    await start(e);
    await until(() => Boolean(of(e, keel).threadId) && !idle(e, of(e, keel).threadId!), "the change works");
    await e.call("bots.talk.stop", { id: cove.id });
    await until(() => idle(e, of(e, keel).threadId!), "its turn stopped");
    assert.deepEqual([of(e, keel).state, of(e, keel).held, of(e, gull).state], ["working", true, "line"]);
    assert.match(said(await e.bots.call(cove.threadId, "bot_status", {})), /is stopped until the person goes on/);
    await tick(60);
    assert.equal(tasks(e).filter((t) => t.state === "working").length, 1);
    await assert.rejects(e.call("bots.plan.toHelper", { id: plan(e).id, taskId: of(e, gull).id }), /Press Go on first/);
    // The person may still talk with any of the bots.
    await write(e, keel, "Hello");
    await until(() => f.texts.some((x) => x.text === "Hello") && idle(e, keel.threadId), "Keel answers the person");
    await e.call("bots.talk.goOn", { id: cove.id });
    await until(() => f.texts.some((x) => x.text.includes("Go on from where you stopped")), "its session is told to go on");
    gates.open();
    gates.open();
    gates.open();
    await until(() => Boolean(plan(e).ended) && heard(r).length === 1, "it ends and is heard once");
    assert.equal(tasks(e).length, 2);
  } finally {
    f.restore();
  }
});

test("At twenty messages a plan in the middle holds: what works goes on, nothing new starts, and Go on starts the count again", async () => {
  const gates = new Gates();
  const r = await rig(work({ gates }));
  const { f, e, cove, keel, gull } = r;
  try {
    await make(r, [CHANGE, REVIEW]);
    await start(e);
    e.store.putTalk({ botId: cove.id, between: GROUP_BETWEEN_MAX - 1 });
    await until(() => talk(e, cove).heldBy === "count", "the brief was the twentieth");
    await until(() => !idle(e, of(e, keel).threadId!), "the change works on");
    gates.open();
    await until(() => of(e, keel).state === "done", "and ends");
    await tick(80);
    assert.equal(of(e, gull).state, "line", "the check doesn't start");
    await e.call("bots.talk.goOn", { id: cove.id });
    assert.equal(talk(e, cove).between, 0);
    gates.open();
    await until(() => Boolean(plan(e).ended), "it goes on");
  } finally {
    f.restore();
  }
});

test("Start on the next plan starts the count again, so a plan the person just began isn't stopped in the middle for the one before it", async () => {
  const r = await rig(work());
  const { f, e, cove, keel } = r;
  try {
    const names = ["Wren", "Pip", "Quill", "Ada"];
    for (const name of names) await makeBot(e, { name, job: "Help out." });
    // Seven parts: seven briefs and seven results, as the plan before it had.
    e.store.putTalk({ botId: cove.id, between: 14 });
    await make(r, [...["Cove", "Keel", ...names].map((bot) => ({ bot, title: `Part of ${bot}`, brief: `Do the part of ${bot} now.` })), HELP]);
    await start(e);
    await until(() => Boolean(plan(e).ended) && heard(r).length === 1 && idle(e, cove.threadId), "all seven parts end and are heard");
    assert.equal(talk(e, cove).heldBy, undefined);
    assert.equal(talk(e, cove).between, 14, "its own fourteen");
    assert.ok(!lines(e, cove).some((x) => /Stopped after/.test(x.text ?? "")));
    assert.equal(of(e, keel).state, "done");
  } finally {
    f.restore();
  }
});

test("A bot's part in a plan waits behind work of its own job, and a paused bot's part waits until it is on again", async () => {
  const gates = new Gates();
  const r = await rig(work({ gates }));
  const { f, e, keel, gull, p } = r;
  try {
    await e.bots.call(keel.threadId, "bot_work", { id: "own", project: p.name, title: "Its own work", brief: "Do the work of your own job." });
    await e.call("bots.update", { id: gull.id, paused: true });
    assert.match(await make(r, [CHANGE, { ...REVIEW, after: undefined }]), /Gull is paused, so that work waits until the person turns it on/);
    await start(e);
    await tick(60);
    assert.deepEqual([of(e, keel).state, of(e, keel).after], ["line", "After “Its own work”, its own job"]);
    assert.equal(of(e, gull).state, "line");
    gates.open();
    gates.open();
    await until(() => of(e, keel).state === "done", "after its own");
    await e.call("bots.update", { id: gull.id, paused: false });
    gates.open();
    await until(() => Boolean(plan(e).ended), "and Gull's once it is on");
  } finally {
    f.restore();
  }
});

test("The helper's row is a plain session told nothing of any bot's job or memory, and Use a helper hands it a piece that waits", async () => {
  const gates = new Gates();
  const r = await rig(work({ gates }));
  const { f, e, cove, keel, gull, p } = r;
  try {
    await e.bots.call(keel.threadId, "bot_work", { id: "own", project: p.name, title: "Its own work", brief: "Do the work of your own job." });
    await make(r, [CHANGE, HELP, REVIEW]);
    await start(e);
    const helps = () => tasks(e).filter((t) => t.helper);
    await until(() => Boolean(helps()[0]?.threadId) && !idle(e, helps()[0].threadId!), "the helper works at once");
    const session = e.store.thread(helps()[0].threadId!);
    assert.deepEqual(session.work, { botId: cove.id, taskId: helps()[0].id, helper: true, planIn: cove.id });
    const soul = f.opened.find((o) => o.soul.startsWith("You are a helper in Liner Code"))!.soul;
    assert.match(soul, /one piece of a plan that Cove, one of the person's bots, made/);
    assert.doesNotMatch(soul, /Plan the work and keep it moving|Look after the tests/);
    await e.call("bots.plan.toHelper", { id: plan(e).id, taskId: of(e, keel).id });
    assert.deepEqual([of(e, keel).state, of(e, keel).stoppedBy], ["stopped", "helper"]);
    assert.equal(helps().length, 2);
    await assert.rejects(e.call("bots.plan.again", { id: plan(e).id, taskId: of(e, keel).id }), /A helper does it instead/);
    await tick(60);
    assert.equal(of(e, gull).after, "After “Add a week view”, the helper's part", "the check waits for the helper's piece now");
    assert.equal(heard(r).length, 0, "a piece a helper took over isn't one that went wrong");
    for (let i = 0; i < 6; i++) gates.open();
    await until(() => Boolean(plan(e).ended) && heard(r).length === 1, "all of it ended");
  } finally {
    f.restore();
  }
});

test("In a folder with no commits Start needs the card to have said so, and then one of them writes there at a time", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-plan-bare-")));
  writeFileSync(join(dir, "a.txt"), "one\n");
  const gates = new Gates();
  const r = await rig(work({ gates }), { dir });
  const { f, e, cove, keel } = r;
  try {
    await make(r, [CHANGE, NOTES]);
    assert.deepEqual(await e.call("bots.plan.facts", { id: plan(e).id }), { left: 0, noCommits: true });
    await assert.rejects(start(e), /has no commits yet, so this would work in the folder itself/);
    assert.equal(tasks(e).length, 0);
    await start(e, { inFolder: true });
    await until(() => tasks(e).some((t) => t.state === "working"), "one works");
    await tick(60);
    assert.deepEqual([of(e, keel).state, of(e, cove).state].sort(), ["line", "working"]);
    gates.open();
    gates.open();
    await until(() => Boolean(plan(e).ended), "then the other");
  } finally {
    f.restore();
  }
});

test("Files not committed are told before Start", async () => {
  const r = await rig(work());
  try {
    writeFileSync(join(r.dir, "new.txt"), "mine\n");
    await make(r, [CHANGE]);
    assert.deepEqual(await r.e.call("bots.plan.facts", { id: plan(r.e).id }), { left: 1, noCommits: false });
  } finally {
    r.f.restore();
  }
});

test("bot_plan refuses what couldn't run, in words the bot can act on: an unknown bot or project, two rows, no brief, a wait on nothing, on itself or in a circle, and a bot that lives elsewhere", async () => {
  const r = await rig(work());
  const { f, e, gull, cove } = r;
  try {
    assert.match(await make(r, [{ ...CHANGE, bot: "Tern" }]), /no bot called “Tern”\. The rows can be for: Cove, Keel, Gull, helper\./);
    assert.match(await make(r, [CHANGE, { ...CHANGE, title: "More" }]), /Keel has two rows/);
    assert.match(await make(r, [{ ...CHANGE, brief: "Go" }]), /10 to 8,000 characters/);
    assert.match(await make(r, [{ ...CHANGE, title: "" }]), /title says its work/);
    assert.match(await make(r, [REVIEW]), /Gull waits for Keel, which has no row in this plan/);
    assert.match(await make(r, [{ ...CHANGE, after: "Keel" }]), /names its own row/);
    assert.match(await make(r, [{ ...CHANGE, after: "Gull" }, REVIEW]), /The waits go round in a circle \(Keel waits for Gull waits for Keel\)/);
    assert.match(await make(r, []), /rows is a list/);
    assert.match(said(await e.bots.call(cove.threadId, "bot_plan", { project: "nowhere", rows: [CHANGE] })), /no project called “nowhere”/);
    e.store.putBot({ ...e.store.bot(gull.id), lives: { on: "srv", name: "harbor", state: "gone", moveId: "mv", at: 1 } });
    assert.match(await make(r, [{ ...REVIEW, after: undefined }]), /Gull lives on harbor now\. It can't take part/);
    assert.equal(e.store.botPlans.length, 0);
  } finally {
    f.restore();
  }
});

test("Start is refused while a bot of the plan lives elsewhere, the lead is paused, or its chat is stopped", async () => {
  const r = await rig(work());
  const { f, e, gull, cove } = r;
  try {
    await make(r, [CHANGE, REVIEW]);
    e.store.putBot({ ...e.store.bot(gull.id), lives: { on: "srv", name: "harbor", state: "gone", moveId: "mv", at: 1 } });
    await assert.rejects(start(e), /Gull lives on harbor now\. Leave its row out/);
    await e.call("bots.plan.row", { id: plan(e).id, row: gull.id, out: true });
    await e.call("bots.update", { id: cove.id, paused: true });
    await assert.rejects(start(e), /Cove is paused/);
    await e.call("bots.update", { id: cove.id, paused: false });
    await e.call("bots.talk.stop", { id: cove.id });
    await assert.rejects(start(e), /Press Go on first/);
    await e.call("bots.talk.goOn", { id: cove.id });
    await start(e);
    await until(() => Boolean(plan(e).ended), "then it starts");
  } finally {
    f.restore();
  }
});

test("A restart with a plan half started makes the work that is missing, briefs it once, and hears what came back once", async () => {
  const gates = new Gates();
  const r = await rig(work({ gates }));
  const { cove, keel, gull, p } = r;
  try {
    await make(r, [CHANGE, REVIEW, NOTES]);
    const now = Date.now();
    // As a stop right after Start leaves it: the plan started, one of its tasks made, none of its sessions.
    r.e.store.putPlan({ ...plan(r.e), state: "started", started: now });
    r.e.store.putTask({ id: "task_one", botId: keel.id, key: `g-${plan(r.e).id}-${keel.id}`, title: CHANGE.title, brief: CHANGE.brief, projectId: p.id, state: "line", planIn: cove.id, planId: plan(r.e).id, createdAt: now });
    const e = again(r);
    e.bots.start();
    assert.equal(tasks(e).length, 3);
    await until(() => [keel, cove].every((b) => of(e, b).state === "working" && of(e, b).threadId && !idle(e, of(e, b).threadId!)), "both that may, work");
    e.bots.start();
    assert.equal(tasks(e).length, 3, "started again, nothing is made twice");
    assert.equal(of(e, gull).state, "line", "the one that waits still waits");
    for (let i = 0; i < 4; i++) gates.open();
    await until(() => Boolean(plan(e).ended) && heard(r).length === 1, "all ended, heard once");
    assert.equal(r.f.texts.filter((x) => x.text === CHANGE.brief).length, 1);
    // And again once it is over: nothing is made or told anew.
    const e2 = again({ ...r, e });
    e2.bots.start();
    await tick(100);
    assert.equal(tasks(e2).length, 3);
    assert.equal(heard(r).length, 1);
  } finally {
    r.f.restore();
  }
});

for (const carries of [false, true])
  test(`A restart as the lead begins to hear a plan's results gives them once more, and it speaks of them, with carrying on after a restart switched ${carries ? "on" : "off"}`, async () => {
    const gates = new Gates();
    let cut = true;
    const r = await rig(async ({ who, text, sink, signal }) => {
      if (who === "Cove" && BACK.test(text)) return cut ? gates.wait(signal) : sink.text("Keel added the week view.");
      sink.text("Done.");
    });
    try {
      r.e.store.setSettings({ continueAfterRestart: carries });
      await make(r, [CHANGE]);
      await start(r.e);
      await until(() => heard(r).length === 1 && !idle(r.e, r.cove.threadId), "the lead's turn that hears it");
      const e = again(r);
      cut = false;
      const n = r.f.texts.length;
      e.runtime.continueAfterRestart();
      e.bots.start();
      const says = () => e.store.timeline(r.cove.threadId).filter((x) => x.kind === "text" && /Keel added/.test(x.text)).length;
      await until(() => says() > 0 && idle(e, r.cove.threadId), "the lead says what came of it");
      await tick(80);
      assert.deepEqual([says(), r.f.texts.slice(n).filter((x) => BACK.test(x.text)).length, r.f.texts.length - n], [1, 1, 1], "one turn, and no Continue beside it");
      e.bots.wakes.stop();
    } finally {
      r.f.restore();
    }
  });

test("A plan stopped before a restart stays stopped, and Go on after it carries its work on", async () => {
  const gates = new Gates();
  const r = await rig(work({ gates }));
  const { cove, keel } = r;
  try {
    await make(r, [CHANGE]);
    await start(r.e);
    await until(() => Boolean(of(r.e, keel).threadId) && !idle(r.e, of(r.e, keel).threadId!), "it works");
    await r.e.call("bots.talk.stop", { id: cove.id });
    await until(() => idle(r.e, of(r.e, keel).threadId!), "stopped");
    const e = again(r);
    e.runtime.continueAfterRestart();
    e.bots.start();
    await tick(100);
    assert.deepEqual([of(e, keel).state, of(e, keel).held, idle(e, of(e, keel).threadId!)], ["working", true, true]);
    await e.call("bots.talk.goOn", { id: cove.id });
    gates.open();
    gates.open();
    await until(() => Boolean(plan(e).ended), "it goes on");
  } finally {
    r.f.restore();
  }
});

test("Deleting a bot of a plan takes its row out of one that waits and stops its part of one going, which the lead hears; deleting the lead stops all of its plan and tells nobody it is done", async () => {
  const gates = new Gates();
  const r = await rig(work({ gates }));
  const { f, e, events, cove, keel, gull } = r;
  try {
    const tern = await makeBot(e, { name: "Tern" });
    await make(r, [{ ...CHANGE, bot: "Tern" }, { ...REVIEW, after: "Tern" }, NOTES]);
    await e.call("bots.remove", { id: tern.id });
    assert.deepEqual(plan(e).rows.map((x) => [x.botId, x.out, x.after]), [[gull.id, true, undefined], [cove.id, undefined, undefined]]);
    await make(r, [CHANGE, { ...REVIEW, after: undefined }]);
    await start(e);
    await until(() => tasks(e).every((t) => t.threadId && !idle(e, t.threadId)), "both work");
    await e.call("bots.remove", { id: keel.id });
    await until(() => heard(r).length === 1 && idle(e, cove.threadId), "the lead hears it");
    assert.match(heard(r)[0], /Keel was deleted before this work ended/);
    events.length = 0;
    const gulls = of(e, gull).id;
    await e.call("bots.remove", { id: cove.id });
    const left = tasks(e).find((t) => t.id === gulls)!;
    assert.deepEqual([left.state, left.stoppedBy], ["stopped", "end"]);
    assert.equal(e.store.botPlans.length, 0);
    assert.equal(events.filter((x) => x.type === "notify" && x.kind === "done").length, 0);
  } finally {
    f.restore();
  }
});

test("Work that waits for a part of a bot that was deleted stays in line and says why, whatever ends elsewhere: it has nothing to read", async () => {
  const r = await rig(work());
  const { f, e, cove, keel, gull } = r;
  try {
    await e.call("bots.update", { id: keel.id, paused: true });
    await make(r, [CHANGE, REVIEW]);
    await start(e);
    await e.call("bots.remove", { id: keel.id });
    await until(() => idle(e, cove.threadId) && of(e, gull).after === "Waits for “Add a week view”, whose bot was deleted", "it says why");
    await write(e, cove, "How is it going?");
    await until(() => idle(e, cove.threadId), "a turn elsewhere");
    await tick(150);
    assert.deepEqual([of(e, gull).state, of(e, gull).threadId, of(e, gull).after], ["line", undefined, "Waits for “Add a week view”, whose bot was deleted"]);
    assert.equal(plan(e).ended, undefined, "the plan isn't finished");
    // Taken out by the person, it ends the plan.
    await e.call("bots.stopTask", { taskId: of(e, gull).id });
    assert.ok(plan(e).ended);
  } finally {
    f.restore();
  }
});

test("A finished piece of a plan lands through the same Land as any of a bot's work, one press a piece", async () => {
  const r = await rig(work({ does: (cwd, text) => text === CHANGE.brief && writeFileSync(join(cwd, "week.txt"), "seven columns\n") }));
  const { f, e, dir, keel, gull } = r;
  try {
    await make(r, [CHANGE, REVIEW]);
    await start(e);
    await until(() => Boolean(plan(e).ended) && idle(e, of(e, keel).threadId!) && idle(e, of(e, gull).threadId!), "all ended");
    assert.ok((e.store.thread(of(e, keel).threadId!).toReview ?? 0) > 0, "the change waits for Land");
    assert.equal(e.store.thread(of(e, gull).threadId!).toReview ?? 0, 0, "the check changed nothing of its own");
    await e.call("bots.land", { taskId: of(e, keel).id });
    assert.equal(readFileSync(join(dir, "week.txt"), "utf8"), "seven columns\n");
    assert.ok(of(e, keel).landed);
    assert.equal(e.store.thread(of(e, keel).threadId!).toReview ?? 0, 0);
    assert.match((await git(dir, "log", "--oneline")).split("\n")[0], /Add a week view/);
  } finally {
    f.restore();
  }
});

test("A check that changed something on top of the work it read lands after that work, with no conflict", async () => {
  const r = await rig(
    work({
      does: (cwd, text) => {
        if (text === CHANGE.brief) writeFileSync(join(cwd, "a.txt"), "one\ntwo\n");
        if (text === NOTES.brief) writeFileSync(join(cwd, "a.txt"), "one\ntwo\nthree\n");
      },
    }),
  );
  const { f, e, dir, cove, keel } = r;
  try {
    await make(r, [CHANGE, { ...NOTES, after: "Keel" }]);
    await start(e);
    await until(() => Boolean(plan(e).ended) && idle(e, of(e, cove).threadId!) && idle(e, cove.threadId), "both ended");
    await e.call("bots.land", { taskId: of(e, keel).id });
    await e.call("bots.land", { taskId: of(e, cove).id });
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "one\ntwo\nthree\n");
  } finally {
    f.restore();
  }
});
