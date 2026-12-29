/*
  What a backup of a bot is made of and what it becomes again (bot-move.ts copy and restore, bot-backups.ts keeps it), with nothing of the disk
  or the line: how a chat in the middle of a turn reads once it is only a copy, the print by which two copies are told to be the same, and what of
  a bot's routines and wakes is over by the time it comes back.
*/
import { createHash } from "node:crypto";
import type { BotRoutine, Item, MoveBundle, Thread, WakeRun } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { nextAt } from "./bot-wakes.ts";
import { settleItem } from "./store.ts";

/** What a bundle is called that is of no move. The Mac gives it an id of its own as it takes it in. */
export const COPY_ID = "copy";

/**
  An item as it reads in a copy: a turn that goes on where it was read is ended here, as one is that an engine stopped in (store.ts). It gets a
  length, as one has that somebody ended: without one the engine would carry it on as it starts next (bots.ts wentNowhere), days after the server did.
*/
export function endedItem(x: Item, /** Unset: only for the mark, which goes by nothing the clock alone changes. */ now?: number): Item {
  const it = { ...x };
  if (it.kind === "turn" && it.status === "running") it.seconds = now === undefined ? 0 : Math.max(0, Math.round((now - it.at) / 1000));
  settleItem(it);
  return it;
}

/** Of a bot's chat only what the other side takes of one (bot-move.ts adopt): no queue, no limit, nothing of its tool's, and no turn. */
export function endedThread(t: Thread): Thread {
  const keep = (k: keyof Thread) => (t[k] !== undefined ? { [k]: t[k] } : {});
  return { id: t.id, projectId: t.projectId, title: t.title, agent: t.agent, ...keep("effort"), ...keep("model"), status: t.status === "error" ? "error" : "idle", access: "read", review: false, bot: t.bot, ...keep("botVersion"), ...keep("freshAfter"), ...keep("archived"), ...keep("unread"), turns: t.turns, usage: t.usage ?? emptyUsage(), createdAt: t.createdAt, updatedAt: t.updatedAt } as Thread;
}

