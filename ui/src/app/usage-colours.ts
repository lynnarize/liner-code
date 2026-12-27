/*
  The colours of the models in Usage's day chart, its split bar and its list's marks (Usage.tsx). A maker has one colour, the same
  whatever the order or the period, near its own logo's (brands.ts TINTS). Not that very one, since half the makers are a near blue or
  purple there (DeepSeek, GLM, Kimi, Gemini, Qwen, Meta), and side by side in a bar nobody could tell them apart: DeepSeek keeps the
  blue, and GLM is a teal, Kimi a magenta, Qwen a violet and Gemini a yellow here. Those and Claude pass the chart checks with every pair
  of them side by side, on the light card (#ffffff) and the dark one (#252528): apart at a glance (15 or more in OKLab), and still apart
  to somebody who doesn't see red or green (8 or more). engine/test/usage-page.test.ts works that out again from this table.

  A maker's first model has the colour, its second a lighter step and its third another. OpenAI's logo is black and white, so its colour
  is the ink's; every other maker without a colour of its own (`none`) takes greys apart from OpenAI's. Colour is never the only sign:
  the list under the bar names each one beside its mark, and a day's own words list its models.
  Apart from React and with no alias imports, so plain Node can test it.
*/
export type Steps = readonly [string, string, string];
export type MakerColours = { light: Steps; dark: Steps };

export const MAKER_COLOURS = {
  claude: { light: ["#D97757", "#EDB8A5", "#9C432A"], dark: ["#D97757", "#EDB8A5", "#A3492D"] },
  openai: { light: ["#1C1C1F", "#6A6A73", "#B6B6BE"], dark: ["#ECECEE", "#A3A3AB", "#6C6C74"] },
  deepseek: { light: ["#4664FA", "#A3B2FD", "#2438A6"], dark: ["#4664FA", "#A3B2FD", "#728AFC"] },
  gemini: { light: ["#C1BA1A", "#E3DF94", "#7A7500"], dark: ["#73760A", "#CCCC66", "#9EA136"] },
  qwen: { light: ["#BD83ED", "#DDC5F6", "#7A45A8"], dark: ["#B77DE7", "#DDC5F6", "#7E4DAE"] },
  glm: { light: ["#0DB3A5", "#96DDD5", "#08746B"], dark: ["#0DB3A5", "#96DDD5", "#0A7C72"] },
  kimi: { light: ["#96149A", "#D58FD6", "#5C0A60"], dark: ["#BF2FA6", "#EDB3E1", "#D86CC4"] },
  nvidia: { light: ["#679400", "#B5D377", "#3C5700"], dark: ["#4DA01B", "#A6D586", "#33700F"] },
  meta: { light: ["#2186BC", "#93C8E6", "#0D5179"], dark: ["#0A7CA8", "#8FCCE4", "#46A3C9"] },
  minimax: { light: ["#A8134F", "#E293B2", "#6B0A32"], dark: ["#AB4261", "#EBB4C3", "#CB7089"] },
  mistral: { light: ["#9F6105", "#D9B27A", "#5F3900"], dark: ["#A5701A", "#E6CB9B", "#C9994C"] },
  mimo: { light: ["#7F3A14", "#CE9C82", "#4C200A"], dark: ["#874A28", "#D3AB93", "#AF7654"] },
  none: { light: ["#8F8F98", "#5C5C65", "#3A3A41"], dark: ["#85858D", "#C3C3C9", "#5B5B62"] },
} as const satisfies Record<string, MakerColours>;
export type Maker = keyof typeof MAKER_COLOURS;

/** The models folded into one at the end of the bar and on top of a day: fainter than any model's own. */
export const REST_COLOUR = { light: "#D6D6DB", dark: "#48484D" } as const;

/** Whose colour a mark has (model.ts markOf): a tool's own logo stands for its maker where one is known, and all else is `none`. */
export const makerOf = (mark: string): Maker => (mark === "claudecode" ? "claude" : mark === "codex" ? "openai" : mark === "antigravity" ? "gemini" : mark in MAKER_COLOURS && mark !== "none" ? (mark as Maker) : "none");

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const shine = (hex: string) => [1, 3, 5].map((i) => linear(Number.parseInt(hex.slice(i, i + 2), 16) / 255)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0.05);
const INK = "#1C1C1F";
const WHITE = "#FFFFFF";
/** What a mark and a share are written in on a colour: the near-black or the white, whichever stands out more. */
export const inkOn = (hex: string): string => (shine(hex) / shine(INK) >= shine(WHITE) / shine(hex) ? INK : WHITE);

/** A model's colour in either look. */
export type Paint = { light: string; dark: string };
export const REST: Paint = REST_COLOUR;

/**
  Each model's colour, by its key, in the order they come. `kept` holds the step a model was given before and is added to: while the page
  is open a model stays in its colour, though another period puts another one of its maker first. Of two that were given the same one in
  periods apart, the first keeps it. Past its maker's third in one period a model is the rest's grey.
*/
export function paintsFor(models: readonly { key: string; maker: Maker }[], kept: Map<string, number>): Map<string, Paint> {
  const each = [...new Map(models.map((m) => [m.key, m])).values()];
  const taken = new Set<string>();
  const steps = new Map<string, number>();
  for (const m of each) {
    const step = kept.get(m.key);
    if (step === undefined || taken.has(`${m.maker} ${step}`)) continue;
    taken.add(`${m.maker} ${step}`);
    steps.set(m.key, step);
  }
  for (const m of each) {
    if (steps.has(m.key)) continue;
    const step = [0, 1, 2].find((n) => !taken.has(`${m.maker} ${n}`));
    if (step === undefined) continue;
    taken.add(`${m.maker} ${step}`);
    steps.set(m.key, step);
    kept.set(m.key, step);
  }
  return new Map(each.map((m) => {
    const step = steps.get(m.key);
    const c = MAKER_COLOURS[m.maker];
    return [m.key, step === undefined ? REST : { light: c.light[step], dark: c.dark[step] }];
  }));
}
