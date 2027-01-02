/*
  The person's computers at Instabox (contracts/src/instabox.ts): their account, making one and setting it up, and everything about one that
  sleeps. Once set up it is a server your bots live on (servers.ts) and an environment your sessions run on (ssh-env.ts), reached another
  way than theirs (SshRoute): a certificate from Instabox (ssh.ts) and the bridge over one ssh command (bridge.ts), since the gateway there
  forwards nothing from there to here and says nothing of sockets.

  Being awake costs the person money, so one rule comes before every other: nothing Liner Code does by itself wakes a computer or keeps one
  awake. Its state is asked first (a GET, which counts as no use), and only one that runs is given a certificate or a line. The line is up
  while something works there, and for a short while after it was used (useMs, lingerMs); then it goes, so nothing passes over it and the
  computer pauses by its own clock. Used means by the person: a press, their words, a page they opened. A page that only stands open, and
  connects again by itself, isn't. While a session or a bot is known to work there it holds an activity lease, let go of as the work ends;
  "known" means heard from over the line just now, so a line of a list that says "running" for ever holds nothing. A turn that waits for the
  person's answer doesn't work: its computer may sleep, and the answer wakes it.

  What wakes one: the person's own press or words (use), a bot's routine that is due (routine), once for each time it is due, and a bot that
  goes to live there by itself (rouse), on a paid plan alone. One the person paused themselves is woken by them alone, but for a bot whose move
  is half done, which is awake nowhere until it ends (seeThrough). A computer that never pauses (staysOn) keeps its line as any server does.

  A change that costs money is made once: its Idempotency-Key is on the disk before it is sent, and a second try carries the same one. A
  run that fails never deletes what it made.

  The account's other computers (InstaboxState.others), made on Instabox's own page, are only listed, which wakes none. One is taken in by the
  person's press on it (takeIn): from then on it is as one made here, with nothing made, nothing of its own changed and no size taken for one of ours.
*/
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { ChildProcess } from "node:child_process";
import type { EngineEvent, Language } from "../../../contracts/src/index.ts";
import { botsSuit, INSTABOX_HOME, INSTABOX_IDLE_SEC, INSTABOX_KEY, INSTABOX_SIZES, INSTABOX_STEPS, type InstaboxAccount, type InstaboxBox, type InstaboxOther, type InstaboxProblem, type InstaboxRun, type InstaboxSize, type InstaboxSpec, type InstaboxStands, type InstaboxState, type InstaboxStepKey, type InstaboxTier } from "../../../contracts/src/instabox.ts";
import type { Computers } from "../computers.ts";
import type { Servers } from "../servers.ts";
import type { SshEnv, SshRoute } from "../ssh-env.ts";
import { writePrivate } from "../telegram/private-file.ts";
import { bridge } from "./bridge.ts";
import { asRecord, BoxError, Client, errorOf, HELD, line, SWITCHED, timeOf, type Opens } from "./client.ts";
import { Last } from "./last.ts";
import { SignIn, type Keeps } from "./oauth.ts";
import { okId, Ssh } from "./ssh.ts";

/** What a computer's target starts with where a server's or an environment's record keeps one: no ssh is ever given it. */
const TARGET = "instabox:";
/** What a new one starts from: Claude Code, Codex and OpenCode are there. */
const TEMPLATE = "agent-browser";
/** Our lease there. One name, so renewing it never adds a second. */
const LEASE = "liner-code";

export type InstaboxOptions = {
  home: string;
  /** The engine's environment: PATH (where ssh is). */
  env: NodeJS.ProcessEnv;
  /** runtime.keys: the pasted key is kept there as every other is. */
  keys: Map<string, string>;
  /** The names of the keys changed: the app is told. */
  keysChanged?: () => void;
  /** Vault, for a sign-in, and the language its page in the browser is in. */
  keeps?: () => Keeps | undefined;
  language?: () => Language | undefined;
  emit: (e: EngineEvent) => void;
  servers: () => Pick<Servers, "rename" | "cant" | "add" | "run" | "cancel" | "tell" | "has" | "list" | "bots" | "link" | "unlink" | "untilUp" | "connected" | "ask" | "revive" | "moving" | "halfway" | "halfMoved" | "forget" | "gone" | "rpcVia" | "proxy" | "trips">;
  environments: () => Pick<SshEnv, "add" | "run" | "cancel" | "link" | "unlink" | "heardFrom" | "revive" | "pairing" | "isTaken" | "letGo">;
  computers: () => Pick<Computers, "list" | "pending" | "forget" | "update">;
  /** The person's keys that a computer was given, by the names they are shown under. */
  given?: (computerId: string) => string[];
  /** Whether a session of a computer's works, as its mirror here says; and whether one isn't done, which one that waits for an answer isn't either. */
  working: (computerId: string) => boolean;
  unfinished?: (computerId: string) => boolean;
  /** How many bots of this Mac's live on a server now. */
  livesOn: (serverId: string) => number;
  /** All bots are paused: no routine wakes anything. */
  paused?: () => boolean;
  /** Whether this Liner Code carries what is put on a computer: asked before one is made. */
  packs?: () => Promise<boolean>;
  log?: (line: string) => void;
  now?: () => number;
  waits?: Partial<Waits>;
};
type Waits = {
  /** How often everything here is looked at, and how long what was last read of a computer is good for while one is awake, and while all sleep. */
  tickMs: number;
  lookMs: number;
  restMs: number;
  /** How long a line stays after the person used the computer, and after work there ended. */
  useMs: number;
  lingerMs: number;
  /** How long before a routine is due its computer is woken. */
  leadMs: number;
  /** A lease's length, and a try's pause after no answer came. */
  leaseSec: number;
  againMs: number;
  /** How long the engine there is waited for once the line is up. */
  upMs: number;
  /** The pauses between tries to reach one that a half-done move of a bot waits for: one more try than there are pauses (seeThrough). */
  finishMs: number[];
};
const WAITS: Waits = { tickMs: 15_000, lookMs: 60_000, restMs: 5 * 60_000, useMs: 5 * 60_000, lingerMs: 2 * 60_000, leadMs: 75_000, leaseSec: 300, againMs: 2500, upMs: 25_000, finishMs: [1, 5, 15, 60].map((m) => m * 60_000) };
/** What was read of a computer this recently is asked again no more before it is used. */
const FRESH_MS = 1000;
/** A routine's wake that got no clear answer is tried again this long after its time, no longer. */
const ROUTINE_TRIES_MS = 15 * 60_000;
/** A try to wake one that failed isn't made again by itself before this has passed, or before Instabox says, where that is later. */
const AGAIN_MS = 60_000;
const ELSEWHERE = "It belongs to another Instabox account. Connect that one again to use it.";
const AWAY_FROM = "That computer isn't in your Instabox account any more.";
/** What a page asks that may make a bot there: until the list is read again, this Mac doesn't know that one lives there. */
const BEARS = new Set(["bots.create", "bots.hello", "bots.importMake", "bots.pickModel", "bots.answerProposal"]);

const STATES = ["creating", "starting", "running", "stopping", "stopped", "suspending", "suspended", "resuming", "deleting", "deleted", "error"] as const;
/** Instabox's own words for it, and one of ours: it is another account's, so nothing here can tell how it is. */
type MachineState = (typeof STATES)[number] | "elsewhere";
type Stored = {
  id: string;
  name: string;
  /** Kept beside `spec`, which says all there is to know, for a Liner Code from before it: that one drops what has no size it knows. */
  size?: InstaboxSize;
  spec: InstaboxSpec;
  staysOn: boolean;
  /** InstaboxBox.idle, InstaboxBox.yours, InstaboxBox.endsAt and InstaboxBox.apart. */
  idle?: number;
  yours?: true;
  endsAt?: number;
  apart?: "taken" | "lost";
  createdAt: number;
  computerId?: string;
  serverId?: string;
  state: MachineState;
  /** The workspace it is in at Instabox, and billed to. */
  org?: string;
  /** Until when it can't be woken, and whether a check of Instabox's own is why. */
  until?: number;
  locked?: true;
  /** Instabox paused it for its own maintenance, and says when it is over by itself. */
  held?: true;
  /** The person paused it: no routine wakes it. */
  byHand?: true;
  /** Something of the person's waits for it, and the last try to wake it couldn't. */
  owed?: true;
  /** The routine's time it was last woken for, or tried for. */
  tried?: number;
  /** What the last wake or routine came to, where it wasn't what was wanted. */
  why?: string;
  /** Our lease is on it. */
  leased?: true;
  /** It turned up after the run that asked for it was over (InstaboxBox.late). */
  late?: true;
  /** A bot may have been made there since the list of its bots was last read here. */
  born?: true;
  /** The person was told, as it was made or set up, that their bots go to live there by themselves: said to the servers' list once it is up (BotServer.told). */
  told?: true;
};
/** One being made, on the disk before anything is asked: the same key goes with every try. */
type Making = { key: string; name: string; size: InstaboxSize; staysOn: boolean; at: number; org?: string };
/** One of the account's that isn't in the list, as it was last read. */
type Other = Pick<Stored, "id" | "name" | "spec" | "staysOn" | "state" | "until" | "locked" | "held" | "endsAt"> & { private?: true; /** The mark of a run of ours that made it (Making.key). */ run?: string };
/** What one still has of this Mac's that was forgotten while nothing could be taken off it: the computer it was here, by which it still calls itself, and the keys it was given. */
type Left = { id: string; computerId: string; keys: string[] };
/** `org`: the workspace the account read is of. `others`: its computers that aren't in the list. `making`: those asked for whose answer isn't known. */
type File = { v: 1; account?: InstaboxAccount; org?: string; boxes: Stored[]; others: Other[]; making: Making[]; left: Left[] };
/** An account as it was just read, with the workspace it is of and that one's computers, where they could be read. */
type Read = { account: InstaboxAccount; org?: string; others?: Other[] };
/** One whose answer never came is looked for this long: made at all, it is in the account's list at once. */
const MAKING_MS = 3_600_000;

type Live = {
  /** When its state was last read, and whether it took connections then: one that has just started runs a moment before it does. */
  readAt: number;
  ready: boolean;
  usedUntil: number;
  workedAt: number;
  worked: boolean;
  leaseUntil: number;
  /** Its line isn't tried again before this, and how often it failed in a row. */
  notBefore: number;
  fails: number;
  /** Work of before was looked for once since it was last seen awake. */
  looked: boolean;
  /** How often it was tried for a half-done move (seeThrough), and when it may be again. */
  finishes: number;
  finishAt: number;
  doing?: InstaboxStands;
  waking?: Promise<void>;
  lifting?: Promise<void>;
  /** The certificate that is good now, and the one being asked for. */
  way?: { args: string[]; until: number };
  asking?: Promise<string[]>;
  /** Pages that show what was last known. */
  still: Set<ServerResponse>;
};

/**
  What a server's page sends only as the person presses or writes: the one thing that wakes the computer from there. Everything else a page
  asks (its reads, what it does by itself as it opens) is answered from what was last known, or not at all.
*/
const PRESSES = new Set([
  ..."send sendAnyway tryAgain carryOn queue react create side steerAgent rewind".split(" ").map((m) => `thread.${m}`),
  ..."approval.answer question.answer proposal.answer vault.answer apps.answer telegram.answer telegram.learn server.setKey checkpoint.revert git.commit git.push pr.create".split(" "),
  ..."create hello update remove pickModel answerProposal answerModel answerSkill answerTool answerRoutine capAnswer addRoutine updateRoutine removeRoutine runRoutine dropWait endWait tryAgain lookAgain land plan.start plan.again plan.later plan.toHelper talk.goOn talk.stop stopTask freshChat saveMemory forget undoMemory undoJob saveSkill setSkill removeSkill giveSkill takeSkill undoSkill addFile removeFile saveAnswer removeAnswer undoAnswer importMake addMemory".split(" ").map((m) => `bots.${m}`),
]);
/** The most of a page's call that is read here before it goes on: what an engine itself takes. */
const CALL_BYTES = 64 * 1024 * 1024;

