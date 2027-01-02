/*
  An API endpoint as a tool. Its models run on Liner Code Cli where Liner Code installed that on the person's computer
  (liner-cli-own.ts), and through OpenCode everywhere else. What follows is OpenCode's half; which of the two it is, endpointProvider says.

  They run through OpenCode whatever the protocol the service speaks: Anthropic's Messages
  (DeepSeek, Kimi, GLM and MiniMax have Anthropic-compatible URLs), OpenAI's Responses, or Chat Completions (anything else
  OpenAI-compatible). OpenCode is told the address, the key's variable and the models as a provider of its own, so an API model
  gets what OpenCode brings (files, commands, approvals, resume) and Liner Code's own tools (the Browser, designs), with no agent
  loop of Liner Code's own to keep up with theirs. Claude Code and Codex are never pointed at one: they are signed in to the
  person's own plan, and an endpoint through them shared that sign-in's folder and its words.

  Each is a tool of its own in the model picker ("opencode.api-deepseek"), its models the ones you
  listed. Its key comes from the keychain when a session opens, and goes to the tool's process
  only, under a name of its own.
*/
import type { Endpoint, EndpointProtocol, ModelInfo, ModelLimit, ProviderId, ProviderInfo } from "../../../contracts/src/index.ts";
import { compactsFrom, ENDPOINT_TOOL, endpointLimit, hostedNames, listedLimit, opencodeAt, SMALL_WINDOW, takesPictures, VOUCHER } from "../../../contracts/src/index.ts";
import { KEY_VAR, type OpenOptions, type Provider, type ProviderSession, type TurnSink, type WakeTurn } from "./types.ts";
import { GO_MODELS, goUsage, isGo } from "./opencode-go.ts";
import { levelsSaid, levelWords } from "./endpoint-levels.ts";
import { effortOf } from "./models.ts";
import { keyRefused } from "../problems.ts";

export { KEY_VAR };
/** "https://api.deepseek.com/anthropic" → "api.deepseek.com". */
export const hostOf = (url: string) => URL.parse(url.trim())?.host ?? url.trim();
/** A name OpenCode takes for the endpoint's provider: letters, digits and _. */
const nameOf = (e: Endpoint) => `liner_${e.id.replace(/[^a-zA-Z0-9]/g, "_")}`;
/** The voucher's endpoint (Liner Code's site), not one you added. */
const isVoucher = (e: Endpoint) => e.id === VOUCHER.id && e.url === VOUCHER.url;
/** What the picker says of the promo's model: whose it is, and that it costs nothing within the voucher's limits. */
const PROMO_MODEL = { description: "Liner Code's promo, with your voucher", price: { input: "$0", output: "$0", note: "On the house within the voucher's 5-hour and weekly limits." } } satisfies Partial<ModelInfo>;
const local = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(url.trim());

/** The AI SDK package OpenCode speaks each protocol with. All three are inside OpenCode, so nothing is fetched for them. */
const PACKAGE: Record<EndpointProtocol, string> = { anthropic: "@ai-sdk/anthropic", responses: "@ai-sdk/openai", chat: "@ai-sdk/openai-compatible" };
/**
  Where an endpoint's calls go, under which each protocol has its own path (/messages, /responses, /chat/completions, /models). An
  Anthropic-compatible address is saved as services print it for Claude Code, which adds the /v1 itself; one saved with it keeps it.
*/
export function baseOf(url: string, protocol: EndpointProtocol): string {
  const base = url.trim().replace(/\/+$/, "");
  return protocol !== "anthropic" || /\/v1$/i.test(base) ? base : `${base}/v1`;
}

/**
  Where an endpoint's calls go from here: its own address, but on a server of the person's the relay that holds its key there
  (server-models.ts), with the relay's token in the key's place. What is said of the endpoint, its host and its models' sizes, stays
  its own address's. `waits`: why it can't be called now, a sentence, while its key is still to come from the person's Mac.
*/
export type EndpointRelay = { at(id: string): string | undefined; waits(id: string): string | undefined };
let through: EndpointRelay | undefined;
export const relayEndpoints = (r?: EndpointRelay) => void (through = r);
/** Why an endpoint can't be called from here now, or undefined. */
export const endpointWaits = (id: string) => through?.waits(id);
export function callsAt(e: Endpoint): string {
  const waits = through?.waits(e.id);
  if (waits) throw new Error(waits);
  return through?.at(e.id) ?? e.url;
}

