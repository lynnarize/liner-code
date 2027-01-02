/*
  How much a model of an API endpoint holds, where its service's own list doesn't say. OpenCode knows the models of its own
  catalogue only: for any other it takes 200,000 tokens and answers of 32,000 (2.6.7), so a smaller model's conversation ran past
  its window before it was ever compacted, and the context meter counted against the wrong size. Pure, so the engine and the app
  read it the same way.
*/
import type { Endpoint, ModelLimit } from "./index.ts";
import { plainId } from "./model-names.ts";

/** The longest answer asked for, whatever a list says a model can do: a service counts it against the window or your balance, and refuses more than it allows. */
export const OUTPUT_MOST = 32_000;
/** The least of either that is any use to an agent. */
const LEAST = 1024;

/**
  A family's window and longest answer, by its name: the first row that matches answers. Each is what nearly every service that
  hosts the family gives it, on the low side (from the models.dev catalogue, which says it service by service), but never under
  128,000: what OpenCode sends before your first word is some 20,000 tokens, so a guess that is too small would have it compact
  at every turn, where one too large ends in the service saying the conversation is too long, which OpenCode compacts on too.
  An answer is left out where the family takes OUTPUT_MOST or more.
*/
const FAMILIES: [RegExp, number, number?][] = [
  [/deepseek-(?:v[4-9]|flash|pro)/, 1_000_000],
  [/deepseek/, 128_000, 8_192],
  [/glm-(?:5\.[2-9]|[6-9])/, 1_000_000],
  [/glm-(?:5|4\.[67])/, 200_000],
  [/glm/, 128_000, 16_000],
  [/kimi-k(?:[3-9]|\d\d)/, 1_000_000],
  [/kimi/, 256_000],
  [/qwen[\d.]*-coder|qwen-?(?:3\.[5-9]|[4-9])/, 256_000],
  [/qwen|qwq/, 128_000, 8_192],
  [/minimax-m(?:[3-9]|\d\d)/, 500_000],
  [/minimax/, 196_000],
  [/gpt-oss/, 128_000, 16_000],
  [/gpt-[6-9]/, 900_000],
  [/gpt-5/, 272_000],
  [/gpt-4\.1/, 1_000_000],
  [/gpt-4o/, 128_000, 16_000],
  [/gpt-[34]/, 128_000, 4_096],
  [/(?:^|[/:])o[1-9](?:$|-)/, 200_000],
  [/claude-(?:3|(?:opus|sonnet|haiku)-3)/, 200_000, 4_096],
  [/claude/, 200_000],
  [/gemini/, 1_000_000],
  [/gemma/, 128_000, 8_192],
  [/llama/, 128_000, 4_096],
  [/grok/, 200_000],
  [/mimo/, 200_000],
  [/phi-?\d/, 128_000, 4_096],
  [/command/, 128_000, 4_000],
];
/** For a name no row knows. */
const UNKNOWN: ModelLimit = { context: 128_000, output: 16_000 };

/** How much an endpoint's model holds and answers with: as its service's list says, else by its name. Never an answer longer than a quarter of the window. */
export function endpointLimit(e: Pick<Endpoint, "limits">, model: string): Required<ModelLimit> {
  // A hosted id writes its version with a p ("glm-5p3"), which no row would know.
  const name = plainId(model).toLowerCase();
  const row = FAMILIES.find(([re]) => re.test(name));
  const guess = row ? { context: row[1], output: row[2] } : UNKNOWN;
  const said = e.limits?.[model];
  const context = Math.max(LEAST, said?.context ?? guess.context);
  const output = Math.max(LEAST, Math.min(OUTPUT_MOST, said?.output ?? guess.output ?? OUTPUT_MOST, Math.floor(context / 4)));
  return { context, output };
}

/** Under this, the 16,000 tokens OpenCode keeps free before it compacts (2.6.7) are too much of the window: its instructions and tools fill the rest, and it would compact at every turn. */
export const SMALL_WINDOW = 64_000;

/** What a service's list says of a model, by each name services give it. The nearest to what this very service lets in comes first. */
type Said = Record<string, unknown>;
const CONTEXT = ["max_input_tokens", "context_length", "context_window", "max_context_length", "max_model_len", "context_size", "max_context_tokens"];
const OUTPUT = ["max_output_tokens", "max_completion_tokens", "max_output_length", "max_tokens"];
const size = (o: unknown, names: string[]) => names.map((n) => Number((o as Said | undefined)?.[n])).find((n) => Number.isFinite(n) && n >= LEAST);
/** The limit in one model's entry of a service's list, or undefined where it says none. */
export function listedLimit(entry: unknown): ModelLimit | undefined {
  const o = (entry ?? {}) as Said;
  // OpenCode's lists have them in an object of their own.
  const context = size(o.top_provider, CONTEXT) ?? size(o, CONTEXT) ?? size(o.limit, ["context"]);
  if (!context) return undefined;
  const output = size(o.top_provider, OUTPUT) ?? size(o, OUTPUT) ?? size(o.limit, ["output"]);
  return { context: Math.floor(context), ...(output ? { output: Math.floor(output) } : {}) };
}

