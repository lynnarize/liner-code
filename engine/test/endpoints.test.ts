/*
  API endpoints run through OpenCode, whatever protocol they speak: what it is handed (its environment, its settings, the model by
  its name, how much it holds), what the model picker gets, how a refused key is said, and the lookup of an endpoint's models. Run
  with `node --test engine/test/endpoints.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { Endpoint, ProviderInfo } from "../../contracts/src/index.ts";
import { endpointKey, endpointLimit, OUTPUT_MOST, VOUCHER } from "../../contracts/src/index.ts";
import { endpointModels, endpointOptions, endpointProvider, hostOf, KEY_VAR, withFacts } from "../src/providers/endpoint.ts";
import type { OpenOptions, Provider, ProviderSession, TurnSink, WakeTurn } from "../src/providers/types.ts";
import { askEndpoint } from "../src/providers/plain.ts";
import { kindOf } from "../src/problems.ts";
import { linerName, providers, syncProviders, toolsNote } from "../src/runtime.ts";
import { defaultSettings } from "../src/store.ts";

const ep = (protocol: Endpoint["protocol"], url = "https://api.example.com/v1/"): Endpoint => ({ id: "api-ex", label: "Example", url, protocol, models: ["ex-large", "ex-small"] });
const env = { PATH: "/usr/bin", ANTHROPIC_API_KEY: "sk-ant-ours", OPENAI_API_KEY: "sk-ours" };
type Handed = { model: string; compaction?: unknown; provider: Record<string, { npm: string; name: string; options: { baseURL: string; apiKey?: string; headers?: Record<string, string> }; models: Record<string, { limit: { context: number; output: number } }> }> };
const handed = (e: Endpoint, model = e.models[0], key: string | undefined = "sk-x") => JSON.parse(String(endpointOptions(e, model, key, env).env.OPENCODE_CONFIG_CONTENT)) as Handed;

test("endpoints: every protocol goes through OpenCode as a provider of its own, at the address each needs, with the key named by its variable and never written out", () => {
  const packages = { anthropic: "@ai-sdk/anthropic", responses: "@ai-sdk/openai", chat: "@ai-sdk/openai-compatible" } as const;
  for (const protocol of ["anthropic", "responses", "chat"] as const) {
    const x = endpointOptions(ep(protocol), "ex-small", "sk-theirs", env);
    assert.equal(x.model, "liner_api_ex/ex-small", "OpenCode names a model by its provider");
    assert.equal(x.env[KEY_VAR], "sk-theirs");
    assert.ok(!String(x.env.OPENCODE_CONFIG_CONTENT).includes("sk-theirs"), "the settings hold the key itself");
    assert.equal(x.env.PATH, "/usr/bin");
    for (const k of Object.keys(x.env)) assert.doesNotMatch(k, /^ANTHROPIC_(?!API_KEY)|^CLAUDE_|^CODEX_/, "nothing is said to Claude Code or Codex");
    const c = handed(ep(protocol));
    assert.equal(c.provider.liner_api_ex.npm, packages[protocol]);
    assert.equal(c.provider.liner_api_ex.options.baseURL, "https://api.example.com/v1");
    assert.equal(c.provider.liner_api_ex.options.apiKey, `{env:${KEY_VAR}}`);
    assert.deepEqual(Object.keys(c.provider.liner_api_ex.models), ["ex-large", "ex-small"]);
  }
  // Anthropic-compatible addresses are saved as services print them for Claude Code, without the /v1 that is part of the path.
  for (const url of ["https://api.fireworks.ai/inference", "https://api.fireworks.ai/inference/", "https://api.fireworks.ai/inference/v1"]) assert.equal(handed(ep("anthropic", url)).provider.liner_api_ex.options.baseURL, "https://api.fireworks.ai/inference/v1", url);
  assert.equal(handed(ep("chat", "http://localhost:4000")).provider.liner_api_ex.options.baseURL, "http://localhost:4000", "the others are as they were typed");
  // A long id goes whole: only its first part is the provider's.
  assert.equal(endpointOptions(ep("anthropic"), "accounts/fireworks/routers/x", "k", env).model, "liner_api_ex/accounts/fireworks/routers/x");
});

test("endpoints: the person's own Anthropic or OpenAI key is never what a service is sent for want of one", () => {
  // Given no key, the packages for those two protocols look in ANTHROPIC_API_KEY and OPENAI_API_KEY.
  for (const protocol of ["anthropic", "responses"] as const) {
    const e = ep(protocol, "http://localhost:4000");
    assert.equal((JSON.parse(String(endpointOptions(e, "m", undefined, env).env.OPENCODE_CONFIG_CONTENT)) as Handed).provider.liner_api_ex.options.apiKey, "none");
    assert.equal(endpointOptions(e, "m", undefined, { ...env, [KEY_VAR]: "left-over" }).env[KEY_VAR], undefined, "no key, none handed on");
  }
  assert.ok(!("apiKey" in (JSON.parse(String(endpointOptions(ep("chat"), "m", undefined, env).env.OPENCODE_CONFIG_CONTENT)) as Handed).provider.liner_api_ex.options));
  // Some services that speak Anthropic's protocol take only a bearer; Anthropic itself takes a key as x-api-key alone.
  assert.deepEqual(handed(ep("anthropic", "https://api.deepseek.com/anthropic")).provider.liner_api_ex.options.headers, { Authorization: `Bearer {env:${KEY_VAR}}` });
  assert.equal(handed(ep("anthropic", "https://api.anthropic.com")).provider.liner_api_ex.options.headers, undefined);
  assert.equal(handed(ep("responses")).provider.liner_api_ex.options.headers, undefined);
});

test("endpoints: OpenCode is told how much each model holds: as the service's list says, else by its name, and never asks for a longer answer than is safe", () => {
  const of = (m: string, limits?: Endpoint["limits"]) => endpointLimit({ ...ep("chat"), limits }, m);
  assert.deepEqual(of("ex", { ex: { context: 1_048_576, output: 1_048_576 } }), { context: 1_048_576, output: OUTPUT_MOST }, "a list's answer as long as its window isn't asked for");
  assert.deepEqual(of("ex", { ex: { context: 32_768 } }), { context: 32_768, output: 8192 }, "nor more than a quarter of a small window");
  assert.deepEqual(of("ex", { ex: { context: 200_000, output: 4096 } }), { context: 200_000, output: 4096 });
  // DeepSeek's older models refuse a request for more than 8,192.
  assert.deepEqual([of("deepseek-chat"), of("accounts/fireworks/models/deepseek-v4p1-flash").context], [{ context: 128_000, output: 8192 }, 1_000_000]);
  assert.deepEqual([of("accounts/fireworks/models/glm-5p3").context, of("glm-5.1").context, of("moonshotai/kimi-k2.6").context, of("claude-sonnet-5-5").context, of("gpt-5.5").context], [1_000_000, 200_000, 256_000, 200_000, 272_000]);
  // A guess is never so small that OpenCode, whose own words take some 20,000, would compact at every turn.
  for (const m of ["nobody-knows-this", "qwen-max", "phi-4", "gpt-4", "llama-3.3-70b"]) assert.ok(of(m).context >= 128_000, m);
  const c = handed({ ...ep("chat"), models: ["deepseek-chat"] });
  assert.deepEqual(c.provider.liner_api_ex.models["deepseek-chat"].limit, { context: 128_000, output: 8192 });
  assert.equal(c.compaction, undefined);
  assert.deepEqual(handed({ ...ep("chat"), models: ["m"], limits: { m: { context: 32_000 } } }).compaction, { buffer: "15%" }, "a small window keeps less of itself free");
  assert.deepEqual(handed(VOUCHER).provider.liner_voucher.models["deepseek-v4.1-flash"].limit, { context: 200_000, output: 32_000 }, "the promo is held to what it was");
});

test("endpoints: a tool of its own in the picker, its models yours; a session gets the endpoint through OpenCode and its first model where none is named", async () => {
  let opened: OpenOptions | null = null;
  const p = endpointProvider(openCode((o) => ((opened = o), { turn: async () => {}, close() {} })), ep("anthropic"), () => key);
  let key: string | undefined;
  const d = await p.detect({});
  assert.equal(d.id, "opencode.api-ex");
  assert.equal(d.label, "Example");
  assert.equal(d.endpoint, "api.example.com");
  assert.equal(d.supports.auto, undefined, "Auto runs as on OpenCode");
  assert.deepEqual(d.models.map((m) => [m.id, m.isDefault ?? false]), [["ex-large", true], ["ex-small", false]]);
  assert.equal(d.signedIn, undefined, "no key yet: some hosted ones need none, so it isn't called signed out");
  assert.match(d.detail ?? "", /api\.example\.com, through OpenCode, with no key/);
  key = "sk-later";
  assert.equal((await p.detect({})).signedIn, true, "a key saved later counts");

  p.open({ cwd: "/p", model: "ex-small", effort: "medium", access: "edits", soul: "", guard: false, env: { ...env }, subagents: { Explorer: { description: "reads", prompt: "p", model: "haiku" } } });
  assert.ok(opened);
  const o = opened as OpenOptions;
  assert.equal(o.model, "liner_api_ex/ex-small");
  assert.equal(o.provider, "opencode.api-ex");
  assert.equal(o.env[KEY_VAR], "sk-later");
  assert.equal(o.noAuto, undefined);
  assert.equal(o.subagents, undefined, "Claude Code's subagents name Claude's models");
  p.open({ cwd: "/p", model: "default", effort: "medium", access: "edits", soul: "", guard: false, env: {} });
  assert.equal((opened as OpenOptions).model, "liner_api_ex/ex-large", "no model: its first");
});

test("endpoints: settings make them tools beside the others, each under OpenCode's name whatever its protocol", () => {
  syncProviders({ ...defaultSettings, endpoints: [ep("anthropic"), { ...ep("responses"), id: "api-or" }, { ...ep("chat"), id: "api-local" }] }, new Map());
  for (const id of ["opencode.api-ex", "opencode.api-or", "opencode.api-local"] as const) assert.ok(providers[id], id);
  assert.deepEqual(Object.keys(providers).filter((id) => /^(?:claude|codex)\./.test(id)), []);
  syncProviders(defaultSettings);
  assert.equal(providers["opencode.api-ex"], undefined, "taken away with the setting");
});

test("endpoints: without OpenCode an endpoint says it needs it and offers OpenCode's own install, and a key that didn't open is said before a turn fails", async () => {
  const none = endpointProvider({ id: "opencode", detect: async () => ({ id: "opencode", label: "OpenCode", available: false, adapter: true, login: "opencode auth login", models: [], install: "npm i -g opencode-ai", detail: "OpenCode isn't installed.", supports: { approvals: true, resume: true, effort: false, plan: true } }) as ProviderInfo, open: () => ({}) as ProviderSession }, ep("anthropic"), () => "k");
  const d = await none.detect({});
  assert.deepEqual([d.available, d.detail, d.install], [false, "Needs OpenCode, which runs API models", "npm i -g opencode-ai"]);
  const stuck = new Set([endpointKey("api-ex")]);
  const keys = new Map<string, string>();
  const p = endpointProvider(openCode(), ep("anthropic"), () => keys.get(endpointKey("api-ex")), { stuck: () => stuck.has(endpointKey("api-ex")) });
  const lost = await p.detect({});
  assert.deepEqual([lost.signedIn, lost.detail], [false, "Its key couldn't be opened after an update. Paste it again."]);
  keys.set(endpointKey("api-ex"), "sk-again");
  const well = await p.detect({ PATH: "/again" });
  assert.deepEqual([well.signedIn, well.detail], [true, "api.example.com, through OpenCode"]);
});

/** OpenCode as `endpointProvider` sees it: there, and opening what it is told to. */
const openCode = (open: Provider["open"] = () => ({ turn: async () => {}, close() {} })): Provider => ({
  id: "opencode",
  detect: async () => ({ id: "opencode", label: "OpenCode", available: true, adapter: true, login: "opencode auth login", signedIn: false, models: [{ id: "default", label: "OpenCode default", description: "" }], supports: { approvals: true, resume: true, effort: false, plan: true } }) as ProviderInfo,
  open,
});

