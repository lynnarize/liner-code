/*
  Bots on a server that think with the person's API endpoints and OpenCode Go (engine/src/server-models.ts), the server's half: what the
  Mac gives is called through the key relay, so no tool, file, fact or saved state has a real key; what it takes away stops at once and the
  bot says so; keys go on after a restart only where they are to be kept there; their folder is closed to agents; and an OpenCode the person
  has on that server runs as before. OpenCode is a stand-in that calls its model as the settings it is handed say; the API is one on
  127.0.0.1 and the keys are made up. Run with `node --test engine/test/cloud-bots.test.ts`.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, Endpoint, Item, ProviderInfo, ServerFacts, ServerModels, Settings, Snapshot } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { Bots } from "../src/bots.ts";
import { which } from "../src/exec.ts";
import { binIn, opencodeAsset } from "../src/headless/runners.ts";
import { keyPlaces } from "../src/providers/codex-keys.ts";
import { namesKeys, secretPlace } from "../src/providers/acp.ts";
import { KEY_VAR, type OpenOptions, type Provider } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { ServerApis } from "../src/server-models.ts";
import { ServerMode } from "../src/server-mode.ts";
import { Store } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
import { boot, face, fake, info, makeBot, tick, until } from "./bots-stand-in.ts";

const FIRE_KEY = "fw-real-key-1234567890";
const GO_REAL = "go-real-key-1234567890";
const temp = (n: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-cloud-${n}-`)));

/** An API that keeps what it was sent and answers a chat; `refuses`: the keys it turns away. */
async function api() {
  const got: { url: string; headers: IncomingHttpHeaders }[] = [];
  const refuses = new Set<string>();
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      got.push({ url: req.url ?? "", headers: req.headers });
      const json = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      const key = String(req.headers.authorization ?? "").replace("Bearer ", "");
      if (refuses.has(key)) return json(401, { error: { type: "invalid_api_key", message: `The API key ${key} has expired` } });
      if (req.url?.endsWith("/usage")) return json(200, { usage: { rolling: { percent: 40 }, weekly: { percent: 12 } } });
      json(200, { choices: [{ message: { content: "Hello from the model." } }], usage: { prompt_tokens: 3, completion_tokens: 4 } });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, got, refuses, close: () => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))) };
}

