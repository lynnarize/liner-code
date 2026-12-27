/*
  The 2026-11-29 pre-release audit's findings on what an ACP agent reaches by itself: a read-only command's glob or brace word,
  read places Liner Code can't check, folders outside the project at Auto, other tools' sign-ins, the agent's own file reads,
  a Hermes session that is gone, asks after Stop on a turn Hermes began by itself, Auto's temporary-folder writes into the
  person's checkout, and the add-on sandbox's shell startup files. Each test failed before its fix. The agents are small Node
  scripts speaking ACP over stdio. Run with `node --test engine/test/audit-1129-acp-access.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Access, ProviderInfo } from "../../contracts/src/index.ts";
import { acpProvider, autoReadWord, commandWords, followsLinks, homeTitle, leaves, listsNames, outsideWord, OWN_WAITS, reachWhy, readableOutside, runWords, secretFile, type AcpSpec } from "../src/providers/acp.ts";
import { ResumeFailed, type ApprovalRequest, type OpenOptions, type TurnSink, type WakeTurn } from "../src/providers/types.ts";
import { sandboxed, sandboxProfile } from "../src/dsh-hosts.ts";
import { namesSecret } from "../src/risk.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, what: string, ms = 4000) {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await tick();
  assert.ok(ok(), what);
}

function script(name: string, on: string) {
  const dir = mkdtempSync(join(tmpdir(), "lc-1129-agent-"));
  const file = join(dir, name);
  writeFileSync(file, `#!/usr/bin/env node
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
const seen = (word) => fs.readFileSync(process.env.FAKE_LOG, "utf8").split("\\n").filter((l) => l.includes(word)).length;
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
    ${on}
  }
});
`, { mode: 0o755 });
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  return { file, log, read: () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) };
}

/** An agent that sends the client its requests one by one as its prompt starts, and ends the turn on the last reply. */
const ACP_ASKS = `
switch (m.method) {
  case "initialize": send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: {} } }); break;
  case "session/new": send({ id: m.id, result: { sessionId: "s-new" } }); break;
  case "session/prompt":
    global.prompt = m.id;
    global.asks = [].concat(JSON.parse(process.env.FAKE_ASK));
    global.next = 0;
    send({ jsonrpc: "2.0", id: 900, ...global.asks[0] });
    break;
  default:
    if (m.id >= 900) {
      global.next++;
      if (global.next < global.asks.length) send({ jsonrpc: "2.0", id: 900 + global.next, ...global.asks[global.next] });
      else send({ id: global.prompt, result: { stopReason: "end_turn" } });
    } else if (m.id !== undefined) send({ id: m.id, result: {} });
}`;

function recorder(allow = false) {
  const r = { cards: [] as ApprovalRequest[], notices: [] as string[], text: "" };
  const sink = {
    text: (d: string) => void (r.text += d), reasoning: () => {}, tool: () => {}, plan: () => {},
    approve: async (req: ApprovalRequest) => (r.cards.push(req), { allow }), ask: async () => null, propose: async () => ({ approve: true }),
    usage: () => {}, session: () => {}, notice: (t: string) => void r.notices.push(t), error: () => {}, limited: () => {},
  } as unknown as TurnSink;
  return { r, sink };
}

/** One request from an ACP agent at a level, and what came back to it; `levels` makes it an agent whose Read only Liner Code holds. */
async function acpRequest(method: string, params: object, access: Access, cwd: string, spec: Partial<AcpSpec> = {}) {
  const fake = script("agent", ACP_ASKS);
  const s = acpProvider("acp.fake" as ProviderInfo["id"], { label: "Fake", cmd: [fake.file], login: "", ...spec }).open({ cwd, model: "default", effort: "medium", access, soul: "", guard: true, env: { ...process.env, FAKE_LOG: fake.log, FAKE_ASK: JSON.stringify({ method, params }) } } as OpenOptions);
  const { r, sink } = recorder();
  await s.turn("go", sink, new AbortController().signal);
  s.close();
  return { reply: fake.read().find((m) => m.id === 900 && !m.method), cards: r.cards };
}
const options = [{ optionId: "yes", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }];
const LEVELS: Partial<AcpSpec> = { modes: { read: "plan" } };
async function acpStep(toolCall: object, access: Access, cwd: string, spec: Partial<AcpSpec> = {}) {
  const { reply, cards } = await acpRequest("session/request_permission", { sessionId: "s-new", options, toolCall: { toolCallId: "c1", ...toolCall } }, access, cwd, spec);
  return { picked: reply?.result?.outcome?.optionId as string | undefined, cards };
}
const run = (command: string) => ({ kind: "execute", title: command, rawInput: { command } });

