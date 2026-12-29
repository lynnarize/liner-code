/*
  What Auto asks outside the project, after the owner asked for Auto to behave like Claude Code's auto mode ("it's too much
  asking permission"): a temporary folder is as good as the project, and reading or searching a place that holds no secret
  goes by itself, on every tool. Writing elsewhere outside, a key, git's own folder there and a link out of the temporary
  folder still come to you, and the other levels ask as they did. The agents are small fakes: ACP over stdio, OpenCode's
  server over HTTP, Codex's app server, and Claude Code as the runtime sees its asks. Run with `npm test -w engine`.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { systemTmpdir, tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import type { Access, Item, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { acpProvider, readableOutside, tempPlace, tempRoots } from "../src/providers/acp.ts";
import { CodexServerSession } from "../src/providers/codex-server.ts";
import { OpenCodeDaemon, OpenCodeServerSession } from "../src/providers/opencode-server.ts";
import type { ApprovalRequest, OpenOptions, Provider, TurnSink } from "../src/providers/types.ts";
import { judge } from "../src/risk.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, what: string, ms = 3000) {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await tick();
  assert.ok(ok(), what);
}

/**
  A home folder with nothing in it, set as HOME (os.homedir reads it) until the test ends, so what's asked doesn't hang on
  the keys this machine has: a CI runner has no ~/.ssh/id_rsa. Beside the temporary folder rather than in it, as a home in
  it would make it no temporary folder (tempRoots).
*/
function scratchHome(t: TestContext) {
  const saved = process.env.HOME;
  const temp = realpathSync(systemTmpdir());
  let home: string;
  try {
    home = mkdtempSync(join(dirname(temp), "lc-home-"));
  } catch {
    home = mkdtempSync(join(temp, "lc-home-"));
  }
  process.env.HOME = home;
  t.after(() => {
    if (saved === undefined) delete process.env.HOME;
    else process.env.HOME = saved;
    rmSync(home, { recursive: true, force: true });
  });
  return home;
}

/** The places every driver is tried on. Nothing is made in the home folder: a path there that doesn't exist is judged as written. */
function places() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "lc-auto-root-")));
  // Another folder in the temporary folder, outside the project: OpenCode's scratch folder is one (…/T/opencode).
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), "lc-auto-scratch-")));
  writeFileSync(join(scratch, "out.txt"), "x");
  mkdirSync(join(scratch, ".git", "hooks"), { recursive: true });
  // A link in the temporary folder that leads to the home folder.
  symlinkSync(homedir(), join(scratch, "home-link"));
  return {
    root,
    scratch,
    opencode: join(scratch, "opencode"),
    homeFile: join(homedir(), "lc-auto-reach-never-made", "notes.txt"),
    key: join(homedir(), ".ssh", "id_rsa"),
    linkOut: join(scratch, "home-link", "lc-auto-reach-never-made.txt"),
    hosts: "/etc/hosts",
  };
}

/* ------------------------------------------- The rule ------------------------------------------- */

test("the temporary folders are this user's and /tmp, by their real paths, and never home or a folder home is in", () => {
  const roots = tempRoots();
  assert.ok(roots.includes(realpathSync(systemTmpdir())), roots.join(", "));
  if (process.platform === "darwin") assert.ok(roots.includes("/private/tmp"), "/tmp is /private/tmp on a Mac");
  assert.ok(roots.every((r) => r !== "/" && !homedir().startsWith(r + "/") && r !== homedir()));
});

