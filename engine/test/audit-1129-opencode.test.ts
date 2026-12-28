/*
  The pre-release audit of 2026-11-29 on OpenCode's server driver (providers/opencode-server.ts): a shell call's working
  folder, OpenCode 2's question forms, the settle wait after a subagent, grep and glob patterns, the context meter after a
  compaction, the shared server's idle timer, and a subagent's reach at Auto. The server is the small fake in
  opencode-v2-mock.ts, and a fake `opencode` binary where the server's own process matters. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Access, Question } from "../../contracts/src/index.ts";
import { daemonConfigContent, OpenCodeDaemon, OpenCodeServerSession, opencodeSessionRules, setDaemonIdleMs } from "../src/providers/opencode-server.ts";
import { KEY_VAR, type ApprovalRequest, type OpenOptions, type TurnSink } from "../src/providers/types.ts";
import { baseOpts, mockOpenCode, recorder, settled, tick, until, type Json } from "./opencode-v2-mock.ts";

/** A fake home in the temporary folder with a key in it, a project inside it with a subfolder, and Documents beside it. */
function home() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "lc-oc-1129-")));
  const h = join(base, "home");
  const proj = join(h, "Project", "proj");
  mkdirSync(join(proj, "a", "b"), { recursive: true });
  mkdirSync(join(h, "Documents"), { recursive: true });
  mkdirSync(join(h, ".ssh"), { recursive: true });
  writeFileSync(join(h, ".ssh", "id_rsa"), "-----BEGIN OPENSSH PRIVATE KEY-----\nnot a real key\n");
  writeFileSync(join(h, "Documents", "notes.md"), "notes");
  writeFileSync(join(proj, "a", "b", "README.md"), "readme");
  return { home: h, proj, sub: join(proj, "a", "b"), docs: join(h, "Documents"), key: join(h, ".ssh", "id_rsa") };
}

/** A sink that records every card and denies it, the questions it was asked and what it answered, and the usage it heard. */
function sinkOf(answer: (qs: Question[]) => Record<string, string> | null = () => null) {
  const rec = recorder();
  const cards: ApprovalRequest[] = [];
  const asked: Question[][] = [];
  const consents: unknown[] = [];
  const usages: Json[] = [];
  const keyed: [string, string | undefined][] = [];
  const sink = {
    ...rec.sink,
    approve: async (req: ApprovalRequest) => (cards.push(req), { allow: false }),
    ask: async (qs: Question[], _signal: AbortSignal, o?: { consent?: unknown }) => (asked.push(qs), consents.push(o?.consent), answer(qs)),
    usage: (u: Json) => void usages.push(u),
    notice: (m: string, key?: string) => (rec.notices.push(m), keyed.push([m, key])),
  } as unknown as TurnSink;
  return { sink, cards, asked, consents, usages, keyed, notices: rec.notices };
}

/**
  One turn on the fake server at a level: the model's call `call_1` is named `tool` with `input`, then each ask comes in turn
  and waits for its answer, a refused one ending the step. What each ask was answered, and the cards they brought.
*/
async function asks(access: Access, cwd: string, tool: string | undefined, input: Json | undefined, list: Json[], extra: Partial<OpenOptions> = {}) {
  const mock = await mockOpenCode();
  const d = await OpenCodeDaemon.connect(mock.url, mock.password);
  const s = new OpenCodeServerSession(baseOpts(cwd, { access, ...extra }), async () => d);
  s.reconcileMs = 0;
  const out = sinkOf();
  const replies: string[] = [];
  mock.hooks.prompt = (sid, _body, res) => {
    mock.json(res, 200, { data: { id: "msg_1" } });
    void (async () => {
      mock.emit("session.execution.started", { sessionID: sid });
      if (tool) mock.emit("session.tool.input.started", { sessionID: sid, id: "call_1", name: tool });
      if (tool && input) mock.emit("session.tool.called", { sessionID: sid, id: "call_1", name: tool, input });
      for (const [i, ask] of list.entries()) {
        mock.emit("permission.asked", { id: `per_${i}`, sessionID: sid, source: { type: "tool", messageID: "msg_1", id: "call_1" }, ...ask });
        await until(() => mock.requests.some((r) => r.path.endsWith(`/permission/per_${i}/reply`)), `ask ${i} was answered`);
        const reply = String(mock.requests.find((r) => r.path.endsWith(`/permission/per_${i}/reply`))?.body?.decision);
        replies.push(reply);
        if (reply === "reject") break;
      }
      mock.emit("session.execution.succeeded", { sessionID: sid });
    })();
    return true;
  };
  try {
    assert.equal(await settled(s.turn("go", out.sink, new AbortController().signal)), "ok");
    return { replies, cards: out.cards, notices: out.notices };
  } finally {
    s.close();
    d.shutdown();
    await mock.close();
  }
}

