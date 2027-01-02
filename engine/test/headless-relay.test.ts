/*
  Liner headless keeps real keys from its agents and out of what it keeps and sends (engine/src/headless/relay.ts,
  redact.ts, daemon.ts): the engine, and so every agent's tool and shell, is given a relay token in place of each key; the
  relay checks it and sends the call on with the real key in the same header, streams the answer, follows no redirect and
  sends a key over https only (or to this computer); OpenCode Go goes through it too, its auth.json holding the token, which
  stays the one OpenCode already holds when the daemon starts again; and
  a key an agent prints becomes "[key]" in the timeline, the outbox, what the Mac is sent, a handback (0600) and the log.
  Run with `node --test engine/test/headless-relay.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PassThrough } from "node:stream";
import { baseOf, endpointModels } from "../src/providers/endpoint.ts";
import { askEndpoint } from "../src/providers/plain.ts";
import { providers } from "../src/runtime.ts";
import { emptyUsage, type Endpoint } from "../../contracts/src/index.ts";
import { startDaemon, redactWrites, type Daemon } from "../src/headless/daemon.ts";
import { writeJson } from "../src/headless/home.ts";
import { Redactor } from "../src/headless/redact.ts";
import { GO_PATH, KeyRelay, upstreamOk } from "../src/headless/relay.ts";
import { fakeDoor, until } from "./headless-fake-door.ts";

const temp = (n: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-headless-${n}-`)));

/** An API on 127.0.0.1 that keeps what it was sent and answers in three pieces, or with a redirect for /moved. */
async function upstream() {
  const got: { url: string; headers: IncomingHttpHeaders; body: string }[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      got.push({ url: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
      if (req.url?.startsWith("/v1/moved")) return void res.writeHead(302, { location: "https://elsewhere.invalid/steal" }).end();
      res.writeHead(200, { "content-type": "text/event-stream", "set-cookie": "session=theirs" });
      res.write("data: one\n\n");
      setTimeout(() => (res.write("data: two\n\n"), res.end("data: [DONE]\n\n")), 20);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}/v1`, got, close: () => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))) };
}

test("The relay sends a call that shows its token on with the real key in the same header, streams the answer, and refuses the rest", async () => {
  const up = await upstream();
  const relay = await new KeyRelay().start();
  try {
    const e = relay.set("e1", up.url, "sk-real-endpoint-key");
    assert.equal(e.url, `${relay.url}/e/e1`);
    assert.notEqual(e.token, "sk-real-endpoint-key");
    const r = await fetch(`${e.url}/chat/completions?x=1`, { method: "POST", headers: { authorization: `Bearer ${e.token}`, "content-type": "application/json" }, body: JSON.stringify({ model: "tide-1" }) });
    assert.equal(r.status, 200);
    assert.equal(await r.text(), "data: one\n\ndata: two\n\ndata: [DONE]\n\n", "the whole stream");
    assert.equal(r.headers.get("set-cookie"), null, "no cookie of the API's comes back");
    assert.equal(up.got[0].url, "/v1/chat/completions?x=1");
    assert.equal(up.got[0].headers.authorization, "Bearer sk-real-endpoint-key");
    assert.equal(up.got[0].body, '{"model":"tide-1"}');
    // Anthropic's header, kept as the tool sent it.
    const a = relay.set("a1", up.url, "sk-ant-real-key-1");
    assert.equal((await fetch(`${a.url}/messages`, { method: "POST", headers: { "x-api-key": a.token }, body: "{}" })).status, 200);
    assert.equal(up.got[1].headers["x-api-key"], "sk-ant-real-key-1");
    assert.equal(up.got[1].headers.authorization, undefined);
    // OpenCode sends an Anthropic-compatible service the key both ways, since some read only the bearer: both are the real one, never the token.
    await fetch(`${a.url}/v1/messages`, { method: "POST", headers: { "x-api-key": a.token, authorization: `Bearer ${a.token}` }, body: "{}" });
    assert.deepEqual([up.got[2].headers["x-api-key"], up.got[2].headers.authorization], ["sk-ant-real-key-1", "Bearer sk-ant-real-key-1"]);
    // No token, a wrong one, or another endpoint's: refused before anything goes on.
    const before = up.got.length;
    for (const headers of [{}, { authorization: "Bearer nope-not-the-token" }, { authorization: `Bearer ${a.token}` }]) assert.equal((await fetch(`${e.url}/chat/completions`, { method: "POST", headers, body: "{}" })).status, 401);
    assert.equal(up.got.length, before);
    // A redirect isn't followed: the key would go with it.
    const moved = await fetch(`${e.url}/moved`, { headers: { authorization: `Bearer ${e.token}` } });
    assert.equal(moved.status, 502);
    assert.match(await moved.text(), /redirect/);
    // A key goes over https only, or to this computer.
    assert.equal(upstreamOk("http://api.example.com/v1"), false);
    assert.equal(upstreamOk("https://api.example.com/v1"), true);
    const plain = relay.set("p1", "http://api.example.invalid/v1", "sk-plain-key-123");
    assert.equal((await fetch(`${plain.url}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${plain.token}` }, body: "{}" })).status, 502);
    relay.drop("e1");
    assert.equal((await fetch(`${e.url}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${e.token}` }, body: "{}" })).status, 401, "a dropped one stops at once");
  } finally {
    relay.close();
    await up.close();
  }
});

/** A daemon paired with a fake door whose endpoint is the fake API and whose Go key goes to the fake API too; on `root`, a home an earlier one left. */
async function daemon(name: string, up: { url: string }, root = temp(name), more: Endpoint[] = []) {
  const home = join(root, "home");
  const opencode = join(root, "bin", "opencode");
  mkdirSync(join(root, "bin"), { recursive: true });
  writeFileSync(opencode, '#!/bin/sh\ncase "$1" in --version) echo "2.4.3";; *) exit 1;; esac\n');
  chmodSync(opencode, 0o755);
  const door = await fakeDoor({ config: { endpoints: [{ id: "e1", label: "Tide Chat", url: up.url, protocol: "chat", models: ["tide-1"] }, ...more], keys: { "endpoint.e1": "sk-real-endpoint-key", ...Object.fromEntries(more.map((e) => [`endpoint.${e.id}`, "fw-real-endpoint-key"])), "opencode-go": "go-real-plan-key" }, opencodeGo: true } });
  writeJson(join(home, "pairing.json"), { to: door.url, computerId: "cmp_test", key: door.key, name: "Bot's computer", pairedAt: 1 });
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", HOME: root, LINER_HOME: home, LINER_BIN_OPENCODE: opencode };
  const d: Daemon = await startDaemon({ home, env, goApi: up.url, npm: async () => ({ code: 1, stderr: "" }), waits: { min: 30, max: 200, gather: 10 } });
  await until(() => d.keys.has("endpoint.e1") && d.store.settings.endpoints?.length === 1 + more.length, 5000, "the config");
  return { root, home, door, d, env };
}

const goAuth = (home: string) => join(home, "runners", "opencode-home", "data", "opencode", "auth.json");
const goToken = (home: string) => (JSON.parse(readFileSync(goAuth(home), "utf8")) as Record<string, { key: string }>)["opencode-go"].key;

/**
  OpenCode 2's own database as its first run leaves it (the table and the row are 2.4.6's): the sign-ins it found in
  auth.json, copied in. From then on it sends what the database holds and reads auth.json no more.
*/
function opencodeDb(home: string, signIns: Record<string, string>) {
  mkdirSync(join(goAuth(home), ".."), { recursive: true });
  const db = new DatabaseSync(join(goAuth(home), "..", "opencode.db"));
  db.exec("CREATE TABLE credential (id text PRIMARY KEY, integration_id text, label text NOT NULL, value text NOT NULL, connector_id text, method_id text, active integer, time_created integer NOT NULL, time_updated integer NOT NULL)");
  for (const [id, key] of Object.entries(signIns)) db.prepare("INSERT INTO credential VALUES (?, ?, 'API key', ?, NULL, NULL, NULL, 1, 1)").run(`cred_${id}`, id, JSON.stringify({ type: "key", key }));
  db.close();
}

test("The engine is given relay tokens, never the endpoints' or Go's real keys, and a call with them reaches the API with the real key", async () => {
  const up = await upstream();
  const w = await daemon("relay", up);
  try {
    const token = w.d.keys.get("endpoint.e1")!;
    assert.notEqual(token, "sk-real-endpoint-key");
    assert.ok(w.d.relay.tokens.has(token));
    const url = w.d.store.settings.endpoints![0].url;
    assert.ok(url.startsWith(`${w.d.relay.url}/e/`), url);
    assert.ok(![...w.d.keys.values()].some((v) => v.includes("real")), "no real key in the engine's keys");
    w.d.store.flush();
    assert.ok(!readFileSync(join(w.home, "state.json"), "utf8").includes("sk-real-endpoint-key"));
    await fetch(`${url}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: "{}" }).then((r) => r.text());
    assert.equal(up.got.at(-1)!.headers.authorization, "Bearer sk-real-endpoint-key");
    // Go: OpenCode's sign-in holds a token, and a Go call with it leaves with the plan's key.
    const auth = JSON.parse(readFileSync(join(w.home, "runners", "opencode-home", "data", "opencode", "auth.json"), "utf8")) as Record<string, { key: string }>;
    assert.notEqual(auth["opencode-go"].key, "go-real-plan-key");
    await fetch(`${w.d.relay.url}${GO_PATH}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${auth["opencode-go"].key}` }, body: "{}" }).then((r) => r.text());
    assert.equal(up.got.at(-1)!.headers.authorization, "Bearer go-real-plan-key");
  } finally {
    await w.d.quit();
    await w.door.close();
    await up.close();
  }
});

