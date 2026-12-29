/*
  Inbox without a page (ui/src/app/worklists-logic.ts): the two groups and their order, what counts as needing you, the
  unread marks and the foot's blue dot, a row's first line and tags, a check's line, Fix in a session's brief, and the
  usage ring at the sidebar's foot across every tool.
  Run with `node --test engine/test/inbox-page.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { IssueItem, PrItem, ToolLimits } from "../../contracts/src/index.ts";
import { checkSaid, checksInOrder, fixBrief, footRing, groupInbox, inboxNews, inboxIssue, inboxMatches, inboxPr, inboxPrKey, inboxTags, inboxWhere, isUnread, listEmptyWords, needsYou, parseSearch, postsWhere, repoOf, tookWords } from "../../ui/src/app/worklists-logic.ts";

const pr = (o: Partial<PrItem>): PrItem => ({ projectId: "fs", project: "foreshore", host: "github", number: 1, title: "A change", url: "https://github.com/o/foreshore/pull/1", state: "open", author: "devon", mine: false, reviewRequested: false, branch: "liner/a", base: "main", additions: 1, deletions: 0, files: 1, labels: [], updatedAt: 0, ...o });
const issue = (o: Partial<IssueItem>): IssueItem => ({ projectId: "fs", project: "foreshore", tracker: "github", key: "#1", number: 1, title: "Something is wrong", url: "https://github.com/o/foreshore/issues/1", state: "open", author: "kai", assignedToMe: false, labels: [], comments: 0, updatedAt: 0, ...o });

test("Needs you holds a review asked of you and an issue assigned to you, newest first; everything else follows", () => {
  const items = [
    inboxPr(pr({ number: 131, reviewRequested: true, updatedAt: 10 })),
    inboxPr(pr({ number: 129, mine: true, reviewRequested: true, updatedAt: 50 })),
    inboxIssue(issue({ number: 48, key: "#48", assignedToMe: true, updatedAt: 30 })),
    inboxIssue(issue({ number: 40, key: "#40", assignedToMe: true, state: "closed", updatedAt: 40 })),
    inboxPr(pr({ number: 26, reviewRequested: true, state: "merged", updatedAt: 60 })),
  ];
  const g = groupInbox(items);
  assert.deepEqual(g.map((x) => x.name), ["Needs you", "Everything else"]);
  assert.deepEqual(g[0].items.map((i) => i.key), ["issue:fs##48", "pr:fs#131"]);
  assert.equal(needsYou(items[1]), false, "your own pull request never waits on your review");
  assert.equal(needsYou(items[3]), false, "a closed issue no longer needs you");
  assert.equal(needsYou(items[4]), false, "a merged pull request no longer needs you");
  assert.deepEqual(groupInbox([items[1]]).map((x) => x.name), ["Everything else"], "an empty group is left out");
  assert.equal(inboxPrKey("fs", 131), "pr:fs#131");
});

test("Inbox opens on the lists its name on the rail was worked out from, and says on All when they couldn't be read", () => {
  const src = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
  const store = src("worklists-store.ts");
  assert.match(store, /export const keptOpen = \(\) => \(\{ pr: \(prs \?\? \[\]\)\.map\(inboxPr\), issue: \(issues \?\? \[\]\)\.map\(inboxIssue\), whole: prs !== null && issues !== null \}\);/);
  const page = src("Inbox.tsx");
  assert.match(page, /const \[kept\] = useState\(keptOpen\);\s*const \[work, setWork\] = useState<[^\n]*>\(kept\);/, "it opens with none of what its name goes by");
  assert.match(page, /const none = noneSays\(on, \{ whole: kept\.whole, asking: !workRead \|\| looking, failed: workRead\?\.failed \}\);/);
  assert.match(page, /\{none\.words\} \{none\.why\}[\s\S]{0,200}onClick=\{lookAgain\}/);
  // A read of everything counts even when a filter was picked while it was on its way: no other read says what waits.
  assert.ok(page.indexOf("if (whole && nth === wholeReads.current) {") < page.indexOf("        if (!live) return;"));
});

test("The sorts order pull requests by size and issues by comments, ties by the newest", () => {
  const items = [inboxPr(pr({ number: 1, additions: 5, updatedAt: 1 })), inboxPr(pr({ number: 2, additions: 500, updatedAt: 2 })), inboxIssue(issue({ number: 3, key: "#3", comments: 9, updatedAt: 3 }))];
  assert.deepEqual(groupInbox(items, "size")[0].items.map((i) => i.key), ["pr:fs#2", "pr:fs#1", "issue:fs##3"]);
  assert.deepEqual(groupInbox(items, "comments")[0].items.map((i) => i.key), ["issue:fs##3", "pr:fs#2", "pr:fs#1"]);
  assert.deepEqual(groupInbox(items, "number")[0].items.map((i) => i.key), ["issue:fs##3", "pr:fs#2", "pr:fs#1"]);
});

test("The search reads the same words on pull requests and issues, and drafts find no issue", () => {
  const a = inboxPr(pr({ number: 131, title: "Debounce the tide feed", labels: [{ name: "perf" }] }));
  const b = inboxIssue(issue({ number: 48, key: "#48", title: "The tide table hides", labels: [{ name: "bug" }] }));
  assert.deepEqual([a, b].filter((i) => inboxMatches(i, parseSearch("tide"))).length, 2);
  assert.deepEqual([a, b].filter((i) => inboxMatches(i, parseSearch("label:bug"))).map((i) => i.key), ["issue:fs##48"]);
  assert.deepEqual([a, b].filter((i) => inboxMatches(i, parseSearch("#131"))).map((i) => i.key), ["pr:fs#131"]);
  assert.deepEqual([a, b].filter((i) => inboxMatches(i, parseSearch("is:draft"))), []);
});

test("A row is unread until opened, and again once it changes; the foot's dot is something that needs you and is unread", () => {
  const asked = pr({ number: 131, reviewRequested: true, updatedAt: 100 });
  const it = inboxPr(asked);
  assert.equal(isUnread(it, {}), true);
  assert.equal(isUnread(it, { [it.key]: 100 }), false);
  assert.equal(isUnread(inboxPr({ ...asked, updatedAt: 120 }), { [it.key]: 100 }), true, "a new push or comment makes it unread again");
  assert.equal(inboxNews([asked], [], {}), true);
  assert.equal(inboxNews([asked], [], { [it.key]: 100 }), false, "read, it is no longer news");
  assert.equal(inboxNews([pr({ number: 2, updatedAt: 5 })], [], {}), false, "unread but not yours to look at");
  assert.equal(inboxNews(null, [issue({ assignedToMe: true, updatedAt: 3 })], {}), true, "an issue assigned to you is news too");
  assert.equal(inboxNews(null, null, {}), false);
});

test("A row's first line and tags say where it is and why it's yours, as board Main draws them", () => {
  assert.equal(inboxWhere(inboxPr(pr({ number: 131 }))), "Pull request · foreshore #131");
  assert.equal(inboxWhere(inboxPr(pr({ number: 131 })), "Liner · foreshore"), "Pull request · Liner · foreshore #131");
  assert.equal(inboxWhere(inboxIssue(issue({ key: "#48" }))), "Issue · foreshore #48");
  assert.equal(inboxWhere(inboxIssue(issue({ tracker: "linear", key: "LIN-12", project: "Liner Code" }))), "Linear · LIN-12");
  const tags = (p: Partial<PrItem>) => inboxTags(inboxPr(pr(p))).map((t) => t.text);
  assert.deepEqual(tags({ reviewRequested: true, additions: 64, deletions: 12, checks: { passed: 4, failed: 1, pending: 0, failing: ["Linux"] } }), ["Review requested", "+64 −12", "1 check failing"]);
  assert.deepEqual(tags({ mine: true, additions: 2108, deletions: 640, checks: { passed: 4, failed: 0, pending: 0 } }), ["Yours", "+2,108 −640", "Checks passed"]);
  assert.deepEqual(tags({ mine: true, state: "merged", additions: 1, deletions: 1, checks: { passed: 1, failed: 0, pending: 0 } }), ["Yours", "Merged", "+1 −1"], "a merged one's checks no longer matter");
  assert.deepEqual(inboxTags(inboxIssue(issue({ assignedToMe: true }))).map((t) => t.text), ["Assigned"]);
});

test("A check's line says how it ended and how long it took; failing ones come first", () => {
  const at = 1_000_000;
  assert.equal(checkSaid({ name: "Linux", state: "fail", startedAt: at, completedAt: at + 252_000 }), "Failed · 4m 12s");
  assert.equal(checkSaid({ name: "Deps", state: "pass", startedAt: at, completedAt: at + 22_000 }), "Passed · 22s");
  assert.equal(checkSaid({ name: "Docs", state: "skipped" }), "Skipped");
  assert.equal(checkSaid({ name: "Deploy", state: "pending" }), "Waiting");
  assert.equal(checkSaid({ name: "Deploy", state: "pending", startedAt: at }, at + 65_000), "Running · 1m 05s");
  assert.equal(tookWords(3_780_000), "1h 3m");
  assert.deepEqual(checksInOrder([{ name: "a", state: "pass" }, { name: "b", state: "fail" }, { name: "c", state: "skipped" }, { name: "d", state: "pending" }]).map((c) => c.name), ["b", "d", "a", "c"]);
});

test("Fix in a session names the pull request, the failing check and the end of its log", () => {
  const b = fixBrief(pr({ number: 131, title: "Debounce the tide feed", branch: "debounce", base: "main" }), "Linux", "FAIL test/a.test.ts\n  expected 1, got 2");
  assert.match(b, /^Pull request #131, "Debounce the tide feed": debounce into main\./);
  assert.match(b, /Its check "Linux" failed\./);
  assert.match(b, /```\nFAIL test\/a\.test\.ts\n  expected 1, got 2\n```/);
  assert.match(b, /Don't push, comment or merge unless I ask\./);
  assert.doesNotMatch(fixBrief(pr({}), "Linux", "  "), /log/, "no log, no log part");
});

test("Where a pull request or issue lives comes from its address", () => {
  assert.equal(repoOf("https://github.com/lynnarize/foreshore/pull/131"), "lynnarize/foreshore");
  assert.equal(repoOf("https://github.com/lynnarize/foreshore/issues/48"), "lynnarize/foreshore");
  assert.equal(repoOf("https://linear.app/team/issue/LIN-12"), undefined);
});

test("An empty Inbox says pull requests or issues in one phrase", () => {
  assert.deepEqual(listEmptyWords({ noun: "pull request or issue", nouns: "pull requests or issues", query: "", total: 3, state: "open", from: "" }), { title: "No open pull requests or issues" });
  assert.equal(listEmptyWords({ noun: "pull request or issue", nouns: "pull requests or issues", query: "zzz", total: 3, state: "open", from: "" }).line, "All 3 open pull requests or issues are hidden by this search.");
});

test("The ring at the sidebar's foot is the busiest window of any tool that reports one, amber from 80%", () => {
  const now = 1_000_000;
  const limits = [
    { provider: "claude", label: "Claude Code", windows: [{ label: "5-hour window", usedPercent: 38.4, kind: "session", minutes: 300 }, { label: "Weekly, Opus", usedPercent: 84, kind: "weekly", minutes: 10080 }], at: 0 },
    { provider: "codex", label: "Codex", windows: [{ label: "5-hour window", usedPercent: 12, minutes: 300 }], at: 0 },
  ] as ToolLimits[];
  assert.deepEqual(footRing(limits, now), { pct: 84, tip: "Claude Code: 84% of the weekly limit used", high: true, tool: "claude" });
  assert.equal(footRing([], now), null);
  assert.equal(footRing([{ provider: "x", label: "X", windows: [], at: 0 }] as unknown as ToolLimits[], now), null, "a tool with no windows reports no limit");
  // A window whose reset has passed is empty until the tool is asked again.
  const reset = [{ provider: "codex", label: "Codex", windows: [{ label: "5-hour window", usedPercent: 99, resetsAt: now - 1, minutes: 300 }, { label: "Weekly", usedPercent: 20, kind: "weekly", minutes: 10080 }], at: 0 }] as ToolLimits[];
  assert.equal(footRing(reset, now)?.pct, 20);
});

test("In the Demo the answer box and its toast say nothing is posted, rather than GitHub as you", () => {
  assert.deepEqual(postsWhere("GitHub", "through gh", true), { via: "In the Demo nothing is posted", posted: "In the Demo nothing is posted" });
  assert.deepEqual(postsWhere("GitHub", "through gh"), { via: "Posts to GitHub as you, through gh", posted: "On GitHub, as you" });
  assert.deepEqual(postsWhere("Linear", "through your Linear key"), { via: "Posts to Linear through your Linear key", posted: "On Linear" });
  // Both details know the Demo by its Sample project, and the box says postsWhere's words in both places.
  const inbox = readFileSync(new URL("../../ui/src/app/Inbox.tsx", import.meta.url), "utf8");
  assert.match(inbox, /const demo = useEngine\(\(s\) => s\.projects\.some\(\(p\) => p\.id === pr\.projectId && isSampleProject\(p\)\)\);/);
  assert.match(inbox, /const demo = allProjects\.some\(\(p\) => p\.id === issue\.projectId && isSampleProject\(p\)\);/);
  assert.equal(inbox.match(/demo=\{demo\}/g)?.length, 2, "a detail doesn't tell its answer box it's the Demo");
  assert.match(inbox, /const where = postsWhere\(host, via, demo\);/);
  assert.match(inbox, /\{ description: where\.posted \}/);
  assert.match(inbox, /<span className="lc-ibx-ans-via">\{where\.via\}<\/span>/);
  assert.doesNotMatch(inbox, /`On \$\{host\}, as you`|as you, \$\{via\}/, "the box still words where it posts itself");
});

test("In Review mode ⌘Enter posts nothing, so a review is always Approve or Request changes pressed; in Comment mode it posts the comment", () => {
  const inbox = readFileSync(new URL("../../ui/src/app/Inbox.tsx", import.meta.url), "utf8");
  const key = inbox.slice(inbox.indexOf('if (e.key === "Enter" && (e.metaKey || e.ctrlKey))'), inbox.indexOf('if (e.key === "Escape")'));
  assert.ok(key.length > 0, "the answer box's ⌘Enter");
  assert.match(key, /if \(!reviewing\) post\(""\);/);
  assert.doesNotMatch(key, /approve/, "no keystroke approves");
});

test("The Inbox's detail says each thing once: the size and the checks are facts, not also at the author line's end or beside Summary and Files, and the number is the head's, not the top line's", () => {
  const inbox = readFileSync(new URL("../../ui/src/app/Inbox.tsx", import.meta.url), "utf8");
  const pr = inbox.slice(inbox.indexOf("function PrDetailColumn("), inbox.indexOf("function MergeButton("));
  assert.doesNotMatch(pr, /counted\.long|lc-wl-checks/, "the checks' count still stands beside Summary and Files");
  assert.doesNotMatch(pr, /className="lc-ibx-size"/, "the size still stands at the author line's end");
  assert.doesNotMatch(pr, /label=\{`\$\{repoOf\(pr\.url\) \?\? pr\.project\} #\$\{pr\.number\}`\}/, "the top line still says the number the head says");
  assert.match(pr, /label=\{repoOf\(pr\.url\) \?\? pr\.project\}/);
  assert.match(pr, /<Segmented size="sm" aria-label="Summary or files"/, "Summary and Files went");
  // Every action is still there: Check out, the merge and its other ways, Fix in a session, the answer box's review.
  for (const words of ["Check out", "<MergeButton", "Other ways to merge", "Fix in a session", 'agentWord="Review with an agent"', "onReview="]) assert.ok(pr.includes(words), `${words} went from the detail`);
  const issue = inbox.slice(inbox.indexOf("function IssueDetailColumn("), inbox.indexOf("function AnswerBox("));
  assert.doesNotMatch(issue, /plural\(issue\.comments, "comment"\)/, "an issue's comments are counted twice");
  assert.match(issue, /onClick=\{\(\) => onPr\(issue\.projectId, n\)\}/, "an issue's linked pull request no longer opens here");
  assert.match(issue, /agentWord="Start a session on it"/);
  assert.doesNotMatch(inbox, /className="lc-ibx-sec"/, "a section is still a grey name over bare rows rather than a card");
});

test("On your own pull request neither Approve nor Request changes can be pressed, as GitHub refuses both from its author", () => {
  const inbox = readFileSync(new URL("../../ui/src/app/Inbox.tsx", import.meta.url), "utf8");
  const box = inbox.slice(inbox.indexOf("function AnswerBox("));
  const asks = box.slice(box.indexOf("<button", box.indexOf("{reviewing ? (")), box.indexOf('onClick={() => post("request-changes")}'));
  assert.match(asks, /disabled=\{Boolean\(posting\) \|\| !has \|\| mine\}/);
});

test("A pull request whose details couldn't be read says so under Files rather than reading for ever", () => {
  const inbox = readFileSync(new URL("../../ui/src/app/Inbox.tsx", import.meta.url), "utf8");
  const pr = inbox.slice(inbox.indexOf("function PrDetailColumn("), inbox.indexOf("function MergeButton("));
  assert.match(pr, /\(\) => live && setFullFailed\(true\)/, "a failed read of the pull request is still dropped");
  assert.match(pr, /fullFailed \? \(/);
});
