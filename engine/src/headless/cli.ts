/*
  `liner`, the command a bot (or a person) drives Liner headless with. Each command talks to the daemon over its local
  server (127.0.0.1, the token in headless.json), except `start`, which pairs with the Mac and starts the daemon, and `help`.
  With --json every line on stdout is one JSON object and nothing else; without it, short plain text. Errors go to stderr
  (and, with --json, as {"ok":false,...} on stdout too, so a bot reading only stdout still learns why).
  Exit codes: 0 done, 2 waiting for an answer, 3 refused (the limit, not paired, not allowed), 4 still running (`liner job
  wait --for`), 5 the turn came back empty (`run --wait`, `follow`), 1 failed.
*/
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, closeSync, existsSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { freemem } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { PACKAGE_FILE, PACKAGE_PATH, type ComputerTool } from "../../../contracts/src/computers.ts";
import { setTimeout as wait } from "node:timers/promises";
import { Door, DoorError, doorFetch } from "./door.ts";
import { factsOf, gb, maxAgentsFor } from "./facts.ts";
import { eachOf, stepsOf, type JobSummary } from "./jobs.ts";
import { prepareRepo } from "./repo.ts";
import { addLauncher, launcherThere, onPath, removeLauncher, whereLiner, whereLines } from "./desktop.ts";
import { took, watchLines, WRAP_TEXT, type WatchSession, type WatchStatus } from "./watch.ts";
import { filesOf, forgetPairing, homeOf, privateHome, readJson, readPairing, writeJson, type DaemonFile, type Pairing } from "./home.ts";
import { installService, removeService, type ServiceIo } from "./service.ts";

export const OK = 0;
export const FAILED = 1;
export const WAITING = 2;
export const REFUSED = 3;
export const STILL = 4;
/** `liner run --wait` and `follow`: the turn ended well but came back empty (0 tokens, nothing said or done). */
export const EMPTY = 5;
/** The daemon's error codes that mean "refused", not "failed" (contracts RpcErrorCode). */
const REFUSALS = new Set(["BUSY", "UNAUTHORIZED", "UNAVAILABLE"]);
const BUSY = new Set(["running", "waiting"]);

export type Io = {
  out: (line: string) => void;
  err: (line: string) => void;
  env: NodeJS.ProcessEnv;
  cwd: string;
  /** How the daemon is started; a test runs it in-process instead. */
  spawnDaemon?: (home: string, o: { stallMinutes?: number }) => void;
  /** The `liner` script the shell started (process.argv[1]). */
  self?: string;
  /** For `status --watch`: whether it's a terminal, its keys, and raw writes (the view redraws over itself). */
  tty?: boolean;
  input?: NodeJS.ReadableStream & { setRawMode?: (on: boolean) => unknown; isTTY?: boolean };
  write?: (text: string) => void;
  /** How npm is run for `liner update`; a test stands one in. */
  npm?: (args: string[]) => Promise<{ code: number; stderr: string }>;
  /** How often the view redraws; 2 s unless a test says. */
  everyMs?: number;
  /** For `liner service`: the system it takes this for, and how systemctl and loginctl run; a test stands them in. */
  platform?: NodeJS.Platform;
  run?: ServiceIo["run"];
};
const realIo = (): Io => ({ out: (l) => process.stdout.write(`${l}\n`), err: (l) => process.stderr.write(`${l}\n`), env: process.env, cwd: process.cwd(), self: process.argv[1], tty: Boolean(process.stdout.isTTY && process.stdin.isTTY), input: process.stdin, write: (t) => void process.stdout.write(t) });

/** Flags that take a value. */
const VALUED = new Set(["pair", "to", "name", "provider", "model", "folder", "title", "access", "repo", "branch", "stall-minutes", "each", "retries", "for", "wrap-after", "stop-after", "text"]);

/** "90s", "45m", "3h", "1h30m" in ms; a bare number is minutes; undefined for anything else. */
export function durationOf(v: string): number | undefined {
  const t = v.trim().toLowerCase();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t) * 60_000;
  const m = /^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?$/.exec(t);
  if (!m || (!m[1] && !m[2] && !m[3])) return undefined;
  return Math.round((Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)) * 1000);
}
/** --wrap-after's default. */
const WRAP_DEFAULT = 3 * 3_600_000;
export function parse(argv: string[]) {
  const flags: Record<string, string | true> = {};
  const pos: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      const k = eq < 0 ? a.slice(2) : a.slice(2, eq);
      if (eq >= 0) flags[k] = a.slice(eq + 1);
      else if (VALUED.has(k) && i + 1 < argv.length) flags[k] = argv[++i];
      else flags[k] = true;
    } else pos.push(a);
  }
  return { cmd: pos[0] ?? "help", args: pos.slice(1), flags };
}

class Failure extends Error {
  readonly exit: number;
  readonly code?: string;
  constructor(message: string, exit = FAILED, code?: string) {
    super(message);
    this.exit = exit;
    this.code = code;
  }
}

/** The daemon, when it runs: its file, its pid alive, its server answering. */
export async function daemonOf(home: string): Promise<DaemonFile | undefined> {
  const d = readJson<DaemonFile>(filesOf(home).daemon);
  if (!d || typeof d.port !== "number" || typeof d.token !== "string") return undefined;
  try {
    process.kill(d.pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EPERM") return undefined;
  }
  const r = await fetch(`http://127.0.0.1:${d.port}/health`, { signal: AbortSignal.timeout(3000) }).catch(() => null);
  return r?.ok ? d : undefined;
}

export async function rpc<T = unknown>(d: DaemonFile, method: string, params: unknown = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`http://127.0.0.1:${d.port}/rpc`, { method: "POST", headers: { "content-type": "application/json", "x-liner-token": d.token }, body: JSON.stringify({ method, params }) });
  } catch {
    throw new Failure("Liner headless stopped answering. Run: liner start");
  }
  const b = (await r.json().catch(() => ({ ok: false, error: `The daemon answered ${r.status}.` }))) as { ok: boolean; result?: T; error?: string; code?: string };
  if (!b.ok) throw new Failure(b.error ?? "That failed.", b.code && REFUSALS.has(b.code) ? REFUSED : FAILED, b.code);
  return b.result as T;
}

const need = async (home: string) => {
  const d = await daemonOf(home);
  if (!d) throw new Failure(readPairing(home) ? "Liner headless isn't running. Run: liner start" : "Liner headless isn't set up here. Run: liner start --pair CODE --to URL", readPairing(home) ? FAILED : REFUSED);
  return d;
};

