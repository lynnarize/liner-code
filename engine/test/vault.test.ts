/*
  Vault (engine/src/vault.ts, vault-box.ts): what is kept and how, who gets a secret, asking for one, and that no answer, event, file
  or log line carries a value back. Run with `node --test engine/test/vault.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { inspect } from "node:util";
import { emptyUsage, type Item, type ProviderId, type ProviderInfo, type Thread, vaultNameProblem } from "../../contracts/src/index.ts";
import { keyPlace } from "../src/providers/acp.ts";
import { keyPlaces } from "../src/providers/codex-keys.ts";
import type { OpenOptions, Provider } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { guardLog, Vault } from "../src/vault.ts";
import { Box } from "../src/vault-box.ts";
import { Hider } from "../src/vault-hide.ts";
import { secretsFrom } from "../src/exec.ts";

const VALUE = "zq81-value-that-is-secret";
const KEY = { key: randomBytes(32).toString("base64") };
const info = (id: ProviderInfo["id"]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: [], supports: { approvals: true, resume: true, effort: true, plan: true } }) as ProviderInfo;

/** An engine's store, runtime and Vault in a folder of its own, with a tool that keeps what each session was opened with. `live`: it takes a secret in its running process, and can't let go of one there ("all": it can). */
function engine(o: { live?: boolean | "all"; home?: string; handed?: { key?: string; why?: string }; off?: string } = {}) {
  const home = o.home ?? mkdtempSync(join(tmpdir(), "lc-vault-"));
  const store = new Store(home);
  for (const id of ["p", "q"]) if (!store.projects.some((p) => p.id === id)) store.putProject({ id, name: id === "p" ? "foreshore" : "site", path: home, git: false, createdAt: 1 });
  const runtime = new Runtime(store, { PATH: process.env.PATH });
  runtime.providerInfo = [info("claude"), info("codex"), info("cursor")];
  const vault = new Vault(store, { handed: o.handed ?? KEY, ...(o.off ? { off: o.off } : {}) });
  vault.host = runtime;
  vault.watch(runtime.keys);
  runtime.vault = vault;
  const opened: OpenOptions[] = [];
  const turns: { text: string; run?: () => Promise<void> }[] = [];
  const closed: OpenOptions[] = [];
  let next: (() => Promise<void>) | undefined;
  const make = (id: ProviderId): Provider => ({
    id,
    detect: async () => info(id),
    open: (x: OpenOptions) => {
      opened.push(x);
      return {
        turn: async (text, sink) => {
          sink.session("s1");
          turns.push({ text });
          const work = next;
          next = undefined;
          await work?.();
          sink.text("Done.");
        },
        ...(o.live ? { secrets: async (vars: Record<string, string>) => (o.live !== "all" && Object.keys(x.secrets ?? {}).some((n) => !(n in vars)) ? false : ((x.secrets = vars), true)) } : {}),
        close: () => void closed.push(x),
      };
    },
  });
  const saved = { claude: providers.claude, codex: providers.codex };
  providers.claude = make("claude");
  providers.codex = make("codex");
  const add = (id: string, over: Partial<Thread> = {}) => store.putThread({ id, projectId: "p", title: "Add the payment test", agent: "@claude:claude-opus-5-5", status: "idle", access: "auto", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...over });
  return { home, store, runtime, vault, opened, closed, turns, add, inTurn: (work: () => Promise<void>) => void (next = work), done: () => (runtime.shutdown(), Object.assign(providers, saved)) };
}
const asks = (store: Store, id = "t") => store.timeline(id).filter((x): x is Extract<Item, { kind: "approval" }> => x.kind === "approval");
const until = async (ok: () => unknown) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(ok());
};

