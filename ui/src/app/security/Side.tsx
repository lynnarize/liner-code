/*
  Liner Security's list beside the rail (Sidebar.tsx), drawn with Code's own parts since 2026-12-04 (the owner: "make
  the whole left tab design consistent ... in case of security default are per session not folder"). Under the New check card
  its pages: Overview, Problems (how many are open) and Projects. Then the list. Since 2026-12-23 it is the open problems
  themselves (side-rules.ts), as Code's list is its sessions: a row names the problem over where it is, with how bad it is at its
  end, and opens it. Over them stand only the scans and fixes that work, wait for you or are on the page, so nothing that wants
  you is out of sight; all of them are one press away, at the list's foot and in its heading's menu.
  "Open problems ⌄" or "Scans and fixes ⌄" is over the list, in the shape of Code's "Sessions ⌄" and Design's "Designs ⌄": what the
  list shows (those two, or Archived under its back row) and the filter; ··· holds Group by, which for problems says One list,
  Project and How bad. For scans and fixes: Session (the default, one flat list, those
  needing you first, then those working, then the newest, each naming its project at its second line's end),
  Folder (each project a folder on a line, as Code's), or Kind (Scans, Fixes and Questions, each a flat list under its name).
  Each scan, fix and question is a row as Code's sessions are (SideCards.tsx LineRow): its title, then its state in plain
  words, with its sign at the row's end; no time and no count on a row, as Code's have none. A row is named by what it is, never by
  its project again: "Full scan", "Branch scan · fix/tide-midnight", "Quick checks", "Scan of #128" (contracts scanName),
  "Fix: admin role check", "Ask: admin role check" (fixName, askName, from its problem when the row can find it). Under the
  name, its state: "2 new problems", "Nothing new", "Scanning", "Waiting for your answer", "Fix ready, review it" in amber.
  A row that waits on you is amber until you open it, then grey, as in Code's list (seenAsk). A fix or a question has one
  action, Archive, as its one button. Import (GitHub alerts through gh, a report file) is two quiet rows at the foot. None of these sessions shows in Code's list (Sidebar.tsx).
  Security's rule holds here: no line ends in "…". Each row's words are measured against the list's width as it is drawn
  (useFit), and a row that would not fit takes its shorter words ("Branch scan", "Needs your answer"), never a cut.
  Everything comes from the engine (security.side, the open and closed problems, and the threads and projects it already
  holds) and is asked again whenever Security changes.
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import type { ScanRecord, SecurityFinding, Thread } from "@contracts";
import { askName, fixName, scanName, SEVERITIES, SEVERITY_LABEL, shortFrom } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I, N } from "../icons";
import { clock, plural } from "../model";
import { projectTint } from "../project-tint";
import { FolderLabel, LineRow } from "../SideCards";
import { listArrows, SideSign, useWindowFocused } from "../SideList";
import { limitWords, MARK_OF, markLabelOf, markStateOf, noPlan, prSaid, reviewHeld, seenAsk, sideStateOf, type MarkState, type SideState } from "../session-state";
import { useGlide } from "../glide";
import { Late } from "../Late";
import { PaneField } from "../Pane";
import { PanelHead, Pop, Row, Sep } from "../ui";
import { isAskTitle, isFixTitle } from "../security-title.ts";
import { byPress, fixAt, isSideList, problemSay, problemTitles, type SideList } from "./side-rules.ts";
import { goSecurity, useSecurity, useSecurityPage, useSecurityProjects, type SecurityPage } from "./store";
import "./security.css";
import "./side.css";

/**
  How a scan that ended went, in a few words: "2 new problems", "Nothing new", "Stopped", "Ran into a problem". It counts
  what was new (counts.fresh), as the scan's own screen does; what was already open isn't news. A scan that found nothing
  new says "Nothing new" whatever is still open ("All clear" is only for a project with nothing open, which a scan's row
  can't promise).
*/
const scanEnd = (s: ScanRecord) => (s.state === "stopped" ? "Stopped" : s.state === "failed" ? "Ran into a problem" : s.counts.fresh ? plural(s.counts.fresh, "new problem") : "Nothing new");
/** The same where the longer words don't fit: how many were new, none of them too. */
const scanEndShort = (s: ScanRecord) => (s.state === "stopped" ? "Stopped" : s.state === "failed" ? "Failed" : `${s.counts.fresh} new`);
/** A question waiting on you, as a row says it, longest first: the row takes the first that fits. */
const WAITS = ["Waiting for your answer", "Needs your answer", "Needs you"];

