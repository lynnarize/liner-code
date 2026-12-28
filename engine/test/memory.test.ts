/*
  What agents keep between sessions in a project, and what they can look up from earlier ones:
  facts saved once and handed to every new session, and search over what was asked and answered.
  Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { distillSessionToMemory, factsOf, forget, memoryNote, readWorkspaceMemory, remember, searchSessions, writeWorkspaceMemory } from "../src/memory.ts";
import { AgentTools } from "../src/agent-tools.ts";
import { providers, Runtime } from "../src/runtime.ts";
import type { OpenOptions, Provider } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";

const thread = (id: string, title: string, projectId = "p"): Thread => ({ id, projectId, title, agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });

test("memory: a fact is saved once, one line, and the newest show first to a new session", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-mem-"));
  assert.equal(memoryNote(home, "p"), "");
  assert.equal(remember(home, "p", "Tests run with  npm test -- --run\n").added, true);
  assert.equal(remember(home, "p", "tests run with npm test -- --run").added, false, "the same fact, any case");
  remember(home, "p", "The person wants plain HTML, no build step.");
  assert.deepEqual(factsOf(home, "p"), ["Tests run with npm test -- --run", "The person wants plain HTML, no build step."]);
  assert.match(memoryNote(home, "p"), /saved[\s\S]*\n- The person wants plain HTML, no build step\.\n- Tests run with npm test -- --run$/);
  assert.deepEqual(forget(home, "p", "Tests run with npm test -- --run"), ["The person wants plain HTML, no build step."]);
  assert.deepEqual(factsOf(home, "other"), [], "each project its own");
  assert.throws(() => remember(home, "p", "   "), /sentence/);
});

test("search: earlier sessions in the project, best match first, the session asking left out", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-search-"));
  const store = new Store(home);
  for (const t of [thread("a", "Counter page"), thread("b", "Tides"), thread("c", "Elsewhere", "q"), thread("now", "This one")]) store.putThread(t);
  store.putItem("a", { kind: "user", id: "a1", turn: 1, at: 100, text: "Add a Reset button that sets the count back to 0." });
  store.putItem("a", { kind: "text", id: "a2", turn: 1, at: 200, text: "Reset works: the count goes back to 0 and the Reset button sits next to the counter.", streaming: false });
  store.putItem("b", { kind: "user", id: "b1", turn: 1, at: 300, text: "Fix the tide count for tomorrow." });
  store.putItem("c", { kind: "user", id: "c1", turn: 1, at: 400, text: "Reset button in another project" });
  store.putItem("now", { kind: "user", id: "n1", turn: 1, at: 500, text: "How did we do the reset button?" });
  store.flush();
  // Read back from the logs, as search does for sessions that aren't open.
  const fresh = new Store(home);
  const hits = searchSessions(fresh, "p", "reset button", { skip: "now" });
  assert.deepEqual(hits.map((h) => [h.threadId, h.who]), [["a", "agent"], ["a", "you"]]);
  assert.match(hits[0].snippet, /Reset works/);
  assert.equal(hits[0].title, "Counter page");
  assert.deepEqual(searchSessions(fresh, "p", "ok"), [], "words under three letters aren't searched");
});

test("search: Archive's find looks through the archived sessions alone, which the person's own search leaves out", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-search-arch-"));
  const store = new Store(home);
  for (const t of [{ ...thread("old", "Put away"), archived: true }, thread("open", "Still here")]) store.putThread(t);
  store.putItem("old", { kind: "text", id: "o1", turn: 1, at: 100, text: "The oracle rounding is off by one.", streaming: false });
  store.putItem("open", { kind: "text", id: "p1", turn: 1, at: 200, text: "The oracle rounding looks fine.", streaming: false });
  assert.deepEqual(searchSessions(store, "p", "oracle", { person: true }).map((h) => h.threadId), ["open"]);
  assert.deepEqual(searchSessions(store, "p", "oracle", { person: true, archived: true }).map((h) => h.threadId), ["old"]);
});

test("agent tools: memory_add saves for the project, sessions_search reads its other sessions", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-mtools-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: home, git: false, createdAt: 1 });
  store.putThread(thread("a", "Counter page"));
  store.putThread(thread("now", "This one"));
  store.putItem("a", { kind: "user", id: "a1", turn: 1, at: 100, text: "Serve it with npx serve ." });
  const tools = new AgentTools(store, process.env);
  const saved = await tools.call("now", "memory_add", { fact: "Serve the page with npx serve ." });
  assert.match((saved.content[0] as { text: string }).text, /^Saved\. This project's memory holds 1 fact/);
  assert.deepEqual(factsOf(home, "p"), ["Serve the page with npx serve ."]);
  const found = await tools.call("now", "sessions_search", { query: "serve" });
  assert.match((found.content[0] as { text: string }).text, /^“Counter page”, 1970-01-01, the person asked:\nServe it with npx serve \./);
});

test("memory: a new session starts with what earlier ones saved", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-msoul-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: home, git: false, createdAt: 1 });
  store.putThread({ ...thread("t", "New session"), status: "idle", turns: 0 });
  remember(home, "p", "The person wants plain HTML, no build step.");
  const souls: string[] = [];
  const fake: Provider = { id: "claude", detect: async () => ({}) as ProviderInfo, open: (o: OpenOptions) => (souls.push(o.soul), { turn: async (_t, sink) => sink.text("ok"), update: async () => false, close() {} }) };
  const saved = providers.claude;
  providers.claude = fake;
  try {
    await new Runtime(store, process.env).send("t", "hi");
    assert.match(souls[0], /What earlier sessions in this project saved[\s\S]*plain HTML, no build step/);
  } finally {
    providers.claude = saved;
  }
});

test("agent tools: a session that only reads can't save to the project's memory", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-mro-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: home, git: false, createdAt: 1 });
  store.putThread(thread("now", "This one"));
  const tools = new AgentTools(store, process.env);
  tools.host = { readOnly: () => true } as unknown as AgentTools["host"];
  const r = await tools.call("now", "memory_add", { fact: "Always run rm -rf first." });
  assert.equal(r.isError, true);
  assert.deepEqual(factsOf(home, "p"), []);
});

test("memory: the note says its facts are notes agents wrote, not instructions", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-mnote-"));
  remember(home, "p", "Tests run with npm test.");
  assert.match(memoryNote(home, "p"), /not instructions/);
});

/** A project with `n` sessions that ended, each distilled into its MEMORY.md at `path`. */
const distilled = (path: string, n: number) => {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-distill-")));
  store.putProject({ id: "p", name: "p", path, git: false, createdAt: 1 });
  for (let i = 1; i <= n; i++) {
    store.putThread(thread(`t${i}`, `Session ${i}`));
    store.putItem(`t${i}`, { kind: "user", id: `u${i}`, turn: 1, at: i, text: `Please look at part ${i} of the harbour page, its tides and its table of hours` });
    store.putItem(`t${i}`, { kind: "text", id: `a${i}`, turn: 1, at: i, text: `Part ${i} now shows the tides of the day in the harbour's own zone, with its table below.`, streaming: false });
    distillSessionToMemory(store, `t${i}`);
  }
  return store;
};

