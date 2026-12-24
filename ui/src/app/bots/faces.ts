/*
  A bot's face as data: its twenty-two bodies on a 32-unit box, where the eyes sit in each, its fourteen tints, the two ways it
  is drawn and which faces New bot offers. face-draw.ts draws them and Face.tsx shows them. No React and no alias imports here,
  so plain Node can test it (engine/test/bots-faces.test.ts).
*/
import type { BotShape, BotTint } from "../../../../contracts/src/bots.ts";
import { BOT_SHAPES, BOT_TINTS } from "../../../../contracts/src/bots.ts";

const r1 = (n: number) => Math.round(n * 10) / 10;
type P = [number, number];
/** A polygon with its corners rounded by `r`, as a path. */
const poly = (p: P[], r: number) =>
  p
    .map((q, i) => {
      const a = p[(i + p.length - 1) % p.length];
      const b = p[(i + 1) % p.length];
      const to = (t: P) => {
        const d = Math.hypot(t[0] - q[0], t[1] - q[1]);
        return [r1(q[0] + ((t[0] - q[0]) * r) / d), r1(q[1] + ((t[1] - q[1]) * r) / d)];
      };
      return (i ? "L" : "M") + to(a).join(" ") + "Q" + q.map(r1).join(" ") + " " + to(b).join(" ");
    })
    .join("") + "Z";
/** A round body with `n` soft lobes. */
const lobe = (R: number, a: number, n: number, o: number) =>
  Array.from({ length: 72 }, (_, i) => {
    const t = (i * Math.PI) / 36;
    const r = R * (1 + a * Math.cos(n * t + o * n));
    return (i ? "L" : "M") + r1(16 + r * Math.sin(t)) + " " + r1(16 - r * Math.cos(t));
  }).join("") + "Z";

/** The bodies, each a path on a 32 box. */
export const SHAPE_PATH: Record<BotShape, string> = {
  round: "M16 2a14 14 0 1 1 0 28a14 14 0 0 1 0-28Z",
  block: "M11 2.5H21A8.5 8.5 0 0 1 29.5 11V21A8.5 8.5 0 0 1 21 29.5H11A8.5 8.5 0 0 1 2.5 21V11A8.5 8.5 0 0 1 11 2.5Z",
  arch: "M16 2.2A12.8 12.8 0 0 1 28.8 15V25.6A4 4 0 0 1 24.8 29.6H7.2A4 4 0 0 1 3.2 25.6V15A12.8 12.8 0 0 1 16 2.2Z",
  leaf: "M6.2 2.5H17A12.5 12.5 0 0 1 29.5 15V25.8A3.7 3.7 0 0 1 25.8 29.5H15A12.5 12.5 0 0 1 2.5 17V6.2A3.7 3.7 0 0 1 6.2 2.5Z",
  hex: "M13.4 2.6a5.2 5.2 0 0 1 5.2 0l7.4 4.3a5.2 5.2 0 0 1 2.6 4.5v9.2a5.2 5.2 0 0 1-2.6 4.5l-7.4 4.3a5.2 5.2 0 0 1-5.2 0l-7.4-4.3a5.2 5.2 0 0 1-2.6-4.5v-9.2a5.2 5.2 0 0 1 2.6-4.5Z",
  bean: "M12 3.4C18 1 24.6 4 27.4 9.4C30 14.4 29.8 21 25.6 25.4C21.4 29.8 14.4 30.6 9 27.8C3.6 25 1.4 19.4 2.6 13.8C3.6 9 7 5.4 12 3.4Z",
  drop: "M16 1.6C18.6 6 28.6 11.4 28.6 18.8a12.6 11.8 0 0 1-25.2 0C3.4 11.4 13.4 6 16 1.6Z",
  pill: "M11 5.6H21a10.4 10.4 0 0 1 0 20.8H11A10.4 10.4 0 0 1 11 5.6Z",
  kite: poly([[16, -0.6], [32.6, 16], [16, 32.6], [-0.6, 16]], 7),
  sail: poly([[16, -0.5], [32.2, 28.8], [-0.2, 28.8]], 7.5),
  gem: poly([0, 1, 2, 3, 4].map((i): P => [16 + 16.4 * Math.sin(i * 1.2566), 17 + 16.4 * -Math.cos(i * 1.2566)]), 6),
  clover: lobe(12.9, 0.13, 4, 0.785),
  bloom: lobe(13.1, 0.12, 5, 0),
  shell: lobe(13.7, 0.055, 9, 0),
  ghost: "M4 15C4 7.5 9.4 2.5 16 2.5S28 7.5 28 15V25.4Q28 29.4 24.7 28.6Q22.5 28 21.2 26.5Q19.6 29.6 16 29.6T10.8 26.5Q9.5 28 7.3 28.6Q4 29.4 4 25.4Z",
  squircle: "M16 1.8C27.6 1.8 30.2 4.4 30.2 16S27.6 30.2 16 30.2 1.8 27.6 1.8 16 4.4 1.8 16 1.8Z",
  triangle: "M13.4 4.6Q16 1.4 18.6 4.6L29 24Q31.2 28.4 26.4 28.4H5.6Q.8 28.4 3 24Z",
  octopus: "M16 2.6C21.8 2.6 26 6.8 26 12.6C26 15.6 25.2 17.6 24 19.2Q28.6 19.6 29.2 23Q29.6 26.4 26.4 26.4Q25.6 29.6 22.2 28.8Q20.4 30.8 17.9 29.6Q16 30.8 14.1 29.6Q11.6 30.8 9.8 28.8Q6.4 29.6 5.6 26.4Q2.4 26.4 2.8 23Q3.4 19.6 8 19.2C6.8 17.6 6 15.6 6 12.6C6 6.8 10.2 2.6 16 2.6Z",
  dome: "M2.4 16C2.4 -3.2 29.6 -3.2 29.6 16V24.2Q29.6 29.8 24 29.8H8Q2.4 29.8 2.4 24.2Z",
  shield: "M16 2.2L27.2 5.6Q28.6 6 28.6 7.5V16Q28.6 25.6 16 29.8Q3.4 25.6 3.4 16V7.5Q3.4 6 4.8 5.6Z",
  octagon: "M11.4 2.4H20.6Q22 2.4 23 3.4L28.6 9Q29.6 10 29.6 11.4V20.6Q29.6 22 28.6 23L23 28.6Q22 29.6 20.6 29.6H11.4Q10 29.6 9 28.6L3.4 23Q2.4 22 2.4 20.6V11.4Q2.4 10 3.4 9L9 3.4Q10 2.4 11.4 2.4Z",
  cloud: "M7 13.4Q7.4 4.2 16 4.2Q24.6 4.2 25 13.4Q30 14.6 30 20.6Q30 27.8 22.8 27.8H9.2Q2 27.8 2 20.6Q2 14.6 7 13.4Z",
};

