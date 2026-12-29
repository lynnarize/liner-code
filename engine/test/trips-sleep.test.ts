/*
  This Mac falls asleep and wakes (trips.ts): what goes to the server and what waits, in which order it is said, and that silence, a lost
  answer or a late message never has a session run in two places. Both engines are real; the tool and the wire are stood in for (trips-rig.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Thread, Trip } from "../../contracts/src/index.ts";
import { plainOrigin } from "../src/trips.ts";
import { git, tick, until } from "./bots-stand-in.ts";
import { rig, step, think, type Rig, type Work } from "./trips-rig.ts";

/** At work on the Mac between two steps; one step on the server; and words when it goes on on the Mac. */
const work: Work = async ({ sink, signal, side, cwd, n }) => {
  if (side === "mac" && n === 1) {
    writeFileSync(join(cwd, "a.txt"), "changed here\n");
    await step(sink, signal, "npm test");
    return think(signal);
  }
  if (side === "server") await step(sink, signal, "echo there", () => writeFileSync(join(cwd, "there.txt"), "made there\n"));
  sink.text(side === "server" ? "Finished there." : "Back here.");
};
const between = (r: Rig, id: string) => until(() => r.items(id).some((x) => x.kind === "tool" && x.status === "done"), "the step");
/** A session between two steps, its copy ready on the server. */
async function ready(r: Rig) {
  const id = await r.session();
  await between(r, id);
  await r.mac.trips.refresh(id);
  assert.ok(r.link.calls.includes("trip.put"), "its copy is there");
  return id;
}
const ran = (r: Rig, side: "mac" | "server") => r.f.told.filter((x) => x.side === side).length;

test("A session at work goes on on the server while this Mac sleeps, and is back with its changes once it wakes", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: true });
  r.f.work = work;
  const id = await ready(r);
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 1 });
  assert.equal(r.f.up.mac, 0);
  await until(() => r.guest(id)?.status === "done", "the work there", 1500);
  // Asleep: the engine may run for seconds with the lid shut, and calls nothing home.
  await r.mac.trips.met("s_1");
  await tick(200);
  assert.equal(r.trip(id)?.step, "away");
  await r.mac.call("trips.wake", {});
  await r.at(id, "home");
  assert.equal(r.read("there.txt"), "made there\n");
  assert.deepEqual(r.notes(id), ["went", "back"]);
  const [went, back] = r.items(id).flatMap((x) => (x.kind === "notice" && x.trip ? [x] : []));
  assert.equal(went.text, "Your Mac went to sleep. Moved to harbor.");
  assert.equal(back.text, "Your Mac is awake. Moved back, with changes to 1 file.");
  assert.deepEqual(r.f.twice, []);
  // Said again, it does nothing.
  const calls = r.link.calls.length;
  await r.mac.call("trips.wake", {});
  await tick(50);
  assert.ok(r.link.calls.slice(calls).every((c) => c === "trip.done" || c === "trip.held"));
});

test("A session that ended its one step while the server couldn't take it gets its ready copy by itself once that server can, also after the copy was lost on the way", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: true });
  r.f.work = work;
  const { trips } = r.mac;
  const refresh = trips.refresh.bind(trips);
  let looks = 0;
  trips.refresh = (id) => refresh(id).finally(() => void looks++);
  // As a server says of itself just after it started: its tools aren't found yet. The Mac hears more with its next ping.
  const there = r.list[0].facts!;
  r.list[0].facts = { ...there, tools: there.tools.map((x) => ({ ...x, installed: false })) };
  const id = await r.session();
  await between(r, id);
  await until(() => looks === 1, "the first look", 1500);
  assert.equal(r.link.calls.includes("trip.can"), false);
  r.list[0].facts = there;
  r.link.lose.set("trip.put", "before");
  await until(() => looks === 3, "the copy, and again once it was lost", 1500);
  assert.equal(r.link.calls.filter((c) => c === "trip.put").length, 2);
  // It has its copy now, so it isn't looked at again until a step ends.
  await tick(1300);
  assert.equal(looks, 3);
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 1 });
});

