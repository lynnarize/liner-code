/*
  The Inbox's one list (ui/src/app/inbox-list.ts): what waits for you, under which tab, in which order, how many, what an answer
  pressed in a row sends, and how the list keeps still under the pointer. The page itself is Inbox.tsx and InboxWaits.tsx; the
  pull requests and issues it opens are inbox-page.test.ts's. Run with `node --test engine/test/inbox-list.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { AwayView, Bot, BotGroup, BotPlan, BotRoutine, BotTask, IssueItem, Item, PrItem, Thread } from "../../contracts/src/index.ts";
import { askTitle, awayWords, cardTitle, COMMAND_MAX, countNeedsYou, EARLIER_MAX, EARLIER_MS, emptyWords, heldRows, inboxRows, inTab, lastWords, noneSays, PRESS_SETTLE, pressCounts, rowAskOf, shownTabs, tabCounts, worthSaying, type InboxState, type WaitRow } from "../../ui/src/app/inbox-list.ts";
import { cardAskOf } from "../../ui/src/app/card-live-logic.ts";
import { askingChats } from "../../ui/src/app/rail-rules.ts";
import { botLine, botState } from "../../ui/src/app/bots/words.ts";
import { weekFrom } from "../../contracts/src/wakes.ts";
import { statusKind } from "../../ui/src/app/session-state.ts";
import { inboxIssue, inboxPr } from "../../ui/src/app/worklists-logic.ts";

const src = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const NOW = 1_800_000_000_000;
const MIN = 60_000;
const thread = (id: string, o: Partial<Thread> = {}) => ({ id, projectId: "p", title: `Session ${id}`, agent: "@claude:x", status: "idle", access: "ask", turns: 2, usage: {}, createdAt: 0, updatedAt: NOW - 10 * MIN, ...o }) as Thread;
const bot = (id: string, o: Partial<Bot> = {}) => ({ id, name: id[0].toUpperCase() + id.slice(1), face: { shape: "round", tint: "navy" }, job: "Watches the build", threadId: `th_${id}`, projectId: `p_${id}`, ...o }) as Bot;
const chat = (id: string, o: Partial<Thread> = {}) => thread(`th_${id}`, { bot: id, ...o });
const task = (id: string, o: Partial<BotTask> = {}) => ({ id, botId: "keel", key: id, title: id, brief: "", projectId: "p", state: "done", createdAt: 0, ...o }) as BotTask;
const state = (o: Partial<InboxState> = {}): InboxState => ({ threads: [], chats: [], bots: [], botTasks: [], botPlans: [], botTalks: [], botRoutines: [], botGroups: [], ...o });
const stops = (s: InboxState) => ({ talks: s.botTalks, routines: s.botRoutines, now: NOW });
const pr = (o: Partial<PrItem>) => inboxPr({ projectId: "p", project: "foreshore", host: "github", number: 1, title: "A change", url: "", state: "open", author: "mara", mine: false, reviewRequested: true, branch: "b", base: "main", additions: 1, deletions: 0, files: 1, labels: [], updatedAt: NOW - 60 * MIN, ...o } as PrItem);
const issue = (o: Partial<IssueItem>) => inboxIssue({ projectId: "p", project: "foreshore", tracker: "github", key: "#4", number: 4, title: "Wrong", url: "", state: "open", author: "kai", assignedToMe: true, labels: [], comments: 0, updatedAt: NOW - 90 * MIN, ...o } as IssueItem);
const keys = (rows: readonly WaitRow[]) => rows.map((r) => r.key);
const item = (o: Record<string, unknown>) => ({ id: "i1", turn: 2, at: NOW, ...o }) as unknown as Item;
const approval = (o: Record<string, unknown> = {}) => item({ kind: "approval", tool: "Bash", title: "Run it", risk: "medium", fields: [{ label: "Command", value: "npm install" }], state: "asking", ...o });
const question = (o: Record<string, unknown> = {}) => item({ kind: "question", state: "asking", questions: [{ question: "Now or later?", options: [{ label: "Now" }, { label: "Later", description: "At nine" }] }], ...o });
const waiting = thread("w", { status: "waiting", unread: true, asking: { text: "Run npm install?" } });

test("What needs you comes first, then everything else that is new, each the newest first, and what you have seen after them", () => {
  const s = state({
    threads: [
      thread("old-ask", { status: "waiting", updatedAt: NOW - 50 * MIN }),
      thread("fresh", { unread: true, updatedAt: NOW - MIN }),
      thread("new-ask", { status: "waiting", unread: true, updatedAt: NOW - 20 * MIN }),
      thread("read", { updatedAt: NOW - 30_000 }),
      thread("ready", { updatedAt: NOW - 15 * MIN, toReview: 3, work: { botId: "keel", taskId: "t1" } }),
      thread("works", { status: "running", updatedAt: NOW }),
    ],
    chats: [chat("quill", { unread: true, updatedAt: NOW - 5 * MIN })],
    bots: [bot("keel"), bot("quill")],
    botTasks: [task("t1", { threadId: "ready" })],
  });
  const rows = inboxRows(s, { work: [pr({ number: 7 }), issue({}), pr({ number: 8, reviewRequested: false })] }, NOW);
  assert.deepEqual(keys(rows), ["session:new-ask", "session:old-ask", "session:fresh", "bot:quill", "session:ready", "pr:p#7", "issue:p##4", "session:read"]);
  assert.deepEqual(rows.filter((r) => r.seen).map((r) => r.key), ["session:read"], "only what you have seen is under Earlier");
});

test("Each tab counts what waits in it, All counts every new row, and what you have seen is in no count", () => {
  const s = state({
    threads: [thread("a", { status: "waiting" }), thread("b", { status: "error" }), thread("c", { status: "limited" }), thread("r", { pr: { number: 3, url: "", state: "OPEN", checks: { state: "passed" } } as Thread["pr"] }), thread("f", { unread: true }), thread("seen")],
    chats: [chat("gull", { status: "waiting" }), chat("quill", { unread: true })],
    bots: [bot("gull"), bot("quill")],
  });
  const rows = inboxRows(s, { work: [pr({}), pr({ number: 2 }), issue({})], read: { "pr:p#2": NOW } }, NOW);
  assert.deepEqual(tabCounts(rows), { all: 9, needs: 4, ready: 1, bots: 1, pr: 1, issue: 1 }, "All has one more than its tabs: a session that only finished");
  assert.deepEqual(keys(inTab(rows, "ready")), ["session:r"], "a pull request that passed its checks is ready, by the row's own mark");
  assert.deepEqual(inTab(rows, "pr").map((r) => [r.key, Boolean(r.seen)]), [["pr:p#1", false], ["pr:p#2", true]], "one you read stays, under Earlier");
  assert.deepEqual(keys(inTab(rows, "all")), keys(rows));
});

test("A session that asks and has work ready is one row, under Needs you, and is ready again once you answered", () => {
  const t = thread("x", { status: "waiting", toReview: 2, work: { botId: "keel", taskId: "t1" }, unread: true });
  const s = state({ threads: [t], bots: [bot("keel")], chats: [chat("keel")], botTasks: [task("t1", { threadId: "x" })] });
  const rows = inboxRows(s, {}, NOW).filter((r) => r.kind === "session");
  assert.deepEqual(rows.map((r) => [r.key, r.tab]), [["session:x", "needs"]]);
  const after = inboxRows({ ...s, threads: [{ ...t, status: "idle" }] }, {}, NOW).filter((r) => r.kind === "session");
  assert.deepEqual(after.map((r) => [r.key, r.tab]), [["session:x", "ready"]], "the same row, under Ready");
  const all = keys(inboxRows(s, {}, NOW));
  assert.equal(new Set(all).size, all.length);
});

test("Ready is a bot's work only you can land: not landed work, work that only read, nor work still going", () => {
  const w = (o: Partial<Thread>, k: Partial<BotTask> = {}) => inboxRows(state({ threads: [thread("x", { toReview: 2, work: { botId: "keel", taskId: "t1" }, ...o })], botTasks: [task("t1", { threadId: "x", ...k })] }), {}, NOW).map((r) => r.tab);
  assert.deepEqual(w({}), ["ready"]);
  assert.deepEqual(w({}, { landed: { at: NOW, files: 2 } }), []);
  assert.deepEqual(w({}, { pushed: { at: NOW, branch: "b", origin: "o", files: 2 } }), []);
  assert.deepEqual(w({ work: { botId: "keel", taskId: "t1", reads: true } }), []);
  assert.deepEqual(w({ status: "running" }), []);
  assert.deepEqual(w({ archived: true }), []);
  assert.deepEqual(w({ snoozedUntil: NOW + MIN }), []);
});

test("The number in Inbox's name on the rail is the number of rows under Needs you, and counts sessions as the Dock does", () => {
  const plan = { id: "g", name: "Release", leadId: "gull", members: [], state: "plan", threadId: "th_g", plan: { id: "pl", rows: [] } } as unknown as BotGroup;
  const s = state({
    threads: [thread("a", { status: "waiting" }), thread("b", { status: "error" }), thread("held", { status: "waiting", held: "review" }), thread("put", { status: "waiting", done: true }), thread("arch", { status: "waiting", archived: true }), thread("news", { unread: true }), thread("new", { turns: 0 })],
    chats: [chat("gull", { status: "waiting" }), chat("keel", { status: "waiting" }), chat("gone", { status: "waiting" }), thread("th_g", { room: "g", bot: "gull" }), chat("quill", { unread: true })],
    bots: [bot("gull"), bot("keel", { lives: { on: "s", name: "harbor", state: "gone" } as unknown as Bot["lives"] }), bot("gone", { retired: 1 } as unknown as Partial<Bot>), bot("quill")],
    botGroups: [plan],
  });
  const rows = inTab(inboxRows(s, {}, NOW, true), "needs");
  assert.deepEqual(keys(rows).sort(), ["bot:gull", "group:g", "session:a", "session:b"]);
  assert.equal(countNeedsYou(s, NOW, true), rows.length);
  // Group chats are switched off in the app (contracts GROUPS_ON): a saved one that asked is no row and no number.
  assert.deepEqual(keys(inTab(inboxRows(s, {}, NOW), "needs")).sort(), ["bot:gull", "session:a", "session:b"]);
  assert.equal(countNeedsYou(s, NOW), 3);
  assert.equal(rows.filter((r) => r.kind === "session").length, s.threads.filter((t) => statusKind(t, NOW) === "needs").length);
  assert.equal(countNeedsYou(state(), NOW), 0);
});

test("What a bot asks on a card in its chat is one row under Needs you as well: which model its work should use, a skill it offers, what the bots it makes should think with, the teammates it once suggested", () => {
  const ask = task("k", { botId: "cove", state: "line", title: "Fix the login", ask: { why: "stronger" } } as unknown as Partial<BotTask>);
  const s = state({
    bots: [bot("cove"), bot("pilot", { skillAsk: "Release checklist" }), bot("quill", { teamAsk: true }), bot("gull", { makeAsk: "Threads X Scout" }), bot("keel"), bot("away", { teamAsk: true, lives: { on: "s", name: "harbor", state: "gone" } as unknown as Bot["lives"] })],
    chats: ["cove", "pilot", "quill", "gull", "keel", "away"].map((id) => chat(id)),
    botTasks: [ask],
  });
  const rows = inTab(inboxRows(s, {}, NOW), "needs");
  assert.deepEqual(keys(rows).sort(), ["bot:cove", "bot:gull", "bot:pilot", "bot:quill"], "a bot that waits for a press on a card was missing");
  assert.equal(countNeedsYou(s, NOW), rows.length);
  assert.deepEqual(askingChats(s.chats, s.bots, [], s.botTasks, s.botPlans, stops(s)).map((c) => c.id).sort(), rows.map((r) => r.threadId).sort(), "the Dock's number is another one");
  const says = (id: string) => cardTitle(s.bots.find((b) => b.id === id)!, s.chats.find((c) => c.id === `th_${id}`), s.botTasks, s.botPlans, stops(s));
  assert.equal(says("cove"), "Cove asks: A stronger model?");
  assert.equal(says("pilot"), "Pilot asks: Make “Release checklist” a skill?");
  assert.equal(says("quill"), "Quill asks: Make the bots I suggest?");
  assert.equal(says("gull"), "Gull asks: Which model for Threads X Scout?");
  assert.equal(says("keel"), undefined);
  // Two things at once are still one row, and a question in its chat is said before a card.
  const both = { ...s, chats: s.chats.map((c) => (c.id === "th_cove" ? ({ ...c, status: "waiting" } as Thread) : c)) };
  assert.equal(countNeedsYou(both, NOW), 4);
  assert.equal(cardTitle(both.bots[0], both.chats[0], both.botTasks, both.botPlans, stops(both)), undefined);
});

test("A plan that waits for Start is one row under Needs you, never twice with a question of the same bot, and work that is ready to land is only under Ready", () => {
  const plan = (id: string, botId: string, o: Partial<BotPlan> = {}): BotPlan => ({ id, botId, projectId: "p", rows: [{ who: "bot", botId: "pilot", title: "Add a week view", brief: "" }], state: "asking", at: NOW, updatedAt: NOW, ...o }) as BotPlan;
  const work = thread("w1", { toReview: 3, turns: 2, work: { botId: "pilot", taskId: "t1" }, worktree: { path: "/w", branch: "b" } } as Partial<Thread>);
  const s = state({
    threads: [work],
    bots: [bot("cove"), bot("keel"), bot("quill"), bot("pilot"), bot("later"), bot("away", { lives: { on: "s", name: "harbor", state: "gone" } as unknown as Bot["lives"] })],
    chats: [chat("cove"), chat("keel", { status: "waiting", asking: { text: "Which day?" } }), chat("quill", { unread: true }), chat("pilot", { turns: 0 }), chat("later", { turns: 0 }), chat("away")],
    botPlans: [plan("p1", "cove"), plan("p2", "keel"), plan("p3", "quill", { state: "started", ended: NOW }), plan("p4", "later", { state: "later" }), plan("p5", "away")],
    botTasks: [task("t1", { botId: "pilot", key: "g-p3-pilot", planId: "p3", planIn: "quill", threadId: "w1" })],
  });
  const rows = inboxRows(s, {}, NOW);
  assert.deepEqual(keys(inTab(rows, "needs")).sort(), ["bot:cove", "bot:keel"]);
  assert.deepEqual(keys(inTab(rows, "ready")), ["session:w1"]);
  assert.deepEqual(keys(inTab(rows, "bots")), ["bot:quill"], "what Quill's plan left to land counted a second time");
  assert.equal(countNeedsYou(s, NOW), 2);
  assert.deepEqual(askingChats(s.chats, s.bots, [], s.botTasks, s.botPlans, stops(s)).map((c) => c.id).sort(), ["th_cove", "th_keel"]);
  assert.equal(cardTitle(s.bots[0], s.chats[0], s.botTasks, s.botPlans, stops(s)), "Cove has a plan: who does what");
  assert.equal(cardTitle(s.bots[1], s.chats[1], s.botTasks, s.botPlans, stops(s)), undefined, "its question is said before its plan");
  // The plan is read before it starts, so the row only opens the chat.
  assert.doesNotMatch(src("InboxWaits.tsx"), /botPlans?\.start|"bots\.plan/);
});

test("From bots holds what a bot wrote that you haven't read and the last time away; a bot's own work never says it finished as well", () => {
  const view: AwayView = { from: NOW - 200 * MIN, to: NOW - 60 * MIN, lanes: [], tokens: 0, rows: [{ at: 1, botId: "cove", kind: "result", text: "Week view: done", threadId: "th_cove" }, { at: 2, botId: "gone", kind: "posted", text: "Morning check: all fine." }] };
  const s = state({ threads: [thread("w", { unread: true, work: { botId: "cove", taskId: "t9" } })], bots: [bot("cove"), bot("quiet")], chats: [chat("cove", { unread: true }), chat("quiet", { turns: 0 })] });
  assert.deepEqual(inboxRows(s, { away: { view, seen: false } }, NOW).map((r) => [r.key, r.tab]), [["bot:cove", "bots"], ["away", "bots"]]);
  const seen = inboxRows(s, { away: { view, seen: true } }, NOW).find((r) => r.key === "away");
  assert.equal(seen?.seen, true, "once a chat shows its card it is under Earlier");
  assert.equal(seen?.threadId, "th_cove", "Read opens a bot that is there");
  assert.match(awayWords(view).title, /^While you were away: Morning check: all fine, and 1 more$/);
  assert.equal(inboxRows({ ...s, bots: [] , chats: [] }, { away: { view, seen: false } }, NOW).some((r) => r.key === "away"), false, "with no bot there is no such row");
});

test("While you were away opens the chat that has its card, once one of them took it", () => {
  // Keel did the newest thing, and Cove's chat was opened first and took the card.
  const view: AwayView = { from: NOW - 200 * MIN, to: NOW - 60 * MIN, lanes: [], tokens: 0, rows: [{ at: 1, botId: "cove", kind: "posted", text: "Morning check: all fine." }, { at: 2, botId: "keel", kind: "posted", text: "Tides read." }] };
  const s = state({ bots: [bot("cove"), bot("keel"), bot("gone", { retired: 1 })], chats: [chat("cove"), chat("keel")] });
  const opens = (chat?: string) => {
    const r = inboxRows(s, { away: { view, seen: Boolean(chat), chat } }, NOW).find((x) => x.key === "away");
    return [r?.botId, r?.threadId];
  };
  assert.deepEqual(opens("th_cove"), ["cove", "th_cove"]);
  assert.deepEqual(opens(), ["keel", "th_keel"], "no chat has it yet: the one that did the newest thing takes it as it opens");
  assert.deepEqual(opens("th_gone"), ["keel", "th_keel"], "the chat that had it went with its bot");
  assert.match(src("InboxWaits.tsx"), /seen: Boolean\(away\.chat\), chat: away\.chat \}/, "the row isn't told which chat took the card");
});

test("All says that nothing waits only once your pull requests and issues were read, and that they couldn't be when that failed", () => {
  const why = "gh isn't signed in.";
  assert.deepEqual(noneSays("all", { whole: false, asking: true }), { state: "asking", words: "Asking for your pull requests and issues" });
  assert.deepEqual(noneSays("all", { whole: true, asking: true }), { state: "none", words: "Nothing waits for you." }, "the lists from before hold nothing of yours");
  assert.deepEqual(noneSays("all", { whole: false, asking: false }), { state: "none", words: "Nothing waits for you." });
  assert.deepEqual(noneSays("all", { whole: true, asking: false, failed: { what: "both", why } }), { state: "failed", words: "Your pull requests and issues couldn't be read.", why });
  assert.equal(noneSays("all", { whole: true, asking: false, failed: { what: "issue", why } }).words, "Your issues couldn't be read.");
  assert.equal(noneSays("all", { whole: true, asking: true, failed: { what: "both", why } }).state, "asking", "Look again was pressed");
  // The other tabs hold nothing of the two lists.
  assert.deepEqual(noneSays("needs", { whole: false, asking: true }), { state: "none", words: emptyWords("needs") });
});

test("Earlier keeps a week and at most a dozen", () => {
  const many = Array.from({ length: 30 }, (_, i) => thread(`t${i}`, { updatedAt: NOW - i * MIN }));
  const rows = inboxRows(state({ threads: [...many, thread("ancient", { updatedAt: NOW - EARLIER_MS - 1 })] }), {}, NOW);
  assert.equal(rows.length, EARLIER_MAX);
  assert.equal(rows[0].key, "session:t0");
  assert.equal(inboxRows(state({ threads: [thread("ancient", { updatedAt: NOW - EARLIER_MS - 1 })] }), {}, NOW).length, 0);
});

test("A tab shows while it has something; All always does, and the open one never goes from under you", () => {
  const none = { all: 0, needs: 0, ready: 0, bots: 0, pr: 0, issue: 0 };
  assert.deepEqual(shownTabs(none, { pr: false, issue: false }, "all"), ["all"]);
  assert.deepEqual(shownTabs({ ...none, all: 2, needs: 2 }, { pr: true, issue: false }, "ready"), ["all", "needs", "ready", "pr"]);
  // A folder that was never on GitHub is no reason for a tab; gh signed out is, as that page says why.
  assert.equal(worthSaying([{ why: "Not on GitHub." }, { why: "Not a Git repository." }]), false);
  assert.equal(worthSaying([{ why: "The GitHub CLI isn't signed in. Run gh auth login." }]), true);
  assert.equal(emptyWords("all"), "Nothing waits for you.");
});

test("Allow once sends the very call the session's own yes sends: this one ask, allowed, with no grant", () => {
  const items = [approval({ grants: [{ kind: "rule", label: "npm install" }], turnGrant: true })];
  const row = rowAskOf(waiting, items)!;
  assert.deepEqual(row.choices.map((c) => c.label), ["Allow once"]);
  assert.deepEqual(row.choices[0].call, { method: "approval.answer", params: { threadId: "w", itemId: "i1", allow: true } });
  // The sidebar's card and the ask docked in the session send the same.
  assert.deepEqual(row.choices[0].call, cardAskOf(waiting, items)?.choices.find((c) => c.primary)?.call);
  const ask = src("Ask.tsx");
  assert.match(ask, /rpc\("approval\.answer", \{ threadId: thread\.id, itemId: id, allow, \.\.\.extra \}\)/);
  assert.match(ask, /run: \(grant\) => answer\(true, grant \? \{ grant \} : \{\}\)/);
  // Nothing on the page offers a grant.
  assert.doesNotMatch(src("InboxWaits.tsx") + src("inbox-list.ts"), /grant:|always:/);
});

test("A lettered answer sends the option's own name, as the bot's chat does, and a question that takes more is answered where it was asked", () => {
  const t = { ...waiting, bot: "gull" };
  const row = rowAskOf(t, [question()], true)!;
  assert.deepEqual(row.choices.map((c) => [c.letter, c.label, c.note]), [["A", "Now", undefined], ["B", "Later", "At nine"]]);
  assert.deepEqual(row.choices[1].call, { method: "question.answer", params: { threadId: "w", itemId: "i1", answers: { "Now or later?": "Later" } } });
  assert.match(src("bots/ChatItems.tsx"), /answer\(\{ \[q\.question\]: o\.label \}\)/);
  const q = (o: Record<string, unknown>) => ({ question: "Which?", options: [{ label: "One" }], ...o });
  for (const questions of [[q({}), q({ question: "And?" })], [q({ multiSelect: true })], [q({ options: [] })], [q({ options: "12345".split("").map((label) => ({ label })) })], [q({ question: "x".repeat(401) })]]) assert.deepEqual(rowAskOf(waiting, [question({ questions })])?.choices, []);
  // A bot's question outlives its turn; a session's is looked for in its last turn alone.
  const later = [question(), item({ id: "m", kind: "turn", turn: 3 })];
  assert.equal(rowAskOf(t, later, true)?.itemId, "i1");
  assert.equal(rowAskOf(waiting, later), null);
});

test("A command that can't be undone stands whole before it can be allowed, and one that can't be shown whole can't be allowed here", () => {
  const rm = "rm -rf dist && git clean -fdx";
  const high = rowAskOf(waiting, [approval({ risk: "high", fields: [{ label: "Command", value: rm }, { label: "Runs in", value: "/x" }], why: [{ kind: "network", text: "it reaches a host" }, { kind: "undo", text: "it deletes files" }] })])!;
  assert.equal(high.command, rm);
  assert.equal(high.inline, undefined, "short as it is, it gets its own block");
  assert.equal(high.why, "Can't be undone: it deletes files");
  assert.deepEqual(high.facts, [{ label: "Runs in", value: "/x" }]);
  assert.equal(high.choices.length, 1);
  assert.equal(rowAskOf(waiting, [approval()])?.inline, true, "a short plain one stands in the title");
  const no = (value: string) => {
    const r = rowAskOf(waiting, [approval({ fields: [{ label: "Command", value }] })])!;
    assert.deepEqual([r.cut, r.choices.length, r.inline], [true, 0, undefined], JSON.stringify(value.slice(0, 30)));
  };
  no("x".repeat(COMMAND_MAX.chars + 1));
  no("a\n".repeat(COMMAND_MAX.lines + 1));
  // Characters that draw nothing or turn the words round would make it read as another command.
  no("echo hi \u202e fr- mr");
  no("echo\u200bhi");
  // The sheet never cuts or scrolls the block.
  const css = src("inbox.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const cmd = /\.lc-iw-cmd \{([^}]*)\}/.exec(css)![1];
  assert.match(cmd, /white-space: pre-wrap;/);
  assert.doesNotMatch(cmd, /overflow:|max-height|ellipsis|line-clamp/);
  assert.doesNotMatch(/\.lc-iw-t \{([^}]*)\}/.exec(css)![1], /overflow:|ellipsis|line-clamp|nowrap/);
});

test("An add-on's card and a plan are read in the session, and a session that no longer waits asks nothing", () => {
  assert.deepEqual(rowAskOf(waiting, [approval({ addon: { name: "Weather" } })])?.choices, []);
  assert.deepEqual(rowAskOf(waiting, [item({ kind: "proposal", title: "Plan", plan: "1. Do", state: "asking" })])?.choices, []);
  assert.equal(rowAskOf({ ...waiting, status: "running" }, [approval()]), null);
  assert.equal(rowAskOf(waiting, [approval({ state: "approved" })]), null);
});

test("A row says who asks and what, with a short command in the title", () => {
  assert.deepEqual(askTitle("Fix it", waiting, rowAskOf(waiting, [approval()])), { text: "Fix it wants to run", code: "npm install" });
  assert.deepEqual(askTitle("Gull", waiting, rowAskOf(waiting, [question()])), { text: "Gull asks: Now or later?" });
  // Before its timeline is in, the engine's own words for what it waits on.
  assert.deepEqual(askTitle("Fix it", waiting, null), { text: "Fix it asks: Run npm install?" });
  assert.equal(askTitle("Fix it", { ...waiting, status: "error" }, null).text, "Fix it ran into a problem");
  assert.equal(lastWords("**Done.** See [the page](https://x.y)\n\n- one"), "Done. See the page one");
  assert.ok(lastWords("word ".repeat(60)).length <= 140);
});

test("While you point at the list its rows keep their places: one answered stays, one that came waits, and each still says what it says now", () => {
  const row = (key: string, o: Partial<WaitRow> = {}): WaitRow => ({ key, kind: "session", tab: "needs", at: 1, ...o });
  const was = [row("a"), row("b"), row("c", { tab: undefined, seen: true })];
  const held = heldRows(was, [row("new"), row("b", { at: 9 }), row("a", { tab: "ready" }), row("c", { tab: undefined, seen: true })]);
  assert.deepEqual(held.rows.map((r) => [r.key, Boolean(r.gone)]), [["a", true], ["b", false], ["c", false]], "the row that asked is over, though the session is ready now");
  assert.equal(held.rows[0].tab, "needs", "it stays in the part it was in");
  assert.equal(held.rows[1].at, 9);
  assert.equal(held.fresh, 1);
  assert.deepEqual(heldRows(held.rows, [row("b")]).rows.map((r) => [r.key, Boolean(r.gone)]), [["a", true], ["b", false], ["c", true]], "held again, a row over stays over");
  // Asks again while you still point at it: the row is live again.
  assert.equal(heldRows(held.rows, [row("a")]).rows[0].gone, undefined);
});

test("A press just after the list moved, or as the ask came, answers nothing", () => {
  assert.equal(pressCounts(1000, 1000 - PRESS_SETTLE + 1), false);
  assert.equal(pressCounts(1000, 1000 - PRESS_SETTLE), true);
  const ui = src("InboxWaits.tsx");
  assert.match(ui, /if \(!stood\(\) \|\| !pressCounts\(now, shown\.current\.at\) \|\| pressTooSoon\(e\.detail, now, shown\.current\.at\)\) return notYet\(e\.currentTarget\);/);
  assert.match(ui, /const land = \(\) => \{\s*if \(!stood\(\)\) return;/);
});

test("Land in a row is the session's own: asked first whether it can, then one press of the same call", () => {
  const ui = src("InboxWaits.tsx");
  const own = src("bots/BotWork.tsx");
  for (const call of [/rpc\("bots\.landing", \{ taskId \}\)/, /rpc\("bots\.land", \{ taskId \}\)/]) {
    assert.match(ui, call);
    assert.match(own, call);
  }
  assert.match(ui, /if \(!landing\.can\)\s*return landing\.why \?/, "why it can't is said, with no button to press");
});

test("A bot stopped at the message limit, or at its week's part of the plan with its card not answered, is under Needs you, in the Dock's count, its row and its face alike", () => {
  const week = weekFrom(NOW);
  const full = { wakeWeek: { from: week, tokens: 9_000_000 } } as Partial<Bot>;
  const s = state({
    bots: [bot("cove"), bot("pilot", full), bot("keel"), bot("quill", { ...full, capWait: week }), bot("idle", full), bot("rest", { paused: true })],
    chats: ["cove", "pilot", "keel", "quill", "idle", "rest"].map((id) => chat(id, { turns: 0 })),
    // Keel's was your own Stop, which asks nothing; Rest is paused as well, and is still stopped until you press Go on.
    // Cove's went one past its limit, as several came back at once: what is said is the limit.
    botTalks: [{ botId: "cove", between: 21, most: 20, heldBy: "count" }, { botId: "keel", between: 4, heldBy: "you" }, { botId: "rest", between: 6, heldBy: "count" }],
    // Idle has no routine, so its week holds nothing and its chat shows no card.
    botRoutines: [{ id: "r1", botId: "pilot" }, { id: "r2", botId: "quill" }] as BotRoutine[],
  });
  const rows = inTab(inboxRows(s, {}, NOW), "needs");
  assert.deepEqual(keys(rows).sort(), ["bot:cove", "bot:pilot", "bot:rest"]);
  assert.equal(countNeedsYou(s, NOW), 3);
  assert.deepEqual(askingChats(s.chats, s.bots, [], [], [], stops(s)).map((c) => c.id).sort(), ["th_cove", "th_pilot", "th_rest"]);
  const at = (id: string) => [s.bots.find((b) => b.id === id)!, s.chats.find((c) => c.id === `th_${id}`)] as const;
  assert.equal(cardTitle(...at("cove"), [], [], stops(s)), "Cove stopped after 20 messages between bots");
  assert.equal(cardTitle(...at("pilot"), [], [], stops(s)), "Pilot reached its part of your plan");
  for (const id of ["cove", "pilot", "rest"]) {
    assert.equal(botState(...at(id), [], [], false, [], stops(s)), "awake", `${id}'s face`);
    assert.equal(botLine(...at(id), [], stops(s)).asks, true, `${id}'s row`);
  }
  // Answered, or a new week: nothing waits.
  assert.equal(countNeedsYou({ ...s, botTalks: [], bots: s.bots.map((b) => ({ ...b, ...(b.wakeWeek ? { capGo: week } : {}) })) }, NOW), 0);
  assert.equal(countNeedsYou({ ...s, botTalks: [] }, NOW + 8 * 24 * 60 * MIN), 0);
  // Whether bots show in the sidebar has no part in it: Settings promises that one that needs you is in Inbox.
  for (const file of ["inbox-list.ts", "bots/words.ts", "Inbox.tsx"]) assert.doesNotMatch(src(file).replace(/\/\*[\s\S]*?\*\//g, ""), /botWaits\([^\n]*showBots|botsShown\([^\n]*botWaits/);
});

test("A session only opened from Imported is not in the Inbox, and one you carried on is", () => {
  const t = thread("x", { imported: { source: "codex", at: 1, ref: "r" } } as Partial<Thread>);
  const keysOf = (y: Thread) => keys(inboxRows(state({ threads: [y] }), {}, NOW));
  assert.deepEqual(keysOf(t), []);
  assert.deepEqual(keysOf({ ...t, imported: undefined }), ["session:x"]);
});
