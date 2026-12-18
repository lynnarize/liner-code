/*
  Your servers, on this Mac (contracts/src/servers.ts): the list, adding one over SSH in six steps, the tunnel kept to each,
  the window's view of a server through this engine (/remote/<id>/…), and moving bots between this Mac and a server. Never
  made in a server's own engine (LINER_SERVER).

  A server runs the whole engine as the person's own user, as a systemd user service (or, where there is no systemd, started
  with nohup and a pid file, and it says so). It listens on a Unix socket in ~/.liner-server/run, a 0700 folder, and this
  Mac reaches that socket through `ssh -N -L <socket here>:<socket there>`, socket to socket: no TCP port on either end, so
  no other account on a shared server can pose as the engine and catch its token, and none on this Mac can reach it. The far
  folder is checked to be the person's and 0700 (and their home not writable by others) before every tunnel; the socket here
  is in a 0700 folder of this engine's home, and one left from a tunnel that dropped is removed first.

  As for environments (ssh-env.ts), every ssh is spawned with an argument array, with BatchMode and the target after `--`; a
  host key is never accepted here; what runs there goes over stdin to `sh -s`, and nothing the person typed is put in it, only
  values made here (a version, a checksum, the Mac's time zone, checked as an IANA name), each quoted. The server's token is
  read once over ssh's stdout into a 0600 file here and is never on a command line or in an environment.

  A move is two engines' halves (move.* on each) driven from here, saved before each step so it is finished or undone after a
  restart: the target prepares the projects, the source freezes the bots and hands the bundle over, the target adopts it, the
  source marks them gone. One engine owns a bot at any moment; only Take it back anyway (the server gone) may leave two, and
  says so, and the server is told to freeze its copy the next time it answers.
*/
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { request, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EngineEvent } from "../../contracts/src/index.ts";
import type { SshHost } from "../../contracts/src/computers.ts";
import { SERVER_SOCKET, SERVER_STEPS, type BotLives, type BotServer, type MoveBundle, type MovePlan, type MoveProject, type MoveState, type MoveStep, type ServerBot, type ServerFacts, type ServerLink, type ServerProblem, type ServerProblemKind, type ServerRun, type ServerStepKey } from "../../contracts/src/servers.ts";
import { writeAtomic } from "./atomic.ts";
import { cleanName } from "./mcp-apps.ts";
import { BUNDLED, enginePath } from "./paths.ts";
import { fetchNodeScript, lastLine, okTarget, platformOf, problemOf, RUN_KEPT_MS, saidOf, shq, sshArgs, sshHosts } from "./ssh-env.ts";
import { VERSION } from "./version.ts";

/** The package a server is given, beside the bundled engine in the app (scripts/build-mac.sh puts it there). */
export const SERVER_PACK_FILE = "liner-code-server.tgz";
/** The Node a server engine needs: it runs the engine's .ts files directly. */
const NODE_MAJOR = 24;
/** How long a call through a tunnel may take before its answer counts as lost. */
const RPC_MS = 60_000;
/** A server engine whose answer is awaited this long after it was started or restarted. */
const UP_MS = 60_000;
/** The longest an update waits for running turns there before it gives up (the server's own drain is 25 minutes). */
const IDLE_WAIT_MS = 30 * 60_000;
/** How often a kept tunnel asks the server how it is, so its state and the server's card stay true. */
const PING_MS = 60_000;
/** Moves that ended are kept this long, for the app to read how they went. */
const MOVES_KEPT_MS = 7 * 24 * 3_600_000;

/* ---------------------------------------------------------------- the halves of a move */

/**
  One engine's half of moves (A's BotMove on this Mac; the server's through the tunnel): the same calls as the move.* RPCs.
  Each is idempotent by moveId, so a step whose answer was lost is simply asked again.
*/
export type MoveSide = {
  plan(p: { botId: string }): MovePlan | Promise<MovePlan>;
  prepare(p: { projects: MoveProject[] }): { map: Record<string, string>; problems: Record<string, string> } | Promise<{ map: Record<string, string>; problems: Record<string, string> }>;
  out(p: { moveId: string; botIds: string[]; to: { id: string; name: string } }): MoveBundle | Promise<MoveBundle>;
  adopt(p: { moveId: string; bundle: MoveBundle; projects: Record<string, string>; from: { id: string; name: string } }): { adopted: string[] } | Promise<{ adopted: string[] }>;
  gone(p: { moveId: string }): unknown;
  live(p: { moveId: string }): unknown;
  holds(p: { moveId: string }): { holds: boolean; state?: BotLives["state"] } | Promise<{ holds: boolean; state?: BotLives["state"] }>;
  keep(p: { moveId: string }): unknown;
  disown(p: { moveId: string; to: { id: string; name: string } }): unknown;
};
/** This Mac's own half, with Take it back anyway (BotMove.reclaim): the bots live here again with an ownership number above both copies. */
export type LocalMove = MoveSide & {
  reclaim(p: { moveId: string; bundle?: MoveBundle; projects: Record<string, string>; from: { id: string; name: string } }): Promise<{ reclaimed: string[] }>;
};

export type ServerPackage = { file: string; version: string; sha256: string };

export type ServersOptions = {
  /** This engine's home (LINER_HOME): servers.json, and the 0700 folder of tokens, sockets and kept bundles. */
  home: string;
  /** The engine's environment: HOME (where ~/.ssh is), PATH (where ssh is) and SSH_AUTH_SOCK, passed to every ssh. */
  env: NodeJS.ProcessEnv;
  /** This engine's own half of moves. */
  move: LocalMove;
  emit: (e: EngineEvent) => void;
  /** How many of this Mac's bots live on a server now (Bot.lives.on): a server they live on can't be forgotten. */
  livesOn?: (serverId: string) => number;
  /** The ownership number (Bot.epoch) of a bot this Mac holds live, else undefined: a server's word on it with a number no higher is refused. */
  ownEpoch?: (botId: string) => number | undefined;
  log?: (line: string) => void;
  now?: () => number;
  /** The first wait before a tunnel is tried again, and the most (doubling between). */
  retryMs?: { first: number; max: number };
  /** The time zone a server engine runs in (TZ in its service): this Mac's unless a test says. */
  zone?: string;
  /** The package a server is given: the packed one, or one packed from the repo when running from source. */
  package?: () => Promise<ServerPackage | undefined>;
  /** What this Mac is called in a moved bot's home line on a server ("this Mac"). */
  macName?: string;
  /** Where Node is fetched from, and the SHA-256 to check, for a test's own server; nodejs.org and ssh-env's NODE_SHA256 otherwise. */
  nodeDist?: { url: string; sha256: Record<string, string> };
  /** Waits, for a test: a call's answer, a server engine coming up, the wait for running turns and its polling, the tunnel's ping. */
  waits?: { rpcMs?: number; upMs?: number; idleMs?: number; pollMs?: number; pingMs?: number };
};

/* ---------------------------------------------------------------- what runs there */

const HOME_L = 'L="$HOME/.liner-server"';
const SUM = `sum() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d ' ' -f 1; else shasum -a 256 "$1" | cut -d ' ' -f 1; fi; }`;
const OWN_NODE_PATH = 'export PATH="$HOME/.liner-server/node/bin:$PATH"';

/**
  Liner's folder there made the person's own and 0700 (refused when it is a link, another's, or can't be made so), and their
  home not writable by other accounts, or the script stops: another account that could write there could swap the package
  between its checksum and its use, or the socket the tunnel reaches.
*/
const FOLDER = [
  'if [ -L "$L" ]; then echo "LINER fail=folder"; exit 3; fi',
  'mkdir -p "$L" && chmod 700 "$L" || { echo "LINER fail=folder"; exit 3; }',
  'm=$(ls -ld "$L" | cut -c 1-10)',
  `o=$(ls -ldn "$L" | awk '{ print $3 }')`,
  'if [ "$m" != "drwx------" ] || [ "$o" != "$(id -u)" ]; then echo "LINER fail=folder"; exit 3; fi',
  'case "$(ls -ld "$HOME/" | cut -c 1-10)" in ?????w????|????????w?) echo "LINER fail=home"; exit 3;; esac',
];

/** What the reach step asks: the system, its memory, its Node and npm, systemd and lingering, and what of Liner is there already. */
export const SERVER_PROBE = [
  HOME_L,
  'echo "LINER home=$HOME"',
  'echo "LINER user=$(id -un 2>/dev/null)"',
  'echo "LINER os=$(uname -s)"',
  'echo "LINER arch=$(uname -m)"',
  "if [ -r /etc/os-release ]; then",
  `  echo "LINER name=$(sed -n 's/^NAME=//p' /etc/os-release | head -n 1 | tr -d '\\"')"`,
  `  echo "LINER release=$(sed -n 's/^VERSION_ID=//p' /etc/os-release | head -n 1 | tr -d '\\"')"`,
  "elif command -v sw_vers >/dev/null 2>&1; then",
  '  echo "LINER name=macOS"',
  '  echo "LINER release=$(sw_vers -productVersion 2>/dev/null)"',
  "fi",
  "if [ -r /proc/meminfo ]; then",
  `  echo "LINER mem=$(awk '/^MemTotal:/ { printf "%.0f", $2 * 1024 }' /proc/meminfo)"`,
  // sysctl is in /usr/sbin, often off a plain PATH.
  "else",
  '  echo "LINER mem=$(PATH="$PATH:/usr/sbin:/sbin" sysctl -n hw.memsize 2>/dev/null)"',
  "fi",
  'if [ -x "$L/node/bin/node" ]; then echo "LINER ownnode=$("$L/node/bin/node" --version 2>/dev/null)"; fi',
  'if command -v node >/dev/null 2>&1; then echo "LINER node=$(node --version 2>/dev/null)"; fi',
  'if command -v npm >/dev/null 2>&1; then echo "LINER npm=yes"; fi',
  'if command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then echo "LINER systemd=1"; fi',
  `if command -v loginctl >/dev/null 2>&1; then echo "LINER linger=$(loginctl show-user "$(id -un)" -p Linger 2>/dev/null | sed -n 's/^Linger=//p')"; fi`,
  'if [ -f "$L/app/current/.liner-sha256" ]; then echo "LINER sha=$(cat "$L/app/current/.liner-sha256")"; fi',
  'if [ -S "$L/run/engine.sock" ] && [ -f "$L/token" ]; then echo "LINER up=1"; fi',
  'echo "LINER done=1"',
  "",
].join("\n");

/** The remote command that takes the package on stdin: a fixed line, nothing in it made from what anyone typed. */
export const SERVER_UPLOAD = `sh -c 'umask 077; mkdir -p "$HOME/.liner-server/pkg" && cat > "$HOME/.liner-server/pkg/upload.part"'`;

