/*
  The rules of Run checks on Instabox (InstaboxChecks.tsx), kept apart from its React so a test can read them with plain Node: when the button
  shows, which checks can move on the account's plan, whether its free place is taken, and what a check that waits there says.
*/
import type { InstaboxAccount, InstaboxState, PrCheck, RunnerPlan } from "../../../contracts/src/index.ts";

type Known = Pick<InstaboxState, "account" | "boxes" | "others"> | undefined;

/** Instabox runs a macOS job on a paid plan only. */
export const macsToo = (a: Pick<InstaboxAccount, "tier">) => a.tier !== "free";

/** The button shows for a private project with a check that can move, once Instabox is connected, and while no pull request moves them already. */
export function canMove(s: Known, plan: RunnerPlan | undefined): boolean {
  const a = s?.account;
  return Boolean(a && plan?.private && plan.canPush && !plan.open && plan.jobs.some((j) => j.os === "linux" || macsToo(a)));
}

/**
  The free plan has one place, and a computer there has it, asleep or not: Instabox would refuse the checks. `by` is that computer's name,
  where it is known; undefined while there is room. A paid plan has a place for a check beside its computers.
*/
export function freeFull(s: Known): { by?: string } | undefined {
  const a = s?.account;
  if (!a || a.tier !== "free" || a.max === undefined || a.have === undefined || a.have < a.max) return undefined;
  const by = s!.boxes.find((b) => b.stands !== "gone" && b.stands !== "elsewhere")?.name ?? s!.others?.[0]?.name;
  return by ? { by } : {};
}

/** Two minutes: a machine there starts well within that, so before it a queued check is only about to start. */
const STUCK_MS = 2 * 60_000;
/** What a check that waits for Instabox says once it has waited too long, or undefined for any other. */
export function stuckSaid(c: Pick<PrCheck, "instaboxSince"> | undefined, now = Date.now()): string | undefined {
  if (!c?.instaboxSince || now - c.instaboxSince < STUCK_MS) return undefined;
  const m = Math.floor((now - c.instaboxSince) / 60_000);
  return m < 60 ? `Queued ${m} min` : `Queued ${Math.floor(m / 60)} h`;
}