/**
  Where a body's features go. `k`: how far down its eyes sit, in the panel's dot rows (1.2 units each) from the middle. `c`: the
  line x + y = c its sticker's corner folds on, 3 to 5 in from the body's lower right edge. `small`: a body too narrow at its
  eyes for full ones.
*/
export const SHAPE_META: Record<BotShape, { k: number; c: number; small?: true }> = {
  round: { k: 0, c: 47.5 },
  block: { k: 0, c: 49 },
  arch: { k: 0, c: 51 },
  leaf: { k: 0, c: 51 },
  hex: { k: 0, c: 47.5 },
  bean: { k: 0, c: 47.5 },
  drop: { k: 2, c: 49 },
  pill: { k: 0, c: 47.5 },
  kite: { k: 0, c: 46 },
  sail: { k: 3, c: 51, small: true },
  gem: { k: 1, c: 49.5 },
  clover: { k: 0, c: 48.5 },
  bloom: { k: 0, c: 48.5 },
  shell: { k: 0, c: 48 },
  ghost: { k: -1, c: 48 },
  squircle: { k: 0, c: 50 },
  triangle: { k: 3, c: 51, small: true },
  octopus: { k: -2, c: 49 },
  dome: { k: 1, c: 51 },
  shield: { k: -1, c: 46.5 },
  octagon: { k: 0, c: 48.5 },
  cloud: { k: 1, c: 49 },
};

/** The tints as paint: a bot's bubbles, its Send and its marks, the same in light and dark, each dark enough for white words. */
export const TINT_COLOUR: Record<BotTint, string> = {
  ink: "oklch(.3 .01 262)",
  red: "oklch(.56 .19 24)",
  rust: "oklch(.54 .13 48)",
  amber: "oklch(.555 .12 70)",
  olive: "oklch(.52 .1 112)",
  green: "oklch(.52 .13 150)",
  teal: "oklch(.52 .1 178)",
  navy: "oklch(.5 .14 262)",
  violet: "oklch(.5 .18 295)",
  plum: "oklch(.52 .14 334)",
  slate: "oklch(.46 .03 262)",
  lavender: "oklch(.55 .15 295)",
  pink: "oklch(.55 .18 358)",
  sky: "oklch(.53 .11 235)",
};
/** The tints as light: the colour a face's eyes glow in, brighter than its paint. Ink is the black and white face: white eyes. */
export const TINT_GLOW: Record<BotTint, string> = {
  ink: "#ffffff",
  red: "#ff4b55",
  rust: "#ff7a1a",
  amber: "#ffb400",
  olive: "#a8c62a",
  green: "#22b455",
  teal: "#10b39b",
  navy: "#2f6bff",
  violet: "#6b5cff",
  plum: "#b54bff",
  slate: "#9db0d0",
  lavender: "#a98bff",
  pink: "#ff4fa3",
  sky: "#1fb2f5",
};
/** A tint's dot in New bot: its glow, and near black for ink, whose white would be lost on the card. */
export const swatchOf = (t: BotTint) => (t === "ink" ? "#1d1e24" : TINT_GLOW[t]);

