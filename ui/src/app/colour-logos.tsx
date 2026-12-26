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

/**
  Instabox's mark, as its own site has it: white lines on a black tile. The tile is a part of it, so it is the same in every look and is no
  one-colour mark. Its name is said beside it.
*/
export function InstaboxMark({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={className ? `lc-mark lc-ibx-m ${className}` : "lc-mark lc-ibx-m"} data-brand="instabox">
      <rect width="32" height="32" rx="7" fill="#000" />
      <path transform="translate(4.39 2.92) scale(0.82)" d="M15.38 0L1.96 8.88C1.49 9.19 0.87 9.03 0.59 8.54C0.3 8.05 0.49 7.43 1 7.2L15.38 0ZM28.56 22.3L15.58 31.43C14.91 31.9 13.96 31.72 13.54 30.97C13.13 30.25 13.41 29.32 14.16 28.98L28.56 22.3ZM28.56 18.55L15.58 27.69C14.91 28.15 13.96 27.97 13.54 27.23C13.13 26.5 13.41 25.57 14.16 25.24L28.56 18.55ZM28.56 14.81L15.58 23.95C14.91 24.41 13.96 24.23 13.54 23.48C13.13 22.76 13.41 21.83 14.16 21.5L28.56 14.81ZM28.56 11.1L15.58 20.23C14.91 20.7 13.96 20.52 13.54 19.77C13.13 19.05 13.41 18.12 14.16 17.78L28.56 11.1ZM28.3 7.48L15.56 16.46C14.89 16.95 13.93 16.75 13.52 16.03C13.11 15.3 13.39 14.37 14.16 14.04L28.33 7.48H28.3ZM25.08 5.63L11.66 14.48C11.2 14.79 10.58 14.63 10.29 14.14C10.01 13.65 10.19 13.03 10.71 12.8L25.08 5.63ZM21.83 3.74L8.41 12.59C7.94 12.9 7.32 12.75 7.04 12.26C6.76 11.77 6.94 11.15 7.45 10.92L21.83 3.74ZM18.6 1.88L5.18 10.74C4.72 11.05 4.1 10.89 3.81 10.4C3.53 9.91 3.71 9.29 4.23 9.06L18.6 1.88ZM13.52 27.23L10.19 29.68C9.96 29.83 9.65 29.78 9.52 29.52C9.39 29.29 9.49 28.98 9.72 28.88L13.49 27.23H13.52ZM13.52 23.51L6.99 27.85C6.76 28 6.45 27.92 6.29 27.69C6.16 27.46 6.24 27.15 6.5 27.02C6.5 27.02 13.52 23.51 13.52 23.54V23.51ZM13.52 19.77L3.74 25.99C3.51 26.14 3.2 26.06 3.04 25.81C2.89 25.57 2.99 25.24 3.25 25.11C3.25 25.11 13.52 19.74 13.52 19.77ZM13.52 16.03L0.77 23.97C0.54 24.13 0.2 24.05 0.07 23.79C-0.08 23.56 0.02 23.23 0.28 23.1L13.54 16.03H13.52ZM10.29 14.14L0.77 20.23C0.54 20.39 0.23 20.31 0.07 20.05C-0.08 19.82 0.02 19.48 0.28 19.35L10.29 14.14ZM7.04 12.28L0.74 16.49C0.51 16.65 0.2 16.57 0.05 16.34H0.07C-0.06 16.1 0.02 15.79 0.28 15.66L7.07 12.31L7.04 12.28ZM3.81 10.43L0.74 12.72C0.54 12.88 0.2 12.83 0.07 12.59C-0.06 12.36 0.05 12.05 0.28 11.95L3.81 10.43Z" fill="#fff" />
    </svg>
  );
}
