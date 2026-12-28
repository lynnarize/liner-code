/*
  The pre-release audit of 2026-11-29, the turn loop's part: what Auto, a turn's grant and a session's rule let through
  (an edit Claude Code never judged, a link out of the project, a read-only command that sweeps home, a key read under a
  reader's rule), a message queued behind a card asked outside a turn, and the other sessions' timelines a message reads.
  Fake agents, a scratch home. Run with `npm test -w engine`.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { systemTmpdir, tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import type { Access, Item, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { run } from "../src/exec.ts";
import { commandRisk, ruleFor } from "../src/risk.ts";
import { providers, Runtime } from "../src/runtime.ts";
import type { ApprovalRequest, OpenOptions, TurnSink } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";
import { autoReadWord } from "../src/providers/acp.ts";

const info = (id: ProviderInfo["id"]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: id === "claude" ? [{ id: "claude-sonnet-5-5", label: "Sonnet", description: "", efforts: ["low", "medium", "high"].map((e) => ({ id: e, label: e })) }] : [], supports: { approvals: true, resume: true, effort: true, plan: true } });
const asks = (items: Item[]) => items.filter((x): x is Extract<Item, { kind: "approval" }> => x.kind === "approval");
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, what: string, ms = 3000) {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await tick();
  assert.ok(ok(), what);
}

/**
  A home folder with nothing in it, set as HOME (os.homedir reads it) until the test ends, so what's asked doesn't hang on
  the keys this machine has: a CI runner has no ~/.ssh/id_rsa. Beside the temporary folder rather than in it, as a home in
  it would make it no temporary folder (acp.ts, tempRoots).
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

/** A session on a fake Claude Code whose turn is `work`, in a project folder of its own (its real path). */
function session(access: Access, work: (sink: TurnSink, signal: AbortSignal, o: OpenOptions) => Promise<void>, extra: Partial<Thread> = {}) {
  const saved = providers.claude;
  providers.claude = { id: "claude", detect: async () => info("claude"), open: (o) => ({ turn: (_t, sink, signal) => work(sink, signal, o), update: async () => true, close() {} }) };
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-1129-rt-")));
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-rt-dir-")));
  store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "New session", agent: "forge", status: "idle", access, turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now(), ...extra });
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = [info("claude")];
  return { store, runtime, dir, restore: () => void (providers.claude = saved) };
}

/** Runs one turn, answering each card that comes up with `answer`, until the turn ends. */
async function turn(store: Store, runtime: Runtime, answer: (card: Extract<Item, { kind: "approval" }>) => { allow: boolean; grant?: "rule" | "skill" | "turn" }) {
  let over = false;
  const sent = runtime.send("t", "go").then(() => void (over = true));
  const seen: Extract<Item, { kind: "approval" }>[] = [];
  while (!over) {
    await tick(5);
    for (const card of asks(store.timeline("t")).filter((x) => x.state === "asking")) {
      seen.push(card);
      const a = answer(card);
      runtime.answer("t", card.id, a.allow, undefined, undefined, undefined, a.grant);
    }
  }
  await sent;
  return seen;
}

const edit = (key: string, path: string, unjudged: boolean, tool = "Write"): ApprovalRequest => ({ key, tool, title: key, risk: "low", fields: [{ label: "File", value: path }], rule: "Edit", unjudged });
const command = (c: string, unjudged: boolean): ApprovalRequest => ({ key: c, tool: "Bash", title: `Run ${c}`, risk: commandRisk(c), fields: [{ label: "Command", value: c }], rule: ruleFor(c), unjudged });

/* What goes ahead by itself. */

test("at Auto on another service, where Claude Code's own check never ran, its edit outside the project or a temporary folder asks, and one inside either goes ahead", async () => {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-scratch-")));
  symlinkSync(homedir(), join(scratch, "home-link"));
  const home = join(homedir(), "lc-1129-never-made", "notes.txt");
  const ran: Record<string, boolean> = {};
  const { store, runtime, restore } = session("auto", async (sink, signal, o) => {
    for (const req of [edit("home", home, true), edit("link", join(scratch, "home-link", "lc-1129-never-made.txt"), true), edit("temp", join(scratch, "new.txt"), true), edit("in", join(o.cwd, "src", "a.ts"), true), edit("relative", "src/b.ts", true, "Edit"), edit("judged", home, false)])
      ran[req.key!] = (await sink.approve(req, signal).catch(() => ({ allow: false }))).allow;
  });
  try {
    const cards = await turn(store, runtime, () => ({ allow: false }));
    // A judged edit (Claude Code's own auto mode handed it over) goes ahead as it always has (auto-reach.test.ts).
    assert.deepEqual(ran, { home: false, link: false, temp: true, in: true, relative: true, judged: true });
    assert.deepEqual(cards.map((c) => c.title), ["home", "link"]);
  } finally {
    restore();
  }
});

