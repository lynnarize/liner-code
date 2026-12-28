/*
  With no internet what you send waits, and a turn the lost line cut goes on by itself when it is back (engine/src/offline.ts);
  a sign-in or a line that failed a turn before it began has its message sent again, not "continue" (engine/src/again.ts).
  Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Item, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { providers, Runtime } from "../src/runtime.ts";
import type { OpenOptions, Provider, TurnSink } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";
import { Offline, OFFLINE_SETTLE_MS, onThisComputer } from "../src/offline.ts";
import { sendAgain } from "../src/again.ts";
import { toolHere } from "../src/tool-address.ts";
import { problemOf } from "../src/problems.ts";
import { addProject, boot, fake as fakeTool, makeBot, repo, resultsIn, sessionsOf, within } from "./bots-stand-in.ts";
import { addRoutine, dueNow, rig, runsOf } from "./bots-wakes-rig.ts";

const info = (id: ProviderInfo["id"], models: string[], more: Partial<ProviderInfo> = {}): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: models.map((m) => ({ id: m, label: m, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true }, ...more });
const ready = [info("claude", ["claude-opus-5-5", "claude-sonnet-5-5"])];
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, what: string, ms = 2000) {
  for (let i = 0; i < ms / 10 && !ok(); i++) await tick();
  assert.ok(ok(), what);
}

function fake(work: (text: string, sink: TurnSink) => Promise<void> | void) {
  const texts: string[] = [];
  const make: Provider = { id: "claude", detect: async () => ready[0], open: (_o: OpenOptions) => ({ turn: async (text, sink) => (texts.push(text), void (await work(text, sink))), close() {} }) };
  const saved = providers.claude;
  providers.claude = make;
  return { texts, restore: () => void (providers.claude = saved) };
}
/** The engine started again on the same folder, as after a quit. */
function again(store: Store) {
  store.flush();
  const next = new Store(store.home);
  const runtime = new Runtime(next, process.env);
  runtime.providerInfo = ready;
  return { store: next, runtime };
}
function session(extra: Partial<Thread> = {}, list = ready, env: NodeJS.ProcessEnv = process.env) {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-off-")));
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-off-dir-")), git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "A session", agent: "@claude:claude-opus-5-5", status: "idle", access: "auto", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now(), ...extra });
  const runtime = new Runtime(store, env);
  runtime.providerInfo = list;
  return { store, runtime };
}
const yours = (store: Store) => store.timeline("t").filter((x): x is Extract<Item, { kind: "user" }> => x.kind === "user");
const DOWN = "API Error: getaddrinfo ENOTFOUND api.anthropic.com";
const back = () => tick(OFFLINE_SETTLE_MS + 150);

test("Offline, what you send waits in the queue and goes by itself when the internet is back", async () => {
  const { texts, restore } = fake((_t, sink) => sink.text("Done."));
  try {
    const { store, runtime } = session();
    runtime.net.tell(false);
    await runtime.send("t", "add a week view");
    assert.deepEqual(texts, [], "it was sent with no line to send it on");
    assert.deepEqual(store.thread("t").queue?.map((q) => q.text), ["add a week view"], "it isn't waiting where you can edit it");
    assert.equal(store.thread("t").status, "idle", "a message that waits isn't an error");
    runtime.net.tell(true);
    await back();
    await until(() => texts.length === 1 && !runtime.isRunning("t"), "it didn't go when the line came back");
    assert.match(texts[0], /add a week view/);
    assert.equal(store.thread("t").queue?.length ?? 0, 0);
    runtime.net.stop();
  } finally {
    restore();
  }
});

test("A turn the lost line cut before it began has its message sent again when it is back, and it shows once", async () => {
  let down = true;
  const { texts, restore } = fake((_t, sink) => (down ? sink.error(DOWN) : sink.text("Done.")));
  try {
    const { store, runtime } = session();
    runtime.net.tell(false);
    // Already at work as the line went: the app's word came a moment before the tool's error, so the turn itself starts here.
    runtime.net.tell(true);
    await back();
    const going = runtime.send("t", "start the week on Monday");
    runtime.net.tell(false);
    await going;
    assert.equal(store.thread("t").status, "error");
    assert.equal(store.thread("t").problem?.waits, true, "nothing says it waits for the internet");
    assert.equal(runtime.waitsForLine("t"), true, "a bot would take its work as failed");
    down = false;
    runtime.net.tell(true);
    await back();
    await until(() => store.thread("t").status === "done", "it didn't go on by itself");
    assert.equal(texts.length, 2);
    assert.match(texts[1], /start the week on Monday/);
    assert.equal(yours(store).length, 1, "your message shows twice");
    assert.equal(store.thread("t").problem, undefined);
    assert.equal(runtime.waitsForLine("t"), false);
    runtime.net.stop();
  } finally {
    restore();
  }
});