test("Anthropic itself is sent a key as a key alone, by the relay as by the engine: a bearer there is a sign-in's token, and an API key isn't one", async () => {
  const relay = await new KeyRelay().start();
  const real = globalThis.fetch;
  const sent: { host: string; key: string | null; bearer: string | null }[] = [];
  globalThis.fetch = (async (u: string | URL, o: RequestInit = {}) => {
    const { hostname } = new URL(u);
    if (hostname === "127.0.0.1") return real(u, o);
    const h = new Headers(o.headers);
    sent.push({ host: hostname, key: h.get("x-api-key"), bearer: h.get("authorization") });
    return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    for (const host of ["api.anthropic.com", "api.deepseek.com"]) {
      const at = relay.set(host, `https://${host}`, "sk-real-key-1234");
      // As OpenCode sends it, which knows only the relay's address.
      await fetch(`${at.url}/v1/messages`, { method: "POST", headers: { "x-api-key": at.token, authorization: `Bearer ${at.token}` }, body: "{}" });
      await endpointModels(`https://${host}`, "anthropic", "sk-real-key-1234");
      await askEndpoint({ id: "x", label: "X", url: `https://${host}`, protocol: "anthropic", models: ["m"] }, "sk-real-key-1234", "m", { system: "", prompt: "x", signal: new AbortController().signal }).catch(() => {});
      const bearer = host === "api.anthropic.com" ? null : "Bearer sk-real-key-1234";
      assert.deepEqual(sent.splice(0), Array.from({ length: 3 }, () => ({ host, key: "sk-real-key-1234", bearer })), host);
    }
  } finally {
    globalThis.fetch = real;
    relay.close();
  }
});

test("A key changed on the Mac reaches a session already open on the computer: its token is another one, so it opens again", async () => {
  const up = await upstream();
  const w = await daemon("newkey", up, undefined, [{ id: "e2", label: "Other", url: up.url, protocol: "anthropic", models: ["m"] }]);
  const at = (id: string) => providers[`opencode.${id}` as "opencode"];
  const open = (id: string) => at(id).open({ cwd: w.root, model: "default", effort: "", access: "ask", soul: "", guard: true, env: {} });
  try {
    await until(() => Boolean(at("e1") && at("e2")), 8000, "the endpoints' tool");
    const [one, two] = [open("e1"), open("e2")];
    const was = w.d.keys.get("endpoint.e1");
    assert.deepEqual([one.outdated?.(), two.outdated?.()], [false, false]);
    w.door.config = { ...w.door.config, keys: { ...w.door.config.keys, "endpoint.e1": "sk-another-real-key" } };
    w.door.inbox.push({ id: "c1", kind: "config" });
    await until(() => w.d.keys.get("endpoint.e1") !== was, 8000, "the new key");
    assert.deepEqual([one.outdated?.(), two.outdated?.()], ["endpoint", false], "only the one whose key it is");
  } finally {
    await w.d.quit();
    await w.door.close();
    await up.close();
  }
});

test("An Anthropic-compatible endpoint saved with its /v1 is called there once behind the relay, and a Responses one is handed on too", async () => {
  const up = await upstream();
  const w = await daemon("v1", up, undefined, [{ id: "fw", label: "Fireworks", url: `${up.url}/inference/v1`, protocol: "anthropic", models: ["glm-latest"] }, { id: "oa", label: "OpenAI", url: `${up.url}/v1`, protocol: "responses", models: ["gpt-6"] }]);
  try {
    const [, fw, oa] = w.d.store.settings.endpoints!;
    assert.equal(baseOf(fw.url, fw.protocol), `${fw.url}/v1`);
    await fetch(`${baseOf(fw.url, fw.protocol)}/messages`, { method: "POST", headers: { "x-api-key": w.d.keys.get("endpoint.fw")! }, body: "{}" });
    assert.match(up.got.at(-1)!.url ?? "", /\/inference\/v1\/messages$/);
    assert.equal(oa.label, "OpenAI", "it needed Codex, which headless has not");
  } finally {
    await w.d.quit();
    await w.door.close();
    await up.close();
  }
});

test("OpenCode Go still answers after Liner headless starts again: the token OpenCode's database holds stays the relay's", async () => {
  const up = await upstream();
  const first = await daemon("go-again", up);
  const held = goToken(first.home);
  opencodeDb(first.home, { "opencode-go": held });
  await first.d.quit();
  await first.door.close();
  const again = await daemon("go-again", up, first.root);
  try {
    const r = await fetch(`${again.d.relay.url}${GO_PATH}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${held}` }, body: "{}" });
    await r.text();
    assert.equal(r.status, 200, "the token OpenCode sends is still the relay's");
    assert.equal(up.got.at(-1)!.headers.authorization, "Bearer go-real-plan-key");
    assert.equal(goToken(again.home), held, "and auth.json says the same");
    assert.ok(again.d.relay.tokens.has(held), "so it is still hidden if an agent prints it");
  } finally {
    await again.d.quit();
    await again.door.close();
    await up.close();
  }
});