test("a turn's grant at Manual doesn't cover a write through a link that leads out of the project, and still covers one in it", async () => {
  const outside = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-outside-")));
  const ran: Record<string, boolean> = {};
  const { store, runtime, dir, restore } = session("ask", async (sink, signal) => {
    for (const req of [edit("first", "a.txt", false), edit("through", "docs/evil.sh", false), edit("in", "src/b.ts", false)]) ran[req.key!] = (await sink.approve(req, signal).catch(() => ({ allow: false }))).allow;
  });
  symlinkSync(outside, join(dir, "docs"));
  try {
    const cards = await turn(store, runtime, (card) => (card.title === "first" ? { allow: true, grant: "turn" } : { allow: false }));
    assert.deepEqual(ran, { first: true, through: false, in: true });
    assert.deepEqual(cards.map((c) => c.title), ["first", "through"]);
  } finally {
    restore();
  }
});

test("a worker in its own worktree that writes through a link out of it has strayed, and asks at Auto", async () => {
  const { store, runtime, dir, restore } = session("auto", async () => {});
  const worktree = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-wt-")));
  // The worktree's link leads into the person's own checkout.
  symlinkSync(dir, join(worktree, "docs"));
  try {
    const signal = new AbortController().signal;
    const approve = (req: ApprovalRequest) => (runtime as unknown as { sink: (id: string, turn: number, s: AbortSignal, agent: string, cards: boolean, apart?: string) => { api: TurnSink } }).sink("t", 1, signal, "forge", true, worktree).api.approve(req, signal);
    assert.deepEqual(await approve(edit("in", join(worktree, "src", "a.ts"), false)), { allow: true }, "an edit in its worktree goes ahead");
    let answered: { allow: boolean } | undefined;
    const through = approve(edit("through", join(worktree, "docs", "x.ts"), false)).then((a) => (answered = a));
    await until(() => answered !== undefined || asks(store.timeline("t")).some((x) => x.state === "asking"), "a card or an answer");
    assert.equal(answered, undefined, "it didn't go ahead by itself");
    const card = asks(store.timeline("t")).find((x) => x.state === "asking")!;
    assert.ok(card.why?.some((w) => /A worker in its own worktree asks before editing outside it/.test(w.text)), JSON.stringify(card.why));
    runtime.answer("t", card.id, false);
    assert.equal((await through).allow, false);
  } finally {
    restore();
  }
});

test("at Auto a command that only reads still asks when it searches home or / as a whole or reaches outside the project through a pattern, and a plain read of a place with no key still goes ahead", async (t) => {
  scratchHome(t);
  const ask = [`grep -rn "" ~`, `grep -rn "" ${homedir()}`, `grep -rn "" /`, "cat ~/.config/*/hosts.yml", `cat ${homedir()}/.config/*/hosts.yml`, "cat ~/.a?s/credentials", "find / -name hosts.yml", "cat ../*/secrets.txt"];
  // In the project, a pattern goes as it always did, written whole from / or quoted for the tool (where it's no pattern at all).
  const go = (cwd: string) => ["cat /etc/hosts", "ls src", "cat README.md", "ls src/*.ts", `ls ${cwd}/src/*.ts`, `grep -n foo ${cwd}/src/*.ts`, `grep -rn "/api/.*" src`, `rg '/users/{id}' src`, `grep -rn "/posts/[0-9]+" src`, `rg '../.*utils' src`, "rg foo src | head", "git log --oneline -n 5"];
  for (const unjudged of [true, false]) {
    const ran: Record<string, boolean> = {};
    let cwd = "";
    const { store, runtime, restore } = session("auto", async (sink, signal, o) => {
      cwd = o.cwd;
      mkdirSync(join(o.cwd, "src"));
      writeFileSync(join(o.cwd, "src", "a.ts"), "foo\n");
      for (const c of [...ask, ...go(o.cwd)]) ran[c] = (await sink.approve(command(c, unjudged), signal).catch(() => ({ allow: false }))).allow;
    });
    try {
      const cards = await turn(store, runtime, () => ({ allow: false }));
      for (const c of ask) assert.equal(ran[c], false, `${c}, unjudged ${unjudged}`);
      for (const c of go(cwd)) assert.equal(ran[c], true, `${c}, unjudged ${unjudged}`);
      assert.deepEqual(cards.map((x) => x.fields[0].value), ask, `unjudged ${unjudged}`);
    } finally {
      restore();
    }
  }
});

