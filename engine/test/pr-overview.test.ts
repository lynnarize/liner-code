/*
  The Pull request surface's Overview (ui/src/app/pr-over.ts, PrOver.tsx; board Main, lit sheets, 2026-12-12): its facts
  are said only from what the app knows, the Reviewer's findings come in two groups, a finding opens to the lines it names,
  and the pull request's words are cut to their first paragraph. Run with `node --test engine/test/pr-overview.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Finding } from "../../contracts/src/index.ts";
import { branchFact, branchFactOfPr, checksFact, checksOfCard, checksOfInbox, checksOfPr, findingGroups, inboxIssueFacts, inboxPrFacts, firstParagraph, peekRange, rangeSaid, reviewCount, reviewerFact, shared, whereSaid } from "../../ui/src/app/pr-over.ts";

const app = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const f = (severity: Finding["severity"], note: string, line?: number): Finding => ({ file: "src/tides.js", severity, note, ...(line ? { line } : {}) });

test("The Checks fact says a failure first, then what still runs, then how many passed, and is absent with no checks", () => {
  assert.equal(checksFact([]), undefined);
  assert.deepEqual(checksFact([{ id: "a", label: "test", state: "passed" }, { id: "b", label: "lint", state: "passed" }]), { word: "2 passed", tone: "ok", state: "passed" });
  assert.deepEqual(checksFact([{ id: "a", label: "test", state: "passed" }, { id: "b", label: "lint", state: "queued" }]), { word: "1 running", state: "running" });
  assert.deepEqual(checksFact([{ id: "a", label: "test", state: "failed" }, { id: "b", label: "lint", state: "running" }]), { word: "1 failed", tone: "danger", state: "failed" });
  assert.deepEqual(checksOfPr([{ name: "build", state: "skipped" }, { name: "test", state: "pending", detail: "CI" }]), [
    { id: "0:build", label: "build", state: "skipped", detail: undefined },
    { id: "1:test", label: "test", state: "running", detail: "CI" },
  ]);
});

test("A skipped check stays skipped, is never counted as passed, and checks that were all skipped say so in no tone", () => {
  const picked = checksOfPr([{ name: "test", state: "pass" }, { name: "lint", state: "pass" }, { name: "deploy", state: "skipped" }]);
  assert.equal(picked[2].state, "skipped", "a skipped GitHub check draws as passed");
  assert.deepEqual(checksFact(picked), { word: "2 passed", tone: "ok", state: "passed" }, "a skipped check is counted as passed");
  assert.deepEqual(checksFact(checksOfPr([{ name: "deploy", state: "skipped" }, { name: "docs", state: "skipped" }])), { word: "2 skipped", state: "skipped" });
  assert.deepEqual(checksFact(checksOfPr([{ name: "test", state: "fail" }, { name: "deploy", state: "skipped" }])), { word: "1 failed", tone: "danger", state: "failed" });
  // The session's card marks a skipped one passed with "Skipped" as its result (Pr.tsx's watch): the Overview reads it as skipped.
  assert.deepEqual(checksOfCard([{ id: "0:deploy", label: "deploy", state: "passed", result: "Skipped" }, { id: "1:test", label: "test", state: "passed", result: "3 passed" }]), [
    { id: "0:deploy", label: "deploy", state: "skipped", result: undefined },
    { id: "1:test", label: "test", state: "passed", result: "3 passed" },
  ]);
  assert.match(app("PrOver.tsx"), /skipped: "skipped" \} as const;/, "the checks card has no skipped step mark");
  assert.match(app("PrOver.tsx"), /skipped: "Skipped" \};/, "the checks card doesn't say Skipped");
});

test("A finding's well reads the file each time it opens: two at once share one read, and nothing is kept after it settles", async () => {
  const out = new Map<string, Promise<string>>();
  let reads = 0;
  const start = () => (reads++, Promise.resolve(`text ${reads}`));
  const a = shared(out, "t|src/tides.js", start);
  const b = shared(out, "t|src/tides.js", start);
  assert.equal(a, b, "two wells opened together read twice");
  assert.equal(await a, "text 1");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(out.size, 0, "a settled read is still kept");
  assert.equal(await shared(out, "t|src/tides.js", start), "text 2", "a well opened later shows the file as it was read before");
  await new Promise((r) => setTimeout(r, 0));
  // A read that fails is let go too, so the next opening asks again.
  const failed = shared(out, "t|gone.js", () => Promise.reject(new Error("gone")));
  await assert.rejects(failed);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(out.size, 0);
  assert.doesNotMatch(app("PrOver.tsx"), /const read = new Map/, "the wells still keep every file read for the window's life");
});

test("The Overview's number shows only once there is one, the author sits on the branch line, and its words are read again on Look again and after a failed read", () => {
  const over = app("PrOver.tsx");
  assert.match(over, /\{number \? \(\s*<span className="lc-pov-num"/, "an empty number badge is drawn before the pull request exists");
  assert.match(over, /\{by && <span className="lc-pov-by">by \{by\}<\/span>\}/);
  const pr = app("Pr.tsx");
  assert.match(pr, /by=\{shown\.author\}/);
  assert.match(pr, /by=\{pr\?\.author\}/);
  assert.match(pr, /const key = `\$\{wordsOf\}:\$\{n\}`;/, "Look again doesn't read the words again");
  assert.match(pr, /\}, \[visible, wordsOf, thread\.projectId, n\]\);/);
  assert.match(pr, /\.catch\(\(\) => \{\}\);/, "a failed read is stored and blocks the next");
});

test("The Branch fact is unknown until the branch has been read, then says clashes, how far behind, or up to date", () => {
  assert.equal(branchFact({ looked: false, conflicts: 0, landed: 0, base: "main" }), undefined, "before the first read it is not up to date, only unknown");
  assert.deepEqual(branchFact({ looked: true, conflicts: 0, landed: 0, base: "main" }), { word: "Up to date", tone: "ok" });
  assert.deepEqual(branchFact({ looked: true, conflicts: 0, landed: 3, base: "main" }), { word: "3 behind main" });
  assert.deepEqual(branchFact({ looked: true, conflicts: 2, landed: 3, base: "main" }), { word: "2 conflicts", tone: "warn" });
  // A pull request picked from "#N": GitHub says only whether it merges cleanly, and nothing once it is closed or merged.
  assert.deepEqual(branchFactOfPr({ state: "OPEN", mergeable: "CONFLICTING" }), { word: "Conflicts", tone: "warn" });
  assert.deepEqual(branchFactOfPr({ state: "OPEN", mergeable: "MERGEABLE" }), { word: "Merges cleanly", tone: "ok" });
  assert.equal(branchFactOfPr({ state: "OPEN", mergeable: "UNKNOWN" }), undefined);
  assert.equal(branchFactOfPr({ state: "MERGED", mergeable: "MERGEABLE" }), undefined);
});

test("The Reviewer's verdict and count use the turn foot's words: reading, blockers, notes, nothing to note", () => {
  assert.deepEqual(reviewerFact({ status: "running", findings: [] }), { word: "Reading" });
  assert.deepEqual(reviewerFact({ status: "blocked", findings: [f("blocking", "a"), f("note", "b")] }), { word: "1 blocker", tone: "warn" });
  assert.deepEqual(reviewerFact({ status: "passed", findings: [f("note", "a"), f("note", "b")] }), { word: "2 notes" });
  assert.deepEqual(reviewerFact({ status: "passed", findings: [] }), { word: "Passed", tone: "ok" });
  assert.equal(reviewCount({ status: "blocked", findings: [f("blocking", "a"), f("note", "b"), f("note", "c")] }), "1 blocker, 2 notes");
  assert.equal(reviewCount({ status: "passed", findings: [] }), "nothing to note");
  assert.equal(reviewCount({ status: "running", findings: [] }), "reading");
});

test("The findings come in two groups, blockers first, and an empty group is left out", () => {
  const g = findingGroups([f("note", "n1"), f("blocking", "b1"), f("note", "n2")]);
  assert.deepEqual(g.map((x) => [x.label, x.list.map((y) => y.note)]), [["Blockers", ["b1"]], ["Notes", ["n1", "n2"]]]);
  assert.deepEqual(findingGroups([f("note", "n1")]).map((x) => x.label), ["Notes"]);
  assert.deepEqual(findingGroups([]), []);
});

test("A finding opens to the lines it names with two on each side, inside the file, and a long range keeps its first lines", () => {
  assert.deepEqual(peekRange(30, 18), { from: 16, to: 20, hotFrom: 18, hotTo: 18 });
  assert.deepEqual(peekRange(30, 17, 19), { from: 15, to: 21, hotFrom: 17, hotTo: 19 });
  assert.deepEqual(peekRange(3, 1, 3), { from: 1, to: 3, hotFrom: 1, hotTo: 3 }, "the file's own ends bound it");
  const long = peekRange(500, 10, 200)!;
  assert.equal(long.hotTo - long.hotFrom + 1, 14, "a long range shows at most 14 named lines");
  assert.ok(long.to - long.from + 1 <= 18);
  assert.equal(peekRange(10, 12), undefined, "a line the file no longer has opens nothing");
  assert.equal(whereSaid({ file: "src/tides.js", line: 17, endLine: 19 }), "src/tides.js:17–19");
  assert.equal(whereSaid({ file: "src/tides.js", line: 18 }), "src/tides.js:18");
  assert.equal(whereSaid({ file: "README.md" }), "README.md");
  assert.equal(rangeSaid(17, 19), "L17–19");
  assert.equal(rangeSaid(18, 18), "L18");
});

test("A pull request's words are cut to their first paragraph, past a template's comments and headings", () => {
  assert.equal(firstParagraph(undefined), "");
  assert.equal(firstParagraph("<!-- Say what it does -->\n## Summary\n\nAfter the day's last high tide,\n`nextHigh` returns tomorrow's first.\n\n## Tests\nnpm test"), "After the day's last high tide, `nextHigh` returns tomorrow's first.");
  assert.equal(firstParagraph("## Summary\nFixes the wrap.\n\nMore."), "Fixes the wrap.");
  const long = firstParagraph("word ".repeat(200), 50);
  assert.ok(long.endsWith("…") && long.length <= 51, "a long paragraph is cut at a word");
});

test("The Overview sits over the card's sections, takes the card's Checks section, and its facts and lines come from what the app has", () => {
  const card = app("PrCard.tsx");
  assert.match(card, /\{checks\.length > 0 && !over && \(/, "the card still lists its checks a second time under the Overview");
  assert.match(card, /over \? over\(\{ \.\.\.said, checks, conflicts: open, landed: landed\.length, looked, note: noteNode \}\)/);
  const pr = app("Pr.tsx");
  assert.match(pr, /import "\.\/pr-over\.css";/);
  assert.match(pr, /rpc\("worklists\.pr", \{ projectId: thread\.projectId, number: wordsOf \}\)/, "the summary is not the pull request's own words");
  const over = app("PrOver.tsx");
  assert.match(over, /rpc\("fs\.read", \{ threadId, path: file \}\)/, "a finding's lines are not read from the session's folder");
  assert.match(over, /<span className="lc-chip">/, "a fact is not the spec's chip");
  assert.doesNotMatch(over + app("pr-over.css"), /dotted|dashed/, "the Overview draws a dotted or dashed line");
});

test("An Inbox pull request's facts come from its row alone: how it stands, its checks with the failing count of all, your review, a fork, its size and when it moved", () => {
  const base: Parameters<typeof inboxPrFacts>[0] = { state: "open", mine: false, reviewRequested: true, files: 9, additions: 342, deletions: 58, checks: { passed: 5, failed: 1, pending: 0 } };
  assert.deepEqual(inboxPrFacts(base, { when: "5 hours ago" }), [
    { name: "Status", mark: "pr", word: "Open", tone: "ok" },
    { name: "Checks", word: "1 of 6 failing", tone: "danger", mark: "failed" },
    { name: "Review", word: "Review requested", tone: "warn", mark: "review" },
    { name: "Changes", word: "9 files", add: 342, del: 58 },
    { name: "Updated", word: "5 hours ago", mark: "clock" },
  ]);
  const said = (o: Partial<typeof base>, fork?: boolean) => inboxPrFacts({ ...base, ...o }, { when: "now", fork });
  assert.deepEqual(said({ checks: { passed: 5, failed: 0, pending: 0 } })[1], { name: "Checks", word: "5 passed", tone: "ok", mark: "passed" });
  assert.deepEqual(said({ checks: { passed: 2, failed: 0, pending: 3 } })[1], { name: "Checks", word: "3 running", mark: "running" });
  assert.ok(!said({ checks: undefined }).some((f) => f.name === "Checks"), "no checks, no Checks fact");
  assert.deepEqual(said({ mine: true }).find((f) => f.name === "Review"), { name: "Review", word: "Yours", mark: "you" });
  assert.ok(!said({ reviewRequested: false }).some((f) => f.name === "Review"), "a review not asked of you says nothing, as the row's badge doesn't");
  assert.ok(!said({ state: "merged" }).some((f) => f.name === "Review"), "a merged one no longer waits on your review");
  assert.deepEqual(said({ state: "merged" })[0], { name: "Status", mark: "pr", word: "Merged", tone: "merged" });
  assert.equal(said({ state: "merged" }).at(-1)?.name, "Merged");
  assert.deepEqual(said({}, true).find((f) => f.name === "Branch"), { name: "Branch", word: "From a fork", mark: "fork" });
  assert.ok(!said({}).some((f) => f.name === "Branch"), "the branch and base are the head's line, so no fact says them again");
});

test("An issue's facts say how it stands, that it is yours and when it moved, and its comments are counted once, in the Comments card", () => {
  assert.deepEqual(inboxIssueFacts({ state: "open", assignedToMe: true }, { when: "yesterday" }), [
    { name: "Status", word: "Open", tone: "ok", mark: "issue" },
    { name: "Assigned", word: "To you", tone: "warn", mark: "you" },
    { name: "Updated", word: "yesterday", mark: "clock" },
  ]);
  assert.deepEqual(inboxIssueFacts({ state: "closed", assignedToMe: false }, { when: "2 days ago" }).map((f) => f.name), ["Status", "Closed"]);
  assert.ok(!inboxIssueFacts({ state: "open", assignedToMe: false }, { when: "x" }).some((f) => /comment/i.test(f.name)));
});

test("The Inbox's checks keep their own words and pages in the Overview's states: a pending one that started runs, one that hasn't waits", () => {
  const got = checksOfInbox([{ name: "lint", state: "fail", url: "https://x/1" }, { name: "Linux", workflow: "CI", state: "pending", startedAt: 1 }, { name: "Deploy", state: "pending" }, { name: "Docs", state: "skipped" }], (c) => `said ${c.name}`);
  assert.deepEqual(got.map((k) => [k.label, k.state, k.detail, k.url]), [["lint", "failed", "said lint", "https://x/1"], ["CI · Linux", "running", "said Linux", undefined], ["Deploy", "queued", "said Deploy", undefined], ["Docs", "skipped", "said Docs", undefined]]);
});

test("The panel's Overview and the Inbox's detail draw with the same parts: the head, the facts row, the card with a head and the checks card", () => {
  const over = app("PrOver.tsx");
  for (const part of ["OverHead", "OverFacts", "OverCard", "ChecksCard"]) assert.match(over, new RegExp(`export function ${part}\\(`), `${part} is not shared`);
  assert.match(over, /<OverHead title=\{title\} number=\{number \? `#\$\{number\}` : undefined\}/, "the panel's Overview doesn't draw its head with the shared part");
  assert.match(over, /<OverFacts facts=\{facts\} \/>/);
  const inbox = app("Inbox.tsx");
  assert.match(inbox, /import \{ ChecksCard, OverCard, OverFacts, OverHead, type OverFact \} from "\.\/PrOver";/);
  assert.match(inbox, /<OverFacts facts=\{factsOf\(inboxPrFacts\(pr, /, "the Inbox's pull request doesn't say its facts as the Overview does");
  assert.match(inbox, /factsOf\(inboxIssueFacts\(issue, /, "an issue doesn't say its facts as the Overview does");
  assert.match(inbox, /<ChecksCard\s+checks=\{checksOfInbox\(ordered, /);
  assert.match(inbox, /<OverCard label="Liner Security"[^\n]*end=\{<ScanChip verb="Check" target=\{target\} \/>\}>/, "Liner Security's Check is not in its card's head");
  assert.match(inbox, /<OverHead title=\{issue\.title\} number=\{issue\.key\} mark=\{<I\.issue size=\{12\} \/>\}/, "an issue's number wears the pull request's mark");
  // The facts' row wraps at the detail's narrowest width rather than clipping.
  assert.match(app("pr-over.css"), /\.lc-pov-facts \{[^}]*flex-wrap: wrap;/);
});
