/*
  Liner Security: the shapes the Security face, the engine and the scan's tools share. A finding is one
  problem in one project's code, from wherever it came (an agent's scan, the free checks run on this
  Mac, GitHub's alerts, a SARIF report), kept by the engine under its home, per project, never inside
  the repository. The same problem from two places shows once (findingKey); one you dismissed is
  remembered, so the next scan doesn't raise it again.

  A scan is an ordinary session of a tool you have, at Read only, tagged on the thread (Thread.security):
  it reports findings through Liner's own tools (security_report_finding and friends, engine/src/security-tools.ts),
  so it works with every CLI and endpoint. A Specialist scan is led by a model made for security work
  that a signed-in CLI lists (SPECIALIST_MODELS) or an endpoint you marked, and is sealed: none of your
  skills, plugins, hooks or add-ons load into it.

  The person reads plain words: Problems, Quick checks, Double-checked, Not sure, Not a problem, a separate copy. The labels
  here and the names made here (scanName, shortOf, fixName, eventText) say them; the stored values, the types and the tools
  keep their first names (finding, dismissed, second look, the free checks), so nothing saved changes.

  The RPC and the events are in index.ts, beside the others; the engine's halves are engine/src/security*.ts.
*/
import type { Effort, ProviderId, ProviderInfo } from "./index.ts";
import { familyOf } from "./index.ts";

/** How bad a finding is, worst first. */
export type Severity = "critical" | "high" | "medium" | "low";
/** Every severity, worst first: the order lists, bars and legends go in. */
export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];
/** A severity's word, as the UI writes it. */
export const SEVERITY_LABEL: Record<Severity, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };
/** A count per severity. */
export type SeverityCounts = Record<Severity, number>;
export const noSeverities = (): SeverityCounts => ({ critical: 0, high: 0, medium: 0, low: 0 });

/**
  Where a finding came from: an agent's scan, the quick checks (the free checks: no agent), GitHub's alerts through gh, a
  report file (.sarif) you picked. The labels are the words the person reads; the keys are what is stored.
*/
export type FindingSource = "agent" | "checks" | "github" | "sarif";
export const SOURCE_LABEL: Record<FindingSource, string> = { agent: "A scan", checks: "Quick checks", github: "GitHub alerts", sarif: "A report file (.sarif)" };
/** open: still there; fixed: its fix was merged (or a later scan found it gone); dismissed: you said it isn't a problem, and why. */
export type FindingState = "open" | "fixed" | "dismissed";
/** Why you said a finding isn't a problem (stored as "dismissed"), as the "Not a problem" menu lists the reasons, in this order. */
export type DismissReason = "duplicate" | "false-positive" | "not-actionable" | "accepted-risk" | "mitigated" | "other";
export const DISMISS_LABEL: Record<DismissReason, string> = { duplicate: "Already listed", "false-positive": "Not real", "not-actionable": "Can't act on it", "accepted-risk": "We accept the risk", mitigated: "Already handled", other: "Other" };

