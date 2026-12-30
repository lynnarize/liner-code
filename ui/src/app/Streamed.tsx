/*
  A reply as it is written, a word or two a frame (words-in.ts). The markdown is the library's own (liner/pro/ai-kit/markdown.tsx):
  only the clock that says how much of it shows is the app's. What doesn't stream is still drawn by the library's StreamedMarkdown.
*/
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createMarkdownParser, renderMarkdown } from "@liner/pro/ai-kit/markdown";
import { prefersReducedMotion } from "@liner/lib/spring";
import "@liner/pro/ai-kit/ai-kit.css";
import { FADED_MS, newClock, wordsAt, type Shown } from "./words-in.ts";

type Props = {
  text: string;
  /** More of it is still coming. */
  streaming: boolean;
  /** False: all of it is there at once (one that was written before you looked). */
  animate: boolean;
  /** Words a second (reveal-speed.ts). */
  speed: number;
  /** More of it shows, for the chat to follow its end. */
  onGrow?: () => void;
  className?: string;
};

/** How much of the start of both is the same. */
const sameStart = (a: string, b: string) => {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
};

/** Memoised: a reply that didn't change doesn't redraw while another one streams. */
export const StreamedWords = memo(function StreamedWords({ text, streaming, animate, speed, onGrow, className }: Props) {
  const instant = !animate || prefersReducedMotion();
  const [shown, setShown] = useState<Shown>({ end: instant ? text.length : 0, pieces: [] });
  const [settled, setSettled] = useState(instant);
  const [was, setWas] = useState({ text, instant });
  if (was.text !== text || was.instant !== instant) {
    setWas({ text, instant });
    // All of it was there: it goes on from its end. Words already shown were rewritten (a tag taken out as it closed): it goes on from what is still the same.
    if (was.instant) setShown({ end: Math.min(was.text.length, text.length), pieces: [] });
    else if (!text.startsWith(was.text.slice(0, shown.end))) {
      const end = sameStart(was.text.slice(0, shown.end), text);
      setShown({ end, pieces: shown.pieces.filter((p) => p.at < end) });
    }
  }
  const end = instant ? text.length : Math.min(shown.end, text.length);
  const behind = end < text.length;

  // What the clock reads at each frame. It is never begun again for new words: they come at every frame, and it would not get to its own.
  const now = useRef({ text, speed, shown });
  useLayoutEffect(() => void (now.current = { text, speed, shown }));
  const clock = useRef(newClock());
  useEffect(() => {
    if (!behind) return;
    let frame = requestAnimationFrame(function step(at) {
      const n = now.current;
      const next = wordsAt(n.shown, n.text, n.speed, clock.current, at);
      if (next) setShown((n.shown = next));
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [behind]);

  const grew = useRef(onGrow);
  grew.current = onGrow;
  useEffect(() => void grew.current?.(), [end]);

  // Once the last word has faded in, it is plain text.
  const over = !behind && !streaming;
  useEffect(() => {
    if (!over) return setSettled(false);
    const t = window.setTimeout(() => setSettled(true), FADED_MS);
    return () => window.clearTimeout(t);
  }, [over]);

  const words = text.slice(0, end);
  // Still coming, or not all shown yet: formatting left open at the end stays open.
  const partial = streaming || behind;
  const [parse] = useState(createMarkdownParser);
  const blocks = useMemo(() => parse(words, partial), [words, partial]);
  return (
    <div className={className ? `l-md ${className}` : "l-md"} aria-busy={partial || undefined}>
      {renderMarkdown(blocks, { chunks: instant || settled ? null : shown.pieces.map((p) => p.at) })}
    </div>
  );
});
