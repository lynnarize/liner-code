/*
  The person's own order of the Bots list (engine/src/bot-folders.ts): folders and which bots are in them, hidden bots, and a
  bot's pin and unread mark, which are its chat's own. Only about the list: a hidden bot works as before, and no agent tool
  reaches any of it. Claude Code is faked (bots-stand-in.ts). Run with `node --test engine/test/bots-folders.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, BotFolder, EngineEvent, MoveBundle, MovePlan, Snapshot } from "../../contracts/src/index.ts";
import { BOT_FOLDER_NAME_MAX, BOT_FOLDERS_MAX } from "../../contracts/src/index.ts";
import { TOOLS } from "../src/liner-tools.ts";
import { addProject, boot, bootWithGroups, fake, makeBot, makeGroup, repo, resultsIn, tick, until, type Engine } from "./bots-stand-in.ts";

const add = (e: Engine, name: string, botId?: string) => e.call<BotFolder>("bots.folder.add", { name, ...(botId ? { botId } : {}) });
const put = (e: Engine, botId: string, folder: string | null, at?: number) => e.call<BotFolder[]>("bots.folder.put", { botId, folder, ...(at !== undefined ? { at } : {}) });
/** The folders as "name: bot names". */
const seen = (e: Engine) => e.store.botFolders.map((f) => `${f.name}: ${f.bots.map((id) => e.store.bot(id).name).join(" ")}`.trim());
const pinned = (e: Engine, b: Bot) => e.store.thread(b.threadId).pinned;

/** An engine with three bots, no turn running. */
async function rig() {
  const e = boot();
  const [a, b, c] = [await makeBot(e, { name: "Pilot" }), await makeBot(e, { name: "Keel" }), await makeBot(e, { name: "Gull" })];
  return { e, a, b, c };
}

test("A bot goes into a folder last or where it is put, is in one folder at most, and a deleted folder leaves its bots in none", async () => {
  const f = fake();
  try {
    const { e, a, b, c } = await rig();
    const work = await add(e, "  Work ", a.id);
    assert.equal(work.name, "Work", "the spaces round it go");
    const home = await add(e, "Home");
    assert.deepEqual(seen(e), ["Work: Pilot", "Home:"]);
    await put(e, b.id, work.id);
    await put(e, c.id, work.id, 0);
    assert.deepEqual(seen(e), ["Work: Gull Pilot Keel", "Home:"]);
    // Put again where it is, it stays; past the end is the end; another folder takes it out of the first.
    await put(e, c.id, work.id);
    await put(e, a.id, work.id, 99);
    assert.deepEqual(seen(e), ["Work: Gull Keel Pilot", "Home:"]);
    await put(e, a.id, home.id);
    assert.deepEqual(seen(e), ["Work: Gull Keel", "Home: Pilot"]);
    await put(e, c.id, null);
    assert.deepEqual(seen(e), ["Work: Keel", "Home: Pilot"]);
    // A new folder made for a bot takes it along.
    await add(e, "Reading", b.id);
    assert.deepEqual(seen(e), ["Work:", "Home: Pilot", "Reading: Keel"]);
    await e.call("bots.folder.order", { ids: [e.store.botFolders[2].id, home.id, work.id] });
    assert.deepEqual(seen(e), ["Reading: Keel", "Home: Pilot", "Work:"]);
    await e.call("bots.folder.remove", { id: home.id });
    assert.deepEqual(seen(e), ["Reading: Keel", "Work:"]);
    assert.equal(e.store.bots.length, 3, "its bot stays");
  } finally {
    f.restore();
  }
});

test("Folders, their order, what is folded, the pins and the hidden bots are saved and sent to the app", async () => {
  const f = fake();
  try {
    const { e, a, b, c } = await rig();
    const events: EngineEvent[] = [];
    e.store.on((x) => void events.push(x));
    const work = await add(e, "Work", a.id);
    await add(e, "Home");
    await e.call("bots.folder.update", { id: work.id, name: "Day job", folded: true });
    await e.call("bots.hide", { id: b.id, hidden: true });
    await e.call("thread.update", { id: c.threadId, pinned: true });
    await e.call("thread.update", { id: c.threadId, unread: true });
    assert.deepEqual(events.filter((x) => x.type === "bot.folders").map((x) => (x.type === "bot.folders" ? x.folders.map((y) => y.name) : [])), [["Work"], ["Work", "Home"], ["Day job", "Home"]]);
    e.store.flush();
    const s = await boot(e.home).call<Snapshot>("state.get", {});
    assert.deepEqual(s.botFolders?.map((x) => [x.name, x.folded ?? false, x.bots]), [["Day job", true, [a.id]], ["Home", false, []]]);
    assert.deepEqual(s.bots?.map((x) => [x.name, x.hidden ?? false]), [["Pilot", false], ["Keel", true], ["Gull", false]]);
    const chat = s.threads.find((t) => t.id === c.threadId);
    assert.equal(chat?.pinned, true);
    assert.equal(chat?.unread, true);
    // Opened again, and unfolded: nothing left behind in the record.
    assert.deepEqual(await e.call("bots.folder.update", { id: work.id, folded: false }), { id: work.id, name: "Day job", bots: [a.id] });
  } finally {
    f.restore();
  }
});

