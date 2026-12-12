/*
  Inbox (board Main, idea A, approved 2026-12-11): the Pull requests and Issues pages in one, from the tray at the sidebar's
  foot or ⌘K. The head: Inbox, All · Pull requests · Issues with their counts, GitHub and Linear when both bring something,
  which ones (Open, Merged, Closed, All), Look again and Mark all as read. Beside it the list: the search field (words,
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
import { hostOn, scmSettings, trackerOn } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { openSession } from "./Addon";
import { bridge } from "./bridge";
import { rpc, useEngine } from "./engine";
import { I, N } from "./icons";
import { isSampleProject, listedProjects, plural, since } from "./model";
import { ScmIcon } from "./scm-icons";
import { ConfirmRow, Pop, Row, Sep, ShowSidebar, Tag } from "./ui";
import { ScanChip, summaryWords } from "./security/ScanChip";
import { age, canCheckIssue, checkSaid, checksInOrder, checksSaid, fixBrief, groupInbox, inboxIssue, inboxMatches, inboxPr, inboxPrKey, inboxTags, inboxWhere, INBOX_SORTS, isUnread, issueBrief, issueProject, listEmptyWords, missingPick, parseSearch, postsWhere, prBrief, prWhere, repoOf, splitPath, type InboxItem, type InboxSort } from "./worklists-logic";
import { keepIssues, keepPrs, knownPrTitle, markInboxSeen, markRead, useReadMarks } from "./worklists-store";
import { Body, ChoiceChip, copyLink, FindingRow, GroupHead, Label, ListEmpty, ListNote, listKeys, pageKeys, SecurityLine, sessionOnIssue, sessionOnPr, Toolbar, Unavailable, useFindings, useScanStatus, Who, type Choice } from "./worklists-parts";
import "./inbox.css";

type Kind = "all" | "pr" | "issue";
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
/** What you wrote in the answer box, by row, while the window lives: another row picked and back keeps it. */
const drafts = new Map<string, string>();

