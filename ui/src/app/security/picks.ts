/*
  The Problems page's rules that hold without a page (Findings.tsx), apart from React so plain Node can test them
  (engine/test/release-review-0-3-2.test.ts, problems-tabs.test.ts, problem-panel.test.ts): which problems a bulk action
  acts on, which of the four tabs a problem is in, and what the open problem's panel offers in its foot; and two of the
  face's that send you there or start a scan (scopeToShow, fullScanOf). No React and no alias imports here.
*/
import type { FindingState, ScanOptions, SecurityFinding } from "../../../../contracts/src/index.ts";
import { fixingNow } from "../../../../contracts/src/index.ts";

/**
  The picked findings a bulk Dismiss or Reopen acts on: those still shown in the tab, in its order. A pick outlives the
  find field and the filters, and a finding can leave the tab while picked (its fix merged), so acting on every pick
  dismissed findings out of sight, and a fixed one lost its fix.
*/
export const pickedToAct = (picked: ReadonlySet<string>, shown: Pick<SecurityFinding, "id">[]) => shown.filter((f) => picked.has(f.id)).map((f) => f.id);

/**
  The Problems page's four tabs: Open, Fixing, Fixed and Not a problem (stored as "dismissed"). Fixing is no state of its
  own: it is the open problems with a fix working or ready (fixingNow, the one count the Overview and its To do share), and
  Open shows those too. The kept filter (store.ts FindingsFilter) holds it as the Open tab narrowed to the ones being fixed
  (`fixes: ["fixing"]`), so nothing new is stored and a link that names a state ("open") lands on that state's own tab.
*/
export type ProblemsTab = "open" | "fixing" | FindingState;
/** The part of the kept filter a tab is read from and written to. */
type TabFilter = { tab: FindingState; fixes: ("fixing" | "not")[] };
export const tabOf = (filter: TabFilter): ProblemsTab => (filter.tab === "open" && filter.fixes.length === 1 && filter.fixes[0] === "fixing" ? "fixing" : filter.tab);
/** The kept filter for a tab: Fixing is Open narrowed to the ones being fixed; every other tab drops that. */
export const tabFilter = (tab: ProblemsTab): TabFilter => (tab === "fixing" ? { tab: "open", fixes: ["fixing"] } : { tab, fixes: [] });
/** Whether a problem is in a tab: Open holds every open one, the ones being fixed too. */
export const inTab = (f: Pick<SecurityFinding, "state" | "fix">, tab: ProblemsTab) => (tab === "fixing" ? fixingNow(f) : f.state === tab);

/**
  What a problem's panel offers in its foot (FindingPanel.tsx): its one ink action, and a quiet way to its fix when there is
  one worth seeing. It follows the problem's state first, then its fix's: an open problem is Fix it, or Open the fix while
  one works, or Review the fix once one is ready; a closed one is always Reopen. A fixed one keeps Open the fix beside it;
  one marked not a problem while its fix still worked or waited keeps See the fix, quiet, since that fix is there, unmerged
  (Reopen picks it up again). Review the fix is never offered on a problem you said isn't one.
*/
export type PanelAct = "fix" | "open-fix" | "review-fix" | "reopen" | "see-fix";
export function panelActs(f: Pick<SecurityFinding, "state" | "fix">): { primary: PanelAct; quiet?: PanelAct } {
  if (f.state === "open") return { primary: !fixingNow(f) ? "fix" : f.fix?.state === "ready" ? "review-fix" : "open-fix" };
  if (!f.fix?.threadId) return { primary: "reopen" };
  if (f.state === "fixed") return { primary: "reopen", quiet: "open-fix" };
  return f.fix.state === "working" || f.fix.state === "ready" ? { primary: "reopen", quiet: "see-fix" } : { primary: "reopen" };
}

/**
  The project Problems shows for a problem opened by name from another page (a scan's Fix, the Overview's): the picked scope
  when it holds that problem (All projects, or its own project), else the problem's project. A scan's session doesn't follow
  the scope (the sidebar lists every project's scans), so its Fix once landed on another project's list, where the problem's
  panel and its "Fix this problem?" never opened. Unknown project: the scope stays.
*/
export const scopeToShow = (scoped: string | undefined, projectId: string | undefined) => (scoped && projectId && scoped !== projectId ? projectId : scoped);

/**
  The full scan the Overview's first visit starts in one press, from the engine's defaults for Start a scan: who reads, the
  double-check, What to protect, and the time limit while those defaults are a whole project's (30 minutes), so the first
  scan stops where Start a scan's would and says what it didn't get to. A branch's limit (10 minutes) is for a branch's few
  files and is left off, as is its base.
*/
export function fullScanOf(d: ScanOptions): ScanOptions {
  return { projectId: d.projectId, depth: "project", reader: d.reader, ...(d.secondLook ? { secondLook: d.secondLook } : {}), ...(d.threatModel ? { threatModel: d.threatModel } : {}), ...(d.depth === "project" && d.stopsAfter ? { stopsAfter: d.stopsAfter } : {}) };
}
