/*
  "Auto-compact at": where each tool can be told to sum up a long conversation by itself, picked for a model and kept for every session
  on it, open ones too, and what each driver tells its tool. The sizes are what the real tools did against a fake service: Claude Code
  2.1.358, Codex 0.180.0, OpenCode 2.6.7 and Antigravity 1.6.4. Run with `node --test engine/test/auto-compact-at.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { CompactNote, ModelInfo, ProviderInfo, SessionInfo, Usage } from "../../contracts/src/index.ts";
import { compactChoices, compactsAuto, compactsFrom, emptyUsage, endpointLimit, opencodeAt } from "../../contracts/src/index.ts";
import { contextWarns } from "../../ui/src/app/composer-rules.ts";
import { compactMenu, towardsCompact } from "../../ui/src/app/context-use.ts";
import { createApi } from "../src/api.ts";
import { RUN_ENV, THREAD_ENV } from "../src/exec.ts";
import { AGY_COMPACT_FROM, ANTIGRAVITY } from "../src/providers/acp.ts";
import { claude, sdk } from "../src/providers/claude.ts";
import { codexListed } from "../src/providers/codex.ts";
import { codexBeside, codexCompact, codexOwn, CodexServerSession } from "../src/providers/codex-server.ts";
import { opencodeModelList } from "../src/providers/models.ts";
import { keepsFree, OpenCodeDaemon, OpenCodeServerSession, setDaemonIdleMs } from "../src/providers/opencode-server.ts";
import type { OpenOptions, Provider, TurnSink } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import * as acp from "./acp-fake-agent.ts";
import { opts, recorder, result, standIn, tick, until, zero } from "./claude-sdk-stand-in.ts";
import { noLeaks } from "./leaks.ts";
import { mockOpenCode } from "./opencode-v2-mock.ts";

noLeaks();

type Told = { text: string; key?: string; compact?: CompactNote };
/** A sink that keeps the notices with what they say of a compaction, and the usage. */
function ear() {
  const notices: Told[] = [];
  const used: Partial<Usage>[] = [];
  const sink = { ...recorder().sink, notice: (text: string, key?: string, o?: { compact?: CompactNote }) => void notices.push({ text, key, compact: o?.compact }), usage: (u: Partial<Usage>) => void used.push(u) } as TurnSink;
  return { notices, used, sink };
}
const live = () => new AbortController().signal;

/* ---------- Where each tool compacts, and what it can be told ---------- */

test("A model of a million is offered its whole window and the steps under it, each with where its tool would really compact", () => {
  const holds = { works: 400_000, most: 1_000_000 };
  assert.deepEqual(compactChoices("claude", holds), [1_000_000, 500_000, 400_000, 300_000, 200_000]);
  assert.deepEqual([1_000_000, 400_000, 300_000].map((at) => compactsFrom("claude", at, 1_000_000)), [967_000, 367_000, 267_000]);
  assert.equal(compactsAuto("claude", holds), 367_000);
  // Codex keeps to 272,000 of a model that takes 872,000, and never compacts past nine tenths of what it keeps to.
  assert.deepEqual(compactChoices("codex", { works: 272_000, most: 872_000 }), [872_000, 500_000, 400_000, 300_000, 200_000]);
  assert.deepEqual([compactsAuto("codex", { works: 272_000, most: 872_000 }), compactsFrom("codex", 872_000, 872_000), compactsFrom("codex", 500_000, 872_000)], [244_800, 784_800, 500_000]);
  // OpenCode keeps 15 % free by itself: the whole window is later only where that is more than an answer needs.
  assert.equal(opencodeAt(1_000_000), 850_000);
  assert.deepEqual([compactsFrom("opencode", 1_000_000, 1_000_000), compactsFrom("opencode", 300_000, 1_000_000)], [968_000, 300_000]);
  // Antigravity's own place is its service's to say.
  assert.equal(compactsAuto("antigravity", { works: 1_048_576, most: 1_048_576 }), undefined);
  assert.equal(compactsFrom("antigravity", 1_048_576, 1_048_576), 983_040);
});

test("The whole window isn't offered where the tool would compact no later than it does by itself, and a small model is offered nothing", () => {
  assert.deepEqual(compactChoices("codex", { works: 272_000, most: 272_000 }), [200_000, 150_000, 100_000]);
  assert.deepEqual(compactChoices("opencode", { works: 200_000, most: 200_000 }), [150_000, 100_000]);
  assert.deepEqual(compactChoices("claude", { works: 200_000, most: 200_000 }), [200_000, 150_000, 100_000]);
  for (const most of [32_000, 64_000, 100_000]) assert.deepEqual(compactChoices("opencode", { works: most, most }), []);
});

test("OpenCode's place is reckoned as OpenCode reckons it, from a number, a share, or its own rule for a small window", () => {
  assert.deepEqual([opencodeAt(200_000), opencodeAt(64_000), opencodeAt(40_000, "15%"), opencodeAt(1_000_000, 700_000), opencodeAt(100_000, 700_000)], [170_000, 48_000, 34_000, 300_000, 84_000]);
});

test("In the menu a size that would compact at once is grey and says so, and Auto can always be gone back to", () => {
  const choices = compactChoices("claude", { works: 400_000, most: 1_000_000 }).map((at) => ({ at, from: compactsFrom("claude", at, 1_000_000) }));
  const menu = compactMenu({ at: 1_000_000, auto: { at: 400_000, from: 367_000 }, choices }, 282_600);
  assert.deepEqual(menu.map((c) => [c.at, c.on, c.now, c.off]), [[undefined, false, false, false], [1_000_000, true, false, false], [500_000, false, false, false], [400_000, false, false, false], [300_000, false, true, true], [200_000, false, true, true]]);
  const late = compactMenu({ at: 1_000_000, auto: { at: 400_000, from: 367_000 }, choices }, 380_000);
  assert.deepEqual([late[0].now, late[0].off], [true, false], "Auto says it would compact now, and can be picked");
  // The one picked is never greyed, whatever the context holds.
  assert.deepEqual(compactMenu({ at: 300_000, choices }, 290_000).find((c) => c.on), { at: 300_000, size: 300_000, on: true, now: false, off: false });
});

test("The warning beside the pill counts to where the tool compacts, not to the end of the window", () => {
  assert.equal(towardsCompact({ contextTokens: 282_600, contextWindow: 400_000, compactAt: 367_000 }), 77);
  assert.equal(contextWarns(towardsCompact({ contextTokens: 282_600, contextWindow: 400_000, compactAt: 367_000 })), true);
  assert.equal(contextWarns(towardsCompact({ contextTokens: 282_600, contextWindow: 1_000_000, compactAt: 967_000 })), false);
  assert.equal(towardsCompact({ contextTokens: 100_000, contextWindow: 200_000 }), 50, "a tool that doesn't say where");
  assert.equal(towardsCompact({ contextTokens: 0, contextWindow: 200_000 }), undefined);
});

/* ---------- The pick, kept by model ---------- */

