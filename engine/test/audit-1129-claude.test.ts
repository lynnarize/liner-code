/*
  The 2026-11-29 audit's Claude Code findings: the level a plan you approve leaves the session at, which sessions the idle
  close may end, and what Liner Code says when Claude Code's Auto refuses a call. Against a stand-in for the SDK's query()
  (claude-sdk-stand-in.ts) and, for the thread's level, a faked Claude Code behind the real Runtime, as turns.test.ts does. Run
  with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Access, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { claude } from "../src/providers/claude.ts";
import { providers, Runtime } from "../src/runtime.ts";
import type { OpenOptions, Provider, TurnSink } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";
import { opts, recorder, result, standIn, tick, until, type Stand } from "./claude-sdk-stand-in.ts";

type Ask = (n: string, i: Record<string, unknown>, o: Record<string, unknown>) => Promise<{ behavior: string }>;
const init = (permissionMode: string) => ({ type: "system", subtype: "init", session_id: "s", uuid: "i", tools: [], mcp_servers: [], model: "m", permissionMode, slash_commands: [], apiKeySource: "user", cwd: "/tmp", output_style: "default" });
/** Its settings read from empty folders, never this Mac's own Claude settings. */
const bare = () => ({ PATH: "", CLAUDE_CONFIG_DIR: mkdtempSync(join(tmpdir(), "lc-cfg-")) });
const access = (s: unknown) => (s as { access: Access }).access;

/** A turn opened on stand-in `made[0]`: its message sent and its init emitted, ended by `end`. */
async function begin(made: Stand[], s: ReturnType<typeof claude.open>, sink: TurnSink, mode: string) {
  const going = s.turn("go", sink, new AbortController().signal);
  await until(() => made[0]?.sent.length === 1, "the message went");
  made[0].emit(init(mode));
  await tick(20);
  return { going, end: async () => (made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] })), await going) };
}

test("A plan approved at Manual or Full leaves the session at its own level, and only a plan from Read only moves it to Auto", async () => {
  const cases: [Access, string, string, Access][] = [
    ["ask", "default", "default", "ask"],
    ["edits", "acceptEdits", "acceptEdits", "edits"],
    ["full", "acceptEdits", "acceptEdits", "full"],
    ["read", "plan", "auto", "auto"],
  ];
  for (const [level, started, after, ends] of cases) {
    const { made, restore } = standIn();
    try {
      const s = claude.open(opts({ access: level, env: bare(), cwd: mkdtempSync(join(tmpdir(), "lc-cwd-")) }));
      const { sink } = recorder();
      const t = await begin(made, s, sink, started);
      const ask = made[0].options.canUseTool as Ask;
      // Claude Code's own way into plan mode, outside Read only (allowed here: the recorder allows every card).
      assert.equal((await ask("EnterPlanMode", {}, { signal: new AbortController().signal, toolUseID: "e" })).behavior, "allow");
      assert.equal((await ask("ExitPlanMode", { plan: "# Do it" }, { signal: new AbortController().signal, toolUseID: "p" })).behavior, "allow");
      await tick();
      assert.deepEqual(made[0].modes, [after], `${level}: Claude Code goes back to ${after}`);
      assert.equal(access(s), ends, `${level}: the session ends at ${ends}`);
      await t.end();
      s.close();
    } finally {
      restore();
    }
  }
});

