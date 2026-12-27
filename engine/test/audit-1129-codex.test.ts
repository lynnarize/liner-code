/*
  The 2026-11-29 pre-release audit's Codex findings, pinned: asks stay with Liner Code whatever the person's Codex config says,
  Codex's own goals can't run turns after Liner's has ended, git's own folder still asks at Auto, Edits and Reviewer decides let an
  edit inside the project go as Claude Code's acceptEdits does, the summary Codex is asked for is the person's own, the live
  session's rate limits are read as it pushes them, and config.toml's model is its top-level one. Stand-in Codex processes log
  what they are sent. Run with `node --test engine/test/audit-1129-codex.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { systemTmpdir, tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Access, LimitWindow } from "../../contracts/src/index.ts";
import { codex, configuredModel } from "../src/providers/codex.ts";
import { codexConfigKey, codexWindows, CodexServerSession } from "../src/providers/codex-server.ts";
import type { ApprovalRequest, OpenOptions, TurnSink } from "../src/providers/types.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const opts = (extra: Partial<OpenOptions> = {}) => ({ cwd: tmpdir(), model: "default", effort: "medium", access: "edits", soul: "", guard: true, env: { PATH: process.env.PATH ?? "" }, ...extra }) as OpenOptions;
function sinkOf(cards: ApprovalRequest[] = [], allow = true, extra: Partial<TurnSink> = {}) {
  return {
    text: () => {}, reasoning: () => {}, tool: () => {}, plan: () => {},
    approve: async (req: ApprovalRequest) => (cards.push(req), { allow }), ask: async () => null, propose: async () => ({ approve: true }),
    usage: () => {}, session: () => {}, notice: () => {}, error: () => {}, limited: () => {}, ...extra,
  } as unknown as TurnSink;
}
/** A Node script at `name` that reads JSON lines and runs `on` for each (`m`), logging each to FAKE_LOG. */
function script(name: string, on: string) {
  const dir = mkdtempSync(join(tmpdir(), "lc-1129-codex-"));
  const file = join(dir, name);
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
    fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(m) + "\\n");
    ${on}
  }
});
`, { mode: 0o755 });
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  const read = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { method?: string; id?: number; params?: Record<string, unknown>; result?: unknown });
  return { file, log, dir, read };
}

/** A Codex app server whose turns end at once; FAKE_BEFORE is sent as the turn starts. */
const CODEX = `
switch (m.method) {
  case "initialize": send({ id: m.id, result: {} }); break;
  case "thread/start": send({ id: m.id, result: { thread: { id: "t-1" } } }); break;
  case "thread/resume": send({ id: m.id, result: { thread: { id: m.params.threadId } } }); break;
  case "turn/start":
    send({ id: m.id, result: { turn: { id: "turn-1" } } });
    for (const x of JSON.parse(process.env.FAKE_BEFORE || "[]")) send(x);
    setTimeout(() => send({ method: "turn/completed", params: { threadId: m.params.threadId, turn: { id: "turn-1", status: "completed" } } }), 20);
    break;
  default: if (m.id !== undefined) send({ id: m.id, result: {} });
}`;

/** One turn on a fresh stand-in Codex: what it was sent. */
async function oneTurn(extra: Partial<OpenOptions> = {}, env: Record<string, string> = {}, sink = sinkOf()) {
  const fake = script("codex", CODEX);
  const s = new CodexServerSession(opts({ ...extra, env: { ...process.env, ...env, LINER_BIN_CODEX: fake.file, FAKE_LOG: fake.log } }));
  await s.turn("go", sink, new AbortController().signal);
  await s.close();
  const sent = fake.read();
  return { opened: sent.find((m) => m.method === "thread/start" || m.method === "thread/resume")!, began: sent.find((m) => m.method === "turn/start")!.params! };
}

/* ------------------------------------------- codex-2 ------------------------------------------- */

test("codex app server: Liner answers every ask itself, so the thread and each turn tell Codex the reviewer is the user, whatever the person's Codex config says", async () => {
  for (const access of ["read", "ask", "edits", "auto", "review", "full"] as Access[]) {
    const { opened, began } = await oneTurn({ access });
    assert.equal(opened.method, "thread/start");
    assert.equal(opened.params!.approvalsReviewer, "user", `${access}: as the thread starts`);
    assert.equal(began.approvalsReviewer, "user", `${access}: with the turn`);
  }
  const { opened, began } = await oneTurn({ access: "edits", resume: "t-9" });
  assert.equal(opened.method, "thread/resume");
  assert.equal(opened.params!.approvalsReviewer, "user", "a resumed thread doesn't keep a reviewer it had");
  assert.equal(began.approvalsReviewer, "user");
});

/* ------------------------------------------- codex-3 ------------------------------------------- */

test("Codex's own goals are off on every thread Liner opens or resumes, and on exec, so no goal turn runs after Liner's turn has ended", async () => {
  const plain = await oneTurn();
  assert.equal((plain.opened.params!.config as Record<string, unknown> | null)?.["features.goals"], false, "a plain thread, with no MCP or config of its own");
  const resumed = await oneTurn({ resume: "t-9" });
  assert.equal(resumed.opened.method, "thread/resume");
  assert.equal((resumed.opened.params!.config as Record<string, unknown> | null)?.["features.goals"], false);
  // An endpoint's own config still has the last word.
  const own = await oneTurn({ config: { "features.goals": true } } as Partial<OpenOptions>);
  assert.equal((own.opened.params!.config as Record<string, unknown>)["features.goals"], true);

  const dir = mkdtempSync(join(tmpdir(), "lc-1129-exec-"));
  const file = join(dir, "codex");
  const log = join(dir, "args");
  writeFileSync(file, `#!/usr/bin/env node