test("An OpenCode that made its database before Go was turned on is handed the token in its settings, where it looks when it holds no sign-in", async () => {
  const up = await upstream();
  const root = temp("go-late");
  opencodeDb(join(root, "home"), {});
  const w = await daemon("go-late", up, root);
  try {
    const go = (JSON.parse(w.env.OPENCODE_CONFIG_CONTENT!) as { provider: Record<string, { options: { baseURL: string; apiKey: string } }> }).provider["opencode-go"].options;
    assert.equal(go.baseURL, `${w.d.relay.url}${GO_PATH}`);
    assert.equal(go.apiKey, goToken(w.home), "the same token as auth.json's");
    assert.notEqual(go.apiKey, "go-real-plan-key");
    assert.ok(w.d.relay.tokens.has(go.apiKey));
  } finally {
    await w.d.quit();
    await w.door.close();
    await up.close();
  }
});

test("A sign-in in OpenCode's database that Liner didn't make is never taken for the relay's token", async () => {
  const up = await upstream();
  const root = temp("go-foreign");
  opencodeDb(join(root, "home"), { "opencode-go": "weak" });
  const w = await daemon("go-foreign", up, root);
  try {
    assert.match(goToken(w.home), /^[0-9a-f]{48}$/);
    assert.equal((await fetch(`${w.d.relay.url}${GO_PATH}/chat/completions`, { method: "POST", headers: { authorization: "Bearer weak" }, body: "{}" })).status, 401);
  } finally {
    await w.d.quit();
    await w.door.close();
    await up.close();
  }
});

