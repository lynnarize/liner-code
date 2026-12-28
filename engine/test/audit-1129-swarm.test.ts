/*
  The 2026-11-29 audit's Teamwork findings, each as it reached the person: a worker stopped while its
  turn is set up, a ~ worktree folder, a skip of a live worker, a running command's output flood,
  a deleted session's worktrees and refs, a Stop nobody was told of, a pair's split, an undo over a
  nested repository, a worktree inside a linked worktree, and a session's worktree that holds a writer's.
*/
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import type { EngineEvent, Item, ProviderId, Settings, Thread, UsageRecord } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { capture, changes, undo } from "../src/checkpoints.ts";
import type { ProviderSession, TurnSink } from "../src/providers/types.ts";
import { pairShare } from "../src/sidekick.ts";
import { SwarmManager, type SwarmHost } from "../src/swarm.ts";
import { removeWorktree, resolveWorktreePath, worktreeRootOf } from "../src/worktrees.ts";

const TID = "th_audit_1";
const temps: string[] = [];
function tempDir(prefix: string) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});

const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
function git(cwd: string, args: string[]) {
  return execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, encoding: "utf8", env: gitEnv }).trim();
}
function repo(prefix = "liner-a1129-proj-") {
  const dir = tempDir(prefix);
  git(dir, ["init", "-q", "-b", "main"]);
  writeFileSync(join(dir, "README.md"), "# Demo\n");
  git(dir, ["add", "."]);
  git(dir, ["commit", "-q", "-m", "Initial commit"]);
  return dir;
}

async function waitFor(fn: () => boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error("Timed out waiting for swarm condition");
}

function harness(o: { project?: string; settings?: Partial<Settings>; hibernateSec?: number; onTurn: (a: { name: string; cwd: string; sink: TurnSink; swarm: SwarmManager; signal: AbortSignal }) => Promise<void> }) {
  const home = tempDir("liner-a1129-home-");
  const project = o.project ?? repo();
  const thread: Thread = { id: TID, projectId: "proj_1", title: "Audit", agent: "@claude:claude-opus-5-5", status: "idle", access: "full", turns: 1, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() };
  const settings: Settings = {
    onboarded: true,
    claudeBilling: "plan",
    settleDays: 0,
    notify: false,
    guardDestructive: true,
    defaultAccess: "full",
    worktrees: false,
    branchPrefix: "liner/",
    badge: false,
    swarmMaxActive: 2,
    swarmHibernateSec: o.hibernateSec ?? 0,
    swarmWorkspace: "share",
    swarmStallMonitor: false,
    swarmAutoPost: true,
    ...o.settings,
  };
  const events: EngineEvent[] = [];
  const puts: { item: Item; log: boolean }[] = [];
  const s = { removed: false, closes: 0, turnsOnClosed: 0, abortedOnClosed: [] as boolean[], wakes: [] as string[] };
  let swarm!: SwarmManager;
  const host: SwarmHost = {
    home,
    thread: (id) => {
      if (id !== thread.id || s.removed) throw new Error(`No thread ${id}`);
      return thread;
    },
    projectPath: () => project,
    settings: () => settings,
    emit: (e) => events.push(e),
    patchThread: (_id, patch) => Object.assign(thread, patch),
    resolveCoordinator: () => ({ provider: "claude", model: "claude-opus-5-5", label: "Opus 5.5", ref: "claude:claude-opus-5-5" }),
    resolveModel: (ref) => {
      const i = ref.indexOf(":");
      const provider = (i < 0 ? ref : ref.slice(0, i)) as ProviderId;
      const model = i < 0 ? "default" : ref.slice(i + 1);
      return { provider, model, label: model, ref: `${provider}:${model}` };
    },
    defaultWorkerModel: () => "claude:claude-sonnet-5-5",
    openWorkerSession: ({ member, cwd }) => {
      let closed = false;
      const session: ProviderSession = {
        async turn(_prompt, sink, signal) {
          // What a Codex or ACP session does: a turn on a closed session starts a new process instead of failing.
          if (closed) {
            s.turnsOnClosed++;
            s.abortedOnClosed.push(signal.aborted);
          }
          await o.onTurn({ name: member.name, cwd, sink, swarm, signal });
        },
        close() {
          if (!closed) s.closes++;
          closed = true;
        },
      };
      return session;
    },
    isCoordinatorBusy: () => false,
    wakeCoordinator: async (_id, digest) => void s.wakes.push(digest),
    logUsage: () => {},
    approve: async () => ({ allow: true }),
    putItem: (_id, item, log) => void puts.push({ item, log: log !== false }),
    turnOf: () => thread.turns,
  };
  swarm = new SwarmManager(host);
  swarm.enable(TID, { enabled: true, maxActive: 2, hibernateSec: o.hibernateSec ?? 0 });
  return { home, project, thread, settings, swarm, events, puts, s };
}
const member = (h: { swarm: SwarmManager }, name: string) => h.swarm.snapshot(TID)!.members.find((m) => m.name === name);

