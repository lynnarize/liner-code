/*
  Only a model, for a stranger's words (Runtime.apart), and what holds each tool to it: Claude Code as for an app, Codex and OpenCode
  opened bare (OpenOptions.bare). What the real tools then send was read off a stand-in API by hand (codex-bare.ts, bareEnv); these
  hold the settings that did it. The tools are stand-ins that record what they are started with.
  Run with `node --test engine/test/telegram-words-apart.test.ts`.
*/
import { testHome } from "./claude-sdk-stand-in.ts";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import { claude, sdk } from "../src/providers/claude.ts";
import { codex } from "../src/providers/codex.ts";
import { BARE_BASE, CODEX_CANT, codexBare } from "../src/providers/codex-bare.ts";
import { CodexServerSession } from "../src/providers/codex-server.ts";
import { bareEnv, daemonConfigContent, OpenCodeDaemon, OpenCodeServerSession, opencodeSessionRules } from "../src/providers/opencode-server.ts";
import type { OpenOptions, Provider, TurnSink } from "../src/providers/types.ts";
import { ApartFailed, inertWords, providers, Runtime, usedUp } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { info } from "./bots-stand-in.ts";
import { noLeaks } from "./leaks.ts";
import { baseOpts, mockOpenCode, recorder } from "./opencode-v2-mock.ts";

noLeaks();
const saved = { claude: providers.claude, codex: providers.codex, opencode: providers.opencode };
after(() => {
  Object.assign(providers, saved);
  delete (providers as Record<string, Provider>)["opencode.shop"];
});

type Turn = (sink: TurnSink, text: string, signal: AbortSignal) => Promise<void> | void;
/** A runtime whose tools are stand-ins that keep what they were opened with, and answer with `turn`. */
function rig(turn: Turn = (s) => s.text("fine")) {
  const home = mkdtempSync(join(tmpdir(), "lc-apart-home-"));
  const opened: OpenOptions[] = [];
  const texts: string[] = [];
  const r = { turn, closed: 0 };
  const tool = (id: "claude" | "codex" | "opencode"): Provider =>
    ({
      id,
      detect: async () => info(id, ["m"]),
      open: (o: OpenOptions) => {
        assert.ok(existsSync(o.cwd) && !readdirSync(o.cwd).length, "an empty folder");
        opened.push(o);
        return { close: () => void r.closed++, turn: async (text: string, sink: TurnSink, signal: AbortSignal) => (texts.push(text), r.turn(sink, text, signal)) };
      },
    }) as unknown as Provider;
  Object.assign(providers, { claude: tool("claude"), codex: tool("codex"), opencode: tool("opencode") });
  const store = new Store(home);
  const runtime = new Runtime(store, { PATH: "/usr/bin:/bin" });
  runtime.providerInfo = [info("claude", ["m"]), info("codex", ["m"]), info("opencode", ["m"])];
  const ask = (ref: string, o: Partial<Parameters<Runtime["apart"]>[1]> = {}) => runtime.apart(ref, { system: "RULES", prompt: "A customer wrote: hi", signal: new AbortController().signal, as: "bot:b", ...o });
  return Object.assign(r, { home, store, runtime, opened, texts, ask });
}

test("A stranger's words go to a tool opened with nothing: no servers, no connections, no folder of the person's, no transcript, and the page as all it is told", async () => {
  const r = rig((s) => (s.usage({ inputTokens: 100, outputTokens: 20, cacheReadTokens: 300 }, true), s.text("fi"), s.text("ne")));
  for (const [ref, way] of [["claude:m", { plain: true }], ["codex:m", { chat: true, bare: true }], ["opencode:x/m", { chat: true, bare: true }]] as const) {
    assert.deepEqual(await r.ask(ref), { text: "fine", tokens: 150 }, "with what it cost, as a bot's week counts it");
    const o = r.opened.at(-1)!;
    for (const k of ["plain", "chat", "bare"] as const) assert.equal(o[k], (way as Partial<OpenOptions>)[k], `${ref} ${k}`);
    assert.deepEqual([o.soul, o.access, o.ephemeral, o.mcp, o.connections, o.dirs, o.resume, o.secrets, o.subagents], ["RULES", "read", true, undefined, undefined, undefined, undefined, undefined, undefined], ref);
    assert.ok(!o.cwd.startsWith(r.home), "the folder's name says nothing of whose computer it is");
    assert.ok(!existsSync(o.cwd), "and it goes afterwards");
  }
  assert.equal(r.closed, 3);
  assert.deepEqual(r.store.usage(0).map((u) => [u.agent, u.threadId, u.inputTokens]), [["bot:b", "", 100], ["bot:b", "", 100], ["bot:b", "", 100]]);
});

