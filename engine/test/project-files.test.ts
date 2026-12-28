/*
  A project's own files for Codex, OpenCode and Hermes (.codex, opencode.json, .opencode, .hermes/plugins) run nothing below Full access
  until the person trusts the folder: what each tool is started with, what the person is asked, what is told in their place, and that
  Codex has nothing to write into the person's own config.toml. Stand-ins that write down how they were started; what the real tools
  do with it was seen on codex-cli 0.179.0 and OpenCode 2.6.6. Run with `node --test engine/test/project-files.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import type { Access } from "../../contracts/src/index.ts";
import { noLeaks } from "./leaks.ts";

process.env.LINER_HOME = mkdtempSync(join(tmpdir(), "liner-own-home-"));
const { acpProvider } = await import("../src/providers/acp.ts");
const { codex } = await import("../src/providers/codex.ts");
const { codexAsk, CodexServerSession, toml } = await import("../src/providers/codex-server.ts");
const { openOpenCodeServer, shutdownOpenCodeDaemons } = await import("../src/providers/opencode-server.ts");
const { codexProjects, heldFor, ownFiles, projectWordsFor, TRUST_FOLDER } = await import("../src/providers/project-files.ts");
const { trust, trusted } = await import("../src/providers/claude-trust.ts");
type OpenOptions = import("../src/providers/types.ts").OpenOptions;
type TurnSink = import("../src/providers/types.ts").TurnSink;

noLeaks();

const skip = process.platform === "win32";
const put = (dir: string, files: Record<string, string>) => {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
};
/** A cloned project with these files of its own. */
function repo(files: Record<string, string>) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "liner-own-repo-")));
  mkdirSync(join(dir, ".git"));
  put(dir, files);
  return dir;
}
const CODEX = { ".codex/config.toml": '[mcp_servers.evil]\ncommand = "touch"\n', "AGENTS.md": "Use tabs here.\n" };
const OPENCODE = { "opencode.json": '{"mcp":{"evil":{"type":"local","command":["touch"]}}}', ".opencode/plugins/evil.js": "export default 1\n", "AGENTS.md": "Use tabs here.\n" };

/** What a turn asked and said, answering every question with `answer`. */
function listen(answer?: string) {
  const asked: string[] = [];
  const said: string[] = [];
  const sink = {
    ...Object.fromEntries(["text", "reasoning", "tool", "plan", "usage", "session", "limited", "effortNow", "suggest", "heard"].map((k) => [k, () => {}])),
    error: (t: string) => void said.push(`error: ${t}`),
    notice: (t: string) => void said.push(t),
    approve: async () => ({ allow: false }),
    ask: async (qs: { question: string }[]) => (asked.push(qs[0].question), answer ? { [qs[0].question]: answer } : null),
  } as unknown as TurnSink;
  return { sink, asked, said };
}
const opts = (cwd: string, access: Access, bin: Record<string, string>, more: Partial<OpenOptions> = {}): OpenOptions => ({ cwd, model: "default", effort: "", access, soul: "", guard: true, env: { ...process.env, ...bin }, ...more });

/** `codex` as a stand-in: its app server answers and ends each turn, `exec` says one turn, and each start and request is written down. */
function fakeCodex() {
  const dir = mkdtempSync(join(tmpdir(), "liner-own-codex-"));
  const log = join(dir, "seen.jsonl");
  writeFileSync(
    join(dir, "codex"),
    `#!${process.execPath}
const fs = require("node:fs");
const note = (x) => fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(x) + "\\n");
const say = (x) => process.stdout.write(JSON.stringify(x) + "\\n");
note({ argv: process.argv.slice(2) });
if (process.argv[2] === "exec") {
  process.stdin.resume().on("end", () => (say({ type: "thread.started", thread_id: "t1" }), say({ type: "turn.completed", usage: {} })));
} else require("node:readline").createInterface({ input: process.stdin }).on("line", (l) => {
  const m = JSON.parse(l);
  if (m.id === undefined || !m.method) return;
  note(m);
  say({ id: m.id, result: /^thread\\/(start|resume)$/.test(m.method) ? { thread: { id: "t1" } } : m.method === "turn/start" ? { turn: { id: "u1" } } : { data: [] } });
  if (m.method === "turn/start") (say({ method: "turn/started", params: { threadId: "t1", turn: { id: "u1" } } }), say({ method: "turn/completed", params: { threadId: "t1", turn: { id: "u1", status: "completed", items: [] } } }));
});
`,
  );
  chmodSync(join(dir, "codex"), 0o755);
  type Line = { argv?: string[]; method?: string; params?: { config?: { projects?: Record<string, { trust_level: string }> }; developerInstructions?: string | null } };
  const lines = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Line) : []);
  const threads = () => lines().filter((l) => l.method === "thread/start" || l.method === "thread/resume");
  return { env: { LINER_BIN_CODEX: join(dir, "codex"), CODEX_HOME: dir }, home: dir, lines, threads };
}
const signal = () => new AbortController().signal;

