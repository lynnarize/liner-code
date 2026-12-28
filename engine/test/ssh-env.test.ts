/*
  Environments over SSH (ssh-env.ts): the SSH config read for the list, a target that could be read as an option refused, each
  problem a run stops with, the door's own checks, a tunnel kept open and given up on forget, and a session started there
  from Home. Every ssh is a fake one on a temp PATH (ssh-env-fake.ts), every home a temp folder: nothing here touches a real
  server or ~/.ssh. The whole run, paired for real through the fake tunnel, is ssh-env-run.test.ts.
  Run with `node --test engine/test/ssh-env.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { shortTmpdir, tmpdir } from "./temp.ts";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { SshRun } from "../../contracts/src/index.ts";
import { Computers } from "../src/computers.ts";
import { cleanupScript, NODE_VERSION, okTarget, pairScript, pasteable, platformOf, PREPARE_PAIR, problemOf, SshEnv, sshArgs, sshHosts, socketOf, startOn } from "../src/ssh-env.ts";
import { Door, doorUrl } from "../src/headless/door.ts";
import { Store } from "../src/store.ts";
import { fakeSsh, tarball, type FakeSsh } from "./ssh-env-fake.ts";
import { VERSION } from "../src/version.ts";

const temp = () => realpathSync(mkdtempSync(join(tmpdir(), "lc-sshenv-")));

function rig(o: { pack?: string | null; fake?: FakeSsh; nodeDist?: { url: string; sha256: Record<string, string> } } = {}) {
  const home = temp();
  const store = new Store(home);
  const computers = new Computers({ store, key: () => undefined, door: () => ({ on: false, port: 0 }), env: { HOME: home }, pack: o.pack ?? null, inboxWaitMs: 200 });
  const fake = o.fake ?? fakeSsh();
  const envs = new SshEnv({ computers, store, env: fake.env, log: () => {}, retryMs: { first: 100, max: 400 }, forgetHoldMs: 200, ...(o.nodeDist ? { nodeDist: o.nodeDist } : {}) });
  return { home, store, computers, fake, envs };
}

async function until<T>(f: () => T | undefined | false, ms = 10_000, what = "it"): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = f();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await wait(30);
  }
}
const ended = (envs: SshEnv, id: string) => until(() => {
  const r = envs.run(id);
  return r.computerId || r.problem ? r : undefined;
}, 20_000, "the run to end") as Promise<SshRun>;

/** A GET to the door with the Host and headers a test picks (fetch can't set Host). */
function get(port: number, path: string, headers: Record<string, string>) {
  return new Promise<number>((resolve, reject) => {
    const r = request({ host: "127.0.0.1", port, path, method: "GET", headers }, (res) => (res.resume(), resolve(res.statusCode ?? 0)));
    r.on("error", reject);
    r.end();
  });
}