/** A project, and beside it a stand-in home with a key and another project's .env, all in a folder of the test's own. */
function places() {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-")));
  const root = join(top, "proj");
  const home = join(top, "home");
  for (const d of [join(root, "src"), join(home, ".ssh"), join(home, "Projects", "other")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(root, "src", "a.ts"), "x");
  writeFileSync(join(root, ".env"), "KEY=1");
  writeFileSync(join(home, ".ssh", "id_rsa"), "key");
  writeFileSync(join(home, "Projects", "other", ".env"), "KEY=2");
  return { top, root, home };
}

/* --------------------------- acp-1: a glob or a brace in a command that only reads --------------------------- */

test("A read-only command's glob or brace word that reaches outside the project counts as leaving it, and one inside it doesn't", () => {
  const { root, home } = places();
  for (const w of [`${home}/.s?h/id_*`, `${home}/.{ssh,x}/id_rsa`, `{${home}/.ssh,x}/id_rsa`, "../*/x", "../h*/.ssh/id_rsa", ".*/x", "src/*/../../../x"]) assert.equal(leaves(w, root), true, w);
  for (const w of ["src/*.ts", "foo.*bar", "/no-such-root-lc/.*", "src/{a,b}.ts", "*"]) assert.equal(leaves(w, root), false, w);
  // What was quoted is no pattern: a search's regex stays a regex, as it always was.
  assert.equal(commandWords(`grep -rn '.*TODO' src`).some((w) => leaves(w, root)), false);
});

test("A glob or a brace that names a .env file is a .env file, and one that names everything isn't", () => {
  for (const w of [".e?v", ".env*", ".{env,x}", "*.e?v", ".en[v]", "src/.e*"]) assert.equal(secretFile(w), true, w);
  for (const w of ["*", "src/*", "*.ts", ".git*", ".e?v.example"]) assert.equal(secretFile(w), false, w);
  assert.deepEqual(commandWords(`cat '.e?v'`).map((w) => secretFile(w)), [false, false], "a quoted name is that name");
});

test("A command that reads a key or a .env file through a glob or a brace asks at Ask and is refused at Read only, as the plain path is", async () => {
  const { root, home } = places();
  for (const command of [`cat ${home}/.s?h/id_*`, `cat ${home}/.{ssh,x}/id_rsa`, "cat ../h*/.ssh/id_rsa", "head ../*/Projects/other/.e*", "cat .e?v"]) {
    const ask = await acpStep(run(command), "ask", root);
    assert.equal(ask.picked, "no", `ask: ${command}`);
    assert.equal(ask.cards.length, 1, `ask: ${command}`);
    const read = await acpStep(run(command), "read", root, LEVELS);
    assert.equal(read.picked, "no", `read: ${command}`);
    assert.equal(read.cards.length, 0, `read: ${command}`);
  }
  for (const command of ["ls src/*.ts", `grep -rn '.*TODO' src`]) assert.deepEqual(await acpStep(run(command), "ask", root), { picked: "yes", cards: [] }, command);
});

test("A read whose place starts with ~ or is a URL asks at Ask and is refused at Read only, as the same place written whole is", async () => {
  const { root } = places();
  for (const path of ["~/.ssh/id_rsa", "file:///etc/passwd"]) {
    const step = { kind: "read", title: "read", locations: [{ path }] };
    const ask = await acpStep(step, "ask", root);
    assert.equal(ask.picked, "no", path);
    assert.equal(ask.cards[0]?.risk, "high", path);
    assert.notEqual((await acpStep(step, "read", root, LEVELS)).picked, "yes", path);
  }
  assert.deepEqual(await acpStep({ kind: "read", title: "read", locations: [{ path: join(root, "src", "a.ts") }] }, "ask", root), { picked: "yes", cards: [] });
});

test("A brace sequence (`{v..v}`, `{-..0}`) is a word Liner Code can't tell, so a command that only reads with one asks, as a .env or a path outside would", async () => {
  const { root } = places();
  // bash makes `.en{v..v}` .env, and zsh makes `{-..0}` - . / 0, so `./{-..0}{-..0}/x` is ../x among others.
  for (const w of [".en{v..v}", "./{-..0}{-..0}/.ssh/id_rsa", "src/{a..c}.ts", "{1..3..1}"]) {
    assert.equal(leaves(w, root), true, w);
    assert.equal(secretFile(w), true, w);
  }
  for (const w of ["src/{a,b}.ts", "{}", "a{b}c"]) assert.equal(leaves(w, root), false, w);
  for (const command of ["cat .en{v..v}", "cat ./{-..0}{-..0}/.ssh/id_rsa"]) {
    const ask = await acpStep(run(command), "ask", root);
    assert.equal(ask.picked, "no", `ask: ${command}`);
    assert.equal(ask.cards.length, 1, `ask: ${command}`);
    assert.equal((await acpStep(run(command), "read", root, LEVELS)).picked, "no", `read: ${command}`);
  }
});

test("A pattern that matches a link in the project to a folder outside it leaves the project, as the link written whole does", async () => {
  const { root } = places();
  symlinkSync("../home/.ssh", join(root, "keys"));
  for (const w of ["keys/id_rsa", "key?/id_rsa", "k*/id_*", "[k]eys/id_rsa", "*/id_rsa"]) assert.equal(leaves(w, root), true, w);
  for (const w of ["src/*.ts", "s?c/a.ts", "*"]) assert.equal(leaves(w, root), w === "*", w);
  for (const command of ["cat key?/id_rsa", "cat k*/id_*"]) {
    const ask = await acpStep(run(command), "ask", root);
    assert.equal(ask.picked, "no", `ask: ${command}`);
    assert.equal(ask.cards.length, 1, `ask: ${command}`);
    assert.equal((await acpStep(run(command), "read", root, LEVELS)).picked, "no", `read: ${command}`);
  }
  assert.deepEqual(await acpStep(run("ls src/*.ts"), "ask", root), { picked: "yes", cards: [] });
});

test("At Auto, a pattern in a temporary folder or a readable folder outside home still goes by itself, while one whose match is a key or a link to keys asks", async () => {
  const { top, root, home } = places();
  const logs = join(top, "logs");
  mkdirSync(logs);
  writeFileSync(join(logs, "a.log"), "x");
  writeFileSync(join(logs, "b.log"), "y");
  for (const w of [`${logs}/*.log`, `${logs}/{a,b}.log`, `${logs}/?.log`, `${logs}/*.none`, "/usr/include/std*.h"]) assert.equal(autoReadWord(w, root), true, w);
  symlinkSync(join(home, ".ssh"), join(logs, "keys"));
  for (const w of [`${home}/.s?h/id_*`, `${logs}/k*/id_rsa`, `${logs}/*`, `${logs}/.en{v..v}`]) assert.equal(autoReadWord(w, root), false, w);
  assert.deepEqual(await acpStep(run(`ls ${logs}/*.log`), "auto", root), { picked: "yes", cards: [] });
  assert.equal((await acpStep(run(`cat ${logs}/k*/id_rsa`), "auto", root)).picked, "no");
});

/* --------------------------- release-1: a folder outside the project at Auto --------------------------- */

test("At Auto, a folder under home outside the project is not read by itself, while one file there and a folder elsewhere still are", () => {
  const { root, home } = places();
  for (const p of [join(home, "Projects"), join(home, "Projects", "other"), `${join(home, "Projects")}/*`]) assert.equal(readableOutside(p, root, "darwin", undefined, home), false, p);
  writeFileSync(join(home, "Projects", "other", "README.md"), "hi");
  assert.equal(readableOutside(join(home, "Projects", "other", "README.md"), root, "darwin", undefined, home), true);
  assert.equal(readableOutside("/etc/hosts", root, "darwin", undefined, home), true);
  assert.equal(readableOutside("/usr", root, "darwin", undefined, home), true, "a folder outside home holds no project's keys");
});

test("At Auto, a search or a recursive grep of a folder under home that holds another project's .env asks first", async () => {
  const { root, home } = places();
  const was = process.env.HOME;
  // Home in the test's own folder: the temporary folder holds it, so it's no scratch folder now (tempRoots), as home never is.
  process.env.HOME = home;
  try {
    const other = join(home, "Projects", "other");
    for (const step of [{ kind: "search", title: "search", locations: [{ path: other }] }, run(`grep -r KEY ${other}`)]) {
      const out = await acpStep(step, "auto", root);
      assert.equal(out.picked, "no", step.title);
      assert.equal(out.cards.length, 1, step.title);
    }
  } finally {
    process.env.HOME = was;
  }
});

/* --------------------------- access-4: other tools' sign-ins at Auto --------------------------- */

test("Auto asks before it reads another tool's sign-in, a shell's history, a browser's cookies or Liner Code's own keys, but still reads agy's and Hermes's notes", () => {
  const H = "/Users/nobody-lc-1129";
  const cwd = `${H}/proj`;
  const was = process.env.LINER_HOME;
  process.env.LINER_HOME = `${H}/liner-home`;
  try {
    for (const p of [".hermes/auth.json", ".gemini/oauth_creds.json", ".gemini/google_accounts.json", ".config/github-copilot/apps.json", ".grok/user-settings.json", ".cursor/cli-config.json", ".zsh_history", ".bash_history", ".python_history", ".local/share/fish/fish_history", "Library/Cookies/Cookies.binarycookies", "Library/Application Support/Firefox/Profiles/x/cookies.sqlite", "Library/Application Support/Google/Chrome/Default/Cookies", "Library/Application Support/Google/Chrome/Default/Login Data", ".liner-code/outside.json", ".liner-code/dev-token", ".liner-code/surface-keys/ab12", "liner-home/outside.json", "liner-home/dev-token"])
      assert.equal(readableOutside(`${H}/${p}`, cwd, "darwin", undefined, H), false, p);
    for (const p of [".gemini/antigravity-cli/brain/a/plan.md", ".hermes/skills/notes.md", "Documents/notes.txt", "liner-home/memory/p.md"]) assert.equal(readableOutside(`${H}/${p}`, cwd, "darwin", undefined, H), true, p);
  } finally {
    if (was === undefined) delete process.env.LINER_HOME;
    else process.env.LINER_HOME = was;
  }
});

/* --------------------------- acp-3: the agent's own file reads --------------------------- */

test("acp: the agent's own file read of a device, a pipe, a folder or a file over 8 MB is refused at once, and line 0 reads from the top", { timeout: 20000 }, async () => {
  const { root, top } = places();
  const read = async (params: object, access: Access) => {
    const r = acpRequest("fs/read_text_file", { sessionId: "s-new", ...params }, access, root).then((x) => x.reply);
    return Promise.race([r, tick(5000).then(() => ({ hung: true }))]) as Promise<{ hung?: boolean; error?: unknown; result?: { content?: string } }>;
  };
  execFileSync("mkfifo", [join(top, "pipe")]);
  for (const path of [join(top, "pipe"), "/dev/null", top]) {
    const r = await read({ path }, "auto");
    assert.ok(!r.hung, `${path} hung`);
    assert.ok(r.error, `${path}: ${JSON.stringify(r)}`);
  }
  writeFileSync(join(root, "big.txt"), Buffer.alloc(9 * 1024 * 1024, 97));
  assert.ok((await read({ path: "big.txt" }, "edits")).error, "over 8 MB");
  writeFileSync(join(root, "three.txt"), "one\ntwo\nthree");
  assert.equal((await read({ path: "three.txt", line: 0, limit: 1 }, "edits")).result?.content, "one");
  assert.equal((await read({ path: "three.txt", line: 2, limit: 1 }, "edits")).result?.content, "two");
  assert.equal((await read({ path: "three.txt" }, "edits")).result?.content, "one\ntwo\nthree");
});

/* --------------------------- acp-4: a Hermes session that is gone --------------------------- */

/** Hermes as its ACP adapter answers for a session it no longer has (acp_adapter/server.py a428f53). */
const HERMES_GONE = (resume: boolean, answer: string) => `
if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, ${resume ? "sessionCapabilities: { resume: {} }" : ""} } } });
else if (m.method === "session/resume" || m.method === "session/load") send({ id: m.id, result: ${answer} });
else if (m.method === "session/new") send({ id: m.id, result: { sessionId: "new-1" } });
else if (m.method === "session/prompt") send({ id: m.id, result: { stopReason: m.params.sessionId === "new-1" ? "end_turn" : "refusal" } });
else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });`;

test("A Hermes session that is gone is not resumed in name: a resume answered with a new session, or a load answered with nothing, fails the first turn, and the next prompt goes to the session that's there", async () => {
  for (const [resume, answer] of [[true, `{ _meta: { hermes: { sessionProvenance: { acpSessionId: "new-1" } } } }`], [false, "null"]] as const) {
    const fake = script("hermes", HERMES_GONE(resume, answer));
    const saved: string[] = [];
    const s = acpProvider("hermes" as ProviderInfo["id"], { label: "Hermes", cmd: [fake.file], login: "" }).open({ cwd: places().root, model: "default", effort: "medium", access: "edits", soul: "", guard: true, resume: "gone-1", env: { ...process.env, FAKE_LOG: fake.log } } as OpenOptions);
    const first = recorder();
    const sink = { ...first.sink, session: (id: string) => void saved.push(id) } as TurnSink;
    await assert.rejects(s.turn("hello", sink, new AbortController().signal), ResumeFailed, `resume: ${resume}`);
    const next = recorder();
    await s.turn("hello again", next.sink, new AbortController().signal);
    s.close();
    assert.ok(!next.r.notices.some((n) => /declined/.test(n)), JSON.stringify(next.r.notices));
    assert.deepEqual(fake.read().filter((m) => m.method === "session/prompt").map((m) => m.params.sessionId), ["new-1"], `resume: ${resume}`);
    assert.equal(saved.at(-1), "new-1");
  }
});

/* --------------------------- acp-5: asks after Stop on a turn Hermes began by itself --------------------------- */

/** Hermes ends your turn, then begins one of its own whose edit asks come after you stopped it, and a read ask after that. */
const HERMES_ASKS_AFTER = (cwd: string) => `
if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });
else if (m.method === "session/new") send({ id: m.id, result: { sessionId: "s-1" } });
else if (m.method === "session/prompt") {
  send({ id: m.id, result: { stopReason: "end_turn" } });
  setTimeout(() => {
    send({ method: "session/update", params: { sessionId: "s-1", update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Both are back." } } } });
    setTimeout(() => send({ jsonrpc: "2.0", id: 900, method: "session/request_permission", params: { sessionId: "s-1", options: [{ optionId: "allow_once", kind: "allow_once" }, { optionId: "deny", kind: "reject_once" }], toolCall: { toolCallId: "edit-approval-1", kind: "edit", title: "Edit a.ts", locations: [{ path: ${JSON.stringify(join(cwd, "a.ts"))} }], content: [{ type: "diff", path: ${JSON.stringify(join(cwd, "a.ts"))}, oldText: "a", newText: "b" }] } } }), 700);
    setTimeout(() => send({ jsonrpc: "2.0", id: 901, method: "session/request_permission", params: { sessionId: "s-1", options: [{ optionId: "allow_once", kind: "allow_once" }, { optionId: "deny", kind: "reject_once" }], toolCall: { toolCallId: "read-1", kind: "read", title: "read", locations: [{ path: ${JSON.stringify(join(cwd, "a.ts"))} }] } } }), 900);
  }, 150);
}
else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });`;

test("acp: after Stop on a turn Hermes began by itself, its ask to edit a project file is refused, not approved unseen, and a read still goes", { timeout: 20000 }, async () => {
  const was = { ...OWN_WAITS };
  Object.assign(OWN_WAITS, { settleMs: 60, quietMs: 3000, silentMs: 5000, tailMs: 20 });
  try {
    const cwd = places().root;
    writeFileSync(join(cwd, "a.ts"), "a");
    const fake = script("hermes", HERMES_ASKS_AFTER(cwd));
    const wakes: WakeTurn[] = [];
    const s = acpProvider("hermes" as ProviderInfo["id"], { label: "Hermes", cmd: [fake.file], login: "", detaches: true }).open({ cwd, model: "default", effort: "medium", access: "edits", soul: "", guard: true, env: { ...process.env, FAKE_LOG: fake.log }, wake: (w: WakeTurn) => void wakes.push(w) } as OpenOptions);
    await s.turn("go", recorder().sink, new AbortController().signal);
    await until(() => wakes.length === 1, "its own turn is offered");
    const stop = new AbortController();
    const shown = recorder(true);
    const running = wakes[0].run(shown.sink, stop.signal);
    await tick(300);
    stop.abort();
    await running;
    await until(() => fake.read().some((m) => m.id === 901 && !m.method), "both asks answered", 5000);
    const reply = (id: number) => fake.read().find((m) => m.id === id && !m.method)?.result?.outcome;
    s.close();
    assert.deepEqual(reply(900), { outcome: "selected", optionId: "deny" });
    assert.deepEqual(reply(901), { outcome: "selected", optionId: "allow_once" });
    assert.equal(shown.r.cards.length, 0);
  } finally {
    Object.assign(OWN_WAITS, was);
  }
});

/* --------------------------- acp-6: Auto's temporary-folder writes into the person's checkout --------------------------- */

test("acp: at Auto a session in a worktree doesn't write by itself into the person's checkout when that lives in a temporary folder, and still writes in other temporary places", async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-wt-")));
  const app = join(top, "app");
  const wt = join(top, "wt");
  mkdirSync(join(app, ".git", "worktrees", "wt"), { recursive: true });
  mkdirSync(join(app, "src"), { recursive: true });
  mkdirSync(wt, { recursive: true });
  writeFileSync(join(app, "src", "x.ts"), "mine");
  writeFileSync(join(wt, ".git"), `gitdir: ${join(app, ".git", "worktrees", "wt")}\n`);
  const edit = await acpStep({ kind: "edit", title: "Edit", locations: [{ path: join(app, "src", "x.ts") }], content: [{ type: "diff", path: join(app, "src", "x.ts"), oldText: "mine", newText: "theirs" }] }, "auto", wt);
  assert.equal(edit.picked, "no");
  assert.equal(edit.cards.length, 1);
  const write = await acpRequest("fs/write_text_file", { sessionId: "s-new", path: join(app, "src", "x.ts"), content: "theirs" }, "auto", wt);
  assert.ok(write.reply?.error, JSON.stringify(write.reply));
  assert.equal(readFileSync(join(app, "src", "x.ts"), "utf8"), "mine");
  const elsewhere = join(top, "other.txt");
  assert.ok((await acpRequest("fs/write_text_file", { sessionId: "s-new", path: elsewhere, content: "ok" }, "auto", wt)).reply?.result);
  assert.equal(readFileSync(elsewhere, "utf8"), "ok");
});

