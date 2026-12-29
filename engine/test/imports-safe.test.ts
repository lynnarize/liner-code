/*
  What must hold of Imported when things go wrong or come at once: a message is never lost to a clear, a crash between two saves
  leaves no session in no list, a folder can't pass for another by what it says of itself, one tool session is one session here, and
  agents, apps and add-ons hear nothing of what the person only looked at. Run with `node --test engine/test/imports-safe.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import type { ImportedSession, ImportSource, Item, Thread } from "../../contracts/src/index.ts";
import { plainLine } from "../../contracts/src/index.ts";
import { allPast, streamTranscript } from "../src/imports.ts";
import { plainId, readMax } from "../src/imports/shared.ts";
import { folderAt } from "../src/main-folder.ts";
import { searchSessions } from "../src/memory.ts";
import { Reporter } from "../src/headless/reporter.ts";
import { Outside } from "../src/outside-tools.ts";
import { panelCall } from "../src/panels.ts";
import { providers } from "../src/runtime.ts";
import { engine, mac, MIN, T0, until } from "./imports-rig.ts";

const none = () => false;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
type E = ReturnType<typeof engine>;
const bring = (e: E, ...sources: ImportSource[]) => e.call<{ count: number }>("imports.bring", { sources });
const open = (e: E, key: string) => e.call<Thread>("imports.open", { key });
const rows = async (e: E) => (await e.call<{ sessions: ImportedSession[] }>("imports.list")).sessions;
const send = (e: E, id: string, text = "Carry on") => e.call("thread.send", { id, text });
const asked = (e: E, id: string) => e.store.timeline(id).flatMap((x) => (x.kind === "user" ? [x.text] : []));
/** One session of Claude Code's in a folder, brought in and opened. */
async function opened(m = mac(), folder = "a") {
  m.claude("c1", m.folder(folder), folder === "a" ? "Hi" : `Look at the ${folder}`, T0);
  const e = engine(m);
  await bring(e, "claude");
  return { m, e, t: await open(e, "claude:c1") };
}

test("A message sent as Imported is cleared, or its source let go of, is never lost, whichever comes first", async () => {
  for (const [how, gap] of [["send", 0], ["send", 1], ["send", 10], ["clear", 0], ["clear", 1], ["clear", 5], ["bring", 0], ["bring", 3], ["side", 0]] as const) {
    const { e, t } = await opened();
    try {
      const to = how === "side" ? (await e.call<Thread>("thread.side", { id: t.id })).id : t.id;
      const letGo = () => (how === "bring" ? bring(e) : e.call("imports.clear"));
      let refused = false;
      const say = () => send(e, to).catch(() => void (refused = true));
      const first = how === "clear" ? letGo() : say();
      if (gap) await wait(gap);
      await Promise.all([first, how === "clear" ? say() : letGo()]);
      // Refused as the session was gone, the app still has the words in its box; anything else keeps the session and gives it the message.
      if (refused) continue;
      await until(() => asked(e, to).includes("Carry on") && e.store.thread(to).status === "done", `the message after ${how} ${gap}`);
      assert.equal(e.store.thread(t.id).imported, undefined, `${how} ${gap}`);
    } finally {
      e.restore();
    }
  }
});

test("A message that comes while a cleared session is being closed keeps it, and goes as that ends", async () => {
  const { e, t } = await opened();
  try {
    // Closing its tool takes a while, and the message comes in the middle of it.
    const idle = e.runtime.idle.bind(e.runtime);
    e.runtime.idle = async (...a) => (await wait(60), idle(...a));
    const clearing = e.call("imports.clear");
    await wait(25);
    await send(e, t.id);
    await clearing;
    await until(() => asked(e, t.id).includes("Carry on") && e.store.thread(t.id).status === "done", "the message");
    assert.equal(e.store.thread(t.id).imported, undefined);
  } finally {
    e.restore();
  }
});

