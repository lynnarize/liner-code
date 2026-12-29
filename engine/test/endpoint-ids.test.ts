/*
  Saved ids of API endpoints, from when their models ran through Claude Code or Codex: moved once as the engine starts, everywhere
  a tool or a model is named and nowhere a person wrote; read as they are now where the move can't reach; and a session that was on
  one goes on. Run with `node --test engine/test/endpoint-ids.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Endpoint, Settings, Thread } from "../../contracts/src/index.ts";
import { accountId, endpointKey, endpointRef, familyOf, isEndpoint, plainWay, splitModel } from "../../contracts/src/index.ts";
import { moveEndpointIds } from "../src/endpoint-ids.ts";
import { providers, syncProviders } from "../src/runtime.ts";
import { defaultSettings, Store } from "../src/store.ts";
import { boot, fake, until } from "./bots-stand-in.ts";

const FW: Endpoint = { id: "api-fw", label: "Fireworks", url: "https://api.fireworks.ai/inference", protocol: "anthropic", models: ["accounts/fireworks/models/glm-5p3", "kimi"] };
const OR: Endpoint = { id: "api-or", label: "OpenAI", url: "https://api.openai.com/v1", protocol: "responses", models: ["gpt-6"] };
const temp = () => realpathSync(mkdtempSync(join(tmpdir(), "lc-ids-")));
const saved = (o: object) => {
  const home = temp();
  mkdirSync(join(home, "threads"), { recursive: true });
  writeFileSync(join(home, "state.json"), JSON.stringify({ projects: [], groups: [], bots: [], agents: [], threads: [], ...o }));
  return home;
};
/** Whether a file is there, and only the person can read it. */
const kept = (file: string) => existsSync(file) && (process.platform === "win32" || (statSync(file).mode & 0o777) === 0o600);
const settings = (o: Partial<Settings> = {}) => ({ ...defaultSettings, pairVersion: 1, endpoints: [FW, OR], ...o });

test("Everything saved under an endpoint's old id is under its new one, and what a person wrote is left alone", () => {
  const s = {
    settings: { ...settings(), favoriteModels: ["claude.api-fw:kimi", "claude:claude-opus-5-5", "codex.api-or:gpt-6"], picks: { lead: "claude.api-fw:accounts/fireworks/models/glm-5p3" }, start: "@claude.api-fw:kimi", customModels: [{ provider: "codex.api-or", id: "x" }], toolPictures: { "claude.api-fw:kimi": false }, botBackup: "@claude.api-fw:kimi" },
    threads: [{ id: "a", title: "claude.api-fw:kimi", agent: "@claude.api-fw:kimi", sidekick: "codex.api-or:gpt-6", turnBy: "@claude.api-fw:kimi", problem: { kind: "auth", tool: "claude.api-fw", message: "claude.api-fw", at: 1 }, limit: { provider: "claude.api-fw" }, queue: [{ id: "q", text: "claude.api-fw:kimi" }] }],
    bots: [{ id: "b", name: "Keel", agent: "@claude.api-fw:kimi", work: { agent: "@codex.api-or:gpt-6" }, job: "claude.api-fw" }],
    botTasks: [{ id: "t", brief: "claude.api-fw:kimi", agent: "@claude.api-fw:kimi" }],
    // Not an endpoint that is there, and names that only begin as one does.
    agents: [{ id: "x", name: "X", soul: "claude.api-fw", model: "claude.api-gone:m" }, { id: "y", model: "claude.api-fwx:m" }, { id: "z", model: "claude.api-fw:m" }],
  };
  assert.equal(moveEndpointIds(s as never), true);
  assert.deepEqual([s.settings.favoriteModels, s.settings.picks.lead, s.settings.start, s.settings.customModels[0].provider, s.settings.toolPictures, s.settings.botBackup], [["opencode.api-fw:kimi", "claude:claude-opus-5-5", "opencode.api-or:gpt-6"], "opencode.api-fw:accounts/fireworks/models/glm-5p3", "@opencode.api-fw:kimi", "opencode.api-or", { "opencode.api-fw:kimi": false }, "@opencode.api-fw:kimi"]);
  const t = s.threads[0];
  assert.deepEqual([t.agent, t.sidekick, t.turnBy, t.problem.tool, t.limit.provider], ["@opencode.api-fw:kimi", "opencode.api-or:gpt-6", "@opencode.api-fw:kimi", "opencode.api-fw", "opencode.api-fw"]);
  assert.deepEqual([t.title, t.problem.message, t.queue[0].text, s.bots[0].job, s.botTasks[0].brief, s.agents[0].soul], ["claude.api-fw:kimi", "claude.api-fw", "claude.api-fw:kimi", "claude.api-fw", "claude.api-fw:kimi", "claude.api-fw"], "words somebody wrote");
  assert.deepEqual([s.bots[0].agent, s.bots[0].work.agent, s.botTasks[0].agent], ["@opencode.api-fw:kimi", "@opencode.api-or:gpt-6", "@opencode.api-fw:kimi"]);
  assert.deepEqual(s.agents.map((a) => a.model), ["claude.api-gone:m", "claude.api-fwx:m", "opencode.api-fw:m"]);
  assert.equal(moveEndpointIds(s as never), false, "once: the next start finds nothing to move");
});

