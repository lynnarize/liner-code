/*
  Import bots from another computer of yours: the bots there are shown whole (MovePlan.parts, taken field by field), a name that is
  taken here and a pause are said before anything freezes, several moves here go one after another, and the pop-up's words. The
  move itself is the one bot-move.ts and servers-move.test.ts test. The server is the stand-in of servers-fake.ts.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { MoveParts, MovePlan, MoveProject, MoveState, ServerRun } from "../../contracts/src/index.ts";
import { cleanParts, Servers } from "../src/servers.ts";
import { cantShow, computerLine, endedLine, moveChecks, moveNotes, moveNow, movePartsOf, projectsNote, routineNote, toolLacking, unfinished, waitsTurn, waysOut } from "../../ui/src/app/bots/import-words.ts";
import { boot, fake, makeBot } from "./bots-stand-in.ts";
import { dropAnswer, fakeServerSsh, Owner, standInPackage, until, type FakeServer } from "./servers-fake.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const part: MoveParts = {
  id: "b1",
  agent: "@codex:gpt",
  job: "Watch the tides.",
  limit: "shows",
  skills: [{ name: "Tides", when: "a tide is asked for", text: "Read the table." }],
  memory: ["Low water first."],
  routines: [
    { title: "Morning tides", what: "Say today's tides.", when: { kind: "daily", at: "07:00" }, on: true },
    { title: "Build watch", what: "Say what failed.", when: { kind: "check", command: ["gh", "run", "list"], minutes: 15 }, on: true },
  ],
  files: [{ name: "tides.csv", size: 1200 }],
};
const plan = (o: Partial<MovePlan> = {}): MovePlan => ({ botIds: ["b1"], groupIds: [], bots: [{ id: "b1", name: "Keel", face: { kind: "mark" } as never }], groups: [], projects: [], waits: [], routines: 2, sessions: 1, parts: [part], can: true, ...o });

/** This Mac with no bots and a server with three, each its own. */
async function rig(f: FakeServer, mac: Owner, ownNamed?: (name: string, id: string) => string | undefined) {
  const pkg = standInPackage(f.root, "0.0.1");
  const s = new Servers({ home: f.macLiner, env: f.env, move: mac, ownNamed, emit: () => {}, zone: "UTC", package: async () => pkg, retryMs: { first: 100, max: 400 }, waits: { rpcMs: 2000, upMs: 6000, idleMs: 20_000, pollMs: 100, pingMs: 300, carryOn: 0 } });
  const { runId } = s.add({ target: "harbor" });
  const run = await until(() => ((r: ServerRun) => (r.serverId || r.problem ? r : undefined))(s.run({ runId })), 30_000, "the run");
  assert.ok(run.serverId, run.problem?.message);
  const srv = new Owner(join(f.liner, "owner.json"), "harbor", ["Ada", "Bo", "Cy"].map((name, i) => ({ id: `b${i + 1}`, name })));
  return { s, srv, id: run.serverId };
}
const over = (s: Servers, ids: string[]) => until(() => ((l: MoveState[]) => (l.length === ids.length && l.every((m) => ["done", "failed", "stuck", "forced"].includes(m.step)) ? l : undefined))(s.moves().filter((m) => ids.includes(m.id))), 20_000, "the moves to end");

test("A bot is shown whole before it moves here: its job, skills, memory, routines and files as its own computer has them, and only when asked", async () => {
  const f = fake();
  try {
    const e = boot();
    const b = await makeBot(e, { name: "Keel", job: "Watch the tides." });
    await e.call("bots.saveSkill", { id: b.id, name: "Tides", when: "a tide is asked for", text: "Read the table." });
    await e.call("bots.saveMemory", { id: b.id, lines: ["Low water first."], had: [] });
    await e.call("bots.addFile", { id: b.id, name: "tides.csv", data: Buffer.from("a,b").toString("base64") });
    await e.call("bots.addRoutine", { botId: b.id, title: "Morning tides", what: "Say today's tides.", when: { kind: "daily", at: "07:00", zone: "UTC" } });
    const p = await e.call<MovePlan>("move.plan", { botId: b.id, parts: true });
    const one = cleanParts(p.parts, p.botIds)?.[0];
    assert.equal(one?.job, "Watch the tides.");
    assert.deepEqual(one?.skills, [{ name: "Tides", when: "a tide is asked for", text: "Read the table." }]);
    assert.deepEqual(one?.memory, ["Low water first."]);
    assert.deepEqual(one?.files, [{ name: "tides.csv", size: 3 }]);
    assert.deepEqual(one?.routines, [{ title: "Morning tides", what: "Say today's tides.", when: { kind: "daily", at: "07:00", zone: "UTC" }, on: true }]);
    assert.equal((await e.call<MovePlan>("move.plan", { botId: b.id })).parts, undefined);
  } finally {
    f.restore();
  }
});