test("a temporary place counts by where it really is: its /var spelling too, not a link out, a key or git's own folder there", () => {
  const p = places();
  assert.equal(tempPlace(join(p.scratch, "out.txt"), p.root, true), true);
  assert.equal(tempPlace(`${p.opencode}/*`, p.root, true), true, "OpenCode's ask for its scratch folder, with its /*");
  if (process.platform === "darwin") {
    assert.equal(tempPlace(p.scratch.replace(/^\/private\/var\//, "/var/"), p.root, true), true, "the /var/folders spelling of the same folder");
    assert.equal(tempPlace("/tmp/lc-auto-reach-new.txt", p.root, true), true);
  }
  assert.equal(tempPlace(p.linkOut, p.root, true), false, "a link out of the temporary folder is wherever it leads");
  assert.equal(tempPlace(join(p.scratch, ".git", "hooks", "pre-commit"), p.root, true), false, "git's own folder there runs code");
  assert.equal(tempPlace(join(p.scratch, ".git", "hooks", "pre-commit"), p.root, false), true, "reading it is a read");
  assert.equal(tempPlace(join(p.scratch, ".env"), p.root, false), false, "a .env file is a secret wherever it is");
  assert.equal(tempPlace(p.homeFile, p.root, false), false);
});

test("a place outside the project may be read at Auto unless it is a key or a folder that holds keys", () => {
  const root = places().root;
  assert.equal(readableOutside("/etc/hosts", root), true);
  assert.equal(readableOutside(join(homedir(), "Documents", "notes.md"), root), true);
  for (const p of [join(homedir(), ".ssh", "id_rsa"), join(homedir(), ".ssh"), join(homedir(), ".aws", "credentials"), join(homedir(), ".config", "gh", "hosts.yml"), "/etc/master.passwd", join(homedir(), "work", "server.pem"), join(homedir(), "other", ".env.local")]) assert.equal(readableOutside(p, root), false, p);
  for (const p of [homedir(), "/", join(homedir(), ".config"), join(homedir(), "Library")]) assert.equal(readableOutside(p, root), false, `${p}: a search from there sweeps up keys`);
});

test("Auto's allowlist writes into a temporary folder as into the project only when the caller vouches for its real path", () => {
  const p = places();
  const temp = (x: string) => tempPlace(x, p.root, true);
  const write = `mkdir -p ${p.scratch}/build && echo done > ${p.scratch}/build/log.txt`;
  assert.equal(judge(write, p.root, { temp }).ok, true);
  assert.equal(judge(write, p.root).ok, false, "with no temp check (below Auto), it's outside");
  assert.equal(judge(`echo x > ${p.linkOut}`, p.root, { temp }).ok, false, "a link out of the temporary folder");
  assert.equal(judge(`mkdir -p ${p.scratch}/.git/hooks`, p.root, { temp }).ok, false, "git's own folder");
  assert.equal(judge(`echo x > ${p.homeFile}`, p.root, { temp }).ok, false, "the home folder");
});

/* ------------------------------------------- ACP ------------------------------------------- */

function script(name: string, on: string) {
  const dir = mkdtempSync(join(tmpdir(), "lc-auto-agent-"));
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

const sinkOf = (cards: ApprovalRequest[], allow = false) =>
  ({
    text: () => {}, reasoning: () => {}, tool: () => {}, plan: () => {},
    approve: async (req: ApprovalRequest) => (cards.push(req), { allow }), ask: async () => null, propose: async () => ({ approve: true }),
    usage: () => {}, session: () => {}, notice: () => {}, error: () => {}, limited: () => {},
  }) as unknown as TurnSink;

/** One request from an ACP agent at a level: what came back to it, and the cards it brought. */
async function acpRequest(method: string, params: object, access: Access, cwd: string) {
  const fake = script("agent", ACP_ASKS);
  const s = acpProvider("acp.fake", { label: "Fake", cmd: [fake.file], login: "" }).open({ cwd, model: "default", effort: "medium", access, soul: "", guard: true, env: { ...process.env, FAKE_LOG: fake.log, FAKE_ASK: JSON.stringify({ method, params }) } } as OpenOptions);
  const cards: ApprovalRequest[] = [];
  await s.turn("go", sinkOf(cards), new AbortController().signal);
  s.close();
  return { reply: fake.read().find((m) => m.id === 900 && !m.method), cards };
}
const options = [{ optionId: "yes", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }];
async function acpStep(toolCall: object, access: Access, cwd: string) {
  const { reply, cards } = await acpRequest("session/request_permission", { sessionId: "s-new", options, toolCall: { toolCallId: "c1", ...toolCall } }, access, cwd);
  return { picked: reply?.result?.outcome?.optionId as string | undefined, cards };
}

test("acp: at Auto OpenCode's ask to reach its scratch folder in the temporary folder goes by itself; Manual and Edits still ask", async () => {
  const p = places();
  const reach = { kind: "other", title: `${p.opencode}/*`, locations: [{ path: p.opencode }], rawInput: { parentDir: p.opencode } };
  assert.deepEqual(await acpStep(reach, "auto", p.root), { picked: "yes", cards: [] });
  for (const access of ["ask", "edits"] as Access[]) {
    const out = await acpStep(reach, access, p.root);
    assert.equal(out.cards[0]?.risk, "high", `${access} asks as it did`);
  }
});

test("acp: at Auto an edit in the temporary folder and a read of a place that holds no secret go by themselves; Edits still asks", async () => {
  const p = places();
  const edit = { kind: "edit", title: "Edit", locations: [{ path: join(p.scratch, "out.txt") }] };
  const read = { kind: "read", title: "read", locations: [{ path: p.hosts }] };
  const cat = { kind: "execute", title: `cat ${p.hosts}`, rawInput: { command: `cat ${p.hosts}` } };
  for (const step of [edit, read, cat]) assert.deepEqual(await acpStep(step, "auto", p.root), { picked: "yes", cards: [] }, step.title);
  for (const step of [edit, read, cat]) assert.equal((await acpStep(step, "edits", p.root)).cards[0]?.risk, "high", `edits: ${step.title}`);
});

test("acp: at Auto a write to the home folder, a read of a key, git's own folder in the temporary folder and a link out of it still ask, high", async (t) => {
  scratchHome(t);
  const p = places();
  for (const step of [
    { kind: "edit", title: "Edit", locations: [{ path: p.homeFile }] },
    { kind: "read", title: "read", locations: [{ path: p.key }] },
    { kind: "execute", title: `cat ${p.key}`, rawInput: { command: `cat ${p.key}` } },
    { kind: "edit", title: "Edit", locations: [{ path: join(p.scratch, ".git", "hooks", "pre-commit") }] },
    { kind: "edit", title: "Edit", locations: [{ path: p.linkOut }] },
    { kind: "other", title: p.linkOut, locations: [{ path: p.linkOut }], rawInput: { parentDir: join(p.scratch, "home-link") } },
  ]) {
    const out = await acpStep(step, "auto", p.root);
    assert.equal(out.picked, "no", JSON.stringify(step.locations ?? step.title));
    assert.equal(out.cards[0]?.risk, "high", JSON.stringify(step.locations ?? step.title));
  }
});

test("acp: at Auto the agent's own file reads reach the temporary folder and places with no secret, and its writes the temporary folder only", async () => {
  const p = places();
  const read = (path: string, access: Access) => acpRequest("fs/read_text_file", { sessionId: "s-new", path }, access, p.root).then((r) => r.reply);
  const write = (path: string, access: Access) => acpRequest("fs/write_text_file", { sessionId: "s-new", path, content: "hi" }, access, p.root).then((r) => r.reply);
  assert.equal((await read(join(p.scratch, "out.txt"), "auto")).result?.content, "x");
  assert.ok(typeof (await read(p.hosts, "auto")).result?.content === "string");
  assert.ok((await read(p.hosts, "edits")).error, "Edits keeps reads to the project, as before");
  assert.ok((await read(p.key, "auto")).error, "a key never");
  const made = join(p.scratch, "made.txt");
  assert.ok((await write(made, "auto")).result);
  assert.equal(readFileSync(made, "utf8"), "hi");
  assert.ok((await write(join(p.scratch, "edits.txt"), "edits")).error, "Edits writes in the project only");
  assert.equal(existsSync(join(p.scratch, "edits.txt")), false);
  assert.ok((await write(p.linkOut, "auto")).error, "not through a link out");
});

/* ------------------------------------------- OpenCode's server ------------------------------------------- */

/** A small OpenCode V2 server: SSE, sessions, and the asks of one turn sent as its prompt arrives. */
async function mock(password = "pw") {
  const requests: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  const clients = new Set<ServerResponse>();
  let n = 1;
  let onPrompt: ((sid: string) => void) | undefined;
  const auth = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
  const emit = (type: string, data: Record<string, unknown>) => {
    for (const res of clients) res.write(`data: ${JSON.stringify({ id: `e${n++}`, type, data })}\n\n`);
  };
  const json = (res: ServerResponse, v: unknown) => (res.writeHead(200, { "content-type": "application/json" }), res.end(JSON.stringify(v)));
  const read = (req: IncomingMessage) =>
    new Promise<Record<string, unknown> | undefined>((ok) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        try {
          ok(raw ? JSON.parse(raw) : undefined);
        } catch {
          ok(undefined);
        }
      });
    });
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== auth) return void (res.writeHead(401), res.end());
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (req.method === "GET" && path === "/api/event") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ type: "server.connected", data: {} })}\n\n`);
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    const body = await read(req);
    requests.push({ method: req.method ?? "GET", path, ...(body ? { body } : {}) });
    if (path === "/api/info") return json(res, { version: "2.3.2" });
    if (path === "/api/session/active") return json(res, { data: {} });
    if (path === "/api/permission/request" || path === "/api/form" || path === "/api/experimental/job" || path === "/api/mcp") return json(res, { data: [] });
    if (req.method === "POST" && path === "/api/session") return json(res, { data: { id: `ses_${n++}`, permissions: [] } });
    const prompt = /^\/api\/session\/([^/]+)\/prompt$/.exec(path);
    if (prompt) {
      json(res, { data: { id: `msg_${n++}` } });
      onPrompt?.(decodeURIComponent(prompt[1]));
      return;
    }
    if (/\/inbox$/.test(path)) return json(res, { data: [] });
    res.writeHead(204);
    res.end();
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    password,
    requests,
    emit,
    prompted: (fn: (sid: string) => void) => void (onPrompt = fn),
    close: () => {
      for (const r of clients) r.destroy();
      server.closeAllConnections();
      return new Promise<void>((ok) => server.close(() => ok()));
    },
  };
}

/** One ask from OpenCode's server at a level, after the call named `tool` started: how it was answered, and the cards it brought. */
async function serverAsk(access: Access, cwd: string, ask: Record<string, unknown>, tool?: string) {
  const m = await mock();
  const d = await OpenCodeDaemon.connect(m.url, m.password);
  try {
    const s = new OpenCodeServerSession({ cwd, model: "fake/model", effort: "", access, soul: "", guard: true, env: { ...process.env, LINER_THREAD_ID: "th_one" } }, async () => d);
    const cards: ApprovalRequest[] = [];
    m.prompted((sid) => {
      queueMicrotask(async () => {
        if (tool) m.emit("session.tool.input.started", { sessionID: sid, id: "call_1", name: tool });
        m.emit("permission.asked", { id: "per_1", sessionID: sid, source: { type: "tool", messageID: "msg_1", id: "call_1" }, ...ask });
        await until(() => m.requests.some((r) => r.path.endsWith("/permission/per_1/reply")), "the ask was answered");
        m.emit("session.execution.succeeded", { sessionID: sid });
      });
    });
    await s.turn("go", sinkOf(cards), new AbortController().signal);
    s.close();
    return { reply: m.requests.find((r) => r.path.endsWith("/permission/per_1/reply"))?.body?.decision, cards };
  } finally {
    d.shutdown();
    await m.close();
  }
}

test("opencode server: at Auto its ask to reach …/T/opencode/* goes by itself, as the reported ask; Manual still asks", async () => {
  const p = places();
  const reach = { action: "external_directory", resources: [`${p.opencode}/*`], metadata: { parentDir: p.opencode } };
  // The call it reaches for, and one whose name was never heard.
  for (const tool of ["read", "bash", undefined]) assert.deepEqual(await serverAsk("auto", p.root, reach, tool), { reply: "once", cards: [] }, `auto, ${tool ?? "no call heard"}`);
  const asked = await serverAsk("ask", p.root, reach, "read");
  assert.equal(asked.reply, "reject");
  assert.equal(asked.cards[0]?.risk, "high");
});

test("opencode server: at Auto an edit in the temporary folder and a read with no secret go by themselves; Edits still asks", async () => {
  const p = places();
  const edit = { action: "edit", resources: [join(p.scratch, "out.txt")] };
  const read = { action: "read", resources: [p.hosts] };
  const reachRead = { action: "external_directory", resources: ["/etc/*"], metadata: { parentDir: "/etc" } };
  assert.deepEqual(await serverAsk("auto", p.root, edit, "edit"), { reply: "once", cards: [] });
  assert.deepEqual(await serverAsk("auto", p.root, read, "read"), { reply: "once", cards: [] });
  assert.deepEqual(await serverAsk("auto", p.root, reachRead, "read"), { reply: "once", cards: [] }, "to read there");
  assert.equal((await serverAsk("edits", p.root, edit, "edit")).cards[0]?.risk, "high");
  assert.equal((await serverAsk("edits", p.root, read, "read")).cards[0]?.risk, "high");
});

test("opencode server: at Auto a session in a worktree doesn't take the person's checkout in a temporary folder as a temporary place, and still writes in other temporary places", async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-oc-wt-")));
  const app = join(top, "app");
  const wt = join(top, "wt");
  mkdirSync(join(app, ".git", "worktrees", "wt"), { recursive: true });
  mkdirSync(join(app, "src"), { recursive: true });
  mkdirSync(wt, { recursive: true });
  writeFileSync(join(wt, ".git"), `gitdir: ${join(app, ".git", "worktrees", "wt")}\n`);
  for (const [ask, tool] of [
    [{ action: "edit", resources: [join(app, "src", "x.ts")] }, "edit"],
    [{ action: "external_directory", resources: [`${join(app, "src")}/*`], metadata: { parentDir: join(app, "src") } }, "edit"],
    [{ action: "external_directory", resources: [`${join(app, "src")}/*`], metadata: { parentDir: join(app, "src") } }, "webfetch"],
  ] as const) {
    const out = await serverAsk("auto", wt, ask, tool);
    assert.equal(out.reply, "reject", JSON.stringify(ask));
    assert.equal(out.cards[0]?.risk, "high", JSON.stringify(ask));
  }
  assert.deepEqual(await serverAsk("auto", wt, { action: "edit", resources: [join(top, "other.txt")] }, "edit"), { reply: "once", cards: [] });
});

test("opencode server: at Auto a write to the home folder, a key, a reach to edit outside and a link out of the temporary folder still ask, high", async () => {
  const p = places();
  for (const [ask, tool] of [
    [{ action: "edit", resources: [p.homeFile] }, "edit"],
    [{ action: "read", resources: [p.key] }, "read"],
    [{ action: "external_directory", resources: ["/etc/*"], metadata: { parentDir: "/etc" } }, "edit"],
    [{ action: "external_directory", resources: [join(homedir(), ".ssh", "*")], metadata: { parentDir: join(homedir(), ".ssh") } }, "read"],
    [{ action: "edit", resources: [p.linkOut] }, "edit"],
    [{ action: "edit", resources: [join(p.scratch, ".git", "hooks", "pre-commit")] }, "edit"],
  ] as const) {
    const out = await serverAsk("auto", p.root, ask, tool);
    assert.equal(out.reply, "reject", JSON.stringify(ask));
    assert.equal(out.cards[0]?.risk, "high", JSON.stringify(ask));
  }
});

/* ------------------------------------------- Codex ------------------------------------------- */

