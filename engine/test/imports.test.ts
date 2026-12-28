/*
  Bringing sessions in from the other tools on this Mac (contracts/src/imports.ts, engine/src/imported.ts, engine/src/imports/): each
  tool's own store read in every shape it has, what is left out, one folder whatever path a tool names it by, a session T3 Code ran
  counted once, a row opened with its own time and carried on by its own id, and nothing ever written beside those stores.
  Run with `node --test engine/test/imports.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { zstdCompressSync } from "node:zlib";
import type { ImportedSession, ImportSource, Thread } from "../../contracts/src/index.ts";
import { allPast, streamTranscript } from "../src/imports.ts";
import { reading } from "../src/imports/db.ts";
import { ITEMS_MAX } from "../src/imports/shared.ts";
import { folderAt } from "../src/main-folder.ts";
import { engine, mac, MIN, T0, until } from "./imports-rig.ts";

const EVERY: ImportSource[] = ["claude", "opencode", "codex", "t3", "hermes"];
const none = () => false;
type List = { sources: ImportSource[]; sessions: ImportedSession[] };

/** One session in every tool's store, in one folder. */
function full() {
  const m = mac();
  const app = m.repo("code/app");
  m.claude("c1", app, "Fix the login", T0, { touched: T0 + 9e8 });
  m.codex("x1", app, "Speed up the tests", T0 + MIN, { zst: true });
  m.open2("ses_1", app, "Tidy the router", T0 + 2 * MIN, { title: "Router", apart: true });
  m.hermes("h1", app, "Check the disk", T0 + 3 * MIN);
  m.codex("x2", app, "Asked in T3 Code", T0 + 4 * MIN, { by: "T3 Code" });
  m.t3("t1", app, "From T3", T0 + 4 * MIN, { driver: "codex", id: "x2" });
  return { ...m, app };
}

test("Every tool's sessions are found in its own store, with their own times, and one T3 Code ran is T3 Code's alone", async () => {
  const m = full();
  // T3 Code's own small ask on Codex, which its database doesn't have as a session.
  m.codex("x3", m.app, "Name this session", T0, { by: "T3 Code" });
  const found = await allPast(EVERY, m.env, [], none);
  const rows = EVERY.map((s) => found.get(s)!.map(({ key, tool, title, at, path }) => ({ key, tool, title, at, path })));
  assert.deepEqual(rows, [
    // The file was touched long after its last message: the message's time is the session's.
    [{ key: "claude:c1", tool: "claude", title: "Fix the login", at: T0, path: m.app }],
    [{ key: "opencode:ses_1", tool: "opencode", title: "Router", at: T0 + 2 * MIN, path: m.app }],
    [{ key: "codex:x1", tool: "codex", title: "Speed up the tests", at: T0 + MIN, path: m.app }],
    [{ key: "t3:x2", tool: "codex", title: "From T3", at: T0 + 4 * MIN, path: m.app }],
    [{ key: "hermes:h1", tool: "hermes", title: "Check the disk", at: T0 + 3 * MIN, path: m.app }],
  ]);
  // Asked without T3 Code, its session still isn't Codex's.
  assert.deepEqual((await allPast(["codex"], m.env, [], none)).get("codex")!.map((x) => x.key), ["codex:x1"]);
});

