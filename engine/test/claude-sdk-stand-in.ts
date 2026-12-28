/*
  A stand-in for the Claude Agent SDK's query(), and a sink that writes down what it's told, for the Claude Code driver tests that use it: each
  query is a Claude Code the test speaks for, frame by frame.
*/
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Usage } from "../../contracts/src/index.ts";
import { sdk } from "../src/providers/claude.ts";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";

export const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
export async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 300 && !ok(); i++) await tick();
  if (!ok()) throw new Error(`Timed out: ${what}`);
}

export type Stand = { sent: SDKUserMessage[]; emit: (m: unknown) => void; modes: string[]; options: Record<string, unknown>; moves: string[]; interrupts: number; stops: string[]; flags: Record<string, unknown>[]; went: string[] };
/** Replaces the SDK's query() until `restore`. `flags`: the flag settings it was given while it ran. `went`: those, the end of its input and its return, in the order they came. `move` answers its backgroundTasks(), as Claude Code would (true by default). */
export function standIn(move: (toolUseId: string, tries: number) => Promise<boolean> = async () => true, takesFlags?: (f: Record<string, unknown>) => Promise<void>) {
  const made: Stand[] = [];
  const saved = sdk.query;
  sdk.query = (({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options: Record<string, unknown> }) => {
    const out: unknown[] = [];
    let wake: (() => void) | null = null;
    let ended = false;
    const s: Stand = { sent: [], emit: (m) => (out.push(m), wake?.()), modes: [], options, moves: [], interrupts: 0, stops: [], flags: [], went: [] };
    made.push(s);
    void (async () => {
      for await (const m of prompt) s.sent.push(m);
      s.went.push("input ended");
    })();
    return {
      async *[Symbol.asyncIterator]() {
        while (!ended) {
          if (out.length) yield out.shift();
          else await new Promise<void>((r) => (wake = r));
        }
      },
      initializationResult: async () => ({}),
      interrupt: async () => void s.interrupts++,
      stopTask: async (id: string) => void s.stops.push(id),
      backgroundTasks: async (id: string) => (s.moves.push(id), move(id, s.moves.filter((x) => x === id).length)),
      setModel: async () => {},
      setPermissionMode: async (mode: string) => void s.modes.push(mode),
      ...(takesFlags ? { applyFlagSettings: async (f: Record<string, unknown>) => void (await takesFlags(f), s.flags.push(f), s.went.push(JSON.stringify(f))) } : {}),
      return: async () => (s.went.push("returned"), (ended = true), wake?.(), { done: true, value: undefined }),
    };
  }) as unknown as typeof sdk.query;
  return { made, restore: () => (sdk.query = saved) };
}

export type Said = { kind: "text" | "reasoning"; block?: string; text: string };
/** A sink that writes down what it's told: the words in order by kind and block, notices, and usage reports. */
export function recorder() {
  const r = { said: [] as Said[], notices: [] as { text: string; once?: boolean }[], used: [] as Partial<Usage>[] };
  const put = (kind: Said["kind"], d: string, block?: string) => {
    const last = r.said.at(-1);
    if (last && last.kind === kind && last.block === block) last.text += d;
    else r.said.push({ kind, block, text: d });
  };
  const sink: TurnSink = {
    text: (d, b) => put("text", d, b),
    reasoning: (d, b) => put("reasoning", d, b),
    tool: () => {},
    plan: () => {},
    approve: async () => ({ allow: true }),
    ask: async () => null,
    propose: async () => ({ approve: true }),
    usage: (u) => void r.used.push(u),
    session: () => {},
    notice: (text, _key, o) => void r.notices.push({ text, once: o?.once }),
    error: () => {},
    limited: () => {},
    heard: () => {},
  };
  return { r, sink };
}

/** The data folder of the engines these tests stand for: a driver is always given one, and makes none up. */
export const testHome = mkdtempSync(join(tmpdir(), "lc-stand-home-"));
export const opts = (extra: Partial<OpenOptions> = {}): OpenOptions => ({ home: testHome, cwd: "/tmp", model: "claude-opus-5-5", effort: "medium", access: "edits", soul: "", guard: true, env: { PATH: "" }, ...extra });
export const result = (extra: Record<string, unknown> = {}) => ({ type: "result", subtype: "success", is_error: false, result: "", num_turns: 1, duration_ms: 1, duration_api_ms: 1, stop_reason: null, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {}, permission_denials: [], uuid: "r", session_id: "s", ...extra });
/** A stream event of the main thread. */
export const ev = (uuid: string, event: Record<string, unknown>) => ({ type: "stream_event", parent_tool_use_id: null, uuid, session_id: "s", event });
export const zero = { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 };