/** Sessions on four tools, whose drivers write down what they were opened with and told. */
function app() {
  const dir = mkdtempSync(join(tmpdir(), "lc-at-"));
  const env = { PATH: "/usr/bin:/bin", HOME: dir } as NodeJS.ProcessEnv;
  const store = new Store(join(dir, "home"));
  store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: Date.now() });
  const opened: OpenOptions[] = [];
  const told: [string, number | undefined][] = [];
  const updates: (number | undefined)[] = [];
  const saved = { ...providers };
  const usage: Record<string, Partial<Usage>> = {
    claude: { contextTokens: 282_600, contextWindow: 400_000, compactAt: 367_000, modelWindow: 1_000_000 },
    codex: { contextTokens: 50_000, contextWindow: 258_400, compactAt: 244_800, modelWindow: 872_000 },
  };
  const models: Record<string, ModelInfo[]> = { codex: [{ id: "gpt-6.3-astra", label: "Astra", description: "", holds: { works: 272_000, most: 872_000 } }] };
  const fake = (id: "claude" | "codex" | "hermes", inPlace: boolean): Provider => ({
    id,
    detect: async () => ({ id, label: id, available: true, adapter: true, login: "", models: models[id] ?? [], supports: { approvals: true, resume: true, effort: true, plan: true } }) as ProviderInfo,
    open: (o) => {
      opened.push(o);
      return {
        turn: async (_t, sink) => (sink.session("s-1"), void sink.usage(usage[id] ?? { contextTokens: 10, contextWindow: 200_000 })),
        update: async (u) => (updates.push(u.compactAt), inPlace),
        ...(inPlace ? { compactsAt: async (at: number | undefined) => (told.push([id, at]), true) } : {}),
        close: () => {},
      };
    },
  });
  Object.assign(providers, { claude: fake("claude", true), codex: fake("codex", false), hermes: fake("hermes", false) });
  const thread = (id: string, agent: string) => store.putThread({ id, projectId: "p", title: "x", agent, status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  thread("a", "@claude:claude-opus-5-6");
  thread("b", "@claude:claude-opus-5-6");
  thread("other", "@claude:claude-sonnet-5");
  thread("cx", "@codex:gpt-6.3-astra");
  thread("h", "@hermes:default");
  const runtime = new Runtime(store, env);
  runtime.providerInfo = Object.entries(models).map(([id, m]) => ({ id, label: id, available: true, adapter: true, login: "", models: m, supports: { approvals: true, resume: true, effort: true, plan: true } }) as ProviderInfo);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [], put: () => undefined, remove: () => undefined }, terms: {}, logs: {}, proxies: {} } as never);
  const call = <T = SessionInfo>(method: string, params: unknown) => api.call(method as never, params as never) as Promise<T>;
  const turn = async (id: string) => {
    runtime.send(id, "go");
    await until(() => !runtime.isRunning(id) && store.thread(id).status !== "running", "the turn");
  };
  return { store, runtime, call, turn, opened, told, updates, usage, done: () => (Object.assign(providers, saved), api.updates.stop(), runtime.shutdown()) };
}

test("A pick holds for every session on that model, the open ones told at once and the next ones opened with it, and Auto lets go of it", async () => {
  const x = app();
  try {
    await x.turn("a");
    await x.turn("other");
    assert.equal(x.opened[0].compactAt, undefined);
    const before = await x.call("thread.info", { id: "a" });
    assert.deepEqual([before.compactPick?.at, before.compactPick?.auto, before.compactPick?.choices.map((c) => c.at)], [undefined, { at: 400_000, from: 367_000 }, [1_000_000, 500_000, 400_000, 300_000, 200_000]]);
    const now = await x.call("thread.compactAt", { id: "a", at: 1_000_000 });
    assert.equal(now.compactPick?.at, 1_000_000);
    assert.deepEqual(x.store.settings.compactAt, { "claude:claude-opus-5-6": 1_000_000 });
    assert.deepEqual(x.told, [["claude", 1_000_000]], "the session on it that is open, and not the one on another model");
    // The meter counts by it from now on, and what Auto is stays known.
    const u = x.store.thread("a").usage;
    assert.deepEqual([u.contextWindow, u.compactAt, u.modelWindow], [1_000_000, 967_000, undefined]);
    assert.deepEqual(now.compactPick?.auto, { at: 400_000, from: 367_000 });
    assert.equal(x.store.thread("other").usage.contextWindow, 400_000, "a session on another model is left alone");
    x.usage.claude = { contextTokens: 282_600, contextWindow: 1_000_000, compactAt: 967_000 };
    await x.turn("b");
    assert.equal(x.opened.at(-1)?.compactAt, 1_000_000, "a session opened later");
    await x.turn("a");
    assert.deepEqual(x.updates, [1_000_000], "said again as the next turn of the open one begins");
    await x.call("thread.compactAt", { id: "b", at: null });
    assert.equal(x.store.settings.compactAt, undefined);
    assert.equal(x.told.at(-1)?.[1], undefined);
  } finally {
    x.done();
  }
});

test("Back on Auto a session that isn't open counts by the tool's own size again, as it stood before the pick", async () => {
  const x = app();
  try {
    x.store.patchThread("a", { usage: { ...emptyUsage(), ...x.usage.claude } });
    await x.call("thread.compactAt", { id: "a", at: 1_000_000 });
    const info = await x.call("thread.compactAt", { id: "a", at: null });
    const u = x.store.thread("a").usage;
    assert.deepEqual([u.contextWindow, u.compactAt, u.modelWindow], [400_000, 367_000, 1_000_000]);
    assert.deepEqual(info.compactPick?.auto, { at: 400_000, from: 367_000 });
    // Also where Liner Code was started again meanwhile, and knows it only from the session.
    await x.call("thread.compactAt", { id: "a", at: 1_000_000 });
    assert.equal(x.store.thread("a").usage.autoWindow, 400_000);
    const again = new Runtime(x.store, { PATH: "/usr/bin:/bin" });
    try {
      assert.deepEqual(again.compactPick("a")?.auto, { at: 400_000, from: 367_000 });
      await again.setCompactAt("a", null);
      assert.deepEqual([x.store.thread("a").usage.contextWindow, x.store.thread("a").usage.compactAt, x.store.thread("a").usage.autoWindow], [400_000, 367_000, undefined]);
    } finally {
      again.shutdown();
    }
    // One whose tool switched it off says nothing of where, and the row says only Auto.
    x.store.patchThread("a", { usage: { ...emptyUsage(), contextTokens: 5, contextWindow: 400_000, modelWindow: 1_000_000 } });
    assert.equal((await x.call("thread.info", { id: "a" })).compactPick?.auto, undefined);
  } finally {
    x.done();
  }
});

test("A tool that can't take another place as it runs opens again for its next turn, resuming the conversation", async () => {
  const x = app();
  try {
    await x.turn("cx");
    const info = await x.call("thread.info", { id: "cx" });
    assert.deepEqual([info.compactPick?.auto, info.compactPick?.choices[0]], [{ at: 244_800, from: 244_800 }, { at: 872_000, from: 784_800 }]);
    await x.call("thread.compactAt", { id: "cx", at: 500_000 });
    await x.turn("cx");
    assert.equal(x.opened.length, 2);
    assert.deepEqual([x.opened[1].compactAt, x.opened[1].holds, x.opened[1].resume], [500_000, { works: 272_000, most: 872_000 }, "s-1"]);
  } finally {
    x.done();
  }
});

