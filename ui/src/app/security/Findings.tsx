/*
  Liner Security: Problems (board B; its page key stays `findings`), drawn in the lit sheets' shape the Inbox and the pull
  request Overview share (2026-12-12). On the sheet, first: the title large with the project picker beside it as a round
  pick, then the answer as facts (the worst still open, how many a second model held, who found them, when the last came).
  Then the controls on one line: Open, Fixed and Not a problem as the round switch with their counts, so every problem sits
  in one tab and the counts add up to the sidebar's and the Overview's (board 6, FACES-13); the Fixing chip, which narrows
  Open to the problems with a fix working or ready, as This scan narrows it to one scan; the find field; and one Filter
  button, a menu holding what narrows the list (where from, how bad, the double-check), its order and the two ways to save
  it. Then a card per severity (Critical 2, High 1), a ruled row per problem: its sentence, where it is in mono, and at its
  end its chips (how it stands, the double-check, and where it came from only when that isn't where most came from: the
  footnote says that once). A problem opens in the panel beside the list (FindingPanel), and the list keeps its parts at
  the narrower width, its facts folded away; with the panel shut the column stands in the middle of the sheet. ↑ and ↓ move
  through the list (and the open problem with them), Enter opens one, Esc shuts the panel. Builder U2.

  Problems come from the engine and are asked again whenever they change (findings-data.ts); the tabs are counted here from
  one list, so a problem marked not a problem moves tab without asking twice.
*/
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { DismissReason, FindingSource, SecondLookState, SecurityFinding, Severity } from "@contracts";
import { DISMISS_LABEL, SECOND_LOOK_LABEL, SEVERITIES, SEVERITY_LABEL, SOURCE_LABEL, fixingNow, scanName } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { rpc } from "../engine";
import { andList as and } from "../list-words";
import { plural } from "../model";
import { I, StateMark } from "../icons";
import { Chip } from "../system";
import { PaneCheck, PaneNote } from "../Pane";
import { useGlide } from "../glide";
import { MenuFoot, Pop, Row, Sep, SubMenu, Tag, Unfold } from "../ui";
import { ProjectRowMark } from "../ProjectMark";
import { OverCard, OverFacts, type OverFact } from "../PrOver";
import { FindingPanel, SevChip } from "./FindingPanel";
import { act, inTab, MOCK, tabFilter, tabOf, useFindings, type ProblemsTab } from "./findings-data";
import { pickedToAct } from "./picks";
import { PageTop, SevSquare } from "./parts";
import { goSecurity, setFindingsFilter, setSecurityScope, useFindingsFilter, useScan, useSecurity, useSecurityPage, useSecurityProjects, useSecurityScope } from "./store";
import { fixedAt, when } from "./when";
import "../worklists.css";
import "../pr-over.css";
import "./findings.css";

/** Builds a SARIF 2.1.0 JSON report (a report file, .sarif) from the problems shown. */
function findingsToSarif(items: SecurityFinding[]): string {
  const level = (s: Severity) => (s === "critical" || s === "high" ? "error" : s === "medium" ? "warning" : "note");
  const sarif = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: { driver: { name: "Liner Security", informationUri: "https://github.com/lynnarize/liner-code" } },
        results: items.map((f) => ({
          ruleId: f.rule || f.id,
          level: level(f.severity),
          message: { text: [f.title, f.explain?.lead, f.explain?.wrong].filter(Boolean).join("\n\n") },
          ...(f.file
            ? {
                locations: [
                  {
                    physicalLocation: {
                      artifactLocation: { uri: f.file },
                      ...(f.line ? { region: { startLine: f.line, ...(f.endLine ? { endLine: f.endLine } : {}) } } : {}),
                    },
                  },
                ],
              }
            : {}),
          properties: { id: f.id, severity: f.severity, state: f.state, source: f.source, secondLook: f.look.state },
        })),
      },
    ],
  };
  return `${JSON.stringify(sarif, null, 2)}\n`;
}

