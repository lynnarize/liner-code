/*
  The row of jumps at the top of a Settings page made of several old places (settings/places.ts names its parts): a press brings a
  part up, and the row stays in sight while the page scrolls, with the part you're at filled in. It is given only the parts the page
  shows now, so it is there from the first draw and a link to a part can land under it; with fewer than three there is no row.
*/
import { useEffect, useRef, useState, type RefObject } from "react";
import { JUMPS_FROM, partShown } from "./part-shown.ts";
import type { PlacePart } from "./places";

/** The row's height in what scrolls, so a part comes up under it and not behind it; 0 on a page without one. */
export const jumpsHeight = (scroller: HTMLElement) => scroller.querySelector<HTMLElement>(".lc-st-jumps")?.offsetHeight ?? 0;

export function Jumps({ parts = [], scroller, onJump }: { parts?: PlacePart[]; scroller: RefObject<HTMLDivElement | null>; onJump: (at: string) => void }) {
  const jumps = parts.filter((p) => p.jump);
  const shown = jumps.length >= JUMPS_FROM;
  // Which jumps there are, so the page is measured again when one comes or goes with its data (the map, once a computer is added).
  const names = jumps.map((p) => p.at).join();
  const [at, setAt] = useState<string | undefined>();
  const pressed = useRef<string | undefined>(undefined);
  // After the draw, not as it is laid out: the page that scrolls is drawn around this row, and isn't there to measure until then.
  useEffect(() => {
    const sc = scroller.current;
    if (!sc || !shown) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const top = sc.getBoundingClientRect().top;
      const seen = jumps.flatMap((p) => {
        const el = sc.querySelector<HTMLElement>(`[data-anchor="${p.at}"]`);
        return el ? [{ at: p.at, top: el.getBoundingClientRect().top - top }] : [];
      });
      setAt(partShown(seen, { line: jumpsHeight(sc) + 40, height: sc.clientHeight, end: sc.scrollHeight - sc.clientHeight > 8 && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2, pressed: pressed.current }));
    };
    const soon = () => void (frame ||= requestAnimationFrame(look));
    // Scrolled by hand, the part you pressed is no longer the answer.
    const byHand = () => void (pressed.current = undefined);
    const byKey = (e: KeyboardEvent) => ["PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End", " "].includes(e.key) && byHand();
    look();
    sc.addEventListener("scroll", soon, { passive: true });
    sc.addEventListener("wheel", byHand, { passive: true });
    sc.addEventListener("touchmove", byHand, { passive: true });
    sc.addEventListener("keydown", byKey);
    return () => {
      cancelAnimationFrame(frame);
      sc.removeEventListener("scroll", soon);
      sc.removeEventListener("wheel", byHand);
      sc.removeEventListener("touchmove", byHand);
      sc.removeEventListener("keydown", byKey);
    };
  }, [names]);
  if (!shown) return null;
  return (
    <nav className="lc-st-jumps" aria-label="On this page">
      {jumps.map((p) => (
        <button key={p.at} type="button" className="lc-st-jump l-focus" aria-current={at === p.at ? "true" : undefined} onClick={() => ((pressed.current = p.at), setAt(p.at), onJump(p.at))}>
          {p.jump}
        </button>
      ))}
    </nav>
  );
}
