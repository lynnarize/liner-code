/*
  Environments added over SSH (contracts/src/computers.ts SshRun, SshVia): the person picks a server from their SSH config
  and Liner Code sets Liner headless up there and pairs it, with no code to type, no port opened on the server and no public
  address on this Mac.

  The pairing and the protocol are a paired computer's (computers.ts): the server's headless still starts every call. It
  reaches this Mac through an SSH reverse tunnel this Mac keeps open (`ssh -N -R <socket>:127.0.0.1:<door>`), to a door of
  its own here: a listener on 127.0.0.1 that serves only COMPUTERS_PATH, answers only a Host of 127.0.0.1 or localhost and
  turns away anything that carries an Origin (a browser page is never its caller). It runs only while an SSH environment
  exists or a run is going, so the person's Liner MCP listener is never turned on for this.

  The tunnel's far end is a Unix socket, ~/.liner-headless/mac.sock, never a TCP port: any account on the server may bind a
  free port on its 127.0.0.1 while the tunnel is down and so pose as this Mac, but only the person's own account can enter
  that folder, which is checked to be theirs and 0700 (and their home not writable by others) before every tunnel. sshd
  makes the socket 0600 by default, and it doesn't replace a socket file left from a tunnel that dropped (StreamLocalBindUnlink
  is the server's own setting; the client's says nothing to it), so the stale one is removed first, in the same check.

  Every ssh is spawned with an argument array, never through a shell here, with BatchMode (no password, no question) and
  the target after `--`, checked to be an alias or user@host first. A host key is never accepted here: an unknown one stops
  the run with the line for the person to run once themselves. What runs there goes over stdin to `sh -s`, and nothing the
  person typed is put in it: only values made here (the pairing code, a checksum, the version), each quoted.
*/
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { basename, dirname, isAbsolute, join } from "node:path";
import type { Thread } from "../../contracts/src/index.ts";
import { COMPUTERS_PATH, SSH_STEPS, type Computer, type SshHost, type SshLink, type SshProblem, type SshProblemKind, type SshRun, type SshStepKey, type SshVia } from "../../contracts/src/computers.ts";
import type { Computers } from "./computers.ts";
import { EnvReach } from "./env-reach.ts";
import { cleanName } from "./mcp-apps.ts";
import { titleFrom } from "./memory.ts";
import { originOf } from "./outside-tools.ts";
import type { Store } from "./store.ts";
import { VERSION } from "./version.ts";

/** How long a run is kept to be read after it ends. */
export const RUN_KEPT_MS = 5 * 60_000;
/** How long a run waits for the computer it paired to call in through the tunnel. */
const HEARD_MS = 30_000;
/** A computer heard from within this reads as awake (computers.ts startFor uses the same). */
const AWAKE_MS = 120_000;
/** How long a forgotten environment's tunnel stays, so it hears it was forgotten and drops its keys. */
export const FORGET_HOLD_MS = 20_000;

/**
  The Node fetched into Liner Code's own folder on a server that has none new enough, when the person presses Fetch Node:
  the official build from nodejs.org, checked there against these SHA-256s before it is unpacked. Taken from
  https://nodejs.org/dist/v24.24.0/SHASUMS256.txt (the newest 24.x when this was written).
*/
export const NODE_VERSION = "24.24.0";
export const NODE_SHA256: Record<string, string> = {
  "linux-x64": "dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937",
  "linux-arm64": "b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8",
  "darwin-arm64": "a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14",
  "darwin-x64": "584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272",
};
const NODE_DIST = "https://nodejs.org/dist";
/** The Node the headless package asks for (scripts/headless-pack.ts engines). */
const NODE_MAJOR = 24;

/** A target ssh is given: an alias or user@host, of letters, digits and . _ - @ : [ ], never starting with "-". */
export function okTarget(t: unknown): t is string {
  return typeof t === "string" && /^[A-Za-z0-9._@:[\]-]{1,255}$/.test(t) && !t.startsWith("-");
}

/** The options every ssh here starts with, and the target after `--`, so it is never read as an option. */
export function sshArgs(target: string, remote: string[], before: string[] = []): string[] {
  if (!okTarget(target)) throw new Error("That isn't a server name Liner Code can give ssh.");
  return [...before, "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "RequestTTY=no", "--", target, ...remote];
}

/**
  Computers reached another way than through the person's own SSH config (instabox/boxes.ts): each has a target of its own that no ssh
  is given, and this says what ssh gets in its place. One of them may be asleep, and nothing here may wake it: `args` and `carry` fail
  with why, in words, and a line that ended is not tried again by itself; whoever owns it opens it when there is something to do.
*/
export type SshRoute = {
  owns(target: string): boolean;
  /** What the person calls it, for every sentence here. */
  nameOf(target: string): string;
  /** ssh's arguments up to and including the destination. */
  args(target: string): Promise<string[]>;
  /** The line to it: a socket here that reaches one there ("to"), or a socket there that reaches a port here ("from"). */
  carry(target: string, o: { way: "to"; here: string; far: string } | { way: "from"; here: number; far: string }): Promise<ChildProcess>;
  /** A line to it ended, or couldn't be made. */
  down(target: string): void;
  /** Why it has no line now though nothing is wrong, in words. */
  resting(target: string): string | undefined;
  /** Woken and kept awake, with nothing else of Liner Code's done to it, until what this gives is called: for an update of what runs there. */
  hold?(target: string): Promise<() => Promise<void>>;
};
/**
  Servers added with an address and a password (vps/): SSH computers like any other, whose lines are kept and tried again by themselves, but
  reached with a config, a key and known hosts of Liner Code's own. `args` are what ssh gets in front for a target of theirs, undefined for any other.
*/
export type OwnWay = { args(target: string): string[] | undefined; /** Forgotten, and nothing more goes to it for that: what was kept to reach it may go. */ left?(target: string): void; /** Why a target of theirs can't be reached, in words, where how to is lost. It is then not given to the person's own SSH config either. */ lost?(target: string): string | undefined };
/** Why an ssh call to one of those failed. Nothing in ~/.ssh has a part in it, so no line to run in a terminal would put it right. */
export function ownProblem(target: string, r: { code: number; stderr: string; missing?: boolean; timedOut?: boolean; why?: string }): SshProblem {
  if (r.why) return { kind: "other", message: r.why };
  const name = target.slice(target.lastIndexOf("@") + 1);
  const p = problemOf(name, r);
  if (p.kind === "host-key") return { kind: "host-key", message: `${name}'s fingerprint isn't the one you said yes to, so Liner Code doesn't connect to it. If nobody set that server up afresh, don't go on. If you did, forget it here and add it again.` };
  if (p.kind === "key") return { kind: "key", message: `${name} doesn't take Liner Code's key any more. Forget it here, then add it again.` };
  return { kind: p.kind, message: p.message };
}
/** Why an ssh call to one of those reached another way (SshRoute) failed. The person has no key, fingerprint or line in a terminal to put right there. */
export function routeProblem(name: string, r: { code: number; stderr: string; missing?: boolean; timedOut?: boolean; why?: string }): SshProblem {
  if (r.why) return { kind: "unreachable", message: r.why };
  const p = problemOf(name, r);
  return p.kind === "host-key" || p.kind === "key" ? { kind: "unreachable", message: `${name} didn't let Liner Code in over SSH. Try again in a moment.` } : { kind: p.kind, message: p.message };
}

/** A value in single quotes for sh: nothing in it is read by the shell. */
export const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
/** A target as a line for the person to paste in a terminal: quoted when it has anything a shell reads ([ ] in zsh). */
export const pasteable = (t: string) => (/^[A-Za-z0-9._@:-]+$/.test(t) ? t : shq(t));

/** Where the tunnel ends on the server: a socket in Liner's own folder there. */
export const SOCKET = ".liner-headless/mac.sock";
/**
  The socket's absolute path on a server whose $HOME is `home` (from the probe): a plain absolute path, short enough for a
  socket (104 bytes on macOS), or undefined. It goes into ssh's -R argument here, so it is checked as any argument.
*/
export function socketOf(home: string | undefined): string | undefined {
  if (!home || !/^\/[A-Za-z0-9._\/-]*$/.test(home) || /(^|\/)\.\.?(\/|$)/.test(home) || home.includes("//")) return undefined;
  const path = `${home.replace(/\/+$/, "")}/${SOCKET}`;
  return path.length <= 100 ? path : undefined;
}

/* ---------------------------------------------------------------- the SSH config */

/** Names Liner never reads, even when an Include names them: keys and the hosts this Mac knows. */
const SECRET = /^(id_|known_hosts|authorized_keys)|\.pub$|\.pem$|\.key$/;

/** A config line's words: split on blanks, double quotes keep one word together. */
function wordsOf(s: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  for (let m = re.exec(s); m; m = re.exec(s)) out.push(m[1] ?? m[2]);
  return out;
}

/** The files an Include names: ~ is the home, a relative name is under ~/.ssh, and * and ? are read in the last part only. */
function included(word: string, home: string): string[] {
  const sshDir = join(home, ".ssh");
  const path = word.startsWith("~/") ? join(home, word.slice(2)) : isAbsolute(word) ? word : join(sshDir, word);
  const dir = dirname(path);
  const name = basename(path);
  if (/[*?]/.test(dir)) return [];
  if (!/[*?]/.test(name)) return SECRET.test(name) ? [] : [path];
  const re = new RegExp(`^${name.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`);
  try {
    return readdirSync(dir).filter((f) => re.test(f) && !SECRET.test(f) && !f.startsWith(".")).sort().map((f) => join(dir, f));
  } catch {
    return [];
  }
}

/**
  The hosts the person's ~/.ssh/config names, for the Add environment list: each `Host` that is a plain name (patterns with
  *, ? or ! are left out), with its User, HostName and Port, the first value given winning as it does for ssh. Includes are
  followed. Keys and known_hosts are never read. A missing file is an empty list.
*/
export function sshHosts(home: string): SshHost[] {
  const out = new Map<string, SshHost>();
  let files = 0;
  const read = (file: string, depth: number, outer: string[]): string[] => {
    let current = outer;
    if (depth > 16 || files >= 64) return current;
    let text: string;
    try {
      const st = statSync(file);
      if (!st.isFile() || st.size > 1024 * 1024) return current;
      text = readFileSync(file, "utf8");
    } catch {
      return current;
    }
    files++;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const m = /^([A-Za-z]+)(?:\s*=\s*|\s+)(.*)$/.exec(line);
      if (!m) continue;
      const key = m[1].toLowerCase();
      const words = wordsOf(m[2]);
      if (key === "include") {
        // An Include inside a Host block counts for that block, as in ssh; the block is in force again after it.
        for (const w of words) for (const f of included(w, home)) read(f, depth + 1, current);
        continue;
      }
      if (key === "host") {
        current = words.filter((w) => !/[*?!]/.test(w) && okTarget(w));
        for (const a of current) if (!out.has(a)) out.set(a, { alias: a });
        continue;
      }
      if (key === "match") {
        current = [];
        continue;
      }
      const v = words[0];
      if (!v) continue;
      for (const a of current) {
        const h = out.get(a)!;
        if (key === "user" && h.user === undefined) h.user = v.slice(0, 100);
        if (key === "hostname" && h.hostname === undefined) h.hostname = v.slice(0, 255);
        if (key === "port" && h.port === undefined && /^\d{1,5}$/.test(v) && Number(v) > 0 && Number(v) < 65536) h.port = Number(v);
      }
    }
    return outer;
  };
  read(join(home, ".ssh", "config"), 0, []);
  return [...out.values()];
}

