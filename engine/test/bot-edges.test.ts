/*
  The edges of a turn a bot takes by itself (engine/src/bot-edges.ts), with the clock in the test's hands: time the computer slept is no
  silence of the tool's, and awake time still counts in full. How the edges end a turn in a chat is in bots-groups-edges.test.ts. Run
  with `node --test engine/test/bot-edges.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { EngineEvent } from "../../contracts/src/index.ts";
import { watchTurn } from "../src/bot-edges.ts";

const MIN = 60_000;

/** A clock whose timers go on while the computer sleeps, as Node's do on a Mac: `awake` runs what comes due as it does, `asleep` only once it wakes. */
function clock() {
  let now = 0;
  let n = 0;
  const all = new Map<number, { at: number; go: () => void }>();
  const run = () => {
    for (;;) {
      const next = [...all].filter(([, t]) => t.at <= now).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) return;
      all.delete(next[0]);
      next[1].go();
    }
  };
  return {
    setTimeout: ((go: () => void, ms: number) => (all.set(++n, { at: now + ms, go }), n)) as unknown as typeof setTimeout,
    clearTimeout: ((id: number) => void all.delete(id)) as unknown as typeof clearTimeout,
    awake(ms: number) {
      for (let i = 0; i < ms; i += 1000) (now += 1000), run();
    },
    asleep(ms: number) {
      now += ms;
      run();
    },
    get left() {
      return all.size;
    },
  };
}
/** A turn watched with a wake's own edges, seven quiet minutes and twenty in all; `word` is one from its tool. */
function watched() {
  const c = clock();
  const hear = new Set<(e: EngineEvent) => void>();
  const stopped: string[] = [];
  const edges = watchTurn({ on: (fn) => (hear.add(fn), () => hear.delete(fn)), stop: (id) => void stopped.push(id), threadId: "t", maxMs: 20 * MIN, quietMs: 7 * MIN, setTimeout: c.setTimeout, clearTimeout: c.clearTimeout });
  return { c, edges, stopped, hear, word: (threadId = "t") => hear.forEach((fn) => fn({ type: "delta", threadId } as unknown as EngineEvent)) };
}

test("A turn that spoke just before the lid was shut isn't stopped as the computer wakes, an hour or a night later", () => {
  for (const night of [60 * MIN, 9 * 60 * MIN]) {
    const w = watched();
    w.c.awake(MIN);
    w.word();
    w.c.asleep(night);
    assert.equal(w.edges.cut, undefined, "its tool was as asleep as it was");
    w.word();
    w.c.awake(5 * MIN);
    assert.deepEqual([w.edges.cut, w.stopped], [undefined, []]);
    w.edges.done();
    assert.deepEqual([w.c.left, w.hear.size], [0, 0], "nothing is left watching once it ends");
  }
});

test("Seven awake minutes with nothing said still stop a turn, never sooner, and so do twenty minutes of talk", () => {
  const quiet = watched();
  quiet.c.awake(2 * MIN + 10_000);
  quiet.word();
  quiet.word("another chat");
  quiet.c.awake(7 * MIN - 1000);
  assert.equal(quiet.edges.cut, undefined, "never before seven minutes of silence");
  quiet.c.awake(31_000);
  assert.equal(quiet.edges.cut, "made no progress for 7 minutes and was stopped");
  assert.deepEqual(quiet.stopped, ["t"], "stopped once");
  const long = watched();
  for (let i = 0; i < 19; i++) (long.word(), long.c.awake(MIN));
  assert.equal(long.edges.cut, undefined);
  long.word();
  long.c.awake(MIN);
  assert.equal(long.edges.cut, "ran past 20 minutes and was stopped");
  assert.deepEqual(long.stopped, ["t"]);
});
