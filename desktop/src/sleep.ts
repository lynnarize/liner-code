/*
  The Mac falls asleep and wakes (contracts/src/trips.ts): sessions at work may go on on a server of the person's, and "go" has to be
  heard before the network goes. macOS waits for a program that asked to be told, up to 30 seconds; the addon holds the sleep, the engine
  is asked, and the sleep is let go of as it answers, or after TRIP_SLEEP_MS whatever it does: once for each sleep, also when the engine
  is stuck or gone. With no session that can go the engine answers in a few milliseconds, so the lid feels as ever.

  Without the addon there is no hold: Electron's own word of a sleep comes too late to be waited for, and most sessions wait for the Mac.

  A wake counts once the display is on. A Mac also wakes for seconds with its lid shut, to look for mail and the like, and a session
  called home then would come back to a Mac that is asleep again.
*/
import { TRIP_SLEEP_MS, tripsSwitch } from "../../contracts/src/index.ts";

export type SleepAddon = {
  /** Tells of each sleep, which waits for letSleep, and of each wake. False where the system won't tell. */
  watchSleep(onSleep: () => void, onWake: () => void): boolean;
  /** Lets the sleep that was told go on. Nothing when none waits. */
  letSleep(): void;
  displayAsleep(): boolean;
};
type Parts = {
  mac: Partial<SleepAddon> | null;
  /** Electron's powerMonitor, for where the addon isn't there. */
  monitor: { on(event: "suspend" | "resume", f: () => void): unknown };
  tell: (method: "trips.sleep" | "trips.wake", ms: number) => Promise<unknown>;
  ms?: number;
};

/** Whether sessions go by themselves as the Mac sleeps: the same switch the engine goes by. */
export const tripsOn = (env: NodeJS.ProcessEnv = process.env) => tripsSwitch(env);

/** Starts listening. What it gives back is said on each unlock and as a window gets the focus: a wake the system told of while the display was still off is caught up there. */
export function holdSleep({ mac, monitor, tell, ms = TRIP_SLEEP_MS }: Parts): { awake(): void } {
  const asleep = () => {
    try {
      return mac?.displayAsleep?.() ?? false;
    } catch {
      return false;
    }
  };
  const awake = () => {
    if (!asleep()) void tell("trips.wake", 5000).catch(() => {});
  };
  const sleeps = () => {
    let held = true;
    const go = () => {
      if (!held) return;
      held = false;
      clearTimeout(timer);
      mac!.letSleep!();
    };
    const timer = setTimeout(go, ms);
    // Whatever it throws, now or later, the sleep goes on.
    void Promise.resolve()
      .then(() => tell("trips.sleep", ms))
      .catch(() => {})
      .then(go);
  };
  const told = Boolean(mac?.watchSleep && mac.letSleep) && mac!.watchSleep!(sleeps, awake);
  if (!told) {
    monitor.on("suspend", () => void tell("trips.sleep", ms).catch(() => {}));
    monitor.on("resume", awake);
  }
  return { awake };
}
