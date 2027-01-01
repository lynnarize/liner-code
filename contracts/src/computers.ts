/*
  Another computer that runs Liner Code headless, such as a bot's own computer, and reports to this one.

  The other computer starts every call: it pairs once with a code this Mac made, then sends its sessions' events here and
  asks here for what to do next (an answer to an ask, a prompt, a stop). This Mac never connects to it, so the other
  computer needs no open port and no network of yours. Everything goes through the address the Liner MCP listener
  already has (Tailscale Funnel, Cloudflare or your own), under COMPUTERS_PATH.
*/
import type { Access, EffortInfo, Endpoint, EngineEvent, GrantKind, Thread } from "./index.ts";

/** Where the door sits on the Liner MCP listener. */
export const COMPUTERS_PATH = "/computers/v1";
/**
  Where this Mac (or PC) hands out the headless package it carries, so a bot installs the very version its Liner Code runs
  with no publishing anywhere: `${COMPUTERS_PATH}${PACKAGE_PATH}/<code>/liner-code-headless.tgz` with a live pairing code (it
  doesn't use the code up), or `${COMPUTERS_PATH}${PACKAGE_PATH}/liner-code-headless.tgz` with a paired computer's key, for
  `liner update`. The answer carries the file's SHA-256 in `x-liner-sha256`.
*/
export const PACKAGE_PATH = "/package";
export const PACKAGE_FILE = "liner-code-headless.tgz";
/** How long a pairing code works, and how many letters it has (grouped as XXXX-XXXX). */
export const PAIR_CODE_MS = 10 * 60_000;
/** The most a long-poll for the inbox waits before it answers with nothing, under the Funnel's own timeouts. */
export const INBOX_WAIT_MS = 50_000;
/** The most events one push may carry, and its size: a computer that fell far behind sends several. */
export const PUSH_MAX_EVENTS = 500;
export const PUSH_MAX_BYTES = 4 * 1024 * 1024;
/** Where the computer answers one question of this Mac's (InboxCommand "ask"): POST `${COMPUTERS_PATH}${ANSWER_PATH}/<the ask's id>`. */
export const ANSWER_PATH = "/answer";
/** The most one answer may weigh: a 10 MB picture of the session's folder, as base64 in JSON, and some. */
export const ANSWER_MAX_BYTES = 15 * 1024 * 1024;
/** Where the computer fetches a file the person attached to a message for it: GET `${COMPUTERS_PATH}${FILE_PATH}/<SentFile.id>`. */
export const FILE_PATH = "/file";
/** The most files one message takes to a computer, and what one may weigh. */
export const SENT_FILES_MAX = 20;
export const SENT_FILE_BYTES = 25 * 1024 * 1024;

/**
  What this Mac may ask a computer about a session there, by the engine's own names for it: the same call the app makes for a session of this
  Mac's, answered by that computer's engine. A list of what goes, kept by both sides: a call added later goes nowhere until it is put here.
  Nothing in it runs a command the caller names, or reads outside the session's folder.
*/
export const ASKS = ["git.status", "git.outgoing", "git.commit", "git.push", "git.message", "writer.cancel", "checkpoint.diff", "checkpoint.revert", "pr.status", "pr.picture", "pr.draft", "pr.create", "fs.tree", "fs.files", "fs.read", "files.raw", "agent.commands", "ports.list", "thread.update"] as const;
export type AskMethod = (typeof ASKS)[number];
/** Those that a model writes, or that go over the network there: they are waited for longer. */
export const SLOW_ASKS: readonly AskMethod[] = ["git.push", "git.commit", "git.message", "pr.status", "pr.picture", "pr.draft", "pr.create"];

