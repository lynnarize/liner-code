/*
  Each Phosphor icon carries its glyph in all six weights (thin, light, regular, bold, fill, duotone), and the app draws
  only three of them (icons.tsx: regular for every icon, bold and fill for a handful). The build keeps those three and
  drops the rest from each icon's file, so the first script holds about half as much of Phosphor: nothing on screen
  changes, since a weight the app never asks for is never drawn. A weight asked for that isn't kept would draw an empty
  icon, so engine/test/polish-speed.test.ts checks every weight named in ui/src against this list.
*/

/** The weights the app draws. Add one here before an icon asks for it. */
export const KEPT_WEIGHTS = ["regular", "bold", "fill"] as const;

/** Whether a module is one of Phosphor's per-icon weight tables (dist/defs/Name.es.js). */
export const isWeightTable = (id: string) => /[\\/]@phosphor-icons[\\/]react[\\/]dist[\\/]defs[\\/][^\\/]+\.m?js$/.test(id.split("?")[0]);

/**
  An icon's weight table with only the kept weights: `new Map([["bold", …], ["duotone", …], …])` loses the entries
  whose name isn't kept. Read with a small scanner that knows brackets and strings, not a pattern, so a path's
  numbers or a nested call can't cut an entry short. A file that isn't the shape expected comes back as it was.
*/
export function keepWeights(code: string, keep: readonly string[] = KEPT_WEIGHTS): string {
  const start = code.indexOf("new Map([");
  if (start < 0) return code;
  let i = start + "new Map([".length;
  const kept: string[] = [];
  let dropped = 0;
  for (;;) {
    while (i < code.length && /[\s,]/.test(code[i])) i++;
    if (code[i] === "]") break;
    if (code[i] !== "[") return code;
    // One entry, from its [ to the ] that closes it.
    const from = i;
    let depth = 0;
    for (; i < code.length; i++) {
      const c = code[i];
      if (c === '"' || c === "'" || c === "`") {
        for (i++; i < code.length && code[i] !== c; i++) if (code[i] === "\\") i++;
        continue;
      }
      if (c === "[" || c === "(" || c === "{") depth++;
      else if (c === "]" || c === ")" || c === "}") {
        depth--;
        if (depth === 0) break;
      }
    }
    if (i >= code.length) return code;
    const entry = code.slice(from, ++i);
    const name = /^\[\s*["']([a-z]+)["']/.exec(entry)?.[1];
    if (!name) return code;
    if (keep.includes(name)) kept.push(entry);
    else dropped++;
  }
  if (!dropped || !kept.length) return code;
  return `${code.slice(0, start)}new Map([${kept.join(", ")}${code.slice(i)}`;
}