/** A piece of code a finding points at: a file's lines from `start` (1-based), the ones that matter in `hit`. */
export type CodeExcerpt = { file: string; start: number; lines: string[]; hit: number[] };
/** One line of a fix's small change: kept as it is (`ctx`), taken out (`del`) or put in (`add`). */
export type FindingChangeLine = { op: "ctx" | "del" | "add"; text: string };
/**
  How to fix a finding, as "How to fix it" reads: `how`, a sentence or two in plain words ("Update lodash to 4.17.21 or
  later"), and when the change is small enough to show, `change`: its file (relative to the project's folder), the line its
  first line of context stands at (`start`, 1-based, when known), and its lines in order. A package's problem also says which
  package to update and to what (`update`): the package itself, or for one brought in by another, the one that brings it in
  ("mkdirp" to "1.0.4" for a problem in minimist), so a list can say it without reading `how`.
*/
export type FindingFixHow = { how: string; change?: { file: string; start?: number; lines: FindingChangeLine[] }; update?: { name: string; to?: string } };
/**
  The finding explained in full, as its panel reads: one sentence first (`lead`: what someone can do with it), then what is
  wrong, where (code excerpts), who can do it, what they get, how to fix it (`fix`), and the steps to see it. Every part but
  `lead` and `wrong` may be missing (a free check knows less than an agent).
*/
export type FindingExplain = { lead: string; wrong: string; where?: CodeExcerpt[]; who?: string; gets?: string; see?: string[]; fix?: FindingFixHow };
/** none: nobody looked again; confirmed / unconfirmed: another maker's model read the code and said so, in its words. */
export type SecondLookState = "none" | "confirmed" | "unconfirmed";
/** The double-check's state as the person reads it (stored as `SecondLook.state`). */
export const SECOND_LOOK_LABEL: Record<SecondLookState, string> = { none: "Not checked yet", confirmed: "Double-checked", unconfirmed: "Not sure" };
/** The second look at a finding: what it said, which model ("<provider>:<model>"), its own sentence, when. */
export type SecondLook = { state: SecondLookState; by?: string; words?: string; at?: number };
/** A fix at work: the session (a worktree of its own) with the finding as its brief. merged closes the finding as fixed. */
export type FindingFix = { threadId: string; state: "working" | "ready" | "merged" | "stopped"; at: number };
/** What happened to a finding, for its Activity tab and the Overview's day-by-day line. Every state change is one. */
export type FindingEventKind = "found" | "raised-again" | "looked" | "dismissed" | "reopened" | "fix-started" | "fixed" | "note";
export type FindingEvent = { at: number; kind: FindingEventKind; text: string; /** Who: a model ref, "you", "free checks", "gh". */ by?: string; scan?: string };

