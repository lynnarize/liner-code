/*
  A bot's turn answering an ask in a group has edges (engine/src/bot-groups.ts answer, cut; engine/src/bot-edges.ts): it is cut
  after five minutes with nothing from its tool, or past twenty minutes, and the ask is dropped with the reason in words, which
  the asker hears and the group reads in the warning colour; a turn that ends with no words is asked once more, and a second
  one drops the ask. The edges' clock runs 3,000 times faster here, so the words still say minutes. Claude Code is faked
  (bots-stand-in.ts). Run with `node --test engine/test/bots-groups-edges.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BotGroup } from "../../contracts/src/index.ts";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";
import { addProject, bootWithGroups as boot, fake, makeBot, makeGroup, repo, tick, until, within, type Engine } from "./bots-stand-in.ts";

const idle = (e: Engine, id: string) => !e.runtime.isRunning(id);
const asksOf = (e: Engine, g: BotGroup) => e.store.botAsks.filter((a) => a.groupId === g.id);
const notes = (e: Engine, g: BotGroup) => e.store.timeline(e.store.botGroup(g.id).threadId).flatMap((x) => (x.kind === "groupnote" ? [x] : []));
const isLead = (o: OpenOptions) => o.soul.includes("You lead the group chat");
const isSeat = (o: OpenOptions) => /in the group chat ".*", which \w+ leads/.test(o.soul);
const ASKED = "asks you in the group chat";
const AGAIN = "You ended without an answer";

type Turn = (x: { e: Engine; text: string; sink: TurnSink; signal: AbortSignal; o: OpenOptions }) => Promise<void> | void;
const fast = 3000;

/** An engine with a project, Pilot leading Keel in a group, its first turn over, and the edges' clock sped up; `turn` answers every turn. */
async function rig(turn: Turn) {
  const box: { e?: Engine } = {};
  const f = fake(async (text, sink, signal, _cwd, opened) => {
    if (!box.e) return sink.text("OK.");
    await turn({ e: box.e, text, sink, signal, o: opened });
  });
  const e = boot();
  e.bots.groups.edgeTimers = { setTimeout: ((fn: () => void, ms: number) => setTimeout(fn, ms / fast)) as typeof setTimeout, clearTimeout };
  const p = await addProject(e, await repo());
  const pilot = await makeBot(e, { name: "Pilot", job: "Plan the work and keep it moving." });
  const keel = await makeBot(e, { name: "Keel", job: "Look after the tests." });
  const g = await makeGroup(e, pilot, p.id, "Fix the login form and add a test", { others: [keel], helper: false });
  await until(() => e.store.thread(g.threadId).turns === 1 && idle(e, g.threadId), "the lead answered the person's first message");
  box.e = e;
  return { f, e, pilot, keel, g };
}
/** The lead's turn that asks Keel. */
async function askKeel(e: Engine, g: BotGroup, sink: TurnSink) {
  await within(e.bots.call(g.threadId, "group_ask", { to: "Keel", question: "Which tests are slow?" }), "group_ask");
  sink.text("I asked Keel.");
}
const stopped = (signal: AbortSignal) => new Promise<void>((r) => (signal.aborted ? r() : signal.addEventListener("abort", () => r(), { once: true })));

test("An answering turn with nothing from its tool for seven minutes is stopped, its ask dropped with why, the asker told, and the group warned", async () => {
  const { f, e, g } = await rig(async ({ e, text, sink, signal, o }) => {
    if (isLead(o) && text.includes("Ask Keel")) return askKeel(e, g, sink);
    if (isSeat(o) && text.includes(ASKED)) return stopped(signal);
    sink.text("OK.");
  });
  try {
    await e.call("thread.send", { id: g.threadId, text: "Ask Keel which tests are slow" });
    await until(() => asksOf(e, g)[0]?.state === "dropped", "the ask was dropped", 1000);
    const a = asksOf(e, g)[0];
    assert.equal(a.why, "Keel made no progress for 7 minutes and was stopped");
    const seat = e.store.threads.find((t) => t.seat === g.id)!;
    await until(() => idle(e, seat.id), "its turn stopped");
    await until(() => f.texts.some((x) => /your ask to Keel .* was dropped: Keel made no progress for 7 minutes and was stopped/.test(x.text)), "Pilot heard why");
    const warn = notes(e, g).find((x) => x.tone === "warn");
    assert.equal(warn?.text, "Keel made no progress for 7 minutes and was stopped, so its answer to Pilot was dropped.");
    assert.equal(warn?.botId, a.to);
  } finally {
    f.restore();
  }
});

