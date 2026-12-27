/*
  A bot's chat on the two tools it runs on: Claude Code opens it in its default mode with no edits, plan mode, shell, agents,
  schedules, worktrees or question tool of its own and no suggested next message; Codex opens it in its read-only sandbox
  with no agents of its own. Both are given the job as their instructions on a new conversation and on a resumed one. Stand-in
  tools record what they were started with. Run with `node --test engine/test/bots-drivers.test.ts`.
*/
import { testHome } from "./claude-sdk-stand-in.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { claude, CHAT_DENIED, sdk } from "../src/providers/claude.ts";
import { chatOnly } from "../src/bot-words.ts";
import { codex } from "../src/providers/codex.ts";
import { CodexServerSession } from "../src/providers/codex-server.ts";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";
import { opts, recorder, result, standIn, until } from "./claude-sdk-stand-in.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const SOUL = "You are Keel, a bot in Liner Code.\n\n## Your job\n\nWatch the tests.";
const sink = { text() {}, reasoning() {}, tool() {}, plan() {}, approve: async () => ({ allow: false }), ask: async () => null, propose: async () => ({ approve: false }), usage() {}, session() {}, notice() {}, error() {}, limited() {} } as unknown as TurnSink;

test("Claude Code opens a bot's chat in its default mode, with no edits, plan mode, shell, agents, schedules, worktrees or question tool, and the job as its instructions on a new and a resumed conversation", async () => {
  const saved = sdk.query;
  let options: Record<string, unknown> = {};
  sdk.query = (({ options: o }: { options: Record<string, unknown> }) => {
    options = o;
    return { async *[Symbol.asyncIterator]() {}, initializationResult: async () => ({}), interrupt: async () => {}, setPermissionMode: async () => {}, setMcpServers: async () => ({ errors: {} }), return: async () => ({ done: true, value: undefined }) };
  }) as unknown as typeof sdk.query;
  const open = async (more: Partial<OpenOptions>) => {
    options = {};
    const s = claude.open({ home: testHome, cwd: tmpdir(), model: "claude-opus-5-5", effort: "", access: "read", soul: SOUL, guard: true, env: { PATH: "" }, ...more } as OpenOptions);
    void s.turn("hello", sink, new AbortController().signal).catch(() => {});
    for (let i = 0; i < 100 && !options.cwd; i++) await tick();
    s.close();
    return options;
  };
  try {
    for (const resume of [undefined, "s-1"]) {
      const chat = await open({ chat: true, resume });
      assert.equal(chat.permissionMode, "default", "not plan mode, which Read only otherwise is");
      for (const tool of ["Edit", "Write", "MultiEdit", "NotebookEdit", "EnterPlanMode", "ExitPlanMode", "Bash", "Task", "Agent", "Workflow", "CronCreate", "CronDelete", "CronList", "ScheduleWakeup", "EnterWorktree", "ExitWorktree", "RemoteTrigger", "AskUserQuestion"]) assert.ok((chat.disallowedTools as string[]).includes(tool), tool);
      assert.equal(chat.promptSuggestions, undefined);
      // Not kept from the first message (snapshot): Claude Code would go on with the job, the language and the rules as they were then.
      assert.deepEqual(chat.systemPrompt, { type: "preset", preset: "claude_code", append: SOUL, snapshot: false }, "the job, on a new and a resumed conversation");
      assert.equal(chat.resume, resume);
    }
    const mcp = { command: "node", args: ["mcp.ts"], env: {} };
    const tools = async (more: Partial<OpenOptions>) => ((await open({ mcp, ...more })).mcpServers as Record<string, { alwaysLoad?: boolean }>).liner;
    assert.equal((await tools({ chat: true })).alwaysLoad, true, "its tools are in the first prompt, not behind Claude Code's tool search");
    assert.equal((await tools({})).alwaysLoad, undefined, "any other session's stay as Claude Code has them");
    // The person's own servers aren't started for a chat that may use none of them; its work has them, as any session does.
    assert.deepEqual([(await open({ mcp, chat: true })).strictMcpConfig, (await open({ mcp, botWork: true })).strictMcpConfig], [true, undefined]);
    assert.ok(CHAT_DENIED.includes("Bash"));
    // A session at Read only that isn't a chat is as it was.
    const read = await open({});
    assert.notEqual(read.permissionMode, "default");
    assert.equal(read.disallowedTools, undefined);
    assert.equal(read.promptSuggestions, true);
  } finally {
    sdk.query = saved;
  }
});

