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

  A server's bots may also think with the person's API endpoints and OpenCode Go, each only once it is switched on for it. The switches
  are the ones of the computer for sessions on the same machine where there is one (computers.ts), else the server's own (BotServer.mayUse),
  and what they give goes through the tunnel whole (server.setModels): as it comes up, and as a key, an endpoint or a switch changes.

  Bots also go to a server by themselves (always-on.ts): by the same moves, asked for with bySelf, which wakes nothing and is held to what
  that file lets go. What the person settles by hand is told to it (byHand), since that always wins.
*/
import { execFile, execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { request, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Endpoint, EngineEvent } from "../../contracts/src/index.ts";
import type { BotBackups } from "./bot-backups.ts";
import { BOT_LIMITS, BOT_NAME_MAX, BOT_SHAPES, BOT_TINTS, type BotFace } from "../../contracts/src/bots.ts";
import { isEndpoint, LINER_CLI_PROVIDER, splitModel, tripsSwitch } from "../../contracts/src/index.ts";
import type { SshHost } from "../../contracts/src/computers.ts";
import { GO_KEY } from "../../contracts/src/computers.ts";
import { older } from "./computers.ts";
import { LINER_CLI_LABEL, ofCliModel } from "./providers/liner-cli-own.ts";
import { SERVER_SOCKET, SERVER_STEPS, type BotBackup, type BotLives, type BotServer, type BotTwice, type MoveBundle, type MoveParts, type MovePlan, type MoveProject, type MoveState, type MoveStep, type MoveTakes, type MoveTook, type MoveCarry, type ServerBot, type ServerFacts, type ServerLink, type ServerMayUse, type ServerModels, type ServerProblem, type ServerProblemKind, type ServerRun, type ServerStepKey } from "../../contracts/src/servers.ts";
import { writeAtomic } from "./atomic.ts";
import { checkWhen } from "./bot-wakes.ts";
import { toolsOf } from "./computers.ts";
import { cleanName } from "./mcp-apps.ts";
import { handOver, settleAlong, usesOf, type AlongSide } from "./move-along.ts";
import { onThisComputer } from "./offline.ts";
import { BUNDLED, enginePath } from "./paths.ts";
import { WORDS_COPY } from "./say.ts";
import { ALONE, fetchNodeScript, lastLine, okTarget, type OwnWay, ownProblem, platformOf, problemOf, routeProblem, RUN_KEPT_MS, saidOf, shq, sshArgs, sshHosts, type SshRoute } from "./ssh-env.ts";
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
/** How long a move waits for a server to be able to run the models its bots think with (OpenCode is fetched there once a key is switched on) before it gives up. */
const FETCH_MS = 10 * 60_000;
/** How long a new bot waits for its key to have reached its server. */
const GIVE_MS = 15_000;
/** How often a move that lost an answer goes on by itself before it waits for the person: a line that drops at each try would send its whole bundle for ever. */
const CARRY_ON = 5;
/** Moves that ended are kept this long, for the app to read how they went. */
const MOVES_KEPT_MS = 7 * 24 * 3_600_000;

/* ---------------------------------------------------------------- the halves of a move */

/**
  One engine's half of moves (A's BotMove on this Mac; the server's through the tunnel): the same calls as the move.* RPCs.
  Each is idempotent by moveId, so a step whose answer was lost is simply asked again.
*/
export type MoveSide = AlongSide & {
  plan(p: { botId: string; parts?: true; server?: true }): MovePlan | Promise<MovePlan>;
  prepare(p: { projects: MoveProject[] }): { map: Record<string, string>; problems: Record<string, string> } | Promise<{ map: Record<string, string>; problems: Record<string, string> }>;
  /** `server` and `uses`: see BotMove.out. An older engine heeds neither. */
  out(p: { moveId: string; botIds: string[]; to: { id: string; name: string }; server?: true; uses?: string }): MoveBundle | Promise<MoveBundle>;
  adopt(p: { moveId: string; bundle: MoveBundle; projects: Record<string, string>; from: { id: string; name: string } }): { adopted: string[] } | Promise<{ adopted: string[] }>;
  /** `took`: what the target has now of what goes beside the bundle, for the source to let go of; `hold`: only once the bots are awake there (LocalMove.handed). */
  gone(p: { moveId: string; took?: MoveTook; hold?: true }): unknown;
  /** `name`: what this Mac calls the computer they wake on, for the line in their chats. */
  live(p: { moveId: string; name?: string }): unknown;
  holds(p: { moveId: string }): { holds: boolean; state?: BotLives["state"] } | Promise<{ holds: boolean; state?: BotLives["state"] }>;
  keep(p: { moveId: string }): unknown;
  disown(p: { moveId: string; to: { id: string; name: string }; bots?: { id: string; epoch: number }[]; telegram?: string[] }): unknown;
  letGo(p: { moveId: string }): unknown;
};
/** This Mac's own half, with Take it back anyway (BotMove.reclaim): the bots live here again with an ownership number above both copies. */
export type LocalMove = MoveSide & {
  reclaim(p: { moveId: string; bundle?: MoveBundle; projects: Record<string, string>; from: { id: string; name: string }; only?: string[] }): Promise<{ reclaimed: string[] }>;
  freeze(p: { botId: string; epoch: number; to: { id: string; name: string } }): { frozen: boolean };
  own(p: { bots: { id: string; above: number }[] }): unknown;
  remove(p: { ids: string[] }): unknown;
  /** Each bot's models: the one it thinks with, and the others it may go on with (its backup, the ones its work is given). */
  uses?(p: { ids: string[] }): { id: string; agent: string; also: string[] }[];
  /** The bots of a move are awake on the server: what went along beside the bundle goes from here (BotMove.handed). Asked again it does nothing. */
  handed?(p: { moveId: string }): unknown;
  /** Bots that wake here or are deleted now, by a press that isn't done. */
  settling?: Set<string>;
  /** All bots are paused on this Mac. */
  paused?(): boolean;
  /** Those of these bots whose Telegram this Mac has: for a server that owes a disown. */
  telegramHere?(p: { ids: string[] }): string[];
};
/** A server taken to take all that can go along beside a bundle (move-along.ts), where it isn't asked: for a look, never for a move. */
const TAKES_ALL: AlongSide = { takes: (a) => ({ telegram: (a.telegram ?? []).map((t) => t.bot), ...(a.apps ? { apps: "new" as const } : {}) }) };
/** What this Mac has to let a server's bots use, and the switches of the computers sessions run on (computers.ts), as main.ts hands them over. */
export type MayUse = {
  /** The switches of the computer for sessions on the machine at this SSH target, which are the server's too. */
  of(target: string): ({ id: string } & ServerMayUse) | undefined;
  /** That computer's switches changed, as its page changes them. */
  set(computerId: string, p: Partial<ServerMayUse>): unknown;
  /** What switches give: the endpoints Settings has, only their keys, and Go's where there is one. */
  gives(may: ServerMayUse): ServerModels;
  endpoints(): Pick<Endpoint, "id" | "label" | "url">[];
  /** Whether there is a Go key to give. */
  go(): boolean;
};
/**
  Whether what a model runs on failed on a server, as it says of it; for one that isn't on there yet, whether OpenCode did, by what the
  server says of the others it runs there: a key given then would be given for nothing. Go alone may also fail for its list, which says nothing of the endpoints.
*/
export const failedThere = (facts: ServerFacts | undefined, id: string, on: boolean) => facts?.models?.find((t) => t.why === "failed" && (on || id === LINER_CLI_PROVIDER ? t.id === id : t.kind === "endpoint" || !/^This OpenCode lists none/.test(t.detail ?? "")));
const cantRun = (label: string, name: string, detail: string | undefined) => `${label} can't run on ${name}${detail ? `: ${detail.replace(/\.$/, "")}.` : "."}`;
const NO_GO = "There's no OpenCode Go key to give it. Paste your Go key in Settings › Agent tools, or let Liner Code read the one OpenCode signed in with.";
/** What of this Mac's a model runs on: an API endpoint, by its id, or OpenCode Go (GO_KEY); undefined for a tool's own sign-in. */
export function needOf(agent: string): string | undefined {
  const { provider, model } = splitModel(agent.replace(/^@/, ""));
  if (provider === LINER_CLI_PROVIDER) return ofCliModel(model)?.endpoint;
  return isEndpoint(provider) ? provider.slice(provider.indexOf(".") + 1) : provider === "opencode" && model.startsWith(`${GO_KEY}/`) ? GO_KEY : undefined;
}
/** All of it: with one of Liner Code Cli's models that is itself too, which has to be there (LINER_CLI_PROVIDER). */
const needsOf = (agent: string): string[] => ((need) => [...(need ? [need] : []), ...(splitModel(agent.replace(/^@/, "")).provider === LINER_CLI_PROVIDER ? [LINER_CLI_PROVIDER] : [])])(needOf(agent));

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
  /** The name of another bot here (not `botId`) called `name`, in any case: two of one name can't live on one computer (bot-move.ts adopt). */
  ownNamed?: (name: string, botId: string) => string | undefined;
  /** The server a bot of this Mac's moved to and lives on now; undefined for any other. */
  livesAt?: (botId: string) => string | undefined;
  /** The ownership number of a bot's record here, frozen or not. */
  epochOf?: (botId: string) => number | undefined;
  /** The person's API endpoints and Go for the bots there; unset: none goes to any server. */
  may?: MayUse;
  /** This Mac's records of bots that went to a server, or are on their way there or back. */
  heldFor?: (serverId: string) => { id: string; name: string }[];
  log?: (line: string) => void;
  now?: () => number;
  /** The first wait before a tunnel is tried again, and the most (doubling between). */
  retryMs?: { first: number; max: number };
  /** The time zone a server engine runs in (TZ in its service): this Mac's unless a test says. */
  zone?: string;
  /** This computer's system, unless a test says. */
  platform?: NodeJS.Platform;
  /** The package a server is given: the packed one, or one packed from the repo when running from source. */
  package?: () => Promise<ServerPackage | undefined>;
  /** What this Mac is called in a moved bot's home line on a server ("this Mac"). */
  macName?: string;
  /** Where Node is fetched from, and the SHA-256 to check, for a test's own server; nodejs.org and ssh-env's NODE_SHA256 otherwise. */
  nodeDist?: { url: string; sha256: Record<string, string> };
  /** Waits, for a test: a call's answer, a server engine coming up, the wait for running turns and its polling, the tunnel's ping; and how often a move is carried on by itself. */
  waits?: { rpcMs?: number; upMs?: number; idleMs?: number; pollMs?: number; pingMs?: number; carryOn?: number; fetchMs?: number };
  /** Servers reached another way than through the person's SSH config, and `wake`, which the person's own presses use: up and connected, or it fails with why. */
  route?: SshRoute & { wake(target: string): Promise<void> };
  /** Servers reached with a key and a config of Liner Code's own (vps/). */
  own?: OwnWay;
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
    ...ALONE,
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
export function serverStartScript(o: { zone: string; ownNode: boolean; /** This app has going on on a server switched on (tripsSwitch), so the server gets it too. */ trips?: boolean }) {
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
    ...(o.trips ? ['Environment="LINER_TRIPS=1"'] : []),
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
    `    LINER_SERVER=1 ${o.trips ? "LINER_TRIPS=1 " : ""}LINER_HOME="$L" TZ="$Z" PATH="$P" nohup setsid "$N" "$M" >> "$L/engine.log" 2>&1 < /dev/null &`,
    '    echo $! > "$L/run/engine.pid"',
    "  else",
    `    LINER_SERVER=1 ${o.trips ? "LINER_TRIPS=1 " : ""}LINER_HOME="$L" TZ="$Z" PATH="$P" "$N" -e ${shq(DETACH)} "$N" "$M" "$L/engine.log" "$L/run/engine.pid" < /dev/null || { echo "LINER fail=service"; exit 3; }`,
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
  The page a phone gets from the door there (ui/src/phone, ui/vite.phone.config.ts), at the same place in the package as in the repo
  (phone/page.ts). `npm run build` made it, and it is copied. From source where nobody has, it is made right in the package, so the repo
  isn't written to and two of them at once don't meet. Where it can't be made the package goes without: bots move there all the same, and
  only a phone finds no page. What is released is refused without it (scripts/server-pack.ts).
*/
function stagePhonePage(dest: string, root: string) {
  const made = join(root, "ui", "dist-phone");
  const to = join(dest, "ui", "dist-phone");
  if (existsSync(join(made, "phone.html"))) return cpSync(made, to, { recursive: true, filter: (src) => !src.endsWith(".DS_Store") });
  try {
    execFileSync(process.execPath, [join(root, "node_modules", "vite", "bin", "vite.js"), "build", "-c", "vite.phone.config.ts", "--logLevel", "error"], { cwd: join(root, "ui"), env: { ...process.env, NODE_ENV: "production", LINER_PHONE_OUT: to }, stdio: ["ignore", "ignore", "pipe"], timeout: 120_000 });
  } catch (e) {
    rmSync(join(dest, "ui"), { recursive: true, force: true });
    console.error(`The phone's page couldn't be made, so the server goes without it: ${(e as Error).message.slice(0, 600)}`);
  }
}

/**
  The package as a folder: package.json, the licences, contracts/src and engine/src as they are, and of ui/ only the phone's page (no tests,
  nothing of desktop/). The engine runs its .ts files there directly, outside node_modules, and finds ../../package.json for its version
  as it does from the repo (paths.ts, version.ts).
*/
export function stageServer(dest: string, root = REPO) {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  writeFileSync(join(dest, "package.json"), `${JSON.stringify(serverManifest(root), null, 2)}\n`);
  // The licences of what others wrote go where a copy of it goes: the phone's page there has some of it too.
  for (const f of ["LICENSE", "THIRD_PARTY_NOTICES.md"]) writeFileSync(join(dest, f), readFileSync(join(root, f)));
  const keep = (src: string) => !/(^|\/)(\.DS_Store|node_modules|[^/]*\.test\.ts)$/.test(src);
  cpSync(join(root, "contracts", "src"), join(dest, "contracts", "src"), { recursive: true, filter: keep });
  cpSync(join(root, "engine", "src"), join(dest, "engine", "src"), { recursive: true, filter: keep });
  // The Indonesian words, for what a bot there says to its owner's phone (say.ts).
  if (existsSync(join(root, "ui", "lang", "id"))) cpSync(join(root, "ui", "lang", "id"), join(dest, "engine", "src", WORDS_COPY), { recursive: true, filter: keep });
  stagePhonePage(dest, root);
  return dest;
}

/**
  A folder as a .tgz with it as the one top folder (unpacked with --strip-components=1), without macOS's ._ files. It is part of every
  release, so it doesn't say whose account made it, which tar writes beside each file. Linux's tar has other words for that than a Mac's and Windows'.
*/
export function tarFolder(dir: string, file: string): Promise<void> {
  const parent = join(dir, "..");
  const name = dir.slice(parent.length + 1);
  const nobody = process.platform === "linux" ? ["--owner=0", "--group=0", "--numeric-owner"] : ["--uid", "0", "--gid", "0", "--uname", "", "--gname", "", "--no-xattrs"];
  return new Promise((resolve, reject) => execFile("tar", [...nobody, "-czf", file, "-C", parent, name], { env: { ...process.env, COPYFILE_DISABLE: "1" } }, (e) => (e ? reject(e) : resolve())));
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
export function cleanFacts(raw: unknown, /** The API endpoints it may use, by id: it speaks of no other. */ endpoints: string[] = []): ServerFacts | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const f = raw as Record<string, unknown>;
  const str = (v: unknown, n = 120) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, n) : "");
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
  const tools = (Array.isArray(f.tools) ? f.tools : [])
    .filter((t): t is Record<string, unknown> => Boolean(t) && typeof t === "object" && (t.id === "claude" || t.id === "codex"))
    .slice(0, 4)
    .map((t) => ({ id: t.id as "claude" | "codex", label: str(t.label, 40) || String(t.id), installed: t.installed === true, ...(typeof t.signedIn === "boolean" ? { signedIn: t.signedIn } : {}), ...(typeof t.version === "string" ? { version: str(t.version, 40) } : {}), ...(t.key === true ? { key: true as const } : {}) }));
  const models = toolsOf(f.models, endpoints)?.filter((t) => t.kind !== "signin");
  return { host: str(f.host), os: str(f.os), arch: str(f.arch, 40), uptime: num(f.uptime), memTotal: num(f.memTotal), memFree: num(f.memFree), version: str(f.version, 40), zone: str(f.zone, 60), tools, bots: num(f.bots), busy: num(f.busy), ...(typeof f.running === "number" && Number.isFinite(f.running) && f.running >= 0 ? { running: f.running } : {}), ...(f.kit === true ? { kit: true as const } : {}), ...(typeof f.room === "number" && Number.isFinite(f.room) && f.room >= 0 ? { room: Math.min(1000, Math.floor(f.room)) } : {}), ...(f.takesKeys === true ? { takesKeys: true as const } : {}), ...(models ? { models } : {}), ...(f.trips === true ? { trips: true as const } : {}), ...(f.restarting === true ? { restarting: true } : {}), ...(typeof f.nextWake === "number" && Number.isFinite(f.nextWake) && f.nextWake > 0 ? { nextWake: f.nextWake } : {}) };
}

