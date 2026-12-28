/*
  A bot's body: thirteen are bloub's own outlines (bloub/catalog/contours.ts), with where it puts their eyes and how far those may
  travel, and nine are ours, written the same way: a path round (0, 0) on which 100 is one radius. bloub reads such a path into 512
  radii once, as a body is first drawn. The masks that follow an outline (the ring round a group's faces, the line round the one
  picked in New bot) are the same path, as pictures.

  No React and no alias imports here, so plain Node can test it (engine/test/bots-faces.test.ts).
*/
import type { BotShape } from "../../../../contracts/src/bots.ts";
import { contours } from "./bloub/catalog/contours.ts";
import { STANDARD_TRAVEL, VIEW_EXTENT } from "./bloub/constants.ts";
import { pathProfile } from "./bloub/geometry/profiles.ts";
import type { FittedShape } from "./bloub/geometry/shape.ts";
import { shapeOf } from "./faces.ts";

/** `faceY`: how far under the middle the eyes sit. `travel`: how far they go to the sides, and up and down. All in radii. */
type Body = { path: string; faceY: number; travel: readonly [number, number] };
const body = (path: string, faceY = 0, travel: readonly [number, number] = STANDARD_TRAVEL): Body => ({ path, faceY, travel });

export const BODIES: Record<BotShape, Body> = {
  round: body(contours.circle),
  squircle: body(contours.squircle),
  ghost: body(contours.ghost, -0.05, [0.67, 0.64]),
  triangle: body(contours.triangle, 0.09, [0.51, 0.51]),
  octopus: body(contours.octopus, -0.06, [0.61, 0.62]),
  cloud: body(contours.cloud, 0, [0.67, 0.61]),
  hex: body(contours.hexagon),
  pill: body(contours.capsule, 0, [0.74, 0.52]),
  kite: body(contours.diamond, 0, [0.64, 0.57]),
  bean: body(contours.pebble),
  drop: body(contours.droplet, 0.06, [0.57, 0.53]),
  gem: body(contours.pentagon, 0.04, [0.69, 0.63]),
  bloom: body(contours.flower, 0.01, [0.4, 0.35]),
  block: body("M -34.66 -93.58L 34.66 -93.58C 67.2 -93.58 93.58 -67.2 93.58 -34.66L 93.58 34.66C 93.58 67.2 67.2 93.58 34.66 93.58L -34.66 93.58C -67.2 93.58 -93.58 67.2 -93.58 34.66L -93.58 -34.66C -93.58 -67.2 -67.2 -93.58 -34.66 -93.58Z", 0, STANDARD_TRAVEL),
  arch: body("M 0 -95.66C 49 -95.66 88.73 -55.93 88.73 -6.93L 88.73 66.55C 88.73 81.86 76.31 94.27 61 94.27L -61 94.27C -76.31 94.27 -88.73 81.86 -88.73 66.55L -88.73 -6.93C -88.73 -55.93 -49 -95.66 0 -95.66Z", 0, [0.7, 0.62]),
  leaf: body("M -67.93 -93.58L 6.93 -93.58C 54.79 -93.58 93.58 -54.79 93.58 -6.93L 93.58 67.93C 93.58 82.1 82.1 93.58 67.93 93.58L -6.93 93.58C -54.79 93.58 -93.58 54.79 -93.58 6.93L -93.58 -67.93C -93.58 -82.1 -82.1 -93.58 -67.93 -93.58Z", 0, STANDARD_TRAVEL),
  sail: body("M -24.95 -68.63C -8.32 -99.13 8.32 -99.13 24.95 -68.63L 87.34 42.98C 103.98 73.48 94.97 88.73 60.31 88.73L -60.31 88.73C -94.97 88.73 -103.98 73.48 -87.34 42.98Z", 0.1, [0.51, 0.51]),
  clover: body("M 0 -77.8C 6.79 -77.79 13.68 -79.24 21.64 -80.74C 29.59 -82.25 38.65 -83.57 47.61 -82.46C 56.56 -81.35 65.21 -77.68 71.45 -71.45C 77.69 -65.22 81.37 -56.58 82.49 -47.62C 83.6 -38.67 82.28 -29.6 80.77 -21.64C 79.27 -13.68 77.8 -6.79 77.8 0C 77.79 6.79 79.24 13.68 80.74 21.64C 82.25 29.59 83.57 38.65 82.46 47.61C 81.35 56.56 77.68 65.21 71.45 71.45C 65.22 77.69 56.58 81.37 47.62 82.49C 38.67 83.6 29.6 82.28 21.64 80.77C 13.68 79.27 6.79 77.8 0 77.8C -6.79 77.79 -13.68 79.24 -21.64 80.74C -29.59 82.25 -38.65 83.57 -47.61 82.46C -56.56 81.35 -65.21 77.68 -71.45 71.45C -77.69 65.22 -81.37 56.58 -82.49 47.62C -83.6 38.67 -82.28 29.6 -80.77 21.64C -79.27 13.68 -77.8 6.79 -77.8 0C -77.79 -6.79 -79.24 -13.68 -80.74 -21.64C -82.25 -29.59 -83.57 -38.65 -82.46 -47.61C -81.35 -56.56 -77.68 -65.21 -71.45 -71.45C -65.22 -77.69 -56.58 -81.37 -47.62 -82.49C -38.67 -83.6 -29.6 -82.28 -21.64 -80.77C -13.68 -79.27 -6.79 -77.8 0 -77.8Z", 0, [0.61, 0.56]),
  shell: body("M 0 -100.19C 3.89 -100.19 7.75 -98.93 11.33 -96.92C 14.9 -94.91 18.18 -92.23 21.3 -89.86C 24.42 -87.5 27.42 -85.52 30.69 -84.33C 33.96 -83.14 37.54 -82.73 41.45 -82.53C 45.36 -82.33 49.59 -82.29 53.62 -81.52C 57.65 -80.76 61.42 -79.25 64.4 -76.75C 67.38 -74.25 69.53 -70.8 70.98 -66.96C 72.42 -63.13 73.21 -58.97 74.08 -55.15C 74.95 -51.33 75.98 -47.89 77.72 -44.87C 79.46 -41.86 81.93 -39.24 84.8 -36.58C 87.67 -33.92 90.88 -31.16 93.48 -27.99C 96.08 -24.81 97.99 -21.22 98.67 -17.4C 99.34 -13.57 98.77 -9.54 97.41 -5.67C 96.06 -1.8 93.98 1.89 92.2 5.37C 90.41 8.85 88.98 12.16 88.38 15.58C 87.77 19.01 87.99 22.6 88.47 26.49C 88.96 30.37 89.65 34.55 89.6 38.65C 89.55 42.75 88.71 46.73 86.77 50.09C 84.82 53.46 81.8 56.18 78.27 58.27C 74.74 60.36 70.78 61.86 67.18 63.38C 63.57 64.9 60.35 66.51 57.69 68.75C 55.02 70.98 52.87 73.87 50.75 77.16C 48.62 80.45 46.47 84.09 43.79 87.2C 41.12 90.31 37.92 92.82 34.27 94.15C 30.62 95.48 26.55 95.61 22.5 94.95C 18.46 94.28 14.46 92.88 10.72 91.73C 6.98 90.58 3.48 89.74 0 89.74C -3.48 89.74 -6.98 90.58 -10.72 91.73C -14.46 92.88 -18.46 94.28 -22.5 94.95C -26.55 95.61 -30.62 95.48 -34.27 94.15C -37.92 92.82 -41.12 90.31 -43.79 87.2C -46.47 84.09 -48.62 80.45 -50.75 77.16C -52.87 73.87 -55.02 70.98 -57.69 68.75C -60.35 66.51 -63.57 64.9 -67.18 63.38C -70.78 61.86 -74.74 60.36 -78.27 58.27C -81.8 56.18 -84.82 53.46 -86.77 50.09C -88.71 46.73 -89.55 42.75 -89.6 38.65C -89.65 34.55 -88.96 30.37 -88.47 26.49C -87.99 22.6 -87.77 19.01 -88.38 15.58C -88.98 12.16 -90.41 8.85 -92.2 5.37C -93.98 1.89 -96.06 -1.8 -97.41 -5.67C -98.77 -9.54 -99.34 -13.57 -98.67 -17.4C -97.99 -21.22 -96.08 -24.81 -93.48 -27.99C -90.88 -31.16 -87.67 -33.92 -84.8 -36.58C -81.93 -39.24 -79.46 -41.86 -77.72 -44.87C -75.98 -47.89 -74.95 -51.33 -74.08 -55.15C -73.21 -58.97 -72.42 -63.13 -70.98 -66.96C -69.53 -70.8 -67.38 -74.25 -64.4 -76.75C -61.42 -79.25 -57.65 -80.76 -53.62 -81.52C -49.59 -82.29 -45.36 -82.33 -41.45 -82.53C -37.54 -82.73 -33.96 -83.14 -30.69 -84.33C -27.42 -85.52 -24.42 -87.5 -21.3 -89.86C -18.18 -92.23 -14.9 -94.91 -11.33 -96.92C -7.75 -98.93 -3.89 -100.19 0 -100.19Z", 0, [0.7, 0.64]),
  dome: body("M -94.27 0C -94.27 -133.09 94.27 -133.09 94.27 0L 94.27 56.84C 94.27 82.72 81.33 95.66 55.45 95.66L -55.45 95.66C -81.33 95.66 -94.27 82.72 -94.27 56.84Z", 0.04, STANDARD_TRAVEL),
  shield: body("M 0 -95.66L 77.64 -72.09C 84.11 -70.24 87.34 -65.85 87.34 -58.92L 87.34 0C 87.34 44.36 58.23 76.25 0 95.66C -58.23 76.25 -87.34 44.36 -87.34 0L -87.34 -58.92C -87.34 -65.85 -84.11 -70.24 -77.64 -72.09Z", -0.06, [0.67, 0.6]),
  octagon: body("M -31.89 -94.27L 31.89 -94.27C 38.36 -94.27 43.9 -91.96 48.52 -87.34L 87.34 -48.52C 91.96 -43.9 94.27 -38.36 94.27 -31.89L 94.27 31.89C 94.27 38.36 91.96 43.9 87.34 48.52L 48.52 87.34C 43.9 91.96 38.36 94.27 31.89 94.27L -31.89 94.27C -38.36 94.27 -43.9 91.96 -48.52 87.34L -87.34 48.52C -91.96 43.9 -94.27 38.36 -94.27 31.89L -94.27 -31.89C -94.27 -38.36 -91.96 -43.9 -87.34 -48.52L -48.52 -87.34C -43.9 -91.96 -38.36 -94.27 -31.89 -94.27Z", 0, STANDARD_TRAVEL),
};

