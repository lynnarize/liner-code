/*
  The effort levels of an API endpoint's models: no service's list says them, so they are read from OpenCode's catalogue, kept on the
  endpoint, shown in the picker and declared to OpenCode in the words each service takes. Run with
  `node --test engine/test/endpoint-levels.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { tmpdir } from "./temp.ts";
import type { Endpoint, EndpointProtocol, ListedModel, Thread } from "../../contracts/src/index.ts";
import { cataloguedIn, learnt, levelsSaid, serviceOf, type Catalogued } from "../src/providers/endpoint-levels.ts";
import { endpointOptions, endpointProvider, withFacts } from "../src/providers/endpoint.ts";
import { KEY_VAR } from "../src/providers/types.ts";
import { providers, syncProviders } from "../src/runtime.ts";
import { defaultSettings } from "../src/store.ts";
import { addProject, boot, fake, repo, until } from "./bots-stand-in.ts";

const GLM = "accounts/fireworks/models/glm-5p4";
const HY = "accounts/fireworks/models/hy4p1-flash";
const FW: Endpoint = { id: "api-fw", label: "Fireworks", url: "https://api.fireworks.ai/inference", protocol: "anthropic", models: [GLM, HY] };
const at = (url: string, protocol: EndpointProtocol, more: Partial<Endpoint> = {}): Endpoint => ({ id: "api-x", label: "X", url, protocol, models: ["m"], ...more });

const effort = (...ids: string[]) => ids.map((id) => ({ id, settings: { reasoningEffort: id } }));
const model = (providerID: string, id: string, variants: unknown, by = "openai-compatible") => ({ id, providerID, package: `@opencode/ai/providers/${by}`, variants });
/** OpenCode 2.6.7's own answer, cut to what is read. */
const LIST = JSON.stringify({ data: [
  model("fireworks-ai", GLM, effort("low", "high", "max"), "fireworks"),
  model("fireworks-ai", HY, effort("none", "high"), "fireworks"),
  model("fireworks-ai", "accounts/fireworks/models/minimax-m4", effort("low", "medium", "high", "xhigh", "max"), "fireworks"),
  model("fireworks-ai", "accounts/fireworks/models/qwen3p8-max", effort("none", "low", "medium", "xhigh"), "fireworks"),
  model("fireworks-ai", "accounts/fireworks/models/plain", [], "fireworks"),
  model("deepseek", "deepseek-flash", [{ id: "none", body: { thinking: { type: "disabled" } } }, ...["low", "high", "max"].map((id) => ({ id, settings: { reasoningEffort: id }, body: { thinking: { type: "enabled" } } }))], "deepseek"),
  model("anthropic", "claude-opus-5-6", ["low", "medium", "high", "xhigh", "max"].map((id) => ({ id, settings: { thinking: { type: "adaptive" }, effort: id } })), "anthropic"),
  model("anthropic", "claude-haiku-4-5", [{ id: "none", settings: { thinking: { type: "disabled" } } }, { id: "high", settings: { thinking: { type: "enabled", budgetTokens: 16000 } } }], "anthropic"),
  model("openrouter", "z-ai/glm-5.4", ["low", "high", "max"].map((id) => ({ id, settings: { reasoning: { effort: id } } })), "openrouter"),
  model("google", "gemini-4-argon", ["low", "high"].map((id) => ({ id, settings: { thinkingLevel: id } })), "google/interactions"),
  model("openai", "gpt-6-sol", effort("low", "high"), "openai/responses"),
  model("nvidia", "some-qwen", [{ id: "none", body: { chat_template_kwargs: { enable_thinking: false } } }, { id: "thinking", body: { chat_template_kwargs: { enable_thinking: true } } }]),
  { id: 7 },
] });
const found = cataloguedIn(LIST)!;
const of = (id: string) => found.find((m) => m.id === id)!.levels;
const words = (e: Endpoint, id = e.models[0]) => (JSON.parse(String(endpointOptions(e, id, "sk-x", {}).env.OPENCODE_CONFIG_CONTENT)) as { provider: Record<string, { models: Record<string, { variants?: Record<string, object> }> }> }).provider[`liner_${e.id.replace("-", "_")}`].models[id].variants;