/** What a server says stays there with a move, for the pop-up: names, and few of them. */
function cleanStays(raw: unknown): MovePlan["stays"] {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: NonNullable<MovePlan["stays"]> = {};
  for (const k of ["telegram", "apps", "connections", "used"] as const) {
    const names = (Array.isArray(r[k]) ? r[k] : []).filter((x): x is string => typeof x === "string" && Boolean(x));
    if (names.length) out[k] = names.slice(0, 50).map((x) => cleanName(x, "one").slice(0, 80));
  }
  return Object.keys(out).length ? out : undefined;
}

/** The highest ownership number a server may say: this Mac can still go above it. */
const MOST_EPOCH = Number.MAX_SAFE_INTEGER - 1000;
/** The bots a server says live there, as this Mac keeps and shows them: known fields alone, each of its kind, one of each id. */
export function cleanBots(raw: unknown): ServerBot[] {
  const id = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(v);
  const seen = new Set<string>();
  return (Array.isArray(raw) ? (raw.slice(0, 500) as unknown[]) : []).flatMap((v): ServerBot[] => {
    const b = v as Record<string, unknown> | null;
    if (!b || typeof b !== "object" || !id(b.id) || seen.has(b.id)) return [];
    seen.add(b.id);
    const f = (b.face ?? {}) as Partial<BotFace>;
    const known = (BOT_SHAPES as readonly unknown[]).includes(f.shape) && (BOT_TINTS as readonly unknown[]).includes(f.tint);
    return [
      {
        id: b.id,
        name: cleanName(b.name, "A bot").slice(0, BOT_NAME_MAX),
        face: known ? { shape: f.shape!, tint: f.tint! } : { shape: BOT_SHAPES[0], tint: BOT_TINTS[0] },
        now: (["idle", "working", "needs", "waking", "paused"] as const).find((n) => n === b.now) ?? "idle",
        groupIds: (Array.isArray(b.groupIds) ? b.groupIds : []).filter(id).slice(0, 50),
        ...(typeof b.epoch === "number" && b.epoch >= 0 ? { epoch: Math.min(Math.floor(b.epoch), MOST_EPOCH) } : {}),
        ...(id(b.threadId) ? { threadId: b.threadId } : {}),
        ...(typeof b.at === "number" && Number.isFinite(b.at) && b.at > 0 ? { at: b.at } : {}),
        ...(b.unread === true ? { unread: true as const } : {}),
      },
    ];
  });
}

/**
  Each bot whole as a server says it (MovePlan.parts), its fields taken one by one for the review of Import bots, or nothing when
  any of it isn't what it should be or doesn't belong to the plan: the review then shows what the plan alone says.
*/
export function cleanParts(raw: unknown, botIds: readonly string[]): MoveParts[] | undefined {
  try {
    if (!Array.isArray(raw) || raw.length !== botIds.length) return undefined;
    const str = (v: unknown, n: number) => {
      if (typeof v !== "string" || v.length > n) throw new Error("not words of that length");
      return v;
    };
    const list = (v: unknown, n: number) => {
      if (!Array.isArray(v) || v.length > n) throw new Error("not a list of that length");
      return v as Record<string, unknown>[];
    };
    const out = raw.map((r: Record<string, unknown>): MoveParts => {
      if (!Object.hasOwn(BOT_LIMITS, String(r.limit))) throw new Error("not a limit");
      return {
        id: str(r.id, 80),
        agent: str(r.agent, 300),
        job: str(r.job, 100_000),
        limit: r.limit as MoveParts["limit"],
        ...(r.talk === "detailed" ? { talk: "detailed" as const } : {}),
        ...(r.quick !== undefined ? { quick: list(r.quick, 20).map((q) => str(q, 400)) } : {}),
        skills: list(r.skills, 200).map((s) => ({ name: str(s.name, 400), when: str(s.when, 1000), text: str(s.text, 100_000) })),
        memory: list(r.memory, 1000).map((m) => str(m, 10_000)),
        // A time that passed is a missed one, not a wrong one, as adopt reads it.
        routines: list(r.routines, 500).map((x) => ({ title: str(x.title, 1000), what: str(x.what, 100_000), when: checkWhen(x.when, 0), on: x.on === true })),
        files: list(r.files, 500).map((f) => ({ name: str(f.name, 400), size: Number(f.size) || 0 })),
      };
    });
    return new Set(out.map((x) => x.id)).size === botIds.length && out.every((x) => botIds.includes(x.id)) ? out : undefined;
  } catch {
    return undefined;
  }
}

/** Whether a bundle holds exactly the bots a move named. */
const sameBots = (bundle: MoveBundle | undefined, botIds: string[]) => {
  const ids = Array.isArray(bundle?.bots) ? bundle.bots.map((b) => b?.id) : [];
  return ids.length === botIds.length && new Set(ids).size === ids.length && ids.every((id) => typeof id === "string" && botIds.includes(id));
};

/** No answer came: the tunnel is down, the call timed out or the connection dropped. A refusal from the server is a plain Error. */
export class Lost extends Error {}

/** One call to a server engine's /rpc over the tunnel's socket here, with the server's token. `ms`: how long nothing of it may move, either way, before it counts as lost. */
export function callSocket(socketPath: string, token: string, method: string, params: unknown, ms: number, name = "The server"): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify({ method, params: params ?? {} }));
    let settled = false;
    // Counted from the last piece of the call that left or of the answer that came: a session's files take minutes on a slow line, and
    // only silence says that nobody is there.
    let moved = performance.now();
    const done = (f: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      f();
    };
    const req = request({ socketPath, path: "/rpc", method: "POST", headers: { host: "127.0.0.1", "x-liner-token": token, "x-liner-engine": "1", "content-type": "application/json", "content-length": body.length } }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        moved = performance.now();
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
    let timer = setTimeout(function look() {
      const left = ms - (performance.now() - moved);
      if (left > 1) return void (timer = setTimeout(look, left));
      done(() => (req.destroy(), reject(new Lost(`${name} didn't answer in time.`))));
    }, ms);
    req.on("error", () => done(() => reject(new Lost(`${name} can't be reached right now.`))));
    // A large one in pieces, each told of as it has left: all at once, there would be nothing to see of it on its way.
    const send = (at: number) => {
      if (settled) return;
      if (body.length - at <= PIECE) return void req.end(at ? body.subarray(at) : body);
      req.write(body.subarray(at, at + PIECE), (e) => (e ? undefined : ((moved = performance.now()), send(at + PIECE))));
    };
    send(0);
  });
}
/** How much of a call goes at a time. */
const PIECE = 256 * 1024;

/* ---------------------------------------------------------------- the proxy */

