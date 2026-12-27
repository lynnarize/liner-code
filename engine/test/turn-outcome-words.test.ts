/*
  How the app says a turn's outcome (Thread.problem, retry, emptyTurns): a session's row in its own words (session-state.ts
  endWords, which SideList.tsx rowWords says), the same kind words in Settings › Archive and on the timeline (contracts
  PROBLEM_WORDS), and the failed turn's error that adds the kind, the exit code and the folded stderr. The words run here for
  real; the drawing is read from the source as written. Run with `node --test engine/test/turn-outcome-words.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { ProblemKind, Thread } from "../../contracts/src/index.ts";
import { emptyUsage, PROBLEM_WORDS } from "../../contracts/src/index.ts";
import { endWords } from "../../ui/src/app/session-state.ts";
import { rowLine } from "../../ui/src/app/side-folders.ts";
import { previewOf } from "../../ui/src/app/settings/archive-list.ts";
import { KIND_WORDS } from "../src/problems.ts";

const read = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const t = (more: Partial<Thread> = {}): Thread => ({ id: "s", projectId: "p", title: "s", agent: "forge", status: "done", access: "edits", turns: 2, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });
const at = (ms: number) => `T${ms}`;
const problem = (kind: ProblemKind, more: Partial<NonNullable<Thread["problem"]>> = {}) => ({ kind, message: "It failed.", at: 1, ...more });
/**
  The most a row's words may be, in letters: a row's second line is 200px at the sidebar's usual 256 (12px text), which
  "Stopped: the sign-in was refused" and "Stopped: the provider throttled it" fill to 188px and 186px in the dev build;
  longer ones were cut with an ellipsis there.
*/
const ROW_MAX = 34;

test("An errored session's row says the kind of failure in plain words, in red, and the plain words when no kind is known", () => {
  assert.deepEqual(endWords(t({ status: "error", problem: problem("auth") }), at), { text: "Stopped: the sign-in was refused", tone: "danger" });
  assert.deepEqual(endWords(t({ status: "error", problem: { ...problem("auth"), tool: "opencode.api-deepseek" } as never }), at), { text: "Stopped: its key was refused", tone: "danger" }, "an endpoint has a key and no sign-in");
  assert.deepEqual(endWords(t({ status: "error", problem: problem("rate-limit") }), at), { text: "Stopped: the provider throttled it", tone: "danger" });
  assert.deepEqual(endWords(t({ status: "error", problem: problem("runner", { exitCode: 3 }) }), at), { text: "Stopped: the agent tool failed", tone: "danger" });
  assert.deepEqual(endWords(t({ status: "error", problem: problem("unknown") }), at), { text: "Ran into a problem", tone: "danger" });
  assert.deepEqual(endWords(t({ status: "error" }), at), { text: "Ran into a problem", tone: "danger" }, "a session from before problems were kept");
  // A problem left on a session whose later turn ended (stopped, say) isn't its state any more.
  assert.equal(endWords(t({ status: "done", stopped: true, problem: problem("network") }), at), undefined);
});

test("A limited session on a computer that tries again says when and which try, or that it gave up; without one, when its plan reopens", () => {
  assert.deepEqual(endWords(t({ status: "limited", retry: { at: 5, n: 2, of: 6 } }), at), { text: "Limit hit, try 2 of 6 at T5", tone: "warn" });
  assert.deepEqual(endWords(t({ status: "limited", retry: { at: 5, n: 6, of: 6, gaveUp: true } }), at), { text: "Limit hit, gave up after 6 tries", tone: "warn" });
  assert.deepEqual(endWords(t({ status: "limited", retry: { at: 5, n: 1, of: 1, gaveUp: true } }), at), { text: "Limit hit, gave up after 1 try", tone: "warn" });
  assert.deepEqual(endWords(t({ status: "limited", limit: { message: "", until: 9, provider: "claude" } }), at), { text: "Hit its plan's limit, back at T9", tone: "warn" });
  assert.deepEqual(endWords(t({ status: "limited" }), at), { text: "Hit its plan's limit", tone: "warn" });
  // An API endpoint has no plan: it is the model's own limit.
  assert.equal(endWords(t({ status: "limited", agent: "@opencode.api-deepseek:deepseek-v4" }), at)!.text, "Hit its model's limit");
  for (const agent of ["@opencode:opencode-go/kimi-k3", "@cursor:auto", "forge"]) assert.equal(endWords(t({ status: "limited", agent }), at)!.text, "Hit its plan's limit", agent);
});

