/*
  What the turn loop does with an answer's text and what Liner writes around your words: a draft a tool takes back
  (TurnSink.withdraw), a paragraph a tool call doesn't split in the middle of a code block, the slash commands a handed-over
  conversation would set off in Antigravity, and the messages an imported Claude Code session keeps. Fake tools, scratch
  homes. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { EngineEvent, Item, ProviderId, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { importable, streamTranscript } from "../src/imports.ts";
import { endsInCode, providers, Runtime } from "../src/runtime.ts";
import { inertSlashes, type TurnSink } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";

const info = (id: ProviderInfo["id"]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: [{ id: "m", label: "m", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true } });

/** A session on a faked tool (`id`) whose turn is `work`; what each turn was sent, in `sent`. */
function session(id: "claude" | "antigravity", work: (sink: TurnSink) => Promise<void> | void, extra: Partial<Thread> = {}) {
  const saved = providers[id];
  const sent: string[] = [];
  providers[id] = { id, detect: async () => info(id), open: () => ({ turn: async (text, sink) => void (sent.push(text), await work(sink)), close() {} }) };
  const home = mkdtempSync(join(tmpdir(), "lc-turntext-"));
  const store = new Store(home);
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-turntext-dir-")));
  store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "New session", agent: "forge", status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now(), model: `${id}:m` as `${ProviderId}:${string}`, ...extra });
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = [info(id)];
  return { store, runtime, home, sent, restore: () => void (providers[id] = saved) };
}
const texts = (items: Item[]) => items.flatMap((x) => (x.kind === "text" ? [x.text] : []));

test("a draft a tool takes back leaves the timeline, the saved thread and the app's copy, and the full answer stays", async () => {
  const s = session("claude", (sink) => {
    sink.text("The fix is in pars", "draft");
    // The full answer starts a new item, which settles the draft, so it was saved before it is taken back.
    sink.text("The fix is in parse.ts.", "full");
    sink.withdraw?.("draft");
    // A key it never streamed under changes nothing.
    sink.withdraw?.("nothing");
  });
  const seen: EngineEvent[] = [];
  s.store.on((e) => void seen.push(e));
  try {
    await s.runtime.send("t", "where is the bug?");
    assert.deepEqual(texts(s.store.timeline("t")), ["The fix is in parse.ts."]);
    const told = seen.findLast((e) => e.type === "timeline");
    assert.ok(told?.type === "timeline", "the app is sent the timeline without it");
    assert.deepEqual(texts(told.items), ["The fix is in parse.ts."]);
    assert.ok(told.items.some((x) => x.kind === "user" && x.text === "where is the bug?"), "and nothing else is cut");
    assert.deepEqual(texts(new Store(s.home).timeline("t")), ["The fix is in parse.ts."], "read again from disk, it is gone too");
  } finally {
    s.restore();
  }
});

test("a tool call that starts inside a code block doesn't split the paragraph, and one between plain sentences still does", async () => {
  const s = session("claude", (sink) => {
    // No block ids, as an agent that sends no message id.
    sink.text("Here it is:\n\n```ts\nconst a");
    sink.tool({ key: "c1", tool: "Read", toolKind: "read", title: "Read a.ts", status: "running" });
    sink.tool({ key: "c1", tool: "Read", toolKind: "read", title: "Read a.ts", status: "done", output: "x" });
    sink.text(" = 1;\n```\n");
    sink.text("Then the `parse");
    sink.tool({ key: "c2", tool: "Read", toolKind: "read", title: "Read b.ts", status: "done" });
    sink.text("()` call.");
    sink.tool({ key: "c3", tool: "Read", toolKind: "read", title: "Read c.ts", status: "running" });
    sink.text("Done.");
  });
  try {
    await s.runtime.send("t", "show me");
    assert.deepEqual(texts(s.store.timeline("t")), ["Here it is:\n\n```ts\nconst a = 1;\n```\nThen the `parse()` call.", "Done."]);
  } finally {
    s.restore();
  }
});

test("a later word on a call already shown doesn't start a new paragraph; a new call does", async () => {
  const s = session("claude", (sink) => {
    sink.tool({ key: "c1", tool: "Bash", toolKind: "exec", title: "Run tests", status: "running" });
    sink.text("Waiting on the tests, ");
    sink.tool({ key: "c1", tool: "Bash", toolKind: "exec", title: "Run tests", status: "running", output: "1 passed" });
    sink.text("which pass.");
    sink.tool({ key: "c2", tool: "Bash", toolKind: "exec", title: "Run lint", status: "done" });
    sink.text("Lint is clean.");
  });
  try {
    await s.runtime.send("t", "check");
    assert.deepEqual(texts(s.store.timeline("t")), ["Waiting on the tests, which pass.", "Lint is clean."]);
  } finally {
    s.restore();
  }
});

