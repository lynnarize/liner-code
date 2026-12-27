import { useEffect, useRef, useState, type RefObject } from "react";

/** Whether what was typed would be lost, asked once before it is: said beside the words themselves (Leaving.tsx). */
export type Leaving = { asking: boolean; leave: () => void; stay: () => void };
export function useLeaving(dirty: boolean, done: () => void): Leaving {
  const [asking, setAsking] = useState(false);
  // Typing on after the question is an answer to it: they stay.
  useEffect(() => setAsking(false), [dirty]);
  return { asking, leave: () => (dirty && !asking ? setAsking(true) : done()), stay: () => setAsking(false) };
}

/** Hands the settings a way out of what is open inside one of their parts, while it is open, so their back arrow leaves that first (BotSettings.tsx). */
export function useInner(inner: RefObject<(() => void) | null>, leave: (() => void) | null) {
  const open = leave !== null;
  const last = useRef(leave);
  last.current = leave;
  useEffect(() => {
    if (!open) return;
    inner.current = () => last.current?.();
    return () => void (inner.current = null);
  }, [open]);
}
