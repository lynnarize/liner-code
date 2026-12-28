/*
  When a team's work comes together in the session's folder and when it doesn't (engine/src/swarm.ts): by the lead's word, by the app once
  everyone is done, with the lead joining what two agents changed in the same place, and what the person is asked where none of that can.
  Real git, with a stand-in for each agent's tool. The git work alone is in swarm-gather.test.ts.
*/
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import type { Item, ProviderId, Settings, SwarmGather, Thread, UserShown } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import type { OpenOptions, Provider, ProviderSession } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { bringIn, picture, placeOf } from "../src/swarm-gather.ts";
import { SwarmManager, swarmCoordinatorRules, swarmWorkerRules, verdictsOf, type SwarmHost } from "../src/swarm.ts";
import { worksHere } from "../src/awake.ts";
import { Watch } from "../src/watch.ts";
import { statusKind } from "../../ui/src/app/session-state.ts";

const TID = "th_together";
const temps: string[] = [];
const tempDir = (prefix: string) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  temps.push(dir);
  return dir;
};
afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, what = "the team") {
  for (const end = Date.now() + 15_000; Date.now() < end; await sleep(15)) if (fn()) return;
  throw new Error(`Waited too long for ${what}`);
}
function repo(files: Record<string, string> = { "a.txt": "one\n", "b.txt": "b\n" }) {
  const dir = tempDir("liner-together-");
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "test@liner.local");
  git(dir, "config", "user.name", "Liner Test");
  for (const [p, text] of Object.entries(files)) writeFileSync(join(dir, p), text);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "start");
  return dir;
}
const read = (...p: string[]) => readFileSync(join(...p), "utf8");
const write = (dir: string, path: string, text: string) => writeFileSync(join(dir, path), text);

type Turn = { name: string; cwd: string; prompt: string; model: string; nth: number; swarm: SwarmManager; signal: AbortSignal };
/** A team whose agents do `work` in their turns. The lead's own turns are played by the test: `lead` runs what it does in one, and a wake runs one that does nothing. */
function team(o: { work: (t: Turn) => Promise<void> | void; /** Its last answer, which the engine posts where it posted nothing itself. */ says?: (t: Turn) => string; project?: string; home?: string; enable?: boolean; onWake?: (text: string) => Promise<void> | void }) {
  const project = o.project ?? repo();
  const home = o.home ?? tempDir("liner-together-home-");
  const thread = { id: TID, projectId: "p", title: "Team", agent: "@claude:claude-opus-5-5", status: "idle", access: "full", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, swarm: { enabled: true, mode: "swarm" } } as Thread;
  const settings = { onboarded: true, swarmMaxActive: 2, swarmHibernateSec: 0, swarmWorkspace: "share", swarmStallMonitor: false, swarmAutoPost: true, defaultAccess: "full" } as Settings;
  const items: Item[] = [];
  const wakes: string[] = [];
  const shown: (UserShown | undefined)[] = [];
  const turns: Turn[] = [];
  const seen: SwarmGather["state"][] = [];
  const changes: string[] = [];
  let busy = false;
  const lead = async (does?: () => Promise<unknown> | unknown, skip = false) => {
    busy = true;
    h.swarm.onCoordinatorTurn(TID, "working");
    try {
      return (await does?.()) as { text: string; isError?: boolean };
    } finally {
      busy = false;
      h.swarm.onCoordinatorTurn(TID, "waiting", skip);
    }
  };
  const host: SwarmHost = {
    home,
    thread: () => thread,
    projectPath: () => project,
    settings: () => settings,
    emit: (e) => {
      const g = e.type === "swarm.changed" ? e.snapshot.gather?.state : undefined;
      if (g && seen.at(-1) !== g) seen.push(g);
    },
    patchThread: (_id, patch) => Object.assign(thread, patch),
    resolveCoordinator: () => ({ provider: "claude", model: "claude-opus-5-5", label: "Opus", ref: "claude:claude-opus-5-5" }),
    resolveModel: (ref) => ({ provider: ref.split(":")[0] as ProviderId, model: ref.split(":")[1], label: ref, ref }),
    defaultWorkerModel: () => "opencode:small",
    openWorkerSession: ({ member, cwd }) =>
      ({
        turn: async (prompt, sink, signal) => {
          const t: Turn = { name: member.name, cwd, prompt, model: member.model, nth: turns.filter((x) => x.name === member.name).length + 1, swarm: h.swarm, signal };
          turns.push(t);
          sink.session(`s-${member.name}`);
          await o.work(t);
          sink.text(o.says?.(t) ?? `${member.name} is done.`);
        },
        close: () => {},
      }) as ProviderSession,
    isCoordinatorBusy: () => busy,
    wakeCoordinator: async (_id, text, said) => {
      wakes.push(text);
      shown.push(said);
      await lead(() => o.onWake?.(text));
    },
    logUsage: () => {},
    approve: async () => ({ allow: true }),
    putItem: (_id, item) => void (item.kind === "notice" && items.push(item)),
    turnOf: () => thread.turns,
    beforeGather: async () => "before",
    gathered: async (_id, from, to) => void changes.push(git(project, "diff", "--name-only", from, to).split("\n").join(" ")),
  };
  const h = {
    project,
    home,
    thread,
    settings,
    wakes,
    /** What the person reads of each wake. */
    shown,
    turns,
    seen,
    /** Each time work was put on the session as a change of its own. */
    changes,
    lead,
    swarm: undefined as unknown as SwarmManager,
    notices: () => items.map((x) => (x as { text: string }).text),
    gather: () => h.swarm.snapshot(TID)!.gather,
    member: (name: string) => h.swarm.snapshot(TID)!.members.find((m) => m.name === name),
    add: async (...names: string[]) => {
      for (const name of names) await h.swarm.addWorker(TID, { name, workspace: "share", mode: "write", brief: `Do ${name}'s part` });
    },
    /** Until nobody is at work and nothing is being brought together. */
    rest: async () => {
      for (let quiet = 0; quiet < 3; quiet++) {
        await until(() => !busy && !h.swarm.snapshot(TID)!.members.some((m) => m.name !== "coordinator" && (m.state === "working" || m.state === "queued")));
        await h.swarm.gatherDone(TID);
        await sleep(25);
      }
    },
    land: (args: Record<string, unknown> = {}) => lead(() => h.swarm.handleTool(TID, undefined, "swarm_manage", { action: "land", ...args })),
  };
  h.swarm = new SwarmManager(host);
  if (o.enable !== false) h.swarm.enable(TID, { enabled: true, mode: "swarm" });
  return h;
}
/** Runs a test's body and lets the team go whatever happened. */
async function withTeam(o: Parameters<typeof team>[0], body: (h: ReturnType<typeof team>) => Promise<void>) {
  const h = team(o);
  try {
    await body(h);
  } finally {
    await h.swarm.dispose();
  }
}
const own = ({ name, cwd }: Turn) => write(cwd, `${name}.txt`, `work of ${name}\n`);
/** Two who change the same line, and the lead's hand doing `join` with it. */
const clashing = (join?: (t: Turn) => Promise<void> | void) => async (t: Turn) => {
  if (t.name === "lead") return join?.(t);
  write(t.cwd, "a.txt", `${t.name}\n`);
  own(t);
};

