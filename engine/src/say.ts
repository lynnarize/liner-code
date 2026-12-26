/*
  Liner's own words where no window of the app shows them: what the owner reads on their phone (telegram/phone.ts). They are written in
  English, as all the engine says is, and go out in the language of Settings › General. What the engine saves and what it sends the
  window stays English: the window says it in its own language as it shows it (ui/src/app/lang.ts, tr). One thing is saved in the
  language: the job of a bot suggested from a ready-made role, as New bot saves it (bot-main.ts).

  The words are ui/lang/id/*.json, the same dictionary as the app's, read the first time one is needed and never in English. A server's
  engine has no ui folder and the app's is bundled, so both carry a copy beside this file (servers.ts stageServer, build.ts).
*/
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { languageOf, type Language } from "../../contracts/src/index.ts";
import { fill, GAPS, gapsIn, PLURALS, sayer, split, type KeptGaps } from "../../contracts/src/saying.ts";
import { enginePath } from "./paths.ts";

/** Where the copy is, in the app and on a server. */
export const WORDS_COPY = "lang-id";

/** The dictionary in a folder as sayer reads it: a key's gaps bare, the words of its plurals and what can stand in its gaps (gaps.json) kept apart, and only the engine's own sentences (said.json), without what is meant for one file of the app alone: the app's fit what anybody writes. */
export function wordsIn(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const plurals = new Set<string>();
  const list = join(dir, "said.json");
  const own = existsSync(list) ? new Set(JSON.parse(readFileSync(list, "utf8")) as string[]) : undefined;
  /** All of them for the gaps: a word that stands only in one isn't among the sentences. */
  const every = new Map<string, string>();
  const byFile = new Map<string, Record<string, string>>();
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json") && !/^(?:not-words|said|gaps)\.json$/.test(x)).sort())
    for (const [k, v] of Object.entries(JSON.parse(readFileSync(join(dir, f), "utf8")) as Record<string, string | Record<string, string>>)) {
      if (typeof v !== "string") {
        byFile.set(k.slice(1), { ...byFile.get(k.slice(1)), ...v });
        continue;
      }
      const ours = !own || own.has(k);
      const key = k.replace(/\{(\d+):([^{}|]*)\|([^{}|]*)\}/g, (_all, n: string, one: string, many: string) => ([one, many].forEach((w) => w && ours && plurals.add(w)), `{${n}}`));
      every.set(k, v);
      if (!every.has(key)) every.set(key, v);
      if (ours) out[key] ??= v;
    }
  if (plurals.size) out[PLURALS] = [...plurals].join("|");
  const gaps = join(dir, "gaps.json");
  if (existsSync(gaps)) out[GAPS] = gapsIn(JSON.parse(readFileSync(gaps, "utf8")) as KeptGaps, (w, file) => (file ? byFile.get(file)?.[w] : every.get(w)));
  return out;
}

const wordsDir = () => [enginePath(WORDS_COPY), enginePath("..", "..", "ui", "lang", "id")].find((d) => existsSync(d));
/** Every entry of the dictionary by its words with bare gaps, and those of one file by its path before them ("@path\nwords"). */
let entries: Map<string, string> | undefined;
function entriesIn(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const put = (words: Record<string, unknown>, of: string) => {
    for (const [k, v] of Object.entries(words)) if (typeof v === "string") out.set(of + k.replace(/\{(\d+):[^{}]*\}/g, "{$1}"), v);
  };
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json") && !/^(?:not-words|said|gaps)\.json$/.test(x))) {
    const all = JSON.parse(readFileSync(join(dir, f), "utf8")) as Record<string, unknown>;
    put(all, "");
    for (const [k, v] of Object.entries(all)) if (k.startsWith("@") && v && typeof v === "object") put(v as Record<string, unknown>, `${k}\n`);
  }
  return out;
}
/**
  A tag for sentences that are put together where they are said: t`Sent to ${name}` is looked up with its gap open, and the name goes in
  as it is. So nothing a stranger calls themselves can pass for more of the sentence, or be taken for a word of Liner's, as it could in a
  text that is already whole (say). `file`: whose own words come before everybody's, by its path in the repo as the dictionary has it.
*/
export const sayIn = (language: Language | undefined, file: string) => (words: TemplateStringsArray, ...gaps: unknown[]): string => {
  const text = words.reduce((s, w, i) => `${s}{${i - 1}}${w}`);
  if (languageOf(language) !== "id") return fill(split(text), gaps);
  const dir = entries ? undefined : wordsDir();
  entries ??= dir ? entriesIn(dir) : new Map();
  return fill(split(entries.get(`@${file}\n${text}`) ?? entries.get(text) ?? text), gaps);
};

let saying: ((text: string) => string) | undefined;
/** A text of Liner's in the language chosen. A name, a number or what somebody wrote in it stays as it is, and so does all of it where there is no translation. */
export function say(text: string, language: Language | undefined): string {
  if (languageOf(language) !== "id") return text;
  if (!saying) {
    const dir = wordsDir();
    saying = dir ? sayer(wordsIn(dir)) : (t) => t;
  }
  return saying(text);
}
