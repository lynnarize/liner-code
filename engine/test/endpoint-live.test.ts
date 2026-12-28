/*
  An API endpoint that changes under a session that is open: a key put right, added or taken away, another address, a model taken out
  of its list. The session goes on, resuming, with what Settings says now. And a model that is in no list still runs. Run with
  `node --test engine/test/endpoint-live.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, Endpoint, Thread } from "../../contracts/src/index.ts";
import { endpointKey } from "../../contracts/src/index.ts";
import { KEY_VAR, type OpenOptions, type WakeTurn } from "../src/providers/types.ts";
import { providers, syncProviders } from "../src/runtime.ts";
import { defaultSettings } from "../src/store.ts";
import { addProject, boot, face, fake, repo, until } from "./bots-stand-in.ts";

const FW: Endpoint = { id: "api-fw", label: "Fireworks", url: "https://api.fireworks.ai/inference", protocol: "anthropic", models: ["m-1", "m-2"] };
const KEY = endpointKey(FW.id);

/** The engine with OpenCode stood in for: it refuses the key "bad" and none at all as the service does, and says what each session was opened with. */
async function rig(key?: string, endpoint = FW) {
  const f = fake((_t, sink, _s, _c, o) => {
    sink.session("ses_1");
    const had = o.env[KEY_VAR];
    if (!had || had === "bad") sink.error("The API key you provided is invalid.", { status: 401 });
    else sink.text(`Here, with ${had}.`);
  });
  const was = providers.opencode;
  const stood = providers.claude;
  const closed: OpenOptions[] = [];
  providers.opencode = { ...stood, id: "opencode", detect: async (env) => ({ ...(await stood.detect(env)), id: "opencode", label: "OpenCode", models: [] }), open: (o) => ({ ...stood.open(o), close: () => void closed.push(o) }) };
  const e = boot(realpathSync(mkdtempSync(join(tmpdir(), "lc-live-"))));
  if (key) e.runtime.keys.set(KEY, key);
  await e.call("settings.save", { endpoints: [endpoint] });
  const p = await addProject(e, await repo());
  const make = (model = "m-1", o: Partial<Thread> = {}) => e.call<Thread>("thread.create", { projectId: p.id, agent: `@opencode.api-fw:${model}`, access: "ask", review: false, ...o });
  const turn = async (id: string, text = "hello") => {
    const n = e.store.thread(id).turns;
    await e.call("thread.send", { id, text });
    await until(() => e.store.thread(id).turns > n && !e.runtime.isRunning(id), "the turn");
    const last = f.opened.at(-1)!;
    return { status: e.store.thread(id).status, problem: e.store.thread(id).problem?.message, key: last.env[KEY_VAR], resume: last.resume, opened: f.opened.length };
  };
  const setKey = (k: string | null) => e.call("keys.set", { provider: KEY, key: k });
  return { e, f, make, turn, setKey, closed, project: p.id, done: () => (f.restore(), (providers.opencode = was), syncProviders(defaultSettings)) };
}

test("A key put right in Settings reaches the very session the wrong one stopped, which picks its conversation up", async () => {
  const r = await rig("bad");
  try {
    const { id } = await r.make();
    const first = await r.turn(id);
    assert.deepEqual([first.status, first.problem], ["error", "Fireworks refused its key. Check it in Settings, Agent tools."]);
    await r.setKey("good");
    assert.deepEqual(await r.turn(id), { status: "done", problem: undefined, key: "good", resume: "ses_1", opened: 2 });
    assert.equal(r.closed.length, 1, "the one with the old key is closed");
    assert.equal((await r.turn(id)).opened, 2, "and with nothing changed it stays open");
    // Taken away, it is not used again by a session that still had it.
    await r.setKey(null);
    const without = await r.turn(id);
    assert.deepEqual([without.status, without.key, without.problem], ["error", undefined, "Liner Code has no key for Fireworks here. Add it again in Settings, Agent tools."]);
    // Added again.
    await r.setKey("good-2");
    assert.deepEqual([(await r.turn(id)).key, r.e.store.thread(id).status], ["good-2", "done"]);
  } finally {
    r.done();
  }
});

