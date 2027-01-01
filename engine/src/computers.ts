/*
  Other computers that run Liner Code headless and report here (contracts/src/computers.ts), such as a bot's own computer.

  The other computer starts every call, through the Liner MCP listener (mcp-http.ts) under COMPUTERS_PATH: it pairs once with
  a one-time code made here, then pushes its sessions' events and long-polls its inbox for what you did to them. This Mac
  never connects to it. Its key ("lcc_" and 32 random bytes) is kept only as its SHA-256, in computers.json beside the
  engine's state, readable only by you, as mcp-apps.ts keeps an app's.

  Each of its sessions is mirrored here as a real Thread with `remote` set, in a project of its own whose folder is an empty
  one under <home>/computers/<id>/, so the sidebar and the chat show it as any session. What it pushes is written through the
  store as if it happened here. What you send, stop or answer in a mirror goes to the computer's inbox; nothing of a mirror
  runs on this Mac (api.ts and runtime.ts check isRemote). An ask shows as answered only once the computer's push says so.

  What the app asks about a session there (its changes, its pull request, a file, the / menu) goes the same way: a question in the
  inbox, answered at ANSWER_PATH by that computer's own engine, from a fixed list of calls (ASKS), and checked here before the app gets it (computer-asks.ts).
*/
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename, join } from "node:path";
import type { Access, EffortInfo, Endpoint, EngineEvent, GrantKind, Item, ProblemKind, Thread, Usage } from "../../contracts/src/index.ts";
import { endpointKey, LINER_CLI_PROVIDER } from "../../contracts/src/index.ts";
import { ANSWER_MAX_BYTES, ANSWER_PATH, askParams, COMPUTERS_PATH, FILE_PATH, SENT_FILE_BYTES, SENT_FILES_MAX, SLOW_ASKS, type AskMethod, type SentFile, GO_KEY, INBOX_WAIT_MS, PACKAGE_FILE, PACKAGE_PATH, PAIR_CODE_MS, PUSH_MAX_BYTES, PUSH_MAX_EVENTS, type Computer, type ComputerConfig, type ComputerFacts, type ComputerPairing, type ComputerTool, type EnvTools, type GoKeySource, type InboxCommand, type PairRequest, type PushRequest, type SshVia, type ToolModel } from "../../contracts/src/computers.ts";
import { answerOf, changesOf, rowPrOf, shaOf, thereOf } from "./computer-asks.ts";
import { cliModelsOf, awayFrom, endpointModelsOf, firstTool, unasked } from "./headless/go.ts";
import { LINER_CLI_LABEL } from "./providers/liner-cli-own.ts";
import { cleanName, sha256 } from "./mcp-apps.ts";
import { goKeys } from "./providers/opencode-go.ts";
import type { Store } from "./store.ts";
import { VERSION } from "./version.ts";
import { BUNDLED, enginePath } from "./paths.ts";

/**
  The headless package this Liner Code hands out (PACKAGE_PATH): in the app, `headless/liner-code-headless.tgz` beside the
  bundled engine (scripts/build-mac.sh and build-win.sh put it there); from source, what `npm run headless:pack` wrote for
  this version in dist/; LINER_HEADLESS_PACK names another. Undefined when there is none.
*/
export function packageFile(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const file = env.LINER_HEADLESS_PACK || (BUNDLED ? enginePath("..", "..", "headless", PACKAGE_FILE) : enginePath("..", "..", "dist", `liner-code-headless-${VERSION}.tgz`));
  return existsSync(file) ? file : undefined;
}

/** Calls a computer may make in a minute: a push every two seconds and its long-polls fit well under it. */
export const COMPUTER_RATE = 120;
/** Pairing tries a minute, from anyone who reaches the door: a code has 31^8 values and works for ten minutes. */
export const PAIR_RATE = 10;
/** Commands that may wait in one computer's inbox: more means it hasn't asked in a long while, and the next is refused. */
export const INBOX_MAX = 500;
/** A command handed out and not acked is handed out again after this: the computer may have gone before it could ack. */
export const RESEND_MS = 60_000;
/** How long the app waits for what it asked a computer (ask), and for what a model writes there or that goes over its network. */
export const ASK_MS = 30_000;
export const SLOW_ASK_MS = 4 * 60_000;
/** Questions that may wait on one computer at once: past it something asks without end, and the next is refused. */
export const ASKS_MAX = 60;
/** A computer heard from within this is awake enough to be asked: it polls again at least every INBOX_WAIT_MS. */
const ASK_AWAKE_MS = 120_000;
/** How long a forgotten computer may still ask for its inbox, to be told it's forgotten (and drop its keys). */
const LEAVING_MS = 7 * 86_400_000;
/** Sessions of a computer you deleted here, remembered so its next push doesn't bring them back: the newest this many. */
const DROPPED_KEPT = 1000;
/** Letters a pairing code is made of: none that read as another (no I, L, O, 0, 1). */
export const PAIR_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const SMALL_BODY = 64 * 1024;
/**
  What one computer's mirrors may hold on this Mac: their logs together, and how many sessions. Past either, its oldest
  mirrors go (and its pushes don't bring them back), and the newest, past it alone, keeps only its latest items; a push that
  finds it still over is refused. So a computer that pushes without end can't fill this Mac's disk past one push more.
*/
export const MIRROR_BYTES = 500 * 1024 * 1024;
export const MIRROR_THREADS = 200;
/** One item as written to a mirror's log: past it, the item is left out (a notice says so). */
export const MIRROR_ITEM_BYTES = 512 * 1024;
/** How long a computer may say nothing before its mirrors that still read as working are shown as not heard from. */
export const STALE_MS = 10 * 60_000;
/** How long after a computer starts a new numbering going back to the old one reads as two copies at work. */
export const TWO_COPIES_MS = 10 * 60_000;

/** A computer as kept on disk: what Settings shows, plus its key's hash, its project, how far its pushes got and its inbox. */
type Stored = Computer & {
  keyHash: string;
  projectId: string;
  /** The last event seq kept from its pushes in its numbering now (`epoch`): one at or below it is a repeat. */
  seq: number;
  epoch?: string;
  /** The numbering it used before this one, and until when going back to it reads as a second copy at work (twoCopies). */
  prevEpoch?: { epoch: string; until: number };
  /** The version and package SHA-256 its last /config answer carried ("<version>|<sha>"): another here means it should hear. */
  gotRelease?: string;
  inbox: (InboxCommand & { at: number; sent?: number })[];
  dropped?: string[];
};
/** A forgotten computer's key, good only to be told so (its forget command) until it acks or LEAVING_MS passes. */
type Leaving = { keyHash: string; until: number; cmd: string };
type File = { v: 1; computers: Stored[]; leaving: Leaving[] };

/** What the door needs of Liner MCP: whether the listener runs, and its public https origin when a tunnel (or your address) is up. */
export type Door = { on: boolean; port: number; publicOrigin?: string };

export type ComputersOptions = {
  store: Store;
  /** A key as runtime.keys names it ("endpoint.<id>"). */
  key: (name: string) => string | undefined;
  door: () => Door;
  /** The engine's environment, for the Go key OpenCode signed in with on this Mac (goKeys), read only with Settings.readGoKey. */
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  /** How long an inbox long-poll waits with nothing (INBOX_WAIT_MS); a test shortens it. */
  inboxWaitMs?: number;
  /** The headless package to hand out (packageFile); null for none. A test names its own. */
  pack?: string | null;
  /** MIRROR_BYTES and MIRROR_THREADS; a test lowers them. */
  caps?: { bytes?: number; threads?: number };
  /** Whether opencode.ai takes a Go key (headless/go.ts goTaken): false when it turns it away, a throw when it can't be told. Unset: never asked. */
  goTaken?: (key: string) => Promise<boolean>;
  /** Go's models as this Mac's own OpenCode lists them ("opencode-go/glm-5.4"), for a computer whose Liner Code doesn't say its own. */
  goModels?: () => { id: string; label: string }[];
  /** Something the person did, or a session they started, waits for a computer: one that sleeps until it is used is woken for it (instabox/boxes.ts). */
  waits?: (id: string) => void;
  /** Whether this Mac's own ssh reaches a target, for a Terminal and a site there (Computer.shell). */
  shell?: (target: string) => boolean;
  /** ASK_MS and SLOW_ASK_MS; a test shortens them. */
  askMs?: number;
  log?: (line: string) => void;
};

/** A file's id: ten small letters and digits, as the app's own stamp on an attachment is, so its name shows without it. */
const fileId = () => Array.from(randomBytes(10), (b) => "0123456789abcdefghijklmnopqrstuvwxyz"[b % 36]).join("");

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** What Settings is told of a computer: never its hash, inbox or seq. */
const shown = (c: Stored): Computer => ({ id: c.id, name: c.name, pairedAt: c.pairedAt, ...(c.twoCopiesAt ? { twoCopiesAt: c.twoCopiesAt } : {}), ...(c.seenAt ? { seenAt: c.seenAt } : {}), ...(c.facts ? { facts: c.facts } : {}), endpoints: [...c.endpoints], botAnswers: c.botAnswers, keepKeys: c.keepKeys, access: accessOf(c.access), opencodeGo: c.opencodeGo === true, ...(c.linerCli === true ? { linerCli: true } : {}), ...(sshOf(c.ssh) ? { ssh: sshOf(c.ssh) } : {}) });
/**
  How this Mac reaches one added over SSH, as kept: a target ssh-env.ts let through, and the tunnel's socket there, a plain
  absolute path ending in Liner's own folder (ssh-env.ts socketOf); else none. One kept with a TCP port before is none: it
  is added again.
*/
const sshOf = (v: unknown): SshVia | undefined => {
  const x = v as SshVia | undefined;
  return x && typeof x.target === "string" && /^[A-Za-z0-9._@:[\]-]{1,255}$/.test(x.target) && !x.target.startsWith("-") && typeof x.socket === "string" && x.socket.length <= 100 && /^\/[A-Za-z0-9._\/-]*\/\.liner-headless\/mac\.sock$/.test(x.socket) && !/\/\.\.?\//.test(x.socket) && !x.socket.includes("//") ? { target: x.target, socket: x.socket } : undefined;
};
/** A mirror's id: the computer's and its own, so it can't be taken for one of this Mac's sessions or another computer's. */
export const mirrorId = (computerId: string, threadId: string) => `r-${computerId}-${threadId}`;
/** An id that is safe as a file name (a mirror's log is threads/<id>.jsonl): what thread.create allows. */
const idOk = (s: unknown): s is string => typeof s === "string" && /^[\w-]{1,64}$/.test(s);
const str = (s: unknown, max = 200) => (typeof s === "string" ? s.slice(0, max) : undefined);
const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : undefined);
/** "abcd efgh", "ABCD-EFGH" and "abcdefgh" are the same code. */
const plainCode = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** A computer's access, as kept: one saved before there was one, or one that isn't a level, asks first. */
const accessOf = (a: unknown): Access => (ACCESSES.has(a as string) ? (a as Access) : "ask");
const STATUSES = new Set(["idle", "running", "waiting", "done", "error", "limited"]);
const PROBLEM_KINDS: ProblemKind[] = ["auth", "rate-limit", "network", "timeout", "model", "runner", "unknown"];
const ACCESSES = new Set(["read", "ask", "auto", "edits", "review", "full"]);

