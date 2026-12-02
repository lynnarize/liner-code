/*
  A dev-only stand-in for the engine's Security answers, so the Overview and Projects can be drawn before the Demo's data
  lands (or with no engine data at all): open the dev URL with ?ls-mock. It is board A's sample, shaped exactly like the
  contract types (SecurityOverview, SecurityProject, SecurityFinding, ScanRecord, ScanChoices) and dated from today, so
  the small line, "1h ago" and "yesterday" read as they do on the plain-words boards: Sample project with six open (one
  serious that needs a fix, two that do, two Not sure, one with its fix ready to review), liner-site all clear from the
  quick checks, harbour-notes never scanned (pick it for board D, the first visit). Like design/store.ts's ?ld-mock:
  never in a build, where import.meta.env.DEV is false and the whole of it is dropped.
*/
import type { FreeCheckResult, FreeCheckRun, RpcMethod, RpcParams, RpcResult, ScanChoices, ScanRecord, SecondLookState, SecurityFinding, SecurityOverview, SecurityProject, Severity, SeverityCounts } from "@contracts";
import { SEVERITIES, fixingNow, noSeverities } from "@contracts";

export const MOCK = import.meta.env.DEV && typeof location !== "undefined" && new URLSearchParams(location.search).has("ls-mock");

const DAY = 86400000;
const midnight = (at: number) => new Date(new Date(at).toDateString()).getTime();
const dayKey = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

type Sample = { findings: SecurityFinding[]; scans: ScanRecord[]; projects: { id: string; name: string; path: string }[]; checks: Record<string, FreeCheckRun> };

/** The sample, dated from now: Sample project (Foreshore) with six open, liner-site clean, harbour-notes never scanned. */
function sample(now = Date.now()): Sample {
  const today = midnight(now);
  const on = (daysAgo: number, hour = 11) => today - daysAgo * DAY + hour * 3600000;
  const sev = (s: Partial<SeverityCounts>): SeverityCounts => ({ ...noSeverities(), ...s });
  const projects = [
    { id: "p-sample", name: "Sample project", path: "/Users/you/Projects/foreshore" },
    { id: "p-site", name: "liner-site", path: "/Users/you/Projects/liner-site" },
    { id: "p-notes", name: "harbour-notes", path: "/Users/you/Projects/harbour-notes" },
  ];
  const claude = { kind: "own" as const, agent: "@claude:claude-opus-5-5", model: "claude:claude-opus-5-5" };
  const scans: ScanRecord[] = [
    { id: "s4", projectId: "p-sample", depth: "project", reader: claude, threadId: "mock-scan", title: "Full scan", state: "done", startedAt: now - 1.3 * 3600000, finishedAt: now - 1 * 3600000, counts: { found: 3, fresh: 2, already: 1, leftOut: 0, bySeverity: sev({ high: 1, medium: 1, low: 1 }) }, secondLook: "codex:gpt-6.1" },
    { id: "s3", projectId: "p-site", depth: "checks", title: "Quick checks", state: "done", startedAt: on(1, 16), finishedAt: on(1, 16), counts: { found: 0, fresh: 0, already: 0, leftOut: 0, bySeverity: sev({}) } },
    { id: "s2", projectId: "p-sample", depth: "branch", branch: "fix/tide-midnight", reader: claude, title: "Branch scan · fix/tide-midnight", state: "done", startedAt: on(5), finishedAt: on(5), counts: { found: 1, fresh: 1, already: 0, leftOut: 0, bySeverity: sev({ medium: 1 }) }, secondLook: "codex:gpt-6.1" },
    { id: "s1", projectId: "p-sample", depth: "checks", title: "Quick checks", state: "done", startedAt: on(24), finishedAt: on(24), counts: { found: 1, fresh: 1, already: 0, leftOut: 0, bySeverity: sev({ medium: 1 }) } },
  ];
  const look = (state: SecondLookState, words?: string) => ({ state, ...(state !== "none" ? { by: "codex:gpt-6.1", words, at: now - 0.9 * 3600000 } : {}) });
  const f = (id: string, o: Partial<SecurityFinding> & Pick<SecurityFinding, "title" | "severity" | "source" | "foundAt">): SecurityFinding => ({ id, projectId: "p-sample", key: id, sources: [o.source], state: "open", look: look("none"), activity: [{ at: o.foundAt, kind: "found", text: "Found" }], updatedAt: o.foundAt, ...o });
  const why = (lead: string, how: string) => ({ explain: { lead, wrong: lead, fix: { how } } });
  const findings: SecurityFinding[] = [
    f("f1", { title: "The station id goes into the database query as text", short: "station id query", severity: "high", source: "agent", file: "src/routes/station.js", line: 41, area: "The API", scan: "s4", foundAt: now - 1.1 * 3600000, look: look("confirmed", "The id reaches the query unchanged."), ...why("Anyone can read or change the saved alerts by typing a bit of SQL into a station's address.", "Pass the id to the query as a parameter, never as part of its text.") }),
    f("f2", { title: "Anyone signed in can read another person's alert", short: "alert owner check", severity: "medium", source: "agent", file: "src/routes/alerts.js", line: 27, area: "Saved alerts", scan: "s4", foundAt: now - 1.1 * 3600000, look: look("confirmed", "Nothing compares the alert's owner with you."), ...why("Anyone with an account can read any saved alert by changing the number in its address.", "Check that the alert is yours before sending it.") }),
    f("f3", { title: "lodash 4.17.20 has a known problem", short: "lodash 4.17.20", severity: "medium", source: "checks", rule: "GHSA-35jh-r3h4-6jhm", file: "package.json", scan: "s1", foundAt: on(24), ...why("lodash's template can run code it is handed.", "Update lodash to 4.17.21 or later.") }),
    f("f4", { title: "An alert's text may reach the page as HTML", short: "alert text as HTML", severity: "low", source: "agent", file: "src/components/AlertCard.tsx", line: 19, area: "Saved alerts", scan: "s2", foundAt: on(5), look: look("unconfirmed", "React escapes it here, as far as I can see.") }),
    f("f5", { title: "Error pages show where in the code it failed", short: "error page details", severity: "low", source: "agent", file: "server.js", line: 88, area: "The API", scan: "s4", foundAt: now - 1.1 * 3600000, look: look("unconfirmed", "Only in development mode, as far as I can see.") }),
    f("f6", { title: "The admin page checks your role in the browser only", short: "admin role check", severity: "medium", source: "agent", file: "src/pages/admin.tsx", line: 12, area: "Sign-in", scan: "s4", foundAt: now - 1.1 * 3600000, look: look("confirmed", "The server never asks for the role."), fix: { threadId: "mock-fix", state: "ready", at: now - 2 * 60000 } }),
    f("f7", { title: "An API key sits in config.sample.js", short: "API key in config", severity: "high", source: "checks", file: "config.sample.js", line: 3, scan: "s1", state: "fixed", foundAt: on(24), updatedAt: on(1, 10), activity: [{ at: on(24), kind: "found", text: "Found" }, { at: on(1, 10), kind: "fixed", text: "Fixed" }] }),
    f("f8", { title: "The upload size isn't limited", short: "upload size", severity: "low", source: "agent", file: "src/routes/upload.js", line: 20, area: "File uploads", scan: "s2", state: "dismissed", dismissed: { reason: "accepted-risk", at: on(3) }, foundAt: on(5), updatedAt: on(3), activity: [{ at: on(5), kind: "found", text: "Found" }, { at: on(3), kind: "dismissed", text: "Not a problem" }] }),
  ];
  const res = (check: FreeCheckResult["check"], state: FreeCheckResult["state"], at: number, count = 0, note?: string): FreeCheckResult => ({ check, state, count, at, ...(note ? { note } : {}) });
  const ran = now - 1.3 * 3600000;
  const checks: Record<string, FreeCheckRun> = {
    "p-sample": { projectId: "p-sample", results: [res("secrets", "clean", ran), res("packages", "found", ran, 1, "from npm audit"), res("files", "clean", ran)], added: 0, at: ran, scan: "s4" },
    "p-site": { projectId: "p-site", results: [res("secrets", "clean", on(1, 16)), res("packages", "clean", on(1, 16)), res("files", "clean", on(1, 16))], added: 0, at: on(1, 16), scan: "s3" },
  };
  return { findings, scans, projects, checks };
}

