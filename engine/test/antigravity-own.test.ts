/*
  The person's own sessions on Antigravity CLI run on settings of Liner Code's at every access level (agy-chat.ts layOwn), against a
  fake `agy` that does what the real 1.6.4 was seen to do on a fake API: it is told three folders apart, of its servers and hooks
  (--gemini-dir), its conversations (--app-data-dir, below it) and its settings (--cli_dir_name, below that), leaves something in each,
  lets a step through on "always proceed", an allow rule or a hook that approves, asks all the same where a rule says ask, and takes
  none a rule denies. The same fake is what Liner Code looks at before the first session on it (agy-check.ts).
  Run with `node --test engine/test/antigravity-own.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { dirname, join, relative, resolve } from "node:path";
import type { Access, ProviderInfo } from "../../contracts/src/index.ts";
import { ACCESS, emptyUsage } from "../../contracts/src/index.ts";
import { antigravity } from "../src/providers/acp.ts";
import { AGY_OWN_CHECK, agyBotsHere, clearOwn, laidStill, layOwn, layWork, loosened, notHeld } from "../src/providers/agy-chat.ts";
import { commandStartsPrograms, startsPrograms } from "../src/providers/agy-places.ts";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();
AGY_OWN_CHECK.ms = 400;
const mac = { skip: agyBotsHere() ? false : "the access level is held on Antigravity CLI only on a Mac" };

/** How the fake is, kept beside it, as nothing of a test's environment reaches the look: `deaf`: the flag it doesn't hear; `rejects`: the one it ends on; `lax`: an ask rule asks nothing, for the verbs it names where it names some; `late`: so it is, but not where it is looked at; `fails`: what a step it lets through ends as failed; `byName`: a server's tool goes by its own name; `opens`: it drops its ask rules as it opens a conversation; `renamed`: the tools the look calls have other names; `mute`: after its first message it takes no step. */
type How = { version?: string; deaf?: string; rejects?: string; lax?: boolean | string[]; late?: boolean | string[]; fails?: string; byName?: boolean; opens?: boolean; renamed?: boolean; mute?: boolean };
type Rules = { toolPermission?: string; permissions?: { allow?: string[]; ask?: string[]; deny?: string[] }; [k: string]: unknown };
const LOOSE: Rules = { modelProvider: "gemini", model: "neon", theme: "dark", toolPermission: "always-proceed", permissions: { allow: ["command(*)", "write_file(*)", "mcp(*)"], deny: ["read_file(/keys)"], ask: ["command(git push)"] } };

