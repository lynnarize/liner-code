/*
  Maintenance: the clean-up rules decide alone what a worktree's facts call for, every keep reason holds, and a sweep on a
  throwaway repository takes only what the rules name, from Liner's worktree places, never work that isn't pushed or a
  checkout of yours. Background checks wait as the policy says, failures are kept for a week, and only a process Liner
  started for an agent tool can be stopped. Run with `node --test engine/test/maintenance.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import type { CleanupRules, MaintenanceFailure, RunningProcess, Thread } from "../../contracts/src/index.ts";
import { run } from "../src/exec.ts";
import { anyRuleOn, backgroundPaused, countOf, decide, familyOf, failuresOf, keepReason, keepsFor, keptFailures, localFilesOf, Maintenance, matchRule, needsForce, noteFailure, pausedBy, rulesFor, setPower, treeFacts, UNCHANGED_AFTER, type TreeFacts } from "../src/maintenance.ts";
import { Store } from "../src/store.ts";
import { Watch } from "../src/watch.ts";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const clean = { edits: 0, added: 0, untracked: 0, ignored: 0 };
const facts = (f: Partial<TreeFacts> = {}): TreeFacts => ({ sessions: [], local: clean, unpushed: 0, own: 1, merged: null, lastUsedAt: NOW, refuses: null, ...f });

/* ---------- Background policy ---------- */

test("Balanced waits only while the Mac is locked, Battery saver also on battery, and Always never waits", () => {
  const states = [
    { locked: false, battery: false },
    { locked: true, battery: false },
    { locked: false, battery: true },
    { locked: true, battery: true },
  ];
  assert.deepEqual(states.map((p) => pausedBy(undefined, p)), [false, true, false, true]);
  assert.deepEqual(states.map((p) => pausedBy("balanced", p)), [false, true, false, true]);
  assert.deepEqual(states.map((p) => pausedBy("saver", p)), [false, true, true, true]);
  assert.deepEqual(states.map((p) => pausedBy("always", p)), [false, false, false, false]);
});

test("Background checks follow what the shell last said, each part kept until it changes, and go again once unlocked", () => {
  setPower({ locked: true });
  assert.equal(backgroundPaused({}), true);
  setPower({ battery: true });
  assert.equal(backgroundPaused({ background: "always" }), false);
  setPower({ locked: false });
  assert.equal(backgroundPaused({ background: "balanced" }), false);
  assert.equal(backgroundPaused({ background: "saver" }), true);
  setPower({ battery: false });
  assert.equal(backgroundPaused({ background: "saver" }), false);
});

/* ---------- Which rules ---------- */

test("A project is cleaned by everywhere's rules, by none when set to never, or by its own", () => {
  const settings = { cleanup: { merged: true } };
  assert.deepEqual(rulesFor({}, settings), { merged: true });
  assert.deepEqual(rulesFor({ cleanup: "inherit" }, settings), { merged: true });
  assert.equal(rulesFor({ cleanup: "never" }, settings), null);
  assert.deepEqual(rulesFor({ cleanup: "own", cleanupRules: { deleted: true } }, settings), { deleted: true });
  assert.deepEqual(rulesFor({ cleanup: "own" }, settings), {});
  assert.deepEqual(rulesFor({}, {}), {});
});

test("The hourly clean-up runs only while a rule is on, everywhere's or a project's own, and a day count of 0 or null is off", () => {
  assert.equal(anyRuleOn({}, []), false);
  assert.equal(anyRuleOn({ cleanup: { idleDays: null, picturesDays: 0, keep: "any-local" } }, []), false);
  assert.equal(anyRuleOn({ cleanup: { logsDays: 14 } }, []), true);
  assert.equal(anyRuleOn({}, [{ cleanup: "own", cleanupRules: { merged: true } }]), true);
  // A project's own rules count only while it uses them.
  assert.equal(anyRuleOn({}, [{ cleanup: "never", cleanupRules: { merged: true } }]), false);
});

test("git status is counted as edits, additions, untracked and ignored files, a rename's old path not counted twice", () => {
  const out = [" M a.txt", "A  new.txt", "R  b.txt", "old-b.txt", "?? scratch.txt", "!! node_modules/", " D gone.txt"].join("\0") + "\0";
  assert.deepEqual(localFilesOf(out), { edits: 3, added: 1, untracked: 1, ignored: 1 });
  assert.deepEqual(localFilesOf(""), clean);
});