test("A tool that can't be told where to compact has no row, and only the sizes that are offered are kept", async () => {
  const x = app();
  try {
    await x.turn("h");
    assert.equal((await x.call("thread.info", { id: "h" })).compactPick, undefined);
    await assert.rejects(x.call("thread.compactAt", { id: "h", at: 200_000 }), /can't be told where to compact/);
    // Nor before its tool said how much the model holds.
    assert.equal((await x.call("thread.info", { id: "b" })).compactPick, undefined);
    await x.turn("a");
    await assert.rejects(x.call("thread.compactAt", { id: "a", at: 5_000 }), /isn't a size/);
    await assert.rejects(x.call("thread.compactAt", { id: "a", at: "all" }), /Pick a size/);
    await x.call("settings.save", { compactAt: { "claude:claude-opus-5-6": 5 } });
    assert.equal(x.store.settings.compactAt, undefined, "a size saved past the menu would be told to the tool all the same");
  } finally {
    x.done();
  }
});

test("A pick made while the model held more isn't told to its tool, and stays in the row until it is let go of", async () => {
  const x = app();
  try {
    const e = { id: "api-or", label: "Router", url: "https://example.com/v1", protocol: "chat" as const, models: ["m"], limits: { m: { context: 200_000 } } };
    x.store.setSettings({ endpoints: [e] });
    x.store.putThread({ id: "e", projectId: "p", title: "x", agent: "@opencode.api-or:m", status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
    await x.call("thread.compactAt", { id: "e", at: 100_000 });
    const opens = () => (x.runtime as unknown as { compactFor: (p: string, m: string) => { compactAt?: number } }).compactFor("opencode.api-or", "m").compactAt;
    assert.equal(opens(), 100_000);
    // The service's list says less of it now: at 100,000 of 41,000 OpenCode compacted at every step (2.6.7, seen).
    x.store.setSettings({ endpoints: [{ ...e, limits: { m: { context: 41_000 } } }] });
    assert.equal(opens(), undefined);
    const pick = (await x.call("thread.info", { id: "e" })).compactPick!;
    assert.deepEqual([pick.at, pick.unfit, pick.choices, pick.auto], [100_000, true, [], { at: 25_000, from: 25_000 }]);
    assert.deepEqual(compactMenu(pick, 30_000), [{ size: 25_000, on: false, now: false, off: false }, { at: 100_000, size: 100_000, on: true, now: false, off: false, unfit: true }]);
    await assert.rejects(x.call("thread.compactAt", { id: "e", at: 100_000 }), /isn't a size/);
    assert.equal((await x.call("thread.compactAt", { id: "e", at: null })).compactPick, undefined, "let go of, a model this small has no row");
    assert.equal(x.store.settings.compactAt, undefined);
    await x.call("thread.compactAt", { id: "e", at: null });
  } finally {
    x.done();
  }
});

test("Two picks at once are made one after the other, so Auto's size isn't read off a tool that has the second one already", async () => {
  const x = app();
  try {
    await x.turn("a");
    const s = [...(x.runtime as unknown as { live: Map<string, { session: { context?: () => Promise<unknown> } }> }).live.values()][0].session;
    // What it says of its size takes a moment, and is of the place it has by then.
    s.context = async () => {
      await tick(40);
      const at = x.told.at(-1)?.[1] ?? 400_000;
      return { used: 1, max: at, parts: [], compactAt: at - 33_000 };
    };
    await x.call("thread.compactAt", { id: "a", at: 1_000_000 });
    await Promise.all([x.call("thread.compactAt", { id: "a", at: null }), x.call("thread.compactAt", { id: "a", at: 200_000 })]);
    assert.deepEqual(x.store.settings.compactAt, { "claude:claude-opus-5-6": 200_000 });
    assert.deepEqual((await x.call("thread.info", { id: "a" })).compactPick?.auto, { at: 400_000, from: 367_000 });
    assert.equal(x.store.thread("a").usage.contextWindow, 200_000);
    // One that is refused holds up none after it.
    await assert.rejects(x.call("thread.compactAt", { id: "a", at: 7 }), /isn't a size/);
    await x.call("thread.compactAt", { id: "a", at: null });
    assert.equal(x.store.settings.compactAt, undefined);
  } finally {
    x.done();
  }
});

test("A session that runs on another computer is offered no size here, and counts by none that is picked here", async () => {
  const x = app();
  try {
    await x.turn("a");
    const usage = { ...x.store.thread("a").usage };
    for (const where of [{ remote: { computerId: "c" } }, { lives: { server: "s", name: "box" } }, { guest: { from: "m" } }] as Record<string, unknown>[]) {
      x.store.patchThread("b", { usage, remote: undefined, lives: undefined, guest: undefined, ...where } as never);
      assert.equal(x.runtime.compactPick("b"), undefined, JSON.stringify(where));
      await assert.rejects(x.runtime.setCompactAt("b", 300_000));
      await x.runtime.setCompactAt("a", 300_000);
      assert.deepEqual(x.store.thread("b").usage, usage, JSON.stringify(where));
      await x.runtime.setCompactAt("a", null);
    }
  } finally {
    x.done();
  }
});

test("An API endpoint on an OpenCode 1, or on one kept to ACP, is offered no size, as its own sessions aren't", async () => {
  const x = app();
  try {
    x.store.setSettings({ endpoints: [{ id: "api-or", label: "Router", url: "https://example.com/v1", protocol: "chat", models: ["m"], limits: { m: { context: 1_000_000 } } }] });
    for (const [id, agent] of [["e", "@opencode.api-or:m"], ["oc", "@opencode:p/m"]]) x.store.putThread({ id, projectId: "p", title: "x", agent, status: "idle", access: "edits", turns: 0, usage: { ...emptyUsage(), contextTokens: 5, contextWindow: 1_000_000 }, createdAt: Date.now(), updatedAt: Date.now() });
    const had = x.runtime.providerInfo;
    const on = (version: string) => (x.runtime.providerInfo = [...had, ...["opencode.api-or", "opencode"].map((id) => ({ id, label: id, available: true, adapter: true, login: "", version, models: [], supports: { approvals: true, resume: true, effort: true, plan: true } }) as unknown as ProviderInfo)]);
    on("opencode v2.6.7");
    for (const id of ["e", "oc"]) assert.ok(x.runtime.compactPick(id), id);
    on("1.19.5");
    for (const id of ["e", "oc"]) assert.equal(x.runtime.compactPick(id), undefined, id);
    on("opencode v2.6.7");
    (x.runtime as unknown as { env: NodeJS.ProcessEnv }).env.LINER_OPENCODE_ACP = "1";
    for (const id of ["e", "oc"]) assert.equal(x.runtime.compactPick(id), undefined, id);
  } finally {
    x.done();
  }
});

test("A sidekick, a team's worker, a bot's chat, a side chat and a scan on the model open with its pick, and those that are open are told of another", async () => {
  const x = app();
  try {
    x.store.setSettings({ compactAt: { "claude:claude-opus-5-6": 1_000_000, "codex:gpt-6.3-astra": 500_000 } });
    const model = "@claude:claude-opus-5-6";
    const put = (id: string, more: Record<string, unknown>) => x.store.putThread({ id, projectId: "p", title: "x", agent: model, status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now(), ...more } as never);
    put("pair", { agent: "@codex:gpt-6.3-astra", sidekick: "claude:claude-opus-5-6" });
    put("chat", { bot: "b_1" });
    put("side", { sideOf: "a" });
    put("scan", { access: "read", security: { kind: "scan", scan: "sc_1", sealed: true } });
    const rt = x.runtime as unknown as { session: (t: unknown, agent: string, cwd: string, sidekick?: boolean) => Promise<unknown>; swarm: { host: { openWorkerSession: (a: unknown) => unknown } } };
    const cwd = x.store.project("p").path;
    await rt.session(x.store.thread("pair"), "@codex:gpt-6.3-astra", cwd);
    assert.deepEqual([x.opened.at(-1)?.compactAt, x.opened.at(-1)?.holds], [500_000, { works: 272_000, most: 872_000 }], "the lead, by its own model");
    await rt.session(x.store.thread("pair"), model, cwd, true);
    assert.deepEqual([x.opened.at(-1)?.sidekick, x.opened.at(-1)?.compactAt], [true, 1_000_000]);
    for (const id of ["chat", "side", "scan"]) {
      await rt.session(x.store.thread(id), model, cwd);
      const o = x.opened.at(-1)!;
      assert.deepEqual([o.compactAt, Boolean(o.chat), Boolean(o.side), Boolean(o.scan && o.sealed)], [1_000_000, id === "chat", id === "side", id === "scan"]);
    }
    rt.swarm.host.openWorkerSession({ threadId: "a", member: { name: "w", model: "claude:claude-opus-5-6", mode: "read" }, cwd, soul: "" });
    assert.deepEqual([x.opened.at(-1)?.swarm, x.opened.at(-1)?.compactAt], [true, 1_000_000]);
    // The four of them that are a thread's own session, whatever they are there. The lead on another model hears nothing.
    x.told.length = 0;
    x.store.patchThread("a", { usage: { ...emptyUsage(), contextTokens: 5, contextWindow: 1_000_000, compactAt: 967_000 } });
    await x.runtime.setCompactAt("a", 300_000);
    assert.deepEqual(x.told, Array.from({ length: 4 }, () => ["claude", 300_000]));
  } finally {
    x.done();
  }
});

/* ---------- Claude Code ---------- */

const VAR = "CLAUDE_CODE_AUTO_COMPACT_WINDOW";
const flagEnv = (f: Record<string, unknown> | undefined) => (f?.env ?? {}) as Record<string, string>;

test("Claude Code starts with the size in the variable that ranks above its settings, and with none while the pick is Auto", async () => {
  for (const at of [undefined, 1_000_000]) {
    const { made, restore } = standIn(undefined, async () => {});
    const s = claude.open(opts({ compactAt: at }));
    try {
      const turn = s.turn("go", ear().sink, live());
      await until(() => made[0]?.sent.length === 1, "the message went");
      const settings = made[0].options.settings as Record<string, unknown>;
      assert.equal(flagEnv(settings)[VAR], at === undefined ? undefined : "1000000");
      assert.equal(settings.autoCompactWindow, undefined, "its setting is read once as it starts, so Auto could never be gone back to");
      made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
      await turn;
    } finally {
      await s.close();
      restore();
    }
  }
});

test("An open Claude Code takes another size as it runs, and back on Auto it has the person's own again", async () => {
  const cfg = mkdtempSync(join(tmpdir(), "lc-at-cfg-"));
  writeFileSync(join(cfg, "settings.json"), JSON.stringify({ env: { [VAR]: "250000" } }));
  for (const [env, own] of [[{ PATH: "" }, ""], [{ PATH: "", [VAR]: "350000" }, "350000"], [{ PATH: "", [VAR]: "350000", CLAUDE_CONFIG_DIR: cfg }, "250000"]] as [Record<string, string>, string][]) {
    const { made, restore } = standIn(undefined, async () => {});
    const s = claude.open(opts({ env: { CLAUDE_CONFIG_DIR: mkdtempSync(join(tmpdir(), "lc-at-none-")), ...env } }));
    try {
      const turn = s.turn("go", ear().sink, live());
      await until(() => made[0]?.sent.length === 1, "the message went");
      // Mid-turn: a turn that runs for hours is where it matters.
      assert.equal(await s.compactsAt!(300_000), true);
      assert.equal(flagEnv(made[0].flags.at(-1))[VAR], "300000");
      const shell = flagEnv(made[0].options.settings as Record<string, unknown>).CLAUDE_CODE_SHELL;
      assert.equal(flagEnv(made[0].flags.at(-1)).CLAUDE_CODE_SHELL, shell, "what was given with it before stays");
      assert.equal(await s.update!({ model: "claude-opus-5-5", effort: "medium", access: "edits", compactAt: undefined }), true);
      assert.equal(flagEnv(made[0].flags.at(-1))[VAR], own);
      made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
      await turn;
    } finally {
      await s.close();
      restore();
    }
  }
});

test("A size Claude Code refused, or didn't take in time, is asked for again as its next turn begins", async () => {
  let refuses = false;
  const { made, restore } = standIn(undefined, async () => {
    if (refuses) throw new Error("no");
  });
  const s = claude.open(opts({ env: { PATH: "", CLAUDE_CONFIG_DIR: mkdtempSync(join(tmpdir(), "lc-at-none-")) } }));
  try {
    const turn = s.turn("go", ear().sink, live());
    await until(() => made[0]?.sent.length === 1, "the message went");
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await turn;
    refuses = true;
    assert.equal(await s.compactsAt!(300_000), false);
    refuses = false;
    const n = made[0].flags.length;
    assert.equal(await s.update!({ model: "claude-opus-5-5", effort: "medium", access: "edits", compactAt: 300_000 }), true);
    assert.equal(flagEnv(made[0].flags.slice(n).at(-1))[VAR], "300000");
  } finally {
    await s.close();
    restore();
  }
});

test("A compaction that a Stop cuts short ends on its own turn's line, and the next turn says nothing of it", async () => {
  const { made, restore } = standIn();
  const s = claude.open(opts());
  try {
    const e = ear();
    const stop = new AbortController();
    const turn = s.turn("go", e.sink, stop.signal);
    await until(() => made[0]?.sent.length === 1, "the message went");
    made[0].emit({ type: "system", subtype: "status", status: "compacting", uuid: "x", session_id: "s" });
    await tick();
    stop.abort();
    made[0].emit(result({ subtype: "error_during_execution", user_message_uuids: [made[0].sent[0].uuid] }));
    await turn;
    assert.deepEqual(e.notices.filter((n) => n.compact).map((n) => n.compact), [{ state: "working", by: "auto" }, { state: "failed", by: "auto", why: "it was stopped" }]);
    const next = ear();
    const two = s.turn("again", next.sink, live());
    await until(() => made[0].sent.length === 2, "the second went");
    made[0].emit(result({ user_message_uuids: [made[0].sent[1].uuid] }));
    await two;
    assert.deepEqual(next.notices.filter((n) => n.compact), []);
  } finally {
    await s.close();
    restore();
  }
});

test("Claude Code's turn says where it compacts and all its model holds, and its compactions say who asked, the sizes and why one failed", async () => {
  const { made, restore } = standIn();
  const query = sdk.query;
  sdk.query = ((a: never) => Object.assign(query(a), { getContextUsage: async () => ({ maxTokens: 400_000, autoCompactThreshold: 367_000, isAutoCompactEnabled: true }) })) as typeof sdk.query;
  const s = claude.open(opts());
  try {
    const e = ear();
    const turn = s.turn("go", e.sink, live());
    await until(() => made[0]?.sent.length === 1, "the message went");
    const say = async (m: Record<string, unknown>) => (made[0].emit({ uuid: "x", session_id: "s", ...m }), tick());
    await say({ type: "assistant", parent_tool_use_id: null, message: { id: "m", model: "claude-opus-5-5", role: "assistant", content: [{ type: "text", text: "Hi" }], usage: zero } });
    await say({ type: "system", subtype: "status", status: "compacting" });
    await say({ type: "system", subtype: "status", status: null, compact_result: "failed", compact_error: "overloaded" });
    await say({ type: "system", subtype: "status", status: "compacting" });
    await say({ type: "system", subtype: "status", status: null, compact_result: "success" });
    await say({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "auto", pre_tokens: 405_000, post_tokens: 2_700 } });
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid], modelUsage: { "claude-opus-5-5": { inputTokens: 5, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, webSearchRequests: 0, costUSD: 0, contextWindow: 1_000_000, maxOutputTokens: 1 } } }));
    await turn;
    const u = e.used.at(-1)!;
    assert.deepEqual([u.contextWindow, u.compactAt, u.modelWindow], [400_000, 367_000, 1_000_000]);
    assert.deepEqual(e.notices.map((n) => n.compact), [
      { state: "working", by: "auto" },
      { state: "failed", by: "auto", why: "overloaded" },
      { state: "working", by: "auto" },
      { state: "done", by: "auto", before: 405_000, after: 2_700 },
    ]);
    assert.deepEqual([e.notices[0].key === e.notices[1].key, e.notices[2].key === e.notices[3].key, e.notices[1].key === e.notices[2].key], [true, true, false], "one line a compaction");
    const asked = ear();
    const by = s.turn("/compact", asked.sink, live());
    await until(() => made[0].sent.length === 2, "the /compact went");
    await say({ type: "system", subtype: "status", status: "compacting" });
    await say({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "manual", pre_tokens: 40_000 } });
    made[0].emit(result({ user_message_uuids: [made[0].sent[1].uuid] }));
    await by;
    assert.deepEqual(asked.notices.map((n) => n.compact), [{ state: "working", by: "person" }, { state: "done", by: "person", before: 40_000 }]);
  } finally {
    await s.close();
    restore();
  }
});

