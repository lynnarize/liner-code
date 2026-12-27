/*
  The groups of the open place (settings/places.ts names them), as the bar's last crumb: the one you're at, following the page as it scrolls,
  whose press opens a list of them all, and a pick there brings one up. They stand here and not in the list of places, so that list never
  changes shape. They are given, not looked for, so they are there from the first draw and a link to a group lands right.
*/
import { useEffect, useRef, useState, type RefObject } from "react";
import { I } from "../icons";
import { Pop, Row } from "../ui";
import { partShown } from "./part-shown.ts";
import type { PlacePart } from "./places";
import { calm } from "./shared";

/** What is pinned over the page's top (Appearance's live preview): a group comes up under it, not behind it. */
export const pinned = (scroller: HTMLElement) => {
  const el = scroller.querySelector<HTMLElement>(".lc-st-stick");
  // On a short window it isn't pinned (appearance.css) and scrolls away with the page.
  return el && getComputedStyle(el).position === "sticky" ? el.offsetHeight : 0;
};
/** Where the page scrolls to for a group: its top a little under the bar, or the page's own top for the first. */
export function topOf(scroller: HTMLElement, at: string): number | undefined {
  const el = scroller.querySelector<HTMLElement>(`[data-anchor="${at}"]`);
  if (!el) return undefined;
  // Measured from the page's own top (its scroll so far added back), so measuring twice lands on the same group.
  const top = scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - pinned(scroller);
  return el === scroller.querySelector("[data-anchor]") ? 0 : Math.max(0, top);
}

/** `asked`: a group the page was opened at, named as if it was pressed. */
export function GroupCrumb({ parts, scroller, asked }: { parts: PlacePart[]; scroller: RefObject<HTMLDivElement | null>; asked?: { part: string; n: number } | null }) {
  // Which groups there are, so the page is measured again when one comes or goes with its data.
  const names = parts.map((p) => p.at).join();
  const [at, setAt] = useState<string | undefined>(asked?.part ?? parts[0]?.at);
  const pressed = useRef<string | undefined>(asked?.part);
  useEffect(() => {
    if (asked) (pressed.current = asked.part), setAt(asked.part);
  }, [asked]);
  // After the draw, not as it is laid out: the page that scrolls is drawn after the bar, and isn't there to measure until then.
  useEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const top = sc.getBoundingClientRect().top;
      const seen = parts.flatMap((p) => {
        const el = sc.querySelector<HTMLElement>(`[data-anchor="${p.at}"]`);
        return el ? [{ at: p.at, top: el.getBoundingClientRect().top - top }] : [];
      });
      if (seen.length) setAt(partShown(seen, { line: pinned(sc) + 60, end: sc.scrollHeight - sc.clientHeight > 8 && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4, pressed: pressed.current }));
    };
    const soon = () => void (frame ||= requestAnimationFrame(look));
    // Scrolled by hand, the one you pressed is no longer the answer.
    const byHand = () => void (pressed.current = undefined);
    const byKey = (e: KeyboardEvent) => ["PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End", " "].includes(e.key) && byHand();
    look();
    sc.addEventListener("scroll", soon, { passive: true });
    sc.addEventListener("wheel", byHand, { passive: true });
    sc.addEventListener("touchmove", byHand, { passive: true });
    // The scroll bar, dragged.
    sc.addEventListener("pointerdown", byHand, { passive: true });
    sc.addEventListener("keydown", byKey);
    return () => {
      cancelAnimationFrame(frame);
      sc.removeEventListener("scroll", soon);
      sc.removeEventListener("wheel", byHand);
      sc.removeEventListener("touchmove", byHand);
      sc.removeEventListener("pointerdown", byHand);
      sc.removeEventListener("keydown", byKey);
    };
  }, [names]);
  const bring = (to: string) => {
    pressed.current = to;
    setAt(to);
    const sc = scroller.current;
    const top = sc ? topOf(sc, to) : undefined;
    if (sc && top !== undefined) sc.scrollTo({ top, behavior: calm() ? "auto" : "smooth" });
  };
  const here = parts.find((p) => p.at === at)?.label ?? parts[0]?.label;
  return (
    <Pop
      label={`On this page: ${here}`}
      menu
      className="lc-st-at"
      triggerClass="lc-st-crumb lc-st-atb"
      trigger={
        <>
          <span>{here}</span>
          <I.chevD size={12} />
        </>
      }
    >
      {(close) => parts.map((p) => <Row key={p.at} title={p.label} first={p.at === at} on={p.at === at} onPick={() => (close(), bring(p.at))} />)}
    </Pop>
  );
}