test("A conversation Claude Code or Codex kept isn't handed to OpenCode: its id goes, and what its context held with it", () => {
  const s = {
    settings: settings(),
    threads: [
      { id: "a", agent: "@claude.api-fw:kimi", providerSession: "claude.api-fw:5f0c-uuid", sessions: { "@codex.api-or:gpt-6": "codex.api-or:th-1", "@claude:opus": "claude:keep" }, usage: { inputTokens: 9, contextTokens: 100, contextWindow: 200 } },
      { id: "b", agent: "@claude.api-fw:kimi", forkSession: "claude.api-fw:5f0c-uuid" },
      { id: "c", agent: "@claude:opus", providerSession: "claude:mine", usage: { contextTokens: 5 } },
      { id: "d", agent: "@opencode.api-fw:kimi", providerSession: "opencode.api-fw:ses_1" },
    ],
  };
  moveEndpointIds(s as never);
  const [a, b, c, d] = s.threads as unknown as Thread[];
  assert.deepEqual([a.providerSession, a.sessions, a.usage], [undefined, { "@claude:opus": "claude:keep" }, { inputTokens: 9 }]);
  assert.equal(b.forkSession, "", "a fork starts from the conversation as text");
  assert.deepEqual([c.providerSession, c.usage, d.providerSession], ["claude:mine", { contextTokens: 5 }, "opencode.api-fw:ses_1"], "every other session as it was");
});

test("The engine starts on what the version before saved, writes it down once, and counts an endpoint's old usage in its own row", () => {
  const home = saved({ settings: settings({ favoriteModels: ["claude.api-fw:kimi"] }) });
  appendFileSync(join(home, "usage.jsonl"), [{ at: 1, provider: "claude.api-fw", agent: "@claude.api-fw:kimi", model: "kimi" }, { at: 2, provider: "claude", agent: "helm", model: "opus" }, { at: 3, provider: "opencode.api-fw" }].map((r) => `${JSON.stringify(r)}\n`).join(""));
  const store = new Store(home);
  assert.deepEqual(store.settings.favoriteModels, ["opencode.api-fw:kimi"]);
  assert.deepEqual((JSON.parse(readFileSync(join(home, "state.json"), "utf8")) as { settings: Settings }).settings.favoriteModels, ["opencode.api-fw:kimi"]);
  assert.deepEqual(store.usage(0).map((r) => r.provider), ["opencode.api-fw", "claude", "opencode.api-fw"]);
  // Something not whole among them stops nothing.
  assert.ok(new Store(saved({ settings: { ...settings(), endpoints: [null, FW], accounts: "no" }, threads: [null, { id: "a", projectId: "p", agent: "@claude.api-fw:kimi", usage: {}, status: "idle" }] })));
});

test("An old id the move never sees reads as the endpoint it is now", () => {
  assert.deepEqual(splitModel("claude.api-fw:accounts/x/y"), { provider: "opencode.api-fw", model: "accounts/x/y" });
  assert.equal(splitModel("codex.api-or:gpt-6").provider, "opencode.api-or");
  assert.deepEqual([endpointRef("@claude.api-fw:m"), endpointRef("claude.work:m"), endpointRef("claude:api-x"), endpointRef("acp.api-x")], ["@opencode.api-fw:m", "claude.work:m", "claude:api-x", "acp.api-x"]);
  assert.equal(familyOf("claude.api-fw"), "opencode");
  assert.equal(plainWay("claude.api-fw", { endpoints: [FW] })?.kind, "http", "an app's ask goes to the service, never to Claude Code");
});