/**
  Words that fit a row, measured as the list draws them: the list's width (watched, so dragging the sidebar wider or
  narrower picks again) and a canvas with the list's own font, at the row's sizes (app.css .lc-sb-ln-t 14 at 500, the
  second line 12). A row's words start 8 in and stop 38 short of its edge, where its sign stands; `sub` leaves room for the
  project's name at the line's end where no folder over the row says it (104 at the most, and 8 apart). Each takes the longest of its
  choices that fits, else the last, shortest one.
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
    // The row's own insets (app.css .lc-sb-ln-p: 8 before its words, 38 after) and a pixel to spare.
    const room = w - 47;
    const pick = (say: string[], space: number, size: number, weight: number) => say.find((t) => width(t, size, weight) <= space) ?? say[say.length - 1];
    return {
      // `end`: a word at the row's end (how bad a problem is) takes that much more than a sign.
      title: (say: string[], end = 0) => pick(say, room - end, 14, 500),
      sub: (say: string[], where?: string, end = 0) => pick(say, room - end - (where ? Math.min(104, width(where, 12, 400)) + 8 : 0), 12, 400),
    };
  }, [w, family, ctx]);
  return { ref, ...measure };
}
/** The shorter names a fix or a question row falls back to: its first two words, then the kind alone. */
const shorter = (name: string, kind: string) => {
  const words = name.slice(kind.length + 2).split(" ");
  return [name, ...(words.length > 2 ? [`${kind}: ${words.slice(0, 2).join(" ")}`] : []), kind === "Ask" ? "Question" : kind];
};

/** How the list is grouped: one flat list of sessions (the default), each project a folder, or each kind under its name. */
type Group = "session" | "folder" | "kind";
const GROUP_KEY = "ls:sb-group";
const SHUT_KEY = "ls:sb-shut";
const GROUP_NOTE: Record<Group, string | undefined> = { session: undefined, folder: "Folder", kind: "Kind" };
/** The same three for problems, in words that fit them. */
const PROBLEMS_BY: Record<Group, string> = { session: "One list", folder: "Project", kind: "How bad" };
const LIST_KEY = "ls:sb-list";
/** How much more room the longest word of how bad ("Critical") takes at a row's end than a sign (side.css [data-level]). */
const LEVEL_ROOM = 22;

function readList(): SideList {
  try {
    const v = localStorage.getItem(LIST_KEY);
    return isSideList(v) ? v : "problems";
  } catch {
    return "problems";
  }
}

