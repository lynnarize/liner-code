/*
  A line of JSX with expressions and elements in it, as one piece of words (ui/lang/transform.ts wraps it): `No {what} matches
  “{q}”.` In English its children come out as they were written, in their order. A translation can put them in another.
*/
import { createElement, Fragment, type ReactNode } from "react";
import { partsOf } from "./lang.ts";

const line = (n: number | undefined, strings: TemplateStringsArray, gaps: readonly ReactNode[]) => {
  const parts = partsOf(strings, n);
  // Each child keeps its place, an empty one too, so what is in it isn't made again.
  const kids: ReactNode[] = parts ? parts.map((p) => (typeof p === "number" ? gaps[p] : p)) : strings.flatMap((s, i) => (i < gaps.length ? [s, gaps[i]] : [s]));
  return createElement(Fragment, null, ...kids);
};
export const tj = (strings: TemplateStringsArray, ...gaps: ReactNode[]) => line(undefined, strings, gaps);
export const tjn =
  (n: number) =>
  (strings: TemplateStringsArray, ...gaps: ReactNode[]) =>
    line(n, strings, gaps);
