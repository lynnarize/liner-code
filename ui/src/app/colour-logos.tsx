/*
  A tool's or maker's logo in its maker's own colours, for the places that show who works in something at a glance: the
  sidebar's rows and the bots' screens. The session page, the pickers and Settings keep the one-colour ModelMark. The shapes
  are brands.ts's (LobeHub's drawings, github.com/lobehub/lobe-icons, MIT); only the colours are added here, as LobeHub's colour
  set draws them. Codex's colour file draws its mark small on a white tile, so here the full-size mark takes the tile's
  gradient. A logo its maker draws in black and white (OpenAI, xAI, OpenCode, Cursor, Ollama…) has no colours of its own and
  falls back to ModelMark in the current ink, so it turns light in the dark.
*/
import { useId } from "react";
import { BRANDS, type Brand } from "./brands";
import { ModelMark, type MarkKind } from "./icons";

type Stop = [offset: number, colour: string, opacity?: number];
type Grad = { x1: number; y1: number; x2: number; y2: number; stops: Stop[] };
/** One layer: a path of brands.ts (by its index there) painted with a colour, "ink" for the current ink, or a gradient. */
type Layer = { path: number; fill: string | Grad };
type Colours = { layers: Layer[] };

const one = (fill: string): Colours => ({ layers: [{ path: 0, fill }] });

export const COLOUR_LOGOS: Partial<Record<Brand, Colours>> = {
  claude: one("#D97757"),
  claudecode: one("#D97757"),
  deepseek: one("#4D6BFE"),
  qwen: one("#082DFF"),
  codex: { layers: [{ path: 0, fill: { x1: 12, y1: 3, x2: 12, y2: 21, stops: [[0, "#B1A7FF"], [0.5, "#7A9DFF"], [1, "#3941FF"]] } }] },
  // Gemini's star is drawn four times: blue, then green, red and yellow light fading in from three sides.
  gemini: {
    layers: [
      { path: 0, fill: "#3186FF" },
      { path: 0, fill: { x1: 7, y1: 15.5, x2: 11, y2: 12, stops: [[0, "#08B962"], [1, "#08B962", 0]] } },
      { path: 0, fill: { x1: 8, y1: 5.5, x2: 11.5, y2: 11, stops: [[0, "#F94543"], [1, "#F94543", 0]] } },
      { path: 0, fill: { x1: 3.5, y1: 13.5, x2: 17.5, y2: 12, stops: [[0, "#FABC12"], [0.46, "#FABC12", 0]] } },
    ],
  },
  // Kimi's dot is blue and its letter is the current ink.
  kimi: { layers: [{ path: 0, fill: "#1783FF" }, { path: 1, fill: "ink" }] },
};

/** Whether a mark has colours of its own here (else ColourMark draws the one-colour ModelMark). */
export const hasColours = (kind: MarkKind): boolean => kind !== "demo" && kind !== "other" && !!COLOUR_LOGOS[kind];

/** A logo in its maker's colours, decorative (the name is always said beside it or in the row's label). Gradient ids are made per use, so two on a page never share one. */
export function ColourMark({ kind, size = 14, className }: { kind: MarkKind; size?: number; className?: string }) {
  const id = useId();
  if (kind === "demo" || kind === "other" || !COLOUR_LOGOS[kind]) return <ModelMark kind={kind} size={size} />;
  const { layers } = COLOUR_LOGOS[kind]!;
  const paths = BRANDS[kind].paths;
  const gid = (i: number) => `${id}-g${i}`;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className={className ? `lc-mark lc-cmark ${className}` : "lc-mark lc-cmark"} data-brand={kind} fillRule="evenodd" clipRule="evenodd">
      {layers.some((l) => typeof l.fill !== "string") && (
        <defs>
          {layers.map((l, i) =>
            typeof l.fill === "string" ? null : (
              <linearGradient key={i} id={gid(i)} gradientUnits="userSpaceOnUse" x1={l.fill.x1} y1={l.fill.y1} x2={l.fill.x2} y2={l.fill.y2}>
                {l.fill.stops.map(([o, c, a], j) => (
                  <stop key={j} offset={o} stopColor={c} stopOpacity={a} />
                ))}
              </linearGradient>
            ),
          )}
        </defs>
      )}
      {layers.map((l, i) => (
        <path key={i} d={paths[l.path]} fill={typeof l.fill !== "string" ? `url("#${gid(i)}")` : l.fill === "ink" ? "currentColor" : l.fill} />
      ))}
    </svg>
  );
}
