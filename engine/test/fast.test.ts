/*
  Fast: a tool's own faster way of running a model, offered only where the tool lists it, sent only while the person has it on in
  that session, and never before they were told that it is billed extra. What each tool is sent is held here with a stand-in for it;
  the same turns were run on the real Codex 0.180.0 and Claude Code 2.1.358 against a made-up API. Run with `node --test engine/test/fast.test.ts`.
*/
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { ModelInfo, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage, neverFast, runsFast } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { claude, fastRefused, sdk } from "../src/providers/claude.ts";
import { codex, codexListed, LOOK_GOOD_MS } from "../src/providers/codex.ts";
import { CodexServerSession, fastTiers, standardSpeed } from "../src/providers/codex-server.ts";
import { codexPictureArgs } from "../src/pictures-codex.ts";
import type { OpenOptions, ProviderSession, TurnSink } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { standIn, until } from "./claude-sdk-stand-in.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const TIER = { id: "priority", name: "Fast", description: "2x speed, increased usage" };
/** A sink that keeps only what the turn said to the person. */
function sink() {
  const notices: { text: string; once?: boolean }[] = [];
  const off = () => {};
  return { notices, s: { text: off, reasoning: off, tool: off, plan: off, approve: async () => ({ allow: true }), ask: async () => null, propose: async () => ({ approve: true }), usage: off, session: off, notice: (text: string, _k?: string, o?: { once?: boolean }) => notices.push({ text, ...(o?.once ? { once: true } : {}) }), error: off, limited: off } as unknown as TurnSink };
}

test("Codex's fast tier is taken from its catalog with its own words, no other tier stands in for it, and a model with none has no Fast", () => {
  assert.deepEqual(codexListed({ slug: "gpt-6.2-sol", service_tiers: [{ id: "flex", name: "Flex", description: "Slower" }, TIER] }, true).fast, { id: "priority", description: "2x speed, increased usage", cost: "plan" });
  assert.equal(codexListed({ slug: "a", service_tiers: [{ id: "flex", name: "Flex", description: "Slower" }] }, true).fast, undefined);
  assert.equal(codexListed({ slug: "b", service_tiers: [] }, true).fast, undefined);
  assert.equal("fast" in codexListed({ slug: "c" }, true), false, "a Codex too old to list tiers has no switch");
});

test("What Codex's Fast costs goes by the sign-in and Codex's own words: the plan faster, no more than usual, or billed extra", () => {
  const cost = (description: string, plan: boolean) => codexListed({ slug: "m", service_tiers: [{ ...TIER, description }] }, plan).fast?.cost;
  assert.equal(cost("2x speed, increased usage", true), "plan");
  assert.equal(cost("1.5x speed", true), "none", "a tier that says it uses no more isn't said to");
  assert.equal(cost("", true), "plan", "one that says nothing isn't said to be free");
  assert.equal(cost("1.5x speed", false), "extra", "an API key pays the tier's own price, whatever its words say");
  assert.equal(codexListed({ slug: "m", service_tiers: [TIER] }).fast?.cost, "extra", "a sign-in nobody knows counts as billed extra");
});

test("Codex signed in with ChatGPT uses the plan, and with an API key bills extra, by its own status command", async () => {
  const look = async (says: string) => {
    const bin = mkdtempSync(join(tmpdir(), "lc-fast-bin-"));
    writeFileSync(join(bin, "models.json"), JSON.stringify({ models: [{ slug: "gpt-6.2-sol", visibility: "list", priority: 1, service_tiers: [TIER] }] }));
    writeFileSync(join(bin, "codex"), `#!/bin/sh\ncase "$1" in debug) cat ${JSON.stringify(join(bin, "models.json"))};; login) echo ${JSON.stringify(says)};; --version) echo "codex-cli 0.180.0";; esac\nexit 0\n`);
    chmodSync(join(bin, "codex"), 0o755);
    return (await codex.detect({ PATH: `${bin}:/bin:/usr/bin`, HOME: bin, CODEX_HOME: bin } as NodeJS.ProcessEnv)).models[0].fast;
  };
  assert.equal((await look("Logged in using ChatGPT"))?.cost, "plan");
  assert.equal((await look("Logged in using an API key - sk-***"))?.cost, "extra");
  assert.equal(fastTiers.get("gpt-6.2-sol"), "priority");
});