/* ---------- Codex ---------- */

/** The environment of a Codex whose config.toml says `toml`. */
const codexHome = (toml = "") => {
  const dir = mkdtempSync(join(tmpdir(), "lc-at-cx-"));
  writeFileSync(join(dir, "config.toml"), toml);
  return { CODEX_HOME: dir };
};

test("Codex is told where to compact and the window that is for, all its model holds only for a place past nine tenths of its own", () => {
  const holds = { works: 272_000, most: 872_000 };
  assert.deepEqual(codexCompact({ holds }), {}, "on Auto the person's own config.toml stands");
  assert.deepEqual(codexCompact({ compactAt: 200_000, holds }), { model_context_window: 272_000, model_auto_compact_token_limit: 200_000 }, "a smaller window in the person's config.toml would compact before it");
  assert.deepEqual(codexCompact({ compactAt: 500_000, holds }), { model_context_window: 872_000, model_auto_compact_token_limit: 500_000 });
  assert.deepEqual(codexCompact({ compactAt: 872_000, holds }), { model_context_window: 872_000, model_auto_compact_token_limit: 784_800 });
});

test("Codex writes its summary beside the turn, starting just short of the limit whatever that is, unless the person's config says of it or it is too old", () => {
  const holds = { works: 272_000, most: 872_000 };
  const beside = (toml = "", given: Record<string, unknown> = {}, h: typeof holds | undefined = holds, version: string | undefined = "0.180.0") => codexBeside(h, given, version, codexOwn(codexHome(toml), tmpdir(), true));
  const share = (x: Record<string, unknown>) => (x["features.async_compaction"] as { model_async_compact_threshold_percent: number } | undefined)?.model_async_compact_threshold_percent;
  assert.deepEqual(beside(), { "features.async_compaction": { enabled: true, model_async_compact_threshold_percent: 85 }, suppress_unstable_features_warning: true });
  // Never at or above the limit that would stop the turn, or it would never run.
  for (const at of [200_000, 300_000, 500_000, 872_000]) {
    const given = codexCompact({ compactAt: at, holds });
    const start = (share(beside("", given))! / 100) * (given.model_context_window as number);
    const limit = given.model_auto_compact_token_limit as number;
    assert.ok(start < limit && start > limit * 0.88, `${at}: starts at ${start} of ${limit}`);
  }
  assert.equal(share(beside("model_auto_compact_token_limit = 136_000\n")), 47, "a limit of the person's own");
  assert.deepEqual(codexBeside(undefined, {}, "0.180.0", codexOwn(codexHome("model_auto_compact_token_limit = 136000\n"), tmpdir(), true)), {}, "a share of a window nobody knows");
  assert.deepEqual(beside("[features]\nasync_compaction = false\n"), {}, "the person switched it off");
  assert.equal(share(beside("# async_compaction = false\n")), 85, "a line they commented out says nothing");
  for (const old of ["", "0.163.0", "0.99.1"]) assert.deepEqual(beside("", {}, holds, old), {});
});

