/*
  "Ask Keel to review" at the foot of a session's Changes (AskReview.tsx): which bots can be asked, which of them is offered by
  name, and what the button says while that one reads and after. No React, so plain Node can test it.
*/
import type { Bot, BotTask, Thread } from "../../../contracts/src/index.ts";
import { readsChanges } from "../../../contracts/src/index.ts";

type S = Pick<Thread, "id" | "projectId" | "turns" | "remote" | "sideOf" | "security" | "bot" | "work">;

/** The bots that may read this session's change (engine/src/bot-review.ts refuses the rest): yours that live here, are let into its project and didn't do the work, the ones whose job is reading changes first. */
export function reviewersFor(t: S, bots: readonly Bot[]): Bot[] {
  if (t.remote || t.sideOf || t.security || t.bot !== undefined) return [];
  const can = bots.filter((b) => !b.retired && !b.lives && b.id !== t.work?.botId && (!b.folders || b.folders.includes(t.projectId)));
  return [...can.filter(readsChanges), ...can.filter((b) => !readsChanges(b))];
}

/** The newest review of this session a bot was asked for. */
export const reviewOf = (t: Pick<S, "id">, tasks: readonly BotTask[]) => tasks.filter((x) => x.reviews?.threadId === t.id).reduce<BotTask | undefined>((a, x) => (!a || x.createdAt >= a.createdAt ? x : a), undefined);

/**
  What stands at the foot. `one`: a button that asks this bot. `pick`: none of them is there for reviewing, so you choose. `going`
  and `read`: how the last one stands, opening `open` (its session, or the bot's chat while it waits for an answer of yours); the
  session has had a turn since `read` was made when `old`, and then it can be asked again.
*/
export type ReviewFoot = { kind: "one"; bot: Bot; label: string } | { kind: "pick"; bots: Bot[]; label: string } | { kind: "going" | "read"; bot: Bot; label: string; open: string; asks?: true };
export function reviewFoot(t: S, bots: readonly Bot[], tasks: readonly BotTask[], threads: readonly Pick<Thread, "id" | "status">[]): ReviewFoot | undefined {
  const last = reviewOf(t, tasks);
  const who = last && bots.find((b) => b.id === last.botId && !b.retired);
  if (last && who) {
    const at = threads.find((x) => x.id === last.threadId);
    if (last.state === "line") return { kind: "going", bot: who, label: last.ask ? `${who.name} asks which model to use` : `${who.name} reviews it next`, open: who.threadId, ...(last.ask ? { asks: true as const } : {}) };
    if (last.state === "working") return at?.status === "waiting" ? { kind: "going", bot: who, label: `${who.name} asks you`, open: at.id, asks: true } : { kind: "going", bot: who, label: `${who.name} is reviewing`, open: at?.id ?? who.threadId };
    if (last.state === "done" && at && last.reviews!.turns >= t.turns) return { kind: "read", bot: who, label: `${who.name} reviewed it`, open: at.id };
  }
  const can = reviewersFor(t, bots).filter((b) => !b.paused);
  if (!can.length) return undefined;
  // The one that read it before is asked again, whatever its job says: you chose it.
  const again = last?.state === "done" ? can.find((b) => b.id === last.botId) : undefined;
  if (again) return { kind: "one", bot: again, label: `Ask ${again.name} again` };
  return readsChanges(can[0]) ? { kind: "one", bot: can[0], label: `Ask ${can[0].name} to review` } : { kind: "pick", bots: can, label: "Ask a bot to review" };
}
