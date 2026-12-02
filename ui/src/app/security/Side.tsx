/*
  Liner Security's sidebar body, in place of Code's sessions: Overview, Problems (how many are open) and Projects (Start
  a scan is the compose button in the sidebar's field, as Code's New session); then "Scans and fixes" with its one menu,
  its scans, fixes and questions on the list parts every face shares (SideList.tsx): By folder (the default), each
  project a folder holding its own, those needing you first, then those working, then the newest; or By kind, under
  Scans, Fixes and Questions. A row is named by what it is, never by its project again (the folder says that): "Full
  scan", "Branch scan · fix/tide-midnight", "Quick checks", "Scan of #128" (contracts scanName), "Fix: admin role check",
  "Ask: admin role check" (fixName, askName, from its problem when the row can find it). Under the name, its state in
  plain words: "2 new problems", "Nothing new", "Scanning", "Waiting for your answer", "Fix ready, review it" in amber.
  Its time is Security's own (when.ts whenShort: "2h", "yesterday", "8 Nov"), as every page of the face says it.
  A row that waits on you is amber until you open it, then grey, as in Code's list (seenAsk). A fix or a question has
  one action, Archive, as its one button. Then Import: GitHub alerts through gh, a report file (.sarif). None of these
  sessions shows in Code's list (Sidebar.tsx).
  Security's rule holds here: no line ends in "…". Each row's words are measured against the list's width as it is
  drawn (useFit), and a row that would not fit takes its shorter words ("Branch scan", "Needs your answer"), never a cut.
  Everything comes from the engine (security.side, the open and closed problems, and the threads and projects it
  already holds) and is asked again whenever Security changes.
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { ScanRecord, SecurityFinding, Thread } from "@contracts";
import { askName, fixName, scanName, shortFrom } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I, N } from "../icons";
import { clock, plural } from "../model";
import { SideFolder, SideHead, SideLabel, SideMark, SideRow, useFieldNew, useWindowFocused, type SideState } from "../SideList";
import { markLabelOf, markStateOf, prSaid, reviewHeld, seenAsk, sideStateOf, type MarkState } from "../session-state";
import { PaneField } from "../Pane";
import { Row } from "../ui";
import { goSecurity, useSecurity, useSecurityPage, useSecurityProjects, type SecurityPage } from "./store";
import { whenShort } from "./when";
import "./security.css";
import "./side.css";

/**
  How a scan that ended went, in a few words: "2 new problems", "Nothing new", "Stopped", "Ran into a problem". It counts
  what was new (counts.fresh), as the scan's own screen does; what was already open isn't news. A scan that found nothing
  new says "Nothing new" whatever is still open ("All clear" is only for a project with nothing open, which a scan's row
  can't promise). The time is the row's own.
*/
const scanEnd = (s: ScanRecord) => (s.state === "stopped" ? "Stopped" : s.state === "failed" ? "Ran into a problem" : s.counts.fresh ? plural(s.counts.fresh, "new problem") : "Nothing new");
/** A question waiting on you, as a row says it, longest first: the row takes the first that fits. */
const WAITS = ["Waiting for your answer", "Needs your answer", "Needs you"];

