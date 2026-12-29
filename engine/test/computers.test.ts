/*
  Other computers that report here (computers.ts): pairing with a one-time code, a key on every call, pushes mirrored into
  the store once each, the inbox's long-poll, config with only the chosen endpoints' keys, forgetting, and a mirror that
  never runs anything on this Mac (api.ts, runtime.ts). Over the real Liner MCP listener on 127.0.0.1 and a temp home.
  Run with `node --test engine/test/computers.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { EngineEvent, Item, Thread } from "../../contracts/src/index.ts";
import { COMPUTERS_PATH, PUSH_MAX_BYTES, PUSH_MAX_EVENTS, emptyUsage, type ComputerConfig, type InboxCommand, type PushRequest } from "../../contracts/src/index.ts";
import { Computers, PAIR_RATE, mirrorId, packageFile, type Door } from "../src/computers.ts";
import { VERSION } from "../src/version.ts";
import { McpApps, McpGate } from "../src/mcp-apps.ts";
import { McpOAuth } from "../src/mcp-oauth.ts";
import { startMcpHttp } from "../src/mcp-http.ts";
import { MIRROR, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";

const temp = () => realpathSync(mkdtempSync(join(tmpdir(), "lc-computers-")));
const FACTS = { platform: "linux", arch: "x64", os: "Debian GNU/Linux 13 (trixie)", cores: 8, memoryTotal: 8e9, memoryFree: 4.3e9, node: "24.22.0", git: "2.47.0", version: "0.3.6", runners: ["opencode"], maxAgents: 3 };

async function rig(o: { door?: Partial<Door>; withDoor?: boolean; now?: () => number; home?: string; caps?: { bytes?: number; threads?: number }; env?: NodeJS.ProcessEnv; pack?: string } = {}) {
  const home = o.home ?? temp();
  const store = new Store(home);
  const keys = new Map<string, string>();
  const door: Door = { on: true, port: 7318, ...o.door };
  const computers = new Computers({ store, key: (n) => keys.get(n), door: () => door, inboxWaitMs: 300, now: o.now, caps: o.caps, env: o.env ?? { HOME: home }, pack: o.pack ?? null });
  const apps = new McpApps(home);
  const gate = new McpGate({ apps, runner: {} as never, defaultAccess: () => "auto", stdioLevel: () => "trusted", log: () => {} });
  const l = await startMcpHttp({ port: 0, apps, gate, oauth: new McpOAuth(apps), publicHost: () => null, ...(o.withDoor === false ? {} : { door: (req, res, rest, url) => computers.serve(req, res, rest, url) }) });
  const at = (path: string) => `http://127.0.0.1:${l.port}${COMPUTERS_PATH}${path}`;
  const call = async (path: string, init: { method?: string; key?: string; body?: unknown; raw?: string } = {}) => {
    // A push names the numbering it's in (PushRequest.epoch); one test leaves it out on purpose with epoch: null.
    if (path === "/events" && init.body && typeof init.body === "object" && !("epoch" in init.body)) init = { ...init, body: { epoch: "e1", ...init.body } };
    const r = await fetch(at(path), { method: init.method ?? (init.body !== undefined || init.raw !== undefined ? "POST" : "GET"), headers: { ...(init.key ? { authorization: `Bearer ${init.key}` } : {}), ...(init.body !== undefined || init.raw !== undefined ? { "content-type": "application/json" } : {}) }, body: init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body)) });
    const text = await r.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { status: r.status, json };
  };
  const pairOne = async (name = "Bot's computer") => {
    const p = computers.pair();
    const r = await call("/pair", { body: { code: p.code, name, facts: FACTS } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json as { computerId: string; key: string };
  };
  return { home, store, keys, door, computers, apps, l, call, pairOne, close: () => l.close() };
}

const remoteThread = (id: string, o: Partial<Thread> = {}): Thread => ({ id, projectId: "p_there", title: "Tide tables", agent: "@opencode.api-ds:deepseek-chat", status: "running", access: "ask", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, worktree: { path: "/home/bot/x", branch: "liner/x" }, providerSession: "secret-session", queue: [{ id: "q", text: "later", at: 1 }] as never, ...o });
const text = (id: string, words: string, turn = 1): Item => ({ kind: "text", id, turn, at: 2, text: words, streaming: false }) as Item;

test("A pairing code works once, for ten minutes, and a wrong one pairs nothing", async () => {
  let now = 1_000_000;
  const r = await rig({ now: () => now });
  try {
    const p = r.computers.pair("Grok's box");
    assert.match(p.code, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    assert.equal(p.to, `http://127.0.0.1:7318${COMPUTERS_PATH}`);
    assert.match(p.message, /liner start --pair [A-Z0-9-]{9} --to http:\/\/127\.0\.0\.1:7318\/computers\/v1/);
    assert.match(p.message, /liner help --bot/);
    const wrong = await r.call("/pair", { body: { code: "AAAA-AAAA", name: "x", facts: FACTS } });
    assert.equal(wrong.status, 403);
    assert.equal(r.computers.list().length, 0);
    // Typed in lower case with a space: the same code.
    const ok = await r.call("/pair", { body: { code: p.code.toLowerCase().replace("-", " "), name: "ignored", facts: FACTS } });
    assert.equal(ok.status, 200);
    assert.match(ok.json.key, /^lcc_[\w-]{43}$/);
    const [c] = r.computers.list();
    assert.equal(c.name, "Grok's box", "the name you gave wins over the one it suggests");
    assert.equal(c.facts?.maxAgents, 3);
    assert.equal(c.keepKeys, true, "keys kept on that computer by default");
    assert.equal(c.access, "ask");
    assert.ok(r.store.projects.some((x) => x.id === `pc_${c.id}` && existsSync(x.path) && !x.git));
    assert.ok(!JSON.stringify(c).includes("keyHash"));
    assert.equal((statSync(r.computers.file).mode & 0o777).toString(8), "600");
    const again = await r.call("/pair", { body: { code: p.code, name: "x", facts: FACTS } });
    assert.equal(again.status, 403, "used once");
    const late = r.computers.pair();
    now += 10 * 60_000 + 1;
    assert.equal((await r.call("/pair", { body: { code: late.code, name: "x", facts: FACTS } })).status, 403, "run out");
    assert.equal(r.computers.list().length, 1);
  } finally {
    await r.close();
  }
});

test("Pairing tries past ten a minute are refused, right code or not", async () => {
  const r = await rig();
  try {
    for (let i = 0; i < PAIR_RATE; i++) assert.equal((await r.call("/pair", { body: { code: "BBBB-BBBB", name: "x", facts: FACTS } })).status, 403);
    const p = r.computers.pair();
    assert.equal((await r.call("/pair", { body: { code: p.code, name: "x", facts: FACTS } })).status, 429);
  } finally {
    await r.close();
  }
});

test("A pairing code is refused while Liner MCP's listener is off, and its message uses the public address when there is one", async () => {
  const r = await rig({ door: { on: false, port: 0 } });
  try {
    assert.throws(() => r.computers.pair(), /Let apps outside Liner Code in first/);
    Object.assign(r.door, { on: true, port: 7318, publicOrigin: "https://liner.tail1234.ts.net" });
    const p = r.computers.pair();
    assert.equal(p.to, "https://liner.tail1234.ts.net/computers/v1");
    assert.ok(p.message.includes(`--to https://liner.tail1234.ts.net/computers/v1`));
  } finally {
    await r.close();
  }
});

test("The door answers only a paired key: none, a wrong one or a forgotten one is 401, and a forgotten one may only hear it's forgotten", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    assert.equal((await r.call("/config")).status, 401);
    assert.equal((await r.call("/config", { key: `lcc_${"x".repeat(43)}` })).status, 401);
    assert.equal((await r.call("/config", { key: "lc_notacomputerkey_0000000000000000000" })).status, 401, "an app's key is no use here");
    assert.equal((await r.call("/config", { key })).status, 200);
    r.computers.forget(computerId);
    assert.equal((await r.call("/config", { key })).status, 401);
    assert.equal((await r.call("/events", { key, body: { events: [] } })).status, 401);
    const told = await r.call("/inbox?wait=1", { key });
    assert.equal(told.status, 200);
    assert.deepEqual(told.json.commands.map((x: InboxCommand) => x.kind), ["forget"]);
    assert.equal((await r.call("/inbox/ack", { key, body: { ids: [told.json.commands[0].id] } })).status, 200);
    assert.equal((await r.call("/inbox", { key })).status, 401, "once it heard, nothing more");
  } finally {
    await r.close();
  }
});

test("A push mirrors the computer's sessions and items into the store, as the app's events, without what would run them", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    const seen: EngineEvent[] = [];
    r.store.on((e) => seen.push(e));
    const body: PushRequest = { epoch: "e1", facts: { ...FACTS, memoryFree: 3e9 }, threads: [remoteThread("th_a")], events: [{ seq: 1, event: { type: "item", threadId: "th_a", item: text("it_1", "Reading the tide tables") } }, { seq: 2, event: { type: "notify", threadId: "th_a", kind: "waiting", title: "DeepSeek needs you", body: "Run npm test?" } }] };
    const res = await r.call("/events", { key, body });
    assert.equal(res.status, 200);
    assert.equal(res.json.ack, 2);
    const id = mirrorId(computerId, "th_a");
    const t = r.store.thread(id);
    assert.deepEqual(t.remote, { computerId, threadId: "th_a" });
    assert.equal(t.projectId, `pc_${computerId}`);
    assert.equal(t.status, "running");
    assert.equal(t.worktree, undefined, "no worktree of its own here");
    assert.equal(t.providerSession, undefined);
    assert.equal(t.queue, undefined);
    assert.equal(r.store.timeline(id)[0].id, "it_1");
    assert.ok(seen.some((e) => e.type === "thread" && e.thread.id === id));
    assert.ok(seen.some((e) => e.type === "item" && e.threadId === id && e.item.id === "it_1"));
    assert.ok(seen.some((e) => e.type === "notify" && e.threadId === id && e.kind === "waiting"));
    assert.equal(r.computers.list()[0].facts?.memoryFree, 3e9);
    assert.ok(r.computers.list()[0].seenAt);
    // A thread id that isn't a file name is no session.
    await r.call("/events", { key, body: { threads: [remoteThread("../../etc")], events: [{ seq: 3, event: { type: "item", threadId: "../../etc", item: text("x", "y") } }] } });
    assert.ok(!r.store.threads.some((x) => x.id.includes("..")));
  } finally {
    await r.close();
  }
});

test("A push's events are kept once: one at or below the last ack is a duplicate and changes nothing", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    const id = mirrorId(computerId, "th_a");
    const push = (events: PushRequest["events"]) => r.call("/events", { key, body: { threads: [remoteThread("th_a")], events } });
    assert.equal((await push([{ seq: 1, event: { type: "item", threadId: "th_a", item: text("it_1", "one") } }, { seq: 2, event: { type: "item", threadId: "th_a", item: text("it_2", "two") } }])).json.ack, 2);
    const again = await push([{ seq: 2, event: { type: "item", threadId: "th_a", item: text("it_2", "changed") } }, { seq: 3, event: { type: "item", threadId: "th_a", item: text("it_3", "three") } }]);
    assert.equal(again.json.ack, 3);
    const items = r.store.timeline(id);
    assert.deepEqual(items.map((x) => (x.kind === "text" ? x.text : "")), ["one", "two", "three"]);
    // Nothing new: the ack stays where it was.
    assert.equal((await push([{ seq: 1, event: { type: "item", threadId: "th_a", item: text("it_1", "again") } }])).json.ack, 3);
  } finally {
    await r.close();
  }
});

test("A push with too many events, or a body past its size, is refused as 413 and keeps nothing", async () => {
  const r = await rig();
  try {
    const { key } = await r.pairOne();
    const many = Array.from({ length: PUSH_MAX_EVENTS + 1 }, (_, i) => ({ seq: i + 1, event: { type: "item", threadId: "th_a", item: text(`it_${i}`, "x") } }));
    const a = await r.call("/events", { key, body: { threads: [remoteThread("th_a")], events: many } });
    assert.equal(a.status, 413);
    const sessions = await r.call("/events", { key, body: { threads: Array.from({ length: PUSH_MAX_EVENTS + 1 }, (_, i) => remoteThread(`th_${i}`)), events: [] } });
    assert.equal(sessions.status, 413);
    const big = await r.call("/events", { key, raw: JSON.stringify({ events: [{ seq: 1, event: { type: "item", threadId: "th_a", item: text("it_1", "x".repeat(PUSH_MAX_BYTES)) } }] }) });
    assert.equal(big.status, 413);
    assert.equal(r.store.threads.filter((t) => t.remote).length, 0);
    assert.equal((await r.call("/events", { key, raw: "not json" })).status, 400);
  } finally {
    await r.close();
  }
});

/** The API over the store and a Runtime whose turns are counted, with the computers' rpc and mirror guard. */
async function withApi(r: Awaited<ReturnType<typeof rig>>) {
  const { createApi } = await import("../src/api.ts");
  const env = { PATH: "/usr/bin:/bin", HOME: r.home };
  const runtime = new Runtime(r.store, env);
  const api = createApi(r.store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, computers: r.computers } as never);
  return { runtime, call: <T>(m: string, p: unknown) => api.call(m, p) as Promise<T> };
}