const newKey = () => `liner-${randomBytes(18).toString("base64url")}`;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const words = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 300);
const okOrg = (x: unknown): x is string => typeof x === "string" && /^org_[A-Za-z0-9_-]{1,80}$/.test(x);
const okName = (n: string) => /^[a-z0-9][a-z0-9-]{0,62}$/.test(n);
const sizeOf = (spec: unknown): InstaboxSize | undefined => ((s) => (s?.gpus ? undefined : INSTABOX_SIZES.find((x) => x.vcpus === s?.vcpus && x.memMiB === s?.memMiB)?.id))(asRecord(spec));
/** What one has, whatever it is: its own page makes sizes that aren't offered here. */
const specOf = (x: unknown): InstaboxSpec | undefined => {
  const { vcpus, memMiB, gpus, gpuType } = asRecord(x) ?? {};
  const some = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0 && n < 1e8;
  if (!some(vcpus) || !some(memMiB)) return undefined;
  const type = typeof gpuType === "string" && /^[a-z0-9][a-z0-9-]{0,30}$/i.test(gpuType) ? gpuType : undefined;
  // One that says either has one: a machine that costs dollars an hour is never read as a plain one.
  return { vcpus, memMiB, ...(some(gpus) || type ? { gpus: some(gpus) ? gpus : 1 } : {}), ...(type ? { gpuType: type } : {}) };
};
/** Both as one is kept. */
const sized = (spec: InstaboxSpec): Pick<Stored, "size" | "spec"> => ((size) => ({ ...(size ? { size } : {}), spec }))(sizeOf(spec));
const FAULT = "Instabox says something is wrong with it. Look at its page.";
const standsOf = (s: MachineState): InstaboxStands => (s === "creating" ? "making" : s === "starting" || s === "resuming" ? "waking" : s === "running" ? "awake" : s === "suspending" || s === "stopping" ? "sleeping" : s === "suspended" ? "asleep" : s === "stopped" ? "off" : s === "error" ? "error" : s === "elsewhere" ? "elsewhere" : "gone");
const stays = (m: Record<string, unknown>) => m.autoSuspendAfterSeconds === null || m.autoSuspendAfterSeconds === 0;
/** Why Instabox itself holds one down: its maintenance, which is nobody's fault, or a check of what ran there. */
const stopped = (m: Record<string, unknown>): Pick<Stored, "locked" | "held"> => (m.cooldownReason === "admin_hold" ? { held: true } : typeof m.cooldownReason === "string" ? { locked: true } : {});
/** What runs on it: a job of GitHub's, which goes with it as it is done, or a system that isn't Linux, on which nothing of ours runs. */
const jobOf = (m: Record<string, unknown>) => asRecord(m.ciJob) !== undefined;
const linux = (m: Record<string, unknown>) => !/^(macos|windows)/i.test(String(asRecord(m.template)?.id ?? "")) && !asRecord(m.lease) && asRecord(m.queue)?.pool === undefined;
/** The most pages of the account's computers that are read, and how many come on one. */
const PAGES = 10;
const PAGE = 100;
/** One of the account's list as it is kept, each part checked, or nothing for one that can't be used here (InstaboxOther). */
export function otherOf(raw: unknown, org?: string): Other | undefined {
  const m = asRecord(raw);
  const spec = specOf(m?.spec);
  if (!m || !spec || !okId(m.id) || !(STATES as readonly unknown[]).includes(m.state) || m.state === "deleting" || m.state === "deleted") return undefined;
  if ((org && m.orgId !== org) || jobOf(m) || !linux(m)) return undefined;
  const until = timeOf(m.cooldownUntil);
  const endsAt = timeOf(m.deleteAt);
  const run = asRecord(m.metadata)?.["liner-run"];
  return { id: m.id, name: typeof m.name === "string" && okName(m.name) ? m.name : m.id, spec, staysOn: stays(m), state: m.state as MachineState, ...(until === undefined ? {} : { until }), ...stopped(m), ...(endsAt === undefined ? {} : { endsAt }), ...(m.private === true ? { private: true as const } : {}), ...(typeof run === "string" ? { run: run.slice(0, 80) } : {}) };
}
const TIERS: InstaboxTier[] = ["free", "pro", "builder", "team", "enterprise"];

/** The account as Instabox says it (GET /v1/me and /v1/usage), each part checked: what it doesn't say is left out rather than guessed. */
export function accountOf(by: "key" | "signin", me: unknown, usage: unknown, now: number): InstaboxAccount {
  const m = asRecord(me) ?? {};
  const u = asRecord(usage) ?? {};
  const org = asRecord(m.org) ?? asRecord(u.org);
  const tier = TIERS.find((t) => t === org?.tier) ?? "free";
  const specs = Array.isArray(m.allowedSpecs) ? m.allowedSpecs.slice(0, 50).map(sizeOf) : [];
  const sizes = INSTABOX_SIZES.map((s) => s.id).filter((id) => specs.includes(id));
  const limits = asRecord(u.limits);
  const max = limits?.maxMachines;
  const cost = asRecord(u.cost)?.costUSD;
  const count = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1e7;
  const none = Array.isArray(limits?.unlimited) && limits.unlimited.includes("maxMachines");
  const name = line(m.name, 80) || line(m.login, 80);
  return {
    by,
    ...(name ? { name } : {}),
    tier,
    staysOn: tier !== "free" && m.alwaysOnAllowed === true,
    sizes: sizes.length ? sizes : ["medium"],
    ...(count(max) && !(none && max === 0) ? { max } : {}),
    ...(count(u.machines) ? { have: u.machines } : {}),
    ...(tier !== "free" && typeof cost === "number" && Number.isFinite(cost) && cost >= 0 ? { month: cost } : {}),
    ...(m.cardRequired === true ? { needsCard: true } : {}),
    ...(org?.kind === "workspace" ? { shared: true as const } : {}),
    at: now,
  };
}

export class Instabox {
  readonly client: Client;
  readonly signIn: SignIn;
  private o: InstaboxOptions;
  private file: string;
  private data: File;
  private ssh: Ssh;
  private last: Last;
  private lives = new Map<string, Live>();
  /** Those held awake while the Liner for their sessions is put there anew (hold): as one being set up, nothing else is done to them meanwhile. */
  private held = new Set<string>();
  private run?: InstaboxRun;
  /** The run going now: what is stopped with it. */
  private going?: { run: InstaboxRun; stopped: boolean; /** The person said that it may end another computer's sessions there. */ take: boolean; /** Stored.told, for the one it makes. */ told?: boolean; /** One is asked for, and no answer came yet. */ asked?: boolean; sub?: () => void };
  private waits: Waits;
  private now: () => number;
  private timer?: NodeJS.Timeout;
  private soon?: NodeJS.Timeout;
  private looking?: Promise<void>;
  private lastTick = 0;
  /** This Mac slept, and no look has dealt with it yet. */
  private slept = false;
  /** When those whose answer never came were last looked for. */
  private soughtAt = 0;
  private told = "";
  private quitting = false;
  private signInError?: string;
  /** How often the account was asked for (refreshAccount), or another one connected: only the latest word on it is kept. */
  private asks = 0;
  /** How often it was signed in to: each time may be another account. */
  private signIns = 0;

  constructor(o: InstaboxOptions) {
    this.o = o;
    this.now = o.now ?? Date.now;
    this.waits = { ...WAITS, ...o.waits };
    this.file = join(o.home, "instabox", "boxes.json");
    this.ssh = new Ssh(o.home);
    this.last = new Last(o.home);
    this.data = this.read();
    this.signIn = new SignIn({ env: o.env, keeps: () => o.keeps?.(), now: this.now, language: o.language, ended: (r) => void this.signedIn(r) });
    this.client = new Client({ env: o.env, opens: () => this.opens, paid: () => (this.data.account?.tier ?? "free") !== "free", who: () => this.who(), now: this.now });
  }

  private log(l: string) {
    (this.o.log ?? ((x: string) => console.error(x)))(`[instabox] ${l}`);
  }

  /* ---------------------------------------------------------------- what is kept */

  private read(): File {
    try {
      const j = JSON.parse(readFileSync(this.file, "utf8")) as Partial<File>;
      const known = (b: Stored | Other) => b && okId(b.id) && typeof b.name === "string" && [...STATES, "elsewhere"].includes(b.state);
      // One kept before every size was has only the name of one of ours.
      const boxes = (Array.isArray(j.boxes) ? j.boxes : []).filter(known).flatMap(({ size, ...b }) => ((spec) => (spec ? [{ ...b, ...sized(spec) }] : []))(specOf(b.spec) ?? specOf(INSTABOX_SIZES.find((s) => s.id === size))));
      const others = (Array.isArray(j.others) ? j.others : []).filter((o) => known(o) && specOf(o.spec));
      const left = (Array.isArray(j.left) ? j.left : []).filter((l) => l && okId(l.id) && typeof l.computerId === "string" && Array.isArray(l.keys));
      return { v: 1, ...(j.account && TIERS.includes(j.account.tier) && Array.isArray(j.account.sizes) ? { account: j.account } : {}), boxes, others, ...(typeof j.org === "string" ? { org: j.org } : {}), making: (Array.isArray(j.making) ? j.making : []).filter((m) => m && typeof m.key === "string"), left };
    } catch {
      return { v: 1, boxes: [], others: [], making: [], left: [] };
    }
  }
  private save() {
    writePrivate(this.file, `${JSON.stringify(this.data, null, 2)}\n`, { folder: true, sync: true });
  }
  /** Saved, and the app told where what it shows changed. */
  private changed() {
    this.save();
    this.tell();
  }
  private tell() {
    const state = this.state();
    const key = JSON.stringify(state);
    if (key === this.told) return;
    this.told = key;
    this.o.emit({ type: "instabox", state });
  }

  private live(id: string): Live {
    let l = this.lives.get(id);
    if (!l) this.lives.set(id, (l = { readAt: 0, ready: false, usedUntil: 0, workedAt: 0, worked: false, leaseUntil: 0, notBefore: 0, fails: 0, looked: false, finishes: 0, finishAt: 0, still: new Set() }));
    return l;
  }
  private box(id: unknown): Stored {
    const b = this.data.boxes.find((x) => x.id === id);
    if (!b) throw new Error("That computer isn't in Liner Code's list any more.");
    return b;
  }
  private of(target: string) {
    return this.data.boxes.find((b) => `${TARGET}${b.id}` === target);
  }
  private settingUp(b: Stored) {
    return this.going?.run.boxId === b.id || this.held.has(b.id);
  }
  private foreign(b: Stored) {
    return new BoxError("account", `${b.name} belongs to another Instabox account. Connect that one again first.`);
  }
  /** What it is here, where that is still in the lists. */
  private server(b: Stored) {
    return b.serverId && this.o.servers().has(b.serverId) ? b.serverId : undefined;
  }
  private computer(b: Stored) {
    return b.computerId && this.o.computers().list().some((c) => c.id === b.computerId) ? b.computerId : undefined;
  }

  /** The app's view: what was last known, with nothing asked. */
  state(): InstaboxState {
    const { account } = this.data;
    const on = this.opens !== undefined;
    return { ...(on ? { account: structuredClone(account ?? { by: this.signIn.kept ? "signin" : "key", tier: "free", staysOn: false, sizes: ["medium"], at: 0 }) } : {}), boxes: this.data.boxes.map((b) => this.view(b)), others: on ? this.data.others.map((o) => this.viewOther(o)) : [], ...(this.run ? { run: structuredClone(this.run) } : {}), signIn: this.signIn.can, ...(this.signInError && !on ? { signInError: this.signInError } : {}) };
  }
  private view(b: Stored): InstaboxBox {
    const l = this.live(b.id);
    const now = this.now();
    const rests = b.until !== undefined && b.until > now;
    const stands: InstaboxStands = l.doing ?? standsOf(b.state);
    const why = stands === "elsewhere" ? ELSEWHERE : stands === "gone" ? "It isn't in your Instabox account any more." : (rests || b.held) && b.state !== "running" ? this.restWhy(b) : (b.why ?? (stands === "error" ? FAULT : undefined));
    const server = this.server(b);
    const computer = this.computer(b);
    const apart = computer && b.state !== "deleted" && b.state !== "elsewhere" ? b.apart : undefined;
    return { id: b.id, name: b.name, ...(b.size ? { size: b.size } : {}), spec: { ...b.spec }, staysOn: b.staysOn, ...(b.idle ? { idle: b.idle } : {}), ...(b.endsAt === undefined ? {} : { endsAt: b.endsAt }), ...(apart ? { apart } : {}), ...(b.yours ? { yours: true as const } : {}), stands, ...(why ? { why } : {}), ...(rests && b.state !== "running" ? { until: b.until } : {}), ...(computer ? { computerId: computer } : {}), ...(server ? { serverId: server } : {}), ...(server && computer ? { setUp: true as const } : {}), ...(b.state === "running" && this.works(b) ? { working: true as const } : {}), ...(b.late ? { late: true as const } : {}), createdAt: b.createdAt };
  }
  private viewOther(o: Other): InstaboxOther {
    const rests = o.until !== undefined && o.until > this.now() && o.state !== "running";
    const why = rests || (o.held && o.state !== "running") ? this.restWhy(o) : o.state === "error" ? FAULT : undefined;
    const keys = this.data.left.find((l) => l.id === o.id)?.keys ?? [];
    return { id: o.id, name: o.name, spec: { ...o.spec }, stands: standsOf(o.state), staysOn: o.staysOn === true, ...(o.private ? { private: true as const } : {}), ...(o.endsAt === undefined ? {} : { endsAt: o.endsAt }), ...(keys.length ? { keys: [...keys] } : {}), ...(why ? { why } : {}), ...(rests ? { until: o.until } : {}) };
  }
  private restWhy(b: Pick<Stored, "locked" | "held">) {
    return b.held ? HELD : b.locked ? "Instabox has locked this computer after a check of its own. Look at its page." : "It ran as long as the free plan lets it, so it rests for a while.";
  }