describe("A team's work comes together once everyone is done", () => {
  it("When the lead ends its last turn without bringing it in, the app does it by itself, says so once, and wakes nobody for it.", async () => {
    await withTeam({ work: own }, async (h) => {
      const head = git(h.project, "rev-parse", "HEAD");
      await h.add("year", "map");
      await h.rest();
      assert.equal(read(h.project, "year.txt") + read(h.project, "map.txt"), "work of year\nwork of map\n");
      assert.equal(git(h.project, "rev-parse", "HEAD"), head);
      assert.deepEqual(git(h.project, "status", "--porcelain").split("\n"), ["?? map.txt", "?? year.txt"]);
      assert.equal(h.notices().length, 1, h.notices().join("\n"));
      assert.match(h.notices()[0], /^The work of @year and @map is in the session's folder now, not committed \(2 files\)\.$/);
      assert.equal(h.wakes.length, 1, "only their reports woke the lead");
      await h.lead();
      await h.rest();
      assert.equal(h.notices().length, 1, "and nothing is said again");
      assert.equal(h.gather()?.state, "ready");
      // The lead reads it with its next turn all the same.
      assert.match(h.swarm.heldDigest(TID), /is in the session's folder now, not committed/);
    });
  });

  it("Nothing comes in while someone is at work, and the lead that asks is told who; an agent whose turn is over reads as ready meanwhile.", async () => {
    let go!: () => void;
    const held = new Promise<void>((r) => (go = r));
    await withTeam({ work: async (t) => (t.name === "slow" && (await held), own(t)) }, async (h) => {
      await h.add("year", "slow");
      await until(() => h.member("year")?.ready === true && h.member("slow")?.state === "working");
      assert.equal(h.member("slow")?.ready, undefined);
      const said = await h.land();
      assert.equal(said.isError, true);
      assert.match(said.text, /^@slow is still at work\./);
      await sleep(80);
      assert.deepEqual(readdirSync(h.project).filter((f) => f !== ".git"), ["a.txt", "b.txt"]);
      assert.equal(h.gather(), undefined);
      go();
      await h.rest();
      assert.equal(h.gather()?.count, 2);
    });
  });

  it("A team the person stopped, one paused at its limit, and a lead whose last turn failed or waits on the person leave the work where it is.", async () => {
    await withTeam({ work: own }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year");
      await h.rest();
      for (const status of ["error", "limited"] as const) {
        h.thread.status = status;
        await h.lead();
        await h.rest();
      }
      assert.ok(!existsSync(join(h.project, "year.txt")) && h.member("year")?.ready);
      h.thread.status = "done";
      await h.lead(undefined, true);
      await h.rest();
      assert.ok(!existsSync(join(h.project, "year.txt")), "nor after a Stop of the lead's turn");
      h.swarm.stopAllWorkers(TID);
      await h.lead();
      await h.rest();
      assert.ok(!existsSync(join(h.project, "year.txt")), "nor while the team is stopped");
      h.swarm.personSpoke(TID);
      await h.lead();
      await h.rest();
      assert.ok(existsSync(join(h.project, "year.txt")), "and the person's next message carries it on: its turn was over before the Stop");
    });
  });

  it("What was left out stays out and is said with why: one the lead names, one it ended, one whose turn failed, and one the person stopped.", async () => {
    const work = (t: Turn) => {
      own(t);
      if (t.name === "broke") throw new Error("the model went away");
    };
    await withTeam({ work, onWake: () => {} }, async (h) => {
      h.thread.status = "waiting";
      await h.add("good", "poor", "ended", "broke", "halted");
      await h.rest();
      h.swarm.stopWorker(TID, "halted");
      await h.swarm.killWorker(TID, "ended");
      assert.equal((await h.land({ skip: ["nobody"] })).isError, true);
      const said = await h.land({ skip: ["@poor"], reason: "its tests are hollow" });
      assert.equal(said.isError, undefined, said.text);
      assert.deepEqual(readdirSync(h.project).filter((f) => f !== ".git"), ["a.txt", "b.txt", "good.txt"]);
      const why = Object.fromEntries(h.gather()!.left!.map((l) => [l.name, l.why]));
      assert.deepEqual(why, { poor: "its tests are hollow", ended: "it was ended before its work came in", broke: "its last turn failed (the model went away)", halted: "you stopped it" });
      for (const [name, words] of Object.entries(why)) assert.ok(said.text.includes(`@${name} (${words}; its work is on branch ${h.member(name)!.branch}`), said.text);
      assert.match(said.text, /Say in your answer what was combined and what was left out/);
      h.thread.status = "done";
      await h.lead();
      await h.rest();
      assert.ok(!existsSync(join(h.project, "poor.txt")), "and the app doesn't bring it in behind the lead's back");
    });
  });

  it("The next round begins from the folder as it stands, and only what is new comes in, whether the person committed between or not.", async () => {
    for (const commits of [false, true]) {
      const work = (t: Turn) => {
        const was = read(t.cwd, "a.txt");
        write(t.cwd, "a.txt", `${was}${t.name} ${t.nth}\n`);
        if (t.nth === 1) own(t);
      };
      await withTeam({ work }, async (h) => {
        write(h.project, "mine.txt", "unsaved\n");
        await h.add("year");
        await h.rest();
        assert.equal(read(h.project, "a.txt"), "one\nyear 1\n");
        const first = h.member("year")!.branch!;
        if (commits) git(h.project, "commit", "-qam", "round one");
        write(h.project, "b.txt", "changed between\n");
        // The same agent again, and a new one.
        h.swarm.post(TID, { from: "you", kind: "user", text: "@year once more" });
        await until(() => h.turns.filter((t) => t.name === "year").length === 2);
        assert.equal(h.gather(), undefined, "a new round starts, so the last one's word is gone");
        assert.match(h.turns.at(-1)!.prompt, /Your earlier work is in the session's folder now/);
        assert.notEqual(h.turns.at(-1)!.cwd, h.project, "it never works in the person's folder");
        await h.rest();
        assert.equal(read(h.project, "a.txt"), "one\nyear 1\nyear 2\n");
        assert.equal(h.gather()?.count, 1, "the round before isn't counted again");
        assert.notEqual(h.member("year")!.branch, first);
        assert.equal(git(h.project, "show", `${first}:a.txt`), "one\nyear 1", "the branch of the first round is kept as it was");
        await h.add("map");
        await h.rest();
        assert.equal(read(h.project, "a.txt"), "one\nyear 1\nyear 2\nmap 1\n");
        assert.equal(read(h.project, "b.txt") + read(h.project, "mine.txt"), "changed between\nunsaved\n");
        assert.equal(git(h.project, "rev-list", "--count", "HEAD"), commits ? "2" : "1");
        assert.equal(git(h.project, "branch", "--list", "main", "--format=%(refname:short)"), "main");
      });
    }
  });

  it("A session at Read only gets nothing written, and one that asks before edits now lets work done more freely in only by the person's press.", async () => {
    await withTeam({ work: own }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year");
      await h.rest();
      h.thread.access = "read";
      assert.match((await h.land()).text, /This session is Read only/);
      assert.equal((await h.swarm.gather(TID)).gather?.state, "asks");
      h.thread.access = "ask";
      const said = await h.land();
      assert.equal(said.isError, true);
      assert.match(said.text, /This session asks before edits now, and @year worked when it didn't/);
      assert.ok(!existsSync(join(h.project, "year.txt")));
      assert.equal((await h.swarm.gather(TID)).gather?.state, "ready");
      assert.ok(existsSync(join(h.project, "year.txt")));
      // Work whose every edit was asked for has had its yes.
      await h.add("map");
      await h.rest();
      assert.equal((await h.land()).isError, undefined);
      assert.ok(existsSync(join(h.project, "map.txt")));
    });
  });

  it("What an agent left running wrote after its turn comes in too, though its worktree held nothing as the turn ended.", async () => {
    await withTeam({ work: () => {} }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year");
      await h.rest();
      assert.equal(h.member("year")?.ready, undefined);
      assert.match((await h.land()).text, /^No worktree holds finished work/);
      write(h.member("year")!.worktreePath!, "late.txt", "late\n");
      assert.equal((await h.land()).isError, undefined);
      assert.equal(read(h.project, "late.txt"), "late\n");
    });
  });

  it("A turn of the lead's that begins before anything is written calls it off, and it comes together after that turn.", async () => {
    await withTeam({ work: own }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year");
      await h.rest();
      h.thread.status = "done";
      let end!: () => void;
      h.swarm.onCoordinatorTurn(TID, "waiting");
      const turn = h.lead(() => new Promise<void>((r) => (end = r)));
      await h.swarm.gatherDone(TID);
      assert.ok(!existsSync(join(h.project, "year.txt")));
      assert.equal(h.gather(), undefined, "nothing says it is still being put together");
      end();
      await turn;
      await h.rest();
      assert.ok(existsSync(join(h.project, "year.txt")));
    });
  });
});

describe("Who a pause holds", () => {
  it("While a team is paused, the one cut off and the one still waiting for a turn read as held, never the one that had finished, and nobody does once it goes on.", async () => {
    let go!: () => void;
    const gate = new Promise<void>((r) => (go = r));
    const work = async (t: Turn) => {
      own(t);
      if (t.name !== "done") await Promise.race([gate, new Promise<void>((r) => t.signal.addEventListener("abort", () => r()))]);
    };
    await withTeam({ work }, async (h) => {
      h.thread.status = "waiting";
      const held = () => h.swarm.snapshot(TID)!.members.filter((m) => m.held).map((m) => m.name);
      await h.add("done");
      await h.rest();
      h.swarm.updateConfig(TID, { maxActive: 1 });
      await h.add("cut", "waits");
      await until(() => h.turns.some((t) => t.name === "cut"));
      assert.deepEqual(held(), []);
      h.swarm.stopAllWorkers(TID);
      assert.deepEqual(held(), ["cut", "waits"]);
      await h.rest();
      assert.deepEqual(held(), ["cut", "waits"], "also once the cut turn has wound down");
      go();
      h.swarm.resume(TID);
      assert.deepEqual(held(), []);
      // They go on, both of them, and then all of it comes in.
      await h.rest();
      assert.deepEqual(h.turns.map((t) => t.name), ["done", "cut", "cut", "waits"]);
      h.thread.status = "done";
      await h.lead();
      await h.rest();
      assert.deepEqual(h.gather()?.parts, ["done", "cut", "waits"]);
      assert.equal(h.gather()?.left, undefined);
    });
    // One stopped from its own row is the person's word on that one, and stays stopped.
    await withTeam({ work: async (t) => void (await new Promise<void>((r) => t.signal.addEventListener("abort", () => r()))) }, async (h) => {
      await h.add("alone", "team");
      await until(() => h.turns.length === 2);
      h.swarm.stopWorker(TID, "alone");
      h.swarm.stopAllWorkers(TID);
      await until(() => h.member("team")?.state === "stopped");
      await sleep(80);
      h.swarm.resume(TID);
      await until(() => h.turns.length === 3);
      await sleep(80);
      assert.deepEqual(h.turns.slice(2).map((t) => t.name), ["team"]);
      assert.equal(h.member("alone")?.state, "stopped");
    });
    // The turn limit holds those that wait, and lets the ones at work finish.
    await withTeam({ work: own }, async (h) => {
      h.swarm.selfTurnsMax = 1;
      h.swarm.updateConfig(TID, { maxActive: 1 });
      const adds = ["first", "second"].map((name) => h.swarm.handleTool(TID, undefined, "swarm_manage", { action: "add", name, workspace: "share", mode: "write", brief: "Do it" }));
      await Promise.all(adds);
      await until(() => h.swarm.snapshot(TID)!.paused?.reason === "limit");
      await h.rest();
      assert.deepEqual(h.swarm.snapshot(TID)!.members.filter((m) => m.held).map((m) => m.name), ["second"]);
    });
  });
});