/** Whether the key goes as a bearer beside x-api-key in Anthropic's own protocol: some services that speak it take only that. Anthropic itself reads a bearer as a sign-in's token, and an API key isn't one. */
export const bearerToo = (url: string) => !/(^|\.)anthropic\.com$/i.test(URL.parse(url.trim())?.hostname ?? "");
/** The headers the engine's own calls to an endpoint carry its key in. */
export const keyHeaders = (url: string, protocol: EndpointProtocol, key: string | undefined): Record<string, string> =>
  !key ? {} : protocol === "anthropic" ? { "x-api-key": key, ...(bearerToo(url) ? { authorization: `Bearer ${key}` } : {}) } : { authorization: `Bearer ${key}` };

/**
  What a session's OpenCode is given for the endpoint: its environment (the key, and the provider as settings of its own), and the
  model as OpenCode names it. The settings name only the key's variable, so the key is in no file and no command line.

  OpenCode runs no model its settings don't name, so they name the endpoint's list and the one asked for, which may not be in it: an
  id you added for it by hand (Settings.customModels), or one you have since taken out of the list, under a session that goes on with it.
  Sessions with the same settings share one server (opencode-server.ts poolKeyFor): those on one model of one list. One on another
  model, or opened before the list changed, has a server of its own beside it, on the same database, and each ends a minute after
  its last session does.

  A session on an endpoint stays on it (the owner's rule, 2026-12-27): its provider is the only one OpenCode has there, so OpenCode's
  tools that make pictures and videos, which run on its own service or another provider's, aren't offered, and no title, summary or
  subagent goes to one. What makes room in the conversation runs on the session's model, whichever the person's settings name for it:
  without one it could not run at all. What their settings can still put back is closed as the server starts (opencode-server.ts, stayOn).

  `of`: the endpoint as Settings has it, where `e` has a relay's address in place of its own: its service is read from that.
*/
export function endpointOptions(e: Endpoint, model: string, key: string | undefined, env: NodeJS.ProcessEnv, of: Endpoint = e): { env: NodeJS.ProcessEnv; model: string } {
  const named = [...new Set([...e.models, model])].filter(Boolean);
  const id = nameOf(e);
  // With no key given, the packages for Anthropic's and OpenAI's own protocols look for one in ANTHROPIC_API_KEY and OPENAI_API_KEY,
  // and would send the person's own to somebody else's address, so those two are always given one.
  const ref = key ? `{env:${KEY_VAR}}` : e.protocol === "chat" ? undefined : "none";
  const options = {
    baseURL: baseOf(e.url, e.protocol),
    ...(ref ? { apiKey: ref } : {}),
    ...(e.protocol === "anthropic" && key && bearerToo(e.url) ? { headers: { Authorization: `Bearer ${ref}` } } : {}),
  };
  const config = {
    provider: { [id]: { npm: PACKAGE[e.protocol], name: e.label, options, models: Object.fromEntries(named.map((m) => [m, modelEntry(of, m)])) } },
    model: `${id}/${model}`,
    enabled_providers: [id],
    agent: Object.fromEntries(["compaction", "summary"].map((name) => [name, { model: `${id}/${model}` }])),
    ...(named.some((m) => endpointLimit(e, m).context < SMALL_WINDOW) ? { compaction: { buffer: "15%" } } : {}),
  };
  const { [KEY_VAR]: _had, ...rest } = env;
  return { model: `${id}/${model}`, env: { ...rest, ...(key ? { [KEY_VAR]: key } : {}), OPENCODE_CONFIG_CONTENT: JSON.stringify(config) } };
}

