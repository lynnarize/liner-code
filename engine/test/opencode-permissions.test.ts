/*
  What a model on OpenCode is offered and what its steps ask, as OpenCode 2.6.7 was seen to do it (2026-12-27): its own tools that can
  only fail in Liner Code or that never ask, the two asks of one step that goes outside the project, and a session that would run on
  another's rules. The server is the small fake in opencode-v2-mock.ts, and a fake `opencode` binary where its own process matters.
  Run with `node --test engine/test/opencode-permissions.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Access, Endpoint } from "../../contracts/src/index.ts";
import { opencodeRules } from "../src/providers/acp.ts";
import { endpointProvider } from "../src/providers/endpoint.ts";
import { daemonConfigContent, mcpServerName, OpenCodeDaemon, OpenCodeServerSession, opencodeSessionRules } from "../src/providers/opencode-server.ts";
import { ResumeFailed, type ApprovalRequest, type OpenOptions, type Provider, type TurnSink } from "../src/providers/types.ts";
import { baseOpts, mockOpenCode, recorder, settled, until, type Json, type MockReq } from "./opencode-v2-mock.ts";

const win = process.platform === "win32";

/** A project with a folder beside it, both in a temporary folder. */
function places() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "lc-oc-perm-")));
  const proj = join(base, "proj");
  const beside = join(base, "beside");
  for (const d of [proj, beside]) mkdirSync(d);
  writeFileSync(join(beside, "note.txt"), "a note");
  writeFileSync(join(beside, ".env"), "KEY=1");
  return { proj, beside, note: join(beside, "note.txt"), env: join(beside, ".env") };
}

/** One call of the model's and the asks it brings, each `{ call, ...ask }` waiting for its answer; a refused one ends them. */
async function run(access: Access, cwd: string, calls: Record<string, { name: string; input: Json }>, list: (Json & { call: string })[], answer: (card: ApprovalRequest) => boolean = () => true, extra: Partial<OpenOptions> = {}) {
  const mock = await mockOpenCode();
  const d = await OpenCodeDaemon.connect(mock.url, mock.password);
  const s = new OpenCodeServerSession(baseOpts(cwd, { access, ...extra }), async () => d);
  s.reconcileMs = 0;
  const rec = recorder();
  const cards: ApprovalRequest[] = [];
  const sink = { ...rec.sink, approve: async (req: ApprovalRequest) => (cards.push(req), { allow: answer(req), reason: "Not that." }) } as TurnSink;
  const replies: { decision: string; message?: string }[] = [];
  mock.hooks.prompt = (sid, _body, res) => {
    mock.json(res, 200, { data: { id: "msg_1" } });
    void (async () => {
      mock.emit("session.execution.started", { sessionID: sid });
      for (const [id, c] of Object.entries(calls)) {
        mock.emit("session.tool.input.started", { sessionID: sid, id, name: c.name });
        mock.emit("session.tool.called", { sessionID: sid, id, input: c.input });
      }
      for (const [i, { call, ...ask }] of list.entries()) {
        mock.emit("permission.asked", { id: `per_${i}`, sessionID: sid, source: { type: "tool", messageID: "msg_1", id: call }, ...ask });
        const replied = () => mock.requests.find((r) => r.path.endsWith(`/permission/per_${i}/reply`));
        await until(() => Boolean(replied()), `ask ${i} was answered`);
        replies.push(replied()!.body as { decision: string; message?: string });
        if (replies.at(-1)!.decision === "reject") break;
      }
      mock.emit("session.execution.succeeded", { sessionID: sid });
    })();
    return true;
  };
  try {
    assert.equal(await settled(s.turn("go", sink, new AbortController().signal)), "ok");
    return { replies, decisions: replies.map((r) => r.decision), cards, notices: rec.notices, requests: mock.requests };
  } finally {
    s.close();
    d.shutdown();
    await mock.close();
  }
}
const reach = (call: string, dir: string) => ({ call, action: "external_directory", resources: [`${dir}/*`], metadata: { parentDir: dir } });
const field = (card: ApprovalRequest | undefined, label: string) => card?.fields.find((f) => f.label === label)?.value;

/* --------------------------------- What it is offered --------------------------------- */