/** OpenCode as a stand-in: there where its program is on the environment it is given, and a turn that calls its model as its settings say, as a real one does. */
function fakeOpenCode() {
  const opened: OpenOptions[] = [];
  const list = (env: NodeJS.ProcessEnv) => [{ id: "opencode-go/glm-5.4", label: "GLM 5.4", description: "" }, ...(env.XDG_DATA_HOME ? [{ id: "opencode/free", label: "Free", description: "" }] : [{ id: "theirs/model", label: "Theirs", description: "" }])];
  const p: Provider = {
    id: "opencode",
    detect: async (env): Promise<ProviderInfo> => ({ ...info("opencode", ["default"]), label: "OpenCode", available: Boolean(which("opencode", env)), version: "2.4.3" }),
    models: async (env) => list(env),
    open: (o) => {
      opened.push(o);
      return {
        close() {},
        turn: async (_text, sink) => {
          const [name, ...rest] = o.model.split("/");
          const at = (JSON.parse(o.env.OPENCODE_CONFIG_CONTENT ?? "{}") as { provider?: Record<string, { options: { baseURL: string; apiKey?: string } }> }).provider?.[name]?.options;
          if (!at) return void sink.text(`Ran ${rest.join("/")} by itself.`);
          const key = at.apiKey === `{env:${KEY_VAR}}` ? o.env[KEY_VAR] : at.apiKey;
          const r = await fetch(`${at.baseURL}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: "{}" });
          const j = (await r.json()) as { choices?: { message: { content: string } }[]; error?: { message: string } };
          if (!r.ok) return sink.error(j.error?.message ?? String(r.status), { status: r.status });
          sink.text(j.choices![0].message.content);
        },
      };
    },
  };
  return { p, opened };
}

type World = Awaited<ReturnType<typeof world>>;
/** A server's engine as main.ts makes one, in this process. `home` again stands for a restart; `fetched: false`: OpenCode isn't there yet, and can't be got. */
async function world(t: TestContext, o: { home?: string; own?: boolean; fetched?: boolean; goApi?: string; releases?: { url: string; sha256: string } } = {}) {
  const root = o.home ?? temp("home");
  const home = join(root, ".liner-server");
  const program = (file: string) => {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, '#!/bin/sh\ncase "$1" in\n--version) echo "2.4.3";;\nmodels) echo "opencode-go/glm-5.4"; echo "opencode/free";;\n*) exit 1;;\nesac\n');
    chmodSync(file, 0o755);
  };
  if (o.fetched !== false) program(binIn(join(home, "runners"), "opencode"));
  if (o.own) program(join(root, "bin", "opencode"));
  const env: NodeJS.ProcessEnv = { PATH: `${join(root, "bin")}:/usr/bin:/bin`, LINER_CHROME: "none", HOME: root, LINER_OPENCODE_RELEASES: o.releases?.url ?? "http://127.0.0.1:1", ...(o.releases ? { LINER_OPENCODE_SHA256: o.releases.sha256 } : {}), ...(o.own ? { OPENCODE_API_KEY: "sk-the-persons-own" } : {}) };
  mkdirSync(home, { recursive: true });
  const store = new Store(home);
  store.setSettings({ botDefaults: { askOnce: false } });
  const runtime = new Runtime(store, env);
  const vault = new Vault(store, { off: "Secrets stay on your own computer: this server keeps none." });
  vault.host = runtime;
  vault.watch(runtime.keys);
  runtime.vault = vault;
  const bots = new Bots(store, runtime, env);
  const oc = fakeOpenCode();
  const was = providers.opencode;
  const apis = new ServerApis({ home, env, keys: runtime.keys, ...(o.goApi ? { goApi: o.goApi } : {}) });
  apis.hide = (keys) => vault.alsoHide(keys);
  runtime.missing = (id) => apis.missing(id);
  runtime.lent = (agent) => apis.lent(agent);
  providers.opencode = apis.tool(oc.p);
  const endpoints = await apis.start();
  if (endpoints.length || store.settings.endpoints?.length) store.setSettings({ endpoints });
  const server = new ServerMode({ store, runtime, bots, env, version: "1.0.0", quit: () => {}, apis });
  const engine = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots, server } as never);
  const call = <T>(method: string, params: unknown = {}) => engine.call(method, params) as Promise<T>;
  let down = false;
  const stop = async () => {
    if (down) return;
    down = true;
    store.flush();
    apis.stop();
    providers.opencode = was;
    await runtime.shutdown();
  };
  t.after(stop);
  await engine.ready;
  const facts = () => call<ServerFacts>("server.facts");
  const provider = (id: string) => runtime.providerInfo.find((p) => p.id === id);
  /** What a bot answers, or the error its chat shows. */
  const say = async (bot: Bot) => {
    const from = store.timeline(bot.threadId).length;
    await call("thread.send", { id: bot.threadId, text: "Hello" });
    await until(() => !runtime.isRunning(bot.threadId) && store.timeline(bot.threadId).length > from + 1, "the bot's turn");
    const items = store.timeline(bot.threadId).slice(from) as Item[];
    return items.map((x) => (x.kind === "text" ? x.text : x.kind === "error" ? x.message : "")).filter(Boolean).join(" ");
  };
  /** As New bot makes one: it says hello by itself. */
  const greets = (agent: string, name: string) => call<Bot>("bots.create", { name, face, agent, limit: "shows", hello: true });
  const said = (bot: Bot) => store.timeline(bot.threadId).map((x) => (x.kind === "text" ? x.text : x.kind === "error" ? x.message : "")).filter(Boolean);
  const make = (agent: string, name = "Keel") => call<Bot>("bots.create", { name, face, agent, job: "Look after the tests." });
  return { root, home, env, store, runtime, vault, apis, oc, call, facts, provider, say, make, greets, said, bots, stop };
}
/** Where OpenCode's releases are, as a stand-in: its archive for this computer is handed out once `open` is called. */
async function releases() {
  const root = temp("releases");
  const asset = opencodeAsset()!;
  mkdirSync(join(root, "pkg"));
  writeFileSync(join(root, "pkg", "opencode"), '#!/bin/sh\ncase "$1" in\n--version) echo "2.4.3";;\nmodels) echo "opencode-go/glm-5.4";;\nesac\n', { mode: 0o755 });
  if (asset.endsWith(".zip")) execFileSync("zip", ["-q", join(root, asset), "opencode"], { cwd: join(root, "pkg") });
  else execFileSync("tar", ["-czf", join(root, asset), "-C", join(root, "pkg"), "opencode"]);
  const bytes = readFileSync(join(root, asset));
  let open = () => {};
  const opened = new Promise<void>((r) => (open = r));
  const server = createServer((_req, res) => void opened.then(() => res.writeHead(200, { "content-type": "application/octet-stream" }).end(bytes)));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, sha256: createHash("sha256").update(bytes).digest("hex"), open, close: () => (server.closeAllConnections(), server.close()) };
}
const gives = (url: string, o: Partial<ServerModels> = {}): ServerModels => ({ endpoints: [{ id: "api-fire", label: "Fireworks", url: `${url}/v1`, protocol: "chat", models: ["accounts/fire/models/glm-5p4"] } satisfies Endpoint], keys: { "endpoint.api-fire": FIRE_KEY, "opencode-go": GO_REAL }, opencodeGo: true, keepKeys: false, ...o });
const FIRE = "@opencode.api-fire:accounts/fire/models/glm-5p4";
const GO = "@opencode:opencode-go/glm-5.4";
/** Given, and ready to run: OpenCode found, and Go's models known. */
async function give(w: World, p: ServerModels) {
  await w.call("server.setModels", p);
  await until(() => w.apis.tools().every((x) => !x.why || x.why === "refused") && (!p.endpoints.length || w.provider("opencode.api-fire")?.available === true) && (!p.opencodeGo || w.provider("opencode")?.models.some((m) => m.id === "opencode-go/glm-5.4") === true), "what was given to be ready", 1500);
}
/** Every file under a folder, as text. */
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(join(dir, d.name)) : [join(dir, d.name)]));

test("A bot on a server answers on an API endpoint and on OpenCode Go, the service gets the real key, and the bot's tool, the facts and every file there never do", { timeout: 60_000 }, async (t) => {
  const up = await api();
  t.after(up.close);
  const w = await world(t, { goApi: `${up.url}/go` });
  assert.deepEqual((await w.facts()).models, [], "it can be given some, and has none");
  await give(w, gives(up.url));
  const facts = await w.facts();
  assert.deepEqual(facts.models!.map((m) => [m.id, m.kind, m.label, m.models.map((x) => x.ref), m.why]), [
    ["opencode-go", "go", "OpenCode Go", [GO.slice(1)], undefined],
    ["api-fire", "endpoint", "Fireworks", [FIRE.slice(1)], undefined],
  ]);
  assert.equal(await w.say(await w.make(FIRE)), "Hello from the model.");
  assert.equal(up.got.at(-1)!.url, "/v1/chat/completions");
  assert.equal(up.got.at(-1)!.headers.authorization, `Bearer ${FIRE_KEY}`);
  assert.equal(await w.say(await w.make(GO, "Pilot")), "Hello from the model.");
  assert.equal(up.got.findLast((g) => g.url.endsWith("/completions"))!.url, "/go/chat/completions");
  assert.equal(up.got.findLast((g) => g.url === "/go/chat/completions")!.headers.authorization, `Bearer ${GO_REAL}`);
  // What reaches the window says whose endpoint it is, never the relay's address.
  assert.equal(w.provider("opencode.api-fire")!.endpoint, new URL(up.url).host);
  w.store.flush();
  const seen = [JSON.stringify(w.oc.opened.map((o) => o.env)), JSON.stringify(facts), JSON.stringify(await w.call<Snapshot>("state.get")), JSON.stringify([...w.runtime.keys]), ...files(w.home).map((f) => readFileSync(f, "utf8"))];
  for (const s of seen) for (const k of [FIRE_KEY, GO_REAL]) assert.ok(!s.includes(k), s.slice(0, 200));
});

test("What the Mac switches off stops at once: its token opens nothing, and a bot that thought with it says who switches it on", { timeout: 60_000 }, async (t) => {
  const up = await api();
  t.after(up.close);
  const w = await world(t, { goApi: `${up.url}/go` });
  await give(w, gives(up.url, { keepKeys: true }));
  const keel = await w.make(FIRE);
  const pilot = await w.make(GO, "Pilot");
  await w.say(keel);
  await w.say(pilot);
  const [fire, go] = w.oc.opened.map((o) => JSON.parse(o.env.OPENCODE_CONFIG_CONTENT!).provider);
  const token = w.runtime.keys.get("endpoint.api-fire")!;
  await w.call("server.setModels", { endpoints: [], keys: {}, opencodeGo: false, keepKeys: true });
  const calls = up.got.filter((g) => g.url.endsWith("/completions")).length;
  assert.equal((await fetch(`${fire.liner_api_fire.options.baseURL}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: "{}" })).status, 401);
  assert.equal((await fetch(`${go["opencode-go"].options.baseURL}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${go["opencode-go"].options.apiKey}` }, body: "{}" })).status, 401);
  assert.equal(w.runtime.keys.has("endpoint.api-fire"), false);
  assert.equal(existsSync(join(w.home, "server-models")), false, "and nothing of it is kept");
  assert.match(await w.say(keel), /^Your Mac doesn't let the bots on this computer use Fireworks\. Switch it on for this computer in Liner Code on your Mac/);
  assert.match(await w.say(pilot), /^Your Mac doesn't let the bots on this computer use OpenCode Go\./);
  assert.equal(up.got.filter((g) => g.url.endsWith("/completions")).length, calls, "nothing was sent anywhere");
  assert.deepEqual((await w.facts()).models, []);
});