/**
  A Codex app server that keeps a thread's tier as the real one does (0.180.0): `opens` is what it has as it starts or resumes with nothing said of
  it (config.toml's, or kept from before), a turn, a start, a resume and a settings update each set it, and a compaction runs at what it is.
  It writes down all it is sent, and what each turn and compaction ran at. `old`: it knows no settings update.
*/
function fakeCodex(opens: string | null = null, o: { old?: boolean; busy?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "lc-fast-codex-"));
  const file = join(dir, "codex");
  writeFileSync(file, `#!/usr/bin/env node
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
const said = (p, now) => (p.serviceTier === undefined ? now : p.serviceTier === "default" ? null : p.serviceTier);
let tier = ${JSON.stringify(opens)};
const ran = (what) => fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ method: "ran", params: what + " " + (tier || "standard") }) + "\\n");
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    fs.appendFileSync(process.env.FAKE_LOG, line + "\\n");
    if (m.method === "initialize") send({ id: m.id, result: {} });
    else if (m.method === "thread/start" || m.method === "thread/resume") (tier = said(m.params, tier)), send({ id: m.id, result: { thread: { id: "root" }, serviceTier: tier || "default" } });
    else if (m.method === "thread/settings/update") ${o.old ? 'send({ id: m.id, error: { code: -32601, message: "unknown method" } })' : "(tier = said(m.params, tier)), send({ id: m.id, result: {} })"};
    else if (m.method === "thread/backgroundTerminals/list") send({ id: m.id, result: { data: ${o.busy ? "[{}]" : "[]"} } });
    else if (m.method === "thread/compact/start") {
      ran("compact");
      send({ id: m.id, result: {} });
      send({ method: "turn/started", params: { threadId: "root", turn: { id: "c1" } } });
      send({ method: "turn/completed", params: { threadId: "root", turn: { id: "c1", status: "completed", items: [] } } });
    } else if (m.method === "turn/start") {
      tier = said(m.params, tier);
      ran("turn");
      send({ id: m.id, result: { turn: { id: "t1" } } });
      send({ method: "turn/completed", params: { threadId: "root", turn: { id: "t1", status: "completed", items: [] } } });
    } else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`, { mode: 0o755 });
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  const read = (method: string) => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((m) => m.method === method).map((m) => m.params);
  const env = { ...process.env, LINER_BIN_CODEX: file, FAKE_LOG: log, CODEX_HOME: dir };
  const open = (o: Partial<OpenOptions>) => new CodexServerSession({ cwd: mkdtempSync(join(tmpdir(), "lc-fast-cwd-")), model: "gpt-6.2-sol", effort: "", access: "edits", soul: "", guard: true, env, ...o } as OpenOptions);
  /** What each turn said of the tier: "none said" when it said nothing at all. */
  const tiers = () => read("turn/start").map((p) => ("serviceTier" in p ? p.serviceTier : "none said"));
  /** What each turn and compaction ran at. */
  const ran = () => read("ran");
  return { open, read, tiers, ran };
}
const say = (s: ProviderSession, text = "Fix the tide chart") => s.turn(text, sink().s, new AbortController().signal);

test("Codex is sent the fast tier with each turn while Fast is on, and told to take it off once before the next", async () => {
  fastTiers.set("gpt-6.2-sol", "priority");
  const f = fakeCodex();
  const s = f.open({});
  const set = (fast?: string, model = "gpt-6.2-sol") => s.update!({ model, effort: "", access: "edits", fast });
  await say(s);
  assert.equal(await set("priority"), true, "taken in place, for the next turn");
  await say(s);
  await say(s);
  await set(undefined);
  await say(s);
  await say(s);
  s.close();
  // Codex keeps the tier a turn asked for, so saying nothing would go on at it (seen on 0.180.0).
  assert.deepEqual(f.ran(), ["turn standard", "turn priority", "turn priority", "turn standard", "turn standard"]);
  assert.deepEqual(f.read("thread/settings/update").map((p) => p.serviceTier), [null]);
  assert.equal(f.read("thread/start")[0].serviceTier, null, "a session without Fast opens at whatever config.toml sets");
});

test("Codex on a model without Fast isn't sent the last model's tier, and one opened with Fast on has it from the start", async () => {
  fastTiers.set("gpt-6.2-sol", "priority");
  const f = fakeCodex();
  const s = f.open({ fast: "priority" });
  await say(s);
  await s.update!({ model: "plain-model", effort: "", access: "edits", fast: undefined });
  await say(s);
  s.close();
  assert.equal(f.read("thread/start")[0].serviceTier, "priority");
  assert.deepEqual(f.ran(), ["turn priority", "turn standard"]);
});

test("A fast tier set in Codex's own config, or kept from before a restart, is off while Fast is off here, a compaction first of all too", async () => {
  fastTiers.set("gpt-6.2-sol", "priority");
  for (const o of [{ sidekick: true }, { resume: "root" }, { resume: "root", model: "plain-model" }] as Partial<OpenOptions>[]) {
    const f = fakeCodex("priority");
    const s = f.open(o);
    if (!o.sidekick) await say(s, "/compact");
    await say(s);
    s.close();
    assert.deepEqual(f.ran(), o.sidekick ? ["turn standard"] : ["compact standard", "turn standard"], JSON.stringify(o));
  }
  // A Codex that lists no tiers has no switch here, so the person's own setting stands.
  const had = [...fastTiers];
  fastTiers.clear();
  try {
    const old = fakeCodex("priority");
    const o = old.open({ model: "never-listed" });
    await say(o);
    o.close();
    assert.equal("serviceTier" in old.read("thread/start")[0], false);
    assert.deepEqual(old.tiers(), ["none said"]);
  } finally {
    for (const [k, v] of had) fastTiers.set(k, v);
  }
});

