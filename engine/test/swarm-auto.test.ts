/*
  Workers at once on Auto (Settings.swarmMaxActive "auto"): as many as the lead has work for and this computer's memory holds, never a
  fixed number (contracts/src/swarm-room.ts, engine/src/swarm.ts hasRoom). The computer's memory and disk are made up here. Run with
  `node --test engine/test/swarm-auto.test.ts`.
*/
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import type { EngineEvent, ProviderId, Settings, SwarmMax, SwarmSnapshot, Thread } from "../../contracts/src/index.ts";
import { SWARM_AUTO_MAX, SWARM_ROSTER_MAX, SWARM_SELF_TURNS_MAX, SWARM_SETTLE_MS, clampSwarmMax, emptyUsage, swarmBuilds, swarmCost, swarmFamily, swarmFits, swarmKeptBack, swarmMaxOf, swarmRoom, swarmRoomNow, swarmSelfTurns, type SwarmTaking } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { diskLow, shortOf } from "../src/machine.ts";
import type { OpenOptions, Provider, ProviderSession } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { roomWords, SwarmManager, swarmCoordinatorDirective, swarmCoordinatorRules, swarmWorkerRules, verdictsOf, type SwarmHost } from "../src/swarm.ts";
import { canPause, takesList, teamOf } from "../../ui/src/app/team-list.ts";

const MB = 1024 ** 2;
const GB = 1024 ** 3;
const temps: string[] = [];
const temp = (name: string) => {
  const dir = mkdtempSync(join(tmpdir(), name));
  temps.push(dir);
  return dir;
};
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, what: string, ms = 4000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(5)) if (fn()) return;
  assert.fail(`Timed out: ${what}`);
}

/** One worker of Claude Code's, all it is counted at. */
const ONE = (swarmCost("claude").tool + swarmCost("claude").work) * MB;
const TOTAL = 16 * GB;
/** Free memory that holds this many workers of Claude Code beside what is kept back, on a 16 GB computer. */
const roomFor = (n: number) => swarmKeptBack(TOTAL) + n * ONE + 50 * MB;

/** Teams with made-up tools and a made-up computer. A worker's turn runs until `end` lets it go. */
function made(o: { free?: number; total?: number; disk?: number; git?: boolean; ids?: string[]; max?: SwarmMax; sleepAfter?: number; model?: string; light?: boolean; settings?: Partial<Settings>; home?: string; enable?: boolean } = {}) {
  const home = o.home ?? temp("lc-auto-home-");
  const project = temp("lc-auto-proj-");
  if (o.git) {
    const git = (...a: string[]) => execFileSync("git", a, { cwd: project });
    git("init", "-q", "-b", "main");
    git("config", "user.email", "test@liner.local");
    git("config", "user.name", "Liner Test");
    writeFileSync(join(project, "README.md"), "# Here\n");
    git("add", ".");
    git("commit", "-qm", "First");
  }
  const computer = { memFreeBytes: o.free ?? roomFor(3), memTotalBytes: o.total ?? TOTAL, diskFreeBytes: o.disk ?? 200 * GB, diskTotalBytes: 500 * GB };
  const ids = o.ids ?? ["t"];
  const settings = { swarmHibernateSec: o.sleepAfter ?? 0, swarmWorkspace: "share", swarmStallMonitor: false, swarmAutoPost: true, defaultAccess: "full", ...o.settings } as Settings;
  const threads = new Map(ids.map((id) => [id, { id, projectId: "p", title: id, agent: "@claude:opus", status: "idle", access: "full", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 } as Thread]));
  const events: EngineEvent[] = [];
  const held = new Map<string, () => void>();
  const started: string[] = [];
  const cut: string[] = [];
  const wakes: string[] = [];
  /** Whether the lead is in a turn of its own: then nothing comes in by itself, and nothing wakes it. */
  const lead = { busy: false };
  const turns = new Map<string, NonNullable<OpenOptions["turnFor"]>>();
  let reads = 0;
  let open = 0;
  const host: SwarmHost = {
    home,
    thread: (id) => threads.get(id) ?? assert.fail(`No session ${id}`),
    projectPath: () => project,
    settings: () => settings,
    emit: (e) => void events.push(e),
    patchThread: (id, patch) => Object.assign(threads.get(id)!, patch),
    resolveCoordinator: () => ({ provider: "claude", model: "opus", label: "Opus", ref: "claude:opus" }),
    resolveModel: (ref) => ({ provider: ref.split(":")[0] as ProviderId, model: ref.split(":")[1] ?? "default", label: ref, ref }),
    defaultWorkerModel: () => o.model ?? "claude:opus",
    openWorkerSession: ({ threadId, member, turnFor }): ProviderSession => {
      open++;
      turns.set(`${threadId}/${member.name}`, turnFor!);
      let closed = false;
      return {
        async turn(_prompt, sink, signal) {
          const key = `${threadId}/${member.name}`;
          started.push(key);
          await new Promise<void>((done) => {
            held.set(key, done);
            signal.addEventListener("abort", () => (cut.push(key), done()), { once: true });
          });
          held.delete(key);
          sink.text("Looked.");
        },
        close: () => void (closed || ((closed = true), open--)),
      };
    },
    isCoordinatorBusy: () => lead.busy,
    wakeCoordinator: async (_id, text) => void wakes.push(text),
    logUsage: () => {},
    approve: async () => ({ allow: true }),
    machine: async () => (reads++, { ...computer }),
    ...(o.light ? { countedAs: () => "liner-cli" } : {}),
  };
  const swarm = new SwarmManager(host);
  swarm.memoryForMs = 30;
  swarm.roomAgainMs = 40;
  swarm.roomSoonMs = 10;
  if (o.enable !== false) for (const id of ids) swarm.enable(id, { enabled: true, mode: "swarm", maxActive: o.max ?? "auto" });
  const at = (id = "t") => [...held.keys()].filter((k) => k.startsWith(`${id}/`)).length;
  return {
    home, project, computer, settings, threads, events, started, cut, wakes, lead, host, swarm, at, turnFor: turns,
    reads: () => reads,
    open: () => open,
    end: (key: string) => held.get(key)!(),
    endAll: () => [...held.values()].forEach((f) => f()),
    member: (name: string, id = "t") => swarm.snapshot(id)!.members.find((m) => m.name === name)!,
    add: (args: Record<string, unknown>, id = "t") => swarm.handleTool(id, undefined, "swarm_manage", { action: "add", mode: "read", workspace: "inherit", brief: "Look at your part.", job: "Looking", ...args }),
  };
}

