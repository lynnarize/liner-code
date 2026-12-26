/*
  The four canvases of a look as small windows to pick from: the left tab with three lines in it, the sheet, and a box on the
  sheet, each in the colours the page takes (canvas.ts). In Settings › Appearance and in the first-time setup.
*/
import { useRef, type KeyboardEvent } from "react";
import { CANVASES, canvasOf, type CanvasId, type LookSide } from "./canvas";
import type { Look } from "./look";
import { readThemes } from "./themes";
import "./canvas-pick.css";

export { canvasFor, setCanvas } from "./canvas";

export function CanvasPick({ look, side, onPick }: { look: Look; side: LookSide; onPick: (id: CanvasId) => void }) {
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const all = CANVASES[side];
  // One of your own themes sets the page's colours whole, so none of these is the one in use while it is on.
  const own = Boolean(look.custom) && readThemes().some((t) => t.id === look.custom);
  const at = own ? -1 : all.findIndex((c) => c.id === canvasOf(look, side).id);
  // One stop for Tab, and the arrows move the pick, as in any group of radios.
  const arrows = (e: KeyboardEvent) => {
    const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const from = at < 0 ? tiles.current.indexOf(e.target as HTMLButtonElement) : at;
    const next = (from + by + all.length) % all.length;
    onPick(all[next].id);
    tiles.current[next]?.focus();
  };
  return (
    <span className="lc-cvp" role="radiogroup" aria-label="Canvas" onKeyDown={arrows}>
      {all.map((c, i) => (
        <button key={c.id} ref={(el) => void (tiles.current[i] = el)} type="button" role="radio" aria-checked={i === at} tabIndex={i === Math.max(0, at) ? 0 : -1} className="lc-cvp-t l-focus" onClick={() => onPick(c.id)}>
          <span className="lc-cvp-pic" style={{ background: c.tab }} aria-hidden>
            <span className="lc-cvp-lines" style={{ color: c.line }} />
            <span className="lc-cvp-sheet" style={{ background: c.sheet }}>
              <span className="lc-cvp-box" style={{ background: c.card }} />
            </span>
          </span>
          <span>{c.name}</span>
        </button>
      ))}
    </span>
  );
}
