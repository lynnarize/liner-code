/*
  The canvas: the colour of the left tab (the ground), of the main sheet, and of the boxes on it. Each look has four and keeps
  its own pick (Settings › Appearance › Canvas, and the first-time setup). The page's colours are the stylesheet's alone
  (app.css, html[data-canvas]); what is here is each one's name and the colours of its small picture, which are the same ones
  (engine/test/canvas-colours.test.ts holds them together). No React, so a test can read it.
*/
export type LookSide = "dark" | "light";
export type CanvasId = "grey" | "black" | "all" | "night" | "tab" | "warm";
/** `tab`, `sheet` and `card` are the page's own colours; `line` is the picture's three lines, which stand for the words in the tab. */
export type Canvas = { id: CanvasId; name: string; tab: string; sheet: string; card: string; line: string };

/** What a look keeps of them (look.ts, Look's `canvas`), said here so this file needs nothing of the app's. */
type Kept = { canvas?: Partial<Record<LookSide, CanvasId>> };

/** The first of each look is the app as it always was, and sets nothing on the page. */
export const CANVASES: Record<LookSide, readonly Canvas[]> = {
  dark: [
    { id: "grey", name: "Dark grey", tab: "#111113", sheet: "#1a1a1d", card: "#232326", line: "#4a4a50" },
    { id: "black", name: "Black canvas", tab: "#151517", sheet: "#000000", card: "#1f1f22", line: "#4a4a50" },
    { id: "all", name: "All black", tab: "#000000", sheet: "#000000", card: "#141416", line: "#3e3e43" },
    { id: "night", name: "Midnight", tab: "#090d18", sheet: "#0e1422", card: "#182033", line: "#38435e" },
  ],
  light: [
    { id: "grey", name: "Light grey", tab: "#fafafa", sheet: "#ffffff", card: "#ffffff", line: "#cacad1" },
    { id: "tab", name: "White tab", tab: "#ffffff", sheet: "#f5f5f6", card: "#ffffff", line: "#cacad1" },
    { id: "all", name: "All white", tab: "#ffffff", sheet: "#ffffff", card: "#ffffff", line: "#cfcfd6" },
    { id: "warm", name: "Warm", tab: "#f3eee4", sheet: "#fcf9f2", card: "#fffdf8", line: "#d3cbbb" },
  ],
};

/** A look's canvas on one side: the first one when none was chosen, or when the word saved is one this build doesn't know. */
export const canvasOf = (l: Kept, side: LookSide): Canvas => CANVASES[side].find((c) => c.id === l.canvas?.[side]) ?? CANVASES[side][0];

/** What a look keeps with one side's canvas picked: only what was chosen, so the first one is kept as nothing and the other side is left alone. */
export const setCanvas = (l: Kept, side: LookSide, id: CanvasId): Kept["canvas"] => {
  const both = { dark: canvasOf(l, "dark").id, light: canvasOf(l, "light").id, [side]: id };
  const kept: Partial<Record<LookSide, CanvasId>> = {};
  for (const k of ["dark", "light"] as const) if (canvasOf({ canvas: both }, k).id !== "grey") kept[k] = both[k];
  return Object.keys(kept).length ? kept : undefined;
};

/** The canvases a saved look holds, without a word this build doesn't know. */
export const keptCanvas = (l: Kept) => setCanvas(l, "dark", canvasOf(l, "dark").id);

/** Said beside the choice, since the other look's canvas stays as it is. */
export const canvasFor = (side: LookSide) => (side === "dark" ? "For the dark look. Light keeps its own." : "For the light look. Dark keeps its own.");