test("Claude Code's own schedules, wakes, memory, reminders and findings report stay off in a bot's chat, a group chat, a seat and a bot's work, and stay as they were in any other session", async () => {
  const saved = sdk.query;
  let options: Record<string, unknown> = {};
  sdk.query = (({ options: o }: { options: Record<string, unknown> }) => {
    options = o;
    return { async *[Symbol.asyncIterator]() {}, initializationResult: async () => ({}), interrupt: async () => {}, setPermissionMode: async () => {}, setMcpServers: async () => ({ errors: {} }), return: async () => ({ done: true, value: undefined }) };
  }) as unknown as typeof sdk.query;
  const open = async (more: Partial<OpenOptions>) => {
    options = {};
    const s = claude.open({ home: testHome, cwd: tmpdir(), model: "claude-opus-5-5", effort: "", access: "auto", soul: SOUL, guard: true, env: { PATH: "" }, ...more } as OpenOptions);
    void s.turn("hello", sink, new AbortController().signal).catch(() => {});
    for (let i = 0; i < 100 && !options.cwd; i++) await tick();
    s.close();
    return options;
  };
  try {
    for (const [what, more] of [["a bot's chat", { chat: true, access: "read" }], ["a group chat", { chat: true, room: true, access: "read" }], ["a seat", { chat: true, seat: true, access: "read" }], ["a bot's work", { botWork: true }]] as const) {
      const o = await open(more);
      for (const tool of ["CronCreate", "CronDelete", "CronList", "ScheduleWakeup", "RemoteTrigger", "ReportFindings"]) assert.ok((o.disallowedTools as string[]).includes(tool), `${what}: ${tool}`);
      const env = o.env as Record<string, string>;
      assert.equal(env.CLAUDE_CODE_DISABLE_AUTO_MEMORY, "1", what);
      assert.equal(env.CLAUDE_CODE_SILENT_TURN_REMINDER, "0", what);
      assert.equal(env.CLAUDE_CODE_TODO_REMINDER_MODE, "off", what);
      const settings = o.settings as { env?: Record<string, string>; skillOverrides?: Record<string, string> };
      assert.deepEqual(settings.skillOverrides, { schedule: "off", loop: "off" }, what);
      assert.equal(settings.env?.CLAUDE_CODE_DISABLE_AUTO_MEMORY, "1", `${what}: before the person's own settings too`);
    }
    const work = await open({ botWork: true });
    assert.ok(!(work.disallowedTools as string[]).includes("Bash"), "a bot's work is an ordinary session otherwise");
    const plain = await open({});
    assert.equal(plain.disallowedTools, undefined);
    assert.equal((plain.env as Record<string, string>).CLAUDE_CODE_DISABLE_AUTO_MEMORY, undefined);
    assert.equal((plain.settings as { skillOverrides?: unknown }).skillOverrides, undefined);
  } finally {
    sdk.query = saved;
  }
});

test("In a bot's chat Claude Code may not search the disk or the web, and reads only the files the person attached, whatever its level would let by", async () => {
  for (const tool of ["Glob", "Grep", "LS", "NotebookRead", "WebFetch", "WebSearch"]) assert.ok(CHAT_DENIED.includes(tool), tool);
  assert.ok(!CHAT_DENIED.includes("Read"), "Read stays, for the person's attachments");
  const { made, restore } = standIn();
  try {
    const attached = mkdtempSync(join(tmpdir(), "lc-bots-attached-"));
    const home = mkdtempSync(join(tmpdir(), "lc-bots-home-"));
    const s = claude.open(opts({ cwd: home, access: "read", chat: true, dirs: [attached], env: { PATH: "", CLAUDE_CONFIG_DIR: mkdtempSync(join(tmpdir(), "lc-cfg-")) } }));
    // The recorder allows every card it is shown: a step that reached one would go.
    const { sink } = recorder();
    const going = s.turn("go", sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "the message went");
    const ask = made[0].options.canUseTool as (n: string, i: Record<string, unknown>, o: Record<string, unknown>) => Promise<{ behavior: string; message?: string }>;
    const o = () => ({ signal: new AbortController().signal, toolUseID: "u" });
    assert.equal((await ask("Read", { file_path: join(attached, "notes.txt") }, o())).behavior, "allow", "an attached file reads");
    for (const [name, input] of [["Read", { file_path: "/etc/hosts" }], ["Read", { file_path: join(home, "..", "memory.json") }], ["WebFetch", { url: "https://example.com" }], ["Glob", { pattern: "**" }], ["mcp__other__read", {}]] as const) {
      const r = await ask(name, input, o());
      assert.equal(r.behavior, "deny", name);
      assert.match(r.message ?? "", /only talks/, name);
    }
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await going;
    s.close();
  } finally {
    restore();
  }
});