test("Keys the Mac says to keep serve the bots after a restart with the Mac away; without, a bot says it waits for the Mac and goes on once it gave them again", { timeout: 60_000 }, async (t) => {
  const up = await api();
  t.after(up.close);
  for (const keepKeys of [true, false]) {
    const first = await world(t, { goApi: `${up.url}/go` });
    await give(first, gives(up.url, { keepKeys }));
    const keel = await first.make(FIRE);
    const pilot = await first.make(GO, "Pilot");
    await first.say(keel);
    const kept = join(first.home, "server-models", "given.json");
    assert.equal(statSync(kept).mode & 0o777, 0o600);
    assert.equal(statSync(join(kept, "..")).mode & 0o777, 0o700);
    assert.equal(readFileSync(kept, "utf8").includes(FIRE_KEY), keepKeys);
    await first.stop();
    const w = await world(t, { home: first.root, goApi: `${up.url}/go` });
    if (keepKeys) {
      await until(() => w.provider("opencode.api-fire")?.available === true && w.apis.tools().every((x) => !x.why), "both ready again", 1500);
      assert.equal(await w.say(keel), "Hello from the model.");
      assert.equal(await w.say(pilot), "Hello from the model.");
    } else {
      assert.deepEqual((await w.facts()).models!.map((m) => [m.id, m.why]), [["opencode-go", "no-key"], ["api-fire", "no-key"]]);
      assert.equal(await w.say(keel), "Fireworks waits for your Mac: its key isn't kept on this computer. Open Liner Code on your Mac, then try again.");
      assert.match(await w.say(pilot), /^OpenCode Go waits for your Mac/);
      assert.equal(w.provider("opencode.api-fire")?.signedIn, false);
      await give(w, gives(up.url, { keepKeys }));
      assert.equal(await w.say(keel), "Hello from the model.");
    }
    await w.stop();
  }
});

