/*
  What a part says while it is waited for ("Reading the changes"), said only once the wait can be felt: most of these are over in a
  frame or two, and the words flashed by before they could be read. A timer and not a CSS delay, which Quick motion would end as
  the part opens (look.ts, entering). It keeps nothing in its place meanwhile: whoever draws it has the room already.
*/
import { useEffect, useState, type ReactNode } from "react";

/** How long a wait goes unsaid. */
export const LATE_MS = 200;

export function Late({ children, ms = LATE_MS }: { children: ReactNode; ms?: number }) {
  const [due, setDue] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setDue(true), ms);
    return () => window.clearTimeout(t);
  }, [ms]);
  return due ? <>{children}</> : null;
}