test("In a bot's chat a read outside the person's attachments is refused before any rule of the person's own could let it by", async () => {
  for (const tool of ["ListMcpResourcesTool", "ReadMcpResourceTool", "ReadMcpResourceDirTool"]) assert.ok(CHAT_DENIED.includes(tool), tool);
  const { made, restore } = standIn();
  try {
    const attached = mkdtempSync(join(tmpdir(), "lc-bots-attached-"));
    const config = mkdtempSync(join(tmpdir(), "lc-cfg-"));
    const hook = async (more: Partial<OpenOptions>) => {
      const at = made.length;
      const s = claude.open(opts({ cwd: mkdtempSync(join(tmpdir(), "lc-bots-home-")), access: "read", dirs: [attached], resume: "s-1", env: { PATH: "", CLAUDE_CONFIG_DIR: config }, ...more }));
      const going = s.turn("go", recorder().sink, new AbortController().signal);
      await until(() => made[at]?.sent.length === 1, "the message went");
      const { PreToolUse } = made[at].options.hooks as { PreToolUse: { hooks: ((i: unknown, id: string, o: unknown) => Promise<{ hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } }>)[] }[] };
      return {
        // What Claude Code is told before it looks at its own rules, by whichever hook says anything.
        say: async (tool_name: string, tool_input: Record<string, unknown>) => {
          for (const h of PreToolUse.flatMap((x) => x.hooks)) {
            const r = (await h({ hook_event_name: "PreToolUse", tool_name, tool_input, tool_use_id: "u" }, "u", { signal: new AbortController().signal })).hookSpecificOutput;
            if (r) return r;
          }
          return undefined;
        },
        end: async () => {
          made[at].emit(result({ user_message_uuids: [made[at].sent[0].uuid] }));
          await going;
          s.close();
        },
      };
    };
    const chat = await hook({ chat: true });
    for (const [name, input] of [["Read", { file_path: "/Users/someone/Documents/private.txt" }], ["Read", { file_path: join(attached, "..", "memory.json") }], ["Read", { file_path: join(config, "projects", "p", "s-2", "tool-results", "a.txt") }], ["Read", { file_path: join(config, "projects", "p", "s-1", "tool-results", "..", "..", "s-2.jsonl") }], ["ReadMcpResourceTool", { server: "mail", uri: "mail://1" }], ["ListMcpResourcesTool", {}]] as const) {
      const r = await chat.say(name, input);
      assert.equal(r?.permissionDecision, "deny", `${name} ${JSON.stringify(input)}`);
      assert.match(r?.permissionDecisionReason ?? "", /only talks/);
    }
    assert.equal(await chat.say("Read", { file_path: join(attached, "notes.txt") }), undefined, "an attached file is left to be read");
    assert.equal(await chat.say("Read", { file_path: join(config, "projects", "p", "s-1", "tool-results", "a.txt") }), undefined, "and so is an answer of its own tools that Claude Code saved as too long");
    await chat.end();
    const read = await hook({});
    assert.equal(await read.say("Read", { file_path: "/Users/someone/Documents/private.txt" }), undefined, "any other session at Read only reads as its own rules say");
    await read.end();
  } finally {
    restore();
  }
});