test("The folder the keys are kept in is closed to every agent there, by its default place and where the home is moved", async () => {
  const home = temp("moved");
  const was = process.env.LINER_HOME;
  process.env.LINER_HOME = home;
  try {
    for (const h of [home, "/home/me/.liner-server"]) {
      for (const f of ["server-models", "server-models/given.json", "server-models/given.json.tmp"]) {
        assert.equal(namesKeys(`cat ${join(h, f)}`), true, join(h, f));
        assert.equal(secretPlace(join(h, f)), true, join(h, f));
      }
    }
    assert.equal(namesKeys(`cat ${join(home, "state.json")}`), false, "the rest of the home isn't closed for it: the bots' copies of projects are in it");
    const closed = keyPlaces({ cwd: join(home, "worktrees", "x"), env: { HOME: "/home/me", LINER_HOME: home } }) as Record<string, string>;
    for (const h of [home, "/home/me/.liner-server"]) assert.equal(closed[join(h, "server-models")], "deny");
  } finally {
    if (was === undefined) delete process.env.LINER_HOME;
    else process.env.LINER_HOME = was;
  }
});

test("A window's own settings and keys never take the place of what the Mac gave a server", { timeout: 60_000 }, async (t) => {
  const up = await api();
  t.after(up.close);
  const w = await world(t);
  await give(w, gives(up.url, { opencodeGo: false }));
  const s = await w.call<Settings>("settings.save", { endpoints: [{ id: "api-x", label: "X", url: "https://x.invalid/v1", protocol: "chat", models: ["x"] }], keepAwake: true });
  assert.deepEqual(s.endpoints!.map((e) => e.id), ["api-fire"]);
  await assert.rejects(w.call("keys.set", { provider: "endpoint.api-fire", key: "sk-other-1234567890" }), /That key comes from your Mac/);
  assert.equal(await w.say(await w.make(FIRE)), "Hello from the model.");
});

