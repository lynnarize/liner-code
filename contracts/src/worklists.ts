/*
  Pull requests and issues across your projects, the lists the Pull requests and Issues pages show and Liner's MCP
  server hands to apps. The engine asks the tools you already have for them (gh for GitHub, Linear's API with a key
  you added), one project at a time, and says which projects it couldn't read and why instead of failing the whole
  list (engine/src/worklists.ts).
*/

/** Where a repository lives. Only GitHub drives the lists in this build; the others are detected (sourcecontrol.ts). */
export type Host = "github" | "gitlab" | "bitbucket" | "azure" | "forgejo" | "origin";
export type PrState = "open" | "draft" | "merged" | "closed";
/** A pull request's checks counted (SPEC calls it PrChecks; that name is the thread row's one-fact PrChecks in index.ts already). */
export type PrCheckCounts = { passed: number; failed: number; pending: number; failing?: string[] };
export type PrItem = { projectId: string; project: string; host: Host; number: number; title: string; url: string; state: PrState; author: string; mine: boolean; reviewRequested: boolean; branch: string; base: string; additions: number; deletions: number; files: number; checks?: PrCheckCounts; labels: { name: string; color?: string }[]; updatedAt: number; body?: string; threadId?: string };
export type IssueItem = { projectId: string; project: string; tracker: "github" | "linear"; key: string /* "#42" or "LIN-12" */; number?: number; title: string; url: string; state: "open" | "closed"; author: string; assignedToMe: boolean; labels: { name: string; color?: string }[]; comments: number; updatedAt: number; body?: string; linkedPrs?: number[] };
/** `q`: words in the title, "#42", "label:bug", "author:mara". `fresh`: ask the hosts again rather than answer from the last minute's lists (a refresh button). */
export type WorklistQuery = { projectId?: string; state?: "open" | "closed" | "merged" | "all"; q?: string; fresh?: boolean };
export type WorklistResult<T> = { items: T[]; unavailable: { projectId: string; project: string; why: string }[]; at: number };
/**
  One pull request with its changed files, for the page's detail. `headSha`: its head commit (gh's headRefOid), so a local
  branch of the same name is used only when its tip is that commit. `isCrossRepository`: it comes from a fork.
*/
export type PrDetail = PrItem & { fileList: { path: string; additions: number; deletions: number }[]; headSha?: string; isCrossRepository?: boolean };
/**
  One check on a pull request, for Inbox's detail (gh pr checks): its name, how it stands, when it started and finished
  (for "Failed · 4m 12s"), where its page is, and its workflow's name when it is a GitHub Actions job.
*/
/** `instaboxSince`: it is queued for one of Instabox's machines, since then. GitHub doesn't say why one waits; Instabox's own page does. */
export type PrCheck = { name: string; state: "pass" | "fail" | "pending" | "skipped"; startedAt?: number; completedAt?: number; url?: string; workflow?: string; instaboxSince?: number };
/** A comment on a pull request or an issue: who wrote it, its words as written, and when. */
export type WorkComment = { author: string; body: string; at: number };
/** A pull request's or an issue's comments: how many there are, and the latest few, newest first. */
/** `more`: there are more than `count` (Linear's are read 100 at most), so the count reads "100+". */
export type WorkComments = { count: number; latest: WorkComment[]; more?: true };
/** What Inbox's answer box posts to: a pull request ("#131") or an issue ("#42", or a Linear key "LIN-12") in a project. */
export type WorkTarget = { projectId: string; kind: "pr" | "issue"; key: string };
/** A review's verdict, as gh pr review takes it. */
export type ReviewEvent = "approve" | "request-changes" | "comment";

/**
  Run checks on Instabox (engine/src/instabox-checks.ts): a GitHub Actions job on one of GitHub's machines that Instabox has the same of,
  by its file and its id there. `name` is what GitHub calls its check, `workflow` the name of its file's workflow.
*/
export type RunnerJob = { file: string; job: string; name: string; workflow: string; os: "linux" | "mac" };
export type RunnerPick = Pick<RunnerJob, "file" | "job">;
/** What could move in a project. Without `private` (a public repository's checks are free on GitHub) or `canPush`, no jobs are read. `open`: a pull request that moves them waits already. */
export type RunnerPlan = { private: boolean; canPush: boolean; jobs: RunnerJob[]; open?: { number: number; url: string } };
/** The pull request that moves them. `already`: it was open before, and nothing new was made. */
export type MovedChecks = { number: number; url: string; already?: true };