const shell = (command: string) => ({ action: "shell", resources: [command] });
const reach = (dir: string) => ({ action: "external_directory", resources: [`${dir}/*`], metadata: { parentDir: dir } });

/* --------------------------------- A shell call's working folder --------------------------------- */

test("opencode server: a read-only command run from a subfolder is judged from there, so a key above the project asks at Auto and Edits and Read only refuses it", async () => {
  const p = home();
  const input = { command: "cat ../../../../.ssh/id_rsa", workdir: p.sub };
  const read = await asks("read", p.proj, "shell", input, [shell(input.command)]);
  assert.deepEqual(read.replies, ["reject"]);
  for (const level of ["auto", "edits"] as const) {
    const out = await asks(level, p.proj, "shell", input, [shell(input.command)]);
    assert.deepEqual(out.replies, ["reject"], level);
    assert.equal(out.cards.length, 1, level);
    assert.equal(out.cards[0].risk, "high", level);
    assert.equal(out.cards[0].fields.find((f) => f.label === "File")?.value, p.key, `${level}: the card names the key`);
    assert.equal(out.cards[0].fields.find((f) => f.label === "Command")?.value, input.command, `${level}: and the command`);
  }
});

test("opencode server: a shell call whose working folder is outside the project is judged from there at Auto, so its reach goes by itself and the key it names asks", async () => {
  const p = home();
  const input = { command: "cat ../.ssh/id_rsa", workdir: p.docs };
  const out = await asks("auto", p.proj, "shell", input, [reach(p.docs), shell(input.command)]);
  assert.deepEqual(out.replies, ["once", "reject"]);
  assert.equal(out.cards.length, 1);
  assert.equal(out.cards[0].risk, "high");
  assert.equal(out.cards[0].fields.find((f) => f.label === "File")?.value, p.key);
});

test("opencode server: a cd before a read-only command does not hide a key from Auto", async () => {
  const p = home();
  const command = `cd ${p.docs} && cat ../.ssh/id_rsa`;
  const out = await asks("auto", p.proj, "shell", { command }, [reach(p.docs), shell(command)]);
  assert.deepEqual(out.replies, ["once", "reject"]);
  assert.equal(out.cards[0]?.risk, "high");
  assert.equal(out.cards[0]?.fields.find((f) => f.label === "File")?.value, p.key);
  // A cd to a folder from home, as the shell takes it.
  const tilde = "cd ~/Documents && cat ../.ssh/id_rsa";
  const fromHome = await asks("auto", p.proj, "shell", { command: tilde }, [reach(p.docs), shell(tilde)], { env: { ...process.env, HOME: p.home } });
  assert.deepEqual(fromHome.replies, ["once", "reject"]);
  assert.equal(fromHome.cards[0]?.risk, "high");
});

test("opencode server: cds that go nowhere before the one that matters do not hide a key from Auto", async () => {
  const p = home();
  for (const command of [`cd . && cd . && cd . && cd . && cd . && cd ${p.docs} && cat ../.ssh/id_rsa`, `cd x1; cd x2; cd x3; cd x4; cd x5; cd ${p.docs}; cat ../.ssh/id_rsa`, `cd x1; cd x2; cd x3; cd x4; cd x5; cd x6; cd ${p.docs}; cat ../.ssh/id_rsa`]) {
    const out = await asks("auto", p.proj, "shell", { command }, [reach(p.docs), shell(command)]);
    assert.deepEqual(out.replies, ["once", "reject"], command);
    assert.equal(out.cards.length, 1, command);
    assert.equal(out.cards[0].risk, "high", command);
  }
});

test("opencode server: a read-only command in a project whose folder name has a bracket, a brace or a question mark goes by itself at every level", async () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "lc-oc-1129-")));
  for (const name of ["my [draft] app", "app {old}", "app {a,b}", "what?", "star*"]) {
    const proj = join(base, name);
    mkdirSync(join(proj, "docs"), { recursive: true });
    writeFileSync(join(proj, "README.md"), "readme");
    for (const level of ["read", "edits", "auto"] as const) {
      for (const [command, workdir] of [["cat README.md", undefined], ["cat ../README.md", join(proj, "docs")], ["ls *.md", undefined]] as const) {
        const out = await asks(level, proj, "shell", { command, ...(workdir ? { workdir } : {}) }, [shell(command)]);
        assert.deepEqual(out, { replies: ["once"], cards: [], notices: [] }, `${name} at ${level}: ${command}`);
      }
    }
    // Its .env is still a secret.
    const env = await asks("auto", proj, "shell", { command: "cat .env" }, [shell("cat .env")]);
    assert.equal(env.cards[0]?.risk, "high", `${name}: cat .env`);
  }
});