/** A Codex app server that says its version, logs what it is asked, and runs `turn` (lines of the script, with `say(method, params)`) for each turn. */
function codexThat(turn: string, version = "0.180.0", left: unknown[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "lc-at-codex-"));
  const file = join(dir, "codex");
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  writeFileSync(file, `#!/usr/bin/env node
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
let buf = "", turns = 0;
process.stdin.on("end", () => process.exit(0));
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    fs.appendFileSync(${JSON.stringify(log)}, line + "\\n");
    if (m.id === undefined || !m.method) continue;
    if (m.method === "initialize") send({ id: m.id, result: { userAgent: "liner-code/${version} (Mac OS 27.3.0; arm64)" } });
    else if (m.method === "thread/start" || m.method === "thread/resume") send({ id: m.id, result: { thread: { id: "t-1" } } });
    else if (m.method === "thread/backgroundTerminals/list") send({ id: m.id, result: { data: ${JSON.stringify(left)} } });
    else if (m.method === "turn/start") {
      const id = "turn-" + ++turns;
      const at = { threadId: "t-1", turnId: id };
      const say = (method, params) => send({ method, params: { ...at, ...params } });
      const size = (n, window = 258400) => say("thread/tokenUsage/updated", { tokenUsage: { total: { inputTokens: n }, last: { inputTokens: n, totalTokens: n }, modelContextWindow: window } });
      send({ id: m.id, result: { turn: { id } } });
      setTimeout(() => { let status = "completed", error = null; ${turn}
        say("turn/completed", { turn: { id, status, error } }); }, 10);
    } else send({ id: m.id, result: {} });
  }
});
`, { mode: 0o755 });
  const open = (o: Partial<OpenOptions> = {}) => new CodexServerSession({ home: dir, cwd: mkdtempSync(join(tmpdir(), "lc-at-cwd-")), model: "gpt-6.3-astra", effort: "", access: "edits", soul: "", guard: true, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: dir, CODEX_HOME: dir, LINER_BIN_CODEX: file }, holds: { works: 272_000, most: 872_000 }, ...o } as OpenOptions);
  const asked = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { method: string; params?: { config?: Record<string, unknown> } });
  return { open, asked, config: () => asked().findLast((m) => m.method === "thread/start" || m.method === "thread/resume")?.params?.config ?? {} };
}

test("A Codex thread opens with the place picked and its summary written beside the turn, and another place opens it again", async () => {
  const c = codexThat("");
  const s = c.open({ compactAt: 500_000 });
  try {
    await s.turn("go", ear().sink, live());
    assert.deepEqual([c.config().model_context_window, c.config().model_auto_compact_token_limit, c.config().suppress_unstable_features_warning], [872_000, 500_000, true]);
    assert.ok(c.config()["features.async_compaction"]);
    const same = { model: "gpt-6.3-astra", effort: "" as const, access: "edits" as const, holds: { works: 272_000, most: 872_000 } };
    assert.equal(await s.update({ ...same, compactAt: 500_000 }), true);
    assert.equal(await s.update({ ...same, compactAt: 300_000 }), false, "its thread keeps what it was opened with, so it opens again");
  } finally {
    await s.close();
  }
  const old = codexThat("", "0.150.0");
  const t = old.open();
  try {
    await t.turn("go", ear().sink, live());
    assert.ok(!("features.async_compaction" in old.config()) && !("model_auto_compact_token_limit" in old.config()));
  } finally {
    await t.close();
  }
});