describe("How many workers this computer has room for", () => {
  const now = 10 * SWARM_SETTLE_MS;
  const running = (n: number, age: number, family = "claude"): SwarmTaking[] => Array.from({ length: n }, () => ({ family, since: now - age }));

  it("The figure on screen goes by the memory in all: 5 on 8 GB, 12 on 16 GB, more on more, never past 100 and never none.", () => {
    assert.deepEqual([8, 16, 32, 64].map((g) => swarmRoom(g * GB)), [5, 12, 25, 50]);
    assert.equal(swarmRoom(512 * GB), SWARM_AUTO_MAX);
    assert.equal(swarmRoom(2 * GB), 1);
    assert.equal(swarmRoom(0), 1);
  });

  it("Keeps 2 GB back for the system and the person's own apps, or 15% where that is more.", () => {
    assert.equal(swarmKeptBack(8 * GB), 2 * GB);
    assert.equal(swarmKeptBack(64 * GB), 0.15 * 64 * GB);
    assert.equal(swarmFits({ totalBytes: TOTAL, freeBytes: swarmKeptBack(TOTAL) + ONE - 1, running: [], next: { family: "claude" }, now }), 0);
    assert.equal(swarmFits({ totalBytes: TOTAL, freeBytes: swarmKeptBack(TOTAL) + ONE, running: [], next: { family: "claude" }, now }), 1);
  });

  it("A worker that has just started is counted at all it will take, and one that has settled at the room for what it runs.", () => {
    const free = roomFor(5);
    assert.equal(swarmFits({ totalBytes: TOTAL, freeBytes: free, running: running(3, 1000), next: { family: "claude" }, now }), 2);
    // Settled, their tools are out of the free memory already: 5 workers' worth still free holds 3 more, not 5.
    assert.equal(swarmFits({ totalBytes: TOTAL, freeBytes: free, running: running(3, SWARM_SETTLE_MS), next: { family: "claude" }, now }), 3);
  });

  it("OpenCode's workers share one server, which is counted once and only until it is there.", () => {
    const { tool, work, server } = swarmCost("opencode");
    const free = swarmKeptBack(TOTAL) + (server! + 4 * (tool + work)) * MB;
    assert.equal(swarmFits({ totalBytes: TOTAL, freeBytes: free, running: [], next: { family: "opencode" }, now }), 4);
    assert.equal(swarmFits({ totalBytes: TOTAL, freeBytes: free, running: running(1, 1000, "opencode"), next: { family: "opencode" }, now }), 3);
    assert.equal(swarmFits({ totalBytes: TOTAL, freeBytes: free, running: running(1, SWARM_SETTLE_MS, "opencode"), next: { family: "opencode" }, now }), Math.floor((server! + 4 * (tool + work) - work) / (tool + work)));
  });

  it("Each OpenCode endpoint has a server of its own, and so has a place picked for it to compact at.", () => {
    const { tool, work, server } = swarmCost("opencode");
    const free = swarmKeptBack(TOTAL) + (3 * work + server! + 2 * (tool + work)) * MB;
    const three = running(3, SWARM_SETTLE_MS, "opencode").map((w) => ({ ...w, server: "opencode.api-one" }));
    const fits = (at: string) => swarmFits({ totalBytes: TOTAL, freeBytes: free, running: three, next: { family: "opencode", server: at }, now });
    assert.equal(fits("opencode.api-two"), 2);
    assert.equal(fits("opencode.api-one"), Math.floor((server! + 2 * (tool + work)) / (tool + work)), "on the one that is there already more fit");
  });

  it("As it is now it is said by the free memory, and never as none, since one always may.", () => {
    assert.equal(swarmRoomNow(TOTAL, roomFor(2)), 2);
    assert.equal(swarmRoomNow(TOTAL, 0), 1);
    assert.equal(swarmRoomNow(TOTAL, TOTAL), 12);
  });

  it("One whose tool is open already needs only the room for what it runs.", () => {
    const free = swarmKeptBack(TOTAL) + swarmCost("claude").work * MB;
    assert.equal(swarmFits({ totalBytes: TOTAL, freeBytes: free, running: [], next: { family: "claude" }, now }), 0);
    assert.equal(swarmFits({ totalBytes: TOTAL, freeBytes: free, running: [], next: { family: "claude" }, open: true, now }), 1);
  });

  it("Liner Code Cli is counted at the little it takes, with one place kept for the builds of all that write, and from 0.7.0 as one with no helper process beside it.", () => {
    const cli = { supports: { approvals: true, resume: true, effort: false, plan: true, light: true } };
    assert.equal(swarmFamily("acp.liner-code-cli", cli), "liner-cli");
    assert.equal(swarmFamily("acp.liner-code-cli", { supports: { ...cli.supports, alone: true } }), "liner-cli-alone");
    assert.equal(swarmFamily("acp.goose", { supports: { ...cli.supports, light: undefined } }), "acp", "another agent you added is none");
    assert.equal(swarmFamily("claude.work"), "claude");
    assert.deepEqual([8, 16, 32].map((g) => swarmRoom(g * GB, { family: "liner-cli", reads: true })), [30, 69, SWARM_AUTO_MAX]);
    assert.deepEqual([8, 16, 32].map((g) => swarmRoom(g * GB, { family: "liner-cli" })), [22, 61, SWARM_AUTO_MAX]);
    assert.deepEqual([8, 16].map((g) => [true, false].map((reads) => swarmRoom(g * GB, { family: "liner-cli-alone", reads }))), [[51, 37], [SWARM_AUTO_MAX, SWARM_AUTO_MAX]]);
    assert.equal(swarmRoom(16 * GB, { family: "claude", reads: true }), swarmRoom(16 * GB), "nothing changes for the others");
    // The first that writes beside those that read keeps the place for a build; the next need none of their own.
    const readers = running(10, SWARM_SETTLE_MS, "liner-cli").map((w) => ({ ...w, reads: true }));
    const { tool, work } = swarmCost("liner-cli");
    const free = swarmKeptBack(TOTAL) + (10 * work + 1700 + 2 * (tool + work)) * MB;
    assert.equal(swarmFits({ totalBytes: TOTAL, freeBytes: free, running: readers, next: { family: "liner-cli" }, now }), 2);
    assert.equal(swarmFits({ totalBytes: TOTAL, freeBytes: free - 1, running: readers, next: { family: "liner-cli" }, now }), 1);
  });

  it("One more build starts while the memory holds it beside those that run, a new one counted at all it may take, and the first always does.", () => {
    const at = (free: number, building: number[], n = 0) => swarmBuilds({ totalBytes: TOTAL, freeBytes: swarmKeptBack(TOTAL) + free * MB, running: running(n, SWARM_SETTLE_MS, "liner-cli"), building, now });
    assert.equal(swarmBuilds({ totalBytes: TOTAL, freeBytes: 0, running: running(40, 1000, "liner-cli"), building: [], now }), true);
    assert.deepEqual([at(3400, [now]), at(3399, [now])], [true, false]);
    assert.deepEqual([at(2350, [now - SWARM_SETTLE_MS]), at(2349, [now - SWARM_SETTLE_MS])], [true, false], "what one took a minute ago is missing from the free memory by now");
    assert.deepEqual([at(3400 + 5 * 80, [now], 5), at(3399 + 5 * 80, [now], 5)], [true, false], "beside what the workers take");
  });

  it("The lead is told both figures where workers that only read take far less, and one where they don't.", () => {
    assert.equal(roomWords("claude", "claude", TOTAL), "12");
    assert.equal(roomWords("liner-cli", "liner-cli", TOTAL), "61 that write, or 69 that only read,");
    assert.equal(roomWords("liner-cli-alone", "liner-cli-alone", TOTAL), "100");
    assert.equal(roomWords("claude", "liner-cli", TOTAL), "12 that write, or 69 that only read,");
    assert.match(swarmCoordinatorRules((t) => t, "squad", "auto", "swarm", roomWords("liner-cli", "liner-cli", TOTAL)), /room for up to about 61 that write, or 69 that only read, at once when little else is open/);
  });

  it("Never more than 100 on the whole computer, however much memory it has.", () => {
    assert.equal(swarmFits({ totalBytes: 2048 * GB, freeBytes: 2000 * GB, running: running(97, 1000), next: { family: "claude" }, now }), 3);
    assert.equal(swarmFits({ totalBytes: 2048 * GB, freeBytes: 2000 * GB, running: running(100, 1000), next: { family: "claude" }, now }), 0);
  });

  it("A Liner Code that doesn't know the word runs two at once, as if nothing was set.", () => {
    assert.equal(swarmMaxOf("auto"), "auto");
    assert.equal(swarmMaxOf(9), 4);
    assert.equal(swarmMaxOf(undefined), 2, "and nothing set stays two");
    assert.equal(clampSwarmMax("auto"), 2);
  });
});

