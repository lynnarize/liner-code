/*
  The rules of bots working together, with no state of their own: what a row of a plan waits for and why, when the waits go round
  in a circle, and which turns an ask was made and heard in. Group chats (bot-groups.ts), plans in a bot's own chat (bot-plan.ts)
  and direct messages (bot-asks.ts) read them here, so a wait or an ask means the same wherever it was made.
*/
import type { BotAsk, BotTask, BotTaskState } from "../../contracts/src/index.ts";

export const ended = (s: BotTaskState) => s !== "line" && s !== "working";
export const askOver = (a: BotAsk) => a.state === "answered" || a.state === "dropped";
/** An ask not over yet: it waits, its turn goes, or its answer waits for others'. */
export const askOpen = (a: BotAsk) => a.state === "waiting" || a.state === "asking" || a.state === "relaying";
/** Whether what a bot wrote as a bot's name is the plain helper. */
export const isHelper = (said: string) => /^@?(the )?helper$/i.test(said);

/* Asks. */

/**
  Marks kept among an ask's turns, never a turn of their own: the asker's turn it was made in ("asked <thread>:<turn>"), so the
  asks of one turn are heard together, and that the asked bot ended a turn with no words and is asked once more.
*/
export const ASKED_IN = "asked ";
export const ASKED_AGAIN = "asked again";
const isMark = (k: string) => k.startsWith(ASKED_IN);

/** An ask's turns with `key` last, its marks kept whatever else is let go. */
export function turnsWith(a: BotAsk, key: string) {
  const all = a.turns ?? [];
  return [...all.filter(isMark), ...all.filter((k) => k !== key && !isMark(k)).slice(-6), key];
}
/** The asks made in the same turn as `a` (it among them, oldest first); one made before the turn was marked stands alone. */
export function madeWith(a: BotAsk, asks: BotAsk[]) {
  const mark = a.turns?.find((k) => isMark(k) && k !== ASKED_AGAIN);
  return mark ? asks.filter((x) => x.from === a.from && x.turns?.includes(mark)) : [a];
}
/** Whether two questions are the same words, however they are spaced or capitalised. */
export function sameWords(a: string, b: string) {
  const plain = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  return plain(a) === plain(b);
}

/* A plan's waits. */

/** What the waits read of a row, a group's (GroupRow) and a plan's (PlanRow) alike. */
type Row = { who: "bot" | "helper"; botId?: string; title?: string; brief?: string; out?: boolean; after?: string };
const keyOf = (r: Row) => (r.who === "helper" ? "helper" : (r.botId ?? ""));

/** What a plan's work waits for: that work, by its title and whose part it is (no name: the helper's). */
export const afterPart = (title: string, name?: string) => `After “${title}”, ${name ? `${name}'s` : "the helper's"} part`;

/** The row of the plan a piece of work is of, by its key (`g-<plan>-<rowKey>`, with `-again` or `-helper` after it). */
export function rowOf(task: BotTask) {
  const head = `g-${task.planId}-`;
  return task.planId && task.key.startsWith(head) ? task.key.slice(head.length).split("-")[0] : undefined;
}

/**
  The row a piece of work's row waits for, in its started plan's `rows`, and that row's newest work among the plan's `tasks`. A
  wait on a row left out, or with no work, is no wait.
*/
export function awaitedRow<R extends Row>(rows: readonly R[], tasks: readonly BotTask[], task: BotTask): { on?: BotTask; row: R } | undefined {
  const k = rowOf(task);
  const after = rows.find((r) => keyOf(r) === k)?.after;
  const row = after ? rows.find((r) => keyOf(r) === after) : undefined;
  if (!row || row.out || !row.title || !row.brief) return undefined;
  const on = tasks.filter((x) => x.planId === task.planId && x.id !== task.id && rowOf(x) === after).sort((x, y) => y.createdAt - x.createdAt)[0];
  return { on, row };
}

/** Why a piece in line still waits for `on`, the work of the row its row waits for: its turn to end done, or how it ended instead. `gone`: what is said when that bot was taken out. */
export function waitWhy(on: BotTask, name: string | undefined, gone: string) {
  const waits = `Waits for “${on.title}”`;
  return on.state === "line" || on.state === "working"
    ? afterPart(on.title, name)
    : on.state === "failed"
      ? `${waits}, which failed`
      : on.state === "gone"
        ? `${waits}, whose session was deleted`
        : on.stoppedBy === "out"
          ? `${waits}, ${gone}`
          : `${waits}, which was stopped`;
}

/** The keys the waits go round in, the first said again at the end, if they do: none of those rows could ever start. */
export function circleIn(rows: ReadonlyMap<string, { after?: string }>): string[] | undefined {
  for (const [key, r] of rows) {
    const seen = [key];
    for (let at = r.after; at; at = rows.get(at)?.after) {
      if (seen.includes(at)) return [...seen.slice(seen.indexOf(at)), at];
      seen.push(at);
    }
  }
  return undefined;
}