test("OpenCode's server is started without its own browser, which works in its desktop app alone, and with your own plugins as they were", () => {
  assert.deepEqual(JSON.parse(daemonConfigContent({})).plugins, ["-opencode.browser"]);
  const yours = JSON.stringify({ plugins: ["./mine", { package: "theirs" }] });
  assert.deepEqual(JSON.parse(daemonConfigContent({ OPENCODE_CONFIG_CONTENT: yours })).plugins, ["./mine", { package: "theirs" }, "-opencode.browser"]);
  // By its own name, never by a rule: an MCP server of yours called "browser" keeps its tools, whatever they are called.
  const rules = opencodeSessionRules(baseOpts("/p", { access: "full" }), undefined, {});
  for (const mine of ["browser_navigate", "browser-use_click", "browser_tabs_list"]) assert.ok(!rules.some((r) => r.effect === "deny" && !["*", "liner_*"].includes(r.action) && new RegExp(`^${r.action.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`).test(mine)), mine);
});

test("OpenCode's classifier, which sends what it is given to OpenCode's own service and never asks, is off its list at every level and over ACP too", () => {
  for (const access of ["read", "ask", "edits", "auto", "review", "full"] as Access[]) for (const name of ["classify", "opencode?list_mcp_events"]) assert.deepEqual(opencodeSessionRules(baseOpts("/p", { access }), undefined, {}).findLast((r) => r.action === name), { action: name, resource: "*", effect: "deny" }, `${name} at ${access}`);
  assert.equal(JSON.parse(daemonConfigContent({})).permission.classify, "deny");
  assert.equal(opencodeRules({}).classify, "deny");
});

test("What OpenCode may never do by itself is one list, the same on its server as over ACP", () => {
  const never = (rules: Json) => Object.entries(rules).filter(([, effect]) => effect === "deny").map(([name]) => name).filter((name) => !/^(?:execute|task|subagent)\*$/.test(name)).sort();
  assert.deepEqual(never(JSON.parse(daemonConfigContent({})).permission as Json), never(opencodeRules({})));
});

test("OpenCode's server never takes a path for one on another computer, whatever flags of its own you have on", { skip: win }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-oc-flags-"));
  const bin = join(dir, "opencode");
  const seen = join(dir, "seen.json");
  writeFileSync(
    bin,
    `#!${process.execPath}
const s = require("node:http").createServer((req, res) => {
  if (req.url.startsWith("/api/info")) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ version: "2.6.7" })); }
  res.writeHead(200, { "content-type": "text/event-stream" }); res.write(": hi\\n\\n");
});
require("node:fs").writeFileSync(${JSON.stringify(seen)}, JSON.stringify(process.env.OPENCODE_FLAGS ?? null));
s.listen(0, "127.0.0.1", () => console.log("http://127.0.0.1:" + s.address().port));
`,
  );
  chmodSync(bin, 0o755);
  for (const [had, flags] of [[undefined, "-machines"], ["todo,machines", "todo,machines,-machines"]] as const) {
    const { OPENCODE_FLAGS: _mine, ...env } = process.env;
    const d = await OpenCodeDaemon.spawn(bin, { ...env, ...(had ? { OPENCODE_FLAGS: had } : {}) });
    await d.shutdown();
    // The last word on a flag is the one OpenCode takes.
    assert.equal(JSON.parse(readFileSync(seen, "utf8")), flags);
  }
});

test("A session is told Liner Code's tools by names it has, a team's only in a team", async () => {
  const p = places();
  const told = async (extra: Partial<OpenOptions>) => {
    const r = await run("full", p.proj, {}, [], undefined, { mcp: { command: "true", args: [], env: {} }, env: { ...process.env, LINER_THREAD_ID: "th_1" }, ...extra });
    return String(r.requests.find((x) => x.path.endsWith("/instructions/entries/liner"))?.body?.value);
  };
  const alone = await told({});
  assert.match(alone, /liner_[0-9a-f]{8}_browser_open/);
  assert.doesNotMatch(alone, /swarm_/);
  assert.match(await told({ swarm: true }), /liner_[0-9a-f]{8}_swarm_post/);
});

/* --------------------------------- One card for one step --------------------------------- */