test("Runs, sub-agents, archived sessions, Liner Code's own and ones with no message from the person are left out", async () => {
  const m = mac();
  const app = m.folder("app");
  m.claude("sdk", app, "A program asked this", T0, { entrypoint: "sdk-ts" });
  // One begun in Claude Code and carried on in a program since (Liner Code, deleted there or on another home of its) is the person's.
  m.claude("both", app, "Begun by hand", T0, { more: [{ type: "user", entrypoint: "sdk-ts", timestamp: new Date(T0).toISOString(), message: { role: "user", content: "And on" } }] });
  m.claude("sched", app, '<scheduled-task name="nightly">Do it</scheduled-task>', T0);
  m.claude("own", app, "You review a change another agent made", T0);
  m.claude("cmd", app, "<command-name>/model</command-name>", T0);
  m.claude("skill", app, "<command-message>ship</command-message>\n<command-name>/ship</command-name>\n<command-args>it now</command-args>", T0);
  m.codex("sub", app, "Look at this part", T0, { source: { subagent: "review" } });
  m.codex("exec", app, "From a script", T0, { source: "exec" });
  m.codex("liner", app, "Asked in Liner Code, then deleted there", T0, { by: "liner-code" });
  m.codex("me", app, "# Context from my IDE setup:\n\n## Open tabs:\n- a.ts\n\n## My request for Codex:\nRename the tab", T0);
  m.open2("kid", app, "A part of it", T0, { parent: "top" });
  m.open2("gone", app, "Put away", T0, { archived: T0 });
  m.open2("held", app, "Ran in Liner Code", T0, { permission: JSON.stringify([{ action: "liner_*", resource: "*", effect: "deny" }]) });
  m.open2("mine", app, "Mine", T0, { permission: JSON.stringify([{ action: "read", resource: "/x/liner_things/*", effect: "allow" }]) });
  m.open1("old", app, "From OpenCode before 2", T0);
  m.hermes("cron", app, "Nightly", T0, { source: "cron" });
  m.hermes("sub", app, "Part", T0, { source: "subagent", parent: "h" });
  m.hermes("tg", app, "Hi", T0, { source: "telegram" });
  m.hermes("hid", app, "Hidden", T0, { hidden: 1 });
  m.hermes("arch", app, "Archived", T0, { archived: 1 });
  m.hermes("job", app, "A job ended", T0, { kind: "process_complete" });
  // One Hermes compressed goes on in the next: that one is the session.
  m.hermes("long", app, "A long talk", T0, { ended: "compression" });
  m.hermes("next", app, "And on", T0, { parent: "long", title: "A long talk" });
  m.t3("t", app, "Put away in T3 Code", T0, { driver: "claudeAgent", id: "t3c" }, { archived: true });
  m.claude("t3c", app, "Put away in T3 Code", T0);
  m.t3("u", app, "Another tool", T0, { driver: "cursor", id: "cur" });
  const found = await allPast(EVERY, m.env, [], none);
  assert.deepEqual(Object.fromEntries([...found].map(([s, r]) => [s, r!.map((x) => `${x.id}: ${x.title}`).sort()])), {
    claude: ["both: Begun by hand", "skill: /ship it now"],
    opencode: ["mine: Mine", "old: From OpenCode before 2"],
    codex: ["me: Rename the tab"],
    t3: [],
    hermes: ["next: A long talk"],
  });
});

test("A folder that is gone, a temporary one and Liner Code's own are left out, and the home folder or none is no project", async () => {
  const m = mac();
  m.claude("gone", join(m.home, "was-here"), "Gone", T0);
  m.claude("tmp", m.folder("throwaway/x"), "A try", T0);
  m.claude("ours", m.folder(".liner-code/Scratch"), "In Liner Code", T0);
  m.claude("wt", m.folder("elsewhere/th_1"), "In a worktree of Liner Code's", T0);
  m.claude("home", m.home, "At home", T0);
  m.hermes("nowhere", null, "In no folder", T0);
  const found = await allPast(EVERY, m.env, [join(m.home, ".liner-code"), join(m.home, "elsewhere")], none);
  assert.deepEqual(found.get("claude")!.map((x) => [x.id, x.path]), [["home", undefined]]);
  assert.deepEqual(found.get("hermes")!.map((x) => [x.id, x.path]), [["nowhere", undefined]]);
});

test("One folder named by a link, in another case and as a git worktree is one folder, with the worktree kept to work in", async () => {
  const m = mac();
  const app = m.repo("code/app");
  mkdirSync(join(app, "web"));
  writeFileSync(join(app, "web", "b.txt"), "b");
  m.git(app, "add", "-A");
  m.git(app, "commit", "-q", "-m", "two");
  symlinkSync(app, join(m.home, "link"));
  const tree = join(m.home, "trees", "one");
  m.git(app, "worktree", "add", "-q", "-b", "side", tree);
  m.claude("a", app, "Plain", T0);
  m.codex("b", join(m.home, "link"), "By a link", T0);
  const cased = join(m.home, "CODE", "App");
  if (existsSync(cased)) m.codex("c", cased, "In another case", T0);
  m.codex("d", tree, "In the worktree", T0);
  m.open2("e", join(tree, "web"), "In a folder of the worktree", T0);
  const found = await allPast(["claude", "codex", "opencode"], m.env, [], none);
  assert.deepEqual([...new Set([...found.get("claude")!, ...found.get("codex")!].map((x) => x.path))], [app]);
  assert.deepEqual(found.get("codex")!.find((x) => x.id === "d")!.tree, { path: tree, root: tree });
  assert.equal(found.get("opencode")![0].path, join(app, "web"));
  // A .git file that points at a repository which knows nothing of the folder makes it no worktree of that one.
  const odd = m.folder("odd");
  writeFileSync(join(odd, ".git"), `gitdir: ${join(app, ".git", "worktrees", "one")}\n`);
  assert.deepEqual(await folderAt(odd), { path: odd });
});

