/*
  Jobs: scripts the daemon runs step by step on a computer that may be paused or stopped at any moment, as a bot's computer
  is when its bot goes idle. Each step's end is written down as it comes, so a job carries on from where it was: by itself
  when the computer wakes from a pause (the step was only frozen), and from the step that was cut off when the daemon starts
  again after the computer was stopped. That step runs again from its start, so a step must be safe to run twice.

  A job is a list of shell commands (a steps file, one per line), or one command run once for each line of a list
  (`liner job start --each targets.txt -- ./scan.sh {}`). Its steps run one at a time, in its folder, with the environment
  of the shell that started it and LINER_JOB, LINER_STEP and (for --each) LINER_ITEM set; each step's output goes to a log
  of its own, the first LOG_CAP bytes of it. A failed step stops the job unless it was started with --keep-going;
  --retries N runs a failed step again up to N times first. Jobs are this computer's alone: they don't reach the Mac, and no
  agent and no key is involved.

    jobs/<id>/job.json   the job and each step's state
    jobs/<id>/env.json   the environment its steps run with (0600, as the rest of the home)
    jobs/<id>/<n>.log    step n's output
*/
import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, closeSync, existsSync, fstatSync, openSync, readdirSync, readSync, rmSync, statSync, writeSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { CodedError } from "../../../contracts/src/index.ts";
import { closesOnExit } from "../exec.ts";
import { privateHome, readJson, writePrivate } from "./home.ts";

/** A step's output kept in its log; past it, the rest is left out and the log says so. */
export const LOG_CAP = 5 * 1024 * 1024;
/** The most steps a job holds. */
export const MAX_STEPS = 50_000;
/** How long a step stopped with SIGTERM has before SIGKILL. */
const GRACE_MS = 3000;

export type StepState = "pending" | "running" | "done" | "failed";
export type Step = {
  command: string;
  /** The line of the --each list it runs for. */
  item?: string;
  state: StepState;
  /** Runs that ended with an error, since the job last started or resumed. */
  failures: number;
  /** Times it was cut off (the daemon stopped mid-step with the computer) and ran again. */
  cut: number;
  exit?: number | null;
  signal?: string | null;
  startedAt?: number;
  endedAt?: number;
};
export type JobState = "running" | "done" | "failed" | "stopped";
export type Job = { id: string; name: string; folder: string; createdAt: number; state: JobState; keepGoing: boolean; retries: number; steps: Step[]; endedAt?: number };
/** A job as `liner job status` shows it: the counts, the step at work and the ones that failed, not every step. */
export type JobSummary = Omit<Job, "steps"> & { total: number; done: number; failed: number; pending: number; current?: { n: number; command: string; item?: string; since: number }; failedSteps: { n: number; command: string; item?: string; exit?: number | null; signal?: string | null }[] };

export type JobStart = { name?: string; folder: string; commands: { command: string; item?: string }[]; keepGoing?: boolean; retries?: number; env: NodeJS.ProcessEnv };

