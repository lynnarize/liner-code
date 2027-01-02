/*
  The whole conversation of an agent a model sent off (thread.agentChat), put together as the Agents pane shows it: what it was asked,
  what it wrote, and each call with what came back from it, which the tool says apart and later. What draws it is AgentChat.tsx.
*/
import type { AgentChatPart } from "../../../contracts/src/index.ts";

export type ChatRow =
  | { kind: "asked" | "said" | "note"; text: string }
  | (Extract<AgentChatPart, { kind: "call" }> & { /** What came back; undefined while nothing has. */ output?: string; failed?: true; /** Only the end of it is here. */ short?: true });

/** The rows with what was said since: a result goes to the newest call of its id, and the calls before stay the objects they were. */
export function joinChat(rows: readonly ChatRow[], parts: readonly AgentChatPart[]): ChatRow[] {
  const out = [...rows];
  for (const p of parts) {
    if (p.kind !== "result") {
      out.push(p);
      continue;
    }
    const i = out.findLastIndex((r) => r.kind === "call" && r.id === p.id);
    const call = out[i];
    if (call?.kind === "call") out[i] = { ...call, output: p.text, ...(p.failed ? { failed: true as const } : {}), ...(p.cut ? { short: true as const } : {}) };
  }
  return out;
}

/** What a call's fold holds: the command where its row can't say it whole, the change it made, and what came back. None, and it doesn't open. */
export function foldOf(r: Extract<ChatRow, { kind: "call" }>): { command?: string; change?: string; output?: string } | undefined {
  const command = r.command && (r.command.includes("\n") || r.command.length > 60) ? r.command : undefined;
  // That a file was changed is said by the change itself; why it wasn't is not.
  const output = r.output?.trim() && (!r.change || r.failed) ? r.output.trimEnd() : undefined;
  return command || r.change || output ? { command, change: r.change, output } : undefined;
}
