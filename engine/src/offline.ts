/*
  The computer has no internet: what was sent waits, and a turn the lost line cut goes on by itself when it is back.
  The app says so (net.online), since the window hears it from the system at once and asks nobody: no request is made to find
  out. Offline is the whole computer's, never one service that is down: that one is the turn's own error, as it always was.
  A tool that answers from this computer (a model of its own on localhost, the Demo) needs no line, so nothing of its waits.

  The app says it again every half a minute while it lasts. A window that closed can't say the line is back, so an engine that
  hears nothing for OFFLINE_STALE_MS takes it as back: at worst a turn then fails with its own error, as before.

  What waits is kept on the sessions themselves (TurnProblem.waits, QueuedMessage.offline), and an engine that starts puts it in
  here again. The app may have said the line is there before that, so what comes in then starts the same short wait.
*/

/** How long the app's word that there is no internet stands without being said again. */
export const OFFLINE_STALE_MS = 90_000;
/** How long after the line is back before anything goes: the first request beats the name lookup otherwise. */
export const OFFLINE_SETTLE_MS = 3_000;

export type OfflineHooks = {
  /** A turn the lost line cut goes on, if it still may (runtime.ts afterOffline). */
  goOn: (threadId: string, turn: number) => void;
  /** What was sent to a session meanwhile goes, as it would have with a line. */
  drain: (threadId: string) => void;
  /** The line is back, and what was cut or held has been seen to: the bots give what waited for it (bots.ts start). */
  done?: () => void;
};

export class Offline {
  private off = false;
  /** The app's last word; unset while it has said none. */
  private said: boolean | undefined;
  private stale: ReturnType<typeof setTimeout> | undefined;
  private settle: ReturnType<typeof setTimeout> | undefined;
  /** Turns the lost line cut, by session: the turn it was, so one with a turn since is left alone. */
  private cuts = new Map<string, number>();
  /** Sessions with a message that waits for the line. */
  private held = new Set<string>();
  /** What else waits for the line, each run once as it is back. */
  private then = new Set<() => void>();
  private readonly hooks: OfflineHooks;
  private readonly wait: { stale: number; settle: number };
  constructor(hooks: OfflineHooks, wait = { stale: OFFLINE_STALE_MS, settle: OFFLINE_SETTLE_MS }) {
    this.hooks = hooks;
    this.wait = wait;
  }

  /** Whether the computer has no internet now, as far as the app has said. */
  get now() {
    return this.off;
  }

  /** The app's word. Back, everything that waited goes a moment later, unless the line went again meanwhile. */
  tell(online: boolean) {
    clearTimeout(this.stale);
    this.stale = undefined;
    this.said = online;
    if (!online) {
      this.off = true;
      clearTimeout(this.settle);
      this.settle = undefined;
      this.stale = setTimeout(() => this.tell(true), this.wait.stale);
      this.stale.unref?.();
      return;
    }
    if (this.settle || (!this.off && !this.cuts.size && !this.held.size && !this.then.size)) return;
    // Still off until then: a message sent in between waits with the rest rather than fail on a line that is only just up.
    this.settle = setTimeout(() => this.back(), this.wait.settle);
    this.settle.unref?.();
  }

  /** A turn that failed as the line was gone: it goes on when the line is back. */
  cut(threadId: string, turn: number) {
    this.cuts.set(threadId, turn);
    this.soon();
  }
  /** Whether a session's cut turn waits for the line. */
  waits(threadId: string) {
    return this.cuts.has(threadId);
  }
  /** A message to this session waits in its queue for the line. */
  hold(threadId: string) {
    this.held.add(threadId);
    this.soon();
  }
  /** Runs `go` once the line is back. */
  whenBack(go: () => void) {
    this.then.add(go);
    this.soon();
  }
  /** A session's cut turn waits no more: the person sent it on without the line. */
  let(threadId: string) {
    this.cuts.delete(threadId);
  }
  /**
    Something came to wait while nothing says the line is gone, as an engine that starts registers what waited before it: the
    app may have said online already and won't say it again. With no word from an app at all, silence counts as it always does.
  */
  private soon() {
    if (this.off || this.settle) return;
    if (this.said) return this.tell(true);
    this.stale ??= setTimeout(() => this.tell(true), this.wait.stale);
    this.stale.unref?.();
  }

  private back() {
    this.settle = undefined;
    this.off = false;
    const cuts = [...this.cuts];
    const held = [...this.held];
    const then = [...this.then];
    this.cuts.clear();
    this.held.clear();
    this.then.clear();
    // One session that can't go on never keeps the others waiting.
    const each = (go: () => void) => {
      try {
        go();
      } catch (e) {
        console.error("[offline] back", e);
      }
    };
    for (const [id, turn] of cuts) each(() => this.hooks.goOn(id, turn));
    // A cut turn that went on sends its queue as it ends, so only the rest are asked here.
    for (const id of held) each(() => this.hooks.drain(id));
    for (const go of then) each(go);
    each(() => this.hooks.done?.());
  }

  stop() {
    clearTimeout(this.stale);
    clearTimeout(this.settle);
  }
}

/** Whether an endpoint's address is this computer's own, so its models answer with no internet. */
export function onThisComputer(url: string | undefined) {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return host === "localhost" || host.endsWith(".localhost") || host === "::1" || /^127\./.test(host) || host === "0.0.0.0";
  } catch {
    return false;
  }
}
