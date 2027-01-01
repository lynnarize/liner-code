/*
  A bot's face as data: the names of its twenty-two bodies, its fourteen tints and what colour each is, the three ways it is drawn
  and which faces New bot offers. The bodies' outlines are in face-bodies.ts, face-play.ts moves them, face-paint.ts draws them and
  Face.tsx shows them. No React and no alias imports here, so plain Node can test it (engine/test/bots-faces.test.ts).
*/
import type { BotShape, BotTint } from "../../../../contracts/src/bots.ts";
import { BOT_SHAPES, BOT_TINTS } from "../../../../contracts/src/bots.ts";
import type { AvatarColors, Rgb } from "./bloub/drawing.ts";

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
/**
  The tints as a flat body, under white eyes: bloub's own palette where it has the colour, and ours for olive, violet, plum and sky.
  A pair is one for the light look and one for the dark; the black and white bot's turns round, eyes and all.
*/
export const TINT_FLAT: Record<BotTint, string | readonly [light: string, dark: string]> = {
  ink: ["#000000", "#ffffff"],
  red: "#fb2c3f",
  rust: "#fe6a10",
  amber: "#f69312",
  olive: "#8ea520",
  green: "#13c16f",
  teal: "#15b8a3",
  navy: "#1e86fc",
  violet: "#6b5cff",
  plum: "#b54bff",
  slate: ["#959595", "#777777"],
  lavender: "#905afa",
  pink: "#f93498",
  sky: "#1ba9ec",
};
/** The black and white bot's sticker is plain silver: bloub's foil turns to it for a grey. */
const SILVER = "#a8a8a8";
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as Rgb;
const WHITE: Rgb = [1, 1, 1];
const BLACK: Rgb = [0, 0, 0];
/** What bloub is told to draw a face in. The black and white bot's eyes are white in Matrix, where bloub would light them ice blue. */
export function faceColours(tint: string | undefined, style: FaceStyle, dark: boolean): AvatarColors {
  const t = tintOf(tint);
  if (style === "matrix") return t === "ink" ? { body: BLACK, eyes: WHITE, lamp: WHITE, onDark: dark } : { body: rgb(TINT_GLOW[t]), eyes: WHITE, onDark: dark };
  // A plain grey would come out as the same silver.
  if (style === "sticker" && (t === "ink" || t === "slate")) return { body: rgb(t === "ink" ? SILVER : TINT_GLOW.slate), eyes: BLACK };
  const flat = TINT_FLAT[t];
  return { body: rgb(typeof flat === "string" ? flat : flat[+dark]), eyes: t === "ink" && dark ? BLACK : WHITE };
}
/** A tint's dot in New bot: its glow, and near black for ink, whose white would be lost on the card. */
export const swatchOf = (t: BotTint) => (t === "ink" ? "#1d1e24" : TINT_GLOW[t]);

/** Names a screen reader says for a tint and a body, in the pickers. */
export const TINT_NAME: Record<BotTint, string> = { ink: "Black", red: "Red", rust: "Rust", amber: "Amber", olive: "Olive", green: "Green", teal: "Teal", navy: "Blue", violet: "Violet", plum: "Plum", slate: "Grey", lavender: "Lavender", pink: "Pink", sky: "Sky" };
export const SHAPE_NAME: Record<BotShape, string> = { round: "Round", block: "Square", arch: "Arch", leaf: "Leaf", hex: "Hexagon", bean: "Bean", drop: "Drop", pill: "Pill", kite: "Diamond", sail: "Sail", gem: "Pentagon", clover: "Clover", bloom: "Flower", shell: "Shell", ghost: "Ghost", squircle: "Soft square", triangle: "Triangle", octopus: "Octopus", dome: "Dome", shield: "Shield", octagon: "Octagon", cloud: "Cloud" };

/** The faces New bot offers, in its pickers' order. The bodies and tints left out are older ones: a bot that has one keeps it. */
export const NEW_SHAPES: readonly BotShape[] = ["ghost", "squircle", "triangle", "octopus", "hex", "dome", "leaf", "pill", "shield", "octagon", "cloud", "round"];
export const NEW_TINTS: readonly BotTint[] = ["lavender", "navy", "teal", "green", "amber", "rust", "red", "pink", "plum", "violet", "sky", "ink"];
/** What a picker shows for a bot being changed: its own first when it isn't one of those offered, so what it has is always there to keep. */
export const withOwn = <T extends string>(offered: readonly T[], own: T | undefined): readonly T[] => (own && !offered.includes(own) ? [own, ...offered] : offered);

/**
  The face a new bot starts with: the first body offered that no bot of yours has, in the first tint none has, never ink, so it is a
  bright one. The circle comes last, since your main bot is one. Once every tint is taken, the first pair none has.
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

/** The three ways a face is drawn: a dark LED panel whose eyes glow, a holographic sticker with a peeling corner, or one plain colour. */
export type FaceStyle = "matrix" | "sticker" | "flat";
export const FACE_STYLES: readonly FaceStyle[] = ["matrix", "sticker", "flat"];

/**
  How a bot stands, as its face shows it: awake (it blinks), working (it reads across its lines), thinking (it looks up, one way and the
  other), asleep (shut eyes, leaning over: paused). There is none for news: a bot that asks you, or whose work came back, once had a
  face of its own, a still picture that never blinked or saw the pointer, and it read as stuck (the owner, 2026-12-29). Its row says it.
*/
export type FaceState = "awake" | "working" | "thinking" | "asleep";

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