/** Before the package is sent: Liner's folder there checked (FOLDER), so the upload lands in the person's own 0700 folder. */
export const SERVER_FOLDER = ["set -u", HOME_L, "umask 077", ...FOLDER, 'echo "LINER ready=1"', ""].join("\n");

/** The folder a package is unpacked into there: its version and the start of its checksum, so a rebuild of one version is a folder of its own. */
export const appFolder = (version: string, sha256: string) => `${version}-${sha256.slice(0, 12)}`;

const okVersion = (v: string) => /^[\w.+-]{1,40}$/.test(v);
const okSha = (s: string) => /^[0-9a-f]{64}$/.test(s);

/**
  Checks the package that came over against the SHA-256 made here, unpacks it into a folder of its own beside the last one,
  installs its dependencies with npm there (no scripts run; optional ones kept, so the Agent SDK's binary for that system
  comes), then points `current` at it. The one before stays, for a rollback by hand; older ones go.
*/
export function serverInstallScript(o: { version: string; sha256: string; ownNode: boolean }) {
  if (!okVersion(o.version) || !okSha(o.sha256)) throw new Error("That package can't be named safely.");
  const name = appFolder(o.version, o.sha256);
  return [
    "set -u",
    HOME_L,
    SUM,
    "umask 077",
    ...FOLDER,
    ...(o.ownNode ? [OWN_NODE_PATH] : []),
    `P="$L/pkg/liner-code-server-${o.version}.tgz"`,
    `N=${shq(name)}`,
    'mv "$L/pkg/upload.part" "$P" || { echo "LINER fail=upload"; exit 3; }',
    `if [ "$(sum "$P")" != ${shq(o.sha256)} ]; then rm -f "$P"; echo "LINER fail=checksum"; exit 3; fi`,
    'D="$L/app/$N"',
    'mkdir -p "$L/app"',
    'rm -rf "$D.new" && mkdir -p "$D.new" && tar -xzf "$P" -C "$D.new" --strip-components=1 || { rm -rf "$D.new"; echo "LINER fail=unpack"; exit 3; }',
    'if ! (cd "$D.new" && npm install --omit=dev --ignore-scripts --no-audit --no-fund --no-package-lock > "$L/pkg/npm.log" 2>&1); then tail -n 3 "$L/pkg/npm.log" >&2; rm -rf "$D.new"; echo "LINER fail=npm"; exit 3; fi',
    `printf '%s\\n' ${shq(o.sha256)} > "$D.new/.liner-sha256"`,
    'prev=$(readlink "$L/app/current" 2>/dev/null || true)',
    'if [ "$prev" = "$N" ]; then prev=""; fi',
    'rm -rf "$D" && mv "$D.new" "$D" && ln -sfn "$N" "$L/app/current" || { echo "LINER fail=switch"; exit 3; }',
    'for d in "$L/app"/*; do b=$(basename "$d"); if [ "$b" != current ] && [ "$b" != "$N" ] && [ "$b" != "$prev" ]; then rm -rf "$d"; fi; done',
    'echo "LINER installed=1"',
    "",
  ].join("\n");
}

/**
  Fetches the official Node build into ~/.liner-server/node: ssh-env's own fetch, the same pinned checksums and the same
  folder checks, pointed at this folder rather than headless's.
*/
export function serverNodeScript(platform: string, o: { dist?: string; sha256?: string } = {}) {
  const headless = fetchNodeScript(platform, o);
  const text = headless.split('L="$HOME/.liner-headless"').join('L="$HOME/.liner-server"');
  if (text === headless || text.includes(".liner-headless")) throw new Error("Liner Code can't fetch Node into its server folder.");
  return text;
}

/** A time zone as the service is given it: an IANA name this Node knows, or UTC. */
export function okZone(z: unknown): z is string {
  if (typeof z !== "string" || !/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/.test(z)) return false;
  if (z === "UTC") return true;
  try {
    // Throws for a name it doesn't know; an alias (America/Argentina/Buenos_Aires) is known though not listed.
    return Boolean(new Intl.DateTimeFormat("en", { timeZone: z }).resolvedOptions().timeZone);
  } catch {
    return false;
  }
}

/** Starts the engine (argv: node, main.ts, log, pid file) in a session of its own, its output appended to the log, and writes its pid. */
const DETACH = 'const fs = require("node:fs"); const [n, m, log, pid] = process.argv.slice(1); const out = fs.openSync(log, "a", 0o600); const c = require("node:child_process").spawn(n, [m], { detached: true, stdio: ["ignore", out, out] }); fs.writeFileSync(pid, String(c.pid)); c.unref();';

/**
  Starts the server engine there. With systemd: a user service (Restart=always, 10 s after a crash; Nice=5; KillMode=mixed, so
  a stop's SIGTERM reaches only the engine, which waits for running turns while the CLIs it runs carry on; 30 minutes for that),
  enabled and started, refused with `fail=linger` while lingering is off (systemd would stop it when the person logs out).
  Without systemd: started in a session of its own and a pid file, unless the one it names still runs: with nohup and setsid where
  there is one, else through Node itself (a Mac has no setsid), so it outlives the shell ssh ran. Its PATH ends with /usr/sbin and
  /sbin, where a Mac keeps lsof.
*/
export function serverStartScript(o: { zone: string; ownNode: boolean }) {
  if (!okZone(o.zone)) throw new Error("That time zone can't be given to the server safely.");
  return [
    "set -u",
    HOME_L,
    "umask 077",
    ...FOLDER,
    'mkdir -p "$L/run" && chmod 700 "$L/run" || { echo "LINER fail=run"; exit 3; }',
    ...(o.ownNode ? [OWN_NODE_PATH] : []),
    `Z=${shq(o.zone)}`,
    o.ownNode ? 'N="$L/node/bin/node"' : 'N="$(command -v node)"',
    'if [ -z "$N" ] || [ ! -x "$N" ]; then echo "LINER fail=nonode"; exit 3; fi',
    'G="$(npm prefix -g 2>/dev/null)"',
    'P="$HOME/.local/bin${G:+:$G/bin}:$(dirname "$N"):/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"',
    'M="$L/app/current/engine/src/main.ts"',
    'if [ ! -f "$M" ]; then echo "LINER fail=noapp"; exit 3; fi',
    'if command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then',
    '  U="$(id -un)"',
    `  lingers() { loginctl show-user "$U" -p Linger 2>/dev/null | grep -q '^Linger=yes'; }`,
    // Asked without sudo first: many systems let a person turn it on for themselves.
    '  if ! lingers; then loginctl enable-linger "$U" >/dev/null 2>&1; fi',
    '  if ! lingers; then echo "LINER user=$U"; echo "LINER fail=linger"; exit 3; fi',
    '  S="$HOME/.config/systemd/user"',
    '  mkdir -p "$S" || { echo "LINER fail=service"; exit 3; }',
    "  cat > \"$S/liner-server.service\" <<EOF || { echo \"LINER fail=service\"; exit 3; }",
    "# Written by Liner Code on your Mac, for the bots that live on this server. Stop it with: systemctl --user disable --now liner-server",
    "[Unit]",
    "Description=Liner Code server",
    "After=network-online.target",
    "",
    "[Service]",
    "Type=simple",
    'ExecStart="$N" "$M"',
    'Environment="LINER_SERVER=1"',
    'Environment="LINER_HOME=%h/.liner-server"',
    'Environment="TZ=$Z"',
    'Environment="PATH=$P"',
    "WorkingDirectory=%h",
    "StandardOutput=append:%h/.liner-server/engine.log",
    "StandardError=append:%h/.liner-server/engine.log",
    "Restart=always",
    "RestartSec=10",
    "Nice=5",
    "KillMode=mixed",
    "TimeoutStopSec=30min",
    "",
    "[Install]",
    "WantedBy=default.target",
    "EOF",
    '  if ! systemctl --user daemon-reload || ! systemctl --user enable --now liner-server >/dev/null 2>&1; then systemctl --user status liner-server --no-pager -n 3 >&2; echo "LINER fail=service"; exit 3; fi',
    '  echo "LINER kind=systemd"',
    "else",
    '  if [ -f "$L/run/engine.pid" ] && kill -0 "$(cat "$L/run/engine.pid")" 2>/dev/null; then echo "LINER kind=nohup"; echo "LINER already=1"; exit 0; fi',
    '  cd "$HOME" || { echo "LINER fail=run"; exit 3; }',
    '  if command -v setsid >/dev/null 2>&1; then',
    '    LINER_SERVER=1 LINER_HOME="$L" TZ="$Z" PATH="$P" nohup setsid "$N" "$M" >> "$L/engine.log" 2>&1 < /dev/null &',
    '    echo $! > "$L/run/engine.pid"',
    "  else",
    `    LINER_SERVER=1 LINER_HOME="$L" TZ="$Z" PATH="$P" "$N" -e ${shq(DETACH)} "$N" "$M" "$L/engine.log" "$L/run/engine.pid" < /dev/null || { echo "LINER fail=service"; exit 3; }`,
    "  fi",
    '  echo "LINER kind=nohup"',
    "fi",
    "",
  ].join("\n");
}

/**
  Run before every tunnel, and before the token is read: Liner's folder and its run folder there the person's own and 0700,
  their home not writable by others, and the engine's socket there. With `token`, the token's file too (a 0600 file of
  theirs), printed on one line of ssh's stdout and never anywhere else.
*/
export function farCheckScript(o: { token?: boolean; wait?: number } = {}) {
  const wait = Math.max(0, Math.min(120, Math.floor(o.wait ?? 0)));
  return [
    HOME_L,
    'R="$L/run"',
    // An engine just started makes its socket and token in a moment: waited for, a second at a time.
    "i=0",
    `while [ ! -S "$R/engine.sock" ] || [ ! -f "$L/token" ]; do i=$((i + 1)); if [ "$i" -gt ${wait} ]; then break; fi; sleep 1; done`,
    'for d in "$L" "$R"; do',
    '  if [ -L "$d" ] || [ ! -d "$d" ]; then echo "LINER fail=missing"; exit 3; fi',
    '  m=$(ls -ld "$d" | cut -c 1-10)',
    `  o=$(ls -ldn "$d" | awk '{ print $3 }')`,
    '  if [ "$m" != "drwx------" ] || [ "$o" != "$(id -u)" ]; then echo "LINER fail=folder"; exit 3; fi',
    "done",
    'case "$(ls -ld "$HOME/" | cut -c 1-10)" in ?????w????|????????w?) echo "LINER fail=home"; exit 3;; esac',
    'if [ ! -S "$R/engine.sock" ]; then echo "LINER fail=socket"; exit 3; fi',
    ...(o.token
      ? [
          'if [ -L "$L/token" ] || [ ! -f "$L/token" ]; then echo "LINER fail=token"; exit 3; fi',
          `if [ "$(ls -ldn "$L/token" | awk '{ print $3 }')" != "$(id -u)" ]; then echo "LINER fail=token"; exit 3; fi`,
          'if [ "$(ls -ld "$L/token" | cut -c 5-10)" != "------" ]; then echo "LINER fail=token"; exit 3; fi',
          'printf "LINER token=%s\\n" "$(head -c 512 "$L/token" | tr -d "\\r\\n")"',
        ]
      : []),
    'echo "LINER ready=1"',
    "",
  ].join("\n");
}