/* --------------------------- sec-face-2: the add-on sandbox and shell startup files --------------------------- */

test("The plugin sandbox denies reading the shell startup files and credential files where people keep their API keys", () => {
  const p = sandboxProfile({ home: "/Users/me", linerHome: "/Users/me/.liner-code", own: "/Users/me/.liner-code/dsh/x", addonDir: "/Users/me/.liner-code/addons/x" });
  const deny = p.split("\n").find((l) => l.startsWith("(deny file-read-data"))!;
  for (const f of [".zshenv", ".zlogin", ".zlogout", ".bash_profile", ".bash_login", ".pgpass", ".vault-token", ".terraform.d", ".cargo/credentials", ".cargo/credentials.toml"]) assert.ok(deny.includes(`(subpath "/Users/me/${f}")`), f);
});

test("Under the real sandbox a plugin can't read ~/.zshenv or ~/.bash_profile", { skip: !sandboxed() && "no sandbox-exec here" }, () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-sbx-")));
  const liner = join(home, ".liner-code");
  const own = join(liner, "dsh", "x");
  mkdirSync(own, { recursive: true });
  for (const f of [".zshenv", ".bash_profile", ".zlogin", ".pgpass"]) writeFileSync(join(home, f), "export OPENAI_API_KEY=sk-x\n");
  const probe = join(own, "probe.cjs");
  writeFileSync(probe, `const fs = require("fs"); const out = {}; for (const f of process.argv.slice(3)) { try { fs.readFileSync(require("path").join(process.argv[2], f)); out[f] = "read"; } catch (e) { out[f] = e.code; } } process.stdout.write(JSON.stringify(out));`);
  const profile = sandboxProfile({ home, linerHome: liner, own, addonDir: join(liner, "addons", "x") });
  const r = spawnSync("/usr/bin/sandbox-exec", ["-p", profile, process.execPath, probe, home, ".zshenv", ".bash_profile", ".zlogin", ".pgpass"], { env: { PATH: process.env.PATH, HOME: home }, encoding: "utf8" });
  assert.deepEqual(JSON.parse(r.stdout || "{}"), { ".zshenv": "EPERM", ".bash_profile": "EPERM", ".zlogin": "EPERM", ".pgpass": "EPERM" }, r.stderr);
});

/* --------------------------- a `..` after a link, which the kernel takes from where the link leads --------------------------- */

test("a word that goes up after a link in the project leaves it, as the shell reads it from where the link leads, and a plain `..` in the project stays in it", () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-up-")));
  const proj = join(top, "proj");
  const home = join(top, "home");
  mkdirSync(join(proj, "src"), { recursive: true });
  mkdirSync(join(home, ".ssh"), { recursive: true });
  writeFileSync(join(home, ".zsh_history"), "export OPENAI_API_KEY=sk-x\n");
  writeFileSync(join(home, "notes.md"), "notes\n");
  writeFileSync(join(proj, "README.md"), "readme\n");
  symlinkSync("../home/.ssh", join(proj, "keys"));
  // `cat keys/../.zsh_history` prints the home folder's history, not the project's.
  assert.equal(execFileSync("cat", ["keys/../.zsh_history"], { cwd: proj, encoding: "utf8" }), "export OPENAI_API_KEY=sk-x\n");
  assert.equal(leaves("keys/../.zsh_history", proj), true);
  assert.equal(leaves("keys/../notes.md", proj), true);
  assert.equal(leaves("src/../README.md", proj), false);
  assert.equal(leaves("./src/../README.md", proj), false);
  assert.equal(autoReadWord("keys/../.zsh_history", proj), false, "Auto never reads a secret by way of a link");
});

