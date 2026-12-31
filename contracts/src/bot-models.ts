/*
  Which model the sessions a bot starts run on, and when the bot asks you first (Settings › Bots, Bot.work, Bot.strong,
  Bot.asks). Pure, so the engine that holds a session back and the app that says why go by the same rules.

  "Stronger" is only what the tool itself says: Codex lists its models strongest first (codex.ts, catalog), Claude Code says what
  each costs and lists the one it recommends first, before the one it keeps for the hardest work, so there the dearer is the
  stronger. Both list a model's effort levels lowest first. OpenCode lists the models of many makers in no such order, Antigravity CLI says none of its list, and an API
  endpoint's are the ones you typed, so of theirs only one model's own effort levels compare: a price says what a model costs there,
  not what it can do. Two models of different tools, an older one Liner Code adds after the tool's own list, or one its tool doesn't
  list, can't be compared either, and whoever asks is told so (undefined): the engine then asks you, as it would for a stronger one.
*/
import type { Bot, BotAsks, BotDefaults, BotPick } from "./bots.ts";
import { BETWEEN_CHOICES, BOT_RUNS_ON, mayRunBots, runsBots } from "./bots.ts";
import { isGoModel, startOf } from "./cast.ts";
import type { LimitWindow, ProviderInfo, Settings, ToolLimits } from "./index.ts";
import { familyOf, isEndpoint, splitModel } from "./index.ts";

type Providers = readonly ProviderInfo[];
const refOf = (p: BotPick) => splitModel(p.agent.replace(/^@/, ""));
/** The model's row in its own tool's list. */
const listed = (p: BotPick, providers: Providers) => {
  const { provider, model } = refOf(p);
  const tool = providers.find((x) => x.id === provider);
  return { tool, at: tool ? tool.models.findIndex((m) => m.id === model) : -1 };
};

/** Whether two models are one tool's: the same endpoint of yours, or the same agent tool, whichever account of it. */
export const sameTool = (a: string, b: string) => {
  const [x, y] = [a, b].map((r) => splitModel(r.replace(/^@/, "")).provider);
  return x === y || (!isEndpoint(x) && !isEndpoint(y) && familyOf(x) === familyOf(y));
};
/**
  What a model's limit is kept under: its tool, and for OpenCode the provider it runs the model on ("opencode:opencode-go"), since
  OpenCode runs many, each with a plan or a key of its own: Go running out says nothing of a model on another. With no provider
  named (OpenCode's default model) it is the whole tool, as nobody knows which one ran out.
*/
export function limitKey(agent: string): string {
  const { provider, model } = splitModel(agent.replace(/^@/, ""));
  const slash = model.indexOf("/");
  return familyOf(provider) === "opencode" && !isEndpoint(provider) && slash > 0 ? `${provider}:${model.slice(0, slash)}` : provider;
}
/** Whether two models run out together: never two accounts of one tool, each with a plan of its own. */
export const samePlan = (a: string, b: string) => sameTool(a, b) && limitKey(a) === limitKey(b);
/** Whether a tool's own list says which of its models is the stronger. */
const inOrder = (provider: ProviderInfo["id"]) => !isEndpoint(provider) && ["claude", "codex"].includes(familyOf(provider));

/**
  Whether `a` is a stronger pick than `b`: dearer by the tool's own prices where it gives both, else earlier in its own list, or the same model at a higher of its own effort
  levels. Undefined when the tool doesn't say: another tool's model, an older model or a model id you added (neither is in the tool's own order), or an effort it doesn't list.
*/
export function strongerThan(a: BotPick, b: BotPick, providers: Providers): boolean | undefined {
  const [x, y] = [refOf(a), refOf(b)];
  if (!sameTool(a.agent, b.agent)) return undefined;
  const mine = listed(a, providers);
  if (x.model !== y.model) {
    if (!inOrder(x.provider)) return undefined;
    const other = mine.tool?.models.findIndex((m) => m.id === y.model) ?? -1;
    if (mine.at < 0 || other < 0 || [mine.at, other].some((i) => mine.tool!.models[i].custom || mine.tool!.models[i].legacy)) return undefined;
    const [p, q] = [mine.at, other].map((i) => Number(/[\d.]+/.exec(mine.tool!.models[i].price?.output ?? "")?.[0]));
    return p > 0 && q > 0 && p !== q ? p > q : mine.at < other;
  }
  if ((a.effort ?? "") === (b.effort ?? "")) return false;
  const m = mine.tool?.models[mine.at];
  const level = (e: string | undefined) => (m?.efforts ?? []).findIndex((l) => l.id === (e || m?.defaultEffort));
  const [i, j] = [level(a.effort), level(b.effort)];
  return i < 0 || j < 0 ? undefined : i > j;
}

