/*
  Faults the fakes in the other tests let by, found by driving the installed Claude Code (2.1.354) and Codex (codex-cli 0.179.0)
  against a fake API, and again (2.1.357, codex-cli 0.180.0): what can't be undone running unasked at Full on Codex, a key read
  unasked at Auto on Claude Code, a turn of its own heard of too late, and what a session is told later never reaching its model.
  Codex's list of models read backwards, a turn Codex gave up on with no internet that never went on, the words
  typed with a no that Codex's model never saw, a secret's card with a button that refuses, a model that isn't there and a
  server that holds back told as other things, two context sizes for one session, and steps named after their tool.
  Run with `node --test engine/test/real-tool-faults.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Item, ModelInfo, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { STUCK_MS, strongerThan, strongPick, WAKE_QUIET_MS } from "../../contracts/src/index.ts";
import { rowAskOf } from "../../ui/src/app/inbox-list.ts";
import { linerTitle } from "../src/agent-tools.ts";
import { kindOf } from "../src/problems.ts";
import { claude, resultError } from "../src/providers/claude.ts";
import { CodexServerSession } from "../src/providers/codex-server.ts";
import { codex } from "../src/providers/codex.ts";
import type { OpenOptions, TurnSink, WakeTurn } from "../src/providers/types.ts";
import { remember } from "../src/memory.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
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

/** What Codex is answered at Full for each ask it makes, in a turn and with none open, and what came to the person as a card. */
async function askedAtFull(guard: boolean, asks: { method?: string; params: Record<string, unknown> }[]) {
  const dir = mkdtempSync(join(tmpdir(), "lc-faults-full-"));
  const [file, log] = [join(dir, "codex"), join(dir, "log")];
  writeFileSync(file, `#!/usr/bin/env node
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
const asks = ${JSON.stringify(asks)};
const ask = (from) => asks.forEach((a, i) => send({ id: from + i, method: a.method || "item/commandExecution/requestApproval", params: { threadId: "t-1", turnId: from === 900 ? "turn-1" : "turn-of-an-agent", itemId: "c-" + (from + i), cwd: "/tmp", ...a.params } }));
const end = () => send({ method: "turn/completed", params: { threadId: "t-1", turn: { id: "turn-1", status: "completed" } } });
let buf = "", left = asks.length;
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
    else if (m.method === "turn/start") { send({ id: m.id, result: { turn: { id: "turn-1" } } }); ask(900); if (!left) end(); }
    else if (m.id >= 900 && m.id < 950 && !--left) { end(); setTimeout(() => ask(950), 50); }
    else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`, { mode: 0o755 });
  const cards: string[] = [];
  const s = new CodexServerSession({ cwd: dir, model: "default", effort: "", access: "full", soul: "", guard, env: { ...process.env, LINER_BIN_CODEX: file } } as OpenOptions);
  const read = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { id?: number; method?: string; params?: { approvalPolicy?: string }; result?: { decision?: string } });
  try {
    await s.turn("go", { ...recorder().sink, approve: async (r) => (cards.push(r.title), { allow: false }) } as TurnSink, new AbortController().signal);
    await until(() => read().filter((m) => m.id! >= 950 && m.result).length === asks.length, "the asks with no turn open are answered");
  } finally {
    await s.close();
  }
  const said = (from: number) => asks.map((_, i) => read().find((m) => m.id === from + i && m.result)?.result?.decision);
  return { policy: read().find((m) => m.method === "turn/start")?.params?.approvalPolicy, turn: said(900), later: said(950), cards };
}

