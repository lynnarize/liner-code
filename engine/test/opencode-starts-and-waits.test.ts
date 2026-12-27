/*
  What a session on OpenCode's server does while it waits: Stop as the server or its tools are still coming up, a provider that
  asks for minutes before the next try, and a subagent that writes a long report. The server is a stand-in. Run with
  `node --test engine/test/opencode-starts-and-waits.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { STUCK_MS } from "../../contracts/src/index.ts";
import { BOT_RETRY_WAIT_MAX, NoV2Server, OpenCodeDaemon, OpenCodeServerSession } from "../src/providers/opencode-server.ts";
import { ResumeFailed, type OpenOptions, type ProviderSession, type ToolUpdate, type TurnSink, type TurnText } from "../src/providers/types.ts";
import { baseOpts, mockOpenCode, recorder, settled, tick, until } from "./opencode-v2-mock.ts";

/** A session whose Liner tools come up only once `up` is called, on a stand-in server that keeps what is on it. */
async function slow(extra: Partial<OpenOptions> = {}, o: { server?: () => Promise<void>; fallback?: (x: OpenOptions) => ProviderSession; resume?: number } = {}) {
  const mock = await mockOpenCode();
  const daemon = await OpenCodeDaemon.connect(mock.url, mock.password);
  let ready = false;
  const on = new Set<string>();
  const ask = daemon.request.bind(daemon);
  daemon.request = (async (method: string, path: string, body?: unknown, signal?: AbortSignal) => {
    const r = await ask(method, path, body, signal);
    const mcp = /^\/api\/experimental\/mcp\/([^?]+)/.exec(path)?.[1];
    if (mcp) return method === "PUT" ? on.add(mcp) : on.delete(mcp), { status: 200, text: "" };
    if (method === "GET" && path.startsWith("/api/mcp?")) return { status: 200, text: "", data: { data: [...on].map((name) => ({ name, status: { status: ready ? "connected" : "pending" } })) } };
    if (method === "PUT" && /\/instructions\//.test(path)) return { status: 204, text: "" };
    if (method === "GET" && /^\/api\/session\/ses_old$/.test(path)) return { status: o.resume ?? 200, text: "", data: { data: { id: "ses_old", permissions: [] } } };
    return r;
  }) as typeof daemon.request;
  const s = new OpenCodeServerSession(baseOpts(mkdtempSync(join(tmpdir(), "lc-oc-wait-")), { access: "read", chat: true, soul: "You are Keel.", mcp: { command: "node", args: ["mcp.ts"], env: {} }, ...extra }), async () => (await o.server?.(), daemon), o.fallback);
  s.reconcileMs = 0;
  s.settleMs = 0;
  const held = () => ({ sessions: (daemon as unknown as { sessions: Map<string, unknown> }).sessions.size, names: (daemon as unknown as { mcpHolds: Map<string, number> }).mcpHolds.size, addons: daemon.addonsIn((s as unknown as { o: OpenOptions }).o.cwd).length, setting: (daemon as unknown as { setting: number }).setting, servers: on.size });
  const made = () => mock.requests.filter((r) => r.method === "POST" && r.path === "/api/session").length;
  const send = (text: string, signal = new AbortController().signal, sink: TurnSink = recorder().sink) => s.turn(text, sink, signal, [], { own: text });
  const done = async () => {
    ready = true;
    s.close();
    daemon.shutdown();
    await mock.close();
  };
  return { mock, daemon, s, held, made, send, up: () => (ready = true), done };
}
/** A recorder that keeps the ids its turn is told too. */
function told() {
  const ids: string[] = [];
  const r = recorder();
  return { ...r, ids, sink: { ...r.sink, session: (id: string) => void ids.push(id) } as TurnSink };
}

test("Stop while OpenCode's tools are still coming up ends the turn at once, and the next message goes on the same session with the stopped words ahead of it", async () => {
  const x = await slow();
  try {
    const stop = new AbortController();
    const first = x.send("Watch the build", stop.signal);
    await until(() => x.held().servers === 1, "its tools are on their way");
    stop.abort();
    const at = Date.now();
    assert.equal(await settled(first), "ok");
    assert.ok(Date.now() - at < 200, `the turn ended ${Date.now() - at} ms after Stop`);
    assert.deepEqual(x.mock.prompts(), []);
    const next = told();
    const second = x.send("and tell me at noon", undefined, next.sink);
    await tick(100);
    assert.deepEqual([x.mock.prompts().length, x.made()], [0, 0], "it waits for the start under way");
    x.up();
    assert.equal(await settled(second), "ok");
    assert.equal(x.made(), 1, "one session, made once");
    assert.equal(x.held().sessions, 1);
    assert.match(x.mock.prompts()[0], /<earlier>\nWatch the build\n<\/earlier>\n\nand tell me at noon$/);
    assert.equal(next.ids.length > 0 && next.ids.every((id) => id === next.ids[0]), true, "and the turn is told which session it is");
    assert.equal(await settled(x.send("thanks")), "ok");
    assert.equal(x.mock.prompts()[1], "thanks", "said once");
  } finally {
    await x.done();
  }
});

test("A session OpenCode was given nothing in is named to nobody, so it isn't picked up again as if it knew the conversation", async () => {
  const x = await slow({ chat: undefined, mcp: undefined });
  const ask = x.daemon.request;
  let saved = true;
  x.daemon.request = (async (method: string, path: string, ...rest: never[]) => (saved && path.startsWith("/api/config") ? { status: 200, text: "", data: [{ type: "document", info: { policies: [{ action: "experimental.permission.save", effect: "allow", resource: "*" }] } }] } : (ask as (m: string, p: string, ...r: never[]) => unknown)(method, path, ...rest))) as typeof ask;
  try {
    const first = told();
    await assert.rejects(x.send("Watch the build", undefined, first.sink), /approvals saved in OpenCode/);
    assert.deepEqual([first.ids, x.made()], [[], 1]);
    saved = false;
    const second = told();
    assert.equal(await settled(x.send("Watch the build", undefined, second.sink)), "ok");
    assert.equal(second.ids.length, 1, "once something goes to it, it is");
  } finally {
    await x.done();
  }
});

test("Stop while OpenCode's server itself starts ends the turn at once", async () => {
  let start!: () => void;
  const x = await slow({}, { server: () => new Promise<void>((r) => (start = r)) });
  try {
    const stop = new AbortController();
    const first = x.send("Watch the build", stop.signal);
    await until(() => Boolean(start), "it starts");
    stop.abort();
    const at = Date.now();
    assert.equal(await settled(first), "ok");
    assert.ok(Date.now() - at < 200, `the turn ended ${Date.now() - at} ms after Stop`);
  } finally {
    start();
    await x.done();
  }
});

test("A session closed while it was being put on OpenCode's server leaves nothing there, so the server can end when nobody uses it", async () => {
  const x = await slow({ chat: undefined, connections: [{ name: "notes", stdio: { command: "node", args: ["notes.ts"] } }] as unknown as OpenOptions["connections"] });
  try {
    const stop = new AbortController();
    const { sink, ids } = told();
    const first = x.send("Watch the build", stop.signal, sink);
    await until(() => x.held().servers === 1, "its tools are on their way");
    stop.abort();
    await Promise.race([first, tick(100)]);
    // As the runtime closes one whose turn didn't end, or whose thread went.
    x.s.close();
    x.up();
    await until(() => x.held().setting === 0 && x.held().servers === 0, "the start is over, and its servers are taken off");
    assert.deepEqual(x.held(), { sessions: 0, names: 0, addons: 0, setting: 0, servers: 0 });
    assert.deepEqual(ids, [], "and is named to nobody, so nothing picks it up again");
    await assert.rejects(x.send("again"), /was closed/);
  } finally {
    await x.done();
  }
});

test("A session closed while it was being put on OpenCode's server is over only once its tools are off it, so the thread's next one keeps its own of the same name", async () => {
  const x = await slow({ chat: undefined });
  const next = new OpenCodeServerSession((x.s as unknown as { o: OpenOptions }).o, async () => x.daemon);
  try {
    const stop = new AbortController();
    const first = x.send("Watch the build", stop.signal);
    await until(() => x.held().servers === 1, "its tools are on their way");
    stop.abort();
    await first;
    const at = Date.now();
    await x.s.close();
    assert.ok(Date.now() - at < 2000, `it didn't wait for tools nobody needs any more: ${Date.now() - at} ms`);
    assert.deepEqual([x.held().names, x.held().setting], [0, 0], "it is off the server as its close ends");
    x.up();
    next.reconcileMs = 0;
    next.settleMs = 0;
    assert.equal(await settled(next.turn("and tell me at noon", recorder().sink, new AbortController().signal)), "ok");
    await tick(50);
    assert.deepEqual([x.held().names, x.held().servers], [1, 1], "the next one's are there");
  } finally {
    next.close();
    await x.done();
  }
});

test("A conversation OpenCode couldn't pick up while a stopped turn waited is said to the next turn, which is given the conversation so far", async () => {
  const x = await slow({ resume: "ses_old" }, { resume: 404 });
  try {
    const stop = new AbortController();
    const first = x.send("Watch the build", stop.signal);
    await until(() => x.held().servers === 1, "its tools are on their way");
    stop.abort();
    await first;
    x.up();
    await tick(250);
    await assert.rejects(x.send("and tell me at noon"), ResumeFailed);
    // The runtime sends it again with the conversation, which has the stopped words.
    assert.equal(await settled(x.send("the conversation so far, and tell me at noon")), "ok");
    assert.deepEqual(x.mock.prompts(), ["the conversation so far, and tell me at noon"]);
  } finally {
    await x.done();
  }
});

test("An older OpenCode found while a stopped turn waited is given the stopped words with the next message", async () => {
  const heard: { text: string; own?: string }[] = [];
  let start!: () => void;
  const starting = new Promise<void>((r) => (start = r));
  const x = await slow({ chat: undefined }, {
    server: async () => (await starting, Promise.reject(new NoV2Server("no server here"))),
    fallback: () => ({ close() {}, turn: async (text: string, _s: TurnSink, _a: AbortSignal, _f?: string[], said?: TurnText) => void heard.push({ text, own: said?.own }) }),
  });
  try {
    const stop = new AbortController();
    const first = x.send("Watch the build", stop.signal);
    await tick(30);
    stop.abort();
    await first;
    start();
    assert.equal(await settled(x.send("and tell me at noon")), "ok");
    assert.equal(await settled(x.send("thanks")), "ok");
    assert.match(heard[0].text, /<earlier>\nWatch the build\n<\/earlier>\n\nand tell me at noon$/);
    assert.equal(heard[0].own, "Watch the build\n\nand tell me at noon");
    assert.deepEqual(heard[1], { text: "thanks", own: "thanks" });
  } finally {
    await x.done();
  }
});

/** One turn in which the provider asks to wait `ms` before try `attempt`: what was said, and whether the turn still goes. */
async function waited(ms: number, extra: Partial<OpenOptions>, attempt = 1, error: Record<string, unknown> = { status: 429, message: "Rate limit reached" }) {
  const x = await slow(extra);
  x.up();
  const said: { limited: { m: string; until?: number }[]; notices: string[] } = { limited: [], notices: [] };
  const sink = { ...recorder().sink, limited: (m: string, until?: number) => void said.limited.push({ m, until }), notice: (m: string) => void said.notices.push(m) } as TurnSink;
  let sid = "";
  x.mock.hooks.prompt = (id, _b, res) => {
    sid = id;
    x.mock.json(res, 200, { data: { id: "m1" } });
    x.mock.emit("session.execution.started", { sessionID: id });
    x.mock.emit("session.retry.scheduled", { sessionID: id, attempt, at: Date.now() + ms, error });
    return true;
  };
  const turn = x.send("go", undefined, sink);
  const over = await Promise.race([turn.then(() => true), tick(300).then(() => false)]);
  if (!over) x.mock.emit("session.execution.succeeded", { sessionID: sid });
  await settled(turn);
  await x.done();
  return { ...said, over };
}

test("A bot's turn ends as out of usage when its provider asks for longer than a silent turn is given, so its backup goes on", async () => {
  assert.ok(BOT_RETRY_WAIT_MAX < STUCK_MS, "before the turn would count as stuck");
  const at = Date.now() + 9 * 60_000;
  const r = await waited(9 * 60_000, {});
  assert.equal(r.over, true);
  assert.equal(r.limited.length, 1);
  assert.ok(Math.abs(r.limited[0].until! - at) < 5000, "until the time the provider named");
  assert.equal((await waited(9 * 60_000, { chat: undefined, botWork: true })).limited.length, 1, "its work's too");
  // A session of the person's sits it out, and is told so.
  const own = await waited(9 * 60_000, { chat: undefined });
  assert.deepEqual([own.over, own.limited, own.notices], [false, [], ["OpenCode waits 9 minutes before it tries again: Rate limit reached"]]);
  assert.equal((await waited(11 * 60_000, { chat: undefined })).limited.length, 1, "up to ten minutes");
});

test("A wait of minutes before OpenCode's next try is said at the first one, and a short one isn't", async () => {
  const three = await waited(3 * 60_000, {});
  assert.deepEqual([three.over, three.limited, three.notices], [false, [], ["OpenCode waits 3 minutes before it tries again: Rate limit reached"]]);
  assert.deepEqual((await waited(10_000, {})).notices, []);
  assert.deepEqual((await waited(10_000, {}, 2)).notices, ["OpenCode is retrying (attempt 2): Rate limit reached"]);
});

test("While an OpenCode subagent writes its report its row isn't sent for every word, and the report is whole at the end", async () => {
  const x = await slow({ chat: undefined });
  x.up();
  const rows: ToolUpdate[] = [];
  let writing = -1;
  const sink = { ...recorder().sink, tool: (u: ToolUpdate) => void (u.agent && rows.push(u)) } as TurnSink;
  const WORDS = 1000;
  x.mock.hooks.prompt = (sid, _b, res) => {
    const { mock } = x;
    const kid = { sessionID: "ses_kid" };
    mock.json(res, 200, { data: { id: "m1" } });
    mock.emit("session.execution.started", { sessionID: sid });
    mock.emit("session.created", { ...kid, parentID: sid, title: "look" });
    for (let i = 0; i < 40; i++) mock.emit("session.tool.called", { ...kid, id: `c${i}`, name: "read", input: { filePath: `/x/${i}` } });
    void (async () => {
      await until(() => rows.length >= 40, "its steps are drawn");
      writing = rows.length;
      for (let i = 0; i < WORDS; i++) mock.emit("session.text.delta", { ...kid, delta: "word " });
      await until(() => rows.length > writing, "it writes");
      mock.emit("session.tool.called", { ...kid, id: "more", name: "read", input: { filePath: "/x/more" } });
      mock.emit("session.text.delta", { ...kid, delta: "the end" });
      mock.emit("session.execution.succeeded", kid);
      mock.emit("session.execution.succeeded", { sessionID: sid });
    })();
    return true;
  };
  try {
    assert.equal(await settled(x.send("go", undefined, sink), 5000), "ok");
    const nows = rows.slice(writing).map((u) => u.agent?.now);
    assert.ok(rows.length < 60, `${rows.length} rows for ${WORDS} pieces of text`);
    assert.equal(nows.filter((n) => n === "Writing its report").length, 2, `once as it begins and once more after another step: ${nows.join(" | ")}`);
    const report = rows.at(-1)?.agent?.report ?? "";
    assert.match(report, /word the end$/);
    assert.equal(report.split("word").length - 1, WORDS);
  } finally {
    await x.done();
  }
});