/** One request from a Codex app server at a level: the cards it brought and what Codex was told. */
async function codexRequest(access: Access, cwd: string, ask: object, before = "") {
  const fake = script("codex", `
if (m.method === "initialize") send({ id: m.id, result: {} });
else if (m.method === "thread/start") send({ id: m.id, result: { thread: { id: "root" } } });
else if (m.method === "turn/start") { send({ id: m.id, result: { turn: { id: "turn-1" } } }); ${before} send({ id: 900, ...${JSON.stringify(ask)} }); }
else if (m.id === 900) send({ method: "turn/completed", params: { threadId: "root", turn: { id: "turn-1", status: "completed" } } });
else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });`);
  const s = new CodexServerSession({ cwd, model: "default", effort: "medium", access, soul: "", guard: true, env: { ...process.env, LINER_BIN_CODEX: fake.file, FAKE_LOG: fake.log } } as OpenOptions);
  const cards: ApprovalRequest[] = [];
  await s.turn("hi", sinkOf(cards, true), new AbortController().signal);
  s.close();
  return { cards, reply: fake.read().find((m) => m.id === 900 && !m.method)?.result };
}
const patch = (path: string) => `send({ method: "item/started", params: { threadId: "root", turnId: "turn-1", item: { type: "fileChange", id: "p1", status: "inProgress", changes: [{ path: "${path}", kind: "update" }] } } });`;
const fileChange = { method: "item/fileChange/requestApproval", params: { itemId: "p1" } };

