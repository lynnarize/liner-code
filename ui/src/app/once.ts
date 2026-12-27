/*
  "Only for the next message" in the model picker: what is picked while it is on runs one message, and the session goes on with its
  own model after it. The choice is this window's, by session, until that message is sent; the engine then keeps the way back
  (Thread.onceFrom), so a failed turn or a restart puts the session's own back too. It works within the session's tool, which keeps
  the conversation: another tool would take it over as text, twice. No React and no alias imports, so plain Node can test it.
*/
import type { OnceRun, Thread } from "../../../contracts/src/index.ts";
import { splitModel } from "../../../contracts/src/index.ts";

/** Who works, as the picker reads and changes it (Composer.tsx RunSettings): only what this looks at. */
export type Runs = { agent: string; sidekick?: string; model?: string; effort: string };
/** The pick for one message: a model ref, and the effort's stored word ("" is the tool's own default). */
export type Once = { ref: string; effort: string };

const kept = new Map<string, Once>();
export const onceKept = (threadId: string | undefined) => (threadId ? kept.get(threadId) : undefined);
export const keepOnce = (threadId: string, once: Once | undefined) => void (once ? kept.set(threadId, once) : kept.delete(threadId));

/** The word at the end of another tool's row while the switch is on, and why it isn't picked. */
export const OTHER_TOOL = "Another tool";
export const otherToolWords = (tool: string) => `One message can't go to another tool: turn “Just this once” off to move this session from ${tool}.`;

const same = (a: string, b: string) => splitModel(a).provider === splitModel(b).provider;

/** Whether a message is one turn the pick can run: Liner Code's own commands aren't (a goal is many turns, the others none of the session's). */
export const takesOnce = (text: string) => !/^\/(?:goal|reviewer|compact)\b/.test(text.trim());
export const KEPT_WORDS = { title: "This runs on the session's own model", note: "What you picked for one message waits for your next one." };

/** What the session runs by itself: while one message is on its way on another model, what it goes back to and not that one. `usual`: its agent's own effort, where the session has none. */
export function ownRuns<T extends Runs>(now: T, from: Thread["onceFrom"], usual = ""): T {
  if (!from) return now;
  return { ...now, ...(now.model === from.once ? { model: from.model } : {}), ...(from.onceEffort !== undefined && now.effort === from.onceEffort ? { effort: from.effort ?? usual } : {}) };
}

/** The pick that is on now: none in a pair, whose lead the switch says nothing of, and none once the session moved to another tool. `runs`: the model the session runs. */
export const onceNow = (own: Runs, runs: string, once: Once | undefined) => (once && !own.sidekick && same(once.ref, runs) ? once : undefined);
/** What the picker and the box show: the pick for one message in the session's place. */
export const shownRuns = <T extends Runs>(own: T, once: Once | undefined): T => (once ? { ...own, agent: `@${once.ref}`, model: undefined, effort: once.effort } : own);
/** What goes with the message: nothing where the pick is what the session runs anyway. */
export const onceSent = (own: Runs, runs: string, once: Once | undefined): OnceRun | undefined => (once && (once.ref !== runs || once.effort !== own.effort) ? { model: once.ref, effort: once.effort } : undefined);

/**
  Whether the switch stands in the card: while it is on, and once a model or a level picked since the card opened (`was`) differs from
  what the session ran then, so there is something one message could have to itself. Not with nothing picked, nor in a card that
  moved the session to another tool or into a pair, which the switch gives nothing back from (turnOnce). Fast isn't counted: it is
  the session's own, never one message's.
*/
export const onceOffered = (was: Runs & { runs: string }, now: Runs & { runs: string }, once: Once | undefined): boolean => Boolean(once) || Boolean(!now.sidekick && turnOnce(was, now).back);

/**
  The switch turned on. What you picked since the card opened (`was`) is for this message, so the session has back what it ran
  (`back`); with nothing picked yet, or in a card that moved the session to another tool or into a pair, it starts from what runs now.
*/
export function turnOnce(was: Runs & { runs: string }, now: Runs & { runs: string }): { once: Once; back?: Pick<Runs, "agent" | "model" | "effort"> } {
  const once = { ref: now.runs, effort: now.effort };
  const moved = was.agent !== now.agent || was.model !== now.model || was.effort !== now.effort;
  return moved && !was.sidekick && same(was.runs, now.runs) ? { once, back: { agent: was.agent, model: was.model, effort: was.effort } } : { once };
}

/**
  A change made in the picker while the switch is on. `once`: the pick for the message as it stands now, or null when the change is
  the session's (one of your agents, Fusion), which ends it. `rest`: what of it is the session's own. `refused`: a model of another tool.
*/
export function pickOnce<P extends Partial<Runs> & Record<string, unknown>>(once: Once, patch: P): { once: Once | null; rest?: Partial<P>; refused?: true } {
  const pair = patch.sidekick !== undefined || patch.tuning !== undefined || patch.sidekickEffort !== undefined;
  if (pair || (patch.agent !== undefined && !patch.agent.startsWith("@"))) return { once: null, rest: patch };
  const { agent, model: _model, sidekick: _side, effort, tuning: _tuning, sidekickEffort: _level, ...rest } = patch;
  const ref = agent?.slice(1);
  if (ref && !same(ref, once.ref)) return { once, refused: true };
  return { once: { ref: ref ?? once.ref, effort: effort ?? once.effort }, ...(Object.keys(rest).length ? { rest: rest as Partial<P> } : {}) };
}
