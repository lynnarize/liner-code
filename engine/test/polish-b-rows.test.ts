/*
  Every session row is two lines (the owner, 2026-12-05: "make default session is two row, not only when finished"). The second
  said where a quiet session runs, this computer by its own name; since the rail (22 December 2026) it says what is happening in every
  state, and where it runs is on the hover card, but for another computer, whose name comes first on the row. side-folders.ts
  rowLine decides it, run here for real with rowWords' words; rail.test.ts has the rest of the row.
  Run with `node --test engine/test/polish-b-rows.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { rowLine, type Said } from "../../ui/src/app/side-folders.ts";

const side = readFileSync(new URL("../../ui/src/app/Sidebar.tsx", import.meta.url), "utf8");
const t = (more: Partial<Thread> = {}): Thread => ({ id: "s", projectId: "p", title: "s", agent: "forge", status: "done", access: "edits", turns: 2, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });
const says = (x: Thread, said: Said, o: Partial<Parameters<typeof rowLine>[2]> = {}) => rowLine(x, said, { busy: false, ...o }).text;

test("A row says no computer while it runs on this one, nor its worktree's branch or the app that started it: the hover card says those", () => {
  const bot = { appId: "grok", name: "Grok Bot", kind: "grokbot" } as NonNullable<Thread["startedBy"]>;
  assert.equal(says(t({ startedBy: bot, worktree: { path: "/w", branch: "fix-slider" } }), { text: "Finished" }), "Answered");
  const card = side.slice(side.indexOf("const cardBody = "), side.indexOf("/** Where a session is, said on its row"));
  assert.match(card, /\{t\.remote \? <I\.server size=\{14\} \/> : <I\.laptop size=\{14\} \/>\}/);
  assert.match(card, /window\.__LINER__\?\.machine|\$\{machine\}/);
  assert.match(card, /<span>\{branch\}<\/span>/);
});

test("A session mirrored from another computer says that computer's name first whatever its state, never this Mac's", () => {
  const remote = { computerId: "c1", threadId: "t1" };
  for (const [x, said] of [[t({ remote }), { text: "Finished" }], [t({ remote, status: "waiting" }), { text: "Run npm test?", asks: true }], [t({ remote, worktree: { path: "/w", branch: "fix" } }), { text: "Stopped" }]] as [Thread, Said][]) assert.match(says(x, said, { elsewhere: "Grok Bot box" }), /^Grok Bot box \u00b7 /);
  assert.match(says(t({ remote, status: "running" }), { text: "Reading a.ts" }, { busy: true, elsewhere: "Grok Bot box" }), /^Grok Bot box \u00b7 Reading a\.ts$/);
  // With no name known it still isn't this Mac.
  assert.match(side, /\?\? s\.projects\.find\(\(p\) => p\.id === t\.projectId\)\?\.name \?\? "Another computer";/);
});

test("Words that say a state are kept as they are: work, a question, the Reviewer's block, a problem, a limit, a snooze's end, Stopped and Not started", () => {
  assert.equal(says(t({ status: "running" }), { text: "Reading a.ts" }, { busy: true }), "Reading a.ts");
  for (const said of [{ text: "Run npm test?", asks: true }, { text: "Reviewer blocked it" }, { text: "Ran into a problem", tone: "danger" }, { text: "Hit its plan's limit", tone: "warn" }, { text: "Until 09:00" }, { text: "Stopped" }, { text: "Not started" }, { text: "Asleep" }] as Said[]) assert.equal(says(t(), said), said.text);
  assert.equal(rowLine(t(), { text: "Ran into a problem", tone: "danger" }, { busy: false }).tone, "danger");
  // A stopped turn that left files says those first (rowWords).
  assert.equal(says(t({ stopped: true, toReview: 1 }), { text: "1 file to review", tone: "strong" }), "1 file to review");
});