test("An account of Claude Code's or Codex's named \"API work\" is not taken for an endpoint: it has another id, its sessions and its folder with it", async () => {
  // Settings made its id from its name, and an id beginning "api-" is how an endpoint's is known.
  assert.deepEqual([accountId("api-work"), accountId("work"), accountId("api")], ["apiwork", "work", "api"]);
  const home = saved({
    settings: settings({ accounts: [{ id: "api-work", provider: "claude", label: "API work", home: "~/.claude-api-work" }, { id: "apiwork", provider: "claude", label: "Apiwork" }, { id: "api-work", provider: "codex", label: "API work" }], favoriteModels: ["claude.api-work:opus", "claude.api-fw:kimi"] }),
    threads: [{ id: "a", projectId: "p", agent: "@claude.api-work:opus", providerSession: "claude.api-work:uuid", usage: {}, status: "idle" }],
  });
  const store = new Store(home);
  assert.deepEqual(store.settings.accounts?.map((a) => [a.provider, a.id, a.home]), [["claude", "apiwork-2", "~/.claude-api-work"], ["claude", "apiwork", undefined], ["codex", "apiwork", undefined]]);
  assert.deepEqual([store.thread("a").agent, store.thread("a").providerSession], ["@claude.apiwork-2:opus", "claude.apiwork-2:uuid"], "it goes on with the conversation it had");
  assert.deepEqual(store.settings.favoriteModels, ["claude.apiwork-2:opus", "opencode.api-fw:kimi"]);
  assert.equal(splitModel(store.thread("a").agent.slice(1)).provider, "claude.apiwork-2");
  assert.equal(isEndpoint(splitModel(store.thread("a").agent.slice(1)).provider), false);
  // One added now has such an id from the start, however the page made it.
  const e = boot();
  try {
    await e.call("settings.save", { accounts: [{ id: "api-key", provider: "claude", label: "API key" }] });
    assert.deepEqual(e.store.settings.accounts?.map((a) => a.id), ["apikey"]);
    assert.ok(providers["claude.apikey"]);
  } finally {
    syncProviders(defaultSettings);
  }
});

test("A session saved on an endpoint through Claude Code goes on through OpenCode, which is told the conversation so far and never Claude's id", async () => {
  const f = fake((_t, sink) => (sink.session("ses_new"), sink.text("It was harbour.")));
  const was = providers.opencode;
  const stood = providers.claude;
  providers.opencode = { ...stood, id: "opencode", detect: async (env) => ({ ...(await stood.detect(env)), id: "opencode", label: "OpenCode" }) };
  try {
    const dir = temp();
    const home = saved({
      settings: settings(),
      projects: [{ id: "p", name: "Tides", path: dir }],
      threads: [{ id: "th_a", projectId: "p", title: "Tides", agent: "@claude.api-fw:kimi", access: "ask", status: "done", providerSession: "claude.api-fw:5f0c-uuid", turns: 1, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 }, createdAt: 1, updatedAt: 1 }],
    });
    const line = (o: object) => `${JSON.stringify(o)}\n`;
    writeFileSync(join(home, "threads", "th_a.jsonl"), line({ kind: "turn", id: "t0", turn: 0, at: 1, agent: "@claude.api-fw:kimi", model: "claude.api-fw:kimi", status: "done" }) + line({ kind: "user", id: "u0", turn: 0, at: 1, text: "Remember the word harbour." }) + line({ kind: "text", id: "x0", turn: 0, at: 1, text: "I will." }));
    const e = boot(home);
    e.runtime.keys.set(endpointKey(FW.id), "fw_test");
    await e.call("thread.send", { id: "th_a", text: "What was the word?" });
    await until(() => f.opened.length > 0 && !e.runtime.isRunning("th_a"), "the turn");
    assert.deepEqual([f.opened[0].provider, f.opened[0].model, f.opened[0].resume], ["opencode.api-fw", "liner_api_fw/kimi", undefined]);
    assert.match(f.texts[0].text, /Remember the word harbour[\s\S]*I will\.[\s\S]*What was the word\?/, "it isn't told what was said");
    assert.equal(e.store.thread("th_a").providerSession, "opencode.api-fw:ses_new");
    assert.equal(e.store.thread("th_a").status, "done");
    assert.equal(e.store.timeline("th_a").some((x) => x.kind === "error" || (x.kind === "notice" && Boolean(x.handoff))), false, "it is the same model, so no switch is said");
  } finally {
    f.restore();
    providers.opencode = was;
    syncProviders(defaultSettings);
  }
});

