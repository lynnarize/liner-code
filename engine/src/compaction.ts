/*
  A compaction beside the chat (Runtime.compact, contracts Thread.compacting): the same /compact a turn hands its tool, with no turn
  to write into. What the tool says while it sums up is nothing for the chat, so this listens for what matters alone: how the
  compaction went, what it used, and the id of the session it left. It asks nobody anything: a step it reached for is refused.
*/
import type { CompactNote, LimitWindow, Usage } from "../../contracts/src/index.ts";
import type { TurnSink } from "./providers/types.ts";

/** What the runtime does with what is heard. */
export type CompactHost = {
  usage(u: Partial<Usage>, total?: boolean): void;
  session(id: string): void;
  window(w: LimitWindow): void;
  limited(until?: number): void;
  /** Its request failed, and the tool asks again by itself. */
  retries?(): void;
};

/** How long one may take before it is given up: a very long conversation is read whole, which takes minutes and not a quarter of an hour. */
export const COMPACT_MS = 15 * 60_000;

/** The reason a tool gave, as it goes after "Couldn't compact": its first line, not a page of it. */
export const reason = (said: string | undefined) => said?.trim().split("\n")[0].slice(0, 300) || undefined;

/**
  The sink a compaction's tool writes into, and how it ended. `says`: a tool that always says when it has compacted (Claude Code, Codex,
  OpenCode), so one that ended without a word of it didn't, and what it wrote is why ("Not enough messages to compact.").
  Another one is taken at its end: an ACP agent answers its own /compact in words, or with none.
*/
export function compactEar(host: CompactHost, says: boolean, by: CompactNote["by"] = "person"): { sink: TurnSink; /** Whether anything of an answer has come: its request got there. */ answered(): boolean; end(): CompactNote } {
  let answered = false;
  let note: CompactNote | undefined;
  let failed: string | undefined;
  let words = "";
  const sink: TurnSink = {
    text: (d) => void ((answered = true), words.length < 2000 && (words += d)),
    withdraw: () => void (words = ""),
    reasoning: () => void (answered = true),
    tool: () => {},
    plan: () => {},
    approve: async () => ({ allow: false, level: true, reason: "This only sums up the conversation: nothing else is done now." }),
    ask: async () => null,
    propose: async () => ({ approve: false }),
    usage: (u, total) => host.usage(u, total),
    session: (id) => host.session(id),
    notice: (_text, _key, o) => void (o?.compact && (note = o.compact)),
    error: (message) => void (failed ??= message),
    limited: (message, until) => {
      failed ??= message;
      host.limited(until);
    },
    window: (w) => host.window(w),
    retries: () => host.retries?.(),
  };
  return {
    sink,
    answered: () => answered,
    end: () => {
      if (note && note.state !== "working") return { ...note, by };
      if (failed === undefined && !says) return { state: "done", by };
      const why = reason(failed ?? words);
      return { state: "failed", by, ...(why ? { why } : {}) };
    },
  };
}

const size = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`);
/** The words kept with the line (CompactNote), for whoever reads the chat elsewhere: an export, the phone, a search. */
export function compactWords(n: CompactNote): string {
  if (n.state === "working") return "Compacting the conversation…";
  if (n.state === "failed") return `Couldn't compact the conversation${n.why ? `: ${n.why}` : "."}`;
  return `Compacted the conversation${n.before && n.after ? `, from ${size(n.before)} to ${size(n.after)} tokens` : n.before ? ` (${size(n.before)} tokens before)` : ""}.`;
}