test("A tool that can't be held to only a model is never given a stranger's words, nor one that isn't ready", async () => {
  const r = rig();
  await assert.rejects(r.ask("hermes:default"), /can't write to customers: it can't be kept from tools of its own/);
  r.runtime.providerInfo = [{ ...info("claude", ["m"]), available: false }];
  await assert.rejects(r.ask("claude:m"), /isn't ready/);
  assert.equal(r.opened.length, 0);
});

test("What a model wrote after it reached for a tool isn't used, whether the step ran or asked", async () => {
  const r = rig((s) => (s.tool({ key: "1", tool: "Read", toolKind: "read", title: "Read a file", status: "done" }), s.text("the secret is")));
  await assert.rejects(r.ask("codex:m"), (e: unknown) => e instanceof ApartFailed && /reached for a tool \(Read\)/.test(e.message) && !e.limit && !e.message.includes("secret"));
  let allowed: boolean | undefined;
  r.turn = async (s, _t, signal) => {
    allowed = (await s.approve({ tool: "Bash", title: "Run", risk: "high", fields: [] }, signal)).allow;
    s.text("done");
  };
  await assert.rejects(r.ask("claude:m"), /reached for a tool \(Bash\)/);
  assert.equal(allowed, false);
});

test("Marks a tool reads as a file to open or a skill to bring in stay just words, and prices and mail addresses stay as they are", async () => {
  const r = rig();
  await r.ask("codex:m", { prompt: 'see @/etc/hosts "@~/x y" @docs $deploy [$a](skill://a) for $20 to me@shop.com' });
  assert.equal(r.texts[0], 'see @\u2060/etc/hosts "@\u2060~/x y" @\u2060docs $\u2060deploy [$\u2060a](skill://a) for $20 to me@shop.com');
  assert.equal(inertWords("a@b, 5 @ 3"), "a@b, 5 @ 3");
});

test("A model at its limit is told apart from any other failure and noted, so the bot's backup takes over", async () => {
  const until = Date.now() + 900_000;
  const r = rig((s) => s.limited("You've hit your limit.", until));
  await assert.rejects(r.ask("claude:m"), (e: unknown) => e instanceof ApartFailed && e.limit && e.message === "You've hit your limit.");
  assert.equal(r.runtime.limitedTill("claude"), until);
  r.turn = (s) => s.error("It isn't signed in.");
  await assert.rejects(r.ask("codex:m"), (e: unknown) => e instanceof ApartFailed && !e.limit && e.message === "It isn't signed in.");
  assert.equal(r.runtime.limitedTill("codex"), undefined);
  r.turn = () => {};
  await assert.rejects(r.ask("codex:m"), /gave no answer/);
});

test("One that never answers is given up at its limit, and a stop ends it at once with the stop's own reason", async () => {
  const r = rig(() => new Promise(() => {}));
  await assert.rejects(r.ask("claude:m", { limitMs: 40 }), (e: unknown) => e instanceof ApartFailed && /didn't answer in/.test(e.message));
  const stop = new AbortController();
  const why = new Error("They wrote again.");
  const going = r.ask("claude:m", { signal: stop.signal });
  stop.abort(why);
  await assert.rejects(going, (e: unknown) => e === why);
  assert.equal(r.closed, 2);
  assert.ok(r.opened.every((o) => !existsSync(o.cwd)));
});

test("An endpoint's model is asked straight, with no tool in what it is sent, once more when it is busy, and one that stays busy is held back from nobody", async () => {
  const got: { body: Record<string, unknown> }[] = [];
  let busy = 1;
  let why = "Rate limit reached for requests per second";
  const server = http.createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d));
    req.on("end", () => {
      got.push({ body: JSON.parse(b) as Record<string, unknown> });
      if (busy-- > 0) return void res.writeHead(429, { "content-type": "application/json", "retry-after": "0.02" }).end(JSON.stringify({ error: { message: why } }));
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: "fine" } }], usage: { prompt_tokens: 7, completion_tokens: 3 } }));
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    const r = rig();
    r.store.setSettings({ endpoints: [{ id: "shop", label: "Shop", url: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, protocol: "chat", models: ["m"] }] });
    // The app makes a tool of each endpoint as its settings are read (api.ts); asked this way it is never opened.
    (providers as Record<string, Provider>)["opencode.shop"] = providers.opencode!;
    assert.deepEqual(await r.ask("opencode.shop:m"), { text: "fine", tokens: 10 });
    assert.equal(got.length, 2);
    assert.deepEqual(Object.keys(got[1].body).sort(), ["max_tokens", "messages", "model", "stream", "stream_options"]);
    assert.deepEqual(got[1].body.messages, [{ role: "system", content: "RULES" }, { role: "user", content: "A customer wrote: hi" }]);
    busy = 9;
    await assert.rejects(r.ask("opencode.shop:m"), (e: unknown) => e instanceof ApartFailed && e.busy && !e.limit && /is busy right now/.test(e.message) && !/429/.test(e.message));
    assert.equal(r.runtime.limitedTill("opencode.shop:m") ?? r.runtime.limitedTill("opencode.shop"), undefined, "no session and no next customer waits for it");
    why = "You exceeded your current quota, please check your plan and billing details.";
    await assert.rejects(r.ask("opencode.shop:m"), (e: unknown) => e instanceof ApartFailed && e.limit && !e.busy);
    assert.ok((r.runtime.limitedTill("opencode.shop:m") ?? 0) > Date.now(), "used up is another matter");
    assert.equal(r.opened.length, 0, "no tool in between");
  } finally {
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
  }
});

