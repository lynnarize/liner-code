/*
  Takes translations back into ui/lang/id/*.json, each into its area's file, sorted by the English so a change reads as one line.
    node ui/lang/merge.ts answers.json [more.json …]
    node ui/lang/merge.ts --tidy    takes out the words whose English left the source
  An answers file is { id: "Indonesian" | null }, the ids from `npm run words -- --json`. null says the piece isn't words for a person,
  and goes to not-words.json under what was asked about it. One English word with another meaning in one file:
  { id: { "*": "Buka", "ui/src/app/Home.tsx": "Terbuka" } }.

  A translation must have every gap of its English, and no other: one that lost a gap is refused, with what the gap holds, and the rest
  go in. Only a gap that chooses between English's one and many may be left out, since Indonesian says "3 file", and an ending ("s")
  has to be. Exits with 1 when anything was refused.
*/
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { collect, type Piece } from "./collect.ts";
import { areaFiles, ID_DIR, readDictionary, readNots, type NotWords, type Words } from "./dictionary.ts";

export type Answers = Record<string, string | null | Record<string, string>>;

/** What is wrong with a translation, or nothing. */
export function faults(p: Pick<Piece, "key" | "gaps">, to: string): string[] {
  const out: string[] = [];
  const has = new Set([...to.matchAll(/\{(\d+)[^{}]*\}/g)].map((m) => Number(m[1])));
  if (!to.trim()) out.push("it is empty");
  if (/\{\d+:/.test(to)) out.push("a gap is written {1}, without the words it chooses between");
  p.gaps.forEach((g, i) => {
    const ending = g.plural?.every((w) => /^(?:|s|es|y|ies)$/.test(w));
    if (ending && has.has(i)) out.push(`{${i}} is an English ending (${g.plural!.map((w) => `"${w}"`).join(" or ")}): leave it out`);
    if (!g.plural && !has.has(i)) out.push(`{${i}} is missing: it holds ${g.code}`);
  });
  for (const i of has) if (i >= p.gaps.length) out.push(`{${i}} isn't in the English`);
  const edges = (s: string) => [/^[…,.;:)·&+]/.exec(s)?.[0] ?? "", /[…:(,·]$/.exec(s)?.[0] ?? ""];
  const [a, b] = [edges(p.key), edges(to.trim())];
  if (a[0] !== b[0] || a[1] !== b[1]) out.push(`it begins or ends in another mark than the English ("${p.key.slice(0, 1)}…${p.key.slice(-1)}")`);
  if (to !== to.trim()) out.push("white space at its ends (the app keeps the English's own)");
  return out;
}

const sorted = (w: Words): Words => Object.fromEntries(Object.entries(w).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => [k, typeof v === "string" ? v : sorted(v)]));