test("endpoints: a refused key is said as that endpoint's, a missing one as missing, and neither ever as Claude Code's, Codex's or OpenCode's sign-in", async () => {
  const says = async (how: (sink: TurnSink) => void, key: string | undefined = "sk-x") => {
    const said: [string, unknown][] = [];
    const sink = { error: (m: string, o?: unknown) => void said.push([m, o]), limited: (m: string) => void said.push([m, "limited"]) } as unknown as TurnSink;
    const s = endpointProvider(openCode(() => ({ turn: async (_t, k) => how(k), close() {} })), { ...ep("anthropic"), label: "Fireworks" }, () => key).open({ cwd: "/p", model: "ex-large", effort: "", access: "ask", soul: "", guard: false, env: {} });
    await s.turn("hi", sink, new AbortController().signal).catch((e: Error) => said.push([e.message, "thrown"]));
    return said;
  };
  const REFUSED = "Fireworks refused its key. Check it in Settings, Agent tools.";
  assert.deepEqual(await says((k) => k.error("The API key you provided is invalid.", { status: 401 })), [[REFUSED, { status: 401 }]]);
  assert.equal((await says((k) => k.error("Forbidden", { status: 403 })))[0][0], REFUSED);
  assert.equal((await says(() => { throw new Error("The API key you provided is invalid."); }))[0][0], REFUSED, "thrown rather than said");
  // An older OpenCode, over ACP, says only that a sign-in is wanted, and how to do its own.
  assert.equal((await says(() => { throw new Error("Authentication required: provider authentication required Sign in with `opencode auth login`, then try again."); }))[0][0], REFUSED);
  // With none at all: called with the word that stands for no key.
  const none = endpointProvider(openCode(() => ({ turn: async (_t, k) => k.error("no", { status: 401 }), close() {} })), { ...ep("anthropic"), label: "Fireworks" }, () => undefined);
  const heard: string[] = [];
  await none.open({ cwd: "/p", model: "ex-large", effort: "", access: "ask", soul: "", guard: false, env: {} }).turn("hi", { error: (m: string) => void heard.push(m) } as unknown as TurnSink, new AbortController().signal);
  assert.deepEqual(heard, ["Liner Code has no key for Fireworks here. Add it again in Settings, Agent tools."]);
  assert.deepEqual([kindOf(REFUSED), kindOf(heard[0])], ["auth", "auth"], "the kind the card over the message box goes by");
  // What is no refused key stays what it is: an empty balance answered the same way, a model this account can't use, a busy service.
  for (const [m, o] of [["Insufficient balance", { status: 401 }], ["This model isn't available in your country", { status: 403 }], ["Too many requests", { status: 429 }], ["No such model", { status: 404 }]] as const) assert.deepEqual(await says((k) => k.error(m, o)), [[m, o]], m);
  // A turn it begins by itself says it the same.
  let woke: WakeTurn | undefined;
  endpointProvider(openCode((o) => (o.wake!({ pending: () => true, cancel() {}, run: async (k) => k.error("x", { status: 401 }) }), { turn: async () => {}, close() {} })), { ...ep("chat"), label: "Fireworks" }, () => "k").open({ cwd: "/p", model: "m", effort: "", access: "ask", soul: "", guard: false, env: {}, wake: (w) => void (woke = w) });
  const later: string[] = [];
  await woke!.run({ error: (m: string) => void later.push(m) } as unknown as TurnSink, new AbortController().signal);
  assert.deepEqual(later, [REFUSED]);
});