test("Codex's compactions say who asked and the sizes, one that never finished says it failed, and its turn says where it compacts", async () => {
  const c = codexThat(`
    if (turns === 1) { size(245020); say("item/started", { item: { type: "contextCompaction", id: "c1" } }); size(12531); say("item/completed", { item: { type: "contextCompaction", id: "c1" } }); }
    if (turns === 2) { size(250000); say("item/started", { item: { type: "contextCompaction", id: "c2" } }); status = "failed"; error = { message: "The service is down" }; }`);
  const s = c.open();
  try {
    const e = ear();
    await s.turn("go", e.sink, live());
    assert.deepEqual(e.notices.filter((n) => n.compact).map((n) => [n.key, n.compact]), [["codex-compact-c1", { state: "working", by: "auto" }], ["codex-compact-c1", { state: "done", by: "auto", before: 245_020, after: 12_531 }]]);
    const u = e.used.at(-1)!;
    assert.deepEqual([u.contextWindow, u.compactAt, u.modelWindow], [258_400, 244_800, 872_000]);
    const f = ear();
    await s.turn("go", f.sink, live());
    assert.deepEqual(f.notices.filter((n) => n.compact).at(-1), { text: "Compacting didn't work: The service is down", key: "codex-compact-c2", compact: { state: "failed", by: "auto", why: "The service is down" } });
  } finally {
    await s.close();
  }
  const picked = c.open({ compactAt: 300_000 });
  try {
    const e = ear();
    await picked.turn("go", e.sink, live());
    const u = e.used.at(-1)!;
    assert.deepEqual([u.contextWindow, u.compactAt, u.modelWindow], [300_000, 300_000, 872_000]);
  } finally {
    await picked.close();
  }
});

test("A Stop while Codex compacts ends that line, and the turn after it, whose compaction went well, doesn't say it failed", async () => {
  const c = codexThat(`
    if (turns === 1) { size(245020); say("item/started", { item: { type: "contextCompaction", id: "c1" } }); return; }
    say("item/started", { item: { type: "contextCompaction", id: "c2" } }); say("item/completed", { item: { type: "contextCompaction", id: "c2" } });`);
  const s = c.open();
  try {
    const e = ear();
    const stop = new AbortController();
    const turn = s.turn("go", e.sink, stop.signal);
    await until(() => e.notices.some((n) => n.compact), "the compaction began");
    stop.abort();
    await turn;
    assert.deepEqual(e.notices.filter((n) => n.compact).at(-1)?.compact, { state: "failed", by: "auto", why: "it was stopped" });
    const f = ear();
    await s.turn("go", f.sink, live());
    assert.deepEqual(f.notices.filter((n) => n.compact).map((n) => [n.key, n.compact?.state]), [["codex-compact-c2", "working"], ["codex-compact-c2", "done"]]);
  } finally {
    await s.close();
  }
});

test("On Auto a limit in the project's own Codex settings counts where Codex reads them, the nearest to the folder first, and never while they are held", async () => {
  const top = mkdtempSync(join(tmpdir(), "lc-at-proj-"));
  const cwd = join(top, "app");
  for (const [dir, toml] of [[top, "model_auto_compact_token_limit = 180000\nmodel_context_window = 250000\n"], [cwd, "model_auto_compact_token_limit = 150_000\n[profiles.x]\nmodel_auto_compact_token_limit = 9\n"]]) {
    mkdirSync(join(dir, ".codex"), { recursive: true });
    writeFileSync(join(dir, ".codex", "config.toml"), toml);
  }
  mkdirSync(join(top, ".git"));
  const env = codexHome("model_auto_compact_token_limit = 200000\n");
  assert.deepEqual(codexOwn(env, cwd, false), { limit: 150_000, window: 250_000, beside: false });
  assert.deepEqual(codexOwn(env, cwd, true), { limit: 200_000, window: undefined, beside: false }, "held, Codex is told the folder is untrusted and reads none of it");
  assert.deepEqual(codexOwn(codexHome(`model_auto_compact_token_limit = 200000\n[projects.${JSON.stringify(top)}]\ntrust_level = "untrusted"\n`), cwd, false).limit, 200_000, "the person's own config calls it untrusted");
  const c = codexThat("size(100000);");
  // At Full nothing of the project's is held.
  for (const [access, at] of [["full", 150_000], ["edits", 244_800]] as const) {
    const s = c.open({ cwd, access });
    try {
      const e = ear();
      await s.turn("go", e.sink, live());
      assert.equal(e.used.findLast((u) => u.contextWindow)?.compactAt, at, access);
      const beside = c.config()["features.async_compaction"] as { model_async_compact_threshold_percent: number };
      assert.equal(beside.model_async_compact_threshold_percent, access === "full" ? 56 : 85, "the summary beside the turn starts short of that limit");
    } finally {
      await s.close();
    }
  }
});

test("A place Codex can't take yet, as opening again would end what it left running, waits and says so", async () => {
  const c = codexThat("", "0.180.0", [{ id: "dev server" }]);
  const s = c.open();
  try {
    await s.turn("go", ear().sink, live());
    assert.equal(s.compactWaits(), false);
    const same = { model: "gpt-6.3-astra", effort: "" as const, access: "edits" as const, holds: { works: 272_000, most: 872_000 } };
    assert.equal(await s.update({ ...same, compactAt: 300_000 }), true);
    assert.deepEqual([s.compactWaits(), s.owes()], [true, true]);
  } finally {
    await s.close();
  }
});

test("How much a model holds is read from Codex's catalogue and OpenCode's list, and never made up", () => {
  assert.deepEqual(codexListed({ slug: "a", context_window: 272000, max_context_window: 872000 } as never).holds, { works: 272_000, most: 872_000 });
  assert.deepEqual(codexListed({ slug: "a", context_window: 272000 } as never).holds, { works: 272_000, most: 272_000 });
  assert.equal(codexListed({ slug: "a" } as never).holds, undefined);
  const list = opencodeModelList(JSON.stringify({ data: [{ id: "m", providerID: "p", limit: { context: 400000, input: 272000, output: 1 } }, { id: "n", providerID: "p", limit: { context: 200000 } }, { id: "o", providerID: "p" }] }))!;
  assert.deepEqual(list.map((m) => m.holds), [{ works: 272_000, most: 272_000 }, { works: 200_000, most: 200_000 }, undefined]);
});

/* ---------- OpenCode, and every API endpoint ---------- */

test("OpenCode's server is given what to keep free of the window over all else it was handed, and compacts by itself then", () => {
  const env = { OPENCODE_CONFIG_CONTENT: JSON.stringify({ model: "liner_x/m", compaction: { buffer: "15%", keep: { tokens: 9 } } }) };
  assert.equal(keepsFree(env, undefined), env);
  assert.deepEqual(JSON.parse(keepsFree(env, 700_000).OPENCODE_CONFIG_CONTENT!), { model: "liner_x/m", compaction: { buffer: 700_000, keep: { tokens: 9 }, auto: true } });
  assert.deepEqual(JSON.parse(keepsFree({}, 32_000).OPENCODE_CONFIG_CONTENT!), { compaction: { auto: true, buffer: 32_000 } });
});