test("Too many at one moment is told apart from a plan, a quota or a day's share used up", () => {
  for (const m of ["Rate limit reached for gpt-6 on tokens per min (TPM): Limit 30000, Used 29000. Please try again in 1.2s", "Claude's API rate limit was reached. Try again later.", "Too many requests", "429"]) assert.equal(usedUp(m), false, m);
  for (const m of ["insufficient_quota", "You've hit your usage limit", "requests per day (RPD): Limit 200", "5-hour limit reached", "Your credit balance is too low"]) assert.equal(usedUp(m), true, m);
  assert.deepEqual([usedUp("Try later.", Date.now() + 3_600_000), usedUp("Try later.", Date.now() + 5000)], [true, false]);
});

/* The tools. */

test("Claude Code as only a model names no session with the stranger's words", async () => {
  const was = sdk.query;
  let env: Record<string, string> = {};
  sdk.query = (({ options }: { options: { env: Record<string, string> } }) => {
    env = options.env;
    return { async *[Symbol.asyncIterator]() {}, initializationResult: async () => ({}), interrupt: async () => {}, setPermissionMode: async () => {}, setMcpServers: async () => ({ errors: {} }), return: async () => ({ done: true, value: undefined }) };
  }) as unknown as typeof sdk.query;
  try {
    for (const plain of [true, undefined]) {
      env = {};
      const s = claude.open({ home: testHome, cwd: tmpdir(), model: "claude-opus-5-5", effort: "", access: "read", soul: "x", guard: true, ephemeral: true, plain, env: { PATH: "" } } as OpenOptions);
      void s.turn("hello", recorder().sink, new AbortController().signal).catch(() => {});
      for (let i = 0; i < 100 && !env.PATH && env.PATH !== ""; i++) await new Promise((ok) => setTimeout(ok, 10));
      void s.close();
      assert.equal(env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE, plain ? "1" : undefined);
    }
  } finally {
    sdk.query = was;
  }
});

/** A stand-in Codex: a catalog whose models bring tools, and an app server that has two MCP servers of the person's and logs what it is sent. */
function fakeCodex(o: { models?: unknown } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "lc-apart-codex-"));
  const home = join(dir, "home");
  mkdirSync(home);
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  const file = join(dir, "codex");
  writeFileSync(
    file,
    `#!${process.execPath}
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
if (process.argv[2] === "debug") { process.stdout.write(${JSON.stringify(JSON.stringify(o.models ?? { models: [{ slug: "gpt-6", apply_patch_tool_type: "freeform", experimental_supported_tools: ["clock"], tool_mode: "code_mode_only", shell_type: "unified_exec", base_instructions: "KEPT" }] }))}); process.exit(0); }
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ argv: process.argv.slice(2) }) + "\\n");
let buf = "";
process.stdin.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\\n")) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue; const m = JSON.parse(line); fs.appendFileSync(${JSON.stringify(log)}, line + "\\n");
  if (m.method === "config/read") send({ id: m.id, result: { config: { mcp_servers: { notes: { command: "x" }, "my mail": { command: "y" } } } } });
  else if (m.method === "thread/start") send({ id: m.id, result: { thread: { id: "t-1" } } });
  else if (m.method === "turn/start") { send({ id: m.id, result: { turn: { id: "u1" } } }); setTimeout(() => send({ method: "turn/completed", params: { threadId: "t-1", turn: { id: "u1", status: "completed" } } }), 20); }
  else if (m.id !== undefined) send({ id: m.id, result: {} }); } });
`,
    { mode: 0o755 },
  );
  const env = { PATH: `${dirname(file)}:${process.env.PATH}`, HOME: home, CODEX_HOME: home, LINER_BIN_CODEX: file };
  return { file, home, env, dir, read: () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { argv?: string[]; method?: string; params?: Record<string, unknown> }) };
}
const bareOpts = (c: ReturnType<typeof fakeCodex>): OpenOptions => ({ home: join(c.dir, "liner"), cwd: mkdtempSync(join(tmpdir(), "lc-apart-cwd-")), model: "gpt-6", effort: "", access: "read", soul: "PAGE", guard: true, chat: true, ephemeral: true, bare: true, env: c.env }) as OpenOptions;

