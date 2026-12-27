/*
  Who used the plan this week: the longest window of a bot's tool as the tool says it (how full, when it resets), shared out by the
  tokens Liner counted in that window for each bot (its chats and its work) and for the person's own sessions. The plan only says how
  full it is, so each part is Liner's estimate; what the tool was used for outside Liner is in the person's part.
*/
import type { Bot, LimitWindow, PlanShares, Thread, ToolLimits, UsageRecord } from "../../contracts/src/index.ts";
import { planWord, wakeTokens, windowsOf } from "../../contracts/src/index.ts";
import { agentNow } from "./bot-backup.ts";
import type { Store } from "./store.ts";

const LONG: Record<string, number> = { session: 300, weekly: 7 * 24 * 60, monthly: 30 * 24 * 60 };
const lengthOf = (w: LimitWindow) => w.minutes ?? LONG[w.kind ?? ""] ?? (/week/i.test(w.label) ? LONG.weekly : LONG.session);
/** The longest window of a plan, the week's where there is one. */
export const longWindow = (windows: readonly LimitWindow[]) => [...windows].sort((a, b) => lengthOf(b) - lengthOf(a) || b.usedPercent - a.usedPercent)[0];

export function sharesOf(w: LimitWindow, records: readonly UsageRecord[], botOf: (threadId: string) => string | undefined, plan: string): PlanShares {
  const by = new Map<string, number>();
  let all = 0;
  for (const r of records) {
    const n = wakeTokens(r);
    all += n;
    const bot = botOf(r.threadId);
    if (bot) by.set(bot, (by.get(bot) ?? 0) + n);
  }
  const percent = Math.round(Math.max(0, Math.min(100, w.usedPercent)));
  const bots = [...by].map(([botId, n]) => ({ botId, percent: all ? Math.round((n / all) * percent) : 0 })).filter((x) => x.percent > 0).sort((a, b) => b.percent - a.percent);
  return { label: w.label, plan, percent, ...(w.resetsAt ? { resetsAt: w.resetsAt } : {}), bots, you: Math.max(0, percent - bots.reduce((n, x) => n + x.percent, 0)) };
}

/** Whose each session is, of the bots': its own chat's, and its work's. A helper's session is no bot's (Thread.work): it has no bot's name or memory, and `botId` there is only who leads it. */
export const threadBots = (threads: readonly Pick<Thread, "id" | "bot" | "work">[]) => new Map(threads.flatMap((t) => (t.bot !== undefined ? [[t.id, t.bot] as const] : t.work && !t.work.helper ? [[t.id, t.work.botId] as const] : [])));

export function planShares(store: Store, b: Bot, limits: ToolLimits | undefined, now = Date.now()): PlanShares | null {
  const w = longWindow(windowsOf(limits, agentNow(b)));
  if (!w) return null;
  const from = (w.resetsAt && w.resetsAt > now ? w.resetsAt : now) - lengthOf(w) * 60_000;
  const provider = /^@([\w.-]+):/.exec(agentNow(b))?.[1] ?? "";
  const owner = threadBots(store.threads);
  const shown = w.resetsAt !== undefined && w.resetsAt <= now ? { ...w, usedPercent: 0, resetsAt: undefined } : w;
  return sharesOf(shown, store.usage(from).filter((r) => r.provider === provider && r.at >= from && (!limits?.models || r.model.startsWith(`${limits.models}/`))), (id) => owner.get(id), planWord(agentNow(b), limits?.plan) ?? "plan");
}
