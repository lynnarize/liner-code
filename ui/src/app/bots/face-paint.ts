/*
  Draws a frame of a face with bloub's own finishes (bloub/materials) on one WebGL surface the whole page shares, and hands it over as
  a picture for the face's canvas, one at a time or a sheet of them (face-strip.ts). Where there is no WebGL 2, or the graphics process has just fallen, the same frame is drawn
  plainly in 2D, so a bot is never without a face; every face is drawn again once the surface is back.
*/
import { VIEW_EXTENT } from "./bloub/constants.ts";
import type { AvatarColors, Frame, Rgb } from "./bloub/drawing.ts";
import { SAMPLE_ANGLES } from "./bloub/geometry/silhouette.ts";
import { createFlat } from "./bloub/materials/flat/index.ts";
import { createMatrix } from "./bloub/materials/matrix/index.ts";
import { createSticker } from "./bloub/materials/sticker/index.ts";
import { createPrimitives, type Primitives } from "./bloub/webgl/primitives.ts";
import type { Surface, SurfaceFactory } from "./bloub/webgl/surface.ts";
import type { Cut } from "./face-strip.ts";
import type { FaceStyle } from "./faces.ts";

/** `px`: the picture's side in the screen's own dots. `size`: the same in CSS px, which bloub sets the eyes' weight by. `clock`: seconds, for the sticker's light. */
export type FacePaint = { frame: Frame; colours: AvatarColors; style: FaceStyle; px: number; size: number; clock: number };

const FINISH: Record<FaceStyle, SurfaceFactory> = { matrix: createMatrix, sticker: createSticker, flat: createFlat };

let gl: WebGL2RenderingContext | null | undefined;
let parts: { primitives: Primitives; surfaces: Map<FaceStyle, Surface> } | undefined;
const again = new Set<() => void>();
/** Called when every face must be drawn again: the surface went, or it is back. */
export const onSurface = (f: () => void) => void again.add(f);

function open(): WebGL2RenderingContext | null {
  if (gl !== undefined) return gl;
  gl = new OffscreenCanvas(1, 1).getContext("webgl2", { alpha: true, premultipliedAlpha: true, depth: false, stencil: false, antialias: false });
  const turn = (e: Event) => {
    // Without this the browser never gives it back.
    e.preventDefault();
    parts = undefined;
    for (const f of again) f();
  };
  gl?.canvas.addEventListener("webglcontextlost", turn);
  gl?.canvas.addEventListener("webglcontextrestored", turn);
  return gl;
}

const wide = (g: WebGL2RenderingContext, w: number, h: number) => {
  const canvas = g.canvas as OffscreenCanvas;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  return canvas;
};
/** How long nothing must have been drawn for the surface's memory to be let go: every change of its size costs as much as a face. */
const REST_MS = 1000;
let resting = 0;
/** Lets that memory go once there is nothing more to draw. The surface itself stays: opening one takes longer than a frame. */
export function rest() {
  if (!gl) return;
  clearTimeout(resting);
  resting = window.setTimeout(() => gl && wide(gl, 1, 1), REST_MS);
}
/** Draws a frame with its lower left corner at `x`, `y` of what the surface draws on now. */
function stroke(g: WebGL2RenderingContext, { frame, colours, style, px, size, clock }: FacePaint, x: number, y: number) {
  const { primitives, surfaces } = (parts ??= { primitives: createPrimitives(g), surfaces: new Map() });
  let surface = surfaces.get(style);
  if (!surface) surfaces.set(style, (surface = FINISH[style](g, primitives)));
  primitives.bind();
  primitives.fit(px);
  g.viewport(x, y, px, px);
  surface.drawBody(frame, colours, VIEW_EXTENT / px, { size, clock });
}
/** Every picture of `list` on one sheet, left to right, `across` in a row, each cut to `cut`. */
function shaded(list: readonly FacePaint[], across: number, cut: Cut): ImageBitmap | undefined {
  const g = open();
  if (!g || g.isContextLost()) return;
  const height = cut.h * Math.ceil(list.length / across);
  const canvas = wide(g, cut.w * across, height);
  g.clear(g.COLOR_BUFFER_BIT);
  g.enable(g.SCISSOR_TEST);
  for (const [i, p] of list.entries()) {
    // The surface's rows go up, a picture's down.
    const [left, foot] = [(i % across) * cut.w, height - (Math.floor(i / across) + 1) * cut.h];
    g.scissor(left, foot, cut.w, cut.h);
    stroke(g, p, left - cut.x, foot + cut.h - (p.px - cut.y));
  }
  g.disable(g.SCISSOR_TEST);
  return g.isContextLost() ? undefined : canvas.transferToImageBitmap();
}

const css = (c: Rgb) => `rgb(${c.map((v) => Math.round(v * 255)).join(" ")})`;
/** The body and the eyes in their colours, with neither glow nor foil, in a square at `left`, `top`. */
function plain(c: OffscreenCanvasRenderingContext2D, { frame, colours, style, px }: FacePaint, left: number, top: number) {
  const { x, y, scaleX, scaleY, roll } = frame.transform;
  const k = px / VIEW_EXTENT;
  c.setTransform(k, 0, 0, k, left + px / 2, top + px / 2);
  c.translate(x, y);
  c.rotate(roll);
  c.scale(scaleX, scaleY);
  const trace = (points: readonly { x: number; y: number }[]) => {
    c.beginPath();
    for (const p of points) c.lineTo(p.x, p.y);
    c.closePath();
  };
  trace(frame.body.radii.map((r, i) => ({ x: r * Math.cos(SAMPLE_ANGLES[i]), y: r * Math.sin(SAMPLE_ANGLES[i]) })));
  c.fillStyle = style === "matrix" ? "#15131d" : css(colours.body);
  c.fill();
  if (style !== "flat") {
    c.lineWidth = style === "matrix" ? 0.05 : 0.14;
    c.strokeStyle = style === "matrix" ? "#7a7690" : "#fff";
    c.stroke();
  }
  c.fillStyle = style === "matrix" ? css(colours.lamp ?? colours.body) : style === "sticker" ? "#1e1b29" : css(colours.eyes);
  for (const eye of frame.eyes) {
    trace(eye.points);
    c.fill();
  }
}

/** Pictures of faces on one sheet, `across` in a row, each cut to `cut` (face-strip.ts). One alone is whole. */
export function paintFaces(list: readonly FacePaint[], across = 1, cut: Cut = { x: 0, y: 0, w: list[0].px, h: list[0].px }): ImageBitmap {
  try {
    const drawn = shaded(list, across, cut);
    if (drawn) return drawn;
  } catch (e) {
    // The surface went in the middle of it, and tells us when it is back; else it is a finish this computer's graphics can't run, and faces stay plain.
    if (!gl?.isContextLost()) {
      console.warn("A bot's face is drawn plainly:", e);
      gl = null;
    }
  }
  const canvas = new OffscreenCanvas(cut.w * across, cut.h * Math.ceil(list.length / across));
  const c = canvas.getContext("2d")!;
  for (const [i, p] of list.entries()) {
    const [left, top] = [(i % across) * cut.w, Math.floor(i / across) * cut.h];
    c.save();
    c.beginPath();
    c.rect(left, top, cut.w, cut.h);
    c.clip();
    plain(c, p, left - cut.x, top - cut.y);
    c.restore();
  }
  return canvas.transferToImageBitmap();
}
