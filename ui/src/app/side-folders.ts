/*
  The rules of Code's list beside the rail: which sessions are live, which projects show and in what order, which are open and
  how many of their rows, the one sign a folded one shows, the two flat lists (no folders, and by status), and what a row's last line says.
  No React and no alias imports, so plain Node can test it (engine/test/sidebar-lines-live.test.ts, engine/test/rail.test.ts).
  Sidebar.tsx draws what this decides.
*/
import type { Thread } from "../../../contracts/src/index.ts";
import { isSwarm } from "../../../contracts/src/swarm.ts";
import { serverName } from "./bots/server-words.ts";
import { bucketOf, needsYou, prLine, reviewHeld, waitsAnswer, waitsForLine, worksNow, markStateOf, type MarkState } from "./session-state.ts";

/**
  How many agents a session's row says work for it. A team's is the engine's own count (Thread.agentsAtWork), its workers at work and
  no one else: the rows of its timeline (`rows`, those running) have the lead's own and the ones still queued among them. Any other
  session's is the higher of the two, as its rows can be here before the engine's count is, or not be here at all.
*/
export const agentsWorking = (t: Pick<Thread, "swarm" | "sideOf" | "agentsAtWork">, rows: () => number) => (isSwarm(t) ? (t.agentsAtWork ?? 0) : Math.max(rows(), t.agentsAtWork ?? 0));

