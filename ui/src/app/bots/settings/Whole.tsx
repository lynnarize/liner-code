/*
  Words the person reads before they say yes, whole: in a box that scrolls when they are long, with a line under it that says how
  many lines there are and, until the end has been in view, that there is more below. Nothing in it is ever cut without saying so.
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import { linesWords } from "./kit-words";
import "./settings.css";

export function Whole({ label, lines, className, children }: { /** What it holds, for a screen reader. */ label: string; /** How many lines of words are in it. */ lines: number; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const look = () => setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 4);
    look();
    // Its own size (the pop-up's width) and what is in it (a part opened) both change where the end is.
    const ro = new ResizeObserver(look);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    el.addEventListener("scroll", look, { passive: true });
    return () => (ro.disconnect(), el.removeEventListener("scroll", look));
  }, [children]);
  return (
    <div className="lc-whole" data-more={more || undefined}>
      <div ref={box} className={className ? `lc-whole-b ${className}` : "lc-whole-b"} role="region" tabIndex={0} aria-label={`${label}. ${linesWords(lines)}`}>
        <div>{children}</div>
      </div>
      <p className="lc-whole-n">
        {linesWords(lines)}
        {more && (
          <button type="button" className="lc-bs-ul l-focus" onClick={() => box.current?.scrollBy({ top: box.current.clientHeight - 24 })}>
            More below
          </button>
        )}
      </p>
    </div>
  );
}
