/*
  Maintenance (Settings › Maintenance): what sessions leave behind, cleaned by the rules you turn on; what Liner Code runs
  for agent tools, which you may stop; the tools that failed this week; and when background checks wait for you (locked,
  or on battery). Every rule is off until you turn it on. A worktree a session works in, one with commits not pushed, the
  project's own checkout and anything outside Liner's worktree places are never deleted; branches and history always stay.
*/
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, relative, resolve, sep } from "node:path";
import type { BackgroundPolicy, CleanupItem, CleanupReport, CleanupRules, MaintenanceFailure, MachineLoad, Project, RunningProcess, Settings, StorageRoom, Thread } from "../../contracts/src/index.ts";
import { forget } from "./checkpoints.ts";
import { run } from "./exec.ts";
import { agentProcesses, machineLoad, type AgentLook } from "./machine.ts";
import { writeAtomic, type Store } from "./store.ts";
import { gitWontRemove } from "./worktrees.ts";

const DAY = 86_400_000;
const HOUR = 3_600_000;

/* ---------- When background checks run ---------- */

/** What the desktop shell last said of the Mac: locked, on battery. A headless engine never hears, so it never pauses. */
export type Power = { locked: boolean; battery: boolean };
let power: Power = { locked: false, battery: false };

/** The shell's word on the Mac (maintenance.power), each part kept until it says otherwise. */
export function setPower(p: Partial<Power>) {
  power = { locked: typeof p.locked === "boolean" ? p.locked : power.locked, battery: typeof p.battery === "boolean" ? p.battery : power.battery };
}
export const powerNow = (): Power => ({ ...power });

/** Balanced (the default) waits while the Mac is locked; Battery saver also on battery; Always never waits. */
export function pausedBy(policy: BackgroundPolicy | undefined, p: Power): boolean {
  if (policy === "always") return false;
  if (policy === "saver") return p.locked || p.battery;
  return p.locked;
}

/**
  Whether background checks (tool update looks, pull request refreshes, Security's watch) wait now. Only what runs by
  itself waits: a look you ask for (Look now, opening a list) always goes.
*/
export function backgroundPaused(settings: { background?: BackgroundPolicy }): boolean {
  return pausedBy(settings.background, power);
}

/* ---------- The rules ---------- */

const on = (d: number | null | undefined): d is number => typeof d === "number" && Number.isFinite(d) && d > 0;

/** The rules a project is cleaned by: its own, none ("never"), or everywhere's (unset or "inherit"). */
export function rulesFor(project: Pick<Project, "cleanup" | "cleanupRules">, settings: Pick<Settings, "cleanup">): CleanupRules | null {
  if (project.cleanup === "never") return null;
  if (project.cleanup === "own") return project.cleanupRules ?? {};
  return settings.cleanup ?? {};
}
/** Whether any worktree rule is on. */
export const treeRulesOn = (r: CleanupRules | null | undefined) => Boolean(r && (r.deleted || r.merged || on(r.idleDays) || on(r.settledDays) || r.unchanged));
/** Whether any rule at all is on, everywhere's or a project's own: only then does the hourly clean-up run. */
export function anyRuleOn(settings: Pick<Settings, "cleanup">, projects: Pick<Project, "cleanup" | "cleanupRules">[]): boolean {
  const own = (r: CleanupRules | null | undefined) => Boolean(r && (treeRulesOn(r) || r.snapshots || on(r.picturesDays) || on(r.logsDays)));
  return own(settings.cleanup) || projects.some((p) => p.cleanup === "own" && own(p.cleanupRules));
}

/** What git status shows in a worktree, counted: tracked files edited or deleted, files added, untracked and ignored files. */
export type LocalFiles = { edits: number; added: number; untracked: number; ignored: number };

/** `git status --porcelain=v1 -z` (with --ignored when asked) as counts; a rename's or copy's old path is a record of its own. */
export function localFilesOf(porcelain: string): LocalFiles {
  const out: LocalFiles = { edits: 0, added: 0, untracked: 0, ignored: 0 };
  const rec = porcelain.split("\0").filter(Boolean);
  for (let i = 0; i < rec.length; i++) {
    const xy = rec[i].slice(0, 2);
    if (xy === "??") out.untracked++;
    else if (xy === "!!") out.ignored++;
    else if (xy[0] === "A" || xy[1] === "A") out.added++;
    else out.edits++;
    if (/^[RC]|^.[RC]/.test(xy)) i++;
  }
  return out;
}

/**
  Whether what's in a worktree keeps it, by the rules' `keep`. "uncommitted" (the default): any change git status shows,
  new files not yet added included, as the session's own changes count them. "any-local": also a file git ignores (an .env,
  a build). "tracked-edits": only files the branch has that were edited or deleted; new files go with the folder.
*/
export function keepsFor(l: LocalFiles, keep: CleanupRules["keep"] = "uncommitted"): boolean {
  if (keep === "tracked-edits") return l.edits > 0;
  if (keep === "any-local") return l.edits + l.added + l.untracked + l.ignored > 0;
  return l.edits + l.added + l.untracked > 0;
}
/** git won't remove a worktree with these without --force: so the folder goes only once `keep` let them go too. */
export const needsForce = (l: LocalFiles) => l.edits + l.added + l.untracked > 0;