test("What keeps a worktree: any change by default, ignored files too for any local file, only edited files for edited files", () => {
  const untracked = { ...clean, untracked: 1 };
  const ignored = { ...clean, ignored: 3 };
  const edits = { ...clean, edits: 1 };
  assert.equal(keepsFor(untracked), true);
  assert.equal(keepsFor(untracked, "uncommitted"), true);
  assert.equal(keepsFor(ignored, "uncommitted"), false);
  assert.equal(keepsFor(ignored, "any-local"), true);
  assert.equal(keepsFor(untracked, "tracked-edits"), false);
  assert.equal(keepsFor({ ...clean, added: 1 }, "tracked-edits"), false);
  assert.equal(keepsFor(edits, "tracked-edits"), true);
  // git won't remove one with what it shows unless forced; ignored files alone go without.
  assert.equal(needsForce(untracked), true);
  assert.equal(needsForce(ignored), false);
});

/* ---------- One rule each ---------- */

test("The deleted rule takes a worktree whose sessions are all gone, and no other", () => {
  const r: CleanupRules = { deleted: true };
  assert.equal(matchRule(facts(), r, NOW), "Its session was deleted");
  assert.equal(matchRule(facts({ sessions: [{ updatedAt: NOW, archived: true }] }), r, NOW), null);
  assert.equal(matchRule(facts(), {}, NOW), null);
});

test("The merged rule takes a worktree whose pull request merged, or whose branch is on the default branch", () => {
  const r: CleanupRules = { merged: true };
  assert.equal(matchRule(facts({ merged: { pr: 16 } }), r, NOW), "Merged in #16");
  assert.equal(matchRule(facts({ merged: {} }), r, NOW), "Its branch is merged");
  assert.equal(matchRule(facts(), r, NOW), null);
});

test("The settled rule waits its days after every session there settled or was archived", () => {
  const r: CleanupRules = { settledDays: 7 };
  assert.equal(matchRule(facts({ sessions: [{ done: true, updatedAt: NOW - 8 * DAY }] }), r, NOW), "Its session settled 8 days ago");
  assert.equal(matchRule(facts({ sessions: [{ done: true, updatedAt: NOW - 6 * DAY }] }), r, NOW), null);
  assert.equal(matchRule(facts({ sessions: [{ done: true, updatedAt: NOW - 8 * DAY }, { updatedAt: NOW - 9 * DAY }] }), r, NOW), null);
  assert.equal(matchRule(facts({ sessions: [{ archived: true, updatedAt: NOW - 8 * DAY }] }), r, NOW), "Its session settled 8 days ago");
  assert.equal(matchRule(facts(), r, NOW), null);
});

test("The idle rule takes a worktree nothing used for its days", () => {
  const r: CleanupRules = { idleDays: 14 };
  assert.equal(matchRule(facts({ lastUsedAt: NOW - 21 * DAY }), r, NOW), "Not used for 21 days");
  assert.equal(matchRule(facts({ lastUsedAt: NOW - 13 * DAY }), r, NOW), null);
  assert.equal(matchRule(facts({ lastUsedAt: NOW - 21 * DAY }), { idleDays: null }, NOW), null);
});

test("The unchanged rule takes a worktree with no commits of its own, once a day has passed since it was used", () => {
  const r: CleanupRules = { unchanged: true };
  assert.equal(matchRule(facts({ own: 0, lastUsedAt: NOW - UNCHANGED_AFTER }), r, NOW), "No commits of its own");
  assert.equal(matchRule(facts({ own: 0, lastUsedAt: NOW - 60_000 }), r, NOW), null);
  assert.equal(matchRule(facts({ own: 2, lastUsedAt: NOW - 5 * DAY }), r, NOW), null);
});

/* ---------- Each keep reason ---------- */

test("A worktree a session is working in is kept whatever the rule", () => {
  const f = facts({ merged: { pr: 3 }, sessions: [{ updatedAt: NOW, working: true }] });
  assert.deepEqual(decide(f, { merged: true }, NOW), { remove: false, why: "Kept: a session is working in it" });
});

test("A worktree with commits not pushed is kept", () => {
  assert.deepEqual(decide(facts({ unpushed: 2 }), { deleted: true }, NOW), { remove: false, why: "Kept: 2 commits not pushed" });
  assert.equal(keepReason(facts({ unpushed: 1 }), {}), "Kept: a commit not pushed");
});

test("A worktree with uncommitted changes is kept by default, and by its own words under each keep", () => {
  const f = facts({ local: { ...clean, untracked: 1, ignored: 1 } });
  assert.deepEqual(decide(f, { deleted: true }, NOW), { remove: false, why: "Kept: uncommitted changes" });
  assert.deepEqual(decide(f, { deleted: true, keep: "any-local" }, NOW), { remove: false, why: "Kept: local files" });
  assert.deepEqual(decide(f, { deleted: true, keep: "tracked-edits" }, NOW), { remove: true, why: "Its session was deleted" });
  assert.deepEqual(decide(facts({ local: { ...clean, edits: 1 } }), { deleted: true, keep: "tracked-edits" }, NOW), { remove: false, why: "Kept: edited files" });
});

