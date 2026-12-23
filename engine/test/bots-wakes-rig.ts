/*
  What the wake tests share (bot-wakes.ts): an engine with Claude Code faked (bots-stand-in.ts), one bot, and the wakes' clock in
  the test's hands, so a routine is due when the test says. A wake's turn is told apart by its prompt.
*/
import type { BotRoutine, EngineEvent, WakeRun, WakeWhen } from "../../contracts/src/index.ts";
import type { McpResult } from "../src/agent-tools.ts";
import { boot, fake, makeBot, until, type Engine, type Work } from "./bots-stand-in.ts";

/** What a tool answered, in words. */
export const said = (r: McpResult) => (r.content[0]?.type === "text" ? r.content[0].text : "");

/** A Wednesday morning, local time. */
export const WEDNESDAY = new Date(2026, 11, 16, 10, 0, 0).getTime();
export const MIN = 60_000;
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
/** A routine's wake prompt, and a wait's. */
export const ROUTINE = /your routine “/;
export const WAIT = /the wait you set/;

/** `groupsOn`: for a test with a group chat in it, whatever the app's switch says (contracts GROUPS_ON). */
export async function rig(work: Work = (_t, sink) => sink.text("OK."), groupsOn?: boolean) {
  const f = fake(work);
  const e = boot(undefined, groupsOn);
  const bot = await makeBot(e);
  const clock = { now: WEDNESDAY };
  e.bots.wakes.now = () => clock.now;
  const notes: Extract<EngineEvent, { type: "notify" }>[] = [];
  e.store.on((x) => void (x.type === "notify" && notes.push(x)));
  return { f, e, bot, clock, notes };
}
export type Rig = Awaited<ReturnType<typeof rig>>;

/** A routine of the bot's, added as the person's New routine does. */
export const addRoutine = (e: Engine, botId: string, o: Partial<{ title: string; what: string; when: WakeWhen; atLimit: "wait" | "skip"; missed: "skip" | "once"; weekCap: number; projectId: string }> = {}) =>
  e.call<BotRoutine>("bots.addRoutine", { botId, title: o.title ?? "Morning note", what: o.what ?? "Write me a short morning note.", when: o.when ?? { kind: "every", minutes: 60 }, ...(o.atLimit ? { atLimit: o.atLimit } : {}), ...(o.missed ? { missed: o.missed } : {}), ...(o.weekCap ? { weekCap: o.weekCap } : {}), ...(o.projectId ? { projectId: o.projectId } : {}) });

export const routineOf = (e: Engine, id: string) => e.store.botRoutines.find((r) => r.id === id)!;
export const runsOf = (e: Engine, routineId: string): WakeRun[] => e.store.wakeRuns.filter((r) => r.routineId === routineId);

/** Makes a routine due now and lets the schedule look. */
export async function dueNow(r: Rig, routineId: string) {
  r.e.store.putRoutine({ ...routineOf(r.e, routineId), nextAt: r.clock.now - 1000 });
  await r.e.bots.wakes.tick(r.clock.now);
}

/** Waits until a routine's newest run has ended (not due, waiting or running). */
export const ended = (e: Engine, routineId: string, what = "the run ended") => until(() => {
  const last = runsOf(e, routineId).at(-1);
  return Boolean(last && !["due", "running", "waiting"].includes(last.state)) && !e.runtime.isRunning(e.store.bot(last!.botId).threadId);
}, what);

/** The prompts a wake's turns were sent. */
export const wakesSent = (f: ReturnType<typeof fake>) => f.texts.filter((x) => ROUTINE.test(x.text) || WAIT.test(x.text)).map((x) => x.text);