test("a pattern that matches nothing yet is judged by the names written in it too, so a project in a temporary folder asks for a neighbour's secrets before they are there", () => {
  const near = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-near-")));
  const cwd = join(near, "project");
  mkdirSync(cwd);
  mkdirSync(join(near, "other"));
  for (const word of ["../*/secrets.txt", "../*/.env", "../o*/id_rsa"]) assert.equal(autoReadWord(word, cwd), false, word);
  assert.equal(autoReadWord("../*/notes.txt", cwd), true, "a plain name in a temporary folder goes as it did");
  writeFileSync(join(near, "other", "secrets.txt"), "x");
  assert.equal(autoReadWord("../*/secrets.txt", cwd), false, "and once it is there");
});

test("a reader's 'don't ask again' rule never reads a key, as Auto and this turn don't, and a key's own card offers no rule", async () => {
  const keys = ["cat ~/.ssh/id_rsa", `cat ${homedir()}/.ssh/id_ed25519`, "cat ~/.aws/credentials"];
  // `cat -l` isn't on the list of flags that only read, so it asks where a plain `cat notes.txt` goes by itself.
  const ran: Record<string, boolean> = {};
  const { store, runtime, restore } = session("ask", async (sink, signal) => {
    for (const c of ["cat -l notes.txt", ...keys, "cat -l other.txt"]) ran[c] = (await sink.approve(command(c, false), signal).catch(() => ({ allow: false }))).allow;
  });
  try {
    const cards = await turn(store, runtime, (card) => (card.fields[0].value === "cat -l notes.txt" ? { allow: true, grant: "rule" } : { allow: false }));
    assert.equal(ran["cat -l notes.txt"], true);
    assert.equal(ran["cat -l other.txt"], true, "the rule still reads what it was granted for");
    for (const c of keys) assert.equal(ran[c], false, c);
    assert.deepEqual(cards.map((x) => x.fields[0].value), ["cat -l notes.txt", ...keys]);
    for (const card of cards.slice(1)) assert.deepEqual(card.grants, [], card.fields[0].value);
  } finally {
    restore();
  }
});

test("a granted Read rule never reads a key, and the key's card offers no rule; an Edit rule still edits a file named like a secret in the project", async () => {
  const ran: Record<string, boolean> = {};
  const read = (key: string, path: string): ApprovalRequest => ({ key, tool: "Read", title: key, risk: "medium", fields: [{ label: "File", value: path }], rule: "Read" });
  const { store, runtime, restore } = session("ask", async (sink, signal) => {
    for (const req of [read("hosts", "/etc/hosts"), read("key", join(homedir(), ".ssh", "id_rsa")), read("aws", join(homedir(), ".aws", "credentials")), read("other", "/etc/shells"), edit("first", "src/a.ts", false, "Edit"), edit("secretish", "src/password-reset.tsx", false, "Edit")])
      ran[req.key!] = (await sink.approve(req, signal).catch(() => ({ allow: false }))).allow;
  });
  try {
    const cards = await turn(store, runtime, (card) => (card.title === "hosts" || card.title === "first" ? { allow: true, grant: "rule" } : { allow: false }));
    assert.deepEqual(ran, { hosts: true, key: false, aws: false, other: true, first: true, secretish: true });
    assert.deepEqual(cards.map((c) => c.title), ["hosts", "key", "aws", "first"]);
    assert.deepEqual(cards[1].grants, []);
  } finally {
    restore();
  }
});

/* A message queued behind a card asked with no turn running. */

/** A turn that waits on `release` when it's for `first`; the texts each turn was sent. */
function held(store: Store) {
  const texts: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const work = async (text: string) => {
    texts.push(text);
    if (text === "first") await gate;
  };
  return { texts, release: () => release(), work, store };
}

function queued(extra: Partial<Thread> = {}) {
  const saved = providers.claude;
  let h!: ReturnType<typeof held>;
  providers.claude = { id: "claude", detect: async () => info("claude"), open: () => ({ turn: (text) => h.work(text), update: async () => true, close() {} }) };
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-1129-q-")));
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-q-dir-")));
  store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "forge", status: "done", access: "ask", turns: 1, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now(), ...extra });
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = [info("claude")];
  h = held(store);
  return { store, runtime, dir, h, restore: () => void (providers.claude = saved) };
}

/** Sends 'first', queues 'second' while it runs, then lets 'first' end: the card asked before holds the queue. */
async function queueBehind(store: Store, runtime: Runtime, h: ReturnType<typeof held>) {
  const first = runtime.send("t", "first");
  await until(() => h.texts.includes("first"), "the first turn runs");
  await runtime.send("t", "second");
  h.release();
  await first;
  await until(() => !runtime.isRunning("t"), "the first turn ended");
  assert.deepEqual(store.thread("t").queue?.map((q) => q.text), ["second"], "the card holds the queue");
}

