/*
  What Settings › Maintenance and Settings › Projects and git say and how their rules turn on and off, with no React here, so
  plain Node can test it (engine/test/settings-maintenance.test.ts). The engine does the cleaning (engine/src/maintenance.ts);
  this only reads and writes the rules (contracts CleanupRules) and puts what it finds into words.
*/
import type { CleanupItem, CleanupReport, CleanupRules, MachineLoad, Project, StorageRoom, ToolUpdate } from "../../../../contracts/src/index.ts";
import { sizeWords } from "../load-notice.ts";
import { point, tr } from "../lang.ts";
import { andList as and, orList } from "../list-words.ts";

/** The rules that count days: what each starts at when you turn it on. */
export const DAY_RULES = { idleDays: 14, settledDays: 7, picturesDays: 30, logsDays: 14 } as const;
export type DayRule = keyof typeof DAY_RULES;
export type SwitchRule = "deleted" | "merged" | "unchanged" | "snapshots";
export type RuleKey = DayRule | SwitchRule;
/** Every rule, in the order the page draws them. */
export const RULES: RuleKey[] = ["merged", "deleted", "idleDays", "settledDays", "unchanged", "snapshots", "picturesDays", "logsDays"];
/** The rules on Maintenance itself, the three most people want; the rest are on its More rules page. */
export const FIRST_RULES: RuleKey[] = ["merged", "deleted", "idleDays"];
export const MORE_RULES: RuleKey[] = ["settledDays", "unchanged", "snapshots", "picturesDays", "logsDays"];
/** The worktree rules, the only ones a project can have of its own (Liner's own files belong to no project). */
export const WORKTREE_RULES: RuleKey[] = ["merged", "deleted", "idleDays", "settledDays", "unchanged"];
/** The days a rule's list offers; one set to another number keeps it, in the list with these. */
export const DAY_CHOICES = [1, 3, 7, 14, 30, 90];
export const dayChoices = (now: number | null | undefined): number[] => [...new Set([...DAY_CHOICES, ...(typeof now === "number" && now > 0 ? [now] : [])])].sort((a, b) => a - b);

/** Each rule's name and its one line. A copy is a worktree: the folder and branch a session has of its own. */
export const RULE_WORDS: Record<RuleKey, { title: string; note: string }> = {
  merged: { title: "Delete a copy once merged", note: "Its branch stays." },
  deleted: { title: "Delete it with its session", note: "Its branch stays." },
  idleDays: { title: "Delete one nobody uses", note: "Unpushed work is always kept." },
  settledDays: { title: "Delete one once settled", note: "This long after its session settles." },
  unchanged: { title: "Delete one with no commits", note: "It made none of its own." },
  snapshots: { title: "Delete old undo points", note: "Those of deleted sessions." },
  // The engine deletes the pictures and videos sent in sessions (<home>/attachments), the only pictures Liner keeps; PDFs stay.
  picturesDays: { title: "Delete sent pictures", note: "Older messages show that one is gone." },
  logsDays: { title: "Delete old engine logs", note: "Never the one being written." },
};

export const isDayRule = (k: RuleKey): k is DayRule => k in DAY_RULES;

/** Whether one rule is on: a switch that is true, or a day count that is set. */
export function ruleOn(r: CleanupRules | undefined, k: RuleKey): boolean {
  const v = r?.[k];
  return isDayRule(k) ? typeof v === "number" && v > 0 : v === true;
}

/** How many of these rules are on. */
export const rulesOn = (r: CleanupRules | undefined, keys: RuleKey[] = RULES) => keys.filter((k) => ruleOn(r, k)).length;

/** The rules with one turned on or off. A day rule turned on starts at its default and turned off is null (CleanupRules: null is off). */
export function flipRule(r: CleanupRules | undefined, k: RuleKey, on: boolean): CleanupRules {
  const next: CleanupRules = { ...r };
  if (isDayRule(k)) next[k] = on ? DAY_RULES[k] : null;
  else next[k] = on;
  return next;
}

/** A day rule set to a number of days, or turned off with null. */
export const setDays = (r: CleanupRules | undefined, k: DayRule, days: number | null): CleanupRules => ({ ...r, [k]: days });