test("A session in the middle of a command stays, its command runs once and to its end, and the chat says what it waited in", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: true });
  let over!: () => void;
  const long = new Promise<void>((ok) => (over = ok));
  r.f.work = async ({ sink, signal }) => {
    await step(sink, signal, "npm run build");
    await step(sink, signal, "npm test", long);
    sink.text("All of it passes.");
  };
  const id = await r.session();
  await between(r, id);
  await r.mac.trips.refresh(id);
  await until(() => r.items(id).some((x) => x.kind === "tool" && x.status === "running"), "the long step");
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 0 });
  assert.ok(r.mac.runtime.isRunning(id), "it is left alone");
  assert.equal(r.link.calls.includes("trip.go"), false);
  await r.mac.call("trips.wake", {});
  over();
  await r.quiet(id);
  assert.equal(ran(r, "mac"), 1);
  assert.equal(r.items(id).filter((x) => x.kind === "tool" && x.title === "Run npm test").length, 1);
  assert.equal(r.items(id).findLast((x) => x.kind === "text")?.kind, "text");
  assert.deepEqual(r.items(id).flatMap((x) => (x.kind === "notice" && x.trip ? [x.text] : [])), ["Your Mac went to sleep. This waits for it. It was in the middle of npm test."]);
});

test("Something left running in the background keeps a session here", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: true });
  r.f.work = work;
  const id = await ready(r);
  r.f.left = ["npm run dev"];
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 0 });
  assert.ok(r.mac.runtime.isRunning(id));
  assert.equal(r.link.calls.includes("trip.go"), false);
});

test("Nothing is sent before the freeze is on disk, nor while a process of the turn is alive", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: true });
  r.f.work = work;
  r.f.ends = 400;
  const id = await ready(r);
  let seen: { up: number; thread?: Thread; trip?: Trip; running: boolean } | undefined;
  r.link.leaves = (method) => {
    if (method !== "trip.go") return;
    const disk = JSON.parse(readFileSync(join(r.homes.mac, "state.json"), "utf8")) as { threads: Thread[]; trips: Trip[] };
    seen = { up: r.f.up.mac, running: r.mac.runtime.isRunning(id), thread: disk.threads.find((x) => x.id === id), trip: disk.trips.find((x) => x.threadId === id) };
  };
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 1 });
  assert.equal(seen?.up, 0, "its process is gone, not only told to go");
  assert.equal(seen?.running, false);
  assert.equal(seen?.thread?.lives?.state, "leaving");
  assert.equal(seen?.thread?.epoch, 1);
  assert.equal(seen?.trip?.step, "leaving");
});

test("A session whose “go” had no answer runs nowhere on this Mac until the server has answered", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: true });
  r.f.work = work;
  const id = await ready(r);
  // The server has it; its answer is lost, and the line with it.
  r.link.lose.set("trip.go", "after");
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 0 });
  assert.equal(r.trip(id)?.step, "leaving");
  r.link.up = false;
  await until(() => ran(r, "server") === 1, "it to work there", 1500);
  await r.mac.call("trips.wake", {});
  await tick(400);
  assert.equal(ran(r, "mac"), 1, "no wait that ran out has it go on here");
  assert.equal(r.trip(id)?.step, "calling");
  assert.ok(r.trip(id)?.unreached);
  assert.ok(r.thread(id).lives);
  // Nor does a restart of this Mac's engine.
  r.restartMac();
  await tick(200);
  assert.equal(ran(r, "mac"), 1);
  r.link.up = true;
  await r.mac.trips.met("s_1");
  await r.at(id, "home");
  assert.equal(r.read("there.txt"), "made there\n");
  assert.deepEqual(r.f.twice, []);
});

test("A “go” that comes after the recall starts nothing", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: true, sleep: 2500 });
  r.f.work = work;
  const id = await ready(r);
  // It lies in a dead connection while the Mac sleeps, and is delivered once the Mac is awake and has been told the server never had it.
  let deliver!: () => void;
  r.link.hold.set("trip.go before", new Promise<void>((ok) => (deliver = ok)));
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 0 });
  assert.equal(r.trip(id)?.step, "leaving");
  await until(() => Boolean(r.trip(id)?.unreached), "the wait to run out", 1500);
  await r.mac.call("trips.wake", {});
  await r.at(id, "kept");
  await until(() => ran(r, "mac") === 2, "it to go on here", 1500);
  deliver();
  await tick(400);
  assert.equal(ran(r, "server"), 0);
  assert.equal(r.guest(id), undefined);
  assert.deepEqual(r.f.twice, []);
  // Nor does the same one said again.
  assert.deepEqual(((await r.server.call("trip.go", r.link.params.find((x) => x.method === "trip.go")!.params)) as { refused?: string }).refused, "old");
});

