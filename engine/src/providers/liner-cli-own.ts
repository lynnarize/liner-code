/*
  Liner Code Cli as a tool of Liner Code's own: installed by a press in Settings, or on a computer of the person's, with no terminal, and
  run on the API endpoints they added. The program is the one Liner Code fetched itself (headless/runners.ts, "liner-cli"), never one on
  PATH: a `liner-code` the person installed has keys, settings and conversations of its own in ~/.liner-code-cli, and is added as an agent
  (added.ts) as before. This one keeps its settings and conversations in a folder of its own under Liner Code's.

  An endpoint is a service in its settings, by the endpoint's id, and a model is "<endpoint's id>/<the model>", which is also what it calls
  it over ACP. The settings name a variable for each key and hold none, and only the key of the endpoint a session runs on is in its
  process: with another endpoint's model picked, it is opened again. On a server of the person's the address is the key relay's, and
  the key its token (endpoint.ts callsAt).
*/
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { effortOf } from "./models.ts";
import { endpointLimit, hostedNames, LINER_CLI_PROVIDER, type Endpoint, type ModelInfo } from "../../../contracts/src/index.ts";
import { onThisComputer } from "../offline.ts";
import { acpProvider } from "./acp.ts";
import { baseOf, bearerToo, callsAt, endpointWaits, keySaid, refusedWords } from "./endpoint.ts";
import { isGo } from "./opencode-go.ts";
import { KEY_VAR, type Provider } from "./types.ts";

export const LINER_CLI_LABEL = "Liner Code Cli";
/** The folder in Liner Code's home that has its settings and conversations. */
export const cliHome = (home: string) => join(home, "liner-cli");