const info = (id: ProviderInfo["id"], models: string[]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: models.map((m) => ({ id: m, label: m, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true } });
const ready = [info("claude", ["claude-opus-5-5"])];

test("Approving a plan on a Manual thread keeps the thread at Manual, and one on a Read only thread goes on at Auto", async () => {
  const make: Provider = {
    id: "claude",
    detect: async () => ready[0],
    open: (_o: OpenOptions) => ({
      turn: async (_text, sink, signal) => {
        await sink.propose("Theme system", "1. Add a theme store", signal);
        sink.text("Built it.");
      },
      close() {},
    }),
  };
  const saved = providers.claude;
  providers.claude = make;
  try {
    for (const [level, ends] of [["ask", "ask"], ["full", "full"], ["read", "auto"]] as [Access, Access][]) {
      const home = mkdtempSync(join(tmpdir(), "lc-plan-"));
      const store = new Store(home);
      store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-plan-dir-")), git: false, createdAt: Date.now() });
      store.putThread({ id: "t", projectId: "p", title: "New session", agent: "forge", status: "idle", access: level, turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() } as Thread);
      const runtime = new Runtime(store, process.env);
      runtime.providerInfo = ready;
      const working = runtime.send("t", "add a theme system");
      await until(() => store.timeline("t").some((x) => x.kind === "proposal" && x.state === "asking"), "the plan asks");
      const plan = store.timeline("t").find((x) => x.kind === "proposal")!;
      runtime.answerProposal("t", plan.id, true);
      await working;
      assert.equal(store.thread("t").access, ends, `${level}: the thread ends at ${ends}`);
    }
  } finally {
    providers.claude = saved;
  }
});

test("A plan card from Read only approved after the picker went to Manual leaves the thread and Claude Code at Manual", async () => {
  // The picker reaches the turn under way (api.ts threads.update, Runtime.accessChanged, the driver's setAccess), so the
  // driver and answerProposal read the same level when the plan is approved.
  const { made, restore } = standIn();
  try {
    const env = bare();
    const store = new Store(mkdtempSync(join(tmpdir(), "lc-plan-")));
    store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-plan-dir-")), git: false, createdAt: Date.now() });
    store.putThread({ id: "t", projectId: "p", title: "New session", agent: "forge", status: "idle", access: "read", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() } as Thread);
    const runtime = new Runtime(store, env);
    runtime.providerInfo = ready;
    const working = runtime.send("t", "plan a theme system");
    await until(() => made[0]?.sent.length === 1, "the message went");
    made[0].emit(init("plan"));
    await tick(20);
    const ask = made[0].options.canUseTool as Ask;
    const exiting = ask("ExitPlanMode", { plan: "# Do it" }, { signal: new AbortController().signal, toolUseID: "p" });
    await until(() => store.timeline("t").some((x) => x.kind === "proposal" && x.state === "asking"), "the plan asks");
    store.patchThread("t", { access: "ask" });
    await runtime.accessChanged("t", "read");
    const plan = store.timeline("t").find((x) => x.kind === "proposal")!;
    runtime.answerProposal("t", plan.id, true);
    assert.equal((await exiting).behavior, "allow");
    await tick();
    assert.equal(store.thread("t").access, "ask");
    assert.equal(made[0].modes.includes("auto"), false, `Claude Code never went to Auto: ${made[0].modes}`);
    assert.equal(made[0].modes.at(-1), "default");
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await working;
  } finally {
    restore();
  }
});

test("A session at Auto that Claude Code started in another mode is settled once its turn is done, since a reopen gets the same init", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts({ access: "auto", env: bare(), cwd: mkdtempSync(join(tmpdir(), "lc-cwd-")) }));
    const { r, sink } = recorder();
    const t = await begin(made, s, sink, "default");
    await until(() => made[0].modes.length === 1, "it stood in for Auto (autoRefused)");
    await t.end();
    assert.equal(r.notices.filter((n) => /stands in for it/.test(n.text)).length, 1);
    assert.equal(await s.settled!(), true);
    s.close();
  } finally {
    restore();
  }
});

test("A session whose approved plan from Read only put it and its thread at Auto is settled once its turn is done", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts({ access: "read", env: bare(), cwd: mkdtempSync(join(tmpdir(), "lc-cwd-")) }));
    const { sink } = recorder();
    const t = await begin(made, s, sink, "plan");
    const ask = made[0].options.canUseTool as Ask;
    assert.equal((await ask("ExitPlanMode", { plan: "1. Do it" }, { signal: new AbortController().signal, toolUseID: "p" })).behavior, "allow");
    await t.end();
    assert.equal(await s.settled!(), true, "reopened at the thread's Auto, it wouldn't plan again");
    s.close();
  } finally {
    restore();
  }
});