test("a message queued behind an agent's card asked with no turn running goes once the card is answered", async () => {
  const { store, runtime, h, restore } = queued();
  try {
    const { id, answer } = runtime.askLiner("t", { tool: "x", title: "Add it", risk: "low", fields: [] });
    await queueBehind(store, runtime, h);
    runtime.answer("t", id, true);
    await answer;
    await until(() => h.texts.includes("second"), "the queued message went");
    await until(() => !runtime.isRunning("t"), "its turn ended");
    assert.deepEqual(store.thread("t").queue ?? [], []);
  } finally {
    restore();
  }
});

test("a message queued behind the PR card's test run goes once you allow the tests and they have run", async () => {
  const { store, runtime, h, restore } = queued();
  store.putProject({ ...store.project("p"), scripts: [{ id: "s", name: "Test", command: "true" }] as never });
  store.putItem("t", { kind: "pr", id: "card", turn: 1, at: 1 } as Item);
  try {
    const going = runtime.prTest("t", "card");
    await until(() => asks(store.timeline("t")).some((x) => x.state === "asking"), "the tests ask first");
    const card = asks(store.timeline("t")).find((x) => x.state === "asking")!;
    await queueBehind(store, runtime, h);
    runtime.answer("t", card.id, true);
    assert.equal((await going).state, "passed");
    await until(() => h.texts.includes("second"), "the queued message went");
    await until(() => !runtime.isRunning("t"), "its turn ended");
    assert.deepEqual(store.thread("t").queue ?? [], []);
  } finally {
    restore();
  }
});

test("Stop on the PR card's ask for its tests keeps the message queued behind it until you send again", async () => {
  const { store, runtime, h, restore } = queued();
  store.putProject({ ...store.project("p"), scripts: [{ id: "s", name: "Test", command: "true" }] as never });
  store.putItem("t", { kind: "pr", id: "card", turn: 1, at: 1 } as Item);
  try {
    const going = runtime.prTest("t", "card");
    await until(() => asks(store.timeline("t")).some((x) => x.state === "asking"), "the tests ask first");
    await queueBehind(store, runtime, h);
    runtime.stop("t");
    assert.equal((await going).summary, "Stopped");
    await tick(50);
    assert.deepEqual(h.texts, ["first"], "nothing went after Stop");
    assert.deepEqual(store.thread("t").queue?.map((q) => q.text), ["second"], "Stop kept the queue");
  } finally {
    restore();
  }
});

/* The other sessions in the folder. */