test("A folder's name is 1 to 60 characters on one line, there are 50 folders at most, and what isn't there is refused", async () => {
  const f = fake();
  try {
    const { e, a } = await rig();
    const long = "x".repeat(BOT_FOLDER_NAME_MAX);
    const one = await add(e, long);
    for (const name of ["", "   ", `${long}x`, 7, null, undefined]) await assert.rejects(async () => e.call("bots.folder.add", { name }), /1 to 60 characters/, String(name));
    for (const name of ["Day\njob", "Day\tjob", "Day\u0000job", "Day\u007fjob", "Day\u2028job"]) await assert.rejects(async () => e.call("bots.folder.add", { name }), /on one line/, JSON.stringify(name));
    await assert.rejects(async () => e.call("bots.folder.update", { id: one.id, name: " " }), /1 to 60 characters/);
    await assert.rejects(async () => e.call("bots.folder.update", { id: one.id, folded: "yes" }), /folded or open/);
    for (let i = 1; i < BOT_FOLDERS_MAX; i++) await add(e, `Folder ${i}`);
    await assert.rejects(async () => add(e, "One more", a.id), /50 folders at most/);
    assert.equal(e.store.botFolders.length, BOT_FOLDERS_MAX);
    for (const [method, p] of [["bots.folder.update", { id: "nope", name: "X" }], ["bots.folder.remove", { id: "nope" }], ["bots.folder.put", { botId: a.id, folder: "nope" }]] as const) await assert.rejects(async () => e.call(method, p), /no such folder/, method);
    await assert.rejects(async () => put(e, "nope", one.id), /no such bot/);
    await assert.rejects(async () => e.call("bots.hide", { id: "nope", hidden: true }), /no such bot/);
    await assert.rejects(async () => e.call("bots.hide", { id: a.id }), /whether the bot is hidden/);
    await assert.rejects(async () => put(e, a.id, one.id, -1), /0 or more/);
    // An order that misses a folder, or names one twice, would lose one.
    const ids = e.store.botFolders.map((x) => x.id);
    for (const bad of [ids.slice(1), [...ids.slice(1), ids[1]], undefined]) await assert.rejects(async () => e.call("bots.folder.order", { ids: bad }), /changed meanwhile/);
    assert.deepEqual(e.store.botFolders.map((x) => x.id), ids);
  } finally {
    f.restore();
  }
});

test("A pinned bot is in no folder: pinning takes it out of its folder, and putting it in one takes its pin off", async () => {
  const f = fake();
  try {
    const { e, a, b } = await rig();
    const work = await add(e, "Work", a.id);
    await put(e, b.id, work.id);
    await e.call("thread.update", { id: a.threadId, pinned: true });
    assert.deepEqual(seen(e), ["Work: Keel"]);
    await e.call("thread.update", { id: a.threadId, pinned: false });
    assert.deepEqual(seen(e), ["Work: Keel"], "unpinned it is in none, not back in the one it left");
    await e.call("thread.update", { id: a.threadId, pinned: true });
    await put(e, a.id, null);
    assert.equal(pinned(e, a), true, "No folder is where a pinned one is already");
    await put(e, a.id, work.id);
    assert.equal(pinned(e, a), undefined);
    assert.deepEqual(seen(e), ["Work: Keel Pilot"]);
    await e.call("thread.update", { id: a.threadId, pinned: true });
    await add(e, "New", a.id);
    assert.equal(pinned(e, a), undefined);
    assert.deepEqual(seen(e), ["Work: Keel", "New: Pilot"]);
    // Only its pin: the rest of a session's sorting is still not a bot's chat's.
    for (const p of [{ done: true }, { archived: true }, { group: "g" }, { snoozedUntil: Date.now() + 1000 }, { pinned: true, done: true }]) await assert.rejects(async () => e.call("thread.update", { id: b.threadId, ...p }), /goes only with its bot/);
  } finally {
    f.restore();
  }
});