/** Whether a tool that a pick runs on is here and ready for a bot (runsBots). */
export const pickReady = (p: BotPick, providers: Providers) => {
  const { provider } = refOf(p);
  return providers.some((x) => x.id === provider && x.available && runsBots(x));
};

/** What the bot thinks with, as a pick. */
export const ownPick = (b: Pick<Bot, "agent" | "effort">): BotPick => ({ agent: b.agent, ...(b.effort ? { effort: b.effort } : {}) });
/** The model your own new sessions start with, as a pick, when it is one a bot's session can run on; none otherwise. */
export function yourPick(settings: Pick<Settings, "start" | "picks">, providers: Providers): BotPick | undefined {
  const agent = startOf(settings, [...providers])?.agent;
  const pick = agent?.startsWith("@") ? { agent } : undefined;
  return pick && pickReady(pick, providers) ? pick : undefined;
}

type Reads = Pick<Settings, "start" | "picks"> & { botDefaults?: BotDefaults };
/** What the bot's sessions run on: your pick for it, else what Settings › Bots says, else what it thinks with. A pick whose tool has gone counts as none. */
export function usualPick(b: Pick<Bot, "agent" | "effort" | "work">, settings: Reads, providers: Providers): BotPick {
  if (b.work && pickReady(b.work, providers)) return b.work;
  return (settings.botDefaults?.model === "yours" ? yourPick(settings, providers) : undefined) ?? ownPick(b);
}

/**
  What the bot asks for when a job is tricky: your pick for it, else Settings', else the first model its usual one's tool lists
  that is a stronger one. None when nothing stronger is there. A pick of yours that isn't stronger than its usual one is
  none either: there is nothing to ask about.
*/
export function strongPick(b: Pick<Bot, "agent" | "effort" | "work" | "strong">, settings: Reads, providers: Providers): BotPick | undefined {
  const usual = usualPick(b, settings, providers);
  for (const p of [b.strong, settings.botDefaults?.strong]) if (p && pickReady(p, providers)) return strongerThan(p, usual, providers) === false ? undefined : p;
  const { tool } = listed(usual, providers);
  const up = tool?.models.find((m) => strongerThan({ agent: `@${tool.id}:${m.id}` }, { agent: usual.agent }, providers));
  return tool && up ? { agent: `@${tool.id}:${up.id}` } : undefined;
}

/** When the bot asks before a session: your pick for it, else Settings'. */
export const asksOf = (b: Pick<Bot, "asks">, settings: Reads): BotAsks => b.asks ?? settings.botDefaults?.asks ?? "stronger";
/** Whether a stronger-model card may offer Always: not while Settings says every session is asked about. */
export const alwaysOffered = (settings: Reads) => (settings.botDefaults?.asks ?? "stronger") !== "every";

/** A pick in words, by the names its tool gives: "Opus 5.5 High". `level`: how the window says a level, which the tool sends in English. */
export function pickWords(p: BotPick, providers: Providers, level: (label: string) => string = (x) => x): string {
  const { tool, at } = listed(p, providers);
  const m = tool?.models[at];
  const effort = p.effort ? (m?.efforts?.find((e) => e.id === p.effort)?.label ?? p.effort) : "";
  return [m?.label ?? refOf(p).model, effort && level(effort)].filter(Boolean).join(" ");
}

/** The name of the tool a model runs on, as the person knows it: their own name for an endpoint or an account of theirs, where the list of tools has it. */
export function toolWord(p: Pick<BotPick, "agent">, providers: Providers = []): string {
  const { provider } = refOf(p);
  const base = { claude: "Claude Code", codex: "Codex", opencode: "OpenCode", antigravity: "Antigravity CLI" }[familyOf(provider) as string];
  return (provider.includes(".") ? providers.find((x) => x.id === provider)?.label : undefined) ?? (isEndpoint(provider) ? undefined : base) ?? provider.replace(/^\w+\.(?:api-)?/, "");
}
/** Whether the tool's own list says which model is stronger (strongerThan), so a page may say whose order it goes by. */
export const hasOrder = (p: Pick<BotPick, "agent">) => inOrder(refOf(p as BotPick).provider);

