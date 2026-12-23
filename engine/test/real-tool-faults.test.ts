/*
  Faults the fakes in the other tests let by, found by driving the installed Claude Code (2.1.354) and Codex (codex-cli 0.179.0)
  against a fake API: Codex's list of models read backwards, a turn Codex gave up on with no internet that never went on, the words
  typed with a no that Codex's model never saw, a secret's card with a button that refuses, a model that isn't there and a
  server that holds back told as other things, two context sizes for one session, and steps named after their tool.
  Run with `node --test engine/test/real-tool-faults.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Item, ModelInfo, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { STUCK_MS, strongerThan, strongPick, WAKE_QUIET_MS } from "../../contracts/src/index.ts";
import { rowAskOf } from "../../ui/src/app/inbox-list.ts";
import { linerTitle } from "../src/agent-tools.ts";
import { kindOf } from "../src/problems.ts";
import { claude, resultError } from "../src/providers/claude.ts";
import { CodexServerSession } from "../src/providers/codex-server.ts";
import { codex } from "../src/providers/codex.ts";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";
import { opts, recorder, result, standIn, tick, until, zero } from "./claude-sdk-stand-in.ts";

/** A `codex` that answers `debug models` with this list, as codex-cli 0.179.0 orders it: by nothing, with 1 the first priority. */
function codexWith(models: { slug: string; priority?: number }[], config = "") {
  const dir = mkdtempSync(join(tmpdir(), "lc-faults-"));
  const file = join(dir, "codex");
  writeFileSync(file, `#!/usr/bin/env node
const a = process.argv.slice(2).join(" ");
if (a === "debug models") console.log(${JSON.stringify(JSON.stringify({ models: models.map((m) => ({ ...m, display_name: m.slug.toUpperCase(), visibility: "list" })) }))});
else if (a === "--version") console.log("codex-cli 0.179.0");
`, { mode: 0o755 });
  if (config) writeFileSync(join(dir, "config.toml"), config);
  return { PATH: process.env.PATH, HOME: dir, CODEX_HOME: dir, LINER_BIN_CODEX: file } as NodeJS.ProcessEnv;
}
const LISTED = [{ slug: "gpt-old", priority: 14 }, { slug: "gpt-best", priority: 1 }, { slug: "gpt-unranked" }, { slug: "gpt-sol", priority: 2 }];

test("Codex's models are listed strongest first, by its own priority, so a new session starts on its best one and a bot asks for a stronger one, not an older one", async () => {
  const info = await codex.detect(codexWith(LISTED));
  assert.deepEqual(info.models.map((m) => m.id), ["gpt-best", "gpt-sol", "gpt-old", "gpt-unranked"]);
  assert.equal(info.models.find((m) => m.isDefault)?.id, "gpt-best");
  assert.deepEqual(strongPick({ agent: "@codex:gpt-sol" }, {}, [info as ProviderInfo]), { agent: "@codex:gpt-best" });
  assert.equal(strongPick({ agent: "@codex:gpt-best" }, {}, [info as ProviderInfo]), undefined);
});

test("The model config.toml sets is Codex's default without being called its strongest", async () => {
  const info = await codex.detect(codexWith(LISTED, 'model = "gpt-old"\n'));
  assert.equal(info.models.find((m) => m.isDefault)?.id, "gpt-old");
  assert.equal(info.models.filter((m) => m.isDefault).length, 1);
  assert.equal(strongerThan({ agent: "@codex:gpt-old" }, { agent: "@codex:gpt-best" }, [info as ProviderInfo]), false);
});

