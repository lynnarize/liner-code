/*
  The message box's context pop-up in numbers (ContextPop.tsx): what fills the context, put into the parts a person thinks in, the same
  ones in the same order on every tool. Every figure is a source's or a sum of them: the tool's own (Claude Code), or worked out by Liner
  Code for a tool that gives only the total (engine/src/context-parts.ts), which the pop-up marks with a ~.
*/
import type { CompactPick, ContextSource, ContextUse, Usage } from "../../../contracts/src/index.ts";

export type ContextRow = { key: string; name: string; tokens: number; /** What it sums up, source by source, for its tip. */ of: ContextSource[] };

/** The rows, by what a source is. A tool says its prompt and its tools apart or together, and what was said by whom or not: it has the one or the other. */
const PARTS: { key: ContextSource["group"]; name: string }[] = [
  { key: "prompt", name: "System prompt" },
  { key: "system", name: "System and tools" },
  { key: "setup", name: "Tools and MCP" },
  { key: "project", name: "Instructions" },
  { key: "you", name: "Your messages" },
  { key: "answers", name: "Answers" },
  { key: "talk", name: "Conversation" },
  { key: "files", name: "Files read" },
  { key: "runs", name: "Commands" },
  { key: "web", name: "Web pages" },
  { key: "tools", name: "Other tools" },
  { key: "summary", name: "Summary" },
];

/** The used parts, always in one order so a row never jumps as the numbers change, none that is empty. */
export function contextRows(c: ContextUse): { rows: ContextRow[]; pct: number } {
  const pct = c.max > 0 ? Math.min(100, Math.round((c.used / c.max) * 100)) : 0;
  const rows = PARTS.map((p) => {
    const of = (c.sources ?? []).filter((s) => s.group === p.key);
    return { key: p.key, name: p.name, tokens: of.reduce((n, s) => n + s.tokens, 0), of };
  }).filter((r) => r.tokens > 0);
  return { rows, pct };
}

/** Where the tool compacts by itself, in tokens; nothing where it doesn't, or didn't say. */
export const compactsAtOf = (c: ContextUse): number | undefined => (c.autoCompact !== false && c.compactAt && c.max > 0 && c.compactAt < c.max ? c.compactAt : undefined);

/** The gap between two pieces of the bar and the least a piece is drawn, in px (session-page.css .lc-ctxpop-bar). */
const GAP = 1;
const SLIVER = 2;
/**
  Where the mark of the place it compacts at stands on the bar, as a CSS length from its left. Past the last piece at the least, or it would
  stand over what it is to be read against: a session can be past its place, and thin pieces are drawn wider than they are.
*/
export function markAt(at: number, max: number, rows: Pick<ContextRow, "tokens">[]): string {
  const share = (n: number) => `${((n / max) * 100).toFixed(2)}%`;
  const end = [...rows.map((r) => `max(${SLIVER}px, ${share(r.tokens)})`), `${rows.length * GAP}px`].join(" + ");
  return `min(100% - 2px, max(${share(at)}, ${end}))`;
}

/** Why Compact now can't be pressed; nothing while it can. */
export const compactNote = (o: { running: boolean; compacting?: boolean; used: number }) => (o.compacting ? "Compacting now." : o.running ? "Once this turn ends." : o.used > 0 ? undefined : "Nothing to sum up yet.");

/** How far along a session's context is to where its tool compacts by itself, in percent: what the warning beside the pill goes by. Of the whole context where the tool doesn't say where. */
export function towardsCompact(u: Pick<Usage, "contextTokens" | "contextWindow" | "compactAt">): number | undefined {
  if (!u.contextTokens || !u.contextWindow) return undefined;
  const at = u.compactAt && u.compactAt < u.contextWindow ? u.compactAt : u.contextWindow;
  return Math.min(100, Math.round((u.contextTokens / at) * 100));
}

/**
  The menu of "Auto-compact at": Auto first, then what can be picked, the largest first. `now`: the tool would compact at once with
  what the context holds. A size like that can't be picked, but the one picked is, and so is Auto, which is how to let go of a pick.
  One picked while the model held more (`unfit`) stands among the sizes by its own, ticked, so it is seen and can be let go of: its tool
  is on Auto meanwhile, so going back to that compacts nothing.
*/
export function compactMenu(p: CompactPick, used: number): { at?: number; size?: number; on: boolean; now: boolean; off: boolean; unfit?: true }[] {
  const now = (from: number | undefined) => used > 0 && from !== undefined && used >= from;
  return [
    { ...(p.auto ? { size: p.auto.at } : {}), on: p.at === undefined, now: p.at !== undefined && !p.unfit && now(p.auto?.from), off: false },
    ...(p.at !== undefined && !p.choices.some((c) => c.at === p.at) ? [{ at: p.at, size: p.at, on: true, now: false, off: false, ...(p.unfit ? { unfit: true as const } : {}) }] : []),
    ...p.choices.map((c) => ({ at: c.at, size: c.at, on: p.at === c.at, now: p.at !== c.at && now(c.from), off: p.at !== c.at && now(c.from) })),
  ];
}