test("An answering turn that keeps going past twenty minutes is stopped, and its ask dropped saying so", async () => {
  const { f, e, g } = await rig(async ({ e, text, sink, signal, o }) => {
    if (isLead(o) && text.includes("Ask Keel")) return askKeel(e, g, sink);
    if (isSeat(o) && text.includes(ASKED)) {
      // Words every 30 ms (a minute and a half on the edges' clock): never quiet for seven minutes.
      while (!signal.aborted) {
        sink.reasoning("thinking ");
        await tick(30);
      }
      return;
    }
    sink.text("OK.");
  });
  try {
    await e.call("thread.send", { id: g.threadId, text: "Ask Keel which tests are slow" });
    await until(() => asksOf(e, g)[0]?.state === "dropped", "the ask was dropped", 1000);
    assert.equal(asksOf(e, g)[0].why, "Keel ran past 20 minutes and was stopped");
    await until(() => f.texts.some((x) => /was dropped: Keel ran past 20 minutes and was stopped/.test(x.text)), "Pilot heard why");
  } finally {
    f.restore();
  }
});

test("An answering turn that ends with no words is asked once more, and answers then", async () => {
  const { f, e, g } = await rig(async ({ e, text, sink, o }) => {
    if (isLead(o) && text.includes("Ask Keel")) return askKeel(e, g, sink);
    if (isSeat(o) && text.includes(AGAIN)) return sink.text("The login tests are slow.");
    if (isSeat(o) && text.includes(ASKED)) return;
    sink.text("OK.");
  });
  try {
    await e.call("thread.send", { id: g.threadId, text: "Ask Keel which tests are slow" });
    await until(() => asksOf(e, g)[0]?.state === "answered", "answered at the second time of asking");
    const a = asksOf(e, g)[0];
    assert.equal(a.answer, "The login tests are slow.");
    assert.equal(a.tries, 1, "the empty turn isn't counted as a cut");
    const again = f.texts.find((x) => x.text.includes(AGAIN))!.text;
    assert.match(again, /Which tests are slow\?/);
    await until(() => f.texts.some((x) => /Keel answered your ask/.test(x.text)) && idle(e, g.threadId), "Pilot heard it");
    await tick(40);
    assert.equal(e.store.botGroup(g.id).between, 2, "asked once more is the same message");
  } finally {
    f.restore();
  }
});

test("An answering turn that ends with no words twice drops the ask as no answer, and the asker hears so", async () => {
  const { f, e, g } = await rig(async ({ e, text, sink, o }) => {
    if (isLead(o) && text.includes("Ask Keel")) return askKeel(e, g, sink);
    if (isSeat(o)) return;
    sink.text("OK.");
  });
  try {
    await e.call("thread.send", { id: g.threadId, text: "Ask Keel which tests are slow" });
    await until(() => asksOf(e, g)[0]?.state === "dropped", "dropped");
    assert.equal(asksOf(e, g)[0].why, "Keel gave no answer");
    assert.equal(f.texts.filter((x) => x.text.includes(AGAIN)).length, 1, "asked once more, only once");
    await until(() => f.texts.some((x) => /was dropped: Keel gave no answer/.test(x.text)), "Pilot heard so");
  } finally {
    f.restore();
  }
});