/** One of Liner's worktrees as the rules read it. */
export type TreeFacts = {
  /** The sessions that work in it now: none once they are all deleted. */
  sessions: { done?: boolean; archived?: boolean; updatedAt: number; working?: boolean; pr?: { number: number; state: string } }[];
  local: LocalFiles;
  /** Commits not on its upstream; with none, not on the default branch (by patch, so a squash or rebase counts as there). */
  unpushed: number;
  /** Commits of its own since it was made. */
  own: number;
  /** Its pull request merged (its number), or its commits are on the default branch: null when neither. */
  merged: { pr?: number } | null;
  /** The last time a session worked in it, a commit was made or a file changed. */
  lastUsedAt: number;
  /** Why git itself won't remove it (locked, holding submodules, another worktree inside with work in it). */
  refuses?: string | null;
};

/** How long a worktree with no commits of its own sits before `unchanged` takes it: a session just begun hasn't committed yet. */
export const UNCHANGED_AFTER = DAY;

const days = (ms: number) => {
  const n = Math.floor(ms / DAY);
  return `${n} ${n === 1 ? "day" : "days"}`;
};

/** The first rule that would take a worktree, in its own words; null when none would. */
export function matchRule(f: TreeFacts, r: CleanupRules, now: number): string | null {
  const alive = f.sessions.length > 0;
  if (r.deleted && !alive) return "Its session was deleted";
  if (r.merged && f.merged) return f.merged.pr ? `Merged in #${f.merged.pr}` : "Its branch is merged";
  if (on(r.settledDays) && alive && f.sessions.every((s) => s.done || s.archived)) {
    const since = now - Math.max(...f.sessions.map((s) => s.updatedAt));
    if (since >= r.settledDays * DAY) return `Its session settled ${days(since)} ago`;
  }
  if (on(r.idleDays) && now - f.lastUsedAt >= r.idleDays * DAY) return `Not used for ${days(now - f.lastUsedAt)}`;
  if (r.unchanged && f.own === 0 && now - f.lastUsedAt >= UNCHANGED_AFTER) return "No commits of its own";
  return null;
}

/** What keeps a worktree a rule would take, in the words the report shows; null when nothing does. */
export function keepReason(f: TreeFacts, r: CleanupRules): string | null {
  if (f.sessions.some((s) => s.working)) return "Kept: a session is working in it";
  if (f.unpushed === Infinity || f.own === Infinity) return "Kept: git couldn't say what's in it";
  if (f.unpushed > 0) return `Kept: ${f.unpushed === 1 ? "a commit" : `${f.unpushed} commits`} not pushed`;
  const keep = r.keep ?? "uncommitted";
  if (keepsFor(f.local, keep)) return keep === "any-local" ? "Kept: local files" : keep === "tracked-edits" ? "Kept: edited files" : "Kept: uncommitted changes";
  if (f.refuses) return `Kept: ${f.refuses}`;
  return null;
}

/** A worktree's fate: null when no rule is after it, else removed (why the rule took it) or kept (what kept it). */
export function decide(f: TreeFacts, r: CleanupRules, now: number): { remove: boolean; why: string } | null {
  const why = matchRule(f, r, now);
  if (!why) return null;
  const kept = keepReason(f, r);
  return kept ? { remove: false, why: kept } : { remove: true, why };
}

/* ---------- Reading a worktree ---------- */

