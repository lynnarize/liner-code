/*
  Liner headless's daemon: the engine's core on a computer with no screen, driven by the `liner` CLI and reporting to a Mac.

  It wires only what sessions need: the Store (in its own home), a Runtime with no Liner Code tools inside sessions, the api
  as the tests make it, and the engine's server on 127.0.0.1 with a token of its own, for the CLI alone. None of Liner
  Design, Liner Security, add-ons, routines, terminals, launch.json servers, the tunnel or Liner MCP starts here, and nothing
  offers Teamwork, Swarm or a sidekick. Sessions start at Asks first, and an agent's ask waits for the Mac's answer (the
  reporter brings it), or the bot's when the Mac lets it answer.

  Endpoints and their keys come from the Mac's config. It's kept in config.json, and the keys in keys.json (0600, not
  encrypted) unless the Mac says not to keep them, so the daemon starts and works from the last config while the Mac is shut
  down or unreachable, asking it again in the background. Sessions start at the access the Mac set (Asks first unless it
  said more); `liner run --access` may lower that, never raise it. The runners they need are fetched as they're turned on (runners.ts). How many
  agents work at once is set from free memory at start (facts.ts maxAgentsFor). It runs until `liner quit`, a signal, or the
  Mac's forget, and doesn't stop when the terminal that started it closes.
*/
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { freemem } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { ComputerConfig, ComputerFacts } from "../../../contracts/src/computers.ts";
import { ACCESS, ACCESS_NAMES, CodedError, ENDPOINT_TOOL, rpcErrorCode, type Access, type Endpoint, type Thread } from "../../../contracts/src/index.ts";
import { createApi } from "../api.ts";
import { PATCH } from "../checkpoints.ts";
import { run } from "../exec.ts";
import { sessionJson } from "../export.ts";
import { providers, Runtime } from "../runtime.ts";
import { heldKey } from "../providers/opencode-go.ts";
import type { Provider } from "../providers/types.ts";
import { startServer } from "../server.ts";
import { holdHome, Store, uid } from "../store.ts";
import { VERSION } from "../version.ts";
import { Door, DoorError } from "./door.ts";
import { factsOf, maxAgentsFor } from "./facts.ts";
import { prepareRepo } from "./repo.ts";
import { filesOf, forgetPairing, homeOf, privateHome, readJson, readPairing, writeJson, type Pairing } from "./home.ts";
import { nearest } from "./nearest.ts";
import { backoff, Reporter, threadOf } from "./reporter.ts";
import { opencodeAuth, opencodeDirs, runnerFor, Runners, type MajorOf, type Npm, type RunnerId, type Warm } from "./runners.ts";
import { GO_KEY } from "../../../contracts/src/computers.ts";
import { endpointKey } from "../../../contracts/src/index.ts";
import { Jobs, type JobStart } from "./jobs.ts";
import { Redactor } from "./redact.ts";
import { GO_API, GO_PATH, KeyRelay } from "./relay.ts";

/** The engine's own methods the local server passes on: only ones that read, or stop. */
export const PASSED = new Set(["thread.stop", "state.get"]);
/** The tools as the engine has them, before headless narrows them to the ones its endpoints need. */
const ALL_TOOLS: Record<string, Provider> = Object.fromEntries(Object.entries(providers).filter(([id]) => !id.includes(".")));
/** Narrows the engine's tools to these, putting back any it needs again. Endpoints ("<tool>.<id>") are syncProviders' to keep. */
export function onlyTools(ids: string[]) {
  const table = providers as Record<string, Provider>;
  for (const id of Object.keys(table)) if (!id.includes(".") && !ids.includes(id)) delete table[id];
  for (const id of ids) if (!table[id] && ALL_TOOLS[id]) table[id] = ALL_TOOLS[id];
}
/** The runners a config's endpoints need. */
export const runnersFor = (c?: { endpoints: Endpoint[] }): RunnerId[] => [...new Set((c?.endpoints ?? []).map((e) => runnerFor(e.protocol)).filter((r): r is RunnerId => r !== null))];

/** How long a running turn may show nothing before the daemon stops it (`liner start --stall-minutes`). */
export const STALL_MS = 10 * 60_000;
/** acp.ts's words when OpenCode didn't take the model it was handed and runs on its own default: the model is group 1. */
export const SWITCH_FAILED = /\bdidn't switch to (\S+?); it runs on its own default\b/;

/** A session's status that holds an agent's process: counted against the limit. */
const BUSY = new Set<Thread["status"]>(["running", "waiting"]);
/** Teamwork and Swarm, which a message can switch on (api.ts thread.send): off here. */
const TEAMS = /^\s*\/(teamwork|swarm)\b/i;

/** The config as kept in config.json: the Mac's, without its keys, with when it came. */
export type Kept = Omit<ComputerConfig, "keys"> & { at: number };
/**
  A config read from the Mac or from config.json, checked field by field. Keys are kept unless the Mac says not to (it says
  keep by default); an access that isn't one is Asks first.
*/
export function keptConfig(c: unknown): Kept | undefined {
  if (!c || typeof c !== "object") return undefined;
  const x = c as Partial<Kept>;
  return {
    name: typeof x.name === "string" ? x.name : "",
    endpoints: Array.isArray(x.endpoints) ? x.endpoints.filter((e) => e && typeof e.id === "string" && typeof e.url === "string") : [],
    botAnswers: x.botAnswers === true,
    keepKeys: x.keepKeys !== false,
    access: ACCESS.includes(x.access as Access) ? (x.access as Access) : "ask",
    opencodeGo: x.opencodeGo === true,
    version: typeof x.version === "string" ? x.version : "",
    ...(typeof x.packageSha256 === "string" && /^[0-9a-f]{64}$/.test(x.packageSha256) ? { packageSha256: x.packageSha256 } : {}),
    at: typeof x.at === "number" ? x.at : 0,
  };
}

