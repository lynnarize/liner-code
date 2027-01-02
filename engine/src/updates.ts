/*
  Keeps Liner Code and the agent tools current.

  Liner Code: the latest release on GitHub, from the repository the app was built from
  (package.json's liner.releases). The zip for this Mac is downloaded in the background, checked
  against the SHA-256 the release gives (GitHub's own digest, or a .sha256 file beside the zip),
  unpacked, and checked again (the bundle id, the version, an intact signature) before it waits in
  <home>/updates. The shell puts it in place of the running app when you restart or quit; the
  engine never touches the app itself, and says so when that swap didn't go through. A private
  repository is read with the GitHub CLI's sign-in. What a release brings is read beside it and kept
  (release-notes.ts), and which of it is still to be told, until you read it or put it away.

  The tools: each one's newest version from where it's published (npm, or Hermes's own check),
  and its own updater (claude update, codex update, opencode upgrade, hermes update), run only
  while no session is working on that tool. Its idle sessions close after, so the next turn
  starts the new version and resumes where it was.

  Liner Code Cli, where Liner Code installed it (own-cli.ts), is a part of Liner Code and goes by its setting, not the tools'. It
  waits for its sessions as they do, and is fetched from its own releases: one that needs a newer Liner Code is left until that is here.
*/
import { createHash } from "node:crypto";
import { accessSync, constants, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebStream } from "node:stream/web";
import type { AppUpdate, BuiltinProvider, NotesView, Settings, ToolUpdate, Updates } from "../../contracts/src/index.ts";
import { APP_BUNDLE_ID as BUNDLE_ID, APP_BUNDLE_NAME as APP_NAME, LINER_CLI_PROVIDER, newerVersion, repoName, teamIn, updateModes } from "../../contracts/src/index.ts";
import { run, which } from "./exec.ts";
import { LINER_CLI_REPO, linerCliArchive, NeedsNewerApp } from "./headless/runners.ts";
import { backgroundPaused } from "./maintenance.ts";
import type { OwnCli } from "./own-cli.ts";
import { enginePath } from "./paths.ts";
import { LINER_CLI_LABEL } from "./providers/liner-cli-own.ts";
import { NotesShelf } from "./release-notes.ts";
import type { Store } from "./store.ts";

const EVERY = 6 * 3600_000;
/** The next look by itself after one that nothing answered: the computer may have been opened, or woken, before its network was there. */
const AGAIN = 5 * 60_000;
/** How long "the GitHub CLI has no sign-in" holds before it's asked again: someone may run gh auth login meanwhile. */
const NO_TOKEN_FOR = 5 * 60_000;
/** The first look after launch: a little after it, or later when the last look was less than EVERY ago. */
const FIRST = 8000;
/** The app's own package.json: the repo's root while developing, the staged one inside the app. */
const PACKAGE = enginePath("../../package.json");

const SIZE: Record<string, number> = { b: 1, kb: 1e3, kib: 1024, mb: 1e6, mib: 1024 ** 2, gb: 1e9, gib: 1024 ** 3 };

/**
  How far an updater has got, from what it printed: its last line (colour codes and carriage-return
  redraws taken out) as the step, and the last percentage or "12.5 MB / 40 MB" in it as progress.
*/
export function progressIn(text: string): { progress?: number; step?: string } {
  const lines = text
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter(Boolean);
  let progress: number | undefined;
  for (const l of lines) {
    const bytes = /([\d.]+)\s*([kmg]i?b|b)\s*(?:\/|of)\s*([\d.]+)\s*([kmg]i?b|b)\b/i.exec(l);
    const pct = [...l.matchAll(/(\d{1,3}(?:\.\d+)?)\s?%/g)].pop();
    if (bytes) {
      const got = Number(bytes[1]) * (SIZE[bytes[2].toLowerCase()] ?? 1);
      const all = Number(bytes[3]) * (SIZE[bytes[4].toLowerCase()] ?? 1);
      if (all > 0 && got <= all) progress = got / all;
    } else if (pct && Number(pct[1]) <= 100) progress = Number(pct[1]) / 100;
  }
  const last = lines.at(-1);
  return { progress, step: last ? (last.length > 90 ? `${last.slice(0, 89)}…` : last) : undefined };
}

/** "v0.2.0", "codex-cli 0.164.0" → [0, 2, 0]. */
function versionParts(s?: string) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(s ?? "");
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
export const versionOf = (s?: string) => versionParts(s)?.join(".");

// The Team ID in `codesign -dv` output, and where releases come from: one rule with the shell (contracts), re-exported for the tests.
export { repoName, teamIn };
const teamOf = async (app: string) => teamIn((await run("codesign", ["-dv", "--verbose=2", app], { timeout: 60_000 })).stderr);
export const newer = newerVersion;

/** The release archive for this machine (macOS zip, Windows installer/zip, or Linux AppImage/tar). */
export function pickAsset<T extends { name: string }>(assets: T[], arch = process.arch, platform: NodeJS.Platform = process.platform): T | undefined {
  const plat =
    platform === "darwin"
      ? assets.filter((a) => /\.zip$/i.test(a.name) && /mac|darwin|osx/i.test(a.name))
      : platform === "win32"
        ? assets.filter((a) => /\.(exe|msi|zip)$/i.test(a.name) && /win|windows/i.test(a.name))
        : assets.filter((a) => /\.(AppImage|deb|rpm|tar\.gz|zip)$/i.test(a.name) && /linux/i.test(a.name));
  // A release may carry other zips (tools, symbols): the app's own name first.
  const ours = plat.filter((a) => /liner/i.test(a.name));
  const pool = ours.length ? ours : plat;
  const mine = arch === "arm64" ? /arm64|aarch64|apple-?silicon/i : /x64|x86[-_]?64|intel|amd64/i;
  // An archive that names no architecture runs anywhere; one built for the other architecture isn't taken.
  return pool.find((a) => mine.test(a.name)) ?? pool.find((a) => /universal/i.test(a.name)) ?? pool.find((a) => !/arm64|aarch64|x64|x86|intel|amd64/i.test(a.name));
}

/** What a look found, kept in state.json so a launch soon after shows it without looking again. */
type Found = { app?: Pick<AppUpdate, "latest" | "notes" | "url" | "publishedAt" | "size">; tools?: Omit<ToolUpdate, "state">[] };