const read = new Map<BotShape, FittedShape>();
/** A body as bloub draws it, read from its path the first time it is asked for. Always the same object, so a face knows when its body is another. */
export function bodyOf(shape: string | undefined): FittedShape {
  const s = shapeOf(shape);
  let made = read.get(s);
  if (!made) {
    const { path, faceY, travel } = BODIES[s];
    read.set(s, (made = { ...pathProfile(path, s === "round"), zoom: 1, shiftY: 0, faceY, travel }));
  }
  return made;
}

/** SVG text as an address a mask can take, on one line: bloub's outlines are written over several, and a line's end cuts an address in a style short. */
export const dataUri = (svg: string) => "data:image/svg+xml," + svg.replace(/\s+/g, " ").replace(/"/g, "'").replace(/[%#<>]/g, (c) => "%" + c.charCodeAt(0).toString(16));

/** Half of a face's picture, in a path's own units: a picture has bloub's room round the body, for its shadow and its hop. */
export const HALF = VIEW_EXTENT * 50;
const mask = (defs: string, inside: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-HALF} ${-HALF} ${2 * HALF} ${2 * HALF}">${defs}${inside}</svg>`;
/** The body with room round it, for the thin ring of paper round a group's faces (used as a mask, so its colour is the page's). */
export const ringSvg = (shape: string | undefined) => mask("", `<path d="${BODIES[shapeOf(shape)].path}" stroke="#000" stroke-width="24" stroke-linejoin="round"/>`);
/**
  A thin line round the body, following its outline with a gap between them, for the face picked in New bot (as a mask too, so the line is
  in the page's grey and the gap shows what the face stands on). Clear of the sticker's white edge as well.
*/
export const lineSvg = (shape: string | undefined) => {
  const at = `d="${BODIES[shapeOf(shape)].path}" stroke-linejoin="round"`;
  return mask(`<mask id="o" maskUnits="userSpaceOnUse" x="${-HALF}" y="${-HALF}" width="${2 * HALF}" height="${2 * HALF}"><rect x="${-HALF}" y="${-HALF}" width="${2 * HALF}" height="${2 * HALF}" fill="#fff"/><path ${at} fill="#000" stroke="#000" stroke-width="40"/></mask>`, `<path ${at} stroke="#000" stroke-width="54" mask="url(#o)"/>`);
};
/** A mask of each body, drawn once and kept. */
const masks = (draw: (shape: string | undefined) => string) => {
  const kept = new Map<string, string>();
  return (shape: string | undefined): string => {
    const s = shapeOf(shape);
    let made = kept.get(s);
    if (!made) kept.set(s, (made = `url("${dataUri(draw(s))}")`));
    return made;
  };
};
export const ringPicture = masks(ringSvg);
export const linePicture = masks(lineSvg);