/** A computer's own words, on one line and short. */
const said = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
/** How a tool there stands: why it can't run now, or that nothing says it can. */
type Stands = Pick<ComputerTool, "why" | "detail" | "doubt">;
const WHYS: NonNullable<ComputerTool["why"]>[] = ["fetching", "failed", "no-key", "refused", "signed-out"];
/** What the two that run on a sign-in of their own are called: never the computer's word for them. */
const SIGN_INS: Record<string, string> = { claude: "Claude Code", codex: "Codex" };
/** The levels one of its models takes, as it says them: each by one short word, which is what is sent back when it is picked. */
function levelsOf(m: Record<string, unknown>): Pick<ToolModel, "efforts" | "defaultEffort"> {
  const efforts = list(m.efforts, 20).flatMap((e): EffortInfo[] => (LEVEL.test(String(e.id ?? "")) && typeof e.id === "string" ? [{ id: e.id, label: said(e.label, 40) || e.id, ...(e.extra === true ? { extra: true } : {}) }] : []));
  if (!efforts.length) return {};
  return { efforts, ...(efforts.some((e) => e.id === m.defaultEffort) ? { defaultEffort: m.defaultEffort as string } : {}) };
}
const LEVEL = /^[\w-]{1,40}$/;
/** How fast a session there wrote (Thread.speed), field by field. */
function speedOf(x: unknown): Thread["speed"] {
  const own = (v: unknown) => {
    const s = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const tps = num(s.tps);
    return tps === undefined || tps < 0 ? undefined : { tps, ...(s.live === true ? { live: true as const } : {}), ...(s.whole === true ? { whole: true as const } : {}) };
  };
  const s = own(x);
  if (!s) return undefined;
  const { sidekick, turn } = x as { sidekick?: { ref?: unknown }; turn?: unknown };
  const side = own(sidekick);
  return { ...s, ...(side ? { sidekick: { ...side, ...(str(sidekick!.ref) ? { ref: str(sidekick!.ref) } : {}) } } : {}), ...(num(turn) !== undefined ? { turn: num(turn) } : {}) };
}
/** What says when its context was counted and what was let go of it since: with it the context's parts are worked out here as there (context-parts.ts). */
function contextOf(u: Usage): Pick<Usage, "contextAt" | "contextWrote" | "contextCut"> {
  const cut = u.contextCut && typeof u.contextCut === "object" && num(u.contextCut.at) !== undefined ? u.contextCut : undefined;
  return {
    ...(num(u.contextAt) !== undefined ? { contextAt: num(u.contextAt) } : {}),
    ...(num(u.contextWrote) !== undefined ? { contextWrote: num(u.contextWrote) } : {}),
    ...(cut ? { contextCut: { at: num(cut.at)!, ...(num(cut.kept) !== undefined ? { kept: num(cut.kept) } : {}), ...(cut.cleared === true ? { cleared: true as const } : {}) } } : {}),
  };
}
/** How many models a computer may say it has, in all. */
const MODELS_MAX = 1000;
/**
  What a computer says it can run (ComputerFacts.tools), each field checked: only tools it may have (Go, Claude Code, Codex, Liner Code Cli, and the endpoints
  whose ids are `endpoints`), each once, and only models that are its own by their ref, since what the person picks among them is sent back as
  it is and shown on its sessions. Names and counts are capped.
*/
export function toolsOf(x: unknown, endpoints: string[]): ComputerTool[] | undefined {
  if (!Array.isArray(x)) return undefined;
  const out: ComputerTool[] = [];
  let left = MODELS_MAX;
  for (const r of list(x, 100)) {
    const id = typeof r.id === "string" ? r.id : "";
    const kind = id === GO_KEY ? "go" : Object.hasOwn(SIGN_INS, id) ? "signin" : endpoints.includes(id) ? "endpoint" : id === LINER_CLI_PROVIDER ? "cli" : undefined;
    if (!kind || r.kind !== kind || out.some((t) => t.id === id)) continue;
    const starts = kind === "go" ? `opencode:${GO_KEY}/` : kind === "signin" || kind === "cli" ? `${id}:` : `opencode.${id}:`;
    // Liner Code Cli runs on the endpoints it may use, and on no other.
    const its = (ref: string) => kind !== "cli" || endpoints.some((e) => ref.startsWith(`${starts}${e}/`));
    const models = list(r.models, left).flatMap((m) => (typeof m.ref === "string" && m.ref.startsWith(starts) && its(m.ref) && m.ref.length > starts.length && /^[\x21-\x7e]{1,240}$/.test(m.ref) ? [{ ref: m.ref, label: said(m.label, 80) || m.ref.slice(starts.length), ...levelsOf(m) }] : []));
    left -= models.length;
    const why = r.why === undefined ? undefined : oneOf(r.why, WHYS, "failed");
    const detail = why ? said(r.detail, 300) : "";
    out.push({ id, kind, label: kind === "signin" ? SIGN_INS[id] : kind === "go" ? "OpenCode Go" : kind === "cli" ? LINER_CLI_LABEL : said(r.label, 80) || id, models, ...(why ? { why } : {}), ...(detail ? { detail } : {}), ...(!why && r.doubt === true ? { doubt: true as const } : {}) });
  }
  return out;
}

/** What a computer says of itself, kept only in the shape the Computers page reads, each piece short. `endpoints`: the ids of those it may use. */
export function factsOf(x: unknown, endpoints: string[] = []): ComputerFacts | undefined {
  if (!x || typeof x !== "object" || Array.isArray(x)) return undefined;
  const f = x as Record<string, unknown>;
  const s = (k: string) => cleanName(f[k], "").slice(0, 80);
  const n = (k: string) => Math.max(0, num(f[k]) ?? 0);
  const runners = Array.isArray(f.runners) ? f.runners.filter((r): r is string => typeof r === "string" && /^[\w.-]{1,30}$/.test(r)).slice(0, 10) : [];
  return { platform: s("platform"), arch: s("arch"), ...(s("os") ? { os: s("os") } : {}), cores: Math.floor(n("cores")), memoryTotal: n("memoryTotal"), memoryFree: n("memoryFree"), node: s("node"), ...(s("git") ? { git: s("git") } : {}), version: s("version"), runners, maxAgents: Math.floor(n("maxAgents")), ...((tools) => (tools ? { tools } : {}))(toolsOf(f.tools, endpoints)), ...(f.asks === true ? { asks: true as const } : {}) };
}

/** Whether version `a` is older than `b`, by their numbers; one that says none is. */
export function older(a: string | undefined, b: string) {
  const n = (v: string) => (/^(\d+)\.(\d+)\.(\d+)/.exec(v) ?? []).slice(1).map(Number);
  const [x, y] = [n(a ?? ""), n(b)];
  if (!x.length) return true;
  const i = x.findIndex((v, k) => v !== y[k]);
  return i >= 0 && x[i] < (y[i] ?? 0);
}
/** How long opencode.ai's word on a Go key is good for, and how soon it is asked again at the earliest, also where it couldn't be reached. */
const GO_SAID_MS = 5 * 60_000;
const GO_AGAIN_MS = 30_000;
/** How long a yes is good for where nobody looks at the key itself, and how long a no stands when nothing new can be heard. */
const GO_GOOD_MS = 30 * 60_000;
const GO_KEPT_MS = 24 * 3_600_000;
/** How long a session that is about to start waits for that word. */
const GO_WAIT_MS = 3000;

export class Computers {
  readonly file: string;
  private o: ComputersOptions;
  private now: () => number;
  private data: File;
  private saving: NodeJS.Timeout | undefined;
  /** Pairing codes made here and not used yet: in memory only, so a restart ends them. */
  private codes = new Map<string, { expiresAt: number; name?: string; /** The computer it pairs again, rather than a new one. */ as?: string }>();
  /** The computer each code made lately paired, so an SSH run stopped mid-pairing can take back what it made. In memory only. */
  private madeBy = new Map<string, string>();
  /** The one long-poll each computer holds, answered as soon as a command comes. */
  private waiters = new Map<string, () => void>();
  /** What the app asked a computer and waits for, by the ask's id. In memory only: nobody waits for one after a restart. */
  private asking = new Map<string, { computerId: string; cmd: Extract<InboxCommand, { kind: "ask" }>; given: boolean; done: (x: unknown) => void; fail: (e: Error) => void }>();
  /** Polls a computer makes only because it was given a question: they don't count against its rate, which is for what it does by itself. */
  private owed = new Map<string, number>();
  /** Calls counted in the minute now, by computer (and "pair" for everyone's pairing tries). */
  private calls = new Map<string, { from: number; n: number }>();
  /** Computers with a push being read or applied now: a second one at once is refused before its body is read. */
  private pushing = new Set<string>();
  private sweeper: NodeJS.Timeout | undefined;
  /** The headless package handed out at PACKAGE_PATH, with its size and SHA-256, when this Liner Code carries one. */
  private pack: { bytes: Buffer; sha256: string } | undefined;
  /** The keys this Mac sends each computer, as of its last push: taken out of what it sends back (redact). In memory only. */
  private sent = new Map<string, string[]>();
  /**
    What each computer's config gives it (its endpoints, their keys, Go) as a hash, as it was last told or queued: a key
    changed or an endpoint taken out of Settings queues its config, so it stops using what it no longer may. In memory only.
  */
  private given = new Map<string, string>();
  /** The keys each computer has from this Mac as they were then, hashed, by the tool they are for: another one ends what its service said of the last. In memory only. */
  private keyed = new Map<string, Record<string, string>>();
  /** opencode.ai's word on the Go key last asked about, by the key's hash (askGo): `is` unset, it couldn't be told yet. */
  private goSaid?: { key: string; askedAt: number; saidAt: number; is?: boolean; asking?: Promise<void> };
  /** When the list was last sent to the app because a computer was heard from, so a push every two seconds isn't an event each. */
  private toldSeen = new Map<string, number>();