/** A session on a stand-in for OpenCode's server, whose settings say `rules` of compacting and whose model holds a million; `free`: what each server it went on keeps free. */
async function onOpenCode(extra: Partial<OpenOptions>, rules: Record<string, unknown>[] = []) {
  const mock = await mockOpenCode();
  mock.hooks.any = (r, res) => {
    if (r.path === "/api/model") return mock.json(res, 200, { data: [["m", 1_000_000], ["n", 900_000]].map(([id, context]) => ({ id, providerID: "fake", limit: { context, output: 32_000 } })) }), true;
    if (r.path === "/api/config") return mock.json(res, 200, rules.map((compaction) => ({ type: "document", info: { compaction } }))), true;
    const resumed = r.method === "GET" && /^\/api\/session\/([^/]+)$/.exec(r.path)?.[1];
    if (resumed) return mock.json(res, 200, { data: { id: resumed, permissions: [] } }), true;
  };
  const free: (number | undefined)[] = [];
  const daemons: OpenCodeDaemon[] = [];
  const o = { cwd: mkdtempSync(join(tmpdir(), "lc-at-oc-")), model: "fake/m", effort: "default", access: "edits", soul: "", guard: true, env: { ...process.env } } as OpenOptions;
  const s = new OpenCodeServerSession({ ...o, ...extra }, async (_held, _print, n) => {
    free.push(n);
    const d = await OpenCodeDaemon.connect(mock.url, mock.password);
    daemons.push(d);
    return d;
  });
  s.reconcileMs = 0;
  const step = (sessionID: string, input: number, id = "m") => {
    mock.emit("session.step.started", { sessionID, agent: "build", model: { id, providerID: "fake" }, assistantMessageID: "m1" });
    mock.emit("session.step.ended", { sessionID, assistantMessageID: "m1", finish: "stop", tokens: { input, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, cost: 0 });
  };
  const done = async () => {
    await s.close();
    for (const d of daemons) await d.shutdown();
    await mock.close();
  };
  return { mock, s, o, free, step, done };
}

test("An OpenCode session goes on a server that compacts where it was picked, and moves to another as its next turn begins once that changes", async () => {
  const holds = { works: 1_000_000, most: 1_000_000 };
  const x = await onOpenCode({ compactAt: 300_000, holds });
  try {
    await x.s.turn("hi", ear().sink, live());
    assert.deepEqual(x.free, [700_000]);
    await x.s.turn("again", ear().sink, live());
    assert.deepEqual(x.free, [700_000], "it stays where it is");
    const same = { model: x.o.model, effort: x.o.effort, access: x.o.access, holds };
    assert.equal(await x.s.update({ ...same, compactAt: 1_000_000 }), true);
    await x.s.turn("again", ear().sink, live());
    assert.equal(await x.s.update({ ...same, compactAt: undefined }), true);
    await x.s.turn("again", ear().sink, live());
    assert.deepEqual(x.free, [700_000, 32_000, undefined]);
    assert.equal(x.mock.requests.filter((r) => r.method === "POST" && r.path === "/api/session").length, 1, "the conversation goes along: no new one is begun");
  } finally {
    await x.done();
  }
});

test("An OpenCode turn says where it compacts by its settings or the pick, and its compactions say who asked and what the context held", async () => {
  // Of the settings the last word on each stands: the person's own keep half free.
  for (const [extra, rules, sizes] of [
    [{}, [], [1_000_000, 850_000, undefined]],
    [{}, [{ buffer: 100_000 }, { buffer: "50%" }], [1_000_000, 500_000, undefined]],
    [{}, [{ auto: false }], [1_000_000, undefined, undefined]],
    [{ compactAt: 300_000, holds: { works: 1_000_000, most: 1_000_000 } }, [{ auto: false }], [300_000, 300_000, 1_000_000]],
  ] as [Partial<OpenOptions>, Record<string, unknown>[], (number | undefined)[]][]) {
    const x = await onOpenCode(extra, rules);
    try {
      const e = ear();
      x.mock.hooks.prompt = (sid, _b, res) => {
        x.mock.json(res, 200, { data: { id: "msg_p" } });
        setTimeout(async () => {
          x.mock.emit("session.execution.started", { sessionID: sid });
          x.step(sid, 305_000);
          await until(() => e.used.some((u) => u.contextWindow !== undefined), "the size");
          x.mock.emit("session.compaction.started", { sessionID: sid, reason: "auto" });
          // Written beside the work, it read less than the context holds by now.
          x.mock.emit("session.compaction.ended", { sessionID: sid, reason: "auto", tokens: { input: 275_000, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } });
          x.mock.emit("session.compaction.started", { sessionID: sid, reason: "manual" });
          x.mock.emit("session.compaction.failed", { sessionID: sid, error: { message: "no room" } });
          x.mock.emit("session.execution.succeeded", { sessionID: sid });
        }, 10);
        return true;
      };
      await x.s.turn("hi", e.sink, live());
      const u = e.used.find((v) => v.contextWindow !== undefined)!;
      assert.deepEqual([u.contextWindow, u.compactAt, u.modelWindow], sizes, JSON.stringify(rules));
      assert.deepEqual(e.notices.filter((n) => n.compact).map((n) => n.compact), [{ state: "working", by: "auto" }, { state: "done", by: "auto", before: 305_000 }, { state: "working", by: "person" }, { state: "failed", by: "person", why: "no room" }]);
    } finally {
      await x.done();
    }
  }
});

test("Where OpenCode says how much a model holds only at its first step, a pick is taken at the turn after it, and one that doesn't fit never is", async () => {
  for (const [compactAt, then] of [[300_000, 700_000], [100_000, undefined]] as const) {
    const x = await onOpenCode({ compactAt });
    try {
      x.mock.hooks.prompt = (sid, _b, res) => {
        x.mock.json(res, 200, { data: { id: "msg_p" } });
        setTimeout(async () => {
          x.mock.emit("session.execution.started", { sessionID: sid });
          x.step(sid, 5_000);
          await until(() => x.mock.requests.some((r) => r.path === "/api/model"), "its size was asked");
          await tick(30);
          x.mock.emit("session.execution.succeeded", { sessionID: sid });
        }, 10);
        return true;
      };
      await x.s.turn("hi", ear().sink, live());
      await x.s.turn("again", ear().sink, live());
      assert.deepEqual(x.free, then ? [undefined, then] : [undefined]);
    } finally {
      await x.done();
    }
  }
});

test("Two models whose picks keep as much free share a server, and each is said by its own place", async () => {
  const x = await onOpenCode({ compactAt: 300_000, holds: { works: 1_000_000, most: 1_000_000 } });
  try {
    await x.s.turn("hi", ear().sink, live());
    await x.s.update({ model: "fake/n", effort: x.o.effort, access: x.o.access, holds: { works: 900_000, most: 900_000 }, compactAt: 200_000 });
    const e = ear();
    x.mock.hooks.prompt = (sid, _b, res) => {
      x.mock.json(res, 200, { data: { id: "msg_p" } });
      setTimeout(async () => {
        x.mock.emit("session.execution.started", { sessionID: sid });
        x.step(sid, 5_000, "n");
        await until(() => e.used.some((u) => u.contextWindow !== undefined), "the size");
        x.mock.emit("session.execution.succeeded", { sessionID: sid });
      }, 10);
      return true;
    };
    await x.s.turn("again", e.sink, live());
    assert.deepEqual(x.free, [700_000]);
    const u = e.used.find((v) => v.contextWindow !== undefined)!;
    assert.deepEqual([u.contextWindow, u.compactAt, u.modelWindow], [200_000, 200_000, 900_000]);
  } finally {
    await x.done();
  }
});

test("After the level went down from Full a pick is taken all the same, and so is Auto again", async () => {
  const holds = { works: 1_000_000, most: 1_000_000 };
  const x = await onOpenCode({ access: "full", holds });
  try {
    await x.s.turn("hi", ear().sink, live());
    const same = { model: x.o.model, effort: x.o.effort, access: "ask" as const, holds };
    // Nothing of the project's to hold back here, so its server stays the one it was.
    await x.s.update({ ...same, compactAt: undefined });
    await x.s.turn("again", ear().sink, live());
    assert.deepEqual(x.free, [undefined]);
    await x.s.update({ ...same, compactAt: 300_000 });
    await x.s.turn("again", ear().sink, live());
    await x.s.update({ ...same, compactAt: undefined });
    await x.s.turn("again", ear().sink, live());
    assert.deepEqual(x.free, [undefined, 700_000, undefined]);
  } finally {
    await x.done();
  }
});

test("A pick waits while OpenCode runs a command or a subagent of the session's in the background, says so, and is taken at the first turn it can be", async () => {
  const holds = { works: 1_000_000, most: 1_000_000 };
  const x = await onOpenCode({ holds });
  const other = x.mock.hooks.any!;
  let jobs: unknown[] = [{ kind: "shell", id: "job_1", sessionID: "ses_1", status: "running", shellID: "sh_1", command: "npm run dev" }];
  x.mock.hooks.any = (r, res) => (r.path === "/api/experimental/job" ? (x.mock.json(res, 200, { data: jobs }), true) : other(r, res));
  try {
    await x.s.turn("hi", ear().sink, live());
    assert.equal(x.s.compactWaits(), false);
    await x.s.update({ model: x.o.model, effort: x.o.effort, access: x.o.access, holds, compactAt: 300_000 });
    const e = ear();
    await x.s.turn("again", e.sink, live());
    assert.deepEqual([x.free, x.s.compactWaits()], [[undefined], true], "moving would end the command with its server");
    jobs = [];
    await x.s.turn("again", ear().sink, live());
    assert.deepEqual([x.free, x.s.compactWaits()], [[undefined, 700_000], false]);
  } finally {
    await x.done();
  }
});

/** A server program whose list of what runs is the file `jobs`, and which writes down what it is asked. */
function serveThat() {
  const dir = mkdtempSync(join(tmpdir(), "lc-at-serve-"));
  const [bin, jobs, log] = ["opencode", "jobs.json", "log"].map((n) => join(dir, n));
  writeFileSync(jobs, "[]");
  writeFileSync(log, "");
  writeFileSync(bin, `#!${process.execPath}
const http = require("node:http"), fs = require("node:fs");
const send = (res, v) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
let stream;
const s = http.createServer((req, res) => {
  const path = req.url.split("?")[0];
  fs.appendFileSync(${JSON.stringify(log)}, req.method + " " + req.url + "\\n");
  if (path === "/api/info") return send(res, { version: "2.6.7" });
  if (path === "/api/event") { res.writeHead(200, { "content-type": "text/event-stream" }); res.write('data: {"type":"server.connected","data":{}}\\n\\n'); stream = res; return; }
  if (path === "/say") { stream.write("data: " + decodeURIComponent(req.url.split("?")[1]) + "\\n\\n"); return send(res, {}); }
  if (path === "/api/experimental/job") return send(res, { data: JSON.parse(fs.readFileSync(${JSON.stringify(jobs)}, "utf8")) });
  res.writeHead(204); res.end();
});
s.listen(0, "127.0.0.1", () => console.log("opencode server listening on http://127.0.0.1:" + s.address().port));
`, { mode: 0o755 });
  return { bin, jobs: (x: unknown[]) => writeFileSync(jobs, JSON.stringify(x)), asked: () => readFileSync(log, "utf8").split("\n").filter(Boolean) };
}

test("A server a session moved off stays up while something of that session's still runs there, whose end it isn't woken for, and goes once it has ended or the session is closed", { skip: process.platform === "win32" }, async () => {
  setDaemonIdleMs(120);
  try {
    for (const how of ["ended", "closed"]) {
      const f = serveThat();
      const d = await OpenCodeDaemon.spawn(f.bin, { ...process.env });
      try {
        await d.waitSse();
        f.jobs([{ id: "job_1", kind: "shell" }]);
        d.register("ses_1", {} as OpenCodeServerSession);
        d.movedOff("ses_1", "th_1");
        await tick(600);
        assert.equal(d.alive, true, "its command would have ended with it");
        // Its end would start a turn here, with nobody to see it or answer it.
        await d.request("GET", `/say?${encodeURIComponent(JSON.stringify({ type: "session.execution.started", data: { sessionID: "ses_1" } }))}`);
        await until(() => f.asked().some((l) => l === "POST /api/session/ses_1/interrupt"), "the turn it began was stopped");
        if (how === "ended") f.jobs([]);
        else d.forget("ses_1");
        await until(() => !d.alive, "the server went");
      } finally {
        await d.shutdown();
      }
    }
  } finally {
    setDaemonIdleMs(60_000);
  }
});

test("What a command of a session sent off by itself counts as running on its server, and another session's doesn't", { skip: process.platform === "win32" }, async () => {
  const f = serveThat();
  const d = await OpenCodeDaemon.spawn(f.bin, { ...process.env });
  const kid = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { env: { [RUN_ENV]: d.runValue!, [THREAD_ENV]: "th_1" }, stdio: "ignore" });
  try {
    await until(() => kid.pid !== undefined, "it runs");
    await tick(200);
    assert.deepEqual([await d.runsOf("ses_1", "th_1"), await d.runsOf("ses_2", "th_2")], [true, false]);
  } finally {
    kid.kill("SIGKILL");
    await d.shutdown();
  }
});

