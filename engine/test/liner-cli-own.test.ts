/*
  Liner Code Cli as Liner Code installs it itself (engine/src/own-cli.ts, providers/liner-cli-own.ts), on this computer and on another of
  the person's: fetched with no terminal and checked, run on the API endpoints with only the key it needs, and taken off again. Its
  releases are a stand-in on 127.0.0.1, and the program in them a script that answers `--version` and speaks ACP as the real one does.
  Run with `node --test engine/test/liner-cli-own.test.ts`.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import type { ServerFacts } from "../../contracts/src/servers.ts";
import { LINER_CLI_PROVIDER, LINER_CLI_SYSTEMS, linerCliFits, type Endpoint, type Thread, type ToolCheckRow } from "../../contracts/src/index.ts";
import { modelThere } from "../../ui/src/app/bots/settings/kit-words.ts";
import { createApi } from "../src/api.ts";
import { Computers, toolsOf } from "../src/computers.ts";
import { apiTools, cliModelsOf } from "../src/headless/go.ts";
import { KeyRelay } from "../src/headless/relay.ts";
import { binIn, LINER_CLI_SHA256, LINER_CLI_VERSION, linerCliSystem } from "../src/headless/runners.ts";
import { OwnCli } from "../src/own-cli.ts";
import { endpointProvider } from "../src/providers/endpoint.ts";
import { cliHome, cliModel, cliReaches, cliSettings, linerCliProvider } from "../src/providers/liner-cli-own.ts";
import type { OpenOptions, Provider } from "../src/providers/types.ts";
import { providers, Runtime, runsOwnCli, syncProviders } from "../src/runtime.ts";
import { ServerApis } from "../src/server-models.ts";
import { failedThere, needOf } from "../src/servers.ts";
import { Store } from "../src/store.ts";
import { Updater } from "../src/updates.ts";
import { updateRows } from "../../ui/src/app/update-notices.ts";
import { recorder } from "./acp-fake-agent.ts";
import { boot, fake, makeBot } from "./bots-stand-in.ts";
import { errorOf, factsOf, sent, tool, world } from "./cloud-models-rig.ts";
import { until } from "./headless-fake-door.ts";
import { tmpdir } from "./temp.ts";

const temp = (n: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-owncli-${n}-`)));
const VAR = "LINER_BIN_LINER_CLI";
/** The stand-in runs on every system the tests do; where there is no build for one, there is nothing to install. */
const here = { skip: linerCliSystem() ? false : "there is no build of it for this system" };

/** What the program is: it says its version, and over ACP writes down how it was started and answers. */
const program = (says: string) => `#!${process.execPath}
const fs = require("fs"), path = require("path"), argv = process.argv.slice(2), home = process.env.LINER_CODE_CLI_HOME;
if (argv.includes("--version")) { console.log(${JSON.stringify(says)}); process.exit(0); }
fs.appendFileSync(path.join(home, "started.jsonl"), JSON.stringify({ argv, keys: Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("LINER_ENDPOINT_KEY"))), settings: JSON.parse(fs.readFileSync(path.join(home, "settings.json"), "utf8")) }) + "\\n");
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\\n")) >= 0; ) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} } } } });
    else if (m.method === "session/new") send({ id: m.id, result: { sessionId: "c-1" } });
    else if (m.method === "session/prompt") { send({ method: "session/update", params: { sessionId: "c-1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Hello." } } } }); send({ id: m.id, result: { stopReason: "end_turn" } }); }
    else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`;
/** Its releases: the archive for this system. `asked` is what was fetched. */
async function releases(t: TestContext, says = `Liner Code Cli ${LINER_CLI_VERSION}`) {
  const root = temp("releases");
  const name = `liner-code-cli-${LINER_CLI_VERSION}-${linerCliSystem()}`;
  mkdirSync(join(root, name));
  writeFileSync(join(root, name, "liner-code"), program(says), { mode: 0o755 });
  execFileSync("tar", ["-czf", join(root, "a.tar.gz"), "-C", root, name]);
  const bytes = readFileSync(join(root, "a.tar.gz"));
  const asked: string[] = [];
  const server = createServer((req, res) => (asked.push(req.url ?? ""), void res.writeHead(200).end(bytes)));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => (server.closeAllConnections(), server.close()));
  return { asked, env: { LINER_CLI_RELEASES: `http://127.0.0.1:${(server.address() as { port: number }).port}`, LINER_CLI_SHA256: createHash("sha256").update(bytes).digest("hex") } };
}

const FW: Endpoint = { id: "api-fw", label: "Fireworks", url: "https://api.example.invalid/v1", protocol: "chat", models: ["accounts/fireworks/models/glm-5p4", "tide-2"] };
const AN: Endpoint = { id: "api-an", label: "Anthropic", url: "https://api.anthropic.com/v1", protocol: "anthropic", models: ["claude-haiku-5-5"] };
const LM: Endpoint = { id: "api-lm", label: "LM Studio", url: "http://127.0.0.1:1234/v1", protocol: "chat", models: ["qwen"] };
const LAN: Endpoint = { id: "api-lan", label: "Lab", url: "http://lab.example.invalid/v1", protocol: "chat", models: ["m"] };