/**
  Words that earlier builds wrote into a finding's activity, and what the person reads for them now: the engine writes the
  new words, and records saved before keep the old ones on disk, so a history list shows `eventText(e)`, not `e.text`.
*/
const OLD_EVENT_WORDS: [RegExp, string][] = [
  [/^Found by the free checks$/, "Found by the quick checks"],
  [/^Brought in from GitHub$/, "Imported from GitHub"],
  [/^Brought in from a SARIF report$/, "Imported from a report file (.sarif)"],
  [/^Raised again by the free checks$/, "Raised again by the quick checks"],
  [/^Raised again by a SARIF report$/, "Raised again by a report file (.sarif)"],
  [/^Confirmed by a second look$/, "Double-checked: it holds"],
  [/^A second look couldn't confirm it$/, "Double-checked: not sure it holds"],
  [/^Dismissed$/, "Marked as not a problem"],
  [/^Dismissed: /, "Not a problem: "],
  [/^Fixed: the free checks no longer find it$/, "Fixed: the quick checks no longer find it"],
  [/, in a worktree of its own$/, ", in a separate copy"],
];
/** A finding's history line as the person reads it: its own words, with an earlier build's words put in today's. */
export function eventText(e: Pick<FindingEvent, "text">): string {
  let t = e.text;
  for (const [re, to] of OLD_EVENT_WORDS) t = t.replace(re, to);
  return t;
}
/** What earlier builds wrote as the double-check's own words when it didn't finish, and what the person reads for it now. */
const OLD_LOOK_WORDS: [RegExp, string][] = [[/^Couldn't confirm: the second look didn't finish/, "Not sure: the double-check didn't finish"]];
/**
  The double-check's words as the person reads them (a finding's `look.words`, or a result's `words` in a scan's chat): its
  own, with what an earlier build stored put in today's words. Undefined when it said nothing.
*/
export function lookText(look: { words?: string } | undefined): string | undefined {
  let t = look?.words;
  if (!t) return undefined;
  for (const [re, to] of OLD_LOOK_WORDS) t = t.replace(re, to);
  return t;
}

/** One problem in one project's code. (Not the Reviewer's `Finding` in index.ts, a note on a diff.) */
export type SecurityFinding = {
  id: string;
  /** The Liner project it is in (a folder Liner Code knows). */
  projectId: string;
  /** One plain sentence: "The station id goes into the database query as text". */
  title: string;
  /**
    Two to four words that name it, for a fix's or a question's name ("admin role check", "station id query"): the scan's
    own, or made by the engine from the title (shortFrom) when it gave none. Always set on what the engine sends; read it
    through shortOf(), which also covers records made elsewhere (a mock).
  */
  short?: string;
  severity: Severity;
  /** The file it is in, relative to the project's folder, and its line. A package problem names the manifest, with no line. */
  file?: string;
  line?: number;
  endLine?: number;
  /** Where it was first found; `sources` holds every place that raised it since (deduplicated, once each). */
  source: FindingSource;
  sources: FindingSource[];
  /** The checker's own rule or advisory id when there is one (npm audit's GHSA, a SARIF ruleId, "secret/aws-key"). */
  rule?: string;
  /**
    Which instance of the rule this is, when the source says (a GitHub code-scanning alert's number "gh:12", a SARIF
    result's fingerprint "fp:…"): part of the key, so two places one rule fires in a file are two findings, and one keeps
    its key when the code above it moves. Unset: the rule and the file are the key.
  */
  instance?: string;
  /** The dedupe key: project + file + a normalised rule or title (findingKey). Set by the engine. */
  key: string;
  state: FindingState;
  /** Why it was dismissed, and when. */
  dismissed?: { reason: DismissReason; note?: string; at: number };
  explain?: FindingExplain;
  look: SecondLook;
  fix?: FindingFix;
  activity: FindingEvent[];
  /** The area of the threat model (a heading of SECURITY.md) it falls under. */
  area?: string;
  /** The scan that found it first; a free check or an import has none. */
  scan?: string;
  /** An address outside Liner where it lives too (a GitHub alert's page). */
  url?: string;
  /** The pull request or issue whose scan found it, when one did. */
  target?: ScanTarget;
  foundAt: number;
  updatedAt: number;
};

/** What a scan, a free check or an import hands the store to add: the store fills in the rest (id, key, state, activity). */
export type NewFinding = Pick<SecurityFinding, "title" | "severity" | "source"> & Partial<Pick<SecurityFinding, "short" | "file" | "line" | "endLine" | "rule" | "instance" | "explain" | "area" | "scan" | "url" | "target">> & { look?: SecondLook };
/** What adding a finding did: added it, merged it into one already there, or left it out because you dismissed it before. */
export type SecurityFindingAdded = { finding: SecurityFinding; outcome: "new" | "already-open" | "reopened" | "dismissed-before" };

/** The longest a finding's short name runs, in characters and in words. */
const SHORT_CHARS = 32;
const SHORT_WORDS = 4;
/** Small words a short name doesn't end on: "station id goes into" reads "station id goes". */
const SHORT_TAIL = new Set(["a", "an", "the", "of", "to", "in", "into", "on", "at", "by", "for", "from", "with", "and", "or", "but", "nor", "as", "is", "are", "was", "has", "have", "had", "its", "their", "your", "his", "her", "it", "that", "which", "where", "when", "what", "who", "can", "may", "be", "not", "no"]);
/** Words before "in" or "on" that make one phrase with it ("sign in", "logged in"): the "in" stays. */
const PARTICLE_OF = /^(?:sign(?:ed)?|log(?:ged)?|opt(?:ed)?|check(?:ed)?)$/i;
/** Words with the small ones taken off their end, one word at least: a short name never ends on "in", "the" or "and". */
function untailed(words: string[]): string[] {
  const out = [...words];
  while (out.length > 1 && SHORT_TAIL.has(out[out.length - 1].toLowerCase()) && !(/^(?:in|on)$/i.test(out[out.length - 1]) && PARTICLE_OF.test(out[out.length - 2]))) out.pop();
  return out;
}
/**
  Two to four words made from a title, for a finding that came with no short name: its first words without a leading "The",
  "A" or "An", cut at a word (never mid-word, never with "…"), not ending on a small word, lower case first unless it is a
  name ("API key is written", "GitHub token…" keep theirs). "The station id goes into the database query as text" makes
  "station id goes".
*/
export function shortFrom(title: string): string {
  const words = title.replace(/\s+/g, " ").trim().replace(/[.!?…:;,]+$/, "").split(" ").filter(Boolean);
  while (words.length > 1 && /^(?:the|a|an)$/i.test(words[0])) words.shift();
  const out: string[] = [];
  for (const w of words) {
    if (out.length >= SHORT_WORDS || (out.length && [...out, w].join(" ").length > SHORT_CHARS)) break;
    out.push(w.length > SHORT_CHARS ? w.slice(0, SHORT_CHARS) : w);
  }
  const s = untailed(out).join(" ").replace(/[,:;.]+$/, "");
  return /^[A-Z][a-z]+(?:\s|$)/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}
/**
  A short name as given (by a scan, a report): one line, no "…" or end marks, five words and 40 characters at most, cut at a
  word and never ending on a small word ("Stripe live key in" reads "Stripe live key"). Undefined when nothing is left, so the
  title's own (shortFrom) is used.
*/
export function cleanShort(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const words = v.replace(/…/g, "").replace(/\s+/g, " ").trim().replace(/[.!?:;,]+$/, "").split(" ").filter(Boolean);
  const out: string[] = [];
  for (const w of words) {
    if (out.length >= 5 || (out.length && [...out, w].join(" ").length > 40)) break;
    out.push(w.slice(0, 40));
  }
  return untailed(out).join(" ") || undefined;
}
/** A finding's short name: its own, else one made from its title. */
export const shortOf = (f: { short?: string; title: string }) => cleanShort(f.short) ?? shortFrom(f.title);
/** A fix's session as the sidebar and its head name it: "Fix: admin role check". The engine titles a new fix's session so. */
export const fixName = (f: { short?: string; title: string }) => `Fix: ${shortOf(f)}`;
/** A question about a finding, named so: "Ask: admin role check". */
export const askName = (f: { short?: string; title: string }) => `Ask: ${shortOf(f)}`;

/** Open, with a fix at work or ready to review: what "Fixing" counts everywhere (the Overview, To do, Problems' tab). */
export const fixingNow = (f: Pick<SecurityFinding, "state" | "fix">) => f.state === "open" && (f.fix?.state === "working" || f.fix?.state === "ready");
/**
  Which "To do" group an open finding falls in, worst first within each: "fixing" (a fix at work or ready, fixingNow), else
  "unsure" (the double-check couldn't confirm it), else "fix" (it needs a fix). Undefined for one that isn't open. The
  Overview's `fixing` counts the same.
*/
export type ProblemGroup = "fix" | "unsure" | "fixing";
export function problemGroup(f: Pick<SecurityFinding, "state" | "fix" | "look">): ProblemGroup | undefined {
  if (f.state !== "open") return undefined;
  if (fixingNow(f)) return "fixing";
  return f.look?.state === "unconfirmed" ? "unsure" : "fix";
}

/** Normalised words of a rule or a title, for the dedupe key: lower case, letters and digits of any script only (a title in Japanese keeps its words), single spaces. */
export const normalKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/**
  The same problem from two sources shows once: same project, same file, same rule (or, with none, the same title in other
  words' case and punctuation), and the same instance of the rule when the source names one.
*/
export function findingKey(projectId: string, f: { file?: string; rule?: string; instance?: string; title: string }): string {
  return `${projectId}\n${(f.file ?? "").replace(/^\.\//, "")}\n${normalKey(f.rule || f.title)}${f.instance ? `\n${f.instance.trim()}` : ""}`;
}

/**
  How far a scan reads: the free checks only (no agent), what this branch changed, the whole project, or one target someone
  else opened: a pull request's changes ("pr"), or an issue checked against the code ("issue"). Both read the project as it
  is and never check anything out over the person's working copy (security-targets.ts).
*/
export type ScanDepth = "checks" | "branch" | "project" | "pr" | "issue";
/** What a scan looks at, as "What should it look at?" words it. */
export const DEPTH_LABEL: Record<ScanDepth, string> = { checks: "Quick checks only", branch: "This branch's changes", project: "The whole project", pr: "A pull request's changes", issue: "An issue, checked against the code" };

/** A pull request or an issue a scan reads (ScanOptions.target): by its project and its number, or an issue's key ("#42", "LIN-12"). */
export type ScanTarget = { kind: "pr"; projectId: string; number: number } | { kind: "issue"; projectId: string; key: string };
/** A target's key for security.targetStatus's answer: "pr:<projectId>:<number>" or "issue:<projectId>:<key>". */
export const targetKey = (t: ScanTarget) => (t.kind === "pr" ? `pr:${t.projectId}:${t.number}` : `issue:${t.projectId}:${t.key}`);
/** A target as the UI writes it: "#128", "LIN-12". */
export const targetName = (t: ScanTarget) => (t.kind === "pr" ? `#${t.number}` : /^\d+$/.test(t.key) ? `#${t.key}` : t.key);
/** What an issue scan decided: the problem is in the code as described, it isn't, or it couldn't tell from reading. */
export type IssueVerdict = "real" | "not-real" | "unsure";
export const VERDICT_LABEL: Record<IssueVerdict, string> = { real: "Real", "not-real": "Not real", unsure: "Couldn't tell" };
/**
  A target's last scan, as a list's chip and the dock read it: its state (asking counts as running), what it found open by
  severity (critical counted in high), its closing sentence, and for an issue what it decided.
*/
export type ScanSummary = { scanId: string; threadId: string; state: "running" | "done" | "stopped" | "failed"; high: number; medium: number; low: number; lead?: string; at: number; verdict?: IssueVerdict; /** An issue scan's severity, when it found the issue real. */ severity?: Severity };
/**
  Who can scan a target, as the "Who scans #128" menu lists them (security.readers): `id` is what scanTarget takes as
  `reader` (a model ref "@<provider>:<model>", or a SpecialistSource id "cli:…"), `brand` the tool's id for its mark
  (brands.ts). `default`: the one the chip runs with. `specialist`: a sealed Specialist scan. `look`: not a reader but the
  second look a scan ends with (another maker's model), shown under its own heading.
*/
export type ScanReaderChoice = { id: string; label: string; brand: string; note?: string; default?: boolean; specialist?: boolean; look?: boolean; /** The tool's name for a group heading: "Claude Code". */ tool?: string };
/**
  Who reads it. own: a tool you have (`agent`: a model ref "@<provider>:<model>" or one of your agents), the scan's
  lead. specialist: a security model leads (`model`, "@<provider>:<model>"; `source`: the SpecialistSource it came
  from), sealed and Read only; where the pairing exists, `sidekick` (your own tool's model ref, no @) does the reading.
*/
export type ScanReader =
  | { kind: "own"; agent: string; model?: string; effort?: Effort }
  | { kind: "specialist"; source: string; model: string; effort?: Effort; sidekick?: string };
/** The choices on Start a scan (board C). */
export type ScanOptions = {
  projectId: string;
  depth: ScanDepth;
  /** Unused for depth "checks". */
  reader: ScanReader;
  /** A second look by another maker's model, "<provider>:<model>"; unset: off. */
  secondLook?: string;
  /** The threat model: the file (SECURITY.md by default), and whether the scan may write it when it is missing (asked again on the card). */
  threatModel?: { file: string; write: boolean };
  /** Stops after this many minutes; unset: no limit, it runs till it finishes or you stop it. */
  stopsAfter?: number;
  /** "Look at first", in your words. */
  lookFirst?: string;
  /** For depth "branch": what it is compared with (the main branch when unset). */
  base?: string;
  /** For depth "pr" and "issue": the pull request or issue it reads. */
  target?: ScanTarget;
};
export type ScanState = "running" | "asking" | "done" | "stopped" | "failed";
/** One scan: the free checks alone, or a session of a tool (threadId). */
export type ScanRecord = {
  id: string;
  projectId: string;
  depth: ScanDepth;
  /** Unset for depth "checks". */
  reader?: ScanReader;
  /** The scan session, for an agent's scan. */
  threadId?: string;
  /**
    Its name by kind, as scanName() makes it ("Full scan", "Branch scan · fix/tide-midnight"). Records saved before say
    "Sample project, in full": show scanName(record), never this.
  */
  title: string;
  /** For depth "branch": the branch it read, for its name. Unset in records saved before. */
  branch?: string;
  state: ScanState;
  startedAt: number;
  finishedAt?: number;
  /**
    found: every finding it reported; fresh: of those, the new problems (new, or found again after a fix: the same thing an
    Overview day's `fresh` counts); already: open before, not raised again; left out: you'd said before they aren't problems.
    "N new problems" reads `fresh`, never `found`.
  */
  counts: { found: number; fresh: number; already: number; leftOut: number; bySeverity: SeverityCounts };
  secondLook?: string;
  stopsAfter?: number;
  /** Areas of the threat model it has read so far, by name. */
  areasRead?: string[];
  /** Areas it is reading now. */
  areasReading?: string[];
  /** Areas this scan won't read ("This branch did not touch it"). */
  areasUntouched?: string[];
  /** Its closing words: what the branch lets someone do, what it didn't get to. */
  summary?: string;
  error?: string;
  /** When the engine stops it ("Stops after"): pushed on by the time it waits on your answers. Set while it runs. */
  endsAt?: number;
  /** The second look is reading what it found (after the scan's own turn ended). */
  looking?: boolean;
  /** What it read and what it did not get to, as it said at its end (security_finish), each a sentence. */
  read?: string[];
  missed?: string[];
  /** For depth "pr" and "issue": what it read, its title then, and the head commit a pull request was at (the watcher scans again when it moves). */
  target?: ScanTarget;
  targetTitle?: string;
  headSha?: string;
  /** Started by Scan new PRs, not by the person. */
  auto?: boolean;
  /** For a pull request: how many files it changes, and what the free checks found in the lines it adds. */
  targetFiles?: number;
  changedChecks?: { state: "clean" | "found" | "skipped"; count: number };
  /** An issue scan's decision (security_finish's verdict), and how bad it is when real. */
  verdict?: IssueVerdict;
  verdictSeverity?: Severity;
};
/**
  A scan named by what it is, never by its project (the sidebar groups by project already): "Full scan", "Branch scan ·
  fix/tide-midnight" ("Branch scan" for one saved before the branch was kept), "Quick checks", "Scan of #128", "Issue LIN-12".
  The engine titles new records and their sessions so; old records read right through this too.
*/
export function scanName(s: Pick<ScanRecord, "depth"> & Partial<Pick<ScanRecord, "branch" | "target">>): string {
  switch (s.depth) {
    case "checks":
      return "Quick checks";
    case "branch":
      return s.branch ? `Branch scan · ${s.branch}` : "Branch scan";
    case "pr":
      return s.target ? `Scan of ${targetName(s.target)}` : "Pull request scan";
    case "issue":
      return s.target ? `Issue ${targetName(s.target)}` : "Issue scan";
    default:
      return "Full scan";
  }
}

/**
  A Liner Security line in a scan's chat (Item kind "security"), put there by the engine as the scan works:
  - finding: the scan reported one (as it was then: read the live one with security.finding.get). `outcome` says whether
    it is new, was already open (not raised again) or was dismissed before (left out; `finding` is "" then). `why`: the
    scan's own sentence on how it ranked it.
  - answers: your answers to its questions were taken (`lines`, each with whether it was the scan's guess, or skipped), and
    saved to the threat model's file (`saved`) or kept for when it is written.
  - look: the second look, a second voice: who (`by`, "<provider>:<model>"), its words, and what it said of each new finding.
    Put once as "running" and replaced (same item id) when it ends.
  - done: the scan ended (done, stopped at its time, stopped by you, failed): its counts and how many held up.
*/
export type SecurityItem =
  | { type: "finding"; scan: string; finding: string; title: string; severity: Severity; file?: string; line?: number; area?: string; outcome: SecurityFindingAdded["outcome"]; why?: string }
  | { type: "answers"; scan: string; asked: number; answered: number; skipped: number; saved?: string; lines: { question: string; answer?: string; guess: boolean }[] }
  | { type: "look"; scan: string; by: string; state: "running" | "done" | "failed"; words?: string; seconds?: number; results: { finding: string; title: string; state: SecondLookState; words?: string }[]; error?: string }
  | { type: "done"; scan: string; state: ScanState; summary?: string; read?: string[]; missed?: string[]; counts: ScanRecord["counts"]; confirmed: number; seconds: number };

/** One of the free checks, run on this Mac with no agent. */
export type FreeCheckId = "secrets" | "packages" | "files";
/** The three quick checks, as the person reads them. */
export const FREE_CHECK_LABEL: Record<FreeCheckId, string> = { secrets: "Passwords and keys in your files", packages: "Packages with known problems", files: "Files that shouldn't be in git" };
/** One free check's last result: clean, found some (count), skipped (no lockfile, not a repository), or failed. */
export type FreeCheckResult = { check: FreeCheckId; state: "clean" | "found" | "skipped" | "failed"; count: number; /** "from npm audit", "no lockfile", why it failed. */ note?: string; at: number };
/** A run of the free checks on one project, and the findings it added (outcome "new" or "reopened"). */
export type FreeCheckRun = { projectId: string; results: FreeCheckResult[]; added: number; at: number; scan?: string };
/** What bringing findings in did. */
export type BringInResult = { added: number; already: number; leftOut: number; note?: string };
/** gh on this Mac, for Bring in: installed, signed in, and the GitHub repository of the project (when one is asked about). */
export type GitHubReach = { installed: boolean; signedIn: boolean; repo?: string };

/** One area of the threat model: a heading of SECURITY.md and the line under it, with what is open in it. */
export type ThreatArea = { name: string; line: string; open: number };
/** The threat model: a file in the repository (SECURITY.md by default), its areas, whether it is there, and when it was last written. */
export type ThreatModel = { file: string; exists: boolean; areas: ThreatArea[]; written?: number };

/** A model made for security work that Liner can run a Specialist scan with. */
export type SpecialistSource = {
  /** "cli:<provider>:<model>" or "endpoint:<endpoint id>". */
  id: string;
  kind: "cli" | "endpoint";
  provider: ProviderId;
  model: string;
  /** "Claude Mythos". */
  label: string;
  /** "through Claude Code", "an API endpoint". */
  via: string;
  /** The model ref a scan's thread runs on, "@<provider>:<model>". */
  ref: string;
  /** Its tool can run it sealed (no skills, plugins, hooks or add-ons): only these are offered. */
  sealable: boolean;
};
/**
  The security models Liner knows by name, matched on the model lists the CLIs report (ProviderInfo.models).
  `family`: the tool that lists it; `match`: tested against the model's id and its label, case aside.
  Keep every name here, in one table.
*/
export const SPECIALIST_MODELS: { family: "claude" | "codex"; label: string; match: string }[] = [
  { family: "claude", label: "Claude Mythos", match: "mythos" },
  { family: "codex", label: "GPT Cyber", match: "cyber" },
];
/**
  Whether a tool can run a sealed session (OpenOptions.sealed: Liner's own tools kept, none of your skills, plugins,
  hooks, MCP servers or add-ons): Claude Code can, the Demo has none to load.
  Codex, OpenCode (and so every API endpoint, which runs through it) and ACP agents can't promise it today, so a Specialist scan is never offered on them.
*/
export const sealable = (provider: ProviderId) => familyOf(provider) === "claude" || provider === "demo";
/** A model counts as a security model (a Specialist's) by SPECIALIST_MODELS' names: it never runs unsealed, as a reader of your own, so Who checks lists it only under Specialist scan. */
export const specialistModel = (provider: string, model: string, label = "") => SPECIALIST_MODELS.some((w) => w.family === familyOf(provider as ProviderId) && `${model} ${label}`.toLowerCase().includes(w.match));
/**
  Whether a tool may read for a scan of a pull request or an issue: installed, driven, signed in by its own word, or (with no
  status command) its models listed by the tool itself, not only the built-in list Liner guessed. The engine refuses a reader
  of any other tool, and Who checks offers none of them.
*/
export const scanReady = (p: ProviderInfo) => Boolean(p.available && p.adapter && p.models.length && (p.id === "demo" || p.endpoint || p.signedIn === true || (p.signedIn === undefined && p.modelsFrom !== "builtin")));

/** A depth as Start a scan offers it: its words and its cost line. */
export type ScanDepthChoice = { depth: ScanDepth; label: string; note: string; cost: string; costNote?: string };
/** What Start a scan needs for one project (security.scan.options). */
export type ScanChoices = {
  projectId: string;
  depths: ScanDepthChoice[];
  /** The security models found; empty shows board C2. */
  specialist: SpecialistSource[];
  /** Where it looked for them, for C2's words: "Claude Code or Codex". */
  lookedIn: string[];
  /** Of those, the tools installed here but signed out ("Claude Code"): a CLI lists its security model only to an account signed in. */
  signedOut?: string[];
  /** What a scan starts with unless you change it. */
  defaults: ScanOptions;
  /** Whose plan the default tool's scan runs on, in a few words: "on your Claude plan", "billed by its API". */
  plan?: string;
  threatModel: ThreatModel;
  /** For "This branch's changes": the branch, what it is compared with, how many files changed. Unset outside a repository. */
  branch?: { name: string; base?: string; files: number };
};

/** One folder Liner Code knows, as Projects (board G) and Overview's split read it. */
export type SecurityProject = {
  projectId: string;
  name: string;
  path: string;
  open: number;
  bySeverity: SeverityCounts;
  lastScan?: ScanRecord;
  threatModel: ThreatModel;
  checks?: FreeCheckRun;
  /** Its scans, newest first (a few). */
  scans: ScanRecord[];
  /** Who has scanned it, as model refs or "free checks", newest first, once each. */
  readers: string[];
};

/**
  One day of the Overview's line: what was open at its end, and what happened in it. `day` is local "YYYY-MM-DD", `at` its
  start. `found`: the problems first found that day. `fresh`: the new problems that day, from any source (found for the first
  time, or found again after a fix): the same thing a scan's `counts.fresh` counts, so a day's scans' new problems never add
  up to more than it. "N new problems" reads `fresh` (optional only so older mocks build: the engine always sends it).
*/
export type OverviewDay = { day: string; at: number; open: number; scans: string[]; found: number; fresh?: number; fixed: number; dismissed: number };
/** The Overview (board A), for a period of days and one project or all. */
export type SecurityOverview = {
  days: number;
  projectId?: string;
  open: number;
  /** Open seven days ago, for "up 3 since last week". */
  openWeekAgo: number;
  /**
    In the period: problems first found, and new problems (`fresh`, as a day's); by how many scans; fixed (problems fixed now
    whose last fix is in it, each once however often it was fixed; and the last fix); not a problem (problems marked so now,
    each once; and by which reasons).
  */
  found: number;
  fresh?: number;
  scans: number;
  fixed: number;
  lastFixedAt?: number;
  dismissed: number;
  dismissReasons: Partial<Record<DismissReason, number>>;
  /**
    "Fixing": open findings with a fix at work or ready to review (fixingNow), each counted once. The Overview's count, To do's
    Fixing group and Problems' Fixing tab all count this. Optional only so older mocks still build: the engine always sends it.
  */
  fixing?: number;
  /** Open findings with a fix still at work (its session working), and those sessions. Kept for older readers: show `fixing`. */
  beingFixed: number;
  fixThreads: string[];
  /** Open findings whose fix session has finished and waits for you to look (ready), not counted in beingFixed. */
  fixesReady?: number;
  series: OverviewDay[];
  bySeverity: SeverityCounts;
  byLook: Record<SecondLookState, number>;
  byProject: { projectId: string; name: string; open: number; bySeverity: SeverityCounts }[];
  /** Open, worst first (a few). */
  worst: SecurityFinding[];
  /** The free checks' latest result for each check, across the projects asked about. */
  checks: FreeCheckResult[];
};

/** What the Security sidebar shows (board A's sidebar): open count, Bring in's two rows, the scans, the fix sessions. */
export type SecuritySide = {
  open: number;
  github: { open: number; reach: GitHubReach };
  sarif: { open: number };
  scans: ScanRecord[];
  /** Fix sessions (Thread.security.kind "fix"), newest first, by thread id. */
  fixes: string[];
};

/** A session's Security tag (Thread.security): a scan (sealed for a Specialist scan), a fix, or a question about a finding. */
export type SecurityTag = { kind: "scan" | "fix" | "ask"; scan?: string; finding?: string; sealed?: boolean };
/** What changed, for security.changed. */
export type SecurityChange = "findings" | "scans" | "checks" | "model" | "projects";

