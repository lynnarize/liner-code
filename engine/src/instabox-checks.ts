/*
  Run checks on Instabox: a project's GitHub Actions jobs moved from GitHub's own machines to Instabox's, by changing the `runs-on` line of
  each picked job in its workflow files and opening a pull request with that (Inbox's Checks, worklists.ts).

  Everything goes through gh's API on the repository itself: the files are read from its default branch, and the change is made as a commit
  on a new branch there. The person's folder is never read or touched, so what they are in the middle of stays as it is.

  The workflow files are read by line, not as YAML in full, and only what is sure is offered: a job whose `runs-on` is one plain name of
  GitHub's that Instabox has a machine for. One picked by an expression, a list of names or a group is left out, as a guess there would break
  someone's checks. Only that name is changed, so the file's comments, quotes and line ends stay as they were written.
*/
import type { MovedChecks, RunnerJob, RunnerPick, RunnerPlan } from "../../contracts/src/index.ts";

/** GitHub's names for a machine, and the one of Instabox's that is the same system (https://instabox.sh/docs/use-cases/ci.md). */
const MOVES: Record<string, { os: RunnerJob["os"]; to: string }> = {
  "ubuntu-latest": { os: "linux", to: "instabox-medium" },
  "ubuntu-24.04": { os: "linux", to: "instabox-medium" },
  "macos-latest": { os: "mac", to: "instabox-macos" },
  "macos-26": { os: "mac", to: "instabox-macos" },
};

const FOLDER = ".github/workflows";
const BRANCH = "liner/checks-on-instabox";
const TITLE = "Run checks on Instabox";
/** More workflow files than this aren't read: each is a request of its own. */
const FILES_MAX = 40;

/* ---------- One workflow file ---------- */

/** A job found in a file, with the line its `runs-on` is on and where the name in it starts. */
type Found = { job: string; name: string; on: string; line: number; at: number };

