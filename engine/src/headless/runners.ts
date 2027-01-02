/*
  The agent tools a headless computer runs its endpoints through, fetched only when an endpoint that needs one is turned on:
  every endpoint, and OpenCode Go, runs through OpenCode 2. Claude Code's own binary (the Agent SDK's platform package, which the
  package leaves out) can be fetched too, though no endpoint asks for it any more. The engine finds each through
  LINER_BIN_<TOOL>, which exec.ts which() reads before PATH.

  OpenCode is OpenCode 2 only, the one the engine's server driver was last checked on: one set by LINER_BIN_OPENCODE or on
  PATH is used when its --version says 2 or later, and anything below 2 is refused. Otherwise OPENCODE_VERSION is fetched
  from OpenCode's own GitHub releases (it isn't on npm), as its installer gets it but with Node's fetch and no shell: the
  archive for this platform, checked against the SHA-256 pinned below (from the release's SHA256SUMS), unpacked into
  <home>/runners/opencode-<version>/. OpenCode keeps its data under <home>/runners/opencode-home (XDG_DATA_HOME, STATE, CACHE
  for the whole daemon, so the engine's own reads of OpenCode's files look in the same place), and it's started once on its
  own (`opencode models`) before the first session, so two processes never set up its database at the same moment.
  Claude Code's binary comes from npm, pinned to the SDK's version.

  Liner Code Cli is fetched the same way from its own releases, only where the person asked for it: on a computer of theirs, and on
  the Mac (liner-cli-own.ts). None on PATH stands in for it, as nothing says which version that is or whose settings it has.
  The pinned version is the least this Liner Code runs. On the Mac a newer one takes its place between two releases of Liner Code
  (updateCli, asked for by updates.ts), once it has answered as this one needs it to.
*/
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, chmodSync, constants, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebStream } from "node:stream/web";
import { ENDPOINT_TOOL, linerCliFits, newerVersion, type EndpointProtocol } from "../../../contracts/src/index.ts";
import { binVar, run, which } from "../exec.ts";
import { linerCliVersion, saidByCli } from "../providers/liner-cli.ts";

export type RunnerId = "opencode" | "claude" | "liner-cli";
/** The OpenCode fetched when none of 2 or later is there. */
export const OPENCODE_VERSION = "2.4.3";
/** Where OpenCode's releases are (its installer's own source). LINER_OPENCODE_RELEASES may name a mirror holding the same files. */
export const OPENCODE_RELEASES = "https://github.com/anomalyco/opencode/releases/download";
/** Each archive's SHA-256, from the v2.4.3 release's SHA256SUMS: what's fetched must be exactly this. */
export const OPENCODE_SHA256: Record<string, string> = {
  "opencode-linux-x64.tar.gz": "1bf509e8055b00693bf14d1623fd74712a7c6c107565e2acf38044944e7535d7",
  "opencode-linux-x64-baseline.tar.gz": "1bf509e8055b00693bf14d1623fd74712a7c6c107565e2acf38044944e7535d7",
  "opencode-linux-x64-musl.tar.gz": "c20fcaac71aec0b6d34c474f5679406862e4cd6dd307a10a2fc8f59b229ac09f",
  "opencode-linux-x64-baseline-musl.tar.gz": "c20fcaac71aec0b6d34c474f5679406862e4cd6dd307a10a2fc8f59b229ac09f",
  "opencode-linux-arm64.tar.gz": "6c7390a391917b0c241a1530b2efb40ac7255d9a2c49dd363f5c7dc8178adaeb",
  "opencode-linux-arm64-musl.tar.gz": "25523be398c27925efb7265a1834e8544eec9f95ebbf33583ed268f81f726979",
  "opencode-darwin-arm64.zip": "81a7abcf4587e2d48ff814206a41ae9ff3937efec155eb4e74d4ba034e678233",
  "opencode-darwin-x64.zip": "59b31589021b96f6817e04c6e4d0ca5ee929233a39e11aec35f1fb89b8277aac",
  "opencode-darwin-x64-baseline.zip": "ca22a1deb848ed90fd2bed5536f9ad0257c7273313132f7e3a40bb4461fec098",
};
/** The Liner Code Cli this Liner Code runs, from its own releases. LINER_CLI_RELEASES may name a mirror holding the same files. */
export const LINER_CLI_VERSION = "0.10.0";
export const LINER_CLI_REPO = "lynnarize/Liner-Code-CLI";
export const LINER_CLI_RELEASES = `https://github.com/${LINER_CLI_REPO}/releases/download`;
/** The SHA-256 of its archive for each system it has a build for (contracts LINER_CLI_SYSTEMS), by the release's own name for that system. */
export const LINER_CLI_SHA256: Record<string, string> = {
  "linux-x64": "07ea60f7e41ab65f50b522b767a6fa5bc31ef7ca7dbd84c91aa5a44227b9d7a4",
  "macos-arm64": "d421663447797596e49295b50bd5bb06962b09e566dbbe8e9ff98f166c2c643b",
};
/** What Liner Code Cli calls this system in its releases; undefined for one it has no build for. Alpine's C library runs none of them. */
export function linerCliSystem(platform: string = process.platform, arch: string = process.arch, onMusl = musl()): string | undefined {
  const system = `${platform === "darwin" ? "macos" : platform === "win32" ? "windows" : platform}-${arch}`;
  return linerCliFits(platform, arch) && !(platform === "linux" && onMusl) ? system : undefined;
}
/** What it needs, for a system that has no build or can't run the one it has. */
export const LINER_CLI_NEEDS = "It needs a Mac with Apple Silicon and macOS 15, or Linux on an Intel or AMD processor from about 2022 on (Ubuntu 22.04, Debian 12)";
/**
  The Agent SDK the engine is built with: its platform binary must be the same version. A test (headless-runners) holds it
  to engine/package.json's pin, so a bump that forgets it fails there.
*/
export const SDK_VERSION = "0.3.310";