  constructor(o: ComputersOptions) {
    this.o = o;
    this.now = o.now ?? Date.now;
    this.file = join(o.store.home, "computers.json");
    this.data = this.load();
    // The package read once, with its SHA-256, and handed out from memory (about 2 MB): a pack written again over the file
    // while the engine runs (npm run headless:pack from source) can't send bytes that don't match the size and hash it said.
    const pack = o.pack === undefined ? packageFile(o.env) : (o.pack ?? undefined);
    if (pack) {
      try {
        const bytes = readFileSync(pack);
        this.pack = { bytes, sha256: createHash("sha256").update(bytes).digest("hex") };
      } catch (e) {
        o.log?.(`[computers] the headless package didn't read: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    // What a computer would be given changed (an endpoint's key, an endpoint taken out of Settings, the Go key pasted, removed,
    // or OpenCode's own read or not): that computer hears, and only it. Never a throw out of here: this runs inside the
    // store's emit, for whatever saved the key or the setting. One whose inbox is full hears from its next config anyway.
    for (const c of this.data.computers) this.given.set(c.id, this.givenOf(c));
    o.store.on((e) => void ((e.type === "keys" || e.type === "settings") && this.giveAgain()));
    // Each computer's project and its empty folder are there, whatever happened to them while the engine was off.
    for (const c of this.data.computers) {
      const folder = this.folderOf(c.id);
      if (!existsSync(folder)) mkdirSync(folder, { recursive: true });
      if (!o.store.projects.some((p) => p.id === c.projectId)) o.store.putProject({ id: c.projectId, name: c.name, path: folder, git: false, createdAt: c.pairedAt });
    }
    // This Liner Code updated (another version or package) since a computer last read its config: it hears, so it can say
    // `liner update` there.
    for (const c of this.data.computers) this.nudge(c);
  }

  /** Each computer whose config gives it something else than it was last told hears, and a refusal of a key that is another one now is over. */
  private giveAgain() {
    let over = false;
    for (const c of this.data.computers) {
      const had = this.keyed.get(c.id) ?? {};
      const was = this.given.get(c.id);
      const now = this.givenOf(c);
      if (now === was) continue;
      this.given.set(c.id, now);
      const keys = this.keyed.get(c.id) ?? {};
      for (const t of c.facts?.tools ?? []) if ((t.why === "refused" || t.doubt) && keys[t.id] !== had[t.id]) (delete t.why, delete t.detail, delete t.doubt, (over = true));
      if (c.inbox.length < INBOX_MAX && !c.inbox.some((x) => x.kind === "config" && !x.sent)) this.queue(c, { id: randomUUID(), kind: "config" });
    }
    if (over) (this.save(), this.emit());
  }

  /** This Liner Code's version and package, as a computer's config says them. */
  private release() {
    return `${VERSION}|${this.pack?.sha256 ?? ""}`;
  }
  /**
    One config command for a computer whose last config named another version or package, unless one waits already. One that
    never read its config yet reads it as its daemon starts.
  */
  private nudge(c: Stored) {
    if (!c.gotRelease || c.gotRelease === this.release() || c.inbox.some((x) => x.kind === "config")) return;
    if (c.inbox.length < INBOX_MAX) this.queue(c, { id: randomUUID(), kind: "config" });
  }

  private load(): File {
    try {
      const d = JSON.parse(readFileSync(this.file, "utf8")) as Partial<File>;
      if (d && Array.isArray(d.computers)) return { v: 1, computers: d.computers.filter((c) => c && idOk(c.id) && typeof c.keyHash === "string"), leaving: Array.isArray(d.leaving) ? d.leaving : [] };
    } catch {
      // None yet, or unreadable: none paired. A computer paired before pairs again.
    }
    return { v: 1, computers: [], leaving: [] };
  }

  /** Written whole and readable only by you, as mcp-apps.ts writes its file. */
  save() {
    clearTimeout(this.saving);
    this.saving = undefined;
    mkdirSync(this.o.store.home, { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 1), { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, this.file);
  }
  /** How far pushes got and when a computer was last heard from are saved a moment later: pushes come every few seconds. */
  private saveSoon() {
    this.saving ??= setTimeout(() => this.save(), 2000);
    this.saving.unref?.();
  }
  flush() {
    if (this.saving) this.save();
  }

  private emit() {
    this.o.store.emit({ type: "computers", computers: this.list() });
  }

  list(): Computer[] {
    return this.data.computers.map((c) => this.view(c));
  }
  private view(c: Stored): Computer {
    return { ...shown(c), ...(c.ssh && this.o.shell?.(c.ssh.target) ? { shell: true as const } : {}) };
  }

  private get(id: string): Stored {
    const c = this.data.computers.find((x) => x.id === id);
    if (!c) throw new Error("That computer isn't paired any more.");
    return c;
  }

  /** The computer a project stands for, if it's one of theirs. */
  ofProject(projectId: unknown): Computer | undefined {
    const c = this.data.computers.find((x) => x.projectId === projectId);
    return c && this.view(c);
  }
  /** The computer a mirror's session runs on, by name, for what the app is told. */
  nameOf(computerId: string) {
    return this.data.computers.find((x) => x.id === computerId)?.name ?? "another computer";
  }

  /** A one-time code for the bot, and the message you send it: refused while the listener is off, as nothing could reach it. */
  pair(name?: string): ComputerPairing {
    const door = this.o.door();
    if (!door.on || !door.port) throw new Error("Let apps outside Liner Code in first, in Settings › MCP and add-ons. The other computer reaches this Mac through it.");
    const now = this.now();
    const wanted = cleanName(name, "");
    const shownCode = this.pairCode(wanted);
    const to = `${door.publicOrigin ?? `http://127.0.0.1:${door.port}`}${COMPUTERS_PATH}`;
    const named = wanted ? ` --name "${wanted.replace(/["\\$`]/g, "")}"` : "";
    const minutes = Math.round(PAIR_CODE_MS / 60_000);
    // One paste for any bot: the package comes from this Liner Code itself, so it's the very version this one runs.
    const message = this.pack
      ? [`Install Liner Code headless and pair it with my Liner Code (the code works once, for ${minutes} minutes):`, "", `npm install -g --omit=optional "${to}${PACKAGE_PATH}/${shownCode}/${PACKAGE_FILE}" && liner start --pair ${shownCode} --to ${to}${named}`, "", "Then run `liner help --bot` to learn the rest."].join("\n")
      : [
          `Install Liner Code headless from the file I sent you: npm install -g --omit=optional ./liner-code-headless-${VERSION}.tgz`,
          `Then pair it with my Liner Code (the code works once, for ${minutes} minutes):`,
          `liner start --pair ${shownCode} --to ${to}${named}`,
          "Run `liner help --bot` to learn the rest.",
          "",
          "(For you: this Liner Code carries no headless package to hand out, as it was built without `npm run headless:pack`, so send the bot the file yourself.)",
        ].join("\n");
    return { code: shownCode, expiresAt: now + PAIR_CODE_MS, to, message };
  }

  /**
    A one-time code, shown as XXXX-XXXX, in the same code book as pair's: ten minutes, used once. Without the Liner MCP door:
    an environment added over SSH pairs through a door of its own (ssh-env.ts), so the person's Liner MCP stays as it is.
    The name, when given, is what the computer is called once it pairs. `as`: one in the list already, paired again: it stays the computer it was,
    with its sessions here and what it may use, and only its key is new.
  */
  pairCode(name?: string, as?: string): string {
    const now = this.now();
    for (const [k, v] of this.codes) if (v.expiresAt <= now) this.codes.delete(k);
    let code = "";
    for (let i = 0; i < 8; i++) code += PAIR_ALPHABET[randomInt(PAIR_ALPHABET.length)];
    const wanted = cleanName(name, "");
    this.codes.set(code, { expiresAt: now + PAIR_CODE_MS, ...(wanted ? { name: wanted } : {}), ...(as ? { as } : {}) });
    return `${code.slice(0, 4)}-${code.slice(4)}`;
  }
  /** A code that wasn't used, ended at once (an SSH run cancelled before it paired). */
  dropCode(code: string) {
    this.codes.delete(plainCode(code));
    this.madeBy.delete(plainCode(code));
  }
  /** The computer a code paired, while that is still remembered. */
  pairedWith(code: string): string | undefined {
    const id = this.madeBy.get(plainCode(code));
    return id && this.data.computers.some((c) => c.id === id) ? id : undefined;
  }
  /**
    By computer id, what a session there can run on (EnvTools): what the computer said itself, held to what it may use now. Its endpoints, their
    names and their models are Settings' own, so one switched on since it last spoke is there and one switched off isn't; only why one can't
    run is its word. One on an older Liner Code says nothing, and is told from the same by what its version runs (before), with the Go models
    this Mac's OpenCode knows.
  */
  agents(): Record<string, EnvTools> {
    return Object.fromEntries(this.data.computers.map((c) => [c.id, this.toolsFor(c)]));
  }
  private toolsFor(c: Stored): EnvTools {
    const { endpoints, opencodeGo } = this.configOf(c);
    const said = c.facts?.tools;
    const of = (id: string) => said?.find((t) => t.id === id);
    const has = (runner: string) => c.facts?.runners.includes(runner) ?? false;
    // Every endpoint, and Go, runs through OpenCode, which it fetches once one is on.
    const fetched: Stands = has("opencode") ? {} : { why: "fetching" };
    const stands = (t: ComputerTool | undefined): Stands => (t ? { ...(t.why ? { why: t.why } : {}), ...(t.detail ? { detail: t.detail } : {}), ...(t.doubt ? { doubt: true } : {}) } : fetched);
    // Up to 0.3.9 an endpoint in Anthropic's protocol ran through Claude Code there, fetched for it, and one in OpenAI's Responses not at all.
    // A build after it runs the first through OpenCode and says neither which it is: it may be picked, and comes after what surely works.
    const before = (e: Endpoint): Stands => (e.protocol === "responses" ? { why: "failed", detail: `It needs a newer Liner Code on ${c.name}.` } : e.protocol === "chat" ? fetched : has("claude") ? {} : has("opencode") ? { doubt: true } : { why: "fetching" });
    // The levels are that computer's word alone: one that doesn't say them can't be told one either.
    const levelsThere = (t: ComputerTool | undefined, ref: string) => (({ efforts, defaultEffort }: Partial<ToolModel>) => ({ ...(efforts ? { efforts } : {}), ...(defaultEffort ? { defaultEffort } : {}) }))(t?.models.find((m) => m.ref === ref) ?? {});
    const tools: ComputerTool[] = [];
    if (c.opencodeGo) {
      const go = of(GO_KEY);
      // Known here or there: this Mac may have asked opencode.ai before a session there ran into it.
      const why: Stands = !opencodeGo ? { why: "no-key" } : this.goRefused() ? { why: "refused" } : stands(go);
      const known = () => (this.o.goModels?.() ?? []).filter((m) => m.id.startsWith(`${GO_KEY}/`)).map((m) => ({ ref: `opencode:${m.id}`, label: m.label }));
      tools.push({ id: GO_KEY, kind: "go", label: "OpenCode Go", models: go?.models.length ? go.models : known(), ...why });
    }
    for (const e of endpoints) tools.push({ id: e.id, kind: "endpoint", label: e.label, models: endpointModelsOf(e).map((m) => ({ ...levelsThere(of(e.id), m.ref), ...m })), ...(said ? stands(of(e.id)) : before(e)) });
    if (c.linerCli) {
      const t = of(LINER_CLI_PROVIDER);
      const models = cliModelsOf(endpoints);
      const why: Stands = !models.length ? { why: "no-key" } : t ? (t.why === "no-key" ? { why: "fetching" } : stands(t)) : said && !older(c.facts?.version, VERSION) ? { why: "fetching" } : { why: "failed", detail: `It needs a newer Liner Code on ${c.name}.` };
      tools.push({ id: LINER_CLI_PROVIDER, kind: "cli", label: LINER_CLI_LABEL, models: models.map((m) => ({ ...levelsThere(t, m.ref), ...m })), ...why });
    }
    for (const t of said ?? []) if (t.kind === "signin") tools.push(t);
    const first = firstTool(unasked(tools, endpoints));
    return { tools: awayFrom(endpoints, tools), ...(first && !first.why ? { first: first.models[0].ref } : {}), ...(said ? { switches: true as const } : {}), ...(c.ssh && this.pack && (!said || older(c.facts?.version, VERSION)) ? { behind: true as const } : {}) };
  }
  /** The model `asked` for a session on `c`, as an agent's name without its "@", or a sentence why it can't be: what the person picks is checked here before anything goes. */
  private pick(c: Stored, asked: unknown): string {
    const ref = typeof asked === "string" ? asked.trim().replace(/^@/, "") : "";
    const { tools } = this.toolsFor(c);
    // One still on its way may not have said its models yet: it goes by its name alone, and that computer looks at the model once it knows them.
    const t = tools.find((x) => x.models.some((m) => m.ref === ref)) ?? tools.find((x) => (x.kind === "signin" && ref.startsWith(`${x.id}:`)) || (x.kind === "go" && x.why === "fetching" && ref.startsWith(`opencode:${GO_KEY}/`)));
    // That computer waits for it (headless/daemon.ts held). An older Liner Code refuses instead.
    if (t?.why === "fetching" && c.facts?.tools && /^[\x21-\x7e]{1,240}$/.test(ref)) return ref;
    if (t?.why === "signed-out") throw new Error(t.detail ?? `${t.label} isn't signed in on ${c.name}. Sign in to it on that computer's page first, or pick another model.`);
    if (t?.why === "refused") throw new Error(`${t.label} turned the key ${c.name} has away. Put a new one in, or pick another model.`);
    if (t?.why === "no-key" && t.kind === "cli") throw new Error(`${t.label} runs on your API endpoints, and ${c.name} may use none it can reach. Switch one on for it first, or pick another model.`);
    if (t?.why === "no-key") throw new Error(`There's no key for ${t.label} to give ${c.name}. Put one in, or pick another model.`);
    if (t?.why === "failed") throw new Error(`${t.label} can't run on ${c.name}${t.detail ? `: ${t.detail}` : "."}`);
    if (t?.why) throw new Error(`${c.name} is still getting ${t.label} ready. Try again in a minute, or pick another model.`);
    if (!t) throw new Error(`${c.name} has no model called ${ref.slice(0, 120) || "that"}. Pick another.`);
    return ref;
  }
  /** The level `asked` of the model `ref` on `c`, "" being the model's own default, or a sentence why it can't be: only one that computer says the model takes. Undefined with none asked. */
  effortFor(id: string, ref: string | undefined, asked: unknown): string | undefined {
    if (asked === undefined || asked === null) return undefined;
    const c = this.get(id);
    const m = this.toolsFor(c).tools.flatMap((t) => t.models).find((x) => x.ref === ref);
    if (!m?.efforts) throw new Error(`${c.name} doesn't say how hard ${m?.label ?? "that model"} can think, so it can't be changed from here. Updating Liner Code there may help.`);
    if (asked !== "" && !m.efforts.some((e) => e.id === asked)) throw new Error(`${m.label} on ${c.name} has no such effort. Pick another.`);
    return asked as string;
  }
  /** pick, for a session the person starts there (ssh-env.ts startOn), with opencode.ai's word on the Go key as it is now. */
  async pickFor(id: string, asked: unknown): Promise<string> {
    if (typeof asked === "string" && asked.includes(`${GO_KEY}/`)) await this.goWord(GO_WAIT_MS);
    return this.pick(this.get(id), asked);
  }

  /** The headless package this Liner Code carries, with its SHA-256, for an SSH run to copy; undefined for none. */
  packInfo(): { bytes: Buffer; sha256: string } | undefined {
    return this.pack;
  }
  /** One added over SSH marked so (Computer.ssh), or the mark taken off with undefined. */
  setSsh(id: string, via: SshVia | undefined) {
    const c = this.get(id);
    const ok = sshOf(via);
    if (via && !ok) throw new Error("That isn't an SSH target and socket Liner Code keeps.");
    if (ok) c.ssh = ok;
    else delete c.ssh;
    this.save();
    this.emit();
    return this.view(c);
  }

  /** Its name, which of your endpoints it may use, and whether the bot answers asks or keeps keys: told to it as a config command. */
  update(id: string, p: { name?: string; endpoints?: string[]; botAnswers?: boolean; keepKeys?: boolean; access?: Access; opencodeGo?: boolean; linerCli?: boolean }): Computer {
    const c = this.get(id);
    if (p.name !== undefined) {
      const n = cleanName(p.name, "");
      if (!n) throw new Error("Give it a name.");
      c.name = n;
      const project = this.o.store.projects.find((x) => x.id === c.projectId);
      if (project && project.name !== n) this.o.store.putProject({ ...project, name: n });
    }
    if (p.endpoints !== undefined) {
      if (!Array.isArray(p.endpoints) || p.endpoints.some((e) => typeof e !== "string")) throw new Error("endpoints is a list of endpoint ids.");
      const have = new Set((this.o.store.settings.endpoints ?? []).map((e) => e.id));
      // One that was on and was taken out of Settings since is dropped: a page sends the whole list, so it would be refused for good.
      const gone = p.endpoints.find((e) => !have.has(e) && !c.endpoints.includes(e));
      if (gone) throw new Error(`There's no endpoint ${gone.slice(0, 60)} in Settings.`);
      c.endpoints = [...new Set(p.endpoints.filter((e) => have.has(e)))];
    }
    if (p.botAnswers !== undefined) c.botAnswers = p.botAnswers === true;
    if (p.keepKeys !== undefined) c.keepKeys = p.keepKeys === true;
    if (p.opencodeGo === true && !c.opencodeGo && this.goKey().source === "none") throw new Error("There's no OpenCode Go key to give it. Paste your Go key in Settings › Agent tools, or let Liner Code read the one OpenCode signed in with.");
    if (p.opencodeGo !== undefined) c.opencodeGo = p.opencodeGo === true;
    if (p.linerCli !== undefined) {
      if (p.linerCli === true) c.linerCli = true;
      else delete c.linerCli;
    }
    if (p.access !== undefined) {
      if (!ACCESSES.has(p.access)) throw new Error("That isn't an access level.");
      c.access = p.access;
    }
    // One config command is enough: the computer fetches the config as it stands when it gets to it.
    if (!c.inbox.some((x) => x.kind === "config" && !x.sent)) this.queue(c, { id: randomUUID(), kind: "config" });
    this.given.set(c.id, this.givenOf(c));
    this.save();
    this.emit();
    return this.view(c);
  }

  /** Forgotten: its key stops working at once (it may only hear that it's forgotten), and its mirrors and their folder go. */
  forget(id: string) {
    const c = this.get(id);
    this.data.computers = this.data.computers.filter((x) => x.id !== id);
    const now = this.now();
    this.data.leaving = [...this.data.leaving.filter((l) => l.until > now), { keyHash: c.keyHash, until: now + LEAVING_MS, cmd: randomUUID() }];
    this.waiters.get(id)?.();
    for (const a of [...this.asking.values()]) if (a.computerId === id) a.fail(new Error("That computer isn't paired any more."));
    const store = this.o.store;
    for (const t of store.threads.filter((x) => x.remote?.computerId === id || x.projectId === c.projectId)) this.removeMirror(t.id);
    if (store.projects.some((p) => p.id === c.projectId)) store.removeProject(c.projectId);
    rmSync(this.folderOf(id), { recursive: true, force: true });
    // Apps' sessions went there: they come back to this Mac rather than to a computer that's gone.
    // Asked each time with no computer left to name: this Mac, as asking would only ever say.
    if (store.settings.appSessionsOn === id || (store.settings.appSessionsOn === "ask" && !this.data.computers.length)) store.setSettings({ appSessionsOn: "mac" });
    if (store.settings.newSessionsOn === id) store.setSettings({ newSessionsOn: undefined });
    this.save();
    this.emit();
  }

  /**
    A session an app asked for, started on a computer instead of this Mac (Settings.appSessionsOn): its id there is picked
    here, its mirror shows at once as starting (or waiting for the computer to wake), and a `start` command goes to its inbox,
    once `allow` says yes (an app at Asks first waits for your Allow on a card that names the mirror). Nothing runs here.
    Refused, the mirror goes. The computer's pushes fill the mirror as for any of its sessions: the ids line up.
  */
  async startFor(o: { computerId: string; message: string; title: string; folder: string; repo?: string; agent?: string; files?: unknown; /** It works on a branch of its own there (InboxCommand "start"). */ own?: boolean; /** One of the levels of `agent` (effortFor). */ effort?: string; startedBy?: Thread["startedBy"]; /** Lower than the computer's own, for this one. */ access?: Access; /** Nothing is told of it: the caller waits for it and takes it away again. */ hush?: true }, allow?: (t: Thread) => Promise<boolean>): Promise<Thread | null> {
    if (!o.agent && this.get(o.computerId).opencodeGo) await this.goWord(GO_WAIT_MS);
    const c = this.get(o.computerId);
    const store = this.o.store;
    // With none named the computer picks, which knows best what works there. But where this Mac knows better (one on an older Liner Code takes
    // Go's first by the alphabet, whatever became of its key; a key found out here to be refused), it is told. Never Claude Code or Codex, which
    // run on the person's own sign-in there and nobody picked: that computer turns to them itself, where nothing else is on its way.
    const { tools, first } = this.toolsFor(c);
    const own = firstTool(unasked(c.facts?.tools ?? [], this.configOf(c).endpoints).filter((t) => tools.some((x) => x.id === t.id)))?.models[0].ref;
    const sure = first !== own && tools.some((t) => t.kind !== "signin" && t.models.some((m) => m.ref === first));
    const agent = o.agent ?? (sure ? first : undefined);
    const threadId = `th_${randomBytes(8).toString("hex")}`;
    if (o.hush) this.hushed.add(mirrorId(c.id, threadId));
    const now = this.now();
    const awake = now - (c.seenAt ?? 0) < 120_000;
    // A file it can't take is said before there is a session to show for it.
    this.room(c);
    const files = this.filesFor(c, mirrorId(c.id, threadId), o.files);
    const t = store.putThread({
      id: mirrorId(c.id, threadId),
      projectId: c.projectId,
      title: cleanName(o.title, "A session").slice(0, 200),
      agent: agent ? `@${agent}` : "@remote:remote",
      status: "running",
      doing: { text: awake ? `Starting on ${c.name}…` : `Waiting for ${c.name} to wake` },
      access: o.access ?? accessOf(c.access),
      ...(o.effort ? { effort: o.effort } : {}),
      turns: 0,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 },
      remote: { computerId: c.id, threadId },
      ...(o.startedBy ? { startedBy: o.startedBy } : {}),
      createdAt: now,
      updatedAt: now,
    } as Thread);
    if (allow && !(await allow(t))) {
      this.removeMirror(t.id);
      return null;
    }
    // Forgotten while the card waited: nothing goes.
    if (!this.data.computers.includes(c)) {
      this.removeMirror(t.id);
      throw new Error("That computer isn't paired any more.");
    }
    this.queue(c, { id: randomUUID(), kind: "start", threadId, text: o.message, title: t.title, folder: o.folder, ...(o.repo ? { repo: o.repo } : {}), ...(agent ? { agent } : {}), ...(o.effort !== undefined ? { effort: o.effort } : {}), ...(o.access ? { access: o.access } : {}), ...(o.own && o.repo ? { own: true as const } : {}), ...files });
    return store.thread(t.id);
  }

  /** Sessions nothing is told of as they end (startFor's `hush`). */
  private hushed = new Set<string>();

  private folderOf(id: string) {
    return join(this.o.store.home, "computers", id);
  }

  private removeMirror(threadId: string) {
    if (!this.o.store.threads.some((x) => x.id === threadId)) return;
    this.o.store.removeThread(threadId);
    // What you attached to its messages is only this copy's.
    rmSync(join(this.o.store.home, "attachments", threadId), { recursive: true, force: true });
    this.o.store.emit({ type: "thread.removed", id: threadId });
  }

  /** A mirror deleted here: only the mirror goes, and that computer's pushes don't bring it back. Its session there runs on. */
  dropMirror(threadId: string) {
    const t = this.o.store.thread(threadId);
    if (!t.remote) throw new Error("That session isn't another computer's.");
    const c = this.data.computers.find((x) => x.id === t.remote!.computerId);
    if (c) {
      c.dropped = [...(c.dropped ?? []).filter((x) => x !== t.remote!.threadId), t.remote.threadId].slice(-DROPPED_KEPT);
      this.save();
    }
    this.removeMirror(threadId);
  }

  /**
    What you did to a mirror, queued for its computer: a message, a stop, an answer to an approval, a question or a plan. The mirror
    itself is left as it is: the computer's next push says what came of it.
  */
  command(t: Thread, method: string, p: Record<string, unknown>) {
    if (!t.remote) throw new Error("That session isn't another computer's.");
    const c = this.get(t.remote.computerId);
    const threadId = t.remote.threadId;
    const id = randomUUID();
    if (method === "thread.send") {
      const text = typeof p.text === "string" ? p.text : "";
      if (!text.trim() && !(Array.isArray(p.files) && p.files.length)) throw new Error("Write something to send.");
      if (text.length > 100_000) throw new Error("That message is too long to send to another computer.");
      this.room(c);
      if (p.agent === undefined || p.agent === null) {
        const effort = this.effortFor(c.id, t.agent.replace(/^@/, ""), p.effort);
        this.queue(c, { id, kind: "send", threadId, text, ...(effort !== undefined ? { effort } : {}), ...this.filesFor(c, t.id, p.files) });
        if (effort !== undefined) this.o.store.patchThread(t.id, { effort: effort || undefined });
        return null;
      }
      if (!c.facts?.tools) throw new Error(`The Liner Code on ${c.name} is too old to change a session's model. Update it on that computer's page first.`);
      const agent = this.pick(c, p.agent);
      const effort = this.effortFor(c.id, agent, p.effort);
      this.queue(c, { id, kind: "send", threadId, text, agent, ...(effort !== undefined ? { effort } : {}), ...this.filesFor(c, t.id, p.files) });
      // Shown at once as what it goes on with. Where that computer couldn't take it, its session says so and its next push puts this right.
      this.o.store.patchThread(t.id, { agent: `@${agent}`, model: undefined, ...(effort !== undefined ? { effort: effort || undefined } : {}) });
      return null;
    }
    if (method === "thread.stop") return this.queue(c, { id, kind: "stop", threadId });
    const itemId = p.itemId;
    if (typeof itemId !== "string" || itemId.length > 200) throw new Error("Name the ask to answer.");
    const it = this.o.store.timeline(t.id).find((x) => x.id === itemId);
    if (method === "approval.answer") {
      if (it?.kind !== "approval") throw new Error("That isn't an ask for permission.");
      const reason = typeof p.reason === "string" && p.reason.trim() ? p.reason.slice(0, 2000) : undefined;
      const grant = p.grant === "rule" || p.grant === "skill" || p.grant === "turn" ? (p.grant as GrantKind | "turn") : undefined;
      const scope = p.scope === "all" || p.scope === "project" ? p.scope : undefined;
      return this.queue(c, { id, kind: "approval", threadId, itemId, allow: p.allow === true, ...(p.always === true ? { always: true } : {}), ...(reason ? { reason } : {}), ...(grant ? { grant } : {}), ...(scope ? { scope } : {}) });
    }
    if (method === "proposal.answer") {
      if (it?.kind !== "proposal") throw new Error("That isn't a plan.");
      const note = typeof p.note === "string" && p.note.trim() ? p.note.slice(0, 20_000) : undefined;
      return this.queue(c, { id, kind: "proposal", threadId, itemId, approve: p.approve === true, ...(note ? { note } : {}) });
    }
    if (method === "question.answer") {
      if (it?.kind !== "question") throw new Error("That isn't a question.");
      const a = p.answers && typeof p.answers === "object" && !Array.isArray(p.answers) ? Object.fromEntries(Object.entries(p.answers as Record<string, unknown>).filter(([k, v]) => typeof v === "string" && k.length <= 2000).map(([k, v]) => [k, (v as string).slice(0, 2000)])) : undefined;
      return this.queue(c, { id, kind: "question", threadId, itemId, ...(a ? { answers: a } : {}) });
    }
    throw new Error(`${method} doesn't go to another computer.`);
  }

  /**
    What the person attached to a message for a computer: kept here with the session's other attachments, where its message shows them, and
    fetched by that computer from FILE_PATH as it runs the message. Nothing for a message with none.
  */
  private filesFor(c: Stored, mirror: string, files: unknown): { files?: SentFile[] } {
    if (!Array.isArray(files) || !files.length) return {};
    if (!c.facts?.asks) throw new Error(`The Liner Code on ${c.name} is too old to take files. Update it in Settings › Computers and devices, or send the words alone.`);
    if (files.length > SENT_FILES_MAX) throw new Error(`At most ${SENT_FILES_MAX} files go with one message.`);
    const read = files.map((f) => {
      const { name, data } = (f && typeof f === "object" ? f : {}) as { name?: unknown; data?: unknown };
      if (typeof name !== "string" || typeof data !== "string") throw new Error("That file couldn't be read.");
      const bytes = Buffer.from(data, "base64");
      const plain = basename(name.replace(/\\/g, "/")).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(-150);
      const called = !plain || plain === "." || plain === ".." ? "file" : plain;
      if (bytes.length > SENT_FILE_BYTES) throw new Error(`${called} is over ${SENT_FILE_BYTES / 1024 / 1024} MB, too big to send to another computer.`);
      return { bytes, sent: { id: fileId(), name: called, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") } };
    });
    const dir = this.attached(mirror);
    mkdirSync(dir, { recursive: true });
    for (const f of read) writeFileSync(join(dir, `${f.sent.id}-${f.sent.name}`), f.bytes, { mode: 0o600 });
    return { files: read.map((f) => f.sent) };
  }
  private attached(mirror: string) {
    return join(this.o.store.home, "attachments", mirror);
  }
  /** The files of a message as they are kept here, by what that computer calls them ("mf3k2-<id>-shot.png"): one this Mac didn't send is left out. */
  private attachedAs(mirror: string, names: string[]): string[] {
    if (!names.length) return [];
    let here: string[];
    try {
      here = readdirSync(this.attached(mirror));
    } catch {
      return [];
    }
    return names.flatMap((n) => {
      const id = /(?:^|[-/\\])([0-9a-z]{10})-[^/\\]*$/.exec(n)?.[1];
      const f = id && here.find((x) => x.startsWith(`${id}-`));
      return f ? [join(this.attached(mirror), f)] : [];
    });
  }

  /**
    Asks a computer about one of its sessions and waits for the answer (ASKS): the app's own call, sent on. It is handed out once and never
    again, since a commit or a push asked twice would be done twice; one nobody answers in time ends here, and what comes of it then is dropped.
  */
  ask(t: Thread, method: AskMethod, p: Record<string, unknown>): Promise<unknown> {
    if (!t.remote) return Promise.reject(new Error("That session isn't another computer's."));
    let c: Stored;
    let params: Record<string, unknown>;
    try {
      c = this.get(t.remote.computerId);
      params = askParams(method, p);
    } catch (e) {
      return Promise.reject(e as Error);
    }
    if (!c.facts?.asks) return Promise.reject(new Error(`The Liner Code on ${c.name} is too old for that. Update it in Settings › Computers and devices.`));
    if (!this.waiters.has(c.id) && this.now() - (c.seenAt ?? 0) >= ASK_AWAKE_MS) return Promise.reject(new Error(`${c.name} is asleep. Try again once it wakes.`));
    if ([...this.asking.values()].filter((a) => a.computerId === c.id).length >= ASKS_MAX) return Promise.reject(new Error(`${c.name} hasn't answered what it was asked before. Try again in a moment.`));
    const cmd = { id: randomUUID(), kind: "ask" as const, threadId: t.remote.threadId, method, params };
    const ms = this.o.askMs ?? (SLOW_ASKS.includes(method) ? SLOW_ASK_MS : ASK_MS);
    return new Promise<unknown>((resolve, reject) => {
      const over = () => (clearTimeout(timer), this.asking.delete(cmd.id));
      const fail = (e: Error) => (over(), reject(e));
      const timer = setTimeout(() => fail(new Error(`${c.name} didn't answer in time.`)), ms);
      timer.unref?.();
      this.asking.set(cmd.id, { computerId: c.id, cmd, given: false, done: (x) => (over(), resolve(x)), fail });
      this.waiters.get(c.id)?.();
    }).then((x) => {
      const out = answerOf(method, redact(x, this.sent.get(c.id) ?? []));
      // Its next push says so too; until then the row and the box show what was just picked.
      if (method === "thread.update" && this.o.store.threads.some((y) => y.id === t.id)) return this.o.store.patchThread(t.id, params as Partial<Thread>);
      return out;
    });
  }

  /** Refused before anything is kept for a command that has no room to wait in. */
  private room(c: Stored) {
    if (c.inbox.length >= INBOX_MAX) throw new Error(`${c.name} hasn't asked for what waits for it in a long while, so nothing more is queued. Is it asleep?`);
  }
  private queue(c: Stored, cmd: InboxCommand) {
    this.room(c);
    c.inbox.push({ ...cmd, at: this.now() });
    this.save();
    this.waiters.get(c.id)?.();
    // A setting waits for the next time it is awake, and a stop has nothing to stop there while it isn't.
    if (cmd.kind !== "config" && cmd.kind !== "forget" && cmd.kind !== "stop") this.o.waits?.(c.id);
    return null;
  }
  /** Whether something of the person's still waits for a computer. */
  pending(id: string) {
    return this.data.computers.find((c) => c.id === id)?.inbox.some((x) => x.kind !== "config" && x.kind !== "forget" && x.kind !== "stop") ?? false;
  }

  /**
    The Go key a computer would get, and where from: the one you pasted into Liner Code first, else, with your OK to read it
    (Settings.readGoKey), the one OpenCode signed in with on this Mac.
  */
  goKey(): { source: GoKeySource["source"]; key?: string } {
    const mine = this.o.key(GO_KEY)?.trim();
    if (mine) return { source: "liner", key: mine };
    if (this.o.store.settings.readGoKey === true) {
      const found = goKeys(this.o.env ?? process.env)[0];
      if (found) return { source: "opencode", key: found };
    }
    return { source: "none" };
  }
  /** computers.goSource, for the page that shows it: where the key comes from, and whether opencode.ai turned it away (askGo). One OpenCode signed in with anew since goes to the computers that use Go. */
  async goSource(): Promise<GoKeySource> {
    this.giveAgain();
    await this.askGo(GO_SAID_MS);
    const { source } = this.goKey();
    return { source, ...(this.goRefused() ? { refused: true as const } : {}) };
  }
  /**
    opencode.ai's word on the Go key, asked for where a computer uses Go and the last one is old, so a key that expired isn't put first for a
    computer that can't say so itself. Waited for `ms` at most: the ask goes on, and the app hears when it changes what a computer can run.
  */
  async goWord(ms: number) {
    const ask = this.data.computers.some((c) => c.opencodeGo) ? this.askGo(GO_GOOD_MS) : undefined;
    if (!ask) return;
    let t: NodeJS.Timeout | undefined;
    await Promise.race([ask, new Promise<void>((r) => (t = setTimeout(r, ms)))]);
    clearTimeout(t);
  }
  /**
    Asks opencode.ai whether it takes the Go key there is now (goTaken), unless it said so lately: a yes is good for `good` ms, a no is asked
    again after GO_SAID_MS, as the key may have been put right there. No answer isn't a no, and what was said before stands. The ask, or nothing to wait for.
  */
  private askGo(good: number): Promise<void> | undefined {
    const { key } = this.goKey();
    if (!key || !this.o.goTaken) return undefined;
    const mark = sha256(key);
    if (this.goSaid?.key !== mark) this.goSaid = { key: mark, askedAt: -Infinity, saidAt: -Infinity };
    const s = this.goSaid;
    if (s.asking) return s.asking;
    const now = this.now();
    if (now - s.askedAt < GO_AGAIN_MS || (s.is !== undefined && now - s.saidAt < (s.is ? good : GO_SAID_MS))) return undefined;
    s.askedAt = now;
    const was = this.goRefused();
    s.asking = this.o
      .goTaken(key)
      .then((is) => void Object.assign(s, { is, saidAt: this.now() }), () => {})
      .then(() => {
        s.asking = undefined;
        // What the computers can run changed with it.
        if (this.goRefused() !== was) this.emit();
      });
    return s.asking;
  }
  /** Whether opencode.ai turned away the Go key there is now, by its last word, for a day at most. Asks nothing. */
  private goRefused() {
    const s = this.goSaid;
    return s?.is === false && this.now() - s.saidAt < GO_KEPT_MS && s.key === sha256(this.goKey().key ?? "");
  }
  /** A computer's Go works, by what it said since: this Mac's own word against the key is over, and is asked for again. */
  private goWorks() {
    if (!this.goRefused()) return;
    delete this.goSaid!.is;
    this.emit();
  }
  /**
    What a computer's config gives it, as a hash (`given`). The Go key is only looked for while that computer uses Go
    (configOf): reading OpenCode's sign-in on every key or setting change otherwise is waste.
  */
  private givenOf(c: Stored) {
    const { endpoints, keys, opencodeGo, linerCli } = this.configOf(c);
    this.keyed.set(c.id, Object.fromEntries([...endpoints.map((e) => [e.id, keys[endpointKey(e.id)]]), [GO_KEY, keys[GO_KEY]]].flatMap(([id, k]) => (id && k ? [[id, sha256(k)]] : []))));
    return sha256(JSON.stringify({ endpoints, keys, opencodeGo, ...(linerCli ? { linerCli } : {}) }));
  }

  /**
    What a set of switches gives (a computer's, or a server's for its bots, servers.ts): the endpoints it names that Settings has, only their
    keys, and the Go key when Go is on and there is one. `opencodeGo` is false without a key.
  */
  gives(may: Pick<Computer, "endpoints" | "opencodeGo" | "keepKeys" | "linerCli">): Pick<ComputerConfig, "endpoints" | "keys" | "opencodeGo" | "keepKeys" | "linerCli"> {
    const endpoints: Endpoint[] = (this.o.store.settings.endpoints ?? []).filter((e) => may.endpoints.includes(e.id));
    const keys: Record<string, string> = {};
    for (const e of endpoints) {
      const k = this.o.key(endpointKey(e.id));
      if (k) keys[endpointKey(e.id)] = k;
    }
    const go = may.opencodeGo ? this.goKey().key : undefined;
    if (go) keys[GO_KEY] = go;
    return { endpoints, keys, opencodeGo: Boolean(go), keepKeys: may.keepKeys, ...(may.linerCli ? { linerCli: true } : {}) };
  }
  /** What the computer may use, as it is told. */
  configOf(c: Stored): ComputerConfig {
    const { endpoints, keys, opencodeGo, keepKeys, linerCli } = this.gives(c);
    return { name: c.name, endpoints, keys, botAnswers: c.botAnswers, keepKeys, access: accessOf(c.access), opencodeGo, ...(linerCli ? { linerCli } : {}), version: VERSION, ...(this.pack ? { packageSha256: this.pack.sha256 } : {}) };
  }

  /**
    The mirror `id` when it is this computer's own: in its project, marked as its. A computer names only its own session ids;
    the mirror's id is made here from them, and a session that isn't its mirror (one of this Mac's, another computer's) is
    never written to, whatever its id.
  */
  private own(c: Stored, threadId: unknown): { id: string; t?: Thread } | undefined {
    if (!idOk(threadId) || c.dropped?.includes(threadId)) return undefined;
    const id = mirrorId(c.id, threadId);
    const t = this.o.store.threads.find((x) => x.id === id);
    if (t && (t.remote?.computerId !== c.id || t.remote.threadId !== threadId || t.projectId !== c.projectId)) return undefined;
    return { id, t };
  }

  /** A push: what it says of itself, its sessions as they stand, and its events in order, each kept once. Returns how far it got. */
  push(c: Stored, body: PushRequest): number {
    const config = this.configOf(c);
    // The keys this Mac sends it, taken out of whatever it sends back before anything is kept (redact).
    this.sent.set(c.id, Object.values(config.keys).filter((k) => k.length >= 8));
    const facts = redact(factsOf(body.facts, config.endpoints.map((e) => e.id)), this.sent.get(c.id)!);
    // What it can run changed: the app hears with this push, not in half a minute (seen).
    if (facts && JSON.stringify(facts.tools) !== JSON.stringify(c.facts?.tools)) this.toldSeen.delete(c.id);
    // Its service took the key after it had turned it away there.
    const go = (f?: ComputerFacts) => f?.tools?.find((t) => t.id === GO_KEY);
    if (go(c.facts)?.why === "refused" && go(facts) && !go(facts)!.why && !go(facts)!.doubt) this.goWorks();
    if (facts) c.facts = facts;
    // A numbering started afresh there (its first start, or its record of what it sent lost): seq is taken from there, not
    // read as repeats of the old numbering's.
    if (body.epoch !== c.epoch) {
      // Back to the numbering it left a moment ago: two copies of it push in turn, each with its own.
      if (c.prevEpoch && c.prevEpoch.epoch === body.epoch && this.now() < c.prevEpoch.until) this.twoCopies(c, "pushes from two numberings in turn");
      if (c.epoch) c.prevEpoch = { epoch: c.epoch, until: this.now() + TWO_COPIES_MS };
      c.epoch = body.epoch;
      c.seq = 0;
    }
    const threads = new Map<string, Thread>();
    for (const t of Array.isArray(body.threads) ? body.threads : []) if (t && typeof t === "object" && idOk(t.id)) threads.set(t.id, t);
    for (const t of threads.values()) this.safely(c, () => this.mirror(c, t));
    const events = (Array.isArray(body.events) ? body.events : []).filter((e) => e && typeof e === "object" && Number.isSafeInteger(e.seq) && e.seq > 0 && e.event && typeof e.event === "object").sort((a, b) => a.seq - b.seq);
    for (const e of events) {
      // At or below what was kept: a repeat (a push sent again after its answer was lost). The ack is the highest seq seen.
      if (e.seq <= c.seq) continue;
      this.safely(c, () => this.apply(c, e.event, threads));
      c.seq = e.seq;
    }
    this.keepUnder(c);
    return c.seq;
  }

  /** One session or event that doesn't fit is left out, not the push: the rest still show. */
  private safely(c: Stored, work: () => unknown) {
    try {
      work();
    } catch (err) {
      this.o.log?.(`[computers] ${c.name}: something it sent was left out (${err instanceof Error ? err.message : String(err)})`);
    }
  }

  private logOf(id: string) {
    return join(this.o.store.home, "threads", `${id}.jsonl`);
  }
  /** Bytes in a computer's mirror logs now, read from the files themselves: a log rewritten or an item sent again counts as it is. */
  private used(c: Stored) {
    let n = 0;
    for (const t of this.o.store.threads) if (t.remote?.computerId === c.id) n += statSync(this.logOf(t.id), { throwIfNoEntry: false })?.size ?? 0;
    return n;
  }
  private caps() {
    return { bytes: this.o.caps?.bytes ?? MIRROR_BYTES, threads: this.o.caps?.threads ?? MIRROR_THREADS };
  }

  /**
    Its mirrors kept under MIRROR_BYTES and MIRROR_THREADS: the oldest go first, and it says so in the newest. The newest,
    over the bytes alone, keeps only its latest items, up to half of them, and says so too.
  */
  private keepUnder(c: Stored) {
    const cap = this.caps();
    const store = this.o.store;
    const mine = store.threads.filter((t) => t.remote?.computerId === c.id).sort((a, b) => a.updatedAt - b.updatedAt);
    const sizes = new Map(mine.map((t) => [t.id, statSync(this.logOf(t.id), { throwIfNoEntry: false })?.size ?? 0]));
    let total = [...sizes.values()].reduce((a, b) => a + b, 0);
    let gone = 0;
    while (mine.length > 1 && (mine.length > cap.threads || total > cap.bytes)) {
      const t = mine.shift()!;
      c.dropped = [...(c.dropped ?? []).filter((x) => x !== t.remote!.threadId), t.remote!.threadId].slice(-DROPPED_KEPT);
      this.removeMirror(t.id);
      total -= sizes.get(t.id) ?? 0;
      gone++;
    }
    const newest = mine[mine.length - 1];
    const mb = Math.round(cap.bytes / 1024 / 1024);
    const say = (text: string) => newest && store.putItem(newest.id, { kind: "notice", id: `n-${randomUUID()}`, turn: newest.turns, at: this.now(), text });
    if (gone) say(`Liner Code here let go of ${gone === 1 ? "the oldest session" : `the ${gone} oldest sessions`} ${c.name} sent, to keep its sessions on this Mac under ${mb} MB and ${cap.threads} sessions. They still run there.`);
    if (newest && total > cap.bytes) {
      const items = store.timeline(newest.id);
      const kept: Item[] = [];
      let size = 0;
      for (let i = items.length - 1; i >= 0; i--) {
        size += JSON.stringify(items[i]).length + 1;
        if (size > cap.bytes / 2) break;
        kept.unshift(items[i]);
      }
      store.truncate(newest.id, -Infinity);
      for (const it of kept) store.putItem(newest.id, it);
      say(`Liner Code here let go of this session's earlier items from ${c.name}, to keep its sessions on this Mac under ${mb} MB. The whole of it is still there.`);
    }
    if (gone) this.save();
  }

  /** A remote session as its mirror: what the chat and the sidebar show, never what would run it (no worktree, tool session, queue or grants). Your own sorting of it stays. */
  private mirror(c: Stored, t: Thread): Thread | undefined {
    if (!t || typeof t !== "object") return undefined;
    const mine = this.own(c, t.id);
    if (!mine) return undefined;
    const store = this.o.store;
    const { id, t: had } = mine;
    const now = this.now();
    const status = STATUSES.has(t.status) ? t.status : "idle";
    const pick: Partial<Thread> = redact({
      title: cleanName(t.title, "A session").slice(0, 200),
      agent: str(t.agent) || "@remote:remote",
      status,
      access: ACCESSES.has(t.access) ? t.access : "ask",
      turns: Math.max(0, Math.floor(num(t.turns) ?? 0)),
      usage: t.usage && typeof t.usage === "object" ? { inputTokens: num(t.usage.inputTokens) ?? 0, outputTokens: num(t.usage.outputTokens) ?? 0, cacheReadTokens: num(t.usage.cacheReadTokens) ?? 0, costUsd: num(t.usage.costUsd) ?? 0, ...(num(t.usage.contextTokens) !== undefined ? { contextTokens: num(t.usage.contextTokens) } : {}), ...(num(t.usage.contextWindow) !== undefined ? { contextWindow: num(t.usage.contextWindow) } : {}), ...(num(t.usage.compactAt) !== undefined ? { compactAt: num(t.usage.compactAt) } : {}), ...contextOf(t.usage) } : { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 },
      ...(str(t.model) ? { model: str(t.model) } : {}),
      ...(str(t.effort, 40) ? { effort: str(t.effort, 40) } : {}),
      ...(str(t.effortNow, 40) ? { effortNow: str(t.effortNow, 40) } : {}),
      ...(speedOf(t.speed) ? { speed: speedOf(t.speed) } : {}),
      ...(str(t.sidekick) ? { sidekick: str(t.sidekick) } : {}),
      ...(status === "running" && t.doing && typeof t.doing.text === "string" ? { doing: { text: t.doing.text.slice(0, 200) } } : {}),
      ...(t.limit && typeof t.limit.message === "string" ? { limit: { message: t.limit.message.slice(0, 500), provider: String(t.limit.provider ?? "").slice(0, 60), ...(num(t.limit.until) ? { until: num(t.limit.until) } : {}) } } : {}),
      ...(t.goal && typeof t.goal.text === "string" ? { goal: { text: t.goal.text.slice(0, 2000), status: t.goal.status === "met" || t.goal.status === "stopped" ? t.goal.status : "active", turns: num(t.goal.turns) ?? 0, max: num(t.goal.max) ?? 0 } } : {}),
      // Why its last turn failed, whether its turns come back empty, and when a limited one tries again: what that computer says of them.
      ...(t.problem && typeof t.problem.message === "string" ? { problem: { kind: PROBLEM_KINDS.includes(t.problem.kind) ? t.problem.kind : "unknown", message: t.problem.message.slice(0, 1000), ...(num(t.problem.exitCode) !== undefined ? { exitCode: num(t.problem.exitCode) } : {}), ...(str(t.problem.stderr, 2000) ? { stderr: str(t.problem.stderr, 2000) } : {}), ...(typeof t.problem.tool === "string" && /^(?:opencode|claude|codex)(?:\.[\w-]{1,80})?$/.test(t.problem.tool) ? { tool: t.problem.tool } : {}), at: num(t.problem.at) ?? now } } : {}),
      ...(rowPrOf(t.pr) ? { pr: rowPrOf(t.pr) } : {}),
      ...(thereOf(t.there) ? { there: thereOf(t.there) } : {}),
      ...(num(t.emptyTurns) ? { emptyTurns: Math.max(0, Math.floor(num(t.emptyTurns)!)) } : {}),
      ...(t.retry && num(t.retry.at) !== undefined ? { retry: { at: num(t.retry.at)!, n: num(t.retry.n) ?? 0, of: num(t.retry.of) ?? 0, ...(t.retry.gaveUp === true ? { gaveUp: true as const } : {}) } } : {}),
    }, this.sent.get(c.id) ?? []);
    const was = had ? JSON.stringify({ title: had.title, agent: had.agent, status: had.status, access: had.access, turns: had.turns, usage: had.usage, model: had.model, effort: had.effort, effortNow: had.effortNow, speed: had.speed, sidekick: had.sidekick, doing: had.doing, limit: had.limit, goal: had.goal, problem: had.problem, emptyTurns: had.emptyTurns, retry: had.retry, pr: had.pr, there: had.there }) : "";
    const next = { title: pick.title, agent: pick.agent, status: pick.status, access: pick.access, turns: pick.turns, usage: pick.usage, model: pick.model, effort: pick.effort, effortNow: pick.effortNow, speed: pick.speed, sidekick: pick.sidekick, doing: pick.doing, limit: pick.limit, goal: pick.goal, problem: pick.problem, emptyTurns: pick.emptyTurns, retry: pick.retry, pr: pick.pr, there: pick.there };
    if (had && was === JSON.stringify(next)) return had;
    // A turn on Go that ended well: its key works, whatever this Mac heard of it before.
    if (had?.status === "running" && status === "done" && !pick.problem && !pick.emptyTurns && pick.agent!.startsWith(`@opencode:${GO_KEY}/`)) this.goWorks();
    // Finished, failed or asking where it was working: news until you open it, as a session of this Mac's is.
    const news = !had || (had.status === "running" && status !== "running");
    const keep: Partial<Thread> = had ? { startedBy: had.startedBy, pinned: had.pinned, snoozedUntil: had.snoozedUntil, done: had.done, group: had.group, icon: had.icon, archived: had.archived, archivedAt: had.archivedAt, unread: had.unread || news } : { unread: true };
    const created = had?.createdAt ?? Math.min(num(t.createdAt) ?? now, now);
    const mirrored = { id, projectId: c.projectId, ...pick, ...keep, remote: { computerId: c.id, threadId: t.id }, createdAt: created, updatedAt: now } as Thread;
    for (const k of Object.keys(mirrored) as (keyof Thread)[]) if (mirrored[k] === undefined) delete mirrored[k];
    return store.putThread(mirrored);
  }

  private apply(c: Stored, e: EngineEvent, threads: Map<string, Thread>) {
    const store = this.o.store;
    /** The mirror an event names, made from the push's threads when it's new; undefined for one deleted here or never told. */
    const mirrorOf = (threadId: unknown) => {
      const mine = this.own(c, threadId);
      if (!mine) return undefined;
      if (mine.t) return mine.id;
      const t = threads.get(threadId as string);
      return t && this.mirror(c, t) ? mine.id : undefined;
    };
    const put = (id: string, x: unknown) => {
      const it = itemOf(x, this.now(), this.sent.get(c.id) ?? [], { asks: c.facts?.asks === true, files: (names) => this.attachedAs(id, names) });
      if (it) store.putItem(id, it);
    };
    // Where it works comes beside the events, with the session as it stands (PushRequest.threads).
    if (e.type === "thread") return void this.mirror(c, { ...e.thread, there: threads.get(e.thread?.id)?.there });
    if (e.type === "thread.removed") {
      const mine = this.own(c, e.id);
      return void (mine?.t && this.removeMirror(mine.id));
    }
    if (e.type === "item") {
      const id = mirrorOf(e.threadId);
      if (id) put(id, e.item);
      return;
    }
    if (e.type === "timeline") {
      const id = mirrorOf(e.threadId);
      if (!id || !Array.isArray(e.items)) return;
      store.truncate(id, -Infinity);
      for (const x of e.items.slice(-5000)) put(id, x);
      return;
    }
    if (e.type === "notify") {
      const id = mirrorOf(e.threadId);
      // Named as the computer's, first, so one can't pass itself off as this Mac's own word.
      if (id && !this.hushed.has(id) && ["waiting", "done", "error"].includes(e.kind)) store.emit(redact({ type: "notify" as const, threadId: id, kind: e.kind, title: `${c.name}: ${cleanName(e.title, "a session")}`.slice(0, 160), body: cleanName(e.body, "").slice(0, 500) }, this.sent.get(c.id) ?? []));
    }
    // Anything else of its engine (its settings, tools, add-ons, streamed text, which it sends as whole items) is its own and stays there.
  }

  /** A call to the door. `rest` is the path past COMPUTERS_PATH. */
  async serve(req: IncomingMessage, res: ServerResponse, rest: string, url: URL) {
    const method = req.method ?? "GET";
    // The package with a live pairing code, before any key: what the pairing message installs. The code isn't used up, and
    // tries count with /pair's, so the route tells nothing a pairing try wouldn't.
    const byCode = new RegExp(`^${PACKAGE_PATH}/([^/]{1,40})/${PACKAGE_FILE.replace(/\./g, "\\.")}$`).exec(rest);
    if (byCode) {
      if (method !== "GET") return answer(res, 405, { error: "Fetch it with a GET." }, { allow: "GET" });
      if (this.limited("pair", PAIR_RATE)) return answer(res, 429, { error: "Too many tries. Wait a minute." });
      const held = this.codes.get(plainCode(decodeURIComponent(byCode[1])));
      if (!held || held.expiresAt <= this.now()) return answer(res, 403, { error: "That code isn't right, or it has run out. Make a new one in Liner Code › Settings › Computers and devices." });
      return this.sendPack(res);
    }
    if (rest === "/pair") {
      if (method !== "POST") return answer(res, 405, { error: "Pair with a POST." }, { allow: "POST" });
      if (this.limited("pair", PAIR_RATE)) return answer(res, 429, { error: "Too many tries. Wait a minute." });
      const body = await jsonBody<PairRequest>(req, res, SMALL_BODY);
      if (!body) return;
      return this.pairWith(res, body);
    }
    const bearer = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization ?? ""))?.[1] ?? "";
    const c = this.verify(bearer);
    if (!c) {
      const gone = this.leavingOf(bearer);
      // Forgotten: it may only be told so, and say it heard. Everything else is as for no key at all.
      if (gone && rest === "/inbox" && method === "GET") return answer(res, 200, { commands: [{ id: gone.cmd, kind: "forget" }] });
      if (gone && rest === "/inbox/ack" && method === "POST") {
        const ack = await jsonBody<{ ids?: unknown }>(req, res, SMALL_BODY);
        if (!ack) return;
        if (Array.isArray(ack.ids) && ack.ids.includes(gone.cmd)) {
          this.data.leaving = this.data.leaving.filter((l) => l !== gone);
          this.save();
        }
        return answer(res, 200, { ok: true });
      }
      return answer(res, 401, { error: "This computer isn't paired with Liner Code here, or it was forgotten. Pair it again with a new code from Settings › Computers and devices." }, { "www-authenticate": "Bearer" });
    }
    // An answer to a question of this Mac's, and the poll that follows one, are this Mac's own doing: they never use up its calls.
    const asked = rest.startsWith(`${ANSWER_PATH}/`) ? this.asking.get(rest.slice(ANSWER_PATH.length + 1)) : undefined;
    const owed = rest === "/inbox" ? (this.owed.get(c.id) ?? 0) : 0;
    if (owed) this.owed.set(c.id, owed - 1);
    if (!(asked?.computerId === c.id && asked.given) && !owed && this.limited(c.id, COMPUTER_RATE)) return answer(res, 429, { error: `More than ${COMPUTER_RATE} calls in a minute. Wait a moment.` });
    // A push is heard from once it's kept, so the app reads what it said of itself with it.
    if (rest !== "/events") this.seen(c);
    // The package again, for `liner update` on a paired computer.
    if (rest === `${PACKAGE_PATH}/${PACKAGE_FILE}`) {
      if (method !== "GET") return answer(res, 405, { error: "Fetch it with a GET." }, { allow: "GET" });
      return this.sendPack(res);
    }
    if (rest.startsWith(`${ANSWER_PATH}/`)) {
      if (method !== "POST") return answer(res, 405, { error: "Answer with a POST." }, { allow: "POST" });
      // Only what was asked of this computer and is still waited for, looked at before its body is read.
      if (!asked || asked.computerId !== c.id || !asked.given) return answer(res, 404, { error: "Nobody waits for that answer any more." }, { connection: "close" });
      const body = await jsonBody<{ result?: unknown; error?: unknown }>(req, res, ANSWER_MAX_BYTES);
      if (!body) return void asked.fail(new Error(`${c.name}'s answer couldn't be read.`));
      if (typeof body.error === "string") asked.fail(new Error(redact(body.error.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").slice(0, 2000), this.sent.get(c.id) ?? []) || `${c.name} couldn't do that.`));
      else asked.done(body.result);
      return answer(res, 200, { ok: true });
    }
    if (rest.startsWith(`${FILE_PATH}/`)) {
      if (method !== "GET") return answer(res, 405, { error: "Fetch it with a GET." }, { allow: "GET" });
      return this.sendFile(c, res, rest.slice(FILE_PATH.length + 1));
    }
    if (rest === "/config") {
      if (method !== "GET") return answer(res, 405, { error: "Ask with a GET." }, { allow: "GET" });
      const config = this.configOf(c);
      c.gotRelease = this.release();
      this.save();
      return answer(res, 200, config);
    }
    if (rest === "/events") {
      if (method !== "POST") return answer(res, 405, { error: "Push with a POST." }, { allow: "POST" });
      // One push at a time, each read whole before the next: slow bodies can't pile up in memory.
      if (this.pushing.has(c.id)) return answer(res, 429, { error: "A push from this computer is still coming in. Send the next once it's answered." }, { connection: "close" });
      // Still over what its sessions may hold here (the newest alone, which keepUnder cut, filled again in one push): nothing more until it's under.
      if (this.used(c) > this.caps().bytes) return answer(res, 507, { error: `Its sessions here hold more than ${Math.round(this.caps().bytes / 1024 / 1024)} MB.` }, { connection: "close" });
      this.pushing.add(c.id);
      try {
        return await this.pushed(c, req, res);
      } finally {
        this.pushing.delete(c.id);
      }
    }
    if (rest === "/inbox") {
      if (method !== "GET") return answer(res, 405, { error: "Ask with a GET." }, { allow: "GET" });
      const wait = url.searchParams.get("wait") === "1";
      return this.inbox(c, res, wait, url.searchParams.get("fresh") === "1");
    }
    if (rest === "/inbox/ack") {
      if (method !== "POST") return answer(res, 405, { error: "Ack with a POST." }, { allow: "POST" });
      const body = await jsonBody<{ ids?: unknown }>(req, res, SMALL_BODY);
      if (!body) return;
      const ids = new Set(Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string") : []);
      const before = c.inbox.length;
      c.inbox = c.inbox.filter((x) => !ids.has(x.id));
      if (c.inbox.length !== before) this.save();
      return answer(res, 200, { ok: true });
    }
    return answer(res, 404, { error: "Not found" });
  }

  private async pushed(c: Stored, req: IncomingMessage, res: ServerResponse) {
    const body = await jsonBody<PushRequest>(req, res, PUSH_MAX_BYTES);
    if (!body) return;
    if (!Array.isArray(body.events)) return answer(res, 400, { error: "Send events as a list." });
    if (typeof body.epoch !== "string" || !/^[\w.:-]{1,100}$/.test(body.epoch)) return answer(res, 400, { error: "Send the epoch your numbering is in." });
    if (body.events.length > PUSH_MAX_EVENTS) return answer(res, 413, { error: `At most ${PUSH_MAX_EVENTS} events in one push.` });
    // As many sessions as events at most: each named one is a write here.
    if (Array.isArray(body.threads) && body.threads.length > PUSH_MAX_EVENTS) return answer(res, 413, { error: `At most ${PUSH_MAX_EVENTS} sessions in one push.` });
    // Forgotten while its body came in: nothing of it is kept.
    if (!this.data.computers.includes(c)) return answer(res, 401, { error: "This computer was forgotten." });
    const ack = this.push(c, body);
    this.seen(c);
    this.saveSoon();
    return answer(res, 200, { ack });
  }

  /** The package itself, as it was read at start: its type, size and SHA-256 in the headers. 404 with a plain word when there is none. */
  private sendPack(res: ServerResponse) {
    if (!this.pack) return answer(res, 404, { error: "This Liner Code carries no headless package to hand out (a build from source without npm run headless:pack). Ask the person to send the file." });
    res.writeHead(200, { "content-type": "application/gzip", "content-length": String(this.pack.bytes.length), "x-liner-sha256": this.pack.sha256, "cache-control": "no-store", "x-content-type-options": "nosniff" }).end(this.pack.bytes);
  }

  /** A file attached to a message that waits for this computer: by its id, only while the message does, and only to the computer it is for. */
  private sendFile(c: Stored, res: ServerResponse, id: string) {
    const cmd = c.inbox.find((x) => (x.kind === "send" || x.kind === "start") && x.files?.some((f) => f.id === id));
    const f = cmd && "files" in cmd ? cmd.files?.find((x) => x.id === id) : undefined;
    let bytes: Buffer | undefined;
    try {
      if (f && cmd && "threadId" in cmd) bytes = readFileSync(join(this.attached(mirrorId(c.id, cmd.threadId)), `${f.id}-${f.name}`));
    } catch {
      // its session was deleted here meanwhile
    }
    if (!bytes) return answer(res, 404, { error: "That file isn't there any more." });
    res.writeHead(200, { "content-type": "application/octet-stream", "content-length": String(bytes.length), "cache-control": "no-store", "x-content-type-options": "nosniff" }).end(bytes);
  }

  private pairWith(res: ServerResponse, body: PairRequest) {
    const now = this.now();
    const code = plainCode(body.code);
    const held = this.codes.get(code);
    if (!held || held.expiresAt <= now) {
      if (held) this.codes.delete(code);
      return answer(res, 403, { error: "That code isn't right, or it has run out. Make a new one in Liner Code › Settings › Computers and devices." });
    }
    // Used once, whatever comes of it.
    this.codes.delete(code);
    const again = held.as ? this.data.computers.find((c) => c.id === held.as) : undefined;
    const id = again?.id ?? `c${randomBytes(5).toString("hex")}`;
    this.madeBy.set(code, id);
    for (const k of [...this.madeBy.keys()].slice(0, Math.max(0, this.madeBy.size - 50))) this.madeBy.delete(k);
    const key = `lcc_${randomBytes(32).toString("base64url")}`;
    if (again) {
      // What it kept of the pairing before is gone there, its numbering too: it starts from the first one again.
      Object.assign(again, { keyHash: sha256(key), seq: 0, seenAt: now, ...(factsOf(body.facts) ? { facts: factsOf(body.facts) } : {}) });
      for (const k of ["epoch", "prevEpoch", "twoCopiesAt", "gotRelease"] as const) delete again[k];
      this.save();
      this.emit();
      this.o.log?.(`[computers] paired ${again.name} again`);
      return answer(res, 200, { computerId: id, key });
    }
    const name = held.name || this.freeName(cleanName(body.name, "Another computer"));
    const projectId = `pc_${id}`;
    const folder = this.folderOf(id);
    mkdirSync(folder, { recursive: true });
    const c: Stored = { id, name, pairedAt: now, seenAt: now, ...(factsOf(body.facts) ? { facts: factsOf(body.facts) } : {}), endpoints: [], botAnswers: false, keepKeys: true, access: "ask", opencodeGo: false, keyHash: sha256(key), projectId, seq: 0, inbox: [] };
    this.data.computers.push(c);
    this.given.set(c.id, this.givenOf(c));
    this.save();
    this.o.store.putProject({ id: projectId, name, path: folder, git: false, createdAt: now });
    this.emit();
    this.o.log?.(`[computers] paired ${name}`);
    return answer(res, 200, { computerId: id, key });
  }

  private freeName(base: string) {
    const taken = new Set(this.data.computers.map((c) => c.name));
    if (!taken.has(base)) return base;
    for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`;
  }

  /** The computer a key lets in. Every computer is compared, so how long it takes says nothing. */
  private verify(bearer: string): Stored | undefined {
    if (!/^lcc_[\w-]{20,100}$/.test(bearer)) return undefined;
    const h = sha256(bearer);
    let hit: Stored | undefined;
    for (const c of this.data.computers) if (same(c.keyHash, h)) hit = c;
    return hit;
  }
  private leavingOf(bearer: string): Leaving | undefined {
    if (!/^lcc_[\w-]{20,100}$/.test(bearer)) return undefined;
    const h = sha256(bearer);
    const now = this.now();
    let hit: Leaving | undefined;
    for (const l of this.data.leaving) if (l.until > now && same(l.keyHash, h)) hit = l;
    return hit;
  }

  /** A count for the minute now, one number each: a call refused isn't counted, so a flood costs nothing to keep. */
  private limited(id: string, rate: number) {
    const now = this.now();
    let w = this.calls.get(id);
    if (!w || now - w.from >= 60_000) this.calls.set(id, (w = { from: now, n: 0 }));
    if (w.n >= rate) return true;
    w.n++;
    return false;
  }

  /** Heard from: saved soon, and the app told at most once every half minute (Awake reads it), or at once when it was asleep. */
  private seen(c: Stored) {
    const now = this.now();
    const was = c.seenAt ?? 0;
    c.seenAt = now;
    this.saveSoon();
    this.nudge(c);
    if (now - (this.toldSeen.get(c.id) ?? 0) >= 30_000 || now - was > 120_000) {
      this.toldSeen.set(c.id, now);
      this.emit();
    }
  }

  /** What waits for it: at once when something does, else after the wait with none. One long-poll at a time; a newer one ends the older. */
  private inbox(c: Stored, res: ServerResponse, wait: boolean, fresh = false) {
    /*
      A session's commands go together and in the order they were given: with one that is due, those before it that weren't acked go again.
      One that computer still works at it knows by its id. Without this, a computer that started anew would take a message, or a Stop, before
      the ones it was given a moment earlier and never ran, and run what was stopped when its minute is over. Just started (`fresh`), it is given all of them.
    */
    const take = () => {
      const now = this.now();
      const due = (x: Stored["inbox"][number]) => fresh || !x.sent || now - x.sent >= RESEND_MS;
      const sessions = new Set(c.inbox.flatMap((x) => ("threadId" in x && due(x) ? [x.threadId] : [])));
      const out = c.inbox.filter((x) => due(x) || ("threadId" in x && sessions.has(x.threadId)));
      fresh = false;
      for (const x of out) x.sent = now;
      if (out.length) this.save();
      const asks = [...this.asking.values()].filter((a) => a.computerId === c.id && !a.given);
      for (const a of asks) a.given = true;
      if (asks.length) this.owed.set(c.id, 1);
      return [...out.map(({ at: _at, sent: _sent, ...cmd }) => cmd as InboxCommand), ...asks.map((a) => a.cmd)];
    };
    const first = take();
    // A second long-poll while one is still open: the computer's reporter holds one at a time, so another copy of its key asks.
    if (this.waiters.has(c.id)) this.twoCopies(c, "a second inbox poll while one was open");
    if (first.length || !wait) return answer(res, 200, { commands: first });
    this.waiters.get(c.id)?.();
    return new Promise<void>((resolve) => {
      const done = (commands?: InboxCommand[]) => {
        if (this.waiters.get(c.id) === wake) this.waiters.delete(c.id);
        clearTimeout(timer);
        res.off("close", gone);
        if (!res.destroyed && !res.writableEnded) answer(res, 200, { commands: commands ?? [] });
        resolve();
      };
      // A command came (or a newer poll, or it was forgotten): what waits now goes, if this computer is still paired.
      // One whose line has gone takes nothing: a question is handed out once, and would be lost with it.
      const wake = () => done(this.data.computers.includes(c) && !res.destroyed ? take() : []);
      const gone = () => done();
      const timer = setTimeout(() => done([]), this.o.inboxWaitMs ?? INBOX_WAIT_MS);
      timer.unref?.();
      res.on("close", gone);
      this.waiters.set(c.id, wake);
    });
  }

  /** Its key at work from two places: said on the Computers page (Computer.twoCopiesAt) and in the log, once a minute at most. */
  private twoCopies(c: Stored, how: string) {
    const now = this.now();
    if (c.twoCopiesAt && now - c.twoCopiesAt < 60_000) return;
    c.twoCopiesAt = now;
    this.o.log?.(`[computers] ${c.name}: its key is in use from two places (${how})`);
    this.save();
    this.emit();
  }

  /**
    Mirrors that read as working while their computer has said nothing for STALE_MS (it fell asleep, or lost its way here):
    shown as not working, with a notice, rather than as working for good. One waiting on you stays so: your answer waits in
    its inbox. Its next push says how it really stands.
  */
  sweep(now = this.now()) {
    const store = this.o.store;
    for (const c of this.data.computers) {
      if (now - (c.seenAt ?? c.pairedAt) < STALE_MS) continue;
      for (const t of store.threads.filter((x) => x.remote?.computerId === c.id && x.status === "running")) {
        store.patchThread(t.id, { status: "idle" });
        store.putItem(t.id, { kind: "notice", id: `n-${randomUUID()}`, turn: t.turns, at: now, text: `No word from ${c.name} for ${Math.round((now - (c.seenAt ?? c.pairedAt)) / 60_000)} minutes: it may be asleep. What it did since shows here once it's back.` });
      }
    }
  }
  /** Looks for mirrors gone quiet every minute while the engine runs. */
  start() {
    this.sweeper ??= setInterval(() => this.sweep(), 60_000);
    this.sweeper.unref?.();
  }
  stop() {
    clearInterval(this.sweeper);
    this.sweeper = undefined;
    this.flush();
  }
}

/** Long words cut to this: an item's own size cap (MIRROR_ITEM_BYTES) holds the whole of it, this each piece. */
const WORDS = 200_000;
const oneOf = <T extends string>(v: unknown, ok: readonly T[], or: T): T => (ok.includes(v as T) ? (v as T) : or);
const words = (v: unknown, max = WORDS) => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown, max = 500): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object" && !Array.isArray(x)).slice(0, max) : []);
const opt = <K extends string, V>(k: K, v: V | undefined | "") => (v === undefined || v === "" ? {} : ({ [k]: v } as Record<K, V>));
const fileName = (v: unknown) => words(v, 300).replace(/[\u0000-\u001f]/g, " ");

/**
  An item as a mirror may keep it, made again here kind by kind from the fields a chat shows, each checked, so a malformed one
  can't break the store's reading of the session later (an ask's words, its plan count) and nothing else comes along. Its
  words are the other computer's data, and nothing in it names a place on this Mac: a message's attachments, anchor and
  edits, a step's file and its agent's files and frames, a change's files and commits, a finding's file, an add-on's path,
  and a hand-over's note all go, the files said as words where they matter. From a computer that can be asked (`asks`) a change keeps
  its files' names, since that computer shows and undoes them, and its pull request's card stays; a message keeps the files this Mac
  sent with it, as this Mac has them. Undefined for an item a mirror doesn't show (a
  design, a page, an add-on's offer, a Security finding) or one that isn't an item; past MIRROR_ITEM_BYTES, a
  notice says it was left out.
*/
export function itemOf(x: unknown, now = Date.now(), keys: string[] = [], o: { /** That computer answers what the app asks of a change (ComputerFacts.asks). */ asks?: boolean; /** A message's files as this Mac keeps them. */ files?: (names: string[]) => string[] } = {}): Item | undefined {
  if (!x || typeof x !== "object" || Array.isArray(x)) return undefined;
  const r = x as Record<string, unknown>;
  if (typeof r.id !== "string" || !/^[\w.:-]{1,200}$/.test(r.id) || typeof r.turn !== "number" || !Number.isSafeInteger(r.turn) || r.turn < 0) return undefined;
  const base = { id: r.id, turn: r.turn, at: num(r.at) ?? now };
  const it = ((): Record<string, unknown> | undefined => {
    switch (r.kind) {
      case "turn":
        return { ...base, kind: "turn", agent: words(r.agent, 200), model: words(r.model, 200), status: oneOf(r.status, ["running", "done", "stopped", "error"], "done"), ...opt("seconds", num(r.seconds)), ...opt("costUsd", num(r.costUsd)), ...opt("part", typeof r.part === "string" ? oneOf(r.part, ["build", "refine", "repair", "fix", "revise", "takeover"], "fix") : undefined), ...opt("why", str(r.why, 2000)), ...opt("waited", num(r.waited)), ...(r.planning === true ? { planning: true } : {}) };
      case "user":
        return { ...base, kind: "user", text: words(r.text), ...((files) => (files.length ? { files } : {}))(o.files?.(Array.isArray(r.files) ? r.files.slice(0, SENT_FILES_MAX).filter((f): f is string => typeof f === "string") : []) ?? []), ...(r.steer === true ? { steer: true } : {}) };
      case "text":
      case "reasoning":
        return { ...base, kind: r.kind, text: words(r.text), streaming: r.streaming === true, ...opt("seconds", num(r.seconds)) };
      case "tool":
        return { ...base, kind: "tool", tool: words(r.tool, 200), toolKind: oneOf(r.toolKind, ["read", "edit", "write", "exec", "search", "fetch", "think", "task", "web", "other"], "other"), title: words(r.title, 2000), ...opt("input", str(r.input, WORDS)), ...opt("output", str(r.output, WORDS)), status: oneOf(r.status, ["running", "done", "failed", "stopped"], "done"), ...opt("seconds", num(r.seconds)) };
      case "plan":
        return { ...base, kind: "plan", entries: list(r.entries).map((e) => ({ title: words(e.title, 2000), status: oneOf(e.status, ["pending", "in_progress", "completed"], "pending"), ...opt("owner", str(e.owner, 200)) })) };
      case "approval": {
        const grants = list(r.grants, 20).filter((g) => g.kind === "rule" || g.kind === "skill").map((g) => ({ kind: g.kind, label: words(g.label, 500) }));
        const why = list(r.why, 20).map((w) => ({ kind: oneOf(w.kind, ["undo", "outside", "network", "changes", "level"], "level"), text: words(w.text, 2000) }));
        const granted = r.granted && typeof r.granted === "object" ? (r.granted as Record<string, unknown>) : undefined;
        return { ...base, kind: "approval", tool: words(r.tool, 200), title: words(r.title, 2000), ...opt("description", str(r.description, 20_000)), risk: oneOf(r.risk, ["low", "medium", "high"], "high"), fields: list(r.fields, 50).map((f) => ({ label: words(f.label, 200), value: words(f.value, 20_000) })), state: oneOf(r.state, ["asking", "approved", "denied", "expired"], "expired"), ...opt("reason", str(r.reason, 2000)), ...opt("rule", str(r.rule, 2000)), ...opt("says", str(r.says, 2000)), ...(why.length ? { why } : {}), ...(grants.length ? { grants } : {}), ...(granted && (granted.kind === "rule" || granted.kind === "skill" || granted.kind === "turn") ? { granted: { kind: granted.kind, ...opt("label", str(granted.label, 500)) } } : {}), ...(r.turnGrant === true ? { turnGrant: true } : {}), ...opt("answeredAt", num(r.answeredAt)), ...opt("reviewer", str(r.reviewer, 200)) };
      }
      case "question": {
        const strings = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k, a]) => typeof a === "string" && k.length <= 2000).slice(0, 50).map(([k, a]) => [k, (a as string).slice(0, 2000)])) : undefined);
        const questions = list(r.questions, 20).map((q) => ({ question: words(q.question, 2000), ...opt("header", str(q.header, 200)), options: list(q.options, 50).map((o) => ({ label: words(o.label, 500), ...opt("description", str(o.description, 2000)) })), ...(q.multiSelect === true ? { multiSelect: true } : {}) }));
        return { ...base, kind: "question", questions, state: oneOf(r.state, ["asking", "answered", "skipped", "expired"], "expired"), ...opt("answers", strings(r.answers)), ...opt("answeredAt", num(r.answeredAt)), ...opt("partial", strings(r.partial)) };
      }
      case "proposal":
        return { ...base, kind: "proposal", title: words(r.title, 2000), plan: words(r.plan), state: oneOf(r.state, ["asking", "approved", "changed", "expired"], "expired"), ...opt("note", str(r.note, 20_000)), ...(r.auto === true ? { auto: true } : {}), ...opt("answeredAt", num(r.answeredAt)) };
      case "review":
        // A finding's file is said in its note: there is no file of it here to open.
        return { ...base, kind: "review", reviewer: words(r.reviewer, 200), round: Math.floor(num(r.round) ?? 1), status: oneOf(r.status, ["running", "passed", "blocked", "error"], "error"), findings: list(r.findings, 200).map((f) => ({ file: "", severity: oneOf(f.severity, ["blocking", "note"], "note"), note: `${fileName(f.file) ? `${fileName(f.file)}${num(f.line) ? `:${num(f.line)}` : ""}: ` : ""}${words(f.note, 20_000)}` })), ...opt("summary", str(r.summary, 20_000)), ...opt("seconds", num(r.seconds)) };
      case "checkpoint": {
        // One that can be asked shows and undoes its own files there. Its paths stay words here: nothing on this Mac is opened by them.
        if (o.asks) return { ...base, kind: "checkpoint", files: changesOf(r.files, 500), ...opt("from", shaOf(r.from)), ...opt("to", shaOf(r.to)), ...opt("redo", shaOf(r.redo)), ...opt("committed", shaOf(r.committed)), ...(r.reverted === true ? { reverted: true } : {}), ...(Array.isArray(r.done) && r.done.length ? { done: changesOf(r.done, 500) } : {}), ...opt("seconds", num(r.seconds)) };
        // On an older Liner Code there, said as words: a change here would offer a diff and an undo of this Mac's files.
        const files = list(r.files, 200).map((f) => fileName(f.path)).filter(Boolean);
        return { ...base, kind: "notice", text: files.length ? `Changed ${files.length === 1 ? "1 file" : `${files.length} files`} there: ${files.slice(0, 20).join(", ")}${files.length > 20 ? ", …" : ""}` : "Changed files there." };
      }
      case "error":
        return { ...base, kind: "error", message: words(r.message, 20_000), ...(r.why === "refusal" || r.why === "overloaded" ? { why: r.why } : {}), ...opt("provider", str(r.provider, 200)) };
      case "limit":
        return { ...base, kind: "limit", message: words(r.message, 20_000), ...opt("until", num(r.until)), provider: words(r.provider, 200) };
      case "notice":
        return { ...base, kind: "notice", text: words(r.text, 20_000), ...(r.stop === true ? { stop: true } : {}) };
      case "pr":
        // The pull request itself is read from that computer as the card is drawn (pr.status).
        return o.asks ? { ...base, kind: "pr" } : undefined;
      default:
        return undefined;
    }
  })();
  if (!it) return undefined;
  redact(it, keys);
  const size = JSON.stringify(it).length;
  if (size > MIRROR_ITEM_BYTES) return { kind: "notice", id: r.id, turn: r.turn, at: base.at, text: `Something ${Math.round(size / 1024)} KB long was left out here: too big to keep on this Mac.` } as Item;
  return it as Item;
}