test("A worktree git itself won't remove is kept in git's words", () => {
  assert.deepEqual(decide(facts({ refuses: "cannot remove a locked working tree" }), { deleted: true }, NOW), { remove: false, why: "Kept: cannot remove a locked working tree" });
});

test("A worktree no rule is after isn't in the report at all", () => {
  assert.equal(decide(facts({ local: { ...clean, edits: 4 } }), { merged: true }, NOW), null);
});

/* ---------- Failures ---------- */

test("Failures are kept for a week, the newest fifty, first line only", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-mt-fail-"));
  noteFailure(home, { tool: "Codex", words: "codex didn't answer initialize in 30 seconds\nstack…" }, NOW - 8 * DAY);
  noteFailure(home, { tool: "OpenCode", words: "OpenCode server didn't answer /api/info" }, NOW - DAY);
  assert.deepEqual(failuresOf(home, NOW), [{ at: NOW - DAY, tool: "OpenCode", words: "OpenCode server didn't answer /api/info" }]);
  // The week-old one went as the newer was written, so it is gone for any day asked.
  assert.deepEqual(failuresOf(home, NOW - 7 * DAY).map((f) => f.tool), []);
  const many: MaintenanceFailure[] = Array.from({ length: 70 }, (_, i) => ({ at: NOW - 70_000 + i * 1000, words: `f${i}` }));
  const kept = keptFailures(many, NOW);
  assert.equal(kept.length, 50);
  assert.equal(kept.at(-1)!.words, "f69");
  assert.deepEqual(failuresOf(mkdtempSync(join(tmpdir(), "lc-mt-none-")), NOW), []);
});

/* ---------- A real repository ---------- */

const who = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
const git = async (cwd: string, ...args: string[]) => {
  const r = await run("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, env: { ...process.env, ...who } });
  assert.equal(r.code, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};
process.env.GIT_AUTHOR_NAME ??= who.GIT_AUTHOR_NAME;
process.env.GIT_AUTHOR_EMAIL ??= who.GIT_AUTHOR_EMAIL;
process.env.GIT_COMMITTER_NAME ??= who.GIT_COMMITTER_NAME;
process.env.GIT_COMMITTER_EMAIL ??= who.GIT_COMMITTER_EMAIL;

async function setup(cleanup: CleanupRules = {}, main = "main") {
  const repo = mkdtempSync(join(tmpdir(), "lc-mt-repo-"));
  await git(repo, "init", "-q", "-b", main);
  writeFileSync(join(repo, "a.txt"), "one\n");
  await git(repo, "add", "-A");
  await git(repo, "commit", "-q", "-m", "start");
  const home = mkdtempSync(join(tmpdir(), "lc-mt-home-"));
  const root = join(home, "worktrees");
  mkdirSync(root, { recursive: true });
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: repo, git: true, createdAt: Date.now() });
  store.setSettings({ cleanup });
  const busy = new Set<string>();
  const logDir = join(home, "logs");
  const m = new Maintenance({ store, working: (id) => busy.has(id), worktreeRoot: () => root, madeHere: (w) => w.made ?? true, logDir, now: () => Date.now() + 30 * DAY, processes: async () => [], load: async () => ({ memFreeBytes: 1, memTotalBytes: 2, diskFreeBytes: 1, diskTotalBytes: 2, load1: 0, cpus: 1 }) });
  const add = async (name: string, branch = `liner/${name}`) => {
    const path = join(root, name);
    await git(repo, "worktree", "add", "-q", "-b", branch, path);
    return path;
  };
  const session = (id: string, path: string, branch: string, more: Partial<Thread> = {}) => store.putThread({ id, projectId: "p", title: id, agent: "a", status: "done", createdAt: Date.now(), updatedAt: Date.now(), worktree: { path, branch, made: true }, ...more } as Thread);
  return { repo, home, root, store, m, add, session, busy, logDir };
}
const branches = async (repo: string) => (await git(repo, "branch", "--format=%(refname:short)")).split("\n");

test("A deleted session's clean worktree goes and its branch stays, while one with changes or commits not pushed is kept", async () => {
  const { repo, m, add } = await setup({ deleted: true });
  const gone = await add("th_gone");
  const changed = await add("th_changed");
  writeFileSync(join(changed, "draft.txt"), "not yet\n");
  const ahead = await add("th_ahead");
  writeFileSync(join(ahead, "b.txt"), "two\n");
  await git(ahead, "add", "-A");
  await git(ahead, "commit", "-q", "-m", "work");
  const report = await m.clean("now");
  const by = Object.fromEntries(report.items.map((i) => [i.name, i]));
  assert.equal(by["liner/th_gone"].outcome, "removed");
  assert.equal(by["liner/th_gone"].why, "Its session was deleted");
  assert.ok(by["liner/th_gone"].bytes > 0);
  assert.equal(existsSync(gone), false);
  assert.ok((await branches(repo)).includes("liner/th_gone"));
  assert.deepEqual([by["liner/th_changed"].outcome, by["liner/th_changed"].why], ["kept", "Kept: uncommitted changes"]);
  assert.deepEqual([by["liner/th_ahead"].outcome, by["liner/th_ahead"].why], ["kept", "Kept: a commit not pushed"]);
  assert.equal(existsSync(changed), true);
  assert.equal(existsSync(ahead), true);
  assert.equal(report.bytes, by["liner/th_gone"].bytes);
  assert.equal(m.last()?.at, report.at);
});

