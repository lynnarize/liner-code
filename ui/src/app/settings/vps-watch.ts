/*
  Make it safer goes on for minutes after its pop-up (AddVps.tsx) was closed, so how it ended is said in a toast. This reads the runs that were left
  behind, all of them on one timer that is there only while there is one, and says each end once. What it reads by and says it with are given to it, and it
  imports no view, so plain Node can test it (engine/test/vps-ui.test.ts).
*/
import type { VpsRun } from "../../../../contracts/src/vps.ts";
import { lostToast, saferGoes, saferToast, type SaferSaid } from "./vps-words.ts";

/** One left behind: its run, and what the server is called in the toast. */
export type LeftRun = { runId: string; address: string };
export type WatchBy = {
  read: (runId: string) => Promise<VpsRun>;
  /** Presses Make it safer again, for the toast's Try again. */
  again: (runId: string) => Promise<unknown>;
  say: (said: SaferSaid, retry?: () => void) => void;
  /** Whether a read failed only as the engine is away for a moment. */
  away: (e: unknown) => boolean;
  every: number;
};

export function saferWatch(by: WatchBy) {
  const left = new Map<string, LeftRun>();
  /** Being read now: an answer that takes longer than the timer is not asked for twice. */
  const asked = new Set<string>();
  let timer: ReturnType<typeof setInterval> | undefined;
  const drop = (id: string) => {
    left.delete(id);
    if (!left.size) timer = void clearInterval(timer);
  };
  const look = (w: LeftRun) => {
    if (asked.has(w.runId)) return;
    asked.add(w.runId);
    void by.read(w.runId).then(
      (r) => {
        asked.delete(w.runId);
        const s = r.ready?.safer;
        if (left.get(w.runId) !== w || saferGoes(s)) return;
        drop(w.runId);
        const said = s && saferToast(s, w.address);
        if (said) by.say(said, said.bad ? () => retry(w) : undefined);
      },
      (e: unknown) => {
        asked.delete(w.runId);
        if (left.get(w.runId) !== w || by.away(e)) return;
        drop(w.runId);
        by.say(lostToast(w.address));
      },
    );
  };
  const watch = (w: LeftRun) => {
    if (left.has(w.runId)) return;
    left.set(w.runId, w);
    timer ??= setInterval(() => left.forEach(look), by.every);
    look(w);
  };
  // Watched only once the press was taken: read before that, it would still stand as it ended.
  const retry = (w: LeftRun) => void by.again(w.runId).then(() => watch({ ...w }), (e: unknown) => by.say({ title: lostToast(w.address).title, line: e instanceof Error ? e.message : String(e), bad: true }));
  return { watch, /** How many it reads. */ count: () => left.size };
}
