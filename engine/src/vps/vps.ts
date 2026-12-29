/*
  A server of the person's own added with its address, a username and a password, with no terminal (contracts/src/vps.ts, `vps.*`; "I have a VPS"
  in Add a computer). It ends as an environment for sessions (ssh-env.ts) and a server for bots (servers.ts) like any other, through their own
  runs; what is here comes before those and after: signing in, a key, an account there, a hello, and making it safer.

  What holds throughout:
  - The password is a Buffer of the run's alone (Live.secret), given to ssh once (ask.ts), and to sudo there over ssh's stdin where the account
    needs it for that. It is wiped as soon as the key works, or the server is ready where sudo needed it, and whenever the run stops. It is in no argument, environment, file, log,
    error or answer, and nothing the server says while it is used is passed on.
  - Nothing is sent before the person said yes to the fingerprint: `look` only reads what the server shows to anybody. From then on ssh takes that
    one key and no other (own.ts).
  - Agents never run as root there: an account of their own is made, else the person's is used, unless that is root.
  - What was done stays done. A run that stopped goes on from the step it stopped at.
  - A host key is kept only while its server is in the list, or a run for it may still go on (release): one that was set up afresh and is added
    again is asked about as any new one.
*/
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import type { Item, Thread } from "../../../contracts/src/index.ts";
import type { ComputerTool } from "../../../contracts/src/computers.ts";
import { COST } from "../../../contracts/src/tiers.ts";
import { VPS_STEPS, type VpsHello, type VpsLook, type VpsProblem, type VpsProblemKind, type VpsReady, type VpsRun, type VpsSafer, type VpsStepKey } from "../../../contracts/src/vps.ts";
import type { AlwaysOnKeeper } from "../always-on.ts";
import type { Computers } from "../computers.ts";
import type { Servers } from "../servers.ts";
import { lastLine, saidOf, sshArgs, type SshEnv } from "../ssh-env.ts";
import type { Store } from "../store.ts";
import { handOver, okPassword, type Ask } from "./ask.ts";
import { addressOf, best, fingerprint, hostOf, okUser, type HostKey, type OwnSsh, scanned, shown } from "./own.ts";
import { BOOTED, consoleLine, keepScript, keysOnlyScript, lingerScript, PROBE, readyScript, restartScript, signInScript, STAY, toolsLine, undoScript, updatesNow, updatesScript } from "./scripts.ts";

const LOOK_KEPT_MS = 10 * 60_000;
const RUN_KEPT_MS = 60 * 60_000;
/** Between the password and the script for sudo's shell: what comes before it is never run, whatever sudo took of it. */
const MARK = "#LINER-BEGIN";
const FRAME = `sudo -k -S -p '' sh -c 'while IFS= read -r l; do [ "$l" = "${MARK}" ] && exec sh -s; done'`;

type Exec = { code: number; stdout: string; stderr: string; missing?: boolean; timedOut?: boolean };
type Said = Exec & { said: Record<string, string> };
type Look = { host: string; port: number; user: string; key: HostKey; until: number };
/** How the person's account may change the system there: as root, by sudo unasked, or by sudo with the password. */
type Rights = "root" | "sudo" | "password";

type Live = {
  run: VpsRun;
  host: string;
  port: number;
  user: string;
  secret?: Buffer;
  kids: Set<ChildProcess>;
  /** Stops what goes now: a run of the computers' or the servers', or a hand-over. */
  stops: Set<() => void>;
  stopped?: boolean;
  endedAt?: number;
  /** When the app last asked for it, which it is kept an hour from. */
  askedAt?: number;
  /** Ended for good, with nothing to go on with: cancelled, or another server stands at its address now. */
  over?: true;
  /** Our key signed in as the person's account. */
  keyed?: boolean;
  /** The step to go on from. */
  at: VpsStepKey;
  probe?: Record<string, string>;
  rights?: Rights;
  updates?: number;
  /** Only keys signed in there as it was made ready. */
  keysOnly?: boolean;
  /** In this run the key was seen to work with passwords off. */
  proven?: boolean;
  /** What Liner Code runs as there, and what ssh calls it. */
  target?: string;
  serverId?: string;
  computerId?: string;
  /** The person's press on Done with their bots to go there, held until nothing restarts the server any more. */
  bots?: true;
};

class Stop extends Error {
  readonly problem: VpsProblem;
  /** The password has to be given once more. */
  readonly anew: boolean;
  /** How password sign-in stands there after a change of it that failed. */
  readonly stands?: Pick<VpsSafer, "keysOnly" | "returning" | "unsure">;
  constructor(kind: VpsProblemKind, message: string, o: { command?: string; anew?: boolean; stands?: Pick<VpsSafer, "keysOnly" | "returning" | "unsure"> } = {}) {
    super(message);
    this.problem = { kind, message, ...(o.command ? { command: o.command } : {}) };
    this.anew = Boolean(o.anew);
    this.stands = o.stands;
  }
}
const words = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 300);
const DENIED = /Permission denied|Too many authentication failures/i;
const EXPIRED = /password has expired|password change required|required to change your password|password expired/i;
const CHANGED = /REMOTE HOST IDENTIFICATION HAS CHANGED|Host key verification failed|Host key for .* has changed|No (\S+ )?host key is known/i;

/** The model a hello costs least on: what works, one on a key before a sign-in of the person's, then by price where that is known, else by a name that says quick. */
export function cheapest(tools: ComputerTool[]): { ref: string; label: string } | undefined {
  const cost = (ref: string) => COST.find(([, re]) => re.test(ref))?.[2] ?? (/flash|mini\b|nano|lite|haiku|small|air|fast|turbo/i.test(ref) ? 1 : 5);
  const all = tools.filter((t) => !t.why).flatMap((t) => t.models.map((m) => ({ ...m, rank: (t.doubt ? 200 : 0) + (t.kind === "signin" ? 100 : 0) + cost(m.ref.slice(m.ref.indexOf(":") + 1)) })));
  return all.sort((a, b) => a.rank - b.rank)[0];
}