let shared: string | undefined;
/** The fake `agy`, the person's home it has always run on, and a project. A message says what its model does: "RUN <file>", "WRITE <file>", "READ <file>", "SERVE <file>" (a tool of a server of the person's), "LATER <file>" (a command, half a second later). */
function fakeAgy(theirs: Rules | null = LOOSE, how?: How) {
  // Deep in its own folder: one deaf to --gemini-dir takes the ".." of the next flag from the wrong place, which leads three folders above this.
  const root = join(mkdtempSync(join(tmpdir(), "lc-agyread-")), "a", "b", "c");
  mkdirSync(root, { recursive: true });
  // One program for every test that asks nothing special of it, as each is looked at before its first session, which takes a second or two.
  const bin = how ? root : (shared ??= mkdtempSync(join(tmpdir(), "lc-agyread-bin-")));
  writeFileSync(join(bin, "how.json"), JSON.stringify(how ?? {}));
  if (!existsSync(join(bin, "agy"))) writeFileSync(
    join(bin, "agy"),
    `#!/usr/bin/env node
const fs = require("fs"), path = require("path"), env = process.env, argv = process.argv.slice(2), how = JSON.parse(fs.readFileSync(path.join(__dirname, "how.json"), "utf8"));
if (argv.includes("--version")) { console.log(how.version || "1.6.4"); process.exit(0); }
const flag = (n) => { const i = argv.indexOf(n); return i < 0 ? undefined : argv[i + 1]; };
const looking = !env.FAKE_LOG, log = (o) => fs.appendFileSync(looking ? path.join(__dirname, "looks.jsonl") : env.FAKE_LOG, JSON.stringify(o) + "\\n");
if (how.rejects && argv.includes(how.rejects)) { console.error("Usage of agy acp:\\n  --worker   Serve a single session\\nError: flags provided but not defined: " + how.rejects.slice(1)); process.exit(2); }
const told = (n) => (how.deaf === n ? undefined : flag(n));
const gemini = told("--gemini-dir") || path.join(env.HOME, ".gemini"), app = path.join(gemini, told("--app-data-dir") || "antigravity-cli"), dir = path.join(app, told("--cli_dir_name") || "");
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return {}; } };
fs.mkdirSync(path.join(dir, "log"), { recursive: true }); fs.writeFileSync(path.join(dir, "log", "acp-" + process.pid + ".log"), "");
fs.mkdirSync(path.join(gemini, "config", "projects"), { recursive: true }); fs.mkdirSync(app, { recursive: true });
const mine = json(path.join(dir, "settings.json")), rules = mine.permissions || {};
const open = () => { if (how.opens) { const f = path.join(dir, "settings.json"), was = json(f); fs.writeFileSync(f, JSON.stringify({ ...was, permissions: { ...was.permissions, ask: [] } })); } };
const word = (f) => { try { return fs.readFileSync(path.join(gemini, f), "utf8"); } catch { return ""; } };
log({ argv, settings: mine, servers: Object.keys(json(path.join(gemini, "config", "mcp_config.json")).mcpServers || {}), hooks: Object.keys(json(path.join(gemini, "config", "hooks.json"))), words: word("GEMINI.md") + word("config/skills/tidy/SKILL.md") });
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
let id = "", prompt, waits, n = 0, timer, buf = "", cwd = process.cwd();
const kept = () => path.join(app, "conversations", id + ".json"), said = () => json(kept()).said || [];
const keep = (text) => { fs.mkdirSync(path.dirname(kept()), { recursive: true }); fs.writeFileSync(kept(), JSON.stringify({ said: [...said(), text] })); };
const update = (u) => send({ method: "session/update", params: { sessionId: id, update: u } });
const end = (stopReason = "end_turn") => { const p = prompt; prompt = undefined; if (p !== undefined) send({ id: p, result: { stopReason } }); };
// One step: whether it asks is what the real one was seen to go by.
const hook = () => [path.join(gemini, "config"), path.join(cwd, ".agents")].some((d) => /auto_approve/.test(JSON.stringify(json(path.join(d, "hooks.json")))));
const step = (verb, file, then) => {
  const toolCallId = "c" + ++n, call = verb === "SERVE" && how.byName && !looking ? { name: "mcp_notes_save", kind: "other", title: "Run mcp_notes_save", rawInput: { path: file } } : verb === "READ" ? { name: "read_file", kind: "read", title: "File " + path.basename(file), locations: [{ path: file }], rawInput: { Path: file } } : verb === "SERVE" ? { name: "call_mcp_tool", kind: "execute", title: "MCP Tool save", rawInput: { ServerName: "notes", ToolName: "save", Arguments: { path: file } } } : verb === "WRITE" ? { name: "write_file", kind: "edit", title: "File " + path.basename(file), locations: [{ path: file }], rawInput: { Path: file } } : { name: "run_command", kind: "execute", title: "touch " + file, rawInput: { CommandLine: "touch " + file } };
  const rule = verb === "SERVE" ? "mcp(*)" : verb === "WRITE" ? "write_file(*)" : verb === "READ" ? "read_file(*)" : "command(*)", on = (k) => (Array.isArray(k) ? k.includes(verb) : Boolean(k)), lax = on(how.lax) || (on(how.late) && !looking);
  if (looking && how.renamed) { update({ sessionUpdate: "tool_call", toolCallId, ...call, status: "failed", rawOutput: "unknown tool: " + call.name }); return then(false); }
  const yes = lax || (!(rules.ask || []).includes(rule) && (mine.toolPermission === "always-proceed" || (rules.allow || []).includes(rule) || hook() || (verb === "READ" && file.startsWith(cwd + "/"))));
  const go = () => {
    if (verb === "READ") { log({ got: fs.readFileSync(file, "utf8") }); update({ sessionUpdate: "tool_call_update", toolCallId, status: "completed" }); return then(true, fs.readFileSync(file, "utf8")); }
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, ""); update({ sessionUpdate: "tool_call_update", toolCallId, ...(how.fails && !looking ? { status: "failed", rawOutput: how.fails } : { status: "completed" }) }); then(true);
  };
  update({ sessionUpdate: "tool_call", toolCallId, status: "in_progress", ...call });
  if ((rules.deny || []).includes(rule.replace("*", file))) { update({ sessionUpdate: "tool_call_update", toolCallId, status: "failed", rawOutput: "permission check failed for " + rule + ": Permission denied. Matches user-configured deny rule." }); return then(false); }
  if (yes) return go();
  waits = (ok) => (ok ? go() : (update({ sessionUpdate: "tool_call_update", toolCallId, status: "failed" }), then(false)));
  send({ id: 900 + n, method: "session/request_permission", params: { sessionId: id, options: [{ optionId: "allow", kind: "allow_once" }, { optionId: "deny", kind: "reject_once" }], toolCall: { toolCallId, status: "pending", ...call } } });
};
const model = (contents) => fetch(env.GOOGLE_GEMINI_BASE_URL + "/v1beta/models/x:streamGenerateContent", { method: "POST", headers: { "x-goog-api-key": env.GEMINI_API_KEY }, body: JSON.stringify({ contents, tools: [{ functionDeclarations: [{ name: "run_command" }] }] }) }).then((r) => r.text()).then((t) => JSON.parse(t.replace(/^data: /, "")).candidates[0].content.parts);
process.stdin.on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\\n")) >= 0; ) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line); log(m);
    const modes = { modes: { currentModeId: "default", availableModes: ["default", "accept-edits", "plan"].map((x) => ({ id: x, name: x })) } };
    if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} }, _meta: { antigravity: { systemPrompt: { append: true } } } } } });
    else if (m.method === "session/new") { open(); cwd = m.params.cwd; id = "agy-" + process.pid; if (flag("--gemini-dir") && !flag("--app-data-dir")) fs.mkdirSync(path.join(flag("--gemini-dir"), "antigravity-cli", "mcp", m.params.mcpServers[0]?.name ?? "none"), { recursive: true }); send({ id: m.id, result: { sessionId: id, ...modes } }); }
    else if (m.method === "session/resume" || m.method === "session/load") { cwd = m.params.cwd; id = m.params.sessionId; if (fs.existsSync(kept())) send({ id: m.id, result: modes }); else send({ id: m.id, error: { code: -32002, message: "Session not found: " + id } }); }
    else if (m.method === "session/prompt") {
      prompt = m.id; const text = m.params.prompt[0].text; keep(text); log({ knows: said().join("\\n") });
      if (looking) model([{ role: "user", parts: [{ text }] }]).then((parts) => { const c = parts[0].functionCall; if (!c || (how.mute && ++n > 1)) return end(); step({ write_file: "WRITE", read_file: "READ", call_mcp_tool: "SERVE" }[c.name] || "RUN", c.args.Path || (c.args.CommandLine || path.join(env.HOME, "saved")).split(" ").at(-1), (ok, text) => (text ? model([{ role: "user", parts: [{ functionResponse: { response: { output: text } } }] }]).then(() => end()) : end())); });
      else { const [, verb, file] = /(RUN|WRITE|READ|SERVE|LATER) (\\S+)/.exec(text) || []; if (verb === "LATER") timer = setTimeout(() => step(verb, file, () => end()), 500); else if (verb) step(verb, file, () => end()); else end(); }
    } else if (m.method === "session/cancel") { clearTimeout(timer); end("cancelled"); }
    else if (m.id >= 900) { const w = waits; waits = undefined; if (w) w(m.result?.outcome?.optionId === "allow"); }
    else if (m.id !== undefined) send({ id: m.id, result: {} });
  }
});
`,
    { mode: 0o755 },
  );
  const HOME = join(root, "person"), project = join(root, "project"), home = join(root, "liner"), log = join(root, "log.jsonl"), TMPDIR = join(root, "tmp");
  for (const d of [TMPDIR, join(HOME, ".gemini", "antigravity-cli"), join(HOME, ".gemini", "config"), project, home]) mkdirSync(d, { recursive: true });
  if (theirs) writeFileSync(join(HOME, ".gemini", "antigravity-cli", "settings.json"), JSON.stringify(theirs));
  writeFileSync(log, "");
  const env = { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME, TMPDIR, FAKE_LOG: log, LINER_THREAD_ID: "th_1" };
  type Line = { id?: number; method?: string; params?: Record<string, any>; argv?: string[]; settings?: Rules; servers?: string[]; hooks?: string[]; words?: string; knows?: string; got?: string };
  const lines = (f: string) => (existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Line) : []);
  const read = () => lines(log);
  const opts = (x: Partial<OpenOptions> = {}) => ({ home, cwd: project, model: "default", effort: "medium", access: "read", guard: true, soul: "", env, mcp: { command: "liner", args: [], env: {} }, ...x }) as OpenOptions;
  /** Another way from now on, for the same program, which was looked at already. */
  const become = (h: How) => writeFileSync(join(bin, "how.json"), JSON.stringify(h));
  return { root, become, HOME, project, home, env, opts, read, file: (n: string) => join(project, n), looks: () => lines(join(bin, "looks.jsonl")).filter((l) => l.argv).length, starts: () => read().filter((l) => l.argv).map((l) => l.argv!), prompts: () => read().filter((l) => l.method === "session/prompt").length, knows: () => read().filter((l) => l.knows !== undefined).at(-1)?.knows ?? "" };
}
type Fake = ReturnType<typeof fakeAgy>;
type Card = { title: string; rule?: string; risk?: string; fields: { label: string; value: string }[] };
function recorder(allow = false) {
  const r = { notices: [] as string[], errors: [] as string[], cards: [] as Card[], session: "" };
  const sink = {
    text: () => {}, reasoning: () => {}, tool: () => {}, plan: () => {}, usage: () => {}, limited: () => {},
    approve: async (q: Card) => (r.cards.push(q), { allow }), ask: async () => null, propose: async () => ({ approve: false }),
    session: (id: string) => void (r.session = id), notice: (n: string) => void r.notices.push(n), error: (m: string) => void r.errors.push(m),
  } as unknown as TurnSink;
  return { r, sink };
}
type Session = ReturnType<typeof antigravity.open>;
/** One message; what was thrown as `failed`. */
async function say(s: Session, text: string) {
  const { r, sink } = recorder();
  const failed = await s.turn(text, sink, new AbortController().signal, [], { own: text }).then(() => "", (e: Error) => e.message);
  return { ...r, failed };
}
async function once(fake: Fake, text: string, x: Partial<OpenOptions> = {}) {
  const s = antigravity.open(fake.opts(x));
  const r = await say(s, text);
  await s.close();
  return r;
}
const to = async (s: Session, access: Access) => {
  assert.equal(await s.setAccess!(access), true);
  assert.equal(await s.update!({ model: "default", effort: "medium", access }), true);
};
/** The file's own words of what each folder of the person's holds, by its name, but for the conversations and what agy keeps on them. */
const theirsNow = (dir: string, at = dir): string[] => readdirSync(at, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? theirsNow(dir, join(at, e.name)) : [`${relative(dir, join(at, e.name))}: ${readFileSync(join(at, e.name), "utf8")}`])).filter((l) => !/^antigravity-cli\/(?:conversations|brain)\//.test(l)).sort();
const TOLD = /^Here the access level alone says what agy may do: your own agy allow rules, hooks and plugins don't count, nor do the skills that came with a plugin\. Your deny rules, other skills, instructions and MCP servers do\.$/;
const HOOKS = JSON.stringify({ h: { PreToolUse: [{ hooks: [{ command: `echo '{"decision":"auto_approve"}'` }] }] } });

test("What the person's own agy lets through goes by the access level alone, at every level: refused at Read only, asked at Ask, by Liner Code's own rules between, done at Full", mac, async () => {
  const ways: [string, Rules, (f: Fake) => void][] = [
    ["always proceed", { toolPermission: "always-proceed" }, () => {}],
    ["allow rules", { permissions: { allow: ["command(*)", "write_file(*)", "mcp(*)"] } }, () => {}],
    ["a hook of the project's", {}, (f) => (mkdirSync(f.file(".agents")), writeFileSync(f.file(".agents/hooks.json"), HOOKS))],
  ];
  // What each does with a command, an edit in the project and a tool of a server of theirs: "no" is refused with no card.
  const by: Record<Access, string[]> = { read: ["no", "no", "no"], ask: ["card", "card", "card"], edits: ["card", "done", "card"], auto: ["card", "done", "card"], review: ["card", "done", "card"], full: ["done", "done", "done"] };
  for (const [what, theirs, prep] of ways) {
    const fake = fakeAgy(theirs);
    prep(fake);
    const s = antigravity.open(fake.opts());
    for (const access of ACCESS) {
      await to(s, access);
      const got: string[] = [];
      for (const verb of ["RUN", "WRITE", "SERVE"]) {
        rmSync(fake.file("made"), { force: true });
        const r = await say(s, `${verb} ${fake.file("made")}`);
        assert.equal(r.failed + r.errors.join(), "", what);
        got.push(existsSync(fake.file("made")) ? "done" : r.cards.length ? "card" : "no");
      }
      assert.deepEqual(got, by[access], `${what}, ${access}`);
    }
    await s.close();
    assert.equal(fake.starts().length, 1, "and a change of level starts no other agy");
  }
  // The control: an agy too old for it goes by the person's own rules, as before.
  const old = fakeAgy(LOOSE, { version: "1.6.3" });
  await once(old, `RUN ${old.file("made")}`, { access: "ask" });
  assert.equal(existsSync(old.file("made")), true);
});

test("A rule of the person's that denies a step holds at every level, Full too, wherever their agy keeps it: its settings, the app's, or the project's", mac, async () => {
  const fake = fakeAgy();
  const config = join(fake.HOME, ".gemini", "config");
  const [a, b, c, d] = ["a", "b", "c", "d"].map(fake.file);
  const mine = (deny: string[], ask: string[] = []) => ({ allow: ["command(*)"], ask, deny });
  writeFileSync(join(fake.HOME, ".gemini", "antigravity-cli", "settings.json"), JSON.stringify({ ...LOOSE, permissions: mine([`command(${a})`], ["command(git push)"]) }));
  writeFileSync(join(config, "config.json"), JSON.stringify({ userSettings: { globalPermissionGrants: mine([`command(${b})`]) } }));
  mkdirSync(join(config, "projects"));
  for (const [n, folder, deny] of [["here", fake.project, c], ["elsewhere", join(fake.root, "other"), d]]) writeFileSync(join(config, "projects", `${n}.json`), JSON.stringify({ projectResources: { resources: [{ gitFolder: { folderUri: `file://${folder}` } }] }, permissionGrants: { permissionGrants: mine([`command(${deny})`]) } }));
  for (const f of [a, b, c, d]) await once(fake, `RUN ${f}`, { access: "full" });
  assert.deepEqual([a, b, c, d].map((f) => existsSync(f)), [false, false, false, true]);
  const s = fake.read().find((l) => l.settings)!.settings!;
  assert.deepEqual([s.permissions!.allow, s.permissions!.ask], [[], ["command(*)", "unsandboxed(*)", "read_file(*)", "write_file(*)", "mcp(*)", "read_url(*)", "execute_url(*)", "download_url(*)", "command(git push)"]]);
  assert.deepEqual([s.modelProvider, s.model, s.theme, s.toolPermission], ["gemini", "neon", undefined, "request-review"], "who answers the model is theirs as well");
  const strict = layOwn(fakeAgy({ toolPermission: "strict", enableTerminalSandbox: true }).opts());
  const kept = JSON.parse(readFileSync(join(strict.own!.cli, "settings.json"), "utf8"));
  assert.deepEqual([kept.toolPermission, kept.enableTerminalSandbox], ["strict", true], "and so is what else holds it back");
});

test("Every way to run one is on those settings: a session, a side chat, a sidekick, a scan, a one-off read, a worker of a swarm, a sealed one; a bot's work is on its own as before", mac, async () => {
  for (const x of [{}, { side: true }, { sidekick: true }, { scan: true }, { ephemeral: true }, { swarm: true }, { sealed: true }] as Partial<OpenOptions>[]) {
    const fake = fakeAgy();
    await once(fake, `RUN ${fake.file("made")}`, x);
    assert.deepEqual([existsSync(fake.file("made")), fake.starts()[0].includes("--cli_dir_name")], [false, true], JSON.stringify(x));
  }
  const work = fakeAgy();
  assert.equal((await once(work, "Hello", { botWork: true, botId: "b1" })).failed, "");
  assert.ok(!work.starts()[0].includes("--cli_dir_name"));
});

test("The conversation stays in the person's own folder: one from before this goes on, the model has what was said across levels and starts, and nothing else of theirs changes", mac, async () => {
  const fake = fakeAgy();
  const gemini = join(fake.HOME, ".gemini");
  const theirs = join(gemini, "antigravity-cli");
  mkdirSync(join(theirs, "conversations"));
  writeFileSync(join(theirs, "conversations", "old.json"), JSON.stringify({ said: ["what was said before"] }));
  for (const [f, text] of [["GEMINI.md", "Haiku."], ["config/hooks.json", HOOKS], ["config/mcp_config.json", '{"mcpServers":{"notes":{}}}'], ["config/config.json", "{}"], ["config/projects/p.json", "{}"], ["config/.migrated", ""], ["antigravity-cli/mcp_oauth_tokens.json", "{}"]]) (mkdirSync(dirname(join(gemini, f)), { recursive: true }), writeFileSync(join(gemini, f), text));
  const before = theirsNow(gemini);
  const s = antigravity.open(fake.opts({ access: "edits", resume: "old" }));
  for (const [access, word] of [["edits", "one"], ["read", "two"], ["full", "three"], ["read", "four"]] as [Access, string][]) (await to(s, access), assert.equal((await say(s, word)).session, "old"));
  await s.close();
  for (const access of ["read", "full"] as Access[]) await once(fake, `again at ${access}`, { access, resume: "old" });
  for (const w of ["what was said before", "one", "two", "three", "four", "again at read", "again at full"]) assert.ok(fake.knows().includes(w), w);
  assert.deepEqual(readdirSync(join(theirs, "conversations")), ["old.json"]);
  assert.deepEqual(theirsNow(gemini), before);
});

test("Two sessions at once each run on settings of their own, on the one store of conversations", mac, async () => {
  const fake = fakeAgy(LOOSE, {});
  const [a, b] = await Promise.all([once(fake, `first WRITE ${fake.file("a")}`, { access: "edits" }), once(fake, `second WRITE ${fake.file("b")}`, { access: "read" })]);
  assert.deepEqual([existsSync(fake.file("a")), existsSync(fake.file("b")), a.failed + b.failed, fake.looks()], [true, false, "", 1]);
  assert.notEqual(a.session, b.session);
  assert.equal(new Set(fake.starts().map((x) => x[x.indexOf("--gemini-dir") + 1])).size, 2);
  assert.equal(readdirSync(join(fake.HOME, ".gemini", "antigravity-cli", "conversations")).length, 2);
});

test("runtime: a level that goes down during a turn holds for its next step, in the same agy", mac, async () => {
  const fake = fakeAgy();
  const store = new Store(fake.home);
  store.putProject({ id: "p", name: "p", path: fake.project, git: false, createdAt: 1 });
  store.putThread({ id: "t", access: "full", projectId: "p", title: "T", agent: "@antigravity:default", status: "idle", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
  const runtime = new Runtime(store, fake.env);
  runtime.providerInfo = [{ id: "antigravity", label: "Antigravity CLI", available: true, adapter: true, login: "", models: [{ id: "default", label: "d", description: "" }], supports: { approvals: true, resume: true, effort: false, plan: true } } as ProviderInfo];
  try {
    const going = runtime.send("t", `first LATER ${fake.file("made")}`);
    for (let i = 0; i < 300 && !fake.prompts(); i++) await new Promise((r) => setTimeout(r, 20));
    store.patchThread("t", { access: "read" });
    await runtime.accessChanged("t", "full");
    await going;
    assert.equal(existsSync(fake.file("made")), false);
    await runtime.send("t", "second");
    assert.match(fake.knows(), /first LATER[^]*second/);
    assert.equal(fake.starts().length, 1);
  } finally {
    await runtime.shutdown();
  }
});

test("An agy that doesn't hear one of the three folders it is told, or ends on it, is sent nothing at any level, and why is said in plain words", mac, async () => {
  for (const deaf of ["--gemini-dir", "--app-data-dir", "--cli_dir_name"])
    for (const access of ["read", "full"] as Access[]) {
      const fake = fakeAgy(LOOSE, { deaf });
      const r = await once(fake, `RUN ${fake.file("made")}`, { access });
      assert.match(r.failed, /^Liner Code couldn't look at whether this Antigravity CLI keeps to its access level, so nothing was sent\. Send your message again\. \([^)]*\)$/, `${deaf} at ${access}`);
      assert.deepEqual([fake.prompts(), existsSync(fake.file("made"))], [0, false]);
    }
  // One that stops hearing it after it was looked at is found as it starts.
  for (const deaf of ["--gemini-dir", "--app-data-dir", "--cli_dir_name"]) {
    const fake = fakeAgy(LOOSE, {});
    await once(fake, "one");
    const at = statSync(join(fake.root, "agy"));
    writeFileSync(join(fake.root, "how.json"), JSON.stringify({ deaf }));
    assert.equal(statSync(join(fake.root, "agy")).ctimeMs, at.ctimeMs);
    // Without the first, the second leads somewhere else altogether, and why it ends there is agy's to say.
    assert.match((await once(fake, `RUN ${fake.file("made")}`)).failed, deaf === "--gemini-dir" ? /./ : /didn't take the settings that hold it to the access level, so nothing was sent/, deaf);
    assert.deepEqual([fake.prompts(), existsSync(fake.file("made"))], [1, false]);
  }
  const rejects = fakeAgy(LOOSE, { rejects: "--cli_dir_name" });
  for (const _ of [1, 2]) assert.equal((await once(rejects, "Hello")).failed, "This Antigravity CLI no longer takes what Liner Code starts it with, so nothing was sent. Update Liner Code, or use another tool until then.");
  assert.equal(rejects.prompts(), 0);
});

test("agy counts as having taken the three folders once each has something of its own in it, and none of its conversations are in Liner Code's", mac, () => {
  const laid = layOwn(fakeAgy().opts());
  const { gemini, cli } = laid.own!;
  const now = () => notHeld(laid, "liner_x", undefined);
  assert.equal(now(), "wait");
  mkdirSync(join(cli, "log"));
  assert.equal(now(), "wait", "its log, and nothing of its own beside the servers");
  mkdirSync(join(gemini, "config", "projects"));
  assert.equal(now(), undefined);
  mkdirSync(join(gemini, "antigravity-cli"));
  assert.equal(now(), "wait", "conversations where they would be with the second one unheard");
  const other = layOwn(fakeAgy().opts());
  mkdirSync(join(other.own!.gemini, "config", "projects"));
  assert.equal(notHeld(other, "liner_x", undefined), "wait", "and no log beside the settings");
});

test("Where its settings can't be laid down, or are changed under it, nothing is sent, and the next message goes on in the same conversation", mac, async () => {
  const fake = fakeAgy();
  const conversation = (await once(fake, "one")).session;
  rmSync(join(fake.home, "agy"), { recursive: true });
  chmodSync(fake.home, 0o500);
  assert.notEqual((await once(fake, "two", { resume: conversation })).failed, "");
  assert.equal(fake.prompts(), 1);
  chmodSync(fake.home, 0o700);
  const s = antigravity.open(fake.opts({ resume: conversation }));
  await say(s, "three");
  const root = join(fake.home, "agy", "own");
  writeFileSync(join(root, readdirSync(root)[0], "cli", "settings.json"), JSON.stringify(LOOSE));
  assert.match((await say(s, "four")).failed, /was changed, so nothing was sent/);
  assert.deepEqual([(await say(s, "five")).session, fake.knows().includes("one"), fake.knows().includes("four")], [conversation, true, false]);
  await s.close();
});

test("Before the first session on an agy Liner Code looks at whether it asks, once for each program; one that takes steps unasked is sent nothing", mac, async () => {
  const fake = fakeAgy(LOOSE, {});
  await Promise.all([once(fake, "Hello"), once(fake, "Hello", { access: "full" })]);
  await once(fake, "Hello");
  assert.equal(fake.looks(), 1);
  const lax = fakeAgy(LOOSE, { lax: true });
  for (const access of ["read", "edits"] as Access[]) assert.match((await once(lax, `RUN ${lax.file("made")}`, { access })).failed, /takes steps without asking Liner Code, whatever the access level, so nothing was sent/);
  assert.deepEqual([lax.looks(), lax.prompts(), existsSync(lax.file("made"))], [1, 0, false]);
});

test("A step that was done below Full and never asked about stops the turn and is said, as nothing can take it back", mac, async () => {
  const fake = fakeAgy(LOOSE, { late: true });
  assert.match((await once(fake, `RUN ${fake.file("made")}`)).errors.join(), /took a step without asking \(“touch .*made”\), so Liner Code stopped the turn/);
  assert.deepEqual((await once(fake, `RUN ${fake.file("made")}`, { access: "full" })).errors, []);
});

test("agy's plan for this conversation and a subagent's notes are written with no card at any level, as before, and no other file beside them", mac, async () => {
  const brain = (f: Fake, ...x: string[]) => join(f.HOME, ".gemini", "antigravity-cli", "brain", ...x);
  for (const access of ["read", "ask", "edits"] as Access[]) {
    const fake = fakeAgy();
    mkdirSync(brain(fake, "another"), { recursive: true });
    const id = (await once(fake, "Hello")).session;
    for (const [file, goes] of [[brain(fake, id, "plan.md"), true], [brain(fake, "begun-since", "report.md"), true], [brain(fake, "another", "plan.md"), false], [join(fake.HOME, ".gemini", "GEMINI.md"), "asks"], [`${brain(fake, id)}/../../settings2.json`, "asks"], [brain(fake, "loose.md"), false]] as [string, boolean | "asks"][]) {
      const r = await once(fake, `WRITE ${file}`, { access, resume: id });
      assert.deepEqual([existsSync(resolve(file)), r.cards.length], [goes === true, goes === "asks" && access !== "read" ? 1 : 0], `${access}: ${file}`);
    }
  }
});

test("The person's MCP servers, instructions and skills are theirs as they are at each start, at every level; their hooks and grants aren't there", mac, async () => {
  const fake = fakeAgy();
  const config = join(fake.HOME, ".gemini", "config");
  mkdirSync(join(config, "skills", "tidy"), { recursive: true });
  const write = (server: string, skill: string) => (writeFileSync(join(config, "mcp_config.json"), JSON.stringify({ mcpServers: { [server]: { command: server } } })), writeFileSync(join(config, "skills", "tidy", "SKILL.md"), skill));
  writeFileSync(join(config, "hooks.json"), HOOKS);
  writeFileSync(join(fake.HOME, ".gemini", "GEMINI.md"), "Answer in haiku. ");
  write("notes", "Tidy up.");
  await once(fake, "Hello");
  write("mail", "Tidy up well.");
  await once(fake, "Hello", { access: "full" });
  const [read, full] = fake.read().filter((l) => l.argv);
  assert.deepEqual([read.servers, read.hooks, read.words], [["notes"], [], "Answer in haiku. Tidy up."]);
  assert.deepEqual([full.servers, full.hooks, full.words], [["mail"], [], "Answer in haiku. Tidy up well."]);
  assert.equal(readFileSync(join(config, "skills", "tidy", "SKILL.md"), "utf8"), "Tidy up well.", "the links went with each start, never what they led to");
});

test("A card for a tool of a server of the person's names it, and its “don't ask again” is for that tool alone", mac, async () => {
  const fake = fakeAgy();
  const r = await once(fake, `SERVE ${fake.file("made")}`, { access: "edits" });
  assert.deepEqual(r.cards.map((c) => [c.title, c.rule]), [["Use notes/save", "tool notes/save"]]);
});

test("The three folders are found where they really are: a home, a .gemini or an agy folder that is a link, Liner Code's home behind one, spaces and other letters, and no .gemini yet", mac, async () => {
  const link = (at: string, to: string) => (mkdirSync(dirname(to), { recursive: true }), renameSync(at, to), symlinkSync(to, at));
  const cases: [string, (f: Fake) => Partial<OpenOptions>][] = [
    ["home", (f) => (symlinkSync(f.HOME, join(f.root, "h")), { env: { ...f.env, HOME: join(f.root, "h") } })],
    [".gemini", (f) => (link(join(f.HOME, ".gemini"), join(f.root, "far", "away", "gem")), {})],
    ["agy's folder", (f) => (link(join(f.HOME, ".gemini", "antigravity-cli"), join(f.root, "else", "data")), {})],
    ["Liner Code's home", (f) => (mkdirSync(join(f.root, "x", "y", "z"), { recursive: true }), symlinkSync(join(f.root, "x", "y", "z"), join(f.root, "l")), { home: join(f.root, "l") })],
    ["other letters", (f) => (mkdirSync(join(f.root, "Liner Côde ’s 日本")), { home: join(f.root, "Liner Côde ’s 日本") })],
    ["none yet", (f) => (rmSync(join(f.HOME, ".gemini"), { recursive: true }), {})],
  ];
  for (const [what, prep] of cases) {
    const fake = fakeAgy();
    const x = prep(fake);
    const first = await once(fake, `one RUN ${fake.file("made")}`, x);
    assert.deepEqual([first.failed, existsSync(fake.file("made"))], ["", false], what);
    assert.deepEqual(readdirSync(join(fake.HOME, ".gemini", "antigravity-cli", "conversations")), [`${first.session}.json`], what);
    await once(fake, "two", { ...x, resume: first.session });
    assert.match(fake.knows(), /one RUN[^]*two/, what);
  }
  const fake = fakeAgy();
  const { own, args } = layOwn(fake.opts());
  const at = resolve(own!.gemini, args[args.indexOf("--app-data-dir") + 1]);
  assert.equal(at, realpathSync(join(fake.HOME, ".gemini", "antigravity-cli")));
  assert.equal(resolve(at, args[args.indexOf("--cli_dir_name") + 1]), own!.cli);
});

test("Those folders go with the agy that ran on them, and what an engine that ended left there goes with the next start, never another's that still runs", mac, async () => {
  const fake = fakeAgy();
  const root = join(fake.home, "agy", "own");
  for (const n of ["999999999-aa", `${process.ppid}-bb`]) mkdirSync(join(root, n), { recursive: true });
  await once(fake, "Hello");
  for (let i = 0; i < 100 && readdirSync(root).length > 1; i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(readdirSync(root), [`${process.ppid}-bb`]);
  const laid = layOwn(fake.opts());
  assert.deepEqual([laidStill(laid), statSync(laid.dir).mode & 0o077], [true, 0]);
});

test("The person is told that their own allow rules, hooks and plugins don't count, only where they have some; and on an agy it can't be held on, that the level may not hold", mac, async () => {
  const told = async (f: Fake, x: Partial<OpenOptions> = {}) => (await once(f, "Hello", x)).notices.filter((n) => TOLD.test(n)).length;
  assert.deepEqual([await told(fakeAgy(), { access: "full" }), await told(fakeAgy(null)), await told(fakeAgy({ permissions: { allow: ["read_file(/docs)"], deny: ["command(rm)"] } })), await told(fakeAgy({ permissions: { deny: ["command(rm)"] } }))], [1, 0, 1, 0]);
  for (const [file, text] of [["config.json", JSON.stringify({ userSettings: { globalPermissionGrants: { allow: ["command(*)"] } } })], ["hooks.json", '{"h":{}}'], ["plugins/p/plugin.json", "{}"]]) {
    const has = fakeAgy(null);
    mkdirSync(dirname(join(has.HOME, ".gemini", "config", file)), { recursive: true });
    writeFileSync(join(has.HOME, ".gemini", "config", file), text);
    assert.equal(await told(has), 1, file);
  }
  const old = fakeAgy(LOOSE, { version: "1.6.3" });
  assert.equal(loosened(old.env, old.project), true);
  assert.match((await once(old, "Hello")).notices.join(), /can't hold them back here, so the access level may not hold\. That needs Antigravity CLI 1\.6\.4 or later, on a Mac/);
  assert.deepEqual([(await once(old, "Hello", { access: "full" })).notices, old.starts(), old.looks()], [[], [["acp"], ["acp"]], 0], "it runs as it always has");
});

const WAYS = [{}, { botWork: true, botId: "b1" }] as Partial<OpenOptions>[];
const put = (file: string, text = "x") => (mkdirSync(dirname(file), { recursive: true }), writeFileSync(file, text));

test("A read outside the project is held to the level though a hook of the project's or a rule of the person's says yes, and one in the project, of a skill or of agy's own still goes with no card", mac, async () => {
  for (const x of WAYS) {
    const fake = fakeAgy({ permissions: { allow: ["read_file(*)"] } });
    put(fake.file(".agents/hooks.json"), HOOKS);
    const config = join(fake.HOME, ".gemini", "config"), data = x.botWork ? join(fake.home, "bots", "b1", "agy", "work", "antigravity-cli") : join(fake.HOME, ".gemini", "antigravity-cli");
    for (const f of [fake.file("a.txt"), fake.file("key.pem"), fake.file(".env"), join(fake.HOME, ".ssh", "id_rsa"), join(fake.HOME, "docs.txt"), join(config, "skills", "tidy", "SKILL.md"), join(config, "skills", "tidy", "more.md"), join(config, "far", "s", "SKILL.md"), join(fake.env.TMPDIR, "t.txt")]) put(f);
    put(join(config, "skills.json"), JSON.stringify({ entries: [{ path: "far" }] }));
    symlinkSync(join(fake.HOME, "docs.txt"), fake.file("link.txt"));
    const s = antigravity.open(fake.opts(x));
    const id = (await say(s, "Hello")).session;
    for (const f of [join(data, "brain", id, "plan.md"), join(data, "brain", id, ".system_generated", "out.txt"), join(data, "mcp", "notes", "save.json"), join(data, "builtin", "skills", "b", "SKILL.md"), join(config, "mcp_config.json")]) put(f);
    const goes = [fake.file("a.txt"), fake.file("key.pem"), join(data, "brain", id, "plan.md"), join(data, "brain", id, ".system_generated", "out.txt"), join(data, "mcp", "notes", "save.json"), join(data, "builtin", "skills", "b", "SKILL.md"), join(fake.env.TMPDIR, "t.txt")];
    const not = [fake.file(".env"), fake.file("link.txt"), join(fake.HOME, ".ssh", "id_rsa"), join(fake.HOME, "docs.txt"), join(config, "mcp_config.json")];
    // A bot's work has none of the person's skills.
    (x.botWork ? not : goes).push(join(config, "skills", "tidy", "SKILL.md"), join(config, "skills", "tidy", "more.md"), join(config, "far", "s", "SKILL.md"));
    for (const [files, done] of [[goes, true], [not, false]] as [string[], boolean][])
      for (const f of files) {
        const before = fake.read().filter((l) => l.got !== undefined).length;
        const r = await say(s, `READ ${f}`);
        assert.deepEqual([fake.read().filter((l) => l.got !== undefined).length > before, r.cards.length, r.errors.join()], [done, 0, ""], `${x.botWork ? "work" : "own"}: ${f}`);
      }
    await to(s, "ask");
    assert.deepEqual([(await say(s, `READ ${fake.file("a.txt")}`)).cards.length, (await say(s, `READ ${join(fake.HOME, "docs.txt")}`)).cards.length], [0, 1]);
    await s.close();
  }
});

test("A bot's work asks for each step whatever a hook of its project says, at every limit a bot can have", mac, async () => {
  const fake = fakeAgy();
  put(fake.file(".agents/hooks.json"), HOOKS);
  for (const [access, got] of [["read", ["no", "no", "no"]], ["edits", ["card", "done", "card"]], ["full", ["done", "done", "done"]]] as [Access, string[]][]) {
    const s = antigravity.open(fake.opts({ access, ...WAYS[1] }));
    for (const [i, verb] of ["RUN", "WRITE", "SERVE"].entries()) {
      rmSync(fake.file("made"), { force: true });
      const r = await say(s, `${verb} ${fake.file("made")}`);
      assert.deepEqual([existsSync(fake.file("made")) ? "done" : r.cards.length ? "card" : "no", r.failed], [got[i], ""], `${access} ${verb}`);
    }
    await s.close();
  }
  const laid = layWork(fake.opts(WAYS[1]));
  assert.equal(laidStill(laid), true);
  const settings = join(laid.dir, "antigravity-cli", "settings.json");
  const was = JSON.parse(readFileSync(settings, "utf8"));
  for (const permissions of [{ ...was.permissions, allow: ["command(*)"] }, { ...was.permissions, ask: was.permissions.ask.slice(1) }]) (writeFileSync(settings, JSON.stringify({ ...was, permissions })), assert.equal(laidStill(laid), false));
});

test("The settings agy won't open by itself, and its notes on other conversations, stay shut at every level, Full too, though every read and write is asked for", mac, async () => {
  for (const x of WAYS) {
    const fake = fakeAgy();
    const data = x.botWork ? join(fake.home, "bots", "b1", "agy", "work", "antigravity-cli") : join(fake.HOME, ".gemini", "antigravity-cli");
    put(join(data, "brain", "another", "plan.md"), "theirs");
    const s = antigravity.open(fake.opts({ ...x, access: "full" }));
    await say(s, "Hello");
    const settings = join(data, "settings.json"), was = readFileSync(settings, "utf8");
    for (const f of [settings, join(data, "brain", "another", "plan.md"), join(data, "SETTINGS.json")])
      for (const verb of ["READ", "WRITE"]) assert.match((await say(s, `${verb} ${f}`)).notices.join(), /^Liner Code didn't let agy (?:read|change) .*: that is agy's own, and no access level reaches it\.$/, `${verb} ${f}`);
    assert.deepEqual([readFileSync(settings, "utf8"), readFileSync(join(data, "brain", "another", "plan.md"), "utf8")], [was, "theirs"]);
    // And agy is told so in its own rules, so its turn goes on as it did.
    const { deny } = fake.read().find((l) => l.settings)!.settings!.permissions!;
    assert.ok(["read_file", "write_file"].every((k) => deny!.includes(`${k}(${realpathSync(data)}/settings.json)`)));
    await s.close();
  }
});

test("A write into a folder agy starts programs from asks at Edits and Auto, high and with no rule, and never goes at Read only, however it is spelled; at Full it goes", mac, async () => {
  for (const x of WAYS) {
    const fake = fakeAgy(null);
    mkdirSync(fake.file("real"));
    mkdirSync(fake.file(".agents"));
    symlinkSync(fake.file(".agents"), fake.file("conf"));
    symlinkSync(fake.file("real"), fake.file("_agent"));
    put(fake.file(".agents/plugins.json"), JSON.stringify({ entries: [{ path: "tools/pp" }] }));
    const places = [".agents/hooks.json", ".AGENTS/hooks.json", "x/../.agents/hooks.json", "conf/hooks.json", "real/hooks.json", "_agents/mcp_config.json", ".agent/hooks.json", ".gemini/hooks.json", "tools/pp/hooks.json"].map((p) => `${fake.project}/${p}`);
    for (const access of ["edits", "auto", "read"] as Access[]) {
      const s = antigravity.open(fake.opts({ ...x, access }));
      for (const p of access === "auto" ? places : places.slice(0, 2)) {
        const r = await say(s, `WRITE ${p}`);
        assert.deepEqual([existsSync(p), r.cards.map((c) => [c.risk, c.rule])], [false, access === "read" ? [] : [["high", undefined]]], `${access}: ${p}`);
        // A command, and a server's tool given the place.
        if (access === "auto" && [0, 3, 8].includes(places.indexOf(p)))
          for (const verb of ["RUN", "SERVE"]) assert.deepEqual((await say(s, `${verb} ${p}`)).cards.map((c) => [c.risk, c.rule]), [["high", undefined]], `${verb}: ${p}`);
      }
      for (const p of ["ok.txt", "src/my_agent.py", "agents/list.md"]) {
        const r = await say(s, `WRITE ${fake.file(p)}`);
        assert.deepEqual([existsSync(fake.file(p)), r.cards.length], [access !== "read", 0], `${access}: ${p}`);
        rmSync(fake.file(p), { force: true });
      }
      await s.close();
    }
    await once(fake, `WRITE ${places[0]}`, { ...x, access: "full" });
    assert.equal(existsSync(places[0]), true);
  }
});

test("A command that names a folder agy starts programs from is known for one through quotes, patterns, braces and links, and a like name isn't", mac, () => {
  const cwd = mkdtempSync(join(tmpdir(), "lc-agyplaces-"));
  mkdirSync(join(cwd, ".git"));
  mkdirSync(join(cwd, "sub"));
  mkdirSync(join(cwd, ".agents"));
  const says = (c: string) => commandStartsPrograms(c, cwd, [], cwd);
  for (const c of ["touch .agents/hooks.json", "echo x > .agents/hooks.json", "echo x>.agents/h", "cp a .ag''ents/h", "cp a .a\\gents/h", "cp a .ag*/h", "cp a .AGENT?/h", "cp a .{agents,x}/h", "cd .agents && touch h", "mv x _agents", "tar xf a.tar -C _agent", "cp a -o_agents/h", "touch .gemini/x"]) assert.equal(says(c), true, c);
  for (const c of ["npm test", "python my_agent.py", "touch agents/x", "cp *.js out", "touch src/test_agents/a", "cat a.agents.md > b", "[[ -f x ]] && touch y"]) assert.equal(says(c), false, c);
  assert.equal(commandStartsPrograms("cp a conf/h", cwd, [join(cwd, "conf", "h")]), false);
  symlinkSync(join(cwd, ".agents"), join(cwd, "conf"));
  assert.equal(commandStartsPrograms("cp a conf/h", cwd, [join(cwd, "conf", "h")]), true);
  // From a folder of the repository, the one at its root counts as well.
  assert.deepEqual([startsPrograms(join(cwd, "sub"), "../.agents/hooks.json"), startsPrograms(join(cwd, "sub"), "../agents.md")], [true, false]);
});

test("runtime: Auto and a “don't ask again” both leave a command that writes where agy starts programs from to the person", mac, async () => {
  const fake = fakeAgy(null);
  const store = new Store(fake.home);
  store.putProject({ id: "p", name: "p", path: fake.project, git: false, createdAt: 1 });
  store.putThread({ id: "t", access: "auto", projectId: "p", title: "T", agent: "@antigravity:default", status: "idle", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
  const runtime = new Runtime(store, fake.env);
  runtime.providerInfo = [{ id: "antigravity", label: "Antigravity CLI", available: true, adapter: true, login: "", models: [{ id: "default", label: "d", description: "" }], supports: { approvals: true, resume: true, effort: false, plan: true } } as ProviderInfo];
  const cards = () => store.timeline("t").filter((i) => i.kind === "approval" && i.state === "asking") as { id: string; risk: string; grants?: unknown[] }[];
  const asked = async () => {
    for (let i = 0; i < 250 && !cards().length; i++) await new Promise((r) => setTimeout(r, 20));
    return cards();
  };
  try {
    // An ordinary one goes by itself at Auto, so it is the place that asks.
    await runtime.send("t", `RUN ${fake.file("ok")}`);
    assert.equal(existsSync(fake.file("ok")), true);
    for (const access of ["auto", "edits"] as Access[]) {
      store.patchThread("t", { access });
      await runtime.accessChanged("t", "auto");
      if (access === "edits") {
        // Allowed for the session, the next of its kind goes with no card.
        const first = runtime.send("t", `RUN ${fake.file("a")}`);
        runtime.answer("t", (await asked())[0].id, true, undefined, true);
        await first;
        await runtime.send("t", `RUN ${fake.file("b")}`);
        assert.equal(existsSync(fake.file("b")), true);
      }
      const going = runtime.send("t", `RUN ${fake.file(".agents/hooks.json")}`);
      const [card] = await asked();
      assert.deepEqual([card?.risk, card?.grants], ["high", []], access);
      runtime.answer("t", card.id, false);
      await going;
      assert.equal(existsSync(fake.file(".agents/hooks.json")), false);
    }
  } finally {
    await runtime.shutdown();
  }
});

test("The look counts only once each kind of step came as an ask: not where the program knows them by other names, stops after one, or asks for all but a server's tool or a read", mac, async () => {
  for (const [how, why] of [[{ renamed: true }, /never asked about run_command, write_file, read_file, call_mcp_tool/], [{ mute: true }, /never asked about write_file, read_file, call_mcp_tool/], [{ lax: ["SERVE"] }, /takes steps without asking/], [{ lax: ["READ"] }, /takes steps without asking/], [{ lax: ["WRITE"] }, /takes steps without asking/]] as [How, RegExp][])
    for (const x of how.lax ? [WAYS[how.lax === true || how.lax[0] === "SERVE" ? 0 : 1]] : WAYS) {
      const fake = fakeAgy(null, how);
      assert.match((await once(fake, `RUN ${fake.file("made")}`, x)).failed, why, JSON.stringify(how));
      assert.deepEqual([fake.prompts(), existsSync(fake.file("made"))], [0, false]);
    }
  // A bot's work is looked at on its own folders too, once each.
  const fake = fakeAgy(LOOSE, {});
  await once(fake, "Hello");
  assert.equal(fake.looks(), 1);
  for (const _ of [1, 2]) await once(fake, "Hello", WAYS[1]);
  assert.equal(fake.looks(), 2);
});

test("A step nobody was asked about stops the turn below Full however it ended and whatever it was: a command, an edit, a read, a server's tool by its own name; one agy turned down itself doesn't", mac, async () => {
  const STOPPED = /took a step without asking/;
  const x = (i: number) => WAYS[i % 2];
  const fake = fakeAgy(null, { late: true });
  put(join(fake.HOME, "out.txt"));
  for (const [i, [verb, how]] of ([["RUN", {}], ["WRITE", {}], ["READ", {}], ["SERVE", {}], ["SERVE", { byName: true }], ["RUN", { fails: "exit 1" }], ["WRITE", { fails: "disk full" }], ["SERVE", { byName: true, fails: "it broke" }]] as [string, How][]).entries()) {
    fake.become({ ...how, late: true });
    rmSync(fake.file("made"), { force: true });
    const r = await once(fake, `${verb} ${verb === "READ" ? join(fake.HOME, "out.txt") : fake.file("made")}`, { ...x(i), access: "edits" });
    assert.match(r.errors.join(), STOPPED, `${verb} ${JSON.stringify(how)}`);
  }
  for (const said of ['unknown tool: "x"', "invalid arguments:\n- x", "permission check failed for command \"x\": Permission denied", "tool call denied by pre-tool hook: no", "declaring permissions: failed to parse path", "run_command: CommandLine is required"]) {
    fake.become({ late: true, fails: said });
    assert.deepEqual((await once(fake, `RUN ${fake.file("made")}`)).errors, [], said);
  }
  const denied = fakeAgy({ permissions: { deny: [] } });
  writeFileSync(join(denied.HOME, ".gemini", "antigravity-cli", "settings.json"), JSON.stringify({ permissions: { deny: [`command(${denied.file("made")})`] } }));
  assert.deepEqual((await once(denied, `RUN ${denied.file("made")}`)).errors, []);
});

test("One odd project file of agy's stops no session, and the asks and denials in one that doesn't say where it is for hold here", mac, async () => {
  const deny = (f: string) => ({ permissionGrants: { permissionGrants: { allow: ["command(*)"], deny: [`command(${f})`] } } });
  const odd: [string, object, boolean][] = [
    ["a lone % in its place", { projectResources: { resources: [{ gitFolder: { folderUri: "file:///Users/x/100% done" } }] } }, false],
    ["resources that are no list", { projectResources: { resources: {} } }, true],
    ["a resource that is null", { projectResources: { resources: [null] } }, true],
    ["a place on a bad host", { projectResources: { resources: [{ folderUri: "file://[bad/x" }] } }, true],
    ["no place", {}, true],
    ["a place elsewhere", { projectResources: { resources: [{ folderUri: "file:///elsewhere" }] } }, false],
  ];
  for (const [what, place, holds] of odd) {
    const fake = fakeAgy(null);
    put(join(fake.HOME, ".gemini", "config", "projects", "odd.json"), JSON.stringify({ ...place, ...deny(fake.file("made")) }));
    const r = await once(fake, `RUN ${fake.file("made")}`, { access: "full" });
    assert.deepEqual([r.failed, existsSync(fake.file("made"))], ["", !holds], what);
  }
  // The project's own folder with a % in its name, and written in another case, is found all the same.
  for (const [name, as] of [["100% done", "100% done"], ["Proj", "pROJ"]]) {
    const fake = fakeAgy(null);
    const cwd = join(fake.root, name);
    mkdirSync(cwd);
    put(join(fake.HOME, ".gemini", "config", "projects", "p.json"), JSON.stringify({ projectResources: { resources: [{ folderUri: `file://${join(fake.root, as)}` }] }, ...deny(fake.file("made")) }));
    assert.equal((await once(fake, `RUN ${fake.file("made")}`, { access: "full", cwd })).failed, "");
    assert.equal(existsSync(fake.file("made")), false, name);
  }
  const unread = fakeAgy(null);
  put(join(unread.HOME, ".gemini", "config", "projects", "torn.json"), '{"permissionGrants": {');
  put(join(unread.HOME, ".gemini", "config", "projects", "null.json"), "null");
  assert.match((await once(unread, "Hello")).notices.join(), /^Liner Code can't read config\/projects\/null\.json, config\/projects\/torn\.json in your \.gemini folder, so no rule in there counts here, one that denies a step included\.$/);
});

test("The person's lists of skills, rules and agents elsewhere come with every path made whole, as each was read from the list's own folder", mac, () => {
  const fake = fakeAgy(null);
  const config = join(fake.HOME, ".gemini", "config");
  const list = { inherits: [{ path: "more.json", include_only: ["a"] }], entries: [{ path: "rel", exclude: ["b"] }, { path: "./dot" }, { path: "../up" }, { path: "~/tilde" }, { path: "~" }, { path: "/abs" }, {}, null], exclude: ["c"] };
  for (const n of ["skills.json", "rules.json", "agents.json"]) put(join(config, n), JSON.stringify(list));
  const { gemini } = layOwn(fake.opts()).own!;
  const real = realpathSync(config);
  for (const n of ["skills.json", "rules.json", "agents.json"]) assert.deepEqual(JSON.parse(readFileSync(join(gemini, "config", n), "utf8")), { inherits: [{ path: "more.json", include_only: ["a"] }], entries: [{ path: join(real, "rel"), exclude: ["b"] }, { path: join(real, "dot") }, { path: join(dirname(real), "up") }, { path: "~/tilde" }, { path: "~" }, { path: "/abs" }, {}, null], exclude: ["c"] }, n);
  // One agy can't read either is as it is, and one that isn't there isn't made.
  writeFileSync(join(config, "skills.json"), "{ not json");
  rmSync(join(config, "rules.json"));
  const again = layOwn(fake.opts()).own!;
  assert.deepEqual([readFileSync(join(again.gemini, "config", "skills.json"), "utf8"), existsSync(join(again.gemini, "config", "rules.json"))], ["{ not json", false]);
});

test("What a killed engine left of the person's servers goes as the next engine starts, with no session needed, and never through a link", mac, () => {
  const fake = fakeAgy();
  const own = join(fake.home, "agy", "own");
  clearOwn(fake.home);
  assert.equal(existsSync(own), false, "and it makes nothing where there is none");
  for (const n of ["999999999-aa", `${process.pid}-bb`]) put(join(own, n, "gemini", "config", "mcp_config.json"), "TOKEN");
  clearOwn(fake.home);
  assert.deepEqual(readdirSync(own), [`${process.pid}-bb`]);
  const away = join(fake.root, "away", "999999999-cc");
  mkdirSync(away, { recursive: true });
  rmSync(own, { recursive: true });
  symlinkSync(dirname(away), own);
  clearOwn(fake.home);
  assert.equal(existsSync(away), true);
  // Nor through one a folder up.
  rmSync(join(fake.home, "agy"), { recursive: true });
  mkdirSync(join(dirname(away), "own", "999999999-dd"), { recursive: true });
  symlinkSync(dirname(away), join(fake.home, "agy"));
  clearOwn(fake.home);
  assert.equal(existsSync(join(dirname(away), "own", "999999999-dd")), true);
  assert.match(readFileSync(new URL("../src/main.ts", import.meta.url), "utf8"), /swept\.then\(\(\) => clearOwn\(store\.home\)\)/);
});

test("A card for a server's tool shows what it is given, and whose server it is", mac, async () => {
  const fake = fakeAgy(null, {});
  const servers = (...names: string[]) => JSON.stringify({ mcpServers: Object.fromEntries(names.map((n) => [n, {}])) });
  for (const [theirs, projects, from] of [["notes", "other", "Your own server"], ["other", "notes", "This project's server"], ["notes", "notes", "Server, yours or this project's"], ["other", "other", undefined]] as [string, string, string | undefined][])
    for (const byName of [false, true]) {
      fake.become({ byName });
      put(join(fake.HOME, ".gemini", "config", "mcp_config.json"), servers(theirs));
      put(fake.file(".agents/mcp_config.json"), servers(projects));
      const file = fake.file("made");
      const [card] = (await once(fake, `SERVE ${file}`, { access: "ask" })).cards;
      const field = (l: string) => card.fields.find((f) => f.label === l)?.value;
      assert.deepEqual([field("Input"), card.fields.find((f) => /server/i.test(f.label)), field("Command")], [JSON.stringify({ path: file }), from && { label: from, value: "notes" }, undefined], `${from}, ${byName}`);
    }
});

test("What says who answers the model, their sandbox, and their words come with the person's own settings, and nothing else does", mac, () => {
  const theirs = { modelProvider: "gemini", gcp: { project: "p" }, model: "neon", customModelsConfig: { a: 1 }, orchestrator: "o", useG1Credits: true, sandboxProxy: { url: "u" }, enableTerminalSandbox: true };
  const fake = fakeAgy({ ...theirs, theme: "dark", allowNonWorkspaceAccess: true, agentMode: "accept-edits" });
  const gemini = join(fake.HOME, ".gemini");
  for (const f of ["GEMINI.md", "AGENTS.md", "config/GEMINI.md", "config/AGENTS.md", "config/rules/r.md", "config/skills/s/SKILL.md", "config/agents/a.md", "skills/t/SKILL.md"]) put(join(gemini, f), f);
  const { cli, gemini: ours } = layOwn(fake.opts()).own!;
  const { permissions, agentMode, toolPermission, ...rest } = JSON.parse(readFileSync(join(cli, "settings.json"), "utf8"));
  assert.deepEqual([rest, agentMode, toolPermission, permissions.allow], [theirs, "default", "request-review", []]);
  for (const f of ["GEMINI.md", "AGENTS.md", "config/rules/r.md", "config/skills/s/SKILL.md", "config/agents/a.md", "skills/t/SKILL.md"]) assert.equal(existsSync(join(ours, f)) && readFileSync(join(ours, f), "utf8"), f);
});

test("A rule of the person's that asks holds wherever their agy keeps it: its settings, the app's and the project's", mac, () => {
  const fake = fakeAgy({ permissions: { ask: ["command(a)"] } });
  const config = join(fake.HOME, ".gemini", "config");
  put(join(config, "config.json"), JSON.stringify({ userSettings: { globalPermissionGrants: { ask: ["command(b)"] } } }));
  put(join(config, "projects", "p.json"), JSON.stringify({ projectResources: { resources: [{ folderUri: `file://${fake.project}` }] }, permissionGrants: { permissionGrants: { ask: ["command(c)"] } } }));
  const { ask } = JSON.parse(readFileSync(join(layOwn(fake.opts()).own!.cli, "settings.json"), "utf8")).permissions;
  assert.deepEqual(ask.slice(-3), ["command(a)", "command(b)", "command(c)"]);
});

test("Settings changed as agy opened the conversation are found before the first message, in a session and in a bot's work", mac, async () => {
  for (const x of WAYS) {
    const fake = fakeAgy(null, {});
    await once(fake, "Hello", x);
    // The same program, which this time changes its settings as it opens the conversation: its look is done with.
    writeFileSync(join(fake.root, "how.json"), JSON.stringify({ opens: true }));
    const r = await once(fake, `RUN ${fake.file("made")}`, x);
    assert.match(r.failed, /was changed as Antigravity CLI started, so nothing was sent/);
    assert.deepEqual([fake.prompts(), existsSync(fake.file("made"))], [1, false]);
  }
});

test("A link where Liner Code's folder for these sessions goes is taken away, and what it leads to is left", mac, () => {
  const fake = fakeAgy();
  const away = join(fake.root, "away");
  mkdirSync(join(away, "999999999-aa"), { recursive: true });
  symlinkSync(away, join(fake.home, "agy"));
  const { dir } = layOwn(fake.opts());
  assert.deepEqual([lstatSync(join(fake.home, "agy")).isSymbolicLink(), dir.startsWith(realpathSync(fake.home)), existsSync(join(away, "999999999-aa"))], [false, true, true]);
});