test("A model's levels are read from OpenCode's catalogue as its service takes them, and none are made up", () => {
  assert.deepEqual([of(GLM).anthropic, of(HY).anthropic, of("accounts/fireworks/models/plain").anthropic], [["low", "high", "max"], ["none", "high"], []]);
  assert.deepEqual([of("deepseek-flash").anthropic, of("deepseek-flash").chat], [["none", "low", "high", "max"], ["low", "high", "max"]], "thinking switched off is said over Messages alone");
  assert.equal(of("claude-haiku-4-5").anthropic, undefined, "a model that takes a budget has no half list of levels");
  assert.deepEqual([of("gpt-6-sol").responses, of("gpt-6-sol").chat], [["low", "high"], undefined]);
  assert.equal(of("some-qwen").chat, undefined, "a switch isn't an effort");
  for (const bad of ["", "[]", "{}", '{"data":{}}', "<html>"]) assert.equal(cataloguedIn(bad), null, bad);
});

test("A service is known by its address and by a protocol it takes a level over, and any other has no levels", () => {
  assert.deepEqual([serviceOf(FW), serviceOf({ ...FW, url: `${FW.url}/v1`, protocol: "chat" }), serviceOf(at("https://opencode.ai/zen/go/v1", "chat"))], ["fireworks-ai", "fireworks-ai", "opencode-go"]);
  for (const [url, protocol] of [["https://api.z.ai/api/anthropic", "anthropic"], ["https://api.openai.com/v1", "chat"], ["http://localhost:1234/v1", "chat"], ["https://fireworks.ai.example.com/v1", "chat"], ["not an address", "chat"]] as const) assert.equal(serviceOf(at(url, protocol)), undefined, url);
  learnt(found);
  assert.deepEqual(levelsSaid(at("https://generativelanguage.googleapis.com/v1beta/openai", "chat"), "models/gemini-4-argon"), ["low", "high"], "Gemini's own list names it with models/ before it");
  assert.deepEqual([levelsSaid(FW, "accounts/fireworks/models/minimax-m4"), levelsSaid(FW, "accounts/fireworks/models/qwen3p8-max"), levelsSaid(FW, "accounts/me/models/mine")], [["low", "medium", "high", "max"], ["none", "low", "medium", "xhigh"], undefined], "extra high beside max is one level twice at Fireworks");
});

test("OpenCode is told each level in the words its service takes, and nothing for a model with none", () => {
  assert.deepEqual(words({ ...FW, levels: { [GLM]: ["low", "high", "max"], [HY]: ["none", "high"] } }), { low: { effort: "low" }, high: { effort: "high" }, max: { effort: "max" } });
  assert.deepEqual(words({ ...FW, models: [HY], levels: { [HY]: ["none", "high"] } }), { none: { thinking: { type: "disabled" } }, high: { effort: "high" } });
  assert.deepEqual(words({ ...FW, levels: { [GLM]: ["xhigh"] } }), { xhigh: { effort: "max" } }, "Fireworks has no word for extra high over Messages: it is its max");
  assert.deepEqual(words(at("https://api.anthropic.com", "anthropic", { levels: { m: ["xhigh"] } })), { xhigh: { thinking: { type: "adaptive", display: "summarized" }, effort: "xhigh" } });
  assert.deepEqual(words(at("https://api.groq.com/openai/v1", "chat", { levels: { m: ["low"] } })), { low: { reasoningEffort: "low" } });
  assert.deepEqual(words(at("https://openrouter.ai/api/v1", "chat", { levels: { m: ["max"] } })), { max: { reasoning: { effort: "max" } } });
  assert.deepEqual([words(FW), words({ ...FW, levels: { [GLM]: [] } })], [undefined, undefined]);
  // Through a relay its address is the relay's, and its words are still its service's.
  const e = at("https://openrouter.ai/api/v1", "chat", { levels: { m: ["max"] } });
  assert.match(String(endpointOptions({ ...e, url: "http://127.0.0.1:9/x" }, "m", "k", {}, e).env.OPENCODE_CONFIG_CONTENT), /"variants":\{"max":\{"reasoning":\{"effort":"max"\}\}\}/);
});