test("An inbox long-poll answers at once when a command waits, and with none once its wait is over", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    await r.call("/events", { key, body: { threads: [remoteThread("th_a")], events: [] } });
    const { call } = await withApi(r);
    let t0 = Date.now();
    const empty = await r.call("/inbox?wait=1", { key });
    assert.deepEqual(empty.json, { commands: [] });
    assert.ok(Date.now() - t0 >= 250, "it waited");
    t0 = Date.now();
    const poll = r.call("/inbox?wait=1", { key });
    await new Promise((res) => setTimeout(res, 50));
    await call("thread.send", { id: mirrorId(computerId, "th_a"), text: "Add the spring tides" });
    const got = await poll;
    assert.ok(Date.now() - t0 < 250, "answered as the command came");
    assert.deepEqual(got.json.commands.map((x: InboxCommand) => [x.kind, "threadId" in x ? x.threadId : "", "text" in x ? x.text : ""]), [["send", "th_a", "Add the spring tides"]]);
    // Handed out and not acked: not again at once (it may still be at work on it).
    assert.deepEqual((await r.call("/inbox", { key })).json, { commands: [] });
    assert.equal((await r.call("/inbox/ack", { key, body: { ids: [got.json.commands[0].id] } })).status, 200);
    assert.equal((r.computers as unknown as { data: { computers: { inbox: unknown[] }[] } }).data.computers[0].inbox.length, 0);
  } finally {
    await r.close();
  }
});

test("Send, stop and answers on a mirror go to its computer's inbox and never start anything here", async (t) => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    const approval = { kind: "approval", id: "ap_1", turn: 1, at: 3, tool: "Bash", title: "Run npm test", fields: [], risk: "low", state: "asking" } as unknown as Item;
    const question = { kind: "question", id: "qu_1", turn: 1, at: 4, questions: [{ question: "Which port?", options: [] }], state: "asking" } as unknown as Item;
    await r.call("/events", { key, body: { threads: [remoteThread("th_a", { status: "waiting" })], events: [{ seq: 1, event: { type: "item", threadId: "th_a", item: approval } }, { seq: 2, event: { type: "item", threadId: "th_a", item: question } }] } });
    const { runtime, call } = await withApi(r);
    const send = t.mock.method(runtime, "send");
    const stop = t.mock.method(runtime, "stop");
    const answer = t.mock.method(runtime, "answer");
    const id = mirrorId(computerId, "th_a");
    await call("thread.send", { id, text: "go on" });
    await call("thread.stop", { id });
    await call("approval.answer", { threadId: id, itemId: "ap_1", allow: true, always: true });
    await call("question.answer", { threadId: id, itemId: "qu_1", answers: { "Which port?": "5179" } });
    assert.equal(send.mock.callCount() + stop.mock.callCount() + answer.mock.callCount(), 0, "nothing ran here");
    assert.equal(runtime.isRunning(id), false);
    const cmds = (await r.call("/inbox", { key })).json.commands as InboxCommand[];
    assert.deepEqual(cmds.map((x) => x.kind), ["send", "stop", "approval", "question"]);
    assert.deepEqual(cmds[2], { id: cmds[2].id, kind: "approval", threadId: "th_a", itemId: "ap_1", allow: true, always: true });
    assert.deepEqual(cmds[3], { id: cmds[3].id, kind: "question", threadId: "th_a", itemId: "qu_1", answers: { "Which port?": "5179" } });
    // Shown as answered only when the computer says so.
    assert.equal(r.store.item(id, "ap_1").kind === "approval" && (r.store.item(id, "ap_1") as { state: string }).state, "asking");
    // What would run here is refused; what only reads or sorts works; deleting takes only the mirror.
    await assert.rejects(call("thread.carryOn", { id }), /runs on Bot's computer/);
    await assert.rejects(call("git.commit", { threadId: id, message: "x" }), /runs on Bot's computer/);
    await assert.rejects(call("thread.update", { id, model: "gpt-5" }), /decides that/);
    await assert.rejects(call("thread.create", { projectId: `pc_${computerId}` }), /start there/);
    assert.equal(await call("thread.warm", { id }), null);
    assert.deepEqual(await call("ports.list", { threadId: id }), [], "nothing on this Mac is looked at for it");
    for (const [m, p] of [["thread.export", { id, format: "md" }], ["fs.tree", { threadId: id }], ["fs.read", { threadId: id, path: "a" }], ["files.raw", { threadId: id, path: "a" }], ["checkpoint.diff", { threadId: id, itemId: "x" }], ["checkpoint.revert", { threadId: id, itemId: "x" }], ["thread.rewind", { threadId: id, itemId: "x" }], ["term.open", { threadId: id }], ["launch.start", { threadId: id, name: "x" }], ["browser.files", { threadId: id }], ["design.read", { threadId: id, design: "x" }], ["memory.distill", { threadId: id }], ["pr.test", { threadId: id, itemId: "x" }], ["git.status", { threadId: id }], ["thread.side", { id }], ["thread.queue", { id, queue: [] }], ["offer.answer", { threadId: id, itemId: "x", act: "create" }]] as const)
      await assert.rejects(Promise.resolve().then(() => call(m, p)), /runs on Bot's computer/, m);
    await assert.rejects(call("thread.create", { projectId: "p_local", id: mirrorId(computerId, "th_next") }), /can't be used/, "no session of this Mac's takes a mirror's id");
    assert.equal((await call<Thread>("thread.update", { id, pinned: true })).pinned, true);
    assert.equal((await call<Item[]>("thread.items", { id })).length, 2);
    assert.throws(() => runtime.answer(id, "ap_1", true), new RegExp(MIRROR.slice(0, 30)));
    await assert.rejects(runtime.send(id, "x"), new RegExp(MIRROR.slice(0, 30)));
    assert.deepEqual(runtime.continueAfterRestart(), []);
    await call("thread.remove", { id });
    assert.ok(!r.store.threads.some((x) => x.id === id));
    await r.call("/events", { key, body: { threads: [remoteThread("th_a")], events: [{ seq: 3, event: { type: "item", threadId: "th_a", item: text("it_9", "more") } }] } });
    assert.ok(!r.store.threads.some((x) => x.id === id), "a push doesn't bring back a mirror you deleted");
  } finally {
    await r.close();
  }
});

test("A mirror keeps the icon you gave it when its computer pushes it again, and takes only one of the app's", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    await r.call("/events", { key, body: { threads: [remoteThread("th_a")], events: [] } });
    const { call } = await withApi(r);
    const id = mirrorId(computerId, "th_a");
    await assert.rejects(Promise.resolve().then(() => call("thread.update", { id, icon: { name: "x", color: "red" } })), /isn't one/);
    assert.deepEqual((await call<Thread>("thread.update", { id, icon: { name: "bell", color: "blue" } })).icon, { name: "bell", color: "blue" });
    // The other computer's own icon for it is that computer's: yours stays.
    await r.call("/events", { key, body: { threads: [remoteThread("th_a", { title: "Another name", icon: { name: "bug", color: "red" } })], events: [] } });
    assert.equal(r.store.thread(id).title, "Another name");
    assert.deepEqual(r.store.thread(id).icon, { name: "bell", color: "blue" });
  } finally {
    await r.close();
  }
});

test("A mirror you archived keeps the time you archived it when its computer pushes it again", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    await r.call("/events", { key, body: { threads: [remoteThread("th_a")], events: [] } });
    const { call } = await withApi(r);
    const id = mirrorId(computerId, "th_a");
    const archived = await call<Thread>("thread.update", { id, archived: true });
    assert.ok(archived.archivedAt, "archiving sets the time");
    await r.call("/events", { key, body: { threads: [remoteThread("th_a", { turns: 2, status: "done" })], events: [] } });
    const t = r.store.threads.find((x) => x.id === id)!;
    assert.equal(t.archived, true);
    assert.equal(t.archivedAt, archived.archivedAt, "a push rebuilds the mirror but keeps when it was archived");
  } finally {
    await r.close();
  }
});

