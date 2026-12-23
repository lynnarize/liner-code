/*
  The wall round what an agent's shell runs at Read only: the system itself refuses every write, whatever the command says. Which
  commands may run there is still decided first, by their shape (reads.ts); three reviews in turn found a command whose shape was read
  wrong, and this is what stands behind it.

  Claude Code takes the shell its Bash tool runs in from CLAUDE_CODE_SHELL (2.1.354, seen: its hooks and servers run in another). Liner
  Code gives it a small script named as the person's own shell, one for each process it starts. The script looks, each time, whether the
  session stands at Read only now (`still`, a file beside it): if not it becomes the person's shell, and if so it becomes that shell
  behind the wall. So a level lowered with the process running holds from its next command, an agent's in the background too, and one
  raised lets go again. The command the person sees and the one Claude Code's own rules read stay as the agent wrote them.

  On a Mac the wall is sandbox-exec: no write but to /dev/null and its like, the file Claude Code has its shell note its folder in, and
  a folder of the wall's own for a program's temporary files; no network; no signal to a process outside, nor a change to its priority;
  and no talk with the system's services but the few that name users and folders, as one of those could be asked to write for it (the
  preferences, the Finder). launchd isn't one of those to the sandbox: every process has a line to it that no rule here cuts, and
  launchctl starts, stops and ends the person's own services through it, so that program is refused by name. Another one that speaks
  launchd's own language would get through, and none of the commands known to only read (reads.ts) does. On Linux it is bwrap with everything read-only, where that is there and works. Anywhere else there is none, and the shape is
  all there is (SECURITY_MODEL.md). Where a wall should stand and doesn't, the command is refused, never run without it.

  A company's settings on this computer stand over Liner Code's, a shell named in them too, and then no command comes to this script.
  Claude Code is asked which shell it goes by before each command (claude.ts, holdStep), and the script notes that it ran, so one that
  didn't come through it is the last.

  git is told here too what it must not run (exec.ts, stillGit), for the same commands and only those: a commit the person's session
  makes after its level was raised runs its hooks as ever.
*/
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { accessSync, chmodSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { stillGit, which } from "./exec.ts";

/** The services of the system a reading command may ask: who a user or a group is, the clock's and the log's own, and where temporary files go. */
const SERVICES = ["com.apple.system.opendirectoryd.libinfo", "com.apple.system.opendirectoryd.membership", "com.apple.system.notification_center", "com.apple.system.logger", "com.apple.logd", "com.apple.bsd.dirhelper"];
const quoted = (s: string) => `"${s.replace(/(["\\])/g, "\\$1")}"`;
const word = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

/**
  The Mac's rules, the last that fits holding. FOLDER is the one file Claude Code's shell writes the folder it ended in to. `unread`: what
  the person's own sandbox settings keep from being read, which this wall takes over, as one sandbox can't stand in another.
*/
export const macRules = (own: string, unread: string[] = []) =>
  [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    '(allow file-write* (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (literal "/dev/dtracehelper") (literal "/dev/stdout") (literal "/dev/stderr") (regex #"^/dev/fd/"))',
    '(allow file-write* (literal (param "FOLDER")) (literal (string-append "/private" (param "FOLDER"))))',
    `(allow file-write* (subpath ${quoted(own)}))`,
    "(deny network*)",
    "(deny signal)",
    "(allow signal (target same-sandbox))",
    // renice and taskpolicy, on a process outside; the sandbox doesn't tell those from one's own, and nice runs its command all the same.
    "(deny system-sched)",
    '(deny process-exec (literal "/bin/launchctl"))',
    "(deny user-preference-write)",
    "(deny appleevent-send)",
    "(deny job-creation)",
    "(deny mach-lookup)",
    `(allow mach-lookup ${SERVICES.map((s) => `(global-name ${quoted(s)})`).join(" ")})`,
    // ps runs with rights of its own, which nothing in a sandbox may start; it writes nothing.
    '(allow process-exec (literal "/bin/ps") (with no-sandbox))',
    ...unread.map((r) => `(deny file-read* (regex #"${r}"))`),
    "",
  ].join("\n");

/** What stands on this computer: sandbox-exec, bwrap that works, or none. Looked at once. */
export type WallKind = "mac" | "bwrap" | "none";
let known: WallKind | undefined;
export function wallKind(): WallKind {
  if (known) return known;
  if (process.platform === "darwin") return (known = existsSync("/usr/bin/sandbox-exec") ? "mac" : "none");
  const bwrap = process.platform === "linux" ? which("bwrap", process.env) : undefined;
  return (known = bwrap && spawnSync(bwrap, ["--ro-bind", "/", "/", "--dev", "/dev", "--unshare-net", "--unshare-ipc", "--die-with-parent", "true"], { timeout: 5000 }).status === 0 ? "bwrap" : "none");
}

/** Said to the agent, and to the person on its row, where the wall couldn't be put up. */
export const NO_WALL = "Liner Code couldn't put up the wall that keeps a command from writing at Read only, so it didn't run this one.";
/** The same, where settings managed on this computer have Claude Code run its commands in a shell of theirs. */
export const OTHER_SHELL = "Settings managed on this computer have Claude Code run its commands in a shell of their own, so Liner Code can't keep one from writing at Read only, and it didn't run this one. Read files with the file tools instead.";

/**
  The script: `shell` the person's own, `dir` the wall's folder. Claude Code calls it with -c and one text, whose end notes the folder
  (`… && pwd -P >| /tmp/claude-1a2b-cwd`), and once with the text that takes down the person's shell settings, which starts with words of
  its own and must write them: no command of an agent's stands at the start of a text, so that one is told by its start. `cwd`: the
  session's folder, for the hooks its settings and yours name by now, each switched off by its name.
*/
export function script(shell: string, dir: string, kind: WallKind, cwd?: string) {
  const git = stillGit({}, false, cwd);
  const pairs = Array.from({ length: Number(git.GIT_CONFIG_COUNT ?? 0) }, (_, i) => [git[`GIT_CONFIG_KEY_${i}`], git[`GIT_CONFIG_VALUE_${i}`]]);
  const bwrap = kind === "bwrap" ? which("bwrap", process.env) : undefined;
  const stand =
    kind === "mac"
      ? [`set -- /usr/bin/sandbox-exec -f "$D/rules" -D FOLDER="$folder" "$S" "$@"`, `/usr/bin/sandbox-exec -f "$D/rules" -D FOLDER="$folder" /usr/bin/true >/dev/null 2>&1 || no_wall`]
      : kind === "bwrap"
        ? [
            // What listens under /run (the session's bus, systemd, Docker) would write for whoever asks, so none of it is there.
            `run="--tmpfs /run"; [ -e /run/current-system ] && run="--tmpfs /run/user --tmpfs /run/dbus"`,
            `keep=; [ "$folder" = /dev/null ] || { : >| "$folder" && keep="--bind $folder $folder"; }`,
            `B=${word(bwrap ?? "bwrap")}`,
            `"$B" --ro-bind / / --dev /dev $run --unshare-net --unshare-ipc --die-with-parent true >/dev/null 2>&1 || no_wall`,
            `set -- "$B" --ro-bind / / --dev /dev $run --bind "$D/tmp" "$D/tmp" $keep --unshare-net --unshare-ipc --die-with-parent "$S" "$@"`,
          ]
        : [`set -- "$S" "$@"`];
  return `#!/bin/sh
# Liner Code's: the shell of one agent process, behind a wall while its session stands at Read only (engine/src/wall.ts).
S=${word(shell)}
D=${word(dir)}
SHELL="$S"; export SHELL
[ -e "$D/ran" ] || { : >| "$D/ran"; } 2>/dev/null
[ -e "$D/still" ] || exec "$S" "$@"
last=; for last; do :; done
case "$last" in "
      \\\\builtin echo '--- claude-code-snapshot-started ---'"*) exec "$S" "$@";; esac
case "$last" in *liner-yes-*) yes="\${last#*liner-yes-}"; yes="\${yes%%[!0-9a-f]*}"; if [ -n "$yes" ] && rm "$D/yes-$yes" 2>/dev/null; then exec "$S" "$@"; fi;; esac
no_wall() { echo ${word(NO_WALL)} >&2; exit 126; }
folder="\${last##*pwd -P >| }"
case "$folder" in *[!A-Za-z0-9/._-]*|*..*) folder=;; esac
case "$folder" in /*/claude-*-cwd) ;; *) folder=/dev/null;; esac
TMPDIR="$D/tmp"; TMPPREFIX="$D/tmp/zsh"; export TMPDIR TMPPREFIX
n="\${GIT_CONFIG_COUNT:-0}"; case "$n" in *[!0-9]*) n=0;; esac
${pairs.map(([k, v], i) => `export "GIT_CONFIG_KEY_$((n + ${i}))"=${word(k)} "GIT_CONFIG_VALUE_$((n + ${i}))"=${word(v)}`).join("\n")}
export GIT_CONFIG_COUNT=$((n + ${pairs.length}))${Object.entries(git)
    .filter(([k]) => !k.startsWith("GIT_CONFIG_"))
    .map(([k, v]) => ` ${k}=${word(v)}`)
    .join("")}
${stand.join("\n")}
exec "$@"
`;
}

const json = (file: string): Record<string, unknown> => {
  try {
    const v = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const at = (v: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), v);
const runs = (file: unknown): file is string => {
  if (typeof file !== "string" || !/^(?:bash|zsh)$/.test(basename(file)) || !file.startsWith("/")) return false;
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};
const settingsOf = (env: NodeJS.ProcessEnv) => json(join(env.CLAUDE_CONFIG_DIR?.trim() || join(env.HOME || homedir(), ".claude"), "settings.json"));
/** The settings a company sets on this computer, which stand over Liner Code's, a file and a folder of more: with a shell of their own there, no wall of ours holds. Claude Code itself is asked first, as they can come other ways too (usesShell). */
const MANAGED = process.platform === "darwin" ? "/Library/Application Support/ClaudeCode" : "/etc/claude-code";
export function managedShell(folder = MANAGED) {
  let more: string[] = [];
  try {
    more = readdirSync(join(folder, "managed-settings.d")).filter((n) => n.endsWith(".json")).sort().map((n) => join(folder, "managed-settings.d", n));
  } catch {
    // None there.
  }
  return [join(folder, "managed-settings.json"), ...more].some((f) => at(json(f), "env", "CLAUDE_CODE_SHELL") !== undefined);
}
/** The shell a running Claude Code says it goes by, all its settings taken together (Query.getSettings): undefined where it can't say, an older one say. */
export async function usesShell(q: unknown, ms = 10_000): Promise<string | undefined> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const asked = (q as { getSettings?: () => Promise<unknown> }).getSettings?.();
    const said = asked && (await Promise.race([asked, new Promise((r) => (timer = setTimeout(() => r(undefined), ms)))]));
    const shell = at(said, "effective", "env", "CLAUDE_CODE_SHELL");
    return typeof shell === "string" ? shell : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** The person's own Claude sandbox: whether it is on, and what it keeps from being read, as patterns for the Mac's rules. */
export function ownSandbox(env: NodeJS.ProcessEnv, cwd?: string) {
  const files = [settingsOf(env), ...(cwd ? ["settings.json", "settings.local.json"].map((f) => json(join(cwd, ".claude", f))) : [])];
  const home = env.HOME || homedir();
  const paths = files.flatMap((s) => {
    const read = at(s, "sandbox", "filesystem", "denyRead");
    const kept = at(s, "sandbox", "credentials", "files");
    return [...(Array.isArray(read) ? read : []), ...(Array.isArray(kept) ? kept.map((k) => (typeof k === "string" ? k : at(k, "path"))) : [])].filter((p): p is string => typeof p === "string" && p !== "");
  });
  const unread = paths.flatMap((p) => {
    const full = p.startsWith("~/") ? join(home, p.slice(2)) : p === "~" ? home : p.startsWith("//") ? p.slice(1) : p.startsWith("/") ? p : cwd ? join(cwd, p) : undefined;
    if (!full) return [];
    let real = full;
    try {
      real = realpathSync(full);
    } catch {
      // A pattern, or not there yet.
    }
    return [...new Set([full, real])].map((f) => `^${f.replace(/[.+^${}()|[\]\\"]/g, "\\$&").replace(/\*\*\/?|\*|\?/g, (m) => (m === "?" ? "[^/]" : m === "*" ? "[^/]*" : ".*"))}(/.*)?$`);
  });
  return { on: files.some((s) => at(s, "sandbox", "enabled") === true), unread };
}

export type Wall = {
  /** The shell Claude Code is given (CLAUDE_CODE_SHELL). */
  shell: string;
  /** Puts the wall up or takes it down for the commands from now on. False where it should stand and can't: then no command may run. */
  still(on: boolean): boolean;
  /** Whether Claude Code came to this script for a shell yet, at any level. */
  ran(): boolean;
  /** Lets one command by that the person said yes to on its card (a side chat's): the text to run in its place, which this script knows once. */
  yes(command: string): string;
  /** Its folder goes with the process. */
  close(): void;
};

const swept = new Set<string>();
/** Folders an engine that died left behind, by the process that made them. */
function sweep(dir: string) {
  if (swept.has(dir)) return;
  swept.add(dir);
  for (const n of existsSync(dir) ? readdirSync(dir) : []) {
    const pid = Number(n.split("-")[0]);
    try {
      if (pid) process.kill(pid, 0);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ESRCH") rmSync(join(dir, n), { recursive: true, force: true });
    }
  }
}

/**
  A wall for one agent process, down until `still`, in the engine's data folder (`home`). That folder is always given: nothing here
  looks for one by itself, or a test or a script would write in the person's own. Undefined on Windows, whose shell isn't one of these.
*/
export function makeWall(env: NodeJS.ProcessEnv, cwd: string, home: string): Wall | undefined {
  if (process.platform === "win32") return undefined;
  if (!home) throw new Error("No data folder was given for the wall round Claude Code's shell (OpenOptions.home).");
  const root = join(home, "wall");
  const kind = wallKind();
  const shell = [at(settingsOf(env), "env", "CLAUDE_CODE_SHELL"), env.CLAUDE_CODE_SHELL, env.SHELL, which("zsh", env), which("bash", env), "/bin/zsh", "/bin/bash", "/usr/bin/bash"].find(runs);
  const managed = managedShell();
  const dir = join(root, `${process.pid}-${randomUUID().slice(0, 8)}`);
  let made = false;
  const file = join(dir, basename(shell ?? "/bin/bash"));
  /** Written, or written again where it isn't what it was: an agent at a higher level may have been at it. */
  const keep = () => {
    if (!shell || managed) return false;
    mkdirSync(join(dir, "tmp"), { recursive: true, mode: 0o700 });
    const real = realpathSync(dir);
    const { unread } = ownSandbox(env, cwd);
    for (const [f, text, mode] of [[file, script(shell, dir, kind, cwd), 0o500], [join(dir, "rules"), macRules(join(real, "tmp"), unread), 0o400]] as const) {
      if (existsSync(f) && readFileSync(f, "utf8") === text) continue;
      rmSync(f, { force: true, recursive: true });
      writeFileSync(f, text, { mode });
      chmodSync(f, mode);
    }
    return true;
  };
  try {
    sweep(root);
    made = keep();
  } catch {
    made = false;
  }
  return {
    shell: file,
    still(on) {
      try {
        if (!on) {
          rmSync(join(dir, "still"), { force: true });
          return true;
        }
        if (!keep()) return false;
        if (!existsSync(join(dir, "still"))) writeFileSync(join(dir, "still"), "");
        return made;
      } catch {
        return false;
      }
    },
    ran: () => existsSync(join(dir, "ran")),
    yes(command) {
      const token = randomBytes(16).toString("hex");
      writeFileSync(join(dir, `yes-${token}`), "");
      return `: liner-yes-${token}\n${command}`;
    },
    close: () => rmSync(dir, { recursive: true, force: true }),
  };
}
