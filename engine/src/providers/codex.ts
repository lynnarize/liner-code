/*
  Codex, through `codex exec --json`. Each turn is one process: the first starts a Codex
  thread, later ones resume it by id. Exec mode can't stop to ask, so access becomes Codex's
  sandbox instead: read only, write inside the project, or full access. What's meant to ask first
  only reads here, and says so: nothing can ask, so nothing goes ahead unasked.
*/
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Access, FastInfo, ModelHolds, ModelInfo, PlanEntry, ProviderInfo } from "../../../contracts/src/index.ts";
import { rank } from "../../../contracts/src/index.ts";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { closesOnExit, jsonLines, killTree, marking, run, spawn, tailLines, THREAD_ENV, threadMark, versionOf, which, withCodexPath } from "../exec.ts";
import { codexAsk, codexCompact, codexConfigKey, codexEffort, codexMcp, codexModel, codexNoSnapshot, codexUnstarted, codexWhy, codexWindows, codexWords, CodexServerSession, editTitle, fastTiers, isLimit, mcpTitle, reasoning, standardSpeed, toml, webTitle, type CodexLimits } from "./codex-server.ts";
import { imageType } from "./attachments.ts";
import { CHAT_CONFIG, CODEX_CANT, serversOff } from "./codex-bare.ts";
import { installOf, notInstalled } from "./install.ts";
import { effortOf, skillsIn } from "./models.ts";
import { askToTrust, codexProjects, heldFor } from "./project-files.ts";
import { ResumeFailed, scrub, type OpenOptions, type Provider, type ProviderSession, type TurnSink } from "./types.ts";

/**
  Whether each Codex binary has the app server, by its path: every Codex account and endpoint detects at
  once, and one on an older binary (or a probe that timed out) doesn't decide it for the rest.
*/
const appServers = new Map<string, boolean>();
const appServerFor = (env: NodeJS.ProcessEnv) => appServers.get(which("codex", env) ?? "") ?? false;

const SANDBOX: Record<Access, string> = { read: "read-only", ask: "read-only", edits: "workspace-write", auto: "workspace-write", review: "read-only", full: "danger-full-access" };
/** Asks first in Liner Code, and can't here. */
const CANT_ASK = new Set<Access>(["ask", "review"]);

type CodexItem = {
  id: string;
  type: string;
  text?: string;
  command?: string;
  aggregated_output?: string;
  exit_code?: number | null;
  status?: string;
  changes?: { path: string; kind?: string }[];
  server?: string;
  tool?: string;
  arguments?: unknown;
  query?: string;
  items?: { text: string; completed: boolean }[];
  message?: string;
};

/** One model of `codex debug models`, as its catalog says it. */
type CodexListed = { slug: string; display_name?: string; description?: string; visibility?: string; priority?: number; default_reasoning_level?: string; supported_reasoning_levels?: { effort: string; description?: string }[]; service_tiers?: { id?: unknown; name?: unknown; description?: unknown }[]; context_window?: unknown; max_context_window?: unknown };

/**
  A model of Codex's catalog as the picker shows it: its effort levels are the ones Codex lists for it, in its order and words, and
  its default is Codex's own when that is one of them (a default it doesn't list would be a level the model doesn't take).
*/
export function codexListed(m: CodexListed, plan = false): ModelInfo {
  const efforts = (m.supported_reasoning_levels ?? []).map((e) => effortOf(e.effort, e.description));
  const defaultEffort = efforts.some((e) => e.id === m.default_reasoning_level) ? m.default_reasoning_level : undefined;
  const fast = codexFast(m, plan);
  const holds = codexHolds(m);
  return { id: m.slug, label: m.display_name ?? m.slug, description: m.description ?? "", efforts, defaultEffort, ...(fast ? { fast } : {}), ...(holds ? { holds } : {}) };
}

