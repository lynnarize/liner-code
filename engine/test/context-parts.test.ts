/*
  What fills a session's context, worked out for a tool that says only how much is in it: the parts always add up to its total, what it always
  carries is told by its first size, a compaction leaves a summary, and nothing of another agent's own work counts. The sizes are those the real
  OpenCode 2.6.7 and Codex 0.180.0 gave against a fake service that counted each part of what it was sent. Run with
  `node --test engine/test/context-parts.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { ContextSource, Item, ProviderInfo, SessionInfo, Usage } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { contextParts, contextPartsOf, fell, instructionFiles, learned, PICTURE, tokensIn } from "../src/context-parts.ts";
import { claude } from "../src/providers/claude.ts";
import { CodexServerSession } from "../src/providers/codex-server.ts";
import { OpenCodeDaemon, OpenCodeServerSession } from "../src/providers/opencode-server.ts";
import { ResumeFailed, type OpenOptions, type Provider, type ToolUpdate, type TurnSink } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { fakeAgent, recorder as acpRecorder } from "./acp-fake-agent.ts";
import { ev, opts, recorder as claudeRecorder, result, standIn, until, zero } from "./claude-sdk-stand-in.ts";
import { noLeaks } from "./leaks.ts";
import { baseOpts, mockOpenCode, recorder } from "./opencode-v2-mock.ts";

noLeaks();

const words = (tokens: number) => "tide ".repeat(tokens);
const sum = (parts: ContextSource[]) => parts.reduce((n, p) => n + p.tokens, 0);
const by = (parts: ContextSource[]) => Object.fromEntries(parts.map((p) => [p.name, p.tokens]));
const groups = (parts: ContextSource[]) => {
  const out: Record<string, number> = {};
  for (const p of parts) out[p.group] = (out[p.group] ?? 0) + p.tokens;
  return out;
};
const near = (a: number | undefined, b: number, share = 0.05) => assert.ok(a !== undefined && Math.abs(a - b) <= b * share, `${a} isn't about ${b}`);

/** A timeline, an item a second, from short words for each. */
let made = 0;
type Row = Record<string, unknown> & { kind: Item["kind"] };
const line = (...rows: Row[]): Item[] => rows.map((r, i) => ({ id: `i${++made}`, turn: 1, at: 1000 * (i + 1), ...r }) as unknown as Item);
const you = (n: number, more: object = {}): Row => ({ kind: "user", text: words(n), ...more });
const says = (n: number, more: object = {}): Row => ({ kind: "text", text: words(n), streaming: false, ...more });
const turn = (more: object = {}): Row => ({ kind: "turn", agent: "a", model: "m", status: "done", ...more });
const step = (toolKind: string, n: number, more: object = {}): Row => ({ kind: "tool", tool: toolKind, toolKind, title: "x", output: words(n), status: "done", seconds: 0.1, ...more });
const done = (more: object = {}): Row => ({ kind: "notice", text: "Compacted.", compact: { state: "done", by: "auto", ...more } });
const opened = (more: object = {}) => ({ opened: { base: 10_000, ours: 500, files: [{ name: "AGENTS.md", tokens: 1500 }], ...more } });

/* ---------- What a text weighs ---------- */

test("A text weighs about what a tokenizer makes of it, a listing and a JSON file twice what their length alone would say", () => {
  // Counted with OpenAI's o200k table.
  const true200k: [string, number][] = [
    ["The harbour keeps its tide tables in metres. Read the notes first, then say which of the two tables is wrong and why, in a few plain sentences.", 32],
    ['export function nextTide(table: Tide[], at: number): Tide | undefined {\n  const later = table.filter((t) => t.at > at && t.kind !== "slack");\n  return later.sort((a, b) => a.at - b.at)[0];\n}\n', 58],
    ['{\n  "harbour": "Tarakan",\n  "tides": [\n    { "at": "2026-12-27T04:12:00Z", "metres": 2.41, "kind": "high" },\n    { "at": "2026-12-27T10:38:00Z", "metres": 0.57, "kind": "low" }\n  ]\n}\n', 91],
    ["-rw-r--r--@  1 lin  staff   85698 Dec 27 18:41 store.ts\n-rw-r--r--@  1 lin  staff  499802 Dec 27 20:55 runtime.ts\ndrwxr-xr-x@ 32 lin  staff    1024 Dec 27 20:12 providers\n", 79],
    ["1 7919 0.841471\n2 15838 0.909297\n3 23757 0.141120\n4 31676 -0.756802\n5 39595 -0.958924\n", 50],
    ["请先阅读潮汐表的说明，然后告诉我哪一张表是错的，并用几句话说明原因。", 26],
  ];
  for (const [text, tokens] of true200k) near(tokensIn(text), tokens, 0.12);
});

test("A long text is weighed by parts of it, and one whose row holds only its end by its whole length", () => {
  near(tokensIn(words(200_000)), 200_000, 0.02);
  near(tokensIn(words(4000), words(30_000).length), 30_000, 0.02);
  assert.equal(tokensIn(undefined), 0);
  assert.ok(tokensIn("", 3700) > 900, "a patch the row doesn't hold weighs nothing");
});

/* ---------- The parts ---------- */

test("The parts add up to the tool's own total to the token, whatever it says and whatever the session holds, and none is under nothing", () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const kinds = ["read", "edit", "exec", "search", "fetch", "web", "other", "task"];
  for (let i = 0; i < 300; i++) {
    const rows: Row[] = [you(rnd(400)), turn(rnd(3) ? { opened: { ...(rnd(3) ? { base: rnd(30_000) } : {}), ours: rnd(9000), retold: rnd(2) ? rnd(5000) : undefined, files: [{ name: "AGENTS.md", tokens: rnd(9000) }] } } : {})];
    for (let k = rnd(12); k > 0; k--) rows.push(rnd(5) ? step(kinds[rnd(kinds.length)], rnd(3000)) : rnd(4) ? says(rnd(900)) : done(rnd(2) ? { kept: rnd(4000) } : {}));
    const used = rnd(60_000) + 1;
    const parts = contextParts(line(...rows), used, { wrote: rnd(2) ? rnd(9000) : undefined, at: rnd(3) ? undefined : 1000 * rnd(12) });
    assert.equal(sum(parts), used);
    assert.ok(parts.every((p) => p.tokens > 0 && Number.isInteger(p.tokens)), JSON.stringify(parts));
    assert.equal(new Set(parts.map((p) => p.name)).size, parts.length, "one source twice");
  }
  assert.deepEqual(contextParts(line(you(5), turn()), 0), []);
  assert.deepEqual(contextParts([], 500).map((p) => [p.group, p.tokens]), [["system", 500]]);
});