/**
  Every string in `v` with each of `keys` written over as "[key]", in place, and `v` back: the keys this Mac sent that
  computer, should an agent there have printed one, never kept or shown here.
*/
export function redact<T>(v: T, keys: string[]): T {
  if (!keys.length) return v;
  const over = (s: string) => keys.reduce((t, k) => (t.includes(k) ? t.split(k).join("[key]") : t), s);
  const walk = (x: unknown): unknown => {
    if (typeof x === "string") return over(x);
    if (Array.isArray(x)) {
      for (let i = 0; i < x.length; i++) x[i] = walk(x[i]);
      return x;
    }
    if (x && typeof x === "object") {
      const o = x as Record<string, unknown>;
      for (const k of Object.keys(o)) o[k] = walk(o[k]);
      return o;
    }
    return x;
  };
  return walk(v) as T;
}

function answer(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers }).end(JSON.stringify(body));
}

/** A JSON body no bigger than `cap`, or undefined once it has answered why not (413 too big, 415 not JSON, 400 not an object). */
async function jsonBody<T>(req: IncomingMessage, res: ServerResponse, cap: number): Promise<T | undefined> {
  if (!String(req.headers["content-type"] ?? "").toLowerCase().includes("application/json")) {
    answer(res, 415, { error: "Send JSON." });
    return undefined;
  }
  // One that runs past the cap is read to its end and dropped, so the answer reaches it; the listener's REQUEST_MS bounds how long.
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size <= cap) chunks.push(c as Buffer);
  }
  if (size > cap) {
    answer(res, 413, { error: `That's more than ${cap} bytes.` });
    return undefined;
  }
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
    return v as T;
  } catch {
    answer(res, 400, { error: "That isn't a JSON object." });
    return undefined;
  }
}