describe("A team on Auto", () => {
  it("Runs as many as the memory holds, and the rest wait for memory and start as others end.", async () => {
    const x = made({ free: roomFor(3) });
    try {
      await x.add({ name: "w", n: 6 });
      await until(() => x.at() === 3, "three start");
      await sleep(120);
      assert.equal(x.at(), 3, "and no fourth");
      assert.equal(x.member("w-4").state, "queued");
      assert.equal(x.member("w-4").now, "Waiting for free memory");
      const told = x.events.findLast((e): e is Extract<EngineEvent, { type: "swarm.changed" }> => e.type === "swarm.changed")!.snapshot;
      assert.equal(told.members.find((m) => m.name === "w-6")!.now, "Waiting for free memory", "the app is told");
      assert.deepEqual([told.auto, told.short, told.maxActive], [true, true, 3], "with how many may run now, as a number");
      assert.deepEqual(told.members.filter((m) => m.short).map((m) => m.name), told.members.filter((m) => m.state === "queued").map((m) => m.name), "nobody can say which of them wait for memory");
      x.end("t/w-1");
      await until(() => x.started.includes("t/w-4"), "the next starts as one ends");
      assert.equal(x.at(), 3);
      x.computer.memFreeBytes = roomFor(9);
      await until(() => x.at() === 5, "all start once there is room, with nobody ending");
      assert.equal(x.swarm.snapshot("t")!.short, undefined, "and nobody waits for memory any more");
      assert.deepEqual(x.cut, [], "nothing that ran was ended");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("On Liner Code Cli forty that only read run at once where three of Claude Code's would, and those that write keep room for one build between them.", async () => {
    const x = made({ free: swarmKeptBack(TOTAL) + 40 * 200 * MB, light: true, model: "acp.liner-code-cli:default", git: true });
    try {
      await x.add({ name: "r", n: 40 });
      await until(() => x.at() === 40, "all forty start");
      assert.equal(x.member("r-1").rssMb, swarmCost("liner-cli").tool, "and each is said at what it takes");
      x.endAll();
      await until(() => x.at() === 0, "they end");
      x.computer.memFreeBytes = swarmKeptBack(TOTAL) + (1700 + 3 * 200) * MB;
      await x.add({ name: "w", n: 5, mode: "write", workspace: "share" });
      await until(() => x.at() === 3, "three that write fit");
      await sleep(120);
      assert.equal(x.at(), 3);
      assert.equal(x.member("w-5").now, "Waiting for free memory");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("Builds of a team on Liner Code Cli take turns: as many at once as the memory holds, first come first served, while small commands go at once.", async () => {
    const x = made({ free: swarmKeptBack(TOTAL) + 20_000 * MB, total: 64 * GB, light: true, model: "acp.liner-code-cli:default", git: true });
    try {
      x.swarm.buildsMax = 8;
      await x.add({ name: "w", n: 5, mode: "write", workspace: "share" });
      await until(() => x.at() === 5, "all five start");
      x.computer.memFreeBytes = swarmKeptBack(64 * GB) + (2 * 1700 + 5 * 200) * MB;
      x.swarm["forgetMemory"]();
      const went: string[] = [];
      const over = new Map<string, () => void>();
      const stops = new Map<string, AbortController>();
      const asks = (name: string, command = "npm test") => {
        const stop = new AbortController();
        stops.set(name, stop);
        void x.turnFor.get(`t/${name}`)!(command, stop.signal).then((done) => (went.push(name), over.set(name, done)));
      };
      for (const n of [1, 2, 3, 4, 5]) asks(`w-${n}`);
      await until(() => went.length === 2, "two builds fit");
      await sleep(120);
      assert.deepEqual(went, ["w-1", "w-2"]);
      assert.deepEqual([x.member("w-2").now === "Waiting for its turn to build", x.member("w-3").now], [false, "Waiting for its turn to build"]);
      for (const small of ["git status", "mkdir -p out"]) {
        const at = went.length;
        asks("w-1", small);
        await until(() => went.length === at + 1, `${small} goes at once`);
      }
      // One stopped while it waits takes no place, and the one after it goes.
      stops.get("w-3")!.abort();
      await until(() => went.includes("w-3"), "the stopped one is let go");
      over.get("w-2")!();
      await until(() => went.includes("w-4"), "the next goes as one ends");
      await sleep(60);
      assert.ok(!went.includes("w-5"));
      assert.notEqual(x.member("w-4").now, "Waiting for its turn to build");
      // A turn that ended gives its build's place back, whatever its tool said of it.
      x.end("t/w-4");
      await until(() => went.includes("w-5"), "the last goes");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("The time a worker's build waits for its turn isn't taken from its turn's own limit.", async () => {
    const x = made({ free: swarmKeptBack(TOTAL) + 5000 * MB, light: true, model: "acp.liner-code-cli:default", git: true });
    try {
      x.swarm.buildsMax = 1;
      x.swarm.turnMs = 1500;
      await x.add({ name: "w", n: 2, mode: "write", workspace: "share" });
      await until(() => x.at() === 2, "both start");
      const signal = new AbortController().signal;
      const first = await x.turnFor.get("t/w-1")!("npm test", signal);
      const second = x.turnFor.get("t/w-2")!("npm test", signal);
      await until(() => x.cut.includes("t/w-1"), "the one that builds runs into its limit");
      assert.deepEqual(x.cut, ["t/w-1"]);
      first();
      await second;
      await until(() => x.cut.includes("t/w-2"), "the other has the rest of its own from here on");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("Always has one at work, however little memory is free, so no team waits for ever.", async () => {
    const x = made({ free: 0 });
    try {
      await x.add({ name: "w", n: 3 });
      await until(() => x.at() === 1, "one starts");
      await sleep(120);
      assert.equal(x.at(), 1);
      x.end("t/w-1");
      await until(() => x.started.includes("t/w-2"), "then the second");
      x.end("t/w-2");
      await until(() => x.started.includes("t/w-3"), "then the third");
      assert.deepEqual(x.cut, []);
    } finally {
      await x.swarm.dispose();
    }
  });

  it("Counts the workers of every team on the computer, those of a fixed number too.", async () => {
    const x = made({ free: roomFor(4), ids: ["a", "b", "c"] });
    try {
      // Long enough that only the end of a turn has the queues looked at again here.
      x.swarm.roomAgainMs = 60_000;
      x.swarm.updateConfig("c", { maxActive: 2 });
      await x.add({ name: "w", n: 2 }, "c");
      await until(() => x.at("c") === 2, "the fixed team's two start");
      await x.add({ name: "w", n: 5 }, "a");
      await until(() => x.at("a") === 2, "two more fit");
      await x.add({ name: "w", n: 5 }, "b");
      await until(() => x.at("b") === 1, "the third team has its one");
      await sleep(100);
      assert.deepEqual([x.at("a"), x.at("b"), x.at("c")], [2, 1, 2]);
      // One of another team's ends: whoever waited for its memory goes on.
      x.end("c/w-1");
      x.end("c/w-2");
      await until(() => x.at("a") + x.at("b") >= 4, "their room goes to the teams that wait");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("Puts workers with nothing to do to sleep before anyone waits long for memory, another team's on Auto among them, and none of a team with a number.", async () => {
    const x = made({ free: roomFor(8), ids: ["a", "b", "own"], sleepAfter: 300 });
    try {
      x.swarm.updateConfig("own", { maxActive: 2 });
      await x.add({ name: "warm" }, "own");
      await x.add({ name: "idle", n: 2 }, "a");
      await until(() => x.at("a") === 2 && x.at("own") === 1, "all start");
      x.endAll();
      await until(() => ["idle-1", "idle-2"].every((n) => x.member(n, "a").state === "waiting") && x.member("warm", "own").state === "waiting", "they stay warm");
      assert.equal(x.open(), 3);
      x.computer.memFreeBytes = roomFor(1);
      await x.add({ name: "w", n: 3 }, "b");
      await until(() => ["idle-1", "idle-2"].every((n) => x.member(n, "a").state === "hibernated"), "they are put to sleep for it");
      assert.equal(x.open(), x.at("b") + 1, "their tools are closed");
      assert.equal(x.member("warm", "own").state, "waiting", "one with a number keeps its own as warm as it did");
      assert.deepEqual(x.cut, []);
    } finally {
      await x.swarm.dispose();
    }
  });

  it("Reads the memory once for a crowd, and not at all once nobody waits or the engine is closed.", async () => {
    const x = made({ free: roomFor(2) });
    try {
      x.swarm.memoryForMs = 1000;
      await x.add({ name: "w", n: 20 });
      await until(() => x.at() === 2, "two start");
      assert.ok(x.reads() <= 2, `read ${x.reads()} times for twenty`);
      x.computer.memFreeBytes = roomFor(40);
      x.swarm.memoryForMs = 30;
      await until(() => x.at() === 20, "all start");
      const seen = x.reads();
      await sleep(150);
      assert.equal(x.reads(), seen, "nobody waits, so nobody asks");
      x.computer.memFreeBytes = 0;
      await x.add({ name: "late", n: 2 });
      await until(() => x.member("late-1").now === "Waiting for free memory", "one waits");
      await x.swarm.dispose();
      assert.equal(x.swarm["roomTimer"], undefined);
      const last = x.reads();
      const began = x.started.length;
      x.computer.memFreeBytes = roomFor(40);
      await sleep(150);
      assert.equal(x.reads(), last);
      assert.equal(x.started.length, began, "nothing starts in a closed engine");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("Shares the places between teams that wait at the same time, and one with more than its share gives none up.", async () => {
    const x = made({ free: 0, ids: ["a", "b", "c"] });
    try {
      x.swarm.roomAgainMs = 60_000;
      for (const id of ["a", "b", "c"]) await x.add({ name: "w", n: 9 }, id);
      x.computer.memFreeBytes = roomFor(8);
      x.end("a/w-1");
      await until(() => x.at("a") + x.at("b") + x.at("c") === 8, "eight fit");
      assert.deepEqual([x.at("a"), x.at("b"), x.at("c")].sort(), [2, 3, 3], "the first to ask has no more than the others");
      // One comes later, with the places given out: it has its one, and the next that is free.
      x.threads.set("late", { ...x.threads.get("a")!, id: "late" });
      x.swarm.enable("late", { enabled: true, mode: "swarm", maxActive: "auto" });
      await x.add({ name: "w", n: 3 }, "late");
      await until(() => x.at("late") === 1, "the late one has its one");
      assert.deepEqual(x.cut, []);
      // Nine are at it where eight fit, so two have to end before there is a place.
      for (const id of ["a", "b", "c"].filter((id) => x.at(id) === 3)) x.end(x.started.filter((k) => k.startsWith(`${id}/`)).at(-1)!);
      await until(() => x.at("late") === 2, "and the next place, before the team that has more");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("One that waits for another writer says so, not that memory is short, however short it was a moment ago.", async () => {
    const x = made({ free: 0 });
    try {
      for (const name of ["wa", "wb"]) await x.add({ name, mode: "write", workspace: "inherit" });
      await x.add({ name: "r", n: 3 });
      await until(() => x.member("r-1").now === "Waiting for free memory", "the readers wait for memory");
      assert.equal(x.member("wb").now, "Waiting for an active process slot", "and the second writer for the first");
      assert.equal(x.swarm.snapshot("t")!.short, true);
      x.computer.memFreeBytes = roomFor(40);
      await until(() => x.at() === 4, "the readers start");
      assert.deepEqual([x.member("wb").now, x.swarm.snapshot("t")!.short], ["Waiting for an active process slot", undefined]);
      assert.equal(x.member("wb").short, undefined, "one that waits for another writer is counted with those that wait for memory");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("A team its lead closes while some wait for their turn, or whose last one in line is put to sleep, is at rest on screen once those at work are done.", async () => {
    for (const how of ["closed", "asleep"] as const) {
      const x = made({ max: 1 });
      try {
        await x.add({ name: "a" });
        await x.add({ name: "b" });
        await until(() => x.at() === 1, "the first starts");
        const team = () => teamOf(x.swarm.snapshot("t")!, []);
        assert.equal(takesList(team()), true);
        if (how === "closed") x.swarm.post("t", { from: "coordinator", text: "[done] That is enough." });
        else x.swarm.hibernate("t", "b");
        assert.equal(x.member("b").state, "hibernated");
        assert.equal(canPause(team()), true, "the first still works");
        x.end("t/a");
        await until(() => x.member("a").state === "hibernated", "the first is done");
        assert.deepEqual([takesList(team()), canPause(team())], [false, false], `${how}: the list waits for one whose turn never comes`);
      } finally {
        await x.swarm.dispose();
      }
    }
  });

  it("A look at the memory that never comes back is given up, and the next one counts.", async () => {
    const x = made({ free: roomFor(9), git: true });
    const well = x.host.machine;
    x.swarm.machineMs = 40;
    x.host.machine = () => new Promise(() => {});
    try {
      await x.add({ name: "w", n: 6 });
      await until(() => x.member("w-6").now === "Waiting for free memory", "nobody knows of any room");
      assert.equal(x.at(), 1);
      const writer = await x.add({ name: "writer", mode: "write", workspace: "share" });
      assert.match(writer.text, /none could be made: how much room its disk has couldn't be found out\. It wasn't added/);
      x.host.machine = well;
      await until(() => x.at() === 6, "all start once it answers");
      x.host.machine = () => {
        throw new Error("gone");
      };
      await sleep(50);
      await x.add({ name: "v", n: 2 });
      await until(() => x.member("v-1").now === "Waiting for free memory", "one that breaks has no room either");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("A computer whose memory can't be read goes on one by one.", async () => {
    const x = made();
    x.swarm["host"].machine = () => Promise.reject(new Error("no sysctl"));
    try {
      await x.add({ name: "w", n: 2 });
      await until(() => x.at() === 1, "one starts");
      await sleep(100);
      assert.equal(x.at(), 1);
      x.end("t/w-1");
      await until(() => x.started.includes("t/w-2"), "and the other after it");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("Changed to a number while it runs, it keeps to that number, and back.", async () => {
    const x = made({ free: roomFor(3) });
    try {
      await x.add({ name: "w", n: 8 });
      await until(() => x.member("w-8").now === "Waiting for free memory", "some wait");
      const fixed = x.swarm.updateConfig("t", { maxActive: 1 });
      assert.deepEqual([fixed.auto, fixed.maxActive, x.threads.get("t")!.swarm!.maxActive], [undefined, 1, 1]);
      assert.equal(x.member("w-8").now, "Waiting for an active process slot", "it no longer waits for memory");
      x.computer.memFreeBytes = roomFor(20);
      x.end("t/w-1");
      x.end("t/w-2");
      await sleep(120);
      assert.equal(x.at(), 1);
      x.swarm.updateConfig("t", { maxActive: "auto" });
      assert.equal(x.threads.get("t")!.swarm!.maxActive, "auto");
      await until(() => x.at() === 6, "all the rest start");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("Picked in Settings after the session began, it holds from the lead's next turn, unless the session has a number of its own.", async () => {
    const x = made({ enable: false, ids: ["t", "own"], settings: { swarmMaxActive: 2 } });
    x.threads.get("t")!.swarm = { enabled: true, mode: "swarm" };
    x.threads.get("own")!.swarm = { enabled: true, mode: "swarm", maxActive: 3 };
    try {
      assert.deepEqual([x.swarm.snapshot("t")!.maxActive, x.swarm.snapshot("own")!.maxActive], [2, 3]);
      x.settings.swarmMaxActive = "auto";
      for (const id of ["t", "own"]) x.swarm.onCoordinatorTurn(id, "working");
      assert.equal(x.swarm.snapshot("t")!.auto, true, "the lead is told of Auto, and its team would still run two");
      assert.equal(x.threads.get("t")!.swarm!.maxActive, undefined);
      assert.deepEqual([x.swarm.snapshot("own")!.auto, x.swarm.snapshot("own")!.maxActive], [undefined, 3]);
    } finally {
      await x.swarm.dispose();
    }
  });

  it("Whatever else is set on a session, a number nobody picked for it isn't kept there, so Settings reaches it.", async () => {
    const x = made({ enable: false, free: 0, ids: ["t"], settings: { swarmMaxActive: "auto" } });
    try {
      x.swarm.enable("t", { enabled: true, mode: "teamwork" });
      await x.swarm.handleTool("t", undefined, "swarm_manage", { action: "title", title: "Tide tables" });
      x.swarm.updateConfig("t", { stallMonitor: true });
      assert.equal(x.threads.get("t")!.swarm!.maxActive, undefined);
      await x.add({ name: "w", n: 6 });
      await until(() => x.member("w-6").now === "Waiting for free memory", "five wait");
      // The person picks four: those who may run now do, and don't wait for a turn to end.
      x.settings.swarmMaxActive = 4;
      x.swarm.onCoordinatorTurn("t", "working");
      await until(() => x.at() === 4, "four run");
      x.settings.swarmMaxActive = 3;
      x.swarm.settingChanged();
      assert.equal(x.swarm.snapshot("t")!.maxActive, 3, "and a change is there at once");
      assert.equal(x.at(), 4, "with nobody ended for it");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("Sessions from before keep a number somebody may have picked, and let go of one that only says what Settings said.", () => {
    const thread = (id: string, maxActive?: SwarmMax) => ({ id, projectId: "p", title: id, agent: "claude", status: "idle", access: "auto", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, swarm: { enabled: true, mode: "teamwork", hibernateSec: 30, ...(maxActive ? { maxActive } : {}) } });
    const write = (settings: object) => {
      const home = temp("lc-auto-moved-");
      writeFileSync(join(home, "state.json"), JSON.stringify({ projects: [{ id: "p", name: "p", path: home, git: false, createdAt: 1 }], threads: [thread("two", 2), thread("three", 3), thread("four", 4), thread("none")], settings: { onboarded: true, settleVersion: 2, accessVersion: 2, pairVersion: 1, ...settings } }));
      return home;
    };
    const of = (home: string) => {
      const store = new Store(home);
      store.flush();
      return ["two", "three", "four", "none"].map((id) => store.thread(id).swarm!.maxActive);
    };
    const home = write({ swarmMaxActive: 3 });
    assert.deepEqual(of(home), [undefined, undefined, 4, undefined]);
    assert.equal(new Store(home).thread("four").swarm!.hibernateSec, 30, "and nothing else of them");
    assert.deepEqual(of(write({ swarmMaxActive: 3, swarmVersion: 1 })), [2, 3, 4, undefined], "once only: a number picked since stays, whatever it is");
  });

  it("Is kept as a number and a word beside it, so an older Liner Code that opens the team runs two and what it changes holds.", async () => {
    const x = made({ free: roomFor(3) });
    const file = join(x.home, "swarms", "t", "state.json");
    const kept = JSON.parse(readFileSync(file, "utf8"));
    await x.swarm.dispose();
    assert.deepEqual([kept.maxActive, kept.auto], [2, true]);
    // The older one was asked for three: it writes its number and leaves the word it doesn't know.
    writeFileSync(file, JSON.stringify({ ...kept, maxActive: 3 }));
    const y = made({ home: x.home, enable: false });
    y.threads.get("t")!.swarm = { enabled: true, mode: "swarm", maxActive: 3 };
    try {
      const s = y.swarm.snapshot("t") as SwarmSnapshot;
      assert.deepEqual([s.auto, s.maxActive], [undefined, 3]);
    } finally {
      await y.swarm.dispose();
    }
  });
});

describe("How big a team may get", () => {
  it("Holds up to 100 on Auto and 12 on a number, and one add makes as many as asked.", async () => {
    const x = made({ free: 0 });
    try {
      const r = await x.add({ name: "w", n: 40 });
      assert.equal(r.isError, undefined, r.text);
      assert.match(r.text, /^Added 40 workers/);
      assert.match(r.text, /@w-40/);
      const over = await x.add({ name: "v", n: 61 });
      assert.match(over.text, /at most 100 live workers; 40 are on it, so 61 more don't fit/);
      assert.equal(x.swarm.snapshot("t")!.members.length, 41, "and nobody of that add is on it");
      x.swarm.updateConfig("t", { maxActive: 2 });
      assert.match((await x.add({ name: "one" })).text, new RegExp(`at most ${SWARM_ROSTER_MAX} live workers`));
    } finally {
      await x.swarm.dispose();
    }
  });

  it("Every report of a big team reaches its lead, however long the first ones waited for the last.", async () => {
    const x = made({ total: 1024 * GB, free: 900 * GB });
    try {
      await x.add({ name: "w", n: 60 });
      await until(() => x.at() === 60, "sixty start");
      for (const part of [1, 2, 3, 4]) for (let i = 1; i <= 60; i++) x.swarm.post("t", { from: `w-${i}`, text: `@coordinator Part ${part} of ${i} is read.` });
      assert.equal(x.wakes.length, 0, "they wait for the whole team");
      assert.equal(x.swarm.snapshot("t")!.posts.length, 200, "the app holds the newest");
      x.endAll();
      await until(() => x.wakes.length === 1, "the lead is woken once");
      for (let i = 1; i <= 60; i++) assert.match(x.wakes[0], new RegExp(`@w-${i} -> @coordinator`), `@w-${i}'s`);
      assert.match(x.wakes[0], /Part 1 of 1 is read\./);
    } finally {
      await x.swarm.dispose();
    }
  });

  it("What the lead has not read stays on the board, whoever was ended since, and where it can't it is told which is gone.", async () => {
    const x = made({ total: 1024 * GB, free: 900 * GB });
    try {
      x.lead.busy = true;
      await x.add({ name: "w", n: 30 });
      await until(() => x.at() === 30, "thirty start");
      for (let part = 1; part <= 9; part++) for (let i = 1; i <= 30; i++) x.swarm.post("t", { from: `w-${i}`, text: `@coordinator P${part}W${i}.` });
      for (let i = 1; i <= 20; i++) await x.swarm.killWorker("t", `w-${i}`);
      const all = x.swarm.heldDigest("t");
      for (let part = 1; part <= 9; part++) for (let i = 1; i <= 30; i++) assert.ok(all.includes(`P${part}W${i}.`), `P${part}W${i} never reached the lead`);
      assert.doesNotMatch(all, /filled up/);
      // Read, they may go: the board doesn't grow for ever.
      x.swarm.post("t", { from: "w-30", text: "@coordinator One more." });
      assert.ok(x.swarm["runs"].get("t")!.posts.length <= 200, `${x.swarm["runs"].get("t")!.posts.length} are kept`);
      // A worker that sleeps still has to read what is for it.
      x.swarm.post("t", { from: "coordinator", text: "@w-30 Look at the harbour too." });
      x.swarm.boardHardMax = 250;
      for (let i = 1; i <= 260; i++) x.swarm.post("t", { from: "w-29", text: `@coordinator L${i}.` });
      const told = x.swarm.heldDigest("t");
      assert.match(told, /^\[The board filled up: \d+ posts you had not read, between #\d+ and #\d+, are gone\. Ask whoever's report you miss for it again\.\]/);
      assert.match(told, /L260\./);
      assert.doesNotMatch(x.swarm.heldDigest("t") + (await x.swarm.handleTool("t", undefined, "swarm_read", { since: 0 })).text, /filled up/, "said once");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("A member still gets the words for it, however much the others wrote since.", async () => {
    const x = made({ free: 0 });
    try {
      x.lead.busy = true;
      await x.add({ name: "busy" });
      await x.add({ name: "waits" });
      x.swarm.post("t", { from: "coordinator", text: "@waits Mind the daylight saving." });
      for (let i = 1; i <= 300; i++) x.swarm.post("t", { from: "busy", text: `@coordinator N${i}.` });
      x.swarm.heldDigest("t");
      for (let i = 1; i <= 300; i++) x.swarm.post("t", { from: "busy", text: `@coordinator M${i}.` });
      assert.ok(x.swarm["runs"].get("t")!.posts.some((p) => p.text.includes("daylight saving")));
    } finally {
      await x.swarm.dispose();
    }
  });

  it("Reading the board gives the oldest first and as much as fits, says what is left, and takes nothing for read that it didn't give.", async () => {
    for (const max of ["auto", 4] as const) {
      const x = made({ total: 1024 * GB, free: 900 * GB, max });
      const read = async (args: object = {}) => (await x.swarm.handleTool("t", undefined, "swarm_read", args as Record<string, unknown>)).text;
      try {
        x.lead.busy = true;
        await x.add({ name: "w", n: 3 });
        for (let i = 1; i <= 60; i++) x.swarm.post("t", { from: "w-1", text: `@coordinator REPORT-${i}.` });
        const seq = (i: number) => x.swarm["runs"].get("t")!.posts.find((p) => p.text.includes(`REPORT-${i}.`))!.seq;
        const first = await read();
        assert.match(first, /REPORT-1\./, `${max}: the oldest first`);
        assert.doesNotMatch(first, /REPORT-60\./);
        const left = /\((\d+) more posts after #(\d+): read on with since (\d+)\.\)/.exec(first)!;
        assert.ok(left, `it doesn't say what is left:\n${first.slice(-200)}`);
        const given = [...first.matchAll(/REPORT-(\d+)\./g)].map((m) => Number(m[1]));
        assert.deepEqual([Number(left[1]), Number(left[2])], [60 - given.length, seq(given.at(-1)!)]);
        const rest = x.swarm.heldDigest("t");
        for (let i = 1; i <= 60; i++) assert.ok((first + rest).includes(`REPORT-${i}.`), `${max}: REPORT-${i} was taken for read and never given`);
        // Asked from a number: that one is there, and what lies before it is not taken for read.
        for (let i = 61; i <= 85; i++) x.swarm.post("t", { from: "w-2", text: `@coordinator REPORT-${i}. ${"long ".repeat(700)}END-${i}` });
        const from = await read({ since: seq(66) - 1 });
        assert.match(from, /END-66/);
        assert.ok(from.length < 45_000, `${from.length} characters in one answer, which a tool cuts off`);
        assert.match(from, /more posts after #/);
        const then = x.swarm.heldDigest("t");
        for (let i = 61; i <= 85; i++) assert.ok(then.includes(`REPORT-${i}.`) || then.includes(`#${seq(i)} [main] @w-2 -> @coordinator (`), `REPORT-${i}`);
        assert.match(await read(), /No new board posts .* Give since to read older ones again/);
        assert.match(await read({ since: 0 }), /REPORT-1\./, "older ones can be read again");
      } finally {
        await x.swarm.dispose();
      }
    }
  });

  it("Says what an add left out, on a number and on Auto, instead of dropping it without a word.", async () => {
    const tasks = Array.from({ length: 11 }, (_, i) => `Read part ${i + 1}`);
    const x = made({ max: 2, ids: ["t", "auto"] });
    try {
      x.swarm.updateConfig("auto", { maxActive: "auto" });
      const r = await x.add({ name: "r", tasks });
      assert.match(r.text, /^Added 8 workers/);
      assert.match(r.text, /8 of the 11 you asked for: one add makes at most 8\. Nobody has tasks 9 to 11, from "Read part 9" on yet/);
      const all = await x.add({ name: "r", tasks }, "auto");
      assert.match(all.text, /^Added 11 workers/);
      assert.doesNotMatch(all.text, /you asked for/);
      const many = made({ free: 0 });
      const cut = await many.add({ name: "r", n: 130 });
      assert.match(cut.text, /^Added 100 workers.*100 of the 130 you asked for: one add makes at most 100\. Add the rest with another\./s);
      await many.swarm.dispose();
    } finally {
      await x.swarm.dispose();
    }
  });

  it("An add that breaks off halfway says who is at work already.", async () => {
    const x = made();
    try {
      await x.add({ name: "r-3" });
      const r = await x.add({ name: "r", n: 5 });
      assert.equal(r.isError, undefined, r.text);
      assert.match(r.text, /^Added 2 workers \(@r-1, @r-2\)/);
      assert.match(r.text, /Only 2 of 5: Worker @r-3 is already on the roster\./);
      const long = await x.add({ name: "a-name-of-twentytwo-ch", n: 12 });
      assert.match(long.text, /too long a name for 12 of them/);
      assert.ok(!x.swarm.snapshot("t")!.members.some((m) => m.name.startsWith("a-name")), "nobody was added under it");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("A disk that is nearly full gets no more worktrees on Auto, with the reason, and readers still come.", async () => {
    const x = made({ git: true, disk: 3 * GB, settings: { worktreePlace: "inside" } });
    try {
      const writer = await x.add({ name: "writer", mode: "write", workspace: "share" });
      assert.equal(writer.isError, true);
      assert.match(writer.text, /@writer needs a worktree of its own and none could be made: the disk is nearly full \(3 GB free\)\. It wasn't added\./);
      assert.equal((await x.add({ name: "reader" })).isError, undefined);
      x.computer.diskFreeBytes = 12 * GB;
      const now = await x.add({ name: "writer", mode: "write", workspace: "share" });
      assert.equal(now.isError, undefined, `a big disk with room for worktrees is not short: ${now.text}`);
      x.swarm.updateConfig("t", { maxActive: 2 });
      x.computer.diskFreeBytes = 3 * GB;
      assert.equal((await x.add({ name: "second", mode: "write", workspace: "share" })).isError, undefined, "on a number the person picked how many");
    } finally {
      await x.swarm.dispose();
    }
    const disk = { memFreeBytes: 8 * GB, memTotalBytes: TOTAL, load1: 0, cpus: 8 };
    assert.equal(diskLow({ diskFreeBytes: 12 * GB, diskTotalBytes: 500 * GB }), false);
    assert.deepEqual(shortOf({ ...disk, diskFreeBytes: 12 * GB, diskTotalBytes: 500 * GB }), ["disk"], "though Maintenance has a word to say about it");
    assert.equal(diskLow({ diskFreeBytes: 0, diskTotalBytes: 0 }), false, "one that can't be read isn't taken for full");
  });

  it("May start more turns by itself the more of them there are, and still pauses a team that never ends.", async () => {
    assert.equal(swarmSelfTurns(3), SWARM_SELF_TURNS_MAX);
    assert.equal(swarmSelfTurns(30), 120);
    assert.equal(swarmSelfTurns(5000), 400);
    const x = made({ free: roomFor(200), total: 1024 * GB });
    x.computer.memFreeBytes = 900 * GB;
    try {
      x.swarm.selfTurnsMax = 2;
      await x.add({ name: "w", n: 6 });
      await until(() => x.at() === 6, "six start, past a limit of two");
      assert.equal(x.swarm.snapshot("t")!.paused, undefined);
      // Everyone calls everyone for ever.
      const again = setInterval(() => {
        for (const m of x.swarm.snapshot("t")!.members) if (m.state === "hibernated" && !x.swarm.snapshot("t")!.paused) x.swarm.post("t", { from: "monitor", to: [m.name], kind: "stall", text: "Go on." });
        x.endAll();
      }, 5);
      await until(() => Boolean(x.swarm.snapshot("t")!.paused), "it pauses", 8000);
      clearInterval(again);
      assert.deepEqual([x.swarm.snapshot("t")!.paused!.reason, x.swarm.snapshot("t")!.paused!.turns], ["limit", 24], "four turns for each of the six");
      // Those who were ended had their turns too: a lead that tidies up isn't paused for it.
      x.swarm.resume("t");
      await until(() => x.swarm["runs"].get("t")!.data.selfTurns === 0 || x.at() > 0, "it goes on");
    } finally {
      await x.swarm.dispose();
    }
  });

  it("A lead that ends its worker and adds another for ever is stopped as soon as on a number.", async () => {
    const x = made({ total: 1024 * GB, free: 900 * GB });
    try {
      x.swarm.selfTurnsMax = 8;
      let rounds = 0;
      for (; rounds < 50 && !x.swarm.snapshot("t")!.paused; rounds++) {
        await x.add({ name: `again-${rounds}` });
        await until(() => x.at() === 1 || Boolean(x.swarm.snapshot("t")!.paused), "it starts, or the team pauses");
        x.endAll();
        await until(() => x.at() === 0, "it ends");
        await x.swarm.killWorker("t", `again-${rounds}`);
      }
      assert.equal(x.swarm.snapshot("t")!.paused?.turns, 8, `paused after ${rounds} rounds`);
    } finally {
      await x.swarm.dispose();
    }
  });

  it("Ending workers that are done doesn't take their turns off the count the team may start.", async () => {
    const x = made({ total: 1024 * GB, free: 900 * GB });
    try {
      x.swarm.selfTurnsMax = 2;
      await x.add({ name: "w", n: 5 });
      await until(() => x.at() === 5, "five start");
      x.endAll();
      await until(() => x.swarm.snapshot("t")!.members.every((m) => m.state !== "working"), "and end");
      for (let i = 1; i <= 5; i++) await x.swarm.killWorker("t", `w-${i}`);
      await x.add({ name: "next" });
      await until(() => x.at() === 1, "one more starts after them");
      assert.equal(x.swarm.snapshot("t")!.paused, undefined);
    } finally {
      await x.swarm.dispose();
    }
  });
});

describe("What an auditor's word counts for", () => {
  /** Four writers whose work waits in worktrees of their own, the lead in its turn, and as many auditors as briefs. */
  async function checked(briefs: Record<string, string>, work: (x: ReturnType<typeof made>, say: (who: string, text: string) => string) => Promise<void>) {
    const x = made({ git: true, total: 1024 * GB, free: 900 * GB, settings: { worktreePlace: "inside" } });
    x.lead.busy = true;
    try {
      for (const i of [1, 2, 3, 4]) await x.add({ name: `w${i}`, mode: "write", workspace: "share", brief: `Write ${i}` });
      await until(() => x.at() === 4, "the writers start", 15000);
      for (const i of [1, 2, 3, 4]) writeFileSync(join(x.member(`w${i}`).worktreePath!, `${i}.txt`), `${i}\n`);
      x.endAll();
      await until(() => [1, 2, 3, 4].every((i) => x.member(`w${i}`).ready), "and are done", 15000);
      for (const [name, brief] of Object.entries(briefs)) await x.add({ name, audit: true, brief });
      await until(() => x.at() === Object.keys(briefs).length, "the auditors start", 15000);
      await sleep(30);
      assert.equal(x.started.length, 4 + Object.keys(briefs).length, "an auditor's brief woke the writers it names");
      await work(x, (who, text) => {
        x.swarm.post("t", { from: who, text });
        return x.swarm.heldDigest("t");
      });
    } finally {
      await x.swarm.dispose();
    }
  }
  const checks = (x: ReturnType<typeof made>) => Object.fromEntries(Object.entries(x.swarm["runs"].get("t")!.data.checks ?? {}).map(([name, c]) => [name, `${c.pass ? "pass" : "fail"} by ${c.by}`]));
  const land = async (x: ReturnType<typeof made>) => {
    x.endAll();
    await until(() => x.at() === 0 && x.swarm.snapshot("t")!.members.every((m) => m.name === "coordinator" || m.state === "hibernated"), "the auditors end", 15000);
    return x.swarm.handleTool("t", undefined, "swarm_manage", { action: "land" });
  };

  it("A bare [pass] is for the writers its brief names, and leaves another auditor's [fail] as it is.", async () => {
    await checked({ "audit-a": "Audit @w1 and @w2.", "audit-b": "Audit @w3 and @w4." }, async (x, say) => {
      say("audit-a", "[fail] @w1: its tests are made up\n[pass] @w2: fine");
      say("audit-b", "[pass] Both of the writers in my brief hold.");
      assert.deepEqual(checks(x), { w1: "fail by audit-a", w2: "pass by audit-a", w3: "pass by audit-b", w4: "pass by audit-b" });
      const got = await land(x);
      assert.equal(got.isError, true, "work that failed its check came in");
      assert.match(got.text, /The check of @w1's work didn't pass: its tests are made up/);
    });
  });

  it("A bare [fail] is for those alone too, and a bare [pass] of the same work doesn't lift it, which the lead is told.", async () => {
    await checked({ "audit-a": "Audit @w1 and @w2.", "audit-b": "Audit @w2, @w3 and @w4 on their branches." }, async (x, say) => {
      say("audit-a", "[pass] @w1: fine");
      const first = say("audit-b", "[fail] The tests don't run at all");
      assert.deepEqual(checks(x), { w1: "pass by audit-a", w2: "fail by audit-b", w3: "fail by audit-b", w4: "fail by audit-b" });
      assert.doesNotMatch(first, /doesn't say whose/);
      const told = say("audit-a", "[pass] All I was given holds.");
      assert.equal(checks(x).w2, "fail by audit-b");
      assert.match(told, /@audit-a's \[pass\] doesn't lift @audit-b's \[fail\] of @w2: that work hasn't changed since\./);
      // It says the writer's name: a second look, and the newest one counts, as ever.
      say("audit-a", "[pass] @w2: they run here");
      assert.equal(checks(x).w2, "pass by audit-a");
      // The one that failed it takes its own word back in any words.
      say("audit-b", "[pass] They run now.");
      assert.deepEqual([checks(x).w3, checks(x).w4], ["pass by audit-b", "pass by audit-b"]);
    });
  });

  it("One whose brief names nobody, beside another auditor, counts for nobody, and the lead and the person are told.", async () => {
    await checked({ "audit-a": "Audit @w1 and @w2.", "audit-b": "Audit the rest of it." }, async (x, say) => {
      const told = say("audit-b", "[fail] It doesn't build");
      assert.deepEqual(checks(x), {});
      assert.match(told, /@audit-b's \[fail\] doesn't say whose work it is about, and its brief doesn't either, so it counts for nobody\. Have it say \[pass\] or \[fail\] for each writer by name/);
      say("audit-a", "[pass] @w1: fine\n[pass] @w2: fine");
      const got = await land(x);
      assert.equal(got.isError, undefined, got.text);
      assert.match(got.text, /@audit-b found a problem and didn't say in whose work: It doesn't build\./);
    });
  });

  it("The only auditor is shown all there is, so its bare word is about all of it; two are each shown what they were given.", async () => {
    await checked({ check: "Audit the team's work." }, async (x, say) => {
      say("check", "[fail] Nothing builds");
      assert.deepEqual(checks(x), { w1: "fail by check", w2: "fail by check", w3: "fail by check", w4: "fail by check" });
      assert.match(x.swarm["auditPlace"](x.swarm["runs"].get("t")!, x.member("check")).place!, /@w1.*@w4/s);
      await x.add({ name: "other", audit: true, brief: `Audit @w3, and what is on ${x.member("w4").branch}.` });
      const place = x.swarm["auditPlace"](x.swarm["runs"].get("t")!, x.member("other")).place!;
      assert.match(place, /@w3.*@w4/s);
      assert.doesNotMatch(place, /@w1|@w2/);
    });
  });

  it("Reads a line for each of many writers, names in a row, and a name before the word.", () => {
    const names = Array.from({ length: 14 }, (_, i) => `w-${i + 1}`);
    const of = (text: string) => verdictsOf(text, names).map((v) => `${v.pass ? "pass" : "fail"} ${v.writers.join("+")}`.trim());
    const lines = names.map((n) => (n === "w-14" ? `[fail] @${n}: its tests are made up` : `[pass] @${n}: fine`));
    assert.equal(of(lines.join("\n")).at(-1), "fail w-14");
    assert.equal(of(lines.join("\n")).length, 14);
    assert.deepEqual(of("[pass] @w-1, @w-2 and @w-10: all tests run"), ["pass w-1+w-2+w-10"]);
    assert.deepEqual(of("[pass] w-1 to w-4 hold"), ["pass w-1+w-2+w-3+w-4"]);
    assert.deepEqual(of("@w-3 [fail] hollow tests"), ["fail w-3"]);
    assert.deepEqual(of("@coordinator [pass] The rest is fine, w-3 too"), ["pass"], "whom it speaks of later on is not whom it is about");
    assert.deepEqual(verdictsOf("[fail] map code breaks", ["map", "code"]).map((v) => v.writers), [["map"]], "two words side by side are a phrase, not a row of names");
  });
});

describe("What the app is told of a big team", () => {
  const told = (x: ReturnType<typeof made>) => x.events.filter((e) => e.type === "swarm.changed").length;

  it("Is told at once and then at a steady pace, last of all as it is then, and a small team each time.", async () => {
    const x = made({ total: 1024 * GB, free: 900 * GB });
    x.swarm.tellMs = 60;
    try {
      const began = Date.now();
      await x.add({ name: "w", n: 60 });
      await until(() => x.at() === 60, "sixty start");
      x.endAll();
      await until(() => x.swarm.snapshot("t")!.members.every((m) => m.state !== "working"), "and end");
      const most = 14 * 6 + (Date.now() - began) / 60 + 2;
      assert.ok(told(x) < most, `${told(x)} times for sixty workers, more than ${Math.round(most)}`);
      await sleep(120);
      const last = x.events.findLast((e): e is Extract<EngineEvent, { type: "swarm.changed" }> => e.type === "swarm.changed")!.snapshot;
      assert.deepEqual([last.members.length, last.activeSlots, last.hibernatedCount], [61, 0, 60], "the last it is told is how it is");
      await x.add({ name: "late" });
      await x.swarm.dispose();
      const n = told(x);
      await sleep(120);
      assert.equal(told(x), n, "and nothing after the engine closed");
    } finally {
      await x.swarm.dispose();
    }
    const small = made({ free: 0 });
    try {
      const n = told(small);
      small.swarm.updateConfig("t", { title: "One" });
      small.swarm.updateConfig("t", { title: "Two" });
      assert.equal(told(small), n + 2);
    } finally {
      await small.swarm.dispose();
    }
  });

  it("A clock set back an hour doesn't keep the app waiting for that hour, nor the memory unread.", async () => {
    const x = made({ total: 1024 * GB, free: 900 * GB });
    const real = Date.now;
    x.swarm.tellMs = 40;
    try {
      await x.add({ name: "w", n: 20 });
      await until(() => x.at() === 20, "twenty start");
      await sleep(60);
      Date.now = () => real() - 3600_000;
      x.computer.memFreeBytes = 0;
      x.endAll();
      await x.add({ name: "late", n: 2 });
      const end = real() + 3000;
      const last = () => x.events.findLast((e): e is Extract<EngineEvent, { type: "swarm.changed" }> => e.type === "swarm.changed")!.snapshot;
      while (real() < end && !(last().hibernatedCount === 20 && last().members.some((m) => m.now === "Waiting for free memory"))) await sleep(10);
      assert.deepEqual([last().hibernatedCount, last().members.find((m) => m.name === "late-2")!.now], [20, "Waiting for free memory"]);
    } finally {
      Date.now = real;
      await x.swarm.dispose();
    }
  });

  it("A row that reads as it did isn't sent again as another of the team changes.", async () => {
    const dir = temp("lc-auto-rows-");
    const store = new Store(join(dir, "home"));
    store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: 1 });
    store.putThread({ id: "t", projectId: "p", title: "Team", agent: "claude", status: "idle", access: "auto", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
    const runtime = new Runtime(store, { PATH: "/nonexistent", HOME: dir } as NodeJS.ProcessEnv);
    const rows: string[] = [];
    const off = store.on((e: EngineEvent) => void (e.type === "item" && rows.push(e.item.id)));
    try {
      runtime.swarm.enable("t", { enabled: true, mode: "swarm", maxActive: 1 });
      for (const name of ["one", "two", "three"]) runtime.swarm.skipWorker("t", { name });
      rows.length = 0;
      runtime.swarm.skipWorker("t", { name: "four" });
      assert.deepEqual([...new Set(rows)].filter((id) => /_(?:one|two|three)$/.test(id)), []);
      assert.ok(rows.some((id) => id.endsWith("_four")), "the new one is");
      // One the session's log or a Stop put otherwise in the meantime is put right again.
      const row = store.timeline("t").find((x) => x.id.endsWith("_one"))!;
      store.putItem("t", { ...row, status: "running" } as never);
      rows.length = 0;
      runtime.swarm.updateConfig("t", { title: "Named" });
      assert.deepEqual(rows.filter((id) => id.endsWith("_one")).length, 1);
    } finally {
      off();
      await runtime.shutdown();
      store.flush();
    }
  });
});

describe("What the lead is told on Auto", () => {
  const n = (t: string) => t;

  it("Counts the pieces instead of being given a number, on a Swarm and a Teamwork, and hears what this computer holds.", () => {
    for (const mode of ["swarm", "teamwork"] as const) {
      const rules = swarmCoordinatorRules(n, "squad", "auto", mode, 12);
      assert.match(rules, /can go on at the same time without touching the same files/, mode);
      assert.match(rules, /One or two is a fine team\. Add more as new independent work turns up and end those that are done \(a writer only once its work is in\)/, mode);
      assert.match(rules, /uses the person's plan, so never add one with nothing of its own to do/, mode);
      assert.match(rules, /for every two to four/, mode);
      assert.match(rules, /room for up to about 12 at once when little else is open; the rest wait/, mode);
      assert.doesNotMatch(rules, /two to four (?:non-overlapping )?peers|two to five|undefined|\[object/, mode);
      const fixed = swarmCoordinatorRules(n, "squad", 2, mode, 12);
      assert.ok(rules.length - fixed.length < 520, `${mode}: ${rules.length - fixed.length} characters more, on every request`);
    }
    assert.match(swarmCoordinatorDirective("swarm", n, true), /split it into the pieces that can go on at the same time .* and add one peer for each with swarm_manage/);
    assert.match(swarmWorkerRules("o", "Project Orchestrator", "read", "inherit", { canDelegate: true, auto: true }), /add one specialist for each under you/);
  });

  it("Keeps the words it had on a number.", () => {
    const swarm = swarmCoordinatorRules(n, "squad", 2, "swarm");
    assert.match(swarm, /split it into two to four non-overlapping peers, each added with swarm_manage/);
    assert.match(swarm, /at most 2 run at once/);
    const team = swarmCoordinatorRules(n, "squad", 1, "teamwork");
    assert.match(team, /- Software: two to five workers under you \(writers/);
    assert.match(team, /at most 1 runs at once/);
    assert.match(team, /With several writers, add one auditor per writer you want audited, or one without of, which is told every branch and path\./);
    for (const rules of [swarm, team]) assert.doesNotMatch(rules, /this computer|fine team|person's plan/);
    assert.match(swarmCoordinatorDirective("swarm", n), /add two to four non-overlapping peers/);
    assert.match(swarmWorkerRules("o", "Project Orchestrator", "read", "inherit", { canDelegate: true }), /two to five non-overlapping specialists/);
  });

  it("Its session isn't opened again as the free memory changes.", async () => {
    const dir = temp("lc-auto-run-");
    const store = new Store(join(dir, "home"));
    store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: 1 });
    store.putThread({ id: "t", projectId: "p", title: "Team", agent: "@claude:claude-opus-5-5", status: "idle", access: "auto", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
    const saved = providers.claude;
    const opened: string[] = [];
    providers.claude = {
      ...saved,
      open: (o: OpenOptions) => (opened.push(String(o.soul)), { turn: async (_p: string, sink: { text(d: string): void }) => sink.text("Noted."), close: async () => {} }),
    } as unknown as Provider;
    const runtime = new Runtime(store, { PATH: "/nonexistent", HOME: dir } as NodeJS.ProcessEnv);
    runtime.providerInfo = [{ id: "claude", label: "Claude Code", available: true, signedIn: true, models: [{ id: "claude-opus-5-5", label: "Opus", description: "" }] } as never];
    let free = 12 * GB;
    runtime.swarm["host"].machine = async () => ({ memFreeBytes: free, memTotalBytes: TOTAL, diskFreeBytes: 99 * GB, diskTotalBytes: 500 * GB });
    try {
      runtime.swarm.enable("t", { enabled: true, mode: "swarm", maxActive: "auto" });
      for (const text of ["Hello", "And again"]) {
        const turns = store.thread("t").turns;
        await runtime.send("t", text);
        await until(() => store.thread("t").turns > turns && store.thread("t").status !== "running", `"${text}" is answered`);
        free = 1 * GB;
        runtime.swarm["memory"] = { at: performance.now(), free, total: TOTAL };
      }
      assert.equal(opened.length, 1);
      assert.match(opened[0], /this computer has room for up to about \d+ at once/);
    } finally {
      await runtime.shutdown();
      store.flush();
      providers.claude = saved;
    }
  });
});

describe("The setting", () => {
  it("Takes Auto beside 1 to 4 and nothing else, is what a new team runs on, and goes back to two with its arrow.", async () => {
    const dir = temp("lc-auto-set-");
    const store = new Store(join(dir, "home"));
    store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: 1 });
    store.putThread({ id: "t", projectId: "p", title: "Team", agent: "claude", status: "idle", access: "auto", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
    const runtime = new Runtime(store, { PATH: "/nonexistent", HOME: dir } as NodeJS.ProcessEnv);
    const api = createApi(store, runtime, { PATH: "/nonexistent", HOME: dir } as NodeJS.ProcessEnv, {} as Parameters<typeof createApi>[3]);
    try {
      for (const bad of [0, 5, 2.5, "many", "3"]) await assert.rejects(async () => api.call("settings.save", { swarmMaxActive: bad }), /"auto" or a whole number from 1 to 4/);
      assert.equal(((await api.call("settings.save", { swarmMaxActive: "auto" })) as Settings).swarmMaxActive, "auto");
      const team = (await api.call("swarm.enable", { threadId: "t", enabled: true, mode: "swarm" })) as SwarmSnapshot;
      assert.equal(team.auto, true);
      assert.ok(team.maxActive >= 1 && team.maxActive <= SWARM_AUTO_MAX);
      assert.equal(store.thread("t").swarm?.maxActive, undefined, "nobody picked it for this session, so it isn't kept there");
      const was = await api.call("settings.restore", { keys: ["swarmMaxActive"] });
      assert.deepEqual(was, { swarmMaxActive: "auto" });
      assert.equal(swarmMaxOf(store.settings.swarmMaxActive), 2);
      const back = (await api.call("swarm.get", { threadId: "t" })) as SwarmSnapshot;
      assert.deepEqual([back.auto, back.maxActive], [undefined, 2], "the team goes by it at once");
      await api.call("settings.save", { swarmMaxActive: 4 });
      assert.equal(((await api.call("swarm.get", { threadId: "t" })) as SwarmSnapshot).maxActive, 4);
      assert.equal(((await api.call("swarm.config", { threadId: "t", maxActive: 3 })) as SwarmSnapshot).maxActive, 3);
      assert.equal(store.thread("t").swarm?.maxActive, 3, "one picked for the session is kept on it");
      await api.call("settings.save", { swarmMaxActive: "auto" });
      assert.equal(((await api.call("swarm.get", { threadId: "t" })) as SwarmSnapshot).maxActive, 3, "and Settings leaves it");
    } finally {
      await runtime.shutdown();
      store.flush();
    }
  });
});