/** Which runner an endpoint of this protocol needs: the tool that runs it (contracts ENDPOINT_TOOL), OpenCode for each. */
export const runnerFor = (protocol: EndpointProtocol) => ENDPOINT_TOOL[protocol] as RunnerId;

/** Whether this Node runs on musl (Alpine), whose binaries are builds of their own. */
const musl = () => process.platform === "linux" && !(process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined)?.header?.glibcVersionRuntime;
/** An x64 processor without AVX2 takes OpenCode's baseline build, as its installer decides. */
function baseline(platform: string, arch: string) {
  if (arch !== "x64") return false;
  try {
    if (platform === "linux") return !/\bavx2\b/i.test(readFileSync("/proc/cpuinfo", "utf8"));
    if (platform === "darwin") return execFileSync("sysctl", ["-n", "hw.optional.avx2_0"], { encoding: "utf8", timeout: 5000 }).trim() !== "1";
  } catch {
    return false;
  }
  return false;
}

/** OpenCode's release archive for a platform, as its installer names it; null for one it has none for. */
export function opencodeAsset(platform: string = process.platform, arch: string = process.arch, o: { musl?: boolean; baseline?: boolean } = {}): string | null {
  if ((platform !== "linux" && platform !== "darwin") || (arch !== "x64" && arch !== "arm64")) return null;
  const onMusl = platform === "linux" && (o.musl ?? musl());
  const base = arch === "x64" && (o.baseline ?? baseline(platform, arch));
  return `opencode-${platform}-${arch}${base ? "-baseline" : ""}${onMusl ? "-musl" : ""}${platform === "linux" ? ".tar.gz" : ".zip"}`;
}

/** The npm package that holds Claude Code's binary, pinned. */
export const claudePackage = (platform: string = process.platform, arch: string = process.arch, onMusl = musl()) => `@anthropic-ai/claude-agent-sdk-${platform}-${arch}${onMusl ? "-musl" : ""}@${SDK_VERSION}`;

/** Where a version of Liner Code Cli is once fetched, and which version a path of those is. */
export const cliBin = (dir: string, version: string, platform: string = process.platform) => join(dir, `liner-cli-${version}`, platform === "win32" ? "liner-code.exe" : "liner-code");
export const cliVersionAt = (path: string | undefined) => /^liner-cli-(\d+\.\d+\.\d+)$/.exec(basename(dirname(path ?? "")))?.[1];
/** A version's archive for this system in its releases: undefined where there is no build for it. */
export function linerCliArchive(version: string, env: NodeJS.ProcessEnv) {
  const system = linerCliSystem();
  const name = `liner-code-cli-${version}-${system}`;
  return system ? { system, asset: `${name}.tar.gz`, url: `${(env.LINER_CLI_RELEASES || LINER_CLI_RELEASES).replace(/\/+$/, "")}/v${version}/${name}.tar.gz`, inside: `${name}/liner-code` } : undefined;
}