export type DaemonOptions = {
  home: string;
  /** The environment its tools run with; LINER_BIN_<TOOL> is set on it as runners become ready. */
  env: NodeJS.ProcessEnv;
  npm?: Npm;
  /** A fetched OpenCode's first start, and how a tool's version is read, for tests. */
  warm?: Warm;
  major?: MajorOf;
  fetch?: typeof fetch;
  /** Free memory at start, for tests. */
  freemem?: number;
  /** Shorter waits for the reporter, for tests. */
  waits?: ConstructorParameters<typeof Reporter>[0]["waits"];
  /** Where OpenCode Go's API is (GO_API), for tests. */
  goApi?: string;
  /** A turn with nothing new (no item, text or status) for this long is stopped; 0 never. STALL_MS when unset. */
  stallMs?: number;
  /** The clock the stall guard reads, for tests. */
  now?: () => number;
};

export type Daemon = { jobs: Jobs; redactor: Redactor; relay: KeyRelay; /** The engine's keys (runtime.keys): relay tokens only, never a real key. */ keys: Map<string, string>; port: number; token: string; maxAgents: number; quit: () => Promise<void>; done: Promise<void>; store: Store; reporter: Reporter; runners: Runners };

export async function startDaemon(o: DaemonOptions): Promise<Daemon> {
  const { home, env } = o;
  const files = filesOf(home);
  // The home is 0700, so nothing in it is anyone else's to read, and the files with a key are written 0600 besides. No umask of
  // the daemon's own: its agents would inherit it, and a project's files would come out readable by their owner alone.
  privateHome(home);
  let pairing: Pairing | undefined = readPairing(home);
  if (!pairing) throw new CodedError("UNAVAILABLE", "This computer isn't paired with a Mac. Run: liner start --pair CODE --to URL");
  if (pairing.unpaired) throw new CodedError("UNAUTHORIZED", `Your Mac turned this computer's key away (${pairing.unpaired}). Pair again with a new code: liner start --pair CODE --to URL`);
  // One daemon to a home, as one engine to the desktop's (store.ts holdHome).
  const letGoHome = holdHome(home, 5000);
  const maxAgents = maxAgentsFor(o.freemem ?? freemem());

  const store = new Store(home);
  // Keys out of every item and session before the store keeps them (redact.ts); the reporter and handbacks redact again.
  const redactor = new Redactor();
  redactor.add(pairing.key);
  const putItem = store.putItem.bind(store);
  store.putItem = (threadId, item, log) => putItem(threadId, redactor.value(item), log);
  const putThread = store.putThread.bind(store);
  store.putThread = (t) => putThread(redactor.value(t));
  const patchThread = store.patchThread.bind(store);
  store.patchThread = (id, patch) => patchThread(id, redactor.value(patch));
  // No Liner Code tools inside sessions: no AgentTools, so no Liner MCP, Browser, Design or add-ons reach an agent here.
  const runtime = new Runtime(store, env);
  // No Reviewer reading each change (another model at work, and memory here is short); a new session is one model.
  store.setSettings({ onboarded: true, review: false, start: "fast" });

  let config: Kept | undefined = keptConfig(readJson(files.config));
  let configError: string | undefined;
  /** Whether the Mac answered the last call made to it (config, push or inbox); undefined before any. */
  let reached: boolean | undefined;
  /** Since when the Mac has been as `reached` says, for the status view. */
  let reachedAt = Date.now();
  const reach = (ok: boolean) => {
    if (ok !== reached) reachedAt = Date.now();
    reached = ok;
  };
  // Keys kept on disk last time (the Mac allowed it): the sessions can start before the Mac answers. The real ones stay
  // here and in the relay; the engine (and so every agent) is given the relay's tokens instead.
  const keptKeys = readJson<Record<string, string>>(files.keys) ?? {};
  /** The endpoints' real keys, by "endpoint.<id>". */
  let realKeys = new Map(Object.entries(keptKeys).filter(([k, v]) => k.startsWith("endpoint.") && typeof v === "string"));
  redactor.add(...realKeys.values());
  const relay = await new KeyRelay().start();
  /** The person's own OPENCODE_CONFIG_CONTENT, if any, which Go's setting goes on top of. */
  const ownOpencodeConfig = env.OPENCODE_CONFIG_CONTENT;
  /** The OpenCode Go key, in memory, while the Mac lets this computer use Go. */
  let goKey: string | undefined = config?.opencodeGo && typeof keptKeys[GO_KEY] === "string" ? keptKeys[GO_KEY] : undefined;
  redactor.add(goKey);
  /** Go's models as this OpenCode lists them with the key (undefined: not asked yet), or why they couldn't be asked. */
  let goModels: string[] | undefined;
  let goError: string | undefined;
  // OpenCode keeps its database, sign-ins and caches in folders of its own under the home, for the whole daemon, so its
  // sessions, the engine's reads of its files (its tool outputs) and the Go sign-in below all find the same ones. Its config
  // stays the computer's own: XDG_CONFIG_HOME is also where git and gh keep theirs, which the agents need.
  const runnersDir = join(home, "runners");
  for (const [k, dir] of Object.entries(opencodeDirs(runnersDir))) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    env[k] = dir;
  }
  /**
    Go through the relay too: OpenCode's own `opencode-go` provider is pointed at it (OPENCODE_CONFIG_CONTENT, options.baseURL,
    over the person's own settings there) and its sign-in, auth.json (0600) in its own data folder, holds the relay's token,
    never the real key. Both go once Go is turned off, and the file when the Mac forgets this computer.
    The token is the one OpenCode already holds, when it holds one of Liner's: OpenCode 2 copies auth.json into its database
    when it makes it and reads the file no more, so a new token each start left it sending the old one, and Go answered
    "Unauthorized" from the daemon's second start on. An OpenCode whose database came before Go holds no sign-in at all and
    never reads the file, so the token is in its settings too (options.apiKey), where it looks then.
  */
  const ownToken = (v: unknown) => (typeof v === "string" && /^[0-9a-f]{48}$/.test(v) ? v : undefined);
  const setGo = () => {
    const file = opencodeAuth(runnersDir);
    const base = (() => {
      try {
        return ownOpencodeConfig ? (JSON.parse(ownOpencodeConfig) as Record<string, unknown>) : {};
      } catch {
        return {};
      }
    })();
    if (config?.opencodeGo && goKey) {
      const db = env.OPENCODE_DB ?? "opencode.db";
      const held = ownToken(db === ":memory:" ? undefined : heldKey(resolve(dirname(file), db), GO_KEY)) ?? ownToken(readJson<Record<string, { key?: unknown }>>(file)?.[GO_KEY]?.key);
      const g = relay.set(GO_PATH, o.goApi ?? GO_API, goKey, held);
      redactor.add(g.token);
      writeJson(file, { [GO_KEY]: { type: "api", key: g.token } });
      const provider = (base.provider ?? {}) as Record<string, Record<string, unknown>>;
      const go = provider[GO_KEY] ?? {};
      env.OPENCODE_CONFIG_CONTENT = JSON.stringify({ ...base, provider: { ...provider, [GO_KEY]: { ...go, options: { ...((go.options as Record<string, unknown>) ?? {}), baseURL: g.url, apiKey: g.token } } } });
    } else {
      relay.drop(GO_PATH);
      rmSync(file, { force: true });
      if (ownOpencodeConfig === undefined) delete env.OPENCODE_CONFIG_CONTENT;
      else env.OPENCODE_CONFIG_CONTENT = ownOpencodeConfig;
    }
  };
  setGo();

  // Only the tools the Mac's endpoints run through are looked at, and each only once its runner is decided and ready: probing
  // every agent tool on PATH would start them (Hermes left its gateway running) and write their folders into this computer's
  // home, and one looked at before then would be whatever is on PATH, an OpenCode the runner logic refuses included.
  onlyTools([]);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  const call = (method: string, params: unknown) => api.call(method, params);
  const runners = new Runners(home, env, o.npm, { warm: o.warm, major: o.major });
  let reporterNow: Reporter | undefined;
  runners.onReady = () => {
    // Its tool joins the engine's now, with the endpoints that run through it, and is looked at with LINER_BIN_<TOOL> set.
    onlyTools(readyTools());
    void askGo();
    void call("settings.save", { endpoints: relayed() }).catch(() => {});
    // The facts name the runners: said now, to status and to the Mac, not at the next minute.
    void facts().catch(() => {});
    reporterNow?.factsNow();
  };

  const usable = (c = config) => (c?.endpoints ?? []).filter((e) => runnerFor(e.protocol));
  /**
    The endpoints as the engine is given them: each with a key pointed at the relay, its token in runtime.keys in place of
    the key. One with no key (one on this computer, a free one) goes as it is: there's nothing to keep from the agents.
  */
  const relayed = () => {
    const out = usable().map((e) => {
      const real = realKeys.get(endpointKey(e.id));
      if (!real) {
        runtime.keys.delete(endpointKey(e.id));
        return e;
      }
      const r = relay.set(e.id, e.url, real);
      redactor.add(r.token);
      runtime.keys.set(endpointKey(e.id), r.token);
      return { ...e, url: r.url };
    });
    relay.keepOnly([...out.map((e) => e.id), ...(config?.opencodeGo && goKey ? [GO_PATH] : [])]);
    for (const k of [...runtime.keys.keys()]) if (k.startsWith("endpoint.") && !out.some((e) => endpointKey(e.id) === k)) runtime.keys.delete(k);
    return out;
  };
  const notOffered = (c = config) => (c?.endpoints ?? []).filter((e) => !runnerFor(e.protocol)).map((e) => e.label);
  const wanted = (): RunnerId[] => [...new Set([...runnersFor(config), ...(config?.opencodeGo ? (["opencode"] as const) : [])])];
  /** OpenCode Go runs on the OpenCode fetched here, which takes the Go key from Liner; one on PATH may not. */
  const ensureRunners = () => runners.ensure(wanted());
  /** Asks the OpenCode in use which Go models it has with the key: none means it can't use Go (status says so). */
  const askGo = async () => {
    const s = runners.states.get("opencode");
    if (!config?.opencodeGo || !goKey || s?.state !== "ready") return void (goModels = undefined);
    // --standalone: a server of its own for this one ask. Without it OpenCode 2 starts its background service, which stays
    // running after, on a port another OpenCode's service may hold.
    const r = await run(s.path, ["models", "--standalone"], { env, timeout: 60_000 });
    goModels = r.stdout.split("\n").map((l) => l.trim()).filter((l) => l.startsWith(`${GO_KEY}/`)).map((l) => l.slice(GO_KEY.length + 1));
    goError = r.code === 0 ? undefined : r.stderr.trim().split("\n").at(-1)?.slice(0, 200) || `opencode models ended with ${r.code}`;
  };
  const readyTools = () => wanted().filter((id) => runners.states.get(id)?.state === "ready");

  /** The config as the Mac gives it: the keys into memory (and on disk only if it says so), the endpoints into settings, their runners fetched. */
  const apply = async (c: ComputerConfig) => {
    const keys = Object.fromEntries(Object.entries(c.keys ?? {}).filter(([k, v]) => (k.startsWith("endpoint.") || (k === GO_KEY && c.opencodeGo === true)) && typeof v === "string"));
    realKeys = new Map(Object.entries(keys).filter(([k]) => k.startsWith("endpoint.")));
    redactor.add(...Object.values(keys));
    config = keptConfig({ ...c, at: Date.now() })!;
    goKey = config.opencodeGo ? keys[GO_KEY] : undefined;
    setGo();
    if (config.keepKeys) writeJson(files.keys, keys);
    else rmSync(files.keys, { force: true });
    writeJson(files.config, config);
    configError = undefined;
    reach(true);
    await useConfig();
  };
  /** The config kept now, put to work: its endpoints as tools, its access as the default, their runners fetched. */
  const useConfig = async () => {
    if (!config) return;
    store.setSettings({ defaultAccess: config.access });
    onlyTools(readyTools());
    await call("settings.save", { endpoints: relayed() });
    void ensureRunners();
    void askGo().catch(() => {});
  };
  const fetchConfig = async () => apply(await door.config());

  const door = new Door(pairing.to, pairing.key, o.fetch);
  let quitting: Promise<void> | undefined;
  let finished!: () => void;
  const done = new Promise<void>((r) => (finished = r));

  const running = () => store.threads.filter((t) => BUSY.has(t.status) || runtime.isRunning(t.id)).map((t) => t.id);
  /** Why a message to `threadId` mustn't start a turn now, or undefined. One to a session at work only joins its queue. */
  const refuseSend = (threadId: string | undefined, text: string) => {
    if (TEAMS.test(text)) return "Teamwork and Swarm are off on a headless computer: send the task as an ordinary message.";
    const others = running().filter((id) => id !== threadId);
    if (threadId && running().includes(threadId)) return undefined;
    if (others.length >= maxAgents) return `This computer already runs ${others.length} ${others.length === 1 ? "agent" : "agents"}, the most its free memory allows (${maxAgents}). Wait for one to finish, or stop one.`;
    return undefined;
  };

  // Jobs (jobs.ts) left running when the daemon last stopped carry on once it's up, below.
  const jobs = new Jobs(home);

  let lastFacts: ComputerFacts | undefined;
  const facts = async () => (lastFacts = await factsOf({ maxAgents, runners: runners.ready() }));

  const reporter = new Reporter({
    store,
    home,
    door,
    call,
    facts,
    waits: o.waits,
    redact: (t) => redactor.text(t),
    refuseSend: (id, text) => refuseSend(id, text),
    onStart: (c) => startFromMac(c),
    onConfig: () => fetchConfig(),
    onForget: async () => {
      forgetPairing(home);
      realKeys = new Map();
      relay.keepOnly([]);
      for (const k of [...runtime.keys.keys()]) if (k.startsWith("endpoint.")) runtime.keys.delete(k);
      pairing = undefined;
      console.error("[headless] Your Mac forgot this computer: its pairing and keys are gone. Stopping.");
      void quit();
    },
    onReach: (ok) => reach(ok),
    onUnpaired: (why) => {
      if (pairing) {
        pairing = { ...pairing, unpaired: why };
        writeJson(files.pairing, pairing);
      }
      for (const k of [...runtime.keys.keys()]) if (k.startsWith("endpoint.")) runtime.keys.delete(k);
      rmSync(files.keys, { force: true });
      rmSync(opencodeAuth(runnersDir), { force: true });
      realKeys = new Map();
      relay.keepOnly([]);
      console.error(`[headless] Your Mac turned this computer's key away: ${why}`);
    },
  });

  const endpointOf = (id?: string): Endpoint => {
    const all = config?.endpoints ?? [];
    if (!all.length) throw new CodedError("UNAVAILABLE", "Your Mac hasn't let this computer use any endpoint yet. Turn one on for it in Liner Code on your Mac (Settings › Computers).");
    const e = id ? all.find((x) => x.id === id || x.label.toLowerCase() === id.toLowerCase()) : (usable().find((x) => runners.states.get(runnerFor(x.protocol)!)?.state === "ready") ?? usable()[0] ?? all[0]);
    if (!e) throw new CodedError("NOT_FOUND", `There's no endpoint "${id}" here. Run liner status to see the ones your Mac allowed.`);
    const r = runnerFor(e.protocol);
    if (!r) throw new CodedError("UNAVAILABLE", `${e.label} talks the Responses protocol, which needs Codex, and Liner headless doesn't offer Codex yet. Use a Chat Completions or Anthropic endpoint.`);
    const s = runners.states.get(r);
    const name = r === "opencode" ? "OpenCode" : "Claude Code";
    if (s?.state === "installing" || !s) throw new CodedError("UNAVAILABLE", `${name}, which ${e.label} runs through, is still being fetched. Try again in a minute (liner status shows it).`);
    if (s.state === "failed") throw new CodedError("UNAVAILABLE", `${name}, which ${e.label} runs through, couldn't be fetched: ${s.error}`);
    return e;
  };

  /** The Go model to run (its id without "opencode-go/"), once Go is on and its OpenCode ready; a sentence otherwise. */
  const goModelOf = (asked?: string) => {
    if (!config?.opencodeGo) throw new CodedError("UNAVAILABLE", "OpenCode Go isn't on for this computer. The person turns it on in Liner Code on their Mac (Settings › Computers).");
    if (!goKey) throw new CodedError("UNAVAILABLE", "OpenCode Go is on, but your Mac sent no Go key with it.");
    const s = runners.states.get("opencode");
    if (s?.state === "failed") throw new CodedError("UNAVAILABLE", `OpenCode, which OpenCode Go runs through, couldn't be fetched: ${s.error}`);
    if (s?.state !== "ready") throw new CodedError("UNAVAILABLE", "OpenCode, which OpenCode Go runs through, is still being fetched. Try again in a minute (liner status shows it).");
    const id = asked?.replace(new RegExp(`^${GO_KEY}/`), "") || goModels?.[0];
    if (!id) throw new CodedError("INVALID", "Say which Go model: --model ID (liner status lists them).");
    return id;
  };
  /**
    A model the tool doesn't list is refused before a session starts: OpenCode handed one it doesn't know runs on its own
    default instead, so the person's tokens would go to a model nobody chose. Up to eight it does list are named, nearest first.
  */
  const listed = (model: string, list: string[] | undefined, what: string) => {
    if (!list?.length || list.includes(model)) return;
    throw new CodedError("UNAVAILABLE", `${what} has no model "${model}". It lists: ${nearest(model, list).join(", ")}${list.length > 8 ? " and more" : ""}. Run liner status for them all.`);
  };

  /**
    A new session, as `liner run` and the Mac's `start` make one: checked first against the agent limit and Teamwork, its
    endpoint or Go model against what this computer lists, its access against the Mac's; then made (under `p.id` when the
    Mac named it), and its first message sent.
  */
  const begin = async (p: Record<string, unknown>) => {
    const prompt = String(p.prompt ?? "").trim();
    if (!prompt) throw new CodedError("INVALID", "Say what to do: liner run \"Fix the failing test\"");
    const folder = String(p.folder ?? "");
    if (!isAbsolute(folder)) throw new CodedError("INVALID", "The folder is a full path.");
    const no = refuseSend(undefined, prompt);
    if (no) throw new CodedError("BUSY", no);
    const asked = p.provider ? String(p.provider) : undefined;
    const wantsGo = asked === GO_KEY || (asked === "opencode" && String(p.model ?? "").startsWith(`${GO_KEY}/`));
    const e = wantsGo ? undefined : endpointOf(asked);
    if (!e && !goModels) await askGo();
    const model = e ? (p.model ? String(p.model) : e.models[0]) : goModelOf(p.model ? String(p.model) : undefined);
    if (!model) throw new CodedError("INVALID", `${e?.label} has no model set on your Mac: pass --model.`);
    listed(model, e ? e.models : goModels, e ? e.label : "OpenCode Go");
    const most = config?.access ?? "ask";
    const access = (p.access === undefined ? most : String(p.access)) as Access;
    if (!ACCESS.includes(access)) throw new CodedError("INVALID", `--access is one of ${ACCESS.join(", ")}.`);
    if (ACCESS.indexOf(access) > ACCESS.indexOf(most)) throw new CodedError("UNAUTHORIZED", `Your Mac lets sessions here start at ${ACCESS_NAMES[most]} (${most}) at most, so not at ${ACCESS_NAMES[access]}.`);
    const project = (await call("project.add", { path: folder })) as { id: string };
    // OpenCode Go runs through the plain OpenCode tool with its own sign-in (auth.json in its own data folder), not as an endpoint.
    const agent = e ? `@${ENDPOINT_TOOL[e.protocol]}.${e.id}:${model}` : `@opencode:${GO_KEY}/${model}`;
    const t = (await call("thread.create", { projectId: project.id, agent, access, review: false, ...(p.title ? { title: String(p.title) } : {}), ...(typeof p.id === "string" ? { id: p.id } : {}) })) as Thread;
    await call("thread.send", { id: t.id, text: prompt });
    return { threadId: t.id, title: t.title, endpoint: e?.id ?? GO_KEY, model, access };
  };

  /** "@opencode.e1:tide-1", "opencode-go/kimi-k3", "e1:tide-1": the provider and model it names, as `liner run` takes them. */
  const agentOf = (ref: string): { provider: string; model?: string } | undefined => {
    const r = ref.trim().replace(/^@/, "");
    if (!r) return undefined;
    if (r.startsWith(`${GO_KEY}/`)) return { provider: GO_KEY, model: r.slice(GO_KEY.length + 1) };
    const i = r.indexOf(":");
    const tool = i < 0 ? r : r.slice(0, i);
    const model = i < 0 ? undefined : r.slice(i + 1);
    if (tool === "opencode" && model?.startsWith(`${GO_KEY}/`)) return { provider: GO_KEY, model: model.slice(GO_KEY.length + 1) };
    if (tool === GO_KEY) return { provider: GO_KEY, model };
    // An endpoint by "<tool>.<id>" or its id alone.
    const id = /^(opencode|claude|codex)\.(.+)$/.exec(tool)?.[2] ?? tool;
    return config?.endpoints.some((e) => e.id === id) ? { provider: id, model } : undefined;
  };
  /** The first provider and model this computer can run now: Go's first model, else the first endpoint's whose tool is ready. */
  const firstAvailable = (): { provider: string; model?: string } | undefined => {
    if (config?.opencodeGo && goKey && runners.states.get("opencode")?.state === "ready" && goModels?.length) return { provider: GO_KEY, model: goModels[0] };
    const e = usable().find((x) => runners.states.get(runnerFor(x.protocol)!)?.state === "ready");
    return e ? { provider: e.id, model: e.models[0] } : undefined;
  };
  /** The folder a session the Mac starts works in: a copy of its repo, a folder of its name under work/, or work/inbox. */
  const folderFor = async (c: { repo?: string; branch?: string; folder?: string }) => {
    if (c.repo) return (await prepareRepo({ url: c.repo, branch: c.branch, home, env })).path;
    const name = String(c.folder ?? "").replace(/[^\w.-]+/g, "-").replace(/^[.-]+/, "").slice(0, 64) || "inbox";
    const dir = join(home, "work", name);
    mkdirSync(dir, { recursive: true });
    return dir;
  };
  /**
    A session an app started through the Mac, routed here (InboxCommand "start"): made under the id the Mac gave it, so its
    mirror there is this one. Checked as `liner run` checks one. Refused (the limit, a model this computer doesn't list, a
    clone that failed, nothing to run it on), it's still made, with an error that says why, so the Mac shows it. One whose
    id is here already is left as it is: the command came again.
  */
  const startFromMac = async (c: { threadId: string; text: string; title?: string; repo?: string; branch?: string; folder?: string; agent?: string }) => {
    if (store.threads.some((t) => t.id === c.threadId)) return;
    const text = String(c.text ?? "").trim();
    const title = c.title?.trim() || text.split("\n")[0].slice(0, 80) || "A session from your Mac";
    let folder: string | undefined;
    try {
      folder = await folderFor(c);
      const named = c.agent ? agentOf(c.agent) : undefined;
      const pick = named ?? firstAvailable();
      if (!pick) throw new CodedError("UNAVAILABLE", "This computer has nothing to run it on yet: no endpoint or OpenCode Go is ready here.");
      await begin({ id: c.threadId, prompt: text, folder, provider: pick.provider, ...(pick.model ? { model: pick.model } : {}), title });
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      if (!store.threads.some((t) => t.id === c.threadId)) {
        const project = (await call("project.add", { path: folder ?? (await folderFor({})) })) as { id: string };
        await call("thread.create", { id: c.threadId, projectId: project.id, agent: c.agent?.startsWith("@") ? c.agent : "@opencode:default", access: config?.access ?? "ask", review: false, title });
      }
      store.putItem(c.threadId, { kind: "error", id: uid("it"), turn: store.thread(c.threadId).turns, at: Date.now(), message: `This session didn't start here: ${why}` });
      store.patchThread(c.threadId, { status: "error" });
    }
  };

  const paired = () => {
    if (!pairing) throw new CodedError("UNAVAILABLE", "This computer isn't paired with a Mac any more.");
    if (reporter.unpaired) throw new CodedError("UNAUTHORIZED", `Your Mac turned this computer's key away (${reporter.unpaired}). Pair again: liner start --pair CODE --to URL`);
  };

  /**
    Whether the Mac's Liner Code is another version than this one, or the same version packed differently than the package
    `liner update` last installed here (installed.json; a first install by hand isn't known, so then versions alone count).
  */
  const updateNote = () => {
    if (!config?.version) return undefined;
    if (config.version !== VERSION) return `Your Liner Code is ${config.version}; this computer runs ${VERSION}. Run \`liner update\`.`;
    const own = readJson<{ version?: string; sha256?: string }>(files.installed);
    if (config.packageSha256 && own?.version === VERSION && own.sha256 && own.sha256 !== config.packageSha256) return `Your Liner Code's ${VERSION} package isn't the one this computer runs. Run \`liner update\`.`;
    return undefined;
  };
  /** What stands in Go's way, said plainly; undefined when nothing does (or it can't be told yet). */
  const goNote = () => {
    if (!config?.opencodeGo) return undefined;
    if (!goKey) return "OpenCode Go is on, but your Mac sent no Go key with it.";
    const s = runners.states.get("opencode");
    if (s?.state !== "ready") return undefined;
    if (goModels && !goModels.length) return `OpenCode Go is on, but this OpenCode (${s.path}) lists none of Go's models${goError ? ` (${goError})` : ""}.`;
    return undefined;
  };
  const status = () => ({
    up: true,
    pid: process.pid,
    home,
    version: VERSION,
    ...(updateNote() ? { update: updateNote() } : {}),
    paired: pairing ? { to: pairing.to, computerId: pairing.computerId, name: config?.name ?? pairing.name, pairedAt: pairing.pairedAt } : null,
    ...(reporter.unpaired ? { unpaired: reporter.unpaired } : {}),
    lastPush: reporter.last ?? null,
    outbox: reporter.outbox.length,
    ...(reporter.dropped ? { outboxDropped: reporter.dropped } : {}),
    running: running(),
    jobs: jobs.list().filter((j) => j.state === "running").length,
    maxAgents,
    config: config ? { at: config.at, access: config.access, botAnswers: config.botAnswers, keepKeys: config.keepKeys, endpoints: config.endpoints.map((e) => ({ id: e.id, label: e.label, protocol: e.protocol, models: e.models, runner: runnerFor(e.protocol) })), notOffered: notOffered() } : null,
    ...(configError ? { configError } : {}),
    mac: reporter.unpaired ? "unpaired" : reached === false ? "unreachable" : reached ? "reachable" : "unknown",
    macSince: reachedAt,
    ...(reached === false && !reporter.unpaired ? { note: config ? "Mac unreachable, working from the last config" : "Mac unreachable, and there's no config from it yet: nothing can run until it answers" } : {}),
    runners: Object.fromEntries(wanted().map((id) => [id, runners.states.get(id) ?? { state: "installing" }])),
    providers: [
      ...runtime.providerInfo.filter((p) => p.endpoint).map((p) => ({ id: p.id, label: p.label, available: p.available, ...(p.detail ? { detail: p.detail } : {}) })),
      ...(config?.opencodeGo ? [{ id: GO_KEY, label: "OpenCode Go", available: Boolean(goKey && runners.states.get("opencode")?.state === "ready" && goModels?.length), ...(goNote() ? { detail: goNote() } : {}) }] : []),
    ],
    ...(config?.opencodeGo ? { opencodeGo: { models: goModels ?? null, ...(goNote() ? { note: goNote() } : {}) } } : {}),
    facts: lastFacts ?? null,
  });

  const own: Record<string, (p: Record<string, unknown>) => unknown> = {
    "headless.status": () => status(),
    "headless.sessions": () =>
      store.threads
        .filter((t) => !t.archived && !t.sideOf)
        .map((t) => {
          // Since when its turn has been under way (its turn marker), for "how long" in the status view; else its last change.
          const turn = BUSY.has(t.status) ? store.timeline(t.id).findLast((x) => x.kind === "turn") : undefined;
          return { id: t.id, title: t.title, status: t.status, agent: t.agent, turns: t.turns, updatedAt: t.updatedAt, since: turn?.at ?? t.updatedAt, folder: t.worktree?.path ?? store.project(t.projectId).path, ...(t.asking ? { asking: t.asking.text } : {}) };
        }),
    "headless.run": async (p) => (paired(), begin(p)),
    "headless.send": async (p) => {
      const id = String(p.id ?? "");
      const text = String(p.text ?? "");
      store.thread(id);
      const no = refuseSend(id, text);
      if (no) throw new CodedError("BUSY", no);
      await call("thread.send", { id, text });
      return null;
    },
    "headless.answer": async (p) => {
      const id = String(p.id ?? "");
      store.thread(id);
      if (!config?.botAnswers) throw new CodedError("UNAUTHORIZED", "On this computer the answer comes from Liner Code on your Mac. The person can let the bot answer in Settings › Computers there.");
      const it = store.timeline(id).findLast((x) => (x.kind === "approval" || x.kind === "proposal") && x.state === "asking");
      if (!it) throw new CodedError("NOT_FOUND", "Nothing in that session waits for an allow or deny.");
      const allow = p.allow === true;
      if (it.kind === "proposal") await call("proposal.answer", { threadId: id, itemId: it.id, approve: allow });
      else await call("approval.answer", { threadId: id, itemId: it.id, allow, ...(p.always === true && allow ? { always: true } : {}) });
      return { itemId: it.id, allow };
    },
    "headless.handback": async (p) => {
      const id = String(p.id ?? "");
      const to = String(p.to ?? "");
      if (!isAbsolute(to)) throw new CodedError("INVALID", "--to is a full path.");
      const t = store.thread(id);
      const cwd = t.worktree?.path ?? store.project(t.projectId).path;
      const diff = async (from: string, upTo: string) => (await run("git", ["diff", "--relative", ...PATCH, "-M", from, upTo], { cwd, env })).stdout;
      // Keys out again (redact.ts): a diff can hold one an agent wrote into a file. Its reader alone may read it.
      const text = redactor.text(await sessionJson(store, id, diff));
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, text, { mode: 0o600 });
      chmodSync(to, 0o600);
      return { path: to, bytes: Buffer.byteLength(text) };
    },
    "headless.config": async () => (await fetchConfig(), status()),
    // Jobs run as the shell that started them could, on this computer only: no agent, key or access level is involved.
    "headless.job.start": (p) => jobs.start({ name: typeof p.name === "string" ? p.name : undefined, folder: String(p.folder ?? ""), commands: Array.isArray(p.commands) ? (p.commands as JobStart["commands"]) : [], keepGoing: p.keepGoing === true, retries: Number(p.retries ?? 0), env: p.env && typeof p.env === "object" ? (p.env as NodeJS.ProcessEnv) : {} }),
    "headless.job.list": () => jobs.list(),
    "headless.job.get": (p) => jobs.get(String(p.id ?? "")),
    "headless.job.log": (p) => jobs.log(String(p.id ?? ""), p.n === undefined ? undefined : Number(p.n)),
    "headless.job.stop": (p) => jobs.stop(String(p.id ?? "")),
    "headless.job.resume": (p) => jobs.resume(String(p.id ?? "")),
    "headless.job.remove": async (p) => (await jobs.remove(String(p.id ?? "")), null),
    "headless.quit": () => (setTimeout(() => void quit(), 20), null),
  };
  /*
    The local server answers the CLI's calls and nothing else: anything holding headless.json's token (an agent here runs as
    the same user) could otherwise create a session above the Mac's access, switch Teamwork on or pass the agent limit
    through the engine's own methods. The checks are in the headless.* methods; the rest stay out of reach.
  */
  const local = {
    ready: api.ready,
    call: (method: string, params: unknown) => {
      if (Object.hasOwn(own, method)) return Promise.resolve(own[method]((params ?? {}) as Record<string, unknown>));
      if (PASSED.has(method)) return api.call(method, params);
      return Promise.reject(new CodedError("UNAUTHORIZED", `${method} isn't offered on Liner headless.`));
    },
  };

  const token = randomBytes(24).toString("hex");
  const server = await startServer({ store, api: local, token, port: 0, snapshot: () => api.call("state.get", {}) as never });
  writeJson(files.daemon, { port: server.port, token, pid: process.pid, startedAt: Date.now() });

  const quit = (): Promise<void> =>
    (quitting ??= (async () => {
      await jobs.close();
      await reporter.stop();
      try {
        await runtime.shutdown();
      } catch (e) {
        console.error("[headless]", e);
      }
      store.keepStreaming();
      store.flush();
      server.close();
      rmSync(files.daemon, { force: true });
      relay.close();
      letGoHome();
      finished();
    })());

  reporterNow = reporter;

  /** Ends a turn that mustn't go on, saying why in its session as an error (so `liner follow` exits 1). */
  const stopFor = (id: string, why: string) => {
    let t: Thread;
    try {
      t = store.thread(id);
    } catch {
      return;
    }
    store.putItem(id, { kind: "error", id: uid("it"), turn: t.turns, at: Date.now(), message: why });
    void call("thread.stop", { id }).catch(() => {});
    // A session that says it's working with no turn behind it (the turn already gone) is put right, so nothing waits on it.
    if (!runtime.isRunning(id) && BUSY.has(store.thread(id).status)) store.patchThread(id, { status: "error" });
  };
  /** When each session last showed anything (an item, text, a change), for the stall guard. */
  const seen = new Map<string, number>();
  const now = o.now ?? Date.now;
  store.on((e) => {
    const id = threadOf(e);
    if (id) seen.set(id, now());
    // OpenCode handed a model it couldn't switch to runs on its own default: stopped at once, so no tokens go to a model
    // nobody chose. Its own words are matched (acp.ts says it so), the model too, whichever tool name leads them.
    if (e.type === "item" && e.item.kind === "notice") {
      const m = SWITCH_FAILED.exec(e.item.text);
      if (m) setImmediate(() => stopFor(e.threadId, `OpenCode couldn't use ${m[1]}; stopped rather than run on another model.`));
    }
  });
  const stallMs = o.stallMs ?? STALL_MS;
  if (stallMs > 0) {
    const every = Math.max(50, Math.min(30_000, Math.floor(stallMs / 4)));
    let tick = now();
    const guard = setInterval(() => {
      const at = now();
      // A gap far longer than the guard's own beat is time this computer spent paused: a bot's computer is paused whole while
      // its bot is idle, its agents with it, and the clock jumps on waking. That isn't the agent's silence, so it's taken off
      // every session's count, and a turn that was fine when the computer paused carries on.
      const paused = at - tick - every;
      tick = at;
      if (paused > Math.max(every, 5000)) for (const [id, last] of seen) seen.set(id, last + paused);
      for (const t of store.threads) {
        // Waiting on an answer isn't a stall: the person or the bot is the one to move.
        if (t.status !== "running") continue;
        const last = seen.get(t.id);
        if (last === undefined) {
          seen.set(t.id, at);
          continue;
        }
        if (at - last < stallMs) continue;
        seen.set(t.id, at);
        const mins = stallMs / 60_000;
        stopFor(t.id, `Nothing came from the agent for ${mins >= 1 ? `${Math.round(mins)} minute${Math.round(mins) === 1 ? "" : "s"}` : `${Math.round(stallMs / 1000)} seconds`}, so Liner stopped this turn.`);
      }
    }, every);
    guard.unref();
    void done.then(() => clearInterval(guard));
  }
  reporter.start();
  jobs.resumeAll();
  // The config: at once, and again with a backoff until the Mac answers (it may be asleep). Saved last time, it works meanwhile.
  await useConfig();
  void (async () => {
    for (let fails = 0; !quitting && !reporter.unpaired; ) {
      try {
        await fetchConfig();
        return;
      } catch (e) {
        if (e instanceof DoorError && e.status === 401) {
          reporter.turnedAway(e.message);
          return;
        }
        configError = e instanceof Error ? e.message : String(e);
        reach(false);
        await new Promise((r) => setTimeout(r, backoff(++fails, o.waits?.min, o.waits?.max)));
      }
    }
  })();

  return { jobs, redactor, relay, keys: runtime.keys, port: server.port, token, maxAgents, quit, done, store, reporter, runners };
}