test("A service that is down while the computer has internet stays the turn's own error and starts nothing by itself", async () => {
  const { texts, restore } = fake((_t, sink) => sink.error("API Error: connect ECONNREFUSED 160.79.104.10:443"));
  try {
    const { store, runtime } = session();
    await runtime.send("t", "hello");
    assert.equal(store.thread("t").problem?.kind, "network");
    assert.equal(store.thread("t").problem?.waits, undefined, "one server down reads as you being offline");
    runtime.net.tell(true);
    await tick(50);
    assert.equal(texts.length, 1);
  } finally {
    restore();
  }
});

test("With carrying on by itself switched off in Settings, a cut turn stays where it stopped when the internet is back", async () => {
  const { texts, restore } = fake((_t, sink) => sink.error(DOWN));
  try {
    const { store, runtime } = session();
    store.settings.continueAfterRestart = false;
    const going = runtime.send("t", "hello");
    runtime.net.tell(false);
    await going;
    runtime.net.tell(true);
    await back();
    assert.equal(texts.length, 1, "it went on against Settings");
    assert.equal(store.thread("t").status, "error");
    assert.equal(store.thread("t").problem?.waits, undefined, "it still says it waits, and nothing will send it");
    runtime.net.stop();
  } finally {
    restore();
  }
});

test("A model on this computer answers with no internet, so nothing sent to it waits", async () => {
  const { texts, restore } = fake((_t, sink) => sink.text("Here."));
  try {
    const { runtime } = session({}, [info("claude", ["claude-opus-5-5"], { endpoint: "http://localhost:1234/v1" })]);
    runtime.net.tell(false);
    await runtime.send("t", "hello");
    assert.equal(texts.length, 1);
    runtime.net.stop();
  } finally {
    restore();
  }
  for (const u of ["http://localhost:11434/v1", "http://127.0.0.1:8000", "http://[::1]:4000/v1"]) assert.equal(onThisComputer(u), true, u);
  for (const u of [undefined, "https://api.deepseek.com/anthropic", "http://192.168.1.4:1234", "https://localhost.example.com", "nonsense"]) assert.equal(onThisComputer(u), false, String(u));
});

test("After a refused sign-in, going on sends the message that never went, and names another tool that is ready", async () => {
  let out = true;
  const { texts, restore } = fake((_t, sink) => (out ? sink.error("Claude Code couldn't sign in. Sign in to Claude Code again.") : sink.text("Done.")));
  try {
    const { store, runtime } = session({}, [...ready, info("codex", ["gpt-6-sol"])]);
    await runtime.send("t", "start the week on Monday");
    assert.equal(store.thread("t").problem?.kind, "auth");
    assert.match(store.thread("t").problem?.fallback ?? "", /^codex:/, "it offers no other tool");
    assert.equal(store.thread("t").problem?.tool, "claude", "it doesn't say whose sign-in it was");
    out = false;
    await runtime.tryAgain("t");
    await until(() => store.thread("t").status === "done", "it didn't go on");
    assert.match(texts[1], /start the week on Monday/);
    assert.equal(yours(store).length, 1);
  } finally {
    restore();
  }
});

test("A turn that had begun its work goes on from there rather than being told its message again", () => {
  const user = { kind: "user", id: "u", turn: 2, at: 1, text: "do it" } as Item;
  const steer = { kind: "user", id: "s", turn: 2, at: 2, text: "and this", steer: true } as Item;
  const old = { kind: "text", id: "o", turn: 1, at: 0, text: "Earlier." } as Item;
  assert.equal(sendAgain([old, user], 2)?.id, "u");
  assert.equal(sendAgain([old, user, steer], 2)?.id, "u", "a steer isn't the message that began it");
  assert.equal(sendAgain([user, { kind: "text", id: "a", turn: 2, at: 3, text: "I read" } as Item], 2), null);
  assert.equal(sendAgain([user, { kind: "tool", id: "b", turn: 2, at: 3, tool: "Read", toolKind: "read", title: "Read a", status: "done" } as Item], 2), null);
  assert.equal(sendAgain([old], 2), null);
});