require("fs").writeFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)));
process.stdin.resume();
process.stdin.on("end", () => process.stdout.write(JSON.stringify({ type: "thread.started", thread_id: "t" }) + "\\n"));
`, { mode: 0o755 });
  // Through exec: this binary has no app server Liner has seen.
  const s = codex.open(opts({ env: { ...process.env, LINER_BIN_CODEX: file } }));
  await s.turn("hi", sinkOf(), new AbortController().signal);
  s.close();
  const args = JSON.parse(readFileSync(log, "utf8")) as string[];
  const at = args.indexOf("features.goals=false");
  assert.ok(at > 0 && args[at - 1] === "-c", args.join(" "));
});

/* ------------------------------------------- codex-1 and codex-4: approvals ------------------------------------------- */

/** One request from a Codex app server at a level: the cards it brought and what Codex was told. */
async function codexRequest(access: Access, cwd: string, ask: object, before = "") {
  const fake = script("codex", `
if (m.method === "initialize") send({ id: m.id, result: {} });
else if (m.method === "thread/start") send({ id: m.id, result: { thread: { id: "root" } } });
else if (m.method === "turn/start") { send({ id: m.id, result: { turn: { id: "turn-1" } } }); ${before} send({ id: 900, ...${JSON.stringify(ask)} }); }
else if (m.id === 900) send({ method: "turn/completed", params: { threadId: "root", turn: { id: "turn-1", status: "completed" } } });
else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });`);
  const s = new CodexServerSession(opts({ cwd, access, env: { ...process.env, LINER_BIN_CODEX: fake.file, FAKE_LOG: fake.log } }));
  const cards: ApprovalRequest[] = [];
  await s.turn("hi", sinkOf(cards, true), new AbortController().signal);
  s.close();
  return { cards, reply: fake.read().find((m) => m.id === 900 && !m.method)?.result };
}
const patch = (path: string) => `send({ method: "item/started", params: { threadId: "root", turnId: "turn-1", item: { type: "fileChange", id: "p1", status: "inProgress", changes: [{ path: ${JSON.stringify(path)}, kind: "update" }] } } });`;
const fileChange = (extra: object = {}) => ({ method: "item/fileChange/requestApproval", params: { itemId: "p1", ...extra } });
const more = (fileSystem: object) => ({ method: "item/permissions/requestApproval", params: { itemId: "c1", permissions: { fileSystem } } });
function project() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-root-")));
  mkdirSync(join(root, ".git", "hooks"), { recursive: true });
  mkdirSync(join(root, ".codex"), { recursive: true });
  mkdirSync(join(root, "src"), { recursive: true });
  return root;
}

test("codex: at Auto more access to write into the project's git folder or its .codex or .agents folder still asks, as high, and so does an edit whose grantRoot is git's folder", async () => {
  const root = project();
  for (const w of [join(root, ".git"), join(root, ".git", "hooks"), join(root, ".codex"), join(root, ".agents")]) {
    for (const access of ["auto", "review", "edits"] as Access[]) {
      const r = await codexRequest(access, root, more({ write: [w] }));
      assert.equal(r.cards.length, 1, `${access}: ${w}`);
      assert.equal(r.cards[0].risk, "high", `${access}: ${w}, so neither the Reviewer nor a rule grants it`);
    }
  }
  // The deliberate part of Auto stays: a write in the project itself still goes by itself.
  assert.deepEqual((await codexRequest("auto", root, more({ write: [join(root, "src")] }))).cards, []);
  const granted = await codexRequest("auto", root, fileChange({ grantRoot: join(root, ".git") }), patch(join(root, "src", "a.ts")));
  assert.equal(granted.cards.length, 1);
  assert.equal(granted.cards[0].risk, "high");
  assert.equal(granted.cards[0].rule, undefined);
});

test("codex: at Edits on its own and at Reviewer decides an edit inside the project goes ahead with no card, as Claude Code's acceptEdits does; one outside it, into git's folder or with a grantRoot still asks", async () => {
  const root = project();
  for (const access of ["edits", "review"] as Access[]) {
    const r = await codexRequest(access, root, fileChange(), patch(join(root, "src", "a.ts")));
    assert.deepEqual(r.cards, [], access);
    assert.deepEqual(r.reply, { decision: "accept" }, access);
    const old = await codexRequest(access, root, { method: "applyPatchApproval", params: { callId: "p9", fileChanges: { [join(root, "src", "b.ts")]: {} } } });
    assert.deepEqual(old.cards, [], `${access}: the older method`);
    assert.deepEqual(old.reply, { decision: "approved" });
    for (const path of [join(homedir(), "lc-1129-never-made", "x.txt"), join(root, ".git", "hooks", "pre-commit")]) {
      const out = await codexRequest(access, root, fileChange(), patch(path));
      assert.equal(out.cards.length, 1, `${access}: ${path}`);
      assert.equal(out.cards[0].risk, "high");
    }
    assert.equal((await codexRequest(access, root, fileChange({ grantRoot: join(root, "src") }), patch(join(root, "src", "a.ts")))).cards.length, 1, `${access}: a grantRoot is more than this edit`);
    assert.equal((await codexRequest(access, root, fileChange())).cards.length, 1, `${access}: an edit that names no file`);
    assert.equal((await codexRequest(access, root, fileChange(), patch(join(root, ".codex", "config.toml")))).cards.length, 1, `${access}: Codex's own settings, which its sandbox keeps from it`);
  }
  assert.equal((await codexRequest("edits", root, { method: "item/commandExecution/requestApproval", params: { itemId: "c1", command: "npm test" } })).cards.length, 1, "Edits still asks before a command");
  assert.equal((await codexRequest("ask", root, fileChange(), patch(join(root, "src", "a.ts")))).cards.length, 1, "Ask first still asks about every edit");
});

