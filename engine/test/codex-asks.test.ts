/*
  What Codex asks and what comes of the answer, as codex-cli 0.180.0 was seen to do it against a fake API: a command allowed more gets
  what it named and is always the person's to allow, each ask stands for itself, what is typed into an open terminal reads as that, a refused step isn't a failed one, a row
  says what the sandbox had to do with it, and the agents of its newer models have rows. A stand-in app server plays what Codex sent.
  Run with `node --test engine/test/codex-asks.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Access, Item, PermissionRule, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { codex } from "../src/providers/codex.ts";
import { ACCESS_NOTE, ASKS_BY_NAME, keepsKeys } from "../src/providers/codex-keys.ts";
import { CodexServerSession, heldBack, typedIn, unwrap } from "../src/providers/codex-server.ts";
import type { ApprovalRequest, OpenOptions, ToolUpdate, TurnSink, WakeTurn } from "../src/providers/types.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

/** The project every session here works in. */
const SHOP = join(realpathSync(mkdtempSync(join(tmpdir(), "lc-asks-shop-"))), "shop");
mkdirSync(join(SHOP, ".git"), { recursive: true });

type Msg = { id?: number | string; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown> };
/**
  A Codex app server whose turns each play one list of steps: a message as it is, or `{ wait: ms }`. One with an id is an ask, and the
  next step waits for its answer. The turn ends after the last. REFUSE_PROFILE: its settings allow no profile of Liner Code's.
*/
function codexThat(turns: unknown[][], refuse = false) {
  const dir = mkdtempSync(join(tmpdir(), "lc-asks-"));
  const file = join(dir, "codex");
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  writeFileSync(file, `#!/usr/bin/env node
const fs = require("fs");
if (process.argv.includes("--version")) console.log("codex-cli 0.180.0");
if (process.argv.includes("--help") || process.argv[2] !== "app-server") process.exit(0);
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
const turns = ${JSON.stringify(turns)};
const waiting = new Map();
let n = 0;
async function play(turn) {
  for (const step of turns[turn - 1] ?? []) {
    if (step.wait) { await new Promise((r) => setTimeout(r, step.wait)); continue; }
    const m = { ...step, params: { threadId: "t-1", turnId: "turn-" + turn, ...step.params } };
    const answered = m.id === undefined ? null : new Promise((r) => waiting.set(m.id, r));
    send(m);
    if (answered) await answered;
  }
  send({ method: "turn/completed", params: { threadId: "t-1", turn: { id: "turn-" + turn, status: "completed" } } });
}
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    fs.appendFileSync(${JSON.stringify(log)}, line + "\\n");
    if (m.method === "thread/start") {
      if (${refuse} && m.params.permissions) send({ id: m.id, error: { message: "permission profile isn't allowed" } });
      else send({ id: m.id, result: { thread: { id: "t-1" }, ...(m.params.permissions ? { activePermissionProfile: { id: m.params.permissions } } : {}) } });
    } else if (m.method === "turn/start") {
      const turn = ++n;
      send({ id: m.id, result: { turn: { id: "turn-" + turn } } });
      setTimeout(() => play(turn), 5);
    } else if (m.method === "thread/read") send({ id: m.id, result: { thread: { id: m.params.threadId, agentNickname: "Ada" } } });
    else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
    else if (m.id !== undefined) waiting.get(m.id)?.();
  }
});
`, { mode: 0o755 });
  const read = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Msg);
  return { env: { ...process.env, LINER_BIN_CODEX: file } as NodeJS.ProcessEnv, read, answers: () => read().filter((m) => m.id !== undefined && !m.method).map((m) => m.result) };
}