test("An endpoint keeps the levels of the models it has, through a save that knows nothing of them, and not at another address", () => {
  learnt(found);
  const kept = withFacts(FW);
  assert.deepEqual(kept.levels, { [GLM]: ["low", "high", "max"], [HY]: ["none", "high"] });
  assert.deepEqual(withFacts({ ...FW, models: [HY] }, kept).levels, { [HY]: ["none", "high"] });
  const mine = { ...at("https://llm.example.com/v1", "chat"), levels: { m: ["low"] } };
  assert.deepEqual(withFacts(at("https://llm.example.com/v1", "chat"), mine).levels, { m: ["low"] });
  assert.equal(withFacts(at("https://other.example.com/v1", "chat"), mine).levels, undefined);
  assert.equal(withFacts(at("https://llm.example.com/v1", "responses"), mine).levels, undefined, "another protocol may take others");
});

/** The engine with OpenCode stood in for, its catalogue answering `said`; what each session was opened with is in `f.opened`. */
function rig(said: () => Catalogued[] | null) {
  const f = fake((_t, sink) => sink.text("Here."));
  const was = providers.opencode;
  const stood = providers.claude;
  const asks: string[][] = [];
  providers.opencode = { ...stood, id: "opencode", models: undefined, detect: async (env) => ({ ...(await stood.detect(env)), id: "opencode", label: "OpenCode", available: true, models: [] }), catalogue: async (_env, _dir, services) => (asks.push(services), said()) };
  const e = boot(realpathSync(mkdtempSync(join(tmpdir(), "lc-levels-"))));
  const efforts = (id: string) => e.runtime.providerInfo.find((p) => p.id === "opencode.api-fw")?.models.find((m) => m.id === id)?.efforts?.map((l) => l.label);
  return { e, f, asks, efforts, done: () => (f.restore(), (providers.opencode = was), learnt([...new Set(found.map((m) => m.service))].map((service) => ({ service, id: "", levels: {} }))), syncProviders(defaultSettings)) };
}

test("A Fireworks model saved before its levels were known gets them by itself, once, and a session on it runs at the level picked", async () => {
  learnt([{ service: "fireworks-ai", id: "", levels: {} }]);
  const r = rig(() => found);
  try {
    await r.e.call("settings.save", { endpoints: [FW] });
    await until(() => Boolean(r.efforts(GLM)), "the levels in the picker");
    assert.deepEqual([r.efforts(GLM), r.efforts(HY)], [["Low", "High", "Max"], ["none", "High"]]);
    assert.deepEqual(r.e.store.settings.endpoints?.[0].levels, { [GLM]: ["low", "high", "max"], [HY]: ["none", "high"] });
    const p = await addProject(r.e, await repo());
    const { id } = await r.e.call<Thread>("thread.create", { projectId: p.id, agent: `@opencode.api-fw:${GLM}`, access: "ask", review: false });
    await r.e.call("thread.update", { id, effort: "max" });
    await r.e.call("thread.send", { id, text: "hello" });
    await until(() => r.e.store.thread(id).turns > 0 && !r.e.runtime.isRunning(id), "the turn");
    const o = r.f.opened.at(-1)!;
    assert.equal(o.effort, "max", "the level that was picked isn't sent");
    assert.match(String(o.env.OPENCODE_CONFIG_CONTENT), /"max":\{"effort":"max"\}/, "OpenCode doesn't know the level");
    await r.e.call("settings.save", { endpoints: [{ ...FW, models: [GLM, "accounts/me/models/mine"] }] });
    assert.deepEqual(r.asks, [["fireworks-ai"]], "it is asked again for a model the catalogue doesn't have, or for a service the person hasn't");
  } finally {
    r.done();
  }
});