test("A bot whose key was refused answers in the same chat once the key is put right", async () => {
  const r = await rig("bad");
  try {
    const bot = await r.e.call<Bot>("bots.create", { name: "Keel", face, agent: "@opencode.api-fw:m-1", job: "Looks after things." });
    assert.equal((await r.turn(bot.threadId)).status, "error");
    await r.setKey("good");
    const next = await r.turn(bot.threadId);
    assert.deepEqual([next.status, next.key], ["done", "good"]);
    assert.equal(r.f.opened.at(-1)!.chat, true);
  } finally {
    r.done();
  }
});

test("Another address, or another size for its model, reaches an open session too, and a change to other models of the list leaves it open", async () => {
  const r = await rig("good");
  const at = () => (JSON.parse(String(r.f.opened.at(-1)!.env.OPENCODE_CONFIG_CONTENT)) as { provider: { liner_api_fw: { options: { baseURL: string }; models: Record<string, { limit: { context: number } }> } } }).provider.liner_api_fw;
  try {
    const { id } = await r.make();
    await r.turn(id);
    await r.e.call("settings.save", { endpoints: [{ ...FW, models: ["m-1", "m-3"], label: "Fireworks AI" }] });
    assert.equal((await r.turn(id)).opened, 1, "nothing of what it runs on changed");
    await r.e.call("settings.save", { endpoints: [{ ...FW, url: "https://eu.example.com/inference" }] });
    assert.deepEqual([(await r.turn(id)).opened, at().options.baseURL], [2, "https://eu.example.com/inference/v1"]);
    await r.e.call("settings.save", { endpoints: [{ ...FW, url: "https://eu.example.com/inference", limits: { "m-1": { context: 60_000 } } }] });
    assert.deepEqual([(await r.turn(id)).opened, at().models["m-1"].limit.context], [3, 60_000]);
    // Removed: it says so, rather than going on with a key that was taken away with it.
    await r.e.call("settings.save", { endpoints: [] });
    const gone = await r.turn(id);
    assert.deepEqual([gone.status, gone.opened], ["error", 3]);
    assert.match(gone.problem ?? "", /isn't here any more/);
  } finally {
    r.done();
  }
});

test("A model in no list runs all the same: one you added by hand, and one a session is on that was taken out since", async () => {
  const r = await rig("good");
  const named = () => Object.keys((JSON.parse(String(r.f.opened.at(-1)!.env.OPENCODE_CONFIG_CONTENT)) as { provider: { liner_api_fw: { models: object } } }).provider.liner_api_fw.models);
  try {
    await r.e.call("settings.save", { customModels: [{ provider: "opencode.api-fw", id: "m-by-hand" }] });
    await r.turn((await r.make("m-by-hand")).id);
    assert.deepEqual([r.f.opened.at(-1)!.model, named()], ["liner_api_fw/m-by-hand", ["m-1", "m-2", "m-by-hand"]], "OpenCode runs only what its settings name");
    const { id } = await r.make("m-1");
    await r.e.call("settings.save", { endpoints: [{ ...FW, models: ["m-2"] }] });
    await r.turn(id);
    assert.deepEqual([r.f.opened.at(-1)!.model, named()], ["liner_api_fw/m-1", ["m-2", "m-1"]]);
  } finally {
    r.done();
  }
});

test("A session about to carry on by itself with a key that was replaced is stopped, and says it was the key", async () => {
  const r = await rig("good");
  try {
    const { id } = await r.make();
    await r.turn(id);
    let cancelled = false;
    const w: WakeTurn = { pending: () => !cancelled, cancel: () => void (cancelled = true), run: async () => assert.fail("it ran with the old key") };
    await r.setKey("good-2");
    r.f.opened.at(-1)!.wake!(w);
    await until(() => cancelled, "it to be stopped");
    const said = r.e.store.timeline(id).findLast((x) => x.kind === "notice");
    assert.match(said?.kind === "notice" ? said.text : "", /Its API endpoint's key or address changed, so Liner Code stopped it there\. Send a message to go on\.$/);
  } finally {
    r.done();
  }
});