/**
  What a bot's model draws on, in words, for what is said when it runs out: "Claude plan", "ChatGPT plan", "Google plan", "Go plan". Undefined
  where there is none to speak of: an API endpoint of yours, or a model OpenCode runs on a key, is billed by use, and what it can
  hit is its service's limit. `plan`: what the tool's own reading calls it, which an endpoint for a plan has too ("Go").
*/
export function planWord(agent: string, plan?: string): string | undefined {
  const { provider, model } = splitModel(agent.replace(/^@/, ""));
  if (isEndpoint(provider)) return plan ? `${plan} plan` : undefined;
  const tool = familyOf(provider);
  return tool === "codex" ? "ChatGPT plan" : tool === "claude" ? "Claude plan" : tool === "antigravity" ? "Google plan" : isGoModel({ id: model }) ? "Go plan" : undefined;
}
/** What is said of a bot whose model can't answer for now: it is out of plan, or, with no plan to speak of, at its service's limit. */
export const outWords = (agent?: string) => (!agent || planWord(agent) ? "out of plan" : "at its model's limit");
/** A limit whose end nobody said (a service's, or a plan's from a tool that named no reset) is tried again this long after it was said. */
export const LIMIT_AGAIN_MS = 3_600_000;
/** When a session's limit was said. One saved before that was kept has only its last change, which reading it moves too. */
export const limitSaid = (t: { updatedAt: number; limit?: { at?: number } }) => t.limit?.at ?? t.updatedAt;
/**
  Whether a chat stopped at a limit with no time said for its end may be tried again (LIMIT_AGAIN_MS). On a plan too: nothing else
  would ever free it. A plan that is still full holds a bot's wake back by its own windows (bot-wakes.ts fullOf).
*/
export const limitPassed = (t: { updatedAt: number; limit?: { until?: number; at?: number } }, now: number) => !t.limit?.until && now - limitSaid(t) >= LIMIT_AGAIN_MS;
/** The windows of a tool's plan that hold a model back: OpenCode Go's count for Go's own models alone (ToolLimits.models), not for what OpenCode runs on another key. */
export const windowsOf = (l: ToolLimits | undefined, agent: string): LimitWindow[] => (l && (!l.models || splitModel(agent.replace(/^@/, "")).model.startsWith(`${l.models}/`)) ? l.windows : []);

/** Settings › Bots as it is kept: only the forms known here, anything else refused in words. */
export function checkBotDefaults(x: unknown): BotDefaults {
  const o = (x && typeof x === "object" && !Array.isArray(x) ? x : {}) as Record<string, unknown>;
  const out: BotDefaults = {};
  if (o.model !== undefined) {
    if (o.model !== "yours" && o.model !== "own") throw new Error("Bots' sessions run on the same model as yours, or on each bot's own.");
    out.model = o.model;
  }
  if (o.asks !== undefined) out.asks = checkAsks(o.asks);
  if (o.askOnce !== undefined) {
    if (typeof o.askOnce !== "boolean") throw new Error("A new bot asks once, or it doesn't.");
    out.askOnce = o.askOnce;
  }
  if (o.strong !== undefined && o.strong !== null) out.strong = checkPick(o.strong);
  if (o.message !== undefined && o.message !== null) {
    if (o.message !== "main" && o.message !== "none") throw new Error("Bots can message any bot, only your main bot, or no bot.");
    out.message = o.message;
  }
  if (o.pauseAfter !== undefined && o.pauseAfter !== null) {
    if (!(BETWEEN_CHOICES as readonly unknown[]).includes(o.pauseAfter)) throw new Error(`Bots pause after ${BETWEEN_CHOICES.slice(0, -1).join(", ")} or ${BETWEEN_CHOICES.at(-1)} messages.`);
    out.pauseAfter = o.pauseAfter as number;
  }
  return out;
}
export function checkAsks(x: unknown): BotAsks {
  if (x !== "every" && x !== "stronger" && x !== "never") throw new Error("A bot asks every time, for a stronger model, or never.");
  return x;
}
/** A pick as it is kept: a bare model of a tool bots run on, and an effort in the tool's own word. */
export function checkPick(x: unknown): BotPick {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const m = /^@([\w.-]+):(\S+)$/.exec(typeof o.agent === "string" ? o.agent : "");
  if (!m || m[2].length > 200 || !mayRunBots(m[1] as never)) throw new Error(`A bot's sessions run on a model of ${BOT_RUNS_ON}.`);
  if (o.effort !== undefined && (typeof o.effort !== "string" || !/^[\w-]{0,40}$/.test(o.effort))) throw new Error("That isn't an effort level.");
  return { agent: m[0], ...(o.effort ? { effort: o.effort as string } : {}) };
}