test("Every way a turn can start is refused for a session that is away, and what is written to it waits", { timeout: 120_000 }, async (t) => {
  const r = await rig(t, { on: true, begin: 60_000 });
  r.f.work = work;
  const id = await ready(r);
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 1 });
  const before = JSON.stringify({ ...r.thread(id), queue: undefined, updatedAt: 0 });
  const items = r.items(id).length;
  // Every call of the app's there is, with this session named the ways a call names one.
  const src = readFileSync(join(import.meta.dirname, "..", "src", "api.ts"), "utf8");
  const methods = [...new Set([...src.matchAll(/^ {4}"([a-zA-Z]+\.[a-zA-Z.]+)": /gm)].map((m) => m[1]))].filter((m) => !m.startsWith("trip.") && !m.startsWith("trips."));
  assert.ok(methods.length > 300, `${methods.length} calls`);
  const went: string[] = [];
  for (const m of methods) {
    // What names no session by either way isn't about this one, and some of those would reach out of the test.
    const p = m.startsWith("thread.") ? { id, threadId: id } : { threadId: id };
    const about = new RegExp(`"${m.replace(/\./g, "\\.")}": (?:async )?\\(?\\{[^}]*\\bthreadId\\b`).test(src) || m.startsWith("thread.");
    if (!about || m === "thread.create" || m === "thread.warmNew") continue;
    await r.mac.call(m, { ...p, text: "x", itemId: "x", queue: [], title: "Another" }).then(() => went.push(m), () => {});
  }
  // Only what reads or sorts, and the queue; the rest of these answer as for a session with nothing there.
  const may = ["thread.items", "thread.load", "thread.output", "thread.shares", "thread.info", "usage.speed", "question.partial", "approval.rules", "checkpoint.diff", "thread.send", "thread.queue", "thread.warm", "precheck.draft", "launch.seen", "agent.commands", "ports.list", "launch.list", "term.list", "swarm.get", "design.list"];
  assert.deepEqual(went.filter((m) => !may.includes(m)), []);
  await r.mac.call("thread.queue", { id, queue: [] });
  // The engine's own ways in, past the calls.
  const e = r.mac.runtime as unknown as Record<string, (...a: unknown[]) => unknown>;
  const tried = async (name: string, ...a: unknown[]) => Promise.resolve().then(() => e[name](id, ...a)).catch(() => "refused");
  const t1 = r.thread(id);
  for (const [name, ...a] of [["goOn", "why"], ["turn", "x", t1.agent, {}], ["review", 1, 1], ["warm"], ["carryOn", "claude:claude-opus-5-5"], ["tryAgain"], ["sendAnyway"], ["prTest", "x"], ["answer", "x", true], ["answerQuestion", "x", {}], ["answerProposal", "x", true], ["delegate", { brief: "x" }], ["spawnSubagent", { prompt: "x" }], ["startGoal", "x"], ["wakeBot", { prompt: "x", from: { kind: "liner" } }], ["carryLater"], ["drain"], ["sendWaited"], ["letGo"], ["releaseQueue"]] as [string, ...unknown[]][]) {
    assert.equal(typeof e[name], "function", name);
    await tried(name, ...a);
  }
  r.mac.runtime.resumeLimited();
  r.mac.runtime.continueAfterRestart();
  await tick(100);
  assert.equal(ran(r, "mac"), 1);
  assert.equal(r.f.up.mac, 0, "and no tool of it was opened");
  // A goal's own record may be made and is stopped; nothing else of the session moved.
  assert.equal(JSON.stringify({ ...r.thread(id), queue: undefined, goal: undefined, updatedAt: 0 }), before);
  assert.equal(r.items(id).filter((x) => x.kind === "turn").length, 1);
  assert.ok(r.items(id).length <= items + 1);
  await r.mac.call("thread.send", { id, text: "Then this" });
  assert.deepEqual(r.thread(id).queue?.map((q) => q.text), ["Then this"]);
  await assert.rejects(r.mac.call("project.remove", { id: r.project.id }), /is on harbor\. Bring it back first/);
  await assert.rejects(r.mac.call("thread.remove", { id }), /is on harbor/);
  // Sorting it is the person's all the same.
  await r.mac.call("thread.update", { id, pinned: true });
  assert.equal(r.thread(id).pinned, true);
});

