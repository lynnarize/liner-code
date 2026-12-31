/*
  A bot on Liner Code Cli (engine/src/providers/liner-cli.ts), added in Settings as an ACP agent, against a fake `liner-code` that
  answers as the real 0.4.0 does: `acp --chat` says it is a chat, takes its whole system prompt and says which tools its model has.
  Run with `node --test engine/test/liner-cli-bots.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "./temp.ts";
import type { AddedAgent, ProviderInfo } from "../../contracts/src/index.ts";
import { checkPick, pickReady, runsBots, toolWord } from "../../contracts/src/index.ts";
import { wakeTools } from "../../ui/src/app/bots/first-run.ts";
import { keyPlace } from "../src/providers/acp.ts";
import { addedProvider } from "../src/providers/added.ts";
import { keyPlaces } from "../src/providers/codex-keys.ts";
import { chatsWith, linerCliVersion, notOnlyBots } from "../src/providers/liner-cli.ts";
import { chatName, linerName } from "../src/runtime.ts";
import { recorder } from "./acp-fake-agent.ts";
import { boot, fake as fakeClaude, info, makeBot } from "./bots-stand-in.ts";
import { noLeaks } from "./leaks.ts";
import type { OpenOptions } from "../src/providers/types.ts";

noLeaks();

type Fake = { version?: string; /** What it says of a chat as it starts. */ says?: unknown; /** The tools it says it gives its model: a list for each time it is asked, the last again. */ tools?: unknown[]; /** Updates it sends in a prompt. */ prompt?: object[]; /** What a prompt asks leave for. */ ask?: object; args?: string[] };
function fakeCli(f: Fake = {}) {
  const root = mkdtempSync(join(tmpdir(), "lc-linercli-"));
  const log = join(root, "log.jsonl");
  writeFileSync(log, "");
  writeFileSync(
    join(root, "liner-code"),
    `#!/usr/bin/env node
const fs = require("fs"), f = ${JSON.stringify(f)}, argv = process.argv.slice(2);
if (argv.includes("--version")) { console.log(f.version ?? "Liner Code Cli 0.4.0"); process.exit(0); }
const chat = argv.includes("--chat");
const log = (o) => fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(o) + "\\n");
log({ argv });
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
let buf = "", asked = 0, prompt;
process.stdin.on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\\n")) >= 0; ) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); log(m);
    if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} }, ...(chat ? { _meta: { "liner-code": f.says ?? { chat: 1 } } } : {}) } } });
    else if (m.method === "session/new") send({ id: m.id, result: { sessionId: "c-1" } });
    else if (m.method === "_liner-code/tools") { const all = f.tools ?? [["liner_bot_work", "liner_bot_ask"]]; send({ id: m.id, result: { tools: all[Math.min(asked++, all.length - 1)] } }); }
    else if (m.method === "session/prompt") {
      prompt = m.id;
      for (const update of f.prompt ?? []) send({ method: "session/update", params: { sessionId: "c-1", update } });
      if (f.ask) send({ id: 900, method: "session/request_permission", params: { sessionId: "c-1", options: [{ optionId: "yes", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }], toolCall: { toolCallId: "a1", status: "pending", ...f.ask } } });
      else send({ id: prompt, result: { stopReason: "end_turn" } });
    } else if (m.id === 900) send({ id: prompt, result: { stopReason: "end_turn" } });
    else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`,
    { mode: 0o755 },
  );
  const env = { PATH: `${root}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: root } as NodeJS.ProcessEnv;
  const added: AddedAgent = { id: "liner-code-cli", label: "Liner Code Cli", command: ["liner-code", ...(f.args ?? ["acp"])], from: "local" };
  const provider = addedProvider(added);
  const opts = (x: Partial<OpenOptions> = {}) => ({ home: join(root, "liner"), cwd: root, model: "default", effort: "medium", access: "read", guard: true, env, mcp: { command: "liner", args: [], env: {} }, soul: "You are Pip. Start work with liner_bot_work.", chat: true, ...x }) as OpenOptions;
  type Line = { id?: number; method?: string; params?: Record<string, any>; result?: any; argv?: string[] };
  const read = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Line);
  return { provider, env, opts, read, sent: (method: string) => read().filter((m) => m.method === method), detect: () => provider.detect(env) };
}
/** One turn, or more, of a session of its own on the fake: why it failed, if it did, and what the turn was given. */
async function once(f: ReturnType<typeof fakeCli>, x: Partial<OpenOptions> = {}, turns = 1) {
  const r = recorder(true);
  let session = "";
  const errors: string[] = [];
  r.sink.error = (m) => void errors.push(m);
  r.sink.session = (id) => void (session = id);
  let failed = "";
  try {
    const s = f.provider.open(f.opts(x));
    try {
      for (let i = 0; i < turns; i++) await s.turn("Hello", r.sink, new AbortController().signal, [], { own: "Hello" });
    } finally {
      await s.close();
    }
  } catch (e) {
    failed = (e as Error).message;
  }
  return { ...r, failed, errors, session };
}

test("Liner Code Cli, once added, may run a bot from the version that has a chat of its own; an older one, one that never asks, or another agent you added may not", async () => {
  const can = async (f: Fake) => runsBots(await fakeCli(f).detect());
  assert.equal(await can({}), true);
  assert.equal(await can({ version: "Liner Code Cli 1.2.0" }), true);
  assert.equal(await can({ version: "Liner Code Cli 0.3.0" }), false);
  assert.equal(await can({ version: "goose 9.9.9" }), false);
  assert.equal(await can({ args: ["acp", "--allow-commands"] }), false, "its work would run commands that nobody was asked about");
  assert.deepEqual([linerCliVersion("Liner Code Cli 0.4.0"), linerCliVersion("Not Liner Code Cli 0.4.0"), linerCliVersion(undefined)], ["0.4.0", undefined, undefined]);
  assert.deepEqual([chatsWith(["liner-code", "acp"]), chatsWith(["liner-code"]), chatsWith(["acp"])], [true, false, false]);
});

test("Where Liner Code Cli can run a bot it is among the tools to wake one with and a pick for its work, and another agent you added is neither", async () => {
  const cli = { ...(await fakeCli().detect()), models: [{ id: "fireworks/deep", label: "Deep", description: "" }] } as ProviderInfo;
  const goose = { ...info("acp.goose" as ProviderInfo["id"], ["m"]), label: "Goose" };
  assert.deepEqual(wakeTools([cli, goose], []).here.map((t) => [t.label, t.state]), [["Liner Code Cli", "ready"]]);
  assert.deepEqual(wakeTools([goose], []), { here: [], missing: [] });
  const pick = checkPick({ agent: "@acp.liner-code-cli:fireworks/deep" });
  assert.deepEqual([pickReady(pick, [cli, goose]), pickReady({ agent: "@acp.goose:m" }, [cli, goose])], [true, false]);
  assert.equal(toolWord(pick, [cli]), "Liner Code Cli");
});

test("A bot is given a model of Liner Code Cli, as its own or its backup, and never one of another agent you added or of one that is gone", async () => {
  const f = fakeClaude();
  try {
    const e = boot();
    const bot = await makeBot(e);
    const cli = { ...info("acp.liner-code-cli" as ProviderInfo["id"], ["fireworks/deep"]), label: "Liner Code Cli" };
    e.runtime.providerInfo = [info("claude", ["claude-opus-5-5"]), { ...cli, supports: { ...cli.supports, bots: true } }, info("acp.goose" as ProviderInfo["id"], ["m"])];
    const to = (agent: string) => e.call<{ agent: string }>("bots.update", { id: bot.id, agent });
    for (const agent of ["@acp.goose:m", "@acp.gone:m"]) await assert.rejects(to(agent), /A bot runs on a model of .*Liner Code Cli or an API endpoint of yours/, agent);
    assert.throws(() => e.bots.backup.check("@acp.goose:m"), /A backup is a model of/);
    assert.equal(e.bots.backup.check("@acp.liner-code-cli:fireworks/deep"), "@acp.liner-code-cli:fireworks/deep");
    assert.equal((await to("@acp.liner-code-cli:fireworks/deep")).agent, "@acp.liner-code-cli:fireworks/deep");
  } finally {
    f.restore();
  }
});

test("A bot's chat starts Liner Code Cli as one that only talks, with the bot's words as its whole system prompt, a resumed one too, and its tools by the names it gives them", async () => {
  const f = fakeCli();
  const first = await once(f);
  assert.deepEqual([first.failed, first.session], ["", "c-1"]);
  assert.deepEqual(f.read()[0].argv, ["acp", "--chat"]);
  assert.deepEqual(f.sent("session/new")[0].params!._meta, { "liner-code": { systemPrompt: "You are Pip. Start work with liner_bot_work." } });
  assert.equal(f.sent("session/prompt")[0].params!.prompt[0].text, "Hello", "none of it is said again as if the person had");
  assert.deepEqual(f.read()[1].params!.clientCapabilities, { fs: { readTextFile: false, writeTextFile: false }, terminal: false });
  assert.equal((await once(f, { resume: "c-1", soul: "You are Pip, with a new job." })).failed, "");
  const { sessionId, _meta } = f.sent("session/resume")[0].params!;
  assert.deepEqual([sessionId, _meta], ["c-1", { "liner-code": { systemPrompt: "You are Pip, with a new job." } }]);
  assert.deepEqual([chatName("acp")("bot_ask"), linerName("acp")("bot_ask"), chatName("claude")("bot_ask")], ["liner_bot_ask", "bot_ask", "mcp__liner__bot_ask"]);
});

test("Nothing of a bot's chat is sent to a Liner Code Cli that doesn't say it only talks, or that has a tool that isn't the bot's, asked again before each message", async () => {
  const bots = ["liner_bot_work"];
  for (const [what, fake, why, sent] of [
    ["it says nothing of a chat", { says: {} }, /didn't start as a chat that only talks, so nothing was sent/, 0],
    ["a tool of its own", { tools: [[...bots, "bash"]] }, /a tool that isn't the bot's \(bash\), so nothing was sent/, 0],
    ["one of Liner Code's that isn't a bot's", { tools: [[...bots, "liner_browser_open"]] }, /liner_browser_open/, 0],
    ["no tools", { tools: [[]] }, /own tools didn't start/, 0],
    ["no answer to go by", { tools: ["all"] }, /didn't say which tools/, 0],
    ["one that came later", { tools: [bots, [...bots, "write"]] }, /\(write\)/, 1],
    ["another program by now", { version: "goose 9.9.9" }, /can't be kept from tools of its own here/, 0],
    ["an older one by now", { version: "Liner Code Cli 0.3.0" }, /A bot needs Liner Code Cli 0\.4\.0 or later/, 0],
  ] as [string, Fake, RegExp, number][]) {
    const f = fakeCli(fake);
    assert.match((await once(f, {}, 2)).failed, why, what);
    assert.equal(f.sent("session/prompt").length, sent, what);
  }
  assert.match((await once(fakeCli(), { mcp: undefined })).failed, /own tools aren't here/);
  assert.match((await once(fakeCli(), { bare: true })).failed, /can't write to customers yet/);
  assert.equal(notOnlyBots({ tools: ["liner_bot_ask"] }, "liner", ["bot_ask"]), undefined);
});

test("In a bot's chat on Liner Code Cli the bot's tools go ahead with no card, and any other step stops the turn", async () => {
  const call = (name: string, more: object = {}) => ({ sessionUpdate: "tool_call", toolCallId: "t1", title: name, name, kind: "other", status: "in_progress", rawInput: {}, ...more });
  const good = await once(fakeCli({ prompt: [call("liner_bot_work")], ask: { title: "liner_bot_work", name: "liner_bot_work", kind: "other", rawInput: {} } }));
  assert.deepEqual([good.failed, good.cards.length, good.notices], ["", 0, []]);
  for (const x of [call("bash", { kind: "execute" }), call("liner_bot_work", { name: undefined }), call("manage_task")]) {
    const bad = await once(fakeCli({ prompt: [x], ask: { ...x, sessionUpdate: undefined } }));
    assert.match([bad.failed, ...bad.errors, ...bad.notices].join(" "), /isn't one of this bot's tools, so Liner Code stopped the turn/, x.title);
    assert.equal(bad.cards.length, 0);
  }
});

test("A session of a bot's work on Liner Code Cli is an ordinary one, whose commands come to you as cards", async () => {
  const f = fakeCli({ ask: { title: "rm -r build", kind: "execute", rawInput: { command: "rm -r build" } } });
  const r = await once(f, { chat: undefined, botWork: true, access: "ask" });
  assert.deepEqual([r.failed, r.cards.length], ["", 1]);
  assert.deepEqual(f.read()[0].argv, ["acp"]);
  assert.equal(f.sent("_liner-code/tools").length, 0);
});

test("The API keys Liner Code Cli saves are a place no session reads unasked", () => {
  assert.equal(keyPlace("/Users/you/.liner-code-cli/auth.json"), true);
  assert.equal(keyPlace("/Users/you/.liner-code-cli/settings.json"), false);
  assert.ok(JSON.stringify(keyPlaces({ cwd: "/tmp", env: { HOME: "/Users/you" } })).includes(".liner-code-cli/auth.json"));
});
