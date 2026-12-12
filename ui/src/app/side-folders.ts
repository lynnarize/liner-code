/*
  The rules of Code's left tab since lines with live sessions (2026-11-29, the owner's "ok this are good. build it" on the
  fused mockup): which sessions show as a card on their folder's line and which as a quiet row, what a row's stop is and
  what its second line says, which folders show and in what order, which are open, the one mark a folded folder shows,
  and the flat list grouped by status. No React and no alias imports, so plain Node can test it
  (engine/test/sidebar-lines-live.test.ts). Sidebar.tsx draws what this decides.
*/
import type { Thread } from "../../../contracts/src/index.ts";
import { bucketOf, needsYou, reviewHeld, worksNow, markStateOf, type MarkState } from "./session-state.ts";

/** Put away: snoozed, settled or archived. Nothing put away is a card, on a line or in the flat list. */
const putAway = (t: Thread, now: number) => t.archived || bucketOf(t, now) === "snoozed" || bucketOf(t, now) === "settled";

/**
  The live sessions, in the order given (the list's own sort): Needs you (needsYou, as the Dock counts it, so a pinned one or
  one in your groups too), then Working (worksNow) for the rest. Put away gets neither.
*/
export function cardsOf(ts: Thread[], now = Date.now()): { needs: Thread[]; working: Thread[] } {
  const needs = ts.filter((t) => !putAway(t, now) && needsYou(t, now));
  const working = ts.filter((t) => !putAway(t, now) && !needsYou(t, now) && worksNow(t));
  return { needs, working };
}

/** Live: it needs you or it works (cardsOf). Such a session is a card on its folder's line, and its folder floats up and opens. */
export const liveNow = (t: Thread, now = Date.now()) => {
  const { needs, working } = cardsOf([t], now);
  return needs.length > 0 || working.length > 0;
};

/** The shape a session takes on a line or in the flat list: a card while it is live, else a quiet row. */
export const rowShape = (t: Thread, now = Date.now()): "card" | "quiet" => (liveNow(t, now) ? "card" : "quiet");

/**
  The marks a quiet row can show that say more than that it ended: what is not a live one (a pull request ready, its checks
  running or failed, merged), a limit, finished news on a session never sent a turn, and a turn that was stopped (its grey
  middle row, so it never reads as Finished). Working and needs you are always cards, so they are not here. Since
  2026-12-12 a quiet row shows its mark whatever it is (stopOf); finished and not started draw the box at rest.
*/
export const QUIET_MARKS: ReadonlySet<MarkState> = new Set<MarkState>(["limit", "problem", "fresh", "ready", "checks", "merged", "stopped"]);

/** A row's place on its folder's line: its state mark, or the grey dot of a question you have seen. */
export type Stop = "mark" | "grey";

/**
  The stop a row wears: its state mark, card or quiet, so every row reads one way (the owner, 2026-12-12: "unified 3x3
  design", finished is the box at rest, never a ring or a filled dot in the mark's place). The one exception is a question
  you have seen, which the mark draws as nothing ("Grey once seen"): its calm grey dot stays. `card` and `left` are still
  taken from the places that pass them, and no longer change the stop.
*/
export function stopOf(o: { card: boolean; mark: MarkState; left?: boolean }): Stop {
  return o.mark === "seen" ? "grey" : "mark";
}

/** What a row's words say (SideList.tsx rowWords): its text, and whether it is a question, a pull request's or files left (`strong`). */
export type Said = { text: string; tone?: string; asks?: boolean; pr?: boolean };

/**
  Whether something is left for you on a quiet row, so its stop is a filled dot (stopOf's `left`): files left to review, an open
  pull request, a question seen and not answered, or the Reviewer's block. Plain Finished, Merged, a closed pull request and
  never started leave nothing. Every row has a second line whatever this says (saysPlace).
*/
export function quietSays(t: Thread, said: Said): boolean {
  if (said.asks || reviewHeld(t)) return true;
  if (said.pr) return t.pr?.state.toUpperCase() === "OPEN";
  return said.tone === "strong";
}

/**
  Where a row says it runs, each with its own icon (Sidebar.tsx RowPlace): another computer that reports here, for a session
  mirrored from it (Thread.remote; a server, by that computer's name, `remote`, never this Mac's), else the app that started it
  through Liner MCP (Grok Bot, a robot), else its own worktree's branch (the branch mark), else this computer by its own name
  (`machine`, the shell's window.__LINER__.machine, "Naufal's MacBook Air"; a laptop), or `here` ("This Mac") where the shell
  gives none (the owner, 2026-12-05: the name, not "Local").
*/
export function rowPlace(t: Pick<Thread, "startedBy" | "worktree" | "remote">, machine?: string, here = "This Mac", remote?: string): { kind: "remote" | "app" | "branch" | "local"; name: string } {
  if (t.remote) return { kind: "remote", name: remote?.trim() || "Another computer" };
  if (t.startedBy) return { kind: "app", name: t.startedBy.name };
  if (t.worktree?.branch) return { kind: "branch", name: t.worktree.branch };
  return { kind: "local", name: machine?.trim() || here };
}