/** "1.4 GB", "812 MB", "96 KB", "0 KB" for nothing. */
export function bytesOf(n = 0) {
  if (n >= 1e9) return `${point((n / 1e9).toFixed(1))} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  return `${Math.round(n / 1e3)} KB`;
}

/** What one press frees, as its button says it: the size when there is one, or only that there is something to clear. */
export const freeLabel = (room: StorageRoom): string => (room.free.bytes > 0 ? `Free ${bytesOf(room.free.bytes)}` : room.free.worktrees || room.free.others ? "Clean up" : "All tidy");
/**
  What is asked before it: what goes, what is never touched, and by name what is in no branch and goes with it: files git ignores (an .env, a local
  database), and new files where the rules let them go. The engine finds them in the very worktrees it would take (StorageRoom.free.loose).
*/
export function freeAsk(room: StorageRoom): { title: string; description: string } {
  const { bytes, worktrees, others, loose } = room.free;
  const copies = !worktrees ? "" : worktrees === 1 ? "Deletes the worktree of a session you archived or deleted, or that a rule of yours names. Its branch stays, with every commit." : `Deletes ${worktrees} worktrees, of sessions you archived or deleted or that your rules name. Their branches stay, with every commit, and any with edits not committed is kept.`;
  const lost = !loose ? "" : `Files in no branch go too: ${and(loose.more ? [...loose.names, `${loose.more} more`] : loose.names)}.`;
  const files = others ? "Liner's own old files that your rules name go too." : "";
  return { title: bytes > 0 ? `Free ${bytesOf(bytes)}?` : "Clean up now?", description: [copies, lost, files].filter(Boolean).join(" ") };
}

/**
  How the clean-up stands: what it does, how many rules are on everywhere, and how many projects clean by rules of
  their own (Its own, with a rule on). The engine sweeps for those too, so a page with every rule here off but a
  project's own on isn't Off, and Clean up now has work to do (`active`).
*/
export function cleanStatus(r: CleanupRules | undefined, projects: { cleanup?: Project["cleanup"]; cleanupRules?: CleanupRules }[] = []): { title: string; note: string; on: number; own: number; active: boolean } {
  const on = rulesOn(r);
  const own = projects.filter((p) => p.cleanup === "own" && rulesOn(p.cleanupRules, WORKTREE_RULES) > 0).length;
  const theirs = own === 1 ? "1 project has its own rules" : `${own} projects have their own rules`;
  if (!on && !own) return { title: "Off", note: "Turn on a rule below.", on, own, active: false };
  if (!on) return { title: `Off everywhere · ${theirs}`, note: `${own === 1 ? "That project is" : "Those projects are"} cleaned up every hour, and right after one of ${own === 1 ? "its" : "their"} sessions is deleted.`, on, own, active: true };
  return { title: "Cleans up every hour", note: `${on} ${on === 1 ? "rule" : "rules"} on, and right after a session is deleted.${own ? ` ${theirs}.` : ""}`, on, own, active: true };
}

/** The Last clean-up row's line: when it ran and what it freed, nothing before its first run. `when` is the time in words ("2 hours ago"). */
export function lastRunWords(last: CleanupReport | null | undefined, when: (at: number) => string): string {
  if (!last) return "";
  return last.bytes > 0 ? `${bytesOf(last.bytes)} freed, ${when(last.at)}.` : `Nothing to free, ${when(last.at)}.`;
}

/** One line of What it freed: how it went (removed, kept or failed), its name, why, and the size it freed. */
export function freedLine(it: CleanupItem): { tone: "ok" | "off" | "bad"; name: string; why: string; size: string } {
  const tone = it.outcome === "removed" ? "ok" : it.outcome === "failed" ? "bad" : "off";
  return { tone, name: it.name, why: tr(it.why, "CleanupItem.why"), size: it.outcome === "failed" ? "Failed" : it.outcome === "kept" ? "Kept" : it.bytes > 0 ? bytesOf(it.bytes) : "Gone" };
}

/** What runs, in a line: whose processes they are and the memory they hold together. */
export function runningWords(running: { tool: string; memBytes: number }[], nameOf: (tool: string) => string): string {
  if (!running.length) return "Nothing Liner started is running.";
  return `${and([...new Set(running.map((p) => nameOf(p.tool)))])}, ${bytesOf(running.reduce((n, p) => n + p.memBytes, 0))}.`;
}

/** What a project's own choice means, in a line under it. `everywhere` says what the global rules do now. */
export function projectCleanNote(mode: Project["cleanup"], everywhere: CleanupRules | undefined): string {
  if (mode === "never") return "They stay until you delete them.";
  if (mode === "own") return "For this project alone.";
  const said = [ruleOn(everywhere, "merged") ? "merged" : "", ruleOn(everywhere, "deleted") ? "its session deleted" : "", ruleOn(everywhere, "idleDays") ? `not used for ${everywhere?.idleDays} days` : "", ruleOn(everywhere, "settledDays") ? `settled for ${everywhere?.settledDays} days` : "", ruleOn(everywhere, "unchanged") ? "no commits of its own" : ""].filter(Boolean);
  if (!said.length) return "Maintenance’s rules, all off now.";
  return `Maintenance’s rules: ${orList(said)}.`;
}

/** The tools' row in Maintenance: how many have an update, what it says under that, and whether Update all has anything to do. */
export function toolsRow(tools: ToolUpdate[]): { title: string; note: string; due: ToolUpdate[]; marks: ToolUpdate[] } {
  const due = tools.filter((t) => t.state === "available" || t.state === "failed");
  const busy = tools.filter((t) => t.state === "updating" || t.state === "waiting");
  const named = (ts: ToolUpdate[]) => ts.map((t) => `${t.label} ${t.latest ?? t.current ?? ""}`.trim());
  if (!tools.length) return { title: "No agent tools to keep up to date", note: "They show here once the first look finds them.", due, marks: [] };
  if (busy.length && !due.length) return { title: `Updating ${and(busy.map((t) => t.label))}`, note: "A working session updates when it ends.", due, marks: busy };
  if (due.length) return { title: `${due.length} ${due.length === 1 ? "update" : "updates"} ready`, note: `${and(named(due))}. A working session updates when it ends.`, due, marks: due };
  return { title: "Your tools are up to date", note: tools.map((t) => `${t.label}${t.current ? ` ${t.current}` : ""}`).join(" · "), due, marks: tools.slice(0, 4) };
}

/** The Mac's load in one quiet line, only when something is short (MachineLoad.warn). `machine` is "Mac" or "PC". */
export function loadWords(load: MachineLoad | null | undefined, machine = "Mac"): string {
  if (!load?.warn) return "";
  // Memory in the units a Mac is sold and its notice says it by (load-notice.ts): a 16 GB Mac read in thousands would show 17.2 GB.
  if (load.warn === "memory") return `Memory is short: ${sizeWords(load.memFreeBytes)} free of ${sizeWords(load.memTotalBytes)}. Agents and builds run slower until some frees up.`;
  if (load.warn === "disk") return `The disk is nearly full: ${bytesOf(load.diskFreeBytes)} free.`;
  return `This ${machine} is busy: a load of ${point(load.load1.toFixed(1))} on ${load.cpus} cores.`;
}

/** A process's share of the processor and its memory, as What's running shows them. */
export const cpuWords = (cpu: number) => `${cpu >= 10 ? Math.round(cpu) : point(cpu.toFixed(1))}%`;

/**
  The projects, newest work first: by the last time one of its sessions changed, else its last commit, else when it was
  added. `threads` are every session (archived ones count: they were work too).
*/
export function newestFirst<P extends Pick<Project, "id" | "createdAt" | "lastCommitAt">>(projects: P[], threads: { projectId?: string | null; updatedAt: number }[]): P[] {
  const last = new Map<string, number>();
  for (const t of threads) if (t.projectId) last.set(t.projectId, Math.max(last.get(t.projectId) ?? 0, t.updatedAt));
  const when = (p: P) => last.get(p.id) ?? p.lastCommitAt ?? p.createdAt ?? 0;
  return [...projects].sort((a, b) => when(b) - when(a));
}

/** The projects a search finds, by name or folder; all of them for no search. */
export function findProjects<P extends Pick<Project, "name" | "path">>(projects: P[], query: string): P[] {
  const q = query.trim().toLowerCase();
  return q ? projects.filter((p) => `${p.name} ${p.path}`.toLowerCase().includes(q)) : projects;
}

/** How many a list shows before Show all, and from how many on it offers a search. */
export const PROJECTS_SHOWN = 8;

/** A project's facts at its row's end: "Folder not found", or its branch (or Not Git) and its sessions. */
export function projectFacts(p: { git: boolean; branch?: string; missing?: boolean }, sessions: number): string {
  if (p.missing) return "Folder not found.";
  const where = p.git ? (p.branch ?? "Git") : "Not Git";
  return `${where}, ${sessions ? `${sessions} ${sessions === 1 ? "session" : "sessions"}` : "no sessions"}.`;
}

/** The Remove row's line on a project's page: what goes with it, and that its folder stays. */
export function removeNote(sessions: number): string {
  if (!sessions) return "It has no sessions here. The folder stays.";
  if (sessions === 1) return "Deletes its session here, its history and any worktree Liner made. The folder stays.";
  return `Deletes its ${sessions} sessions here, their history and the worktrees Liner made. The folder stays.`;
}