test("What the tool always carries is its first size less the first message, with the instructions out of it, and the rest is shared by what each weighs", () => {
  const items = line(you(200), turn(opened()), step("read", 6000), step("exec", 3000, { input: "npm test" }), step("fetch", 800), says(1000));
  const parts = contextParts(items, 21_000);
  const p = by(parts);
  assert.deepEqual([p["System and tools"], p["AGENTS.md"], p["Added by Liner Code"]], [8000, 1500, 500]);
  near(p["Files read"], 6000);
  near(p["Commands"], 3000);
  near(p["Web pages"], 800);
  near(p["Your messages"], 200);
  near(p["Answers"], 1000);
  assert.deepEqual([...new Set(parts.map((x) => x.group))], ["system", "project", "you", "answers", "files", "runs", "web"]);
  // Its own tokenizer counts a fifth more for all of it: so does each part that is reckoned, and what was told by a size stands.
  const more = by(contextParts(items, 10_000 + 11_000 * 1.2));
  near(more["Files read"], 7200);
  assert.equal(more["System and tools"], 8000);
});

test("A step's result counts once the model wrote something after it, since a tool counts as an answer ends", () => {
  const items = line(you(100), turn(opened()), says(50), step("read", 9000), step("exec", 4000, { input: "npm test", at: 4050 }));
  // Both called in the first answer, which had ended by then: neither result was sent yet.
  assert.deepEqual(Object.keys(groups(contextParts(items, 10_150, { at: 4500 }))), ["system", "project", "you", "answers"]);
  // The command was called after the read had ended, so the read's result is in and the command's isn't.
  const next = groups(contextParts(line(...[you(100), turn(opened()), step("read", 9000), step("exec", 4000, { input: "npm test" })]), 19_100, { at: 4000 }));
  near(next.files, 9000);
  assert.equal(next.runs, undefined);
  // One still running has given nothing.
  assert.equal(groups(contextParts(line(you(100), turn(opened()), step("exec", 4000, { input: "npm test", status: "running", seconds: undefined }), says(5)), 10_200)).runs, undefined);
});

test("What a step wrote counts with the answers, and a result cut in its row by its whole length", () => {
  const items = line(you(10), turn(opened()), step("edit", 5, { input: words(2000) }), step("edit", 0, { output: undefined, size: { in: words(1000).length } }), step("read", 4000, { size: { out: words(24_000).length } }), says(10));
  const p = groups(contextParts(items, 10_000 + 27_100));
  near(p.answers, 3300, 0.12);
  near(p.files, 24_000, 0.05);
});

test("A file read through the shell counts as a file read, and a command that does anything else as a command", () => {
  const kind = (input: string) => contextParts(line(you(1), turn(opened()), step("exec", 900, { input }), says(1)), 10_950).find((p) => p.tokens > 400 && p.group !== "system" && p.group !== "project")!;
  for (const c of ["cat src/a.ts", "sed -n '1,80p' a.ts", "cd /x/y && cat a.ts", "head -50 a.ts | grep tide", JSON.stringify({ command: "cat a.ts", description: "Read it" }), "cat a.ts && cat b.ts", "cat a.ts 2>/dev/null; cat b.ts"]) assert.deepEqual([kind(c).name, kind(c).group], ["Files read", "files"], c);
  for (const c of ["rg tide src", "git grep tide", "ls -la", "find . -name '*.ts'"]) assert.deepEqual([kind(c).name, kind(c).group], ["Searches", "files"], c);
  for (const c of ["npm test", "cat a.ts > b.ts", "cat <<E > a.ts\nx\nE", "ls && npm test", "git log", "catapult", JSON.stringify({ cmd: "make" })]) assert.deepEqual([kind(c).name, kind(c).group], ["Commands", "runs"], c);
});

test("Each kind of tool goes where a person would look for it, an MCP server's by its name", () => {
  const items = line(you(1), turn(opened()), step("other", 300, { tool: "liner.browser_open" }), step("other", 300, { tool: "mcp__github__list_issues" }), step("other", 300, { tool: "github.get_issue" }), step("other", 300, { tool: "liner.memory_add" }), step("other", 300, { tool: "todowrite" }), step("web", 300), says(1));
  const p = contextParts(items, 11_860);
  assert.deepEqual(p.filter((x) => x.group === "web" || x.group === "tools").map((x) => [x.name, x.group]).sort(), [["Browser", "web"], ["Liner Code's tools", "tools"], ["Other tools", "tools"], ["Web searches", "web"], ["github tools", "tools"]]);
  near(by(p)["github tools"], 600, 0.1);
});

test("Of an agent's own work only its brief and what came back count, and nothing at all of one that another agent sent", () => {
  const steps = Array.from({ length: 40 }, () => ({ title: words(500), toolKind: "read", status: "done" }));
  const items = line(
    you(10),
    turn(opened()),
    step("task", 0, { tool: "subagent", output: undefined, agent: { name: "Explore", brief: words(300), report: words(700), steps, tokens: 90_000 } }),
    step("task", 0, { tool: "subagent", output: undefined, agent: { name: "Inner", brief: words(5000), report: words(9000), parent: "x", steps } }),
    step("task", 400, { tool: "liner.sidekick", input: words(200), agent: { name: "Sidekick", brief: words(200), report: words(4000), steps } }),
    { kind: "review", reviewer: "codex:x", round: 1, status: "passed", findings: [], summary: words(6000) },
    { kind: "checkpoint", files: [] },
    says(10),
  );
  const p = groups(contextParts(items, 10_000 + 1620));
  near(p.tools, 1100, 0.05);
  near(p.answers, 510, 0.05);
});

test("A picture weighs what a picture does, not what its file does, and nothing to a model that can't see it", () => {
  const items = line(you(20, { files: ["/a/shot.png", "/a/notes.pdf"] }), turn(opened()), step("read", 20, { size: { pictures: 1 } }), says(20));
  const seen = by(contextParts(items, 10_060 + 2 * PICTURE));
  assert.ok(Math.abs(seen["Pictures"] - PICTURE) <= 5 && Math.abs(seen["Files read"] - PICTURE - 20) <= 5, JSON.stringify(seen));
  const blind = by(contextParts(items, 10_060, { sees: false }));
  assert.equal(blind["Pictures"], undefined);
  near(blind["Files read"], 20, 0.1);
});

