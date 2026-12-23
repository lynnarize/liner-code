/*
  Bots in the store: their records and tasks are saved and told to the app, a state.json from before bots loads as it was, a
  bot's chat is held at Read only and never put away, and a bot's memory is a short list of lines kept in Liner Code's own
  folder, each change shown and taken back. Run with `node --test engine/test/bots-store.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bot, BotTask, EngineEvent, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { Store } from "../src/store.ts";
import { addBotLine, BOT_MEMORY_MAX, botDir, botHome, botMemory, forgetBotLine, undoBotChange } from "../src/bot-memory.ts";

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