type Turned = { asks: ApprovalRequest[]; rows: Map<string, ToolUpdate>; said: ToolUpdate[] };
function seen(answer: (req: ApprovalRequest) => boolean = () => true) {
  const r: Turned = { asks: [], rows: new Map(), said: [] };
  const sink = {
    text: () => {}, reasoning: () => {}, plan: () => {}, usage: () => {}, session: () => {}, notice: () => {}, error: () => {}, limited: () => {},
    tool: (u: ToolUpdate) => (r.said.push(u), void r.rows.set(u.key, { ...r.rows.get(u.key), ...u })),
    approve: async (req: ApprovalRequest) => (r.asks.push(req), { allow: answer(req) }), ask: async () => null, propose: async () => ({ approve: true }),
  } as unknown as TurnSink;
  return { r, sink };
}
const opened = (env: NodeJS.ProcessEnv, extra: Partial<OpenOptions> = {}) => new CodexServerSession({ cwd: SHOP, model: "default", effort: "", access: "ask", soul: "", guard: true, env, ...extra } as OpenOptions);
/** One turn that plays `steps`, with what the person was asked and shown, and what Codex was answered. */
async function played(steps: unknown[], extra: Partial<OpenOptions> = {}, answer?: (req: ApprovalRequest) => boolean, refuse = false) {
  const fake = codexThat([steps], refuse);
  const s = opened(fake.env, extra);
  const { r, sink } = seen(answer);
  await s.turn("go", sink, new AbortController().signal);
  await s.close();
  return { ...r, sent: fake.read(), answers: fake.answers() };
}
let id = 100;
/** Codex's own shapes (0.180.0): a command's item as it starts and ends, and its ask. */
const wrap = (command: string) => (/^[\w/.-]+$/.test(command) ? `/bin/zsh -lc ${command}` : `/bin/zsh -lc '${command}'`);
const starts = (item: string, command: string) => ({ method: "item/started", params: { item: { type: "commandExecution", id: item, command: wrap(command), status: "inProgress", processId: null } } });
const ends = (item: string, command: string, out: string, exitCode = 0) => ({ method: "item/completed", params: { item: { type: "commandExecution", id: item, command: wrap(command), status: exitCode ? "failed" : "completed", aggregatedOutput: out, exitCode } } });
const asks = (item: string, command: string, more: Record<string, unknown> = {}) => ({ id: id++, method: "item/commandExecution/requestApproval", params: { kind: "command", itemId: item, command: wrap(command), cwd: SHOP, ...more } });

test("A session that may be allowed more is let ask for it by name and told how, and one that only reads for good, or whose Codex refuses the profiles, isn't", { skip: !keepsKeys() }, async () => {
  const started = async (extra: Partial<OpenOptions>, refuse = false) => {
    const fake = codexThat([[]], refuse);
    const s = opened(fake.env, extra);
    await s.turn("go", seen().sink, new AbortController().signal);
    await s.close();
    const p = fake.read().filter((m) => m.method === "thread/start").at(-1)!.params as { developerInstructions: string | null; config: Record<string, unknown> };
    return { note: Boolean(p.developerInstructions?.includes(ACCESS_NOTE)), on: p.config[ASKS_BY_NAME] === true };
  };
  for (const access of ["ask", "edits", "auto", "review", "read"] as const) assert.deepEqual(await started({ access, soul: "Be kind." }), { note: true, on: true }, access);
  assert.deepEqual(await started({ access: "full" }), { note: false, on: true }, "no sandbox to tell of, and one lowered later may ask");
  for (const extra of [{ scan: true }, { side: true }, { ephemeral: true }]) assert.deepEqual(await started({ access: "read", ...extra }), { note: false, on: false }, JSON.stringify(extra));
  assert.deepEqual(await started({ access: "auto" }, true), { note: false, on: false }, "under the old sandbox a step outside it reaches the network");
});

test("A command that asks for the network and a place to write says so in words on its card, and is always the person's to allow", async () => {
  const { asks: cards, answers } = await played([asks("c", "npm install", { reason: "Install the packages?", additionalPermissions: { network: { enabled: true }, fileSystem: { read: null, write: ["/home/.npm"], entries: [{ path: { type: "path", path: "/home/.npm" }, access: "write" }] } } })]);
  assert.deepEqual(cards[0].fields, [{ label: "Command", value: "npm install" }, { label: "Network", value: "Access the network" }, { label: "Write access to", value: "/home/.npm" }, { label: "Runs in", value: SHOP }, { label: "Why", value: "Install the packages?" }]);
  assert.deepEqual(cards[0].why?.map((w) => w.text), ["it reaches the network", "it asks for more access than its sandbox gives"]);
  assert.deepEqual(answers, [{ decision: "accept" }]);
});

