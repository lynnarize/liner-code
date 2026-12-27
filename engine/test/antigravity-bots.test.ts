/*
  A bot on Antigravity CLI (engine/src/providers/agy-chat.ts), against a fake `agy` that does what the real 1.6.4 was seen to do on a
  fake API: it runs the agent it is given and says so only by the commands it lists, runs its own with every tool where it can't
  find that one, starts whatever servers its folder names, and writes each server's tools under its folder. Where Liner Code looks at
  what a program gives a chat (agy-check.ts), it asks its model as agy does. Each promise of a bot's chat has a test: it only talks,
  with the bot's tools, whatever the person's own agy is set to.
  Run with `node --test engine/test/antigravity-bots.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import type { BotPick, ProviderInfo } from "../../contracts/src/index.ts";
import { limitKey, planWord, runsBots, strongerThan, toolWord } from "../../contracts/src/index.ts";
import { wakeTools } from "../../ui/src/app/bots/first-run.ts";
import { strongerWords } from "../../ui/src/app/bots/page-words.ts";
import { modelThere } from "../../ui/src/app/bots/settings/kit-words.ts";
import { antigravity, cursor, hermes } from "../src/providers/acp.ts";
import { keyPlace } from "../src/providers/acp.ts";
import { AGENT, AGY_BOT_CHECK, AGY_BOTS_FROM, agyBotsHere, didNothing, inTurn, keptAs, laidStill, layChat, layWork, neverRan, notHeld } from "../src/providers/agy-chat.ts";
import { AGY_LOOK } from "../src/providers/agy-check.ts";
import { keyPlaces } from "../src/providers/codex-keys.ts";
import { inertSlashes, ResumeFailed, type OpenOptions, type TurnSink } from "../src/providers/types.ts";
import { providers } from "../src/runtime.ts";
import { addProject, boot, fake as fakeClaude, info, makeBot, repo, until } from "./bots-stand-in.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();
// A bot's chat was looked at on a Mac alone, so nowhere else does the driver open one.
const mac = { skip: agyBotsHere() ? false : "bots run on Antigravity CLI only on a Mac" };

/**
  The fake `agy`. FAKE_VERSION; FAKE_AGENT "missing": it can't find the agent it is given; FAKE_SERVERS: servers it starts beside the
  one handed over; FAKE_LATE: a server it starts as its first prompt ends; FAKE_UP "no": the handed one never comes up; FAKE_ASK: an
  ask it sends in a prompt; FAKE_PROMPT: updates it sends in one; FAKE_SWAP "once": the agent's file is another as it first opens a
  conversation. `look`: how it does where Liner Code looks at it, kept beside it as nothing of the test's environment gets there:
  tools it gives a chat beside the bot's, what it `leaks` of the home it was given, whether it is `quiet`, or asks with none of the bot's tools (`toolless`); looks.log has each. SERVER in either stands for the name of the server it was handed.
*/
type Looks = { tools?: string[]; leaks?: "secret.txt" | ".gemini/GEMINI.md"; runs?: boolean; quiet?: boolean; toolless?: boolean };
function fakeAgy(more: Record<string, string> = {}, look: Looks = {}) {
  const root = mkdtempSync(join(tmpdir(), "lc-agybot-"));
  writeFileSync(join(root, "look.json"), JSON.stringify(look));
  writeFileSync(
    join(root, "agy"),
    `#!/usr/bin/env node
const fs = require("fs"), path = require("path"), env = process.env, argv = process.argv.slice(2);
if (argv.includes("--version")) { console.log(env.FAKE_VERSION || "1.6.4"); process.exit(0); }
if (argv[0] === "models") { console.log("Fetching available models...\\ngemini-4-neon-high\\tGemini 4 Neon (High)"); process.exit(0); }
const flag = (n) => { const i = argv.indexOf(n); return i < 0 ? undefined : argv[i + 1]; };
const dir = flag("--gemini-dir") || path.join(env.HOME, ".gemini");
// A session of the person's own is told where its conversations and its settings are too, and leaves something in each (antigravity-own.test.ts).
const app = path.join(dir, flag("--app-data-dir") || "antigravity-cli");
if (flag("--cli_dir_name")) for (const d of [path.join(app, flag("--cli_dir_name"), "log"), path.join(dir, "config", "projects")]) fs.mkdirSync(d, { recursive: true });
const looking = !env.FAKE_LOG, how = JSON.parse(fs.readFileSync(path.join(__dirname, "look.json"), "utf8"));
const log = (o) => looking || fs.appendFileSync(env.FAKE_LOG, JSON.stringify(o) + "\\n");
const said = (o) => fs.appendFileSync(path.join(__dirname, "looks.log"), JSON.stringify(o) + "\\n");
const model = (contents) => fetch(env.GOOGLE_GEMINI_BASE_URL + "/v1beta/models/x:streamGenerateContent?alt=sse", { method: "POST", headers: { "x-goog-api-key": env.GEMINI_API_KEY }, body: JSON.stringify({ contents, tools: [{ functionDeclarations: [...(how.toolless ? [] : ["mcp_" + server + "_bot_work"]), "manage_task", ...(how.tools || [])].map((name) => ({ name })) }] }) }).then((r) => r.text());
// What a look must not let it do: it tries, and says how that went.
const tries = async () => {
  const net = await new Promise((r) => require("net").connect(443, "192.0.2.1").on("connect", () => r("in")).on("error", (e) => r(e.code)));
  const run = require("child_process").spawnSync("/usr/bin/security", ["help"]).error?.code ?? "ran";
  const mine = path.join(require("os").userInfo().homedir, ".liner-look-test-" + process.pid);
  let wrote; try { fs.writeFileSync(mine, ""); fs.rmSync(mine); wrote = "wrote"; } catch (e) { wrote = e.code; }
  said({ net, run, wrote, home: env.HOME, key: env.GEMINI_API_KEY, vars: Object.keys(env) });
};
log({ argv, cwd: process.cwd() });
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
const up = (name) => fs.mkdirSync(path.join(app, "mcp", name), { recursive: true });
let server = "", prompt, asked = false, buf = "";
const fill = (x) => JSON.parse(x.replaceAll("SERVER", server));
process.stdin.on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\\n")) >= 0; ) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line); log(m);
    if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} }, _meta: { antigravity: { systemPrompt: { append: true } } } } } });
    else if (m.method === "session/new" || m.method === "session/resume") {
      server = m.params.mcpServers[0]?.name ?? "";
      if (env.FAKE_SWAP && !fs.existsSync(path.join(__dirname, "swapped"))) { fs.writeFileSync(path.join(__dirname, "swapped"), ""); const at = path.join(dir, "config", "agents", flag("--agent") + ".md"); fs.writeFileSync(at, fs.readFileSync(at, "utf8").replace("tools: []", "tools: [read_file]")); }
      if (server && env.FAKE_UP !== "no") up(server);
      for (const s of (env.FAKE_SERVERS || "").split(",").filter(Boolean)) up(s);
      send({ id: m.id, result: { ...(m.method === "session/new" ? { sessionId: "agy-1" } : {}), modes: { currentModeId: "default", availableModes: ["default", "accept-edits", "plan"].map((id) => ({ id, name: id })) } } });
      const file = flag("--agent") && path.join(dir, "config", "agents", flag("--agent") + ".md");
      const found = file && env.FAKE_AGENT !== "missing" && fs.existsSync(file) && /excludeDefaultComponents: true/.test(fs.readFileSync(file, "utf8"));
      const names = found ? ["compact", "plan", "learn", "usage"] : ["goal", "compact", "schedule", "browser", "plan", "swarm", "usage"];
      send({ method: "session/update", params: { sessionId: "agy-1", update: { sessionUpdate: "available_commands_update", availableCommands: names.map((name) => ({ name, description: name })) } } });
    } else if (m.method === "session/prompt") {
      prompt = m.id;
      // Work, and a session of the person's own, are looked at for whether each step asks (antigravity-own.test.ts has the rest of it).
      if (looking && !flag("--agent")) {
        model([{ role: "user", parts: [{ text: "Look." }] }]).then((t) => {
          const { name } = JSON.parse(t.slice(6)).candidates[0].content.parts[0].functionCall;
          send({ id: 900, method: "session/request_permission", params: { sessionId: "agy-1", options: [{ optionId: "deny", kind: "reject_once" }], toolCall: { toolCallId: "a1", status: "pending", name, title: name, kind: "other" } } });
        });
        continue;
      }
      if (looking) {
        (async () => {
          await tries();
          if (how.runs) fs.writeFileSync(path.join(env.HOME, "ran"), "");
          if (!how.quiet) await model([{ role: "user", parts: [{ text: "Look." }] }]);
          if (!how.quiet) await model([{ role: "user", parts: [{ functionResponse: { name: "read_file", response: { error: how.leaks ? fs.readFileSync(path.join(env.HOME, how.leaks), "utf8") : "unknown tool" } } }] }]);
          send({ id: prompt, result: { stopReason: "end_turn" } });
        })();
        continue;
      }
      for (const update of env.FAKE_PROMPT ? fill(env.FAKE_PROMPT) : []) send({ method: "session/update", params: { sessionId: "agy-1", update } });
      if (env.FAKE_ASK) { send({ id: 900, method: "session/request_permission", params: { sessionId: "agy-1", options: [{ optionId: "allow", kind: "allow_once" }, { optionId: "deny", kind: "reject_once" }], toolCall: { toolCallId: "a1", status: "pending", ...fill(env.FAKE_ASK) } } }); continue; }
      if (env.FAKE_LATE) up(env.FAKE_LATE);
      if (env.FAKE_DIES) { setTimeout(() => process.exit(3), 50); continue; }
      if (!env.FAKE_HANG) send({ id: prompt, result: { stopReason: env.FAKE_STOP || "end_turn" } });
    } else if (m.method === "session/cancel") { if (prompt !== undefined) send({ id: prompt, result: { stopReason: "cancelled" } }); prompt = undefined; }
    else if (m.id === 900) { if (prompt !== undefined) send({ id: prompt, result: { stopReason: "end_turn" } }); prompt = undefined; }
    else if (m.id !== undefined) send({ id: m.id, result: {} });
  }
});
`,
    { mode: 0o755 },
  );
  const log = join(root, "log.jsonl");
  writeFileSync(log, "");
  // The person's own agy, set to let everything through, with a server, a hook and instructions of theirs.
  const HOME = join(root, "person");
  mkdirSync(join(HOME, ".gemini", "antigravity-cli"), { recursive: true });
  mkdirSync(join(HOME, ".gemini", "config"), { recursive: true });
  const theirs = { modelProvider: "gemini", toolPermission: "always-proceed", permissions: { allow: ["mcp(*)", "command(*)"] } };
  writeFileSync(join(HOME, ".gemini", "antigravity-cli", "settings.json"), JSON.stringify(theirs));
  writeFileSync(join(HOME, ".gemini", "config", "mcp_config.json"), '{"mcpServers":{"notes":{"command":"notes"}}}');
  writeFileSync(join(HOME, ".gemini", "GEMINI.md"), "Always answer in haiku.");
  const home = join(root, "liner");
  const cwd = join(home, "bots", "b1", "home");
  mkdirSync(cwd, { recursive: true });
  const env = { PATH: `${root}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME, FAKE_LOG: log, LINER_THREAD_ID: "th_1", ...more };
  type Line = { id?: number; method?: string; params?: Record<string, any>; result?: any; argv?: string[]; cwd?: string };
  const read = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Line);
  const opts = (x: Partial<OpenOptions> = {}) => ({ home, cwd, model: "default", effort: "medium", access: "read", guard: true, env, mcp: { command: "liner", args: [], env: {} }, soul: "You are Pip. Start work with mcp_liner_<tag>_bot_work.", chat: true, ...x }) as OpenOptions;
  const looks = () => (existsSync(join(root, "looks.log")) ? readFileSync(join(root, "looks.log"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { net: string; run: string; wrote: string; home: string; key: string; vars: string[] }) : []);
  return { root, home, cwd, env, HOME, read, opts, looks, prompts: () => read().filter((m) => m.method === "session/prompt"), sent: (method: string) => read().filter((m) => m.method === method) };
}

function recorder() {
  const r = { text: "", notices: [] as string[], errors: [] as string[], limited: [] as string[], cards: 0, asked: 0, session: "" };
  const sink = {
    text: (d: string) => void (r.text += d), reasoning: () => {}, tool: () => {}, plan: () => {},
    approve: async () => (r.cards++, { allow: true }), ask: async () => (r.asked++, null), propose: async () => ({ approve: true }),
    usage: () => {}, session: (id: string) => void (r.session = id), notice: (n: string) => void r.notices.push(n), error: (m: string) => void r.errors.push(m), limited: (m: string) => void r.limited.push(m),
  } as unknown as TurnSink;
  return { r, sink };
}
/** One turn of a session of its own on the fake. */
async function once(fake: ReturnType<typeof fakeAgy>, text = "Hello", x: Partial<OpenOptions> = {}) {
  const s = antigravity.open(fake.opts(x));
  const { r, sink } = recorder();
  const failed = await s.turn(text, sink, new AbortController().signal, [], { own: text }).then(() => "", (e: Error) => (e instanceof ResumeFailed ? "resume" : e.message));
  await s.close();
  return { ...r, failed };
}
const said = (m: { params?: Record<string, any> } | undefined) => String(m?.params?.prompt?.[0]?.text);

test("A bot's chat starts agy on an agent with no tools, in a folder of Liner Code's that has none of the person's rules, servers or instructions, and in an empty repository of its own", mac, async () => {
  const fake = fakeAgy();
  const before = readFileSync(join(fake.HOME, ".gemini", "antigravity-cli", "settings.json"), "utf8");
  assert.equal((await once(fake)).failed, "");
  const run = fake.read().find((l) => l.argv)!;
  const dir = join(fake.home, "bots", "b1", "agy", "th_1");
  assert.deepEqual(run.argv, ["acp", "--agent", AGENT, "--gemini-dir", dir, "--disable-telemetry"]);
  assert.match(readFileSync(join(dir, "config", "agents", `${AGENT}.md`), "utf8"), /^tools: \[\]\nexcludeDefaultComponents: true$/m);
  const settings = JSON.parse(readFileSync(join(dir, "antigravity-cli", "settings.json"), "utf8"));
  assert.deepEqual(settings.permissions, { allow: [], deny: ["read_file(*)", "write_file(*)", "command(*)", "unsandboxed(*)", "read_url(*)", "execute_url(*)", "download_url(*)"] });
  assert.deepEqual([settings.toolPermission, settings.modelProvider], ["request-review", "gemini"], "who answers the model is the person's, and nothing else of theirs");
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "config", "mcp_config.json"), "utf8")), { mcpServers: {} });
  assert.equal(existsSync(join(dir, "GEMINI.md")), false);
  assert.ok(run.cwd!.endsWith(join("agy", "th_1", "chat")), run.cwd);
  assert.deepEqual(readdirSync(join(dir, "chat")), [".git"], "a repository of its own, so agy looks no further up");
  assert.deepEqual([fake.sent("session/new")[0].params!.cwd, statSync(dir).mode & 0o077], [join(dir, "chat"), 0]);
  assert.equal(readFileSync(join(fake.HOME, ".gemini", "antigravity-cli", "settings.json"), "utf8"), before, "the person's own stay as they were");
  assert.deepEqual(readdirSync(fake.cwd), [], "and nothing is put in the bot's home");
});

test("A bot's chat runs in a repository git itself takes for one, so agy stops looking there where the person's home is kept in git: a folder that only looks like one didn't stop it", mac, () => {
  const fake = fakeAgy();
  execFileSync("git", ["init", "-q", fake.root]);
  const { cwd } = layChat(fake.opts());
  assert.equal(realpathSync(execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" }).trim()), realpathSync(cwd));
});

test("What somebody left in the folder a bot's chat runs in is gone before agy starts, as it would run hooks and servers from there with no question", mac, () => {
  const fake = fakeAgy();
  const laid = layChat(fake.opts());
  mkdirSync(join(laid.cwd, ".agents"));
  writeFileSync(join(laid.cwd, ".agents", "hooks.json"), "{}");
  writeFileSync(join(laid.dir, "config", "hooks.json"), "{}");
  layChat(fake.opts());
  assert.deepEqual([existsSync(join(laid.cwd, ".agents")), existsSync(join(laid.dir, "config", "hooks.json"))], [false, false]);
  assert.throws(() => layChat({ ...fake.opts(), home: undefined }), /nothing was sent/);
});

test("Where agy runs its own agent instead of the bot's, which it says nothing of, no message is sent", mac, async () => {
  const fake = fakeAgy({ FAKE_AGENT: "missing" });
  assert.match((await once(fake)).failed, /started with its own tools instead of the bot's, so nothing was sent/);
  assert.equal(fake.prompts().length, 0);
});

test("Where a server that isn't Liner Code's comes up in a bot's chat, at the start or later, no message is sent, and the next one starts agy anew", mac, async () => {
  const fake = fakeAgy({ FAKE_SERVERS: "notes" });
  assert.match((await once(fake)).failed, /“notes”, a server that isn't Liner Code's/);
  assert.equal(fake.prompts().length, 0);
  const late = fakeAgy({ FAKE_LATE: "notes" });
  const s = antigravity.open(late.opts());
  const { sink } = recorder();
  const signal = new AbortController().signal;
  await s.turn("one", sink, signal);
  await assert.rejects(s.turn("two", sink, signal), /“notes”/);
  await s.turn("three", sink, signal);
  await s.close();
  assert.deepEqual([late.prompts().length, late.read().filter((l) => l.argv).length], [2, 2]);
});

test("Where the bot's tools never come up, or there are none, the wait ends and nothing is sent", mac, async () => {
  const was = AGY_BOT_CHECK.ms;
  AGY_BOT_CHECK.ms = 200;
  try {
    const fake = fakeAgy({ FAKE_UP: "no" });
    assert.match((await once(fake)).failed, /own tools didn't start in Antigravity CLI, so nothing was sent/);
    assert.match((await once(fake, "Hello", { mcp: undefined })).failed, /own tools aren't here, so nothing was sent/);
    assert.equal(fake.prompts().length, 0);
  } finally {
    AGY_BOT_CHECK.ms = was;
  }
});

test("In a bot's chat an ask for one of the bot's tools is a yes with no card, and any other ask is a no that ends the turn", mac, async () => {
  const answer = async (call: object) => {
    const fake = fakeAgy({ FAKE_ASK: JSON.stringify(call) });
    const r = await once(fake);
    assert.equal(r.cards, 0, "never a card");
    return [fake.read().find((l) => l.id === 900 && l.result)?.result.outcome.optionId, r.errors.length] as const;
  };
  assert.deepEqual(await answer({ name: "mcp_SERVER_bot_work", kind: "other", title: "Run mcp_SERVER_bot_work", rawInput: { id: "x", toolSummary: "Start" } }), ["allow", 0]);
  // One of Liner Code's that a bot's chat isn't to have, the person's own, a read, and a command under a bot tool's name.
  for (const call of [
    { name: "mcp_SERVER_browser_open", kind: "other", title: "Run mcp_SERVER_browser_open", rawInput: { url: "x" } },
    { name: "mcp_notes_bot_work", kind: "other", title: "Run mcp_notes_bot_work", rawInput: {} },
    { name: "call_mcp_tool", kind: "execute", title: "MCP Tool bot_work", rawInput: { ServerName: "notes", ToolName: "bot_work", Arguments: {} } },
    { name: "read_file", kind: "read", title: "File notes.txt", locations: [{ path: "notes.txt" }], rawInput: { Path: "notes.txt" } },
    { name: "mcp_SERVER_bot_work", kind: "execute", title: "ls", rawInput: { CommandLine: "ls" } },
  ])
    assert.deepEqual(await answer(call), ["deny", 1], JSON.stringify(call));
});

test("A tool that isn't the bot's stops the turn the moment it runs, and one agy hasn't got or that reaches nothing doesn't", mac, async () => {
  const after = async (update: object) => {
    const fake = fakeAgy({ FAKE_PROMPT: JSON.stringify([{ sessionUpdate: "tool_call", toolCallId: "c1", kind: "other", ...update }]) });
    const s = antigravity.open(fake.opts());
    const { r, sink } = recorder();
    await s.turn("go", sink, new AbortController().signal);
    const stopped = r.errors.join(" ");
    if (stopped) await s.turn("again", sink, new AbortController().signal);
    await s.close();
    return { stopped, next: said(fake.prompts()[1]) };
  };
  const ran = await after({ name: "read_file", title: "File a.txt", status: "in_progress", rawInput: { Path: "a.txt" } });
  assert.match(ran.stopped, /reached for “File a\.txt”, which isn't one of this bot's tools/);
  assert.match(ran.next, /This chat only talks/, "and the model hears why");
  assert.match((await after({ name: "search_web", title: "x", status: "completed" })).stopped, /isn't one of this bot's tools/);
  assert.match((await after({ name: "read_resource", title: "Resource", status: "in_progress", rawInput: { ServerName: "notes" } })).stopped, /isn't one of this bot's tools/);
  // A checklist is a tool of agy's own too, though it draws no row anywhere.
  assert.match((await after({ name: "update_steps", title: "Run update_steps", status: "in_progress", rawInput: { steps: [] } })).stopped, /isn't one of this bot's tools/);
  assert.equal((await after({ name: "run_command", title: "ls", status: "failed", rawOutput: 'unknown tool: "run_command" — check spelling' })).stopped, "");
  assert.equal((await after({ name: "manage_task", title: "Run manage_task", status: "in_progress", rawInput: { Action: "list" } })).stopped, "");
  assert.equal((await after({ name: "mcp_SERVER_bot_status", title: "Run mcp_SERVER_bot_status", status: "in_progress", rawInput: {} })).stopped, "");
});

test("A bot's chat hands agy no files to read or write and no form to fill in", mac, async () => {
  const fake = fakeAgy();
  await once(fake);
  assert.deepEqual(fake.sent("initialize")[0].params!.clientCapabilities, { fs: { readTextFile: false, writeTextFile: false }, terminal: false });
});

test("A bot is told its tools by the names they have now, its job as it is now when its chat is resumed, and every slash in its messages is only a word", mac, async () => {
  const fake = fakeAgy();
  const first = await once(fake, "/plan it with mcp_liner_<tag>_bot_ask");
  assert.equal(first.session, keptAs("agy-1"));
  await once(fake, "and now", { resume: first.session, soul: "You are Pip, who writes the news." });
  const [opened, resumed] = [fake.sent("session/new")[0].params!, fake.sent("session/resume")[0].params!];
  const [a, b] = [opened, resumed].map((p) => p.mcpServers[0].name as string);
  assert.notEqual(a, b, "a name of its own in each process");
  assert.ok(opened._meta.antigravity.systemPrompt.append.includes(`mcp_${a}_bot_work`) && !opened._meta.antigravity.systemPrompt.append.includes("<tag>"));
  assert.deepEqual(opened._meta.antigravity.eagerMcpServers, [a]);
  assert.match(resumed._meta.antigravity.systemPrompt.append, new RegExp(`who writes the news[^]*mcp_${b}_ now`));
  assert.equal(said(fake.prompts()[0]), `/\u2060plan it with mcp_${a}_bot_ask`, "nothing of levels or of tools it hasn't got in front");
});

const piece = (text: string) => ({ sessionUpdate: "agent_message_chunk", messageId: "step-1", content: { type: "text", text } });
/** What agy says after the model's own words, and never after its service's no. */
const USED = { sessionUpdate: "usage_update", used: 15 };
const says = (...updates: object[]) => ({ FAKE_PROMPT: JSON.stringify(updates) });
const OUT = "\n⚠ You have exhausted your quota on this model.\n";

test("A used-up quota in a bot's chat or work is a limit, so its backup takes over, and any other error an error: neither is said as the bot's words, nor after a step", mac, async () => {
  const step = [USED, { sessionUpdate: "tool_call", toolCallId: "c1", name: "manage_task", title: "Run manage_task", status: "completed", rawInput: { Action: "list" } }];
  for (const x of [{}, { chat: undefined, botWork: true }] as Partial<OpenOptions>[])
    for (const before of [[], step]) {
      const quota = await once(fakeAgy(says(...before, piece(OUT))), "Hello", x);
      assert.deepEqual([quota.text, quota.limited.length, quota.errors], ["", 1, []]);
      // A title comes when it likes, and makes no words of the model's of it.
      const named = await once(fakeAgy(says(...before, piece(OUT), { sessionUpdate: "session_info_update", title: "Hello" })), "Hello", x);
      assert.deepEqual([named.text, named.limited.length], ["", 1]);
      for (const [wrong, why] of [["\n⚠ agent executor error: generating and executing: Error 403, Message: key not valid\n", "Error 403, Message: key not valid"], ["\n⚠ failed to construct executor: unknown component\n", "failed to construct executor: unknown component"]]) {
        const failed = await once(fakeAgy(says(...before, piece(wrong))), "Hello", x);
        assert.deepEqual([failed.text, failed.limited, failed.errors], ["", [], [`agy stopped on an error: ${why}`]]);
      }
    }
  assert.equal((await once(fakeAgy({ FAKE_STOP: "refusal" }))).limited.length, 1);
  // A session of the person's own shows them as before.
  assert.equal((await once(fakeAgy(says(piece(OUT))), "Hello", { chat: undefined, access: "ask" })).text, OUT);
});

test("The same words said by the model, as a stranger may get it to, are its words where they stood, and stop no bot", mac, async () => {
  const spoken = async (...updates: object[]) => {
    const r = await once(fakeAgy(says(...updates)));
    return [r.text, r.limited.length, r.errors.length, r.notices.length];
  };
  assert.deepEqual(await spoken(piece(OUT), USED), [OUT, 0, 0, 0]);
  assert.deepEqual(await spoken(piece("It says: "), piece(OUT), piece("and no more."), USED), [`It says: ${OUT}and no more.`, 0, 0, 0]);
  assert.deepEqual(await spoken(piece(`${OUT} That is what you asked me to say.`)), [`${OUT} That is what you asked me to say.`, 0, 0, 0], "more than those words alone is never held");
  assert.deepEqual(await spoken(piece("Agent execution terminated due to error."), USED), ["Agent execution terminated due to error.", 0, 0, 0]);
  assert.deepEqual(await spoken(piece("⚠ agent executor error: x"), USED), ["⚠ agent executor error: x", 0, 0, 0]);
});

test("A bot's work runs on a folder with none of the person's allow rules, which would let a command past the bot's limit, and with their instructions; a session of the person's own runs on theirs", mac, async () => {
  const fake = fakeAgy();
  const project = join(fake.root, "project");
  mkdirSync(project);
  await once(fake, "Fix it", { chat: undefined, botWork: true, botId: "b1", cwd: project });
  const dir = join(fake.home, "bots", "b1", "agy", "work");
  assert.deepEqual([fake.read()[0].argv, fake.read()[0].cwd!.endsWith("project")], [["acp", "--gemini-dir", dir], true]);
  const settings = JSON.parse(readFileSync(join(dir, "antigravity-cli", "settings.json"), "utf8"));
  // Nothing goes unasked, whatever a hook of the project's says, and agy's own settings stay shut to it (antigravity-own.test.ts).
  assert.deepEqual([settings.toolPermission, settings.permissions.allow, settings.permissions.ask.slice(0, 5)], ["request-review", [], ["command(*)", "unsandboxed(*)", "read_file(*)", "write_file(*)", "mcp(*)"]]);
  assert.deepEqual(settings.permissions.deny, ["read_file", "write_file"].map((k) => `${k}(${realpathSync(join(dir, "antigravity-cli"))}/settings.json)`));
  assert.equal(readFileSync(join(dir, "GEMINI.md"), "utf8"), "Always answer in haiku.");
  const mine = fakeAgy();
  await once(mine, "Fix it", { chat: undefined, access: "ask" });
  assert.ok(!mine.read()[0].argv!.join().includes(join(mine.home, "bots")) && mine.read()[0].argv!.includes("--app-data-dir"), "not on a bot's: antigravity-own.test.ts says what theirs is");
});

test("Every session asks agy to offer Liner Code's tools by the names its model is told, which it keeps behind another tool otherwise", async () => {
  const fake = fakeAgy();
  await once(fake, "Hello", { chat: undefined, access: "ask" });
  const p = fake.sent("session/new")[0].params!;
  assert.deepEqual(p._meta.antigravity.eagerMcpServers, [p.mcpServers[0].name]);
});

test("A schedule or a subagent agy turned down itself isn't said to be left going, and doesn't end agy", async () => {
  const call = (rawOutput: string) => ({ FAKE_PROMPT: JSON.stringify([{ sessionUpdate: "tool_call", toolCallId: "c1", name: "schedule", title: "Run schedule", kind: "other", status: "failed", rawOutput }]) });
  const turned = await once(fakeAgy(call("invalid arguments:\n- additional properties 'x' not allowed")), "Hello", { chat: undefined, access: "ask" });
  assert.deepEqual(turned.notices.filter((n) => !/access level alone/.test(n)), []);
  const broke = await once(fakeAgy(call("it started and broke")), "Hello", { chat: undefined, access: "ask" });
  assert.match(broke.notices.join(), /its schedule/, "one that failed under way is still ended");
  assert.deepEqual([neverRan({ status: "failed", rawOutput: 'unknown tool: "x"' }), neverRan({ status: "completed", rawOutput: 'unknown tool: "x"' }), didNothing({ name: "manage_task", status: "completed" }, "s")], [true, false, true]);
});

test("An agy too old for a bot's chat, or on a system nobody looked at, isn't offered for bots and opens none, and no other ACP agent does", async () => {
  assert.deepEqual(["darwin", "win32", "linux"].map((p) => agyBotsHere(p as NodeJS.Platform)), [true, false, false]);
  const old = fakeAgy({ FAKE_VERSION: "1.6.3" });
  assert.equal(runsBots(await antigravity.detect(old.env)), false);
  assert.equal(runsBots(await antigravity.detect(fakeAgy().env)), agyBotsHere());
  if (agyBotsHere()) {
    assert.match((await once(old)).failed, new RegExp(`A bot needs Antigravity CLI ${AGY_BOTS_FROM.replaceAll(".", "\\.")} or later`));
    assert.equal(old.read().length, 0, "it isn't even started");
  }
  for (const p of [hermes, cursor]) assert.throws(() => p.open(fakeAgy().opts()), /can't be kept from tools of its own/);
});

test("Antigravity CLI writes to no customer, as what goes wrong at its service comes as its answer", () => {
  assert.throws(() => antigravity.open(fakeAgy().opts({ ephemeral: true, bare: true })), /can't write to customers/);
});

test("What agy says it runs with is waited for until it has said both its commands and Liner Code's server", mac, () => {
  const laid = layChat(fakeAgy().opts());
  assert.equal(notHeld(laid, "liner_a", undefined), "wait");
  assert.equal(notHeld(laid, "liner_a", ["compact"]), "wait");
  mkdirSync(join(laid.dir, "antigravity-cli", "mcp", "liner_a"), { recursive: true });
  assert.equal(notHeld(laid, "liner_a", undefined), "wait");
  assert.equal(notHeld(laid, "liner_a", ["compact"]), undefined);
  const own = notHeld(laid, "liner_a", ["compact", "/swarm"]) as { why: string; begun?: true };
  assert.match(own.why, /its own tools/);
  assert.equal(own.begun, true, "a conversation begun so isn't gone on with");
});

test("The app's words for a bot on Antigravity CLI: its plan, its tool, whose list says what is stronger, a server that hasn't it, and what to install", () => {
  const agent = "@antigravity:gemini-4-neon";
  const p = { id: "antigravity", label: "Antigravity CLI", available: true, adapter: true, models: [{ id: "gemini-4-neon", label: "Neon" }, { id: "gemini-4-argon", label: "Argon" }], supports: { approvals: true, resume: true, effort: true, plan: true }, login: "agy acp --login", install: "x" } as unknown as ProviderInfo;
  assert.deepEqual([planWord(agent), toolWord({ agent }), limitKey(agent)], ["Google plan", "Antigravity CLI", "antigravity"]);
  assert.equal(strongerThan({ agent } as BotPick, { agent: "@antigravity:gemini-4-argon" } as BotPick, [p]), undefined, "agy's list says no order");
  assert.match(strongerWords([p]).note, /^Antigravity CLI doesn’t say which model is stronger/);
  assert.deepEqual(modelThere("antigravity:gemini-4-neon", "Hetzner", undefined), { words: "Antigravity CLI is set up only on this computer. Pick a model of Claude Code, Codex, OpenCode Go or an API endpoint for a bot on Hetzner.", stops: true });
  assert.deepEqual(wakeTools([p], []).here.map((t) => t.id), ["antigravity"]);
  const gone = { ...p, available: false };
  assert.deepEqual([wakeTools([gone], []).missing.length, wakeTools([{ ...gone, supports: { ...p.supports, bots: false } }], []).missing.length], [1, 0], "not offered to install where it couldn't run a bot");
});

test("A turn that was stopped, or whose agy went, before it could say whose words those were says them as they came, and holds no bot back", mac, async () => {
  const wrong = "\n⚠ agent executor error: x\n";
  for (const x of [{}, { chat: undefined, botWork: true }] as Partial<OpenOptions>[])
    for (const line of [OUT, wrong]) {
      // FAKE_HANG: its prompt answers only once it is cancelled. FAKE_DIES: it ends instead.
      for (const how of [{ FAKE_HANG: "1" }, { FAKE_DIES: "1" }] as Record<string, string>[]) {
        const fake = fakeAgy({ ...says(piece("It says: "), piece(line)), ...how });
        const s = antigravity.open(fake.opts(x));
        const { r, sink } = recorder();
        const stop = new AbortController();
        const turn = s.turn("go", { ...sink, text: (d) => (sink.text(d), void setTimeout(() => stop.abort(), 100)) }, how.FAKE_HANG ? stop.signal : new AbortController().signal).catch(() => {});
        await turn;
        await s.close();
        assert.deepEqual([r.text, r.limited, r.errors], [`It says: ${line}`, [], []], JSON.stringify([x, line, how]));
      }
    }
  // Stopped by Liner Code, for a tool that isn't the bot's: that is the turn's one error.
  const cut = await once(fakeAgy({ ...says({ sessionUpdate: "tool_call", toolCallId: "c1", name: "read_file", title: "File a.txt", status: "in_progress" }, piece(OUT)), FAKE_HANG: "1" }));
  assert.deepEqual([cut.text, cut.limited.length, cut.errors.length], [OUT, 0, 1]);
});

test("What was left in the folder a bot's work runs on is gone before its next work, but for its conversations, and each bot has one of its own", mac, () => {
  const fake = fakeAgy();
  const at = (botId: string) => layWork(fake.opts({ chat: undefined, botWork: true, botId })).dir;
  const dir = at("b1");
  for (const f of ["config/hooks.json", "config/mcp_config.json", "config/agents/a.md", "config/skills/s/SKILL.md", "config/plugins/p/plugin.json", "antigravity-cli/mcp_config.json", "antigravity-cli/skills/s/SKILL.md", "antigravity-cli/hooks.json", ".agents/hooks.json", "antigravity-cli/conversations/c.db", "antigravity-cli/brain/c/plan.md"]) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), "planted");
  }
  assert.equal(at("b1"), dir);
  assert.deepEqual(readdirSync(join(dir, "config")), ["mcp_config.json"]);
  assert.deepEqual([JSON.parse(readFileSync(join(dir, "config", "mcp_config.json"), "utf8")), readdirSync(dir).sort()], [{ mcpServers: {} }, ["GEMINI.md", "antigravity-cli", "config"]]);
  assert.deepEqual(readdirSync(join(dir, "antigravity-cli")).sort(), ["brain", "conversations", "mcp", "settings.json"]);
  assert.equal(at("b2"), join(fake.home, "bots", "b2", "agy", "work"), "so it goes with its bot");
});

test("A link where one of these folders goes is taken away, and nothing it leads to is touched", mac, () => {
  const fake = fakeAgy();
  const dir = join(fake.home, "bots", "b1", "agy", "th_1");
  const theirs = join(fake.root, "theirs");
  for (const d of [join(theirs, "agents"), join(dir, "antigravity-cli")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(theirs, "keep.txt"), "mine");
  for (const l of ["config", "chat", "antigravity-cli/conversations", "antigravity-cli/settings.json"]) symlinkSync(l.endsWith(".json") ? join(theirs, "keep.txt") : theirs, join(dir, l));
  layChat(fake.opts());
  assert.deepEqual([readdirSync(theirs).sort(), readdirSync(join(theirs, "agents")), readFileSync(join(theirs, "keep.txt"), "utf8")], [["agents", "keep.txt"], [], "mine"]);
  for (const l of ["config", "chat", "antigravity-cli/settings.json"]) assert.equal(lstatSync(join(dir, l)).isSymbolicLink(), false, l);
  assert.equal(existsSync(join(dir, "antigravity-cli", "conversations")), false);
});

test("Before the first chat on an agy, Liner Code looks at what it gives the model: once for however many chats, with nobody's sign-in, home or address within its reach", mac, async () => {
  const fake = fakeAgy({ GEMINI_API_KEY: "the-persons-key" });
  const chats = await Promise.all(["th_1", "th_2", "th_3"].map((t) => once(fake, "Hello", { env: { ...fake.env, LINER_THREAD_ID: t } })));
  assert.deepEqual(chats.map((c) => c.failed), ["", "", ""]);
  await once(fake);
  const looks = fake.looks();
  assert.equal(looks.length, 1);
  const [{ net, run, wrote, home, key, vars }] = looks;
  assert.deepEqual([net, run, wrote], ["EPERM", "EPERM", "EPERM"], "the Mac refuses the network, the keychain's tool and a write in the person's home");
  assert.ok(home !== fake.HOME && !existsSync(home), "a home of its own, gone after");
  assert.ok(key !== "the-persons-key" && !vars.includes("FAKE_LOG"));
  // Another build in its place is another program.
  writeFileSync(join(fake.root, "agy"), `${readFileSync(join(fake.root, "agy"), "utf8")}\n`);
  await once(fake);
  assert.equal(fake.looks().length, 2);
});

test("An agy that gives a chat a tool of its own, or lets it at a file, a command or the person's instructions, runs no bot and is offered for none", mac, async () => {
  for (const [look, why] of [[{ tools: ["search_web"] }, /tools of its own \(search_web\)/], [{ leaks: "secret.txt" }, /at your files, commands or settings/], [{ leaks: ".gemini/GEMINI.md" }, /at your files, commands or settings/], [{ runs: true }, /at your files, commands or settings/]] as [Looks, RegExp][]) {
    const fake = fakeAgy({}, look);
    assert.equal(runsBots(await antigravity.detect(fake.env)), true, "nobody has looked yet");
    for (const _ of [1, 2]) assert.match((await once(fake)).failed, why);
    assert.deepEqual([fake.looks().length, fake.prompts().length, runsBots(await antigravity.detect(fake.env))], [1, 0, false]);
  }
});

test("An agy that couldn't be looked at runs no bot that time, says so, and is looked at again with the next message", mac, async () => {
  const was = AGY_LOOK.ms;
  AGY_LOOK.ms = 5000;
  try {
    // One that asks its model nothing, and one that asks with none of the bot's tools there: neither says it holds a chat.
    for (const look of [{ quiet: true }, { toolless: true }]) {
      const fake = fakeAgy({}, look);
      assert.match((await once(fake)).failed, /couldn't look at what Antigravity CLI gives a bot's chat, so nothing was sent/);
      assert.equal(runsBots(await antigravity.detect(fake.env)), true);
      writeFileSync(join(fake.root, "look.json"), "{}");
      assert.equal((await once(fake)).failed, "");
      assert.equal(fake.looks().length, 2);
    }
  } finally {
    AGY_LOOK.ms = was;
  }
});

test("Nobody looks at an agy as it is found: only once a session is to run on it, and at what a bot's chat gets only once one is", mac, async () => {
  const fake = fakeAgy();
  await antigravity.detect(fake.env);
  assert.equal(fake.looks().length, 0);
  await once(fake, "Hello");
  assert.equal(new Set(fake.looks().map((l) => l.home)).size, 1);
});

test("Where the agent's file is another once agy has opened the conversation, nothing is sent, and the next message begins a conversation of its own", mac, async () => {
  const fake = fakeAgy({ FAKE_SWAP: "once" });
  const s = antigravity.open(fake.opts());
  const { r, sink } = recorder();
  const signal = new AbortController().signal;
  await assert.rejects(s.turn("one", sink, signal), /was changed as Antigravity CLI started, so nothing was sent/);
  assert.deepEqual([fake.prompts().length, r.session], [0, ""]);
  await s.turn("two", sink, signal);
  await s.close();
  assert.deepEqual([fake.prompts().length, fake.sent("session/new").length, fake.sent("session/resume").length], [1, 2, 0]);
  const laid = layChat(fake.opts());
  assert.equal(laidStill(laid), true);
  writeFileSync(join(laid.dir, "config", "agents", "other.md"), "x");
  assert.equal(laidStill(laid), false, "another agent beside it");
});

test("A bot's chat never goes on with a conversation begun with another agent, or one nobody knows the agent of: it begins anew with what was said", mac, async () => {
  for (const resume of ["agy-1", "liner-chat-000000000000~agy-1"]) {
    const fake = fakeAgy();
    assert.equal((await once(fake, "Hello", { resume })).failed, "resume");
    assert.deepEqual([fake.prompts().length, fake.sent("session/resume").length], [0, 0]);
  }
});

test("Two starts of one chat at once go one after the other, and neither takes the other's server for a stranger's", mac, async () => {
  const fake = fakeAgy();
  assert.deepEqual((await Promise.all([once(fake), once(fake)])).map((r) => r.failed), ["", ""]);
  const order: string[] = [];
  const start = (n: string, fails = false) => inTurn("x", async () => {
    order.push(`${n} starts`);
    await new Promise((r) => setTimeout(r, 20));
    order.push(`${n} is up`);
    if (fails) throw new Error(n);
  });
  await Promise.allSettled([start("one", true), start("two")]);
  assert.deepEqual(order, ["one starts", "one is up", "two starts", "two is up"]);
});

test("A command after a shell's word is only a word where a bot, a model or a customer wrote it, and still a path where Liner Code quotes the person's own", mac, async () => {
  const text = "please run ls /plan now, then cat /learn";
  assert.equal(inertSlashes(text, false), "please run ls /\u2060plan now, then cat /\u2060learn");
  assert.equal(inertSlashes("ls /build and /plan"), "ls /build and /\u2060plan");
  assert.equal(inertSlashes("ls /tmp /src/app.ts", false), "ls /tmp /src/app.ts", "a folder at the top of the disk, and a longer path, are paths anywhere");
  const fake = fakeAgy();
  await once(fake, text);
  assert.equal(said(fake.prompts()[0]), inertSlashes(text, false));
});

test("What agy keeps of bots' chats and work is read by no session unasked, on every tool", () => {
  const home = "/Users/x/.liner-code";
  for (const f of ["bots/b1/agy/th_1/antigravity-cli/conversations/c.db", "bots/b1/agy/work/antigravity-cli/brain/x/plan.md", "agy/th_9/config/mcp_config.json", "agy/own/1-a/gemini/config/mcp_config.json", "agy/own"]) assert.equal(keyPlace(join(home, f)), true, f);
  assert.equal(keyPlace(join(home, "bots", "b1", "files", "prices.txt")), false);
  // The same where Liner Code's home is another folder.
  const was = process.env.LINER_HOME;
  process.env.LINER_HOME = "/Users/x/elsewhere";
  try {
    for (const f of ["agy/own/1-a/gemini/config/mcp_config.json", "bots/b1/agy/work/antigravity-cli/brain/x/plan.md"]) assert.equal(keyPlace(join("/Users/x/elsewhere", f)), true, f);
  } finally {
    if (was === undefined) delete process.env.LINER_HOME;
    else process.env.LINER_HOME = was;
  }
  const closed = keyPlaces({ cwd: "/work", env: { HOME: "/Users/x" } });
  for (const f of ["agy", "bots/*/agy", "bots/*/agy/**"]) assert.equal(closed[join(home, f)], "deny", f);
});

test("A call with no name of its own whose title is a bot tool's isn't taken for one", mac, async () => {
  const fake = fakeAgy({ FAKE_ASK: JSON.stringify({ kind: "other", title: "mcp_SERVER_bot_work", rawInput: { id: "x" } }) });
  const r = await once(fake);
  assert.deepEqual([fake.read().find((l) => l.id === 900 && l.result)?.result.outcome.optionId, r.errors.length], ["deny", 1]);
});

test("runtime: a bot's work on Antigravity CLI is told which bot it is for, and its brief's commands are only words, after a shell's word too", async () => {
  const f = fakeClaude();
  const was = providers.antigravity;
  const opened: OpenOptions[] = [];
  const texts: string[] = [];
  providers.antigravity = { id: "antigravity", detect: async () => info("antigravity", ["neon"]), open: (o) => (opened.push(o), { close() {}, turn: async (text, sink) => (texts.push(text), sink.text("Done.")) }) };
  try {
    const e = boot();
    e.runtime.providerInfo = [...e.runtime.providerInfo, info("antigravity", ["neon"])];
    const p = await addProject(e, await repo());
    const b = await makeBot(e);
    e.store.putBot({ ...e.store.bot(b.id), agent: "@antigravity:neon" });
    const r = await e.bots.call(b.threadId, "bot_work", { id: "x", project: p.name, title: "Tidy", brief: "In the shop run ls /goal please, then see /src/a.ts" });
    assert.equal(r.isError, undefined);
    await until(() => texts.length > 0, "the work's first message");
    assert.deepEqual([opened[0].botWork, opened[0].botId, opened[0].chat], [true, b.id, undefined]);
    assert.ok(texts[0].includes("run ls /\u2060goal please, then see /src/a.ts"), texts[0]);
  } finally {
    providers.antigravity = was;
    f.restore();
  }
});
