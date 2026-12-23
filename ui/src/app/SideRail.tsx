import { useLayoutEffect, useRef } from "react";
import { SIDE_DEFAULT, SIDE_MIN, sideClamp, sideMax, sideRead, sideStep, sideWrite } from "./side-width";

/*
  The sidebar's edge, which you drag to widen or narrow it (side-width.ts says why and by how much). It sits over the seam
  between the sidebar and the sheet, 8 wide, and shows a hairline only while you point at it a moment, drag it, or reach it
  with the keyboard. A double-click puts the default back. It sets --lc-side on the shell itself rather
  than through App's state, so a drag draws the sidebar and the chat again but not the whole app for every pixel.

  The shell is the edge's own parent (.lc-app), found through the edge's element: a ref on the shell is not there yet when
  the edge's layout effect runs (React gives a parent its ref after its children's effects), so a kept width read through
  one never reached the first paint.
*/
export function SideRail({ off }: { off?: boolean }) {
  const drag = useRef<{ x: number; w: number; now: number; frame: number } | null>(null);
  const rail = useRef<HTMLDivElement>(null);
  const shell = { get current() { return rail.current?.parentElement ?? null; } };

  const set = (w: number | undefined) => {
    const el = shell.current;
    if (!el) return;
    if (w === undefined) el.style.removeProperty("--lc-side");
    else el.style.setProperty("--lc-side", `${w}px`);
    rail.current?.setAttribute("aria-valuenow", String(w ?? SIDE_DEFAULT));
  };
  // The width you kept, on the shell before the first paint, so the sidebar never opens at the default and then jumps.
  useLayoutEffect(() => set(sideRead(globalThis.localStorage)), []);

  // What it is drawn at now: the kept width held to this window, as the stylesheet holds it (app.css .lc-app's --lc-side-now).
  // The list's own, without the rail beside it: read off the whole column, a drag began by making the list wider by the rail.
  const drawn = () => shell.current?.querySelector<HTMLElement>(".lc-list")?.offsetWidth || SIDE_DEFAULT;
  const done = (keep: boolean) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    cancelAnimationFrame(d.frame);
    delete shell.current?.dataset.sizing;
    document.body.style.removeProperty("cursor");
    document.body.style.removeProperty("user-select");
    if (keep) sideWrite(globalThis.localStorage, d.now);
  };

  return (
    <div
      ref={rail}
      className="lc-side-rail"
      role="separator"
      aria-orientation="vertical"
      aria-label="Sidebar width"
      aria-valuemin={SIDE_MIN}
      aria-valuemax={sideMax(innerWidth)}
      aria-valuenow={sideRead(globalThis.localStorage) ?? SIDE_DEFAULT}
      tabIndex={off ? -1 : 0}
      hidden={off}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const w = Math.round(drawn());
        drag.current = { x: e.clientX, w, now: w, frame: 0 };
        // The column's open-and-shut glide would trail the pointer: the shell drops it while you drag (app.css [data-sizing]).
        if (shell.current) shell.current.dataset.sizing = "";
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        d.now = sideClamp(d.w + e.clientX - d.x, innerWidth);
        cancelAnimationFrame(d.frame);
        d.frame = requestAnimationFrame(() => set(d.now));
      }}
      onPointerUp={() => {
        const d = drag.current;
        if (d) set(d.now);
        done(true);
      }}
      onPointerCancel={() => done(true)}
      onLostPointerCapture={() => done(true)}
      onDoubleClick={() => {
        set(undefined);
        sideWrite(globalThis.localStorage, undefined);
      }}
      onKeyDown={(e) => {
        const step = sideStep(e.key, e.shiftKey);
        if (step === undefined) return;
        e.preventDefault();
        const w = sideClamp(Math.round(drawn()) + step, innerWidth);
        set(w);
        sideWrite(globalThis.localStorage, w);
      }}
    />
  );
}
