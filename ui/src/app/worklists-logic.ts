/*
  Inbox's words and order (pull requests and issues in one list, Inbox.tsx), and the one small thing beside it (the usage
  ring at the sidebar's foot; a session's pull request on its sidebar row is said in session-state.ts), with no React and
  no alias imports, so plain Node can test them (engine/test/worklists-pages.test.ts). The lists come from the engine
  (worklists.prs, worklists.issues); everything here only reads them.
  The search field takes words and a few filters, read on this Mac: label:bug, label:"good first issue", author:devon,
  is:draft, is:mine. Words match the title, the number, the project, the branch and the author.
*/
import type { IssueItem, LimitWindow, PrCheck, PrItem, ToolLimits } from "../../../contracts/src/index.ts";
import { locale, tr } from "./lang.ts";

export type Search = { words: string[]; labels: string[]; authors: string[]; draft: boolean; mine: boolean };

/** The search field's words and filters: `key:value` or `key:"two words"` for label, author and is; anything else is a word. */
export function parseSearch(q: string): Search {
  const out: Search = { words: [], labels: [], authors: [], draft: false, mine: false };
  for (const m of q.matchAll(/([a-z]+):"([^"]*)"|([a-z]+):(\S+)|"([^"]*)"|(\S+)/gi)) {
    const key = (m[1] ?? m[3])?.toLowerCase();
    const value = (m[2] ?? m[4] ?? "").trim().toLowerCase();
    if (key === "label" && value) out.labels.push(value);
    else if (key === "author" && value) out.authors.push(value.replace(/^@/, ""));
    else if (key === "is" && value === "draft") out.draft = true;
    else if (key === "is" && (value === "mine" || value === "assigned")) out.mine = true;
    else {
      const word = (m[5] ?? m[6] ?? m[0]).trim().toLowerCase();
      if (word) out.words.push(word);
    }
  }
  return out;
}

const hasLabels = (labels: { name: string }[], want: string[]) => want.every((w) => labels.some((l) => l.name.toLowerCase() === w));

export function prMatches(pr: PrItem, s: Search) {
  if (s.draft && pr.state !== "draft") return false;
  if (s.mine && !pr.mine) return false;
  if (s.authors.length && !s.authors.includes(pr.author.toLowerCase())) return false;
  if (!hasLabels(pr.labels, s.labels)) return false;
  const text = `${pr.title}\n#${pr.number}\n${pr.project}\n${pr.branch}\n${pr.author}`.toLowerCase();
  return s.words.every((w) => text.includes(w));
}

export function issueMatches(issue: IssueItem, s: Search) {
  // An issue is never a draft: asking Inbox for drafts finds no issue, rather than ignoring what you typed.
  if (s.draft) return false;
  if (s.mine && !issue.assignedToMe) return false;
  if (s.authors.length && !s.authors.includes(issue.author.toLowerCase())) return false;
  if (!hasLabels(issue.labels, s.labels)) return false;
  const text = `${issue.title}\n${issue.key}\n${issue.project}\n${issue.author}`.toLowerCase();
  return s.words.every((w) => text.includes(w));
}

export type PrSort = "updated" | "number" | "size";
export const PR_SORTS: Record<PrSort, string> = { updated: "Recently updated", number: "Newest first", size: "Most changed" };
const prOrder = (sort: PrSort) => (a: PrItem, b: PrItem) =>
  sort === "number" ? b.number - a.number || a.project.localeCompare(b.project) : sort === "size" ? b.additions + b.deletions - (a.additions + a.deletions) : b.updatedAt - a.updatedAt;

export type Group<T> = { id: string; name: string; items: T[] };

