/*
  Which add-ons a bot really used (bot-move.ts plan). Each one the person connected is on for every bot until they switch it off for it, so
  that it is on says nothing of whether the bot would miss it on another computer. What does is a call of one of its tools in the bot's chat
  or in work it started, not long ago.

  Read from the chats' own logs, only as a move is planned: the newest first, each from its end, until every add-on was found or the time is
  over. What a log said is remembered for as long as the log is as it was, so asking again reads only what was written since.
*/
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Item } from "../../contracts/src/index.ts";

/** How long ago a use still counts. */
export const USED_MS = 30 * 24 * 3_600_000;

/**
  Whether a call is of an add-on's tool, by the names the agent tools give one: mcp__<id>__x (Claude Code), <id>.x (Codex), <id>_x (OpenCode),
  mcp__editor_<id>_<tag>__x (Hermes) and mcp_<id>_x (Antigravity). Those driven over ACP put that name in the call's title, or, where the
  model calls a tool that calls it, in what that is given. An agent it sent off says "<id> · x" in its steps.
*/
export function callsAddon(x: Item, id: string): boolean {
  if (x.kind !== "tool" || x.refused) return false;
  const n = id.replaceAll("-", "[-_]");
  const name = new RegExp(`^(?:Run )?(?:mcp__?(?:editor_)?)?${n}(?:__|[._])\\w`);
  if (name.test(x.tool) || x.agent?.steps?.some((s) => s.title.startsWith(`${id} · `))) return true;
  if (x.toolKind !== "other" || x.path) return false;
  return name.test(x.title) || x.title.startsWith(`mcp(${id}/`) || (/^(?:Run )?(?:call_mcp_tool|tool_call)\b/.test(x.title) && new RegExp(`"(?:server|serverName|server_name|ServerName|name)"\\s*:\\s*"(?:mcp__?(?:editor_)?)?${n}(?:_[0-9a-f]{6,8})?(?:"|__)`).test(x.input ?? ""));
}

/** When a log last says that a tool of the add-on was called, looked for from its end; 0 when it never does. `name`: its id as it stands in the log. */
function lastUse(log: Buffer, id: string, name: string): number {
  const seen = new Set<string>();
  for (let at = log.lastIndexOf(name); at >= 0; ) {
    const start = at ? log.lastIndexOf(10, at - 1) + 1 : 0;
    const end = log.indexOf(10, at);
    const line = log.subarray(start, end < 0 ? log.length : end);
    if (line.includes('"kind":"tool"')) {
      try {
        const x = JSON.parse(line.toString()) as Item;
        // The last line of an item is how it ended: one before it may not know yet that it was refused.
        if (!seen.has(x.id) && callsAddon(x, id)) return x.at || 1;
        seen.add(x.id);
      } catch {
        // a line a crash cut short
      }
    }
    if (!start) break;
    at = log.lastIndexOf(name, start - 1);
  }
  return 0;
}

export class AddonUse {
  /** What each log said, by its size and time: when it last used each add-on it was asked about. */
  private had = new Map<string, { of: string; last: Map<string, number> }>();
  private home: string;
  constructor(home: string) {
    this.home = home;
  }
  /** Those of these add-ons, by id, that a call in one of these chats was of since `since`. */
  async used(chats: { id: string; updatedAt: number }[], addons: readonly string[], since: number): Promise<Set<string>> {
    const found = new Set<string>();
    for (const c of chats.filter((x) => x.updatedAt >= since).sort((a, b) => b.updatedAt - a.updatedAt)) {
      const left = addons.filter((id) => !found.has(id));
      if (!left.length) break;
      const file = join(this.home, "threads", `${c.id}.jsonl`);
      try {
        const s = await stat(file);
        const of = `${s.size} ${s.mtimeMs}`;
        let known = this.had.get(c.id);
        if (known?.of !== of) this.had.set(c.id, (known = { of, last: new Map() }));
        const ask = left.filter((id) => !known.last.has(id));
        // Read in turn, so a hundred long chats never hold the engine for longer than one.
        const log = ask.length ? await readFile(file) : undefined;
        // Some agent tools write a - of its name as _.
        for (const id of ask) known.last.set(id, Math.max(...[...new Set([id, id.replaceAll("-", "_")])].map((name) => lastUse(log!, id, name))));
        for (const id of left) if ((known.last.get(id) ?? 0) >= since) found.add(id);
      } catch {
        // no log: nothing was ever called there
      }
    }
    return found;
  }
  /** Chats that are gone are forgotten. */
  only(ids: ReadonlySet<string>) {
    for (const id of this.had.keys()) if (!ids.has(id)) this.had.delete(id);
  }
}