function readGroup(): Group {
  try {
    const v = localStorage.getItem(GROUP_KEY);
    return v === "folder" || v === "kind" ? v : "session";
  } catch {
    return "session";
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

/** A row's shape: on its folder's line, or in a flat list with its project's tile at its second line's end. */
type Shape = "line" | "loose";
/**
  One row of the list, with what the list sorts, folds and filters it by: its project, how pressing it is (needs you, works,
  rests), when it began, its mark, and whether it waits on you unseen. `seen`: it waits on you and you've opened it since, or
  are looking at it now, so it's no longer news (seenAsk). `name`: its title, for the filter. `draw` makes its row in a shape.
*/
type Item = { key: string; projectId: string; rank: 0 | 1 | 2; at: number; mark: MarkState; seen?: boolean; /** Its page is the one on screen. */ current?: boolean; /** A problem's: how bad. */ severity?: SecurityFinding["severity"]; name: string; draw: (shape: Shape) => ReactElement };

/** `away`: a page of the app's own shows instead of Security's (the Library, row 2 here): no row of this list is lit then. */
export function SecuritySide({ away = false }: { away?: boolean } = {}) {
  const page = useSecurityPage();
  // Asked again for what it shows: its scans, the open problems (GitHub's and reports' among them) and projects (gh's reach).
  const { data, error, loading } = useSecurity("security.side", {}, ["findings", "scans", "projects"]);
  // Every problem, open or closed, so a fix's or a question's row is named by its problem ("Fix: admin role check").
  const { data: problems } = useSecurity("security.findings.list", {}, ["findings"]);
  const threads = useEngine((s) => s.threads);
  // Never the Demo's Sample project unless the Demo is shown (store.ts useSecurityProjects): its scans, fixes and questions stay out of the list.
  const { list: projects, hidden } = useSecurityProjects();
  const [group, setGroup] = useState<Group>(readGroup);
  const [shut, setShut] = useState<string[]>(readShut);
  const [listed, setListed] = useState<SideList>(readList);
  const [showArchived, setShowArchived] = useState(false);
  const pickList = (l: SideList) => (setListed(l), keep(LIST_KEY, l));
  const [search, setSearch] = useState<string | null>(null);
  const fit = useFit();
  const now = Date.now();
  const on = (kind: SecurityPage["kind"]) => (!away && page.kind === kind ? "page" : undefined);
  // Archived fixes/asks are hidden by default; Archived in the list's menu shows them under its back row.
  const fixes = showArchived
    ? threads.filter((t) => !t.sideOf && t.archived && !hidden(t.projectId) && t.security?.kind === "fix").sort((a, b) => b.updatedAt - a.updatedAt)
    : (data?.fixes ?? []).map((id) => threads.find((t) => t.id === id)).filter((t): t is Thread => Boolean(t) && !t!.archived && !hidden(t!.projectId));
  // Sessions that ask about a problem, and a scan's fork (tagged as a scan but not one: it has no record of its own), so it
  // stays reachable: newest first, a few. Never a side chat.
  const asks = threads
    .filter((t) => !t.sideOf && Boolean(t.archived) === showArchived && !hidden(t.projectId) && (t.security?.kind === "ask" || (t.security?.kind === "scan" && (Boolean(t.forkOf) || !t.security.scan))))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, showArchived ? 20 : 8);
  // How many are archived, for the menu's Archived row.
  const archivedCount = threads.filter((t) => !t.sideOf && t.archived && !hidden(t.projectId) && (t.security?.kind === "fix" || t.security?.kind === "ask")).length;
  const problemOf = (t: Thread): SecurityFinding | undefined => (t.security?.finding ? problems?.find((f) => f.id === t.security!.finding) : undefined);
  const opened = (threadId?: string) => !away && Boolean(threadId) && page.kind === "scan" && page.threadId === threadId;
  // The scan whose problems Problems shows alone, when its row is in the list: that row is lit, not the Problems place.
  const shownScan = !away && page.kind === "findings" && page.scan && !showArchived && (data?.scans ?? []).some((s) => s.id === page.scan && !hidden(s.projectId)) ? page.scan : undefined;
  // The open session in a focused window is being looked at: never amber, in its row or its folder (seenAsk).
  const focused = useWindowFocused();
  const looking = (threadId?: string) => focused && opened(threadId);

  const pickGroup = (g: Group) => {
    setGroup(g);
    keep(GROUP_KEY, g);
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
    className: "lc-sb-pick l-focus",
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
  /**
    A row as Code draws a session (Sidebar.tsx SessionRow): live while it waits on you or works, else a step back, and its sign
    at the end either way. A question you've opened and
    left is still waiting but no longer news: its words grey and no mark (seenAsk, markStateOf's "seen"); never the done tick.
  */
  const lineRow = (o: { key: string; row?: string; shape: Shape; projectId: string; state: SideState | MarkState; seen?: boolean; label?: string; /** In its sign's place: how bad a problem is. */ level?: SecurityFinding["severity"]; title: string[]; name: string; say: string[]; tone?: string; current: boolean; acts?: ReactElement; go: () => void }) => {
    const mark: MarkState = o.seen ? "seen" : o.state in MARK_OF ? MARK_OF[o.state as SideState] : (o.state as MarkState);
    const live = mark === "needs" || mark === "working" || mark === "seen";
    const where = o.shape === "loose";
    const project = projects.find((p) => p.id === o.projectId)?.name ?? "A removed project";
    return (
      <LineRow
        key={o.key}
        className="lc-sb-row"
        data-level={o.level}
        data-row={o.row}
        data-ln={o.key}
        aria-current={o.current ? "page" : undefined}
        live={live}
        sign={
          o.level ? (
            <span className="ls-side-lv" data-sev={o.level}>
              {SEVERITY_LABEL[o.level]}
            </span>
          ) : (
            <SideSign state={mark} label={o.seen ? "Waits for your answer" : o.label} />
          )
        }
        current={o.current}
        title={<span title={o.name}>{fit.title(o.title, o.level && LEVEL_ROOM)}</span>}
        words={fit.sub(o.say, where ? project : undefined, o.level && LEVEL_ROOM)}
        tone={o.tone}
        where={
          where ? (
            <span className="lc-sb-ln-pn" title={project}>
              {project}
            </span>
          ) : undefined
        }
        acts={o.acts}
        pick={opener(o.go)}
      />
    );
  };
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
          ? { say: [...(t.limit?.until ? [`${limitWords(t)}, back at ${clock(t.limit.until, now)}`] : []), limitWords(t), noPlan(t) ? "At its limit" : "Plan limit"], tone: "warn" }
          : t.status === "error"
            ? { say: ["Ran into a problem", "Failed"], tone: "danger" }
            : null;
  /** A fix or a question's one action: put away for good, with Undo, and a way back under Archived (Code's list leaves Security's sessions out). */
  const archive = (t: Thread, name: string) =>
    void rpc("thread.update", { id: t.id, archived: true }).then(
      () => toast(`Archived ${name}`, { action: { label: "Undo", onClick: () => void rpc("thread.update", { id: t.id, archived: false }) } }),
      (e: Error) => toast.error(e.message),
    );
  const unarchive = (t: Thread, name: string) =>
    void rpc("thread.update", { id: t.id, archived: false }).then(
      () => toast(`Brought ${name} back`, { action: { label: "Undo", onClick: () => void rpc("thread.update", { id: t.id, archived: true }) } }),
      (e: Error) => toast.error(e.message),
    );
  // Under Archived the one action is the way back, as an archived row's in Code's list: archiving it again would do nothing.
  const archiveButton = (t: Thread, name: string) =>
    t.archived ? (
      <button type="button" className="lc-sb-a l-focus" aria-label={`Bring ${name} back`} title="Bring it back from Archive" onClick={() => unarchive(t, name)}>
        <I.undo size={16} />
      </button>
    ) : (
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
    const sub = s.state === "running" ? ["Scanning"] : chat === "running" ? ["Answering"] : s.state === "asking" || chat === "waiting" ? WAITS : [scanEnd(s), scanEndShort(s)];
    // Lit while its session is open, or while Problems shows only what it found (its row's own page when it has no session).
    const current = opened(s.threadId) || shownScan === s.id;
    const seen = (s.state === "asking" || chat === "waiting") && Boolean(t && seenAsk(t, looking(t.id)));
    const shown = state === "done" && t?.unread && !looking(t.id) ? "fresh" : state;
    const name = scanName(s);
    return {
      key: `scan:${s.id}`,
      projectId: s.projectId,
      rank: state === "needs" ? 0 : state === "working" ? 1 : 2,
      at: s.startedAt,
      current,
      mark: seen ? "seen" : shown === "fresh" ? "fresh" : MARK_OF[state],
      seen,
      name,
      draw: (shape) =>
        lineRow({
          key: `scan:${s.id}`,
          row: s.threadId,
          shape,
          projectId: s.projectId,
          state: shown,
          seen,
          label: state === "error" ? "Ran into a problem" : s.state === "stopped" ? "Stopped" : undefined,
          title: s.depth === "branch" ? [name, "Branch scan"] : [name],
          name,
          say: sub,
          tone: state === "needs" && !seen ? "warn" : state === "error" ? "danger" : undefined,
          current,
          // With no session (quick checks): Problems on its Open tab, narrowed to what this scan found, never whichever tab was last used.
          go: () => (s.threadId ? goSecurity({ kind: "scan", threadId: s.threadId }) : goSecurity({ kind: "findings", scan: s.id, state: "open" })),
        }),
    };
  };

  const fixItem = (t: Thread): Item => {
    const f = problemOf(t);
    // Named by its problem when it fixes that one alone. A fix of several (a whole pull request's, "Fix: #131's problems",
    // titled by the engine) keeps its own title, and so does an old fix whose problem is gone, made "Fix: <its words>".
    const covers = problems?.filter((x) => x.fix?.threadId === t.id).length ?? 0;
    const name = f && covers <= 1 ? fixName(f) : isFixTitle(t.title) ? t.title : `Fix: ${shortFrom(t.title.replace(/^Fix\s+/i, ""))}`;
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
      : ready ? { say: ["Fix ready, review it", "Fix ready", "Ready"], tone: "warn" as const }
      : f?.fix?.state === "working" ? { say: ["Fixing"] }
      : { say: ["Stopped"] });
    const seen = t.status === "waiting" && seenAsk(t, looking(t.id));
    const mark: MarkState = ready ? "needs" : markFor(t);
    return {
      key: `fix:${t.id}`,
      projectId: t.projectId,
      rank: state === "needs" ? 0 : state === "working" ? 1 : 2,
      at: t.createdAt,
      current: opened(t.id),
      mark: seen ? "seen" : mark,
      seen,
      name,
      draw: (shape) =>
        lineRow({
          key: `fix:${t.id}`,
          row: t.id,
          shape,
          projectId: t.projectId,
          state: mark,
          seen,
          label: ready ? "Fix ready to review" : markLabelOf(t, markFor(t)),
          title: shorter(name, "Fix"),
          name,
          say: sub.say,
          tone: sub.tone,
          current: opened(t.id),
          acts: archiveButton(t, name),
          go: () => goSecurity({ kind: "scan", threadId: t.id }),
        }),
    };
  };

  const askItem = (t: Thread): Item => {
    const f = problemOf(t);
    const name = t.security?.kind !== "ask" ? t.title : f ? askName(f) : isAskTitle(t.title) ? t.title : `Ask: ${shortFrom(t.title)}`;
    const state = standing(t);
    const said = live(t, "Answering") ?? { say: ["Answered"] };
    const seen = state === "needs" && seenAsk(t, looking(t.id));
    const mark = markFor(t);
    return {
      key: `ask:${t.id}`,
      projectId: t.projectId,
      rank: state === "needs" ? 0 : state === "working" ? 1 : 2,
      at: t.createdAt,
      current: opened(t.id),
      mark: seen ? "seen" : mark,
      seen,
      name,
      draw: (shape) =>
        lineRow({
          key: `ask:${t.id}`,
          row: t.id,
          shape,
          projectId: t.projectId,
          state: mark,
          seen,
          title: t.security?.kind === "ask" ? shorter(name, "Ask") : [name],
          name,
          say: said.say,
          tone: said.tone,
          current: opened(t.id),
          acts: archiveButton(t, name),
          go: () => goSecurity({ kind: "scan", threadId: t.id }),
        }),
    };
  };

  /** An open problem: a press opens it in Problems, beside the list there. The session of its fix, on the page, is its row's too. */
  const problemItem = (f: SecurityFinding): Item => {
    const at = fixAt(f);
    const current = !away && ((page.kind === "findings" && page.finding === f.id) || opened(f.fix?.threadId));
    return {
      key: `problem:${f.id}`,
      projectId: f.projectId,
      rank: at === "ready" ? 0 : at === "working" ? 1 : 2,
      at: f.foundAt,
      mark: at === "ready" ? "needs" : at === "working" ? "working" : "done",
      current,
      severity: f.severity,
      name: `${f.title} ${f.file ?? ""}`,
      draw: (shape) =>
        lineRow({
          key: `problem:${f.id}`,
          shape,
          projectId: f.projectId,
          state: at === "ready" ? "needs" : at === "working" ? "working" : "done",
          label: at === "ready" ? "Fix ready to review" : at === "working" ? "Being fixed" : undefined,
          level: at ? undefined : f.severity,
          title: problemTitles(f),
          name: f.title,
          say: problemSay(f),
          tone: at === "ready" ? "warn" : undefined,
          current,
          go: () => goSecurity({ kind: "findings", finding: f.id }),
        }),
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
  const checks = [...scanItems, ...fixItems, ...askItems];
  const inProblems = listed === "problems" && !showArchived;
  const open = (problems ?? []).filter((f) => f.state === "open" && !hidden(f.projectId));
  // A fix whose problem has a row is that row's to say, unless it covers several (a pull request's).
  const said = new Set(open.map((f) => f.fix?.threadId).filter(Boolean));
  const news = inProblems ? checks.filter((x) => (x.rank < 2 || x.current) && !(x.key.startsWith("fix:") && said.has(x.key.slice(4)))) : [];
  const problemItems = inProblems ? open.map(problemItem).filter(matchQ) : [];
  const all = inProblems ? [...news, ...problemItems] : checks;

  // By folder: the projects in the engine's order, each holding its own; one whose project has gone is kept under its own name.
  const folders = [...projects.map((p) => ({ id: p.id, name: p.name })), ...[...new Set(all.map((x) => x.projectId))].filter((id) => !projects.some((p) => p.id === id)).map((id) => ({ id, name: "A removed project" }))]
    .map((p) => ({ ...p, items: all.filter((x) => x.projectId === p.id).sort(byPress) }))
    .filter((p) => p.items.length > 0);
  // Nothing at all yet (board D's sidebar), or nothing the filter finds.
  const empty = sq ? "Nothing matches" : inProblems && checks.length ? "No open problems." : showArchived ? "Nothing archived" : "Nothing yet. Your scans and the fixes you start show up here.";
  /** Folded, the one mark for what waits inside, as Code's folders show it: a question for you first, then work, then a problem. */
  const foldedOf = (items: Item[]): MarkState | undefined => (["needs", "working", "problem"] as const).find((m) => items.some((x) => x.mark === m));

  // The list dissolves where it runs on past an edge, as Code's does (app.css .lc-sb-scroll).
  const scroll = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ up: false, down: false });
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const look = () => {
      const up = el.scrollTop > 1;
      const down = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      setEdges((was) => (was.up === up && was.down === down ? was : { up, down }));
    };
    look();
    el.addEventListener("scroll", look, { passive: true });
    const ro = new ResizeObserver(look);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => (el.removeEventListener("scroll", look), ro.disconnect());
  }, []);

  // It moves as Code's list does (Sidebar.tsx): what changes place glides there, a new row fades in, and a folder's rows once what stood there has moved on.
  const folding = useRef(false);
  const layout = [...all].sort(byPress).map((x) => x.key).join("\n");
  useGlide(
    () => fit.ref.current,
    () => ({
      pick: ".lc-sb-row, .lc-sb-fd-h, .lc-sb-lab, .ls-side-checks",
      key: (el) => el.dataset.ln ?? (el.classList.contains("lc-sb-fd-h") ? `fd:${el.parentElement?.dataset.fd}` : el.classList.contains("ls-side-checks") ? "checks" : `kind:${el.textContent}`),
      view: [group, listed, showArchived, sq].join("|"),
      scroller: scroll.current,
      still: Boolean(fit.ref.current?.closest(".lc-app[data-sizing]")),
      came: folding.current ? { most: Infinity, wait: 120 } : {},
      went: folding.current ? { most: Infinity, alone: true } : {},
    }),
    [layout, shut, group, listed, showArchived, sq],
  );
  useLayoutEffect(() => void (folding.current = false), [shut]);

  const flatList = (items: Item[], label: string) => (
    <section className="lc-sb-rows" data-flat aria-label={label}>
      {[...items].sort(byPress).map((x) => x.draw("loose"))}
    </section>
  );
  const kinds = (inProblems
    ? [{ name: "Scans and fixes", items: news }, ...SEVERITIES.map((s) => ({ name: SEVERITY_LABEL[s] as string, items: problemItems.filter((x) => x.severity === s) }))]
    : [
    { name: "Scans", items: scanItems },
    { name: "Fixes", items: fixItems },
    { name: "Questions", items: askItems },
  ]).filter((k) => k.items.length > 0);
  const gh = data?.github.reach;
  const ghNote = !data ? undefined : gh?.installed ? (gh.signedIn ? (data.github.open ? `${data.github.open} open from GitHub` : "Read through GitHub's gh tool") : "Sign in to GitHub's gh tool first") : "Needs GitHub's gh tool";

  return (
    <div className="ls-side">
      {/* Security's pages, under the New check card, lit for the page you're on. */}
      <div className="lc-sb-places">
        <button type="button" className="lc-sb-place l-focus" aria-current={on("overview")} onClick={() => goSecurity({ kind: "overview" })}>
          <N.shield size={14} />
          <span>Overview</span>
        </button>
        {/* The engine leaves the Sample project out of the count itself (Security.projects) unless the Demo is shown. */}
        <ProblemsNav current={shownScan || problemItems.some((x) => x.current) ? undefined : on("findings")} open={data?.open ?? 0} />
        <button type="button" className="lc-sb-place l-focus" aria-current={on("projects")} aria-label={`Projects, ${projects.length}`} onClick={() => goSecurity({ kind: "projects" })}>
          <N.folder size={14} />
          <span>Projects</span>
          {/* How many, as Code's places say theirs. */}
          {projects.length > 0 && <span className="lc-sb-pcount">{projects.length}</span>}
        </button>
      </div>

      {/* The list header, the shape of Code's "Sessions" and Design's "Designs": what it shows and the filter, ··· at its end; under Archived its back row. */}
      <div className="lc-sb-lrow">
        {showArchived ? (
          <div className="lc-sb-lab lc-sb-back">
            <button type="button" className="lc-ib lc-sb-backb l-focus" aria-label="Back to scans and fixes" title="Back to scans and fixes" onClick={() => setShowArchived(false)}>
              <I.chevL size={16} />
            </button>
            <span>Archived</span>
            <em>{archivedCount}</em>
          </div>
        ) : (
          <>
            <Pop
              label={`${inProblems ? "Open problems" : "Scans and fixes"}: what the list shows, and the filter`}
              menu
              align="start"
              width={220}
              triggerClass="lc-sb-vw"
              triggerAttrs={{ title: "What the list shows" }}
              trigger={
                <>
                  {inProblems ? <span>Open problems</span> : <span>Scans and fixes</span>}
                  {!inProblems && GROUP_NOTE[group] && <span className="lc-sb-vw-note">· {GROUP_NOTE[group]}</span>}
                  <I.chevD size={12} />
                </>
              }
            >
              {(close) => (
                <div className="lc-sb-menu lc-sl-menu">
                  {/* The words and icons of Code's list menu (Sidebar.tsx): "Active …", "Archived", "Filter …", an icon on every row. */}
                  <Row title="Open problems" icon={<N.findings size={16} />} keepIcon on={inProblems} end={open.length || undefined} onPick={() => (close(), pickList("problems"))} />
                  <Row title="Active scans and fixes" icon={<I.list size={16} />} keepIcon on={!inProblems} onPick={() => (close(), pickList("checks"))} />
                  <Row title="Archived" icon={<I.box size={16} />} keepIcon end={archivedCount || undefined} onPick={() => (close(), setListed("checks"), setShowArchived(true))} />
                  <Sep />
                  {/* The app's one find field (PaneField), as Design's Filter designs opens it. */}
                  {inProblems ? (
                    <Row title="Filter problems" icon={<N.search size={16} />} keepIcon on={search !== null} onPick={() => (close(), setSearch((s) => (s === null ? "" : null)))} />
                  ) : (
                    <Row title="Filter scans and fixes" icon={<N.search size={16} />} keepIcon on={search !== null} onPick={() => (close(), setSearch((s) => (s === null ? "" : null)))} />
                  )}
                </div>
              )}
            </Pop>
            <span className="lc-grow" />
            <Pop label="Group the list" menu align="end" width={228} triggerClass="lc-ib lc-sb-lopt" triggerAttrs={{ title: "Group the list" }} trigger={<N.more size={16} />}>
              {(close) => inProblems ? (
                <div className="lc-sb-menu lc-sl-menu">
                  <PanelHead>Group by</PanelHead>
                  {(["session", "folder", "kind"] as const).map((g) => (
                    <Row key={g} title={PROBLEMS_BY[g]} keepIcon on={group === g} onPick={() => (close(), pickGroup(g))} />
                  ))}
                </div>
              ) : (
                <div className="lc-sb-menu lc-sl-menu">
                  <PanelHead>Group by</PanelHead>
                  <Row title="Session" keepIcon on={group === "session"} onPick={() => (close(), pickGroup("session"))} />
                  <Row title="Folder" keepIcon on={group === "folder"} onPick={() => (close(), pickGroup("folder"))} />
                  <Row title="Kind" keepIcon on={group === "kind"} onPick={() => (close(), pickGroup("kind"))} />
                </div>
              )}
            </Pop>
          </>
        )}
      </div>
      {search !== null && (
        <PaneField className="lc-sb-filter" icon={<N.search size={14} />}>
          <input value={search} placeholder="Filter by name or project" aria-label={inProblems ? "Filter the problems by name, file or project" : "Filter the scans and fixes by name or project"} autoFocus onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), setSearch(null))} onBlur={(e) => !e.target.value.trim() && setSearch(null)} />
        </PaneField>
      )}

      {/* One list, scrolling as one, as Code's: the flat list, the folders and their lines, or the kinds. Its end dissolves at the foot. */}
      <div ref={scroll} className="lc-sb-scroll" data-up={edges.up || undefined} data-down={edges.down || undefined}>
        <div className="lc-sb-inner lc-sl-list" ref={fit.ref}>
          {/* Not answered yet, or not at all: said in the list's place, never a blank list. */}
          {!data && error && (
            <p className="ls-side-none" role="alert">
              Couldn't read Security: {error}
            </p>
          )}
          {!error && (data ? inProblems && !problems : loading) && (
            <Late>
              <p className="ls-side-none">
                <span className="l-shimmer">Reading Security</span>
              </p>
            </Late>
          )}
          {data && (!inProblems || problems) && !all.length && <p className="ls-side-none">{empty}</p>}
          {all.length > 0 && !inProblems && group === "session" && flatList(all, "Scans and fixes")}
          {all.length > 0 && inProblems && group === "session" && flatList(all, "Open problems")}
          {all.length > 0 &&
            group === "folder" &&
            folders.map((p) => {
              const open = !shut.includes(p.id);
              const waits = foldedOf(p.items);
              return (
                <FolderLabel
                  key={p.id}
                  data-fd={p.id}
                  name={p.name}
                  what={inProblems ? "problems" : "scans and fixes"}
                  label={`${p.name}, ${inProblems ? plural(p.items.length, "problem") : plural(p.items.length, "scan or fix", "scans or fixes")}${waits === "needs" ? ", needs you" : waits === "working" ? ", working" : ""}`}
                  tint={projectTint(p.id)}
                  mark={waits ? <SideSign state={waits} /> : undefined}
                  open={open}
                  onToggle={() => ((folding.current = true), toggle(p.id))}
                >
                  {p.items.map((x) => x.draw("line"))}
                </FolderLabel>
              );
            })}
          {all.length > 0 &&
            group === "kind" &&
            kinds.map((k) => (
              <div key={k.name} className="ls-side-kind">
                <div className="lc-sb-lab">{k.name}</div>
                {flatList(k.items, k.name)}
              </div>
            ))}
          {/* The way to every scan, fix and question from the problems: a word at the list's foot, as a project's "Show 4 more". */}
          {inProblems && !sq && checks.length > 0 && (
            <button type="button" className="lc-sb-more lc-sb-stop ls-side-checks l-focus" onClick={() => pickList("checks")} onKeyDown={listArrows}>
              Scans and fixes ({checks.length})
            </button>
          )}
        </div>
      </div>

      {/* Import at the list's foot: GitHub's alerts through gh, and a report from another scanner. */}
      <div className="lc-sb-feet" role="group" aria-label="Import">
        <button type="button" className="lc-sb-frow l-focus" aria-label={`Import GitHub alerts${ghNote ? `: ${ghNote}` : ""}`} title={ghNote} onClick={() => goSecurity({ kind: "findings", source: "github" })}>
          <I.branch size={14} />
          <span>Import GitHub alerts</span>
          {data && data.github.open > 0 && <span className="lc-sb-fcount">{data.github.open}</span>}
        </button>
        <button type="button" className="lc-sb-frow l-focus" aria-label={`Import a report file${data?.sarif.open ? `: ${data.sarif.open} open from report files` : ", from another scanner (.sarif)"}`} title={data?.sarif.open ? `${data.sarif.open} open from report files` : "From another scanner (.sarif)"} onClick={() => goSecurity({ kind: "findings", source: "sarif" })}>
          <I.file size={14} />
          <span>Import a report file</span>
          {data && data.sarif.open > 0 && <span className="lc-sb-fcount">{data.sarif.open}</span>}
        </button>
      </div>
    </div>
  );
}

/** Problems among the places, with how many are open. */
function ProblemsNav({ current, open }: { current?: "page"; open: number }) {
  return (
    <button type="button" className="lc-sb-place l-focus" aria-current={current} aria-label={`Problems, ${open} open`} onClick={() => goSecurity({ kind: "findings" })}>
      <N.findings size={14} />
      <span>Problems</span>
      {open > 0 && <span className="lc-sb-pcount">{open}</span>}
    </button>
  );
}