/** The daemon as its own process (`liner __daemon`, started detached by `liner start`): runs until it's told to stop. */
export async function daemonProcess() {
  const home = homeOf();
  let d: Daemon;
  try {
    const stall = Number(process.env.LINER_STALL_MINUTES);
    d = await startDaemon({ home, env: { ...process.env }, ...(process.env.LINER_STALL_MINUTES && Number.isFinite(stall) && stall >= 0 ? { stallMs: stall * 60_000 } : {}) });
  } catch (e) {
    console.error(`[headless] ${e instanceof Error ? e.message : String(e)}`);
    process.exit(rpcErrorCode(e) ? 3 : 1);
  }
  // Keys out of the log (daemon.log) too, whatever writes there.
  redactWrites(process.stderr, d.redactor);
  redactWrites(process.stdout, d.redactor);
  console.error(`[headless] up on 127.0.0.1:${d.port}, pid ${process.pid}, up to ${d.maxAgents} ${d.maxAgents === 1 ? "agent" : "agents"} at once`);
  const stop = () => void d.quit();
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  // The terminal that started it closing isn't a reason to stop.
  process.on("SIGHUP", () => {});
  process.on("uncaughtException", (e) => console.error("[headless]", e));
  process.on("unhandledRejection", (e) => console.error("[headless]", e));
  await d.done;
  process.exit(0);
}

/** Makes every write to `stream` go through `redactor` first: what the daemon logs never holds a key. */
export function redactWrites(stream: NodeJS.WritableStream, redactor: Redactor) {
  const write = stream.write.bind(stream) as (chunk: unknown, ...rest: unknown[]) => boolean;
  stream.write = ((chunk: unknown, ...rest: unknown[]) => write(typeof chunk === "string" ? redactor.text(chunk) : Buffer.isBuffer(chunk) ? Buffer.from(redactor.text(chunk.toString("utf8"))) : chunk, ...rest)) as typeof stream.write;
}
