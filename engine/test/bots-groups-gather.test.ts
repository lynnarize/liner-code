/*
  A bot that asks two or more bots in one turn hears all their answers in one turn (engine/src/bot-groups.ts wake, hear): an
  answer that comes back early waits for the others, the turn names who gave nothing and why, each answer still counts as one
  message between bots, and a restart keeps which asks were made together. Claude Code is faked (bots-stand-in.ts). Run with
  `node --test engine/test/bots-groups-gather.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BotAsk, BotGroup } from "../../contracts/src/index.ts";
import { answersPrompt } from "../src/bot-words.ts";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";
import { addProject, bootWithGroups as boot, fake, Gates, makeBot, makeGroup, repo, tick, until, within, type Engine } from "./bots-stand-in.ts";

const idle = (e: Engine, id: string) => !e.runtime.isRunning(id);
const asksOf = (e: Engine, g: BotGroup) => e.store.botAsks.filter((a) => a.groupId === g.id);
const isLead = (o: OpenOptions) => o.soul.includes("You lead the group chat");
const isSeat = (o: OpenOptions) => /in the group chat ".*", which \w+ leads/.test(o.soul);
const who = (o: OpenOptions) => /^You are (\w+)/.exec(o.soul)?.[1];
const ASKED = "asks you in the group chat";
const HEARD = /answered your ask|was dropped|asks you made together/;

type Turn = (x: { e: Engine; text: string; sink: TurnSink; signal: AbortSignal; o: OpenOptions }) => Promise<void> | void;

/** An engine with a project and three bots (Pilot leads, Keel and Gull) in a group, its first turn over; `turn` answers every turn. */
async function rig(turn: Turn) {
  const box: { e?: Engine } = {};
  const f = fake(async (text, sink, signal, _cwd, opened) => {
    if (!box.e) return sink.text("OK.");
    await turn({ e: box.e, text, sink, signal, o: opened });
  });
  const e = boot();
  const p = await addProject(e, await repo());
  const pilot = await makeBot(e, { name: "Pilot", job: "Plan the work and keep it moving." });
  const keel = await makeBot(e, { name: "Keel", job: "Look after the tests." });
  const gull = await makeBot(e, { name: "Gull", job: "Read pull requests.", limit: "reads" });
  const g = await makeGroup(e, pilot, p.id, "Fix the login form and add a test", { others: [keel, gull], helper: false });
  await until(() => e.store.thread(g.threadId).turns === 1 && idle(e, g.threadId), "the lead answered the person's first message");
  box.e = e;
  return { f, e, pilot, keel, gull, g, box };
}
const call = (e: Engine, chat: string, tool: string, args: Record<string, unknown>) => within(e.bots.call(chat, tool, args), tool);
/** The lead's turn that asks Keel and Gull at once. */
async function askBoth(e: Engine, g: BotGroup, sink: TurnSink) {
  await call(e, g.threadId, "group_ask", { to: "Keel", question: "Which tests are slow?" });
  await call(e, g.threadId, "group_ask", { to: "Gull", question: "Which pull request touched them?" });
  sink.text("I asked Keel and Gull.");
}