/** How much a model holds as the catalog has it (0.180): the window Codex keeps to by itself, and the most it can be told to (272,000 of 872,000, say). */
function codexHolds(m: CodexListed): ModelHolds | undefined {
  const size = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : undefined);
  const works = size(m.context_window);
  return works ? { works, most: Math.max(works, size(m.max_context_window) ?? 0) } : undefined;
}
/**
  The tier Codex calls Fast among those it lists for a model (`service_tiers`, 0.159.3 and 0.180.0), with its own words; none when it lists none, and
  no other tier is taken for it. On a ChatGPT plan (`plan`) it uses the plan faster where Codex says it uses more ("2x speed,
  increased usage"; a model whose tier says only "1.5x speed" uses no more). With an API key, or a sign-in Codex doesn't name, the
  tokens are billed at the tier's own dearer price, whatever its words say.
*/
function codexFast(m: CodexListed, plan: boolean): FastInfo | undefined {
  const tier = (Array.isArray(m.service_tiers) ? m.service_tiers : []).find((x) => typeof x?.id === "string" && x.id && typeof x.name === "string" && /^fast$/i.test(x.name.trim()));
  if (!tier) return undefined;
  const description = typeof tier.description === "string" ? tier.description.trim() : "";
  return { id: tier.id as string, ...(description ? { description } : {}), cost: !plan ? "extra" : /usage/i.test(description) || !description ? "plan" : "none" };
}

/** The models this Codex sign-in can use, from its own catalog. */
async function catalog(bin: string, env: NodeJS.ProcessEnv) {
  const r = await run(bin, ["debug", "models"], { env, timeout: 20000 });
  try {
    const d = JSON.parse(r.stdout) as { models: CodexListed[] };
    // Its first priority is 1, the most capable (codex-cli 0.179.0): the list reads strongest first, which "stronger" goes by
    // (contracts bot-models.ts). One with none stands last.
    return d.models.filter((m) => m.visibility === "list").sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity) || 0);
  } catch {
    return [];
  }
}

/**
  The sign-in each look at Codex saw, by its home: its auth.json as the disk has it (when it was written and how long it is, never what
  is in it) and when. Codex is looked at as the app starts and after a few settings, so a move from ChatGPT to an API key in a
  terminal could go unseen for as long as the app is open, and a Fast that used the plan would be billed with nobody told.
*/
const signIns = new Map<string, { file: string | undefined; at: number }>();
const codexHome = (env: NodeJS.ProcessEnv) => env.CODEX_HOME || join(env.HOME || homedir(), ".codex");
const signInFile = (env: NodeJS.ProcessEnv) => {
  try {
    const f = statSync(join(codexHome(env), "auth.json"));
    return `${f.mtimeMs}:${f.size}:${f.ino}`;
  } catch {
    return undefined;
  }
};
/** With no such file (a sign-in kept in the system's keychain, a key in the environment) a change can't be seen, so a look is good for this long. */
export const LOOK_GOOD_MS = 5 * 60_000;

/** Codex's errors come as JSON inside a string; this keeps the sentence a person reads. */
function readable(message: string) {
  try {
    const v = JSON.parse(message) as { message?: string; error?: { message?: string } };
    return v.error?.message ?? v.message ?? message;
  } catch {
    return message;
  }
}