/** A computer paired through the SSH door with a code made without Liner MCP, as a run's pair step does. */
async function pairThroughDoor(r: ReturnType<typeof rig>, name = "devbox", runners: string[] = []) {
  const port = await r.envs.openDoor();
  const code = r.computers.pairCode(name);
  const res = await fetch(`http://127.0.0.1:${port}/computers/v1/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: "ignored", facts: { platform: "linux", arch: "x64", cores: 4, memoryTotal: 8e9, memoryFree: 6e9, node: "24.11.0", version: "0", runners, maxAgents: 2 } }) });
  assert.equal(res.status, 200);
  return (await res.json()) as { computerId: string; key: string };
}

test("The SSH config lists plain Host names with their User, HostName and Port, follows Includes, and leaves patterns, Match blocks and key files out", () => {
  const home = temp();
  const ssh = join(home, ".ssh");
  mkdirSync(join(ssh, "conf.d"), { recursive: true });
  writeFileSync(
    join(ssh, "config"),
    [
      "# mine",
      "Host devbox build-1",
      "  HostName 203.0.113.7",
      "  User me",
      "  Port 2222",
      "Host devbox",
      "  User someone-else",
      "Host * !nope web?",
      "  User everyone",
      "Host -oProxyCommand=evil",
      "Include conf.d/*.conf",
      "Include ~/.ssh/id_ed25519",
      "Match host other",
      "  User matched",
      'Host "quoted"',
      "  HostName=q.example.com",
      "",
    ].join("\n"),
  );
  writeFileSync(join(ssh, "conf.d", "a.conf"), "Host other\n  User ann\n");
  writeFileSync(join(ssh, "conf.d", "b.txt"), "Host skipped\n");
  writeFileSync(join(ssh, "id_ed25519"), "Host fromakey\n");
  const hosts = sshHosts(home);
  assert.deepEqual(hosts, [
    { alias: "devbox", hostname: "203.0.113.7", user: "me", port: 2222 },
    { alias: "build-1", hostname: "203.0.113.7", user: "me", port: 2222 },
    { alias: "other", user: "ann" },
    { alias: "quoted", hostname: "q.example.com" },
  ]);
  assert.deepEqual(sshHosts(temp()), [], "no config is an empty list");
});

test("A target that could be read as an option is refused, and every ssh gets the target after --", () => {
  assert.equal(okTarget("devbox"), true);
  assert.equal(okTarget("me@203.0.113.7"), true);
  assert.equal(okTarget("me@[2001:db8::1]"), true);
  for (const bad of ["-oProxyCommand=touch /tmp/x", "dev box", "a;b", "$(x)", "", "a\nb", "x".repeat(256)]) assert.equal(okTarget(bad), false, bad);
  const args = sshArgs("devbox", ["sh", "-s"]);
  assert.deepEqual(args.slice(-4), ["--", "devbox", "sh", "-s"]);
  assert.ok(args.includes("BatchMode=yes"));
  assert.ok(!args.join(" ").includes("StrictHostKeyChecking"));
  assert.throws(() => sshArgs("-oProxyCommand=x", []));
  const r = rig();
  assert.throws(() => r.envs.add("-oProxyCommand=touch /tmp/pwned"), /isn't a server name/);
  assert.equal(r.fake.calls().length, 0, "no ssh ran for it");
});

test("Each way reaching a server fails is its own problem: an unchecked or changed host key, keys refused, no answer, a system headless doesn't run on", async () => {
  const r = rig();
  try {
    r.fake.set({ fail: "host-key" });
    let run = await ended(r.envs, r.envs.add("devbox").runId);
    assert.equal(run.problem?.kind, "host-key");
    assert.equal(run.problem?.command, "ssh devbox");
    assert.equal(run.steps[0].state, "failed");
    assert.ok(run.steps.slice(1).every((s) => s.state === "waiting"));
    r.fake.set({ fail: "changed" });
    run = await ended(r.envs, r.envs.add("devbox").runId);
    assert.equal(run.problem?.kind, "host-key");
    assert.match(run.problem!.message, /has changed/);
    r.fake.set({ fail: "key" });
    run = await ended(r.envs, r.envs.add("me@devbox").runId);
    assert.equal(run.problem?.kind, "key");
    assert.equal(run.problem?.command, "ssh-copy-id me@devbox");
    // A target with characters a shell reads is quoted in the line to paste ([ ] are a pattern in zsh).
    run = await ended(r.envs, r.envs.add("me@[::1]").runId);
    assert.equal(run.problem?.command, "ssh-copy-id 'me@[::1]'");
    r.fake.set({ fail: "unreachable" });
    run = await ended(r.envs, r.envs.add("devbox").runId);
    assert.equal(run.problem?.kind, "unreachable");
    assert.match(run.problem!.message, /^devbox didn't answer: ssh: Could not resolve hostname/);
    assert.ok(run.problem!.message.length < 260);
    // A server that says it is FreeBSD.
    r.fake.set({ fail: undefined });
    writeFileSync(join(r.fake.remoteBin, "uname"), '#!/bin/sh\ncase "$1" in -s) echo FreeBSD;; -m) echo amd64;; esac\n', { mode: 0o755 });
    run = await ended(r.envs, r.envs.add("devbox").runId);
    assert.equal(run.problem?.kind, "platform");
    assert.match(run.problem!.message, /Linux and macOS.*FreeBSD amd64/);
    // Never a host key taken on trust, never a password asked for.
    for (const c of r.fake.calls()) {
      assert.ok(!c.some((a) => /StrictHostKeyChecking|accept-new/i.test(a)), c.join(" "));
      assert.ok(c.includes("BatchMode=yes"));
      assert.equal(c[c.indexOf("--") + 1].startsWith("-"), false);
    }
  } finally {
    r.envs.stop();
  }
});

test("A server without Node 24 stops at the node step; Fetch Node carries the same run on, fetching a build checked against its SHA-256", async () => {
  // This computer stands for the server: its own system names the build.
  const platform = platformOf(execFileSync("uname", ["-s"], { encoding: "utf8" }).trim(), execFileSync("uname", ["-m"], { encoding: "utf8" }).trim())!;
  const root = temp();
  const folder = join(root, `node-v${NODE_VERSION}-${platform}`);
  mkdirSync(join(folder, "bin"), { recursive: true });
  writeFileSync(join(folder, "bin", "node"), `#!/bin/sh\necho v${NODE_VERSION}\n`, { mode: 0o755 });
  execFileSync("tar", ["-czf", join(root, "node.tar.gz"), "-C", root, `node-v${NODE_VERSION}-${platform}`]);
  const bytes = readFileSync(join(root, "node.tar.gz"));
  const asked: string[] = [];
  // A Liner Code that runs on this Mac looks for a page on every local port: its look at "/" is none of ours.
  const server = createServer((req, res) => (req.url !== "/" && asked.push(req.url ?? ""), res.writeHead(200).end(bytes)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/dist`;
  const right = createHash("sha256").update(bytes).digest("hex");
  const r = rig({ nodeDist: { url, sha256: { [platform]: right } } });
  try {
    const empty = join(root, "empty-bin");
    mkdirSync(empty);
    r.fake.set({ path: `${empty}:/usr/bin:/bin` });
    const first = r.envs.add("devbox").runId;
    let run = await ended(r.envs, first);
    assert.equal(run.problem?.kind, "node");
    assert.match(run.problem!.message, /devbox has no Node\. Liner Code headless needs Node 24 or newer/);
    assert.equal(run.steps[0].state, "done");
    assert.equal(run.steps[1].state, "failed");
    assert.equal(asked.length, 0, "nothing is fetched until the person asks");
    const again = r.envs.add("devbox", true).runId;
    assert.equal(again, first, "the same run carries on");
    run = await ended(r.envs, again);
    assert.deepEqual(asked, [`/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-${platform}.tar.gz`]);
    assert.equal(run.steps[1].state, "done");
    assert.equal(run.steps[1].fact, `${NODE_VERSION.split(".").slice(0, 2).join(".")} fetched`);
    // No package carried here: it stops at the copy step.
    assert.equal(run.problem?.kind, "package");
    assert.equal(readFileSync(join(r.fake.remoteHome, ".liner-headless", "node", "bin", "node"), "utf8").includes(NODE_VERSION), true);
  } finally {
    r.envs.stop();
    server.close();
  }
});

test("Fetched Node that doesn't match its pinned SHA-256 is thrown away and not used", async () => {
  const platform = platformOf(execFileSync("uname", ["-s"], { encoding: "utf8" }).trim(), execFileSync("uname", ["-m"], { encoding: "utf8" }).trim())!;
  const server = createServer((_req, res) => res.writeHead(200).end("not node"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const r = rig({ nodeDist: { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, sha256: { [platform]: "0".repeat(64) } } });
  try {
    const empty = join(temp(), "bin");
    mkdirSync(empty);
    r.fake.set({ path: `${empty}:/usr/bin:/bin` });
    const run = await ended(r.envs, r.envs.add("devbox", true).runId);
    assert.equal(run.problem?.kind, "other");
    assert.match(run.problem!.message, /isn't the one Liner Code expects/);
    assert.throws(() => readFileSync(join(r.fake.remoteHome, ".liner-headless", "node", "bin", "node")));
  } finally {
    r.envs.stop();
    server.close();
  }
});

test("A Liner Code with no headless package stops at the copy step with the package problem", async () => {
  const r = rig({ pack: null });
  try {
    const run = await ended(r.envs, r.envs.add("devbox").runId);
    assert.equal(run.problem?.kind, "package");
    assert.deepEqual(run.steps.map((s) => s.state), ["done", "done", "failed", "waiting", "waiting", "waiting"]);
    assert.match(run.steps[0].fact ?? "", /cores · [\d.]+ GB free$/);
    assert.match(run.steps[1].fact ?? "", /^\d+\.\d+ found$/);
    assert.equal(r.envs.doorPort(), undefined, "the door closes once no run needs it");
  } finally {
    r.envs.stop();
  }
});

test("The SSH door answers only a loopback Host on any port or none, never a request with an Origin, and only under the computers path", async () => {
  const r = rig();
  try {
    const port = await r.envs.openDoor();
    assert.equal(await get(port, "/computers/v1/pair", { host: "127.0.0.1:47123" }), 405, "a loopback Host with the tunnel's port reaches the door");
    assert.equal(await get(port, "/computers/v1/pair", { host: "localhost:47999" }), 405);
    assert.equal(await get(port, "/computers/v1/pair", { host: "evil.example:80" }), 403);
    assert.equal(await get(port, "/computers/v1/pair", { host: "localhost" }), 405, "a Host without a port, as a call through the tunnel's socket sends");
    assert.equal(await get(port, "/computers/v1/pair", { host: "localhost.evil.example" }), 403);
    assert.equal(await get(port, "/computers/v1/pair", { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}` }), 403);
    assert.equal(await get(port, "/computers/v1/pair", { host: `127.0.0.1:${port}`, origin: "null" }), 403);
    assert.equal(await get(port, "/mcp", { host: `127.0.0.1:${port}` }), 404);
    assert.equal(await get(port, "/computers/v1/config", { host: `127.0.0.1:${port}` }), 401, "a computer's own calls need its key, as at the public door");
  } finally {
    r.envs.stop();
  }
});