export type VpsOptions = {
  own: OwnSsh;
  /** HOME (for the names of the person's SSH config) and PATH (where ssh is). */
  env: NodeJS.ProcessEnv;
  store: Pick<Store, "threads" | "timeline">;
  computers: () => Pick<Computers, "list" | "agents" | "startFor" | "dropMirror" | "command">;
  environments: () => Pick<SshEnv, "add" | "run" | "cancel" | "hosts" | "link" | "heardFrom" | "leaving">;
  servers: () => Pick<Servers, "add" | "run" | "cancel" | "list" | "ask" | "link" | "connected" | "moving" | "cant">;
  alwaysOn: () => Pick<AlwaysOnKeeper, "on"> | undefined;
  log?: (line: string) => void;
  now?: () => number;
  /** Waits, for a test. */
  waits?: Partial<typeof WAITS>;
};
const WAITS = {
  scanSec: 8,
  /** The whole of the sign-in with the password, the key's putting there included. */
  signInMs: 60_000,
  pollMs: 200,
  /** A model on its way there (OpenCode is fetched first), and its answer. */
  modelMs: 90_000,
  helloMs: 90_000,
  /** The way back of password sign-in, on the server. */
  undoSec: 300,
  proveMs: 60_000,
  /** The change itself: another one's lock may be waited for, and a minute for cron to be seen where there is no systemd. */
  changeMs: 240_000,
  /** How long it is asked again how the change stands, once something went wrong. */
  askMs: 30_000,
  updatesPollMs: 3000,
  updatesMs: 60 * 60_000,
  backMs: 5 * 60_000,
  backPollMs: 3000,
  idleMs: 60_000,
};

export class Vps {
  private o: VpsOptions;
  private now: () => number;
  private waits: typeof WAITS;
  private looks = new Map<string, Look>();
  private runs = new Map<string, Live>();

  constructor(o: VpsOptions) {
    this.o = o;
    this.now = o.now ?? Date.now;
    this.waits = { ...WAITS, ...(o.waits ?? {}) };
    o.own.heard = (target) => ((s) => s && this.release(s.host, s.port))(o.own.of(target));
  }

  private log(line: string) {
    (this.o.log ?? ((l: string) => console.error(l)))(`[vps] ${line}`);
  }

  /** Whether a computer or a server in the list is reached by `target`. */
  private used(target: string) {
    return this.o.computers().list().some((c) => c.ssh?.target === target) || this.o.servers().list().servers.some((s) => s.target === target);
  }
  private at(host: string, port: number) {
    return [...this.runs.values()].filter((l) => l.host === host && l.port === port);
  }
  /** What is kept to reach a server goes, once nothing in the list is reached by it, no run for it may go on, and one that is being forgotten has heard so. */
  private release(host: string, port: number) {
    if (this.at(host, port).some((l) => (!l.over && !l.run.ready) || this.atWork(l))) return;
    if (this.o.own.all().some((s) => s.host === host && s.port === port && (this.used(s.target) || this.o.environments().leaving(s.target)))) return;
    try {
      this.o.own.drop(host, port);
    } catch (e) {
      this.log(words(e));
    }
  }

  /** As the engine starts, before any line is made: what nothing uses any more goes. */
  begin() {
    try {
      this.o.own.mend([...this.o.computers().list().flatMap((c) => (c.ssh ? [c.ssh.target] : [])), ...this.o.servers().list().servers.map((s) => s.target)]);
      this.o.own.sweep((t) => this.used(t));
    } catch (e) {
      this.log(words(e));
    }
  }
  /** Bots whose press on Done still waited as the app quit set out now. */
  resume() {
    for (const s of this.o.own.all()) if (s.bots) void this.sendBots(s.target);
  }

  /** The engine is quitting: every ssh ends, every password goes. A change under way on a server undoes itself there. */
  stop() {
    for (const l of this.runs.values()) this.halt(l);
    this.looks.clear();
  }

  /* ---------------------------------------------------------------- before a run */

  /** A server that is in the list already, by its name there: any account on it, and what the person's SSH config calls it. One of ours at this very port that got only half its parts isn't: this goes on with it. */
  private listed(host: string, port: number): string | undefined {
    const named = new Map(this.o.environments().hosts().map((h) => [h.alias.toLowerCase(), (h.hostname ?? h.alias).toLowerCase()]));
    const at = (target: string) => {
      const h = hostOf(target);
      const real = named.get(target.toLowerCase()) ?? named.get(h) ?? h;
      return addressOf(real.includes(":") ? `[${real}]` : real)?.host ?? real;
    };
    const computers = this.o.computers().list().flatMap((c) => (c.ssh ? [{ name: c.name, target: c.ssh.target, part: "c" }] : []));
    const servers = this.o.servers().list().servers.map((s) => ({ name: s.name, target: s.target, part: "s" }));
    const here = [...computers, ...servers].filter((x) => at(x.target) === host);
    if (here.length && here.every((x) => this.o.own.of(x.target)?.port === port) && new Set(here.map((x) => x.part)).size < 2) return undefined;
    return here[0]?.name;
  }

  async look(p: { address?: unknown; user?: unknown }): Promise<VpsLook | { problem: VpsProblem }> {
    // Said first, as a server that bots can't live on is half of what this is for (servers.ts cant).
    const cant = this.o.servers().cant;
    if (cant) throw new Error(cant);
    const no = (kind: VpsProblemKind, message: string) => ({ problem: { kind, message } });
    const at = addressOf(p?.address);
    if (!at) return no("address", "That isn't a server's address. It looks like 203.0.113.25, or a name such as vps.example.com.");
    const user = typeof p.user === "string" ? p.user.trim() : p.user;
    if (!okUser(user)) return no("user", "That isn't a username on a server. It is often root or ubuntu.");
    const going = [...this.runs.values()].filter((l) => l.host === at.host && l.endedAt === undefined);
    // Both would be called the same, by ssh and in the list.
    if (going.some((l) => l.port !== at.port)) return no("other", `Another server at ${at.host} is being added now. Wait until that is done.`);
    if (!going.length) {
      const name = this.listed(at.host, at.port);
      if (name !== undefined) return no("listed", name);
    }
    const r = await this.scan(at.host, at.port);
    if (r.missing) return no("other", "There's no ssh on this computer's PATH.");
    const keys = scanned(r.stdout);
    const had = this.o.own.known(at.host, at.port);
    // The kind the person said yes to is the one looked for: a server that shows only others now isn't known to be the same.
    const key = keys.find((k) => k.type === had?.type) ?? best(keys);
    if (!key) return no("reach", `Nothing answered at ${shown(at.host, at.port)}.`);
    const same = had?.type === key.type && had.key === key.key;
    // Part of it is in the list, or a run goes to it now. Else nothing goes there any more, and the person is asked about this one as about any.
    if (had && !same && (this.at(at.host, at.port).some((l) => l.endedAt === undefined) || this.o.own.all().some((s) => s.host === at.host && s.port === at.port && this.used(s.target)))) return no("changed", `${shown(at.host, at.port)} isn't the server you said yes to before: its fingerprint is another one. If you set it up afresh since, forget it in the list, then add it again.`);
    const now = this.now();
    for (const [id, l] of this.looks) if (l.until <= now) this.looks.delete(id);
    const lookId = `vl_${randomBytes(9).toString("hex")}`;
    this.looks.set(lookId, { ...at, user, key, until: now + LOOK_KEPT_MS });
    return { lookId, address: shown(at.host, at.port), user, fingerprint: fingerprint(key), known: same };
  }