/**
  Whether every field of a copy that taking it in reads is of its kind (bot-move.ts adopt): told as the copy is made and again before it wakes, so
  that one which would break halfway through is never a backup. What each of them says is looked at by the rest of a move's checks.
*/
export function copyShaped(b: MoveBundle): boolean {
  const obj = (x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === "object" && !Array.isArray(x);
  const text = (x: unknown) => typeof x === "string";
  const num = (x: unknown) => typeof x === "number" && Number.isFinite(x);
  const maybe = (is: (x: unknown) => boolean) => (x: unknown) => x === undefined || is(x);
  const list = (is: (x: unknown) => boolean) => (x: unknown) => Array.isArray(x) && x.every(is);
  const has = (x: unknown, fields: Record<string, (y: unknown) => boolean>) => obj(x) && Object.entries(fields).every(([k, is]) => is(x[k]));
  const id = (x: unknown) => text(x) && /^[\w-]{1,80}$/.test(x as string);
  const numbers = (x: unknown) => obj(x) && ["inputTokens", "outputTokens", "cacheReadTokens"].every((k) => num(x[k]));
  return (
    list((x) => has(x, { name: (n) => text(n) && Boolean((n as string).trim()), face: obj, agent: text, job: text, limit: text, projectId: text, threadId: text, folders: maybe(list(text)), version: maybe(num), epoch: maybe(num), appsHad: maybe(list((a) => has(a, { slug: text, name: text }))) }))(b.bots) &&
    list((x) => has(x, { name: text }))(b.homes) &&
    list((x) => has(x, { agent: text, turns: maybe(num), createdAt: maybe(num), usage: maybe(numbers) }))(b.threads) &&
    obj(b.items) && Object.values(b.items).every(list((x) => has(x, { id, kind: text }))) &&
    maybe(obj)(b.memory) && Object.values(b.memory ?? {}).every((m) => has(m, { lines: list((l) => has(l, { id: text, text })), changes: maybe(list(obj)) })) &&
    maybe(obj)(b.kit) && Object.values(b.kit ?? {}).every(obj) &&
    list((x) => has(x, { title: text, what: text, when: obj, nextAt: maybe(num), projectId: maybe(text), failures: list(text), sizes: list(num), week: obj, stopped: maybe(obj) }))(b.routines) &&
    list((x) => has(x, { state: text, dueAt: num, at: maybe(num), endedAt: maybe(num) }))(b.runs) &&
    list((x) => has(x, { state: text, title: text, projectId: text, key: text }))(b.tasks) &&
    maybe(Array.isArray)(b.plans) &&
    list((x) => has(x, { projectId: text, name: text, origin: maybe(text) }))(b.work)
  );
}

/** When anything of a wake last happened. */
const lastOf = (r: WakeRun) => Math.max(r.dueAt, r.at ?? 0, r.endedAt ?? 0);

/**
  A print of all of a bot that waking it from its backup would use. Two of a bot that did nothing in between are the same, however far apart:
  what goes on by the clock alone isn't in it (when a routine is due next, when a check last looked, the week's count as Monday comes, wakes that
  are a month old by now), nor what this copy itself is called. `runs`: all of its wakes there are, of which the newest says whether there was one
  since. `beside`: the prints of what goes beside the bundle.
*/
export function copyMark(b: MoveBundle, runs: readonly WakeRun[], beside: unknown): string {
  const h = createHash("sha256");
  const put = (x: unknown) => void h.update(`${JSON.stringify(x) ?? "-"}\n`);
  // By name: a record put anew has its fields in another order.
  const sorted = (x: object, but: string[]) => Object.entries(x).filter(([k, v]) => v !== undefined && !but.includes(k)).sort(([p], [q]) => (p < q ? -1 : 1));
  for (const bot of b.bots) put(sorted(bot, ["updatedAt", "wakeWeek"]));
  for (const x of b.homes) put([x.id, x.name]);
  for (const t of b.threads) put(sorted(t, ["updatedAt"]));
  for (const [id, list] of Object.entries(b.items)) for (const it of [id, ...list]) put(it);
  put(b.memory);
  put(b.kit);
  // One stopped by its week goes on by itself on Monday.
  for (const r of b.routines) put(sorted(r.stopped?.by === "cap" ? { ...r, stopped: undefined } : r, ["updatedAt", "nextAt", "checkedAt", "backoff", "looks", "week"]));
  put(runs.reduce<WakeRun | undefined>((a, r) => (a === undefined || lastOf(r) >= lastOf(a) ? r : a), undefined));
  put(b.tasks);
  put(b.plans);
  for (const w of b.work) put([w.projectId, w.name, w.origin, w.ticked]);
  put(beside);
  return h.digest("hex");
}

/** Why a routine of a bot that came back from its backup is off. */
export const NO_PROJECT_HERE = (name: string) => `“${name}” isn't on this Mac. Add that project, pick it for this routine, then turn it on.`;
export const PASSED = "Its time passed before the bot came back from its backup, so it didn't run.";
/** A wake that hadn't ended as the copy was made: how it did is known to the server alone. */
const NOT_KNOWN = "The bot came back from its backup, which doesn't say how this ended.";

/**
  A bot's routines and wakes as they come back: a time that was due since the copy was made ran on the server or was missed there, so none of them
  is run or caught up here, and each routine waits for its next time from `now`. A `once` whose time passed is over, and one whose project has no
  folder here (`map`) is off, each saying so. Wakes that hadn't ended don't go on.
*/
export function comesBack(b: MoveBundle, map: Record<string, string>, now: number): MoveBundle {
  const routines = b.routines.map((r): BotRoutine => {
    const { waiting: _w, projectId, ...rest } = r;
    const next: BotRoutine = { ...rest, ...(projectId && map[projectId] ? { projectId } : {}) };
    const off = (why: string) => Object.assign(next, { on: false, stopped: { by: "move", why, at: now } });
    if (next.when.kind === "once" && next.on && next.when.at <= now) off(PASSED);
    else if (projectId && !next.projectId && (next.on || !next.stopped)) off(NO_PROJECT_HERE(b.work.find((w) => w.projectId === projectId)?.name ?? "Its project"));
    if (!next.on) delete next.nextAt;
    // The reset its tool named is still to come. One that passed is not, and the tool is asked for the next.
    else if (next.when.kind === "reset" && next.nextAt !== undefined && next.nextAt > now) return next;
    else if (next.when.kind !== "check") next.nextAt = nextAt(next.when, now, next.nextAt);
    delete next.armed;
    return next;
  });
  const runs = b.runs.map((r): WakeRun => (r.state === "due" || r.state === "running" || r.state === "waiting" ? { ...r, state: "skipped", note: NOT_KNOWN, endedAt: r.endedAt ?? now } : r));
  return { ...b, routines, runs };
}