// Nothing here can wait on a password prompt nobody sees, or print a signature among what's read back.
const git = (cwd: string, args: string[], input?: string) => run("git", ["-c", "log.showSignature=false", ...args], { cwd, timeout: 120_000, input: input ?? "", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
const ok = async (cwd: string, args: string[]) => (await git(cwd, args)).code === 0;
const out = async (cwd: string, args: string[]) => {
  const r = await git(cwd, args);
  return r.code === 0 ? r.stdout.trim() : "";
};

/** The default branch's refs there are: origin's (as last fetched), then the local main or master; a merge into either counts. */
export async function defaultRefs(repo: string): Promise<string[]> {
  const refs: string[] = [];
  const head = await out(repo, ["rev-parse", "--abbrev-ref", "origin/HEAD"]);
  if (head && head !== "origin/HEAD") refs.push(head);
  const local = head ? head.replace(/^origin\//, "") : "";
  for (const b of [local, "main", "master"].filter(Boolean)) {
    if (await ok(repo, ["rev-parse", "--verify", "-q", `refs/heads/${b}`])) {
      refs.push(b);
      break;
    }
  }
  return [...new Set(refs)];
}

/** Patch ids of a diff or a log -p, one per commit (or one for a whole diff). */
async function patchIds(cwd: string, patch: string): Promise<string[]> {
  if (!patch.trim()) return [];
  const r = await git(cwd, ["patch-id", "--stable"], patch);
  return r.code === 0 ? r.stdout.split("\n").map((l) => l.split(" ")[0]).filter(Boolean) : [];
}

/**
  Whether a branch's commits since `base` are on `main` though their hashes aren't: each by its patch (a rebase, a
  cherry-pick), or all of them as one (a squash merge), against main's last 300 commits since they parted.
*/
async function landedByPatch(cwd: string, main: string, base: string): Promise<boolean> {
  const cherry = await git(cwd, ["cherry", main, "HEAD", base]);
  if (cherry.code !== 0) return false;
  const lines = cherry.stdout.split("\n").filter(Boolean);
  if (!lines.length) return false;
  if (lines.every((l) => l.startsWith("-"))) return true;
  const fork = await out(cwd, ["merge-base", main, "HEAD"]);
  if (!fork) return false;
  const whole = await patchIds(cwd, (await git(cwd, ["diff", "--no-color", "--no-ext-diff", "--no-textconv", fork, "HEAD"])).stdout);
  if (!whole.length) return false;
  const theirs = await patchIds(cwd, (await git(cwd, ["log", "-p", "--no-color", "--no-ext-diff", "--no-textconv", "--no-merges", "-n", "300", `${fork}..${main}`])).stdout);
  return theirs.includes(whole[0]);
}

/** A count git printed; a read that failed is never none (Infinity), so whatever it was counting keeps the worktree. */
export const countOf = (r: { code: number; stdout: string }) => {
  const n = r.code === 0 && /^\d+$/.test(r.stdout.trim()) ? Number(r.stdout.trim()) : NaN;
  return Number.isFinite(n) ? n : Infinity;
};
/** The commits a list of git's prints, one hash a line; null when the read failed. */
const hashes = (r: { code: number; stdout: string }) => (r.code === 0 ? r.stdout.split("\n").map((l) => l.trim()).filter(Boolean) : null);

/**
  What the rules need to know of one worktree (`root`, of the checkout `repo`), read with git and nothing changed. A session's
  pull request seen merged is in `sessions`. `withIgnored`: count ignored files too (any-local). Whatever git can't read keeps
  it: a count that failed is Infinity, never 0.
*/
export async function treeFacts(repo: string, root: string, o: { sessions: TreeFacts["sessions"]; withIgnored?: boolean }): Promise<TreeFacts> {
  const status = await statusOf(root, o.withIgnored);
  // A worktree git can't read keeps itself: counted as a change, so no rule takes it.
  const local = status.code === 0 ? localFilesOf(status.stdout) : { edits: 1, added: 0, untracked: 0, ignored: 0 };
  const branch = await out(root, ["symbolic-ref", "-q", "--short", "HEAD"]);
  const mains = await defaultRefs(repo);
  // What stands for "somewhere else" when there's no default branch (a trunk, a develop): the other local branches, never its own.
  const elsewhere = mains.length ? mains : [...(branch ? [`--exclude=${branch}`] : []), "--branches"];
  // Where its branch began: the first entry of the branch's own log, else where it parted from the default branch. With
  // neither (no default branch, a log that expired or a rebase), its own commits are those no other branch or remote has.
  const born = branch ? (await out(root, ["reflog", "show", "--format=%H", `refs/heads/${branch}`])).split("\n").filter(Boolean).at(-1) : undefined;
  const fork = mains.length ? await out(root, ["merge-base", mains[0], "HEAD"]) : "";
  const base = born && (await ok(root, ["merge-base", "--is-ancestor", born, "HEAD"])) ? born : fork;
  const own = countOf(await git(root, base ? ["rev-list", "--count", `${base}..HEAD`] : ["rev-list", "--count", "HEAD", "--not", ...elsewhere, "--remotes"]));

  // Merged: its pull request merged, or its own commits are on a default branch (as they are, or by patch).
  const pr = o.sessions.find((s) => s.pr?.state === "MERGED")?.pr?.number;
  let landed = false;
  if (own > 0 && base) {
    for (const m of mains) {
      if ((await ok(root, ["merge-base", "--is-ancestor", "HEAD", m])) || (await landedByPatch(root, m, base))) {
        landed = true;
        break;
      }
    }
  }
  const merged = pr !== undefined ? { pr } : landed ? {} : null;

  // Not pushed: ahead of its upstream. With none (never pushed, detached, or its remote branch deleted after a merge): the
  // commits no remote has and the default branch hasn't either, by hash or by patch, unless the whole of it landed as one
  // squash. A merged pull request alone says nothing of a commit made after it, so it never stands in for this.
  let unpushed = 0;
  const upstream = branch ? await out(root, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]) : "";
  if (upstream) unpushed = countOf(await git(root, ["rev-list", "--count", "@{u}..HEAD"]));
  else if (!(landed && own !== Infinity)) {
    const list = hashes(await git(root, ["rev-list", "HEAD", "--not", ...elsewhere, "--remotes"]));
    if (!list) unpushed = Infinity;
    else {
      // Those a default branch has by patch (a rebase or a one-commit squash) aren't lost with the folder.
      const there = new Set<string>();
      for (const m of mains) {
        const c = await git(root, ["cherry", m, "HEAD"]);
        if (c.code === 0) for (const l of c.stdout.split("\n")) if (l.startsWith("- ")) there.add(l.slice(2).trim());
      }
      unpushed = list.filter((h) => !there.has(h)).length;
    }
  }

  // Last used: a session's last word, its last commit, git's last touch of its index, a changed file's last write.
  const stamps = o.sessions.map((s) => s.updatedAt);
  const commit = Number(await out(root, ["log", "-1", "--format=%ct"])) * 1000;
  if (commit) stamps.push(commit);
  const index = await out(root, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  for (const f of [index, ...changedPaths(status.stdout).slice(0, 200).map((p) => join(root, p))]) {
    try {
      if (f) stamps.push(statSync(f).mtimeMs);
    } catch {
      // gone between status and now
    }
  }
  return { sessions: o.sessions, local, unpushed, own, merged, lastUsedAt: stamps.length ? Math.max(...stamps) : 0, refuses: await gitWontRemove(repo, root) };
}

/**
  What git status shows in a worktree, read without writing anything: a plain status refreshes the index and writes it back,
  which would make a worktree nobody used look used this hour, and could hold index.lock under a session's own git step.
*/
const statusOf = (root: string, withIgnored?: boolean) => git(root, ["--no-optional-locks", "status", "--porcelain=v1", "-z", "--ignore-submodules=none", "--untracked-files=all", ...(withIgnored ? ["--ignored"] : [])]);

/** The paths git status named (not ignored ones), each once. */
function changedPaths(porcelain: string): string[] {
  const rec = porcelain.split("\0").filter(Boolean);
  const paths: string[] = [];
  for (let i = 0; i < rec.length; i++) {
    if (!rec[i].startsWith("!!")) paths.push(rec[i].slice(3));
    if (/^[RC]|^.[RC]/.test(rec[i].slice(0, 2))) i++;
  }
  return paths;
}

/** A folder's size on disk: du where there is one, else a walk that doesn't follow links. 0 when it can't be read. */
export async function sizeOf(path: string): Promise<number> {
  if (process.platform !== "win32") {
    const r = await run("du", ["-sk", path], { timeout: 60_000 });
    const kb = Number(r.stdout.trim().split(/\s/)[0]);
    if (Number.isFinite(kb) && kb >= 0 && r.stdout.trim()) return kb * 1024;
  }
  let total = 0;
  const walk = async (p: string): Promise<void> => {
    const st = await lstat(p).catch(() => null);
    if (!st) return;
    if (!st.isDirectory()) return void (total += st.size);
    for (const name of await readdir(p).catch(() => [] as string[])) await walk(join(p, name));
  };
  await walk(path);
  return total;
}

/**
  Folders' sizes, each read from the disk once: the storage bar and what its button would free are read together, and a large worktree takes a
  while. A place worktrees are kept in is read in one go, which says the size of each folder in it (two levels down) as well.
*/
export class Sizes {
  private known = new Map<string, Promise<number>>();
  of(path: string): Promise<number> {
    const at = realOf(path);
    const said = this.known.get(at) ?? sizeOf(at);
    this.known.set(at, said);
    return said;
  }
  async place(dir: string): Promise<number> {
    if (process.platform !== "win32") {
      const r = await run("du", ["-k", "-d", "2", dir], { timeout: 120_000 });
      for (const l of r.stdout.split("\n")) {
        const m = /^(\d+)\s+(.+)$/.exec(l);
        if (m) this.known.set(m[2], Promise.resolve(Number(m[1]) * 1024));
      }
    }
    return this.of(dir);
  }
}

/** Folders a tool makes again from what is in the branch: named last among what goes, since nobody misses them. */
export const MADE_AGAIN = /^(node_modules|dist|build|out|target|coverage|vendor|venv|\.venv|__pycache__|\.next|\.nuxt|\.turbo|\.cache|\.parcel-cache|\.gradle|\.DS_Store|Pods|DerivedData)$/;
/** The names of what is in a worktree and in no branch: new files never committed, and what git ignores (a folder of them as one name). */
export async function looseIn(root: string): Promise<string[]> {
  const r = await git(root, ["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=normal", "--ignored"]);
  const names = r.stdout.split("\0").filter((l) => /^(\?\?|!!|A.|.A) /.test(l)).map((l) => basename(l.slice(3)));
  return [...new Set(names)].sort((a, b) => Number(MADE_AGAIN.test(a)) - Number(MADE_AGAIN.test(b)) || a.localeCompare(b));
}
/** What git status shows in a worktree, ignored files counted too; null when git can't say. */
export async function filesIn(root: string): Promise<LocalFiles | null> {
  const r = await statusOf(root, true);
  return r.code === 0 ? localFilesOf(r.stdout) : null;
}
/** Whether a worktree is on a commit no branch, tag or remote has: gone with the folder, since only its own checkout knew of it. */
export async function onNoBranch(root: string): Promise<boolean> {
  const r = await git(root, ["for-each-ref", "--count=1", "--format=%(refname)", "--contains=HEAD", "refs/heads/", "refs/tags/", "refs/remotes/"]);
  return r.code !== 0 || !r.stdout.trim();
}
/** Which repository a checkout is of: two projects can share one. */
export async function repoOf(cwd: string): Promise<string> {
  const common = await out(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  return realOf(common || cwd);
}

/* ---------- Failures this week ---------- */

const FAILURES_KEPT = 50;
const failuresFile = (home: string) => join(home, "failures.json");
/** The failures of the last seven days, the newest fifty, oldest first. */
export const keptFailures = (list: MaintenanceFailure[], now: number) => list.filter((f) => f && typeof f.at === "number" && now - f.at < 7 * DAY && f.at <= now + HOUR).slice(-FAILURES_KEPT);
export function failuresOf(home: string, now = Date.now()): MaintenanceFailure[] {
  try {
    const v = JSON.parse(readFileSync(failuresFile(home), "utf8")) as unknown;
    return Array.isArray(v) ? keptFailures(v as MaintenanceFailure[], now) : [];
  } catch {
    return [];
  }
}
/** A tool that didn't start, or whose server stopped answering: kept for Maintenance to say later. Never throws. */
export function noteFailure(home: string, f: { tool?: string; words: string }, now = Date.now()) {
  try {
    const words = f.words.trim().split("\n")[0].slice(0, 300);
    if (!words) return;
    writeAtomic(failuresFile(home), JSON.stringify(keptFailures([...failuresOf(home, now), { at: now, ...(f.tool ? { tool: f.tool } : {}), words }], now)));
  } catch {
    // a full disk: the failure itself is still on the session's timeline
  }
}

/* ---------- Liner's own files ---------- */

/** Where the desktop shell writes the engine's log (desktop/src/engine.ts logDir), found the same way. */
export function logDirOf(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  if (env.LINER_HOME) return join(env.LINER_HOME, "logs");
  return process.platform === "darwin" ? join(home, "Library/Logs/Liner Code") : join(home, ".liner-code", "logs");
}
/** Pictures and recordings: what the Browser and a simulator attach as you send them, by kind. */
const PICTURE = /\.(png|jpe?g|gif|webp|heic|avif|bmp|tiff?|mp4|mov|webm|m4v)$/i;
/** Old log files: every .log (and a rotated .log.N) but the one being written now. */
const ANY_LOG = (name: string) => /\.log(?:\.\d+)?$/i.test(name);
const OLD_LOG = (name: string) => name !== "engine.log" && ANY_LOG(name);

/** Files in `dir` (and, with `deep`, its folders one level down) that `match` and were last written before `before`. */
function oldFiles(dir: string, match: (name: string) => boolean, before: number, deep: boolean): { path: string; bytes: number }[] {
  const found: { path: string; bytes: number }[] = [];
  const look = (d: string, depth: number) => {
    let names: string[];
    try {
      names = readdirSync(d);
    } catch {
      return;
    }
    for (const name of names) {
      const p = join(d, name);
      let st;
      try {
        // A link is never followed: one to a folder of pictures elsewhere would have those deleted as if they were Liner's.
        st = lstatSync(p, { throwIfNoEntry: false });
      } catch {
        continue;
      }
      if (!st) continue;
      if (st.isDirectory()) {
        if (depth > 0) look(p, depth - 1);
      } else if (st.isFile() && match(name) && st.mtimeMs < before) found.push({ path: p, bytes: st.size });
    }
  };
  look(dir, deep ? 1 : 0);
  return found;
}

/* ---------- A process and what it started ---------- */

/** From `ps -A -o pid=,ppid=,pgid=`: whether `pid` leads its own group, and it with every process under it. */
export function familyOf(ps: string, pid: number): { group: boolean; pids: number[] } {
  const rows = ps.split("\n").flatMap((l) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)/.exec(l);
    return m ? [{ pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]) }] : [];
  });
  const pids = [pid];
  for (let i = 0; i < pids.length; i++) for (const r of rows) if (r.ppid === pids[i] && !pids.includes(r.pid)) pids.push(r.pid);
  return { group: rows.some((r) => r.pid === pid && r.pgid === pid), pids };
}
async function familyNow(pid: number) {
  const r = await run("ps", ["-A", "-o", "pid=,ppid=,pgid="], { timeout: 10_000 });
  return r.code === 0 ? familyOf(r.stdout, pid) : { group: false, pids: [pid] };
}