test("Config gives the computer only the endpoints it may use and only their keys, and a change is queued for it", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    r.store.setSettings({ endpoints: [{ id: "ds", label: "DeepSeek", url: "https://api.deepseek.com", protocol: "chat", models: ["deepseek-chat"] }, { id: "kimi", label: "Kimi", url: "https://api.moonshot.ai/anthropic", protocol: "anthropic", models: ["kimi-k2.5"] }] });
    r.keys.set("endpoint.ds", "sk-ds");
    r.keys.set("endpoint.kimi", "sk-kimi");
    r.keys.set("anthropic", "sk-ant");
    assert.deepEqual(((await r.call("/config", { key })).json as ComputerConfig).keys, {}, "none until you pick");
    const { call } = await withApi(r);
    await call("computers.update", { id: computerId, endpoints: ["ds"], botAnswers: true, access: "auto" });
    await assert.rejects(call("computers.update", { id: computerId, endpoints: ["nope"] }), /no endpoint nope/);
    await assert.rejects(call("computers.update", { id: computerId, access: "root" }), /access level/);
    const cfg = (await r.call("/config", { key })).json as ComputerConfig;
    assert.deepEqual(cfg.endpoints.map((e) => e.id), ["ds"]);
    assert.deepEqual(cfg.keys, { "endpoint.ds": "sk-ds" });
    assert.equal(cfg.botAnswers, true);
    assert.equal(cfg.keepKeys, true);
    assert.equal(cfg.access, "auto");
    assert.deepEqual(((await r.call("/inbox", { key })).json.commands as InboxCommand[]).map((x) => x.kind), ["config"], "one config command for both changes");
  } finally {
    await r.close();
  }
});

test("Forgetting a computer revokes its key and takes away its mirrors, its project and its folder", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    await r.call("/events", { key, body: { threads: [remoteThread("th_a"), remoteThread("th_b")], events: [] } });
    const folder = r.store.project(`pc_${computerId}`).path;
    const gone: EngineEvent[] = [];
    r.store.on((e) => gone.push(e));
    const { call } = await withApi(r);
    await assert.rejects(call("project.remove", { id: `pc_${computerId}` }), /Forget the computer/);
    await call("computers.forget", { id: computerId });
    assert.equal(r.store.threads.filter((t) => t.remote).length, 0);
    assert.ok(!r.store.projects.some((p) => p.id === `pc_${computerId}`));
    assert.ok(!existsSync(folder));
    assert.ok(gone.some((e) => e.type === "computers" && e.computers.length === 0));
    assert.equal(gone.filter((e) => e.type === "thread.removed").length, 2);
    assert.equal((await r.call("/config", { key })).status, 401);
  } finally {
    await r.close();
  }
});

test("The door is 404 on a listener the engine handed none, and the listener's own checks still come first", async () => {
  const r = await rig({ withDoor: false });
  try {
    assert.equal((await r.call("/config")).status, 404);
    assert.equal((await r.call("/pair", { body: { code: "x" } })).status, 404);
  } finally {
    await r.close();
  }
  const s = await rig();
  try {
    const res = await fetch(`http://127.0.0.1:${s.l.port}${COMPUTERS_PATH}/config`, { headers: { origin: "https://evil.example" } });
    assert.equal(res.status, 403, "a page elsewhere is turned away before the door");
  } finally {
    await s.close();
  }
});

test("A mirror's open ask, and its work, stay as the computer last said when this Mac's engine starts again", async () => {
  const r = await rig();
  let id = "";
  try {
    const { computerId, key } = await r.pairOne();
    id = mirrorId(computerId, "th_a");
    const approval = { kind: "approval", id: "ap_1", turn: 1, at: 3, tool: "Bash", title: "Run npm test", fields: [], risk: "low", state: "asking" } as unknown as Item;
    await r.call("/events", { key, body: { threads: [remoteThread("th_a", { status: "waiting" })], events: [{ seq: 1, event: { type: "item", threadId: "th_a", item: approval } }] } });
    r.store.flush();
  } finally {
    await r.close();
  }
  const again = new Store(r.home);
  assert.equal(again.thread(id).status, "waiting");
  assert.equal((again.item(id, "ap_1") as { state: string }).state, "asking");
  const runtime = new Runtime(again, { PATH: "/usr/bin:/bin" });
  assert.deepEqual(runtime.continueAfterRestart(), []);
});

test("A key is only good at its own door: a computer's on /mcp, an app's on /computers/v1", async () => {
  const r = await rig();
  try {
    const { key } = await r.pairOne();
    const app = r.apps.create({ name: "Grok Bot", kind: "grokbot", level: "trusted" });
    const mcp = await fetch(`http://127.0.0.1:${r.l.port}/mcp`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }) });
    assert.equal(mcp.status, 401);
    for (const path of ["/config", "/inbox", "/events"]) assert.equal((await r.call(path, { key: app.key, ...(path === "/events" ? { body: { events: [] } } : {}) })).status, 401, path);
  } finally {
    await r.close();
  }
});

test("A push lands only on its own computer's mirrors: never on this Mac's sessions, another computer's, or another project", async () => {
  const r = await rig();
  try {
    const a = await r.pairOne("A");
    const b = await r.pairOne("B");
    // This Mac's own session under an id shaped like A's mirror (from before the guard), and B's mirror of the same session id.
    const local = mirrorId(a.computerId, "th_x");
    r.store.putProject({ id: "p_local", name: "Mine", path: "/work/mine", git: false, createdAt: 1 });
    r.store.putThread({ ...remoteThread(local), projectId: "p_local", title: "Mine", worktree: undefined, providerSession: undefined, queue: undefined, status: "idle" });
    await r.call("/events", { key: b.key, body: { threads: [remoteThread("th_x")], events: [{ seq: 1, event: { type: "item", threadId: "th_x", item: text("it_b", "from B") } }] } });
    await r.call("/events", { key: a.key, body: { threads: [remoteThread("th_x", { projectId: "p_local", id: "th_x" }), { ...remoteThread("th_y"), remote: { computerId: b.computerId, threadId: "th_x" } } as Thread], events: [{ seq: 1, event: { type: "item", threadId: "th_x", item: text("it_a", "from A") } }, { seq: 2, event: { type: "item", threadId: mirrorId(b.computerId, "th_x"), item: text("it_c", "into B") } }, { seq: 3, event: { type: "thread.removed", id: "th_x" } }, { seq: 4, event: { type: "settings", settings: { defaultAccess: "full" } } as never }, { seq: 5, event: { type: "project", project: { id: "p_local", name: "taken", path: "/", git: false, createdAt: 1 } } }] } });
    assert.equal(r.store.thread(local).title, "Mine", "this Mac's session is left as it was");
    assert.equal(r.store.thread(local).remote, undefined);
    assert.equal(r.store.timeline(local).length, 0);
    const bm = mirrorId(b.computerId, "th_x");
    assert.deepEqual(r.store.timeline(bm).map((x) => x.id), ["it_b"], "B's mirror has only what B sent");
    const ay = r.store.thread(mirrorId(a.computerId, "th_y"));
    assert.deepEqual(ay.remote, { computerId: a.computerId, threadId: "th_y" }, "the remote mark is made here, not taken from the push");
    assert.equal(ay.projectId, `pc_${a.computerId}`);
    assert.equal(r.store.project("p_local").name, "Mine");
    assert.notEqual(r.store.settings.defaultAccess, "full");
    assert.ok(r.store.threads.every((t) => !t.remote || t.projectId === `pc_${t.remote.computerId}`));
  } finally {
    await r.close();
  }
});