test("At Full access on Codex a command that can't be undone comes to you, and what can be goes ahead with no card, an agent's in the background too", async () => {
  // Codex asks about more than it did by itself, so what only names such a step goes ahead too: a search for one, words about one written to a file, another tool's own rm.
  const free = [...["npm test", "/bin/zsh -lc 'echo hi > one.txt'", "grep -rn sudo . | head -3", "cat > install.md <<'EOF'\nRun sudo apt install jq\nEOF", `/bin/zsh -lc "cat > a.md <<'EOF'\nIt's done"'! Run sudo x\nEOF'`, "docker rm -f web", "rm one.txt; tail -n 1 -f log"].map((command) => ({ params: { command } })), { method: "item/fileChange/requestApproval", params: {} }];
  const held = ["git push --force origin main", "git reset --hard HEAD", "sudo -n true", "npm publish", "cd . && git push -f", "rm -rf build", "rm -f one.txt", "cd app; /bin/rm -f one.txt", "git push \\\n  --force origin main", "git 'push' --force", "cat > a.sh <<'EOF'\ngit push --force\nEOF\nsh a.sh"].map((command) => ({ params: { command } }));
  const r = await askedAtFull(true, [...free, ...held]);
  assert.equal(r.policy, "untrusted", "Codex asks about each it doesn't know to be safe: left to judge, it asked about rm -f alone");
  assert.deepEqual(r.turn, [...free.map(() => "accept"), ...held.map(() => "decline")]);
  assert.equal(r.cards.length, held.length, "a card for each that can't be undone, and none for the rest");
  assert.deepEqual(r.later, r.turn, "with no turn open nobody is there to ask, and what can be undone goes on as it did");
  assert.equal((await askedAtFull(false, [])).policy, "on-request", "with the guard off Codex judges by itself, as before");
});

test("At Auto on Claude Code a read of a key outside the project is handed to Liner Code, which asks you, and a read of anything else or of the project's own files isn't", async () => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "lc-faults-auto-")));
  const other = realpathSync(mkdtempSync(join(tmpdir(), "lc-faults-other-")));
  mkdirSync(join(other, ".ssh"));
  writeFileSync(join(other, ".ssh", "id_ed25519"), "KEY");
  writeFileSync(join(other, ".env"), "A=1");
  symlinkSync(join(other, ".ssh"), join(cwd, "keys"));
  writeFileSync(join(cwd, "test.pem"), "x");
  mkdirSync(join(cwd, "my certs"));
  writeFileSync(join(cwd, "my certs", "a.pem"), "x");
  const { made, restore } = standIn();
  const steps = async (access: OpenOptions["access"], list: [string, Record<string, unknown>][]) => {
    const s = claude.open({ ...opts(), cwd, access });
    const at = made.length;
    try {
      const over = s.turn("go", recorder().sink, new AbortController().signal);
      await until(() => made.length > at && made[at].sent.length > 0, "the turn");
      const hook = (made[at].options.hooks as { PreToolUse: { hooks: ((i: unknown) => Promise<{ hookSpecificOutput?: { permissionDecision?: string } }>)[] }[] }).PreToolUse[0].hooks[0];
      const out: (string | undefined)[] = [];
      for (const [i, [tool_name, tool_input]] of list.entries()) out.push((await hook({ hook_event_name: "PreToolUse", tool_name, tool_input, tool_use_id: `u${i}`, cwd })).hookSpecificOutput?.permissionDecision);
      made[at].emit(result());
      await over;
      return out;
    } finally {
      await s.close();
    }
  };
  const keys: [string, Record<string, unknown>][] = [["Read", { file_path: join(other, ".ssh/id_ed25519") }], ["Read", { file_path: join(homedir(), ".ssh/id_none") }], ["Read", { file_path: join(cwd, "keys/id_ed25519") }], ["Read", { file_path: join(other, ".env") }], ["Grep", { pattern: "x", path: "~/.aws" }], ["Glob", { pattern: "~/.ssh/*" }], ["Bash", { command: "cat ~/.ssh/id_ed25519" }], ["Bash", { command: 'head "$HOME/.netrc"' }], ["Bash", { command: "cat keys/id_ed25519" }], ["Bash", { command: `cat ${join(other, ".env")}` }], ["Bash", { command: `cd .. && cp "${join(other, ".env")}" .` }], ["Bash", { command: `bash -c "cat ${other}/.ssh/id_ed25519"` }], ["Bash", { command: "cat ~/.ssh/id_*" }], ["Grep", { pattern: "PRIVATE KEY", path: "~" }]];
  const plain: [string, Record<string, unknown>][] = [["Read", { file_path: join(cwd, ".env") }], ["Read", { file_path: join(cwd, "test.pem") }], ["Read", { file_path: join(other, "notes.md") }], ["Bash", { command: "cat test.pem" }], ["Bash", { command: "npm test; echo $?" }], ...["node --env-file=.env app.js", "cat $PWD/test.pem", `cat "${cwd}/test.pem"`, "cat 'my certs/a.pem'", "find . -name '*.pem' | head", "grep -rn '\\.pem' .", "ls *.pem", "grep -rn '/.ssh/' .", "echo 'put the key in .env and server.pem' > note.txt"].map((command): [string, Record<string, unknown>] => ["Bash", { command }]), ["Write", { file_path: join(other, ".env") }], ["Grep", { pattern: "id_rsa" }]];
  try {
    assert.deepEqual(await steps("auto", [...keys, ...plain]), [...keys.map(() => "ask"), ...plain.map(() => undefined)]);
    assert.deepEqual(await steps("full", keys), keys.map(() => undefined), "Full access acts");
    assert.deepEqual(await steps("ask", keys), keys.map(() => undefined), "at Manual Claude Code asks about each by itself");
  } finally {
    restore();
  }
});