describe("Audit 2026-11-29: Teamwork", () => {
  it("A worker stopped while its turn is being set up never sends that turn to the session that was closed", async () => {
    const h = harness({ onTurn: async () => {} });
    try {
      await h.swarm.addWorker(TID, { name: "w", workspace: "share", mode: "write", brief: "Edit things" });
      // The worker is at work now, with its worktree snapshot still being taken.
      assert.equal(member(h, "w")?.state, "working");
      h.swarm.stopAllWorkers(TID, false);
      await new Promise((r) => setTimeout(r, 500));
      assert.equal(h.s.turnsOnClosed, 0, "no turn went to the closed session");
    } finally {
      await h.swarm.dispose();
    }
  });

  it("A worker hibernated while its turn is being set up never sends that turn to the session that was closed", async () => {
    const h = harness({ onTurn: async () => {} });
    try {
      await h.swarm.addWorker(TID, { name: "w", workspace: "share", mode: "write", brief: "Edit things" });
      assert.equal(member(h, "w")?.state, "working");
      h.swarm.hibernate(TID, "w");
      await new Promise((r) => setTimeout(r, 500));
      assert.equal(h.s.turnsOnClosed, 0, "no turn went to the closed session");
    } finally {
      await h.swarm.dispose();
    }
  });

  it("A worker hibernated mid-turn ends that turn on its own, and a Stop after it still reaches the turn", async () => {
    let signal: AbortSignal | undefined;
    const h = harness({
      onTurn: async (a) => {
        signal = a.signal;
        await new Promise((r) => setTimeout(r, 300));
      },
    });
    try {
      await h.swarm.addWorker(TID, { name: "w", workspace: "inherit", mode: "read", brief: "Read things" });
      await waitFor(() => signal !== undefined);
      h.swarm.hibernate(TID, "w");
      assert.equal(signal!.aborted, false, "Hibernate lets the turn under way end and report");
      h.swarm.stopAllWorkers(TID, false);
      assert.equal(signal!.aborted, true, "Stop reaches it");
    } finally {
      await h.swarm.dispose();
    }
  });

  it("A worktree folder setting that starts with ~ means the home folder, and an empty or relative one is Liner's own folder", () => {
    assert.equal(worktreeRootOf({ worktreeRoot: "  ~/Worktrees " }, "/L", "/Users/x"), "/Users/x/Worktrees");
    assert.equal(worktreeRootOf({ worktreeRoot: "~" }, "/L", "/Users/x"), "/Users/x");
    assert.equal(worktreeRootOf({ worktreeRoot: "/abs/wt" }, "/L", "/Users/x"), "/abs/wt");
    assert.equal(worktreeRootOf({ worktreeRoot: "worktrees" }, "/L", "/Users/x"), "/L/worktrees");
    assert.equal(worktreeRootOf({ worktreeRoot: "  " }, "/L", "/Users/x"), "/L/worktrees");
    assert.equal(worktreeRootOf({}, "/L", "/Users/x"), "/L/worktrees");
  });

  it("A Teamwork writer's worktree under a ~ worktree folder lands in the home folder, never inside the project", async () => {
    const fakeHome = tempDir("liner-a1129-userhome-");
    const elsewhere = tempDir("liner-a1129-cwd-");
    const was = { home: process.env.HOME, cwd: process.cwd() };
    process.env.HOME = fakeHome;
    process.chdir(elsewhere);
    const h = harness({ settings: { worktreeRoot: "~/Wt" }, onTurn: async () => {} });
    try {
      await h.swarm.addWorker(TID, { name: "w", workspace: "share", mode: "write", brief: "Edit things" });
      const wt = member(h, "w")?.worktreePath ?? "";
      assert.ok(wt.startsWith(join(fakeHome, "Wt")), `worktree at ${wt}`);
      assert.ok(existsSync(wt));
      assert.equal(existsSync(join(h.project, "~")), false, "no ~ folder inside the project");
      assert.equal(git(h.project, ["status", "--porcelain"]), "");
    } finally {
      await h.swarm.dispose();
      process.chdir(was.cwd);
      if (was.home === undefined) delete process.env.HOME;
      else process.env.HOME = was.home;
    }
  });

  it("A skip names only a role that is not on the team, so a working writer keeps its worktree to land and its session closes after its turn", async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const h = harness({
      onTurn: async ({ cwd }) => {
        writeFileSync(join(cwd, "a.txt"), "made\n");
        await held;
      },
    });
    try {
      await h.swarm.addWorker(TID, { name: "writer", workspace: "share", mode: "write", brief: "Write a.txt" });
      await waitFor(() => member(h, "writer")?.state === "working");
      const res = await h.swarm.handleTool(TID, undefined, "swarm_manage", { action: "skip", name: "writer" });
      assert.equal(res.isError, true, res.text);
      assert.equal(member(h, "writer")?.workspace, "share");
      assert.equal(member(h, "writer")?.state, "working");
      release();
      await waitFor(() => member(h, "writer")?.state === "hibernated");
      assert.equal(h.s.closes, 1, "its session closed after its turn");
      await h.swarm.gather(TID);
      assert.equal(member(h, "writer")?.landed, true);
      // A name never on the team is still recorded as skipped.
      const fresh = await h.swarm.handleTool(TID, undefined, "swarm_manage", { action: "skip", name: "interviewer" });
      assert.equal(fresh.isError, undefined, fresh.text);
      assert.equal(member(h, "interviewer")?.state, "skipped");
    } finally {
      await h.swarm.dispose();
    }
  });

  it("A worker's running command that keeps printing does not log its row or send the team again on every line of output", async () => {
    let mid: { puts: number; logged: number; events: number } | undefined;
    const h = harness({
      onTurn: async ({ sink }) => {
        sink.tool({ key: "k1", tool: "Bash", toolKind: "exec", title: "npm test", status: "running" });
        const before = { puts: h.puts.length, logged: h.puts.filter((p) => p.log).length, events: h.events.filter((e) => e.type === "swarm.changed").length };
        for (let i = 0; i < 100; i++) sink.tool({ key: "k1", tool: "Bash", toolKind: "exec", title: "npm test", status: "running", output: `line ${i}\n`.repeat(i + 1) });
        mid = {
          puts: h.puts.length - before.puts,
          logged: h.puts.filter((p) => p.log).length - before.logged,
          events: h.events.filter((e) => e.type === "swarm.changed").length - before.events,
        };
        sink.tool({ key: "k1", tool: "Bash", toolKind: "exec", title: "npm test", status: "done" });
      },
    });
    try {
      await h.swarm.addWorker(TID, { name: "w", workspace: "inherit", mode: "read", brief: "Run the tests" });
      await waitFor(() => member(h, "w")?.state === "hibernated");
      assert.ok(mid, "the turn ran");
      assert.ok(mid!.logged < 5, `${mid!.logged} rows logged during the output`);
      assert.ok(mid!.events < 5, `${mid!.events} team snapshots sent during the output`);
      const row = [...h.puts].reverse().find((p) => p.item.kind === "tool" && p.item.agent?.taskId === "swarm:w")!.item;
      assert.equal(row.kind === "tool" ? row.agent?.steps?.[0]?.status : undefined, "done", "the step settles");
      // A publish that changes nothing about a parked worker's row doesn't log it again.
      await new Promise((r) => setTimeout(r, 30));
      const memberLogs = () => h.puts.filter((p) => p.log && p.item.kind === "tool" && p.item.agent?.taskId === "swarm:w").length;
      const was = memberLogs();
      for (let i = 0; i < 3; i++) h.swarm.hibernate(TID);
      assert.equal(memberLogs() - was, 0, "publishes that change nothing log nothing");
    } finally {
      await h.swarm.dispose();
    }
  });

  it("Deleting a Teamwork session takes its workers' clean worktrees and their snapshot refs with it", async () => {
    const h = harness({
      onTurn: async ({ name, cwd, swarm }) => {
        writeFileSync(join(cwd, "a.txt"), "made\n");
        git(cwd, ["add", "a.txt"]);
        git(cwd, ["commit", "-q", "-m", "work"]);
        swarm.post(TID, { from: name, text: "@coordinator Done." });
      },
    });
    try {
      await h.swarm.addWorker(TID, { name: "w", workspace: "share", mode: "write", brief: "Write a.txt" });
      await waitFor(() => member(h, "w")?.state === "hibernated");
      const wt = member(h, "w")!.worktreePath!;
      assert.ok(existsSync(wt));
      assert.notEqual(git(h.project, ["for-each-ref", "refs/liner/"]), "", "the worker's turn left its snapshots");
      // As the runtime calls it: once the thread is gone from the store.
      h.s.removed = true;
      await h.swarm.forgetThread(TID);
      assert.equal(existsSync(wt), false, "its worktree is gone");
      assert.equal(git(h.project, ["worktree", "list", "--porcelain"]).includes(wt), false);
      assert.equal(git(h.project, ["for-each-ref", "refs/liner/"]), "", "its snapshot refs are gone");
      assert.notEqual(git(h.project, ["rev-parse", "--verify", "-q", "refs/heads/swarm/audit1-w"]), "", "its branch stays, with its commits");
    } finally {
      await h.swarm.dispose();
    }
  });

  it("Stopping one worker from its row tells its parent on the board", async () => {
    const h = harness({
      onTurn: ({ signal }) => new Promise<void>((r) => (signal.aborted ? r() : signal.addEventListener("abort", () => r(), { once: true }))),
    });
    try {
      await h.swarm.addWorker(TID, { name: "a", workspace: "inherit", mode: "read", brief: "Read things" });
      await waitFor(() => member(h, "a")?.state === "working");
      h.swarm.stopWorker(TID, "a");
      const note = h.swarm.snapshot(TID)!.posts.find((p) => p.kind === "system" && p.to.includes("coordinator") && /stopped a\b/i.test(p.text));
      assert.ok(note, "the coordinator is told of the Stop");
      assert.equal(note!.to.includes("a"), false, "the note doesn't wake the worker the person stopped");
    } finally {
      await h.swarm.dispose();
    }
  });

  it("The note about a worker stopped from its row waits for the coordinator's next wake and starts no turn by itself", async () => {
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    const h = harness({
      onTurn: async ({ name, swarm, signal }) => {
        if (name === "b") {
          await released;
          swarm.post(TID, { from: "b", to: ["coordinator"], text: "b's report" });
          return;
        }
        await new Promise<void>((r) => (signal.aborted ? r() : signal.addEventListener("abort", () => r(), { once: true })));
      },
    });
    try {
      await h.swarm.addWorker(TID, { name: "a", workspace: "inherit", mode: "read", brief: "Read things" });
      await h.swarm.addWorker(TID, { name: "b", workspace: "inherit", mode: "read", brief: "Read more things" });
      await waitFor(() => member(h, "a")?.state === "working" && member(h, "b")?.state === "working");
      h.swarm.stopWorker(TID, "a");
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(h.s.wakes.length, 0, "b is still working, so the coordinator waits for it");
      release();
      await waitFor(() => h.s.wakes.length > 0);
      assert.equal(h.s.wakes.length, 1, "one joined wake");
      assert.match(h.s.wakes[0], /stopped a\b/i, "the note joins that wake");
      assert.match(h.s.wakes[0], /b's report/);
      // With nobody left at work and nothing else owed, a row Stop starts no coordinator turn of its own.
      h.swarm.stopWorker(TID, "b");
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(h.s.wakes.length, 1);
    } finally {
      await h.swarm.dispose();
    }
  });
});

