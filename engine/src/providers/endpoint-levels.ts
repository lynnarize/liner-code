/*
  The effort levels an API endpoint's models take. A service's own list of its models doesn't say them: Fireworks takes a level with
  each message and names none in its list, so the picker had the model and no effort. OpenCode's catalogue says them, service by
  service, so OpenCode is asked for the services it knows (opencode-server.ts opencodeCatalogue), what it says is kept on the endpoint
  (Endpoint.levels), and each level is declared to OpenCode in the words its service takes it in (levelWords). A model the catalogue
  doesn't have at that service has none, never another service's: the same model takes other levels elsewhere.
*/
import type { Endpoint, EndpointProtocol } from "../../../contracts/src/index.ts";
import { isGo } from "./opencode-go.ts";

type Json = Record<string, unknown>;
/**
  The services OpenCode's catalogue has, by the host an endpoint calls: its name there, and the protocols a level is known to be taken
  over, by the service's own docs or by the way OpenCode itself speaks to it (2026-12). Z.ai and Zhipu don't document one on their
  Messages address. OpenAI's newer models refuse a level beside tools on Chat Completions, so there it is Responses alone.
*/
const SERVICES: Record<string, { name: string; on: readonly EndpointProtocol[] }> = {
  "api.fireworks.ai": { name: "fireworks-ai", on: ["anthropic", "chat"] },
  "api.anthropic.com": { name: "anthropic", on: ["anthropic"] },
  "api.deepseek.com": { name: "deepseek", on: ["anthropic", "chat"] },
  "api.moonshot.ai": { name: "moonshotai", on: ["anthropic", "chat"] },
  "api.moonshot.cn": { name: "moonshotai-cn", on: ["anthropic", "chat"] },
  "api.z.ai": { name: "zai", on: ["chat"] },
  "open.bigmodel.cn": { name: "zhipuai", on: ["chat"] },
  "api.openai.com": { name: "openai", on: ["responses"] },
  "api.x.ai": { name: "xai", on: ["responses"] },
  "openrouter.ai": { name: "openrouter", on: ["chat"] },
  "generativelanguage.googleapis.com": { name: "google", on: ["chat"] },
  "dashscope-intl.aliyuncs.com": { name: "alibaba", on: ["chat"] },
  "dashscope.aliyuncs.com": { name: "alibaba-cn", on: ["chat"] },
  "api.groq.com": { name: "groq", on: ["chat"] },
  "api.mistral.ai": { name: "mistral", on: ["chat"] },
  "api.together.xyz": { name: "togetherai", on: ["chat"] },
  "api.together.ai": { name: "togetherai", on: ["chat"] },
  "api.siliconflow.cn": { name: "siliconflow-cn", on: ["chat"] },
  "api.siliconflow.com": { name: "siliconflow", on: ["chat"] },
  "ollama.com": { name: "ollama-cloud", on: ["chat"] },
};
type At = Pick<Endpoint, "url" | "protocol">;
/** The name OpenCode's catalogue has an endpoint's service under, or undefined for one it doesn't have, or that isn't known to take a level over this protocol. */
export function serviceOf(e: At): string | undefined {
  if (isGo(e.url)) return e.protocol === "chat" ? "opencode-go" : undefined;
  const s = SERVICES[URL.parse(e.url.trim())?.hostname ?? ""];
  return s?.on.includes(e.protocol) ? s.name : undefined;
}

/** The levels there are, lowest first. A word that isn't one (NVIDIA's "thinking", a switch) isn't offered: no service takes it as an effort. */
const LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
/** A model as the catalogue has it at a service, with the levels it takes there over each protocol; unset where it takes some that can't be said over it. */
export type Catalogued = { service: string; id: string; levels: Partial<Record<EndpointProtocol, string[]>> };