/** When a finding stopped being open (fixed or dismissed), for the small line. */
const closedAt = (f: SecurityFinding) => (f.state === "open" ? Infinity : (f.dismissed?.at ?? f.updatedAt));

function overview(days: number, projectId: string | undefined, now = Date.now()): SecurityOverview {
  const s = sample(now);
  const mine = (p: string) => !projectId || p === projectId;
  const all = s.findings.filter((x) => mine(x.projectId));
  const open = all.filter((x) => x.state === "open");
  const from = midnight(now) - (days - 1) * DAY;
  const openAt = (at: number) => all.filter((x) => x.foundAt <= at && closedAt(x) > at).length;
  const scans = s.scans.filter((x) => mine(x.projectId));
  const series = Array.from({ length: days }, (_, i) => {
    const at = from + i * DAY;
    const end = Math.min(at + DAY - 1, now);
    const inDay = (t: number) => t >= at && t < at + DAY;
    return { day: dayKey(at), at, open: openAt(end), scans: scans.filter((x) => inDay(x.startedAt)).map((x) => x.id), found: all.filter((x) => inDay(x.foundAt)).length, fixed: all.filter((x) => x.state === "fixed" && inDay(closedAt(x))).length, dismissed: all.filter((x) => x.state === "dismissed" && inDay(closedAt(x))).length };
  });
  const bySeverity = noSeverities();
  for (const x of open) bySeverity[x.severity]++;
  const byLook: Record<SecondLookState, number> = { none: 0, confirmed: 0, unconfirmed: 0 };
  for (const x of open) byLook[x.look.state]++;
  const fixedIn = all.filter((x) => x.state === "fixed" && closedAt(x) >= from);
  const dismissedIn = all.filter((x) => x.state === "dismissed" && closedAt(x) >= from);
  const reasons: SecurityOverview["dismissReasons"] = {};
  for (const x of dismissedIn) reasons[x.dismissed!.reason] = (reasons[x.dismissed!.reason] ?? 0) + 1;
  const rank = (v: Severity) => SEVERITIES.indexOf(v);
  const working = open.filter((x) => x.fix?.state === "working");
  return {
    days,
    ...(projectId ? { projectId } : {}),
    open: open.length,
    openWeekAgo: openAt(now - 7 * DAY),
    found: all.filter((x) => x.foundAt >= from).length,
    scans: scans.filter((x) => x.startedAt >= from).length,
    fixed: fixedIn.length,
    ...(fixedIn.length ? { lastFixedAt: Math.max(...fixedIn.map(closedAt)) } : {}),
    dismissed: dismissedIn.length,
    dismissReasons: reasons,
    beingFixed: working.length,
    fixThreads: working.map((x) => x.fix!.threadId),
    fixesReady: open.filter((x) => x.fix?.state === "ready").length,
    fixing: open.filter(fixingNow).length,
    series,
    bySeverity,
    byLook,
    byProject: s.projects.filter((p) => mine(p.id) && s.scans.some((x) => x.projectId === p.id)).map((p) => {
      const c = noSeverities();
      for (const x of open) if (x.projectId === p.id) c[x.severity]++;
      return { projectId: p.id, name: p.name, open: open.filter((x) => x.projectId === p.id).length, bySeverity: c };
    }),
    worst: [...open].sort((a, b) => rank(a.severity) - rank(b.severity)).slice(0, 8),
    checks: Object.values(s.checks).filter((r) => mine(r.projectId)).flatMap((r) => r.results).reduce<FreeCheckResult[]>((acc, r) => {
      const had = acc.find((x) => x.check === r.check);
      if (!had) acc.push({ ...r });
      else if (r.state === "found") (had.state = "found"), (had.count += r.count), (had.note = had.note ?? r.note);
      return acc;
    }, []),
  };
}