  private scan(host: string, port: number): Promise<{ stdout: string; missing?: boolean }> {
    return new Promise((ok) => execFile("ssh-keyscan", ["-T", String(this.waits.scanSec), "-p", String(port), "--", host], { env: this.o.env, timeout: this.waits.scanSec * 2000 + 4000, maxBuffer: 1024 * 1024 }, (e, stdout) => ok({ stdout: String(stdout ?? ""), ...((e as NodeJS.ErrnoException | null)?.code === "ENOENT" ? { missing: true } : {}) })));
  }

  line(): { line: string } {
    return { line: consoleLine(this.o.own.key()) };
  }

  /* ---------------------------------------------------------------- runs */

  private sweep() {
    const now = this.now();
    for (const [id, l] of this.runs) {
      if (l.endedAt === undefined || now - Math.max(l.endedAt, l.askedAt ?? 0) <= RUN_KEPT_MS || this.atWork(l)) continue;
      // A ready screen may stand open for hours, and what it offers works as long as its server is in the list.
      if (l.run.ready && this.used(l.target!)) continue;
      this.runs.delete(id);
      this.release(l.host, l.port);
    }
    if (this.runs.size && !this.sweeps) this.sweeps = setTimeout(() => ((this.sweeps = undefined), this.sweep()), 10 * 60_000).unref();
  }
  private sweeps?: NodeJS.Timeout;
  private get(id: unknown): Live {
    this.sweep();
    const l = typeof id === "string" ? this.runs.get(id) : undefined;
    if (!l) throw new Error("That run is over.");
    l.askedAt = this.now();
    return l;
  }
  private password(p: unknown): Buffer {
    // Never with a word of what it was.
    if (!okPassword(p)) throw new Error("That can't be a server's password: it is one line, of a thousand signs at most.");
    return Buffer.from(p, "utf8");
  }
  private wipe(l: Live) {
    l.secret?.fill(0);
    l.secret = undefined;
  }

  /** The person's yes to the fingerprint they were shown, and from here on the server hears from this computer. */
  start(p: { lookId?: unknown; password?: unknown }): { runId: string } {
    const look = typeof p?.lookId === "string" ? this.looks.get(p.lookId) : undefined;
    if (!look || look.until <= this.now()) throw new Error("That took a while, so the server has to be looked at again. Press Connect once more.");
    const going = [...this.runs.values()].find((l) => l.host === look.host && l.port === look.port && l.endedAt === undefined);
    if (going) return { runId: going.run.id };
    if ([...this.runs.values()].some((l) => l.host === look.host && l.endedAt === undefined)) throw new Error(`Another server at ${look.host} is being added now. Wait until that is done.`);
    const secret = p.password === undefined ? undefined : this.password(p.password);
    const had = this.o.own.known(look.host, look.port);
    // Another server than the one those runs were for: what they did isn't done on this one.
    if (had?.key !== look.key.key) for (const l of this.at(look.host, look.port)) if (!l.run.ready) l.over = true;
    this.o.own.accept(look.host, look.port, look.key);
    const id = `vr_${randomBytes(6).toString("hex")}`;
    const live: Live = { run: { id, address: shown(look.host, look.port), user: look.user, way: secret ? "password" : "key", steps: VPS_STEPS.map((key) => ({ key, state: "waiting" as const })) }, host: look.host, port: look.port, user: look.user, ...(secret ? { secret } : {}), kids: new Set(), stops: new Set(), at: "signin" };
    this.runs.set(id, live);
    void this.go(live);
    return { runId: id };
  }

  again(p: { runId?: unknown; password?: unknown }): { runId: string } {
    const l = this.get(p?.runId);
    if (l.over) throw new Error("That run is over.");
    if (l.endedAt === undefined) return { runId: l.run.id };
    if (l.run.ready) throw new Error("That server is ready already.");
    if (l.run.needsPassword) {
      if (p.password === undefined) throw new Error("Type the server's password again.");
      l.secret = this.password(p.password);
      if (l.keyed) this.typed.add(l);
    }
    delete l.run.needsPassword;
    delete l.run.problem;
    l.endedAt = undefined;
    l.stopped = false;
    // Looked at anew: what was missing there may have been put in since.
    l.probe = undefined;
    const from = VPS_STEPS.indexOf(l.at);
    l.run.steps.forEach((s, i) => (s.state = i < from ? "done" : "waiting"));
    void this.go(l);
    return { runId: l.run.id };
  }

  run(p: { runId?: unknown }): VpsRun {
    return structuredClone(this.get(p?.runId).run);
  }

  /** What goes here ends, and the password goes. What was put on the server stays, for the next try. */
  cancel(p: { runId?: unknown }): null {
    const l = typeof p?.runId === "string" ? this.runs.get(p.runId) : undefined;
    if (!l || l.run.ready) return null;
    if (l.endedAt === undefined) {
      this.halt(l);
      this.fails(l, new Stop("other", "Stopped."));
    }
    l.over = true;
    this.release(l.host, l.port);
    return null;
  }
  private halt(l: Live) {
    l.stopped = true;
    this.wipe(l);
    for (const s of [...l.stops]) s();
    for (const k of [...l.kids]) this.kill(k, "SIGTERM");
  }
  /** Each ssh leads a group of its own, with the program it asks for the password in it. */
  private kill(k: ChildProcess, signal: NodeJS.Signals) {
    try {
      process.kill(-k.pid!, signal);
    } catch {
      k.kill(signal);
    }
  }

  private fails(l: Live, e: unknown) {
    if (l.endedAt !== undefined) return;
    this.wipe(l);
    l.run.problem = e instanceof Stop ? e.problem : { kind: "other", message: words(e) };
    for (const s of l.run.steps) if (s.state === "working") s.state = "failed";
    // Before the key works, only the password gets in; and where sudo needs it, the server can't be made ready without.
    if (l.run.way === "password" && (!l.keyed || (e instanceof Stop && e.anew))) l.run.needsPassword = true;
    if (!l.keyed) l.at = "signin";
    l.endedAt = this.now();
    if (!l.stopped) this.log(`${l.run.address}: ${l.run.problem.message}`);
    this.sweep();
  }