test("A group chat and a seat can't be pinned", async () => {
  const f = fake();
  try {
    const e = bootWithGroups();
    const p = await addProject(e, await repo());
    const g = await makeGroup(e, await makeBot(e), p.id);
    await until(() => !e.runtime.isRunning(g.threadId), "the lead answered");
    await assert.rejects(async () => e.call("thread.update", { id: g.threadId, pinned: true }), /goes only with its bot/);
  } finally {
    f.restore();
  }
});

test("A deleted bot leaves its folder, whether or not its name stays for the work it did", async () => {
  const f = fake();
  try {
    const { e, a, b, c } = await rig();
    const p = await addProject(e, await repo());
    const work = await add(e, "Work", a.id);
    for (const x of [b, c]) await put(e, x.id, work.id);
    await e.call("bots.hide", { id: b.id, hidden: true });
    await e.bots.call(b.threadId, "bot_work", { id: "fix", project: p.name, title: "Fix it", brief: "Fix the login form." });
    await until(() => e.store.botTasks[0]?.state === "done" && !e.runtime.isRunning(b.threadId), "its work ended");
    await e.call("bots.remove", { id: b.id });
    assert.equal(e.store.bot(b.id).retired !== undefined, true, "its name stays for its work");
    assert.equal(e.store.bot(b.id).hidden, undefined);
    await e.call("bots.remove", { id: a.id });
    assert.deepEqual(seen(e), ["Work: Gull"]);
    await assert.rejects(async () => put(e, b.id, work.id), /no such bot/);
  } finally {
    f.restore();
  }
});

test("A hidden bot works, hears what came back, asks and answers as before, and comes back to its folder", async () => {
  const f = fake();
  try {
    const { e, a, b } = await rig();
    const p = await addProject(e, await repo());
    await add(e, "Work", a.id);
    const before = e.store.bot(a.id);
    await e.call("bots.hide", { id: a.id, hidden: true });
    assert.deepEqual(e.store.bot(a.id), { ...before, hidden: true }, "nothing else of it changed");
    assert.deepEqual(seen(e), ["Work: Pilot"]);
    await e.call("thread.send", { id: a.threadId, text: "Fix the login" });
    await until(() => e.store.thread(a.threadId).turns === 1 && !e.runtime.isRunning(a.threadId), "it answered");
    await e.bots.call(a.threadId, "bot_work", { id: "fix", project: p.name, title: "Fix it", brief: "Fix the login form." });
    await until(() => resultsIn(e, a.threadId).length === 1 && e.store.thread(a.threadId).turns === 2 && !e.runtime.isRunning(a.threadId), "its work ran, and it heard what came back");
    await e.bots.call(a.threadId, "bot_ask", { question: "Land it?", options: ["Yes", "No"] });
    assert.equal(e.store.thread(a.threadId).status, "waiting");
    // Another change of the bot keeps the mark; showing it leaves nothing of it.
    await e.call("bots.update", { id: a.id, name: "Pilot 2" });
    assert.equal(e.store.bot(a.id).hidden, true);
    await e.call("bots.hide", { id: a.id, hidden: false });
    assert.ok(!("hidden" in e.store.bot(a.id)));
    assert.deepEqual(seen(e), ["Work: Pilot 2"]);
    assert.equal(e.store.bot(b.id).hidden, undefined);
  } finally {
    f.restore();
  }
});

test("A home saved before folders opens with every bot in none, and what an older Liner Code reads of a newer home is as it left it", async () => {
  const f = fake();
  try {
    const { e, a, b } = await rig();
    e.store.flush();
    const file = join(e.home, "state.json");
    const before = JSON.parse(readFileSync(file, "utf8"));
    const { botFolders, ...old } = before;
    assert.deepEqual(botFolders, []);
    writeFileSync(file, JSON.stringify(old));
    const now = boot(e.home);
    assert.deepEqual(now.store.botFolders, []);
    assert.equal(now.store.bots.length, 3);
    await add(now, "Work", a.id);
    await now.call("bots.hide", { id: b.id, hidden: true });
    now.store.flush();
    // The older one reads every key it knows; the folders and the mark are only beside them.
    const { botFolders: made, ...after } = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(made.length, 1);
    assert.deepEqual(Object.keys(after).sort(), Object.keys(old).sort());
    assert.deepEqual(after.bots.map(({ hidden: _h, ...x }: Bot) => x), old.bots);
    assert.deepEqual(after.threads.map((t: { id: string }) => t.id), old.threads.map((t: { id: string }) => t.id));
  } finally {
    f.restore();
  }
});

