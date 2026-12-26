/*
  What the app says of a plan in a bot's own chat and of what bots said to each other (ui/src/app/bots/plan-words.ts), and what its
  cards may press: how each row stands, when Start can be pressed, what waits for Land, the amber for the lists, and a chain in the
  order it was said. Run with `node --test engine/test/bots-plan-ui.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot, BotAsk, BotPlan, BotTask, Thread } from "../../contracts/src/index.ts";
import { modelAsk } from "../../ui/src/app/bots/words.ts";
import { canLand, canStart, chainOf, chainOthers, goingPlan, handOns, handOnWords, landButton, landSums, landWhat, NOTHING_IN, pairSaid, planHead, planNeeds, planNoteWords, planRows, rowTask, sentState, talking, toLand, waitingFor, waitOrder } from "../../ui/src/app/bots/plan-words.ts";

const bot = (id: string, name: string, o: Partial<Bot> = {}) => ({ id, name, face: { shape: "round", tint: "teal" }, job: "", version: 1, agent: "@claude:x", limit: "shows", projectId: `p_${id}`, threadId: `t_${id}`, createdAt: 1, updatedAt: 1, ...o }) as Bot;
const bots = [bot("cove", "Cove"), bot("pilot", "Pilot"), bot("keel", "Keel", { limit: "reads" }), bot("quill", "Quill")];
const plan = (o: Partial<BotPlan> = {}): BotPlan => ({
  id: "plan1",
  botId: "cove",
  projectId: "pr",
  rows: [
    { who: "bot", botId: "pilot", title: "Add a week view", brief: "b" },
    { who: "bot", botId: "keel", title: "Check the week view", brief: "b", after: "pilot" },
    { who: "bot", botId: "quill", title: "Write the release notes", brief: "b" },
  ],
  state: "asking",
  at: 1,
  updatedAt: 1,
  ...o,
});
const task = (who: string, o: Partial<BotTask> = {}): BotTask => ({ id: `task_${who}`, botId: who, key: `g-plan1-${who}`, title: `Work of ${who}`, brief: "b", projectId: "pr", state: "working", threadId: `s_${who}`, planIn: "cove", planId: "plan1", createdAt: 1, ...o });
const session = (who: string, o: Partial<Thread> = {}) => ({ id: `s_${who}`, status: "running", turns: 1, work: { botId: who, taskId: `task_${who}`, planIn: "cove" }, worktree: { path: "/x", branch: "b" }, ...o }) as Thread;
const at = () => "10:12";

test("Before Start each row says whose it is and what it waits for, with an x, and Bring back on one left out", () => {
  const p = plan();
  const rows = planRows(p, { bots, tasks: [], threads: [] });
  assert.deepEqual(rows.map((r) => [r.who, r.state, r.acts]), [["Pilot", "", ["out"]], ["Keel, once Pilot is done", "", ["out"]], ["Quill", "", ["out"]]]);
  p.rows[0].out = true;
  assert.deepEqual(planRows(p, { bots, tasks: [], threads: [] }).slice(0, 2).map((r) => [r.who, r.acts]), [["Pilot", ["back"]], ["Keel", ["out"]]]);
  assert.equal(planHead(p, { project: "foreshore", rows, at }), "foreshore");
  assert.equal(planHead(plan({ state: "later" }), { project: "foreshore", rows, at }), "Not started");
});

test("Start can be pressed only once the card has said where the work goes, with a row left in, the lead on, nothing stopped and the project there", () => {
  const facts = { left: 0, noCommits: false };
  const cove = bots[0];
  assert.equal(canStart(plan(), facts, "foreshore", cove, undefined), true);
  assert.equal(canStart(plan(), null, "foreshore", cove, undefined), false, "not before the facts are in");
  assert.equal(canStart(plan(), facts, undefined, cove, undefined), false);
  assert.equal(canStart(plan(), facts, "foreshore", { ...cove, paused: true }, undefined), false);
  assert.equal(canStart(plan(), facts, "foreshore", cove, { botId: "cove", between: 3, heldBy: "you" }), false);
  const none = plan();
  for (const r of none.rows) r.out = true;
  assert.equal(canStart(none, facts, "foreshore", cove, undefined), false);
  assert.equal(planNoteWords(none, facts, "foreshore", cove, undefined), NOTHING_IN);
  assert.equal(planNoteWords(plan(), { left: 0, noCommits: true }, "foreshore", cove, undefined), "foreshore has no commits yet, so this works in the folder itself, one at a time.");
  assert.equal(planNoteWords(plan(), { left: 1, noCommits: false }, "foreshore", cove, undefined), "1 file you haven't committed won't be in the copies.");
});

test("After Start each row says how its part stands: working, waiting for whom, stopped, asking you, out of plan, failed, ready to land, landed", () => {
  const p = plan({ state: "started", started: 5 });
  const see = (tasks: BotTask[], threads: Thread[], talk?: { botId: string; between: number; heldBy?: "you" | "count" }, list = bots) => planRows(p, { bots: list, tasks, threads, talk }).map((r) => [r.state, r.mark, r.acts.join()]);
  const line = task("keel", { state: "line", threadId: undefined, after: "After “Add a week view”, Pilot's part" });
  assert.deepEqual(see([task("pilot"), line], [session("pilot")]), [["Working", "working", ""], ["Waits for Pilot", "new", "drop"], ["Starting", undefined, ""]]);
  assert.deepEqual(see([task("pilot", { held: true }), line], [session("pilot", { status: "done", stopped: true })], { botId: "cove", between: 1, heldBy: "you" }).slice(0, 2), [["Stopped", "stopped", ""], ["Waits for Pilot", "new", ""]]);
  assert.deepEqual(see([task("pilot")], [session("pilot", { status: "waiting", unread: true })])[0], ["Asks you", "needs", ""]);
  assert.deepEqual(see([task("pilot")], [session("pilot", { status: "limited" })])[0], ["Out of plan", "limit", "helper"]);
  assert.deepEqual(see([task("pilot", { state: "failed" }), line], [session("pilot", { status: "error" })]).slice(0, 2), [["Failed", "problem", "again"], ["Waits for Pilot", "new", "drop"]]);
  assert.deepEqual(see([task("quill", { state: "line", threadId: undefined })], [], undefined, [...bots.slice(0, 3), { ...bots[3], paused: true }])[2], ["Quill is paused", "new", "helper"]);
  assert.deepEqual(see([task("quill", { state: "line", threadId: undefined, after: "After “Tidy up”, its own job" })], [])[2], ["After its own work", "new", "drop"]);
  const done = { state: "done" as const, endedAt: 9 };
  assert.deepEqual(see([task("pilot", done), task("keel", done)], [session("pilot", { status: "done", toReview: 3 }), session("keel", { status: "done", toReview: 0 })]).slice(0, 2), [["Ready to land", "ready", ""], ["Done", "done", ""]]);
  assert.deepEqual(see([task("pilot", { ...done, landed: { at: 9, files: 3 } })], [session("pilot", { status: "done", toReview: 0 })])[0], ["Landed", "done", ""]);
});

test("A part that asks which model it may use says it waits for your OK and has the answer on its row, and it is the lead that asks, whose chat has the card", () => {
  const p = plan({ state: "started", started: 5 });
  const asks = task("pilot", { state: "line", threadId: undefined, ask: { why: "gone", want: { agent: "@claude:x" }, usual: { agent: "@codex:y" } } });
  const see = (t: BotTask, talk?: { botId: string; between: number; heldBy?: "you" }) => planRows(p, { bots, tasks: [t], threads: [], talk })[0];
  assert.deepEqual([see(asks).state, see(asks).mark, see(asks).tone, see(asks).acts], ["Waits for your OK", "needs", "warn", ["model", "drop"]]);
  assert.deepEqual([see(asks, { botId: "cove", between: 1, heldBy: "you" }).state, see(asks, { botId: "cove", between: 1, heldBy: "you" }).acts], ["Stopped", []], "nothing to answer while you stopped it");
  assert.equal(modelAsk(bots[0], [asks])?.id, asks.id);
  assert.equal(modelAsk(bots[1], [asks]), undefined, "Pilot's own chat has nothing to answer");
  assert.equal(modelAsk(bots[1], [{ ...asks, planIn: undefined, planId: undefined }])?.id, asks.id, "its own work is its own to ask about");
  const card = readFileSync(new URL("../../ui/src/app/bots/PlanCard.tsx", import.meta.url), "utf8");
  assert.match(card, /rpc\("bots\.answerModel", \{ taskId: id, pick: ask!\.want \}\)/, "the press allows the model the button names");
});

test("What waits for a part whose bot you deleted says so, with no session starting for it", () => {
  const p = plan({ state: "started", started: 5 });
  const line = task("keel", { state: "line", threadId: undefined, after: "Waits for “Add a week view”, whose bot was deleted" });
  const rows = planRows(p, { bots: bots.filter((b) => b.id !== "pilot"), tasks: [line], threads: [] });
  assert.deepEqual(rows.slice(0, 2).map((r) => [r.state, r.acts]), [["Gone", []], ["Waits for a bot you deleted", ["drop"]]]);
});

test("A row's part is its newest piece: Try again's, or the helper's that took it over, which the card says", () => {
  const p = plan({ state: "started", started: 5 });
  const list = [task("pilot", { state: "stopped", stoppedBy: "helper" }), task("pilot", { id: "h", botId: "cove", helper: true, key: "g-plan1-pilot-helper", createdAt: 2, threadId: "s_h" })];
  assert.equal(rowTask(p, p.rows[0], list)!.id, "h");
  assert.equal(planRows(p, { bots, tasks: list, threads: [] })[0].who, "A helper, for Pilot");
});

test("The amber for the lists: while a plan waits for Start and while a finished one has something to land, not after Not now, nor for work landed, read-only or in the folder itself", () => {
  const done = { state: "done" as const };
  const need = (p: BotPlan, tasks: BotTask[] = [], threads: Thread[] = []) => planNeeds({ id: "cove" }, [p], tasks, threads);
  assert.equal(need(plan()), "start");
  assert.equal(planNeeds({ id: "pilot" }, [plan()], [], []), undefined, "only the lead's");
  assert.equal(need(plan({ state: "later" })), undefined);
  assert.equal(planNeeds({ id: "cove", lives: { on: "srv", name: "harbor", state: "gone", moveId: "m", at: 1 } }, [plan()], [], []), undefined, "not for a bot that moved away: its presses are there");
  const over = plan({ state: "started", started: 5, ended: 9 });
  const ready = session("pilot", { status: "done", toReview: 2 });
  assert.equal(need(over, [task("pilot", done)], [ready]), "land");
  assert.equal(need({ ...over, ended: undefined }, [task("pilot", done)], [ready]), undefined, "not while the plan still goes");
  assert.equal(need({ ...over, ended: undefined, stood: 8 }, [task("pilot", done), task("keel", { state: "line", threadId: undefined })], [ready]), "land", "but once what is left of it waits for you");
  assert.equal(need(over, [task("pilot", { ...done, landed: { at: 1, files: 2 } })], [ready]), undefined);
  assert.equal(need(over, [task("pilot", { ...done, inFolder: true })], [ready]), undefined);
  assert.equal(need(over, [task("keel", done)], [session("keel", { status: "done", toReview: 2, work: { botId: "keel", taskId: "task_keel", reads: true } })]), undefined);
  assert.deepEqual(toLand("cove", [over], [task("quill", done), task("pilot", done)], [ready, session("quill", { status: "done", toReview: 1 })])[0].list.map((t) => t.botId), ["pilot", "quill"], "in the rows' order, as they land");
});

test("The Land button says no more than it lands, and a check made on top of a change counts only what it changed itself", () => {
  assert.deepEqual([landButton(1, 1), landButton(2, 2), landButton(3, 3), landButton(1, 2), landButton(2, 2, "Push")], ["Land", "Land both", "Land all 3", "Land 1 of 2", "Push both"]);
  assert.equal(landWhat([{ title: "Add a week view" }, { title: "Write the notes" }], "foreshore"), "Add a week view and Write the notes, in foreshore.");
  assert.deepEqual(landSums([{ facts: { files: 3, added: 148, removed: 20 }, onTop: false }, { facts: { files: 4, added: 150, removed: 20 }, own: { count: 1, added: 2, removed: 0 }, onTop: true }]), { files: 4, added: 150, removed: 20 });
});

test("A chain reads in the order it was said, each answer in its place, and says how far it was handed on; between two bots only their own words show", () => {
  const a = (id: string, from: string, to: string, hop: number, t: number, o: Partial<BotAsk> = {}): BotAsk => ({ id, origin: "cove", from, to, text: `${from} asks`, hop, state: "answered", answer: `${to} answers`, tries: 1, createdAt: t, endedAt: t + 5, ...o });
  const asks = [a("1", "cove", "keel", 1, 1, { endedAt: 10 }), a("2", "keel", "quill", 2, 2, { parent: "1", endedAt: 4 }), a("g", "cove", "keel", 1, 3, { groupId: "grp", origin: undefined }), a("9", "cove", "pilot", 1, 20)];
  assert.deepEqual(chainOf(asks, "2").map((x) => `${x.from}>${x.to}`), ["cove>keel", "keel>quill", "quill>keel", "keel>cove"]);
  assert.equal(handOns(asks, "1"), 2);
  assert.deepEqual([handOnWords(1), handOnWords(2), handOnWords(4)], ["Passed along once.", "Passed along twice.", "Passed along 4 times, the most before they ask you."]);
  assert.deepEqual(chainOthers(asks, "1", "cove"), ["keel", "quill"]);
  assert.deepEqual(chainOthers(asks, "9", "cove"), ["pilot"]);
  assert.deepEqual(pairSaid(asks, "keel", "cove").map((x) => [x.by, x.text]), [["cove", "cove asks"], ["keel", "keel answers"]], "a group's asks are not theirs");
});

test("Stop over the box shows for what began in this chat, naming whom it waits for last, and leaves it to a plan's card while one goes", () => {
  const open: BotAsk[] = [
    { id: "1", origin: "cove", from: "cove", to: "keel", text: "x", hop: 1, state: "relaying", tries: 1, createdAt: 1 },
    { id: "2", origin: "cove", from: "keel", to: "quill", text: "y", hop: 2, state: "asking", tries: 1, parent: "1", createdAt: 2 },
  ];
  assert.equal(talking("cove", open).length, 2);
  assert.equal(talking("keel", open).length, 0);
  assert.equal(waitingFor("cove", open, bots), "Quill");
  assert.equal(sentState(open[0], bots[2], false), "Looking into it");
  assert.equal(sentState(open[0], bots[2], true), "Stopped");
  assert.equal(sentState({ ...open[0], state: "dropped", why: "Keel was deleted" }, bots[2], false), "No answer: Keel was deleted");
  assert.equal(goingPlan("cove", [plan({ state: "started", started: 1 })])?.id, "plan1");
  assert.equal(goingPlan("cove", [plan({ state: "started", started: 1, ended: 2 })]), undefined);
});

test("The cards press only the person's calls, Start says when the work goes in the folder itself, and each control has a spoken name", () => {
  const card = readFileSync(new URL("../../ui/src/app/bots/PlanCard.tsx", import.meta.url), "utf8");
  const lines = readFileSync(new URL("../../ui/src/app/bots/DirectLines.tsx", import.meta.url), "utf8");
  for (const call of ["bots.plan.start", "bots.plan.later", "bots.plan.row", "bots.plan.again", "bots.plan.toHelper", "bots.talk.stop", "bots.talk.goOn", "bots.land"]) assert.ok(card.includes(`rpc("${call}"`), call);
  assert.match(card, /facts\?\.noCommits \? \{ inFolder: true \}/);
  assert.match(card, /for \(const t of can\)/, "Land lands only the pieces that can");
  assert.match(card, /aria-label=\{x\.label\}/);
  assert.match(lines, /never as a message from its bot/);
  for (const src of [card, lines]) assert.doesNotMatch(src, /botGroups\./);
  const css = readFileSync(new URL("../../ui/src/app/bots/team.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /dotted|dashed/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test("Pieces land in the order they wait for each other whatever order the rows are in, and one held back only by another here lands after it", () => {
  const p = plan();
  const [change, check, notes] = p.rows;
  assert.deepEqual(waitOrder([check, notes, change]), [change, check, notes]);
  const over = plan({ state: "started", started: 5, ended: 9, rows: [check, change] });
  const list = toLand("cove", [over], [task("pilot", { state: "done" }), task("keel", { state: "done" })], [session("pilot", { status: "done", toReview: 1 }), session("keel", { status: "done", toReview: 1 })])[0].list;
  assert.deepEqual(list.map((t) => t.botId), ["pilot", "keel"]);
  const waits = { can: false, needs: "task_pilot" };
  assert.deepEqual(canLand(list, { task_pilot: { can: true }, task_keel: waits }).map((t) => t.botId), ["pilot", "keel"]);
  assert.deepEqual(canLand(list, { task_pilot: { can: false }, task_keel: waits }), [], "never the check alone, which would bring the change in with it");
});

test("A piece held by something other than this chat's Stop says it is on hold, and one whose session was deleted offers Try again", () => {
  const p = plan({ state: "started", started: 5 });
  const see = (t: BotTask) => planRows(p, { bots, tasks: [t], threads: [session("pilot", { status: "done" })] })[0];
  assert.equal(see(task("pilot", { held: true })).state, "On hold");
  assert.equal(see(task("pilot", { state: "line", after: "Resume, as all bots are paused" })).state, "Paused");
  assert.deepEqual(see(task("pilot", { state: "gone", threadId: undefined })).acts, ["again"]);
});