/*
  Where a tool sums up a long conversation by itself, and where it can be told to ("Auto-compact at" in the context pop-up). Each tool
  has its own way, seen on the versions named here against a fake service (docs/BACKEND.md has the table). A tool that isn't here has no
  way that Liner Code can use, so nothing is offered for it.
*/
export type CompactTool = "claude" | "codex" | "opencode" | "antigravity";
/** What a model holds, in tokens: `works`, the size its tool keeps to by itself, and `most`, all the model can take, which may be more. */
export type ModelHolds = { works: number; most: number };

/** What Claude Code keeps free of the window it is given before it compacts (2.1.358: a window of 400,000 compacts at 367,000, one of 1,000,000 at 967,000). */
const CLAUDE_FREE = 33_000;
/** The part of its window Codex compacts at by itself, and the most it can be told to (0.180: with 490,000 of 500,000 asked for, it compacted at 450,000 all the same). */
const CODEX_MOST = 0.9;
/** What Antigravity keeps free of a model's window for its answer, however high it is told to compact (1.6.4: at 983,040 of 1,048,576). */
const AGY_FREE = 65_536;
/** The steps offered under the whole window, those that are clearly less than it. None is under 100,000, the least Claude Code takes: a tool's own instructions fill some 20,000 before your first word. */
const STEPS = [500_000, 400_000, 300_000, 200_000, 150_000, 100_000];
const STEPS_SHOWN = 4;

/** Where OpenCode compacts (2.6.7): the window less what its settings keep free (`compaction.buffer`, in tokens or as "15%"); with nothing said, less 15 % of it, or 16,000 where that is more. */
export function opencodeAt(window: number, buffer?: number | string): number {
  const free = typeof buffer === "string" ? Math.round((window * Number.parseFloat(buffer)) / 100) : buffer;
  return window - (free !== undefined && free < window ? free : Math.max(Math.floor(window * 0.15), window >= 32_000 ? 16_000 : 0));
}

/** Where a tool really compacts when it is told `at`, for a model that holds `most`: the whole window leaves room for an answer. */
export function compactsFrom(tool: CompactTool, at: number, most: number): number {
  if (tool === "claude") return Math.min(at, most) - CLAUDE_FREE;
  if (tool === "codex") return Math.min(at, Math.floor(most * CODEX_MOST));
  if (tool === "antigravity") return Math.min(at, most - AGY_FREE);
  return opencodeAt(most, opencodeFree(at, most));
}
/** What OpenCode is told to keep free of a model's window to compact at `at`: at the whole of it, room for the longest answer. */
export const opencodeFree = (at: number, window: number) => (at >= window ? OUTPUT_MOST : window - at);
/** Where it compacts with nothing said, for a tool whose own rule is known. Antigravity's is its service's, and it doesn't say. */
export function compactsAuto(tool: CompactTool, holds: ModelHolds): number | undefined {
  if (tool === "claude") return holds.works - CLAUDE_FREE;
  if (tool === "codex") return Math.floor(holds.works * CODEX_MOST);
  return tool === "opencode" ? opencodeAt(holds.works) : undefined;
}
/** The window its tool says it works to, for the meter: Codex keeps a twentieth of a model's for itself (0.180: 475,000 of 500,000). */
export const windowSaid = (tool: CompactTool, works: number) => (tool === "codex" ? Math.floor(works * 0.95) : works);
/**
  What it can be told, the largest first: the whole window where that is later than the tool's own (always for Claude Code, whose Auto
  may be another by tomorrow), then the steps under it. None for a model too small to have a step.
*/
export function compactChoices(tool: CompactTool, holds: ModelHolds): number[] {
  const steps = STEPS.filter((n) => n <= holds.most * CODEX_MOST && compactsFrom(tool, n, holds.most) > 0).slice(0, STEPS_SHOWN);
  if (!steps.length) return [];
  const whole = tool === "claude" || compactsFrom(tool, holds.most, holds.most) > (compactsAuto(tool, holds) ?? 0);
  return [...(whole ? [holds.most] : []), ...steps];
}