test("Folders saved wrong are read as far as they are folders, with no bot twice, pinned, or gone", async () => {
  const f = fake();
  try {
    const { e, a, b, c } = await rig();
    await e.call("thread.update", { id: c.threadId, pinned: true });
    e.store.flush();
    const file = join(e.home, "state.json");
    const saved = JSON.parse(readFileSync(file, "utf8"));
    const load = (botFolders: unknown) => {
      writeFileSync(file, JSON.stringify({ ...saved, botFolders }));
      return boot(e.home).store.botFolders;
    };
    assert.deepEqual(load("no"), []);
    assert.deepEqual(load([null, 3, { id: "x" }, { id: "f1", name: "One", folded: 1, bots: [a.id, "gone", a.id, c.id] }, { id: "f2", name: "Two", bots: [a.id, b.id] }, { id: "f3", name: "Three" }]), [
      { id: "f1", name: "One", folded: true, bots: [a.id] },
      { id: "f2", name: "Two", bots: [b.id] },
      { id: "f3", name: "Three", bots: [] },
    ]);
  } finally {
    f.restore();
  }
});

test("A bot that moves to a server and back keeps its folder, its pin and its hidden mark on this Mac, and the server has none of them", async () => {
  const f = fake();
  try {
    const { e: mac, a, b } = await rig();
    const srv = boot(realpathSync(mkdtempSync(join(tmpdir(), "lc-folders-srv-"))));
    srv.bots.server = { name: "harbor", zone: "UTC" };
    const work = await add(mac, "Work", a.id);
    await mac.call("bots.hide", { id: a.id, hidden: true });
    await mac.call("thread.update", { id: b.threadId, pinned: true });
    const go = async (from: Engine, to: Engine, botId: string, moveId: string, name: string) => {
      const plan = await from.call<MovePlan>("move.plan", { botId });
      assert.ok(plan.can, plan.why);
      const bundle = await from.call<MoveBundle>("move.out", { moveId, botIds: plan.botIds, to: { id: "x", name } });
      await to.call("move.adopt", { moveId, bundle, projects: {}, from: { id: "x", name: "the other" } });
      await from.call("move.gone", { moveId });
      await to.call("move.live", { moveId });
      return bundle;
    };
    const bundle = await go(mac, srv, a.id, "mv_1", "harbor");
    await go(mac, srv, b.id, "mv_2", "harbor");
    assert.ok(!("hidden" in bundle.bots[0]));
    assert.deepEqual(srv.store.bots.map((x) => x.hidden), [undefined, undefined]);
    assert.ok(srv.store.threads.every((t) => !t.pinned));
    assert.deepEqual(srv.store.botFolders, []);
    // While it lives there it is sorted here like any other.
    assert.deepEqual(seen(mac), ["Work: Pilot"]);
    await mac.call("bots.hide", { id: a.id, hidden: false });
    await mac.call("bots.hide", { id: a.id, hidden: true });
    assert.equal(mac.store.bot(a.id).lives?.state, "gone");
    // What the server's list says of them stays the server's.
    await srv.call("thread.update", { id: a.threadId, pinned: true });
    await srv.call("bots.hide", { id: b.id, hidden: true });
    await go(srv, mac, a.id, "mv_3", "this Mac");
    await go(srv, mac, b.id, "mv_4", "this Mac");
    assert.equal(mac.store.bot(a.id).lives, undefined);
    assert.equal(mac.store.bot(a.id).hidden, true);
    assert.equal(pinned(mac, a), undefined);
    assert.deepEqual(mac.store.botFolders, [{ id: work.id, name: "Work", bots: [a.id] }]);
    assert.equal(mac.store.bot(b.id).hidden, undefined);
    assert.equal(pinned(mac, b), true);
  } finally {
    f.restore();
  }
});

test("No agent tool sorts the person's Bots list", async () => {
  const f = fake();
  try {
    const { e, a } = await rig();
    assert.deepEqual(TOOLS.filter((t) => /folder|hide|hidden|pin\b/.test(t.name)).map((t) => t.name), []);
    for (const tool of ["bots.folder.add", "bots.hide", "bot_folder", "bot_hide"]) {
      const r = await e.bots.call(a.threadId, tool, { id: a.id, name: "Mine", hidden: true });
      assert.equal(r.isError, true, tool);
    }
    await tick();
    assert.deepEqual(e.store.botFolders, []);
  } finally {
    f.restore();
  }
});
