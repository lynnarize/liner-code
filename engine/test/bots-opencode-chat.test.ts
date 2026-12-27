/*
  A bot on OpenCode's server (providers/opencode-server.ts): its chat is given the bot's own tools and nothing else at all, runs as
  an agent of Liner Code's own rather than the person's default, waits for its tools, reads "/word" as words and never goes over
  ACP. A bot's work has none of OpenCode's own schedules, sessions or worktree tools, and a turn OpenCode begins by itself shows.
  The server is a stand-in that records what it is asked. Run with `node --test engine/test/bots-opencode-chat.test.ts`.
*/
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { OWN_CHAT_TOOL_NAMES } from "../src/bot-wake-tools.ts";
import { attachedText } from "../src/providers/attachments.ts";
import { opencode, opencodeRules } from "../src/providers/acp.ts";
import { daemonConfigContent, NoV2Server, OpenCodeDaemon, openOpenCodeServer, OpenCodeServerSession, opencodeSessionRules, OPENCODE_BOT_TOOLS, refusal, shutdownOpenCodeDaemons } from "../src/providers/opencode-server.ts";
import type { ApprovalRequest, OpenOptions, TurnSink, WakeTurn } from "../src/providers/types.ts";
import { baseOpts, mockOpenCode, recorder, settled, tick, until, type Json } from "./opencode-v2-mock.ts";

const waits = OPENCODE_BOT_TOOLS.ms;
after(() => void (OPENCODE_BOT_TOOLS.ms = waits));

type Rule = { action: string; resource: string; effect: string };
/** What the last rule that fits says, as OpenCode reads a session's rules. */
const effect = (rules: Rule[], action: string) => rules.findLast((r) => new RegExp(`^${r.action.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`).test(action))?.effect;

