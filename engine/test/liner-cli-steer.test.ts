/*
  What Liner Code Cli says and takes while it works: what the session has cost, which the spending cap and Usage go by, and a message
  for the turn under way. Against a fake agent that answers as the real one does. Run with `node --test engine/test/liner-cli-steer.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { acpProvider } from "../src/providers/acp.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { fakeAgent, live, recorder, tick, type FakeAgent } from "./acp-fake-agent.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

/** It takes a message while it works (`steers`), until its turn is over: what it took is in `took`, and a Stop says how many of them went unread. */
const cli = (steers = true): FakeAgent => ({
  onRequest: `globalThis.took ??= [];
    if (m.method === "initialize") { send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} }, promptCapabilities: { image: true }, _meta: { "liner-code": { pipe: 1${steers ? ", steer: 1" : ""} } } } } }); continue; }
    if (m.method === "session/resume") { send({ id: m.id, result: {} }); continue; }
    if (m.method === "_liner-code/steer") { const on = !globalThis.full; if (on) took.push(m.params.prompt[0].text); send({ id: m.id, result: { steered: on } }); continue; }
    if (m.method === "session/cancel") { globalThis.stopped = true; continue; }`,
  prompt: `globalThis.took = []; globalThis.stopped = false;
    const said = m.params.prompt[0].text;
    const use = (amount) => up({ sessionUpdate: "usage_update", used: 100, size: 1000, cost: { amount, currency: "USD" } });
    if (said.includes("SPEND")) { use(0); use(0.4); await wait(20); use(1.25); while (!stopped) await wait(5); send({ id: m.id, result: { stopReason: "cancelled" } }); return; }
    if (said.includes("WORK")) { while (!took.length && !stopped) await wait(5); if (stopped) { send({ id: m.id, result: { stopReason: "cancelled" } }); return; } up({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Heard: " + took.join() } }); }
    if (said.includes("HANG")) { while (!stopped) await wait(5); send({ id: m.id, result: { stopReason: "cancelled", _meta: { "liner-code": { unread: took.length } } } }); return; }`,
});
const until = async (fn: () => boolean, what: string) => {
  for (let i = 0; !fn(); i++) {
    if (i > 500) assert.fail(`never: ${what}`);
    await tick();
  }
};
const asked = (f: ReturnType<typeof fakeAgent>, method: string) => f.read().filter((m) => m.method === method);
const words = (m: { params?: Record<string, unknown> }) => (m.params!.prompt as { text: string }[])[0].text;

/** A runtime with one session, `t`, on that agent. */
function rig(f: ReturnType<typeof fakeAgent>, more: Partial<Thread> = {}) {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-steer-home-")));
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-steer-dir-")), git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@acp.cli:m", status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now(), ...more } as Thread);
  const id = "acp.cli" as ProviderInfo["id"];
  providers[id] = acpProvider(id, { label: "Liner Code Cli", cmd: [f.file], login: "" });
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = [{ id, label: "Liner Code Cli", adapter: true, available: true, login: "", models: [{ id: "m", label: "M", description: "" }], modelsFrom: "builtin", supports: { approvals: true, resume: true, effort: false, plan: true } } as ProviderInfo];
  return { store, runtime, end: async () => (await runtime.shutdown(), void delete providers[id]) };
}

test("A session on Liner Code Cli stops at the spending cap while its turn still runs, and what it cost is counted", async () => {
  const f = fakeAgent(cli());
  const { store, runtime, end } = rig(f);
  store.setSettings({ capUsd: 1 });
  try {
    await runtime.send("t", "SPEND");
    await until(() => !runtime.isRunning("t"), "the cap stopped it");
    assert.equal(store.thread("t").usage.costUsd, 1.25);
    assert.ok(store.timeline("t").some((x) => x.kind === "notice" && /^Stopped: this session has spent \$1\.25, past its \$1\.00 cap/.test(x.text)));
  } finally {
    await end();
  }
});

test("A conversation of Liner Code Cli that goes on in a new process counts its first turn's cost whole", async () => {
  const f = fakeAgent({ ...cli(), prompt: `up({ sessionUpdate: "usage_update", used: 100, size: 1000, cost: { amount: 0, currency: "USD" } }); up({ sessionUpdate: "usage_update", used: 100, size: 1000, cost: { amount: 0.3, currency: "USD" } });` });
  const s = f.open({ resume: "s-1" });
  const r = recorder();
  await s.turn("Go on", r.sink, live());
  await s.close();
  assert.deepEqual(r.usages.flatMap((u) => u.costUsd ?? []), [0.3]);
});