/* ---------- The sweep ---------- */

type Deps = {
  store: Store;
  /** A session at work now: a turn running or its worktree still being set up. */
  working: (threadId: string) => boolean;
  /** Where Liner puts worktrees ("Where worktrees live"). */
  worktreeRoot: () => string;
  /** Liner Code made this session's worktree, not you. */
  madeHere: (w: NonNullable<Thread["worktree"]>) => boolean;
  /** A project another computer's sessions stand for: its folders aren't on this Mac. */
  elsewhere?: (projectId: string) => boolean;
  /** What What's running knows of sessions that ps doesn't. */
  look?: () => AgentLook;
  logDir?: string;
  now?: () => number;
  /** How a process is signalled (tests). */
  kill?: (pid: number, signal: NodeJS.Signals | 0) => void;
  /** Whether a process leads its own group, and it with every process under it (tests). */
  family?: (pid: number) => Promise<{ group: boolean; pids: number[] }>;
  processes?: () => Promise<RunningProcess[]>;
  load?: () => Promise<MachineLoad>;
};

const realOf = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};
const inside = (dir: string, p: string) => {
  const rel = relative(dir, p);
  return Boolean(rel) && !rel.startsWith("..") && !rel.startsWith(sep) && !/^[a-zA-Z]:/.test(rel);
};