test("codex: at Auto an edit in the temporary folder is an ordinary edit, which Auto then lets go; Edits and the home folder stay high", async () => {
  const p = places();
  const temp = (await codexRequest("auto", p.root, fileChange, patch(join(p.scratch, "out.txt")))).cards[0];
  assert.equal(temp.risk, "medium");
  assert.equal(temp.rule, "Edit");
  assert.equal((await codexRequest("edits", p.root, fileChange, patch(join(p.scratch, "out.txt")))).cards[0].risk, "high");
  for (const path of [p.homeFile, p.linkOut, join(p.scratch, ".git", "hooks", "pre-commit")]) assert.equal((await codexRequest("auto", p.root, fileChange, patch(path))).cards[0].risk, "high", path);
});

test("codex: at Auto more access to write in the temporary folder and read places with no secret is granted with no card; the rest still asks", async () => {
  const p = places();
  const more = (fileSystem: object, network = false) => ({ method: "item/permissions/requestApproval", params: { itemId: "c1", permissions: { fileSystem, ...(network ? { network: { enabled: true } } : {}) } } });
  const quiet = await codexRequest("auto", p.root, more({ write: [p.scratch], read: ["/etc"] }));
  assert.deepEqual(quiet.cards, []);
  assert.deepEqual(quiet.reply, { permissions: { fileSystem: { write: [p.scratch], read: ["/etc"] } }, scope: "turn" });
  assert.equal((await codexRequest("edits", p.root, more({ write: [p.scratch] }))).cards.length, 1, "Edits asks as it did");
  for (const [fs, net] of [[{ write: [join(homedir(), "lc-auto-reach-never-made")] }, false], [{ read: [join(homedir(), ".ssh")] }, false], [{ read: [homedir()] }, false], [{ write: [p.scratch] }, true], [{ write: [join(p.scratch, "home-link")] }, false]] as const)
    assert.equal((await codexRequest("auto", p.root, more(fs, net))).cards.length, 1, JSON.stringify(fs) + (net ? " with the network" : ""));
});