function projects(now = Date.now()): SecurityProject[] {
  const s = sample(now);
  return s.projects.map((p) => {
    const open = s.findings.filter((x) => x.projectId === p.id && x.state === "open");
    const bySeverity = noSeverities();
    for (const x of open) bySeverity[x.severity]++;
    const scans = s.scans.filter((x) => x.projectId === p.id);
    const areas = p.id === "p-sample" ? ["The API", "Sign-in", "Saved alerts", "File uploads"].map((name) => ({ name, line: "", open: open.filter((x) => x.area?.toLowerCase() === name.toLowerCase()).length })) : [];
    return { projectId: p.id, name: p.name, path: p.path, open: open.length, bySeverity, ...(scans[0] ? { lastScan: scans[0] } : {}), threatModel: { file: "SECURITY.md", exists: areas.length > 0, areas, ...(areas.length ? { written: now - 2 * 3600000 } : {}) }, ...(s.checks[p.id] ? { checks: s.checks[p.id] } : {}), scans, readers: p.id === "p-sample" ? ["claude:claude-opus-5-5", "free checks"] : scans.length ? ["free checks"] : [] };
  });
}

/** What a full scan of a project would take, as Start a scan and the first visit read it. */
function choices(projectId: string): ScanChoices {
  return {
    projectId,
    depths: [
      { depth: "checks", label: "Quick checks only", note: "Passwords and keys in files, packages with known problems, files that shouldn't be in git.", cost: "Seconds", costNote: "free, no AI" },
      { depth: "project", label: "The whole project", note: "Every part, one after another.", cost: "About 25 min", costNote: "a guess from its size" },
    ],
    specialist: [],
    lookedIn: ["Claude Code", "Codex"],
    defaults: { projectId, depth: "project", reader: { kind: "own", agent: "@claude:claude-opus-5-5" }, secondLook: "codex:gpt-6.1", threatModel: { file: "SECURITY.md", write: true } },
    plan: "on your Claude plan",
    threatModel: { file: "SECURITY.md", exists: false, areas: [] },
  };
}

/** The mock's answer to a security.* call, or undefined for one it doesn't stand in for. */
export function mockAnswer<M extends RpcMethod>(method: M, params: RpcParams<M>): RpcResult<M> | undefined {
  const p = params as { days?: number; projectId?: string; state?: string; scan?: string };
  const s = sample();
  const answer: unknown =
    method === "security.overview" ? overview(p.days ?? 30, p.projectId)
    : method === "security.projects" ? projects()
    : method === "security.scans.list" ? s.scans.filter((x) => !p.projectId || x.projectId === p.projectId)
    : method === "security.findings.list" ? s.findings.filter((x) => (!p.projectId || x.projectId === p.projectId) && (!p.state || x.state === p.state) && (!p.scan || x.scan === p.scan))
    : method === "security.scan.options" && p.projectId ? choices(p.projectId)
    : undefined;
  return answer as RpcResult<M> | undefined;
}