/** `pick`: a row to open as the page comes up (an Inbox key, "pr:<project>#131"); `tab`: the kind it opens on. */
export function Inbox({ sidebar, onSidebar, pick, tab }: { sidebar: boolean; onSidebar: () => void; pick?: string; tab?: "pr" | "issue" }) {
  const [kind, setKind] = useState<Kind>(tab ?? "all");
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
  const [open, setOpen] = useState<string | null>(pick ?? null);
  // A row asked for by its key (a pick as the page came up, an issue's Linked line), which may be in another state's list.
  const [asked, setAsked] = useState<string | undefined>(pick);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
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
    Promise.allSettled([rpc("worklists.prs", { ...query, ...more }), wantIssues ? rpc("worklists.issues", { ...query, ...more }) : Promise.resolve({ items: [], unavailable: [], at: Date.now() } as WorklistResult<IssueItem>)])
      .then(([p, i]) => {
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
        e.preventDefault();
        field.current?.focus();
        field.current?.select();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const loaded = prs !== null && issues !== null;
  const all = useMemo(() => [...(prs?.items ?? []).map(inboxPr), ...(issues?.items ?? []).map(inboxIssue)], [prs, issues]);
  // GitHub and Linear as filters only when both bring something: the hosts you have on, as far as the lists show them.
  const sources = useMemo(() => {
    const has = new Set(all.map(sourceOf));
    if (issues?.unavailable.some((u) => u.projectId === "linear")) has.add("linear");
    const on: Source[] = [];
    if (has.has("github") && (hostOn(settings, "github") || trackerOn(settings, "github"))) on.push("github");
    if (has.has("linear") && trackerOn(settings, "linear")) on.push("linear");
    return on;
  }, [all, issues, settings]);
  const from = sources.length > 1 ? source : "";
  const search = useMemo(() => parseSearch(q), [q]);
  const matched = useMemo(() => all.filter((it) => (!from || sourceOf(it) === from) && inboxMatches(it, search)), [all, from, search]);
  const counts = { all: matched.length, pr: matched.filter((i) => i.kind === "pr").length, issue: matched.filter((i) => i.kind === "issue").length };
  const items = useMemo(() => matched.filter((i) => kind === "all" || i.kind === kind), [matched, kind]);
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
  const openKey = (key: string) => (setAsked(key), setOpen(key));
  // Merged from here: shown merged at once, then the lists are read again (the engine let go of its kept one).
  const merged = (p: PrItem) => {
    setPrs((d) => d && { ...d, items: d.items.map((x) => (x.projectId === p.projectId && x.number === p.number ? { ...x, state: "merged" as const } : x)) });
    setAgain((n) => n + 1);
  };
  const noun = kind === "pr" ? "pull request" : kind === "issue" ? "issue" : "pull request or issue";
  const nouns = kind === "pr" ? "pull requests" : kind === "issue" ? "issues" : "pull requests or issues";
  const unavailable = [...(prs?.unavailable ?? []), ...(issues?.unavailable ?? []).filter((u) => !(prs?.unavailable ?? []).some((x) => x.projectId === u.projectId))];

  return (
    <div className="lc-apppage lc-ibx" onKeyDown={(e) => pageKeys(e, Boolean(picked), close)}>
      <header className="lc-top lc-phead lc-ibx-head" data-drag>
        {!sidebar && <ShowSidebar onShow={onSidebar} />}
        <N.inbox size={16} className="lc-ibx-headmark" />
        <h1 className="lc-phead-t">Inbox</h1>
        <Segmented
          size="sm"
          aria-label="Which kind"
          value={kind}
          onValueChange={setKind}
          options={[
            { value: "all", label: "All", count: loaded ? counts.all : undefined },
            { value: "pr", label: "Pull requests", count: loaded ? counts.pr : undefined },
            { value: "issue", label: "Issues", count: loaded ? counts.issue : undefined },
          ]}
        />
        {sources.length > 1 && (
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
          <ChoiceChip label="Which ones" value={shown} choices={STATES} onPick={setShown} width={180} />
          <button type="button" className="lc-ib lc-wl-ib l-focus" aria-label={looking ? "Looking again" : "Look again"} title="Look again" disabled={looking} onClick={() => ((lookFresh.current = true), setAgain((n) => n + 1))}>
            <I.refresh size={16} className={looking ? "lc-wl-spin" : undefined} />
          </button>
          <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={!items.some((i) => isUnread(i, read))} onClick={() => markRead(items)}>
            <I.check size={14} />
            Mark all as read
          </button>
        </span>
      </header>
      <div className="lc-ibx-body">
        <div className="lc-ibx-list">
          <Toolbar field={field} q={q} onQ={setQ} placeholder="Search, or #42, label:bug, author:mara" project={project} onProject={setProject} sort={sort} sorts={INBOX_SORTS} onSort={setSort} filters={FILTERS} />
          <div ref={list} className="lc-wl-list" onKeyDown={listKeys}>
            {failed ? (
              <ListNote>{failed}</ListNote>
            ) : !loaded ? (
              <ListNote shimmer>Asking for your pull requests and issues</ListNote>
            ) : groups.length === 0 ? (
              <ListEmpty {...listEmptyWords({ noun, nouns, query: q, total: all.filter((i) => kind === "all" || i.kind === kind).length, state: shown, project: Boolean(project), unread: unavailable.length > 0, from: "Pull requests from your projects on GitHub show here, and issues from GitHub and from Linear once you add its key in Settings › Source control." })} onClear={q.trim() ? clear : undefined} />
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
            <PrDetailColumn key={picked.key} pr={picked.pr} onMerged={merged} />
          ) : (
            <IssueDetailColumn key={picked.key} issue={picked.issue} onPr={(projectId, n) => openKey(inboxPrKey(projectId, n))} />
          )
        ) : (
          <div className="lc-ibx-det lc-ibx-none">
            <p className="lc-quiet">{loaded && all.length ? "Pick one to read it here, and to answer it." : ""}</p>
          </div>
        )}
      </div>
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

/** A section's small heading in the detail: Description, Checks, Liner Security, Comments (2). */
const Sec = ({ children, end }: { children: React.ReactNode; end?: React.ReactNode }) => (
  <div className="lc-ibx-sec">
    <span>{children}</span>
    {end}
  </div>
);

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

/** Comments (N) and the latest, or why they couldn't be read. */
function CommentsPart({ comments, failed, url, host }: { comments: WorkComments | null; failed: boolean; url: string; host: string }) {
  if (failed) return (<><Sec>Comments</Sec><p className="lc-wl-prose lc-quiet">Couldn't read the comments. <button type="button" className="lc-wl-link l-focus" onClick={() => bridge.openExternal(url)}>Read them on {host}</button></p></>);
  if (!comments) return (<><Sec>Comments</Sec><p className="lc-wl-prose lc-quiet l-shimmer">Reading the comments</p></>);
  const last = comments.latest[0];
  return (
    <>
      <Sec end={comments.count > 1 ? <button type="button" className="lc-wl-link l-focus" onClick={() => bridge.openExternal(url)}>All on {host}</button> : undefined}>Comments ({comments.count}{comments.more ? "+" : ""})</Sec>
      {last ? (
        <div className="lc-ibx-comment">
          <Who name={last.author} small />
          <span className="lc-quiet">{since(last.at)}</span>
          <p className="lc-wl-prose">{last.body.trim() || "No words."}</p>
        </div>
      ) : (
        <p className="lc-wl-prose lc-quiet">No comments yet.</p>
      )}
    </>
  );
}

/** The detail's top line: where it lives ("owner/repo #131 ↗", pressed its page opens), then the row's buttons and ···. */
function DetailTop({ label, url, host, children, menu }: { label: string; url: string; host: string; children?: React.ReactNode; menu: (close: () => void) => React.ReactNode }) {
  return (
    <div className="lc-ibx-dtop">
      <button type="button" className="lc-ibx-repo l-focus" title={`Open on ${host}`} onClick={() => bridge.openExternal(url)}>
        <span className="lc-mono">{label}</span>
        <I.external size={13} />
      </button>
      <span className="lc-grow" />
      {children}
      <Pop label="More" menu align="end" width={260} triggerClass="lc-ib lc-wl-ib" trigger={<I.more size={16} />}>
        {(close) => <div className="lc-sb-menu">{menu(close)}</div>}
      </Pop>
    </div>
  );
}

const METHOD_WORD: Record<"squash" | "merge" | "rebase", string> = { squash: "Squash and merge", merge: "Merge", rebase: "Rebase and merge" };

function PrDetailColumn({ pr, onMerged }: { pr: PrItem; onMerged: (pr: PrItem) => void }) {
  const [full, setFull] = useState<PrDetail | null>(null);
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
      (d) => live && setFull(d),
      () => {},
    );
    void rpc("worklists.checks", { projectId: pr.projectId, number: pr.number }).then(
      (r) => live && (setChecks(r.checks), setChecksFailed(null)),
      (e) => live && setChecksFailed(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [pr.projectId, pr.number, pr.updatedAt]);
  const counted = checksSaid(pr.checks);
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
  return (
    <section className="lc-ibx-det" aria-label={`Pull request #${pr.number}`}>
      <div className="lc-ibx-dscroll">
        <DetailTop
          label={`${repoOf(pr.url) ?? pr.project} #${pr.number}`}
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
              <Pop label="Other ways to merge" menu align="end" width={260} disabled={merging !== "no"} triggerClass="lc-btn lc-ibx-split-more" triggerAttrs={{ "data-kind": "plain", "data-size": "sm" }} trigger={<I.chevD size={12} />}>
                {(close) => (
                  <div className="lc-sb-menu">
                    {others.map((m) => (
                      <ConfirmRow key={m} title={METHOD_WORD[m]} note={m === "merge" ? "With a merge commit" : m === "squash" ? "Its commits as one" : "Its commits on top of the base"} sure={`${METHOD_WORD[m]} #${pr.number} now`} icon={<I.merge size={14} />} onConfirm={() => (close(), merge(m))} />
                    ))}
                    <Sep />
                    <Row title="The default is in Settings › Source control" disabled />
                  </div>
                )}
              </Pop>
            </span>
          )}
        </DetailTop>
        <h2 className="lc-ibx-h">{pr.title}</h2>
        <div className="lc-ibx-by">
          {pr.threadId ? <span>From a session</span> : <Who name={pr.author} small />}
          <span>{pr.state === "merged" ? "merged" : pr.state === "closed" ? "closed" : "updated"} {since(pr.updatedAt)}</span>
          <span className="lc-mono lc-ibx-branch" title={`${pr.branch} into ${pr.base}`}>
            {pr.base} ← {pr.branch}
          </span>
          <span className="lc-grow" />
          <span className="lc-ibx-size">
            {plural(pr.files, "file")}{" "}
            <span className="lc-wl-diff">
              <span data-s="add">+{pr.additions}</span> <span data-s="del">−{pr.deletions}</span>
            </span>
          </span>
        </div>
        <div className="lc-ibx-tabs">
          <Segmented size="sm" aria-label="Summary or files" value={tab} onValueChange={setTab} options={[{ value: "summary", label: "Summary" }, { value: "files", label: "Files", count: pr.files }]} />
          <span className="lc-grow" />
          {counted && (
            <span className="lc-wl-checks" data-tone={counted.tone}>
              {counted.tone === "ok" ? <I.checkPassed size={14} /> : counted.tone === "bad" ? <I.checkFailed size={14} /> : <I.clock size={14} />}
              {counted.long}
            </span>
          )}
        </div>
        {tab === "files" ? (
          !full ? (
            <p className="lc-wl-prose lc-quiet l-shimmer">Reading what it changes</p>
          ) : (
            <div className="lc-wl-files lc-ibx-files">
              {(allFiles ? files : files.slice(0, FILES_SHOWN)).map((f) => {
                const p = splitPath(f.path);
                return (
                  <div key={f.path} className="lc-wl-file" title={f.path}>
                    <span className="lc-wl-file-p">
                      <span className="lc-wl-file-d">{p.dir}</span>
                      {p.name}
                    </span>
                    <span className="lc-grow" />
                    {f.additions > 0 && <span className="lc-wl-diff"><span data-s="add">+{f.additions}</span></span>}
                    {f.deletions > 0 && <span className="lc-wl-diff"><span data-s="del">−{f.deletions}</span></span>}
                  </div>
                );
              })}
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
            <Sec>Description</Sec>
            <Body text={full?.body ?? pr.body} />
            <Sec>Checks</Sec>
            {checksFailed ? (
              <p className="lc-wl-prose lc-quiet">{checksFailed}</p>
            ) : !checks ? (
              <p className="lc-wl-prose lc-quiet l-shimmer">Reading its checks</p>
            ) : ordered.length === 0 ? (
              <p className="lc-wl-prose lc-quiet">No checks reported.</p>
            ) : (
              <div className="lc-ibx-checks">
                {ordered.map((c, i) => (
                  <div key={`${c.name}-${i}`} className="lc-ibx-ck" data-state={c.state}>
                    <span className="lc-ibx-ck-m">{c.state === "pass" ? <I.checkPassed size={15} /> : c.state === "fail" ? <I.checkFailed size={15} /> : c.state === "skipped" ? <I.minus size={15} /> : <I.clock size={15} />}</span>
                    {c.url ? (
                      <button type="button" className="lc-ibx-ck-n l-focus" title={`Open ${c.name}'s page`} onClick={() => bridge.openExternal(c.url!)}>
                        {c.workflow && c.workflow !== c.name ? <span className="lc-quiet">{c.workflow} · </span> : null}
                        {c.name}
                      </button>
                    ) : (
                      <span className="lc-ibx-ck-n">{c.name}</span>
                    )}
                    <span className="lc-ibx-ck-t">{checkSaid(c)}</span>
                    {c.state === "fail" && pr.state !== "merged" && pr.state !== "closed" && (
                      <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={starting} title="A session on its branch, told what failed and the end of its log" onClick={() => fix(c.name)}>
                        Fix in a session
                        <Tag tone="new">New</Tag>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <Sec>Liner Security</Sec>
            <div className="lc-ibx-secline">
              <I.shield size={15} />
              <span className="lc-ibx-secw">{scan ? <SecurityLine s={scan} /> : <span className="lc-quiet">Not checked yet</span>}</span>
              <ScanChip verb="Check" target={target} />
            </div>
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

/** The main merge button: the merge Settings › Source control picks, asked twice so one press never merges. */
function MergeButton({ n, word, onConfirm }: { n: number; word: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" className="lc-btn lc-ibx-split-main" data-kind={armed ? "danger" : "plain"} data-size="sm" onBlur={() => setArmed(false)} onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}>
      <I.merge size={14} />
      {armed ? `Merge #${n} now?` : word}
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
          label={linear ? `${issue.project} · ${issue.key}` : `${repoOf(issue.url) ?? issue.project} ${issue.key}`}
          url={issue.url}
          host={host}
          menu={(close) => (
            <>
              <Row title="Copy the link" icon={<I.link size={14} />} onPick={() => (close(), copyLink(issue.url))} />
              <Row title={`Open on ${host}`} note="Labels, who it's assigned to and closing it are there" icon={<I.external size={14} />} onPick={() => (close(), bridge.openExternal(issue.url))} />
            </>
          )}
        />
        <h2 className="lc-ibx-h">{issue.title}</h2>
        <div className="lc-ibx-by">
          <Who name={issue.author} small />
          <span>
            {issue.state === "closed" ? "closed" : "updated"} {since(issue.updatedAt)}
            {issue.comments > 0 && ` · ${plural(issue.comments, "comment")}`}
          </span>
          <span className="lc-grow" />
          {issue.assignedToMe && <span>Assigned to you</span>}
        </div>
        <Sec>Description</Sec>
        <Body text={it.body} />
        {issue.labels.length > 0 && (
          <div className="lc-wl-lbls">
            {issue.labels.map((l) => (
              <Label key={l.name} name={l.name} color={l.color} />
            ))}
          </div>
        )}
        {(it.linkedPrs ?? []).length > 0 && (
          <>
            <Sec>Linked</Sec>
            <span className="lc-wl-linked">
              {(it.linkedPrs ?? []).map((n) => (
                <button key={n} type="button" className="lc-wl-link l-focus" title={`Open #${n} here`} onClick={() => onPr(issue.projectId, n)}>
                  <I.pr size={14} />#{n}
                  {prTitle(n) && <span className="lc-wl-linked-t">{prTitle(n)}</span>}
                </button>
              ))}
            </span>
          </>
        )}
        {checkable && (
          <>
            <Sec>Liner Security</Sec>
            <div className="lc-ibx-secline">
              <I.shield size={15} />
              <span className="lc-ibx-secw">
                {!scan ? <span className="lc-quiet">Not checked yet</span> : scan.state === "running" ? <span className="lc-quiet">Checking it against the code</span> : checked ? `Checked against the code: ${checked.words}` : <SecurityLine s={scan} />}
              </span>
              {scan && scan.state !== "running" ? (
                <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => void rpc("security.scanTarget", { target }).catch(fail)}>
                  Check again
                </button>
              ) : (
                <ScanChip verb="Check" target={target} />
              )}
            </div>
            {scan?.state === "done" && scan.lead && <p className="lc-wl-prose lc-ibx-lead">{scan.lead}</p>}
            {finds.map((f) => (
              <FindingRow key={f.id} f={f} />
            ))}
          </>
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
  const [text, setText] = useState(() => drafts.get(draftKey) ?? "");
  const [posting, setPosting] = useState<"" | ReviewEvent>("");
  const where = postsWhere(host, via, demo);
  const box = useRef<HTMLTextAreaElement>(null);
  const write = (v: string) => (setText(v), v ? drafts.set(draftKey, v) : drafts.delete(draftKey));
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
            <Pop label={`${agentWord}: which project`} menu side="top" align="start" width={240} disabled={starting} triggerClass="lc-btn" triggerAttrs={{ "data-kind": "ghost", "data-size": "sm" }} trigger={<><I.sparkle size={14} />{agentWord}<I.chevD size={12} /></>}>
              {(close) => (
                <div className="lc-sb-menu">
                  {pickProject.projects.map((p) => (
                    <Row key={p.id} title={p.name} icon={<I.folder size={14} />} onPick={() => (close(), pickProject.onPick(p.id))} />
                  ))}
                </div>
              )}
            </Pop>
          )
        )}
        <span className="lc-grow" />
        {reviewing ? (
          <>
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={Boolean(posting) || !has} title={has ? undefined : "Say what to change first"} onClick={() => post("request-changes")}>
              Request changes
            </button>
            <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={Boolean(posting) || mine} title={mine ? "Your own pull request can't be approved by you" : "Approve it, with your words if you wrote any"} onClick={() => post("approve")}>
              {posting === "approve" ? "Approving" : "Approve"}
            </button>
          </>
        ) : (
          <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={Boolean(posting) || !has} onClick={() => post("")}>
            {posting ? "Posting" : "Comment"}
          </button>
        )}
      </div>
    </div>
  );
}