  /* ---------------------------------------------------------------- the account */

  private get opens(): Opens | undefined {
    if (this.signIn.kept) return this.signIn.opens;
    const key = this.o.keys.get(INSTABOX_KEY);
    return key ? { signIn: false, header: async () => ({ "x-api-key": key }), refused: async () => false } : undefined;
  }

  /**
    Which account is connected, as a word that is another one for another. Every answer is weighed against it as it comes (client.ts): what was
    asked with the account before says nothing of the computers of this one, and nothing here may read one of them as deleted by its word.
  */
  private who() {
    return this.signIn.kept ? `sign-in ${this.signIns}` : (this.o.keys.get(INSTABOX_KEY) ?? "");
  }
  /** One was connected: what stopped a run before there was a computer is put away, as the way on from it was this. */
  private connected() {
    if (!this.going && this.run?.problem && !this.run.problem.boxId) this.run = undefined;
  }

  /** The account read again. What went wrong stands beside what was known before. */
  private async readAccount(opens: Opens): Promise<Read> {
    const by = opens.signIn ? "signin" : "key";
    const me = await this.client.get("/v1/me", { opens });
    if (typeof asRecord(me)?.login !== "string") throw new BoxError("other", "Instabox answered in a way Liner Code can't read. Try again in a few minutes.");
    // The one workspace all of this is about, where Instabox names it: its plan, its use, and where one is made.
    const org = asRecord(asRecord(me)?.org)?.id;
    const at = okOrg(org) ? org : undefined;
    // What it doesn't let this key read is an error; what only didn't come is left as it was known.
    const or = (e: unknown) => {
      if (e instanceof BoxError && e.kind === "account" && e.status !== 401) throw e;
      return undefined;
    };
    const [usage, others] = await Promise.all([this.client.get(`/v1/usage${at ? `?org=${at}` : ""}`, { opens }).catch(or), this.readOthers(opens, at).catch(or)]);
    const said = at ?? asRecord(asRecord(usage)?.org)?.id;
    return { account: accountOf(by, me, usage, this.now()), ...(okOrg(said) ? { org: said } : {}), ...(others ? { others } : {}) };
  }
  /** Every computer of the account that could be used here, newest first: a list, which wakes none. */
  private async readOthers(opens: Opens, org?: string): Promise<Other[]> {
    const got: { at: number; one: Other }[] = [];
    let cursor = "";
    for (let page = 0; page < PAGES; page++) {
      const r = asRecord(await this.client.get(`/v1/machines?limit=${PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { opens, ms: 15_000 }));
      if (!Array.isArray(r?.machines)) throw new BoxError("other", "Instabox answered in a way Liner Code can't read. Try again in a few minutes.");
      for (const m of r.machines) {
        const one = otherOf(m, org);
        if (one) got.push({ at: timeOf(asRecord(m)?.createdAt) ?? 0, one });
      }
      const next = r.nextCursor;
      if (typeof next !== "string" || !next || next === cursor || next.length > 2000) break;
      cursor = next;
    }
    return got.sort((a, b) => b.at - a.at).map((x) => x.one);
  }
  private kept(a: Read) {
    if (a.others || a.org !== this.data.org) this.noteOthers(a.others ?? []);
    this.data.account = a.account;
    if (a.org) this.data.org = a.org;
    else delete this.data.org;
  }
  /** Those of them that aren't in the list by now, nor on their way to it from a run whose answer never came. */
  private noteOthers(all: Other[]) {
    this.data.others = all.filter((o) => !this.data.boxes.some((b) => b.id === o.id) && !this.data.making.some((m) => m.key === o.run));
  }
  private async refreshAccount() {
    const opens = this.opens;
    if (!opens) return;
    // Asked twice at once, the later one's word stands, whichever is answered first.
    const nth = ++this.asks;
    try {
      const a = await this.readAccount(opens);
      if (this.opens && nth === this.asks) this.kept(a);
    } catch (e) {
      if (!this.opens || nth !== this.asks) return;
      this.data.account = { ...(this.data.account ?? { by: opens.signIn ? "signin" : "key", tier: "free", staysOn: false, sizes: ["medium"], at: 0 }), error: words(e) };
    }
    this.changed();
  }

  /** instabox.state. */
  async asked(p: { fresh?: true }): Promise<InstaboxState> {
    if (p?.fresh && this.opens) {
      await this.refreshAccount();
      for (const b of this.data.boxes) await this.look(b).catch(() => {});
      this.tell();
    }
    return this.state();
  }

  async key(p: { key: string | null }): Promise<InstaboxState> {
    const before = this.who();
    if (p?.key === null) {
      await this.letAllGo();
      this.asks++;
      this.signIn.forget();
      this.o.keys.delete(INSTABOX_KEY);
      delete this.data.account;
      delete this.data.org;
      this.data.others = [];
    } else {
      const key = typeof p?.key === "string" ? p.key.trim() : "";
      if (!/^ibk_[\x21-\x7e]{8,500}$/.test(key)) throw new Error("That isn't an Instabox key. Copy it whole from your Instabox page: it starts with ibk_.");
      // Tried before it is kept: one that isn't taken changes nothing here.
      const account = await this.readAccount({ signIn: false, header: async () => ({ "x-api-key": key }), refused: async () => false });
      // Another workspace's: what the one before holds up is let go of while its key is still here.
      if (this.opens && account.org !== this.data.org) await this.letAllGo();
      // Disconnected, or signed in, while this one was tried: that was the later press.
      if (this.who() !== before) throw new BoxError("account", SWITCHED);
      // An answer to an older question about the account is on its way maybe: from here on it is of another one.
      this.asks++;
      this.signIn.forget();
      this.o.keys.set(INSTABOX_KEY, key);
      this.kept(account);
      this.connected();
      for (const l of this.lives.values()) l.readAt = 0;
    }
    this.changed();
    this.o.keysChanged?.();
    this.lookSoon(0);
    return this.state();
  }

  async signInUrl(): Promise<{ url: string }> {
    this.signInError = undefined;
    const url = await this.signIn.begin();
    this.tell();
    return { url };
  }
  signInCancel(): null {
    this.signIn.cancel();
    return null;
  }
  private async signedIn(r: { ok: true } | { error?: string }) {
    if ("ok" in r) {
      this.signInError = undefined;
      this.signIns++;
      this.asks++;
      // Until it is read, nothing is known of its workspace: a computer it doesn't have reads as another account's, not as deleted.
      delete this.data.org;
      this.data.others = [];
      for (const l of this.lives.values()) l.readAt = 0;
      this.connected();
      this.o.keys.delete(INSTABOX_KEY);
      this.o.keysChanged?.();
      await this.refreshAccount();
      this.lookSoon(0);
      return;
    }
    if (!r.error) return;
    this.signInError = r.error;
    this.tell();
  }

  /* ---------------------------------------------------------------- a computer's state */

  /** What Instabox says of one, taken in part by part. */
  private take(b: Stored, raw: unknown) {
    const m = asRecord(raw);
    if (!m || m.id !== b.id || !(STATES as readonly unknown[]).includes(m.state)) throw new BoxError("other", "Instabox answered in a way Liner Code can't read. Try again in a few minutes.");
    const was = b.state;
    b.state = m.state as MachineState;
    const called = b.name;
    if (typeof m.name === "string" && okName(m.name)) b.name = m.name;
    if (okOrg(m.orgId)) b.org = m.orgId;
    const spec = specOf(m.spec);
    if (spec) {
      delete b.size;
      Object.assign(b, sized(spec));
    }
    b.staysOn = stays(m);
    // What it waited before it was set to stay on is kept: It sleeps goes back to that.
    if (typeof m.autoSuspendAfterSeconds === "number" && m.autoSuspendAfterSeconds > 0) b.idle = m.autoSuspendAfterSeconds;
    b.until = timeOf(m.cooldownUntil);
    b.endsAt = timeOf(m.deleteAt);
    delete b.locked;
    delete b.held;
    Object.assign(b, stopped(m));
    if (b.state === "running") {
      delete b.byHand;
      delete b.until;
      delete b.held;
      if (was !== "running") delete b.why;
    } else this.downed(b);
    this.live(b.id).readAt = this.now();
    this.live(b.id).ready = asRecord(m.runtime)?.ready !== false;
    this.follow(b, called);
  }
  /** Renamed at Instabox: what it is here is called so too, unless the person gave it another name here. */
  private follow(b: Stored, was: string) {
    if (b.name === was) return;
    const server = this.server(b);
    const computer = this.computer(b);
    if (server && this.o.servers().list().servers.find((x) => x.id === server)?.name === was) this.o.servers().rename(server, b.name);
    if (computer && this.o.computers().list().find((x) => x.id === computer)?.name === was) this.o.computers().update(computer, { name: b.name });
  }
  /**
    Asked now, which counts as no use of it. One the account has no more reads as gone, but only by the word of the workspace it is in: to any
    other it isn't there either, and bots that live on would get a second copy here if it were taken for deleted.
  */
  private async look(b: Stored, again = false): Promise<void> {
    try {
      this.take(b, await this.client.get(`/v1/machines/${b.id}`));
    } catch (e) {
      // The account changed as this was asked: the one connected now has the word.
      if (e instanceof BoxError && e.code === "account_switched" && !again) return this.look(b, true);
      if (!(e instanceof BoxError) || e.status !== 404) throw e;
      b.state = b.org !== undefined && b.org === this.data.org ? "deleted" : "elsewhere";
      this.live(b.id).readAt = this.now();
      this.downed(b);
    }
    if (this.data.boxes.includes(b)) this.changed();
  }
  /** Whether it runs, by what was read a moment ago at most: asked before anything that would wake one that doesn't. */
  private async runs(b: Stored) {
    if (this.now() - this.live(b.id).readAt > FRESH_MS) await this.look(b);
    return b.state === "running" && this.live(b.id).ready;
  }
  /** It doesn't run: its lines go, and nothing here counts it as worked on or used. */
  private downed(b: Stored) {
    const l = this.live(b.id);
    l.workedAt = 0;
    l.worked = false;
    l.leaseUntil = 0;
    l.looked = false;
    l.way = undefined;
    // A lease there ended with the run.
    delete b.leased;
    this.unline(b);
  }
  private unline(b: Stored) {
    if (this.settingUp(b)) return;
    const server = this.server(b);
    const computer = this.computer(b);
    if (server) this.o.servers().unlink(server);
    if (computer) this.o.environments().unlink(computer);
  }

  /** The progress of a change there, waited for: a long poll that comes back as it moves. */
  private async settle(raw: unknown, mostMs: number, stopped?: () => boolean): Promise<void> {
    const end = Date.now() + mostMs;
    const who = this.who();
    let op = asRecord(raw);
    let lost = 0;
    const id = op?.id;
    if (typeof id !== "string" || !/^[\w-]{1,80}$/.test(id)) throw new BoxError("other", "Instabox answered in a way Liner Code can't read. Try again in a few minutes.");
    for (;;) {
      if (op?.state === "succeeded") return;
      if (op?.state === "failed") throw errorOf(0, { error: op.error }, { now: this.now() });
      if (stopped?.()) throw new BoxError("other", "Stopped.");
      // Another account knows nothing of a change that was asked of this one.
      if (this.who() !== who) throw new BoxError("account", SWITCHED, { code: "account_switched" });
      if (Date.now() > end) throw new BoxError("busy", "Instabox is taking longer than usual. Look again in a few minutes.");
      const began = Date.now();
      try {
        op = asRecord(await this.client.get(`/v1/operations/${id}?wait=25s`, { ms: 45_000 }));
        lost = 0;
      } catch (e) {
        if (!(e instanceof BoxError) || (!e.unclear && e.kind !== "busy") || ++lost > 5) throw e;
      }
      // An answer that comes at once with nothing new isn't asked for again at once.
      if (op?.state !== "succeeded" && op?.state !== "failed" && Date.now() - began < 1000) await wait(Math.min(this.waits.againMs, 1000));
    }
  }

  /* ---------------------------------------------------------------- waking it */

  /**
    Woken, and ready to be used. "person": their own press or words, which also undoes a pause of theirs. "routine": as something used it,
    which Instabox takes only for one that paused by itself.
  */
  private wakeUp(b: Stored, by: "person" | "routine"): Promise<void> {
    const l = this.live(b.id);
    l.waking ??= this.wakes(b, by).finally(() => {
      l.waking = undefined;
      l.doing = undefined;
      this.changed();
    });
    return l.waking;
  }
  private async wakes(b: Stored, by: "person" | "routine") {
    const l = this.live(b.id);
    await this.look(b);
    if (b.state === "running" && l.ready) return;
    l.doing = "waking";
    this.tell();
    // On its way to sleep: let it get there.
    for (let i = 0; i < 60 && (b.state === "suspending" || b.state === "stopping"); i++) await wait(this.waits.againMs), await this.look(b);
    if (b.state === "elsewhere") throw this.foreign(b);
    if (b.state === "deleting" || b.state === "deleted") throw new BoxError("other", `${b.name} isn't in your Instabox account any more.`);
    if (b.until !== undefined && b.until > this.now()) throw new BoxError("other", this.restWhy(b), { code: "machine_cooldown", until: b.until });
    if ((b.state as MachineState) === "running") {
      // It runs, and takes no connection yet: only waited for.
    } else if (by === "routine") {
      if (b.byHand) throw new BoxError("other", "You let it sleep.", { code: "machine_not_running" });
      try {
        await this.client.ask("POST", `/v1/machines/${b.id}/wake`, { body: {}, ms: 60_000 });
      } catch (e) {
        if (!(e instanceof BoxError) || !e.operationId) throw e;
        await this.settle({ id: e.operationId }, 3 * 60_000);
      }
    } else if (b.state !== "starting" && b.state !== "resuming" && b.state !== "creating") {
      await this.settle(await this.client.ask("POST", `/v1/machines/${b.id}/${b.state === "suspended" ? "resume" : "start"}`, { body: {}, key: newKey(), ms: 60_000 }), 5 * 60_000);
    }
    const end = Date.now() + 3 * 60_000;
    for (;;) {
      await this.look(b);
      const at = b.state as MachineState;
      if (at === "running" && l.ready) break;
      if (at === "elsewhere") throw this.foreign(b);
      if (at === "error" || at === "stopped" || at === "suspended" || at === "deleted") throw new BoxError("other", `${b.name} didn't wake. Try again in a moment.`);
      if (Date.now() > end) throw new BoxError("busy", `${b.name} is taking long to wake. Try again in a few minutes.`);
      await wait(Math.min(this.waits.againMs, 1000));
    }
    delete b.why;
    delete b.owed;
  }

  /** The person's own press or words: awake, its line up, and kept so for a while. */
  private async use(b: Stored) {
    const l = this.live(b.id);
    l.usedUntil = this.now() + this.waits.useMs;
    l.notBefore = 0;
    l.fails = 0;
    try {
      await this.wakeUp(b, "person");
    } catch (e) {
      // What waits for it goes once it can be woken: a rest that ends, an Instabox that answers again.
      if (e instanceof BoxError && (e.code === "machine_cooldown" || e.kind === "busy")) b.owed = true;
      b.why = words(e);
      l.notBefore = this.pause(e);
      this.changed();
      throw e;
    }
    l.usedUntil = this.now() + this.waits.useMs;
    await this.lift(b);
  }

  /** Until when nothing tries again by itself after a wake that failed. The person's next press doesn't wait for it. */
  private pause(e: unknown) {
    const until = e instanceof BoxError ? e.until : undefined;
    // A rest ends when it was said to end.
    return e instanceof BoxError && e.code === "machine_cooldown" && until !== undefined ? until : Math.max(this.now() + AGAIN_MS, until ?? 0);
  }

  /** Its lines up, the engine and headless there started again where the computer started afresh without them. */
  private lift(b: Stored): Promise<void> {
    const l = this.live(b.id);
    l.lifting ??= this.lifts(b, l).finally(() => {
      l.lifting = undefined;
      this.tell();
    });
    return l.lifting;
  }
  private async lifts(b: Stored, l: Live) {
    if (this.quitting || this.settingUp(b) || !(await this.runs(b)) || this.quitting) return;
    const servers = this.o.servers();
    const environments = this.o.environments();
    const until = async (is: () => boolean, ms: number) => {
      const end = Date.now() + ms;
      while (!is() && Date.now() < end && !this.quitting && b.state === "running") await wait(100);
      return is();
    };
    const server = this.server(b);
    const computer = this.computer(b);
    await Promise.all([
      (async () => {
        if (!server || servers.connected(server)) return;
        servers.link(server);
        const runs = () => !this.quitting && b.state === "running";
        if (await servers.untilUp(server, this.waits.upMs, runs)) return;
        if (!(await this.runs(b)) || !(await servers.revive(server))) return;
        servers.unlink(server);
        servers.link(server);
        await servers.untilUp(server, this.waits.upMs * 2, runs);
      })(),
      (async () => {
        // One that is another computer's by now has no line of ours: made in the place of theirs, it would end both (ssh-env.ts prepareFor).
        if (!computer || b.apart || environments.heardFrom(computer)) return;
        await environments.link(computer);
        if ((await until(() => environments.heardFrom(computer) || environments.isTaken(computer), this.waits.upMs)) && !environments.isTaken(computer)) return;
        if (!(await this.runs(b))) return;
        const at = await environments.pairing(`${TARGET}${b.id}`).catch(() => undefined);
        const whose = at && this.whose(b, at);
        if (!whose || whose === "mine") return environments.revive(computer);
        b.apart = whose === "other" ? "taken" : "lost";
        environments.unlink(computer);
        this.changed();
      })(),
    ]);
    if (server && servers.connected(server)) {
      l.fails = 0;
      l.notBefore = 0;
      // What it shows now is what a page of it shows once it sleeps, also when it does so by itself.
      await this.remember(server);
      this.wakePages(l);
    }
  }
  /** Whose sessions one runs, by what the Liner there says it is paired with: this Mac's, another computer's, or nobody's, one this Mac let go of among them. */
  private whose(b: Stored, at: { id?: string; away: boolean }): "mine" | "other" | "nobody" {
    if (!at.id || at.away) return "nobody";
    if (at.id === this.computer(b)) return "mine";
    // Another of this Mac's own: one is a copy of the other, made at Instabox with all that was on it.
    return this.o.computers().list().some((c) => c.id === at.id) || this.data.left.some((l) => l.computerId === at.id) ? "nobody" : "other";
  }
  private async remember(server: string) {
    // Who lives there too: once it sleeps, nothing can be asked before it is deleted or forgotten.
    await this.listed(server);
    await this.last.take(server, (m, p) => this.o.servers().rpcVia(server, m, p, 20_000)).catch(() => {});
  }
  /** The list of its bots read again, from the computer itself. */
  private async listed(server: string) {
    const b = this.data.boxes.find((x) => x.serverId === server);
    if (!this.o.servers().connected(server)) return;
    const was = b?.born;
    if (b) delete b.born;
    try {
      await this.o.servers().bots({ id: server });
      if (!this.o.servers().connected(server)) throw new Error();
      if (was) this.save();
    } catch {
      if (b && was) b.born = true;
    }
  }
  private wakePages(l: Live) {
    for (const res of l.still) res.end();
    l.still.clear();
  }

  /* ---------------------------------------------------------------- the way in (SshRoute) */

  readonly route: SshRoute & { wake(target: string): Promise<void> } = {
    owns: (target) => target.startsWith(TARGET),
    nameOf: (target) => this.of(target)?.name ?? "That computer",
    args: (target) => this.args(target),
    carry: async (target, o): Promise<ChildProcess> => {
      const args = await this.args(target);
      return bridge({ ssh: "ssh", args, env: this.o.env, ...o });
    },
    down: (target) => {
      const b = this.of(target);
      if (!b) return;
      const l = this.live(b.id);
      // Asked anew before the line is tried again: a line that ends is how one that went to sleep is noticed first.
      l.readAt = 0;
      l.notBefore = this.now() + Math.min(60_000, 2000 * 2 ** l.fails++);
      this.lookSoon(500);
    },
    resting: (target) => {
      const b = this.of(target);
      if (!b || this.settingUp(b)) return undefined;
      if (b.state === "elsewhere") return `${b.name} belongs to another Instabox account. Connect that one again first.`;
      if (b.state === "deleted" || b.state === "deleting") return `${b.name} isn't in your Instabox account any more.`;
      if (b.state !== "running") return `${b.name} is asleep. It wakes when you use it.`;
      return this.wanted(b) ? undefined : `Nothing uses ${b.name} now, so it may go to sleep.`;
    },
    wake: async (target) => {
      const b = this.of(target);
      if (b) await this.use(b);
    },
    hold: (target) => this.hold(target),
  };

  /* ---------------------------------------------------------------- bots that go there by themselves (always-on.ts) */

  /**
    What a computer that bots may go to is, by its server, or undefined for one that isn't at Instabox: whether the account's plan is one it
    can stay on with, as last read (`unknown`: it wasn't, or it is another account's), whether it runs, and why nothing here wakes it now; `slept`: only
    because the person let it sleep, so their own press does.
  */
  home(serverId: string): { id: string; plan: "free" | "paid" | "unknown"; staysOn: boolean; awake: boolean; why?: string; slept?: true } | undefined {
    const b = this.data.boxes.find((x) => x.serverId === serverId);
    if (!b) return undefined;
    const { account } = this.data;
    const known = this.opens && account && account.at > 0 && b.state !== "elsewhere" && b.state !== "deleted" && b.state !== "deleting";
    const { why } = this.view(b);
    return { id: b.id, plan: !known ? "unknown" : botsSuit(account) ? "paid" : "free", staysOn: b.staysOn, awake: b.state === "running", ...(b.state === "running" ? {} : b.byHand ? { why: `You let ${b.name} sleep, so it waits until you wake it.`, slept: true as const } : why && (!known || b.held || b.locked || b.state === "error" || (b.until !== undefined && b.until > this.now())) ? { why } : {}) };
  }
  /** Woken for a bot of the person's that goes there by itself, as something that uses it does (wakes, "routine"): its line is up as this answers. It costs them what the bot's own work there will. */
  async rouse(serverId: string): Promise<void> {
    const b = this.data.boxes.find((x) => x.serverId === serverId);
    if (!b || this.home(serverId)?.plan !== "paid") throw new BoxError("other", "Only a computer on a paid Instabox plan is woken for this.");
    if (this.settingUp(b)) throw new BoxError("busy", `${b.name} is being set up.`);
    const l = this.live(b.id);
    await this.wakeUp(b, "routine");
    const stay = () => void (l.usedUntil = Math.max(l.usedUntil, this.now() + this.waits.lingerMs));
    stay();
    await this.lift(b);
    // Counted from now: getting its lines up may have taken all of that, and the bot is still to be asked for.
    stay();
  }
  /** The person's own words wait for one: it is woken for them as for any they write there. */
  async wakeFor(serverId: string): Promise<void> {
    const b = this.data.boxes.find((x) => x.serverId === serverId);
    if (b) await this.use(b);
  }

  /** Woken by the person's press and kept awake, as while it is set up (goes), until what this gives is called. */
  private async hold(target: string): Promise<() => Promise<void>> {
    const b = this.of(target);
    if (!b) throw new BoxError("other", "That computer isn't in Liner Code's list any more.");
    if (this.settingUp(b)) throw new BoxError("other", `${b.name} is being set up. Wait until it is done, or stop it.`);
    if (this.live(b.id).doing) throw new BoxError("other", `${b.name} is busy with something else. Try again in a moment.`);
    this.held.add(b.id);
    const release = async () => {
      this.held.delete(b.id);
      this.live(b.id).usedUntil = this.now() + this.waits.useMs;
      if (b.leased) await this.release(b).catch(() => {});
      this.lookSoon(0);
    };
    try {
      await this.wakeUp(b, "person");
      if (!b.staysOn) await this.lease(b, 1800).catch(() => {});
      return release;
    } catch (e) {
      await release();
      throw e;
    }
  }

  /** ssh's arguments for a computer that runs now, with a certificate that is good for a while yet. Never for one that doesn't: asking for one would wake it. */
  private async args(target: string): Promise<string[]> {
    const b = this.of(target);
    if (!b) throw new BoxError("other", "That computer isn't in Liner Code's list any more.");
    const runs = await this.runs(b);
    if (b.state === "elsewhere") throw this.foreign(b);
    if (!runs) throw new BoxError("other", `${b.name} is asleep. It wakes when you use it.`);
    const l = this.live(b.id);
    if (l.way && l.way.until - this.now() > 120_000) return l.way.args;
    l.asking ??= (async () => {
      l.way = await this.certificate(b, 3600);
      return l.way.args;
    })().finally(() => (l.asking = undefined));
    return l.asking;
  }
  private async certificate(b: Stored, ttlSeconds: number, as: "" | "-terminal" = "") {
    const raw = await this.client.ask("POST", `/v1/machines/${b.id}/connections`, { key: newKey(), body: { publicKey: this.ssh.key(), ttlSeconds }, ms: 60_000 });
    return this.ssh.take(b.id, raw, this.now(), as);
  }

  /* ---------------------------------------------------------------- what is looked at now and then */

  start() {
    this.lastTick = this.now();
    this.timer = setInterval(() => this.lookSoon(0), this.waits.tickMs);
    this.timer.unref?.();
    this.lookSoon(0);
  }
  stop() {
    this.quitting = true;
    clearInterval(this.timer);
    clearTimeout(this.soon);
    this.signIn.cancel();
    if (this.going) {
      this.going.stopped = true;
      this.going.sub?.();
    }
    for (const l of this.lives.values()) this.wakePages(l);
  }
  private lookSoon(ms: number) {
    if (this.quitting) return;
    clearTimeout(this.soon);
    this.soon = setTimeout(() => void this.tick().catch((e) => this.log(words(e))), ms);
    this.soon.unref?.();
  }
  /** One look at everything; asked for again while one goes, that one is waited for. */
  tick(): Promise<void> {
    // Noted while a look goes too: these come on through one that waits long for answers, and stop only while this Mac sleeps, also in the middle of one.
    const now = this.now();
    if (this.lastTick > 0 && now - this.lastTick > this.waits.tickMs * 2 + 60_000) this.slept = true;
    this.lastTick = now;
    this.looking ??= this.ticks().finally(() => {
      this.looking = undefined;
      if (this.slept) this.lookSoon(0);
    });
    return this.looking;
  }
  private async ticks() {
    const now = this.now();
    // This Mac slept: its lines are dead, and what was read of a computer is old.
    const slept = this.slept;
    this.slept = false;
    if (!this.opens) return;
    if (this.data.making.length && !this.going && now - this.soughtAt >= this.waits.lookMs) {
      this.soughtAt = now;
      await this.found();
    }
    for (const b of [...this.data.boxes]) {
      if (this.quitting) return;
      const l = this.live(b.id);
      if (this.settingUp(b) || l.waking || l.doing) continue;
      if (slept) {
        this.downed(b);
        l.usedUntil = 0;
        l.readAt = 0;
        // One try more now, not all of them anew: a Mac that is opened ten times a day would wake it each time.
        l.finishes = Math.min(l.finishes, this.waits.finishMs.length);
        l.finishAt = 0;
      }
      try {
        const age = b.state === "deleted" || (b.state !== "running" && this.data.boxes.every((x) => x.state !== "running")) ? this.waits.restMs : this.waits.lookMs;
        if (now - l.readAt >= age || (this.wanted(b) && now - l.readAt > FRESH_MS && !this.up(b))) await this.look(b);
        await this.seeThrough(b);
        if (b.state === "running") await this.tend(b);
        await this.due(b);
      } catch (e) {
        if (!(e instanceof BoxError)) this.log(`${b.name}: ${words(e)}`);
        else if (e.kind === "account" && this.data.account && this.data.account.error !== e.message) (this.data.account.error = e.message), this.changed();
      }
    }
    this.tell();
  }

  /**
    One that a move of a bot waits for with the bot held on both sides, awake nowhere: it is woken for that and its line made again, whoever began
    the move, on the free plan too, and though the person let it sleep since. A few times, later and later; after that the person settles it. While
    Instabox itself keeps it down nothing is tried, nor counted. What then becomes of the move is servers.ts's to say, by what the engine there answers.
  */
  private async seeThrough(b: Stored) {
    const s = this.server(b);
    const l = this.live(b.id);
    if (!s || !this.o.servers().halfway(s)) return void (l.finishes = l.finishAt = 0);
    const now = this.now();
    if (this.o.servers().connected(s) || ["deleted", "deleting", "elsewhere"].includes(b.state) || (now < l.finishAt && l.finishAt - now < 86_400_000) || l.finishes > this.waits.finishMs.length) return;
    l.finishAt = now + (this.waits.finishMs[l.finishes++] ?? 0);
    try {
      await this.wakeUp(b, "person");
      l.usedUntil = Math.max(l.usedUntil, this.now() + this.waits.useMs);
      await this.lift(b);
    } catch (e) {
      if (e instanceof BoxError && e.code === "machine_cooldown") {
        l.finishes--;
        l.finishAt = Math.max(now, e.until ?? l.finishAt);
      }
      this.log(`${b.name}: a bot is on its way, and it couldn't be woken for that: ${words(e)}`);
    }
  }

  private up(b: Stored) {
    const s = this.server(b);
    const c = this.computer(b);
    return (!s || this.o.servers().connected(s)) && (!c || b.apart !== undefined || this.o.environments().heardFrom(c));
  }
  /** Whether a bot or a session works there, as it was heard over its line just now. */
  private works(b: Stored): boolean {
    const s = this.server(b);
    if (s && this.o.servers().connected(s)) {
      const entry = this.o.servers().list().servers.find((x) => x.id === s);
      if (this.turns(b) > 0 && this.now() - (entry?.factsAt ?? 0) < 150_000) return true;
    }
    const c = this.computer(b);
    return Boolean(c && this.o.working(c) && this.o.environments().heardFrom(c));
  }
  /** The turns that ran there as it was last asked: those that wait for the person aren't among them, where its engine can tell. */
  private turns(b: Stored) {
    const s = this.server(b);
    const facts = s ? this.o.servers().list().servers.find((x) => x.id === s)?.facts : undefined;
    return facts?.running ?? facts?.busy ?? 0;
  }
  /** Whether something there isn't done, a turn that waits for an answer too, as far as is known: it would end with a restart. */
  private unfinished(b: Stored) {
    const s = this.server(b);
    const c = this.computer(b);
    return ((s ? this.o.servers().list().servers.find((x) => x.id === s)?.facts?.busy : undefined) ?? 0) > 0 || Boolean(c && (this.o.unfinished ?? this.o.working)(c));
  }
  /** Whether its line has a reason to be up. */
  private wanted(b: Stored): boolean {
    const now = this.now();
    const l = this.live(b.id);
    const s = this.server(b);
    return b.staysOn || now < l.usedUntil || now - l.workedAt < this.waits.lingerMs || Boolean(s && this.o.servers().moving(s)) || this.works(b);
  }

  /** One that is awake: its line up while there is a reason, a lease while something works, and both let go of after. */
  private async tend(b: Stored) {
    const l = this.live(b.id);
    const now = this.now();
    const s = this.server(b);
    const c = this.computer(b);
    // Work that went on there while this Mac was away: heard from once, and then only for as long as it says so itself.
    if (!l.looked) {
      l.looked = true;
      if (this.turns(b) > 0 || (c && (this.o.working(c) || this.o.computers().pending(c)))) l.usedUntil = Math.max(l.usedUntil, now + this.waits.lingerMs);
    }
    const works = this.works(b);
    if (works) l.workedAt = now;
    else if (l.worked && !this.up(b)) {
      // Its line went while it worked, and what became of the work isn't known: the internet was away, maybe for longer than a line is kept
      // after work. Once Instabox answers and says that it runs, it is heard from once more, for as long as after work; only work heard then
      // makes this so again. One that went to sleep meanwhile isn't worked on any more (downed).
      if (now - l.readAt > FRESH_MS) await this.look(b);
      if (!(await this.runs(b))) return;
      l.worked = false;
      l.usedUntil = Math.max(l.usedUntil, this.now() + this.waits.lingerMs);
      l.notBefore = 0;
      l.fails = 0;
    }
    // Done, or waiting for the person: what it shows now is what they see of it should it sleep before anything else is asked of it.
    if (!works && l.worked && s && this.o.servers().connected(s)) await this.remember(s);
    if (works || this.up(b)) l.worked = works;
    if (this.wanted(b)) {
      if (!this.up(b) && now >= l.notBefore) void this.lift(b).catch((e) => this.log(`${b.name}: ${words(e)}`));
    } else if (!l.lifting && ((s && this.o.servers().connected(s)) || (c && this.o.environments().heardFrom(c)))) {
      if (s && this.o.servers().connected(s)) {
        // The last word before it is let go: what it does next, and what a page of it shows meanwhile.
        const facts = await this.o.servers().ask(s);
        if ((facts?.running ?? facts?.busy ?? 0) > 0 || this.wanted(b)) return;
        await this.remember(s);
        // A bot set out for it meanwhile: let go now, its move would lose its answer.
        if (this.wanted(b)) return;
      }
      this.unline(b);
    } else if (!l.lifting && now >= l.usedUntil) this.unline(b);
    if (works && !b.staysOn) {
      if (l.leaseUntil - now < (this.waits.leaseSec * 1000) / 2 && (await this.runs(b))) await this.lease(b, this.waits.leaseSec);
    } else if (b.leased) await this.release(b);
  }
  private async lease(b: Stored, ttlSeconds: number) {
    if (!b.leased) {
      b.leased = true;
      this.save();
    }
    this.live(b.id).leaseUntil = this.now() + ttlSeconds * 1000;
    await this.client.ask("PUT", `/v1/machines/${b.id}/activity-leases/${LEASE}`, { body: { ttlSeconds } }).catch((e: unknown) => {
      this.live(b.id).leaseUntil = 0;
      throw e;
    });
    // Forgotten while this was asked: nobody would let go of it again.
    if (!this.data.boxes.includes(b)) await this.release(b);
  }
  /** Letting go of a lease wakes nothing. */
  private async release(b: Stored) {
    this.live(b.id).leaseUntil = 0;
    await this.client.ask("DELETE", `/v1/machines/${b.id}/activity-leases/${LEASE}`);
    delete b.leased;
    this.save();
  }

  /** What is due there: the person's own words that couldn't wake it before, and a bot's routine. */
  private async due(b: Stored) {
    const l = this.live(b.id);
    const now = this.now();
    if (b.state === "deleted" || b.state === "deleting" || b.state === "elsewhere" || (b.until !== undefined && b.until > now)) return;
    if (b.state !== "running" && b.owed && !b.byHand && now >= l.notBefore) {
      const c = this.computer(b);
      if (c && this.o.computers().pending(c)) {
        await this.use(b).catch((e: unknown) => {
          if (!(e instanceof BoxError) || (e.kind !== "busy" && e.code !== "machine_cooldown")) delete b.owed;
        });
        return;
      }
      delete b.owed;
      this.save();
    }
    const s = this.server(b);
    const next = s ? this.o.servers().list().servers.find((x) => x.id === s)?.facts?.nextWake : undefined;
    if (!s || next === undefined || b.staysOn || b.tried === next || now < next - this.waits.leadMs || this.o.paused?.()) return;
    if (b.state === "running") {
      b.tried = next;
      l.usedUntil = Math.max(l.usedUntil, Math.max(now, next) + this.waits.lingerMs);
      this.save();
      return void this.lift(b).catch((e) => this.log(`${b.name}: ${words(e)}`));
    }
    if (now < l.notBefore) return;
    try {
      // Once for each time a routine is due, saved first: a Mac that quits here wakes nothing twice.
      b.tried = next;
      this.save();
      await this.wakeUp(b, "routine");
      l.usedUntil = Math.max(this.now(), next) + this.waits.lingerMs;
      await this.lift(b);
      await this.o.servers().ask(s);
    } catch (e) {
      const again = e instanceof BoxError && (e.code === "machine_cooldown" || ((e.kind === "busy" || e.unclear) && this.now() < next + ROUTINE_TRIES_MS));
      if (e instanceof BoxError && e.code === "machine_not_running") {
        b.byHand = true;
        b.why = "A routine was due while you had it asleep. Wake it to go on.";
      } else b.why = again ? "A routine is due there. It runs once the computer can wake." : `A routine was due, and the computer couldn't be woken: ${words(e)}`;
      if (again) {
        delete b.tried;
        l.notBefore = this.pause(e);
      }
      this.changed();
    }
  }

  /** Something of the person's waits for a computer of theirs (computers.ts): it is woken for it, if it is one of these. */
  waitsFor(computerId: string) {
    const b = this.data.boxes.find((x) => x.computerId === computerId);
    // Nothing there would hear it: it waits until the person links that computer again.
    if (b && !b.apart) void this.use(b).catch((e) => this.log(`${b.name}: ${words(e)}`));
  }

  /** Every line and lease let go of: the account goes. */
  private async letAllGo() {
    for (const b of this.data.boxes) {
      this.unline(b);
      if (b.leased) await this.release(b).catch(() => {});
    }
  }

  /* ---------------------------------------------------------------- a server's page */

  /**
    The window's page of a server that is one of these (main.ts, server.ts /remote): passed on while its line is up. While it isn't, the page
    gets what was last known, and stays; what the person presses or writes there wakes the computer and goes on to it. False: not one of these.
  */
  remote(req: IncomingMessage, res: ServerResponse, serverId: string, rest: string): boolean {
    const b = this.data.boxes.find((x) => x.serverId === serverId);
    if (!b || !this.server(b)) return false;
    void this.shows(b, serverId, req, res, rest).catch((e) => {
      this.log(`${b.name}: ${words(e)}`);
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" }).end(`${b.name} can't be reached right now.`);
      else res.destroy();
    });
    return true;
  }
  private async shows(b: Stored, serverId: string, req: IncomingMessage, res: ServerResponse, rest: string) {
    const servers = this.o.servers();
    const l = this.live(b.id);
    const up = () => servers.connected(serverId);
    if (rest === "events") {
      // Opened by the person, as the page says the first time it asks: an awake one is reached, and one that sleeps is left asleep. A page
      // that connects again says nothing, and is shown what is known.
      if (URL.parse(req.url ?? "", "http://127.0.0.1")?.searchParams.get("opened") === "1") {
        if (b.state === "running") l.usedUntil = Math.max(l.usedUntil, this.now() + this.waits.useMs);
        if (!up() && b.state === "running" && this.opens) await this.lift(b).catch(() => {});
      }
      if (up()) return servers.proxy(req, res, serverId, rest);
      const had = this.last.of(serverId);
      if (!had) return void res.writeHead(503, { "content-type": "text/plain; charset=utf-8" }).end(`${b.name} is asleep. It wakes when you use it.`);
      if (res.destroyed) return;
      res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'" });
      res.write(`${JSON.stringify({ type: "hello", snapshot: had.snapshot })}\n`);
      l.still.add(res);
      const beat = setInterval(() => res.write("\n"), 15_000);
      beat.unref?.();
      res.on("close", () => (clearInterval(beat), l.still.delete(res)));
      return;
    }
    if (rest !== "rpc" || req.method !== "POST") {
      if (up()) return servers.proxy(req, res, serverId, rest);
      return void res.writeHead(503, { "content-type": "text/plain; charset=utf-8" }).end(`${b.name} is asleep. It wakes when you use it.`);
    }
    const got: Buffer[] = [];
    let size = 0;
    for await (const c of req as AsyncIterable<Buffer>) {
      if ((size += c.length) > CALL_BYTES) return void res.writeHead(413).end();
      got.push(c);
    }
    const body = Buffer.concat(got);
    const answer = (x: unknown) => void res.writeHead(200, { "content-type": "application/json", "x-content-type-options": "nosniff" }).end(JSON.stringify(x));
    let call: Record<string, unknown> | undefined;
    try {
      call = asRecord(JSON.parse(body.toString("utf8")));
    } catch {
      return void res.writeHead(400).end();
    }
    const method = String(call?.method ?? "");
    if (PRESSES.has(method)) {
      if (up()) l.usedUntil = this.now() + this.waits.useMs;
      else {
        try {
          await this.use(b);
        } catch (e) {
          return answer({ ok: false, error: words(e) });
        }
      }
    }
    if (up()) {
      if (BEARS.has(method)) {
        b.born = true;
        this.save();
        // Read again once it is answered, so the one just made is known here.
        res.on("close", () => void this.listed(serverId));
      }
      return servers.proxy(req, res, serverId, rest, body);
    }
    const had = this.last.of(serverId);
    const id = asRecord(call?.params)?.id;
    if (method === "state.get" && had) return answer({ ok: true, result: had.snapshot });
    if (method === "thread.load" && had && typeof id === "string" && Object.hasOwn(had.chats, id)) return answer({ ok: true, result: had.chats[id] });
    answer({ ok: false, error: b.state === "running" ? `${b.name} doesn't answer yet. Try again in a moment.` : `${b.name} is asleep. It wakes when you write.` });
  }

  /* ---------------------------------------------------------------- making one */

  /** Before anything is asked of Instabox: one this computer can't reach would be made, and billed, for nothing. */
  private mayAdd() {
    const { cant } = this.o.servers();
    if (cant) throw new Error(cant);
  }
  /** instabox.make: a run for it, answered at once. Pressed twice for the same one, it is the one run. */
  async make(p: { name: string; size: InstaboxSize; staysOn: boolean; told?: true }): Promise<InstaboxRun> {
    const name = typeof p?.name === "string" ? p.name.trim().toLowerCase().replace(/\s+/g, "-") : "";
    if (!okName(name)) throw new Error("A name here has small letters, numbers and - only, and starts with a letter or a number.");
    if (!INSTABOX_SIZES.some((s) => s.id === p.size)) throw new Error("Pick a size.");
    if (this.going) {
      if (this.going.run.name === name) return (p.told === true && (this.going.told = true)), structuredClone(this.going.run);
      throw new Error("One is being made already. Wait until it is done, or stop it.");
    }
    if (!this.opens) throw new Error("Connect Instabox first.");
    this.mayAdd();
    const want: Making = { key: newKey(), name, size: p.size, staysOn: p.staysOn === true, at: this.now() };
    return this.begin(name, undefined, async (going) => this.create(want, going), false, p.told === true);
  }
  /** instabox.finish. */
  async finish(p: { id: string; take?: true; told?: true }): Promise<InstaboxRun> {
    const b = this.box(p?.id);
    if (this.held.has(b.id)) throw new Error(`Liner Code is being updated on ${b.name}. Wait until it is done.`);
    if (this.going) {
      if (this.settingUp(b)) return (p.told === true && (this.going.told = true)), structuredClone(this.going.run);
      throw new Error("Another one is being made now. Wait until it is done, or stop it.");
    }
    const work = async () => {
      await this.wakeUp(b, "person");
      return b;
    };
    return this.begin(b.name, b.id, work, p.take === true, p.told === true);
  }
  /**
    instabox.use: one of the account's own that isn't in the list, taken in and set up. It is looked at first, and one that can't be used, now or
    ever, is refused with why, before anything here or there changes. Nothing is made, so nothing is asked of the plan.
  */
  async takeIn(p: { id: string; told?: true }): Promise<InstaboxRun> {
    const id = p?.id;
    const told = p?.told === true ? { told: true as const } : {};
    if (!okId(id)) throw new Error(AWAY_FROM);
    const free = () => {
      if (this.going) throw new Error("Another one is being made now. Wait until it is done, or stop it.");
      if (!this.opens) throw new Error("Connect Instabox first.");
      this.mayAdd();
    };
    // Pressed twice, or in the list by now: it is the one run, or goes on with it.
    const had = () => this.data.boxes.some((b) => b.id === id);
    if (had()) return this.finish({ id, ...told });
    free();
    if (this.o.packs && !(await this.o.packs())) throw new Error("This Liner Code carries no package to put on a computer, so it can't be used from here.");
    let raw: unknown;
    try {
      raw = await this.client.get(`/v1/machines/${id}`);
    } catch (e) {
      if (!(e instanceof BoxError)) throw e;
      // The account isn't let in any more: said as a run that stopped at once, which has the way to connect it again.
      if (e.kind === "account" && e.code !== "account_switched" && !this.going && !had()) {
        this.run = { ...this.fresh(this.data.others.find((o) => o.id === id)?.name ?? id), there: true, problem: { kind: "account", message: e.message } };
        this.run.steps[0].state = "failed";
        this.tell();
        return structuredClone(this.run);
      }
      if (e.status !== 404) throw e;
      this.noteOthers(this.data.others.filter((o) => o.id !== id));
      this.changed();
      throw new Error(AWAY_FROM);
    }
    if (had()) return this.finish({ id, ...told });
    free();
    const m = asRecord(raw) ?? {};
    const one = otherOf(raw);
    const name = one?.name ?? id;
    if (m.state === "deleting" || m.state === "deleted") throw new Error(AWAY_FROM);
    if (this.data.org && okOrg(m.orgId) && m.orgId !== this.data.org) throw new Error(`${name} is in another Instabox workspace. Connect with a key of that one to use it.`);
    if (jobOf(m)) throw new Error("That computer runs a job for GitHub and goes when it is done, so nothing else can use it.");
    if (!linux(m)) throw new Error("That computer doesn't run Linux, so Liner Code can't work on it.");
    if (!one || one.id !== id) throw new Error("Instabox answered in a way Liner Code can't read. Try again in a few minutes.");
    const { why } = this.viewOther(one);
    if (why) {
      this.noteOthers(this.data.others.map((o) => (o.id === id ? one : o)));
      this.changed();
      throw new Error(why);
    }
    const b: Stored = { id, name, ...sized(one.spec), staysOn: false, yours: true, createdAt: timeOf(m.createdAt) ?? this.now(), state: one.state };
    this.take(b, raw);
    this.data.boxes.push(b);
    this.noteOthers(this.data.others);
    this.changed();
    return this.finish({ id, ...told });
  }
  /** Stops the run. What was made stays in the list. */
  stopRun(): null {
    const g = this.going;
    if (!g) return null;
    g.stopped = true;
    g.sub?.();
    this.ends(g, g.asked ? { kind: "other", message: "Stopped. The computer may still be made, and then it shows in your list.", maybe: true } : { kind: "other", message: "Stopped." });
    return null;
  }
  putAway(): null {
    if (!this.going) this.run = undefined;
    for (const b of this.data.boxes) delete b.late;
    this.changed();
    return null;
  }
  seen(p: { id: string }): null {
    delete this.box(p?.id).late;
    this.changed();
    return null;
  }

  private fresh(name: string): InstaboxRun {
    return { id: `ib_${randomBytes(6).toString("hex")}`, name, steps: INSTABOX_STEPS.map((key) => ({ key, state: "waiting" as const })) };
  }
  private begin(name: string, boxId: string | undefined, first: (g: NonNullable<Instabox["going"]>) => Promise<Stored>, take = false, told = false): InstaboxRun {
    const run: InstaboxRun = { ...this.fresh(name), ...(boxId ? { boxId, there: true as const } : {}) };
    const g = { run, stopped: false, take, told } as NonNullable<Instabox["going"]>;
    this.run = run;
    this.going = g;
    if (boxId) delete this.box(boxId).late;
    this.tell();
    void this.goes(g, first);
    return structuredClone(run);
  }
  private ends(g: NonNullable<Instabox["going"]>, problem?: InstaboxProblem) {
    if (this.going !== g) return;
    this.going = undefined;
    const left = problem && g.told ? this.data.boxes.find((b) => b.id === g.run.boxId) : undefined;
    if (left) {
      left.told = true;
      this.save();
    }
    if (problem) {
      for (const s of g.run.steps) if (s.state === "working") s.state = "failed";
      const made = g.run.boxId && this.data.boxes.some((b) => b.id === g.run.boxId) ? g.run.boxId : undefined;
      g.run.problem = { ...problem, ...(made ? { boxId: made } : {}) };
      if (made) this.unline(this.box(made));
      if (!g.stopped) this.log(`${g.run.name}: ${problem.message}`);
    } else g.run.done = true;
    this.tell();
    this.lookSoon(500);
  }
  private async goes(g: NonNullable<Instabox["going"]>, first: (g: NonNullable<Instabox["going"]>) => Promise<Stored>) {
    const step = (key: InstaboxStepKey, state: "working" | "done", fact?: string) => {
      const s = g.run.steps.find((x) => x.key === key)!;
      s.state = state;
      if (fact) s.fact = fact.slice(0, 120);
      else delete s.fact;
      this.tell();
    };
    const go = () => {
      if (g.stopped) throw new BoxError("other", "Stopped.");
    };
    let box: Stored | undefined;
    let leased = false;
    try {
      step("make", "working");
      box = await first(g);
      const b = box;
      go();
      step("make", "done", `${b.spec.vcpus} ${b.spec.vcpus === 1 ? "core" : "cores"} · ${Math.round(b.spec.memMiB / 102.4) / 10} GB`);
      // A long install passes little over its line: it isn't idle.
      if (!b.staysOn) {
        leased = true;
        await this.lease(b, 1800).catch(() => {});
      }
      step("install", "working");
      const servers = this.o.servers();
      const environments = this.o.environments();
      const target = `${TARGET}${b.id}`;
      // The way in, asked for first: a key that may only read is told of here as what it is, not as a computer that can't be reached.
      await this.args(target);
      go();
      // Whose sessions it runs, before anything is put on it: another computer's end there as it is linked to this one, and only the person's own press says that they may.
      const was = this.computer(b);
      const whose = g.run.there ? this.whose(b, await environments.pairing(target)) : was ? "mine" : "nobody";
      go();
      if (whose === "other" && !g.take) {
        if (was) b.apart = "taken";
        throw new BoxError("taken", "Another computer uses it for sessions.");
      }
      if (!this.server(b)) {
        const { runId } = servers.add({ target, fetchNode: true });
        g.sub = () => void servers.cancel({ runId });
        for (;;) {
          go();
          const r = servers.run({ runId });
          if (r.problem) throw new BoxError(r.problem.kind === "package" ? "package" : "other", r.problem.message, { command: r.problem.command });
          if (r.serverId) {
            b.serverId = r.serverId;
            this.changed();
            break;
          }
          await wait(200);
        }
      }
      if (!was || whose !== "mine") {
        const { runId } = environments.add(target, true, was);
        g.sub = () => void environments.cancel(runId);
        for (;;) {
          go();
          const r = environments.run(runId);
          if (r.problem) throw new BoxError(r.problem.kind === "package" ? "package" : "other", r.problem.message, { command: r.problem.command });
          if (r.steps.some((s) => s.key === "start" && s.state !== "waiting") && g.run.steps[2].state === "waiting") {
            step("install", "done");
            step("link", "working");
          }
          if (r.computerId) {
            b.computerId = r.computerId;
            break;
          }
          await wait(200);
        }
      }
      // What it had of an earlier time here went as it was linked anew.
      this.data.left = this.data.left.filter((l) => l.id !== b.id);
      delete b.apart;
      this.changed();
      g.sub = undefined;
      step("install", "done");
      step("link", "working");
      this.live(b.id).usedUntil = this.now() + this.waits.useMs;
      const server = this.server(b)!;
      servers.link(server);
      if (!(await servers.untilUp(server, 30_000, () => !g.stopped))) go();
      if (!servers.connected(server)) throw new BoxError("other", `Liner Code on ${b.name} doesn't answer yet. Go on with it in a moment.`);
      step("link", "done");
      step("tools", "working");
      const facts = await servers.ask(server);
      go();
      const there = (facts?.tools ?? []).filter((t) => t.installed).map((t) => t.label);
      step("tools", "done", there.join(", ") || "None there yet");
      if (leased) await this.release(b).catch(() => {});
      leased = false;
      // Only now that it is up: a run that stopped halfway leaves it to the one that goes on with it.
      if (g.told || b.told) {
        delete b.told;
        this.save();
        servers.tell(server);
      }
      // Renamed there while it was set up, it was called by its old name here.
      this.follow(b, g.run.name);
      g.run.name = b.name;
      this.ends(g);
      await this.remember(server);
    } catch (e) {
      this.ends(g, { ...(await this.whyOf(g, e)), ...(g.asked ? { maybe: true as const } : {}) });
    } finally {
      // Whether it is still in the list or not: forgotten meanwhile, it would be kept awake for half an hour by nobody.
      if (box && leased) await this.release(box).catch(() => {});
    }
  }
  /**
    Why a run stopped. A line that broke says little of it: the account may be another one by now, or none, and the computer deleted. So it is looked at
    once, and that word comes before the one the run ended with.
  */
  private async whyOf(g: NonNullable<Instabox["going"]>, e: unknown): Promise<InstaboxProblem> {
    const b = this.data.boxes.find((x) => x.id === g.run.boxId);
    if (b && this.opens && this.going === g) await this.look(b).catch(() => {});
    if (!this.opens) return { kind: "account", message: "Connect Instabox again to use it." };
    if (b?.state === "elsewhere") return { kind: "account", message: this.foreign(b).message };
    if (b?.state === "deleted" || b?.state === "deleting") return { kind: "gone", message: `${b.name} isn't in your Instabox account any more.` };
    // Another key of the same account: it is connected, and the set-up only has to go on.
    if (e instanceof BoxError && e.code === "account_switched") return { kind: "busy", message: e.message };
    return e instanceof BoxError ? { kind: e.kind, message: e.message, ...(e.command ? { command: e.command } : {}) } : { kind: "other", message: words(e) };
  }

  /** One made at Instabox, once: its key is on the disk before the first try, and every try, also a later press for the same one, carries it. */
  private async create(want: Making, g: NonNullable<Instabox["going"]>): Promise<Stored> {
    if (this.o.packs && !(await this.o.packs())) throw new BoxError("package", "This Liner Code carries no package to put on a computer, so none was made.");
    // Ones from before whose answer never came are looked for first. The same one is what this press is for; of another the person hears before
    // anything else is paid for.
    const had = this.data.making.find((m) => this.mine(m) && m.name === want.name && m.size === want.size && m.staysOn === want.staysOn);
    const before = await this.found(true);
    if (before) {
      g.run.boxId = before.box.id;
      if (before.key !== had?.key) throw new BoxError("other", `${before.box.name}, the computer from before, was made after all. Go on with it, or delete it first.`);
      delete before.box.late;
      await this.wakeUp(before.box, "person");
      return before.box;
    }
    const again = had && this.data.making.includes(had);
    if (again) want = had;
    else {
      await this.refreshAccount();
      const a = this.data.account;
      if (a?.error) throw new BoxError("account", a.error);
      if (a?.needsCard) throw new BoxError("card", "Instabox wants a card on your account first. Add one on its page, then try again.");
      if (a?.max !== undefined && (a.have ?? 0) >= a.max) throw new BoxError("limit", "Your Instabox plan has no room for another computer. Delete one there, or change the plan.");
      if (a && (!a.sizes.includes(want.size) || (want.staysOn && !a.staysOn))) throw new BoxError("limit", "Your Instabox plan doesn't have that size, or doesn't let a computer stay on.");
      if (await this.client.get(`/v1/machines/${want.name}`).then(() => true, (e: unknown) => (e instanceof BoxError && e.status === 404 ? false : Promise.reject(e)))) throw this.taken(want.name);
      if (this.data.org) want.org = this.data.org;
    }
    if (g.stopped) throw new BoxError("other", "Stopped.");
    if (!again) this.data.making.push(want);
    this.save();
    const size = INSTABOX_SIZES.find((s) => s.id === want.size)!;
    const body = { name: want.name, templateId: TEMPLATE, vcpus: size.vcpus, memMiB: size.memMiB, autoSuspendAfterSeconds: want.staysOn ? 0 : INSTABOX_IDLE_SEC, metadata: { app: "liner-code", "liner-run": want.key }, ...(want.org ? { orgId: want.org } : {}) };
    let op: Record<string, unknown> | undefined;
    const who = this.who();
    g.asked = true;
    for (let i = 0; ; i++) {
      try {
        // Asked of this account alone: another one is never sent it, and this one is looked at for it once it is connected again (found).
        if (this.who() !== who) throw new BoxError("account", SWITCHED, { code: "account_switched", unclear: true });
        op = asRecord(await this.client.ask("POST", "/v1/machines", { body, key: want.key, ms: 60_000 }));
        break;
      } catch (e) {
        if (e instanceof BoxError && e.code === "account_switched") throw e;
        if (!(e instanceof BoxError) || !e.unclear) {
          // A no to a second try says nothing of the first, which may have been done (its name is taken now): only a look tells.
          if (i > 0 || again) {
            const b = await this.found(true).catch(() => null);
            if (b === null) throw new BoxError("busy", "Instabox didn't answer, so it isn't known whether the computer was made. Press again: it is never made twice.", { unclear: true });
            if (b?.key === want.key) {
              g.asked = false;
              g.run.boxId = b.box.id;
              if (!g.stopped) delete b.box.late;
              await this.wakeUp(b.box, "person");
              return b.box;
            }
          }
          g.asked = false;
          this.data.making = this.data.making.filter((m) => m.key !== want.key);
          this.save();
          if (e instanceof BoxError && e.code === "operation_conflict") throw this.taken(want.name);
          throw e;
        }
        if (i >= 2 || g.stopped) throw new BoxError("busy", "Instabox didn't answer, so it isn't known whether the computer was made. Press again: it is never made twice.", { unclear: true });
        await wait(this.waits.againMs * (i + 1));
      }
    }
    if (!okId(op?.machineId)) throw new BoxError("busy", "Instabox didn't say which computer it made. Press again: it is never made twice.", { unclear: true });
    g.asked = false;
    const b = this.adopt(op.machineId, want);
    if (g.stopped) b.late = true;
    g.run.boxId = b.id;
    this.changed();
    try {
      await this.settle(op, 15 * 60_000, () => g.stopped);
      await this.wakeUp(b, "person");
    } catch (e) {
      // Not made after all: nothing of it is left to list. One that is there stays in the list, whatever is wrong with it.
      await this.look(b).catch(() => {});
      if (b.state === "deleted") {
        this.data.boxes = this.data.boxes.filter((x) => x !== b);
        delete g.run.boxId;
        this.changed();
      }
      throw e;
    }
    return b;
  }
  private adopt(id: string, m: Making): Stored {
    const had = this.data.boxes.find((b) => b.id === id);
    const b: Stored = had ?? { id, name: m.name, ...sized(specOf(INSTABOX_SIZES.find((s) => s.id === m.size))!), staysOn: m.staysOn, createdAt: this.now(), state: "creating", ...(m.org ? { org: m.org } : {}) };
    if (!had) this.data.boxes.push(b);
    this.data.making = this.data.making.filter((x) => x.key !== m.key);
    this.noteOthers(this.data.others);
    return b;
  }
  /** Asked for in the workspace that is connected now: another's isn't seen from here, so nothing is said of it. */
  private mine(m: Making) {
    return !m.org || m.org === this.data.org;
  }
  private taken(name: string) {
    return new BoxError("other", `You have a computer called ${name} at Instabox already. Pick another name.`);
  }
  /**
    Those asked for whose answer never came, looked for by the mark each was made with, and put in the list if they were made: the first of
    them is answered. `must`: not being able to ask is an error. One that isn't there after an hour never arrived.
  */
  private async found(must = false): Promise<{ box: Stored; key: string } | undefined> {
    let first: { box: Stored; key: string } | undefined;
    for (const m of this.data.making.filter((x) => this.mine(x))) {
      let hit: { id: string } | undefined;
      try {
        const r = asRecord(await this.client.get(`/v1/machines?metadata=${encodeURIComponent(`liner-run:${m.key}`)}`));
        hit = (Array.isArray(r?.machines) ? r.machines : []).map(asRecord).flatMap((x) => (x && okId(x.id) && asRecord(x.metadata)?.["liner-run"] === m.key ? [{ id: x.id }] : []))[0];
      } catch (e) {
        if (must) throw e;
        return first;
      }
      // Its answer may have come while this was asked.
      if (!this.data.making.includes(m)) continue;
      if (!hit) {
        if (this.now() - m.at > MAKING_MS) this.data.making = this.data.making.filter((x) => x !== m);
        continue;
      }
      const box = this.adopt(hit.id, m);
      box.late = true;
      this.changed();
      await this.look(box).catch(() => {});
      first ??= { box, key: m.key };
    }
    return first;
  }

  /* ---------------------------------------------------------------- the person's presses on one */

  /** A change of theirs on one, its state said meanwhile, one at a time. */
  private async press<T>(id: unknown, doing: InstaboxStands | undefined, work: (b: Stored, l: Live) => Promise<T>): Promise<T> {
    const b = this.box(id);
    const l = this.live(b.id);
    if (this.settingUp(b)) throw new Error(`${b.name} is being set up. Wait until it is done, or stop it.`);
    if (l.doing || l.waking) throw new Error(`${b.name} is busy with something else. Try again in a moment.`);
    delete b.late;
    l.doing = doing;
    this.tell();
    try {
      return await work(b, l);
    } finally {
      l.doing = undefined;
      if (this.data.boxes.includes(b)) this.changed();
      this.lookSoon(500);
    }
  }

  async wake(p: { id: string }): Promise<InstaboxBox> {
    const b = this.box(p?.id);
    if (this.settingUp(b)) return this.view(b);
    const l = this.live(b.id);
    l.usedUntil = this.now() + this.waits.useMs;
    delete b.why;
    delete b.late;
    await this.wakeUp(b, "person");
    void this.lift(b).catch((e) => this.log(`${b.name}: ${words(e)}`));
    return this.view(b);
  }

  sleep(p: { id: string }): Promise<InstaboxBox> {
    return this.press(p?.id, "sleeping", async (b, l) => {
      await this.look(b);
      if (b.state === "elsewhere") throw this.foreign(b);
      if (b.state === "running") {
        const s = this.server(b);
        if (s && this.o.servers().connected(s)) {
          await this.o.servers().ask(s);
          await this.remember(s);
        }
        l.usedUntil = 0;
        this.downed(b);
        await this.settle(await this.client.ask("POST", `/v1/machines/${b.id}/suspend`, { body: {}, key: newKey() }), 5 * 60_000);
        await this.look(b);
      }
      b.byHand = true;
      delete b.why;
      delete b.owed;
      return b;
    }).then((b) => this.view(b));
  }

  size(p: { id: string; size: InstaboxSize }): Promise<InstaboxBox> {
    const size = INSTABOX_SIZES.find((s) => s.id === p?.size);
    if (!size) return Promise.reject(new Error("Pick a size."));
    return this.press(p?.id, "waking", async (b, l) => {
      if (b.size === size.id) return b;
      const a = this.data.account;
      if (b.state === "elsewhere") throw this.foreign(b);
      if (b.spec.gpus) throw new Error("Its size goes with its GPU. Change it on its page at Instabox.");
      if (a && !a.sizes.includes(size.id)) throw new Error("Your Instabox plan doesn't have that size.");
      await this.look(b);
      if ((b.state as MachineState) === "elsewhere") throw this.foreign(b);
      const s = this.server(b);
      if (b.state === "running" && s) {
        // It restarts: what works there would end. Asked of it now, not of what it said a while ago.
        if (!this.o.servers().connected(s)) await this.lift(b);
        const facts = await this.o.servers().ask(s);
        if (!facts) throw new Error(`Liner Code can't tell whether something works on ${b.name} now. Try again in a moment.`);
        if (this.unfinished(b)) throw new Error(`Something works on ${b.name} now, and it would end. Wait until it is done.`);
        await this.remember(s);
      } else if (b.state !== "running" && this.unfinished(b)) throw new Error(`Something on ${b.name} wasn't done when it went to sleep, and it would end. Wake it and let it finish first.`);
      l.usedUntil = 0;
      const spec = { vcpus: size.vcpus, memMiB: size.memMiB };
      const slept = b.state !== "running";
      this.downed(b);
      try {
        const r = asRecord(await this.client.ask("PATCH", `/v1/machines/${b.id}`, { body: b.state === "stopped" ? spec : { ...spec, apply: "restart" }, key: newKey(), ms: 60_000 }));
        // One that is stopped is changed at once and answers as itself; any other is a change that is waited for.
        if (r && r.id !== b.id) await this.settle(r, 10 * 60_000);
      } catch (e) {
        // The plan has the size (asked above): Instabox changes it for the account's own page alone, and not for a key.
        if (e instanceof BoxError && e.code === "spec_not_allowed") throw new Error("Instabox didn't let this key change the size. Change it on its page.");
        if (!(e instanceof BoxError) || e.code !== "resize_restart_off") throw e;
        await this.settle(await this.client.ask("POST", `/v1/machines/${b.id}/stop`, { body: slept ? { discardMemory: true } : {}, key: newKey() }), 5 * 60_000);
        await this.client.ask("PATCH", `/v1/machines/${b.id}`, { body: spec, key: newKey() });
        await this.settle(await this.client.ask("POST", `/v1/machines/${b.id}/start`, { body: {}, key: newKey() }), 5 * 60_000);
      }
      await this.look(b);
      // Started afresh with nothing of ours running: it is started again now, while the person is here, so the next one to use it finds it.
      if (b.state === "running") l.usedUntil = this.now() + this.waits.useMs;
      return b;
    }).then((b) => this.view(b));
  }

  staysOn(p: { id: string; on: boolean }): Promise<InstaboxBox> {
    return this.press(p?.id, undefined, async (b) => {
      if (b.state === "elsewhere") throw this.foreign(b);
      if (p.on === true && this.data.account && !this.data.account.staysOn) throw new Error("Your Instabox plan doesn't let a computer stay on.");
      this.take(b, await this.client.ask("PATCH", `/v1/machines/${b.id}`, { body: { autoSuspendAfterSeconds: p.on === true ? 0 : (b.idle ?? INSTABOX_IDLE_SEC) }, key: newKey() }));
      return b;
    }).then((b) => this.view(b));
  }

  /** instabox.screen: the viewer's own address, or the computer's page where Instabox gives this key none. */
  async screen(p: { id: string }): Promise<{ url: string }> {
    const b = this.box(p?.id);
    await this.wakeUp(b, "person");
    const page = `${INSTABOX_HOME}/desktop/${b.id}`;
    try {
      await this.client.ask("POST", `/v1/machines/${b.id}/desktop`, { body: { action: "start" }, ms: 60_000 });
      const r = asRecord(await this.client.ask("POST", `/v1/machines/${b.id}/desktop/stream`, { body: { ttlSeconds: 3600, viewOnly: false } }));
      const u = typeof r?.url === "string" && r.url.length < 4000 ? URL.parse(r.url) : null;
      // Opened in the person's browser: only a page of Instabox's own.
      if (u && u.protocol === "https:" && !u.username && !u.password && !u.port && (u.hostname === "instabox.sh" || u.hostname.endsWith(".instabox.sh"))) return { url: u.href };
    } catch (e) {
      if (!(e instanceof BoxError) || e.unclear || e.kind === "busy") throw e;
    }
    return { url: page };
  }

  /** instabox.terminal: the person's own way in, for a sign-in there. The line stays up meanwhile, so the app sees the tool signed in. */
  async terminal(p: { id: string }): Promise<{ ssh: string }> {
    const b = this.box(p?.id);
    await this.wakeUp(b, "person");
    this.live(b.id).usedUntil = this.now() + this.waits.useMs * 2;
    void this.lift(b).catch(() => {});
    return { ssh: Ssh.line((await this.certificate(b, 900, "-terminal")).args) };
  }

  /**
    Refuses while a bot lives there, by what this Mac holds and by what the computer says: they would be out of reach. One that runs is
    asked now, as a bot made there a moment ago is on no list here yet; one that sleeps said it as it was let go.
  */
  private async empty(b: Stored) {
    const s = this.server(b);
    if (!s) return;
    if (await this.runs(b).catch(() => false)) {
      this.live(b.id).usedUntil = this.now() + this.waits.lingerMs;
      await this.lift(b).catch(() => {});
      await this.listed(s);
    }
    const n = Math.max(this.o.livesOn(s), this.o.servers().list().servers.find((x) => x.id === s)?.bots?.length ?? 0);
    // Its bots can neither be moved off it nor be settled here while nobody can say whether they run there.
    if (n > 0 && b.state === "elsewhere") throw this.foreign(b);
    if (n > 0) throw new Error(n === 1 ? `A bot lives on ${b.name}. Move it to this Mac first.` : `${n} bots live on ${b.name}. Move them to this Mac first.`);
    if (b.born) throw new Error(`A bot may have been made on ${b.name} since Liner Code last saw its list. Wake it, then try again.`);
  }
  /** Its entries here, once nothing there would be left without a way to it. */
  private leave(b: Stored) {
    const c = this.computer(b);
    if (b.serverId) this.last.drop(b.serverId);
    if (c) {
      this.o.environments().unlink(c);
      this.o.computers().forget(c);
    }
    this.wakePages(this.live(b.id));
    this.lives.delete(b.id);
    this.ssh.drop(b.id);
    this.data.boxes = this.data.boxes.filter((x) => x !== b);
    if (this.run?.boxId === b.id && !this.going) this.run = undefined;
    this.changed();
  }
  async forget(p: { id: string; bots?: Record<string, "here" | "delete">; wake?: true }): Promise<null> {
    await this.press(p?.id, undefined, async (b) => {
      const s = this.server(b);
      const c = this.computer(b);
      // Read as deleted a while ago, with another account since: only that one's word now settles its bots here.
      if (b.state === "deleted") await this.look(b);
      // To take off it what it was given: only this press wakes it, and one that doesn't wake is still in the list.
      if (p.wake === true && b.state !== "deleted") await this.wakeUp(b, "person");
      if (b.state !== "deleted") await this.empty(b);
      // servers.ts says why not, where bots or a session of theirs are there.
      // One that has none any more (empty) may still have been where a bot was made that this Mac has a backup of: said for that one then, too.
      // Gone there, nothing can be moved off it any more: the person says what becomes of each bot that went, and servers.ts settles it here.
      if (s) await this.o.servers().forget({ id: s, ...(b.state === "deleted" || p.bots ? { anyway: true, bots: p.bots } : {}) });
      if (c && b.apart !== "taken" && b.state !== "deleted") {
        // What Liner Code runs there for sessions, and the keys it was given, while there is a way to it: they would stay on a computer nobody here looks after.
        const keys = this.o.given?.(c) ?? [];
        const off = (await this.runs(b).catch(() => false)) && (await this.o.environments().letGo(c, `${TARGET}${b.id}`).catch(() => false));
        if (!off) this.data.left = [...this.data.left.filter((l) => l.id !== b.id), { id: b.id, computerId: c, keys }].slice(-50);
      }
      if (b.leased) await this.release(b).catch(() => {});
      // It goes on in the account, so it is one that can be added, at once: but for one on its way out, or one of another account's.
      if (this.opens && (!this.data.org || b.org === this.data.org) && !["deleted", "deleting", "elsewhere"].includes(b.state)) this.data.others.unshift({ id: b.id, name: b.name, spec: b.spec, staysOn: b.staysOn, state: b.state, ...(b.until === undefined ? {} : { until: b.until }), ...(b.locked ? { locked: true as const } : {}), ...(b.held ? { held: true as const } : {}), ...(b.endsAt === undefined ? {} : { endsAt: b.endsAt }) });
      this.leave(b);
    });
    return null;
  }

  async delete(p: { id: string; name: string }): Promise<null> {
    await this.press(p?.id, "sleeping", async (b) => {
      if (p.name !== b.name) throw new Error("That isn't its name, so nothing was deleted.");
      await this.look(b);
      if (b.state === "elsewhere") throw this.foreign(b);
      const s = this.server(b);
      if (s) {
        if (b.state === "deleted" && this.o.livesOn(s) > 0) throw new Error(`${b.name} isn't in your Instabox account any more. Forget it here, and say what becomes of its bots.`);
        await this.empty(b);
        if (this.o.servers().halfMoved(s)) throw new Error(`A move with ${b.name} is under way. Finish it first.`);
        if (this.o.servers().trips?.holds(s)) throw new Error(`A session of yours is on ${b.name}. Bring it back first.`);
      }
      const gone = async () => {
        await this.look(b);
        return b.state === "deleted" || b.state === "deleting";
      };
      if (!(await gone())) {
        this.unline(b);
        try {
          await this.settle(await this.client.ask("DELETE", `/v1/machines/${b.id}`, { key: newKey(), headers: { "x-confirm-delete": b.id } }), 5 * 60_000);
        } catch (e) {
          // Whether it was done isn't known: looked at, never asked for a second time by itself.
          if (!(e instanceof BoxError) || (!e.unclear && e.status !== 404)) throw e;
          if (!(await gone().catch(() => false))) throw (b.state as MachineState) === "elsewhere" ? this.foreign(b) : new BoxError("busy", `Instabox didn't say whether ${b.name} was deleted, and it is still there. Look again in a moment.`);
        }
      }
      if (s) this.o.servers().gone(s);
      this.data.left = this.data.left.filter((l) => l.id !== b.id);
      this.leave(b);
      void this.refreshAccount();
    });
    return null;
  }
}
