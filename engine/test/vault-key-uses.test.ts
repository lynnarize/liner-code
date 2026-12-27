/*
  The keys kept elsewhere in Settings, as their rows in Vault say them (engine/src/vault-key-uses.ts, vault.ts keyRows): when each was
  last given to a session or sent to its service, and the one address a service key goes to. Only what the engine saw; where it can't
  know, the row says nothing. Run with `node --test engine/test/vault-key-uses.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { emptyUsage, type ProviderId, type ProviderInfo, type Settings, type Thread } from "../../contracts/src/index.ts";
import { Webhook } from "../src/mcp-webhook.ts";
import type { Provider } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
import { KeyUses } from "../src/vault-key-uses.ts";
import { Worklists } from "../src/worklists.ts";
import { keyUsed } from "../../ui/src/app/settings/vault-words.ts";

const KEY = { key: randomBytes(32).toString("base64") };
const info = (id: ProviderId): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: [], supports: { approvals: true, resume: true, effort: true, plan: true } }) as ProviderInfo;
/** An engine whose Claude Code and Codex are stand-ins that answer at once, with a connection to Linear that has a key. */
function engine(home = mkdtempSync(join(tmpdir(), "lc-keyuse-"))) {
  const store = new Store(home);
  if (!store.projects.length) store.putProject({ id: "p", name: "foreshore", path: home, git: false, createdAt: 1 });
  const runtime = new Runtime(store, { PATH: process.env.PATH });
  runtime.providerInfo = [info("claude"), info("codex")];
  const vault = new Vault(store, { handed: KEY });
  vault.host = runtime;
  vault.watch(runtime.keys);
  runtime.vault = vault;
  vault.addonOf = (id) => (id === "linear" ? { name: "Linear", host: "mcp.linear.app" } : id === "local" ? { name: "Local" } : undefined);
  runtime.addons = {
    connections: () => [
      { name: "linear", http: { url: "https://mcp.linear.app/mcp", headers: { authorization: `Bearer ${runtime.keys.get("addon.linear.TOKEN") ?? ""}` } } },
      { name: "local", stdio: { command: "x", args: [], env: { TOKEN: runtime.keys.get("addon.local.TOKEN") ?? "" } } },
    ],
  } as unknown as Runtime["addons"];
  const make = (id: ProviderId): Provider => ({ id, detect: async () => info(id), open: () => ({ turn: async (_text, sink) => (sink.session("s1"), sink.text("Done.")), close: () => {} }) });
  const saved = { claude: providers.claude, codex: providers.codex };
  Object.assign(providers, { claude: make("claude"), codex: make("codex") });
  const add = (id: string, over: Partial<Thread> = {}) => store.putThread({ id, projectId: "p", title: "t", agent: "@claude:claude-opus-5-5", status: "idle", access: "auto", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...over });
  const row = (id: string) => vault.view().keys.find((k) => k.id === id);
  return { home, store, runtime, vault, add, row, done: () => (vault.stop(), runtime.shutdown(), Object.assign(providers, saved)) };
}
const until = async (ok: () => unknown) => {
  for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(ok());
};

test("a key's row says whose session had it last, and nothing until a session really had it", async () => {
  const e = engine();
  try {
    e.store.settings.claudeBilling = "key";
    for (const [k, v] of [["anthropic", "anthropic-value-000"], ["openai", "openai-value-00000"], ["addon.linear.TOKEN", "linear-value-000000"], ["addon.linear.OLD", "a-key-no-header-has"], ["addon.local.TOKEN", "local-value-0000000"]]) e.runtime.keys.set(k, v);
    assert.deepEqual(e.vault.view().keys.map((k) => k.used), [undefined, undefined, undefined, undefined, undefined], "nobody knows of a use before");
    e.add("mine");
    await e.runtime.send("mine", "Go");
    await until(() => e.row("anthropic")?.used);
    assert.equal(e.row("anthropic")!.used!.you, true);
    assert.equal(e.row("addon.linear.TOKEN")!.used!.you, true);
    assert.equal(e.row("addon.local.TOKEN")!.used!.you, true);
    assert.equal(e.row("addon.linear.OLD")!.used, undefined, "a key the connection isn't handed isn't used by it");
    assert.equal(e.row("openai")!.used, undefined, "Codex had no turn");
    await until(() => !e.runtime.isRunning("mine"));
    e.add("work", { work: { botId: "keel", taskId: "k" } as Thread["work"], agent: "@codex:gpt-6-sol" });
    await e.runtime.send("work", "Go");
    await until(() => e.row("openai")?.used);
    assert.equal(e.row("openai")!.used!.botId, "keel");
    e.vault.keyUses.given("openai", { startedBy: { appId: "a", name: "Grok Bot", kind: "other" } } as unknown as Thread);
    assert.deepEqual({ ...e.row("openai")!.used, at: 0 }, { at: 0, app: "Grok Bot" }, "a session an app started isn't yours");
    e.vault.keyUses.given("openai", { work: { botId: "keel" } } as Thread);
    assert.equal(e.row("addon.linear.TOKEN")!.used!.botId, "keel");
    assert.equal(e.row("anthropic")!.used!.you, true, "and Claude Code's stays yours");
    // Kept for the next start, in a file with no value in it that only this account reads. A key replaced starts over.
    e.vault.stop();
    const file = join(e.home, "key-uses.json");
    const text = readFileSync(file, "utf8");
    assert.ok(!/value/.test(text));
    if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.ok(!existsSync(join(e.home, "vault", "vault.json")), "a used key makes no Vault for someone who keeps nothing in it");
    const again = new KeyUses({ home: e.home, keys: () => e.runtime.keys, settings: () => e.store.settings, noted: () => {} });
    assert.equal(again.of("openai")!.botId, "keel");
    e.runtime.keys.set("openai", "another-value-00000");
    assert.equal(e.row("openai")!.used, undefined);
  } finally {
    e.done();
  }
});