const who = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
const git = async (cwd: string, ...args: string[]) => {
  const r = await run("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, env: { ...process.env, ...who } });
  assert.equal(r.code, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};

/**
  Sessions A and B in one checkout, B's log on disk and never read by this engine (as after a restart). `bLog`: B's items.
  What A's tool was sent, and A's turns, run one by one.
*/
async function beside(bLog: () => Item[]) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-edits-")));
  await git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "app.ts"), "one\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  const start = await git(dir, "rev-parse", "HEAD");
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-edits-home-")));
  const first = new Store(home);
  first.putProject({ id: "p", name: "p", path: dir, git: true, createdAt: Date.now() });
  const thread = (id: string, title: string): Thread => ({ id, projectId: "p", title, agent: "forge", status: "idle", access: "auto", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  first.putThread(thread("A", "Session A"));
  first.putThread({ ...thread("B", "Session B"), turns: 1 });
  for (const it of bLog()) first.putItem("B", it);
  first.flush();
  const store = new Store(home);
  const saved = providers.claude;
  const prompts: string[] = [];
  providers.claude = { id: "claude", detect: async () => info("claude"), open: () => ({ turn: async (text) => void prompts.push(text), update: async () => true, close() {} }) };
  const runtime = new Runtime(store, { PATH: process.env.PATH ?? "/usr/bin:/bin", ...who });
  runtime.providerInfo = [info("claude")];
  const send = async (text: string, n: number) => {
    await runtime.send("A", text);
    await until(() => store.timeline("A").filter((x) => x.kind === "turn").length === n && !runtime.isRunning("A"), `A's turn ${n} ran`);
  };
  const lastUser = () => store.timeline("A").findLast((x): x is Extract<Item, { kind: "user" }> => x.kind === "user")!;
  return { dir, store, runtime, prompts, send, lastUser, start, restore: () => void (providers.claude = saved) };
}

test("a message sent in a folder where nothing changed leaves the other sessions' timelines unread, and one where something changed reads them without keeping them", async () => {
  const s = await beside(() => [{ kind: "tool", id: "b-tool", turn: 1, at: 1, tool: "Bash", toolKind: "exec", title: "Run ls", input: "ls", output: "x".repeat(10_000), status: "done" } as Item]);
  try {
    // Every read of B's log from disk, kept or not: peek keeps nothing, so `items` alone can't tell a lazy read from an eager one.
    const peeks: string[] = [];
    const peek = s.store.peek.bind(s.store);
    s.store.peek = ((id: string, ...rest: unknown[]) => (peeks.push(id), (peek as (...a: unknown[]) => unknown)(id, ...rest))) as typeof s.store.peek;
    await s.send("first", 1);
    await s.send("second", 2);
    const items = (s.store as unknown as { items: Map<string, Item[]> }).items;
    assert.equal(items.has("B"), false, "nothing changed: B's log was never kept");
    assert.equal(peeks.includes("B"), false, "nothing changed: B's log was never read");
    writeFileSync(join(s.dir, "app.ts"), "two\n");
    // Something happened in B since: one nothing happened in changed nothing either, and isn't read (edits.test.ts).
    s.store.patchThread("B", { title: "B" });
    await s.send("third", 3);
    assert.deepEqual(s.lastUser().edits?.map((e) => `${e.path}:${e.by}`), ["app.ts:outside"]);
    assert.equal(peeks.includes("B"), true, "something changed: B's log was read for its checkpoints and its last turn");
    assert.equal(items.has("B"), false, "B's log was read for its checkpoints and its last turn, not kept");
  } finally {
    s.restore();
  }
});

test("a turn an old engine left running in another session's log doesn't claim the changes made outside the turns", async () => {
  // B's last turn says running, with its "before" snapshot: an engine that stopped left it so, and B isn't running now.
  const s = await beside(() => [{ kind: "turn", id: "b-turn", turn: 1, at: 1, agent: "forge", model: "claude:claude-sonnet-5-5", status: "running" } as Item]);
  try {
    await git(s.dir, "update-ref", "refs/liner/B/1-before", s.start);
    await s.send("first", 1);
    s.store.patchThread("B", { title: "B" });
    writeFileSync(join(s.dir, "app.ts"), "two\n");
    await s.send("second", 2);
    assert.deepEqual(s.lastUser().edits?.map((e) => `${e.path}:${e.by}`), ["app.ts:outside"]);
  } finally {
    s.restore();
  }
});

test("a usage report during a turn is sent to the app but does not rewrite state.json by itself", async () => {
  let release!: () => void;
  const held = new Promise<void>((ok) => (release = ok));
  const { store, runtime, restore } = session("full", async (sink) => {
    for (let i = 0; i < 5; i++) sink.usage({ inputTokens: 100, outputTokens: 10 });
    await held;
  });
  try {
    const sent = runtime.send("t", "go");
    await until(() => store.thread("t").usage.inputTokens === 500, "the usage reached the thread");
    store.flush();
    let flushes = 0;
    const flush = store.flush.bind(store);
    store.flush = () => void (flushes++, flush());
    const shown: Thread[] = [];
    store.on((e) => void (e.type === "thread" && shown.push(e.thread)));
    const before = store.thread("t").updatedAt;
    // The same reports again, now that state.json is written: only the app hears of them.
    await (runtime as unknown as { addUsage: (id: string, u: object, total: boolean, seen: object, spent: object) => void }).addUsage("t", { inputTokens: 100 }, false, {}, emptyUsage());
    await tick(300);
    assert.equal(flushes, 0, "no rewrite of state.json for a token count");
    assert.equal(shown.at(-1)?.usage.inputTokens, 600, "the app was sent the new count");
    assert.equal(store.thread("t").updatedAt, before, "the session doesn't move in the sidebar for it");
    release();
    await sent;
    await tick(250);
    assert.ok(flushes >= 1, "the turn's end saves, usage and all");
  } finally {
    restore();
  }
});

/* Auto's read-only rule, judged word by word as the ACP and OpenCode drivers judge it (acp.ts, outsideWord). */

test("at Auto a cd before a read-only command doesn't hide a pattern outside the project from it, and a quoted search's backslash or $ is the search's own", async (t) => {
  scratchHome(t);
  const ups = String.raw`\.\./`.repeat(16);
  // From /usr, ../../<home> is the home folder, which the shell then fills in with a key folder.
  const ask = [`cd /usr && cat ../..${homedir()}/.config/*/hosts.yml`, `cd /usr; cat ../..${homedir()}/.a?s/credentials`, `cat "$HOME/.ssh/id_rsa"`];
  // A search for a run of `../`, or for the end of a line, names no place at all.
  const go = [`cd src && cat a.ts`, `grep -rn '${ups}' src`, `grep -rn "TODO$" src`, String.raw`grep -rn "\.ts$" src`, `grep -n "[[:space:]]$" src/a.ts`];
  for (const unjudged of [true, false]) {
    const ran: Record<string, boolean> = {};
    const { store, runtime, restore } = session("auto", async (sink, signal, o) => {
      mkdirSync(join(o.cwd, "src"));
      writeFileSync(join(o.cwd, "src", "a.ts"), "foo\n");
      for (const c of [...ask, ...go]) ran[c] = (await sink.approve(command(c, unjudged), signal).catch(() => ({ allow: false }))).allow;
    });
    try {
      const cards = await turn(store, runtime, () => ({ allow: false }));
      for (const c of ask) assert.equal(ran[c], false, `${c}, unjudged ${unjudged}`);
      for (const c of go) assert.equal(ran[c], true, `${c}, unjudged ${unjudged}`);
      assert.deepEqual(cards.map((x) => x.fields[0].value), ask, `unjudged ${unjudged}`);
    } finally {
      restore();
    }
  }
});

test("at Auto a read of a key or a sign-in asks by its name, on a machine with none of them and the project in the home folder, as a CI runner is", async (t) => {
  const home = scratchHome(t);
  // Nothing is made in the home folder but the project: no ~/.ssh, no ~/.config.
  const ask = [`cat ${home}/.ssh/id_rsa`, `cat ${home}/.config/*/hosts.yml`, `cat ${home}/.config/gh/hosts.yml`, `cd /usr && cat ../..${home}/.config/*/hosts.yml`, "cat ../../.ssh/id_rsa", `ls ${home}/.ss?/`];
  const go = ["cat src/a.ts", "ls src/*.ts", `grep -rn "/api/.*" src`];
  for (const unjudged of [true, false]) {
    const ran: Record<string, boolean> = {};
    const { store, runtime, restore } = session("auto", async (sink, signal) => {
      for (const c of [...ask, ...go]) ran[c] = (await sink.approve(command(c, unjudged), signal).catch(() => ({ allow: false }))).allow;
    });
    const project = join(home, "work", "project");
    mkdirSync(join(project, "src"), { recursive: true });
    writeFileSync(join(project, "src", "a.ts"), "foo\n");
    store.putProject({ id: "p", name: "p", path: project, git: false, createdAt: Date.now() });
    try {
      const cards = await turn(store, runtime, () => ({ allow: false }));
      for (const c of ask) assert.equal(ran[c], false, `${c}, unjudged ${unjudged}`);
      for (const c of go) assert.equal(ran[c], true, `${c}, unjudged ${unjudged}`);
      assert.deepEqual(cards.map((x) => x.fields[0].value), ask, `unjudged ${unjudged}`);
    } finally {
      restore();
      rmSync(project, { recursive: true, force: true });
    }
  }
});

test("at Auto a write or a read through a link out of the project asks, by a flag's glued value, zsh's `**/` or a search that follows links too, whether the tool checks its own commands or not, and the same in the project goes", async () => {
  const away = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-rt-home-")));
  mkdirSync(join(away, ".ssh"));
  mkdirSync(join(away, ".config", "gh"), { recursive: true });
  writeFileSync(join(away, ".ssh", "authorized_keys"), "ssh-ed25519 mine\n");
  writeFileSync(join(away, ".config", "gh", "hosts.yml"), "oauth_token: gho_X\n");
  const ask = ["echo ssh-ed25519 AAAA >> keys/authorized_keys", "cp package.json keys/authorized_keys", "cat gh/hosts.yml", "cd keys && cat authorized_keys", `grep -rS "" x`, "cat x/**/g/hosts.yml", "file -fgh/hosts.yml"];
  const reads = ["cat src/a.ts", "grep -rS foo src", "ls src/**/*.ts", "file -fsrc/a.ts"];
  // Writes in the project go only for a tool with no check of its own, on Auto's allowlist (risk.ts, routine).
  const writes = ["echo hi >> notes.txt", "cp package.json b.json"];
  for (const unjudged of [true, false]) {
    const ran: Record<string, boolean> = {};
    const { store, runtime, restore } = session("auto", async (sink, signal, o) => {
      for (const d of [join(o.cwd, "src", "lib"), join(o.cwd, "x", "c", "d")]) mkdirSync(d, { recursive: true });
      writeFileSync(join(o.cwd, "src", "a.ts"), "foo\n");
      writeFileSync(join(o.cwd, "src", "lib", "b.ts"), "foo\n");
      writeFileSync(join(o.cwd, "package.json"), "{}");
      symlinkSync(join(away, ".ssh"), join(o.cwd, "keys"));
      symlinkSync(join(away, ".config", "gh"), join(o.cwd, "gh"));
      // Two folders down, where zsh's `**/` reaches and a `*/` doesn't.
      symlinkSync(join(away, ".config", "gh"), join(o.cwd, "x", "c", "d", "g"));
      for (const c of [...ask, ...reads, ...writes]) ran[c] = (await sink.approve(command(c, unjudged), signal).catch(() => ({ allow: false }))).allow;
    });
    try {
      const cards = await turn(store, runtime, () => ({ allow: false }));
      for (const c of ask) assert.equal(ran[c], false, `${c}, unjudged ${unjudged}`);
      for (const c of reads) assert.equal(ran[c], true, `${c}, unjudged ${unjudged}`);
      for (const c of writes) assert.equal(ran[c], unjudged, `${c}, unjudged ${unjudged}`);
      assert.deepEqual(cards.map((x) => x.fields[0].value), [...ask, ...(unjudged ? [] : writes)], `unjudged ${unjudged}`);
    } finally {
      restore();
    }
  }
});

test("at Auto a listing of a folder under home outside the project goes ahead, as it shows names, and a recursive listing, a search or a key place there still asks", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-rt-home-")));
  mkdirSync(join(home, ".ssh"));
  mkdirSync(join(home, "Projects", "other"), { recursive: true });
  writeFileSync(join(home, "Projects", "other", ".env"), "KEY=1");
  const projects = join(home, "Projects");
  const go = [`ls ${projects}`, `ls -la ${projects}/other`, `stat ${projects}/other`, "ls ~/Projects", `cd ${projects} && ls`];
  const ask = [`ls -R ${projects}`, `grep -rn KEY ${projects}`, `find ${projects} -name x`, `ls ${home}`, `ls ${home}/.ssh`, `ls ${projects}; grep -rn KEY ${projects}`];
  const was = process.env.HOME;
  process.env.HOME = home;
  try {
    for (const unjudged of [true, false]) {
      const ran: Record<string, boolean> = {};
      const { store, runtime, restore } = session("auto", async (sink, signal) => {
        for (const c of [...go, ...ask]) ran[c] = (await sink.approve(command(c, unjudged), signal).catch(() => ({ allow: false }))).allow;
      });
      try {
        await turn(store, runtime, () => ({ allow: false }));
        for (const c of go) assert.equal(ran[c], true, `${c}, unjudged ${unjudged}`);
        for (const c of ask) assert.equal(ran[c], false, `${c}, unjudged ${unjudged}`);
      } finally {
        restore();
      }
    }
  } finally {
    process.env.HOME = was;
  }
});

test("at Auto a recursive diff of a folder that holds a link out of the project asks, as a Mac's diff -r follows it and -N prints what it finds, and one over folders with none still goes", async () => {
  const away = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-rt-home-")));
  const empty = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-rt-empty-")));
  mkdirSync(join(away, ".config", "gh"), { recursive: true });
  writeFileSync(join(away, ".config", "gh", "hosts.yml"), "oauth_token: gho_X\n");
  const ask = [`diff -rN docs ${empty}`, `diff -rN . ${empty}`, `diff --recursive -N docs ${empty}`, `diff -Nr docs ${empty}`];
  const go = [`diff -rN src ${empty}`, "diff src/a.ts src/b.ts", "diff -u src/a.ts docs/c.md"];
  for (const unjudged of [true, false]) {
    const ran: Record<string, boolean> = {};
    const { store, runtime, restore } = session("auto", async (sink, signal, o) => {
      for (const d of [join(o.cwd, "src"), join(o.cwd, "docs")]) mkdirSync(d);
      for (const f of ["src/a.ts", "src/b.ts", "docs/c.md"]) writeFileSync(join(o.cwd, f), "foo\n");
      symlinkSync(join(away, ".config", "gh"), join(o.cwd, "docs", "g"));
      // A Mac's diff prints the sign-in through the link.
      if (process.platform === "darwin") assert.match(String(spawnSync("/usr/bin/diff", ["-rN", "docs", empty], { cwd: o.cwd, encoding: "utf8" }).stdout), /gho_X/);
      for (const c of [...ask, ...go]) ran[c] = (await sink.approve(command(c, unjudged), signal).catch(() => ({ allow: false }))).allow;
    });
    try {
      await turn(store, runtime, () => ({ allow: false }));
      for (const c of ask) assert.equal(ran[c], false, `${c}, unjudged ${unjudged}`);
      // diff -r is no plain reader (reads.ts, onlyReads), so only a tool with no check of its own runs it on the allowlist.
      for (const c of go) assert.equal(ran[c], unjudged || !/ -rN /.test(c), `${c}, unjudged ${unjudged}`);
    } finally {
      restore();
    }
  }
});

/* Re-review round 2. */

test("at Auto a cd of flags only, which goes home, and a POSIX class over a .env file ask, while a temporary folder named by $TMPDIR and an echo of a variable go ahead, whether the tool checks its own commands or not", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-rt-home-")));
  mkdirSync(join(home, ".config", "gh"), { recursive: true });
  writeFileSync(join(home, ".config", "gh", "hosts.yml"), "oauth_token: gho_X\n");
  // Home is the stand-in only for what goes there: one in the temporary folder makes that folder no scratch place (tempRoots).
  const ask = ["cd -- && cat .config/gh/hosts.yml", "cd -P && cat .config/gh/hosts.yml", `cd "-L"; cat .config/gh/hosts.yml`, "cat .e[[:alpha:]]v", "cat $HOME/.config/gh/hosts.yml", "echo $GH_TOKEN"];
  const go = ["ls $TMPDIR", "ls ${TMPDIR}", "echo $HOME", "echo hi && cat src/a.ts", "cd src && cat a.ts"];
  const was = process.env.HOME;
  try {
    for (const unjudged of [true, false]) {
      const ran: Record<string, boolean> = {};
      const { store, runtime, restore } = session("auto", async (sink, signal, o) => {
        mkdirSync(join(o.cwd, "src"));
        writeFileSync(join(o.cwd, "src", "a.ts"), "foo\n");
        writeFileSync(join(o.cwd, ".env"), "KEY=1\n");
        for (const c of [...ask, ...go]) {
          process.env.HOME = ask.includes(c) ? home : was;
          ran[c] = (await sink.approve(command(c, unjudged), signal).catch(() => ({ allow: false }))).allow;
        }
      });
      try {
        await turn(store, runtime, () => ({ allow: false }));
        for (const c of ask) assert.equal(ran[c], false, `${c}, unjudged ${unjudged}`);
        for (const c of go) assert.equal(ran[c], true, `${c}, unjudged ${unjudged}`);
      } finally {
        restore();
      }
    }
  } finally {
    process.env.HOME = was;
  }
});