type Asset = { id: number; name: string; size: number; url: string; digest?: string | null };
type Release = { tag_name: string; name?: string; body?: string; html_url: string; published_at?: string; draft?: boolean; prerelease?: boolean; assets: Asset[] };

/** What the engine asks of the runtime: how many turns run on a tool, and closing its idle sessions. */
export type Busy = { working(family: string): number; restartIdle(family: string): void };

type ToolId = ToolUpdate["id"];
/** Liner Code's own Liner Code Cli, by what an update of it takes. */
export type CliToUpdate = Pick<OwnCli, "version" | "update">;
const TOO_NEW = (version: string) => `${version} needs a newer Liner Code. This one stays until then.`;

type ToolSpec = {
  id: BuiltinProvider;
  label: string;
  bin: string;
  /** The tool's own updater, from where it's installed; null when Liner Code can't update it. */
  updater: (path: string, real: string) => string[] | null;
  latest: (path: string, env: NodeJS.ProcessEnv) => Promise<string | undefined>;
};

const getJson = async <T>(url: string, headers: Record<string, string> = {}): Promise<T> => {
  const r = await fetch(url, { headers: { "user-agent": "Liner Code", ...headers }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Object.assign(new Error(`${r.status} from ${new URL(url).host}`), { status: r.status });
  return (await r.json()) as T;
};
const npm = (pkg: string, tag = () => "latest") => async () => {
  const tags = await getJson<Record<string, string>>(`https://registry.npmjs.org/-/package/${pkg}/dist-tags`);
  return tags[tag()] ?? tags.latest;
};
/** Claude Code follows its own channel: "latest", or "stable" a few versions behind. */
const claudeChannel = () => {
  try {
    const dir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
    const s = JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")) as { autoUpdatesChannel?: string };
    return s.autoUpdatesChannel === "stable" ? "stable" : "latest";
  } catch {
    return "latest";
  }
};

export const TOOLS: ToolSpec[] = [
  { id: "claude", label: "Claude Code", bin: "claude", updater: (p) => [p, "update"], latest: npm("@anthropic-ai/claude-code", claudeChannel) },
  { id: "codex", label: "Codex CLI", bin: "codex", updater: (p) => [p, "update"], latest: npm("@openai/codex") },
  { id: "opencode", label: "OpenCode", bin: "opencode", updater: (p) => [p, "upgrade"], latest: npm("opencode-ai") },
  {
    id: "hermes",
    label: "Hermes",
    bin: "hermes",
    updater: (p) => [p, "update", "--yes"],
    // Hermes knows its own channel and install; asking it takes a git fetch (about 20 s).
    latest: async (path, env) => {
      const r = await run(path, ["update", "--check"], { env, timeout: 120_000, input: "" });
      const out = `${r.stdout}\n${r.stderr}`;
      const m = /available:?\s+(?:\w+\s+)?v?(\d+\.\d+\.\d+)/i.exec(out);
      if (m) return m[1];
      if (r.code !== 0) throw new Error(out.trim().split("\n").pop() || `hermes update --check failed (${r.code})`);
      return undefined;
    },
  },
  {
    id: "grok",
    label: "Grok Build",
    bin: "grok",
    // Installed with npm: npm, from the same Node, updates it.
    updater: (_p, real) => {
      const m = /^(.*)\/lib\/node_modules\/@xai-official\/grok\//.exec(real);
      return m && existsSync(join(m[1], "bin/npm")) ? [join(m[1], "bin/npm"), "install", "-g", "@xai-official/grok@latest"] : null;
    },
    latest: npm("@xai-official/grok"),
  },
  // Cursor Agent has no row: its one update command is `cursor-agent update`, which installs, and no way to only look
  // has been seen on the real tool. A look that ran the updater would replace the tool under a session working on it.
];

const writable = (p: string) => {
  try {
    accessSync(p, constants.W_OK);
    return true;
  } catch {
    return false;
  }
};
const short = (s: string) => s.trim().split("\n").filter(Boolean).slice(-1)[0]?.slice(0, 240) ?? "";

export class Updater {
  private app: AppUpdate;
  /** The running app's bundle, when it runs from one. */
  private bundle?: string;
  private tools: ToolUpdate[] = [];
  private checkedAt?: number;
  private checking: Promise<Updates> | null = null;
  private downloading: Promise<void> | null = null;
  private dismissed: Record<string, string> = {};
  /** What each release brings, and the newest version whose notes were read or put away. */
  private shelf: NotesShelf;
  private seen?: string;
  /** This version took an older one's place here, so its notes are news: known from the version that ran before it (state.json `ran`). */
  private arrived?: string;
  /** The version whose notes a look answered that there is no release for, so no start looks sooner for them again. */
  private noRelease?: string;
  /** The notes of the release just found being read, for a test to wait on. */
  noting?: Promise<void>;
  /** Tools you (or auto) asked to update, waiting for their sessions to finish. */
  private wanted = new Set<ToolId>();
  private running: ToolId | null = null;
  private release?: Release;
  private readonly cli?: CliToUpdate;
  /** The newest Liner Code Cli a look found, with the SHA-256 its release gives: what an update fetches. */
  private cliOut?: { version: string; sha256: string };
  /** One that this Liner Code can't drive, so it isn't fetched again at every look, until another of either is here. */
  private held?: { version: string; app: string };
  /**
    A version that downloaded but couldn't take this copy's place. The shell's swap script leaves
    why in swap-failed.txt; that version isn't downloaded and tried again by itself, since it
    would only fail the same way at every quit. A newer release is tried as usual.
  */
  private stuck?: { version: string; why: string };
  /** The look at an update that was already waiting at launch (readStaged), while it runs: what a test waits on. */
  vetting?: Promise<void>;
  /** The GitHub CLI's sign-in: null until asked; none found is asked again after a few minutes (you may sign in meanwhile). */
  private token: string | undefined | null = null;
  private tokenAt = 0;
  /** How long a download may go without a byte before it's given up on. */
  private stall = 60_000;
  private timers: NodeJS.Timeout[] = [];
  /** The next look by itself (start). */
  private round?: NodeJS.Timeout;
  /** Nothing answered the last look: neither GitHub nor where any tool is published. */
  private unheard = false;
  /** A look that came due while background checks waited (Settings › Maintenance): made once they go again. */
  private missed = false;
  private off?: () => void;
  private readonly dir: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly store: Store;
  private readonly busy: Busy;
  private readonly onTools: () => void;
  private readonly away: boolean;

  /** `away`: the engine of one of your servers, whose own looks are off: What's new asks nothing from there either. */
  constructor(store: Store, env: NodeJS.ProcessEnv, busy: Busy, onTools: () => void, o: { away?: boolean; cli?: CliToUpdate } = {}) {
    this.away = o.away === true;
    this.cli = o.cli;
    this.store = store;
    this.env = env;
    this.busy = busy;
    this.onTools = onTools;
    this.dir = join(store.home, "updates");
    let pkg: { version?: string; repository?: unknown; liner?: { releases?: string } } = {};
    try {
      pkg = JSON.parse(readFileSync(PACKAGE, "utf8")) as typeof pkg;
    } catch {
      // no package.json beside the engine
    }
    const bundle = env.LINER_APP_BUNDLE;
    this.bundle = bundle;
    this.app = {
      current: env.LINER_APP_VERSION || pkg.version || "0.0.0",
      repo: repoName(env.LINER_UPDATE_REPO) ?? repoName(pkg.liner?.releases) ?? repoName(pkg.repository),
      state: "idle",
      can: !bundle ? (env.LINER_APP_PACKAGED ? "manual" : "source") : process.platform !== "darwin" ? "manual" : bundle.includes("/AppTranslocation/") ? "translocated" : writable(dirname(bundle)) && writable(bundle) ? "install" : "readonly",
    };
    this.shelf = new NotesShelf(store.home, this.app.repo, { json: (path) => this.github(path), file: (asset, max) => this.fetchSmall(asset, max) });
    let ran: string | undefined;
    try {
      const s = JSON.parse(readFileSync(join(this.dir, "state.json"), "utf8")) as { dismissed?: Record<string, string>; checkedAt?: number; stuck?: Updater["stuck"]; found?: Found; seen?: string; ran?: string; arrived?: string; noRelease?: string; held?: Updater["held"] };
      this.held = s.held;
      // Files from before it was kept: an app that is there now took the place of an older one. A copy of the source says nothing of the kind.
      ran = s.ran ?? (this.app.can === "source" ? this.app.current : "0.0.0");
      this.seen = s.seen;
      this.noRelease = s.noRelease;
      this.arrived = newer(this.app.current, ran) ? this.app.current : s.arrived === this.app.current ? s.arrived : undefined;
      this.dismissed = s.dismissed ?? {};
      this.checkedAt = s.checkedAt;
      if (s.stuck && newer(s.stuck.version, this.app.current)) this.stuck = s.stuck;
      // A look less than EVERY ago isn't made again at launch (start), so what it found is shown until the next.
      if (s.found && typeof s.checkedAt === "number" && Date.now() - s.checkedAt < EVERY) this.restore(s.found);
    } catch {
      // first run
    }
    this.readSwap();
    this.readRefused();
    this.readStaged();
    if (ran !== this.app.current) {
      try {
        this.save();
      } catch (e) {
        // A folder it can't write to holds up nothing: the next start asks itself the same.
        console.error(`[updates] this version wasn't noted: ${(e as Error).message}`);
      }
    }
    // The engine's own look at the tools (api.ts detect, a --version of each at launch and after a change) says what's
    // installed now: a tool updated in a terminal since the last look isn't offered an update it already has.
    this.off = store.on((e) => e.type === "providers" && this.installed(e.providers));
    // A newer release that's already waiting comes before one that didn't go in.
    if (this.stuck && this.app.state !== "ready" && !this.app.refused) this.app = { ...this.app, latest: this.stuck.version, state: "failed", stuck: true, error: this.stuckError() };
  }

  private stuckError() {
    return `It downloaded, but couldn't take this copy's place (${this.stuck?.why || "no reason given"}). Get it from the release page and drag it to Applications.`;
  }

  /** What the swap script left after a swap that didn't go through. */
  private readSwap() {
    const file = join(this.dir, "swap-failed.txt");
    if (!existsSync(file)) return;
    try {
      const said = short(readFileSync(file, "utf8"));
      console.error(`[updates] the update didn't go in: ${said}`);
      // mv's own words end with the reason ("…: Operation not permitted"); the paths stay in the log.
      const why = said.split(": ").pop() ?? said;
      const r = JSON.parse(readFileSync(join(this.dir, "ready.json"), "utf8")) as { version?: string };
      if (r.version && newer(r.version, this.app.current)) this.stuck = { version: r.version, why };
    } catch {
      // nothing was staged
    }
    rmSync(file, { force: true });
    this.clearStaged();
    this.save();
  }

  /**
    What the shell left when it refused the update waiting, right before it would have gone in (desktop/src/signed.ts waiting):
    it has dropped the bundle already, and this takes back "ready" and says why, once. Without it the engine would announce
    the same update at every launch, and Restart to update would fail each time.
  */
  private readRefused() {
    const file = join(this.dir, "refused.json");
    if (!existsSync(file)) return false;
    try {
      const r = JSON.parse(readFileSync(file, "utf8")) as { version?: string; why?: string };
      console.error(`[updates] the shell refused the update waiting (${r.version}): ${r.why}`);
      if (r.version && newer(r.version, this.app.current)) this.refuse(r.version, r.why || "It didn't check out.");
    } catch {
      // a file cut short: what's waiting is dropped all the same
    }
    rmSync(file, { force: true });
    this.clearStaged();
    this.save();
    return true;
  }

  /** A downloaded update that didn't check out when it was looked at again: it's gone, and the next download is a fresh one. */
  private refuse(version: string, why: string) {
    this.app = { ...this.app, latest: version, state: "failed", progress: undefined, stuck: undefined, refused: true, error: `${/[.!?]$/.test(why) ? why : `${why}.`} It was removed: download it again for a fresh copy.` };
  }

  /** The shell refused the update waiting (installUpdate in desktop/src/main.ts): what it left is read now, not at the next launch. */
  refused() {
    if (!this.readRefused() && this.app.state === "ready" && this.app.latest) {
      // The shell couldn't leave its why (a folder it can't write to): its word that it refused is enough.
      this.clearStaged();
      this.refuse(this.app.latest, "It didn't check out.");
      this.save();
    }
    this.emit();
    return this.state;
  }

  private get settings(): Settings {
    return this.store.settings;
  }
  private get modeApp() {
    return updateModes(this.settings).app;
  }
  private get modeTools() {
    return updateModes(this.settings).tools;
  }

  private modeOf(id: ToolId) {
    return id === LINER_CLI_PROVIDER ? this.modeApp : this.modeTools;
  }

  get state(): Updates {
    return { checkedAt: this.checkedAt, checking: Boolean(this.checking), app: { ...this.app }, tools: this.tools.map((t) => ({ ...t })), dismissed: { ...this.dismissed }, ...this.unread() };
  }

  /**
    The notes there is still to tell of: of a newer Liner Code that is out, unless updates are off or it was put away, else of this one after
    it updated. Only once they are here, and until they are read or put away.
  */
  private unread(): Pick<Updates, "unread"> {
    const a = this.app;
    const out = this.modeApp !== "off" && this.dismissed.app !== a.latest && a.state !== "current" && newer(a.latest, a.current) ? a.latest : undefined;
    const v = [out, this.arrived].find((x) => x && !(this.seen && !newer(x, this.seen)));
    const notes = v && this.shelf.has(v);
    return notes ? { unread: { version: notes.version, line: notes.line, ...(notes.picture ? { picture: true } : {}) } } : {};
  }

  /** The notes of a version, else of the one that is out, else of this one: asked for only where they aren't here and updates aren't off. */
  async notes(q: { version?: string; step?: "older" } = {}): Promise<NotesView> {
    const { current, latest } = this.app;
    const o = { older: q.step === "older", ask: this.modeApp !== "off" && !this.away, current, latest };
    if (q.version !== undefined) {
      if (!/^\d+\.\d+\.\d+$/.test(q.version)) throw new Error("That isn't a version.");
      return this.shelf.view(q.version, o);
    }
    const want = newer(latest, current) && latest ? latest : (versionOf(current) ?? current);
    const got = await this.shelf.view(want, { ...o, older: false });
    // A copy with no release of its own (built from newer source) has the last one's to show.
    return got.notes || !latest || latest === want ? got : await this.shelf.view(latest, { ...o, older: false });
  }

  picture(version: string) {
    return this.shelf.picture(version);
  }

  /** The notes of this version were opened, or their card put away. Going back to an older one's takes nothing of that back. */
  notesSeen(version: string) {
    if (!versionOf(version)) throw new Error("That isn't a version.");
    if (!this.seen || newer(version, this.seen)) {
      this.seen = versionOf(version);
      this.save();
    }
    this.emit();
    return this.state;
  }

  /** Whether updates are off, or on again, changes what there is to tell. */
  modeChanged() {
    this.emit();
  }

  private emit() {
    this.store.emit({ type: "updates", updates: this.state });
  }

  private save() {
    mkdirSync(this.dir, { recursive: true });
    const a = this.app;
    const found: Found = { ...(a.latest && (a.state === "available" || a.state === "current") ? { app: { latest: a.latest, notes: a.notes, url: a.url, publishedAt: a.publishedAt, size: a.size } } : {}), tools: this.tools.filter((t) => t.state !== "updating").map((t) => ({ id: t.id, label: t.label, current: t.current, latest: t.latest, command: t.command, ...(t.error ? { error: t.error } : {}) })) };
    writeFileSync(join(this.dir, "state.json"), JSON.stringify({ dismissed: this.dismissed, checkedAt: this.checkedAt, stuck: this.stuck, seen: this.seen, ran: this.app.current, arrived: this.arrived, noRelease: this.noRelease, held: this.held, found }, null, 2));
  }

  /** What the last look found, kept from before this launch: newer or not by this copy's version. */
  private restore(f: Found) {
    if (f.app?.latest && this.app.state === "idle") this.app = { ...this.app, ...f.app, state: newer(f.app.latest, this.app.current) ? "available" : "current" };
    if (Array.isArray(f.tools)) this.tools = f.tools.filter((t) => t && (t.id === LINER_CLI_PROVIDER ? this.cli?.version : TOOLS.some((x) => x.id === t.id))).map((t) => (t.id === LINER_CLI_PROVIDER ? { ...t, current: this.cli!.version } : t)).map((t) => ({ ...t, state: newer(t.latest, t.current) ? "available" : "current" }));
  }

  /**
    What the engine's look at the tools found installed (each tool's own --version, read by its detect): a tool offered an
    update (one kept from before this launch, or found since) whose version there is no longer older than the update is
    current, at that version. Only ever towards "current": what's newer is for a real look (check) to say.
  */
  installed(found: { id: string; version?: string }[]) {
    let changed = false;
    this.tools = this.tools.map((t) => {
      const now = versionOf(found.find((d) => d.id === t.id)?.version);
      if (t.state !== "available" || !now || newer(t.latest, now)) return t;
      changed = true;
      return { ...t, current: now, state: "current" };
    });
    if (!changed) return;
    this.save();
    this.emit();
  }

  start() {
    // A little after launch, then every six hours; waiting tools are looked at every half minute. A
    // look made less than six hours ago (a restart, an update, a quick quit and reopen) isn't made
    // again: the first is due six hours after it, but for one made by the version before this one, which
    // didn't keep what this one brings: that is Liner Code's own look, so not with its updates off, and once. "Look now" (check) always looks.
    const untold = this.modeApp !== "off" && this.app.repo !== undefined && this.arrived !== undefined && this.arrived !== this.noRelease && !this.shelf.has(this.arrived);
    const due = this.checkedAt === undefined || untold ? FIRST : Math.max(FIRST, this.checkedAt + EVERY - Date.now());
    // While background checks wait (the Mac locked, or on battery as Settings › Maintenance says), a look that comes due
    // waits too, and is made at the next half minute they go again.
    const auto = async (look = true) => (backgroundPaused(this.store.settings) ? void (this.missed = true) : this.auto(look));
    const round = (ms: number) => {
      this.round = setTimeout(() => {
        // The next one stands before this one is over, so a look that hangs ends nothing.
        round(EVERY);
        const next = this.round;
        this.unheard = false;
        void auto().then(() => {
          // Nothing answered: sooner, unless it was stopped, or a look that had waited took its place, meanwhile.
          if (!this.unheard || this.round !== next) return;
          clearTimeout(next);
          round(AGAIN);
        });
      }, ms);
    };
    round(due);
    // A release found before this launch, with Liner Code set to update itself, still downloads soon.
    if (due > FIRST) this.timers.push(setTimeout(() => void auto(false), FIRST));
    this.timers.push(
      setInterval(() => {
        if (this.missed && !backgroundPaused(this.store.settings)) {
          this.missed = false;
          clearTimeout(this.round);
          round(0);
        }
        void this.next();
      }, 30_000),
    );
  }

  stop() {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    clearTimeout(this.round);
    this.round = undefined;
    this.off?.();
    this.off = undefined;
  }

  /**
    What runs by itself: a look at what isn't off, then what "auto" does with it. Without `look`,
    only the app's download, from what an earlier look found: a tool is updated only on a fresh look,
    since its version may have changed since.
  */
  async auto(look = true) {
    if (this.modeApp === "off" && this.modeTools === "off") return;
    if (look) await this.check({ app: this.modeApp !== "off", tools: this.modeTools !== "off" }).catch(() => {});
    // With no network nothing can be fetched either: a try would say an update failed that nobody asked for, and run a tool's updater at every look.
    if (look && this.unheard) return;
    const offered = () => this.modeApp === "auto" && this.app.state === "available" && this.app.can === "install";
    // One found before this launch has only its version here: it is looked for as a look does it, which leaves it offered when nothing answers.
    if (offered() && !this.release) (await this.checkApp(), this.emit());
    if (offered() && this.release) void this.download().catch(() => {});
    if (look) {
      // A failed one gets another go after an hour (the network, a lock), not at every look.
      for (const t of this.tools) if (this.modeOf(t.id) === "auto" && (t.state === "available" || (t.state === "failed" && Date.now() - (t.at ?? 0) > 3600_000 && newer(t.latest, t.current)))) this.wanted.add(t.id);
      void this.next();
    }
  }

  /** Looks for what's new (both, when you press Look now); one look at a time. */
  check(parts = { app: true, tools: true }): Promise<Updates> {
    if (this.checking) return this.checking;
    this.checking = this.look(parts);
    this.emit();
    return this.checking;
  }

  private async look(parts: { app: boolean; tools: boolean }) {
    try {
      const heard = (await Promise.all([parts.app ? this.checkApp() : undefined, this.checkTools(parts)])).filter((h) => h !== undefined);
      // A look that nothing answered (no network) found nothing out, so it doesn't count: "Looked" keeps its time, and the next comes soon.
      this.unheard = heard.length > 0 && !heard.includes(true);
      if (!this.unheard) this.checkedAt = Date.now();
      this.save();
    } finally {
      this.checking = null;
      this.emit();
    }
    return this.state;
  }

  dismiss(key: string) {
    const tool = this.tools.find((t) => t.id === key);
    if (key === "app") this.dismissed.app = this.app.latest ?? "";
    // "Updated" is news, not an offer: putting it away says nothing about the next version.
    else if (tool && tool.state !== "updated") this.dismissed[key] = tool.latest ?? "";
    // The notice of what already happened goes away for good.
    this.tools = this.tools.map((t) => (t.id === key && (t.state === "updated" || t.state === "failed") ? { ...t, state: newer(t.latest, t.current) ? "available" : "current", from: undefined, error: undefined } : t));
    this.save();
    this.emit();
    return this.state;
  }

  // ---------- Liner Code ----------

  private async github<T>(path: string): Promise<T> {
    const url = `${(this.env.LINER_UPDATE_API || "https://api.github.com").replace(/\/$/, "")}${path}`;
    const headers = { accept: "application/vnd.github+json", "user-agent": `Liner Code/${this.app.current}` };
    try {
      return await getJson<T>(url, headers);
    } catch (e) {
      // A private repository answers 404 to a stranger, and anyone runs out of unsigned requests:
      // the GitHub CLI's sign-in, when you have one, gets through both.
      const status = (e as { status?: number }).status;
      const token = status === 404 || status === 401 || status === 403 ? await this.ghToken() : undefined;
      if (!token) throw e;
      return await getJson<T>(url, { ...headers, authorization: `Bearer ${token}` });
    }
  }

  private async ghToken() {
    if (this.token === null || (this.token === undefined && Date.now() - this.tokenAt > NO_TOKEN_FOR)) {
      const gh = which("gh", this.env);
      this.token = gh ? (await run(gh, ["auth", "token"], { env: this.env, timeout: 8000 })).stdout.trim() || undefined : undefined;
      this.tokenAt = Date.now();
    }
    return this.token;
  }

  /** Whether anything answered: a release, or any word of GitHub's. Nothing was asked by a copy with nowhere to look, or while one downloads. `now`: it is wanted for a download, which fails without it. */
  private async checkApp(now = false): Promise<boolean | undefined> {
    if (!this.app.repo) return undefined;
    if (this.app.state === "downloading") return undefined;
    try {
      const r = await this.github<Release>(`/repos/${this.app.repo}/releases/latest`);
      const latest = versionOf(r.tag_name);
      if (!latest) throw new Error(`The latest release's tag (${r.tag_name}) isn't a version.`);
      this.release = r;
      const fresh = newer(latest, this.app.current);
      const staged = this.app.state === "ready" && this.app.latest === latest;
      const stuck = fresh && !staged && this.stuck?.version === latest;
      this.app = {
        ...this.app,
        refused: undefined,
        latest,
        notes: r.body?.trim() || undefined,
        url: r.html_url,
        publishedAt: r.published_at ? Date.parse(r.published_at) : undefined,
        size: pickAsset(r.assets)?.size,
        state: staged ? "ready" : stuck ? "failed" : fresh ? "available" : "current",
        stuck: stuck || undefined,
        error: stuck ? this.stuckError() : undefined,
      };
      if (fresh && !staged && !stuck && this.app.can === "install" && !pickAsset(r.assets)) this.app.error = "This release has no download for this Mac yet.";
      // This version arrived, and the latest release is another: this look brings no notes of it, and the next start needn't look again for them.
      if (this.arrived && this.arrived !== latest && !this.shelf.has(this.arrived)) this.arrived = undefined;
      // Beside the look, so neither it nor a download waits for a picture. The card comes once they are here.
      const before = this.shelf.has(latest);
      this.noting = this.shelf.read(r, true).then((n) => void (n !== before && this.emit()), (e: Error) => console.error(`[updates] the notes of ${latest} couldn't be read: ${e.message}`));
      return true;
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 404) this.noRelease = this.arrived;
      // An update that was just removed for not checking out keeps saying so: no answer from GitHub changes that.
      if (this.app.state === "failed" && this.app.refused) return status !== undefined;
      // Nor does it take back an update an earlier look found: it is still out, and nothing of it failed. Only its word that no release is there at all does.
      if (!now && status !== 404 && this.app.state === "available" && newer(this.app.latest, this.app.current)) return status !== undefined;
      this.app = { ...this.app, state: this.app.state === "ready" ? "ready" : "failed", stuck: undefined, error: status === 404 ? `No published release in ${this.app.repo} yet.` : `Couldn't reach GitHub: ${(e as Error).message}` };
      return status !== undefined;
    }
  }

  /**
    The staged app from an earlier download, if it's still newer than this one. It's checked again in the background as the
    download was (verify: the shell checks the same right before the swap), since days may have passed: one that no longer
    checks out is dropped and said so, rather than offered until the shell refuses it. That costs a codesign of the bundle,
    only at a launch with an update still waiting.
  */
  private readStaged() {
    try {
      const r = JSON.parse(readFileSync(join(this.dir, "ready.json"), "utf8")) as { version: string; app: string };
      if (!newer(r.version, this.app.current) || !existsSync(r.app)) return this.clearStaged();
      this.app = { ...this.app, latest: r.version, state: "ready" };
      this.vetting = this.vet(r.app, r.version);
    } catch {
      // nothing staged
    }
  }

  private async vet(app: string, version: string) {
    // It must sit where downloads go: that's what the shell puts in.
    const bad = app !== join(this.dir, APP_NAME) ? "It isn't where Liner Code left it." : await this.verify(app, version).catch((e: Error) => `It couldn't be checked: ${e.message}`);
    // Only the update this looked at: a download or a refusal since then has said its own.
    if (!bad || this.app.state !== "ready" || this.app.latest !== version) return;
    console.error(`[updates] the update waiting (${version}) didn't check out: ${bad}`);
    this.clearStaged();
    this.refuse(version, bad);
    this.save();
    this.emit();
  }

  private clearStaged() {
    rmSync(join(this.dir, "ready.json"), { force: true });
    rmSync(join(this.dir, APP_NAME), { recursive: true, force: true });
    for (const n of existsSync(this.dir) ? readdirSync(this.dir) : []) if (/^(download-|unpack-)/.test(n)) rmSync(join(this.dir, n), { recursive: true, force: true });
  }

  download(): Promise<Updates> {
    if (this.app.can !== "install") return Promise.reject(new Error(this.app.can === "source" ? "This copy runs from source: pull and build it instead." : this.app.can === "manual" ? "This copy doesn't update itself yet: download the new one from the release page." : "Move Liner Code to Applications to update it in place."));
    if (this.app.state === "ready") return Promise.resolve(this.state);
    this.downloading ??= this.fetchApp().finally(() => {
      this.downloading = null;
      this.emit();
    });
    return this.downloading.then(() => {
      if (this.app.state === "failed") throw new Error(this.app.error ?? "The download didn't finish.");
      return this.state;
    });
  }

  private async fetchApp() {
    if (!this.release || this.app.state !== "available") await this.checkApp(true);
    const r = this.release;
    const version = this.app.latest;
    const asset = r && pickAsset(r.assets);
    if (!r || !version || !asset || !newer(version, this.app.current)) return;
    const fail = (error: string) => {
      this.app = { ...this.app, state: "failed", progress: undefined, error };
      this.clearStaged();
    };
    this.clearStaged();
    mkdirSync(this.dir, { recursive: true });
    this.app = { ...this.app, state: "downloading", progress: 0, error: undefined, refused: undefined, size: asset.size };
    this.emit();
    try {
      const want = asset.digest?.startsWith("sha256:") ? asset.digest.slice(7).toLowerCase() : await this.sidecarSum(r, asset);
      if (!want) return fail("This release has no SHA-256 for its download, so it can't be checked. Get it from the release page instead.");
      const zip = join(this.dir, `download-${version}.zip`);
      const got = await this.stream(asset, zip);
      if (got !== want) return fail("The download didn't match the release's SHA-256. Nothing was changed.");
      const out = join(this.dir, `unpack-${version}`);
      const unzip = await run("ditto", ["-x", "-k", zip, out], { timeout: 10 * 60_000 });
      rmSync(zip, { force: true });
      if (unzip.code !== 0) return fail(`The download didn't unpack: ${short(unzip.stderr)}`);
      const app = join(out, APP_NAME);
      const bad = await this.verify(app, version);
      if (bad) return fail(bad);
      renameSync(app, join(this.dir, APP_NAME));
      rmSync(out, { recursive: true, force: true });
      writeFileSync(join(this.dir, "ready.json"), JSON.stringify({ version, app: join(this.dir, APP_NAME), at: Date.now() }, null, 2));
      this.app = { ...this.app, state: "ready", progress: 1 };
    } catch (e) {
      fail(`The download stopped: ${(e as Error).message}`);
    }
  }

  /** "<zip>.sha256" beside the zip: its first word. */
  private async sidecarSum(r: Release, asset: Asset) {
    const side = r.assets.find((a) => a.name === `${asset.name}.sha256`);
    if (!side) return undefined;
    const text = (await this.fetchAsset(side)).toString("utf8");
    return /^[0-9a-f]{64}/i.exec(text.trim())?.[0].toLowerCase();
  }

  private async assetResponse(asset: Asset, signal: AbortSignal) {
    // The API's own address for an asset works for public and private releases alike.
    const headers: Record<string, string> = { accept: "application/octet-stream", "user-agent": `Liner Code/${this.app.current}` };
    let res = await fetch(asset.url, { headers, redirect: "follow", signal });
    if (res.status === 404 || res.status === 401 || res.status === 403) {
      const token = await this.ghToken();
      if (token) res = await fetch(asset.url, { headers: { ...headers, authorization: `Bearer ${token}` }, redirect: "follow", signal });
    }
    if (!res.ok || !res.body) throw new Error(`${res.status} for ${asset.name}`);
    return res;
  }

  private async fetchAsset(asset: Asset) {
    const signal = AbortSignal.timeout(this.stall);
    return Buffer.from(await (await this.assetResponse(asset, signal)).arrayBuffer());
  }

  /** A small file of a release's, let go of as soon as it is more than it may be, whatever its release says it weighs. */
  private async fetchSmall(asset: Asset, max: number) {
    const res = await this.assetResponse(asset, AbortSignal.timeout(this.stall));
    const got: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > max) throw new Error(`${asset.name} is larger than ${max / 1024} KB.`);
      got.push(chunk);
    }
    return Buffer.concat(got);
  }

  /** Streams an asset to a file, hashing it on the way; the SHA-256 in hex. */
  private async stream(asset: Asset, file: string) {
    // Any failure ends it, and says so: a full disk, or a connection that went quiet with nothing
    // to end it. "downloading" has no way out by itself, and nothing can be tried again until it does.
    const quiet = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const heard = () => {
      clearTimeout(timer);
      timer = setTimeout(() => quiet.abort(new Error("no data came for a while")), this.stall);
    };
    heard();
    try {
      const res = await this.assetResponse(asset, quiet.signal);
      const total = Number(res.headers.get("content-length")) || asset.size || 0;
      const hash = createHash("sha256");
      let done = 0;
      let told = 0;
      const update = this;
      await pipeline(
        Readable.fromWeb(res.body as unknown as WebStream),
        async function* (chunks: AsyncIterable<Uint8Array>) {
          for await (const chunk of chunks) {
            heard();
            hash.update(chunk);
            done += chunk.byteLength;
            if (total && Date.now() - told > 250) {
              told = Date.now();
              update.app = { ...update.app, progress: Math.min(0.99, done / total) };
              update.emit();
            }
            yield chunk;
          }
        },
        createWriteStream(file),
        { signal: quiet.signal },
      );
      return hash.digest("hex");
    } finally {
      clearTimeout(timer);
    }
  }

  /** Why an unpacked app isn't the one to put in, or nothing. */
  private async verify(app: string, version: string) {
    if (!existsSync(join(app, "Contents/Info.plist"))) return `The download has no ${APP_NAME} at its top.`;
    const read = async (key: string) => (await run("plutil", ["-extract", key, "raw", "-o", "-", join(app, "Contents/Info.plist")])).stdout.trim();
    if ((await read("CFBundleIdentifier")) !== BUNDLE_ID) return "The download isn't Liner Code (its bundle id is different).";
    const v = await read("CFBundleShortVersionString");
    if (v !== version) return `The download says it's ${v || "no version"}, not ${version}.`;
    const sig = await run("codesign", ["--verify", "--deep", "--strict", app], { timeout: 120_000 });
    if (sig.code !== 0) return `The download's signature is broken: ${short(sig.stderr)}`;
    // A signature only says the files weren't changed since someone signed them. Once this copy is
    // signed by a developer, an update has to come from the same one; an ad-hoc copy (the alphas)
    // takes the first signed release, and from then on it's pinned.
    const mine = this.bundle ? await teamOf(this.bundle) : undefined;
    if (mine) {
      const theirs = await teamOf(app);
      if (theirs !== mine) return `The download is signed by ${theirs ? `another developer (${theirs})` : "nobody you know"}, not by ${mine}, who signed this copy.`;
    }
    return null;
  }

  // ---------- The agent tools ----------

  /** Whether anything answered for any tool; nothing was asked where none is installed. */
  private async checkTools(parts: { app: boolean; tools: boolean }): Promise<boolean | undefined> {
    const since = Date.now();
    let [asked, heard] = [0, 0];
    const cli = async (): Promise<ToolUpdate | null> => {
      const current = this.cli?.version;
      const had = this.tools.find((t) => t.id === LINER_CLI_PROVIDER);
      if (!current || had?.state === "updating") return (current && had) || null;
      const base: ToolUpdate = { id: LINER_CLI_PROVIDER, label: LINER_CLI_LABEL, current, command: "", state: "current" };
      asked++;
      try {
        this.cliOut = await this.newestCli();
        heard++;
      } catch (e) {
        if ((e as { status?: number }).status !== undefined) heard++;
        return { ...base, latest: had?.latest, state: had && newer(had.latest, current) && !this.isHeld(had.latest) ? "available" : "current", error: `Couldn't see what's new: ${(e as Error).message}` };
      }
      const latest = this.cliOut?.version ?? current;
      const fresh = newer(latest, current);
      if (fresh && this.isHeld(latest)) return { ...base, latest, error: TOO_NEW(latest) };
      if ((had?.state === "updated" && !fresh) || (had?.state === "failed" && fresh && had.latest === latest)) return { ...had, current, latest };
      return { ...base, latest, state: fresh ? (this.wanted.has(base.id) ? "waiting" : "available") : "current" };
    };
    const found = await Promise.all([
      ...(parts.tools ? TOOLS : []).map(async (spec): Promise<ToolUpdate | null> => {
        const path = which(spec.bin, this.env);
        if (!path) return null;
        let real = path;
        try {
          real = realpathSync(path);
        } catch {
          // a broken link: the updater may still mend it
        }
        const argv = spec.updater(path, real);
        const had = this.tools.find((t) => t.id === spec.id);
        // A look doesn't disturb an update that's running.
        if (had?.state === "updating") return had;
        const current = versionOf((await run(path, ["--version"], { env: this.env, timeout: 10_000, input: "" })).stdout) ?? had?.current;
        const command = argv ? [argv[0] === path ? spec.bin : basename(argv[0]), ...argv.slice(1)].join(" ") : "";
        const base: ToolUpdate = { id: spec.id, label: spec.label, current, command, state: "current" };
        if (!argv) return { ...base, error: "Liner Code doesn't know how this copy was installed, so it can't update it." };
        let latest: string | undefined;
        asked++;
        try {
          latest = (await spec.latest(path, this.env)) ?? current;
          heard++;
        } catch (e) {
          if ((e as { status?: number }).status !== undefined) heard++;
          return { ...base, latest: had?.latest, state: had && newer(had.latest, current) ? "available" : "current", error: `Couldn't see what's new: ${(e as Error).message}` };
        }
        const fresh = newer(latest, current);
        // What happened stays on show until you put it away: done while nothing newer is out, failed while it still is.
        if ((had?.state === "updated" && !fresh) || (had?.state === "failed" && fresh)) return { ...had, current, latest };
        return { ...base, latest, state: fresh ? (this.wanted.has(spec.id) ? "waiting" : "available") : "current" };
      }),
      ...(parts.app ? [cli()] : []),
    ]);
    // What this didn't look at stays as it was, Liner Code Cli last.
    const kept = (own: boolean) => this.tools.filter((t) => (t.id === LINER_CLI_PROVIDER) === own);
    const seen = found.filter((t): t is ToolUpdate => Boolean(t));
    const all = [...(parts.tools ? seen.filter((t) => t.id !== LINER_CLI_PROVIDER) : kept(false)), ...(parts.app ? seen.filter((t) => t.id === LINER_CLI_PROVIDER) : kept(true))];
    // An update that began (or ran) while this looked keeps its own entry: runUpdate is still writing to it.
    this.tools = all.map((f) => {
      const live = this.tools.find((t) => t.id === f.id);
      return live && (live.state === "updating" || (live.at ?? 0) >= since) ? live : f;
    });
    return asked ? heard > 0 : undefined;
  }

  private isHeld(version?: string) {
    return this.held !== undefined && this.held.version === version && this.held.app === this.app.current;
  }

  /** The newest Liner Code Cli that has a build for this system; none where its latest release has none, or not yet. */
  private async newestCli(): Promise<Updater["cliOut"]> {
    const r = await this.github<Release>(`/repos/${LINER_CLI_REPO}/releases/latest`);
    const version = versionOf(r.tag_name);
    const name = version && linerCliArchive(version, this.env)?.asset;
    const asset = r.assets.find((a) => a.name === name);
    if (!version || !asset) return undefined;
    const sha256 = asset.digest?.startsWith("sha256:") ? asset.digest.slice(7).toLowerCase() : await this.sidecarSum(r, asset);
    return { version, sha256: sha256 ?? "" };
  }

  /** Liner Code Cli was installed or removed in Settings: it is looked at now, as the version Liner Code starts with may not be the newest. */
  async cliChanged() {
    if (!this.cli?.version) {
      this.wanted.delete(LINER_CLI_PROVIDER);
      this.tools = this.tools.filter((t) => t.id !== LINER_CLI_PROVIDER);
    } else if (this.modeApp !== "off") {
      await this.checkTools({ app: true, tools: false });
      if (this.modeApp === "auto" && this.tools.some((t) => t.id === LINER_CLI_PROVIDER && t.state === "available")) this.wanted.add(LINER_CLI_PROVIDER);
    }
    this.save();
    this.emit();
    void this.next();
  }

  private async updateCli(t: ToolUpdate) {
    const before = this.cli?.version;
    try {
      // One found before this launch has only its version here.
      this.cliOut ??= await this.newestCli();
      if (!before || !this.cliOut || !newer(this.cliOut.version, before)) return void Object.assign(t, { state: "current", at: Date.now() });
      t.latest = this.cliOut.version;
      await this.cli!.update(this.cliOut.version, this.cliOut.sha256);
    } catch (e) {
      if (!(e instanceof NeedsNewerApp)) return void Object.assign(t, { state: "failed", error: `${t.latest} didn't go in: ${(e as Error).message}.`, at: Date.now() });
      this.held = { version: t.latest!, app: this.app.current };
      return void Object.assign(t, { state: "current", error: TOO_NEW(t.latest!), at: Date.now() });
    }
    Object.assign(t, { state: "updated", from: before, current: t.latest, at: Date.now() });
    this.busy.restartIdle(t.id);
  }

  /** Asks for a tool's update (every tool with one, without an id); it runs once nothing works on it. */
  updateTool(id?: ToolId) {
    const asked = this.tools.filter((t) => (!id || t.id === id) && (t.state === "available" || t.state === "failed") && newer(t.latest, t.current));
    if (id && !asked.length) throw new Error("There's nothing newer to update to.");
    for (const t of asked) this.wanted.add(t.id);
    void this.next();
    return this.state;
  }

  /** Runs the next wanted tool whose sessions are all idle, one at a time; the rest wait their turn. */
  private async next(): Promise<void> {
    let changed = false;
    const wait = (t: ToolUpdate, busy: number) => {
      if (t.state === "waiting" && t.busy === busy) return;
      Object.assign(t, { state: "waiting", busy });
      changed = true;
    };
    // While one runs, the others asked for say they're waiting (behind it, or for their sessions).
    const ready = this.running ? undefined : this.tools.find((t) => this.wanted.has(t.id) && this.busy.working(t.id) === 0);
    for (const t of this.tools) if (this.wanted.has(t.id) && t !== ready && t.id !== this.running) wait(t, this.busy.working(t.id));
    if (!ready) {
      if (changed) this.emit();
      return;
    }
    this.wanted.delete(ready.id);
    this.running = ready.id;
    Object.assign(ready, { state: "updating", busy: undefined, error: undefined, progress: undefined, step: undefined });
    this.emit();
    try {
      await this.runUpdate(ready);
    } finally {
      this.running = null;
    }
    // Removed in Settings while its update ran.
    if (ready.id === LINER_CLI_PROVIDER) (!this.cli?.version && (this.tools = this.tools.filter((t) => t !== ready)), this.save());
    this.emit();
    this.onTools();
    return this.next();
  }

  private async runUpdate(t: ToolUpdate) {
    if (t.id === LINER_CLI_PROVIDER) return this.updateCli(t);
    const spec = TOOLS.find((s) => s.id === t.id);
    const path = spec && which(spec.bin, this.env);
    if (!spec || !path) return void Object.assign(t, { state: "failed", error: `${t.label} isn't on this Mac any more.`, at: Date.now() });
    let real = path;
    try {
      real = realpathSync(path);
    } catch {
      // as is
    }
    const argv = spec.updater(path, real);
    if (!argv) return void Object.assign(t, { state: "failed", error: "Liner Code can't update this copy.", at: Date.now() });
    const before = t.current;
    // What it prints goes to the progress bar as it comes, a few times a second at most.
    let shown = 0;
    let out = "";
    const onOutput = (chunk: string) => {
      out = (out + chunk).slice(-4000);
      Object.assign(t, progressIn(out));
      if (Date.now() - shown > 300) (shown = Date.now()), this.emit();
    };
    // Its stdin is closed at once, so an updater that would stop to ask goes on (or fails) instead of hanging.
    const r = await run(argv[0], argv.slice(1), { env: this.env, timeout: 15 * 60_000, input: "", onOutput });
    Object.assign(t, { progress: undefined, step: undefined });
    const now = versionOf((await run(path, ["--version"], { env: this.env, timeout: 10_000, input: "" })).stdout);
    if (now && newer(now, before)) {
      Object.assign(t, { state: "updated", from: before, current: now, latest: newer(t.latest, now) ? t.latest : now, at: Date.now() });
      this.busy.restartIdle(t.id);
    } else if (r.code !== 0) Object.assign(t, { state: "failed", error: short(r.stderr || r.stdout) || `${t.command} stopped (${r.code}).`, at: Date.now() });
    // It ran fine and stayed where it was: its own channel has nothing newer for it.
    else Object.assign(t, { state: "current", latest: now ?? t.latest, at: Date.now() });
  }
}
