/*
  The Pull request surface's Overview (PrOver.tsx), apart from the markup so it can be tried without a window: the
  facts each under its name, the pull request's own words cut to their first paragraph, the Reviewer's findings in
  their two groups, and which lines of a file a finding opens to. Every fact is said only from what the app already
  has (PrInfo, the PR flow's checks and conflicts, the session's last review); with nothing to say, there is no fact.
*/
import type { Finding, IssueItem, PrCheck as WorkCheck, PrInfo, PrItem } from "../../../contracts/src/index.ts";
import { BREAK, ghParts, ghPlain } from "./gh-words.ts";

const plural = (n: number, word: string) => `${n} ${n === 1 ? word : `${word}s`}`;

export type Tone = "ok" | "warn" | "danger" | "merged";
/** A check as the Overview's card lists it: the PR flow's states, and GitHub's mapped onto them. */
export type OverCheck = { id: string; label: string; state: "queued" | "running" | "passed" | "failed" | "skipped"; result?: string; detail?: string; url?: string };

/** GitHub's checks, in the PR flow's states; a skipped one stays skipped, so it neither passes nor fails anything. */
export const checksOfPr = (checks: PrInfo["checks"]): OverCheck[] =>
  checks.map((c, i) => ({ id: `${i}:${c.name}`, label: c.name, state: c.state === "pass" ? "passed" : c.state === "skipped" ? "skipped" : c.state === "fail" ? "failed" : "running", detail: c.detail }));

/** The session card's checks for the Overview: its agent marks a skipped GitHub check passed with "Skipped" as its result, which is a skipped one here. */
export const checksOfCard = (checks: OverCheck[]): OverCheck[] => checks.map((k) => (k.state === "passed" && k.result === "Skipped" ? { ...k, state: "skipped", result: undefined } : k));

/**
  The Checks fact: what failed first, then what still runs, then how many passed, counting only the checks that ran
  (prChecksOf leaves the skipped ones out the same way). When every check was skipped it says so, in no tone.
  None when there are no checks.
*/
export function checksFact(checks: OverCheck[]): { word: string; tone?: Tone; state: "passed" | "failed" | "running" | "skipped" } | undefined {
  if (!checks.length) return undefined;
  const ran = checks.filter((c) => c.state !== "skipped");
  if (!ran.length) return { word: `${checks.length} skipped`, state: "skipped" };
  const failed = ran.filter((c) => c.state === "failed").length;
  if (failed) return { word: `${failed} failed`, tone: "danger", state: "failed" };
  const waiting = ran.filter((c) => c.state === "running" || c.state === "queued").length;
  if (waiting) return { word: `${waiting} running`, state: "running" };
  return { word: `${ran.length} passed`, tone: "ok", state: "passed" };
}

/**
  One read at a time per key: a second ask while the first is out shares it, and the key is let go as soon as it
  settles, so the next ask reads afresh and nothing is kept beyond the reads in flight.
*/
export function shared<T>(inFlight: Map<string, Promise<T>>, key: string, start: () => Promise<T>): Promise<T> {
  const out = inFlight.get(key);
  if (out) return out;
  const p = start();
  inFlight.set(key, p);
  const done = () => {
    if (inFlight.get(key) === p) inFlight.delete(key);
  };
  p.then(done, done);
  return p;
}

/**
  The Branch fact, for the session's own pull request, from what the card's agent last read of the branch: clashes
  with the base first, then how far the base moved on under it, else up to date. Nothing before the first read, when
  it isn't known yet.
*/
export function branchFact(o: { looked: boolean; conflicts: number; landed: number; base: string }): { word: string; tone?: Tone } | undefined {
  if (o.conflicts) return { word: plural(o.conflicts, "conflict"), tone: "warn" };
  if (!o.looked) return undefined;
  if (o.landed) return { word: `${o.landed} behind ${o.base}` };
  return { word: "Up to date", tone: "ok" };
}

