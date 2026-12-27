/*
  Edit from here takes back the memory notes Claude wrote in the turns that came off, and opening a long session sends each
  long output only as far as its row shows it shut, with the whole a call away. Fake Claude, a throwaway Claude folder
  (CLAUDE_CONFIG_DIR) and throwaway repositories: nothing of yours is read or written. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Item, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { createApi, loadedCopy, outputTail } from "../src/api.ts";
import { run } from "../src/exec.ts";
import { memoryFolders, memoryUndos, turnWindows, unchangedSince } from "../src/memory-rewind.ts";
import type { Provider, TurnSink } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { printedOf, wholeOutput } from "../../ui/src/app/tool-output.ts";
import { wentBack } from "../../ui/src/app/trail-words.ts";

type Tool = Extract<Item, { kind: "tool" }>;
const info = (id: ProviderInfo["id"], models: string[]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: models.map((m) => ({ id: m, label: m, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true } });
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 400 && !ok(); i++) await tick();
  assert.ok(ok(), what);
}
const who = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
const git = async (cwd: string, ...args: string[]) => {
  const r = await run("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, env: { ...process.env, ...who } });
  assert.equal(r.code, 0, `git ${args.join(" ")}: ${r.stderr}`);
};
const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), name)));

/** A transcript line of Claude's: a tool's result, as Claude Code writes it after a Write or Edit. */
const line = (toolUseResult: unknown, at = Date.now(), extra: Record<string, unknown> = {}) => JSON.stringify({ type: "user", uuid: Math.random().toString(36).slice(2), timestamp: new Date(at).toISOString(), isSidechain: false, toolUseResult, ...extra });

/* Claude's memory, taken back. */

const MEM = "/u/.claude/projects/-repo/memory";
const isMem = (p: string) => p.startsWith(`${MEM}/`);

test("memory writes from the first removed turn on are undone back to how each note was before, and earlier ones stay", () => {
  const lines = [
    line({ type: "create", filePath: `${MEM}/kept.md`, content: "kept", originalFile: null }, 100),
    line({ type: "create", filePath: `${MEM}/MEMORY.md`, content: "- pineapple\n", originalFile: null }, 200),
    line({ type: "update", filePath: "/repo/a.txt", content: "two", originalFile: "one" }, 210),
    line({ filePath: `${MEM}/MEMORY.md`, oldString: "pineapple", newString: "mango", originalFile: "- pineapple\n" }, 220),
    line({ type: "update", filePath: `${MEM}/kept.md`, content: "kept, then pineapple", originalFile: "kept" }, 230),
    "not json",
  ];
  assert.deepEqual(memoryUndos(lines, 200, isMem), [
    { path: `${MEM}/kept.md`, expected: "kept, then pineapple", restore: "kept" },
    { path: `${MEM}/MEMORY.md`, expected: "- mango\n", restore: null },
  ]);
});

test("a note another session wrote between two removed writes is put back only as far as that other write", () => {
  const lines = [line({ type: "update", filePath: `${MEM}/MEMORY.md`, content: "a", originalFile: "old" }, 300), line({ type: "update", filePath: `${MEM}/MEMORY.md`, content: "c", originalFile: "b" }, 310)];
  assert.deepEqual(memoryUndos(lines, 300, isMem), [{ path: `${MEM}/MEMORY.md`, expected: "c", restore: "b" }]);
});

test("a subagent's writes and every path outside the memory folder are never undone", () => {
  const lines = [line({ type: "create", filePath: `${MEM}/sub.md`, content: "x", originalFile: null }, 400, { isSidechain: true }), line({ type: "create", filePath: "/u/.claude/settings.json", content: "{}", originalFile: null }, 400)];
  assert.deepEqual(memoryUndos(lines, 0, isMem), []);
});

test("a note written in a turn you ran in a terminal on the same session, after the removed Liner turns or between them, is never undone", () => {
  const liner = (at: number) => ({ entrypoint: "sdk-ts", timestamp: new Date(at).toISOString() });
  const lines = [
    line({ type: "create", filePath: `${MEM}/liner.md`, content: "l", originalFile: null }, 500, liner(500)),
    line({ type: "create", filePath: `${MEM}/terminal.md`, content: "t", originalFile: null }, 600, { entrypoint: "cli" }),
    line({ type: "create", filePath: `${MEM}/later.md`, content: "x", originalFile: null }, 9000, liner(9000)),
  ];
  assert.deepEqual(memoryUndos(lines, [{ from: 450, to: 700 }], isMem).map((u) => u.path), [`${MEM}/liner.md`]);
});