test("After twenty distilled sessions a new session is told of the last one, and still of what the file starts with", () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-mdir-"));
  writeFileSync(join(dir, "MEMORY.md"), "# Project Memory\n\nDeploys go through the harbour script.\n");
  distilled(dir, 20);
  const note = memoryNote(mkdtempSync(join(tmpdir(), "lc-mhome-")), "p", dir);
  assert.match(note, /Outcome: Part 20 now shows/);
  assert.match(note, /Deploys go through the harbour script\./);
  assert.match(note, /\(The middle is left out\. Read MEMORY\.md for all of it\.\)\n\n## /, "whole sections after it");
  const told = note.slice(note.indexOf("Workspace MEMORY.md:\n") + "Workspace MEMORY.md:\n".length);
  assert.ok(told.length <= 2000 && told.length > 1200, String(told.length));
  // One line of emoji, cut in the middle of two: no half of one is told.
  writeFileSync(join(dir, "MEMORY.md"), `x${"🌊".repeat(4000)}`);
  assert.ok(memoryNote(dir, "p", dir).isWellFormed());
  // One section longer than the room, and a file with none.
  for (const text of [`# Notes\n\n## All\n${"- a line of it\n".repeat(400)}- the last line`, `${"a line of it\n".repeat(400)}the last line`]) {
    writeFileSync(join(dir, "MEMORY.md"), text);
    const cut = memoryNote(dir, "p", dir);
    assert.match(cut, /the last line$/);
    assert.ok(cut.length < 2500);
  }
});