/** Needs your review (asked of you, not yours), Yours, then Others; each in the sort picked, an empty group left out. */
export function groupPrs(items: PrItem[], sort: PrSort = "updated"): Group<PrItem>[] {
  const by = prOrder(sort);
  const review = items.filter((p) => p.reviewRequested && !p.mine).sort(by);
  const yours = items.filter((p) => p.mine).sort(by);
  const others = items.filter((p) => !p.mine && !p.reviewRequested).sort(by);
  return [
    { id: "review", name: "Needs your review", items: review },
    { id: "yours", name: "Yours", items: yours },
    { id: "others", name: "Others", items: others },
  ].filter((g) => g.items.length > 0);
}

export type IssueSort = "updated" | "number" | "comments";
export const ISSUE_SORTS: Record<IssueSort, string> = { updated: "Recently updated", number: "Newest first", comments: "Most talked about" };
const issueOrder = (sort: IssueSort) => (a: IssueItem, b: IssueItem) =>
  sort === "number" ? (b.number ?? 0) - (a.number ?? 0) || b.updatedAt - a.updatedAt : sort === "comments" ? b.comments - a.comments : b.updatedAt - a.updatedAt;

/** Assigned to you, then Everyone else. */
export function groupIssues(items: IssueItem[], sort: IssueSort = "updated"): Group<IssueItem>[] {
  const by = issueOrder(sort);
  return [
    { id: "mine", name: "Assigned to you", items: items.filter((i) => i.assignedToMe).sort(by) },
    { id: "rest", name: "Everyone else", items: items.filter((i) => !i.assignedToMe).sort(by) },
  ].filter((g) => g.items.length > 0);
}

/**
  What Inbox does with an open detail its list doesn't hold. One asked for as the page came up (`pick`,
  an issue's Linked line) may be merged or closed, so the open list hasn't it: the page looks in every state first. Any
  other (a row a search or another state now hides, or a pick not there in any state) closes.
*/
export function missingPick(open: string | null, pick: string | undefined, shown: string, found: boolean): "keep" | "all" | "close" {
  if (!open || found) return "keep";
  return open === pick && shown !== "all" ? "all" : "close";
}

/** A row's key: a number is only unique within its project. */
export const prKey = (p: { projectId: string; number: number }) => `${p.projectId}#${p.number}`;
export const issueKey = (i: { projectId: string; key: string }) => `${i.projectId}#${i.key}`;

export type ChecksSaid = { tone: "ok" | "bad" | "pending"; short: string; long: string; failing: string[] };
/** A pull request's checks in a few characters ("5/5", "1 failing", "2 running") and in a sentence for its detail; none reported is null. */
export function checksSaid(c: PrItem["checks"]): ChecksSaid | null {
  if (!c) return null;
  const total = c.passed + c.failed + c.pending;
  if (total === 0) return null;
  const failing = c.failing ?? [];
  if (c.failed > 0) return { tone: "bad", short: `${c.failed} failing`, long: `${c.failed} of ${total} failing`, failing };
  if (c.pending > 0) return { tone: "pending", short: `${c.pending} running`, long: `${c.pending} of ${total} still running`, failing };
  return { tone: "ok", short: `${c.passed}/${total}`, long: total === 1 ? "Passed" : `All ${total} passed`, failing };
}

/** Where your review stands on it, for its detail. */
export const reviewSaid = (pr: PrItem) => (pr.mine ? "Yours, so not yours to review" : pr.reviewRequested ? "Waits for yours" : "Not asked of you");

const STATE_WORD: Record<string, string> = { open: "open", merged: "merged", closed: "closed", all: "" };
/**
  The page's head after its name: "6 open in 3 projects", "2 merged in 1 project", "Nothing open". It counts the whole
  list, not what a search leaves: while one narrows it (`matched`, the rows that show), "· 2 matches" follows, so a
  search that hides everything never reads as nothing open.
*/
export function headCount(items: { projectId: string; project?: string; tracker?: string }[], state: string, matched?: number) {
  const word = STATE_WORD[state] ?? "";
  if (items.length === 0) return word ? `Nothing ${word}` : "None";
  // Your projects, by id, as the Projects filter lists them; one project can hold several repositories (the rows name
  // them, prWhere). Linear's teams all come under one id, so a team counts as a project of its own.
  const projects = new Set(items.map((x) => (x.tracker === "linear" ? `linear:${x.project}` : x.projectId))).size;
  const all = `${items.length}${word ? ` ${word}` : ""} in ${projects} ${projects === 1 ? "project" : "projects"}`;
  return matched === undefined ? all : `${all} · ${matched} ${matched === 1 ? "match" : "matches"}`;
}