test("A session working in its worktree keeps it, and a worktree outside Liner's places or the checkout itself is never looked at", async () => {
  const { repo, m, add, session, busy } = await setup({ unchanged: true, idleDays: 1 });
  const mine = await add("th_live");
  session("th_live", mine, "liner/th_live");
  busy.add("th_live");
  const yours = join(mkdtempSync(join(tmpdir(), "lc-mt-yours-")), "wt");
  await git(repo, "worktree", "add", "-q", "-b", "yours", yours);
  const report = await m.clean("now");
  assert.deepEqual(report.items.map((i) => [i.name, i.outcome, i.why]), [["liner/th_live", "kept", "Kept: a session is working in it"]]);
  assert.equal(existsSync(yours), true);
  assert.equal(existsSync(join(repo, "a.txt")), true);
});

test("A project set to never is left alone, and a dry run says what it would take and touches nothing", async () => {
  const { store, m, add } = await setup({ deleted: true });
  const path = await add("th_dry");
  const dry = await m.clean("now", true);
  assert.deepEqual(dry.items.map((i) => [i.name, i.outcome]), [["liner/th_dry", "removed"]]);
  assert.equal(existsSync(path), true);
  assert.equal(m.last(), null);
  store.putProject({ ...store.project("p"), cleanup: "never" });
  assert.deepEqual((await m.clean("now")).items, []);
  assert.equal(existsSync(path), true);
});

test("A worktree whose branch was squash-merged with no pull request known goes by the merged rule", async () => {
  const { repo, m, add, session } = await setup({ merged: true });
  const path = await add("th_sq");
  session("th_sq", path, "liner/th_sq");
  writeFileSync(join(path, "b.txt"), "two\n");
  await git(path, "add", "-A");
  await git(path, "commit", "-q", "-m", "one");
  writeFileSync(join(path, "c.txt"), "three\n");
  await git(path, "add", "-A");
  await git(path, "commit", "-q", "-m", "two");
  // Squashed onto main as one commit, as a pull request's squash merge does.
  await git(repo, "merge", "-q", "--squash", "liner/th_sq");
  await git(repo, "commit", "-q", "-m", "squashed");
  const f = await treeFacts(repo, path, { sessions: [] });
  assert.deepEqual([f.own, f.unpushed, f.merged], [2, 0, {}]);
  const report = await m.clean("now");
  assert.deepEqual(report.items.map((i) => [i.name, i.outcome, i.why]), [["liner/th_sq", "removed", "Its branch is merged"]]);
  assert.equal(existsSync(path), false);
});

test("A fresh worktree isn't merged for sitting on the default branch, and one whose pull request merged says its number", async () => {
  const { repo, add } = await setup();
  const path = await add("th_fresh");
  const f = await treeFacts(repo, path, { sessions: [] });
  assert.deepEqual([f.own, f.merged, f.unpushed], [0, null, 0]);
  const g = await treeFacts(repo, path, { sessions: [{ updatedAt: 0, pr: { number: 7, state: "MERGED" } }] });
  assert.deepEqual(g.merged, { pr: 7 });
});

test("A commit pushed to its upstream isn't held back, one made after is", async () => {
  const { repo, add } = await setup();
  const remote = mkdtempSync(join(tmpdir(), "lc-mt-remote-"));
  await git(remote, "init", "-q", "--bare");
  await git(repo, "remote", "add", "origin", remote);
  await git(repo, "push", "-q", "origin", "main");
  const path = await add("th_push");
  writeFileSync(join(path, "b.txt"), "two\n");
  await git(path, "add", "-A");
  await git(path, "commit", "-q", "-m", "work");
  await git(path, "push", "-q", "-u", "origin", "liner/th_push");
  assert.equal((await treeFacts(repo, path, { sessions: [] })).unpushed, 0);
  writeFileSync(join(path, "c.txt"), "three\n");
  await git(path, "add", "-A");
  await git(path, "commit", "-q", "-m", "more");
  assert.equal((await treeFacts(repo, path, { sessions: [] })).unpushed, 1);
});

