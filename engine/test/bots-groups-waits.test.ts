/*
  A row of a group's plan that waits for another row (GroupRow.after, engine/src/bot-groups.ts): made at Start, started only
  once the work it waits for ended done, still waiting (and saying why) when that work failed or its bot was taken out, released
  by Try again, no wait on a row left out, refused when it names no row, its own row or goes round in a circle, the plan-done
  notice waiting for it, and all of it kept across a restart. Claude Code is faked (bots-stand-in.ts). Run with
  `node --test engine/test/bots-groups-waits.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BotGroup, EngineEvent } from "../../contracts/src/index.ts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addProject, bootWithGroups as boot, fake, Gates, git, makeBot, makeGroup, planIn, repo, tick, until, within, type Engine } from "./bots-stand-in.ts";

const said = (r: { content: { type: string; text?: string }[] }) => r.content.map((c) => c.text ?? "").join("\n");
const idle = (e: Engine, id: string) => !e.runtime.isRunning(id);
const tasksOf = (e: Engine, g: BotGroup) => e.store.botTasks.filter((t) => t.groupId === g.id);
const noteTexts = (e: Engine, g: BotGroup) => e.store.timeline(e.store.botGroup(g.id).threadId).flatMap((x) => (x.kind === "groupnote" ? [x.text] : []));
const inChat = (cwd: string) => cwd.includes("/bots/");

const CHANGE = { bot: "Keel", part: "Makes the change", title: "Make the change", brief: "Make the change to the login form." };
const REVIEW = { bot: "Gull", part: "Reviews the change", title: "Review the change", brief: "Review the change to the login form.", after: "Keel" };

/** An engine with a project, three bots (Pilot leads, Keel and Gull), and a group of them made, its first turn over. */
async function rig(o: { helper?: boolean } = {}) {
  const e = boot();
  const p = await addProject(e, await repo());
  const pilot = await makeBot(e, { name: "Pilot", job: "Plan the work and keep it moving." });
  const keel = await makeBot(e, { name: "Keel", job: "Look after the tests." });
  const gull = await makeBot(e, { name: "Gull", job: "Read pull requests.", limit: "reads" });
  const g = await makeGroup(e, pilot, p.id, "Fix the login form and add a test", { others: [keel, gull], helper: o.helper ?? false });
  await until(() => e.store.thread(g.threadId).turns === 1 && idle(e, g.threadId), "the lead answered the person's first message");
  return { e, p, pilot, keel, gull, g };
}