test("a fork's lines copied from its parent session are never undone, even stamped inside a removed turn", () => {
  const lines = [line({ type: "create", filePath: `${MEM}/parent.md`, content: "p", originalFile: null }, 500, { forkedFrom: { sessionId: "parent", messageUuid: "u1" } }), line({ type: "create", filePath: `${MEM}/own.md`, content: "o", originalFile: null }, 510)];
  assert.deepEqual(memoryUndos(lines, [{ from: 450, to: 700 }], isMem).map((u) => u.path), [`${MEM}/own.md`]);
});

test("a removed turn's window runs from its first item to its end with its waits, and a fork's copied turns have none", () => {
  const items = [
    { kind: "user", id: "u1", turn: 1, at: 100, text: "kept" },
    { kind: "user", id: "u2", turn: 2, at: 1000, text: "removed" },
    { kind: "turn", id: "t2", turn: 2, at: 1001, agent: "a", model: "claude:x", status: "done", seconds: 3, waited: 500 },
    { kind: "tool", id: "x3", turn: 3, at: 9000, tool: "Bash", toolKind: "exec", title: "Run", status: "done", seconds: 10 },
  ] as Item[];
  assert.deepEqual(turnWindows(items, 2), [{ from: 1000, to: 1001 + 3000 + 500 + 2000 }, { from: 9000, to: 19000 + 2000 }]);
  assert.deepEqual(turnWindows(items, 2, 8000), [{ from: 9000, to: 21000 }]);
});

test("the modified stamp Claude adds to a note's frontmatter isn't a change since, but any other edit is", () => {
  const u = { path: `${MEM}/n.md`, expected: "---\nmetadata:\n  modified: 2026-01-01T00:00:00Z\n---\npineapple\n", restore: null };
  const stamped = "---\nmetadata:\n  modified: 2026-01-01T00:00:09Z\n---\npineapple\n";
  assert.equal(unchangedSince(stamped, u), true);
  assert.equal(unchangedSince(stamped.replace("pineapple", "mango"), u), false);
  assert.equal(unchangedSince(undefined, u), false);
});

test("memory folders are Claude's per-project ones and those your own or local settings name, never one the checked-in settings name or one holding your home", () => {
  const config = temp("lc-mem-config-");
  const cwd = temp("lc-mem-cwd-");
  const local = join(cwd, "notes");
  const checkedIn = temp("lc-mem-elsewhere-");
  mkdirSync(join(cwd, ".claude"), { recursive: true });
  writeFileSync(join(cwd, ".claude", "settings.local.json"), JSON.stringify({ autoMemoryDirectory: local }));
  writeFileSync(join(cwd, ".claude", "settings.json"), JSON.stringify({ autoMemoryDirectory: checkedIn }));
  writeFileSync(join(config, "settings.json"), JSON.stringify({ autoMemoryDirectory: homedir() }));
  const is = memoryFolders({ CLAUDE_CONFIG_DIR: config }, cwd);
  assert.equal(is(join(config, "projects", "-repo", "memory", "MEMORY.md")), true);
  assert.equal(is(join(config, "projects", "-repo", "memory", "deep", "n.md")), true);
  assert.equal(is(join(local, "n.md")), true, "the project's local settings name it");
  assert.equal(is(join(config, "projects", "-repo", "s.jsonl")), false);
  assert.equal(is(join(config, "projects", "memory", "x.md")), false);
  assert.equal(is(join(config, "settings.json")), false);
  assert.equal(is(join(checkedIn, "n.md")), false, "Claude ignores it in the checked-in settings");
  assert.equal(is(join(homedir(), "notes.md")), false, "a folder holding your home is no memory folder");
});

/** Claude Code, faked: it saves its session id, and each turn runs `work`. */
function fake(work: (text: string, sink: TurnSink) => void) {
  const p: Provider = {
    id: "claude",
    detect: async () => info("claude", ["claude-opus-5-5"]),
    open: () => ({ close() {}, turn: async (text, sink) => (sink.session(SESSION), work(text, sink)) }),
  };
  const saved = providers.claude;
  providers.claude = p;
  return () => (providers.claude = saved);
}
const SESSION = "0b7e0a52-1111-4222-8333-444455556666";