test("A move is refused in its plan while all bots are paused, not only once it is pressed", async () => {
  const f = fake();
  try {
    const e = boot();
    const b = await makeBot(e, { name: "Keel" });
    assert.equal((await e.call<MovePlan>("move.plan", { botId: b.id })).can, true);
    await e.call("bots.pauseAll", { on: true });
    const p = await e.call<MovePlan>("move.plan", { botId: b.id });
    assert.equal(p.can, false);
    assert.match(p.why ?? "", /All bots are paused/);
  } finally {
    f.restore();
  }
});

test("What a server says of a bot is shown only when every field is what it should be and is of the bots the plan names", () => {
  assert.deepEqual(cleanParts([part], ["b1"])?.[0].skills, part.skills);
  assert.equal(cleanParts([part], ["b2"]), undefined, "another bot's");
  assert.equal(cleanParts([part, part], ["b1", "b2"]), undefined, "one twice, one missing");
  assert.equal(cleanParts([{ ...part, limit: "toString" }], ["b1"]), undefined);
  assert.equal(cleanParts([{ ...part, memory: [{ text: "x" }] }], ["b1"]), undefined);
  assert.equal(cleanParts([{ ...part, routines: [{ title: "x", what: "y", when: { kind: "every", minutes: 1 }, on: true }] }], ["b1"]), undefined);
  assert.equal(cleanParts(undefined, ["b1"]), undefined);
});

test("The bots of a server come here in turn, one move after another, and one that stops halfway lets the next come", async (t) => {
  const f = fakeServerSsh();
  let inside = 0;
  let most = 0;
  // This Mac's half, slow to get the projects ready, as a clone is: two at once would each clone the same one.
  class Slow extends Owner {
    prepare(p: { projects: MoveProject[] }): never {
      inside++;
      most = Math.max(most, inside);
      return new Promise((r) => setTimeout(() => (inside--, r(super.prepare(p))), 150)) as never;
    }
  }
  const mac = new Slow(join(f.root, "mac-owner.json"), "this Mac");
  const r = await rig(f, mac);
  t.after(() => (r.s.stop(), f.cleanup()));
  const seen = await r.s.planMove({ botId: "b1", serverId: r.id, dir: "from", parts: true });
  assert.equal(seen.parts?.[0].job, "The job of Ada");
  dropAnswer(f.liner, "move.gone", "before");
  const ids: string[] = [];
  for (const botId of ["b1", "b2", "b3"]) ids.push((await r.s.move({ botId, serverId: r.id, dir: "from" })).id);
  const ended = await over(r.s, ids);
  assert.equal(most, 1, "never two at once");
  assert.deepEqual(ended.map((m) => m.step), ["stuck", "done", "done"]);
  assert.deepEqual(ended.map((m) => m.bots?.[0].name), ["Ada", "Bo", "Cy"], "a move keeps the names of who it moves");
  assert.deepEqual(mac.awake(), ["b2", "b3"]);
  assert.deepEqual(r.srv.awake(), [], "none is awake on both");
  assert.equal((await r.s.retryMove({ id: ids[0] })).step, "done");
  assert.deepEqual(mac.awake(), ["b1", "b2", "b3"]);
});

test("A bot whose name another bot here has isn't moved, and nothing of it is held on the server", async (t) => {
  const f = fakeServerSsh();
  const mac = new Owner(join(f.root, "mac-owner.json"), "this Mac", [{ id: "x9", name: "ada" }]);
  const r = await rig(f, mac, (name, id) => (id !== "x9" && name.toLowerCase() === "ada" ? "ada" : undefined));
  t.after(() => (r.s.stop(), f.cleanup()));
  const p = await r.s.planMove({ botId: "b1", serverId: r.id, dir: "from" });
  assert.equal(p.can, false);
  assert.match(p.why ?? "", /You have a bot called ada on this Mac already\. Rename one of them first/);
  await assert.rejects(r.s.move({ botId: "b1", serverId: r.id, dir: "from" }), /Rename one of them first/);
  assert.deepEqual(r.srv.awake(), ["b1", "b2", "b3"]);
  assert.equal((await r.s.planMove({ botId: "b2", serverId: r.id, dir: "from" })).can, true);
});