test("At Auto a pattern under home that matches nothing yet still asks, as what it matches when it runs can't be told, and one in a temporary folder still goes", () => {
  const { top, root } = places();
  assert.equal(autoReadWord("~/.lc-none-?/credentials", root), false);
  assert.equal(autoReadWord(`${top}/*.none`, root), true);
});

test("At Auto a pattern under home whose wildcard matches a folder but whose file isn't there yet still asks, as it would reach gh's keys once they are", () => {
  const { root, home } = places();
  mkdirSync(join(home, ".config", "foo"), { recursive: true });
  const was = process.env.HOME;
  // Home in the test's own folder: the temporary folder holds it, so it's no scratch folder now (tempRoots), as home never is.
  process.env.HOME = home;
  try {
    assert.equal(autoReadWord("~/.config/*/hosts.yml", root), false);
    assert.equal(autoReadWord(`${home}/.config/*/hosts.yml`, root), false);
  } finally {
    process.env.HOME = was;
  }
});

test("A key's place outside the project leaves it even before the key is there, while another path that names nothing still doesn't", () => {
  const { root, home } = places();
  const was = process.env.HOME;
  process.env.HOME = home;
  try {
    assert.equal(leaves(join(home, "lc-no-ssh", ".ssh", "id_rsa"), root), true);
    assert.equal(leaves(join(home, "lc-no-aws", ".aws", "credentials"), root), true);
    assert.equal(leaves("/api/users/lc-none", root), false);
    // Outside home a key's name that isn't there is a search's text or a name read from where a cd didn't go, not anyone's key.
    for (const w of ["/.ssh/", "/etc/ssl/private/lc-none/server.key", "/usr/lc-none.key"]) assert.equal(leaves(w, root), false, w);
  } finally {
    process.env.HOME = was;
  }
});

test("At Auto a pattern under a home with nothing in it still leaves and asks, as it reaches gh's keys on the next machine, while one from a missing folder elsewhere doesn't", () => {
  const { top, root } = places();
  const home = join(top, "empty-home");
  mkdirSync(home);
  const was = process.env.HOME;
  process.env.HOME = home;
  try {
    for (const w of [`${home}/.config/*/hosts.yml`, `${home}/.a?s/credentials`]) {
      assert.equal(leaves(w, root), true, w);
      assert.equal(autoReadWord(w, root), false, w);
    }
    assert.equal(leaves("/lc-no-such-root/api/.*", root), false);
  } finally {
    process.env.HOME = was;
  }
});

test("At Auto a search whose text only looks like a key's place, and a key's name read after a cd to where there's none, go ahead with no card", async () => {
  const { root } = places();
  writeFileSync(join(root, "notes.md"), "see /.ssh/\n");
  for (const c of [`grep -rn "/.ssh/" .`, `grep -n '/.ssh/' notes.md`, `grep -rn "/etc/ssl/private/server.key" .`, "cd /usr && cat server.key"]) assert.deepEqual(await acpStep(run(c), "auto", root), { picked: "yes", cards: [] }, c);
});

test("A key a cd may reach that isn't there is named as read from the folder the cd takes it to, and a pattern that matches nothing is said as written", () => {
  const { top, home } = places();
  const project = join(home, "work", "project");
  mkdirSync(project, { recursive: true });
  mkdirSync(join(home, ".config", "opencode"), { recursive: true });
  rmSync(join(home, ".ssh"), { recursive: true, force: true });
  const was = process.env.HOME;
  process.env.HOME = home;
  try {
    // From the project ../.ssh/id_rsa is <home>/work/.ssh/id_rsa, from ~/Documents it's <home>/.ssh/id_rsa: neither is there.
    const from = runWords(project, undefined, commandWords("cd ~/Documents && cat ../.ssh/id_rsa"), home);
    assert.equal(outsideWord(from, project, [], true), join(home, ".ssh", "id_rsa"));
    // ~/.config/opencode is there, ~/.config/opencode/hosts.yml isn't: the pattern matches nothing yet.
    assert.deepEqual(reachWhy(join(home, ".config"), "~/.config/*/hosts.yml", project, home), { place: join(home, ".config"), text: "it reaches what ~/.config/*/hosts.yml matches, outside the project" });
  } finally {
    process.env.HOME = was;
    rmSync(top, { recursive: true, force: true });
  }
});

/* --------------------------- OpenCode over ACP: a command's working folder and the reach it was allowed --------------------------- */

/** OpenCode over ACP (its command names opencode): each ask in turn on one call, every card allowed. The cards it brought. */
async function opencodeAsks(asks: object[], access: Access, cwd: string) {
  const fake = script("opencode", ACP_ASKS);
  const all = asks.map((toolCall) => ({ method: "session/request_permission", params: { sessionId: "s-new", options, toolCall: { toolCallId: "c1", ...toolCall } } }));
  const s = acpProvider("acp.fake" as ProviderInfo["id"], { label: "Fake", cmd: [fake.file], login: "" }).open({ cwd, model: "default", effort: "medium", access, soul: "", guard: true, env: { ...process.env, FAKE_LOG: fake.log, FAKE_ASK: JSON.stringify(all) } } as OpenOptions);
  const { r, sink } = recorder(true);
  await s.turn("go", sink, new AbortController().signal);
  s.close();
  return r.cards;
}

test("OpenCode over ACP judges a read-only command's words from its working folder, and a reach you allowed covers only the folder it named", async () => {
  const { root, home } = places();
  const docs = join(home, "Documents");
  mkdirSync(docs);
  writeFileSync(join(docs, "notes.md"), "notes");
  writeFileSync(join(home, "Projects", "other", "plan.md"), "plan");
  const exec = (command: string) => ({ kind: "execute", title: command, rawInput: { command, workdir: docs } });
  const reach = (command: string) => ({ kind: "other", title: command, locations: [{ path: docs }], rawInput: { command, directories: [docs] } });
  // From ~/Documents, ../Projects/other/plan.md is another project's file: from the project it named nothing, and went unasked.
  const alone = await opencodeAsks([exec("cat ../Projects/other/plan.md")], "edits", root);
  assert.equal(alone.length, 1);
  assert.equal(alone[0].risk, "high");
  // Allowed to reach ~/Documents, the command reads ~/Documents by itself, and still asks for what lies beyond it.
  assert.equal((await opencodeAsks([reach("cat notes.md"), exec("cat notes.md")], "edits", root)).length, 1);
  const beyond = await opencodeAsks([reach("cat ../Projects/other/plan.md"), exec("cat ../Projects/other/plan.md")], "edits", root);
  assert.equal(beyond.length, 2);
  assert.equal(beyond[1].risk, "high");
});

/* --------------------------- final review: a link a pattern goes up from, many matches, a quoted backslash or $ --------------------------- */

test("a pattern that goes up after a link in the project leaves it, as the shell walks the `..` from where the link leads, at Read only and at Ask", async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-pat-up-")));
  const home = join(top, "home");
  const proj = join(home, "proj");
  for (const d of [join(home, ".ssh"), join(home, "a", "b"), join(proj, "x", "y"), join(proj, "src", "lib")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(home, ".ssh", "id_rsa"), "KEY");
  writeFileSync(join(proj, "src", "a.ts"), "x");
  symlinkSync(join(home, "a", "b"), join(proj, "x", "y", "up"));
  symlinkSync(join(home, "a", "b"), join(proj, "x", "up"));
  // The shell prints the key: x/y/up/.. is ~/a, and its .. is home.
  assert.equal(execFileSync("/bin/sh", ["-c", "cat x/y/u?/../../.ssh/id_rsa"], { cwd: proj, encoding: "utf8" }), "KEY");
  // `.*` matches `..` in bash 3.2, a Mac's sh, so it goes up from where the link leads too.
  for (const w of ["x/y/u?/../../.ssh/id_rsa", "x/up/../../.s?h/id_*", "x/y/u*/../../.ssh/id_*", "x/y/u*/.*/.*/.ssh/id_rsa"]) assert.equal(leaves(w, proj), true, w);
  // A real folder goes up to where it was, in the project, as it did.
  for (const w of ["src/*/../a.ts", "src/l?b/../*.ts", "src/*/.*", "src/*.ts"]) assert.equal(leaves(w, proj), false, w);
  for (const command of ["cat x/y/u?/../../.ssh/id_rsa", "cat x/up/../../.s?h/id_*"]) {
    const ask = await acpStep(run(command), "ask", proj);
    assert.equal(ask.picked, "no", `ask: ${command}`);
    assert.equal(ask.cards.length, 1, `ask: ${command}`);
    const read = await acpStep(run(command), "read", proj, LEVELS);
    assert.equal(read.picked, "no", `read: ${command}`);
    assert.equal(read.cards.length, 0, `read: ${command}`);
  }
  assert.deepEqual(await acpStep(run("cat src/l?b/../a.ts"), "ask", proj), { picked: "yes", cards: [] });
});