const SHELL = existsSync("/bin/bash") ? "/bin/bash" : "/bin/sh";
const newId = () => `job_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export class Jobs {
  readonly dir: string;
  private jobs = new Map<string, Job>();
  /** The step each job has at work now, with its process. `cancelled`: stopped on purpose, so its end isn't a failure. */
  private live = new Map<string, { n: number; child: ChildProcess; cancelled: boolean; ended: Promise<void> }>();
  private closed = false;
  /** Told each time a job changes. */
  onChange?: (j: Job) => void;

  constructor(home: string) {
    this.dir = join(home, "jobs");
    if (!existsSync(this.dir)) return;
    for (const id of readdirSync(this.dir)) {
      const j = readJson<Job>(join(this.dir, id, "job.json"));
      // A file that isn't a job as this writes one is left out: a step read from it would stop the daemon at every start.
      if (j && j.id === id && wellFormed(j)) this.jobs.set(id, j);
    }
  }

  /**
    Carries on with every job left running when the daemon last stopped. A step still marked running was cut off (the
    computer was stopped under it, or the daemon was): it runs again from its start.
  */
  resumeAll() {
    for (const j of this.jobs.values()) {
      if (j.state !== "running") continue;
      for (const s of j.steps)
        if (s.state === "running") {
          s.state = "pending";
          s.cut += 1;
        }
      this.save(j);
      this.next(j);
    }
  }

  start(p: JobStart): JobSummary {
    if (this.closed) throw new CodedError("UNAVAILABLE", "Liner headless is stopping.");
    if (!isAbsolute(p.folder) || !existsSync(p.folder) || !statSync(p.folder).isDirectory()) throw new CodedError("INVALID", `There's no folder ${p.folder}.`);
    const commands = p.commands.filter((c) => typeof c?.command === "string" && c.command.trim());
    if (!commands.length) throw new CodedError("INVALID", "The job has no steps.");
    if (commands.length > MAX_STEPS) throw new CodedError("INVALID", `A job holds up to ${MAX_STEPS} steps; this one has ${commands.length}. Split it.`);
    const retries = Math.max(0, Math.min(20, Math.floor(Number(p.retries ?? 0)) || 0));
    const j: Job = {
      id: newId(),
      name: String(p.name ?? "").trim().slice(0, 80) || commands[0].command.slice(0, 60),
      folder: p.folder,
      createdAt: Date.now(),
      state: "running",
      keepGoing: p.keepGoing === true,
      retries,
      steps: commands.map((c) => ({ command: c.command, ...(c.item !== undefined ? { item: c.item } : {}), state: "pending", failures: 0, cut: 0 })),
    };
    privateHome(join(this.dir, j.id));
    // The environment is kept for the job's whole life, so a step run again after a restart sees what the first one did.
    writePrivate(join(this.dir, j.id, "env.json"), JSON.stringify(Object.fromEntries(Object.entries(p.env).filter(([, v]) => typeof v === "string"))));
    this.jobs.set(j.id, j);
    this.save(j);
    this.next(j);
    return summary(j);
  }

  list(): JobSummary[] {
    return [...this.jobs.values()].sort((a, b) => b.createdAt - a.createdAt).map(summary);
  }

  get(id: string): JobSummary {
    return summary(this.job(id));
  }

  /** Step n's log (1-based; the step at work, else the last that ran, when n is left out): its last `bytes`. */
  log(id: string, n?: number, bytes = 64 * 1024): { n: number; command: string; text: string; cut: boolean } {
    const j = this.job(id);
    const at = n ?? (this.live.get(id)?.n ?? lastRan(j)) + 1;
    const s = j.steps[at - 1];
    if (!s) throw new CodedError("NOT_FOUND", `Job ${id} has steps 1 to ${j.steps.length}.`);
    const file = join(this.dir, id, `${at}.log`);
    if (!existsSync(file)) return { n: at, command: s.command, text: "", cut: false };
    const fd = openSync(file, "r");
    try {
      const size = fstatSync(fd).size;
      const from = Math.max(0, size - bytes);
      const buf = Buffer.alloc(size - from);
      for (let off = 0; off < buf.length; ) {
        const got = readSync(fd, buf, off, buf.length - off, from + off);
        if (!got) break;
        off += got;
      }
      return { n: at, command: s.command, text: buf.toString("utf8"), cut: from > 0 };
    } finally {
      closeSync(fd);
    }
  }

  /** Stops a job: its step at work is ended and runs again from its start on `resume`. */
  async stop(id: string): Promise<JobSummary> {
    const j = this.job(id);
    if (j.state !== "running") return summary(j);
    j.state = "stopped";
    j.endedAt = Date.now();
    await this.end(id);
    this.save(j);
    return summary(j);
  }

  /** A stopped or failed job carries on: its failed steps run again, then the rest. */
  resume(id: string): JobSummary {
    const j = this.job(id);
    if (j.state === "running") return summary(j);
    const failed = j.steps.filter((s) => s.state === "failed");
    if (j.state === "done" && !failed.length) throw new CodedError("INVALID", `Job ${id} is done: nothing is left to run.`);
    for (const s of failed) {
      s.state = "pending";
      s.failures = 0;
    }
    j.state = "running";
    delete j.endedAt;
    this.save(j);
    this.next(j);
    return summary(j);
  }

  /** Takes a job's files away. One that runs is stopped first. */
  async remove(id: string) {
    this.job(id);
    await this.stop(id);
    this.jobs.delete(id);
    rmSync(join(this.dir, id), { recursive: true, force: true });
  }

  /**
    The daemon stops: each step at work is ended, and its job left running, so the next start carries on from that step
    (`liner quit`, `liner update`).
  */
  async close() {
    this.closed = true;
    await Promise.all([...this.live.keys()].map((id) => this.end(id)));
  }

  private job(id: string) {
    const j = this.jobs.get(id);
    if (!j) throw new CodedError("NOT_FOUND", `There's no job ${id}. liner job status lists them.`);
    return j;
  }

  private save(j: Job) {
    writePrivate(join(this.dir, j.id, "job.json"), JSON.stringify(j));
    this.onChange?.(j);
  }

  /** Ends the step `id` has at work, if any: SIGTERM to its whole process group, SIGKILL after GRACE_MS. It goes back to pending. */
  private async end(id: string) {
    const l = this.live.get(id);
    if (!l) return;
    l.cancelled = true;
    const j = this.jobs.get(id)!;
    const s = j.steps[l.n];
    s.state = "pending";
    delete s.startedAt;
    const kill = (sig: NodeJS.Signals) => {
      try {
        process.kill(-l.child.pid!, sig);
      } catch {
        // Gone already.
      }
    };
    kill("SIGTERM");
    const hard = setTimeout(() => kill("SIGKILL"), GRACE_MS);
    await l.ended;
    clearTimeout(hard);
  }

  /** Starts the job's next pending step, or ends the job when none is left. */
  private next(j: Job) {
    if (this.closed || j.state !== "running" || this.live.has(j.id)) return;
    const n = j.steps.findIndex((s) => s.state === "pending");
    if (n < 0) {
      j.state = j.steps.some((s) => s.state === "failed") ? "failed" : "done";
      j.endedAt = Date.now();
      this.save(j);
      return;
    }
    this.run(j, n);
  }

  private run(j: Job, n: number) {
    const s = j.steps[n];
    const env = { ...(readJson<Record<string, string>>(join(this.dir, j.id, "env.json")) ?? {}), LINER_JOB: j.id, LINER_STEP: String(n + 1), ...(s.item !== undefined ? { LINER_ITEM: s.item } : {}) };
    const fd = openSync(join(this.dir, j.id, `${n + 1}.log`), "w", 0o600);
    let written = 0;
    let full = false;
    const keep = (chunk: Buffer) => {
      if (full) return;
      const room = LOG_CAP - written;
      if (chunk.length > room) {
        writeSync(fd, chunk.subarray(0, room));
        writeSync(fd, `\n[Liner: the rest of this step's output was left out, past ${LOG_CAP / 1024 / 1024} MB]\n`);
        full = true;
        written = LOG_CAP;
        return;
      }
      writeSync(fd, chunk);
      written += chunk.length;
    };
    let child: ChildProcess;
    try {
      // A process group of its own, so a stop reaches everything the step started.
      child = spawn(SHELL, ["-c", s.command], { cwd: j.folder, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
      // A step ends when its shell does: something it left running in the background (`server &`) holds its output pipes, and
      // "close" alone would wait for that to end, the job stuck on the step meanwhile.
      closesOnExit(child);
    } catch (e) {
      closeSync(fd);
      this.finish(j, n, 127, null, e instanceof Error ? e.message : String(e));
      return;
    }
    s.state = "running";
    s.startedAt = Date.now();
    delete s.exit;
    delete s.signal;
    delete s.endedAt;
    child.stdout!.on("data", keep);
    child.stderr!.on("data", keep);
    let done!: () => void;
    const ended = new Promise<void>((r) => (done = r));
    const l = { n, child, cancelled: false, ended };
    this.live.set(j.id, l);
    this.save(j);
    let over = false;
    const close = (code: number | null, signal: NodeJS.Signals | null, error?: string) => {
      if (over) return;
      over = true;
      closeSync(fd);
      this.live.delete(j.id);
      if (!l.cancelled) this.finish(j, n, code, signal, error);
      else this.save(j);
      done();
    };
    child.on("error", (e) => close(127, null, e.message));
    child.on("close", (code, signal) => close(code, signal));
  }

  private finish(j: Job, n: number, code: number | null, signal: NodeJS.Signals | null, error?: string) {
    const s = j.steps[n];
    s.exit = code;
    s.signal = signal;
    s.endedAt = Date.now();
    if (error) {
      try {
        appendFileSync(join(this.dir, j.id, `${n + 1}.log`), `\n[Liner: the step didn't start: ${error}]\n`, { mode: 0o600 });
      } catch {
        // The log is a help, not the record.
      }
    }
    if (code === 0) s.state = "done";
    else {
      s.failures += 1;
      s.state = s.failures <= j.retries ? "pending" : "failed";
      if (s.state === "failed" && !j.keepGoing) {
        j.state = "failed";
        j.endedAt = Date.now();
      }
    }
    this.save(j);
    this.next(j);
  }
}

const STEP_STATES = new Set<unknown>(["pending", "running", "done", "failed"]);
const JOB_STATES = new Set<unknown>(["running", "done", "failed", "stopped"]);
/** Whether a saved job is in the shape this writes: each step a command with a state, its folder a path. */
function wellFormed(j: Job) {
  if (typeof j.folder !== "string" || !JOB_STATES.has(j.state) || !Array.isArray(j.steps) || !j.steps.length) return false;
  return j.steps.every((s) => Boolean(s) && typeof s === "object" && typeof s.command === "string" && STEP_STATES.has(s.state) && (s.item === undefined || typeof s.item === "string") && Number.isFinite(s.failures) && Number.isFinite(s.cut));
}

/** The step that started last (0-based), or the first when none has. */
const lastRan = (j: Job) => {
  let at = -1;
  j.steps.forEach((s, i) => {
    if (s.startedAt !== undefined && (at < 0 || s.startedAt >= (j.steps[at].startedAt ?? 0))) at = i;
  });
  return Math.max(0, at);
};

function summary(j: Job): JobSummary {
  const { steps, ...rest } = j;
  const count = (st: StepState) => steps.filter((s) => s.state === st).length;
  const at = steps.findIndex((s) => s.state === "running");
  return {
    ...rest,
    total: steps.length,
    done: count("done"),
    failed: count("failed"),
    pending: count("pending"),
    ...(at >= 0 ? { current: { n: at + 1, command: steps[at].command, ...(steps[at].item !== undefined ? { item: steps[at].item } : {}), since: steps[at].startedAt ?? 0 } } : {}),
    failedSteps: steps
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.state === "failed")
      .slice(0, 20)
      .map(({ s, i }) => ({ n: i + 1, command: s.command, ...(s.item !== undefined ? { item: s.item } : {}), exit: s.exit, signal: s.signal })),
  };
}

