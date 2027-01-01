/*
  What the person's Mac lets the bots on this server think with besides Claude Code and Codex: their API endpoints and OpenCode Go
  (contracts/src/servers.ts ServerModels). The Mac hands them over through its tunnel, whole each time (server.setModels), and what
  isn't in it is taken away here. Only a server's own engine makes one of these (main.ts, server-mode.ts).

  No agent here holds a real key. The keys are in this engine's memory and in the key relay (headless/relay.ts), which is what OpenCode is
  pointed at, with a token of the relay's in the key's place: in runtime.keys for an endpoint, in OpenCode's own sign-in for Go. Where the
  Mac says to keep the keys they are also in <home>/server-models/given.json (0600, plain), so the bots go on after a restart with the Mac
  closed; that folder is closed to the agents (providers/acp.ts linerKey), and named in no log, fact or error. Without, only what was given is
  written down and which of it has a key, so a bot can say that it waits for the Mac.

  OpenCode is fetched here by the runners the headless uses, once something is on. It keeps its database and sign-ins in folders of its
  own under <home>/runners, and only the OpenCode that runs these models is told of them: an OpenCode the person has here, with sign-ins of
  their own, runs on its own folders as before, and its sign-ins, chats and database are neither read nor changed (its settings are read, as
  by any OpenCode here). So the engine's OpenCode tool is two in one (tool): Go's
  models go to this one, every other model to theirs. The settings keep each endpoint's own address, and its calls go by the relay (endpoint.ts callsAt).
*/
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GO_KEY, type ComputerTool } from "../../contracts/src/computers.ts";
import { ENDPOINT_TOOL, endpointKey, isEndpoint, LINER_CLI_PROVIDER, splitModel, type Endpoint, type ModelInfo, type ProviderId } from "../../contracts/src/index.ts";
import { binVar, which } from "./exec.ts";
import { apiTools, goInto, keepRefusals, ownFolders, relayed } from "./headless/go.ts";
import { GO_PATH, KeyRelay } from "./headless/relay.ts";
import { runnerFor, Runners, type MajorOf, type Npm, type Warm } from "./headless/runners.ts";
import { OwnCli } from "./own-cli.ts";
import { relayEndpoints } from "./providers/endpoint.ts";
import { LINER_CLI_LABEL, ofCliModel } from "./providers/liner-cli-own.ts";
import { goUsage } from "./providers/opencode-go.ts";
import type { Provider } from "./providers/types.ts";

/** Its folder in the server's home, closed to the agents whole: what was given, with the keys where they are kept, and which keys were turned away. */
export const SERVER_MODELS_DIR = "server-models";
/** How long after OpenCode couldn't be fetched it is tried again. */
const FETCH_AGAIN_MS = 15 * 60_000;
/** How long after OpenCode couldn't say which of Go's models it has it is asked again: soon, as a computer that just started may have no way out yet, then twice as long each time, up to the most. */
const GO_AGAIN_MS = { first: 30_000, most: 15 * 60_000 };
const isGoModel = (model: string | undefined) => Boolean(model?.startsWith(`${GO_KEY}/`));

/** What was given last, as it is kept: `keyed` names what came with a key, whether the keys are kept or not. */
type Given = { endpoints: Endpoint[]; opencodeGo: boolean; linerCli?: true; keepKeys: boolean; keys: Record<string, string>; keyed: string[] };
const NOTHING: Given = { endpoints: [], opencodeGo: false, keepKeys: false, keys: {}, keyed: [] };