/**
  A model as OpenCode's config declares it. A model OpenCode doesn't know from its catalogue is text
  only unless its modalities say otherwise (1.19.5: image is `modalities.input.includes("image")`,
  else false, and each picture becomes "ERROR: Cannot read image"); text is off too once input is
  given without it. So a model that takes pictures says so, and one that doesn't says text.
  Nor does it know how much such a model holds: with no limit it takes 200,000 tokens and answers of 32,000 (2.6.7), so it would
  compact a smaller one too late, and count the context meter against the wrong size (endpointLimit). `limit.output` is also what
  it asks the service for as the longest answer.
  And it takes no effort level for such a model but those declared as its `variants` (levelWords).
*/
export const modelEntry = (e: Endpoint, m: string) => {
  const sees = takesPictures(e, m);
  const variants = levelWords(e, m);
  return { name: m, attachment: sees, modalities: { input: sees ? ["text", "image"] : ["text"], output: ["text"] }, limit: endpointLimit(e, m), ...(variants ? { variants } : {}) };
};

/** A model as an endpoint's list has it. Most say nothing of whether it chats; one that says it doesn't is no use to an agent tool. Some say how much it holds (listedLimit). */
type Listed = { id?: string; name?: string; supports_chat?: boolean } & Record<string, unknown>;
/** Far more than any service lists, so nothing it does is cut: only a runaway answer is. */
const MOST_MODELS = 2000;
/**
  The models an endpoint lists, for picking when you add it or later: its /models in OpenAI's shape (and
  Anthropic's), less those it says can't chat (a picture or an embedding model). The key never follows a
  redirect elsewhere. What the list says of a model's size is kept (withFacts) for the endpoints at that address.
*/
export async function endpointModels(url: string, protocol: EndpointProtocol, key?: string): Promise<string[]> {
  const base = url.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]/i.test(base)) throw new Error("Give its address, starting https:// (or http:// for one on this Mac).");
  const go = isGo(base) && /\/inference\//.test(base);
  const at = go ? GO_MODELS : `${baseOf(url, protocol)}/models`;
  const auth = keyHeaders(base, protocol, key);
  let r: Response;
  try {
    r = await fetch(at, { headers: { ...(protocol === "anthropic" ? { "anthropic-version": "2023-06-01" } : {}), ...auth }, signal: AbortSignal.timeout(10000), redirect: "error" });
  } catch (e) {
    throw new Error(`${hostOf(base)} didn't answer: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!r.ok) throw new Error(`${hostOf(base)} answered ${r.status}${r.status === 401 || r.status === 403 ? ": check the key" : r.status === 404 ? ": it doesn't list its models, so type them" : ""}.`);
  const b = (await r.json().catch(() => ({}))) as { data?: Listed[]; models?: Listed[] };
  const list = [...(Array.isArray(b.data) ? b.data : []), ...(Array.isArray(b.models) ? b.models : [])].filter((m) => m && m.supports_chat !== false && !(go && m.type !== undefined && m.type !== "chat"));
  const said = new Map<string, ModelLimit>();
  for (const m of list.slice(0, MOST_MODELS)) {
    const limit = listedLimit(m);
    if (limit) said.set(String(m.id ?? m.name ?? ""), limit);
  }
  LISTED.set(baseOf(url, protocol), said);
  return [...new Set(list.map((m) => String(m.id ?? m.name ?? "")).filter(Boolean))].slice(0, MOST_MODELS);
}

/** What each address's list said of its models' sizes, the last time it was asked in this run. */
const LISTED = new Map<string, Map<string, ModelLimit>>();
/**
  An endpoint as it is kept: with the size its service's list says each of its models has and the effort levels OpenCode's catalogue
  says it takes (levelsSaid), or as they were kept before where neither was asked since (`was`, only while the address is the same).
  Whoever saves the endpoint need not know of them: Settings saves the models that were picked, and both were read here.
*/
export function withFacts(e: Endpoint, was?: Endpoint): Endpoint {
  const { limits: sizes, levels: efforts, ...rest } = e;
  const said = LISTED.get(baseOf(e.url, e.protocol));
  const same = was && was.protocol === e.protocol && baseOf(was.url, was.protocol) === baseOf(e.url, e.protocol) ? was : undefined;
  const of = <T>(fact: (m: string) => T | undefined) => Object.fromEntries(e.models.flatMap((m) => ((x) => (x ? [[m, x]] : []))(fact(m)))) as Record<string, T>;
  const limits = of((m) => said?.get(m) ?? sizes?.[m] ?? same?.limits?.[m]);
  const levels = of((m) => levelsSaid(e, m) ?? efforts?.[m] ?? same?.levels?.[m]);
  return { ...rest, ...(Object.keys(limits).length ? { limits } : {}), ...(Object.keys(levels).length ? { levels } : {}) };
}

/**
  A tool's detect, shared by everyone asking with the same environment while one is under way: each endpoint asked its tool
  again, some starts of it each, at the same moment as the app's own look. Only while it runs, so the next look (after an
  install, a sign-in) asks afresh.
*/
const detecting = new WeakMap<Provider, { env: NodeJS.ProcessEnv; said: Promise<ProviderInfo> }>();
export function detectOnce(p: Provider, env: NodeJS.ProcessEnv): Promise<ProviderInfo> {
  const now = detecting.get(p);
  if (now?.env === env) return now.said;
  const said: Promise<ProviderInfo> = p.detect(env).finally(() => void (detecting.get(p)?.said === said && detecting.delete(p)));
  detecting.set(p, { env, said });
  return said;
}

/** What an endpoint's refused key reads as: whose key, and where it is put right. Never the service's own words, which may quote part of the key, nor OpenCode's. */
export const refusedWords = (e: Endpoint, keyed: boolean) => (keyed ? `${e.label} refused its key. Check it in Settings, Agent tools.` : `Liner Code has no key for ${e.label} here. Add it again in Settings, Agent tools.`);
/**
  OpenCode's word that it hasn't a model, said so that it can be put right; undefined for any other error. The endpoint's own: the
  settings handed to it always name that, so it is the person's OpenCode settings that leave the provider out, with a list of the
  providers it may use, which no setting handed over adds to (2.6.7, "Model unavailable: liner_api_x/m-1" at every turn). Another
  provider's: one of their commands is set to run on it, and a session on an endpoint has that endpoint alone.
*/
function leftOut(e: Endpoint, message: string): string | undefined {
  const model = /^Model unavailable: ([^\s/]+\/\S*[^\s.])/.exec(message)?.[1];
  if (!model) return undefined;
  if (!model.startsWith(`${nameOf(e)}/`)) return `This session stays on ${e.label}, so ${model} isn't used here and nothing was sent to it.`;
  return `OpenCode can't use ${e.label} here. If your own OpenCode settings list the providers it may use (enabled_providers), add ${nameOf(e)} to them.`;
}
/**
  A session whose turns say a refused key as that (refusedWords). OpenCode passes on the service's own words ("The API key you
  provided is invalid."), which name neither the service nor the place its key is kept. An empty balance answered with the same
  status is no refused key, and goes on as it came, and a model its settings leave out says so (leftOut). `saying`: a turn's sink
  that says it so.
*/
const saying = (sink: TurnSink, words: () => string, e: Endpoint): TurnSink => ({ ...sink, error: (message, o) => (keyRefused(message, o?.status) ? sink.error(words(), { status: o?.status }) : sink.error(leftOut(e, message) ?? message, o)) });
export function keySaid(s: ProviderSession, words: () => string, e: Endpoint) {
  const turn = s.turn.bind(s);
  s.turn = async (text, sink, ...rest) => {
    try {
      await turn(text, saying(sink, words, e), ...rest);
    } catch (err) {
      throw err instanceof Error && err.constructor === Error && keyRefused(err.message) ? new Error(words()) : err;
    }
  };
}

/** The Liner Code Cli an endpoint's models run on. `here`: whether it is installed now. `reaches`: whether it can call this endpoint at all. `model`: a model of the endpoint's as it calls it. `openCode`: whether OpenCode is on this computer too. */
export type EndpointCli = { provider: Provider; here: () => boolean; reaches: (e: Endpoint) => boolean; model: (e: Endpoint, m: string) => string; openCode: () => boolean };
/** A conversation OpenCode kept, by the name it gives each. Liner Code Cli's are plain UUIDs. */
const openCodes = (resume: string | undefined) => Boolean(resume?.startsWith("ses_"));

/**
  The endpoint `e`, through `base` (OpenCode), or on `cli` where that is installed and can reach it: it starts in milliseconds where an
  OpenCode server takes hundreds of megabytes. With OpenCode here too, three kinds of session stay on it: a conversation it began, which
  only it has whole; a Liner Security scan, which only it keeps off the web and from agents of its own; and one with a connection at an
  address, which Liner Code Cli doesn't take. Without OpenCode they run on Liner Code Cli, and what is missing there is said (acp.ts). `key` is read when a session opens, so a key saved later counts.
  `via`, the voucher's: the engine's relay (promo.ts), which the tool is pointed at with the relay's key in place of `key`,
  so nothing the tool's agent can read holds the voucher. With no relay yet, no session opens rather than one with the voucher.
  `stuck`: whether a key is kept for it that couldn't be opened (desktop/src/keys.ts), so it has none until it is pasted again.
  `now`: the endpoint as Settings has it now, none once it was removed, for a session that was opened before it changed.
*/
export function endpointProvider(base: Provider, e: Endpoint, key: () => string | undefined, o: { via?: () => { url: string; key: string } | undefined; stuck?: () => boolean; now?: () => Endpoint | undefined; cli?: EndpointCli } = {}): Provider {
  const { via, stuck = () => false, now = () => e } = o;
  // The voucher's goes to the engine's relay, which only OpenCode is pointed at.
  const cli = o.cli && !via && o.cli.reaches(e) ? o.cli : undefined;
  const onCli = (x: Parameters<NonNullable<Provider["under"]>>[0] = {}) => (cli?.here() && !((openCodes(x.resume) || x.scan || x.connections?.some((c) => !c.stdio)) && cli.openCode()) ? cli : undefined);
  const id = `${ENDPOINT_TOOL[e.protocol]}.${e.id}` as ProviderId;
  // The voucher's model is Liner Code's promo, on the house within its limits: said so, not as an endpoint of yours.
  // A hosted model's long id ("accounts/fireworks/models/glm-5p3") is named as people know it; the id is what is sent.
  const names = hostedNames(e.models);
  const models = (): ModelInfo[] => e.models.map((m, i) => ({ id: m, label: isVoucher(e) ? "DeepSeek V4.1 Flash" : names[i], description: onCli() ? `${e.label}, on Liner Code Cli` : `${e.label}, through OpenCode`, ...(e.levels?.[m] ? { efforts: e.levels[m].map((id) => effortOf(id)) } : {}), ...(isVoucher(e) ? PROMO_MODEL : {}), ...(i === 0 ? { isDefault: true } : {}) }));
  return {
    id,
    async detect(env) {
      const on = onCli();
      // Neither is here: the one Liner Code installs by itself, with no terminal, is the one to get.
      const d = await detectOnce(on?.provider ?? base, env).then((said) => (on || said.available || !cli ? said : detectOnce(cli.provider, env)));
      const runs = on || (cli && !d.available) ? "liner-cli" : "opencode";
      const waits = through?.waits(e.id);
      const lost = !key() && (stuck() || Boolean(waits));
      // A key, or one on this Mac: ready. A hosted one with no key may need none (some are free); its first answer says.
      const keyed = Boolean(key()) || (local(e.url) && !lost);
      return {
        ...d,
        id,
        label: e.label,
        account: undefined,
        endpoint: hostOf(e.url),
        through: runs,
        login: "",
        signedIn: keyed ? true : lost ? false : undefined,
        models: models(),
        supports: { ...d.supports, effort: Object.values(e.levels ?? {}).some((l) => l.length > 0) },
        modelsFrom: "builtin",
        modelsAt: undefined,
        // Its install is OpenCode's own, from the detect above, so its page offers it.
        detail: !d.available ? (runs === "liner-cli" ? "Needs Liner Code Cli, which runs API models" : `Needs OpenCode, which runs API models${d.install || !d.detail ? "" : `: ${d.detail}`}`) : waits ? waits : lost ? "Its key couldn't be opened after an update. Paste it again." : runs === "liner-cli" ? `${hostOf(e.url)}, on Liner Code Cli${keyed ? "" : ", with no key"}` : `${hostOf(e.url)}, through OpenCode${keyed ? "" : ", with no key"}`,
      };
    },
    under: (x) => onCli(x)?.provider.id ?? base.id,
    commands: async (env, cwd) => (await (onCli()?.provider ?? base).commands?.(env, cwd)) ?? { commands: [], skills: [] },
    toolWait: (env) => (onCli()?.provider ?? base).toolWait?.(env) ?? null,
    // OpenCode Go added as an endpoint shows its plan's windows, read with the endpoint's key; the
    // voucher's, its five hours and its week, come from Liner Code's site with the voucher.
    ...((isGo(e.url) || isVoucher(e)) && {
      async limits() {
        // Through a relay the key isn't here to ask with.
        const k = through?.at(e.id) ? undefined : key();
        const windows = k ? await goUsage([k], isVoucher(e) ? `${VOUCHER.url}/usage` : undefined) : null;
        return windows && { plan: isVoucher(e) ? "Promo" : "Go", windows };
      },
    }),
    // As the tool it runs through: the endpoint's model and key change neither what that tool starts nor where it's found.
    warms: (env) => (onCli()?.provider ?? base).warms?.(env) ?? false,
    open: (o: OpenOptions) => {
      const model = o.model && o.model !== "default" ? o.model : (e.models[0] ?? "");
      const on = onCli(o);
      if (on) {
        // A conversation of OpenCode's that isn't here any more begins again on it, with what was said told as text: an id it
        // hasn't is one it can't load (ResumeFailed).
        const holds = endpointLimit(e, model).context;
        // Where a conversation is made room in is where OpenCode would, so the sizes Settings offers and shows hold on either.
        const at = (said?: number) => compactsFrom("opencode", said ?? opencodeAt(holds), holds);
        const s = on.provider.open({ ...o, provider: id, model: on.model(e, model), subagents: undefined, compactAt: at(o.compactAt) });
        const update = s.update?.bind(s);
        s.update = async (u) => (u.model === o.model && update ? update({ ...u, model: on.model(e, model), compactAt: at(u.compactAt) }) : false);
        return s;
      }
      const relay = via?.();
      if (via && !relay) throw new Error("Liner Code's engine isn't ready to run the promo yet. Try again in a moment.");
      const had = relay?.key ?? key();
      const x = endpointOptions({ ...e, url: relay?.url ?? callsAt(e) }, model, had, o.env, e);
      const words = () => refusedWords(e, Boolean(had));
      // A turn it begins by itself says it the same.
      const wake = o.wake && !relay ? (w: WakeTurn) => o.wake!({ ...w, run: (sink, signal) => w.run(saying(sink, words, e), signal) }) : o.wake;
      const s = base.open({ ...o, provider: id, env: x.env, model: x.model, subagents: undefined, ...(wake ? { wake } : {}) });
      if (!relay) keySaid(s, words, e);
      // OpenCode's server was started with the key and the address there were then: with another of either, the session opens again on
      // a new one before its next turn, resuming. So a key pasted after a refusal reaches the very chat that was refused.
      const stale = s.outdated?.bind(s);
      const at = (x: Endpoint | undefined) => x && `${x.protocol} ${baseOf(x.url, x.protocol)}`;
      if (!relay) s.outdated = () => stale?.() || (key() !== had || at(now()) !== at(e) ? "endpoint" : false);
      // Another model reopens the session: OpenCode knows it by a name of its own, from the settings it was opened with. Effort and access change in place.
      const update = s.update?.bind(s);
      s.update = async (u) => (u.model === o.model && update ? update({ ...u, model: x.model }) : false);
      return s;
    },
  };
}