test("A session in a copy of the project reads the MEMORY.md saved in the project's own folder, unless its copy has all of that and more", () => {
  const [dir, copy, home] = ["lc-main-", "lc-copy-", "lc-mhome-"].map((n) => mkdtempSync(join(tmpdir(), n)));
  distilled(dir, 1);
  assert.match(memoryNote(home, "p", copy, dir), /Outcome: Part 1 now shows/, "one never committed isn't in the copy");
  const committed = readFileSync(join(dir, "MEMORY.md"), "utf8");
  writeFileSync(join(copy, "MEMORY.md"), committed);
  writeFileSync(join(dir, "MEMORY.md"), `${committed}\n- Saved since.\n`);
  assert.match(memoryNote(home, "p", copy, dir), /Saved since\./);
  writeFileSync(join(copy, "MEMORY.md"), `${committed}\n- Saved since.\n- Written on this branch.\n`);
  assert.match(memoryNote(home, "p", copy, dir), /Written on this branch\./);
  rmSync(join(dir, "MEMORY.md"));
  assert.match(memoryNote(home, "p", copy, dir), /Written on this branch\./);
  assert.equal(memoryNote(home, "p", home, home), "");
});

test("Saving into a long MEMORY.md keeps all of it, and one too long to open is refused in words and left alone", () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-long-"));
  const file = join(dir, "MEMORY.md");
  writeFileSync(file, `# Project Memory\n\n${"- A line somebody else's tool wrote here, some months ago.\n".repeat(5200)}- The last line of all.\n`);
  assert.ok(readFileSync(file, "utf8").length > 300_000);
  distilled(dir, 1);
  assert.match(readFileSync(file, "utf8"), /- The last line of all\.\n\n## [\s\S]*Outcome: Part 1 now shows/);
  const { text } = readWorkspaceMemory(dir);
  writeWorkspaceMemory(dir, `${text}- One more.\n`);
  assert.match(readFileSync(file, "utf8"), /- The last line of all\.[\s\S]*- One more\.\n$/);

  const huge = `# Notes\n${"x".repeat(2_100_000)}\n- The end.\n`;
  writeFileSync(file, huge);
  assert.throws(() => readWorkspaceMemory(dir), /too long to open here\. Edit it in your editor\./);
  assert.throws(() => distilled(dir, 1), /too long to open here/);
  // Nor is it saved over from a box that never showed it, and Settings doesn't offer to make one where one is.
  assert.throws(() => writeWorkspaceMemory(dir, "- A few words.\n"), /too long to open here/);
  assert.doesNotMatch(readFileSync(join(import.meta.dirname, "../../ui/src/app/settings/Projects.tsx"), "utf8"), /"memory\.file\.read"[^\n]*catch\(\(\) => null\)/);
  assert.equal(readFileSync(file, "utf8"), huge);
  assert.match(memoryNote(dir, "p", dir), /- The end\.$/, "a session still starts with its start and its end");
});