/**
  Words that fit a row, measured as the list draws them: the list's width (watched, so dragging the sidebar wider or
  narrower picks again) and a canvas with the list's own font, at the row's sizes (app.css: the title 13.5 at 500, the
  second line 12). `title` and `sub` take the longest of their choices that fits, else the last, shortest one; `sub`
  leaves room for `lead`, the project's name and its folder mark where no folder over the row says it (By kind), and
  `fits` says whether words fit at all.
*/
function useFit() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(240);
  const [family, setFamily] = useState("system-ui, sans-serif");
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setFamily(getComputedStyle(el).fontFamily || "system-ui, sans-serif");
    const fit = () => setW(el.clientWidth || 240);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const ctx = useMemo(() => (typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d")), []);
  const measure = useMemo(() => {
    const width = (text: string, size: number, weight: number) => {
      if (!ctx) return text.length * size * 0.56;
      ctx.font = `${weight} ${size}px ${family}`;
      return ctx.measureText(text).width;
    };
    // The row's own insets (app.css .lc-sl-row[data-compact] .lc-sl-pick: 9 a side), the 8 between the title and its end, and a pixel to spare.
    const pick = (say: string[], room: number, size: number, weight: number) => say.find((t) => width(t, size, weight) <= room) ?? say[say.length - 1];
    // The second line's room: the row's, less a lead (its folder mark, 12 and 4 apart, and "name · ").
    const room = (lead?: string) => w - 19 - (lead ? width(`${lead} · `, 12, 400) + 16 : 0);
    return {
      title: (say: string[], end: { ago?: string; mark?: boolean }) => pick(say, w - 19 - 8 - (end.ago ? width(end.ago, 12, 400) : 0) - (end.mark ? 20 : 0), 13.5, 500),
      sub: (say: string[], lead?: string) => pick(say, room(lead), 12, 400),
      fits: (text: string, lead?: string) => width(text, 12, 400) <= room(lead),
    };
  }, [w, family, ctx]);
  return { ref, ...measure };
}
/** The shorter names a fix or a question row falls back to: its first two words, then the kind alone. */
const shorter = (name: string, kind: string) => {
  const words = name.slice(kind.length + 2).split(" ");
  return [name, ...(words.length > 2 ? [`${kind}: ${words.slice(0, 2).join(" ")}`] : []), kind === "Ask" ? "Question" : kind];
};

/** What the list shows: every project's scans, fixes and questions in its folder, or each kind under its label. */
type View = "folder" | "kind";
const VIEW_KEY = "ls:sb-list";
const SHUT_KEY = "ls:sb-shut";

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "kind" ? "kind" : "folder";
  } catch {
    return "folder";
  }
}
function readShut(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SHUT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // private window: the choice lasts until the window closes
  }
};

/** Draws again once a minute while the window is shown (and at once when it is shown again), so "2m" and "yesterday" stay true. */
function useMinute() {
  const [, setTick] = useState(0);
  useEffect(() => {
    let t = 0;
    const run = () => {
      window.clearInterval(t);
      t = 0;
      if (document.visibilityState === "hidden") return;
      setTick((n) => n + 1);
      t = window.setInterval(() => setTick((n) => n + 1), 60_000);
    };
    run();
    document.addEventListener("visibilitychange", run);
    return () => (window.clearInterval(t), document.removeEventListener("visibilitychange", run));
  }, []);
}

/** One row of the list, with what By folder sorts and folds it by: its project, how pressing it is (needs you, works, rests) and when it began. */
/** `seen`: it waits on you and you've opened it since, or are looking at it now, so it's no longer news (seenAsk). `name`: its title, for the filter. */
type Item = { key: string; projectId: string; rank: 0 | 1 | 2; at: number; state: SideState; seen?: boolean; name: string; row: ReactNode };

