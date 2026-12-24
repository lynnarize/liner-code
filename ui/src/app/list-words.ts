/*
  Names and things in one line of words: "Claude Code, Codex and Hermes". Every place that lists some says them here. Apart from React
  and with no alias imports, so plain Node can test what uses it.
*/
import { LANG } from "./lang.ts";

/** All but the last, up to the word that joins it. Indonesian has a comma there too once there are three: "A, B, dan C". */
const before = (xs: readonly string[]) => `${xs.slice(0, -1).join(", ")}${LANG === "id" && xs.length > 2 ? "," : ""}`;

/** "A", "A and B", "A, B and C". */
export const andList = (xs: readonly string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${before(xs)} and ${xs[xs.length - 1]}`);
/** "A", "A or B", "A, B or C". */
export const orList = (xs: readonly string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${before(xs)} or ${xs[xs.length - 1]}`);