test("Under edited files only, a worktree with only new untracked files goes with them", async () => {
  const { m, add } = await setup({ deleted: true, keep: "tracked-edits" });
  const path = await add("th_new");
  writeFileSync(join(path, "scratch.txt"), "x\n");
  const report = await m.clean("now");
  assert.deepEqual(report.items.map((i) => [i.outcome, i.why]), [["removed", "Its session was deleted"]]);
  assert.equal(existsSync(path), false);
});

test("Undo points of deleted sessions go and a live session's stay", async () => {
  const { repo, m, add, session, store } = await setup({ snapshots: true });
  const head = await git(repo, "rev-parse", "HEAD");
  await git(repo, "update-ref", "refs/liner/th_gone/1-before", head);
  await git(repo, "update-ref", "refs/liner/th_gone/1-after", head);
  await git(repo, "update-ref", "refs/liner/th_live/1-before", head);
  session("th_live", await add("th_live"), "liner/th_live");
  assert.ok(store.threads.some((t) => t.id === "th_live"));
  const report = await m.clean("now");
  assert.deepEqual(report.items.map((i) => [i.kind, i.outcome, i.why]), [["snapshots", "removed", "1 deleted session"]]);
  assert.equal(await git(repo, "for-each-ref", "--format=%(refname)", "refs/liner/"), "refs/liner/th_live/1-before");
});

test("Old pictures and old logs go by their days; new ones and the log being written stay", async () => {
  const { home, logDir, m } = await setup({ picturesDays: 30, logsDays: 14 });
  const shots = join(home, "attachments", "th_a");
  mkdirSync(shots, { recursive: true });
  mkdirSync(logDir, { recursive: true });
  const old = (p: string, text: string, ageDays: number) => {
    writeFileSync(p, text);
    // The sweep's clock is 30 days ahead (setup): an age is counted from there.
    const t = new Date(Date.now() + 30 * DAY - ageDays * DAY);
    utimesSync(p, t, t);
  };
  old(join(shots, "browser.png"), "png!", 40);
  old(join(shots, "fresh.png"), "png", 2);
  old(join(shots, "notes.pdf"), "pdf", 40);
  old(join(logDir, "engine.previous.log"), "old log", 20);
  old(join(logDir, "engine.log"), "now", 20);
  const report = await m.clean("now");
  assert.deepEqual(report.items.map((i) => [i.kind, i.bytes, i.outcome]), [["pictures", 4, "removed"], ["logs", 7, "removed"]]);
  assert.deepEqual([existsSync(join(shots, "browser.png")), existsSync(join(shots, "fresh.png")), existsSync(join(shots, "notes.pdf"))], [false, true, true]);
  assert.deepEqual([existsSync(join(logDir, "engine.previous.log")), existsSync(join(logDir, "engine.log"))], [false, true]);
  assert.match(readFileSync(join(home, "maintenance.json"), "utf8"), /"trigger":"now"/);
});

test("Two clean-ups asked at once run one after the other, the second finding the first's work done", async () => {
  const { m, add } = await setup({ deleted: true });
  await add("th_twice");
  const [a, b] = await Promise.all([m.clean("now"), m.clean("hourly")]);
  assert.deepEqual(a.items.map((i) => i.outcome), ["removed"]);
  assert.deepEqual(b.items, []);
});

/* ---------- Stopping a process ---------- */