test("In a group chat Claude Code's refusal points the lead to group_plan and the person's Start, never to bot_work, which isn't there", async () => {
  const { made, restore } = standIn();
  try {
    const home = mkdtempSync(join(tmpdir(), "lc-groups-home-"));
    const said = async (more: Partial<OpenOptions>) => {
      const s = claude.open(opts({ cwd: home, access: "read", chat: true, ...more, env: { PATH: "", CLAUDE_CONFIG_DIR: mkdtempSync(join(tmpdir(), "lc-cfg-")) } }));
      const { sink } = recorder();
      const at = made.length;
      const going = s.turn("go", sink, new AbortController().signal);
      await until(() => made[at]?.sent.length === 1, "the message went");
      const ask = made[at].options.canUseTool as (n: string, i: Record<string, unknown>, o: Record<string, unknown>) => Promise<{ behavior: string; message?: string }>;
      const r = await ask("Glob", { pattern: "**" }, { signal: new AbortController().signal, toolUseID: "u" });
      made[at].emit(result({ user_message_uuids: [made[at].sent[0].uuid] }));
      await going;
      s.close();
      assert.equal(r.behavior, "deny");
      return r.message ?? "";
    };
    const room = await said({ room: true });
    assert.match(room, /group_plan/);
    assert.match(room, /nothing starts until the person presses Start/);
    assert.doesNotMatch(room, /bot_work/);
    assert.match(await said({}), /start work there with bot_work/, "a bot's own chat is told as before");
  } finally {
    restore();
  }
});

test("A plan the tool proposes in a group chat is turned down with the group's way, and in a bot's own chat with bot_work", () => {
  assert.match(chatOnly(true, "plan"), /no plan to approve here\. Make or change the plan with group_plan: nothing starts until the person presses Start\./);
  assert.doesNotMatch(chatOnly(true, "plan"), /bot_work/);
  assert.match(chatOnly(false, "plan"), /start the work with bot_work/);
});

test("Codex has no web search in a bot's chat, through its app server and through exec", async () => {
  const fake = fakeServer();
  const s = new CodexServerSession({ cwd: tmpdir(), model: "default", effort: "", access: "read", soul: SOUL, guard: true, chat: true, env: { ...process.env, LINER_BIN_CODEX: fake.file } } as OpenOptions);
  await s.turn("hello", sink, new AbortController().signal);
  await s.close();
  const opened = fake.read().find((m) => m.method === "thread/start")!;
  assert.equal((opened.params!.config as Record<string, unknown>).web_search, "disabled");
  const dir = mkdtempSync(join(tmpdir(), "lc-bots-exec-"));
  const file = join(dir, "codex");
  const log = join(dir, "args");
  writeFileSync(file, `#!/usr/bin/env node
require("fs").writeFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)));
process.stdin.resume();
process.stdin.on("end", () => process.stdout.write(JSON.stringify({ type: "thread.started", thread_id: "t" }) + "\\n"));
`, { mode: 0o755 });
  const e = codex.open({ cwd: tmpdir(), model: "default", effort: "", access: "read", soul: SOUL, guard: true, chat: true, env: { ...process.env, LINER_BIN_CODEX: file } } as OpenOptions);
  await e.turn("hello", sink, new AbortController().signal);
  e.close();
  assert.ok((JSON.parse(readFileSync(log, "utf8")) as string[]).includes(`web_search="disabled"`));
});