test("A /compact sent right after Fast was switched off runs at standard speed, as Codex would go on at the tier it was last given", async () => {
  fastTiers.set("gpt-6.2-sol", "priority");
  const f = fakeCodex();
  const s = f.open({ fast: "priority" });
  await say(s);
  await s.update!({ model: "gpt-6.2-sol", effort: "", access: "edits", fast: undefined });
  await say(s, "/compact");
  s.close();
  assert.deepEqual(f.ran(), ["turn priority", "compact standard"]);
});

test("A Codex that can't be told outside a turn is started again before it compacts, and never compacts at the tier where that would end work of its", async () => {
  fastTiers.set("gpt-6.2-sol", "priority");
  const off = { model: "gpt-6.2-sol", effort: "", access: "edits" as const, fast: undefined };
  const f = fakeCodex(null, { old: true });
  const s = f.open({ fast: "priority" });
  await say(s);
  await s.update!(off);
  await say(s, "/compact");
  // An ordinary turn needs no second start: it says it itself.
  await s.update!({ ...off, fast: "priority" });
  await say(s);
  await s.update!(off);
  await say(s);
  s.close();
  assert.deepEqual(f.ran(), ["turn priority", "compact standard", "turn priority", "turn standard"]);
  assert.equal(f.read("thread/resume").length, 1);
  const g = fakeCodex(null, { old: true, busy: true });
  const b = g.open({ fast: "priority" });
  await say(b);
  await b.update!(off);
  await assert.rejects(say(b, "/compact"), /Nothing was compacted/);
  b.close();
  assert.deepEqual(g.ran(), ["turn priority"]);
});

test("The moment Fast is switched off the tool is told, so what it begins by itself before the next message isn't billed for it", async () => {
  fastTiers.set("gpt-6.2-sol", "priority");
  const f = fakeCodex();
  const s = f.open({ fast: "priority" });
  await say(s);
  await s.fastOff!();
  assert.deepEqual(f.read("thread/settings/update").map((p) => p.serviceTier), [null]);
  s.close();
  const env = { ...process.env, PATH: "/bin:/usr/bin", LINER_BIN_CLAUDE: "/usr/bin/true" } as NodeJS.ProcessEnv;
  const { made, restore } = standIn(undefined, async () => {});
  const stop = new AbortController();
  try {
    const cwd = mkdtempSync(join(tmpdir(), "lc-fast-claude-"));
    const c = claude.open({ home: cwd, cwd, model: "claude-opus-5-5", effort: "", access: "edits", soul: "", guard: true, env, fast: "fastMode" } as OpenOptions);
    void c.turn("Hi", sink().s, stop.signal).catch(() => {});
    await until(() => made.length === 1, "it started");
    // Switched on again before it has answered: the last word stands.
    const off = c.fastOff!();
    assert.equal(await c.update!({ model: "claude-opus-5-5", effort: "", access: "edits", fast: "fastMode" }), true);
    await off;
    assert.deepEqual(made[0].flags, [{ fastMode: false }, { fastMode: true }]);
    stop.abort();
    await c.close();
  } finally {
    restore();
  }
});

test("A picture and an older Codex's run say standard speed where config.toml sets a tier, and nothing where it sets none", () => {
  fastTiers.set("gpt-6.2-sol", "priority");
  const home = mkdtempSync(join(tmpdir(), "lc-fast-home-"));
  const env = { CODEX_HOME: home } as NodeJS.ProcessEnv;
  assert.deepEqual(standardSpeed(env), []);
  writeFileSync(join(home, "config.toml"), 'service_tier = "fast"\n');
  assert.deepEqual(standardSpeed(env), ["-c", 'service_tier="default"']);
  assert.ok(codexPictureArgs({ dir: home, env }).includes('service_tier="default"'));
});

