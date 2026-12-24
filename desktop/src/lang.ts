/*
  The shell's own words in the language the app is on: its menus, its dialogs, the menu bar item and the notices it makes itself. As in
  the app (ui/src/app/lang.ts) the source is English and the build wraps each piece that has a translation (build.ts), but the shell
  isn't loaded again when the language changes, so these look it up each time they are asked. The page says which language it is; the
  shell keeps it for its next launch, whose menus are there before any page is.
*/
import { fill, split } from "../../contracts/src/saying.ts";
import table from "./lang-table.ts";

const words = new Map(Object.entries(table));
let on = false;
/** The language from now on: "id", or English for anything else. */
export const speak = (language: unknown) => void (on = language === "id");
export const inEnglish = () => !on;

const find = (text: string, n?: number): string | undefined => {
  if (!on) return undefined;
  const key = text.trim();
  const to = words.get(n ? `${key}\u0001${n}` : key);
  return to === undefined ? undefined : text.slice(0, text.indexOf(key)) + to + text.slice(text.indexOf(key) + key.length);
};
export const t = (text: string, n?: number): string => find(text, n) ?? text;
const line = (n: number | undefined, strings: TemplateStringsArray, gaps: readonly unknown[]) => {
  const text = strings.map((s, i) => (i < gaps.length ? `${s}{${i}}` : s)).join("");
  return fill(split(find(text, n) ?? text), gaps);
};
export const tt = (strings: TemplateStringsArray, ...gaps: unknown[]): string => line(undefined, strings, gaps);
export const tn = (n: number) => (strings: TemplateStringsArray, ...gaps: unknown[]): string => line(n, strings, gaps);
