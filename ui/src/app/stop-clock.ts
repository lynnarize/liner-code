/*
  The clock in Stop (lit sheets, 2026-12-12): while a turn runs, the message box's Stop holds the red square and how long the
  turn has run, "0:08". When it began is what the timeline already holds (the running turn's own mark), so the engine keeps
  nothing new for it. No React and no alias imports, so plain Node can test it (engine/test/stop-clock.test.ts).
*/
import type { Item } from "../../../contracts/src/index.ts";

/**
  When the running turn began: the newest turn mark that is a turn of its own (a part, such as the lead fixing what the
  Reviewer found, carries on the turn before it, as the timeline draws it), if a turn is running at all. Undefined when
  nothing runs, so Stop shows its square alone.
*/
export function turnStartOf(items: readonly Item[]): number | undefined {
  let running = false;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind !== "turn") continue;
    if (it.status === "running") running = true;
    if (!it.part) return running ? it.at : undefined;
  }
  return undefined;
}

/** Whole seconds run from `from` to `now`, never below 0. */
export const runFor = (from: number, now: number) => Math.max(0, Math.floor((now - from) / 1000));

const two = (n: number) => String(n).padStart(2, "0");

/** The clock's face: m:ss under an hour ("0:08", "12:05"), h:mm:ss from an hour ("1:02:03"). */
export function clockWords(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The same time said plainly for a screen reader: "8 seconds", "1 minute 2 seconds", "1 hour 2 minutes" (seconds left out from an hour). */
export function clockSaid(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return m ? `${unit(h, "hour")} ${unit(m, "minute")}` : unit(h, "hour");
  if (m > 0) return s % 60 ? `${unit(m, "minute")} ${unit(s % 60, "second")}` : unit(m, "minute");
  return unit(s, "second");
}