test("endpoints: its models come from its /models, with the key; a wrong key or address says so", async () => {
  const seen: { path?: string; auth?: string; version?: string }[] = [];
  const server = createServer((req, res) => {
    seen.push({ path: req.url, auth: req.headers.authorization, version: req.headers["anthropic-version"] as string | undefined });
    if (req.url === "/moved/models") return void res.writeHead(302, { location: "http://example.com/steal" }).end();
    if (req.headers.authorization !== "Bearer sk-ok") return void res.writeHead(401).end();
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "a" }, { id: "b" }, { id: "a" }] }));
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as { port: number }).port;
  try {
    assert.deepEqual(await endpointModels(`http://127.0.0.1:${port}/v1/`, "responses", "sk-ok"), ["a", "b"]);
    assert.equal(seen.at(-1)?.path, "/v1/models");
    assert.deepEqual(await endpointModels(`http://127.0.0.1:${port}`, "anthropic", "sk-ok"), ["a", "b"]);
    assert.deepEqual(seen.at(-1), { path: "/v1/models", auth: "Bearer sk-ok", version: "2023-06-01" }, "Anthropic's under /v1, which its address is saved without");
    await endpointModels(`http://127.0.0.1:${port}/v1`, "anthropic", "sk-ok");
    assert.equal(seen.at(-1)?.path, "/v1/models", "one saved with it isn't asked under /v1/v1");
    await assert.rejects(endpointModels(`http://127.0.0.1:${port}/v1`, "chat", "sk-bad"), /answered 401: check the key/);
    await assert.rejects(endpointModels(`http://127.0.0.1:${port}/moved`, "chat", "sk-ok"), /didn't answer/, "the key doesn't follow a redirect");
    await assert.rejects(endpointModels("api.example.com", "chat"), /starting https:\/\//);
  } finally {
    server.close();
  }
  assert.equal(hostOf("https://api.deepseek.com/anthropic"), "api.deepseek.com");
});

