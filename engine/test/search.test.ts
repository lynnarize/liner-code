/*
  ⌘K's search over everything (engine/src/search.ts, ui/src/app/search-rules.ts): what is said in sessions and in bots' chats, files by
  name, what it leaves out, and that a long history is read once. Run with `node --test engine/test/search.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Item, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { pathScore, Search, snippetOf, wordsOf } from "../src/search.ts";
import { Store } from "../src/store.ts";

const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-search-${name}-`)));
function setup() {
  const store = new Store(temp("home"));
  const dir = temp("project");
  store.putProject({ id: "p", name: "foreshore", path: dir, git: false, createdAt: 1 });
  const thread = (id: string, more: Partial<Thread> = {}) => store.putThread({ id, projectId: "p", title: `Session ${id}`, agent: "demo", status: "idle", access: "auto", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });
  let n = 0;
  const say = (threadId: string, text: string, more: Record<string, unknown> = {}) => store.putItem(threadId, { kind: "user", id: `it${++n}`, turn: 1, at: 1000 + n, text, ...more } as Item);
  const write = (path: string, text = "x") => (mkdirSync(join(dir, path, ".."), { recursive: true }), writeFileSync(join(dir, path), text));
  return { store, dir, thread, say, write, search: new Search(store, { answerMs: 20_000 }) };
}
const ids = (r: { hits: { threadId: string }[] }) => r.hits.map((h) => h.threadId);

test("Messages are found in sessions and in a bot's chat, one a session, the words together before the words apart, then the newest", async () => {
  const s = setup();
  s.thread("a");
  s.thread("b");
  s.thread("chat", { bot: "bot_pilot" });
  s.say("a", "The view of the week is slow");
  s.say("b", "Add a week view to the tables");
  s.say("b", "Nothing here");
  s.say("chat", "Get 0.5 ready to ship: a week view and a faster chart");
  s.say("chat", "Is the **week view** done?", { kind: "text" });
  const r = await s.search.messages("week view");
  assert.deepEqual(ids(r), ["chat", "b", "a"]);
  assert.equal(r.hits[0].botId, "bot_pilot", "a hit in a bot's chat doesn't say whose it is, so a press can't open the bot");
  assert.equal(r.hits[0].snippet, "Is the week view done?", "the newest message of the chat isn't the one shown, or its markdown is");
  assert.equal(r.hits[0].who, "agent");
  assert.equal(r.hits[0].itemId, "it5", "the hit doesn't say which message it is, so the app can't go to it");
  assert.equal(r.more, undefined);
  // Each word must be in it: a message with one of the two is no answer.
  assert.deepEqual(ids(await s.search.messages("week tables")), ["b"]);
  assert.deepEqual(ids(await s.search.messages("w")), [], "one letter isn't searched");
});

test("Search leaves out archived sessions, side chats, group chats while they are off, words no bubble shows, and bots' chats while bots are hidden", async () => {
  const s = setup();
  s.thread("old", { archived: true });
  s.thread("side", { sideOf: "old" });
  s.thread("room", { bot: "bot_pilot", room: "g1" });
  s.thread("chat", { bot: "bot_pilot" });
  for (const id of ["old", "side", "room"]) s.say(id, "the harbour gate");
  s.say("chat", "the harbour gate", { from: { kind: "wake" } });
  assert.deepEqual(ids(await s.search.messages("harbour")), []);
  s.say("chat", "What the agent is told: harbour", { shown: { text: "Look at the harbour" } });
  const r = await s.search.messages("harbour");
  assert.equal(r.hits[0]?.snippet, "Look at the harbour", "the words Liner wrote for the agent are shown as yours");
  // What it said on a wake that found nothing worth telling is in no bubble either.
  s.say("chat", "Checked the lighthouse: nothing new", { kind: "text", turn: 7 });
  s.store.putItem("chat", { kind: "turn", id: "mark", turn: 7, at: 2000, agent: "demo", status: "done", wake: { runId: "r", quiet: true } } as Item);
  assert.deepEqual(ids(await s.search.messages("lighthouse")), []);
  s.store.setSettings({ showBots: false });
  assert.deepEqual(ids(await s.search.messages("harbour")), []);
});

test("What was read is kept: a second search reads no log again, and a session that said more is read anew", async () => {
  const s = setup();
  s.thread("a");
  s.thread("b");
  s.say("a", "the tide is late");
  s.say("b", "the tide is early");
  const real = s.store.logFile.bind(s.store);
  let reads = 0;
  // Its own reading asks for the path twice (its size, then its words): only the second is a read.
  (s.search as unknown as { saidBy: (t: Thread) => Promise<unknown> }).saidBy = new Proxy((s.search as unknown as { saidBy: (t: Thread) => Promise<unknown> }).saidBy, { apply: (f, self, args) => (reads++, Reflect.apply(f, self, args)) });
  assert.equal((await s.search.messages("tide")).hits.length, 2);
  assert.equal(reads, 2);
  assert.equal((await s.search.messages("tide is")).hits.length, 2);
  assert.equal(reads, 2, "a log that didn't change was read again");
  appendFileSync(real("a"), `${JSON.stringify({ kind: "text", id: "new", turn: 2, at: 9000, text: "The tide table is fixed" })}\n`);
  assert.deepEqual(ids(await s.search.messages("tide table")), ["a"]);
  assert.equal(reads, 3);
  unlinkSync(real("b"));
  assert.deepEqual(ids(await s.search.messages("early")), [], "a session whose log is gone is still answered for");
});

test("Past the most kept in memory the oldest sessions are still found", async () => {
  const s = setup();
  for (const [i, id] of ["new", "mid", "old"].entries()) (s.thread(id, { updatedAt: 10 - i }), s.say(id, `the lighthouse ${id}`));
  const small = new Search(s.store, { answerMs: 20_000, keepChars: 5 });
  assert.deepEqual(ids(await small.messages("lighthouse")).sort(), ["mid", "new", "old"]);
  assert.deepEqual(ids(await small.messages("lighthouse old")), ["old"]);
});

test("A search that can't read all in time answers with what it has and says there is more, and asked again it has it", async () => {
  const s = setup();
  s.write("src/week.tsx");
  let go = () => {};
  const held = new Promise<void>((r) => (go = r));
  const slow = new Search(s.store, { answerMs: 30, list: async () => (await held, ["src/week.tsx"]) });
  assert.deepEqual(await slow.files("week"), { hits: [], more: true });
  go();
  await held;
  assert.deepEqual(await slow.files("week"), { hits: [{ projectId: "p", path: "src/week.tsx" }] });
});

test("Files are found by name in your own projects, a name that starts with the word first, and never in a bot's home", async () => {
  const s = setup();
  for (const f of ["src/week.tsx", "src/this-week.ts", "week/notes.md", "src/tide.ts"]) s.write(f);
  const bot = temp("bot");
  writeFileSync(join(bot, "week.md"), "x");
  s.store.putProject({ id: "b", name: "Pilot", path: bot, git: false, kind: "bot", createdAt: 1 });
  const r = await s.search.files("week");
  assert.deepEqual(r.hits.map((h) => h.path), ["src/week.tsx", "src/this-week.ts", "week/notes.md"]);
  assert.ok(r.hits.every((h) => h.projectId === "p"));
  assert.deepEqual((await s.search.files("src tide")).hits.map((h) => h.path), ["src/tide.ts"]);
  assert.equal(pathScore("a/b.ts", ["zz"]), 0);
});

test("A result's line starts near the word it was found by, whole words, with no marks of markdown", () => {
  const long = `${"Some words before it. ".repeat(10)}The **week** view is here. ${"And after. ".repeat(30)}`;
  const line = snippetOf(long, wordsOf("Week view"));
  assert.match(line, /^…[A-Za-z]+/);
  assert.ok(line.indexOf("week") > 0 && line.indexOf("week") < 45, line);
  assert.ok(!line.includes("*") && line.endsWith("…"));
});

test("A few thousand messages are read once in well under a second and searched in a few milliseconds after", async () => {
  const s = setup();
  const words = "the tide table reads the harbour file and draws a chart of high and low water for every day of the month ".repeat(6);
  for (let t = 0; t < 60; t++) {
    s.thread(`t${t}`, { updatedAt: t });
    writeFileSync(s.store.logFile(`t${t}`), Array.from({ length: 100 }, (_, i) => JSON.stringify({ kind: i % 2 ? "text" : "user", id: `m${t}-${i}`, turn: i, at: t * 1000 + i, text: `${words}${i === 50 && t === 7 ? "marsh lantern" : ""}` })).join("\n"));
  }
  assert.deepEqual(ids(await s.search.messages("marsh lantern")), ["t7"]);
  const at = performance.now();
  for (const q of ["ma", "mar", "mars", "marsh", "marsh l"]) assert.deepEqual(ids(await s.search.messages(q)), ["t7"]);
  // Loose, for a busy computer: one read of 6,000 messages from disk for each key takes far longer.
  assert.ok(performance.now() - at < 1000, `five keys took ${Math.round(performance.now() - at)} ms`);
});
