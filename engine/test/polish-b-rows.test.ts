/*
  A session at rest says which computer it is on (the owner, 2026-12-25: "idle is show 'pc' ... instead of answered, stopped"): this
  one by its own name, another by its. A session that works, wants something or has news says that instead, another computer's name
  still first. side-folders.ts rowLine decides it, run here for real with rowWords' words; rail.test.ts has the rest of the row.
  Run with `node --test engine/test/polish-b-rows.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { cardState, rowLine, type Said } from "../../ui/src/app/side-folders.ts";
import { markStateOf } from "../../ui/src/app/session-state.ts";

const side = readFileSync(new URL("../../ui/src/app/Sidebar.tsx", import.meta.url), "utf8");
const t = (more: Partial<Thread> = {}): Thread => ({ id: "s", projectId: "p", title: "s", agent: "forge", status: "done", access: "edits", turns: 2, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });
const MAC = "Sam's MacBook Air";
const row = (x: Thread, said: Said, o: Partial<Parameters<typeof rowLine>[2]> = {}) => rowLine(x, said, { busy: false, here: MAC, mark: markStateOf(x, { busy: o.busy }), ...o });

test("A session at rest says this computer's name with its laptop, never that it answered or was stopped, nor how many files it left", () => {
  const bot = { appId: "grok", name: "Grok Bot", kind: "grokbot" } as NonNullable<Thread["startedBy"]>;
  const rests: [Partial<Thread>, Said][] = [
    [{}, { text: "Finished" }],
    [{ stopped: true }, { text: "Stopped" }],
    [{ stopped: true, unread: true }, { text: "Stopped" }],
    [{ toReview: 3 }, { text: "3 files to review", tone: "strong" }],
    [{ toReview: 3, work: { botId: "b", taskId: "k" } } as Partial<Thread>, { text: "3 files to review", tone: "strong" }],
    [{ pr: { number: 7, url: "", state: "CLOSED" } } as Partial<Thread>, { text: "PR closed", pr: true }],
    [{ startedBy: bot, worktree: { path: "/w", branch: "fix-slider" } }, { text: "Finished" }],
  ];
  for (const [x, said] of rests) assert.deepEqual(row(t(x), said), { sign: "here", text: MAC }, JSON.stringify(x));
  // What the row no longer says is on the card a resting pointer brings, with its worktree's branch.
  const card = side.slice(side.indexOf("const cardBody = "), side.indexOf("/** Where a session is, said on its row"));
  assert.match(card, /cardState\(t, rowWords\(t, \{ busy,/);
  assert.match(card, /t\.remote \|\| rests\.onServer \? <I\.server size=\{\d+\} \/> : <I\.laptop size=\{\d+\} \/>/);
  // One function says it for the row and its hover card, here and in Design's and Security's lists (side-folders.ts hereIs; rail.test.ts runs it).
  for (const [file, name] of [["Sidebar.tsx", "s"], ["design/Drawer.tsx", "x"], ["security/Side.tsx", "s"]]) assert.match(readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8"), new RegExp(`useEngine\\(\\(${name}\\) => hereIs\\(${name}, window\\.__LINER__\\?\\.machine\\)\\.name\\)`), `${file} names the computer by itself`);
  assert.match(card, /[>=]\{branch\}/, "the branch it is on is on neither the row nor the card");
  assert.equal(cardState(t({ toReview: 3 }), { text: "3 files to review" }, { busy: false }), "Answered \u00b7 3 files to review");
  assert.equal(cardState(t({ stopped: true, toReview: 1 }), { text: "1 file to review" }, { busy: false }), "Stopped \u00b7 1 file to review");
  assert.equal(cardState(t({ toReview: 2, work: { botId: "b", taskId: "k" } } as Partial<Thread>), { text: "2 files to review" }, { busy: false }), "Ready to land \u00b7 2 files to review");
  assert.equal(cardState(t({ status: "waiting", toReview: 2 }), { text: "Run npm test?", asks: true }, { busy: false }), "Run npm test? \u00b7 2 files to review");
  assert.equal(cardState(t({ status: "running" }), { text: "Reading a.ts" }, { busy: true }), "Reading a.ts");
});

test("A session mirrored from another computer says that computer's name first whatever its state, never this Mac's", () => {
  const remote = { computerId: "c1", threadId: "t1" };
  const elsewhere = "Grok Bot box";
  assert.deepEqual(row(t({ remote }), { text: "Finished" }, { elsewhere }), { sign: "there", text: elsewhere });
  assert.deepEqual(row(t({ remote, stopped: true, worktree: { path: "/w", branch: "fix" } }), { text: "Stopped" }, { elsewhere }), { sign: "there", text: elsewhere });
  assert.equal(row(t({ remote, status: "waiting", unread: true }), { text: "Run npm test?", asks: true, tone: "warn" }, { elsewhere }).text, "Grok Bot box \u00b7 Run npm test?");
  assert.equal(row(t({ remote, status: "running" }), { text: "Reading a.ts" }, { busy: true, elsewhere }).text, "Grok Bot box \u00b7 Reading a.ts");
  assert.deepEqual(row(t({ remote, status: "running" }), { text: "Asleep" }, { elsewhere }), { sign: "there", text: "Grok Bot box \u00b7 Asleep" }, "it last said it was working, and sleeps now");
  // With no name known it still isn't this Mac.
  assert.match(side, /\?\? s\.projects\.find\(\(p\) => p\.id === t\.projectId\)\?\.name \?\? "Another computer";/);
});

test("Words that say a state are kept as they are, each with its own sign before them: work, a question, the Reviewer's block, a problem, a limit, a snooze's end and Not started", () => {
  const kept: [Partial<Thread>, Said, string, string | undefined, Partial<Parameters<typeof rowLine>[2]>?][] = [
    [{ status: "running" }, { text: "Reading a.ts" }, "working", undefined, { busy: true }],
    [{ status: "waiting", unread: true }, { text: "Run npm test?", asks: true, tone: "warn" }, "needs", "warn"],
    [{ status: "waiting" }, { text: "Run npm test?", asks: true }, "seen", undefined],
    [{ status: "waiting", held: "review" }, { text: "Reviewer blocked it" }, "held", undefined],
    [{ status: "error" }, { text: "Ran into a problem", tone: "danger" }, "problem", "danger"],
    [{ status: "limited" }, { text: "Hit its plan's limit", tone: "warn" }, "limit", "warn"],
    [{ snoozedUntil: 9 }, { text: "Until 09:00" }, "asleep", undefined, { snoozed: true }],
    [{ turns: 0 }, { text: "Not started" }, "new", undefined],
  ];
  for (const [x, said, sign, tone, o] of kept) assert.deepEqual(row(t(x), said, o), { sign, text: said.text, tone }, said.text);
  // An answer you haven't opened wears the blue dot Home's icon counts, whatever else could be said of it.
  assert.deepEqual(row(t({ unread: true, toReview: 2 }), { text: "2 files to review", tone: "strong" }), { sign: "fresh", text: "New answer", tone: undefined });
  assert.equal(row(t({ status: "waiting", held: "review", unread: true }), { text: "Reviewer blocked it" }).sign, "fresh");
});