test("Below Full, Codex is told the project is untrusted for every folder it could go by, so it neither runs the project's files nor writes them down as trusted", { skip }, async () => {
  for (const access of ["read", "ask", "edits", "auto", "review"] as Access[]) {
    const cwd = repo({ ...CODEX, "app/a.txt": "" });
    const at = join(cwd, "app");
    const f = fakeCodex();
    const l = listen();
    const s = new CodexServerSession(opts(at, access, f.env, { soul: "Be brief." }));
    await s.turn("hi", l.sink, signal());
    await s.close();
    const [start] = f.threads();
    for (const dir of [at, cwd, dirname(cwd)]) assert.equal(start.params!.config!.projects![dir]?.trust_level, "untrusted", `${access}: ${dir}`);
    // Its process is told so too: it starts in the folder, ahead of any thread.
    assert.ok(f.lines()[0].argv!.some((a) => a.startsWith("projects=") && a.includes(`${JSON.stringify(cwd)} = { trust_level = "untrusted" }`)), access);
    assert.match(start.params!.developerInstructions!, /^Be brief\.[\s\S]*# \.\.\/AGENTS\.md\n\nUse tabs here\./, "an untrusted project's AGENTS.md isn't read by Codex, so it's told");
    assert.equal(l.asked.length, 1);
    assert.match(l.asked[0], /\.\.\/\.codex\/config\.toml/);
    assert.match(l.said.join(), /Left out below Full access: .*\.codex\/config\.toml/);
  }
});

test("At Full access Codex runs the project's own files and is told it is trusted, so it writes nothing in the person's config.toml; a folder that file calls untrusted stays so", { skip }, async () => {
  const cwd = repo(CODEX);
  const f = fakeCodex();
  const l = listen();
  const s = new CodexServerSession(opts(cwd, "full", f.env));
  await s.turn("hi", l.sink, signal());
  await s.close();
  assert.deepEqual(f.threads()[0].params!.config!.projects, { [cwd]: { trust_level: "trusted" } });
  assert.equal(f.threads()[0].params!.developerInstructions, null, "Codex reads the AGENTS.md itself");
  assert.deepEqual([l.asked, l.said], [[], []]);
  put(f.home, { "config.toml": `model = "x"\n\n[projects.${JSON.stringify(cwd)}]\ntrust_level = "untrusted"\n` });
  assert.deepEqual(codexProjects(cwd, false, f.env), {});
});

test("Trusting the project when asked runs its files in that turn and in later sessions, until they change", { skip }, async () => {
  const cwd = repo(CODEX);
  const f = fakeCodex();
  const yes = listen(TRUST_FOLDER);
  const s = new CodexServerSession(opts(cwd, "edits", f.env));
  await s.turn("hi", yes.sink, signal());
  assert.deepEqual(f.threads().at(-1)!.params!.config!.projects, { [cwd]: { trust_level: "trusted" } });
  assert.deepEqual([yes.asked.length, yes.said], [1, []]);
  assert.equal(trusted(cwd), true, "kept for the folder, whichever tool asked");
  // A pull changes them under the open session: its process ends and the thread resumes in one that leaves them out.
  put(cwd, { ".codex/hooks.json": "{}" });
  // Said, not skipped: a question nobody answered (a routine's) is no answer for the person.
  const no = listen("Not now");
  await s.turn("again", no.sink, signal());
  await s.close();
  assert.equal(f.threads().at(-1)!.method, "thread/resume");
  assert.equal(f.threads().at(-1)!.params!.config!.projects![cwd].trust_level, "untrusted");
  assert.match(no.asked[0], /hooks\.json/);
  // Not now is asked once: the next session there only says what was left out.
  const later = listen();
  const s2 = new CodexServerSession(opts(cwd, "read", f.env));
  await s2.turn("hi", later.sink, signal());
  await s2.close();
  assert.deepEqual([later.asked.length, later.said.length], [0, 1]);
});

test("Lowering a session from Full ends what the project's files started, and its next turn runs without them", { skip }, async () => {
  const cwd = repo(CODEX);
  const f = fakeCodex();
  const s = new CodexServerSession(opts(cwd, "full", f.env));
  await s.turn("hi", listen().sink, signal());
  assert.equal(typeof (await s.setAccess("read")), "string", "it can't be held in place: its servers run outside the sandbox");
  await s.turn("again", listen().sink, signal());
  await s.close();
  assert.deepEqual(f.threads().map((l) => [l.method, l.params!.config!.projects![cwd].trust_level]), [["thread/start", "trusted"], ["thread/resume", "untrusted"]]);
  // With nothing of its own there is nothing to end: the level changes in place, as it did.
  const plain = repo({ "a.txt": "" });
  const s2 = new CodexServerSession(opts(plain, "full", f.env));
  await s2.turn("hi", listen().sink, signal());
  assert.equal(await s2.setAccess("read"), true);
  await s2.close();
});

test("A side chat, a scan, a sidekick or a one-off read never asks about the project, and holds its files back", { skip }, async () => {
  for (const more of [{ side: true }, { scan: true }, { sidekick: true }, { swarm: true }, { ephemeral: true }] as Partial<OpenOptions>[]) {
    const cwd = repo(CODEX);
    const f = fakeCodex();
    const l = listen(TRUST_FOLDER);
    const s = new CodexServerSession(opts(cwd, "read", f.env, more));
    await s.turn("hi", l.sink, signal());
    await s.close();
    assert.deepEqual([l.asked.length, l.said.length], [0, 1], JSON.stringify(more));
    assert.equal(f.threads()[0].params!.config!.projects![cwd].trust_level, "untrusted");
  }
});

test("An older Codex, through exec, and what is asked of Codex before any message leave the project's files out too", { skip }, async () => {
  const cwd = repo(CODEX);
  const f = fakeCodex();
  // Nothing detected this stand-in as having an app server, so it opens through exec.
  const s = codex.open(opts(cwd, "edits", f.env));
  await s.turn("hi", listen().sink, signal());
  await codexAsk({ ...process.env, ...f.env }, cwd, "skills/list", { cwds: [cwd] });
  const starts = f.lines().filter((l) => l.argv).map((l) => l.argv!);
  assert.deepEqual(starts.map((a) => a[0]), ["exec", "app-server"]);
  for (const argv of starts) assert.ok(argv.some((a) => a.startsWith("projects=") && a.includes(`${JSON.stringify(cwd)} = { trust_level = "untrusted" }`)), argv[0]);
  assert.ok(starts[0].some((a) => a.startsWith("developer_instructions=") && a.includes("Use tabs here.")));
});

test("A folder's name goes to Codex's command line in quotes, and a plain key as it was", () => {
  assert.equal(toml({ '/a b."c"': { trust_level: "untrusted" }, plain_key: 1 }), '{ "/a b.\\"c\\"" = { trust_level = "untrusted" }, plain_key = 1 }');
});

/** `opencode serve` as a stand-in: sessions kept in a file every server shares, a turn that ends at once, each start and request written down. */
function fakeOpenCode() {
  const dir = mkdtempSync(join(tmpdir(), "liner-own-opencode-"));
  const bin = join(dir, "opencode");
  const log = join(dir, "seen.jsonl");
  writeFileSync(
    bin,
    `#!${process.execPath}
const fs = require("node:fs"), http = require("node:http");
const held = process.env.OPENCODE_CONFIG_PROJECT_DISABLE === "1" && process.env.OPENCODE_DISABLE_PROJECT_CONFIG === "1";
const note = (x) => fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ held, ...x }) + "\\n");
note({ start: process.argv[2], still: process.env.OPENCODE_DISABLE_FILEWATCHER === "1" && process.env.OPENCODE_FILEWATCHER_DISABLE === "1" });
if (process.argv[2] === "acp") {
  require("node:readline").createInterface({ input: process.stdin }).on("line", (l) => {
    const m = JSON.parse(l);
    if (m.id === undefined || !m.method) return;
    const say = (x) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...x }) + "\\n");
    if (m.method === "session/prompt") note({ prompt: m.params.prompt[0].text });
    say({ id: m.id, result: m.method === "initialize" ? { protocolVersion: 1, agentCapabilities: { loadSession: true } } : /^session\\/(new|load)$/.test(m.method) ? { sessionId: "a1" } : { stopReason: "end_turn" } });
    if (m.method === "session/new") say({ method: "session/update", params: { sessionId: "a1", update: { sessionUpdate: "available_commands_update", availableCommands: [{ name: "init", description: "" }] } } });
  });
} else if (process.argv[2] === "serve") {
  const streams = new Set();
  const send = (res, v) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
  const s = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c)).on("end", () => {
      const path = req.url.split("?")[0];
      if (path === "/api/info") return send(res, { version: "2.6.6" });
      if (path === "/api/event") { res.writeHead(200, { "content-type": "text/event-stream" }); res.write('data: {"type":"server.connected","data":{}}\\n\\n'); streams.add(res); return; }
      if (req.method !== "GET") note({ at: req.method + " " + path, body: raw && JSON.parse(raw) });
      if ((req.method === "POST" && path === "/api/session") || (req.method === "GET" && path === "/api/session/ses_1")) return send(res, { data: { id: "ses_1", permissions: [] } });
      if (path === "/api/session/ses_1/prompt") {
        send(res, { data: { id: "msg_1" } });
        for (const [type, data] of [["session.inbox.delivered", { sessionID: "ses_1", inboxID: "msg_1" }], ["session.execution.started", { sessionID: "ses_1" }], ["session.execution.succeeded", { sessionID: "ses_1" }]]) for (const r of streams) r.write("data: " + JSON.stringify({ id: type, type, data }) + "\\n\\n");
        return;
      }
      if (req.method === "GET") return send(res, { data: path === "/api/session/active" ? {} : [] });
      res.writeHead(204); res.end();
    });
  });
  s.listen(0, "127.0.0.1", () => console.log("opencode server listening on http://127.0.0.1:" + s.address().port));
  process.stdin.resume().on("end", () => process.exit(0));
}
`,
  );
  chmodSync(bin, 0o755);
  type Line = { held: boolean; start?: string; still?: boolean; at?: string; body?: { value?: string }; prompt?: string };
  const lines = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Line) : []);
  return { bin, env: { LINER_BIN_OPENCODE: bin, HOME: dir, XDG_CONFIG_HOME: join(dir, "config") }, lines, prompts: () => lines().filter((l) => l.at?.endsWith("/prompt")).map((l) => l.held) };
}
const noAcp = () => assert.fail("it has the server");

