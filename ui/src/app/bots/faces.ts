/*
  A bot's face as data: fourteen bodies on a 32-unit box, eleven tints, and the eyes, which are the two strokes of Liner's own
  mark and carry how the bot stands. Face.tsx draws these. No React and no alias imports here, so plain Node can test it
  (engine/test/bots-ui.test.ts).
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
};

/** The tints, the same in light and dark: the eyes are white on every one. */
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
};

/** Names a screen reader says for a tint and a body, in the pickers. */
export const TINT_NAME: Record<BotTint, string> = { ink: "Black", red: "Red", rust: "Rust", amber: "Amber", olive: "Olive", green: "Green", teal: "Teal", navy: "Blue", violet: "Violet", plum: "Plum", slate: "Grey" };
export const SHAPE_NAME: Record<BotShape, string> = { round: "Round", block: "Square", arch: "Arch", leaf: "Leaf", hex: "Hexagon", bean: "Bean", drop: "Drop", pill: "Pill", kite: "Diamond", sail: "Triangle", gem: "Pentagon", clover: "Clover", bloom: "Flower", shell: "Shell" };

/**
  How a bot stands, as its eyes show it: awake (the two strokes), working (the same, looking left and right slowly), asleep (two
  flat lines, the body faded: paused), needs (two upright strokes: it asks you), glad (two arcs: its work came back done).
*/
export type FaceState = "awake" | "working" | "asleep" | "needs" | "glad";
export const EYE_PATH: Record<FaceState, string> = {
  awake: "M11.9 19.9 14.2 12.6M17.8 19.9 20.1 12.6",
  working: "M11.9 19.9 14.2 12.6M17.8 19.9 20.1 12.6",
  asleep: "M9.6 17.6H13.6M18.4 17.6H22.4",
  needs: "M12.4 19.8V12.2M19.6 19.8V12.2",
  glad: "M9.6 17.6Q11.6 13.4 13.6 17.6M18.4 17.6Q20.4 13.4 22.4 17.6",
};

/** A face that isn't known (an older record, a hand-edited file) is drawn as the first body in ink, never as nothing. */
export const shapeOf = (s: string | undefined): BotShape => ((BOT_SHAPES as readonly string[]).includes(s ?? "") ? (s as BotShape) : "round");
export const tintOf = (t: string | undefined): BotTint => ((BOT_TINTS as readonly string[]).includes(t ?? "") ? (t as BotTint) : "ink");
/** The tint's colour, for a bubble or a send button in the bot's colour. */
export const tintColour = (t: string | undefined) => TINT_COLOUR[tintOf(t)];