test("a key that wasn't handed over isn't noted: Claude Code on your plan, a tool that keeps connections out, a key that isn't there", () => {
  const e = engine();
  try {
    for (const [k, v] of [["anthropic", "anthropic-value-000"], ["addon.linear.TOKEN", "linear-value-000000"], ["addon.local.TOKEN", "local-value-0000000"], ["endpoint.go", "endpoint-value-0000"]]) e.runtime.keys.set(k, v);
    e.store.settings.endpoints = [{ id: "go", label: "Go", url: "https://go.example/v1", protocol: "chat", models: [] }] as unknown as Settings["endpoints"];
    const handed = e.runtime.addons!.connections("p", e.runtime.keys) as Parameters<KeyUses["keysGiven"]>[2];
    const uses = e.vault.keyUses;
    const t = { work: undefined, bot: undefined, security: undefined } as unknown as Thread;
    uses.keysGiven("claude.second", t);
    uses.keysGiven("claude", t);
    uses.keysGiven("antigravity", t, handed);
    uses.keysGiven("codex", t, handed, false);
    uses.given("openai");
    assert.deepEqual(e.vault.view().keys.map((k) => k.used), [undefined, undefined, undefined, undefined]);
    uses.keysGiven("hermes", t, handed);
    assert.deepEqual([e.row("addon.local.TOKEN")!.used?.you, e.row("addon.linear.TOKEN")!.used], [true, undefined], "Hermes takes a command's, and may not take one at an address");
    uses.keysGiven("opencode.go", t);
    assert.equal(e.row("endpoint.go")!.used?.you, true);
  } finally {
    e.done();
  }
});

test("a service key's row says it goes only to an address where Liner Code itself sends it, and whose it is where a tool does", () => {
  const e = engine();
  try {
    for (const k of ["addon.linear.TOKEN", "addon.local.TOKEN", "scm.linear", "scm.bitbucket", "mcp.webhook"]) e.runtime.keys.set(k, `${k}-value-000000`);
    const what = (id: string) => e.row(id)!.what;
    assert.equal(what("addon.linear.TOKEN"), "MCP server · for mcp.linear.app");
    assert.equal(what("addon.local.TOKEN"), "MCP server");
    assert.equal(what("scm.linear"), "Issues · goes only to api.linear.app");
    assert.equal(what("scm.bitbucket"), "Pull requests and issues");
    assert.equal(what("mcp.webhook"), "Sent with each ping");
    e.store.settings.mcpWebhook = "https://hooks.example.com/x/secret-path";
    assert.equal(what("mcp.webhook"), "Sent with each ping · goes only to hooks.example.com");
  } finally {
    e.done();
  }
});

test("Linear's key goes to the address its row names, and a ping's secret is noted when it really went", async () => {
  const asked: { to: string; key: string }[] = [];
  const lists = new Worklists({ env: {}, keys: new Map([["scm.linear", "lin-value"]]), fetch: (async (to: string, init: RequestInit) => (asked.push({ to, key: (init.headers as Record<string, string>).authorization }), new Response(JSON.stringify({ data: { viewer: { id: "v" }, issue: null } })))) as unknown as typeof fetch });
  await assert.rejects(lists.issue({ projects: [] } as never, "p", "LIN-1"), /has no issue/);
  assert.deepEqual(asked, [{ to: "https://api.linear.app/graphql", key: "lin-value" }]);
  let sent = 0;
  const hook = (o: { secret?: string; ip: string }) => new Webhook({ url: () => "https://hooks.example.com/x", secret: () => o.secret, sent: () => void sent++, lookup: async () => [o.ip], fetch: (async () => new Response("")) as unknown as typeof fetch, delays: [], log: () => {} });
  await hook({ secret: "s", ip: "10.0.0.1" }).tell("t");
  await hook({ ip: "93.184.216.34" }).tell("t");
  assert.equal(sent, 0, "not for a post that was held back, nor one with no secret");
  await hook({ secret: "s", ip: "93.184.216.34" }).tell("t");
  assert.equal(sent, 1);
});

test("the end of a key's row reads as a secret's does: who and when, or when alone where Liner Code sent it itself", () => {
  const name = (id: string) => (id === "keel" ? "Keel" : undefined);
  const ago = () => "9:15";
  assert.deepEqual([keyUsed({ used: { at: 1, botId: "keel" } }, name, ago), keyUsed({ used: { at: 1, you: true } }, name, ago), keyUsed({ used: { at: 1, app: "Grok Bot" } }, name, ago), keyUsed({ used: { at: 1 } }, name, ago), keyUsed({}, name, ago)], ["Keel · 9:15", "You · 9:15", "Grok Bot · 9:15", "9:15", undefined]);
});