test("Go on here without it: only while the server doesn't answer, and what it did there is kept beside once it does", { timeout: 60_000 }, async (t) => {
  const r = await rig(t);
  r.f.work = async (x) => (x.side === "server" ? (await step(x.sink, x.signal, "echo there", () => writeFileSync(join(x.cwd, "there.txt"), "made there\n")), think(x.signal)) : work(x));
  const id = await r.session();
  await between(r, id);
  await r.mac.call("trips.send", { threadId: id });
  await r.at(id, "away");
  await until(() => ran(r, "server") === 1 && r.server.store.timeline(id).some((x) => x.kind === "tool" && x.turn === 2 && x.status === "done"), "it to work there", 1500);
  await assert.rejects(r.mac.call("trips.here", { threadId: id }), /answers again/);
  await tick(200);
  assert.equal(r.trip(id)?.step, "away");
  assert.ok(r.server.runtime.isRunning(id), "the press that was refused stopped nothing there");
  await r.mac.call("trips.back", { threadId: id });
  await r.at(id, "home");
  await until(() => !r.trip(id)?.owes && !r.mac.runtime.isRunning(id), "it to be over", 1500);
  assert.deepEqual(r.f.twice, []);

  // Between two steps again, sent, and then the line is gone.
  let n = 0;
  r.f.work = async (x) => {
    if (x.side === "server") return void (await step(x.sink, x.signal, "echo more", () => writeFileSync(join(x.cwd, "more.txt"), "more there\n")), await think(x.signal));
    if (!n++) return think(x.signal);
    x.sink.text("Going on here.");
  };
  await r.mac.call("thread.send", { id, text: "More" });
  await until(() => r.mac.runtime.runningTurn(id) !== undefined && n === 1, "the next turn", 1500);
  await r.mac.call("trips.send", { threadId: id });
  await r.at(id, "away");
  await until(() => r.server.store.timeline(id).some((x) => x.kind === "tool" && x.title === "Run echo more" && x.status === "done"), "it to work there", 1500);
  r.link.up = false;
  const epoch = r.thread(id).epoch!;
  await r.mac.call("trips.here", { threadId: id });
  assert.equal(r.trip(id)?.step, "forced");
  assert.equal(r.thread(id).epoch, epoch + 1);
  await until(() => r.items(id).some((x) => x.kind === "text" && x.text === "Going on here."), "it to go on here", 1500);
  // It runs on there until that server hears of it: the one time, and the person was told.
  assert.ok(r.server.runtime.isRunning(id));
  r.f.twice.length = 0;
  r.link.up = true;
  r.link.calls.length = 0;
  await r.mac.trips.met("s_1");
  assert.equal(r.link.calls[0], "trip.disown", "it hears that before anything else");
  await until(() => !r.trip(id)?.owes, "the server to have stopped", 1500);
  assert.equal(r.server.runtime.isRunning(id), false);
  assert.equal(r.guest(id), undefined);
  assert.throws(() => r.read("more.txt"));
  assert.equal(await git(r.dir, "show", `refs/liner/trips/${r.trip(id)!.id}/there:more.txt`), "more there\n");
  assert.deepEqual(r.notes(id).slice(-2), ["forced", "late"]);
});