test("Of Claude Code's models the dearer is the stronger, as it lists the one it recommends before the one for the hardest work", () => {
  const model = (id: string, output: string): ModelInfo => ({ id, label: id, description: "", price: { input: "$1", output } });
  const all = [{ id: "claude", label: "Claude Code", available: true, models: [model("opus", "$20"), model("fable", "$40"), model("sonnet", "$10"), model("haiku", "$0.50")] }] as unknown as ProviderInfo[];
  assert.equal(strongerThan({ agent: "@claude:fable" }, { agent: "@claude:opus" }, all), true);
  assert.equal(strongerThan({ agent: "@claude:haiku" }, { agent: "@claude:sonnet" }, all), false);
  assert.deepEqual(strongPick({ agent: "@claude:opus" }, {}, all), { agent: "@claude:fable" }, "there is one above the first of the list");
  assert.deepEqual(strongPick({ agent: "@claude:sonnet" }, {}, all), { agent: "@claude:opus" }, "the first stronger one it lists, not the dearest");
  assert.deepEqual(strongPick({ agent: "@claude:opus", strong: { agent: "@claude:fable" } }, {}, all), { agent: "@claude:fable" }, "and one you picked is asked about");
});

test("What Codex says when it gives up with no internet is a lost line, so the turn waits for it", () => {
  assert.equal(kindOf("stream disconnected before completion: error sending request"), "network");
  assert.equal(kindOf("stream disconnected before completion: error sending request for url (https://chatgpt.com/backend-api/codex/responses)"), "network");
});

test("What you ask for instead as you say no reaches Codex's model, as a word from you after the no, and a plain no sends nothing", async () => {
  for (const reason of ["Use the staging table", undefined]) {
    const dir = mkdtempSync(join(tmpdir(), "lc-faults-no-"));
    const file = join(dir, "codex");
    const log = join(dir, "log");
    writeFileSync(file, `#!/usr/bin/env node
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(m) + "\\n");
    if (m.method === "thread/start") send({ id: m.id, result: { thread: { id: "t-1" } } });
    else if (m.method === "turn/start") {
      send({ id: m.id, result: { turn: { id: "turn-1" } } });
      send({ id: 900, method: "item/commandExecution/requestApproval", params: { threadId: "t-1", turnId: "turn-1", itemId: "c-1", command: "psql prod", cwd: "/tmp" } });
    } else if (m.id === 900) setTimeout(() => send({ method: "turn/completed", params: { threadId: "t-1", turn: { id: "turn-1", status: "completed" } } }), 120);
    else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`, { mode: 0o755 });
    const s = new CodexServerSession({ cwd: tmpdir(), model: "default", effort: "", access: "ask", soul: "", guard: true, env: { ...process.env, LINER_BIN_CODEX: file } } as OpenOptions);
    await s.turn("go", { ...recorder().sink, approve: async () => ({ allow: false, ...(reason ? { reason } : {}) }) } as TurnSink, new AbortController().signal);
    await s.close();
    const sent = readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { id?: number; method?: string; result?: { decision?: string }; params?: unknown });
    const no = sent.findIndex((m) => m.id === 900);
    assert.equal(sent[no].result?.decision, "decline");
    const steer = sent.findIndex((m) => m.method === "turn/steer");
    if (!reason) assert.equal(steer, -1);
    else {
      assert.ok(steer > no, "after the no");
      assert.match(JSON.stringify(sent[steer].params), /The user said no to that step, and asks instead: Use the staging table/);
    }
  }
});

test("A secret's row in the Inbox offers no yes that its card would refuse: it is answered on the card, and any other ask still has its Allow once", () => {
  const t = { id: "t", status: "waiting", turns: 1 } as Thread;
  const ask = (o: Record<string, unknown>) => ({ id: "i", kind: "approval", turn: 1, at: 1, tool: "x", title: "Needs KEY", risk: "medium", fields: [], state: "asking", ...o }) as unknown as Item;
  assert.deepEqual(rowAskOf(t, [ask({ secret: { name: "KEY", have: false, project: "p" } })])?.choices, []);
  assert.deepEqual(rowAskOf(t, [ask({ fields: [{ label: "Command", value: "ls" }] })])?.choices.map((c) => c.label), ["Allow once"]);
});