test("A damaged file, a locked database and one of another shape leave out themselves alone, and an unreadable store isn't an empty one", async () => {
  const m = full();
  const packed = m.codex("cut", m.app, `Cut short ${"w".repeat(50)}`, T0, { zst: true, turns: 400 });
  truncateSync(packed, Math.floor(statSync(packed).size * 0.6));
  writeFileSync(join(m.home, ".codex", "sessions", "2026", "12", "20", "rollout-2026-12-20-junk.jsonl.zst"), "not zstd at all");
  writeFileSync(join(m.home, ".claude", "projects", m.app.replace(/[^a-zA-Z0-9]/g, "-"), "junk.jsonl"), Buffer.from([0, 255, 10, 123]));
  m.quit();
  writeFileSync(m.hermesPath, "no database");
  const lock = new DatabaseSync(m.opencodePath);
  lock.exec("PRAGMA journal_mode = DELETE; PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE");
  const other = new DatabaseSync(m.t3Path);
  other.exec("DROP TABLE orchestration_v2_projection_provider_threads");
  other.close();
  const found = await allPast(EVERY, m.env, [], none);
  assert.deepEqual(found.get("claude")!.map((x) => x.id), ["c1"]);
  assert.ok(found.get("codex")!.some((x) => x.id === "x1"));
  assert.ok(!found.get("codex")!.some((x) => x.title.includes("junk")));
  assert.deepEqual([found.get("opencode"), found.get("t3"), found.get("hermes")], [null, null, null]);
  lock.close();
});

test("A small packed file that unpacks to a huge one is given up on, not held in memory", async () => {
  const m = mac();
  const app = m.folder("app");
  const f = m.codex("bomb", app, "x", T0, { zst: true });
  writeFileSync(f, zstdCompressSync(Buffer.alloc(300 * 1024 * 1024)));
  const before = process.memoryUsage().rss;
  assert.deepEqual((await allPast(["codex"], m.env, [], none)).get("codex"), []);
  assert.ok(process.memoryUsage().rss - before < 150 * 1024 * 1024);
});

test("Reading a tool's database makes no file beside it and changes none", async () => {
  const m = full();
  m.quit();
  const dirs = [m.hermesPath, m.opencodePath, m.t3Path].map((p) => join(p, ".."));
  const print = () => dirs.map((d) => readdirSync(d).map((n) => [n, statSync(join(d, n)).size, statSync(join(d, n)).mtimeMs]));
  const before = print();
  const found = await allPast(EVERY, m.env, [], none);
  assert.equal(found.get("hermes")!.length, 1);
  await streamTranscript("opencode", "ses_1", m.app, m.env);
  assert.deepEqual(print(), before);
  // While its tool runs, the log beside it is read too, and left where it is.
  m.quit();
  const on = new DatabaseSync(m.hermesPath);
  on.exec("PRAGMA wal_autocheckpoint = 0; UPDATE sessions SET title = 'Just named'");
  assert.equal((await allPast(["hermes"], m.env, [], none)).get("hermes")![0].title, "Just named");
  assert.ok(existsSync(`${m.hermesPath}-wal`));
  on.close();
});

