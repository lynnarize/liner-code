/*
  A session moved to another project (thread.move), and a project pointed at its folder again after the folder moved or went
  (project.relocate), through the API over a real store; and which projects the app's Move to project offers
  (ui/src/app/move-project.ts). Run with `node --test engine/test/move-and-relocate.test.ts`.
*/
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import type { Item, Project, Thread } from "../../contracts/src/index.ts";
import { emptyUsage, SNOOZE_FOREVER } from "../../contracts/src/index.ts";
import { Store } from "../src/store.ts";
import { cantMove, moveTargets } from "../../ui/src/app/move-project.ts";

const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-move-${name}-`)));
const PATH = "/usr/bin:/bin";
const thread = (id: string, projectId = "a", more: Partial<Thread> = {}): Thread => ({ id, projectId, title: id, agent: "@claude:x", status: "idle", access: "auto", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });

function repo(dir = temp("repo")) {
  mkdirSync(dir, { recursive: true });
  const git = (...a: string[]) => execFileSync("git", a, { cwd: dir, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "first");
  return dir;
}

/** The API over a real store with two projects, a and b, and a Runtime that runs nothing. */
async function apiFor(a: Partial<Project> = {}, b: Partial<Project> = {}) {
  const { createApi } = await import("../src/api.ts");
  const { Runtime } = await import("../src/runtime.ts");
  const store = new Store(temp("home"));
  store.putProject({ id: "a", name: "Alpha", path: temp("a"), git: false, createdAt: 1, ...a });
  store.putProject({ id: "b", name: "Beta", path: temp("b"), git: false, createdAt: 1, ...b });
  const env = { PATH, HOME: store.home };
  const runtime = new Runtime(store, env);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  const call = <T>(m: string, p: unknown) => api.call(m, p) as Promise<T>;
  const working = (id: string) => (runtime as unknown as { busy: Map<string, number> }).busy.set(id, 1);
  return { store, runtime, call, working };
}

const said = (id: string, text: string): Item => ({ kind: "user", id, turn: 1, at: 1, text }) as Item;

test("A session moved to another project goes there with its side chats, its conversation and where you put it", async () => {
  const { store, call } = await apiFor();
  store.putThread(thread("t", "a", { pinned: true, snoozedUntil: SNOOZE_FOREVER, done: false, providerSession: "claude-session-1", sessions: { "@codex:y": "codex-1" } }));
  store.putThread(thread("side", "a", { sideOf: "t", providerSession: "side-1" }));
  store.putItem("t", said("u1", "Fix the tide time after midnight"));
  const moved = await call<Thread>("thread.move", { id: "t", projectId: "b" });
  assert.equal(moved.projectId, "b");
  assert.equal(store.thread("side").projectId, "b");
  assert.equal(moved.pinned, true);
  assert.equal(moved.snoozedUntil, SNOOZE_FOREVER);
  assert.deepEqual(store.timeline("t").map((x) => x.id), ["u1"]);
  // It works in Beta's folder now, so the tool's own sessions (kept by the folder they ran in) are let go: the next turn starts
  // a fresh one, told the conversation so far.
  assert.equal(moved.providerSession, undefined);
  assert.equal(moved.sessions, undefined);
  assert.equal(store.thread("side").providerSession, undefined);
});

test("A session that works can't move until it stops, and neither can one whose side chat works", async () => {
  const { store, call, working } = await apiFor();
  store.putThread(thread("t"));
  store.putThread(thread("side", "a", { sideOf: "t" }));
  working("t");
  await assert.rejects(call("thread.move", { id: "t", projectId: "b" }), /is working/);
  assert.equal(store.thread("t").projectId, "a");
  const second = await apiFor();
  second.store.putThread(thread("t"));
  second.store.putThread(thread("side", "a", { sideOf: "t" }));
  second.working("side");
  await assert.rejects(second.call("thread.move", { id: "t", projectId: "b" }), /is working/);
  assert.equal(second.store.thread("t").projectId, "a");
});

test("A session in a worktree keeps its worktree and its tool's session, and the worktree is yours once it's in another repository", async () => {
  const { store, call } = await apiFor({ path: repo(), git: true }, { path: repo(), git: true });
  const w = { path: join(store.home, "worktrees", "th_1"), branch: "liner/fix", made: true };
  store.putThread(thread("t", "a", { worktree: w, providerSession: "claude-session-1" }));
  const moved = await call<Thread>("thread.move", { id: "t", projectId: "b" });
  assert.equal(moved.projectId, "b");
  assert.equal(moved.worktree?.path, w.path);
  assert.equal(moved.worktree?.branch, "liner/fix");
  // Never put back from Beta's repository, which doesn't have the branch, nor cleaned up by it.
  assert.equal(moved.worktree?.made, false);
  assert.equal(moved.providerSession, "claude-session-1");
});

test("A worktree session moved between two projects of one repository stays Liner's worktree", async () => {
  const top = repo();
  mkdirSync(join(top, "web"));
  mkdirSync(join(top, "api"));
  const { store, call } = await apiFor({ path: join(top, "web"), git: true }, { path: join(top, "api"), git: true });
  store.putThread(thread("t", "a", { worktree: { path: join(store.home, "worktrees", "th_1", "web"), root: join(store.home, "worktrees", "th_1"), branch: "liner/x", made: true } }));
  const moved = await call<Thread>("thread.move", { id: "t", projectId: "b" });
  assert.equal(moved.worktree?.made, true);
});

test("A side chat, a Security session, a team and a design kept in its project's folder stay with their project", async () => {
  const { store, call } = await apiFor();
  store.putThread(thread("t"));
  store.putThread(thread("side", "a", { sideOf: "t" }));
  store.putThread(thread("scan", "a", { security: { kind: "scan" } as Thread["security"] }));
  store.putThread(thread("team", "a", { swarm: { enabled: true } as unknown as Thread["swarm"] }));
  store.putThread(thread("drawn", "a", { design: { file: "home" } }));
  await assert.rejects(call("thread.move", { id: "side", projectId: "b" }), /side chat/);
  await assert.rejects(call("thread.move", { id: "scan", projectId: "b" }), /Security/);
  await assert.rejects(call("thread.move", { id: "team", projectId: "b" }), /team/);
  await assert.rejects(call("thread.move", { id: "drawn", projectId: "b" }), /design/);
  for (const id of ["side", "scan", "team", "drawn"]) assert.equal(store.thread(id).projectId, "a", id);
});

test("A session moves only to one of your projects: not into a design on its own, and to its own project it stays", async () => {
  const { store, call } = await apiFor({}, { kind: "design" });
  store.putThread(thread("t"));
  await assert.rejects(call("thread.move", { id: "t", projectId: "b" }), /one of your projects/);
  await assert.rejects(call("thread.move", { id: "t", projectId: "nowhere" }));
  assert.equal((await call<Thread>("thread.move", { id: "t", projectId: "a" })).projectId, "a");
});

test("A project whose folder moved is pointed at it again, its git facts read there and its sessions kept", async () => {
  const old = repo();
  const { store, call } = await apiFor({ path: old, git: true, branch: "main" });
  store.putThread(thread("here", "a", { providerSession: "claude-1" }));
  store.putThread(thread("apart", "a", { providerSession: "claude-2", worktree: { path: join(store.home, "worktrees", "th_2"), branch: "liner/y", made: true } }));
  const moved = `${old}-moved`;
  renameSync(old, moved);
  execFileSync("git", ["checkout", "-q", "-b", "next"], { cwd: moved });
  const p = await call<Project>("project.relocate", { id: "a", path: moved });
  assert.equal(p.path, moved);
  assert.equal(p.git, true);
  assert.equal(p.branch, "next");
  assert.equal(p.name, "Alpha");
  assert.deepEqual(store.threads.filter((t) => t.projectId === "a").map((t) => t.id).sort(), ["apart", "here"]);
  // The one that worked in the project's own folder starts its tool's session afresh; the one in a worktree works where it did.
  assert.equal(store.thread("here").providerSession, undefined);
  assert.equal(store.thread("apart").providerSession, "claude-2");
});

test("A folder that is no repository leaves the project with no git facts from the old one, and no longer missing", async () => {
  const { call } = await apiFor({ path: repo(), git: true, branch: "main", remote: "o/n", lastCommitAt: 5, missing: true });
  const plain = temp("plain");
  const p = await call<Project>("project.relocate", { id: "a", path: plain });
  assert.equal(p.git, false);
  assert.equal(p.branch, undefined);
  assert.equal(p.remote, undefined);
  assert.equal(p.lastCommitAt, undefined);
  assert.equal(p.missing, undefined);
});

test("A project is pointed only at a folder that is there, isn't another project, and while none of its sessions works", async () => {
  const { store, call, working } = await apiFor();
  await assert.rejects(call("project.relocate", { id: "a", path: join(tmpdir(), "lc-move-not-there-at-all") }), /doesn't exist/);
  await assert.rejects(call("project.relocate", { id: "a", path: store.project("b").path }), /already the project “Beta”/);
  store.putThread(thread("t"));
  working("t");
  await assert.rejects(call("project.relocate", { id: "a", path: temp("new") }), /is working there/);
});

test("Move to project offers every other project of yours by name, and not one another computer's sessions are in", () => {
  const ps = [
    { id: "a", name: "Alpha" },
    { id: "z", name: "Zulu" },
    { id: "b", name: "Beta" },
    { id: "d", name: "A design", kind: "design" },
    { id: "s", name: "Sample stand-in", demoFor: "security" },
    { id: "c", name: "Bot's computer" },
  ].map((p) => ({ path: `/x/${p.id}`, git: false, createdAt: 1, ...p }) as Project);
  const ts = [thread("t", "a"), thread("m", "c", { remote: { computerId: "k" } as Thread["remote"] })];
  assert.deepEqual(moveTargets(ts[0], ps, ts).map((p) => p.id), ["b", "z"]);
});

test("Move to project waits while a session works, and isn't offered where the engine would refuse it", () => {
  assert.equal(cantMove(thread("t"), false), null);
  assert.equal(cantMove(thread("t"), true), "Stop it first");
  assert.equal(cantMove(thread("t", "a", { sideOf: "x" }), false), "It stays with this project");
  assert.equal(cantMove(thread("t", "a", { design: { file: "f" } }), false), "It stays with this project");
  assert.equal(cantMove(thread("t", "a", { design: { file: "f" }, worktree: { path: "/w", branch: "b" } }), false), null);
});

const git = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

test("A project found again in its new folder mends its worktrees: one beside it finds it, and one that moved with it is the session's where it went", async () => {
  const old = repo();
  const beside = `${old}-beside`;
  git(old, "worktree", "add", "-q", beside, "-b", "beside");
  git(old, "worktree", "add", "-q", join(old, ".worktrees", "th_in"), "-b", "inside");
  const { store, call } = await apiFor({ path: old, git: true });
  store.putThread(thread("out", "a", { providerSession: "keep-me", worktree: { path: beside, branch: "beside", made: true } }));
  store.putThread(thread("in", "a", { providerSession: "old-folder", worktree: { path: join(old, ".worktrees", "th_in"), branch: "inside", made: true } }));
  const now = `${old}-moved`;
  renameSync(old, now);
  assert.throws(() => git(beside, "status"), "the worktree beside it lost its repository");
  await call<Project>("project.relocate", { id: "a", path: now });
  // Beside: git works there again, and the session is as it was.
  assert.match(git(beside, "status"), /On branch beside/);
  assert.equal(store.thread("out").worktree?.path, beside);
  assert.equal(store.thread("out").providerSession, "keep-me");
  // Inside: the session works where it went, its tool's session (kept by the old place) let go, and git knows it there.
  const went = join(now, ".worktrees", "th_in");
  assert.equal(store.thread("in").worktree?.path, went);
  assert.equal(store.thread("in").providerSession, undefined);
  assert.match(git(went, "status"), /On branch inside/);
  assert.match(git(now, "worktree", "list"), new RegExp(`${went.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} `));
});

test("A session moved to a project in another repository makes its side chats' worktree the person's too", async () => {
  const { store, call } = await apiFor({ path: repo(), git: true }, { path: repo(), git: true });
  const w = { path: join(store.home, "worktrees", "th_1"), branch: "liner/fix", made: true };
  store.putThread(thread("t", "a", { worktree: w }));
  store.putThread(thread("side", "a", { sideOf: "t", worktree: { ...w } }));
  await call<Thread>("thread.move", { id: "t", projectId: "b" });
  assert.equal(store.thread("side").worktree?.made, false);
  assert.equal(store.thread("side").projectId, "b");
});

test("A project whose folder is gone is marked missing as the app connects and as a session starts in it, and unmarked once it's back", async () => {
  const { store, call } = await apiFor();
  const path = store.project("a").path;
  rmSync(path, { recursive: true });
  const seen = await call<{ projects: Project[] }>("state.get", {});
  assert.equal(seen.projects.find((p) => p.id === "a")?.missing, true);
  assert.equal(seen.projects.find((p) => p.id === "b")?.missing, undefined);
  mkdirSync(path);
  assert.equal((await call<{ projects: Project[] }>("state.get", {})).projects.find((p) => p.id === "a")?.missing, undefined);
  rmSync(path, { recursive: true });
  await call("thread.create", { projectId: "a", agent: "@claude:x" }).catch(() => {});
  assert.equal(store.project("a").missing, true);
});