test("Thinking the tool doesn't show is known by how much the model wrote, and takes only what the rest leaves", () => {
  const items = line(you(100), turn(opened()), step("read", 5000), says(400));
  // It wrote 6,400 and 400 of it is seen: what is left of the total once the rest has its own is that thinking.
  const kept = by(contextParts(items, 10_000 + 5500 + 6000, { wrote: 6400 }));
  near(kept["Thinking"], 6000, 0.05);
  near(kept["Files read"], 5000, 0.05);
  // A tool that doesn't send its thinking back has a total with no room for it.
  const dropped = by(contextParts(items, 10_000 + 5500, { wrote: 6400 }));
  assert.ok((dropped["Thinking"] ?? 0) < 60, JSON.stringify(dropped));
  // More than all of that is something the chat doesn't show, and isn't put on the files.
  const odd = by(contextParts(items, 10_000 + 30_000, { wrote: 400 }));
  assert.ok(odd["Not shown in the chat"] > 20_000 && odd["Files read"] <= 5000 * 1.55, JSON.stringify(odd));
});

test("Words still being written are weighed as they stand each time, since they grow in place", () => {
  const items = line(you(100), turn(opened()), says(10, { streaming: true }));
  const now = () => groups(contextParts(items, 10_000 + 100 + 2010)).answers;
  now();
  (items[2] as { text: string }).text += words(2000);
  near(now(), 2010, 0.05);
});

/* ---------- Where a conversation begins ---------- */

test("The first size of a conversation, less the first message, is kept as what the tool always carries, from what was sent where it says that", () => {
  const items = line(you(200), turn({ opened: { ours: 500, files: [] }, sent: { ours: 100 } }), { kind: "reasoning", text: words(3000), streaming: false }, step("read", 9000));
  const sent = learned(items, 13_300, { sent: 10_300, at: 9000 });
  assert.equal(sent?.kind === "turn" && Math.abs(sent.opened!.base! - 10_000) < 10, true, JSON.stringify(sent));
  // A tool that says only a total has its answer in it, but not the result that came after.
  const total = learned(items, 13_300, { at: 9000 });
  assert.ok(total?.kind === "turn" && Math.abs(total.opened!.base! - 10_000) < 40, JSON.stringify(total));
  // Once: the next size says nothing more of it. Nor is anything learned of a session from before this was kept.
  assert.equal(learned(line(you(200), turn(opened())), 13_300, { at: 9000 }), undefined);
  assert.equal(learned(line(you(200), turn()), 13_300, { at: 9000 }), undefined);
});

test("After a compaction only what came after counts, and what the tool kept of the rest is the summary, told by its first size after", () => {
  const before = [you(900), turn(opened()), step("read", 30_000), says(2000)];
  const after = [you(150, { turn: 2 }), turn({ turn: 2 }), step("exec", 700, { turn: 2, input: "npm test" }), says(300, { turn: 2 })];
  const items = line(...before, done({ before: 43_000 }), ...after);
  // The next answer was sent what is kept and the new message.
  const found = learned(items.slice(0, 8), 14_250, { sent: 14_150, at: 8000, last: 4500 });
  assert.ok(found?.kind === "notice" && Math.abs(found.compact!.kept! - 4000) < 10, JSON.stringify(found));
  const p = contextParts(items.map((x) => (x.id === found!.id ? found! : x)), 15_150);
  assert.deepEqual(groups(p).summary, found.compact!.kept);
  assert.deepEqual([...new Set(p.map((x) => x.group))], ["system", "project", "you", "answers", "runs", "summary"], "the files of before are still counted");
  assert.equal(p.at(-1)!.name, "Earlier turns, summed up");
  near(groups(p).runs, 700, 0.05);
  // An answer under way as the summary was put in says the size from before it: that tells nothing.
  assert.equal(learned(items, 43_500, { sent: 43_200, at: 9000, last: 4500 }), undefined);
  // Until the first size after, what the rest doesn't explain is the summary (Codex says how much is left as it ends).
  assert.deepEqual(groups(contextParts(line(...before, done()), 13_000)), { system: 8000, project: 2000, summary: 3000 });
});

test("A conversation told again to a fresh session, moved from another tool, forked or taken back, holds a note of it and only what came after", () => {
  const items = line(you(900), turn(opened()), step("read", 30_000), says(2000), you(60, { turn: 2 }), turn({ turn: 2, ...opened({ base: 15_000, retold: 2500 }) }), says(400, { turn: 2 }));
  const p = groups(contextParts(items, 15_000 + 2500 + 460));
  assert.deepEqual([p.system, p.files, p.summary], [13_000, undefined, 2500]);
  near(p.answers, 400, 0.05);
  // Its first size has the note in it too, which is none of what the tool always carries.
  const first = learned(line(you(60), turn({ opened: { retold: 2500 } }), says(400)), 17_960, { sent: 17_560, at: 5000 });
  assert.ok(first?.kind === "turn" && Math.abs(first.opened!.base! - 15_000) < 10);
});

test("A session from before any of this was kept: what its messages and steps don't explain is the system and tools, and its instructions are read now", () => {
  const items = line(you(200), turn(), step("read", 6000), says(800));
  const p = by(contextParts(items, 19_000, { files: [{ name: "CLAUDE.md", tokens: 2000 }] }));
  near(p["System and tools"], 10_000, 0.05);
  assert.equal(p["CLAUDE.md"], 2000);
  near(p["Files read"], 6000, 0.05);
  // More in the chat than the tool says it holds: the parts shrink to the total, and nothing goes under nothing.
  assert.equal(sum(contextParts(items, 3000)), 3000);
});

test("A session brought in from another app, whose steps came without their results, has them as not shown in the chat past what a tool usually carries", () => {
  const files = [{ name: "AGENTS.md", tokens: 1000 }];
  const brought = Array.from({ length: 40 }, () => step("exec", 0, { output: undefined, seconds: undefined, title: "Run cat a.ts" }));
  const p = by(contextParts(line(turn(), you(100), ...brought, says(400), you(50, { turn: 2 }), turn({ turn: 2 }), says(100, { turn: 2 })), 173_600, { files }));
  assert.deepEqual([p["System and tools"], p["AGENTS.md"]], [20_000, 1000]);
  near(p["Not shown in the chat"], 152_000, 0.02);
  // One small enough for its prompt and tools to be all of it says nothing of the kind.
  assert.equal(by(contextParts(line(turn(), you(100), ...brought, says(400)), 14_000, { files }))["Not shown in the chat"], undefined);
  // Long results from before their length was kept: their rows hold only the end of them.
  const cut = step("read", 0, { output: "x".repeat(20_000) });
  assert.ok(by(contextParts(line(you(100), turn(), cut, cut, says(400)), 90_000, { files }))["Not shown in the chat"] > 40_000);
  // Steps that ran here and printed nothing hide nothing: what is left is the tool's own, however large (many servers, say).
  const quiet = step("exec", 0, { output: undefined, input: "mkdir a" });
  const own = by(contextParts(line(you(100), turn(), quiet, quiet, says(400)), 60_000, { files }));
  assert.equal(own["Not shown in the chat"], undefined);
  near(own["System and tools"], 58_400, 0.02);
});