test("A row that waits for another row's work is made at Start but starts only once that work ended done, and says what it waits for", async () => {
  const gates = new Gates();
  const order: string[] = [];
  const f = fake(async (t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    order.push(t);
    if (t === CHANGE.brief) await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, keel, gull, g } = await rig({ helper: true });
    const events: EngineEvent[] = [];
    e.store.on((x) => void events.push(x));
    const r = await planIn(e, g, [CHANGE, REVIEW, { bot: "helper", part: "Writes a test", title: "Write a test", brief: "Write a test for the login change.", after: "keel" }]);
    assert.ok(!r.isError, said(r));
    assert.deepEqual(e.store.botGroup(g.id).plan!.rows.map((x) => [x.botId ?? x.who, x.after]), [[e.store.botGroup(g.id).leadId, undefined], [keel.id, undefined], [gull.id, keel.id], ["helper", keel.id]]);
    await e.call("botGroups.start", { id: g.id });
    const of = (k: string) => tasksOf(e, g).find((t) => (k === "helper" ? t.helper : !t.helper && t.botId === k))!;
    await until(() => order.length > 0, "Keel's change works");
    await tick(60);
    for (const k of [gull.id, "helper"]) {
      assert.equal(of(k).state, "line", "made at Start, in line");
      assert.equal(of(k).threadId, undefined, "not started");
      assert.equal(of(k).after, "After “Make the change”, Keel's part");
    }
    assert.ok(noteTexts(e, g).includes("Gull begins after “Make the change”, Keel's part."));
    assert.ok(noteTexts(e, g).includes("The helper begins after “Make the change”, Keel's part."));
    assert.deepEqual(order, [CHANGE.brief], "only the change has begun");
    const status = said(await within(e.bots.call(g.threadId, "group_status", {}), "group_status"));
    assert.match(status, /Gull: Reviews the change\. Work: “Review the change”, after Keel's work/);
    assert.match(status, /waits in line \(after “Make the change”, Keel's part\)/);
    gates.open();
    await until(() => tasksOf(e, g).every((t) => t.state === "done"), "every piece ended done");
    assert.equal(order[0], CHANGE.brief);
    assert.deepEqual(order.slice(1).sort(), [REVIEW.brief, "Write a test for the login change."].sort(), "the waiting rows started after the change");
    await tick(60);
    assert.equal(events.filter((x) => x.type === "notify" && x.kind === "done").length, 1, "told once, when all of it ended");
  } finally {
    f.restore();
  }
});

test("A row whose awaited work failed keeps waiting and says so, the plan-done notice waits for it, and Try again on the failed work releases it", async () => {
  let fails = true;
  const f = fake(async (t, sink, _s, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    if (t === CHANGE.brief && fails) return sink.error("The tool fell over.");
    sink.text("Done.");
  });
  try {
    const { e, gull, keel, g } = await rig();
    const events: EngineEvent[] = [];
    e.store.on((x) => void events.push(x));
    await planIn(e, g, [CHANGE, REVIEW]);
    await e.call("botGroups.start", { id: g.id });
    const keels = () => tasksOf(e, g).filter((t) => t.botId === keel.id).sort((x, y) => x.createdAt - y.createdAt);
    const review = () => tasksOf(e, g).find((t) => t.botId === gull.id)!;
    await until(() => keels()[0]?.state === "failed", "the change failed");
    await until(() => review().after === "Waits for “Make the change”, which failed", "the review says why it waits");
    await tick(60);
    assert.equal(review().state, "line", "not ended, not started");
    assert.equal(events.filter((x) => x.type === "notify" && x.kind === "done").length, 0, "the plan isn't done while a row waits");
    // A new plan now would lose the wait, so it is refused in words the lead can act on.
    await until(() => idle(e, g.threadId), "the lead is quiet");
    const refused = await planIn(e, g, [{ bot: "Keel", part: "Tries again", title: "Another go", brief: "Have another go at the login form." }]);
    assert.equal(refused.isError, true);
    assert.match(said(refused), /still waits for another row's \(Gull\)/);
    fails = false;
    await e.call("botGroups.again", { id: g.id, taskId: keels()[0].id });
    await until(() => keels()[1]?.state === "done" && review().state === "done", "the new change ended done and released the review");
    await tick(60);
    assert.equal(events.filter((x) => x.type === "notify" && x.kind === "done").length, 1, "told once, when all of it ended");
  } finally {
    f.restore();
  }
});

test("A row whose awaited work's bot was taken out doesn't start and says why", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, keel, gull, g } = await rig();
    await planIn(e, g, [CHANGE, REVIEW]);
    await e.call("botGroups.start", { id: g.id });
    const change = () => tasksOf(e, g).find((t) => t.botId === keel.id)!;
    const review = () => tasksOf(e, g).find((t) => t.botId === gull.id)!;
    await until(() => Boolean(change().threadId) && e.runtime.isRunning(change().threadId!), "Keel's change works");
    await e.call("botGroups.takeOut", { id: g.id, botId: keel.id });
    await until(() => review().after === "Waits for “Make the change”, whose bot was taken out", "the review says why it waits");
    await tick(60);
    assert.equal(review().state, "line");
    assert.equal(review().threadId, undefined);
    gates.open();
  } finally {
    f.restore();
  }
});

test("A wait on a row the person left out is no wait: the row starts at Start", async () => {
  const f = fake((_t, sink) => sink.text("Done."));
  try {
    const { e, keel, gull, g } = await rig();
    await planIn(e, g, [CHANGE, REVIEW]);
    await e.call("botGroups.row", { id: g.id, row: keel.id, out: true });
    await e.call("botGroups.start", { id: g.id });
    const review = () => tasksOf(e, g).find((t) => t.botId === gull.id)!;
    await until(() => review()?.state === "done", "the review ran at once");
    assert.ok(!tasksOf(e, g).some((t) => t.botId === keel.id), "nothing made for the row left out");
  } finally {
    f.restore();
  }
});

test("A plan whose waits name no row of it, name a row's own, wait on a row with no work or go round in a circle is refused in words the lead can act on", async () => {
  const f = fake((_t, sink) => sink.text("OK."));
  try {
    const { e, g } = await rig();
    const no = async (rows: { bot: string; part: string; title?: string; brief?: string; after?: string }[], words: RegExp) => {
      const r = await planIn(e, g, rows);
      assert.equal(r.isError, true, JSON.stringify(rows));
      assert.match(said(r), words);
      assert.equal(e.store.botGroup(g.id).plan, undefined, "no plan was made");
    };
    await no([CHANGE, { ...REVIEW, after: "Nobody" }], /Gull's after names “Nobody”, which has no row in this plan\. after is another row's bot: Pilot, Keel, Gull\./);
    await no([CHANGE, { ...REVIEW, after: "Gull" }], /Gull's after names its own row/);
    await no([CHANGE, { ...REVIEW, after: "helper" }], /which has no row in this plan/);
    await no([CHANGE, { ...REVIEW, after: "Pilot" }], /Gull waits for Pilot, which has no work in this plan/);
    await no([{ ...CHANGE, after: "Gull" }, REVIEW], /The waits go round in a circle \((Keel waits for Gull waits for Keel|Gull waits for Keel waits for Gull)\)/);
    await no([{ bot: "Keel", part: "Watches", after: "Gull" }, REVIEW], /Keel has no work, so it has nothing to wait with/);
    const ok = await planIn(e, g, [CHANGE, REVIEW]);
    assert.ok(!ok.isError, said(ok));
  } finally {
    f.restore();
  }
});

test("A row waiting for failed work still waits after a restart, and Try again after the restart releases it", async () => {
  let fails = true;
  const f = fake(async (t, sink, _s, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    if (t === CHANGE.brief && fails) return sink.error("The tool fell over.");
    sink.text("Done.");
  });
  try {
    const { e, keel, gull, g } = await rig();
    await planIn(e, g, [CHANGE, REVIEW]);
    await e.call("botGroups.start", { id: g.id });
    const keels = (x: Engine) => tasksOf(x, g).filter((t) => t.botId === keel.id).sort((a, b) => a.createdAt - b.createdAt);
    const review = (x: Engine) => tasksOf(x, g).find((t) => t.botId === gull.id)!;
    await until(() => keels(e)[0]?.state === "failed" && review(e).after?.endsWith("which failed") === true, "the change failed and the review waits");
    await until(() => idle(e, g.threadId), "the lead heard it");
    e.store.flush();
    const again = boot(e.home);
    again.bots.start();
    await tick(120);
    assert.equal(review(again).state, "line", "still waiting after the restart");
    assert.equal(review(again).threadId, undefined);
    assert.equal(review(again).after, "Waits for “Make the change”, which failed");
    fails = false;
    await again.call("botGroups.again", { id: g.id, taskId: keels(again)[0].id });
    await until(() => keels(again)[1]?.state === "done" && review(again).state === "done", "Try again released the review");
  } finally {
    f.restore();
  }
});

test("A row that waits for another row's work starts in a copy that has that work, committed or not, without its ignored files, and the awaited copy is left as it was", async () => {
  const seen: { a?: string; login: boolean; env: boolean; base?: string } = { login: false, env: false };
  let changed = "";
  const f = fake(async (t, sink, _s, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    if (t === CHANGE.brief) {
      changed = cwd;
      // One change committed in the copy and the rest left as the agent left it: edited, new and ignored files.
      writeFileSync(join(cwd, "b.txt"), "bee\nsting\n");
      await git(cwd, "commit", "-q", "-am", "sting");
      writeFileSync(join(cwd, "a.txt"), "one\ntwo\n");
      writeFileSync(join(cwd, "login.txt"), "the new form\n");
      writeFileSync(join(cwd, ".gitignore"), ".env\n");
      writeFileSync(join(cwd, ".env"), "SECRET=keel\n");
    }
    if (t === REVIEW.brief) {
      seen.a = readFileSync(join(cwd, "a.txt"), "utf8");
      seen.base = readFileSync(join(cwd, "b.txt"), "utf8");
      seen.login = existsSync(join(cwd, "login.txt"));
      seen.env = existsSync(join(cwd, ".env"));
    }
    sink.text("Done.");
  });
  try {
    const { e, gull, g } = await rig();
    await planIn(e, g, [CHANGE, REVIEW]);
    await e.call("botGroups.start", { id: g.id });
    await until(() => tasksOf(e, g).every((t) => t.state === "done"), "the change and the review ended done");
    const review = tasksOf(e, g).find((t) => t.botId === gull.id)!;
    assert.notEqual(e.store.thread(review.threadId!).worktree?.path, changed, "the review has a copy of its own");
    assert.equal(seen.base, "bee\nsting\n", "the review's copy has the change's commit");
    assert.equal(seen.a, "one\ntwo\n", "and its edit, not committed");
    assert.ok(seen.login, "and its new file");
    assert.ok(!seen.env, "but not a file git ignores");
    const status = await git(changed, "status", "--porcelain");
    assert.match(status, / M a\.txt/, "the change's copy keeps its edit uncommitted");
    assert.match(status, /\?\? login\.txt/, "and its new file untracked");
    assert.equal((await git(changed, "log", "--format=%s", "-1")).trim(), "sting", "and no commit was added to it");
  } finally {
    f.restore();
  }
});