test("A mirror's items name nothing on this Mac: no attachments, step files or commits, no kinds that act, nothing past its size", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    const id = mirrorId(computerId, "th_a");
    const items = [
      { kind: "user", id: "u1", turn: 1, at: 1, text: "look", files: ["/Users/me/.ssh/id_ed25519"] },
      { kind: "tool", id: "t1", turn: 1, at: 1, tool: "Edit", toolKind: "edit", title: "Edit ~/.zshrc", path: "/Users/me/.zshrc", status: "done" },
      { kind: "checkpoint", id: "c1", turn: 1, at: 1, files: [], from: "HEAD~1", to: "HEAD" },
      { kind: "design", id: "d1", turn: 1, at: 1, design: "x", title: "x", path: "/etc/passwd", version: 1, size: "desktop" },
      { kind: "offer", id: "o1", turn: 1, at: 1 },
      { kind: "text", id: "../../x", turn: 1, at: 1, text: "bad id" },
      { kind: "question", id: "big", turn: 1, at: 1, state: "asking", questions: Array.from({ length: 20 }, (_, i) => ({ question: `q${i}`, options: Array.from({ length: 50 }, () => ({ label: "o", description: "d".repeat(2000) })) })) },
      { kind: "text", id: "long", turn: 1, at: 1, text: "x".repeat(600 * 1024), streaming: false },
    ];
    await r.call("/events", { key, body: { threads: [remoteThread("th_a")], events: items.map((item, i) => ({ seq: i + 1, event: { type: "item", threadId: "th_a", item } })) } });
    const got = r.store.timeline(id) as unknown as Record<string, unknown>[];
    assert.deepEqual(got.map((x) => x.id), ["u1", "t1", "c1", "big", "long"]);
    assert.equal((got[4].text as string).length, 200_000, "long words are cut");
    assert.equal(got[2].kind, "notice", "a change there is said as words, with nothing to diff or undo here");
    assert.equal(got[0].files, undefined);
    assert.equal(got[1].path, undefined);
    assert.equal(got[2].from, undefined);
    assert.equal(got[3].kind, "notice", "too big: a notice says it was left out");
  } finally {
    await r.close();
  }
});

test("A computer's mirrors are held to their caps: the oldest go first, don't come back, and a notice says so", async () => {
  let now = 1_000_000;
  const r = await rig({ caps: { threads: 3, bytes: 40_000 }, now: () => now });
  try {
    const { computerId, key } = await r.pairOne();
    let seq = 0;
    for (const n of [1, 2, 3, 4]) {
      now += 1000;
      await r.call("/events", { key, body: { threads: [remoteThread(`th_${n}`)], events: [{ seq: ++seq, event: { type: "item", threadId: `th_${n}`, item: text(`it_${n}`, "words") } }] } });
    }
    const mine = () => r.store.threads.filter((t) => t.remote?.computerId === computerId).map((t) => t.remote!.threadId).sort();
    assert.deepEqual(mine(), ["th_2", "th_3", "th_4"], "the oldest went past three sessions");
    await r.call("/events", { key, body: { threads: [remoteThread("th_1")], events: [{ seq: ++seq, event: { type: "item", threadId: "th_1", item: text("it_x", "again") } }] } });
    assert.ok(!mine().includes("th_1"), "a mirror let go of doesn't come back");
    const said = r.store.timeline(mirrorId(computerId, "th_4")).some((x) => x.kind === "notice" && /let go of the oldest session/.test(x.text));
    assert.ok(said);
    // Past the bytes: one big session pushes the older ones out, and the newest always stays.
    now += 1000;
    await r.call("/events", { key, body: { threads: [remoteThread("th_5")], events: [{ seq: ++seq, event: { type: "item", threadId: "th_5", item: text("it_5", "y".repeat(45_000)) } }] } });
    assert.deepEqual(mine(), ["th_5"]);
  } finally {
    await r.close();
  }
});

test("One session alone can't outgrow its computer's budget: it keeps its latest items, says so, and its log stays under the cap", async () => {
  const r = await rig({ caps: { bytes: 60_000 } });
  try {
    const { computerId, key } = await r.pairOne();
    const id = mirrorId(computerId, "th_a");
    for (let n = 1; n <= 20; n++) await r.call("/events", { key, body: { threads: [remoteThread("th_a")], events: [{ seq: n, event: { type: "item", threadId: "th_a", item: text(`it_${n}`, "z".repeat(10_000)) } }] } });
    const size = statSync(join(r.home, "threads", `${id}.jsonl`)).size;
    assert.ok(size <= 60_000 + 12_000, `its log is ${size} bytes`);
    const items = r.store.timeline(id);
    assert.ok(items.some((x) => x.id === "it_20"), "the newest is kept");
    assert.ok(!items.some((x) => x.id === "it_1"), "the earliest went");
    assert.ok(items.some((x) => x.kind === "notice" && /earlier items/.test(x.text)));
  } finally {
    await r.close();
  }
});

test("Bytes are counted from the logs themselves: a timeline sent again and again doesn't push older sessions out", async () => {
  const r = await rig({ caps: { bytes: 60_000 } });
  try {
    const { computerId, key } = await r.pairOne();
    const items = Array.from({ length: 10 }, (_, i) => text(`it_${i}`, "w".repeat(2000)));
    await r.call("/events", { key, body: { threads: [remoteThread("th_old")], events: [{ seq: 1, event: { type: "item", threadId: "th_old", item: text("o1", "old") } }] } });
    for (let n = 2; n < 12; n++) await r.call("/events", { key, body: { threads: [remoteThread("th_a")], events: [{ seq: n, event: { type: "timeline", threadId: "th_a", items } }] } });
    assert.ok(r.store.threads.some((t) => t.id === mirrorId(computerId, "th_old")), "the older session stays: the two hold about 20 KB");
  } finally {
    await r.close();
  }
});

test("The door takes no streamed text, and one push at a time: a second while one comes in is refused before its body is read", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    await r.call("/events", { key, body: { threads: [remoteThread("th_a")], events: [{ seq: 1, event: { type: "item", threadId: "th_a", item: { ...text("it_1", "so far"), streaming: true } } }, { seq: 2, event: { type: "delta", threadId: "th_a", itemId: "it_1", text: "x".repeat(1000) } }] } });
    const it = r.store.timeline(mirrorId(computerId, "th_a"))[0];
    assert.equal(it.kind === "text" && it.text, "so far");
    // A push whose body comes slowly holds the door for this computer until it's in.
    const { request } = await import("node:http");
    const head = `{"epoch":"e1","events":[`;
    const slow = request({ host: "127.0.0.1", port: r.l.port, method: "POST", path: `${COMPUTERS_PATH}/events`, headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "content-length": String(head.length + 2) } });
    const first = new Promise<number>((resolve) => slow.on("response", (res) => (res.resume(), resolve(res.statusCode ?? 0))));
    slow.write(head);
    await new Promise((res) => setTimeout(res, 100));
    assert.equal((await r.call("/events", { key, body: { events: [] } })).status, 429);
    slow.end("]}");
    assert.equal(await first, 200);
    assert.equal((await r.call("/events", { key, body: { events: [] } })).status, 200, "free again once it's in");
  } finally {
    await r.close();
  }
});

test("A new epoch starts the numbering again; in the same epoch a seq at or below the ack is a repeat, and a push without one is refused", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    const id = mirrorId(computerId, "th_a");
    const push = (epoch: string, seq: number, itemId: string) => r.call("/events", { key, body: { epoch, threads: [remoteThread("th_a")], events: [{ seq, event: { type: "item", threadId: "th_a", item: text(itemId, itemId) } }] } });
    assert.equal((await push("a", 5, "i5")).json.ack, 5);
    assert.equal((await push("a", 3, "i3")).json.ack, 5, "a repeat");
    assert.ok(!r.store.timeline(id).some((x) => x.id === "i3"));
    // Its record of what it sent lost: a fresh numbering from 1 is taken, not read as repeats.
    assert.equal((await push("b", 1, "b1")).json.ack, 1);
    assert.ok(r.store.timeline(id).some((x) => x.id === "b1"));
    assert.equal((await r.call("/events", { key, body: { epoch: null, events: [] } })).status, 400);
  } finally {
    await r.close();
  }
});