/** Puts answers into the dictionary in `dir`. */
export function merge(answers: Answers, pieces: readonly Piece[], dir = ID_DIR): { took: number; refused: string[]; gone: string[]; left: string[] } {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  mkdirSync(dir, { recursive: true });
  const files = new Map<string, Words>(areaFiles(dir).map((f) => [f, JSON.parse(readFileSync(join(dir, f), "utf8")) as Words]));
  const homeOf = new Map([...files].flatMap(([f, w]) => Object.entries(w).filter(([, v]) => typeof v === "string").map(([k]) => [k, f] as const)));
  const nots: NotWords = readNots(dir);
  const refused: string[] = [];
  const gone: string[] = [];
  const left: string[] = [];
  let took = 0;
  const fileOf = (f: string) => files.get(f) ?? (files.set(f, {}), files.get(f)!);
  const unsay = (name: string) => {
    for (const [why, list] of Object.entries(nots.reasons)) {
      nots.reasons[why] = list.filter((k) => k !== name);
      if (!nots.reasons[why].length) delete nots.reasons[why];
    }
  };
  for (const [id, a] of Object.entries(answers)) {
    const p = byId.get(id);
    if (!p) {
      gone.push(id);
      continue;
    }
    const area = homeOf.get(p.key) ?? `${p.area}.json`;
    if (a === null) {
      const name = p.file ? `${p.file}\n${p.key}` : p.key;
      const why = p.ask ? `asked: ${p.ask}` : "not words to translate, its translator said";
      unsay(name);
      (nots.reasons[why] ??= []).push(name);
      if (!p.file) delete fileOf(area)[p.key];
      took++;
      continue;
    }
    for (const [at, to] of typeof a === "string" ? [[p.file ?? "*", a] as const] : Object.entries(a)) {
      const wrong = faults(p, to);
      if (wrong.length) {
        refused.push(`${id} ${JSON.stringify(p.key)} → ${JSON.stringify(to)}: ${wrong.join("; ")}.`);
        continue;
      }
      if (p.gaps.some((g, i) => g.plural && !to.includes(`{${i}}`))) left.push(`${JSON.stringify(p.key)} → ${JSON.stringify(to)}`);
      if (at === "*") {
        fileOf(area)[p.key] = to;
        homeOf.set(p.key, area);
        unsay(p.key);
      } else {
        const own = (fileOf(`${p.area}.json`)[`@${at}`] ??= {}) as Words;
        own[p.key] = to;
        unsay(`${at}\n${p.key}`);
      }
      took++;
    }
  }
  for (const [f, w] of files) writeFileSync(join(dir, f), `${JSON.stringify(sorted(w), null, 1)}\n`);
  for (const list of Object.values(nots.reasons)) list.sort();
  writeFileSync(join(dir, "not-words.json"), `${JSON.stringify(nots, null, 1)}\n`);
  // Read back as the build does, so what it would refuse is said now.
  readDictionary(dir);
  return { took, refused, gone, left };
}

/** Takes out the words whose English is nowhere in the source any more, and says which they were. */
export function tidy(pieces: readonly Pick<Piece, "key">[], dir = ID_DIR): string[] {
  const has = new Set(pieces.map((p) => p.key));
  const out: string[] = [];
  for (const f of areaFiles(dir)) {
    const all = JSON.parse(readFileSync(join(dir, f), "utf8")) as Words;
    const left = (w: Words, of: string): Words =>
      Object.fromEntries(Object.entries(w).flatMap(([k, v]): [string, string | Words][] => {
        if (typeof v !== "string") return ((inner) => (Object.keys(inner).length ? [[k, inner]] : []))(left(v, `${k} `));
        return has.has(k) ? [[k, v]] : (out.push(`${of}${JSON.stringify(k)}`), []);
      }));
    const now = left(all, "");
    if (JSON.stringify(now) !== JSON.stringify(all)) writeFileSync(join(dir, f), `${JSON.stringify(sorted(now), null, 1)}\n`);
  }
  readDictionary(dir);
  return out;
}

if (import.meta.main) {
  const given = process.argv.slice(2);
  if (given[0] === "--tidy") {
    const out = tidy(collect().pieces);
    for (const x of out) console.log(`took out ${x.length > 160 ? `${x.slice(0, 160)}…` : x}`);
    console.log(out.length ? `${out.length} taken out: their English is nowhere in the source.` : "Nothing to take out.");
    process.exit(0);
  }
  if (!given.length) {
    console.error("usage: node ui/lang/merge.ts <answers.json> [more.json …], or --tidy");
    process.exit(2);
  }
  const answers = Object.assign({}, ...given.map((f) => JSON.parse(readFileSync(f, "utf8")) as Answers)) as Answers;
  const r = merge(answers, collect().pieces);
  for (const x of r.refused) console.log(`refused  ${x}`);
  if (r.gone.length) console.log(`The source no longer has ${r.gone.length} of them: ${r.gone.slice(0, 12).join(", ")}${r.gone.length > 12 ? "…" : ""}.`);
  if (r.left.length) console.log(`${r.left.length} left out a gap that only made an English plural, as they may: ${r.left.slice(0, 3).join(", ")}${r.left.length > 3 ? "…" : ""}.`);
  console.log(`${r.took} answers taken, ${r.refused.length} refused.`);
  if (r.refused.length) process.exit(1);
}