/* ---------------------------------------------------------------- what ssh said */

/** The last line of ssh's stderr worth showing: no "Permanently added" notices, no banners, cut to 200 characters. */
export function lastLine(stderr: string): string {
  const lines = stderr.replace(/\r/g, "").split("\n").map((l) => l.replace(/[\u0000-\u001f\u007f]/g, " ").trim()).filter((l) => l && !/^Warning: Permanently added/i.test(l) && !/^\*+/.test(l) && !/^@+/.test(l));
  return (lines.at(-1) ?? "").slice(0, 200);
}

/** Why an ssh call failed, from its exit and stderr, as the dialog words it. */
export function problemOf(target: string, r: { code: number; stderr: string; missing?: boolean; timedOut?: boolean }): SshProblem {
  if (r.missing) return { kind: "other", message: "There's no ssh on this Mac's PATH." };
  const err = r.stderr;
  const last = lastLine(err);
  const tail = last ? `: ${last}` : ".";
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED|Host key for .* has changed/i.test(err)) return { kind: "host-key", message: `${target}'s fingerprint has changed since this Mac last connected. If nobody changed that server, don't go on. Run this in Terminal to see the details.`, command: `ssh ${pasteable(target)}` };
  if (/Host key verification failed|No (\S+ )?host key is known|authenticity of host/i.test(err)) return { kind: "host-key", message: `This Mac hasn't checked ${target}'s fingerprint yet. Run this once in Terminal, answer yes if the fingerprint is right, then try again.`, command: `ssh ${pasteable(target)}` };
  if (/Permission denied \(|Too many authentication failures/i.test(err)) return { kind: "key", message: `${target} didn't take your SSH keys. Copy your key there once, then try again.`, command: `ssh-copy-id ${pasteable(target)}` };
  if (/Could not resolve hostname|Name or service not known|nodename nor servname|Connection refused|Connection timed out|Operation timed out|No route to host|Network is unreachable|Connection closed by|Connection to \S+ closed|Connection reset|kex_exchange_identification/i.test(err)) return { kind: "unreachable", message: `${target} didn't answer${tail}` };
  if (r.timedOut) return { kind: "unreachable", message: `${target} stopped answering.` };
  return { kind: "other", message: `ssh to ${target} failed${tail}` };
}

/** `LINER key=value` lines a script printed, as a record. Values are the server's words: control characters out, each short. */
export function saidOf(stdout: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of stdout.split("\n")) {
    const m = /^LINER ([a-z]+)=(.*)$/.exec(line.replace(/\r$/, ""));
    if (m && !(m[1] in out)) out[m[1]] = m[2].replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").trim().slice(0, 120);
  }
  return out;
}
/** The last line of `out` that is a JSON object, as the `liner` commands print with --json. */
function jsonOf(out: string): Record<string, unknown> | undefined {
  for (const line of out.split("\n").reverse()) {
    const t = line.trim();
    if (!t.startsWith("{")) continue;
    try {
      const v = JSON.parse(t) as unknown;
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      // not this line
    }
  }
  return undefined;
}

/** "v24.11.1" as [24, 11]; undefined for anything else. */
const versionOf = (v: string | undefined) => {
  const m = /^v?(\d+)\.(\d+)/.exec(v ?? "");
  return m ? [Number(m[1]), Number(m[2])] : undefined;
};
const newEnough = (v: string | undefined) => (versionOf(v)?.[0] ?? 0) >= NODE_MAJOR;
/** What the server is, as Node's builds name it: linux-x64, darwin-arm64; undefined for a system headless doesn't run on. */
export function platformOf(os: string | undefined, arch: string | undefined): string | undefined {
  const o = os === "Linux" ? "linux" : os === "Darwin" ? "darwin" : undefined;
  const a = arch === "x86_64" || arch === "amd64" ? "x64" : arch === "aarch64" || arch === "arm64" ? "arm64" : undefined;
  return o && a ? `${o}-${a}` : undefined;
}

/* ---------------------------------------------------------------- what runs there */

const HOME_L = 'L="$HOME/.liner-headless"';
const SUM = `sum() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d ' ' -f 1; else shasum -a 256 "$1" | cut -d ' ' -f 1; fi; }`;
const LINER = '"$HOME/.liner-headless/app/node_modules/.bin/liner"';
const OWN_NODE_PATH = 'export PATH="$HOME/.liner-headless/node/bin:$PATH"';

/** What the reach step asks: the system, its cores and free memory, its Node and npm, and what of Liner is there already. */
export const PROBE = [
  HOME_L,
  'echo "LINER home=$HOME"',
  'echo "LINER os=$(uname -s)"',
  'echo "LINER arch=$(uname -m)"',
  "if [ -r /etc/os-release ]; then",
  `  echo "LINER name=$(sed -n 's/^NAME=//p' /etc/os-release | head -n 1 | tr -d '\\"')"`,
  `  echo "LINER release=$(sed -n 's/^VERSION_ID=//p' /etc/os-release | head -n 1 | tr -d '\\"')"`,
  "elif command -v sw_vers >/dev/null 2>&1; then",
  '  echo "LINER name=macOS"',
  '  echo "LINER release=$(sw_vers -productVersion 2>/dev/null)"',
  "fi",
  'echo "LINER cores=$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null)"',
  "if [ -r /proc/meminfo ]; then",
  `  echo "LINER free=$(awk '/^MemAvailable:/ { printf "%.0f", $2 * 1024 }' /proc/meminfo)"`,
  "elif command -v vm_stat >/dev/null 2>&1; then",
  `  echo "LINER free=$(vm_stat | awk '/page size of/ { s = $8 } /Pages free/ { f = $3 } /Pages inactive/ { i = $3 } END { printf "%.0f", (f + i) * s }')"`,
  "fi",
  'if [ -x "$L/node/bin/node" ]; then echo "LINER ownnode=$("$L/node/bin/node" --version 2>/dev/null)"; fi',
  'if command -v node >/dev/null 2>&1; then echo "LINER node=$(node --version 2>/dev/null)"; fi',
  'if command -v npm >/dev/null 2>&1; then echo "LINER npm=yes"; fi',
  `if [ -f "$L/app/node_modules/@liner-code/headless/package.json" ]; then echo "LINER app=$(sed -n 's/^ *"version": *"\\([^"]*\\)".*/\\1/p' "$L/app/node_modules/@liner-code/headless/package.json" | head -n 1)"; fi`,
  'if [ -f "$L/pairing.json" ]; then',
  `  echo "LINER pairedid=$(sed -n 's/^ *"computerId": *"\\([^"]*\\)".*/\\1/p' "$L/pairing.json" | head -n 1)"`,
  `  echo "LINER pairedto=$(sed -n 's/^ *"to": *"\\([^"]*\\)".*/\\1/p' "$L/pairing.json" | head -n 1)"`,
  `  if grep -q '"unpaired"' "$L/pairing.json"; then echo "LINER unpaired=1"; fi`,
  "fi",
  'echo "LINER done=1"',
  "",
].join("\n");

