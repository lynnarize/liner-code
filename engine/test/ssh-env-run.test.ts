/*
  A whole run of adding an environment over SSH (ssh-env.ts), against the fake ssh of ssh-env-fake.ts: the probe and the
  scripts run for real in a temp home that stands for the server, the package is copied over stdin and checked there, the
  tunnel is a real forward from a Unix socket to the SSH door, and this repo's own headless CLI pairs through it with the engine's real
  Computers. Its daemon is stopped at the end. Nothing touches a real server, ~/.ssh or the network.
  Run with `node --test engine/test/ssh-env-run.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { SshRun } from "../../contracts/src/index.ts";
import { Computers } from "../src/computers.ts";
import { SshEnv } from "../src/ssh-env.ts";
import { Store } from "../src/store.ts";
import { VERSION } from "../src/version.ts";
import { fakeSsh, tarball } from "./ssh-env-fake.ts";

async function until<T>(f: () => T | undefined | false, ms: number, what: string): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = f();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await wait(50);
  }
}

test("Adding a server over SSH runs the six steps, pairs through a socket in its 0700 Liner folder with no code typed, and keeps the tunnel; adding it again doesn't pair twice", { timeout: 120_000 }, async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-sshrun-")));
  const store = new Store(home);
  store.setSettings({ endpoints: [{ id: "or", label: "OpenRouter", url: "https://openrouter.ai/api/v1", protocol: "chat", models: ["m"] }, { id: "ds", label: "DeepSeek", url: "https://api.deepseek.com/v1", protocol: "chat", models: ["d"] }] });
  const pack = tarball(home, VERSION);
  const computers = new Computers({ store, key: () => undefined, door: () => ({ on: false, port: 0 }), env: { HOME: home }, pack, inboxWaitMs: 1000 });
  const fake = fakeSsh();
  // Liner's folder there is open to others, and a socket file is left from a tunnel that dropped: the run fixes the one and
  // removes the other, or sshd (as the fake does) would refuse the forward.
  const lh = join(fake.remoteHome, ".liner-headless");
  mkdirSync(lh, { recursive: true });
  chmodSync(lh, 0o755);
  writeFileSync(join(lh, "mac.sock"), "");
  const sock = join(lh, "mac.sock");
  const envs = new SshEnv({ computers, store, env: fake.env, log: () => {} });
  const daemonFile = join(fake.remoteHome, ".liner-headless", "headless.json");
  try {
    const { runId } = envs.add("devbox");
    const run = (await until(() => {
      const r = envs.run(runId);
      return r.computerId || r.problem ? r : undefined;
    }, 90_000, "the run to end")) as SshRun;
    assert.equal(run.problem, undefined, JSON.stringify(run));
    assert.deepEqual(run.steps.map((s) => s.state), ["done", "done", "done", "done", "done", "done"]);
    const fact = Object.fromEntries(run.steps.map((s) => [s.key, s.fact]));
    assert.match(fact.reach!, /^\S+ [\d.]+ · \d+ cores · [\d.]+ GB free$/);
    assert.match(fact.node!, /^2\d\.\d+ found$/);
    assert.match(fact.copy!, new RegExp(`^${VERSION.replace(/\./g, "\\.")} · [\\d.]+ MB · checksum matches$`));
    assert.equal(fact.start, "A launch agent: it comes back when you sign in there");
    assert.equal(fact.pair, "No code to type, no port opened");
    assert.equal(fact.keys, "OpenRouter · DeepSeek");

    // The computer, set up as the person's own server: every endpoint, Go off, asks first, keys kept there, and its tunnel.
    const c = computers.list().find((x) => x.id === run.computerId)!;
    assert.equal(c.name, "devbox");
    assert.deepEqual(c.endpoints, ["or", "ds"]);
    assert.equal(c.opencodeGo, false);
    assert.equal(c.access, "ask");
    assert.equal(c.keepKeys, true);
    assert.deepEqual(c.ssh, { target: "devbox", socket: sock });
    // One forward, from the socket (never a TCP port there) to the door here, with no stale socket to trip on.
    const tunnels = fake.calls().filter((a) => a.includes("-R"));
    assert.equal(tunnels.length, 1);
    assert.equal(tunnels[0][tunnels[0].indexOf("-R") + 1], `${sock}:127.0.0.1:${envs.doorPort()}`);
    assert.ok(tunnels[0].includes("StreamLocalBindUnlink=yes") && tunnels[0].includes("ExitOnForwardFailure=yes"));
    assert.equal(statSync(lh).mode & 0o777, 0o700, "Liner's folder there is the person's alone");

    // Over there: the package checked and installed under Liner's own folder, the pairing pointing at the tunnel's end.
    const npm = readFileSync(join(fake.remoteHome, "npm-calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
    assert.deepEqual(npm[0].slice(0, 3), ["install", "--prefix", join(fake.remoteHome, ".liner-headless", "app")]);
    assert.ok(npm[0].includes("--omit=optional") && !npm[0].includes("-g"));
    const pairing = JSON.parse(readFileSync(join(fake.remoteHome, ".liner-headless", "pairing.json"), "utf8")) as { to: string; computerId: string };
    assert.equal(pairing.to, `unix:${sock}`);
    assert.equal(pairing.computerId, c.id);
    assert.ok(existsSync(join(fake.remoteHome, "Library", "LaunchAgents", "dev.linercode.headless.plist")));

    // The headless there calls in through the tunnel, and the link reads connected.
    await until(() => (computers.list().find((x) => x.id === c.id)?.seenAt ?? 0) > c.pairedAt, 30_000, "the computer to call in");
    assert.equal(envs.linkStates()[c.id].state, "connected");

    // Nothing in any call takes a host key on trust or asks for a password, and no person-typed text went into a script.
    for (const a of fake.calls()) {
      assert.ok(a.includes("BatchMode=yes"));
      assert.ok(!a.some((x) => /StrictHostKeyChecking|accept-new|PasswordAuthentication=yes/i.test(x)));
      assert.equal(a[a.indexOf("--") + 1], "devbox");
    }

    // Added again: found paired with this Mac, so it ends with the same computer and no second pairing.
    const again = envs.add("devbox").runId;
    const second = (await until(() => {
      const r = envs.run(again);
      return r.computerId || r.problem ? r : undefined;
    }, 60_000, "the second run")) as SshRun;
    assert.equal(second.problem, undefined, JSON.stringify(second));
    assert.equal(second.computerId, c.id);
    assert.equal(second.steps.find((s) => s.key === "pair")?.fact, "Already paired with this Mac");
    assert.equal(second.steps.find((s) => s.key === "copy")?.fact, `${VERSION} · already there`);
    assert.equal(computers.list().length, 1);
    // Its folder was checked again, which removes the socket, so its kept tunnel was started afresh: one more, and connected.
    assert.equal(fake.calls().filter((a) => a.includes("-R")).length, 2);
    await until(() => envs.linkStates()[c.id].state === "connected", 30_000, "the kept tunnel to read connected again");
  } finally {
    envs.stop();
    try {
      const d = JSON.parse(readFileSync(daemonFile, "utf8")) as { pid: number };
      process.kill(d.pid, "SIGTERM");
    } catch {
      // never started
    }
  }
});

test("Cancelling a run stops what runs and forgets a computer it had half paired", { timeout: 60_000 }, async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-sshrun-")));
  const store = new Store(home);
  const computers = new Computers({ store, key: () => undefined, door: () => ({ on: false, port: 0 }), env: { HOME: home }, pack: tarball(home, VERSION) });
  const fake = fakeSsh();
  const envs = new SshEnv({ computers, store, env: fake.env, log: () => {} });
  try {
    const { runId } = envs.add("devbox");
    // Paired here, and the start step not yet over (liner start still waits for its daemon there).
    await until(() => computers.list().length === 1 && envs.run(runId).steps.find((s) => s.key === "start")?.state === "working", 60_000, "the pairing");
    envs.cancel(runId);
    const r = envs.run(runId);
    assert.deepEqual(r.problem, { kind: "other", message: "Stopped." });
    assert.ok(r.steps.every((s) => s.state !== "working"));
    assert.equal(r.computerId, undefined);
    assert.equal(computers.list().length, 0, "the half-paired computer is forgotten");
    await wait(500);
    assert.equal(computers.list().length, 0);
    assert.equal(fake.tunnels().every((t) => !alive(t.pid)), true, "its tunnel stopped");
    assert.equal(envs.doorPort(), undefined, "the door closes with the run");
    // What it started there goes too: no pairing, no service, and the daemon stopped.
    const lh = join(fake.remoteHome, ".liner-headless");
    await until(() => !existsSync(join(lh, "pairing.json")) && !daemonAlive(lh), 40_000, "the daemon there to be stopped");
    assert.ok(!existsSync(join(fake.remoteHome, "Library", "LaunchAgents", "dev.linercode.headless.plist")));
  } finally {
    envs.stop();
    try {
      process.kill((JSON.parse(readFileSync(join(fake.remoteHome, ".liner-headless", "headless.json"), "utf8")) as { pid: number }).pid, "SIGTERM");
    } catch {
      // never started
    }
  }
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Whether the daemon a headless.json in `lh` names still runs. */
const daemonAlive = (lh: string) => {
  try {
    return alive((JSON.parse(readFileSync(join(lh, "headless.json"), "utf8")) as { pid: number }).pid);
  } catch {
    return false;
  }
};