test("A sign-in that changed since Codex was looked at is looked at again before a turn in Fast, which isn't sent where it is billed now and was never said to be", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-fast-signin-"));
  const env = { PATH: "/nonexistent", CODEX_HOME: home, HOME: home } as NodeJS.ProcessEnv;
  assert.equal(codex.signInMoved!(env), false, "never looked at: there is no Fast to be billed for");
  writeFileSync(join(home, "auth.json"), "{}");
  await codex.detect(env);
  assert.equal(codex.signInMoved!(env), false);
  writeFileSync(join(home, "auth.json"), '{"other":true}');
  assert.equal(codex.signInMoved!(env), true, "codex login in a terminal went unseen");
  await codex.detect(env);
  assert.equal(codex.signInMoved!(env), false);
  const e = engine();
  try {
    e.put({ fast: "codex" });
    let looks = 0;
    let moved = true;
    providers.codex = { ...providers.codex, signInMoved: () => moved };
    e.runtime.lookAgain = async () => (looks++, (moved = false), (e.runtime.providerInfo = [tool("codex", [{ ...PLAN, fast: { id: "priority", cost: "extra" } }])]));
    await e.runtime.send("t", "hi");
    await until(() => e.store.thread("t").status !== "running", "the turn ended");
    assert.equal(looks, 1);
    assert.equal(e.opened[0].o.fast, undefined, "it went on billed, with nobody told");
    const said = e.store.timeline("t").flatMap((x) => (x.kind === "notice" ? [x.text] : [])).filter((x) => /Fast/.test(x));
    assert.equal(said.length, 1);
    assert.match(said[0], /billed extra/);
    // Without Fast nothing is looked at for it.
    moved = true;
    await e.api.call("thread.update", { id: "t", fast: null });
    await e.runtime.send("t", "again");
    await until(() => e.store.thread("t").status !== "running", "the turn ended");
    assert.equal(looks, 1);
  } finally {
    await e.stop();
  }
});

test("Claude Code opens with its fast mode only when the session has Fast on, and takes it on and off as it runs", async () => {
  const env = { ...process.env, PATH: "/bin:/usr/bin", LINER_BIN_CLAUDE: "/usr/bin/true" } as NodeJS.ProcessEnv;
  const cwd = mkdtempSync(join(tmpdir(), "lc-fast-claude-"));
  const open = (o: Partial<OpenOptions>) => claude.open({ home: cwd, cwd, model: "claude-opus-5-5", effort: "", access: "edits", soul: "", guard: true, env, ...o } as OpenOptions);
  const { made, restore } = standIn(undefined, async () => {});
  const stop = new AbortController();
  try {
    const plain = open({});
    void plain.turn("Hi", sink().s, stop.signal).catch(() => {});
    await until(() => made.length === 1, "it started");
    assert.equal("fastMode" in (made[0].options.settings as object), false, "a session without Fast says nothing of it");
    assert.equal(await plain.update!({ model: "claude-opus-5-5", effort: "", access: "edits", fast: "fastMode" }), true);
    assert.deepEqual(made[0].flags, [{ fastMode: true }]);
    assert.equal(await plain.setAccess!("ask"), true);
    assert.deepEqual(made[0].flags, [{ fastMode: true }], "a change of access turned Fast off");
    assert.equal(await plain.update!({ model: "claude-sonnet-5-6", effort: "", access: "ask", fast: undefined }), true);
    assert.deepEqual(made[0].flags, [{ fastMode: true }, { fastMode: false }]);
    const quick = open({ fast: "fastMode" });
    void quick.turn("Hi", sink().s, stop.signal).catch(() => {});
    await until(() => made.length === 2, "the second started");
    assert.equal((made[1].options.settings as { fastMode?: boolean }).fastMode, true);
    stop.abort();
    await Promise.all([plain.close(), quick.close()]);
  } finally {
    restore();
  }
});

test("A Claude Code session that was started in Fast runs without it once it is switched off, by you or with a model that has none, and in it again when you say so", async () => {
  // What is in force as Claude Code works it out (2.1.358, seen): what it was started with, under what it was told as it runs, where null
  // takes back only the latter.
  const inForce = (q: { options: Record<string, unknown>; flags: Record<string, unknown>[] }) => {
    const told = Object.fromEntries(Object.entries(Object.assign({}, ...q.flags) as Record<string, unknown>).filter(([, v]) => v !== null));
    return { ...(q.options.settings as Record<string, unknown>), ...told }.fastMode === true;
  };
  const env = { ...process.env, PATH: "/bin:/usr/bin", LINER_BIN_CLAUDE: "/usr/bin/true" } as NodeJS.ProcessEnv;
  const { made, restore } = standIn(undefined, async () => {});
  const stop = new AbortController();
  try {
    const cwd = mkdtempSync(join(tmpdir(), "lc-fast-claude-"));
    const s = claude.open({ home: cwd, cwd, model: "claude-opus-5-5", effort: "", access: "edits", soul: "", guard: true, env, fast: "fastMode" } as OpenOptions);
    void s.turn("Hi", sink().s, stop.signal).catch(() => {});
    await until(() => made.length === 1, "it started");
    assert.equal(inForce(made[0]), true);
    await s.fastOff!();
    assert.equal(inForce(made[0]), false, "from the moment it is switched off");
    const on = { model: "claude-opus-5-5", effort: "", access: "edits", fast: "fastMode" } as const;
    assert.equal(await s.update!(on), true);
    assert.equal(inForce(made[0]), true, "on again");
    assert.equal(await s.update!({ ...on, model: "claude-sonnet-5-5", fast: undefined }), true);
    assert.equal(inForce(made[0]), false, "and off with another model");
    assert.equal(made.length, 1, "all in the process that runs");
    stop.abort();
    await s.close();
  } finally {
    restore();
  }
});