/* ------------------------------------------- Claude Code, as the runtime sees its asks ------------------------------------------- */

const info = (id: ProviderInfo["id"]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: [{ id: "claude-sonnet-5-5", label: "Sonnet", description: "", efforts: ["low", "medium", "high"].map((e) => ({ id: e, label: e })) }], supports: { approvals: true, resume: true, effort: true, plan: true } });

/** A session on a fake Claude Code at a level whose turn asks each of `reqs`; what went ahead, and the cards that came. */
async function claudeAsks(access: Access, reqs: Record<string, ApprovalRequest>) {
  const saved = providers.claude;
  const ran: Record<string, boolean> = {};
  providers.claude = { id: "claude", detect: async () => info("claude"), open: () => ({ turn: async (_t, sink, signal) => { for (const [k, r] of Object.entries(reqs)) ran[k] = (await sink.approve({ key: k, ...r }, signal).catch(() => ({ allow: false }))).allow; }, update: async () => true, close() {} }) } as Provider;
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-auto-store-")));
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-auto-proj-")));
  store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: Date.now() });
  const t: Thread = { id: "t", projectId: "p", title: "New session", agent: "forge", status: "idle", access, turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() };
  store.putThread(t);
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = [info("claude")];
  try {
    let over = false;
    const sent = runtime.send("t", "go").then(() => void (over = true));
    const cards: string[] = [];
    const why: Record<string, string[]> = {};
    while (!over) {
      await tick(5);
      for (const card of store.timeline("t").filter((x): x is Extract<Item, { kind: "approval" }> => x.kind === "approval" && x.state === "asking")) {
        cards.push(card.title);
        why[card.title] = (card.why ?? []).map((w) => w.text);
        runtime.answer("t", card.id, false);
      }
    }
    await sent;
    return { ran, cards, why };
  } finally {
    providers.claude = saved;
  }
}