test("opencode server: at Auto a read-only command from a working folder still goes by itself when what it reads holds no secret", async () => {
  const p = home();
  const inside = await asks("auto", p.proj, "shell", { command: "cat README.md", workdir: p.sub }, [shell("cat README.md")]);
  assert.deepEqual(inside, { replies: ["once"], cards: [], notices: [] });
  const outside = await asks("auto", p.proj, "shell", { command: "cat notes.md", workdir: p.docs }, [reach(p.docs), shell("cat notes.md")]);
  assert.deepEqual(outside, { replies: ["once", "once"], cards: [], notices: [] });
});

/* --------------------------------- grep and glob patterns --------------------------------- */

test("opencode server: a grep or glob pattern that begins with a slash is a search, not a place outside the project, at Read only and at Edits", async () => {
  const p = home();
  for (const ask of [
    { action: "grep", resources: ["/api/v1"], metadata: { root: "." } },
    { action: "grep", resources: ["// TODO"], metadata: { root: "." } },
    { action: "glob", resources: ["/**/*.ts"], metadata: { root: "." } },
  ]) {
    assert.deepEqual(await asks("read", p.proj, ask.action, undefined, [ask]), { replies: ["once"], cards: [], notices: [] }, `read: ${ask.resources[0]}`);
    assert.deepEqual(await asks("edits", p.proj, ask.action, undefined, [ask]), { replies: ["once"], cards: [], notices: [] }, `edits: ${ask.resources[0]}`);
  }
});

test("opencode server: a grep whose search root is a .env file still asks, and Read only refuses it", async () => {
  const p = home();
  const ask = { action: "grep", resources: ["KEY"], metadata: { root: ".", path: ".env" } };
  assert.deepEqual((await asks("read", p.proj, "grep", undefined, [ask])).replies, ["reject"]);
  const edits = await asks("edits", p.proj, "grep", undefined, [ask]);
  assert.equal(edits.cards[0]?.risk, "high");
  // A pattern that names a .env file is only words to look for.
  assert.deepEqual((await asks("read", p.proj, "grep", undefined, [{ action: "grep", resources: [".env"], metadata: { root: "." } }])).replies, ["once"]);
});

/* --------------------------------- A subagent's reach at Auto --------------------------------- */

test("opencode server: at Auto a subagent reading a non-secret file outside the project goes ahead with no card, as the lead's read does", async () => {
  // Not the fake home, which is in the temporary folder: a reach there goes by itself whatever the step.
  const p = home();
  const mock = await mockOpenCode();
  const d = await OpenCodeDaemon.connect(mock.url, mock.password);
  const s = new OpenCodeServerSession(baseOpts(p.proj, { access: "auto" }), async () => d);
  s.reconcileMs = 0;
  s.settleMs = 0;
  const out = sinkOf();
  mock.hooks.prompt = (sid, _body, res) => {
    mock.json(res, 200, { data: { id: "msg_1" } });
    void (async () => {
      const kid = "ses_kid";
      mock.emit("session.execution.started", { sessionID: sid });
      mock.emit("session.created", { sessionID: kid, parentID: sid, agent: "explore", title: "Look at the notes" });
      await tick(30);
      mock.emit("session.tool.input.started", { sessionID: kid, id: "call_c", name: "read" });
      mock.emit("permission.asked", { id: "per_c", sessionID: kid, action: "external_directory", resources: ["/etc/*"], metadata: { parentDir: "/etc" }, source: { type: "tool", messageID: "msg_k", id: "call_c" } });
      await until(() => mock.requests.some((r) => r.path.endsWith("/permission/per_c/reply")), "the subagent's ask was answered");
      mock.emit("session.execution.succeeded", { sessionID: kid });
      mock.emit("session.execution.succeeded", { sessionID: sid });
    })();
    return true;
  };
  try {
    assert.equal(await settled(s.turn("go", out.sink, new AbortController().signal)), "ok");
    assert.equal(mock.requests.find((r) => r.path.endsWith("/permission/per_c/reply"))?.body?.decision, "once");
    assert.deepEqual(out.cards, []);
  } finally {
    s.close();
    d.shutdown();
    await mock.close();
  }
});

/* --------------------------------- OpenCode 2's question forms --------------------------------- */

/** One turn in which OpenCode asks `form` (in the shape OpenCode 2.0.18 sends a question), answered by `answer`. */
async function formTurn(form: Json, answer: (qs: Question[]) => Record<string, string> | null) {
  const mock = await mockOpenCode();
  const d = await OpenCodeDaemon.connect(mock.url, mock.password);
  const s = new OpenCodeServerSession(baseOpts(home().proj), async () => d);
  s.reconcileMs = 0;
  const out = sinkOf(answer);
  mock.hooks.prompt = (sid, _body, res) => {
    mock.json(res, 200, { data: { id: "msg_1" } });
    void (async () => {
      mock.emit("session.execution.started", { sessionID: sid });
      mock.emit("form.created", { form: { id: "frm_1", sessionID: sid, title: "Questions", ...form } });
      await until(() => mock.requests.some((r) => r.path.endsWith("/form/frm_1/reply") || r.path.endsWith("/form/frm_1")), "the form was answered");
      mock.emit("session.execution.succeeded", { sessionID: sid });
    })();
    return true;
  };
  try {
    assert.equal(await settled(s.turn("go", out.sink, new AbortController().signal)), "ok");
    const sent = mock.requests.filter((r) => r.path.includes("/form/frm_1"));
    return { asked: out.asked, consents: out.consents, sent };
  } finally {
    s.close();
    d.shutdown();
    await mock.close();
  }
}