/**
  An ask's words as both sides take them: only the fields that call has, each checked. The Mac makes them so before they go, and the computer
  again as they come, so neither hands the other's engine something it never looked at. The session is said beside them (InboxCommand "ask").
*/
export function askParams(method: AskMethod, p: Record<string, unknown>): Record<string, unknown> {
  const text = (k: string, max: number) => {
    const v = p[k];
    if (v === undefined || v === null) return {};
    if (typeof v !== "string" || v.length > max || v.includes("\u0000")) throw new Error("That can't be sent to another computer.");
    return { [k]: v };
  };
  const words = (k: string, n: number, max: number) => {
    const v = p[k];
    if (v === undefined || v === null) return {};
    if (!Array.isArray(v) || v.length > n || v.some((x) => typeof x !== "string" || x.length > max || x.includes("\u0000"))) throw new Error("That can't be sent to another computer.");
    return { [k]: v };
  };
  const flag = (k: string) => (p[k] === true ? { [k]: true } : {});
  switch (method) {
    case "git.commit":
      return { ...text("message", 20_000), ...words("paths", 5000, 4096) };
    case "writer.cancel":
      if (p.kind !== "message" && p.kind !== "draft") throw new Error("Say what to stop writing.");
      return { kind: p.kind };
    case "checkpoint.diff":
      return text("itemId", 200);
    case "checkpoint.revert":
      return { ...text("itemId", 200), ...flag("force") };
    case "pr.create":
      return { title: "", body: "", ...text("title", 500), ...text("body", 100_000), draft: p.draft === true, ...text("base", 300), ...words("reviewers", 50, 100), ...words("labels", 50, 100) };
    case "fs.files":
      return { ...text("query", 500), ...(typeof p.limit === "number" && p.limit > 0 ? { limit: Math.min(200, Math.floor(p.limit)) } : {}), ...flag("folders") };
    case "fs.read":
    case "files.raw":
      return text("path", 4096);
    case "thread.update": {
      const access = p.access === undefined ? {} : (["read", "ask", "edits", "auto", "review", "full"] as unknown[]).includes(p.access) ? { access: p.access } : undefined;
      if (!access) throw new Error("There's no access level by that name.");
      return { ...text("title", 200), ...access };
    }
    default:
      return {};
  }
}

/** A file that goes with a message to a computer: its bytes are fetched from FILE_PATH, and are the ones the person attached only with this SHA-256. */
export type SentFile = { id: string; name: string; size: number; sha256: string };

/** What a computer says about itself when it pairs and with each push, for the Computers page and its checks. */
export type ComputerFacts = {
  platform: string;
  arch: string;
  /** "Debian GNU/Linux 13 (trixie)", from /etc/os-release where there is one. */
  os?: string;
  cores: number;
  memoryTotal: number;
  memoryFree: number;
  node: string;
  git?: string;
  /** Liner Code's version on that computer. */
  version: string;
  /** The runners it has fetched so far: "opencode", "claude". */
  runners: string[];
  /** How many agents it lets work at once, worked out from its free memory. */
  maxAgents: number;
  /** What it can run a session with, and why it can't with the rest. One on an older Liner Code doesn't say it. */
  tools?: ComputerTool[];
  /** It answers what this Mac asks about a session there (ASKS) and takes files with a message (SentFile). One on an older Liner Code does neither. */
  asks?: true;
};