test("A run pairs on the same code where the line of the computer that had the server took its socket's place just then, and says there that it pairs only while it does", { timeout: 120_000 }, async (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-sshrun-")));
  const store = new Store(home);
  const computers = new Computers({ store, key: () => undefined, door: () => ({ on: false, port: 0 }), env: { HOME: home }, pack: tarball(home, VERSION), inboxWaitMs: 1000 });
  const fake = fakeSsh();
  const lh = join(fake.remoteHome, ".liner-headless");
  const envs = new SshEnv({ computers, store, env: fake.env, log: () => {} });
  // The other Mac's door, which knows no such code. Its line comes up once the folder was made ready, before this run's own can.
  let asked = 0;
  const other = createServer((req, res) => {
    if (req.method === "POST") asked++;
    res.writeHead(403, { "content-type": "application/json" }).end(JSON.stringify({ error: "That code isn't right." }));
  });
  const code = computers.pairCode.bind(computers);
  let codes = 0;
  computers.pairCode = (...a) => {
    codes++;
    assert.ok(existsSync(join(lh, "pairing-now")), "it is said there before the line comes up");
    other.listen(join(lh, "mac.sock"));
    return code(...a);
  };
  t.after(() => {
    envs.stop();
    other.closeAllConnections();
    other.close();
    try {
      process.kill((JSON.parse(readFileSync(join(lh, "headless.json"), "utf8")) as { pid: number }).pid, "SIGTERM");
    } catch {
      // never started
    }
  });
  const { runId } = envs.add("devbox");
  const run = await until(() => ((r) => (r.computerId || r.problem ? r : undefined))(envs.run(runId)), 90_000, "the run to end");
  assert.equal(run.problem, undefined, JSON.stringify(run));
  assert.deepEqual([asked, codes, computers.list().length], [1, 1, 1]);
  assert.ok(!existsSync(join(lh, "pairing-now")));
});

