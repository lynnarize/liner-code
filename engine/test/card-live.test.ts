/*
  What a live session's card in the sidebar and its tile on the Wall read from its timeline (ui/src/app/card-live-logic.ts,
  the rules under card-live.ts): which item it waits on, the one gate for answering it in one press, the buttons and the
  calls they send, and its plan counted as steps. Then that the Wall reads its asks through the same rules.
  Run with `node --test engine/test/card-live.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Item, PlanEntry, Thread } from "../../contracts/src/index.ts";
import { aloneQuestion, answerLedger, answersHere, asksOf, cardAskOf, isAskItem, isPlanItem, lastTurnOf, planStepsOf, stepsOf, waitingOn } from "../../ui/src/app/card-live-logic.ts";

const thread = (status: Thread["status"] = "waiting") => ({ id: "s1", status }) as unknown as Thread;
const approval = (id: string, more: Record<string, unknown> = {}): Item => ({ kind: "approval", id, turn: 1, at: 1, tool: "Bash", title: "Run npm test", risk: "low", fields: [], state: "asking", ...more }) as unknown as Item;
const options = (...labels: string[]) => labels.map((label) => ({ label }));
const question = (id: string, qs: { question: string; options: { label: string }[] }[], state = "asking"): Item => ({ kind: "question", id, turn: 1, at: 2, questions: qs, state }) as unknown as Item;
const proposal = (id: string): Item => ({ kind: "proposal", id, turn: 1, at: 3, title: "A plan", plan: "Do it", state: "asking" }) as unknown as Item;
const turn = (n: number, status = "done"): Item => ({ kind: "turn", id: `t${n}`, turn: n, at: n, agent: "demo", model: "demo:demo", status }) as unknown as Item;
const plan = (n: number, entries: PlanEntry[]): Item => ({ kind: "plan", id: `p${n}`, turn: n, at: n, entries }) as unknown as Item;
const step = (title: string, status: PlanEntry["status"]): PlanEntry => ({ title, status });

test("The ask a session waits on is the newest approval, question and plan still asking, and an answered one is not", () => {
  const items = [approval("a1", { state: "approved" }), approval("a2"), question("q1", [{ question: "Which?", options: options("A") }], "answered"), proposal("p1")];
  const asks = asksOf(items);
  assert.equal(asks.ask?.id, "a2");
  assert.equal(asks.question, undefined, "an answered question still reads as asking");
  assert.equal(asks.plan?.id, "p1");
});

test("A waiting session shows one thing it waits on: a step to allow before a question, a question before a plan, and nothing while it doesn't wait", () => {
  const all = asksOf([approval("a1"), question("q1", [{ question: "Which?", options: options("A") }]), proposal("p1")]);
  assert.deepEqual(Object.keys(waitingOn(thread(), all)), ["ask"]);
  assert.deepEqual(Object.keys(waitingOn(thread(), { ...all, ask: undefined })), ["question"]);
  assert.deepEqual(Object.keys(waitingOn(thread(), { plan: all.plan })), ["plan"]);
  assert.deepEqual(waitingOn(thread("running"), all), {}, "a running session shows an ask it no longer waits on");
});

test("One press answers a step that isn't high risk and isn't an add-on's, and a question only when it is asked alone", () => {
  const ask = (more: Record<string, unknown>) => asksOf([approval("a", more)]).ask!;
  assert.equal(answersHere(ask({})), true);
  assert.equal(answersHere(ask({ risk: "medium" })), true);
  assert.equal(answersHere(ask({ risk: "high" })), false, "a high-risk step is allowed without opening the session");
  assert.equal(answersHere(ask({ addon: { name: "x" } })), false, "an add-on's install card is answered without being read");
  const one = asksOf([question("q", [{ question: "Which?", options: options("A") }])]).question;
  const two = asksOf([question("q", [{ question: "Which?", options: options("A") }, { question: "And?", options: options("B") }])]).question;
  assert.equal(aloneQuestion(one)?.question, "Which?");
  assert.equal(aloneQuestion(two), undefined, "one of several questions is answered alone");
  assert.equal(aloneQuestion(undefined), undefined);
});

test("An approval's card says the chat's words, Run it for a command or Allow for another step, first and solid, then Not this, and each sends the Wall's own approval.answer", () => {
  const card = cardAskOf(thread(), [approval("a1")]);
  assert.equal(card?.kind, "approval");
  assert.equal(card?.itemId, "a1");
  assert.deepEqual(card?.choices.map((c) => [c.label, Boolean(c.primary)]), [["Run it", true], ["Not this", false]]);
  const edit = cardAskOf(thread(), [approval("a2", { tool: "Edit", title: "Edit tides.js" })]);
  assert.deepEqual(edit?.choices.map((c) => c.label), ["Allow", "Not this"]);
  assert.deepEqual(card?.choices[0].call, { method: "approval.answer", params: { threadId: "s1", itemId: "a1", allow: true } });
  assert.deepEqual(card?.choices[1].call, { method: "approval.answer", params: { threadId: "s1", itemId: "a1", allow: false } });
});

test("A question asked alone gives its options' labels, the first solid, each sending question.answer by the question's own words", () => {
  const card = cardAskOf(thread(), [question("q1", [{ question: "Which way?", options: options("Left", "Right", "Back") }])]);
  assert.equal(card?.kind, "question");
  assert.deepEqual(card?.choices.map((c) => [c.label, Boolean(c.primary)]), [["Left", true], ["Right", false], ["Back", false]]);
  assert.deepEqual(card?.choices[1].call, { method: "question.answer", params: { threadId: "s1", itemId: "q1", answers: { "Which way?": "Right" } } });
});

test("A card answers nothing it would have to read in the session: four options, several questions, none to pick, a plan, a high-risk step, an add-on's ask, or a session that doesn't wait", () => {
  assert.equal(cardAskOf(thread(), [question("q", [{ question: "Which?", options: options("A", "B", "C", "D") }])]), null, "four options were cut to three");
  assert.equal(cardAskOf(thread(), [question("q", [{ question: "Which?", options: options("A") }, { question: "And?", options: options("B") }])]), null);
  assert.equal(cardAskOf(thread(), [question("q", [{ question: "Say it in your words", options: [] }])]), null, "a question with nothing to pick drew no buttons but still claimed the card");
  assert.equal(cardAskOf(thread(), [proposal("p")]), null, "a plan was approved from a card");
  assert.equal(cardAskOf(thread(), [approval("a", { risk: "high" })]), null);
  assert.equal(cardAskOf(thread(), [approval("a", { addon: { name: "x" } })]), null);
  assert.equal(cardAskOf(thread(), [approval("a")], { id: "m", appId: "x", appName: "App", appKind: "other", tool: "t", summary: "s", at: 1 } as never), null, "an add-on's ask was answered as the session's own");
  assert.equal(cardAskOf(thread("running"), [approval("a")]), null);
  // A high-risk step goes first: the question behind it waits its turn, as on the Wall.
  assert.equal(cardAskOf(thread(), [approval("a", { risk: "high" }), question("q", [{ question: "Which?", options: options("A") }])]), null);
});

test("A plan is counted as its finished steps, the running one's place from 0, and how many there are", () => {
  assert.deepEqual(stepsOf([step("One", "completed"), step("Two", "in_progress"), step("Three", "pending")]), { done: 1, current: 1, total: 3 });
  assert.deepEqual(stepsOf([step("One", "pending"), step("Two", "pending")]), { done: 0, current: null, total: 2 });
  assert.deepEqual(stepsOf([step("One", "completed")]), { done: 1, current: null, total: 1 });
  assert.deepEqual(stepsOf([]), { done: 0, current: null, total: 0 });
});

test("A card counts the chat's Plan card: the newest plan of the newest turn, never an older turn's finished one or one with no steps", () => {
  assert.deepEqual(planStepsOf([turn(1, "running"), plan(1, [step("One", "completed"), step("Two", "in_progress")])]), { done: 1, current: 1, total: 2 });
  assert.equal(planStepsOf([turn(1), plan(1, [step("One", "completed")]), turn(2, "running")]), null, "a finished plan of an older turn still counts");
  assert.equal(planStepsOf([turn(1, "stopped"), plan(1, [step("One", "pending")]), turn(2, "running")]), null, "a stopped run's plan still counts");
  assert.deepEqual(planStepsOf([turn(1), plan(1, [step("One", "pending")]), turn(2, "running")]), { done: 0, current: null, total: 1 }, "a plan with steps left fell off the card");
  assert.equal(planStepsOf([turn(1, "running"), plan(1, [])]), null);
  assert.equal(planStepsOf([turn(1, "running")]), null);
});

test("A card reads only the items it needs, so a streamed word doesn't redraw it", () => {
  const text = { kind: "text", id: "x", turn: 1, at: 1, text: "Hi" } as unknown as Item;
  assert.equal(isAskItem(text), false);
  assert.equal(isPlanItem(text), false);
  assert.equal(isAskItem(approval("a")) && isAskItem(proposal("p")) && isAskItem(question("q", [])), true);
  // The turns' marks too: they say where the last turn starts, and a streamed word doesn't change them.
  assert.equal(isAskItem(turn(1)), true);
  assert.equal(isPlanItem(turn(1)) && isPlanItem(plan(1, [])), true);
});

test("The Wall reads its asks and its gate through the cards' rules, and the cards load a timeline only while asked", () => {
  const wall = readFileSync(new URL("../../ui/src/app/Wall.tsx", import.meta.url), "utf8");
  assert.match(wall, /const \{ ask, question, plan \} = asksOf\(last\);/);
  // One rule for the last turn: the Wall takes the cards' (card-live-logic.ts lastTurnOf) and keeps none of its own.
  assert.match(wall, /const last = lastTurnOf\(items\);/);
  assert.doesNotMatch(wall, /function lastTurnOf\(/, "the Wall keeps a last turn of its own beside the cards'");
  assert.match(wall, /const \{ ask, question, plan \} = waitingOn\(t, info\);/);
  assert.match(wall, /const askHere = ask && answersHere\(ask\);/);
  assert.match(wall, /const q = aloneQuestion\(question\);/);
  assert.doesNotMatch(wall, /ask\.risk !== "high"/, "the Wall keeps a gate of its own beside the shared one");
  const live = readFileSync(new URL("../../ui/src/app/card-live.ts", import.meta.url), "utf8");
  assert.match(live, /const id = t\.status === "waiting" && !appAsk \? t\.id : undefined;\n  const items = useItemsWhere\(id, isAskItem\);/, "a card holds a timeline it has no ask from");
  // A working card's steps come on its thread (Thread.steps): it holds no timeline for them.
  assert.doesNotMatch(live, /useItemsWhere\(id, isPlanItem\)/, "a working card holds its timeline for a count of steps");
  assert.match(live, /\(e: unknown\) => \(toast\.error\(e instanceof Error \? e\.message : String\(e\)\), false\),/, "a refused answer is thrown into the card");
  // The comment says what the dedupe covers: the cards' own presses, not the Wall's.
  assert.doesNotMatch(live, /Wall's copy of the card/);
});

test("A card offers only what the last turn asks: an older turn's question left asking is never answered over the plan the session waits on now", () => {
  const old = { ...(question("q-old", [{ question: "Which?", options: options("A", "B") }]) as object), turn: 1 } as Item;
  const now = { ...(proposal("p-now") as object), turn: 2 } as Item;
  const items = [turn(1), old, turn(2), now];
  assert.equal(cardAskOf(thread(), items), null, "the card offers the old question's options over the plan");
  // Read through the whole timeline, the old question would have been offered: the last turn is what keeps it out.
  assert.equal(waitingOn(thread(), asksOf(items)).question?.id, "q-old");
  // A turn that carries on the one before it (its mark's part) is still the same turn, so its ask is offered.
  const carried = [turn(1), approval("a1"), { ...(turn(2) as object), part: "build" } as unknown as Item];
  assert.equal(cardAskOf(thread(), carried)?.itemId, "a1");
});

test("The last turn is the newest turn that doesn't carry on the one before it, with the turns that carry it on, in turn order", () => {
  const part = (n: number) => ({ ...(turn(n) as object), part: "build" }) as unknown as Item;
  const a = approval("a", { turn: 2 });
  assert.deepEqual(lastTurnOf([turn(1), approval("x"), turn(2), a, part(3)]).map((x) => x.id), ["t2", "a", "t3"]);
  assert.deepEqual(lastTurnOf([turn(1), approval("x")]).map((x) => x.id), ["t1", "x"]);
  assert.deepEqual(lastTurnOf([]), []);
});

test("An answer the engine took is never sent again, and its buttons stay off until the item stops asking; a refused one may be pressed again", async () => {
  const ledger = answerLedger();
  let sent = 0;
  let release: (ok: boolean) => void = () => {};
  const going = ledger.send("a1", () => (sent++, new Promise<boolean>((r) => (release = r))));
  assert.equal(ledger.held("a1"), true, "the buttons are on while the answer is on its way");
  await ledger.send("a1", async () => (sent++, true));
  assert.equal(sent, 1, "a second press sent the answer again while the first was on its way");
  release(true);
  await going;
  // Taken: the call has returned, but the item's new state has not reached the card yet.
  assert.equal(ledger.held("a1"), true, "the buttons came back for an answer the engine took");
  await ledger.send("a1", async () => (sent++, true));
  assert.equal(sent, 1, "an answer the engine took was sent again");
  // Refused: the press may be tried again.
  await ledger.send("a2", async () => false);
  assert.equal(ledger.held("a2"), false);
});
