/*
  Inbox (board SInbox, 2026-12-22; the Pull requests and Issues part from idea A, 2026-12-11), from the tray or ⌘K: one list of
  everything that waits for you. Its tabs: All, Needs you, Ready, From bots, Pull requests, Issues, each with how many wait in
  it and there only while it has something (All always). The first four are one column of rows with their answers in them
  (InboxWaits.tsx, over inbox-list.ts), and hold of the pull requests and issues only a review asked of you and an issue
  assigned to you; ··· opens the two lists whether or not anything in them waits.
  Pull requests and Issues are a list with the picked one beside it. The head then holds GitHub and Linear when both bring something,
  which ones (Open, Merged, Closed, All), Look again and Mark all as read. The list: the search field (words,
  "#42", "label:bug", "author:mara", is:draft, is:mine), the project and the sort, then two groups, Needs you (a review
  asked of you, an issue assigned to you) and Everything else. A row: its host's logo, "Pull request · foreshore #131",
  its age and a blue dot while unread, the title, and its tags. Picking one opens it in the detail beside the list: where
  it lives (pressed, its page opens), Check out and Merge for a pull request, its title, who and which branches, then its
  summary (Description, Checks with Fix in a session on a failing one, Liner Security's check, Comments) or its files, and
  at the foot the answer box, which posts a comment or a review as you (worklists.comment, worklists.review) and starts a
  session on it. ↑ and ↓ move through the rows, Enter opens one, Esc closes the detail. A project that couldn't be read
  says why under the list. Styles: inbox.css (class prefix lc-ibx-) over worklists.css.
*/
import { useEffect, useMemo, useRef, useState } from "react";
import type { IssueItem, PrCheck, PrDetail, PrItem, ReviewEvent, WorkComments, WorklistResult } from "@contracts";
import { hostOn, INSTABOX_HOME, scmSettings, trackerOn } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { openSession } from "./Addon";
import { bridge } from "./bridge";
import { draftOf, keepDraft } from "./Composer";
import { rpc, useEngine } from "./engine";
import { useThere } from "./bots/server-bots";
import { GhWords } from "./GhWords";
import { I, N } from "./icons";
import { stuckSaid } from "./instabox-checks.ts";
import { RunOnInstabox } from "./InstaboxChecks";
import { keptRead, keptWrite } from "./kept.ts";
import { isSampleProject, listedProjects, plural, since } from "./model";
import { ScmIcon } from "./scm-icons";
import { TabPill } from "./TabPill";
import { AskWords, ConfirmRow, MenuFoot, Pop, Row, ShowSidebar, Tag, Unfold, useConfirm } from "./ui";
import { ProjectRowMark } from "./ProjectMark";
import { ScanChip, summaryWords } from "./security/ScanChip";
import { age, canCheckIssue, checkSaid, checksInOrder, fixBrief, groupInbox, inboxIssue, inboxMatches, inboxPr, inboxPrKey, inboxTags, inboxWhere, INBOX_SORTS, isUnread, issueBrief, issueProject, listEmptyWords, missingPick, parseSearch, postsWhere, prBrief, prWhere, repoOf, splitPath, type InboxItem, type InboxSort } from "./worklists-logic";
import { keepIssues, keepPrs, keptOpen, knownPrTitle, markInboxSeen, markRead, useReadMarks } from "./worklists-store";
import { Body, ChoiceChip, copyLink, FindingRow, GroupHead, Label, ListEmpty, ListNote, listKeys, pageKeys, SecurityLine, sessionOnIssue, sessionOnPr, Toolbar, Unavailable, useFindings, useScanStatus, Who, type Choice } from "./worklists-parts";
import { ChecksCard, OverCard, OverFacts, OverHead, type OverFact } from "./PrOver";
import { checksOfInbox, inboxIssueFacts, inboxPrFacts, type FactSaid } from "./pr-over.ts";
import { inboxRows, inTab, noneSays, shownTabs, TAB_NAME, tabCounts, worthSaying, type InboxTab, type WorkRead } from "./inbox-list.ts";
import { markWaitsRead, useAwayRow, WaitList } from "./InboxWaits";
import { COMMENT_IT } from "./same-words";
import "./pr-over.css";
import "./inbox.css";