/**
  The levels in OpenCode's model list (GET /api/model), each model's `variants` read for how OpenCode itself says each: as an effort,
  which every protocol has a word for, or as thinking switched off, which only Messages does. A budget of tokens (Claude 4.5) is
  neither, so such a model has no levels here rather than half of them. Null when the answer isn't a model list.
*/
export function cataloguedIn(text: string): Catalogued[] | null {
  let data: unknown;
  try {
    data = (JSON.parse(text) as { data?: unknown } | null)?.data;
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  return data.flatMap((raw): Catalogued[] => {
    const m = raw as { id?: unknown; providerID?: unknown; package?: unknown; variants?: unknown } | null;
    if (!m || typeof m.id !== "string" || typeof m.providerID !== "string" || !Array.isArray(m.variants)) return [];
    const all = m.variants.flatMap((v: { id?: unknown; settings?: Json; body?: Json } | null) => {
      if (typeof v?.id !== "string" || !LEVELS.includes(v.id)) return [];
      const s = v.settings ?? {};
      const effort = [s.effort, s.reasoningEffort, (s.reasoning as Json | undefined)?.effort, s.thinkingLevel].includes(v.id);
      const off = v.id === "none" && [s.thinking, v.body?.thinking].some((t) => (t as Json | undefined)?.type === "disabled");
      return [{ id: v.id, effort, off }];
    });
    const of = (ids: string[]) => {
      const sorted = [...new Set(ids)].sort((a, b) => LEVELS.indexOf(a) - LEVELS.indexOf(b));
      return !(m.variants as unknown[]).length || sorted.some((id) => id !== "none") ? sorted : undefined;
    };
    // What OpenCode asks another way isn't known to take a level over Chat Completions; Go says each model's own way.
    const by = String(m.package ?? "");
    const chat = m.providerID === "opencode-go" ? by.endsWith("/openai-compatible") : !by.endsWith("/responses");
    const effort = all.filter((v) => v.effort).map((v) => v.id);
    const levels = { anthropic: of(all.filter((v) => (v.effort || v.off) && v.id !== "minimal").map((v) => v.id)), responses: of(effort), ...(chat ? { chat: of(effort) } : {}) };
    return [{ service: m.providerID, id: m.id, levels }];
  });
}

/** A model's id as the catalogue has it: Gemini's own list names one "models/gemini-…". */
export const plainModel = (id: string) => id.replace(/^models\//, "");

/** What the catalogue said of each service, the last time it was asked in this run. */
const SAID = new Map<string, Map<string, Catalogued["levels"]>>();
/** Keeps what the catalogue said, a whole service at a time: one it left out keeps what it had. */
export function learnt(found: Catalogued[]) {
  for (const service of new Set(found.map((m) => m.service))) SAID.set(service, new Map(found.filter((m) => m.service === service).map((m) => [m.id, m.levels])));
}
/** The levels a model takes at an endpoint, as the catalogue said in this run; undefined when it wasn't asked or doesn't have it. */
export function levelsSaid(e: At, model: string): string[] | undefined {
  const service = serviceOf(e);
  const said = service ? SAID.get(service)?.get(plainModel(model))?.[e.protocol] : undefined;
  // Fireworks reads extra high as max over Messages, so where a model has both they would be one level under two names.
  return service === "fireworks-ai" && e.protocol === "anthropic" && said?.includes("max") ? said.filter((id) => id !== "xhigh") : said;
}

/**
  A model's levels as OpenCode's config declares them (`variants`): each by its name, with what the service is sent for it. Seen on
  OpenCode 2.6.7: over Messages `effort` goes as output_config.effort, over the others `reasoningEffort` as reasoning.effort or
  reasoning_effort, and a setting it doesn't know goes as it is, which is how OpenRouter gets the form that takes max.
*/
export function levelWords(e: Endpoint, model: string): Record<string, Json> | undefined {
  const ids = e.levels?.[model];
  if (!Array.isArray(ids) || !ids.length) return undefined;
  const service = serviceOf(e);
  const words = (id: string): Json => {
    if (e.protocol !== "anthropic") return service === "openrouter" ? { reasoning: { effort: id } } : { reasoningEffort: id };
    if (id === "none") return { thinking: { type: "disabled" } };
    // Claude thinks only when told to, and how hard is the level.
    if (service === "anthropic") return { thinking: { type: "adaptive", display: "summarized" }, effort: id };
    return { effort: service === "fireworks-ai" && id === "xhigh" ? "max" : id };
  };
  return Object.fromEntries(ids.map((id) => [id, words(id)]));
}