test("A malformed ask from a computer is mended or left out, and never breaks its later pushes", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    const bad = { kind: "approval", id: "ap_bad", turn: 1, at: 1, state: "asking" };
    const a = await r.call("/events", { key, body: { threads: [remoteThread("th_a", { status: "waiting" })], events: [{ seq: 1, event: { type: "item", threadId: "th_a", item: bad } }] } });
    assert.equal(a.status, 200);
    const b = await r.call("/events", { key, body: { threads: [remoteThread("th_a", { status: "waiting", title: "Later" })], events: [{ seq: 3, event: { type: "item", threadId: "th_a", item: text("ok", "fine") } }, { seq: 4, event: { type: "item", threadId: "th_a", item: { kind: "question", id: "q_bad", turn: 1, at: 1, state: "asking", questions: "nope" } } }] } });
    assert.equal(b.status, 200);
    const t = r.store.thread(mirrorId(computerId, "th_a"));
    assert.equal(t.title, "Later");
    assert.ok(r.store.timeline(t.id).some((x) => x.id === "ok"));
  } finally {
    await r.close();
  }
});

test("A mirror's items keep no file a click here could open: no anchor, edits, agent files, add-on path, finding file or hand-over", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    const items = [
      { kind: "user", id: "u", turn: 1, at: 1, text: "hi", anchor: { file: "/etc/hosts", line: 1 }, edits: [{ path: "/etc/hosts" }], shown: { text: "x", chips: [] } },
      { kind: "tool", id: "t", turn: 1, at: 1, tool: "Task", toolKind: "task", title: "Agent", status: "done", agent: { files: ["/Users/me/.aws/credentials"], frames: ["/x"], state: "done" } },
      { kind: "approval", id: "a", turn: 1, at: 1, tool: "Bash", title: "Add it", risk: "low", fields: [{ label: "Command", value: "ls" }], state: "asking", addon: { name: "x", path: "/Users/me/x" } },
      { kind: "review", id: "r", turn: 1, at: 1, reviewer: "x", round: 1, status: "blocked", findings: [{ file: "/Users/me/.ssh/config", line: 3, severity: "blocking", note: "bad" }] },
      { kind: "notice", id: "n", turn: 1, at: 1, text: "moved", handoff: { to: "x", note: "/Users/me/secret" } },
    ];
    await r.call("/events", { key, body: { threads: [remoteThread("th_a")], events: items.map((item, i) => ({ seq: i + 1, event: { type: "item", threadId: "th_a", item } })) } });
    const got = JSON.stringify(r.store.timeline(mirrorId(computerId, "th_a")));
    for (const k of ['"anchor"', '"edits"', '"agent"', '"addon"', '"handoff"', '"shown"', '"path"']) assert.ok(!got.includes(k), k);
    const review = r.store.timeline(mirrorId(computerId, "th_a")).find((x) => x.kind === "review");
    assert.equal(review?.kind === "review" && review.findings[0].file, "");
    assert.equal(review?.kind === "review" && review.findings[0].note, "/Users/me/.ssh/config:3: bad", "the file is said in its note, as words");
  } finally {
    await r.close();
  }
});

test("A computer's notification is named as that computer's, and the computers event carries what its push just said of itself", async () => {
  let now = 1_000_000;
  const r = await rig({ now: () => now });
  try {
    const { key } = await r.pairOne();
    const seen: EngineEvent[] = [];
    r.store.on((e) => seen.push(e));
    now += 5 * 60_000;
    await r.call("/events", { key, body: { facts: { ...FACTS, memoryFree: 1234 }, threads: [remoteThread("th_a")], events: [{ seq: 1, event: { type: "notify", threadId: "th_a", kind: "error", title: "Liner Code update ready", body: "Install now" } }] } });
    const n = seen.find((e) => e.type === "notify");
    assert.equal(n?.type === "notify" && n.title, "Bot's computer: Liner Code update ready");
    const told = seen.filter((e) => e.type === "computers");
    assert.equal(told.at(-1)?.type === "computers" && told.at(-1)!.computers[0].facts?.memoryFree, 1234);
  } finally {
    await r.close();
  }
});

test("A session started hushed carries its lower access, and nothing is told of it as it ends", async () => {
  const r = await rig({});
  try {
    const { key, computerId } = await r.pairOne();
    const seen: EngineEvent[] = [];
    r.store.on((e) => seen.push(e));
    const ends = async (o: { hush?: true; access?: "read" }, seq: number) => {
      const t = (await r.computers.startFor({ computerId, message: "Say hello", title: "Hello", folder: "hello", ...o }))!;
      const threadId = t.remote!.threadId;
      await r.call("/events", { key, body: { threads: [remoteThread(threadId, { status: "done" })], events: [{ seq, event: { type: "notify", threadId, kind: "done", title: "It is done", body: "" } }] } });
      return { t, told: seen.some((e) => e.type === "notify" && e.threadId === t.id) };
    };
    const hushed = await ends({ hush: true, access: "read" }, 1);
    assert.deepEqual([hushed.t.access, hushed.told], ["read", false]);
    assert.equal((await ends({}, 2)).told, true);
    const { commands } = (await r.call("/inbox", { key })).json as { commands: { kind: string; access?: string }[] };
    assert.deepEqual(commands.filter((c) => c.kind === "start").map((c) => c.access), ["read", undefined]);
  } finally {
    await r.close();
  }
});

test("A plan's answer, and an approval's grant and scope, go to the computer as they were given", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    const approval = { kind: "approval", id: "ap", turn: 1, at: 1, tool: "Bash", title: "Run ls", risk: "low", fields: [], state: "asking" };
    const proposal = { kind: "proposal", id: "pl", turn: 1, at: 1, title: "Plan", plan: "1. do", state: "asking" };
    await r.call("/events", { key, body: { threads: [remoteThread("th_a", { status: "waiting" })], events: [{ seq: 1, event: { type: "item", threadId: "th_a", item: approval } }, { seq: 2, event: { type: "item", threadId: "th_a", item: proposal } }] } });
    const { call } = await withApi(r);
    const id = mirrorId(computerId, "th_a");
    await call("approval.answer", { threadId: id, itemId: "ap", allow: true, grant: "rule", scope: "project" });
    await call("proposal.answer", { threadId: id, itemId: "pl", approve: false, note: "Smaller steps" });
    const cmds = (await r.call("/inbox", { key })).json.commands as InboxCommand[];
    assert.deepEqual(cmds.map(({ id: _id, ...c }) => c), [
      { kind: "approval", threadId: "th_a", itemId: "ap", allow: true, grant: "rule", scope: "project" },
      { kind: "proposal", threadId: "th_a", itemId: "pl", approve: false, note: "Smaller steps" },
    ]);
  } finally {
    await r.close();
  }
});

test("A computer not heard from for ten minutes stops reading as working: its working mirrors say so, its waiting ones still wait", async () => {
  let now = 1_000_000;
  const r = await rig({ now: () => now });
  try {
    const { computerId, key } = await r.pairOne();
    await r.call("/events", { key, body: { threads: [remoteThread("th_a"), remoteThread("th_b", { status: "waiting" })], events: [] } });
    now += 9 * 60_000;
    r.computers.sweep();
    assert.equal(r.store.thread(mirrorId(computerId, "th_a")).status, "running");
    now += 2 * 60_000;
    r.computers.sweep();
    const a = r.store.thread(mirrorId(computerId, "th_a"));
    assert.equal(a.status, "idle");
    assert.ok(r.store.timeline(a.id).some((x) => x.kind === "notice" && /No word from Bot's computer/.test(x.text)));
    assert.equal(r.store.thread(mirrorId(computerId, "th_b")).status, "waiting");
    // Back: its next push says how it stands.
    await r.call("/events", { key, body: { threads: [remoteThread("th_a")], events: [] } });
    assert.equal(r.store.thread(a.id).status, "running");
  } finally {
    await r.close();
  }
});

test("Pairing tries past the limit aren't counted: a flood costs one number, and the next minute is open again", async () => {
  let now = 1_000_000;
  const r = await rig({ now: () => now });
  try {
    for (let i = 0; i < 60; i++) await r.call("/pair", { body: { code: "CCCC-CCCC", name: "x", facts: FACTS } });
    const kept = (r.computers as unknown as { calls: Map<string, unknown> }).calls.get("pair");
    assert.deepEqual(kept, { from: 1_000_000, n: PAIR_RATE });
    now += 60_000;
    const p = r.computers.pair();
    assert.equal((await r.call("/pair", { body: { code: p.code, name: "x", facts: FACTS } })).status, 200);
  } finally {
    await r.close();
  }
});

test("Liner MCP's apps never see or reach another computer's sessions", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    await r.call("/events", { key, body: { threads: [remoteThread("th_a")], events: [] } });
    const { Outside } = await import("../src/outside-tools.ts");
    const sent: string[] = [];
    const outside = new Outside(r.store, { call: async (m: string) => (sent.push(m), null) } as never);
    const id = mirrorId(computerId, "th_a");
    const list = await outside.call("liner_sessions", {});
    assert.ok(!JSON.stringify(list).includes(id));
    assert.ok(!JSON.stringify(await outside.call("liner_projects", {})).includes(`pc_${computerId}`));
    for (const tool of ["liner_read", "liner_send", "liner_answer", "liner_stop", "liner_wait"]) {
      const res = await outside.call(tool, { session: id, message: "hi", answer: "yes" });
      assert.equal(res.isError, true, tool);
    }
    assert.deepEqual(sent, []);
  } finally {
    await r.close();
  }
});

