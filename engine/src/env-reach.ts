/*
  What the app opens on a computer it reaches over SSH, for one of the sessions there: a Terminal, and a site that computer serves to itself.
  Both go through the person's own `ssh` (or the key Liner Code made for a server added with its password, vps/own.ts), as the person could by
  hand, and never through the inbox: nothing the computer says can open either. A computer paired with a code, or one at Instabox, has neither.

  A Terminal is `ssh` itself, run in the app's Terminal in place of a shell of this Mac's, so that it ends where the login there ends and never
  leaves the person typing into this Mac. A site is `ssh -L` from a free port of 127.0.0.1 to a port of that computer's own localhost, one for
  each port asked for, made as the Browser opens it and let go with the engine, the computer, or for newer ones.
*/
import { spawn, type ChildProcess } from "node:child_process";
import { connect, createServer } from "node:net";
import type { Computer, SshProblem } from "../../contracts/src/computers.ts";
import { okTarget, sshArgs } from "./ssh-env.ts";

/** What this needs of SshEnv: who reaches a target, with what in front, and how a failure is said. */
export type ReachVia = {
  readonly sshBin: string;
  readonly env: NodeJS.ProcessEnv;
  route(target: string): unknown;
  before(target: string): string[];
  lost(target: string): string | undefined;
  why(target: string, r: { code: number; stderr: string; missing?: boolean; timedOut?: boolean }): SshProblem;
};
type Forward = { child?: ChildProcess; port: number; opening?: Promise<number>; used: number; /** Let go of, maybe before its ssh was there to end. */ over?: true };

/** The most sites of one computer open here at once: the one used longest ago goes for another. */
const FORWARDS_MAX = 8;
/** How long a line may take to be there. */
const OPEN_MS = 20_000;
/** Seen dead after about a minute, as every line to that computer is. */
const ALIVE = ["-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=4", "-o", "ControlPath=none"];

/** One word for a shell, whatever is in it. */
export const quoted = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** What ssh runs for a Terminal: the login's own shell, in the session's folder where it is still there. Through sh, as the login's shell may be one that reads none of this. */
export function shellThere(folder: string | undefined): string {
  const cd = folder && folder.startsWith("/") && !/[\u0000-\u001f]/.test(folder) ? `cd -- ${quoted(folder)} 2>/dev/null || cd; ` : "";
  return `exec sh -c ${quoted(`${cd}exec "\${SHELL:-/bin/sh}" -l`)}`;
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const a = s.address();
      s.close(() => resolve(typeof a === "object" && a ? a.port : 0));
    });
  });
const answers = (port: number) =>
  new Promise<boolean>((resolve) => {
    const s = connect({ port, host: "127.0.0.1" });
    const end = (ok: boolean) => (s.destroy(), resolve(ok));
    s.once("connect", () => end(true));
    s.once("error", () => end(false));
    s.setTimeout(2000, () => end(false));
  });

export class EnvReach {
  private via: ReachVia;
  private forwards = new Map<string, Map<number, Forward>>();
  private stopped = false;
  constructor(via: ReachVia) {
    this.via = via;
  }

  /** Whether this Mac's own ssh reaches it (Computer.shell). */
  can(target: string): boolean {
    return okTarget(target) && !this.via.route(target) && !this.via.lost(target);
  }
  private target(c: Pick<Computer, "name" | "ssh"> | undefined): string {
    if (!c) throw new Error("That computer isn't paired with this Mac any more.");
    if (!c.ssh || this.via.route(c.ssh.target)) throw new Error(`This Mac can't open that on ${c.name}: it isn't reached over SSH.`);
    const lost = this.via.lost(c.ssh.target);
    if (lost) throw new Error(lost);
    return c.ssh.target;
  }

  /** The program a Terminal there is (surfaces.ts Terminals.open `program`). ssh takes the first value it is given of an option, so the terminal is asked for ahead of sshArgs' own word against one. */
  terminal(c: Pick<Computer, "name" | "ssh"> | undefined, folder?: string): string[] {
    const target = this.target(c);
    return [this.via.sshBin, ...sshArgs(target, [shellThere(folder)], [...this.via.before(target), ...ALIVE, "-o", "RequestTTY=force"])];
  }

  /** A port here that is `port` of that computer's own localhost. The same one while the engine runs, also after its line dropped and was made again. */
  async site(id: string, c: Pick<Computer, "name" | "ssh"> | undefined, port: unknown): Promise<number> {
    const target = this.target(c);
    if (typeof port !== "number" || !Number.isInteger(port) || port < 1024 || port > 65_535) throw new Error(`That isn't a port on ${c!.name} a page can be opened from.`);
    const mine = this.forwards.get(id) ?? new Map<number, Forward>();
    this.forwards.set(id, mine);
    let f = mine.get(port);
    if (!f) {
      const oldest = [...mine].sort((a, b) => a[1].used - b[1].used)[0];
      if (mine.size >= FORWARDS_MAX && oldest) this.end(mine, oldest[0]);
      mine.set(port, (f = { port: 0, used: 0 }));
    }
    f.used = Date.now();
    if (f.child && f.child.exitCode === null && f.child.signalCode === null && !f.opening) return f.port;
    const line = f;
    line.opening ??= this.open(target, line, port).finally(() => (line.opening = undefined));
    return line.opening;
  }

  private async open(target: string, f: Forward, port: number): Promise<number> {
    f.port ||= await freePort();
    if (f.over || this.stopped) throw new Error("That page was closed before it opened.");
    let err = "";
    let missing = false;
    const child = spawn(this.via.sshBin, sshArgs(target, [], [...this.via.before(target), ...ALIVE, "-N", "-o", "ExitOnForwardFailure=yes", "-L", `127.0.0.1:${f.port}:localhost:${port}`]), { env: this.via.env, stdio: ["ignore", "ignore", "pipe"] });
    f.child = child;
    let over = false;
    child.stderr?.on("data", (b: Buffer) => void (err.length < 16_384 && (err += b.toString("utf8"))));
    child.on("error", (e: NodeJS.ErrnoException) => void ((missing = e.code === "ENOENT"), (over = true)));
    child.on("close", () => (over = true));
    const until = Date.now() + OPEN_MS;
    while (!over && !this.stopped && Date.now() < until) {
      // ssh listens here only once it is signed in there: what answers before that is not it, and its own start then fails.
      if (await answers(f.port)) {
        if (!over) return f.port;
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    child.kill("SIGTERM");
    // Another program may have taken the port meanwhile: the next try has one of its own.
    f.port = 0;
    throw new Error(this.via.why(target, { code: 255, stderr: err, missing, timedOut: !over }).message);
  }

  private end(mine: Map<number, Forward>, port: number) {
    const f = mine.get(port);
    mine.delete(port);
    if (f) f.over = true;
    f?.child?.kill("SIGTERM");
  }
  /** Every site of one computer closed: it was forgotten. */
  leave(id: string) {
    const mine = this.forwards.get(id);
    for (const p of [...(mine?.keys() ?? [])]) this.end(mine!, p);
    this.forwards.delete(id);
  }
  stop() {
    this.stopped = true;
    for (const id of [...this.forwards.keys()]) this.leave(id);
  }
}
