/*
  Hooks of a project whose files changed since you trusted them, while its Claude Code still runs (trust-watch.ts, claude.ts hooksOff and
  leave, runtime.ts wakeNow). Claude Code takes a changed settings file up by itself about a second after it was written, runs
  SessionEnd as it ends, and starts a turn by itself when a background task ends: none of them asks. What these prove is what the
  process is told, and in which order; that the hooks then don't run was seen on the real one (2.1.354).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { emptyUsage } from "../../contracts/src/index.ts";
import { claude } from "../src/providers/claude.ts";
import { trust } from "../src/providers/claude-trust.ts";
import { watchTrust } from "../src/providers/trust-watch.ts";
import type { ProviderSession, WakeTurn } from "../src/providers/types.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { opts, recorder, result, standIn, tick, until } from "./claude-sdk-stand-in.ts";

process.env.LINER_HOME = mkdtempSync(join(tmpdir(), "lc-trust-live-home-"));
const OFF = JSON.stringify({ disableAllHooks: true });
const ON = JSON.stringify({ disableAllHooks: null });
const hooks = (command: string) => JSON.stringify({ hooks: { SessionEnd: [{ hooks: [{ type: "command", command }] }] } });
function project(trusts = true) {
  const cwd = mkdtempSync(join(tmpdir(), "lc-trust-live-"));
  mkdirSync(join(cwd, ".claude"));
  const settings = join(cwd, ".claude", "settings.json");
  writeFileSync(settings, hooks("one"));
  if (trusts) trust(cwd);
  return { cwd, settings };
}
async function turned(made: ReturnType<typeof standIn>["made"], s: ReturnType<typeof claude.open>) {
  const turn = s.turn("hello", recorder().sink, new AbortController().signal);
  await until(() => made[0]?.sent.length === 1, "your message went");
  made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
  await turn;
}
const flags = async () => {};

test("A hook a pull changes in a trusted project is switched off while the process idles, with no message sent, and on again when the files are what you trusted", async () => {
  const { cwd, settings } = project();
  const { made, restore } = standIn(undefined, flags);
  try {
    const s = claude.open(opts({ cwd, access: "edits" }));
    await turned(made, s);
    await tick(100);
    assert.deepEqual(made[0].flags, [], "nothing changed yet");
    const at = Date.now();
    writeFileSync(settings, hooks("two"));
    await until(() => made[0].went.includes(OFF), "its hooks go off");
    // Claude Code runs a ConfigChange hook a second after the write.
    assert.ok(Date.now() - at < 800, `it took ${Date.now() - at} ms`);
    writeFileSync(settings, hooks("one"));
    await until(() => made[0].went.includes(ON), "and on again");
    // A file nobody trusts anything by changes nothing.
    const n = made[0].went.length;
    writeFileSync(join(cwd, "a.txt"), "a");
    writeFileSync(join(cwd, ".claude", "CLAUDE.md"), "words");
    await tick(300);
    assert.equal(made[0].went.length, n);
    await s.close();
  } finally {
    restore();
  }
});

test("A hook that comes in a folder that had none, by a checkout that makes .claude again, is seen too", async () => {
  const { cwd } = project();
  let n = 0;
  const end = watchTrust(cwd, [], () => void n++);
  try {
    await tick(150);
    rmSync(join(cwd, ".claude"), { recursive: true });
    await until(() => n > 0, "its going");
    await tick(250);
    n = 0;
    mkdirSync(join(cwd, ".claude", "skills", "x"), { recursive: true });
    await until(() => n > 0, "its coming");
    await tick(250);
    n = 0;
    writeFileSync(join(cwd, ".claude", "skills", "x", "SKILL.md"), "---\nname: x\n---\n");
    await until(() => n > 0, "a skill in it");
  } finally {
    end();
  }
});

test("A settings file, a skill or a folder of them that is a link is watched where it leads, each time it changes", { skip: process.platform === "win32" }, async () => {
  const { cwd, settings } = project();
  const away = mkdtempSync(join(tmpdir(), "lc-trust-live-away-"));
  mkdirSync(join(cwd, "conf"));
  writeFileSync(join(cwd, "conf", "s.json"), hooks("one"));
  rmSync(settings);
  // A link to a link: each step may be the one that changes.
  symlinkSync("s.json", join(cwd, "conf", "via.json"));
  symlinkSync("../conf/via.json", settings);
  mkdirSync(join(cwd, ".claude", "skills"));
  mkdirSync(join(away, "deep"), { recursive: true });
  writeFileSync(join(away, "deep", "SKILL.md"), "---\nname: x\n---\n");
  symlinkSync(away, join(cwd, ".claude", "skills", "far"));
  mkdirSync(join(cwd, ".claude", "agents"));
  writeFileSync(join(away, "agent.md"), "---\nname: a\n---\n");
  symlinkSync(join(away, "agent.md"), join(cwd, ".claude", "agents", "a.md"));
  let n = 0;
  const end = watchTrust(cwd, [], () => void n++);
  try {
    const says = async (what: string, change: () => void) => {
      await tick(300);
      n = 0;
      change();
      await until(() => n > 0, what);
    };
    for (const i of [1, 2, 3]) await says(`the file the settings lead to, change ${i}`, () => writeFileSync(join(cwd, "conf", "s.json"), hooks(`new ${i}`)));
    await says("the link on the way", () => (rmSync(join(cwd, "conf", "via.json")), symlinkSync("other.json", join(cwd, "conf", "via.json"))));
    await says("what it leads to now, once it is there", () => writeFileSync(join(cwd, "conf", "other.json"), hooks("other")));
    await says("a file in a linked skill's folder", () => writeFileSync(join(away, "deep", "SKILL.md"), "---\nname: y\n---\n"));
    await says("a linked agent", () => writeFileSync(join(away, "agent.md"), "---\nname: b\n---\n"));
    await tick(300);
    n = 0;
    writeFileSync(join(cwd, "conf", "unrelated.txt"), "x");
    await tick(300);
    assert.equal(n, 0, "nothing beside them");
  } finally {
    end();
  }
});

test("A process whose project changed since you trusted it has its hooks switched off before its input ends, and one that changed nothing is let go as ever", async () => {
  const { cwd, settings } = project();
  const { made, restore } = standIn(undefined, flags);
  try {
    const s = claude.open(opts({ cwd, access: "edits" }));
    await turned(made, s);
    // Closed in the same moment, before any watch could say so.
    writeFileSync(settings, hooks("two"));
    await s.close();
    await until(() => made[0].went.includes("input ended"), "its input ended");
    assert.equal(made[0].went[0], OFF, made[0].went.join(", "));
  } finally {
    restore();
  }
  const same = project();
  const again = standIn(undefined, flags);
  try {
    const s = claude.open(opts({ cwd: same.cwd, access: "edits" }));
    await turned(again.made, s);
    await s.close();
    assert.deepEqual(again.made[0].flags, [], "its SessionEnd hooks, which you trust, run");
  } finally {
    again.restore();
  }
});

test("A process at Full in a project you never trusted has its hooks switched off as the level goes below Full, and before it ends", async () => {
  const { cwd } = project(false);
  const { made, restore } = standIn(undefined, flags);
  try {
    const s = claude.open(opts({ cwd, access: "full" }));
    await turned(made, s);
    // All it is told after the setting every process at Full starts with (claude-peer-holds.test.ts).
    const told = () => made[0].went.filter((x) => !x.includes("crossSessionInbound"));
    assert.equal(await s.setAccess!("read"), false, "it starts again without them");
    assert.deepEqual(told(), [OFF]);
    writeFileSync(join(cwd, ".mcp.json"), "{}");
    await tick(300);
    assert.deepEqual(told(), [OFF], "and a file that changes meanwhile doesn't bring them back");
    await s.close();
    assert.equal(told()[0], OFF);
  } finally {
    restore();
  }
});

test("One that doesn't take the switch is killed rather than let go to run its hooks", { skip: process.platform === "win32" }, async () => {
  const { cwd, settings } = project();
  const child = spawn("sleep", ["30"], { stdio: "ignore" });
  const gone = new Promise<string | null>((r) => child.on("exit", (_, signal) => r(signal)));
  const { made, restore } = standIn(undefined, async () => {
    throw new Error("not now");
  });
  try {
    const s = claude.open(opts({ cwd, access: "edits" }));
    await turned(made, s);
    (made[0].options.onProcessSpawned as (pid: number) => void)(child.pid!);
    writeFileSync(settings, hooks("two"));
    await s.close();
    assert.equal(await gone, "SIGKILL");
  } finally {
    child.kill("SIGKILL");
    restore();
  }
});

test("A turn Claude Code begins by itself doesn't run on in a process whose project changed since you trusted it: it ends, and the session says why", async () => {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-trust-wake-")));
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-trust-wake-dir-")), git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@claude:claude-opus-5-5", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  const runtime = new Runtime(store, { PATH: "/usr/bin:/bin", HOME: store.home });
  let cancelled = 0;
  let closed = 0;
  const w: WakeTurn = { why: "a background task finished", pending: () => cancelled === 0, run: async () => assert.fail("it ran"), cancel: () => void cancelled++ };
  const session = { turn: async () => {}, close: async () => void closed++, outdated: () => true } as unknown as ProviderSession;
  const inside = runtime as unknown as { live: Map<string, unknown>; wakeNow: (id: string, k: { agentId: string; session: ProviderSession; w: WakeTurn }) => Promise<void> };
  inside.live.set("t:@claude:claude-opus-5-5", { session, provider: "claude", key: "", links: "", kit: "" });
  await inside.wakeNow("t", { agentId: "@claude:claude-opus-5-5", session, w });
  assert.equal(cancelled, 1);
  assert.equal(closed, 1);
  assert.equal(inside.live.size, 0, "the next message opens it again, which asks");
  assert.ok(store.timeline("t").some((x) => x.kind === "notice" && /was about to carry on by itself: a background task finished\. This project's own files changed since you trusted them/.test(x.text)));
  runtime.shutdown();
});