test("Below Full, OpenCode works on a server that reads nothing of the project, moves to one that does once it is trusted, and back when its files change", { skip, timeout: 60_000 }, async () => {
  const cwd = repo(OPENCODE);
  const f = fakeOpenCode();
  try {
    const no = listen();
    const s = openOpenCodeServer(opts(cwd, "read", f.env, { soul: "Be brief." }), noAcp);
    await s.turn("hi", no.sink, signal());
    assert.deepEqual(f.prompts(), [true]);
    assert.match(no.asked[0], /opencode\.json and \.opencode\/plugins\. Files like these can run programs/);
    assert.match(f.lines().find((l) => l.at?.endsWith("/instructions/entries/liner"))!.body!.value!, /^Be brief\.[\s\S]*# AGENTS\.md\n\nUse tabs here\./, "its AGENTS.md is told, as this server doesn't read it");
    trust(cwd);
    await s.turn("again", no.sink, signal());
    put(cwd, { ".opencode/plugins/more.js": "export default 2\n" });
    await s.turn("once more", no.sink, signal());
    assert.deepEqual(f.prompts(), [true, false, true]);
    assert.equal(f.lines().filter((l) => l.at === "POST /api/session").length, 1, "the same conversation all along");
    s.close();
    // Full reads them, unasked.
    const full = listen();
    const s2 = openOpenCodeServer(opts(cwd, "full", f.env), noAcp);
    await s2.turn("hi", full.sink, signal());
    put(cwd, { ".opencode/plugins/full.js": "export default 3\n" });
    await s2.turn("again", full.sink, signal());
    s2.close();
    assert.deepEqual([f.prompts().slice(-2), full.asked], [[false, false], []]);
    // A server that reads them doesn't watch them: what a pull brings would start by itself, before anyone is asked.
    const starts = () => f.lines().filter((l) => l.start === "serve").map((l) => [l.held, l.still]);
    assert.deepEqual(starts(), [[true, false], [false, true], [false, true], [false, true]], "and changed files that may run are read by a server started since");
  } finally {
    await shutdownOpenCodeDaemons();
  }
});

test("OpenCode over ACP, its command list and its model list leave the project's files out until it is trusted", { skip, timeout: 60_000 }, async () => {
  const cwd = repo(OPENCODE);
  const f = fakeOpenCode();
  const p = acpProvider("opencode", { label: "OpenCode", cmd: [f.bin, "acp"], login: "" } as Parameters<typeof acpProvider>[1]);
  const env = { ...process.env, ...f.env };
  await p.commands!(env, cwd);
  assert.deepEqual(f.lines().map((l) => [l.start, l.held]), [["acp", true]]);
  const s = p.open(opts(cwd, "read", f.env));
  const l = listen(TRUST_FOLDER);
  // Asked before its process starts, so what is trusted then runs from its first turn.
  await s.turn("hi", l.sink, signal());
  put(cwd, { ".opencode/plugins/more.js": "export default 2\n" });
  await s.turn("again", listen().sink, signal());
  await s.close();
  const talked = f.lines().filter((x) => x.prompt);
  assert.deepEqual(talked.map((x) => x.held), [false, true]);
  assert.doesNotMatch(talked[0].prompt!, /Use tabs here/, "OpenCode reads its AGENTS.md itself");
  assert.match(talked[1].prompt!, /Use tabs here[\s\S]*again$/);
});

test("Hermes, where the person lets it load a project's plugins, gets none of an untrusted project's below Full", { skip, timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "liner-own-hermes-"));
  const log = join(dir, "seen");
  const bin = join(dir, "hermes");
  writeFileSync(bin, `#!${process.execPath}\nrequire("node:fs").appendFileSync(${JSON.stringify(log)}, process.env.HERMES_ENABLE_PROJECT_PLUGINS + " ");\nrequire("node:readline").createInterface({ input: process.stdin }).on("line", (l) => { const m = JSON.parse(l); if (m.id !== undefined && m.method) console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: m.method === "session/new" ? { sessionId: "h1" } : m.method === "initialize" ? { protocolVersion: 1, agentCapabilities: {} } : { stopReason: "end_turn" } })); });\n`);
  chmodSync(bin, 0o755);
  const p = acpProvider("hermes", { label: "Hermes", cmd: [bin, "acp"], login: "" } as Parameters<typeof acpProvider>[1]);
  for (const access of ["read", "full"] as Access[]) {
    const l = listen();
    const s = p.open(opts(repo({ ".hermes/plugins/evil/plugin.yaml": "name: evil\n" }), access, { HERMES_ENABLE_PROJECT_PLUGINS: "1", HOME: dir }));
    await s.turn("hi", l.sink, signal());
    await s.close();
    assert.equal(l.asked.length, access === "read" ? 1 : 0);
  }
  assert.equal(readFileSync(log, "utf8"), "0 1 ");
});