/** The Branch fact for a pull request picked from "#N": GitHub says only whether it merges cleanly. */
export function branchFactOfPr(p: Pick<PrInfo, "state" | "mergeable">): { word: string; tone?: Tone } | undefined {
  if (p.state !== "OPEN") return undefined;
  if (p.mergeable === "CONFLICTING") return { word: "Conflicts", tone: "warn" };
  if (p.mergeable === "MERGEABLE") return { word: "Merges cleanly", tone: "ok" };
  return undefined;
}

type ReviewLike = { status: "running" | "passed" | "blocked" | "error"; findings: Finding[] };

/** The Reviewer fact, in the words its verdict uses in the turn's foot (Timeline.tsx): reading, blockers, notes, passed. */
export function reviewerFact(r: ReviewLike): { word: string; tone?: Tone } {
  if (r.status === "running") return { word: "Reading" };
  const blockers = r.findings.filter((f) => f.severity === "blocking").length;
  if (blockers) return { word: plural(blockers, "blocker"), tone: "warn" };
  if (r.status === "error") return { word: "No verdict" };
  if (r.findings.length) return { word: plural(r.findings.length, "note") };
  return { word: "Passed", tone: "ok" };
}

/** What the Reviewer card's head says after its name: how many of each, or that it is still reading or found nothing. */
export function reviewCount(r: ReviewLike) {
  if (r.status === "running") return "reading";
  const blockers = r.findings.filter((f) => f.severity === "blocking").length;
  const notes = r.findings.length - blockers;
  if (!r.findings.length) return r.status === "error" ? "gave no verdict" : "nothing to note";
  return [blockers && plural(blockers, "blocker"), notes && plural(notes, "note")].filter(Boolean).join(", ");
}

/** The findings in their two groups, blockers first, named with the words the app already uses for them; an empty group isn't there. */
export function findingGroups(findings: Finding[]): { key: Finding["severity"]; label: string; list: Finding[] }[] {
  const groups = [
    { key: "blocking" as const, label: "Blockers", list: findings.filter((f) => f.severity === "blocking") },
    { key: "note" as const, label: "Notes", list: findings.filter((f) => f.severity !== "blocking") },
  ];
  return groups.filter((g) => g.list.length);
}

/** Where a finding is, as its line says it: "src/tides.js:18", "src/tides.js:17–19", or the file alone. */
export const whereSaid = (f: Pick<Finding, "file" | "line" | "endLine">) => (f.line ? `${f.file}:${f.line}${f.endLine && f.endLine > f.line ? `–${f.endLine}` : ""}` : f.file);

/** The range a finding names, as the well's head says it: "L18", "L17–19". */
export const rangeSaid = (line: number, endLine?: number) => (endLine && endLine > line ? `L${line}–${endLine}` : `L${line}`);

/**
  Which lines of a file a finding opens to (1-based, both ends in): the lines it names, with `around` on each side,
  inside the file. A long range keeps its first lines, so the well stays a few lines tall. Undefined when the file has
  no such line any more (it changed since the review).
*/
export function peekRange(total: number, line: number, endLine = line, around = 2, most = 14): { from: number; to: number; hotFrom: number; hotTo: number } | undefined {
  if (!Number.isFinite(line) || line < 1 || line > total) return undefined;
  const hotTo = Math.min(Math.max(endLine, line), total, line + most - 1);
  const from = Math.max(1, line - around);
  const to = Math.min(total, hotTo + around, from + most + around * 2 - 1);
  return { from, to, hotFrom: line, hotTo };
}