test("codex: an edit that moves a file into git's own folder or out of the project asks as high at Edits, Reviewer decides and Auto, by where the file goes", async () => {
  const root = project();
  const moved = (to: string) => `send({ method: "item/started", params: { threadId: "root", turnId: "turn-1", item: { type: "fileChange", id: "p1", status: "inProgress", changes: [{ path: ${JSON.stringify(join(root, "a.sh"))}, kind: { type: "update", move_path: ${JSON.stringify(to)} } }] } } });`;
  for (const to of [join(root, ".git", "hooks", "pre-commit"), join(homedir(), "lc-1129-never-made", ".zshrc")]) {
    for (const access of ["edits", "review", "auto"] as Access[]) {
      const r = await codexRequest(access, root, fileChange(), moved(to));
      assert.equal(r.cards.length, 1, `${access}: a move to ${to}`);
      assert.equal(r.cards[0].risk, "high", `${access}: a move to ${to}`);
      assert.equal(r.cards[0].rule, undefined);
      assert.ok(r.cards[0].fields?.some((f) => f.label === "File" && to.endsWith(f.value)), `${access}: the card names where it goes`);
      const old = await codexRequest(access, root, { method: "applyPatchApproval", params: { callId: "p9", fileChanges: { [join(root, "a.sh")]: { type: "update", unified_diff: "", move_path: to } } } });
      assert.equal(old.cards.length, 1, `${access}: the older method, a move to ${to}`);
      assert.equal(old.cards[0].risk, "high");
    }
  }
  // A move that stays in the project is an edit like any other.
  assert.deepEqual((await codexRequest("edits", root, fileChange(), moved(join(root, "src", "b.sh")))).cards, []);
});

/* ------------------------------------------- codex-5 ------------------------------------------- */

test("codex app server: a turn asks for the reasoning summary the person's config.toml sets, or auto, never detailed on its own", async () => {
  const home = (toml: string) => {
    const dir = mkdtempSync(join(tmpdir(), "lc-1129-home-"));
    writeFileSync(join(dir, "config.toml"), toml);
    return { CODEX_HOME: dir };
  };
  assert.equal((await oneTurn({}, home(`model_reasoning_summary = "none"\n`))).began.summary, "none");
  assert.equal((await oneTurn({}, home(""))).began.summary, "auto");
  assert.equal((await oneTurn({}, home(`[profiles.x]\nmodel_reasoning_summary = "detailed"\n`))).began.summary, "auto", "a profile's setting isn't the top-level one");
  assert.equal((await oneTurn({ config: { model_reasoning_summary: "concise" } } as Partial<OpenOptions>, home(`model_reasoning_summary = "none"\n`))).began.summary, "concise", "an endpoint's own config wins, as it does on the thread");
});

/* ------------------------------------------- codex-6 ------------------------------------------- */

