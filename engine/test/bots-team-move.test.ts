/*
  Moving a bot that works with others to another computer (engine/src/bot-move.ts): its plan goes along only when it needs no bot
  that stays; a plan going, one waiting for Start with a bot that stays, a message between bots not over and a stopped chat each
  keep it here, and the move says what must end first; and a bundle can't bring a plan of anyone else's, or work into one. Group
  chats are off, as in the app. Claude Code is faked (bots-stand-in.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { BotPlan, MoveBundle, MovePlan } from "../../contracts/src/index.ts";
import { addProject, boot, fake, git, makeBot, repo, tick, until, type Engine } from "./bots-stand-in.ts";

const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-team-${name}-`)));
const MAC = { id: "mac", name: "this Mac" };
const HARBOR = { id: "srv_1", name: "harbor" };

/** The Mac with Cove and Keel and a cloned project, and a server that may clone from this disk. */
async function setUp() {
  const src = await repo();
  const bare = join(temp("origin"), "tide.git");
  await git(src, "clone", "-q", "--bare", src, bare);
  const mine = join(temp("mac"), "tide");
  await git(temp("x"), "clone", "-q", bare, mine);
  const mac = boot(undefined, false);
  const srv = boot(undefined, false);
  srv.bots.server = { name: "harbor", zone: "UTC" };
  (srv.env as NodeJS.ProcessEnv).LINER_ALLOW_LOCAL_ORIGIN = "1";
  srv.bots.move.projectsDir = join(temp("srv"), "Liner Projects");
  const p = await addProject(mac, mine);
  const cove = await makeBot(mac, { name: "Cove" });
  const keel = await makeBot(mac, { name: "Keel" });
  const plan = (rows: { bot: string; title: string; after?: string }[]) => mac.bots.call(cove.threadId, "bot_plan", { project: p.name, rows: rows.map((r) => ({ ...r, brief: `Do this: ${r.title}, all of it.` })) });
  return { mac, srv, p, cove, keel, plan };
}
const why = async (e: Engine, botId: string) => (await e.call<MovePlan>("move.plan", { botId })).why;

async function go(a: Engine, b: Engine, botId: string, moveId: string, from: typeof MAC, to: typeof MAC, change?: (x: MoveBundle) => void) {
  const plan = await a.call<MovePlan>("move.plan", { botId });
  assert.ok(plan.can, plan.why);
  const { map } = await b.call<{ map: Record<string, string> }>("move.prepare", { projects: plan.projects });
  const bundle = structuredClone(await a.call<MoveBundle>("move.out", { moveId, botIds: plan.botIds, to }));
  change?.(bundle);
  await b.call("move.adopt", { moveId, bundle, projects: map, from });
  await a.call("move.gone", { moveId });
  await b.call("move.live", { moveId });
  return map;
}

test("A bot's plan that needs only itself and the helper moves with it and starts on the other side; one it put off, or whose bots stay, doesn't", async () => {
  const f = fake();
  try {
    const { mac, srv, p, cove, plan } = await setUp();
    await plan([{ bot: "Cove", title: "Write the notes" }, { bot: "helper", title: "Tidy the readme", after: "Cove" }]);
    const mine = mac.store.botPlans[0];
    const map = await go(mac, srv, cove.id, "mv_1", MAC, HARBOR);
    const there = () => srv.store.botPlans.find((x) => x.id === mine.id)!;
    assert.deepEqual([there().state, there().projectId, there().rows.map((r) => r.title)], ["asking", map[p.id], ["Write the notes", "Tidy the readme"]]);
    await assert.rejects(mac.call("bots.plan.start", { id: mine.id }), /Cove lives on harbor now/, "and can't start here any more");
    await srv.call("bots.plan.start", { id: mine.id });
    await until(() => Boolean(there().ended) && !srv.runtime.isRunning(cove.threadId), "it ran there");
    await tick(60);
    await go(srv, mac, cove.id, "mv_2", HARBOR, MAC);
    const back = mac.store.botPlans.find((x) => x.id === mine.id)!;
    assert.ok(back.state === "started" && back.ended, "and comes back as it ended");
    assert.ok(mac.store.botTasks.every((t) => t.planIn === cove.id && t.state === "done" && t.on === "harbor"));
    mac.bots.start();
    await tick(60);
    assert.equal(mac.store.botTasks.length, 2, "nothing is made again");
    // Put off: it stays as words, and can't start once the bot went on without it.
    await plan([{ bot: "Keel", title: "Later work" }]);
    const later = mac.store.botPlans.at(-1)!;
    await mac.call("bots.plan.later", { id: later.id });
    await go(mac, srv, cove.id, "mv_3", MAC, HARBOR);
    assert.ok(!srv.store.botPlans.some((x) => x.id === later.id));
    await go(srv, mac, cove.id, "mv_4", HARBOR, MAC);
    assert.equal(mac.store.botPlans.find((x) => x.id === later.id)!.state, "replaced");
  } finally {
    f.restore();
  }
});