type Shown = "open" | "merged" | "closed" | "all";
type Source = "github" | "linear";
const STATES: Choice<Shown>[] = [
  { value: "open", label: "Open" },
  { value: "merged", label: "Merged" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
];
const FILTERS = [
  { word: "is:draft", label: "Drafts" },
  { word: "is:mine", label: "Yours, or assigned to you" },
];
const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const HOST_NAME: Record<PrItem["host"], string> = { github: "GitHub", gitlab: "GitLab", bitbucket: "Bitbucket", azure: "Azure DevOps", forgejo: "Forgejo", origin: "Cursor Origin" };
const sourceOf = (it: InboxItem): Source => (it.kind === "issue" && it.issue.tracker === "linear" ? "linear" : "github");
/** Files the Files tab lists before "N more files". */
const FILES_SHOWN = 12;
/** What you wrote in the answer box, by row, is kept with the message boxes' drafts: another row picked and back, another language or a restart finds it. */
const answerKey = (row: string) => `inbox:${row}`;

/** Where the page stands, kept in the window while it is up and gone when you leave it: a page that loads again (another language) comes back to the same tab and row, and one you open yourself starts as it always does. */
const PLACE_KEY = "lc:inbox-place";
type Place = { on: InboxTab; open: string | null };
const isPlace = (v: unknown): v is Place | null => v === null || (typeof v === "object" && Object.hasOwn(TAB_NAME, (v as Place).on) && ((v as Place).open === null || typeof (v as Place).open === "string"));
let started = false;

/** `pick`: a row to open as the page comes up (an Inbox key, "pr:<project>#131"); `tab`: the kind it opens on. */
export function Inbox({ sidebar, onSidebar, pick, tab }: { sidebar: boolean; onSidebar: () => void; pick?: string; tab?: "pr" | "issue" }) {
  const [back] = useState(() => (started ? null : keptRead<Place | null>(sessionStorage, PLACE_KEY, null, isPlace)));
  const [on, setOn] = useState<InboxTab>(back?.on ?? tab ?? (pick ? (pick.startsWith("issue:") ? "issue" : "pr") : "all"));
  // Pull requests and Issues are the list with its detail beside it; the other tabs are the one column of what waits.
  const listing = on === "pr" || on === "issue";
  const kind = on === "issue" ? "issue" : "pr";
  const [source, setSource] = useState<Source | "">("");
  const [shown, setShown] = useState<Shown>("open");
  const [q, setQ] = useState("");
  const [project, setProject] = useState("");
  const [sort, setSort] = useState<InboxSort>("updated");
  const [prs, setPrs] = useState<WorklistResult<PrItem> | null>(null);
  const [issues, setIssues] = useState<WorklistResult<IssueItem> | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [again, setAgain] = useState(0);
  const lookFresh = useRef(false);
  const [open, setOpen] = useState<string | null>(back ? back.open : (pick ?? null));
  // A row asked for by its key (a pick as the page came up, an issue's Linked line), which may be in another state's list.
  const [asked, setAsked] = useState<string | undefined>(back ? (back.open ?? undefined) : pick);
  useEffect(() => {
    started = true;
    return () => keptWrite(sessionStorage, PLACE_KEY, null);
  }, []);
  useEffect(() => keptWrite(sessionStorage, PLACE_KEY, { on, open } satisfies Place), [on, open]);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Everything that is open, as last read: what waits for you is found in it, whatever the lists show now. It starts from what the rail's dot
  // was worked out from, so the page never says that nothing waits under a dot that says something does.
  const [kept] = useState(keptOpen);
  const [work, setWork] = useState<{ pr: InboxItem[]; issue: InboxItem[] }>(kept);
  // How the last read of everything open went; none yet while the first is on its way.
  const [workRead, setWorkRead] = useState<{ failed?: WorkRead["failed"] } | null>(null);
  const wholeReads = useRef(0);
  const every = useEngine((s) => scmSettings(s.settings).worklistRefresh);
  const settings = useEngine((s) => s.settings);
  const projects = useEngine((s) => s.projects);
  const read = useReadMarks();

  useEffect(() => {
    markInboxSeen();
  }, []);
  useEffect(() => {
    let live = true;
    const query = { state: shown, ...(project ? { projectId: project } : {}) };
    // Look again asks the hosts afresh; everything else may take the engine's last minute's lists.
    const fresh = lookFresh.current;
    lookFresh.current = false;
    // Only Look again's own press turns its arrow: a list read again in the background, or for another filter, says nothing.
    setLooking(fresh);
    const more = fresh ? { fresh } : {};
    // Issues are never merged: under Merged the list holds pull requests alone.
    const wantIssues = shown !== "merged";
    const whole = shown === "open" && !project;
    const nth = whole ? ++wholeReads.current : 0;
    Promise.allSettled([rpc("worklists.prs", { ...query, ...more }), wantIssues ? rpc("worklists.issues", { ...query, ...more }) : Promise.resolve({ items: [], unavailable: [], at: Date.now() } as WorklistResult<IssueItem>)])
      .then(([p, i]) => {
        // Taken even when the lists show something else by now: what waits for you is found in it all the same.
        if (whole && nth === wholeReads.current) {
          setWork((w) => ({ pr: p.status === "fulfilled" ? p.value.items.map(inboxPr) : w.pr, issue: i.status === "fulfilled" ? i.value.items.map(inboxIssue) : w.issue }));
          const bad = p.status === "rejected" ? p : i.status === "rejected" ? i : undefined;
          setWorkRead(bad ? { failed: { what: p.status === i.status ? "both" : p.status === "rejected" ? "pr" : "issue", why: bad.reason instanceof Error ? bad.reason.message : String(bad.reason) } } : {});
        }
        if (!live) return;
        if (p.status === "fulfilled") (setPrs(p.value), keepPrs(p.value.items, query));
        if (i.status === "fulfilled") (setIssues(i.value), wantIssues && keepIssues(i.value.items, query));
        const why = [p, i].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
        // One list failing still shows the other's rows; both failing says why in the list's place.
        setFailed(p.status === "rejected" && i.status === "rejected" && why ? (why.reason instanceof Error ? why.reason.message : String(why.reason)) : null);
        if (why && (p.status === "fulfilled" || i.status === "fulfilled")) fail(why.reason);
      })
      .finally(() => live && setLooking(false));
    return () => {
      live = false;
    };
  }, [shown, project, again]);
  // While the page is open it reads the lists again as often as Settings says (0: only when opened or Look again).
  useEffect(() => {
    if (!every) return;
    const t = window.setInterval(() => document.visibilityState === "visible" && setAgain((n) => n + 1), Math.max(30, every) * 1000);
    return () => window.clearInterval(t);
  }, [every]);
  // / or ⌘F puts the keyboard in the search field, unless something else that takes typing has it.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.("input, textarea, [contenteditable='true'], .xterm");
      if ((e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f" && !e.shiftKey)) {
        // The rows that wait have no search of their own.
        if (!field.current) return;
        e.preventDefault();
        field.current.focus();
        field.current.select();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const loaded = prs !== null && issues !== null;
  const all = useMemo(() => [...(prs?.items ?? []).map(inboxPr), ...(issues?.items ?? []).map(inboxIssue)], [prs, issues]);
  // GitHub and Linear as filters only when both bring something: the hosts you have on, as far as the lists show them. Issues alone: Linear has no pull requests.
  const sources = useMemo(() => {
    const has = new Set(all.map(sourceOf));
    if (issues?.unavailable.some((u) => u.projectId === "linear")) has.add("linear");
    const on: Source[] = [];
    if (has.has("github") && (hostOn(settings, "github") || trackerOn(settings, "github"))) on.push("github");
    if (has.has("linear") && trackerOn(settings, "linear")) on.push("linear");
    return on;
  }, [all, issues, settings]);
  const from = kind === "issue" && sources.length > 1 ? source : "";
  const search = useMemo(() => parseSearch(q), [q]);
  const matched = useMemo(() => all.filter((it) => (!from || sourceOf(it) === from) && inboxMatches(it, search)), [all, from, search]);
  const items = useMemo(() => matched.filter((i) => i.kind === kind), [matched, kind]);
  const groups = useMemo(() => groupInbox(items, sort), [items, sort]);
  // A pull request names its repository, and its project too where that project holds several (prWhere).
  const where = useMemo(() => prWhere(prs?.items ?? [], new Map(projects.map((p) => [p.id, p.name]))), [prs, projects]);
  // What the list shows, or one asked for (a linked pull request, a link) wherever it is: a row hidden by a kind, a search or a
  // source closes, as the old pages' did.
  const picked = items.find((it) => it.key === open) ?? (open === asked ? all.find((it) => it.key === open) : undefined) ?? null;
  // A row that no longer shows (another state, a project) closes its detail; one asked for may be merged or closed, out of
  // the open lists, so the page looks in every state for it first.
  useEffect(() => {
    if (!loaded) return;
    const next = missingPick(open, asked, shown, Boolean(picked));
    if (next === "all") setShown("all");
    else if (next === "close") setOpen(null);
  }, [loaded, picked === null, open]);
  // Opened is read: as it stands now, so a later change makes it unread again.
  useEffect(() => {
    if (picked) markRead([picked]);
  }, [picked?.key, picked?.updatedAt]);
  const clear = () => (setQ(""), field.current?.focus());
  const close = () => {
    const at = open;
    setOpen(null);
    // The keyboard goes back to the row it came from.
    if (at) window.setTimeout(() => list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(at)}"]`)?.focus({ preventScroll: true }));
  };
  const openKey = (key: string, tab: "pr" | "issue" = "pr") => (setOn(tab), setAsked(key), setOpen(key));
  // Merged from here: shown merged at once, then the lists are read again (the engine let go of its kept one).
  const merged = (p: PrItem) => {
    setPrs((d) => d && { ...d, items: d.items.map((x) => (x.projectId === p.projectId && x.number === p.number ? { ...x, state: "merged" as const } : x)) });
    setAgain((n) => n + 1);
  };
  const noun = kind === "pr" ? "pull request" : "issue";
  const nouns = kind === "pr" ? "pull requests" : "issues";
  const unavailable = [...(prs?.unavailable ?? []), ...(issues?.unavailable ?? []).filter((u) => !(prs?.unavailable ?? []).some((x) => x.projectId === u.projectId))];

  // What waits for you, from the engine's state, the open pull requests and issues, and the last time away.
  const threads = useEngine((s) => s.threads);
  const chats = useEngine((s) => s.chats);
  const bots = useEngine((s) => s.bots);
  const botTasks = useEngine((s) => s.botTasks);
  const botPlans = useEngine((s) => s.botPlans);
  const botTalks = useEngine((s) => s.botTalks);
  const botRoutines = useEngine((s) => s.botRoutines);
  const botGroups = useEngine((s) => s.botGroups);
  const away = useAwayRow();
  const there = useThere();
  const waits = useMemo(() => inboxRows({ threads, chats, bots, botTasks, botPlans, botTalks, botRoutines, botGroups, there }, { work: [...work.pr, ...work.issue], read, away }), [threads, chats, bots, botTasks, botPlans, botTalks, botRoutines, botGroups, there, work, read, away]);
  const counts = useMemo(() => tabCounts(waits), [waits]);
  const tabs = shownTabs(counts, { pr: work.pr.length > 0 || worthSaying(prs?.unavailable ?? []), issue: work.issue.length > 0 || worthSaying(issues?.unavailable ?? []) }, on);
  const shownWaits = useMemo(() => inTab(waits, on), [waits, on]);
  const none = noneSays(on, { whole: kept.whole, asking: !workRead || looking, failed: workRead?.failed });
  // Of everything open again, whatever the two lists were narrowed to.
  const lookAgain = () => ((lookFresh.current = true), setShown("open"), setProject(""), setAgain((n) => n + 1));
  const go = (t: InboxTab) => t !== on && (setOn(t), setOpen(null), setAsked(undefined));
  const unreadWaits = shownWaits.some((r) => !r.seen && r.tab !== "needs");
  const readWaits = () => (markWaitsRead(shownWaits), markRead(shownWaits.flatMap((r) => (r.item ? [r.item] : []))));

  return (
    <div className="lc-apppage lc-ibx" onKeyDown={(e) => pageKeys(e, Boolean(picked), close)}>
      <header className="lc-top lc-phead lc-ibx-head" data-drag>
        {!sidebar && <ShowSidebar onShow={onSidebar} />}
        <N.inbox size={16} className="lc-ibx-headmark" />
        <h1 className="lc-phead-t">Inbox</h1>
        {!listing && counts.all > 0 && <span className="lc-phead-n">{counts.all} new</span>}
        {kind === "issue" && listing && sources.length > 1 && (
          <span className="lc-ibx-srcs" role="group" aria-label="From">
            {sources.map((s) => (
              <button key={s} type="button" className="lc-ibx-src l-focus" aria-pressed={from === s} title={from === s ? "Show every host again" : `Only ${s === "github" ? "GitHub" : "Linear"}'s`} onClick={() => setSource(from === s ? "" : s)}>
                <ScmIcon id={s} size={14} />
                {s === "github" ? "GitHub" : "Linear"}
              </button>
            ))}
          </span>
        )}
        <span className="lc-grow" data-drag />
        <span className="lc-phead-end">
          {listing ? (
            <>
              <ChoiceChip label="Which ones" value={shown} choices={STATES} onPick={setShown} />
              <button type="button" className="lc-ib lc-wl-ib l-focus" aria-label={looking ? "Looking again" : "Look again"} title="Look again" disabled={looking} onClick={() => ((lookFresh.current = true), setAgain((n) => n + 1))}>
                <I.refresh size={16} className={looking ? "lc-wl-spin" : undefined} />
              </button>
              <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={!items.some((i) => isUnread(i, read))} onClick={() => markRead(items)}>
                <I.check size={14} />
                Mark all as read
              </button>
            </>
          ) : (
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={!unreadWaits} title="What asks you something still asks" onClick={readWaits}>
              <I.check size={14} />
              Mark all as read
            </button>
          )}
          <Pop label="More" menu align="end" triggerClass="lc-ib lc-wl-ib" trigger={<I.more size={16} />}>
            {(close) => (
              <>
                <Row title="Pull requests" icon={<I.pr size={16} />} on={on === "pr"} onPick={() => (close(), go("pr"))} />
                <Row title="Issues" icon={<I.issue size={16} />} on={on === "issue"} onPick={() => (close(), go("issue"))} />
              </>
            )}
          </Pop>
        </span>
      </header>
      <Tabs tabs={tabs} counts={counts} on={on} onTab={go} />
      {!listing ? (
        <div className="lc-iw" role="tabpanel" aria-label={TAB_NAME[on]}>
          <div className="lc-iw-in">
            {counts[on] === 0 &&
              (none.state === "failed" ? (
                <div className="lc-iw-none" role="status">
                  <p>
                    {none.words} {none.why}
                  </p>
                  <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={lookAgain}>
                    <I.refresh size={14} />
                    Look again
                  </button>
                </div>
              ) : (
                <p className={none.state === "asking" ? "lc-iw-none l-shimmer" : "lc-iw-none"} role={none.state === "asking" ? "status" : undefined}>
                  {none.words}
                </p>
              ))}
            {shownWaits.length > 0 && <WaitList key={on} rows={shownWaits} view={away?.view} onItem={(key, tab) => openKey(key, tab)} />}
          </div>
        </div>
      ) : (
      <div className="lc-ibx-body" role="tabpanel" aria-label={TAB_NAME[on]}>
        <div className="lc-ibx-list">
          <Toolbar field={field} q={q} onQ={setQ} placeholder="Search, or #42, label:bug, author:mara" project={project} onProject={setProject} sort={sort} sorts={INBOX_SORTS} onSort={setSort} filters={FILTERS} />
          <div ref={list} className="lc-wl-list" onKeyDown={listKeys}>
            {failed ? (
              <ListNote>{failed}</ListNote>
            ) : !loaded ? (
              <ListNote shimmer>Asking for your {nouns}</ListNote>
            ) : groups.length === 0 ? (
              <ListEmpty {...listEmptyWords({ noun, nouns, query: q, total: all.filter((i) => i.kind === kind).length, state: shown, project: Boolean(project), unread: unavailable.length > 0, from: kind === "pr" ? "Pull requests from your projects on GitHub show here." : "Issues from GitHub show here, and from Linear once you add its key in Settings › Source control." })} onClear={q.trim() ? clear : undefined} />
            ) : (
              groups.map((g) => (
                <section key={g.id} className="lc-wl-sec" aria-label={g.name}>
                  <GroupHead name={g.name} count={g.items.length} />
                  {g.items.map((it) => (
                    <InboxRow key={it.key} it={it} where={it.kind === "pr" ? where(it.pr) : undefined} on={it.key === open} unread={isUnread(it, read)} onOpen={() => (it.key === open ? close() : setOpen(it.key))} />
                  ))}
                </section>
              ))
            )}
            {loaded && <Unavailable list={unavailable} />}
          </div>
        </div>
        {picked ? (
          picked.kind === "pr" ? (
            <PrDetailColumn key={picked.key} pr={picked.pr} onMerged={merged} onOpened={() => ((lookFresh.current = true), setAgain((n) => n + 1))} />
          ) : (
            <IssueDetailColumn key={picked.key} issue={picked.issue} onPr={(projectId, n) => openKey(inboxPrKey(projectId, n))} />
          )
        ) : (
          <div className="lc-ibx-det lc-ibx-none">
            <p className="lc-quiet">{loaded && items.length ? "Pick one to read it here, and to answer it." : ""}</p>
          </div>
        )}
      </div>
      )}
    </div>
  );
}

/** The tabs over the list, on its column's edge: each with how many wait in it. ← and → move through them, as a tab list's do. */
function Tabs({ tabs, counts, on, onTab }: { tabs: InboxTab[]; counts: Record<InboxTab, number>; on: InboxTab; onTab: (t: InboxTab) => void }) {
  const move = (e: React.KeyboardEvent<HTMLElement>) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const to = step ? tabs[(tabs.indexOf(on) + step + tabs.length) % tabs.length] : e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[tabs.length - 1] : undefined;
    if (!to) return;
    e.preventDefault();
    onTab(to);
    e.currentTarget.querySelector<HTMLElement>(`[data-tab="${to}"]`)?.focus();
  };
  return (
    <div className="lc-iw-tabs lc-tabpills" role="tablist" aria-label="What waits for you" onKeyDown={move}>
      <TabPill name="inbox" value={on} />
      {tabs.map((t) => (
        <button key={t} type="button" role="tab" data-tab={t} aria-selected={t === on} tabIndex={t === on ? 0 : -1} className="lc-iw-tab l-focus" onClick={() => onTab(t)}>
          <span className="lc-iw-tn" data-n={TAB_NAME[t]}>{TAB_NAME[t]}</span>
          {counts[t] > 0 && <span className="l-num">{counts[t]}</span>}
        </button>
      ))}
    </div>
  );
}

/** A row: its host's logo, where it is with its age and the unread dot, its title, then its tags and labels. One button. */
function InboxRow({ it, where, on, unread, onOpen }: { it: InboxItem; where?: string; on: boolean; unread: boolean; onOpen: () => void }) {
  const title = it.kind === "pr" ? it.pr.title : it.issue.title;
  const labels = it.kind === "pr" ? it.pr.labels : it.issue.labels;
  const logo = it.kind === "pr" ? it.pr.host : it.issue.tracker;
  return (
    <button type="button" className="lc-ibx-row l-focus" data-pick data-key={it.key} data-on={on || undefined} aria-current={on || undefined} aria-label={`${unread ? "Unread. " : ""}${inboxWhere(it, where)}: ${title}`} onClick={onOpen}>
      <span className="lc-ibx-logo" data-host={logo}>
        <ScmIcon id={logo} size={16} />
      </span>
      <span className="lc-ibx-rbody">
        <span className="lc-ibx-where">
          <span className="lc-ibx-wt">{inboxWhere(it, where)}</span>
          <span className="lc-grow" />
          <span>{age(it.updatedAt)}</span>
          <i className="lc-ibx-dot" data-on={unread || undefined} aria-hidden />
        </span>
        <span className="lc-ibx-title">{title}</span>
        <span className="lc-ibx-tags">
          {inboxTags(it).map((t) =>
            t.tone === "merged" ? (
              <span key={t.text} className="lc-wl-tag" data-tone="merged">{t.text}</span>
            ) : t.tone === "neutral" && t.text.startsWith("+") ? (
              <span key={t.text} className="lc-badge lc-ibx-size" data-tone="neutral">{t.text}</span>
            ) : (
              <Tag key={t.text} tone={t.tone}>{t.text}</Tag>
            ),
          )}
          {labels.map((l) => (
            <Label key={l.name} name={l.name} color={l.color} />
          ))}
        </span>
      </span>
    </button>
  );
}

/** Each fact's lead mark, from the app's icons. */
const FACT_MARK: Record<NonNullable<FactSaid["mark"]>, React.ReactNode> = { pr: <I.pr size={12} />, passed: <I.checkPassed size={12} />, failed: <I.checkFailed size={12} />, running: <I.clock size={12} />, review: <I.eye size={12} />, fork: <I.fork size={12} />, clock: <I.clock size={12} />, issue: <I.issue size={12} />, you: null };
/** A detail's facts as the Overview draws them: a change's counts in their green and red after its words. */
const factsOf = (said: FactSaid[]): OverFact[] =>
  said.map((f) => ({
    name: f.name,
    tone: f.tone,
    mark: f.mark ? FACT_MARK[f.mark] : undefined,
    word:
      f.add !== undefined ? (
        <>
          {f.word}{" "}
          <span className="lc-wl-diff">
            <span data-s="add">+{f.add}</span> <span data-s="del">−{f.del}</span>
          </span>
        </>
      ) : (
        f.word
      ),
  }));

/** A pull request's or issue's comments, read as it opens and again after you post one (`again`). */
function useComments(t: { projectId: string; kind: "pr" | "issue"; key: string }, again: number) {
  const [c, setC] = useState<WorkComments | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    void rpc("worklists.comments", t).then(
      (r) => live && setC(r),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [t.projectId, t.kind, t.key, again]);
  return { comments: c, failed };
}

/** Comments (N) as a card: the latest in it, or why they couldn't be read, and All on GitHub in its head. */
function CommentsPart({ comments, failed, url, host }: { comments: WorkComments | null; failed: boolean; url: string; host: string }) {
  const mark = <I.comment size={14} />;
  if (failed) return (<OverCard label="Comments" className="lc-ibx-card" mark={mark} title="Comments"><p className="lc-ibx-card-say">Couldn't read the comments. <button type="button" className="lc-wl-link l-focus" onClick={() => bridge.openExternal(url)}>Read them on {host}</button></p></OverCard>);
  if (!comments) return (<OverCard label="Comments" className="lc-ibx-card" mark={mark} title="Comments"><p className="lc-ibx-card-say l-shimmer">Reading the comments</p></OverCard>);
  const last = comments.latest[0];
  return (
    <OverCard label="Comments" className="lc-ibx-card" mark={mark} title={<>Comments ({comments.count}{comments.more ? "+" : ""})</>} end={comments.count > 1 ? <button type="button" className="lc-wl-link l-focus" onClick={() => bridge.openExternal(url)}>All on {host}</button> : undefined}>
      {last ? (
        <div className="lc-ibx-comment">
          <Who name={last.author} small />
          <span className="lc-quiet">{since(last.at)}</span>
          <GhWords text={last.body} none="No words." />
        </div>
      ) : (
        <p className="lc-ibx-card-say">No comments yet.</p>
      )}
    </OverCard>
  );
}

/** The detail's top line: where it lives ("owner/repo ↗", pressed its page opens; its number is the head's), then the row's buttons and ···. */
function DetailTop({ label, url, host, children, menu }: { label: string; url: string; host: string; children?: React.ReactNode; menu: (close: () => void) => React.ReactNode }) {
  return (
    <div className="lc-ibx-dtop">
      <button type="button" className="lc-ibx-repo l-focus" title={`Open on ${host}`} onClick={() => bridge.openExternal(url)}>
        <span className="lc-mono">{label}</span>
        <I.external size={13} />
      </button>
      <span className="lc-grow" />
      {children}
      <Pop label="More" menu align="end" triggerClass="lc-ib lc-wl-ib" trigger={<I.more size={16} />}>
        {menu}
      </Pop>
    </div>
  );
}

const METHOD_WORD: Record<"squash" | "merge" | "rebase", string> = { squash: "Squash and merge", merge: "Merge", rebase: "Rebase and merge" };
/** The same in the menu of other ways: one word, and what becomes of its commits at the row's end. */
const METHOD_ROW: Record<"squash" | "merge" | "rebase", { name: string; end: string; note: string }> = { squash: { name: "Squash", end: "As one", note: "Its commits as one" }, merge: { name: "Merge", end: "A commit", note: "With a merge commit" }, rebase: { name: "Rebase", end: "On top", note: "Its commits on top of the base" } };

function PrDetailColumn({ pr, onMerged, onOpened }: { pr: PrItem; onMerged: (pr: PrItem) => void; /** A pull request was opened from here: the list reads again. */ onOpened: () => void }) {
  const [full, setFull] = useState<PrDetail | null>(null);
  // Its details couldn't be read (gh offline, signed out): Files says so rather than reading for ever.
  const [fullFailed, setFullFailed] = useState(false);
  const [checks, setChecks] = useState<PrCheck[] | null>(null);
  const [checksFailed, setChecksFailed] = useState<string | null>(null);
  const [tab, setTab] = useState<"summary" | "files">("summary");
  const [allFiles, setAllFiles] = useState(false);
  const [starting, setStarting] = useState(false);
  // Merging, or merged from here: Merge can't be pressed twice, nor come back if gh's next list is a moment behind.
  const [merging, setMerging] = useState<"no" | "now" | "done">("no");
  const [said, setSaid] = useState(0);
  const method = useEngine((s) => scmSettings(s.settings).mergeMethod);
  // The Demo's pull requests live in its Sample project, and what you write on them is posted nowhere (postsWhere).
  const demo = useEngine((s) => s.projects.some((p) => p.id === pr.projectId && isSampleProject(p)));
  const target = useMemo(() => ({ kind: "pr" as const, projectId: pr.projectId, number: pr.number }), [pr.projectId, pr.number]);
  const scan = useScanStatus(target);
  const { comments, failed } = useComments({ projectId: pr.projectId, kind: "pr", key: `#${pr.number}` }, said);
  useEffect(() => {
    let live = true;
    void rpc("worklists.pr", { projectId: pr.projectId, number: pr.number }).then(
      (d) => live && (setFull(d), setFullFailed(false)),
      () => live && setFullFailed(true),
    );
    void rpc("worklists.checks", { projectId: pr.projectId, number: pr.number }).then(
      (r) => live && (setChecks(r.checks), setChecksFailed(null)),
      (e) => live && setChecksFailed(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [pr.projectId, pr.number, pr.updatedAt]);
  const files = full?.fileList ?? [];
  const host = HOST_NAME[pr.host] ?? "GitHub";
  const start = (brief?: string) => {
    setStarting(true);
    sessionOnPr(full ?? pr, brief)
      .catch(fail)
      .finally(() => setStarting(false));
  };
  const fix = (check: string) => {
    setStarting(true);
    rpc("worklists.checkLog", { projectId: pr.projectId, number: pr.number, check })
      .then((r) => r.log, () => "")
      .then((log) => sessionOnPr(full ?? pr, fixBrief(full ?? pr, check, log)))
      .catch(fail)
      .finally(() => setStarting(false));
  };
  const merge = (how: "squash" | "merge" | "rebase") => {
    if (merging !== "no") return;
    setMerging("now");
    void rpc("pr.merge", { projectId: pr.projectId, number: pr.number, method: how }).then(
      () => {
        setMerging("done");
        toast(`Merged #${pr.number}`, { description: pr.title });
        onMerged(pr);
      },
      (e) => {
        setMerging("no");
        fail(e);
      },
    );
  };
  const mergeable = (pr.state === "open" || pr.state === "draft") && merging !== "done";
  const others = (["squash", "merge", "rebase"] as const).filter((m) => m !== method);
  const ordered = checks ? checksInOrder(checks) : [];
  // A row's id starts with its place in the list (checksOfInbox).
  const checkAt = (k: { id: string }) => ordered[Number(k.id.split(":")[0])];
  return (
    <section className="lc-ibx-det" aria-label={`Pull request #${pr.number}`}>
      <div className="lc-ibx-dscroll">
        <DetailTop
          label={repoOf(pr.url) ?? pr.project}
          url={pr.url}
          host={host}
          menu={(close) => (
            <>
              <Row title="Copy the link" icon={<I.link size={14} />} onPick={() => (close(), copyLink(pr.url))} />
              <Row title={`Open on ${host}`} icon={<I.external size={14} />} onPick={() => (close(), bridge.openExternal(pr.url))} />
              {pr.threadId && <Row title="Open its session" note="The session this pull request came from" icon={<N.session size={14} />} onPick={() => (close(), openSession(pr.threadId!))} />}
            </>
          )}
        >
          <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={starting} title="A worktree of its own on the branch, in a new session" onClick={() => start()}>
            <I.branch size={14} />
            Check out
          </button>
          {mergeable && (
            <span className="lc-ibx-split">
              {merging === "now" ? (
                <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled>
                  <I.merge size={14} />
                  Merging
                </button>
              ) : (
                <MergeButton n={pr.number} word={METHOD_WORD[method]} onConfirm={() => merge(method)} />
              )}
              <Pop label="Other ways to merge" menu align="end" disabled={merging !== "no"} triggerClass="lc-btn lc-ibx-split-more" triggerAttrs={{ "data-kind": "plain", "data-size": "sm" }} trigger={<I.chevD size={12} />}>
                {(close) => (
                  <>
                    {others.map((m) => (
                      <ConfirmRow key={m} title={METHOD_ROW[m].name} end={METHOD_ROW[m].end} note={METHOD_ROW[m].note} sure={`${METHOD_WORD[m]} #${pr.number} now`} icon={<I.merge size={16} />} onConfirm={() => (close(), merge(m))} />
                    ))}
                    <MenuFoot>The usual way is set in Settings, Projects and git</MenuFoot>
                  </>
                )}
              </Pop>
            </span>
          )}
        </DetailTop>
        {/* The head and facts are the panel's Overview's (PrOver.tsx): the size, checks and branch are said there once. */}
        <OverHead title={pr.title} number={`#${pr.number}`} tone={pr.state === "open" ? "ok" : pr.state === "merged" ? "merged" : pr.state === "closed" ? "danger" : undefined} way={{ base: pr.base, branch: pr.branch }} by={pr.author} extra={pr.threadId ? <span className="lc-pov-by">from a session</span> : undefined} />
        <OverFacts facts={factsOf(inboxPrFacts(pr, { when: since(pr.updatedAt), fork: full?.isCrossRepository }))} />
        <div className="lc-ibx-tabs">
          <Segmented size="sm" aria-label="Summary or files" value={tab} onValueChange={setTab} options={[{ value: "summary", label: "Summary" }, { value: "files", label: "Files", count: pr.files }]} />
        </div>
        {tab === "files" ? (
          !full && fullFailed ? (
            <p className="lc-wl-prose lc-quiet">
              Couldn't read what it changes.{" "}
              <button type="button" className="lc-wl-link l-focus" onClick={() => bridge.openExternal(pr.url)}>
                See its files on {host}
              </button>
            </p>
          ) : !full ? (
            <p className="lc-wl-prose lc-quiet l-shimmer">Reading what it changes</p>
          ) : (
            <div className="lc-wl-files lc-ibx-files">
              {files.slice(0, FILES_SHOWN).map((f) => <ChangedFile key={f.path} f={f} />)}
              <Unfold open={allFiles && files.length > FILES_SHOWN}>{files.slice(FILES_SHOWN).map((f) => <ChangedFile key={f.path} f={f} />)}</Unfold>
              {!allFiles && files.length > FILES_SHOWN && (
                <button type="button" className="lc-wl-link l-focus" onClick={() => setAllFiles(true)}>
                  {plural(files.length - FILES_SHOWN, "more file")}
                </button>
              )}
              {files.length === 0 && <p className="lc-wl-prose lc-quiet">No files listed.</p>}
            </div>
          )
        ) : (
          <>
            <div className="lc-ibx-read">
              <Body text={full?.body ?? pr.body} />
            </div>
            {checksFailed ? (
              <OverCard label="Checks" className="lc-ibx-card" title="Checks"><p className="lc-ibx-card-say">{checksFailed}</p></OverCard>
            ) : !checks ? (
              <OverCard label="Checks" className="lc-ibx-card" title="Checks"><p className="lc-ibx-card-say l-shimmer">Reading its checks</p></OverCard>
            ) : ordered.length === 0 ? (
              <OverCard label="Checks" className="lc-ibx-card" title="Checks"><p className="lc-ibx-card-say">No checks reported.</p></OverCard>
            ) : (
              <ChecksCard
                checks={checksOfInbox(ordered, (c) => checkSaid(c))}
                title="Checks"
                headEnd={mergeable && <RunOnInstabox key={pr.projectId} projectId={pr.projectId} onMoved={onOpened} />}
                onOpen={(k) => k.url && bridge.openExternal(k.url)}
                end={(k) => (
                  <span className="lc-ibx-ck-end">
                    <span className="lc-ibx-ck-t">{stuckSaid(checkAt(k)) ?? k.detail}</span>
                    {stuckSaid(checkAt(k)) && (
                      <button type="button" className="lc-btn" data-kind="plain" data-size="sm" title="Instabox’s CI page says why it waits" onClick={() => bridge.openExternal(INSTABOX_HOME)}>
                        See why
                      </button>
                    )}
                    {k.state === "failed" && pr.state !== "merged" && pr.state !== "closed" && (
                      <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={starting} title="A session on its branch, told what failed and the end of its log" onClick={() => fix(checkAt(k).name)}>
                        Fix in a session
                        <Tag tone="new">New</Tag>
                      </button>
                    )}
                  </span>
                )}
              />
            )}
            <OverCard label="Liner Security" className="lc-ibx-card" mark={<I.shield size={14} />} title="Liner Security" end={<ScanChip verb="Check" target={target} />}>
              <p className="lc-ibx-card-say">{scan ? <SecurityLine s={scan} /> : "Not checked yet"}</p>
            </OverCard>
            <CommentsPart comments={comments} failed={failed} url={pr.url} host={host} />
          </>
        )}
      </div>
      <AnswerBox
        draftKey={`pr:${pr.projectId}#${pr.number}`}
        pr
        host={host}
        via="through gh"
        demo={demo}
        agentWord="Review with an agent"
        agentNote="A session on its branch reads it and tells you how it stands"
        starting={starting}
        onAgent={() => start(prBrief(full ?? pr))}
        onComment={(body) => rpc("worklists.comment", { projectId: pr.projectId, kind: "pr", key: `#${pr.number}`, body }).then(() => setSaid((n) => n + 1))}
        onReview={(event, body) => rpc("worklists.review", { projectId: pr.projectId, number: pr.number, event, body }).then(() => setSaid((n) => n + 1))}
        canReview={pr.state === "open" || pr.state === "draft"}
        mine={pr.mine}
      />
    </section>
  );
}

/** One file a pull request changes: its folder in grey, its name, and its lines. */
function ChangedFile({ f }: { f: { path: string; additions: number; deletions: number } }) {
  const p = splitPath(f.path);
  return (
    <div className="lc-wl-file" title={f.path}>
      <span className="lc-wl-file-p">
        <span className="lc-wl-file-d">{p.dir}</span>
        {p.name}
      </span>
      <span className="lc-grow" />
      {f.additions > 0 && <span className="lc-wl-diff"><span data-s="add">+{f.additions}</span></span>}
      {f.deletions > 0 && <span className="lc-wl-diff"><span data-s="del">−{f.deletions}</span></span>}
    </div>
  );
}

/** The main merge button: the merge Settings › Source control picks, asked twice so one press never merges, and a double-click only asks (confirm.ts CONFIRM_SETTLE). */
function MergeButton({ n, word, onConfirm }: { n: number; word: string; onConfirm: () => void }) {
  const c = useConfirm();
  return (
    <button type="button" className="lc-btn lc-ibx-split-main" data-kind={c.asked ? "danger" : "plain"} data-size="sm" onBlur={c.reset} onClick={() => c.press(onConfirm)}>
      <I.merge size={14} />
      <AskWords asked={c.asked}>{c.asked ? `Merge #${n} now?` : word}</AskWords>
    </button>
  );
}

function IssueDetailColumn({ issue, onPr }: { issue: IssueItem; onPr: (projectId: string, n: number) => void }) {
  const [full, setFull] = useState<IssueItem | null>(null);
  const [starting, setStarting] = useState(false);
  const [said, setSaid] = useState(0);
  const target = useMemo(() => ({ kind: "issue" as const, projectId: issue.projectId, key: issue.key }), [issue.projectId, issue.key]);
  const allProjects = useEngine((s) => s.projects);
  const projects = useMemo(() => listedProjects(allProjects), [allProjects]);
  const demo = allProjects.some((p) => p.id === issue.projectId && isSampleProject(p));
  const ids = projects.map((p) => p.id);
  const checkable = canCheckIssue(issue, ids);
  // Its own project, or none (a Linear issue): then Start a session on it asks which of yours.
  const own = issueProject(issue, ids);
  const scan = useScanStatus(checkable ? target : null);
  const finds = useFindings(scan?.state === "done" ? scan.scanId : undefined);
  const { comments, failed } = useComments({ projectId: issue.projectId, kind: "issue", key: issue.key }, said);
  useEffect(() => {
    let live = true;
    void rpc("worklists.issue", { projectId: issue.projectId, key: issue.key }).then(
      (d) => live && setFull(d),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [issue.projectId, issue.key, issue.updatedAt]);
  const it = full ?? issue;
  // The linked pull requests' titles: from the open list Inbox last read, else read once here (every state, this project).
  const [titles, setTitles] = useState<Map<number, string>>(new Map());
  const linked = (it.linkedPrs ?? []).join(",");
  useEffect(() => {
    const ns = (it.linkedPrs ?? []).filter((n) => !knownPrTitle(issue.projectId, n));
    if (!ns.length) return;
    let live = true;
    void rpc("worklists.prs", { projectId: issue.projectId, state: "all" }).then(
      (r) => live && setTitles(new Map(r.items.filter((p) => ns.includes(p.number)).map((p) => [p.number, p.title] as const))),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [issue.projectId, linked]);
  const prTitle = (n: number) => knownPrTitle(issue.projectId, n) ?? titles.get(n);
  const linear = issue.tracker === "linear";
  const host = linear ? "Linear" : "GitHub";
  const start = (projectId: string) => {
    setStarting(true);
    sessionOnIssue(it, issueBrief(it), projectId)
      .catch(fail)
      .finally(() => setStarting(false));
  };
  const checked = scan?.state === "done" ? summaryWords(scan, "issue") : null;
  return (
    <section className="lc-ibx-det" aria-label={`Issue ${issue.key}`}>
      <div className="lc-ibx-dscroll">
        <DetailTop
          label={linear ? issue.project : (repoOf(issue.url) ?? issue.project)}
          url={issue.url}
          host={host}
          menu={(close) => (
            <>
              <Row title="Copy the link" icon={<I.link size={14} />} onPick={() => (close(), copyLink(issue.url))} />
              <Row title={`Open on ${host}`} note="Labels, who it's assigned to and closing it are there" icon={<I.external size={14} />} onPick={() => (close(), bridge.openExternal(issue.url))} />
            </>
          )}
        />
        {/* The pull request's Overview shape (PrOver.tsx): "#48 by kai" where a pull request has its branches, then the facts. */}
        <OverHead title={issue.title} number={issue.key} mark={<I.issue size={12} />} tone={issue.state === "closed" ? "merged" : "ok"} by={issue.author} />
        <OverFacts
          facts={[
            ...factsOf(inboxIssueFacts(issue, { when: since(issue.updatedAt) })),
            ...(issue.labels.length
              ? [{ name: "Labels", word: "", chips: <span className="lc-wl-lbls lc-ibx-fact-lbls">{issue.labels.map((l) => <Label key={l.name} name={l.name} color={l.color} />)}</span> }]
              : []),
            ...((it.linkedPrs ?? []).length
              ? [
                  {
                    name: (it.linkedPrs ?? []).length > 1 ? "Pull requests" : "Pull request",
                    word: "",
                    chips: (
                      <span className="lc-ibx-fact-prs">
                        {(it.linkedPrs ?? []).map((n) => (
                          <button key={n} type="button" className="lc-btn lc-ibx-prchip" data-kind="plain" data-size="sm" title={prTitle(n) ? `Open #${n} here: ${prTitle(n)}` : `Open #${n} here`} onClick={() => onPr(issue.projectId, n)}>
                            <I.pr size={12} />#{n}
                            {prTitle(n) && <span className="lc-wl-linked-t">{prTitle(n)}</span>}
                          </button>
                        ))}
                      </span>
                    ),
                  },
                ]
              : []),
          ]}
        />
        <div className="lc-ibx-read">
          <Body text={it.body} />
        </div>
        {checkable && (
          <OverCard
            label="Liner Security"
            className="lc-ibx-card"
            mark={<I.shield size={14} />}
            title="Liner Security"
            end={
              scan && scan.state !== "running" ? (
                <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => void rpc("security.scanTarget", { target }).catch(fail)}>
                  Check again
                </button>
              ) : (
                <ScanChip verb="Check" target={target} />
              )
            }
          >
            <p className="lc-ibx-card-say">{!scan ? "Not checked yet" : scan.state === "running" ? "Checking it against the code" : checked ? `Checked against the code: ${checked.words}` : <SecurityLine s={scan} />}</p>
            {scan?.state === "done" && scan.lead && <p className="lc-wl-prose lc-ibx-lead">{scan.lead}</p>}
            {finds.map((f) => (
              <FindingRow key={f.id} f={f} />
            ))}
          </OverCard>
        )}
        <CommentsPart comments={comments} failed={failed} url={issue.url} host={host} />
      </div>
      <AnswerBox
        draftKey={`issue:${issue.projectId}#${issue.key}`}
        host={host}
        via={linear ? "through your Linear key" : "through gh"}
        demo={demo}
        agentWord="Start a session on it"
        agentNote="A session in your project, with the issue as its brief"
        starting={starting}
        onAgent={own ? () => start(own) : undefined}
        pickProject={!own && projects.length > 0 ? { projects, onPick: start } : undefined}
        onComment={(body) => rpc("worklists.comment", { projectId: issue.projectId, kind: "issue", key: issue.key, body }).then(() => setSaid((n) => n + 1))}
      />
    </section>
  );
}

/**
  The answer box at the detail's foot (board Main): Comment, and Review for a pull request, a field for your words, then
  the agent's way in (Review with an agent, Start a session on it) and what posts: Request changes and Approve while
  reviewing, else Comment. ⌘Enter posts a comment; while reviewing it does nothing, so a review is always a press of
  Approve or Request changes, never a keystroke that approves whatever you wrote. It says where it posts and as whom. It carries
  lc-wl-dfoot so the scans' dock stands above it (security/ScanDock.tsx).
*/
function AnswerBox({ draftKey, pr, host, via, demo, agentWord, agentNote, starting, onAgent, pickProject, onComment, onReview, canReview, mine }: {
  draftKey: string;
  pr?: boolean;
  host: string;
  via: string;
  /** The Demo's Sample project: what you write stays in the detail, posted nowhere (postsWhere). */
  demo?: boolean;
  agentWord: string;
  agentNote: string;
  starting: boolean;
  onAgent?: () => void;
  pickProject?: { projects: { id: string; name: string }[]; onPick: (id: string) => void };
  onComment: (body: string) => Promise<unknown>;
  onReview?: (event: ReviewEvent, body: string) => Promise<unknown>;
  canReview?: boolean;
  mine?: boolean;
}) {
  const reviewable = Boolean(pr && onReview && canReview);
  const [mode, setMode] = useState<"comment" | "review">(reviewable && !mine ? "review" : "comment");
  const [text, setText] = useState(() => draftOf(answerKey(draftKey)));
  const [posting, setPosting] = useState<"" | ReviewEvent>("");
  const where = postsWhere(host, via, demo);
  const box = useRef<HTMLTextAreaElement>(null);
  const write = (v: string) => (setText(v), keepDraft(answerKey(draftKey), v));
  const has = text.trim().length > 0;
  const post = (event: "" | ReviewEvent) => {
    if (posting) return;
    if (event !== "approve" && !has) return void box.current?.focus();
    setPosting(event || "comment");
    const sent = event ? onReview!(event, text) : onComment(text);
    sent
      .then(() => {
        write("");
        toast(event === "approve" ? "Approved" : event === "request-changes" ? "Asked for changes" : "Comment posted", { description: where.posted });
      })
      .catch(fail)
      .finally(() => setPosting(""));
  };
  const reviewing = reviewable && mode === "review";
  return (
    <div className="lc-wl-dfoot lc-ibx-ans">
      <div className="lc-ibx-ans-top">
        {reviewable ? (
          <Segmented size="sm" aria-label="Comment or review" value={mode} onValueChange={setMode} options={[{ value: "comment", label: "Comment" }, { value: "review", label: "Review" }]} />
        ) : (
          <span className="lc-ibx-ans-one">Comment</span>
        )}
        <span className="lc-grow" />
        <span className="lc-ibx-ans-via">{where.via}</span>
      </div>
      <textarea
        ref={box}
        className="lc-ibx-ans-t"
        value={text}
        rows={2}
        placeholder={reviewing ? "What you think of it, or leave it empty to approve" : "Write a comment"}
        aria-label={reviewing ? "Your review" : "Your comment"}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            // Reviewing, the verdict is a button's: a keystroke mustn't settle it for words that may ask for changes.
            if (!reviewing) post("");
          }
          // Escape here leaves the field rather than closing the detail with your words in it.
          if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), e.currentTarget.blur());
        }}
      />
      <div className="lc-ibx-ans-foot">
        {onAgent ? (
          <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" disabled={starting} title={agentNote} onClick={onAgent}>
            <I.sparkle size={14} />
            {agentWord}
          </button>
        ) : (
          pickProject && (
            <Pop label={`${agentWord}: which project`} menu side="top" align="start" disabled={starting} triggerClass="lc-btn" triggerAttrs={{ "data-kind": "ghost", "data-size": "sm" }} trigger={<><I.sparkle size={14} />{agentWord}<I.chevD size={12} /></>}>
              {(close) => (
                <>
                  {pickProject.projects.map((p) => (
                    <Row key={p.id} title={p.name} icon={<ProjectRowMark id={p.id} name={p.name} />} onPick={() => (close(), pickProject.onPick(p.id))} />
                  ))}
                </>
              )}
            </Pop>
          )
        )}
        <span className="lc-grow" />
        {reviewing ? (
          <>
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={Boolean(posting) || !has || mine} title={mine ? "Your own pull request can't have changes asked of it by you" : has ? undefined : "Say what to change first"} onClick={() => post("request-changes")}>
              Request changes
            </button>
            <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={Boolean(posting) || mine} title={mine ? "Your own pull request can't be approved by you" : "Approve it, with your words if you wrote any"} onClick={() => post("approve")}>
              {posting === "approve" ? "Approving" : "Approve"}
            </button>
          </>
        ) : (
          <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={Boolean(posting) || !has} onClick={() => post("")}>
            {posting ? "Posting" : COMMENT_IT}
          </button>
        )}
      </div>
    </div>
  );
}
