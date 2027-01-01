/*
  What the Mac lets a computer run models with, made ready for the OpenCode there: OpenCode Go and the person's API endpoints, each called
  through the key relay (relay.ts), so nothing an agent can read holds a real key. For both engines a computer may run: Liner headless's
  for its sessions (daemon.ts), and a server's own for its bots. So nothing here knows whose it is: the environment OpenCode is given, the
  runners' folder, the relay, the keys and the file to remember by are handed in.
*/
import { mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { GO_KEY, type ComputerTool } from "../../../contracts/src/computers.ts";
import { ENDPOINT_TOOL, endpointKey, hostedNames, LINER_CLI_PROVIDER, type Endpoint } from "../../../contracts/src/index.ts";
import { run } from "../exec.ts";
import { onThisComputer } from "../offline.ts";
import { cliModel, cliReaches, LINER_CLI_LABEL } from "../providers/liner-cli-own.ts";
import { GO_USAGE, heldKey } from "../providers/opencode-go.ts";
import { readJson, writeJson } from "./home.ts";
import { GO_API, GO_PATH, refuses, type KeyRelay } from "./relay.ts";
import { opencodeAuth, opencodeDirs, runnerFor, type RunnerState } from "./runners.ts";

/** Points OpenCode at folders of its own under `dir` (the runners' folder) in `env`: its database, sign-ins and caches. Its config stays the person's. */
export function ownFolders(env: NodeJS.ProcessEnv, dir: string) {
  for (const [k, at] of Object.entries(opencodeDirs(dir))) {
    mkdirSync(at, { recursive: true, mode: 0o700 });
    env[k] = at;
  }
}

/**
  Go through the relay: OpenCode's own `opencode-go` provider is pointed at it (OPENCODE_CONFIG_CONTENT in `env`, options.baseURL, over the
  person's own settings there) and its sign-in, auth.json (0600) in OpenCode's data folder under `dir`, holds the relay's token, never the
  real key. Both go once there is no key.
  The token is the one OpenCode already holds, when it holds one of Liner's: OpenCode 2 copies auth.json into its database when it makes it
  and reads the file no more, so a new token each start left it sending the old one, and Go answered "Unauthorized" from the second start
  on. An OpenCode whose database came before Go holds no sign-in at all and never reads the file, so the token is in its settings too
  (options.apiKey), where it looks then.
*/
export function goInto(o: { env: NodeJS.ProcessEnv; dir: string; relay: KeyRelay; /** Where Go's API is, for tests. */ api?: string }) {
  const { env, relay } = o;
  /** The person's own OPENCODE_CONFIG_CONTENT, if any, which Go's setting goes on top of. */
  const own = env.OPENCODE_CONFIG_CONTENT;
  const file = opencodeAuth(o.dir);
  const ownToken = (v: unknown) => (typeof v === "string" && /^[0-9a-f]{48}$/.test(v) ? v : undefined);
  return {
    /** Go with this key, or none. The token OpenCode is given for it, for whoever hides secrets. */
    set(key: string | undefined): string | undefined {
      if (!key) {
        relay.drop(GO_PATH);
        rmSync(file, { force: true });
        if (own === undefined) delete env.OPENCODE_CONFIG_CONTENT;
        else env.OPENCODE_CONFIG_CONTENT = own;
        return undefined;
      }
      let base: Record<string, unknown> = {};
      try {
        base = own ? (JSON.parse(own) as Record<string, unknown>) : {};
      } catch {
        // not JSON: OpenCode wouldn't read it either
      }
      const db = env.OPENCODE_DB ?? "opencode.db";
      const held = ownToken(db === ":memory:" ? undefined : heldKey(resolve(dirname(file), db), GO_KEY)) ?? ownToken(readJson<Record<string, { key?: unknown }>>(file)?.[GO_KEY]?.key);
      const g = relay.set(GO_PATH, o.api ?? GO_API, key, held);
      writeJson(file, { [GO_KEY]: { type: "api", key: g.token } });
      const provider = (base.provider ?? {}) as Record<string, Record<string, unknown>>;
      const go = provider[GO_KEY] ?? {};
      env.OPENCODE_CONFIG_CONTENT = JSON.stringify({ ...base, provider: { ...provider, [GO_KEY]: { ...go, options: { ...((go.options as Record<string, unknown>) ?? {}), baseURL: g.url, apiKey: g.token } } } });
      return g.token;
    },
    /** Asks the OpenCode at `path` which Go models it has with the key: none means it can't use Go. */
    async models(path: string): Promise<{ models: string[]; error?: string }> {
      // --standalone: a server of its own for this one ask. Without it OpenCode 2 starts its background service, which stays
      // running after, on a port another OpenCode's service may hold.
      const r = await run(path, ["models", "--standalone"], { env, timeout: 60_000 });
      const models = r.stdout.split("\n").map((l) => l.trim()).filter((l) => l.startsWith(`${GO_KEY}/`)).map((l) => l.slice(GO_KEY.length + 1));
      return { models, ...(r.code === 0 ? {} : { error: r.stderr.trim().split("\n").at(-1)?.slice(0, 200) || `opencode models ended with ${r.code}` }) };
    },
  };
}

/**
  The endpoints as the engine is given them (settings.save): each with a key pointed at the relay, its token in `held` (runtime.keys) in place
  of the key. One with no key (one on this computer, a free one) goes as it is: there's nothing to keep from the agents. What isn't among them
  loses its token and its place in the relay; Go's stays while `go`. `keys` are the real ones, by endpointKey.
*/
export function relayed(o: { endpoints: Endpoint[]; keys: ReadonlyMap<string, string>; relay: KeyRelay; held: Map<string, string>; go: boolean; /** Each token given out, for whoever hides secrets. */ secret?: (token: string) => void }): Endpoint[] {
  const out = o.endpoints.map((e) => {
    const real = o.keys.get(endpointKey(e.id));
    if (!real) {
      o.held.delete(endpointKey(e.id));
      return e;
    }
    // The relay's address comes in place of the whole of it: OpenCode adds /v1 to either in Anthropic's protocol (endpoint.ts baseOf), so one saved with it is given on without.
    const r = o.relay.set(e.id, e.protocol === "anthropic" ? e.url.trim().replace(/\/v1\/*$/i, "") : e.url, real);
    o.secret?.(r.token);
    o.held.set(endpointKey(e.id), r.token);
    return { ...e, url: r.url };
  });
  o.relay.keepOnly([...out.map((e) => e.id), ...(o.go ? [GO_PATH] : [])]);
  for (const k of [...o.held.keys()]) if (k.startsWith("endpoint.") && !out.some((e) => endpointKey(e.id) === k)) o.held.delete(k);
  return out;
}

/**
  The keys the services turned away (KeyRelay.turnedAway), kept in `file` across a restart, hashed: an expired key stays expired, and each
  start would otherwise begin with a session that fails on it. `changed` is told as one is turned away, or taken after all.
*/
export function keepRefusals(relay: KeyRelay, file: string, changed: () => void = () => {}) {
  const had = readJson<Record<string, { key?: unknown; at?: unknown }>>(file);
  for (const [name, r] of Object.entries(had && typeof had === "object" ? had : {})) if (typeof r?.key === "string" && typeof r.at === "number") relay.turnedAway.set(name, { key: r.key, at: r.at });
  relay.onTurn = () => {
    try {
      writeJson(file, Object.fromEntries(relay.turnedAway));
    } catch (e) {
      console.error("[relay]", e instanceof Error ? e.message : e);
    }
    changed();
  };
}

/** The endpoint's models by the names a session's agent has. */
export const endpointModelsOf = (e: Endpoint): ComputerTool["models"] => {
  const names = hostedNames(e.models);
  return e.models.map((m, i) => ({ ref: `${ENDPOINT_TOOL[e.protocol]}.${e.id}:${m}`, label: names[i] }));
};

/** The same models as Liner Code Cli names them: of each endpoint but the Mac's own ("localhost"), which nothing says is on another computer. */
export const cliModelsOf = (endpoints: readonly Endpoint[]): ComputerTool["models"] =>
  endpoints.flatMap((e) => (onThisComputer(e.url) || !cliReaches(e) ? [] : ((names) => e.models.map((m, i) => ({ ref: `${LINER_CLI_PROVIDER}:${cliModel(e, m)}`, label: names[i] })))(hostedNames(e.models))));

/**
  What this computer can run on the person's keys (ComputerTool): Go when it is on, then each endpoint in its order, both through OpenCode,
  then Liner Code Cli when that is on, on the same endpoints. Each with why it runs nothing now. `states` are the runners' (Runners.states). A refusal says no more than that: a service's own words may quote the key.
*/
export function apiTools(o: {
  endpoints: Endpoint[];
  relay: Pick<KeyRelay, "refused" | "doubted">;
  states: ReadonlyMap<string, RunnerState>;
  /** Liner Code Cli is to be here. */
  cli?: boolean;
  /** Go, when it is on: whether there is a key, what `goInto().models` said (unset: not asked yet), OpenCode's own list of models for their order and names, and the one to put first. */
  go?: { key: boolean; said?: { models: string[]; error?: string }; listed?: { id: string; label: string }[]; first?: string };
}): ComputerTool[] {
  const stands = (id: string): Pick<ComputerTool, "why" | "detail"> => {
    const s = o.states.get(id);
    return s?.state === "ready" ? {} : s?.state === "failed" ? { why: "failed", detail: s.error } : { why: "fetching" };
  };
  const out: ComputerTool[] = [];
  if (o.go) {
    const { key, said, first } = o.go;
    const of = (id: string) => `${GO_KEY}/${id}`;
    const listed = (o.go.listed ?? []).filter((m) => m.id.startsWith(`${GO_KEY}/`));
    const place = (id: string) => (id === first ? -1 : ((i) => (i < 0 ? listed.length : i))(listed.findIndex((m) => m.id === of(id))));
    const ids = [...(said?.models ?? [])].sort((a, b) => place(a) - place(b));
    const names = hostedNames(ids);
    const stood = stands("opencode");
    const why: Pick<ComputerTool, "why" | "detail"> = !key
      ? { why: "no-key" }
      : stood.why
        ? stood
        : !said
          ? { why: "fetching" }
          : !ids.length
            ? { why: "failed", detail: `This OpenCode lists none of Go's models${said.error ? ` (${said.error})` : ""}.` }
            : o.relay.refused(GO_PATH)
              ? { why: "refused" }
              : {};
    out.push({ id: GO_KEY, kind: "go", label: "OpenCode Go", models: ids.map((id, i) => ({ ref: `opencode:${of(id)}`, label: listed.find((m) => m.id === of(id))?.label ?? names[i] })), ...why, ...(!why.why && o.relay.doubted(GO_PATH) ? { doubt: true as const } : {}) });
  }
  for (const e of o.endpoints) {
    const s = stands(runnerFor(e.protocol));
    out.push({ id: e.id, kind: "endpoint", label: e.label, models: endpointModelsOf(e), ...(s.why ? s : o.relay.refused(e.id) ? { why: "refused" as const } : o.relay.doubted(e.id) ? { doubt: true as const } : {}) });
  }
  if (o.cli) {
    // `endpoints` are the ones it was given, by their own address: an endpoint whose key was turned away is left out while another works.
    const taken = o.endpoints.filter((e) => !o.relay.refused(e.id));
    const models = cliModelsOf(taken);
    const s = stands("liner-cli");
    out.push({ id: LINER_CLI_PROVIDER, kind: "cli", label: LINER_CLI_LABEL, models: models.length ? models : cliModelsOf(o.endpoints), ...(s.why === "failed" ? s : models.length ? s : { why: cliModelsOf(o.endpoints).length ? ("refused" as const) : ("no-key" as const) }) });
  }
  return out;
}

/** Those of the endpoints whose address is the Mac's own ("localhost"): sent to another computer it means that one. */
const macs = (endpoints: readonly Pick<Endpoint, "id" | "url">[]) => new Set(endpoints.filter((e) => onThisComputer(e.url)).map((e) => e.id));
/** On a computer that isn't the person's Mac nothing says that such an endpoint answers, though it may: a model server of its own at that address. */
export const awayFrom = (endpoints: readonly Pick<Endpoint, "id" | "url">[], tools: ComputerTool[]): ComputerTool[] => ((own) => tools.map((t) => (own.has(t.id) && !t.why ? { ...t, doubt: true as const } : t)))(macs(endpoints));
/** The tools a session may turn to with nothing picked: not such an endpoint, not even where there is nothing else. */
export const unasked = (tools: ComputerTool[], endpoints: readonly Pick<Endpoint, "id" | "url">[]): ComputerTool[] => ((own) => tools.filter((t) => !own.has(t.id)))(macs(endpoints));

const runs = (t: ComputerTool) => !t.why && t.models.length > 0;
const onKey = (t: ComputerTool) => t.kind !== "signin";
/**
  What nothing picked waits for: a tool that runs on a key and is still being got ready ("fetching"), while none that does works yet; else
  Claude Code or Codex being looked at, while neither runs.
*/
export function comesYet(tools: ComputerTool[]): ComputerTool | undefined {
  if (tools.some((t) => onKey(t) && runs(t) && !t.doubt)) return undefined;
  const key = tools.find((t) => onKey(t) && t.why === "fetching");
  return key ?? (tools.some((t) => !onKey(t) && runs(t)) ? undefined : tools.find((t) => t.why === "fetching"));
}
/**
  What runs when nothing is picked, in the list's order. First one that runs on a key and works; none while another of them is still being got
  ready (comesYet), so the person's own sign-in is never spent with nobody asked. Where no key works, Claude Code or Codex; then a key last
  known to be turned away, a day ago or lately, as there is nothing else.
*/
export function firstTool(tools: ComputerTool[]): ComputerTool | undefined {
  const keyed = tools.filter(onKey);
  if (comesYet(tools)) return undefined;
  return keyed.find((t) => runs(t) && !t.doubt) ?? tools.find((t) => !onKey(t) && runs(t)) ?? keyed.find(runs) ?? keyed.find((t) => t.why === "refused" && t.models.length);
}

/**
  Whether opencode.ai takes a Go key, asked of its usage address: false only when its answer says that the key is bad (relay.ts refuses).
  Anything else that goes wrong is a throw, as it says nothing of the key: no network, a filter's own 403, a service that is down.
*/
export async function goTaken(key: string, at = GO_USAGE): Promise<boolean> {
  const r = await fetch(at, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000), redirect: "error" });
  const said = await r.text().catch(() => undefined);
  if (r.ok) return true;
  if (said !== undefined && refuses(r.status, said)) return false;
  throw new Error(`opencode.ai answered ${r.status}, which says nothing of the key.`);
}