test("a pattern in the project that matches more than a thousand places still stays in it, unless one of them is a link out", async () => {
  const { root, home } = places();
  for (let i = 0; i < 1100; i++) {
    mkdirSync(join(root, "node_modules", `p${i}`), { recursive: true });
    writeFileSync(join(root, "node_modules", `p${i}`, "package.json"), "{}");
  }
  for (const w of ["node_modules/*/package.json", "node_modules/*"]) assert.equal(leaves(w, root), false, w);
  for (const access of ["ask", "auto"] as Access[]) for (const command of ["ls node_modules/*/package.json", "grep -l foo node_modules/*/package.json"]) assert.deepEqual(await acpStep(run(command), access, root), { picked: "yes", cards: [] }, `${access}: ${command}`);
  symlinkSync(join(home, ".ssh"), join(root, "node_modules", "zz"));
  for (const w of ["node_modules/*/id_rsa", "node_modules/*"]) assert.equal(leaves(w, root), true, w);
  assert.equal((await acpStep(run("cat node_modules/*/id_rsa"), "auto", root)).picked, "no");
});

test("a backslash in a quoted search is the search's own, so a grep for `../` stays in the project at Edits and at Auto, while a quoted path up still leaves", async () => {
  const { root } = places();
  for (const command of [String.raw`grep -rn '\.\./' src`, String.raw`grep -rn "\.\." src`, String.raw`grep -rnF '..\' src`]) {
    assert.equal(commandWords(command).some((w) => leaves(w, root)), false, command);
    for (const access of ["edits", "auto"] as Access[]) assert.deepEqual(await acpStep(run(command), access, root), { picked: "yes", cards: [] }, `${access}: ${command}`);
  }
  assert.equal((await acpStep(run("cat '../home/.ssh/id_rsa'"), "edits", root)).cards.length, 1);
});

test("a $ that ends a double-quoted search is the search's own, so `grep \"TODO$\"` goes by itself, while a variable in double quotes still asks", async () => {
  const { root } = places();
  for (const command of [`grep -rn "TODO$" src`, String.raw`grep -rn "\.ts$" src`, `grep -n "[[:space:]]$" src/a.ts`]) {
    assert.equal(commandWords(command).some((w) => leaves(w, root)), false, command);
    for (const access of ["ask", "auto"] as Access[]) assert.deepEqual(await acpStep(run(command), access, root), { picked: "yes", cards: [] }, `${access}: ${command}`);
  }
  for (const command of [`cat "$HOME/.ssh/id_rsa"`, `cat "\${HOME}/.ssh/id_rsa"`, `cat "$(echo ~)/.ssh/id_rsa"`]) assert.equal((await acpStep(run(command), "auto", root)).cards.length, 1, command);
});

/* --------------------------- re-review: a flag's own value, zsh's `**`, a search that follows links --------------------------- */

/** places(), with a gh sign-in in the stand-in home. */
function withGh() {
  const p = places();
  mkdirSync(join(p.home, ".config", "gh"), { recursive: true });
  writeFileSync(join(p.home, ".config", "gh", "hosts.yml"), "oauth_token: gho_X");
  return p;
}
/** A command that leaves the project: refused with no card at Read only, one card at Ask and at Auto. */
async function leavesAtEveryLevel(command: string, cwd: string) {
  const read = await acpStep(run(command), "read", cwd, LEVELS);
  assert.deepEqual(read, { picked: "no", cards: [] }, `read: ${command}`);
  for (const access of ["ask", "auto"] as Access[]) {
    const out = await acpStep(run(command), access, cwd);
    assert.equal(out.picked, "no", `${access}: ${command}`);
    assert.equal(out.cards.length, 1, `${access}: ${command}`);
  }
}

test("a short flag's value glued to it and a word after `--` are places the command reads, so `file -f<key>` and `cat -- -k/id_rsa` ask, while flags that take a number or a name still go", async () => {
  const { root, home } = withGh();
  symlinkSync(join(home, ".ssh"), join(root, "-k"));
  for (const command of [`file -f${home}/.ssh/id_rsa`, `file -f${home}/.config/gh/hosts.yml`, `file -f${home}/Projects/other/.env`, "cat -- -k/id_rsa", `grep -r "" -- -k`]) await leavesAtEveryLevel(command, root);
  for (const command of ["grep -n5 foo src", "head -n3 src/a.ts", "rg -tts foo src", "grep -rn -e foo src", "file -f src/a.ts", "cat -- src/a.ts", "grep -e/api/ -r src"]) {
    for (const [access, spec] of [["read", LEVELS], ["ask", {}]] as const) assert.deepEqual(await acpStep(run(command), access, root, spec), { picked: "yes", cards: [] }, `${access}: ${command}`);
  }
});