test("An app that goes quiet while offline can't keep everything waiting for good, and a flicker of the line sends once", async () => {
  const went: string[] = [];
  const net = new Offline({ goOn: (id, turn) => went.push(`${id}:${turn}`), drain: (id) => went.push(id) }, { stale: 60, settle: 20 });
  net.tell(false);
  net.cut("a", 3);
  net.hold("b");
  net.tell(true);
  net.tell(false);
  await tick(40);
  assert.deepEqual(went, [], "it went while the line was gone again");
  await tick(80);
  assert.deepEqual(went, ["a:3", "b"]);
  assert.equal(net.now, false);
  net.tell(true);
  await tick(40);
  assert.equal(went.length, 2, "it went twice");
  net.stop();
});

test("After a restart a turn the lost line cut goes on although the app had said online before the engine knew of it", async () => {
  let down = true;
  const { texts, restore } = fake((_t, sink) => (down ? sink.error(DOWN) : sink.text("Done.")));
  try {
    const { store, runtime } = session();
    const going = runtime.send("t", "cut me");
    runtime.net.tell(false);
    await going;
    runtime.net.stop();
    down = false;
    const now = again(store);
    now.runtime.net.tell(true);
    now.runtime.continueAfterRestart();
    await back();
    await until(() => now.store.thread("t").status === "done", "it waits for a word the app won't say again");
    assert.match(texts.at(-1)!, /cut me/);
    now.runtime.net.stop();
  } finally {
    restore();
  }
});

test("A message sent offline goes after a restart in between, while one Stop kept stays for the person", async () => {
  const { texts, restore } = fake((_t, sink) => sink.text("Done."));
  try {
    const { store, runtime } = session();
    store.putThread({ ...store.thread("t"), id: "kept", queue: [{ id: "q1", text: "kept by Stop", at: 1 }] });
    runtime.net.tell(false);
    await runtime.send("t", "first message");
    assert.equal(store.thread("t").queue?.[0].offline, true, "nothing on it says why it waits");
    runtime.net.stop();
    const now = again(store);
    now.runtime.continueAfterRestart();
    now.runtime.net.tell(false);
    now.runtime.net.tell(true);
    await back();
    await until(() => texts.length === 1, "it never went");
    assert.match(texts[0], /first message/);
    assert.deepEqual(now.store.thread("kept").queue?.map((q) => q.text), ["kept by Stop"]);
    now.runtime.net.stop();
  } finally {
    restore();
  }
});

for (const [what, extra, open] of [
  ["with a question open", { turns: 1, status: "waiting" }, true],
  ["at its usage limit", { turns: 1, status: "limited", limit: { until: Date.now() + 1e8 } }, false],
  ["that was put away", { turns: 1, archived: true }, false],
] as [string, Partial<Thread>, boolean][])
  test(`A message sent offline to a session ${what} goes when the internet is back, as it would have with a line`, async () => {
    const { texts, restore } = fake((_t, sink) => sink.text("Done."));
    try {
      const { store, runtime } = session(extra);
      if (open) runtime.leaveQuestion("t", [{ question: "Which?", header: "h", options: [{ label: "A", description: "" }], multiSelect: false }]);
      runtime.net.tell(false);
      await runtime.send("t", "Monday please");
      assert.equal(texts.length, 0);
      runtime.net.tell(true);
      await back();
      await until(() => texts.length === 1 && !runtime.isRunning("t"), "it stays in the queue");
      assert.equal(store.thread("t").queue?.length ?? 0, 0);
      runtime.net.stop();
    } finally {
      restore();
    }
  });

