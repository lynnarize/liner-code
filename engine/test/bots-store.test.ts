/*
  Bots in the store: their records and tasks are saved and told to the app, a state.json from before bots loads as it was, a
  bot's chat is held at Read only and never put away, and a bot's memory is a short list of lines kept in Liner Code's own
  folder, each change shown and taken back. Run with `node --test engine/test/bots-store.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, BotRoutine, BotTask, BotWait, EngineEvent, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { BOTS_BESIDE, Store, TASKS_KEPT, WAITS_KEPT } from "../src/store.ts";
import { addBotLine, BOT_MEMORY_MAX, botDir, botHome, botMemory, forgetBotLine, undoBotChange } from "../src/bot-memory.ts";
import { boot, fake, makeBot, tick, until, type Engine } from "./bots-stand-in.ts";

const home = () => mkdtempSync(join(tmpdir(), "lc-bots-store-"));
const bot = (extra: Partial<Bot> = {}): Bot => ({ id: "b1", name: "Keel", face: { shape: "round", tint: "teal" }, job: "Watch the tests.", version: 1, agent: "@claude:claude-opus-5-5", limit: "shows", projectId: "pb", threadId: "tb", createdAt: 1, updatedAt: 1, ...extra });
const task = (extra: Partial<BotTask> = {}): BotTask => ({ id: "k1", botId: "b1", key: "fix-login", title: "Fix login", brief: "Fix it.", projectId: "p1", state: "line", createdAt: 1, ...extra });
const thread = (extra: Partial<Thread> = {}): Thread => ({ id: "t", projectId: "p", title: "t", agent: "@claude:claude-opus-5-5", status: "idle", access: "auto", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...extra });

test("A state.json from before bots loads with no bots and no tasks, and its sessions and settings as they were", () => {
  const h = home();
  writeFileSync(join(h, "state.json"), JSON.stringify({ projects: [{ id: "p", name: "Tides", path: h, git: false, createdAt: 1 }], threads: [thread({ access: "ask" })], agents: [], settings: { onboarded: true, pairVersion: 1, accessVersion: 2, settleVersion: 2, notify: false }, groups: [] }));
  const s = new Store(h);
  assert.deepEqual(s.bots, []);
  assert.deepEqual(s.botTasks, []);
  assert.equal(s.thread("t").access, "ask");
  assert.equal(s.settings.notify, false);
  assert.equal(s.projects[0].name, "Tides");
});

test("A bot and its tasks are saved, told to the app, and there after a restart; removing them tells the app too", () => {
  const h = home();
  const s = new Store(h);
  const seen: EngineEvent[] = [];
  s.on((e) => void seen.push(e));
  s.putBot(bot());
  s.putTask(task());
  s.putBot(bot({ name: "Keel 2" }));
  assert.equal(s.bot("b1").name, "Keel 2");
  assert.throws(() => s.bot("nope"), /No bot nope/);
  assert.deepEqual(seen.map((e) => e.type), ["bot", "bot.task", "bot"]);
  s.flush();
  const again = new Store(h);
  assert.equal(again.bots.length, 1);
  assert.equal(again.bot("b1").name, "Keel 2");
  assert.equal(again.botTasks[0].title, "Fix login");
  again.removeTask("k1");
  again.removeBot("b1");
  assert.deepEqual(again.bots, []);
  assert.deepEqual(again.botTasks, []);
  again.flush();
  assert.deepEqual(new Store(h).bots, []);
});

// It was never pinned either, before a bot's pin became its chat's (the Bots list's pinned faces); a group chat's and a seat's still go.
test("A bot's chat is held at Read only and is never archived, settled, snoozed or grouped, whatever is put, and keeps only its pin", () => {
  const s = new Store(home());
  const t = s.putThread(thread({ bot: "b1", access: "full", archived: true, archivedAt: 5, done: true, snoozedUntil: 9, pinned: true, group: "g", wake: { kind: "reply", pr: 1 } }));
  assert.equal(t.access, "read");
  for (const k of ["archived", "archivedAt", "done", "snoozedUntil", "group", "wake"] as const) assert.equal(t[k], undefined, k);
  assert.equal(t.pinned, true);
  assert.equal(s.putThread(thread({ id: "r", bot: "b1", room: "g1", pinned: true })).pinned, undefined, "a group chat");
  assert.equal(s.putThread(thread({ id: "e", bot: "b1", seat: "g1", pinned: true })).pinned, undefined, "a seat");
  s.patchThread("t", { archived: true, access: "auto" });
  assert.equal(s.thread("t").archived, undefined);
  assert.equal(s.thread("t").archivedAt, undefined);
  assert.equal(s.thread("t").access, "read");
  // Unread stays: the chat says it has news like any session.
  s.patchThread("t", { unread: true });
  assert.equal(s.thread("t").unread, true);
});

test("The work of a bot that only reads is held at Read only; the work of one that shows you first keeps its level and can be put away", () => {
  const s = new Store(home());
  assert.equal(s.putThread(thread({ id: "r", work: { botId: "b1", taskId: "k1", reads: true }, access: "auto" })).access, "read");
  const w = s.putThread(thread({ id: "w", work: { botId: "b1", taskId: "k2" }, access: "auto", archived: true }));
  assert.equal(w.access, "auto");
  assert.equal(w.archived, true);
});

test("A bot's memory keeps one line once, 300 characters at most, refuses keys and passwords, and is written in Liner Code's folder", () => {
  const h = home();
  assert.deepEqual(botMemory(h, "b1"), { lines: [], changes: [] });
  const a = addBotLine(h, "b1", { text: "  The person  likes short answers. ", by: "you" }, "bot");
  assert.equal(a.added, true);
  assert.equal(a.line?.text, "The person likes short answers.");
  assert.equal(a.change?.op, "add");
  assert.equal(addBotLine(h, "b1", { text: "the person likes SHORT answers.", by: "work" }, "bot").added, false, "the same words once");
  assert.throws(() => addBotLine(h, "b1", { text: "x".repeat(301), by: "you" }, "bot"), /too long/);
  assert.throws(() => addBotLine(h, "b1", { text: "   ", by: "you" }, "bot"), /one sentence/);
  assert.throws(() => addBotLine(h, "b1", { text: "The password is hunter2", by: "you" }, "bot"), /key or a password/);
  assert.throws(() => addBotLine(h, "b1", { text: "Use key AKIAQ3X7R2M9TZK4WPLD for deploys", by: "you" }, "bot"), /key or a password/);
  // Words about tokens that hold none are a fact.
  assert.equal(addBotLine(h, "b1", { text: "The login token is valid for an hour", by: "work", from: "Read login" }, "bot").added, true);
  const file = join(botDir(h, "b1"), "memory.json");
  assert.ok(existsSync(file));
  assert.ok(!existsSync(`${file}.tmp`), "written whole, by a rename");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).lines.length, 2);
  assert.equal(botHome(h, "b1"), join(botDir(h, "b1"), "home"));
  assert.equal(botMemory(h, "b1").lines[1].from, "Read login");
});

test("A full memory refuses the next line in words and drops nothing", () => {
  const h = home();
  for (let i = 0; i < BOT_MEMORY_MAX; i++) addBotLine(h, "b1", { text: `Fact number ${i}.`, by: "you" }, "you");
  assert.throws(() => addBotLine(h, "b1", { text: "One more fact.", by: "you" }, "bot"), /full \(60 lines\)\. Forget one first/);
  const m = botMemory(h, "b1");
  assert.equal(m.lines.length, BOT_MEMORY_MAX);
  assert.equal(m.lines[0].text, "Fact number 0.");
});

test("Forgetting a line and adding one can each be taken back once, and a forgotten line comes back in its place", () => {
  const h = home();
  const one = addBotLine(h, "b1", { text: "First.", by: "you" }, "you");
  addBotLine(h, "b1", { text: "Second.", by: "you" }, "you");
  const gone = forgetBotLine(h, "b1", one.line!.id, "bot");
  assert.deepEqual(botMemory(h, "b1").lines.map((l) => l.text), ["Second."]);
  assert.throws(() => forgetBotLine(h, "b1", "nope", "you"), /no such line/);
  const back = undoBotChange(h, "b1", gone.id);
  assert.deepEqual(back.lines.map((l) => l.text), ["First.", "Second."]);
  assert.equal(back.changes.find((c) => c.id === gone.id)?.undone, true);
  // Twice is once.
  assert.deepEqual(undoBotChange(h, "b1", gone.id).lines.map((l) => l.text), ["First.", "Second."]);
  const added = addBotLine(h, "b1", { text: "Third.", by: "work" }, "bot");
  undoBotChange(h, "b1", added.change!.id);
  assert.deepEqual(botMemory(h, "b1").lines.map((l) => l.text), ["First.", "Second."]);
  assert.throws(() => undoBotChange(h, "b1", "nope"), /too old/);
});

/** state.json and its copy as a version from before bots leaves them: it saves only the parts it knows, and its second save is over the copy too. */
const savedByOlder = (e: Engine) => {
  const s = JSON.parse(readFileSync(join(e.home, "state.json"), "utf8"));
  const old = JSON.stringify(Object.fromEntries(["projects", "threads", "agents", "settings", "groups"].map((k) => [k, s[k]])));
  for (const f of ["state.json", "state.json.bak"]) writeFileSync(join(e.home, f), old);
};
/** A bot with something said, a line remembered and a routine, saved, and its engine stopped. */
const lived = async () => {
  const e = boot();
  const b = await makeBot(e, { job: "Look after the release." });
  await e.call("thread.send", { id: b.threadId, text: "We ship on Fridays" });
  await until(() => !e.runtime.isRunning(b.threadId) && e.store.thread(b.threadId).turns === 1, "it answered");
  await e.bots.call(b.threadId, "bot_remember", { fact: "Ships on Fridays." });
  const routine = await e.call<BotRoutine>("bots.addRoutine", { botId: b.id, title: "Morning note", what: "Write a note.", when: { kind: "daily", at: "07:00" } });
  await e.runtime.shutdown().catch(() => {});
  e.store.flush();
  return { e, b, routine };
};