export const BOT_HELP = `Liner headless: run coding agents here; the person sees them in Liner Code on their Mac.
Every command takes --json (one JSON object per line on stdout). Exit codes: 0 ok, 2 waiting for an answer, 3 refused, 4 still running, 5 empty turn, 1 failed.
  liner start --pair CODE --to URL [--name NAME]   pair once with the code from the Mac, start the daemon
  liner start [--stall-minutes N]                  start again later (works while the Mac is off); a turn silent N min (10) is stopped
  liner status [ID] [--watch]                      daemon, Mac, endpoints, sessions; with ID one session: tokens, last activity, why
  liner desktop [--remove]                         a launcher in the menu and on ~/Desktop that opens liner status --watch
  liner run [--provider ENDPOINT] [--model ID] [--folder PATH] [--title T] [--access LEVEL] [--wait] "PROMPT"
                                                   start a session in PATH (default: here); prints its id at once
                                                   --wait: follow it until its turn ends (0), an ask comes (2), it's empty (5) or fails (1)
                                                   --wrap-after 3h, --stop-after, --repo URL, OpenCode Go: liner help run
  liner follow ID                                  print a session's events until its turn ends or an ask comes (exit 2)
  liner sessions  ·  liner stop ID  ·  liner quit  list them (quiet, empty, error, limited say why)  ·  stop a turn or retries  ·  stop the daemon
  liner send ID "TEXT"  ·  liner wrap ID           a message to a session (queued if it's working)  ·  tell it to wrap up now
  liner answer ID allow|deny [--always] [--text T] answer its ask (a step, a plan, a question) if the Mac lets the bot; else refused (3)
  liner handback ID --to FILE                      write the whole session (timeline, diffs) as one JSON file
  liner update                                     install the Liner your Mac carries (status says when it differs), restart
  liner job start|wait|status|log|stop|resume ID   scripts that carry on after this computer sleeps: liner job help
Rules:
  - Exit 3 from run means the limit of agents at once is reached (free memory) or it isn't allowed: wait, or stop one.
  - Exit 2 means an agent asks before acting. If the Mac answers asks, wait and run liner follow ID again.
  - Sessions start at the access the Mac set; --access may lower it, never raise it. Teamwork, Swarm and sidekicks are off.
  - With --repo, when the work is done push it as a branch yourself (git push origin NAME): the person reviews it as a PR.
  - Endpoints, keys and which ones you may use are set on the Mac (Settings > Computers and devices), never here.
  - \`liner\` works on this computer. Liner MCP's liner_* tools reach the person's Mac, and the person decides in Settings › Computers and devices where new sessions you start there run; when they run here they show in \`liner sessions\` too.`;

export const RUN_HELP = `liner run: start a session on this computer, and land a long run.
  liner run [--provider ENDPOINT] [--model ID] [--folder PATH] [--title T] [--access LEVEL] [--wait] "PROMPT"
  liner run --repo URL [--branch NAME] "PROMPT"    clone URL (or fetch the copy here) into the work folder, on NAME, run there
  liner run --provider opencode-go --model ID "PROMPT"   run on OpenCode Go, when the Mac turned it on (status lists its models)
  liner run --provider claude|codex [--model ID] "PROMPT"  run on Claude Code or Codex, on the person's own plan, once they signed in here
  --wrap-after DURATION   once a turn has worked this long (default 3h, 0 for never) Liner tells the agent: "${WRAP_TEXT}"
                          into the turn when its tool takes a message mid-turn, else it ends the turn and sends that as the next
  --stop-after DURATION   stop it for good once it has worked this long, the turn the wrap-up starts included (default: never)
  DURATION: 90s, 45m, 3h or 1h30m; a bare number is minutes. Time this computer was paused, or waiting on an answer, doesn't count.
  liner wrap ID                          tell a session to wrap up now, the same way
  liner status ID [--watch] [--json]     one session: state, turns, tokens in and out (total and last turn), context %, model and
                                         runner, last activity, what it waits on, its last problem, its rate limit and retry
States in liner sessions and liner status ID:
  running · quiet 6m (nothing from it for 5 minutes, with the step at work; --stall-minutes still stops it) · waiting (an ask)
  done · empty (0 tokens and nothing said or done: the model may be throttled) · stopped
  error, with why: auth, rate-limit, network, timeout, model, runner (with its exit code and stderr) or unknown
  limited: rate-limited, retries at HH:MM (try 2 of 6), at the limit's reset when the tool said it, else after 2, 4, 8, 16, 30,
  30 minutes; after the sixth it gives up and says so. liner stop ID stops the retries.
Exit codes of run --wait and follow: 0 done (or stopped with liner stop), 2 an ask waits, 5 it came back empty, 1 it failed or was limited.`;

export const JOB_HELP = `liner job: long scripts that carry on when this computer is paused or stopped (it is, while you're idle).
Each step's end is written down, so a job goes on from where it was; a step cut off by a stop runs again from its start,
so make each step safe to run twice (write results to a file, skip what's there already).
  liner job start FILE [--name N] [--folder PATH] [--keep-going] [--retries N] [--wait [--for MIN]]
                                                   run FILE's lines one by one as shell commands (# comments, blanks skipped)
  liner job start --each LIST [...] -- COMMAND {}  run COMMAND once per line of LIST; {} (and $LINER_ITEM) is that line
  liner job wait ID [--for MIN]                    print steps as they end: 0 done, 1 a step failed, 4 still running after MIN
  liner job status [ID]                            jobs and their counts; with ID the step at work and the failed ones
  liner job log ID [STEP]                          a step's output (the one at work, or the last)
  liner job stop ID  ·  resume ID  ·  remove ID    stop it (its step runs again on resume)  ·  go on, failed steps again  ·  delete
Steps run one at a time in the folder, with this shell's environment. Keep this computer awake while a job works: run
liner job wait ID --for MIN (under your command time limit) again and again until it exits 0 or 1. After this computer was
stopped, run liner start: running jobs carry on by themselves.`;

const PLAIN_HELP = `liner: Liner Code without a screen, reporting to Liner Code on your Mac.
Commands: start, status, run, follow, sessions, send, answer, stop, handback, job, service, quit, help.
liner service install|remove: start Liner headless again after this computer restarts (a user service), or stop that.
Run "liner help --bot" for every command, its flags and exit codes.`;

