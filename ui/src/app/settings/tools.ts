/*
  The agent tools Liner Code drives, in one order and by the names they go by (each tool's own label in the engine), for
  every place that lists them: Setup's rows, the foot of Agent tools, About's, and the Add-ons and MCP notes. Four lists
  had drifted apart in order and in name; this is the one they read. No React here, so plain Node can test it
  (engine/test/polish-settings.test.ts).
*/

export type AgentToolId = "claude" | "codex" | "opencode" | "hermes" | "cursor" | "grok" | "antigravity";

/**
  Each tool, in Setup's order. `beta`: Liner Code drives it, but less tried. `updated`: one Liner Code keeps up to date
  (engine/src/updates.ts has a row for it; Cursor's only update command installs, and Antigravity has none).
*/
export const AGENT_TOOLS: readonly { id: AgentToolId; name: string; beta?: boolean; updated?: boolean }[] = [
  { id: "claude", name: "Claude Code", updated: true },
  { id: "codex", name: "Codex CLI", updated: true },
  { id: "opencode", name: "OpenCode", updated: true },
  { id: "hermes", name: "Hermes", updated: true },
  { id: "cursor", name: "Cursor", beta: true },
  { id: "grok", name: "Grok Build", beta: true, updated: true },
  { id: "antigravity", name: "Antigravity CLI", beta: true },
];

/** "Claude Code, Codex CLI and Hermes". */
export const andList = (xs: readonly string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
/** "Claude Code, Codex CLI or Hermes". */
export const orList = (xs: readonly string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);

/** Every agent tool by name, in a sentence. Each of them takes MCP servers (Liner's own and your connections), so a note about connections names them all. */
export const ALL_TOOLS = andList(AGENT_TOOLS.map((t) => t.name));
/** The tools Liner Code keeps up to date, by name. */
export const UPDATED_TOOLS = AGENT_TOOLS.filter((t) => t.updated).map((t) => t.name);

/** A tool's name as the list gives it, else the one it came with (an agent you added). */
export const toolName = (id: string, fallback = id) => AGENT_TOOLS.find((t) => t.id === id)?.name ?? fallback;

/** In the list's order: the tools it knows first, as it orders them, then any others as they came. */
export function inToolOrder<T extends { id: string }>(xs: readonly T[]): T[] {
  const at = (x: T) => {
    const i = AGENT_TOOLS.findIndex((t) => t.id === x.id);
    return i < 0 ? AGENT_TOOLS.length : i;
  };
  return xs.map((x, i) => ({ x, i })).sort((a, b) => at(a.x) - at(b.x) || a.i - b.i).map((e) => e.x);
}