test("tools note: a model is told Liner Code's tools by the names its tool offers them", () => {
  // A small model called the bare name it was told (design_show) where Claude Code offered mcp__liner__design_show.
  assert.match(toolsNote(linerName("claude")), /^- mcp__liner__design_show shows/m);
  assert.match(toolsNote(linerName("claude")), /mcp__liner__browser_read, mcp__liner__browser_click/);
  assert.match(toolsNote(linerName("opencode")), /^- liner_design_show shows/m);
  assert.match(toolsNote(linerName("codex")), /^- design_show shows/m, "Codex lists them under the server's name");
});

test("endpoints: another model reopens the session (its model is in the environment); effort changes in place, by the tool's name for the model", async () => {
  const asked: Pick<OpenOptions, "model" | "effort" | "access">[] = [];
  const session = (): ProviderSession => ({ turn: async () => {}, update: async (u) => (asked.push(u), true), close() {} });
  const base: Provider = { id: "opencode", detect: async () => ({}) as ProviderInfo, open: () => session() };
  const p = endpointProvider(base, ep("chat"), () => "sk");
  const s = p.open({ cwd: "/p", model: "ex-small", effort: "medium", access: "edits", soul: "", guard: false, env: {} });
  assert.equal(await s.update!({ model: "ex-large", effort: "medium", access: "edits" }), false, "another model: reopened");
  assert.equal(await s.update!({ model: "ex-small", effort: "high", access: "edits" }), true);
  assert.deepEqual(asked, [{ model: "liner_api_ex/ex-small", effort: "high", access: "edits" }]);
});