test("Claude Code that won't turn Fast off as it runs is opened again without it, so it never goes on billed for it", async () => {
  const env = { ...process.env, PATH: "/bin:/usr/bin", LINER_BIN_CLAUDE: "/usr/bin/true" } as NodeJS.ProcessEnv;
  const { made, restore } = standIn(undefined, async () => Promise.reject(new Error("no such control request")));
  const stop = new AbortController();
  try {
    const s = claude.open({ home: mkdtempSync(join(tmpdir(), "lc-fast-home-")), cwd: mkdtempSync(join(tmpdir(), "lc-fast-claude-")), model: "claude-opus-5-5", effort: "", access: "edits", soul: "", guard: true, env, fast: "fastMode" } as OpenOptions);
    void s.turn("Hi", sink().s, stop.signal).catch(() => {});
    await until(() => made.length === 1, "it started");
    assert.equal(await s.update!({ model: "claude-opus-5-5", effort: "", access: "edits", fast: undefined }), false);
    stop.abort();
    await s.close();
  } finally {
    restore();
  }
});

test("An answer that didn't run in Fast though it was on is said once, with why, and one that did says nothing", async () => {
  assert.equal(fastRefused("on", undefined), undefined);
  assert.equal(fastRefused(undefined, undefined), undefined, "a Claude Code that doesn't say isn't guessed about");
  assert.match(fastRefused("off", "extra_usage_disabled")!, /needs usage credits.*standard speed and price/);
  assert.match(fastRefused("cooldown", undefined)!, /standard speed/);
  assert.match(fastRefused("off", "a_reason_from_later")!, /standard speed and price/);
  const env = { ...process.env, PATH: "/bin:/usr/bin", LINER_BIN_CLAUDE: "/usr/bin/true" } as NodeJS.ProcessEnv;
  const run = async (fast: string | undefined, state: string) => {
    const { made, restore } = standIn(undefined, async () => {});
    try {
      const s = claude.open({ home: mkdtempSync(join(tmpdir(), "lc-fast-home-")), cwd: mkdtempSync(join(tmpdir(), "lc-fast-claude-")), model: "claude-opus-5-5", effort: "", access: "edits", soul: "", guard: true, env, ...(fast ? { fast } : {}) } as OpenOptions);
      const heard = sink();
      const turn = s.turn("Hi", heard.s, new AbortController().signal);
      await until(() => made[0]?.sent.length === 1, "the message reached it");
      made[0].emit({ type: "result", subtype: "success", is_error: false, result: "ok", num_turns: 1, usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {}, total_cost_usd: 0, user_message_uuid: made[0].sent[0].uuid, user_message_uuids: [made[0].sent[0].uuid], fast_mode_state: state, fast_mode_disabled_reason: state === "on" ? undefined : "preference", uuid: "r1", session_id: "s1" });
      await turn;
      await s.close();
      return heard.notices.filter((n) => /Fast/.test(n.text));
    } finally {
      restore();
    }
  };
  const said = await run("fastMode", "off");
  assert.equal(said.length, 1);
  assert.equal(said[0].once, true);
  assert.deepEqual(await run("fastMode", "on"), []);
  assert.deepEqual(await run(undefined, "off"), [], "a session without Fast isn't told of it");
});

test("Claude Code's models have Fast where it says so, always as billed extra, and not where Anthropic has taken it away", async () => {
  const bin = mkdtempSync(join(tmpdir(), "lc-fast-list-"));
  writeFileSync(join(bin, "claude"), '#!/bin/sh\n[ "$1" = "--version" ] && echo "2.1.358 (Claude Code)"\nexit 0\n');
  chmodSync(join(bin, "claude"), 0o755);
  const main = [{ value: "opus", resolvedModel: "claude-opus-5-6", displayName: "Opus", description: "Opus 5.6" }, { value: "fable", resolvedModel: "claude-fable-5-2", displayName: "Fable", description: "Fable 5.2", supportsFastMode: true }];
  const older = [...main, { value: "claude-opus-5-5", displayName: "Opus", description: "Opus 5.5", supportsFastMode: true }, { value: "claude-opus-4-8", displayName: "Opus", description: "Opus 4.8", supportsFastMode: true }];
  const was = sdk.query;
  let looks = 0;
  sdk.query = ((a: { options: { settings?: unknown } }) => ({ supportedModels: async () => (a.options.settings ? (looks++, older) : main) })) as never;
  const scratch = join(bin, "probe");
  mkdirSync(scratch, { recursive: true });
  // What an app from before Fast kept of the older models, for this very version: asked again, or they would have no Fast until the next update.
  writeFileSync(join(scratch, "claude-older.json"), JSON.stringify({ "": { version: "2.1.358 (Claude Code)", rows: [{ value: "claude-opus-5-5", displayName: "Opus", description: "Opus 5.5" }] } }));
  try {
    const env = { PATH: `${bin}:/bin:/usr/bin`, HOME: bin } as NodeJS.ProcessEnv;
    const list = await claude.models!(env, scratch);
    const fast = Object.fromEntries(list.map((m) => [m.id, m.fast?.cost]));
    assert.equal(fast["claude-fable-5-2"], "extra");
    assert.equal(fast["claude-opus-5-5"], "extra");
    assert.equal(fast["claude-opus-5-6"], undefined);
    assert.equal(fast["claude-opus-4-8"], undefined);
    assert.equal(looks, 1);
    await claude.models!(env, scratch);
    assert.equal(looks, 1, "kept from then on");
  } finally {
    sdk.query = was;
  }
});