/**
  Whether a row's second line says where it runs (rowPlace, with its pull request's number and its model's mark at the end)
  rather than its words. Every row has two lines (the owner, 2026-12-05, "for more consistent"), so a row whose words would only
  say it ended or what is left (Not started, Finished, files to review, a pull request, whose number the place line keeps) says
  its place; words that say a state keep it, in rowWords' order: what it does while it works (`busy`), the Reviewer's block, a
  question, a problem, its plan's limit, a turn that came back empty, a snooze's end (`snoozed`) and Stopped.
*/
export function saysPlace(t: Thread, said: Said, o: { busy: boolean; snoozed?: boolean }): boolean {
  if (o.busy || said.asks || reviewHeld(t) || t.status === "error" || t.status === "limited" || (t.emptyTurns ?? 0) > 0) return false;
  if (o.snoozed && (t.wake || t.snoozedUntil)) return false;
  if (t.turns === 0 || said.pr || said.tone === "strong") return true;
  return !t.stopped;
}

/** The marks a folded folder shows for what waits inside, the most urgent first. */
const FOLDED_RANK: Partial<Record<MarkState, number>> = { needs: 0, problem: 1, limit: 1, fresh: 2, ready: 3, working: 4, checks: 5 };

/**
  The one mark a folded folder shows at its label's end: the most urgent of its sessions' (asks you, then a problem or a
  limit, then finished and unread, then a pull request ready, then working, then checks), with the session it is for; null
  when none of them has such a mark. `looking` says which session is the open one in a focused window, so its news is no news.
*/
export function foldedMark(ts: Thread[], looking: (t: Thread) => boolean = () => false): { state: MarkState; id: string } | null {
  let best: { state: MarkState; id: string; rank: number } | null = null;
  for (const t of ts) {
    if (t.archived) continue;
    const state = markStateOf(t, { busy: worksNow(t), looking: looking(t) });
    const rank = FOLDED_RANK[state];
    if (rank === undefined || (best && best.rank <= rank)) continue;
    best = { state, id: t.id, rank };
  }
  return best && { state: best.state, id: best.id };
}

/** The folders you opened and folded by hand (lc:sb-open, lc:sb-folded). */
export type Folds = { opened: readonly string[]; folded: readonly string[] };

/**
  Whether a folder shows open: as you last left it, and one you never toggled open while it holds a live session or the open
  session, else folded.
*/
export function folderShown(id: string, folds: Folds, o: { live: boolean; holdsCurrent: boolean }): boolean {
  if (folds.folded.includes(id)) return false;
  if (folds.opened.includes(id)) return true;
  return o.live || o.holdsCurrent;
}

/** A press on a folder's label: it flips what is shown, and that choice then sticks, in one list or the other. */
export function flipFolder(folds: Folds, id: string, shown: boolean): { opened: string[]; folded: string[] } {
  const opened = folds.opened.filter((x) => x !== id);
  const folded = folds.folded.filter((x) => x !== id);
  return shown ? { opened, folded: [...folded, id] } : { opened: [...opened, id], folded };
}

/**
  Grouped by status, the one flat list: every session that is not put away, live ones first (what needs you, then what works),
  then the pinned, then the rest, each part in the order given (the list's own sort). A session in one of your groups is here
  too: with no folders, none may hide in one.
*/
export function flatOrder(ts: Thread[], now = Date.now()): Thread[] {
  const here = ts.filter((t) => !putAway(t, now));
  const { needs, working } = cardsOf(here, now);
  const live = new Set([...needs, ...working].map((t) => t.id));
  const rest = here.filter((t) => !live.has(t.id));
  return [...needs, ...working, ...rest.filter((t) => t.pinned), ...rest.filter((t) => !t.pinned)];
}

/**
  The list's order held while the pointer is on it, or just after you acted on a row (the owner, 2026-12-04: rows don't move
  under the pointer). What is on screen already (`before`, top to bottom, by id) keeps its order among itself, in the places
  the new order gives that set; anything new to the list takes its own place in the new order. With nothing on screen it is the
  new order as it is.
*/
export function heldOrder<T>(next: readonly T[], before: readonly string[], id: (x: T) => string): T[] {
  const at = new Map(before.map((x, i) => [x, i]));
  const known = next.filter((x) => at.has(id(x))).sort((a, b) => at.get(id(a))! - at.get(id(b))!);
  let k = 0;
  return next.map((x) => (at.has(id(x)) ? known[k++] : x));
}