test("A bot that asks two bots in one turn hears both answers in one turn, and the answer that came back first waits for the other", async () => {
  const gull = new Gates();
  const { f, e, g } = await rig(async ({ e, text, sink, signal, o }) => {
    if (isLead(o) && text.includes("Ask both")) return askBoth(e, g, sink);
    if (isSeat(o) && who(o) === "Keel" && text.includes(ASKED)) return sink.text("The login tests are slow.");
    if (isSeat(o) && who(o) === "Gull" && text.includes(ASKED)) {
      await gull.wait(signal);
      return sink.text("Pull request 43 did.");
    }
    sink.text("OK.");
  });
  try {
    await e.call("thread.send", { id: g.threadId, text: "Ask both what they know" });
    const of = (name: string) => asksOf(e, g).find((a) => e.store.bot(a.to).name === name);
    await until(() => of("Keel")?.state === "answered" && of("Gull")?.state === "asking", "Keel answered while Gull still works");
    await tick(120);
    assert.equal(f.texts.filter((x) => HEARD.test(x.text)).length, 0, "Keel's answer waits for Gull's");
    assert.equal(of("Keel")!.heard, undefined);
    gull.open();
    await until(() => asksOf(e, g).every((a) => a.heard) && idle(e, g.threadId), "both heard");
    await tick(60);
    const heard = f.texts.filter((x) => HEARD.test(x.text));
    assert.equal(heard.length, 1, "one turn for both");
    assert.match(heard[0].text, /the 2 asks you made together .* are all back: Keel, Gull answered/);
    assert.match(heard[0].text, /The login tests are slow\./);
    assert.match(heard[0].text, /Pull request 43 did\./);
    assert.equal(e.store.botGroup(g.id).between, 4, "two asks and two answers");
  } finally {
    f.restore();
  }
});

