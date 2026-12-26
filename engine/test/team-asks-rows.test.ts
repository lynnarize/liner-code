/*
  A team's work that can't come together without the person (Thread.teamAsks) asks in every list of sessions as a question does:
  the hand in amber until it is seen, then grey, with what it asks in short, and nothing to press but the session itself.
  Run with `node --test engine/test/team-asks-rows.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyUsage, type BotTask, type Thread } from "../../contracts/src/index.ts";
import { askWords, asksYou, markStateOf, needsYou, newsForYou, seenAsk, waitsAnswer } from "../../ui/src/app/session-state.ts";
import { cardState, foldedMark, rowLine } from "../../ui/src/app/side-folders.ts";
import { askTitle, countNeedsYou, inboxRows, rowAskOf, type InboxState } from "../../ui/src/app/inbox-list.ts";
import { taskMark, taskWords } from "../../ui/src/app/bots/words.ts";
import { trayOf } from "../../ui/src/app/rail-rules.ts";
import { inBoth } from "./lang-load.ts";

const app = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const ASKS = "You and @chart changed the same place in src/tides.ts. Put one of the two aside, then try again. Nothing in your folder was changed.";
const SHORT = "You and @chart changed the same place in src/tides.ts";
const t = (o: Partial<Thread> = {}): Thread => ({ id: "s", projectId: "p", title: "Tide chart", agent: "@claude:x", status: "done", access: "auto", turns: 2, usage: emptyUsage(), createdAt: 1, updatedAt: Date.now(), teamAsks: ASKS, unread: true, toReview: 2, ...o }) as Thread;
const list = await inBoth<{ rowWords: (t: Thread, o: { busy: boolean; seenQ?: boolean }) => { text: string; tone?: string; asks?: boolean } }>("ui/src/app/SideList.tsx", {});
const row = (x: Thread, looking = false) => {
  const mark = markStateOf(x, { looking });
  return rowLine(x, list.en.rowWords(x, { busy: false, seenQ: seenAsk(x, looking) }), { busy: false, mark, here: "This Mac" });
};

test("A row says what the team asks in its first sentence, with the hand in amber until it is seen and in grey after", () => {
  assert.deepEqual(row(t()), { sign: "needs", text: SHORT, tone: "warn" });
  assert.deepEqual(row(t({ unread: undefined })), { sign: "seen", text: SHORT, tone: undefined });
  assert.deepEqual(row(t(), true), { sign: "seen", text: SHORT, tone: undefined }, "open in front of you it still reads as news");
  assert.equal(list.en.rowWords(t(), { busy: false }).asks, true);
  assert.equal(cardState(t(), list.en.rowWords(t(), { busy: false }), { busy: false }), `${SHORT} \u00b7 2 files to review`, "the card beside the row says it answered");
  assert.deepEqual(foldedMark([t()]), { state: "needs", id: "s" });
  // Neither a pull request, files left, an answer that came back empty nor a Reviewer's block stands in its place.
  for (const o of [{ pr: { number: 4, state: "OPEN", url: "" } }, { emptyTurns: 1 }, { status: "waiting", held: "review" }, { stopped: true }] as Partial<Thread>[]) assert.equal(row(t(o)).text, SHORT, JSON.stringify(o));
});

test("The session's own question comes before its team's, and a problem or a plan's limit before both", () => {
  assert.equal(askWords(t({ status: "waiting", asking: { text: "Run npm test?" } } as Partial<Thread>)), "Run npm test?");
  assert.equal(row(t({ status: "error" })).sign, "problem");
  assert.equal(row(t({ status: "limited" })).sign, "limit");
  assert.equal(newsForYou(t({ status: "error", unread: undefined })), true, "a problem turns grey because its team asked something seen");
  assert.equal(waitsAnswer(t({ status: "running" })), false, "it asks while its lead works on it");
  assert.equal(waitsAnswer(t({ teamAsks: undefined })), false);
  assert.ok(asksYou(t()) && needsYou(t()));
});

test("The Inbox lists it under Needs you with what it asks and only a way to open it: nothing to allow", () => {
  const s = { threads: [t()], chats: [], bots: [], botTasks: [], botPlans: [], botTalks: [], botRoutines: [], botGroups: [] } as unknown as InboxState;
  assert.deepEqual(inboxRows(s).map((r) => [r.key, r.tab]), [["session:s", "needs"]]);
  assert.equal(countNeedsYou(s), 1);
  assert.equal(rowAskOf(t(), [], false), null);
  assert.deepEqual(askTitle("Tide chart", t(), null), { text: `Tide chart asks: ${SHORT}` });
  // The menu bar counts it too, and looks for no request to allow there.
  const tray = trayOf({ threads: [t()], sides: [], chats: [], asking: [], there: [] });
  assert.deepEqual([tray.needs, tray.asking], [[{ id: "s", title: "Tide chart", waiting: false }], []]);
});

test("A bot's work whose team asks reads Asks you, with the mark of an ask", () => {
  const task = { id: "k", botId: "b", state: "working", title: "Chart", threadId: "s" } as unknown as BotTask;
  assert.equal(taskWords(task, t()), "Asks you");
  assert.equal(taskMark(task, t()), "needs");
});

test("Security's rows and what is read aloud go by the same rule", () => {
  assert.match(app("security/Side.tsx"), /: waitsAnswer\(t\)\s*\? \{ say: WAITS/);
  assert.match(app("Session.tsx"), /asks=\{waitsAnswer\(thread\)\}/);
  assert.match(app("Session.tsx"), /asks \? `\$\{who\} needs you`/);
  assert.match(app("bots/plan-words.ts"), /thread && waitsAnswer\(thread\)/);
});