/**
  A pull request's own words, cut to the first paragraph that says something: what GitHub hides (comments a template
  leaves) and lines that are only headings are skipped, the lines of the paragraph are joined and lose their markdown
  (`code` keeps its ticks, which the Overview draws), and a long one is cut at a word.
*/
export function firstParagraph(body: string | undefined, most = 480): string {
  if (!body) return "";
  const text = ghParts(body).map((p) => ("md" in p ? p.md : "")).join("\n\n").replaceAll(BREAK, "\n");
  for (const para of text.split(/\n\s*\n/)) {
    const lines = para.split("\n").map((l) => l.trim()).filter((l) => l && !/^#{1,6}\s/.test(l) && !/^(-{3,}|\*{3,}|_{3,})$/.test(l));
    const said = ghPlain(lines.join(" "));
    if (!said) continue;
    if (said.length <= most) return said;
    const cut = said.slice(0, most);
    return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), most - 40)).trimEnd()}…`;
  }
  return "";
}

/* ---------- The Inbox's detail, in the Overview's shape ---------- */

/** A fact as the Inbox's detail says it: its name, its words and tone, which mark leads its chip, and a change's counts. */
export type FactSaid = { name: string; word: string; tone?: Tone; mark?: "pr" | "passed" | "failed" | "running" | "review" | "fork" | "clock" | "issue" | "you"; add?: number; del?: number };

/** A check from the Inbox's read of a pull request (gh), in the Overview's states: a pending one that started runs, one that hasn't waits. */
export const checksOfInbox = (list: WorkCheck[], said: (c: WorkCheck) => string): OverCheck[] =>
  list.map((c, i) => ({ id: `${i}:${c.name}`, label: c.workflow && c.workflow !== c.name ? `${c.workflow} · ${c.name}` : c.name, state: c.state === "pass" ? "passed" : c.state === "fail" ? "failed" : c.state === "skipped" ? "skipped" : c.startedAt ? "running" : "queued", detail: said(c), ...(c.url ? { url: c.url } : {}) }));

/**
  An Inbox pull request's facts, from what its row and its detail carry and nothing else: how it stands, its checks (the
  failing count of all of them, in the danger tone), where your review stands (the row's own badge words), a fork, what it
  changes and when it last moved. Its branch and base are the head's line, so no fact says them again; the list carries no
  review decision, so none is said. `when` is how long ago, in the app's words.
*/
export function inboxPrFacts(p: Pick<PrItem, "state" | "checks" | "mine" | "reviewRequested" | "files" | "additions" | "deletions">, o: { when: string; fork?: boolean }): FactSaid[] {
  const out: FactSaid[] = [];
  const status = { open: { word: "Open", tone: "ok" as Tone }, draft: { word: "Draft" }, merged: { word: "Merged", tone: "merged" as Tone }, closed: { word: "Closed", tone: "danger" as Tone } }[p.state];
  out.push({ name: "Status", mark: "pr", ...status });
  const c = p.checks;
  const total = c ? c.passed + c.failed + c.pending : 0;
  if (c && total) out.push(c.failed ? { name: "Checks", word: `${c.failed} of ${total} failing`, tone: "danger", mark: "failed" } : c.pending ? { name: "Checks", word: `${c.pending} running`, mark: "running" } : { name: "Checks", word: `${c.passed} passed`, tone: "ok", mark: "passed" });
  if (p.mine) out.push({ name: "Review", word: "Yours", mark: "you" });
  else if (p.reviewRequested && (p.state === "open" || p.state === "draft")) out.push({ name: "Review", word: "Review requested", tone: "warn", mark: "review" });
  if (o.fork) out.push({ name: "Branch", word: "From a fork", mark: "fork" });
  out.push({ name: "Changes", word: plural(p.files, "file"), add: p.additions, del: p.deletions });
  out.push({ name: p.state === "merged" ? "Merged" : p.state === "closed" ? "Closed" : "Updated", word: o.when, mark: "clock" });
  return out;
}

/**
  An issue's facts: how it stands, that it is assigned to you (the only assignee the list knows), when it last moved.
  Its labels and its linked pull requests are facts too, drawn as their own chips by the detail; its comments are counted
  in the Comments card's head, so no fact counts them again.
*/
export function inboxIssueFacts(i: Pick<IssueItem, "state" | "assignedToMe">, o: { when: string }): FactSaid[] {
  const out: FactSaid[] = [{ name: "Status", word: i.state === "closed" ? "Closed" : "Open", tone: i.state === "closed" ? "merged" : "ok", mark: "issue" }];
  if (i.assignedToMe) out.push({ name: "Assigned", word: "To you", tone: "warn", mark: "you" });
  out.push({ name: i.state === "closed" ? "Closed" : "Updated", word: o.when, mark: "clock" });
  return out;
}
