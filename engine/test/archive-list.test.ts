/*
  Settings › Archive's reading of the sessions you put away (ui/src/app/settings/archive-list.ts): how each ended, the chips'
  counts, the Today / This week / Earlier groups, what the find field keeps, how the pick moves, and what the preview says.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Item, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { Store } from "../src/store.ts";
import { archivedAt, archivedOf, countsOf, deleteManyAsk, endingOf, foundOf, groupsOf, keepPick, previewOf, stamp, stepPick, whenOf } from "../../ui/src/app/settings/archive-list.ts";

// Noon on a Thursday, so the six days before it reach back to the Friday of the week before.
const NOW = new Date(2026, 11, 10, 12, 0).getTime();
const HOUR = 3_600_000;
const thread = (id: string, o: Partial<Thread> = {}): Thread => ({ id, projectId: "p", title: id, agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: NOW - 48 * HOUR, updatedAt: NOW - HOUR, archived: true, ...o });

test("A session ends as Finished, a problem, a limit or Stopped, and one archived while it waited reads as Stopped", () => {
  assert.equal(endingOf(thread("a")), "finished");
  assert.equal(endingOf(thread("b", { status: "error" })), "problem");
  assert.equal(endingOf(thread("c", { status: "limited" })), "limit");
  assert.equal(endingOf(thread("d", { stopped: true })), "stopped");
  assert.equal(endingOf(thread("e", { status: "waiting" })), "stopped");
});

test("Archive lists only archived sessions, the newest put away first, and each chip counts what it would show", () => {
  const list = archivedOf([thread("old", { updatedAt: NOW - 5 * HOUR }), thread("open", { archived: false }), thread("new", { status: "error" })]);
  assert.deepEqual(list.map((t) => t.id), ["new", "old"]);
  assert.deepEqual(countsOf(list), { all: 2, finished: 1, problem: 1, limit: 0, stopped: 0 });
});

test("Sessions group by when they were archived: today, the six days before, and earlier, with empty groups left out", () => {
  assert.equal(whenOf(new Date(2026, 11, 10, 0, 5).getTime(), NOW), "Today");
  assert.equal(whenOf(new Date(2026, 11, 9, 23, 55).getTime(), NOW), "This week");
  assert.equal(whenOf(new Date(2026, 11, 4, 0, 5).getTime(), NOW), "This week");
  assert.equal(whenOf(new Date(2026, 11, 3, 23, 55).getTime(), NOW), "Earlier");
  const groups = groupsOf([thread("a"), thread("b", { updatedAt: NOW - 30 * 24 * HOUR })], NOW);
  assert.deepEqual(groups.map((g) => [g.name, g.rows.map((t) => t.id)]), [["Today", ["a"]], ["Earlier", ["b"]]]);
});

test("Find keeps a session whose title or project holds every word, or one the engine found the words said in, inside the picked project", () => {
  const list = [thread("Lido Lend review"), thread("say hi", { projectId: "box" }), thread("Tide feed", { projectId: "box" })];
  const projectName = (t: Thread) => (t.projectId === "box" ? "Grok Bot box" : "web3 bot");
  assert.deepEqual(foundOf(list, { query: "lido review", projectName }).map((t) => t.id), ["Lido Lend review"]);
  assert.deepEqual(foundOf(list, { query: "grok", projectName }).map((t) => t.id), ["say hi", "Tide feed"]);
  assert.deepEqual(foundOf(list, { query: "oracle", projectName, said: new Set(["Tide feed"]) }).map((t) => t.id), ["Tide feed"]);
  assert.deepEqual(foundOf(list, { query: "", project: "p", projectName }).map((t) => t.id), ["Lido Lend review"]);
});

test("The arrow keys step the pick without wrapping, and a pick that leaves the list passes to the row in its place", () => {
  assert.equal(stepPick(["a", "b", "c"], "b", 1), "c");
  assert.equal(stepPick(["a", "b", "c"], "c", 1), "c");
  assert.equal(stepPick(["a", "b", "c"], "a", -1), "a");
  assert.equal(stepPick(["a", "b"], null, -1), "b");
  assert.equal(keepPick(["a", "c"], "b", 1), "c", "brought back: the next row takes its place");
  assert.equal(keepPick(["a"], "b", 1), "a", "the last one gone: the one before it");
  assert.equal(keepPick([], "b", 0), null);
  assert.equal(keepPick(["a", "b"], "b", 0), "b");
});

test("The preview says why a problem ended it from the failure the engine kept, and that the model never answered", () => {
  const t = thread("say hi", { status: "error", problem: { kind: "auth", message: "OpenCode answered 401 Unauthorized from opencode.ai", at: NOW } });
  const items: Item[] = [{ kind: "user", id: "u", turn: 1, at: NOW, text: "say hi" }, { kind: "turn", id: "t", turn: 1, at: NOW, agent: "forge", model: "opencode:x", status: "error" }];
  const p = previewOf(t, items, NOW);
  assert.equal(p.head, "Ran into a problem");
  assert.equal(p.why, "At turn 1, before the model said anything: OpenCode answered 401 Unauthorized from opencode.ai (the sign-in was refused).");
  assert.equal(p.last, "Nothing: the model never answered.");
  assert.equal(p.changes, "No files changed");
});

test("Without a kept failure the preview reads the timeline's last error, and counts the files and lines its turns changed", () => {
  const t = thread("audit", { status: "error", turns: 2, usage: { ...emptyUsage(), inputTokens: 1_150_000, outputTokens: 50_000 }, worktree: { path: "/w", branch: "audit-exponent" } });
  const items: Item[] = [
    { kind: "text", id: "x", turn: 2, at: NOW, text: "The **audit** is in `findings.md`.", streaming: false },
    { kind: "checkpoint", id: "c1", turn: 1, at: NOW, files: [{ path: "a.ts", status: "modified", added: 10, removed: 4 }] },
    { kind: "checkpoint", id: "c2", turn: 2, at: NOW, files: [{ path: "a.ts", status: "modified", added: 2, removed: 0 }, { path: "b.ts", status: "added", added: 800, removed: 0 }] },
    { kind: "checkpoint", id: "c3", turn: 2, at: NOW, files: [{ path: "gone.ts", status: "added", added: 5, removed: 0 }], reverted: true },
    { kind: "error", id: "e", turn: 2, at: NOW, message: "Too many requests." },
  ];
  const p = previewOf(t, items, NOW);
  assert.equal(p.why, "At turn 2: Too many requests.");
  assert.equal(p.changes, "2 files, +812 −4, in its worktree audit-exponent");
  assert.equal(p.turns, "2 turns · 1.2M tokens");
  assert.equal(p.last, "The audit is in findings.md.");
});

test("While the timeline is on its way the preview says what the session alone knows", () => {
  const p = previewOf(thread("a", { status: "limited", limit: { message: "Hit its plan's limit after 206k input tokens.", provider: "claude" } }), undefined, NOW);
  assert.equal(p.why, "Hit its plan's limit after 206k input tokens.");
  assert.equal(p.changes, "Reading…");
  assert.equal(p.last, "");
});

test("Times read Today, Yesterday, a weekday this week, and a date before", () => {
  assert.match(stamp(NOW - HOUR, NOW), /^Today 11:00$/);
  assert.match(stamp(NOW - 20 * HOUR, NOW), /^Yesterday 16:00$/);
  assert.match(stamp(NOW - 3 * 24 * HOUR, NOW), /^Mon 12:00$/);
  assert.match(stamp(new Date(2026, 11, 2, 10, 0).getTime(), NOW), /^Dec 2 10:00$/);
});

test("Deleting many asks once, naming how many and that it can't be undone, and that a worktree with changes is kept", () => {
  assert.deepEqual(deleteManyAsk([thread("a"), thread("b")]), { title: "Delete 2 sessions?", description: "Their timelines go for good, and this can't be undone. Your files stay." });
  assert.match(deleteManyAsk([thread("a"), thread("b", { worktree: { path: "/w", branch: "x" } })]).description, /A worktree with changes is kept\.$/);
});

test("The engine keeps when a session was archived: a later touch such as marking it read doesn't move it, and bringing it back clears it", async () => {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-archived-at-")));
  store.putThread(thread("a", { archived: false }));
  const put = store.patchThread("a", { archived: true });
  assert.equal(typeof put.archivedAt, "number", "archiving didn't keep when");
  const when = put.archivedAt!;
  await new Promise((r) => setTimeout(r, 5));
  const read = store.patchThread("a", { unread: false });
  assert.ok(read.updatedAt > when, "the touch should move updatedAt, or this test proves nothing");
  assert.equal(read.archivedAt, when, "marking it read moved when it was archived");
  assert.equal(archivedAt(read), when, "Archive goes by updatedAt, not by when it was archived");
  assert.equal(store.patchThread("a", { archived: true }).archivedAt, when, "archiving it again while archived moved it");
  assert.equal(store.patchThread("a", { archived: false }).archivedAt, undefined, "bringing it back left the time");
  assert.equal(archivedAt(thread("old", { updatedAt: 42 })), 42, "a session archived before the engine kept it goes by its last change");
});
