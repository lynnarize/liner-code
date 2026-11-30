/*
  A session's plan, as the chat's Plan card picks it and as the sidebar's card counts it (Thread.steps). The engine counts
  it as a plan or a turn's mark is put (store.ts), so a working session's card reads the count off its thread and never
  loads the timeline for it. The chat (ui/src/app/chat-cards.ts) and the cards' logic (card-live-logic.ts) take it from here.
  Nothing here may use Node's or the browser's own objects: the engine and the interface both load it.
*/
import type { Item, PlanEntry } from "./index.ts";

type Plan = Extract<Item, { kind: "plan" }>;
type Mark = Extract<Item, { kind: "turn" }>;

/**
  The Plan card: the session's newest plan, lifted out of its turn to the end of the chat, while it is the newest turn's
  or still has steps to do and its run was not stopped (`stopped(turn)`: model.ts planEnd said "stopped"). A plan whose
  every step is done stays in its turn once a newer message is sent. `foldDone`: the person has sent a message since the
  plan was made, so its finished steps fold to "N finished ›".
*/
export function planCard(items: Item[], stopped: (turn: number) => boolean): { plan: Plan; foldDone: boolean } | null {
  let at = -1;
  let latest = -1;
  for (const [i, it] of items.entries()) {
    if (it.kind === "plan") at = i;
    if (it.kind === "turn" && it.turn > latest) latest = it.turn;
  }
  if (at < 0) return null;
  const plan = items[at] as Plan;
  const open = plan.entries.some((e) => e.status !== "completed");
  if (plan.turn !== latest && (!open || stopped(plan.turn))) return null;
  const foldDone = items.slice(at + 1).some((x) => x.kind === "user" && x.turn > plan.turn);
  return { plan, foldDone };
}

/** A plan counted: how many steps are done, which one is running (0-based, or null), how many there are. */
export type Steps = { done: number; current: number | null; total: number };

export function stepsOf(entries: PlanEntry[]): Steps {
  const at = entries.findIndex((e) => e.status === "in_progress");
  return { done: entries.filter((e) => e.status === "completed").length, current: at < 0 ? null : at, total: entries.length };
}

/** The items a plan is read from: the plans and the turns' marks, which a streamed word doesn't change. */
export const isPlanItem = (it: Item) => it.kind === "plan" || it.kind === "turn";

/*
  Whether the run that made a plan was stopped, as the chat's Plan card asks it (model.ts planStatus and planEnd, which
  plain Node can't load): the last mark of the plan's own turn, else the group's; stopped is any end but done.
*/
function stoppedRun(items: Item[], turn: number) {
  const marks = items.filter((x): x is Mark => x.kind === "turn");
  const status = marks.filter((m) => m.turn === turn).at(-1)?.status ?? (!marks.length ? undefined : marks.some((m) => m.status === "running") ? "running" : marks[marks.length - 1].status);
  return Boolean(status) && status !== "running" && status !== "done";
}

/** The plan a session's card counts: the chat's Plan card, so a finished plan of an older turn or a stopped run counts for nothing. */
export function planStepsOf(items: Item[]): Steps | null {
  const card = planCard(items, (turn) => stoppedRun(items, turn));
  return card && card.plan.entries.length ? stepsOf(card.plan.entries) : null;
}