test("claude: at Auto a read with no secret and an edit in the temporary folder go ahead; a key, a search of the home folder and a command that writes there still ask, and the tool's own edits go ahead as they did before", async () => {
  const p = places();
  const file = (tool: string, path: string | undefined, risk: ApprovalRequest["risk"] = "low"): ApprovalRequest => ({ tool, title: `${tool} ${path ?? "nothing"}`, risk, fields: path === undefined ? [{ label: "Input", value: "{}" }] : [{ label: "File", value: path }], rule: tool });
  const run = (command: string, unjudged = false): ApprovalRequest => ({ tool: "Bash", title: `Run ${command}`, risk: "low", fields: [{ label: "Command", value: command }], rule: "x", unjudged });
  const reqs: Record<string, ApprovalRequest> = {
    readHosts: file("Read", p.hosts, "medium"),
    grepEtc: file("Grep", "/etc", "medium"),
    editTemp: file("Write", join(p.scratch, "new.txt")),
    writeTemp: run(`mkdir -p ${p.scratch}/b && echo hi > ${p.scratch}/b/a.txt`, true),
    readKey: file("Read", p.key, "medium"),
    catKey: run(`cat ${p.key}`),
    grepHome: file("Grep", homedir(), "medium"),
    editHome: file("Edit", p.homeFile),
    editLink: file("Edit", p.linkOut),
    editNothing: file("Edit", undefined),
    writeHome: run(`echo hi > ${p.homeFile}`, true),
  };
  const auto = await claudeAsks("auto", reqs);
  assert.deepEqual(auto.ran, { readHosts: true, grepEtc: true, editTemp: true, writeTemp: true, readKey: false, catKey: false, grepHome: false, editHome: true, editLink: true, editNothing: true, writeHome: false });
  // The tool's own Edit went ahead at Auto before this change wherever it pointed (Claude Code and Codex judge their own edits);
  // Auto was asked to ask less (the owner, 2026-11-29), so nothing may start asking that did not.
  assert.equal(auto.cards.length, 4, "each that didn't go ahead came to you");
  assert.deepEqual(auto.why[reqs.readKey.title], ["Auto leaves reading a .env file or a key to you"], "its card says why it asks, not that Auto doesn't read");
  // Manual and Edits ask about all of them as they did.
  for (const access of ["ask", "edits"] as Access[]) {
    const out = await claudeAsks(access, { readHosts: reqs.readHosts, writeTemp: reqs.writeTemp, readKey: reqs.readKey, editHome: reqs.editHome });
    assert.deepEqual(out.ran, { readHosts: false, writeTemp: false, readKey: false, editHome: false }, access);
  }
});