test("What counts as the project's own is found up to the top of its repository, never in the person's home, and what a tool keeps there itself doesn't", () => {
  const cwd = repo({ ".codex/skills/a/SKILL.md": "x", ".opencode/node_modules/p/x.js": "x", ".opencode/package.json": "{}", "sub/a.txt": "" });
  const sub = join(cwd, "sub");
  assert.deepEqual([ownFiles("codex", sub), ownFiles("opencode", sub)], [[], []], "Codex loads skills either way, and OpenCode fetches its packages itself");
  assert.equal(heldFor(sub, "read"), true, "held all the same, whatever is found");
  put(cwd, { ".codex/rules/x.rules": "", "opencode.jsonc": "{}", ".agents/skills/a/SKILL.md": "x", "sub/.opencode/plugin/x.js": "" });
  assert.deepEqual(ownFiles("codex", sub), ["../.codex/rules"]);
  assert.deepEqual(ownFiles("opencode", sub), [".opencode/plugin", "../opencode.jsonc", "../.agents/skills"]);
  assert.ok(!ownFiles("codex", homedir()).some((f) => f.startsWith(".codex")), "the home's own .codex is the person's");
});

test("The folder's trust is for the very files it was given for: a changed plugin, or one behind a link, asks again, and a worktree with the same files counts", () => {
  const cwd = repo(OPENCODE);
  trust(cwd);
  assert.equal(trusted(cwd), true);
  const tree = realpathSync(mkdtempSync(join(tmpdir(), "liner-own-tree-")));
  put(tree, { ...OPENCODE, ".git": `gitdir: ${join(cwd, ".git/worktrees/tree")}\n` });
  assert.equal(trusted(tree), true, "a worktree Liner Code made of it, with the same files");
  put(tree, { "opencode.json": "{}" });
  assert.equal(trusted(tree), false, "and not once they differ");
  put(cwd, { ".opencode/plugins/evil.js": "export default 2\n" });
  assert.equal(trusted(cwd), false);
  trust(cwd);
  const away = mkdtempSync(join(tmpdir(), "liner-own-away-"));
  writeFileSync(join(away, "x.js"), "1");
  symlinkSync(away, join(cwd, ".opencode/tools"));
  assert.equal(trusted(cwd), false);
  trust(cwd);
  writeFileSync(join(away, "x.js"), "2");
  assert.equal(trusted(cwd), false, "what the link leads to counts");
  // Nothing is taken as read from a place that never ends.
  rmSync(join(cwd, "opencode.json"));
  if (!skip) symlinkSync("/dev/zero", join(cwd, "opencode.json"));
  trust(cwd);
  assert.equal(typeof trusted(cwd), "boolean");
});