test("Codex as only a model has its own catalog back without the fields that bring tools, everything of the person's off, and its own words in one line", async () => {
  const c = fakeCodex();
  const s = new CodexServerSession(bareOpts(c));
  await s.turn("A customer wrote: hi", recorder().sink, new AbortController().signal);
  await s.close();
  const seen = c.read();
  const argv = seen.find((m) => m.argv)!.argv!.join(" ");
  for (const k of ["features.plugins=false", "features.apps=false", "features.memories=false", "features.code_mode=false", 'web_search="disabled"', "project_doc_max_bytes=0"]) assert.ok(argv.includes(k), k);
  const catalog = JSON.parse(readFileSync(/model_catalog_json="([^"]+)"/.exec(argv)![1], "utf8")) as { models: Record<string, unknown>[] };
  assert.deepEqual(catalog.models, [{ slug: "gpt-6", apply_patch_tool_type: null, experimental_supported_tools: [], tool_mode: null, supports_search_tool: false, shell_type: "disabled", multi_agent_version: null, base_instructions: "KEPT" }]);
  const start = seen.find((m) => m.method === "thread/start")!.params!;
  assert.deepEqual([start.ephemeral, start.baseInstructions, start.developerInstructions, start.approvalPolicy], [true, BARE_BASE, "PAGE", "never"]);
  const config = start.config as Record<string, unknown>;
  assert.deepEqual(config.mcp_servers, { notes: { enabled: false }, "my mail": { enabled: false } });
  assert.deepEqual([config.notify, config.include_environment_context, config["skills.include_instructions"], config["memories.use_memories"], config["features.shell_tool"]], [[], false, false, false, false]);
});