test("claude: a step Claude Code sends over at Auto that reaches a key by a pattern, a search of home or a cd there comes to you, and isn't let through as a command that only reads", async (t) => {
  const home = scratchHome(t);
  for (const d of [".ssh", "notes"]) mkdirSync(join(home, d));
  writeFileSync(join(home, ".ssh", "id_ed25519"), "x");
  const run = (command: string): ApprovalRequest => ({ tool: "Bash", title: `Run ${command}`, risk: "low", fields: [{ label: "Command", value: command }], rule: "x" });
  const commands = ["cat ~/.s*/id_*", "cat ~/{.ssh,notes}/*", "grep -rh CANARY ~", "cd ~ && cat .ssh/id_ed25519", "cd ~ && cat .s*/id_*", "cd ~ && grep -r CANARY .", "(cd ~ && grep -rh CANARY)", "bash -c 'cd ~ && cat .s*/id_*'"];
  const out = await claudeAsks("auto", Object.fromEntries(commands.map((c) => [c, run(c)])));
  assert.deepEqual(commands.filter((c) => out.ran[c]), [], "none goes by itself");
});

test("a command that runs outside the project comes to you at Auto though its words name plain files, as its tool says where it runs; one in a folder of the project or a temporary one goes as before", async (t) => {
  const home = scratchHome(t);
  mkdirSync(join(home, "notes"));
  const p = places();
  const run = (command: string, cwd: string | undefined, unjudged = false): ApprovalRequest => ({ tool: "Bash", title: `Run ${command} in ${cwd}`, risk: "low", fields: [{ label: "Command", value: command }], rule: "x", unjudged, cwd });
  const out = await claudeAsks("auto", {
    readAway: run("cat diary.txt", join(home, "notes")),
    writeAway: run("mkdir -p new", join(home, "notes"), true),
    readAsBefore: run("cat diary.txt", undefined),
    readInside: run("cat diary.txt", "."),
    readTemp: run("cat out.txt", p.scratch),
  });
  assert.deepEqual(out.ran, { readAway: false, writeAway: false, readAsBefore: true, readInside: true, readTemp: true });
  assert.equal(out.cards.length, 2, "both came to you");
});