/** Where a runner's program is once fetched into `dir` (<home>/runners). */
export function binIn(dir: string, id: RunnerId, platform: string = process.platform, arch: string = process.arch, onMusl = musl()) {
  if (id === "opencode") return join(dir, `opencode-${OPENCODE_VERSION}`, "opencode");
  if (id === "liner-cli") return cliBin(dir, LINER_CLI_VERSION, platform);
  return join(dir, "node_modules", "@anthropic-ai", `claude-agent-sdk-${platform}-${arch}${onMusl ? "-musl" : ""}`, platform === "win32" ? "claude.exe" : "claude");
}

/** OpenCode's own folders under the home, for the whole daemon's environment: its database, its sign-ins (auth.json), its caches. */
export const opencodeHome = (dir: string) => join(dir, "opencode-home");
export const opencodeDirs = (dir: string) => ({ XDG_DATA_HOME: join(opencodeHome(dir), "data"), XDG_STATE_HOME: join(opencodeHome(dir), "state"), XDG_CACHE_HOME: join(opencodeHome(dir), "cache") });
/** Where OpenCode keeps its sign-ins under those folders: the Go key goes here, 0600. */
export const opencodeAuth = (dir: string) => join(opencodeDirs(dir).XDG_DATA_HOME, "opencode", "auth.json");