const PLAN: ModelInfo = { id: "sol", label: "Sol", description: "", fast: { id: "priority", cost: "plan" } };
const EXTRA: ModelInfo = { id: "opus", label: "Opus", description: "", fast: { id: "fastMode", cost: "extra" } };
const PLAIN: ModelInfo = { id: "plain", label: "Plain", description: "" };
const tool = (id: ProviderInfo["id"], models: ModelInfo[]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models, modelsFrom: "cli", supports: { approvals: true, resume: true, effort: true, plan: true } });

test("Fast is on only for the tool it was turned on for, on a model that has it, and where it is billed extra only once that was said", () => {
  assert.equal(runsFast({ fast: "codex", provider: "codex", model: PLAN }), "priority");
  assert.equal(runsFast({ provider: "codex", model: PLAN }), undefined, "off unless turned on");
  assert.equal(runsFast({ fast: "codex", provider: "codex", model: PLAIN }), undefined);
  assert.equal(runsFast({ fast: "codex", provider: "claude", model: EXTRA, told: ["claude"] }), undefined, "turned on in Codex, it bills nothing in Claude Code");
  assert.equal(runsFast({ fast: "claude", provider: "claude", model: EXTRA }), undefined, "billed extra and never said");
  assert.equal(runsFast({ fast: "claude", provider: "claude", model: EXTRA, told: ["codex"] }), undefined);
  assert.equal(runsFast({ fast: "claude", provider: "claude", model: EXTRA, told: ["claude"] }), "fastMode");
});

/** An engine whose Codex and Claude Code only write down what they were opened and updated with. */
function engine() {
  const dir = mkdtempSync(join(tmpdir(), "lc-fast-engine-"));
  const env = { PATH: "/nonexistent", HOME: dir } as NodeJS.ProcessEnv;
  const store = new Store(join(dir, "home"));
  const runtime = new Runtime(store, env);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [], put: () => undefined, remove: () => undefined }, terms: {}, logs: {}, proxies: {} } as never);
  const had = { codex: providers.codex, claude: providers.claude };
  const opened: { tool: string; o: OpenOptions }[] = [];
  const updates: Pick<OpenOptions, "fast">[] = [];
  const told: string[] = [];
  const stand = (id: "codex" | "claude") => ({ ...had[id], open: (o: OpenOptions): ProviderSession => (opened.push({ tool: id, o: { ...o } }), { turn: async (_t, s) => void s.text("ok"), update: async (u) => (updates.push(u), true), fastOff: async () => void told.push(id), close: () => {} }) });
  providers.codex = stand("codex");
  providers.claude = stand("claude");
  store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: Date.now() });
  const list = () => (runtime.providerInfo = [tool("codex", [PLAN, PLAIN]), tool("claude", [EXTRA])]);
  list();
  const put = (t: Partial<Thread>) => store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@codex:sol", status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now(), ...t } as Thread);
  const send = async (id: string) => {
    list();
    await runtime.send(id, "hi");
    await until(() => store.thread(id).status !== "running", "the turn ended");
  };
  return { store, runtime, api, opened, updates, told, put, send, stop: async () => (Object.assign(providers, had), api.updates.stop(), await runtime.shutdown()) };
}

test("Turned on in a session, Fast goes with its next message and no sooner, and turned off, with the one after", async () => {
  const e = engine();
  try {
    e.put({});
    await e.send("t");
    assert.equal(e.opened[0].o.fast, undefined, "every session starts without it");
    await e.api.call("thread.update", { id: "t", fast: "codex" });
    assert.equal(e.updates.length, 0);
    await e.send("t");
    assert.equal(e.updates.at(-1)?.fast, "priority");
    await e.api.call("thread.update", { id: "t", agent: "@codex:plain" });
    await e.send("t");
    assert.equal(e.updates.at(-1)?.fast, undefined, "a model without it isn't sent it");
    assert.equal(e.store.thread("t").fast, "codex", "and it is kept for when the model has it again");
    await e.api.call("thread.update", { id: "t", agent: "@codex:sol" });
    await e.send("t");
    assert.equal(e.updates.at(-1)?.fast, "priority");
    assert.equal(e.told.length, 1, "another model without it didn't take it off at once");
    await e.api.call("thread.update", { id: "t", fast: null });
    assert.equal(e.told.length, 2, "switched off, the open session isn't told until its next turn");
    await e.send("t");
    assert.equal(e.updates.at(-1)?.fast, undefined);
    assert.equal(e.store.thread("t").fast, undefined);
  } finally {
    await e.stop();
  }
});