test("With no first size known the system and tools never take more than a prompt and tools can weigh, however little the chat holds", () => {
  const files = [{ name: "CLAUDE.md", tokens: 1000 }];
  const few = line(you(10), turn(), says(5));
  const p = by(contextParts(few, 427_100, { files }));
  assert.deepEqual([p["System and tools"], p["CLAUDE.md"], p["Not shown in the chat"]], [20_000, 1000, 406_085]);
  assert.equal(by(contextParts([], 427_100))["System and tools"], 20_000);
  // A small rest may well be all theirs: many MCP servers have tools of tens of thousands.
  assert.deepEqual([by(contextParts(few, 58_015, { files }))["System and tools"], by(contextParts(few, 58_015, { files }))["Not shown in the chat"]], [57_000, undefined]);
  // One known by its first size stands, whatever it is.
  assert.equal(by(contextParts(line(you(10), turn(opened({ base: 90_000 })), says(5)), 90_015))["System and tools"], 88_000);
  // But for a first size no prompt can weigh, which was of more than that: it tells nothing, here or of what a compaction left.
  const late = [you(10), turn({ opened: { base: 427_053, ours: 521, retold: 43, files: [] } }), says(5)];
  const odd = by(contextParts(line(...late), 427_100, { wrote: 5 }));
  assert.deepEqual([odd["System and tools"], odd["Added by Liner Code"], sum(contextParts(line(...late), 427_100))], [20_000, 521, 427_100]);
  assert.ok(odd["Not shown in the chat"] > 406_000);
  assert.equal(learned(line(...late), 427_100, { at: 9000 }), undefined, "it is learned again with every size");
  assert.equal(learned(line(...late, done({ before: 427_100 }), says(5)), 30_000, { sent: 29_990, at: 9000, last: 3500 }), undefined);
});

test("Codex's own messages from the person, sent on word for word past a compaction, count as theirs up to what it keeps", () => {
  const rows = [you(900), turn(opened()), step("read", 30_000), you(600, { turn: 2 }), turn({ turn: 2 }), says(500, { turn: 2 }), done({ kept: 4000 }), you(100, { turn: 3 }), says(200, { turn: 3 })];
  const p = (keepsYours: boolean, used = 14_300) => groups(contextParts(line(...rows), used, { keepsYours }));
  near(p(true).you, 1600, 0.02);
  near(p(true).summary, 2500, 0.02);
  assert.deepEqual([p(false).summary], [4000]);
  // Never more than was kept at all.
  assert.equal(groups(contextParts(line(...rows.map((r) => (r.compact ? done({ kept: 700 }) : r))), 11_000, { keepsYours: true })).summary, undefined);
});

test("A size that falls by half with no word of a compaction is taken for one, and for none where another conversation began or it came back", () => {
  const rows = [you(100), turn(opened()), step("read", 40_000), says(500), you(80, { turn: 2 }), turn({ turn: 2 }), says(200, { turn: 2 })];
  const items = line(...rows);
  const cut = fell(items, 13_300, 50_600, { at: 7500, last: 4500 });
  assert.ok(cut && cut.at === 4500 && Math.abs(cut.kept! - 3020) < 10, JSON.stringify(cut));
  const p = groups(contextParts(items, 13_300, { cut }));
  assert.deepEqual([p.files, p.summary], [undefined, cut.kept]);
  assert.equal(p.system, 8000);
  assert.equal(fell(items, 40_000, 50_600, { at: 7500, last: 4500 }), undefined, "a small fall is no compaction");
  // A session from before its first size was kept: what is left is not told apart, and what was read before is gone all the same.
  const old = line(...rows.map((r) => (r.opened ? turn() : r)));
  assert.deepEqual(fell(old, 13_300, 50_600, { at: 7500, last: 4500 }), { at: 4500 });
  assert.deepEqual(Object.keys(groups(contextParts(old, 13_300, { cut: { at: 4500 } }))), ["system", "you", "answers"]);
  assert.equal(fell(line(...rows.slice(0, 5), turn({ turn: 2, ...opened() }), says(9, { turn: 2 })), 13_300, 50_600, { at: 7500, last: 4500 }), undefined, "a fresh session is a smaller one");
  assert.equal(fell(line(...rows.slice(0, 4), done(), ...rows.slice(4)), 13_300, 50_600, { at: 8500, last: 4500 }), undefined, "one it did say is told by its own line");
  // The size of some other request came between: the next one has it all again.
  near(groups(contextParts(items, 50_900, { cut })).files, 40_000, 0.05);
});

/* ---------- The instructions each tool reads ---------- */

test("The instruction files are those each tool really reads: one a folder for Codex and OpenCode, the person's own for each, and what Claude Code's bring in", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-ctxparts-"));
  const put = (f: string, text = words(40)) => (mkdirSync(join(home, f, ".."), { recursive: true }), writeFileSync(join(home, f), text));
  for (const f of ["p/AGENTS.md", "p/CLAUDE.md", "p/sub/AGENTS.md", "p/sub/AGENTS.override.md", ".codex/AGENTS.md", ".config/opencode/AGENTS.md", "p/docs/more.md", ".hermes/SOUL.md", ".gemini/GEMINI.md"]) put(f);
  put(".claude/CLAUDE.md", "Short answers, please.\n");
  put("p/CLAUDE.md", "Read @docs/more.md and @AGENTS.md first.\n");
  mkdirSync(join(home, "p/.git"));
  const env = { HOME: home };
  const of = (tool: string, cwd = "p/sub", e: NodeJS.ProcessEnv = env) => instructionFiles(tool as ProviderInfo["id"], join(home, cwd), e).map((f) => f.name);
  assert.deepEqual(of("codex"), ["~/.codex/AGENTS.md", "AGENTS.md", "sub/AGENTS.override.md"]);
  assert.deepEqual(of("opencode.api-x"), ["~/.config/opencode/AGENTS.md", "AGENTS.md", "sub/AGENTS.md"]);
  assert.deepEqual(of("opencode", "p", { HOME: home, XDG_CONFIG_HOME: join(home, "none") }), ["~/.claude/CLAUDE.md", "AGENTS.md"], "with none of OpenCode's own, what the person told Claude Code");
  assert.deepEqual(of("claude", "p"), ["~/.claude/CLAUDE.md", "CLAUDE.md", "docs/more.md", "AGENTS.md"]);
  assert.deepEqual(of("antigravity", "p"), ["~/.gemini/GEMINI.md", "AGENTS.md"]);
  assert.deepEqual(of("hermes", "p"), ["~/.hermes/SOUL.md", "AGENTS.md"]);
  assert.deepEqual(of("cursor", "p"), ["AGENTS.md"]);
  near(instructionFiles("codex", join(home, "p"), env)[1].tokens, 40, 0.1);
  // Codex reads 32 KiB of a project's in all.
  put("p/AGENTS.md", words(20_000));
  near(instructionFiles("codex", join(home, "p"), env)[1].tokens, tokensIn(words(20_000).slice(0, 32 * 1024)), 0.02);
});