test("A home opened once by a version from before bots gives its bots, their chats and their routines back", async () => {
  const f = fake();
  try {
    const { e, b, routine } = await lived();
    savedByOlder(e);
    const n = boot(e.home);
    n.bots.start();
    assert.deepEqual(n.store.bots.map((x) => [x.name, x.job]), [["Keel", "Look after the release."]]);
    assert.deepEqual(n.store.botRoutines.map((x) => x.id), [routine.id]);
    assert.ok(n.store.timeline(b.threadId).some((x) => x.kind === "user" && x.text === "We ship on Fridays"));
    assert.ok(existsSync(n.store.logFile(b.threadId)));
    assert.deepEqual(botMemory(e.home, b.id).lines.map((l) => l.text), ["Ships on Fridays."]);
    assert.equal(JSON.parse(readFileSync(join(e.home, "state.json"), "utf8")).bots.length, 1, "written down at once");
    // A bot whose home the person deleted in the older version stays gone, and what was its own with it.
    n.store.flush();
    savedByOlder(n);
    const s = JSON.parse(readFileSync(join(e.home, "state.json"), "utf8"));
    writeFileSync(join(e.home, "state.json"), JSON.stringify({ ...s, projects: s.projects.filter((p: { id: string }) => p.id !== b.projectId) }));
    const again = new Store(e.home);
    assert.deepEqual([again.bots, again.botRoutines], [[], []]);
  } finally {
    f.restore();
  }
});