test("Fast billed extra isn't sent until the person was told so, whatever the session holds", async () => {
  const e = engine();
  try {
    e.put({ agent: "@claude:opus", fast: "claude" });
    await e.send("t");
    assert.equal(e.opened[0].o.fast, undefined);
    await e.api.call("settings.save", { fastTold: ["claude", 7, "claude"] as never });
    assert.deepEqual(e.store.settings.fastTold, ["claude"]);
    await e.send("t");
    assert.equal(e.updates.at(-1)?.fast, "fastMode");
  } finally {
    await e.stop();
  }
});

test("A bot, its work, a side chat, a scan and a pair's sidekick never run in Fast, whatever their session holds", () => {
  const e = engine();
  try {
    const t = (o: Partial<Thread>) => ({ ...e.store.threads[0], ...o }) as Thread;
    e.put({ fast: "codex", sidekick: "codex:sol" });
    assert.equal(e.runtime.resolve(t({})).fast, "priority");
    assert.equal(e.runtime.resolve(t({ bot: "b" })).fast, undefined);
    assert.equal(e.runtime.resolve(t({ work: { botId: "b", taskId: "k" } as never })).fast, undefined);
    assert.equal(e.runtime.resolve(t({ sideOf: "x" })).fast, undefined);
    assert.equal(e.runtime.resolve(t({ security: { kind: "scan" } as never })).fast, undefined);
    assert.equal(neverFast(t({ security: { kind: "fix" } as never })), false, "a fix you asked for is an ordinary session");
    const shape = (e.runtime as unknown as { shapeOf(t: Thread, agent: string, cwd: string, sidekick?: boolean): { key: string; open(): OpenOptions } }).shapeOf.bind(e.runtime);
    assert.equal(shape(t({}), "@codex:sol", "/tmp").open().fast, "priority");
    assert.equal(shape(t({}), "@codex:sol", "/tmp", true).open().fast, undefined, "the sidekick, on the very same model, got the lead's Fast");
  } finally {
    void e.stop();
  }
});

test("A new session has Fast only when it was asked for, and a fork keeps its parent's, as it keeps its effort", async () => {
  const e = engine();
  try {
    const plain = (await e.api.call("thread.create", { projectId: "p", agent: "@codex:sol" })) as Thread;
    assert.equal(plain.fast, undefined);
    const quick = (await e.api.call("thread.create", { projectId: "p", agent: "@codex:sol", fast: "codex" })) as Thread;
    assert.equal(quick.fast, "codex");
    assert.equal(((await e.api.call("thread.create", { projectId: "p", forkOf: quick.id })) as Thread).fast, "codex");
    assert.equal(((await e.api.call("thread.create", { projectId: "p", agent: "@codex:sol", fast: { yes: true } as never })) as Thread).fast, undefined, "anything but a tool's id is off");
  } finally {
    await e.stop();
  }
});

test("A pair's lead is never sent Ultracode, however the word came to be on the session, and has it again once it works alone", () => {
  const e = engine();
  try {
    const efforts = ["low", "xhigh"].map((id) => ({ id, label: id })).concat([{ id: "ultracode", label: "Ultracode" }]);
    e.runtime.providerInfo = [tool("claude", [{ id: "opus", label: "Opus", description: "", efforts }]), tool("codex", [PLAN])];
    e.put({ agent: "@claude:opus", effort: "ultracode" });
    const t = e.store.thread("t");
    assert.equal(e.runtime.resolve(t).effort, "ultracode");
    const pair = { ...t, sidekick: "codex:sol" };
    assert.equal(e.runtime.resolve(pair).effort, "xhigh");
    assert.equal(e.runtime.effortNote(pair), "", "the person is told the model has no Ultracode, when Fusion took it");
  } finally {
    void e.stop();
  }
});

test("The level from before Fusion is kept with the session, and goes with the sidekick", async () => {
  const e = engine();
  try {
    e.put({ agent: "@claude:opus", effort: "ultracode" });
    await e.api.call("thread.update", { id: "t", sidekick: "codex:sol", effort: "medium", effortAlone: "ultracode" });
    assert.equal(e.store.thread("t").effortAlone, "ultracode");
    await e.api.call("thread.update", { id: "t", sidekick: null });
    assert.equal(e.store.thread("t").effortAlone, undefined);
    assert.equal(((await e.api.call("thread.create", { projectId: "p", agent: "@claude:opus", effortAlone: "ultracode" })) as Thread).effortAlone, undefined, "a session with no sidekick has nothing to come back from");
  } finally {
    await e.stop();
  }
});