/* ---------- As the engine runs it ---------- */

/** A session on a tool that says only totals, whose turns do what `next` says. */
function app({ compacts = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "lc-ctxparts-app-"));
  writeFileSync(join(dir, "AGENTS.md"), words(1000));
  const env = { PATH: "/usr/bin:/bin", HOME: dir } as NodeJS.ProcessEnv;
  const store = new Store(join(dir, "home"));
  store.setSettings({ review: false });
  store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: Date.now() });
  const info =(id: string) => ({ id, label: id, available: true, adapter: true, login: "", models: [], supports: { approvals: true, resume: true, effort: true, plan: true, compact: true } }) as unknown as ProviderInfo;
  const saved = { ...providers };
  let next: (sink: TurnSink, text: string) => void | Promise<void> = () => {};
  const asked: string[] = [];
  let n = 0;
  const fake = (id: "codex" | "opencode"): Provider => ({ id, detect: async () => info(id), open: () => ({ turn: async (text: string, sink: TurnSink) => (asked.push(text), sink.session(`${id}-${++n}`), await next(sink, text)), canCompact: () => compacts, update: async () => true, close: () => {} }) }) as unknown as Provider;
  Object.assign(providers, { codex: fake("codex"), opencode: fake("opencode") });
  store.putThread({ id: "t", projectId: "p", title: "x", agent: "@codex:gpt-6.3-astra", status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  const runtime = new Runtime(store, env);
  runtime.providerInfo = [info("codex"), info("opencode")];
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [], put: () => undefined, remove: () => undefined }, terms: {}, logs: {}, proxies: {} } as never);
  const call = <T = SessionInfo>(method: string, params: unknown) => api.call(method as never, params as never) as Promise<T>;
  /** One turn: `size` is what its tool says as each answer ends. */
  const run = async (text: string, f: typeof next) => {
    next = f;
    runtime.send("t", text);
    await until(() => !runtime.isRunning("t") && store.thread("t").status !== "running", "the turn");
  };
  return { store, runtime, call, run, asked, info: async () => (await call("thread.info", { id: "t" })).context!, done: () => (Object.assign(providers, saved), api.updates.stop(), runtime.shutdown()) };
}
const usage = (sink: TurnSink, sent: number, wrote: number) => sink.usage({ contextTokens: sent + wrote, contextSent: sent, contextWindow: 200_000 } as Partial<Usage>);
const tick = (ms = 6) => new Promise((r) => setTimeout(r, ms));

test("A session on a tool that says only its total shows every part, through a compaction, a move to another tool and a message taken back", async () => {
  const x = app();
  try {
    const base = 12_000;
    await x.run(words(300), async (sink) => {
      sink.tool({ key: "r", tool: "shell", toolKind: "exec", title: "Read", input: "cat a.ts", status: "running" });
      usage(sink, base + 300, 10);
      await tick();
      sink.tool({ key: "r", tool: "shell", toolKind: "exec", title: "Read", input: "cat a.ts", output: words(4000), size: { out: words(24_000).length }, status: "done" });
      await tick();
      sink.text(words(500), "a");
      usage(sink, base + 24_310, 500);
    });
    const one = await x.info();
    assert.equal(one.worked, true);
    assert.deepEqual([one.used, one.measured], [base + 24_810, false], "the total is the tool's own");
    assert.equal(sum(one.sources!), one.used);
    const p = groups(one.sources!);
    near(p.files, 24_000, 0.03);
    near(p.you, 300, 0.05);
    near(p.system + p.project, base, 0.01);
    near(by(one.sources!)["AGENTS.md"], 1000, 0.02);
    assert.ok(x.store.timeline("t").some((i) => i.kind === "tool" && i.size?.out === words(24_000).length), "how long the result was isn't kept with its row");

    // Its tool sums the conversation up: the files go, what it kept is the summary.
    await x.run("/compact", (sink) => {
      sink.notice("Compacted.", "c", { compact: { state: "done", by: "person", before: base + 24_810 } });
      sink.usage({ contextTokens: 0 });
    });
    await x.run(words(100), async (sink) => {
      await tick();
      sink.text(words(200), "b");
      usage(sink, base + 3000 + 100, 200);
    });
    const two = await x.info();
    assert.equal(sum(two.sources!), base + 3300);
    const q = groups(two.sources!);
    assert.equal(q.files, undefined, "what was read before the compaction still counts");
    // Codex sends the person's own messages on as they were, so the 300 from before it are theirs and no summary.
    near(q.summary, 2700, 0.02);
    near(q.you, 400, 0.03);

    // Moved to another tool, which is told the conversation as a note.
    await x.call("thread.update", { id: "t", agent: "@opencode:x/y" });
    await x.run(words(50), async (sink, text) => {
      await tick();
      sink.text(words(80), "d");
      usage(sink, 5000 + Math.round(tokensIn(text)), 80);
    });
    const three = groups((await x.info()).sources!);
    near(three.system + three.project, 5000, 0.05);
    assert.ok(three.summary > 100 && three.files === undefined, JSON.stringify(three));
    near(three.you, 50, 0.1);

    // Taken back to before that message: nothing is known until the next answer, and then only what is left counts.
    const last = x.store.timeline("t").findLast((i) => i.kind === "user")!;
    await x.call("thread.rewind", { threadId: "t", itemId: last.id });
    assert.equal(await x.info(), undefined);
    await x.run(words(40), async (sink, text) => {
      await tick();
      sink.text(words(30), "e");
      usage(sink, 5000 + Math.round(tokensIn(text)), 30);
    });
    const four = groups((await x.info()).sources!);
    near(four.system + four.project, 5000, 0.05);
    assert.ok(four.summary > 100, JSON.stringify(four));
  } finally {
    x.done();
  }
});