test("Every way a message goes in carries a session on at once, before anything is waited for", async () => {
  const ways: [string, (e: E, t: Thread) => unknown][] = [
    ["thread.send", (e, t) => send(e, t.id)],
    ["a goal", (e, t) => send(e, t.id, "/goal all tests pass")],
    ["the queue", (e, t) => e.call("thread.queue", { id: t.id, queue: [{ id: "q", text: "later", at: 1 }] })],
    ["compacting", (e, t) => e.call("thread.compact", { id: t.id })],
    ["another part of Liner Code", (e, t) => void e.runtime.send(t.id, "go").catch(() => {})],
  ];
  for (const [name, go] of ways) {
    const { e, t } = await opened();
    try {
      const going = go(e, t);
      assert.equal(e.store.thread(t.id).imported, undefined, name);
      await going;
      await until(() => !e.runtime.isRunning(t.id), name);
    } finally {
      e.restore();
    }
  }
});

test("After a crash between the two saves, or with imports.json damaged, an opened session is in one list again and never twice", async () => {
  const at = (m: ReturnType<typeof mac>) => join(m.home, ".liner-code", "imports.json");
  // Carried on, and state.json still says it wasn't: what was sent makes it a session of the person's.
  {
    const { m, e, t } = await opened();
    e.store.flush();
    const old = readFileSync(join(m.home, ".liner-code", "state.json"), "utf8");
    e.store.carried(t.id);
    assert.deepEqual((JSON.parse(readFileSync(at(m), "utf8")) as { rows: unknown[] }).rows, []);
    e.store.flush();
    e.restore();
    writeFileSync(join(m.home, ".liner-code", "state.json"), old);
    const again = engine(m);
    assert.equal(again.store.thread(t.id).imported, undefined);
    await until(() => !again.store.projects[0].imported, "its folder is one of the person's");
    assert.equal((await bring(again, "claude")).count, 0);
    again.restore();
  }
  // Opened, and the list doesn't know, or doesn't read.
  for (const damage of [(s: string) => s.replace(/,"threadId":"[^"]+"/, ""), () => '{"v":1,', undefined]) {
    const { m, e, t } = await opened();
    e.store.flush();
    e.restore();
    if (damage) writeFileSync(at(m), damage(readFileSync(at(m), "utf8")));
    else rmSync(at(m));
    const again = engine(m);
    assert.deepEqual((await rows(again)).map((r) => [r.key, r.threadId]), [["claude:c1", t.id]]);
    assert.equal((await bring(again, "claude")).count, 1);
    assert.equal((await open(again, "claude:c1")).id, t.id);
    assert.equal(again.store.threads.length, 1);
    again.restore();
  }
  // Cleared, and the engine stopped before what was opened went: it goes now.
  {
    const { m, e } = await opened();
    e.store.flush();
    e.restore();
    writeFileSync(at(m), JSON.stringify({ v: 1, sources: [], rows: [], taken: [], rev: 3 }));
    const again = engine(m);
    await until(() => !again.store.threads.length && !again.store.projects.length, "the leftover to go");
    again.restore();
  }
});

test("A folder can't pass for another by a .git file somebody wrote, whatever links, dots or case it uses", async () => {
  const m = mac();
  const victim = m.repo("victim");
  const tree = join(m.home, "tree");
  m.git(victim, "worktree", "add", "-q", "-b", "side", tree);
  assert.deepEqual(await folderAt(tree), { path: victim, tree });
  const git = join(victim, ".git");
  const real = join(git, "worktrees", "tree");
  let n = 0;
  /** A folder whose .git file says `says`, with `make` laying out what it points at. */
  const evil = async (says: string, make?: (dir: string) => void) => {
    const dir = m.folder(`evil${n++}`);
    make?.(dir);
    writeFileSync(join(dir, ".git"), `gitdir: ${says}\n`);
    assert.deepEqual(await folderAt(dir), { path: dir }, says);
  };
  const forged = (dir: string, at: string, common = git) => {
    mkdirSync(join(dir, at), { recursive: true });
    writeFileSync(join(dir, at, "commondir"), common);
    writeFileSync(join(dir, at, "gitdir"), join(dir, ".git"));
  };
  await evil("g", (d) => forged(d, "g"));
  await evil("worktrees/x", (d) => forged(d, "worktrees/x"));
  await evil("a/.git/worktrees/x", (d) => forged(d, "a/.git/worktrees/x"));
  await evil("a/.git/worktrees/x", (d) => forged(d, "a/.git/worktrees/x", "../.."));
  // The repository's own list, which names another folder.
  await evil(real);
  await evil(join(git, "worktrees", "..", "worktrees", "tree"));
  await evil("g", (d) => symlinkSync(real, join(d, "g")));
  await evil("g", (d) => symlinkSync(git, join(d, "g")));
  await evil("g/worktrees/tree", (d) => symlinkSync(git, join(d, "g")));
  // A list of its own under a link named .git, and a way into the repository that isn't its list.
  await evil("g/worktrees/x", (d) => (forged(d, "own/worktrees/x"), symlinkSync(join(d, "own"), join(d, "g"))));
  await evil(`${git}/worktrees/../../../evil${n}/x`, (d) => forged(d, "x"));
  await evil(`${git}\ngitdir: ${real}`);
  // Case, on a disk that ignores it, is the same list and still names the other folder.
  if (existsSync(join(m.home, "VICTIM"))) await evil(join(m.home, "VICTIM", ".GIT", "WORKTREES", "TREE"));
  // Two of somebody's own folders: the one that names the victim's repository has no list there.
  await evil("../evil0/.git/worktrees/x");
  // And it is a project of its own, not the victim's.
  const e = engine(m);
  const [v, x] = [await e.call<{ id: string }>("project.add", { path: victim }), await e.call<{ id: string }>("project.add", { path: join(m.home, "evil0") })];
  assert.notEqual(v.id, x.id);
  e.restore();
});

test("While T3 Code's database can't be read, what it ran is still not its tool's too, over a restart as well", async () => {
  const m = mac();
  const a = m.folder("a");
  m.codex("x1", a, "Hi", T0);
  m.t3("th", a, "In T3 Code", T0, { driver: "codex", id: "x1" });
  const e = engine(m);
  await bring(e, "codex", "t3");
  m.quit();
  const lock = new DatabaseSync(m.t3Path);
  lock.exec("PRAGMA journal_mode = DELETE; BEGIN EXCLUSIVE");
  await bring(e, "codex", "t3");
  assert.deepEqual((await rows(e)).map((r) => r.key), ["t3:x1"]);
  e.restore();
  const again = engine(m);
  // Codex alone, with T3 Code still unreadable: nobody can say more than what was heard last.
  assert.equal((await bring(again, "codex")).count, 0);
  again.restore();
  lock.close();
});

test("A project that was a worktree before stays the one its sessions open in, with no second folder", async () => {
  const m = mac();
  const main = m.repo("main");
  const tree = join(m.home, "tree");
  m.git(main, "worktree", "add", "-q", "-b", "side", tree);
  m.claude("c1", tree, "Hi", T0);
  const e = engine(m);
  try {
    e.store.putProject({ id: "old", name: "tree", path: tree, git: true, createdAt: 1 });
    await bring(e, "claude");
    assert.equal((await rows(e))[0].path, tree);
    const t = await open(e, "claude:c1");
    assert.deepEqual([t.projectId, t.worktree, e.store.projects.length], ["old", undefined, 1]);
  } finally {
    e.restore();
  }
});

test("A worktree's row opens while the list is brought in step, whenever the two meet", async () => {
  for (const gap of [0, 5, 10, 15, 20, 30, 45, 70]) {
    const m = mac();
    const main = m.repo("main");
    m.git(main, "worktree", "add", "-q", "-b", "side", join(m.home, "tree"));
    m.claude("c1", join(m.home, "tree"), "Hi", T0);
    const e = engine(m);
    await bring(e, "claude");
    const going = open(e, "claude:c1");
    await wait(gap);
    await bring(e, "claude");
    const t = await going;
    assert.ok(e.store.projects.some((p) => p.id === t.projectId), `${gap} ms`);
    e.restore();
  }
});

test("A side chat with nothing said in it leaves the session in Imported, and a message in it carries the session on", async () => {
  const { e, t } = await opened();
  try {
    const side = await e.call<Thread>("thread.side", { id: t.id });
    await wait(20);
    assert.deepEqual([e.store.projects[0].imported, e.store.thread(t.id).imported?.source], [true, "claude"]);
    const going = send(e, side.id, "A question");
    assert.equal(e.store.thread(t.id).imported, undefined, "at once");
    await going;
    await until(() => e.store.thread(side.id).status === "done" && !e.store.projects[0].imported, "the answer");
    await e.call("imports.clear");
    assert.equal(e.store.threads.length, 2);
  } finally {
    e.restore();
  }
});

test("One opened and not carried on is read again where its tool has gone on, and one carried on is left as it is", async () => {
  const { m, e, t } = await opened();
  try {
    const f = join(m.home, ".claude", "projects", join(m.home, "a").replace(/[^a-zA-Z0-9]/g, "-"), "c1.jsonl");
    const later = (text: string, at: number) => appendFileSync(f, `${JSON.stringify({ type: "user", cwd: join(m.home, "a"), timestamp: new Date(at).toISOString(), message: { role: "user", content: text } })}\n`);
    later("Asked there since", T0 + 60 * MIN);
    await bring(e, "claude");
    assert.deepEqual(asked(e, t.id), ["Hi", "Asked there since"]);
    const now = e.store.thread(t.id);
    assert.deepEqual([now.turns, now.updatedAt, now.imported?.source], [2, T0 + 60 * MIN, "claude"]);
    assert.ok(e.events.some((x) => x.type === "timeline" && x.threadId === t.id), "the app hears of it");
    await send(e, t.id);
    await until(() => e.store.thread(t.id).turns === 3, "the turn");
    later("And once more there", T0 + 90 * MIN);
    await bring(e, "claude");
    assert.deepEqual(asked(e, t.id), ["Hi", "Asked there since", "Carry on"]);
  } finally {
    e.restore();
  }
});

test("A title is one clean line of a row's length, from every source", async () => {
  const m = mac();
  const a = m.folder("a");
  const bad = `\n\u001b[31mRed\u001b[0m \u202Eevil\u0007\u200B words\u001b]0;title\u0007 ${"y".repeat(40_000)}\nsecond`;
  m.claude("c1", a, "Hi", T0, { more: [{ type: "custom-title", customTitle: bad }] });
  m.claude("c2", a, bad, T0);
  m.codex("x1", a, bad, T0);
  m.open2("o1", a, "Hi", T0, { title: bad });
  m.hermes("h1", a, "Hi", T0, { title: bad });
  m.t3("t1", a, bad, T0, { driver: "codex", id: "x9" });
  const e = engine(m);
  try {
    await bring(e, "claude", "codex", "opencode", "hermes", "t3");
    const titles = (await rows(e)).map((r) => r.title);
    assert.equal(titles.length, 6);
    for (const t of titles) assert.match(t, /^Red evil words y+…$/);
    for (const t of titles) assert.ok([...t].length <= 70);
    assert.match((await open(e, "claude:c1")).title, /^Red evil words y+…$/);
    // One with nothing in it that can be seen still has a name.
    m.claude("c3", a, "\u202E\u200B", T0);
    assert.equal((await allPast(["claude"], m.env, [], none)).get("claude")!.every((r) => r.title !== ""), true);
  } finally {
    e.restore();
  }
  assert.equal(plainLine("a \u{1F468}\u200D\u{1F469} b"), "a \u{1F468}\u200D\u{1F469} b", "a joined emoji stays one");
});

test("Carry on and Imported meet in one session, whichever came first or both at once", async () => {
  for (const order of ["import first", "open first", "at once", "at once, opened first"]) {
    const m = mac();
    const a = m.folder("a");
    m.claude("c1", a, "Hi", T0);
    const e = engine(m);
    try {
      const p = await e.call<{ id: string }>("project.add", { path: a });
      await bring(e, "claude");
      const carry = () => e.call<Thread>("sessions.import", { projectId: p.id, tool: "claude", id: "c1" });
      const look = () => open(e, "claude:c1");
      const [x, y] = order === "at once" ? await Promise.all([carry(), look()]) : order === "at once, opened first" ? await Promise.all([look(), carry()]) : order === "import first" ? [await carry(), await look()] : [await look(), await carry()];
      assert.equal(x.id, y.id, order);
      assert.equal(e.store.threads.length, 1, order);
    } finally {
      e.restore();
    }
  }
});

test("Worktrees kept in the folder all your code is in hide only what Liner Code made there", async () => {
  const m = mac();
  const code = m.folder("Code");
  const app = m.repo("Code/app");
  const own = m.repo("Code/th_mine");
  m.git(app, "worktree", "add", "-q", "-b", "x", join(code, "th_abc123"));
  m.git(app, "worktree", "add", "-q", "-b", "y", join(code, "swarm-abc123-writer"));
  for (const [id, d] of [["c1", app], ["c2", own], ["c3", join(code, "th_abc123")], ["c4", join(code, "swarm-abc123-writer")]]) m.claude(id, d, id, T0);
  const e = engine(m);
  try {
    await e.call("settings.save", { worktreeRoot: code });
    assert.deepEqual(await e.call("imports.sources"), [{ source: "claude", count: 2 }]);
    assert.deepEqual((await e.call<{ path: string }[]>("projects.scan", { roots: [code] })).map((r) => r.path).sort(), [app, own].sort());
  } finally {
    e.restore();
  }
});

test("A database with a log and no index beside it can't be read, which isn't the same as empty", async () => {
  const m = mac();
  m.open2("o1", m.folder("a"), "Hi", T0);
  const [db, log] = [readFileSync(m.opencodePath), readFileSync(`${m.opencodePath}-wal`)];
  m.quit();
  writeFileSync(m.opencodePath, db);
  writeFileSync(`${m.opencodePath}-wal`, log);
  assert.ok(log.length && !existsSync(`${m.opencodePath}-shm`));
  assert.equal((await allPast(["opencode"], m.env, [], none)).get("opencode"), null);
  assert.ok(!existsSync(`${m.opencodePath}-shm`), "and nothing was made beside it");
});

test("A time that hasn't come is now, and doesn't move with every look", async () => {
  const m = mac();
  m.claude("c1", m.folder("a"), "Hi", Date.now() + 9e9);
  const e = engine(m);
  try {
    await bring(e, "claude");
    const [{ at }] = await rows(e);
    assert.ok(at <= Date.now());
    await wait(5);
    await bring(e, "claude");
    assert.equal((await rows(e))[0].at, at);
    await e.call("project.add", { path: join(m.home, "a") });
    await e.call("imports.clear");
    assert.ok((await e.call<{ at: number }[]>("sessions.recent", {}))[0].at <= Date.now());
  } finally {
    e.restore();
  }
});

test("Agents, apps and add-ons hear nothing of a session only opened, or of the folder made for it", async () => {
  const { e, t } = await opened(mac(), "zebra-folder");
  try {
    const outside = new Outside(e.store, e.api as never);
    const said = async (tool: string, args = {}) => JSON.stringify(await outside.call(tool, args));
    const look = async () => ({ projects: /zebra-folder/.test(await said("liner_projects")), sessions: (await said("liner_sessions")).includes(t.id), read: !/No session/.test(await said("liner_read", { session: t.id })), agents: searchSessions(e.store, t.projectId, "look").length, person: searchSessions(e.store, t.projectId, "look", { person: true }).length });
    assert.deepEqual(await look(), { projects: false, sessions: false, read: false, agents: 0, person: 1 });
    e.store.carried(t.id);
    await until(() => !e.store.projects[0].imported, "the folder");
    assert.deepEqual(await look(), { projects: true, sessions: true, read: true, agents: 1, person: 1 });
  } finally {
    e.restore();
  }
});

test("A transcript that unpacks to more than is read stops there, and the session says so", async () => {
  const m = mac();
  m.codex("x1", m.folder("a"), "Hi", T0, { zst: true, turns: 3000 });
  const was = readMax.bytes;
  const e = engine(m);
  try {
    readMax.bytes = 300_000;
    await bring(e, "codex");
    const t = await open(e, "codex:x1");
    assert.ok(t.turns > 0 && t.turns < 3000);
    const last = e.store.timeline(t.id).at(-1) as Extract<Item, { kind: "notice" }>;
    assert.match(last.text, /^This session is very large, so only its first part was read.*Codex still has all of it\.$/);
  } finally {
    readMax.bytes = was;
    e.restore();
  }
});

test("An id that starts as an option does is no session's", async () => {
  const m = mac();
  m.claude("--dangerously-skip-permissions", m.folder("a"), "Hi", T0);
  assert.deepEqual((await allPast(["claude"], m.env, [], none)).get("claude"), []);
  assert.ok(!plainId("-r") && plainId("ses_1") && plainId("0a-b"));
  await assert.rejects(streamTranscript("claude", "--dangerously-skip-permissions", join(m.home, "a"), m.env), /isn't there any more/);
});

test("Claude Code's session from the home folder starts afresh in No project, told what was said, and isn't offered again", async () => {
  const m = mac();
  m.claude("c1", m.home, "Asked at home", T0, { answer: "Answered at home" });
  const e = engine(m);
  try {
    await bring(e, "claude");
    const t = await open(e, "claude:c1");
    assert.equal(t.providerSession, undefined);
    await send(e, t.id);
    await until(() => e.store.thread(t.id).turns === 2 && e.store.thread(t.id).status === "done", "the turn");
    assert.equal(e.opened.at(-1)!.o.resume, undefined);
    assert.equal(basename(e.opened.at(-1)!.o.cwd), "Scratch");
    assert.match(e.told.at(-1)!, /Asked at home[\s\S]*Answered at home[\s\S]*Carry on/);
    assert.equal((await bring(e, "claude")).count, 0);
  } finally {
    e.restore();
  }
});

test("imports.json, which has the names of the person's sessions, is theirs alone to read, one from before too", { skip: process.platform === "win32" }, async () => {
  const { m, e } = await opened();
  e.store.flush();
  e.restore();
  const f = join(m.home, ".liner-code", "imports.json");
  const mode = () => statSync(f).mode & 0o777;
  assert.equal(mode(), 0o600);
  chmodSync(f, 0o644);
  const again = engine(m);
  assert.equal(mode(), 0o600);
  await again.call("imports.clear");
  assert.equal(mode(), 0o600);
  again.restore();
});

/** A made-up Mac whose engine opened a session, was sent to, and died, with the milliseconds between. */
async function died(openToSend: number, sendToKill: number) {
  const m = mac();
  m.claude("c1", m.folder("a"), "Hi", T0);
  writeFileSync(join(m.home, "env.json"), JSON.stringify(m.env));
  const c = spawn(process.execPath, [fileURLToPath(new URL("./imports-child.ts", import.meta.url)), m.home, String(openToSend), String(sendToKill)], { stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  c.stderr.on("data", (d) => (err += d));
  const signal = await new Promise((r) => c.once("exit", (_code, s) => r(s)));
  assert.equal(signal, "SIGKILL", err);
  return m;
}
/** The one session there is, the person's, with what they said in it once the engine had it. */
const theirs = async (e: E, said: boolean, what: string) => {
  assert.equal(e.store.threads.length, 1, what);
  const [t] = e.store.threads;
  assert.equal(t.imported, undefined, what);
  if (said) assert.ok(asked(e, t.id).includes("Said here"), what);
  assert.equal((await bring(e, "claude")).count, 0, `${what}: not offered a second time`);
  await e.call("imports.clear");
  assert.equal(e.store.threads.length, 1, `${what}: a clear leaves it`);
};
const MOMENTS = [[0, 0], [0, 20], [0, 60], [40, 0], [40, 40], [90, 0], [90, 30], [150, 10]] as const;

test("Whenever the engine dies after a session was opened and sent to, the session is there on the next start", async () => {
  await Promise.all(MOMENTS.map(async ([a, b]) => {
    const m = await died(a, b);
    const e = engine(m);
    await theirs(e, b >= 20, `open to send ${a} ms, send to kill ${b} ms`);
    e.restore();
  }));
});

test("The same with imports.json gone or damaged too, and with a state.json from before the message", async () => {
  const f = (m: ReturnType<typeof mac>, name: string) => join(m.home, ".liner-code", name);
  await Promise.all(MOMENTS.filter(([, b]) => b >= 20).flatMap(([a, b]) => ["", "null", undefined].map(async (damage) => {
    const m = await died(a, b);
    if (damage === undefined) rmSync(f(m, "imports.json"));
    else writeFileSync(f(m, "imports.json"), damage);
    const e = engine(m);
    await theirs(e, true, `${a}, ${b}, ${damage}`);
    e.restore();
  })));
  // state.json as it was when the session was only opened, with the row still there, or with nothing else left at all.
  for (const keep of [true, false]) {
    const { m, e, t } = await opened();
    e.store.flush();
    const [state, rows] = [readFileSync(f(m, "state.json"), "utf8"), readFileSync(f(m, "imports.json"), "utf8")];
    await send(e, t.id, "Said here");
    await until(() => e.store.thread(t.id).turns === 2 && e.store.thread(t.id).status === "done", "the turn");
    e.store.flush();
    e.restore();
    writeFileSync(f(m, "state.json"), state);
    writeFileSync(f(m, "imports.json"), keep ? rows : "");
    const again = engine(m);
    assert.equal(again.store.thread(t.id).turns, 2);
    await theirs(again, true, `an older state.json, ${keep ? "with" : "without"} its row`);
    again.restore();
  }
});

test("A clear never deletes a session with the person's words in it, whatever its marks say", async () => {
  const { e, t } = await opened();
  try {
    e.store.putItem(t.id, { kind: "user", id: "it_mine", turn: 1, at: 1, text: "Mine" });
    assert.equal(e.store.thread(t.id).imported?.source, "claude", "nothing took the mark off");
    await e.call("imports.clear");
    assert.ok(asked(e, t.id).includes("Mine"));
    assert.equal(e.store.thread(t.id).imported, undefined);
  } finally {
    e.restore();
  }
});

test("A tool opened ahead is closed where its session was gone on with elsewhere, so the answer knows the later turn", async () => {
  const { m, e, t } = await opened();
  const was = providers.claude;
  let closed = 0;
  providers.claude = { ...was, warms: () => true, open: (o) => ({ ...was.open(o), warm: async () => {}, close: () => void closed++ }) };
  try {
    await e.call("thread.warm", { id: t.id });
    await until(() => e.opened.length === 1, "the tool opened ahead");
    appendFileSync(join(m.home, ".claude", "projects", join(m.home, "a").replace(/[^a-zA-Z0-9]/g, "-"), "c1.jsonl"), `${JSON.stringify({ type: "user", timestamp: new Date(T0 + 60 * MIN).toISOString(), message: { role: "user", content: "Later" } })}\n`);
    await bring(e, "claude");
    assert.deepEqual([asked(e, t.id), closed], [["Hi", "Later"], 1]);
    await send(e, t.id);
    await until(() => e.store.thread(t.id).turns === 3 && e.store.thread(t.id).status === "done", "the turn");
    assert.equal(e.opened.length, 2, "opened again, after the later turn");
  } finally {
    e.restore();
  }
});

test("A worktree of a repository whose git folder is somewhere else is its own folder, not the one that holds only git's files", async () => {
  const m = mac();
  const [kept, app] = [m.folder("kept"), m.folder("app")];
  m.git(app, "init", "-q", "-b", "main", `--separate-git-dir=${join(kept, ".git")}`);
  writeFileSync(join(app, "a.txt"), "a");
  m.git(app, "add", "-A");
  m.git(app, "commit", "-q", "-m", "one");
  const tree = join(m.home, "tree");
  m.git(app, "worktree", "add", "-q", "-b", "side", tree);
  assert.deepEqual(await folderAt(tree), { path: tree });
  // The same said by the repository's settings, with other things beside its git folder.
  writeFileSync(join(kept, "notes.txt"), "n");
  m.git(app, "config", "core.worktree", app);
  assert.deepEqual(await folderAt(tree), { path: tree });
  assert.deepEqual(await folderAt(app), { path: app });
});

test("The side chat of a session only opened is as unheard of as the session: agents, apps, add-ons and the Mac a computer reports to", async () => {
  const { m, e, t } = await opened(mac(), "zebra-folder");
  try {
    const side = await e.call<Thread>("thread.side", { id: t.id });
    const outside = new Outside(e.store, e.api as never);
    const reporter = new Reporter({ store: e.store, home: m.home, door: {} as never, call: async () => {}, facts: async () => ({}) as never, onConfig: async () => {}, onForget: async () => {}, onUnpaired: () => {} } as never);
    const look = async () => {
      const sent = reporter.outbox.length;
      for (const id of [t.id, side.id]) reporter.take({ type: "thread", thread: e.store.thread(id) }), reporter.take({ type: "item", threadId: id, item: e.store.timeline(id)[0] });
      const listed = (await panelCall({ threads: () => e.store.threads, projectName: () => "", timeline: (id: string) => e.store.timeline(id) } as never, { access: { sessions: "all" } } as never, "sessions.list" as never, {})) as { id: string }[];
      return { agents: searchSessions(e.store, t.projectId, "look").length, read: !/No session/.test(JSON.stringify(await outside.call("liner_read", { session: side.id }))), addons: listed.length, mac: reporter.outbox.length - sent };
    };
    assert.deepEqual(await look(), { agents: 0, read: false, addons: 0, mac: 0 });
    e.store.carried(t.id);
    assert.deepEqual(await look(), { agents: 2, read: true, addons: 2, mac: 4 });
  } finally {
    e.restore();
  }
});

test("A row of another shape in imports.json is no row, and the rest of the file still counts", async () => {
  const m = mac();
  const dir = join(m.home, ".liner-code");
  mkdirSync(dir, { recursive: true });
  const good = { key: "claude:ok", source: "claude", tool: "claude", id: "ok", title: "Kept", at: 1, path: m.folder("a") };
  const odd = [null, 5, [], { ...good, key: "claude:a", id: "a", tool: undefined }, { ...good, key: "claude:b", id: "b", path: 5 }, { ...good, key: "claude:c", id: "c", tree: "no" }, { ...good, key: "claude:d", id: "d", tree: {} }, { ...good, key: "claude:e", id: "e", title: {} }, { ...good, key: "claude:f", id: "f", at: "1" }, { ...good, key: "claude:g", id: "../g" }, { ...good, key: "claude:h", id: "i" }, { ...good, key: "claude:j", id: "j", path: "not/whole" }, { ...good, key: "nope:k", id: "k", source: "nope" }];
  writeFileSync(join(dir, "imports.json"), JSON.stringify({ v: 1, sources: ["claude"], rows: [...odd, { ...good, threadId: "../../state" }], taken: 5, rev: 1 }));
  const e = engine(m);
  try {
    assert.deepEqual(await rows(e), [good]);
    await assert.rejects(open(e, "claude:ok"), /isn't there any more/);
    assert.ok(existsSync(m.folder("a")));
  } finally {
    e.restore();
  }
});

test("A session that lets go of its tool's conversation puts nothing on disk by itself: what changes with it is saved with it", async () => {
  const e = engine(mac());
  try {
    const read = (file: string) => (existsSync(join(e.store.home, file)) ? JSON.parse(readFileSync(join(e.store.home, file), "utf8")) : {});
    const titles = () => (read("state.json").threads as Thread[]).map((t) => t.title).sort();
    const base = { projectId: "p", agent: "claude", title: "One", status: "idle", turns: 1, createdAt: 1, updatedAt: 1 };
    for (const id of ["a", "b"]) e.store.putThread({ ...base, id, providerSession: `claude:s-${id}` } as never);
    e.store.flush();
    // Two sessions change as one, as when a design with two moves: neither is on disk before the save that has both.
    const at = Date.now();
    e.store.patchThread("a", { providerSession: undefined, title: "Moved" });
    await wait(5);
    if (Date.now() - at < 100) {
      assert.deepEqual(titles(), ["One", "One"], "half of the change was saved");
      assert.ok(!read("imports.json").taken?.includes("claude:s-a"), "the list says more than state.json does");
    }
    e.store.patchThread("b", { providerSession: undefined, title: "Moved" });
    e.store.flush();
    await wait(5);
    assert.deepEqual(titles(), ["Moved", "Moved"]);
    assert.deepEqual(read("imports.json").taken.sort(), ["claude:s-a", "claude:s-b"], "what they let go of is remembered");
  } finally {
    e.restore();
  }
});
