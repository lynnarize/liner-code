/*
  Liner Security: Overview (board A), answer first. One card says how it stands: the dotted orb in the colour of the worst
  open problem, ONE sentence that answers ("1 serious problem needs a fix"), a line naming that problem in plain words,
  and ONE next step (Fix it, Review the fix, or Start a scan) beside See the problem; at its right the four counts (open,
  fixing, fixed, not a problem) over a small line of the open count across the period. Under it, To do: the open problems
  grouped by what you do with them (Needs a fix, Not sure, Fixing), each row with its one action; beside it a card of the
  projects (each in a word: "2 open", "All clear", "Never scanned", and Scan) and one of the quick checks (Run again).
  Open, Fixing and the three groups are counted from one list (the open problems, security.findings.list), with the
  contract's one rule for the groups (problemGroup), so the figures and the list can't disagree.
  Board D, the first visit, takes the page while the picked project (or every project) was never scanned or checked:
  the orb in grey, "Is <project> safe? Let's find out.", two ways to start (Quick checks, A full scan with the tool that
  would run it, its time and whose plan) and the three steps.
  The period and the project are picked in the top row and kept in the face's store, so Problems reads the same scope.
  Everything is asked again whenever the engine says Security changed. Builder U1.
*/
import { useEffect, useMemo, useState } from "react";
import type { DismissReason, FreeCheckId, FreeCheckResult, ScanRecord, SecurityFinding, SecurityOverview, SecurityProject, Severity, SeverityCounts } from "@contracts";
import { FREE_CHECK_LABEL, SEVERITIES, SEVERITY_LABEL, SECOND_LOOK_LABEL, noSeverities, problemGroup, scanName, shortOf } from "@contracts";
import { rpc, useEngine } from "../engine";
import { toast } from "@liner/components/toast/toast";
import { I, ModelMark, StateMark, StepMark } from "../icons";
import { PaneNote } from "../Pane";
import { agentOf, modelLabel, plural, providerLabel, shortName, toolMarkOf } from "../model";
import { ProjectTile } from "../SideCards";
import { Pop, Row, Sep } from "../ui";
import { ProjectRowMark } from "../ProjectMark";
import { useSec } from "./data";
import { OpenChart } from "./OpenChart";
import { askToFix, Orb, orbTone, PageTop, SevBar, SevMark, toolName } from "./parts";
import { fullScanOf } from "./picks";
import { addSecurityFolder, goSecurity, onSecurity, setSecurityScope, useSecurityProjects, useSecurityScope } from "./store";
import { when } from "./when";
import "./overview.css";

const PERIODS = [7, 30, 90];
const CHECKS: FreeCheckId[] = ["secrets", "packages", "files"];
/** Rows a To do group shows before "N more in Problems": its count in the heading is always the whole group's. */
const ROWS_PER_GROUP = 5;
/** Projects the Overview's card lists before "All". */
const PROJECT_ROWS = 5;

