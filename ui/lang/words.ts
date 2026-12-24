/*
  npm run words: the pieces of English a person reads that have no Indonesian yet, with the file and line of each.
    npm run words -- --json words.json    every piece as a list for a translator: id, area, words, gaps, and where they are used
    npm run words -- --json todo.json --missing [--area bots]    the same, of only those with no answer, or of one area
    npm run words -- --clashes            words the app shows and also compares with one written in its code, not settled yet
  Each run also writes ui/lang/sites.json again, what the build has to know of the source and can't work out without the types
  (transform.ts, Sites), ui/lang/id/said.json, which sentences are the engine's (dictionary.ts), and ui/lang/id/gaps.json, what can stand in their gaps (gaps.ts): run it after a change to the app's words, and a test says when it was forgotten. Translations come back with ui/lang/merge.ts. The dictionary is ui/lang/id/*.json, how to say things ui/lang/glossary-id.md.
*/
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { collect, missing, unsettled, type Piece } from "./collect.ts";
import { GAPS_FILE, readDictionary, SAID_FILE, wordFor } from "./dictionary.ts";
import { SITES_FILE } from "./transform.ts";

const args = process.argv.slice(2);
const after = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const { pieces, clashes, sites, said, gaps } = collect();
/** As JSON with a line for each, and what is in a list on one line, so a change to one sentence reads as one. */
const lines = (what: object) => `${JSON.stringify(what, null, 1).replace(/\[\s+((?:"(?:[^"\\]|\\.)*",?\s*)+)\]/g, (_all, s: string) => `[${s.trim().replace(/",\s+(?=")/g, '", ')}]`)}\n`;
// What only this can tell, for the build (transform.ts) and the engine (say.ts): kept as the source is now.
for (const [file, what] of [[SITES_FILE, sites], [SAID_FILE, said], [GAPS_FILE, gaps]] as const) {
  const now = file === GAPS_FILE ? lines(what) : `${JSON.stringify(what, null, 1)}\n`;
  if (!existsSync(file) || readFileSync(file, "utf8") !== now) writeFileSync(file, now);
}
const d = readDictionary();
const area = after("--area");
const todo = missing(pieces, d);

if (args.includes("--clashes")) {
  const open = unsettled(clashes, d);
  for (const c of open) console.log(`${c.by}  “${c.meets}”  ${c.code}\n    meets “${c.word}” from ${c.at}`);
  console.log(open.length ? `${open.length} to settle in ui/lang/id/not-words.json: under "same" by file when the compared word is one the app shows, or under "settled" with why it can stay.` : "Every shown word that is also compared is settled.");
} else if (after("--json")) {
  const list = (args.includes("--missing") ? todo : pieces).filter((p) => !area || p.area === area);
  const has = (p: Piece) => wordFor(d, p.file ?? p.where[0].file, { key: p.key, here: Boolean(p.file) });
  writeFileSync(
    after("--json")!,
    `${JSON.stringify(
      list.map((p) => ({
        id: p.id,
        area: p.area,
        text: p.key,
        ...(p.gaps.length && { gaps: p.gaps.map((g, i) => ({ gap: `{${i}}`, code: g.code, ...(g.plural && { plural: "only English's one and many: may be left out" }) })) }),
        ...(p.engine && { from: p.fills ? `the engine: it stands in a gap of ${JSON.stringify(p.fills)}, and is said only there` : "the engine: the window finds this sentence by its pattern" }),
        ...(p.ask && { ask: `Is this for a person? ${p.ask[0].toUpperCase()}${p.ask.slice(1)}. null if not.` }),
        ...(p.file && { only: p.file }),
        where: p.where.map((w) => `${w.file}:${w.line}  ${w.code}`),
        ...(p.times > 1 && { times: p.times }),
        ...(has(p) !== undefined && { now: has(p) }),
      })),
      null,
      1,
    )}\n`,
  );
  console.log(`${list.length} pieces in ${after("--json")}.`);
} else {
  const list = todo.filter((p) => !area || p.area === area);
  for (const p of list) console.log(`${p.where[0].file}:${p.where[0].line}  ${JSON.stringify(p.key)}${p.ask ? `  (${p.ask}?)` : ""}`);
  const by = new Map<string, number>();
  for (const p of list) by.set(p.area, (by.get(p.area) ?? 0) + 1);
  console.log(list.length ? `${list.length} of ${pieces.length} pieces have no Indonesian: ${[...by].map(([a, n]) => `${a} ${n}`).join(", ")}.` : `All ${pieces.length} pieces have their Indonesian.`);
}