test("codex app server: the rate limits Codex pushes during a turn reach the Usage windows, labelled as the read gives them, and a usage limit says when it reopens", async () => {
  const T = 2_000_100_000;
  const update = (rateLimits: object) => ({ method: "account/rateLimits/updated", params: { rateLimits } });
  const windows: LimitWindow[] = [];
  const limits: (number | undefined)[] = [];
  const sink = sinkOf([], true, { window: (w: LimitWindow) => void windows.push(w), limited: (_m: string, until?: number) => void limits.push(until) } as Partial<TurnSink>);
  const failed = { method: "turn/completed", params: { threadId: "t-1", turn: { id: "turn-1", status: "failed", error: { message: "You've hit your usage limit.", codexErrorInfo: "usageLimitExceeded" } } } };
  const before = [
    update({ limitId: "codex", primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: T }, secondary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: T + 3600 } }),
    // Another model's own allowance, with no name to tell it by: not the main windows.
    update({ limitId: "spark", primary: { usedPercent: 90, windowDurationMins: 300, resetsAt: T } }),
    failed,
  ];
  await oneTurn({}, { FAKE_BEFORE: JSON.stringify(before) }, sink);
  const read = codexWindows({ limitId: "codex", limitName: null, primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: T }, secondary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: T + 3600 }, planType: null });
  assert.deepEqual(windows, read, "the same windows, by the same labels, as account/rateLimits/read gives");
  assert.deepEqual(windows.map((w) => [w.label, w.usedPercent, w.resetsAt, w.kind]), [["5-hour window", 40, T * 1000, "session"], ["Weekly", 100, (T + 3600) * 1000, "weekly"]]);
  assert.deepEqual(limits, [(T + 3600) * 1000], "the full window's reset");
});

/* ------------------------------------------- codex-7 ------------------------------------------- */

test("codex: the model config.toml picks is its top-level one, in either quotes, never a profile's or an agent's", () => {
  const env = (toml: string) => {
    const dir = mkdtempSync(join(tmpdir(), "lc-1129-model-"));
    writeFileSync(join(dir, "config.toml"), toml);
    return { CODEX_HOME: dir } as NodeJS.ProcessEnv;
  };
  assert.equal(configuredModel(env(`[profiles.cheap]\nmodel = "gpt-5-mini"\n`)), undefined);
  assert.equal(configuredModel(env(`approval_policy = "never"\n[agents.x]\nmodel = "gpt-5-mini"\n`)), undefined);
  assert.equal(configuredModel(env(`model = 'gpt-5'\n[profiles.cheap]\nmodel = "gpt-5-mini"\n`)), "gpt-5");
  assert.equal(configuredModel(env(`# mine\n  model = "gpt-5.1" # the one\n`)), "gpt-5.1");
  assert.equal(codexConfigKey(env(`model_reasoning_summary = "none"\n`), "model_reasoning_summary"), "none");
});

test("codex: at Auto more access to write the temporary folder the project is in, or the project itself, asks as high, since its git folder is in there; another temporary folder still goes", async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-holds-")));
  const root = join(top, "proj");
  mkdirSync(join(root, ".git", "hooks"), { recursive: true });
  mkdirSync(join(root, "src"), { recursive: true });
  const temp = realpathSync(systemTmpdir());
  for (const w of [temp, top, root]) {
    const r = await codexRequest("auto", root, more({ write: [w] }));
    assert.equal(r.cards.length, 1, w);
    assert.equal(r.cards[0].risk, "high", w);
    const granted = await codexRequest("auto", root, fileChange({ grantRoot: w }), patch(join(root, "src", "a.ts")));
    assert.equal(granted.cards.length, 1, `grantRoot ${w}`);
    assert.equal(granted.cards[0].risk, "high", `grantRoot ${w}`);
  }
  const other = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-other-")));
  assert.deepEqual((await codexRequest("auto", root, more({ write: [other] }))).cards, []);
  assert.deepEqual((await codexRequest("auto", root, more({ write: [join(root, "src")] }))).cards, []);
});

test("codex: a command asked as argv keeps each argument whole on its card, so a login shell's script reads as the script and a path with a space stays one word", async () => {
  const root = project();
  const script = await codexRequest("ask", root, { method: "execCommandApproval", params: { callId: "c1", command: ["/bin/zsh", "-lc", "npm test"], cwd: root } });
  assert.equal(script.cards[0]?.fields.find((f) => f.label === "Command")?.value, "npm test");
  const spaced = await codexRequest("ask", root, { method: "execCommandApproval", params: { callId: "c2", command: ["cat", "/x/Application Support/Google/Chrome/Default/Cookies"], cwd: root } });
  assert.equal(spaced.cards[0]?.fields.find((f) => f.label === "Command")?.value, "cat '/x/Application Support/Google/Chrome/Default/Cookies'");
});
