/*
  Sessions that go on by themselves once a sign-in you started is done (StopCard.tsx): the press on their card said so, so it
  holds whichever session or page is open meanwhile, and not only while that card is on screen. A session goes on once, only
  after its tool was seen out and then in, and only if it still stands where that sign-in stopped it.
*/

/** How often the tools are asked whether they are signed in while a sign-in is under way, and for how long. */
export const LOOK_MS = 8_000;
export const LOOK_FOR_MS = 10 * 60_000;

export type SignInDeps = {
  /** What the tool says of itself now; undefined when it can't say. */
  signedIn: (provider: string) => boolean | undefined;
  /** Whether the session still stands where this tool's refused sign-in stopped it. */
  stopped: (threadId: string, provider: string) => boolean;
  /** Asks the tools again. */
  look: () => void;
  goOn: (threadId: string) => void;
  /** Watches while anything waits; hands back how to stop. */
  watch: (check: () => void, look: () => void) => () => void;
  now: () => number;
};

export function signInWaits(d: SignInDeps) {
  const asked = new Map<string, { provider: string; until: number; out: boolean; went: boolean }>();
  const heard = new Set<() => void>();
  let stop: (() => void) | undefined;
  const settle = () => {
    if (!asked.size) (stop?.(), (stop = undefined));
    for (const fn of heard) fn();
  };
  const look = () => {
    if ([...asked.values()].some((x) => !x.went && d.now() < x.until)) d.look();
  };
  const check = () => {
    let changed = false;
    for (const [id, x] of [...asked]) {
      if (!d.stopped(id, x.provider)) {
        changed = asked.delete(id);
        continue;
      }
      if (x.went) continue;
      const is = d.signedIn(x.provider);
      if (is === false) x.out = true;
      else if (is && x.out) {
        x.went = changed = true;
        d.goOn(id);
      }
    }
    if (changed) settle();
  };
  return {
    ask(threadId: string, provider: string) {
      asked.set(threadId, { provider, until: d.now() + LOOK_FOR_MS, out: d.signedIn(provider) === false, went: false });
      stop ??= d.watch(check, look);
      settle();
    },
    /** Whether Sign in was pressed for this session's tool, and it hasn't gone on from it. */
    has: (threadId: string, provider: string) => asked.get(threadId)?.provider === provider,
    subscribe(fn: () => void) {
      heard.add(fn);
      return () => void heard.delete(fn);
    },
    check,
  };
}