test("Each tool's transcript is read from its own store: what was asked, said and done, with the model", async () => {
  const m = full();
  m.open1("ses_0", m.app, "From before", T0);
  const said = async (tool: "claude" | "codex" | "opencode" | "hermes", id: string) => {
    const s = await streamTranscript(tool, id, m.app, m.env);
    return [s.model, ...s.items.flatMap((i) => (i.kind === "user" || i.kind === "text" ? [i.text] : i.kind === "tool" ? [i.title] : []))];
  };
  assert.deepEqual(await said("claude", "c1"), ["claude-opus-5-5", "Fix the login", "Done."]);
  assert.deepEqual(await said("codex", "x1"), ["gpt-5.5", "Speed up the tests", "Run npm test", "Passed."]);
  assert.deepEqual(await said("opencode", "ses_1"), ["zai/glm-5", "Tidy the router", "Read src/a.ts", "It works."]);
  assert.deepEqual(await said("opencode", "ses_0"), ["zai/glm-4", "From before", "Run ls", "Listed."]);
  // Neither the summary Hermes made nor what was taken back.
  assert.deepEqual(await said("hermes", "h1"), ["nous/hermes-5", "Check the disk", "Looked.", "Run git status"]);
  for (const id of ["../../etc/passwd", "", "a' OR 1=1 --"]) await assert.rejects(streamTranscript("hermes", id, m.app, m.env), /isn't there any more/);
});

test("Rows wait in Imported: no folder is added, nothing is made until one is opened, and it opens with its own time and id", async () => {
  const m = full();
  const e = engine(m);
  try {
    assert.deepEqual(await e.call("imports.sources"), EVERY.map((source) => ({ source, count: 1 })));
    assert.deepEqual(await e.call("imports.bring", { sources: EVERY }), { count: 5 });
    const list = await e.call<List>("imports.list");
    assert.deepEqual(list.sources, EVERY);
    assert.deepEqual(list.sessions.map((s) => s.key), ["t3:x2", "hermes:h1", "opencode:ses_1", "codex:x1", "claude:c1"], "newest first");
    assert.deepEqual([e.store.projects.length, e.store.threads.length], [0, 0]);
    assert.ok(e.events.some((x) => x.type === "imports" && x.count === 5 && x.sources.length === 5));

    const [t, again] = await Promise.all([e.call<Thread>("imports.open", { key: "codex:x1" }), e.call<Thread>("imports.open", { key: "codex:x1" })]);
    assert.equal(again.id, t.id, "two asks at once make one session");
    assert.equal((await e.call<Thread>("imports.open", { key: "codex:x1" })).id, t.id);
    assert.deepEqual([t.imported?.source, t.providerSession, t.updatedAt, t.status, t.title, t.unread], ["codex", "codex:x1", T0 + MIN, "done", "Speed up the tests", undefined]);
    const items = await e.call<{ kind: string }[]>("thread.items", { id: t.id });
    assert.deepEqual(items.map((i) => i.kind), ["user", "turn", "tool", "text"]);
    // Its folder is made quietly, and looking at the session (it is read, marked as seen) moves nothing.
    assert.equal(e.store.projects[0].imported, true);
    await e.call("thread.update", { id: t.id, unread: false });
    assert.equal(e.store.thread(t.id).updatedAt, T0 + MIN);
    const after = await e.call<List>("imports.list");
    assert.equal(after.sessions.find((s) => s.key === "codex:x1")?.threadId, t.id);
    // And the app never saw it as a session of yours, not for a moment.
    assert.ok(e.events.every((x) => x.type !== "thread" || x.thread.imported));
  } finally {
    e.restore();
  }
});

test("A follow-up carries it on in its tool by its own id, takes it off the list for good and makes its folder one of yours", async () => {
  const m = full();
  const e = engine(m);
  try {
    await e.call("imports.bring", { sources: ["codex", "t3"] });
    for (const [key, id] of [["codex:x1", "x1"], ["t3:x2", "x2"]]) {
      const t = await e.call<Thread>("imports.open", { key });
      const from = Date.now();
      await e.call("thread.send", { id: t.id, text: "Go on" });
      await until(() => e.store.thread(t.id).status === "done" && e.store.thread(t.id).turns === 2, "the turn's end");
      const now = e.store.thread(t.id);
      assert.deepEqual([now.imported, now.providerSession], [undefined, `codex:${id}`]);
      assert.ok(now.updatedAt >= from);
      assert.deepEqual([e.opened.at(-1)!.tool, e.opened.at(-1)!.o.resume, e.opened.at(-1)!.o.cwd], ["codex", id, m.app]);
    }
    assert.deepEqual([e.store.projects.length, e.store.projects[0].imported], [1, undefined], "one folder, whichever tools worked there");
    assert.deepEqual((await e.call<List>("imports.list")).sessions, []);
    assert.deepEqual((await e.call<{ source: string }[]>("imports.sources", { fresh: true })).map((s) => s.source), ["claude", "opencode", "hermes"]);
    // Asked again, it is the session it became.
    assert.equal((await e.call<Thread>("imports.open", { key: "codex:x1" })).providerSession, "codex:x1");
    // Deleted here, it doesn't come back as Codex's.
    for (const t of [...e.store.threads]) await e.call("thread.remove", { id: t.id });
    assert.deepEqual(await e.call("imports.bring", { sources: ["codex", "t3"] }), { count: 0 });
  } finally {
    e.restore();
  }
});

test("A message that waits in the queue carries it on too, and a worktree it worked in is where it goes on", async () => {
  const m = mac();
  const app = m.repo("app");
  const tree = join(m.home, "trees", "one");
  m.git(app, "worktree", "add", "-q", "-b", "side", tree);
  m.claude("c1", tree, "In the worktree", T0);
  const e = engine(m);
  try {
    await e.call("imports.bring", { sources: ["claude"] });
    const t = await e.call<Thread>("imports.open", { key: "claude:c1" });
    assert.deepEqual(t.worktree, { path: tree, branch: "side", root: tree, made: false });
    assert.equal(e.store.project(t.projectId).path, app);
    e.store.patchThread(t.id, { queue: [{ id: "q", text: "Later", at: 1 }] });
    assert.equal(e.store.thread(t.id).imported, undefined);
    assert.equal((await e.call<List>("imports.list")).sessions.length, 0);
    // The worktree is the person's: deleting the session here leaves it and what is in it.
    await e.call("thread.remove", { id: t.id });
    assert.ok(existsSync(join(tree, "a.txt")));
    // One archived before a follow-up is in Archive, and in Imported no more.
    m.claude("c2", app, "Put away", T0);
    await e.call("imports.bring", { sources: ["claude"] });
    const c = await e.call<Thread>("imports.open", { key: "claude:c2" });
    await e.call("thread.update", { id: c.id, archived: true });
    assert.equal(e.store.thread(c.id).imported, undefined);
    assert.equal((await e.call<List>("imports.list")).sessions.length, 0);
  } finally {
    e.restore();
  }
});

test("A source no longer named lets go of its rows and what was opened from them, and both can be brought in again", async () => {
  const m = full();
  const e = engine(m);
  try {
    await e.call("imports.bring", { sources: ["claude", "codex"] });
    const t = await e.call<Thread>("imports.open", { key: "codex:x1" });
    assert.deepEqual(await e.call("imports.bring", { sources: ["claude"] }), { count: 1 });
    assert.equal(e.store.threads.some((x) => x.id === t.id), false);
    assert.equal(e.store.projects.length, 0, "the folder made for it goes with it");
    assert.deepEqual(await e.call("imports.bring", { sources: ["claude", "codex"] }), { count: 2 });
    // One the person deletes stays away, though its row was never carried on.
    const c = await e.call<Thread>("imports.open", { key: "claude:c1" });
    await e.call("thread.remove", { id: c.id });
    assert.deepEqual((await e.call<List>("imports.list")).sessions.map((s) => s.key), ["codex:x1"]);
    assert.deepEqual(await e.call("imports.clear"), { count: 1 });
    assert.deepEqual(await e.call("imports.list"), { sources: [], sessions: [] });
    assert.deepEqual(await e.call("imports.bring", { sources: ["claude", "codex", "nonsense"] }), { count: 1 });
  } finally {
    e.restore();
  }
});

test("The list is kept over a restart, and a new session of a source that stands turns up as the app asks again", async () => {
  const m = full();
  const one = engine(m);
  await one.call("imports.bring", { sources: ["claude"] });
  const t = await one.call<Thread>("imports.open", { key: "claude:c1" });
  one.store.flush();
  one.restore();
  m.claude("c2", m.app, "A new one", T0 + 9 * MIN);
  const e = engine(m);
  try {
    // The answer is what is kept, at once; what is new comes behind it.
    assert.deepEqual((await e.call<List>("imports.list")).sessions.map((s) => [s.key, s.threadId]), [["claude:c1", t.id]]);
    await until(() => e.events.some((x) => x.type === "imports" && x.count === 2), "the new row");
    assert.deepEqual((await e.call<List>("imports.list")).sessions.map((s) => s.key), ["claude:c2", "claude:c1"]);
    // Within the minute the stores aren't read again.
    m.claude("c3", m.app, "Another", T0);
    await e.call("imports.list");
    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await e.call<List>("imports.list")).sessions.length, 2);
  } finally {
    e.restore();
  }
});