  private async go(l: Live) {
    const step = async (key: VpsStepKey, work: () => Promise<void>) => {
      if (VPS_STEPS.indexOf(key) < VPS_STEPS.indexOf(l.at)) return;
      if (l.stopped) throw new Stop("other", "Stopped.");
      l.at = key;
      const s = l.run.steps.find((x) => x.key === key)!;
      s.state = "working";
      if (l.keyed && !l.probe) await this.proves(l);
      await work();
      if (l.stopped) throw new Stop("other", "Stopped.");
      s.state = "done";
    };
    let hello: VpsHello = { none: "failed" };
    try {
      if (l.run.way === "password" && !l.keyed) await this.signsIn(l);
      else
        await step("signin", () =>
          this.proves(l).catch((e: unknown) => {
            throw e instanceof Stop && e.problem.kind === "dropped" ? new Stop("reach", `Nothing answered at ${l.run.address}.`) : e;
          }),
        );
      await step("key", () => (l.keyed ? Promise.resolve() : this.proves(l)));
      await step("ready", () => this.readies(l));
      await step("install", () => this.installs(l));
      await step("stay", () => this.stays(l));
      await step("hello", async () => void (hello = await this.says(l)));
      l.run.ready = await this.facts(l, hello);
      l.endedAt = this.now();
    } catch (e) {
      this.fails(l, e);
    } finally {
      this.wipe(l);
    }
  }

  /* ---------------------------------------------------------------- ssh */