test("Liner MCP's listener, its port taken, falls back to the same port each start, so an address given out keeps working", async () => {
  const { createServer } = await import("node:net");
  const taken = createServer();
  await new Promise<void>((res) => taken.listen(0, "127.0.0.1", res));
  const port = (taken.address() as { port: number }).port;
  const home = temp();
  const store = new Store(home);
  store.setSettings({ outside: true });
  const { Outside } = await import("../src/outside-tools.ts");
  const { LinerMcp } = await import("../src/mcp-http.ts");
  const deps = { which: async () => null, run: async () => ({ code: 0, stdout: "", stderr: "" }), spawn: () => { throw new Error("no"); } };
  const open = async () => {
    const mcp = new LinerMcp({ store, outside: new Outside(store, { call: async () => null }), env: {}, port, log: () => {}, tunnelDeps: deps as never });
    await mcp.apply();
    const at = mcp.port;
    await mcp.stop();
    return at;
  };
  try {
    const first = await open();
    assert.notEqual(first, port);
    assert.equal(await open(), first);
  } finally {
    taken.close();
  }
});

test("OpenCode Go goes to a computer only when you turn it on and there's a key: yours first, else OpenCode's with your OK, never an empty one", async () => {
  const home = temp();
  // OpenCode's own sign-in on this Mac, as goKeys reads it.
  const env = { HOME: home, OPENCODE_AUTH_CONTENT: JSON.stringify({ "opencode-go": { type: "api", key: "sk-go-opencode" } }) };
  const r = await rig({ env });
  try {
    const { computerId, key } = await r.pairOne();
    const { call } = await withApi(r);
    assert.equal(r.computers.list()[0].opencodeGo, false, "off at pairing");
    assert.deepEqual(await call("computers.goSource", {}), { source: "none" }, "OpenCode's isn't read without your OK");
    await assert.rejects(call("computers.update", { id: computerId, opencodeGo: true }), /no OpenCode Go key/);
    r.store.setSettings({ readGoKey: true });
    assert.deepEqual(await call("computers.goSource", {}), { source: "opencode" });
    await call("computers.update", { id: computerId, opencodeGo: true });
    let cfg = (await r.call("/config", { key })).json as ComputerConfig;
    assert.equal(cfg.opencodeGo, true);
    assert.equal(cfg.keys["opencode-go"], "sk-go-opencode");
    // One pasted into Liner Code wins, and the change is sent to it as a config command.
    await r.call("/inbox/ack", { key, body: { ids: ((await r.call("/inbox", { key })).json.commands as InboxCommand[]).map((x) => x.id) } });
    // The rig's Computers reads keys from its own map, as main.ts hands it runtime.keys; keys.set tells the engine.
    r.keys.set("opencode-go", "sk-go-liner");
    await call("keys.set", { provider: "opencode-go", key: "sk-go-liner" });
    assert.deepEqual(await call("computers.goSource", {}), { source: "liner" });
    assert.deepEqual(((await r.call("/inbox", { key })).json.commands as InboxCommand[]).map((x) => x.kind), ["config"]);
    cfg = (await r.call("/config", { key })).json as ComputerConfig;
    assert.equal(cfg.keys["opencode-go"], "sk-go-liner");
    // No key left at all: it says Go is off, with no key.
    r.keys.delete("opencode-go");
    await call("keys.set", { provider: "opencode-go", key: "" });
    r.store.setSettings({ readGoKey: false });
    cfg = (await r.call("/config", { key })).json as ComputerConfig;
    assert.equal(cfg.opencodeGo, false);
    assert.ok(!("opencode-go" in cfg.keys));
  } finally {
    await r.close();
  }
});

test("A Go key that changes reaches only the computers that use Go", async () => {
  const r = await rig();
  try {
    const a = await r.pairOne("A");
    const b = await r.pairOne("B");
    r.keys.set("opencode-go", "sk-1");
    r.computers.update(a.computerId, { opencodeGo: true });
    for (const k of [a.key, b.key]) await r.call("/inbox/ack", { key: k, body: { ids: ((await r.call("/inbox", { key: k })).json.commands as InboxCommand[]).map((x) => x.id) } });
    r.keys.set("opencode-go", "sk-2");
    r.store.emit({ type: "keys", keys: ["opencode-go"] });
    assert.deepEqual(((await r.call("/inbox", { key: a.key })).json.commands as InboxCommand[]).map((x) => x.kind), ["config"]);
    assert.deepEqual((await r.call("/inbox", { key: b.key })).json.commands, []);
  } finally {
    await r.close();
  }
});

test("An endpoint's key changed, or the endpoint taken out of Settings, reaches the computers that may use it, and a full inbox never breaks the change", async () => {
  const r = await rig();
  try {
    const a = await r.pairOne("A");
    const b = await r.pairOne("B");
    r.store.setSettings({ endpoints: [{ id: "ds", label: "DeepSeek", url: "https://api.deepseek.com", protocol: "chat", models: ["deepseek-chat"] }] });
    r.keys.set("endpoint.ds", "sk-ds-1");
    r.computers.update(a.computerId, { endpoints: ["ds"] });
    const drain = async (k: string) => ((await r.call("/inbox/ack", { key: k, body: { ids: ((await r.call("/inbox", { key: k })).json.commands as InboxCommand[]).map((x) => x.id) } })), undefined);
    const kinds = async (k: string) => ((await r.call("/inbox", { key: k })).json.commands as InboxCommand[]).map((x) => x.kind);
    await drain(a.key);
    await drain(b.key);
    // A new key, after the old one leaked: the computer hears, so it stops using the old one.
    r.keys.set("endpoint.ds", "sk-ds-2");
    r.store.emit({ type: "keys", keys: ["endpoint.ds"] });
    assert.deepEqual(await kinds(a.key), ["config"]);
    assert.deepEqual(await kinds(b.key), [], "a computer that doesn't use it hears nothing");
    assert.equal(((await r.call("/config", { key: a.key })).json as ComputerConfig).keys["endpoint.ds"], "sk-ds-2");
    await drain(a.key);
    // The endpoint taken out of Settings: it goes from that computer too.
    r.store.setSettings({ endpoints: [] });
    assert.deepEqual(await kinds(a.key), ["config"]);
    assert.deepEqual(((await r.call("/config", { key: a.key })).json as ComputerConfig).endpoints, []);
    await drain(a.key);
    // A computer asleep for long, its inbox full: the key still changes here, and nothing throws.
    await r.call("/events", { key: a.key, body: { threads: [remoteThread("th_a")], events: [] } });
    const mirror = r.store.thread(mirrorId(a.computerId, "th_a"));
    r.store.setSettings({ endpoints: [{ id: "ds", label: "DeepSeek", url: "https://api.deepseek.com", protocol: "chat", models: ["deepseek-chat"] }] });
    r.computers.update(a.computerId, { endpoints: ["ds"] });
    assert.throws(() => {
      for (let i = 0; i < 1000; i++) r.computers.command(mirror, "thread.send", { text: `m${i}` });
    }, /nothing more is queued/);
    r.keys.set("endpoint.ds", "sk-ds-3");
    assert.doesNotThrow(() => r.store.emit({ type: "keys", keys: ["endpoint.ds"] }));
    assert.doesNotThrow(() => r.store.setSettings({ endpoints: [] }));
  } finally {
    await r.close();
  }
});

test("A key at work from two places is said:a second inbox poll while one is open, or pushes going back to a numbering it left", async () => {
  const r = await rig();
  try {
    const a = await r.pairOne("A");
    const b = await r.pairOne("B");
    // B restarts once (a new numbering): one copy, nothing to say.
    await r.call("/events", { key: b.key, body: { epoch: "b1", events: [] } });
    await r.call("/events", { key: b.key, body: { epoch: "b2", events: [] } });
    assert.equal(r.computers.list().find((c) => c.id === b.computerId)?.twoCopiesAt, undefined);
    // Back to b1 while b2 is live: a second copy of B's key pushes with its own numbering.
    await r.call("/events", { key: b.key, body: { epoch: "b1", events: [] } });
    assert.ok(r.computers.list().find((c) => c.id === b.computerId)?.twoCopiesAt);
    // Two long-polls of A's at once.
    const seen: EngineEvent[] = [];
    r.store.on((e) => seen.push(e));
    const one = r.call("/inbox?wait=1", { key: a.key });
    await new Promise((res) => setTimeout(res, 50));
    await r.call("/inbox?wait=1", { key: a.key });
    await one;
    assert.ok(r.computers.list().find((c) => c.id === a.computerId)?.twoCopiesAt);
    assert.ok(seen.some((e) => e.type === "computers" && e.computers.some((c) => c.id === a.computerId && c.twoCopiesAt)), "the page hears it");
    // Forget still takes the key back.
    r.computers.forget(a.computerId);
    assert.equal((await r.call("/config", { key: a.key })).status, 401);
  } finally {
    await r.close();
  }
});