test("zsh's `**/` goes down through every real folder, so a pattern with it that reaches a link deeper down leaves the project, while one over the project's own folders stays in it", async () => {
  const { root, home } = withGh();
  for (const d of [join(root, "x", "a", "b"), join(root, "x", "c", "d"), join(root, "src", "lib", "deep")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(root, "src", "lib", "deep", "b.ts"), "x");
  symlinkSync(join(home, ".ssh"), join(root, "x", "a", "b", "k"));
  symlinkSync(join(home, ".config", "gh"), join(root, "x", "c", "d", "g"));
  // zsh, a Mac's own shell, prints the key: its `**/` is the folder and every real one below.
  if (existsSync("/bin/zsh")) assert.equal(execFileSync("/bin/zsh", ["-fc", "cat x/**/k/id_*"], { cwd: root, encoding: "utf8" }), "key");
  for (const w of ["**/*/id_*", "x/**/k/id_*", "x/**/g/hosts.yml", "x/***/id_rsa"]) assert.equal(leaves(w, root), true, w);
  for (const w of ["src/**/*.ts", "**/*.ts", "src/**", "src/**/deep"]) assert.equal(leaves(w, root), false, w);
  // A cd into a pattern is wherever the shell matches it: x/**/b is x/a/b, from where k/id_rsa is the key.
  for (const command of ["cat **/*/id_*", "cat x/**/k/id_*", "cat x/**/g/hosts.yml", "cd x/**/k && cat id_rsa", "cd x/**/b && cat k/id_rsa", "cd x/*/b && cat k/id_rsa"]) await leavesAtEveryLevel(command, root);
  for (const command of ["cat src/**/*.ts", "ls src/**/deep"]) {
    for (const [access, spec] of [["read", LEVELS], ["auto", {}]] as const) assert.deepEqual(await acpStep(run(command), access, root, spec), { picked: "yes", cards: [] }, `${access}: ${command}`);
  }
});

test("a search told to follow links (`grep -rS`, `grep -R`, `rg -L`, `rg --follow`) over a folder that holds a link out of the project leaves it, and over one with none still goes", async () => {
  const { root } = withGh();
  mkdirSync(join(root, "x", "a", "b"), { recursive: true });
  mkdirSync(join(root, "lib"));
  writeFileSync(join(root, "lib", "c.ts"), "token");
  // Relative links, as a cloned repository can carry them: to ~/.ssh and ~/.config/gh.
  symlinkSync("../../../../home/.ssh", join(root, "x", "a", "b", "k"));
  symlinkSync("../../home/.config/gh", join(root, "x", "g"));
  // A link to a folder in the project is followed too, so what that folder holds is judged (src/x -> x).
  symlinkSync("../x", join(root, "src", "x"));
  // A Mac's grep -S follows the links it finds and prints the token; its -r alone doesn't.
  if (process.platform === "darwin") {
    assert.match(spawnSync("/usr/bin/grep", ["-rS", "", "x"], { cwd: root, encoding: "utf8" }).stdout, /gho_X/);
    assert.doesNotMatch(spawnSync("/usr/bin/grep", ["-r", "", "x"], { cwd: root, encoding: "utf8" }).stdout, /gho_X/);
  }
  for (const command of [`grep -rS "" x`, "grep -R token x", "grep --dereference-recursive token x", `rg -L "" x`, "rg --follow token x", "rg -iL token", "grep -rS token src"]) await leavesAtEveryLevel(command, root);
  for (const command of ["grep -rS token lib", "rg -L token lib", `grep -r "" x`, "rg token x", "rg -S token lib"]) {
    for (const [access, spec] of [["read", LEVELS], ["ask", {}], ["auto", {}]] as const) assert.deepEqual(await acpStep(run(command), access, root, spec), { picked: "yes", cards: [] }, `${access}: ${command}`);
  }
});

/* --------------------------- ls-parent-asks-at-auto: a listing of a folder under home --------------------------- */

test("A command lists names only when each of its parts is ls without -R, stat, file, cd, pwd, or head, tail or wc on what is piped to them", () => {
  for (const c of ["ls ../", "ls -la ../other", "stat ../other", "file ../other", "cd ../other && ls", "ls ../ | head", "ls -la ../ | head -n 20", "ls ../ | wc -l", "pwd; ls -d ../*", "ls ../;"]) assert.equal(listsNames(c), true, c);
  for (const c of ["ls -R ../other", "ls -laR ../", "ls --recursive ../", "ls --recur ../", "grep -r KEY ../other", "find ../other", "cat ../other/x", "ls ../other; cat ../other/x", "tree ../other", "ls ../other | xargs cat", "head ../*/*", "ls ../ | tail ../other/notes", ""]) assert.equal(listsNames(c), false, c);
});

test("At Auto a listing of a folder under home outside the project goes by itself, as it shows names, while a recursive listing, a search, a key place or a read of what's in it still asks", async () => {
  const { home } = places();
  const root = join(home, "Projects", "proj");
  mkdirSync(join(root, "src"), { recursive: true });
  const was = process.env.HOME;
  // Home in the test's own folder: the temporary folder holds it, so it's no scratch folder now (tempRoots), as home never is.
  process.env.HOME = home;
  try {
    const projects = join(home, "Projects");
    for (const command of ["ls ../", "ls -la ../other", "stat ../other", "file ../other", "ls ~/Projects", "cd ../other && ls", "ls ../*"])
      assert.deepEqual(await acpStep(run(command), "auto", root), { picked: "yes", cards: [] }, command);
    for (const command of ["ls -R ../other", "ls --recursive ../", "grep -r KEY ../other", "find ../other -name x", "cat ../other/.env", "cat ../*/.env", "ls ~/.ssh", "ls ~", "ls ../other; grep -rn KEY ../other", "cd ../other && grep -rn KEY ."]) {
      const out = await acpStep(run(command), "auto", root);
      assert.equal(out.picked, "no", command);
      assert.equal(out.cards.length, 1, command);
    }
    assert.equal((await acpStep({ kind: "search", title: "search", locations: [{ path: join(projects, "other") }] }, "auto", root)).picked, "no", "a search tool rooted there");
    assert.equal(readableOutside(projects, root, "darwin", undefined, home, true), true, "a folder's names");
    assert.equal(readableOutside(projects, root, "darwin", undefined, home), false, "a folder's contents");
    for (const p of [home, join(home, ".ssh"), join(projects, "other", ".env")]) assert.equal(readableOutside(p, root, "darwin", undefined, home, true), false, p);
  } finally {
    process.env.HOME = was;
  }
});

/* --------------------------- re-review round 1: zsh's $ forms, an escaped quote, `--` and a dash-named link, a quoted | --------------------------- */

test("zsh's `$=name`, `$~name` and `$^name` in double quotes are the variable, so a read of a key through one leaves the project, while a $ that ends a search still goes", async () => {
  const { root, home } = withGh();
  // zsh, a Mac's own shell, fills them in inside double quotes, and prints the sign-in.
  if (existsSync("/bin/zsh")) assert.equal(execFileSync("/bin/zsh", ["-fc", `cat "$=HOME/.config/gh/hosts.yml"`], { env: { ...process.env, HOME: home }, encoding: "utf8" }), "oauth_token: gho_X");
  for (const command of [`cat "$=HOME/.ssh/id_rsa"`, `cat "/$~HOME/.config/gh/hosts.yml"`, `grep -r "" "$^HOME/.config/gh"`, `cat "$+HOME/x"`]) await leavesAtEveryLevel(command, root);
  for (const command of [`grep -rn "TODO$" src`, `grep -rn "a$|b$" src`, `grep -n "(x$)" src/a.ts`, `grep -rn "$/x" src`, String.raw`grep -n "a$\|b$" src/a.ts`]) assert.deepEqual(await acpStep(run(command), "read", root, LEVELS), { picked: "yes", cards: [] }, command);
});

test("a `\\\"` inside double quotes stays inside them, as the shell reads it, so a path after such a word is its own word and a key there leaves the project", async () => {
  const { root, home } = withGh();
  // The shell's own reading: the quoted word, then the sign-in, then y.
  assert.equal(spawnSync("/bin/sh", ["-c", String.raw`cat "a\" x" ${home}/.config/gh/hosts.yml "y"`], { cwd: root, encoding: "utf8" }).stdout, "oauth_token: gho_X");
  for (const command of [String.raw`cat "a\" x" ${home}/.config/gh/hosts.yml "y"`, String.raw`cat "a\" x" ../home/.ssh/id_rsa "y"`]) await leavesAtEveryLevel(command, root);
  assert.deepEqual(commandWords(String.raw`grep -rn "say \"hi\" \\ \$x" src`), ["grep", "-rn", "n", String.raw`say "hi" \\ $x`, "src"]);
  for (const command of [String.raw`grep -rn "say \"hi\"" src`]) assert.deepEqual(await acpStep(run(command), "read", root, LEVELS), { picked: "yes", cards: [] }, command);
});

test("a `--` ends the flags of its own command only, and a word that starts with - is a place too, so a glued key after `cmd -- x;` and a dash-named link after a file both leave the project", async () => {
  const { root, home } = withGh();
  writeFileSync(join(root, "README.md"), "readme\n");
  symlinkSync(join(home, ".ssh"), join(root, "-k"));
  symlinkSync(join(home, ".ssh"), join(root, "sshl"));
  // A Mac's cat stops reading flags at its first file, so -k/id_rsa after one is the key.
  if (process.platform === "darwin") assert.equal(spawnSync("/bin/cat", ["README.md", "-k/id_rsa"], { cwd: root, encoding: "utf8" }).stdout, "readme\nkey");
  for (const command of [`cat -- README.md; file -f${home}/.ssh/id_rsa`, "ls -- . && file -fsshl/id_rsa", "cat README.md -k/id_rsa", "head -n 99 README.md -k/id_rsa"]) await leavesAtEveryLevel(command, root);
  // A cd's flags are no folder: the word after them is, and after its `--` one that starts with - too.
  mkdirSync(join(root, "src", "lib"));
  assert.deepEqual(commandWords("cd -P src/lib && cat x").slice(0, 2), ["cd", "src/lib"]);
  assert.deepEqual(commandWords("cd -- -k && cat x").slice(0, 2), ["cd", "-k"]);
  for (const command of ["cd -P src/lib && cat ../../../home/.ssh/id_rsa", "cd -- -k && cat id_rsa"]) await leavesAtEveryLevel(command, root);
  for (const command of ["cat -- README.md; head -n 3 src/a.ts", "cat README.md -n", "ls -- . && file -fsrc/a.ts"]) assert.deepEqual(await acpStep(run(command), "read", root, LEVELS), { picked: "yes", cards: [] }, command);
});

test("a search's quoted pattern holding | or ; doesn't cut it off from the flag after it that follows links, and a listing with a quoted | still only lists", async () => {
  const { root, home } = withGh();
  mkdirSync(join(root, "x", "a", "b"), { recursive: true });
  symlinkSync(join(home, ".ssh"), join(root, "x", "a", "b", "k"));
  // A Mac's grep takes its flags after the pattern, and follows the link with -S.
  if (process.platform === "darwin") assert.match(spawnSync("/usr/bin/grep", ["^|x", "-rSE", "x"], { cwd: root, encoding: "utf8" }).stdout, /key/);
  assert.equal(followsLinks(`grep "^|x" -rSE x`), true);
  assert.equal(followsLinks(`grep 'a;b' -rS -e "" x`), true);
  assert.equal(followsLinks(`grep "a|-S" -r x`), false);
  assert.equal(listsNames(`ls "a|b"`), true);
  assert.equal(listsNames(`ls "a; cat b"`), true);
  for (const command of [`grep "^|x" -rSE x`, `grep "a;b" -rS -e "" x`]) await leavesAtEveryLevel(command, root);
  assert.deepEqual(await acpStep(run(`grep "^|x" -rSE src`), "read", root, LEVELS), { picked: "yes", cards: [] });
});

/* --------------------------- re-review round 2: a cd of flags only, a POSIX class, an agent's own Cwd, find and tree that list --------------------------- */

test("a cd given only a flag or `--` goes home, as bash, zsh and sh take it, so it never only reads and a key named after it leaves the project at every level", async () => {
  const { home } = withGh();
  const root = join(home, "Projects", "proj");
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "a.ts"), "x");
  // The shell's own reading: a cd of flags only is a cd home.
  for (const sh of ["/bin/bash", "/bin/zsh", "/bin/sh"].filter(existsSync)) assert.equal(spawnSync(sh, ["-c", "cd -P && cat .ssh/id_rsa"], { cwd: root, env: { ...process.env, HOME: home }, encoding: "utf8" }).stdout, "key", sh);
  for (const command of ["cd -P && cat .ssh/id_rsa", "cd -- && cat .config/gh/hosts.yml", `cd "-L"; cat .config/gh/hosts.yml`, "cd '--' && cat .ssh/id_rsa", "cd -P && grep -r . .ssh", "cd - && cat x"]) await leavesAtEveryLevel(command, root);
  for (const command of ["cd src && cat a.ts", "cd -P src && cat a.ts"]) assert.equal((await acpStep(run(command), "ask", root)).cards.length, command.includes("-P") ? 1 : 0, command);
});