/** A token as the server's engine writes one: letters, digits, - and _ only. */
const tokenOf = (stdout: string) => /^LINER token=([A-Za-z0-9_-]{16,512})$/m.exec(stdout)?.[1];

/**
  The socket's absolute path on a server whose $HOME is `home` (from the probe): a plain absolute path, short enough for a
  socket (104 bytes on macOS, 108 on Linux), or undefined. It goes into ssh's -L argument here, so it is checked as any argument.
*/
export function farSocketOf(home: string | undefined): string | undefined {
  if (!home || !/^\/[A-Za-z0-9._\/-]*$/.test(home) || /(^|\/)\.\.?(\/|$)/.test(home) || home.includes("//")) return undefined;
  const path = `${home.replace(/\/+$/, "")}/${SERVER_SOCKET}`;
  return path.length <= 100 ? path : undefined;
}

/** What a FOLDER check or a far check said, in the person's words; undefined when it said nothing against them. */
function folderWhy(name: string, fail: string | undefined): string | undefined {
  if (fail === "home") return `Your home folder on ${name} can be written by other accounts there, so Liner Code won't put anything of its own in it. Run chmod go-w ~ there, then try again.`;
  if (fail === "folder") return `Liner Code's folder on ${name}, ~/.liner-server (or its run folder), isn't yours alone and couldn't be made so. Check who owns it there, then try again.`;
  if (fail === "missing") return `Liner Code isn't set up on ${name}: ~/.liner-server/run isn't there.`;
  if (fail === "socket") return `Liner Code isn't running on ${name}: its socket in ~/.liner-server/run isn't there.`;
  if (fail === "token") return `Liner Code's key on ${name}, ~/.liner-server/token, isn't a file of yours alone.`;
  return undefined;
}

/* ---------------------------------------------------------------- the package */

/** Liner Code's own repository, from engine/src. */
const REPO = enginePath("..", "..");

/** The package's package.json: the root's version, the engine's runtime dependencies pinned as the engine pins them. */
export function serverManifest(root = REPO) {
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
  const { dependencies } = JSON.parse(readFileSync(join(root, "engine", "package.json"), "utf8")) as { dependencies?: Record<string, string> };
  return {
    name: "@liner-code/server",
    version,
    private: true,
    description: "Liner Code's engine for your own server, where bots live day and night. Installed and started by Liner Code on your Mac over SSH.",
    license: "MIT",
    type: "module",
    engines: { node: `>=${NODE_MAJOR}` },
    dependencies: { ...(dependencies ?? {}) },
  };
}

/**
  The package as a folder: package.json, LICENSE, contracts/src and engine/src as they are (no tests, nothing of ui/ or
  desktop/). The engine runs its .ts files there directly, outside node_modules, and finds ../../package.json for its version
  as it does from the repo (paths.ts, version.ts).
*/
export function stageServer(dest: string, root = REPO) {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  writeFileSync(join(dest, "package.json"), `${JSON.stringify(serverManifest(root), null, 2)}\n`);
  writeFileSync(join(dest, "LICENSE"), readFileSync(join(root, "LICENSE")));
  const keep = (src: string) => !/(^|\/)(\.DS_Store|node_modules|[^/]*\.test\.ts)$/.test(src);
  cpSync(join(root, "contracts", "src"), join(dest, "contracts", "src"), { recursive: true, filter: keep });
  cpSync(join(root, "engine", "src"), join(dest, "engine", "src"), { recursive: true, filter: keep });
  return dest;
}

/** A folder as a .tgz with it as the one top folder (unpacked with --strip-components=1), without macOS's ._ files. */
export function tarFolder(dir: string, file: string): Promise<void> {
  const parent = join(dir, "..");
  const name = dir.slice(parent.length + 1);
  return new Promise((resolve, reject) => execFile("tar", ["-czf", file, "-C", parent, name], { env: { ...process.env, COPYFILE_DISABLE: "1" } }, (e) => (e ? reject(e) : resolve())));
}

export const fileSha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

/**
  The server package this Liner Code hands out: in the app, server/liner-code-server.tgz beside the bundled engine; from
  source, what `npm run server:pack` wrote for this version in dist/, else one packed now from the repo into a temp folder.
  LINER_SERVER_PACK names another.
*/
export async function serverPackage(env: NodeJS.ProcessEnv = process.env): Promise<ServerPackage | undefined> {
  const file = env.LINER_SERVER_PACK || (BUNDLED ? enginePath("..", "..", "server", SERVER_PACK_FILE) : enginePath("..", "..", "dist", `liner-code-server-${VERSION}.tgz`));
  if (existsSync(file)) return { file, version: VERSION, sha256: fileSha256(file) };
  if (BUNDLED || env.LINER_SERVER_PACK) return undefined;
  const tmp = mkdtempSync(join(tmpdir(), "liner-server-pack-"));
  const out = join(tmp, `liner-code-server-${VERSION}.tgz`);
  await tarFolder(stageServer(join(tmp, "server")), out);
  rmSync(join(tmp, "server"), { recursive: true, force: true });
  return { file: out, version: VERSION, sha256: fileSha256(out) };
}

/* ---------------------------------------------------------------- calls through a tunnel */

/**
  What a server says about itself, as this Mac keeps it: only the fields ServerFacts has, each of its kind, strings clipped and
  at most a few tools, so an engine there that isn't what it was can't fill servers.json or the window with anything else.
*/
export function cleanFacts(raw: unknown): ServerFacts | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const f = raw as Record<string, unknown>;
  const str = (v: unknown, n = 120) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, n) : "");
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
  const tools = (Array.isArray(f.tools) ? f.tools : [])
    .filter((t): t is Record<string, unknown> => Boolean(t) && typeof t === "object" && (t.id === "claude" || t.id === "codex"))
    .slice(0, 4)
    .map((t) => ({ id: t.id as "claude" | "codex", label: str(t.label, 40) || String(t.id), installed: t.installed === true, ...(typeof t.signedIn === "boolean" ? { signedIn: t.signedIn } : {}), ...(typeof t.version === "string" ? { version: str(t.version, 40) } : {}) }));
  return { host: str(f.host), os: str(f.os), arch: str(f.arch, 40), uptime: num(f.uptime), memTotal: num(f.memTotal), memFree: num(f.memFree), version: str(f.version, 40), zone: str(f.zone, 60), tools, bots: num(f.bots), busy: num(f.busy), ...(f.restarting === true ? { restarting: true } : {}) };
}

/** Whether a bundle holds exactly the bots a move named. */
const sameBots = (bundle: MoveBundle | undefined, botIds: string[]) => {
  const ids = Array.isArray(bundle?.bots) ? bundle.bots.map((b) => b?.id) : [];
  return ids.length === botIds.length && new Set(ids).size === ids.length && ids.every((id) => typeof id === "string" && botIds.includes(id));
};

/** No answer came: the tunnel is down, the call timed out or the connection dropped. A refusal from the server is a plain Error. */
export class Lost extends Error {}

/** One call to a server engine's /rpc over the tunnel's socket here, with the server's token. */
export function callSocket(socketPath: string, token: string, method: string, params: unknown, ms: number, name = "The server"): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ method, params: params ?? {} });
    let settled = false;
    const done = (f: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      f();
    };
    const req = request({ socketPath, path: "/rpc", method: "POST", headers: { host: "127.0.0.1", "x-liner-token": token, "content-type": "application/json", "content-length": Buffer.byteLength(body) } }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > 256 * 1024 * 1024) req.destroy(new Error("too large"));
        else chunks.push(c);
      });
      res.on("aborted", () => done(() => reject(new Lost(`${name} stopped answering.`))));
      res.on("error", () => done(() => reject(new Lost(`${name} stopped answering.`))));
      res.on("end", () =>
        done(() => {
          if (res.statusCode === 401) return reject(new Error(`${name} turned Liner Code's key away. Add it again to read its key once more.`));
          if (res.statusCode !== 200) return reject(new Error(`${name} answered ${res.statusCode}.`));
          let j: { ok?: boolean; result?: unknown; error?: unknown };
          try {
            j = JSON.parse(Buffer.concat(chunks).toString("utf8")) as typeof j;
          } catch {
            return reject(new Lost(`${name}'s answer was cut short.`));
          }
          if (j.ok) resolve(j.result);
          else reject(new Error(typeof j.error === "string" ? j.error : `${name} refused that.`));
        }),
      );
    });
    const timer = setTimeout(() => done(() => (req.destroy(), reject(new Lost(`${name} didn't answer in time.`)))), ms);
    req.on("error", () => done(() => reject(new Lost(`${name} can't be reached right now.`))));
    req.end(body);
  });
}

/* ---------------------------------------------------------------- the proxy */

/** Headers that are one connection's, never passed on (RFC 9110 7.6.1), and what a page's own request carries that the server must not see. */
const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade", "host", "origin", "cookie", "referer", "x-liner-token"]);
const passOn = (h: IncomingHttpHeaders, drop: Set<string>) => {
  const named = new Set(String(h.connection ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean));
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(h)) if (v !== undefined && !drop.has(k) && !named.has(k)) out[k] = v;
  return out;
};
/** What a server's answer must not carry to the page: no redirect is followed or passed on, and no cookie is set for the Mac's engine. */
const BACK_DROP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade", "location", "set-cookie"]);

/** `rest` as a path the proxy passes on: plain characters, no `..` or `.` part (also %-escaped), no empty part, no backslash. */
export function okRest(rest: unknown): rest is string {
  if (typeof rest !== "string" || rest.length > 2048 || !/^[A-Za-z0-9._~%\-\/]*$/.test(rest)) return false;
  let plain: string;
  try {
    plain = decodeURIComponent(rest);
  } catch {
    return false;
  }
  if (/[\\\u0000-\u001f]/.test(plain)) return false;
  return !plain.split("/").some((part, i, all) => part === ".." || part === "." || (part === "" && i > 0 && i < all.length - 1)) && !plain.startsWith("/");
}

/* ---------------------------------------------------------------- the kept tunnel */

/**
  The tunnel to one server: `ssh -N -L <socket here>:<socket there>`, the far folder checked first, a stale socket here removed.
  Kept open, it is started again after it ends, 2 s at first, doubling to a minute. Connected only once a call through it has
  answered: ssh being up says nothing of the engine there.
*/
class Link {
  readonly id: string;
  readonly target: string;
  readonly name: string;
  readonly local: string;
  readonly far: string;
  child?: ChildProcess;
  startedAt = 0;
  answered = false;
  error?: string;
  stopped = false;
  private s: Servers;
  private delay: number;
  private timer?: NodeJS.Timeout;
  private ping?: NodeJS.Timeout;
  private round = 0;