test("Every system that has a build has its SHA-256 pinned, and any other is told that there is none", () => {
  assert.deepEqual(LINER_CLI_SYSTEMS.map((s) => linerCliSystem(...(s.split("-") as [string, string]), false)).sort(), Object.keys(LINER_CLI_SHA256).sort());
  for (const sha of Object.values(LINER_CLI_SHA256)) assert.match(sha, /^[0-9a-f]{64}$/);
  assert.deepEqual([linerCliFits("linux", "arm64"), linerCliFits("win32", "x64"), linerCliFits("darwin", "x64")], [false, false, false]);
  assert.equal(linerCliSystem("linux", "x64", true), undefined, "Alpine's C library runs none of them");
});

test("Install fetches Liner Code Cli once, checks it and puts it among the tools with no terminal; Remove takes it off again", here, async (t) => {
  const r = await releases(t);
  const home = temp("home");
  // A newer one is out, which Install goes on to by itself where updates are on: that has tests of its own below.
  const gh = await published(t);
  gh.put(NEXT);
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", HOME: home, ...r.env, LINER_UPDATE_API: gh.env.LINER_UPDATE_API };
  const store = new Store(home);
  store.setSettings({ endpoints: [FW], updateApp: "off" });
  const runtime = new Runtime(store, env);
  t.after(() => (runsOwnCli(undefined), void runtime.shutdown()));
  // A tool that is looked at here would be this computer's own.
  const was = { ...providers };
  for (const id of Object.keys(providers)) delete (providers as Record<string, unknown>)[id];
  t.after(() => void Object.assign(providers, was));
  providers.opencode = { id: "opencode", detect: async () => ({ id: "opencode", label: "OpenCode", available: false, adapter: true, login: "", models: [], supports: {} }) as never, open: () => assert.fail("no session") };
  const api = createApi(store, runtime, env, { ownCli: new OwnCli(home, env), routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, library: false } as never);
  type Row = { id: string; available: boolean; through?: string; detail?: string; models: { id: string; label: string }[] };
  const rows = async (method: string) => (await api.call(method, {})) as Row[];
  const row = async (method: string) => (await rows(method)).find((p) => p.id === LINER_CLI_PROVIDER)!;
  const fireworks = async () => (await rows("providers.refresh")).find((p) => p.id === "opencode.api-fw")!;
  assert.equal((await row("providers.refresh")).available, false, "listed, and not here yet");
  assert.deepEqual(r.asked, [], "nothing is fetched until it is asked for");
  assert.deepEqual([(await fireworks()).available, (await fireworks()).detail], [false, "Needs Liner Code Cli, which runs API models"]);
  const on = await row("linerCli.install");
  assert.equal(on.available, true);
  assert.deepEqual(on.models, [], "they are the endpoint's own in the picker, not there twice");
  assert.deepEqual([(await fireworks()).available, (await fireworks()).through, (await fireworks()).models.map((m) => m.id)], [true, "liner-cli", FW.models]);
  await api.call("linerCli.install", {});
  assert.equal(r.asked.length, 1);
  const found = async (id: string = LINER_CLI_PROVIDER) => ((await api.call("tools.checked", {})) as ToolCheckRow[]).find((x) => x.tool === id)?.checks.find((c) => c.id === "found")?.state;
  assert.deepEqual([await found(), await found("opencode.api-fw")], ["passed", "passed"], "Settings reads this, and would go on saying that it isn't here");
  assert.match(r.asked[0], new RegExp(`^/v${LINER_CLI_VERSION}/liner-code-cli-${LINER_CLI_VERSION}-`));
  assert.equal((await row("linerCli.remove")).available, false);
  assert.equal(await found(), "failed");
  assert.equal((await fireworks()).available, false);
  assert.deepEqual(readdirSync(join(home, "runners")), []);
  assert.deepEqual(gh.out.asked, [], "with updates on Never, GitHub isn't asked for a newer one");
});