test("A scan says each model's levels beside it, and still lists the models when OpenCode's catalogue can't be read", async () => {
  const server = createServer((_q, res) => void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: GLM }, { id: "accounts/me/models/mine" }] })));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const real = globalThis.fetch;
  // The service itself is stood in for at its own address.
  globalThis.fetch = ((url: string, o?: RequestInit) => real(String(url).replace("https://api.fireworks.ai", `http://127.0.0.1:${(server.address() as { port: number }).port}`), o)) as typeof fetch;
  learnt([{ service: "fireworks-ai", id: "", levels: {} }]);
  let said: Catalogued[] | null = null;
  const r = rig(() => said);
  const scan = () => r.e.call<ListedModel[]>("endpoint.models", { url: FW.url, protocol: FW.protocol, key: "fw_x" });
  try {
    assert.deepEqual(await scan(), [{ id: GLM }, { id: "accounts/me/models/mine" }]);
    said = found;
    assert.deepEqual((await scan()).map((m) => [m.id, m.efforts?.map((l) => l.id)]), [[GLM, ["low", "high", "max"]], ["accounts/me/models/mine", undefined]]);
    // Added from the page, which sends the ids alone, it has its levels from the start.
    await r.e.call("settings.save", { endpoints: [{ ...FW, models: [GLM] }] });
    assert.deepEqual(r.e.store.settings.endpoints?.[0].levels, { [GLM]: ["low", "high", "max"] });
  } finally {
    globalThis.fetch = real;
    server.close();
    r.done();
  }
});

test("An endpoint whose models have no known levels offers none", async () => {
  const base = { ...providers.opencode, detect: async () => ({ id: "opencode" as const, label: "OpenCode", available: true, adapter: true, login: "", models: [], supports: { approvals: true, resume: true, effort: true, plan: true } }) };
  const d = await endpointProvider(base, FW, () => "k").detect({});
  assert.deepEqual([d.supports.effort, d.models.map((m) => m.efforts)], [false, [undefined, undefined]]);
});

test("OpenCode's catalogue is asked with no key of the person's, for the services named and nothing else, waited for while it hasn't a model asked for, and the server started for it ends", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-levels-oc-"));
  const log = join(dir, "log");
  writeFileSync(join(dir, "opencode"), `#!/usr/bin/env node
const fs = require("fs");
if (process.argv[2] === "--version") { console.log("2.6.7"); process.exit(0); }
fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify({ pid: process.pid, config: JSON.parse(process.env.OPENCODE_CONFIG_CONTENT), env: JSON.stringify(process.env) }));
const clients = new Set();
let asks = 0;
const older = JSON.stringify({ data: JSON.parse(${JSON.stringify(LIST)}).data.slice(1) });
const s = require("http").createServer((q, res) => {
  const u = new URL(q.url, "http://x");
  if (u.pathname === "/api/event") return (res.writeHead(200, { "content-type": "text/event-stream" }), res.write(": hi\\n\\n"), clients.add(res));
  if (u.pathname === "/api/model") setTimeout(() => { for (const c of clients) c.write("data: " + JSON.stringify({ type: "model.updated", location: { directory: fs.realpathSync(u.searchParams.get("location[directory]")) }, data: {} }) + "\\n\\n"); }, 50);
  res.writeHead(200, { "content-type": "application/json" }).end(u.pathname === "/api/model" ? (++asks > 4 ? ${JSON.stringify(LIST)} : older) : JSON.stringify({ version: "2.6.7" }));
});
s.listen(0, "127.0.0.1", () => console.log("listening on http://127.0.0.1:" + s.address().port));
process.stdin.on("end", () => process.exit(0)).resume();
`);
  chmodSync(join(dir, "opencode"), 0o755);
  const env = { PATH: `${dir}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, [KEY_VAR]: "fw_real" };
  const got = await providers.opencode.catalogue!(env, join(dir, "probe"), ["fireworks-ai"], Promise.resolve([GLM]));
  assert.deepEqual(got?.find((m) => m.id === GLM)?.levels.anthropic, ["low", "high", "max"]);
  const seen = JSON.parse(readFileSync(log, "utf8")) as { pid: number; config: { provider: object; enabled_providers: string[] }; env: string };
  assert.deepEqual([seen.config.provider, seen.config.enabled_providers], [{ "fireworks-ai": { options: { apiKey: "none" } } }, ["fireworks-ai"]]);
  assert.ok(!seen.env.includes("fw_real"));
  await until(() => {
    try {
      return !process.kill(seen.pid, 0);
    } catch {
      return true;
    }
  }, "its server to end");
});