test("The engine's own questions to an endpoint, with no agent in between, go by the relay on a server too", { timeout: 60_000 }, async (t) => {
  const up = await api();
  t.after(up.close);
  const w = await world(t);
  await give(w, gives(up.url, { opencodeGo: false }));
  const ref = FIRE.slice(1);
  assert.equal(await w.runtime.plain(ref, { prompt: "Say hello", signal: new AbortController().signal, as: "addon:x" }), "Hello from the model.");
  assert.equal((await w.runtime.apart(ref, { system: "s", prompt: "p", signal: new AbortController().signal, as: "x" })).text, "Hello from the model.");
  assert.ok(up.got.every((g) => g.headers.authorization === `Bearer ${FIRE_KEY}`));
});

test("An OpenCode the person has on that server runs their own models on its own folders and sign-ins, beside Go's, which never touches them", { timeout: 60_000 }, async (t) => {
  const up = await api();
  t.after(up.close);
  const w = await world(t, { own: true, goApi: `${up.url}/go` });
  await until(() => w.provider("opencode")?.models.some((m) => m.id === "theirs/model") === true, "their models", 1500);
  await give(w, gives(up.url));
  assert.deepEqual(w.provider("opencode")!.models.map((m) => m.id).sort(), ["opencode-go/glm-5.4", "theirs/model"], "theirs and Go's, and none of what else the other one lists");
  assert.equal(await w.say(await w.make("@opencode:theirs/model")), "Ran model by itself.");
  const own = w.oc.opened.at(-1)!.env;
  assert.deepEqual([own.XDG_DATA_HOME, own.OPENCODE_CONFIG_CONTENT, own.OPENCODE_API_KEY, own.LINER_BIN_OPENCODE], [undefined, undefined, "sk-the-persons-own", undefined]);
  await w.say(await w.make(GO, "Pilot"));
  await w.say(await w.make(FIRE, "Quill"));
  for (const o of w.oc.opened.slice(-2)) {
    assert.equal(o.env.XDG_DATA_HOME, join(w.home, "runners", "opencode-home", "data"));
    assert.equal(o.env.OPENCODE_API_KEY, undefined, "their own sign-in goes nowhere near it");
  }
  assert.equal(w.env.XDG_DATA_HOME, undefined, "and no other tool there is told of those folders");
  // Go switched off on the Mac: a Go sign-in of theirs on this computer runs it again.
  await w.call("server.setModels", { endpoints: [], keys: {}, opencodeGo: false, keepKeys: false });
  await tick(300);
  const pilot = w.store.bots.find((b) => b.name === "Pilot")!;
  assert.equal(await w.say(pilot), "Ran glm-5.4 by itself.");
});

test("A bot made on what the Mac has just given is made at once, while OpenCode is still being fetched for it, and says hello by itself once it can", { timeout: 60_000 }, async (t) => {
  const up = await api();
  const rel = await releases();
  t.after(() => (rel.close(), up.close()));
  const w = await world(t, { fetched: false, releases: rel, goApi: `${up.url}/go` });
  w.bots.start();
  await w.call("server.setModels", gives(up.url));
  // The very next call, as New bot's press sends it.
  const keel = await w.greets(FIRE, "Keel");
  const kelp = await w.greets(GO, "Kelp");
  await tick(300);
  assert.deepEqual((await w.facts()).models!.map((m) => m.why), ["fetching", "fetching"]);
  assert.deepEqual([w.said(keel), w.said(kelp)], [[], []], "nothing failed in their chats meanwhile");
  assert.equal(w.store.bot(keel.id).owesHello, true);
  rel.open();
  await until(() => w.said(keel).length > 0 && w.said(kelp).length > 0, "both to say hello", 2500);
  assert.deepEqual([w.said(keel), w.said(kelp)], [["Hello from the model."], ["Hello from the model."]]);
  // OpenCode is there: another endpoint given now, and a bot on it in the same moment.
  const more = gives(up.url);
  more.endpoints.push({ id: "api-tide", label: "Tide", url: `${up.url}/v1`, protocol: "chat", models: ["tide-1"] });
  await w.call("server.setModels", more);
  const quill = await w.greets("@opencode.api-tide:tide-1", "Quill");
  await until(() => w.said(quill).length > 0, "the third one's hello", 1500);
  assert.deepEqual(w.said(quill), ["Hello from the model."]);
});