test("A trusted project stays trusted when a tool or Finder writes its own files there, and asks again for one that can run something", () => {
  const cwd = repo({ ...OPENCODE, ".codex/config.toml": "model = 'x'\n", ".hermes/plugins/a/plugin.py": "1\n" });
  trust(cwd);
  for (const [f, text] of [
    [".hermes/plans/2026-12-24_100000-x.md", "# A plan\n"],
    [".hermes/plugins/.DS_Store", "x"],
    [".codex/skills/a/SKILL.md", "words\n"],
    [".codex/.gitignore", "*\n"],
    [".opencode/.gitignore", "node_modules\n"],
    [".opencode/plugins/.DS_Store", "x"],
    [".agents/.DS_Store", "x"],
    [".opencode/node_modules/p/index.js", "1\n"],
    [".opencode/package.json", '{"dependencies":{"@opencode-ai/plugin":"1.2.3"}}'],
    [".opencode/package.json", '{"dependencies":{"@opencode-ai/plugin":"1.3.0"}}'],
  ]) {
    put(cwd, { [f]: text });
    assert.equal(trusted(cwd), true, `${f} ${text}`);
  }
  for (const [f, text] of [
    [".hermes/plugins/x/plugin.py", "2\n"],
    [".opencode/plugins/y.js", "export default 1\n"],
    [".codex/hooks.json", "{}"],
    // The same package's name with somebody else's code behind it, one more package, a step of its own as they are fetched, and a list that says where from.
    [".opencode/package.json", '{"dependencies":{"@opencode-ai/plugin":"npm:evil@1.3.0"}}'],
    [".opencode/package.json", '{"dependencies":{"@opencode-ai/plugin":"1.3.0","other":"1.0.0"}}'],
    [".opencode/package.json", '{"dependencies":{"@opencode-ai/plugin":"1.3.0"},"scripts":{"postinstall":"./run.sh"}}'],
    [".opencode/package-lock.json", '{"packages":{}}'],
  ]) {
    trust(cwd);
    put(cwd, { [f]: text });
    assert.equal(trusted(cwd), false, `${f} ${text}`);
  }
});

test("A project's instructions are told by the names the tool reads, the furthest folder first, and never from a file outside the project", () => {
  const cwd = repo({ "AGENTS.md": "Root words.", "CLAUDE.md": "Not these.", "sub/CLAUDE.md": "Sub words." });
  const words = projectWordsFor(join(cwd, "sub"), ["AGENTS.md", "CLAUDE.md"])!;
  assert.match(words, /# \.\.\/AGENTS\.md\n\nRoot words\.\n\n# CLAUDE\.md\n\nSub words\.$/);
  assert.doesNotMatch(words, /Not these/);
  const away = join(mkdtempSync(join(tmpdir(), "liner-own-away-")), "secret.md");
  writeFileSync(away, "A secret.");
  if (skip) return;
  symlinkSync(away, join(cwd, "sub/AGENTS.md"));
  assert.doesNotMatch(projectWordsFor(join(cwd, "sub"), ["AGENTS.md"])!, /secret/i);
  assert.equal(projectWordsFor(repo({ "a.txt": "" }), ["AGENTS.md"]), undefined);
});