export class Maintenance {
  private d: Deps;
  private chain: Promise<unknown> = Promise.resolve();
  private timers: NodeJS.Timeout[] = [];
  private soon = new Map<CleanupReport["trigger"], NodeJS.Timeout>();
  private off?: () => void;
  private seen = "";
  constructor(d: Deps) {
    this.d = d;
  }
  private now() {
    return this.d.now?.() ?? Date.now();
  }
  private file() {
    return join(this.d.store.home, "maintenance.json");
  }

  /** The last clean-up that changed anything or looked (not a dry run), kept across launches. */
  last(): CleanupReport | null {
    try {
      const v = JSON.parse(readFileSync(this.file(), "utf8")) as { last?: CleanupReport };
      return v.last && typeof v.last.at === "number" && Array.isArray(v.last.items) ? v.last : null;
    } catch {
      return null;
    }
  }

  /** The rules as they stand, said as one string, so a save that changed them can be told from one that didn't. */
  private rulesKey() {
    const s = this.d.store;
    return JSON.stringify([s.settings.cleanup ?? null, s.projects.map((p) => [p.id, p.cleanup ?? null, p.cleanupRules ?? null])]);
  }
  private rulesOn() {
    return anyRuleOn(this.d.store.settings, this.d.store.projects);
  }