test("An answer that comes after the person went on without the server doesn't freeze the session again", { timeout: 60_000 }, async (t) => {
  const r = await rig(t);
  let n = 0;
  r.f.work = async (x) => (x.side === "mac" && !n++ ? think(x.signal) : void x.sink.text("On."));
  const id = await r.session();
  await until(() => n === 1, "the turn");
  let answer!: () => void;
  r.link.hold.set("trip.go after", new Promise<void>((ok) => (answer = ok)));
  // Nothing else gets an answer meanwhile.
  for (const m of ["trip.recall", "trip.held", "trip.disown"]) r.link.never.add(m);
  await r.mac.call("trips.send", { threadId: id });
  await r.at(id, "leaving");
  await until(() => Boolean(r.guest(id)), "the server to have it");
  await r.mac.call("trips.here", { threadId: id });
  await until(() => ran(r, "mac") === 2, "it to go on here", 1500);
  answer();
  await tick(200);
  assert.equal(r.trip(id)?.step, "forced");
  assert.equal(r.thread(id).lives, undefined);
  r.link.never.clear();
  await until(() => !r.trip(id)?.owes, "the server to hear of it", 1500);
  assert.equal(r.guest(id), undefined);
});

test("A disk that can't hold the freeze sends nothing, and the session goes on here", { timeout: 60_000 }, async (t) => {
  const r = await rig(t);
  r.f.work = work;
  const id = await r.session();
  await between(r, id);
  // Full at the very write that freezes it, and with room again right after.
  const { store } = r.mac;
  const flush = store.flush.bind(store);
  let full = 0;
  store.flush = () => {
    if (store.trips.some((x) => x.step === "leaving") && !full++) throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
    flush();
  };
  await r.mac.call("trips.send", { threadId: id });
  await r.at(id, "kept");
  assert.equal(full, 1);
  assert.equal(r.link.calls.includes("trip.go"), false);
  await until(() => ran(r, "mac") === 2, "it to go on here", 1500);
  assert.equal(r.thread(id).lives, undefined);
});

test("A server that can't write a “go” down doesn't answer it, and the Mac waits rather than go on", { timeout: 60_000 }, async (t) => {
  const r = await rig(t);
  r.f.work = work;
  const id = await r.session();
  await between(r, id);
  const { store } = r.server;
  const flush = store.flush.bind(store);
  store.flush = () => {
    throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
  };
  await r.mac.call("trips.send", { threadId: id });
  await until(() => Boolean(r.trip(id)?.error), "it to hear nothing", 1500);
  await tick(200);
  assert.ok(["leaving", "calling"].includes(r.trip(id)!.step));
  assert.equal(ran(r, "mac"), 1);
  assert.equal(ran(r, "server"), 0);
  store.flush = flush;
  await r.mac.trips.met("s_1");
  await r.at(id, "kept");
  await until(() => ran(r, "mac") === 2, "it to go on here", 1500);
  assert.deepEqual(r.f.twice, []);
});

test("Nothing of a project leaves this Mac without its yes, also when the yes is taken back in the middle", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { yes: false });
  r.f.work = work;
  const id = await r.session();
  await between(r, id);
  const plan = await r.mac.call<{ ask?: true; trip?: unknown }>("trips.send", { threadId: id });
  assert.deepEqual([plan.ask, plan.trip], [true, undefined]);
  assert.deepEqual(r.link.calls, []);
  assert.ok(r.mac.runtime.isRunning(id));
  await r.mac.call("trips.answer", { projectId: r.project.id, serverId: "s_1", yes: true });
  // Taken back as its files are about to go.
  r.link.leaves = (m) => void (m === "trip.can" && r.mac.store.putProject({ ...r.mac.store.project(r.project.id), trips: { s_1: { yes: false, at: 1 } } }));
  await r.mac.call("trips.send", { threadId: id });
  await r.at(id, "kept");
  assert.deepEqual(r.link.calls.filter((c) => c === "trip.put" || c === "trip.go"), []);
  assert.ok(r.mac.runtime.isRunning(id), "and nothing of it was stopped");
  assert.equal(plainOrigin("https://me:token@example.com/o/n.git"), "https://example.com/o/n.git");
  assert.equal(plainOrigin("ssh://git@example.com/o/n.git"), "ssh://git@example.com/o/n.git");
  assert.equal(plainOrigin("git@github.com:o/n.git"), "git@github.com:o/n.git");
});