test("A read, an edit, a search or a command outside the project is one card that says the step, not one for the folder and one for the step", async () => {
  const p = places();
  const cases: [string, Json, Json, string, string][] = [
    ["read", { path: p.note }, { action: "read", resources: [p.note] }, "Read ", p.note],
    ["write", { path: p.note, content: "x" }, { action: "edit", resources: [p.note] }, "Edit ", p.note],
    ["grep", { pattern: "words", path: p.beside }, { action: "grep", resources: ["words"], metadata: { root: ".", path: p.beside } }, "Search words", p.beside],
    ["shell", { command: `cat ${p.note}` }, { action: "shell", resources: [`cat ${p.note}`] }, "Run cat ", p.note],
    ["shell", { command: "ls", workdir: p.beside }, { action: "shell", resources: ["ls"] }, "Run ls", `${p.beside}/*`],
    // One that does more than read says no place of its own, so the folder it was asked for is on the card.
    ["shell", { command: `node build.js ${p.beside}` }, { action: "shell", resources: [`node build.js ${p.beside}`] }, "Run node build.js", `${p.beside}/*`],
  ];
  for (const level of ["ask", "edits", "review"] as const)
    for (const [name, input, ask, title, file] of cases) {
      const what = `${title}at ${level}`;
      const out = await run(level, p.proj, { c1: { name, input } }, [reach("c1", p.beside), { call: "c1", ...ask }]);
      assert.deepEqual(out.decisions, ["once", "once"], what);
      assert.equal(out.cards.length, 1, `${what}: one card`);
      const [card] = out.cards;
      assert.ok(card.title.startsWith(title), `${what}: ${card.title}`);
      assert.deepEqual([card.risk, card.rule, field(card, "File")], ["high", undefined, file], what);
      if (name === "shell") assert.equal(field(card, "Command"), input.command, what);
      assert.deepEqual([...new Set(card.why?.map((w) => w.kind))], ["outside"], what);
    }
});

test("A no to a step outside the project is asked once, ends that step alone and reaches the model with its reason", async () => {
  const p = places();
  const out = await run("ask", p.proj, { c1: { name: "read", input: { path: p.note } } }, [reach("c1", p.beside), { call: "c1", action: "read", resources: [p.note] }], () => false);
  assert.deepEqual(out.replies, [{ decision: "reject", message: "Not that." }]);
  assert.equal(out.cards.length, 1);
});

test("A yes to a step outside the project answers that step alone: another call, another file, or a reason the card didn't give asks again", async () => {
  const p = places();
  const read = { name: "read", input: { path: p.note } };
  const step = { action: "read", resources: [p.note] };
  // The same read by another call, and again by the first after its own ask was answered.
  const other = await run("ask", p.proj, { c1: read, c2: read }, [reach("c1", p.beside), { call: "c2", ...step }, { call: "c1", ...step }, { call: "c1", ...step }]);
  assert.equal(other.cards.length, 3);
  // Another file than the card named, and one that is a secret.
  for (const file of [join(p.beside, "other.txt"), p.env]) {
    const out = await run("ask", p.proj, { c1: read }, [reach("c1", p.beside), { call: "c1", action: "read", resources: [file] }], (card) => field(card, "File") === p.note);
    assert.deepEqual(out.decisions, ["once", "reject"], file);
    assert.equal(field(out.cards[1], "File"), file);
  }
  // A read the card said is answered as a read, never as an edit of the same file.
  const edit = await run("ask", p.proj, { c1: read }, [reach("c1", p.beside), { call: "c1", action: "edit", resources: [p.note] }], (card) => card.tool === "read");
  assert.deepEqual(edit.decisions, ["once", "reject"]);
});

test("A secret outside the project is on the one card, with both reasons", async () => {
  const p = places();
  const out = await run("ask", p.proj, { c1: { name: "read", input: { path: p.env } } }, [reach("c1", p.beside), { call: "c1", action: "read", resources: [p.env] }]);
  assert.equal(out.cards.length, 1);
  assert.deepEqual(out.cards[0].why?.map((w) => w.kind), ["outside", "level"]);
});

test("An ask to go outside for a step Liner Code can't tell still says the folder, and the step then asks for itself", async () => {
  const p = places();
  const out = await run("ask", p.proj, { c1: { name: "patch", input: { patchText: "*** Begin Patch" } } }, [reach("c1", p.beside), { call: "c1", action: "edit", resources: [p.note] }]);
  assert.equal(out.cards.length, 2);
  assert.match(out.cards[0].title, /^Reach /);
  assert.match(out.cards[1].title, /^Edit /);
});

/* --------------------------------- Words and needless asks --------------------------------- */

test("At Read only a tool of OpenCode's that isn't let through is named as a tool, with what it was for", async () => {
  const p = places();
  const out = await run("read", p.proj, { c1: { name: "generate_image", input: { prompt: "a cat" } } }, [{ call: "c1", action: "generate_image", resources: ["opencode/muse-image-2.0"] }]);
  assert.equal(out.replies[0].message, "This session is Read only: Liner Code refused your request to use generate_image (opencode/muse-image-2.0).");
  assert.deepEqual(out.notices, ["This session only reads, so OpenCode wasn't let use generate_image (opencode/muse-image-2.0)."]);
});