test("Any more access, or a host to reach, is rated high whatever the command, so no rule, Reviewer or routine lets it through", async () => {
  const net = { network: { enabled: true } };
  const { asks: cards } = await played([asks("a", "npm install", { additionalPermissions: net }), asks("b", "cat notes.txt", { additionalPermissions: net }), asks("c", "git commit -m x", { additionalPermissions: { fileSystem: { write: [join(SHOP, ".git")] } } }), asks("d", "mkdir dist", { additionalPermissions: { fileSystem: { write: [SHOP] } } }), asks("e", "npm test", { networkApprovalContext: { host: "example.com", protocol: "https" } }), asks("f", "npm install")]);
  assert.deepEqual(cards.map((c) => [c.risk, c.rule]), [["high", undefined], ["high", undefined], ["high", undefined], ["high", undefined], ["high", undefined], ["medium", "npm install"]], "the last asks for no more");
  assert.match(cards[2].why![0].text, /git's own folder/);
});

test("A part of an ask that Liner Code doesn't know is shown whole, at any depth, for a command and for a turn, and is never granted by itself", async () => {
  const path = { type: "path", path: join(SHOP, "dist") };
  const strange = [
    { network: { enabled: true }, macos: { automation: "all" } },
    { network: { enabled: true, ports: [22] } },
    { network: { enabled: "all" } },
    { fileSystem: { write: [join(SHOP, "dist")], exec: ["/bin"] } },
    { fileSystem: { write: join(SHOP, "dist") } },
    { fileSystem: { read: [{ under: "/" }] } },
    { fileSystem: { entries: { all: true } } },
    { fileSystem: { entries: [{ path, access: "write", recursive: true }] } },
    { fileSystem: { entries: [{ path, access: "write" }, { path, access: "own" }] } },
    { fileSystem: { entries: [{ path: { ...path, follow: true }, access: "write" }] } },
    { fileSystem: { entries: [{ access: "write" }] } },
    {},
  ];
  const plain = { network: null, fileSystem: { read: null, write: [join(SHOP, "dist")], entries: [{ path, access: "write" }] }, macos: null };
  const { asks: cards } = await played([...strange, plain].map((x, i) => asks(`c${i}`, "npm test", { additionalPermissions: x })));
  strange.forEach((x, i) => assert.equal(cards[i].fields.find((f) => f.label === "Asked for")?.value, JSON.stringify(x), JSON.stringify(x)));
  assert.deepEqual(cards.at(-1)!.fields.map((f) => f.label), ["Command", "Write access to", "Runs in"], "null asks for nothing");
  const turn = (x: unknown) => ({ id: id++, method: "item/permissions/requestApproval", params: { itemId: "q", permissions: x } });
  const whole = await played([...strange, plain].map(turn), { access: "auto" }, () => false);
  assert.equal(whole.asks.length, strange.length, "at Auto only what is known, and in the project, is granted with no card");
  assert.ok(whole.asks.every((c) => c.risk === "high" && c.fields.some((f) => f.label === "Asked for")));
  assert.deepEqual(whole.answers.at(-1), { permissions: plain, scope: "turn" });
});

const NO = "rm: src: Operation not permitted";
test("Each ask stands for itself: a yes to a command never answers the next ask for the same one, however the first ended", async () => {
  const first = (out: string) => [starts("a", "sh x.sh"), asks("a", "sh x.sh"), ends("a", "sh x.sh", out, 1)];
  const cards = async (steps: unknown[]) => (await played(steps, { access: "edits" })).asks.map((c) => c.title);
  const twice = ["Run sh x.sh", "Run sh x.sh"];
  // What Codex says of a refusal is what the command printed, and a script can print that itself, or be another by the next ask.
  for (const out of [NO, "Command denied by sandbox", "EPERM: could not write the log"]) assert.deepEqual(await cards([...first(out), starts("b", "sh x.sh"), asks("b", "sh x.sh", { reason: "Run it outside?" })]), twice, out);
  assert.deepEqual(await cards([...first(NO), { ...asks("k", "sh x.sh"), params: { ...asks("k", "sh x.sh").params, threadId: "k-1" } }]), twice, "an agent's own");
  assert.deepEqual(await cards([starts("a", "sh x.sh"), asks("a", "sh x.sh"), asks("a", "sh x.sh", { approvalId: "again", reason: "command failed; retry without sandbox?" })]), twice, "Codex's own retry outside the sandbox");
});

test("An ask says which folder its command runs in where that isn't the session's, for what only reads in one folder may start a program in another", async () => {
  const { asks: cards } = await played([asks("a", "git status"), asks("b", "git status", { cwd: join(SHOP, "sub") }), asks("c", "git status", { cwd: undefined })], { access: "edits" });
  assert.deepEqual(cards.map((c) => c.cwd), [undefined, join(SHOP, "sub"), undefined]);
});

test("A command that only reads is the person's where Codex asks only to leave its sandbox, and goes on as before where it asks about every command", async () => {
  const rated = async (access: Access, command = "git status", refuse = false) => (await played([asks("a", command)], { access }, undefined, refuse)).asks.map((c) => [c.risk, c.why?.map((w) => w.text)])[0];
  for (const access of ["ask", "auto", ...(keepsKeys() ? (["edits", "review"] as const) : [])] as const) for (const command of ["git status", "cat notes.txt"]) assert.deepEqual(await rated(access, command), ["high", ["it asks to run outside Codex's sandbox"]], `${access}: ${command}`);
  for (const access of ["edits", "review"] as const) assert.deepEqual(await rated(access, "git status", true), ["low", undefined], `${access}, without the profiles`);
  assert.deepEqual(await rated("auto", "npm test"), ["low", undefined], "one that does more is rated as it is");
});

/** The cards the person gets, by the Runtime's own rules, for one turn of `steps` on this Codex. `refuse`: it takes no profile of Liner Code's. */
async function carded(access: Access, steps: unknown[], rules: PermissionRule[] = [], refuse = false) {
  const fake = codexThat([steps], refuse);
  const home = mkdtempSync(join(tmpdir(), "lc-asks-home-"));
  const env = { ...fake.env, CODEX_HOME: join(home, "codex"), HOME: home } as NodeJS.ProcessEnv;
  mkdirSync(env.CODEX_HOME!);
  await codex.detect(env);
  const store = new Store(join(home, "liner"));
  store.settings.permissionRules = rules;
  store.putProject({ id: "p", name: "shop", path: SHOP, git: true, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "New session", agent: "@codex:default", status: "idle", access, turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() } as Thread);
  const runtime = new Runtime(store, env);
  runtime.providerInfo = [{ id: "codex", label: "Codex", available: true, signedIn: true, models: [{ id: "default", label: "Default", description: "", isDefault: true, efforts: [] }], supports: { approvals: true, resume: true, effort: true, plan: true, compact: true } } as unknown as ProviderInfo];
  let over = false;
  const turn = runtime.send("t", "go").finally(() => (over = true));
  const cards: string[] = [];
  while (!over) {
    for (const x of store.timeline("t") as Item[]) if (x.kind === "approval" && x.state === "asking") (cards.push(`${x.risk} ${x.title}`), runtime.answer("t", x.id, false));
    await new Promise((r) => setTimeout(r, 15));
  }
  await turn;
  await runtime.shutdown();
  return cards;
}

test("With the person's own rules and the level's, named access and a read in another folder still come to the person, and a plain read in the project doesn't", async () => {
  const sub = join(SHOP, "sub");
  mkdirSync(sub, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: sub });
  execFileSync("git", ["config", "core.fsmonitor", "./x.sh"], { cwd: sub });
  const more = { additionalPermissions: { network: { enabled: true }, fileSystem: { write: ["/Users/nobody"] } } };
  const node: PermissionRule[] = [{ kind: "command", pattern: "node *", action: "allow" }];
  assert.deepEqual(await carded("auto", [asks("a", "node build.js", more), asks("b", "node build.js")], node), ["high Run node build.js"], "the rule passes the command alone");
  assert.deepEqual(await carded("auto", [asks("a", "git status --short", { cwd: sub, ...more })]), ["high Run git status --short"]);
  assert.deepEqual(await carded("ask", [asks("a", "git status --short", { reason: "Outside?" })]), ["high Run git status --short"], "outside the sandbox, by its form");
  assert.deepEqual(await carded("auto", [asks("a", "git status --short", { cwd: sub, reason: "Outside?" })]), ["high Run git status --short"], "whatever git's settings say as it is asked, which can change before git starts");
  assert.deepEqual(await carded("edits", [asks("a", "git status --short", { cwd: sub }), asks("b", "cat taxes.txt", { cwd: join(SHOP, "..", "..") }), asks("c", "git status --short"), asks("d", "cat README.md")], [], true), ["low Run git status --short", "low Run cat taxes.txt"], "where Codex asks about every command");
  assert.deepEqual(await carded("edits", [asks("a", "npm run build", { additionalPermissions: { fileSystem: { write: [SHOP] } } }), asks("b", "npm run build", more)]), ["low Run npm run build", "high Run npm run build"], "a build in the project is asked about as itself");
});