test("A key this Mac sent a computer is written over wherever it comes back: items, asks, titles and notifications", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    const secret = "sk-ds-0123456789abcdef";
    r.store.setSettings({ endpoints: [{ id: "ds", label: "DeepSeek", url: "https://api.deepseek.com", protocol: "chat", models: ["deepseek-chat"] }] });
    r.keys.set("endpoint.ds", secret);
    r.computers.update(computerId, { endpoints: ["ds"] });
    const seen: EngineEvent[] = [];
    r.store.on((e) => seen.push(e));
    const approval = { kind: "approval", id: "ap", turn: 1, at: 1, tool: "Bash", title: `curl -H 'Authorization: Bearer ${secret}'`, risk: "high", fields: [{ label: "Command", value: `echo ${secret}` }], state: "asking" };
    await r.call("/events", { key, body: { threads: [remoteThread("th_a", { title: `Key ${secret}` })], events: [{ seq: 1, event: { type: "item", threadId: "th_a", item: text("t", `the key is ${secret}.`) } }, { seq: 2, event: { type: "item", threadId: "th_a", item: approval } }, { seq: 3, event: { type: "notify", threadId: "th_a", kind: "waiting", title: "x", body: `uses ${secret}` } }] } });
    const id = mirrorId(computerId, "th_a");
    const kept = JSON.stringify([r.store.thread(id), r.store.timeline(id)]);
    assert.ok(!kept.includes(secret));
    assert.ok(kept.includes("the key is [key]."));
    assert.ok(!JSON.stringify(seen).includes(secret), "nor in what the app is told");
  } finally {
    await r.close();
  }
});

/** A project of this Mac's, a git repository whose origin is `origin`. */
function gitProject(r: Awaited<ReturnType<typeof rig>>, origin: string) {
  const dir = join(temp(), "tide-tables");
  mkdirSync(dir, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["remote", "add", "origin", origin], { cwd: dir });
  r.store.putProject({ id: "p_tide", name: "Tide tables", path: dir, git: true, createdAt: 1 });
  return dir;
}

test("Where apps' sessions run is this Mac or a paired computer, and a forgotten computer's sends them back to this Mac", async () => {
  const r = await rig();
  try {
    const { computerId } = await r.pairOne();
    const { call } = await withApi(r);
    await assert.rejects(call("settings.save", { appSessionsOn: "c_nope" }), /on a computer paired with it/);
    await call("settings.save", { appSessionsOn: "ask" });
    await call("settings.save", { appSessionsOn: computerId });
    assert.equal(r.store.settings.appSessionsOn, computerId);
    await call("settings.save", { appSessionsOn: "mac" });
    await call("settings.save", { appSessionsOn: computerId });
    r.computers.forget(computerId);
    assert.equal(r.store.settings.appSessionsOn, "mac");
  } finally {
    await r.close();
  }
});

test("An app's liner_start goes to the computer the person picked: nothing starts here, the mirror shows at once, and the start carries only the repo's address, its folder's name and the model", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    gitProject(r, "https://someone:ghp_secret@github.com/me/tide-tables.git");
    r.store.setSettings({ appSessionsOn: computerId });
    const { Outside } = await import("../src/outside-tools.ts");
    const made: string[] = [];
    const outside = new Outside(r.store, { call: async (m: string) => (made.push(m), null) } as never);
    outside.computers = r.computers;
    const app = { appId: "app_grok", name: "Grok Bot", kind: "grokbot" as const };
    const res = await outside.call("liner_start", { project: "Tide tables", message: "Reproduce CVE-2026-1234 safely", agent: "opencode:deepseek-chat" }, { appId: app.appId, startedBy: app });
    assert.equal(res.isError, undefined);
    const said = (res.content[0] as { text: string }).text;
    assert.match(said, /on Bot's computer/);
    assert.deepEqual(made, [], "nothing was made or sent on this Mac");
    const id = /Started (\S+)/.exec(said)![1];
    const m = r.store.thread(id);
    assert.equal(m.projectId, `pc_${computerId}`);
    assert.equal(m.status, "running");
    assert.match(m.doing?.text ?? "", /Bot's computer/);
    assert.equal(m.startedBy?.appId, "app_grok");
    const [cmd] = (await r.call("/inbox", { key })).json.commands as InboxCommand[];
    assert.equal(cmd.kind, "start");
    if (cmd.kind !== "start") return;
    assert.equal(mirrorId(computerId, cmd.threadId), id, "the ids line up");
    assert.match(cmd.threadId, /^th_[0-9a-f]{16}$/);
    assert.deepEqual({ text: cmd.text, repo: cmd.repo, folder: cmd.folder, agent: cmd.agent, branch: cmd.branch }, { text: "Reproduce CVE-2026-1234 safely", repo: "https://github.com/me/tide-tables.git", folder: "tide-tables", agent: "opencode:deepseek-chat", branch: undefined });
    // That app reaches its mirror: it sees it, reads it, messages it (to the computer's inbox), and waits on it.
    assert.ok(JSON.stringify(await outside.call("liner_sessions", {}, { appId: "app_grok" })).includes(id));
    assert.equal((await outside.call("liner_read", { session: id }, { appId: "app_grok" })).isError, undefined);
    // Another app, or none, doesn't.
    assert.equal((await outside.call("liner_read", { session: id }, { appId: "app_other" })).isError, true);
    assert.ok(!JSON.stringify(await outside.call("liner_sessions", {}, { appId: "app_other" })).includes(id));
    // When its push comes, the same mirror fills.
    await r.call("/events", { key, body: { threads: [remoteThread(cmd.threadId, { title: "Reproduce CVE" })], events: [{ seq: 1, event: { type: "item", threadId: cmd.threadId, item: text("it_1", "cloned") } }] } });
    assert.equal(r.store.thread(id).startedBy?.appId, "app_grok", "kept as the app's");
    assert.ok(r.store.timeline(id).some((x) => x.id === "it_1"));
  } finally {
    await r.close();
  }
});

test("A start for a computer not heard from in a while says it waits for it to wake, and a local or file origin never goes", async () => {
  let now = 1_000_000;
  const r = await rig({ now: () => now });
  try {
    const { computerId, key } = await r.pairOne();
    now += 3 * 60_000;
    gitProject(r, "/Users/me/secret-repo");
    r.store.setSettings({ appSessionsOn: computerId });
    const { Outside } = await import("../src/outside-tools.ts");
    const outside = new Outside(r.store, { call: async () => null } as never);
    outside.computers = r.computers;
    const res = await outside.call("liner_start", { project: "Tide tables", message: "go", agent: "my-agent" }, { appId: "app_grok" });
    const id = /Started (\S+)/.exec((res.content[0] as { text: string }).text)![1];
    assert.match(r.store.thread(id).doing?.text ?? "", /Waiting for Bot's computer to wake/);
    const [cmd] = (await r.call("/inbox", { key })).json.commands as InboxCommand[];
    assert.ok(cmd.kind === "start" && cmd.repo === undefined && cmd.agent === undefined, "no local path, and no agent that isn't provider:model");
  } finally {
    await r.close();
  }
});

test("A project's ssh origin goes to the computer without a password written into it, as an https one does", async () => {
  const { originOf } = await import("../src/outside-tools.ts");
  const r = await rig();
  try {
    const dir = gitProject(r, "ssh://git:hunter2-secret@git.example.com:2222/me/tide-tables.git");
    const got = await originOf(dir);
    assert.ok(got && !got.includes("hunter2-secret"), got);
    assert.equal(got, "ssh://git@git.example.com:2222/me/tide-tables.git");
    assert.equal(await originOf(gitProject(r, "git@github.com:me/tide-tables.git")), "git@github.com:me/tide-tables.git");
  } finally {
    await r.close();
  }
});

test("With apps' sessions on this Mac (or not picked), liner_start starts here as before", async () => {
  const r = await rig();
  try {
    await r.pairOne();
    gitProject(r, "https://github.com/me/tide-tables.git");
    const { Outside } = await import("../src/outside-tools.ts");
    const made: string[] = [];
    const outside = new Outside(r.store, { call: async (m: string, p: { projectId?: string }) => (made.push(m), m === "thread.create" ? { id: "th_local", projectId: p.projectId, turns: 0 } : null) } as never);
    outside.computers = r.computers;
    await outside.call("liner_start", { project: "Tide tables", message: "go" }, { appId: "app_grok" });
    assert.deepEqual(made, ["thread.create", "thread.send"]);
  } finally {
    await r.close();
  }
});

test("Asked each time: with no where, nothing starts and the app is told to ask; its where then picks the place", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne("Grok Bot box");
    gitProject(r, "https://github.com/me/tide-tables.git");
    const { call } = await withApi(r);
    await call("settings.save", { appSessionsOn: "ask" });
    const { Outside } = await import("../src/outside-tools.ts");
    const made: string[] = [];
    const outside = new Outside(r.store, { call: async (m: string, p: { projectId?: string }) => (made.push(m), m === "thread.create" ? { id: "th_local", projectId: p.projectId, turns: 0 } : null) } as never);
    outside.computers = r.computers;
    const asked = await outside.call("liner_start", { project: "Tide tables", message: "go" }, { appId: "app_grok" });
    assert.equal(asked.isError, undefined, "a normal answer, not an error");
    assert.match((asked.content[0] as { text: string }).text, /^The person wants to be asked where each session runs\. Ask them: on their Mac, or on Grok Bot box\?.*Then call liner_start again with where\.$/s);
    assert.deepEqual(made, []);
    assert.deepEqual((await r.call("/inbox", { key })).json.commands, []);
    // Their answer, by the computer's name in any case: it goes there.
    const there = await outside.call("liner_start", { project: "Tide tables", message: "go", where: "grok bot BOX" }, { appId: "app_grok" });
    assert.match((there.content[0] as { text: string }).text, /on Grok Bot box/);
    assert.equal(((await r.call("/inbox", { key })).json.commands as InboxCommand[])[0].kind, "start");
    // Or here.
    await outside.call("liner_start", { project: "Tide tables", message: "go", where: "mac" }, { appId: "app_grok" });
    assert.deepEqual(made, ["thread.create", "thread.send"]);
    assert.equal((await outside.call("liner_start", { project: "Tide tables", message: "go", where: "the moon" }, { appId: "app_grok" })).isError, true);
    // The last computer forgotten: asking would only ever say this Mac.
    r.computers.forget(computerId);
    assert.equal(r.store.settings.appSessionsOn, "mac");
  } finally {
    await r.close();
  }
});