test("A turn Claude Code begins by itself after a background agent ended counts from its asking its model, not from the model's first word, which can take half a minute", async () => {
  const { made, restore } = standIn();
  const began: WakeTurn[] = [];
  const s = claude.open({ ...opts(), wake: (w) => void began.push(w) });
  const say = async (m: Record<string, unknown>) => (made[0].emit({ uuid: "u", session_id: "s", ...m }), await tick(20));
  try {
    const first = s.turn("Send an agent", recorder().sink, new AbortController().signal);
    await until(() => made.length > 0 && made[0].sent.length > 0, "the turn");
    await say({ type: "system", subtype: "task_started", task_id: "a1", tool_use_id: "call-1", description: "Look round", task_type: "local_agent" });
    await say(result());
    await first;
    // With nothing ended, a start and a question of its own (a title, a suggestion) are no turn.
    await say({ type: "system", subtype: "init" });
    await say({ type: "system", subtype: "status", status: "requesting" });
    assert.equal(began.length, 0);
    await say({ type: "system", subtype: "task_notification", task_id: "a1", status: "completed", output_file: "", summary: "Found it" });
    assert.equal(began.length, 0, "its word alone waits for whichever turn comes next");
    await say({ type: "system", subtype: "init" });
    await say({ type: "system", subtype: "status", status: "requesting" });
    assert.equal(began.length, 1, "it began, and nothing was said yet");
    const { r, sink } = recorder();
    const own = began[0].run(sink, new AbortController().signal);
    await say({ type: "assistant", parent_tool_use_id: null, message: { id: "m", model: "claude-opus-5-5", role: "assistant", content: [{ type: "text", text: "It found it." }], usage: zero } });
    await say(result());
    await own;
    assert.equal(began.length, 1, "one turn, not two");
    assert.match(r.said.map((x) => x.text).join(""), /It found it/);
  } finally {
    await s.close();
    restore();
  }
});