/**
  Liner's folder there made the person's own and 0700 (refused when it is a link, another's, or can't be made so), and their
  home not writable by other accounts, or the script stops. Before anything is unpacked or installed there too: another
  account that could write there could swap a download between its checksum and its use, and npm runs what a package says.
*/
const FOLDER = [
  'mkdir -p "$L" && chmod 700 "$L" || { echo "LINER fail=folder"; exit 3; }',
  'm=$(ls -ld "$L" | cut -c 1-10)',
  `o=$(ls -ldn "$L" | awk '{ print $3 }')`,
  'if [ "$m" != "drwx------" ] || [ "$o" != "$(id -u)" ]; then echo "LINER fail=folder"; exit 3; fi',
  'case "$(ls -ld "$HOME/" | cut -c 1-10)" in ?????w????|????????w?) echo "LINER fail=home"; exit 3;; esac',
];

/**
  One install at a time: one whose line dropped goes on there by itself, in the folder the next try works in, and each took the other's files
  away. The later one ends it first. Only a shell of ours by the number it left: anything else that has that number by now is left alone.
*/
export const ALONE = [
  'I="$L/installing.pid"; o=$(cat "$I" 2>/dev/null)',
  'if [ -n "$o" ] && [ "$o" != "$$" ] && [ "$(ps -p "$o" -o args= 2>/dev/null)" = "sh -s" ]; then k=$(pgrep -P "$o" 2>/dev/null); kill -KILL "$o" $k 2>/dev/null; sleep 1; fi',
  `echo $$ > "$I"; trap 'rm -f "$I"' EXIT`,
];

/** Fetches the official Node build for `platform` into ~/.liner-headless/node, checked against its pinned SHA-256 before it is unpacked. */
export function fetchNodeScript(platform: string, o: { dist?: string; sha256?: string } = {}) {
  const sha = o.sha256 ?? NODE_SHA256[platform];
  if (!sha || !/^[0-9a-f]{64}$/.test(sha) || !/^[a-z]+-[a-z0-9]+$/.test(platform)) throw new Error(`There's no Node build Liner Code knows for ${platform}.`);
  const file = `node-v${NODE_VERSION}-${platform}`;
  const url = `${(o.dist ?? NODE_DIST).replace(/\/+$/, "")}/v${NODE_VERSION}/${file}.tar.gz`;
  return [
    "set -u",
    HOME_L,
    SUM,
    "umask 077",
    ...FOLDER,
    ...ALONE,
    't="$L/node-download.tar.gz"',
    'rm -f "$t"',
    `if command -v curl >/dev/null 2>&1; then curl -fsSL -o "$t" ${shq(url)} || { echo "LINER fail=download"; exit 3; }`,
    `elif command -v wget >/dev/null 2>&1; then wget -q -O "$t" ${shq(url)} || { echo "LINER fail=download"; exit 3; }`,
    'else echo "LINER fail=fetcher"; exit 3; fi',
    `if [ "$(sum "$t")" != ${shq(sha)} ]; then rm -f "$t"; echo "LINER fail=checksum"; exit 3; fi`,
    'rm -rf "$L/node.new" && mkdir -p "$L/node.new" && tar -xzf "$t" -C "$L/node.new" --strip-components=1 || { rm -rf "$L/node.new" "$t"; echo "LINER fail=unpack"; exit 3; }',
    'rm -rf "$L/node" && mv "$L/node.new" "$L/node" && rm -f "$t"',
    'echo "LINER node=$("$L/node/bin/node" --version 2>/dev/null)"',
    "",
  ].join("\n");
}

/** The remote command that takes the package on stdin: a fixed line, nothing in it made from what anyone typed. */
export const UPLOAD = `sh -c 'umask 077; mkdir -p "$HOME/.liner-headless/pkg" && cat > "$HOME/.liner-headless/pkg/upload.part"'`;

/** Checks the package that came over against the SHA-256 made here, and installs it under Liner's own folder with npm. */
export function installScript(o: { version: string; sha256: string; ownNode: boolean }) {
  if (!/^[\w.+-]{1,40}$/.test(o.version) || !/^[0-9a-f]{64}$/.test(o.sha256)) throw new Error("That package can't be named safely.");
  return [
    "set -u",
    HOME_L,
    SUM,
    "umask 077",
    ...FOLDER,
    ...ALONE,
    ...(o.ownNode ? [OWN_NODE_PATH] : []),
    `P="$L/pkg/liner-code-headless-${o.version}.tgz"`,
    'mv "$L/pkg/upload.part" "$P" || { echo "LINER fail=upload"; exit 3; }',
    `if [ "$(sum "$P")" != ${shq(o.sha256)} ]; then rm -f "$P"; echo "LINER fail=checksum"; exit 3; fi`,
    'mkdir -p "$L/app"',
    'if ! npm install --prefix "$L/app" --omit=optional --no-audit --no-fund "$P" > "$L/pkg/npm.log" 2>&1; then tail -n 3 "$L/pkg/npm.log" >&2; echo "LINER fail=npm"; exit 3; fi',
    // Which package it is, as `liner update` writes it down there: its status compares it with the one this Mac names (headless/daemon.ts updateNote).
    `printf '{"version":"%s","sha256":"%s"}\\n' ${shq(o.version)} ${shq(o.sha256)} > "$L/installed.json"`,
    'echo "LINER installed=1"',
    "",
  ].join("\n");
}

/**
  Stops the Liner there for an update, unless a session works there now, by its own word at this moment: how many is said, "?" when it can't
  tell. It says whether it stopped, so the one started next is the one just installed.
*/
export function quitScript(ownNode: boolean) {
  const count = `let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{let n="?";try{const j=JSON.parse(s.trim().split("\\n").pop());n=j.up?j.running.length:j.ok?"off":"?"}catch{}console.log(n)})`;
  return [
    ...(ownNode ? [OWN_NODE_PATH] : []),
    `stands() { ${LINER} status --json 2>/dev/null | node -e ${shq(count)}; }`,
    "n=$(stands)",
    'case "$n" in off|0) ;; *) echo "LINER busy=$n"; exit 3;; esac',
    "i=0",
    'while [ "$n" != off ]; do',
    '  if [ "$i" -ge 3 ]; then echo "LINER fail=quit"; exit 3; fi',
    `  ${LINER} quit --json >/dev/null 2>&1; n=$(stands); i=$((i + 1))`,
    "done",
    'echo "LINER quit=1"',
    "",
  ].join("\n");
}

export const serviceScript = (ownNode: boolean) => [...(ownNode ? [OWN_NODE_PATH] : []), `${LINER} service install --json`, ""].join("\n");

/** Run before every tunnel: Liner's folder there checked (FOLDER), and a socket left from a tunnel that dropped removed. */
export const PREPARE = [
  HOME_L,
  "umask 077",
  ...FOLDER,
  'rm -f "$L/mac.sock"',
  'echo "LINER ready=1"',
  "",
].join("\n");
/**
  PREPARE for a run that pairs there, which says so first (`pairing-now`): until the pairing is written the server still reads as the computer's
  that had it, whose kept line would come back up just then, and the code would go to that Mac or to nobody. pairScript takes it away again, and
  one that is left counts for three minutes, longer than a pairing may take.
*/
export const PREPARE_PAIR = PREPARE.replace('rm -f "$L/mac.sock"', ': > "$L/pairing-now"\nrm -f "$L/mac.sock"');

/**
  PREPARE for the kept line of computer `id`: a server paired since with another computer is left as it is, before its socket is touched, and so
  is one that is being paired now. The Liner there calls in through that one socket, so a line of this Mac's in its place would turn the other
  one's key away, and end it for both.
*/
export function prepareFor(id: string) {
  if (!/^[\w-]{1,64}$/.test(id)) throw new Error("That computer can't be named safely.");
  const theirs = `[ -f "$L/pairing.json" ] && ! grep -q '"unpaired"' "$L/pairing.json" && grep -q '"computerId": *"' "$L/pairing.json" && ! grep -q ${shq(`"computerId": *"${id}"`)} "$L/pairing.json"`;
  const now = `[ -n "$(find "$L/pairing-now" -mmin -3 2>/dev/null)" ]`;
  return PREPARE.replace('rm -f "$L/mac.sock"', `if ${theirs}; then echo "LINER fail=other"; exit 3; fi\nif ${now}; then echo "LINER fail=pairing"; exit 3; fi\nrm -f "$L/mac.sock"`);
}