export async function main(argv: string[], io: Io = realIo()): Promise<number> {
  const { cmd, args, flags } = parse(argv);
  const json = flags.json === true;
  const home = homeOf(io.env);
  /** A result: one JSON line, or the plain lines. */
  const say = (o: Record<string, unknown>, ...lines: string[]) => (json ? io.out(JSON.stringify(o)) : lines.forEach((l) => io.out(l)));
  try {
    switch (cmd) {
      case "help":
      case "--help": {
        const text = args[0] === "run" ? RUN_HELP : args[0] === "job" ? JOB_HELP : flags.bot ? BOT_HELP : PLAIN_HELP;
        say({ ok: true, help: text }, text);
        return OK;
      }
      case "start":
        return await start(home, flags, io, say);
      case "status": {
        if (args[0]) return await sessionStatus(await need(home), args[0], json, flags.watch === true, io);
        if (flags.watch && !json) return await watchView(home, io);
        const d = await daemonOf(home);
        const p = readPairing(home);
        const w = whereLiner(io.self ?? process.argv[1], io.env);
        if (!d) {
          say({ ok: true, up: false, liner: w, paired: p ? { to: p.to, computerId: p.computerId, name: p.name } : null, ...(p?.unpaired ? { unpaired: p.unpaired } : {}) }, "Liner headless isn't running.", p ? (p.unpaired ? `Unpaired: ${p.unpaired}` : `Paired with ${p.to}. Run: liner start`) : "Not paired. Run: liner start --pair CODE --to URL", ...whereLines(w));
          return p && !p.unpaired ? FAILED : REFUSED;
        }
        const s = await rpc<Status>(d, "headless.status");
        say({ ok: true, ...s, liner: w }, ...statusLines(s), ...whereLines(w));
        return s.unpaired ? REFUSED : OK;
      }
      case "desktop": {
        const liner = io.self ?? process.argv[1];
        const r = flags.remove ? removeLauncher(io.env) : await addLauncher(liner, io.env);
        say({ ok: true, removed: Boolean(flags.remove), files: r.files, said: r.said }, ...r.said);
        return OK;
      }
      case "run": {
        if (flags.swarm || flags.sidekick || flags.teamwork) throw new Failure("Teamwork, Swarm and sidekicks are off on Liner headless: one agent works each session.", REFUSED);
        const prompt = args.join(" ").trim();
        if (!prompt) throw new Failure('Say what to do: liner run "Fix the failing test"');
        const d = await need(home);
        if (flags.repo !== undefined && flags.folder !== undefined) throw new Failure("Give --repo or --folder, not both.");
        if (flags.branch !== undefined && typeof flags.repo !== "string") throw new Failure("--branch goes with --repo URL.");
        let repo: { path: string; cloned: boolean; branch: string } | undefined;
        if (flags.repo !== undefined) {
          if (typeof flags.repo !== "string") throw new Failure("--repo takes the repository's address: liner run --repo URL \"PROMPT\"");
          // Here, not in the daemon: git uses the credentials of the shell that runs liner, which this computer's owner set up.
          repo = await prepareRepo({ url: flags.repo, branch: typeof flags.branch === "string" ? flags.branch : undefined, home, env: io.env });
          if (!json) io.err(`${repo.cloned ? "Cloned into" : "Fetched"} ${repo.path}, on ${repo.branch}.`);
        }
        const guard = (flag: string, or: number | undefined) => {
          const v = flags[flag];
          if (v === undefined) return or;
          const ms = typeof v === "string" ? durationOf(v) : undefined;
          if (ms === undefined) throw new Failure(`--${flag} takes a duration: 90s, 45m, 3h or 1h30m (0 for never).`);
          return ms || undefined;
        };
        const wrapMs = guard("wrap-after", WRAP_DEFAULT);
        const stopMs = guard("stop-after", undefined);
        const folder = repo?.path ?? resolve(io.cwd, typeof flags.folder === "string" ? flags.folder : ".");
        if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Failure(`There's no folder ${folder}.`);
        const r = await rpc<{ threadId: string; title: string; endpoint: string; model: string; access: string }>(d, "headless.run", { prompt, folder, ...(typeof flags.provider === "string" ? { provider: flags.provider } : {}), ...(typeof flags.model === "string" ? { model: flags.model } : {}), ...(typeof flags.title === "string" ? { title: flags.title } : {}), ...(typeof flags.access === "string" ? { access: flags.access } : {}), ...(wrapMs ? { wrapMs } : {}), ...(stopMs ? { stopMs } : {}) });
        say({ ok: true, type: "started", id: r.threadId, endpoint: r.endpoint, model: r.model, access: r.access, folder, ...(repo ? { repo: { path: repo.path, branch: repo.branch, cloned: repo.cloned } } : {}) }, r.threadId);
        if (!flags.wait) return OK;
        return await follow(d, r.threadId, json, io, true);
      }
      case "follow": {
        const id = args[0];
        if (!id) throw new Failure("Which session? liner follow ID");
        return await follow(await need(home), id, json, io, false);
      }
      case "sessions": {
        const list = await rpc<Session[]>(await need(home), "headless.sessions");
        if (json) for (const s of list) io.out(JSON.stringify(s));
        else if (!list.length) io.out("No sessions yet.");
        else for (const s of list) io.out(sessionLine(s));
        return OK;
      }
      case "wrap": {
        const id = args[0];
        if (!id) throw new Failure("liner wrap ID");
        const r = await rpc<{ how: string }>(await need(home), "headless.wrap", { id });
        say({ ok: true, id, how: r.how }, r.how === "steered" ? "Told it to wrap up, in its turn." : r.how === "restarted" ? "Ended its turn and sent the wrap-up as the next." : "Sent the wrap-up.");
        return OK;
      }
      case "send": {
        const [id, ...rest] = args;
        const text = rest.join(" ").trim();
        if (!id || !text) throw new Failure('liner send ID "TEXT"');
        await rpc(await need(home), "headless.send", { id, text });
        say({ ok: true, id }, "Sent.");
        return OK;
      }
      case "answer": {
        const [id, word] = args;
        if (!id || (word !== "allow" && word !== "deny")) throw new Failure("liner answer ID allow|deny [--always] [--text WORDS]");
        const r = await rpc<{ itemId: string; kind: string; answers?: Record<string, string> }>(await need(home), "headless.answer", { id, allow: word === "allow", always: flags.always === true, ...(typeof flags.text === "string" ? { text: flags.text } : {}) });
        const picked = r.answers ? Object.values(r.answers) : [];
        say({ ok: true, id, itemId: r.itemId, kind: r.kind, allow: word === "allow", ...(r.answers ? { answers: r.answers } : {}) }, r.kind === "question" ? (word === "allow" ? `Answered: ${picked.join("; ")}.` : "Declined the question.") : word === "allow" ? "Allowed." : "Denied.");
        return OK;
      }
      case "stop": {
        const id = args[0];
        if (!id) throw new Failure("liner stop ID");
        await rpc(await need(home), "thread.stop", { id });
        say({ ok: true, id }, "Stopped.");
        return OK;
      }
      case "handback": {
        const id = args[0];
        if (!id || typeof flags.to !== "string") throw new Failure("liner handback ID --to FILE");
        const r = await rpc<{ path: string; bytes: number }>(await need(home), "headless.handback", { id, to: resolve(io.cwd, flags.to) });
        say({ ok: true, id, path: r.path, bytes: r.bytes }, `Written to ${r.path}.`);
        return OK;
      }
      case "job":
        return await job(home, args, flags, json, io, say);
      case "update":
        return await update(home, io, say);
      case "service": {
        const sub = args[0];
        if (sub !== "install" && sub !== "remove") throw new Failure("liner service install|remove");
        const sio: ServiceIo = { env: io.env, self: io.self ?? process.argv[1], ...(io.platform ? { platform: io.platform } : {}), ...(io.run ? { run: io.run } : {}) };
        const r = sub === "install" ? await installService(home, sio) : await removeService(sio);
        say({ ok: true, ...r }, r.said);
        return OK;
      }
      case "quit": {
        const d = await daemonOf(home);
        if (!d) {
          say({ ok: true, up: false }, "Liner headless wasn't running.");
          return OK;
        }
        await rpc(d, "headless.quit");
        for (let i = 0; i < 100 && (await daemonOf(home)); i++) await wait(100);
        say({ ok: true, up: false }, "Stopped.");
        return OK;
      }
      default:
        throw new Failure(`There's no command "${cmd}". Run: liner help --bot`);
    }
  } catch (e) {
    const f = e instanceof Failure ? e : new Failure(e instanceof Error ? e.message : String(e));
    if (json) io.out(JSON.stringify({ ok: false, error: f.message, exit: f.exit, ...(f.code ? { code: f.code } : {}) }));
    io.err(f.message);
    return f.exit;
  }
}

