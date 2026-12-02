/*
  A target's chip state from a scan's own record, as the engine sends it (security.scan): no React here, so plain Node can
  test it (engine/test/security-targets.test.ts). The chip moves the moment the record does (running, finished, stopped);
  what it found, by severity, follows from security.targetStatus. Also the words of the scan dock's Fix them ask
  (fixThemAsk, engine/test/dock-fix-asks.test.ts).
*/
import type { ScanRecord, ScanSummary, ScanTarget } from "../../../../contracts/src/index.ts";
import { targetName } from "../../../../contracts/src/index.ts";

/** The summary a chip shows once a scan's record moved: its state and words from the record, its counts kept until asked again. */
export function summaryFromRecord(prev: ScanSummary | null | undefined, rec: ScanRecord): ScanSummary {
  const same = prev && prev.scanId === rec.id;
  const state: ScanSummary["state"] = rec.state === "asking" ? "running" : rec.state;
  return {
    scanId: rec.id,
    threadId: rec.threadId ?? "",
    state,
    // A new scan starts from nothing; the same one keeps what it had counted (a count can't go down while it runs).
    high: same ? prev.high : rec.counts.bySeverity.critical + rec.counts.bySeverity.high,
    medium: same ? prev.medium : rec.counts.bySeverity.medium,
    low: same ? prev.low : rec.counts.bySeverity.low,
    ...(rec.summary ? { lead: rec.summary } : {}),
    at: rec.finishedAt ?? rec.startedAt,
    ...(rec.verdict ? { verdict: rec.verdict } : {}),
    ...(rec.verdictSeverity ? { severity: rec.verdictSeverity } : {}),
  };
}

/**
  What the scan dock's Fix them asks before it starts (ScanDock.tsx FixAsk), as a problem's Fix asks in Problems: the
  question with how many problems and from which pull request or issue, then what the fix does. A pull request's fix starts
  at its head; an issue's from the project as it is.
*/
export function fixThemAsk(n: number, target: ScanTarget): { head: string; lines: string[] } {
  const where = target.kind === "pr" ? "Works in a separate copy, at the pull request's head." : "Works in a separate copy of the project.";
  return {
    head: `Fix ${n === 1 ? "this problem" : `these ${n} problems`} from ${targetName(target)}?`,
    lines: [`${where} Nothing in your project changes until you review the change and merge it.`, "Adds a test that fails without the fix when the project has tests. With none, it says how to check it."],
  };
}