/**
  What an empty list says (board 2 topic 4), as the one empty state's title and line. Under a search that hides every row:
  "No issue matches “zzz”" and how many it hides, "All 6 open issues are hidden by this search.", so the rows it hides
  are never out of mind (the empty state's button clears it). With no search: none in this state or project (or a
  project couldn't be read, `unread`, and says why under the list), or none in your projects at all, with where they
  would come from (`from`).
*/
export function listEmptyWords({ noun, nouns = `${noun}s`, query, total, state, project, unread, from }: { noun: string; nouns?: string; query: string; total: number; state: string; project?: boolean; unread?: boolean; from: string }): { title: string; line?: string } {
  const word = STATE_WORD[state] ?? "";
  const q = query.trim();
  if (q) {
    const hidden = total === 0 ? undefined : total === 1 ? `The one ${word ? `${word} ` : ""}${noun} is hidden by this search.` : `All ${total} ${word ? `${word} ` : ""}${nouns} are hidden by this search.`;
    return { title: `No ${noun} matches “${q}”`, line: hidden };
  }
  if (total > 0 || project || unread) return { title: project ? (word ? `No ${word} ${nouns} in this project` : `No ${nouns} in this project`) : word ? `No ${word} ${nouns}` : `No ${nouns}` };
  return { title: `No ${nouns} in your projects`, line: from };
}

/**
  Where a pull request is, on its row: its repository's name, or "Sample project · foreshore" when its project holds more
  than one repository among the list's rows, so a name the Projects filter doesn't list is never left unexplained.
  `names`: your projects' names by id.
*/
export function prWhere(all: { projectId: string; project: string }[], names: Map<string, string>) {
  const repos = new Map<string, Set<string>>();
  for (const x of all) repos.set(x.projectId, (repos.get(x.projectId) ?? new Set()).add(x.project));
  return (pr: { projectId: string; project: string }) => {
    const name = names.get(pr.projectId);
    return name && name !== pr.project && (repos.get(pr.projectId)?.size ?? 0) > 1 ? `${name} · ${pr.project}` : pr.project;
  };
}

/** Where a pull request or issue lives, from its page's address: "lynnarize/foreshore" for github.com/lynnarize/foreshore/pull/131; else undefined. */
export function repoOf(url: string) {
  const m = /^https:\/\/[^/]+\/([^/\s]+\/[^/\s]+)\/(?:pull|pulls|issues|merge_requests|-)\b/.exec(url);
  return m?.[1];
}

/** "now", "9m", "5h", "2d", "3w", "4mo", "2y": a row's age, short. */
export function age(at: number, now = Date.now()) {
  const m = Math.max(0, Math.floor((now - at) / 60000));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  if (d < 35) return `${Math.floor(d / 7)}w`;
  if (d < 365) return `${Math.floor(d / 30)}mo`;
  return `${Math.floor(d / 365)}y`;
}

/** A name's initial and a soft colour of its own, the same for the same name everywhere. */
export function avatarOf(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { letter: ([...name.replace(/^@/, "")][0] ?? "?").toUpperCase(), hue: h % 360 };
}