/** What a turn on Claude Code ended with, from the frames it sent. */
async function ended(frames: unknown[], size?: number) {
  const { made, restore } = standIn();
  const s = claude.open(opts());
  const { r, sink } = recorder();
  const out = { errors: [] as [string, string?][], limits: [] as string[], used: r.used };
  sink.error = (m, o) => void out.errors.push([m, o?.why]);
  sink.limited = (m) => void out.limits.push(m);
  const { sdk } = await import("../src/providers/claude.ts");
  const query = sdk.query;
  if (size) sdk.query = ((a: never) => Object.assign(query(a), { getContextUsage: async () => ({ maxTokens: size }) })) as typeof sdk.query;
  try {
    const turn = s.turn("go", sink, new AbortController().signal);
    await until(() => made.length > 0 && made[0].sent.length > 0, "the turn");
    for (const f of frames) (made[0].emit(f), await tick());
    await turn;
    return out;
  } finally {
    await s.close();
    restore();
  }
}
const failed = (status: number, text: string) => result({ is_error: true, terminal_reason: "api_error", api_error_status: status, result: text });

test("A model Claude Code can't use is said by its name, not as repeated API errors", async () => {
  const said = resultError(failed(404, "There's an issue with the selected model (claude-x-9). It may not exist or you may not have access to it. Run --model to pick a different model.") as never)!;
  assert.match(said, /can't use the model claude-x-9.*Pick another model/);
  assert.equal(kindOf(said), "model");
});

test("Claude's servers holding requests back for a moment isn't your plan used up, and a plan that is used up still is", async () => {
  const short = await ended([{ type: "rate_limit_event", rate_limit_info: { status: "rejected", isUsingOverage: false }, uuid: "r", session_id: "s" }, failed(429, "API Error: Server is temporarily limiting requests (not your usage limit) · Too many requests")]);
  assert.deepEqual(short.limits, []);
  assert.match(short.errors[0][0], /holding requests back for a moment\. It isn't your plan's limit/);
  assert.equal(short.errors[0][1], "overloaded");
  const real = await ended([{ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour", resetsAt: 1_900_000_000 }, uuid: "r", session_id: "s" }, failed(429, "You've hit your limit")]);
  assert.deepEqual([real.limits, real.errors], [["Your Claude plan's 5-hour limit is used up."], []]);
});

test("A session's context is the size Claude Code itself works to, the one its own list of what fills it gives, not the model's largest", async () => {
  const answer = { type: "assistant", parent_tool_use_id: null, uuid: "a", session_id: "s", message: { id: "m", model: "claude-opus-5-5", role: "assistant", content: [{ type: "text", text: "Hi" }], usage: zero } };
  const usage = { "claude-opus-5-5": { inputTokens: 5, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, webSearchRequests: 0, costUSD: 0, contextWindow: 1_000_000, maxOutputTokens: 1 } };
  assert.equal((await ended([answer, result({ modelUsage: usage })], 400_000)).used.at(-1)?.contextWindow, 400_000);
  assert.equal((await ended([answer, result({ modelUsage: usage })])).used.at(-1)?.contextWindow, 1_000_000, "one that can't say keeps the model's own");
});

test("A turn isn't called stuck before the answer its tool asks for again, five minutes into a silence, had time to come", () => {
  for (const ms of [STUCK_MS, WAKE_QUIET_MS]) assert.ok(ms >= 6.5 * 60_000);
});

test("The steps of bots that work together read in plain words, never as a tool's name", () => {
  assert.equal(linerTitle("bot_message", { to: "@Keel", message: "x" }), "Write to Keel");
  assert.equal(linerTitle("bot_plan", { project: "Foreshore", rows: [] }), "Show a plan for Foreshore");
  assert.equal(linerTitle("group_ask", { to: "Keel" }), "Ask Keel");
  for (const tool of ["bot_message", "bot_plan", "group_ask"]) assert.doesNotMatch(linerTitle(tool, {}) ?? "", /_|Liner Code ·/);
});
