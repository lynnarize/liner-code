/*
  `liner run --repo <url> [--branch <name>]`: a session in a copy of a git repository on this computer. The copy lives in
  <home>/work/<name>, cloned the first time and fetched every time after, with the system git and this computer's own git
  credentials (a credential helper, a token in the environment, an SSH key): Liner headless never asks for them or keeps
  them. A credential git would have to ask for fails at once (GIT_TERMINAL_PROMPT=0) instead of waiting on a terminal no
  one reads. The agent's work is pushed as a branch by the bot itself, so the person reviews it as a pull request.
*/
import { execFile } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

type Git = { code: number; stdout: string; stderr: string };
/** The transports git may use here: no remote helper (ext::, fd::, or one a package put on PATH) gets the address. */
export const ALLOWED = "https:ssh:git:file";
function git(args: string[], o: { cwd?: string; env: NodeJS.ProcessEnv; timeout?: number }): Promise<Git> {
  return new Promise((resolve) =>
    execFile("git", args, { cwd: o.cwd, env: { ...o.env, GIT_TERMINAL_PROMPT: "0", GIT_ALLOW_PROTOCOL: ALLOWED }, timeout: o.timeout ?? 60_000, maxBuffer: 8 * 1024 * 1024, encoding: "utf8" }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof (err as { code?: unknown }).code === "number" ? (err as unknown as { code: number }).code : 1) : 0, stdout: stdout ?? "", stderr: stderr || (err ? err.message : "") }),
    ),
  );
}

/** The folder name for a repository's copy: its last path part without .git, made safe. */
export function repoName(url: string): string {
  const last = url.trim().replace(/[/\\]+$/, "").split(/[/\\:]/).pop() ?? "";
  const name = last.replace(/\.git$/i, "").replace(/[^\w.-]+/g, "-").replace(/^[.-]+/, "");
  if (!name) throw new Error("That repository address has no name at its end.");
  return name;
}

/** A repository address git may be given: never an option, never a transport that runs a command (ext::). */
export function checkRepoUrl(url: string) {
  const u = url.trim();
  if (!u || u.startsWith("-") || /^ext::/i.test(u) || /[\s\u0000-\u001f]/.test(u)) throw new Error("That isn't a git repository address.");
  return u;
}

const said = (r: Git) => r.stderr.trim().split("\n").filter(Boolean).slice(-2).join(" ") || `git ended with ${r.code}`;
const sameRemote = (a: string, b: string) => a.trim().replace(/\/+$/, "").replace(/\.git$/i, "") === b.trim().replace(/\/+$/, "").replace(/\.git$/i, "");

/**
  The copy of `url` ready for a session: cloned into <home>/work/<name>, or fetched when it's there; on `branch` when one is
  given (the local one, else one tracking origin's, else a new one from where the copy is). Without a branch, a clean copy
  on a branch that tracks one is brought up to it. Throws a sentence when git can't.
*/
export async function prepareRepo(o: { url: string; branch?: string; home: string; env: NodeJS.ProcessEnv }): Promise<{ path: string; cloned: boolean; branch: string }> {
  const url = checkRepoUrl(o.url);
  const work = join(o.home, "work");
  // The folder of copies is the home's (0700); the copies themselves are made by git as any checkout is.
  mkdirSync(work, { recursive: true, mode: 0o700 });
  const path = join(work, repoName(url));
  const env = o.env;
  if (o.branch !== undefined) {
    const b = o.branch.trim();
    if (!b || b.startsWith("-") || (await git(["check-ref-format", "--branch", b], { env })).code !== 0) throw new Error(`"${o.branch}" isn't a branch name git takes.`);
  }
  let cloned = false;
  if (existsSync(path)) {
    const origin = await git(["remote", "get-url", "origin"], { cwd: path, env });
    if (origin.code !== 0 || !sameRemote(origin.stdout, url)) throw new Error(`${path} is there already and is a copy of another repository${origin.code === 0 ? ` (${origin.stdout.trim()})` : ""}. Move it away, or use that one's address.`);
    const f = await git(["fetch", "--prune", "origin"], { cwd: path, env, timeout: 10 * 60_000 });
    if (f.code !== 0) throw new Error(`git couldn't fetch ${url}: ${said(f)}`);
  } else {
    const c = await git(["clone", "--", url, path], { env, timeout: 30 * 60_000 });
    if (c.code !== 0) throw new Error(`git couldn't clone ${url}: ${said(c)}. Liner uses this computer's own git credentials: set them up for git first.`);
    cloned = true;
  }
  if (o.branch !== undefined) {
    const b = o.branch.trim();
    const local = (await git(["rev-parse", "--verify", "-q", `refs/heads/${b}`], { cwd: path, env })).code === 0;
    const remote = !local && (await git(["rev-parse", "--verify", "-q", `refs/remotes/origin/${b}`], { cwd: path, env })).code === 0;
    const r = await git(local ? ["checkout", b] : remote ? ["checkout", "-b", b, "--track", `origin/${b}`] : ["checkout", "-b", b], { cwd: path, env });
    if (r.code !== 0) throw new Error(`git couldn't switch to ${b}: ${said(r)}`);
  } else if (!cloned) {
    // A copy with nothing of its own changed follows its branch's upstream; one with changes is left exactly as it is.
    const clean = (await git(["status", "--porcelain"], { cwd: path, env })).stdout.trim() === "";
    if (clean) await git(["merge", "--ff-only", "@{upstream}"], { cwd: path, env });
  }
  const branch = (await git(["rev-parse", "--abbrev-ref", "HEAD"], { cwd: path, env })).stdout.trim();
  return { path, cloned, branch };
}