/** The person's MCP servers by the names their config.toml has them under, for `codex exec`, which has nothing to ask them of. */
function ownServers(env: NodeJS.ProcessEnv): Record<string, unknown> {
  try {
    const text = readFileSync(join(env.CODEX_HOME || join(env.HOME || homedir(), ".codex"), "config.toml"), "utf8");
    return Object.fromEntries([...text.matchAll(/^\s*\[\s*mcp_servers\s*\.\s*(?:"([^"\n]+)"|'([^'\n]+)'|([\w-]+))\s*[\].]/gm)].map((m) => [m[1] ?? m[2] ?? m[3], {}]).filter(([n]) => n !== "liner"));
  } catch {
    return {};
  }
}

/** The model config.toml sets for Codex itself: its top-level `model`, never a profile's or an agent's (codexConfigKey). */
export const configuredModel = (env: NodeJS.ProcessEnv) => codexConfigKey(env, "model") || undefined;

class CodexSession implements ProviderSession {
  private thread: string | undefined;
  /** The turn's process, so closing the session stops it. */
  private child: ReturnType<typeof spawn> | null = null;
  private o: OpenOptions;
  /** It said once that this access only reads here. */
  private told: Access | undefined;
  constructor(o: OpenOptions) {
    this.o = o;
    this.thread = o.resume;
  }

  async turn(text: string, sink: TurnSink, signal: AbortSignal, files: string[] = []) {
    // Stopped already: the signal won't say so again, and nothing could stop this.
    if (signal.aborted) return;
    const o = this.o;
    const bin = which("codex", o.env);
    if (!bin) throw new Error("Codex isn't installed.");
    // Through exec it can't be kept from its own tools (codex-bare.ts).
    if (o.bare) throw new Error(CODEX_CANT);
    // The project's own Codex files wait below Full for the person to trust the folder, as on the app server (project-files.ts).
    await Promise.race([askToTrust("codex", o, sink, signal), new Promise<void>((r) => signal.addEventListener("abort", () => r(), { once: true }))]);
    if (signal.aborted) return;
    const held = heldFor(o.cwd, o.access);
    if (CANT_ASK.has(o.access) && this.told !== o.access) {
      this.told = o.access;
      sink.notice("This Codex can't stop to ask, so this session only reads. Update Codex to let it ask, or choose Edits to let it write.");
    }
    // Your images go to the model as they are (exec and exec resume both take -i); every file is named in the text
    // either way. First: -i takes every word after it up to the next flag, the thread to resume and the "-" too.
    const images = files.filter((f) => imageType(f) && existsSync(f)).flatMap((f) => ["-i", f]);
    const common = [...images, "--json", "--skip-git-repo-check", "-c", `sandbox_mode="${SANDBOX[o.access]}"`, "-c", `approval_policy="never"`];
    // Claude Code's extras mean nothing here; anything else is Codex's own name for the level.
    const effort = codexEffort(o.effort);
    const model = codexModel(o.model);
    if (effort) common.push("-c", `model_reasoning_effort="${effort}"`);
    // Fast is a word of each run here. Off, a tier config.toml sets is taken off (codex-server.ts standardSpeed).
    common.push(...(o.fast ? ["-c", `service_tier=${JSON.stringify(o.fast)}`] : standardSpeed(o.env)));
    if (model) common.push("-m", model);
    const told = [o.soul, held ? codexWords(o.cwd, o.env) : ""].filter(Boolean).join("\n\n");
    if (told) common.push("-c", `developer_instructions=${JSON.stringify(told)}`);
    // Liner Code's own tools (the Browser, designs) and an API endpoint's model provider, as the
    // app server gets them.
    // Your connections don't come this way: settings go on `codex exec`'s command line, where their keys could be read. The app server takes them.
    // None of the person's own servers, apps, plugins or Codex's memory in a bot's chat, as on the app server. Ahead of Liner Code's:
    // a table given after them would take their place.
    if (o.chat) for (const [k, v] of Object.entries({ ...CHAT_CONFIG, ...serversOff({ mcp_servers: ownServers(o.env) }) })) common.push("-c", `${k}=${toml(v)}`);
    common.push(...execMcp(o));
    // A sidekick sends no agents of its own, as on the app server; a Liner Security scan reads the project and nothing else: no
    // agents of its own, no web search either (OpenOptions.scan).
    // A bot's chat only talks (OpenOptions.chat): no agents of its own either, and no shell, as on Claude Code. Nor any in a Teamwork
    // session, whose agents are Liner Code's.
    if (o.sidekick || o.scan || o.chat || o.swarm) common.push("-c", "agents.enabled=false", "-c", "features.multi_agent=false");
    if (o.chat) common.push("-c", "features.shell_tool=false", "-c", "features.unified_exec=false", "-c", "features.view_image=false", "-c", "features.sleep_tool=false");

    // Codex's own goals off, as on the app server: an active goal would keep exec working past the turn's end, where nothing shows it.
    common.push("-c", "features.goals=false");
    // Nor in a bot's chat, which only talks.
    if (o.scan || o.chat) common.push("-c", `web_search="disabled"`);
    for (const [k, v] of Object.entries({ ...o.config, ...codexCompact(o), ...codexNoSnapshot(o.secrets) })) common.push("-c", `${k}=${toml(v)}`);
    common.push("-c", `projects=${toml(codexProjects(o.cwd, held, o.env))}`);
    const args = this.thread ? ["exec", "resume", ...common, this.thread, "-"] : ["exec", ...common, ...(o.ephemeral ? ["--ephemeral"] : []), "-C", o.cwd, "-"];
    return new Promise<void>((resolve, reject) => {
      // Its session's marker, as codex-server.ts hands it.
      const thread = o.env[THREAD_ENV];
      const { stdio, done } = marking(["pipe", "pipe", "pipe"], thread ? [threadMark(thread)] : []);
      let child: ChildProcessWithoutNullStreams;
      try {
        child = spawn(bin, args, { cwd: o.cwd, env: withCodexPath(bin, { ...o.env, ...o.secrets }), stdio: stdio as ["pipe", "pipe", "pipe"] }) as ChildProcessWithoutNullStreams;
      } finally {
        done();
      }
      this.child = child;
      let err = "";
      const resuming = this.thread;
      /** Codex said anything of the turn itself: the thread was there. */
      let begun = false;
      const started = new Map<string, number>();
      // Codex repeats a failure as an item, an event and a turn failure; it's said once.
      const said = new Set<string>();
      const once = (say: (m: string) => void, raw: string) => {
        const m = readable(raw);
        if (said.has(m)) return;
        said.add(m);
        say(m);
      };
      // One that went before reading it says so on close; this is only the pipe's own word for it.
      child.stdin.on("error", () => {});
      child.stdin.end(text);
      closesOnExit(child);
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (d: string) => (err = tailLines(err + d, 4000)));
      const onItem = (it: CodexItem, phase: "started" | "updated" | "completed") => {
        const done = phase === "completed";
        if (!started.has(it.id)) started.set(it.id, Date.now());
        switch (it.type) {
          case "agent_message":
            if (done && it.text) sink.text(it.text, it.id);
            break;
          case "reasoning":
            if (done && it.text) sink.reasoning(it.text, it.id);
            break;
          case "command_execution": {
            const failed = done && it.exit_code != null && it.exit_code !== 0;
            sink.tool({ key: it.id, tool: "shell", toolKind: "exec", title: short(it.command), input: it.command, output: it.aggregated_output, status: !done ? "running" : failed || it.status === "failed" ? "failed" : "done" });
            break;
          }
          case "file_change": {
            const paths = (it.changes ?? []).map((c) => c.path.replace(o.cwd + "/", ""));
            sink.tool({ key: it.id, tool: "apply_patch", toolKind: "edit", title: editTitle(paths), path: paths[0], status: !done ? "running" : it.status === "failed" ? "failed" : "done" });
            break;
          }
          case "mcp_tool_call":
            sink.tool({ key: it.id, tool: `${it.server}.${it.tool}`, toolKind: "other", title: mcpTitle(it.server, it.tool, it.arguments), status: !done ? "running" : it.status === "failed" ? "failed" : "done" });
            break;
          case "web_search":
            sink.tool({ key: it.id, tool: "web_search", toolKind: "web", title: webTitle(it.query), status: done ? "done" : "running" });
            break;
          case "todo_list":
            sink.plan((it.items ?? []).map((t, i, all): PlanEntry => ({ title: t.text, status: t.completed ? "completed" : all.slice(0, i).every((x) => x.completed) ? "in_progress" : "pending" })));
            break;
          case "error":
            if (it.message) once(sink.notice, it.message);
            break;
        }
      };
      jsonLines(child.stdout, (v) => {
        const e = v as { type: string; thread_id?: string; item?: CodexItem; usage?: { input_tokens?: number; cached_input_tokens?: number; output_tokens?: number }; error?: { message?: string }; message?: string };
        if (e.type !== "error" && e.type !== "turn.failed") begun = true;
        if (e.type === "thread.started" && e.thread_id) {
          this.thread = e.thread_id;
          sink.session(e.thread_id);
        } else if (e.item && (e.type === "item.started" || e.type === "item.updated" || e.type === "item.completed")) {
          onItem(e.item, e.type.slice(5) as "started" | "updated" | "completed");
        } else if (e.type === "turn.completed" && e.usage) {
          // Codex's input count holds the cached part too, which is counted on its own (as codex-server.ts does).
          const cached = e.usage.cached_input_tokens ?? 0;
          sink.usage({ inputTokens: Math.max(0, (e.usage.input_tokens ?? 0) - cached), cacheReadTokens: cached, outputTokens: e.usage.output_tokens ?? 0 });
        } else if (e.type === "turn.failed") {
          const m = e.error?.message ?? "Codex stopped with an error.";
          const why = codexWhy({ message: readable(m) });
          once(isLimit({ message: readable(m) }) ? (x) => sink.limited(x) : (x) => sink.error(x, why ? { why } : undefined), m);
        } else if (e.type === "error" && e.message) {
          once(sink.error, e.message);
        }
      });
      // Windows has no SIGINT for it: killTree ends Codex and the commands it started.
      // One that doesn't end on it is ended: nothing else ends the turn.
      let late: NodeJS.Timeout | undefined;
      const stop = () => {
        if (process.platform === "win32") return killTree(child);
        child.kill("SIGINT");
        late = setTimeout(() => child.kill("SIGKILL"), STOP_MS);
      };
      signal.addEventListener("abort", stop, { once: true });
      // It didn't start: said for what it most likely is (codexUnstarted), or the folder that's gone.
      child.on("error", (e: NodeJS.ErrnoException) => reject(new Error(existsSync(o.cwd) ? codexUnstarted({ stderr: "", spawned: e, code: null, env: o.env }) : `${o.cwd} isn't there any more.`)));
      child.on("close", (code) => {
        clearTimeout(late);
        signal.removeEventListener("abort", stop);
        if (this.child === child) this.child = null;
        // The thread it was to resume is gone: said as a failed resume, so the runtime starts a new one with
        // the conversation so far rather than trying the lost one again for good (Synara: codexAppServerManager.ts,
        // RECOVERABLE_THREAD_RESUME_ERROR_SNIPPETS).
        if (resuming && !begun && !signal.aborted && code !== 0 && LOST.test(`${err}\n${[...said].join("\n")}`)) {
          this.thread = undefined;
          return reject(new ResumeFailed(`Codex couldn't resume its thread ${resuming}.`));
        }
        if (code === 0 || signal.aborted || said.size) resolve();
        // Nothing of the turn came: Codex didn't start, said for what it most likely is (an update that didn't finish, say).
        else if (!begun) reject(new Error(codexUnstarted({ stderr: err, code, env: o.env })));
        else reject(new Error(scrub(err.trim().split("\n").slice(-3).join("\n"), o.env) || `Codex exited with ${code}.`));
      });
    });
  }

  async update(o: Pick<OpenOptions, "model" | "effort" | "access" | "fast" | "compactAt" | "holds">) {
    Object.assign(this.o, o);
    return true;
  }
  /** Mid-turn: its sandbox went with the turn's command line, so a lower level stops the turn; a higher one is the next turn's. */
  async setAccess(access: Access) {
    const lower = rank(access) < rank(this.o.access);
    this.o.access = access;
    return lower ? "Codex runs this turn in the sandbox it started with" : true;
  }
  close() {
    const child = this.child;
    this.child = null;
    if (process.platform === "win32" && child) killTree(child);
    else if (child) {
      child.kill("SIGINT");
      setTimeout(() => child.kill("SIGKILL"), STOP_MS).unref();
    }
  }
}

/**
  Liner Code's own server as `codex exec` takes it, with the wait and the approval the app server gets (codexMcp): left to
  itself this Codex gives up on a call after 5 minutes, which a sidekick's brief can outlast, and under exec's approval
  policy of never it refuses every MCP call that would need one. Why they may go without a card (Liner Design's writes
  included, and refused by the engine in a session that only reads): claude.ts, canUseTool.
*/
export const execMcp = (o: Pick<OpenOptions, "mcp">) => Object.entries(codexMcp(o)).flatMap(([k, v]) => ["-c", `${k}=${toml(v)}`]);

/** How long Stop waits for `codex exec` to end by itself. */
const STOP_MS = 3000;

/** What Codex says when the thread it was to resume isn't there (Synara's list). */
const LOST = /not found|no rollout found|missing thread|no such thread|unknown thread|does not exist/i;

const short = (s: unknown, n = 80) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

export const codex: Provider = {
  id: "codex",
  async detect(env): Promise<ProviderInfo> {
    const path = which("codex", env);
    // Before it is asked, so a sign-in that changes meanwhile reads as changed after.
    signIns.set(codexHome(env), { file: signInFile(env), at: Date.now() });
    const configured = configuredModel(env);
    const base = { id: "codex" as const, label: "Codex CLI", adapter: true, login: "codex login", supports: { approvals: false, resume: true, effort: true, plan: true, compact: false } };
    if (!path) {
      // Told not to ask, or its script stops at "Start Codex now?".
      const install = installOf({ npm: "@openai/codex", script: "curl -fsSL https://chatgpt.com/codex/install.sh | CODEX_NON_INTERACTIVE=1 sh", dir: ".local/bin", then: "codex login" }, env);
      return { ...base, models: [], available: false, detail: notInstalled("Codex", install), install };
    }
    const [version, listed, server, status] = await Promise.all([versionOf(path, env), catalog(path, env), run(path, ["app-server", "--help"], { env, timeout: 15000 }), run(path, ["login", "status"], { env, timeout: 15000 })]);
    // "Logged in using ChatGPT" / "Not logged in"; an OpenAI key in the environment works too.
    const answer = `${status.stdout}${status.stderr}`;
    const signedIn = /logged in/i.test(answer) ? status.code === 0 && !/not logged in/i.test(answer) : env.OPENAI_API_KEY ? true : undefined;
    // A Codex with the app server can stop and ask; an older one runs through exec, which can't.
    // Once a binary has shown it, a later probe that failed (timed out under load, say) doesn't take it away.
    if (server.code === 0 || !appServers.has(path)) appServers.set(path, server.code === 0);
    const appServer = appServers.get(path) === true;
    // The models that reason get summaries asked for on each turn.
    for (const m of listed) if (m.supported_reasoning_levels?.length) reasoning.add(m.slug);
    // Signed in with ChatGPT the plan pays; "Logged in using an API key", or a key in the environment, bills by the token.
    const plan = signedIn === true && /logged in using chatgpt/i.test(answer);
    const models: ModelInfo[] = listed.map((m) => codexListed(m, plan));
    for (const m of models) if (m.fast) fastTiers.set(m.id, m.fast.id);
    const usable = !configured || models.some((m) => m.id === configured);
    if (!models.length) models.push({ id: "default", label: configured ?? "Configured model", description: "What ~/.codex/config.toml sets" });
    // The configured model is the default when this sign-in can use it, else the catalog's first. The order stays the catalog's own.
    const first = (configured && usable && models.find((m) => m.id === configured)) || models[0];
    first.isDefault = true;
    const detail = usable ? "Uses your Codex sign-in. Runs in Codex's sandbox; it can't stop to ask." : `Your config.toml picks ${configured}, which this sign-in can't use. Liner Code uses ${first.label} instead.`;
    const said = appServer ? detail.replace(" Runs in Codex's sandbox; it can't stop to ask.", " Asks before it acts, through its app server.") : detail;
    return { ...base, supports: { ...base.supports, approvals: appServer, compact: appServer }, models, modelsFrom: listed.length ? ("cli" as const) : ("builtin" as const), modelsAt: Date.now(), available: true, version, signedIn, detail: signedIn === false ? "Not signed in: run codex login, or add an OpenAI key" : said };
  },
  signInMoved(env) {
    const saw = signIns.get(codexHome(env));
    const file = signInFile(env);
    return Boolean(saw) && (saw!.file !== file || (file === undefined && Date.now() - saw!.at > LOOK_GOOD_MS));
  },
  // Only the app server has a start to do ahead (CodexServerSession.warm); exec starts a process per turn.
  warms: (env) => appServerFor(env),
  open: (o) => (appServerFor(o.env) ? new CodexServerSession(o) : new CodexSession(o)),
  async commands(env, cwd) {
    if (!appServerFor(env)) return { commands: [], skills: skillsIn([join(env.CODEX_HOME || join(homedir(), ".codex"), "skills"), join(cwd, ".codex", "skills")]) };
    const r = await codexAsk<{ data?: { skills?: { name: string; description: string; shortDescription?: string; path: string; enabled: boolean }[] }[] }>(env, cwd, "skills/list", { cwds: [cwd] });
    const skills = (r.data ?? []).flatMap((d) => d.skills ?? []).filter((x) => x.enabled).map((x) => ({ name: x.name, description: x.shortDescription || x.description, path: x.path }));
    return { commands: [], skills };
  },
  async limits(env, scratch) {
    if (!appServerFor(env)) return null;
    mkdirSync(scratch, { recursive: true });
    const r = await codexAsk<{ rateLimits?: Snapshot; rateLimitsByLimitId?: Record<string, Snapshot | undefined> | null }>(env, scratch, "account/rateLimits/read", {});
    // Each snapshot by its id, so the main allowance ("codex") is known even where the snapshot leaves its id out (codexWindows).
    const snaps = Object.entries(r.rateLimitsByLimitId ?? {}).flatMap(([limitId, x]) => (x ? [{ limitId, ...x }] : []));
    const all = snaps.length ? snaps : r.rateLimits ? [r.rateLimits] : [];
    return { plan: all[0]?.planType ?? undefined, windows: all.flatMap(codexWindows) };
  },
};
type Snapshot = CodexLimits & { planType: string | null };