test("A bot's chat on Codex is offered none of the person's own servers, apps, plugins or Codex's memory: only the bot's own tools", async () => {
  const mine = { mail: { command: "mail-mcp" }, files: { url: "https://files.example" }, "my.notes": { command: "notes" }, liner: { command: "theirs" } };
  const mcp = { command: "node", args: ["mcp.ts"], env: { A: "1" } };
  const open = async (more: Partial<OpenOptions>, servers: unknown = mine) => {
    const fake = fakeServer({ mcp_servers: servers });
    const s = new CodexServerSession({ cwd: tmpdir(), model: "default", effort: "", access: "read", soul: SOUL, guard: true, mcp, env: { ...process.env, LINER_BIN_CODEX: fake.file }, ...more } as OpenOptions);
    try {
      await s.turn("hello", sink, new AbortController().signal);
    } finally {
      await s.close();
    }
    return fake.read().find((m) => m.method === "thread/start" || m.method === "thread/resume")!.params!.config as Record<string, unknown>;
  };
  for (const resume of [undefined, "t-9"]) {
    const config = await open({ chat: true, resume });
    const { liner, ...others } = config.mcp_servers as Record<string, Record<string, unknown>>;
    assert.deepEqual(others, { mail: { enabled: false }, files: { enabled: false }, "my.notes": { enabled: false } }, "each off by its name, one with a dot in it too");
    assert.deepEqual([liner.command, liner.args, liner.env, liner.default_tools_approval_mode, liner.enabled], ["node", ["mcp.ts"], { A: "1" }, "approve", undefined], "the bot's own are there");
    assert.ok(!Object.keys(config).some((k) => k.startsWith("mcp_servers.")), "said one way, not two that Codex would take one over the other");
    for (const f of ["apps", "plugins", "memories"]) assert.equal(config[`features.${f}`], false, f);
  }
  assert.deepEqual(Object.keys((await open({ chat: true }, {})).mcp_servers as object), ["liner"], "with none of the person's it is the same");
  // One that can't say them (an old Codex) opens no chat, in words.
  await assert.rejects(open({ chat: true }, "unsaid"), /^Error: Codex didn't say which MCP servers of yours it has, .* nothing was sent\./);
  const plain = await open({});
  assert.equal(plain.mcp_servers, undefined, "any other session has the person's servers");
  assert.equal(plain["mcp_servers.liner.command"], "node");
  assert.ok(!Object.keys(plain).some((k) => /^features\.(apps|plugins|memories)$/.test(k)));
});

test("Through exec a bot's chat has the servers of the person's config.toml off too", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-bots-exec-"));
  const file = join(dir, "codex");
  const log = join(dir, "args");
  mkdirSync(join(dir, "home"));
  writeFileSync(join(dir, "home", "config.toml"), `model = "gpt-6"\n[mcp_servers.mail]\ncommand = "mail"\n[mcp_servers.mail.env]\nA = "1"\n[mcp_servers."my.files"]\nurl = "https://files.example"\n[mcp_servers.liner]\ncommand = "theirs"\n`);
  writeFileSync(file, `#!/usr/bin/env node
require("fs").writeFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)));
process.stdin.resume();
process.stdin.on("end", () => process.stdout.write(JSON.stringify({ type: "thread.started", thread_id: "t" }) + "\\n"));
`, { mode: 0o755 });
  const args = async (chat?: true) => {
    const s = codex.open({ cwd: tmpdir(), model: "default", effort: "", access: "read", soul: SOUL, guard: true, chat, mcp: { command: "node", args: ["mcp.ts"], env: {} }, env: { ...process.env, CODEX_HOME: join(dir, "home"), LINER_BIN_CODEX: file } } as OpenOptions);
    await s.turn("hello", sink, new AbortController().signal);
    s.close();
    return JSON.parse(readFileSync(log, "utf8")) as string[];
  };
  const off = [`mcp_servers={ mail = { enabled = false }, "my.files" = { enabled = false } }`, "features.apps=false", "features.plugins=false", "features.memories=false"];
  const chat = await args(true);
  for (const x of off) assert.equal(chat.filter((a) => a === x).length, 1, `${x}\n${chat.join("\n")}`);
  // Codex takes a table given after them in the place of the bot's own.
  assert.ok(chat.indexOf(off[0]) < chat.findIndex((a) => a.startsWith("mcp_servers.liner.")), "ahead of the bot's own server");
  const plain = await args();
  for (const x of off) assert.ok(!plain.includes(x), x);
});

/** A stand-in Codex app server that logs what it is sent and ends each turn at once. `config`: what it says its settings are (config/read). */
function fakeServer(config: unknown = {}) {
  const dir = mkdtempSync(join(tmpdir(), "lc-bots-codex-"));
  const file = join(dir, "codex");
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  writeFileSync(file, `#!/usr/bin/env node
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(m) + "\\n");
    switch (m.method) {
      case "initialize": send({ id: m.id, result: {} }); break;
      case "config/read": send(${JSON.stringify(config).includes('"unsaid"')} ? { id: m.id, error: { code: -32600, message: "unknown method" } } : { id: m.id, result: { config: ${JSON.stringify(config)} } }); break;
      case "thread/start": send({ id: m.id, result: { thread: { id: "t-1" } } }); break;
      case "thread/resume": send({ id: m.id, result: { thread: { id: m.params.threadId } } }); break;
      case "turn/start":
        send({ id: m.id, result: { turn: { id: "turn-1" } } });
        setTimeout(() => send({ method: "turn/completed", params: { threadId: m.params.threadId, turn: { id: "turn-1", status: "completed" } } }), 20);
        break;
      default: if (m.id !== undefined) send({ id: m.id, result: {} });
    }
  }
});
`, { mode: 0o755 });
  return { file, read: () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { method?: string; params?: Record<string, unknown> }) };
}