/** What the Mac gave, or what was kept of it, taken field by field: endpoints that are ones, and only the keys that go with them. */
function givenOf(raw: unknown): Given {
  const x = (raw && typeof raw === "object" ? raw : {}) as Partial<Given>;
  const words = (v: unknown) => (Array.isArray(v) ? v.filter((m): m is string => typeof m === "string" && Boolean(m)) : []);
  const endpoints = (Array.isArray(x.endpoints) ? x.endpoints : []).flatMap((e): Endpoint[] => (e && typeof e.id === "string" && /^[\w-]{1,80}$/.test(e.id) && typeof e.url === "string" && Object.hasOwn(ENDPOINT_TOOL, String(e.protocol)) ? [{ ...e, label: String(e.label || e.id), models: words(e.models) }] : []));
  const opencodeGo = x.opencodeGo === true;
  const may = new Set([...endpoints.map((e) => endpointKey(e.id)), ...(opencodeGo ? [GO_KEY] : [])]);
  const keys = Object.fromEntries(Object.entries(x.keys && typeof x.keys === "object" ? x.keys : {}).flatMap(([k, v]) => (may.has(k) && typeof v === "string" && v.trim() ? [[k, v.trim()]] : [])));
  return { endpoints, opencodeGo, ...((x.linerCli as unknown) === true ? { linerCli: true } : {}), keepKeys: x.keepKeys === true, keys, keyed: [...new Set([...words(x.keyed), ...Object.keys(keys)])].filter((k) => may.has(k)) };
}

export class ServerApis {
  readonly relay = new KeyRelay();
  readonly runners: Runners;
  /** The environment of the OpenCode that runs these models: the engine's, with folders of its own and Go's address (goInto). */
  readonly env: NodeJS.ProcessEnv;
  /** Told as OpenCode is ready, or as what Go offers is known: the engine looks at its tools again (api.ts). `go`: Go's models changed. */
  look: (go: boolean) => void = () => {};
  /** Real keys, for whoever takes them out of what is shown and logged (vault.ts). */
  hide: (keys: { name: string; value: string }[]) => void = () => {};
  /** OpenCode's own list of models as the engine has it, for Go's order and names. */
  listed: () => { id: string; label: string }[] | undefined = () => undefined;
  private given = NOTHING;
  /** The endpoints whose calls go by the relay, and its address for each. */
  private at = new Map<string, string>();
  /** What each thing given here since the engine started was called, for words on one taken away. */
  private names = new Map<string, string>();
  /** What Go offers with its key, as the OpenCode here lists it: unset until it was asked. */
  private said?: { models: string[]; error?: string };
  /** Go's models the person's own OpenCode lists with a sign-in of theirs. */
  private theirs = new Set<string>();
  private triedAt = 0;
  /** The ask for Go's models under way, the next one after an answer with none, and how long that one waits. */
  private asked = 0;
  private again?: NodeJS.Timeout;
  private wait: { first: number; most: number };
  private next = 0;
  /** What OpenCode is given in place of the Go key. */
  private goToken?: string;
  private go: ReturnType<typeof goInto>;
  private cli: OwnCli;
  private dir: string;
  private keys: Map<string, string>;
  /** The engine's own environment, as the person's own OpenCode here is found with. */
  private engine: NodeJS.ProcessEnv;

  constructor(o: { home: string; env: NodeJS.ProcessEnv; /** runtime.keys: tokens of the relay's go in, never a key. */ keys: Map<string, string>; /** For tests: Go's address, and how OpenCode is fetched, started once and asked its version. */ goApi?: string; npm?: Npm; warm?: Warm; major?: MajorOf; goAgainMs?: { first: number; most: number } }) {
    this.dir = join(o.home, SERVER_MODELS_DIR);
    this.keys = o.keys;
    this.engine = o.env;
    this.wait = o.goAgainMs ?? GO_AGAIN_MS;
    // Nothing that points OpenCode at the person's own database or sign-ins goes along.
    const { OPENCODE_DB: _db, OPENCODE_AUTH_CONTENT: _auth, OPENCODE_API_KEY: _key, ...env } = o.env;
    this.env = env;
    this.runners = new Runners(o.home, this.env, o.npm, { warm: o.warm, major: o.major });
    this.go = goInto({ env: this.env, dir: this.runners.dir, relay: this.relay, api: o.goApi });
    this.cli = new OwnCli(o.home, this.env, this.runners);
    this.runners.onReady = () => {
      // Switched off while it was being fetched.
      if (!this.given.linerCli) this.cli.remove();
      this.cliHere();
      this.look(false);
      void this.askGo();
    };
  }