/** Headers that are one connection's, never passed on (RFC 9110 7.6.1), and what a page's own request carries that the server must not see: `x-liner-engine` says that this engine calls and no page (callSocket), which is what lets it be given what goes along with a move. */
const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade", "host", "origin", "cookie", "referer", "x-liner-token", "x-liner-engine"]);
const passOn = (h: IncomingHttpHeaders, drop: Set<string>) => {
  const named = new Set(String(h.connection ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean));
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(h)) if (v !== undefined && !drop.has(k) && !named.has(k)) out[k] = v;
  return out;
};
/**
  What of a server's answer reaches the page, which is on the Mac's engine's own origin: what it is and whether to keep it, and nothing
  else. By a list of what may pass: a header kept out by name leaves the next one open (Clear-Site-Data emptied the app's own storage).
  The two added say it is data and never a page of this origin, whatever the server calls it.
*/
const BACK = ["content-type", "cache-control"] as const;
const backHeaders = (h: IncomingHttpHeaders): Record<string, string> => ({ ...Object.fromEntries(BACK.flatMap((k) => (typeof h[k] === "string" ? [[k, h[k] as string]] : []))), "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'" });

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
  /** What its bots may use, as this connection last gave it (a hash), and the giving under way (Servers.give). */
  gave?: string;
  giving?: Promise<void>;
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
    const lost = this.s.lost(this.target);
    if (lost) {
      this.error = lost;
      this.s.changed();
      return this.again();
    }
    const began = this.s.now();
    const route = this.s.route(this.target);
    if (route) {
      try {
        this.s.ownFolder();
        rmSync(this.local, { force: true });
      } catch (e) {
        this.error = words(e);
        return this.again();
      }
      return void route.carry(this.target, { way: "to", here: this.local, far: this.far }).then(
        (child) => (this.stopped || round !== this.round ? void child.kill("SIGTERM") : this.tend(child, round, began)),
        (e: unknown) => {
          if (this.stopped || round !== this.round) return;
          this.error = words(e);
          this.s.changed();
          this.again();
        },
      );
    }
    let child: ChildProcess;
    try {
      this.s.ownFolder();
      // ssh won't bind over a file that's there (StreamLocalBindUnlink is said too, for an ssh that reads it): one left from a tunnel that dropped goes.
      rmSync(this.local, { force: true });
      // ControlPath=none: through a ControlMaster in the person's SSH config the forward would be the shared master's, which
      // stopping this ssh doesn't take down.
      child = spawn(this.s.sshBin, sshArgs(this.target, [], [...this.s.before(this.target), "-N", "-L", `${this.local}:${this.far}`, "-o", "ExitOnForwardFailure=yes", "-o", "StreamLocalBindUnlink=yes", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3", "-o", "ControlPath=none"]), { env: this.s.env, stdio: ["ignore", "ignore", "pipe"] });
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      this.s.changed();
      return this.again();
    }
    this.tend(child, round, began);
  }

  private tend(child: ChildProcess, round: number, began: number) {
    let err = "";
    this.child = child;
    this.startedAt = began;
    this.answered = false;
    this.gave = undefined;
    this.error = undefined;
    this.s.changed();
    child.stderr?.on("data", (b: Buffer) => void (err.length < 16_384 && (err += b.toString("utf8"))));
    child.on("error", (e: NodeJS.ErrnoException) => void (e.code === "ENOENT" && (err = "missing")));
    child.on("close", () => {
      if (this.child !== child) return;
      this.child = undefined;
      this.answered = false;
      clearInterval(this.ping);
      this.error = err === "missing" ? "There's no ssh on this Mac's PATH." : /forwarding failed|Could not request local forwarding|bind/i.test(err) ? `The tunnel's end on this Mac couldn't be made: ${lastLine(err)}` : this.s.why(this.target, { code: 255, stderr: err }).message;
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
    const route = this.s.route(this.target);
    if (route) return route.down(this.target);
    const wait = this.delay;
    this.delay = Math.min(this.delay * 2, this.s.retry.max);
    this.timer = setTimeout(() => this.start(), wait);
    this.timer.unref?.();
  }

  /** Its connection let go of and made again at once (Servers.hurry). */
  restart() {
    if (this.stopped) return;
    this.round++;
    clearTimeout(this.timer);
    clearInterval(this.ping);
    this.delay = this.s.retry.first;
    const c = this.child;
    this.child = undefined;
    this.answered = false;
    c?.kill("SIGTERM");
    this.start();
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

/** A move's plan, with the keys to switch on there, what must run there first, and what goes along beside the bundle. */
type Planned = { plan: MovePlan; on: string[]; needs: string[]; along?: MoveTakes; /** move-along.ts usesOf, of the plan as its engine gave it. */ uses?: string };
type Exec = { code: number; stdout: string; stderr: string; missing?: boolean; timedOut?: boolean; /** ssh wasn't started: why, in words. */ why?: string };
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
  /** The pop-up said that bots go to live there by themselves (BotServer.told): kept once the server is in the list. */
  told?: true;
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
  readonly waits: { rpcMs: number; upMs: number; idleMs: number; pollMs: number; pingMs: number; carryOn: number; fetchMs: number };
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
  /** How often each stuck move was carried on by itself (carryOn). */
  private carried = new Map<string, number>();
  /** The last move started to each computer ("mac" or a server's id): the next one there waits for it. */
  private lines = new Map<string, Promise<void>>();
  private lastLinks = "";
  private quitting = false;

  constructor(o: ServersOptions) {
    this.o = o;
    this.env = o.env;
    this.now = o.now ?? Date.now;
    this.retry = o.retryMs ?? { first: 2000, max: 60_000 };
    const w = o.waits ?? {};
    this.waits = { rpcMs: w.rpcMs ?? RPC_MS, upMs: w.upMs ?? UP_MS, idleMs: w.idleMs ?? IDLE_WAIT_MS, pollMs: w.pollMs ?? 3000, pingMs: w.pingMs ?? PING_MS, carryOn: w.carryOn ?? CARRY_ON, fetchMs: w.fetchMs ?? FETCH_MS };
    this.dir = join(o.home, "servers");
    this.file = join(o.home, "servers.json");
    this.saved = this.read();
  }

  /** The other way to a server, where it has one. */
  route(target: string) {
    return this.o.route?.owns(target) ? this.o.route : undefined;
  }
  why(target: string, r: { code: number; stderr: string; missing?: boolean; timedOut?: boolean; why?: string }) {
    const route = this.route(target);
    return route ? routeProblem(route.nameOf(target), r) : r.why || this.o.own?.args(target) ? ownProblem(target, r) : problemOf(target, r);
  }
  lost(target: string) {
    return this.o.own?.lost?.(target);
  }
  /** What ssh gets in front for a server with a config of Liner Code's own. */
  before(target: string): string[] {
    return this.o.own?.args(target) ?? [];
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

  /** Whether a server is in the list. */
  has(id: string) {
    return Boolean(this.find(id));
  }
  /** The server in the list a bot of this Mac's lives on; one that went to a server no longer there is nobody's. */
  private at(botId: string): string | undefined {
    const on = this.o.livesAt?.(botId);
    return on !== undefined && this.find(on) ? on : undefined;
  }

  linkStates(): Record<string, ServerLink> {
    const out: Record<string, ServerLink> = {};
    for (const s of this.saved.servers) {
      const l = this.links.get(s.id);
      const rests = !l?.alive ? this.route(s.target)?.resting(s.target) : undefined;
      if (rests) out[s.id] = { state: "offline", error: rests, resting: true };
      else if (!l || l.stopped) out[s.id] = { state: "offline", error: "Not connected." };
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
    this.sweepBundles();
    for (const s of this.saved.servers) {
      // One reached another way gets its line as it is used (link).
      if (this.route(s.target)) continue;
      try {
        this.keepLink(s);
      } catch (e) {
        this.log(`${s.name}: ${words(e)}`);
      }
    }
    this.changed(true);
    this.settleMay();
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

  /** The line to a server reached another way, opened now that it is used; unlink lets it go once nothing uses it. */
  link(id: string) {
    const s = this.get(id);
    const l = this.links.get(id);
    if (l && !l.stopped && !l.alive && l.error !== undefined) l.start();
    else this.keepLink(s);
  }
  /**
    Waits until the line to such a server carries calls, `ms` at most and while `go` says so. An engine just started listens a while after its
    line is up, or its socket isn't there yet as the line is made: asked again until it answers, as the line's own next call is a minute off
    and nothing else tries one like this again.
  */
  async untilUp(id: string, ms: number, go: () => boolean): Promise<boolean> {
    const end = Date.now() + ms;
    while (!this.connected(id) && Date.now() < end && go() && !this.quitting) {
      const l = this.links.get(id);
      if (!l || l.stopped) return false;
      const silent = l.error !== undefined;
      await new Promise((r) => setTimeout(r, silent ? 500 : 100));
      if (!silent || l.stopped || !go()) continue;
      if (l.alive) await this.pingLink(l);
      else {
        l.error = undefined;
        l.start();
      }
    }
    return this.connected(id);
  }
  unlink(id: string) {
    this.dropLink(id);
    this.changed();
  }
  /** Asked now, rather than at the line's next look: what it is doing, and what it does next. */
  async ask(id: string): Promise<ServerFacts | undefined> {
    const r = await this.facts({ id }).catch(() => undefined);
    return r && !r.stale ? r.facts : undefined;
  }
  /** The person knows that their bots go to live on a server by themselves (BotServer.told): they said so, or were told as they added it. */
  tell(id: string) {
    const s = this.get(id);
    if (s.told) return;
    s.told = this.now();
    this.save();
    this.changed(true);
  }
  /** Whether a call to a server goes to it now: its tunnel carries calls, and it owes nothing it has to hear first (owed). */
  takes(id: string) {
    return this.connected(id) && !this.owes(id);
  }
  /** What the person settled by hand, for always-on.ts: these bots are to live on this Mac, or on a server. Set once both are made. */
  byHand?: (botIds: string[], want: "here" | "there") => void;
  /** The move of a bot's that isn't over, whatever it waits for. */
  moveOfBot(botId: string): MoveState | undefined {
    return structuredClone(this.underWay([botId]));
  }
  /** Whether any move goes now, with whichever server: one that waits for the person left out. */
  anyMoving() {
    return this.saved.moves.some((m) => LIVE_STEPS.includes(m.step) && m.step !== "stuck");
  }
  /** Whether a move with a server is under way, one that waits for the person left out. */
  moving(id: string) {
    return this.saved.moves.some((m) => m.serverId === id && LIVE_STEPS.includes(m.step) && m.step !== "stuck");
  }
  /** Whether a stuck move with a server, its bots awake nowhere, is settled by itself once that answers (settles): it is worth waking for that (instabox/boxes.ts seeThrough). */
  halfway(id: string) {
    return this.saved.moves.some((m) => m.serverId === id && this.settles(m) !== undefined);
  }
  /** Whether a move with a server isn't over, whatever it waits for. */
  halfMoved(id: string) {
    return this.saved.moves.some((m) => m.serverId === id && LIVE_STEPS.includes(m.step));
  }
  /** The engine there started again where the computer started afresh without it: a pid file of before may name anything by now. */
  async revive(id: string): Promise<boolean> {
    const s = this.get(id);
    const probe = await this.exec(undefined, ["sh", "-s"], { input: SERVER_PROBE, ms: 30_000, target: s.target });
    const p = saidOf(probe.stdout);
    if (probe.code !== 0 || !p.done) return false;
    const zone = this.o.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    const forget = 'P0="$HOME/.liner-server/run/engine.pid"; if [ -f "$P0" ] && ! ps -p "$(cat "$P0")" -o args= 2>/dev/null | grep -q "engine/src/main.ts"; then rm -f "$P0"; fi';
    const r = await this.exec(undefined, ["sh", "-s"], { input: `${forget}\n${serverStartScript({ zone: okZone(zone) ? zone : "UTC", ownNode: newEnough(p.ownnode), trips: tripsSwitch(this.env) })}`, ms: 2 * 60_000, target: s.target });
    const said = saidOf(r.stdout);
    if (r.code !== 0 || !said.kind) this.log(`${s.name}: Liner Code didn't start there again (${r.why ?? folderWhy(s.name, said.fail) ?? (lastLine(r.stderr) || `exit ${r.code}`)}).`);
    return r.code === 0 && Boolean(said.kind);
  }
  /** Called otherwise from now on: a name it was given where it was made. */
  rename(id: string, name: string) {
    const s = this.find(id);
    const n = cleanName(name, "");
    if (!s || !n || s.name === n) return;
    s.name = n;
    this.save();
    this.changed(true);
  }
  /** The computer itself was deleted, or is nobody's any more: nothing there is left to tell, so its entry goes whatever it owed. The caller has made sure that no bot lives there. */
  gone(id: string) {
    const s = this.find(id);
    if (s) void this.letServerGo(s);
  }
  /** The person's own press on a server that may be asleep: up and connected before anything is asked of it. */
  private async wake(id: string) {
    const s = this.find(id);
    if (s) await this.route(s.target)?.wake(s.target);
  }

  private dropLink(id: string) {
    const l = this.links.get(id);
    l?.stop();
    this.links.delete(id);
  }

  /** The far check before a tunnel: undefined when it is ready, else why not, in the person's words. */
  async checkFar(target: string, name: string): Promise<string | undefined> {
    const r = await this.exec(undefined, ["sh", "-s"], { input: farCheckScript(), ms: 30_000, target });
    if (r.missing || r.code === 255 || r.code < 0) return this.why(target, r).message;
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
      const s = this.find(l.id);
      const facts = this.factsFrom(s, await this.viaLink(l, "server.facts", {}, Math.min(this.waits.rpcMs, 15_000)));
      if (s && facts && typeof facts === "object") {
        s.facts = facts;
        s.factsAt = this.now();
        if (typeof facts.version === "string") s.version = facts.version;
        this.save();
        this.changed(true);
        await this.give(s.id);
        // Also with no window open: a server put back from a backup is told of the bots it holds no more as soon as it answers.
        const there = await this.bots({ id: s.id });
        this.carryOn(s.id);
        // Behind all of that, and waited for by nothing. Not where the list is only what a computer that sleeps last said (bots).
        if (this.connected(s.id)) this.copies?.met(s.id, there);
        await this.trips?.met(s.id);
      }
    } catch {
      // the state says so
    }
  }

  /** Sessions of this Mac's that go on on a server (trips.ts), set once both are made: told as a server answers, asked before one is forgotten, and told once it is. */
  trips?: { met(serverId: string): Promise<void>; holds(serverId: string): boolean; forgot(serverId: string): void };
  /** The backups on this Mac of bots that live on servers (bot-backups.ts), set once both are made: told as a server answers, and asked for a bot whose server is gone. */
  copies?: Pick<BotBackups, "met" | "list" | "backUp" | "made" | "has" | "sure" | "wake" | "drop" | "madeOn" | "forgot">;
  backups(_p: Record<string, never>): BotBackup[] {
    return this.copies?.list() ?? [];
  }
  async backUp(p: { id?: unknown }): Promise<BotBackup[]> {
    const s = this.get(p?.id);
    return (await this.copies?.backUp(s.id)) ?? [];
  }
  /** Shuts the way in for phones on a server that is let go of, while it can still be told (phones.ts). Set once both are made. */
  shuts?: (serverId: string) => Promise<unknown>;
  /**
    Every tunnel started afresh now: a Mac that slept finds its old connections dead only after the most of a minute, and what is on a
    server is wanted back at once. One that never was up, or is being tried, goes on as it is but for its wait.
  */
  hurry() {
    for (const l of this.links.values()) l.restart();
  }

  /**
    What becomes of a stuck move as its server answers, with nobody's press: its bots sleep on both computers until it is settled. One that
    lost an answer goes on, as every step does nothing twice, CARRY_ON times. After that it is undone, and so is one the person pressed Keep it
    here on while nobody could be asked, and one that was refused in words, whoever began it: a bot is never left asleep for want of a press.
    At the last step the bots may be awake there: it always goes on, whatever was pressed or counted, and is undone only where that server holds
    nothing of them at all.
  */
  private settles(m: MoveState): "on" | "undo" | undefined {
    if (m.step !== "stuck" || !this.waits.carryOn || this.unsettled.has(m.id)) return undefined;
    if (m.at === "live") return m.unanswered ? "on" : m.dir === "to" ? "undo" : undefined;
    const more = m.unanswered && (this.carried.get(m.id) ?? 0) < this.waits.carryOn;
    if (m.keeping) return more ? "on" : undefined;
    if (more && !m.keepAsked) return "on";
    return "undo";
  }
  /** Stuck moves that can't be undone by themselves either: the person's. */
  private unsettled = new Set<string>();
  private carryOn(serverId: string) {
    for (const m of [...this.saved.moves]) {
      const how = m.serverId === serverId && !this.driving.has(m.id) ? this.settles(m) : undefined;
      if (!how) continue;
      const over = (e: unknown) => this.log(`move ${m.id}: ${words(e)}`);
      if (how === "undo") {
        void this.undo(m).catch(over);
        continue;
      }
      this.carried.set(m.id, (this.carried.get(m.id) ?? 0) + 1);
      this.log(`move ${m.id}: goes on from ${m.at}, as ${this.get(serverId).name} answers again.`);
      void this.retryMove({ id: m.id }).catch(over);
    }
  }
  /**
    A stuck move ended with its bots awake where they were, by the target's own word that it doesn't have them: silence says nothing, and
    is asked again. A copy that only arrived there never woke, and doesn't before the source here says that its bots are gone: while it
    hasn't, the target lets that copy go first.
  */
  private async undo(m: MoveState): Promise<void> {
    await this.claim(m.id, async () => {
      const { source, target } = this.sides(m);
      try {
        const h = await target.side.holds({ moveId: m.id });
        if (m.at === "live") return await this.wakeAgain(m, h);
        if (h?.holds) {
          if (m.dir !== "to" || h.state !== "arriving" || (await source.side.holds({ moveId: m.id })).state !== "leaving") return void this.unsettled.add(m.id);
          await target.side.letGo({ moveId: m.id });
        }
        if (!this.still(m, "stuck")) return;
        const why = m.unanswered || m.keepAsked ? undefined : m.error;
        m.keeping = true;
        if (!m.keepAsked) m.undoing = true;
        // Counted anew: what is asked from here on is another thing.
        this.carried.delete(m.id);
        this.put(m);
        this.log(`move ${m.id}: undone, as ${target.name} doesn't have its bots.`);
        await this.finishKeep(m, why);
      } catch (e) {
        if (!(e instanceof Lost) && !m.unanswered) this.unsettled.add(m.id);
        throw e;
      }
    });
  }

  /**
    A move at its last step whose server says itself that it has nothing of the bots, neither under it nor awake (it was set up afresh, or put
    back from before they came): the copies here are the only ones, and wake with a number above what it gave them.
  */
  private async wakeAgain(m: MoveState, h: { holds: boolean; state?: BotLives["state"] }) {
    const there = h?.holds || h?.state ? true : cleanBots(await this.rpcVia(m.serverId, "server.bots", {})).some((b) => m.botIds.includes(b.id));
    if (there) return void this.unsettled.add(m.id);
    if (!this.still(m, "stuck")) return;
    await this.o.move.own({ bots: m.botIds.map((id) => ({ id, above: (this.o.epochOf?.(id) ?? 0) + 1 })) });
    this.failed(m, "live", `${this.get(m.serverId).name} doesn't have ${m.botIds.length === 1 ? "it" : "them"} any more, so ${m.botIds.length === 1 ? "it is" : "they are"} awake on ${this.macName()} again.`);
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
  proxy(req: IncomingMessage, res: ServerResponse, serverId: string, rest: string, /** What the call carries, where it was read already. */ body?: Buffer): void {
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
      const status = back.statusCode ?? 0;
      // No status an answer has (Node won't write one under 100, and one of 1xx would leave the page waiting): an error, and the call ends.
      if (status < 200 || status > 599) {
        back.destroy();
        return void res.writeHead(502, { "content-type": "text/plain; charset=utf-8" }).end(`${s.name} gave an answer that isn't one.`);
      }
      res.writeHead(status, backHeaders(back.headers));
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
    if (body) up.end(body);
    else req.pipe(up);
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
    Why none can be added from this computer, or nothing. The end of the tunnel here is a Unix socket in a folder of the person's own: Windows'
    ssh takes no such address and Node listens on none there. Said first, as all the steps before the tunnel would go well, and a computer at
    Instabox would be made and paid for.
  */
  get cant(): string | undefined {
    return (this.o.platform ?? process.platform) === "win32" ? "Liner Code on Windows can't reach a computer your bots would live on yet, so none can be added from this PC. It works from a Mac." : undefined;
  }

  /**
    A run that adds `target`. One still going for it is answered with its id. With fetchNode, one that stopped for want of
    Node carries on from the node step, fetching Node there.
  */
  add(p: { target?: unknown; fetchNode?: unknown; told?: unknown }): { runId: string } {
    if (this.cant) throw new Error(this.cant);
    const target = p?.target;
    if (!okTarget(target)) throw new Error("That isn't a server name Liner Code can give ssh: pick a Host from your SSH config, or write user@host.");
    this.sweep();
    const told = p.told === true;
    const going = [...this.runs.values()].find((l) => l.run.target === target && l.endedAt === undefined);
    if (going && told) going.told = true;
    if (going) return { runId: going.run.id };
    if (p.fetchNode === true) {
      const last = [...this.runs.values()].filter((l) => l.run.target === target && !l.run.update).at(-1);
      if (last && last.run.problem?.kind === "node" && last.probe) {
        last.endedAt = undefined;
        last.fetchNode = true;
        if (told) last.told = true;
        delete last.run.problem;
        for (const s of last.run.steps) if (s.state === "failed") s.state = "waiting";
        void this.go(last, "node");
        return { runId: last.run.id };
      }
    }
    const had = this.saved.servers.find((s) => s.target === target);
    return { runId: this.begin(target, had?.id ?? `s_${randomBytes(5).toString("hex")}`, false, p.fetchNode === true, told) };
  }

  /** Sends this Liner Code's server package and switches over once no bot turn runs there. */
  update(p: { id?: unknown }): { runId: string } {
    const s = this.get(p?.id);
    this.sweep();
    const going = [...this.runs.values()].find((l) => l.run.target === s.target && l.endedAt === undefined);
    if (going) return { runId: going.run.id };
    return { runId: this.begin(s.target, s.id, true, false) };
  }

  private begin(target: string, id: string, update: boolean, fetchNode: boolean, told = false) {
    const runId = `sv_${randomBytes(6).toString("hex")}`;
    const live: Live = { run: { id: runId, target, ...(update ? { update: true } : {}), steps: SERVER_STEPS.map((key) => ({ key, state: "waiting" as const })) }, kids: new Set(), fetchNode, id, ...(told ? { told } : {}) };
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
    const route = this.route(target);
    if (route) return route.args(target).then((args) => (live?.cancelled ? { code: -1, stdout: "", stderr: "", why: "Stopped." } : this.spawned(live, [...args, ...remote], o)), (e: unknown) => ({ code: -1, stdout: "", stderr: "", why: words(e) }));
    const lost = this.lost(target);
    if (lost) return Promise.resolve({ code: -1, stdout: "", stderr: "", why: lost });
    return this.spawned(live, sshArgs(target, remote, this.before(target)), o);
  }
  private spawned(live: Live | undefined, args: string[], o: { input?: string | Buffer; ms: number }): Promise<Exec> {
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
        child = spawn(this.sshBin, args, { env: this.env, stdio: ["pipe", "pipe", "pipe"] });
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
    if (r.missing || r.code === 255 || r.code < 0) throw new Stop(this.why(live.run.target, r));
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
    return this.route(target)?.nameOf(target) ?? cleanName(target.includes("@") ? target.slice(target.lastIndexOf("@") + 1) : target, "Server").replace(/^\[|\]$/g, "");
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
      this.log(`${name}: ${run.problem.message}`);
    } finally {
      if (!live.cancelled) {
        live.endedAt = this.now();
        this.emitRun(live);
      }
    }
  }

  /** reach: what the server is. Linux (or macOS, for a stand-in) on x64 or arm64, with a home that can hold the socket's path. */
  private async reach(live: Live, name: string): Promise<string> {
    // An update pressed for one that sleeps: the press wakes it.
    if (live.run.update) await this.wake(live.id);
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
    is written and started, or the engine started with nohup where there is no systemd. Whether it is the old one is told by what
    runs, not by what this run installed: one cut off after its install left the new package there with the old engine still going.
  */
  private async startStep(live: Live, name: string, say: (fact: string) => void): Promise<string> {
    let switched = false;
    // No answer means no engine to switch: none runs, or one that stopped left its socket behind.
    const link = live.probe!.up ? await this.openLink(live, name, 0).catch(() => undefined) : undefined;
    if (link) {
      const runs = cleanFacts(await this.viaLink(link, "server.facts", {}, 10_000).catch(() => undefined))?.version;
      if (live.installed || (runs && runs !== live.pack!.version)) switched = await this.switchOver(live, link, name, say);
    }
    if (live.cancelled) throw stop("other", "Stopped.");
    const zone = this.o.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!okZone(zone)) throw stop("other", `This Mac's time zone (${String(zone).slice(0, 40)}) can't be given to ${name}.`);
    const r = await this.script(live, serverStartScript({ zone, ownNode: Boolean(live.ownNode), trips: tripsSwitch(this.env) }), 2 * 60_000);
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
    answers. False when it stopped answering before it was asked.
  */
  private async switchOver(live: Live, link: Link, name: string, say: (fact: string) => void): Promise<boolean> {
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
    ssh into the 0600 file here, or the run's own while the server isn't in the list yet. Waits for a call through it to answer;
    with no `wait` (is there an engine at all?) the first call that finds none is the answer.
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
      const silent = link.alive && link.error !== undefined;
      if (Date.now() >= until || (silent && !wait)) throw stop("unreachable", `Liner Code on ${name} didn't answer through the SSH tunnel${link.error ? `: ${link.error}` : "."}`);
      await new Promise((r) => setTimeout(r, silent ? 500 : 100));
      // Up, with no engine behind it yet: one that is starting, past the socket of the one before it. Asked again here, as the tunnel's own next call is a minute off.
      if (silent && link.alive && !link.answered) await this.pingLink(link);
    }
    return link;
  }

  /** link: the socket and the token there checked, the token read into the 0600 file here, the tunnel opened, the server saved. */
  private async linkStep(live: Live, name: string): Promise<string> {
    const link = await this.openLink(live, name, Math.round(this.waits.upMs / 1000));
    const facts = this.factsFrom(
      this.find(live.id) ?? { target: live.run.target },
      await this.viaLink(link, "server.facts", {}, 15_000).catch((e: unknown) => {
        throw stop("unreachable", `Liner Code on ${name} didn't answer through the SSH tunnel: ${words(e)}`);
      }),
    );
    // The same server under another address, told by the key only it and this Mac have: its entry takes the new address, so the bots that went there are still on it.
    // Two that are reached another way are two computers, by what they are called there: one is a copy of the other, key and all.
    const same = this.saved.servers.find((x) => x.id !== live.id && !(this.route(x.target) && this.route(live.run.target)) && this.sameKey(x.id, live.id));
    if (same && !this.find(live.id)) return this.newAddress(live, same, facts);
    const had = this.find(live.id);
    const s: BotServer = { id: live.id, name, target: live.run.target, home: live.probe!.home, ...(facts?.version ? { version: facts.version } : live.pack ? { version: live.pack.version } : {}), addedAt: had?.addedAt ?? this.now(), ...(facts ? { facts, factsAt: this.now() } : {}), ...(live.told ? { told: had?.told ?? this.now() } : {}) };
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
    this.settleMay();
    void this.owed(live.id).then(() => this.give(live.id));
    if (live.pack && facts?.version && facts.version !== live.pack.version) {
      // An update that changed nothing is none, whatever went well before: said, with a way to try again.
      if (live.run.update) throw stop("other", `${name} still runs ${facts.version}. Try again.`);
      return `Connected · it still runs ${facts.version}`;
    }
    return "Socket to socket over SSH · no port opened";
  }

  /** Whether two servers gave this Mac the same key: a random one each makes for itself (server-mode.ts serverToken). */
  private sameKey(a: string, b: string) {
    try {
      return this.token(a) === this.token(b);
    } catch {
      return false;
    }
  }

  private async newAddress(live: Live, s: BotServer, facts: ServerFacts | undefined): Promise<string> {
    const run = live.id;
    live.link?.stop();
    live.link = undefined;
    rmSync(this.tokenFile(run), { force: true });
    this.tokens.delete(run);
    live.id = s.id;
    Object.assign(s, { target: live.run.target, home: live.probe!.home, ...(facts ? { facts, factsAt: this.now(), version: facts.version ?? s.version } : {}), ...(live.told ? { told: s.told ?? this.now() } : {}) });
    this.save();
    this.dropLink(s.id);
    this.keepLink(s);
    this.changed(true);
    if (!(await this.whenConnected(s.id, this.waits.upMs))) throw stop("unreachable", `Liner Code on ${s.name} didn't answer through the SSH tunnel at its new address.`);
    void this.owed(s.id);
    return `${s.name}, at its new address · no port opened`;
  }

  /* ---------------------------------------------------------------- what its bots may use of this Mac's */

  /** The switches that rule for a server's bots: the computer's for sessions on the same machine, else its own. Undefined where nobody ever switched anything. */
  private mayOf(s: Pick<BotServer, "target" | "mayUse">): ServerMayUse | undefined {
    const c = this.o.may?.of(s.target);
    return c ? { endpoints: c.endpoints, opencodeGo: c.opencodeGo, keepKeys: c.keepKeys, ...(c.linerCli ? { linerCli: true } : {}) } : s.mayUse;
  }
  private factsFrom(s: (Pick<BotServer, "target" | "mayUse"> & { id?: string }) | undefined, raw: unknown) {
    const may = s && this.mayOf(s);
    // What a server gives its bots is one set, whole each time (server.setModels). One with a key this Mac didn't give it has another Mac's bots.
    if (s?.id) {
      const has = (raw as { models?: unknown } | null)?.models;
      const ours = this.gaveTo.get(s.id);
      this.shared.set(s.id, (Array.isArray(has) ? (has as { id?: unknown; kind?: unknown }[]) : []).some((x) => x && x.kind !== "signin" && !ours?.has(String(x.id)) && (x.id === GO_KEY ? !may?.opencodeGo : x.id === LINER_CLI_PROVIDER ? !may?.linerCli : !may?.endpoints.includes(String(x.id)))));
    }
    return cleanFacts(raw, s ? may?.endpoints : []);
  }
  /** Whether a server had keys of another Mac's when it was last asked: given this one's too, each would take the other's away at every look. */
  private shared = new Map<string, boolean>();
  /** The ids of what this Mac gave each server, until that server has taken a set without it: one just switched off here is still there until the server has heard of it, and is no other Mac's. */
  private gaveTo = new Map<string, Set<string>>();

  /** servers.mayUse: what the bots on a server may use, switched on its page: its own switches, or those of the computer for sessions on the same machine. */
  mayUse(p: { id?: unknown; endpoints?: unknown; opencodeGo?: unknown; keepKeys?: unknown; linerCli?: unknown; bot?: unknown }): null | Promise<null> {
    const s = this.get(p?.id);
    if (p.bot !== undefined) return this.forBot(s, String(p.bot));
    const { endpoints, opencodeGo, keepKeys, linerCli } = p;
    if (endpoints !== undefined && (!Array.isArray(endpoints) || endpoints.some((e) => typeof e !== "string"))) throw new Error("endpoints is a list of endpoint ids.");
    if ([opencodeGo, keepKeys, linerCli].some((v) => v !== undefined && typeof v !== "boolean")) throw new Error("OpenCode Go, Liner Code Cli and keeping the keys are on or off.");
    this.allow(s, { ...(endpoints !== undefined ? { endpoints: [...new Set(endpoints as string[])] } : {}), ...(opencodeGo !== undefined ? { opencodeGo: opencodeGo as boolean } : {}), ...(keepKeys !== undefined ? { keepKeys: keepKeys as boolean } : {}), ...(linerCli !== undefined ? { linerCli: linerCli as boolean } : {}) });
    if (keepKeys !== undefined && !s.keepChosen) {
      s.keepChosen = true;
      this.save();
    }
    return null;
  }
  /**
    What a bot about to be made on a server thinks with, made sure of before it is: its key is given there first, as the engine there makes no
    bot on what it wasn't given, and waited for, as the two go by different ways. Where OpenCode couldn't be fetched there, or lists none of Go's
    models, nothing is switched on: said why, and tried there once more meanwhile, for the next press.
  */
  private async forBot(s: BotServer, agent: string): Promise<null> {
    const needs = needsOf(agent);
    if (!needs.length) return null;
    if (!this.connected(s.id)) throw new Error(`${s.name} can't be reached right now.`);
    const { facts } = await this.facts({ id: s.id });
    for (const need of needs) {
      const label = this.called(need);
      if (!facts || this.tooOld(facts, need)) throw new Error(`The Liner Code on ${s.name} is too old for a bot on ${label}. Update it in Where bots live first.`);
      if (this.runsHere(need)) throw new Error(`${label} runs on this Mac itself, where ${s.name} can't reach it.`);
      const cant = failedThere(facts, need, this.isOn(this.mayOf(s), need));
      if (cant) {
        void this.give(s.id, true);
        throw new Error(`${cantRun(label, s.name, cant.detail)} It is being tried there again now.`);
      }
    }
    const off = needs.filter((need) => !this.isOn(this.mayOf(s), need));
    if (off.length) this.switchOn(s, off);
    let late: NodeJS.Timeout | undefined;
    await Promise.race([this.give(s.id), new Promise<void>((r) => (late = setTimeout(r, GIVE_MS)))]).finally(() => clearTimeout(late));
    return null;
  }
  /**
    Whether keys may be kept on a server without being asked for: a bot that is always on has to think after that computer started again with this
    Mac off. Never where the person switched it off, or may have, before that was written down (BotServer.keepChosen). The computer for sessions on the same machine keeps them by default, so one that doesn't is theirs too, but for what a server's own switches brought it (settleMay).
  */
  private mayKeep(s: BotServer) {
    const c = this.o.may?.of(s.target);
    return c ? !c.keepKeys && s.keepChosen === false : !s.mayUse || (!s.mayUse.keepKeys && s.keepChosen === false);
  }
  /** These switched on for a server beside what is on already, and with `keep` kept there. */
  private switchOn(s: BotServer, ids: string[], keep = false) {
    const more = ids.filter((id) => id !== GO_KEY && id !== LINER_CLI_PROVIDER);
    this.allow(s, { ...(keep ? { keepKeys: true } : {}), ...(more.length ? { endpoints: [...(this.mayOf(s)?.endpoints ?? []), ...more] } : {}), ...(ids.includes(GO_KEY) ? { opencodeGo: true } : {}), ...(ids.includes(LINER_CLI_PROVIDER) ? { linerCli: true } : {}) });
  }
  private allow(s: BotServer, p: Partial<ServerMayUse>) {
    const may = this.o.may;
    if (!may) throw new Error("This Liner Code has nothing to give a server.");
    const have = new Set(may.endpoints().map((e) => e.id));
    const c = may.of(s.target);
    const was = c ?? s.mayUse;
    // One that was on and has been taken out of Settings since is dropped without a word: the page still sends it with the one that was pressed.
    const gone = p.endpoints?.find((e) => !have.has(e) && !was?.endpoints.includes(e));
    if (gone !== undefined) throw new Error(`There's no endpoint ${gone.slice(0, 60)} in Settings.`);
    if (p.endpoints) p = { ...p, endpoints: p.endpoints.filter((e) => have.has(e)) };
    if (!c && p.linerCli && !was?.linerCli && s.facts && this.tooOld(s.facts, LINER_CLI_PROVIDER)) throw new Error(`The Liner Code on ${s.name} is too old to install ${LINER_CLI_LABEL}. Update it in Where bots live first.`);
    const here = p.endpoints?.find((e) => !was?.endpoints.includes(e) && this.runsHere(e));
    if (!c && here !== undefined) throw new Error(`${this.called(here)} runs on this Mac itself, where ${s.name} can't reach it.`);
    if (c) {
      may.set(c.id, p);
      this.joined.set(s.id, this.mayOf(s)!);
    } else {
      const had = s.mayUse ?? { endpoints: [], opencodeGo: false, keepKeys: false };
      if (p.opencodeGo && !had.opencodeGo && !may.go()) throw new Error(NO_GO);
      if (!s.mayUse && s.keepChosen === undefined) s.keepChosen = false;
      s.mayUse = { ...had, endpoints: had.endpoints.filter((e) => have.has(e)), ...p };
      this.save();
      this.changed(true);
    }
    this.stir();
    void this.give(s.id);
  }
  /** Whether an endpoint's models run on this Mac itself (LM Studio, Ollama): on a server its address is that computer's own, so it is never given to one. */
  private runsHere(id: string) {
    return onThisComputer(this.o.may?.endpoints().find((e) => e.id === id)?.url);
  }
  /** What a server gets of what its switches say. The computer for sessions on the same machine may have an endpoint of this Mac's own on: its bots are still not told of it. */
  private givesTo(may: ServerMayUse): ServerModels {
    return this.o.may!.gives({ ...may, endpoints: may.endpoints.filter((e) => !this.runsHere(e)) });
  }

  /** The switches of the computer for sessions on each server's machine, as they were last seen: what its bots keep should that computer be forgotten. */
  private joined = new Map<string, ServerMayUse>();
  private settling?: NodeJS.Immediate;
  /** A key, an endpoint or a switch of this Mac's may have changed (main.ts): looked at once, after all that changed with it. */
  given() {
    if (!this.o.may || this.settling || this.quitting) return;
    this.settling = setImmediate(() => {
      this.settling = undefined;
      this.settleMay();
      this.stir();
      for (const s of this.saved.servers) void this.give(s.id);
    });
    this.settling.unref?.();
  }
  /**
    One set of switches to a machine, through its becoming a computer for sessions too and stopping to be one. What its bots had stays on in
    the computer's, and keys that go along with that aren't kept there where they weren't to be; and it stays theirs once that computer is forgotten.
  */
  private settleMay() {
    const may = this.o.may;
    if (!may) return;
    for (const s of this.saved.servers) {
      const c = may.of(s.target);
      const was = this.joined.get(s.id);
      if (!c) {
        if (!was) continue;
        this.joined.delete(s.id);
        s.mayUse = was;
        // Off on that computer, where it is on by default: the person's own word.
        if (!was.keepKeys && s.keepChosen === undefined) s.keepChosen = true;
        this.save();
        this.changed(true);
        continue;
      }
      const own = s.mayUse;
      if (own) {
        delete s.mayUse;
        this.save();
        const more = own.endpoints.filter((e) => !c.endpoints.includes(e) && !this.runsHere(e) && may.endpoints().some((x) => x.id === e));
        const go = own.opencodeGo && !c.opencodeGo && may.go();
        try {
          const cli = own.linerCli === true && !c.linerCli;
          if (more.length || go || cli) may.set(c.id, { ...(cli ? { linerCli: true } : {}), ...(more.length ? { endpoints: [...c.endpoints, ...more] } : {}), ...(go ? { opencodeGo: true } : {}), ...(own.keepKeys ? {} : { keepKeys: false }) });
        } catch (e) {
          this.log(`${s.name}: what its bots may use couldn't be joined with what its sessions may: ${words(e)}`);
        }
        this.changed(true);
      }
      // On there, whoever switched it: should it ever be off from here, that is the person's.
      if (c.keepKeys && !own && s.keepChosen === false) {
        delete s.keepChosen;
        this.save();
      }
      this.joined.set(s.id, this.mayOf(s)!);
    }
  }

  /**
    What this Mac lets a server's bots use, sent through its tunnel when it isn't what this connection gave last, or when the server says it
    hasn't got it (its engine started again behind the same tunnel, and keeps no keys). Never waits for a server, nor wakes one: what
    changes meanwhile goes as its tunnel comes up. One whose engine is too old for it doesn't say `models`, and isn't sent any. `again`: sent
    though it is the same, which has the server try once more what failed there (OpenCode's fetch, Go's list).
  */
  private give(id: string, again = false): Promise<void> {
    const l = this.links.get(id);
    if (!l || !this.o.may) return Promise.resolve();
    l.giving = (l.giving ?? Promise.resolve()).then(() => this.giveNow(id, l, again)).catch(() => {});
    return l.giving;
  }
  private async giveNow(id: string, l: Link, again: boolean) {
    const s = this.find(id);
    const may = s && this.mayOf(s);
    if (!s || !may || !s.facts?.models || this.links.get(id) !== l || !this.connected(id) || this.owes(id)) return;
    const models = this.givesTo(may);
    const print = createHash("sha256").update(JSON.stringify(models)).digest("hex");
    const there = s.facts.models;
    const lacks = models.endpoints.some((e) => !there.some((t) => t.id === e.id)) || (models.opencodeGo && !there.some((t) => t.id === GO_KEY)) || (models.linerCli && !there.some((t) => t.id === LINER_CLI_PROVIDER) && !older(s.facts.version, VERSION)) || there.some((t) => t.why === "no-key" && models.keys[t.id === GO_KEY ? GO_KEY : `endpoint.${t.id}`]);
    if (l.gave === print && !lacks && !again) return;
    const ids = [...models.endpoints.map((e) => e.id), ...(models.opencodeGo ? [GO_KEY] : []), ...(models.linerCli ? [LINER_CLI_PROVIDER] : [])];
    this.gaveTo.set(id, new Set([...(this.gaveTo.get(id) ?? []), ...ids]));
    let took = true;
    try {
      await this.viaLink(l, "server.setModels", models);
    } catch (e) {
      took = false;
      // No answer: again as it answers. A refusal isn't sent again and again, and its words aren't written down: they come from what holds the keys.
      if (e instanceof Lost) return;
      this.log(`${s.name}: it didn't take what its bots may use.`);
    }
    l.gave = print;
    const facts = this.factsFrom(s, await this.viaLink(l, "server.facts", {}, Math.min(this.waits.rpcMs, 15_000)));
    if (!facts || !this.find(id)) return;
    if (took) this.gaveTo.set(id, new Set(ids));
    s.facts = facts;
    s.factsAt = this.now();
    this.save();
    this.changed(true);
  }

  /* ---------------------------------------------------------------- facts, bots, forget */

  async facts(p: { id?: unknown }): Promise<{ facts?: ServerFacts; at?: number; stale: boolean }> {
    const s = this.get(p?.id);
    try {
      const facts = this.factsFrom(s, await this.rpcVia(s.id, "server.facts", {}, 15_000));
      if (!facts) throw new Error("Its facts weren't facts.");
      s.facts = facts;
      s.factsAt = this.now();
      if (typeof facts?.version === "string") s.version = facts.version;
      this.save();
      void this.give(s.id);
      return { facts, at: s.factsAt, stale: false };
    } catch {
      return { ...(s.facts ? { facts: s.facts } : {}), ...(s.factsAt ? { at: s.factsAt } : {}), stale: true };
    }
  }

  /** A server's bots, less any this Mac holds live with a number as high: the newer owner always wins. */
  async bots(p: { id?: unknown }): Promise<ServerBot[]> {
    const s = this.get(p?.id);
    // One that rests is known by what it last said: the list asks every few seconds, and that is no use of the computer.
    if (this.route(s.target) && !this.connected(s.id)) return structuredClone(s.bots ?? []);
    const all = cleanBots(await this.rpcVia(s.id, "server.bots", {}));
    const list = all.filter((b) => this.o.ownEpoch?.(b.id) === undefined);
    await this.oneOwner(s, all);
    // Kept for the list while the server can't be reached. Written only when who lives there changed, not with each thing they do.
    // One that sleeps until it is used (route) is also kept with who waits for the person: that is what wakes it.
    const needs = this.route(s.target) ? (b: ServerBot) => b.now === "needs" : () => false;
    const who = (l: ServerBot[] | undefined) => JSON.stringify((l ?? []).map((b) => [b.id, b.name, b.face, b.threadId, b.epoch, needs(b)]));
    if (who(s.bots) !== who(list)) {
      s.bots = list.map((b) => ({ ...b, now: needs(b) ? ("needs" as const) : ("idle" as const), unread: undefined }));
      this.save();
      this.changed(true);
    }
    return list;
  }

  /**
    A bot this Mac holds awake that the server lists as awake too. With a number no higher than this Mac's it is an old copy (that
    computer was put back from a backup): the server is told to freeze it, each time it is listed, until it has. With a higher one the
    old copy may be this Mac's, so nothing is frozen. Either way it is kept (BotServer.twice), and the bot's row here says it.
  */
  private async oneOwner(s: BotServer, all: ServerBot[]) {
    const twice: BotTwice[] = [];
    for (const b of all) {
      const mine = this.o.ownEpoch?.(b.id);
      if (mine === undefined) continue;
      if (mine < (b.epoch ?? 0)) {
        twice.push({ id: b.id, kind: "newer" });
        continue;
      }
      const r = (await this.rpcVia(s.id, "move.freeze", { botId: b.id, epoch: mine, to: { id: "mac", name: this.macName() } }).catch((e: unknown) => void this.log(`${s.name}: an old copy of ${b.name} still runs there: ${words(e)}`))) as { frozen?: unknown } | undefined;
      if (r?.frozen === true) this.log(`${s.name}: froze an old copy of ${b.name}, which lives on this Mac.`);
      else twice.push({ id: b.id, kind: "old" });
    }
    if (JSON.stringify(s.twice ?? []) === JSON.stringify(twice)) return;
    if (twice.length) s.twice = twice;
    else delete s.twice;
    this.save();
    this.changed(true);
  }

  /** A server let go of here: refused while a bot lives there, a move with it is under way, or it owes a disown. Its tunnel and its key here go; nothing there is touched. */
  forget(p: { id?: unknown; anyway?: unknown; bots?: unknown }): null | Promise<null> {
    const s = this.get(p?.id);
    // One hand on it at a time: a second press would settle the same bots while the first is still at it.
    if (this.letting.has(s.id)) throw new Error(`${s.name} is being forgotten already. Look again in a moment.`);
    // What it did for a session there would be out of reach for good, and nothing could tell it to stop.
    if (this.trips?.holds(s.id)) throw new Error(`A session of yours is on ${s.name}. Bring it back first, or go on here without it.`);
    if (p.anyway === true) {
      this.letting.add(s.id);
      return this.forgetAnyway(s, p.bots).finally(() => this.letting.delete(s.id));
    }
    const n = this.o.livesOn?.(s.id) ?? 0;
    if (n > 0) throw new Error(`${plural(n, "bot")} ${n === 1 ? "lives" : "live"} on ${s.name}. ${this.connected(s.id) ? `Move ${n === 1 ? "it" : "them"} to this Mac first.` : `It can't be reached: forget it anyway, and say what becomes of ${n === 1 ? "it" : "each"} here.`}`);
    // Those made there, which this Mac has no record of: they would go on there with no way to them. A server that can't be reached can still be let go.
    const made = this.connected(s.id) ? (s.bots?.length ?? 0) : 0;
    if (made > 0) throw new Error(`${plural(made, "bot")} ${made === 1 ? "lives" : "live"} on ${s.name}. Move ${made === 1 ? "it" : "them"} to this Mac or delete ${made === 1 ? "it" : "them"} there first.`);
    // And those of them this Mac has a backup of could wake here: forgotten like this, that would go unseen.
    const backed = this.copies?.made(s.id).length ?? 0;
    if (backed > 0 && !this.connected(s.id)) throw new Error(`${plural(backed, "bot")} ${backed === 1 ? "lives" : "live"} on ${s.name}. It can't be reached: forget it anyway, and say what becomes of ${backed === 1 ? "it" : "each"} here.`);
    if (backed === 1) throw new Error(`${s.name} doesn't have a bot any more that this Mac has a backup of. Forget it anyway, and say what becomes of it here.`);
    if (backed > 0) throw new Error(`${s.name} doesn't have ${backed} bots any more that this Mac has backups of. Forget it anyway, and say what becomes of each here.`);
    if (this.saved.moves.some((m) => m.serverId === s.id && LIVE_STEPS.includes(m.step))) throw new Error(`A move with ${s.name} is under way. Finish it or keep the bots where they were first.`);
    // A server that still has to hear that bots were taken back from it would run its copies for good once forgotten.
    if (this.owes(s.id)) throw new Error(`${s.name} still has to hear that its bots were taken back to ${this.macName()}. Let it answer once, then forget it.`);
    // Bots go there by themselves (always-on.ts): none sets out from here on, while it is still being told.
    this.letting.add(s.id);
    // First of all the way in for phones: added there, one could still open it with nobody here to take it away.
    const r = this.shuts && this.connected(s.id) ? this.shuts(s.id).catch(() => {}).then(() => this.letGoOf(s)) : this.letGoOf(s);
    if (r) return r.finally(() => this.letting.delete(s.id));
    this.letting.delete(s.id);
    return r;
  }
  /** Servers being forgotten now. */
  private letting = new Set<string>();
  private letGoOf(s: BotServer): null | Promise<null> {
    // What this Mac let its bots use goes from there first. One that can't be reached keeps what it was given.
    if (this.connected(s.id) && s.facts?.models?.length && (this.mayOf(s) ?? this.joined.get(s.id))) {
      return this.rpcVia(s.id, "server.setModels", { endpoints: [], keys: {}, opencodeGo: false, keepKeys: false } satisfies ServerModels, 15_000).then(
        () => this.letServerGo(s),
        () => (this.log(`${s.name}: it may still have the keys its bots were given, as it didn't answer.`), this.letServerGo(s)),
      );
    }
    return this.letServerGo(s);
  }

  private letServerGo(s: BotServer): null {
    this.dropLink(s.id);
    rmSync(this.tokenFile(s.id), { force: true });
    rmSync(this.socketFile(s.id), { force: true });
    this.tokens.delete(s.id);
    this.saved.servers = this.saved.servers.filter((x) => x.id !== s.id);
    this.stir();
    this.saved.disown = this.saved.disown.filter((d) => d.serverId !== s.id);
    this.joined.delete(s.id);
    this.save();
    this.changed(true);
    this.copies?.forgot(s.id);
    this.trips?.forgot(s.id);
    this.o.own?.left?.(s.target);
    return null;
  }

  /**
    Forget it anyway: a server that can't be reached, with everything of this Mac's that was tied to it settled first. For each bot
    that went there, or was on its way, or was made there and has a backup here, the person says what becomes of it here: this Mac's copy
    wakes with an ownership number above any copy there (the bundle of a move back, where this Mac has one, is the newest copy, then its last
    backup, then the one from before it moved), or it is deleted here. A backup that can't be read any more stops all of it before anything wakes. A move that stuck
    ends with it, and a take-back it never heard of is let go: should it ever be added again, its copies are old ones and are held
    as any (oneOwner). Refused while it answers and runs any bot, when each can be moved or deleted there.
  */
  private async forgetAnyway(s: BotServer, said: unknown): Promise<null> {
    const l = this.links.get(s.id);
    const answers = Boolean(l && !l.stopped && l.alive && (await this.viaLink(l, "server.facts", {}, Math.min(this.waits.rpcMs, 10_000)).then(() => true, () => false)));
    // One that answers is let go of like this only by its own word that no bot runs there: it was set up afresh, or its last bot was deleted.
    // One that only sleeps (route) isn't lost either: what is under way with it is finished once it wakes.
    if (answers || this.route(s.target)?.resting(s.target)) {
      if (this.owes(s.id)) throw new Error(`${s.name} still has to hear that its bots were taken back to ${this.macName()}. Let it answer once, then forget it.`);
      if (this.saved.moves.some((m) => m.serverId === s.id && LIVE_STEPS.includes(m.step))) throw new Error(`A move with ${s.name} is under way. Finish it or keep the bots where they were first.`);
    }
    if (answers) {
      const there = await this.rpcVia(s.id, "server.bots", {});
      if (!Array.isArray(there) || there.length) throw new Error(`${s.name} answers. Move its bots to this Mac or delete them there, then forget it.`);
    }
    const moves = this.saved.moves.filter((m) => m.serverId === s.id && LIVE_STEPS.includes(m.step));
    if (moves.some((m) => this.driving.has(m.id))) throw new Error(`A move with ${s.name} still waits for its answer. Try again in a moment.`);
    // A bot made there whose move back got as far as the bundle is only in that.
    const bundles = moves.flatMap((m) => ((b) => (m.dir === "from" && b ? [{ m, b }] : []))(this.bundleOf(m.id)));
    const held = this.o.heldFor?.(s.id) ?? [];
    const all = new Map([...(this.copies?.made(s.id) ?? []), ...bundles.flatMap(({ m }) => m.bots ?? []), ...held].map((b) => [b.id, b.name]));
    const pick = (said && typeof said === "object" ? said : {}) as Record<string, unknown>;
    const open = [...all].filter(([id]) => !Object.hasOwn(pick, id) || (pick[id] !== "here" && pick[id] !== "delete"));
    if (open.length) throw new Error(`Say first what becomes of ${open.map(([, n]) => n).join(", ")} on ${this.macName()}.`);
    const here = [...all.keys()].filter((id) => pick[id] === "here");
    const letGo = this.hold([...all.keys()]);
    for (const m of moves) this.driving.add(m.id);
    try {
      const woke = new Set<string>();
      const inBundle = new Set(bundles.flatMap(({ m }) => m.botIds));
      await this.copies?.sure(here.filter((id) => !inBundle.has(id)));
      for (const { m, b } of bundles) {
        const only = m.botIds.filter((id) => here.includes(id));
        if (!only.length) continue;
        try {
          (await this.o.move.reclaim({ moveId: m.id, bundle: b, projects: m.projects ?? {}, from: { id: s.id, name: s.name }, only })).reclaimed.forEach((id) => woke.add(id));
        } catch (e) {
          // Its last backup, or the copy from before it went, is still here for a bot this Mac knew.
          if (!only.every((id) => held.some((x) => x.id === id) || this.copies?.has(id))) throw e;
          this.log(`${s.name}: the newer copy couldn't be taken in, so the one before it wakes: ${words(e)}`);
          await this.copies?.sure(only);
        }
      }
      // It was taken in there with one more than it left with, and may have been listed with more since.
      const above = (id: string) => Math.max(s.bots?.find((x) => x.id === id)?.epoch ?? 0, (this.o.epochOf?.(id) ?? 0) + 1);
      for (const id of here.filter((x) => !woke.has(x))) if (await this.copies?.wake(id, above(id))) woke.add(id);
      await this.o.move.own({ bots: here.filter((id) => !woke.has(id)).map((id) => ({ id, above: above(id) })) });
      const gone = [...all.keys()].filter((id) => pick[id] === "delete");
      await this.o.move.remove({ ids: gone });
      this.copies?.drop(gone);
      for (const m of moves) {
        m.step = m.botIds.some((id) => here.includes(id)) ? "forced" : "failed";
        delete m.keeping;
        delete m.unanswered;
        m.error = `${s.name} was forgotten.`;
        this.put(m);
        rmSync(this.bundleFile(m.id), { force: true });
      }
    } finally {
      for (const m of moves) this.driving.delete(m.id);
      letGo();
    }
    if (!answers) return this.letServerGo(s);
    await this.shuts?.(s.id).catch(() => {});
    return this.letGoOf(s);
  }
  /** Bots that wake here or go now, by any press: held by this engine's half of moves, whose own presses keep off them too (bots.ts removeCopy). */
  private hold(ids: string[]): () => void {
    const settling = this.o.move.settling ?? this.held;
    if (ids.some((id) => settling.has(id))) throw new Error("That bot is being woken or deleted already. Look again in a moment.");
    for (const id of ids) settling.add(id);
    return () => ids.forEach((id) => settling.delete(id));
  }
  private held = new Set<string>();

  /**
    Which of two copies of a bot stays, when a server runs one with a higher ownership number than this Mac's (BotServer.twice): that
    one, and this Mac's is held as moved there; or this Mac's, which takes a number above it, and the server is told to hold its own.
  */
  async settle(p: { id?: unknown; botId?: unknown; use?: unknown }): Promise<null> {
    const s = this.get(p?.id);
    const botId = String(p.botId ?? "");
    if (p.use !== "there" && p.use !== "here") throw new Error("Pick which one stays.");
    const mine = this.o.ownEpoch?.(botId);
    if (mine === undefined) throw new Error("That bot doesn't live on this Mac.");
    if (this.underWay([botId])) throw new Error("A move of this bot is under way.");
    await this.wake(s.id);
    const there = cleanBots(await this.rpcVia(s.id, "server.bots", {})).find((b) => b.id === botId);
    // Settled meanwhile, or never so: the list says how it stands now.
    if (there && (there.epoch ?? 0) > mine && this.o.ownEpoch?.(botId) === mine) {
      if (p.use === "here") await this.o.move.own({ bots: [{ id: botId, above: there.epoch ?? 0 }] });
      else this.o.move.freeze({ botId, epoch: there.epoch ?? 0, to: { id: s.id, name: s.name } });
      this.byHand?.([botId], p.use);
    } else if (p.use === "there") throw new Error(`${s.name} has no newer copy of it any more.`);
    await this.bots({ id: s.id });
    return null;
  }

  /**
    The frozen copy here of a bot that lives nowhere any more (deleted there, or its server was set up afresh or is in the list no
    more), awake again. Only once its server, if there is one, says it doesn't run it. The same for a bot made on a server, of which this Mac
    has a backup and no copy.
  */
  async wakeHere(p: { botId?: unknown }): Promise<null> {
    const botId = String(p.botId ?? "");
    const letGo = this.hold([botId]);
    try {
      const s = await this.nowhere(botId, (name, server) => `${name} lives on ${server}. Move it to this Mac instead.`);
      const above = Math.max(s?.bots?.find((b) => b.id === botId)?.epoch ?? 0, (this.o.epochOf?.(botId) ?? 0) + 1);
      // As it was last known on that server, where this Mac has a backup of it.
      await this.copies?.sure([botId]);
      if (await this.copies?.wake(botId, above)) return null;
      if (this.o.livesAt?.(botId) === undefined) throw new Error("There's no copy of that bot here to wake.");
      await this.o.move.own({ bots: [{ id: botId, above }] });
      return null;
    } finally {
      letGo();
    }
  }
  /** Where a bot that isn't awake here went or was made, once that server says it doesn't run it; undefined where it is in the list no more. `runs`: why not, where it does. */
  private async nowhere(botId: string, runs: (name: string, server: string) => string): Promise<BotServer | undefined> {
    const at = () => this.o.livesAt?.(botId) ?? this.copies?.madeOn(botId);
    const on = at();
    if (on === undefined) throw new Error("There's no copy of that bot here to wake.");
    if (this.underWay([botId])) throw new Error("A move of this bot is under way.");
    const s = this.find(on);
    if (!s) return undefined;
    if (this.letting.has(s.id)) throw new Error(`${s.name} is being forgotten already. Look again in a moment.`);
    await this.wake(s.id);
    const there = cleanBots(await this.rpcVia(s.id, "server.bots", {})).find((b) => b.id === botId);
    if (there) throw new Error(runs(there.name, s.name));
    if (at() !== on) throw new Error("That was settled meanwhile.");
    return s;
  }
  /** The backups of a bot that was made on a server and is nowhere any more, deleted by the person's press (api.ts bots.remove). False where this Mac knows of no such bot. */
  async removeBackup(botId: string): Promise<boolean> {
    if (this.copies?.madeOn(botId) === undefined) return false;
    const letGo = this.hold([botId]);
    try {
      await this.nowhere(botId, (name, server) => `${name} lives on ${server}. Delete it there instead.`);
      this.copies.drop([botId]);
      return true;
    } finally {
      letGo();
    }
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
      letGo: c<null>("move.letGo", 60_000),
      takes: c<MoveTakes>("move.takes"),
      carry: c<MoveCarry | null>("move.carry", 2 * 60_000),
      take: c<MoveTook>("move.take", 2 * 60_000),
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

  private underWay(botIds: string[], but?: MoveState) {
    return this.saved.moves.find((m) => m !== but && LIVE_STEPS.includes(m.step) && m.botIds.some((b) => botIds.includes(b)));
  }

  /** What a move would take, for the Move pop-up: asked of the engine the bots live on now. */
  async planMove(p: { botId?: unknown; serverId?: unknown; dir?: unknown; parts?: unknown }): Promise<MovePlan> {
    return (await this.planned(p)).plan;
  }
  /**
    The plan of a bot's going to a server as far as it can be told without waking or waiting for one: a server that rests or doesn't answer
    is judged by what it last said. For the page that says what a press would take (always-on.ts).
  */
  async glance(p: { botId: string; serverId: string }): Promise<MovePlan> {
    return (await this.planned({ ...p, dir: "to" }, "glance")).plan;
  }
  /**
    The plan, with what the press on Move does: `on`, what it switches on there, and `needs`, what must run there before a bot goes.
    `how`: a move nobody pressed (bySelf), which wakes no server and goes by nothing but its own word of now; or only a look (glance).
  */
  private async planned(p: { botId?: unknown; serverId?: unknown; dir?: unknown; parts?: unknown }, how?: "self" | "glance", /** The move this is asked for once more. */ of?: MoveState): Promise<Planned> {
    const got = await this.plans(p, how, of);
    const s = this.get(p.serverId);
    // What goes along beside the bundle (move-along.ts), once all else is known: `along` never reaches the window. One that can't be asked now is taken to
    // take it, by a glance alone: the move itself asks.
    const target: AlongSide = p.dir === "from" ? this.o.move : how === "glance" && !this.takes(s.id) ? TAKES_ALL : this.remote(s.id);
    const [from, to] = p.dir === "from" ? [s.name, this.macName()] : [this.macName(), s.name];
    return { ...got, ...(await settleAlong(got.plan, target, { from, to, lost: (e) => e instanceof Lost })) };
  }
  private async plans(p: { botId?: unknown; serverId?: unknown; dir?: unknown; parts?: unknown }, how?: "self" | "glance", but?: MoveState): Promise<Planned> {
    let uses: string | undefined;
    const of = (plan: MovePlan, on: string[] = [], needs: string[] = []) => ({ plan, on, needs, uses });
    const s = this.get(p?.serverId);
    if (typeof p.botId !== "string" || (p.dir !== "to" && p.dir !== "from")) throw new Error("That isn't a move Liner Code can make.");
    if (!how) await this.wake(s.id);
    const here = how !== "glance" || this.takes(s.id);
    if (p.dir === "from") {
      const { parts: said, ...plan } = (await this.rpcVia(s.id, "move.plan", { botId: p.botId, ...(p.parts === true ? { parts: true } : {}) }).catch((e: unknown) => {
        throw e instanceof Lost ? new Lost(`${e.message} If ${s.name} is gone for good, forget it in Where bots live.`) : e;
      })) as MovePlan;
      uses = usesOf(plan);
      const parts = p.parts === true ? cleanParts(said, plan.botIds) : undefined;
      if (parts) Object.assign(plan, { parts });
      const stays = cleanStays(plan.stays);
      if (stays) plan.stays = stays;
      else delete plan.stays;
      if (plan.passes !== true) delete plan.passes;
      // A bot this Mac holds live is newer here than any copy there (it was taken back): nothing of that copy comes back.
      const mine = plan.bots.find((b) => this.o.ownEpoch?.(b.id) !== undefined);
      if (mine) return of({ ...plan, can: false, why: `${mine.name} lives on ${this.macName()} already.` });
      // It comes back from the server it went to, whatever another says it has: adopt would refuse it with the bot held in between.
      const away = plan.bots.find((b) => (this.at(b.id) ?? s.id) !== s.id);
      return of(away ? { ...plan, can: false, why: `${away.name} lives on another computer of yours, not on ${s.name}.` } : this.nameHere(plan));
    }
    // With each bot whole for what it thinks with, which the pop-up itself has no use for.
    const { parts, ...plan } = await this.o.move.plan({ botId: p.botId, server: true, parts: true });
    uses = usesOf(plan);
    if (plan.can && here && !this.connected(s.id)) {
      if (how) throw new Lost(`${s.name} can't be reached right now.`);
      return of({ ...plan, can: false, why: `${s.name} can't be reached right now.` });
    }
    if (plan.can && here) {
      // A copy there that is awake would refuse this one with it held in between: an old one is told to hold first, a newer one is the person's to settle.
      await this.oneOwner(s, cleanBots(await this.rpcVia(s.id, "server.bots", {})));
      const t = s.twice?.find((x) => plan.botIds.includes(x.id));
      const name = plan.bots.find((b) => b.id === t?.id)?.name ?? "It";
      if (t) return of({ ...plan, can: false, why: t.kind === "newer" ? `A newer copy of ${name} runs on ${s.name}. Open ${name}'s chat to pick which one stays.` : `An old copy of ${name} still runs on ${s.name}. Update Liner Code there, then move it.` });
    }
    const going = this.underWay(plan.botIds, but);
    if (plan.can && going) return of({ ...plan, can: false, why: "A move of these bots is under way.", passes: true });
    const on: string[] = [];
    const needs: string[] = [];
    if (plan.can) {
      const tool = await this.toolsThere(s, plan, parts ?? [], how);
      if (tool.why) return of({ ...plan, can: false, why: tool.why });
      if (tool.signIn.length) Object.assign(plan, { signIn: tool.signIn });
      if (tool.on.length) Object.assign(plan, { gives: tool.on.map((id) => this.called(id)) });
      on.push(...tool.on);
      needs.push(...tool.needs);
      if (how && (on.length || needs.length) && this.shared.get(s.id)) return of({ ...plan, can: false, why: `Another Mac's bots on ${s.name} have keys of their own there, and this Mac's would take their place.` });
    }
    if (plan.can && here) {
      const taken = await this.nameThere(s, plan);
      if (taken !== undefined) return of({ ...plan, can: false, why: `You have a bot called ${taken} on ${s.name} already. Rename one of them first, then move.` });
    }
    // A server whose engine is older than skills and files would drop them: they stay here, and the person is told before the move.
    return of(plan.kit && !s.facts?.kit ? { ...plan, kitStays: true } : plan, on, needs);
  }
  /** Whether the Liner Code on a server is from before it could be given this: any key of the person's, or Liner Code Cli. */
  private tooOld(facts: ServerFacts, id: string) {
    return !facts.models || (id === LINER_CLI_PROVIDER && older(facts.version, VERSION));
  }
  /** An endpoint, Go or Liner Code Cli, as Settings calls it. */
  private called(id: string) {
    return id === GO_KEY ? "OpenCode Go" : id === LINER_CLI_PROVIDER ? LINER_CLI_LABEL : (this.o.may?.endpoints().find((e) => e.id === id)?.label ?? "that API endpoint");
  }

  /**
    Whether the server has the tools the moving bots think with, asked of it now: one that isn't installed there would leave its bot with
    nothing to answer with, while the copy here is held. One not signed in there, and with no key of its own, only keeps it waiting.
    One that thinks with an API endpoint or OpenCode Go takes that key along (`on`: the ones not switched on for the server yet), and so do
    the other models it may go on with (LocalMove.uses), though none of those is a reason to stay.
  */
  private async toolsThere(s: BotServer, plan: MovePlan, parts: MoveParts[], how?: "self" | "glance"): Promise<{ why?: string; signIn: NonNullable<MovePlan["signIn"]>; on: string[]; needs: string[] }> {
    let { facts, stale } = how === "glance" && !this.takes(s.id) ? { facts: s.facts, stale: true } : await this.facts({ id: s.id });
    const signIn: NonNullable<MovePlan["signIn"]> = [];
    const on = new Set<string>();
    const needs = new Set<string>();
    const no = (why: string) => ({ why, signIn, on: [], needs: [] });
    const may = this.mayOf(s);
    const uses = this.o.move.uses?.({ ids: plan.botIds }) ?? parts.map((x) => ({ id: x.id, agent: x.agent, also: [] }));
    const have = (id: string) => (id === LINER_CLI_PROVIDER ? true : id === GO_KEY ? Boolean(this.o.may?.go()) : Boolean(this.o.may?.endpoints().some((e) => e.id === id)) && !this.runsHere(id));
    const isOn = (id: string) => this.isOn(may, id);
    // What couldn't be fetched or listed there may have had no way out at the time: tried once more, now that a bot needs it.
    if (uses.some((u) => needsOf(u.agent).some((id) => failedThere(facts, id, isOn(id))))) {
      await this.give(s.id, true);
      ({ facts, stale } = await this.facts({ id: s.id }));
    }
    // Nobody is there to see that a bot arrived where it can't answer: without the server's word of now it doesn't go by itself.
    if (stale && how === "self") throw new Lost(`${s.name} can't be reached right now.`);
    if (how === "glance" && facts) stale = false;
    for (const b of plan.bots) {
      const u = uses.find((x) => x.id === b.id);
      const all = u ? needsOf(u.agent) : [];
      for (const need of all) {
        const label = this.called(need);
        if (!facts || this.tooOld(facts, need)) return no(`${b.name} thinks with ${label}, which the Liner Code on ${s.name} is too old for. Update it in Where bots live first, then move ${b.name}.`);
        if (this.runsHere(need)) return no(`${b.name} thinks with ${label}, which runs on this Mac itself, where a server can't reach it. Give it another model first, then move it.`);
        if (!have(need)) return no(need === GO_KEY ? `${b.name} thinks with OpenCode Go, and there's no Go key here to give ${s.name}. Paste yours in Settings › Agent tools first, then move it.` : `${b.name} thinks with an API endpoint that isn't in Settings any more. Give it another model first, then move it.`);
        const cant = failedThere(facts, need, isOn(need));
        if (cant) return no(cantRun(label, s.name, cant.detail));
        if (!isOn(need)) on.add(need);
        needs.add(need);
      }
      if (facts?.models) for (const x of u?.also ?? []) for (const id of needsOf(x)) if (have(id) && !isOn(id) && !this.tooOld(facts, id)) on.add(id);
      if (stale || all.length) continue;
      const provider = u?.agent.replace(/^@/, "").split(":")[0];
      const t = facts?.tools.find((x) => x.id === provider);
      if (t && !t.installed) return no(`${t.label} isn't on ${s.name} yet. Install it in Where bots live first, then move ${b.name}.`);
      if (t?.signedIn === false && !t.key) signIn.push({ bot: b.name, tool: t.label });
    }
    return { signIn, on: [...on], needs: [...needs] };
  }

  private isOn(may: ServerMayUse | undefined, id: string) {
    return id === GO_KEY ? may?.opencodeGo === true : id === LINER_CLI_PROVIDER ? may?.linerCli === true : may?.endpoints.includes(id) === true;
  }

  /** Why a move can't go on for want of what its bots think with: switched off since, or its server isn't in the list. */
  private switchedOff(m: MoveState, needs: string[]): string | undefined {
    const s = this.find(m.serverId);
    if (!s) return "That server isn't in Liner Code's list any more, so nothing moved.";
    const off = needs.find((id) => !this.isOn(this.mayOf(s), id));
    return off === undefined ? undefined : `${this.called(off)} was switched off for ${s.name}, so nothing moved.`;
  }
  /** Whether a move goes on once its server can run what its bots think with: it ends here where that can't be. */
  private async readied(m: MoveState, needs: string[]): Promise<boolean> {
    const why = await this.canThink(m, needs).catch((e: unknown) => `${words(e)} Nothing moved.`);
    if (!this.still(m, "prepare")) return false;
    if (why) this.failed(m, "prepare", why);
    return !why;
  }

  /** The moves that wait in canThink, each to look again at once: a switch changed, or the person kept its bots here. */
  private waiting = new Set<() => void>();
  private stir() {
    for (const go of [...this.waiting]) go();
  }
  /**
    Waits until a server says that what the moving bots think with can run there, as OpenCode is fetched there once the first key is switched
    on: a bot that arrived before it could only say so. A sentence why it can't: after `fetchMs`, as soon as the server says it won't (asked
    once to try again), or as one of them is switched off, or isn't taken there. Nothing is held meanwhile, so the person may end it (keepHere).
    A key its service turned away is no reason: it is no better here.
  */
  private async canThink(m: MoveState, needs: string[]): Promise<string | undefined> {
    const end = this.now() + this.waits.fetchMs;
    let tried = false;
    let missed = 0;
    for (;;) {
      const off = this.switchedOff(m, needs);
      if (off) return off;
      const s = this.get(m.serverId);
      await this.give(s.id);
      const { facts, stale } = await this.facts({ id: s.id });
      if (!this.still(m, "prepare")) return undefined;
      const there = needs.map((id) => ({ label: this.called(id), t: facts?.models?.find((x) => x.id === id) }));
      const no = stale ? undefined : there.find(({ t }) => t?.why === "failed");
      if (no && tried) return `${cantRun(no.label, s.name, no.t!.detail)} Nothing moved.`;
      if (no) {
        tried = true;
        await this.give(s.id, true);
        continue;
      }
      // Given on this very connection, and twice not there: whoever took it off, waiting won't bring it back.
      const gone = !stale && this.links.get(s.id)?.gave !== undefined ? there.find(({ t }) => !t) : undefined;
      if (gone && ++missed > 1) return `${s.name} doesn't have ${gone.label} any more, so nothing moved.`;
      if (!gone) missed = 0;
      const late = there.find(({ t }) => stale || !t || (t.why !== undefined && t.why !== "refused"));
      if (!late) return undefined;
      if (this.now() >= end) return `${s.name} is still getting ${late.label} ready, so nothing moved. Try again in a few minutes.`;
      await new Promise<void>((r) => {
        const go = () => (clearTimeout(timer), this.waiting.delete(go), r());
        const timer = setTimeout(go, this.waits.pollMs);
        this.waiting.add(go);
      });
      if (!this.still(m, "prepare")) return undefined;
    }
  }

  /** The name another bot on the server has already, asked of it before anything freezes. An engine too old for the question answers with the bots it lists. */
  private async nameThere(s: BotServer, plan: MovePlan): Promise<string | undefined> {
    const said = (n: unknown) => (typeof n === "string" && n ? cleanName(n, "that").slice(0, BOT_NAME_MAX) : undefined);
    try {
      return said(((await this.rpcVia(s.id, "move.taken", { bots: plan.bots.map((b) => ({ id: b.id, name: b.name })) })) as { name?: unknown } | null)?.name);
    } catch (e) {
      if (e instanceof Lost) throw e;
      const there = cleanBots(await this.rpcVia(s.id, "server.bots", {}));
      return there.find((x) => plan.bots.some((b) => b.id !== x.id && b.name.toLowerCase() === x.name.toLowerCase()))?.name;
    }
  }

  /** A bot whose name another one here has can't come: said before anything freezes, where adopt would refuse it with the bot held in between. */
  private nameHere(plan: MovePlan): MovePlan {
    const taken = plan.can ? plan.bots.map((b) => this.o.ownNamed?.(b.name, b.id)).find((n) => n !== undefined) : undefined;
    return taken === undefined ? plan : { ...plan, can: false, why: `You have a bot called ${taken} on ${this.macName()} already. Rename one of them first, then move.` };
  }

  /**
    Starts a move; it goes on by itself, step by step, each saved before it's taken (`server.move` events). Moves to the same computer
    go one after another, in the order they were started: two at once would each clone a project neither found there. One that waits for
    that computer to be ready for its bots' models (canThink) takes its place once it is. One that sticks or fails lets the next go on.
  */
  async move(p: { botId?: unknown; serverId?: unknown; dir?: unknown }): Promise<MoveState> {
    const m = this.starts(p, await this.planned(p));
    // One brought back stays once it is here (always-on.ts, as the move ends): it may still be kept there.
    if (m.dir === "to") this.byHand?.(m.botIds, "there");
    return m;
  }
  /**
    A move nobody pressed (always-on.ts): the person's own in every rule, but that no server is woken for it, and `no` has the last word on
    its plan right before it begins. What `no` answers is given back then, and nothing moved.
  */
  async bySelf<T>(p: { botId: string; serverId: string; dir: "to" | "from" }, no: (plan: MovePlan, /** Asked again right before the bots are held: the move is this very one. */ begun?: true) => T | undefined): Promise<{ move: MoveState } | { no: T }> {
    // The last word on it stands here too: chats and keys leave this Mac by themselves only for a computer the person was told of.
    if (p.dir === "to" && !this.get(p.serverId).told) throw new Error(`Nobody was told yet that bots go to ${this.get(p.serverId).name} by themselves.`);
    const got = await this.planned(p, "self");
    const why = no(got.plan);
    if (why !== undefined) return { no: why };
    const move = this.starts(p, got, true);
    Object.assign(this.begun.get(move.id)!, { no: (plan: MovePlan) => ((x) => (x === undefined ? undefined : ((x as { why?: string } | null)?.why ?? "It stays where it is after all, so nothing moved.")))(no(plan, true)) });
    return { move };
  }
  private starts(p: { botId?: unknown; serverId?: unknown; dir?: unknown }, { plan, on, needs, along, uses }: Planned, byItself = false): MoveState {
    const s = this.get(p.serverId);
    if (this.letting.has(s.id)) throw new Error(`${s.name} is being forgotten, so nothing moved.`);
    if (!plan.can) throw new Error(plan.why ?? "These bots can't move now.");
    const botIds = plan.botIds.length ? plan.botIds : [String(p.botId)];
    if (this.underWay(botIds)) throw new Error("A move of these bots is under way.");
    // The pop-up said which keys go with them (MovePlan.gives): this press switches them on there. For one that goes by itself, BotServer.told is that press.
    const keep = byItself && s.told !== undefined && (on.length > 0 || needs.length > 0) && this.mayKeep(s);
    if (on.length) this.switchOn(s, on, keep);
    // On there already, by a move the person pressed: this bot has to think with it after a restart there too.
    else if (keep) this.allow(s, { keepKeys: true });
    const now = this.now();
    const m: MoveState = { id: `mv_${randomBytes(6).toString("hex")}`, serverId: s.id, dir: p.dir as "to" | "from", botId: String(p.botId), botIds, groupIds: plan.groupIds ?? [], bots: plan.bots, ...(byItself ? { byItself } : {}), ...(along ? { along } : {}), step: "prepare", createdAt: now, updatedAt: now };
    this.saved.moves.push(m);
    try {
      this.put(m);
    } catch (e) {
      // Not on the disk, it never began: left here, it would stand in every other's way.
      this.saved.moves = this.saved.moves.filter((x) => x !== m);
      throw e;
    }
    this.begun.set(m.id, { uses, needs });
    const to = m.dir === "to" ? s.id : "mac";
    const line = () => void this.lines.set(to, (this.lines.get(to) ?? Promise.resolve()).then(() => this.drive(m.id, plan.projects ?? [], needs)));
    // What it waits for there first, outside the line: another's bot that needs none of it would wait those minutes for nothing.
    if (needs.length) void this.readied(m, needs).then((ready) => ready && line(), (e: unknown) => this.fell(m, e));
    else line();
    return structuredClone(m);
  }

  /** The moves that began since this engine started, until they end or their bots are held: what each was planned with, and what has the last word on one that goes by itself (bySelf). */
  private begun = new Map<string, { uses?: string; needs: string[]; no?: (plan: MovePlan) => string | undefined }>();
  /**
    Whether a move is still what it was planned to be, asked right before its bots are held: getting a project or a model ready there may have
    taken minutes, and Telegram, another model or a check may have come since. Why it isn't, in words, and nothing is held yet; else what its source is held to (BotMove.out).
  */
  private async asPlanned(m: MoveState): Promise<{ no: string } | { uses?: string }> {
    const was = this.begun.get(m.id);
    const got = await this.planned({ botId: m.botId, serverId: m.serverId, dir: m.dir }, "self", m);
    if (!got.plan.can) return { no: got.plan.why ?? "They can't move now." };
    const last = was?.no?.(got.plan);
    if (last !== undefined) return { no: last };
    // The key of the apps may have come there with a bot before this one: that changes how it goes along, not whether.
    const along = (a?: MoveTakes) => JSON.stringify([a?.telegram ?? [], Boolean(a?.apps)]);
    if (got.on.length || along(got.along) !== along(m.along) || (was && (was.uses !== got.uses || JSON.stringify(was.needs) !== JSON.stringify(got.needs)))) return { no: `What ${(m.bots ?? []).map((b) => b.name).join(", ") || "it"} uses changed since the move was planned, so nothing moved.` };
    if (got.along) m.along = got.along;
    return { uses: got.uses };
  }

  /** A move saved and told, before the step it now names is taken. */
  private put(m: MoveState) {
    if (["done", "failed", "forced"].includes(m.step)) this.begun.delete(m.id);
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
  /** As the engine starts: what a move that is over left here, whole or half written (a crash, an older Liner Code): its bots' chats and memory, which nothing reads or removes any more. */
  private sweepBundles() {
    const kept = new Set(this.saved.moves.filter((m) => LIVE_STEPS.includes(m.step)).map((m) => `${m.id}.json`));
    const dir = join(this.dir, "moves");
    try {
      for (const f of existsSync(dir) ? readdirSync(dir) : []) if (/^mv_[a-f0-9]{12}\.json/.test(f) && !kept.has(f)) rmSync(join(dir, f), { force: true });
    } catch (e) {
      this.log(`bundles: ${words(e)}`);
    }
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
    if (e instanceof Lost) m.unanswered = true;
    else delete m.unanswered;
    this.put(m);
  }
  private failed(m: MoveState, at: MoveStep, error: string) {
    m.step = "failed";
    delete m.unanswered;
    m.at = at;
    m.error = error;
    this.put(m);
    rmSync(this.bundleFile(m.id), { force: true });
  }

  /** A move driven from the step it names to done, or until a step's answer is lost (stuck) or it is refused before anything froze (failed). */
  private async drive(id: string, projects: MoveProject[] = [], needs: string[] = []) {
    if (this.driving.has(id)) return;
    this.driving.add(id);
    try {
      await this.steps(id, projects, needs);
    } finally {
      this.driving.delete(id);
    }
  }

  /**
    One hand on a move at a time: its own steps, Try again, Keep it here and Take it back anyway each wait on the other computer in the
    middle, and two of them at once would undo a move on one side while the other finishes it, with the bot awake on both.
  */
  private async claim<T>(id: string, work: () => Promise<T>): Promise<T> {
    if (this.driving.has(id)) throw new Error("That move is being settled already. Look again in a moment.");
    this.driving.add(id);
    try {
      return await work();
    } finally {
      this.driving.delete(id);
    }
  }

  /** Whether the source of a move runs its bots, awake and held by nothing: all of them, none, or only some. */
  private async sourceRuns(m: MoveState): Promise<"all" | "none" | "some" | undefined> {
    const source = m.dir === "to" ? this.o.move : this.remote(m.serverId);
    // Held for this very move after all: nothing to conclude.
    const h = await source.holds({ moveId: m.id });
    if (h?.state) return undefined;
    const awake = m.dir === "to" ? m.botIds.filter((id) => this.o.ownEpoch?.(id) !== undefined) : cleanBots(await this.rpcVia(m.serverId, "server.bots", {})).map((b) => b.id);
    const n = m.botIds.filter((id) => awake.includes(id)).length;
    return n === m.botIds.length ? "all" : n ? "some" : "none";
  }

  /** Whether a move is still where it was before a wait: anything else since is another hand's, and nothing more is done to it here. */
  private still(m: MoveState, step: MoveStep) {
    return m.step === step && this.saved.moves.includes(m) && !this.quitting;
  }

  /** The steps themselves, for the one that holds the move's claim. */
  private async steps(id: string, projects: MoveProject[], needs: string[] = []) {
    try {
      const m = this.moveOf(id);
      const { source, target } = this.sides(m);
      const to = { id: target.id, name: target.name };
      const from = { id: source.id, name: source.name };
      if (m.step === "prepare") {
        // Ready as it took its place in the line, which may be a while ago.
        const off = this.switchedOff(m, needs);
        if (off) return this.failed(m, "prepare", off);
        try {
          const r = await target.side.prepare({ projects });
          if (!this.still(m, "prepare")) return;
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
        let uses: string | undefined;
        try {
          // Held for this move already, its answer lost or this engine started again since: it only gives its bundle once more.
          if (!(await source.side.holds({ moveId: m.id }))?.state) {
            // From before this engine started: what it was planned with isn't known any more, and nothing is held yet.
            if (!this.begun.has(m.id)) return this.failed(m, "freeze", "Liner Code stopped before anything was held. Nothing moved.");
            const now = await this.asPlanned(m).catch((e: unknown) => ({ no: `${words(e)} Nothing moved.` }));
            if (!this.still(m, "freeze")) return;
            if ("no" in now) return this.failed(m, "freeze", now.no);
            uses = now.uses;
          }
        } catch (e) {
          return this.stuck(m, "freeze", e);
        }
        try {
          const bundle = await source.side.out({ moveId: m.id, botIds: m.botIds, to, ...(m.dir === "to" ? { server: true as const } : {}), ...(uses === undefined ? {} : { uses }) });
          if (!this.still(m, "freeze")) return;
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
        if (!this.still(m, "adopt")) return;
        m.step = "confirm";
        this.put(m);
      }
      if (m.step === "confirm") {
        // What goes beside the bundle first (move-along.ts): it holds a token and customers' words, so it passes through here and is kept nowhere.
        let took: MoveTook | undefined;
        if (m.along) {
          let h: Awaited<ReturnType<typeof handOver>>;
          try {
            h = await handOver(m.id, m.along, source.side, target.side, (e) => e instanceof Lost);
          } catch (e) {
            return this.stuck(m, "confirm", e);
          }
          if (!this.still(m, "confirm")) return;
          if (h.no) {
            // Refused in so many words, and nothing is awake there: the copies there go, and the bots wake where they were, with all they use.
            try {
              await target.side.letGo({ moveId: m.id });
              await source.side.keep({ moveId: m.id });
            } catch (g) {
              return this.stuck(m, "confirm", g);
            }
            return this.failed(m, "confirm", `Kept on ${source.name}: ${h.no}`);
          }
          took = h.took;
        }
        try {
          await source.side.gone({ moveId: m.id, ...(took ? { took, ...(m.dir === "to" ? { hold: true as const } : {}) } : {}) });
        } catch (e) {
          if (e instanceof Lost) return this.stuck(m, "confirm", e);
          // It holds nothing for this move. Where it runs them again they were kept there, and the copies the target took in go; where it
          // doesn't have them at all, those are the only ones, and they wake.
          const runs = await this.sourceRuns(m).catch(() => undefined);
          if (runs === undefined || runs === "some") return this.stuck(m, "confirm", e);
          if (runs === "all") {
            try {
              await target.side.letGo({ moveId: m.id });
            } catch (g) {
              return this.stuck(m, "confirm", g);
            }
            return this.failed(m, "confirm", `Kept on ${source.name}.`);
          }
        }
        if (!this.still(m, "confirm")) return;
        m.step = "live";
        this.put(m);
      }
      // The last step: the target wakes the bots only now that the source let them go, so a target that never hears it runs nothing.
      if (m.step === "live") {
        try {
          // Paused here meanwhile: that server hears it before the bots wake there, and hears the end of it with the others (bot-pause.ts told).
          if (m.dir === "to" && this.o.move.paused?.())
            await this.rpcVia(m.serverId, "bots.pauseAll", { on: true }).catch((e: unknown) => {
              if (e instanceof Lost) throw e;
              this.log(`${target.name}: it wouldn't pause its bots: ${words(e)}`);
            });
          await target.side.live({ moveId: m.id, name: target.name });
        } catch (e) {
          return this.stuck(m, "live", e);
        }
        // Awake there: only now does this Mac let go of what went along, so a server that died before that leaves all of it here.
        if (m.dir === "to") await this.o.move.handed?.({ moveId: m.id });
        if (!this.still(m, "live")) return;
        m.step = "done";
        delete m.at;
        delete m.error;
        delete m.unanswered;
        this.put(m);
        rmSync(this.bundleFile(m.id), { force: true });
      }
    } catch (e) {
      this.log(`move ${id}: ${words(e)}`);
      const m = this.saved.moves.find((x) => x.id === id);
      if (m) this.fell(m, e);
    }
  }
  /**
    A step stopped for something of this Mac's own, a full disk most of all: as with an answer that was lost, it goes on from there once the
    server answers next. Known here and told even where that can't be written down either; the disk has the step before it, which is done again.
  */
  private fell(m: MoveState, e: unknown) {
    if (m.step === "prepare") Object.assign(m, { at: m.step, step: "failed", error: `${words(e)} Nothing moved.` });
    else if (LIVE_STEPS.includes(m.step) && m.step !== "stuck") Object.assign(m, { at: m.step, step: "stuck", unanswered: true, error: words(e) });
    try {
      this.put(m);
    } catch {
      this.o.emit({ type: "server.move", move: structuredClone(m) });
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
        .filter((m) => m.step === "freeze" || m.step === "adopt" || m.step === "confirm" || m.step === "live" || (m.step === "stuck" && m.keeping))
        .map(async (m) => {
          if (m.keeping) return void ((await this.whenConnected(m.serverId, this.waits.upMs)) && (await this.claim(m.id, () => this.keepIt(m)).catch((e: unknown) => this.log(`move ${m.id}: ${words(e)}`))));
          if (!this.find(m.serverId)) return this.stuck(m, m.step, new Error("That server isn't in the list any more."));
          if (!(await this.whenConnected(m.serverId, this.waits.upMs))) return this.stuck(m, m.step, new Lost(`${this.get(m.serverId).name} can't be reached right now.`));
          await this.drive(m.id);
        }),
    );
  }

  /** Try again: a stuck move repeats the step that stuck, with the same id. */
  async retryMove(p: { id?: unknown }): Promise<MoveState> {
    const m = this.moveOf(p?.id);
    return this.claim(m.id, async () => {
      if (m.step !== "stuck" || !m.at) throw new Error("That move isn't waiting to be tried again.");
      await this.wake(m.serverId);
      if (m.keeping) return this.finishKeep(m);
      m.step = m.at;
      delete m.error;
      delete m.unanswered;
      delete m.keepAsked;
      this.put(m);
      await this.steps(m.id, []);
      return structuredClone(this.moveOf(m.id));
    });
  }

  /** A move that nobody's press began, ended while nothing is held for it yet (always-on.ts set): no word of the person's on where its bots are to live. */
  callOff(id: string) {
    const m = this.moveOf(id);
    if (m.step !== "prepare") return;
    this.failed(m, "prepare", `Kept on ${this.sides(m).source.name}.`);
    this.stir();
  }
  /**
    Keep it here: a stuck move undone, only once the target says it doesn't hold the bots; then the source unfreezes them.
    Refused while the target can't be asked. One still getting ready (its projects, or what its bots think with, canThink) just ends:
    nothing is held yet, and its steps go no further once it isn't at `prepare` any more (still).
  */
  async keepHere(p: { id?: unknown }): Promise<MoveState> {
    const m = this.moveOf(p?.id);
    if (m.step === "prepare") {
      this.kept(m);
      this.failed(m, "prepare", `Kept on ${this.sides(m).source.name}.`);
      this.stir();
      return structuredClone(m);
    }
    // Their word from here on, also where the engine was at it by itself.
    delete m.undoing;
    return this.claim(m.id, () => this.keepIt(m));
  }
  /** Kept where they were by the person's own word (always-on.ts). */
  private kept(m: MoveState) {
    m.kept = true;
    this.byHand?.(m.botIds, m.dir === "to" ? "here" : "there");
  }
  private async keepIt(m: MoveState): Promise<MoveState> {
    if (m.step !== "stuck") throw new Error("Only a move that stuck can be kept where it was.");
    // Let go of here already, and maybe awake there: it goes on by itself, and Keep it here would only stand in its way.
    if (m.at === "live" && m.dir === "to") throw new Error(`${this.sides(m).target.name} may have ${m.botIds.length === 1 ? "it" : "them"} awake already, so the move goes on as soon as it answers.`);
    await this.wake(m.serverId);
    if (m.keeping) return this.finishKeep(m);
    const { target } = this.sides(m);
    let h: { holds: boolean };
    try {
      h = await target.side.holds({ moveId: m.id });
    } catch (e) {
      // They want it kept: it doesn't go on by itself once that computer answers, also after a restart, and is kept if that says it doesn't have them (settles).
      if (this.still(m, "stuck")) {
        m.keepAsked = true;
        this.put(m);
      }
      throw new Error(e instanceof Lost ? `${target.name} can't be reached, so Liner Code can't tell whether it took the bots. Try again once it answers.` : `${target.name} couldn't say whether it took the bots: ${words(e)}`);
    }
    if (!this.still(m, "stuck")) throw new Error("That move was settled meanwhile.");
    if (h?.holds) throw new Error(`${target.name} has the bots already. Press Try again to finish the move.`);
    // Saved before the source is told: it may do it and its answer not come, and the move can't go on once it has.
    m.keeping = true;
    this.put(m);
    return this.finishKeep(m);
  }

  /** The source told to wake what it held, again if its answer was lost (it does nothing twice), and the move ended as kept. `why`: what it was undone for, where that is known. */
  private async finishKeep(m: MoveState, why?: string): Promise<MoveState> {
    const { source, target } = this.sides(m);
    try {
      await source.side.keep({ moveId: m.id });
      // A source that lost them (set up afresh, put back from before they were made) keeps nothing, and what this Mac was given of them stays.
      if (m.dir === "from" && this.bundleOf(m.id) && (await this.sourceRuns(m)) === "none") throw new Error(`${source.name} doesn't have ${(m.bots ?? []).map((b) => b.name).join(", ") || "them"} any more. Try again takes in what it gave this Mac.`);
    } catch (e) {
      if (e instanceof Lost) {
        this.stuck(m, m.at ?? "freeze", new Lost(`${source.name} hasn't said yet that it kept ${m.botIds.length === 1 ? "it" : "them"}.`));
        throw new Error(`${source.name} can't be reached to wake the bots again. Try again once it answers.`);
      }
      delete m.keeping;
      delete m.undoing;
      this.stuck(m, m.at ?? "freeze", e);
      throw new Error(words(e));
    }
    delete m.keeping;
    if (!m.undoing) this.kept(m);
    delete m.undoing;
    this.failed(m, m.at ?? "stuck", why ?? `Kept on ${source.name}: ${target.name} never took the bots.`);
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
    const r = await this.claim(m.id, () => this.takeIt(m));
    this.byHand?.(m.botIds, "here");
    return r;
  }
  private async takeIt(m: MoveState): Promise<MoveState> {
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
    if (!this.still(m, "stuck")) throw new Error("That move was settled meanwhile.");
    if (answers) throw new Error(`${s.name} answers again. Press Try again to finish the move.`);
    const bundle = this.bundleOf(m.id);
    if (!bundle) throw new Error("There is nothing here to take back yet.");
    await this.o.move.reclaim({ moveId: m.id, bundle, projects: m.projects ?? {}, from });
    return this.forced(m, `Taken back without ${s.name}: while it still runs there, they run on both until it answers again.`);
  }

  /** A move taken back: marked forced, and its server owes a disown, saved before anything else is asked of it. */
  private forced(m: MoveState, why: string) {
    m.step = "forced";
    delete m.keeping;
    delete m.unanswered;
    m.error = why;
    if (!this.saved.disown.some((d) => d.moveId === m.id)) this.saved.disown.push({ moveId: m.id, serverId: m.serverId });
    this.put(m);
    // Taken in here by now: the file with their chats and memory is nobody's any more.
    rmSync(this.bundleFile(m.id), { force: true });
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
        const ids = this.saved.moves.find((m) => m.id === d.moveId)?.botIds ?? [];
        const bots = ids.flatMap((id) => ((epoch) => (epoch === undefined ? [] : [{ id, epoch }]))(this.o.ownEpoch?.(id)));
        await this.rpcVia(serverId, "move.disown", { moveId: d.moveId, to: { id: "mac", name: this.macName() }, bots, telegram: this.o.move.telegramHere?.({ ids }) ?? [] });
        this.saved.disown = this.saved.disown.filter((x) => x.moveId !== d.moveId);
        this.save();
        this.log(`${this.find(serverId)?.name ?? serverId}: froze the bots of move ${d.moveId}, taken back to this Mac.`);
      } catch {
        // asked again the next time it answers
      }
    }
  }
}
