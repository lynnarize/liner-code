/*
  The edges of a turn a bot takes by itself (a wake, or a member's turn in a group): it is stopped past a time limit, or after a
  while with nothing from its tool, and the stop has a name the person reads ("made no progress for 5 minutes and was stopped").
  A turn the person started has no such edges: they can see it and stop it themselves. Anything said in the thread (an item put,
  a word streamed) counts as progress, as the runtime's own watchdog counts any word from the tool.
*/
import type { EngineEvent } from "../../contracts/src/index.ts";

export type Edges = {
  /** Stops watching: call it as the turn ends, however it ended. */
  done(): void;
  /** Why it was cut, once it was. */
  readonly cut?: string;
};

type Watch = {
  /** Listens to the engine's events (Store.on); returns the way to stop listening. */
  on(fn: (e: EngineEvent) => void): () => void;
  /** Stops the turn (BotsRuntime.stop). */
  stop(threadId: string): void;
  threadId: string;
  maxMs: number;
  quietMs: number;
  /** Told once, right before the stop, with the reason in words. */
  onCut?(why: string): void;
  /** For tests. */
  setTimeout?: typeof setTimeout;
  clearTimeout?: typeof clearTimeout;
};

/** How often a turn's edges are looked at. */
const BEAT_MS = 30_000;

const minutes = (ms: number) => (ms % 60_000 === 0 ? `${ms / 60_000} minute${ms === 60_000 ? "" : "s"}` : `${Math.round(ms / 1000)} seconds`);

/** Watches one turn in `threadId` from now: past `maxMs`, or `quietMs` with nothing said there, it is stopped and named. */
export function watchTurn(w: Watch): Edges {
  // Never what keeps a quitting engine up: a turn the quit cut isn't said to have ended, so nothing calls these off (runtime.ts shutdown).
  const later = (go: () => void, ms: number) => {
    const t = (w.setTimeout ?? setTimeout)(go, ms);
    (t as { unref?: () => void }).unref?.();
    return t;
  };
  const cancel = w.clearTimeout ?? clearTimeout;
  let cut: string | undefined;
  let over = false;
  const end = (why: string) => {
    if (over) return;
    cut = why;
    finish();
    w.onCut?.(why);
    w.stop(w.threadId);
  };
  // Counted a beat at a time, each as long as it was asked to be, whatever the clock says: a timer goes on while the computer sleeps,
  // so one that waited for the whole limit would stop a turn the moment the lid opens, before its tool can say a word. A cut for
  // silence is never early, and at most a beat late.
  let ran = 0;
  let quiet = 0;
  let heard = false;
  let timer: ReturnType<typeof setTimeout>;
  const beat = () => {
    const ms = Math.min(BEAT_MS, w.maxMs - ran, w.quietMs - quiet);
    timer = later(() => {
      ran += ms;
      quiet = heard ? 0 : quiet + ms;
      heard = false;
      if (ran >= w.maxMs) end(`ran past ${minutes(w.maxMs)} and was stopped`);
      else if (quiet >= w.quietMs) end(`made no progress for ${minutes(w.quietMs)} and was stopped`);
      else beat();
    }, ms);
  };
  beat();
  const off = w.on((e) => {
    if (!over && "threadId" in e && e.threadId === w.threadId && (e.type === "item" || e.type === "delta")) heard = true;
  });
  function finish() {
    if (over) return;
    over = true;
    cancel(timer);
    off();
  }
  return {
    done: finish,
    get cut() {
      return cut;
    },
  };
}