test("With no server, or with Automatic off, a sleep looks at nothing, asks nothing and changes nothing", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: true, yes: false });
  r.f.work = work;
  r.list.length = 0;
  const id = await r.session();
  await between(r, id);
  const file = join(r.homes.mac, "state.json");
  r.mac.store.flush();
  const state = readFileSync(file, "utf8");
  const refs = await git(r.dir, "for-each-ref");
  const started = performance.now();
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 0 });
  await r.mac.call("trips.wake", {});
  assert.ok(performance.now() - started < 100, "the lid feels as before");
  await tick(100);
  r.mac.store.flush();
  assert.equal(readFileSync(file, "utf8"), state);
  assert.equal(await git(r.dir, "for-each-ref"), refs);
  assert.deepEqual(r.link.calls, []);
  assert.equal((r.mac.trips as unknown as { freshens: Map<string, unknown> }).freshens.size, 0, "no copy of it is kept fresh");
  assert.ok(r.mac.runtime.isRunning(id));
  assert.deepEqual(JSON.parse(state).trips, []);
});

test("While the switch is off nothing of it is there: no session goes, by hand neither, no yes is taken, and a server refuses every call", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: false });
  r.f.work = work;
  const id = await r.session();
  await between(r, id);
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 0 });
  await r.mac.call("trips.wake", {});
  const off = /isn't part of this version/;
  for (const [m, p] of [["trips.plan", { threadId: id }], ["trips.send", { threadId: id }], ["trips.answer", { projectId: r.project.id, serverId: "s_1", yes: true }]] as const) await assert.rejects(r.mac.call(m, p), off, m);
  assert.ok(r.mac.runtime.isRunning(id));
  assert.deepEqual([r.mac.store.trips, r.link.calls, r.thread(id).lives, r.mac.store.project(r.project.id).trips], [[], [], undefined, undefined]);
  assert.ok(!(await r.mac.api.hello()).tripsOn);
  // The server's engine too, whoever asks.
  const who = { mac: "mac_1", threadId: id, id: "tr_1", epoch: 1, projectId: "p", from: "p", name: "x", origin: "x", tool: "claude", model: "" };
  for (const m of ["trip.can", "trip.put", "trip.go", "trip.recall", "trip.out", "trip.done", "trip.disown", "trip.held", "trip.drop"]) await assert.rejects(r.server.call(m, who), off, m);
  assert.deepEqual(r.server.store.threads, []);
});