test("With no copy of its bots to read, a home an older version saved keeps their chats, however often it is started", async () => {
  const f = fake();
  try {
    const { e, b } = await lived();
    savedByOlder(e);
    rmSync(join(e.home, BOTS_BESIDE), { force: true });
    for (let i = 0; i < 2; i++) {
      const n = boot(e.home);
      n.bots.start();
      assert.equal(n.store.bots.length, 0);
      assert.ok(existsSync(n.store.logFile(b.threadId)), "what was said is still on disk");
      assert.ok(n.store.threads.some((t) => t.id === b.threadId));
      n.store.flush();
    }
    // A home a crash left with no bot, in a state that has its bots, still goes.
    const n = boot(e.home);
    n.store.putProject({ id: "pr_left", name: "Left", path: join(e.home, "bots", "x", "home"), git: false, kind: "bot", createdAt: 1 });
    n.bots.start();
    assert.ok(!n.store.projects.some((p) => p.id === "pr_left"));
  } finally {
    f.restore();
  }
});

test("A home with no bots gets no copy of them, and the copy follows every save that changes a bot", () => {
  const h = home();
  const s = new Store(h);
  s.putThread(thread());
  s.flush();
  assert.ok(!existsSync(join(h, BOTS_BESIDE)));
  s.putBot(bot());
  s.flush();
  const names = () => JSON.parse(readFileSync(join(h, BOTS_BESIDE), "utf8")).bots.map((b: Bot) => b.name);
  assert.deepEqual(names(), ["Keel"]);
  s.putBot(bot({ name: "Pilot" }));
  s.flush();
  assert.deepEqual(names(), ["Pilot"]);
  s.removeBot("b1");
  s.flush();
  assert.deepEqual(names(), []);
});