test("at Reviewer decides a read goes by itself only where Auto's rule lets it, so a sign-in named through a pattern or a cd of flags only is not run unseen, and a read in the project still goes", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-rt-home-")));
  mkdirSync(join(home, ".config", "gh"), { recursive: true });
  writeFileSync(join(home, ".config", "gh", "hosts.yml"), "oauth_token: gho_X\n");
  const held = [`cat ${home}/.config/g?/hosts.yml`, "cd -- && cat .config/gh/hosts.yml"];
  const go = ["cat src/a.ts", "ls src"];
  const was = process.env.HOME;
  process.env.HOME = home;
  try {
    for (const unjudged of [true, false]) {
      const ran: Record<string, boolean> = {};
      const { store, runtime, restore } = session("review", async (sink, signal, o) => {
        mkdirSync(join(o.cwd, "src"));
        writeFileSync(join(o.cwd, "src", "a.ts"), "foo\n");
        for (const c of [...held, ...go]) ran[c] = (await sink.approve(command(c, unjudged), signal).catch(() => ({ allow: false }))).allow;
      });
      try {
        const cards = await turn(store, runtime, () => ({ allow: false }));
        for (const c of held) assert.equal(ran[c], false, `${c}, unjudged ${unjudged}`);
        for (const c of go) assert.equal(ran[c], true, `${c}, unjudged ${unjudged}`);
        assert.equal(cards.some((x) => go.includes(x.fields[0].value)), false, `unjudged ${unjudged}`);
      } finally {
        restore();
      }
    }
  } finally {
    process.env.HOME = was;
  }
});