test("a call shown before that ends starts a new paragraph, and one that ends inside a code block doesn't", async () => {
  const s = session("claude", (sink) => {
    sink.tool({ key: "c1", tool: "Bash", toolKind: "exec", title: "Run tests", status: "running" });
    sink.text("Running the tests.");
    sink.tool({ key: "c1", tool: "Bash", toolKind: "exec", title: "Run tests", status: "done", output: "ok" });
    sink.text("All pass.");
    sink.tool({ key: "c2", tool: "Bash", toolKind: "exec", title: "Run lint", status: "running" });
    sink.text("```sh\nnpm run lint");
    sink.tool({ key: "c2", tool: "Bash", toolKind: "exec", title: "Run lint", status: "failed", output: "1 error" });
    sink.text("\n```");
  });
  try {
    await s.runtime.send("t", "check");
    assert.deepEqual(texts(s.store.timeline("t")), ["Running the tests.", "All pass.", "```sh\nnpm run lint\n```"]);
  } finally {
    s.restore();
  }
});

test("open code is told from closed code: fences of either mark and length, and spans of any run of backticks", () => {
  assert.equal(endsInCode("plain"), false);
  assert.equal(endsInCode("```ts\nconst a"), true);
  assert.equal(endsInCode("```ts\nconst a\n```"), false);
  assert.equal(endsInCode("````\n```\nstill in"), true, "a shorter fence doesn't close a longer one");
  assert.equal(endsInCode("~~~\nx\n```"), true, "nor does the other mark");
  assert.equal(endsInCode("call `parse"), true);
  assert.equal(endsInCode("call ``a ` b``"), false);
  assert.equal(endsInCode("call `parse\n\nnext"), false, "a span never outlives a blank line");
  assert.equal(endsInCode("an escaped \\` tick"), false);
});

test("a slash word Liner writes for Antigravity is made inert, and a path is not", () => {
  assert.equal(inertSlashes("run /review then /compact"), "run /⁠review then /⁠compact");
  assert.equal(inertSlashes("/review"), "/⁠review");
  assert.equal(inertSlashes("edit /src/app.ts and a/b"), "edit /src/app.ts and a/b");
});

test("a one-part path stays as written for Antigravity: a top folder, or the word after a shell command", () => {
  assert.equal(inertSlashes("ls /tmp"), "ls /tmp");
  assert.equal(inertSlashes("it is in /Users."), "it is in /Users.");
  assert.equal(inertSlashes("run `cd /build` first"), "run `cd /build` first");
  assert.equal(inertSlashes("sudo rm -rf /scratch"), "sudo rm -rf /scratch");
  assert.equal(inertSlashes("ls /tmp then /review"), "ls /tmp then /\u2060review", "a command beside a path is still made inert");
});

test("the conversation handed to Antigravity can't run its slash commands, and your own new message goes as you wrote it", async () => {
  for (const id of ["antigravity", "claude"] as const) {
    const s = session(id, () => {}, { turns: 1, title: "Earlier" });
    s.store.putItem("t", { kind: "user", id: "u1", turn: 1, at: Date.now(), text: "please /review the change" });
    s.store.putItem("t", { kind: "text", id: "x1", turn: 1, at: Date.now(), text: "Done. Try /compact next.", streaming: false });
    try {
      await s.runtime.send("t", "now /review again");
      const sent = s.sent[0];
      assert.ok(sent.endsWith("now /review again"), `${id}: your words as written`);
      if (id === "antigravity") {
        assert.match(sent, /please \/⁠review the change/);
        assert.match(sent, /Try \/⁠compact next/);
      } else assert.ok(!sent.includes("⁠"), "another tool is sent the conversation as it was");
    } finally {
      s.restore();
    }
  }
});

test("an imported Claude Code session keeps your words under the editor's context and your messages sent mid-turn, and is named by them", async () => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "lc-imp-proj-")));
  const claude = mkdtempSync(join(tmpdir(), "lc-imp-claude-"));
  const cdir = join(claude, "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(cdir, { recursive: true });
  const line = (o: Record<string, unknown>) => JSON.stringify({ timestamp: "2026-12-14T10:00:00.000Z", cwd, sessionId: "s1", ...o });
  const user = (content: unknown) => line({ type: "user", message: { role: "user", content } });
  const says = (text: string) => line({ type: "assistant", message: { role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text }] } });
  const queued = (prompt: unknown, commandMode = "prompt") => line({ type: "attachment", attachment: { type: "queued_command", prompt, commandMode } });
  writeFileSync(
    join(cdir, "s1.jsonl"),
    [
      user("<ide_opened_file>The user opened the file a.ts in the IDE.</ide_opened_file>\n<ide_selection>const a = 1</ide_selection>\nFix the bug in a.ts"),
      says("Looking."),
      queued("also update the docs"),
      queued([{ type: "text", text: "and the changelog" }]),
      queued("ls", "bash"),
      says("Done."),
      user([{ type: "text", text: "<system-reminder>Keep it short.</system-reminder>" }, { type: "text", text: "Add tests" }]),
      user("<command-name>/clear</command-name>\n<command-message>clear</command-message>"),
      user("<system-reminder>Only a reminder.</system-reminder>"),
    ].join("\n") + "\n",
  );
  const env = { CLAUDE_CONFIG_DIR: claude };
  const got = await streamTranscript("claude", "s1", cwd, env);
  assert.deepEqual(
    got.items.flatMap((x) => (x.kind === "user" ? [x.text] : [])),
    ["Fix the bug in a.ts", "also update the docs", "and the changelog", "Add tests"],
  );
  assert.equal(got.title, "Fix the bug in a.ts");
  assert.equal((await importable(cwd, env, new Set())).find((x) => x.id === "s1")?.title, "Fix the bug in a.ts");
});
