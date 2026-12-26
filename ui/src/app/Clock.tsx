/*
  A running time as a mechanical stopwatch shows it (board Mark, 2026-12-26): every digit is a wheel in a small window. It holds
  still, then clicks over, and full wheels carry the next one with them; nothing springs or overshoots. The words are stopwatch.ts's.
  One timer aimed at each second, and none while the window is hidden or the time stands. The time is always read off the
  computer's clock, never counted up, so it is right again the moment the window is back or the computer wakes.
  Styles: clock.css (class prefix lc-clk).
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import { stopwatch, untilNext, wheels } from "./stopwatch.ts";
import "./clock.css";

/** A running time as a stopwatch's wheels; stands still when `running` is false. `since` in ms, `secs` for a stopped one. */
export function Clock({ since, running, secs }: { since: number; running: boolean; secs?: number }): ReactNode {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    let timer = 0;
    const read = () => {
      window.clearTimeout(timer);
      const at = Date.now();
      setNow(at);
      if (!document.hidden) timer = window.setTimeout(read, untilNext(since, at));
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => (window.clearTimeout(timer), document.removeEventListener("visibilitychange", read));
  }, [since, running]);
  // A wheel that comes while the clock is up (the minutes, at the first full one) turns in with the rest; those it starts with stand.
  const up = useRef(false);
  useEffect(() => void (up.current = true), []);
  const said = !running && secs !== undefined ? secs : (now - since) / 1000;
  return (
    <span className="lc-clk">
      {/* Read as words, and only when you come to it: no live region, or it would be said every second. */}
      <span className="l-sr-only">{stopwatch(said)}</span>
      <span className="lc-clk-w" aria-hidden>
        {wheels(said).map((p) => ("digit" in p ? <Wheel key={p.key} digit={p.digit} turnsIn={up.current} /> : <span key={p.key}>{p.text}</span>))}
      </span>
    </span>
  );
}

/** One digit's window: the digit it said last and the one it says, the strip rolling from the first to the second as the digit changes. */
function Wheel({ digit, turnsIn }: { digit: string; turnsIn: boolean }) {
  const [at, setAt] = useState<{ digit: string; was?: string; turn: number }>({ digit, was: turnsIn ? "" : undefined, turn: 0 });
  if (at.digit !== digit) setAt({ digit, was: at.digit, turn: at.turn + 1 });
  return (
    <span className="lc-clk-d">
      <i key={at.turn} data-turn={at.was !== undefined || undefined}>
        {at.was !== undefined && <u>{at.was}</u>}
        <u>{at.digit}</u>
      </i>
    </span>
  );
}