test("A session whose turns came back empty says the model may be throttled, in amber, and not while a turn runs", () => {
  assert.deepEqual(endWords(t({ emptyTurns: 2 }), at), { text: "Came back empty: throttled?", tone: "warn" });
  assert.equal(endWords(t({ status: "running", emptyTurns: 2 }), at), undefined);
  assert.equal(endWords(t({ emptyTurns: 0 }), at), undefined);
  // Its row keeps the words and their amber, and reads as live, as a problem's or a limit's does.
  assert.deepEqual(rowLine(t({ emptyTurns: 1 }), { text: "Came back empty: throttled?", tone: "warn" }, { busy: false, mark: "done", here: "This computer" }), { sign: "limit", text: "Came back empty: throttled?", tone: "warn" });
});

test("Every row's words fit the row at the sidebar's usual width", () => {
  const long = () => "14:05";
  const kinds: ProblemKind[] = ["auth", "rate-limit", "network", "timeout", "model", "runner", "unknown"];
  const said = [
    ...kinds.map((k) => endWords(t({ status: "error", problem: problem(k) }), long)!.text),
    endWords(t({ status: "limited", retry: { at: 5, n: 2, of: 6 } }), long)!.text,
    endWords(t({ status: "limited", retry: { at: 5, n: 6, of: 6, gaveUp: true } }), long)!.text,
    endWords(t({ emptyTurns: 3 }), long)!.text,
  ];
  for (const s of said) assert.ok(s.length <= ROW_MAX, `"${s}" is ${s.length} long`);
});

test("The row, Settings › Archive and the timeline name a failure in the same words", () => {
  // The sidebar's words come from endWords, and the timeline's line from the engine's KIND_WORDS, which are the contracts' own.
  assert.match(read("SideList.tsx"), /const ended = endWords\(t, \(at\) => clock\(at, o\.now\)\);\s*if \(ended\) return ended;/);
  for (const k of Object.keys(PROBLEM_WORDS) as ProblemKind[]) assert.equal(KIND_WORDS[k], PROBLEM_WORDS[k]);
  assert.equal(KIND_WORDS.unknown, "unknown");
  // Archive's preview says the kind after the tool's own words.
  const p = previewOf(t({ status: "error", turns: 1, problem: problem("timeout", { message: "No answer in 600s." }) }), [], 1);
  assert.equal(p.why, "At turn 1, before the model said anything: No answer in 600s (it took too long).");
  assert.doesNotMatch(read("settings/archive-list.ts"), /const KIND_WORDS/, "Archive keeps words of its own");
});

test("The failed turn's error adds its kind and exit code at the row's end, and what the tool wrote last folded under it", () => {
  const tl = read("Timeline.tsx");
  // Only the session's latest turn, only while the session is in error from it, and only one place in that turn.
  assert.match(tl, /return t\?\.status === "error" \? t\.problem : undefined;/);
  assert.match(tl, /const failed = problem && latest !== undefined \? failedAt\(items\) : undefined;/);
  assert.match(tl, /latest=\{latestIn\(list, newest\)\}/, "every turn is told it is the latest");
  assert.match(tl, /return items\.findLast\(\(x\) => x\.kind === "error"\) \?\? items\.findLast\(\(x\) => x\.kind === "notice" && x\.text\.startsWith\("This turn failed \("\)\);/);
  assert.match(tl, /<ErrorText message=\{it\.message\} problem=\{it === failed \? problem : undefined\} \/>/);
  assert.match(tl, /<ErrorCard threadId=\{threadId\} it=\{it\} problem=\{it === failed \? problem : undefined\} \/>/);
  // The kind and the exit code are the note at the row's end, unless the card already says who refused.
  assert.match(tl, /note \?\?= problem && problemNote\(problem\);/);
  assert.match(tl, /p\.exitCode !== undefined && `exit code \$\{p\.exitCode\}`/);
  // stderr is a details the person opens, under the error or under the engine's own line when the tool said nothing.
  assert.match(tl, /\{problem\?\.stderr && <ProblemTail stderr=\{problem\.stderr\} \/>\}/);
  assert.match(tl, /<details className="lc-error-tail">/);
  assert.match(tl, /else if \(it\.kind === "notice" && it === failed && problem\?\.stderr\)/);
  assert.doesNotMatch(tl, /<details className="lc-error-tail" open/, "the stderr opens by itself");
});
