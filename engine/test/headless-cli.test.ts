/*
  Liner headless end to end in one process: the daemon (engine/src/headless/daemon.ts) against a fake Mac door, driven by the
  `liner` CLI (cli.ts) as a bot would, with --json. Pairing keeps its files to their owner and never prints a key; with the
  Mac shut down the daemon starts and works from the last config it kept and says so; sessions start at the Mac's access,
  which --access may lower and never raise; the agent limit refuses a run with exit 3; an ask waits for the Mac (exit 2)
  unless the Mac lets the bot answer; Teamwork and Swarm are refused. OpenCode is a script that only says its version.
  Run with `node --test engine/test/headless-cli.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { emptyUsage, type Snapshot, type ComputerConfig } from "../../contracts/src/index.ts";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { opencodeAsset } from "../src/headless/runners.ts";
import { PassThrough } from "node:stream";
import { daemonOf, main, type Io } from "../src/headless/cli.ts";
import { execArg } from "../src/headless/desktop.ts";
import type { Npm } from "../src/headless/runners.ts";
import { startDaemon, type Daemon, type DaemonOptions } from "../src/headless/daemon.ts";
import { readPairing, writeJson } from "../src/headless/home.ts";
import { VERSION } from "../src/version.ts";
import { fakeDoor, until, type FakeDoor } from "./headless-fake-door.ts";

const temp = (n: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-headless-${n}-`)));
const GiB = 1024 ** 3;
const ENDPOINT = { id: "e1", label: "Tide Chat", url: "https://api.example.invalid/v1", protocol: "chat" as const, models: ["tide-1"] };

type Ran = { code: number; out: string[]; err: string[] };
type World = { root: string; home: string; door: FakeDoor; env: NodeJS.ProcessEnv; self: string; daemons: Daemon[]; cli: (...args: string[]) => Promise<Ran>; cliWith: (extra: Partial<Io>, ...args: string[]) => Promise<Ran>; down: () => Promise<void> };

/** `bin: false`: no LINER_BIN_OPENCODE, so the runner is decided and fetched (from `env`'s release) as on a new computer. */
type More = { bin?: boolean; npm?: Npm; pathOpencode?: string; opencode?: string; stallMs?: number; env?: NodeJS.ProcessEnv; now?: () => number; daemon?: Partial<DaemonOptions> };
async function world(name: string, config: Partial<ComputerConfig> = {}, freemem = 8 * GiB, more: More = {}): Promise<World> {
  const root = temp(name);
  const home = join(root, "home");
  const opencode = join(root, "bin", "opencode");
  mkdirSync(join(root, "bin"), { recursive: true });
  writeFileSync(opencode, more.opencode ?? '#!/bin/sh\ncase "$1" in --version) echo "2.4.3";; *) exit 1;; esac\n');
  chmodSync(opencode, 0o755);
  // Other agent tools on PATH, each leaving a mark when anything starts it: headless must start none of them.
  const marks = join(root, "marks");
  mkdirSync(marks);
  mkdirSync(join(root, "tools"));
  for (const tool of ["claude", "codex", "hermes", "cursor-agent", "grok", "agy"]) {
    writeFileSync(join(root, "tools", tool), `#!/bin/sh\ntouch "${marks}/${tool}"\necho "9.9.9"\n`);
    chmodSync(join(root, "tools", tool), 0o755);
  }
  if (more.pathOpencode) {
    writeFileSync(join(root, "tools", "opencode"), more.pathOpencode.replaceAll("$MARKS", marks));
    chmodSync(join(root, "tools", "opencode"), 0o755);
  }
  const env: NodeJS.ProcessEnv = { PATH: `${join(root, "tools")}:/usr/bin:/bin`, HOME: root, LINER_HOME: home, ...(more.bin === false ? {} : { LINER_BIN_OPENCODE: opencode }), ...more.env, XDG_CONFIG_HOME: join(root, "xdg"), XDG_DATA_HOME: join(root, "xdg-data") };
  const door = await fakeDoor({ config: { endpoints: [ENDPOINT], keys: { "endpoint.e1": "sk-test-secret" }, ...config } });
  const daemons: Daemon[] = [];
  // The `liner` npm put in its global prefix's bin, which this PATH doesn't reach (as on a desktop's terminal).
  const self = join(root, "prefix", "bin", "liner");
  mkdirSync(join(root, "prefix", "bin"), { recursive: true });
  writeFileSync(self, "#!/usr/bin/env node\n");
  chmodSync(self, 0o755);
  const io = (out: string[], err: string[]): Io => ({
    self,
    out: (l) => void out.push(l),
    err: (l) => void err.push(l),
    env,
    cwd: root,
    spawnDaemon: (h, o) => void startDaemon({ home: h, env: { ...env }, freemem, ...(o.stallMinutes !== undefined ? { stallMs: o.stallMinutes * 60_000 } : more.stallMs !== undefined ? { stallMs: more.stallMs } : {}), npm: more.npm ?? (async () => ({ code: 1, stderr: "no npm in tests" })), waits: { min: 30, max: 200, gather: 10 }, ...(more.now ? { now: more.now } : {}), ...more.daemon }).then((d) => void daemons.push(d), (e) => console.error(e)),
  });
  const cliWith = async (extra: Partial<Io>, ...args: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await main(args, { ...io(out, err), ...extra });
    return { code, out, err };
  };
  const cli = (...args: string[]) => cliWith({}, ...args);
  return { root, home, door, env, self, daemons, cli, cliWith, down: async () => (await Promise.all(daemons.map((d) => d.quit())), await door.close()) };
}

const lines = (out: string[]) => out.map((l) => JSON.parse(l) as Record<string, unknown>);

test("liner start pairs with the Mac's code, keeps its files to their owner, prints JSON only and never a key", async () => {
  const w = await world("pair");
  try {
    const r = await w.cli("start", "--pair", "ABCD-EFGH", "--to", w.door.url, "--name", "Grok's box", "--json");
    assert.equal(r.code, 0, r.err.join("\n"));
    const said = lines(r.out);
    assert.equal(said.at(-1)?.started, true);
    assert.equal(said.at(-1)?.maxAgents, 3);
    assert.deepEqual(w.door.pairs, [{ code: "ABCD-EFGH", name: "Grok's box" }]);
    const all = [...r.out, ...r.err].join("\n");
    assert.ok(!all.includes(w.door.key) && !all.includes("sk-test-secret"), "no key in what it prints");
    await until(() => w.daemons[0] !== undefined && statSafe(join(w.home, "keys.json")) !== undefined, 5000, "the config");
    assert.equal(statSync(w.home).mode & 0o777, 0o700);
    for (const f of ["pairing.json", "headless.json", "config.json", "keys.json"]) assert.equal(statSync(join(w.home, f)).mode & 0o777, 0o600, f);
    const s = await w.cli("status", "--json");
    assert.equal(s.code, 0);
    assert.ok(!s.out.join("").includes("sk-test-secret") && !s.out.join("").includes(w.door.key));
    assert.equal((await w.cli("start", "--json")).code, 0, "a second start says it runs");
  } finally {
    await w.down();
  }
});

test("liner start pairs with a code in LINER_PAIR_CODE when --pair isn't given, as Liner Code sends it over SSH, kept off the command line", async () => {
  const w = await world("pair-env");
  try {
    const r = await w.cliWith({ env: { ...w.env, LINER_PAIR_CODE: "abcd-efgh" } }, "start", "--to", w.door.url, "--name", "devbox", "--json");
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.deepEqual(w.door.pairs, [{ code: "ABCD-EFGH", name: "devbox" }]);
    assert.equal(readPairing(w.home)?.computerId !== undefined, true);
    // Without it, and with no --pair, a running daemon is only reported.
    const again = await w.cli("start", "--json");
    assert.equal(lines(again.out).at(-1)?.already, true);
  } finally {
    await w.down();
  }
});

const statSafe = (f: string) => {
  try {
    return statSync(f);
  } catch {
    return undefined;
  }
};

/** A world already paired and started once, so config.json and keys.json are kept. */
async function paired(name: string, config: Partial<ComputerConfig> = {}, freemem?: number, more?: More) {
  const w = await world(name, config, freemem, more);
  writeJson(join(w.home, "pairing.json"), { to: w.door.url, computerId: "cmp_test", key: w.door.key, name: "Bot's computer", pairedAt: 1 });
  const r = await w.cli("start", "--json");
  assert.equal(r.code, 0, r.err.join("\n"));
  await until(() => statSafe(join(w.home, "config.json")) !== undefined, 5000, "the config");
  return w;
}

test("With the Mac shut down, liner start works from the last config it kept, and status says the Mac is unreachable", async () => {
  const w = await paired("offline");
  try {
    await w.cli("quit", "--json");
    await Promise.all(w.daemons.splice(0).map((d) => d.done));
    w.door.down = true;
    const r = await w.cli("start", "--json");
    assert.equal(r.code, 0, r.err.join("\n"));
    const s = lines((await w.cli("status", "--json")).out)[0] as { mac: string; note: string; config: { endpoints: { id: string }[] }; providers: { id: string; available: boolean }[] };
    assert.equal(s.mac, "unreachable");
    assert.equal(s.note, "Mac unreachable, working from the last config");
    assert.deepEqual(s.config.endpoints.map((e) => e.id), ["e1"]);
    await until(() => w.daemons[0].store.settings.endpoints?.some((e) => e.id === "e1") === true, 5000, "the endpoint");
    const snap = (await (await fetch(`http://127.0.0.1:${w.daemons[0].port}/rpc`, { method: "POST", headers: { "content-type": "application/json", "x-liner-token": w.daemons[0].token }, body: JSON.stringify({ method: "state.get", params: {} }) })).json()) as { result: Snapshot };
    assert.ok(snap.result.keys.includes("endpoint.e1"), "the key kept on disk is back in memory");
    const text = await w.cli("status");
    assert.ok(text.out.some((l) => /Mac unreachable, working from the last config/.test(l)));
  } finally {
    await w.down();
  }
});