test("Turned off while a session is away, both engines still bring it home, and nothing new goes", { timeout: 60_000 }, async (t) => {
  const r = await rig(t);
  r.f.work = work;
  const id = await ready(r);
  await r.mac.call("trips.send", { threadId: id });
  await r.at(id, "away");
  await until(() => r.guest(id)?.status === "done", "the work there", 1500);
  r.sw.mac = r.sw.server = false;
  r.restartServer();
  r.restartMac();
  await r.at(id, "home");
  assert.equal(r.read("there.txt"), "made there\n");
  await until(() => !r.trip(id)?.owes, "the server to be told", 1500);
  assert.equal(r.server.store.threads.length, 0);
  await assert.rejects(r.mac.call("trips.send", { threadId: id }), /isn't part of this version/);
  await assert.rejects(r.server.call("trip.held", { mac: "mac_1" }), /isn't part of this version/, "with nothing left there it is as if it had never been");
});

test("The Mac's home put back from before a session left finds it on the server and asks, and the person's word brings it back or stops the copy there", { timeout: 90_000 }, async (t) => {
  const r = await rig(t);
  await r.mac.call("settings.save", { continueAfterRestart: false });
  r.f.work = work;
  const id = await r.session();
  await between(r, id);
  await r.mac.runtime.cutBetween(id, { ms: 5000, at: "now" });
  const saved = r.save();
  await r.mac.call("trips.send", { threadId: id });
  await r.at(id, "away");
  await until(() => r.guest(id)?.status === "done", "the work there", 1500);
  // The home of before: that session thinks it lives here, and nothing knows of the trip.
  r.restartMac(saved);
  assert.equal(r.thread(id).lives, undefined);
  await r.mac.trips.met("s_1");
  await tick(150);
  assert.deepEqual([r.trip(id), r.guest(id)?.guest?.state], [undefined, "live"], "nothing is done about it by itself");
  const asked = () => r.mac.trips.strays().find((x) => x.threadId === id && x.here)!.id;
  await r.mac.call("trips.stray", { id: asked(), do: "bring" });
  await r.at(id, "home");
  assert.equal(r.read("there.txt"), "made there\n");
  assert.equal(r.thread(id).epoch, 1);
  await until(() => !r.trip(id)?.owes, "done", 1500);
  assert.deepEqual(r.f.twice, []);

  // And one whose Mac went on since: the server's copy is the older line, and stops.
  r.restartMac(saved);
  // Its number is an old one there: refused, it learns the newer one and goes above it.
  r.server.store.tripSeen(`${r.mac.store.tripMac()}/${id}`, 7);
  await r.mac.call("trips.send", { threadId: id });
  await r.at(id, "kept");
  assert.equal(r.thread(id).epoch, 7);
  await r.mac.call("trips.send", { threadId: id });
  await r.at(id, "away");
  assert.equal(r.thread(id).epoch, 8);
  await until(() => r.guest(id)?.status === "done", "the work there", 1500);
  r.restartMac(saved);
  await r.mac.call("thread.send", { id, text: "Go on by itself" });
  await r.quiet(id);
  await r.mac.trips.met("s_1");
  await assert.rejects(r.mac.call("trips.stray", { id: asked(), do: "bring" }), /went on on this Mac since/);
  await r.mac.call("trips.stray", { id: asked(), do: "here" });
  await until(() => !r.guest(id), "the server to let go of the old copy", 1500);
  assert.deepEqual([r.trip(id)?.step, r.trip(id)?.beside?.why], ["aside", "late"], "and what it did is beside");
  assert.equal(r.thread(id).lives, undefined);
  assert.ok(r.thread(id).epoch! > 1);
  assert.ok(r.items(id).some((x) => x.kind === "user" && x.text === "Go on by itself"), "what was done here since is all there");
});

test("A Mac that falls asleep while a session's ready copy is being brought up to date waits for that, and the session still goes", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: true });
  r.f.work = work;
  const id = await ready(r);
  writeFileSync(join(r.dir, "b.txt"), "changed since\n");
  let answer!: () => void;
  r.link.hold.set("trip.put after", new Promise<void>((ok) => (answer = ok)));
  const puts = () => r.link.calls.filter((x) => x === "trip.put").length;
  const before = puts();
  const fresh = r.mac.trips.refresh(id);
  await until(() => puts() > before, "the newer copy to be sent", 1500);
  await tick(300);
  // The server has the newer copy by now, and this Mac doesn't know it yet.
  const slept = r.mac.call("trips.sleep", {});
  for (let i = 0; i < 25 && !r.link.calls.includes("trip.go"); i++) await tick(100);
  assert.ok(!r.link.calls.includes("trip.go"), "it doesn't go on a copy that is being replaced");
  answer();
  r.link.hold.clear();
  assert.deepEqual(await slept, { went: 1 });
  await fresh;
  await until(() => r.guest(id)?.status === "done", "the work there", 1500);
});

test("Two that bring one session's ready copy up to date at once do it one after the other", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: true });
  r.f.work = work;
  const id = await ready(r);
  let now = 0;
  let most = 0;
  const trips = r.mac.trips as unknown as { fresh(...a: unknown[]): Promise<unknown> };
  const real = trips.fresh.bind(trips);
  trips.fresh = async (...a) => {
    most = Math.max(most, ++now);
    try {
      return await real(...a);
    } finally {
      now--;
    }
  };
  const all: Promise<unknown>[] = [];
  for (const text of ["one", "two", "three"]) {
    writeFileSync(join(r.dir, "b.txt"), `${text}\n`);
    all.push(r.mac.trips.refresh(id), r.mac.trips.refresh(id));
    await tick(10);
  }
  await Promise.all(all);
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 1 });
  assert.equal(r.guest(id)?.guest?.commit, r.trip(id)?.commit);
  assert.equal(most, 1);
});
