/*
  Archive's reading of the sessions you put away (settings/Archive.tsx draws it): how each one ended, the four
  endings it can be narrowed to and how many each holds, when it was archived (Today, This week, Earlier), what the find
  field matches, and what the preview card says of the one picked, from the session and its timeline. No React and no alias
  imports, so plain Node can test it (engine/test/archive-list.test.ts).
  When a session was archived is Thread.archivedAt, which the engine sets as it's archived; a session archived before it was
  kept goes by its last change (updatedAt) instead, which opening it to read moves.
*/
import type { Item, Thread } from "../../../../contracts/src/index.ts";
import { PROBLEM_WORDS } from "../../../../contracts/src/index.ts";
import { locale, short } from "../lang.ts";

/** How a session ended, as Archive sorts it. One that waited on you or still worked when you archived it reads as Stopped. */
export type Ending = "finished" | "problem" | "limit" | "stopped";
export const ENDINGS: Ending[] = ["finished", "problem", "limit", "stopped"];
/** A row's words for how it ended, and the preview's heading; the sidebar's own (SideList.tsx rowWords). */
export const ENDING_WORDS: Record<Ending, string> = { finished: "Finished", problem: "Ran into a problem", limit: "Hit its plan's limit", stopped: "Stopped" };
/** The filter chips' names: shorter, as a chip has little room. */
export const FILTER_WORDS: Record<Ending | "all", string> = { all: "All", finished: "Finished", problem: "Ran into a problem", limit: "Hit a limit", stopped: "Stopped" };

export function endingOf(t: Thread): Ending {
  if (t.status === "error") return "problem";
  if (t.status === "limited") return "limit";
  if (t.stopped || t.status === "waiting" || t.status === "running") return "stopped";
  return "finished";
}

/** When it was put away (see the top). */
export const archivedAt = (t: Thread) => t.archivedAt ?? t.updatedAt;

/** Every archived session, the newest put away first. */
export const archivedOf = (threads: Thread[]) => threads.filter((t) => t.archived).sort((a, b) => archivedAt(b) - archivedAt(a));

export type When = "Today" | "This week" | "Earlier";
const DAY = 86_400_000;
/** Today is the calendar day; This week the six days before it. */
export function whenOf(at: number, now = Date.now()): When {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (at >= midnight) return "Today";
  if (at >= midnight - 6 * DAY) return "This week";
  return "Earlier";
}

/** The list cut into its groups, in order, leaving out a group with nothing in it. */
export function groupsOf(list: Thread[], now = Date.now()): { name: When; rows: Thread[] }[] {
  const groups: { name: When; rows: Thread[] }[] = [
    { name: "Today", rows: [] },
    { name: "This week", rows: [] },
    { name: "Earlier", rows: [] },
  ];
  for (const t of list) groups.find((g) => g.name === whenOf(archivedAt(t), now))!.rows.push(t);
  return groups.filter((g) => g.rows.length);
}

/**
  What the find field and the project menu leave: a session whose title or project holds every word typed, or one the
  engine found the words said in (`said`, sessions.search's hits for the same words). `project` unset is All projects.
*/
export function foundOf(list: Thread[], o: { query: string; project?: string; projectName: (t: Thread) => string; said?: ReadonlySet<string> }): Thread[] {
  const words = o.query.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((t) => {
    if (o.project && t.projectId !== o.project) return false;
    if (!words.length) return true;
    const named = `${t.title} ${o.projectName(t)}`.toLowerCase();
    return words.every((w) => named.includes(w)) || Boolean(o.said?.has(t.id));
  });
}

/** How many each chip would show, All among them. */
export function countsOf(list: Thread[]): Record<Ending | "all", number> {
  const n: Record<Ending | "all", number> = { all: list.length, finished: 0, problem: 0, limit: 0, stopped: 0 };
  for (const t of list) n[endingOf(t)]++;
  return n;
}

/** The pick after a step up or down the shown list (wrapping at neither end); the first or the last when nothing is picked. */
export function stepPick(ids: string[], picked: string | null, step: 1 | -1): string | null {
  if (!ids.length) return null;
  const at = picked ? ids.indexOf(picked) : -1;
  if (at < 0) return step > 0 ? ids[0] : ids[ids.length - 1];
  return ids[Math.max(0, Math.min(ids.length - 1, at + step))];
}

/**
  The pick once the list changed under it (one brought back or deleted, the find narrowed it): kept while it's still shown,
  else the row that took its place (`was`, its old place), else the first.
*/
export function keepPick(ids: string[], picked: string | null, was: number): string | null {
  if (picked && ids.includes(picked)) return picked;
  if (!ids.length) return null;
  return ids[Math.max(0, Math.min(ids.length - 1, was))];
}