  /** The relay up, and what was given before this start put to work again. Before the engine first looks at its tools. The endpoints for its settings. */
  async start(): Promise<Endpoint[]> {
    await this.relay.start();
    relayEndpoints({ at: (id) => this.at.get(id), waits: (id) => this.waits(id) });
    try {
      this.given = givenOf(JSON.parse(readFileSync(this.file("given.json"), "utf8")));
    } catch {
      // nothing was given yet
    }
    keepRefusals(this.relay, this.file("refused.json"));
    return this.use();
  }
  stop() {
    clearTimeout(this.again);
    this.asked++;
    relayEndpoints();
    this.relay.close();
  }

  private file(name: string) {
    return join(this.dir, name);
  }
  /** Written whole, only the person's from its first byte, in the folder that is closed to the agents. With nothing on, nothing is kept. Why it couldn't be, a sentence. */
  private keep(): string | undefined {
    const { keys, ...rest } = this.given;
    const file = this.file("given.json");
    try {
      if (!this.on) return void rmSync(this.dir, { recursive: true, force: true });
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      writeFileSync(`${file}.tmp`, `${JSON.stringify({ ...rest, ...(this.given.keepKeys ? { keys } : {}) })}\n`, { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
      return undefined;
    } catch (e) {
      // What stood there may hold a key that was just taken away, so it goes, whatever kept the new one from being written.
      for (const f of [file, `${file}.tmp`]) rmSync(f, { force: true });
      return `What your Mac lets the bots use couldn't be kept on this computer (${(e as NodeJS.ErrnoException)?.code ?? "it couldn't be written"}). They use it until Liner Code restarts there.`;
    }
  }

  private get on() {
    return this.given.opencodeGo || this.given.endpoints.length > 0 || this.hasCli;
  }
  /** Whether Liner Code Cli is to be here, which the engine then has among its tools (runtime.ts runsOwnCli). */
  get hasCli() {
    return this.given.linerCli === true;
  }
  /** The engine runs its tools with an environment of its own, so it is told there where the program is. */
  private cliHere() {
    const k = binVar("liner-cli");
    if (this.env[k]) this.engine[k] = this.env[k];
    else delete this.engine[k];
  }

  /** server.setModels: all of what the bots here may use from now on; given the same again, what failed is tried again at once (OpenCode's fetch, Go's list). The endpoints for the engine's settings, whether Go changed, and why it couldn't be kept for the next start. */
  set(raw: unknown): { endpoints: Endpoint[]; go: boolean; why?: string } {
    const was = this.given;
    this.given = givenOf(raw);
    const go = was.opencodeGo !== this.given.opencodeGo || was.keys[GO_KEY] !== this.given.keys[GO_KEY];
    const ask = go || this.said?.models.length === 0;
    if (ask) this.said = undefined;
    const endpoints = this.use();
    if (ask) void this.askGo();
    const why = this.keep();
    return { endpoints, go, ...(why ? { why } : {}) };
  }

  /** What is given now, put to work: each key into the relay, its token where the tool finds it, and OpenCode fetched once there is something for it to run. */
  private use(): Endpoint[] {
    const { endpoints, keys, opencodeGo } = this.given;
    for (const e of endpoints) this.names.set(e.id, e.label);
    if (opencodeGo) this.names.set(GO_KEY, "OpenCode Go");
    this.hide(Object.entries(keys).map(([k, value]) => ({ name: `${this.names.get(k.replace(/^endpoint\./, "")) ?? "API"} key`, value })));
    if (!this.hasCli) {
      this.cli.remove();
      this.cliHere();
    }
    if (this.on) ownFolders(this.env, this.runners.dir);
    const token = this.goToken = this.go.set(opencodeGo ? keys[GO_KEY] : undefined);
    if (token) this.hide([{ name: "OpenCode Go key", value: token }]);
    const out = relayed({ endpoints, keys: new Map(Object.entries(keys)), relay: this.relay, held: this.keys, go: Boolean(token) });
    this.at = new Map(out.flatMap((e) => (keys[endpointKey(e.id)] ? [[e.id, e.url] as const] : [])));
    this.fetch();
    return endpoints;
  }

  private fetch() {
    if (!this.on) return;
    this.triedAt = Date.now();
    void this.runners.ensure([...new Set([...this.given.endpoints.map((e) => runnerFor(e.protocol)), ...(this.given.opencodeGo ? (["opencode"] as const) : []), ...(this.hasCli ? (["liner-cli"] as const) : [])])]).catch((e) => console.error("[server models]", e instanceof Error ? e.message : e));
  }

  private async askGo(first = true) {
    const mine = ++this.asked;
    clearTimeout(this.again);
    if (first) this.next = this.wait.first;
    const s = this.runners.states.get("opencode");
    if (!this.given.keys[GO_KEY] || s?.state !== "ready") return;
    const said = await this.go.models(s.path).catch((e: unknown) => ({ models: [], error: e instanceof Error ? e.message : String(e) }));
    // Another key, none, or another ask since.
    if (mine !== this.asked) return;
    this.said = said;
    if (said.models.length) return this.look(true);
    this.again = setTimeout(() => void this.askGo(false), this.next);
    this.again.unref?.();
    this.next = Math.min(this.next * 2, this.wait.most);
  }

  /* What a bot is told when one of these can't run now. */

  /** Why an endpoint that is on can't be called yet: it came with a key, and this computer keeps none and has started since. */
  private waits(id: string): string | undefined {
    const k = id === GO_KEY ? GO_KEY : endpointKey(id);
    return this.given.keyed.includes(k) && !this.given.keys[k] ? `${this.names.get(id) ?? "It"} waits for your Mac: its key isn't kept on this computer. Open Liner Code on your Mac, then try again.` : undefined;
  }
  /** Why the OpenCode these models run through can't run yet, said of `label`; undefined once it is ready. */
  private unready(label: string): string | undefined {
    const s = this.runners.states.get("opencode");
    if (s?.state === "ready") return undefined;
    return s?.state === "failed" ? `OpenCode, which ${label} runs through, couldn't be fetched on this computer: ${s.error}` : `OpenCode, which ${label} runs through, is still being fetched on this computer. Try again in a minute.`;
  }
  private off(label: string) {
    return `Your Mac doesn't let the bots on this computer use ${label}. Switch it on for this computer in Liner Code on your Mac (Settings › Computers and devices), or pick another model.`;
  }
  /** Why a tool that isn't here isn't (Runtime.missing): an endpoint that is switched off for this computer, or never was on. */
  missing(provider: ProviderId): string | undefined {
    if (provider === LINER_CLI_PROVIDER) return this.off(LINER_CLI_LABEL);
    return isEndpoint(provider) ? this.off(this.names.get(provider.slice(provider.indexOf(".") + 1)) ?? "that API endpoint") : undefined;
  }

  /**
    Whether a bot here may think with a model, where that is the Mac's to say (Runtime.lent): undefined for a tool of this computer's own. One
    given may, also while OpenCode is being fetched, its key is still to come or was turned away: the bot says hello once it can. `no`: why
    it may not, for one that isn't given, or that failed here, which is tried again now.
  */
  lent(agent: string): { no?: string } | undefined {
    const { provider, model } = splitModel(agent.replace(/^@/, ""));
    if (provider === LINER_CLI_PROVIDER) {
      const e = this.given.endpoints.find((x) => x.id === ofCliModel(model)?.endpoint);
      const t = this.hasCli ? this.tools().find((x) => x.id === LINER_CLI_PROVIDER) : undefined;
      if (!t || !e) return { no: this.off(t ? (this.names.get(ofCliModel(model)?.endpoint ?? "") ?? "that API endpoint") : LINER_CLI_LABEL) };
      if (t.why !== "failed") return {};
      this.fetch();
      return { no: `${LINER_CLI_LABEL} can't run on this computer${t.detail ? `: ${t.detail.replace(/\.$/, "")}.` : "."}` };
    }
    const id = isEndpoint(provider) ? provider.slice(provider.indexOf(".") + 1) : provider === "opencode" && isGoModel(model) ? GO_KEY : undefined;
    if (id === undefined || (id === GO_KEY && !this.given.opencodeGo && this.runsTheirs(this.engine, model))) return undefined;
    const label = this.names.get(id) ?? "that API endpoint";
    const t = this.tools().find((x) => x.id === id);
    if (!t) return { no: this.off(id === GO_KEY ? "OpenCode Go" : label) };
    if (t.why !== "failed") return {};
    if (this.runners.states.get("opencode")?.state === "failed") this.fetch();
    else void this.askGo();
    return { no: `${label} can't run on this computer${t.detail ? `: ${t.detail.replace(/\.$/, "")}.` : "."} It is being tried again now.` };
  }

  /** What the bots here can run on through OpenCode, each with why it can't now (ServerFacts.models). */
  tools(): ComputerTool[] {
    const { endpoints, opencodeGo, keys } = this.given;
    // Asked every minute while the Mac is connected: a fetch that failed (no way out to the internet) is tried again by that.
    if ((["opencode", "liner-cli"] as const).some((id) => this.runners.states.get(id)?.state === "failed") && Date.now() - this.triedAt > FETCH_AGAIN_MS) this.fetch();
    const list = apiTools({ endpoints, relay: this.relay, states: this.runners.states, cli: this.hasCli, ...(opencodeGo ? { go: { key: Boolean(keys[GO_KEY]), said: this.said, listed: this.listed() } } : {}) });
    return list.map((t) => (this.waits(t.id) ? { id: t.id, kind: t.kind, label: t.label, models: t.models, why: "no-key" as const } : t));
  }

  /* The tools. */

  /** `env` for the OpenCode here: its folders and its program, and Go's address unless an endpoint's settings are in it already (endpointOptions). */
  private ours(env: NodeJS.ProcessEnv, endpoint: boolean): NodeJS.ProcessEnv {
    const { OPENCODE_DB: _db, OPENCODE_AUTH_CONTENT: _auth, OPENCODE_API_KEY: _key, ...rest } = env;
    const take = ["XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", binVar("opencode"), ...(endpoint ? [] : ["OPENCODE_CONFIG_CONTENT"])];
    return { ...rest, ...Object.fromEntries(take.flatMap((k) => (this.env[k] === undefined ? [] : [[k, this.env[k]]]))) };
  }

  /** Whether the person's own OpenCode here runs a Go model, with a sign-in of theirs, while the Mac gives none. */
  private runsTheirs(env: NodeJS.ProcessEnv, model: string) {
    return Boolean(which("opencode", env)) && (this.theirs.has(model) || !this.names.has(GO_KEY));
  }

  /** The OpenCode an API endpoint's models run through here (Provider.endpoints). */
  private through(base: Provider): Provider {
    return {
      id: base.id,
      detect: async (env) => {
        const d = await base.detect(this.ours(env, true));
        const s = this.runners.states.get("opencode");
        return s?.state === "ready" ? d : { ...d, available: false, install: undefined, detail: s?.state === "failed" ? s.error : "it is still being fetched on this computer" };
      },
      commands: base.commands && ((env, cwd) => base.commands!(this.ours(env, true), cwd)),
      toolWait: base.toolWait,
      open: (o) => {
        const why = this.unready(this.names.get(String(o.provider ?? "").replace(/^\w+\./, "")) ?? "it");
        if (why) throw new Error(why);
        return base.open({ ...o, env: this.ours(o.env, true) });
      },
    };
  }

  /**
    The engine's OpenCode tool, `base`, with Go's models beside whatever the person's own OpenCode here runs. Only a Go model goes to the
    OpenCode of this file, and only while the Mac lets it: with a Go sign-in of their own on this computer, theirs runs it otherwise.
  */
  tool(base: Provider): Provider {
    const own = (env: NodeJS.ProcessEnv) => Boolean(which("opencode", env));
    const ready = () => Boolean(this.given.keys[GO_KEY]) && this.runners.states.get("opencode")?.state === "ready";
    return {
      ...base,
      endpoints: this.through(base),
      detect: async (env) => {
        const d = await base.detect(env);
        if (!this.given.opencodeGo || (d.available && d.supports.bots !== false)) return d;
        // With no OpenCode of theirs there is nothing to sign in to here, and no default of its own to run on: Go's models alone, once they are listed.
        if (ready()) return { ...(await base.detect(this.ours(env, false))), ...(d.available ? {} : { login: "", models: [] }) };
        return d.available ? d : { ...d, install: undefined, login: "", detail: this.waits(GO_KEY) ?? this.unready("OpenCode Go") ?? "Your Mac has no OpenCode Go key to give this computer." };
      },
      models: base.models && (async (env, scratch, signal) => {
        const [theirs, go] = await Promise.allSettled([own(env) ? base.models!(env, scratch, signal) : Promise.resolve<ModelInfo[]>([]), ready() ? base.models!(this.ours(env, false), scratch, signal) : Promise.resolve<ModelInfo[]>([])]);
        const failed = [theirs, go].find((r) => r.status === "rejected");
        const list = [...(theirs.status === "fulfilled" ? theirs.value : []).filter((m) => !ready() || !isGoModel(m.id)), ...(go.status === "fulfilled" ? go.value : []).filter((m) => isGoModel(m.id))];
        if (theirs.status === "fulfilled") this.theirs = new Set(theirs.value.map((m) => m.id).filter(isGoModel));
        if (failed && !list.length) throw failed.reason;
        return list;
      }),
      commands: base.commands && ((env, cwd) => base.commands!(own(env) ? env : this.ours(env, false), cwd)),
      // Go's plan, asked through the relay: a bot leaves the person their part of it here too (bot-wakes.ts).
      limits: async (env, scratch, o) => {
        if (!ready()) return (await base.limits?.(env, scratch, o)) ?? null;
        const windows = this.goToken ? await goUsage([this.goToken], `${this.relay.addressOf(GO_PATH)}/usage`).catch(() => Promise.reject(new Error("OpenCode Go didn't say how much of its plan is used."))) : null;
        return windows && { plan: "Go", windows, models: GO_KEY };
      },
      open: (o) => {
        if (!isGoModel(o.model)) return base.open(o);
        if (this.given.opencodeGo) {
          const why = this.waits(GO_KEY) ?? this.unready("OpenCode Go") ?? (this.given.keys[GO_KEY] ? undefined : "Your Mac has no OpenCode Go key to give this computer.");
          if (why) throw new Error(why);
          const s = base.open({ ...o, env: this.ours(o.env, false) });
          // Its OpenCode was started with the token there was then: switched off since, or with another one, it opens again before its next turn.
          const stale = s.outdated?.bind(s);
          const had = this.goToken;
          s.outdated = () => stale?.() || (this.goToken !== had ? "endpoint" : false);
          return s;
        }
        if (this.runsTheirs(o.env, o.model!)) return base.open(o);
        throw new Error(this.off("OpenCode Go"));
      },
    };
  }
}