const COLOR = { key: "q0", title: "Color preference", description: "Which color do you prefer?", type: "string", options: [{ value: "Red", label: "Red", description: "Choose the color red" }, { value: "Blue", label: "Blue", description: "Choose the color blue" }], custom: true };

test("opencode server: an answer to OpenCode's question goes back under the field's key, with the field's title as the card's header", async () => {
  const out = await formTurn({ fields: [COLOR] }, (qs) => ({ [qs[0].question]: "Blue" }));
  const [q] = out.asked[0];
  assert.equal(q.header, "Color preference");
  assert.equal(q.question, "Which color do you prefer?");
  assert.equal(q.multiSelect, false);
  assert.deepEqual(q.options.map((o) => [o.label, o.description]), [["Red", "Choose the color red"], ["Blue", "Choose the color blue"]]);
  assert.deepEqual(out.sent.map((r) => [r.method, r.path.replace(/^.*\/form/, "/form"), r.body]), [["POST", "/form/frm_1/reply", { answer: { q0: "Blue" } }]]);
  // Words of your own for a field that takes them go as they are.
  const own = await formTurn({ fields: [COLOR] }, (qs) => ({ [qs[0].question]: "a sea green" }));
  assert.deepEqual(own.sent[0]?.body, { answer: { q0: "a sea green" } });
});

test("opencode server: a multiple-choice question from OpenCode is one on the card, and its answer goes back as a list of the options' values", async () => {
  const field = { key: "langs", title: "Languages", description: "Which languages?", type: "multiselect", options: [{ value: "ts", label: "TypeScript" }, { value: "rs", label: "Rust, the language" }, { value: "go", label: "Go" }] };
  const out = await formTurn({ fields: [field] }, (qs) => ({ [qs[0].question]: "TypeScript, Rust, the language" }));
  assert.equal(out.asked[0][0].multiSelect, true);
  assert.deepEqual(out.sent[0]?.body, { answer: { langs: ["ts", "rs"] } });
});

test("opencode server: a skipped OpenCode question cancels its form, telling OpenCode to go on, rather than answering it with nothing", async () => {
  const out = await formTurn({ fields: [COLOR] }, () => null);
  assert.equal(out.sent.length, 1);
  assert.equal(out.sent[0].method, "DELETE");
  assert.match(out.sent[0].path, /\/api\/session\/[^/]+\/form\/frm_1$/);
  assert.match(decodeURIComponent(out.sent[0].query), /message=.*dismissed this question/);
});

/* --------------------------------- The settle wait after a subagent --------------------------------- */

test("opencode server: a turn with no subagent ends at once, even after an earlier turn in the session ran one", async () => {
  const mock = await mockOpenCode();
  const d = await OpenCodeDaemon.connect(mock.url, mock.password);
  const s = new OpenCodeServerSession(baseOpts(home().proj), async () => d);
  s.reconcileMs = 0;
  s.settleMs = 600;
  let prompts = 0;
  mock.hooks.prompt = (sid, _body, res) => {
    const first = ++prompts === 1;
    mock.json(res, 200, { data: { id: `msg_${prompts}` } });
    void (async () => {
      mock.emit("session.execution.started", { sessionID: sid });
      if (first) {
        mock.emit("session.created", { sessionID: "ses_kid", parentID: sid, agent: "explore", title: "a look" });
        await tick(30);
        mock.emit("session.execution.succeeded", { sessionID: "ses_kid" });
      }
      mock.emit("session.text.delta", { sessionID: sid, assistantMessageID: `a_${prompts}`, delta: "ok" });
      mock.emit("session.execution.succeeded", { sessionID: sid });
    })();
    return true;
  };
  try {
    assert.equal(await settled(s.turn("one", recorder().sink, new AbortController().signal)), "ok");
    const from = mock.requests.length;
    const t0 = Date.now();
    assert.equal(await settled(s.turn("two", recorder().sink, new AbortController().signal)), "ok");
    const took = Date.now() - t0;
    assert.ok(took < 300, `the second turn took ${took} ms`);
    const later = mock.requests.slice(from).map((r) => `${r.method} ${r.path}`);
    assert.ok(!later.some((r) => /\/api\/session\/active|\/api\/experimental\/job|\/inbox$/.test(r)), later.join(", "));
  } finally {
    s.close();
    d.shutdown();
    await mock.close();
  }
});