/**
  Put away: snoozed, settled or archived. Nothing put away is live, in a project or in the flat list. Nor is a session brought in from
  another tool that you have not written in here (Thread.imported): it is in the Imported row alone, and moves nothing in the list.
*/
const putAway = (t: Thread, now: number) => t.archived || Boolean(t.imported) || bucketOf(t, now) === "snoozed" || bucketOf(t, now) === "settled";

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
  With no folders, the one flat list: every session that is not put away, the pinned on top and the rest in the order given (the
  list's own sort), so it reads as what moved last. A session in one of your groups is here too, as when grouped by status.
*/
export function plainOrder(ts: Thread[], now = Date.now()): Thread[] {
  const here = ts.filter((t) => !putAway(t, now));
  return [...here.filter((t) => t.pinned), ...here.filter((t) => !t.pinned)];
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

/** When a folder was last used: the newest updatedAt among its sessions that are not archived, or null with none. One only brought in is not a use of it. */
export function lastUsed(ts: Thread[]): number | null {
  let at: number | null = null;
  for (const t of ts) if (!t.archived && !t.imported && (at === null || t.updatedAt > at)) at = t.updatedAt;
  return at;
}

/** Names as a person sorts them: capitals make no difference, and 10 comes after 9. */
export const nameOrder = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/** What the order of the folders reads of each: its id, when it was made, when it was last used (null with no sessions), and whether a session in it is live. */
export type FolderFacts = { id: string; createdAt: number; last: number | null; live: boolean };

/**
  Folders with a live session first, then the rest; in each part the newest "last used" first, and a folder with no sessions by when it
  was made, or all of them by their names while the list is sorted by name.
*/
export function folderOrder<T extends FolderFacts & { name?: string }>(fs: T[], byName = false): T[] {
  return [...fs].sort((a, b) => Number(b.live) - Number(a.live) || (byName && nameOrder(a.name ?? "", b.name ?? "")) || (b.last ?? b.createdAt) - (a.last ?? a.createdAt));
}

/**
  Which projects get a folder in the list, in the order given: only one with something to show there, a session that is not
  put away and not shown under Pinned or one of your groups, or the one holding the open session. A project with nothing
  else (only settled, snoozed or archived sessions, or none) is not listed: it is still a project, on Home and in Settings
  (the owner, 2026-11-29, on sixteen folders the old setup page had ticked, most hidden behind a row that counted the rest).
  Settled sessions are in the Settled place alone, from View's Filter (the owner, 2026-12-15: "just remove the settled",
  taking away the folder's settled line). No cap: every one listed shows.
*/
export function listedProjects(ids: readonly string[], ts: Thread[], o: { now?: number; current?: string | null; groups?: ReadonlySet<string> } = {}): string[] {
  const now = o.now ?? Date.now();
  const shows = (t: Thread) => !putAway(t, now) && !t.pinned && !(t.group && o.groups?.has(t.group));
  const has = new Set(ts.filter(shows).map((t) => t.projectId));
  // One opened from Imported lists no folder: it is lit in its own row there.
  const holds = o.current ? ts.find((t) => t.id === o.current && !t.imported)?.projectId : undefined;
  return ids.filter((id) => has.has(id) || id === holds);
}

/**
  With Show forks off, the forks of a session that are listed all the same: those `keep` says (one that is live, open, being renamed or
  picked), so nothing that waits on you is ever out of the list. One kept under a fork that isn't comes up in its place.
*/
export function forksKept<T extends { id: string }>(id: string, forks: ReadonlyMap<string, readonly T[]>, keep: (t: T) => boolean): T[] {
  return (forks.get(id) ?? []).flatMap((k) => (keep(k) ? [k] : forksKept(k.id, forks, keep)));
}
/** The same for a list with no folders: a fork leaves it while the session it came from is in it too, unless it is kept. */
export function withoutForks<T extends { id: string; forkOf?: string }>(ts: readonly T[], keep: (t: T) => boolean): T[] {
  const ids = new Set(ts.map((t) => t.id));
  return ts.filter((t) => !t.forkOf || !ids.has(t.forkOf) || keep(t));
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
  The sign that stands right before a row's last words: how the session stands (MarkState), or what the words are about when no
  state says it. `here` and `there`: at rest, on this computer or on another. `held`: the Reviewer blocked it. `asleep`: put off
  until later. `offline`: cut as the internet went, and it goes on by itself.
*/
export type RowSign = MarkState | "here" | "there" | "held" | "asleep" | "offline";
export type RowLine = { text: string; tone?: "warn" | "danger"; sign: RowSign };

/**
  A session's last line, the same in every list: what it does or wants of you, with its sign, and once it rests which computer it
  is on (the owner, 2026-12-25: "instead of answered, stopped"). So an ended session never says that it answered or was stopped,
  nor how many files it left: the card a resting pointer brings has those (cardState). `mark` is its mark (markStateOf), so a row
  with the blue dot is one that Home's name counts for a screen reader (rail-rules.ts placeNews). What a bot does is said of the bot. The name of
  another computer comes before anything else it says (`elsewhere`), since a press there acts on that computer; `project` is what
  the row's first line says already, for a project named for that computer. `here` is where the sessions here rest (hereIs), a server or not.
*/
export function rowLine(t: Thread, said: Said, o: { busy: boolean; mark: MarkState; here: string; onServer?: boolean; /** It is on a server of the person's now: where, and how it stands there (trip-card.ts). */ away?: string; /** What it did on this server waits beside the person's files. */ beside?: string; bot?: string; elsewhere?: string; project?: string; ask?: string; snoozed?: boolean }): RowLine {
  // Not called `say`: the build takes what such a call is given for words a person reads (ui/lang/pieces.ts), and a sign is an id.
  const line = (sign: RowSign, text: string, tone?: RowLine["tone"]): RowLine => ({ sign, text: [o.elsewhere === o.project ? undefined : o.elsewhere, text].filter(Boolean).join(" \u00b7 "), tone });
  const news = (sign: RowSign): RowSign => (o.mark === "fresh" ? "fresh" : sign);
  if (o.ask) return line("needs", o.ask, "warn");
  if (o.away) return t.status === "waiting" ? line(o.mark === "seen" ? "seen" : "needs", o.away, o.mark === "seen" ? undefined : "warn") : { sign: "there", text: o.away };
  if (o.beside && t.status === "waiting") return line(o.mark === "seen" ? "seen" : "needs", `${o.beside}’s changes wait`, o.mark === "seen" ? undefined : "warn");
  // A mirror that last said it was working, on a computer asleep now.
  if (t.status === "running" && !o.busy && o.elsewhere) return { sign: "there", text: `${o.elsewhere} \u00b7 Asleep` };
  if (o.busy) return line("working", o.bot ? botDoes(o.bot, said.text) : said.text);
  if (waitsAnswer(t)) return line(o.mark === "seen" ? "seen" : "needs", said.text, o.mark === "seen" ? undefined : "warn");
  if (reviewHeld(t)) return line(news("held"), said.text);
  if (waitsForLine(t)) return line(news("offline"), said.text);
  if (t.status === "error") return line("problem", said.text, "danger");
  if (t.status === "limited" || (t.emptyTurns ?? 0) > 0) return line(t.status === "limited" ? "limit" : news("limit"), said.text, "warn");
  if (o.snoozed && (t.wake || t.snoozedUntil)) return line("asleep", said.text);
  if (t.turns === 0) return line("new", o.bot ? botDoes(o.bot, said.text) : said.text);
  if (o.mark === "fresh") return line("fresh", "New answer");
  const pr = t.pr?.state.toUpperCase();
  if (pr === "MERGED") return line("merged", prLine(t.pr!));
  if (pr === "OPEN") {
    const checks = t.pr!.checks?.state;
    return checks === "failed" ? line("problem", prLine(t.pr!), "danger") : line(checks === "running" ? "checks" : "pr", prLine(t.pr!));
  }
  return o.elsewhere ? { sign: "there", text: o.elsewhere } : { sign: o.onServer ? "there" : "here", text: o.here };
}
/** The computer the sessions listed here rest on, as a row and its hover card say it: the server whose engine this window shows, by its name, else this computer by its own (`machine`, the shell's word). */
export function hereIs(s: Parameters<typeof serverName>[0], machine?: string): { name: string; onServer: boolean } {
  const server = serverName(s);
  return { name: server ?? machine ?? "This computer", onServer: server !== undefined };
}

/**
  How a session stands and what it left, for the card beside its row: a row at rest says only which computer it is on, and one with
  something to say has no room for the files. `said`: its words (SideList.tsx rowWords), which the card repeats while it isn't at rest.
*/
export function cardState(t: Thread, said: Said, o: { busy: boolean }): string {
  const n = t.toReview ?? 0;
  const files = n > 0 ? `${n} ${n === 1 ? "file" : "files"} to review` : undefined;
  const rests = !o.busy && !waitsAnswer(t) && t.status !== "waiting" && t.status !== "error" && t.status !== "limited" && !(t.emptyTurns ?? 0) && t.turns > 0 && !(t.status === "running");
  const how = !rests ? said.text : readyToLand(t) ? "Ready to land" : t.stopped ? "Stopped" : "Answered";
  return [how, files].filter(Boolean).join(" \u00b7 ");
}

/** When a row last moved, as short as its first line has room for: "now", "2m", "3h", "5d", "2w", "1y". */
export function rowAgo(at: number, now = Date.now()): string {
  const m = Math.max(0, Math.floor((now - at) / 60_000));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  return d < 365 ? `${Math.floor(d / 7)}w` : `${Math.floor(d / 365)}y`;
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
