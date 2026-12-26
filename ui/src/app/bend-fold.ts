/*
  Liner's mark, Bend, as one strip that folds into place: a strip grows from the bottom left, and its far end tips back over the
  crease and lands behind it as the right arm. Then it stays: nothing springs back, settles twice or nods (the owner, 2026-12-23).
  The brand's own paths are here once, for the mark standing still (Bend.tsx) and for the mark moving (the first-time setup's
  opening, Setup.tsx). Everything is worked out from the time alone, with no React and no page, so a test can hold it to that
  (engine/test/bend-fold.test.ts).
*/

/** The caret's one outline, and its folds from the back to the front: the far arm behind, the near arm, and the crease between them. */
export const CARET = "M4 110V66L52 18H88L124 54V110L75 61L26 110Z";
export const FAR = "M52 18H88L124 54V110L75 61L70 56Z";
export const ARM = "M4 66L52 18H88L103 33L26 110H4Z";
export const CREASE = "M52 18H88L70 36Z";

/** What each fold is painted with. `shade` is only for the way there: the far arm as it stands edge on, before it turns its back to you. */
export type Ink = { main: string; back: string; crease: string; shade: string };
export const BLUE: Ink = { main: "#0067ff", back: "#81b4ff", crease: "#4391ff", shade: "#1f78f7" };
export const ICE: Ink = { main: "#ffffff", back: "#b3d4ff", crease: "#d7e9ff", shade: "#7fb0f5" };

type Point = readonly [number, number];
const cl = (x: number) => Math.max(0, Math.min(1, x));
const out3 = (p: number) => 1 - Math.pow(1 - cl(p), 3);
const io3 = (x: number) => {
  const p = cl(x);
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
};
const mix = (a: string, b: string, p: number) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - p) + parseInt(b.slice(i, i + 2), 16) * p).toString(16).padStart(2, "0")).join("");
const poly = (ps: readonly Point[]) => `M${ps.map((q) => `${q[0].toFixed(2)} ${q[1].toFixed(2)}`).join("L")}Z`;

/* The far end's six corners: folded over the crease, and carried straight on past it. */
const LAID: readonly Point[] = [[52, 18], [88, 18], [124, 54], [124, 110], [75, 61], [70, 56]];
const UP: readonly Point[] = [[52, 18], [103, 3], [124, 24], [124, 90], [75, 41], [70, 36]];

/** The far end's corners, folded `f` of the way (0 straight on, 1 down behind). Its edge stays 1.2 under the crease until it is down, so no hair of it shows over the top. */
export function farAt(f: number): Point[] {
  if (f >= 1) return [...LAID];
  const a = f * Math.PI;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const m = io3(f * 2);
  return LAID.map((p, i) => {
    const x = UP[i][0] + (p[0] - UP[i][0]) * m;
    const d = UP[i][1] + (p[1] - UP[i][1]) * m - 18;
    const k = 1 / (1 + (d * s) / 260);
    return i ? [70 + (x - 70) * k, i < 2 && Math.abs(d) < 0.5 ? 19.2 : 18 - d * c * k] : [50.8, 19.2];
  });
}
/** Before it folds, the strip has only grown as far as x. */
const strip = (x: number): Point[] => (x <= 26 ? [[4, 66], [x, 70 - x], [x, 110], [4, 110]] : [[4, 66], [x, 70 - x], [x, 136 - x], [26, 110], [4, 110]]);

/** The fold is over by now, in ms from its start. */
export const FOLDED = 670;
/** Where the mark is: `x` it has grown to, `f` how far it is folded, `up` how far it is lifted to stay in the middle, `o` its opacity. */
export type Pose = { x: number; f: number; up: number; o: number };
export const REST: Pose = { x: 124, f: 1, up: 0, o: 1 };
/**
  The mark `ms` into its fold: the strip grows for 340ms, and from 240 to 670 its far end folds back and slows into its place. It
  comes down to its height as the arm lands and never after, or the arm's tip would dip past its place and rise again.
*/
export function pose(ms: number): Pose {
  if (ms >= FOLDED) return REST;
  const p = cl((ms - 240) / 430);
  return { x: 14 + 110 * out3(ms / 340), f: p < 0.5 ? 2 * p * p : 1 - Math.pow(2 - 2 * p, 2) / 2, up: 34 * out3(ms / 340) * (1 - io3((ms - 250) / 420)), o: cl(ms / 90) };
}