async function setup(extraEnv: Record<string, string> = {}) {
  const dir = temp("lc-mem-repo-");
  await git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "a.txt"), "one\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  const home = temp("lc-mem-home-");
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: dir, git: true, createdAt: Date.now() });
  const env = { PATH: "/usr/bin:/bin", ...who, ...extraEnv };
  const runtime = new Runtime(store, env);
  runtime.providerInfo = [info("claude", ["claude-opus-5-5"])];
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  const call = <T>(method: string, params: unknown) => api.call(method, params) as Promise<T>;
  return { dir, store, runtime, call };
}

test("Edit from here takes back the memory notes the removed turns wrote, and leaves the earlier turn's and one changed since", async () => {
  const config = temp("lc-mem-claude-");
  const memory = join(config, "projects", "-repo", "memory");
  const transcript = join(config, "projects", "-repo", `${SESSION}.jsonl`);
  mkdirSync(memory, { recursive: true });
  const write = (name: string, content: string, before: string | null) => {
    writeFileSync(join(memory, name), content);
    appendFileSync(transcript, `${line({ type: before === null ? "create" : "update", filePath: join(memory, name), content, originalFile: before })}\n`);
  };
  const outside = join(config, "notes-outside.md");
  const restore = fake((text) => {
    if (text === "remember one") write("kept.md", "kept", null);
    if (text === "remember two") {
      write("MEMORY.md", "- pineapple\n", null);
      write("kept.md", "kept, then pineapple", "kept");
      write("other.md", "two's", null);
      // A file Claude wrote outside the memory folder: never Liner's to take back.
      writeFileSync(outside, "mine");
      appendFileSync(transcript, `${line({ type: "create", filePath: outside, content: "mine", originalFile: null })}\n`);
    }
  });
  try {
    const s = await setup({ CLAUDE_CONFIG_DIR: config });
    const t = await s.call<Thread>("thread.create", { projectId: "p", agent: "@claude:claude-opus-5-5", review: false });
    await s.call("thread.send", { id: t.id, text: "remember one" });
    await until(() => s.store.thread(t.id).turns === 1 && !s.runtime.isRunning(t.id), "turn one ends");
    await tick(5);
    await s.call("thread.send", { id: t.id, text: "remember two" });
    await until(() => s.store.thread(t.id).turns === 2 && !s.runtime.isRunning(t.id), "turn two ends");
    // Another session changed one of turn two's notes since: that change stays.
    writeFileSync(join(memory, "other.md"), "someone else's");
    const asked = s.store.timeline(t.id).find((x) => x.kind === "user" && x.text === "remember two")!;
    const r = await s.call<{ turn: number; memory?: number }>("thread.rewind", { threadId: t.id, itemId: asked.id, files: false });
    assert.equal(r.memory, 2);
    assert.equal(existsSync(join(memory, "MEMORY.md")), false, "the note turn two made is gone");
    assert.equal(readFileSync(join(memory, "kept.md"), "utf8"), "kept", "turn one's note is as turn one left it");
    assert.equal(readFileSync(join(memory, "other.md"), "utf8"), "someone else's");
    assert.equal(readFileSync(outside, "utf8"), "mine");
  } finally {
    restore();
  }
});

test("a memory folder inside the project stays as it is when you keep the files, and goes back with them when you don't", async () => {
  for (const files of [false, true]) {
    const config = temp("lc-mem-claude-");
    let notes = "";
    const transcript = join(config, "projects", "-repo", `${SESSION}.jsonl`);
    mkdirSync(join(config, "projects", "-repo"), { recursive: true });
    const restore = fake((text) => {
      if (text !== "remember") return;
      writeFileSync(join(notes, "n.md"), "a note");
      appendFileSync(transcript, `${line({ type: "create", filePath: join(notes, "n.md"), content: "a note", originalFile: null })}\n`);
    });
    try {
      const s = await setup({ CLAUDE_CONFIG_DIR: config });
      notes = join(s.dir, ".notes");
      mkdirSync(notes);
      mkdirSync(join(s.dir, ".claude"));
      writeFileSync(join(s.dir, ".claude", "settings.local.json"), JSON.stringify({ autoMemoryDirectory: notes }));
      const t = await s.call<Thread>("thread.create", { projectId: "p", agent: "@claude:claude-opus-5-5", review: false });
      await s.call("thread.send", { id: t.id, text: "remember" });
      await until(() => s.store.thread(t.id).turns === 1 && !s.runtime.isRunning(t.id), "the turn ends");
      const asked = s.store.timeline(t.id).find((x) => x.kind === "user")!;
      await s.call("thread.rewind", { threadId: t.id, itemId: asked.id, files });
      assert.equal(existsSync(join(notes, "n.md")), !files, files ? "taken back with the files" : "kept with the files");
    } finally {
      restore();
    }
  }
});