  /**
    Hourly while any rule is on; shortly after a session is deleted; a little after the rules change (so stepping a day count
    down past a worktree's age doesn't take it on the way).
  */
  start() {
    this.seen = this.rulesKey();
    this.timers.push(setInterval(() => void (this.rulesOn() && this.clean("hourly").catch((e) => console.error("[maintenance]", e))), HOUR));
    // One missed while Liner Code was shut runs a little after it opens.
    const last = this.last();
    if (!last || this.now() - last.at > HOUR) this.timers.push(setTimeout(() => void (this.rulesOn() && this.clean("hourly").catch((e) => console.error("[maintenance]", e))), 2 * 60_000));
    for (const t of this.timers) t.unref?.();
    this.off = this.d.store.on((e) => {
      if (e.type === "thread.removed") this.later("session-deleted", 3000);
      else if (e.type === "settings" || e.type === "project") {
        const key = this.rulesKey();
        if (key === this.seen) return;
        this.seen = key;
        this.later("rules-changed", 20_000);
      }
    });
  }
  stop() {
    for (const t of [...this.timers, ...this.soon.values()]) clearTimeout(t);
    this.timers = [];
    this.soon.clear();
    this.off?.();
    this.off = undefined;
  }
  private later(trigger: CleanupReport["trigger"], ms: number) {
    clearTimeout(this.soon.get(trigger));
    const t = setTimeout(() => {
      this.soon.delete(trigger);
      if (this.rulesOn()) void this.clean(trigger).catch((e) => console.error("[maintenance]", e));
    }, ms);
    t.unref?.();
    this.soon.set(trigger, t);
  }

  /** One clean-up, after any still going: `dry` touches nothing and isn't kept as the last run. */
  clean(trigger: CleanupReport["trigger"], dry = false, sizes = new Sizes()): Promise<CleanupReport> {
    const go = () => this.sweep(trigger, dry, sizes);
    const p = this.chain.then(go, go);
    this.chain = p.catch(() => {});
    return p;
  }

  private async sweep(trigger: CleanupReport["trigger"], dry: boolean, sizes: Sizes): Promise<CleanupReport> {
    const { store } = this.d;
    const now = this.now();
    const items: CleanupItem[] = [];
    const root = realOf(this.d.worktreeRoot());
    const mine = store.projects.filter((p) => p.git && !p.demoFor && !this.d.elsewhere?.(p.id) && existsSync(p.path));
    // Projects can share a repository (one is a folder inside another's): its worktrees are listed from each. One whose
    // sessions are all gone is decided by one of them only, the project at the repository's top (else the first of them),
    // so another's rules never reach it, whatever that one is set to.
    const repos = new Map<string, { common: string; top: boolean }>();
    for (const p of mine) {
      const [common, top] = await Promise.all([out(p.path, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), out(p.path, ["rev-parse", "--show-toplevel"])]);
      repos.set(p.id, { common: common ? realOf(common) : realOf(p.path), top: Boolean(top) && realOf(top) === realOf(p.path) });
    }
    const ownerOf = (common: string) => {
      const same = mine.filter((q) => repos.get(q.id)?.common === common);
      return (same.find((q) => repos.get(q.id)?.top) ?? same[0])?.id;
    };
    for (const p of mine) {
      const rules = rulesFor(p, store.settings);
      if (!rules) continue;
      try {
        if (treeRulesOn(rules)) items.push(...(await this.trees(p, rules, root, now, dry, ownerOf(repos.get(p.id)!.common) === p.id, sizes)));
        if (rules.snapshots) items.push(...(await this.snapshots(p, dry)));
      } catch (e) {
        items.push({ kind: "worktree", name: p.name, projectId: p.id, why: `Couldn't look: ${e instanceof Error ? e.message : String(e)}`, bytes: 0, outcome: "failed" });
      }
    }
    const own = store.settings.cleanup ?? {};
    if (on(own.picturesDays)) items.push(...this.files("pictures", "Browser pictures", join(store.home, "attachments"), (n) => PICTURE.test(n), own.picturesDays, now, true, dry));
    if (on(own.logsDays)) items.push(...this.files("logs", "Engine logs", this.d.logDir ?? logDirOf(), OLD_LOG, own.logsDays, now, false, dry));
    const report: CleanupReport = { at: now, trigger, bytes: items.reduce((n, i) => n + (i.outcome === "removed" ? i.bytes : 0), 0), items };
    if (!dry) {
      try {
        writeAtomic(this.file(), JSON.stringify({ last: report }));
      } catch (e) {
        console.error("[maintenance] couldn't keep the report:", e);
      }
    }
    return report;
  }

