/*
  Adding a server (servers.ts): the six steps over the stand-in ssh (servers-fake.ts), the token read into a 0600 file and
  never on a command line, host keys never accepted, problems in plain words, the systemd unit, update waiting for running
  turns, and forget.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EngineEvent, ServerRun } from "../../contracts/src/index.ts";
import { Servers, type ServerPackage } from "../src/servers.ts";
import { fakeServerSsh, Owner, standInPackage, until, type FakeServer } from "./servers-fake.ts";

function rig(f: FakeServer, o: { pkg?: ServerPackage | (() => ServerPackage); livesOn?: (id: string) => number } = {}) {
  const events: EngineEvent[] = [];
  const mac = new Owner(join(f.root, "mac-owner.json"), "this Mac");
  let pkg = o.pkg ?? standInPackage(f.root, "0.0.1");
  const s = new Servers({
    home: f.macLiner,
    env: f.env,
    move: mac,
    emit: (e) => events.push(e),
    zone: "Europe/Berlin",
    package: async () => (typeof pkg === "function" ? pkg() : pkg),
    retryMs: { first: 100, max: 400 },
    waits: { rpcMs: 3000, upMs: 8000, idleMs: 20_000, pollMs: 100, pingMs: 60_000 },
    ...(o.livesOn ? { livesOn: o.livesOn } : {}),
  });
  return { s, mac, events, setPkg: (p: ServerPackage) => (pkg = p) };
}

const ended = (s: Servers, runId: string) => until(() => ((r: ServerRun) => (r.serverId || r.problem ? r : undefined))(s.run({ runId })), 30_000, "the run to end");

test("Adding a server goes through the six steps over ssh and links to its engine through a socket-to-socket tunnel", async (t) => {
  const f = fakeServerSsh();
  const { s, events } = rig(f);
  t.after(() => (s.stop(), f.cleanup()));
  const { runId } = s.add({ target: "harbor" });
  const run = await ended(s, runId);
  assert.equal(run.problem, undefined, run.problem?.message);
  assert.deepEqual(run.steps.map((x) => [x.key, x.state]), [["reach", "done"], ["node", "done"], ["send", "done"], ["install", "done"], ["start", "done"], ["link", "done"]]);
  assert.match(run.steps[0].fact ?? "", /GB/);
  assert.match(run.steps[4].fact ?? "", /nohup/, "without systemd the start step says it was started with nohup");
  const { servers, links } = s.list();
  assert.equal(servers.length, 1);
  assert.equal(servers[0].name, "harbor");
  assert.equal(servers[0].home, f.remoteHome);
  assert.equal(servers[0].version, "0.0.1");
  assert.equal(links[servers[0].id].state, "connected");
  // The tunnel is socket to socket: -L between two absolute paths, no port.
  const tunnel = f.calls().find((c) => c.includes("-L"))!;
  assert.equal(tunnel[tunnel.indexOf("-L") + 1], `${join(f.macLiner, "servers", `${servers[0].id}.sock`)}:${f.remoteHome}/.liner-server/run/engine.sock`);
  for (const o of ["ExitOnForwardFailure=yes", "StreamLocalBindUnlink=yes", "ServerAliveInterval=15", "ServerAliveCountMax=3", "ControlPath=none"]) assert.ok(tunnel.includes(o), o);
  // The key here is the server's, in a 0600 file in a 0700 folder.
  const tokenFile = join(f.macLiner, "servers", `${servers[0].id}.token`);
  assert.equal(statSync(tokenFile).mode & 0o777, 0o600);
  assert.equal(statSync(join(f.macLiner, "servers")).mode & 0o777, 0o700);
  assert.equal(readFileSync(tokenFile, "utf8").trim(), readFileSync(join(f.liner, "token"), "utf8").trim());
  // Saved in its own file, and told.
  assert.equal((JSON.parse(readFileSync(join(f.macLiner, "servers.json"), "utf8")) as { servers: unknown[] }).servers.length, 1);
  assert.ok(events.some((e) => e.type === "servers" && e.servers.length === 1));
  assert.ok(events.some((e) => e.type === "server.run" && e.run.steps.some((x) => x.state === "working")));
  // The server engine runs as a server, in the Mac's time zone, from the current package folder; installed without scripts.
  const argv = JSON.parse(readFileSync(join(f.liner, "argv.json"), "utf8")) as { argv: string[]; tz: string; server: string };
  assert.equal(argv.server, "1");
  assert.equal(argv.tz, "Europe/Berlin");
  assert.match(argv.argv[1], /\.liner-server\/app\/current\/engine\/src\/main\.ts$/);
  const npm = f.npmCalls().find((c) => c[0] === "install")!;
  assert.ok(npm.includes("--omit=dev") && npm.includes("--ignore-scripts") && !npm.includes("--omit=optional"));
  assert.equal(statSync(join(f.liner, "run")).mode & 0o777, 0o700);
  assert.equal(statSync(f.liner).mode & 0o777, 0o700);
});

test("The server's token never appears in the arguments of any process Liner Code starts", async (t) => {
  const f = fakeServerSsh();
  const { s } = rig(f);
  t.after(() => (s.stop(), f.cleanup()));
  const run = await ended(s, s.add({ target: "harbor" }).runId);
  assert.ok(run.serverId, run.problem?.message);
  await s.facts({ id: run.serverId });
  const token = readFileSync(join(f.liner, "token"), "utf8").trim();
  assert.ok(token.length >= 32);
  const all = [...f.calls(), ...f.npmCalls(), ...f.systemctlCalls()].flat().join("\n");
  assert.ok(!all.includes(token), "no ssh, npm or systemctl call carried the token");
  const engine = JSON.parse(readFileSync(join(f.liner, "argv.json"), "utf8")) as { argv: string[]; env: string[] };
  assert.ok(!engine.argv.join(" ").includes(token));
  assert.ok(!engine.env.some((k) => /TOKEN/i.test(k)), "the engine there wasn't handed a token in its environment");
});

test("Host keys are never accepted and every ssh is in batch mode with the target after --", async (t) => {
  const f = fakeServerSsh();
  const { s } = rig(f);
  t.after(() => (s.stop(), f.cleanup()));
  f.set({ fail: "host-key" });
  const run = await ended(s, s.add({ target: "harbor" }).runId);
  assert.equal(run.problem?.kind, "host-key");
  assert.equal(run.problem?.command, "ssh harbor");
  f.set({ fail: "key" });
  const run2 = await ended(s, s.add({ target: "harbor" }).runId);
  assert.equal(run2.problem?.kind, "key");
  assert.equal(run2.problem?.command, "ssh-copy-id harbor");
  f.set({ fail: "unreachable" });
  const run3 = await ended(s, s.add({ target: "harbor" }).runId);
  assert.equal(run3.problem?.kind, "unreachable");
  f.set({ fail: undefined });
  const ok = await ended(s, s.add({ target: "harbor" }).runId);
  assert.ok(ok.serverId, ok.problem?.message);
  for (const c of f.calls()) {
    assert.ok(c.includes("BatchMode=yes"), c.join(" "));
    assert.ok(!c.some((a) => /StrictHostKeyChecking|UserKnownHostsFile|accept-new/i.test(a)), c.join(" "));
    assert.equal(c[c.indexOf("--") + 1], "harbor");
  }
  assert.throws(() => s.add({ target: "-oProxyCommand=x" }), /isn't a server name/);
});

test("A server without Node 24 stops at the node step and says so", async (t) => {
  const f = fakeServerSsh();
  const { s } = rig(f);
  t.after(() => (s.stop(), f.cleanup()));
  f.set({ path: "/usr/bin:/bin" });
  const run = await ended(s, s.add({ target: "harbor" }).runId);
  if (run.problem?.kind === "node") assert.match(run.problem.message, /Node 24 or newer/);
  else assert.fail(`expected a node problem (this Mac may have a node in /usr/bin): ${run.problem?.message}`);
});

test("With systemd and lingering off the start step stops with the line to run once, and with lingering on it writes the user service", async (t) => {
  const f = fakeServerSsh();
  const { s } = rig(f);
  t.after(() => (s.stop(), f.cleanup()));
  f.set({ systemd: true, linger: "no" });
  const run = await ended(s, s.add({ target: "harbor" }).runId);
  assert.equal(run.problem?.kind, "linger");
  assert.match(run.problem?.command ?? "", /^sudo loginctl enable-linger \S+$/);
  assert.ok(!existsSync(join(f.remoteHome, ".config", "systemd", "user", "liner-server.service")), "nothing is written while lingering is off");
  f.set({ linger: "yes" });
  const ok = await ended(s, s.add({ target: "harbor" }).runId);
  assert.ok(ok.serverId, ok.problem?.message);
  assert.equal(ok.steps.find((x) => x.key === "send")?.fact, "0.0.1 · already there", "trying again doesn't send the package twice");
  assert.match(ok.steps.find((x) => x.key === "start")?.fact ?? "", /user service/);
  const unit = readFileSync(join(f.remoteHome, ".config", "systemd", "user", "liner-server.service"), "utf8");
  for (const line of ['Environment="LINER_SERVER=1"', 'Environment="LINER_HOME=%h/.liner-server"', 'Environment="TZ=Europe/Berlin"', "Restart=always", "RestartSec=10", "Nice=5", "KillMode=mixed", "TimeoutStopSec=30min", "WantedBy=default.target"]) assert.ok(unit.includes(line), line);
  assert.match(unit, /^ExecStart="[^"]+\/node" "[^"]+\/\.liner-server\/app\/current\/engine\/src\/main\.ts"$/m);
  assert.match(unit, /^Environment="PATH=[^"]*\/\.local\/bin:[^"]*\.npm-global\/bin:/m);
  assert.ok(f.systemctlCalls().some((c) => c.join(" ") === "--user enable --now liner-server"));
  assert.equal((JSON.parse(readFileSync(join(f.liner, "argv.json"), "utf8")) as { tz: string }).tz, "Europe/Berlin");
});

test("Update sends the new package beside the old one and switches over only once no bot turn runs there", async (t) => {
  const f = fakeServerSsh();
  const r = rig(f);
  t.after(() => (r.s.stop(), f.cleanup()));
  const run = await ended(r.s, r.s.add({ target: "harbor" }).runId);
  const id = run.serverId!;
  assert.ok(id, run.problem?.message);
  const firstPid = (JSON.parse(readFileSync(join(f.liner, "argv.json"), "utf8")) as { pid: number }).pid;
  writeFileSync(join(f.liner, "busy"), "2");
  r.setPkg(standInPackage(f.root, "0.0.2"));
  const { runId } = r.s.update({ id });
  await until(() => /Waits for 2 running turns/.test(r.s.run({ runId }).steps.find((x) => x.key === "start")?.fact ?? ""), 20_000, "the wait for turns to be said");
  // Still the old engine while turns run.
  assert.equal((JSON.parse(readFileSync(join(f.liner, "argv.json"), "utf8")) as { pid: number }).pid, firstPid);
  writeFileSync(join(f.liner, "busy"), "1");
  await until(() => /Waits for 1 running turn$/.test(r.s.run({ runId }).steps.find((x) => x.key === "start")?.fact ?? ""), 20_000, "one turn left");
  writeFileSync(join(f.liner, "busy"), "0");
  const up = await ended(r.s, runId);
  assert.equal(up.problem, undefined, up.problem?.message);
  assert.equal(up.update, true);
  assert.match(up.steps.find((x) => x.key === "start")?.fact ?? "", /^Switched over/);
  const after = JSON.parse(readFileSync(join(f.liner, "argv.json"), "utf8")) as { pid: number; version: string };
  assert.notEqual(after.pid, firstPid);
  assert.equal(after.version, "0.0.2");
  assert.equal(r.s.list().servers[0].version, "0.0.2");
  assert.equal(r.s.list().links[id].state, "connected");
  // The folder before stays for a rollback by hand.
  const { readdirSync } = await import("node:fs");
  const folders = readdirSync(join(f.liner, "app")).filter((d) => d !== "current");
  assert.equal(folders.length, 2);
  assert.ok(folders.some((d) => d.startsWith("0.0.1-")) && folders.some((d) => d.startsWith("0.0.2-")));
});

test("Forget is refused while a bot lives on the server, and then lets go of its tunnel and key without touching the server", async (t) => {
  const f = fakeServerSsh();
  let living = 1;
  const { s } = rig(f, { livesOn: () => living });
  t.after(() => (s.stop(), f.cleanup()));
  const run = await ended(s, s.add({ target: "harbor" }).runId);
  const id = run.serverId!;
  assert.throws(() => s.forget({ id }), /1 bot lives on harbor/);
  living = 0;
  s.forget({ id });
  assert.equal(s.list().servers.length, 0);
  assert.ok(!existsSync(join(f.macLiner, "servers", `${id}.token`)));
  assert.ok(!existsSync(join(f.macLiner, "servers", `${id}.sock`)));
  assert.ok(existsSync(join(f.liner, "token")), "the server keeps everything of its own");
  assert.ok(existsSync(join(f.liner, "app", "current")));
});