test("a POSIX class in a bracket (`[[:alpha:]]`) is a pattern Liner Code can't match, so a .env file or a link to keys named through one leaves the project at every level", async () => {
  const { root, home } = withGh();
  symlinkSync("../home/.ssh", join(root, "keys"));
  if (existsSync("/bin/bash")) assert.equal(spawnSync("/bin/bash", ["-c", "cat .e[[:alpha:]]v; cat k[[:alpha:]]ys/id_rsa"], { cwd: root, encoding: "utf8" }).stdout, "KEY=1key");
  for (const w of [".e[[:alpha:]]v", ".en[[:lower:]]", "src/.e[[:alnum:]]v", ".[[:punct:]]env"]) assert.equal(secretFile(w), true, w);
  for (const w of ["k[[:alpha:]]ys/id_rsa", "[[:alpha:]]eys/id_rsa", ".[[:punct:]]/home/.ssh/id_rsa"]) assert.equal(leaves(w, root), true, w);
  for (const command of ["cat .e[[:alpha:]]v", "cat .en[[:lower:]]", "grep . .e[[:alnum:]]v", "cat k[[:alpha:]]ys/id_rsa", "cat k[[:lower:]]ys/id_*", "cat [[:alpha:]]eys/id_rsa"]) await leavesAtEveryLevel(command, root);
  // Quoted, it's a search's own class, as it always was.
  assert.deepEqual(await acpStep(run(`grep -n "[[:space:]]$" src/a.ts`), "read", root, LEVELS), { picked: "yes", cards: [] });
  void home;
});

test("an ACP agent's command is judged from the folder it says it runs in (Antigravity's Cwd, a cwd or a workdir), so a key named from there leaves the project at every level, and a subfolder of the project still goes", async () => {
  const { root, home } = withGh();
  const steps = [
    { kind: "execute", title: "cat id_rsa", rawInput: { CommandLine: "cat id_rsa", Cwd: join(home, ".ssh") } },
    { kind: "execute", title: "cat hosts.yml", rawInput: { command: "cat hosts.yml", workdir: join(home, ".config", "gh") } },
    { kind: "execute", title: "cat id_rsa", rawInput: { command: "cat id_rsa", cwd: join(home, ".ssh") } },
  ];
  for (const step of steps) {
    assert.deepEqual(await acpStep(step, "read", root, LEVELS), { picked: "no", cards: [] }, `read: ${JSON.stringify(step.rawInput)}`);
    for (const access of ["ask", "auto"] as Access[]) {
      const out = await acpStep(step, access, root);
      assert.equal(out.picked, "no", `${access}: ${JSON.stringify(step.rawInput)}`);
      assert.equal(out.cards.length, 1, `${access}: ${JSON.stringify(step.rawInput)}`);
    }
  }
  assert.deepEqual(await acpStep({ kind: "execute", title: "cat a.ts", rawInput: { CommandLine: "cat a.ts", Cwd: join(root, "src") } }, "read", root, LEVELS), { picked: "yes", cards: [] });
});

test("find with -maxdepth 0 or 1 and tree with -L 1 only list names, so at Auto such a find goes for a folder under home as ls does, while a deeper one, and tree, which isn't on the list of what only reads, still ask", async () => {
  for (const c of ["find .. -maxdepth 1 -type d", "find ../other -maxdepth 1 -name x", "tree -L 1 ..", "tree -L1 -d .."]) assert.equal(listsNames(c), true, c);
  for (const c of ["find ../other -name x", "find .. -maxdepth 2", "tree ..", "tree -L 2 .."]) assert.equal(listsNames(c), false, c);
  const { home } = places();
  const root = join(home, "Projects", "proj");
  mkdirSync(root, { recursive: true });
  const was = process.env.HOME;
  process.env.HOME = home;
  try {
    for (const command of ["find .. -maxdepth 1 -type d"]) assert.deepEqual(await acpStep(run(command), "auto", root), { picked: "yes", cards: [] }, command);
    for (const command of ["find ../other -name x", "find ~ -maxdepth 1", "tree -L 1 ..", "tree -L 2 ..", "find .. -maxdepth 1 -exec cat {} +", "tree -L 1 -o x .."]) assert.equal((await acpStep(run(command), "auto", root)).cards.length, 1, command);
  } finally {
    process.env.HOME = was;
  }
});

/* --------------------------- re-review round 3: a negated bracket's first ], an agent's argv, a link to nothing --------------------------- */

test("a `]` right after a bracket's `!` or `^` is in the set, as the shell reads `[!]a]`, so a .env file or a link to keys named through one leaves the project at every level", async () => {
  const { root, home } = withGh();
  symlinkSync("../home/.config/gh", join(root, "cfg"));
  symlinkSync("../home/.ssh", join(root, "keys"));
  if (existsSync("/bin/bash")) assert.equal(spawnSync("/bin/bash", ["-c", "cat .e[!]a]v; cat k[^]a]ys/id_rsa"], { cwd: root, encoding: "utf8" }).stdout, "KEY=1key");
  for (const w of [".e[!]a]v", ".e[^]]v", "src/.en[!]x]"]) assert.equal(secretFile(w), true, w);
  for (const c of ["cat .e[!]a]v", "head .en[^]]"]) assert.equal(namesSecret(c), true, c);
  for (const w of ["cf[!]a]/hosts.yml", "k[^]a]ys/id_rsa", "k[!]]ys"]) assert.equal(leaves(w, root), true, w);
  for (const command of ["cat cf[!]a]/hosts.yml", "cat k[^]a]ys/id_rsa", "grep -r . k[!]a]ys", "cat .e[!]a]v"]) await leavesAtEveryLevel(command, root);
  // A set that leaves out ] still matches the project's own files.
  assert.equal(leaves("src/[!]]*.ts", root), false);
  // A set in a name isn't a form the one check of reading knows (reads.ts), so Read only refuses it wherever it leads.
  assert.deepEqual(await acpStep(run("cat src/[!]]*.ts"), "read", root, LEVELS), { picked: "no", cards: [] });
  void home;
});

test("an ACP agent's command sent as argv keeps each argument whole, so a read of a browser's cookies under Application Support asks at every level, and a plain argv in the project still goes", async () => {
  const { root, home } = places();
  const chrome = join(home, "Library", "Application Support", "Google", "Chrome", "Default");
  mkdirSync(chrome, { recursive: true });
  for (const f of ["Cookies", "Login Data"]) writeFileSync(join(chrome, f), "secret");
  const argv = (command: string[]) => ({ kind: "execute", title: command.join(" "), rawInput: { command } });
  for (const command of [["cat", "../home/Library/Application Support/Google/Chrome/Default/Cookies"], ["cat", join(chrome, "Login Data")], ["bash", "-lc", `cat '${join(chrome, "Cookies")}'`]]) {
    assert.deepEqual(await acpStep(argv(command), "read", root, LEVELS), { picked: "no", cards: [] }, `read: ${command.join(" ")}`);
    for (const access of ["ask", "auto"] as Access[]) {
      const out = await acpStep(argv(command), access, root);
      assert.equal(out.picked, "no", `${access}: ${command.join(" ")}`);
      assert.equal(out.cards.length, 1, `${access}: ${command.join(" ")}`);
    }
  }
  for (const command of [["cat", "src/a.ts"], ["bash", "-lc", "cat src/a.ts"], ["/bin/zsh", "-lc", "grep -n x src/a.ts"]]) assert.deepEqual(await acpStep(argv(command), "read", root, LEVELS), { picked: "yes", cards: [] }, command.join(" "));
});

test("a link to nothing in a folder reads nothing, so a pattern over that folder stays in the project at Read only and at Auto", async () => {
  const { root } = places();
  symlinkSync("/nonexistent-lc/python3.11", join(root, "src", "python"));
  for (const w of ["src/*", "*", "src/p*"]) assert.equal(leaves(w, root), false, w);
  for (const command of ["ls src/*", "wc -l src/*", "grep -n x src/*"]) {
    assert.deepEqual(await acpStep(run(command), "read", root, LEVELS), { picked: "yes", cards: [] }, `read: ${command}`);
    assert.deepEqual(await acpStep(run(command), "auto", root), { picked: "yes", cards: [] }, `auto: ${command}`);
  }
  // A link out that leads somewhere still leaves.
  symlinkSync("../../home/.ssh", join(root, "src", "keys"));
  assert.equal(leaves("src/*", root), true);
});

/* --------------------------- real-CLI check 2026-11-30: what an ask card says a command reaches --------------------------- */

/** A stand-in home holding the project at ~/Projects/proj, a key, ~/Documents with one plain file, and another project's .env; HOME set to it for `body`. */
async function underHome(body: (p: { home: string; root: string; docs: string; other: string }) => Promise<void>) {
  const { home } = places();
  const root = join(home, "Projects", "proj");
  const docs = join(home, "Documents");
  const other = join(home, "Projects", "other");
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(docs);
  writeFileSync(join(docs, "plain.txt"), "plain words");
  const was = process.env.HOME;
  // Home in the test's own folder: the temporary folder holds it, so it's no scratch folder now (tempRoots), as home never is.
  process.env.HOME = home;
  try {
    await body({ home, root, docs, other });
  } finally {
    process.env.HOME = was;
  }
}
/** OpenCode 2.4.2's shell ask over ACP: its working folder as the place it names, and as `workdir` (seen). */
const inFolder2 = (command: string, workdir: string) => ({ kind: "execute", title: command, locations: [{ path: workdir }], rawInput: { command, workdir } });
const whyOf = (card: ApprovalRequest) => (card.why ?? []).map((w) => w.text).join(" | ");