/** The variable an endpoint's key is in: one each, so that no service is ever sent another's. */
const keyVar = (e: Pick<Endpoint, "id">) => `${KEY_VAR}_${e.id.replace(/[^a-zA-Z0-9]/g, "_").toUpperCase()}`;
/** Whether it can call the endpoint: it speaks plain http only to its own computer, and its models are named by the id, up to the first slash. */
export const cliReaches = (e: Pick<Endpoint, "id" | "url">) => !e.id.includes("/") && (/^https:\/\//i.test(e.url.trim()) || onThisComputer(e.url));
/** An endpoint's model as Liner Code Cli names it, and the two parts of such a name. */
export const cliModel = (e: Pick<Endpoint, "id">, m: string) => `${e.id}/${m}`;
export function ofCliModel(model: string | undefined): { endpoint: string; model: string } | undefined {
  const i = model?.indexOf("/") ?? -1;
  return i > 0 ? { endpoint: model!.slice(0, i), model: model!.slice(i + 1) } : undefined;
}
/** The first of its endpoint's models a session with none picked runs on. */
const firstOf = (es: readonly Endpoint[]) => es.flatMap((e) => e.models.map((m) => cliModel(e, m)))[0];

const FORMAT = { anthropic: "claude", responses: "responses", chat: "chat" } as const;
/** The most its own setting lets a conversation grow to before it is shortened, and the least it takes. */
const COMPACT = { usual: 150_000, least: 10_000 };

/** Its settings.json: each endpoint as a service of its own. `at`: where an endpoint's calls go from here. */
export function cliSettings(endpoints: readonly Endpoint[], keyed: (e: Endpoint) => boolean, at: (e: Endpoint) => string = (e) => e.url): string {
  const providers = Object.fromEntries(
    endpoints.map((e) => {
      const url = baseOf(at(e), e.protocol);
      return [
        e.id,
        {
          format: FORMAT[e.protocol],
          // It adds /v1 itself in Anthropic's protocol. Where it asks for caching it doesn't say which conversation it is, which Go needs (relay.ts).
          url: e.protocol === "anthropic" ? url.replace(/\/v1$/i, "") : url,
          ...(keyed(e) ? { key_name: keyVar(e) } : {}),
          ...(e.protocol === "anthropic" ? { key_header: bearerToo(at(e)) ? "authorization" : "x-api-key", caching: !bearerToo(e.url) || (!isGo(e.url) && e.models.some((m) => /claude/i.test(m))) } : {}),
          models: e.models,
          // The roomiest of them: a smaller one has its conversations shortened sooner (compactFor).
          context: Math.max(...e.models.map((m) => endpointLimit(e, m).context)),
        },
      ];
    }),
  );
  // Its web search sends the words searched for to a service of its own choice, without asking: off, since nobody here was told of it.
  return `${JSON.stringify({ ask: true, search: "off", providers }, null, 2)}\n`;
}
/** Where a conversation on this model is shortened: at three quarters of what it holds, or where it was said to, with room left for an answer. */
const compactFor = (e: Endpoint, m: string, said: number | undefined) => ((holds) => Math.max(COMPACT.least, said ? Math.min(said, holds - Math.min(16_000, Math.floor(holds * 0.15))) : Math.min(COMPACT.usual, Math.floor(holds * 0.75))))(endpointLimit(e, m).context);

/**
  `endpoints` and `key` are read anew each time, so one saved later counts. `home`: Liner Code's own. `unlisted`: it offers no models
  under its own name, where the endpoints themselves run on it (endpoint.ts), or each would be in the picker twice. `lend`: an address
  and a token in place of an endpoint's own and its key, so that no command an agent runs can read the key (own-cli.ts).
*/
export function linerCliProvider(o: { home: string; endpoints: () => readonly Endpoint[]; key: (id: string) => string | undefined; unlisted?: boolean; lend?: (id: string, url: string, key: string) => { url: string; token: string } | undefined }): Provider {
  /** Where an endpoint's calls go from here, and what it shows there. */
  const given = (e: Endpoint): { url: string; key?: string } => {
    const key = o.key(e.id);
    const url = callsAt(e);
    const lent = key && url === e.url ? o.lend?.(e.id, url, key) : undefined;
    return lent ? { url: lent.url, key: lent.token } : { url, key };
  };
  const reached = () => o.endpoints().filter((e) => e.models.length && cliReaches(e));
  const acp = (args: string[] = []) => acpProvider(LINER_CLI_PROVIDER, { label: LINER_CLI_LABEL, cmd: ["liner-cli", "acp", ...args], login: "", chats: true, detail: "On your API endpoints" });
  const base = acp();
  const models = (): ModelInfo[] =>
    reached().flatMap((e) => ((names) => e.models.map((m, i): ModelInfo => ({ id: cliModel(e, m), label: names[i], description: e.label, ...(e.levels?.[m] ? { efforts: e.levels[m].map((id) => effortOf(id)) } : {}) })))(hostedNames(e.models))).map((m, i) => (i ? m : { ...m, isDefault: true }));
  /** The environment it runs in, its settings written first: `run` is the endpoint whose key goes with it. */
  const envOf = (env: NodeJS.ProcessEnv, run?: Endpoint): NodeJS.ProcessEnv => {
    const dir = cliHome(o.home);
    const file = join(dir, "settings.json");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const all = reached().map((e) => (e.id === run?.id ? run : e));
    if (run && !all.includes(run)) all.push(run);
    // Whole or not at all: a session started at the same moment reads it too.
    writeFileSync(`${file}.${process.pid}`, cliSettings(all, (e) => Boolean(o.key(e.id)), (e) => (endpointWaits(e.id) ? e.url : given(e).url)), { mode: 0o600 });
    renameSync(`${file}.${process.pid}`, file);
    const key = run && given(run).key;
    return { ...env, LINER_CODE_CLI_HOME: dir, ...(run && key ? { [keyVar(run)]: key } : {}) };
  };
  /** The endpoint a model is of, with the model among its own even where it was taken out of the list since. */
  const runOf = (model: string | undefined) => {
    const picked = ofCliModel(model && model !== "default" ? model : firstOf(reached()));
    const e = picked && o.endpoints().find((x) => x.id === picked.endpoint);
    if (!e) throw new Error(picked ? "The API endpoint this session ran on isn't in Settings any more. Pick another model." : `${LINER_CLI_LABEL} runs on your API endpoints. Add one in Settings, Agent tools, first.`);
    if (!cliReaches(e)) throw new Error(`${LINER_CLI_LABEL} can't reach ${e.label}: its address isn't https.`);
    return { model: picked.model, e: e.models.includes(picked.model) ? e : { ...e, models: [...e.models, picked.model] } };
  };
  return {
    ...base,
    id: LINER_CLI_PROVIDER,
    async detect(env) {
      const d = await base.detect(env);
      const list = d.available && !o.unlisted ? models() : [];
      const effort = list.some((m) => m.efforts?.length);
      return { ...d, login: "", models: list, supports: { ...d.supports, effort }, ...(d.available && !reached().length ? { detail: "It has no model yet: add one from an API key." } : {}) };
    },
    // Its models are the endpoints', which are known here: nothing is started to ask.
    models: undefined,
    commands: async (env, cwd) => {
      const first = reached()[0];
      return first ? base.commands!(envOf(env, first), cwd) : { commands: [], skills: [] };
    },
    // Read from its own conversations, which takes no endpoint and no key.
    agentChat: (env, dir, taskId, from) => base.agentChat!({ ...env, LINER_CODE_CLI_HOME: cliHome(o.home) }, dir, taskId, from),
    open: (x) => {
      const { e, model } = runOf(x.model);
      // Where its key is still to come from the person's Mac, this says so.
      const at = callsAt(e);
      const had = o.key(e.id);
      const name = cliModel(e, model);
      const s = acp(["--compact-at", String(compactFor(e, model, x.compactAt))]).open({ ...x, model: name, env: envOf(x.env, e) });
      keySaid(s, () => refusedWords(e, Boolean(had)), e);
      // It was started with the key and the address there were then: with another of either, it is opened again before its next turn.
      const stale = s.outdated?.bind(s);
      s.outdated = () => {
        const now = o.endpoints().find((y) => y.id === e.id);
        return stale?.() || (o.key(e.id) !== had || !now || now.protocol !== e.protocol || callsAt(now) !== at ? "endpoint" : false);
      };
      // Another model, or another place to compact, opens it again (acp.ts update): the first may need another endpoint's key.
      const update = s.update?.bind(s);
      s.update = async (u) => (update ? update({ ...u, model: u.model && u.model !== "default" ? u.model : firstOf(reached()) }) : false);
      return s;
    },
  };
}
