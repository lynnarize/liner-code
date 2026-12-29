/*
  Words cut to their first lines, the last ones fading out, with the rest under Show more: what a routine does, on its card
  (RoutineCard.tsx) and on the one that offers it (ChatItems.tsx), where its empty lines are left out until all of it shows. Words that fit have no button. Whether all of it shows is the
  owner's to keep, as its box changes size with it.
*/
import { useLayoutEffect, useRef, useState } from "react";
import "./bots.css";

/** The height of a line of it (bots.css .lc-cut). */
const LINE = 19;

export function Cut({ text, lines, tight, all, onAll }: { text: string; lines: number; /** No empty lines while it is cut. */ tight?: boolean; all: boolean; onAll: (all: boolean) => void }) {
  const words = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  const most = lines * LINE;
  useLayoutEffect(() => {
    const el = words.current;
    if (!el) return;
    const look = () => !all && setLong(el.scrollHeight > most + 1);
    look();
    // A narrower chat breaks the same words into more lines.
    const ro = new ResizeObserver(look);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, most, all]);
  return (
    <div className="lc-cut">
      <p ref={words} dir="auto" data-cut={(long && !all) || undefined} style={all ? undefined : { maxHeight: most }}>
        {tight && !all ? text.replace(/\n\s*\n/g, "\n") : text}
      </p>
      {long && (
        <button type="button" className="lc-cut-more l-focus" aria-expanded={all} onClick={() => onAll(!all)}>
          {all ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}