test("A save that failed is tried again by itself, and the person hears of it only when it goes on failing", async () => {
  const h = home();
  const s = new Store(h);
  const told: string[] = [];
  s.on((e) => void (e.type === "notify" && told.push(e.title)));
  // Nothing can be written while a folder stands where the new file is written first.
  mkdirSync(join(h, "state.json.tmp"));
  s.putBot(bot());
  await tick(300);
  assert.ok(!existsSync(join(h, "state.json")));
  // Whoever waits for a save still hears that it failed.
  assert.throws(() => s.flush());
  assert.deepEqual(told, []);
  assert.throws(() => s.flush());
  assert.deepEqual(told, ["Liner Code can't save right now"]);
  rmSync(join(h, "state.json.tmp"), { recursive: true });
  // Its next try is eight seconds after the third that failed: put forward here, with no other change.
  (s as unknown as { saveByItself(): void }).saveByItself();
  assert.deepEqual(JSON.parse(readFileSync(join(h, "state.json"), "utf8")).bots.map((b: Bot) => b.id), ["b1"]);

  // And with nobody near it: one failure, then room again.
  const h2 = home();
  const one = new Store(h2);
  mkdirSync(join(h2, "state.json.tmp"));
  one.putBot(bot());
  await tick(300);
  rmSync(join(h2, "state.json.tmp"), { recursive: true });
  await until(() => existsSync(join(h2, "state.json")), "the change on disk with no other change");
  assert.equal(new Store(h2).bots.length, 1);
});

test("Old ended waits and work are let go, and open ones never are", () => {
  const s = new Store(home());
  const now = Date.now();
  const wait = (id: string, extra: Partial<BotWait> = {}): BotWait => ({ id, botId: "b1", for: "the build ends", request: "Look at it.", command: "true", state: "expired", until: 1, createdAt: 1, ...extra });
  for (let i = 0; i < 5; i++) s.putWait(wait(`open${i}`, { state: "waiting", until: now + 1e9 }));
  s.putWait(wait("just", { state: "woken", wokenAt: now }));
  s.putWait(wait("due", { state: "woken", wokenAt: 1 }));
  s.putRun({ id: "r1", botId: "b1", waitId: "due", dueAt: 1, state: "due" });
  for (let i = 0; i < 1000; i++) s.putWait(wait(`w${i}`));
  const ids = s.botWaits.map((w) => w.id);
  assert.equal(ids.length, WAITS_KEPT);
  assert.deepEqual(ids.slice(0, 7), ["open0", "open1", "open2", "open3", "open4", "just", "due"], "nor one of the last hour, or one whose wake is still to come");
  assert.equal(ids.at(-1), "w999");

  const long = "Do it well. ".repeat(100);
  s.putThread(thread({ id: "here", work: { botId: "b1", taskId: "there" } }));
  s.putTask(task({ id: "line", key: "line", brief: long }));
  s.putTask(task({ id: "there", key: "there", state: "done", threadId: "here", brief: long }));
  s.putPlan({ id: "pl", botId: "b1", projectId: "p1", rows: [], state: "started", at: 1, updatedAt: 1 });
  s.putTask(task({ id: "row", key: "row", state: "failed", threadId: "gone", planId: "pl", planIn: "b1", brief: long }));
  for (let i = 0; i < 1000; i++) s.putTask(task({ id: `k${i}`, key: `k${i}`, state: "done", threadId: "gone" }));
  assert.equal(s.botTasks.filter((t) => t.id.startsWith("k")).length, TASKS_KEPT);
  assert.equal(s.botTasks.at(-1)!.id, "k999");
  const of = (id: string) => s.botTasks.find((t) => t.id === id);
  assert.equal(of("line")?.brief, long, "what waits in line is whole");
  assert.equal(of("row")?.brief, long, "and so is what a plan's Try again would give again");
  assert.equal(of("there")?.threadId, "here", "work whose session is there keeps its record, for its Land");
  assert.ok(of("there")!.brief.length < 310);
});

test("The engine starts with its bots back, their chats at Read only again, even where nothing can be saved yet, and they are written down once it can", async () => {
  const f = fake();
  try {
    const { e, b } = await lived();
    savedByOlder(e);
    // There the bot's chat was a session like any, and was given Full access.
    const old = JSON.parse(readFileSync(join(e.home, "state.json"), "utf8"));
    writeFileSync(join(e.home, "state.json"), JSON.stringify({ ...old, threads: old.threads.map((t: Thread) => ({ ...t, access: "full" })) }));
    // As with a full disk: a folder stands where the new state is written first.
    mkdirSync(join(e.home, "state.json.tmp"));
    const s = new Store(e.home);
    assert.deepEqual(s.bots.map((x) => x.id), [b.id]);
    assert.equal(s.thread(b.threadId).access, "read");
    rmSync(join(e.home, "state.json.tmp"), { recursive: true });
    await until(() => (JSON.parse(readFileSync(join(e.home, "state.json"), "utf8")).bots ?? []).length === 1, "its bots in state.json by itself");
  } finally {
    f.restore();
  }
});