/* Opening a long session. */

const tool = (over: Partial<Tool>): Tool => ({ kind: "tool", id: "it-1", turn: 1, at: 1, tool: "Read", toolKind: "read", title: "Read a.ts", status: "done", ...over }) as Tool;
const long = Array.from({ length: 800 }, (_, i) => `line ${i} of what it printed`).join("\n") + "\nthe last line\n\n";

test("a long output a shut row reads only the end of is sent as its last lines, marked cut, and the last line is whole", () => {
  const cut = loadedCopy(tool({ output: long })) as Tool;
  assert.equal(cut.outputCut, true);
  assert.ok(cut.output!.length <= 1000);
  assert.ok(cut.output!.endsWith("the last line"));
  assert.ok(cut.output!.startsWith("line "), "from a whole line");
  assert.ok(long.includes(cut.output!));
  // One long last line keeps its start, which is what the row shows of it.
  const one = `${"x".repeat(5000)}\n${"y".repeat(3000)}`;
  assert.equal(outputTail(one), "y".repeat(1000));
});

test("a command, a search, an agent's brief, Liner's own tools, a call at work and a short output are sent whole", () => {
  for (const over of [{ toolKind: "exec", tool: "Bash" }, { toolKind: "search", tool: "Grep" }, { toolKind: "task", tool: "Task" }, { toolKind: "other", tool: "mcp__liner__browser_open" }, { toolKind: "other", tool: "liner.test" }, { status: "running" }, { agent: { id: "a" } }] as Partial<Tool>[]) {
    const it = tool({ output: long, ...over });
    assert.equal(loadedCopy(it), it, JSON.stringify(over));
  }
  const short = tool({ output: "a few lines" });
  assert.equal(loadedCopy(short), short);
});

test("thread.load sends a long read cut while what's saved stays whole, and thread.output gives the whole", async () => {
  const s = await setup();
  const t = await s.call<Thread>("thread.create", { projectId: "p", agent: "@claude:claude-opus-5-5", review: false });
  s.store.putItem(t.id, tool({ id: "it-long", output: long }));
  const loaded = await s.call<{ items: Item[] }>("thread.load", { id: t.id });
  const sent = loaded.items.find((x) => x.id === "it-long") as Tool;
  assert.equal(sent.outputCut, true);
  assert.ok(sent.output!.length < long.length);
  assert.equal((s.store.timeline(t.id).find((x) => x.id === "it-long") as Tool).output, long);
  assert.deepEqual(await s.call("thread.output", { threadId: t.id, itemId: "it-long" }), { output: long });
});

test("an opened row prints the end it was sent until the whole comes, and asks for the whole once", async () => {
  const cut = tool({ id: "it-cut", output: "the end", outputCut: true });
  assert.equal(printedOf(cut), "…\nthe end");
  assert.equal(printedOf(cut, "all of it\nthe end"), "all of it\nthe end");
  assert.equal(printedOf(tool({ output: "whole" })), "whole");
  let asks = 0;
  const ask = async () => (asks++, { output: "all of it" });
  assert.equal(await wholeOutput("th-1", "it-cut", ask), "all of it");
  assert.equal(await wholeOutput("th-1", "it-cut", ask), "all of it");
  assert.equal(asks, 1);
});

test("going back says how many of Claude's memory notes it took back, beside the files", () => {
  assert.equal(wentBack({ files: 2 }, true), "2 files back as they were");
  assert.equal(wentBack({ files: 2, memory: 1 }, false), "The files stay as they are. Claude's memory: 1 note from those turns taken back");
});