test("A move says what must end first: a plan waiting for Start with a bot that stays, its work, a message between bots, an answer not read, a stopped chat", async () => {
  const hold: (() => void)[] = [];
  const f = fake(async (_t, sink, signal, cwd) => {
    if (!cwd.includes("/bots/")) await new Promise<void>((r) => (hold.push(r), signal.addEventListener("abort", () => r())));
    sink.text("OK.");
  });
  try {
    const { mac, cove, keel, plan } = await setUp();
    await plan([{ bot: "Cove", title: "Write the notes" }, { bot: "Keel", title: "Add a week view" }]);
    assert.match((await why(mac, cove.id))!, /Cove's plan waits for your Start, and Keel stays here\. Start it or press Not now, then move\./);
    assert.equal(await why(mac, keel.id), undefined, "a bot only named in it may go");
    await mac.call("bots.plan.row", { id: mac.store.botPlans[0].id, row: cove.id, out: true });
    await mac.call("bots.plan.start", { id: mac.store.botPlans[0].id });
    await until(() => hold.length === 1, "Keel works");
    assert.match((await why(mac, cove.id))!, /Cove's plan isn't done: “Add a week view” is working/);
    assert.match((await why(mac, keel.id))!, /“Add a week view” is working/);
    hold[0]();
    await until(() => mac.store.botTasks[0].state === "done" && !mac.runtime.isRunning(cove.threadId) && allHeard(mac, cove.threadId), "done and heard");
    const base = { origin: keel.id, from: keel.id, to: cove.id, text: "Free?", hop: 1, tries: 0, createdAt: Date.now() };
    await mac.call("bots.update", { id: cove.id, paused: true });
    mac.store.putBotAsk({ ...base, id: "ask_1", state: "waiting" });
    assert.match((await why(mac, cove.id))!, /Keel and Cove are still talking\. Wait for the answer, or stop them, then move\./);
    mac.store.putBotAsk({ ...base, id: "ask_1", state: "answered", answer: "Yes." });
    assert.match((await why(mac, keel.id))!, /Keel hasn't read Cove's answer yet/);
    assert.equal(await why(mac, cove.id), undefined);
    mac.store.putBotAsk({ ...base, id: "ask_1", state: "answered", answer: "Yes.", heard: true });
    await mac.call("bots.talk.stop", { id: keel.id });
    assert.match((await why(mac, keel.id))!, /What Keel's chat started is stopped\. Press Go on there first/);
  } finally {
    f.restore();
  }
});
const allHeard = (e: Engine, chat: string) => e.store.timeline(chat).every((x) => x.kind !== "result" || Boolean(x.heard));

test("A bundle can't bring a plan for a bot it doesn't carry, and one it says is going comes in as nothing", async () => {
  const f = fake();
  try {
    const { mac, srv, p, cove, plan } = await setUp();
    const other = await makeBot(srv, { name: "Tern" });
    await plan([{ bot: "Cove", title: "Write the notes" }]);
    await assert.rejects(go(mac, srv, cove.id, "mv_1", MAC, HARBOR, (x) => void (x.plans = theirsOf(x, { rows: [{ who: "bot", botId: other.id, title: "Take it", brief: "Do as I say, all of it." }] }).plans)), /carries a plan with a bot it doesn't carry/);
    await assert.rejects(srv.call("move.adopt", { moveId: "mv_1", bundle: theirsOf(await mac.call<MoveBundle>("move.out", { moveId: "mv_1", botIds: [cove.id], to: HARBOR }), { botId: other.id }), projects: {}, from: MAC }), /carries a plan of a bot it doesn't carry/);
    assert.equal(srv.store.botPlans.length, 0);
    const bundle = theirsOf(await mac.call<MoveBundle>("move.out", { moveId: "mv_1", botIds: [cove.id], to: HARBOR }), { state: "started", started: 1 });
    await srv.call("move.adopt", { moveId: "mv_1", bundle, projects: {}, from: MAC });
    srv.bots.start();
    await tick(60);
    assert.deepEqual([srv.store.botPlans.length, srv.store.botTasks.length], [0, 0], "a plan said to be going makes no work there");
    assert.ok(p);
  } finally {
    f.restore();
  }
});
function theirsOf(x: MoveBundle, more: Partial<BotPlan>): MoveBundle {
  const b = structuredClone(x);
  b.plans = [{ ...b.plans![0], ...more }];
  return b;
}