  constructor(s: Servers, o: { id: string; target: string; name: string; local: string; far: string }) {
    this.s = s;
    this.id = o.id;
    this.target = o.target;
    this.name = o.name;
    this.local = o.local;
    this.far = o.far;
    this.delay = s.retry.first;
  }

  get alive() {
    return Boolean(this.child && this.child.exitCode === null && this.child.signalCode === null);
  }

  start() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.stopped) return;
    const round = ++this.round;
    void this.s.checkFar(this.target, this.name).then((why) => {
      if (this.stopped || round !== this.round) return;
      if (why) {
        this.error = why;
        this.s.changed();
        return this.again();
      }
      this.spawn(round);
    });
  }

  private spawn(round: number) {
    let err = "";
    const began = this.s.now();
    let child: ChildProcess;
    try {
      this.s.ownFolder();
      // ssh won't bind over a file that's there (StreamLocalBindUnlink is said too, for an ssh that reads it): one left from a tunnel that dropped goes.
      rmSync(this.local, { force: true });
      // ControlPath=none: through a ControlMaster in the person's SSH config the forward would be the shared master's, which
      // stopping this ssh doesn't take down.
      child = spawn(this.s.sshBin, sshArgs(this.target, [], ["-N", "-L", `${this.local}:${this.far}`, "-o", "ExitOnForwardFailure=yes", "-o", "StreamLocalBindUnlink=yes", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3", "-o", "ControlPath=none"]), { env: this.s.env, stdio: ["ignore", "ignore", "pipe"] });
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      this.s.changed();
      return this.again();
    }
    this.child = child;
    this.startedAt = began;
    this.answered = false;
    this.error = undefined;
    this.s.changed();
    child.stderr?.on("data", (b: Buffer) => void (err.length < 16_384 && (err += b.toString("utf8"))));
    child.on("error", (e: NodeJS.ErrnoException) => void (e.code === "ENOENT" && (err = "missing")));
    child.on("close", () => {
      if (this.child !== child) return;
      this.child = undefined;
      this.answered = false;
      clearInterval(this.ping);
      this.error = err === "missing" ? "There's no ssh on this Mac's PATH." : /forwarding failed|Could not request local forwarding|bind/i.test(err) ? `The tunnel's end on this Mac couldn't be made: ${lastLine(err)}` : problemOf(this.target, { code: 255, stderr: err }).message;
      this.s.changed();
      if (this.stopped) return;
      // One that stayed up a while starts from the first wait again; one that keeps failing waits longer each time.
      if (this.s.now() - began >= 60_000) this.delay = this.s.retry.first;
      this.again();
    });
    void this.firstCall(round);
  }

  /** The first call once ssh has made the socket here, then one now and then. */
  private async firstCall(round: number) {
    const until = Date.now() + 10_000;
    while (!existsSync(this.local) && Date.now() < until && !this.stopped && round === this.round && this.alive) await new Promise((r) => setTimeout(r, 50));
    if (this.stopped || round !== this.round) return;
    await this.s.pingLink(this);
    clearInterval(this.ping);
    this.ping = setInterval(() => void this.s.pingLink(this), this.s.waits.pingMs);
    this.ping.unref?.();
  }

  private again() {
    if (this.stopped) return;
    const wait = this.delay;
    this.delay = Math.min(this.delay * 2, this.s.retry.max);
    this.timer = setTimeout(() => this.start(), wait);
    this.timer.unref?.();
  }

  stop() {
    this.stopped = true;
    this.round++;
    clearTimeout(this.timer);
    clearInterval(this.ping);
    const c = this.child;
    this.child = undefined;
    c?.kill("SIGTERM");
    rmSync(this.local, { force: true });
  }
}

/* ---------------------------------------------------------------- the class */

type Exec = { code: number; stdout: string; stderr: string; missing?: boolean; timedOut?: boolean };
type Probe = Record<string, string>;

/** A run as kept here: the run the app reads, and what it holds on this Mac until it ends. */
type Live = {
  run: ServerRun;
  endedAt?: number;
  kids: Set<ChildProcess>;
  probe?: Probe;
  ownNode?: boolean;
  fetchNode?: boolean;
  cancelled?: boolean;
  /** The server's id: the one it had in the list (an update, or adding it again), else a new one. */
  id: string;
  pack?: ServerPackage;
  /** The install step put a new package in place. */
  installed?: boolean;
  /** The run's own tunnel while the server isn't in the list yet. */
  link?: Link;
};

/** A step stopped with a problem for the pop-up. */
class Stop extends Error {
  readonly problem: ServerProblem;
  constructor(problem: ServerProblem) {
    super(problem.message);
    this.problem = problem;
  }
}
const stop = (kind: ServerProblemKind, message: string, command?: string) => new Stop({ kind, message, ...(command ? { command } : {}) });

type Saved = { v: 1; servers: BotServer[]; moves: MoveState[]; disown: { moveId: string; serverId: string }[] };

const words = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 300);
const LIVE_STEPS: MoveStep[] = ["prepare", "freeze", "adopt", "confirm", "live", "stuck"];
/** "v24.11.1" as [24, 11]; undefined for anything else. */
const versionOf = (v: string | undefined) => {
  const m = /^v?(\d+)\.(\d+)/.exec(v ?? "");
  return m ? [Number(m[1]), Number(m[2])] : undefined;
};
const newEnough = (v: string | undefined) => (versionOf(v)?.[0] ?? 0) >= NODE_MAJOR;
const short = (v: string) => (versionOf(v) ?? []).join(".");
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export class Servers {
  readonly env: NodeJS.ProcessEnv;
  readonly now: () => number;
  readonly retry: { first: number; max: number };
  readonly waits: { rpcMs: number; upMs: number; idleMs: number; pollMs: number; pingMs: number };
  readonly sshBin = "ssh";
  private o: ServersOptions;
  private dir: string;
  private file: string;
  private saved: Saved;
  private runs = new Map<string, Live>();
  private links = new Map<string, Link>();
  private tokens = new Map<string, string>();
  /** Moves this engine is driving now, so a second press doesn't drive one twice. */
  private driving = new Set<string>();
  private lastLinks = "";
  private quitting = false;

  constructor(o: ServersOptions) {
    this.o = o;
    this.env = o.env;
    this.now = o.now ?? Date.now;
    this.retry = o.retryMs ?? { first: 2000, max: 60_000 };
    const w = o.waits ?? {};
    this.waits = { rpcMs: w.rpcMs ?? RPC_MS, upMs: w.upMs ?? UP_MS, idleMs: w.idleMs ?? IDLE_WAIT_MS, pollMs: w.pollMs ?? 3000, pingMs: w.pingMs ?? PING_MS };
    this.dir = join(o.home, "servers");
    this.file = join(o.home, "servers.json");
    this.saved = this.read();
  }

  private log(line: string) {
    (this.o.log ?? ((l: string) => console.error(l)))(`[servers] ${line}`);
  }

  private read(): Saved {
    try {
      const j = JSON.parse(readFileSync(this.file, "utf8")) as Partial<Saved>;
      return { v: 1, servers: Array.isArray(j.servers) ? j.servers : [], moves: Array.isArray(j.moves) ? j.moves : [], disown: Array.isArray(j.disown) ? j.disown : [] };
    } catch {
      return { v: 1, servers: [], moves: [], disown: [] };
    }
  }

  private save() {
    const now = this.now();
    // Moves that ended a week ago go; the rest stay for the app to read.
    this.saved.moves = this.saved.moves.filter((m) => LIVE_STEPS.includes(m.step) || now - m.updatedAt < MOVES_KEPT_MS).slice(-200);
    writeAtomic(this.file, `${JSON.stringify(this.saved, null, 2)}\n`, { mkdir: true, sync: true });
  }

  /** The folder of tokens, sockets and kept bundles here: this account's alone. */
  ownFolder() {
    mkdirSync(join(this.dir, "moves"), { recursive: true, mode: 0o700 });
    chmodSync(this.dir, 0o700);
    chmodSync(join(this.dir, "moves"), 0o700);
  }

  /** A file only this account may read, written whole: made 0600 from the start, never readable by others for a moment. */
  private writeSecret(file: string, data: string) {
    this.ownFolder();
    const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
    try {
      writeFileSync(tmp, data, { mode: 0o600, flag: "wx" });
      renameSync(tmp, file);
    } finally {
      rmSync(tmp, { force: true });
    }
  }

  /* ---------------------------------------------------------------- the list */

  hosts(): SshHost[] {
    return this.env.HOME ? sshHosts(this.env.HOME) : [];
  }

  list(): { servers: BotServer[]; links: Record<string, ServerLink> } {
    return { servers: structuredClone(this.saved.servers), links: this.linkStates() };
  }

  moves(): MoveState[] {
    return structuredClone(this.saved.moves);
  }

  private find(id: unknown): BotServer | undefined {
    return typeof id === "string" ? this.saved.servers.find((s) => s.id === id) : undefined;
  }
  private get(id: unknown): BotServer {
    const s = this.find(id);
    if (!s) throw new Error("That server isn't in Liner Code's list any more.");
    return s;
  }

  linkStates(): Record<string, ServerLink> {
    const out: Record<string, ServerLink> = {};
    for (const s of this.saved.servers) {
      const l = this.links.get(s.id);
      if (!l || l.stopped) out[s.id] = { state: "offline", error: "Not connected." };
      else if (l.alive && l.answered) out[s.id] = { state: "connected" };
      else if (l.error) out[s.id] = { state: l.alive ? "connecting" : "offline", error: l.error };
      else out[s.id] = { state: "connecting" };
    }
    return out;
  }

  /** The list and the links told to the app, when either changed. */
  changed(force = false) {
    const links = this.linkStates();
    const key = JSON.stringify(links);
    if (!force && key === this.lastLinks) return;
    this.lastLinks = key;
    this.o.emit({ type: "servers", servers: structuredClone(this.saved.servers), links });
  }

  private tokenFile(id: string) {
    if (!/^s_[a-f0-9]{8,16}$/.test(id)) throw new Error("That server can't be named safely.");
    return join(this.dir, `${id}.token`);
  }
  private socketFile(id: string) {
    if (!/^s_[a-f0-9]{8,16}$/.test(id)) throw new Error("That server can't be named safely.");
    return join(this.dir, `${id}.sock`);
  }
  private token(id: string): string {
    let t = this.tokens.get(id);
    if (!t) {
      t = readFileSync(this.tokenFile(id), "utf8").trim();
      this.tokens.set(id, t);
    }
    return t;
  }

  /* ---------------------------------------------------------------- tunnels */

  /** Every server's tunnel kept from when the engine starts, and the moves a restart cut short carried on. */
  start() {
    for (const s of this.saved.servers) {
      try {
        this.keepLink(s);
      } catch (e) {
        this.log(`${s.name}: ${words(e)}`);
      }
    }
    this.changed(true);
    void this.resume();
  }

  private keepLink(s: BotServer): Link {
    const had = this.links.get(s.id);
    if (had && !had.stopped) return had;
    const far = farSocketOf(s.home);
    if (!far) throw new Error(`${s.name}'s home folder can't hold the tunnel's end.`);
    const l = new Link(this, { id: s.id, target: s.target, name: s.name, local: this.socketFile(s.id), far });
    this.links.set(s.id, l);
    l.start();
    return l;
  }

  private dropLink(id: string) {
    const l = this.links.get(id);
    l?.stop();
    this.links.delete(id);
  }

  /** The far check before a tunnel: undefined when it is ready, else why not, in the person's words. */
  async checkFar(target: string, name: string): Promise<string | undefined> {
    const r = await this.exec(undefined, ["sh", "-s"], { input: farCheckScript(), ms: 30_000, target });
    if (r.missing || r.code === 255 || r.code < 0) return problemOf(target, r).message;
    const said = saidOf(r.stdout);
    return folderWhy(name, said.fail) ?? (r.code !== 0 || !said.ready ? `The check on ${name} didn't finish${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}` : undefined);
  }

  /** A call to ask how the server is: its facts kept, and what it owes (a forced move's disown) told once it answers. */
  async pingLink(l: Link) {
    if (l.stopped) return;
    try {
      // What it owes first: nothing else is asked of it until it has frozen the bots taken back from it.
      await this.owed(l.id);
      if (this.owes(l.id)) return;
      const facts = cleanFacts(await this.viaLink(l, "server.facts", {}, Math.min(this.waits.rpcMs, 15_000)));
      const s = this.find(l.id);
      if (s && facts && typeof facts === "object") {
        s.facts = facts;
        s.factsAt = this.now();
        if (typeof facts.version === "string") s.version = facts.version;
        this.save();
        this.changed(true);
      }
    } catch {
      // the state says so
    }
  }

  /** One call through a tunnel; the tunnel's state follows what came back. */
  private async viaLink(l: Link, method: string, params: unknown, ms = this.waits.rpcMs): Promise<unknown> {
    if (l.stopped || !l.alive) throw new Lost(`${l.name} can't be reached right now${l.error ? `: ${l.error}` : "."}`);
    let token: string;
    try {
      token = this.token(l.id);
    } catch {
      throw new Error(`Liner Code has no key for ${l.name}. Add it again.`);
    }
    try {
      const r = await callSocket(l.local, token, method, params, ms, l.name);
      if (!l.answered || l.error) {
        l.answered = true;
        l.error = undefined;
        this.changed();
      }
      return r;
    } catch (e) {
      if (e instanceof Lost && !l.stopped) {
        l.answered = false;
        l.error = `Liner Code on ${l.name} isn't answering.`;
        this.changed();
      }
      throw e;
    }
  }

  /** A call to a server engine's /rpc through its tunnel. Lost when no answer came; an Error with the server's words when it refused. */
  async rpcVia(serverId: string, method: string, params: unknown = {}, ms?: number): Promise<unknown> {
    const s = this.get(serverId);
    const l = this.links.get(s.id);
    if (!l) throw new Lost(`${s.name} can't be reached right now.`);
    // The newer owner always wins: a server that owes a disown hears it before anything else, so no answer of a copy it still
    // runs comes in here first.
    if (method !== "move.disown" && this.owes(s.id)) {
      await this.owed(s.id);
      if (this.owes(s.id)) throw new Lost(`${s.name} hasn't yet heard that its bots were taken back to ${this.macName()}.`);
    }
    return this.viaLink(l, method, params, ms);
  }

  /** Whether a server's tunnel carries calls now. */
  connected(id: string) {
    const l = this.links.get(id);
    return Boolean(l && !l.stopped && l.alive && l.answered);
  }

  private async whenConnected(id: string, ms: number) {
    const until = Date.now() + ms;
    while (!this.connected(id) && Date.now() < until && !this.quitting) await new Promise((r) => setTimeout(r, 100));
    return this.connected(id);
  }

  /** Every tunnel and run stopped: the engine is quitting. Nothing on any server is touched. */
  stop() {
    this.quitting = true;
    for (const l of this.links.values()) l.stop();
    this.links.clear();
    for (const live of this.runs.values()) {
      for (const k of live.kids) k.kill("SIGTERM");
      live.link?.stop();
    }
  }

  /* ---------------------------------------------------------------- the proxy */

  /**
    /remote/<id>/<rest> on this Mac's engine (server.ts has checked the Mac's token): passed on through the tunnel to the
    server engine with its token in place of the Mac's, only for a server in the list and a plain path. Origin, Cookie and
    the hop-by-hop headers stay here; the answer comes back as it streams, /events included, and whichever side closes
    first closes the other. No redirect is followed.
  */
  proxy(req: IncomingMessage, res: ServerResponse, serverId: string, rest: string): void {
    const s = this.find(serverId);
    if (!s) return void res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("That server isn't in Liner Code's list.");
    if (!okRest(rest)) return void res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("That isn't a path Liner Code passes on.");
    // Until a server has heard the disown it owes, the window sees nothing of it: no list or chat of a copy it may still run.
    if (this.owes(s.id)) {
      void this.owed(s.id);
      return void res.writeHead(503, { "content-type": "text/plain; charset=utf-8" }).end(`${s.name} hasn't yet heard that its bots were taken back to ${this.macName()}. Try again in a moment.`);
    }
    const l = this.links.get(s.id);
    let token: string;
    try {
      token = this.token(s.id);
    } catch {
      return void res.writeHead(502, { "content-type": "text/plain; charset=utf-8" }).end(`Liner Code has no key for ${s.name}. Add it again.`);
    }
    if (!l || l.stopped || !l.alive) return void res.writeHead(502, { "content-type": "text/plain; charset=utf-8" }).end(`${s.name} can't be reached right now${l?.error ? `: ${l.error}` : "."}`);
    const url = URL.parse(req.url ?? "/", "http://127.0.0.1");
    const query = url?.searchParams ?? new URLSearchParams();
    if (query.has("token")) query.set("token", token);
    const q = query.toString();
    const headers = passOn(req.headers, HOP);
    headers.host = "127.0.0.1";
    headers["x-liner-token"] = token;
    const up = request({ socketPath: l.local, path: `/${rest}${q ? `?${q}` : ""}`, method: req.method, headers }, (back) => {
      const h = passOn(back.headers, BACK_DROP);
      res.writeHead(back.statusCode ?? 502, h);
      // An event stream's lines go on as they come.
      res.flushHeaders();
      res.socket?.setNoDelay(true);
      back.pipe(res);
      back.on("aborted", () => res.destroy());
      back.on("error", () => res.destroy());
      back.on("close", () => void (res.writableEnded || res.destroy()));
    });
    up.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" }).end(`${s.name} can't be reached right now.`);
      else res.destroy();
    });
    // The page went (a reload, a closed window): the call there goes too, so an event stream there isn't kept for nobody.
    res.on("close", () => void (res.writableFinished || up.destroy()));
    req.pipe(up);
  }

  /* ---------------------------------------------------------------- runs */

  private sweep() {
    const now = this.now();
    for (const [id, l] of this.runs) if (l.endedAt !== undefined && now - l.endedAt > RUN_KEPT_MS) this.runs.delete(id);
  }

  private emitRun(live: Live) {
    this.o.emit({ type: "server.run", run: structuredClone(live.run) });
  }

  /**
    A run that adds `target`. One still going for it is answered with its id. With fetchNode, one that stopped for want of
    Node carries on from the node step, fetching Node there.
  */
  add(p: { target?: unknown; fetchNode?: unknown }): { runId: string } {
    const target = p?.target;
    if (!okTarget(target)) throw new Error("That isn't a server name Liner Code can give ssh: pick a Host from your SSH config, or write user@host.");
    this.sweep();
    const going = [...this.runs.values()].find((l) => l.run.target === target && l.endedAt === undefined);
    if (going) return { runId: going.run.id };
    if (p.fetchNode === true) {
      const last = [...this.runs.values()].filter((l) => l.run.target === target && !l.run.update).at(-1);
      if (last && last.run.problem?.kind === "node" && last.probe) {
        last.endedAt = undefined;
        last.fetchNode = true;
        delete last.run.problem;
        for (const s of last.run.steps) if (s.state === "failed") s.state = "waiting";
        void this.go(last, "node");
        return { runId: last.run.id };
      }
    }
    const had = this.saved.servers.find((s) => s.target === target);
    return { runId: this.begin(target, had?.id ?? `s_${randomBytes(5).toString("hex")}`, false, p.fetchNode === true) };
  }

  /** Sends this Liner Code's server package and switches over once no bot turn runs there. */
  update(p: { id?: unknown }): { runId: string } {
    const s = this.get(p?.id);
    this.sweep();
    const going = [...this.runs.values()].find((l) => l.run.target === s.target && l.endedAt === undefined);
    if (going) return { runId: going.run.id };
    return { runId: this.begin(s.target, s.id, true, false) };
  }

  private begin(target: string, id: string, update: boolean, fetchNode: boolean) {
    const runId = `sv_${randomBytes(6).toString("hex")}`;
    const live: Live = { run: { id: runId, target, ...(update ? { update: true } : {}), steps: SERVER_STEPS.map((key) => ({ key, state: "waiting" as const })) }, kids: new Set(), fetchNode, id };
    this.runs.set(runId, live);
    this.emitRun(live);
    void this.go(live, "reach");
    return runId;
  }

  run(p: { runId?: unknown }): ServerRun {
    this.sweep();
    const l = typeof p?.runId === "string" ? this.runs.get(p.runId) : undefined;
    if (!l) throw new Error("That run is over.");
    return structuredClone(l.run);
  }

  /** A run stopped: what runs ends here. Nothing on the server is undone: what was installed there stays, for the next try. */
  cancel(p: { runId?: unknown }) {
    const l = typeof p?.runId === "string" ? this.runs.get(p.runId) : undefined;
    if (!l || l.endedAt !== undefined) return null;
    l.cancelled = true;
    for (const k of l.kids) k.kill("SIGTERM");
    l.link?.stop();
    l.link = undefined;
    for (const s of l.run.steps) if (s.state === "working") s.state = "failed";
    l.run.problem = { kind: "other", message: "Stopped." };
    l.endedAt = this.now();
    this.emitRun(l);
    return null;
  }

  /** One ssh call: its output, its exit, killed when the run is cancelled or after `ms`. */
  private exec(live: Live | undefined, remote: string[], o: { input?: string | Buffer; ms: number; target?: string }): Promise<Exec> {
    const target = o.target ?? live?.run.target ?? "";
    return new Promise((resolve) => {
      let done = false;
      let child: ChildProcess;
      const finish = (r: Exec) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (live) live.kids.delete(child);
        resolve(r);
      };
      try {
        child = spawn(this.sshBin, sshArgs(target, remote), { env: this.env, stdio: ["pipe", "pipe", "pipe"] });
      } catch (e) {
        return resolve({ code: -1, stdout: "", stderr: words(e) });
      }
      live?.kids.add(child);
      const out: Buffer[] = [];
      let outSize = 0;
      let err = "";
      let timedOut = false;
      child.stdout!.on("data", (b: Buffer) => {
        outSize += b.length;
        if (outSize <= 4 * 1024 * 1024) out.push(b);
      });
      child.stderr!.on("data", (b: Buffer) => void (err.length < 64 * 1024 && (err += b.toString("utf8"))));
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, o.ms);
      child.on("error", (e: NodeJS.ErrnoException) => finish({ code: -1, stdout: "", stderr: err, missing: e.code === "ENOENT" }));
      child.on("close", (code, signal) => finish({ code: code ?? (signal ? -2 : -1), stdout: Buffer.concat(out).toString("utf8"), stderr: err, timedOut }));
      child.stdin!.on("error", () => {});
      child.stdin!.end(o.input ?? "");
    });
  }

  /** A script over stdin to `sh -s` there (or, with `input`, the package to SERVER_UPLOAD). A failure of ssh itself is a Stop with its problem. */
  private async script(live: Live, text: string, ms: number, input?: Buffer): Promise<Exec & { said: Record<string, string> }> {
    const r = input ? await this.exec(live, [SERVER_UPLOAD], { input, ms }) : await this.exec(live, ["sh", "-s"], { input: text, ms });
    if (live.cancelled) throw stop("other", "Stopped.");
    if (r.missing || r.code === 255 || r.code < 0) throw new Stop(problemOf(live.run.target, r));
    return { ...r, said: saidOf(r.stdout) };
  }

  private async step(live: Live, key: ServerStepKey, work: (say: (fact: string) => void) => Promise<string>) {
    const s = live.run.steps.find((x) => x.key === key)!;
    s.state = "working";
    delete s.fact;
    this.emitRun(live);
    const say = (fact: string) => {
      s.fact = fact.slice(0, 120);
      this.emitRun(live);
    };
    try {
      s.fact = (await work(say)).slice(0, 120);
      s.state = "done";
    } catch (e) {
      s.state = "failed";
      throw e;
    } finally {
      this.emitRun(live);
    }
  }

  private nameOf(target: string) {
    return cleanName(target.includes("@") ? target.slice(target.lastIndexOf("@") + 1) : target, "Server").replace(/^\[|\]$/g, "");
  }

  private async go(live: Live, from: ServerStepKey) {
    const run = live.run;
    const at = (k: ServerStepKey) => SERVER_STEPS.indexOf(k) >= SERVER_STEPS.indexOf(from);
    const name = this.find(live.id)?.name ?? this.nameOf(run.target);
    try {
      if (at("reach")) await this.step(live, "reach", () => this.reach(live, name));
      if (at("node")) await this.step(live, "node", () => this.node(live, name));
      if (at("send")) await this.step(live, "send", () => this.send(live, name));
      if (at("install")) await this.step(live, "install", () => this.install(live, name));
      await this.step(live, "start", (say) => this.startStep(live, name, say));
      await this.step(live, "link", () => this.linkStep(live, name));
      run.serverId = live.id;
    } catch (e) {
      if (live.cancelled) return;
      run.problem = e instanceof Stop ? e.problem : { kind: "other", message: words(e) };
      for (const s of run.steps) if (s.state === "working") s.state = "failed";
      // The run's own tunnel goes; a server in the list keeps its kept one, which tries again by itself.
      if (live.link && this.links.get(live.id) !== live.link) live.link.stop();
      live.link = undefined;
      this.log(`${run.target}: ${run.problem.message}`);
    } finally {
      if (!live.cancelled) {
        live.endedAt = this.now();
        this.emitRun(live);
      }
    }
  }

  /** reach: what the server is. Linux (or macOS, for a stand-in) on x64 or arm64, with a home that can hold the socket's path. */
  private async reach(live: Live, name: string): Promise<string> {
    const r = await this.script(live, SERVER_PROBE, 30_000);
    if (r.code !== 0 || !r.said.done) throw stop("other", `The check on ${name} didn't finish${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    live.probe = r.said;
    const p = r.said;
    if (!farSocketOf(p.home)) throw stop("other", `Liner Code can't put its socket in your home folder on ${name} (${(p.home || "none").slice(0, 60)}): it needs a plain path shorter than about 70 characters.`);
    if (!platformOf(p.os, p.arch)) throw stop("platform", `A server for bots runs Linux, on x64 or arm64. ${name} is ${[p.os || "an unknown system", p.arch].filter(Boolean).join(" ")}.`);
    const system = p.name ? `${p.name.split(/\s+/)[0]}${p.release ? ` ${p.release}` : ""}` : p.os;
    const mem = Number(p.mem) > 0 ? `${(Number(p.mem) / 1024 ** 3).toFixed(1)} GB` : "";
    return [system, p.arch, mem].filter(Boolean).join(" · ");
  }

  /** node: Node 24 or newer there, Liner's own first; fetched into Liner's own folder only when the person asked. */
  private async node(live: Live, name: string): Promise<string> {
    const p = live.probe!;
    if (newEnough(p.ownnode)) {
      live.ownNode = true;
      return `${short(p.ownnode)} found`;
    }
    if (newEnough(p.node) && p.npm) {
      live.ownNode = false;
      return `${short(p.node)} found`;
    }
    const platform = platformOf(p.os, p.arch)!;
    if (!live.fetchNode) {
      const had = p.node ? `Node ${short(p.node)}${p.npm ? "" : " without npm"}` : "no Node";
      throw stop("node", `${name} has ${had}. Liner Code's server needs Node ${NODE_MAJOR} or newer, with npm.`);
    }
    const dist = this.o.nodeDist;
    let text: string;
    try {
      text = serverNodeScript(platform, dist ? { dist: dist.url, sha256: dist.sha256[platform] } : {});
    } catch (e) {
      throw stop("other", words(e));
    }
    const r = await this.script(live, text, 10 * 60_000);
    const fail = r.said.fail;
    const folder = folderWhy(name, fail);
    if (folder) throw stop("other", folder);
    if (fail === "fetcher") throw stop("other", `${name} has neither curl nor wget to fetch Node with. Install Node ${NODE_MAJOR} on the server, then try again.`);
    if (fail === "download") throw stop("other", `${name} couldn't download Node from nodejs.org. Install Node ${NODE_MAJOR} on the server, then try again.`);
    if (fail === "checksum") throw stop("other", `The Node ${name} downloaded isn't the one Liner Code expects, so it wasn't used.`);
    if (r.code !== 0 || !newEnough(r.said.node)) throw stop("other", `Node didn't unpack on ${name}${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    live.ownNode = true;
    p.ownnode = r.said.node;
    return `${short(r.said.node)} fetched`;
  }

  /** send: the package over ssh's stdin into Liner's own 0700 folder there; its checksum is checked as it is installed. */
  private async send(live: Live, name: string): Promise<string> {
    const pack = await (this.o.package ?? (() => serverPackage(this.env)))();
    if (!pack) throw stop("package", "This Liner Code carries no server package to send: it was built without npm run server:pack.");
    if (!okVersion(pack.version) || !okSha(pack.sha256)) throw stop("package", "This Liner Code's server package can't be named safely.");
    live.pack = pack;
    if (live.probe!.sha === pack.sha256) return `${pack.version} · already there`;
    const folder = await this.script(live, SERVER_FOLDER, 30_000);
    const why = folderWhy(name, folder.said.fail);
    if (why) throw stop("other", why);
    if (folder.code !== 0 || !folder.said.ready) throw stop("other", `Liner Code's folder on ${name} couldn't be made${lastLine(folder.stderr) ? `: ${lastLine(folder.stderr)}` : "."}`);
    const bytes = readFileSync(pack.file);
    const up = await this.script(live, "", 10 * 60_000, bytes);
    if (up.code !== 0) throw stop("other", `The package didn't reach ${name}${lastLine(up.stderr) ? `: ${lastLine(up.stderr)}` : "."}`);
    return `${pack.version} · ${(bytes.length / 1e6).toFixed(1)} MB`;
  }

  /** install: checked against the checksum made here, unpacked beside the last one, its dependencies installed, `current` pointed at it. */
  private async install(live: Live, name: string): Promise<string> {
    const pack = live.pack!;
    if (live.probe!.sha === pack.sha256) return `${pack.version} · already there`;
    const r = await this.script(live, serverInstallScript({ version: pack.version, sha256: pack.sha256, ownNode: Boolean(live.ownNode) }), 15 * 60_000);
    const folder = folderWhy(name, r.said.fail);
    if (folder) throw stop("other", folder);
    if (r.said.fail === "checksum") throw stop("other", `The package that reached ${name} isn't the one this Mac sent, so it wasn't installed.`);
    if (r.said.fail === "npm") throw stop("other", `npm didn't install Liner Code's server on ${name}${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    if (r.code !== 0 || !r.said.installed) throw stop("other", `Liner Code's server didn't install on ${name}${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    live.installed = true;
    live.probe!.sha = pack.sha256;
    return `${pack.version} · checksum matches · installed`;
  }

  /**
    start: an engine already running there with the old package (an update, or adding the server again) is asked to quit once
    no bot turn runs (server.restartWhenIdle), which is waited for and said ("Waits for 2 running turns"); then the service
    is written and started, or the engine started with nohup where there is no systemd.
  */
  private async startStep(live: Live, name: string, say: (fact: string) => void): Promise<string> {
    let switched = false;
    if (live.installed && live.probe!.up) switched = await this.switchOver(live, name, say);
    const zone = this.o.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!okZone(zone)) throw stop("other", `This Mac's time zone (${String(zone).slice(0, 40)}) can't be given to ${name}.`);
    const r = await this.script(live, serverStartScript({ zone, ownNode: Boolean(live.ownNode) }), 2 * 60_000);
    const folder = folderWhy(name, r.said.fail);
    if (folder) throw stop("other", folder);
    if (r.said.fail === "linger") {
      const user = /^[a-z_][a-z0-9_.-]{0,31}\$?$/i.test(r.said.user ?? "") ? r.said.user : '"$USER"';
      throw stop("linger", `systemd on ${name} would stop Liner Code when you log out there. Run this once on ${name} (it asks for your password there), then try again.`, `sudo loginctl enable-linger ${user}`);
    }
    if (r.said.fail === "service") throw stop("service", `The service didn't start on ${name}${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    if (r.said.fail === "nonode") throw stop("node", `${name} has no Node for Liner Code's server to run on.`);
    if (r.code !== 0 || !r.said.kind) throw stop("other", `Liner Code didn't start on ${name}${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    const lead = switched ? "Switched over · " : "";
    if (r.said.kind === "systemd") return `${lead}A user service: it comes back after a restart`;
    return `${lead}${r.said.already ? "Running already" : "Started with nohup"}: no systemd there, so it won't come back after the server restarts`;
  }

  /**
    The engine there asked to quit once no bot turn runs, and that waited for: until a call through the tunnel no longer
    answers. False when no engine answered (none was running, or a socket was left behind).
  */
  private async switchOver(live: Live, name: string, say: (fact: string) => void): Promise<boolean> {
    let link: Link;
    try {
      link = await this.openLink(live, name, 0);
    } catch {
      return false;
    }
    let busy: number;
    try {
      busy = Number(((await this.viaLink(link, "server.restartWhenIdle", {}, 15_000)) as { busy?: number })?.busy ?? 0);
    } catch (e) {
      if (e instanceof Lost) return false;
      throw stop("other", `${name} wouldn't switch over: ${words(e)}`);
    }
    const until = this.now() + this.waits.idleMs;
    for (;;) {
      if (live.cancelled) throw stop("other", "Stopped.");
      say(busy > 0 ? `Waits for ${plural(busy, "running turn")}` : "Switching over");
      await new Promise((r) => setTimeout(r, this.waits.pollMs));
      try {
        busy = cleanFacts(await this.viaLink(link, "server.facts", {}, 10_000))?.busy ?? 0;
      } catch (e) {
        if (e instanceof Lost) return true;
      }
      if (this.now() >= until) throw stop("other", `${name} still has ${plural(busy, "turn")} running after ${Math.round(this.waits.idleMs / 60_000)} minutes. It switches over by itself once they end.`);
    }
  }

  /**
    The tunnel for this run: the server's kept one (started afresh, since the token may be new) once the token was read over
    ssh into the 0600 file here, or the run's own while the server isn't in the list yet. Waits for a call through it to answer.
  */
  private async openLink(live: Live, name: string, wait: number): Promise<Link> {
    const r = await this.script(live, farCheckScript({ token: true, wait }), (wait + 30) * 1000);
    const why = folderWhy(name, r.said.fail);
    if (why) throw stop("other", why);
    const token = tokenOf(r.stdout);
    if (r.code !== 0 || !token) throw stop("other", `Liner Code on ${name} didn't hand over its key${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    const far = farSocketOf(live.probe!.home)!;
    this.writeSecret(this.tokenFile(live.id), `${token}\n`);
    this.tokens.set(live.id, token);
    live.link?.stop();
    const inList = this.find(live.id);
    if (inList) this.dropLink(live.id);
    const link = new Link(this, { id: live.id, target: live.run.target, name, local: this.socketFile(live.id), far });
    if (inList) this.links.set(live.id, link);
    else live.link = link;
    link.start();
    const until = Date.now() + this.waits.upMs;
    while (!(link.alive && link.answered)) {
      if (live.cancelled) throw stop("other", "Stopped.");
      if (Date.now() >= until) throw stop("unreachable", `Liner Code on ${name} didn't answer through the SSH tunnel${link.error ? `: ${link.error}` : "."}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    return link;
  }

  /** link: the socket and the token there checked, the token read into the 0600 file here, the tunnel opened, the server saved. */
  private async linkStep(live: Live, name: string): Promise<string> {
    const link = await this.openLink(live, name, Math.round(this.waits.upMs / 1000));
    const facts = cleanFacts(
      await this.viaLink(link, "server.facts", {}, 15_000).catch((e: unknown) => {
        throw stop("unreachable", `Liner Code on ${name} didn't answer through the SSH tunnel: ${words(e)}`);
      }),
    );
    const had = this.find(live.id);
    const s: BotServer = { id: live.id, name, target: live.run.target, home: live.probe!.home, ...(facts?.version ? { version: facts.version } : live.pack ? { version: live.pack.version } : {}), addedAt: had?.addedAt ?? this.now(), ...(facts ? { facts, factsAt: this.now() } : {}) };
    if (had) Object.assign(had, s);
    else this.saved.servers.push(s);
    // The run's tunnel is the server's from now on, kept as any.
    if (live.link) {
      this.links.get(live.id)?.stop();
      this.links.set(live.id, live.link);
      live.link = undefined;
    }
    this.save();
    this.changed(true);
    void this.owed(live.id);
    if (live.pack && facts?.version && facts.version !== live.pack.version) return `Connected · it still runs ${facts.version}`;
    return "Socket to socket over SSH · no port opened";
  }

  /* ---------------------------------------------------------------- facts, bots, forget */

  async facts(p: { id?: unknown }): Promise<{ facts?: ServerFacts; at?: number; stale: boolean }> {
    const s = this.get(p?.id);
    try {
      const facts = cleanFacts(await this.rpcVia(s.id, "server.facts", {}, 15_000));
      if (!facts) throw new Error("Its facts weren't facts.");
      s.facts = facts;
      s.factsAt = this.now();
      if (typeof facts?.version === "string") s.version = facts.version;
      this.save();
      return { facts, at: s.factsAt, stale: false };
    } catch {
      return { ...(s.facts ? { facts: s.facts } : {}), ...(s.factsAt ? { at: s.factsAt } : {}), stale: true };
    }
  }

  /** A server's bots, less any this Mac holds live with a number as high: the newer owner always wins. */
  async bots(p: { id?: unknown }): Promise<ServerBot[]> {
    const s = this.get(p?.id);
    const list = (await this.rpcVia(s.id, "server.bots", {})) as ServerBot[];
    return list.filter((b) => !this.newerHere(b.id, b.epoch));
  }

  /** Whether this Mac holds a bot live with an ownership number at least `epoch` (unset: 0). */
  private newerHere(botId: string, epoch: number | undefined) {
    const mine = this.o.ownEpoch?.(botId);
    return mine !== undefined && mine >= (epoch ?? 0);
  }

  /** A server let go of here: refused while a bot lives there, a move with it is under way, or it owes a disown. Its tunnel and its key here go; nothing there is touched. */
  forget(p: { id?: unknown }) {
    const s = this.get(p?.id);
    const n = this.o.livesOn?.(s.id) ?? 0;
    if (n > 0) throw new Error(`${plural(n, "bot")} ${n === 1 ? "lives" : "live"} on ${s.name}. Move ${n === 1 ? "it" : "them"} to this Mac first.`);
    if (this.saved.moves.some((m) => m.serverId === s.id && LIVE_STEPS.includes(m.step))) throw new Error(`A move with ${s.name} is under way. Finish it or keep the bots where they were first.`);
    // A server that still has to hear that bots were taken back from it would run its copies for good once forgotten.
    if (this.owes(s.id)) throw new Error(`${s.name} still has to hear that its bots were taken back to ${this.macName()}. Let it answer once, then forget it.`);
    this.dropLink(s.id);
    rmSync(this.tokenFile(s.id), { force: true });
    rmSync(this.socketFile(s.id), { force: true });
    this.tokens.delete(s.id);
    this.saved.servers = this.saved.servers.filter((x) => x.id !== s.id);
    this.saved.disown = this.saved.disown.filter((d) => d.serverId !== s.id);
    this.save();
    this.changed(true);
    return null;
  }

  /* ---------------------------------------------------------------- moves */

  private remote(serverId: string): MoveSide {
    const c = <T>(method: string, ms?: number) => (p: unknown) => this.rpcVia(serverId, method, p, ms) as Promise<T>;
    return {
      plan: c<MovePlan>("move.plan"),
      // Cloning the projects there may take a while.
      prepare: c<{ map: Record<string, string>; problems: Record<string, string> }>("move.prepare", 15 * 60_000),
      out: c<MoveBundle>("move.out", 2 * 60_000),
      adopt: c<{ adopted: string[] }>("move.adopt", 5 * 60_000),
      gone: c<null>("move.gone"),
      live: c<null>("move.live"),
      holds: c<{ holds: boolean; state?: BotLives["state"] }>("move.holds"),
      keep: c<null>("move.keep"),
      disown: c<null>("move.disown"),
    };
  }

  private macName() {
    return this.o.macName ?? "this Mac";
  }

  /** The source and the target of a move, each with how it is named on the other. */
  private sides(m: MoveState) {
    const s = this.get(m.serverId);
    const mac = { id: "mac", name: this.macName(), side: this.o.move };
    const srv = { id: s.id, name: s.name, side: this.remote(s.id) };
    return m.dir === "to" ? { source: mac, target: srv, server: s } : { source: srv, target: mac, server: s };
  }

  private underWay(botIds: string[]) {
    return this.saved.moves.find((m) => LIVE_STEPS.includes(m.step) && m.botIds.some((b) => botIds.includes(b)));
  }

  /** What a move would take, for the Move pop-up: asked of the engine the bots live on now. */
  async planMove(p: { botId?: unknown; serverId?: unknown; dir?: unknown }): Promise<MovePlan> {
    const s = this.get(p?.serverId);
    if (typeof p.botId !== "string" || (p.dir !== "to" && p.dir !== "from")) throw new Error("That isn't a move Liner Code can make.");
    if (p.dir === "from") {
      const plan = (await this.rpcVia(s.id, "move.plan", { botId: p.botId })) as MovePlan;
      // A bot this Mac holds live is newer here than any copy there (it was taken back): nothing of that copy comes back.
      const mine = plan.bots.find((b) => this.o.ownEpoch?.(b.id) !== undefined);
      return mine ? { ...plan, can: false, why: `${mine.name} lives on ${this.macName()} already.` } : plan;
    }
    const plan = await this.o.move.plan({ botId: p.botId });
    if (plan.can && !this.connected(s.id)) return { ...plan, can: false, why: `${s.name} can't be reached right now.` };
    const going = this.underWay(plan.botIds);
    if (plan.can && going) return { ...plan, can: false, why: "A move of these bots is under way." };
    return plan;
  }

  /** Starts a move; it goes on by itself, step by step, each saved before it's taken (`server.move` events). */
  async move(p: { botId?: unknown; serverId?: unknown; dir?: unknown }): Promise<MoveState> {
    const s = this.get(p?.serverId);
    const plan = await this.planMove(p);
    if (!plan.can) throw new Error(plan.why ?? "These bots can't move now.");
    const botIds = plan.botIds.length ? plan.botIds : [String(p.botId)];
    if (this.underWay(botIds)) throw new Error("A move of these bots is under way.");
    const now = this.now();
    const m: MoveState = { id: `mv_${randomBytes(6).toString("hex")}`, serverId: s.id, dir: p.dir as "to" | "from", botId: String(p.botId), botIds, groupIds: plan.groupIds ?? [], step: "prepare", createdAt: now, updatedAt: now };
    this.saved.moves.push(m);
    this.put(m);
    void this.drive(m.id, plan.projects ?? []);
    return structuredClone(m);
  }

  /** A move saved and told, before the step it now names is taken. */
  private put(m: MoveState) {
    m.updatedAt = this.now();
    this.save();
    this.o.emit({ type: "server.move", move: structuredClone(m) });
  }

  private moveOf(id: unknown): MoveState {
    const m = typeof id === "string" ? this.saved.moves.find((x) => x.id === id) : undefined;
    if (!m) throw new Error("There's no such move.");
    return m;
  }

  private bundleFile(moveId: string) {
    if (!/^mv_[a-f0-9]{12}$/.test(moveId)) throw new Error("That move can't be named safely.");
    return join(this.dir, "moves", `${moveId}.json`);
  }
  /** The bundle a move handed over, kept in a 0600 file until it's done: a retried adopt sends it again, a take back adopts it here. */
  private keepBundle(moveId: string, bundle: MoveBundle) {
    this.writeSecret(this.bundleFile(moveId), JSON.stringify(bundle));
  }
  private bundleOf(moveId: string): MoveBundle | undefined {
    try {
      return JSON.parse(readFileSync(this.bundleFile(moveId), "utf8")) as MoveBundle;
    } catch {
      return undefined;
    }
  }

  private stuck(m: MoveState, at: MoveStep, e: unknown) {
    m.step = "stuck";
    m.at = at;
    m.error = words(e);
    this.put(m);
  }
  private failed(m: MoveState, at: MoveStep, error: string) {
    m.step = "failed";
    m.at = at;
    m.error = error;
    this.put(m);
    rmSync(this.bundleFile(m.id), { force: true });
  }

  /** A move driven from the step it names to done, or until a step's answer is lost (stuck) or it is refused before anything froze (failed). */
  private async drive(id: string, projects: MoveProject[] = []) {
    if (this.driving.has(id)) return;
    this.driving.add(id);
    try {
      const m = this.moveOf(id);
      const { source, target } = this.sides(m);
      const to = { id: target.id, name: target.name };
      const from = { id: source.id, name: source.name };
      if (m.step === "prepare") {
        try {
          const r = await target.side.prepare({ projects });
          const problems = Object.values(r?.problems ?? {});
          if (problems.length) return this.failed(m, "prepare", problems.join(" "));
          m.projects = r?.map ?? {};
        } catch (e) {
          return this.failed(m, "prepare", `${target.name} couldn't get the projects ready: ${words(e)}`);
        }
        m.step = "freeze";
        this.put(m);
      }
      if (m.step === "freeze") {
        try {
          const bundle = await source.side.out({ moveId: m.id, botIds: m.botIds, to });
          // The source's word on what goes: a bundle of other bots than the move named is no part of this move.
          if (!sameBots(bundle, m.botIds)) throw new Error(`${source.name} gave other bots than the move named, so nothing was taken.`);
          this.keepBundle(m.id, bundle);
        } catch (e) {
          if (e instanceof Lost) return this.stuck(m, "freeze", e);
          // Refused there in so many words: the target never got anything, so the source lets go of what it may have frozen.
          try {
            await source.side.keep({ moveId: m.id });
          } catch (k) {
            return this.stuck(m, "freeze", k);
          }
          return this.failed(m, "freeze", words(e));
        }
        m.step = "adopt";
        this.put(m);
      }
      if (m.step === "adopt") {
        try {
          const bundle = this.bundleOf(m.id) ?? (await source.side.out({ moveId: m.id, botIds: m.botIds, to }));
          if (!sameBots(bundle, m.botIds)) return this.failed(m, "adopt", `${source.name} gave other bots than the move named, so nothing was taken.`);
          await target.side.adopt({ moveId: m.id, bundle, projects: m.projects ?? {}, from });
        } catch (e) {
          return this.stuck(m, "adopt", e);
        }
        m.step = "confirm";
        this.put(m);
      }
      if (m.step === "confirm") {
        try {
          await source.side.gone({ moveId: m.id });
        } catch (e) {
          return this.stuck(m, "confirm", e);
        }
        m.step = "live";
        this.put(m);
      }
      // The last step: the target wakes the bots only now that the source let them go, so a target that never hears it runs nothing.
      if (m.step === "live") {
        try {
          await target.side.live({ moveId: m.id });
        } catch (e) {
          return this.stuck(m, "live", e);
        }
        m.step = "done";
        delete m.at;
        delete m.error;
        this.put(m);
        rmSync(this.bundleFile(m.id), { force: true });
      }
    } catch (e) {
      this.log(`move ${id}: ${words(e)}`);
    } finally {
      this.driving.delete(id);
    }
  }

  /**
    After a restart of this engine: a move at freeze, adopt, confirm or live is tried once more, as soon as its server answers (or
    stuck if it doesn't within a minute); one cut short while the projects were being got ready is failed, since nothing froze.
  */
  private async resume() {
    for (const m of this.saved.moves) {
      if (m.step === "prepare") this.failed(m, "prepare", "Liner Code stopped while the projects were being got ready. Nothing moved.");
    }
    await Promise.all(
      this.saved.moves
        .filter((m) => m.step === "freeze" || m.step === "adopt" || m.step === "confirm" || m.step === "live")
        .map(async (m) => {
          if (!this.find(m.serverId)) return this.stuck(m, m.step, new Error("That server isn't in the list any more."));
          if (!(await this.whenConnected(m.serverId, this.waits.upMs))) return this.stuck(m, m.step, new Lost(`${this.get(m.serverId).name} can't be reached right now.`));
          await this.drive(m.id);
        }),
    );
  }

  /** Try again: a stuck move repeats the step that stuck, with the same id. */
  async retryMove(p: { id?: unknown }): Promise<MoveState> {
    const m = this.moveOf(p?.id);
    if (m.step !== "stuck" || !m.at) throw new Error("That move isn't waiting to be tried again.");
    if (this.driving.has(m.id)) return structuredClone(m);
    m.step = m.at;
    delete m.error;
    this.put(m);
    await this.drive(m.id);
    return structuredClone(this.moveOf(m.id));
  }

  /**
    Keep it here: a stuck move undone, only once the target says it doesn't hold the bots; then the source unfreezes them.
    Refused while the target can't be asked.
  */
  async keepHere(p: { id?: unknown }): Promise<MoveState> {
    const m = this.moveOf(p?.id);
    if (m.step !== "stuck") throw new Error("Only a move that stuck can be kept where it was.");
    const { source, target } = this.sides(m);
    let h: { holds: boolean };
    try {
      h = await target.side.holds({ moveId: m.id });
    } catch (e) {
      throw new Error(e instanceof Lost ? `${target.name} can't be reached, so Liner Code can't tell whether it took the bots. Try again once it answers.` : `${target.name} couldn't say whether it took the bots: ${words(e)}`);
    }
    if (h?.holds) throw new Error(`${target.name} has the bots already. Press Try again to finish the move.`);
    try {
      await source.side.keep({ moveId: m.id });
    } catch (e) {
      throw new Error(e instanceof Lost ? `${source.name} can't be reached to wake the bots again. Try again once it answers.` : words(e));
    }
    this.failed(m, m.at ?? "stuck", `Kept on ${source.name}: ${target.name} never took the bots.`);
    return structuredClone(m);
  }

  /**
    Take it back anyway: the bots of a stuck move live on this Mac again, with an ownership number above both copies, and the
    move is marked forced; the server is told to freeze its copy (move.disown) before anything else the next time it answers.
    A move back to this Mac only while the server can't be reached (the bundle this Mac already has is taken in). A move to the
    server stuck at adopt or confirm whenever: the server holds at most a copy still arriving, which never woke. Stuck at its last
    step, the server may have woken it already, so the words say it may run on both until the server answers.
  */
  async takeBack(p: { id?: unknown }): Promise<MoveState> {
    const m = this.moveOf(p?.id);
    const s = this.get(m.serverId);
    const from = { id: s.id, name: s.name };
    if (m.step !== "stuck") throw new Error("Only a move that stuck can be taken back.");
    if (m.dir === "to") {
      if (m.at !== "adopt" && m.at !== "confirm" && m.at !== "live") throw new Error(`Nothing of it reached ${s.name}. Press Keep it here instead.`);
      await this.o.move.reclaim({ moveId: m.id, bundle: this.bundleOf(m.id), projects: m.projects ?? {}, from });
      return this.forced(m, m.at === "live" ? `Taken back without ${s.name}: it may have woken there, so it may run on both until ${s.name} answers again.` : `Taken back without ${s.name}: its copy there never woke, and it is held there for good once ${s.name} answers.`);
    }
    let answers = false;
    try {
      await this.rpcVia(s.id, "server.facts", {}, 10_000);
      answers = true;
    } catch {
      // can't be reached: what this is for
    }
    if (answers) throw new Error(`${s.name} answers again. Press Try again to finish the move.`);
    const bundle = this.bundleOf(m.id);
    if (!bundle) throw new Error("There is nothing here to take back yet.");
    await this.o.move.reclaim({ moveId: m.id, bundle, projects: m.projects ?? {}, from });
    return this.forced(m, `Taken back without ${s.name}: while it still runs there, they run on both until it answers again.`);
  }

  /** A move taken back: marked forced, and its server owes a disown, saved before anything else is asked of it. */
  private forced(m: MoveState, why: string) {
    m.step = "forced";
    m.error = why;
    if (!this.saved.disown.some((d) => d.moveId === m.id)) this.saved.disown.push({ moveId: m.id, serverId: m.serverId });
    this.put(m);
    void this.owed(m.serverId);
    return structuredClone(m);
  }

  /** Whether a server still owes a disown: until it has heard it, nothing else is asked of it or passed on to it. */
  private owes(serverId: string) {
    return this.saved.disown.some((d) => d.serverId === serverId);
  }

  /** What a server is owed once it answers: the bots of a move taken back without it are frozen there (move.disown). */
  private async owed(serverId: string) {
    for (const d of this.saved.disown.filter((x) => x.serverId === serverId)) {
      try {
        await this.rpcVia(serverId, "move.disown", { moveId: d.moveId, to: { id: "mac", name: this.macName() } });
        this.saved.disown = this.saved.disown.filter((x) => x.moveId !== d.moveId);
        this.save();
        this.log(`${this.find(serverId)?.name ?? serverId}: froze the bots of move ${d.moveId}, taken back to this Mac.`);
      } catch {
        // asked again the next time it answers
      }
    }
  }
}