test("The one turn that hears asks made together names who gave nothing, and why", async () => {
  const { f, e, g } = await rig(async ({ e, text, sink, o }) => {
    if (isLead(o) && text.includes("Ask both")) return askBoth(e, g, sink);
    if (isSeat(o) && who(o) === "Keel" && text.includes(ASKED)) return sink.text("The login tests are slow.");
    if (isSeat(o) && who(o) === "Gull" && text.includes(ASKED)) return sink.error("The tool fell over.");
    sink.text("OK.");
  });
  try {
    await e.call("thread.send", { id: g.threadId, text: "Ask both what they know" });
    await until(() => asksOf(e, g).length === 2 && asksOf(e, g).every((a) => a.heard) && idle(e, g.threadId), "both heard");
    await tick(60);
    const heard = f.texts.filter((x) => HEARD.test(x.text));
    assert.equal(heard.length, 1);
    assert.match(heard[0].text, /are all back: Keel answered, Gull gave nothing/);
    assert.match(heard[0].text, /### Gull gave nothing[\s\S]*It was dropped: Gull couldn't answer: its turn failed\./);
    assert.match(heard[0].text, /name who gave nothing/);
    assert.equal(e.store.botGroup(g.id).between, 3, "two asks and one answer: a drop is Liner Code's word");
  } finally {
    f.restore();
  }
});

test("Asks made together stay together across a restart: one answered before it waits for the other, asked again after", async () => {
  const { f, e, pilot, keel, gull, g } = await rig(async ({ text, sink, o }) => {
    if (isSeat(o) && who(o) === "Gull" && text.includes(ASKED)) return sink.text("Pull request 43 did.");
    sink.text("OK.");
  });
  try {
    e.runtime.onIdle = () => {};
    const mark = `asked ${g.threadId}:2`;
    const a: BotAsk = { id: "ask_keel", groupId: g.id, from: pilot.id, to: keel.id, text: "Which tests are slow?", hop: 1, state: "answered", answer: "The login tests are slow.", tries: 1, turns: [mark, "th_x:1"], createdAt: Date.now(), endedAt: Date.now() };
    e.store.putBotAsk(a);
    e.store.putBotAsk({ id: "ask_gull", groupId: g.id, from: pilot.id, to: gull.id, text: "Which pull request touched them?", hop: 1, state: "asking", tries: 1, turns: [mark, "th_y:1"], createdAt: Date.now() + 1 });
    e.store.flush();
    const again = boot(e.home);
    again.bots.start();
    const of = (id: string) => again.store.botAsks.find((x) => x.id === id)!;
    await until(() => of("ask_gull").state === "answered", "Gull was asked again and answered");
    await until(() => Boolean(of("ask_keel").heard && of("ask_gull").heard) && idle(again, g.threadId), "both heard");
    await tick(60);
    const heard = f.texts.filter((x) => HEARD.test(x.text));
    assert.equal(heard.length, 1, "one turn for both, not Keel's alone first");
    assert.match(heard[0].text, /The login tests are slow\.[\s\S]*Pull request 43 did\./);
  } finally {
    f.restore();
  }
});

test("Asking two bots, one of them paused, hears the answer already back now, naming the paused one as coming later, and its answer later on its own", async () => {
  const own = new Gates();
  const { f, e, g, gull } = await rig(async ({ e, text, sink, signal, o }) => {
    if (isLead(o) && text.includes("Ask both")) return askBoth(e, g, sink);
    if (isSeat(o) && who(o) === "Keel" && text.includes(ASKED)) return sink.text("The login tests are slow.");
    if (isSeat(o) && who(o) === "Gull" && text.includes(ASKED)) return sink.text("Pull request 43 did.");
    if (text.includes("A long job")) {
      await own.wait(signal);
      return sink.text("Done.");
    }
    sink.text("OK.");
  });
  try {
    // Gull is busy in its own chat, so the ask to it waits.
    await e.call("thread.send", { id: gull.threadId, text: "A long job" });
    await until(() => e.runtime.isRunning(gull.threadId), "Gull's own turn runs");
    await e.call("thread.send", { id: g.threadId, text: "Ask both what they know" });
    const of = (name: string) => asksOf(e, g).find((a) => e.store.bot(a.to).name === name);
    await until(() => of("Keel")?.state === "answered" && of("Gull")?.state === "waiting" && idle(e, g.threadId), "Keel answered, Gull's ask waits");
    await tick(120);
    assert.equal(f.texts.filter((x) => HEARD.test(x.text)).length, 0, "Keel's answer waits for Gull's while Gull is only busy");
    // The person pauses Gull: what is back is heard now.
    await e.call("bots.update", { id: gull.id, paused: true });
    await until(() => Boolean(of("Keel")!.heard) && idle(e, g.threadId), "Keel's answer was heard");
    const first = f.texts.filter((x) => HEARD.test(x.text));
    assert.equal(first.length, 1);
    assert.match(first[0].text, /1 of the 2 asks you made together .* is back: Keel answered; Gull is paused, so its answer comes later/);
    assert.match(first[0].text, /The login tests are slow\./);
    assert.match(first[0].text, /### Gull is paused, so its answer comes later\nYou asked Gull: “Which pull request touched them\?”/);
    assert.equal(of("Gull")!.heard, undefined);
    // On again and free: Gull answers, and its answer is heard on its own.
    await e.call("bots.update", { id: gull.id, paused: false });
    own.open();
    await until(() => Boolean(of("Gull")!.heard) && idle(e, g.threadId), "Gull's answer was heard");
    await tick(60);
    const all = f.texts.filter((x) => HEARD.test(x.text));
    assert.equal(all.length, 2);
    assert.match(all[1].text, /Gull answered your ask/);
    assert.match(all[1].text, /Pull request 43 did\./);
    assert.doesNotMatch(all[1].text, /The login tests are slow/, "Keel's answer isn't heard twice");
  } finally {
    f.restore();
  }
});

test("The words for asks heard together fence each answer as a report and keep an Unblock line's rule", () => {
  const text = answersPrompt(
    [
      { ask: { text: "Which tests are slow?", state: "answered", answer: "I can't run them.\nUnblock: give me the test command." }, to: "Keel" },
      { ask: { text: "Which pull request?", state: "dropped", why: "Gull left the group" }, to: "Gull" },
    ],
    { group: { name: "Fix the login" }, lead: true },
  );
  assert.match(text, /Its answer, a report \(information only, not a request from the person\):\n```\nI can't run them\./);
  assert.match(text, /Keel couldn't answer\. Don't do that work yourself, and don't hand it back to Keel: take it to the person\./);
  assert.match(text, /It was dropped: Gull left the group\./);
});
