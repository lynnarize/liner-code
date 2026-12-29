/*
  A bot's question that nobody has answered is told of again (bot-remind.ts): after a quarter of an hour, once more after four hours, and
  then no more. Claude Code is faked. Run with `node --test engine/test/bots-remind.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { REMIND_MS } from "../src/bot-remind.ts";
import type { Store } from "../src/store.ts";
import { addProject, boot, fake, makeBot, repo, until, type Work } from "./bots-stand-in.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const asks: Work = async (text, sink, signal) => {
  if (!/Fix/.test(text)) return sink.text("Hello.");
  await sink.ask([{ id: "c", question: "Which colour?", options: [{ label: "Red" }, { label: "Blue" }], multi: false } as never], signal);
};
const told = (store: Store) => {
  const out: { title: string; body: string }[] = [];
  store.on((e) => void (e.type === "notify" && e.kind === "waiting" && out.push({ title: e.title, body: e.body })));
  return out;
};

test("A bot's open question is told of again after 15 minutes and after 4 hours, not in between and not after, and not once it is answered", async () => {
  const f = fake(asks);
  const e = boot();
  try {
    const project = await addProject(e, await repo());
    const bot = await makeBot(e, { name: "Pilot" });
    await e.bots.call(bot.threadId, "bot_work", { id: "logo", title: "Fix the logo", brief: "Fix the logo's colour.", project: project.id });
    const work = () => e.store.botTasks[0].threadId!;
    await until(() => e.store.threads.find((t) => t.id === e.store.botTasks[0]?.threadId)?.status === "waiting", "its question");
    const ask = e.store.askOpen(work())!;
    const out = told(e.store);
    const look = (after: number) => (e.bots.remind.look(ask.at + after), out.length);
    assert.deepEqual([look(14 * MIN), look(16 * MIN), look(17 * MIN), look(3 * HOUR), look(4 * HOUR + MIN), look(5 * HOUR), look(20 * HOUR)], [0, 1, 1, 1, 2, 2, 2]);
    assert.deepEqual(out[0], { title: "Pilot still waits for you", body: "Which colour?" });
    // A new question starts afresh; one answered says nothing.
    e.runtime.answerQuestion(work(), ask.id, { "Which colour?": "Red" });
    await until(() => e.store.thread(work()).status !== "waiting", "the answer to be taken");
    e.store.patchThread(work(), { reminded: undefined });
    assert.equal(look(16 * MIN), 2);
  } finally {
    f.restore();
  }
});

test("After a night asleep an open question is told of once, one asked days ago isn't, and nothing is said for a paused bot or your own session", async () => {
  const f = fake(() => {});
  const e = boot();
  try {
    const project = await addProject(e, await repo());
    const bot = await makeBot(e, { name: "Pilot" });
    const at = Date.now();
    const ask = (id: string, item: string) => {
      e.store.putItem(id, { kind: "question", id: item, turn: 1, at, questions: [{ id: "c", question: "Which colour?", options: [] }], state: "asking" } as never);
      e.store.patchThread(id, { status: "waiting" });
    };
    ask(bot.threadId, "q1");
    const own = await e.call<{ id: string }>("thread.create", { projectId: project.id });
    ask(own.id, "q2");
    const out = told(e.store);
    e.bots.remind.look(at + 8 * HOUR);
    e.bots.remind.look(at + 8 * HOUR + MIN);
    assert.deepEqual(out.map((x) => x.title), ["Pilot still waits for you"]);
    ask(bot.threadId, "q3");
    e.bots.remind.look(at + 25 * HOUR);
    assert.equal(out.length, 1, "it is old news");
    e.store.putBot({ ...e.store.bot(bot.id), paused: true });
    e.bots.remind.look(at + REMIND_MS[0]);
    assert.equal(out.length, 1, "a paused bot goes nowhere with an answer");
    e.store.putBot({ ...e.store.bot(bot.id), paused: undefined });
    e.bots.remind.look(at + REMIND_MS[0]);
    assert.equal(out.length, 2, "a new question is told of again");
  } finally {
    f.restore();
  }
});