test("Vault's file is one sealed piece only this account can read, with no name or value in it, and it opens again with its key", () => {
  const e = engine();
  try {
    e.vault.add({ name: "STRIPE_TEST_KEY", value: VALUE, projects: ["p"] });
    const file = join(e.home, "vault", "vault.json");
    const text = readFileSync(file, "utf8");
    assert.ok(!text.includes("STRIPE") && !text.includes(VALUE) && !text.includes(Buffer.from(VALUE).toString("base64").slice(0, 12)));
    if (process.platform !== "win32") assert.deepEqual([statSync(file).mode & 0o777, statSync(join(e.home, "vault")).mode & 0o777], [0o600, 0o700]);
    assert.deepEqual(readdirSync(join(e.home, "vault")), ["vault.json"], "no key beside it when the shell keeps the key");
    assert.equal(new Vault(new Store(e.home), { handed: KEY }).view().entries[0].name, "STRIPE_TEST_KEY");
  } finally {
    e.done();
  }
});

test("a Vault that can't be opened is never written over, and starting over sets it aside", () => {
  const e = engine();
  try {
    e.vault.add({ name: "A_KEY", value: VALUE });
    const file = join(e.home, "vault", "vault.json");
    const was = readFileSync(file, "utf8");
    const other = new Vault(new Store(e.home), { handed: { key: randomBytes(32).toString("base64") } });
    assert.equal(other.view().locked, true);
    assert.throws(() => other.add({ name: "B_KEY", value: "other-value" }), /can't be opened/);
    assert.equal(readFileSync(file, "utf8"), was);
    // An agent that edits the file by hand gets the same: it doesn't open.
    writeFileSync(file, was.replace(/.(?="})/, "A"));
    assert.equal(new Vault(new Store(e.home), { handed: KEY }).view().locked, true);
    writeFileSync(file, was);
    other.startOver();
    assert.equal(other.view().locked, undefined);
    assert.ok(!existsSync(file) && readdirSync(join(e.home, "vault")).some((f) => f.includes("set-aside")));
  } finally {
    e.done();
  }
});

test("with no keychain nothing is kept, and on a server there is no Vault", () => {
  for (const o of [{ handed: { why: "This computer has no keychain." } }, { off: "Secrets stay on your own computer." }]) {
    const e = engine(o);
    try {
      assert.equal(e.vault.view().keeper, "off");
      assert.throws(() => e.vault.add({ name: "A_KEY", value: VALUE }), /keychain|own computer/);
      assert.ok(!existsSync(join(e.home, "vault", "vault.json")));
    } finally {
      e.done();
    }
  }
});

test("no answer of Vault's, no event and no saved file carries a value back", async () => {
  const e = engine();
  const sent: unknown[] = [];
  e.store.on((x) => void sent.push(x));
  try {
    e.runtime.keys.set("anthropic", "anthropic-value-000");
    const said: unknown[] = [e.vault.add({ name: "A_KEY", value: VALUE, projects: ["p"], bots: "all" })];
    const id = e.vault.view().entries[0].id;
    said.push(e.vault.replace({ id, value: `${VALUE}-2` }), e.vault.update({ id, note: "for tests" }), e.vault.spot({ text: `x ${VALUE}-2` }), e.vault.view());
    for (const bad of [() => e.vault.add({ name: "A_KEY", value: `${VALUE}-3`, projects: ["p"] }), () => e.vault.add({ name: "bad name", value: `${VALUE}-4` })]) assert.throws(bad, (x: Error) => (said.push(x.message), true));
    e.store.flush();
    const all = inspect([said, sent], { depth: 20, maxStringLength: null });
    assert.ok(!all.includes("zq81-value") && !all.includes("anthropic-value"));
    assert.deepEqual(e.vault.view().keys.map((k) => [k.label, k.place]), [["Anthropic API key", "tools"]]);
    const files = readdirSync(e.home, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
    assert.ok(!files.some((f) => readFileSync(join(f.parentPath, f.name), "utf8").includes("zq81-value")));
  } finally {
    e.done();
  }
});

test("a secret goes only to sessions in its projects, that you started or that a bot it is allowed for works, after a yes", () => {
  const e = engine();
  try {
    e.vault.add({ name: "FREE", value: "free-value-1", projects: ["p"], bots: ["b1"], ask: "never" });
    e.vault.add({ name: "FIRST", value: "first-value-1", projects: ["p"], bots: "all" });
    const vars = (over: Partial<Thread>, provider = "claude") => e.vault.varsFor({ ...e.add("x", over) }, provider);
    assert.deepEqual([vars({}).vars, vars({}).ask], [{ FREE: "free-value-1" }, ["FIRST"]]);
    assert.deepEqual(vars({ projectId: "q" }).vars, {});
    assert.deepEqual(vars({ work: { botId: "b1", taskId: "k" } }).vars, { FREE: "free-value-1" });
    assert.deepEqual([vars({ work: { botId: "b2", taskId: "k" } }).vars, vars({ work: { botId: "b2", taskId: "k" } }).ask], [{}, ["FIRST"]]);
    for (const [why, over, provider] of [
      ["an app outside started it", { startedBy: { appId: "a", name: "App", kind: "other" } }],
      ["a bot's own chat", { bot: "b1" }],
      ["a side chat", { sideOf: "t" }],
      ["a scan", { security: { kind: "scan" } }],
      ["another computer's session", { remote: { computerId: "c" } }],
      ["a tool nobody checked", {}, "cursor"],
    ] as unknown as [string, Partial<Thread>, string?][]) {
      const got = vars({ startedBy: undefined, bot: undefined, sideOf: undefined, security: undefined, remote: undefined, work: undefined, projectId: "p", ...over }, provider);
      assert.deepEqual([got.vars, got.ask], [{}, []], why);
    }
  } finally {
    e.done();
  }
});

test("a tool is opened with the secrets apart from its environment, told their names, and opened again when they change", async () => {
  const e = engine();
  try {
    e.add("t");
    e.vault.add({ name: "FREE", value: VALUE, note: "for the tests", projects: ["p"], ask: "never" });
    await e.runtime.send("t", "go");
    assert.deepEqual(e.opened[0].secrets, { FREE: VALUE });
    assert.ok(!Object.values(e.opened[0].env).includes(VALUE), "a driver that shares a process must not find it there");
    assert.match(e.opened[0].soul, /\$FREE \(for the tests\)/);
    assert.ok(!e.opened[0].soul.includes(VALUE));
    await e.runtime.send("t", "again");
    assert.equal(e.opened.length, 1, "nothing changed: the same process");
    e.vault.remove({ id: e.vault.view().entries[0].id });
    await e.runtime.send("t", "and again");
    assert.equal(e.opened.length, 2);
    assert.equal(e.opened[1].secrets, undefined);
    assert.equal(e.vault.hide(`still ${VALUE}`), "still •••• FREE", "a value taken away stays hidden while the engine runs");
  } finally {
    e.done();
  }
});

test("an agent asks by name, the person types the value on the card, and the agent hears only that it is there", async () => {
  const e = engine({ live: true });
  try {
    e.add("t");
    let heard = "";
    e.inTurn(async () => {
      const said = e.vault.ask("t", { name: "$HOOK_SECRET", why: "For the last\ntest" });
      await until(() => asks(e.store).length);
      const [a] = asks(e.store);
      assert.deepEqual(a.secret, { name: "HOOK_SECRET", have: false, project: "foreshore", reason: "For the last test" });
      assert.throws(() => e.runtime.answer("t", a.id, true), /on its card/, "a plain Allow gives no secret");
      assert.throws(() => e.vault.answer({ threadId: "t", itemId: a.id, how: "save", value: " " }, a), /Type or paste/);
      e.vault.answer({ threadId: "t", itemId: a.id, how: "save", value: `${VALUE}\n` }, a);
      heard = (await said).text;
    });
    await e.runtime.send("t", "go");
    assert.match(heard, /The person said yes: \$HOOK_SECRET is in the environment/);
    assert.ok(!heard.includes(VALUE));
    assert.deepEqual(e.opened[0].secrets, { HOOK_SECRET: VALUE }, "in the process that was running");
    const [entry] = e.vault.view().entries;
    assert.deepEqual([entry.projects, entry.mine, entry.uses[0].threadId], [["p"], true, "t"]);
    assert.deepEqual([asks(e.store)[0].state, asks(e.store)[0].secret?.how], ["approved", "save"]);
    e.add("t2");
    assert.deepEqual(e.vault.varsFor(e.store.thread("t2"), "claude").vars, { HOOK_SECRET: VALUE }, "asked once for the project");
  } finally {
    e.done();
  }
});

test("a yes for once ends with its turn, is not saved, and its value stays out of the chat", async () => {
  const e = engine({ live: true });
  try {
    e.add("t");
    e.inTurn(async () => {
      const said = e.vault.ask("t", { name: "ONE_TIME" });
      await until(() => asks(e.store).length);
      const [a] = asks(e.store);
      e.vault.answer({ threadId: "t", itemId: a.id, how: "once", value: VALUE }, a);
      await said;
      assert.deepEqual(e.vault.varsFor(e.store.thread("t"), "claude").vars, { ONE_TIME: VALUE });
    });
    await e.runtime.send("t", "go");
    assert.deepEqual(e.vault.varsFor(e.store.thread("t"), "claude").vars, {});
    assert.deepEqual(e.vault.view().entries, []);
    await until(() => e.closed.length === 1);
    assert.equal(e.closed[0], e.opened[0], "the process that had it is gone as the turn ends, with no message needed");
    await e.runtime.send("t", "go on");
    assert.deepEqual([e.opened.length, e.opened[1].secrets], [2, undefined]);
    assert.equal(e.vault.hide(VALUE), "•••• ONE_TIME");
  } finally {
    e.done();
  }
});

test("a turn the tool begins by itself never runs in a process that still holds what a session may no longer have", async () => {
  for (const how of ["a yes for once ended", "a rule was taken away mid-turn"]) {
    const e = engine({ live: true });
    try {
      e.add("t");
      let ran = false;
      let gone = false;
      if (how !== "a yes for once ended") e.vault.add({ name: "KEPT", value: VALUE, projects: ["p"], ask: "never" });
      e.inTurn(async () => {
        if (how === "a yes for once ended") {
          const said = e.vault.ask("t", { name: "ONE_TIME" });
          await until(() => asks(e.store).length);
          e.vault.answer({ threadId: "t", itemId: asks(e.store)[0].id, how: "once", value: VALUE }, asks(e.store)[0]);
          await said;
        } else e.vault.update({ id: e.vault.view().entries[0].id, mine: false });
        assert.deepEqual(Object.values(e.opened[0].secrets ?? {}), [VALUE]);
        // Something it left running ends as the turn does, and it answers about it by itself.
        e.opened[0].wake!({ pending: () => !gone, run: async () => void (ran = true), cancel: () => void (gone = true) });
      });
      await e.runtime.send("t", "go");
      await until(() => e.closed.length === 1);
      assert.deepEqual([ran, gone], [false, true], how);
    } finally {
      e.done();
    }
  }
});

test("a tool that can change its commands' variables as it runs keeps its process, with the secret out of it", async () => {
  const e = engine({ live: "all" });
  try {
    e.add("t");
    e.vault.add({ name: "KEPT", value: VALUE, projects: ["p"], ask: "never" });
    await e.runtime.send("t", "go");
    e.vault.remove({ id: e.vault.view().entries[0].id });
    await until(() => !Object.keys(e.opened[0].secrets ?? {}).length);
    await e.runtime.send("t", "go on");
    assert.deepEqual([e.opened.length, e.closed.length], [1, 0]);
  } finally {
    e.done();
  }
});

test("a tool that can't take it as it runs is started again with it for a turn Liner Code begins, and a yes for once covers that turn", async () => {
  const e = engine();
  try {
    e.add("t");
    let heard = "";
    e.inTurn(async () => {
      const said = e.vault.ask("t", { name: "ONE_TIME" });
      await until(() => asks(e.store).length);
      const [a] = asks(e.store);
      e.vault.answer({ threadId: "t", itemId: a.id, how: "once", value: VALUE }, a);
      heard = (await said).text;
    });
    await e.runtime.send("t", "go");
    await until(() => e.turns.length === 2 && !e.runtime.isRunning("t"));
    assert.match(heard, /from your next turn/);
    assert.equal(e.opened[0].secrets, undefined);
    assert.deepEqual(e.opened[1].secrets, { ONE_TIME: VALUE });
    assert.match(e.turns[1].text, /\$ONE_TIME is in your commands' environment now/);
    assert.deepEqual(e.vault.varsFor(e.store.thread("t"), "claude").vars, {}, "over with that turn");
  } finally {
    e.done();
  }
});

test("a no is a no for the turn, one ask waits at a time, and an app's session or an every-time secret can only be allowed once", async () => {
  const e = engine({ live: true });
  try {
    e.add("t", { startedBy: { appId: "a", name: "App", kind: "other" } } as unknown as Partial<Thread>);
    e.vault.add({ name: "EACH", value: "each-value-1", projects: ["p"], ask: "each" });
    e.inTurn(async () => {
      const said = e.vault.ask("t", { name: "EACH" });
      await until(() => asks(e.store).length);
      assert.match((await e.vault.ask("t", { name: "OTHER" })).text, /one at a time/);
      const [a] = asks(e.store);
      assert.equal(a.secret?.onceOnly, true);
      assert.throws(() => e.vault.answer({ threadId: "t", itemId: a.id, how: "save" }, a), /only be allowed once/);
      e.vault.answer({ threadId: "t", itemId: a.id, how: "no" }, a);
      assert.match((await said).text, /didn't give you EACH/);
      assert.match((await e.vault.ask("t", { name: "EACH" })).text, /Don't ask again/);
      assert.equal(asks(e.store).length, 1);
    });
    await e.runtime.send("t", "go");
  } finally {
    e.done();
  }
});

test("a name a system, a shell or an agent tool reads for itself is refused, from the page and from an agent", async () => {
  for (const n of ["PATH", "NODE_OPTIONS", "DYLD_INSERT_LIBRARIES", "LD_PRELOAD", "BASH_ENV", "GIT_SSH_COMMAND", "HTTPS_PROXY", "LINER_THREAD_ID", "ANTHROPIC_API_KEY", "CLAUDE_CONFIG_DIR", "OPENAI_BASE_URL", "lower", "1ST", "A B", ""]) assert.ok(vaultNameProblem(n), n);
  for (const n of ["STRIPE_TEST_KEY", "GH_TOKEN", "DATABASE_URL", "AWS_SECRET_ACCESS_KEY", "OPENAI_KEY"]) assert.equal(vaultNameProblem(n), undefined, n);
  const e = engine();
  try {
    e.add("t");
    assert.equal((await e.vault.ask("t", { name: "BASH_ENV" })).isError, true);
    assert.equal(asks(e.store).length, 0);
  } finally {
    e.done();
  }
});

test("a build tool's, a debugger's and a config file's own names are refused too, and another provider's key only where the tool reads it itself", async () => {
  for (const n of ["PYTHONBREAKPOINT", "PYTHONUSERBASE", "PERL5DB", "LUA_INIT", "LESSOPEN", "MANPAGER", "CC", "RUSTC", "RUSTC_WORKSPACE_WRAPPER", "MAKEFLAGS", "MAVEN_OPTS", "GRADLE_OPTS", "CLASSPATH", "OPENSSL_CONF", "XDG_CONFIG_HOME", "PIP_INDEX_URL", "UV_INDEX_URL", "KUBECONFIG", "DOCKER_HOST", "AWS_CONFIG_FILE", "AWS_ENDPOINT_URL", "AWS_BEARER_TOKEN_BEDROCK"]) assert.ok(vaultNameProblem(n), n);
  assert.equal(vaultNameProblem("GEMINI_API_KEY"), undefined, "a person's own app may need it");
  const e = engine();
  try {
    e.vault.add({ name: "GEMINI_API_KEY", value: VALUE, projects: ["p"], ask: "never" });
    e.add("t");
    assert.deepEqual(e.vault.varsFor(e.store.thread("t"), "claude").vars, { GEMINI_API_KEY: VALUE });
    assert.deepEqual(e.vault.varsFor(e.store.thread("t"), "hermes"), { vars: {}, print: "", ask: [] }, "Hermes would sign in with it, and keep it from its commands");
  } finally {
    e.done();
  }
});

test("a secret under a name that isn't allowed any more is kept and hidden, said, and given to nothing", () => {
  const e = engine();
  try {
    const old = { id: "sec_old", name: "CC", projects: ["p"], bots: [], mine: true, ask: "never", createdAt: 1, uses: [], ok: [], value: VALUE };
    const box = new Box(e.home, KEY);
    box.write({ entries: [old] });
    const vault = new Vault(e.store, { handed: KEY });
    assert.match(vault.view().entries[0].unusable ?? "", /another name/);
    assert.equal(vault.hide(`x ${VALUE}`), "x •••• CC");
    assert.deepEqual(vault.varsFor(e.add("t"), "claude").vars, {});
    vault.add({ name: "OTHER", value: "another-value-9" });
    assert.deepEqual(new Vault(new Store(e.home), { handed: KEY }).view().entries.map((x) => x.name), ["CC", "OTHER"], "a later save keeps it");
  } finally {
    e.done();
  }
});

test("a damaged key file is said and never replaced, so putting it back opens Vault again", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-vault-"));
  new Box(home).write({ entries: [] });
  const file = join(home, "vault", "vault.key");
  const key = readFileSync(file, "utf8");
  writeFileSync(file, key.slice(0, 20));
  const box = new Box(home);
  assert.deepEqual([box.keeper, readFileSync(file, "utf8")], ["off", key.slice(0, 20)]);
  assert.match(box.why!, /damaged/);
  assert.throws(() => box.write({}), /damaged/);
  writeFileSync(file, key);
  assert.deepEqual(new Box(home).read(), { entries: [] });
});

test("Vault holds a megabyte in all, and what would be more changes nothing", () => {
  const e = engine();
  try {
    const big = randomBytes(24_000).toString("base64");
    for (let i = 0; i < 32; i++) e.vault.add({ name: `BIG_${i}`, value: `${i}:${big.slice(5)}` });
    assert.throws(() => e.vault.add({ name: "MORE", value: `x${big.slice(1)}`.repeat(1) }), /1 MB in all/);
    assert.equal(e.vault.view().entries.length, 32);
  } finally {
    e.done();
  }
});

test("a value that can't be hidden isn't kept, and the refusal says nothing of it", () => {
  const e = engine();
  const ready = Hider.ready;
  try {
    Hider.ready = () => false;
    assert.throws(() => e.vault.add({ name: "A_KEY", value: VALUE }), (x: Error) => /couldn't hide/.test(x.message) && !x.message.includes(VALUE));
    assert.equal(e.vault.view().entries.length, 0);
  } finally {
    Hider.ready = ready;
    e.done();
  }
});

test("two projects can have different values under one name, and one project only one", () => {
  const e = engine();
  try {
    e.vault.add({ name: "API_KEY", value: "value-for-p", projects: ["p"] });
    e.vault.add({ name: "API_KEY", value: "value-for-q", projects: ["q"] });
    assert.throws(() => e.vault.add({ name: "API_KEY", value: "third-value", projects: ["q"] }), /already for site/);
    const first = e.vault.view().entries.find((x) => x.projects.includes("p"))!;
    assert.throws(() => e.vault.update({ id: first.id, projects: ["p", "q"] }), /already for site/);
    assert.deepEqual(e.vault.view().entries.find((x) => x.id === first.id)!.projects, ["p"], "and nothing changed");
  } finally {
    e.done();
  }
});

test("a key caught in a message is saved for that session's project and may be used there at once, and the same value is kept once", () => {
  const e = engine();
  try {
    e.add("t");
    assert.equal(e.vault.add({ name: "STRIPE_LIVE_KEY", value: VALUE, free: true, threadId: "t" }).name, "STRIPE_LIVE_KEY");
    assert.deepEqual(e.vault.varsFor(e.store.thread("t"), "claude").vars, { STRIPE_LIVE_KEY: VALUE });
    assert.equal(e.vault.add({ name: "OTHER_NAME", value: VALUE, free: true, projects: ["q"], ok: true }).name, "STRIPE_LIVE_KEY");
    assert.equal(e.vault.add({ name: "STRIPE_LIVE_KEY", value: "another-value", free: true, threadId: "t" }).name, "STRIPE_LIVE_KEY_2");
  } finally {
    e.done();
  }
});

test("Vault's folder is a key place: Auto asks before a command reads it, and Codex's sandbox closes it", () => {
  assert.equal(keyPlace("/Users/x/.liner-code/vault/vault.json"), true);
  assert.equal(keyPlace("/Users/x/.liner-code/vault"), true);
  assert.ok(Object.keys(keyPlaces({ cwd: "/tmp/p", env: { HOME: "/Users/x" } })).includes("/Users/x/.liner-code/vault"));
});

test("the engine's log prints a known value by its name, in an error too", () => {
  const out: string[] = [];
  const to = { error: (...a: unknown[]) => void out.push(a.join(" ")), warn() {}, log() {} };
  guardLog((s) => s.replaceAll(VALUE, "•••• A"), (x) => inspect(x), to as never);
  to.error("[engine]", new Error(`fetch https://x:${VALUE}@y failed`));
  assert.ok(out[0].includes("•••• A") && !out[0].includes(VALUE));
  // What can't be printed or checked is one fixed line, never what went wrong with it.
  const broken: string[] = [];
  const at = { error: (...a: unknown[]) => void broken.push(a.join(" ")), warn() {}, log() {} };
  guardLog(() => { throw new Error(`bad pattern: ${VALUE}`); }, (x) => inspect(x), at as never);
  at.error("[engine]", new Error("x"));
  assert.ok(!broken[0].includes(VALUE) && broken[0].includes("couldn't check"));
});

test("the shell hands Vault's key over on the engine's stdin, apart from the API keys", () => {
  assert.deepEqual(secretsFrom(JSON.stringify({ token: "t", keys: { anthropic: "k" }, vault: { key: "abc", extra: 1 } })), { token: "t", keys: { anthropic: "k" }, vault: { key: "abc" } });
  assert.equal(secretsFrom('{"token":"t","keys":{}}').vault, undefined);
  // Nothing was ever sealed, so the keychain wasn't asked: said as a yes alone.
  assert.deepEqual(secretsFrom('{"token":"t","keys":{},"vault":{"fresh":true}}').vault, { fresh: true });
  assert.deepEqual(secretsFrom('{"token":"t","keys":{},"vault":{"fresh":"yes"}}').vault, {});
});

test("Vault's first save waits until the shell has kept its key: nothing is written before, a no saves nothing and says why, and the next try asks again", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-vault-"));
  const file = join(home, "vault", "vault.json");
  const store = new Store(home);
  store.putProject({ id: "p", name: "foreshore", path: home, git: false, createdAt: 1 });
  const answers: { key?: string; why?: string }[] = [{ why: "The keychain said no." }, KEY];
  const there: boolean[] = [];
  let release = () => {};
  const vault = new Vault(store, { handed: { fresh: true }, keep: async () => (there.push(existsSync(file)), await new Promise<void>((r) => (release = r)), answers.shift()!) });
  const turn = () => new Promise((r) => setImmediate(r));
  assert.deepEqual([vault.view().keeper, vault.view().why, vault.noTokens(), vault.noApps()], ["keychain", undefined, undefined, undefined], "an empty Vault says it can't be used");
  const add = () => vault.saving(() => vault.add({ name: "STRIPE_TEST_KEY", value: VALUE, projects: ["p"] }));
  // What was typed is looked at first: a mistake never has the keychain ask.
  await assert.rejects(() => vault.saving(() => vault.add({ name: "not a name", value: VALUE })));
  assert.equal(there.length, 0);
  // Said no: nothing is there, in the file or in the list.
  const no = add();
  await turn();
  assert.equal(existsSync(file), false);
  release();
  await assert.rejects(() => no, /The keychain said no\./);
  assert.deepEqual([existsSync(file), vault.view().entries.length], [false, 0]);
  // Two at once ask once, and both are kept.
  const both = [add(), vault.saving(() => vault.logins.add({ site: "localhost:5173", user: "a@b.co", password: "pass-word-1" }))];
  await turn();
  assert.equal(existsSync(file), false, "it is written before its key is kept, so the next launch couldn't open it");
  release();
  await Promise.all(both);
  assert.deepEqual(there, [false, false]);
  const again = new Vault(new Store(home), { handed: KEY }).view();
  assert.deepEqual([again.entries.map((x) => x.name), again.logins.length, again.locked], [["STRIPE_TEST_KEY"], 1, undefined]);
  // Kept now: a later one asks nothing.
  await vault.saving(() => vault.add({ name: "OTHER_KEY", value: `${VALUE}-2`, projects: ["p"] }));
  assert.equal(there.length, 2);
});

test("With no key kept yet, forgetting an account that was never there saves nothing, and a Vault file nobody asked the key of is never written over", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-vault-"));
  let asked = 0;
  const keep = async () => (asked++, KEY);
  new Vault(new Store(home), { handed: { fresh: true }, keep }).keepApps(undefined, [], false);
  assert.equal(existsSync(join(home, "vault", "vault.json")), false);
  new Vault(new Store(home), { handed: KEY }).add({ name: "STRIPE_TEST_KEY", value: VALUE });
  const was = readFileSync(join(home, "vault", "vault.json"), "utf8");
  const vault = new Vault(new Store(home), { handed: { fresh: true }, keep });
  assert.equal(vault.view().locked, true);
  await assert.rejects(() => vault.saving(() => vault.add({ name: "OTHER_KEY", value: VALUE })), /Quit and open Liner Code again/);
  assert.deepEqual([asked, readFileSync(join(home, "vault", "vault.json"), "utf8")], [0, was]);
});

test("The engine asks the shell for Vault's key on its own output as the first secret is saved, and hears the answer on its stdin", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-vault-main-"));
  const token = "vault-token-0123456789abcdef";
  const engine = spawn(process.execPath, [join(import.meta.dirname, "../src/main.ts"), "--port", "0"], { env: { PATH: "/usr/bin:/bin", HOME: home, LINER_HOME: home, LINER_SECRETS: "stdin", LINER_UPDATE_REPO: "" }, stdio: ["pipe", "pipe", "ignore"] });
  let out = "";
  engine.stdout.on("data", (d: Buffer) => (out += d.toString()));
  const ended = new Promise<void>((r) => engine.once("exit", () => r()));
  const said = async (re: RegExp) => { for (let i = 0; i < 400 && !re.test(out); i++) await new Promise((r) => setTimeout(r, 25)); return re.exec(out) ?? assert.fail(`never said ${re}`); };
  try {
    engine.stdin.write(`${JSON.stringify({ token, keys: {}, vault: { fresh: true } })}\n`);
    const port = Number((await said(/LINER_READY \{"port":(\d+)/))[1]);
    const rpc = async (method: string, params: unknown) => (await (await fetch(`http://127.0.0.1:${port}/rpc`, { method: "POST", headers: { "content-type": "application/json", "x-liner-token": token }, body: JSON.stringify({ method, params }) })).json()) as { ok: boolean; error?: string };
    const save = rpc("vault.add", { name: "STRIPE_TEST_KEY", value: VALUE });
    await said(/^LINER_VAULT_KEEP$/m);
    assert.equal(existsSync(join(home, "vault", "vault.json")), false);
    engine.stdin.write(`${JSON.stringify({ vault: KEY })}\n`);
    assert.equal((await save).ok, true);
    assert.equal((new Box(home, KEY).read() as { entries: unknown[] }).entries.length, 1);
    assert.equal(out.match(/LINER_VAULT_KEEP/g)!.length, 1);
    // Its stdin is still what it lives by: the shell gone, it goes.
    engine.stdin.end();
    await Promise.race([ended, new Promise((_, no) => setTimeout(() => no(new Error("it lives on without the shell")), 10_000).unref())]);
  } finally {
    engine.kill("SIGKILL");
  }
});