export function SecuritySide() {
  const page = useSecurityPage();
  // Asked again for what it shows: its scans, the open problems (GitHub's and reports' among them) and projects (gh's reach).
  const { data, error, loading } = useSecurity("security.side", {}, ["findings", "scans", "projects"]);
  // Every problem, open or closed, so a fix's or a question's row is named by its problem ("Fix: admin role check").
  const { data: problems } = useSecurity("security.findings.list", {}, ["findings"]);
  const threads = useEngine((s) => s.threads);
  // Never the Demo's Sample project unless the Demo is shown (store.ts useSecurityProjects): its scans, fixes and questions stay out of the list.
  const { list: projects, hidden } = useSecurityProjects();
  const [view, setView] = useState<View>(readView);
  const [shut, setShut] = useState<string[]>(readShut);
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState<string | null>(null);
  const fit = useFit();
  useMinute();
  const now = Date.now();
  const on = (kind: SecurityPage["kind"]) => (page.kind === kind ? "page" : undefined);
  // Liner Security's new thing sits in the sidebar's field, where Code's New session is: Start a scan, lit while its page is open.
  useFieldNew({ label: "Start a scan", on: page.kind === "start", onClick: () => goSecurity({ kind: "start" }) });
  // Archived fixes/asks are hidden by default unless the user toggles Show archived in the list's menu.
  const fixes = showArchived
    ? threads.filter((t) => !t.sideOf && t.archived && !hidden(t.projectId) && t.security?.kind === "fix").sort((a, b) => b.updatedAt - a.updatedAt)
    : (data?.fixes ?? []).map((id) => threads.find((t) => t.id === id)).filter((t): t is Thread => Boolean(t) && !t!.archived && !hidden(t!.projectId));
  // Sessions that ask about a problem, and a scan's fork (tagged as a scan but not one: it has no record of its own), so it
  // stays reachable: newest first, a few, quiet under their own label. Never a side chat.
  const asks = threads
    .filter((t) => !t.sideOf && Boolean(t.archived) === showArchived && !hidden(t.projectId) && (t.security?.kind === "ask" || (t.security?.kind === "scan" && (Boolean(t.forkOf) || !t.security.scan))))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, showArchived ? 20 : 8);
  const problemOf = (t: Thread): SecurityFinding | undefined => (t.security?.finding ? problems?.find((f) => f.id === t.security!.finding) : undefined);
  const opened = (threadId?: string) => Boolean(threadId) && page.kind === "scan" && page.threadId === threadId;
  /**
    A row's second line: its words, and By kind (no folder over the row) its project's name before them when both fit;
    else the words alone, so neither is cut.
  */
  const line = (projectId: string, say: string[]): { sub: string; where?: string } => {
    const name = view === "kind" ? (projects.find((p) => p.id === projectId)?.name ?? "A removed project") : "";
    if (name) {
      const sub = fit.sub(say, name);
      if (fit.fits(sub, name)) return { sub, where: name };
    }
    return { sub: fit.sub(say) };
  };
  // The open session in a focused window is being looked at: never amber, in its row or its folder (seenAsk).
  const focused = useWindowFocused();
  const looking = (threadId?: string) => focused && opened(threadId);

  const pickView = (v: View) => {
    setView(v);
    keep(VIEW_KEY, v);
  };
  const toggle = (id: string) =>
    setShut((list) => {
      const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
      keep(SHUT_KEY, JSON.stringify(next));
      return next;
    });

  /** A row that opens something: its words are one control, Enter and Space as a click. */
  const opener = (go: () => void) => ({
    role: "button",
    tabIndex: 0,
    className: "l-focus",
    onClick: go,
    onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
      if ((e.key !== "Enter" && e.key !== " ") || e.target !== e.currentTarget) return;
      e.preventDefault();
      go();
    },
  });

  /** A session's mark, from how it stands. */
  const standing = (t: Thread): SideState => { const mark = sideStateOf(t); return mark === "new" ? "done" : mark; };
  /** A session's state mark, as Code's rows draw it (session-state.ts markStateOf): fresh until you open what finished while you were elsewhere, its pull request after. */
  const markFor = (t: Thread): MarkState => { const mark = markStateOf(t, { looking: looking(t.id) }); return mark === "new" ? "done" : mark; };
  /** The mark a row shows: a question you've opened and left draws none, its words grey (seenAsk, markStateOf's "seen"); never the done tick, since it still waits. No tint by model (rule 7). */
  const markOn = (state: SideState | MarkState, seen: boolean | undefined, label?: string) => <SideMark state={seen ? "seen" : state} label={seen ? "Waits for your answer" : label} />;
  /** Whether a row's mark shows at its title's end (app.css hides a finished or new one), for what room its name has. */
  const marked = (state: SideState | MarkState, seen?: boolean) => !seen && state !== "done" && state !== "new";
  /**
    A fix's or a question's second line while it works, waits or stopped, as choices longest first; null when it has ended
    well. `busy`: what it is doing, in a word ("Fixing", "Answering"). A question waiting on you is amber until you've seen it.
  */
  const live = (t: Thread, busy: string): { say: string[]; tone?: "warn" | "danger" } | null =>
    t.status === "running"
      ? { say: [busy] }
      : t.status === "waiting" && !reviewHeld(t)
        ? { say: WAITS, tone: seenAsk(t, looking(t.id)) ? undefined : "warn" }
        : t.status === "limited"
          ? { say: [...(t.limit?.until ? [`Hit its plan's limit, back at ${clock(t.limit.until, now)}`] : []), "Hit its plan's limit", "Plan limit"], tone: "warn" }
          : t.status === "error"
            ? { say: ["Ran into a problem", "Failed"], tone: "danger" }
            : null;
  /** A fix or a question's one action: put away for good, with Undo, and a way back in Settings › Archive (Code's list leaves Security's sessions out). */
  const archive = (t: Thread, name: string) =>
    void rpc("thread.update", { id: t.id, archived: true }).then(
      () => toast(`Archived ${name}`, { action: { label: "Undo", onClick: () => void rpc("thread.update", { id: t.id, archived: false }) } }),
      (e: Error) => toast.error(e.message),
    );
  const archiveButton = (t: Thread, name: string) => (
    <button type="button" className="lc-sb-a l-focus" aria-label={`Archive ${name}`} title="Archive" onClick={() => archive(t, name)}>
      <I.box size={16} />
    </button>
  );

  const scanItem = (s: ScanRecord): Item => {
    const t = s.threadId ? threads.find((x) => x.id === s.threadId) : undefined;
    // A scan that ended is an ordinary chat: while you talk with it, its row says what its session does, not how the scan ended.
    const chat = s.state !== "running" && s.state !== "asking" && t && (t.status === "running" || (t.status === "waiting" && !reviewHeld(t))) ? t.status : undefined;
    // Stopped by you is not a failure: it rests as a finished scan does, its second line says "Stopped"; only a scan that failed is red.
    const state: SideState = s.state === "running" || chat === "running" ? "working" : s.state === "asking" || chat === "waiting" ? "needs" : s.state === "failed" ? "error" : "done";
    // A quick checks run has no session: nothing to say it's doing but the word.
    const sub = s.state === "running" ? ["Scanning"] : chat === "running" ? ["Answering"] : s.state === "asking" || chat === "waiting" ? WAITS : [scanEnd(s)];
    const current = opened(s.threadId);
    const seen = (s.state === "asking" || chat === "waiting") && Boolean(t && seenAsk(t, looking(t.id)));
    const shown = state === "done" && t?.unread && !looking(t.id) ? "fresh" : state;
    const when = whenShort(t?.updatedAt ?? s.finishedAt ?? s.startedAt, now);
    const name = scanName(s);
    return {
      key: `scan:${s.id}`,
      projectId: s.projectId,
      rank: state === "needs" ? 0 : state === "working" ? 1 : 2,
      at: s.startedAt,
      state,
      seen,
      name,
      row: (
        <SideRow
          key={`scan:${s.id}`}
          data-row={s.threadId}
          compact
          // One that waits on you and is not seen yet: its title in full ink, as Code's rows.
          loud={state === "needs" && !seen}
          current={current}
          quiet={state === "done"}
          aria-current={current ? "page" : undefined}
          mark={markOn(shown, seen, state === "error" ? "Ran into a problem" : s.state === "stopped" ? "Stopped" : undefined)}
          title={<span title={name}>{fit.title(s.depth === "branch" ? [name, "Branch scan"] : [name], { ago: when, mark: marked(shown, seen) })}</span>}
          ago={when}
          {...line(s.projectId, sub)}
          tone={state === "needs" && !seen ? "warn" : state === "error" ? "danger" : undefined}
          // With no session (quick checks): Problems on its Open tab, narrowed to what this scan found, never whichever tab was last used.
          pick={opener(() => (s.threadId ? goSecurity({ kind: "scan", threadId: s.threadId }) : goSecurity({ kind: "findings", scan: s.id, state: "open" })))}
        />
      ),
    };
  };

  const fixItem = (t: Thread): Item => {
    const f = problemOf(t);
    // Named by its problem when it fixes that one alone. A fix of several (a whole pull request's, "Fix: #131's problems",
    // titled by the engine) keeps its own title, and so does an old fix whose problem is gone, made "Fix: <its words>".
    const covers = problems?.filter((x) => x.fix?.threadId === t.id).length ?? 0;
    const name = f && covers <= 1 ? fixName(f) : /^Fix:/.test(t.title) ? t.title : `Fix: ${shortFrom(t.title.replace(/^Fix\s+/i, ""))}`;
    // Where it stands, as its problem says it (the Overview's To do reads the same): its session at work or waiting on you
    // first, then a problem closed whatever its fix did (Fixed, Not a problem), its pull request, ready to review (amber, as
    // it wants you, and only while its problem is open), still fixing, or stopped. With its problem not found, a session
    // that ended well is taken as ready.
    const merged = t.pr?.state.toUpperCase() === "MERGED" || f?.fix?.state === "merged" || f?.state === "fixed";
    const setAside = f?.state === "dismissed";
    const said = live(t, "Fixing");
    const ready = !said && !merged && !setAside && !t.pr && (f ? f.state === "open" && f.fix?.state === "ready" : t.status === "done");
    const state: SideState = ready ? "needs" : standing(t);
    const sub =
      said ??
      (merged ? { say: ["Fixed"] }
      : setAside ? { say: ["Not a problem"] }
      : t.pr ? { say: [prSaid(t.pr).text.replace(/^PR /, "Pull request ")], tone: prSaid(t.pr).tone }
      : ready ? { say: ["Fix ready, review it", "Fix ready"], tone: "warn" as const }
      : f?.fix?.state === "working" ? { say: ["Fixing"] }
      : { say: ["Stopped"] });
    const current = opened(t.id);
    const seen = t.status === "waiting" && seenAsk(t, looking(t.id));
    const mark: MarkState | SideState = ready ? "needs" : markFor(t);
    const when = whenShort(t.updatedAt, now);
    return {
      key: `fix:${t.id}`,
      projectId: t.projectId,
      rank: state === "needs" ? 0 : state === "working" ? 1 : 2,
      at: t.createdAt,
      state,
      seen,
      name,
      row: (
        <SideRow
          key={`fix:${t.id}`}
          data-row={t.id}
          compact
          // One that waits on you and is not seen yet: its title in full ink, as Code's rows.
          loud={state === "needs" && !seen}
          current={current}
          quiet={state === "done"}
          aria-current={current ? "page" : undefined}
          mark={markOn(mark, seen, ready ? "Fix ready to review" : markLabelOf(t, markFor(t)))}
          title={<span title={name}>{fit.title(shorter(name, "Fix"), { ago: when, mark: marked(mark, seen) })}</span>}
          ago={when}
          {...line(t.projectId, sub.say)}
          tone={sub.tone}
          acts={archiveButton(t, name)}
          pick={opener(() => goSecurity({ kind: "scan", threadId: t.id }))}
        />
      ),
    };
  };

  const askItem = (t: Thread): Item => {
    const f = problemOf(t);
    const name = t.security?.kind !== "ask" ? t.title : f ? askName(f) : /^Ask:/.test(t.title) ? t.title : `Ask: ${shortFrom(t.title)}`;
    const state = standing(t);
    const said = live(t, "Answering") ?? { say: ["Answered"] };
    const current = opened(t.id);
    const seen = state === "needs" && seenAsk(t, looking(t.id));
    const mark = markFor(t);
    const when = whenShort(t.updatedAt, now);
    return {
      key: `ask:${t.id}`,
      projectId: t.projectId,
      rank: state === "needs" ? 0 : state === "working" ? 1 : 2,
      at: t.createdAt,
      state,
      seen,
      name,
      row: (
        <SideRow
          key={`ask:${t.id}`}
          data-row={t.id}
          compact
          // One that waits on you and is not seen yet: its title in full ink, as Code's rows.
          loud={state === "needs" && !seen}
          current={current}
          quiet={state === "done"}
          aria-current={current ? "page" : undefined}
          mark={markOn(mark, seen)}
          title={<span title={name}>{fit.title(t.security?.kind === "ask" ? shorter(name, "Ask") : [name], { ago: when, mark: marked(mark, seen) })}</span>}
          ago={when}
          {...line(t.projectId, said.say)}
          tone={said.tone}
          acts={archiveButton(t, name)}
          pick={opener(() => goSecurity({ kind: "scan", threadId: t.id }))}
        />
      ),
    };
  };

  const sq = search?.trim().toLowerCase() ?? "";
  const matchQ = (x: Item) => {
    if (!sq) return true;
    const pname = projects.find((p) => p.id === x.projectId)?.name ?? "";
    return `${x.name}\n${pname}`.toLowerCase().includes(sq);
  };
  const scanItems = showArchived ? [] : (data?.scans ?? []).filter((s) => !hidden(s.projectId)).map(scanItem).filter(matchQ);
  const fixItems = fixes.map(fixItem).filter(matchQ);
  const askItems = asks.map(askItem).filter(matchQ);
  const all = [...scanItems, ...fixItems, ...askItems];

  // By folder: the projects in the engine's order, each holding its own; one whose project has gone is kept under its own name.
  const folders = [...projects.map((p) => ({ id: p.id, name: p.name })), ...[...new Set(all.map((x) => x.projectId))].filter((id) => !projects.some((p) => p.id === id)).map((id) => ({ id, name: "A removed project" }))]
    .map((p) => ({ ...p, items: all.filter((x) => x.projectId === p.id).sort((a, b) => a.rank - b.rank || b.at - a.at) }))
    .filter((p) => p.items.length > 0);
  // Nothing at all yet (board D's sidebar), or nothing the filter finds.
  const empty = sq ? "Nothing matches" : showArchived ? "Nothing archived" : "Nothing yet. Your scans and the fixes you start show up here.";

  return (
    <div className="ls-side">
      {/* Start a scan is the compose button at the end of the sidebar's field (useFieldNew, above), lit while its page is open. */}
      <div className="lc-sb-top">
        <button type="button" className="lc-sb-nav l-focus" aria-current={on("overview")} onClick={() => goSecurity({ kind: "overview" })}>
          <N.shield size={14} />
          <span>Overview</span>
        </button>
        {/* The engine leaves the Sample project out of the count itself (Security.projects) unless the Demo is shown. */}
        <ProblemsNav current={on("findings")} open={data?.open ?? 0} />
        <button type="button" className="lc-sb-nav l-focus" aria-current={on("projects")} aria-label={`Projects, ${projects.length}`} onClick={() => goSecurity({ kind: "projects" })}>
          <N.folder size={14} />
          <span>Projects</span>
          {/* How many, as board A's place rows say it. */}
          {projects.length > 0 && <span className="ls-num">{projects.length}</span>}
        </button>
      </div>

      <SideHead title="Scans and fixes" note={showArchived ? "Archived" : view === "kind" ? "By kind" : undefined} menuLabel="What the list shows" filtering={search !== null} onFilter={() => setSearch((s) => (s === null ? "" : null))}>
        {(close) => (
          <>
            <Row title="By folder" icon={<I.folder size={16} />} keepIcon on={view === "folder"} onPick={() => (close(), pickView("folder"))} />
            <Row title="By kind" icon={<I.list size={16} />} keepIcon on={view === "kind"} onPick={() => (close(), pickView("kind"))} />
            <Row title="Show archived" icon={<I.box size={16} />} keepIcon on={showArchived} onPick={() => (close(), setShowArchived((a) => !a))} />
          </>
        )}
      </SideHead>
      {/* The app's one find field (PaneField), as the panel's and the Problems page's. */}
      {search !== null && (
        <PaneField className="lc-sb-filter" icon={<N.search size={14} />}>
          <input value={search} placeholder="Filter by name or project" aria-label="Filter the scans and fixes by name or project" autoFocus onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), setSearch(null))} onBlur={(e) => !e.target.value.trim() && setSearch(null)} />
        </PaneField>
      )}

      <div className="ls-side-list lc-sl-list" ref={fit.ref}>
        {/* Not answered yet, or not at all: said in the list's place, never a blank list. */}
        {!data && error && (
          <p className="ls-side-none" role="alert">
            Couldn't read Security: {error}
          </p>
        )}
        {!data && !error && loading && (
          <p className="ls-side-none">
            <span className="l-shimmer">Reading Security</span>
          </p>
        )}
        {data && !all.length && <p className="ls-side-none">{empty}</p>}
        {view === "folder" &&
          folders.map((p) => {
            const working = p.items.find((x) => x.state === "working");
            return (
              <SideFolder key={p.id} compact name={p.name} count={p.items.length} open={!shut.includes(p.id)} onToggle={() => toggle(p.id)} needs={p.items.some((x) => x.state === "needs" && !x.seen)} working={Boolean(working)}>
                {p.items.map((x) => x.row)}
              </SideFolder>
            );
          })}
        {view === "kind" && all.length > 0 && (
          <>
            {scanItems.length > 0 && (
              <section aria-label="Scans">
                <SideLabel name="Scans" count={scanItems.length} />
                {scanItems.map((x) => x.row)}
              </section>
            )}
            {fixItems.length > 0 && (
              <section aria-label="Fixes">
                <SideLabel name="Fixes" count={fixItems.length} />
                {fixItems.map((x) => x.row)}
              </section>
            )}
            {askItems.length > 0 && (
              <section aria-label="Questions">
                <SideLabel name="Questions" count={askItems.length} />
                {askItems.map((x) => x.row)}
              </section>
            )}
          </>
        )}
      </div>

      <section className="ls-side-bring" aria-label="Import">
        {/* Its two rows are the way in: a + offering the same two again would be a second control for one purpose. */}
        <SideLabel name="Import" />
        <SideRow
          wrap
          quiet
          mark={<I.branch size={14} />}
          title="GitHub alerts"
          sub={!data ? undefined : data.github.reach.installed ? (data.github.reach.signedIn ? (data.github.open ? `${data.github.open} open from GitHub` : "Read through GitHub's gh tool") : "Sign in to GitHub's gh tool first") : "Needs GitHub's gh tool"}
          pick={opener(() => goSecurity({ kind: "findings", source: "github" }))}
        />
        <SideRow wrap quiet mark={<I.file size={14} />} title="A report file" sub={data?.sarif.open ? `${data.sarif.open} open from report files` : "From another scanner (.sarif)"} pick={opener(() => goSecurity({ kind: "findings", source: "sarif" }))} />
      </section>
    </div>
  );
}

/** Problems in the sidebar's top, with how many are open. */
function ProblemsNav({ current, open }: { current?: "page"; open: number }) {
  return (
    <button type="button" className="lc-sb-nav l-focus" aria-current={current} aria-label={`Problems, ${open} open`} onClick={() => goSecurity({ kind: "findings" })}>
      <N.findings size={14} />
      <span>Problems</span>
      {open > 0 && <span className="ls-num">{open}</span>}
    </button>
  );
}