/** Inside a folder: what needs you first, then what works, then the rest, each part in the order given. */
export function folderSort(ts: Thread[], now = Date.now()): Thread[] {
  const rank = (t: Thread) => (needsYou(t, now) ? 0 : worksNow(t) ? 1 : 2);
  return ts.map((t, i) => ({ t, i, r: rank(t) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.t);
}

/** When a folder was last used: the newest updatedAt among its sessions that are not archived, or null with none. */
export function lastUsed(ts: Thread[]): number | null {
  let at: number | null = null;
  for (const t of ts) if (!t.archived && (at === null || t.updatedAt > at)) at = t.updatedAt;
  return at;
}

/** What the order of the folders reads of each: its id, when it was made, when it was last used (null with no sessions), and whether a session in it is live. */
export type FolderFacts = { id: string; createdAt: number; last: number | null; live: boolean };

/** Folders with a live session first, then the rest; in each part the newest "last used" first, and a folder with no sessions by when it was made. */
export function folderOrder<T extends FolderFacts>(fs: T[]): T[] {
  return [...fs].sort((a, b) => Number(b.live) - Number(a.live) || (b.last ?? b.createdAt) - (a.last ?? a.createdAt));
}

/**
  Which projects get a folder in the list, in the order given: only one with something to show there, a session that is not
  put away and not shown under Pinned or one of your groups, or a settled session (which sits on the folder's settled line,
  2026-12-12: settling a project's last session must not take its folder away), or the one holding the open session. A
  project with nothing else (only snoozed or archived sessions, or none) is not listed: it is still a project, on Home and
  in Settings (the owner, 2026-11-29, on sixteen folders the old setup page had ticked, most hidden behind a row that counted
  the rest). No cap: every one listed shows.
*/
export function listedProjects(ids: readonly string[], ts: Thread[], o: { now?: number; current?: string | null; groups?: ReadonlySet<string> } = {}): string[] {
  const now = o.now ?? Date.now();
  const shows = (t: Thread) => (!putAway(t, now) && !t.pinned && !(t.group && o.groups?.has(t.group))) || (!t.archived && bucketOf(t, now) === "settled");
  const has = new Set(ts.filter(shows).map((t) => t.projectId));
  const holds = o.current ? ts.find((t) => t.id === o.current)?.projectId : undefined;
  return ids.filter((id) => has.has(id) || id === holds);
}

/**
  The settled sessions under each folder's last line ("4 settled", which unfolds them in place under it), by the folder they
  belong to: their project's id, or "" (No project) for a project the app no longer knows (`known` holds every project's id).
  Settled is bucketOf's, so this counts what the Sessions menu's Settled lists; archived is not settled. Each list keeps the
  order given (the list's own sort).
*/
export function settledByFolder(ts: Thread[], known: ReadonlySet<string>, now = Date.now()): Map<string, Thread[]> {
  const by = new Map<string, Thread[]>();
  for (const t of ts) {
    if (t.archived || bucketOf(t, now) !== "settled") continue;
    const id = known.has(t.projectId) ? t.projectId : "";
    by.set(id, [...(by.get(id) ?? []), t]);
  }
  return by;
}

/** What a folder's settled line says, "4 settled", and what its button does, said whole for a screen reader. */
export function settledWords(n: number, folder: string, open: boolean): { text: string; label: string } {
  const what = `${n} settled ${n === 1 ? "session" : "sessions"} ${folder ? `in ${folder}` : "with no project"}`;
  return { text: `${n} settled`, label: open ? `Fold the ${what}` : `Show ${what}` };
}

/** "Step k of n" for a working card's plan: the running step, or the next one to do when none runs, never past the last. */
export function stepWords(s: { done: number; current: number | null; total: number }): string {
  const k = s.current !== null ? s.current + 1 : Math.min(s.done + 1, s.total);
  return `Step ${k} of ${s.total}`;
}

/**
  Choices kept by the released build, read once into today's keys: its list shown "status" is grouping by status now
  (lc:sb-group, only while that is unset), and the folders it folded (lc:sb-shut) are the folders you folded (lc:sb-folded,
  only while that is unset). Anything unreadable is left alone.
*/
export function seedFromBefore(store: { getItem(key: string): string | null; setItem(key: string, value: string): void }) {
  if (store.getItem("lc:sb-group") === null && store.getItem("lc:sb-list") === "status") store.setItem("lc:sb-group", "status");
  const shut = store.getItem("lc:sb-folded") === null ? store.getItem("lc:sb-shut") : null;
  if (!shut) return;
  try {
    const ids: unknown = JSON.parse(shut);
    if (Array.isArray(ids)) store.setItem("lc:sb-folded", JSON.stringify(ids.filter((x): x is string => typeof x === "string")));
  } catch {
    // Not a list: nothing to carry over.
  }
}