/** A call and its refused result, as Claude Code sends them when its Auto doesn't let the call run. */
const refused = (s: Stand, id: string, text: string) => {
  s.emit({ type: "assistant", parent_tool_use_id: null, uuid: `a-${id}`, session_id: "s", message: { id: `m-${id}`, role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command: "ls" } }] } });
  s.emit({ type: "user", parent_tool_use_id: null, uuid: `u-${id}`, session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error: true, content: text }] } });
};

test("A session whose Auto Claude Code refused mid-turn is not settled, since a reopen would have its calls refused again", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts({ access: "auto", env: bare(), cwd: mkdtempSync(join(tmpdir(), "lc-cwd-")) }));
    const { sink } = recorder();
    const t = await begin(made, s, sink, "auto");
    refused(made[0], "tu1", "Auto mode is unavailable: its safety check does not run for this session, so Bash was not run.");
    await tick(20);
    await t.end();
    assert.deepEqual(made[0].modes, ["acceptEdits"]);
    assert.equal(await s.settled!(), false);
    s.close();
  } finally {
    restore();
  }
});

test("A run of missing safety verdicts on Anthropic's own API keeps Claude Code's Auto and never says another service", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts({ access: "auto", env: bare(), cwd: mkdtempSync(join(tmpdir(), "lc-cwd-")) }));
    const { r, sink } = recorder();
    const t = await begin(made, s, sink, "auto");
    refused(made[0], "tu1", "Auto mode is unavailable: the server returned no safety verdict for 3 responses in a row, so Bash was not run and this turn has ended. Wait for the user's next message before doing anything further.");
    made[0].emit({ type: "system", subtype: "informational", level: "warning", content: "Auto mode is unavailable: the server returned no safety verdict for 3 responses in a row.", uuid: "w", session_id: "s" });
    await tick(20);
    await t.end();
    assert.deepEqual(made[0].modes, [], "Auto stays Claude Code's own");
    assert.equal(r.notices.some((n) => /another service/.test(n.text)), false);
    assert.equal(r.notices.some((n) => /no safety verdict/.test(n.text)), true, "Claude Code's own warning shows as it is");
    assert.equal(await s.settled!(), true);
    s.close();
  } finally {
    restore();
  }
});

test("A stop for calls whose safety check keeps giving no result keeps Claude Code's Auto, since Claude Code says the check may come back", async () => {
  // Claude Code 2.1.332's auto_mode_stop_no_result_for_calls, for a turn's call and for an agent's run (XLt("no_classifier_for_call")).
  for (const text of [
    "Auto mode is unavailable: its safety check keeps giving no result for this session's actions, so Bash was not run and this turn has ended. Wait for the user's next message before doing anything further.",
    "Auto mode is unavailable: its safety check keeps giving no result for this session's actions, so this agent was stopped before it finished. Nobody interrupted it; whatever it returned is partial. Starting it again may stop the same way.",
  ]) {
    const { made, restore } = standIn();
    try {
      const s = claude.open(opts({ access: "auto", env: bare(), cwd: mkdtempSync(join(tmpdir(), "lc-cwd-")) }));
      const { r, sink } = recorder();
      const t = await begin(made, s, sink, "auto");
      refused(made[0], "tu1", text);
      await tick(20);
      await t.end();
      assert.deepEqual(made[0].modes, [], "Auto stays Claude Code's own");
      assert.equal(r.notices.some((n) => /stands in for it|another service/.test(n.text)), false);
      assert.equal(await s.settled!(), true);
      s.close();
    } finally {
      restore();
    }
  }
});