test("A message sent to steer reaches Liner Code Cli in the turn under way, the first one too, and the message box offers it only meanwhile", async () => {
  const f = fakeAgent(cli());
  const { store, runtime, end } = rig(f);
  try {
    assert.equal(store.thread("t").steers, undefined);
    void runtime.send("t", "WORK");
    await until(() => Boolean(store.thread("t").steers), "it can be steered");
    await runtime.send("t", "use tabs", "steer");
    await until(() => !runtime.isRunning("t"), "the turn ended");
    assert.deepEqual(asked(f, "_liner-code/steer").map(words), ["use tabs"]);
    assert.equal(asked(f, "session/prompt").length, 1, "it didn't wait for a turn of its own");
    const said = store.timeline("t").flatMap((x) => (x.kind === "user" ? [[x.text, x.turn, Boolean(x.steer)]] : x.kind === "text" ? [[x.text, x.turn]] : []));
    assert.deepEqual(said, [["WORK", 1, false], ["use tabs", 1, true], ["Heard: use tabs", 1]]);
    assert.equal(store.thread("t").steers, undefined);
  } finally {
    await end();
  }
});

test("A Liner Code Cli from before it could be steered isn't asked to, and the message waits its turn", async () => {
  const f = fakeAgent(cli(false));
  const { store, runtime, end } = rig(f);
  try {
    void runtime.send("t", "WORK");
    await until(() => asked(f, "session/prompt").length === 1, "the turn runs");
    await runtime.send("t", "next", "steer");
    assert.equal(store.thread("t").steers, undefined);
    assert.deepEqual(store.thread("t").queue?.map((q) => [q.text, q.unsteered]), [["next", true]]);
    assert.equal(asked(f, "_liner-code/steer").length, 0);
    runtime.stop("t");
    await until(() => !runtime.isRunning("t"), "it stopped");
  } finally {
    await end();
  }
});

test("A message Liner Code Cli takes no more, as its turn ends, is left to go as the next one, and so is one with no turn", async () => {
  const f = fakeAgent({ ...cli(), onRequest: `globalThis.full = true; ${cli().onRequest}` });
  const s = f.open();
  const stop = new AbortController();
  const ends = s.turn("HANG", recorder().sink, stop.signal);
  await until(() => asked(f, "session/prompt").length === 1, "the turn runs");
  assert.equal(await s.steer!("too late"), false);
  stop.abort();
  assert.equal(await s.steer!("after Stop"), false);
  await ends;
  assert.equal(await s.steer!("after the turn"), false);
  assert.deepEqual(asked(f, "_liner-code/steer").map(words), ["too late"]);
  const r = recorder();
  await s.turn("Next", r.sink, live());
  await s.close();
  assert.equal(words(asked(f, "session/prompt")[1]), "Next", "a message that wasn't taken is the runtime's to send, not said here too");
});

test("Messages that Stop kept Liner Code Cli from reading go in front of the next one, once, and a picture goes as it is", async () => {
  const f = fakeAgent(cli());
  const s = f.open();
  const stop = new AbortController();
  const ends = s.turn("HANG", recorder().sink, stop.signal);
  await until(() => asked(f, "session/prompt").length === 1, "the turn runs");
  const picture = join(mkdtempSync(join(tmpdir(), "lc-steer-pic-")), "a.png");
  writeFileSync(picture, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  assert.equal(await s.steer!("use tabs", [picture]), true);
  assert.deepEqual((asked(f, "_liner-code/steer")[0].params!.prompt as { type: string; mimeType?: string }[]).map((b) => b.mimeType ?? b.type), ["text", "image/png"]);
  stop.abort();
  await ends;
  await s.turn("Next", recorder().sink, live(), [], { own: "Next" });
  await s.turn("After", recorder().sink, live(), [], { own: "After" });
  await s.close();
  const [, next, after] = asked(f, "session/prompt").map(words);
  assert.match(next, /<earlier>\nuse tabs\n<\/earlier>\n\nNext$/);
  assert.equal(after, "After");
});