const runs = (p: string) => {
  try {
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/**
  What to do for a runner: use one that's there (set by LINER_BIN_<TOOL>, fetched before into `dir`, or on PATH), refuse one
  set by hand that's too old, or get it: OpenCode from its release (`fetch`), Claude Code's binary with npm (`install`).
*/
export type Decision = { use: string; from: "env" | "runners" | "path" } | { install: string[] } | { fetch: Fetched } | { refuse: string };
/** A release's archive: where it is, what it has to be, and where in it the program is. */
export type Fetched = { asset: string; url: string; sha256: string; inside?: string };
/** A program's major version from its --version, or undefined. */
export type MajorOf = (path: string, env: NodeJS.ProcessEnv) => Promise<number | undefined>;
const majorOf: MajorOf = async (path, env) => {
  const r = await run(path, ["--version"], { env, timeout: 15_000 });
  const m = /(\d+)\.\d+\.\d+/.exec(r.stdout);
  return r.code === 0 && m ? Number(m[1]) : undefined;
};
export async function decide(id: RunnerId, dir: string, env: NodeJS.ProcessEnv, major: MajorOf = majorOf): Promise<Decision> {
  const set = env[binVar(id)];
  // One this daemon set itself (a fetched runner, last time round) is looked at again below, as fetched.
  // So is the Liner Code Cli of an earlier Liner Code, in use until this one's is here (own-cli.ts).
  if (set && runs(set) && set !== binIn(dir, id) && !(id === "liner-cli" && set.startsWith(join(dir, "liner-cli-")))) {
    if (id === "opencode" && ((await major(set, env)) ?? 0) < 2) return { refuse: `${set}, set by LINER_BIN_OPENCODE, isn't OpenCode 2 or later, and Liner headless runs only OpenCode 2. Unset it to have OpenCode ${OPENCODE_VERSION} fetched.` };
    return { use: set, from: "env" };
  }
  // A newer one that took the pinned one's place by itself (updateCli) is what there is to use, not an older one to replace.
  if (id === "liner-cli" && set && runs(set) && newerVersion(cliVersionAt(set), LINER_CLI_VERSION)) return { use: set, from: "runners" };
  const mine = binIn(dir, id);
  if (runs(mine)) return { use: mine, from: "runners" };
  if (id === "liner-cli") {
    const archive = linerCliArchive(LINER_CLI_VERSION, env);
    if (!archive) return { refuse: `Liner Code Cli has no build for ${process.platform} ${process.arch}. ${LINER_CLI_NEEDS}.` };
    const { system, ...from } = archive;
    return { fetch: { ...from, sha256: env.LINER_CLI_SHA256 || LINER_CLI_SHA256[system] } };
  }
  // Only the name on PATH: LINER_BIN_<TOOL> was looked at above. An OpenCode below 2 there is passed over, and one fetched.
  const onPath = which(id, { ...env, [binVar(id)]: undefined });
  if (onPath && (id !== "opencode" || ((await major(onPath, env)) ?? 0) >= 2)) return { use: onPath, from: "path" };
  if (id === "claude") return { install: ["install", "--prefix", dir, "--no-audit", "--no-fund", "--include=optional", claudePackage()] };
  const asset = opencodeAsset();
  if (!asset) return { refuse: `OpenCode has no build for ${process.platform} ${process.arch}.` };
  const sha256 = env.LINER_OPENCODE_SHA256 || OPENCODE_SHA256[asset];
  return { fetch: { asset, url: `${(env.LINER_OPENCODE_RELEASES || OPENCODE_RELEASES).replace(/\/+$/, "")}/v${OPENCODE_VERSION}/${asset}`, sha256 } };
}

export type RunnerState = { state: "ready"; path: string; from: "env" | "runners" | "path" } | { state: "installing"; /** It isn't on this computer yet: it is being downloaded, which may take minutes. Without, it is only found and started once. */ download?: true } | { state: "failed"; error: string };
/** How npm is run: the real one, or a test's. */
export type Npm = (args: string[], env: NodeJS.ProcessEnv) => Promise<{ code: number; stderr: string }>;
const realNpm: Npm = (args, env) => run(process.platform === "win32" ? "npm.cmd" : "npm", args, { env, timeout: 15 * 60_000 });
/** How OpenCode is started once before its first session: the real one, or a test's. */
export type Warm = (path: string, env: NodeJS.ProcessEnv) => Promise<{ code: number; stderr: string }>;
/** --standalone: OpenCode 2's `models` would otherwise start its background service, which stays running after it. */
const realWarm: Warm = (path, env) => run(path, ["models", "--standalone"], { env, timeout: 120_000 });

/** Fetches a URL into a file (following GitHub's redirect to its storage), never through a shell. */
async function download(url: string, file: string) {
  const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20 * 60_000) });
  if (!r.ok || !r.body) throw new Error(`${new URL(url).host} answered ${r.status} for ${url}`);
  await pipeline(Readable.fromWeb(r.body as unknown as WebStream), createWriteStream(file, { mode: 0o600 }));
}
const sha256Of = async (file: string) => {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(file)) h.update(chunk as Buffer);
  return h.digest("hex");
};
const unpack = (archive: string, into: string) =>
  new Promise<void>((resolve, reject) =>
    execFile(archive.endsWith(".zip") ? "unzip" : "tar", archive.endsWith(".zip") ? ["-q", "-o", archive, "-d", into] : ["-xzf", archive, "-C", into], { timeout: 5 * 60_000 }, (err, _out, stderr) => (err ? reject(new Error(String(stderr || err.message).trim().slice(0, 300))) : resolve())),
  );