describe("Two agents who changed the same place", () => {
  it("With no turn left for the team, the joining waits for the person to carry on, and then goes on.", async () => {
    await withTeam({ work: clashing((t) => write(t.cwd, "a.txt", "joined\n")) }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year", "map");
      await h.rest();
      h.swarm.selfTurnsMax = 0;
      await h.land();
      await until(() => h.swarm.snapshot(TID)!.paused?.reason === "limit");
      assert.equal(h.member("lead")?.held, true);
      assert.equal(git(h.project, "status", "--porcelain"), "");
      h.swarm.selfTurnsMax = 40;
      h.swarm.resume(TID);
      await h.rest();
      assert.equal(h.gather()?.state, "ready", h.gather()?.text);
      assert.equal(read(h.project, "a.txt"), "joined\n");
    });
  });

  it("The lead joins them on its own model in a worktree apart, and then all of it comes in, told as it goes.", async () => {
    await withTeam({ work: clashing((t) => write(t.cwd, "a.txt", "year and map\n")) }, async (h) => {
      await h.add("year", "map");
      await h.rest();
      const hand = h.turns.filter((t) => t.name === "lead");
      assert.equal(hand.length, 1);
      assert.equal(hand[0].model, "claude:claude-opus-5-5");
      assert.notEqual(hand[0].cwd, h.project);
      assert.match(hand[0].prompt, /- a\.txt: the clashes are between git's marks/);
      assert.match(hand[0].prompt, /@year \(branch swarm\/\S+\): Do year's part\n- @map \(branch swarm\/\S+\): Do map's part/);
      assert.match(hand[0].prompt, /run the project's tests/);
      assert.equal(h.member("lead")?.role, "Lead");
      assert.equal(read(h.project, "a.txt") + read(h.project, "year.txt") + read(h.project, "map.txt"), "year and map\nwork of year\nwork of map\n");
      assert.deepEqual(h.seen, ["joining", "sorting", "joining", "ready"]);
      assert.deepEqual(h.gather()?.parts, ["year", "map"]);
      assert.equal(h.notices().length, 1);
      assert.ok(!existsSync(hand[0].cwd), "its worktree goes");
      for (const n of ["year", "map"]) assert.equal(h.member(n)?.landed, true);
    });
  });

  it("A lead that asked in its turn is told to end it, and is woken once it is in to write its answer.", async () => {
    await withTeam({ work: clashing((t) => write(t.cwd, "a.txt", "both\n")) }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year", "map");
      await h.rest();
      const wakes = h.wakes.length;
      const said = await h.land();
      assert.equal(said.isError, undefined);
      assert.match(said.text, /@year and @map changed the same place in a\.txt, so nothing is in the folder yet\. @lead, on your own model, joins them.*End your turn without a final answer\./);
      assert.deepEqual({ by: h.gather()?.by, files: h.gather()?.files }, { by: "lead", files: ["a.txt"] });
      await h.rest();
      assert.equal(h.wakes.length, wakes + 1, "once, not for the hand's own report too");
      assert.match(h.wakes.at(-1)!, /is in the session's folder now, not committed \(3 files\)\. Say in your answer what was combined/);
      assert.deepEqual(h.notices(), [], "the lead's answer says it");
      assert.deepEqual(h.changes, ["a.txt map.txt year.txt"], "it came in after the lead's turn, so it is a change of its own");
      // Brought in within a turn, the turn's own snapshots have it.
      await h.add("late");
      await h.rest();
      assert.equal((await h.land()).isError, undefined);
      assert.equal(h.changes.length, 1);
    });
  });

  for (const [how, does, words] of [
    ["leaves git's marks in the file", () => {}, /^@year and @map changed the same place in a\.txt, and it couldn't be joined: a\.txt still holds both versions\. Nothing in your folder was changed\.$/],
    ["says it can't be done", (t: Turn) => (write(t.cwd, "a.txt", "half\n"), void t.swarm.post(TID, { from: "lead", text: "@coordinator [blocked] They want opposite things." })), /couldn't be joined: They want opposite things\. Nothing/],
    ["breaks off", () => Promise.reject(new Error("no more plan")), /couldn't be joined: its last turn failed \(no more plan\)\. Nothing/],
  ] as [string, (t: Turn) => void, RegExp][]) {
    it(`When the lead ${how}, the person is asked, the folder is untouched, and the same isn't tried again until they say so.`, async () => {
      await withTeam({ work: clashing((t) => (t.nth === 1 ? does(t) : write(t.cwd, "a.txt", "joined\n"))) }, async (h) => {
        await h.add("year", "map");
        await h.rest();
        assert.equal(h.gather()?.state, "asks");
        assert.match(h.gather()!.text!, words);
        assert.equal(git(h.project, "status", "--porcelain"), "");
        assert.equal(h.notices().length, 1);
        await h.lead();
        await h.rest();
        assert.equal(h.turns.filter((t) => t.name === "lead").length, 1, "no turn is spent on the same again");
        assert.equal(h.gather()?.state, "asks");
        await h.swarm.gather(TID);
        await h.rest();
        assert.equal(h.gather()?.state, "ready", h.gather()?.text);
        assert.equal(read(h.project, "a.txt"), "joined\n");
      });
    });
  }

  it("The person's Stop while the lead joins them ends it with nothing written, and their Try again starts it over.", async () => {
    const work = clashing(async (t) => {
      if (t.nth === 1) await new Promise<void>((r) => t.signal.addEventListener("abort", () => r()));
      write(t.cwd, "a.txt", "joined\n");
    });
    await withTeam({ work }, async (h) => {
      await h.add("year", "map");
      await until(() => h.turns.some((t) => t.name === "lead"));
      h.swarm.stopAllWorkers(TID);
      await until(() => h.gather()?.state === "asks", "the ask");
      assert.match(h.gather()!.text!, /you stopped it/);
      await h.rest();
      assert.equal(git(h.project, "status", "--porcelain"), "");
      await h.swarm.gather(TID);
      await h.rest();
      assert.equal(read(h.project, "a.txt"), "joined\n");
    });
  });

  it("What the person has in the way of the joined work is asked about, and trying again uses what was joined, with no second turn for it.", async () => {
    const work = clashing((t) => {
      write(t.cwd, "a.txt", "joined\n");
      write(h0!.project, "a.txt", "mine\n");
    });
    let h0: ReturnType<typeof team> | undefined;
    await withTeam({ work }, async (h) => {
      h0 = h;
      await h.add("year", "map");
      await h.rest();
      assert.equal(h.gather()?.state, "asks");
      assert.match(h.gather()!.text!, /^You and the lead changed the same place in a\.txt\. Stash or undo your change to a\.txt, then press Try again\./);
      assert.equal(read(h.project, "a.txt"), "mine\n");
      assert.ok(!existsSync(join(h.project, "year.txt")));
      write(h.project, "a.txt", "one\n");
      await h.swarm.gather(TID);
      assert.equal(h.gather()?.state, "ready", h.gather()?.text);
      assert.equal(read(h.project, "a.txt"), "joined\n");
      assert.equal(h.turns.filter((t) => t.name === "lead").length, 1);
    });
  });

  it("More work given to the team while the lead joins leaves the joining be, and goes in with it after.", async () => {
    let go!: () => void;
    const held = new Promise<void>((r) => (go = r));
    const work = clashing(async (t) => (await held, write(t.cwd, "a.txt", "joined\n")));
    await withTeam({ work: async (t) => (t.name === "late" ? own(t) : work(t)) }, async (h) => {
      await h.add("year", "map");
      await until(() => h.turns.some((t) => t.name === "lead"));
      await h.add("late");
      assert.equal(h.gather()?.state, "sorting");
      go();
      await h.rest();
      assert.equal(read(h.project, "a.txt") + read(h.project, "late.txt"), "joined\nwork of late\n");
      assert.equal(h.turns.filter((t) => t.name === "lead").length, 1);
      assert.deepEqual(h.gather()?.parts, ["year", "map", "late"]);
    });
  });
});

describe("Opening Liner Code again", () => {
  it("Writes nothing in the folder and starts no turn for joined work that waited, or was cut off as it was written: that waits for Try again.", async () => {
    for (const killed of [false, true]) {
      const project = repo();
      const first = team({ project, work: clashing((t) => (write(t.cwd, "a.txt", "joined\n"), write(project, "a.txt", "mine\n"))) });
      await first.add("year", "map");
      await first.rest();
      assert.equal(first.gather()?.state, "asks");
      await first.swarm.dispose();
      git(project, "checkout", "-q", "--", "a.txt");
      const file = join(first.home, "swarms", TID, "state.json");
      const data = JSON.parse(readFileSync(file, "utf8")) as { gather: SwarmGather };
      if (killed) {
        data.gather.state = "joining";
        writeFileSync(file, JSON.stringify(data));
      }
      await withTeam({ project, home: first.home, work: () => {}, enable: false }, async (h) => {
        h.swarm.snapshot(TID);
        await sleep(400);
        await h.swarm.gatherDone(TID);
        assert.equal(git(project, "status", "--porcelain"), "", `killed: ${killed}`);
        assert.deepEqual([h.wakes.length, h.turns.length, h.gather()?.state], [0, 0, "asks"]);
        await h.swarm.gather(TID);
        assert.equal(h.gather()?.state, "ready", h.gather()?.text);
        assert.equal(read(project, "a.txt"), "joined\n");
        assert.equal(h.turns.length, 0, "and what was joined is still there to bring in");
      });
    }
  });

  it("What follows a landing is done by the start after, however often the one before it ended in the middle: one change, one notice, and the worktree goes.", async () => {
    // Ended while the change was being put on the session, then again while the worktree was let go.
    const project = repo();
    const home = tempDir("liner-together-home-");
    const put: string[] = [];
    let h = team({ project, home, work: own });
    h.thread.status = "waiting";
    await h.add("year");
    await h.rest();
    h.thread.status = "done";
    const wt = h.member("year")!.worktreePath!;
    const hostOf = () => (h.swarm as unknown as { host: SwarmHost }).host;
    const never = new Promise<void>(() => {});
    hostOf().gathered = async (_id, _from, to) => (put.push(to), never);
    void h.lead();
    await until(() => put.length === 1);
    assert.equal(readdirSync(join(home, "gather")).filter((n) => !n.startsWith("bench")).length, 1, "the journal stays until all of it is done");
    const notices: string[] = [];
    for (const last of [false, true]) {
      h = team({ project, home, work: own, enable: false });
      hostOf().gathered = async (_id, _from, to) => void put.push(to);
      const was = hostOf().putItem!;
      hostOf().putItem = (id, item, log) => {
        if (item.kind === "notice") notices.push(item.id);
        was(id, item, log);
      };
      if (!last) (h.swarm as unknown as { letGo: () => Promise<void> }).letGo = () => never;
      h.swarm.snapshot(TID);
      if (last) await until(() => !existsSync(wt) && notices.length > 0);
      else await until(() => put.length === 2);
    }
    await until(() => !readdirSync(join(home, "gather")).some((n) => !n.startsWith("bench")), "the journal to go");
    assert.equal(new Set(put).size, 1, "the same change each time, which is put once by its id");
    assert.equal(notices.length, 1);
    assert.equal(h.gather()?.state, "ready");
    await h.swarm.dispose();
  });
});

describe("Nothing is lost between a round and the next", () => {
  it("A worker the person wakes while joined work is being written gets its turn, also after the lead closed the team.", async () => {
    const work = clashing((t) => write(t.cwd, "a.txt", "joined\n"));
    await withTeam({ work: (t) => (t.name !== "lead" && t.nth > 1 ? write(t.cwd, "more.txt", "more\n") : work(t)) }, async (h) => {
      const host = (h.swarm as unknown as { host: SwarmHost }).host;
      let woke = false;
      host.beforeGather = async () => {
        if (!woke) h.swarm.wake(TID, "year", "one more thing");
        woke = true;
        return "before";
      };
      h.thread.status = "waiting";
      await h.add("year", "map");
      await h.rest();
      h.thread.status = "done";
      await h.lead(() => h.swarm.post(TID, { from: "coordinator", text: "[done] all good" }));
      await until(() => woke);
      await h.rest();
      assert.equal(h.turns.filter((t) => t.name === "year").length, 2);
      await h.lead();
      await h.rest();
      assert.ok(existsSync(join(h.project, "more.txt")));
    });
  });

  it("A writer with a worktree of its own never works in the person's folder: its worktree gone, its joining over or failed, or none to be had.", async () => {
    // The lead's hand, asked for more after it joined and after it couldn't, is a worker like any, and what it makes comes in.
    for (const joins of [true, false]) {
      const work = clashing((t) => (t.nth === 1 ? joins && write(t.cwd, "a.txt", "joined\n") : write(t.cwd, "extra.txt", "x\n")) as void);
      await withTeam({ work: (t) => (t.name === "lead-2" ? write(t.cwd, "a.txt", "joined\n") : work(t)) }, async (h) => {
        await h.add("year", "map");
        await h.rest();
        if (!joins) {
          // One that couldn't join them is gone, so there is nobody to ask, and no branch of it is left.
          assert.throws(() => h.swarm.wake(TID, "lead", "write extra.txt too"), /@lead was not found/);
          assert.equal(git(h.project, "branch", "--list", "swarm/*lead*"), "");
          return;
        }
        h.swarm.wake(TID, "lead", "write extra.txt too");
        await h.rest();
        assert.ok(h.turns.every((t) => t.cwd !== h.project), `joined: ${joins}`);
        assert.equal(h.gather()?.state, "ready", h.gather()?.text);
        assert.equal(read(h.project, "extra.txt") + read(h.project, "a.txt"), "x\njoined\n");
      });
    }
    await withTeam({ work: own }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year");
      await h.rest();
      rmSync(h.member("year")!.worktreePath!, { recursive: true });
      assert.equal(h.member("year")?.ready, undefined, "there is nothing of it to be ready");
      h.swarm.wake(TID, "year", "again");
      await h.rest();
      assert.notEqual(h.turns.at(-1)!.cwd, h.project);
      rmSync(h.member("year")!.worktreePath!, { recursive: true });
      h.thread.access = "read";
      h.swarm.wake(TID, "year", "and again");
      await h.rest();
      assert.equal(h.turns.length, 2, "refused, rather than run there");
      assert.equal(h.member("year")?.state, "stopped");
      h.thread.access = "full";
      // One that can't be made apart isn't added at all, however it was asked for.
      writeFileSync(h.settings.worktreeRoot = join(h.home, "a-file"), "");
      for (const workspace of ["share", undefined] as const) await assert.rejects(h.swarm.addWorker(TID, { name: "map", workspace, mode: "write", brief: "x" }), /@map needs a worktree of its own and none could be made/);
      assert.equal(h.member("map"), undefined);
    });
  });

  it("After a joining the worktrees of all it joined go, and what they left for the person to know is said.", async () => {
    const project = repo({ "a.txt": "one\n", ".gitignore": "data\n" });
    const work = clashing((t) => write(t.cwd, "a.txt", "joined\n"));
    await withTeam({ project, work: (t) => (t.name === "map" && write(t.cwd, "data", "made by map\n"), work(t)) }, async (h) => {
      await h.add("year", "map");
      await h.rest();
      assert.equal(h.member("year")?.worktreePath, undefined);
      assert.equal(read(h.member("map")!.worktreePath!, "data"), "made by map\n", "but for one that holds what is nowhere else");
      assert.equal(git(project, "worktree", "list").split("\n").length, 2);
      assert.match(h.notices().at(-1)!, /From @map, data, which git ignores, stays in its worktree, \S+swarm-gether-map\./);
    });
  });

  it("An agent that made only files git ignores is said to have, once, and its worktree stays.", async () => {
    await withTeam({ project: repo({ "a.txt": "one\n", ".gitignore": "data\n" }), work: (t) => write(t.cwd, "data", "x\n") }, async (h) => {
      await h.add("year");
      await h.rest();
      await h.lead();
      await h.rest();
      assert.equal(h.notices().length, 1, h.notices().join("\n"));
      assert.match(h.notices()[0], /^Nothing of the team's work was put in your folder\. From @year, data, which git ignores, stays in its worktree/);
      assert.equal(h.gather(), undefined);
    });
  });

  it("One whose worktree is gone, and one stopped before this was kept, are left out with why, never brought in or passed over.", async () => {
    await withTeam({ work: own }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year", "map");
      await h.rest();
      rmSync(h.member("year")!.worktreePath!, { recursive: true });
      h.thread.status = "done";
      await h.lead();
      await h.rest();
      assert.deepEqual(h.gather()?.left, [{ name: "year", why: "its worktree is gone from the disk" }]);
    });
    const was = team({ work: own });
    was.thread.status = "waiting";
    await was.add("year", "map");
    await was.rest();
    await was.swarm.dispose();
    const file = join(was.home, "swarms", TID, "state.json");
    const data = JSON.parse(readFileSync(file, "utf8")) as { members: Record<string, unknown>[] };
    for (const m of data.members) {
      for (const k of ["start", "work", "cut", "level", "workedAt"]) delete m[k];
      if (m.name === "year") m.state = "stopped";
    }
    writeFileSync(file, JSON.stringify(data));
    await withTeam({ project: was.project, home: was.home, work: own, enable: false }, async (h) => {
      h.swarm.snapshot(TID);
      await h.lead();
      await h.rest();
      assert.deepEqual(h.gather()?.parts, ["map"]);
      assert.match(h.gather()!.left![0].why, /it was stopped, and whether it had finished isn't known/);
    });
  });

  it("An ended worker whose name was given to another is still said to be left out, with where its work is.", async () => {
    await withTeam({ work: own }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year");
      await h.rest();
      const { branch, worktreePath } = h.member("year")!;
      await h.swarm.killWorker(TID, "year");
      await h.add("year");
      await h.rest();
      const said = await h.land();
      assert.match(said.text, /^The work of @year is in/);
      assert.ok(said.text.includes(`Left out: @year (an earlier one of that name was ended before its work came in; its work is on branch ${branch}, in ${worktreePath}).`), said.text);
      assert.deepEqual(h.gather()?.left, [{ name: "year", why: "an earlier one of that name was ended before its work came in" }]);
      await h.add("map");
      await h.rest();
      assert.doesNotMatch((await h.land()).text, /Left out/, "once");
    });
  });

  it("What is written in a worktree between the look and the end isn't in, is said, and stays there.", async () => {
    await withTeam({ work: own }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year");
      await h.rest();
      const wt = h.member("year")!.worktreePath!;
      (h.swarm as unknown as { host: SwarmHost }).host.beforeGather = async () => (write(wt, "late.txt", "late\n"), "before");
      h.thread.status = "done";
      await h.lead();
      await h.rest();
      assert.ok(!existsSync(join(h.project, "late.txt")));
      assert.match(h.notices()[0], /@year wrote late\.txt after its work was looked at, so that isn't in/);
      assert.equal(read(wt, "late.txt"), "late\n");
    });
  });

  it("Joined work counts as made at the freest level of what it joins, so a session that asks before edits now isn't gone around.", async () => {
    await withTeam({ work: clashing((t) => write(t.cwd, "a.txt", "joined\n")) }, async (h) => {
      const host = (h.swarm as unknown as { host: SwarmHost }).host;
      const emit = host.emit;
      host.emit = (e) => {
        if (e.type === "swarm.changed" && e.snapshot.gather?.state === "sorting") h.thread.access = "ask";
        emit(e);
      };
      await h.add("year", "map");
      await h.rest();
      assert.equal(h.gather()?.state, "asks");
      assert.match(h.gather()!.text!, /asks before edits now, and the lead worked when it didn't/);
      assert.equal(git(h.project, "status", "--porcelain"), "");
    });
  });

  it("Teamwork switched off with finished work left says where that work is.", async () => {
    await withTeam({ work: own }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year");
      await h.rest();
      const { branch, worktreePath } = h.member("year")!;
      h.swarm.enable(TID, { enabled: false });
      assert.deepEqual(h.notices(), [`Teamwork is off, and finished work isn't in your folder: @year's is on branch ${branch}, in ${worktreePath}. Turn Teamwork on again to bring it in.`]);
      h.thread.status = "done";
      h.swarm.enable(TID, { enabled: true, mode: "swarm" });
      await h.rest();
      assert.equal(read(h.project, "year.txt"), "work of year\n", "and so it does, with no turn for it");
      assert.equal(h.wakes.length, 1);
    });
  });

  it("The folder as a worktree began is kept from git's clean-up while its work is measured by it, and let go after.", async () => {
    const project = repo({ ".gitattributes": "*.x filter=f\n", "a.x": "a\n", "b.txt": "b\n" });
    git(project, "config", "filter.f.clean", "sed s/A/a/");
    git(project, "config", "filter.f.smudge", "sed s/a/A/");
    await withTeam({ project, work: (t) => write(t.cwd, "b.txt", "agent\n") }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year");
      await h.rest();
      git(project, "gc", "-q", "--prune=now");
      assert.equal((await h.swarm.gather(TID)).gather?.state, "ready", h.gather()?.text);
      assert.equal(read(project, "b.txt"), "agent\n");
      assert.equal(git(project, "for-each-ref", "--format=%(refname)", `refs/liner/swarm-${TID}-base`), "");
    });
  });
});

describe("The checker's word", () => {
  /** @year writes, and @check says these of it, one a turn. */
  const checked = (...says: string[]) => (t: Turn) => {
    if (t.name !== "check") return write(t.cwd, `${t.name}.txt`, `${t.nth}\n`);
    if (says[t.nth - 1]) t.swarm.post(TID, { from: "check", text: `@coordinator ${says[t.nth - 1]}` });
  };
  const start = async (h: ReturnType<typeof team>) => {
    h.thread.status = "waiting";
    await h.add("year", "map");
    await h.rest();
    await h.swarm.addWorker(TID, { name: "check", audit: true, of: "year", brief: "Check it" });
    await h.rest();
    h.thread.status = "done";
  };

  it("After a [fail] nothing comes in by itself or by the lead, until the writer has fixed it and passed.", async () => {
    await withTeam({ work: checked("[fail] The tests don't run.\nMore on that.", "[pass] Now they do.") }, async (h) => {
      await start(h);
      await h.lead();
      await h.rest();
      assert.equal(h.gather()?.state, "asks");
      assert.equal(h.gather()?.text, "The check of @year's work didn't pass: The tests don't run. Have it fixed and checked again, or press Try again to bring it in as it is. Nothing in your folder was changed.");
      const said = await h.land();
      assert.equal(said.isError, true);
      assert.match(said.text, /didn't pass: The tests don't run/);
      assert.equal(git(h.project, "status", "--porcelain"), "");
      // Fixed, but not looked at again yet.
      h.thread.status = "waiting";
      h.swarm.wake(TID, "year", "fix it");
      await h.rest();
      assert.equal((await h.land()).isError, true);
      h.swarm.wake(TID, "check", "look again");
      await h.rest();
      const now = await h.land();
      assert.equal(now.isError, undefined, now.text);
      assert.equal(read(h.project, "year.txt"), "2\n");
      assert.doesNotMatch(now.text, /unchecked|didn't pass/);
    });
  });

  it("The lead can leave that writer's work out, and the person can bring it in all the same, told what the check said.", async () => {
    await withTeam({ work: checked("**[FAIL]** hollow tests") }, async (h) => {
      await start(h);
      const said = await h.land({ skip: ["year"], reason: "its tests are hollow" });
      assert.equal(said.isError, undefined, said.text);
      assert.ok(existsSync(join(h.project, "map.txt")) && !existsSync(join(h.project, "year.txt")));
    });
    await withTeam({ work: checked("[fail] hollow tests") }, async (h) => {
      await start(h);
      assert.equal((await h.swarm.gather(TID)).gather?.state, "ready");
      assert.ok(existsSync(join(h.project, "year.txt")));
      assert.match(h.notices().at(-1)!, /The check of @year's work didn't pass: hollow tests\./);
    });
  });

  it("One that gave no word, and work gone on with after its check, come in and are said to be unchecked; with no checker nothing is said of it.", async () => {
    await withTeam({ work: checked() }, async (h) => {
      await start(h);
      await h.lead();
      await h.rest();
      assert.match(h.notices().at(-1)!, /@year's work came in unchecked: @check didn't say whether it passed\.$/);
      assert.doesNotMatch(h.notices().at(-1)!, /@map's work came in unchecked/);
    });
    await withTeam({ work: checked("[pass]") }, async (h) => {
      await start(h);
      h.thread.status = "waiting";
      h.swarm.wake(TID, "year", "one more thing");
      await h.rest();
      assert.match((await h.land()).text, /@year worked on after its work was checked, so the last of it is unchecked\./);
    });
  });

  it("It is found at the start of any of the report's first lines, however it is written, and never inside a sentence, a quote or a list that went well.", () => {
    const of = (text: string) => verdictsOf(text, ["year", "map"]).map((v) => `${v.pass ? "pass" : "fail"}${v.writers.length ? ` ${v.writers.join("+")}` : ""}: ${v.said}`);
    for (const text of ["[fail] tests break", "@coordinator [fail] tests break", "# Audit report\n\n[FAIL] tests break", "**Verdict:** FAIL — tests break", "Verdict: fail, tests break", "## FAIL\ntests break.", "I read it all.\n\n**[fail]** tests break", "PASS rate is 3%\n[fail] tests break", "- [pass] lint\n- [fail] tests break"]) assert.deepEqual(of(text), ["fail: tests break"], text);
    for (const text of ["The brief says to answer [fail] if tests break. They pass.", "> [fail] they said\nIt is fine.", "\"[fail]\" is what I would write", "Failing tests: none", "Pass the token first.", "```\nFAIL\n```\nAll good", "- [pass] lint\n- [pass] tests"]) assert.deepEqual(of(text), [], text);
    assert.deepEqual(of("[pass] The earlier [fail] is settled"), ["pass: The earlier [fail] is settled"]);
    assert.deepEqual(of("[fail] map's part is broken, year is fine"), ["fail map: map's part is broken, year is fine"]);
    assert.deepEqual(of("[pass] @year\n[fail] @map: hollow tests"), ["pass year: @year", "fail map: hollow tests"]);
    assert.deepEqual(of("[fail] year and map both break"), ["fail year+map: year and map both break"]);
    assert.deepEqual(of("[fail] the map code breaks"), ["fail: the map code breaks"], "a word that is also a name");
  });

  it("One auditor of several writers holds back those it names, and all of them where it names none.", async () => {
    for (const [says, held] of [["# Report\n[fail] map's part is broken, year is fine", ["map"]], ["[fail] nothing builds", ["year", "map"]]] as const) {
      await withTeam({ work: checked(says) }, async (h) => {
        h.thread.status = "waiting";
        await h.add("year", "map");
        await h.rest();
        await h.swarm.addWorker(TID, { name: "check", audit: true, brief: "Check all of it" });
        await h.rest();
        assert.equal((await h.land()).isError, true);
        const said = await h.land({ skip: ["map"], reason: "it failed" });
        assert.equal(Boolean(said.isError), held.includes("year" as never), said.text);
        assert.equal(existsSync(join(h.project, "year.txt")), !held.includes("year" as never));
        assert.ok(!existsSync(join(h.project, "map.txt")));
      });
    }
  });

  it("What it could not run is said of the checker, and by name only where there is more than one.", async () => {
    for (const two of [false, true]) {
      await withTeam({ work: checked("[pass] It does what was asked.\nNot run: npm test") }, async (h) => {
        await start(h);
        h.thread.status = "waiting";
        if (two) await h.swarm.addWorker(TID, { name: "check-2", audit: true, of: "map", brief: "Check it" });
        await h.rest();
        const { text } = await h.land();
        assert.ok(text.includes(two ? " @check couldn't run npm test." : " The checker couldn't run npm test."), text);
      });
    }
  });

  it("The auditor is told to begin with it, and nobody else is.", () => {
    for (const swarmMode of ["swarm", "teamwork"] as const) {
      assert.match(swarmWorkerRules("check", "Auditor", "read", "inherit", { swarmMode, audit: true }), /Start your report with \[pass\] .* or \[fail\]/);
      assert.doesNotMatch(swarmWorkerRules("w", "Writer", "write", "share", { swarmMode }), /\[pass\]/);
    }
    assert.match(swarmCoordinatorRules(), /You may run the tests in the worktrees yourself, for one that can't\. Its report starts with \[pass\] or \[fail\]/);
    assert.match(swarmWorkerRules("check", "Auditor", "read", "inherit", { audit: true }), /\[fail\] is for a defect you found: what you couldn't run or check is no fail/);
  });
});

describe("Agents that talk like the real ones", () => {
  /**
    As a real team on Claude Code did on 2026-12-26: every report names everyone it speaks of, and one woken for nothing answers so, in a
    last answer the engine posts for it, naming them again. `does`: what each does to its files, by its turn.
  */
  const chatty = (does: (t: Turn) => Promise<void> | void) => ({
    work: async (t: Turn) => {
      await does(t);
      const post = (text: string, to = ["next", "range", "coordinator"]) => t.swarm.handleTool(TID, t.name, "swarm_post", { text, to });
      if (t.name === "lead") await post("@coordinator I joined the @next and @range changes in a.txt. `npm test` passes 7/7. @all please note.");
      else if (t.name === "check") await post("@coordinator\n[pass] @next: the code does what was asked.\n[pass] @range: the code does what was asked.\n\nNot run: the merged line.");
      else if (t.nth === 1) await post(`@coordinator ${t.name} is done. Merge note: a.txt will clash with the other writer.`, []);
    },
    says: () => `@coordinator The @lead reports that both changes of @next and @range are joined, and @check has passed them. I have nothing to add.`,
  });
  const both = (t: Turn) => {
    if (t.name === "lead") write(t.cwd, "a.txt", "next, range\n");
    else if (t.name !== "check" && t.nth === 1) write(t.cwd, "a.txt", `${t.name}\n`);
  };
  const turnsOf = (h: ReturnType<typeof team>) => h.turns.map((t) => t.name).join(" ");

  it("The checker's report, the joiner's and an answer the engine posts wake nobody they name, so one joining is enough and all of it comes in.", async () => {
    await withTeam(chatty(both), async (h) => {
      h.thread.status = "waiting";
      await h.add("next", "range");
      await h.rest();
      await h.swarm.handleTool(TID, undefined, "swarm_manage", { action: "add", name: "check", audit: true, brief: "Check both" });
      await h.rest();
      assert.equal(turnsOf(h), "next range check", "a pass wakes no writer");
      h.thread.status = "done";
      const wakes = h.wakes.length;
      await h.lead();
      await h.rest();
      assert.equal(turnsOf(h), "next range check lead");
      assert.equal(h.gather()?.state, "ready", h.gather()?.text);
      assert.equal(read(h.project, "a.txt"), "next, range\n");
      assert.equal(h.wakes.length, wakes, "nor the lead, before or after it is in");
      assert.match(h.notices().at(-1)!, / The checker couldn't run the merged line\.$/);
      assert.doesNotMatch(h.notices().at(-1)!, /worked on after|unchecked/);
      // The board waits for the lead's next turn; the engine's own check for a stall doesn't wake it for that.
      h.swarm.updateConfig(TID, { stallMonitor: true });
      assert.equal(h.swarm.checkStall(TID), null);
      assert.match(h.swarm.heldDigest(TID), /I joined the @next and @range changes/);
      const said = await h.swarm.handleTool(TID, "check", "swarm_post", { text: "[pass] @next @range" });
      assert.match(said.text, /Names in it wake nobody/);
    });
  });

  it("Writers who take a turn while their work is joined, and change nothing, cost nothing: what was joined is used, and a check of theirs still holds.", async () => {
    let go!: () => void;
    const held = new Promise<void>((r) => (go = r));
    await withTeam(chatty(async (t) => (t.name === "lead" && (await held), both(t))), async (h) => {
      h.thread.status = "waiting";
      await h.add("next", "range");
      await h.rest();
      await h.swarm.handleTool(TID, undefined, "swarm_manage", { action: "add", name: "check", audit: true, brief: "Check both" });
      await h.rest();
      h.thread.status = "done";
      await h.lead();
      await until(() => h.turns.some((t) => t.name === "lead"));
      for (const name of ["next", "range"]) h.swarm.wake(TID, name, "how does it stand?");
      await until(() => h.turns.length === 6);
      go();
      await h.rest();
      assert.equal(h.turns.filter((t) => t.name === "lead").length, 1);
      assert.equal(h.gather()?.state, "ready", h.gather()?.text);
      assert.equal(read(h.project, "a.txt"), "next, range\n");
      assert.doesNotMatch(h.notices().at(-1)!, /worked on after its work was checked/);
    });
  });

  it("Work that did change since it was joined is joined anew, twice at most by itself, and then the person is asked.", async () => {
    let h0!: ReturnType<typeof team>;
    const does = (t: Turn) => {
      if (t.name === "lead") {
        write(t.cwd, "a.txt", "next, range\n");
        // Somebody works on each time, before what was joined can go in.
        h0.swarm.post(TID, { from: "coordinator", text: "@next one more thing" });
      } else write(t.cwd, "a.txt", `${t.name} ${t.nth}\n`);
    };
    await withTeam(chatty(does), async (h) => {
      h0 = h;
      await h.add("next", "range");
      await h.rest();
      assert.equal(h.turns.filter((t) => t.name === "lead").length, 2, turnsOf(h));
      assert.equal(h.gather()?.state, "asks");
      assert.match(h.gather()!.text!, /^@next and @range changed the same place in a\.txt again after it was joined 2 times\. Press Try again/);
      assert.equal(git(h.project, "status", "--porcelain"), "");
      assert.equal(git(h.project, "branch", "--list", "swarm/*lead*"), "", "and no joining that was put away leaves a branch");
      assert.equal(h.member("lead"), undefined);
      assert.equal(h.swarm.snapshot(TID)!.paused, undefined, "long before the limit of turns");
    });
  });

  it("A joining that couldn't be made isn't tried on the same work again, by the lead's word neither; only by the person's.", async () => {
    await withTeam(chatty((t) => (t.name === "lead" ? undefined : both(t))), async (h) => {
      await h.add("next", "range");
      await h.rest();
      assert.equal(h.gather()?.state, "asks");
      const said = await h.land();
      assert.equal(said.isError, true);
      assert.match(said.text, /still holds both versions/);
      await h.rest();
      assert.equal(h.turns.filter((t) => t.name === "lead").length, 1);
      await h.swarm.gather(TID);
      await h.rest();
      assert.equal(h.turns.filter((t) => t.name === "lead").length, 2);
    });
  });

  it("A turn that fails on work a writer had finished, and changed nothing of it, doesn't leave that work out.", async () => {
    await withTeam({ work: (t) => (t.nth === 1 ? own(t) : Promise.reject(new Error("no more plan"))) }, async (h) => {
      h.thread.status = "waiting";
      await h.add("next");
      await h.rest();
      h.swarm.wake(TID, "next", "how does it stand?");
      await h.rest();
      assert.equal(h.member("next")?.ready, true);
      assert.equal((await h.land()).isError, undefined);
      assert.ok(existsSync(join(h.project, "next.txt")));
    });
  });

  it("A word one peer writes to another on purpose still wakes it, and one to @lead reaches the lead, not the hand that joined.", async () => {
    let asked = false;
    const does = async (t: Turn) => {
      if (t.name === "range" && !asked) {
        asked = true;
        await t.swarm.handleTool(TID, "range", "swarm_post", { text: "@next which name do you use for it?" });
      }
      both(t);
    };
    await withTeam(chatty(does), async (h) => {
      h.thread.status = "waiting";
      await h.add("next");
      await h.rest();
      assert.match((await h.swarm.handleTool(TID, "next", "swarm_post", { text: "@lead a question" })).text, /notified @coordinator/, "with nobody called lead");
      await h.add("range");
      await h.rest();
      assert.equal(h.turns.filter((t) => t.name === "next").length, 2);
      h.thread.status = "done";
      await h.lead();
      await h.rest();
      assert.equal(h.gather()?.state, "ready");
      assert.equal(h.member("lead")?.landed, true);
      await h.add("late");
      await h.rest();
      const n = h.turns.length;
      const said = await h.swarm.handleTool(TID, "late", "swarm_post", { text: "@lead what now?" });
      assert.match(said.text, /notified @coordinator/);
      await h.rest();
      assert.equal(h.turns.filter((t) => t.name === "lead").length, 1, h.turns.slice(n).map((t) => t.name).join());
    });
  });
});

describe("Talk that brings nothing", () => {
  const first = (t: Turn) => void (t.nth === 1 && write(t.cwd, `${t.name}.txt`, "x\n"));
  const count = (h: ReturnType<typeof team>, name: string) => h.turns.filter((t) => t.name === name).length;

  it("Two peers who thank each other in every turn come to rest after a few, and the work is in; the lead reads once that some mentions wait.", async () => {
    const said: string[] = [];
    const work = async (t: Turn) => {
      first(t);
      said.push((await t.swarm.handleTool(TID, t.name, "swarm_post", { text: `@${t.name === "a" ? "b" : "a"} thanks, all good here.` })).text);
    };
    await withTeam({ work }, async (h) => {
      await h.add("a", "b");
      await h.rest();
      assert.ok(h.turns.length <= 8, `${h.turns.length} turns`);
      assert.equal(h.gather()?.state, "ready");
      assert.equal(h.swarm.snapshot(TID)!.paused, undefined);
      assert.match(said.at(-1)!, /woke nobody: the last mentions between workers brought nothing new\. @[ab] will read it at its next turn/);
      const posts = h.swarm.snapshot(TID)!.posts;
      assert.equal(posts.filter((p) => /thanks, all good/.test(p.text)).length, h.turns.length, "every word of it stands on the board");
      const digest = h.swarm.heldDigest(TID);
      assert.equal(digest.split("wake nobody until something does").length - 1, 1);
      // Nor does the engine's own check for a stall take them for unanswered, or Carry on for a turn owed.
      h.swarm.updateConfig(TID, { stallMonitor: true });
      assert.equal(h.swarm.checkStall(TID), null);
      const n = h.turns.length;
      h.swarm.stopAllWorkers(TID);
      h.swarm.resume(TID);
      await h.rest();
      assert.equal(h.turns.length, n);
    });
  });

  it("A lead that names its workers in every turn is told to finish after three such turns, and the work comes in.", async () => {
    let h0!: ReturnType<typeof team>;
    const said: string[] = [];
    const onWake = async () => void said.push((await h0.swarm.handleTool(TID, undefined, "swarm_post", { text: "@a @b thanks, I read your reports." })).text);
    await withTeam({ work: first, onWake }, async (h) => {
      h0 = h;
      await h.add("a", "b");
      await h.rest();
      assert.equal(h.wakes.length, 4);
      assert.deepEqual([count(h, "a"), count(h, "b")], [4, 4]);
      assert.match(said[3], /woke nobody: your last 3 turns woke workers and nothing came of it\. Finish now \(land, then answer\), or give real new work with add\./);
      assert.doesNotMatch(said[2], /woke nobody/);
      assert.equal(h.gather()?.state, "ready");
      // Something new, from the person here, and its mentions count from the start.
      h.swarm.personSpoke(TID);
      await h.lead(onWake);
      await h.rest();
      assert.equal(count(h, "a"), 7, "three turns of the lead's again, and no more");
    });
  });

  it("A back-and-forth in which each turn changes something is never held, however long.", async () => {
    const work = async (t: Turn) => {
      write(t.cwd, `${t.name}.txt`, `${t.nth}\n`);
      if (t.nth < 8) await t.swarm.handleTool(TID, t.name, "swarm_post", { text: `@${t.name === "a" ? "b" : "a"} step ${t.nth} is in, your turn.` });
    };
    await withTeam({ work }, async (h) => {
      h.swarm.updateConfig(TID, { maxActive: 1 });
      await h.add("a");
      await h.add("b");
      await h.rest();
      assert.ok(Math.max(count(h, "a"), count(h, "b")) >= 8, `${h.turns.length} turns`);
      assert.ok(!h.swarm.snapshot(TID)!.posts.some((p) => (p as { waits?: string[] }).waits));
    });
  });

  it("A question or a call for help is never held, and what a member says first, a new worker and a verdict start the count again.", async () => {
    await withTeam({ work: () => {} }, async (h) => {
      h.settings.swarmAutoPost = false;
      h.thread.status = "waiting";
      const post = (from: string, text: string) => h.swarm.handleTool(TID, from, "swarm_post", { text });
      const talk = async () => {
        for (let i = 0; i < 8 && !/woke nobody/.test((await post("a", "@b ok")).text); i++) await h.rest();
        assert.match((await post("a", "@b ok")).text, /woke nobody/);
      };
      await h.add("a", "b");
      await h.rest();
      await post("a", "@coordinator here");
      await post("b", "@coordinator here");
      await talk();
      const n = count(h, "b");
      assert.doesNotMatch((await post("a", "@b [question] which unit?")).text, /woke nobody/);
      await h.rest();
      assert.equal(count(h, "b"), n + 1);
      await talk();
      await h.add("c");
      assert.doesNotMatch((await post("a", "@b see c")).text, /woke nobody/);
      await talk();
      await h.rest();
      assert.doesNotMatch((await post("c", "@b my first word")).text, /woke nobody/);
      await talk();
      await h.swarm.addWorker(TID, { name: "check", audit: true, of: "a", brief: "Check it" });
      await h.rest();
      await talk();
      await post("check", "[pass] @a");
      assert.doesNotMatch((await post("a", "@b passed")).text, /woke nobody/);
      await talk();
      await post("check", "[pass] @a");
      assert.match((await post("a", "@b passed again")).text, /woke nobody/, "the same verdict on the same work is no news");
    });
  });
});

describe("What the person reads of the team's reports", () => {
  it("Each says how it stands by what was measured: done, a check's verdict and about whom, a joining and its files, a call for help, and whether it is no news.", async () => {
    const says: Record<string, string[]> = { check: ["[fail] @next: the total is wrong", "[fail] @next: the total is wrong", "[pass] @next @range", "I looked.\n\nNot run: npm test"], range: ["[blocked] which unit?"] };
    const work = async (t: Turn) => {
      if (t.name === "next" && (t.nth === 1 || t.nth === 3)) write(t.cwd, "a.txt", `next ${t.nth}\n`);
      if (t.name === "broke") throw new Error("no more plan");
      const text = says[t.name]?.[t.nth - 1];
      if (text) await t.swarm.handleTool(TID, t.name, "swarm_post", { text: `@coordinator ${text}` });
    };
    await withTeam({ work }, async (h) => {
      h.thread.status = "waiting";
      const last = (name: string) => {
        const { from: _f, to: _t, text: _x, lines: _l, secs, ...how } = h.shown.flatMap((s) => s?.reports ?? []).findLast((x) => x.from === name)!;
        assert.ok(secs === undefined || secs >= 0);
        return how;
      };
      const again = async (name: string) => (h.swarm.wake(TID, name, "again"), await h.rest());
      await h.add("next");
      await h.rest();
      assert.deepEqual(last("next"), { how: "done" });
      await again("next");
      assert.deepEqual(last("next"), { how: "done", same: true }, "woken for nothing");
      await again("next");
      assert.deepEqual(last("next"), { how: "done" }, "and it worked on");
      await h.add("range");
      await h.rest();
      assert.deepEqual(last("range"), { how: "ask" });
      await h.add("broke");
      await h.rest();
      assert.deepEqual(last("broke"), { how: "cut" });
      await h.swarm.handleTool(TID, undefined, "swarm_manage", { action: "add", name: "check", audit: true, brief: "Check both" });
      await h.rest();
      assert.deepEqual(last("check"), { how: "fail", about: ["next"] });
      await again("check");
      assert.deepEqual(last("check"), { how: "fail", about: ["next"], same: true });
      await again("check");
      assert.deepEqual(last("check"), { how: "pass" });
      await again("check");
      assert.equal(last("check").how, "unrun");
    });
    // The lead's hand: what it joined, and in which files.
    await withTeam({ work: clashing((t) => write(t.cwd, "a.txt", "joined\n")) }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year", "map");
      await h.rest();
      await h.land();
      await h.rest();
      const joined = h.shown.at(-1)!.reports!.find((x) => x.from === "lead")!;
      assert.deepEqual([joined.how, joined.files], ["join", ["a.txt"]]);
    });
  });

  it("A wake with nothing in it from a member says so with an empty list.", async () => {
    await withTeam({ work: own }, async (h) => {
      h.thread.status = "waiting";
      await h.add("year");
      await h.rest();
      h.swarm.post(TID, { from: "system", to: ["coordinator"], kind: "system", text: "@coordinator a word of the engine's" });
      await h.rest();
      assert.deepEqual(h.shown.at(-1)?.reports, []);
    });
  });
});

describe("What the person reads of a worker", () => {
  it("Its job is kept short and on one line, each slice has its own, and an add without one goes through with a word about it.", async () => {
    await withTeam({ work: () => {} }, async (h) => {
      const add = (args: object) => h.swarm.handleTool(TID, undefined, "swarm_manage", { action: "add", workspace: "inherit", mode: "read", brief: "Small Node project (src/index.js). Look at it.", ...args });
      const said = await add({ name: "a", job: "  Adding the next\n high tide " });
      assert.doesNotMatch(said.text, /job/);
      assert.equal(h.member("a")?.job, "Adding the next high tide");
      const none = await add({ name: "b" });
      assert.equal(none.isError, undefined);
      assert.match(none.text, /Next time give job too/);
      assert.equal(h.member("b")?.job, undefined);
      await add({ name: "c", job: "Reading", tasks: ["Reading the tide tables", `Reading ${"every page ".repeat(20)}`] });
      assert.equal(h.member("c-1")?.job, "Reading the tide tables");
      assert.equal(h.member("c-2")?.job?.length, 60);
      assert.match(swarmCoordinatorRules(), /job is what the person reads in the list, 2-6 words/);
    });
  });
});

describe("Work that was coming together as Liner Code closed", () => {
  /** A team at rest with one agent's work ready, let go as a quit lets it go, with `patch` put on what it saved. */
  async function closed(patch: (data: Record<string, unknown>) => void) {
    const h = team({ work: own });
    h.thread.status = "waiting";
    await h.add("year");
    await h.rest();
    const member = h.member("year")!;
    await h.swarm.dispose();
    const file = join(h.home, "swarms", TID, "state.json");
    const data = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    patch(data);
    writeFileSync(file, JSON.stringify(data));
    return { project: h.project, home: h.home, member };
  }

  for (const state of ["joining", "sorting"] as const) {
    it(`A start that finds it ${state} says it didn't happen instead of going on saying it does, and Try again brings it in.`, async () => {
      const was = await closed((d) => (d.gather = { state, at: 1, parts: ["year"], by: "lead" }));
      await withTeam({ ...was, work: own, enable: false }, async (h) => {
        assert.equal(h.gather()?.state, "asks");
        assert.match(h.gather()!.text!, /^Liner Code closed while the work was coming together\. Nothing in your folder was changed\.$/);
        assert.equal(git(h.project, "status", "--porcelain"), "");
        await h.swarm.gather(TID);
        assert.equal(h.gather()?.state, "ready");
        assert.ok(existsSync(join(h.project, "year.txt")));
      });
    });
  }

  it("Work that was all written before the end is counted as in at the next start, once, with its worktree gone.", async () => {
    const was = await closed((d) => (d.gather = { state: "joining", at: 1, parts: ["year"] }));
    // The landing as it stands the moment after its last file, its bookkeeping not done.
    const place = await placeOf(was.project);
    git(was.member.worktreePath!, "add", "-A");
    git(was.member.worktreePath!, "commit", "-q", "-m", "work");
    await bringIn({ home: was.home, threadId: TID, place, from: await picture(place.top), to: was.member.branch!, note: { parts: ["year"], left: [], stays: [], count: 1, who: "app" }, still: () => true });
    assert.equal(read(was.project, "year.txt"), "work of year\n");
    await withTeam({ ...was, work: own, enable: false }, async (h) => {
      assert.deepEqual({ ...h.gather(), at: 0 }, { state: "ready", at: 0, parts: ["year"], count: 1 });
      assert.equal(h.member("year")?.landed, true);
      await until(() => !existsSync(was.member.worktreePath!), "its worktree to go");
      await until(() => !readdirSync(join(was.home, "gather")).length, "the journal, which goes last");
      await h.swarm.gatherDone(TID);
      assert.equal(h.notices().length, 1);
      write(h.project, "year.txt", "mine now\n");
      await h.lead();
      await h.rest();
      assert.equal(read(h.project, "year.txt"), "mine now\n", "it isn't brought in a second time");
    });
  });
});

it("Work the app brings in between turns is a change of the session's: it counts to review, and an undo of it takes back that and nothing else.", async () => {
  const project = repo();
  const dir = tempDir("liner-together-rt-");
  const store = new Store(join(dir, "home"));
  store.putProject({ id: "p", name: "p", path: project, git: true, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Team", agent: "claude", status: "idle", access: "full", turns: 1, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  const saved = providers.claude;
  providers.claude = { ...saved, open: (o: OpenOptions) => ({ async turn(_p, sink) { if (o.sidekick) mkdirSync(join(o.cwd, "new")), write(o.cwd, "new/n.txt", "n\n"), write(o.cwd, "a.txt", "two\n"); sink.text("done"); }, close: async () => {} }) } as Provider;
  const runtime = new Runtime(store, { PATH: "/nonexistent", HOME: dir } as NodeJS.ProcessEnv);
  runtime.providerInfo = [{ id: "claude", label: "Claude Code", available: true, signedIn: true, models: [{ id: "claude-opus-5-5", label: "Opus", description: "" }] } as never];
  try {
    write(project, "b.txt", "mine\n");
    runtime.swarm.enable("t", { enabled: true, mode: "swarm", hibernateSec: 0 });
    await runtime.swarm.addWorker("t", { name: "year", workspace: "share", mode: "write", model: "claude:claude-opus-5-5", brief: "Do it" });
    await until(() => runtime.swarm.snapshot("t")?.gather?.state === "ready");
    await runtime.swarm.gatherDone("t");
    const cp = store.timeline("t").find((x) => x.kind === "checkpoint");
    assert.ok(cp?.kind === "checkpoint" && cp.from && cp.to);
    assert.deepEqual(cp.files.map((f) => `${f.status} ${f.path}`).sort(), ["added new/n.txt", "modified a.txt"]);
    assert.equal(store.thread("t").toReview, 2);
    const { undo } = await import("../src/checkpoints.ts");
    await undo(project, "t/undo", [{ from: cp.from, to: cp.to, files: cp.files }]);
    assert.equal(read(project, "a.txt") + read(project, "b.txt"), "one\nmine\n");
    assert.ok(!existsSync(join(project, "new", "n.txt")));
  } finally {
    await runtime.shutdown();
    providers.claude = saved;
  }
});

it("A session isn't said to be done, nor told free, before its team's work is in: it goes on from the same moment its turn ends, and one that asks is told as an ask.", async () => {
  for (const clash of [false, true]) {
    const project = repo();
    const dir = tempDir("liner-together-done-");
    const store = new Store(join(dir, "home"));
    store.putProject({ id: "p", name: "p", path: project, git: true, createdAt: Date.now() });
    store.putThread({ id: "t", projectId: "p", title: "Team", agent: "claude", status: "idle", access: "full", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
    const saved = providers.claude;
    providers.claude = { ...saved, open: (o: OpenOptions) => ({ async turn(_p, sink) { if (o.sidekick) write(o.cwd, "a.txt", "agent\n"); sink.text("done"); }, close: async () => {} }) } as Provider;
    const runtime = new Runtime(store, { PATH: "/nonexistent", HOME: dir } as NodeJS.ProcessEnv);
    runtime.providerInfo = [{ id: "claude", label: "Claude Code", available: true, signedIn: true, models: [{ id: "claude-opus-5-5", label: "Opus", description: "" }] } as never];
    const told: string[] = [];
    const gaps: string[] = [];
    const inFolder = () => read(project, "a.txt").trim();
    try {
      if (clash) write(project, "a.txt", "mine\n");
      store.on((e) => {
        if (e.type === "notify") told.push(`${e.kind} with ${inFolder()}`);
        // Every state of the session anyone could read: after the lead's turn it never looks finished with the work not in.
        const t = store.thread("t");
        const g = runtime.swarm.snapshot("t")?.gather?.state;
        if (e.type === "thread" && t.turns > 0 && t.status === "done" && !worksHere([t]) && g !== "ready" && g !== "asks") gaps.push(JSON.stringify(g));
      });
      runtime.onIdle = () => void told.push(`free with ${inFolder()}`);
      runtime.swarm.enable("t", { enabled: true, mode: "swarm", hibernateSec: 0 });
      await runtime.swarm.addWorker("t", { name: "year", workspace: "share", mode: "write", model: "claude:claude-opus-5-5", brief: "Do it" });
      await until(() => ["ready", "asks"].includes(runtime.swarm.snapshot("t")?.gather?.state ?? ""));
      await runtime.swarm.gatherDone("t");
      await sleep(50);
      assert.deepEqual(told, clash ? ["waiting with mine", "free with mine"] : ["done with agent", "free with agent"]);
      assert.deepEqual(gaps, []);
      const t = store.thread("t");
      assert.equal(t.teamAsks !== undefined, clash);
      assert.equal(statusKind(t), clash ? "needs" : "done");
      if (clash) {
        // It waits on the person for days if it must: it doesn't settle meanwhile.
        store.patchThread("t", { unread: undefined, toReview: undefined });
        store.settings.settleDays = 3;
        store.thread("t").updatedAt = 1;
        await new Watch(store, { PATH: "/nonexistent" } as NodeJS.ProcessEnv).tick();
        assert.ok(!store.thread("t").done);
        // Asked again after it was read, it is news again: a question that comes while nobody looks stands in amber.
        await runtime.swarm.gather("t");
        assert.equal(store.thread("t").teamAsks !== undefined && store.thread("t").unread, true, "an ask that comes with no turn is grey from the start");
        write(project, "a.txt", "one\n");
        await runtime.swarm.gather("t");
        assert.equal(store.thread("t").teamAsks, undefined);
      }
    } finally {
      await runtime.shutdown();
      providers.claude = saved;
    }
  }
});

it("The computer is kept awake while a team works or its work comes in, and not for another computer's session.", () => {
  const t = (o: object) => ({ status: "done", ...o }) as Parameters<typeof worksHere>[0][number];
  assert.equal(worksHere([t({})]), false);
  assert.equal(worksHere([t({ agentsAtWork: 1 })]), true);
  assert.equal(worksHere([t({ teamGoes: true })]), true);
  assert.equal(worksHere([t({ status: "running" })]), true);
  assert.equal(worksHere([t({ status: "running", teamGoes: true, remote: {} })]), false);
});