/* ------------------------------------------- The ask itself ------------------------------------------- */

test("a high-risk session ask is a plain press, not a hold, and Enter answers it as the button does", async () => {
  const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
  const ask = src("Ask.tsx");
  assert.doesNotMatch(ask, /HoldToConfirm|Hold to/, "the dock's ask holds nothing");
  // Its answers are one list since the redesign (2026-12-22): the first is a plain yes, once, and high risk has no arrow beside it.
  assert.match(ask, /const answers: \(\(\) => void\)\[\] = \[\(\) => dock\.run\(\), /, "the first answer isn't a plain yes, once");
  assert.match(ask, /\{!high && hasWays\(it\) \? \([\s\S]*?\) : \(\s*(?:\/\/[^\n]*\n\s*)*<button type="button" className="lc-btn l-focus" data-kind="accent" \{\.\.\.press\(answers\[0\]\)\}>/, "high risk isn't one plain main button");
  assert.match(ask, /const one = !high && /, "high risk offers to allow it for the session");
  const timeline = src("Timeline.tsx");
  const card = timeline.slice(timeline.indexOf("function Approval("), timeline.indexOf("function Approval(") + 6000);
  assert.match(card, /hold=\{false\}/, "the timeline's card never holds, whatever its risk");
  assert.doesNotMatch(card, /Hold to/);
  // The add-ons' install cards keep their hold: installing code that reaches the network isn't a session's ask.
  assert.match(src("AddonsPage.tsx"), /Hold to allow/);
  const { askKey } = await import("../../ui/src/app/ask-text.ts");
  const key = { key: "Enter", mod: false, shift: false, alt: false, repeat: false, mode: "choose" as const, high: true, grants: 1, box: "", now: 10_000, typedAt: 0, shownAt: 0 };
  assert.equal(askKey(key), "run");
  assert.equal(askKey({ ...key, mod: true }), "swallow", "no grant is offered at high risk");
  assert.equal(askKey({ ...key, now: 300, shownAt: 0 }), "swallow", "a key pressed as it came still waits");
});