test("A pairing code made for the SSH door needs no Liner MCP listener, works once, and is gone when dropped", async () => {
  const r = rig();
  try {
    assert.throws(() => r.computers.pair(), /Let apps outside Liner Code in first/, "the code way still needs Liner MCP");
    const { computerId } = await pairThroughDoor(r, "devbox");
    assert.equal(r.computers.list()[0].id, computerId);
    assert.equal(r.computers.list()[0].name, "devbox", "named as the run asked");
    const port = r.envs.doorPort()!;
    const code = r.computers.pairCode("x");
    r.computers.dropCode(code);
    const res = await fetch(`http://127.0.0.1:${port}/computers/v1/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: "x", facts: {} }) });
    assert.equal(res.status, 403);
  } finally {
    r.envs.stop();
  }
});

test("A kept tunnel reads connected only once the computer calls in through it, is started again after ssh exits, and reports how it stands", async () => {
  const r = rig();
  try {
    const { computerId, key } = await pairThroughDoor(r);
    const socket = join(r.fake.remoteHome, ".liner-headless", "mac.sock");
    r.computers.setSsh(computerId, { target: "devbox", socket });
    assert.deepEqual(r.computers.list()[0].ssh, { target: "devbox", socket });
    await r.envs.start();
    await until(() => r.fake.tunnels().length >= 1, 5000, "the tunnel");
    // ssh is up, and the computer was heard from at pairing, before it: no evidence yet that anything comes through.
    await wait(300);
    assert.equal(r.envs.linkStates()[computerId].state, "connecting");
    // A call through the socket, as the headless there makes: now it is connected.
    const door = new Door(`unix:${socket}`, key, fetch, join(r.fake.remoteHome, ".liner-headless"));
    await door.config();
    assert.equal(r.envs.linkStates()[computerId].state, "connected");
    r.fake.set({ tunnelDiesMs: 400 });
    process.kill(r.fake.tunnels()[0].pid, "SIGTERM");
    // Each new tunnel finds the socket the last one left: the folder check there removes it first.
    await until(() => r.fake.tunnels().length >= 3, 10_000, "three tunnels");
    const calls = r.fake.calls().filter((c) => c.includes("-R"));
    assert.ok(calls.every((c) => c[c.indexOf("-R") + 1] === `${socket}:127.0.0.1:${r.envs.doorPort()}`));
    assert.ok(calls.every((c) => c.includes("ExitOnForwardFailure=yes") && c.includes("StreamLocalBindUnlink=yes") && c.includes("ServerAliveInterval=15")));
    // Down for good: offline, with why.
    r.fake.set({ fail: "unreachable", tunnelDiesMs: undefined });
    await until(() => r.envs.linkStates()[computerId]?.state === "offline" && /Could not resolve/.test(r.envs.linkStates()[computerId].error ?? ""), 5000, "offline");
    assert.match(r.envs.linkStates()[computerId].error ?? "", /^devbox didn't answer: ssh: Could not resolve hostname/);
  } finally {
    r.envs.stop();
  }
});

test("A server whose home other accounts can write gets no Node and no package unpacked in it, as it gets no tunnel", async () => {
  const pack = tarball(temp(), VERSION);
  const r = rig({ pack });
  try {
    // Another account there could swap the package between its checksum and npm, and npm runs what a package says.
    chmodSync(r.fake.remoteHome, 0o775);
    const run = await ended(r.envs, r.envs.add("devbox").runId);
    assert.equal(run.problem?.kind, "other");
    assert.match(run.problem!.message, /can be written by other accounts there/);
    assert.equal(run.steps.find((s) => s.key === "copy")?.state, "failed");
    assert.ok(!existsSync(join(r.fake.remoteHome, "npm-calls.jsonl")), "npm never ran there");
    assert.ok(!existsSync(join(r.fake.remoteHome, ".liner-headless", "app")), "nothing was installed");
  } finally {
    chmodSync(r.fake.remoteHome, 0o755);
    r.envs.stop();
  }
});

test("A tunnel never rides on a shared ssh connection, so stopping its ssh takes its forward down", async () => {
  const r = rig();
  try {
    const { computerId } = await pairThroughDoor(r);
    r.computers.setSsh(computerId, { target: "devbox", socket: join(r.fake.remoteHome, ".liner-headless", "mac.sock") });
    await r.envs.start();
    await until(() => r.fake.tunnels().length >= 1, 5000, "the tunnel");
    // With ControlMaster in the person's SSH config the forward would belong to the shared master, which outlives this ssh.
    const tunnel = r.fake.calls().find((c) => c.includes("-R"))!;
    assert.ok(tunnel.indexOf("ControlPath=none") > 0 && tunnel.indexOf("ControlPath=none") < tunnel.indexOf("--"), tunnel.join(" "));
  } finally {
    r.envs.stop();
  }
});

test("Forgetting an SSH environment keeps its tunnel a moment for the forget to be heard, then removes the service and daemon there, stops the tunnel and closes the door", async () => {
  const r = rig();
  try {
    const { computerId } = await pairThroughDoor(r);
    const lh = join(r.fake.remoteHome, ".liner-headless");
    const via = { target: "devbox", socket: join(lh, "mac.sock") };
    r.computers.setSsh(computerId, via);
    // What a run left there: its pairing, and a `liner` that writes down what it is asked.
    mkdirSync(join(lh, "app", "node_modules", ".bin"), { recursive: true });
    writeFileSync(join(lh, "pairing.json"), JSON.stringify({ to: `unix:${via.socket}`, computerId, key: "lcc_x" }, null, 2));
    writeFileSync(join(lh, "app", "node_modules", ".bin", "liner"), `#!/bin/sh\necho "$*" >> "${join(r.fake.remoteHome, "liner-calls.txt")}"\n`, { mode: 0o755 });
    await r.envs.start();
    await until(() => r.fake.tunnels().length, 5000, "the tunnel");
    const pid = r.fake.tunnels()[0].pid;
    r.computers.forget(computerId);
    r.envs.forgotten(computerId, via);
    assert.ok(alive(pid), "still up right after");
    assert.ok(r.envs.doorPort(), "and the door with it");
    await until(() => !alive(pid), 10_000, "the tunnel to stop");
    const asked = readFileSync(join(r.fake.remoteHome, "liner-calls.txt"), "utf8").trim().split("\n");
    assert.deepEqual(asked, ["service remove --json", "quit --json", "quit --json"]);
    assert.ok(!existsSync(join(lh, "pairing.json")), "its pairing there is gone, so a daemon still starting ends at once");
    await until(() => r.envs.doorPort() === undefined, 5000, "the door to close");
    assert.deepEqual(r.envs.linkStates(), {});
  } finally {
    r.envs.stop();
  }
});

test("A server that was paired with another computer since keeps that one's socket and pairing: the line of this Mac's is not put in their place, and says why", async () => {
  const r = rig();
  try {
    const { computerId } = await pairThroughDoor(r);
    const lh = join(r.fake.remoteHome, ".liner-headless");
    r.computers.setSsh(computerId, { target: "devbox", socket: join(lh, "mac.sock") });
    mkdirSync(lh, { mode: 0o700 });
    const paired = (id: string, more: object = {}) => writeFileSync(join(lh, "pairing.json"), `${JSON.stringify({ to: `unix:${join(lh, "mac.sock")}`, computerId: id, key: "lcc_x", ...more }, null, 2)}\n`);
    paired("c_theirs");
    writeFileSync(join(lh, "mac.sock"), "theirs");
    await r.envs.start();
    await until(() => r.envs.isTaken(computerId), 5000, "it to be found");
    assert.equal(r.envs.linkStates()[computerId].error, "Another computer uses devbox for sessions.");
    assert.equal(readFileSync(join(lh, "mac.sock"), "utf8"), "theirs");
    assert.equal(r.fake.tunnels().length, 0);
    assert.deepEqual(await r.envs.pairing("devbox"), { id: "c_theirs", away: false });
    assert.equal(await r.envs.letGo(computerId, "devbox"), true, "nothing of this Mac's is there to take off");
    assert.ok(existsSync(join(lh, "pairing.json")));
    // Turned away by the other one it is nobody's, and this Mac's line comes up again by itself.
    paired("c_theirs", { unpaired: "Turned away." });
    await until(() => r.fake.tunnels().length, 5000, "the tunnel");
    assert.equal(r.envs.isTaken(computerId), false);
  } finally {
    r.envs.stop();
  }
});

test("A server that another computer is being paired with keeps that run's socket: the line of the one that had it stays away until it is over, and a run that never ended holds it off for minutes only", async () => {
  const r = rig();
  try {
    const { computerId } = await pairThroughDoor(r);
    const lh = join(r.fake.remoteHome, ".liner-headless");
    r.computers.setSsh(computerId, { target: "devbox", socket: join(lh, "mac.sock") });
    mkdirSync(lh, { mode: 0o700 });
    // Its own pairing still stands there: the other one's is written only once its code was answered.
    writeFileSync(join(lh, "pairing.json"), `${JSON.stringify({ to: `unix:${join(lh, "mac.sock")}`, computerId, key: "lcc_x" }, null, 2)}\n`);
    assert.match(execFileSync("sh", ["-s"], { input: PREPARE_PAIR, env: { HOME: r.fake.remoteHome, PATH: "/usr/bin:/bin" }, encoding: "utf8" }), /LINER ready=1/);
    writeFileSync(join(lh, "mac.sock"), "the run's");
    await r.envs.start();
    await until(() => r.envs.linkStates()[computerId].error, 5000, "it to be looked at");
    assert.equal(r.envs.linkStates()[computerId].error, "devbox is being linked to a computer now.");
    await wait(600);
    assert.equal(readFileSync(join(lh, "mac.sock"), "utf8"), "the run's");
    assert.deepEqual([r.fake.tunnels().length, r.envs.isTaken(computerId)], [0, false]);
    const long = Date.now() / 1000 - 4 * 60;
    utimesSync(join(lh, "pairing-now"), long, long);
    await until(() => r.fake.tunnels().length, 5000, "the tunnel");
  } finally {
    r.envs.stop();
  }
});

test("A computer in the list paired again keeps its id, its name and what it may use: its old key opens nothing, and its numbering starts afresh", async () => {
  const r = rig();
  try {
    const { computerId, key } = await pairThroughDoor(r);
    r.computers.update(computerId, { name: "My own", access: "edits" });
    const port = r.envs.doorPort()!;
    const push = (k: string, epoch: string, seq: number) => fetch(`http://127.0.0.1:${port}/computers/v1/events`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${k}` }, body: JSON.stringify({ epoch, events: [{ seq, event: { type: "x" } }] }) });
    assert.deepEqual(await (await push(key, "one", 40)).json(), { ack: 40 });
    const res = await fetch(`http://127.0.0.1:${port}/computers/v1/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: r.computers.pairCode("ignored", computerId), name: "x" }) });
    const again = (await res.json()) as { computerId: string; key: string };
    assert.equal(again.computerId, computerId);
    assert.notEqual(again.key, key);
    assert.deepEqual(r.computers.list().map((c) => [c.id, c.name, c.access]), [[computerId, "My own", "edits"]]);
    assert.equal((await push(key, "one", 41)).status, 401);
    assert.deepEqual(await (await push(again.key, "two", 1)).json(), { ack: 1 });
    assert.equal(r.computers.list()[0].twoCopiesAt, undefined);
  } finally {
    r.envs.stop();
  }
});

test("A server's home is used for the tunnel's socket only as a plain absolute path short enough for one", () => {
  assert.equal(socketOf("/home/me"), "/home/me/.liner-headless/mac.sock");
  assert.equal(socketOf("/Users/me/"), "/Users/me/.liner-headless/mac.sock");
  for (const bad of [undefined, "", "home/me", "/home/me/../root", "/home/./me", "/home//me", "/home/me $(x)", "/home/m'e", "/home/me\nx", `/${"a".repeat(80)}`]) assert.equal(socketOf(bad), undefined, String(bad));
});

test("The headless reaches a door on a Unix socket only inside its own Liner folder, and calls it there with Host localhost", async () => {
  const home = realpathSync(mkdtempSync(join(shortTmpdir(), "lc-sock-")));
  const sock = join(home, "mac.sock");
  assert.equal(doorUrl(`unix:${sock}`, home), `unix:${sock}`);
  for (const bad of ["unix:mac.sock", `unix:${home}/../mac.sock`, "unix:/tmp/elsewhere.sock", `unix:${home}`, `unix:${home}x/mac.sock`]) assert.throws(() => doorUrl(bad, home), /this computer's own Liner folder/, bad);
  let host = "";
  let auth = "";
  const server = createServer((req, res) => {
    host = String(req.headers.host);
    auth = String(req.headers.authorization);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ name: "x", endpoints: [] }));
  });
  await new Promise<void>((resolve) => server.listen(sock, resolve));
  try {
    const c = await new Door(`unix:${sock}`, "lcc_k", fetch, home).config();
    assert.equal(c.name, "x");
    assert.equal(host, "localhost");
    assert.equal(auth, "Bearer lcc_k");
  } finally {
    server.close();
  }
});