/**
  A model a computer can run. `efforts` are the levels it takes there, lowest first, and `defaultEffort` the one it runs at with none picked,
  both as that computer's own tool lists them (ModelInfo). Unset where it takes none, or on an older Liner Code, which also can't be told one.
*/
export type ToolModel = { ref: string; label: string; efforts?: EffortInfo[]; defaultEffort?: string };
/**
  What a computer can run a session with, as it says itself: OpenCode Go, each API endpoint it may use, and Claude Code and Codex where they
  are installed there. Those two run on the person's own sign-in on that computer, never on one of this Mac's.
*/
export type ComputerTool = {
  /** GO_KEY, an endpoint's id, LINER_CLI_PROVIDER, "claude" or "codex". */
  id: string;
  /** "cli": Liner Code Cli, which runs the models of the endpoints that computer may use. */
  kind: "go" | "endpoint" | "cli" | "signin";
  label: string;
  /** Its models, each by the name a session's agent has without the "@": "opencode:opencode-go/glm-5.4", "opencode.api-fireworks:accounts/fireworks/models/glm-5p4", "claude:claude-opus-5-6", "acp.liner-cli:fireworks/accounts/fireworks/models/glm-5p4". */
  models: ToolModel[];
  /** Why it runs nothing now, absent when it can. "refused": its service turned the key away, and nothing it took since says otherwise. */
  why?: "fetching" | "failed" | "no-key" | "refused" | "signed-out";
  /** The reason as that computer has it, one sentence ("OpenCode couldn't be fetched: …"). */
  detail?: string;
  /**
    It can be picked, but nothing says that it works: its key was turned away a day ago or more and hasn't been taken since, or its address is
    the Mac's own ("localhost"), which there means that computer. With nothing picked it comes after what works, and the second not at all.
  */
  doubt?: true;
};

/** A computer as this Mac keeps it. The key is kept only as a hash. */
export type Computer = {
  id: string;
  /** What you call it ("Bot's computer"); the computer suggests one when it pairs. */
  name: string;
  pairedAt: number;
  /** When it last pushed or asked for its inbox. */
  seenAt?: number;
  facts?: ComputerFacts;
  /** Which of your endpoints (Endpoint.id) it may use. Their keys go to it with its config, and only theirs. */
  endpoints: string[];
  /** Whether the bot on that computer may answer its agents' asks itself. Off: every ask waits for you here. */
  botAnswers: boolean;
  /** Whether that computer keeps the keys on its disk (0600, not encrypted) so it works while this Mac is away. On by default: the computer sleeps and wakes on its own, and keys held only in memory would be gone until this Mac is back. */
  keepKeys: boolean;
  /** The access its sessions start at. "ask" (the default) stops at each ask until you or, with botAnswers, the bot answers; a higher level lets it work on while this Mac is off. */
  access: Access;
  /** Whether it may use your OpenCode Go plan. Its key goes with the config, and that computer's OpenCode signs in with it. Off by default. */
  opencodeGo: boolean;
  /** Whether Liner Code Cli is installed there, by that computer's own Liner Code, for sessions on the endpoints it may use. Unset: no. */
  linerCli?: boolean;
  /**
    When this Mac last saw its key used from two places at once (a second inbox poll, or pushes from another epoch, while the
    first is still live): a copy of the key may be somewhere else. Shown with Forget and a word to revoke its keys at the providers.
  */
  twoCopiesAt?: number;
  /**
    Set on an environment added over SSH (SshVia): this Mac set it up and reaches it through an SSH tunnel it keeps open
    itself, so it needs no public address here and no open port there. One paired with a code has none.
  */
  ssh?: SshVia;
  /** This Mac can open a Terminal there and reach a site it runs: it is reached with the person's own `ssh` (one with a code, or at Instabox, isn't). */
  shell?: true;
};

/**
  How this Mac reaches an environment it added over SSH. `target` is what `ssh` is given (an alias from the person's SSH
  config, or user@host); `socket` is the absolute path, on that computer, of the Unix socket the tunnel carries back to this
  Mac's door: inside its own 0700 Liner folder (~/.liner-headless/mac.sock), so no other account there can take its place,
  as one could a TCP port. Never a password or a key: SSH signs in with what the person's own SSH already uses.
*/
export type SshVia = { target: string; socket: string };
/** A host the person's SSH config names (`Host` lines that are plain names, Includes followed), for the Add environment list. */
export type SshHost = { alias: string; user?: string; hostname?: string; port?: number };
/** How the tunnel to an SSH environment stands right now. `error` is one plain sentence while it isn't connected. */
export type SshLink = {
  state: "connected" | "connecting" | "offline";
  error?: string;
  /** Down on purpose: an Instabox computer (instabox.ts) that is asleep, or that nothing uses now. It comes up as it is used. */
  resting?: true;
};

