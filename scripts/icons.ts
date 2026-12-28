/*
  Writes ui/src/app/icon-set.ts, the drawings the app's icons are made of, from the set's own files in docs/brand/icons/svg.
  The app draws from that file alone: no picture is loaded as it runs, and nothing of a file is put into the page as HTML.
  After a drawing changes, run `node scripts/icons.ts`; engine/test/icon-set.test.ts fails while the two differ.
*/
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SVG = new URL("../docs/brand/icons/svg/", import.meta.url);
const OUT = new URL("../ui/src/app/icon-set.ts", import.meta.url);

/** What every icon of the set is drawn with, which icon-draw.tsx says once for all of them. */
const FRAME: Record<string, string> = { viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round", "stroke-width": "1.25" };
/** The marks: heavier than an icon on purpose, one with a setting and two with a second colour, so icons.tsx draws them in code. */
export const MARKS = ["level", "liner", "liner-mono", "fusion"];

const attrs = (s: string) => Object.fromEntries([...s.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
/** A file's name as the name of its drawing: new-session is NewSession. */
export const nameOf = (file: string) => file.replace(/(?:^|-)(\w)/g, (_, c: string) => c.toUpperCase());

/** An icon's lines and its filled parts, each as one path. A file with anything else in it is refused, since that would be left out without a word. */
export function read(name: string, svg: string): { line: string; fill: string } {
  const m = /^\s*<svg ([^>]*)>([\s\S]*)<\/svg>\s*$/.exec(svg);
  if (!m) throw new Error(`${name}: not one <svg>`);
  const frame = attrs(m[1]);
  for (const [k, v] of Object.entries(FRAME)) if (frame[k] !== v) throw new Error(`${name}: ${k} is ${frame[k]}, not ${v}`);
  const out = { line: "", fill: "" };
  const left = m[2].replace(/<path ([^>]*?)\s*\/>/g, (_, a: string) => {
    const { d, ...rest } = attrs(a);
    const said = Object.entries(rest).map(([k, v]) => `${k}=${v}`).filter((x) => x !== "fill-rule=evenodd").sort().join(" ");
    if (!d || (said && said !== "fill=currentColor stroke=none")) throw new Error(`${name}: a path with ${said || "no d"}`);
    // A path that starts with a small m would go on from where the one before it ended.
    if (!d.startsWith("M")) throw new Error(`${name}: a path that doesn't start with M`);
    out[said ? "fill" : "line"] += d;
    return "";
  });
  if (left.trim()) throw new Error(`${name}: more than paths in it (${left.trim().slice(0, 40)})`);
  return out;
}

/** The whole of icon-set.ts. */
export function written(): string {
  const files = readdirSync(SVG).filter((f) => f.endsWith(".svg")).map((f) => f.slice(0, -4)).filter((f) => !MARKS.includes(f)).sort();
  const rows = files.map((f) => {
    const { line, fill } = read(f, readFileSync(new URL(`${f}.svg`, SVG), "utf8"));
    return `export const ${nameOf(f)}: Drawing = [${[line, ...(fill ? [fill] : [])].map((d) => JSON.stringify(d)).join(", ")}];`;
  });
  return `/*
  Written by scripts/icons.ts from docs/brand/icons/svg: change a drawing there, not here.
  One drawing to a name, on a grid of 16: its lines, then its filled parts if it has any. Each is an export of its own, so a page that
  draws ten of them (the phone's) carries ten.
*/
export type Drawing = readonly [line: string, fill?: string];

${rows.join("\n")}
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = written();
  writeFileSync(OUT, text);
  console.log(`${text.match(/^export const /gm)?.length} icons written to ui/src/app/icon-set.ts`);
}