/** Names a screen reader says for a tint and a body, in the pickers. */
export const TINT_NAME: Record<BotTint, string> = { ink: "Black", red: "Red", rust: "Rust", amber: "Amber", olive: "Olive", green: "Green", teal: "Teal", navy: "Blue", violet: "Violet", plum: "Plum", slate: "Grey", lavender: "Lavender", pink: "Pink", sky: "Sky" };
export const SHAPE_NAME: Record<BotShape, string> = { round: "Round", block: "Square", arch: "Arch", leaf: "Leaf", hex: "Hexagon", bean: "Bean", drop: "Drop", pill: "Pill", kite: "Diamond", sail: "Sail", gem: "Pentagon", clover: "Clover", bloom: "Flower", shell: "Shell", ghost: "Ghost", squircle: "Soft square", triangle: "Triangle", octopus: "Octopus", dome: "Dome", shield: "Shield", octagon: "Octagon", cloud: "Cloud" };

/** The faces New bot offers, in its pickers' order. The bodies and tints left out are older ones: a bot that has one keeps it. */
export const NEW_SHAPES: readonly BotShape[] = ["ghost", "squircle", "triangle", "octopus", "round", "hex", "dome", "leaf", "pill", "shield", "octagon", "cloud"];
export const NEW_TINTS: readonly BotTint[] = ["lavender", "navy", "teal", "green", "amber", "rust", "red", "pink", "plum", "violet", "sky", "ink"];
/** What a picker shows for a bot being changed: its own first when it isn't one of those offered, so what it has is always there to keep. */
export const withOwn = <T extends string>(offered: readonly T[], own: T | undefined): readonly T[] => (own && !offered.includes(own) ? [own, ...offered] : offered);

/**
  The face a new bot starts with: the first tint offered that no bot of yours has, never ink, so it is a bright one, on the first
  body none has. Once every tint is taken, the first pair none has.
*/
export function freshFace(bots: readonly { face: { shape: BotShape; tint: BotTint }; retired?: unknown }[]): { shape: BotShape; tint: BotTint } {
  const faces = bots.filter((b) => !b.retired).map((b) => b.face);
  const bright = NEW_TINTS.filter((t) => t !== "ink");
  const shape = NEW_SHAPES.find((s) => !faces.some((f) => f.shape === s)) ?? NEW_SHAPES[0];
  const tint = bright.find((t) => !faces.some((f) => f.tint === t));
  if (tint) return { shape, tint };
  for (const s of NEW_SHAPES) for (const t of bright) if (!faces.some((f) => f.shape === s && f.tint === t)) return { shape: s, tint: t };
  return { shape, tint: bright[0] };
}

/** The two ways a face is drawn: a dark LED panel whose eyes glow, or a holographic sticker with a peeling corner. */
export type FaceStyle = "matrix" | "sticker";
export const FACE_STYLES: readonly FaceStyle[] = ["matrix", "sticker"];

/**
  How a bot stands, as its face shows it: awake (it blinks), working (three dots run), asleep (flat dim eyes: paused), needs
  (uneven eyes looking up and a blue sparkle: it asks you), glad (two arcs: its work came back done).
*/
export type FaceState = "awake" | "working" | "asleep" | "needs" | "glad";

/** A face that isn't known (an older record, a hand-edited file) is drawn as the first body in ink, never as nothing. */
export const shapeOf = (s: string | undefined): BotShape => ((BOT_SHAPES as readonly string[]).includes(s ?? "") ? (s as BotShape) : "round");
export const tintOf = (t: string | undefined): BotTint => ((BOT_TINTS as readonly string[]).includes(t ?? "") ? (t as BotTint) : "ink");
/** The tint's colour, for a bubble or a send button in the bot's colour. */
export const tintColour = (t: string | undefined) => TINT_COLOUR[tintOf(t)];
/**
  The tint as a mark on the page itself: a bar, a name written in it. Ink's paint is made to have white words on it and is near black in
  both looks, so in the dark one a main bot's bars and name were not to be seen; there it is the page's own ink, light on dark.
*/
export const markColour = (t: string | undefined) => (tintOf(t) === "ink" ? "var(--l-ink)" : tintColour(t));