/**
  What a session on an environment can run on, for the model picker: what the computer said itself (ComputerFacts.tools), or, for one on an
  older Liner Code, what this Mac can tell from the endpoints it may use and the Go models this Mac knows.
*/
export type EnvTools = {
  tools: ComputerTool[];
  /**
    The model a session started there runs on when none is picked: one that can run now, never one whose key was refused while another works.
    Absent when there is none, and while a tool that runs on a key is still "fetching" and no other does: a session started then waits for it
    there, rather than run on the person's own sign-in with nobody asked.
  */
  first?: string;
  /** Its Liner Code takes another model for a session that is going (InboxCommand "send" with `agent`). */
  switches?: true;
  /** Its Liner Code is older than this Mac's, or packed before it, and this Mac can put its own there (environments.update). */
  behind?: true;
};

/** The steps of adding an environment over SSH, in the order the dialog lists them. */
export const SSH_STEPS = ["reach", "node", "copy", "start", "pair", "keys"] as const;
export type SshStepKey = (typeof SSH_STEPS)[number];
/** One step as the dialog draws it: `fact` is the short grey note at its end once it is done ("Debian 13 · 4 cores · 6.1 GB free"). */
export type SshStep = { key: SshStepKey; state: "waiting" | "working" | "done" | "failed"; fact?: string };
/**
  Why adding stopped, for the words and the one fix the dialog offers:
  - "host-key": this Mac has never connected to it, so its fingerprint is unchecked; `command` is the ssh line to run once in a terminal.
  - "key": it refused the person's SSH keys; `command` is the ssh-copy-id line.
  - "unreachable": no answer (down, wrong name, a firewall).
  - "node": no Node new enough there; the dialog offers to fetch one into Liner Code's own folder there (environments.add with fetchNode).
  - "platform": not a system Liner Code headless runs on.
  - "package": this Liner Code carries no headless package to copy (a build without it).
  - "other": anything else, said in `message`.
*/
export type SshProblemKind = "host-key" | "key" | "unreachable" | "node" | "platform" | "package" | "other";
export type SshProblem = { kind: SshProblemKind; message: string; command?: string };
/**
  One run of adding an environment over SSH (environments.add starts it, environments.run reads it). It ends with `computerId`
  (paired: it is in computers.list from then on) or `problem`. A run is kept a few minutes after it ends, then forgotten.
*/
export type SshRun = { id: string; target: string; steps: SshStep[]; computerId?: string; problem?: SshProblem };

/** What computers.pair returns: the code and the message you send the bot. */
export type ComputerPairing = { code: string; expiresAt: number; to: string; message: string };

/** POST {COMPUTERS_PATH}/pair, with no key. */
export type PairRequest = { code: string; name: string; facts: ComputerFacts };
export type PairResponse = { computerId: string; key: string };

/** GET {COMPUTERS_PATH}/config: what the computer may use. Keys are named as runtime.keys names them ("endpoint.<id>"). */
/** GET {COMPUTERS_PATH}/config. With `opencodeGo` on, `keys` also holds the Go key as GO_KEY names it. */
export type ComputerConfig = { name: string; endpoints: Endpoint[]; keys: Record<string, string>; botAnswers: boolean; keepKeys: boolean; access: Access; opencodeGo: boolean; /** Liner Code Cli is to be there (Computer.linerCli); a computer on an older Liner Code passes it over. */ linerCli?: boolean; /** Liner Code's version here, and the SHA-256 of the package it hands out, so the computer can tell it is behind. */ version: string; packageSha256?: string };

/** Where Liner keeps your OpenCode Go key (runtime.keys and the app's keychain): one you pasted into Liner Code. */
export const GO_KEY = "opencode-go";
/**
  Where the Go key a computer would get comes from: one you pasted into Liner Code, or, with Settings.readGoKey (your OK
  to read OpenCode's own sign-in on this Mac), the one OpenCode signed in with; none, until you give one of them.
*/
export type GoKeySource = { source: "liner" | "opencode" | "none"; /** opencode.ai turned that key away: it expired or was taken back, so a computer given it runs nothing with it. */ refused?: true };