test("Thinking a tool keeps to itself shows as thinking, and one that sums up older turns without a word leaves a summary all the same", async () => {
  const x = app();
  try {
    await x.run(words(200), async (sink) => {
      sink.tool({ key: "r", tool: "shell", toolKind: "exec", title: "Read", input: "cat a.ts", status: "running" });
      usage(sink, 9200, 6010);
      await tick();
      sink.tool({ key: "r", tool: "shell", toolKind: "exec", title: "Read", input: "cat a.ts", output: words(4000), size: { out: words(20_000).length }, status: "done" });
      await tick();
      sink.text(words(400), "a");
      usage(sink, 9200 + 6010 + 20_000, 2400);
    });
    const one = by((await x.info()).sources!);
    near(one["Thinking"], 8000, 0.03);
    near(one["Files read"], 20_000, 0.03);
    // Its next size is a third of the last one: what was read is gone, and what is left of it is the summary.
    await x.run(words(100), async (sink) => {
      await tick();
      sink.text(words(300), "b");
      usage(sink, 9000 + 2500 + 100, 300);
    });
    const two = await x.info();
    assert.equal(sum(two.sources!), 11_900);
    const p = groups(two.sources!);
    assert.equal(p.files, undefined);
    near(p.summary, 2500, 0.03);
    near(p.answers, 300, 0.05);
  } finally {
    x.done();
  }
});

/** A session on Claude Code's own driver over a stand-in of its SDK, which says no parts, as while no session of it is open. */
function onClaude() {
  const { made: runs, restore } = standIn();
  const x = app();
  // It says how big its window is only as a turn ends.
  x.store.patchThread("t", { agent: "@claude:claude-opus-5-5", usage: { ...emptyUsage(), contextWindow: 200_000 } });
  const model = "claude-opus-5-5";
  const say = async (m: Record<string, unknown>) => (runs[0].emit({ uuid: `u${++made}`, session_id: "s", parent_tool_use_id: null, ...m }), await tick(12));
  /** A request of its goes: `sent` is all it was sent. */
  const asks = (id: string, sent: number) => say(ev(id, { type: "message_start", message: { id, model, usage: { ...zero, input_tokens: sent, output_tokens: 1 } } }));
  const answers = async (id: string, sent: number, content: unknown[], wrote = 1) => {
    await say({ type: "assistant", message: { id, model, content, usage: { ...zero, input_tokens: sent, output_tokens: 1 } } });
    await say(ev(`${id}-d`, { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { ...zero, input_tokens: sent, output_tokens: wrote } }));
  };
  const got = (id: string, text: string) => say({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: text }] } });
  const send = async (text: string) => {
    const n = runs[0]?.sent.length ?? 0;
    x.runtime.send("t", text);
    await until(() => (runs[0]?.sent.length ?? 0) > n, "the message went");
    await tick();
  };
  const ends = async () => {
    runs[0].emit(result({ user_message_uuids: [runs[0].sent.at(-1)!.uuid] }));
    await until(() => !x.runtime.isRunning("t") && x.store.thread("t").status !== "running", "the turn");
  };
  return { ...x, say, asks, answers, got, send, ends, done: () => (x.done(), restore()) };
}

test("Claude Code's compaction in the middle of a turn leaves a summary of the size its next request tells, not the one said with it, and so in the next turn", async () => {
  const x = onClaude();
  try {
    const base = 25_000;
    await x.send(words(300));
    await x.asks("m1", base + 300);
    await x.answers("m1", base + 300, [{ type: "tool_use", id: "r1", name: "Read", input: { file_path: "/a.ts" } }]);
    await x.got("r1", words(120_000));
    await x.asks("m2", base + 120_300);
    // Its size after is of the summary and what goes with it, without its prompt and tools.
    await x.say({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "auto", pre_tokens: base + 120_300, post_tokens: 6000 } });
    const between = (await x.info()).sources!;
    assert.deepEqual(groups(between), { summary: 6000 }, "until the next request the size is of the summary alone");
    await x.asks("m3", base + 6000);
    await x.answers("m3", base + 6000, [{ type: "text", text: words(300) }], 300);
    await x.ends();
    const check = async (you: number, answers: number) => {
      const c = await x.info();
      assert.equal(sum(c.sources!), c.used);
      const p = groups(c.sources!);
      near(p.summary, 6000, 0.02);
      near(p.system, base, 0.02);
      near(p.answers, answers, 0.1);
      if (you) near(p.you, you, 0.1);
      assert.deepEqual([p.tools, p.files], [undefined, undefined], "its size shows as something else");
    };
    await check(0, 300);
    await x.send(words(50));
    await x.asks("m4", base + 6350);
    await x.answers("m4", base + 6350, [{ type: "text", text: words(100) }], 100);
    await x.ends();
    await check(50, 400);
  } finally {
    x.done();
  }
});

test("Once Claude Code cleared its context nothing said or read before counts, and what it always carries stands", async () => {
  const x = onClaude();
  try {
    const base = 25_000;
    await x.send(words(300));
    await x.asks("m1", base + 300);
    await x.answers("m1", base + 300, [{ type: "tool_use", id: "r1", name: "Read", input: { file_path: "/a.ts" } }]);
    await x.got("r1", words(100_000));
    await x.asks("m2", base + 100_300);
    await x.answers("m2", base + 100_300, [{ type: "text", text: "ok" }]);
    await x.ends();
    near(groups((await x.info()).sources!).files, 100_000, 0.03);
    await x.send("/clear");
    await x.say({ type: "conversation_reset", trigger: "clear", new_conversation_id: "c2" });
    await x.ends();
    assert.equal(await x.info(), undefined, "an empty context has no size to show");
    await x.send(words(50));
    await x.asks("m3", base + 50);
    await x.answers("m3", base + 50, [{ type: "text", text: words(100) }], 100);
    await x.ends();
    const c = await x.info();
    const p = groups(c.sources!);
    assert.equal(sum(c.sources!), c.used);
    assert.deepEqual([p.files, p.summary, p.tools], [undefined, undefined, undefined]);
    near(p.system, base, 0.01);
    near(p.you + p.answers, 150, 0.1);
    // Even where the new conversation holds more than the chat shows, nothing from before comes back.
    const items = line(you(100), turn(opened()), step("read", 40_000), says(100), you(60, { turn: 2 }), says(100, { turn: 2 }));
    const odd = groups(contextParts(items, 60_000, { cut: { at: 4500, kept: 0, cleared: true }, wrote: 100 }));
    assert.deepEqual([odd.files, odd.summary], [undefined, undefined]);
  } finally {
    x.done();
  }
});