test("Auto refused on Anthropic's own API stands in for it without saying the session goes through another service", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts({ access: "auto", env: bare(), cwd: mkdtempSync(join(tmpdir(), "lc-cwd-")) }));
    const { r, sink } = recorder();
    const t = await begin(made, s, sink, "auto");
    refused(made[0], "tu1", "Auto mode is unavailable: its safety check does not run for this session, so Bash was not run.");
    await tick(20);
    await t.end();
    const ours = r.notices.filter((n) => /stands in for it/.test(n.text));
    assert.equal(ours.length, 1);
    assert.doesNotMatch(ours[0].text, /another service/);
    assert.match(ours[0].text, /Send again what was refused/);
    s.close();
  } finally {
    restore();
  }
});

test("Auto refused through someone's own ANTHROPIC_BASE_URL still says the session goes through another service", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts({ access: "auto", env: { ...bare(), ANTHROPIC_BASE_URL: "http://127.0.0.1:48500" }, cwd: mkdtempSync(join(tmpdir(), "lc-cwd-")) }));
    const { r, sink } = recorder();
    const t = await begin(made, s, sink, "auto");
    refused(made[0], "tu1", "Auto mode is unavailable: its safety check does not run for this session, so Bash was not run.");
    await tick(20);
    await t.end();
    assert.equal(r.notices.filter((n) => /another service/.test(n.text)).length, 1);
    s.close();
  } finally {
    restore();
  }
});

test("A card for a Write or an Edit of a file under home outside the project names it from home (~/.zshrc), as the other cards do, and keeps the whole path in its File field", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-home-"));
  const was = process.env.HOME;
  process.env.HOME = home;
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts({ access: "ask", env: bare(), cwd: mkdtempSync(join(tmpdir(), "lc-cwd-")) }));
    const { sink } = recorder();
    const cards: { title: string; fields: { label: string; value: string }[] }[] = [];
    sink.approve = async (req) => (cards.push(req), { allow: false });
    const t = await begin(made, s, sink, "default");
    const ask = made[0].options.canUseTool as Ask;
    const plist = join(home, "Library", "LaunchAgents", "x.plist");
    await ask("Write", { file_path: join(home, ".zshrc"), content: "export X=1" }, { signal: new AbortController().signal, toolUseID: "w" });
    await ask("Edit", { file_path: plist, old_string: "a", new_string: "b" }, { signal: new AbortController().signal, toolUseID: "e" });
    assert.deepEqual(cards.map((c) => c.title), ["Write ~/.zshrc", "Edit ~/Library/LaunchAgents/x.plist"]);
    assert.equal(cards[1].fields.find((f) => f.label === "File")?.value, plist, "the File field is the path itself, which Auto judges");
    await t.end();
    s.close();
  } finally {
    restore();
    process.env.HOME = was;
  }
});

test("Claude Code's own WebSearch and WebFetch asks are marked as its built-in web tools, and an MCP server's tool named for the web isn't", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts({ access: "ask", env: bare(), cwd: mkdtempSync(join(tmpdir(), "lc-cwd-")) }));
    const { sink } = recorder();
    const asked: { tool: string; web?: string }[] = [];
    const t = await begin(made, s, { ...sink, approve: async (req) => (asked.push({ tool: req.tool, ...(req.web ? { web: req.web } : {}) }), { allow: true }) }, "default");
    const ask = made[0].options.canUseTool as Ask;
    const o = (id: string) => ({ signal: new AbortController().signal, toolUseID: id });
    await ask("WebSearch", { query: "tide tables" }, o("a"));
    await ask("WebFetch", { url: "https://tides.example", prompt: "today" }, o("b"));
    await ask("mcp__websearch__WebSearch", { query: "tide tables" }, o("c"));
    assert.deepEqual(asked, [{ tool: "WebSearch", web: "web search" }, { tool: "WebFetch", web: "web fetch" }, { tool: "mcp__websearch__WebSearch" }]);
    await t.end();
    s.close();
  } finally {
    restore();
  }
});