/** A pose as it is drawn: each fold's path and paint, from the back to the front. At rest they are the brand's own. */
export type Drawn = { up: number; o: number; far: string; farInk: string; arm: string; crease: number };
export function drawn(q: Pose, ink: Ink): Drawn {
  if (q.f >= 1) return { up: q.up, o: q.o, far: FAR, farInk: ink.back, arm: ARM, crease: 1 };
  if (q.f <= 0.001) return { up: q.up, o: q.o, far: "M0 0", farInk: ink.main, arm: poly(strip(q.x)), crease: 0 };
  return { up: q.up, o: q.o, far: poly(farAt(q.f)), farInk: q.f < 0.5 ? mix(ink.main, ink.shade, q.f * 1.5) : mix(ink.shade, ink.back, cl((q.f - 0.5) * 2)), arm: ARM, crease: cl((q.f - 0.8) / 0.2) };
}
/** What of an element is used here, said by itself, since the engine's tests read this file with no page. */
type El = { setAttribute(name: string, value: string): void };
/** Puts a pose on a <g> of the three folds (Bend.tsx BendFolds). */
export function put(g: El & { children: ArrayLike<El> }, q: Pose, ink: Ink) {
  const d = drawn(q, ink);
  const { 0: far, 1: arm, 2: crease } = g.children;
  g.setAttribute("transform", `translate(0 ${d.up.toFixed(2)})`);
  g.setAttribute("opacity", d.o.toFixed(3));
  far.setAttribute("d", d.far);
  far.setAttribute("fill", d.farInk);
  arm.setAttribute("d", d.arm);
  crease.setAttribute("opacity", d.crease.toFixed(3));
}

/* ---------- The opening ---------- */

/** The opening, in ms from its start: the mark folds, rests, draws in a little, turns into a hole, and the hole opens onto the page. */
export const LEAD = 160;
export const GATHER = 1290;
export const TURN = 1450;
export const SPREAD = 1500;
export const DONE = 1880;
/** The mark's size in the middle of the window, in px. */
export const COVER_MARK = 132;
/** The most a frame moves the opening on, so one that comes late carries on from where it was instead of jumping. */
export const STEP_MAX = 50;
const HOLE: readonly Point[] = [[4, 110], [4, 66], [52, 18], [88, 18], [124, 54], [124, 110], [75, 61], [26, 110]];

/** The opening at `t` in a window `w` by `h`: the mark's pose, its scale and opacity, and the cover's clip once there is a hole in it. */
export function openingAt(t: number, w: number, h: number): { pose: Pose; scale: number; opacity: number; clip: string } {
  const scale = 1 - 0.12 * io3((t - GATHER) / 170);
  const at = { pose: t < LEAD ? { ...REST, o: 0 } : pose(t - LEAD), scale, opacity: 1 - cl((t - TURN) / 90) };
  if (t < TURN) return { ...at, clip: "none" };
  // It opens from the thick of the caret, so its own edges leave the window last.
  const from = (scale * COVER_MARK) / 128;
  const end = Math.max(Math.hypot(w, h) / 2 / 27, h / 2 / 20) * 1.12;
  const p = cl((t - SPREAD) / (DONE - SPREAD));
  const e = p * p * (1.6 - 0.6 * p);
  const s = from * Math.pow(end / from, e);
  const x = w / 2 + 6 * from * (1 - e);
  const y = h / 2 - 24 * from * (1 - e);
  return { ...at, clip: `path(evenodd,"M0 0H${w}V${h}H0Z${poly(HOLE.map((q) => [x + (q[0] - 70) * s, y + (q[1] - 40) * s]))}")` };
}
