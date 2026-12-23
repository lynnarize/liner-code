/*
  The canvas's view on its way to another (Fit, Actual size, a zoom step, a frame picked in Layers or Build that is out of
  sight): a short glide, so you see where you went and came from. It steps the store's view once a frame, as a pinch does, so
  the frames, their names and their rings stay together. Your own wheel, press or key ends it where it is; a second press
  counts from where the first was going, so quick presses lose no step. Opening a design, its tab coming back and landing from
  the Code face don't come through here: those show at once.
*/
import { prefersReducedMotion } from "@liner/lib/spring";
import { MOTION } from "../motion.ts";
import { design, frameOf, getDesign, type Sel } from "./store";
import { panToShow, settleAt, viewBetween, type CanvasView } from "./view-moves.ts";
import type { TreeNode } from "@contracts";

/** A zoom step's time; Fit, Actual size and a pick take the app's fold time. */
const STEP_MS = 160;
/** Past this many frames on the page every frame of a zoom costs too much: the view is just there. */
const MOST_FRAMES = 30;

let run: { to: CanvasView; at: number; last: CanvasView["pan"] } | null = null;

/** Ends a glide where it is. */
export function stopTravel() {
  if (!run) return;
  cancelAnimationFrame(run.at);
  run = null;
}

/** The view as it will be: where a glide is going, else the one there is. */
export const headedFor = (): CanvasView => (run ? run.to : { zoom: getDesign().zoom, pan: getDesign().pan });

const now = (): CanvasView => ({ zoom: getDesign().zoom, pan: getDesign().pan });

/** Glides to a view, or goes there at once under Reduce motion, on a very full page, and in a window nobody sees. */
export function travel(to: CanvasView, ms: number = MOTION.fold) {
  stopTravel();
  const s = getDesign();
  const goal = { zoom: Math.min(8, Math.max(0.02, to.zoom)), pan: to.pan };
  const from = now();
  const page = s.page ?? s.file?.pages[0]?.id;
  const full = (s.file?.frames.filter((f) => f.page === page).length ?? 0) > MOST_FRAMES;
  if (prefersReducedMotion() || full || document.hidden) return design.view(goal.zoom, goal.pan);
  let began = 0;
  const step = (t: number) => {
    if (!run) return;
    // Moved by something else meanwhile (another design's view put back): that one stands.
    if (getDesign().pan !== run.last) return void (run = null);
    began ||= t - 16;
    const part = Math.min(1, (t - began) / ms);
    const v = viewBetween(from, goal, settleAt(part));
    design.view(v.zoom, v.pan);
    if (part >= 1) return void (run = null);
    run.last = getDesign().pan;
    run.at = requestAnimationFrame(step);
  };
  run = { to: goal, last: from.pan, at: requestAnimationFrame(step) };
}

/** One step in or out round the middle of the canvas. */
export function zoomBy(el: HTMLElement | null, k: number) {
  const s = headedFor();
  const cx = (el?.clientWidth ?? 800) / 2;
  const cy = (el?.clientHeight ?? 600) / 2;
  const z = Math.min(8, Math.max(0.02, s.zoom * k));
  travel({ zoom: z, pan: { x: cx - ((cx - s.pan.x) * z) / s.zoom, y: cy - ((cy - s.pan.y) * z) / s.zoom } }, STEP_MS);
}

/** A node's place in its frame, as the frame's outline has it. */
export function rectIn(n: TreeNode | undefined, id: string): TreeNode["rect"] | undefined {
  if (!n) return undefined;
  if (n.id === id) return n.rect;
  for (const c of n.children) {
    const r = rectIn(c, id);
    if (r) return r;
  }
  return undefined;
}

/**
  Picks something from a list beside the canvas (Layers, Build) and, when it is out of sight, brings it in at the same zoom. A
  pick made on the canvas itself never moves it. Two frames on: a first pick opens the panel, which narrows the canvas.
*/
export function pickAndShow(sel: Sel[]) {
  design.select(sel);
  const x = sel.at(-1);
  if (!x) return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const s = getDesign();
      const cv = document.querySelector<HTMLElement>(".ld-cv-hit");
      const f = frameOf(s, x.frame);
      if (!cv || !f || f.page !== (s.page ?? s.file?.pages[0]?.id) || !s.sel.some((y) => y.frame === x.frame && y.node === x.node)) return;
      const r = (x.node && rectIn(s.tree[x.frame], x.node)) || { x: 0, y: 0, w: f.w, h: f.h };
      const v = headedFor();
      const c = cv.getBoundingClientRect();
      const over = (part: string) => cv.parentElement?.querySelector(part)?.getBoundingClientRect();
      const rail = over(".ld-rail");
      const dock = over(".ld-dock-in");
      const left = rail?.width ? rail.right - c.left : 0;
      // The panel's column may still be opening: the room it will leave, not the room there is this frame.
      const width = c.width - left - stillComing();
      const move = panToShow({ left: v.pan.x + (f.x + r.x) * v.zoom, top: v.pan.y + (f.y + r.y) * v.zoom, width: r.w * v.zoom, height: r.h * v.zoom }, { left, top: 0, width, height: dock?.height ? dock.top - c.top : c.height });
      if (move.x || move.y) travel({ zoom: v.zoom, pan: { x: v.pan.x + move.x, y: v.pan.y + move.y } });
    }),
  );
}

/** How much wider the panel's column is about to be (panel/column.ts writes the width it is going to while it moves). */
function stillComing() {
  const col = document.querySelector<HTMLElement>(".ld-insp-col:not([data-picture])");
  const to = Number(col?.dataset.to);
  return col && to ? Math.max(0, to - col.getBoundingClientRect().width) : 0;
}
