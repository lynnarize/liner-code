/*
  What the window is given of bots' work as it connects (api.ts snapshot). All of it stays on disk as it is, and a piece whose
  session is still there is kept for good, so what each one carries is what the first snapshot of the app grows by with every piece
  of work a bot ever did. A brief is up to 8,000 characters and no screen shows it: a work session has it as its first message, a
  plan's card shows each row's title, and Try again and Start go by what the engine keeps. So work that has ended, plans that have
  started or were replaced, and waits that are over come without what was asked in them, as an empty text.
*/
import type { BotPlan, BotTask, BotWait } from "../../contracts/src/index.ts";
import { isEnd } from "./bots.ts";

export const tasksShown = (list: readonly BotTask[]): BotTask[] => list.map((t) => (isEnd(t.state) && t.brief ? { ...t, brief: "" } : t));
export const plansShown = (list: readonly BotPlan[]): BotPlan[] => list.map((p) => (p.state === "started" || p.state === "replaced" ? { ...p, rows: p.rows.map((r) => (r.brief ? { ...r, brief: "" } : r)) } : p));
export const waitsShown = (list: readonly BotWait[]): BotWait[] => list.map((w) => (w.state !== "waiting" && w.request ? { ...w, request: "" } : w));
