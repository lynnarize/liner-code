/*
  The rules of Code's list beside the rail: which sessions are live, which projects show and in what order, which are open and
  how many of their rows, the one sign a folded one shows, the flat list grouped by status, and what a row's second line says.
  No React and no alias imports, so plain Node can test it (engine/test/sidebar-lines-live.test.ts, engine/test/rail.test.ts).
  Sidebar.tsx draws what this decides.
*/
import type { Thread } from "../../../contracts/src/index.ts";
import { bucketOf, needsYou, prLine, worksNow, markStateOf, type MarkState } from "./session-state.ts";

/** Put away: snoozed, settled or archived. Nothing put away is live, in a project or in the flat list. */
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

/** Live: it needs you or it works (cardsOf). Its project floats up and opens for it. */
export const liveNow = (t: Thread, now = Date.now()) => {
  const { needs, working } = cardsOf([t], now);
  return needs.length > 0 || working.length > 0;
};

/**
  The marks that say more than that a session ended: a pull request ready, its checks running or failed, merged, a limit, finished
  news, and a turn that was stopped. Liner Design's rows show a mark for these alone (design/Drawer.tsx); a session's row always has its sign.
*/
export const QUIET_MARKS: ReadonlySet<MarkState> = new Set<MarkState>(["limit", "problem", "fresh", "ready", "checks", "merged", "stopped"]);

/** What a row's words say (SideList.tsx rowWords): its text, and whether it is a question, a pull request's or files left (`strong`). */
export type Said = { text: string; tone?: string; asks?: boolean; pr?: boolean };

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
  put away and not shown under Pinned or one of your groups, or the one holding the open session. A project with nothing
  else (only settled, snoozed or archived sessions, or none) is not listed: it is still a project, on Home and in Settings
  (the owner, 2026-11-29, on sixteen folders the old setup page had ticked, most hidden behind a row that counted the rest).
  Settled sessions are in the Settled place alone, from the Sessions menu (the owner, 2026-12-15: "just remove the settled",
  taking away the folder's settled line). No cap: every one listed shows.
*/
export function listedProjects(ids: readonly string[], ts: Thread[], o: { now?: number; current?: string | null; groups?: ReadonlySet<string> } = {}): string[] {
  const now = o.now ?? Date.now();
  const shows = (t: Thread) => !putAway(t, now) && !t.pinned && !(t.group && o.groups?.has(t.group));
  const has = new Set(ts.filter(shows).map((t) => t.projectId));
  const holds = o.current ? ts.find((t) => t.id === o.current)?.projectId : undefined;
  return ids.filter((id) => has.has(id) || id === holds);
}

/** "Step k of n" for a working session's plan: the running step, or the next one to do when none runs, never past the last. */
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

/** What a bot does, said of it: "Pilot is editing week.tsx". What isn't an action keeps its own words after the name. */
export const botDoes = (bot: string, doing: string) => (/^[A-Z][a-z]+ing\b/.test(doing) ? `${bot} is ${doing[0].toLowerCase()}${doing.slice(1)}` : `${bot}: ${doing}`);

/**
  A session's second line, the same in every list: what is happening, from rowWords' words, never when it was, which model runs it
  or which branch it is on (the hover card says those). What a bot does is said of the bot; work of a bot's that is done and has
  changes says it is ready to land; a merged pull request that it landed, with its number; and a turn that ended with nothing left, that it answered.
  First of all comes the name of another computer it runs on (`elsewhere`): a press there acts on that computer, so it is
  never only on the card. Then its project (`project`), in the lists where no folder over the row says it.
*/
export function rowLine(t: Thread, said: Said, o: { busy: boolean; bot?: string; elsewhere?: string; project?: string; ask?: string }): { text: string; tone?: string } {
  const what = (): { text: string; tone?: string } => {
    if (o.ask) return { text: o.ask, tone: "warn" };
    if (o.busy) return { text: o.bot ? botDoes(o.bot, said.text) : said.text };
    if (said.pr && t.pr) return t.pr.state.toUpperCase() === "MERGED" ? { text: `Landed \u00b7 #${t.pr.number}` } : { text: prLine(t.pr), tone: said.tone === "danger" ? "danger" : undefined };
    if (readyToLand(t) && said.tone === "strong") return { text: "Ready to land" };
    if (said.text === "Finished") return { text: "Answered" };
    // Files left to review stay plain: the sign at the row's end says something is ready.
    return { text: said.text, tone: said.tone === "strong" ? undefined : said.tone };
  };
  const w = what();
  return { ...w, text: [o.elsewhere, o.project === o.elsewhere ? undefined : o.project, w.text].filter(Boolean).join(" \u00b7 ") };
}
/** Work a bot did in a copy of its own, with changes in it: Land puts them in the project. */
export const readyToLand = (t: Pick<Thread, "work" | "toReview">) => Boolean(t.work && !t.work.reads && (t.toReview ?? 0) > 0);

/** How many of a project's sessions show before "Show N more". */
export const ROWS_SHOWN = 6;
/**
  The rows a project shows: its first six, and past them any that is live, the open one, one being renamed or picked (`keep`); the rest wait
  behind "Show N more" until it is pressed (`all`). A last row alone is shown rather than hidden behind a row of its own.
*/
export function shownRows<T extends Thread>(ts: readonly T[], o: { all: boolean; keep: (t: T) => boolean; now?: number }): { shown: T[]; more: number } {
  if (o.all || ts.length <= ROWS_SHOWN + 1) return { shown: [...ts], more: 0 };
  const shown = ts.filter((t, i) => i < ROWS_SHOWN || o.keep(t) || liveNow(t, o.now));
  return { shown, more: ts.length - shown.length };
}