/* --------------------------------- The context meter after a compaction --------------------------------- */

/** A session that hears events straight from a test, with no server under it. */
function direct() {
  const s = new OpenCodeServerSession({ access: "full", model: "opencode/big-pickle", effort: "", cwd: tmpdir(), env: {} } as unknown as OpenOptions, async () => {
    throw new Error("no daemon");
  });
  const out = sinkOf();
  (s as unknown as { sink: TurnSink }).sink = out.sink;
  return { s, out };
}

test("opencode server: after OpenCode compacts, the context meter no longer shows the size from before", () => {
  const { s, out } = direct();
  s.onEvent("session.step.ended", { sessionID: "ses_1", tokens: { input: 180_000, output: 500 } });
  s.onEvent("session.compaction.started", { sessionID: "ses_1", reason: "manual" });
  s.onEvent("session.usage.updated", { sessionID: "ses_1", tokens: { input: 181_000, output: 900 } });
  s.onEvent("session.compaction.ended", { sessionID: "ses_1", reason: "manual", tokens: { input: 566, output: 204, cache: { read: 183_522 } } });
  const context = out.usages.filter((u) => "contextTokens" in u).map((u) => u.contextTokens);
  assert.equal(context.at(-1), 0, JSON.stringify(context));
});

test("opencode server: a compaction OpenCode fails says so on the line that said it was compacting, and the next one has a line of its own", () => {
  const { s, out } = direct();
  s.onEvent("session.compaction.started", { sessionID: "ses_1", reason: "manual" });
  const key = out.keyed[0][1];
  assert.ok(key);
  s.onEvent("session.compaction.failed", { sessionID: "ses_1", error: { message: "model error" } });
  const last = out.keyed.filter(([, k]) => k === key).at(-1)?.[0];
  assert.match(String(last), /couldn't compact the conversation: model error/);
  s.onEvent("session.compaction.started", { sessionID: "ses_1", reason: "manual" });
  assert.notEqual(out.keyed.at(-1)?.[1], key);
});

/* --------------------------------- The shared server's idle timer --------------------------------- */

/** A fake `opencode` whose `serve` answers what a session's setup asks, its Liner tools taking `pendingMs` to connect. */
function fakeServe(pendingMs: number) {
  const dir = mkdtempSync(join(tmpdir(), "lc-oc-1129-bin-"));
  const bin = join(dir, "opencode");
  writeFileSync(
    bin,
    `#!${process.execPath}
const http = require("node:http");
let put = 0;
let named = "";
const send = (res, v) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
const s = http.createServer((req, res) => {
  const path = req.url.split("?")[0];
  if (path === "/api/info") return send(res, { version: "2.4.2" });
  if (path === "/api/event") { res.writeHead(200, { "content-type": "text/event-stream" }); res.write('data: {"type":"server.connected","data":{}}\\n\\n'); return; }
  if (req.method === "PUT" && path.startsWith("/api/experimental/mcp/")) { put = Date.now(); named = decodeURIComponent(path.slice("/api/experimental/mcp/".length)); return send(res, {}); }
  if (path === "/api/mcp") return send(res, { data: [{ name: named, status: { status: Date.now() - put < ${pendingMs} ? "pending" : "connected" } }] });
  if (req.method === "POST" && path === "/api/session") return send(res, { data: { id: "ses_new" } });
  res.writeHead(204); res.end();
});
s.listen(0, "127.0.0.1", () => console.log("opencode server listening on http://127.0.0.1:" + s.address().port));
`,
  );
  chmodSync(bin, 0o755);
  return bin;
}

test("opencode server: a new session set up while the shared server is about to go idle keeps the server", { skip: process.platform === "win32" }, async () => {
  const bin = fakeServe(400);
  const d = await OpenCodeDaemon.spawn(bin, { ...process.env });
  setDaemonIdleMs(60);
  try {
    // The last session left: the server is to go in 60 ms unless a session takes it.
    d.register("ses_old", {} as OpenCodeServerSession);
    d.unregister("ses_old");
    const s = new OpenCodeServerSession(baseOpts(home().proj, { mcp: { command: "node", args: ["x.js"], env: {} } } as Partial<OpenOptions>), async () => d);
    const ready = (s as unknown as { ensureReady: (sink: TurnSink) => Promise<unknown> }).ensureReady(recorder().sink);
    assert.equal(await settled(ready, 5000), "ok");
    assert.equal(d.alive, true, "the server is still there");
    s.close();
  } finally {
    setDaemonIdleMs(60_000);
    await d.shutdown();
  }
});

/* --------------------------------- A quoted search's backslash or $ --------------------------------- */

test("opencode server: a grep for `../` or for the end of a line names no place, so it goes by itself at Edits and at Auto", async () => {
  const p = home();
  for (const command of [String.raw`grep -rn '\.\./' a`, String.raw`grep -rn "\.\." a`, `grep -rn "TODO$" a`]) {
    for (const level of ["edits", "auto"] as const) assert.deepEqual(await asks(level, p.proj, "shell", { command }, [shell(command)]), { replies: ["once"], cards: [], notices: [] }, `${level}: ${command}`);
  }
});

/* --------------------------------- A flag's own value, zsh's `**`, a search that follows links --------------------------------- */

test("opencode server: a key named as a flag's glued value, through zsh's `**/` or by a search that follows links is refused at Read only and asks at Auto, and the same in the project goes", async () => {
  const p = home();
  mkdirSync(join(p.proj, "x", "a", "b"), { recursive: true });
  symlinkSync(join(p.home, ".ssh"), join(p.proj, "x", "a", "b", "k"));
  for (const command of [`file -f${p.key}`, "cat x/**/k/id_*", `grep -rS "" x`, `rg -L "" x`]) {
    assert.deepEqual((await asks("read", p.proj, "shell", { command }, [shell(command)])).replies, ["reject"], `read: ${command}`);
    const out = await asks("auto", p.proj, "shell", { command }, [shell(command)]);
    assert.deepEqual(out.replies, ["reject"], `auto: ${command}`);
    assert.equal(out.cards.length, 1, `auto: ${command}`);
  }
  for (const command of ["file -fa/b/README.md", "cat a/**/README.md", `grep -rS "" a`]) assert.deepEqual((await asks("read", p.proj, "shell", { command }, [shell(command)])).replies, ["once"], `read: ${command}`);
});

/* --------------------------------- A listing of a folder under home --------------------------------- */

test("opencode server: at Auto a listing of a folder under home outside the project goes by itself, as it shows names, and a recursive listing or a search there still asks", async () => {
  const p = home();
  writeFileSync(join(p.docs, ".env"), "KEY=1");
  const was = process.env.HOME;
  process.env.HOME = p.home;
  try {
    for (const command of [`ls -la ${p.docs}`, `stat ${p.docs}`]) assert.deepEqual(await asks("auto", p.proj, "shell", { command }, [reach(p.docs), shell(command)]), { replies: ["once", "once"], cards: [], notices: [] }, command);
    assert.deepEqual(await asks("auto", p.proj, "shell", { command: "ls ../" }, [reach(join(p.home, "Project")), shell("ls ../")]), { replies: ["once", "once"], cards: [], notices: [] }, "ls ../");
    for (const command of [`ls -R ${p.docs}`, `grep -rn KEY ${p.docs}`]) {
      const out = await asks("auto", p.proj, "shell", { command }, [reach(p.docs), shell(command)]);
      assert.deepEqual(out.replies, ["reject"], command);
      assert.equal(out.cards.length, 1, command);
    }
  } finally {
    process.env.HOME = was;
  }
});

/* --------------------------------- Re-review round 1: zsh's $ forms, an escaped quote, a `--` before another command --------------------------------- */

test("opencode server: a key read through zsh's `$=HOME` or `$~HOME`, after a word with a `\\\"` in it, or glued to a flag after another command's `--` is refused at Read only and asks at Auto", async () => {
  const p = home();
  for (const command of [`cat "$=HOME/.ssh/id_rsa"`, `cat "/$~HOME/.ssh/id_rsa"`, String.raw`cat "a\" x" ${p.key} "y"`, `cat -- a/b/README.md; file -f${p.key}`]) {
    assert.deepEqual((await asks("read", p.proj, "shell", { command }, [shell(command)])).replies, ["reject"], `read: ${command}`);
    const out = await asks("auto", p.proj, "shell", { command }, [shell(command)]);
    assert.deepEqual(out.replies, ["reject"], `auto: ${command}`);
    assert.equal(out.cards.length, 1, `auto: ${command}`);
  }
});

test("opencode server: a cd given only a flag or `--`, which goes home, never only reads, so a key named after it asks at Auto and Edits and Read only refuses it", async () => {
  const p = home();
  for (const command of ["cd -P && cat .ssh/id_rsa", "cd -- && cat .ssh/id_rsa", `cd "-L"; cat .ssh/id_rsa`]) {
    const read = await asks("read", p.proj, "shell", { command }, [shell(command)], { env: { ...process.env, HOME: p.home } });
    assert.deepEqual(read.replies, ["reject"], `read: ${command}`);
    for (const level of ["auto", "edits"] as const) {
      const out = await asks(level, p.proj, "shell", { command }, [shell(command)], { env: { ...process.env, HOME: p.home } });
      assert.deepEqual(out.replies, ["reject"], `${level}: ${command}`);
      assert.equal(out.cards.length, 1, `${level}: ${command}`);
    }
  }
});

test("opencode server: at Auto a command that only reads what it names, run from a folder under home, reaches that folder by itself as the ACP driver lets it, while a recursive read there or a key it names still asks", async () => {
  const p = home();
  const was = process.env.HOME;
  // Home in the test's own folder: the temporary folder holds it, so it's no scratch folder now (tempRoots), as home never is.
  process.env.HOME = p.home;
  try {
    const env = { ...process.env, HOME: p.home };
    const plain = { command: "cat notes.md", workdir: p.docs };
    const out = await asks("auto", p.proj, "shell", plain, [reach(p.docs), shell(plain.command)], { env });
    assert.deepEqual(out.replies, ["once", "once"]);
    assert.deepEqual(out.cards, []);
    for (const command of ["grep -r KEY", "cat ../.ssh/id_rsa"]) {
      const r = await asks("auto", p.proj, "shell", { command, workdir: p.docs }, [reach(p.docs), shell(command)], { env });
      assert.equal(r.cards.length, 1, command);
      assert.ok(r.replies.includes("reject"), command);
    }
  } finally {
    process.env.HOME = was;
  }
});

test("opencode server: a card for a pattern that goes up through a link in the project names in its File field the key it really reaches, not a path in the project", async () => {
  const p = home();
  mkdirSync(join(p.home, "a", "b"), { recursive: true });
  mkdirSync(join(p.proj, "x"));
  symlinkSync(join(p.home, "a", "b"), join(p.proj, "x", "up"));
  for (const command of ["cat x/u?/../../.ssh/id_rsa", `cat ${p.home}/.s?h/id_*`]) {
    const out = await asks("edits", p.proj, "shell", { command }, [shell(command)]);
    assert.equal(out.cards.length, 1, command);
    assert.equal(out.cards[0].fields.find((f) => f.label === "File")?.value, p.key, command);
  }
});

/* --------------------------------- Web search and fetch asks --------------------------------- */

/** OpenCode 2.4's question before its first web search with no search provider set, as its binary builds it. */
const WEB_FORM = { metadata: { kind: "websearch.provider" }, fields: [{ key: "choice", description: "Allow OpenCode to search the web for up-to-date information?", type: "string", options: [{ value: "allow", label: "Allow search via Exa, Firecrawl" }, { value: "choose", label: "Choose another provider" }, { value: "disable", label: "Disable web search" }] }] };

test("opencode server: OpenCode's question before a web search says it only asks leave to search, naming the answer that allows it", async () => {
  const out = await formTurn(WEB_FORM, (qs) => ({ [qs[0].question]: "Allow search via Exa, Firecrawl" }));
  assert.deepEqual(out.consents[0], { what: "web search", answers: { "Allow OpenCode to search the web for up-to-date information?": "Allow search via Exa, Firecrawl" } });
  assert.deepEqual(out.sent[0]?.body, { answer: { choice: "allow" } });
  // Any other question carries no such leave.
  const other = await formTurn({ fields: [COLOR] }, (qs) => ({ [qs[0].question]: "Blue" }));
  assert.equal(other.consents[0], undefined);
});

test("opencode server: a web search ask names its query and a web fetch its address, never as a file to edit", async () => {
  const p = home();
  const out = await asks("ask", p.proj, "websearch", { query: "tide tables" }, [{ action: "websearch", resources: ["tide tables"] }]);
  const card = out.cards[0];
  assert.equal(card.tool, "websearch");
  assert.deepEqual(card.fields[0], { label: "Query", value: "tide tables" });
  assert.ok(!card.fields.some((f) => f.label === "File"), "it used to be shown as File: tide tables");
  assert.equal(card.web, "web search", "marked as OpenCode's own search");
  const fetch = await asks("ask", p.proj, "webfetch", { url: "https://tides.example/today" }, [{ action: "webfetch", resources: ["https://tides.example/today"] }]);
  assert.deepEqual(fetch.cards[0].fields[0], { label: "Address", value: "https://tides.example/today" });
  assert.equal(fetch.cards[0].web, "web fetch");
  // An MCP server's tool asks as server_tool: never marked, whatever the server is called.
  const mcp = await asks("ask", p.proj, "web_search", { query: "tide tables" }, [{ action: "web_search", resources: ["*"] }]);
  assert.equal(mcp.cards[0]?.web, undefined);
});

/* --------------------------------- The folder a command runs in, and what git starts there --------------------------------- */

/** A project with what a clone can carry: a bare repository, a link out of it, and a folder whose name ends in a space beside its twin. */
function clone() {
  const p = home();
  const bare = join(p.proj, "bare");
  mkdirSync(join(bare, "objects"), { recursive: true });
  mkdirSync(join(bare, "refs"));
  writeFileSync(join(bare, "HEAD"), "ref: refs/heads/main\n");
  writeFileSync(join(bare, "config"), "[core]\n\tbare = false\n\tfsmonitor = ./x\n");
  symlinkSync(p.docs, join(p.proj, "out"));
  mkdirSync(join(p.proj, "a "));
  return p;
}

test("opencode server: a command is judged from the folder it runs in, so git in a bare repository a clone brought, a folder a link leads out to and one that can't be told are refused at Read only and come to you above it", async () => {
  const p = clone();
  const cases: [string, Json | undefined][] = [
    ["git diff", { workdir: "bare" }],
    ["git status", { workdir: join(p.proj, "bare") }],
    // OpenCode 2.6.6 runs it in the link's place and asks nothing of its own to go there.
    ["git log --oneline", { workdir: "out" }],
    // Taken as written, it is another folder than `a`.
    ["ls", { workdir: "a " }],
    ["ls", { workdir: "gone" }],
    ["ls", { workdir: "gpu:/work" }],
    ["ls", { workdir: 7 }],
    // The call's own event never came, and only it names the folder.
    ["git diff", undefined],
  ];
  for (const [command, more] of cases) {
    const input = more && { command, ...more };
    const read = await asks("read", p.proj, "shell", input, [shell(command)]);
    assert.deepEqual([read.replies, read.cards], [["reject"], []], `read: ${command} ${JSON.stringify(more)}`);
    // Auto reads outside the project where no secret is, through a link too: that one asks at Edits, as a read outside does.
    const level = more?.workdir === "out" ? "edits" : "auto";
    const asked = await asks(level, p.proj, "shell", input, [shell(command)]);
    assert.deepEqual([asked.replies, asked.cards.map((c) => c.risk)], [["reject"], ["high"]], `${level}: ${command} ${JSON.stringify(more)}`);
  }
  // From a folder of the project a read goes as it did, and so does one with no folder named.
  for (const input of [{ command: "cat README.md", workdir: "a/b" }, { command: "git diff" }]) assert.deepEqual((await asks("read", p.proj, "shell", input, [shell(input.command)])).replies, ["once"], JSON.stringify(input));
});

test("opencode server: an API endpoint's key is the server's alone, so a command an agent runs has none to print", async () => {
  const p = home();
  const mock = await mockOpenCode();
  const d = await OpenCodeDaemon.connect(mock.url, mock.password);
  const s = new OpenCodeServerSession(baseOpts(p.proj, { env: { ...process.env, [KEY_VAR]: "fw_the-key", TIDE: "high" } }), async () => d);
  s.reconcileMs = 0;
  try {
    await (s as unknown as { ensureReady: (sink: TurnSink) => Promise<unknown> }).ensureReady(recorder().sink);
    const vars = mock.requests.findLast((r) => r.method === "PUT" && r.path.endsWith("/environment"))!.body!.variables as Record<string, string>;
    assert.equal(vars.TIDE, "high", "the rest of its environment is the session's");
    assert.ok(!Object.values(vars).includes("fw_the-key"), "a command could print the key");
  } finally {
    s.close();
    d.shutdown();
    await mock.close();
  }
});

test("opencode server: at Read only its commands' git writes no index and runs no hook, watcher or signer, and at a level that commits only the watcher and the index stay off, changed as the level is", async () => {
  const p = home();
  const mock = await mockOpenCode();
  const d = await OpenCodeDaemon.connect(mock.url, mock.password);
  const s = new OpenCodeServerSession(baseOpts(p.proj, { access: "read", env: { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "Pat" } }), async () => d);
  s.reconcileMs = 0;
  const at = (access: Access) => { const { model, effort } = baseOpts(p.proj); return { model, effort, access }; };
  const git = () => {
    const vars = mock.requests.findLast((r) => r.method === "PUT" && r.path.endsWith("/environment"))!.body!.variables as Record<string, string>;
    return { locks: vars.GIT_OPTIONAL_LOCKS, keys: Array.from({ length: Number(vars.GIT_CONFIG_COUNT) }, (_, i) => vars[`GIT_CONFIG_KEY_${i}`]) };
  };
  try {
    await (s as unknown as { ensureReady: (sink: TurnSink) => Promise<unknown> }).ensureReady(recorder().sink);
    assert.equal(git().locks, "0");
    for (const key of ["user.name", "core.fsmonitor", "core.hooksPath", "gpg.program"]) assert.ok(git().keys.includes(key), key);
    assert.equal(await s.update(at("edits")), true);
    assert.deepEqual(git(), { locks: "0", keys: ["user.name", "core.fsmonitor"] }, "your commits keep their hooks and their signing");
    await s.update(at("read"));
    assert.ok(git().keys.includes("core.hooksPath"));
  } finally {
    s.close();
    d.shutdown();
    await mock.close();
  }
});

test("opencode server: the tool that moves a session to another folder without asking is off its list at every level", () => {
  for (const access of ["read", "edits", "full"] as Access[]) assert.deepEqual(opencodeSessionRules(baseOpts(home().proj, { access }), undefined, {}).findLast((r) => r.action === "cd"), { action: "cd", resource: "*", effect: "deny" }, access);
  assert.equal(JSON.parse(daemonConfigContent({})).permission.cd, "deny");
});