/** A label's colour as GitHub gives it ("d73a4a"), as CSS, or nothing when it isn't one. */
export const labelColor = (c?: string) => (c && /^#?[0-9a-f]{6}$/i.test(c) ? (c.startsWith("#") ? c : `#${c}`) : undefined);

/** A path split for the files list: its folder in grey and its name in ink. */
export function splitPath(path: string) {
  const i = path.lastIndexOf("/");
  return i < 0 ? { dir: "", name: path } : { dir: path.slice(0, i + 1), name: path.slice(i + 1) };
}

/** Whether one of these waits on your review: the amber dot on Pull requests at the sidebar's foot. */
export const waitsOnYourReview = (items: PrItem[]) => items.some((p) => p.reviewRequested && !p.mine && (p.state === "open" || p.state === "draft"));

/** What an app waits on you for, on its session's row (board Approve): "Grok Bot asks to start it". */
export function appAskWords(app: string, tool: string) {
  const what = tool === "liner_start" ? "asks to start it" : tool === "liner_send" ? "asks to send to it" : tool === "liner_stop" ? "asks to stop it" : tool === "liner_scan" ? "asks to scan" : "asks first";
  return `${app} ${what}`;
}

/**
  Where a session on a pull request starts. A worktree or branch on this Mac counts only when its tip is the pull
  request's head commit (`headSha`): a branch merely named like the head (a fork's main, patch-1) is other code. With
  no head SHA to compare, or none matching, the session checks the pull request out itself with gh.
*/
export function prStart(head: { branch: string; headSha?: string }, local: { branches: { name: string; sha?: string }[]; worktrees: { path: string; branch?: string; sha?: string; threadId?: string }[] } | null): { inWorktree: string } | { base: string } | { checkout: true } {
  const sha = head.headSha?.toLowerCase();
  if (!sha || !local) return { checkout: true };
  const same = (x?: string) => Boolean(x && x.toLowerCase() === sha);
  const tree = local.worktrees.find((w) => w.branch === head.branch && !w.threadId && same(w.sha));
  if (tree) return { inWorktree: tree.path };
  const branch = local.branches.find((b) => b.name === head.branch && same(b.sha));
  return branch ? { base: branch.name } : { checkout: true };
}

/** The head commit to compare with: the one the press came with, else the detail's (read when the press came before it). */
export const headShaOf = (pr: { headSha?: string }, detail?: { headSha?: string } | null) => pr.headSha || detail?.headSha || undefined;

/** Whether Liner Security can check an issue against the code: only one in a project of yours (a Linear issue belongs to none). */
export const canCheckIssue = (issue: Pick<IssueItem, "tracker" | "projectId">, projectIds: string[]) => issue.tracker !== "linear" && projectIds.includes(issue.projectId);

/** The project a session from an issue starts in: its own, or null when you pick one (a Linear issue, or a project gone). */
export const issueProject = (issue: Pick<IssueItem, "tracker" | "projectId">, projectIds: string[]) => (issue.tracker !== "linear" && projectIds.includes(issue.projectId) ? issue.projectId : null);

/** At most this much of a body goes into a brief: the agent reads the rest itself when it needs it. */
const BRIEF_BODY = 1500;
const clip = (s: string | undefined, n = BRIEF_BODY) => {
  const t = (s ?? "").trim();
  return t.length > n ? `${t.slice(0, n).trimEnd()}…` : t;
};

/** Open a session on it: the pull request named, where it lives, and what is asked; the session works on its branch. */
export function prBrief(pr: PrItem) {
  const checks = checksSaid(pr.checks);
  const failing = checks?.tone === "bad" && checks.failing.length ? ` Failing: ${checks.failing.join(", ")}.` : "";
  return [
    `Pull request #${pr.number}, "${pr.title}", by ${pr.author}: ${pr.branch} into ${pr.base}.`,
    pr.url,
    checks ? `Its checks: ${checks.long.toLowerCase()}.${failing}` : "",
    clip(pr.body) && `What it says:\n${clip(pr.body)}`,
    `Read what it changes, then tell me how it stands: what it does, anything that looks wrong, and what's left before it can merge. Don't push, comment or merge unless I ask.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Start a session from it: the issue's title and body as the brief, its key referenced so the commit and pull request link back. */
export function issueBrief(issue: IssueItem) {
  const ref = issue.tracker === "linear" ? issue.key : `#${issue.number ?? issue.key.replace(/^#/, "")}`;
  return [
    `Issue ${ref}: ${issue.title}`,
    issue.url,
    clip(issue.body),
    `Find where this happens in the code and fix it, with a test that fails without the fix. Mention ${ref} in the commit message and in the pull request.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The plan windows that count for the model the box runs ("<provider>:<model>"), if its tool reports any. */
export function limitsFor(limits: ToolLimits[], ref: string): ToolLimits | undefined {
  const i = ref.indexOf(":");
  const provider = i < 0 ? ref : ref.slice(0, i);
  const model = i < 0 ? "" : ref.slice(i + 1);
  // A tool's windows that count only for some of its models (OpenCode Go's, not Zen's) are shown only on those.
  return limits.find((l) => l.provider === provider && l.windows.length > 0 && (!l.models || model.startsWith(l.models)));
}
/** How much of a window is used now, 0 to 100: one whose reset has passed counts as empty until the tool is asked again. */
export const usedNow = (w: LimitWindow, now = Date.now()) => (w.resetsAt !== undefined && w.resetsAt <= now ? 0 : Math.max(0, Math.min(100, w.usedPercent)));
/** From this share of a window the ring and its line turn amber. */
export const LIMIT_HIGH = 80;
/** How a share of a limit reads in colour: nothing while fine, warn from LIMIT_HIGH, limit once it is used up. Colour carries this alone. */
export const limitLevel = (pct: number): "warn" | "limit" | undefined => (pct >= 100 ? "limit" : pct >= LIMIT_HIGH ? "warn" : undefined);

/**
  The message box's usage ring: the chosen tool's busiest plan window right now, its fill and its tooltip ("Claude Code: 38%
  of the 5-hour limit used"). `ref` is the model the box runs ("<provider>:<model>"). Nothing when the tool reports no limit.
*/
export function ringOf(limits: ToolLimits[], ref: string, now = Date.now()): { pct: number; tip: string; high: boolean } | null {
  const tool = limitsFor(limits, ref);
  if (!tool) return null;
  const used = (w: LimitWindow) => usedNow(w, now);
  const busiest = tool.windows.reduce((a, w) => (used(w) > used(a) ? w : a));
  const pct = Math.round(used(busiest));
  return { pct, tip: `${tool.label}: ${pct}% of the ${spanWord(busiest)} limit used`, high: pct >= LIMIT_HIGH };
}

/** A window named for a sentence: "5-hour", "weekly", "monthly", else its own label in small letters. */
export function spanWord(w: LimitWindow) {
  if (w.minutes && w.minutes <= 1440) return `${Math.round(w.minutes / 60)}-hour`;
  if (w.kind === "weekly" || w.minutes === 10080) return "weekly";
  if (w.kind === "monthly") return "monthly";
  return tr(w.label, "LimitWindow.label").replace(/ window$/i, "").toLowerCase();
}

/**
  The usage ring at the sidebar's foot: the busiest plan window right now across every tool that reports limits, its fill,
  whose it is and its tooltip ("Claude Code: 38% of the 5-hour limit used"). Nothing when no tool reports one (API keys
  alone, the Demo).
*/
export function footRing(limits: ToolLimits[], now = Date.now()): { pct: number; tip: string; high: boolean; tool: string } | null {
  let best: { tool: ToolLimits; w: LimitWindow; used: number } | null = null;
  for (const tool of limits) for (const w of tool.windows) {
    const used = usedNow(w, now);
    if (!best || used > best.used) best = { tool, w, used };
  }
  if (!best) return null;
  const pct = Math.round(best.used);
  return { pct, tip: `${best.tool.label}: ${pct}% of the ${spanWord(best.w)} limit used`, high: pct >= LIMIT_HIGH, tool: best.tool.provider };
}

/* ---------- Inbox ---------- */

/** One of Inbox's rows: a pull request or an issue, under one key that says which ("pr:<project>#131", "issue:<project>#LIN-12"). */
export type InboxItem = { kind: "pr"; key: string; pr: PrItem; updatedAt: number } | { kind: "issue"; key: string; issue: IssueItem; updatedAt: number };
export const inboxPr = (pr: PrItem): InboxItem => ({ kind: "pr", key: `pr:${prKey(pr)}`, pr, updatedAt: pr.updatedAt });
export const inboxIssue = (issue: IssueItem): InboxItem => ({ kind: "issue", key: `issue:${issueKey(issue)}`, issue, updatedAt: issue.updatedAt });
/** A pull request's Inbox key from its project and number, for a pick (an issue's Linked line, a kept place from before Inbox). */
export const inboxPrKey = (projectId: string, n: number) => `pr:${prKey({ projectId, number: n })}`;

/** Whether it waits on you: a review asked of you on one that isn't yours and is still open, or an open issue assigned to you. */
export function needsYou(it: InboxItem) {
  if (it.kind === "pr") return it.pr.reviewRequested && !it.pr.mine && (it.pr.state === "open" || it.pr.state === "draft");
  return it.issue.assignedToMe && it.issue.state === "open";
}

/** Unread: never opened here, or changed since it was (`read` holds when each was last read, by key). */
export const isUnread = (it: { key: string; updatedAt: number }, read: Record<string, number>) => (read[it.key] ?? 0) < it.updatedAt;

/** The blue dot on Inbox at the sidebar's foot: something that needs you and that you haven't read since it changed. */
export function inboxDot(prs: PrItem[] | null, issues: IssueItem[] | null, read: Record<string, number>) {
  return [...(prs ?? []).map(inboxPr), ...(issues ?? []).map(inboxIssue)].some((it) => needsYou(it) && isUnread(it, read));
}

/** Matches the search field's words and filters, as each page did on its own (prMatches, issueMatches). */
export const inboxMatches = (it: InboxItem, s: Search) => (it.kind === "pr" ? prMatches(it.pr, s) : issueMatches(it.issue, s));

export type InboxSort = "updated" | "number" | "size" | "comments";
/** Each page's sorts in one menu: Most changed orders pull requests by their size, Most talked about issues by their comments. */
export const INBOX_SORTS: Record<InboxSort, string> = { updated: "Recently updated", number: "Newest first", size: "Most changed", comments: "Most talked about" };
const numberOf = (it: InboxItem) => (it.kind === "pr" ? it.pr.number : (it.issue.number ?? 0));
const sizeOf = (it: InboxItem) => (it.kind === "pr" ? it.pr.additions + it.pr.deletions : -1);
const talkOf = (it: InboxItem) => (it.kind === "issue" ? it.issue.comments : -1);
const inboxOrder = (sort: InboxSort) => (a: InboxItem, b: InboxItem) =>
  (sort === "number" ? numberOf(b) - numberOf(a) : sort === "size" ? sizeOf(b) - sizeOf(a) : sort === "comments" ? talkOf(b) - talkOf(a) : 0) || b.updatedAt - a.updatedAt;

/** Needs you, then Everything else, each in the sort picked; an empty group is left out. */
export function groupInbox(items: InboxItem[], sort: InboxSort = "updated"): Group<InboxItem>[] {
  const by = inboxOrder(sort);
  return [
    { id: "needs", name: "Needs you", items: items.filter(needsYou).sort(by) },
    { id: "rest", name: "Everything else", items: items.filter((i) => !needsYou(i)).sort(by) },
  ].filter((g) => g.items.length > 0);
}

/** A row's first line: "Pull request · foreshore #131", "Issue · foreshore #48", "Linear · LIN-12". `where`: the pull request's place (prWhere). */
export function inboxWhere(it: InboxItem, where?: string) {
  if (it.kind === "pr") return `Pull request · ${where ?? it.pr.project} #${it.pr.number}`;
  return it.issue.tracker === "linear" ? `Linear · ${it.issue.key}` : `Issue · ${it.issue.project} ${it.issue.key}`;
}

export type InboxTag = { text: string; tone: "warn" | "danger" | "ok" | "new" | "merged" | "neutral" | "muted" };
/**
  A row's tags after its title, as board Main draws them: why it is yours to look at (Review requested, Assigned, Yours),
  a draft, merged or closed, a pull request's size and how its checks stand. Its labels follow in their own colours.
*/
export function inboxTags(it: InboxItem): InboxTag[] {
  const out: InboxTag[] = [];
  if (it.kind === "pr") {
    const p = it.pr;
    if (p.reviewRequested && !p.mine) out.push({ text: "Review requested", tone: "warn" });
    else if (p.mine) out.push({ text: "Yours", tone: "new" });
    if (p.state === "draft") out.push({ text: "Draft", tone: "muted" });
    if (p.state === "merged") out.push({ text: "Merged", tone: "merged" });
    if (p.state === "closed") out.push({ text: "Closed", tone: "danger" });
    out.push({ text: `+${p.additions.toLocaleString(locale("en-US"))} −${p.deletions.toLocaleString(locale("en-US"))}`, tone: "neutral" });
    const c = checksSaid(p.checks);
    const n = c?.tone === "bad" ? (p.checks?.failed ?? 0) : 0;
    if (c && p.state !== "merged" && p.state !== "closed") out.push(c.tone === "bad" ? { text: `${n} ${n === 1 ? "check" : "checks"} failing`, tone: "danger" } : c.tone === "ok" ? { text: "Checks passed", tone: "ok" } : { text: c.short, tone: "neutral" });
    return out;
  }
  const i = it.issue;
  if (i.assignedToMe) out.push({ text: "Assigned", tone: "warn" });
  if (i.state === "closed") out.push({ text: "Closed", tone: "merged" });
  return out;
}

/** "4m 12s", "22s", "1h 3m": how long a check took. */
export function tookWords(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** A check's state and time for its line: "Failed · 4m 12s", "Passed · 22s", "Running · 2m 05s", "Skipped", "Waiting". */
export function checkSaid(c: PrCheck, now = Date.now()) {
  const word = c.state === "pass" ? "Passed" : c.state === "fail" ? "Failed" : c.state === "skipped" ? "Skipped" : c.startedAt ? "Running" : "Waiting";
  const end = c.completedAt ?? (c.state === "pending" ? now : undefined);
  return c.startedAt && end && c.state !== "skipped" ? `${word} · ${tookWords(end - c.startedAt)}` : word;
}

/** Failing first, then running, passed and skipped, each in gh's order. */
export const checksInOrder = (list: PrCheck[]) => {
  const rank = { fail: 0, pending: 1, pass: 2, skipped: 3 } as const;
  return list.map((c, i) => ({ c, i })).sort((a, b) => rank[a.c.state] - rank[b.c.state] || a.i - b.i).map((x) => x.c);
};

/** Fix in a session: the pull request, the check that failed and the end of its log when gh gave one, and what to do. */
export function fixBrief(pr: PrItem, check: string, log: string) {
  return [
    `Pull request #${pr.number}, "${pr.title}": ${pr.branch} into ${pr.base}.`,
    pr.url,
    `Its check "${check}" failed.`,
    log.trim() && `The end of its log:\n\n\`\`\`\n${clip(log, 3000)}\n\`\`\``,
    `Find why it fails and fix it on this branch, with a test where one is missing. Run the check here if you can. Don't push, comment or merge unless I ask.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
  Where the answer box says a comment or review goes, and the toast once it went: on GitHub as you through gh, or on Linear
  through your key. In the Demo the engine keeps it in the detail and posts nothing (worklists.ts demoSaid), so it says so
  rather than claim GitHub.
*/
export function postsWhere(host: string, via: string, demo = false): { via: string; posted: string } {
  if (demo) return { via: "In the Demo nothing is posted", posted: "In the Demo nothing is posted" };
  if (host === "Linear") return { via: `Posts to Linear ${via}`, posted: "On Linear" };
  return { via: `Posts to ${host} as you, ${via}`, posted: `On ${host}, as you` };
}