/** "Today 06:12", "Yesterday 21:40", "Mon 18:00" this week, "Dec 2 10:00" before, and the year when it isn't this one. */
export function stamp(at: number, now = Date.now()): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString(locale("en-GB"), { hour: "2-digit", minute: "2-digit" });
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (at >= midnight) return `Today ${time}`;
  if (at >= midnight - DAY) return `Yesterday ${time}`;
  if (at >= midnight - 6 * DAY) return `${d.toLocaleDateString(locale("en-US"), { weekday: "short" })} ${time}`;
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return `${d.toLocaleDateString(locale("en-US"), sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" })} ${time}`;
}

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
/** 3.1k, 410k, 1.2M: model.ts compact's, here so plain Node can read it. */
const compact = (n: number) => (n >= 1e6 ? short(+(n / 1e6).toFixed(1), "M") : n >= 1e3 ? short(+(n / 1e3).toFixed(n >= 1e4 ? 0 : 1), "k") : `${n}`);

export type Preview = { head: string; why: string; turns: string; changes: string; last: string };

/**
  What the preview card says of a session: how it ended and why, its turns and tokens, the files its turns changed, and the
  agent's last words. `items` is its timeline (thread.items), or undefined while that's on its way, when the parts that need
  it say what the session alone knows. A problem's why is the failure the engine kept (Thread.problem) and, for a session
  from before it kept one, the timeline's last error.
*/
export function previewOf(t: Thread, items: Item[] | undefined, now = Date.now()): Preview {
  const ending = endingOf(t);
  const all = items ?? [];
  const lastTurn = all.reduce((n, x) => Math.max(n, x.turn), 0);
  const said = all.some((x) => x.kind === "text" && x.turn === lastTurn && x.text.trim());
  let why = "The last turn ended normally.";
  if (t.turns === 0) why = "Nothing was sent in it.";
  if (ending === "problem") {
    const error = all.findLast((x): x is Extract<Item, { kind: "error" }> => x.kind === "error");
    const message = t.problem?.message || error?.message;
    // Who a failure was, in the words a session's row says it (contracts PROBLEM_WORDS): the sign-in or the throttle, so it isn't blamed on the model.
    const kind = t.problem && PROBLEM_WORDS[t.problem.kind];
    const where = `At turn ${t.turns || 1}${items && !said ? ", before the model said anything" : ""}`;
    why = message ? `${where}: ${message.trim().replace(/\.$/, "")}${kind ? ` (${kind})` : ""}.` : `${where} its turn ended with an error.`;
  } else if (ending === "limit") {
    const limit = t.limit ?? all.findLast((x): x is Extract<Item, { kind: "limit" }> => x.kind === "limit");
    const until = limit?.until ? ` It could carry on after ${stamp(limit.until, now)}.` : "";
    why = `${limit?.message?.trim() || "Its tool's plan ran out mid-turn."}${until}`;
  } else if (ending === "stopped") {
    if (t.status === "waiting") why = `Archived while it waited on “${t.asking?.text || "your answer"}”.`;
    else if (t.status === "running") why = "Archived while a turn was still running.";
    else why = all.findLast((x): x is Extract<Item, { kind: "notice" }> => x.kind === "notice" && Boolean(x.stop))?.text || "Its last turn was stopped before it finished.";
  }
  const tokens = t.usage.inputTokens + t.usage.outputTokens;
  const files = new Map<string, { added: number; removed: number }>();
  for (const x of all) {
    if (x.kind !== "checkpoint" || x.reverted) continue;
    for (const f of [...x.files, ...(x.done ?? [])]) {
      const was = files.get(f.path) ?? { added: 0, removed: 0 };
      files.set(f.path, { added: was.added + f.added, removed: was.removed + f.removed });
    }
  }
  const added = [...files.values()].reduce((n, f) => n + f.added, 0);
  const removed = [...files.values()].reduce((n, f) => n + f.removed, 0);
  const lines = [added ? `+${added}` : "", removed ? `−${removed}` : ""].filter(Boolean).join(" ");
  const tree = t.worktree ? `in its worktree ${t.worktree.branch}` : "";
  const changes = !items ? (tree ? `Reading… ${tree}` : "Reading…") : files.size ? `${count(files.size, "file")}${lines ? `, ${lines}` : ""}${tree ? `, ${tree}` : ""}` : tree ? `No files changed, ${tree}` : "No files changed";
  const text = all.findLast((x): x is Extract<Item, { kind: "text" }> => x.kind === "text" && Boolean(x.text.trim()))?.text;
  const plain = text?.replace(/```[\s\S]*?```/g, " ").replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim();
  const last = !items ? "" : plain ? (plain.length > 420 ? `${plain.slice(0, 420).trimEnd()}…` : plain) : "Nothing: the model never answered.";
  return { head: ENDING_WORDS[ending], why, turns: `${count(t.turns, "turn")} · ${compact(tokens)} tokens`, changes, last };
}

/** Delete's ask for many at once: how many, that it can't be undone, and what stays (settings/asks.ts deleteAsk, for one). */
export function deleteManyAsk(list: Thread[]) {
  const trees = list.some((t) => t.worktree);
  return {
    title: `Delete ${count(list.length, "session")}?`,
    description: `Their timelines go for good, and this can't be undone. ${trees ? "A worktree with changes is kept." : "Your files stay."}`,
  };
}
