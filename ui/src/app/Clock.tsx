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

const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
  One digit's window. At rest it holds the digit it says and nothing else, set as the words beside it are, so nothing can stand over it or
  cut it. As the digit changes the last one comes back for the length of the roll, over the new one, and is taken away as the roll ends.
*/
function Wheel({ digit, turnsIn }: { digit: string; turnsIn: boolean }) {
  const [at, setAt] = useState<{ digit: string; was?: string; turn: number }>({ digit, was: turnsIn && !still() ? "" : undefined, turn: 0 });
  if (at.digit !== digit) setAt({ digit, was: still() ? undefined : at.digit, turn: at.turn + 1 });
  const turns = at.was !== undefined;
  return (
    <span className="lc-clk-d" data-turn={turns || undefined} onAnimationEnd={turns ? () => setAt((a) => ({ ...a, was: undefined })) : undefined}>
      <i key={at.turn}>{at.digit}</i>
      {turns && <u key={`was-${at.turn}`}>{at.was}</u>}
    </span>
  );
}