/** What each fetched program is called to the person. */
const NAMES: Record<RunnerId, string> = { opencode: "OpenCode", claude: "Claude Code", "liner-cli": "Liner Code Cli" };
/** Gets a program's release archive, checks its SHA-256, and puts the program where binIn says, or at `target` once `fits` let it. Throws a sentence. */
export async function fetchProgram(id: RunnerId, dir: string, f: Fetched, target = binIn(dir, id), fits?: (program: string, work: string) => Promise<void>) {
  const inside = f.inside ?? id;
  const work = join(dir, `.fetch-${process.pid}`);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true, mode: 0o700 });
  try {
    const archive = join(work, f.asset);
    await download(f.url, archive);
    const got = await sha256Of(archive);
    if (!f.sha256) throw new Error(`there's no SHA-256 to check ${f.asset} against, so it wasn't used`);
    if (got !== f.sha256) throw new Error(`${f.asset} isn't the file ${NAMES[id]} published (its SHA-256 is ${got}, not ${f.sha256}), so it wasn't used`);
    const out = join(work, "out");
    mkdirSync(out, { mode: 0o700 });
    await unpack(archive, out);
    if (!existsSync(join(out, inside))) throw new Error(`${f.asset} has no ${inside} program in it`);
    chmodSync(join(out, inside), 0o755);
    await fits?.(join(out, inside), work);
    mkdirSync(join(target, ".."), { recursive: true, mode: 0o700 });
    renameSync(join(out, inside), target);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** A release of Liner Code Cli that this Liner Code can't drive: it waits for the next Liner Code. */
export class NeedsNewerApp extends Error {}
const HELLO = `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: "liner-code", title: "Liner Code", version: "0" } } })}\n`;
/**
  Whether a newer Liner Code Cli may take the place of the one here: it starts, is the version its release says, and answers as this Liner
  Code drives it. `pipe` is the number of that agreement (acp.ts): a release that would break an older Liner Code raises it, and is
  left alone here until a Liner Code that knows the new one is out. What a release only adds it says beside it, and is never used unknown.
*/
async function cliFits(program: string, version: string, env: NodeJS.ProcessEnv, work: string) {
  const said = linerCliVersion((await run(program, ["--version"], { env, timeout: 15_000 })).stdout);
  if (!said) throw new Error(`it doesn't run on this computer. ${LINER_CLI_NEEDS}`);
  if (said !== version) throw new Error(`the program in it says it is ${said}`);
  // A home of its own, so a look at it changes nothing of the one in use.
  const r = await run(program, ["acp"], { env: { ...env, LINER_CODE_CLI_HOME: work }, timeout: 15_000, input: HELLO });
  let hello: { protocolVersion?: number; agentCapabilities?: Record<string, unknown> } | undefined;
  for (const line of r.stdout.split("\n")) {
    try {
      const m = JSON.parse(line) as { id?: number; result?: typeof hello };
      if (m.id === 1) hello = m.result;
    } catch {
      // not one of its messages
    }
  }
  if (!hello) throw new Error("it didn't answer when it was started");
  if (hello.protocolVersion !== 1 || saidByCli(hello.agentCapabilities as never).pipe !== 1) throw new NeedsNewerApp();
}

export class Runners {
  readonly dir: string;
  private env: NodeJS.ProcessEnv;
  private npm: Npm;
  private warm: Warm;
  private major: MajorOf;
  readonly states = new Map<RunnerId, RunnerState>();
  /** How often Liner Code Cli was removed: what was on its way then doesn't come back. */
  private removed = 0;
  /** One fetch at a time: two into one folder would trip over each other. */
  private queue: Promise<unknown> = Promise.resolve();
  /** A runner became ready (fetched, or found): the engine looks at its tools again. */
  onReady: () => void = () => {};

  constructor(home: string, env: NodeJS.ProcessEnv, npm: Npm = realNpm, o: { warm?: Warm; major?: MajorOf } = {}) {
    this.dir = join(home, "runners");
    this.env = env;
    this.npm = npm;
    this.warm = o.warm ?? realWarm;
    this.major = o.major ?? majorOf;
  }

  /** The runners that are ready, by name, for the facts. */
  ready() {
    return [...this.states].filter(([, s]) => s.state === "ready").map(([id]) => id);
  }

  /** Makes each runner ready, fetching the ones that are missing; resolves once all have been tried. */
  async ensure(ids: RunnerId[]) {
    await Promise.all([...new Set(ids)].map((id) => this.one(id)));
  }

  /**
    Puts a newer Liner Code Cli in use, or throws and leaves the one here as it is. The one from before stays on the disk until the
    next start (own-cli.ts), as a session may still be at work in it.
  */
  async updateCli(version: string, sha256: string) {
    const archive = linerCliArchive(version, this.env);
    if (!archive) throw new Error(`Liner Code Cli has no build for ${process.platform} ${process.arch}`);
    const { system: _, ...from } = archive;
    const path = cliBin(this.dir, version);
    const job = this.queue.then(async () => {
      await fetchProgram("liner-cli", this.dir, { ...from, sha256 }, path, (program, work) => cliFits(program, version, this.env, work));
      // Removed in Settings while it was on its way: it stays removed.
      if (!this.env[binVar("liner-cli")]) return rmSync(dirname(path), { recursive: true, force: true });
      this.env[binVar("liner-cli")] = path;
      this.states.set("liner-cli", { state: "ready", path, from: "runners" });
    });
    this.queue = job.catch(() => {});
    return job;
  }

  /** Liner Code Cli was removed in Settings (own-cli.ts). */
  left() {
    this.removed++;
    this.states.delete("liner-cli");
  }

  private async one(id: RunnerId): Promise<void> {
    const now = this.states.get(id);
    if (now?.state === "ready" && runs(now.path)) return;
    if (now?.state === "installing") return this.queue.then(() => {});
    this.states.set(id, { state: "installing" });
    const was = this.removed;
    const wanted = () => id !== "liner-cli" || this.removed === was;
    const d = await decide(id, this.dir, this.env, this.major);
    if (!wanted()) return;
    if ("use" in d) return this.found(id, d.use, d.from, wanted);
    if ("refuse" in d) return void this.states.set(id, { state: "failed", error: d.refuse });
    this.states.set(id, { state: "installing", download: true });
    // Made here, its owner's alone, before anything else makes it with its own mode.
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const job = this.queue.then(async () => {
      const path = binIn(this.dir, id);
      if (!wanted()) return;
      if ("fetch" in d) {
        try {
          await fetchProgram(id, this.dir, d.fetch);
        } catch (e) {
          if (!wanted()) return;
          return void this.states.set(id, { state: "failed", error: `${NAMES[id]} ${id === "opencode" ? OPENCODE_VERSION : LINER_CLI_VERSION} couldn't be fetched: ${e instanceof Error ? e.message : String(e)}` });
        }
        return runs(path) ? this.found(id, path, "runners", wanted) : void this.states.set(id, { state: "failed", error: `${path} isn't there after the fetch` });
      }
      // npm writes its cache and logs under HOME: the daemon's own environment, never the keys (they're in memory only).
      const r = await this.npm(d.install, this.env).catch((e: unknown) => ({ code: 1, stderr: e instanceof Error ? e.message : String(e) }));
      if (r.code === 0 && runs(path)) return this.found(id, path, "runners");
      const said = r.stderr.trim().split("\n").filter(Boolean).slice(-3).join(" ").slice(0, 400);
      this.states.set(id, { state: "failed", error: r.code === 0 ? `npm finished but ${path} isn't there` : said || `npm ended with ${r.code}` });
    });
    this.queue = job.catch(() => {});
    return job;
  }

  private async found(id: RunnerId, path: string, from: "env" | "runners" | "path", wanted = () => true) {
    if (id === "opencode") {
      // Once, on its own, before any session: its database (under opencode-home) is made, or brought up to date, by one process.
      const w = await this.warm(path, this.env).catch((e: unknown) => ({ code: 1, stderr: e instanceof Error ? e.message : String(e) }));
      if (w.code !== 0) console.error(`[runners] OpenCode's first start ended with ${w.code}: ${w.stderr.trim().split("\n").at(-1)?.slice(0, 200) ?? ""}`);
    }
    if (id === "liner-cli") {
      // It is there and still may not run: an older system's C library, or a Mac before macOS 15.
      const r = await run(path, ["--version"], { env: this.env, timeout: 15_000 }).catch(() => undefined);
      // Removed meanwhile, and not asked for again since: what came goes.
      if (!wanted()) return from === "runners" && !this.states.has(id) ? rmSync(dirname(path), { recursive: true, force: true }) : undefined;
      if (!linerCliVersion(r?.stdout)) return void this.states.set(id, { state: "failed", error: `Liner Code Cli doesn't run on this computer. ${LINER_CLI_NEEDS}.` });
    }
    // The one of an earlier Liner Code has nothing left to do.
    if (id === "liner-cli" && from === "runners") for (const n of readdirSync(this.dir)) if (n.startsWith("liner-cli-") && join(this.dir, n) !== dirname(path)) rmSync(join(this.dir, n), { recursive: true, force: true });
    // The engine's environment object is the one its tools are found with (exec.ts which reads LINER_BIN_<TOOL> first).
    this.env[binVar(id)] = path;
    this.states.set(id, { state: "ready", path, from });
    this.onReady();
  }
}