test("Each computer says how it stands and who lives there, and one that can't be reached says so in words", () => {
  assert.equal(computerLine({ state: "connected" }, ["Pilot", "Keel"], false), "Connected. Pilot and Keel live there.");
  assert.equal(computerLine({ state: "connected" }, ["Pilot"], false), "Connected. Pilot lives there.");
  assert.equal(computerLine({ state: "connected" }, ["a", "b", "c", "d"], false), "Connected. 4 bots live there.");
  assert.equal(computerLine({ state: "connected" }, [], false), "Connected. No bots live there.");
  assert.equal(computerLine({ state: "offline", error: "harbor can't be reached right now." }, undefined, false), "Offline. Liner can't reach it now, and keeps trying.");
  assert.deepEqual(cantShow("harbor", false, "ssh: Connection refused"), { title: "harbor can't be reached", line: "It may be off, or the network is down. Its bots stay as they are, and Liner keeps trying.", said: "ssh: Connection refused" });
  assert.equal(cantShow("harbor", true, "No such method.").line, "No such method. Its bots stay as they are.");
  assert.equal(computerLine(undefined, undefined, false), "Connecting to it now.");
  assert.match(computerLine({ state: "connected" }, [], true), /isn't finished/);
});

test("The review of a move says which routines go on, what ends, who must come along and which tool is missing here", () => {
  assert.deepEqual(movePartsOf(part).map((p) => p.label), ["Its job", "1 skill", "1 memory", "2 routines, 1 off", "1 file"]);
  assert.equal(routineNote(part.routines[0]), "Goes on here at the same times.");
  assert.match(routineNote(part.routines[1]), /^Comes switched off/);
  const two = plan({ botIds: ["b1", "b2"], bots: [...plan().bots, { id: "b2", name: "Pilot", face: { kind: "mark" } as never }], waits: [{ id: "w", botId: "b1", title: "the build" }] });
  assert.deepEqual(moveNotes(two, "b1", "harbor"), ["Comes with Pilot: a group lives on one computer.", 'Its wait "the build" ends: its command runs on harbor.']);
  assert.match(moveNotes(plan({ parts: undefined }), "b1", "harbor")[0], /too old to show/);
  assert.equal(projectsNote([plan()]), undefined);
  assert.match(projectsNote([plan({ projects: [{ projectId: "p", name: "Foreshore" }, { projectId: "q", name: "Notes", ticked: true }] })]) ?? "", /^For Foreshore they use your own folder here/);
  const tools = [{ id: "claude", label: "Claude Code", available: true }, { id: "codex", label: "Codex", available: false }];
  assert.equal(toolLacking("@codex:gpt", tools), "Codex");
  assert.equal(toolLacking("@claude:sonnet", tools), undefined);
  assert.deepEqual(moveChecks(part, "Codex"), ["“Build watch” came switched off. Turn it on to let its command run on this Mac.", "Codex isn't ready on this Mac. Set it up in Settings, or give it another model."]);
  assert.deepEqual(moveChecks({ ...part, routines: [part.routines[0]] }, undefined), []);
});

test("A move here says where it stands, waits for the one before it, and offers only the ways out that can work", () => {
  const m = (id: string, step: MoveState["step"], at?: MoveState["at"]) => ({ id, step, dir: "from" as const, ...(at ? { at } : {}) });
  const all = [m("a", "adopt"), m("b", "prepare")];
  assert.equal(waitsTurn(all[1], all), true);
  assert.equal(waitsTurn(all[1], [m("a", "stuck", "freeze"), all[1]]), false, "one that stuck holds nobody up");
  assert.equal(moveNow(all[1], "harbor", true).state, "waiting");
  assert.equal(moveNow(all[0], "harbor", false).state, "working");
  assert.deepEqual(moveNow({ step: "failed", error: "Keel is speaking now." }, "harbor", false), { state: "failed", line: "Stayed on harbor", warn: "Keel is speaking now." });
  assert.equal(endedLine(2, false, false, "harbor"), "They live on this Mac now, and no longer on harbor.");
  assert.equal(endedLine(1, true, true, "harbor"), "One lives on this Mac now. The rest needs a look.");
  assert.match(endedLine(0, true, true, "harbor"), /^It stopped between harbor and this Mac/);
  assert.equal(endedLine(0, true, false, "harbor"), "Your bots are as they were on harbor.");
  assert.equal(unfinished(m("a", "stuck")), true);
  assert.equal(unfinished(m("a", "done")), false);
  assert.equal(unfinished({ dir: "to", step: "stuck" }), false, "a move there is its bot's own page's");
  assert.equal(waysOut(m("a", "stuck", "freeze"), false, "Keel", "harbor").leave, true);
  assert.equal(waysOut(m("a", "stuck", "freeze"), false, "Keel", "harbor").takeBack, undefined, "nothing came yet to take back");
  assert.equal(waysOut(m("a", "stuck", "confirm"), true, "Keel", "harbor").leave, false, "this Mac has it already");
  assert.equal(waysOut(m("a", "stuck", "confirm"), true, "Keel", "harbor").takeBack, undefined, "only while the server can't be reached");
  assert.match(waysOut(m("a", "stuck", "confirm"), false, "Keel", "harbor").takeBack?.title ?? "", /Take Keel back without harbor/);
});

test("Another computer of yours is always in the list, and its bots come by the move their own page makes, never as a copy", () => {
  const pop = ui("bots/ImportBots.tsx");
  assert.match(pop, /\{card\(<I\.server size=\{18\} \/>, "Another computer of yours", "Moves them with their chats, never a copy\.", onComputer\)\}/);
  const from = ui("bots/ImportComputer.tsx");
  assert.match(from, /rpcMac\("servers\.move", \{ botId: t\.b\.id, serverId: at\.id, dir: "from" \}\)/);
  assert.doesNotMatch(from, /importMake|importRead|[^c]rpc\(/, "no second way of bringing a bot in, and every call is the Mac's engine's");
  for (const call of ["retryMove", "keepHere", "takeBack"]) assert.match(from, new RegExp(`rpcMac\\("servers\\.${call}", \\{ id: m\\.id \\}\\)`));
  assert.match(from, /<AddEnvironment bots /, "with no computer yet it leads to Add a computer, for bots");
});