test("A run whose tunnel can't carry the pairing installs no service there and says why", { timeout: 60_000 }, async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-sshrun-")));
  const store = new Store(home);
  const computers = new Computers({ store, key: () => undefined, door: () => ({ on: false, port: 0 }), env: { HOME: home }, pack: tarball(home, VERSION) });
  const fake = fakeSsh();
  // The forward dies at once: ssh being started proves nothing, so the run waits for evidence and gets none.
  fake.set({ tunnelDiesMs: 1 });
  const envs = new SshEnv({ computers, store, env: fake.env, log: () => {} });
  try {
    const { runId } = envs.add("devbox");
    const run = (await until(() => {
      const r = envs.run(runId);
      return r.computerId || r.problem ? r : undefined;
    }, 60_000, "the run to end")) as SshRun;
    assert.equal(run.computerId, undefined);
    assert.equal(run.problem?.kind, "unreachable");
    assert.match(run.problem!.message, /couldn't reach this Mac through the SSH tunnel: devbox didn't answer: Connection to devbox closed by remote host\./);
    assert.equal(run.steps.find((s) => s.key === "start")?.state, "failed");
    assert.ok(!existsSync(join(fake.remoteHome, "Library", "LaunchAgents", "dev.linercode.headless.plist")), "no service for a computer that never paired");
    assert.equal(computers.list().length, 0);
  } finally {
    envs.stop();
  }
});