test("A key an agent prints becomes [key] in the timeline, the outbox, what the Mac is sent and a handback, which is its reader's alone", async () => {
  const up = await upstream();
  const w = await daemon("redact", up);
  try {
    const token = w.d.keys.get("endpoint.e1")!;
    w.d.store.putProject({ id: "pr_r", name: "r", path: w.home, git: false, createdAt: 1 });
    w.d.store.putThread({ id: "th_r", projectId: "pr_r", title: "Use sk-real-endpoint-key please", agent: "@opencode.e1:tide-1", status: "idle", access: "ask", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
    w.d.store.putItem("th_r", { kind: "text", id: "it_r", turn: 1, at: 1, streaming: false, text: `env: LINER_ENDPOINT_KEY=${token} GO=go-real-plan-key MAC=${w.door.key}` });
    const it = w.d.store.item("th_r", "it_r") as { text: string };
    assert.equal(it.text, "env: LINER_ENDPOINT_KEY=[key] GO=[key] MAC=[key]");
    assert.equal(w.d.store.thread("th_r").title, "Use [key] please");
    await until(() => w.door.pushes.some((p) => p.events.some((e) => e.event.type === "item" && e.event.item.id === "it_r")), 5000, "the push");
    const sent = JSON.stringify(w.door.pushes);
    for (const secret of ["sk-real-endpoint-key", "go-real-plan-key", token, w.door.key]) {
      assert.ok(!sent.includes(secret), "not sent to the Mac");
      assert.ok(!readFileSync(join(w.home, "threads", "th_r.jsonl"), "utf8").includes(secret), "not in the timeline's log");
    }
    // A handback, whose diffs could hold one: redacted, and 0600.
    const to = join(w.root, "out", "session.json");
    const r = await fetch(`http://127.0.0.1:${w.d.port}/rpc`, { method: "POST", headers: { "content-type": "application/json", "x-liner-token": w.d.token }, body: JSON.stringify({ method: "headless.handback", params: { id: "th_r", to } }) });
    assert.equal(((await r.json()) as { ok: boolean }).ok, true);
    const text = readFileSync(to, "utf8");
    assert.ok(text.includes("[key]") && !text.includes("sk-real-endpoint-key") && !text.includes(token));
    assert.equal(statSync(to).mode & 0o777, 0o600);
    // The log.
    const log = new PassThrough();
    let written = "";
    log.on("data", (c: Buffer) => (written += c.toString("utf8")));
    redactWrites(log, w.d.redactor);
    log.write(`[opencode] failed with key sk-real-endpoint-key\n`);
    assert.equal(written, "[opencode] failed with key [key]\n");
  } finally {
    await w.d.quit();
    await w.door.close();
    await up.close();
  }
});

test("Redaction takes the longest key first, keys as JSON writes them, and leaves short values alone", () => {
  const r = new Redactor();
  r.add("abc", "sk-live-1234567890", "sk-live-1234567890-extended", 'quote"in-key-123');
  assert.equal(r.text("a sk-live-1234567890-extended b sk-live-1234567890 abc"), "a [key] b [key] abc");
  assert.deepEqual(r.value({ s: 'x quote"in-key-123 y' }), { s: "x [key] y" });
});

test("A model server on this computer is called with its key by whatever name it was saved, and one elsewhere only over https", () => {
  for (const url of ["http://0.0.0.0:8000/v1", "http://127.0.0.2:8000", "http://models.localhost:1234/v1", "http://[::1]:8000", "http://localhost:1234"]) assert.equal(upstreamOk(url), true, url);
  for (const url of ["http://192.168.1.4:8000", "http://localhost.example.com", "ftp://localhost/", "not an address"]) assert.equal(upstreamOk(url), false, url);
});