/**
  What an SSH environment that is let go leaves there, when the pairing there is still computer `id`'s (one paired since with
  another Mac is left alone): no service to start it again, no pairing (a daemon a `liner start` still in flight starts
  ends at once, not paired), no key it was given, no daemon, no socket. A `liner start` that hasn't written its pairing yet is given `wait` seconds.
*/
export function cleanupScript(id: string, wait = 15) {
  if (!/^[\w-]{1,64}$/.test(id)) throw new Error("That computer can't be named safely.");
  return [
    HOME_L,
    'if [ -x "$L/node/bin/node" ]; then export PATH="$L/node/bin:$PATH"; fi',
    'B="$L/app/node_modules/.bin/liner"',
    `mine() { [ -f "$L/pairing.json" ] && grep -q ${shq(`"computerId": *"${id}"`)} "$L/pairing.json"; }`,
    "i=0",
    `until mine; do i=$((i + 1)); if [ "$i" -ge ${Math.max(0, Math.floor(wait))} ]; then echo "LINER cleanup=none"; exit 0; fi; sleep 1; done`,
    'if [ -x "$B" ]; then "$B" service remove --json; fi',
    'rm -f "$L/pairing.json" "$L/keys.json"',
    'if [ -x "$B" ]; then "$B" quit --json; sleep 2; "$B" quit --json; fi',
    // Again once it ended: it may have written a key it had just been given. The Go key is in OpenCode's own folder there (headless/home.ts goAuth).
    'rm -f "$L/pairing.json" "$L/keys.json" "$L/runners/opencode-home/data/opencode/auth.json" "$L/mac.sock"',
    'echo "LINER cleanup=1"',
    "",
  ].join("\n");
}

/**
  Waits for the tunnel's socket to answer there (the evidence that the forward is up), then pairs with the code through it,
  the code in LINER_PAIR_CODE so it is never on the server's process list (or, with no code, starts the daemon on the
  pairing it has).
*/
export function pairScript(o: { code?: string; ownNode: boolean }) {
  if (o.code !== undefined && !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(o.code)) throw new Error("That pairing can't be sent safely.");
  const probe = `require("http").request({ socketPath: process.argv[1], path: "/computers/v1/pair", headers: { host: "localhost" } }, () => process.exit(0)).on("error", () => process.exit(1)).end()`;
  return [
    ...(o.ownNode ? [OWN_NODE_PATH] : []),
    // However this ends, the pairing is over by then (PREPARE_PAIR).
    ...(o.code ? [`trap 'rm -f "$HOME/.liner-headless/pairing-now"' EXIT`] : []),
    'S="$HOME/.liner-headless/mac.sock"',
    "i=0",
    `until node -e ${shq(probe)} "$S"; do`,
    '  i=$((i + 1)); if [ "$i" -ge 15 ]; then echo "LINER fail=tunnel"; exit 3; fi; sleep 1',
    "done",
    o.code ? `LINER_PAIR_CODE=${shq(o.code)} ${LINER} start --to "unix:$S" --json` : `${LINER} start --json`,
    "",
  ].join("\n");
}

/* ---------------------------------------------------------------- the class */

type Exec = { code: number; stdout: string; stderr: string; missing?: boolean; timedOut?: boolean; /** ssh wasn't started: why, in words. */ why?: string };

/** What the reach step learned, kept for the steps after it and for a run carried on with fetchNode. */
type Probe = Record<string, string>;

/** A run as kept here: the run the app reads, and what it holds on this Mac until it ends. */
type Live = {
  run: SshRun;
  endedAt?: number;
  kids: Set<ChildProcess>;
  probe?: Probe;
  ownNode?: boolean;
  fetchNode?: boolean;
  code?: string;
  paired?: string;
  tunnel?: Link;
  cancelled?: boolean;
  /** The start step began: Liner may be running there, and a service may be installed. */
  started?: boolean;
  /** The computer there was found paired with this Mac already: nothing of it is undone when the run fails. */
  already?: boolean;
  /** The computer in the list here that it is paired as again: its sessions and settings here stay, also when the run fails. */
  as?: string;
  /** The computer in the list here whose Liner is put there anew (update): nothing else of it changes. */
  update?: string;
  /** Its Liner there was stopped for that, and not started again yet. */
  quit?: boolean;
};

/** What a script's FOLDER check said, in the person's words; undefined when it said nothing against the folder. */
function folderWhy(target: string, fail: string | undefined): string | undefined {
  if (fail === "home") return `Your home folder on ${target} can be written by other accounts there, so Liner Code won't put anything of its own in it. Run chmod go-w ~ there, then try again.`;
  if (fail === "folder") return `Liner Code's folder on ${target}, ~/.liner-headless, isn't yours alone and couldn't be made so. Check who owns it there, then try again.`;
  return undefined;
}

/** A step stopped with a problem for the dialog. */
class Stop extends Error {
  readonly problem: SshProblem;
  constructor(problem: SshProblem) {
    super(problem.message);
    this.problem = problem;
  }
}
/** Why an update waits: `n` sessions of a computer's work, or wait for an answer, and their turns would end with it. */
const busyWords = (name: string, n: number) => (n === 1 ? `A session works on ${name} now, and an update would end its turn. Wait until it is done, or stop it.` : `${n} sessions work on ${name} now, and an update would end their turns. Wait until they are done, or stop them.`);
const stop = (kind: SshProblemKind, message: string, command?: string) => new Stop({ kind, message, ...(command ? { command } : {}) });

export type SshEnvOptions = {
  computers: Computers;
  store: Store;
  /** The engine's environment: HOME (where ~/.ssh is), PATH (where ssh is) and SSH_AUTH_SOCK, passed to every ssh. */
  env: NodeJS.ProcessEnv;
  log?: (line: string) => void;
  now?: () => number;
  /** The first wait before a tunnel is tried again, and the most (doubling between). */
  retryMs?: { first: number; max: number };
  forgetHoldMs?: number;
  /** Where Node is fetched from, and the SHA-256 to check, for a test's own server; nodejs.org and NODE_SHA256 otherwise. */
  nodeDist?: { url: string; sha256: Record<string, string> };
  /** Computers reached another way than through the person's SSH config. */
  route?: SshRoute;
  /** Servers reached with a key and a config of Liner Code's own. */
  own?: OwnWay;
};

/**
  A tunnel to one environment: `ssh -N -R <socket>:127.0.0.1:<door>`, the socket's folder checked and a stale socket removed
  first (PREPARE). Kept open, it is started again after it ends, 2 s at first, doubling to a minute. Whether it carries
  anything is never guessed from ssh being alive: a run knows from the headless reaching the door through it, a kept one
  from the computer calling in since this ssh started (linkStates).
*/
class Link {
  target: string;
  socket: string;
  child?: ChildProcess;
  /** When this start of it began: the computer heard from after it has come through it. */
  startedAt = 0;
  error?: string;
  private delay: number;
  private timer?: NodeJS.Timeout;
  private round = 0;
  stopped = false;
  private envs: SshEnv;
  keep: boolean;
  /** The run checked the folder itself just now (as a step, with its own words): the first start skips that. */
  prepared: boolean;
  /** Whose line it is, once it is a computer's in the list (prepareFor). */
  id?: string;

  constructor(envs: SshEnv, via: SshVia, keep: boolean, prepared = false, id?: string) {
    this.envs = envs;
    this.id = id;
    this.target = via.target;
    this.socket = via.socket;
    this.keep = keep;
    this.prepared = prepared;
    this.delay = envs.retry.first;
  }

  get alive() {
    return Boolean(this.child && this.child.exitCode === null && this.child.signalCode === null);
  }