test("Sessions start at the access the Mac set; liner run --access may lower it but never raise it", async () => {
  const w = await paired("access", { access: "auto" });
  try {
    await until(() => w.daemons[0].runners.states.get("opencode")?.state === "ready", 5000, "OpenCode found");
    const higher = await w.cli("run", "--access", "full", "--json", "Fix the tide offset");
    assert.equal(higher.code, 3);
    assert.match(String(lines(higher.out)[0].error), /at most/);
    const lower = await w.cli("run", "--access", "read", "--json", "Read the tide tables");
    assert.equal(lower.code, 0, lower.err.join("\n"));
    const plain = await w.cli("run", "--json", "Fix the tide offset");
    assert.equal(plain.code, 0, plain.err.join("\n"));
    const access = (o: { out: string[] }) => w.daemons[0].store.thread(String(lines(o.out)[0].id)).access;
    assert.equal(access(lower), "read");
    assert.equal(access(plain), "auto");
    assert.equal(lines(plain.out)[0].endpoint, "e1");
  } finally {
    await w.down();
  }
});

test("liner run is refused with exit 3 once the agents free memory allows are running, and for Teamwork or Swarm", async () => {
  const w = await paired("limit", {}, 1.5 * GiB);
  try {
    const d = w.daemons[0];
    assert.equal(d.maxAgents, 1);
    await until(() => d.runners.states.get("opencode")?.state === "ready", 5000, "OpenCode found");
    d.store.putProject({ id: "pr_x", name: "x", path: w.home, git: false, createdAt: 1 });
    d.store.putThread({ id: "th_busy", projectId: "pr_x", title: "Busy", agent: "@opencode.e1:tide-1", status: "running", access: "ask", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
    const r = await w.cli("run", "--json", "One more");
    assert.equal(r.code, 3);
    assert.equal(lines(r.out)[0].code, "BUSY");
    assert.match(String(lines(r.out)[0].error), /the most its free memory allows \(1\)/);
    assert.equal((await w.cli("run", "--swarm", "--json", "Do it all")).code, 3);
    assert.equal((await w.cli("run", "--json", "/swarm build the tide app")).code, 3);
  } finally {
    await w.down();
  }
});

/** A session waiting on an approval, put straight into the daemon's store. */
function asking(d: Daemon, home: string) {
  d.store.putProject({ id: "pr_q", name: "q", path: home, git: false, createdAt: 1 });
  d.store.putThread({ id: "th_ask", projectId: "pr_q", title: "Asks", agent: "@opencode.e1:tide-1", status: "waiting", access: "ask", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
  d.store.putItem("th_ask", { kind: "approval", id: "it_ask", turn: 1, at: 1, tool: "bash", title: "Run npm test", risk: "low", fields: [{ label: "Command", value: "npm test" }], state: "asking" } as never);
}

test("With the bot not let answer, an ask while the Mac is away makes follow exit 2 saying it waits for the Mac, and liner answer is refused", async () => {
  const w = await paired("ask-mac");
  try {
    w.door.down = true;
    const d = w.daemons[0];
    await until(() => d.reporter.pushFails > 0 || d.reporter.pollFails > 0, 5000, "the Mac to be seen away");
    asking(d, w.home);
    const f = await w.cli("follow", "th_ask", "--json");
    assert.equal(f.code, 2);
    const end = lines(f.out).at(-1)!;
    assert.equal(end.type, "end");
    assert.equal(end.botAnswers, false);
    assert.equal(end.mac, "unreachable");
    assert.match(String(end.message), /waits for your Mac, which is unreachable now/);
    const a = await w.cli("answer", "th_ask", "allow", "--json");
    assert.equal(a.code, 3);
    assert.match(String(lines(a.out)[0].error), /answer comes from Liner Code on your Mac/);
    assert.equal((d.store.item("th_ask", "it_ask") as { state?: string }).state, "asking", "left for the Mac");
  } finally {
    await w.down();
  }
});

test("With the bot let answer, follow says how to answer and liner answer reaches the session's ask", async () => {
  const w = await paired("ask-bot", { botAnswers: true });
  try {
    const d = w.daemons[0];
    asking(d, w.home);
    const f = await w.cli("follow", "th_ask", "--json");
    assert.equal(f.code, 2);
    assert.match(String(lines(f.out).at(-1)!.message), /liner answer th_ask allow\|deny/);
    // No agent is really waiting on it here, so the engine itself answers that it stopped waiting: the answer got past the gate.
    const a = await w.cli("answer", "th_ask", "allow", "--json");
    assert.equal(a.code, 1);
    assert.match(String(lines(a.out)[0].error), /stopped waiting/);
    assert.equal((d.store.item("th_ask", "it_ask") as { state?: string }).state, "expired");
  } finally {
    await w.down();
  }
});

test("liner status says why when the daemon isn't there: 3 when never paired, 1 when paired but stopped", async () => {
  const w = await world("status");
  try {
    const none = await w.cli("status", "--json");
    assert.equal(none.code, 3);
    assert.equal(lines(none.out)[0].up, false);
    writeJson(join(w.home, "pairing.json"), { to: w.door.url, computerId: "cmp_test", key: w.door.key, name: "Bot's computer", pairedAt: 1 });
    const stopped = await w.cli("status", "--json");
    assert.equal(stopped.code, 1);
    assert.ok(!stopped.out.join("").includes(w.door.key));
    const help = await w.cli("help", "--bot");
    assert.ok(help.out.join("\n").split("\n").length <= 25, "the bot's help fits in 25 lines");
  } finally {
    await w.down();
  }
});

/** The daemon's own api, over its local server, as anything holding headless.json's token would call it. */
async function rpcOf(d: Daemon, method: string, params: unknown = {}) {
  const r = await fetch(`http://127.0.0.1:${d.port}/rpc`, { method: "POST", headers: { "content-type": "application/json", "x-liner-token": d.token }, body: JSON.stringify({ method, params }) });
  return (await r.json()) as { ok: boolean; result?: unknown; error?: string; code?: string };
}

test("Headless looks only at the tool its endpoints run through, never starting the other agent tools on PATH", async () => {
  const w = await paired("tools");
  try {
    const d = w.daemons[0];
    await until(() => d.runners.states.get("opencode")?.state === "ready", 5000, "OpenCode found");
    await rpcOf(d, "headless.config");
    // The look at the tools goes on after the config is in: on a busy computer it ends later than the call that began it.
    const ids = async () => ((await rpcOf(d, "state.get")).result as Snapshot).providers.map((p) => p.id).sort();
    for (const end = Date.now() + 5000; !(await ids()).length && Date.now() < end; ) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(await ids(), ["opencode", "opencode.e1"]);
    assert.deepEqual(readdirSync(join(w.root, "marks")), [], "no other tool was started");
  } finally {
    await w.down();
  }
});

test("The daemon's local server answers only what the CLI uses: no session above the Mac's access, no Teamwork, no settings", async () => {
  const w = await paired("allow");
  try {
    const d = w.daemons[0];
    d.store.putProject({ id: "pr_x", name: "x", path: w.home, git: false, createdAt: 1 });
    d.store.putThread({ id: "th_x", projectId: "pr_x", title: "X", agent: "@opencode.e1:tide-1", status: "idle", access: "ask", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
    for (const [method, params] of [
      ["thread.create", { projectId: "pr_x", agent: "@opencode.e1:tide-1", access: "full" }],
      ["thread.update", { id: "th_x", access: "full" }],
      ["thread.send", { id: "th_x", text: "/swarm do everything" }],
      ["settings.save", { defaultAccess: "full" }],
      ["keys.set", { provider: "endpoint.e1", key: "x" }],
    ] as const) {
      const r = await rpcOf(d, method, params);
      assert.equal(r.ok, false, method);
      assert.equal(r.code, "UNAUTHORIZED", method);
    }
    assert.equal(d.store.thread("th_x").access, "ask");
    assert.equal((await rpcOf(d, "thread.stop", { id: "th_x" })).ok, true);
    assert.equal((await rpcOf(d, "headless.sessions")).ok, true);
    // One only opened from Imported, and its side chat, are in no list and by no id until one is carried on.
    const only = { ...d.store.thread("th_x"), id: "th_only", imported: { source: "opencode" as const, at: 1 } };
    d.store.putThread(only);
    d.store.putThread({ ...d.store.thread("th_x"), id: "th_side", sideOf: "th_only" });
    const seen = async () => [JSON.stringify(await rpcOf(d, "headless.sessions")).includes("th_only"), ...(await Promise.all(["th_only", "th_side", "th_x"].map(async (id) => (await rpcOf(d, "headless.session", { id })).ok)))];
    assert.deepEqual(await seen(), [false, false, false, true]);
    d.store.carried("th_only");
    assert.deepEqual(await seen(), [true, true, true, true]);
  } finally {
    await w.down();
  }
});

test("The home is its owner's alone and the files with a key are 0600, while what the daemon starts keeps the usual umask", async () => {
  const before = process.umask();
  const w = await paired("modes");
  try {
    assert.equal(statSync(w.home).mode & 0o777, 0o700);
    for (const f of ["pairing.json", "config.json", "keys.json", "headless.json"]) assert.equal(statSync(join(w.home, f)).mode & 0o777, 0o600, f);
    assert.equal(process.umask(), before, "the daemon's process keeps its umask");
    // What an agent runs is started by the daemon's process: it makes files as the person's umask says.
    const said = execFileSync("sh", ["-c", "umask"], { env: w.env, encoding: "utf8" }).trim();
    assert.equal(Number.parseInt(said, 8), before);
  } finally {
    await w.down();
  }
});

test("While its runner is still being fetched, an endpoint's tool isn't looked at at all: no OpenCode on PATH runs, and it isn't shown ready", async () => {
  let release!: () => void;
  const fetched = new Promise<void>((r) => (release = r));
  // OpenCode 2's release on 127.0.0.1, held back until the test lets it go.
  const pkg = temp("rel");
  writeFileSync(join(pkg, "opencode"), '#!/bin/sh\ncase "$1" in --version) echo "2.4.3";; *) exit 0;; esac\n');
  chmodSync(join(pkg, "opencode"), 0o755);
  const asset = opencodeAsset()!;
  if (asset.endsWith(".zip")) execFileSync("zip", ["-q", join(pkg, asset), "opencode"], { cwd: pkg });
  else execFileSync("tar", ["-czf", join(pkg, asset), "-C", pkg, "opencode"]);
  const bytes = readFileSync(join(pkg, asset));
  const server = createServer((req, res) => void fetched.then(() => (req.url === `/v2.4.3/${asset}` ? res.writeHead(200).end(bytes) : res.writeHead(404).end())));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  const w = await paired("fetching", {}, undefined, {
    bin: false,
    env: { LINER_OPENCODE_RELEASES: `http://127.0.0.1:${port}`, LINER_OPENCODE_SHA256: createHash("sha256").update(bytes).digest("hex") },
    // An OpenCode 1 on PATH, which the runner logic passes over: anything but --version leaves a mark.
    pathOpencode: '#!/bin/sh\ncase "$1" in --version) echo "1.19.5";; *) touch "$MARKS/opencode-$1";; esac\n',
  });
  try {
    const d = w.daemons[0];
    await until(() => d.runners.states.get("opencode")?.state === "installing", 5000, "fetching");
    await rpcOf(d, "providers.refresh").catch(() => {});
    await new Promise((r) => setTimeout(r, 500));
    const s = lines((await w.cli("status", "--json")).out)[0] as { runners: { opencode: { state: string } }; providers: { id: string; available: boolean }[] };
    assert.equal(s.runners.opencode.state, "installing");
    assert.ok(!s.providers.some((p) => p.available), "not shown ready while it's fetched");
    assert.deepEqual(readdirSync(join(w.root, "marks")), [], "the refused OpenCode on PATH never ran");
    assert.equal((await w.cli("run", "--json", "Fix it")).code, 3, "a run waits for the runner");
    release();
    await until(() => d.runners.states.get("opencode")?.state === "ready", 5000, "ready");
    let shown = false;
    for (let i = 0; i < 100 && !shown; i++) {
      const now = lines((await w.cli("status", "--json")).out)[0] as { providers: { id: string; available: boolean }[] };
      shown = now.providers.some((p) => p.id === "opencode.e1" && p.available);
      if (!shown) await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(shown, "shown ready once fetched");
    assert.deepEqual(readdirSync(join(w.root, "marks")), [], "still never ran");
  } finally {
    release();
    await w.down();
    server.closeAllConnections();
    server.close();
  }
});

test("A runner that becomes ready is in the facts at once, for status and for the Mac, not a minute later", async () => {
  const w = await paired("facts");
  try {
    const d = w.daemons[0];
    await until(() => d.runners.states.get("opencode")?.state === "ready", 5000, "OpenCode found");
    await until(() => w.door.pushes.some((p) => p.facts?.runners.includes("opencode")), 5000, "facts naming OpenCode pushed");
    const s = lines((await w.cli("status", "--json")).out)[0] as { facts: { runners: string[] } };
    assert.deepEqual(s.facts.runners, ["opencode"]);
  } finally {
    await w.down();
  }
});

/**
  An OpenCode 2 that lists Go's models only when it's signed in to Go (auth.json in its data folder names opencode-go) and its
  Go provider is pointed at the relay on this computer, and only when asked --standalone (otherwise the real one starts its
  background service, which stays running).
*/
const GO_OPENCODE = '#!/bin/sh\ncase "$1" in --version) echo "2.4.3";; models) [ "$2" = "--standalone" ] || exit 9; echo "opencode/big-pickle"; if grep -q opencode-go "$XDG_DATA_HOME/opencode/auth.json" 2>/dev/null && echo "$OPENCODE_CONFIG_CONTENT" | grep -q "127.0.0.1"; then echo "opencode-go/hy4-flash-free"; echo "opencode-go/kimi-k3"; fi;; *) exit 1;; esac\n';
const GO = { endpoints: [], keys: { "opencode-go": "go-secret" }, opencodeGo: true };
type GoStatus = { opencodeGo?: { models: string[] | null; note?: string }; providers: { id: string; available: boolean; detail?: string }[] };
const statusOf = async (w: World) => lines((await w.cli("status", "--json")).out)[0] as GoStatus;
const findFiles = (dir: string, name: string): string[] => readdirSync(dir, { withFileTypes: true, recursive: true }).filter((e) => e.name === name).map((e) => join(e.parentPath, e.name));

test("With OpenCode Go on, the Go key reaches OpenCode as its own sign-in, and liner run starts the session on the plain OpenCode tool", async () => {
  const w = await paired("go", GO, undefined, { opencode: GO_OPENCODE });
  try {
    const d = w.daemons[0];
    await until(() => d.runners.states.get("opencode")?.state === "ready", 5000, "OpenCode found");
    let s = await statusOf(w);
    for (let i = 0; i < 100 && !s.opencodeGo?.models?.length; i++) (await new Promise((r) => setTimeout(r, 50)), (s = await statusOf(w)));
    assert.deepEqual(s.opencodeGo?.models, ["hy4-flash-free", "kimi-k3"], "listed with the key");
    assert.ok(s.providers.some((p) => p.id === "opencode-go" && p.available));
    const a = await w.cli("run", "--provider", "opencode-go", "--model", "hy4-flash-free", "--json", "Fix the tide offset");
    assert.equal(a.code, 0, a.err.join("\n"));
    assert.equal(d.store.thread(String(lines(a.out)[0].id)).agent, "@opencode:opencode-go/hy4-flash-free");
    const b = await w.cli("run", "--provider", "opencode", "--model", "opencode-go/kimi-k3", "--json", "And the docs");
    assert.equal(b.code, 0, b.err.join("\n"));
    assert.equal(d.store.thread(String(lines(b.out)[0].id)).agent, "@opencode:opencode-go/kimi-k3");
    const snap = (await rpcOf(d, "state.get")).result as Snapshot;
    assert.ok(snap.providers.some((p) => p.id === "opencode"), "the plain OpenCode tool is the engine's");
    assert.equal(JSON.parse(readFileSync(join(w.home, "keys.json"), "utf8"))["opencode-go"], "go-secret", "kept as the other keys are");
    const auth = join(w.home, "runners", "opencode-home", "data", "opencode", "auth.json");
    assert.deepEqual(findFiles(w.root, "auth.json"), [auth], "OpenCode's own sign-in, in its own data folder under the home, and nowhere else");
    const signed = JSON.parse(readFileSync(auth, "utf8")) as { "opencode-go": { type: string; key: string } };
    assert.equal(signed["opencode-go"].type, "api");
    assert.notEqual(signed["opencode-go"].key, "go-secret", "OpenCode holds the relay's token, never the Go key");
    assert.ok(d.relay.tokens.has(signed["opencode-go"].key));
    assert.equal(statSync(auth).mode & 0o777, 0o600);
    assert.ok(![...a.out, ...a.err, ...b.out, ...(await w.cli("status")).out].join("\n").includes("go-secret"), "never printed");
  } finally {
    await w.down();
  }
});

test("Turning OpenCode Go off on the Mac takes its tool, its key and its runs away", async () => {
  const w = await paired("go-off", GO, undefined, { opencode: GO_OPENCODE });
  try {
    const d = w.daemons[0];
    await until(() => d.runners.states.get("opencode")?.state === "ready", 5000, "OpenCode found");
    w.door.config = { ...w.door.config, opencodeGo: false, keys: {} };
    assert.equal((await rpcOf(d, "headless.config")).ok, true);
    const s = await statusOf(w);
    assert.equal(s.opencodeGo, undefined);
    assert.ok(!s.providers.some((p) => p.id === "opencode-go"));
    assert.ok(!("opencode-go" in JSON.parse(readFileSync(join(w.home, "keys.json"), "utf8"))), "gone from keys.json");
    assert.deepEqual(findFiles(w.root, "auth.json"), [], "OpenCode's sign-in with it is deleted");
    const snap = (await rpcOf(d, "state.get")).result as Snapshot;
    assert.ok(!snap.providers.some((p) => p.id === "opencode"), "no endpoint needs it, so the tool goes");
    const r = await w.cli("run", "--provider", "opencode-go", "--model", "hy4-flash-free", "--json", "Fix it");
    assert.equal(r.code, 3);
    assert.match(String(lines(r.out)[0].error), /OpenCode Go isn't on/);
  } finally {
    await w.down();
  }
});

test("When OpenCode Go is on but this OpenCode lists none of Go's models, status says so plainly", async () => {
  const old = '#!/bin/sh\ncase "$1" in --version) echo "2.0.0";; models) echo "opencode/big-pickle";; *) exit 1;; esac\n';
  const w = await paired("go-old", GO, undefined, { opencode: old });
  try {
    const d = w.daemons[0];
    await until(() => d.runners.states.get("opencode")?.state === "ready", 5000, "OpenCode found");
    let s = await statusOf(w);
    for (let i = 0; i < 100 && !s.opencodeGo?.note; i++) (await new Promise((r) => setTimeout(r, 50)), (s = await statusOf(w)));
    assert.match(String(s.opencodeGo?.note), /lists none of Go's models/);
    assert.ok(s.providers.some((p) => p.id === "opencode-go" && !p.available));
    assert.ok((await w.cli("status")).out.some((l) => /OpenCode Go: OpenCode Go is on, but this OpenCode/.test(l)));
  } finally {
    await w.down();
  }
});

test("liner run refuses a model the tool doesn't list, naming the nearest ones it does, before any session starts", async () => {
  const w = await paired("models", { ...GO, endpoints: [ENDPOINT], keys: { "endpoint.e1": "sk-test-secret", "opencode-go": "go-secret" } }, undefined, { opencode: GO_OPENCODE });
  try {
    const d = w.daemons[0];
    await until(() => d.runners.states.get("opencode")?.state === "ready", 5000, "OpenCode found");
    const before = d.store.threads.length;
    const go = await w.cli("run", "--provider", "opencode-go", "--model", "hy4-flash", "--json", "Fix it");
    assert.equal(go.code, 3);
    assert.match(String(lines(go.out)[0].error), /OpenCode Go has no model "hy4-flash"\. It lists: hy4-flash-free, kimi-k3/);
    const ep = await w.cli("run", "--provider", "e1", "--model", "tide-2", "--json", "Fix it");
    assert.equal(ep.code, 3);
    assert.match(String(lines(ep.out)[0].error), /Tide Chat has no model "tide-2"\. It lists: tide-1/);
    assert.equal(d.store.threads.length, before, "no session was made");
    assert.equal((await w.cli("run", "--provider", "opencode-go", "--json", "Fix it")).code, 0, "with no --model, the first listed");
    assert.equal(d.store.threads.at(-1)?.agent, "@opencode:opencode-go/hy4-flash-free");
  } finally {
    await w.down();
  }
});

/** A session at work, put straight into the daemon's store. */
function working(d: Daemon, home: string, id: string) {
  d.store.putProject({ id: "pr_w", name: "w", path: home, git: false, createdAt: 1 });
  d.store.putThread({ id, projectId: "pr_w", title: "Working", agent: "@opencode:opencode-go/hy4-flash-free", status: "running", access: "ask", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
}

test("A turn OpenCode starts on its own default, having failed to switch to the model chosen, is stopped at once with an error that says so", async () => {
  const w = await paired("switch");
  try {
    const d = w.daemons[0];
    working(d, w.home, "th_sw");
    d.store.putItem("th_sw", { kind: "notice", id: "it_n", turn: 1, at: 1, text: "opencode didn't switch to opencode-go/hy4-flash-free; it runs on its own default." });
    await until(() => d.store.timeline("th_sw").some((x) => x.kind === "error"), 3000, "the error");
    const err = d.store.timeline("th_sw").find((x) => x.kind === "error") as { message: string };
    assert.equal(err.message, "OpenCode couldn't use opencode-go/hy4-flash-free; stopped rather than run on another model.");
    assert.notEqual(d.store.thread("th_sw").status, "running");
    // Its other notices (a thinking level it lacks) don't stop anything.
    working(d, w.home, "th_ok");
    d.store.putItem("th_ok", { kind: "notice", id: "it_e", turn: 1, at: 1, text: "opencode didn't switch its thinking to high." });
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(!d.store.timeline("th_ok").some((x) => x.kind === "error"));
  } finally {
    await w.down();
  }
});

test("A turn that shows nothing for the stall time is stopped with an error, and liner follow exits 1", async () => {
  const w = await paired("stall", {}, undefined, { stallMs: 600 });
  try {
    const d = w.daemons[0];
    working(d, w.home, "th_st");
    const f = await w.cli("follow", "th_st", "--json");
    assert.equal(f.code, 1);
    const err = d.store.timeline("th_st").find((x) => x.kind === "error") as { message: string };
    assert.match(err.message, /Nothing came from the agent for 1 seconds?, so Liner stopped this turn\./);
    assert.equal(lines(f.out).at(-1)?.exit, 1);
    // One that keeps showing something isn't stopped.
    working(d, w.home, "th_busy");
    for (let i = 0; i < 8; i++) {
      d.store.putItem("th_busy", { kind: "notice", id: `it_${i}`, turn: 1, at: i, text: `step ${i}` });
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(!d.store.timeline("th_busy").some((x) => x.kind === "error"));
  } finally {
    await w.down();
  }
});

test("A turn isn't stopped as stalled for the time this computer was paused: the clock jumping on waking isn't the agent's silence", async () => {
  let asleep = 0;
  const w = await paired("asleep", {}, undefined, { stallMs: 600, now: () => Date.now() + asleep });
  try {
    const d = w.daemons[0];
    working(d, w.home, "th_nap");
    d.store.putItem("th_nap", { kind: "notice", id: "it_nap", turn: 1, at: 1, text: "scanning" });
    await new Promise((r) => setTimeout(r, 100));
    // The computer is paused for an hour (a bot's computer is, while its bot is idle) and wakes: the clock jumps.
    asleep += 60 * 60_000;
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(!d.store.timeline("th_nap").some((x) => x.kind === "error"), "not stopped on waking");
    // Silent for the stall time after waking, it's stopped as before.
    await until(() => d.store.timeline("th_nap").some((x) => x.kind === "error"), 5000, "the stall after waking");
  } finally {
    await w.down();
  }
});

test("liner job runs a script step by step through the daemon; job wait --for exits 4 while it runs; after liner quit and start it carries on from the step it was in", async () => {
  const w = await paired("job");
  try {
    writeFileSync(join(w.root, "targets.txt"), "alpha\nbeta\n");
    const s = await w.cli("job", "start", "--each", "targets.txt", "--json", "--", "test -e go || sleep 30; echo {} >> out");
    assert.equal(s.code, 0, s.err.join("\n"));
    const id = lines(s.out)[0].id as string;
    assert.equal(lines(s.out)[0].total, 2);
    const waited = await w.cli("job", "wait", id, "--for", "0.005", "--json");
    assert.equal(waited.code, 4, "still running");
    assert.equal(lines(waited.out).at(-1)?.exit, 4);
    assert.equal(lines((await w.cli("status", "--json")).out)[0].jobs, 1);
    await w.cli("quit", "--json");
    await Promise.all(w.daemons.splice(0).map((d) => d.done));
    assert.ok(!existsSync(join(w.root, "out")), "the step was ended with the daemon");
    writeFileSync(join(w.root, "go"), "");
    assert.equal((await w.cli("start", "--json")).code, 0);
    const done = await w.cli("job", "wait", id);
    assert.equal(done.code, 0, done.out.join("\n"));
    assert.equal(done.out.at(-1), "Done.");
    assert.equal(readFileSync(join(w.root, "out"), "utf8"), "alpha\nbeta\n");
    const st = await w.cli("job", "status");
    assert.match(st.out[0], new RegExp(`^${id}  done +2/2 done  targets\\.txt: `));
    const log = await w.cli("job", "log", id, "9");
    assert.equal(log.code, 1, "there's no step 9");
    const help = await w.cli("job", "help");
    assert.match(help.out.join("\n"), /--each LIST/);
    assert.ok(help.out.join("\n").split("\n").length <= 25, "the job help fits in 25 lines");
    assert.equal((await w.cli("job", "nap")).code, 1);
  } finally {
    await w.down();
  }
});

test("liner start --stall-minutes 0 turns the stall guard off", async () => {
  const w = await world("stall-off");
  writeJson(join(w.home, "pairing.json"), { to: w.door.url, computerId: "cmp_test", key: w.door.key, name: "Bot's computer", pairedAt: 1 });
  try {
    assert.equal((await w.cli("start", "--stall-minutes", "0", "--json")).code, 0);
    assert.equal((await w.cli("start", "--stall-minutes", "soon", "--json")).code, 0, "already running: said so");
    const d = w.daemons[0];
    working(d, w.home, "th_off");
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(!d.store.timeline("th_off").some((x) => x.kind === "error"));
  } finally {
    await w.down();
  }
});

test("liner start and status say where liner is, and the one line that puts it on PATH when this shell's PATH doesn't reach it", async () => {
  const w = await world("where");
  writeJson(join(w.home, "pairing.json"), { to: w.door.url, computerId: "cmp_test", key: w.door.key, name: "Bot's computer", pairedAt: 1 });
  try {
    const fix = `export PATH="${join(w.root, "prefix", "bin")}:$PATH"`;
    const down = await w.cli("status");
    assert.ok(down.out.includes(`liner is at ${w.self}, which this shell's PATH doesn't reach. Fix it with:`), down.out.join("\n"));
    assert.ok(down.out.includes(`  ${fix}`));
    assert.ok(down.out.some((l) => l.includes("~/.bashrc")));
    const started = await w.cli("start", "--json");
    assert.deepEqual(lines(started.out).at(-1)?.liner, { path: w.self, onPath: false, fix });
    const reached = await w.cliWith({ env: { ...w.env, PATH: `${join(w.root, "prefix", "bin")}:${w.env.PATH}` } }, "status", "--json");
    assert.deepEqual(lines(reached.out)[0].liner, { path: w.self, onPath: true }, "no fix when PATH reaches it");
  } finally {
    await w.down();
  }
});

/** Keys typed into the view, as a terminal sends them. */
function keys() {
  const input = new PassThrough() as PassThrough & { setRawMode: (on: boolean) => void; raw: boolean[] };
  input.raw = [];
  input.setRawMode = (on) => void input.raw.push(on);
  return input;
}

test("liner status --watch draws the view live: red with s to start when Liner is down, s starts it, green with the sessions at work, q leaves it running", async () => {
  const w = await world("watch");
  writeJson(join(w.home, "pairing.json"), { to: w.door.url, computerId: "cmp_test", key: w.door.key, name: "Bot's computer", pairedAt: 1 });
  try {
    const input = keys();
    let screen = "";
    const view = w.cliWith({ tty: true, input, write: (t) => void (screen += t), everyMs: 100 }, "status", "--watch");
    await until(() => screen.includes("Liner is not running"), 3000, "the stopped view");
    assert.ok(screen.includes("\x1b[1;31m● Liner is not running"), "red");
    assert.ok(screen.includes("press s to start, q to quit"));
    input.write("s");
    await until(() => w.daemons.length === 1 && screen.includes("\x1b[1;32m● Liner is running"), 8000, "started from the view, and green");
    const d = w.daemons[0];
    d.store.putProject({ id: "pr_v", name: "v", path: w.home, git: false, createdAt: 1 });
    d.store.putThread({ id: "th_v", projectId: "pr_v", title: "Fix the tide offset", agent: "@opencode.e1:tide-1", status: "running", access: "ask", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: Date.now() });
    d.store.putItem("th_v", { kind: "turn", id: "it_t", turn: 1, at: Date.now() - 65_000, agent: "@opencode.e1:tide-1", model: "opencode.e1:tide-1", status: "running" });
    await until(() => /Fix the tide offset · opencode\.e1 · tide-1 · running · 1m \d+s/.test(screen), 3000, "the session at work");
    assert.match(screen, /Paired with .* · Mac reachable since/);
    assert.match(screen, /Agents: 1 running.* of 3/);
    input.write("q");
    assert.equal((await view).code, 0);
    assert.deepEqual(input.raw, [true, false], "raw keys on for the view, off after");
    assert.ok(await daemonOf(w.home), "q only leaves the view: Liner runs on");
  } finally {
    await w.down();
  }
});

test("In the watch view f leaves it and follows the newest session, and with no terminal --watch draws once and exits 0", async () => {
  const w = await paired("watch-f");
  try {
    const d = w.daemons[0];
    d.store.putProject({ id: "pr_f", name: "f", path: w.home, git: false, createdAt: 1 });
    d.store.putThread({ id: "th_old", projectId: "pr_f", title: "Old", agent: "@opencode.e1:tide-1", status: "done", access: "ask", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
    d.store.putThread({ id: "th_new", projectId: "pr_f", title: "New", agent: "@opencode.e1:tide-1", status: "done", access: "ask", turns: 1, usage: emptyUsage(), createdAt: 2, updatedAt: Date.now() });
    const input = keys();
    let screen = "";
    const out: string[] = [];
    const view = w.cliWith({ tty: true, input, write: (t) => void (screen += t), everyMs: 100, out: (l) => void out.push(l) }, "status", "--watch");
    await until(() => screen.includes("Liner is running"), 3000, "the view");
    input.write("f");
    assert.equal((await view).code, 0);
    assert.ok(out.includes("Done."), "followed the newest, which is done");
    const once = await w.cli("status", "--watch");
    assert.equal(once.code, 0);
    assert.equal(once.out[0], "● Liner is running", "plain, no colour, once");
  } finally {
    await w.down();
  }
});

test("liner desktop puts a launcher in the menu and on ~/Desktop, marked trusted with gio, says it pinned nothing, and --remove takes away only what it wrote", async () => {
  const w = await world("desktop");
  try {
    mkdirSync(join(w.root, "Desktop"));
    // A gio that keeps what it was asked.
    const asked = join(w.root, "gio-args");
    writeFileSync(join(w.root, "tools", "gio"), `#!/bin/sh\necho "$@" >> "${asked}"\n`);
    chmodSync(join(w.root, "tools", "gio"), 0o755);
    const r = await w.cli("desktop", "--json");
    assert.equal(r.code, 0, r.err.join("\n"));
    const apps = join(w.root, "xdg-data", "applications");
    const entry = readFileSync(join(apps, "liner.desktop"), "utf8");
    assert.match(entry, /^\[Desktop Entry\]\n/);
    assert.ok(entry.includes("Name=Liner\n") && entry.includes("Comment=Is Liner running?\n") && entry.includes("Terminal=true\n"));
    assert.ok(entry.includes(`Exec=${w.self} status --watch\n`), entry);
    assert.ok(entry.includes(`Icon=${join(apps, "liner.svg")}\n`));
    const svg = readFileSync(join(apps, "liner.svg"), "utf8");
    assert.ok(svg.includes('d="M3.45 13.05 7.05 2.95"') && svg.includes('d="M8.95 13.05 12.55 2.95"') && svg.includes("#dc3b2f") && svg.includes('viewBox="0 0 16 16"'));
    const copy = join(w.root, "Desktop", "liner.desktop");
    assert.equal(readFileSync(copy, "utf8"), entry);
    assert.equal(statSync(copy).mode & 0o111, 0o111, "runnable");
    assert.equal(readFileSync(asked, "utf8").trim(), `set ${copy} metadata::trusted true`);
    const said = (lines(r.out)[0].said as string[]).join(" ");
    assert.match(said, /marked trusted/);
    assert.match(said, /Nothing was pinned to a panel: drag Liner from the menu to your panel/);
    // Not offered again once it's there.
    writeJson(join(w.home, "pairing.json"), { to: w.door.url, computerId: "cmp_test", key: w.door.key, name: "Bot's computer", pairedAt: 1 });
    assert.ok(!(await w.cli("start")).out.some((l) => l.includes("liner desktop")));
    // Someone else's file by that name stays.
    writeFileSync(join(w.root, "Desktop", "other.desktop"), "[Desktop Entry]\nName=Other\n");
    const gone = await w.cli("desktop", "--remove", "--json");
    assert.deepEqual(new Set(lines(gone.out)[0].files as string[]), new Set([join(apps, "liner.desktop"), copy, join(apps, "liner.svg")]));
    assert.ok(!existsSync(copy) && !existsSync(join(apps, "liner.desktop")) && !existsSync(join(apps, "liner.svg")));
    assert.ok(existsSync(join(w.root, "Desktop", "other.desktop")));
  } finally {
    await w.down();
  }
});

test("liner start offers the launcher once in its output while there is none, and with no ~/Desktop the launcher goes only in the menu", async () => {
  const w = await world("offer");
  writeJson(join(w.home, "pairing.json"), { to: w.door.url, computerId: "cmp_test", key: w.door.key, name: "Bot's computer", pairedAt: 1 });
  try {
    const r = await w.cli("start");
    assert.equal(r.out.filter((l) => l === "Run `liner desktop` to put a Liner launcher on this desktop.").length, 1);
    const d = await w.cli("desktop");
    assert.ok(d.out.includes("There's no ~/Desktop folder, so nothing was put on the desktop."));
    assert.ok(existsSync(join(w.root, "xdg-data", "applications", "liner.desktop")));
    assert.ok(!existsSync(join(w.root, "Desktop")));
  } finally {
    await w.down();
  }
});

test("A launcher's Exec line quotes a path with spaces as the Desktop Entry spec says", () => {
  assert.equal(execArg("/home/box/.npm global/bin/liner"), '"/home/box/.npm global/bin/liner"');
  assert.equal(execArg('/a/$b"c/50%'), '"/a/\\$b\\"c/50%%"');
  assert.equal(execArg("/usr/bin/liner"), "/usr/bin/liner");
});

/** The Mac's inbox gets a command, and the test waits for its ack. */
async function sent(w: World, c: Record<string, unknown>) {
  const id = `c_${Math.random().toString(36).slice(2, 8)}`;
  w.door.inbox.push({ id, ...c } as never);
  await until(() => w.door.acks.flat().includes(id), 15_000, `the ack of ${c.kind}`);
}

test("A session an app starts through the Mac is made here under the Mac's id, on the model it names, at the Mac's access, in work/inbox, and its message sent", async () => {
  const w = await paired("start", { ...GO, access: "auto" }, undefined, { opencode: GO_OPENCODE });
  try {
    const d = w.daemons[0];
    await until(() => d.runners.states.get("opencode")?.state === "ready", 5000, "OpenCode found");
    await sent(w, { kind: "start", threadId: "th_from_mac", text: "Fix the tide offset\nand add a test", agent: "@opencode:opencode-go/kimi-k3" });
    const t = d.store.thread("th_from_mac");
    assert.equal(t.agent, "@opencode:opencode-go/kimi-k3");
    assert.equal(t.access, "auto");
    assert.equal(t.title, "Fix the tide offset");
    assert.equal(d.store.project(t.projectId).path, join(w.home, "work", "inbox"));
    await until(() => d.store.timeline("th_from_mac").some((x) => x.kind === "user" && x.text.startsWith("Fix the tide offset")), 5000, "the message sent");
    // The same command again (its ack was lost): no second session.
    await sent(w, { kind: "start", threadId: "th_from_mac", text: "Fix the tide offset", agent: "@opencode:opencode-go/kimi-k3" });
    assert.equal(d.store.threads.filter((x) => x.id === "th_from_mac").length, 1);
    assert.equal(d.store.timeline("th_from_mac").filter((x) => x.kind === "user").length, 1, "its message not sent twice");
    // No agent named, or one this computer hasn't: the first it can run (the Go model last named), in a folder of the name given.
    await sent(w, { kind: "start", threadId: "th_any", text: "Tidy up", folder: "../My Lab", agent: "@hermes:glm-5.4" });
    const any = d.store.thread("th_any");
    assert.equal(any.agent, "@opencode:opencode-go/kimi-k3");
    assert.equal(d.store.project(any.projectId).path, join(w.home, "work", "My-Lab"), "one folder under work/, nothing outside it");
    assert.equal((await w.cli("sessions", "--json")).out.length, 2, "both show in liner sessions");
  } finally {
    await w.down();
  }
});

test("A session the Mac asks to start lower than its own level starts there, and never one above it", async () => {
  const w = await paired("start-lower", { ...GO, access: "edits" }, undefined, { opencode: GO_OPENCODE });
  try {
    const d = w.daemons[0];
    await until(() => d.runners.states.get("opencode")?.state === "ready", 5000, "OpenCode found");
    for (const [access, starts] of [["read", "read"], ["full", "edits"], ["anything", "edits"]]) {
      await sent(w, { kind: "start", threadId: `th_${access}`, text: "Say hello", agent: "@opencode:opencode-go/kimi-k3", access });
      assert.equal(d.store.thread(`th_${access}`).access, starts, access);
      assert.ok(!d.store.timeline(`th_${access}`).some((x) => x.kind === "error"), access);
    }
  } finally {
    await w.down();
  }
});

test("A session the Mac starts on a repository works in its copy under work/, on the branch asked for", async () => {
  const w = await paired("start-repo", { endpoints: [ENDPOINT] });
  try {
    const d = w.daemons[0];
    await until(() => d.runners.states.get("opencode")?.state === "ready", 5000, "OpenCode found");
    const genv: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: join(w.root, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@t" };
    const src = join(w.root, "src");
    mkdirSync(src);
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: src, env: genv });
    writeFileSync(join(src, "tides.js"), "export const offset = 1;\n");
    execFileSync("git", ["add", "-A"], { cwd: src, env: genv });
    execFileSync("git", ["commit", "-q", "-m", "one"], { cwd: src, env: genv });
    execFileSync("git", ["clone", "-q", "--bare", src, join(w.root, "tides.git")], { env: genv });
    await sent(w, { kind: "start", threadId: "th_repo", text: "Fix the offset", repo: join(w.root, "tides.git"), branch: "liner/offset", agent: "@opencode.e1:tide-1" });
    const t = d.store.thread("th_repo");
    const dir = join(w.home, "work", "tides");
    assert.equal(d.store.project(t.projectId).path, dir);
    assert.equal(execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: dir, encoding: "utf8" }).trim(), "liner/offset");
    assert.equal(t.agent, "@opencode.e1:tide-1");
  } finally {
    await w.down();
  }
});

test("A session the Mac starts that can't run here is still made under its id with an error saying why, and acked: a model not listed, the limit, a clone that failed", async () => {
  const w = await paired("start-refused", { ...GO }, 1.5 * GiB, { opencode: GO_OPENCODE });
  try {
    const d = w.daemons[0];
    await until(() => d.runners.states.get("opencode")?.state === "ready", 5000, "OpenCode found");
    const errorOf = (id: string) => (d.store.timeline(id).find((x) => x.kind === "error") as { message: string } | undefined)?.message ?? "";
    await sent(w, { kind: "start", threadId: "th_nomodel", text: "Go", agent: "opencode-go/hy4-flash" });
    assert.match(errorOf("th_nomodel"), /This session didn't start here: OpenCode Go has no model "hy4-flash"/);
    assert.equal(d.store.thread("th_nomodel").status, "error");
    assert.ok(!d.store.timeline("th_nomodel").some((x) => x.kind === "user"), "nothing was sent");
    await sent(w, { kind: "start", threadId: "th_noclone", text: "Go", repo: join(w.root, "nothing-here.git") });
    assert.match(errorOf("th_noclone"), /git couldn't clone/);
    d.store.putThread({ ...d.store.thread("th_nomodel"), status: "running" });
    await sent(w, { kind: "start", threadId: "th_limit", text: "Go" });
    assert.match(errorOf("th_limit"), /the most its free memory allows \(1\)/);
    await sent(w, { kind: "start", threadId: "th_swarm", text: "/swarm build it all" });
    assert.match(errorOf("th_swarm"), /Teamwork and Swarm are off/);
  } finally {
    await w.down();
  }
});

/** A package as npm packs one: package/package.json inside a .tgz. */
function tarball(root: string, version: string, name = "@liner-code/headless") {
  const dir = join(root, `pkg-${version}`);
  mkdirSync(join(dir, "package"), { recursive: true });
  writeFileSync(join(dir, "package", "package.json"), JSON.stringify({ name, version }));
  execFileSync("tar", ["-czf", join(dir, "p.tgz"), "-C", dir, "package"]);
  return readFileSync(join(dir, "p.tgz"));
}

test("liner status says when the Mac's Liner Code is another version than this computer's, in text, JSON and the watch view", async () => {
  const w = await paired("version", { version: "9.9.9" });
  try {
    const line = `Your Liner Code is 9.9.9; this computer runs ${VERSION}. Run \`liner update\`.`;
    assert.ok((await w.cli("status")).out.includes(line));
    assert.equal(lines((await w.cli("status", "--json")).out)[0].update, line);
    assert.ok((await w.cli("status", "--watch")).out.includes(line));
    // The same version, packed otherwise than the package `liner update` installed here: said too; the same one isn't.
    w.door.config = { ...w.door.config, version: VERSION, packageSha256: "a".repeat(64) };
    await rpcOf(w.daemons[0], "headless.config");
    assert.equal(lines((await w.cli("status", "--json")).out)[0].update, undefined, "nothing known of this install's own package yet");
    writeJson(join(w.home, "installed.json"), { version: VERSION, sha256: "b".repeat(64) });
    assert.match(String(lines((await w.cli("status", "--json")).out)[0].update), /package isn't the one this computer runs/);
    writeJson(join(w.home, "installed.json"), { version: VERSION, sha256: "a".repeat(64) });
    assert.equal(lines((await w.cli("status", "--json")).out)[0].update, undefined);
  } finally {
    await w.down();
  }
});

test("liner update fetches the Mac's package with this computer's key, checks its SHA-256, installs it with npm and starts Liner again on it", async () => {
  const w = await paired("update");
  try {
    w.door.pkg = tarball(w.root, "9.9.9");
    const asked: { args: string[]; mode: number }[] = [];
    const npm = async (args: string[]) => (asked.push({ args, mode: statSync(args.at(-1)!).mode & 0o777 }), { code: 0, stderr: "" });
    const before = w.daemons.length;
    const r = await w.cliWith({ npm }, "update", "--json");
    assert.equal(r.code, 0, r.err.join("\n"));
    const said = lines(r.out)[0];
    assert.equal(said.version, "9.9.9");
    assert.equal(said.restarted, true);
    assert.equal(asked.length, 1);
    assert.deepEqual(asked[0].args.slice(0, 5), ["install", "-g", "--omit=optional", "--no-audit", "--no-fund"]);
    assert.equal(asked[0].mode, 0o600, "the package waits on disk its owner's alone");
    assert.ok(!existsSync(asked[0].args.at(-1)!), "and goes once installed");
    await until(() => w.daemons.length === before + 1, 5000, "Liner started again");
    assert.ok(await daemonOf(w.home));
    assert.equal(JSON.parse(readFileSync(join(w.home, "installed.json"), "utf8")).sha256, createHash("sha256").update(w.door.pkg).digest("hex"));
    assert.ok(readPairing(w.home), "the pairing stays");
  } finally {
    await w.down();
  }
});

test("liner update refuses a package whose SHA-256 isn't the one the Mac named or its config names, one that isn't Liner, and a key the Mac turned away", async () => {
  const w = await paired("update-no");
  try {
    let installs = 0;
    const npm = async () => (installs++, { code: 0, stderr: "" });
    w.door.pkg = tarball(w.root, "9.9.9");
    w.door.pkgSha = "0".repeat(64);
    const lied = await w.cliWith({ npm }, "update", "--json");
    assert.equal(lied.code, 3);
    assert.match(String(lines(lied.out)[0].error), /isn't the one your Mac named/);
    w.door.pkgSha = undefined;
    w.door.config = { ...w.door.config, packageSha256: "c".repeat(64) };
    await rpcOf(w.daemons[0], "headless.config");
    const other = await w.cliWith({ npm }, "update", "--json");
    assert.equal(other.code, 3);
    assert.match(String(lines(other.out)[0].error), /isn't the one your Mac's config names/);
    w.door.config = { ...w.door.config, packageSha256: undefined };
    await rpcOf(w.daemons[0], "headless.config");
    w.door.pkg = tarball(w.root, "1.0.0", "left-pad");
    assert.equal((await w.cliWith({ npm }, "update", "--json")).code, 3, "not Liner headless");
    w.door.refuse = true;
    const away = await w.cliWith({ npm }, "update", "--json");
    assert.equal(away.code, 3);
    assert.match(String(lines(away.out)[0].error), /turned this computer's key away/);
    assert.equal(installs, 0, "nothing was installed");
  } finally {
    w.door.refuse = false;
    await w.down();
  }
});

test("liner answer reaches a question too: allow takes its option that allows, --text gives words, deny declines it", async () => {
  const w = await paired("question", { botAnswers: true });
  try {
    const d = w.daemons[0];
    asking(d, w.home);
    d.store.putItem("th_ask", { kind: "approval", id: "it_ask", turn: 1, at: 1, tool: "bash", title: "Run npm test", risk: "low", fields: [], state: "allowed" } as never);
    const q = { question: "Allow OpenCode to search the web for up-to-date information?", header: "Web Search", options: [{ label: "Choose another provider", description: "" }, { label: "Allow search via Exa", description: "" }, { label: "Disable web search", description: "" }], multiSelect: false };
    const got: unknown[] = [];
    const ask = (id: string, question = q) => {
      d.store.putItem("th_ask", { kind: "question", id, turn: 1, at: 1, questions: [question], state: "asking" } as never);
      // The turn waiting on it, as the engine keeps it while a tool waits for an answer.
      (d.runtime as unknown as { questions: Map<string, { resolve: (v: unknown) => void; reject: () => void }> }).questions.set(id, { resolve: (v) => void got.push(v), reject() {} });
    };
    ask("it_q1");
    const sessions = lines((await w.cli("sessions", "--json")).out);
    assert.equal(sessions[0].asking, "Allow OpenCode to search the web for up-to-date information?", "liner sessions says what it waits on");
    const a = await w.cli("answer", "th_ask", "allow", "--json");
    assert.equal(a.code, 0, a.out.join("\n"));
    assert.equal(lines(a.out)[0].kind, "question");
    assert.deepEqual(got.at(-1), { [q.question]: "Allow search via Exa" });
    const open = { question: "Which branch should I use?", header: "Branch", options: [], multiSelect: false };
    ask("it_q2", open);
    assert.equal((await w.cli("answer", "th_ask", "allow", "--json")).code, 1, "a question that wants words wants --text");
    assert.equal((await w.cli("answer", "th_ask", "allow", "--text", "main", "--json")).code, 0);
    assert.deepEqual(got.at(-1), { "Which branch should I use?": "main" });
    ask("it_q3");
    assert.equal((await w.cli("answer", "th_ask", "deny", "--json")).code, 0);
    assert.equal(got.at(-1), null, "declined");
    assert.equal((d.store.item("th_ask", "it_q3") as { state?: string }).state, "skipped");
  } finally {
    await w.down();
  }
});

test("With the bot let answer, the engine allows a web search or fetch by itself and says so; with it not, nothing is answered for it", async () => {
  const on = await paired("web-on", { botAnswers: true });
  const off = await paired("web-off");
  try {
    assert.equal(on.daemons[0].runtime.botAnswer?.("th", "web search", "Search the web for tides"), "Allowed a web search: the bot may answer asks here.");
    assert.equal(on.daemons[0].runtime.botAnswer?.("th", "web fetch", "Fetch tides.example"), "Allowed a web fetch: the bot may answer asks here.");
    assert.equal(off.daemons[0].runtime.botAnswer?.("th", "web search", "Search the web for tides"), undefined);
  } finally {
    await on.down();
    await off.down();
  }
});

test("liner sessions and liner status ID say why: an error's kind and words, an empty turn, a quiet session's step, a limit's retry", async () => {
  const w = await paired("why", {}, undefined, { daemon: { quietMs: 300, retryMs: [600_000, 600_000], everyMs: 40 } });
  try {
    const d = w.daemons[0];
    working(d, w.home, "th_err");
    d.store.patchThread("th_err", { status: "error", problem: { kind: "auth", message: "Incorrect API key provided: sk-tes*****cret.", at: 1 }, usage: { ...emptyUsage(), inputTokens: 12_400, outputTokens: 310, contextTokens: 20_000, contextWindow: 200_000 }, lastTurn: { inputTokens: 400, outputTokens: 10 } });
    working(d, w.home, "th_empty");
    d.store.patchThread("th_empty", { status: "done", emptyTurns: 2 });
    working(d, w.home, "th_lim");
    const until = Date.now() + 10 * 60_000;
    d.store.patchThread("th_lim", { status: "limited", limit: { message: "Rate limit reached for requests.", provider: "opencode.e1", until } });
    working(d, w.home, "th_quiet");
    d.store.putItem("th_quiet", { kind: "tool", id: "it_t", turn: 1, at: Date.now(), key: "k", tool: "bash", toolKind: "exec", title: "Run npm test", status: "running" } as never);
    await until_(() => Boolean(d.store.thread("th_lim").retry), "the retry to be planned");
    await new Promise((r) => setTimeout(r, 600));
    const list = Object.fromEntries(lines((await w.cli("sessions", "--json")).out).map((s) => [s.id, s]));
    assert.equal(list.th_err.state, "error");
    assert.deepEqual(list.th_err.problem, { kind: "auth", message: "Incorrect API key provided: sk-tes*****cret.", at: 1 });
    assert.equal(list.th_empty.state, "empty");
    assert.equal(list.th_empty.emptyTurns, 2);
    assert.equal(list.th_quiet.state, "quiet");
    assert.equal(list.th_quiet.step, "Run npm test");
    assert.ok(typeof list.th_quiet.quietSince === "string");
    assert.equal(list.th_lim.state, "limited");
    assert.deepEqual({ n: (list.th_lim.retry as { n: number }).n, of: (list.th_lim.retry as { of: number }).of }, { n: 1, of: 2 });
    assert.equal(new Date(String((list.th_lim.retry as { at: string }).at)).getTime(), until + 30_000, "at the limit's reset, a moment after");
    const text = (await w.cli("sessions")).out.join("\n");
    assert.match(text, /th_err\s+error\s+Working {2}\(auth: Incorrect API key provided/);
    assert.match(text, /th_empty\s+empty .*0 tokens, 2 in a row/);
    assert.match(text, /th_quiet\s+quiet \d+s .*at Run npm test/);
    assert.match(text, /th_lim\s+limited .*rate-limited, retries at \d\d:\d\d \(try 1 of 2\)/);
    const s = lines((await w.cli("status", "th_err", "--json")).out)[0];
    assert.equal(s.state, "error");
    assert.deepEqual(s.tokens, { in: 12_400, out: 310, lastIn: 400, lastOut: 10 });
    assert.deepEqual(s.context, { used: 20_000, window: 200_000, pct: 10 });
    assert.equal(s.model, "opencode-go/hy4-flash-free");
    assert.equal((s.runner as { tool: string }).tool, "opencode");
    assert.ok(!Number.isNaN(Date.parse(String(s.lastActivity))));
    const shown = (await w.cli("status", "th_err")).out.join("\n");
    assert.match(shown, /Turns 1 · tokens 12\.4k in, 310 out \(last turn 400 in, 10 out\) · context 10% of 200k/);
    assert.match(shown, /Last activity \d+s ago/);
    assert.match(shown, /Last problem: auth: Incorrect API key provided/);
    // With no id, status is the computer's as before.
    assert.ok("daemon" in lines((await w.cli("status", "--json")).out)[0] || "pid" in lines((await w.cli("status", "--json")).out)[0]);
  } finally {
    await w.down();
  }
});

const until_ = (ok: () => boolean, what: string) => until(ok, 5000, what);

test("A limited session tries again by itself, one try per look; limited again it waits for the next, and after the last it says it stopped trying", async () => {
  const w = await paired("retry", {}, undefined, { daemon: { retryMs: [100, 100], everyMs: 40 } });
  try {
    const d = w.daemons[0];
    const sends: string[] = [];
    // The tool: every try comes back limited again, without a reset time.
    d.runtime.send = (async (id: string, text: string) => {
      sends.push(text);
      const t = d.store.thread(id);
      d.store.patchThread(id, { status: "running", turns: t.turns + 1 });
      setTimeout(() => d.store.patchThread(id, { status: "limited", limit: { message: "Rate limit reached.", provider: "opencode.e1" } }), 30);
    }) as never;
    working(d, w.home, "th_r");
    d.store.patchThread("th_r", { status: "limited", limit: { message: "Rate limit reached.", provider: "opencode.e1" } });
    await until_(() => d.store.thread("th_r").retry?.gaveUp === true, "the retries to end");
    assert.deepEqual(sends, ["Continue where you left off.", "Continue where you left off."], "two tries, no more");
    const said = d.store.timeline("th_r").filter((x) => x.kind === "notice").map((x) => (x as { text: string }).text);
    assert.ok(said.includes("Rate-limited: trying again (try 1 of 2)."));
    assert.ok(said.includes("Rate-limited: trying again (try 2 of 2)."));
    assert.ok(said.includes("Still rate-limited after 2 tries, so Liner stopped trying. Send a message to go on."));
    assert.match((await w.cli("sessions")).out.join("\n"), /rate-limited, not retrying any more/);
  } finally {
    await w.down();
  }
});

test("liner stop on a limited session stops its retries", async () => {
  const w = await paired("retry-stop", {}, undefined, { daemon: { retryMs: [400, 400], everyMs: 40 } });
  try {
    const d = w.daemons[0];
    const sends: string[] = [];
    d.runtime.send = (async (_id: string, text: string) => void sends.push(text)) as never;
    working(d, w.home, "th_rs");
    d.store.patchThread("th_rs", { status: "limited", limit: { message: "Rate limit reached.", provider: "opencode.e1" } });
    await until_(() => Boolean(d.store.thread("th_rs").retry), "the retry to be planned");
    assert.equal((await w.cli("stop", "th_rs", "--json")).code, 0);
    await new Promise((r) => setTimeout(r, 700));
    assert.deepEqual(sends, [], "no try after the stop");
    assert.equal(d.store.thread("th_rs").retry?.gaveUp, true);
  } finally {
    await w.down();
  }
});

test("A paused computer doesn't spend a limited session's tries: waking long after several were due spends one", async () => {
  let asleep = 0;
  const w = await paired("retry-sleep", {}, undefined, { now: () => Date.now() + asleep, daemon: { retryMs: [200, 200, 200], everyMs: 40 } });
  try {
    const d = w.daemons[0];
    const sends: string[] = [];
    d.runtime.send = (async (id: string, text: string) => {
      sends.push(text);
      d.store.patchThread(id, { status: "running", turns: d.store.thread(id).turns + 1 });
    }) as never;
    working(d, w.home, "th_rz");
    d.store.patchThread("th_rz", { status: "limited", limit: { message: "Rate limit reached.", provider: "opencode.e1" } });
    await until_(() => Boolean(d.store.thread("th_rz").retry), "the retry to be planned");
    asleep += 60 * 60_000;
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(sends.length, 1, "one try on waking");
    assert.equal(d.store.thread("th_rz").retry?.n, 1);
  } finally {
    await w.down();
  }
});

test("liner run keeps --wrap-after (3 hours unless said) and --stop-after on the session, and refuses a duration it can't read", async () => {
  const w = await paired("guard");
  try {
    await until(() => w.daemons[0].runners.states.get("opencode")?.state === "ready", 5000, "OpenCode found");
    const r = await w.cli("run", "--wrap-after", "90m", "--stop-after", "4h", "--json", "Write the report");
    assert.equal(r.code, 0, r.out.join("\n"));
    const id = String(lines(r.out)[0].id);
    assert.deepEqual(w.daemons[0].store.thread(id).guard, { wrapMs: 90 * 60_000, stopMs: 4 * 3_600_000 });
    const plain = await w.cli("run", "--json", "Write the report");
    assert.deepEqual(w.daemons[0].store.thread(String(lines(plain.out)[0].id)).guard, { wrapMs: 3 * 3_600_000 });
    const none = await w.cli("run", "--wrap-after", "0", "--json", "Write the report");
    assert.equal(w.daemons[0].store.thread(String(lines(none.out)[0].id)).guard, undefined);
    const bad = await w.cli("run", "--wrap-after", "soon", "--json", "Write the report");
    assert.equal(bad.code, 1);
    assert.match(String(lines(bad.out)[0].error), /--wrap-after takes a duration/);
  } finally {
    await w.down();
  }
});

test("A turn past --wrap-after is told to wrap up, in its turn when its tool takes a message mid-turn, else as its next message; past --stop-after it's stopped", async () => {
  const w = await paired("wrap", {}, undefined, { daemon: { everyMs: 40 } });
  try {
    const d = w.daemons[0];
    const sent: { id: string; text: string; mode?: string }[] = [];
    const running = new Set<string>();
    d.runtime.send = (async (id: string, text: string, ...rest: unknown[]) => void sent.push({ id, text, ...(rest.find((x) => x && typeof x === "object" && "mode" in (x as object)) as object) })) as never;
    d.runtime.isRunning = ((id: string) => running.has(id)) as never;
    working(d, w.home, "th_steer");
    d.store.patchThread("th_steer", { steers: true, guard: { wrapMs: 200 } });
    running.add("th_steer");
    working(d, w.home, "th_stop");
    d.store.patchThread("th_stop", { guard: { stopMs: 200 } });
    d.store.putItem("th_stop", { kind: "notice", id: "it_s", turn: 1, at: 1, text: "working" });
    await until_(() => d.store.timeline("th_stop").some((x) => x.kind === "error"), "the stop");
    assert.match((d.store.timeline("th_stop").find((x) => x.kind === "error") as { message: string }).message, /past its --stop-after, so Liner stopped it/);
    assert.equal(d.store.thread("th_stop").problem?.kind, "timeout");
    await until_(() => d.store.timeline("th_steer").some((x) => x.kind === "notice" && /past its --wrap-after/.test(x.text)), "the wrap-up");
    // liner wrap ID sends it now, to a session at rest as its next message.
    working(d, w.home, "th_rest");
    d.store.patchThread("th_rest", { status: "done" });
    const r = await w.cli("wrap", "th_rest", "--json");
    assert.equal(r.code, 0);
    assert.equal(lines(r.out)[0].how, "sent");
    assert.ok(sent.some((x) => x.id === "th_rest" && x.text === "Time to wrap up: stop exploring and write the deliverable you were asked for now, then end your turn."));
  } finally {
    await w.down();
  }
});

test("liner follow ends with exit 5 when the turn came back empty, saying the model may be throttled", async () => {
  const w = await paired("empty");
  try {
    const d = w.daemons[0];
    working(d, w.home, "th_e");
    const f = w.cli("follow", "th_e", "--json");
    await new Promise((r) => setTimeout(r, 200));
    d.store.patchThread("th_e", { status: "done", emptyTurns: 1 });
    const r = await f;
    assert.equal(r.code, 5);
    const end = lines(r.out).at(-1)!;
    assert.equal(end.empty, true);
    assert.match(String(end.message), /came back empty: 0 tokens\. The model may be throttled/);
  } finally {
    await w.down();
  }
});

test("The bot's help stays within 25 lines and names status ID, wrap and the exit for an empty turn; liner help run has the details", async () => {
  const w = await world("help");
  try {
    const h = (await w.cli("help", "--bot")).out.join("\n");
    assert.ok(h.split("\n").length <= 25, "the bot's help fits in 25 lines");
    assert.match(h, /liner status \[ID\]/);
    assert.match(h, /liner wrap ID/);
    assert.match(h, /5 empty turn/);
    assert.match(h, /liner help run/);
    const run = (await w.cli("help", "run")).out.join("\n");
    assert.ok(run.split("\n").length <= 25, "the run help fits in 25 lines");
    assert.match(run, /--wrap-after DURATION/);
    assert.match(run, /--stop-after DURATION/);
    assert.match(run, /try 2 of 6/);
  } finally {
    await w.down();
  }
});

test("A retry and liner wrap count against the agents this computer allows: with no room the try waits, unspent and unsaid, and wrap is refused", async () => {
  // Two GiB free: one agent at once.
  const w = await paired("retry-room", {}, 2 * GiB, { daemon: { retryMs: [60, 60], everyMs: 30 } });
  try {
    const d = w.daemons[0];
    const sends: string[] = [];
    d.runtime.send = (async (id: string, text: string) => void sends.push(`${id}: ${text}`)) as never;
    working(d, w.home, "th_busy");
    working(d, w.home, "th_room");
    d.store.patchThread("th_room", { status: "limited", limit: { message: "Rate limit reached.", provider: "opencode.e1" } });
    await until_(() => Boolean(d.store.thread("th_room").retry), "the retry to be planned");
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(sends.length, 0, "no try while the other agent works");
    assert.equal(d.store.thread("th_room").retry?.n, 1, "the try isn't spent");
    assert.ok(!d.store.timeline("th_room").some((x) => x.kind === "notice" && /trying again|didn't start/.test(x.text)), "nothing said while it waits");
    // liner wrap on a session at rest would start a turn too: refused while there's no room.
    working(d, w.home, "th_rest");
    d.store.patchThread("th_rest", { status: "done" });
    const r = await w.cli("wrap", "th_rest", "--json");
    assert.equal(r.code, 3);
    assert.match(String(lines(r.out)[0].error), /the most its free memory allows/);
    // The other agent finishes: the try goes.
    d.store.patchThread("th_busy", { status: "done" });
    await until_(() => sends.includes("th_room: Continue where you left off."), "the try once there's room");
  } finally {
    await w.down();
  }
});

test("--stop-after counts the turn the wrap-up starts in place of the one it ended, so a tool that can't take a mid-turn message is still stopped in time", async () => {
  const w = await paired("stop-carry", {}, undefined, { daemon: { everyMs: 20 } });
  try {
    const d = w.daemons[0];
    const running = new Set<string>();
    let restartedAt = 0;
    d.runtime.isRunning = ((id: string) => running.has(id)) as never;
    d.runtime.stop = ((id: string) => {
      running.delete(id);
      d.store.patchThread(id, { status: "done" });
    }) as never;
    d.runtime.send = (async (id: string) => {
      restartedAt = Date.now();
      running.add(id);
      d.store.patchThread(id, { status: "running", turns: d.store.thread(id).turns + 1 });
    }) as never;
    working(d, w.home, "th_long");
    // A second between the two: closer, a busy computer looks once for both, and stops it with no wrap-up at all.
    d.store.patchThread("th_long", { guard: { wrapMs: 1500, stopMs: 2500 } });
    running.add("th_long");
    await until_(() => d.store.timeline("th_long").some((x) => x.kind === "error"), "the stop");
    assert.ok(restartedAt > 0, "the wrap-up ended the turn and started the next");
    // About 1000 as it is, and 2500 were the new turn given a time of its own.
    assert.ok(Date.now() - restartedAt < 2000, `stopped ${Date.now() - restartedAt} ms into the new turn: the run's time went on counting`);
    assert.match((d.store.timeline("th_long").find((x) => x.kind === "error") as { message: string }).message, /past its --stop-after/);
  } finally {
    await w.down();
  }
});

test("liner stop the moment a session goes limited, before its first retry is planned, keeps that retry from happening", async () => {
  const w = await paired("retry-stop-first", {}, undefined, { daemon: { retryMs: [50, 50], everyMs: 150 } });
  try {
    const d = w.daemons[0];
    const sends: string[] = [];
    d.runtime.send = (async (_id: string, text: string) => void sends.push(text)) as never;
    working(d, w.home, "th_sf");
    d.store.patchThread("th_sf", { status: "limited", limit: { message: "Rate limit reached.", provider: "opencode.e1" } });
    assert.equal(d.store.thread("th_sf").retry, undefined, "no retry planned yet");
    assert.equal((await w.cli("stop", "th_sf", "--json")).code, 0);
    await new Promise((r) => setTimeout(r, 600));
    assert.deepEqual(sends, []);
    assert.equal(d.store.thread("th_sf").retry?.gaveUp, true);
  } finally {
    await w.down();
  }
});