test("OpenCode's list of what MCP servers hold goes by itself for Liner Code's own server, and one of yours beside it still asks", async () => {
  const p = places();
  const mine = { mcp: { command: "true", args: [], env: {} }, env: { ...process.env, LINER_THREAD_ID: "th_2" } };
  const name = mcpServerName(mine);
  const list = (...resources: string[]) => [{ call: "c1", action: "opencode_list_mcp_resources", resources }];
  for (const level of ["read", "ask", "auto"] as const) {
    const out = await run(level, p.proj, {}, list(name), () => false, mine);
    assert.deepEqual([out.decisions, out.cards.length], [["once"], 0], level);
  }
  assert.equal((await run("ask", p.proj, {}, list(name, "theirs"), () => false, mine)).cards.length, 1);
  assert.deepEqual((await run("read", p.proj, {}, list(name, "theirs"), () => false, mine)).decisions, ["reject"]);
});

test("An endpoint's model that your own OpenCode settings leave out is said so, with what to add to them", async () => {
  const e: Endpoint = { id: "api-fw", label: "Fireworks", url: "https://api.fireworks.ai/inference", protocol: "anthropic", models: ["m-1"] };
  const errors: string[] = [];
  const sink = { ...recorder().sink, error: (m: string) => void errors.push(m) } as TurnSink;
  const says = (message: string) => endpointProvider({ id: "opencode", open: () => ({ turn: async (_t: string, s: TurnSink) => s.error(message), close: () => {} }) } as unknown as Provider, e, () => "k").open(baseOpts("/p", { model: "m-1" })).turn("go", sink, new AbortController().signal);
  await says("Model unavailable: liner_api_fw/m-1");
  await says("Model unavailable: someone/else");
  assert.deepEqual(errors, ["OpenCode can't use Fireworks here. If your own OpenCode settings list the providers it may use (enabled_providers), add liner_api_fw to them.", "Model unavailable: someone/else"]);
});

/* --------------------------------- A session on another's rules --------------------------------- */

/** A session opened on the fake server with `answer` first at each request, and how its first turn ended. */
async function opened(extra: Partial<OpenOptions>, answer: (r: MockReq) => [status: number, body?: Json] | undefined) {
  const p = places();
  const mock = await mockOpenCode();
  mock.hooks.any = (r, res) => {
    const a = answer(r);
    if (a) mock.json(res, ...a);
    return Boolean(a);
  };
  const d = await OpenCodeDaemon.connect(mock.url, mock.password);
  const s = new OpenCodeServerSession(baseOpts(p.proj, extra), async () => d);
  s.reconcileMs = 0;
  const turn = () => s.turn("go", recorder().sink, new AbortController().signal).then(() => undefined, (e: Error) => e);
  try {
    const first = await turn();
    const prompts = mock.prompts().length;
    const second = await turn();
    return { first, prompts, second, after: mock.prompts().length, requests: mock.requests };
  } finally {
    s.close();
    d.shutdown();
    await mock.close();
  }
}

test("A side chat whose fork wouldn't take its own rules runs nothing on the lead's, and starts from the conversation instead", async () => {
  const out = await opened({ access: "read", side: true, resume: "ses_lead", fork: true }, (r) => (r.path === "/api/session/ses_lead/fork" ? [200, { data: { id: "ses_fork" } }] : r.method === "PATCH" ? [500, {}] : undefined));
  assert.ok(out.first instanceof ResumeFailed, String(out.first));
  assert.equal(out.prompts, 0, "nothing was sent to it");
  assert.ok(out.requests.some((r) => r.method === "DELETE" && r.path === "/api/session/ses_fork"), "the fork is gone");
  assert.deepEqual([out.second, out.after], [undefined, 1]);
});

test("A session whose id OpenCode can't read starts from the conversation, rather than failing at every message after", async () => {
  const out = await opened({ resume: "7c9b3c1e-0d1e-4c5a-9f55-0c0a3f0f1b22" }, (r) => (r.method === "GET" && r.path.startsWith("/api/session/7c9b") ? [400, { message: "Invalid session ID" }] : undefined));
  assert.ok(out.first instanceof ResumeFailed, String(out.first));
  assert.deepEqual([out.second, out.after], [undefined, 1]);
});
