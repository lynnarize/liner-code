/*
  The app's words in the language it is on (Settings › General, Language). The source is written in English, and the build wraps each
  piece that has a translation in one of the calls here (ui/lang/transform.ts); nobody writes them by hand. On in English they give
  back what they were given, and there is no table to load. On in Indonesian the table was put here by a script before any of the app
  ran (ui/index.html), so a constant made as a file loads is in the right language too.

  By hand, `tr` is for words that come from the engine, which are English there and in what is saved: the window says them in its
  language where it shows them, and `tw` where an agent or a person may have written them as well. And LOCALE is for dates, times and numbers.
*/
// Nothing here may bring in a file with words of its own (contracts/src/index.ts has some): those need this one to have run.
import type { Language } from "../../../contracts/src/index.ts";
import { fill, sayer, split } from "../../../contracts/src/saying.ts";

declare global {
  interface Window {
    __LC_WORDS__?: Record<string, string>;
    /** Of those, the engine's own sentences. */
    __LC_SAID__?: Record<string, string>;
  }
}

const table = (globalThis as { __LC_WORDS__?: Record<string, string> }).__LC_WORDS__;
const words = table && new Map(Object.entries(table));

/** The language on screen now. It changes only with a reload (language.ts). */
export const LANG: Language = words ? "id" : "en";
/** For toLocaleString and Intl where English writes in the computer's own way: undefined in English, so that stays. */
export const LOCALE: string | undefined = words ? "id-ID" : undefined;
/** The same where English is written one way for everyone ("en-GB", "en-US"). */
export const locale = (english: string) => LOCALE ?? english;
/** A number written with a decimal point ("1.2"), with a comma for it where the language has one. */
export const point = (n: number | string) => (words ? String(n).replace(".", ",") : String(n));

/** A number cut short, with what it is counted in: "152k", "1.2M". Indonesian has words of its own for a thousand and a million, set apart by a space: its M would be read as a thousand million. */
export const short = (n: number | string, unit: "k" | "M") => (words ? `${point(n)} ${unit === "k" ? "rb" : "jt"}` : `${n}${unit}`);

const find = (key: string, n?: number) => words!.get(n ? `${key}\u0001${n}` : key);
/** A piece's words. `n` is which of several translations of the same English is meant. */
export function t(text: string, n?: number): string {
  if (!words) return text;
  const key = text.trim();
  const to = find(key, n);
  if (to === undefined) return text;
  return key === text ? to : text.slice(0, text.indexOf(key)) + to + text.slice(text.indexOf(key) + key.length);
}

/** A template's translation, worked out once for each place it stands: the words round its gaps, white space at the ends as it was. */
const made = new WeakMap<TemplateStringsArray, readonly (string | number)[] | null>();
export function partsOf(strings: TemplateStringsArray, n?: number): readonly (string | number)[] | null {
  if (!words) return null;
  let parts = made.get(strings);
  if (parts === undefined) {
    const text = strings.map((s, i) => (i < strings.length - 1 ? `${s}{${i}}` : s)).join("");
    const key = text.trim();
    const to = find(key, n);
    parts = to === undefined ? null : split(text.slice(0, text.indexOf(key)) + to + text.slice(text.indexOf(key) + key.length));
    made.set(strings, parts);
  }
  return parts;
}
const plain = (strings: TemplateStringsArray, gaps: readonly unknown[]) => {
  let out = strings[0];
  for (let i = 0; i < gaps.length; i++) out += `${gaps[i] as string}${strings[i + 1]}`;
  return out;
};
/** A template's words. */
export function tt(strings: TemplateStringsArray, ...gaps: unknown[]): string {
  const parts = partsOf(strings);
  return parts ? fill(parts, gaps) : plain(strings, gaps);
}
/** The same, for one of several translations. */
export const tn =
  (n: number) =>
  (strings: TemplateStringsArray, ...gaps: unknown[]): string => {
    const parts = partsOf(strings, n);
    return parts ? fill(parts, gaps) : plain(strings, gaps);
  };

/** What the engine says is looked for among its own sentences alone: the app's have "The {0}" and "Run {0}", which anybody writes. */
const engines = words && ((globalThis as { __LC_SAID__?: Record<string, string> }).__LC_SAID__ ?? {});
const said = engines && sayer(engines);
/** Words of Liner's own from the engine (an error, a note, how a bot stands) in the language on screen. Anything it doesn't know comes back as it was: a name, a path, what a person or an agent wrote. `field`: where they were read, for the few too short to be known anywhere else. */
export function tr(text: string, field?: string): string;
export function tr(text: string | undefined, field?: string): string | undefined;
export function tr(text: string | undefined, field?: string): string | undefined {
  return said && text ? said(text, field) : text;
}

const saidEither = engines && sayer(engines, true);
/** The same for what an agent, a person or another program may have written too (a question and its answers, a finding, a review): only what is surely a sentence of Liner's own changes. */
export function tw(text: string, field?: string): string;
export function tw(text: string | undefined, field?: string): string | undefined;
export function tw(text: string | undefined, field?: string): string | undefined {
  return saidEither && text ? saidEither(text, field) : text;
}

/** What the page was loaded in, as it was asked for: the setting is compared with this, so a table that didn't load never loads the page again and again. */
export const ASKED: Language = (globalThis as { __LC_LANG__?: string }).__LC_LANG__ === "id" ? "id" : "en";