describe("Audit 2026-11-29: a pair's split", () => {
  it("A pair's usage split leaves Teamwork workers' and subagents' tokens out of the lead's", () => {
    const rec = (agent: string, model: string, inputTokens: number): UsageRecord => ({ at: 1, threadId: "t", projectId: "p", agent, provider: "claude", model, inputTokens, outputTokens: 0, cacheReadTokens: 0, costUsd: 0, seconds: 1 });
    const share = pairShare([rec("lead", "opus", 100), rec("sidekick", "haiku", 50), rec("swarm:frontend", "sonnet", 400), rec("subagent", "sonnet", 200)], []);
    assert.deepEqual(share.models.map((m) => [m.role, m.ref, m.tokens]), [["lead", "claude:opus", 100], ["sidekick", "claude:haiku", 50]]);
    assert.equal(share.models[0].tokenShare, 100 / 150);
  });
});

describe("Audit 2026-11-29: worktrees and undo", () => {
  it("Undoing a turn that made a nested repository removes the turn's other new files and leaves the repository where it is", async () => {
    const dir = repo();
    const from = await capture(dir, "t/1-before");
    const lib = join(dir, "vendor", "lib");
    mkdirSync(lib, { recursive: true });
    git(lib, ["init", "-q", "-b", "main"]);
    writeFileSync(join(lib, "x.txt"), "x\n");
    git(lib, ["add", "."]);
    git(lib, ["commit", "-q", "-m", "lib"]);
    writeFileSync(join(dir, "z-new.txt"), "z\n");
    const to = await capture(dir, "t/1-after");
    assert.ok(from && to);
    const files = await changes(dir, from!, to!, { turn: true });
    assert.ok(files.some((f) => f.path === "vendor/lib" && f.status === "added"), JSON.stringify(files));
    await undo(dir, "t/undo", [{ from: from!, to: to!, files }]);
    assert.equal(existsSync(join(dir, "z-new.txt")), false);
    assert.equal(existsSync(join(lib, ".git")), true);
  });

  it("A worktree placed inside a session's linked worktree is kept out of that checkout's status", () => {
    const main = repo();
    const wt = join(tempDir("liner-a1129-wt-"), "s1");
    git(main, ["worktree", "add", "-q", "-b", "s1", wt]);
    const at = resolveWorktreePath(wt, "w1", tempDir("liner-a1129-root-"), "inside");
    git(wt, ["worktree", "add", "-q", "-b", "w1", at]);
    assert.equal(git(wt, ["status", "--porcelain"]), "");
  });

  it("Deleting a session whose worktree holds a writer's worktree with work not committed keeps both, and the writer's work", async () => {
    const main = repo();
    const s1 = resolveWorktreePath(main, "s1", tempDir("liner-a1129-root-"), "inside");
    git(main, ["worktree", "add", "-q", "-b", "s1", s1]);
    const w1 = resolveWorktreePath(s1, "swarm-x", tempDir("liner-a1129-root-"), "inside");
    git(s1, ["worktree", "add", "-q", "-b", "w1", w1]);
    writeFileSync(join(w1, "README.md"), "# Edited by the writer\n");
    writeFileSync(join(w1, "new.txt"), "new\n");
    const why = await removeWorktree(main, s1);
    assert.match(why ?? "", /holds another worktree/);
    assert.ok(existsSync(join(w1, "new.txt")) && existsSync(join(s1, "README.md")));
    assert.equal(readFileSync(join(w1, "README.md"), "utf8"), "# Edited by the writer\n");
  });

  it("A session's worktree that holds only a writer's worktree with nothing to lose still goes", async () => {
    const main = repo();
    const s1 = resolveWorktreePath(main, "s1", tempDir("liner-a1129-root-"), "inside");
    git(main, ["worktree", "add", "-q", "-b", "s1", s1]);
    const w1 = resolveWorktreePath(s1, "swarm-x", tempDir("liner-a1129-root-"), "inside");
    git(s1, ["worktree", "add", "-q", "-b", "w1", w1]);
    assert.equal(await removeWorktree(main, s1), null);
    assert.equal(existsSync(s1), false);
    // The writer's own clearing-out finds its folder gone and only prunes it.
    assert.equal(await removeWorktree(main, w1), null);
  });
});