test("What Liner Code tells a Codex session after its first message reaches its model: once, and only where the words changed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-faults-told-"));
  const [file, log] = [join(dir, "codex"), join(dir, "log")];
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
    if (m.method === "thread/start" || m.method === "thread/resume") send({ id: m.id, result: { thread: { id: "t-1" } } });
    else if (m.method === "thread/inject_items" && fs.existsSync(${JSON.stringify(join(dir, "refuse"))})) { fs.rmSync(${JSON.stringify(join(dir, "refuse"))}); send({ id: m.id, error: { code: -1, message: "not now" } }); }
    else if (m.method === "turn/start") { send({ id: m.id, result: { turn: { id: "turn-1" } } }); send({ method: "turn/completed", params: { threadId: "t-1", turn: { id: "turn-1", status: "completed" } } }); }
    else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`, { mode: 0o755 });
  const saved = providers.codex;
  providers.codex = { ...codex, open: (o) => new CodexServerSession({ ...o, env: { ...process.env, LINER_BIN_CODEX: file } }) };
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-faults-told-home-")));
  store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: Date.now() });
  const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 };
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@codex:gpt-best", status: "idle", access: "ask", turns: 0, usage, createdAt: Date.now(), updatedAt: Date.now() } as Thread);
  const runtime = new Runtime(store, process.env);
  const model = (id: string) => ({ id, label: id, description: "" });
  runtime.providerInfo = [{ id: "codex", label: "Codex", available: true, adapter: true, login: "", models: [model("gpt-best")], supports: { approvals: true, resume: true, effort: true, plan: true } } as ProviderInfo];
  const told = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { method?: string; params?: { items?: { role: string; content: { text: string }[] }[] } }).filter((m) => m.method === "thread/inject_items").map((m) => m.params!.items![0]);
  const again = async (text: string) => (await runtime.closeThread("t"), await runtime.send("t", text));
  try {
    await runtime.send("t", "one");
    await again("two");
    assert.deepEqual(told(), [], "opened again with the same words, it is told nothing twice");
    remember(store.home, "p", "The harbour is called Foreshore.");
    await again("three");
    assert.equal(told().length, 1);
    assert.equal(told()[0].role, "developer", "Liner Code's own word, not the person's");
    assert.match(told()[0].content[0].text, /^From Liner Code: what you were told at the start has changed[\s\S]*The harbour is called Foreshore/);
    await again("four");
    assert.equal(told().length, 1, "and once");
    // Opened ahead as the person began to write, and closed with nothing sent: Codex never got the words, so they are still to say.
    remember(store.home, "p", "The pilot is called Marta.");
    await runtime.closeThread("t");
    await runtime.warm("t");
    await again("five");
    assert.equal(told().length, 2);
    // Codex wouldn't take them this once: said as the session next opens.
    writeFileSync(join(dir, "refuse"), "");
    remember(store.home, "p", "The tide turns at noon.");
    await again("six");
    await again("seven");
    await again("eight");
    assert.equal(told().length, 4, "tried twice, and no more once it went");
    // A session from before Liner Code kept what it told: nobody knows, so it is told once.
    store.patchThread("t", { told: undefined });
    await again("nine");
    await again("ten");
    assert.equal(told().length, 5);
  } finally {
    await runtime.shutdown();
    providers.codex = saved;
  }
});

test("A turn at Auto whose steps Claude Code couldn't check ends as done with its model's answer said once, and says which steps didn't run", async () => {
  const words = "Auto mode could not check some actions Claude tried, so they did not run: Write. To run them, try again or use another permission mode.";
  const m = result({ is_error: true, terminal_reason: "completed", result: "I couldn't write it.", errors: [`${words} [auto_mode_unchecked]`] });
  const { made, restore } = standIn();
  const s = claude.open({ ...opts(), access: "auto" });
  const { r, sink } = recorder();
  const errors: string[] = [];
  sink.error = (e) => void errors.push(e);
  try {
    const turn = s.turn("go", sink, new AbortController().signal);
    await until(() => made.length > 0 && made[0].sent.length > 0, "the turn");
    made[0].emit(m);
    await turn;
    assert.deepEqual(errors, []);
    assert.equal(r.said.map((x) => x.text).join(""), "I couldn't write it.");
    assert.deepEqual(r.notices.map((n) => n.text), [words]);
  } finally {
    await s.close();
    restore();
  }
  assert.equal(resultError(result({ is_error: true, terminal_reason: "completed", result: "It broke." }) as never), "It broke.", "any other failure is still one");
});