/** An overview with nothing in it, so the cards stand at their size while the first answer comes. */
const blank = (days: number): SecurityOverview => ({ days, open: 0, openWeekAgo: 0, found: 0, scans: 0, fixed: 0, dismissed: 0, dismissReasons: {}, beingFixed: 0, fixThreads: [], fixing: 0, series: [], bySeverity: noSeverities(), byLook: { none: 0, confirmed: 0, unconfirmed: 0 }, byProject: [], worst: [], checks: [] });
/** A model ref as a scan record holds its reader: "@demo:demo" or an agent profile, made a ref the labels read. */
const readerRef = (s: ScanRecord) => (s.reader ? (s.reader.kind === "own" ? (s.reader.model ?? s.reader.agent) : s.reader.model) : "").replace(/^@/, "");
/** Worst first, as the engine sorts its lists: by severity, then the newest. */
const worst = (a: SecurityFinding, b: SecurityFinding) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || b.foundAt - a.foundAt;
const serious = (s: Severity) => s === "critical" || s === "high";
/** A package with a known problem (the quick checks' npm audit, or GitHub's alert on one): its action is Update. */
const isPackage = (f: SecurityFinding) => /(^|\/)(package(-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(f.file ?? "") || /^GHSA-/i.test(f.rule ?? "");

export function Overview({ sidebar, onSidebar }: { sidebar: boolean; onSidebar: () => void }) {
  const stored = useSecurityScope();
  // The Demo's Sample project is never one of Security's unless the Demo is shown (store.ts useSecurityProjects): left out of
  // every list here, and never the project picked, so a scope left on it reads as All projects.
  const { hidden } = useSecurityProjects();
  const scope = hidden(stored.projectId) ? { ...stored, projectId: undefined } : stored;
  const only = scope.projectId ? { projectId: scope.projectId } : {};
  const { data: whole, error } = useSec("security.overview", { days: scope.days, ...only });
  const { data: everyOne } = useSec("security.projects", {});
  const projects = useMemo(() => everyOne?.filter((p) => !hidden(p.projectId)) ?? null, [everyOne, hidden]);
  // Across every project the engine still counts a hidden Sample project in (its byProject lists it): its own overview is
  // taken off the figures, so they add up to what is shown. Once the engine leaves it out, nothing is asked or taken off.
  const leftOut = !scope.projectId ? whole?.byProject.find((p) => hidden(p.projectId))?.projectId : undefined;
  const out = useOverviewOf(scope.days, leftOut);
  const data = useMemo(() => (!whole || !leftOut ? whole : out ? less(whole, out, projects ?? []) : null), [whole, leftOut, out, projects]);
  const { data: allScans } = useSec("security.scans.list", only, ["scans"]);
  const scans = useMemo(() => allScans?.filter((s) => !hidden(s.projectId)) ?? null, [allScans, hidden]);
  // The one source of Open, Fixing and To do: every open problem in the scope, worst first.
  const { data: openAll } = useSec("security.findings.list", { ...only, state: "open" }, ["findings"]);
  const open = useMemo(() => openAll?.filter((f) => !hidden(f.projectId)).sort(worst) ?? null, [openAll, hidden]);
  const o = data ?? blank(scope.days);
  const picked = projects?.find((p) => p.projectId === scope.projectId);
  const inScope = projects ? (picked ? [picked] : projects) : [];
  // Never scanned or checked (the picked project, or every one): board D in place of empty cards. With no project of
  // yours at all (the Sample project never counts unless the Demo is shown), the same, worded as adding one.
  const firstVisit = projects !== null && data !== null && (!projects.length || (!inScope.some((p) => p.lastScan || p.checks) && o.open === 0));
  const pickable = (projects ?? []).filter((p) => p.lastScan || p.checks || p.open);
  const unscanned = (projects ?? []).length - pickable.length;
  const [everyProject, setEveryProject] = useState(false);
  const running = scans?.filter((x) => x.state === "running" || x.state === "asking").sort((a, b) => b.startedAt - a.startedAt)[0];
  const loading = data === null || open === null;

  return (
    <div className="ls-page">
      <PageTop title="Overview" sidebar={sidebar} onSidebar={onSidebar}>
        {!firstVisit && (
          <Pop label="Period" menu align="end" triggerClass="lo-cb l-focus" trigger={<><I.calendar size={14} />{`Last ${scope.days} days`}<I.chevD size={12} /></>}>
            {(close) => PERIODS.map((d) => <Row key={d} title={`Last ${d} days`} on={d === scope.days} onPick={() => (close(), setSecurityScope({ days: d }))} />)}
          </Pop>
        )}
        <Pop label="Project" menu align="end" triggerClass="lo-cb l-focus" trigger={<><span className="lc-strip-cap">{picked?.name ?? "All projects"}</span><I.chevD size={12} /></>}>
          {(close) => (
            <>
              <Row title="All projects" on={!scope.projectId} onPick={() => (close(), setSecurityScope({ projectId: undefined }))} />
              <Sep />
              {(everyProject ? (projects ?? []) : (projects ?? []).filter((p) => pickable.includes(p) || p.projectId === scope.projectId)).map((p) => (
                <Row key={p.projectId} title={p.name} icon={<ProjectRowMark id={p.projectId} name={p.name} />} on={p.projectId === scope.projectId} onPick={() => (close(), setSecurityScope({ projectId: p.projectId }))} />
              ))}
              {/* Never-scanned folders wait behind one quiet row, so the menu stays short with many projects. */}
              {!everyProject && unscanned > 0 && <Row title={`${unscanned} not scanned yet`} note="Show them too" icon={<I.chevD size={16} />} onPick={() => setEveryProject(true)} />}
            </>
          )}
        </Pop>
        {/* No Start a scan here: the sidebar's New row and ⌘N start one, as New session and New design do, and the one ink
            button on the page is the answer card's next step. */}
      </PageTop>
      <div className="ls-scroll">
        {error && data === null ? (
          <div className="lo-col">
            <PaneNote icon={<I.shield size={16} />} title="The overview didn't load">{error}</PaneNote>
          </div>
        ) : firstVisit ? (
          <FirstVisit projects={inScope} picked={picked} noProject={!projects?.length} />
        ) : (
          <div className="lo-ov" data-loading={loading || undefined}>
            <Hero o={o} open={open ?? []} loaded={!loading} scans={scans ?? []} projects={projects ?? []} picked={picked} running={Boolean(running)} />
            {running && <Running s={running} projects={projects ?? []} />}
            <div className="lo-two">
              <ToDo open={open ?? []} loaded={!loading} />
              <div className="lo-right">
                <ProjectsCard projects={projects ?? []} />
                <QuickChecks checks={o.checks} projects={inScope} scans={scans ?? []} open={open ?? []} />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** One project's overview, asked only while `projectId` is set, and again (at most once in 150 ms) whenever Security changes. */
function useOverviewOf(days: number, projectId: string | undefined): SecurityOverview | null {
  const key = projectId ? `${days} ${projectId}` : "";
  const [got, setGot] = useState<{ key: string; o: SecurityOverview } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    rpc("security.overview", { days, projectId }).then((o) => live && setGot({ key, o }), () => {});
    return () => void (live = false);
  }, [key, tick]);
  useEffect(() => {
    if (!projectId) return;
    let soon = 0;
    const off = onSecurity(() => void (soon ||= window.setTimeout(() => ((soon = 0), setTick((n) => n + 1)), 150)));
    return () => (off(), clearTimeout(soon));
  }, [projectId]);
  return got?.key === key ? got.o : null;
}

/** The quick checks' latest result for each check across `ps`, read as the engine reads it: one that found something says more. */
function checksOf(ps: SecurityProject[]): FreeCheckResult[] {
  const latest = new Map<FreeCheckId, FreeCheckResult>();
  for (const p of ps) for (const r of p.checks?.results ?? []) {
    const had = latest.get(r.check);
    if (!had || (r.state === "found" && had.state !== "found") || (r.state === had.state && r.at > had.at)) latest.set(r.check, had && r.state === "found" && had.state === "found" ? { ...r, count: had.count + r.count } : r);
  }
  return [...latest.values()];
}

/** The overview across every project less one project's own (`out`): its counts taken off, day by day too; the checks read again from the projects kept. */
function less(all: SecurityOverview, out: SecurityOverview, kept: SecurityProject[]): SecurityOverview {
  const sub = (a = 0, b = 0) => Math.max(0, a - b);
  const sev = (a: SeverityCounts, b: SeverityCounts) => Object.fromEntries(SEVERITIES.map((v) => [v, sub(a[v], b[v])])) as SeverityCounts;
  const reasons = { ...all.dismissReasons };
  for (const [k, n] of Object.entries(out.dismissReasons) as [DismissReason, number][]) reasons[k] = sub(reasons[k], n);
  const theirs = new Map(out.series.map((d) => [d.day, d]));
  const series = all.series.map((d) => {
    const o = theirs.get(d.day);
    if (!o) return d;
    const scans = [...d.scans];
    for (const x of o.scans) {
      const i = scans.indexOf(x);
      if (i >= 0) scans.splice(i, 1);
    }
    return { ...d, open: sub(d.open, o.open), found: sub(d.found, o.found), fixed: sub(d.fixed, o.fixed), dismissed: sub(d.dismissed, o.dismissed), scans };
  });
  const threads = new Set(out.fixThreads);
  const fixed = sub(all.fixed, out.fixed);
  return {
    ...all,
    open: sub(all.open, out.open),
    openWeekAgo: sub(all.openWeekAgo, out.openWeekAgo),
    found: sub(all.found, out.found),
    scans: sub(all.scans, out.scans),
    fixed,
    lastFixedAt: fixed ? all.lastFixedAt : undefined,
    dismissed: sub(all.dismissed, out.dismissed),
    dismissReasons: reasons,
    beingFixed: sub(all.beingFixed, out.beingFixed),
    fixThreads: all.fixThreads.filter((t) => !threads.has(t)),
    fixesReady: sub(all.fixesReady, out.fixesReady),
    fixing: sub(all.fixing, out.fixing),
    series,
    bySeverity: sev(all.bySeverity, out.bySeverity),
    byLook: { confirmed: sub(all.byLook.confirmed, out.byLook.confirmed), unconfirmed: sub(all.byLook.unconfirmed, out.byLook.unconfirmed), none: sub(all.byLook.none, out.byLook.none) },
    checks: checksOf(kept),
  };
}

/** The open problems by what you do with them, each group worst first (problemGroup: the contract's one rule). */
function groupsOf(open: SecurityFinding[]) {
  const g = { fix: [] as SecurityFinding[], unsure: [] as SecurityFinding[], fixing: [] as SecurityFinding[] };
  for (const f of open) {
    const k = problemGroup(f);
    if (k) g[k].push(f);
  }
  return g;
}

/**
  The card that answers first: the orb in the worst open problem's colour, who scanned last, ONE sentence, the problem it
  is about in plain words, ONE next step and See the problem; at its right the four counts and the small line of the open
  count, and what the line did in a week ("up 3 since last week"), said only when it is plain.
*/
function Hero({ o, open, loaded, scans, projects, picked, running }: { o: SecurityOverview; open: SecurityFinding[]; loaded: boolean; scans: ScanRecord[]; projects: SecurityProject[]; picked?: SecurityProject; running: boolean }) {
  const providers = useEngine((s) => s.providers);
  const g = groupsOf(open);
  const ready = g.fixing.filter((f) => f.fix?.state === "ready");
  const needSerious = g.fix.filter((f) => serious(f.severity));
  const toLook = g.fix.length + g.unsure.length;
  const worstSev = open[0]?.severity;
  // Who looked last: the newest agent scan that ended (its tool, and the double-check's), else the quick checks' run.
  const ended = scans.filter((s) => s.state === "done" || s.state === "stopped").sort((a, b) => (b.finishedAt ?? b.startedAt) - (a.finishedAt ?? a.startedAt));
  const agentScan = ended.find((s) => s.depth !== "checks");
  const lastAny = ended[0];
  const scannedProjects = projects.filter((p) => p.lastScan || p.checks);
  const whose = picked?.name ?? (scannedProjects.length === 1 ? scannedProjects[0].name : "All projects");
  // While a scan runs, that is the news; the strip under this card says how far it is.
  const by = running
    ? "scanning now"
    : agentScan
    ? `scanned ${when(agentScan.finishedAt ?? agentScan.startedAt)}${readerRef(agentScan) ? ` by ${toolName(providerLabel(readerRef(agentScan), providers))}` : ""}${agentScan.secondLook ? `, double-checked by ${toolName(providerLabel(agentScan.secondLook.replace(/^@/, ""), providers))}` : ""}`
    : lastAny
      ? `quick checks ${when(lastAny.finishedAt ?? lastAny.startedAt)}`
      : "";
  const lead = (f: SecurityFinding) => (f.explain?.lead || f.title).replace(/\s*$/, "").replace(/([^.!?])$/, "$1.");

  // The one sentence, the problem it is about, and the one next step, in the order a person would want them.
  type Step = { label: string; go: () => void };
  let say: string;
  let line = "";
  let main: Step;
  let more: Step | undefined;
  const see = (f: SecurityFinding): Step => ({ label: "See the problem", go: () => goSecurity({ kind: "findings", finding: f.id }) });
  const review = (f: SecurityFinding) => () => (f.fix?.threadId ? goSecurity({ kind: "scan", threadId: f.fix.threadId }) : goSecurity({ kind: "findings", finding: f.id }));
  if (!open.length) {
    const last = lastAny ? lastAny.finishedAt ?? lastAny.startedAt : undefined;
    say = last ? `Nothing open. Last scanned ${when(last)}.` : "Nothing open.";
    line = o.fixed ? `${plural(o.fixed, "problem")} fixed in the last ${o.days} days. Scan again after a big change.` : "Scan again after a big change, or run the quick checks: they take seconds.";
    main = { label: "Start a scan", go: () => goSecurity({ kind: "start", ...(picked ? { projectId: picked.projectId } : {}) }) };
  } else if (needSerious.length) {
    const f = needSerious[0];
    say = `${plural(needSerious.length, "serious problem")} ${needSerious.length === 1 ? "needs" : "need"} a fix`;
    line = `${lead(f)}${open.length > 1 ? " Fix this one first." : ""}`;
    main = { label: "Fix it", go: () => askToFix(f.id, f.projectId) };
    more = see(f);
  } else if (ready.length) {
    const f = ready[0];
    say = ready.length === 1 ? "A fix is ready to review" : `${ready.length} fixes are ready to review`;
    line = `${f.title}. Look over the change, then merge it.`;
    main = { label: "Review the fix", go: review(f) };
    more = see(f);
  } else if (g.fix.length) {
    const f = g.fix[0];
    say = `${plural(toLook, "problem")} to look at`;
    line = `${lead(f)}${toLook > 1 ? " Start with this one." : ""}`;
    main = { label: isPackage(f) ? "Update it" : "Fix it", go: () => askToFix(f.id, f.projectId) };
    more = see(f);
  } else if (g.unsure.length) {
    const f = g.unsure[0];
    say = `${plural(toLook, "problem")} to look at`;
    line = `${lead(f)} The double-check couldn't confirm it, so take a look.`;
    main = { label: "Look at it", go: () => goSecurity({ kind: "findings", finding: f.id }) };
  } else {
    const f = g.fixing[0];
    say = g.fixing.length === 1 ? "1 problem is being fixed" : `${g.fixing.length} problems are being fixed`;
    line = `${f.title}. Its fix is still at work.`;
    main = { label: "See the fix", go: review(f) };
    more = see(f);
  }

  const counts = { open: loaded ? open.length : o.open, fixing: loaded ? g.fixing.length : (o.fixing ?? 0) };
  const diff = o.open - o.openWeekAgo;
  const trend = !o.series.length ? "" : diff > 0 ? ` · up ${diff} since last week` : diff < 0 ? ` · down ${-diff} since last week` : o.open ? " · the same as last week" : "";
  const tone = loaded ? orbTone(worstSev) : "none";
  return (
    <section className="ls-card lo-hero" aria-label="How it stands">
      <Orb tone={tone} live={running} label={!loaded ? undefined : !worstSev ? "Nothing open" : `Worst open problem: ${SEVERITY_LABEL[worstSev].toLowerCase()}`} />
      <div className="lo-hero-tx">
        {by && <span className="lo-hero-by">{`${whose} · ${by}`}</span>}
        <h2 className="lo-hero-h">{loaded ? say : " "}</h2>
        {loaded && line && <p className="lo-hero-p">{line}</p>}
        {loaded && (
          <div className="lo-hero-acts">
            <button type="button" className="lc-btn l-focus" data-kind="accent" onClick={main.go}>
              {main.label}
            </button>
            {more && (
              <button type="button" className="lc-btn l-focus" data-kind="ghost" onClick={more.go}>
                {more.label}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="lo-hero-nums">
        <div className="lo-kvs">
          {/* Open and fixing are now; fixed and not a problem are the period's, said under them, so neither reads as the
              Problems tabs of the same names, which count every one ever. */}
          <span className="lo-kv" title="Open now">
            <b>{counts.open}</b>open
            <small>now</small>
          </span>
          {/* A fix at work is a state of an open problem, not a place of its own (board 6, FACES-13): counted among the open ones. */}
          <span className="lo-kv" title="Open, with a fix at work or ready to review">
            <b>{counts.fixing}</b>of them
            <small>being fixed</small>
          </span>
          <span className="lo-kv" title={`Fixed in the last ${o.days} days`}>
            <b>{o.fixed}</b>fixed
            <small>{`in ${o.days} days`}</small>
          </span>
          <span className="lo-kv" title={`Marked not a problem in the last ${o.days} days`}>
            <b>{o.dismissed}</b>not a problem
            <small>{`in ${o.days} days`}</small>
          </span>
        </div>
        <OpenChart series={o.series} scans={scans} />
        <span className="lo-spark-cap">{`Open problems, ${o.days} days${trend}`}</span>
      </div>
    </section>
  );
}

/** Where a problem stands, for its row's second line: what the double-check said, or where it came from when nothing double-checks it. */
function standing(f: SecurityFinding) {
  if (f.look.state === "confirmed") return <span className="lo-ok">{SECOND_LOOK_LABEL.confirmed}</span>;
  if (f.look.state === "unconfirmed") return SECOND_LOOK_LABEL.unconfirmed;
  // Where it came from, and for a package what to update to, from the engine's own field (explain.fix.update: the package
  // to change, which for a transitive one is its parent), never parsed out of a sentence.
  const up = f.explain?.fix?.update;
  if (f.source === "checks")
    return up ? (
      <>
        quick checks
        <i className="lo-dot" aria-hidden />
        {`update ${up.name}${up.to ? ` to ${up.to}` : ""}`}
      </>
    ) : (
      "quick checks"
    );
  if (f.source === "github") return "from GitHub alerts";
  if (f.source === "sarif") return "from a report file";
  return SECOND_LOOK_LABEL.none;
}

/**
  To do (board A): the open problems grouped by what you do, Needs a fix, Not sure (the double-check couldn't confirm
  them), Fixing; each heading with the whole group's count, its rows worst first, five at most, then the rest in Problems.
*/
function ToDo({ open, loaded }: { open: SecurityFinding[]; loaded: boolean }) {
  const g = groupsOf(open);
  const group = (key: keyof typeof g, name: string, note?: string) =>
    g[key].length > 0 && (
      <div className="lo-grp-wrap" key={key}>
        <div className="lo-grp">
          <b>{name}</b>
          {g[key].length}
          {note && <span className="lo-grp-note">· {note}</span>}
          <span className="lo-grp-ln" />
        </div>
        {g[key].slice(0, ROWS_PER_GROUP).map((f) => <ProblemRow key={f.id} f={f} />)}
        {g[key].length > ROWS_PER_GROUP && (
          <button type="button" className="lo-more l-focus" onClick={() => goSecurity({ kind: "findings", state: "open" })}>
            {`${g[key].length - ROWS_PER_GROUP} more in Problems`}
          </button>
        )}
      </div>
    );
  return (
    <section className="ls-card lo-todo" aria-label="To do">
      <div className="lo-ch">
        To do<span className="lo-ch-sub">worst first</span>
        <button type="button" className="lo-ch-lk l-focus" onClick={() => goSecurity({ kind: "findings", state: "open" })}>
          All problems
          <I.chevR size={14} />
        </button>
      </div>
      {loaded && !open.length ? (
        <p className="lo-none">Nothing to do. The next scan's problems show here, worst first.</p>
      ) : (
        <>
          {group("fix", "Needs a fix")}
          {group("unsure", "Not sure", "the double-check couldn't confirm these, so take a look")}
          {group("fixing", "Fixing")}
        </>
      )}
    </section>
  );
}

/** One open problem: how bad, its sentence over its file in mono and where it stands, then its one action (Fix, Update, Look, Review). */
function ProblemRow({ f }: { f: SecurityFinding }) {
  const where = f.file ? `${f.file}${f.line ? `:${f.line}` : ""}` : "";
  const g = problemGroup(f);
  const openIt = () => goSecurity({ kind: "findings", finding: f.id });
  const thread = () => (f.fix?.threadId ? goSecurity({ kind: "scan", threadId: f.fix.threadId }) : openIt());
  const state =
    g === "fixing" ? (
      f.fix?.state === "ready" ? (
        <span className="lo-warn lo-mk">
          <StateMark state="needs" size={12} />
          Fix ready to review
        </span>
      ) : (
        <span className="lo-mk">
          <StateMark state="working" size={12} />
          Fixing
        </span>
      )
    ) : (
      standing(f)
    );
  // Every row's action has the one look (the wash button): what the row needs is said in its words, not by a fill.
  const act =
    g === "fixing" ? { label: f.fix?.state === "ready" ? "Review" : "Open", go: thread }
    : g === "unsure" ? { label: "Look", go: openIt }
    : { label: isPackage(f) ? "Update" : "Fix", go: () => askToFix(f.id, f.projectId) };
  return (
    <div className="lo-pr">
      <SevMark severity={f.severity} />
      <button type="button" className="lo-pr-go l-focus" onClick={openIt} aria-label={`${f.title}${where ? `, ${where}` : ""}. Open it in Problems`}>
        <span className="lo-tt">
          <b>{f.title}</b>
          <small>
            {where && <span className="lo-mono" title={f.file}>{where}</span>}
            {where && <i className="lo-dot" aria-hidden />}
            {state}
          </small>
        </span>
      </button>
      <button type="button" className="lc-btn l-focus" data-size="sm" aria-label={`${act.label}: ${shortOf(f)}`} onClick={act.go}>
        {act.label}
      </button>
    </div>
  );
}

/** A project in a word: "6 open", "All clear", "Never scanned", and when it was looked at last. */
function projectWords(p: SecurityProject) {
  const last = p.lastScan ? p.lastScan.finishedAt ?? p.lastScan.startedAt : p.checks?.at;
  if (!last) return { state: "Never scanned", tone: undefined, when: "" };
  const how = p.lastScan && p.lastScan.depth !== "checks" ? `scanned ${when(last)}` : `quick checks ${when(last)}`;
  return p.open ? { state: `${p.open} open`, tone: undefined, when: how } : { state: "All clear", tone: "ok" as const, when: how };
}

/** The Projects card (board A's right column): each project's tile, name, state in a word and Scan; the worst first, five, then All. */
function ProjectsCard({ projects }: { projects: SecurityProject[] }) {
  const last = (p: SecurityProject) => (p.lastScan ? p.lastScan.finishedAt ?? p.lastScan.startedAt : p.checks?.at ?? 0);
  const rows = [...projects].sort((a, b) => b.open - a.open || last(b) - last(a) || a.name.localeCompare(b.name)).slice(0, PROJECT_ROWS);
  return (
    <section className="ls-card lo-pcard" aria-label="Projects">
      <div className="lo-ch">
        Projects<span className="lo-ch-sub">{projects.length}</span>
        <button type="button" className="lo-ch-lk l-focus" onClick={() => goSecurity({ kind: "projects" })}>
          All
          <I.chevR size={14} />
        </button>
      </div>
      {rows.map((p) => {
        const w = projectWords(p);
        return (
          <div key={p.projectId} className="lo-pr lo-pj">
            {/* The project's one mark, the tile the sidebar and Code's header draw (SideCards.tsx ProjectTile). */}
            <ProjectTile id={p.projectId} name={p.name} />
            <button type="button" className="lo-pr-go l-focus" title={p.path} onClick={() => goSecurity({ kind: "projects", projectId: p.projectId })}>
              <span className="lo-tt">
                <b>{p.name}</b>
                <small>
                  <span className={w.tone === "ok" ? "lo-ok" : undefined}>{w.state}</span>
                  {w.when && <i className="lo-dot" aria-hidden />}
                  {w.when}
                </small>
                {p.open > 0 && <SevBar counts={p.bySeverity} width={180} />}
              </span>
            </button>
            <button type="button" className="lc-btn l-focus" data-size="sm" aria-label={`Scan ${p.name}`} onClick={() => goSecurity({ kind: "start", projectId: p.projectId })}>
              Scan
            </button>
          </div>
        );
      })}
    </section>
  );
}

/** A quick check's mark: a tick when it found nothing, the amber box when it found something, a ring when it hasn't run or was skipped, a cross when it failed. */
function CheckMark({ r }: { r?: FreeCheckResult }) {
  if (r?.state === "found") return <StateMark state="needs" size={14} label="Found something" />;
  if (r?.state === "clean") return <StepMark state="done" size={14} tone="ok" />;
  if (r?.state === "failed") return <StepMark state="failed" size={14} />;
  return <StepMark state="waiting" size={14} label={r ? "Skipped" : "Not run"} />;
}

/** A quick check's latest result in a word or two: "None", "1, lodash", "no package-lock.json", "Not run". */
function CheckState({ r, name }: { r?: FreeCheckResult; name?: string }) {
  if (!r) return <span className="lo-stt">Not run</span>;
  if (r.state === "clean") return <span className="lo-stt" data-tone="ok">None</span>;
  if (r.state === "found") return <span className="lo-stt" data-tone="warn">{r.count === 1 && name ? `1, ${name}` : `${r.count} found`}</span>;
  // Skipped or failed: the engine's note says why in a few plain words ("no package-lock.json", "npm not installed"), shown as it is.
  return <span className="lo-stt">{r.note || (r.state === "skipped" ? "Not checked" : "Didn't run")}</span>;
}

/** A scan by its name inside a sentence: one of Liner's own starts small, one named for a pull request or an issue as it is. */
const ownScan = (s: ScanRecord) => (s.depth === "pr" || s.depth === "issue" ? scanName(s) : scanName(s).replace(/^./, (c) => c.toLowerCase()));

/** The Quick checks card: the three checks and what each found last, when they ran (and with what), and Run again. */
function QuickChecks({ checks, projects, scans, open }: { checks: FreeCheckResult[]; projects: SecurityProject[]; scans: ScanRecord[]; open: SecurityFinding[] }) {
  const [busy, setBusy] = useState(false);
  // The latest run across the projects in scope, and the scan it ran with ("Ran with the full scan, 1 hour ago").
  const run = projects.map((p) => p.checks).filter((c): c is NonNullable<SecurityProject["checks"]> => Boolean(c)).sort((a, b) => b.at - a.at)[0];
  const with_ = run?.scan ? scans.find((s) => s.id === run.scan) : undefined;
  // Run with a scan, it is said at that scan's time, as the answer's card and the sidebar say the scan's: one time, one rounding.
  const ran = !run ? "Not run yet" : with_ && with_.depth !== "checks" ? `Ran with the ${ownScan(with_)}, ${when(with_.finishedAt ?? with_.startedAt)}` : `Ran ${when(with_ ? (with_.finishedAt ?? with_.startedAt) : run.at)}`;
  // One package with a known problem says its name ("1, lodash"): a package problem's short name is the package's (shortOf), never words parsed from its title.
  const pkg = open.filter((f) => f.source === "checks" && isPackage(f));
  const again = async () => {
    // Again where they ran before; with none run yet, on every project in scope.
    const where = projects.filter((p) => p.checks).length ? projects.filter((p) => p.checks) : projects;
    if (!where.length) return;
    setBusy(true);
    try {
      await Promise.all(where.map((p) => rpc("security.scan.start", { projectId: p.projectId, depth: "checks", reader: { kind: "own", agent: "" } })));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const running = scans.some((s) => s.depth === "checks" && s.state === "running");
  return (
    <section className="ls-card lo-qcard" aria-label="Quick checks">
      <div className="lo-ch">
        Quick checks<span className="lo-ch-sub">free, no AI</span>
      </div>
      {CHECKS.map((c) => {
        const r = checks.find((x) => x.check === c);
        return (
          <div key={c} className="lo-pr lo-chk">
            <CheckMark r={r} />
            <span className="lo-grow">{FREE_CHECK_LABEL[c]}</span>
            <CheckState r={r} name={c === "packages" && pkg.length === 1 ? shortOf(pkg[0]) : undefined} />
          </div>
        );
      })}
      <div className="lo-pr lo-chk-foot">
        <span className="lo-grow">{running ? "Running now" : ran}</span>
        <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={busy || running || !projects.length} onClick={() => void again()}>
          Run again
        </button>
      </div>
    </section>
  );
}

/** The scan that runs now, as one strip under the answer: its mark, what it scans and how far it is, a bar in the working yellow as
    its progress (the areas of What to protect it has read), Open and Stop. */
function Running({ s, projects }: { s: ScanRecord; projects: SecurityProject[] }) {
  const providers = useEngine((st) => st.providers);
  const p = projects.find((x) => x.projectId === s.projectId);
  const areas = p?.threatModel.areas.length ?? 0;
  const read = s.areasRead?.length ?? 0;
  const share = areas ? Math.min(1, Math.max(0.06, read / areas)) : 0;
  const ref = readerRef(s);
  const who = ref ? `${toolName(providerLabel(ref, providers))}${s.reader?.kind === "own" && !s.reader.model ? "" : ` · ${shortName(modelLabel(ref, providers))}`} reads` : "";
  const line = [who, areas ? `${read} of ${plural(areas, "area")} read` : "", `${plural(s.counts.fresh, "new problem")} so far`].filter(Boolean).join(". ");
  const [busy, setBusy] = useState(false);
  const stop = () => (setBusy(true), void rpc("security.scan.stop", { id: s.id }).catch((e) => toast.error(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false)));
  const name = `${scanName(s)}${p ? ` of ${p.name}` : ""}`;
  return (
    <section className="ls-card lo-run" aria-label={`${name}, running`}>
      <StateMark state={s.state === "asking" ? "needs" : "working"} size={14} label={s.state === "asking" ? "Needs you" : "Working"} />
      <span className="lo-tt">
        <b>{s.state === "asking" ? `${name} is waiting for your answer` : `${name} is running`}</b>
        <small>{line}</small>
      </span>
      {areas > 0 && (
        <span className="lo-run-track" role="img" aria-label={`${read} of ${areas} areas read`}>
          <span className="lo-run-fill lc-live" style={{ width: `${share * 100}%` }} />
        </span>
      )}
      {s.threadId && (
        <button type="button" className="lc-btn l-focus" data-size="sm" onClick={() => goSecurity({ kind: "scan", threadId: s.threadId! })}>
          Open
        </button>
      )}
      <button type="button" className="lc-btn l-focus" data-size="sm" disabled={busy} onClick={stop}>
        Stop
      </button>
    </section>
  );
}

/**
  Board D, the first visit: the grey orb, "Is <project> safe? Let's find out.", what Security does in a paragraph, two
  ways to start (the quick checks; a full scan with the tool that would run it, about how long and on whose plan), a way
  to import alerts instead, and the three steps. With no project at all, the way to add one in the two cards' place.
*/
function FirstVisit({ projects, picked, noProject }: { projects: SecurityProject[]; picked?: SecurityProject; noProject: boolean }) {
  const { hidden } = useSecurityProjects();
  const one = picked ?? (projects.length === 1 ? projects[0] : undefined);
  const name = one?.name;
  const addFolder = async () => {
    const id = await addSecurityFolder(hidden);
    if (id) setSecurityScope({ projectId: id });
  };
  return (
    <div className="lo-hello">
      <span className="lo-hello-orb">
        <Orb tone="none" />
      </span>
      <h1>{noProject ? "Is your code safe? Let's find out." : name ? `Is ${name} safe? Let's find out.` : "Are your projects safe? Let's find out."}</h1>
      <p className="lo-lede">Liner Security reads your code with the agent you already use and lists what someone could misuse, worst first, in plain words. It never changes a file unless you ask it to fix something.</p>
      {noProject ? (
        <div className="lo-starts lo-starts-one">
          <div className="lo-start">
            <span className="lo-start-h">
              <I.folder size={16} />
              Add a project
            </span>
            <p>Pick a folder you work on. Then run the quick checks or a full scan on it.</p>
            <span className="lo-start-f">
              <span className="lc-grow" />
              <button type="button" className="lc-btn l-focus" data-kind="accent" onClick={() => void addFolder()}>
                Add a project
              </button>
            </span>
          </div>
        </div>
      ) : (
        <Starts projects={projects} one={one} />
      )}
      {!noProject && (
        <p className="lo-hello-imp">
          Already use GitHub's security alerts or another scanner?{" "}
          <button type="button" className="lo-inline l-focus" onClick={() => goSecurity({ kind: "findings", source: "github" })}>
            Import them
          </button>{" "}
          instead.
        </p>
      )}
      <ol className="lo-how">
        <li>
          <span className="lo-num">1</span>
          <span>
            <b>Scan</b>
            <small>It reads only. Nothing in your project changes.</small>
          </span>
        </li>
        <li>
          <span className="lo-num">2</span>
          <span>
            <b>Read the problems</b>
            <small>Worst first, each with what can happen and how to fix it.</small>
          </span>
        </li>
        <li>
          <span className="lo-num">3</span>
          <span>
            <b>Fix</b>
            <small>In a separate copy you review and merge, one problem at a time.</small>
          </span>
        </li>
      </ol>
    </div>
  );
}

/** The first visit's two ways to start: the quick checks (every project in scope), and a full scan with the tool, time and plan Start a scan would use. */
function Starts({ projects, one }: { projects: SecurityProject[]; one?: SecurityProject }) {
  const providers = useEngine((s) => s.providers);
  const agents = useEngine((s) => s.agents);
  // What a full scan would cost, for the project picked (or the first, across all): the engine's own words.
  const target = one ?? projects[0];
  const { data: choices } = useSec("security.scan.options", { projectId: target?.projectId ?? "" }, ["model", "scans"]);
  const ok = choices && choices.projectId === target?.projectId ? choices : null;
  const agent = ok?.defaults.reader.kind === "own" ? ok.defaults.reader.agent : "";
  const ref = agent.startsWith("@") ? agent.slice(1) : agent ? agentOf(agent, agents, providers).model : "";
  const tool = ref ? toolName(providerLabel(ref, providers)) : "";
  const look = ok?.defaults.secondLook ? toolName(providerLabel(ok.defaults.secondLook.replace(/^@/, ""), providers)) : "";
  const full = ok?.depths.find((d) => d.depth === "project");
  // Whose plan it runs on; an engine from before plain words said it only as the branch's cost note.
  const plan = ok?.plan ?? ok?.depths.find((d) => d.depth === "branch")?.costNote ?? "";
  const [busy, setBusy] = useState<"checks" | "full" | null>(null);
  const checks = async () => {
    setBusy("checks");
    try {
      await Promise.all(projects.map((p) => rpc("security.scan.start", { projectId: p.projectId, depth: "checks", reader: { kind: "own", agent: "" } })));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  // One project: the full scan starts here, as the card says it (the tool, the time, the plan); across several, Start a scan picks the project.
  const scan = async () => {
    if (!one || !ok || !agent) return goSecurity({ kind: "start", ...(one ? { projectId: one.projectId } : {}) });
    setBusy("full");
    try {
      // Start a scan's defaults, its time limit among them (picks.ts fullScanOf).
      const r = await rpc("security.scan.start", fullScanOf({ ...ok.defaults, projectId: one.projectId }));
      if (r.thread) goSecurity({ kind: "scan", threadId: r.thread.id });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="lo-starts">
      <div className="lo-start">
        <span className="lo-start-h">
          <I.check size={16} />
          Quick checks
        </span>
        <p>Passwords and keys left in your files, packages with known problems, files that shouldn't be in git.</p>
        <span className="lo-start-f">
          <span className="lo-start-cost">
            Seconds <span className="lo-q">· free, no AI</span>
          </span>
          <button type="button" className="lc-btn l-focus" disabled={busy !== null || !projects.length} onClick={() => void checks()}>
            Run quick checks
          </button>
        </span>
      </div>
      <div className="lo-start" data-main>
        <span className="lo-start-h">
          {ref && <ModelMark kind={toolMarkOf(ref.split(":")[0])} size={16} />}
          A full scan
        </span>
        <p>{`${tool || "Your agent"} reads the whole project, area by area${look ? `, and ${look} double-checks what it finds` : ""}. You may get a few questions first.`}</p>
        <span className="lo-start-f">
          <span className="lo-start-cost">
            {full?.cost ?? "Minutes"} {plan && <span className="lo-q">· {plan}</span>}
          </span>
          <button type="button" className="lc-btn l-focus" data-kind="accent" disabled={busy !== null} onClick={() => void scan()}>
            Start a full scan
          </button>
        </span>
      </div>
    </div>
  );
}