const blank = (l: string) => /^\s*(?:#.*)?$/.test(l);
const indentOf = (l: string) => l.length - l.trimStart().length;
/** A key at the start of a line, plain or in quotes, and what follows its colon. */
const KEY = /^\s*(?:"([^"\\]+)"|'([^']+)'|([A-Za-z0-9_][\w.-]*))\s*:(?:\s+(.*))?$/;
const keyOf = (l: string) => {
  const m = KEY.exec(l);
  return m ? { key: m[1] ?? m[2] ?? m[3], rest: (m[4] ?? "").trim() } : undefined;
};
/** One line's plain value, its quotes and a comment after it taken off; "" for one that goes on below or is worked out by GitHub. */
function plain(v: string): string {
  const q = /^"([^"\\]*)"\s*(?:#.*)?$/.exec(v) ?? /^'([^']*)'\s*(?:#.*)?$/.exec(v);
  const s = q ? q[1] : v.replace(/(?:^|\s)#.*$/, "").trim();
  return !q && /^[|>&*!{[]/.test(s) ? "" : s.includes("${{") ? "" : s;
}
/** `runs-on` with one plain name, bare, in quotes, or alone in a list on the line. */
const RUNS_ON = /^(\s*(?:runs-on|"runs-on"|'runs-on')\s*:\s+(?:(\[)\s*)?(["']?))([A-Za-z0-9._-]+)\3\s*(\])?\s*(?:\s#.*)?$/;

/** The workflow's name, and its jobs that run on one plainly named machine. */
export function jobsIn(text: string): { name: string; jobs: Found[] } {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const jobs: Found[] = [];
  let name = "";
  let inJobs = false;
  let jobAt = -1;
  let partAt = -1;
  let job: { id: string; name: string; on?: Omit<Found, "job" | "name"> } | undefined;
  const close = () => {
    if (job?.on) jobs.push({ job: job.id, name: job.name || job.id, ...job.on });
    job = undefined;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (blank(l)) continue;
    const indent = indentOf(l);
    if (indent === 0) {
      close();
      const k = keyOf(l);
      inJobs = k?.key === "jobs" && blank(k.rest);
      jobAt = -1;
      if (k?.key === "name") name = plain(k.rest);
      continue;
    }
    if (!inJobs) continue;
    if (jobAt < 0) jobAt = indent;
    if (indent <= jobAt) {
      close();
      const k = keyOf(l);
      // A job written another way (on one line, from an anchor) isn't read.
      if (indent === jobAt && k && blank(k.rest)) job = { id: k.key, name: "" };
      partAt = -1;
      continue;
    }
    if (!job) continue;
    if (partAt < 0) partAt = indent;
    // Deeper lines are a step's, a script's or a list's: a "runs-on:" there is only text.
    if (indent !== partAt) continue;
    const m = RUNS_ON.exec(l);
    if (m && Boolean(m[2]) === Boolean(m[5])) job.on = { on: m[4], line: i, at: m[1].length };
    else {
      const k = keyOf(l);
      if (k?.key === "name") job.name = plain(k.rest);
    }
  }
  close();
  return { name, jobs };
}

/** The file with the picked jobs' machine changed and nothing else, or undefined when one of them isn't there any more. */
export function moveIn(text: string, picked: string[]): string | undefined {
  const { jobs } = jobsIn(text);
  // Each line kept with its own end, so a file with Windows line ends keeps them.
  const lines = text.replace(/^\uFEFF/, "").split(/(?<=\n)/);
  for (const id of picked) {
    const j = jobs.find((x) => x.job === id && MOVES[x.on]);
    if (!j) return undefined;
    const l = lines[j.line];
    lines[j.line] = l.slice(0, j.at) + MOVES[j.on].to + l.slice(j.at + j.on.length);
  }
  return (text.startsWith("\uFEFF") ? "\uFEFF" : "") + lines.join("");
}

/* ---------- The repository, through gh ---------- */

/** gh, run in the project's folder. `input` goes on its stdin. */
export type Gh = (args: string[], input?: string) => Promise<{ code: number; stdout: string; stderr: string }>;
type File = { path: string; mode: string; text: string };
type Repo = { name: string; owner: string; branch: string; sha: string; private: boolean; canPush: boolean };

const parsed = <T>(s: string): T | undefined => {
  try {
    return JSON.parse(s) as T;
  } catch {
    return undefined;
  }
};
/** gh's last line of why, without its own "gh: ". */
const why = (stderr: string, fallback: string) => stderr.trim().split(/\r?\n/).filter(Boolean).pop()?.replace(/^gh: /, "").slice(0, 200) || fallback;

async function ask<T>(gh: Gh, path: string, fallback: string, body?: { method: string; json: object }): Promise<T> {
  const r = body ? await gh(["api", "-X", body.method, path, "--input", "-"], JSON.stringify(body.json)) : await gh(["api", path]);
  const v = r.code === 0 ? parsed<T>(r.stdout) : undefined;
  if (v === undefined) throw new Error(why(r.stderr, fallback));
  return v;
}

async function repoOf(gh: Gh): Promise<Repo> {
  const r = await ask<{ full_name: string; default_branch: string; private?: boolean; archived?: boolean; owner?: { login?: string }; permissions?: { push?: boolean } }>(gh, "repos/{owner}/{repo}", "gh couldn't read the repository.");
  const ref = await ask<{ object: { sha: string } }>(gh, `repos/${r.full_name}/git/ref/heads/${r.default_branch}`, "gh couldn't read the repository's main branch.");
  return { name: r.full_name, owner: r.owner?.login ?? r.full_name.split("/")[0], branch: r.default_branch, sha: ref.object.sha, private: r.private === true, canPush: r.permissions?.push === true && r.archived !== true };
}

/** The workflow files at that commit. A repository with none has no such folder, which GitHub answers with 404. */
async function filesOf(gh: Gh, repo: Repo): Promise<File[]> {
  const r = await gh(["api", `repos/${repo.name}/git/trees/${repo.sha}:${FOLDER}`]);
  if (r.code !== 0) {
    if (/\b404\b/.test(r.stderr)) return [];
    throw new Error(why(r.stderr, "gh couldn't read the workflow files."));
  }
  const tree = (parsed<{ tree?: { path: string; mode: string; type: string; sha: string }[] }>(r.stdout)?.tree ?? []).filter((f) => f.type === "blob" && f.mode !== "120000" && /\.ya?ml$/i.test(f.path)).slice(0, FILES_MAX);
  const read = await Promise.all(
    tree.map(async (f): Promise<File | undefined> => {
      const b = await ask<{ content: string; encoding: string }>(gh, `repos/${repo.name}/git/blobs/${f.sha}`, `gh couldn't read ${f.path}.`);
      const bytes = Buffer.from(b.content, "base64");
      // Read with the byte order mark kept; a file that isn't UTF-8 would come back changed, so it is left alone.
      const text = bytes.toString("utf8");
      return b.encoding === "base64" && Buffer.from(text, "utf8").equals(bytes) ? { path: `${FOLDER}/${f.path}`, mode: f.mode, text } : undefined;
    }),
  );
  return read.filter((f) => f !== undefined);
}

/** The pull request that already moves this project's checks, if one is open. */
async function openOne(gh: Gh, repo: Repo): Promise<{ number: number; url: string } | undefined> {
  const list = await ask<{ number: number; html_url: string; head?: { ref?: string; repo?: { full_name?: string } | null } }[]>(gh, `repos/${repo.name}/pulls?state=open&per_page=100`, "gh couldn't read the pull requests.");
  const p = list.find((x) => x.head?.repo?.full_name === repo.name && new RegExp(`^${BRANCH}(?:-\\d+)?$`).test(x.head.ref ?? ""));
  return p && { number: p.number, url: p.html_url };
}

const planOf = (files: File[]): RunnerJob[] =>
  files.flatMap((f) => {
    const w = jobsIn(f.text);
    return w.jobs.filter((j) => MOVES[j.on]).map((j) => ({ file: f.path, job: j.job, name: j.name, workflow: w.name || f.path.slice(FOLDER.length + 1), os: MOVES[j.on].os }));
  });

/** What could move: the jobs, and whether it is worth offering (a public repository's checks are free on GitHub) and can be done. */
export async function runnerPlan(gh: Gh): Promise<RunnerPlan> {
  const repo = await repoOf(gh);
  // Nothing is offered for either, so nothing more is asked.
  if (!repo.private || !repo.canPush) return { private: repo.private, canPush: repo.canPush, jobs: [] };
  const [files, open] = await Promise.all([filesOf(gh, repo), openOne(gh, repo)]);
  return { private: true, canPush: true, jobs: planOf(files), ...(open ? { open } : {}) };
}

/** Said before anything is written when gh's sign-in can't change workflow files, which its usual one can't. */
export const NEEDS_WORKFLOW = "gh can't change workflow files yet. Run gh auth refresh -s workflow, then try again.";

/**
  Changes the picked jobs' machine on a new branch and opens the pull request. The files are read again first, at the commit the branch
  starts from, so what changed since the pop-up was opened is never written over.
*/
export async function moveChecks(gh: Gh, picks: RunnerPick[]): Promise<MovedChecks> {
  if (!Array.isArray(picks) || !picks.length || !picks.every((p) => typeof p?.file === "string" && typeof p?.job === "string")) throw new Error("Pick a check first.");
  const repo = await repoOf(gh);
  if (!repo.canPush) throw new Error("You can't push to this repository.");
  const open = await openOne(gh, repo);
  if (open) return { ...open, already: true };
  const files = await filesOf(gh, repo);
  const jobs = planOf(files);
  const tree: { path: string; mode: string; type: "blob"; content: string }[] = [];
  for (const path of new Set(picks.map((p) => p.file))) {
    const f = files.find((x) => x.path === path);
    const text = f && moveIn(f.text, [...new Set(picks.filter((p) => p.file === path).map((p) => p.job))]);
    if (!f || text === undefined) throw new Error("The workflow files changed since. Open this again.");
    tree.push({ path, mode: f.mode, type: "blob", content: text });
  }
  // GitHub says which rights a sign-in has only for some kinds of it. Where it doesn't, GitHub itself refuses below.
  const me = await gh(["api", "-i", "user"]);
  const scopes = /^x-oauth-scopes:[ \t]*(\S.*)$/im.exec(me.stdout)?.[1].split(",").map((s) => s.trim());
  if (scopes && !scopes.includes("workflow")) throw new Error(NEEDS_WORKFLOW);

  const at = `repos/${repo.name}`;
  const made = await ask<{ sha: string }>(gh, `${at}/git/trees`, "GitHub didn't take the change.", { method: "POST", json: { base_tree: repo.sha, tree } });
  const commit = await ask<{ sha: string }>(gh, `${at}/git/commits`, "GitHub didn't take the change.", { method: "POST", json: { message: TITLE, tree: made.sha, parents: [repo.sha] } });
  // A branch left from an earlier pull request keeps its name; this one gets the next number.
  const had = (await ask<{ ref: string }[]>(gh, `${at}/git/matching-refs/heads/${BRANCH}`, "gh couldn't read the branches.")).map((r) => r.ref.replace("refs/heads/", ""));
  let branch = BRANCH;
  for (let n = 2; had.includes(branch); n++) branch = `${BRANCH}-${n}`;
  await ask(gh, `${at}/git/refs`, "GitHub didn't take the branch.", { method: "POST", json: { ref: `refs/heads/${branch}`, sha: commit.sha } });
  try {
    const names = picks.map((p) => jobs.find((j) => j.file === p.file && j.job === p.job)?.name ?? p.job);
    const body = [`These checks run on [Instabox](https://instabox.sh) instead of GitHub's own machines:`, "", ...names.map((n) => `- ${n}`), "", "Instabox's GitHub app has to be connected to this repository first, on the CI page of its dashboard. Until then these checks stay queued."].join("\n");
    const pr = await ask<{ number: number; html_url: string }>(gh, `${at}/pulls`, "GitHub didn't open the pull request.", { method: "POST", json: { title: TITLE, head: branch, base: repo.branch, body } });
    return { number: pr.number, url: pr.html_url };
  } catch (e) {
    // No branch is left behind with no pull request to find it by.
    await gh(["api", "-X", "DELETE", `${at}/git/refs/heads/${branch}`]);
    throw e;
  }
}

/* ---------- A check that waits for Instabox ---------- */

/** A GitHub Actions job's repository and number, from its page's address. */
const JOB = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/actions\/runs\/\d+\/jobs?\/(\d+)/;
/** Whether a queued job waits for one of Instabox's machines, and since when. GitHub never says why it waits; only Instabox's own page does. */
export async function waitsForInstabox(gh: Gh, url: string | undefined): Promise<number | undefined> {
  const m = JOB.exec(url ?? "");
  if (!m) return undefined;
  const r = await gh(["api", `repos/${m[1]}/actions/jobs/${m[2]}`]);
  const j = r.code === 0 ? parsed<{ status?: string; labels?: string[]; created_at?: string }>(r.stdout) : undefined;
  const since = Date.parse(j?.created_at ?? "");
  return j?.status === "queued" && j.labels?.some((l) => l.startsWith("instabox-")) && since > 0 ? since : undefined;
}
