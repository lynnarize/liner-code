/*
  A stand-in for `ssh` and the server it reaches, for the SSH environment tests (ssh-env.ts). Not a test file itself.

  `fakeSsh()` writes a small `ssh` program into a temp folder for the engine's PATH. It writes down every call it gets, then:
  with `fail` set it says what a real ssh says for that and exits 255; with `-R` it is the tunnel, a forward from a Unix
  socket in the "server's" home to the door's port on this computer, refused as sshd refuses it when a file is already at
  that path (sshd's own StreamLocalBindUnlink is off by default) and made 0600 as sshd's StreamLocalBindMask does; otherwise it
  runs the remote command with `sh -c` here, in a temp home that stands for the server's, with a PATH of its own. Its `npm`
  there installs the headless package by putting a `liner` in place that runs this repo's own headless CLI, so the run pairs
  for real, through the tunnel, with the engine's real Computers.
*/
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type FakeCfg = {
  /** What a real ssh would fail with, for every call while set. */
  fail?: "host-key" | "key" | "unreachable" | "changed";
  /** A tunnel that dies on its own after this long. */
  tunnelDiesMs?: number;
  /** The server's PATH; the fake's own bin (node and npm) unless a test says. */
  path?: string;
  home: string;
};

export type FakeSsh = {
  /** The folder the fake `ssh` is in, to go first on the engine's PATH. */
  bin: string;
  dir: string;
  /** The server's home, and its bin (node, npm). */
  remoteHome: string;
  remoteBin: string;
  /** This Mac's home, with ~/.ssh in it. */
  macHome: string;
  env: NodeJS.ProcessEnv;
  set: (c: Partial<FakeCfg>) => void;
  calls: () => string[][];
  tunnels: () => { path: string; pid: number }[];
};

const LINER_TS = join(import.meta.dirname, "..", "src", "headless", "liner.ts");

export function fakeSsh(): FakeSsh {
  // Under /tmp where there is one: a socket's path has to stay short, and macOS's own temp folder is long.
  const root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "lc-ssh-")));
  const bin = join(root, "bin");
  const dir = join(root, "fake");
  const remoteHome = join(root, "server-home");
  const remoteBin = join(root, "server-bin");
  const macHome = join(root, "mac-home");
  for (const d of [bin, dir, remoteHome, remoteBin, join(macHome, ".ssh")]) mkdirSync(d, { recursive: true });
  const node = process.execPath;
  writeFileSync(
    join(bin, "ssh"),
    `#!${node}
const fs = require("fs"), net = require("net"), path = require("path"), { spawn } = require("child_process");
const dir = process.env.FAKE_SSH_DIR;
const cfg = JSON.parse(fs.readFileSync(path.join(dir, "cfg.json"), "utf8"));
const args = process.argv.slice(2);
fs.appendFileSync(path.join(dir, "calls.jsonl"), JSON.stringify(args) + "\\n");
const dd = args.indexOf("--");
const opts = dd < 0 ? args : args.slice(0, dd);
const remote = dd < 0 ? [] : args.slice(dd + 2);
const fail = (text) => { process.stderr.write(text + "\\n"); process.exit(255); };
if (cfg.fail === "host-key") fail("No ED25519 host key is known for devbox and you have requested strict checking.\\nHost key verification failed.");
if (cfg.fail === "changed") fail("@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\\n@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\\nHost key verification failed.");
if (cfg.fail === "key") fail("me@devbox: Permission denied (publickey).");
if (cfg.fail === "unreachable") fail("ssh: Could not resolve hostname devbox: nodename nor servname provided, or not known");
const r = opts.indexOf("-R");
if (r >= 0) {
  const [sock, host, door] = opts[r + 1].split(":");
  if (!path.isAbsolute(sock) || host !== "127.0.0.1") fail("Bad remote forwarding specification '" + opts[r + 1] + "'");
  if (fs.existsSync(sock)) fail("Error: remote port forwarding failed for listen path " + sock);
  const server = net.createServer((c) => {
    const up = net.connect(Number(door), "127.0.0.1");
    c.pipe(up); up.pipe(c);
    up.on("error", () => c.destroy()); c.on("error", () => up.destroy());
  });
  server.on("error", (e) => fail("Error: remote port forwarding failed for listen path " + sock));
  server.listen(sock, () => {
    fs.chmodSync(sock, 0o600);
    fs.appendFileSync(path.join(dir, "tunnels.jsonl"), JSON.stringify({ path: sock, pid: process.pid }) + "\\n");
  });
  if (cfg.tunnelDiesMs) setTimeout(() => fail("Connection to devbox closed by remote host."), cfg.tunnelDiesMs);
  // sshd leaves the socket file behind when a tunnel ends: the next tunnel finds it there.
  process.on("SIGTERM", () => process.exit(0));
  return;
}
const child = spawn("sh", ["-c", remote.join(" ")], { stdio: "inherit", env: { HOME: cfg.home, PATH: cfg.path, LINER_OPENCODE_RELEASES: "http://127.0.0.1:9" } });
child.on("close", (code) => process.exit(code == null ? 1 : code));
`,
    { mode: 0o755 },
  );
  // The server's npm: puts a `liner` in place that runs this repo's headless CLI, and the package's own package.json.
  writeFileSync(
    join(remoteBin, "npm"),
    `#!${node}
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const args = process.argv.slice(2);
if (args[0] !== "install") process.exit(1);
const prefix = args[args.indexOf("--prefix") + 1];
const file = args[args.length - 1];
const m = JSON.parse(execFileSync("tar", ["-xzOf", file, "package/package.json"], { encoding: "utf8" }));
const pkg = path.join(prefix, "node_modules", "@liner-code", "headless");
fs.mkdirSync(pkg, { recursive: true });
fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: m.name, version: m.version }, null, 2));
const b = path.join(prefix, "node_modules", ".bin");
fs.mkdirSync(b, { recursive: true });
fs.writeFileSync(path.join(b, "liner"), "#!/bin/sh\\nexec " + JSON.stringify(${JSON.stringify(node)}) + " " + JSON.stringify(${JSON.stringify(LINER_TS)}) + ' "$@"\\n', { mode: 0o755 });
fs.appendFileSync(path.join(process.env.HOME, "npm-calls.jsonl"), JSON.stringify(args) + "\\n");
`,
    { mode: 0o755 },
  );
  symlinkSync(node, join(remoteBin, "node"));
  const cfg: FakeCfg = { home: remoteHome, path: `${remoteBin}:/usr/bin:/bin` };
  const write = () => writeFileSync(join(dir, "cfg.json"), JSON.stringify(cfg));
  write();
  writeFileSync(join(dir, "calls.jsonl"), "");
  const lines = (f: string) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  return {
    bin,
    dir,
    remoteHome,
    remoteBin,
    macHome,
    env: { HOME: macHome, PATH: `${bin}:/usr/bin:/bin`, FAKE_SSH_DIR: dir },
    set: (c) => (Object.assign(cfg, c), write()),
    calls: () => lines(join(dir, "calls.jsonl")),
    tunnels: () => lines(join(dir, "tunnels.jsonl")),
  };
}

/** A package as npm packs one: package/package.json inside a .tgz. */
export function tarball(root: string, version: string) {
  const d = join(root, `pkg-${version}`);
  mkdirSync(join(d, "package"), { recursive: true });
  writeFileSync(join(d, "package", "package.json"), JSON.stringify({ name: "@liner-code/headless", version }));
  execFileSync("tar", ["-czf", join(d, "p.tgz"), "-C", d, "package"]);
  return join(d, "p.tgz");
}