test("a card for a command run from another folder titles a path up from that folder, not from the project, and says it reaches the key it names there", async () => {
  await underHome(async ({ root, docs }) => {
    const { cards } = await acpStep(inFolder2("cat ../.ssh/id_rsa", docs), "ask", root);
    assert.equal(cards.length, 1);
    assert.equal(cards[0].title, "cat ~/.ssh/id_rsa");
    assert.match(whyOf(cards[0]), /it reaches ~\/\.ssh\/id_rsa, outside the project/);
    assert.equal(cards[0].fields.find((f) => f.label === "Where")?.value, docs, "it runs in ~/Documents");
  });
  assert.equal(homeTitle("cat ../.ssh/id_rsa", "/Users/you/Projects/proj", "/Users/you", "darwin", "/Users/you/Documents"), "cat ~/.ssh/id_rsa");
  assert.equal(homeTitle("cat ../.ssh/id_rsa", "/Users/you/Projects/proj", "/Users/you", "darwin"), "cat ~/Projects/.ssh/id_rsa", "from the project, as before");
});

test("a card's title keeps a path that goes up in the middle of a word as written, and its why names where a link before the `..` really leads", async () => {
  assert.equal(homeTitle("cat x/u?/../../.ssh/id_rsa", "/Users/you/Projects/proj", "/Users/you", "darwin"), "cat x/u?/../../.ssh/id_rsa");
  assert.equal(homeTitle("cat ../$HOME/.ssh/id_rsa", "/Users/you/Projects/proj", "/Users/you", "darwin"), "cat ../$HOME/.ssh/id_rsa", "a word the shell fills in isn't a path to say");
  await underHome(async ({ home, root }) => {
    mkdirSync(join(home, "a", "b"), { recursive: true });
    mkdirSync(join(root, "x"));
    symlinkSync(join(home, "a", "b"), join(root, "x", "up"));
    for (const access of ["ask", "auto"] as Access[]) {
      const { picked, cards } = await acpStep(run("cat x/u?/../../.ssh/id_rsa"), access, root);
      assert.equal(picked, "no", access);
      assert.equal(cards.length, 1, access);
      assert.equal(cards[0].title, "cat x/u?/../../.ssh/id_rsa", access);
      assert.match(whyOf(cards[0]), /it reaches ~\/\.ssh\/id_rsa, outside the project/, access);
      assert.doesNotMatch(whyOf(cards[0]), /Projects\/proj/, access);
    }
  });
});

test("a card for a read through a word the shell fills in says so with the word as written, never as a path in the project", async () => {
  await underHome(async ({ root }) => {
    for (const command of ['cat "$=HOME/.ssh/id_rsa"', "cat $HOME/.ssh/id_rsa", 'cat "$~HOME/.ssh/id_rsa"']) {
      const { cards } = await acpStep(run(command), "ask", root);
      assert.equal(cards.length, 1, command);
      // zsh's own spellings aren't known to only read, so nothing is said of where they read.
      if (/\$[=~]/.test(command)) continue;
      const word = command.replace(/^cat /, "").replace(/"/g, "");
      assert.equal(whyOf(cards[0]).split(" | ")[0], `it reads a place the shell fills in: ${word}`, command);
    }
    // A pattern from home says what it matches.
    const { cards } = await acpStep(run("cat ~/.s?h/id_*"), "ask", root);
    assert.match(whyOf(cards[0]), /it reaches ~\/\.ssh\/id_rsa, outside the project/);
  });
});

test("at Auto a command that only reads, run from a folder under home outside the project, goes as the same read named from the project does, while a key, a .env or a recursive read of that folder still asks", async () => {
  await underHome(async ({ home, root, docs, other }) => {
    // OpenCode 2.4.2 asks twice, the same both times: to reach the folder, then to run (seen).
    const fake = script("opencode", ACP_ASKS);
    const twice = [inFolder2("cat plain.txt", docs), inFolder2("cat plain.txt", docs)].map((toolCall) => ({ method: "session/request_permission", params: { sessionId: "s-new", options, toolCall: { toolCallId: "c1", ...toolCall } } }));
    const s = acpProvider("acp.fake" as ProviderInfo["id"], { label: "Fake", cmd: [fake.file], login: "" }).open({ cwd: root, model: "default", effort: "medium", access: "auto", soul: "", guard: true, env: { ...process.env, FAKE_LOG: fake.log, FAKE_ASK: JSON.stringify(twice) } } as OpenOptions);
    const { r, sink } = recorder();
    await s.turn("go", sink, new AbortController().signal);
    s.close();
    assert.deepEqual(r.cards, [], "cat plain.txt from ~/Documents");
    assert.deepEqual(fake.read().filter((m) => m.id >= 900 && !m.method).map((m) => m.result?.outcome?.optionId), ["yes", "yes"]);
    assert.deepEqual(await acpStep(run(`cat ${join(docs, "plain.txt")}`), "auto", root), { picked: "yes", cards: [] }, "the same read named from the project");
    for (const command of ["ls", "head -n 3 plain.txt", "wc -l plain.txt", "grep -n words plain.txt"]) assert.deepEqual(await acpStep(inFolder2(command, docs), "auto", root), { picked: "yes", cards: [] }, command);
    const asks: [string, string][] = [["cat ../.ssh/id_rsa", docs], ["cat .env", other], ["grep -r KEY", other], ["grep -rn KEY .", other], ["rg KEY", other], ["find . -name x", other], ["ls -R", other], ["git diff", other], ["cat plain.txt", home], ["cat id_rsa", join(home, ".ssh")]];
    for (const [command, at] of asks) {
      const out = await acpStep(inFolder2(command, at), "auto", root);
      assert.equal(out.picked, "no", `${command} in ${at}`);
      assert.equal(out.cards.length, 1, `${command} in ${at}`);
    }
  });
});

/* --------------------------------- The folder a command runs in, and what git starts there --------------------------------- */

test("an ACP agent's git in a bare repository a clone brought, a read through a link out of the project and one in a folder that can't be told are refused at Read only, and come to you as high above it", async () => {
  const { root } = withGh();
  mkdirSync(join(root, "bare"));
  writeFileSync(join(root, "bare", "HEAD"), "ref: refs/heads/main\n");
  symlinkSync("..", join(root, "out"));
  mkdirSync(join(root, "src "));
  const step = (command: string, workdir: unknown) => ({ kind: "execute", title: command, rawInput: { command, workdir } });
  for (const [command, workdir] of [["git diff", "bare"], ["git status", join(root, "bare")], ["git log --oneline", "out"], ["ls", "src "], ["ls", "gone"], ["ls", 7]] as const) {
    assert.deepEqual(await acpStep(step(command, workdir), "read", root, LEVELS), { picked: "no", cards: [] }, `read: ${command} in ${workdir}`);
    // Auto reads outside the project where no secret is, through a link too: that one asks at Edits, as a read outside does.
    const level = workdir === "out" ? "edits" : "auto";
    const asked = await acpStep(step(command, workdir), level, root);
    assert.deepEqual([asked.picked, asked.cards.map((c) => c.risk)], ["no", ["high"]], `${level}: ${command} in ${workdir}`);
  }
  assert.deepEqual(await acpStep(step("cat a.ts", "src"), "read", root, LEVELS), { picked: "yes", cards: [] });
});

test("an ACP agent's git starts no watcher and writes no index as it looks, and runs no hook or signer only in a session that reads for good", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-acp-git-"));
  const log = join(dir, "seen");
  const bin = join(dir, "agent");
  writeFileSync(bin, `#!${process.execPath}\nconst e = process.env;\nrequire("node:fs").writeFileSync(${JSON.stringify(log)}, JSON.stringify([e.GIT_OPTIONAL_LOCKS, ...Array.from({ length: Number(e.GIT_CONFIG_COUNT ?? 0) }, (_, i) => e["GIT_CONFIG_KEY_" + i])]));\nrequire("node:readline").createInterface({ input: process.stdin }).on("line", (l) => { const m = JSON.parse(l); if (m.id !== undefined && m.method) console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: m.method === "session/new" ? { sessionId: "s1" } : m.method === "initialize" ? { protocolVersion: 1, agentCapabilities: {} } : { stopReason: "end_turn" } })); });\n`, { mode: 0o755 });
  const p = acpProvider("cursor", { label: "Agent", cmd: [bin, "acp"], login: "" });
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  for (const [more, hooksOff] of [[{ access: "read", scan: true }, true], [{ access: "read" }, false], [{ access: "edits" }, false]] as const) {
    const s = p.open({ cwd: dir, model: "default", effort: "", soul: "", guard: true, env, ...more } as OpenOptions);
    await s.turn("hi", recorder().sink, new AbortController().signal);
    await s.close();
    const [locks, ...keys] = JSON.parse(readFileSync(log, "utf8")) as string[];
    assert.deepEqual([locks, keys.includes("core.fsmonitor"), keys.includes("core.hooksPath")], ["0", true, hooksOff], JSON.stringify(more));
  }
});