test("An archive that isn't the published one, or a program that doesn't run on this computer, is refused in words and leaves nothing in use", here, async (t) => {
  const bad = await releases(t);
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", ...bad.env, LINER_CLI_SHA256: "0".repeat(64) };
  await assert.rejects(new OwnCli(temp("sha"), env).install(), /isn't the file Liner Code Cli published/);
  assert.equal(env[VAR], undefined);
  const old = await releases(t, "/lib64/libc.so.6: version `GLIBC_2.34' not found");
  const other: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", ...old.env };
  await assert.rejects(new OwnCli(temp("glibc"), other).install(), /doesn't run on this computer\. It needs a Mac with Apple Silicon/);
  assert.equal(other[VAR], undefined);
});

test("After an update of Liner Code the Liner Code Cli from before is used until the newer one is here, and then goes", here, async (t) => {
  const r = await releases(t);
  const home = temp("update");
  const before = join(home, "runners", "liner-cli-0.0.1", "liner-code");
  mkdirSync(dirname(before), { recursive: true });
  writeFileSync(before, program("Liner Code Cli 0.0.1"), { mode: 0o755 });
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", ...r.env };
  new OwnCli(home, env).start();
  assert.equal(env[VAR], before);
  const now = binIn(join(home, "runners"), "liner-cli");
  await until(() => env[VAR] === now, 10_000, "the newer one");
  assert.deepEqual(readdirSync(join(home, "runners")), [`liner-cli-${LINER_CLI_VERSION}`]);
});

test("Its settings name each endpoint as a service and hold no key, and one it can't reach isn't offered", () => {
  const s = cliSettings([FW, AN], (e) => e.id === "api-fw" || e.id === "api-an");
  const { providers: p, search, ask } = JSON.parse(s) as { providers: Record<string, Record<string, unknown>>; search: string; ask: boolean };
  assert.deepEqual([search, ask], ["off", true], "its own web search sends the words to a service nobody here named");
  assert.deepEqual([p["api-fw"].format, p["api-fw"].url, p["api-fw"].key_name], ["chat", "https://api.example.invalid/v1", "LINER_ENDPOINT_KEY_API_FW"]);
  // It adds /v1 itself there, and Anthropic takes a key in a header of its own.
  assert.deepEqual([p["api-an"].format, p["api-an"].url, p["api-an"].key_header], ["claude", "https://api.anthropic.com", "x-api-key"]);
  assert.deepEqual(cliModelsOf([FW, LM, LAN]).map((m) => m.ref), ["acp.liner-cli:api-fw/accounts/fireworks/models/glm-5p4", "acp.liner-cli:api-fw/tide-2"]);
});

test("A session is started with the key of the endpoint it runs on and no other, and opens again on another endpoint's model or with a new key", here, async (t) => {
  const r = await releases(t);
  const home = temp("session");
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", HOME: home, ...r.env };
  await new OwnCli(home, env).install();
  const keys = new Map([["api-fw", "fw-real-key-1234"], ["api-an", "an-real-key-1234"]]);
  const p = linerCliProvider({ home, endpoints: () => [LAN, FW, LM, AN], key: (id) => keys.get(id) });
  assert.deepEqual((await p.detect(env)).models.map((m) => m.id), ["api-fw/accounts/fireworks/models/glm-5p4", "api-fw/tide-2", "api-lm/qwen", "api-an/claude-haiku-5-5"]);
  const open = { home, cwd: home, model: "api-fw/tide-2", effort: "medium", access: "read", guard: true, env, mcp: { command: "liner", args: [], env: {} } } as unknown as OpenOptions;
  const s = p.open(open);
  const text: string[] = [];
  const turn = async () => {
    const { sink } = recorder(true);
    sink.text = (x) => void text.push(x);
    await s.turn("Hello", sink, new AbortController().signal, [], { own: "Hello" });
  };
  const started = () => readFileSync(join(cliHome(home), "started.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { argv: string[]; keys: Record<string, string>; settings: unknown });
  try {
    await turn();
    assert.ok(text.join("").includes("Hello."));
    assert.deepEqual(started().map((x) => x.keys), [{ LINER_ENDPOINT_KEY_API_FW: "fw-real-key-1234" }]);
    assert.ok(!JSON.stringify(started()[0].settings).includes("real-key"), "no key is in its settings");
    assert.equal(s.outdated?.(), false);
    keys.set("api-fw", "fw-new-key-1234");
    assert.ok(s.outdated?.(), "another key opens it again before its next turn");
  } finally {
    await s.close();
  }
  const a = p.open({ ...open, model: "api-an/claude-haiku-5-5" });
  try {
    await a.turn("Hello", recorder(true).sink, new AbortController().signal, [], { own: "Hello" });
    assert.deepEqual(started().at(-1)!.keys, { LINER_ENDPOINT_KEY_API_AN: "an-real-key-1234" });
  } finally {
    await a.close();
  }
  assert.throws(() => p.open({ ...open, model: "api-gone/x" }), /isn't in Settings any more/);
  assert.throws(() => p.open({ ...open, model: "api-lan/m" }), /can't reach Lab: its address isn't https/);
});

test("An API endpoint runs on Liner Code Cli where that is installed, but for what only OpenCode can do while it is here too", async () => {
  const opened: { by: string; o: OpenOptions }[] = [];
  const stand = (id: string): Provider => ({ id: id as Provider["id"], detect: async () => ({ id, label: id, available: id === "opencode" ? has.openCode : has.cli, adapter: true, login: "", models: [], supports: {} }) as never, open: (o) => (opened.push({ by: id, o }), { turn: async () => {}, close() {} }) });
  const has = { cli: true, openCode: true };
  const on = (e: Endpoint) => endpointProvider(stand("opencode"), e, () => "k", { cli: { provider: stand(LINER_CLI_PROVIDER), here: () => has.cli, openCode: () => has.openCode, reaches: cliReaches, model: cliModel } });
  const p = on(FW);
  assert.equal(p.id, "opencode.api-fw", "what is saved under it stays its own");
  const open = (x: Partial<OpenOptions> = {}) => (p.open({ home: "/h", cwd: "/p", model: "tide-2", effort: "", access: "ask", soul: "", guard: true, env: {}, ...x }), opened.at(-1)!);
  const plain = open();
  assert.deepEqual([plain.by, plain.o.model, plain.o.provider], [LINER_CLI_PROVIDER, "api-fw/tide-2", "opencode.api-fw"]);
  const cut = (at?: number) => open({ compactAt: at }).o.compactAt;
  assert.ok(cut()! > 100_000);
  assert.equal(cut(100_000), 100_000, "where the person said to make room is kept");
  const http = { name: "x", http: { url: "https://x.example.invalid", headers: {} } };
  const only: Partial<OpenOptions>[] = [{ resume: "ses_1" }, { scan: true }, { connections: [http] }];
  for (const x of only) assert.deepEqual([open(x).by, p.under!(x)], ["opencode", "opencode"], JSON.stringify(x));
  assert.equal(open({ resume: "01a2cf57-6aea-787f-9c7b-eb74e0164ad9", connections: [{ name: "y", stdio: { command: "y", args: [], env: {} } }] }).by, LINER_CLI_PROVIDER);
  has.openCode = false;
  for (const x of only) assert.equal(open(x).by, LINER_CLI_PROVIDER, "with no OpenCode it is that or nothing");
  assert.equal(on(LAN).under!({}), "opencode", "plain http off this computer is one it can't call");
  has.cli = false;
  assert.equal((await p.detect({})).detail, "Needs Liner Code Cli, which runs API models");
  assert.equal((await on(LAN).detect({})).detail, "Needs OpenCode, which runs API models");
  has.openCode = true;
  assert.deepEqual([(await p.detect({})).through, open().by], ["opencode", "opencode"], "taken off, they go on through OpenCode as before");
});

test("A session on an endpoint gets what suits the tool that runs it: agents of Liner Code Cli's own there, and none of Liner Code's on OpenCode", () => {
  const home = temp("runs");
  const store = new Store(home);
  store.setSettings({ endpoints: [FW] });
  const runtime = new Runtime(store, { PATH: "/usr/bin:/bin", HOME: home });
  let here = true;
  runsOwnCli(home, { now: () => here, openCode: () => true });
  try {
    syncProviders(store.settings);
    assert.equal(runtime.runsOn("opencode.api-fw"), LINER_CLI_PROVIDER);
    const t = { id: "th_1", projectId: "pr_1", agent: "@opencode.api-fw:tide-2", access: "ask" } as Thread;
    assert.equal(runtime.runsOn("opencode.api-fw", t, "opencode.api-fw:ses_1"), "opencode", "a conversation OpenCode began stays with it");
    assert.equal(runtime.runsOn("opencode.api-fw", t, "codex:ses_1"), LINER_CLI_PROVIDER, "one of another tool's says nothing of it");
    here = false;
    assert.equal(runtime.runsOn("opencode.api-fw", t), "opencode");
    assert.equal(runtime.runsOn("codex"), "codex");
  } finally {
    runsOwnCli(undefined);
    syncProviders({ ...store.settings, endpoints: [] });
    void runtime.shutdown();
  }
});

test("On this computer a session's program holds a token in place of the key, which the commands an agent runs could read", here, async (t) => {
  const r = await releases(t);
  const home = temp("lent");
  const asked: (string | undefined)[] = [];
  const service = createServer((req, res) => (asked.push(req.headers.authorization), void res.writeHead(200).end("{}")));
  await new Promise<void>((ok) => service.listen(0, "127.0.0.1", ok));
  t.after(() => void service.close());
  const e: Endpoint = { ...FW, url: `http://127.0.0.1:${(service.address() as { port: number }).port}/v1` };
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", HOME: home, ...r.env };
  const own = new OwnCli(home, env);
  await own.install();
  const p = linerCliProvider({ home, endpoints: () => [e], key: () => "fw-real-key-1234", lend: (...x) => own.lend(...x) });
  const s = p.open({ home, cwd: home, model: "api-fw/tide-2", effort: "", access: "read", guard: true, env, mcp: { command: "liner", args: [], env: {} } } as unknown as OpenOptions);
  try {
    await s.turn("Hello", recorder(true).sink, new AbortController().signal, [], { own: "Hello" });
    assert.equal(s.outdated?.(), false);
  } finally {
    await s.close();
  }
  const said = readFileSync(join(cliHome(home), "started.jsonl"), "utf8");
  assert.ok(!said.includes("fw-real-key"), "neither its environment nor its settings have the key");
  const { keys, settings } = JSON.parse(said.trim().split("\n").at(-1)!) as { keys: Record<string, string>; settings: { providers: Record<string, { url: string }> } };
  const at = settings.providers["api-fw"].url;
  assert.notEqual(at, e.url);
  await fetch(`${at}/models`, { headers: { authorization: `Bearer ${keys.LINER_ENDPOINT_KEY_API_FW}` } });
  assert.equal((await fetch(`${at}/models`, { headers: { authorization: "Bearer guess" } })).status, 401);
  assert.deepEqual(asked, ["Bearer fw-real-key-1234"], "the service is sent the key, and nothing without the token");
  env.HTTPS_PROXY = "http://proxy.example.invalid:8080";
  assert.equal(own.lend("api-fw", e.url, "k"), undefined, "only the program itself knows the way out through a proxy");
});

test("The model lists Liner Code Cli kept go as Liner Code starts, since each is under an address that is gone by then", here, async (t) => {
  const r = await releases(t);
  const home = temp("lists");
  const list = join(cliHome(home), "models.json");
  mkdirSync(dirname(list), { recursive: true });
  writeFileSync(list, "{}");
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", ...r.env, [VAR]: "/bin/true" };
  new OwnCli(home, env).start();
  await until(() => !existsSync(list), 5_000, "the old lists to go");
});

test("Behind the relay Anthropic is sent its key as a key when the tool showed a bearer alone, and any other service the bearer it was shown", async () => {
  const relay = await new KeyRelay().start();
  const real = globalThis.fetch;
  const sent: { host: string; key: string | null; bearer: string | null }[] = [];
  globalThis.fetch = (async (u: string | URL, o: RequestInit = {}) => {
    const { hostname } = new URL(u);
    if (hostname === "127.0.0.1") return real(u, o);
    const h = new Headers(o.headers);
    sent.push({ host: hostname, key: h.get("x-api-key"), bearer: h.get("authorization") });
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    for (const host of ["api.anthropic.com", "api.deepseek.com"]) {
      const at = relay.set(host, `https://${host}`, "sk-real-key-1234");
      await (await fetch(`${at.url}/v1/messages`, { method: "POST", headers: { authorization: `Bearer ${at.token}` }, body: "{}" })).text();
    }
    assert.deepEqual(sent, [{ host: "api.anthropic.com", key: "sk-real-key-1234", bearer: null }, { host: "api.deepseek.com", key: null, bearer: "Bearer sk-real-key-1234" }]);
  } finally {
    globalThis.fetch = real;
    relay.close();
  }
});

test("A computer installs Liner Code Cli when it is switched on for it, says its models, and takes it off when it is switched off", { ...here, timeout: 60_000 }, async (t) => {
  const r = await releases(t);
  const w = await world("owncli", { linerCli: true }, { env: r.env });
  try {
    await until(() => tool(w, LINER_CLI_PROVIDER)?.why === undefined && tool(w, LINER_CLI_PROVIDER) !== undefined, 15_000, "Liner Code Cli to be installed");
    assert.deepEqual(tool(w, LINER_CLI_PROVIDER)!.models.map((m) => m.ref), ["acp.liner-cli:fw/accounts/fireworks/models/glm-5p4", "acp.liner-cli:fw/tide-2"]);
    assert.ok(factsOf(w)!.runners.includes("liner-cli"));
    await until(() => w.d.runtime.providerInfo.some((p) => p.id === LINER_CLI_PROVIDER && p.available), 8000, "it to be among the tools");
    // A session the Mac starts on it runs on it and on nothing else, with the relay's address and token, never the key.
    await sent(w, { kind: "start", threadId: "th_cli", text: "Hello", agent: "acp.liner-cli:fw/tide-2" });
    await until(() => w.d.store.threads.find((x) => x.id === "th_cli")?.status === "done", 15_000, "the session's turn");
    assert.equal(w.d.store.thread("th_cli").agent, "@acp.liner-cli:fw/tide-2");
    await sent(w, { kind: "start", threadId: "th_none", text: "Hello", agent: "acp.liner-cli:fw/not-there" });
    assert.match(errorOf(w, "th_none"), /has no model "fw\/not-there"/);
    const started = readFileSync(join(cliHome(w.home), "started.jsonl"), "utf8");
    assert.ok(!started.includes("fw-real-key"), "the key stays with the relay");
    assert.match(started, /"key_name":"LINER_ENDPOINT_KEY_FW"/);
    w.door.config = { ...w.door.config, linerCli: undefined };
    w.door.inbox.push({ kind: "config", id: "c_off" });
    await until(() => factsOf(w)?.tools !== undefined && !tool(w, LINER_CLI_PROVIDER), 10_000, "it to be gone from what the computer says");
    assert.equal(existsSync(join(w.home, "runners", `liner-cli-${LINER_CLI_VERSION}`)), false);
    assert.equal(LINER_CLI_PROVIDER in providers, false);
    await sent(w, { kind: "start", threadId: "th_off", text: "Hello", agent: "acp.liner-cli:fw/tide-2" });
    assert.match(errorOf(w, "th_off"), /Liner Code Cli isn't on for this computer/);
  } finally {
    await w.down();
    runsOwnCli(undefined);
  }
});

test("This Mac offers Liner Code Cli on a computer only where it is switched on, held to the endpoints that computer may use, and asks for an update of an older Liner Code", async () => {
  const home = temp("mac");
  const store = new Store(home);
  store.setSettings({ endpoints: [FW, AN, LM] });
  const computers = new Computers({ store, key: (n) => (n === "endpoint.api-fw" ? "fw-real-key-1234" : undefined), door: () => ({ on: false, port: 0 }), env: { HOME: home } });
  try {
    const put = (c: object) => (computers as unknown as { data: { computers: object[] } }).data.computers.push({ id: "c1", name: "harbor", pairedAt: 1, endpoints: ["api-fw", "api-lm"], botAnswers: false, keepKeys: true, access: "ask", opencodeGo: false, keyHash: "x", projectId: "p", seq: 0, inbox: [], ...c });
    put({ facts: { platform: "linux", arch: "x64", cores: 1, memoryTotal: 1, memoryFree: 1, node: "24", version: "0.0.1", runners: ["opencode"], maxAgents: 1, tools: [] } });
    const cli = () => computers.agents().c1.tools.find((x) => x.kind === "cli");
    assert.equal(cli(), undefined);
    const c = computers.update("c1", { linerCli: true });
    assert.equal(c.linerCli, true);
    assert.equal(computers.configOf(c as never).linerCli, true, "the computer is told");
    assert.deepEqual([cli()!.why, cli()!.detail], ["failed", "It needs a newer Liner Code on harbor."]);
    assert.deepEqual(cli()!.models.map((m) => m.ref), ["acp.liner-cli:api-fw/accounts/fireworks/models/glm-5p4", "acp.liner-cli:api-fw/tide-2"]);
    computers.update("c1", { endpoints: [] });
    assert.equal(cli()!.why, "no-key");
    assert.equal("linerCli" in computers.update("c1", { linerCli: false }), false);
    assert.equal(cli(), undefined);
  } finally {
    computers.stop();
  }
  // What it says of its models is its own only for those endpoints.
  const said = toolsOf([{ id: LINER_CLI_PROVIDER, kind: "cli", label: "<b>x</b>", models: [{ ref: "acp.liner-cli:api-fw/a", label: "A" }, { ref: "acp.liner-cli:api-an/b", label: "B" }, { ref: "claude:c", label: "C" }] }], ["api-fw"]);
  assert.deepEqual(said, [{ id: LINER_CLI_PROVIDER, kind: "cli", label: "Liner Code Cli", models: [{ ref: "acp.liner-cli:api-fw/a", label: "A" }] }]);
});

test("Where one endpoint's key was turned away Liner Code Cli still offers the others, and says so only once none is left", () => {
  const states = new Map([["liner-cli", { state: "ready", path: "/x", from: "runners" }]]) as never;
  const at = (refused: string[], endpoints = [FW, AN]) => apiTools({ endpoints, relay: { refused: (n: string) => refused.includes(n), doubted: () => false } as never, states, cli: true }).at(-1)!;
  assert.deepEqual(at(["api-fw"]).models.map((m) => m.ref), ["acp.liner-cli:api-an/claude-haiku-5-5"]);
  assert.equal(at(["api-fw"]).why, undefined);
  assert.equal(at(["api-fw", "api-an"]).why, "refused");
  assert.equal(at([], []).why, "no-key");
});

test("A server's bots may think with Liner Code Cli once the Mac switched it on there, and hear what is missing in words", { ...here, timeout: 60_000 }, async (t) => {
  const r = await releases(t);
  const home = temp("server");
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", HOME: home, LINER_BIN_OPENCODE: "/bin/true", ...r.env };
  const apis = new ServerApis({ home, env, keys: new Map(), major: async () => 2, warm: async () => ({ code: 0, stderr: "" }) as never });
  t.after(() => apis.stop());
  await apis.start();
  const agent = "@acp.liner-cli:api-fw/tide-2";
  assert.match(apis.lent(agent)?.no ?? "", /doesn't let the bots on this computer use Liner Code Cli/);
  apis.set({ endpoints: [FW], keys: { "endpoint.api-fw": "fw-real-key-1234" }, opencodeGo: false, keepKeys: true, linerCli: true });
  assert.equal(apis.hasCli, true);
  await until(() => !apis.tools().find((x) => x.kind === "cli")?.why, 15_000, "Liner Code Cli on the server");
  assert.deepEqual(apis.lent(agent), {});
  assert.match(apis.lent("@acp.liner-cli:api-an/x")?.no ?? "", /that API endpoint/);
  assert.equal(env[VAR], binIn(join(home, "runners"), "liner-cli"), "the engine finds it for its sessions");
  // Kept for the next start, and gone with the switch.
  assert.equal(JSON.parse(readFileSync(join(home, "server-models", "given.json"), "utf8")).linerCli, true);
  apis.set({ endpoints: [FW], keys: {}, opencodeGo: false, keepKeys: true });
  assert.equal(apis.tools().some((x) => x.kind === "cli"), false);
  assert.equal(env[VAR], undefined);
  assert.equal(existsSync(binIn(join(home, "runners"), "liner-cli")), false);
});

test("A bot on Liner Code Cli may move to a server and takes its endpoint's key along, and New bot says what is installed there with it", async () => {
  assert.equal(needOf("@acp.liner-cli:api-fw/tide-2"), "api-fw");
  assert.equal(failedThere({ models: [{ id: "api-fw", kind: "endpoint", label: "Fireworks", models: [], why: "failed" }] } as unknown as ServerFacts, LINER_CLI_PROVIDER, false), undefined, "OpenCode failing there says nothing of it");
  const f = fake();
  try {
    const e = boot();
    e.store.setSettings({ endpoints: [FW, LM] });
    const bot = await makeBot(e);
    const on = async (agent: string) => (e.store.putBot({ ...e.store.bot(bot.id), agent }), e.bots.move.plan({ botId: bot.id, server: true }));
    assert.equal((await on("@acp.liner-cli:api-fw/tide-2")).can, true);
    assert.match((await on("@acp.liner-cli:api-lm/qwen")).why ?? "", /LM Studio, which runs on this Mac itself/);
    assert.match((await on("@acp.goose:default")).why ?? "", /only on this Mac/);
  } finally {
    f.restore();
  }
  const ref = "acp.liner-cli:api-fw/tide-2";
  const may = { endpoints: ["api-fw"], opencodeGo: false, keepKeys: true };
  const there = (o: object) => modelThere(ref, "harbor", [], { models: [], labels: [FW, LM], may, ...o });
  assert.equal(there({})?.words, "Liner Code Cli is installed on harbor with the bot.");
  assert.equal(there({ may: { ...may, linerCli: true } }), undefined);
  assert.equal(there({ models: [{ id: LINER_CLI_PROVIDER, kind: "cli", label: "", models: [], why: "failed", detail: "No build." }] })?.stops, true);
  assert.equal(modelThere("acp.liner-cli:api-lm/qwen", "harbor", [], { models: [], labels: [FW, LM], may })?.stops, true);
});

test("Behind the relay OpenCode Go hears which conversation a chat is of, the same one each turn, and no other service does", async () => {
  const relay = await new KeyRelay().start();
  const real = globalThis.fetch;
  const sent: Headers[] = [];
  globalThis.fetch = (async (u: string | URL, o: RequestInit = {}) => {
    if (new URL(u).hostname === "127.0.0.1") return real(u, o);
    sent.push(new Headers(o.headers));
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  const ask = async (url: string, headers: Record<string, string>) => {
    const at = relay.set("api-x", url, "k");
    await (await fetch(`${at.url}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${at.token}`, ...headers }, body: "{}" })).text();
    return sent.at(-1)!;
  };
  try {
    const go = "https://opencode.ai/inference/go/openai/v1";
    const [one, same, other] = [await ask(go, { "x-session-affinity": "talk-1" }), await ask(go, { "x-session-affinity": "talk-1" }), await ask(go, { "x-session-affinity": "talk-2" })].map((h) => h.get("x-opencode-session"));
    assert.match(one ?? "", /^liner-[0-9a-f]{32}$/);
    assert.deepEqual([same === one, other === one], [true, false]);
    assert.match(sent[0].get("user-agent") ?? "", /^Liner-Code\//);
    assert.equal((await ask(go, { "x-opencode-session": "ses_1", "user-agent": "opencode/2" })).get("x-opencode-session"), "ses_1", "OpenCode's own is taken away");
    assert.equal(sent.at(-1)!.get("user-agent"), "opencode/2");
    assert.equal((await ask("https://api.example.invalid/v1", { "x-session-affinity": "talk-1" })).get("x-opencode-session"), null);
  } finally {
    globalThis.fetch = real;
    relay.close();
  }
  const go: Endpoint = { id: "api-go", label: "Go", url: "https://opencode.ai/inference/go/anthropic", protocol: "anthropic", models: ["claude-haiku-5-5"] };
  assert.equal(JSON.parse(cliSettings([go], () => true)).providers["api-go"].caching, false, "it says no conversation where it asks for caching");
});

/** GitHub's word of the newest release, and the archives of each. `out` is what is out now: its version, and what the program in it says and answers. */
async function published(t: TestContext) {
  const root = temp("published");
  const out = { version: "0.0.0", sha: "", bytes: Buffer.alloc(0), asked: [] as string[] };
  const put = (version: string, o: { says?: string; pipe?: number; sha?: string } = {}) => {
    const name = `liner-code-cli-${version}-${linerCliSystem()}`;
    mkdirSync(join(root, name), { recursive: true });
    writeFileSync(join(root, name, "liner-code"), program(o.says ?? `Liner Code Cli ${version}`).replace("agentCapabilities: {", `agentCapabilities: { _meta: { "liner-code": { pipe: ${o.pipe ?? 1} } },`).replace(/^fs\.appendFileSync.*$/m, ""), { mode: 0o755 });
    execFileSync("tar", ["-czf", join(root, "a.tar.gz"), "-C", root, name]);
    const bytes = readFileSync(join(root, "a.tar.gz"));
    Object.assign(out, { version, bytes, sha: o.sha ?? createHash("sha256").update(bytes).digest("hex") });
  };
  const server = createServer((req, res) => {
    out.asked.push(req.url ?? "");
    if (req.url !== "/repos/lynnarize/Liner-Code-CLI/releases/latest") return void (req.url?.startsWith("/repos/") ? res.writeHead(404).end("{}") : res.writeHead(200).end(out.bytes));
    const name = `liner-code-cli-${out.version}-${linerCliSystem()}.tar.gz`;
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ tag_name: `v${out.version}`, html_url: "", assets: [{ id: 1, name, size: out.bytes.length, url: "", digest: `sha256:${out.sha}` }] }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => (server.closeAllConnections(), server.close()));
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { out, put, env: { LINER_CLI_RELEASES: at, LINER_UPDATE_API: at, LINER_UPDATE_REPO: "o/n", LINER_APP_VERSION: "1.0.0" } };
}
/** A home with the version this Liner Code names already in it, in use, and an updater over it. */
async function withCli(t: TestContext, o: { version?: string } = {}) {
  const gh = await published(t);
  const home = temp("up");
  const at = (v: string) => join(home, "runners", `liner-cli-${v}`, "liner-code");
  const version = o.version ?? LINER_CLI_VERSION;
  mkdirSync(dirname(at(version)), { recursive: true });
  writeFileSync(at(version), program(`Liner Code Cli ${version}`), { mode: 0o755 });
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", HOME: home, ...gh.env };
  const own = new OwnCli(home, env);
  own.start();
  const store = new Store(home);
  const work = { busy: 0, restarted: [] as string[] };
  const make = (app = "1.0.0") => new Updater(store, { ...env, LINER_APP_VERSION: app }, { working: (f) => (f === LINER_CLI_PROVIDER ? work.busy : 0), restartIdle: (f) => void work.restarted.push(f) }, () => {}, { cli: own });
  const row = (up: Updater) => up.state.tools.find((x) => x.id === LINER_CLI_PROVIDER);
  const fetched = () => gh.out.asked.filter((u) => u.endsWith(".tar.gz")).length;
  return { ...gh, home, at, env, own, store, work, make, row, fetched };
}
const NEXT = "99.0.0";

test("A newer Liner Code Cli goes in by itself once no session works on it, and the next start uses it and clears away the older", here, async (t) => {
  const w = await withCli(t);
  w.put(NEXT);
  w.work.busy = 2;
  const up = w.make();
  await up.auto();
  assert.deepEqual([w.row(up)?.state, w.row(up)?.busy, w.fetched()], ["waiting", 2, 0], "the tools' own setting is Ask me, and this one doesn't go by it");
  assert.deepEqual(updateRows(up.state, { app: "auto", tools: "notify" }, { native: true }), [], "it is in the background, and says nothing beside your circle");
  w.work.busy = 0;
  await (up as unknown as { next(): Promise<void> }).next();
  assert.deepEqual([w.row(up)?.state, w.row(up)?.from, w.row(up)?.current], ["updated", LINER_CLI_VERSION, NEXT]);
  assert.deepEqual([w.env[VAR], w.own.version, w.work.restarted], [w.at(NEXT), NEXT, [LINER_CLI_PROVIDER]]);
  assert.ok(existsSync(w.at(LINER_CLI_VERSION)), "a session may still be at work in the older one");
  await w.own.install();
  assert.equal(w.own.version, NEXT, "a press of Install takes the newer one away");
  const again: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin" };
  new OwnCli(w.home, again).start();
  assert.equal(again[VAR], w.at(NEXT));
  assert.deepEqual(readdirSync(join(w.home, "runners")), [`liner-cli-${NEXT}`]);
});

test("A Liner Code Cli that this Liner Code can't drive is left alone, fetched once, until a newer Liner Code is here", here, async (t) => {
  const w = await withCli(t);
  w.put(NEXT, { pipe: 2 });
  const up = w.make();
  await up.auto();
  await until(() => w.row(up)?.state === "current");
  assert.match(w.row(up)?.error ?? "", /needs a newer Liner Code/);
  assert.equal(w.own.version, LINER_CLI_VERSION);
  assert.equal(existsSync(w.at(NEXT)), false);
  await up.auto();
  await w.make().auto();
  assert.equal(w.fetched(), 1, "it is fetched again at every look, or after a restart");
  const newer = w.make("2.0.0");
  await newer.auto();
  await until(() => w.fetched() === 2);
});

test("A newer Liner Code Cli that isn't the published file, doesn't start or is another version than it says leaves the one here in use", here, async (t) => {
  for (const [o, says] of [[{ sha: "0".repeat(64) }, /isn't the file Liner Code Cli published/], [{ says: "GLIBC_2.99 not found" }, /doesn't run on this computer/], [{ says: "Liner Code Cli 98.0.0" }, /says it is 98\.0\.0/]] as const) {
    const w = await withCli(t);
    w.put(NEXT, o);
    const up = w.make();
    await up.auto();
    await until(() => w.row(up)?.state === "failed");
    assert.match(w.row(up)?.error ?? "", says);
    assert.deepEqual([w.own.version, readdirSync(join(w.home, "runners")), w.work.restarted], [LINER_CLI_VERSION, [`liner-cli-${LINER_CLI_VERSION}`], []]);
  }
});

test("Liner Code Cli goes by Liner Code's own update setting: with Never nothing is asked, with Ask me it waits for a press", here, async (t) => {
  const w = await withCli(t);
  w.put(NEXT);
  w.store.setSettings({ updateApp: "off", updateTools: "auto" });
  const up = w.make();
  await up.auto();
  assert.equal(w.out.asked.some((u) => u.includes("Liner-Code-CLI")), false);
  w.store.setSettings({ updateApp: "notify" });
  await up.auto();
  assert.equal(w.row(up)?.state, "available");
  assert.deepEqual(updateRows(up.state, { app: "notify", tools: "off" }, { native: true }).filter((r) => r.id === LINER_CLI_PROVIDER).map((r) => [r.state, r.act]), [["out", "update"]]);
  up.updateTool(LINER_CLI_PROVIDER);
  await until(() => w.own.version === NEXT);
});

test("A Liner Code Cli removed while its update is on its way stays removed, and one the person set by hand is never updated", here, async (t) => {
  const w = await withCli(t);
  w.put(NEXT);
  const going = w.own.update(NEXT, w.out.sha);
  w.own.remove();
  await going;
  assert.deepEqual([w.own.here, readdirSync(join(w.home, "runners"))], [false, []]);
  const up = new Updater(w.store, w.env, { working: () => 0, restartIdle: () => {} }, () => {}, { cli: new OwnCli(w.home, { [VAR]: "/opt/mine/liner-code" }) });
  await up.check();
  assert.equal(w.row(up), undefined);
});

test("An endpoint's session counts as one on Liner Code Cli where that runs it, so an update waits for it", here, async (t) => {
  const home = temp("isOn");
  const runtime = new Runtime(new Store(home), { PATH: "/usr/bin:/bin", HOME: home });
  const was = { ...providers };
  t.after(() => (void runtime.shutdown(), void Object.assign(providers, was), void delete providers["opencode.api-fw"]));
  let on: string = LINER_CLI_PROVIDER;
  providers["opencode.api-fw"] = { id: "opencode.api-fw", under: () => on } as never;
  const r = runtime as unknown as { live: Map<string, unknown>; atWork: () => boolean };
  r.live.set("t1:a", { provider: "opencode.api-fw" });
  r.atWork = () => true;
  assert.equal(runtime.working(LINER_CLI_PROVIDER), 1);
  on = "opencode";
  assert.equal(runtime.working(LINER_CLI_PROVIDER), 0);
  r.live.clear();
});

test("A Liner Code Cli removed while it is being installed stays removed, and asked for again it comes", here, async (t) => {
  const r = await releases(t);
  const home = temp("removed");
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", ...r.env };
  const own = new OwnCli(home, env);
  const going = own.install();
  await until(() => r.asked.length > 0, 10_000, "the download");
  own.remove();
  await going;
  assert.deepEqual([own.here, readdirSync(join(home, "runners"))], [false, []]);
  const again = own.install();
  own.remove();
  await Promise.all([again, own.install()]);
  assert.ok(own.here && existsSync(env[VAR]!));
});