test("Codex's app server opens a bot's chat read-only with no agents of its own, and gives it the job on a new and a resumed thread", async () => {
  for (const resume of [undefined, "t-9"]) {
    const fake = fakeServer();
    const s = new CodexServerSession({ cwd: tmpdir(), model: "default", effort: "", access: "read", soul: SOUL, guard: true, chat: true, resume, env: { ...process.env, LINER_BIN_CODEX: fake.file } } as OpenOptions);
    await s.turn("hello", sink, new AbortController().signal);
    await s.close();
    const opened = fake.read().find((m) => m.method === "thread/start" || m.method === "thread/resume")!;
    assert.equal(opened.method, resume ? "thread/resume" : "thread/start");
    assert.equal(opened.params!.developerInstructions, SOUL);
    const config = opened.params!.config as Record<string, unknown>;
    assert.equal(config["agents.enabled"], false);
    assert.equal(config["features.multi_agent"], false);
    assert.equal(config["features.shell_tool"], false, "no shell either, as on Claude Code");
    assert.equal(config["features.unified_exec"], false);
    assert.equal(config["features.view_image"], false, "nor a picture it opens from the disk by itself");
    assert.equal(opened.params!.approvalPolicy, "never");
    assert.ok(opened.params!.sandbox === "read-only" || /read/i.test(String(opened.params!.permissions)), JSON.stringify(opened.params));
  }
});

test("A question of Codex's own in a bot's chat gets no card and no answer, as a bot asks with bot_ask, and is still asked in any other session", async () => {
  for (const chat of [true, undefined]) {
    const s = new CodexServerSession({ cwd: tmpdir(), model: "default", effort: "", access: "read", soul: SOUL, guard: true, chat, env: { ...process.env, LINER_BIN_CODEX: "/nonexistent" } } as OpenOptions);
    let cards = 0;
    // Asked straight of the driver, as Codex's request in the middle of a turn is.
    const inside = s as unknown as { sink: TurnSink; signal: AbortSignal; onRequest: (m: string, p: unknown) => Promise<{ answers: Record<string, { answers: string[] }> }> };
    inside.sink = { ...sink, ask: async () => (cards++, { "Which?": "This" }) } as unknown as TurnSink;
    inside.signal = new AbortController().signal;
    const said = await inside.onRequest("item/tool/requestUserInput", { questions: [{ id: "q", header: "Q", question: "Which?", options: null }] });
    assert.deepEqual([cards, said.answers], chat ? [0, {}] : [1, { q: { answers: ["This"] } }]);
    await s.close();
  }
});

test("Codex through exec gives a bot's chat the job and no agents of its own, on a new and a resumed thread", async () => {
  for (const resume of [undefined, "t-9"]) {
    const dir = mkdtempSync(join(tmpdir(), "lc-bots-exec-"));
    const file = join(dir, "codex");
    const log = join(dir, "args");
    writeFileSync(file, `#!/usr/bin/env node
require("fs").writeFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)));
process.stdin.resume();
process.stdin.on("end", () => process.stdout.write(JSON.stringify({ type: "thread.started", thread_id: "t" }) + "\\n"));
`, { mode: 0o755 });
    const s = codex.open({ cwd: tmpdir(), model: "default", effort: "", access: "read", soul: SOUL, guard: true, chat: true, resume, env: { ...process.env, LINER_BIN_CODEX: file } } as OpenOptions);
    await s.turn("hello", sink, new AbortController().signal);
    s.close();
    const args = JSON.parse(readFileSync(log, "utf8")) as string[];
    if (resume) assert.deepEqual(args.slice(0, 2), ["exec", "resume"]);
    assert.ok(args.includes(`developer_instructions=${JSON.stringify(SOUL)}`), args.join(" "));
    assert.ok(args.includes("agents.enabled=false") && args.includes("features.multi_agent=false"));
    assert.ok(args.includes("features.shell_tool=false") && args.includes("features.unified_exec=false") && args.includes("features.view_image=false"));
    assert.ok(args.includes(`sandbox_mode="read-only"`));
  }
});