  private spawned(l: Live, args: string[], o: { input: string | Buffer; ms: number; env?: Record<string, string>; heard?: (stdout: string) => void }): Promise<Exec> {
    return new Promise((ok) => {
      if (l.stopped) return ok({ code: -1, stdout: "", stderr: "" });
      let done = false;
      let out = "";
      let err = "";
      let timedOut = false;
      // `detached`: with no terminal of its own ssh can ask nobody but the program it is told to.
      const child = spawn("ssh", args, { env: { ...this.o.env, ...(o.env ?? {}) }, stdio: ["pipe", "pipe", "pipe"], detached: true });
      const finish = (r: Exec) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        l.kids.delete(child);
        ok(r);
      };
      l.kids.add(child);
      const timer = setTimeout(() => ((timedOut = true), this.kill(child, "SIGKILL")), o.ms);
      child.stdout!.on("data", (b: Buffer) => void (out.length < 1024 * 1024 && ((out += b.toString("utf8")), o.heard?.(out))));
      child.stderr!.on("data", (b: Buffer) => void (err.length < 64 * 1024 && (err += b.toString("utf8"))));
      child.on("error", (e: NodeJS.ErrnoException) => finish({ code: -1, stdout: "", stderr: err, missing: e.code === "ENOENT" }));
      child.on("close", (code) => finish({ code: code ?? -2, stdout: out, stderr: err, timedOut }));
      child.stdin!.on("error", () => {});
      child.stdin!.end(o.input);
    });
  }

  /** A script there on our key, as `user`. What ssh itself failed on is a Stop. */
  private async script(l: Live, user: string, input: string | Buffer, ms: number, remote: string[] = ["sh", "-s"]): Promise<Said> {
    const r = await this.spawned(l, sshArgs(`${user}@${l.host}`, remote, this.o.own.way(user, l.host, l.port)), { input, ms });
    if (l.stopped) throw new Stop("other", "Stopped.");
    if (r.missing || r.code === 255 || r.code < 0) throw this.why(l, r);
    return { ...r, said: saidOf(r.stdout) };
  }
  private why(l: Live, r: Exec): Stop {
    const at = l.run.address;
    if (r.missing) return new Stop("other", "There's no ssh on this computer's PATH.");
    if (CHANGED.test(r.stderr)) return new Stop("changed", `${at}'s fingerprint isn't the one you said yes to, so Liner Code went no further.`);
    if (DENIED.test(r.stderr)) return new Stop("key", `${at} didn't take Liner Code's key.`);
    const tail = lastLine(r.stderr);
    return new Stop("dropped", tail ? `${at} stopped answering: ${tail}` : `${at} stopped answering.`);
  }

  /** A script in root's shell there, by whichever way the account has. */
  private rooted(l: Live, script: string, ms: number): Promise<Said> {
    if (l.rights === "root") return this.script(l, l.user, script, ms);
    if (l.rights === "sudo") return this.script(l, l.user, script, ms, ["sudo", "-n", "sh", "-s"]);
    if (l.rights === "password" && l.secret) {
      const input = Buffer.concat([l.secret, Buffer.from(`\n${MARK}\n${script}`)]);
      return this.script(l, l.user, input, ms, [FRAME]).finally(() => input.fill(0));
    }
    throw new Stop("other", `Liner Code has no right to change ${l.run.address}.`);
  }

  /* ---------------------------------------------------------------- the first three steps */

  /** signin, and the first half of key: one connection with the password, on which our key is put there. */
  private async signsIn(l: Live) {
    const state = (key: VpsStepKey) => l.run.steps.find((s) => s.key === key)!;
    if (!l.secret) throw new Stop("password", "Type the server's password again.");
    l.at = "signin";
    state("signin").state = "working";
    const at = l.run.address;
    let ask: Ask | undefined;
    const end = () => ask?.end();
    l.stops.add(end);
    let r: Exec;
    const inside = (out: string) => saidOf(out).in === "1";
    try {
      ask = await handOver(this.o.own.folder(), l.secret, this.o.env);
      if (l.stopped) throw new Stop("other", "Stopped.");
      const before = [...this.o.own.way(l.user, l.host, l.port), "-o", "BatchMode=no", "-o", "PreferredAuthentications=password,keyboard-interactive", "-o", "PubkeyAuthentication=no", "-o", "PasswordAuthentication=yes", "-o", "KbdInteractiveAuthentication=yes", "-o", "NumberOfPasswordPrompts=1", "-o", "IdentityAgent=none"];
      // ssh goes by the first word on an option, so BatchMode=no stands before sshArgs' own yes.
      r = await this.spawned(l, sshArgs(`${l.user}@${l.host}`, ["sh", "-s"], before), {
        input: signInScript(this.o.own.key()),
        ms: this.waits.signInMs,
        env: ask.env,
        heard: (out) => {
          if (l.stopped || state("signin").state === "done" || !inside(out)) return;
          state("signin").state = "done";
          state("key").state = "working";
          end();
        },
      });
    } finally {
      end();
      l.stops.delete(end);
    }
    if (l.stopped) throw new Stop("other", "Stopped.");
    const said = saidOf(r.stdout);
    if (!said.in) {
      if (r.missing || CHANGED.test(r.stderr)) throw this.why(l, r);
      const asked = ask.asked();
      if (EXPIRED.test(`${r.stderr}\n${r.stdout}`) || asked === "new") throw new Stop("expired", `${at} wants a new password for ${l.user} before it lets anyone work. Set one in your provider's web console, then come back with it.`);
      if (asked === "other") throw new Stop("other", `${at} asks for something besides the password, such as a code from a phone, which Liner Code can't give it. Add it without a password instead.`);
      if (DENIED.test(r.stderr) && !asked) throw new Stop("keys-only", `${at} takes no passwords, only keys.`);
      // The account's shell let nobody in (nologin), after sshd did: its exit is its own, never ssh's 255.
      if (r.code >= 0 && r.code !== 255 && !r.timedOut) throw this.mute(l, l.user);
      if (l.user === "root" && (DENIED.test(r.stderr) || (asked && /Connection (closed|reset)|Disconnected/i.test(r.stderr)))) throw new Stop("root-password", `${at} didn't take that password for root. Many servers never let root sign in with one.`);
      if (DENIED.test(r.stderr) || (asked && /Connection (closed|reset)|Disconnected/i.test(r.stderr))) throw new Stop("password", `${at} didn't take that password for ${l.user}.`);
      if (asked) throw new Stop("dropped", `${at} stopped answering while it looked at the password.`);
      if (/Connection (closed|reset)|closed by remote|kex_exchange/i.test(r.stderr)) throw new Stop("dropped", `${at} ended the connection before anyone could sign in.`);
      throw new Stop("reach", `Nothing answered at ${at}.`);
    }
    state("signin").state = "done";
    state("key").state = "working";
    if (said.fail) throw new Stop("other", `Liner Code couldn't write its key into ${l.user}'s home folder on ${at}. Is its disk full?`);
    if (!said.key) throw new Stop("dropped", `${at} stopped answering.`);
    // A new connection with the key alone: that it was written says nothing of whether it is taken.
    await this.proves(l).catch((e: unknown) => {
      if (!(e instanceof Stop) || e.problem.kind !== "key") throw e;
      if (said.loose) throw new Stop("other", `${at} doesn't take keys for ${l.user}, because other accounts there may write in its home folder.`, { command: "chmod go-w ~" });
      throw new Stop("other", `${at} takes the password, but not a key: signing in with keys is off there. Turn PubkeyAuthentication on in its SSH settings, then try again.`);
    });
    // Only sudo there may still want it, in the next step and no later.
    if (l.probe!.sudo !== "asks" || l.probe!.uid === "0") this.wipe(l);
    state("key").state = "done";
    l.at = "ready";
  }

  private mute(l: Live, user: string) {
    return new Stop("other", `${user} signed in to ${l.run.address}, but it runs no commands for that account. Add it with another account of yours there.`);
  }

  /** The key alone signs in, and says what the server is. */
  private async proves(l: Live) {
    const r = await this.script(l, l.user, PROBE, 45_000);
    if (!r.said.uid && r.code !== 0) throw this.mute(l, l.user);
    if (!r.said.done || !r.said.uid) throw new Stop("other", `The check on ${l.run.address} didn't finish${lastLine(r.stderr) ? `: ${lastLine(r.stderr)}` : "."}`);
    l.probe = r.said;
    l.keyed = true;
  }

  /** ready: Git and the like, and an account of Liner Code's own. */
  private async readies(l: Live) {
    const p = l.probe!;
    const at = l.run.address;
    const isRoot = p.uid === "0";
    l.rights = isRoot ? "root" : p.sudo === "free" ? "sudo" : undefined;
    let account = l.user;
    try {
      if (!l.rights && p.sudo === "asks" && l.secret && (await this.sudoTakes(l))) l.rights = "password";
      const makes = Boolean(l.rights) && p.os === "Linux" && Boolean(p.useradd);
      if (isRoot && !makes) throw new Stop("other", `Agents never run as root, and Liner Code can't make them an account of their own on ${at}. Add it with another account of yours there.`);
      if (makes) {
        const r = await this.rooted(l, readyScript(this.o.own.key()), 20 * 60_000);
        const tail = l.rights === "password" ? "" : lastLine(r.stderr);
        if (r.said.fail === "tools") throw new Stop("other", tail ? `Git and curl couldn't be put on ${at}: ${tail}` : `Git and curl couldn't be put on ${at}.`, { command: toolsLine(p.packages) });
        if (r.said.fail) throw new Stop("other", tail ? `Liner Code couldn't make its account on ${at}: ${tail}` : `Liner Code couldn't make its account on ${at}.`);
        if (!okUser(r.said.account)) throw new Stop("dropped", `${at} stopped answering while it was made ready.`);
        if (/^\d+$/.test(r.said.updates ?? "")) l.updates = Number(r.said.updates);
        l.keysOnly = r.said.keysonly === "1";
        account = (await this.letsIn(l, r.said.account)) ? r.said.account : l.user;
        if (account === l.user) {
          if (isRoot) throw new Stop("other", `${at} lets only certain accounts sign in, and ${r.said.account}, which Liner Code made for your agents, isn't one of them. Agents never run as root. Let ${r.said.account} in too (AllowUsers in its SSH settings), then try again.`);
          await this.rooted(l, lingerScript(l.user), 30_000);
        }
      } else if (/git|curl/.test(p.missing ?? "")) throw new Stop("other", `${at} has no ${/git/.test(p.missing) ? "Git" : "curl"}, and ${l.user} may not install it.`, { command: toolsLine(p.packages) });
    } catch (e) {
      // sudo's part isn't done, and the password goes now: the next try needs it.
      if (l.rights === "password" && e instanceof Stop) throw new Stop(e.problem.kind, e.problem.message, { command: e.problem.command, anew: true });
      throw e;
    } finally {
      this.wipe(l);
    }
    l.target = `${account}@${l.host}`;
    const other = this.o.own.of(l.target);
    if (other && other.port !== l.port && this.used(l.target)) throw new Stop("listed", hostOf(l.target));
    if (account === l.user) l.run.ownAccount = true;
    else delete l.run.ownAccount;
    // By now it is known whether it may be changed with nobody's password, which is all "Make it safer" goes by.
    this.o.own.keep({ target: l.target, host: l.host, port: l.port, admin: l.user, run: l.run.id, ...(l.rights === "root" || l.rights === "sudo" ? { root: l.rights } : {}) });
  }

  /** Whether sudo takes the password that signed in: a no is a right the account doesn't have, or, for one typed anew, a wrong one. */
  private async sudoTakes(l: Live): Promise<boolean> {
    const input = Buffer.concat([l.secret!, Buffer.from("\n")]);
    const r = await this.script(l, l.user, input, 45_000, ["env LC_ALL=C sudo -k -S -p '' true"]).finally(() => input.fill(0));
    if (r.code === 0) return true;
    // The one that signed in a moment ago is right. One typed for a try that began on the key may not be.
    if (this.typed.has(l) && /try again|incorrect password/i.test(r.stderr)) throw new Stop("password", `${l.run.address} didn't take that password for ${l.user}.`, { anew: true });
    return false;
  }
  /** Runs whose password was typed for a try that began at `ready`: nothing has shown it to be right. */
  private typed = new WeakSet<Live>();

  /** Whether the server lets an account in on our key. */
  private async letsIn(l: Live, user: string): Promise<boolean> {
    try {
      const r = await this.script(l, user, PROBE, 45_000);
      return Boolean(r.said.done) && r.said.uid !== "0";
    } catch (e) {
      if (e instanceof Stop && e.problem.kind === "key") return false;
      throw e;
    }
  }

  /* ---------------------------------------------------------------- Liner Code there */

  /** One of the two runs that put Liner Code there, followed to its end. Its problem in our words. */
  private async follows<T extends { problem?: { kind: string; message: string; command?: string } }>(l: Live, read: () => T, cancel: () => void, seen?: (r: T) => void): Promise<T> {
    l.stops.add(cancel);
    try {
      for (;;) {
        const r = read();
        // Its own words end in what to do in a terminal, which the screen says of every line it shows.
        if (r.problem?.kind === "linger") throw new Stop("other", `Liner Code on ${l.run.address} would stop when nobody is signed in there.`, { command: r.problem.command });
        if (r.problem) throw new Stop(r.problem.kind === "unreachable" ? "dropped" : "other", r.problem.message, { command: r.problem.command });
        seen?.(r);
        if ("serverId" in r || "computerId" in r) return r;
        await new Promise((ok) => setTimeout(ok, this.waits.pollMs));
        if (l.stopped) throw new Stop("other", "Stopped.");
      }
    } finally {
      l.stops.delete(cancel);
    }
  }

  /** install, and stay from the moment the second part starts there. The servers' part first: it is the larger, and says sooner what is wrong. */
  private async installs(l: Live) {
    const target = l.target!;
    const servers = this.o.servers();
    const environments = this.o.environments();
    if (!l.serverId || !servers.list().servers.some((s) => s.id === l.serverId)) {
      const { runId } = servers.add({ target, fetchNode: true });
      l.serverId = (await this.follows(l, () => servers.run({ runId }), () => void servers.cancel({ runId }))).serverId;
    }
    if (!l.computerId || !this.o.computers().list().some((c) => c.id === l.computerId)) {
      const { runId } = environments.add(target, true);
      const run = await this.follows(
        l,
        () => environments.run(runId),
        () => void environments.cancel(runId),
        (r) => {
          const [install, stay] = [l.run.steps[3], l.run.steps[4]];
          if (stay.state !== "waiting" || !r.steps.some((s) => s.key === "start" && s.state !== "waiting")) return;
          install.state = "done";
          stay.state = "working";
          // Where it goes on from if it stops now: stays() finishes this first.
          l.at = "stay";
        },
      );
      l.computerId = run.computerId;
    }
  }

  /** stay: looked at there, and put right once where the account may. */
  private async stays(l: Live) {
    await this.installs(l);
    const user = l.target!.slice(0, l.target!.lastIndexOf("@"));
    const at = l.run.address;
    let s = (await this.script(l, user, STAY, 45_000)).said;
    if (s.linger !== "yes" && (l.rights === "root" || l.rights === "sudo")) {
      await this.rooted(l, lingerScript(user), 30_000);
      s = (await this.script(l, user, STAY, 45_000)).said;
    }
    if (!s.done) throw new Stop("dropped", `${at} stopped answering.`);
    if (!s.systemd) throw new Stop("other", `Liner Code runs on ${at}, but it can't start by itself after a restart there: that server has no systemd for ${user}.`);
    if (s.linger !== "yes") throw new Stop("other", `Liner Code runs on ${at}, but it would stop when nobody is signed in there.`, { command: `sudo loginctl enable-linger ${user}` });
    if (s.server !== "enabled" || s.headless !== "enabled" || s.running !== "active") throw new Stop("other", `Liner Code was put on ${at}, but one of its parts isn't set to start by itself there. Try again.`);
  }

  /* ---------------------------------------------------------------- hello */

  /** A real answer from there, on the model that costs least. Whatever goes wrong with it, the server is ready. */
  private async says(l: Live): Promise<VpsHello> {
    const computers = this.o.computers();
    const id = l.computerId!;
    const sleep = () => new Promise((ok) => setTimeout(ok, this.waits.pollMs));
    let t: Thread | null = null;
    try {
      let model: ReturnType<typeof cheapest>;
      for (const until = this.now() + this.waits.modelMs; ; await sleep()) {
        if (l.stopped) return { none: "failed" };
        const there = computers.agents()[id];
        const coming = !there?.switches || there.tools.some((x) => x.why === "fetching");
        model = cheapest(there?.tools ?? []);
        // One on the person's own sign-in waits for those that run on a key.
        if (model && (!coming || !model.ref.match(/^(claude|codex):/))) break;
        if (!coming) {
          const why = there!.tools.find((x) => x.why)?.detail;
          return { none: "no-model", ...(why ? { why: why.slice(0, 300) } : {}) };
        }
        if (this.now() >= until) {
          if (model) break;
          return { none: "failed", why: "Its models weren't ready in time." };
        }
      }
      t = await computers.startFor({ computerId: id, title: "Hello", folder: "hello", agent: model.ref, access: "read", hush: true, message: "This is a check that you work from here. Use no tools and look at nothing. Answer with one short, friendly sentence that says hello and that you are working on their VPS now." });
      if (!t) return { none: "failed" };
      let still = 0;
      for (const until = this.now() + this.waits.helloMs; ; await sleep()) {
        if (l.stopped) return { none: "failed" };
        const now = this.o.store.threads.find((x) => x.id === t!.id);
        if (!now) return { none: "failed" };
        const items = this.o.store.timeline(t.id);
        const text = items.filter((x): x is Extract<Item, { kind: "text" }> => x.kind === "text" && !x.streaming && Boolean(x.text.trim())).at(-1)?.text;
        if (now.status !== "running") {
          if (text && now.status === "done") return { text: text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, 300), model: model.ref.slice(model.ref.indexOf(":") + 1), label: model.label };
          // Its last words may come a moment after its end.
          if (now.status === "done" && ++still * this.waits.pollMs < 3000) continue;
          const error = items.find((x): x is Extract<Item, { kind: "error" }> => x.kind === "error")?.message ?? now.problem?.message;
          return { none: "failed", ...(error ? { why: error.split("\n")[0].slice(0, 300) } : {}) };
        }
        if (this.now() >= until) return { none: "failed", why: "No answer came in time." };
      }
    } catch (e) {
      return { none: "failed", why: words(e) };
    } finally {
      const last = t && this.o.store.threads.find((x) => x.id === t!.id);
      try {
        if (last?.status === "running" || last?.status === "waiting") computers.command(last, "thread.stop", {});
        if (last) computers.dropMirror(last.id);
      } catch (e) {
        this.log(`${l.run.address}: ${words(e)}`);
      }
    }
  }

  private async facts(l: Live, hello: VpsHello): Promise<VpsReady> {
    const p = l.probe!;
    const there = await this.o.servers().ask(l.serverId!).catch(() => undefined);
    const sessions = this.o.computers().list().find((c) => c.id === l.computerId)?.facts?.maxAgents;
    const n = (x: string | undefined) => (Number(x) > 0 ? Number(x) : undefined);
    return {
      computerId: l.computerId!,
      serverId: l.serverId!,
      system: p.name ? `${p.name.split(/\s+/)[0]}${p.release ? ` ${p.release}` : ""}` : p.os || "Linux",
      ...(n(p.cores) ? { cores: n(p.cores) } : {}),
      ...(n(p.mem) ? { memory: n(p.mem) } : {}),
      ...(sessions ? { sessions } : {}),
      ...(there?.room !== undefined ? { bots: there.room } : {}),
      hello,
      ...(p.os === "Linux" && (l.rights === "root" || l.rights === "sudo") ? { safer: { at: "ask" as const, ...(l.keysOnly ? { keysOnly: true } : {}), ...(l.updates !== undefined ? { updates: l.updates } : {}) } } : {}),
    };
  }

  /* ---------------------------------------------------------------- make it safer */

  private atWork(l: Live) {
    return ["keys", "updates", "restart"].includes(l.run.ready?.safer?.at ?? "");
  }

  safer(p: { runId?: unknown }): null {
    if (typeof p?.runId === "string" && !this.runs.has(p.runId) && this.kept(p.runId)) throw new Error("Liner Code was restarted after it added that server, so it can't make it safer from here any more.");
    const l = this.get(p?.runId);
    const s = l.run.ready?.safer;
    if (!s) throw new Error("Liner Code has no right to change that server.");
    if (this.atWork(l) || s.at === "done") return null;
    // How passwords stand is as it was last known until the server has answered.
    for (const k of ["problem", "restartOwed"] as const) delete s[k];
    // Off before anyone pressed: only looked at, so what is said to go on is the rest.
    s.at = s.keysOnly && l.updates !== undefined ? "updates" : "keys";
    void this.makesSafer(l)
      .catch((e: unknown) => {
        s.problem = e instanceof Stop ? e.problem : { kind: "other", message: words(e) };
        const doubt = s.returning || s.unsure;
        if (e instanceof Stop && e.stands) {
          for (const k of ["keysOnly", "returning", "unsure"] as const) delete s[k];
          Object.assign(s, e.stands);
        } else if (doubt) {
          // It wasn't reached: by now passwords may be back, or not.
          delete s.returning;
          s.unsure = true;
        }
        s.at = "failed";
        this.log(`${l.run.address}: ${s.problem.message}`);
      })
      .finally(() => {
        l.endedAt = this.now();
        if (l.bots) void this.sendBots(l.target!);
        // Forgotten while this went on.
        this.release(l.host, l.port);
      });
    return null;
  }

  private async makesSafer(l: Live) {
    const s = l.run.ready!.safer!;
    if (!l.proven) {
      const { exceptions } = await this.keysOnly(l);
      l.proven = true;
      if (exceptions) s.exceptions = true;
      else delete s.exceptions;
    }
    s.keysOnly = true;
    delete s.returning;
    delete s.unsure;
    if (l.updates === undefined) return void (s.at = "done");
    s.at = "updates";
    const { count, restart } = await this.updates(l);
    s.updates = count;
    if (restart && !(await this.idle(l))) s.restartOwed = true;
    else if (restart) {
      s.at = "restart";
      await this.restarts(l);
      s.restarted = true;
    }
    s.at = "done";
  }

  /** `work` tried until it does, for `ms`: a server whose sshd reads its settings anew turns one away now and then. */
  private async holds<T>(l: Live, ms: number, work: () => Promise<T>): Promise<T> {
    for (const until = this.now() + ms; ; ) {
      try {
        return await work();
      } catch (e) {
        if (l.stopped || this.now() >= until) throw e;
        await new Promise((ok) => setTimeout(ok, 1000));
      }
    }
  }
  private users(l: Live) {
    return [...new Set([l.user, l.target!.slice(0, l.target!.lastIndexOf("@"))])];
  }
  private async signsInBoth(l: Live) {
    for (const u of this.users(l)) {
      const r = await this.script(l, u, 'echo "LINER done=1"\n', 20_000);
      if (!r.said.done) throw new Stop("other", `${u} couldn't work on ${l.run.address}.`);
    }
  }

  /**
    Password sign-in off, kept only once the key was seen to work after it (scripts.ts says how that holds there). Whatever goes wrong, the
    server is asked how it stands before anything is said of it: an answer that was lost may have been a yes.
  */
  private async keysOnly(l: Live, more = 1): Promise<{ exceptions: boolean }> {
    const at = l.run.address;
    const id = randomBytes(8).toString("hex");
    const proves = async () => {
      await this.signsInBoth(l);
      for (const u of this.users(l)) await this.refusesPasswords(l, u);
    };
    // Never from a server the key doesn't open at this moment.
    await this.signsInBoth(l);
    let already = false;
    /** It was asked to stay: from then on it may, whatever answer comes. */
    let kept = false;
    /** It said itself that it changed nothing, or that something else had it in hand. */
    let untouched = false;
    let busy = false;
    try {
      const r = await this.rooted(l, keysOnlyScript(this.waits.undoSec, id), this.waits.changeMs);
      already = r.said.already === "1";
      untouched = ["undo", "noconfig", "backup"].includes(r.said.fail ?? "");
      busy = r.said.fail === "busy";
      if (r.said.fail === "undo") throw new Stop("other", `Liner Code found no way on ${at} that would let passwords in again by itself if its key stopped working.`);
      if (r.said.fail === "busy") throw new Stop("other", `${at}'s SSH settings are being changed by something else now.`);
      const tail = lastLine(r.stderr);
      if (!already && (r.said.fail || !r.said.off)) throw new Stop("other", tail ? `${at}'s SSH settings didn't take the change: ${tail}` : `${at}'s SSH settings didn't take the change.`);
      const until = this.now() + this.waits.proveMs;
      await this.holds(l, this.waits.proveMs, proves);
      if (already) return { exceptions: r.said.exceptions === "1" };
      kept = true;
      const k = await this.holds(l, Math.max(0, until - this.now()), () => this.rooted(l, keepScript(id), 90_000));
      if (k.said.kept !== "yes") throw new Stop("other", `${at} went back to its settings of before.`);
      return { exceptions: k.said.exceptions === "1" };
    } catch (e) {
      // Only why it failed: how passwords stand is in the fields, which the app words.
      const no = (stands: NonNullable<Stop["stands"]>) => new Stop(e instanceof Stop ? e.problem.kind : "other", words(e), { stands });
      if (already) throw no({ keysOnly: true });
      if (untouched) throw no({});
      const now = l.stopped ? undefined : await this.holds(l, this.waits.askMs, () => this.rooted(l, undoScript(id), 150_000)).catch(() => undefined);
      const said = now?.said ?? {};
      if (said.kept === "yes") {
        // It stands, by its own word. The key is looked at once more, as that is what it stands on.
        if (await this.holds(l, this.waits.askMs, proves).then(() => true, () => false)) return { exceptions: said.exceptions === "1" };
        throw no({ keysOnly: true });
      }
      if (said.undone === "yes" && said.passwords === "off") {
        // Another computer turned them off meanwhile: what is left to do is to look whether our key works so.
        if (more) return this.keysOnly(l, more - 1);
        throw no({ keysOnly: true });
      }
      if (said.undone === "yes") throw no({});
      if (said.undone === "no") throw no({ returning: true });
      // Asked to stay with no answer since, or something else changes it there now.
      if (kept || busy || said.undone === "other") throw no({ unsure: true });
      throw no({ returning: true });
    }
  }

  /** What the server itself says it takes, to someone who offers no key: a password isn't in it any more. */
  private async refusesPasswords(l: Live, user: string) {
    const r = await this.spawned(l, sshArgs(`${user}@${l.host}`, ["true"], [...this.o.own.way(user, l.host, l.port), "-o", "PubkeyAuthentication=no", "-o", "PreferredAuthentications=password,keyboard-interactive"]), { input: "", ms: 20_000 });
    const ways = /Permission denied \(([^)]*)\)/.exec(r.stderr)?.[1];
    if (ways === undefined || /password|keyboard-interactive/.test(ways)) throw new Stop("other", `${l.run.address} still takes passwords.`);
  }

  /** The updates that wait, on their own there: a line that drops is made again and asks how they stand. */
  private async updates(l: Live): Promise<{ count: number; restart: boolean }> {
    const at = l.run.address;
    const started = await this.holds(l, this.waits.backMs, () => this.rooted(l, updatesScript(), 60_000));
    if (!started.said.started) throw new Stop("other", `The updates on ${at} didn't start.`);
    const end = this.now() + this.waits.updatesMs;
    for (;;) {
      await new Promise((ok) => setTimeout(ok, this.waits.updatesPollMs));
      const r = await this.holds(l, this.waits.backMs, () => this.rooted(l, updatesNow(), 30_000));
      const { code, count, restart } = r.said;
      if (code === "0") return { count: Number(count) || 0, restart: restart === "1" };
      const tail = lastLine(r.stderr);
      if (code) throw new Stop("other", tail ? `The updates on ${at} stopped halfway: ${tail}` : `The updates on ${at} stopped halfway.`);
      if (this.now() >= end) throw new Stop("other", `The updates on ${at} still aren't done. They go on there by themselves.`);
    }
  }

  /** Whether nothing of the person's works there, a session, a bot or a move of one: a restart would cut it. Waited for a little, then the restart is left to them. */
  private async idle(l: Live): Promise<boolean> {
    const busy = async () => this.o.store.threads.some((t) => t.remote?.computerId === l.computerId && t.status === "running") || this.o.servers().moving(l.serverId!) || Boolean((await this.o.servers().ask(l.serverId!).catch(() => undefined))?.busy);
    for (const until = this.now() + this.waits.idleMs; await busy(); await new Promise((ok) => setTimeout(ok, 1000))) if (l.stopped || this.now() >= until) return false;
    return true;
  }

  private async restarts(l: Live) {
    const at = l.run.address;
    const user = this.users(l).at(-1)!;
    const boot = (await this.holds(l, this.waits.backMs, () => this.script(l, user, BOOTED, 20_000))).said.boot;
    await this.rooted(l, restartScript(), 20_000);
    const servers = this.o.servers();
    const environments = this.o.environments();
    for (const until = this.now() + this.waits.backMs; ; ) {
      await new Promise((ok) => setTimeout(ok, this.waits.backPollMs));
      if (l.stopped) throw new Stop("other", "Stopped.");
      try {
        await this.signsInBoth(l);
        const s = (await this.script(l, user, BOOTED, 20_000)).said;
        if (s.boot && s.boot !== boot && s.server === "active" && s.headless === "active") {
          // The lines wait longer between tries the longer it was away: asked now.
          if (!servers.connected(l.serverId!)) servers.link(l.serverId!);
          if (!environments.heardFrom(l.computerId!)) await environments.link(l.computerId!);
          if (servers.connected(l.serverId!) && environments.heardFrom(l.computerId!)) return;
        }
      } catch {
        // still on its way
      }
      if (this.now() >= until) throw new Stop("dropped", `${at} was restarted for its updates and hasn't come all the way back yet. Look at it on your provider's page.`);
    }
  }

  /* ---------------------------------------------------------------- done */

  /** The server a run added, by what is written down of it. */
  private kept(runId: unknown): string | undefined {
    return this.o.own.all().find((s) => s.run !== undefined && s.run === runId)?.target;
  }

  done(p: { runId?: unknown; bots?: unknown }): null {
    this.sweep();
    const l = typeof p?.runId === "string" ? this.runs.get(p.runId) : undefined;
    // The app may have started anew under an open ready screen: the server's own entry names the run then.
    const target = l ? l.target : this.kept(p?.runId);
    if (l ? !l.run.ready : !target || !this.used(target)) throw new Error(l ? "That server isn't ready yet." : "That run is over.");
    if (l) l.askedAt = this.now();
    if (p.bots !== true) return null;
    // Written down first: a press isn't lost with the app, which may quit while the server restarts.
    const s = this.o.own.of(target!);
    if (s) this.o.own.keep({ ...s, bots: true });
    if (l) l.bots = true;
    if (!l || !this.atWork(l)) void this.sendBots(target!);
    return null;
  }
  private async sendBots(target: string) {
    const serverId = this.o.servers().list().servers.find((s) => s.target === target)?.id;
    try {
      if (serverId) await this.o.alwaysOn()?.on({ serverId });
    } catch (e) {
      this.log(`${hostOf(target)}: ${words(e)}`);
    }
    const s = this.o.own.of(target);
    if (s) this.o.own.keep((({ bots: _, ...rest }) => rest)(s));
    for (const l of this.runs.values()) if (l.target === target) l.bots = undefined;
  }
}
