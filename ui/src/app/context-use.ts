/*
  The message box's context pop-up in numbers (ContextPop.tsx): what the tool counts, put into the four parts a person thinks in,
  and what is free. Every figure is the tool's own or a sum of them. A tool that gives only a total has one row and says so.
*/
import type { ContextSource, ContextUse } from "../../../contracts/src/index.ts";

export type ContextRow = { key: string; name: string; tokens: number; /** What it sums up, each source as the tool counts it, for its tip. */ of?: { name: string; tokens: number }[] };

const PARTS: { key: string; name: string; groups: ContextSource["group"][] }[] = [
  { key: "talk", name: "Conversation", groups: ["talk"] },
  { key: "results", name: "Tool results", groups: ["files", "runs", "web", "tools"] },
  { key: "setup", name: "Tools and MCP", groups: ["setup"] },
  { key: "project", name: "Instructions and memory", groups: ["project"] },
];

/** The used parts, always in one order so a row never jumps as the numbers change, none that is empty; and whether the tool said the parts at all. */
export function contextRows(c: ContextUse): { rows: ContextRow[]; known: boolean; free: number; pct: number } {
  const free = Math.max(0, c.max - c.used);
  const pct = c.max > 0 ? Math.min(100, Math.round((c.used / c.max) * 100)) : 0;
  if (!c.sources?.length) return { rows: c.used > 0 ? [{ key: "used", name: "Used", tokens: c.used }] : [], known: false, free, pct };
  const rows = PARTS.map((p) => {
    const of = c.sources!.filter((s) => p.groups.includes(s.group));
    return { key: p.key, name: p.name, tokens: of.reduce((n, s) => n + s.tokens, 0), of: of.map(({ name, tokens }) => ({ name, tokens })) };
  }).filter((r) => r.tokens > 0);
  return { rows, known: true, free, pct };
}

/** Where the tool sums up by itself, in words, or that it doesn't; nothing when it didn't say. */
export const compactsWords = (c: ContextUse): string | undefined => (c.autoCompact === false ? "Doesn't compact by itself" : c.compactAt && c.max > 0 && c.compactAt < c.max ? `Compacts by itself at ${Math.round((c.compactAt / c.max) * 100)}%` : undefined);

/** Why Compact now can't be pressed, or what it does. */
export const compactNote = (o: { running: boolean; used: number }) => (o.running ? "Once this turn ends." : o.used > 0 ? "Sums up older turns." : "Nothing to sum up yet.");