test("With no sign-in file to see changing, a look at Codex is good for five minutes, and not a moment longer", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-fast-keychain-"));
  const env = { PATH: "/nonexistent", CODEX_HOME: home, HOME: home } as NodeJS.ProcessEnv;
  mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  try {
    await codex.detect(env);
    assert.equal(LOOK_GOOD_MS, 5 * 60_000);
    mock.timers.tick(LOOK_GOOD_MS);
    assert.equal(codex.signInMoved!(env), false);
    mock.timers.tick(1);
    assert.equal(codex.signInMoved!(env), true, "a key put in the keychain would go unseen for as long as the app is open");
    await codex.detect(env);
    assert.equal(codex.signInMoved!(env), false, "looked at again, it is good for as long again");
    // With a file, the file says it, however old the look.
    writeFileSync(join(home, "auth.json"), "{}");
    await codex.detect(env);
    mock.timers.tick(LOOK_GOOD_MS * 100);
    assert.equal(codex.signInMoved!(env), false);
  } finally {
    mock.timers.reset();
  }
});

test("Models compared with Fast on run in it where it was turned on for their tool, and the others run as usual", async () => {
  const e = engine();
  try {
    const dir = e.store.project("p").path;
    const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { cwd: dir, stdio: "pipe" });
    writeFileSync(join(dir, "a.txt"), "a");
    git("init", "-q");
    git("add", "a.txt");
    git("commit", "-qm", "a");
    e.store.putProject({ ...e.store.project("p"), git: true });
    // This launch's own look at the tools comes first, and finds none here: the list below is put in its place after it.
    await e.api.call("thread.create", { projectId: "p", agent: "@codex:sol" });
    const start = async (fast?: string) => {
      // As the last look at the tools has them.
      e.runtime.providerInfo = [tool("codex", [PLAN, PLAIN]), tool("claude", [EXTRA])];
      const made = (await e.api.call("compare.start", { projectId: "p", text: "Fix it", models: ["@codex:sol", "@codex:plain", "@claude:opus"], ...(fast ? { fast } : {}) })) as Thread[];
      return made.map((t) => t.fast);
    };
    assert.deepEqual(await start("codex"), ["codex", undefined, undefined], "what the card shows isn't what is sent");
    // Never billed for it without being told, and then only for the tool it was turned on for.
    assert.deepEqual(await start("claude"), [undefined, undefined, undefined]);
    await e.api.call("settings.save", { fastTold: ["claude"] });
    assert.deepEqual(await start("claude"), [undefined, undefined, "claude"]);
    assert.deepEqual(await start("codex"), ["codex", undefined, undefined], "Fast turned on in Codex billed Claude Code's");
    assert.deepEqual(await start(), [undefined, undefined, undefined]);
  } finally {
    await e.stop();
  }
});

test("A message split into tasks starts each session in Fast where the chip said it, by the rule of the models compared", async () => {
  const e = engine();
  try {
    const dir = e.store.project("p").path;
    const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { cwd: dir, stdio: "pipe" });
    writeFileSync(join(dir, "a.txt"), "a");
    git("init", "-q");
    git("add", "a.txt");
    git("commit", "-qm", "a");
    e.store.putProject({ ...e.store.project("p"), git: true });
    // This launch's own look at the tools comes first, and finds none here.
    await e.api.call("thread.create", { projectId: "p", agent: "@codex:sol" });
    const split = async (agent: string, more: object) => {
      e.runtime.providerInfo = [tool("codex", [PLAN, PLAIN]), tool("claude", [EXTRA])];
      const { made } = (await e.api.call("precheck.split", { projectId: "p", tasks: ["Add a dark mode toggle", "Fix the leap year parser"], agent, effort: "medium", access: "auto", ...more })) as { made: Thread[] };
      return made.map((t) => t.fast);
    };
    assert.deepEqual(await split("@codex:sol", { fast: "codex" }), ["codex", "codex"], "the chip said Fast and the sessions ran as usual");
    assert.deepEqual(await split("@codex:sol", {}), [undefined, undefined]);
    // A model picked for this message goes before the agent's own.
    assert.deepEqual(await split("@codex:sol", { fast: "codex", model: "codex:plain" }), [undefined, undefined]);
    // Billed extra, so never before that was said.
    assert.deepEqual(await split("@claude:opus", { fast: "claude" }), [undefined, undefined]);
    await e.api.call("settings.save", { fastTold: ["claude"] });
    assert.deepEqual(await split("@claude:opus", { fast: "claude" }), ["claude", "claude"]);
    assert.deepEqual(await split("@claude:opus", { fast: "codex" }), [undefined, undefined], "Fast turned on in Codex billed Claude Code's");
  } finally {
    await e.stop();
  }
});