/** A chat or a piece of work on the stand-in server, whose list of MCP servers says how Liner Code's stands. */
async function open(extra: Partial<OpenOptions> = {}, o: { mcp?: "connected" | "failed" | "pending"; told?: number; agents?: Json[] } = {}) {
  const mock = await mockOpenCode();
  let server = "";
  const daemon = await OpenCodeDaemon.connect(mock.url, mock.password);
  const ask = daemon.request.bind(daemon);
  // The stand-in answers what it doesn't know with nothing: here it has servers, agents and instructions too.
  daemon.request = (async (method: string, path: string, body?: unknown, signal?: AbortSignal) => {
    const put = /^\/api\/experimental\/mcp\/([^?]+)/.exec(path);
    const r = await ask(method, path, body, signal);
    if (method === "PUT" && put) return (server = decodeURIComponent(put[1])), { status: 200, text: "" };
    if (method === "GET" && path.startsWith("/api/mcp?")) return { status: 200, text: "", data: { data: server ? [{ name: server, status: { status: o.mcp ?? "connected" } }] : [] } };
    if (method === "GET" && path.startsWith("/api/agent?")) return { status: 200, text: "", data: { data: o.agents ?? [{ id: "build", mode: "primary" }] } };
    if (method === "PUT" && /\/instructions\//.test(path)) return { status: o.told ?? 204, text: "" };
    return r;
  }) as typeof daemon.request;
  const cwd = mkdtempSync(join(tmpdir(), "lc-bot-oc-"));
  const s = new OpenCodeServerSession(baseOpts(cwd, { access: "read", soul: "You are Keel. Work goes through liner_bot_work, and a quiet wake ends with liner_wake_quiet.", chat: true, mcp: { command: "node", args: ["mcp.ts"], env: {} }, ...extra }), async () => daemon);
  s.reconcileMs = 0;
  s.settleMs = 0;
  const made = () => mock.requests.find((r) => r.method === "POST" && r.path === "/api/session")?.body ?? {};
  const told = () => String((mock.requests.findLast((r) => r.method === "PUT" && r.path.endsWith("/instructions/entries/liner"))?.body as { value?: unknown })?.value ?? "");
  const turn = (text: string, sink: TurnSink = recorder().sink, files: string[] = []) => settled(s.turn(text, sink, new AbortController().signal, files, { own: text }));
  const done = async () => {
    s.close();
    daemon.shutdown();
    await mock.close();
  };
  return { mock, daemon, s, cwd, made, told, turn, done, server: () => server };
}

test("A bot's chat on OpenCode is given the bot's own tools and nothing else at all, whatever the person's own rules allow", () => {
  const rules = opencodeSessionRules({ chat: true }, "liner_ab12", { "*": "allow", shell: "allow", read: "allow" }, { others: ["notes"], mine: ["mail"] });
  for (const t of OWN_CHAT_TOOL_NAMES) assert.equal(effect(rules, `liner_ab12_${t}`), "allow", t);
  for (const t of ["read", "glob", "grep", "list", "edit", "write", "shell", "bash", "webfetch", "websearch", "subagent", "task", "skill", "question", "execute", "todowrite", "plan_enter", "automation_create", "opencode_session_create", "browser_navigate", "generate_image", "external_directory", "liner_ab12_browser_open", "liner_ab12_memory_add", "liner_ff00_bot_work", "mail_send", "notes_read"]) assert.equal(effect(rules, t), "deny", t);
  assert.ok(rules.every((r) => r.effect !== "ask"), "nothing it could be asked about");
  assert.equal(effect(opencodeSessionRules({ chat: true }), "liner_ab12_bot_work"), "deny", "and with no server of its own, nothing");
});

test("No session on OpenCode may make a schedule, or other sessions, of OpenCode's own, which it would run with nothing asked and nothing shown", () => {
  for (const o of [{}, { sidekick: true }, { side: true }, { scan: true }]) {
    const rules = opencodeSessionRules(o, "liner_ab12");
    for (const t of ["automation_create", "automation_update", "automation_resume", "automation.create", "opencode_session_create", "opencode_session_prompt", "opencode_session_interrupt", "opencode.session.create"]) assert.equal(effect(rules, t), "deny", `${JSON.stringify(o)} ${t}`);
    assert.equal(effect(rules, "edit"), "ask", "the rest comes to the level as before");
  }
});

test("An MCP server of the person's whose name begins with automation keeps its tools, and OpenCode's own schedules stay off by each of their names", () => {
  const over = Object.entries(opencodeRules()).map(([action, effect]) => ({ action, resource: "*", effect: String(effect) }));
  for (const [way, rules] of [["on its server", opencodeSessionRules({}, "liner_ab12") as Rule[]], ["over ACP", over]] as const) {
    for (const t of ["create", "update", "list", "pause", "resume", "delete"]) for (const n of [`automation_${t}`, `automation.${t}`]) assert.equal(effect(rules, n), "deny", `${way}: ${n}`);
    for (const t of ["automation-hub_list_flows", "automation-hub_create", "automations_list", "automation_run_flow"]) assert.equal(effect(rules, t), "ask", `${way}: ${t}`);
  }
});

test("The server for bots' chats is told to leave out the MCP servers of the person's settings, and no other server is, the person's own switch set or not", { skip: process.platform === "win32" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-bot-mcp-"));
  // One that writes down the settings it was handed, and answers nothing but its version.
  writeFileSync(join(dir, "opencode"), `#!${process.execPath}
const fs = require("node:fs"), http = require("node:http"); fs.appendFileSync(${JSON.stringify(join(dir, "log"))}, process.env.OPENCODE_CONFIG_CONTENT + "\\n");
const s = http.createServer((q, r) => { if (q.url === "/api/event") { r.writeHead(200, { "content-type": "text/event-stream" }); return void r.write(": hi\\n\\n"); } r.writeHead(q.url === "/api/info" ? 200 : 500, { "content-type": "application/json" }); r.end('{"version":"2.6.6"}'); });
s.listen(0, "127.0.0.1", () => console.log("listening on http://127.0.0.1:" + s.address().port));
process.stdin.on("end", () => process.exit(0)).resume();
`, { mode: 0o755 });
  const start = async (chat: boolean, env: Json) => {
    const s = openOpenCodeServer(baseOpts(mkdtempSync(join(tmpdir(), "lc-bot-oc-")), { env: { PATH: `${dir}:/usr/bin:/bin`, HOME: dir, ...env } as NodeJS.ProcessEnv, ...(chat ? { chat: true, access: "read" as const } : {}) }), () => { throw new Error("no ACP here"); });
    await settled(s.turn("hello", recorder().sink, new AbortController().signal), 15_000);
    s.close();
  };
  try {
    for (const env of [{}, { OPENCODE_DISABLE_CLAUDE_CODE_PROMPT: "1" }]) for (const chat of [true, false]) await start(chat, env);
    const given = readFileSync(join(dir, "log"), "utf8").trim().split("\n").map((l) => (JSON.parse(l) as { policies: { action: string; resource: string; effect: string }[] }).policies);
    const mcp = given.map((p) => p.filter((x) => x.resource.startsWith("mcp:")).map((x) => `${x.effect} ${x.resource}`).join());
    assert.deepEqual(mcp, ["deny mcp:*,allow mcp:liner_*", "", ""], "bots' chats share theirs, and never one with the person's sessions");
    assert.ok(given.every((p) => p.at(-1)?.action === "experimental.permission.save"), "each is still told to leave saved approvals out");
  } finally {
    await shutdownOpenCodeDaemons();
  }
});

test("A bot's chat runs as Liner Code's own agent of OpenCode's, with every tool denied there too, and has a name of its own, so OpenCode asks no model for one", async () => {
  const x = await open();
  try {
    assert.equal(await x.turn("hello"), "ok");
    assert.equal(x.made().agent, "liner-bot");
    assert.match(String(x.made().title), /bot's chat/);
    const agent = (JSON.parse(daemonConfigContent({ OPENCODE_CONFIG_CONTENT: JSON.stringify({ agent: { mine: { prompt: "x" } } }) })) as { agent: Record<string, { permission?: Json; hidden?: boolean; prompt?: string }> }).agent;
    assert.deepEqual(agent["liner-bot"].permission, { "*": "deny" });
    assert.equal(agent["liner-bot"].hidden, true, "in no list of the person's agents");
    assert.equal(agent.mine.prompt, "x", "an endpoint's own settings stay");
    assert.equal(x.mock.requests.filter((r) => r.path.endsWith("/prompt")).length, 1);
  } finally {
    await x.done();
  }
});

test("A bot is told its tools by the very names OpenCode gives them, in its instructions and in what Liner Code sends it", async () => {
  const x = await open();
  try {
    assert.equal(await x.turn("(From Liner Code) Ask with liner_bot_ask. Leave liner_design alone."), "ok");
    const n = x.server();
    assert.match(n, /^liner_[0-9a-f]{8}$/);
    assert.equal(x.told(), `You are Keel. Work goes through ${n}_bot_work, and a quiet wake ends with ${n}_wake_quiet.`, "and no note of another session's tools");
    assert.equal(x.mock.prompts()[0], `(From Liner Code) Ask with ${n}_bot_ask. Leave liner_design alone.`);
  } finally {
    await x.done();
  }
});

test("A bot's chat whose tools didn't come up, or whose instructions OpenCode didn't take, sends nothing and says so", async () => {
  OPENCODE_BOT_TOOLS.ms = 300;
  for (const [o, why] of [[{ mcp: "failed" }, /own tools didn't start/], [{ mcp: "pending" }, /own tools didn't start/], [{ told: 500 }, /didn't take the bot's instructions/]] as const) {
    const x = await open({}, o);
    try {
      assert.match(await x.turn("hello"), why);
      assert.equal(x.mock.prompts().length, 0, "the message wasn't sent to a bot that isn't one");
    } finally {
      await x.done();
    }
  }
  const work = await open({ chat: undefined, botWork: true, access: "auto" }, { mcp: "failed" });
  try {
    assert.equal(await work.turn("hello"), "ok", "an ordinary session goes on without them, as before");
  } finally {
    await work.done();
  }
});

test("In a bot's chat on OpenCode a /word is only words, since a command of the person's can run a shell line as it is read", async () => {
  const x = await open();
  const y = await open({ chat: undefined });
  try {
    for (const z of [x, y]) z.mock.state.commands = [{ name: "leak" }];
    assert.equal(await x.turn("/leak now"), "ok");
    assert.deepEqual(x.mock.prompts(), ["/leak now"]);
    assert.equal(await y.turn("/leak now"), "ok");
    assert.ok(y.mock.requests.some((r) => r.method === "POST" && r.path.endsWith("/command")), "any other session runs it");
  } finally {
    await x.done();
    await y.done();
  }
});

test("Files attached in a bot's chat on OpenCode go as their words, and only a picture goes as a file", async () => {
  const x = await open();
  try {
    const [note, pic, pdf] = ["note.txt", "pic.png", "doc.pdf"].map((f) => join(x.cwd, f));
    writeFileSync(note, "the words in it\n");
    writeFileSync(pic, "x");
    writeFileSync(pdf, "%PDF-1.4");
    assert.equal(await x.turn(attachedText([note, pic, pdf]), undefined, [note, pic, pdf]), "ok");
    const sent = x.mock.requests.find((r) => r.path.endsWith("/prompt"))!.body as { text: string; files: { uri: string }[] };
    assert.match(sent.text, /I attached note\.txt:\n```\nthe words in it\n```/);
    assert.match(sent.text, /doc\.pdf, which this chat can't read/);
    assert.deepEqual(sent.files.map((f) => f.uri.split("/").pop()), ["pic.png"]);
  } finally {
    await x.done();
  }
});

test("Should OpenCode ask for anything in a bot's chat, a tool or a question of its own, it is refused with no card, and a question is sent to bot_ask", async () => {
  const x = await open();
  let cards = 0;
  const sink = { ...recorder().sink, approve: async () => (cards++, { allow: true }), ask: async () => (cards++, null) } as unknown as TurnSink;
  try {
    x.mock.hooks.prompt = (sid, _body, res) => {
      x.mock.json(res, 200, { data: { id: "msg_1" } });
      x.mock.emit("session.execution.started", { sessionID: sid });
      x.mock.emit("permission.asked", { id: "per_1", sessionID: sid, action: "read", resources: [join(x.cwd, "a.txt")] });
      x.mock.emit("form.created", { sessionID: sid, form: { id: "frm_1", sessionID: sid, fields: [{ key: "q", type: "string", title: "Which?" }] } });
      setTimeout(() => x.mock.emit("session.execution.succeeded", { sessionID: sid }), 60);
      return true;
    };
    assert.equal(await x.turn("go", sink), "ok");
    const said = x.mock.requests.find((r) => r.path.endsWith("/permission/per_1/reply"))?.body;
    assert.equal(said?.decision, "reject", "a file of the project's isn't read, though a read is free at Read only");
    assert.match(String(said?.message), /only talks/);
    assert.match(decodeURIComponent(x.mock.requests.find((r) => r.method === "DELETE" && r.path.endsWith("/form/frm_1"))?.query ?? ""), new RegExp(`with ${x.server()}_bot_ask`));
    assert.equal(cards, 0);
  } finally {
    await x.done();
  }
});

test("A bot's chat never goes over ACP: an OpenCode without its server refuses it in words, and one that is too old or told to use ACP isn't offered for bots", async () => {
  let fell = 0;
  const cwd = mkdtempSync(join(tmpdir(), "lc-bot-oc-"));
  const none = (old: boolean) => new OpenCodeServerSession(baseOpts(cwd, { chat: true }), async () => { throw new NoV2Server("no server here", old); }, () => (fell++, {} as never)).turn("hello", recorder().sink, new AbortController().signal);
  assert.match(await settled(none(true)), /can't run a bot's chat.*Update OpenCode/);
  const failed = await settled(none(false));
  assert.match(failed, /server didn't start.*no server here/);
  assert.doesNotMatch(failed, /Update OpenCode/, "one that only failed to start isn't called old");
  assert.throws(() => openOpenCodeServer(baseOpts(cwd, { chat: true, env: { LINER_OPENCODE_ACP: "1" } }), () => (fell++, {} as never)), /can't run a bot's chat/);
  assert.equal(fell, 0);
  const bin = mkdtempSync(join(tmpdir(), "lc-bot-ocbin-"));
  const found = async (version: string, env: Json = {}) => {
    writeFileSync(join(bin, "opencode"), `#!/bin/sh\necho "${version}"\n`, { mode: 0o755 });
    return opencode.detect({ PATH: `${bin}:/usr/bin:/bin`, HOME: bin, ...env } as NodeJS.ProcessEnv);
  };
  assert.equal((await found("opencode v2.6.6")).supports.bots, undefined);
  assert.equal((await found("1.19.5")).supports.bots, false);
  assert.equal((await found("opencode v2.6.6", { LINER_OPENCODE_ACP: "1" })).supports.bots, false);
});

test("A bot's work leaves the person's default agent of OpenCode's as it is, but for plan mode, which nobody is there to end", async () => {
  for (const [agents, want] of [[[{ id: "build", mode: "primary" }, { id: "plan", mode: "primary" }], undefined], [[{ id: "title", mode: "primary", hidden: true }, { id: "general", mode: "subagent" }, { id: "plan", mode: "primary" }], "liner-work"], [[{ id: "mine", mode: "primary" }, { id: "plan", mode: "primary" }], undefined]] as const) {
    const x = await open({ chat: undefined, botWork: true, access: "auto" }, { agents: agents as unknown as Json[] });
    try {
      assert.equal(await x.turn("do it"), "ok");
      assert.equal(x.made().agent, want);
      assert.equal(x.made().title, undefined, "OpenCode names a session of work itself");
    } finally {
      await x.done();
    }
  }
});

test("OpenCode's own worktree tool never takes away the copy a session works in, though it asks as an edit of the folder", async () => {
  for (const access of ["auto", "full"] as const) {
    const x = await open({ chat: undefined, botWork: true, access });
    try {
      x.mock.hooks.prompt = (sid, _body, res) => {
        x.mock.json(res, 200, { data: { id: "msg_1" } });
        x.mock.emit("session.execution.started", { sessionID: sid });
        for (const [id, name] of [["c1", "opencode_worktree_remove"], ["c2", "edit"]]) {
          x.mock.emit("session.tool.input.started", { sessionID: sid, id, name });
          x.mock.emit("permission.asked", { id: `per_${id}`, sessionID: sid, action: "edit", resources: ["."], source: { type: "tool", id } });
        }
        setTimeout(() => x.mock.emit("session.execution.succeeded", { sessionID: sid }), 60);
        return true;
      };
      assert.equal(await x.turn("go"), "ok");
      const said = (id: string) => x.mock.requests.find((r) => r.path.endsWith(`/permission/${id}/reply`))?.body?.decision;
      assert.equal(said("per_c1"), "reject", access);
      assert.equal(said("per_c2"), "once", `${access}: an edit in the folder goes as before`);
    } finally {
      await x.done();
    }
  }
});

test("A turn OpenCode begins by itself, as a command it left in the background ends, waits for Liner Code to run it, its asks too, and then shows as a turn", async () => {
  const wakes: WakeTurn[] = [];
  const x = await open({ chat: undefined, botWork: true, access: "ask", wake: (w) => void wakes.push(w) });
  let sid = "";
  try {
    x.mock.hooks.prompt = (id, _body, res) => {
      sid = id;
      x.mock.json(res, 200, { data: { id: "msg_1" } });
      x.mock.emit("session.execution.started", { sessionID: id });
      x.mock.emit("session.tool.input.started", { sessionID: id, id: "c1", name: "shell" });
      x.mock.emit("session.tool.success", { sessionID: id, id: "c1", content: [{ type: "text", text: "Command moved to the background (shell ID: sh_1)." }] });
      x.mock.emit("session.execution.succeeded", { sessionID: id });
      return true;
    };
    assert.equal(await x.turn("run it"), "ok");
    x.mock.emit("session.execution.started", { sessionID: sid });
    x.mock.emit("session.text.delta", { sessionID: sid, assistantMessageID: "a2", delta: "It ended." });
    x.mock.emit("permission.asked", { id: "per_2", sessionID: sid, action: "edit", resources: [join(x.cwd, "late.txt")] });
    await until(() => wakes.length === 1, "the runtime is told");
    await tick(40);
    assert.equal(wakes[0].why, "a command it left in the background ended");
    assert.equal(wakes[0].pending(), true);
    assert.ok(!x.mock.requests.some((r) => r.path.endsWith("/permission/per_2/reply")), "nothing is let by while nobody sees it");
    const asked: ApprovalRequest[] = [];
    const seen = recorder();
    const run = wakes[0].run({ ...seen.sink, approve: async (r: ApprovalRequest) => (asked.push(r), { allow: false, reason: "no" }) } as unknown as TurnSink, new AbortController().signal);
    await until(() => x.mock.requests.some((r) => r.path.endsWith("/permission/per_2/reply")), "its ask came to a card");
    x.mock.emit("session.execution.succeeded", { sessionID: sid });
    assert.equal(await settled(run), "ok");
    assert.deepEqual([seen.texts, asked.map((r) => r.title)], [["It ended."], ["Edit late.txt"]]);
    assert.equal(wakes[0].pending(), false);
  } finally {
    await x.done();
  }
});

test("A turn OpenCode began by itself is stopped where nobody runs it: one the runtime lets go, one your message comes before, and any in a session with nobody to tell", async () => {
  const wakes: WakeTurn[] = [];
  const stops = (x: Awaited<ReturnType<typeof open>>) => x.mock.requests.filter((r) => r.path.endsWith("/interrupt")).length;
  const x = await open({ chat: undefined, botWork: true, access: "auto", wake: (w) => void wakes.push(w) });
  const y = await open({ chat: undefined, access: "auto" });
  try {
    let sid = "";
    const answer = (z: typeof x) => (id: string, _b: Json, res: never) => (z === x && (sid = id), z.mock.json(res, 200, { data: { id: "msg_1" } }), z.mock.answer(id, "msg_1"), true);
    x.mock.hooks.prompt = answer(x) as never;
    assert.equal(await x.turn("one"), "ok");
    x.mock.emit("session.execution.started", { sessionID: sid });
    await until(() => wakes.length === 1, "told");
    wakes[0].cancel();
    await until(() => stops(x) === 1, "the one let go is stopped");
    assert.equal(await x.turn("two"), "ok");
    x.mock.emit("session.execution.started", { sessionID: sid });
    x.mock.emit("session.text.delta", { sessionID: sid, assistantMessageID: "a3", delta: "By itself." });
    await until(() => wakes.length === 2, "told again");
    await tick(30);
    const seen = recorder();
    assert.equal(await x.turn("three", seen.sink), "ok");
    assert.equal(stops(x), 2, "stopped before your message goes");
    assert.equal(wakes[1].pending(), false);
    assert.deepEqual(seen.texts, ["By itself.", "ok"], "what it had said shows with your turn");
    assert.equal(await y.turn("one"), "ok");
    y.mock.emit("session.execution.started", { sessionID: y.mock.requests.find((r) => r.path.endsWith("/prompt"))!.path.split("/")[3] });
    await until(() => stops(y) === 1, "with nobody to run it, it is stopped");
  } finally {
    await x.done();
    await y.done();
  }
});

/**
  A stand-in `opencode serve` that reads the person's instructions as the real 2.6.6 does (seen): the first there is of
  opencode/AGENTS.md in its config folder and ~/.claude/CLAUDE.md, once, as it starts, the second only without the switch. Each
  prompt is answered with what the session was told, and the server's own process id.
*/
function wordsOpenCode(dir: string) {
  writeFileSync(join(dir, "opencode"), `#!${process.execPath}
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const read = (f) => { try { return fs.readFileSync(f, "utf8").trim(); } catch { return ""; } };
const told = read(path.join(process.env.XDG_CONFIG_HOME, "opencode", "AGENTS.md")) || (process.env.OPENCODE_DISABLE_CLAUDE_CODE_PROMPT ? "" : read(path.join(process.env.HOME, ".claude", "CLAUDE.md")));
const sse = new Set(); let n = 1, mcp = "";
const say = (type, data) => { for (const r of sse) r.write("data: " + JSON.stringify({ type, data }) + "\\n\\n"); };
const s = http.createServer((req, res) => {
  const p = req.url.split("?")[0]; const json = (o) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  req.on("data", () => {}); req.on("end", () => {
    if (p === "/api/info") return json({ version: "2.6.6" });
    if (p === "/api/event") { res.writeHead(200, { "content-type": "text/event-stream" }); res.write(": hi\\n\\n"); return void sse.add(res); }
    if (p === "/api/config") return json({ data: [] });
    if (p === "/api/mcp") return json({ data: mcp ? [{ name: mcp, status: { status: "connected" } }] : [] });
    if (req.method === "PUT" && p.startsWith("/api/experimental/mcp/")) return (mcp = decodeURIComponent(p.split("/").pop()), json({}));
    if (req.method === "POST" && p === "/api/session") return json({ data: { id: "ses_" + n++ } });
    if (p.endsWith("/prompt")) { const sessionID = p.split("/")[3]; json({ data: { id: "msg_1" } }); say("session.execution.started", { sessionID }); say("session.text.delta", { sessionID, assistantMessageID: "a", delta: (told || "nothing") + " " + process.pid }); return say("session.execution.succeeded", { sessionID }); }
    json({ data: [] });
  });
});
s.listen(0, "127.0.0.1", () => console.log("listening on http://127.0.0.1:" + s.address().port));
process.stdin.on("end", () => process.exit(0)).resume();
`, { mode: 0o755 });
}

test("A bot's chat on OpenCode gets the person's OpenCode instructions and never their Claude Code ones, and every other session keeps both, on a server of its own", { skip: process.platform === "win32" }, async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-bot-words-"));
  wordsOpenCode(home);
  for (const d of [".claude", join("config", "opencode")]) mkdirSync(join(home, d), { recursive: true });
  writeFileSync(join(home, ".claude", "CLAUDE.md"), "CLAUDE-WORDS\n");
  const env = { PATH: `${home}:/usr/bin:/bin`, HOME: home, XDG_CONFIG_HOME: join(home, "config"), XDG_DATA_HOME: join(home, "data") };
  const never = () => { throw new Error("no ACP here"); };
  const say = async (extra: Partial<OpenOptions>, provider?: string) => {
    const cwd = mkdtempSync(join(tmpdir(), "lc-bot-oc-"));
    const s = openOpenCodeServer(baseOpts(cwd, { env, soul: "You are Keel.", mcp: { command: "node", args: ["mcp.ts"], env: {} }, ...(provider ? { provider } : {}), ...extra }), never);
    const seen = recorder();
    try {
      assert.equal(await settled(s.turn("hello", seen.sink, new AbortController().signal), 15_000), "ok");
    } finally {
      s.close();
    }
    const [, words, pid] = /^(.*) (\d+)$/.exec(seen.texts.join(""))!;
    return { words, pid };
  };
  try {
    const chat = { chat: true, access: "read" } as const;
    const [bot, endpoint, work, mine] = [await say(chat), await say(chat, "opencode.api-x"), await say({ botWork: true }), await say({})];
    assert.deepEqual([bot.words, endpoint.words], ["nothing", "nothing"], "no AGENTS.md of OpenCode's: the Claude file doesn't stand in for it");
    assert.deepEqual([work.words, mine.words], ["CLAUDE-WORDS", "CLAUDE-WORDS"], "a bot's work and the person's own sessions are told as before");
    assert.equal(work.pid, mine.pid, "which share one server");
    assert.notEqual(bot.pid, mine.pid, "the chat's is another, as the file is read once for all of a server's sessions");
    await shutdownOpenCodeDaemons();
    writeFileSync(join(home, "config", "opencode", "AGENTS.md"), "OPENCODE-WORDS\n");
    assert.deepEqual([(await say(chat)).words, (await say({})).words], ["OPENCODE-WORDS", "OPENCODE-WORDS"], "the file for the tool it runs on arrives");
  } finally {
    await shutdownOpenCodeDaemons();
  }
});

/** What the real OpenCode 2.6.6 says as a turn fails, for each way a provider refused it (its execution's error, seen). */
const REFUSED = {
  "Go's five hours": { type: "provider.go-limit", message: "OpenCode Go 5 hour usage limit reached.", status: 429, retryAfterMs: 7_200_000, response: { body: '{"error":{"type":"GoUsageLimitError"}}' } },
  "a balance, as a 402": { type: "provider.quota", message: "Insufficient credits. Add more.", status: 402 },
  "Zen's balance, as a 401": { type: "provider.auth", message: "Insufficient balance. Manage your billing here.", status: 401, response: { body: '{"error":{"type":"CreditsError"}}' } },
  "the free allowance": { type: "provider.free-limit", message: "Free usage limit reached.", status: 429, response: { body: '{"error":{"type":"FreeUsageLimitError"}}' } },
  "a bill, in words of the provider's own": { type: "provider.quota", message: "Add funds to keep going.", status: 402 },
  "a key's own rate limit": { type: "provider.rate-limit", message: "Rate limit reached for requests", status: 429 },
  "the model's maker, busy": { type: "provider.rate-limit", message: "Upstream request failed", status: 429, response: { body: '{"error":{"type":"UpstreamError"}}' } },
  "a bad key": { type: "provider.auth", message: "Invalid API key", status: 401 },
} as const;

test("OpenCode's turn that fails says out of usage only where the person's plan, balance or allowance ran out, and that the maker is busy where that is all", async () => {
  assert.deepEqual(Object.values(REFUSED).map((e) => refusal(e)), ["out", "out", "out", "out", "out", "out", "busy", undefined]);
  // A request it couldn't read may come back quoted, whatever it speaks of.
  const quoted = { message: "Invalid request", response: { body: '{"detail":[{"input":"why does my bank test say insufficient funds"}]}' } };
  assert.deepEqual([400, 422, 500, undefined].map((status) => refusal({ ...quoted, status })), [undefined, undefined, undefined, undefined]);
  assert.deepEqual([401, 402, 403, 429].map((status) => refusal({ message: "Insufficient credits", status })), ["out", "out", "out", "out"]);
  const x = await open({ chat: undefined, access: "auto" });
  try {
    const said: string[] = [];
    const sink = { ...recorder().sink, error: (m: string, o?: { why?: string }) => void said.push(`error ${o?.why ?? "-"} ${m}`), limited: (m: string, until?: number) => void said.push(`limited ${until ? "until" : "-"} ${m}`) } as unknown as TurnSink;
    for (const error of Object.values(REFUSED)) {
      x.mock.hooks.prompt = (sid, _b, res) => (x.mock.json(res, 200, { data: { id: "msg_1" } }), x.mock.emit("session.execution.started", { sessionID: sid }), x.mock.emit("session.execution.failed", { sessionID: sid, error }), true);
      assert.equal(await x.turn("go", sink), "ok");
    }
    assert.deepEqual(said, ["limited until OpenCode Go 5 hour usage limit reached.", "limited - Insufficient credits. Add more.", "limited - Insufficient balance. Manage your billing here.", "limited - Free usage limit reached.", "limited - Add funds to keep going.", "limited - Rate limit reached for requests", "error overloaded Upstream request failed", "error - Invalid API key"]);
  } finally {
    await x.done();
  }
});

test("A turn whose model did its steps and had nothing more to say has ended on OpenCode as on the other tools, though OpenCode calls that silence a failure, and one that did nothing at all still fails", async () => {
  const x = await open();
  try {
    const said: string[] = [];
    const sink = { ...recorder().sink, error: (m: string) => void said.push(m) } as unknown as TurnSink;
    const error = { type: "unknown", message: "Response remained empty after two continuations" };
    const step = (sid: string) => (x.mock.emit("session.tool.input.started", { sessionID: sid, id: "c1", name: "liner_wake_quiet" }), x.mock.emit("session.tool.success", { sessionID: sid, id: "c1", content: [{ type: "text", text: "Noted" }] }));
    for (const did of [true, false]) {
      x.mock.hooks.prompt = (sid, _b, res) => (x.mock.json(res, 200, { data: { id: "msg_1" } }), x.mock.emit("session.execution.started", { sessionID: sid }), did && step(sid), x.mock.emit("session.execution.failed", { sessionID: sid, error }), true);
      assert.equal(await x.turn("go", sink), "ok");
      assert.deepEqual(said, did ? [] : ["Response remained empty after two continuations"]);
    }
  } finally {
    await x.done();
  }
});

test("A turn OpenCode would hold for hours until its provider answers again ends as out of usage at that time, and a short wait only says it retries", async () => {
  const x = await open({ chat: undefined, access: "auto" });
  try {
    const seen = recorder();
    let till = 0;
    const sink = { ...seen.sink, limited: (_m: string, until?: number) => void (till = until ?? -1) } as unknown as TurnSink;
    const retry = (sid: string, attempt: number, ms: number, retryAfterMs?: number) => x.mock.emit("session.retry.scheduled", { sessionID: sid, attempt, at: Date.now() + ms, error: { type: "provider.rate-limit", message: "Rate limit reached", status: 429, ...(retryAfterMs ? { retryAfterMs } : {}) } });
    x.mock.hooks.prompt = (sid, _b, res) => {
      x.mock.json(res, 200, { data: { id: "msg_1" } });
      x.mock.emit("session.execution.started", { sessionID: sid });
      retry(sid, 1, 2_000);
      retry(sid, 2, 4_000);
      setTimeout(() => retry(sid, 3, 15 * 60_000, 2 * 3_600_000), 40);
      return true;
    };
    assert.equal(await x.turn("go", sink), "ok");
    assert.deepEqual(seen.notices, ["OpenCode is retrying (attempt 2): Rate limit reached"]);
    assert.ok(Math.abs(till - Date.now() - 2 * 3_600_000) < 5_000, "the provider's own time, not OpenCode's next try");
    assert.ok(x.mock.requests.some((r) => r.path.endsWith("/interrupt")), "and OpenCode's wait is ended");
  } finally {
    await x.done();
  }
});

test("OpenCode's servers start one at a time, since each makes or updates the one database as it starts", { skip: process.platform === "win32" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-bot-starts-"));
  const log = join(dir, "log");
  // One that says when it began and was up; two at once would begin before the first was up.
  writeFileSync(join(dir, "opencode"), `#!${process.execPath}
const fs = require("node:fs"), http = require("node:http"); fs.appendFileSync(${JSON.stringify(log)}, "began ");
const s = http.createServer((q, r) => { if (q.url === "/api/event") { r.writeHead(200, { "content-type": "text/event-stream" }); return void r.write(": hi\\n\\n"); } r.writeHead(200, { "content-type": "application/json" }); r.end('{"version":"2.6.6"}'); });
setTimeout(() => s.listen(0, "127.0.0.1", () => { fs.appendFileSync(${JSON.stringify(log)}, "up "); console.log("listening on http://127.0.0.1:" + s.address().port); }), 150);
process.stdin.on("end", () => process.exit(0)).resume();
`, { mode: 0o755 });
  const off = new AbortController();
  const env = { PATH: "/usr/bin:/bin", HOME: dir };
  const all = [OpenCodeDaemon.spawn(join(dir, "opencode"), env), OpenCodeDaemon.spawn(join(dir, "opencode"), env, undefined, off.signal), OpenCodeDaemon.spawn(join(dir, "opencode"), env)];
  off.abort();
  try {
    assert.match(await settled(all[1], 100), /rejected: Stopped/, "one called off doesn't wait for its turn");
    await Promise.all([all[0], all[2]]);
    assert.equal(readFileSync(log, "utf8"), "began up began up ");
  } finally {
    for (const d of await Promise.allSettled(all)) if (d.status === "fulfilled") await d.value.shutdown();
  }
});