test("After a typed /compact on a tool with none of its own, and where a session it was to resume is gone, no old size stands for the conversation that begins next", async () => {
  const x = app({ compacts: false });
  try {
    const full = async (sink: TurnSink) => {
      sink.tool({ key: "r", tool: "shell", toolKind: "exec", title: "Read", input: "cat a.ts", output: words(4000), size: { out: words(120_000).length }, status: "done" });
      await tick();
      sink.text(words(500), "a");
      usage(sink, 132_300, 500);
    };
    await x.run(words(300), full);
    await x.run("/compact", () => assert.fail("a tool with no /compact is sent one"));
    assert.equal(x.store.thread("t").usage.contextTokens, undefined);
    assert.equal(await x.info(), undefined);
    let meanwhile: unknown = "not asked";
    await x.run(words(50), async (sink) => {
      await tick();
      meanwhile = await x.info();
      sink.text(words(50), "b");
      usage(sink, 14_000, 50);
    });
    assert.equal(meanwhile, undefined, "the old total shows while the first answer is on its way");
    assert.ok(groups((await x.info()).sources!).system < 14_000);
    // The tool lost its session: the turn goes again, to a new one.
    await x.run(words(20), full);
    let gone = false;
    await x.run(words(30), async (sink) => {
      if (!gone) throw ((gone = true), new ResumeFailed("no such session"));
      await tick();
      meanwhile = await x.info();
      sink.text(words(50), "c");
      usage(sink, 14_000, 50);
    });
    assert.deepEqual([gone, meanwhile], [true, undefined]);
  } finally {
    x.done();
  }
});

test("What fails in working out the parts stops no turn and no answer: a .git that leads to itself, and anything else that throws", async () => {
  const x = app();
  const said = console.error;
  const written: unknown[] = [];
  console.error = (...a: unknown[]) => void written.push(a);
  try {
    symlinkSync(".git", join(x.store.project("p").path, ".git"));
    await x.run(words(30), async (sink) => (await tick(), sink.text("hi", "a"), usage(sink, 13_000, 1)));
    assert.equal(x.asked.length, 1, "the turn never reached its tool");
    assert.deepEqual(x.store.timeline("t").filter((i) => i.kind === "error"), []);
    assert.equal(sum((await x.info()).sources!), 13_001);
    assert.deepEqual(written, []);
    // Whatever it is: as a message goes out, as a size comes in, and as the pop-up asks.
    const rt = x.runtime as unknown as { envFor: (p: string) => NodeJS.ProcessEnv; seesPictures: (id: string) => boolean };
    const env = rt.envFor.bind(rt);
    const sees = rt.seesPictures.bind(rt);
    rt.envFor = (p) => (/goesOut/.test(new Error().stack ?? "") ? assert.fail("as it goes out") : env(p));
    rt.seesPictures = () => assert.fail("as it is worked out");
    await x.call("thread.update", { id: "t", agent: "@opencode:x/y" });
    await x.run(words(40), async (sink) => (await tick(), sink.text("yes", "b"), usage(sink, 14_000, 1)));
    assert.equal(x.asked.length, 2);
    assert.equal(x.store.thread("t").status, "done");
    const c = await x.info();
    assert.deepEqual([c.used, c.sources], [14_001, undefined], "the tool's total stands with no parts");
    assert.ok(written.some((a) => /as it goes out/.test(String((a as unknown[])[1]))) && written.some((a) => /as it is worked out/.test(String((a as unknown[])[1]))), "nothing is written down of it");
    rt.seesPictures = sees;
  } finally {
    console.error = said;
    x.done();
  }
});

test("What Liner Code puts around a message is told apart from the person's own words", async () => {
  const x = app();
  try {
    await x.run("hello there", async (sink) => (await tick(), sink.text("hi", "a"), usage(sink, 9000, 1)));
    const t = x.store.timeline("t").find((i) => i.kind === "turn")!;
    assert.ok(t.kind === "turn" && t.opened && t.sent, "nothing of what went out is kept");
    assert.ok(t.opened.ours! >= 0 && t.opened.files!.some((f) => f.name === "AGENTS.md"));
    near(t.opened.base, 9000, 0.02);
    // The next turn goes on in the same conversation.
    await x.run("and more", async (sink) => (await tick(), sink.text("ok", "b"), usage(sink, 9020, 1)));
    const all = x.store.timeline("t").filter((i) => i.kind === "turn");
    assert.deepEqual(all.map((i) => i.kind === "turn" && Boolean(i.opened)), [true, false]);
  } finally {
    x.done();
  }
});

test("Asked again with nothing new the parts are the same ones, and a session of thousands of steps is worked out in a moment", () => {
  const rows: Row[] = [you(200), turn(opened())];
  for (let i = 0; i < 6000; i++) rows.push(i % 10 ? step("read", 1500, { size: { out: 60_000 } }) : says(200));
  const items = line(...rows);
  const files = () => assert.fail("the files are read though they were kept as it began");
  const t0 = performance.now();
  const one = contextPartsOf(items, 900_000, { at: 1e12, files });
  const took = performance.now() - t0;
  assert.ok(took < 3000, `${Math.round(took)} ms`);
  assert.equal(contextPartsOf(items, 900_000, { at: 1e12, files }), one);
  assert.notEqual(contextPartsOf(items, 900_001, { at: 1e12, files }), one);
  const t1 = performance.now();
  contextPartsOf(items, 900_002, { at: 1e12, files });
  assert.ok(performance.now() - t1 < 250, "every step is weighed again though none changed");
});

/* ---------- What the drivers say ---------- */

test("OpenCode's driver says what was sent apart from the answer, how long a cut result was, and a picture by a word rather than its bytes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-ctxparts-oc-"));
  const m = await mockOpenCode();
  const d = await OpenCodeDaemon.connect(m.url, m.password);
  try {
    const s = new OpenCodeServerSession(baseOpts(dir), async () => d);
    s.settleMs = 0;
    const seen: ToolUpdate[] = [];
    const used: Partial<Usage>[] = [];
    m.hooks.prompt = (sid, _body, res) => {
      m.json(res, 200, { data: { id: "in_1" } });
      m.emit("session.execution.started", { sessionID: sid });
      m.emit("session.tool.called", { sessionID: sid, id: "c1", name: "read", input: { path: "a.ts" } });
      m.emit("session.tool.success", { sessionID: sid, id: "c1", name: "read", content: [{ type: "text", text: "x".repeat(50_000) }] });
      m.emit("session.tool.called", { sessionID: sid, id: "c2", name: "read", input: { path: "a.png" } });
      m.emit("session.tool.success", { sessionID: sid, id: "c2", name: "read", content: [{ type: "text", text: "Image read" }, { type: "file", uri: `data:image/png;base64,${"QUJD".repeat(9000)}`, mime: "image/png" }] });
      m.emit("session.step.ended", { sessionID: sid, tokens: { input: 900, output: 40, reasoning: 60, cache: { read: 8000, write: 100 } } });
      m.emit("session.execution.succeeded", { sessionID: sid });
      return true;
    };
    const r = recorder();
    const sink = { ...r.sink, tool: (u: ToolUpdate) => void seen.push(u), usage: (u: Partial<Usage>) => void used.push(u) } as TurnSink;
    await s.turn("go", sink, new AbortController().signal);
    s.close();
    const last = (k: string) => seen.findLast((u) => u.key === k)!;
    assert.deepEqual(last("c1").size, { out: 50_000 });
    assert.deepEqual([last("c2").output, last("c2").size], ["Image read\n[image (image/png)]", { pictures: 1 }]);
    const said = used.find((u) => u.contextTokens)!;
    assert.deepEqual([said.contextTokens, said.contextSent], [9100, 9000]);
  } finally {
    d.shutdown();
    await m.close();
  }
});