  /**
    One project's worktrees in Liner's places, each taken or kept by the rules: those of its own sessions, and, when it is its
    repository's owner (`orphans`), those whose sessions are all gone.
  */
  private async trees(p: Project, rules: CleanupRules, root: string, now: number, dry: boolean, orphans: boolean, sizes: Sizes): Promise<CleanupItem[]> {
    const { store } = this.d;
    const items: CleanupItem[] = [];
    const list = await git(p.path, ["worktree", "list", "--porcelain"]);
    if (list.code !== 0) return items;
    const blocks = list.stdout.split(/\r?\n\r?\n/).map((b) => b.split(/\r?\n/)).filter((l) => l[0]?.startsWith("worktree "));
    const innerPlace = realOf(join(p.path, ".worktrees"));
    // Every project's folder, this one's and the rest: one added from inside a worktree (or found there again with Find it…)
    // has its sessions working in it with no worktree of theirs naming it, so it would read as one whose sessions are gone.
    const folders = store.projects.map((q) => realOf(q.path));
    const usersOf = (real: string) => store.threads.filter((t) => t.worktree && !t.remote && realOf(t.worktree.root ?? t.worktree.path) === real);
    for (const [n, lines] of blocks.entries()) {
      const path = lines[0].slice(9);
      // The first is the repository's own checkout. One whose folder is missing is left as git has it: it may be on a disk
      // not mounted now, or another tool's, so nothing here prunes it.
      if (n === 0 || !existsSync(path)) continue;
      const real = realOf(path);
      if (folders.some((f) => f === real || inside(real, f)) || (!inside(root, real) && !inside(innerPlace, real))) continue;
      const users = usersOf(real);
      // Another project's sessions' worktree is that project's to clean, by its rules; one with none left, the owner's.
      if (users.some((t) => t.projectId !== p.id) || (!users.length && !orphans)) continue;
      // A Teamwork writer's worktree (swarm.ts names it swarm-<last six of its session's id>-<name>) is its team's while that session is.
      const team = /^swarm-([a-zA-Z0-9]+)-/.exec(basename(path))?.[1];
      if (team !== undefined && store.threads.some((t) => (t.id.replace(/[^a-zA-Z0-9]/g, "").slice(-6) || "s") === team)) continue;
      const ours = users.length ? users.every((t) => this.d.madeHere(t.worktree!)) : /^th_/.test(basename(path)) || team !== undefined;
      if (!ours) continue;
      const branch = lines.find((l) => l.startsWith("branch "))?.slice(7).replace(/^refs\/heads\//, "");
      const name = branch ?? basename(path);
      const sessions = (): TreeFacts["sessions"] => users.map((t) => ({ done: t.done, archived: t.archived, updatedAt: t.updatedAt, working: this.d.working(t.id) || Boolean(t.lives ?? t.guest), ...(t.pr ? { pr: { number: t.pr.number, state: t.pr.state } } : {}) }));
      const facts = await treeFacts(p.path, path, { sessions: sessions(), withIgnored: rules.keep === "any-local" });
      const verdict = decide(facts, rules, now);
      if (!verdict) continue;
      if (!verdict.remove) {
        items.push({ kind: "worktree", name, projectId: p.id, why: verdict.why, bytes: 0, outcome: "kept" });
        continue;
      }
      const bytes = await sizes.of(path);
      if (dry) {
        items.push({ kind: "worktree", name, projectId: p.id, path, why: verdict.why, bytes, outcome: "removed" });
        continue;
      }
      // It was read a while ago (its size alone can take seconds): a session may have started in it since, one of its own or a
      // new one carrying on there, and a file may have changed. Asked again just before, so what was read then decides nothing.
      const present = usersOf(real);
      if (present.some((t) => this.d.working(t.id) || t.lives || t.guest || !users.some((u) => u.id === t.id))) {
        items.push({ kind: "worktree", name, projectId: p.id, why: "Kept: a session is working in it", bytes: 0, outcome: "kept" });
        continue;
      }
      const again = await statusOf(path, rules.keep === "any-local");
      const local = again.code === 0 ? localFilesOf(again.stdout) : null;
      if (!local || keepsFor(local, rules.keep)) {
        items.push({ kind: "worktree", name, projectId: p.id, why: !local ? "Kept: git couldn't say what's in it" : keepReason({ ...facts, local, refuses: null }, rules) ?? "Kept: uncommitted changes", bytes: 0, outcome: "kept" });
        continue;
      }
      const r = await git(p.path, ["-c", "status.showUntrackedFiles=normal", "worktree", "remove", ...(needsForce(local) ? ["--force"] : []), "--", path]);
      const failed = r.code !== 0 ? (r.stderr || r.stdout).trim().split("\n").pop()?.replace(/^(?:fatal|error):\s*/, "") || "git wouldn't remove it" : null;
      items.push(failed ? { kind: "worktree", name, projectId: p.id, why: `Couldn't remove: ${failed}`, bytes: 0, outcome: "failed" } : { kind: "worktree", name, projectId: p.id, path, why: verdict.why, bytes, outcome: "removed" });
    }
    return items;
  }

  /** Undo points (refs/liner/<session>/…) of sessions that are gone: one forget each, as deleting the session does. */
  private async snapshots(p: Project, dry: boolean): Promise<CleanupItem[]> {
    const r = await git(p.path, ["for-each-ref", "--format=%(refname)", "refs/liner/"]);
    if (r.code !== 0) return [];
    const live = new Set(this.d.store.threads.map((t) => t.id));
    const gone = [...new Set(r.stdout.split("\n").map((l) => /^refs\/liner\/(th_[^/]+)\//.exec(l.trim())?.[1]).filter((x): x is string => Boolean(x) && !live.has(x!)))];
    if (!gone.length) return [];
    let failed = 0;
    if (!dry) for (const id of gone) await forget(p.path, id).catch(() => void failed++);
    const why = `${gone.length} deleted ${gone.length === 1 ? "session" : "sessions"}`;
    return [{ kind: "snapshots", name: "Undo points", projectId: p.id, why: failed ? `${why}, ${failed} couldn't go` : why, bytes: 0, outcome: failed === gone.length ? "failed" : "removed" }];
  }

  /** Liner's own old files of a kind, as one line of the report. */
  private files(kind: "pictures" | "logs", name: string, dir: string, match: (n: string) => boolean, d: number, now: number, deep: boolean, dry: boolean): CleanupItem[] {
    const old = oldFiles(dir, match, now - d * DAY, deep);
    if (!old.length) return [];
    let bytes = 0;
    let failed = 0;
    for (const f of old) {
      try {
        if (!dry) rmSync(f.path, { force: true });
        bytes += f.bytes;
      } catch {
        failed++;
      }
    }
    return [{ kind, name, why: `Older than ${d} ${d === 1 ? "day" : "days"}${failed ? `, ${failed} couldn't go` : ""}`, bytes, outcome: failed === old.length ? "failed" : "removed" }];
  }

  /** What Liner Code keeps for sessions, in bytes: worktrees in its places, undo points, pictures sent and engine logs. Nothing is touched. */
  async room(sizes = new Sizes()): Promise<Omit<StorageRoom, "free">> {
    const { store } = this.d;
    const mine = store.projects.filter((p) => p.git && !p.demoFor && !this.d.elsewhere?.(p.id) && existsSync(p.path));
    const root = this.d.worktreeRoot();
    // Its own folder and each project's .worktrees, a folder inside another counted once.
    const places = [...new Set([root, ...mine.map((p) => join(p.path, ".worktrees"))].filter((d) => existsSync(d)).map(realOf))];
    const outer = places.filter((d) => !places.some((x) => x !== d && inside(x, d)));
    let worktrees = 0;
    for (const d of outer) worktrees += await sizes.place(d);
    // What only Liner's refs hold, by repository: projects can share one.
    const seen = new Set<string>();
    let snapshots = 0;
    for (const p of mine) {
      const repo = await repoOf(p.path);
      if (seen.has(repo)) continue;
      seen.add(repo);
      if (!(await out(p.path, ["for-each-ref", "--count=1", "--format=%(refname)", "refs/liner/"]))) continue;
      const bytes = Number(await out(p.path, ["rev-list", "--objects", "--disk-usage", "--glob=refs/liner/*", "--not", "--branches", "--tags", "--remotes"]));
      if (Number.isFinite(bytes)) snapshots += bytes;
    }
    const sum = (list: { bytes: number }[]) => list.reduce((n, f) => n + f.bytes, 0);
    return { worktrees, snapshots, pictures: sum(oldFiles(join(store.home, "attachments"), (n) => PICTURE.test(n), Infinity, true)), logs: sum(oldFiles(this.d.logDir ?? logDirOf(), ANY_LOG, Infinity, false)) };
  }

  /** What Settings › Maintenance shows: the last clean-up, what runs, the Mac's load and this week's failures. */
  async get(): Promise<{ last: CleanupReport | null; running: RunningProcess[]; load: MachineLoad; failures: MaintenanceFailure[] }> {
    const [running, load] = await Promise.all([(this.d.processes ?? (() => agentProcesses(this.d.look?.() ?? {})))().catch(() => [] as RunningProcess[]), (this.d.load ?? (() => machineLoad()))()]);
    return { last: this.last(), running, load, failures: failuresOf(this.d.store.home, this.now()) };
  }

  /**
    Stops one process What's running lists as stoppable (one Liner Code started for an agent tool): asked to end, then ended
    after three seconds if it hasn't. Any other pid is refused, the engine's own included.
  */
  async stopProcess(pid: number, graceMs = 3000): Promise<{ ok: boolean }> {
    const list = await (this.d.processes ?? (() => agentProcesses(this.d.look?.() ?? {})))();
    if (!Number.isInteger(pid) || !list.some((x) => x.pid === pid && x.stoppable)) throw new Error("That isn't a process Liner Code started for an agent tool, so it can't be stopped from here.");
    // Windows has no process groups: taskkill ends the process and everything it started.
    if (process.platform === "win32" && !this.d.kill) return { ok: (await run("taskkill", ["/pid", String(pid), "/T", "/F"], { timeout: 10_000 })).code === 0 };
    // The row counts the whole tree, so the whole tree goes: its group when it leads one (OpenCode's server does), else
    // each process under it, found now, before any of them ends and leaves its children to the system.
    const fam = await (this.d.family ?? familyNow)(pid);
    const kill = this.d.kill ?? ((p: number, s: NodeJS.Signals | 0) => void process.kill(p, s));
    const targets = fam.group ? [-pid] : fam.pids;
    const send = (sig: NodeJS.Signals | 0) => {
      let reached = false;
      for (const t of targets) {
        try {
          kill(t, sig);
          reached = true;
        } catch {
          // that one has ended
        }
      }
      return reached;
    };
    if (!send("SIGTERM")) return { ok: !send(0) };
    for (let waited = 0; waited < graceMs && send(0); waited += 100) await new Promise((r) => setTimeout(r, 100));
    if (send(0)) send("SIGKILL");
    return { ok: true };
  }

}