/** One event from the computer's engine, as its own store emitted it, with its own sequence number. */
export type PushedEvent = { seq: number; event: EngineEvent };
/** POST {COMPUTERS_PATH}/events. `threads` carries each thread an event names, as it stands, so this Mac can show it without asking. */
/**
  `epoch` is a random id the computer makes whenever it starts its numbering afresh (a first start, or after losing its
  record of what it sent). A new one tells this Mac to take seq from there instead of reading the lower numbers as repeats.
*/
export type PushRequest = { epoch: string; facts?: ComputerFacts; threads?: Thread[]; events: PushedEvent[] };
/** The last seq this Mac has kept; the computer drops what it holds up to there. */
export type PushResponse = { ack: number };

/** What this Mac asks the computer to do. Each carries an id the computer acks once done. */
export type InboxCommand =
  /** `agent`: the model it goes on with from this message ("claude:claude-opus-5-6"), when the person picked another. `effort`: the level it thinks at from this message, one of that model's (ToolModel), "" for its own default. */
  | { id: string; kind: "send"; threadId: string; text: string; agent?: string; effort?: string; files?: SentFile[] }
  | { id: string; kind: "stop"; threadId: string }
  | { id: string; kind: "approval"; threadId: string; itemId: string; allow: boolean; always?: boolean; reason?: string; grant?: GrantKind | "turn"; scope?: "all" | "project" }
  | { id: string; kind: "proposal"; threadId: string; itemId: string; approve: boolean; note?: string }
  | { id: string; kind: "question"; threadId: string; itemId: string; answers?: Record<string, string> }
  | { id: string; kind: "start"; threadId: string; text: string; title?: string; repo?: string; branch?: string; folder?: string; agent?: string; /** The level it thinks at, as "send" has it. */ effort?: string; /** The access it starts at, never above what that computer may. Unset: that. */ access?: Access; files?: SentFile[]; /** Started from Home with a repository: it works in a copy and on a branch of its own there, so its work can become a pull request. */ own?: true }
  /** A question about a session there, answered at ANSWER_PATH and never acked: it is asked once, waited for a moment, and never kept. */
  | { id: string; kind: "ask"; threadId: string; method: AskMethod; params: Record<string, unknown> }
  | { id: string; kind: "config" }
  | { id: string; kind: "forget" };
/** GET {COMPUTERS_PATH}/inbox?wait=1: answers at once when something waits, else after INBOX_WAIT_MS with none. */
export type InboxResponse = { commands: InboxCommand[] };
/** POST {COMPUTERS_PATH}/inbox/ack. */
export type InboxAck = { ids: string[] };

/** On a Thread that lives on another computer: this Mac only mirrors it, and what you do to it goes to that computer's inbox. */
export type RemoteOf = { computerId: string; threadId: string };
/** Whether a session is another computer's, mirrored here: the one check the engine makes before anything would run for it. */
/** Where a session on another computer works there, as that computer says it: whether its folder is git's, its branch, and the folder itself for a Terminal. */
export type ThereOf = { git?: true; branch?: string; folder?: string };
export const isRemote = (t: { remote?: RemoteOf } | undefined | null): boolean => Boolean(t?.remote);

/**
  Where a session an app starts through Liner MCP (liner_start) runs: "mac" (this Mac, as before), a paired computer's id, or
  "ask": the app asks the person each time (in its own chat) and says where in liner_start's `where`; with no `where`, nothing
  starts and the answer tells the app to ask.
  On a computer, this Mac picks the session's id there itself (`start.threadId`, "th_" + random), shows its mirror at once
  as starting, and queues a `start` command; the computer makes the session under that id, from `repo` (cloned there) or a
  work folder named after `folder`. `agent` is "<provider>:<model>" as that computer names them, or none for its first.
*/
export type AppSessionsOn = "mac" | "ask" | string;