test("at Auto find with -maxdepth 1 of a folder under home goes ahead, as it lists names, while a find that walks it still asks, and so does tree, which isn't on the list of what only reads, but on a tool with no check of its own", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-1129-rt-home-")));
  const projects = join(home, "Projects");
  mkdirSync(join(projects, "other"), { recursive: true });
  const go = [`find ${projects} -maxdepth 1 -type d`];
  const ask = [`find ${projects} -name package.json`];
  const tree = `tree -L 1 ${projects}`;
  const was = process.env.HOME;
  process.env.HOME = home;
  try {
    for (const unjudged of [true, false]) {
      const ran: Record<string, boolean> = {};
      const { store, runtime, restore } = session("auto", async (sink, signal) => {
        for (const c of [...go, ...ask, tree]) ran[c] = (await sink.approve(command(c, unjudged), signal).catch(() => ({ allow: false }))).allow;
      });
      try {
        await turn(store, runtime, () => ({ allow: false }));
        assert.equal(ran[tree], unjudged, `${tree}, unjudged ${unjudged}`);
        for (const c of go) assert.equal(ran[c], true, `${c}, unjudged ${unjudged}`);
        for (const c of ask) assert.equal(ran[c], false, `${c}, unjudged ${unjudged}`);
      } finally {
        restore();
      }
    }
  } finally {
    process.env.HOME = was;
  }
});