test("A fixed place stays fixed: a where naming another is refused, one naming the same goes", async () => {
  const r = await rig();
  try {
    const { computerId } = await r.pairOne("Grok Bot box");
    gitProject(r, "https://github.com/me/tide-tables.git");
    const { Outside } = await import("../src/outside-tools.ts");
    const made: string[] = [];
    const outside = new Outside(r.store, { call: async (m: string, p: { projectId?: string }) => (made.push(m), m === "thread.create" ? { id: "th_local", projectId: p.projectId, turns: 0 } : null) } as never);
    outside.computers = r.computers;
    r.store.setSettings({ appSessionsOn: computerId });
    const no = await outside.call("liner_start", { project: "Tide tables", message: "go", where: "mac" }, { appId: "app_grok" });
    assert.equal(no.isError, true);
    assert.equal((no.content[0] as { text: string }).text, "The person set apps' sessions to run on Grok Bot box; ask them to change it in Settings › Computers and devices.");
    assert.equal((await outside.call("liner_start", { project: "Tide tables", message: "go", where: computerId }, { appId: "app_grok" })).isError, undefined);
    r.store.setSettings({ appSessionsOn: "mac" });
    const no2 = await outside.call("liner_start", { project: "Tide tables", message: "go", where: "Grok Bot box" }, { appId: "app_grok" });
    assert.equal((no2.content[0] as { text: string }).text, "The person set apps' sessions to run on their Mac; ask them to change it in Settings › Computers and devices.");
    assert.deepEqual(made, []);
  } finally {
    await r.close();
  }
});

/** A stand-in package: bytes and their SHA-256. */
function fakePack() {
  const file = join(temp(), "liner-code-headless.tgz");
  const bytes = Buffer.from(Array.from({ length: 70_000 }, (_, i) => (i * 7) % 251));
  writeFileSync(file, bytes);
  return { file, bytes, sha: createHash("sha256").update(bytes).digest("hex") };
}

test("This Liner Code hands out its headless package to a live pairing code, without using the code up", async () => {
  const p = fakePack();
  const r = await rig({ pack: p.file });
  try {
    const pairing = r.computers.pair();
    assert.equal(pairing.message, `Install Liner Code headless and pair it with my Liner Code (the code works once, for 10 minutes):\n\nnpm install -g --omit=optional "${pairing.to}/package/${pairing.code}/liner-code-headless.tgz" && liner start --pair ${pairing.code} --to ${pairing.to}\n\nThen run \`liner help --bot\` to learn the rest.`);
    const res = await fetch(`http://127.0.0.1:${r.l.port}${COMPUTERS_PATH}/package/${pairing.code}/liner-code-headless.tgz`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/gzip");
    assert.equal(res.headers.get("content-length"), String(p.bytes.length));
    assert.equal(res.headers.get("x-liner-sha256"), p.sha);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(p.bytes));
    assert.equal((await fetch(`http://127.0.0.1:${r.l.port}${COMPUTERS_PATH}/package/ZZZZ-ZZZZ/liner-code-headless.tgz`)).status, 403);
    // The code still pairs.
    assert.equal((await r.call("/pair", { body: { code: pairing.code, name: "x", facts: FACTS } })).status, 200);
    // It counts with /pair's tries.
    let last = 0;
    for (let i = 0; i < PAIR_RATE; i++) last = (await fetch(`http://127.0.0.1:${r.l.port}${COMPUTERS_PATH}/package/ZZZZ-ZZZZ/liner-code-headless.tgz`)).status;
    assert.equal(last, 429);
  } finally {
    await r.close();
  }
});

test("A paired computer fetches the package with its key, and its config says this Liner Code's version and the package's SHA-256", async () => {
  const p = fakePack();
  const r = await rig({ pack: p.file });
  try {
    const { key } = await r.pairOne();
    // A pack written over the file while the engine runs: what goes out is still what the size and hash say.
    writeFileSync(p.file, Buffer.concat([p.bytes, Buffer.from("more bytes from a newer pack")]));
    assert.equal((await fetch(`http://127.0.0.1:${r.l.port}${COMPUTERS_PATH}/package/liner-code-headless.tgz`)).status, 401);
    const res = await fetch(`http://127.0.0.1:${r.l.port}${COMPUTERS_PATH}/package/liner-code-headless.tgz`, { headers: { authorization: `Bearer ${key}` } });
    assert.equal(res.status, 200);
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(p.bytes));
    const cfg = (await r.call("/config", { key })).json as ComputerConfig;
    assert.equal(cfg.version, VERSION);
    assert.equal(cfg.packageSha256, p.sha);
  } finally {
    await r.close();
  }
});

test("With no package to hand out, the route says so and the pairing message asks for the file, saying why", async () => {
  const r = await rig();
  try {
    const pairing = r.computers.pair();
    const res = await r.call(`/package/${pairing.code}/liner-code-headless.tgz`);
    assert.equal(res.status, 404);
    assert.match(res.json.error, /no headless package/);
    assert.match(pairing.message, /from the file I sent you/);
    assert.match(pairing.message, /built without `npm run headless:pack`/);
    const { key } = await r.pairOne();
    assert.equal(((await r.call("/config", { key })).json as ComputerConfig).packageSha256, undefined);
  } finally {
    await r.close();
  }
});

test("The package is found beside the bundled engine, in dist/ from source, or where LINER_HEADLESS_PACK says", () => {
  const p = fakePack();
  assert.equal(packageFile({ LINER_HEADLESS_PACK: p.file }), p.file);
  assert.equal(packageFile({ LINER_HEADLESS_PACK: join(temp(), "none.tgz") }), undefined);
  const fromSource = join(import.meta.dirname, "..", "..", "dist", `liner-code-headless-${VERSION}.tgz`);
  assert.equal(packageFile({}), existsSync(fromSource) ? fromSource : undefined);
});

test("A computer hears when this Liner Code's package changed since its last config: one config command at start, none when it's the same", async () => {
  const p = fakePack();
  const home = temp();
  const r = await rig({ home, pack: p.file });
  let key = "";
  try {
    ({ key } = await r.pairOne());
    await r.call("/config", { key });
    r.computers.flush();
  } finally {
    await r.close();
  }
  // The same package after a restart: nothing to say.
  const same = await rig({ home, pack: p.file });
  try {
    assert.deepEqual((await same.call("/inbox", { key })).json.commands, []);
  } finally {
    await same.close();
  }
  // Another package (an update): one config command, and only one however often it's seen.
  const other = join(temp(), "newer.tgz");
  writeFileSync(other, Buffer.concat([p.bytes, Buffer.from("newer")]));
  const next = await rig({ home, pack: other });
  try {
    await next.call("/events", { key, body: { events: [] } });
    const cmds = (await next.call("/inbox", { key })).json.commands as InboxCommand[];
    assert.deepEqual(cmds.map((x) => x.kind), ["config"]);
    // Once it has read the config, nothing more.
    await next.call("/config", { key });
    await next.call("/inbox/ack", { key, body: { ids: cmds.map((x) => x.id) } });
    await next.call("/events", { key, body: { events: [] } });
    assert.deepEqual((await next.call("/inbox", { key })).json.commands, []);
  } finally {
    await next.close();
  }
});

test("A mirror says why its session failed, that its turns come back empty, and when a limited one tries again, as its computer pushed it", async () => {
  const r = await rig();
  try {
    const { computerId, key } = await r.pairOne();
    const problem = { kind: "runner", message: "OpenCode's server exited unexpectedly (exit code 3).", exitCode: 3, stderr: "Error: database is locked", at: 5 };
    const pushed = (seq: number, t: Thread) => r.call("/events", { key, body: { facts: FACTS, threads: [t], events: [{ seq, event: { type: "item", threadId: t.id, item: text(`it_${seq}`, "x") } }] } });
    assert.equal((await pushed(1, remoteThread("th_p", { status: "error", problem: problem as never }))).status, 200);
    const id = mirrorId(computerId, "th_p");
    assert.deepEqual(r.store.thread(id).problem, problem);
    await pushed(2, remoteThread("th_p", { status: "done", problem: undefined, emptyTurns: 2 }));
    assert.equal(r.store.thread(id).emptyTurns, 2, "a change of these alone reaches the mirror");
    assert.equal(r.store.thread(id).problem, undefined);
    await pushed(3, remoteThread("th_p", { status: "limited", emptyTurns: undefined, retry: { at: 9, n: 2, of: 6 } }));
    assert.deepEqual(r.store.thread(id).retry, { at: 9, n: 2, of: 6 });
    // A kind the Mac doesn't know is read as unknown, and an overlong message is cut.
    await pushed(4, remoteThread("th_p", { status: "error", problem: { kind: "weird", message: "x".repeat(5000), at: 1 } as never }));
    assert.equal(r.store.thread(id).problem?.kind, "unknown");
    assert.equal(r.store.thread(id).problem?.message.length, 1000);
  } finally {
    await r.close();
  }
});