test("The pairing code goes to the server in an environment variable, never on a command line, and a target to paste is quoted when a shell would read it", () => {
  const text = pairScript({ code: "ABCD-EFGH", ownNode: false });
  assert.ok(!text.includes("--pair"));
  assert.match(text, /LINER_PAIR_CODE='ABCD-EFGH' "\$HOME\/\.liner-headless\/app\/node_modules\/\.bin\/liner" start --to "unix:\$S" --json/);
  assert.throws(() => pairScript({ code: "x'; rm -rf ~", ownNode: false }));
  assert.equal(pasteable("me@devbox"), "me@devbox");
  assert.equal(pasteable("[::1]"), "'[::1]'");
  assert.equal(problemOf("[::1]", { code: 255, stderr: "Host key verification failed." }).command, "ssh '[::1]'");
  assert.throws(() => cleanupScript("c'; x"));
  assert.match(cleanupScript("cmp_1"), /grep -q '"computerId": \*"cmp_1"'/);
});

test("What an environment on an older Liner Code runs is told from the endpoints it may use and OpenCode being fetched there", async () => {
  const r = rig();
  try {
    r.store.setSettings({ endpoints: [{ id: "codex", label: "Codex API", url: "https://x.invalid/v1", protocol: "responses", models: ["c"] }, { id: "ds", label: "DeepSeek", url: "https://x.invalid/v1", protocol: "chat", models: ["deepseek-v4"] }, { id: "an", label: "Anthropic", url: "https://x.invalid", protocol: "anthropic", models: ["sonnet"] }] });
    const { computerId } = await pairThroughDoor(r);
    assert.deepEqual(r.computers.agents(), { [computerId]: { tools: [] } }, "nothing it may use");
    r.computers.update(computerId, { endpoints: ["codex", "ds", "an"] });
    const all = r.computers.agents()[computerId];
    assert.deepEqual(all.tools.map((t) => [t.id, t.why, t.models.map((m) => m.ref)]), [["codex", "failed", ["opencode.codex:c"]], ["ds", "fetching", ["opencode.ds:deepseek-v4"]], ["an", "fetching", ["opencode.an:sonnet"]]]);
    assert.equal(all.first, undefined, "nothing fetched yet");
    const other = (await pairThroughDoor(r, "other", ["opencode"])).computerId;
    r.computers.update(other, { endpoints: ["codex", "ds", "an"] });
    assert.equal(r.computers.agents()[other].first, "opencode.ds:deepseek-v4", "one that speaks Responses waits for a newer Liner Code there");
    const old = (await pairThroughDoor(r, "old", ["claude"])).computerId;
    r.computers.update(old, { endpoints: ["an"] });
    assert.equal(r.computers.agents()[old].first, "opencode.an:sonnet", "Claude Code, fetched there for it, runs Anthropic's protocol on that version");
  } finally {
    r.envs.stop();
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

test("A session started on an environment from Home queues a start with the project's origin, credentials out, and refuses what isn't the person's own", async () => {
  const r = rig();
  try {
    const { computerId } = await pairThroughDoor(r);
    const repo = join(r.home, "tide-app");
    mkdirSync(repo);
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["remote", "add", "origin", "https://me:secret@github.com/me/tide-app.git"], { cwd: repo });
    r.store.putProject({ id: "p_tide", name: "Tide app", path: repo, git: true, createdAt: 1 });
    const t = await startOn(r.computers, r.store, { computerId, projectId: "p_tide", text: "Fix the low-tide rounding" });
    assert.equal(t.remote?.computerId, computerId);
    assert.equal(t.title, "Fix the low-tide rounding");
    r.computers.flush();
    const saved = JSON.parse(readFileSync(r.computers.file, "utf8")) as { computers: { inbox: Record<string, unknown>[] }[] };
    const start = saved.computers[0].inbox.find((c) => c.kind === "start")!;
    assert.equal(start.repo, "https://github.com/me/tide-app.git");
    assert.equal(start.folder, "tide-app");
    assert.equal(start.text, "Fix the low-tide rounding");
    assert.equal(start.agent, undefined, "the computer's first agent");
    assert.equal(start.threadId, t.remote?.threadId);
    const own = r.computers.ofProject(r.store.projects.find((p) => p.path.includes(join("computers", computerId)))!.id);
    assert.ok(own);
    await assert.rejects(startOn(r.computers, r.store, { computerId, projectId: `pc_${computerId}`, text: "x" }), /environment's own sessions/);
    await assert.rejects(startOn(r.computers, r.store, { computerId: "c_gone", projectId: "p_tide", text: "x" }), /isn't paired/);
    await assert.rejects(startOn(r.computers, r.store, { computerId, projectId: "p_tide", text: "  " }), /Write what/);
  } finally {
    r.envs.stop();
  }
});