/** Builds a clean Markdown summary of the problems shown. */
function findingsToMarkdown(items: SecurityFinding[]): string {
  const lines = [`# Liner Security: problems (${items.length})`, ""];
  for (const f of items) {
    lines.push(`## [${SEVERITY_LABEL[f.severity]}] ${f.title}`);
    lines.push(`- ${f.state === "dismissed" ? "Not a problem" : f.state === "fixed" ? "Fixed" : "Open"} · From: ${SOURCE_LABEL[f.source]}${f.file ? ` · Where: \`${f.file}${f.line ? `:${f.line}` : ""}\`` : ""}`);
    if (f.explain?.lead) lines.push("", f.explain.lead);
    if (f.explain?.wrong) lines.push("", f.explain.wrong);
    if (f.explain?.fix?.how) lines.push("", `How to fix it: ${f.explain.fix.how}`);
    lines.push("");
  }
  return `${lines.join("\n").trim()}\n`;
}

function downloadBlob(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const TABS: { value: ProblemsTab; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "fixed", label: "Fixed" },
  { value: "dismissed", label: "Not a problem" },
];
/** A tab's problems in a sentence: "3 problems still open are left out". */
const TAB_WORDS: Record<ProblemsTab, string> = { open: "still open", fixing: "being fixed", fixed: "fixed", dismissed: "marked not a problem" };
/**
  The order inside each severity's heading (the headings put the worst first already). The kept filter's default, "worst",
  is read as newest first: it was worst first, then newest, before the headings.
*/
type Order = "newest" | "file";
const ORDERS: { value: Order; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "file", label: "By file" },
];
const SOURCES = Object.keys(SOURCE_LABEL) as FindingSource[];
const LOOKS = (["confirmed", "unconfirmed", "none"] as SecondLookState[]).map((value) => ({ value, label: SECOND_LOOK_LABEL[value] }));
const rank = (s: Severity) => SEVERITIES.indexOf(s);
const baseName = (file: string) => file.split("/").pop() || file;

/** The footnote: where the open problems came from, in one sentence. */
function cameFrom(list: SecurityFinding[]) {
  const scans = new Set(list.filter((f) => f.sources.includes("agent")).map((f) => f.scan ?? f.id));
  const parts = [
    scans.size ? (scans.size > 1 ? "your scans" : "your scan") : "",
    list.some((f) => f.sources.includes("checks")) ? "the quick checks" : "",
    list.some((f) => f.sources.includes("github")) ? "GitHub" : "",
    list.some((f) => f.sources.includes("sarif")) ? "a report file" : "",
  ].filter(Boolean);
  return parts.length ? `From ${and(parts)}. A problem found twice shows once.` : "";
}

/** Where a problem came from, as a row's chip says it in a word or two. */
const SOURCE_SHORT: Record<FindingSource, string> = { agent: "Scan", checks: "Quick checks", github: "GitHub", sarif: "Report file" };
/** The same, as the facts row names them together ("Quick checks and scans"). */
const SOURCE_MANY: Record<FindingSource, string> = { agent: "scans", checks: "quick checks", github: "GitHub", sarif: "report files" };

/** The source most of the shown problems share: the footnote names it once, so only a row from elsewhere says its own. */
function commonSource(list: SecurityFinding[]): FindingSource | undefined {
  const n = new Map<FindingSource, number>();
  for (const f of list) n.set(f.source, (n.get(f.source) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
  A row's chips, in one column at its end: how it stands first (a fix ready, a fix at work with the working mark held
  still, since the sidebar's row is the one that moves; fixed when, or why it isn't a problem), then the double-check, then
  where it came from only when that isn't where most came from. Severity is its card's, so it is never a row's chip.
*/
function RowChips({ f, common }: { f: SecurityFinding; common?: FindingSource }) {
  const chips: ReactNode[] = [];
  if (f.state === "fixed") chips.push(<Tag key="s">Fixed {when(fixedAt(f))}</Tag>);
  else if (f.state === "dismissed") chips.push(<Tag key="s">{f.dismissed ? DISMISS_LABEL[f.dismissed.reason] : "Not a problem"}</Tag>);
  else if (f.fix?.state === "ready") chips.push(<Tag key="s" tone="warn"><StateMark state="needs" size={12} still />Fix ready</Tag>);
  else if (f.fix?.state === "working") chips.push(<Tag key="s"><StateMark state="working" size={12} still />Fixing</Tag>);
  if (f.look.state === "confirmed") chips.push(<Tag key="l" tone="ok"><I.check size={12} />Double-checked</Tag>);
  else if (f.look.state === "unconfirmed") chips.push(<Tag key="l">Not sure</Tag>);
  if (common && f.source !== common) chips.push(<Tag key="f" tone="muted">{SOURCE_SHORT[f.source]}</Tag>);
  return chips.length ? <span className="lf-chips">{chips}</span> : null;
}

/**
  The answer first, over the list: the worst still open, how many a second model held, who found them and when the last
  came. The counts by state are the switch's and the counts by severity the cards' heads, so the facts say neither again.
*/
function pageFacts(open: SecurityFinding[]): (OverFact & { chips?: ReactNode })[] {
  if (!open.length) return [];
  const worst = SEVERITIES.find((s) => open.some((f) => f.severity === s))!;
  const held = open.filter((f) => f.look.state === "confirmed").length;
  const from = [...new Set(open.map((f) => f.source))];
  const last = Math.max(...open.map((f) => f.foundAt));
  return [
    { name: "Worst open", word: SEVERITY_LABEL[worst], chips: <SevChip severity={worst} /> },
    { name: "Double-checked", word: `${held} of ${open.length}`, mark: held ? <I.check size={12} /> : undefined, tone: held ? "ok" : undefined },
    { name: "Found by", word: and(from.map((s) => SOURCE_MANY[s])).replace(/^./, (c) => c.toUpperCase()) },
    { name: "Last found", word: when(last), mark: <I.clock size={12} /> },
  ];
}

/** One part of the Filter menu that takes several (where from, how bad, the double-check): a row with what it holds at its end, its choices to the side, staying open while you pick. */
function Several<T extends string>({ title, icon, value, options, onChange }: { title: string; icon: ReactNode; value: T[]; options: { value: T; label: string; mark?: ReactNode }[]; onChange: (v: T[]) => void }) {
  const picked = options.filter((o) => value.includes(o.value));
  return (
    <SubMenu title={title} icon={icon} value={!picked.length ? "Any" : picked.length === 1 ? picked[0].label : `${picked.length} picked`} label={title}>
      {() => (
        <>
          <Row title="Any" on={!picked.length} onPick={() => onChange([])} />
          <Sep />
          {options.map((o) => (
            <Row key={o.value} title={o.label} icon={o.mark} on={value.includes(o.value)} onPick={() => onChange(value.includes(o.value) ? value.filter((v) => v !== o.value) : [...value, o.value])} />
          ))}
        </>
      )}
    </SubMenu>
  );
}

/** Import, when the list is narrowed to GitHub's alerts or to report files: read them in now. */
function Import({ source, projectId, projects }: { source: "github" | "sarif"; projectId?: string; projects: { id: string; name: string }[] }) {
  const [busy, setBusy] = useState(false);
  const [localProject, setLocalProject] = useState<string | undefined>(projectId ?? projects[0]?.id);
  useEffect(() => {
    if (projectId) setLocalProject(projectId);
    else if (!localProject && projects[0]) setLocalProject(projects[0].id);
  }, [projectId, projects]);
  const targetId = projectId ?? localProject;
  const targetName = projects.find((p) => p.id === targetId)?.name;
  const file = useRef<HTMLInputElement>(null);
  const done = (r: { added: number; already: number; leftOut: number; note?: string }) => toast(r.note ?? `${r.added} new, ${r.already} already here${r.leftOut ? `, ${r.leftOut} you said aren't problems left out` : ""}`);
  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
  const go = (p: () => Promise<unknown>) => (setBusy(true), void p().catch(fail).finally(() => setBusy(false)));
  // gh on this Mac, as the sidebar reads it: with none, or not signed in, say so here rather than fail on the press.
  const reach = useSecurity("security.side", {}, ["projects"]).data?.github.reach;
  const noGh = source === "github" && reach && !(reach.installed && reach.signedIn);
  const off = !targetId || MOCK || Boolean(noGh);
  return (
    <div className="lf-bring">
      {source === "github" ? <I.branch size={16} /> : <I.file size={16} />}
      <span className="ls-tl2">
        <b>{source === "github" ? "GitHub alerts" : "A report file"}</b>
        <small>{!targetId ? "Add a project first to import them." : noGh ? (reach.installed ? "GitHub's gh tool isn't signed in: run gh auth login in Terminal, then try again." : "Needs GitHub's gh tool: brew install gh, then gh auth login.") : source === "github" ? "Dependabot and code scanning alerts, through GitHub's gh tool" : "From another scanner (.sarif)"}</small>
      </span>
      {!projectId && projects.length > 0 && (
        <Pop
          label={`Import into: ${targetName ?? "Pick a project"}`}
          menu
          align="end"
          triggerClass="ls-chip l-focus"
          trigger={
            <>
              <span>{targetName ?? "Pick project"}</span>
              <I.chevD size={12} />
            </>
          }
        >
          {(close) => projects.map((p) => <Row key={p.id} title={p.name} icon={<ProjectRowMark id={p.id} name={p.name} />} on={p.id === targetId} onPick={() => (close(), setLocalProject(p.id))} />)}
        </Pop>
      )}
      {source === "github" ? (
        <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={off || busy} onClick={() => go(() => rpc("security.bringin.github", { projectId: targetId! }).then(done))}>
          Import them
        </button>
      ) : (
        <>
          <input
            ref={file}
            type="file"
            accept=".sarif,.json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) go(() => f.text().then((text) => rpc("security.bringin.sarif", { projectId: targetId!, text })).then(done));
            }}
          />
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={off || busy} onClick={() => file.current?.click()}>
            Pick a file
          </button>
        </>
      )}
    </div>
  );
}

/** The page's head as the Overview draws one (PrOver.tsx, its title's class): the title large, the project it shows beside it as a round pick. */
function ProblemsHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="lf-head">
      <h1 className="lc-pov-title">{title}</h1>
      {children}
    </div>
  );
}

/** One severity's rows: the rest close up over one that leaves, which fades where it stood. Each group follows its own, since a group that moves takes its rows with it. */
function Rows({ label, ids, view, children }: { label: string; ids: string; view: string; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  useGlide(() => list.current, () => ({ pick: ".lf-li", key: (el) => el.querySelector<HTMLElement>("[data-id]")?.dataset.id, view, went: {} }), [ids, view]);
  return (
    <div ref={list} role="list" aria-label={label}>
      {children}
    </div>
  );
}

export function Findings({ sidebar, onSidebar, finding, source }: { sidebar: boolean; onSidebar: () => void; /** The problem open in the panel. */ finding?: string; /** The page's state; read from the page itself (below), kept so the shell's call stays as it is. */ state?: SecurityFinding["state"]; /** Import's rows open the list narrowed to their source. */ source?: FindingSource }) {
  const stored = useSecurityScope();
  // Never the Demo's Sample project (store.ts useSecurityProjects): not in the picker, not in the list, and a scope left on it reads as All projects.
  const { list: projects, hidden } = useSecurityProjects();
  const scope = hidden(stored.projectId) ? { ...stored, projectId: undefined } : stored;
  // One scan's problems (page.scan, from the scan's screen): what it found first, and what it raised again that was open
  // already. A scan is in one project, so the project picker doesn't narrow it further.
  const page = useSecurityPage();
  const scan = page.kind === "findings" ? page.scan : undefined;
  const scanRec = useScan(scan);
  // The dev mock (?ls-mock) puts its sample problems in the first project. When a single scan is selected, scope to its project rather than fetching every project.
  const { list: all, error } = useFindings(scan ? (scanRec?.projectId ?? undefined) : scope.projectId, projects[0]?.id ?? "mock-sample");
  const list = useMemo(() => {
    const mine = all?.filter((f) => !hidden(f.projectId)) ?? null;
    return scan && mine ? mine.filter((f) => f.scan === scan || f.activity.some((e) => e.kind === "raised-again" && e.scan === scan)) : mine;
  }, [all, scan, hidden]);
  const projectOf = (id: string) => projects.find((p) => p.id === id);

  const filt = useFindingsFilter();
  const { sources, sevs, looks, sort, query } = filt;
  const tab = tabOf(filt);
  const order: Order = sort === "file" ? "file" : "newest";
  const setTab = (next: ProblemsTab) => setFindingsFilter(tabFilter(next));
  const setSources = (next: FindingSource[]) => setFindingsFilter({ sources: next });
  const setSevs = (next: Severity[]) => setFindingsFilter({ sevs: next });
  const setLooks = (next: SecondLookState[]) => setFindingsFilter({ looks: next });
  const setSort = (next: Order) => setFindingsFilter({ sort: next });
  const setQuery = (next: string | null) => setFindingsFilter({ query: next });
  const [pickedIds, setPickedIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  // A link that names a state (a scan's "see them in Problems", a found problem's row) opens that state's own tab, so a list
  // left on Fixing never hides what the link meant to show. Each link is a page of its own, so the same state twice counts.
  useEffect(() => {
    if (page.kind === "findings" && page.state) setFindingsFilter(tabFilter(page.state));
  }, [page]);
  useEffect(() => {
    if (source) setSources([source]);
  }, [source]);
  useEffect(() => setPickedIds(new Set()), [tab, scope.projectId, scan]);

  const bulkAction = async (kind: "dismiss" | "reopen", reason?: DismissReason) => {
    // Only the picked problems still shown: a pick made before the find field or a filter narrowed the list, or one whose
    // problem left the tab since, is not acted on out of sight (picks.ts).
    const ids = pickedToAct(pickedIds, shown);
    if (!ids.length) return;
    setBulkBusy(true);
    try {
      for (const id of ids) {
        if (kind === "dismiss" && reason) await act.dismiss(id, reason);
        else if (kind === "reopen") await act.reopen(id);
      }
      setPickedIds(new Set());
      toast.success(kind === "dismiss" ? `Marked ${plural(ids.length, "problem")} as not a problem` : `Opened ${plural(ids.length, "problem")} again`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBulkBusy(false);
    }
  };

  const counts = useMemo(() => {
    const c: Record<ProblemsTab, number> = { open: 0, fixing: 0, fixed: 0, dismissed: 0 };
    for (const f of list ?? []) {
      c[f.state]++;
      if (fixingNow(f)) c.fixing++;
    }
    return c;
  }, [list]);
  const q = query?.trim().toLowerCase() ?? "";
  const filters = sources.length + sevs.length + looks.length;
  const narrowed = Boolean(scan) || filters > 0 || q !== "";
  // What Filter and the find field keep, on top of the scan. The tabs count these, so a tab's number is the rows it shows
  // ("Open 2" with two rows, never "Open 6"); `counts` stays what the scan alone holds, for what the filter leaves out.
  const kept = (f: SecurityFinding) =>
    (!sources.length || f.sources.some((s) => sources.includes(s))) &&
    (!sevs.length || sevs.includes(f.severity)) &&
    (!looks.length || looks.includes(f.look.state)) &&
    (!q || `${f.title}\n${f.file ?? ""}\n${f.rule ?? ""}\n${f.area ?? ""}`.toLowerCase().includes(q));
  const tabCounts = useMemo(() => {
    const c: Record<ProblemsTab, number> = { open: 0, fixing: 0, fixed: 0, dismissed: 0 };
    for (const f of list ?? []) {
      if (!kept(f)) continue;
      c[f.state]++;
      if (fixingNow(f)) c.fixing++;
    }
    return c;
  }, [list, sources, sevs, looks, q]);
  const shown = useMemo(() => {
    const out = (list ?? []).filter((f) => inTab(f, tab) && kept(f));
    // Worst first, always (the headings); inside a heading, the newest (for a closed problem, the one closed last), or by file.
    const newest = (a: SecurityFinding, b: SecurityFinding) => (tab === "fixed" || tab === "dismissed" ? b.updatedAt - a.updatedAt : b.foundAt - a.foundAt);
    const byFile = (a: SecurityFinding, b: SecurityFinding) => (a.file ?? "~").localeCompare(b.file ?? "~") || (a.line ?? 0) - (b.line ?? 0);
    return out.sort((a, b) => rank(a.severity) - rank(b.severity) || (order === "file" ? byFile(a, b) : newest(a, b)));
  }, [list, tab, sources, sevs, looks, q, order]);
  const groups = useMemo(() => SEVERITIES.map((sev) => ({ sev, items: shown.filter((f) => f.severity === sev) })).filter((g) => g.items.length), [shown]);
  // What the bulk bar counts and acts on: the picks still shown.
  const pickedShown = pickedToAct(pickedIds, shown).length;

  const open = finding ? list?.find((f) => f.id === finding) : undefined;
  const at = open ? shown.findIndex((f) => f.id === open.id) : -1;
  const show = (id?: string) => goSecurity({ kind: "findings", finding: id, scan });
  const openId = useRef<string | undefined>(undefined);
  openId.current = open?.id;
  // A problem asked for by name (a link from the Overview or a scan) opens in the tab it is in; one being fixed stays on Fixing.
  useEffect(() => {
    if (open && !inTab(open, tab)) setTab(open.state);
  }, [finding, Boolean(list)]);

  // Esc shuts the panel, unless something else took it first (a menu, the search box, Fix it's ask).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open], .lc-pop-panel")) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable='true']")) return;
      shut();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [Boolean(open)]);

  const listRef = useRef<HTMLDivElement>(null);
  // Another tab, filter or search is another list, there at once; a problem that leaves this one (marked, fixed, opened again) lets the rest close up.
  const listView = [tab, scan, scope.projectId, query, sources, sevs, looks].map((x) => String(x ?? "")).join("|");
  useGlide(
    () => listRef.current,
    () => ({ pick: ".lf-grp", key: (el) => el.getAttribute("aria-label")?.split(",")[0], view: listView, scroller: listRef.current?.closest<HTMLElement>(".ls-scroll") }),
    [shown.map((f) => f.id).join("|"), listView],
  );
  const focusRow = (id: string) => listRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: false });
  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) || !shown.length) return;
    e.preventDefault();
    const here = (document.activeElement as HTMLElement | null)?.dataset.id;
    const i = shown.findIndex((f) => f.id === (here ?? open?.id));
    const to = e.key === "Home" ? 0 : e.key === "End" ? shown.length - 1 : Math.min(shown.length - 1, Math.max(0, i < 0 ? 0 : i + (e.key === "ArrowDown" ? 1 : -1)));
    focusRow(shown[to].id);
    if (open) show(shown[to].id);
  };
  // Shutting the panel puts the keyboard back on the problem's row.
  const shut = () => {
    const id = openId.current;
    show(undefined);
    if (id) requestAnimationFrame(() => focusRow(id));
  };
  const step = (by: number) => {
    const to = at < 0 ? shown[0] : shown[at + by];
    if (to) (show(to.id), requestAnimationFrame(() => focusRow(to.id)));
  };
  // After Not a problem or Reopen the problem leaves this tab: open the one after it (or before), else shut the panel.
  const moved = (f: SecurityFinding) => {
    if (inTab(f, tab)) return;
    const i = shown.findIndex((x) => x.id === f.id);
    show((shown[i + 1] ?? shown[i - 1])?.id);
  };
  const clearFilters = () => (setSources([]), setSevs([]), setLooks([]));
  const clear = () => (clearFilters(), setQuery(null), scan && goSecurity({ kind: "findings", finding }));
  const bring = sources.length === 1 && (sources[0] === "github" || sources[0] === "sarif") ? sources[0] : undefined;
  const picked = scope.projectId ? projectOf(scope.projectId) : undefined;
  const note = list && tab === "open" && counts.open > 0 ? cameFrom(list.filter((f) => f.state === "open")) : "";
  // The project's name on a row only where it says something: all projects shown, and more than one.
  const named = !scope.projectId && !scan && projects.length > 1;

  // The answer first (pageFacts) reads the open problems in scope, whatever the switch shows; the source most rows share is
  // said once, in the footnote, so a row names its own only when it differs.
  const facts = useMemo(() => pageFacts((list ?? []).filter((f) => f.state === "open")), [list]);
  const common = useMemo(() => commonSource(shown), [shown]);
  const pickRow = (id: string, on: boolean) =>
    setPickedIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className="lf" data-panel={open ? "open" : undefined} data-picking={pickedShown > 0 || undefined}>
      <div className="ls-page lf-main">
        {/* The top row is the window's: the page's own head is the first thing on the sheet, as the Overview's is. */}
        <PageTop title={null} sidebar={sidebar} onSidebar={onSidebar} />

        <div className="ls-scroll">
          <div className="lf-col">
            {/* Only one scan's problems: the title names it ("Full scan · Problems"), as its row in the sidebar is lit. */}
            <ProblemsHead title={scan && scanRec ? `${scanName(scanRec)} · Problems` : "Problems"}>
              <Pop
                label={`Project: ${picked?.name ?? "All projects"}. Pick another`}
                menu
                align="start"
                triggerClass="lf-proj l-focus"
                trigger={
                  <>
                    <I.folder size={14} />
                    <span className="lc-strip-cap">{picked?.name ?? "All projects"}</span>
                    <I.chevD size={12} />
                  </>
                }
              >
                {(close) => (
                  <>
                    <Row title="All projects" on={!scope.projectId} onPick={() => (close(), setSecurityScope({ projectId: undefined }))} />
                    {projects.length > 0 && <Sep />}
                    {projects.map((p) => (
                      <Row key={p.id} title={p.name} icon={<ProjectRowMark id={p.id} name={p.name} />} on={p.id === scope.projectId} onPick={() => (close(), setSecurityScope({ projectId: p.id }))} />
                    ))}
                  </>
                )}
              </Pop>
            </ProblemsHead>
            <div className="lf-facts">
              <OverFacts facts={facts} />
            </div>

            {/* The switch, Fixing, the find field and Filter on one line, as the Inbox keeps its controls; narrow, they wrap. */}
            <div className="lf-filt" role="toolbar" aria-label="Find and filter">
              {/* Open stays the one picked while the Fixing chip narrows it. */}
              <Segmented
                size="sm"
                aria-label="Problems by how they stand"
                value={tab === "fixing" ? "open" : tab}
                onValueChange={(next: ProblemsTab) => (setTab(next), open && !inTab(open, next) && show(undefined))}
                options={TABS.map((t) => ({ value: t.value, label: t.label, count: list ? tabCounts[t.value] : undefined }))}
              />
              {scan && (
                <button type="button" className="ls-chip l-focus" data-on="" title={scanRec?.title} aria-label="Only this scan's problems. Show every problem" onClick={() => goSecurity({ kind: "findings", finding })}>
                  This scan
                  <I.close size={12} />
                </button>
              )}
              {/* Fixing narrows Open to the problems with a fix at work or ready, there while there are some (or it is on). */}
              {(tab === "fixing" || (tab === "open" && tabCounts.fixing > 0)) && (
                <Chip
                  className="lf-fixing"
                  on={tab === "fixing"}
                  icon={<StateMark state={(list ?? []).some((f) => fixingNow(f) && f.fix?.state === "ready") ? "needs" : "working"} size={12} still />}
                  count={tabCounts.fixing}
                  aria-pressed={tab === "fixing"}
                  title={tab === "fixing" ? "Only the ones being fixed: show every open problem" : "Show only the open problems being fixed"}
                  onClick={() => {
                    const next = tab === "fixing" ? "open" : "fixing";
                    setTab(next);
                    if (open && !inTab(open, next)) show(undefined);
                  }}
                >
                  Fixing
                </Chip>
              )}
              {/* The field and Filter keep together, so a narrow list wraps them onto a line of their own rather than Filter alone. */}
              <span className="lf-find">
                <label className="lc-wl-field lf-search">
                  <I.search size={14} />
                  <input
                    value={query ?? ""}
                    placeholder="Find a problem"
                    aria-label="Find a problem"
                    spellCheck={false}
                    onChange={(e) => setQuery(e.target.value || null)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && query) (e.preventDefault(), e.stopPropagation(), setQuery(null));
                      if (e.key === "ArrowDown" && shown[0]) (e.preventDefault(), focusRow(shown[0].id));
                    }}
                  />
                </label>
                <Pop
                  label={filters ? `Filter: ${filters} on` : "Filter"}
                  menu
                  align="end"
                  triggerClass="lc-btn lf-filter l-focus"
                  triggerAttrs={{ "data-kind": "plain", "data-size": "sm", "data-on": filters ? "" : undefined }}
                  trigger={
                    <>
                      <I.sliders size={14} />
                      Filter
                      {filters > 0 && <span className="ls-num">{filters}</span>}
                    </>
                  }
                >
                  {(close) => (
                    <>
                      <Several title="Where from" icon={<I.inbox size={14} />} value={sources} options={SOURCES.map((s) => ({ value: s, label: SOURCE_LABEL[s] }))} onChange={setSources} />
                      <Several title="How bad" icon={<I.alert size={14} />} value={sevs} options={SEVERITIES.map((s) => ({ value: s, label: SEVERITY_LABEL[s], mark: <SevSquare severity={s} /> }))} onChange={setSevs} />
                      <Several title="Double-check" icon={<I.settle size={14} />} value={looks} options={LOOKS} onChange={setLooks} />
                      <Sep />
                      <SubMenu title="Order" icon={<I.sort size={14} />} value={ORDERS.find((x) => x.value === order)!.label} label="Order">
                        {(done) => ORDERS.map((x) => <Row key={x.value} title={x.label} on={x.value === order} onPick={() => (done(), close(), setSort(x.value))} />)}
                      </SubMenu>
                      <SubMenu title="Save this list" icon={<I.download size={14} />} label="Save this list">
                        {(done) => (
                          <>
                            <Row
                              title="As a report file (.sarif)"
                              disabled={!shown.length}
                              onPick={() => {
                                done();
                                close();
                                downloadBlob("liner-security-problems.sarif.json", findingsToSarif(shown), "application/sarif+json;charset=utf-8");
                                toast.success(`Saved ${plural(shown.length, "problem")} as a report file`);
                              }}
                            />
                            <Row
                              title="As Markdown"
                              disabled={!shown.length}
                              onPick={() => {
                                done();
                                close();
                                downloadBlob("liner-security-problems.md", findingsToMarkdown(shown), "text/markdown;charset=utf-8");
                                toast.success(`Saved ${plural(shown.length, "problem")} as Markdown`);
                              }}
                            />
                            <MenuFoot>The {plural(shown.length, "problem")} shown go in it</MenuFoot>
                          </>
                        )}
                      </SubMenu>
                      {filters > 0 && (
                        <>
                          <Sep />
                          <Row title="Show them all" icon={<I.close size={14} />} onPick={() => (close(), clearFilters())} />
                        </>
                      )}
                    </>
                  )}
                </Pop>
              </span>
            </div>

            {/* Several picked: one bar for them all, drawn as the sidebar's own (lc-sb-bulk), its one action in ink. */}
            <Unfold open={pickedShown > 0}>
              <div className="lc-sb-bulk l-glass lf-bulk" role="toolbar" aria-label={`${plural(pickedShown, "problem")} picked`}>
                <span className="lc-sb-bulk-n">{pickedShown} picked</span>
                <span className="lc-grow" />
                {tab === "open" || tab === "fixing" ? (
                  <Pop label="Mark the picked problems not a problem, and say why" menu align="end" triggerClass="lc-btn l-focus" triggerAttrs={{ "data-kind": "ink", "data-size": "sm" }} disabled={bulkBusy} trigger="Not a problem">
                    {(close) => (
                      <>
                        {(Object.keys(DISMISS_LABEL) as DismissReason[]).map((reason) => (
                          <Row
                            key={reason}
                            title={DISMISS_LABEL[reason]}
                            onPick={() => {
                              close();
                              void bulkAction("dismiss", reason);
                            }}
                          />
                        ))}
                        <MenuFoot>The next scan won't raise them again</MenuFoot>
                      </>
                    )}
                  </Pop>
                ) : (
                  <button type="button" className="lc-btn l-focus" data-size="sm" disabled={bulkBusy} onClick={() => void bulkAction("reopen")}>
                    Reopen them
                  </button>
                )}
                <button type="button" className="lc-sb-a l-focus" aria-label="Let go of them" title="Let go of them" onClick={() => setPickedIds(new Set())}>
                  <I.close size={16} />
                </button>
              </div>
            </Unfold>

            {bring && <Import source={bring} projectId={scope.projectId} projects={projects} />}

            {/* Every state of the list is a card on the sheet, the loading and empty ones too, so the page keeps one shape. */}
            {!list ? (
              <OverCard label="Problems" className="lf-card lf-wait">
                {error ? (
                  <PaneNote icon={<I.shield size={16} />} title="The problems didn't load">{error}</PaneNote>
                ) : (
                  // Not yet answered: said so, so the empty tabs never read as nothing found.
                  <div aria-live="polite">
                    <PaneNote title="Reading the problems" loading />
                  </div>
                )}
              </OverCard>
            ) : shown.length ? (
              <div className="lf-list" ref={listRef} onKeyDown={onListKey}>
                {groups.map((g) => (
                  // A card per severity: its mark, its word and its count in the head, then its rows ruled one from the next.
                  <OverCard key={g.sev} label={`${SEVERITY_LABEL[g.sev]}, ${g.items.length}`} className="lf-card lf-grp" mark={<SevSquare severity={g.sev} />} title={SEVERITY_LABEL[g.sev]} meta={g.items.length}>
                    <Rows label={`${SEVERITY_LABEL[g.sev]} problems`} ids={g.items.map((f) => f.id).join("|")} view={listView}>
                      {g.items.map((f) => {
                        const where = f.file ? `${baseName(f.file)}${f.line ? `:${f.line}` : ""}` : "";
                        const project = named ? projectOf(f.projectId)?.name : "";
                        return (
                          <div role="listitem" key={f.id} className="lf-li">
                            {/* Picking is the bare tick box Changes' Viewed is, at the row's left inside the card, under the head's mark: shown on pointing, on the keyboard's focus, and while any is picked. */}
                            <PaneCheck checked={pickedIds.has(f.id)} label={`Pick ${f.title}`} onChange={(on) => pickRow(f.id, on)} />
                            <button
                              type="button"
                              className="lf-rw l-focus"
                              data-id={f.id}
                              data-on={f.id === open?.id || undefined}
                              aria-current={f.id === open?.id || undefined}
                              tabIndex={f.id === (at >= 0 ? open!.id : shown[0].id) ? 0 : -1}
                              onClick={(e) => {
                                if (e.metaKey || e.ctrlKey) return pickRow(f.id, !pickedIds.has(f.id));
                                show(f.id === open?.id ? undefined : f.id);
                              }}
                            >
                              <span className="lf-tl2">
                                <b>
                                  <span className="l-sr-only">{SEVERITY_LABEL[f.severity]}: </span>
                                  {f.title}
                                </b>
                                {(project || where) && <small className="lf-meta">{[project, where].filter(Boolean).join(" · ")}</small>}
                              </span>
                              <RowChips f={f} common={common} />
                            </button>
                          </div>
                        );
                      })}
                    </Rows>
                  </OverCard>
                ))}
              </div>
            ) : (
              <OverCard label="Problems" className="lf-card lf-wait">
                {narrowed && counts[tab] ? (
                  <PaneNote
                    icon={<I.filter size={16} />}
                    title="Nothing here matches"
                    action={
                      <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={clear}>
                        Show them all
                      </button>
                    }
                  >
                    {`${plural(counts[tab], "problem")} ${TAB_WORDS[tab]} ${counts[tab] === 1 ? "is" : "are"} left out by the filter or the search.`}
                  </PaneNote>
                ) : tab === "open" ? (
                  <PaneNote
                    icon={<I.shield size={16} />}
                    title="Nothing open"
                    action={
                      <button type="button" className="lc-btn l-focus" data-size="sm" onClick={() => goSecurity({ kind: "start", projectId: scope.projectId })}>
                        Start a scan
                      </button>
                    }
                  >
                    {scan ? (list.length ? "Everything this scan raised was fixed or marked not a problem." : "This scan raised nothing.") : list.length ? "Everything found here was fixed or marked not a problem." : !projects.length ? "No project to scan yet. Add a folder you work on, then scan it." : "No scan has found anything here yet."}
                  </PaneNote>
                ) : tab === "fixing" ? (
                  <PaneNote icon={<I.tool size={16} />} title="Nothing being fixed">Fix it on an open problem starts a fix in a separate copy of your project. It shows here while it works and when it's ready to review.</PaneNote>
                ) : tab === "fixed" ? (
                  <PaneNote icon={<I.check size={16} />} title="Nothing fixed yet">A problem comes here when its fix is merged.</PaneNote>
                ) : (
                  <PaneNote icon={<I.close size={16} />} title="Nothing marked not a problem">What you mark stays here with why, and the next scan doesn't raise it again.</PaneNote>
                )}
              </OverCard>
            )}

            {note && <p className="lf-sub">{note}</p>}
          </div>
        </div>
      </div>

      {open && (
        <FindingPanel
          finding={open}
          onClose={shut}
          onPrev={at > 0 ? () => step(-1) : undefined}
          onNext={at < shown.length - 1 ? () => step(1) : undefined}
          place={at >= 0 ? `${at + 1} of ${shown.length}` : undefined}
          projectName={projectOf(open.projectId)?.name ?? (MOCK ? "Sample project" : undefined)}
          projectPath={projectOf(open.projectId)?.path}
          onActed={moved}
        />
      )}
    </div>
  );
}