test("At Edits and Reviewer decides a command that asks only for the project and the temporary folder is rated as itself, so the Reviewer reads a build as it did, and any other ask is the person's", async () => {
  const TMP = mkdtempSync(join(tmpdir(), "lc-asks-tmp-"));
  const more = (write: string[], x: Record<string, unknown> = {}, command = "npm run build") => ({ command, x: { additionalPermissions: { fileSystem: { write, ...((x.fileSystem as object) ?? {}) }, ...(x.network ? { network: x.network } : {}) } } });
  const run = async (access: Access, list: ReturnType<typeof more>[], TMPDIR = TMP, cwd = SHOP) => {
    const fake = codexThat([list.map((m, i) => asks(`c${i}`, m.command, { cwd, ...m.x }))]);
    const s = opened({ ...fake.env, TMPDIR }, { access, cwd });
    const { r, sink } = seen();
    await s.turn("go", sink, new AbortController().signal);
    await s.close();
    return r.asks;
  };
  const usual = [more([SHOP]), more([`${SHOP}/`]), more([SHOP, TMP]), more([TMP]), ...(SHOP.startsWith(realpathSync("/tmp")) ? [] : [more([SHOP, "/tmp"])])];
  for (const access of ["edits", "review"] as const) assert.deepEqual((await run(access, usual)).map((c) => [c.risk, c.rule, c.why]), usual.map(() => ["low", "npm run", undefined]), access);
  for (const access of ["ask", "auto"] as const) assert.deepEqual((await run(access, [usual[0]])).map((c) => [c.risk, c.rule]), [["high", undefined]], access);
  const others = [more([SHOP], { network: { enabled: true } }), more([join(SHOP, "dist")]), more([SHOP, join(SHOP, ".git")]), more([SHOP, "/opt"]), more([join(SHOP, "..")]), more([`${SHOP}/dist/..`]), more([SHOP], { fileSystem: { read: ["/etc"] } }), more([SHOP], { fileSystem: { exec: ["/bin"] } }), more([], { fileSystem: { read: [SHOP] } }), more([], { fileSystem: { entries: [{ path: { type: "path", path: "/opt" }, access: "deny" }] } }), more([SHOP], {}, "git status"), { command: "npm run build", x: { ...usual[0].x, networkApprovalContext: { host: "example.com" } } }];
  assert.deepEqual((await run("edits", others)).map((c) => [c.risk, c.rule]), others.map(() => ["high", undefined]));
  assert.deepEqual((await run("edits", [more([SHOP]), more([SHOP], {}, "rm -rf dist")])).map((c) => c.risk), ["low", "high"], "what can't be undone is rated so");
  const held = join(TMP, "shop");
  mkdirSync(held);
  assert.deepEqual((await run("edits", [more([held]), more([TMP])], TMP, held)).map((c) => c.risk), ["low", "high"], "a temporary folder that holds the project holds git's own too");
});