/** A word for the shell, quoted: each word of an --each command given as several arguments. */
export const shellQuote = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`);

/** The steps of a steps file: one command per line, blank lines and # comments left out. */
export const stepsOf = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((command) => ({ command }));

/**
  The steps of `--each LIST -- COMMAND`: COMMAND once for each line of LIST (blank lines and # comments left out), the line
  in LINER_ITEM and {} standing for it (at the end when there's no {}). One argument is taken as the shell command it is;
  several are each quoted but a bare {}.
*/
export function eachOf(list: string, words: string[]) {
  const command = words.length === 1 ? words[0] : words.map((w) => (w === "{}" ? w : shellQuote(w))).join(" ");
  const run = itemIn(command);
  return list
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((item) => ({ item, command: run }));
}

/**
  The command with each {} turned into LINER_ITEM, quoted to suit where it stands: outside quotes "${LINER_ITEM}", in double
  quotes ${LINER_ITEM}, in single quotes '"${LINER_ITEM}"' (the quote closed and opened again). The line itself is never
  written into the command, so whatever it holds (a space, a ;, a quote) is one word, never shell.
*/
export function itemIn(command: string) {
  let out = "";
  let q: "" | "'" | '"' = "";
  let found = false;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (c === "{" && command[i + 1] === "}") {
      out += q === "'" ? `'"\${LINER_ITEM}"'` : q === '"' ? "${LINER_ITEM}" : '"${LINER_ITEM}"';
      found = true;
      i++;
      continue;
    }
    out += c;
    if (c === "\\" && q !== "'" && i + 1 < command.length) out += command[++i];
    else if (c === "'" && q !== '"') q = q === "'" ? "" : "'";
    else if (c === '"' && q !== "'") q = q === '"' ? "" : '"';
  }
  return found ? out : `${out} "\${LINER_ITEM}"`;
}
