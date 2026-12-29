/*
  What Inbox last read, kept for the window's life, so Inbox's name on the rail can say something needs
  you (a review asked of you, an issue assigned to you) that you haven't read, without the page open. The engine asks gh
  and Linear (worklists.prs, worklists.issues); nothing here asks on its own until you have opened Inbox (or Pull requests,
  before it) once on this Mac (lc:prs-seen), so someone who never uses the page sends nothing to GitHub or Linear for it.
  After that the sidebar reads the open lists again every worklistRefresh seconds while the window shows (Settings ›
  Source control & issues; 0 is only when the page is opened).
  Read marks: when you last opened each row (its updatedAt then), kept on this Mac (lc:inbox-read), so a row that changed
  since is unread again. Mark all as read marks what Inbox shows.
*/
import { useEffect, useSyncExternalStore } from "react";
import type { IssueItem, PrItem, WorklistQuery, WorklistResult } from "@contracts";
import { scmSettings } from "@contracts";
import { rpc, useEngine } from "./engine";
import { inboxNews, inboxIssue, inboxPr } from "./worklists-logic";

let prs: PrItem[] | null = null;
let issues: IssueItem[] | null = null;
const subs = new Set<() => void>();
const tell = () => {
  for (const f of subs) f();
};
/** The name is the Pull requests page's from before Inbox, so someone who opened that page needn't open Inbox for its name to say what needs them. */
const SEEN = "lc:prs-seen";
const READ = "lc:inbox-read";
/** Read marks kept at most: the newest, so the store never grows past a few kilobytes. */
const READ_MAX = 600;

/** Only an unfiltered read of what's open says whether something waits on you; a search, a project or another state would hide it. */
const whole = (q: WorklistQuery) => (q.state ?? "open") === "open" && !q.projectId && !q.q;

/** The open pull requests as Inbox or the sidebar last read them. */
export function keepPrs(items: PrItem[], q: WorklistQuery) {
  if (!whole(q)) return;
  prs = items;
  tell();
}
/** The open issues as Inbox or the sidebar last read them. */
export function keepIssues(items: IssueItem[], q: WorklistQuery) {
  if (!whole(q)) return;
  issues = items;
  tell();
}

/** The open lists as last read, for Inbox to open on: what its name on the rail says was worked out from them, so that is there at once. `whole`: both were read in this window. */
export const keptOpen = () => ({ pr: (prs ?? []).map(inboxPr), issue: (issues ?? []).map(inboxIssue), whole: prs !== null && issues !== null });

/** Inbox was opened: from now on the sidebar may read the lists on its own. */
export function markInboxSeen() {
  try {
    localStorage.setItem(SEEN, "1");
  } catch {
    // private window: Inbox's name says it only while the page has been opened in this window
  }
}
const seen = () => {
  try {
    return localStorage.getItem(SEEN) === "1";
  } catch {
    return false;
  }
};

let read: Record<string, number> = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(READ) ?? "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, t]) => typeof t === "number")) : {};
  } catch {
    return {};
  }
})();

/** Marks rows read as they stand now (`at`, each one's updatedAt): opening one, or Mark all as read. */
export function markRead(list: { key: string; updatedAt: number }[]) {
  const next = { ...read };
  let changed = false;
  for (const x of list)
    if ((next[x.key] ?? 0) < x.updatedAt) {
      next[x.key] = x.updatedAt;
      changed = true;
    }
  if (!changed) return;
  const keys = Object.keys(next);
  read = keys.length > READ_MAX ? Object.fromEntries(Object.entries(next).sort((a, b) => b[1] - a[1]).slice(0, READ_MAX)) : next;
  try {
    localStorage.setItem(READ, JSON.stringify(read));
  } catch {
    // private window: the marks last for this window
  }
  tell();
}

const sub = (f: () => void) => (subs.add(f), () => void subs.delete(f));

/** The read marks, by row key; a new object whenever one changes. */
export function useReadMarks() {
  return useSyncExternalStore(sub, () => read);
}

/** A pull request's title as the open list last had it, for an issue's Linked line; unknown is undefined. */
export const knownPrTitle = (projectId: string, n: number) => prs?.find((p) => p.projectId === projectId && p.number === n)?.title;

/** Whether something needs you that you haven't read, as last read: what Inbox's name on the rail says. */
export function useInboxNews() {
  return useSyncExternalStore(sub, () => inboxNews(prs, issues, read));
}

/** One read of the open lists for Inbox's name; a failure leaves the last answer as it was. */
const readOpen = () =>
  Promise.all([
    rpc("worklists.prs", { state: "open" }).then(
      (r: WorklistResult<PrItem>) => keepPrs(r.items, { state: "open" }),
      () => {},
    ),
    rpc("worklists.issues", { state: "open" }).then(
      (r: WorklistResult<IssueItem>) => keepIssues(r.items, { state: "open" }),
      () => {},
    ),
  ]);

/** The rail's own reads for Inbox's name: a moment after the window is up, then every worklistRefresh seconds while it shows. */
export function useInboxWatch() {
  const every = useEngine((s) => scmSettings(s.settings).worklistRefresh);
  useEffect(() => {
    if (!every) return;
    let timer = 0;
    const tick = () => {
      if (document.visibilityState === "visible" && seen()) void readOpen();
      timer = window.setTimeout(tick, Math.max(60, every) * 1000);
    };
    timer = window.setTimeout(tick, 5000);
    return () => window.clearTimeout(timer);
  }, [every]);
}