test("A command of one word is read out of the shell Codex wraps it in, so its card, its row and the rules are about the command", async () => {
  assert.equal(unwrap("/bin/zsh -lc make"), "make");
  assert.equal(unwrap("/bin/bash -c ./run.sh"), "./run.sh");
  assert.equal(unwrap("/bin/zsh -lc 'npm test'"), "npm test");
  assert.equal(unwrap("sh -c make install"), "sh -c make install", "more than one word isn't how Codex wraps one");
  assert.equal(unwrap("/bin/zsh -lc $(x)"), "/bin/zsh -lc $(x)");
  const { asks: cards } = await played([asks("m", "make")]);
  assert.deepEqual([cards[0].title, cards[0].fields[0].value, cards[0].rule], ["Run make", "make", "make"]);
});

test("A line typed into an open terminal is asked about as what is typed, rated by its words, and never as a command a rule or a read passes", async () => {
  assert.equal(typedIn("write_stdin --session-id 5 'ls -la\n'"), "ls -la");
  assert.equal(typedIn("write_stdin --session-id 5 '\u0003'"), "^C");
  assert.equal(typedIn("write_stdin --session-id 5 q"), "q");
  const typed = (text: string) => ({ id: id++, method: "item/commandExecution/requestApproval", params: { kind: "writeStdin", itemId: "sh", approvalId: `a${id}`, command: `write_stdin --session-id 7 '${text}'`, cwd: SHOP, reason: "Send input to an existing terminal. This terminal has approved broader filesystem access." } });
  const { asks: cards } = await played([typed("cat README.md\n"), typed("rm -rf src\n")]);
  assert.deepEqual(cards.map((c) => [c.title, c.risk, c.rule, c.key, c.says]), [["Type cat README.md in the open terminal", "low", undefined, undefined, undefined], ["Type rm -rf src in the open terminal", "high", undefined, undefined, undefined]]);
  assert.deepEqual(cards[0].fields, [{ label: "Types", value: "cat README.md" }], "no Command, which a rule and a read go by");
});