test("An API endpoint's model is offered sizes by what the endpoint is declared to hold, and none for a small one", async () => {
  const x = app();
  try {
    const e = { id: "api-or", label: "Router", url: "https://example.com/v1", protocol: "chat" as const, models: ["big", "small"], limits: { big: { context: 1_000_000 }, small: { context: 48_000 } } };
    x.store.setSettings({ endpoints: [e] });
    assert.equal(endpointLimit(e, "big").context, 1_000_000);
    for (const [id, model] of [["big", "big"], ["small", "small"]]) x.store.putThread({ id, projectId: "p", title: "x", agent: `@opencode.api-or:${model}`, status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
    const provider = x.runtime.resolve(x.store.thread("big")).provider;
    assert.equal(provider, "opencode.api-or");
    const pick = x.runtime.compactPick("big");
    assert.deepEqual([pick?.auto, pick?.choices[0], pick?.choices[1]], [{ at: 850_000, from: 850_000 }, { at: 1_000_000, from: 968_000 }, { at: 500_000, from: 500_000 }]);
    assert.equal(x.runtime.compactPick("small"), undefined);
  } finally {
    x.done();
  }
});

/* ---------- Antigravity ---------- */

test("Antigravity is told where to compact in its own variable as it starts, its meter counts by it, and another place starts it again", async () => {
  const agent = acp.fakeAgent({ prompt: `up({ sessionUpdate: "usage_update", used: 90000, size: 1048576 })` });
  const dir = mkdtempSync(join(tmpdir(), "lc-at-agy-"));
  const bin = join(dir, "agy");
  const seen = join(dir, "seen");
  writeFileSync(bin, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "${AGY_COMPACT_FROM}"; exit 0; fi\nprintf '%s\\n' "[$AGY_CLI_AUTO_COMPACT_OVERRIDE]" >> "${seen}"\nexec "${agent.file}" "$@"\n`, { mode: 0o755 });
  const { AGY_CLI_AUTO_COMPACT_OVERRIDE: _own, ...env } = process.env;
  for (const at of [300_000, undefined]) {
    const s = agent.open({ access: "full", env, ...(at ? { compactAt: at } : {}) }, { ...ANTIGRAVITY, cmd: [bin, "acp"], ownFrom: undefined }, "antigravity");
    const r = acp.recorder();
    try {
      await s.turn("go", r.sink, acp.live());
      const u = r.usages.findLast((x) => x.contextWindow)!;
      assert.deepEqual([u.contextWindow, u.compactAt, u.modelWindow], at ? [300_000, 300_000, 1_048_576] : [1_048_576, undefined, undefined]);
      const same = { model: "default", effort: "medium" as const, access: "full" as const };
      assert.equal(await s.update!({ ...same, compactAt: at }), true);
      assert.equal(await s.update!({ ...same, compactAt: 500_000 }), false);
    } finally {
      await s.close();
    }
  }
  assert.deepEqual(readFileSync(seen, "utf8").trim().split("\n"), ["[300000]", "[]"]);
});
