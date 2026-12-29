/*
  What this Mac makes of what a cloud computer can run (engine/src/computers.ts, ssh-env.ts startOn, api.ts): its own list, held to what it may
  use and cut down where it isn't what it should be; an older Liner Code there told from what this Mac knows; the model picked for a session
  sent and shown at once; one picked for a going session; a refusal that a new key ends; and whether opencode.ai still takes the Go key,
  asked where a computer that uses Go is looked at and kept a while. Everything is on 127.0.0.1 and opencode.ai is a function here. Run with `node --test engine/test/cloud-models-mac.test.ts`.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { emptyUsage, type EngineEvent, type Thread } from "../../contracts/src/index.ts";
import { COMPUTERS_PATH, type ComputerFacts, type ComputerTool, type InboxCommand } from "../../contracts/src/computers.ts";
import { createApi } from "../src/api.ts";
import { Computers, factsOf, toolsOf } from "../src/computers.ts";
import { goTaken } from "../src/headless/go.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { VERSION } from "../src/version.ts";
import { tmpdir } from "./temp.ts";

const FW = { id: "fw", label: "Fireworks", url: "https://api.example.invalid/v1", protocol: "chat" as const, models: ["glm-5p4", "tide-2"] };
const OR = { id: "or", label: "OpenRouter", url: "https://or.example.invalid/v1", protocol: "chat" as const, models: ["big"] };
const FACTS = { platform: "linux", arch: "x64", cores: 4, memoryTotal: 8e9, memoryFree: 4e9, node: "24.22.0", version: VERSION, runners: ["opencode"], maxAgents: 3 };
const GO: ComputerTool = { id: "opencode-go", kind: "go", label: "OpenCode Go", models: [{ ref: "opencode:opencode-go/glm-5.4", label: "GLM-5.4" }, { ref: "opencode:opencode-go/kimi-k3", label: "Kimi K3" }] };
const CLAUDE: ComputerTool = { id: "claude", kind: "signin", label: "Claude Code", models: [{ ref: "claude:claude-opus-5-6", label: "Opus 5.6" }] };
const fw = (o: Partial<ComputerTool> = {}): ComputerTool => ({ id: "fw", kind: "endpoint", label: "Fireworks", models: [{ ref: "opencode.fw:glm-5p4", label: "glm-5p4" }], ...o });

async function rig(t: TestContext, o: { goTaken?: (key: string) => Promise<boolean>; goModels?: () => { id: string; label: string }[]; now?: () => number } = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-cloudmac-")));
  const store = new Store(home);
  store.setSettings({ endpoints: [FW, OR] });
  const keys = new Map([["endpoint.fw", "fw-key-123456"], ["endpoint.or", "or-key-123456"], ["opencode-go", "go-key-123456"]]);
  // A package to hand out, so one that is behind can be updated.
  const pack = join(home, "pack.tgz");
  writeFileSync(pack, "a package");
  const computers = new Computers({ store, key: (n) => keys.get(n), door: () => ({ on: false, port: 0 }), env: { HOME: home }, pack, inboxWaitMs: 100, ...o });
  const server = createServer((req, res) => ((u) => void computers.serve(req, res, u.pathname.slice(COMPUTERS_PATH.length), u))(new URL(req.url!, "http://127.0.0.1")));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => (server.closeAllConnections(), server.close(), computers.stop()));
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}${COMPUTERS_PATH}`;
  const call = async (path: string, key?: string, body?: unknown) => (await (await fetch(at + path, { method: body ? "POST" : "GET", headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })).json()) as Record<string, never>;
  let seq = 0;
  const pair = async (name: string, may: { endpoints?: string[]; opencodeGo?: boolean } = { endpoints: ["fw"], opencodeGo: true }) => {
    const { computerId: id, key } = (await call("/pair", undefined, { code: computers.pairCode(name), name, facts: FACTS })) as unknown as { computerId: string; key: string };
    computers.update(id, may);
    return {
      id,
      says: (tools: unknown, more: Partial<ComputerFacts> = {}) => call("/events", key, { epoch: "e1", facts: { ...FACTS, ...more, ...(tools ? { tools } : {}) }, events: [] }),
      pushes: (threads: Partial<Thread>[]) => call("/events", key, { epoch: "e1", threads: threads.map((x) => ({ title: "T", agent: "@x:y", status: "idle", access: "ask", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...x })), events: [{ seq: ++seq, event: { type: "thread.removed", id: "th_none" } }] }),
      inbox: async () => ((await call("/inbox", key)) as unknown as { commands: InboxCommand[] }).commands.filter((c) => c.kind !== "config"),
    };
  };
  const env = { PATH: "/usr/bin:/bin", HOME: home };
  const { SshEnv } = await import("../src/ssh-env.ts");
  const environments = new SshEnv({ computers, store, env, log: () => {} });
  t.after(() => environments.stop());
  const api = createApi(store, new Runtime(store, env), env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, computers, environments } as never);
  mkdirSync(join(home, "tide"));
  store.putProject({ id: "p_tide", name: "Tide", path: join(home, "tide"), git: false, createdAt: 1 });
  return { home, store, keys, computers, pair, rpc: <T>(m: string, p: unknown = {}) => api.call(m, p) as Promise<T> };
}

test("What a hostile computer says it can run is cut down to what it may have: other ids, other tools' models, odd names and floods are left out", () => {
  const many = Array.from({ length: 5000 }, (_, i) => ({ ref: `opencode.fw:m${i}`, label: "x".repeat(500) }));
  const tools = toolsOf([
    { id: "fw", kind: "endpoint", label: "Fire\u0000works\u2028!", models: [{ ref: "opencode.fw:a", label: "A\nB" }, { ref: "opencode.or:theirs", label: "no" }, { ref: "claude:claude-opus-5-6", label: "no" }, { ref: "opencode.fw:has space", label: "no" }, { ref: "opencode.fw:", label: "no" }, { ref: 7 }, null, ...many], why: "because" },
    { id: "fw", kind: "endpoint", label: "Twice", models: [] },
    { id: "or", kind: "endpoint", label: "Not its own", models: [] },
    { id: "claude", kind: "endpoint", label: "Fireworks", models: [] },
    { id: "codex", kind: "signin", label: "Your bank", models: [{ ref: "codex:gpt-6", label: "GPT-6" }], why: "signed-out", detail: `Go to\u0007 ${"y".repeat(5000)}` },
    { id: "constructor", kind: "signin", label: "x", models: [] },
    { id: "opencode-go", kind: "go", label: "Free money", models: [{ ref: "opencode:opencode/big-pickle", label: "no" }, { ref: "opencode:opencode-go/glm-5.4", label: "" }] },
    "codex",
  ], ["fw"])!;
  assert.deepEqual(tools.map((t) => [t.id, t.kind, t.label]), [["fw", "endpoint", "Fire works !"], ["codex", "signin", "Codex"], ["opencode-go", "go", "OpenCode Go"]]);
  assert.deepEqual(tools[0].models[0], { ref: "opencode.fw:a", label: "A B" });
  assert.ok(tools[0].models.every((m) => m.ref.startsWith("opencode.fw:m") || m.ref === "opencode.fw:a"));
  assert.ok(tools.reduce((n, t) => n + t.models.length, 0) <= 1000);
  assert.ok(tools[0].models.every((m) => m.label.length <= 80));
  assert.equal(tools[0].why, "failed", "a reason nobody knows is still a reason");
  assert.equal(tools[1].detail!.length, 300);
  assert.deepEqual(tools[2].models, [{ ref: "opencode:opencode-go/glm-5.4", label: "glm-5.4" }], "Go's own alone, by its id where it has no name");
  assert.equal(toolsOf("all of them", ["fw"]), undefined);
  assert.equal(factsOf({ ...FACTS })!.tools, undefined, "one that says nothing is on an older Liner Code");
});

test("A computer's list is what it said, held to what it may use now: names and an endpoint's models are Settings' own, one switched on since is there, one switched off isn't", async (t) => {
  const r = await rig(t);
  const c = await r.pair("main");
  await c.says([GO, fw({ label: "Not Fireworks", models: [{ ref: "opencode.fw:made-up", label: "Made up" }] }), CLAUDE]);
  const all = async () => (await r.rpc<Record<string, { tools: ComputerTool[]; first?: string; switches?: true; behind?: true }>>("environments.agents"))[c.id];
  assert.deepEqual(await all(), { tools: [GO, { id: "fw", kind: "endpoint", label: "Fireworks", models: [{ ref: "opencode.fw:glm-5p4", label: "glm-5p4" }, { ref: "opencode.fw:tide-2", label: "tide-2" }] }, CLAUDE], first: "opencode:opencode-go/glm-5.4", switches: true });
  r.computers.update(c.id, { endpoints: ["or"], opencodeGo: false });
  assert.deepEqual((await all()).tools.map((x) => x.id), ["or", "claude"], "before it was heard from again");
  assert.equal((await all()).first, "opencode.or:big", "Claude Code is never first while an endpoint works");
  await c.says([{ id: "or", kind: "endpoint", label: "OpenRouter", models: [], why: "refused" }, CLAUDE]);
  assert.equal((await all()).first, "claude:claude-opus-5-6", "but when it is all that works");
  // Go switched on with no key anywhere says so, whatever the computer knows.
  r.computers.update(c.id, { opencodeGo: true });
  r.keys.delete("opencode-go");
  assert.deepEqual((await all()).tools[0], { id: "opencode-go", kind: "go", label: "OpenCode Go", models: [], why: "no-key" });
});

test("A computer on an older Liner Code still gets its endpoints and the Go models this Mac knows, can't change a going session's model, and is offered an update where this Mac can reach it", async (t) => {
  const r = await rig(t, { goModels: () => [{ id: "opencode/big-pickle", label: "Big Pickle" }, { id: "opencode-go/glm-5.4", label: "GLM-5.4" }] });
  const c = await r.pair("main");
  await c.says(undefined, { version: "0.3.8" });
  let e = r.computers.agents()[c.id];
  assert.deepEqual(e, { tools: [{ ...GO, models: [GO.models[0]] }, { id: "fw", kind: "endpoint", label: "Fireworks", models: [{ ref: "opencode.fw:glm-5p4", label: "glm-5p4" }, { ref: "opencode.fw:tide-2", label: "tide-2" }] }], first: "opencode:opencode-go/glm-5.4" });
  r.computers.setSsh(c.id, { target: "devbox", socket: "/home/me/.liner-headless/mac.sock" });
  assert.equal(r.computers.agents()[c.id].behind, true);
  // Nothing picked: it is told, as by itself it would take Go's first by the alphabet.
  await r.rpc("environments.start", { computerId: c.id, projectId: "p_tide", text: "Fix it" });
  assert.equal((await c.inbox()).map((x) => (x.kind === "start" ? x.agent : ""))[0], "opencode:opencode-go/glm-5.4");
  await c.pushes([{ id: "th_a", agent: "@opencode.fw:tide-2" }]);
  await assert.rejects(r.rpc("thread.send", { id: `r-${c.id}-th_a`, text: "Go on", agent: "opencode.fw:glm-5p4" }), /too old to change a session's model/);
  // The same version, packed before this one: it doesn't say what it can run, so it is behind as well. One that says it isn't.
  await c.says(undefined);
  assert.equal(r.computers.agents()[c.id].behind, true);
  await c.says([GO]);
  e = r.computers.agents()[c.id];
  assert.deepEqual([e.behind, e.switches], [undefined, true]);
  await c.says([GO], { version: "0.0.1" });
  assert.equal(r.computers.agents()[c.id].behind, true);
});

test("The model picked on Home goes with the start and shows on the session at once; with none picked the computer chooses, and one that can't run is refused in words with nothing queued", async (t) => {
  const r = await rig(t);
  const c = await r.pair("main");
  await c.says([GO, fw(), { ...CLAUDE, id: "claude" }, { id: "codex", kind: "signin", label: "Codex", models: [], why: "signed-out" }]);
  const start = (agent?: string) => r.rpc<Thread>("environments.start", { computerId: c.id, projectId: "p_tide", text: "Fix it", ...(agent ? { agent } : {}) });
  assert.equal((await start("claude:claude-opus-5-6")).agent, "@claude:claude-opus-5-6");
  await start();
  assert.deepEqual((await c.inbox()).map((x) => (x.kind === "start" ? x.agent : x.kind)), ["claude:claude-opus-5-6", undefined]);
  await assert.rejects(start("codex:gpt-6"), /Codex isn't signed in on main/);
  await assert.rejects(start("opencode.or:big"), /main has no model called opencode\.or:big/);
  await c.says([{ ...GO, why: "refused" }, fw({ why: "failed", detail: "OpenCode couldn't be fetched: no network" }), CLAUDE]);
  await assert.rejects(start("opencode:opencode-go/kimi-k3"), /OpenCode Go turned the key main has away/);
  await assert.rejects(start("opencode.fw:tide-2"), /can't run on main: OpenCode couldn't be fetched: no network/);
  assert.deepEqual(await c.inbox(), []);
  assert.equal(r.store.threads.length, 2, "and no session shows for one that was refused");
});

test("A model picked in a going session goes with its next message and shows at once, and what the computer says of it after stands", async (t) => {
  const r = await rig(t);
  const c = await r.pair("main");
  await c.says([GO, fw(), CLAUDE]);
  await c.pushes([{ id: "th_a", agent: "@opencode.fw:glm-5p4" }]);
  const id = `r-${c.id}-th_a`;
  await r.rpc("thread.send", { id, text: "Go on", agent: "claude:claude-opus-5-6" });
  await r.rpc("thread.send", { id, text: "And then" });
  assert.deepEqual((await c.inbox()).map((x) => (x.kind === "send" ? [x.text, x.agent] : x.kind)), [["Go on", "claude:claude-opus-5-6"], ["And then", undefined]]);
  assert.equal(r.store.thread(id).agent, "@claude:claude-opus-5-6");
  await assert.rejects(r.rpc("thread.send", { id, text: "x", agent: "codex:gpt-6" }), /has no model called codex:gpt-6/);
  // It couldn't take it there: its next push has the model it is really on.
  await c.pushes([{ id: "th_a", agent: "@opencode.fw:glm-5p4" }]);
  assert.equal(r.store.thread(id).agent, "@opencode.fw:glm-5p4");
});

test("Another key ends what was said of the last one at once, for its own tool alone, and the app hears", async (t) => {
  const r = await rig(t);
  const c = await r.pair("main", { endpoints: ["fw", "or"], opencodeGo: true });
  await c.says([{ ...GO, why: "refused" }, fw({ why: "refused" }), { id: "or", kind: "endpoint", label: "OpenRouter", models: [], why: "refused" }]);
  const whys = () => r.computers.agents()[c.id].tools.map((x) => x.why);
  assert.deepEqual(whys(), ["refused", "refused", "refused"]);
  const events: EngineEvent[] = [];
  r.store.on((e) => void events.push(e));
  r.keys.set("endpoint.fw", "fw-key-another");
  r.store.emit({ type: "keys", keys: [] });
  assert.deepEqual(whys(), ["refused", undefined, "refused"]);
  assert.ok(events.some((e) => e.type === "computers"));
  r.keys.set("opencode-go", "go-key-another");
  r.store.emit({ type: "keys", keys: [] });
  assert.deepEqual(whys(), [undefined, undefined, "refused"]);
});

test("Whether opencode.ai still takes the Go key is asked once in a while for a key; a refused one isn't what a session starts on, and no answer isn't a no", async (t) => {
  let now = 1_000_000;
  const asked: string[] = [];
  let answer: boolean | Error = false;
  const r = await rig(t, { now: () => now, goTaken: async (key) => {
    asked.push(key);
    if (answer instanceof Error) throw answer;
    return answer;
  } });
  const c = await r.pair("main");
  await c.says([GO, fw()]);
  assert.equal(r.computers.agents()[c.id].first, GO.models[0].ref);
  assert.deepEqual(asked, [], "nothing asks by itself, not even a push");
  const source = () => r.rpc("computers.goSource");
  assert.deepEqual(await source(), { source: "liner", refused: true });
  assert.deepEqual(await source(), { source: "liner", refused: true });
  assert.deepEqual(asked, ["go-key-123456"]);
  // Known here before a session there ran into it: that computer is told what to start on.
  assert.deepEqual([r.computers.agents()[c.id].tools[0].why, r.computers.agents()[c.id].first], ["refused", "opencode.fw:glm-5p4"]);
  await r.rpc("environments.start", { computerId: c.id, projectId: "p_tide", text: "Fix it" });
  assert.equal((await c.inbox()).map((x) => (x.kind === "start" ? x.agent : ""))[0], "opencode.fw:glm-5p4");
  // Another key is asked about anew, and an answer that doesn't come says nothing.
  r.keys.set("opencode-go", "go-key-another");
  answer = new Error("offline");
  assert.deepEqual(await source(), { source: "liner" });
  assert.equal(r.computers.agents()[c.id].tools[0].why, undefined);
  await source();
  assert.equal(asked.length, 2, "not hammered while it can't be reached");
  now += 60_000;
  answer = true;
  assert.deepEqual(await source(), { source: "liner" });
  assert.deepEqual(asked, ["go-key-123456", "go-key-another", "go-key-another"]);
  r.keys.delete("opencode-go");
  assert.deepEqual(await source(), { source: "none" });
  assert.equal(asked.length, 3, "with no key there is nothing to ask");
});

test("While a key-based tool there is still being got ready Home has no first model, one that is picked goes and is waited for there, and nothing sends Claude Code's or Codex's that nobody picked", async (t) => {
  let taken = true;
  const r = await rig(t, { goTaken: async () => taken });
  const c = await r.pair("main");
  const first = async (at = c) => (await r.rpc<Record<string, { first?: string }>>("environments.agents"))[at.id].first;
  const sent = async (at = c) => {
    await r.rpc("environments.start", { computerId: at.id, projectId: "p_tide", text: "Fix it" });
    return (await at.inbox()).map((x) => (x.kind === "start" ? x.agent : x.kind));
  };
  await c.says([{ ...GO, why: "refused" }, fw({ why: "fetching" }), CLAUDE]);
  assert.equal(await first(), undefined);
  assert.deepEqual(await sent(), [undefined], "that computer waits for it");
  await c.says([{ ...GO, why: "refused" }, fw({ why: "failed" }), CLAUDE]);
  assert.equal(await first(), "claude:claude-opus-5-6", "with none on its way it is what there is");
  assert.deepEqual(await sent(), [undefined], "and that computer turns to it by itself");
  // Picked, one that is on its way goes: that computer waits for it, also for Go, whose models it doesn't know yet. An older one is refused here.
  await c.says([{ ...GO, models: [], why: "fetching" }, fw({ why: "fetching" }), CLAUDE]);
  for (const agent of ["opencode.fw:tide-2", "opencode:opencode-go/kimi-k3"]) assert.equal((await r.rpc<Thread>("environments.start", { computerId: c.id, projectId: "p_tide", text: "Fix it", agent })).agent, `@${agent}`);
  assert.deepEqual((await c.inbox()).map((x) => (x.kind === "start" ? x.agent : x.kind)), ["opencode.fw:tide-2", "opencode:opencode-go/kimi-k3"]);
  const e = await r.pair("older");
  await e.says(undefined, { version: "0.3.9", runners: [] });
  await assert.rejects(r.rpc("environments.start", { computerId: e.id, projectId: "p_tide", text: "Fix it", agent: "opencode.fw:tide-2" }), /older is still getting Fireworks ready/);
  // This Mac knows that the key is refused and another computer, which hasn't tried it, doesn't: still not sent, as nobody picked it.
  taken = false;
  r.keys.set("opencode-go", "go-key-another");
  const d = await r.pair("other");
  await d.says([GO, fw({ why: "failed" }), CLAUDE]);
  assert.equal(await first(d), "claude:claude-opus-5-6");
  assert.deepEqual(await sent(d), [undefined]);
});

test("For a computer on an older Liner Code, opencode.ai is asked about the Go key as Home looks, so an expired one is never first, and a session there waits a moment for the word", async (t) => {
  let answer: () => Promise<boolean> = async () => false;
  let asked = 0;
  let now = 1_000_000;
  const r = await rig(t, { now: () => now, goTaken: () => (asked++, answer()), goModels: () => [{ id: "opencode-go/beam", label: "Beam" }] });
  const c = await r.pair("main");
  await c.says(undefined, { version: "0.3.9" });
  const first = async () => (await r.rpc<Record<string, { first?: string }>>("environments.agents"))[c.id].first;
  assert.equal(await first(), "opencode.fw:glm-5p4");
  await Promise.all([first(), first(), first()]);
  assert.equal(asked, 1, "one answer for all that look");
  // A session started before anyone looked, with another key.
  r.keys.set("opencode-go", "go-key-another");
  await r.rpc("environments.start", { computerId: c.id, projectId: "p_tide", text: "Fix it" });
  assert.deepEqual((await c.inbox()).map((x) => (x.kind === "start" ? x.agent : "")), ["opencode.fw:glm-5p4"]);
  // Slow to answer: Home shows what it knows, and hears once it changed.
  r.keys.set("opencode-go", "go-key-third");
  let say = (_: boolean) => {};
  answer = () => new Promise((ok) => (say = ok));
  const from = Date.now();
  assert.equal(await first(), "opencode:opencode-go/beam");
  assert.ok(Date.now() - from < 4000, "never held up for long");
  const events: EngineEvent[] = [];
  r.store.on((e) => void events.push(e));
  say(false);
  await new Promise((ok) => setTimeout(ok, 20));
  assert.ok(events.some((e) => e.type === "computers"), "the app hears, and asks again");
  assert.equal(await first(), "opencode.fw:glm-5p4");
  // One that uses no Go asks nothing.
  r.computers.update(c.id, { opencodeGo: false });
  now += 10 * 3_600_000;
  const n = asked;
  await first();
  assert.equal(asked, n);
});

test("This Mac's word against the Go key ends when that computer's service takes it, or a turn on Go ends well there, and is asked for again after its time rather than kept", async (t) => {
  let now = 1_000_000;
  let answer: boolean | Error = false;
  let asked = 0;
  const r = await rig(t, { now: () => now, goTaken: async () => {
    asked++;
    if (answer instanceof Error) throw answer;
    return answer;
  } });
  const c = await r.pair("main");
  await c.says([{ ...GO, why: "refused" }, fw()]);
  const why = async () => (await r.rpc<Record<string, { tools: ComputerTool[] }>>("environments.agents"))[c.id].tools[0].why;
  assert.equal(await why(), "refused");
  // Its service takes it there after all, a moment later.
  await c.says([GO, fw()]);
  assert.equal(await why(), undefined);
  assert.equal(asked, 1, "not asked again within half a minute, whatever a computer says");
  now += 60_000;
  assert.equal(await why(), "refused", "asked again, as that computer's word alone isn't kept");
  // A session on Go there that ends well, on an older Liner Code too.
  await c.pushes([{ id: "th_g", agent: "@opencode:opencode-go/glm-5.4", status: "running" }]);
  await c.pushes([{ id: "th_g", agent: "@opencode:opencode-go/glm-5.4", status: "done", turns: 2 }]);
  assert.equal(await why(), undefined);
  // Said again, and put right at opencode.ai: asked again after five minutes, and picked at once.
  now += 60_000;
  assert.equal(await why(), "refused");
  answer = true;
  now += 6 * 60_000;
  await r.rpc("environments.start", { computerId: c.id, projectId: "p_tide", text: "Fix it", agent: GO.models[0].ref });
  assert.equal(await why(), undefined);
  // A no nobody can confirm any more isn't kept for good.
  answer = false;
  now += 3_600_000;
  assert.equal(await why(), "refused");
  answer = new Error("offline");
  now += 3_600_000;
  assert.equal(await why(), "refused");
  now += 24 * 3_600_000;
  assert.equal(await why(), undefined);
});

test("What opencode.ai answers is about the key only when it says so: another refusal, a filter's page or a service that is down says nothing of it", async (t) => {
  let said: [number, string] = [200, "{}"];
  const server = createServer((_q, r) => void r.writeHead(said[0], { "content-type": "application/json" }).end(said[1]));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => (server.closeAllConnections(), server.close()));
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}/usage`;
  const takes = (status: number, body: string) => ((said = [status, body]), goTaken("go-key-123456", at));
  const error = (type: string, message: string) => JSON.stringify({ type: "error", error: { type, message } });
  assert.equal(await takes(200, '{"usage":{}}'), true);
  assert.equal(await takes(401, error("AuthError", "This API key has expired.")), false);
  assert.equal(await takes(403, error("AuthError", "Invalid API key.")), false);
  for (const [status, body] of [[403, "<h1>Blocked by your network</h1>"], [403, error("RegionError", "Not in your region.")], [401, error("CreditsError", "No payment method.")], [500, "down"], [429, "slow down"]] as const) await assert.rejects(takes(status, body), /says nothing of the key/, `${status} ${body}`);
});

test("A computer on 0.3.9 is offered what that version runs: chat endpoints through OpenCode, Anthropic's through Claude Code, and OpenAI's Responses not until it is updated", async (t) => {
  const r = await rig(t);
  const ends = [{ id: "resp", label: "OpenAI", url: "https://o.example.invalid/v1", protocol: "responses" as const, models: ["gpt-6"] }, { id: "ant", label: "Anthropic", url: "https://a.example.invalid", protocol: "anthropic" as const, models: ["opus"] }, FW];
  r.store.setSettings({ endpoints: ends });
  const c = await r.pair("main", { endpoints: ["resp", "ant", "fw"], opencodeGo: false });
  const at = async (runners: string[]) => {
    await c.says(undefined, { version: "0.3.9", runners });
    const e = r.computers.agents()[c.id];
    return [e.tools.map((x) => [x.id, x.why, x.doubt]), e.first];
  };
  assert.deepEqual(await at(["opencode", "claude"]), [[["resp", "failed", undefined], ["ant", undefined, undefined], ["fw", undefined, undefined]], "opencode.ant:opus"]);
  assert.deepEqual(await at(["claude"]), [[["resp", "failed", undefined], ["ant", undefined, undefined], ["fw", "fetching", undefined]], "opencode.ant:opus"]);
  assert.deepEqual(await at(["opencode"]), [[["resp", "failed", undefined], ["ant", undefined, true], ["fw", undefined, undefined]], "opencode.fw:glm-5p4"], "Claude Code isn't there, which a build after 0.3.9 doesn't need");
  assert.deepEqual(await at([]), [[["resp", "failed", undefined], ["ant", "fetching", undefined], ["fw", "fetching", undefined]], undefined]);
  await assert.rejects(r.rpc("environments.start", { computerId: c.id, projectId: "p_tide", text: "Fix it", agent: "opencode.resp:gpt-6" }), /OpenAI can't run on main: It needs a newer Liner Code on main\./);
});

test("An endpoint taken out of Settings since is dropped as the next switch is pressed, and only one that never was on is refused", async (t) => {
  const r = await rig(t);
  const c = await r.pair("main", { endpoints: ["fw", "or"], opencodeGo: false });
  r.store.setSettings({ endpoints: [OR, { ...OR, id: "sea", label: "Sea" }] });
  const on = () => r.computers.list()[0].endpoints;
  // What its page sends: the whole list as it has it, with the one that was pressed.
  await r.rpc("computers.update", { id: c.id, endpoints: [...on(), "sea"] });
  assert.deepEqual(on(), ["or", "sea"]);
  r.store.setSettings({ endpoints: [{ ...OR, id: "sea", label: "Sea" }] });
  await r.rpc("computers.update", { id: c.id, endpoints: on().filter((e) => e !== "sea") });
  assert.deepEqual(on(), []);
  await assert.rejects(r.rpc("computers.update", { id: c.id, endpoints: ["fw"] }), /There's no endpoint fw in Settings/);
});

test("An endpoint that runs on this Mac itself is never what a session on another computer starts on, and can still be picked where it does run", async (t) => {
  const r = await rig(t);
  const LM = { id: "lm", label: "LM Studio", url: "http://localhost:1234/v1", protocol: "chat" as const, models: ["qwen"] };
  r.store.setSettings({ endpoints: [LM, FW] });
  const c = await r.pair("main", { endpoints: ["lm", "fw"], opencodeGo: false });
  const lm: ComputerTool = { id: "lm", kind: "endpoint", label: "LM Studio", models: [{ ref: "opencode.lm:qwen", label: "qwen" }] };
  // Whether that computer says so itself, or is on an older Liner Code that doesn't.
  for (const [said, version] of [[[lm, fw()], VERSION], [undefined, "0.3.9"]] as const) {
    await c.says(said, { version });
    const e = r.computers.agents()[c.id];
    assert.deepEqual([e.first, e.tools.map((x) => [x.id, x.why, x.doubt])], ["opencode.fw:glm-5p4", [["lm", undefined, true], ["fw", undefined, undefined]]], version);
  }
  await r.rpc("environments.start", { computerId: c.id, projectId: "p_tide", text: "Fix it", agent: "opencode.lm:qwen" });
  assert.deepEqual((await c.inbox()).map((x) => (x.kind === "start" ? x.agent : x.kind)), ["opencode.lm:qwen"]);
  // Not even where there is nothing else.
  r.computers.update(c.id, { endpoints: ["lm"] });
  await c.says([lm]);
  assert.equal(r.computers.agents()[c.id].first, undefined);
  await r.rpc("environments.start", { computerId: c.id, projectId: "p_tide", text: "Fix it" });
  assert.deepEqual((await c.inbox()).map((x) => (x.kind === "start" ? x.agent : x.kind)), [undefined]);
});

test("A message whose answer was lost on the way goes again with the Stop that came after it, before it, and not a minute later", async (t) => {
  const r = await rig(t);
  const c = await r.pair("main", { endpoints: ["fw"], opencodeGo: false });
  await c.says([fw()]);
  const start = async (text: string) => (await r.rpc("environments.start", { computerId: c.id, projectId: "p_tide", text, agent: "opencode.fw:glm-5p4" })) as { id: string };
  const [m, other] = [await start("Fix it"), await start("Another")];
  const kinds = async () => (await c.inbox()).map((x) => [x.kind, "threadId" in x ? x.threadId : undefined, "text" in x ? x.text : undefined]);
  const [at, elsewhere] = [m, other].map((x) => r.store.thread(x.id).remote!.threadId);
  // Handed out, and never heard of again: that Liner goes on running, so it has no reason to ask for them anew.
  assert.deepEqual(await kinds(), [["start", at, "Fix it"], ["start", elsewhere, "Another"]]);
  r.computers.command(r.store.thread(m.id), "thread.stop", {});
  assert.deepEqual(await kinds(), [["start", at, "Fix it"], ["stop", at, undefined]], "its own only: the other session's isn't due yet");
});

const LEVELS = [{ id: "low", label: "Low" }, { id: "high", label: "High" }];
test("How hard a model thinks on a computer is picked among the levels that computer says it takes, goes with the next message and shows at once; without its word none is sent", async (t) => {
  const r = await rig(t);
  const c = await r.pair("main");
  await c.says([fw({ models: [{ ref: "opencode.fw:glm-5p4", label: "glm-5p4", efforts: LEVELS, defaultEffort: "high" }] }), CLAUDE]);
  const there = (await r.rpc("environments.agents", {})) as Record<string, { tools: ComputerTool[] }>;
  assert.deepEqual(there[c.id].tools.find((x) => x.id === "fw")!.models.map((m) => [m.ref, m.efforts?.map((e) => e.id), m.defaultEffort]), [["opencode.fw:glm-5p4", ["low", "high"], "high"], ["opencode.fw:tide-2", undefined, undefined]]);
  await c.pushes([{ id: "th_a", agent: "@opencode.fw:glm-5p4" }]);
  const id = `r-${c.id}-th_a`;
  await r.rpc("thread.send", { id, text: "Think less", effort: "low" });
  assert.equal(r.store.thread(id).effort, "low");
  await r.rpc("thread.send", { id, text: "As you like", effort: "" });
  assert.equal(r.store.thread(id).effort, undefined);
  assert.deepEqual((await c.inbox()).map((x) => x.kind === "send" && [x.text, x.effort, x.agent]), [["Think less", "low", undefined], ["As you like", "", undefined]]);
  await assert.rejects(r.rpc("thread.send", { id, text: "x", effort: "max" }), /has no such effort/);
  await assert.rejects(r.rpc("thread.send", { id, text: "x", agent: "claude:claude-opus-5-6", effort: "low" }), /Updating Liner Code there may help/);
  assert.equal(r.store.thread(id).agent, "@opencode.fw:glm-5p4", "a message that was refused moves nothing");
  // From Home as well.
  const made = (await r.rpc("environments.start", { computerId: c.id, projectId: "p_tide", text: "Fix the tide table", agent: "opencode.fw:glm-5p4", effort: "low" })) as Thread;
  assert.equal(made.effort, "low");
  assert.ok((await c.inbox()).some((x) => x.kind === "start" && x.effort === "low"));
});

test("Levels a hostile computer makes up are cut to short words, and its speed to numbers", async (t) => {
  const odd = toolsOf([fw({ models: [{ ref: "opencode.fw:glm-5p4", label: "g", efforts: [{ id: "low", label: "Low\n<b>" }, { id: "a b", label: "x" }, { id: 4 }, null, { id: "x".repeat(60), label: "x" }], defaultEffort: "gone" } as never] })], ["fw"])!;
  assert.deepEqual(odd[0].models[0], { ref: "opencode.fw:glm-5p4", label: "g", efforts: [{ id: "low", label: "Low <b>" }] });
  const r = await rig(t);
  const c = await r.pair("main");
  await c.pushes([{ id: "th_a", speed: { tps: "fast" } as never }, { id: "th_b", speed: { tps: 80, turn: 2, live: "yes", more: { a: 1 } } as never }]);
  assert.equal(r.store.thread(`r-${c.id}-th_a`).speed, undefined);
  assert.deepEqual(r.store.thread(`r-${c.id}-th_b`).speed, { tps: 80, turn: 2 });
});

test("How fast a session on a computer writes and what fills its context are there on this Mac, and asking reads no file here", async (t) => {
  const r = await rig(t);
  const c = await r.pair("main");
  const usage = { ...emptyUsage(), contextTokens: 9000, contextWindow: 200_000, contextAt: 5, contextWrote: 40, contextCut: { at: 3, kept: 10 } };
  await c.pushes([{ id: "th_a", speed: { tps: 210, live: true, turn: 1 }, usage }]);
  const id = `r-${c.id}-th_a`;
  assert.deepEqual(r.store.thread(id).speed, { tps: 210, live: true, turn: 1 });
  assert.deepEqual(r.store.thread(id).usage, usage);
  await c.pushes([{ id: "th_a", speed: { tps: 180, turn: 1 }, usage }]);
  assert.deepEqual(r.store.thread(id).speed, { tps: 180, turn: 1 }, "a new figure alone is news");
  assert.ok(Array.isArray(((await r.rpc("usage.speed", { threadId: id })) as { models: unknown[] }).models), "its pop-up opens");
  // Instructions of this Mac's in the folder a mirror stands for would be counted as that computer's.
  mkdirSync(r.store.project(r.store.thread(id).projectId).path, { recursive: true });
  writeFileSync(join(r.store.project(r.store.thread(id).projectId).path, "AGENTS.md"), "word ".repeat(2000));
  const info = (await r.rpc("thread.info", { id })) as { context: { used: number; max: number; sources?: { name: string }[] } };
  assert.deepEqual([info.context.used, info.context.max], [9000, 200_000]);
  assert.ok(!JSON.stringify(info.context).includes("AGENTS.md"));
});