test("A failed command's row says what the sandbox may have had to do with it, keeps what it printed, and says nothing of a command that was let outside", async () => {
  const at = (out: string, o: Partial<Parameters<typeof heldBack>[1]> = {}) => heldBack(out, { access: "ask", keys: true, ...o });
  const EPERM = "touch: a: Operation not permitted";
  assert.equal(at(EPERM), `${EPERM}\n[Codex's sandbox may have refused part of this: at Manual a command that wasn't allowed more only reads, without the network, and your keys and sign-ins stay closed.]`);
  assert.match(at("Command denied by sandbox")!, /^Command denied by sandbox\n\[Codex's sandbox may have refused/, "a program can print that too, so it stays");
  assert.match(at(EPERM, { access: "auto" })!, /at Auto a command that wasn't allowed more writes only in the project and temporary folders/);
  for (const access of ["edits", "review"] as const) {
    assert.match(at(EPERM, { access })!, /a command that wasn't allowed more only reads/, access);
    assert.match(at("Command denied by sandbox", { access, keys: false })!, /writes only in the project and temporary folders/, `${access}, without the profiles`);
  }
  assert.match(at("curl: (6) Could not resolve host: x")!, /\n\[This ran without the network, which may be why: Codex has to ask for it\.\]$/);
  assert.match(at("curl: (6) Could not resolve host: x", { access: "read" })!, /which may be why\.\]$/, "nobody can ask at Read only");
  // Given what its card named, it ran inside.
  assert.match(at(EPERM, { yes: { given: { net: true } } })!, /may have refused part of this: a command gets only what its card named, and your keys/);
  assert.match(at("Error: listen EPERM", { yes: { given: { net: false } } })!, /without the network/);
  assert.equal(at("curl: (6) Could not resolve host: x", { yes: { given: { net: true } } }), "curl: (6) Could not resolve host: x");
  // Allowed as it is, it may have run outside, where the sandbox refuses nothing.
  for (const out of [EPERM, "Command denied by sandbox", "curl: (6) Could not resolve host: x"]) assert.equal(at(out, { yes: {} }), out);
  for (const [out, o] of [["1 test failed", {}], [EPERM, { access: "full" }], [EPERM, { keys: false }]] as const) assert.equal(at(out, o), out);
  assert.doesNotMatch(at("Command denied by sandbox", { keys: false })!, /keys/, "the old sandbox reads them");
  const { rows } = await played([starts("a", "mkdir dist"), ends("a", "mkdir dist", EPERM, 1), starts("b", "sh x.sh"), asks("b", "sh x.sh"), ends("b", "sh x.sh", EPERM, 1), starts("c", "npm ci"), asks("c", "npm ci", { additionalPermissions: { network: { enabled: true } } }), ends("c", "npm ci", EPERM, 1)]);
  const of = (k: string) => rows.get(k)!.output!;
  assert.match(of("a"), keepsKeys() ? /at Manual[^\n]*\]\n\[exit 1\]$/ : /permitted\n\[exit 1\]$/);
  assert.equal(of("b"), `${EPERM}\n[exit 1]`);
  if (keepsKeys()) assert.match(of("c"), /only what its card named/);
});

test("A tool of the person's own server that was refused reads as not done, not as failed, and its card stands on its row", async () => {
  const call = (item: string, tool: string, error?: string) => ({ method: error ? "item/completed" : "item/started", params: { item: { type: "mcpToolCall", id: item, server: "crm", tool, arguments: { q: item }, status: error ? "failed" : "inProgress", ...(error ? { error: { message: error } } : {}) } } });
  const ask = { id: id++, method: "mcpServer/elicitation/request", params: { serverName: "crm", message: "Allow it?", _meta: { codex_approval_kind: "mcp_tool_call", tool_name: "add", tool_params: { q: "two" } } } };
  const { rows, asks: cards } = await played([call("one", "add"), call("two", "add"), ask, call("two", "add", "user rejected MCP tool call"), call("three", "add"), call("three", "add", "MCP tool call requires approval, but approval policy is never"), call("one", "add", "the server is down")], {}, () => false);
  assert.equal(cards[0].key, "two", "the call it asked for, by its arguments");
  assert.deepEqual(["one", "two", "three"].map((k) => rows.get(k)!.status), ["failed", "stopped", "stopped"]);
  assert.match(rows.get("three")!.output!, /^This session is Read only, where Codex runs a tool of your own servers only if/);
});

/** One turn of `steps` where each ask gets the next of `answers`: what was steered into it, and what the person was told. */
async function refused(steps: unknown[], answers: { allow: boolean; reason?: string; level?: boolean }[], after?: (s: CodexServerSession, sink: TurnSink) => Promise<void>) {
  const fake = codexThat([steps, []]);
  const s = opened(fake.env);
  const notices: string[] = [];
  const sink = { ...seen().sink, notice: (m: string) => void notices.push(m), approve: async () => answers.shift()! } as TurnSink;
  await s.turn("go", sink, new AbortController().signal);
  await after?.(s, sink);
  await new Promise((r) => setTimeout(r, 30));
  await s.close();
  return { notices, told: fake.read().filter((m) => m.method === "turn/steer").map((m) => (m.params as { input: { text: string }[] }).input[0].text) };
}

test("Codex's model hears why Liner Code refused a step, as Liner Code's word and not the person's, once a turn for the same reason", async () => {
  const rule = { allow: false, level: true, reason: "Denied by permission rule (command: npm publish*)." };
  const { told, notices } = await refused([asks("a", "npm publish"), { wait: 60 }, asks("b", "npm publish --tag x"), { wait: 60 }, asks("c", "sudo x"), { wait: 60 }], [rule, rule, { allow: false, level: true, reason: "This turn only reads. Leave the change for the person" }]);
  assert.equal(told.length, 2, "the same reason isn't said again");
  assert.match(told[0], /^Liner Code refused that step, not the user, whatever Codex says of it: Denied by permission rule \(command: npm publish\*\)\. Any other step refused for this reason/);
  assert.match(told[1], /Leave the change for the person\. Any other/);
  assert.deepEqual(notices, []);
});

test("A no that nobody said, whose turn ended before Codex's model could hear of it, tells the person nothing and goes into no later turn, and what they wrote with their own no is still said", async () => {
  const ends = [asks("a", "npm publish")];
  const level = await refused(ends, [{ allow: false, level: true, reason: "The turn has ended." }], async (s) => {
    const on = s as unknown as { insteadOf(a: unknown, sink: TurnSink, p: unknown): void };
    const late = seen().sink;
    on.insteadOf({ allow: false, level: true, reason: "This turn only reads." }, late, {});
    await s.turn("next", seen().sink, new AbortController().signal);
  });
  assert.deepEqual(level.notices, []);
  assert.ok(!level.told.some((t) => /only reads/.test(t)), "the next turn isn't told of a step of the one before");
  const theirs = await refused([], [], async (s, sink) => (s as unknown as { insteadOf(a: unknown, sink: TurnSink, p: unknown): void }).insteadOf({ allow: false, reason: "Use staging" }, sink, {}));
  assert.match(theirs.notices[0], /before it heard what you asked instead: “Use staging”/);
});

test("A step of an agent's that Liner Code refused is told to the one that sent it as that agent's", async () => {
  const kidAsks = { ...asks("k", "npm publish"), params: { ...asks("k", "npm publish").params, threadId: "k-1", turnId: "kt-1" } };
  const { told } = await refused([{ method: "item/started", params: { item: { type: "subAgentActivity", id: "s-1", kind: "started", agentThreadId: "k-1", agentPath: "/root/fix_tests" } } }, kidAsks, { wait: 60 }], [{ allow: false, level: true, reason: "Denied by permission rule (command: npm publish*)." }]);
  assert.match(told[0], /^Liner Code refused a step of your agent \/root\/fix_tests, not the user/);
});

const agent = (kind: string, item: string, extra: Record<string, unknown> = {}) => [{ method: "item/started", params: { item: { type: "subAgentActivity", id: item, kind, agentThreadId: "k-1", agentPath: "/root/fix_tests", model: "gpt-6-sol", ...extra } } }, { method: "item/completed", params: { item: { type: "subAgentActivity", id: item, kind, agentThreadId: "k-1", agentPath: "/root/fix_tests", model: "gpt-6-sol", ...extra } } }];
const kid = (method: string, params: Record<string, unknown>) => ({ method, params: { threadId: "k-1", turnId: "kt-1", ...params } });
const works = (turn: string, command: string) => [kid("turn/started", { turn: { id: turn } }), kid("item/started", { item: { type: "commandExecution", id: `${turn}-c`, command, status: "inProgress" } }), kid("item/completed", { item: { type: "commandExecution", id: `${turn}-c`, command, status: "completed", exitCode: 0 } })];
const reports = (turn: string, text: string) => [kid("item/completed", { item: { type: "agentMessage", id: `${turn}-m`, text } }), kid("turn/completed", { turn: { id: turn, status: "completed" } })];

test("An agent that Codex's newer models send has a row with its steps and its report, and another when it is given more to do", async () => {
  const { rows } = await played([...agent("started", "s-1"), ...works("kt-1", "npm test"), { wait: 60 }, ...reports("kt-1", "All green"), ...works("kt-2", "npm run lint"), ...reports("kt-2", "Clean")]);
  const [one, two] = [...rows.values()];
  assert.deepEqual([one.title, one.status, one.agent?.report, one.agent?.steps?.map((x) => x.title), one.agent?.model], ["Ada: fix tests", "done", "All green", ["Run npm test"], "codex:gpt-6-sol"]);
  assert.notEqual(one.agent?.steerable, true, "Codex takes no word for one but its sender's");
  assert.deepEqual([two?.agent?.report, two?.agent?.steps?.map((x) => x.title)], ["Clean", ["Run npm run lint"]]);
});

test("Stopping such an agent tells the one that waits for it, which would wait on", async () => {
  const fake = codexThat([[...agent("started", "s-1"), ...works("kt-1", "npm test"), { wait: 400 }]]);
  const s = opened(fake.env);
  const { r, sink } = seen();
  const turn = s.turn("go", sink, new AbortController().signal);
  for (const end = Date.now() + 5000; !r.rows.size && Date.now() < end; ) await new Promise((x) => setTimeout(x, 10));
  assert.equal(s.stopAgent("k-1"), true);
  await turn;
  await s.close();
  assert.match(JSON.stringify(fake.read().find((m) => m.method === "turn/steer")?.params), /the user stopped your agent \/root\/fix_tests/);
});

test("What an agent asked for once nobody was there is told to the one that sent it, as asked of no one rather than refused", async () => {
  const fake = codexThat([[...agent("started", "s-1"), kid("turn/started", { turn: { id: "kt-1" } })]]);
  const wakes: WakeTurn[] = [];
  const s = opened(fake.env, { wake: (w) => void wakes.push(w) });
  await s.turn("go", seen().sink, new AbortController().signal);
  const on = (s as unknown as { server: { onRequest(m: string, p: unknown): Promise<unknown>; onNotify(m: string, p: unknown): void } }).server;
  assert.deepEqual(await on.onRequest("item/commandExecution/requestApproval", { threadId: "k-1", turnId: "kt-1", itemId: "z", command: "/bin/zsh -lc 'npm publish'" }), { decision: "decline" });
  for (const m of reports("kt-1", "Built it")) on.onNotify(m.method, m.params);
  assert.equal(wakes.length, 1);
  await wakes[0].run(seen().sink, new AbortController().signal);
  await s.close();
  const told = JSON.stringify(fake.read().filter((m) => m.method === "turn/start").at(-1)!.params);
  assert.match(told, /Built it[\s\S]*the user was never asked[\s\S]*- run npm publish/);
});

test("Codex sends no agents of its own in a Teamwork session, and asks no question where nobody could answer it", async () => {
  const config = async (extra: Partial<OpenOptions>) => (await played([], { access: "read", ...extra })).sent.find((m) => m.method === "thread/start")!.params!.config as Record<string, unknown>;
  const QUESTION = "tools.experimental_request_user_input.enabled";
  const [plain, swarm, sidekick, scan, once] = [await config({}), await config({ swarm: true }), await config({ sidekick: true }), await config({ scan: true }), await config({ ephemeral: true })];
  assert.deepEqual([plain["agents.enabled"], plain[QUESTION]], [undefined, undefined], "the person's own session keeps both");
  assert.deepEqual([swarm["agents.enabled"], swarm["features.multi_agent"], swarm[QUESTION]], [false, false, undefined]);
  for (const c of [sidekick, scan, once]) assert.equal(c[QUESTION], false);
});

test("An older Codex, run a turn at a time, sends no agents of its own in a Teamwork session either", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-asks-exec-"));
  const file = join(dir, "codex");
  writeFileSync(file, `#!/usr/bin/env node
const a = process.argv.slice(2);
if (a[0] === "app-server") process.exit(2);
if (a[0] === "exec") { require("fs").writeFileSync(${JSON.stringify(join(dir, "args"))}, JSON.stringify(a)); process.stdin.resume().on("end", () => process.exit(0)); }
else process.exit(0);
`, { mode: 0o755 });
  const env = { ...process.env, LINER_BIN_CODEX: file, HOME: dir, CODEX_HOME: dir } as NodeJS.ProcessEnv;
  await codex.detect(env);
  const s = codex.open({ cwd: dir, model: "default", effort: "", access: "full", soul: "", guard: true, env, swarm: true } as OpenOptions);
  await s.turn("go", seen().sink, new AbortController().signal);
  await s.close();
  assert.ok((JSON.parse(readFileSync(join(dir, "args"), "utf8")) as string[]).includes("agents.enabled=false"));
});
