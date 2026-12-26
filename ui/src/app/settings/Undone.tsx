/*
  What Restore defaults did, said at the foot of the page for six seconds with the way to undo it: the place that is back, and a line for whatever its
  defaults let happen again (loosened.ts). It stands in the bar, right after Restore defaults, so Tab goes from that button to Undo, and is drawn at the foot, where
  it covers neither that button nor the way out. It waits while it is pointed at or holds the keyboard.
*/
import { useEffect, useState } from "react";
import { SmallButton } from "./parts";

/** `n` tells one restore from the next. */
export type Undone = { n: number; title: string; lines: string[]; undo: () => void };
/** How long it can be undone. */
export const UNDO_MS = 6000;

export function UndoneNote({ note, onUndo, onGone }: { note: Undone | null; onUndo: () => void; onGone: () => void }) {
  const [held, setHeld] = useState(false);
  useEffect(() => setHeld(false), [note?.n]);
  useEffect(() => {
    if (!note || held) return;
    const t = setTimeout(onGone, UNDO_MS);
    return () => clearTimeout(t);
  }, [note?.n, held]);
  return (
    // There before it has anything to say, so a screen reader hears it come.
    <div className="lc-st-undone" role="status">
      {note && (
        <div key={note.n} className="lc-st-undone-n" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
          <span>
            <b>{note.title}</b>
            {note.lines.length > 0 && <small>{note.lines.join(" ")}</small>}
          </span>
          <SmallButton onClick={onUndo}>Undo</SmallButton>
        </div>
      )}
    </div>
  );
}
