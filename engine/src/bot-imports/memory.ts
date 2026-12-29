/*
  What ChatGPT or Claude remembers of the person, as lines a bot may keep. Neither app keeps whole bots, or its memory on this computer:
  ChatGPT writes it out when asked, and the person pastes that; Claude does too, or exports it as a .zip of Markdown. The lines are shown
  before any is kept, and the person picks the bot they go to (bot-kit.ts addMemory).
*/
import type { ImportMemory } from "../../../contracts/src/index.ts";
import { IMPORT_TEXT_MAX } from "../../../contracts/src/index.ts";
import { frontmatter, memoryLines } from "../bot-import.ts";
import { isZip, readZip } from "../bot-zip.ts";

/** Facts, a line each, from an answer or a Markdown file: no headings, fences or list marks, and no "Here is what I remember:". */
function factsIn(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, "").replace(/\*\*|__/g, "").replace(/^\[(?:\d{4}-\d{2}-\d{2}|unknown)\]\s*[-–:]?\s*/i, "").trim())
    .filter((l) => l && !/^(?:#|```|---+$|<!--)/.test(l) && !/:$/.test(l));
}

export function readMemory(p: { text?: string; name?: string; data?: Buffer }): ImportMemory {
  let texts = [p.text ?? ""];
  if (p.data) {
    const files = isZip(p.data) ? readZip(p.data, (path) => /\.(?:md|txt)$/i.test(path)) : new Map([[p.name ?? "memory.md", p.data]]);
    texts = [...files.values()].map((b) => frontmatter(b.toString("utf8")).body);
  }
  if (texts.reduce((k, t) => k + t.length, 0) > IMPORT_TEXT_MAX) throw new Error(`That is too long: ${IMPORT_TEXT_MAX.toLocaleString("en-US")} characters at most.`);
  const { lines, keys, long, over } = memoryLines(texts.flatMap(factsIn));
  if (!lines.length) throw new Error("There are no memories in that. Paste the whole answer, one fact on each line.");
  const n = (k: number) => `${k} ${k === 1 ? "line" : "lines"}`;
  return { lines, left: [...(keys ? [`${n(keys)} that ${keys === 1 ? "held" : "hold"} a key or a password ${keys === 1 ? "was" : "were"} left out.`] : []), ...(long ? [`${n(long)} ${long === 1 ? "was" : "were"} too long to keep as one memory.`] : []), ...(over ? [`${n(over)} stayed behind: a bot keeps ${lines.length} at most.`] : [])] };
}