type Status = {
  up: boolean;
  /** Set when the Mac's Liner Code is another version (or package) than this one. */
  update?: string;
  pid: number;
  paired: { to: string; computerId: string; name: string } | null;
  unpaired?: string;
  mac: string;
  note?: string;
  lastPush: { at: number; ok: boolean; error?: string } | null;
  outbox: number;
  outboxDropped?: number;
  running: string[];
  jobs?: number;
  maxAgents: number;
  opencodeGo?: { models: string[] | null; note?: string };
  tools?: ComputerTool[];
  config: { access: string; botAnswers: boolean; keepKeys: boolean; endpoints: { id: string; label: string; protocol: string; runner: string }[] } | null;
  configError?: string;
  runners: Record<string, { state: string; error?: string }>;
  providers: { id: string; label: string; available: boolean }[];
  facts: { platform: string; arch: string; os?: string; cores: number; memoryFree: number; memoryTotal: number } | null;
};

function statusLines(s: Status): string[] {
  const out = [`Liner headless is running (pid ${s.pid}).`];
  if (s.update) out.push(s.update);
  if (s.unpaired) out.push(`Unpaired: ${s.unpaired}`);
  else if (s.paired) out.push(`Paired with ${s.paired.to} as "${s.paired.name}". Mac: ${s.mac}.`);
  if (s.note) out.push(s.note + ".");
  if (s.facts) out.push(`This computer: ${s.facts.os ?? s.facts.platform} ${s.facts.arch}, ${s.facts.cores} cores, ${gb(s.facts.memoryFree)} free of ${gb(s.facts.memoryTotal)}.`);
  out.push(`Agents: ${s.running.length} running, up to ${s.maxAgents} at once.`);
  if (s.jobs) out.push(`Jobs: ${s.jobs} running (liner job status).`);
  if (s.lastPush) out.push(`Last push: ${s.lastPush.ok ? "went" : `failed (${s.lastPush.error})`} at ${new Date(s.lastPush.at).toLocaleTimeString()}; ${s.outbox} waiting to send.`);
  else out.push(`${s.outbox} events waiting to send.`);
  if (s.outboxDropped) out.push(`The outbox was full while the Mac was away: its ${s.outboxDropped} oldest events were dropped.`);
  if (s.config) {
    out.push(`Sessions start at: ${s.config.access}. The bot ${s.config.botAnswers ? "may" : "may not"} answer asks.`);
    for (const e of s.config.endpoints) {
      const p = s.providers.find((x) => x.id.endsWith(`.${e.id}`));
      const r = s.runners[e.runner];
      out.push(`  ${e.label} (${e.id}): ${s.tools?.find((t) => t.id === e.id)?.why === "refused" ? "its service turned its key away; the person puts a new one in Liner Code on their Mac" : r?.state === "ready" ? (p?.available ? "ready" : "found, not ready") : r?.state === "failed" ? `couldn't fetch ${e.runner}: ${r.error}` : `fetching ${e.runner}`}`);
    }
    if (s.opencodeGo) out.push(`  OpenCode Go: ${s.opencodeGo.note ?? (s.opencodeGo.models ? `ready, ${s.opencodeGo.models.length} models (${s.opencodeGo.models.slice(0, 4).join(", ")}${s.opencodeGo.models.length > 4 ? ", …" : ""})` : s.runners.opencode?.state === "failed" ? `couldn't fetch opencode: ${s.runners.opencode.error}` : "fetching opencode")}`);
    if (!s.config.endpoints.length && !s.opencodeGo) out.push("No endpoints yet: turn one on for this computer on the Mac (Settings › Computers and devices).");
    // Never what a session runs on by itself: the person, or a run that says --provider, picks it.
    for (const t of (s.tools ?? []).filter((x) => x.kind === "signin")) out.push(`  ${t.label}: ${t.why === "signed-out" ? (t.detail ?? "not signed in here") : t.why ? "being looked at" : `signed in, for a run that asks for it (--provider ${t.id})`}`);
  } else out.push(`No config from the Mac yet${s.configError ? ` (${s.configError})` : ""}.`);
  return out;
}

/** The environment without the pairing code: it is used up, and the daemon has no use for it. */
const withoutCode = (env: NodeJS.ProcessEnv) => {
  const { LINER_PAIR_CODE: _code, ...rest } = env;
  return rest;
};

/** Pairs when asked to, then starts the daemon (unless it runs) and prints what this computer has. */
async function start(home: string, flags: Record<string, string | true>, io: Io, say: (o: Record<string, unknown>, ...l: string[]) => void): Promise<number> {
  const f = filesOf(home);
  const running = await daemonOf(home);
  // The code from --pair, or from LINER_PAIR_CODE, which Liner Code sets when it pairs over SSH: an environment variable
  // isn't on the process list for other accounts to read, as a command line is.
  const pairCode = typeof flags.pair === "string" ? flags.pair : io.env.LINER_PAIR_CODE?.trim() || undefined;
  if (running && pairCode === undefined) {
    say({ ok: true, already: true, pid: running.pid }, `Liner headless is already running (pid ${running.pid}).`);
    return OK;
  }
  if (pairCode !== undefined) {
    if (typeof flags.to !== "string") throw new Failure("Pairing needs the Mac's address too: liner start --pair CODE --to URL");
    const door = new Door(flags.to, undefined, undefined, home);
    const name = typeof flags.name === "string" && flags.name.trim() ? flags.name.trim().slice(0, 60) : "Bot's computer";
    const facts = await factsOf({ maxAgents: maxAgentsFor(freemem()), runners: [], tools: [] });
    let r: { computerId: string; key: string };
    try {
      r = await door.pair({ code: pairCode.trim().toUpperCase(), name, facts });
    } catch (e) {
      if (e instanceof DoorError && e.status >= 400 && e.status < 500) throw new Failure(`Your Mac refused the code: ${e.message} Ask for a new one in Liner Code (Settings › Computers and devices).`, REFUSED);
      throw e;
    }
    if (!r?.computerId || !r?.key) throw new Failure("Your Mac's answer to the pairing had no key.");
    // A daemon paired to another Mac (or this one before) stops first: its key and outbox belong to that pairing.
    if (running) {
      await rpc(running, "headless.quit").catch(() => {});
      for (let i = 0; i < 100 && (await daemonOf(home)); i++) await wait(100);
    }
    forgetPairing(home);
    writeJson(f.pairing, { to: door.to, computerId: r.computerId, key: r.key, name, pairedAt: Date.now() } satisfies Pairing);
  }
  const p = readPairing(home);
  if (!p) throw new Failure("This computer isn't paired with a Mac. Run: liner start --pair CODE --to URL (the code and address come from Liner Code on your Mac, Settings › Computers and devices).", REFUSED);
  if (p.unpaired) throw new Failure(`Your Mac turned this computer's key away (${p.unpaired}). Pair again with a new code: liner start --pair CODE --to URL`, REFUSED);

  privateHome(home);
  let stallMinutes: number | undefined;
  if (flags["stall-minutes"] !== undefined) {
    stallMinutes = Number(flags["stall-minutes"]);
    if (!Number.isFinite(stallMinutes) || stallMinutes < 0) throw new Failure("--stall-minutes is a number of minutes, 0 for never.");
  }
  const since = Date.now();
  if (io.spawnDaemon) io.spawnDaemon(home, { stallMinutes });
  else {
    const log = openSync(f.log, "a", 0o600);
    // Detached in a session of its own, its output in daemon.log: closing this terminal doesn't stop it.
    const child = spawn(process.execPath, [...process.execArgv, io.self ?? process.argv[1], "__daemon"], { detached: true, stdio: ["ignore", log, log], env: { ...withoutCode(io.env), LINER_HOME: home, ...(stallMinutes !== undefined ? { LINER_STALL_MINUTES: String(stallMinutes) } : {}) } });
    child.unref();
    closeSync(log);
  }
  let d: DaemonFile | undefined;
  for (let i = 0; i < 300 && !d; i++) {
    const at = readJson<DaemonFile>(f.daemon);
    if (at && at.startedAt >= since - 1000) d = await daemonOf(home);
    if (!d) await wait(100);
  }
  if (!d) {
    const tail = existsSync(f.log) ? readFileSync(f.log, "utf8").trim().split("\n").slice(-5).join("\n") : "";
    throw new Failure(`Liner headless didn't start.${tail ? `\n${tail}` : ""}`);
  }
  // A moment for the Mac's config: it may be off, and then the last one kept is used.
  let s = await rpc<Status>(d, "headless.status");
  for (let i = 0; i < 100 && s.mac === "unknown"; i++) {
    await wait(100);
    s = await rpc<Status>(d, "headless.status");
  }
  const w = whereLiner(io.self ?? process.argv[1], io.env);
  const offer = !launcherThere(io.env);
  say({ ok: true, started: true, ...s, liner: w, ...(offer ? { desktop: "Run `liner desktop` to put a Liner launcher on this desktop" } : {}) }, ...statusLines(s), ...whereLines(w), ...(offer ? ["Run `liner desktop` to put a Liner launcher on this desktop."] : []), `Run "liner help --bot" to learn the rest.`);
  return OK;
}

/**
  Prints a session's events until its turn ends (0, or 1 when it failed) or an ask comes (2). `fresh`: the turn was just sent
  and may not have started yet, so the session's state before it began doesn't end the wait.
*/
async function follow(d: DaemonFile, id: string, json: boolean, io: Io, fresh: boolean): Promise<number> {
  const s = await rpc<Status>(d, "headless.status");
  const ask = (t: { asking?: { text: string } }) => {
    const what = t.asking?.text ?? "An agent asks before acting";
    const how = s.config?.botAnswers ? `Answer it: liner answer ${id} allow|deny` : `The ask waits for your Mac${s.mac === "unreachable" ? ", which is unreachable now" : ""}: the person answers it in Liner Code there. Then run: liner follow ${id}`;
    if (json) io.out(JSON.stringify({ type: "end", id, status: "waiting", exit: WAITING, asking: what, botAnswers: Boolean(s.config?.botAnswers), mac: s.mac, message: how }));
    else io.out(`? ${what}\n${how}`);
    return WAITING;
  };
  /** An error in the session after the turn began (a stall, a model OpenCode couldn't use): the turn failed, however it ended. */
  let failed = false;
  const end = (t: Thread) => {
    const status = t.status;
    // A turn that ended well with nothing in it (0 tokens, nothing said or done) has its own exit, so a bot sees a throttled model.
    const empty = status === "done" && !failed && Boolean(t.emptyTurns);
    const code = failed || status === "error" || status === "limited" ? FAILED : empty ? EMPTY : OK;
    const why = status === "error" && t.problem ? `${t.problem.kind}: ${t.problem.message}` : status === "limited" ? limitWords(t) : empty ? `it came back empty: 0 tokens${(t.emptyTurns ?? 0) > 1 ? ` (${t.emptyTurns} in a row)` : ""}. The model may be throttled.` : undefined;
    if (json) io.out(JSON.stringify({ type: "end", id, status, exit: code, ...(empty ? { empty: true, emptyTurns: t.emptyTurns } : {}), ...(t.problem && status === "error" ? { problem: t.problem } : {}), ...(t.retry ? { retry: t.retry } : {}), ...(why ? { message: why } : {}) }));
    else io.out(code === OK ? "Done." : `The turn ended: ${empty ? "empty" : status}${why ? ` (${why})` : ""}.`);
    return code;
  };
  const controller = new AbortController();
  let r: Response;
  try {
    r = await fetch(`http://127.0.0.1:${d.port}/events`, { headers: { "x-liner-token": d.token }, signal: controller.signal });
  } catch {
    throw new Failure("Liner headless stopped answering. Run: liner start");
  }
  if (!r.ok || !r.body) throw new Failure(`The daemon answered ${r.status}.`);
  let started = !fresh;
  let buf = "";
  const decoder = new TextDecoder();
  try {
    for await (const chunk of r.body) {
      buf += decoder.decode(chunk as Uint8Array, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const e = JSON.parse(line) as { type: string; snapshot?: { threads: Thread[] }; thread?: Thread; threadId?: string; item?: Item; kind?: string; title?: string; body?: string };
        if (e.type === "hello") {
          const t = e.snapshot?.threads.find((x) => x.id === id);
          if (!t) throw new Failure(`There's no session ${id}. liner sessions lists them.`);
          if (t.status === "waiting") return ask(t);
          if (BUSY.has(t.status)) started = true;
          else if (started) return end(t);
          continue;
        }
        if (e.type === "thread" && e.thread?.id === id) {
          const t = e.thread;
          if (json) io.out(JSON.stringify({ type: "status", id, status: t.status }));
          if (t.status === "waiting") return ask(t);
          if (BUSY.has(t.status)) started = true;
          else if (started) return end(t);
          continue;
        }
        if (e.type === "item" && e.threadId === id && e.item) {
          const it = e.item;
          if (it.kind === "error" && started) failed = true;
          if (it.kind === "text" && it.streaming) continue;
          if (it.kind === "tool" && it.status === "running") continue;
          if (json) io.out(JSON.stringify({ type: "item", id, item: it }));
          else {
            const line = itemLine(it);
            if (line) io.out(line);
          }
          continue;
        }
        // A message that didn't start ("That didn't start: …") ends the wait before any turn.
        if (e.type === "notify" && e.threadId === id && e.kind === "error" && !started) {
          if (json) io.out(JSON.stringify({ type: "end", id, status: "error", exit: FAILED, message: `${e.title}: ${e.body}` }));
          else io.out(`${e.title}: ${e.body}`);
          return FAILED;
        }
      }
    }
  } finally {
    controller.abort();
  }
  throw new Failure("Liner headless stopped while following. Run: liner start");
}

type Thread = { id: string; status: string; asking?: { text: string }; emptyTurns?: number; problem?: Problem; retry?: { at: number; n: number; of: number; gaveUp?: true }; limit?: { message: string; until?: number } };
type Problem = { kind: string; message: string; exitCode?: number; stderr?: string };
/** A session as the daemon lists it (headless.sessions), and with `liner status ID` more (headless.session). */
type Session = { id: string; title: string; status: string; state: string; agent: string; turns: number; folder: string; asking?: string; emptyTurns?: number; problem?: Problem; limit?: { message: string; until?: string }; retry?: { at: string; n: number; of: number; gaveUp?: true }; quietSince?: string; quietMs?: number; step?: string };
type Detail = Session & { model: string; runner: { tool: string; path?: string; state?: string }; tokens: { in: number; out: number; lastIn?: number; lastOut?: number }; context?: { used: number; window: number; pct: number }; lastActivity: string; lastActivityMs: number; guard?: { wrapMs?: number; stopMs?: number } };

/** A time of day as HH:MM on this computer's clock, the same on every locale, for a bot to read. */
const hhmm = (at: number) => {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
/** "rate-limited, retries at 14:05 (try 2 of 6)", or that it stopped trying. */
function limitWords(t: { retry?: { at: number | string; n: number; of: number; gaveUp?: true }; limit?: { until?: number | string } }) {
  const r = t.retry;
  if (r?.gaveUp) return "rate-limited, not retrying any more: send a message to go on";
  if (r) return `rate-limited, retries at ${hhmm(new Date(r.at).getTime())} (try ${r.n} of ${r.of})`;
  return t.limit?.until ? `rate-limited until ${hhmm(new Date(t.limit.until).getTime())}` : "rate-limited";
}
/** "12.3k" for a count of tokens. */
const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k` : String(n));
/** What a session's state needs said beside it, or "". */
function why(s: Session) {
  if (s.state === "quiet") return s.step ? `at ${s.step}` : "no step running";
  if (s.status === "waiting" && s.asking) return `asks: ${s.asking}`;
  if (s.state === "empty") return `last turn empty: 0 tokens${(s.emptyTurns ?? 0) > 1 ? `, ${s.emptyTurns} in a row` : ""}; the model may be throttled`;
  if (s.status === "limited") return limitWords(s);
  if (s.problem && (s.status === "error" || s.state === "stopped")) return `${s.problem.kind}: ${s.problem.message.split("\n")[0].slice(0, 120)}`;
  return "";
}
/** The state column: "quiet 6m" for a quiet one. */
const stateWord = (s: Session) => (s.state === "quiet" && s.quietMs !== undefined ? `quiet ${took(s.quietMs).split(" ")[0]}` : s.state);
/** One session in `liner sessions`. */
export const sessionLine = (s: Session) => `${s.id}  ${stateWord(s).padEnd(8)}  ${s.title}${why(s) ? `  (${why(s)})` : ""}`;
/** One session in `liner status ID`. */
export function detailLines(d: Detail): string[] {
  const out = [`${d.id}  ${stateWord(d)} · ${d.title}`, `  Model ${d.model} on ${d.runner.tool}${d.runner.path ? ` (${d.runner.path})` : d.runner.state ? ` (${d.runner.state})` : ""}`];
  out.push(`  Turns ${d.turns} · tokens ${k(d.tokens.in)} in, ${k(d.tokens.out)} out${d.tokens.lastIn !== undefined ? ` (last turn ${k(d.tokens.lastIn)} in, ${k(d.tokens.lastOut ?? 0)} out)` : ""}${d.context ? ` · context ${d.context.pct}% of ${k(d.context.window)}` : ""}`);
  out.push(`  Last activity ${took(d.lastActivityMs)} ago (${hhmm(new Date(d.lastActivity).getTime())})`);
  if (d.state === "quiet" && d.quietMs !== undefined) out.push(`  Quiet for ${took(d.quietMs)}${d.step ? `, at ${d.step}` : ", no step running"}`);
  else if (d.step) out.push(`  At ${d.step}`);
  if (d.asking) out.push(`  Waits on: ${d.asking}`);
  if (d.state === "empty") out.push(`  The last turn came back empty: 0 tokens${(d.emptyTurns ?? 0) > 1 ? ` (${d.emptyTurns} in a row)` : ""}. The model may be throttled.`);
  if (d.status === "limited" || d.retry) out.push(`  ${limitWords(d).replace(/^r/, "R")}${d.limit ? `: ${d.limit.message.slice(0, 160)}` : ""}`);
  if (d.problem) {
    out.push(`  Last problem: ${d.problem.kind}: ${d.problem.message}${d.problem.exitCode !== undefined ? ` (exit code ${d.problem.exitCode})` : ""}`);
    if (d.problem.stderr) for (const l of d.problem.stderr.split("\n").slice(-6)) out.push(`    ${l}`);
  }
  if (d.guard) out.push(`  ${d.guard.wrapMs ? `Told to wrap up after ${took(d.guard.wrapMs)} of work` : "Never told to wrap up"}${d.guard.stopMs ? `, stopped after ${took(d.guard.stopMs)}` : ""}`);
  return out;
}

/** `liner status ID`: one session, once, or redrawn every two seconds with --watch on a terminal until q. */
async function sessionStatus(d: DaemonFile, id: string, json: boolean, watch: boolean, io: Io): Promise<number> {
  const once = async () => {
    const s = await rpc<Detail>(d, "headless.session", { id });
    return { s, lines: detailLines(s) };
  };
  if (!watch || !io.tty || !io.input || !io.write) {
    const { s, lines } = await once();
    if (json) io.out(JSON.stringify({ ok: true, ...s }));
    else for (const l of lines) io.out(l);
    return OK;
  }
  const input = io.input;
  const write = io.write;
  const draw = async () => {
    try {
      write(`\x1b[2J\x1b[H${(await once()).lines.join("\n")}\n\n\x1b[2mq quit the view\x1b[0m\n`);
    } catch (e) {
      write(`\x1b[2J\x1b[H${e instanceof Error ? e.message : String(e)}\n`);
    }
  };
  input.setRawMode?.(true);
  input.resume();
  await draw();
  const timer = setInterval(() => void draw(), io.everyMs ?? 2000);
  await new Promise<void>((done) => {
    const onKey = (chunk: Buffer | string) => {
      const key = String(chunk);
      if (key === "q" || key === "Q" || key === "\x03" || key === "\x1b") (input.off("data", onKey), done());
    };
    input.on("data", onKey);
    input.once("end", () => (input.off("data", onKey), done()));
  });
  clearInterval(timer);
  input.setRawMode?.(false);
  input.pause();
  return OK;
}
type Item = { kind: string; text?: string; streaming?: boolean; status?: string; title?: string; message?: string; state?: string };
function itemLine(it: Item): string | undefined {
  if (it.kind === "text" && it.text) return it.text;
  if (it.kind === "tool") return `  · ${it.title ?? "a step"}${it.status === "failed" ? " (failed)" : ""}`;
  if (it.kind === "notice" && it.text) return `! ${it.text}`;
  if (it.kind === "error") return `! ${it.message ?? "An error"}`;
  if ((it.kind === "approval" || it.kind === "proposal") && it.state && it.state !== "asking") return `  ${it.state}: ${it.title ?? ""}`;
  return undefined;
}

/**
  `liner status --watch`: the view redrawn every two seconds until q. s starts Liner when it's down; f leaves the view and
  follows the newest session. q (or Ctrl-C) only leaves the view: the daemon runs on. With no terminal it draws once.
*/
async function watchView(home: string, io: Io): Promise<number> {
  const frame = async () => {
    const d = await daemonOf(home);
    const now = Date.now();
    if (!d) return { d, lines: watchLines({ up: false, pairedTo: readPairing(home)?.to, now, color: Boolean(io.tty) }) };
    const [s, sessions] = await Promise.all([rpc<WatchStatus>(d, "headless.status"), rpc<WatchSession[]>(d, "headless.sessions")]);
    return { d, sessions, lines: watchLines({ up: true, s, sessions, now, color: Boolean(io.tty) }) };
  };
  if (!io.tty || !io.input || !io.write) {
    for (const l of (await frame()).lines) io.out(l);
    return OK;
  }
  const input = io.input;
  const write = io.write;
  let last: Awaited<ReturnType<typeof frame>> | undefined;
  let busy = false;
  const draw = async () => {
    if (busy) return;
    busy = true;
    try {
      last = await frame();
      write(`\x1b[2J\x1b[H${last.lines.join("\n")}\n`);
    } catch (e) {
      write(`\x1b[2J\x1b[H${e instanceof Error ? e.message : String(e)}\n`);
    } finally {
      busy = false;
    }
  };
  input.setRawMode?.(true);
  input.resume();
  await draw();
  const timer = setInterval(() => void draw(), io.everyMs ?? 2000);
  const result = await new Promise<{ code: number; follow?: { d: DaemonFile; id: string } }>((finish) => {
    const onKey = (chunk: Buffer | string) => {
      const k = String(chunk);
      if (k === "q" || k === "Q" || k === "\x03" || k === "\x1b") return finish({ code: OK });
      if ((k === "s" || k === "S") && !last?.d)
        return void start(home, {}, io, () => {})
          .catch((e: unknown) => write(`\n${e instanceof Error ? e.message : String(e)}\n`))
          .then(() => draw());
      if ((k === "f" || k === "F") && last?.d) {
        const newest = [...(last.sessions ?? [])].sort((a, b) => b.updatedAt - a.updatedAt)[0];
        if (newest) return finish({ code: OK, follow: { d: last.d, id: newest.id } });
      }
    };
    input.on("data", onKey);
    void (async () => {
      await new Promise<void>((r) => input.once("end", () => r()));
      finish({ code: OK });
    })();
    // Each finish takes its listener off first, so a key after the view has gone does nothing.
    const was = finish;
    finish = (r) => (input.off("data", onKey), was(r));
  });
  clearInterval(timer);
  input.setRawMode?.(false);
  input.pause();
  if (!result.follow) return result.code;
  write("\n");
  return await follow(result.follow.d, result.follow.id, false, io, false);
}

/** A job's line: its id, state, counts and name. */
const jobLine = (j: JobSummary) => `${j.id}  ${j.state.padEnd(7)}  ${j.done}/${j.total} done${j.failed ? `, ${j.failed} failed` : ""}  ${j.name}`;

/** A step as a line says it: the line of the --each list it runs for, else its command. */
const stepWhat = (s: { command: string; item?: string }) => s.item ?? s.command;

/** `liner job …`: start, wait, status, log, stop, resume, remove (jobs.ts). */
async function job(home: string, args: string[], flags: Record<string, string | true>, json: boolean, io: Io, say: (o: Record<string, unknown>, ...l: string[]) => void): Promise<number> {
  const [sub, ...rest] = args;
  const d = await need(home);
  const id = rest[0];
  const needId = () => {
    if (!id) throw new Failure(`Which job? liner job ${sub} ID`);
    return id;
  };
  switch (sub) {
    case "start": {
      let commands: { command: string; item?: string }[];
      if (flags.each !== undefined) {
        if (typeof flags.each !== "string") throw new Failure("--each takes a file of lines: liner job start --each LIST -- COMMAND {}");
        if (!rest.length) throw new Failure("Say the command to run for each line: liner job start --each LIST -- COMMAND {}");
        commands = eachOf(readFileOr(resolve(io.cwd, flags.each)), rest);
      } else {
        if (rest.length !== 1) throw new Failure("liner job start FILE (one command per line), or liner job start --each LIST -- COMMAND {}");
        commands = stepsOf(readFileOr(resolve(io.cwd, rest[0])));
      }
      const folder = resolve(io.cwd, typeof flags.folder === "string" ? flags.folder : ".");
      const name = typeof flags.name === "string" ? flags.name : flags.each !== undefined ? `${basename(String(flags.each))}: ${rest.join(" ")}` : basename(rest[0]);
      let retries = 0;
      if (flags.retries !== undefined) {
        retries = Number(flags.retries);
        if (!Number.isInteger(retries) || retries < 0) throw new Failure("--retries is a whole number of times.");
      }
      // The environment of this shell, so a step sees what it would have seen typed here (a virtualenv, a token it exported).
      const j = await rpc<JobSummary>(d, "headless.job.start", { name, folder, commands, keepGoing: flags["keep-going"] === true, retries, env: io.env });
      say({ ok: true, type: "started", ...j }, j.id);
      if (!flags.wait) return OK;
      return await waitJob(d, j.id, flags, json, io);
    }
    case "wait":
      return await waitJob(d, needId(), flags, json, io);
    case "status": {
      if (!id) {
        const list = await rpc<JobSummary[]>(d, "headless.job.list");
        if (json) for (const j of list) io.out(JSON.stringify(j));
        else if (!list.length) io.out("No jobs yet.");
        else for (const j of list) io.out(jobLine(j));
        return OK;
      }
      const j = await rpc<JobSummary>(d, "headless.job.get", { id });
      say({ ok: true, ...j }, jobLine(j), ...(j.current ? [`  at step ${j.current.n}: ${stepWhat(j.current)}`] : []), ...j.failedSteps.map((f) => `  step ${f.n} failed (${f.signal ?? `exit ${f.exit}`}): ${stepWhat(f)}`));
      return OK;
    }
    case "log": {
      const n = rest[1] === undefined ? undefined : Number(rest[1]);
      if (n !== undefined && (!Number.isInteger(n) || n < 1)) throw new Failure("liner job log ID [STEP], STEP a number from 1.");
      const l = await rpc<{ n: number; command: string; text: string; cut: boolean }>(d, "headless.job.log", { id: needId(), ...(n !== undefined ? { n } : {}) });
      if (json) io.out(JSON.stringify({ ok: true, id, ...l }));
      else {
        io.out(`step ${l.n}: ${l.command}${l.cut ? " (its last 64 KB)" : ""}`);
        if (l.text) io.out(l.text.replace(/\n$/, ""));
      }
      return OK;
    }
    case "stop":
    case "resume": {
      const j = await rpc<JobSummary>(d, `headless.job.${sub}`, { id: needId() });
      say({ ok: true, ...j }, jobLine(j));
      return OK;
    }
    case "remove": {
      await rpc(d, "headless.job.remove", { id: needId() });
      say({ ok: true, id, removed: true }, "Removed.");
      return OK;
    }
    case undefined:
    case "help":
      say({ ok: true, help: JOB_HELP }, JOB_HELP);
      return OK;
    default:
      throw new Failure(`There's no "liner job ${sub}". Run: liner job help`);
  }
}

const readFileOr = (file: string) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    throw new Failure(`There's no file ${file}.`);
  }
};

/**
  Prints each step of a job as it ends until the job does: 0 done, 1 failed (or stopped). With --for MIN it gives up after MIN
  minutes with 4, the job still running: a bot runs it again, each call short enough for its command time limit, which keeps
  its turn, and so this computer, awake while the job works.
*/
async function waitJob(d: DaemonFile, id: string, flags: Record<string, string | true>, json: boolean, io: Io): Promise<number> {
  let until = Infinity;
  if (flags.for !== undefined) {
    const mins = Number(flags.for);
    if (!Number.isFinite(mins) || mins <= 0) throw new Failure("--for is a number of minutes.");
    until = Date.now() + mins * 60_000;
  }
  let seen = -1;
  for (;;) {
    const j = await rpc<JobSummary>(d, "headless.job.get", { id });
    const ended = j.done + j.failed;
    if (ended !== seen) {
      seen = ended;
      if (json) io.out(JSON.stringify({ type: "progress", id, state: j.state, done: j.done, failed: j.failed, total: j.total, ...(j.current ? { current: j.current } : {}) }));
      else io.out(`${j.done}/${j.total} done${j.failed ? `, ${j.failed} failed` : ""}${j.current ? `; at step ${j.current.n}: ${stepWhat(j.current)}` : ""}`);
    }
    if (j.state !== "running") {
      const code = j.state === "done" ? OK : FAILED;
      if (json) io.out(JSON.stringify({ type: "end", id, state: j.state, exit: code, failedSteps: j.failedSteps }));
      else io.out(j.state === "done" ? "Done." : j.state === "stopped" ? "The job was stopped." : `The job failed: ${j.failedSteps.map((f) => `step ${f.n}`).join(", ")}. liner job log ${id} N shows why; liner job resume ${id} runs them again.`);
      return code;
    }
    if (Date.now() >= until) {
      if (json) io.out(JSON.stringify({ type: "end", id, state: "running", exit: STILL, message: `Still running. Run liner job wait ${id} again.` }));
      else io.out(`Still running. Run: liner job wait ${id}${flags.for !== undefined ? ` --for ${flags.for}` : ""}`);
      return STILL;
    }
    await wait(Math.min(1000, Math.max(50, until - Date.now())));
  }
}

/** Where npm is: the one beside this Node (as a Node install puts it), else the one on PATH. */
function npmOf(env: NodeJS.ProcessEnv) {
  const beside = join(dirname(process.execPath), process.platform === "win32" ? "npm.cmd" : "npm");
  return existsSync(beside) ? beside : (onPath(process.platform === "win32" ? "npm.cmd" : "npm", env) ?? "npm");
}

/**
  The folder a `liner` was installed into with `npm install --prefix <it>` (its <it>/node_modules/.bin/liner, or the package's
  own liner.js under <it>/node_modules), or undefined for any other install. A global one (<prefix>/lib/node_modules) isn't.
*/
export function localPrefix(self: string): string | undefined {
  const m = /^(.*)[\\/]node_modules[\\/](?:\.bin[\\/]liner|@liner-code[\\/]headless[\\/]engine[\\/]src[\\/]liner\.(?:js|ts))$/.exec(self);
  if (!m || !m[1] || basename(m[1]) === "lib") return undefined;
  return m[1];
}

/**
  `liner update`: the package your Mac's Liner Code carries, fetched from its door with this computer's key, checked against
  the SHA-256 the door names and the one its config names, installed with npm over this one, and Liner started again on it.
*/
async function update(home: string, io: Io, say: (o: Record<string, unknown>, ...l: string[]) => void): Promise<number> {
  const p = readPairing(home);
  if (!p) throw new Failure("This computer isn't paired with a Mac. Run: liner start --pair CODE --to URL", REFUSED);
  if (p.unpaired) throw new Failure(`Your Mac turned this computer's key away (${p.unpaired}). Pair again with a new code.`, REFUSED);
  const want = readJson<{ packageSha256?: string }>(filesOf(home).config)?.packageSha256;
  let r: Response;
  try {
    r = await doorFetch(p.to, `${PACKAGE_PATH}/${PACKAGE_FILE}`, { headers: { authorization: `Bearer ${p.key}` }, redirect: "error", signal: AbortSignal.timeout(10 * 60_000) });
  } catch (e) {
    throw new Failure(`Your Mac didn't answer (${e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e)}).`);
  }
  if (r.status === 401) throw new Failure("Your Mac turned this computer's key away, so it gave no package. Pair again with a new code.", REFUSED);
  if (!r.ok) throw new Failure(`Your Mac answered ${r.status} for the package.`);
  const bytes = Buffer.from(await r.arrayBuffer());
  const sha = createHash("sha256").update(bytes).digest("hex");
  const said = r.headers.get("x-liner-sha256")?.trim().toLowerCase();
  if (!said || said !== sha) throw new Failure(`The package isn't the one your Mac named (its SHA-256 is ${sha}, the Mac said ${said || "none"}), so it wasn't installed.`, REFUSED);
  if (want && want !== sha) throw new Failure(`The package isn't the one your Mac's config names (its SHA-256 is ${sha}, the config says ${want}), so it wasn't installed.`, REFUSED);
  const file = join(home, `update-${process.pid}.tgz`);
  writeFileSync(file, bytes, { mode: 0o600 });
  chmodSync(file, 0o600);
  try {
    // What's in it, read before anything is installed: Liner headless's own package, and its version.
    const manifest = await new Promise<string>((resolve, reject) => execFile("tar", ["-xzOf", file, "package/package.json"], { timeout: 60_000, maxBuffer: 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(String(out)))));
    let next: { name?: string; version?: string } = {};
    try {
      next = JSON.parse(manifest) as typeof next;
    } catch {
      // checked below
    }
    if (next.name !== "@liner-code/headless" || typeof next.version !== "string") throw new Failure("The package your Mac gave isn't Liner headless, so it wasn't installed.", REFUSED);
    // Over this install: the prefix its `liner` is in (<prefix>/bin/liner), when that's how npm put it there.
    const self = io.self ?? process.argv[1];
    const prefix = dirname(dirname(self));
    const here = existsSync(join(prefix, "lib", "node_modules", "@liner-code", "headless")) && basename(dirname(self)) === "bin";
    // Or into a folder of its own, as Liner Code installs it over SSH (npm install --prefix ~/.liner-headless/app): there
    // again, not as a global install beside it.
    const own = here ? undefined : localPrefix(self);
    const args = own ? ["install", "--prefix", own, "--omit=optional", "--no-audit", "--no-fund", file] : ["install", "-g", "--omit=optional", "--no-audit", "--no-fund", ...(here ? ["--prefix", prefix] : []), file];
    const npm = io.npm ?? ((a: string[]) => new Promise<{ code: number; stderr: string }>((resolve) => execFile(npmOf(io.env), a, { env: io.env, timeout: 10 * 60_000 }, (err, _o, stderr) => resolve({ code: err ? 1 : 0, stderr: String(stderr) }))));
    const done = await npm(args);
    if (done.code !== 0) throw new Failure(`npm didn't install it: ${done.stderr.trim().split("\n").slice(-2).join(" ").slice(0, 300)}`);
    writeJson(filesOf(home).installed, { version: next.version, sha256: sha, at: Date.now() });
    // Liner again, on the new code: the pairing stays.
    const running = await daemonOf(home);
    if (running) {
      await rpc(running, "headless.quit").catch(() => {});
      for (let i = 0; i < 100 && (await daemonOf(home)); i++) await wait(100);
      await start(home, {}, io, () => {});
    }
    say({ ok: true, version: next.version, sha256: sha, restarted: Boolean(running) }, `Updated to ${next.version}.${running ? " Liner started again on it." : " Run: liner start"}`);
    return OK;
  } finally {
    rmSync(file, { force: true });
  }
}
