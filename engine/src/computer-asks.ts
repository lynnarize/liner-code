/*
  What another computer answers when this Mac asks about a session there (contracts/src/computers.ts ASKS), made again here field by field
  before the app gets it. The answer is that computer's word and nothing more: a wrong type is left out or read as nothing, lists and words are
  cut to a length, an address is http or https, and a path stays the plain words it is, since nothing here opens a file by it.
*/
import type { CommandInfo, FileChange, FileDiff, GitCommit, LocalServer, PrInfo, PrPicture, SkillInfo, Thread, TreeEntry } from "../../contracts/src/index.ts";
import type { AskMethod, ThereOf } from "../../contracts/src/computers.ts";

type Rec = Record<string, unknown>;
const rec = (x: unknown): Rec => (x && typeof x === "object" && !Array.isArray(x) ? (x as Rec) : {});
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
/** One line: no line break or other control character of its own. */
const line = (v: unknown, max: number) => str(v, max).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ");
const opt = <K extends string>(k: K, v: string): Partial<Record<K, string>> => (v ? ({ [k]: v } as Record<K, string>) : {});
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const count = (v: unknown) => Math.max(0, Math.floor(num(v)));
const list = (v: unknown, max: number): Rec[] => (Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === "object" && !Array.isArray(x)).map((x) => x as Rec) : []);
const strings = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.slice(0, n).filter((x): x is string => typeof x === "string").map((x) => line(x, max)) : []);
const oneOf = <T extends string>(v: unknown, ok: readonly T[], or: T): T => (ok.includes(v as T) ? (v as T) : or);
/** A web address, or nothing: the app opens it on a press. */
export const webUrl = (v: unknown) => {
  const u = typeof v === "string" && v.length <= 2000 ? URL.parse(v) : null;
  return u && (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.href : "";
};
/** A path as it is there. One with a control character in it is no path of a repository's anyone reads. */
const path = (v: unknown) => (typeof v === "string" && v.length <= 4096 && !/[\u0000-\u001f]/.test(v) ? v : "");
/** A commit's name, whole or short; anything else is none. */
export const shaOf = (v: unknown) => (typeof v === "string" && /^[0-9a-f]{4,64}$/i.test(v) ? v : "");
const STATUS = ["added", "modified", "deleted", "renamed"] as const;

/** Changed files, as a turn's row and git's status have them. */
export function changesOf(v: unknown, max = 5000): FileChange[] {
  return list(v, max).flatMap((f): FileChange[] => {
    const p = path(f.path);
    return p ? [{ path: p, status: oneOf(f.status, STATUS, "modified"), added: count(f.added), removed: count(f.removed), ...opt("from", path(f.from)), ...(f.rel === true ? { rel: true as const } : {}) }] : [];
  });
}
const commit = (c: Rec): GitCommit => ({ sha: shaOf(c.sha), subject: line(c.subject, 1000), at: num(c.at), ...(c.added === undefined ? {} : { added: count(c.added) }), ...(c.removed === undefined ? {} : { removed: count(c.removed) }) });

/** A pull request; nothing without a number and an address. */
export function prOf(v: unknown): PrInfo | null {
  const p = rec(v);
  const url = webUrl(p.url);
  const number = count(p.number);
  if (!url || !number) return null;
  return {
    number,
    url,
    title: line(p.title, 1000),
    state: oneOf(p.state, ["OPEN", "MERGED", "CLOSED"], "OPEN"),
    isDraft: p.isDraft === true,
    head: line(p.head, 500),
    base: line(p.base, 500),
    additions: count(p.additions),
    deletions: count(p.deletions),
    ...opt("author", line(p.author, 200)),
    ...opt("mergeable", line(p.mergeable, 60)),
    ...opt("reviewDecision", line(p.reviewDecision, 60)),
    commits: list(p.commits, 500).map((c) => ({ sha: shaOf(c.sha), title: line(c.title, 1000) })),
    checks: list(p.checks, 500).map((c) => ({ name: line(c.name, 300), state: oneOf(c.state, ["pass", "fail", "pending", "skipped"], "pending"), ...opt("detail", line(c.detail, 1000)) })),
    reviews: list(p.reviews, 200).map((r) => ({ author: line(r.author, 200), state: line(r.state, 60), ...opt("at", line(r.at, 60)) })),
    requested: strings(p.requested, 100, 200),
  };
}

/** What a session's row keeps of its pull request (Thread.pr). */
export function rowPrOf(v: unknown): Thread["pr"] {
  const p = rec(v);
  const url = webUrl(p.url);
  const number = count(p.number);
  if (!url || !number) return undefined;
  const c = rec(p.checks);
  const checks = c.state === "running" || c.state === "passed" || c.state === "failed" ? { state: c.state as "running" | "passed" | "failed", ...(c.failed === undefined ? {} : { failed: count(c.failed) }), ...(c.since === undefined ? {} : { since: num(c.since) }) } : undefined;
  return { number, url, state: oneOf(p.state, ["OPEN", "MERGED", "CLOSED"], "OPEN"), ...(checks ? { checks } : {}), ...opt("title", line(p.title, 1000)) };
}
/** Where it works there (Thread.there). A folder that isn't a plain absolute path is none: a Terminal is opened in it, on that computer. */
export function thereOf(v: unknown): ThereOf | undefined {
  const t = rec(v);
  const folder = path(t.folder);
  const out: ThereOf = { ...(t.git === true ? { git: true as const } : {}), ...opt("branch", line(t.branch, 300)), ...(folder.startsWith("/") ? { folder } : {}) };
  return Object.keys(out).length ? out : undefined;
}

/** The folder's tree, to a depth and a number of entries. */
function treeOf(v: unknown): TreeEntry[] {
  let left = 50_000;
  const walk = (x: unknown, depth: number): TreeEntry[] =>
    list(x, 20_000).flatMap((e): TreeEntry[] => {
      const p = path(e.path);
      if (!p || left-- <= 0) return [];
      return [{ path: p, dir: e.dir === true, ...(Array.isArray(e.children) && depth < 60 ? { children: walk(e.children, depth + 1) } : {}) }];
    });
  return walk(v, 0);
}

/** Pictures and papers the app shows by their bytes. Anything else that computer calls a file's type is read as bytes alone, so no page of its making is drawn as one. */
const MIME = /^(?:image\/(?:png|jpeg|gif|webp|avif|bmp|svg\+xml|x-icon|vnd\.microsoft\.icon)|application\/pdf|audio\/[\w.+-]{1,40}|video\/[\w.+-]{1,40}|text\/plain)$/;

/** Each call's answer as the app may have it. */
const ANSWERS: { [M in AskMethod]: (x: unknown) => unknown } = {
  "git.status": (x) => {
    const r = rec(x);
    return { ...opt("branch", line(r.branch, 300)), ahead: count(r.ahead), behind: count(r.behind), changes: changesOf(r.changes), ...opt("note", line(r.note, 1000)) };
  },
  "git.outgoing": (x) => {
    const r = rec(x);
    const base = r.base && typeof r.base === "object" ? { ...commit(rec(r.base)), branch: line(rec(r.base).branch, 300) } : undefined;
    return { branch: line(r.branch, 300), remote: line(r.remote, 300) || null, commits: list(r.commits, 100).map(commit), ...(base ? { base } : {}), ahead: count(r.ahead), outgoing: count(r.outgoing), published: r.published === true };
  },
  "git.commit": (x) => ({ sha: shaOf(rec(x).sha), files: count(rec(x).files) }),
  "git.push": (x) => ({ branch: line(rec(x).branch, 300), remote: line(rec(x).remote, 300) }),
  "git.message": (x) => ({ message: str(rec(x).message, 20_000), by: line(rec(x).by, 300) }),
  "writer.cancel": () => null,
  "checkpoint.diff": (x) => {
    const r = rec(x);
    const files = list(r.files, 200).flatMap((f): FileDiff[] => {
      const p = path(f.path);
      return p ? [{ path: p, ...(typeof f.before === "string" ? { before: f.before } : {}), ...(typeof f.after === "string" ? { after: f.after } : {}), ...opt("from", path(f.from)), ...(STATUS.includes(f.status as never) ? { status: f.status as FileDiff["status"] } : {}) }] : [];
    });
    return { files, total: Math.max(files.length, count(r.total)), ...opt("note", line(r.note, 1000)) };
  },
  // The item itself comes with the computer's next push, through itemOf, as every item does.
  "checkpoint.revert": () => null,
  "pr.status": (x) => {
    const r = rec(x);
    return { pr: prOf(r.pr), ...opt("branch", line(r.branch, 300)), ahead: count(r.ahead), gh: oneOf(r.gh, ["ready", "missing", "signed-out", "no-remote"], "missing"), ...opt("detail", line(r.detail, 1000)) };
  },
  "pr.picture": (x): PrPicture => {
    const r = rec(x);
    return {
      branch: line(r.branch, 300),
      base: line(r.base, 300),
      ahead: count(r.ahead),
      behind: count(r.behind),
      branchCommits: list(r.branchCommits, 500).map((c) => ({ sha: shaOf(c.sha), title: line(c.title, 1000) })),
      baseCommits: list(r.baseCommits, 500).map((c) => ({ sha: shaOf(c.sha), title: line(c.title, 1000), who: line(c.who, 200), when: line(c.when, 100) })),
      conflicts: list(r.conflicts, 200).map((c) => ({ id: line(c.id, 200), file: path(c.file), line: count(c.line), base: str(c.base, 20_000), yours: str(c.yours, 20_000) })),
      diff: { add: count(rec(r.diff).add), del: count(rec(r.diff).del) },
    };
  },
  "pr.draft": (x) => ({ title: line(rec(x).title, 500), body: str(rec(x).body, 100_000), by: line(rec(x).by, 300) }),
  "pr.create": (x) => {
    const pr = prOf(x);
    if (!pr) throw new Error("It didn't say which pull request it opened. Look on GitHub.");
    return pr;
  },
  "fs.tree": treeOf,
  "fs.files": (x) => list(x, 500).flatMap((f) => (path(f.path) ? [{ path: path(f.path), size: count(f.size), ...(f.dir === true ? { dir: true as const } : {}) }] : [])),
  "fs.read": (x) => ({ text: str(rec(x).text, 12_000_000), size: count(rec(x).size), binary: rec(x).binary === true }),
  "files.raw": (x) => {
    const r = rec(x);
    const mime = str(r.mime, 100).toLowerCase();
    if (typeof r.data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(r.data)) throw new Error("That file couldn't be read.");
    return { data: r.data, mime: MIME.test(mime) ? mime : "application/octet-stream", size: count(r.size) };
  },
  "agent.commands": (x) => {
    const r = rec(x);
    // A name as the box's / takes one: a word, with a plugin's before a colon.
    const name = (v: unknown) => (typeof v === "string" && /^[\w][\w:./-]{0,99}$/.test(v) ? v : "");
    const commands = list(r.commands, 500).flatMap((c): CommandInfo[] => (name(c.name) ? [{ name: name(c.name), description: line(c.description, 500), ...opt("hint", line(c.hint, 200)), source: c.source === "liner" ? "liner" : "tool" }] : []));
    const skills = list(r.skills, 500).flatMap((s): SkillInfo[] => (name(s.name) ? [{ name: name(s.name), description: line(s.description, 500) }] : []));
    return { commands, skills };
  },
  "ports.list": (x) =>
    list(x, 100).flatMap((s): LocalServer[] => {
      const port = count(s.port);
      return port >= 1024 && port <= 65_535 ? [{ port, process: line(s.process, 100), url: `http://localhost:${port}`, owner: s.owner === "session" || s.owner === "project" ? s.owner : null, web: s.web === true }] : [];
    }),
  "thread.update": () => null,
};

/** The answer to `method`, checked. Throws a sentence for one that can't be read as an answer at all. */
export const answerOf = (method: AskMethod, x: unknown): unknown => ANSWERS[method](x);