test("A bot isn't made on a server on what the Mac doesn't let it use, nor where OpenCode couldn't be fetched, which is tried again for the next press", { timeout: 60_000 }, async (t) => {
  const up = await api();
  const rel = await releases();
  t.after(() => (rel.close(), up.close()));
  rel.open();
  const w = await world(t, { fetched: false, goApi: `${up.url}/go` });
  await assert.rejects(w.greets(FIRE, "Keel"), /^Error: Your Mac doesn't let the bots on this computer use that API endpoint\. Switch it on/);
  await assert.rejects(w.greets(GO, "Keel"), /^Error: Your Mac doesn't let the bots on this computer use OpenCode Go\./);
  await w.call("server.setModels", gives(up.url));
  await until(() => w.apis.tools().every((x) => x.why === "failed"), "the fetch to fail", 3000);
  // The way out is back.
  w.apis.env.LINER_OPENCODE_RELEASES = rel.url;
  w.apis.env.LINER_OPENCODE_SHA256 = rel.sha256;
  await assert.rejects(w.greets(FIRE, "Keel"), /^Error: Fireworks can't run on this computer: OpenCode 2\.4\.3 couldn't be fetched: .*[^.]\. It is being tried again now\.$/);
  assert.equal(w.store.bots.length, 0);
  await until(() => w.apis.tools().every((x) => !x.why), "OpenCode to be there", 3000);
  assert.equal((await w.greets(FIRE, "Keel")).name, "Keel");
});

test("While OpenCode isn't there yet, or couldn't be fetched, the server says so and a bot that needs it says it in words", { timeout: 60_000 }, async (t) => {
  const up = await api();
  t.after(up.close);
  const w = await world(t, { fetched: false });
  await w.call("server.setModels", gives(up.url));
  assert.deepEqual((await w.facts()).models!.map((m) => m.why), ["fetching", "fetching"]);
  await until(() => w.apis.tools().every((x) => x.why === "failed"), "the fetch to fail", 3000);
  assert.match((await w.facts()).models![0].detail!, /^OpenCode 2\.4\.3 couldn't be fetched/);
  assert.equal(w.provider("opencode.api-fire")?.available, false);
  await assert.rejects(w.make(FIRE), /^Error: Fireworks can't run on this computer: OpenCode/);
  assert.equal(up.got.length, 0);
});

test("A key its service turned away is said on the server, in the bot's chat without the service's words, and is over with another key", { timeout: 60_000 }, async (t) => {
  const up = await api();
  t.after(up.close);
  const w = await world(t);
  await give(w, gives(up.url, { opencodeGo: false }));
  up.refuses.add(FIRE_KEY);
  const keel = await w.make(FIRE);
  assert.equal(await w.say(keel), "Fireworks refused its key. Check it in Settings, Agent tools.");
  assert.deepEqual((await w.facts()).models!.map((m) => m.why), ["refused"]);
  await give(w, gives(up.url, { opencodeGo: false, keys: { "endpoint.api-fire": "fw-good-key-0987654321" } }));
  assert.deepEqual((await w.facts()).models!.map((m) => m.why), [undefined]);
  assert.equal(await w.say(keel), "Hello from the model.");
  // A real key a tool or a service prints anyway is hidden in what is shown and logged.
  assert.ok(!w.vault.hide(`it said ${FIRE_KEY} and fw-good-key-0987654321`).includes("key-"));
});

test("A server whose OpenCode couldn't list Go's models is asked again by itself, and at once as the Mac gives it the same again", { timeout: 60_000 }, async (t) => {
  for (const how of ["by itself", "given again"] as const) {
    const root = temp("golist");
    const home = join(root, ".liner-server");
    const program = binIn(join(home, "runners"), "opencode");
    mkdirSync(join(program, ".."), { recursive: true });
    // No way out to the internet while `offline` is there: the list fails, as on a computer that has only just started.
    writeFileSync(program, `#!/bin/sh\ncase "$1" in\n--version) echo "2.4.3";;\nmodels) echo x >> "${root}/asked"; if [ -f "${root}/offline" ]; then echo "fetch failed" >&2; exit 1; fi; echo "opencode-go/glm-5.4";;\nesac\n`, { mode: 0o755 });
    writeFileSync(join(root, "offline"), "");
    const apis = new ServerApis({ home, env: { PATH: "/usr/bin:/bin", HOME: root }, keys: new Map(), goAgainMs: how === "by itself" ? { first: 40, most: 100 } : { first: 60_000, most: 60_000 } });
    t.after(() => apis.stop());
    await apis.start();
    const go: ServerModels = { endpoints: [], keys: { "opencode-go": GO_REAL }, opencodeGo: true, keepKeys: true };
    apis.set(go);
    await until(() => apis.tools()[0].why === "failed", "the first ask to fail", 1500);
    assert.match(apis.tools()[0].detail!, /fetch failed/);
    rmSync(join(root, "offline"));
    if (how === "given again") {
      await tick(200);
      assert.equal(apis.tools()[0].why, "failed", "its own next ask is a while off");
      apis.set(go);
      assert.equal(apis.tools()[0].why, "fetching", "asked, and said so");
    }
    await until(() => !apis.tools()[0].why, `Go to run there, ${how}`, 1500);
    // Once it said them it is left alone.
    const asked = readFileSync(join(root, "asked"), "utf8").length;
    apis.set(go);
    await tick(300);
    assert.equal(readFileSync(join(root, "asked"), "utf8").length, asked);
    apis.stop();
  }
});

test("A bot on an endpoint in Settings or on Go may move to a server, one on another model of OpenCode's may not, and its other models are named for what goes along", async () => {
  const f = fake();
  try {
    const e = boot();
    e.store.setSettings({ endpoints: [...gives("https://api.fire.invalid").endpoints, { id: "api-lm", label: "LM Studio", url: "http://127.0.0.1:1234/v1", protocol: "chat", models: ["qwen"] }] });
    const bot = await makeBot(e);
    const on = async (agent: string) => (e.store.putBot({ ...e.store.bot(bot.id), agent }), e.bots.move.plan({ botId: bot.id, server: true }));
    for (const agent of [FIRE, GO, "@claude:claude-opus-5-5"]) assert.equal((await on(agent)).can, true, agent);
    for (const agent of ["@opencode:zen/a", "@opencode:default", "@opencode.api-gone:x", "@opencode.voucher:x"]) assert.match((await on(agent)).why ?? "", /a server has only Claude Code, Codex, OpenCode Go and the API endpoints in Settings/, agent);
    // One on this Mac itself: a server would find nothing at that address, or something else.
    assert.equal((await on("@opencode.api-lm:qwen")).why, "Keel thinks with LM Studio, which runs on this Mac itself, where a server can't reach it. Give it another model first, then move it.");
    e.store.putBot({ ...e.store.bot(bot.id), agent: FIRE, backup: GO, work: { agent: "@claude:claude-opus-5-5" } });
    assert.deepEqual(e.bots.move.uses({ ids: [bot.id, "b_other"] }), [{ id: bot.id, agent: FIRE, also: [GO, "@claude:claude-opus-5-5"] }]);
  } finally {
    f.restore();
  }
});

test("A server asks for Go's plan through the relay, so a bot there leaves the person their part of it", { timeout: 60_000 }, async (t) => {
  const up = await api();
  t.after(up.close);
  const w = await world(t, { goApi: `${up.url}/go` });
  await give(w, gives(up.url));
  const said = await providers.opencode.limits!(w.env, w.home, {});
  assert.deepEqual([said?.plan, said?.models, said?.windows.map((x) => x.usedPercent)], ["Go", "opencode-go", [40, 12]]);
  assert.equal(up.got.findLast((g) => g.url === "/go/usage")!.headers.authorization, `Bearer ${GO_REAL}`);
});