test("endpoints: a redeemed voucher is a tool Settings doesn't list, its one model Flash on Liner Code's site, the voucher its key, its windows the site's", async (t) => {
  const keys = new Map([[endpointKey(VOUCHER.id), "v-test"]]);
  syncProviders({ ...defaultSettings, voucher: true }, keys);
  const p = providers[`opencode.${VOUCHER.id}`];
  assert.ok(p, "on with the setting");
  const c = endpointOptions(VOUCHER, "deepseek-v4.1-flash", "v-test", env);
  assert.equal(c.model, "liner_voucher/deepseek-v4.1-flash");
  assert.deepEqual(JSON.parse(String(c.env.OPENCODE_CONFIG_CONTENT)).provider.liner_voucher.options, { baseURL: "https://linercode.dev/api/code/v1", apiKey: `{env:${KEY_VAR}}` });
  assert.equal(c.env[KEY_VAR], "v-test");

  const real = globalThis.fetch;
  t.after(() => void (globalThis.fetch = real));
  const asked: string[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    asked.push(`${url} ${new Headers(init?.headers).get("authorization")}`);
    return Response.json({ usage: { rolling: { percent: 30, resetsAt: "2026-11-02T06:00:00.000Z" }, weekly: { percent: 8 } } });
  }) as typeof fetch;
  const l = await p.limits!({ PATH: "/usr/bin" }, "");
  assert.deepEqual(asked, ["https://linercode.dev/api/code/v1/usage Bearer v-test"]);
  assert.equal(l?.plan, "Promo");
  assert.deepEqual(l?.windows.map((w) => [w.kind, w.usedPercent]), [["session", 30], ["weekly", 8]]);

  syncProviders(defaultSettings, keys);
  assert.equal(providers[`opencode.${VOUCHER.id}`], undefined, "off without it");
});

test("endpoints: OpenCode Go's models are read from its own list, with their sizes, without the ones that don't chat", async () => {
  const asked: string[] = [];
  const real = globalThis.fetch;
  const data = [{ id: "glm-5.4", type: "chat", limit: { context: 1_000_000, output: 131_072 } }, { id: "gemini-embedding-2", type: "embedding" }, { id: "kimi-k3" }];
  globalThis.fetch = (async (u: string) => (asked.push(u), Response.json({ object: "list", data }))) as unknown as typeof fetch;
  const url = "https://opencode.ai/inference/go/openai/v1";
  try {
    assert.deepEqual(await endpointModels(url, "chat", "k"), ["glm-5.4", "kimi-k3"]);
    await endpointModels("https://opencode.ai/zen/go/v1", "chat", "k");
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(asked, ["https://opencode.ai/inference/go/v1/models", "https://opencode.ai/zen/go/v1/models"]);
  assert.deepEqual(withFacts({ id: "api-go", label: "Go", url, protocol: "chat", models: ["glm-5.4"] }).limits, { "glm-5.4": { context: 1_000_000, output: 131_072 } });
});

test("endpoints: OpenCode Go refuses a chat with no session header, which OpenCode sends by itself and an app's own ask is given", async () => {
  const go = "https://opencode.ai/zen/go/v1";
  const sent: Record<string, string>[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_u: string, o: { headers: Record<string, string> }) => (sent.push(o.headers), new Response("{}", { status: 500 }))) as unknown as typeof fetch;
  try {
    for (const url of [go, "https://api.example.com/v1"]) await askEndpoint(ep("chat", url), "k", "m", { system: "", prompt: "x", signal: new AbortController().signal }).catch(() => {});
  } finally {
    globalThis.fetch = real;
  }
  assert.match(sent[0]["x-opencode-session"], /^liner-/);
  assert.equal(sent[1]["x-opencode-session"], undefined);
});