test("Only a stoppable process What's running lists can be stopped: asked to end, then killed after the grace", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-mt-stop-"));
  const store = new Store(home);
  const list: RunningProcess[] = [
    { pid: 101, tool: "Codex", label: "Check #131", cpu: 0.4, memBytes: 1, stoppable: true },
    { pid: 1, tool: "Liner engine", label: "this Mac", cpu: 0.8, memBytes: 1, stoppable: false },
  ];
  const sent: [number, NodeJS.Signals | 0][] = [];
  let alive = true;
  const m = new Maintenance({ store, working: () => false, worktreeRoot: () => home, madeHere: () => true, processes: async () => list, family: async (pid) => ({ group: false, pids: [pid] }), kill: (pid, sig) => {
    sent.push([pid, sig]);
    if (sig === "SIGKILL") alive = false;
    if (sig === 0 && !alive) throw new Error("ESRCH");
  } });
  await assert.rejects(m.stopProcess(1), /can't be stopped/);
  await assert.rejects(m.stopProcess(999), /can't be stopped/);
  assert.equal(sent.length, 0);
  assert.deepEqual(await m.stopProcess(101, 300), { ok: true });
  assert.deepEqual(sent[0], [101, "SIGTERM"]);
  assert.deepEqual(sent.at(-1), [101, "SIGKILL"]);
  // One that ends when asked isn't killed.
  sent.length = 0;
  alive = true;
  const m2 = new Maintenance({ store, working: () => false, worktreeRoot: () => home, madeHere: () => true, processes: async () => list, family: async (pid) => ({ group: false, pids: [pid] }), kill: (pid, sig) => {
    sent.push([pid, sig]);
    if (sig === "SIGTERM") alive = false;
    if (sig === 0 && !alive) throw new Error("ESRCH");
  } });
  assert.deepEqual(await m2.stopProcess(101, 300), { ok: true });
  assert.equal(sent.some(([, s]) => s === "SIGKILL"), false);
});

test("maintenance.get answers the last run, what runs, the load and this week's failures", async () => {
  const { home, m } = await setup({ deleted: true });
  noteFailure(home, { tool: "Hermes", words: "hermes didn't start" }, Date.now() + 30 * DAY - DAY);
  await m.clean("now");
  const got = await m.get();
  assert.equal(got.last?.trigger, "now");
  assert.deepEqual(got.running, []);
  assert.equal(got.load.cpus, 1);
  assert.deepEqual(got.failures.map((f) => f.tool), ["Hermes"]);
});

/* ---------- Background checks waiting ---------- */

test("The minute's pull request look waits while the Mac is locked under Balanced, and goes under Always", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-mt-gh-"));
  const said = join(dir, "asked");
  // A stand-in gh that only notes it was asked, and says the pull request is still open.
  writeFileSync(join(dir, "gh"), `#!/bin/sh\necho x >> "${said}"\necho '{"state":"OPEN","statusCheckRollup":[],"comments":[],"reviews":[]}'\n`);
  chmodSync(join(dir, "gh"), 0o755);
  const store = new Store(join(dir, "home"));
  store.setSettings({ settleOnMerge: true, autoPull: false });
  store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: 1 });
  store.putThread({ id: "th_pr", projectId: "p", title: "t", agent: "a", status: "done", createdAt: 1, updatedAt: 1, pr: { number: 4, url: "u", state: "OPEN" } } as Thread);
  const watch = new Watch(store, { ...process.env, PATH: `${dir}:${process.env.PATH}` });
  const asked = () => (existsSync(said) ? readFileSync(said, "utf8").split("\n").filter(Boolean).length : 0);
  setPower({ locked: true, battery: false });
  try {
    await watch.tick();
    assert.equal(asked(), 0);
    store.setSettings({ background: "always" });
    await watch.tick();
    assert.equal(asked(), 1);
  } finally {
    setPower({ locked: false, battery: false });
  }
});

/* ---------- Found in review ---------- */

const commit = async (cwd: string, file: string, text: string, msg: string) => {
  writeFileSync(join(cwd, file), text);
  await git(cwd, "add", "-A");
  await git(cwd, "commit", "-q", "-m", msg);
};

test("A detached worktree with commits, in a repository whose default branch is neither main nor master, is kept with them", async () => {
  const { repo, root, m } = await setup({ deleted: true, unchanged: true, idleDays: 1 }, "trunk");
  const path = join(root, "th_detached");
  await git(repo, "worktree", "add", "-q", "--detach", path);
  await commit(path, "g.txt", "2\n", "two");
  await commit(path, "h.txt", "3\n", "three");
  const f = await treeFacts(repo, path, { sessions: [] });
  assert.deepEqual([f.own, f.unpushed], [2, 2]);
  const report = await m.clean("now");
  assert.deepEqual(report.items.map((i) => [i.outcome, i.why]), [["kept", "Kept: 2 commits not pushed"]]);
  assert.equal(existsSync(path), true);
});

test("A branch rebased since it was made, with no default branch to measure by, still counts its own commits and keeps them", async () => {
  const { repo, add } = await setup({}, "trunk");
  await commit(repo, "a.txt", "one b\n", "one-b");
  const path = await add("th_rebased", "feat/x");
  await commit(path, "g.txt", "2\n", "two");
  await git(path, "rebase", "-q", "--onto", "trunk~1", "trunk");
  const f = await treeFacts(repo, path, { sessions: [] });
  assert.equal(f.own, 1);
  assert.ok(f.unpushed >= 1);
  assert.equal(decide(f, { deleted: true, unchanged: true, idleDays: 1 }, Date.now() + 5 * DAY)?.remove, false);
});