test("Codex's driver says what was sent apart from the answer, how long a command's output was up to what its model reads, and how long a patch is", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-ctxparts-cx-"));
  const bin = join(dir, "codex");
  writeFileSync(bin, `#!/usr/bin/env node
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
const note = (method, params) => send({ method, params: { threadId: "root", turnId: "t1", ...params } });
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\\n")) >= 0; ) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.method === "initialize") send({ id: m.id, result: {} });
    else if (m.method === "thread/start" || m.method === "thread/resume") send({ id: m.id, result: { thread: { id: "root" } } });
    else if (m.method === "turn/start") {
      send({ id: m.id, result: { turn: { id: "t1" } } });
      note("turn/started", { turn: { id: "t1" } });
      const run = (id, n) => note("item/completed", { item: { type: "commandExecution", id, command: "npm test", status: "completed", exitCode: 0, aggregatedOutput: "x".repeat(n) } });
      run("c1", 30000);
      run("c2", 900000);
      run("c3", 100);
      note("item/completed", { item: { type: "fileChange", id: "f1", status: "completed", changes: [{ path: "a.ts", kind: { type: "add" }, diff: "+".repeat(1234) }] } });
      note("thread/tokenUsage/updated", { tokenUsage: { total: { inputTokens: 9000, cachedInputTokens: 0, outputTokens: 500, totalTokens: 9500 }, last: { inputTokens: 9000, cachedInputTokens: 0, outputTokens: 500, totalTokens: 9500 }, modelContextWindow: 258400 } });
      note("turn/completed", { turn: { id: "t1", status: "completed", items: [] } });
    } else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`);
  chmodSync(bin, 0o755);
  const s = new CodexServerSession({ cwd: dir, model: "gpt-6.3-astra", effort: "medium", access: "edits", soul: "", guard: true, env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir, CODEX_HOME: dir } } as OpenOptions);
  const seen: ToolUpdate[] = [];
  const used: Partial<Usage>[] = [];
  const r = recorder();
  try {
    await s.turn("go", { ...r.sink, tool: (u: ToolUpdate) => void seen.push(u), usage: (u: Partial<Usage>) => void used.push(u) } as TurnSink, new AbortController().signal);
  } finally {
    await s.close();
  }
  const last = (k: string) => seen.findLast((u) => u.key === k)!;
  assert.deepEqual([last("c1").size, last("c2").size, last("c3").size, last("f1").size], [{ out: 30_000 }, { out: 40_000 }, undefined, { in: 1234 }]);
  const said = used.find((u) => u.contextTokens)!;
  assert.deepEqual([said.contextTokens, said.contextSent], [9500, 9000]);
});

test("An ACP agent's driver says how long a cut log and a cut result were, and how many pictures came back", async () => {
  const out = JSON.stringify("x".repeat(9000));
  const { open } = fakeAgent({
    prompt: `
      up({ sessionUpdate: "tool_call", toolCallId: "log", title: "npm test", kind: "execute", status: "in_progress", rawInput: { command: "npm test" } });
      for (let i = 0; i < 8; i++) up({ sessionUpdate: "tool_call_update", toolCallId: "log", _meta: { terminal_output: { terminal_id: "log", data: ${out} } } });
      up({ sessionUpdate: "tool_call_update", toolCallId: "log", status: "completed", _meta: { terminal_exit: { terminal_id: "log", exit_code: 0 } } });
      up({ sessionUpdate: "tool_call", toolCallId: "read", title: "Read a.ts", kind: "read", status: "completed", content: [{ type: "content", content: { type: "text", text: ${out}.repeat(5) } }] });
      up({ sessionUpdate: "tool_call", toolCallId: "shot", title: "Look", kind: "read", status: "completed", content: [{ type: "content", content: { type: "image", mimeType: "image/png", data: "QUJD" } }] });
      up({ sessionUpdate: "tool_call", toolCallId: "small", title: "Read b.ts", kind: "read", status: "completed", content: [{ type: "content", content: { type: "text", text: "short" } }] })`,
  });
  const s = open();
  const r = acpRecorder();
  try {
    await s.turn("go", r.sink, new AbortController().signal);
  } finally {
    await s.close();
  }
  const size = (k: string) => r.tools.findLast((u) => u.key === k)?.size;
  assert.deepEqual([size("log"), size("read"), size("shot"), size("small")], [{ out: 72_000 }, { out: 45_000 }, { pictures: 1 }, undefined]);
});

test("Claude Code's driver says what was sent apart from the answer, and how long a cut result was", async () => {
  const { made: runs, restore } = standIn();
  try {
    const s = claude.open(opts());
    const tools: ToolUpdate[] = [];
    const r = claudeRecorder();
    const turned = s.turn("Read it.", { ...r.sink, tool: (u: ToolUpdate) => void tools.push(u) } as TurnSink, new AbortController().signal);
    await until(() => runs[0]?.sent.length === 1, "the message went");
    runs[0].emit(ev("u1", { type: "message_start", message: { id: "m1", model: "claude-opus-5-5", usage: { ...zero, input_tokens: 7000, cache_read_input_tokens: 5000, output_tokens: 3 } } }));
    runs[0].emit({ type: "assistant", uuid: "a1", session_id: "s", parent_tool_use_id: null, message: { id: "m1", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "/a.ts" } }], usage: zero } });
    runs[0].emit({ type: "user", parent_tool_use_id: null, uuid: "r1", session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "x".repeat(60_000) }] } });
    runs[0].emit(result({ user_message_uuids: [runs[0].sent[0].uuid] }));
    await turned;
    s.close();
    const said = r.r.used.find((u) => u.contextTokens)!;
    assert.deepEqual([said.contextTokens, said.contextSent], [12_003, 12_000]);
    assert.deepEqual(tools.findLast((u) => u.key === "t1")?.size, { out: 60_000 });
  } finally {
    restore();
  }
});
