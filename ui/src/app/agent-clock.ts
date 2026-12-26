/*
  When the times on the agents' rows move on (TeamRow.tsx): every 10 seconds while one of them is under a minute, then once a
  minute. The digits are written still; only the chat's own live line counts seconds. One timer serves every row on screen, and
  there is none while nobody shown works or the window is hidden. No React, so engine/test/team-list.test.ts runs it.
*/

/** How long until the first of these times says something new: its next ten seconds under a minute, its next whole minute after. */
export const nextChange = (since: readonly number[], now: number): number =>
  Math.min(
    ...since.map((at) => {
      const age = Math.max(0, now - at);
      const step = age < 60_000 ? 10_000 : 60_000;
      return step - (age % step);
    }),
  );

type Host = { now: () => number; set: (run: () => void, ms: number) => unknown; clear: (timer: unknown) => void; hidden: () => boolean };
/** The one timer. `watch` hands it the times one place shows and what to do as one of them moves on; `wake` is for the window coming back or going. */
export function agentClock(host: Host) {
  const shown = new Map<() => void, readonly number[]>();
  let timer: unknown;
  const plan = () => {
    if (timer !== undefined) host.clear(timer);
    timer = undefined;
    const since = [...shown.values()].flat();
    if (!since.length || host.hidden()) return;
    // A little past the mark, so the time read then is the new one.
    timer = host.set(tell, nextChange(since, host.now()) + 20);
  };
  const tell = () => {
    timer = undefined;
    for (const move of [...shown.keys()]) move();
    plan();
  };
  return {
    watch(since: readonly number[], move: () => void): () => void {
      if (!since.length) return () => {};
      shown.set(move, since);
      plan();
      return () => {
        shown.delete(move);
        plan();
      };
    },
    /** Hidden, the timer goes; seen again, every time is put right at once. */
    wake: () => (host.hidden() ? plan() : tell()),
  };
}