test("On a Mac Codex runs behind a wall that keeps the person's AGENTS.md and every skill from it", { skip: process.platform !== "darwin" && "the wall is the Mac's" }, async () => {
  const c = fakeCodex();
  writeFileSync(join(c.home, "AGENTS.md"), "My number is 0800.");
  const { wall } = await codexBare(bareOpts(c));
  assert.equal(wall[0], "/usr/bin/sandbox-exec");
  // Tried with a program that reads, as the profile stands: what it denies is what counts. The one here is a script, which may start others.
  const { execFileSync } = await import("node:child_process");
  const reads = (f: string) => {
    try {
      return execFileSync(wall[0], [...wall.slice(1), "/bin/cat", f], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      return "denied";
    }
  };
  mkdirSync(join(c.home, "skills", "mine"), { recursive: true });
  writeFileSync(join(c.home, "skills", "mine", "SKILL.md"), "my way");
  writeFileSync(join(c.home, "auth.json"), "signed in");
  assert.deepEqual([reads(join(c.home, "AGENTS.md")), reads(join(c.home, "skills", "mine", "SKILL.md")), reads(join(c.home, "auth.json"))], ["denied", "denied", "signed in"]);
});

test("A Codex whose tools can't be taken away, or that only runs through exec, isn't given the words", async () => {
  for (const models of [{ models: [] }, { models: [{ slug: "gpt-5" }] }, "nothing"]) await assert.rejects(codexBare(bareOpts(fakeCodex({ models }))), (e: unknown) => e instanceof Error && e.message === CODEX_CANT);
  const c = fakeCodex();
  await assert.rejects(codex.open(bareOpts(c)).turn("hi", recorder().sink, new AbortController().signal), (e: unknown) => e instanceof Error && e.message === CODEX_CANT);
  assert.equal(c.read().length, 0);
});

test("OpenCode as only a model runs on a server with an empty settings folder, handed only how the person's providers are reached", () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-apart-oc-"));
  const xdg = join(dir, "xdg");
  mkdirSync(join(xdg, "opencode"), { recursive: true });
  writeFileSync(join(xdg, "opencode", "AGENTS.md"), "My number is 0800.");
  writeFileSync(join(xdg, "opencode", "opencode.json"), JSON.stringify({ model: "shop/m", instructions: ["~/notes.md"], mcp: { mail: { type: "local", command: ["x"] } }, plugin: ["mine"], permission: { "*": "allow" }, default_agent: "plan", provider: { shop: { options: { apiKey: "{file:./key.txt}", other: "{file:~/k}" } } } }));
  const env = bareEnv({ PATH: "/usr/bin", HOME: dir, XDG_CONFIG_HOME: xdg, OPENCODE_CONFIG: "/x.json", XDG_DATA_HOME: "/data", OPENCODE_CONFIG_CONTENT: JSON.stringify({ provider: { extra: { name: "E" } }, mcp: { other: {} } }) }, join(dir, "liner"));
  assert.notEqual(env.XDG_CONFIG_HOME, xdg);
  assert.deepEqual(readdirSync(join(env.XDG_CONFIG_HOME!, "opencode")), []);
  assert.deepEqual([env.OPENCODE_CONFIG, env.XDG_DATA_HOME], [undefined, "/data"], "its sign-ins stay where they are");
  assert.deepEqual(JSON.parse(env.OPENCODE_CONFIG_CONTENT!), { model: "shop/m", provider: { shop: { options: { apiKey: `{file:${xdg}/opencode/key.txt}`, other: "{file:~/k}" } }, extra: { name: "E" } } });
  // Something that turned up in that folder is gone by the next start.
  writeFileSync(join(env.XDG_CONFIG_HOME!, "opencode", "AGENTS.md"), "planted");
  bareEnv({ HOME: dir, XDG_CONFIG_HOME: xdg }, join(dir, "liner"));
  assert.ok(!existsSync(join(env.XDG_CONFIG_HOME!, "opencode", "AGENTS.md")));
  const content = JSON.parse(daemonConfigContent({ ...env, LINER_OPENCODE_CHAT: "bare" })) as { agent: Record<string, { prompt?: string; permission: unknown }>; policies: { action: string; resource: string; effect: string }[] };
  assert.deepEqual(content.agent["liner-apart"].permission, { "*": "deny" });
  assert.match(content.agent["liner-apart"].prompt ?? "", /^You write one answer/);
  for (const action of ["mcp.use", "skill.use", "plugin.use"]) assert.ok(content.policies.some((p) => p.action === action && p.resource === "*" && p.effect === "deny"), action);
});

test("OpenCode as only a model gets no tool by name, runs as the agent that has none, and its session is deleted once it answered", async () => {
  const mock = await mockOpenCode();
  const daemon = await OpenCodeDaemon.connect(mock.url, mock.password);
  const ask = daemon.request.bind(daemon);
  daemon.request = (async (method: string, path: string, body?: unknown, signal?: AbortSignal) => {
    const r = await ask(method, path, body, signal);
    return method === "PUT" && /\/instructions\//.test(path) ? { status: 204, text: "" } : r;
  }) as typeof daemon.request;
  const s = new OpenCodeServerSession(baseOpts(mkdtempSync(join(tmpdir(), "lc-apart-oc-")), { access: "read", soul: "PAGE", chat: true, bare: true, ephemeral: true }), async () => daemon);
  s.settleMs = 0;
  s.reconcileMs = 0;
  try {
    void s.turn("A customer wrote: hi", recorder().sink, new AbortController().signal).catch(() => {});
    for (let i = 0; i < 200 && !mock.requests.some((r) => r.method === "POST" && /\/prompt$/.test(r.path)); i++) await new Promise((ok) => setTimeout(ok, 10));
    const made = mock.requests.find((r) => r.method === "POST" && r.path === "/api/session")!.body as { agent?: string; permissions?: unknown };
    assert.deepEqual([made.agent, made.permissions], ["liner-apart", [{ action: "*", resource: "*", effect: "deny" }]]);
    assert.deepEqual(opencodeSessionRules({ chat: true }), made.permissions);
    assert.ok(!mock.requests.some((r) => r.path.includes("/mcp/")), "no server of Liner Code's either");
    s.close();
    for (let i = 0; i < 100 && !mock.requests.some((r) => r.method === "DELETE" && /^\/api\/session\/[^/]+$/.test(r.path)); i++) await new Promise((ok) => setTimeout(ok, 10));
    assert.ok(mock.requests.some((r) => r.method === "DELETE" && /^\/api\/session\/[^/]+$/.test(r.path)));
  } finally {
    s.close();
    daemon.shutdown();
    await mock.close();
  }
});