test("A commit made after its pull request was squash-merged and its remote branch deleted keeps the worktree", async () => {
  const { repo, add } = await setup();
  const origin = mkdtempSync(join(tmpdir(), "lc-mt-origin-"));
  await git(origin, "init", "-q", "--bare", "-b", "main");
  await git(repo, "remote", "add", "origin", origin);
  await git(repo, "push", "-q", "-u", "origin", "main");
  await git(repo, "remote", "set-head", "origin", "main");
  const path = await add("th_after", "feat/y");
  await commit(path, "g.txt", "2\n", "two");
  await git(path, "push", "-q", "-u", "origin", "feat/y");
  // Squash-merged on the server, the branch deleted there.
  const srv = join(mkdtempSync(join(tmpdir(), "lc-mt-srv-")), "c");
  await git(dirname(srv), "clone", "-q", origin, srv);
  await git(srv, "merge", "-q", "--squash", "origin/feat/y");
  await git(srv, "commit", "-q", "-m", "squash");
  await git(srv, "push", "-q", "origin", "main");
  await git(srv, "push", "-q", "origin", "--delete", "feat/y");
  await commit(path, "h.txt", "3\n", "after the merge, never pushed");
  await git(repo, "fetch", "-q", "--prune");
  const f = await treeFacts(repo, path, { sessions: [{ updatedAt: 0, pr: { number: 7, state: "MERGED" } }] });
  assert.equal(f.unpushed, 1);
  assert.deepEqual(decide(f, { merged: true }, Date.now()), { remove: false, why: "Kept: a commit not pushed" });
});

test("A count git couldn't give is never read as none, and keeps the worktree", () => {
  assert.equal(countOf({ code: 0, stdout: "3\n" }), 3);
  assert.equal(countOf({ code: 0, stdout: "0\n" }), 0);
  assert.equal(countOf({ code: 128, stdout: "" }), Infinity);
  assert.equal(countOf({ code: 0, stdout: "" }), Infinity);
  assert.deepEqual(decide(facts({ unpushed: Infinity }), { deleted: true }, NOW), { remove: false, why: "Kept: git couldn't say what's in it" });
  assert.deepEqual(decide(facts({ own: Infinity }), { deleted: true }, NOW), { remove: false, why: "Kept: git couldn't say what's in it" });
});

test("A clean-up never prunes a worktree whose folder is only missing for now", async () => {
  const { repo, m, add } = await setup({ deleted: true });
  const away = join(mkdtempSync(join(tmpdir(), "lc-mt-away-")), "wt");
  await git(repo, "worktree", "add", "-q", "-b", "elsewhere", away);
  renameSync(away, `${away}-unmounted`);
  await add("th_go");
  await m.clean("now");
  assert.match(await git(repo, "worktree", "list", "--porcelain"), /branch refs\/heads\/elsewhere/);
});

test("Two projects in one repository: one's rules never reach the other's sessions' worktrees, and orphans are the top project's", async () => {
  const { repo, store, m, add, session } = await setup();
  mkdirSync(join(repo, "web"));
  await commit(repo, "web/x.txt", "x\n", "web");
  store.putProject({ ...store.project("p"), cleanup: "never" });
  store.putProject({ id: "q", name: "web", path: join(repo, "web"), git: true, createdAt: Date.now(), cleanup: "own", cleanupRules: { deleted: true, idleDays: 1 } });
  const theirs = await add("th_theirs");
  session("th_theirs", theirs, "liner/th_theirs");
  const orphan = await add("th_orphan");
  const report = await m.clean("now");
  assert.deepEqual(report.items, []);
  assert.deepEqual([existsSync(theirs), existsSync(orphan)], [true, true]);
  // Once the top project's own rules take orphans, they go by those.
  store.putProject({ ...store.project("p"), cleanup: "own", cleanupRules: { deleted: true } });
  assert.deepEqual((await m.clean("now")).items.map((i) => [i.projectId, i.name, i.outcome]), [["p", "liner/th_orphan", "removed"]]);
  assert.equal(existsSync(theirs), true);
});

test("ps rows say whether a process leads its group and which processes are under it", () => {
  const ps = ["  101     1   101", "  102   101   101", "  103   102   101", "  200     1   200", "  104   999   104"].join("\n");
  assert.deepEqual(familyOf(ps, 101), { group: true, pids: [101, 102, 103] });
  assert.deepEqual(familyOf(ps, 102), { group: false, pids: [102, 103] });
});

test("Stopping a process that leads its group signals the group, so what it started goes too", { skip: process.platform === "win32" }, async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-mt-group-"));
  const child = spawn("sh", ["-c", "sleep 30 & wait"], { detached: true, stdio: "ignore" });
  child.unref();
  const pid = child.pid!;
  await new Promise((r) => setTimeout(r, 300));
  const kids = (await run("pgrep", ["-P", String(pid)])).stdout.split("\n").filter(Boolean).map(Number);
  assert.ok(kids.length >= 1, "the shell started its sleep");
  const m = new Maintenance({ store: new Store(home), working: () => false, worktreeRoot: () => home, madeHere: () => true, processes: async () => [{ pid, tool: "OpenCode server", label: "", cpu: 0, memBytes: 0, stoppable: true }] });
  assert.deepEqual(await m.stopProcess(pid, 1000), { ok: true });
  await new Promise((r) => setTimeout(r, 200));
  const alive = (p: number) => {
    try {
      process.kill(p, 0);
      return true;
    } catch {
      return false;
    }
  };
  assert.deepEqual(kids.map(alive), kids.map(() => false));
});