test("A tool whose own settings send it to this computer needs no internet, and any other waits", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-addr-"));
  const cwd = mkdtempSync(join(tmpdir(), "lc-addr-dir-"));
  const put = (path: string[], text: string) => (mkdirSync(join(home, ...path.slice(0, -1)), { recursive: true }), writeFileSync(join(home, ...path), text));
  const env = { HOME: home, CODEX_HOME: join(home, ".codex"), XDG_CONFIG_HOME: join(home, ".config") };
  const at = (family: string, model: string, more: NodeJS.ProcessEnv = {}) => toolHere(family, { ...env, ...more }, cwd)(model);
  for (const f of ["claude", "codex", "opencode", "hermes", "grok"]) assert.equal(at(f, "some/model"), false, `${f} with no settings`);
  assert.equal(at("claude", "opus", { ANTHROPIC_BASE_URL: "http://localhost:4000" }), true);
  assert.equal(at("claude", "opus", { ANTHROPIC_BASE_URL: "https://gateway.example.com" }), false);
  put([".claude", "settings.json"], JSON.stringify({ env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:8080" } }));
  assert.equal(at("claude", "opus"), true, "its own settings file is passed over");
  put([".codex", "config.toml"], 'model_provider = "mine"\n\n[model_providers.other]\nbase_url = "https://api.example.com/v1"\n\n[model_providers.mine]\nname = "Mine"\nbase_url = "http://localhost:11434/v1"\n');
  assert.equal(at("codex", "qwen3"), true);
  put([".codex", "config.toml"], 'model_provider = "other"\n\n[model_providers.mine]\nbase_url = "http://localhost:11434/v1"\n\n[model_providers.other]\nbase_url = "https://api.example.com/v1"\n');
  assert.equal(at("codex", "qwen3"), false, "another provider's address counted");
  put([".config", "opencode", "opencode.json"], JSON.stringify({ provider: { mine: { options: { baseURL: "http://localhost:1234/v1" } } } }));
  assert.equal(at("opencode", "mine/qwen3"), true);
  assert.equal(at("opencode", "anthropic/claude-opus-5-5"), false, "every OpenCode model counts as local for one that is");
  put([".hermes", "config.yaml"], "model:\n  default: qwen3\n  provider: custom\n  base_url: http://localhost:11434/v1\n");
  assert.equal(at("hermes", "qwen3"), true);
  assert.equal(at("hermes", "openrouter:gpt-6-sol"), false);
});

test("Offline, a message to a tool whose own settings point at this computer goes at once", async () => {
  const { texts, restore } = fake((_t, sink) => sink.text("Here."));
  try {
    const { runtime } = session({}, ready, { ...process.env, ANTHROPIC_BASE_URL: "http://localhost:4000" });
    runtime.net.tell(false);
    await runtime.send("t", "hello");
    assert.equal(texts.length, 1);
    runtime.net.stop();
  } finally {
    restore();
  }
});

test("Send anyway sends what waits with no internet, and a turn that fails for the line after it has the next message wait again", async () => {
  let down = false;
  const { texts, restore } = fake((_t, sink) => (down ? sink.error(DOWN) : sink.text("Here.")));
  try {
    const { store, runtime } = session();
    runtime.net.tell(false);
    await runtime.send("t", "one");
    assert.equal(texts.length, 0);
    await runtime.sendAnyway("t");
    await until(() => texts.length === 1 && !runtime.isRunning("t"), "it still waits");
    await runtime.send("t", "two");
    assert.equal(texts.length, 2, "the person has to press it for every message");
    down = true;
    await runtime.send("t", "three");
    assert.equal(store.thread("t").problem?.waits, true);
    await runtime.send("t", "four");
    assert.equal(texts.length, 3, "it goes on failing against a line that isn't there");
    down = false;
    runtime.net.tell(true);
    await back();
    await until(() => texts.length === 5 && !runtime.isRunning("t"), "what waited didn't go");
    assert.match(texts[3], /three/);
    assert.match(texts[4], /four/);
    assert.equal(store.thread("t").anyway, undefined);
    runtime.net.stop();
  } finally {
    restore();
  }
});

test("A message given again keeps the lines it was about and what was said into its turn", async () => {
  let out = true;
  const { texts, restore } = fake((_t, sink) => (out ? sink.error("Claude Code couldn't sign in. Sign in to Claude Code again.") : sink.text("Done.")));
  try {
    const { store, runtime } = session();
    await runtime.send("t", "why this?", "queue", { file: "src/a.ts", line: 12 });
    store.putItem("t", { kind: "user", id: "s", turn: 1, at: Date.now(), text: "and look at b.ts too", steer: true });
    out = false;
    await runtime.tryAgain("t");
    await until(() => texts.length === 2, "it didn't go");
    assert.match(texts[0], /src\/a\.ts/);
    assert.match(texts[1], /src\/a\.ts/, "the lines it was about are lost");
    assert.match(texts[1], /why this\?[\s\S]*and look at b\.ts too/, "a steer said into the failed turn is lost");
    assert.equal(yours(store).length, 2);
  } finally {
    restore();
  }
});

test("A goal whose first turn failed goes on as the goal, with what the agent is told of one, also after a restart", async () => {
  let out = true;
  const { texts, restore } = fake((_t, sink) => (out ? sink.error("Claude Code couldn't sign in. Sign in to Claude Code again.") : sink.text("All pass.\nGOAL MET")));
  try {
    const { store, runtime } = session();
    await runtime.startGoal("t", "all tests pass");
    const now = again(store);
    out = false;
    await now.runtime.tryAgain("t");
    await until(() => !now.runtime.isRunning("t") && now.store.thread("t").status === "done", "it didn't go");
    // The conversation so far comes first, since the engine started again; the words of this turn are after it.
    assert.match(texts[1], /(?:^|\n\n)all tests pass\n\n\(This is a goal/, "the command goes to the agent as words");
    assert.equal(now.store.thread("t").goal?.status, "met");
  } finally {
    restore();
  }
});

test("A goal set offline waits and starts when the internet is back, and one the line cut stays on until then", async () => {
  let down = false;
  const { texts, restore } = fake((_t, sink) => (down ? sink.error(DOWN) : sink.text("All pass.\nGOAL MET")));
  try {
    const { store, runtime } = session();
    runtime.net.tell(false);
    await runtime.startGoal("t", "all tests pass");
    assert.equal(texts.length, 0);
    assert.equal(store.thread("t").goal, undefined, "a goal nobody works on shows as going");
    runtime.net.tell(true);
    await back();
    await until(() => store.thread("t").goal?.status === "met", "it never started");
    down = true;
    const going = runtime.startGoal("t", "the docs build");
    runtime.net.tell(false);
    await going;
    assert.equal(store.thread("t").goal?.status, "active", "the goal stopped for a line that comes back");
    down = false;
    runtime.net.tell(true);
    await back();
    await until(() => store.thread("t").goal?.status === "met", "it didn't go on");
    assert.match(texts.at(-1)!, /the docs build\n\n\(This is a goal/);
    runtime.net.stop();
  } finally {
    restore();
  }
});

test("Only a sign-in or a key that was clearly refused reads as one, and a limit that names the key is a limit", () => {
  const kinds = {
    auth: ["API Error: 401 authentication_error: invalid x-api-key", "OAuth token has expired", "No API key found", "Invalid API key · Fix external API key", "Not logged in · Please run /login"],
    "rate-limit": ["403 Key limit exceeded (total limit)", "Your API key has reached its monthly spend limit", "API key quota exceeded", "Too many requests: please log in to raise your limit"],
    model: ['API Error: 403 {"error":{"type":"forbidden","message":"Your organization does not have access to claude-opus-5-5"}}', "API Error: 403 unsupported_country_region_territory", "This model isn't available when you sign in with ChatGPT", "Context length limit exceeded"],
    unknown: ["fatal: Authentication failed for 'https://github.com/x/y.git'", "The database credentials in .env are missing", "It stopped.\nMCP server linear: 401 Unauthorized"],
  };
  for (const [kind, list] of Object.entries(kinds)) for (const m of list) assert.equal(problemOf(m).kind, kind, m);
});

/* Bots. */

test("With carrying on switched off, a bot's work the line cut ends as failed when it is back, and the bot hears of it", async () => {
  let down = true;
  let go!: () => void;
  const gate = new Promise<void>((r) => (go = r));
  const f = fakeTool(async (_t, sink, _a, cwd) => {
    if (/bots.bot_/.test(cwd)) return sink.text("Fine.");
    await gate;
    if (down) sink.error(DOWN);
    else sink.text("Work done.");
  });
  const e = boot();
  try {
    const b = await makeBot(e);
    const p = await addProject(e, await repo());
    e.store.settings.continueAfterRestart = false;
    await within((e.bots as any).call(b.threadId, "bot_work", { id: "do-it", project: p.name, title: "Do it", brief: "Do the thing." }), "bot_work");
    await until(() => f.texts.some((x) => /Do the thing/.test(x.text)), "work didn't begin", 8000);
    e.runtime.net.tell(false);
    go();
    await until(() => sessionsOf(e, e.store.botTasks[0].id)[0]?.problem?.waits === true, "it isn't waiting for the line");
    assert.equal(e.store.botTasks[0].state, "working", "it ended while its session may still go on");
    down = false;
    e.runtime.net.tell(true);
    await back();
    await until(() => e.store.botTasks[0].state === "failed", "its work stands as going on for good");
    await until(() => resultsIn(e, b.threadId).length === 1, "the bot isn't told");
  } finally {
    e.runtime.net.stop();
    f.restore();
  }
});

test("A brief that waited for the internet is given after a restart in between", async () => {
  const f = fakeTool((_t, sink) => sink.text("Fine."));
  const e = boot();
  let e2: ReturnType<typeof boot> | undefined;
  try {
    const b = await makeBot(e);
    const p = await addProject(e, await repo());
    await until(() => !e.runtime.isRunning(b.threadId), "the bot still says hello");
    e.runtime.net.tell(false);
    await within((e.bots as any).call(b.threadId, "bot_work", { id: "a", project: p.name, title: "Do it", brief: "Do the thing now." }), "bot_work");
    await until(() => Boolean(sessionsOf(e, e.store.botTasks[0].id)[0]?.queue?.length), "the brief isn't waiting", 8000);
    e.store.flush();
    e.runtime.net.stop();
    await e.runtime.shutdown();
    e2 = boot(e.home);
    e2.runtime.net.tell(false);
    e2.runtime.continueAfterRestart();
    e2.bots.start();
    e2.runtime.net.tell(true);
    await back();
    await until(() => f.texts.some((x) => /Do the thing now/.test(x.text)), "it never went", 5000);
    await until(() => e2!.store.botTasks[0].state === "done", "its task still says it works", 5000);
    assert.equal(f.texts.filter((x) => /Do the thing now/.test(x.text)).length, 1);
  } finally {
    e2?.runtime.net.stop();
    e2?.bots.wakes.stop();
    f.restore();
  }
});

test("A routine whose run the line cut keeps its words, its mark and its place in the list when it runs again", async () => {
  let hit: (() => void) | undefined;
  let down = false;
  const R = await rig((_t, sink) => {
    hit?.();
    if (down) sink.error(DOWN);
    else sink.text("Nothing new.");
  });
  const { e, f, bot } = R;
  try {
    const r = await addRoutine(e, bot.id);
    await until(() => !e.runtime.isRunning(bot.threadId), "the bot still speaks");
    const n = f.texts.length;
    down = true;
    // The line goes in the middle of the run, not before it.
    hit = () => e.runtime.net.tell(false);
    await dueNow(R, r.id);
    await until(() => runsOf(e, r.id)[0]?.state === "due", "the cut run isn't due again");
    hit = undefined;
    down = false;
    e.runtime.net.tell(true);
    await back();
    await until(() => runsOf(e, r.id).every((x) => x.state === "posted" || x.state === "quiet"), "it didn't run again");
    assert.equal(f.texts.length, n + 2, "a turn of nobody's ran beside it");
    const mark = e.store.timeline(bot.threadId).findLast((x) => x.kind === "turn");
    assert.equal(mark?.kind === "turn" && mark.wake?.routineId, r.id, "the turn isn't the routine's");
  } finally {
    e.runtime.net.stop();
    f.restore();
  }
});

test("A bot made offline says hello when the internet is back, and a hello the line cut is said again", async () => {
  let down = false;
  let hit: (() => void) | undefined;
  const f = fakeTool((_t, sink) => {
    hit?.();
    if (down) sink.error(DOWN);
    else sink.text("Hello.");
  });
  const e = boot();
  const make = (name: string) => e.call<{ threadId: string }>("bots.create", { name, face: { shape: "round", tint: "teal" }, agent: "@claude:claude-opus-5-5" });
  try {
    e.runtime.net.tell(false);
    const b = await make("Kit");
    await tick(50);
    assert.equal(f.texts.length, 0, "it was sent with no line to send it on");
    e.runtime.net.tell(true);
    await back();
    await until(() => e.store.thread(b.threadId).status === "done", "it never says hello");
    assert.equal(f.texts.length, 1);
    down = true;
    hit = () => e.runtime.net.tell(false);
    const c = await make("Ada");
    await until(() => e.store.thread(c.threadId).problem?.waits === true, "the line didn't cut it");
    down = false;
    hit = undefined;
    e.runtime.net.tell(true);
    await back();
    await until(() => e.store.thread(c.threadId).status === "done", "it isn't said again");
    assert.equal(f.texts.length, 3);
    assert.equal(f.texts[2].text, f.texts[1].text, "it was told only to go on");
  } finally {
    e.runtime.net.stop();
    f.restore();
  }
});