test("A saved endpoint's models are asked by its id at its own address with its own key, and the sizes its list says are kept on it", async () => {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    // A Liner Code that is open looks at each local port for a page of its own accord.
    if (req.url === "/") return void res.writeHead(404).end();
    seen.push(`${req.url} ${req.headers.authorization}`);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "a", context_length: 65_536, top_provider: { max_completion_tokens: 4096 } }, { id: "b" }, { id: "c", max_input_tokens: 500_000, max_tokens: 64_000 }] }));
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
  const e = boot();
  try {
    e.runtime.keys.set(endpointKey("api-x"), "sk-kept");
    await e.call("settings.save", { endpoints: [{ id: "api-x", label: "X", url, protocol: "chat", models: ["a", "b"] }] });
    // Whatever else a call names beside the id is not where the kept key goes.
    assert.deepEqual(await e.call("endpoint.models", { id: "api-x", url: "http://127.0.0.1:9/steal", key: "sk-other" }), [{ id: "a" }, { id: "b" }, { id: "c" }]);
    assert.deepEqual(seen, ["/v1/models Bearer sk-kept"]);
    assert.deepEqual(e.store.settings.endpoints?.[0].limits, { a: { context: 65_536, output: 4096 } });
    // The page saves the ids that were picked and knows nothing of sizes: the engine puts them with them, and drops them with the model.
    await e.call("settings.save", { endpoints: [{ id: "api-x", label: "X", url, protocol: "chat", models: ["a", "c"] }] });
    assert.deepEqual(e.store.settings.endpoints?.[0].limits, { a: { context: 65_536, output: 4096 }, c: { context: 500_000, output: 64_000 } });
    await e.call("settings.save", { endpoints: [{ id: "api-x", label: "X", url: "http://127.0.0.1:9/v1", protocol: "chat", models: ["a"] }] });
    assert.equal(e.store.settings.endpoints?.[0].limits, undefined, "another address is another service");
    await assert.rejects(e.call("endpoint.models", { id: "api-gone" }), /isn't on this computer any more/);
  } finally {
    server.close();
    syncProviders(defaultSettings);
  }
});

test("A key that is kept and didn't open is said on its endpoint until it is pasted again", async () => {
  const was = providers.opencode;
  const f = fake();
  const stood = providers.claude;
  providers.opencode = { ...stood, id: "opencode", detect: async (env) => ({ ...(await stood.detect(env)), id: "opencode", label: "OpenCode" }) };
  const e = boot();
  try {
    e.runtime.stuckKeys.add(endpointKey(FW.id));
    await e.call("settings.save", { endpoints: [FW] });
    const now = () => e.runtime.providerInfo.find((p) => p.id === "opencode.api-fw");
    await until(() => now()?.signedIn === false, "the endpoint to say so");
    assert.equal(now()?.detail, "Its key couldn't be opened after an update. Paste it again.");
    await e.call("keys.set", { provider: endpointKey(FW.id), key: "fw_again" });
    await until(() => now()?.signedIn === true, "the endpoint to be ready");
    assert.equal(e.runtime.stuckKeys.size, 0);
  } finally {
    f.restore();
    providers.opencode = was;
    syncProviders(defaultSettings);
  }
});

test("The state an older version left is kept whole beside state.json the first time this one opens it, and never written over", () => {
  // As 0.3.9 saved it: nothing of bots, and a conversation that Claude Code kept for an endpoint, which the move lets go of.
  const old = JSON.stringify({ projects: [], groups: [], agents: [], settings: settings(), threads: [{ id: "a", projectId: "p", title: "One", agent: "@claude.api-fw:kimi", providerSession: "claude.api-fw:s1", status: "done", access: "ask", turns: 1, createdAt: 1, updatedAt: 1 }] });
  const home = temp();
  writeFileSync(join(home, "state.json"), old);
  const copy = join(home, "state.before-bots.json");
  const store = new Store(home);
  store.patchThread("a", { title: "Two" });
  store.flush();
  store.flush();
  assert.equal(store.thread("a").providerSession, undefined);
  assert.equal(kept(copy), true);
  assert.equal(readFileSync(copy, "utf8"), old);
  // Back to the older version for a while, and here again: the first copy stays.
  writeFileSync(join(home, "state.json"), old.replace("One", "Three"));
  assert.equal(new Store(home).thread("a").title, "Three");
  assert.equal(readFileSync(copy, "utf8"), old);
  // One this version saved, and a new home, have none.
  for (const at of [saved({ settings: settings() }), temp()]) {
    new Store(at).flush();
    assert.equal(existsSync(join(at, "state.before-bots.json")), false);
  }
});