/* ---------- What a clean-up must never take ---------- */

/** A Maintenance on setup's store and places whose `working` is asked as the sweep asks it, so a test can act at that moment. */
const sweeper = (s: Awaited<ReturnType<typeof setup>>, working: (id: string) => boolean, now = () => Date.now() + 30 * DAY) =>
  new Maintenance({ store: s.store, working, worktreeRoot: () => s.root, madeHere: (w) => w.made ?? true, logDir: s.logDir, now, processes: async () => [], load: async () => ({ memFreeBytes: 1, memTotalBytes: 2, diskFreeBytes: 1, diskTotalBytes: 2, load1: 0, cpus: 1 }) });

test("A worktree that is another project's folder is never taken, though no session's worktree names it", async () => {
  const { store, m, add } = await setup({ deleted: true });
  const added = await add("th_added");
  store.putProject({ id: "q", name: "added", path: added, git: true, createdAt: Date.now() });
  const report = await m.clean("now");
  assert.deepEqual(report.items, []);
  assert.equal(existsSync(join(added, "a.txt")), true);
});

test("A session that starts in a worktree while the clean-up reads it keeps it there", async () => {
  const s = await setup({ settledDays: 1 });
  const path = await s.add("th_old");
  s.session("th_old", path, "liner/th_old", { done: true });
  // As the sweep looks at its old session, a new one carries on in the same worktree.
  const m = sweeper(s, (id) => {
    if (id === "th_old" && !s.store.threads.some((t) => t.id === "th_new")) s.session("th_new", path, "liner/th_old", { worktree: { path, branch: "liner/th_old", made: false } });
    return false;
  });
  const report = await m.clean("now");
  assert.deepEqual(report.items.map((i) => [i.outcome, i.why]), [["kept", "Kept: a session is working in it"]]);
  assert.equal(existsSync(path), true);
});

test("A file edited after the clean-up read a worktree keeps it, even where new files would have gone with the folder", async () => {
  const s = await setup({ settledDays: 1, keep: "tracked-edits" });
  const path = await s.add("th_late");
  s.session("th_late", path, "liner/th_late", { done: true });
  writeFileSync(join(path, "scratch.txt"), "x\n");
  let asked = 0;
  // The second ask is the last one before removal: a file the branch has is edited just then.
  const m = sweeper(s, () => (++asked === 2 && writeFileSync(join(path, "a.txt"), "edited\n"), false));
  const report = await m.clean("now");
  assert.deepEqual(report.items.map((i) => [i.outcome, i.why]), [["kept", "Kept: edited files"]]);
  assert.equal(readFileSync(join(path, "a.txt"), "utf8"), "edited\n");
});

test("Reading a worktree writes nothing to it, so one nobody used for its days still goes by the idle rule", async () => {
  const s = await setup({ idleDays: 7 });
  const path = await s.add("th_idle");
  const old = Math.floor((Date.now() - 30 * DAY) / 1000);
  writeFileSync(join(path, "b.txt"), "two\n");
  await git(path, "add", "-A");
  const made = await run("git", ["-c", "commit.gpgsign=false", "commit", "-q", "-m", "work"], { cwd: path, env: { ...process.env, ...who, GIT_AUTHOR_DATE: `@${old} +0000`, GIT_COMMITTER_DATE: `@${old} +0000` } });
  assert.equal(made.code, 0, made.stderr);
  await git(s.repo, "merge", "-q", "--ff-only", "liner/th_idle");
  // A file touched with its words the same: a plain git status would refresh the index and write it back now.
  const index = await git(path, "rev-parse", "--path-format=absolute", "--git-path", "index");
  const then = new Date(old * 1000);
  utimesSync(join(path, "b.txt"), new Date(Date.now() - 20 * DAY), new Date(Date.now() - 20 * DAY));
  utimesSync(index, then, then);
  const report = await sweeper(s, () => false, () => Date.now()).clean("now");
  assert.deepEqual(report.items.map((i) => [i.outcome, i.why]), [["removed", "Not used for 30 days"]]);
});

test("Old pictures go from Liner's own folder only: a link in it to a folder elsewhere isn't followed", { skip: process.platform === "win32" }, async () => {
  const { home, m } = await setup({ picturesDays: 30 });
  const elsewhere = mkdtempSync(join(tmpdir(), "lc-mt-photos-"));
  const photo = join(elsewhere, "holiday.jpg");
  writeFileSync(photo, "jpg");
  const t = new Date(Date.now() - 40 * DAY);
  utimesSync(photo, t, t);
  mkdirSync(join(home, "attachments"), { recursive: true });
  symlinkSync(elsewhere, join(home, "attachments", "th_link"));
  await m.clean("now");
  assert.equal(existsSync(photo), true);
});