  start() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.stopped) return;
    const round = ++this.round;
    this.startedAt = this.envs.now();
    const skip = this.prepared;
    this.prepared = false;
    void (skip ? Promise.resolve(undefined) : this.envs.prepare(this.target, undefined, this.id)).then((why) => {
      if (this.stopped || round !== this.round) return;
      if (why) {
        this.error = why;
        return this.again();
      }
      this.spawn();
    });
  }

  private spawn() {
    const lost = this.envs.lost(this.target);
    if (lost) {
      this.error = lost;
      return this.again();
    }
    const door = this.envs.doorPort();
    if (!door) {
      this.error = "Liner Code's door for environments isn't open.";
      return this.again();
    }
    const began = this.envs.now();
    const route = this.envs.route(this.target);
    if (route) {
      const round = this.round;
      return void route.carry(this.target, { way: "from", here: door, far: this.socket }).then(
        (child) => (this.stopped || round !== this.round ? void child.kill("SIGTERM") : this.tend(child, began)),
        (e: unknown) => {
          if (this.stopped || round !== this.round) return;
          this.error = e instanceof Error ? e.message : String(e);
          this.again();
        },
      );
    }
    let child: ChildProcess;
    try {
      // StreamLocalBindUnlink is said for any ssh that reads it; sshd goes by its own, so PREPARE has removed a stale socket.
      // ControlPath=none: through a ControlMaster in the person's SSH config the forward would be the shared master's, which
      // stopping this ssh doesn't take down, and a -N client of a master may end at once.
      child = spawn(this.envs.sshBin, sshArgs(this.target, [], [...this.envs.before(this.target), "-N", "-R", `${this.socket}:127.0.0.1:${door}`, "-o", "ExitOnForwardFailure=yes", "-o", "StreamLocalBindUnlink=yes", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3", "-o", "ControlPath=none"]), { env: this.envs.env, stdio: ["ignore", "ignore", "pipe"] });
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      return this.again();
    }
    this.tend(child, began);
  }

  private tend(child: ChildProcess, began: number) {
    let err = "";
    this.child = child;
    this.startedAt = began;
    this.error = undefined;
    child.stderr?.on("data", (b: Buffer) => void (err.length < 16_384 && (err += b.toString("utf8"))));
    child.on("error", (e: NodeJS.ErrnoException) => void (e.code === "ENOENT" && (err = "missing")));
    child.on("close", () => {
      if (this.child !== child) return;
      this.child = undefined;
      this.error = err === "missing" ? "There's no ssh on this Mac's PATH." : /forwarding failed/i.test(err) ? `The tunnel's end on ${this.target} couldn't be made: ${lastLine(err)}` : this.envs.why(this.target, { code: 255, stderr: err }).message;
      if (this.stopped) return;
      // One that stayed up a while starts from the first wait again; one that keeps failing waits longer each time.
      if (this.envs.now() - began >= 60_000) this.delay = this.envs.retry.first;
      if (this.keep) this.again();
    });
  }

  private again() {
    if (this.stopped || !this.keep) return;
    const route = this.envs.route(this.target);
    if (route) return route.down(this.target);
    const wait = this.delay;
    this.delay = Math.min(this.delay * 2, this.envs.retry.max);
    this.timer = setTimeout(() => this.start(), wait);
    this.timer.unref?.();
  }

  stop() {
    this.stopped = true;
    this.round++;
    clearTimeout(this.timer);
    const c = this.child;
    this.child = undefined;
    c?.kill("SIGTERM");
  }
}

export class SshEnv {
  readonly env: NodeJS.ProcessEnv;
  readonly now: () => number;
  readonly retry: { first: number; max: number };
  readonly sshBin = "ssh";
  /** A Terminal and a site on a computer reached over SSH, for the app (env-reach.ts). */
  readonly opens: EnvReach;
  private o: SshEnvOptions;
  private runs = new Map<string, Live>();
  private links = new Map<string, Link>();
  private door?: { server: Server; port: number };
  private opening?: Promise<number>;
  private holds = new Set<NodeJS.Timeout>();
  /** Computers in the list here that were found paired with another computer as their line was last made. */
  private taken = new Set<string>();
  private quitting = false;

  constructor(o: SshEnvOptions) {
    this.o = o;
    this.env = o.env;
    this.now = o.now ?? Date.now;
    this.retry = o.retryMs ?? { first: 2000, max: 60_000 };
    this.opens = new EnvReach(this);
  }

  private log(line: string) {
    (this.o.log ?? ((l: string) => console.error(l)))(`[environments] ${line}`);
  }
  private home() {
    return this.env.HOME || "";
  }
  /** The other way to a target, where it has one. */
  route(target: string): SshRoute | undefined {
    return this.o.route?.owns(target) ? this.o.route : undefined;
  }
  /** What ssh gets in front for a server with a config of Liner Code's own. */
  before(target: string): string[] {
    return this.o.own?.args(target) ?? [];
  }
  lost(target: string) {
    return this.o.own?.lost?.(target);
  }
  /** What a target is called in a sentence. */
  private called(target: string) {
    return this.route(target)?.nameOf(target) ?? target;
  }
  why(target: string, r: { code: number; stderr: string; missing?: boolean; timedOut?: boolean; why?: string }): SshProblem {
    return this.route(target) ? routeProblem(this.called(target), r) : r.why || this.o.own?.args(target) ? ownProblem(target, r) : problemOf(target, r);
  }

  /** The hosts of the person's SSH config. */
  hosts(): SshHost[] {
    return this.home() ? sshHosts(this.home()) : [];
  }

  /* ---------------------------------------------------------------- the door */

  doorPort(): number | undefined {
    return this.door?.port;
  }

  /** The door for SSH environments, opened once and kept while one needs it. */
  async openDoor(): Promise<number> {
    if (this.door) return this.door.port;
    this.opening ??= new Promise<number>((resolve, reject) => {
      const server = createServer((req, res) => void this.serve(req, res));
      // As the Liner MCP listener does: headers within 20 seconds, the whole request within 30; a long-poll's answer may take longer.
      server.headersTimeout = 20_000;
      server.requestTimeout = 30_000;
      server.keepAliveTimeout = 60_000;
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        const a = server.address();
        const port = typeof a === "object" && a ? a.port : 0;
        this.door = { server, port };
        resolve(port);
      });
    }).finally(() => (this.opening = undefined));
    return this.opening;
  }

  /** Only COMPUTERS_PATH, only to a Host of this computer's loopback (any port, or none), never from a page. */
  private async serve(req: IncomingMessage, res: ServerResponse) {
    try {
      // With a port through a TCP connection, without one through the tunnel's socket (headless/door.ts socketFetch).
      const host = String(req.headers.host ?? "").toLowerCase();
      if (!/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host)) return void res.writeHead(403).end("Forbidden");
      if (req.headers.origin !== undefined) return void res.writeHead(403).end("Forbidden");
      const url = URL.parse(req.url ?? "/", "http://localhost");
      if (!url || !url.pathname.startsWith(`${COMPUTERS_PATH}/`)) return void res.writeHead(404).end("Not found");
      await this.o.computers.serve(req, res, url.pathname.slice(COMPUTERS_PATH.length), url);
    } catch (e) {
      this.log(`door: ${e instanceof Error ? e.message : String(e)}`);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  }

  private needDoor() {
    return this.o.computers.list().some((c) => c.ssh) || [...this.runs.values()].some((l) => l.endedAt === undefined) || [...this.links.values()].some((l) => !l.stopped);
  }
  /** The door closed once nothing needs it: no SSH environment, no run going, no tunnel. */
  private closeDoorIfIdle() {
    if (!this.door || this.needDoor()) return;
    const d = this.door;
    this.door = undefined;
    d.server.close();
    d.server.closeAllConnections?.();
  }

  /* ---------------------------------------------------------------- tunnels */

  /** Each SSH environment's tunnel kept open from when the engine starts. */
  async start() {
    // One reached another way gets its line as it is used (link).
    const mine = this.o.computers.list().filter((c) => c.ssh && !this.route(c.ssh.target));
    if (!mine.length) return;
    await this.openDoor();
    for (const c of mine) this.keepLink(c.id, c.ssh!);
  }

  /**
    PREPARE there, before a tunnel: undefined when it is ready, else why not, in the person's words. A failure of ssh itself
    is its problem's message. For the kept line of computer `id`, or for a run that `pairs` there.
  */
  async prepare(target: string, live?: Live, id?: string, pairs = false): Promise<string | undefined> {
    const r = await this.exec(live, ["sh", "-s"], { input: id ? prepareFor(id) : pairs ? PREPARE_PAIR : PREPARE, ms: 30_000, target });
    if (r.missing || r.code === 255 || r.code < 0) return this.why(target, r).message;
    const said = saidOf(r.stdout);
    const name = this.called(target);
    if (id) this.taken.delete(id);
    if (id && said.fail === "other") return this.taken.add(id), `Another computer uses ${name} for sessions.`;
    if (id && said.fail === "pairing") return `${name} is being linked to a computer now.`;
    return folderWhy(name, said.fail) ?? (r.code !== 0 || !said.ready ? folderWhy(name, "folder") : undefined);
  }

  private keepLink(id: string, via: SshVia, prepared = false) {
    const had = this.links.get(id);
    if (had && !had.stopped && had.target === via.target && had.socket === via.socket) return had;
    had?.stop();
    const l = new Link(this, via, true, prepared, id);
    this.links.set(id, l);
    l.start();
    return l;
  }

  /** The line to a computer reached another way, opened now that it is used, and let go of once nothing uses it. */
  async link(id: string) {
    const via = this.o.computers.list().find((c) => c.id === id)?.ssh;
    if (!via) return;
    await this.openDoor();
    const l = this.links.get(id);
    if (l && !l.stopped && !l.alive && l.error !== undefined) l.start();
    else this.keepLink(id, via);
  }
  unlink(id: string) {
    this.links.get(id)?.stop();
    this.links.delete(id);
    this.closeDoorIfIdle();
  }
  /** Whether the computer has called in through the line that is open now. */
  heardFrom(id: string) {
    const l = this.links.get(id);
    const seen = this.o.computers.list().find((c) => c.id === id)?.seenAt;
    return Boolean(l && !l.stopped && l.alive && seen !== undefined && seen >= l.startedAt && this.now() - seen < AWAKE_MS);
  }
  /** Whether another computer was found to have it, as its line here was last made. */
  isTaken(id: string) {
    return this.taken.has(id);
  }
  /** Whom the Liner headless there says it is paired with, by the id it was given, and whether that one turned its key away since. Only looked at: nothing there changes. */
  async pairing(target: string): Promise<{ id?: string; away: boolean }> {
    const r = await this.exec(undefined, ["sh", "-s"], { input: PROBE, ms: 30_000, target });
    const p = saidOf(r.stdout);
    if (r.missing || r.code === 255 || r.code < 0) throw new Error(this.why(target, r).message);
    if (r.code !== 0 || !p.done) throw new Error(`The check on ${this.called(target)} didn't finish${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    return { ...(p.pairedid ? { id: p.pairedid } : {}), away: Boolean(p.unpaired) };
  }
  /**
    What Liner Code started there for a computer, and the keys it was given, taken off it now, over a way that is still there: for one whose way
    goes as it is forgotten. False when that couldn't be done, so the keys are still there.
  */
  async letGo(id: string, target: string): Promise<boolean> {
    const r = await this.exec(undefined, ["sh", "-s"], { input: cleanupScript(id, 0), ms: 60_000, target });
    const done = r.code === 0 && Boolean(saidOf(r.stdout).cleanup);
    if (!done) this.log(`${this.called(target)}: what Liner Code started there may still be there (${r.why ?? (r.missing ? "no ssh" : lastLine(r.stderr) || `exit ${r.code}`)}).`);
    return done;
  }
  /** Liner headless started there again on the pairing it has, where the computer started afresh without it. */
  async revive(id: string) {
    const via = this.o.computers.list().find((c) => c.id === id)?.ssh;
    if (!via || !this.links.get(id)?.alive) return;
    const r = await this.exec(undefined, ["sh", "-s"], { input: ['if [ -x "$HOME/.liner-headless/node/bin/node" ]; then export PATH="$HOME/.liner-headless/node/bin:$PATH"; fi', pairScript({ ownNode: false })].join("\n"), ms: 60_000, target: via.target });
    if (r.code !== 0) this.log(`${this.called(via.target)}: Liner Code didn't start there again (${r.why ?? (lastLine(r.stderr) || `exit ${r.code}`)}).`);
  }

  /** How each SSH environment's tunnel stands, by computer id. */
  linkStates(): Record<string, SshLink> {
    const out: Record<string, SshLink> = {};
    const now = this.now();
    for (const c of this.o.computers.list()) {
      if (!c.ssh) continue;
      const l = this.links.get(c.id);
      const rests = !l?.alive ? this.route(c.ssh.target)?.resting(c.ssh.target) : undefined;
      if (rests) out[c.id] = { state: "offline", error: rests, resting: true };
      else if (!l || l.stopped) out[c.id] = { state: "offline", error: "Not connected." };
      else if (l.alive) {
        // Connected only on evidence: the computer heard from through this ssh, recently. ssh being up says nothing of that.
        const seen = c.seenAt;
        if (seen !== undefined && seen >= l.startedAt && now - seen < AWAKE_MS) out[c.id] = { state: "connected" };
        else if (now - l.startedAt < AWAKE_MS) out[c.id] = { state: "connecting" };
        else out[c.id] = { state: "offline", error: `The tunnel is up, but Liner Code on ${c.name} isn't calling in. Run liner status there.` };
      } else out[c.id] = { state: l.error ? "offline" : "connecting", ...(l.error ? { error: l.error } : {}) };
    }
    return out;
  }

  /**
    One SSH environment forgotten (computers.forget, done first; `via` is how it was reached, read before): its tunnel stays
    FORGET_HOLD_MS, so the headless there hears it was forgotten and drops its keys; then its service is removed and its
    daemon stopped over ssh (best effort), and the tunnel goes, and the door with it once nothing needs it.
  */
  forgotten(id: string, via?: SshVia) {
    this.opens.leave(id);
    const l = this.links.get(id);
    if (!l && !via) return;
    if (via) this.going.set(id, via.target);
    const t = setTimeout(() => {
      this.holds.delete(t);
      void (via ? this.cleanup(via.target, id) : Promise.resolve()).then(() => {
        l?.stop();
        if (l && this.links.get(id) === l) this.links.delete(id);
        this.closeDoorIfIdle();
        this.going.delete(id);
        if (via) this.o.own?.left?.(via.target);
      });
    }, this.o.forgetHoldMs ?? FORGET_HOLD_MS);
    t.unref?.();
    this.holds.add(t);
  }

  /** Computers forgotten that still hear of it, by id: where each is. */
  private going = new Map<string, string>();
  /** Whether one that was forgotten is still told so over ssh. */
  leaving(target: string) {
    return [...this.going.values()].includes(target);
  }

  /** CLEANUP there: what Liner Code started on a server it lets go of. Best effort: a server that doesn't answer keeps it. */
  private async cleanup(target: string, id: string) {
    if (this.quitting) return;
    const r = await this.exec(undefined, ["sh", "-s"], { input: cleanupScript(id), ms: 60_000, target });
    if (r.code !== 0) this.log(`${this.called(target)}: what Liner Code started there may still be there (${r.missing ? "no ssh" : lastLine(r.stderr) || `exit ${r.code}`}).`);
  }

  /** Every tunnel and run stopped, and the door closed: the engine is quitting. */
  stop() {
    this.quitting = true;
    this.opens.stop();
    for (const t of this.holds) clearTimeout(t);
    this.holds.clear();
    for (const l of this.links.values()) l.stop();
    this.links.clear();
    for (const live of this.runs.values()) {
      for (const k of live.kids) k.kill("SIGTERM");
      live.tunnel?.stop();
    }
    const d = this.door;
    this.door = undefined;
    d?.server.close();
    d?.server.closeAllConnections?.();
  }

  /* ---------------------------------------------------------------- runs */

  private sweep() {
    const now = this.now();
    for (const [id, l] of this.runs) if (l.endedAt !== undefined && now - l.endedAt > RUN_KEPT_MS) this.runs.delete(id);
  }

  /**
    A run for `target`. One still going for it is answered with its id. With fetchNode, one that stopped for want of Node
    carries on from the node step, fetching Node there. `as`: a computer in the list here that it is paired as again, whatever it is paired with now.
  */
  add(target: unknown, fetchNode = false, as?: string): { runId: string } {
    if (!okTarget(target)) throw new Error("That isn't a server name Liner Code can give ssh: pick a Host from your SSH config, or write user@host.");
    this.sweep();
    const going = [...this.runs.values()].find((l) => l.run.target === target && l.endedAt === undefined);
    if (going) return { runId: going.run.id };
    if (fetchNode) {
      const last = [...this.runs.values()].filter((l) => l.run.target === target).at(-1);
      if (last && last.run.problem?.kind === "node" && last.probe) {
        last.endedAt = undefined;
        last.fetchNode = true;
        delete last.run.problem;
        for (const s of last.run.steps) if (s.state === "failed") s.state = "waiting";
        void this.go(last, "node");
        return { runId: last.run.id };
      }
    }
    const id = `sr_${randomBytes(6).toString("hex")}`;
    const live: Live = { run: { id, target, steps: SSH_STEPS.map((key) => ({ key, state: "waiting" as const })) }, kids: new Set(), fetchNode, ...(as ? { as } : {}) };
    this.runs.set(id, live);
    void this.go(live, "reach");
    return { runId: id };
  }

  /**
    environments.update: this Mac's Liner Code put on a computer in the list in place of the one there, and started again on the pairing it
    has, so its sessions, their numbering, its keys and what it may use stay. A run as add's; one going for it already is answered with its id.
  */
  update(id: unknown): { runId: string } {
    const c = this.o.computers.list().find((x) => x.id === id);
    if (!c) throw new Error("That computer isn't paired with this Mac any more.");
    if (!c.ssh) throw new Error(`This Mac can't reach ${c.name} by itself. Run liner update there.`);
    const { target } = c.ssh;
    this.sweep();
    const going = [...this.runs.values()].find((l) => l.run.target === target && l.endedAt === undefined);
    if (going) return { runId: going.run.id };
    // Its sessions as they stand here say nothing of one that hasn't been heard from: it is asked itself before anything there stops (quitScript).
    const heard = c.seenAt !== undefined && this.now() - c.seenAt < AWAKE_MS;
    const n = heard ? this.o.store.threads.filter((t) => t.remote?.computerId === c.id && (t.status === "running" || t.status === "waiting")).length : 0;
    if (n) throw new Error(busyWords(c.name, n));
    const runId = `sr_${randomBytes(6).toString("hex")}`;
    const live: Live = { run: { id: runId, target, steps: SSH_STEPS.map((key) => ({ key, state: "waiting" as const })) }, kids: new Set(), update: c.id };
    this.runs.set(runId, live);
    void this.go(live, "reach");
    return { runId };
  }

  run(runId: unknown): SshRun {
    this.sweep();
    const l = typeof runId === "string" ? this.runs.get(runId) : undefined;
    if (!l) throw new Error("That run is over.");
    return structuredClone(l.run);
  }

  /** A run stopped: what runs ends, and what it made on this Mac goes (a computer it half paired, a code not used). */
  cancel(runId: unknown) {
    const l = typeof runId === "string" ? this.runs.get(runId) : undefined;
    if (!l || l.endedAt !== undefined) return null;
    l.cancelled = true;
    for (const k of l.kids) k.kill("SIGTERM");
    l.tunnel?.stop();
    l.tunnel = undefined;
    this.unmake(l);
    for (const s of l.run.steps) if (s.state === "working") s.state = "failed";
    l.run.problem = { kind: "other", message: "Stopped." };
    l.endedAt = this.now();
    this.closeDoorIfIdle();
    return null;
  }

  /**
    What a run that didn't finish made goes: its code, and the computer that code paired, also when the run never heard its
    id; and, once that computer was paired there, the service and the daemon there (best effort), unless it found it
    already paired with this Mac.
  */
  private unmake(l: Live) {
    // An update that stopped halfway: the Liner there is started again, whichever it is by now. It finds this Mac by itself.
    if (l.update) {
      if (l.quit) void this.exec(undefined, ["sh", "-s"], { input: [...(l.ownNode ? [OWN_NODE_PATH] : []), `${LINER} start --json`, ""].join("\n"), ms: 60_000, target: l.run.target });
      l.quit = false;
      return;
    }
    const id = l.paired ?? (l.code ? this.o.computers.pairedWith(l.code) : undefined);
    if (l.code) this.o.computers.dropCode(l.code);
    l.code = undefined;
    // It was in the list before this run, and has sessions there.
    if (l.as) return void (l.paired = undefined);
    if (id && !l.run.computerId && this.o.computers.list().some((c) => c.id === id)) this.o.computers.forget(id);
    l.paired = undefined;
    if (id && l.started && !l.already) void this.cleanup(l.run.target, id);
    l.started = false;
  }

  /** One ssh call for a run: its output, its exit, killed when the run is cancelled or after `ms`. */
  private exec(live: Live | undefined, remote: string[], o: { input?: string | Buffer; ms: number; target?: string }): Promise<Exec> {
    const target = o.target ?? live?.run.target ?? "";
    const route = this.route(target);
    if (route) return route.args(target).then((args) => (live?.cancelled ? { code: -1, stdout: "", stderr: "", why: "Stopped." } : this.spawned(live, [...args, ...remote], o)), (e: unknown) => ({ code: -1, stdout: "", stderr: "", why: e instanceof Error ? e.message : String(e) }));
    const lost = this.lost(target);
    if (lost) return Promise.resolve({ code: -1, stdout: "", stderr: "", why: lost });
    return this.spawned(live, sshArgs(target, remote, this.before(target)), o);
  }
  private spawned(live: Live | undefined, args: string[], o: { input?: string | Buffer; ms: number }): Promise<Exec> {
    return new Promise((resolve) => {
      let done = false;
      const finish = (r: Exec) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (live) live.kids.delete(child);
        resolve(r);
      };
      const child = spawn(this.sshBin, args, { env: this.env, stdio: ["pipe", "pipe", "pipe"] });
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

  /** A script over stdin to `sh -s` there. A failure of ssh itself is a Stop with its problem; the script's own exit is the caller's. */
  private async script(live: Live, text: string, ms: number, input?: Buffer): Promise<Exec & { said: Record<string, string> }> {
    const r = input ? await this.exec(live, [UPLOAD], { input, ms }) : await this.exec(live, ["sh", "-s"], { input: text, ms });
    if (live.cancelled) throw stop("other", "Stopped.");
    if (r.missing || r.code === 255 || r.code < 0) throw new Stop(this.why(live.run.target, r));
    return { ...r, said: saidOf(r.stdout) };
  }

  private async step(live: Live, key: SshStepKey, work: () => Promise<string>) {
    const s = live.run.steps.find((x) => x.key === key)!;
    s.state = "working";
    delete s.fact;
    try {
      s.fact = (await work()).slice(0, 120);
      s.state = "done";
    } catch (e) {
      s.state = "failed";
      throw e;
    }
  }

  private async go(live: Live, from: SshStepKey) {
    const run = live.run;
    const target = run.target;
    const at = (k: SshStepKey) => SSH_STEPS.indexOf(k) >= SSH_STEPS.indexOf(from);
    let release: (() => Promise<void>) | undefined;
    // An update of one that sleeps wakes it, in the first step, and holds it awake to the end.
    const held = (work: () => Promise<string>) => async () => {
      if (live.update) release ??= await this.route(target)?.hold?.(target);
      return work();
    };
    const name = this.route(target)?.nameOf(target) ?? cleanName(target.includes("@") ? target.slice(target.lastIndexOf("@") + 1) : target, "Server").replace(/^\[|\]$/g, "");
    try {
      await this.openDoor();
      let already: Computer | undefined;
      if (at("reach")) await this.step(live, "reach", held(() => this.reach(live)));
      const p = live.probe!;
      const socket = socketOf(p.home)!;
      const ssh = this.o.computers.list().find((c) => c.id === p.pairedid && c.ssh);
      // One reached another way is itself alone: a copy of it (Instabox makes them) has its pairing too, and is another computer.
      if (ssh && !live.as && (!this.route(target) || ssh.ssh!.target === target) && !p.unpaired && ssh.ssh!.socket === socket && p.pairedto === `unix:${socket}`) already = ssh;
      if (live.update) already = this.o.computers.list().find((c) => c.id === live.update && c.ssh);
      live.already = Boolean(already);
      if (at("node")) await this.step(live, "node", held(() => this.node(live)));
      if (at("copy")) await this.step(live, "copy", () => this.copy(live));
      let link: Link | undefined;
      // start: the tunnel, Liner there through it (paired with a code made here), and only once that worked, its service.
      await this.step(live, "start", async () => {
        if (live.update) await this.quitThere(live, already?.name ?? name);
        live.started = true;
        const pairs = async () => {
          const why = await this.prepare(target, live, undefined, !already);
          if (live.cancelled) throw stop("other", "Stopped.");
          if (why) throw stop("other", why);
          if (already) {
            // PREPARE removed the socket its kept tunnel had made, so that tunnel can't carry anything now: a new one.
            this.links.get(already.id)?.stop();
            this.links.delete(already.id);
            link = this.keepLink(already.id, already.ssh!, true);
          } else {
            live.tunnel?.stop();
            link = new Link(this, { target, socket }, false, true);
            live.tunnel = link;
            link.start();
            live.code ??= this.o.computers.pairCode(name, live.as);
          }
          return this.pair(live, link, live.code);
        };
        const paired = await pairs().catch((e: unknown) => {
          // Liner there was started and the code never came here: a line of the Mac that had it was on its way as this run began, and took the
          // socket's place. That one doesn't come back now (prepareFor), so the same code goes once more.
          const lost = live.code && !live.cancelled && e instanceof Stop && e.problem.kind === "other" && !this.o.computers.pairedWith(live.code);
          if (!lost) throw e;
          return pairs();
        });
        live.quit = false;
        if (!already) live.paired = paired;
        return await this.service(live);
      });
      await this.step(live, "pair", async () => {
        const id = already?.id ?? live.paired!;
        await this.heard(live, id, link!);
        return already ? "Already paired with this Mac" : "No code to type, no port opened";
      });
      await this.step(live, "keys", async () => {
        const id = already?.id ?? live.paired!;
        if (!already) {
          // Their own server, added by hand: every API endpoint they have, OpenCode Go off, asks first, keys kept there.
          const all = (this.o.store.settings.endpoints ?? []).map((e) => e.id);
          this.o.computers.setSsh(id, { target, socket });
          if (!live.as) this.o.computers.update(id, { endpoints: all, opencodeGo: false, access: "ask", keepKeys: true });
          // The run's tunnel is the environment's from now on, kept open as any.
          const l = live.tunnel;
          live.tunnel = undefined;
          if (l) {
            l.keep = true;
            l.id = id;
            this.taken.delete(id);
            this.links.get(id)?.stop();
            this.links.set(id, l);
            if (!l.alive) l.start();
          } else this.keepLink(id, { target, socket });
        }
        const c = this.o.computers.list().find((x) => x.id === id);
        const labels = (this.o.store.settings.endpoints ?? []).filter((e) => c?.endpoints.includes(e.id)).map((e) => e.label);
        return labels.length ? labels.join(" · ") : "No API endpoints yet";
      });
      run.computerId = already?.id ?? live.paired;
      if (live.code) this.o.computers.dropCode(live.code);
      live.code = undefined;
    } catch (e) {
      if (live.cancelled) return;
      run.problem = e instanceof Stop ? e.problem : { kind: "other", message: e instanceof Error ? e.message.split("\n")[0].slice(0, 300) : String(e) };
      for (const s of run.steps) if (s.state === "working") s.state = "failed";
      // What this run made here goes: the tunnel, a code not used, a computer paired but not set up.
      live.tunnel?.stop();
      live.tunnel = undefined;
      this.unmake(live);
      this.log(`${this.called(target)}: ${run.problem.message}`);
    } finally {
      await release?.().catch(() => {});
      if (!live.cancelled) live.endedAt = this.now();
      this.closeDoorIfIdle();
    }
  }

  /** reach: what the server is. Linux and macOS on x64 or arm64 only, as headless runs there. */
  private async reach(live: Live): Promise<string> {
    const r = await this.script(live, PROBE, 30_000);
    if (r.code !== 0 || !r.said.done) throw stop("other", `The check on ${this.called(live.run.target)} didn't finish${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    live.probe = r.said;
    const p = r.said;
    if (!socketOf(p.home)) throw stop("other", `Liner Code can't put its tunnel's end in your home folder on ${this.called(live.run.target)} (${(p.home || "none").slice(0, 60)}): it needs a plain path shorter than about 80 characters.`);
    if (live.update && (p.pairedid !== live.update || p.unpaired || !this.o.computers.list().some((c) => c.id === live.update))) throw stop("other", `The Liner Code on ${this.called(live.run.target)} isn't linked to this Mac any more, so nothing was changed there. Add that computer again.`);
    if (!platformOf(p.os, p.arch)) throw stop("platform", `Liner Code headless runs on Linux and macOS, on x64 or arm64. ${this.called(live.run.target)} is ${[p.os || "an unknown system", p.arch].filter(Boolean).join(" ")}.`);
    const system = p.name ? `${p.name.split(/\s+/)[0]}${p.release ? ` ${p.release}` : ""}` : p.os;
    const cores = Number(p.cores) > 0 ? `${Number(p.cores)} ${Number(p.cores) === 1 ? "core" : "cores"}` : "";
    const free = Number(p.free) > 0 ? `${(Number(p.free) / 1e9).toFixed(1)} GB free` : "";
    return [system, cores, free].filter(Boolean).join(" · ");
  }

  /** node: Node 24 or newer there, Liner's own first; fetched into Liner's own folder only when the person asked. */
  private async node(live: Live): Promise<string> {
    const p = live.probe!;
    const short = (v: string) => (versionOf(v) ?? []).join(".");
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
      throw stop("node", `${this.called(live.run.target)} has ${had}. Liner Code headless needs Node ${NODE_MAJOR} or newer, with npm.`);
    }
    const dist = this.o.nodeDist;
    const r = await this.script(live, fetchNodeScript(platform, dist ? { dist: dist.url, sha256: dist.sha256[platform] } : {}), 10 * 60_000);
    const fail = r.said.fail;
    const folder = folderWhy(this.called(live.run.target), fail);
    if (folder) throw stop("other", folder);
    if (fail === "fetcher") throw stop("other", `${this.called(live.run.target)} has neither curl nor wget to fetch Node with. Install Node ${NODE_MAJOR} on the server, then try again.`);
    if (fail === "download") throw stop("other", `${this.called(live.run.target)} couldn't download Node from nodejs.org. Install Node ${NODE_MAJOR} on the server, then try again.`);
    if (fail === "checksum") throw stop("other", `The Node ${this.called(live.run.target)} downloaded isn't the one Liner Code expects, so it wasn't used.`);
    if (r.code !== 0 || !newEnough(r.said.node)) throw stop("other", `Node didn't unpack on ${this.called(live.run.target)}${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    live.ownNode = true;
    p.ownnode = r.said.node;
    return `${short(r.said.node)} fetched`;
  }

  /** The Liner there stopped before the one just installed is started, unless a session began to work there since the update was asked for. */
  private async quitThere(live: Live, name: string) {
    // Stopped, or on its way to, also where the line breaks now: whatever comes of the rest, it is started again (unmake).
    live.quit = true;
    const r = await this.script(live, quitScript(Boolean(live.ownNode)), 60_000);
    if (r.said.busy) live.quit = false;
    if (r.said.busy) throw stop("other", Number(r.said.busy) > 0 ? busyWords(name, Number(r.said.busy)) : `Liner Code can't tell whether a session works on ${name} now, so it wasn't stopped. Try again in a moment.`);
    if (r.code !== 0 || !r.said.quit) throw stop("other", `The Liner Code on ${name} didn't stop for the update${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
  }

  /** copy: the package this Liner Code carries, over ssh's stdin, its SHA-256 checked there, installed with npm in Liner's own folder. */
  private async copy(live: Live): Promise<string> {
    const pack = this.o.computers.packInfo();
    if (!pack) throw stop("package", "This Liner Code carries no headless package to copy: it was built without npm run headless:pack.");
    const mb = `${(pack.bytes.length / 1e6).toFixed(1)} MB`;
    // An update puts it there whatever is: one of the same version may have been packed before this Mac's.
    if (live.probe!.app === VERSION && !live.update) return `${VERSION} · already there`;
    const up = await this.script(live, "", 10 * 60_000, pack.bytes);
    if (up.code !== 0) throw stop("other", `The package didn't reach ${this.called(live.run.target)}${lastLine(up.stderr) ? `: ${lastLine(up.stderr)}` : "."}`);
    const r = await this.script(live, installScript({ version: VERSION, sha256: pack.sha256, ownNode: Boolean(live.ownNode) }), 10 * 60_000);
    const folder = folderWhy(this.called(live.run.target), r.said.fail);
    if (folder) throw stop("other", folder);
    if (r.said.fail === "checksum") throw stop("other", `The package that reached ${this.called(live.run.target)} isn't the one this Mac sent, so it wasn't installed.`);
    if (r.said.fail === "npm") throw stop("other", `npm didn't install Liner Code headless on ${this.called(live.run.target)}${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    if (r.code !== 0 || !r.said.installed) throw stop("other", `Liner Code headless didn't install on ${this.called(live.run.target)}${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    live.probe!.app = VERSION;
    return `${VERSION} · ${mb} · checksum matches`;
  }

  /** start: Liner headless comes back after the server restarts, where the server has a way for that. Said as it is. */
  private async service(live: Live): Promise<string> {
    const r = await this.script(live, serviceScript(Boolean(live.ownNode)), 60_000);
    const j = jsonOf(r.stdout);
    if (r.code === 0 && j?.kind === "systemd") return j.linger ? "A user service: it comes back after a restart" : "A user service: it comes back when you sign in there";
    if (r.code === 0 && j?.kind === "launchd") return "A launch agent: it comes back when you sign in there";
    return "Running. It won't come back by itself after the server restarts";
  }

  /**
    `liner start` there, through the tunnel, with the code when there is one: the script waits for the socket to answer, the
    evidence that the forward is up. The computer it paired as is checked to be in the list here.
  */
  private async pair(live: Live, link: Link, code?: string): Promise<string> {
    const r = await this.script(live, pairScript({ ...(code ? { code } : {}), ownNode: Boolean(live.ownNode) }), 120_000);
    if (r.said.fail === "tunnel") throw stop("unreachable", `Liner Code headless on ${this.called(live.run.target)} couldn't reach this Mac through the SSH tunnel${link.alive || !link.error ? "." : `: ${link.error}`}`);
    const j = jsonOf(r.stdout);
    if (r.code !== 0 || !j || j.ok !== true) throw stop("other", `Liner Code headless on ${this.called(live.run.target)} didn't start${typeof j?.error === "string" ? `: ${j.error.slice(0, 200)}` : lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    const paired = (j.paired as { computerId?: unknown } | null | undefined)?.computerId;
    if (!code) return typeof paired === "string" ? paired : "";
    if (typeof paired !== "string" || !this.o.computers.list().some((c) => c.id === paired)) throw stop("other", `${this.called(live.run.target)} said it paired, but this Mac has no such computer.`);
    return paired;
  }

  /** pair: the computer heard from through this tunnel since it started, the evidence that it calls in this way. */
  private async heard(live: Live, id: string, link: Link) {
    const until = this.now() + HEARD_MS;
    for (;;) {
      if (live.cancelled) throw stop("other", "Stopped.");
      const seen = this.o.computers.list().find((c) => c.id === id)?.seenAt;
      if (link.alive && seen !== undefined && seen >= link.startedAt) return;
      if (this.now() >= until || (!link.alive && link.error)) throw stop("unreachable", `Liner Code headless on ${this.called(live.run.target)} paired, but hasn't called in through the SSH tunnel${link.error ? `: ${link.error}` : "."}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}

/**
  environments.start: a session of the person's own started on one of their environments, from Home. As liner_start does
  for an app (outside-tools.ts): the project's git origin to clone there, or a folder of its name; titled from the words;
  the model the person picked, checked against what that computer can run, else its first. Nothing runs on this Mac.
*/
export async function startOn(computers: Pick<Computers, "list" | "ofProject" | "startFor" | "pickFor" | "effortFor">, store: Store, p: { computerId?: unknown; projectId?: unknown; text?: unknown; agent?: unknown; effort?: unknown; files?: unknown }): Promise<Thread> {
  const c = computers.list().find((x) => x.id === p.computerId);
  if (!c) throw new Error("That environment isn't paired with this Mac any more.");
  if (computers.ofProject(p.projectId)) throw new Error("That project is an environment's own sessions. Pick one of this Mac's projects to start from.");
  const project = store.projects.find((x) => x.id === p.projectId);
  if (!project) throw new Error("There's no such project.");
  const message = typeof p.text === "string" ? p.text.trim() : "";
  if (!message) throw new Error("Write what the session should do.");
  if (message.length > 100_000) throw new Error("That message is too long to send to another computer.");
  const agent = p.agent === undefined || p.agent === null ? undefined : await computers.pickFor(c.id, p.agent);
  const effort = agent === undefined ? undefined : computers.effortFor(c.id, agent, p.effort);
  const repo = await originOf(project.path);
  const t = await computers.startFor({ computerId: c.id, message, title: titleFrom(message), folder: project.path.split(/[\\/]/).filter(Boolean).pop() ?? project.name, ...(repo ? { repo, own: true } : {}), ...(p.files !== undefined ? { files: p.files } : {}), ...(agent ? { agent } : {}), ...(effort !== undefined ? { effort } : {}) });
  if (!t) throw new Error("The session wasn't started.");
  return t;
}