test("A store that can't be read for a moment keeps its rows, and sessions T3 Code's tool let go of open from T3 Code's own copy", async () => {
  const m = full();
  const e = engine(m);
  try {
    await e.call("imports.bring", { sources: ["hermes", "t3"] });
    m.quit();
    renameSync(m.hermesPath, `${m.hermesPath}.aside`);
    writeFileSync(m.hermesPath, "busy");
    assert.deepEqual(await e.call("imports.bring", { sources: ["hermes", "t3"] }), { count: 2 });
    renameSync(join(m.home, ".codex", "sessions"), join(m.home, ".codex", "gone"));
    const t = await e.call<Thread>("imports.open", { key: "t3:x2" });
    assert.deepEqual((await e.call<{ kind: string; text?: string }[]>("thread.items", { id: t.id })).flatMap((i) => (i.text ? [i.text] : [])), ["Asked in T3 Code", "Kept by T3 Code."]);
    await assert.rejects(e.call("imports.open", { key: "hermes:h1" }), /isn't there any more/);
    await assert.rejects(e.call("imports.open", { key: "codex:nothing" }), /isn't there any more/);
  } finally {
    e.restore();
  }
});

test("A session with no folder of its own opens in No project, and OpenCode's is told what was said rather than going on in the home folder", async () => {
  const m = mac();
  m.open2("ses_h", m.home, "At home", T0);
  m.codex("x", m.home, "At home too", T0);
  const e = engine(m);
  try {
    await e.call("imports.bring", { sources: ["opencode", "codex"] });
    // Its model is one OpenCode lists here, once the tools have been looked at.
    await until(() => e.runtime.providerInfo.some((p) => p.id === "opencode" && p.models.some((x) => x.id === "zai/glm-5")), "OpenCode's models");
    const o = await e.call<Thread>("imports.open", { key: "opencode:ses_h" });
    const x = await e.call<Thread>("imports.open", { key: "codex:x" });
    assert.equal(e.store.project(o.projectId).name, "No project");
    assert.equal(o.projectId, x.projectId);
    assert.deepEqual([o.providerSession, x.providerSession, o.agent], [undefined, "codex:x", "@opencode:zai/glm-5"]);
    await e.call("thread.send", { id: o.id, text: "Go on" });
    await until(() => e.store.thread(o.id).turns === 2 && e.store.thread(o.id).status === "done", "the turn's end");
    assert.deepEqual(await e.call("imports.bring", { sources: ["opencode"] }), { count: 0 }, "it isn't offered a second time");
  } finally {
    e.restore();
  }
});

test("A very long session comes in with its newest turns, and says how many came before", async () => {
  const m = mac();
  const app = m.folder("app");
  m.codex("long", app, "The start", T0, { zst: true, turns: 6000 });
  const s = await streamTranscript("codex", "long", app, m.env);
  assert.equal(s.turns, 6000);
  assert.ok(s.items.length <= ITEMS_MAX && s.items[0].kind === "user");
  const e = engine(m);
  try {
    await e.call("imports.bring", { sources: ["codex"] });
    const t = await e.call<Thread>("imports.open", { key: "codex:long" });
    const [first] = await e.call<{ kind: string; text?: string }[]>("thread.items", { id: t.id });
    assert.match(first.text!, new RegExp(`its first ${s.earlier} turns aren't shown here. Codex still has them`));
    assert.equal(e.events.filter((x) => x.type === "item").length, 0, "the app loads them as it opens the session, not one by one");
  } finally {
    e.restore();
  }
});

test("Five hundred sessions are listed in under a second, and again in a fraction of it", async () => {
  const m = mac();
  const folders = Array.from({ length: 20 }, (_, i) => m.folder(`p${i}`));
  for (let i = 0; i < 250; i++) {
    m.claude(`c${i}`, folders[i % 20], `Ask ${i}`, T0 + i * MIN, { answer: "a".repeat(20_000) });
    m.codex(`x${i}`, folders[i % 20], `Ask ${i}`, T0 + i * MIN, { zst: i % 2 === 0 });
  }
  const from = performance.now();
  const found = await allPast(EVERY, m.env, [], none);
  const first = performance.now() - from;
  assert.equal(found.get("claude")!.length + found.get("codex")!.length, 500);
  await allPast(EVERY, m.env, [], none);
  const again = performance.now() - from - first;
  assert.ok(first < 1000, `${Math.round(first)} ms`);
  assert.ok(again < first, `${Math.round(again)} ms`);
});

test("Carry on leaves out the sources that are brought in, and finds OpenCode's and Hermes's sessions in their databases", async () => {
  const m = full();
  const e = engine(m);
  try {
    await e.call("project.add", { path: m.app });
    const tools = async () => (await e.call<{ tool: string }[]>("sessions.recent", { limit: 50 })).map((s) => s.tool).sort();
    assert.deepEqual(await tools(), ["claude", "codex", "codex", "hermes", "opencode"]);
    await e.call("imports.bring", { sources: ["claude", "t3", "hermes"] });
    assert.deepEqual(await tools(), ["codex", "opencode"]);
  } finally {
    e.restore();
  }
});

test("A folder added as a link, in another case or as a worktree of a project is that project, and a scan says which it is", async () => {
  const m = mac();
  const app = m.repo("code/app");
  const other = m.repo("code/other");
  const tree = join(m.home, "code", "app-side");
  m.git(app, "worktree", "add", "-q", "-b", "side", tree);
  symlinkSync(app, join(m.home, "link"));
  m.repo(".liner-code/worktrees/th_1");
  const e = engine(m);
  try {
    // The worktree first: its project is the folder it came from.
    const p = await e.call<{ id: string; path: string }>("project.add", { path: tree });
    assert.equal(realpathSync(p.path), app);
    for (const path of [app, join(m.home, "link"), ...(existsSync(join(m.home, "CODE")) ? [join(m.home, "CODE", "APP")] : [])]) assert.equal((await e.call<{ id: string }>("project.add", { path })).id, p.id);
    const found = await e.call<{ path: string; added: boolean; projectId?: string }[]>("projects.scan", { roots: [m.home, join(m.home, ".liner-code", "worktrees")] });
    assert.deepEqual(found.map((r) => [r.path, r.added, r.projectId]).sort(), [[app, true, p.id], [other, false, undefined]].sort());
  } finally {
    e.restore();
  }
});

test("A transcript with a hole in what was said opens with the rest of it", async () => {
  const m = mac();
  const app = m.folder("code/app");
  m.claude("c1", app, "Fix the login", T0, { more: [{ type: "assistant", cwd: app, timestamp: new Date(T0).toISOString(), message: { role: "assistant", content: [null, { type: "text", text: "And the logout." }] } }] });
  const t = await streamTranscript("claude", "c1", app, m.env);
  assert.deepEqual(t.items.flatMap((i) => (i.kind === "text" ? [i.text] : [])), ["Done.", "And the logout."]);
});

test("Two sessions of one new folder opened at once are in one project, and so is the folder added twice at once", async () => {
  const m = mac();
  const app = m.repo("code/app");
  const other = m.repo("code/other");
  m.claude("c1", app, "Fix the login", T0);
  m.codex("x1", app, "Speed up the tests", T0 + MIN);
  const e = engine(m);
  try {
    await e.call("imports.bring", { sources: ["claude", "codex"] });
    const [a, b] = await Promise.all(["claude:c1", "codex:x1"].map((key) => e.call<Thread>("imports.open", { key })));
    assert.equal(a.projectId, b.projectId);
    assert.deepEqual(e.store.projects.map((p) => [realpathSync(p.path), p.imported]), [[app, true]]);
    const [one, two] = await Promise.all([other, other].map((path) => e.call<{ id: string }>("project.add", { path })));
    assert.equal(one.id, two.id);
    // Opened from Imported and asked for by the person in the same moment: it is one of theirs.
    m.claude("c2", m.repo("code/third"), "Tidy up", T0 + 2 * MIN);
    await e.call("imports.bring", { sources: ["claude", "codex"] });
    const [t, p] = await Promise.all([e.call<Thread>("imports.open", { key: "claude:c2" }), e.call<{ id: string }>("project.add", { path: join(m.home, "code", "third") })]);
    assert.equal(t.projectId, p.id);
    assert.equal(e.store.project(p.id).imported, undefined);
    assert.equal(e.store.projects.length, 3);
  } finally {
    e.restore();
  }
});

test("A database whose every row takes long to find lets the engine do other work between them, however few there are", async () => {
  const path = join(mac().home, "slow.db");
  const d = new DatabaseSync(path);
  d.exec("CREATE TABLE t (n INTEGER); INSERT INTO t VALUES (1), (2), (3), (4), (5)");
  d.close();
  let others = 0;
  let on = true;
  const beat = () => void (others++, on && setImmediate(beat));
  let rows = 0;
  await reading(path, (db) => {
    setImmediate(beat);
    // Some tens of milliseconds a row, as a table with no index to go by takes.
    return db.each("SELECT (WITH RECURSIVE c(x) AS (SELECT t.n UNION ALL SELECT x + 1 FROM c WHERE x < 400000) SELECT max(x) FROM c) AS x FROM t", [], () => void rows++);
  });
  const during = others;
  on = false;
  assert.equal(rows, 5);
  assert.ok(during >= 3, `the engine was let at other work ${during} times`);
});

test("A folder taken off Recents keeps the time it was, and comes back when that is taken away", async () => {
  const m = mac();
  const e = engine(m);
  try {
    const p = await e.call<{ id: string }>("project.add", { path: m.folder("app") });
    const from = Date.now();
    const off = await e.call<{ offRecents?: number }>("project.update", { id: p.id, offRecents: true });
    assert.ok(off.offRecents! >= from);
    assert.equal((await e.call<{ offRecents?: number }>("project.update", { id: p.id, offRecents: false })).offRecents, undefined);
  } finally {
    e.restore();
  }
});

test("A repository on GitHub whose copy is on this Mac names it, a project or not", async () => {
  const m = mac();
  const app = m.repo("Code/app");
  const lib = m.repo("Code/lib");
  m.git(app, "remote", "add", "origin", "git@github.com:Me/App.git");
  m.git(lib, "remote", "add", "origin", "https://github.com/me/lib");
  const bin = m.folder("bin");
  writeFileSync(join(bin, "gh"), `#!/bin/sh\ncase "$*" in *user/repos*) echo '[{"full_name":"me/app","private":false,"html_url":"u"},{"full_name":"me/lib","private":false,"html_url":"u"},{"full_name":"me/far","private":false,"html_url":"u"}]';; *) echo me;; esac\n`, { mode: 0o755 });
  m.env.PATH = `${bin}:/usr/bin:/bin`;
  // The usual places are looked for in the home folder this process has.
  const was = process.env.HOME;
  process.env.HOME = m.home;
  const e = engine(m);
  try {
    const p = await e.call<{ id: string }>("project.add", { path: app });
    const { repos } = await e.call<{ repos: { fullName: string; projectId?: string; path?: string }[] }>("github.repos");
    assert.deepEqual(repos.map((r) => [r.fullName, r.projectId, r.path]), [["me/app", p.id, app], ["me/lib", undefined, lib], ["me/far", undefined, undefined]]);
  } finally {
    process.env.HOME = was;
    e.restore();
  }
});

test("What Imported keeps is a file of its own, and one that doesn't read starts it empty", async () => {
  const m = full();
  const e = engine(m);
  await e.call("imports.bring", { sources: ["claude"] });
  e.restore();
  const file = join(m.home, ".liner-code", "imports.json");
  assert.equal((JSON.parse(readFileSync(file, "utf8")) as { rows: unknown[] }).rows.length, 1);
  writeFileSync(file, '{"v":1,"rows":[nu');
  const again = engine(m);
  assert.deepEqual(await again.call("imports.list"), { sources: [], sessions: [] });
  again.restore();
});
