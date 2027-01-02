/*
  Liner Code · Contracts
  Everything that crosses the wire between the engine and the app. The engine owns the state;
  the app renders it and sends commands. Change a shape here and both sides follow.

  Words, kept the same everywhere:
  - provider: the agent runtime the engine drives (Claude Code, Codex, Hermes, OpenCode, Demo).
  - agent: a named profile you open threads with: a provider and model, an effort, a soul.md.
  - project: a folder on this machine.
  - thread: one conversation with an agent in a project, made of turns.
  - turn: one message from you and everything the agent did until it stopped.
  - item: one thing on a thread's timeline: your message, the agent's text, a tool call, a plan,
    an approval it is waiting on, the checkpoint that closed a turn.
*/
import type { LoginAsk, SecretAsk, VaultAskFirst, VaultView } from "./vault.ts";
import type { CanvasVersion, CodeDesignInfo, FrameOp, FramePlaced, DesignFile, DesignFileInfo, DesignPatch, DesignPresence, DesignSelection, DesignSkill, FrameBuild, Lean, NewFrame, PictureAdd, PictureChange, PictureEndpoint, PictureInfo, PictureLayer, PictureLook, PictureModel, PicturesMade } from "./design.ts";
import type { ClassWays, HandOver, PairTuning, SidekickClass } from "./tuning.ts";
import type { ModelHolds } from "./model-limits.ts";
import type { BringInResult, DismissReason, FindingState, SecurityFinding, ScanChoices, ScanOptions, ScanRecord, SecurityChange, SecurityOverview, SecurityProject, SecuritySide, SecurityTag, SpecialistSource, ThreatModel, SecurityItem } from "./security.ts";
import type { SwarmConfig, SwarmMax, SwarmMode, SwarmPreset, SwarmSnapshot, SwarmWorkspace } from "./swarm.ts";
import type { McpApp, McpAppKind, McpAsk, McpEvent, McpLevel, McpNewKey, McpReach, McpSignIn, McpStatus } from "./mcp.ts";
import type { Restored, RestoredSettings } from "./restore.ts";
import type { ScmSettings, ScmTool, ScmTokenId } from "./sourcecontrol.ts";
import type { AppSessionsOn, Computer, ComputerPairing, EnvTools, GoKeySource, RemoteOf, SshHost, SshLink, SshRun, ThereOf } from "./computers.ts";
import type { LibraryContent, LibraryItem, LibraryPicture } from "./library.ts";
import type { FileHit, MessageHit } from "./search.ts";
import type { BotPlan, BotTalk, Bot, BotAsk, BotAsks, BotDefaults, BotDraft, BotFace, BotFolder, BotGroup, BotLimit, BotMemory, BotMemoryChange, BotPick, BotTask, Sender } from "./bots.ts";
import type { BackupChoice, BotHold, BotSafetyItem, BotsPause, CheckTest, PlanShares } from "./bot-safety.ts";
import type { BotKitFields, BotKitRpc, SkillDraft, ToolDraft } from "./bot-kit.ts";
import type { Reacted, ReplyTo } from "./reactions.ts";
import type { AppItem, AppsEvent, AppsRpc, AppsStatus } from "./apps.ts";
import type { DeskItem, DeskRpc, DesksEvent, DesksStatus } from "./desk.ts";
import type { CustomerItem, TelegramRpc } from "./telegram.ts";
import type { AwayView, BotRoutine, BotWait, RoutineDraft, WakeRun, WakeWhen } from "./wakes.ts";
import type { VpsLook, VpsProblem, VpsRun } from "./vps.ts";
import type { BotBackup, BotCopy, BotCopyMore, BotLives, BotServer, MoveAlong, MoveBundle, MoveCarry, MovePlan, MoveProject, MoveState, MoveTakes, MoveTook, ServerBot, ServerFacts, ServerLink, ServerMayUse, ServerModels, ServerRun, ServerTool } from "./servers.ts";
import type { InstaboxEvent, InstaboxRpc } from "./instabox.ts";
import type { AlwaysOnEvent, AlwaysOnRpc } from "./always-on.ts";
import type { ImportsEvent, ImportSource, ImportsRpc } from "./imports.ts";
import type { VoiceState } from "./voice.ts";
import type { PhoneRpc, PhonesRpc } from "./phone.ts";
import type { Trip, TripAnswer, TripBack, TripCan, TripChat, TripGo, TripGuest, TripHeld, TripNote, TripPack, TripPlan, TripStray, TripRules, TripThread } from "./trips.ts";
import type { IconBrief, IconDrawing, IconLocation, IconSet, IconSource, IconSummary } from "./icon-sets.ts";
export * from "./icon-sets.ts";
export * from "./session-icon.ts";
import type { SessionIconPick } from "./session-icon.ts";
import { plainId } from "./model-names.ts";
import type { IssueItem, MovedChecks, PrCheck, PrDetail, PrItem, ReviewEvent, RunnerPick, RunnerPlan, WorkComments, WorklistQuery, WorklistResult, WorkTarget } from "./worklists.ts";

/** The tools Liner Code knows by name. */
export type BuiltinProvider = "claude" | "codex" | "hermes" | "opencode" | "cursor" | "grok" | "antigravity" | "demo";
/**
  A tool Liner Code drives. Besides the built-in ones: another account of one ("claude.work", its
  own config folder and sign-in) and an ACP agent you added ("acp.gemini"), from the registry or
  as a command of your own.
*/
export type ProviderId = BuiltinProvider | `${BuiltinProvider | "acp"}.${string}`;
/** "claude.work" → "claude": which tool an account is of. Agents you added are "acp". */
export function familyOf(id: ProviderId): BuiltinProvider | "acp" {
  return endpointRef(id).split(".")[0] as BuiltinProvider | "acp";
}
/**
  A provider or a model's ref as it is now. An API endpoint's models once ran through Claude Code or Codex, by its protocol
  ("claude.api-deepseek", "@codex.api-openrouter:gpt-6"); every one has an id of OpenCode's now (and runs on Liner Code Cli where that is installed), so one from then is the same
  endpoint under OpenCode. What is saved is moved once (engine store.ts); this reads what that can't reach, such as a draft the
  page kept or another computer's session. Any other id is left as it is: no account's id begins with "api-" (accountId).
*/
export const endpointRef = <T extends string>(ref: T): T => ref.replace(/^(@?)(?:claude|codex)(?=\.api-)/, "$1opencode") as T;
/** An account's id as it may be: "api-" at its start is what an API endpoint's id is known by, so an account named "API work" is "apiwork". */
export const accountId = (id: string) => id.replace(/^api-/, "api");

/**
  What a session may do without asking, from least to most:
  read (reads and answers), ask (asks before every command and edit), edits (edits files, asks
  before commands), auto (a reviewer approves routine steps and asks you about the rest),
  full (acts, and tells you; destructive commands still ask while the guard is on).
*/
/**
  What an agent may do on its own. `auto` is the tool's own auto mode (Claude Code's classifier,
  Codex judging when to ask); `review` hands each step it would ask about to the Reviewer, another
  model family, which lets routine ones go ahead and passes the rest to you.
*/
export type Access = "read" | "ask" | "edits" | "auto" | "review" | "full";
/**
  Each level by the name the person sees in the composer (ui/src/app/model.ts ACCESS_LEVELS, and the two Liner sets
  itself), for what the engine says about a level: an ask's `why` ("Manual asks before running commands").
*/
export const ACCESS_NAMES: Record<Access, string> = { auto: "Auto", ask: "Manual", review: "Reviewer decides", full: "Full access", read: "Read only", edits: "Edits on its own" };
export const ACCESS: Access[] = ["read", "ask", "edits", "auto", "review", "full"];
/** Effort levels from least to most, as tools name them: how near one is to another. */
const EFFORT_ORDER = ["minimal", "low", "medium", "high", "xhigh", "max"];
/**
  The effort a model runs at when the one asked for isn't one it takes (picked for another model): the nearest it has, by
  that order, the model's default where two are as near, else the lower; its default when the ask isn't one of the order.
*/
export function nearestEffort(asked: string, efforts: { id: string }[], fallback?: string): string {
  if (!efforts.length || efforts.some((e) => e.id === asked)) return asked;
  const at = EFFORT_ORDER.indexOf(asked);
  const ranked = efforts.filter((e) => EFFORT_ORDER.includes(e.id));
  if (at < 0 || !ranked.length) return fallback ?? asked;
  const gap = (id: string) => Math.abs(EFFORT_ORDER.indexOf(id) - at);
  const best = Math.min(...ranked.map((e) => gap(e.id)));
  const near = ranked.filter((e) => gap(e.id) === best).map((e) => e.id);
  return near.includes(fallback ?? "") ? fallback! : near.sort((a, b) => EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b))[0];
}

/** How much a level lets through, for telling a lower one from a higher: Auto and Reviewer decides stand level with each other. */
export const rank = (a: Access) => ({ read: 0, ask: 1, edits: 2, auto: 3, review: 3, full: 4 })[a];
/** How hard it thinks, by the tool's own name for it: low, medium, high, xhigh, max, and Claude Code's ultracode and ultrathink. */
export type Effort = string;
/**
  One effort level. `extra` marks one Liner Code adds on top of the levels the tool reported (Claude Code's Ultracode and
  Ultrathink: a setting and a word in the prompt, not levels of the model), so the picker can show them apart.
*/
export type EffortInfo = { id: string; label: string; description?: string; extra?: boolean };

/**
  A tool's own faster way of running a model, only as the tool itself lists it for that model (Codex's service tiers, Claude Code's
  fast mode), never worked out from the model's name. `id` is what the tool takes for it, `description` its own words of it ("2x
  speed, increased usage"). `cost` is what it does to the bill with the sign-in the tool has now: "plan" uses the plan's allowance
  faster, "extra" is billed beyond the plan or at a dearer price a token, "none" where the tool says it uses no more. A tool whose
  sign-in isn't known counts as "extra", so nobody is billed for what they weren't told of.
*/
export type FastInfo = { id: string; description?: string; cost: "plan" | "extra" | "none" };

/** A model as its tool reports it. `id` is what the tool takes; `group` is where it comes from inside the tool (an ACP agent's provider). */
export type ModelInfo = {
  id: string;
  label: string;
  description: string;
  /** The tool's own settings send this model's requests to this computer (engine/src/tool-address.ts), so it needs no internet. */
  here?: true;
  /**
    The effort levels the tool reported for this model, lowest first, in its own words, never a shared list or another model's
    (models differ: one has no medium), or the levels the tool takes for every model when it showed they don't differ (an ACP
    agent's, models.ts toolLevels). Empty: the tool said it takes none for this model. Unset: the tool hasn't said.
  */
  efforts?: EffortInfo[];
  /** The level the tool says it runs at when none is given. Unset when it doesn't say: the tool's own default then applies. */
  defaultEffort?: string;
  /**
    What the tool says a million tokens in and out cost, with the currency sign ("$4", "$20"), for weighing models in the picker.
    `note` is what it adds about other rates ("$0.50/$2.50 for prompts over 100k"). Absent when the tool doesn't say.
  */
  price?: { input: string; output: string; note?: string };
  /** The tool's faster way of running it (FastInfo). Unset: its tool lists none, so there is no switch for it and nothing is sent. */
  fast?: FastInfo;
  /** Older models, folded away in the picker. */
  legacy?: boolean;
  group?: string;
  /** What the tool picks when you don't. */
  isDefault?: boolean;
  /** How much it holds, where its tool's list says (ModelHolds). */
  holds?: ModelHolds;
  /** On a tool's "default" row, the model it is set to by name ("Kimi K3"), when the tool said; unset when it didn't. */
  now?: string;
  /** A model id you added that the tool doesn't list. */
  custom?: boolean;
};

/** On a Mac without Apple's command line tools, /usr/bin/git and /usr/bin/python3 are stubs that pop an installer. */
/** What agents need on this Mac. `rg`: ripgrep, which agents search code with; `rgInstall` when it's missing and Homebrew can add it. */
export type SystemCheck = { git: boolean; python: boolean; clt: boolean; install?: string; rg: boolean; rgInstall?: string };

export type ProviderInfo = {
  id: ProviderId;
  label: string;
  /** Installed and runnable on this machine. */
  available: boolean;
  /** Liner Code can drive it. Detected tools without an adapter yet show as coming soon. */
  adapter: boolean;
  /** The command that signs it in, shown on the setup screen. */
  login: string;
  /** What the tool's own status command says (`claude auth status`, `codex login status`); unset when it has none. */
  signedIn?: boolean;
  version?: string;
  /** Why it is unavailable, or how it is signed in. */
  detail?: string;
  /** How to install it, when it is missing. */
  install?: string;
  models: ModelInfo[];
  /** "cli" when the tool itself listed them (then `modelsAt` says when), "builtin" when it couldn't. */
  modelsFrom?: "cli" | "builtin";
  modelsAt?: number;
  /** auto: false where the tool's Auto can't run (Claude Code through another maker's API): Auto runs as Edits on its own there, and Liner Code lets routine commands through itself. compact: true when the tool handles /compact natively. bots: false where this copy of a tool bots can run on can't hold a bot's chat to talking (an OpenCode before 2), true where an agent you added can (Liner Code Cli). light: true where it is Liner Code Cli, which takes almost no memory, runs its own agents inside itself and asks about every command (swarm-room.ts, subagent.ts). alone: true where that one needs no helper process for Liner Code's tools (acp.ts, piped). */
  supports: { approvals: boolean; resume: boolean; effort: boolean; plan: boolean; auto?: boolean; compact?: boolean; bots?: boolean; light?: boolean; alone?: boolean };
  /** Another account of a tool: its name ("Work"), beside the tool's own label. */
  account?: string;
  /** An ACP agent you added: from the registry, or a command of your own. */
  added?: "registry" | "local";
  /** An API endpoint you added, run through this tool: its address. */
  endpoint?: string;
  /** What an API endpoint's models run on here, or would once it is installed: Liner Code Cli, or OpenCode. */
  through?: "liner-cli" | "opencode";
};

/**
  Another account of a tool: its own config folder (Claude Code's CLAUDE_CONFIG_DIR, Codex's
  CODEX_HOME, Hermes's HERMES_HOME), so it signs in apart, plus any variables it needs (a router's
  base URL) and, when it runs a different copy of the tool, that copy's path.
*/
export const ACCOUNT_HOME: Partial<Record<BuiltinProvider, string>> = { claude: "CLAUDE_CONFIG_DIR", codex: "CODEX_HOME", hermes: "HERMES_HOME" };
export type ToolAccount = { id: string; provider: BuiltinProvider; label: string; home?: string; env?: Record<string, string>; binary?: string };
/** An ACP agent you added. `command` runs it; it speaks ACP on stdio. */
export type AddedAgent = { id: string; label: string; command: string[]; env?: Record<string, string>; from: "registry" | "local"; registryId?: string; version?: string; description?: string };
/** Liner Code Cli as Liner Code installs and runs it itself, on your API endpoints (engine/src/providers/liner-cli-own.ts). Its models are "<endpoint's id>/<model>". One you added by its command is an AddedAgent like any other, under another id. */
export const LINER_CLI_ID = "liner-cli";
export const LINER_CLI_PROVIDER = `acp.${LINER_CLI_ID}` as const;
/** The systems it has a build for, by Node's names for them: one more is added here, with its archive's SHA-256 in engine/src/headless/runners.ts. */
export const LINER_CLI_SYSTEMS: readonly string[] = ["darwin-arm64", "linux-x64"];
/** Whether a computer's processor and system are ones it has a build for. Which release of that system it takes is only known once it was tried there. */
export const linerCliFits = (platform: string, arch: string) => LINER_CLI_SYSTEMS.includes(`${platform}-${arch}`);
/** A model id a tool takes but doesn't list. */
export type CustomModel = { provider: ProviderId; id: string; label?: string };
/** How an API endpoint is spoken to: Anthropic's Messages, OpenAI's Responses, or OpenAI's Chat Completions. */
export type EndpointProtocol = "anthropic" | "responses" | "chat";
/**
  An API endpoint you added: an Anthropic- or OpenAI-compatible service (DeepSeek, Kimi, GLM,
  OpenRouter, LM Studio, Ollama…) and the models you use from it. Its models run on Liner Code Cli where
  that is installed and through OpenCode otherwise, shown as a tool of its own ("opencode.api-deepseek"), so they get that tool's
  files, commands and approvals and Liner Code's own tools. Its key is kept in the keychain as
  endpointKey(id); a local one needs none.
*/
export type Endpoint = {
  id: string;
  label: string;
  url: string;
  protocol: EndpointProtocol;
  models: string[];
  /** Per model id, whether it takes pictures, as you set it in Settings. Unset: guessed from its name (PICTURE_GUESS). */
  pictures?: Record<string, boolean>;
  /** Per model id, how much it holds and may answer with, in tokens, as its service's own list says (endpoint.models). Unset: read from its name (endpointLimit). */
  limits?: Record<string, ModelLimit>;
  /** Per model id, the effort levels it takes at this service, lowest first, as OpenCode's catalogue says (engine/src/providers/endpoint-levels.ts); [] where it takes none. Unset: the catalogue doesn't have it there, so no level is offered. */
  levels?: Record<string, string[]>;
};
/** A model a service lists, with the effort levels it takes there where they are known ([]: it takes none). */
export type ListedModel = { id: string; efforts?: EffortInfo[] };
/** How much a model holds (its context window), and the most it may answer with in one go, in tokens. */
export type ModelLimit = { context: number; output?: number };
/**
  The tool an endpoint's id is under: OpenCode, whatever the protocol, and also where Liner Code Cli runs its models (ProviderInfo.through). Never Claude Code or Codex, which are signed in to
  your own plan: pointed at another service they shared that sign-in's folder and its words, so a key the service refused read as
  Claude Code being signed out.
*/
export const ENDPOINT_TOOL: Record<EndpointProtocol, BuiltinProvider> = { anthropic: "opencode", responses: "opencode", chat: "opencode" };
/**
  Whether an endpoint's model takes pictures, guessed from its name: the first row that matches
  answers. Each row says where the fact comes from; checked against the models.dev catalogue
  OpenCode 1.19.5 ships (its input modalities). A wrong "no" only leaves a picture out (its words
  still go); a wrong "yes" may fail the request, so models known to read only text say no on every
  protocol. A name no row knows: no through Chat Completions, yes through the other two.
*/
export const PICTURE_GUESS: { re: RegExp; sees: boolean; from: string }[] = [
  { re: /transcribe|tts|embed|search|deep-research/i, sees: false, from: "audio, embedding and search models (gpt-4o-transcribe, o3-deep-research): text in, by the catalogue" },
  { re: /(^|[^a-z0-9])o[13]-mini/i, sees: false, from: "OpenAI o1-mini and o3-mini: text only, by OpenAI's model pages" },
  { re: /qwen[\d.]*-coder/i, sees: false, from: "Qwen coder models: 0 of 39 take images in the catalogue" },
  { re: /gpt-oss/i, sees: false, from: "gpt-oss: 0 of 74 take images in the catalogue" },
  { re: /deepseek-(chat|reasoner|v3|coder)/i, sees: false, from: "DeepSeek V3, chat and reasoner: text only in the catalogue and DeepSeek's docs" },
  { re: /glm-4(\.\d+)?(?![\d.-]*v)(\b|-|$)|glm-5(\.[0-2])?(?![\d.-]*v)(\b|-|$)/i, sees: false, from: "GLM 4.x and 5.0 to 5.2 without a v: text only in the catalogue (the v models see)" },
  { re: /minimax-m[12]/i, sees: false, from: "MiniMax M1 and M2.x: text only in the catalogue" },
  { re: /kimi-k2(?![.-][5-9])/i, sees: false, from: "Kimi K2 before 2.5 (k2, k2-thinking, k2-0905): text only in the catalogue" },
  { re: /claude/i, sees: true, from: "Claude 3 and later: 314 of 318 in the catalogue" },
  { re: /gpt-?(4o|4\.1|4-turbo|5)/i, sees: true, from: "GPT-4o, 4.1 and 5.x: 236 of 255 in the catalogue" },
  { re: /(^|[^a-z0-9])(o3(?!-mini)|o4-mini)/i, sees: true, from: "OpenAI o3 and o4-mini: OpenAI's model pages" },
  { re: /gemini|gemma-?3|llama-?4/i, sees: true, from: "Gemini, Gemma 3 and Llama 4: 159 of 160, most, and 25 of 25 in the catalogue" },
  { re: /vision|(^|[-_.])vl($|[-_.:])|\dv($|[-_.:])|llava|pixtral|moondream|minicpm-?v/i, sees: true, from: "vision, -VL and -v models, LLaVA, Pixtral, Moondream, MiniCPM-V: 119 of 121 in the catalogue" },
  { re: /mistral-(small|medium)-3|grok-?4|omni|kimi-k2[.-][5-9]/i, sees: true, from: "Mistral Small and Medium 3, Grok 4, Omni models, Kimi K2.5 and later: about nine in ten in the catalogue" },
];
/** The guess for a model with nothing set: a row of PICTURE_GUESS, else no through Chat Completions and yes through the others. */
export function picturesGuess(protocol: EndpointProtocol, model: string): boolean {
  // A hosted id writes its version with a p ("glm-5p1"), which no row would know.
  const name = plainId(model);
  return PICTURE_GUESS.find((r) => r.re.test(name))?.sees ?? protocol !== "chat";
}
/** Whether an endpoint's model takes pictures: what you set, else the guess. */
export const takesPictures = (e: Endpoint, model: string) => e.pictures?.[model] ?? picturesGuess(e.protocol, model);
export const endpointKey = (id: string) => `endpoint.${id}`;
/** Whether a tool is an API endpoint of yours (or the promo's), by its id: it runs through an agent tool, but has no plan or sign-in of that tool's maker. */
export const isEndpoint = (provider: string) => /\.api-/.test(provider) || provider === `${ENDPOINT_TOOL[VOUCHER.protocol]}.${VOUCHER.id}`;
/**
  How a model can answer an app (access.ai) as just a model, with no tools of any kind: an API
  endpoint's (the promo's too), called straight over HTTP; or Claude Code's, with its tools, settings
  and servers all off. A model that only runs through Codex, OpenCode, Hermes or another agent can't:
  those bring tools of their own (a shell, your MCP servers) that an app must never reach. Null then.
*/
export function plainWay(provider: ProviderId, s: { endpoints?: Endpoint[]; voucher?: boolean }): { kind: "http"; endpoint: Endpoint } | { kind: "claude" } | null {
  const [tool, rest] = endpointRef(provider).split(".");
  if (rest) {
    const e = (s.endpoints ?? []).find((x) => x.id === rest && ENDPOINT_TOOL[x.protocol] === tool) ?? (s.voucher && rest === VOUCHER.id && tool === ENDPOINT_TOOL[VOUCHER.protocol] ? VOUCHER : undefined);
    if (e) return { kind: "http", endpoint: e };
  }
  return tool === "claude" ? { kind: "claude" } : null;
}
/**
  Whether a session's model takes pictures: an API endpoint's model as takesPictures says ("default"
  is its first); a tool's own model as you set it in Settings (toolPictures), else yes (the tool knows
  its models: OpenCode's catalogue decides there, Hermes turns a picture into a saved file).
*/
/** A tool's own model as Settings.toolPictures keys it: "hermes:default", "acp.goose:default", "claude:claude-opus-5-5". */
export const toolPicturesKey = (provider: ProviderId, model: string | undefined) => `${provider}:${model || "default"}`;
export function picturesOf(provider: ProviderId, model: string | undefined, s: { endpoints?: Endpoint[]; voucher?: boolean; toolPictures?: Record<string, boolean> }): boolean {
  const way = plainWay(provider, s);
  if (way?.kind !== "http") return s.toolPictures?.[toolPicturesKey(provider, model)] ?? true;
  const e = way.endpoint;
  return takesPictures(e, !model || model === "default" ? (e.models[0] ?? "") : model);
}
/**
  The voucher: a code from Liner Code's site (linercode.dev, site/worker/index.ts) that runs one model, DeepSeek V4.1 Flash, on the site's
  plan (its five hours and its week), through OpenCode. An endpoint Settings doesn't list, named
  only "Promo"; the code is its key, kept like an endpoint's, and the site checks it on each call. Its size is
  held to less than the model has, so a long conversation doesn't use up a voucher's week.
*/
export const VOUCHER: Endpoint = { id: "voucher", label: "Promo", url: "https://linercode.dev/api/code/v1", protocol: "chat", models: ["deepseek-v4.1-flash"], limits: { "deepseek-v4.1-flash": { context: 200_000, output: 32_000 } } };
/** What a design's page gets in a frame of Liner Code's (the Design surface, the chat): no scrollbar of its own down its edge; it still scrolls. */
export const DESIGN_FRAME_STYLE = "<style>html{scrollbar-width:none!important}</style>";
/** An agent in the ACP registry, and how Liner Code would run it here. */
export type RegistryAgent = {
  id: string;
  name: string;
  version: string;
  description: string;
  website?: string;
  /** npx and uvx run it from its package; binary is downloaded for this Mac. */
  how: "npx" | "uvx" | "binary";
  /** Runnable here: the package runner is installed, or there's a build for this Mac. */
  runnable: boolean;
  /** Already one of your tools. */
  added?: ProviderId;
};

export type AgentGlyph = "sun" | "leaf" | "moon" | "pen" | "shapes" | "code" | "scope" | "lens" | "spark";
export type Specialty = "designer" | "coder" | "debugger" | "researcher" | "writer" | "custom";

/**
  An agent you made: a model with instructions of its own (its soul, a prompt, skills, context
  files). Optional: sessions run on a bare model ("@claude:claude-opus-5-5") unless you pick one.
  `model` is "<provider>:<model id>", like "claude:claude-opus-5-5".
*/
export type AgentProfile = {
  id: string;
  name: string;
  role: string;
  glyph: AgentGlyph;
  specialty: Specialty;
  model: string;
  effort: Effort;
  /** Appended to the provider's own system prompt. */
  soul: string;
  /** Added to every turn, after the soul. */
  prompt?: string;
  /**
    skill.md files it reads when a task calls for one. An absolute path is one of yours, the same
    in every project; a relative one is looked for in each session's project.
  */
  skills?: string[];
  /** Files read at the start of each session and handed to it: absolute paths, or relative to each project. */
  contextFiles?: string[];
  /** What it may change on its own in a new session; the session can lower it. */
  access?: Access;
  /**
    How it runs (Claude Code only): "helpers" keeps its model and sends reading and tests to
    cheap subagents; "single" is the model alone.
  */
  runMode?: RunMode;
  /** Its subagents' models: the Explorer's and the Test runner's. */
  subagents?: { explorer?: string; tests?: string };
};
/** Older saves may say "escalate", which runs as "helpers" now. */
export type RunMode = "helpers" | "single";

/**
  Your own picks for the pair and the Reviewer, each "<provider>:<model>": `lead` is who new
  sessions are led by, `sidekick` who it hands work to, `checker` who reads each change. Any model
  a tool here runs, Chinese ones through OpenCode, Hermes or an API endpoint too; unset is
  automatic (castOf, reviewerOf in cast.ts).
*/
export type ModelPicks = { lead?: string; sidekick?: string; checker?: string };

/**
  What a turn that carries on yours does (see the turn item's `part`). The engine writes only
  "fix" now; the others are for timelines from before pairs.
*/
export type TurnPart = "build" | "refine" | "repair" | "fix" | "revise" | "takeover";

export type Project = {
  id: string;
  name: string;
  path: string;
  /** Who a new thread in this project starts with. */
  agent?: string;
  /** Runs in each new worktree before its first turn, like "npm install". */
  setup?: string;
  /** Named commands with a run button (a dev server, the tests); some also run in each new worktree. */
  scripts?: ProjectScript[];
  git: boolean;
  /** When the last commit was made, for the project list. */
  lastCommitAt?: number;
  branch?: string;
  /** Its GitHub repository, as "owner/name", when origin points there. */
  remote?: string;
  createdAt: number;
  /**
    "design": a design on its own (design.new with no project), its folder in the designs home
    (~/Liner Designs/<slug>/, see design.ts DESIGNS_HOME). Never Scratch, never one of the Code
    face's projects or its chooser: the app leaves these out of its project lists. Unset: a project.
    "bot": a bot's hidden home (bots.ts), where its chat works and nothing else does: an empty folder in Liner Code's own,
    in no list, picker, search or clean-up of projects, and it goes only with its bot (bots.remove).
  */
  kind?: "design" | "bot";
  /** Where worktrees for this project go: "sibling" (Liner home / worktreeRoot) or "inside" (<repo>/.worktrees/). */
  worktreePlace?: "sibling" | "inside";
  /**
    "security": a folder the Demo made to stand in for a project in Liner Security's sample (engine/src/security-demo.ts).
    Shown only in the Security face, and only while the Demo is: never in Code's or Design's project lists.
  */
  demoFor?: "security";
  /**
    Made for a session opened from Imported (contracts/src/imports.ts), in a folder that wasn't a project: in no list, picker or search
    until a session there is carried on or you open the folder yourself, which takes this away. It goes with the last such session.
  */
  imported?: true;
  /** How Maintenance cleans this project's worktrees: as everywhere (unset or "inherit"), never, or by `cleanupRules` of its own. */
  cleanup?: ProjectCleanup;
  cleanupRules?: CleanupRules;
  /** When it was taken off the folder menu's Recents (project.update `offRecents`): it is back there once a session in it is newer than this. */
  offRecents?: number;
  /** Its folder is gone (moved, renamed or deleted) as the engine last looked: Settings › Projects offers Find it… (project.relocate). */
  missing?: true;
  /** What the person said to its code going to each of their servers, by the server's id (contracts/src/trips.ts). No answer is no. */
  trips?: Record<string, { yes: boolean; at: number; /** That server has still to hear of a no, so it lets go of what was copied there. */ tell?: true }>;
};

/* ---------- Maintenance (Settings › Maintenance) ---------- */

/**
  What Maintenance deletes, every rule off until you turn it on. Worktree rules: `deleted` (its sessions are deleted),
  `merged` (its pull request merged, by merge, squash or rebase), `idleDays` (no session worked in it and no file changed
  for that many days), `settledDays` (that many days after its session settled), `unchanged` (no commits of its own). A
  worktree a session is working in, or with commits not pushed, is never deleted; `keep` says what else keeps one. Liner's
  own files: `snapshots` (undo points of deleted sessions), `picturesDays` (Browser pictures and recordings), `logsDays`
  (engine logs). A day count of null or unset is that rule off.
*/
export type CleanupRules = {
  deleted?: boolean;
  merged?: boolean;
  idleDays?: number | null;
  settledDays?: number | null;
  unchanged?: boolean;
  /** "uncommitted" (the default): uncommitted changes keep it; "any-local": any local file, untracked included; "tracked-edits": edited tracked files only. */
  keep?: "uncommitted" | "any-local" | "tracked-edits";
  snapshots?: boolean;
  picturesDays?: number | null;
  logsDays?: number | null;
};
export type ProjectCleanup = "inherit" | "never" | "own";
/** One thing a clean-up looked at: removed (with what it freed), kept (and why), or failed. */
export type CleanupItem = { kind: "worktree" | "snapshots" | "pictures" | "logs"; name: string; projectId?: string; /** A worktree's folder. */ path?: string; why: string; bytes: number; outcome: "removed" | "kept" | "failed" };
export type CleanupReport = { at: number; trigger: "hourly" | "now" | "session-deleted" | "rules-changed"; bytes: number; items: CleanupItem[] };
/**
  What Liner Code keeps for sessions, in bytes on disk, for Maintenance's bar: the worktrees in its places, the undo points that only its own refs hold, the pictures and
  recordings sent in sessions, and the engine's logs. `free` is what one press takes: `bytes`, how many `worktrees`, and how many `others` (kinds of Liner's own files);
  `loose`, the files in those worktrees that are in no branch and go with them, by name (some of them, and how many more); and `away`, the worktrees of sessions put
  away among them, which the press names back so it takes only what was asked about.
*/
export type StorageRoom = { worktrees: number; snapshots: number; pictures: number; logs: number; free: { bytes: number; worktrees: number; others: number; loose?: { names: string[]; more: number }; away?: string[] } };
/** A process Liner started for an agent tool (or the engine itself), for Maintenance's What's running. */
export type RunningProcess = { pid: number; tool: string; label: string; threadId?: string; cpu: number; memBytes: number; stoppable: boolean };
/** The Mac's load, and the first thing short enough to warn about. `cpuUse`: how much of the processors is in use now, in percent, in machine.load alone (an older engine leaves it out). */
export type MachineLoad = { memFreeBytes: number; memTotalBytes: number; diskFreeBytes: number; diskTotalBytes: number; load1: number; cpus: number; cpuUse?: number; warn?: "memory" | "disk" | "cpu" };
/** Something that went wrong that the person should hear about later: a tool that didn't start, a server that stopped answering. */
export type MaintenanceFailure = { at: number; tool?: string; words: string };
/** When background checks (pull request refreshes, tool checks, Security's watch) run: balanced pauses while the Mac is locked, saver also on battery. */
export type BackgroundPolicy = "balanced" | "always" | "saver";
/** A session snoozed with no end: it stays snoozed until you bring it back. */
export const SNOOZE_FOREVER = Number.MAX_SAFE_INTEGER;

/** limited: the tool's plan ran out mid-turn; Resume carries on once it resets. */
export type ThreadStatus = "idle" | "running" | "waiting" | "done" | "error" | "limited";
/** What kind of failure ended a turn, from the tool's own words (engine/src/problems.ts problemOf). */
export type ProblemKind = "auth" | "rate-limit" | "network" | "timeout" | "model" | "runner" | "unknown";
/** Why a turn failed (Thread.problem): `stderr` is the last lines a tool that exited wrote there, keys taken out. */
export type TurnProblem = {
  kind: ProblemKind;
  message: string;
  exitCode?: number;
  stderr?: string;
  at: number;
  /** The tool whose sign-in was refused, so a session moved to another tool since doesn't say that one is signed out. */
  tool?: ProviderId;
  /** The tool's sign-in was refused: another tool's model that is ready to carry on ("<provider>:<model>"), offered as a press and never taken by itself. */
  fallback?: string;
  /** The computer had no internet as it failed (engine/src/offline.ts): it goes on by itself when the line is back. */
  waits?: true;
};
/**
  What a kind of failure is, as a clause that ends "failed" or says who did it, so it reads after "Stopped:" on a session's row,
  in brackets on the timeline and in Settings › Archive alike: one set of words, so no two places name a failure differently.
  Short, as a row is about 200px at the sidebar's usual width (12px text). `unknown` has none: each place says its own plain
  fallback.
*/
export const PROBLEM_WORDS: Partial<Record<ProblemKind, string>> = {
  auth: "the sign-in was refused",
  "rate-limit": "the provider throttled it",
  network: "the network failed",
  timeout: "it took too long",
  model: "the model failed",
  runner: "the agent tool failed",
};
/** A problem's kind in those words. An API endpoint has a key and no sign-in, so a refusal there is its key's. */
export const problemWords = (p: Pick<TurnProblem, "kind" | "tool">): string | undefined => (p.kind === "auth" && isEndpoint(p.tool ?? "") ? "its key was refused" : PROBLEM_WORDS[p.kind]);

export type Usage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  costUsd: number;
  /** Tokens in the context at the end of the last turn, and the window, when the provider says. */
  contextTokens?: number;
  /** When its tool last said that: what came into the conversation since isn't in it yet (engine/src/context-parts.ts). */
  contextAt?: number;
  /** In a tool's own report only, and never kept: of `contextTokens`, what the model was sent, without the answer it wrote to that. */
  contextSent?: number;
  /** What the model wrote since its conversation began or was last summed up, its thinking too where the tool shows none of it: by what each report says it wrote. */
  contextWrote?: number;
  /**
    Its tool summed up older turns without a word of it, seen by its size falling by half: when it last had the old size, and what it kept, where
    that can be told (engine/src/context-parts.ts). `cleared`: it let go of the whole conversation then, and kept nothing.
  */
  contextCut?: { at: number; kept?: number; cleared?: true };
  contextWindow?: number;
  /** When its last answer began (`at`), and how long its provider keeps what that sent, in ms, as the answers themselves say (Claude): it differs by how it is signed in. `ms` is left out until one said it. */
  cache?: { at: number; ms?: number };
  /** Where its tool compacts by itself, and all its model holds where the window it works to is smaller. Said with `contextWindow`, or not at all. */
  compactAt?: number;
  modelWindow?: number;
  /** While a place to compact is picked for its model: the size its tool kept to by itself before, for when Auto is back (Claude Code, whose lists don't say it). */
  autoWindow?: number;
};

/** A last-match-wins glob permission rule for commands or file paths, read for the steps an agent asks Liner Code to approve (`deny` overrides Auto there; at Full access, or where a tool's own Auto lets a step through, nothing asks). */
export type PermissionRule = { kind: "command" | "path"; pattern: string; action: "allow" | "ask" | "deny" };

export type Thread = {
  id: string;
  projectId: string;
  title: string;
  /** Who gave it its name, once anyone did: you, by typing one (kept for good, so Regenerate titles leaves it be), or a model, from what was said in it. Unset, its first message did. */
  named?: "you" | "model";
  /** The icon and colour you gave it, for its row and its title (contracts/src/session-icon.ts). A fork starts without one. */
  icon?: SessionIconPick;
  /** The person sends here with no internet too (thread.sendAnyway): nothing of it waits, until the line is back or a turn fails for it. */
  anyway?: true;
  /** Tool/MCP surface preset: "standard" includes project MCP add-ons; "lean" omits heavy third-party MCP bundles. */
  toolPreset?: "standard" | "lean";
  /** Sidekick context strategy: "isolated" (fresh context) or "fork" (inherits parent transcript summary). */
  sidekickContext?: "isolated" | "fork";
  /** The lead, who you talk to and who owns each turn: a bare model ("@claude:claude-opus-5-5") or one of your agents. */
  agent: string;
  /**
    A pair: the model ("<provider>:<model>") the lead hands bounded work to through Liner Code's
    `sidekick` tool. Unset, one model works the session alone.
  */
  sidekick?: string;
  /** Liner-native Swarm / Teamwork configuration for this session (board, hibernating worker pool, isolated worktrees). */
  swarm?: SwarmConfig;
  /** This session's own changes to how its pair works, over its sidekick's class and Settings (tuning.ts, waysOf). Unset keys are automatic. */
  tuning?: PairTuning;
  /** The level picked for the pair's sidekick alone, sent as near as its model has one. Unset: its tool's own default. It is that model's, so it goes with it (throughPair). */
  sidekickEffort?: Effort;
  /** Connections (add-on ids) you switched off for this session alone: its tool isn't handed them. The rest follow Add-ons. */
  connectionsOff?: string[];
  /** This session's own word on the Reviewer: true reads each change, false reads none; unset follows Settings.review. */
  review?: boolean;
  /**
    Where the change the Reviewer hasn't read yet starts (a "before" snapshot), when a check was
    skipped because a message you wrote while the turn ran went first. The next check reads from
    here to its own turn's end, then it's cleared.
  */
  reviewSince?: string;
  /** Who took the last turn: the lead, or who led the session before (a session from before pairs). */
  turnBy?: string;
  /**
    When the tool's prompt cache for this thread runs out, as its last answers say (Usage.cache), else likely does (Claude Code: an
    hour after the last turn on a subscription, five minutes with an API key). Past it, a long thread is read again at full price, so
    the composer offers to compact first.
  */
  cacheUntil?: number;
  /**
    The conversation is being compacted beside the chat since `at` (thread.compact): no turn runs, so everywhere the session is
    looked at it is at rest, and only the message box says it. What is sent meanwhile waits in the queue and goes as it ends.
  */
  compacting?: { at: number };
  status: ThreadStatus;
  access: Access;
  /** Overrides the agent's model for this thread. */
  model?: string;
  /**
    While one message runs on the prompt check's fast model `once` (thread.send `once`): the model the session goes back to
    (`model`, unset for the agent's own). Kept on the thread so an engine that stops mid-turn puts it back when it starts
    again; a model picked meanwhile stays.
  */
  onceFrom?: { model?: string; once: string; /** The effort it goes back to, and the one that message ran at, when that was picked with it (OnceRun). */ effort?: Effort; onceEffort?: Effort };
  /** The last turn was one message on another model and it failed: which turn, and what it ran on, so Try again gives it to that model again. */
  onceTried?: { turn: number; run: OnceRun };
  effort?: Effort;
  /** The thinking level the tool really runs the model at, when it isn't `effort` (a tool with no such level). */
  effortNow?: string;
  /** The level the lead worked at by itself before Fusion went on ("" is its tool's own), Ultracode among them: what it has again however the pair ends (throughPair). Set only while a sidekick is. */
  effortAlone?: Effort;
  /**
    The tool ("codex") you turned Fast on for in this session; unset is off, as every session starts. It is the tool's id and not a
    yes, so it never carries over to another tool, whose fast way may be billed otherwise (runsFast says whether a turn has it).
  */
  fast?: string;
  /** A message the tool suggests you send next, shown in the empty message box till a turn starts (TurnSink.suggest). */
  suggestion?: string;
  forkOf?: string;
  archived?: boolean;
  /** When it was archived (store.ts patchThread sets it, whatever archives it), so Archive's times don't move as it's read; unset once brought back, and in sessions archived before it was kept. */
  archivedAt?: number;
  /** Where you put a session: Pinned on top, Snoozed until a time, or settled (`done`), out of the way until it's busy again. Only you settle a session, unless you turned on a rule that does. */
  pinned?: boolean;
  snoozedUntil?: number;
  done?: boolean;
  /** Changes from finished turns that you haven't committed or undone yet. */
  toReview?: number;
  /** A turn finished while you were looking elsewhere. */
  unread?: boolean;
  /**
    Its last turn was stopped before it finished (Stop, or Liner Code stopping it): the rows say "Stopped", not "Finished".
    A stop you made isn't news, so it leaves `unread` as it was; one you didn't (the spending cap, an app through Liner MCP,
    Liner Security) is. Cleared as the next turn starts.
  */
  stopped?: boolean;
  /** Agents it sent that still work, also in the background after the turn that sent them: the sidebar and quitting read it here, not from the timeline. None once the engine stops. */
  agentsAtWork?: number;
  /** A team of its goes on though nobody counted above may be at work: a worker waits for its turn, its lead is in one, or its work is being brought together. For "is something still going on" (stillGoes), never shown as a number. */
  teamGoes?: true;
  /** What its tool runs in the background besides agents (a server, a watcher, a long build), by name, as the tool last said: with the agents still at work, what a quit or a crash of the engine ends. */
  leftWork?: string[];
  /** What was still at work in the background as the engine went, by name. Its report never comes, so the agent is told with the next message, which clears this. `said`: the person was told. */
  cutWork?: { names: string[]; said?: true };
  /** What its team's work, which isn't in the folder yet, waits on the person for, in words (SwarmGather.asks): the session isn't done while it stands. */
  teamAsks?: string;
  /** What its tool itself blocked in the last turn, in words, when the turn ended on it: the session needs you until you have opened it (blockedOn). Cleared as the next turn starts. */
  blocked?: string;
  /** What it is doing right now, in a few plain words, while a turn runs: the sidebar's second line. Unset when no turn runs. */
  doing?: { text: string };
  /**
    While a turn runs: its tool takes a message mid-turn (a steer, read at its next step), so the message box offers Steer.
    Set once the turn's tool has opened; unset when it can't, when no turn runs, and when the engine starts.
  */
  steers?: boolean;
  /**
    What it waits on you for, in a few plain words, while it does: a question's own words, or what an approval would let it do
    ("Run npm test?", "Edit tides.js?"), from the newest ask still open (doing.ts, askingOf). The rows' second line, in amber.
    The engine sets it as the session waits and clears it as it stops waiting; unset in sessions saved before it.
  */
  asking?: { text: string };
  /** How many times you were told again of an ask of a bot's that nobody answered (engine/src/bot-remind.ts), and of which: a new one starts afresh. */
  reminded?: { item: string; times: number };
  /**
    How far its plan has got, as the chat's Plan card shows it (plan-steps.ts planStepsOf): steps done, the one running
    (0-based, or null), how many. A working session's card in the sidebar reads it here, never from the timeline. The engine
    counts it as a plan or a turn's mark is put; unset with no plan, and dropped when the engine starts.
  */
  steps?: { done: number; current: number | null; total: number };
  /** Messages you wrote while it worked, sent in order when the turn ends. */
  queue?: QueuedMessage[];
  /** The Reviewer's last word on this session's changes. */
  verdict?: { state: "checking" | "verified" | "blocked"; note?: string; round: number };
  /** Waiting on you because the Reviewer blocked the change, not because the agent asked you something: it's read without the yellow of a question. */
  held?: "review";
  /** Your own sidebar group. */
  group?: string;
  /** Snoozed until something happens rather than a time. */
  wake?: { kind: "checks" | "reply"; pr: number; seen?: number };
  /** One of several models given the same ask, to compare and keep one. */
  compare?: { id: string; base: string };
  /**
    The pull request this session's branch opened. `checks`: how its checks stood when the app last read the pull request (the PR
    card's pr.status, and the minute's watch when it follows the pull request), unset until then or when it has none.
  */
  pr?: { number: number; url: string; state: string; checks?: PrChecks; /** Its title as last read (prTitle), unset until then. */ title?: string };
  /** The agent follows that pull request: news on it starts a turn here (PrFollow). Only the person turns it on; unset is off. */
  follow?: PrFollow;
  /** A routine's run. */
  routine?: { id: string; run: string };
  /**
    Begun from a design: the design file (its slug in .liner/designs/) this session draws. Every
    session of a design project has it (the engine sets it when thread.create leaves it out).
  */
  design?: { file: string };
  /**
    Liner Security: a scan (always Read only, refused any other level: the engine holds it there), a fix of a finding
    (a worktree of its own), or a question about one. `sealed`: a Specialist scan, opened with none of your skills,
    plugins, hooks or add-ons (OpenOptions.sealed). Such sessions show in Security's sidebar, not Code's.
  */
  security?: SecurityTag;
  /**
    A bot's own chat (contracts/src/bots.ts), by the bot's id: it never ends, only talks (held at Read only), and shows in the
    Bots list, never under Sessions or in Archive. It goes only with its bot. Its `pinned` and `unread` are the bot's in that list.
  */
  bot?: string;
  /**
    A group chat (BotGroup), by the group's id: it also has `bot`, its lead, and lives in the lead's hidden home. Like a bot's own
    chat it only talks and shows in the Bots list, never under Sessions or in Archive.
  */
  room?: string;
  /**
    A member's seat in a group (BotGroup), by the group's id: a hidden session that only talks, with `bot` the member, in the
    member's own hidden home. It reads the bot's job and memory and never changes them; its words are copied into the group chat
    (item `groupsay`). It goes with the group's end or the member's leaving, and shows in no list.
  */
  seat?: string;
  /**
    Work a bot started: an ordinary session in a project, whose rows show the bot's face. `reads`: the bot only reads, so the
    session is held at Read only whatever asks for more. `helper`: a group's helper session (BotGroup, `groupId`), a plain session
    with no bot's name, memory or job, whose rows show its tool's logo; `taskId` is the newest work sent to it.
  */
  work?: { botId: string; taskId: string; reads?: true; helper?: true; groupId?: string; /** Work of a plan in a bot's own chat (BotPlan): the bot that leads it. */ planIn?: string };
  /** Which of the bot's `version`s its context was opened with; another one opens a fresh context on the next turn. */
  botVersion?: number;
  /** A print of what its tool was last told, for a tool that keeps a conversation's first instructions (Codex): where it differs, it is told again (OpenOptions.retold). */
  told?: string;
  /** A bot's chat you started fresh: a new context is told nothing said up to this turn. The messages stay to read. */
  freshAfter?: number;
  /**
    Opened from Imported and not carried on yet (contracts/src/imports.ts): which tool's store it was read from, and when. It waits in
    Imported, never in its folder's list, and counts nowhere, until the first message sent in it takes this away for good.
  */
  imported?: { source: ImportSource; at: number; /** The tool's session it was read from, as "<tool>:<id>": what it is told apart by where it resumes none. */ ref?: string };
  /** An app outside Liner Code started it through Liner MCP (contracts/src/mcp.ts): the sidebar shows whose it is. */
  startedBy?: { appId: string; name: string; kind: McpAppKind; /** It waits for your Allow before its first message goes (an app at Asks first). */ asks?: boolean };
  /**
    It works on another computer that reports here (contracts/src/computers.ts): this is only its mirror. What you send, stop or
    answer in it goes to that computer's inbox, and nothing of it runs on this Mac.
  */
  remote?: RemoteOf;
  /** Where such a session works on that computer, as it says it; nothing here opens or runs by it. */
  there?: ThereOf;
  /**
    How the agent works in it, fixed for the session's life:
    unset is Standard; "creator" is Workshop, which adds to Liner Code itself (its connections,
    panels and apps) through conversation; "agent:<id>" is a custom mode, one of your named agents'
    instructions laid over whichever model the session runs.
  */
  mode?: SessionMode;
  /**
    Runs in a worktree of its own, on this branch. `path` is where it works; for a project inside
    a bigger repository that is the project's folder within the worktree, whose top is `root`.
    `made`: Liner Code made it for this session (or the one it was forked from), so it may put it
    back when it's gone and remove it with the session; a worktree you picked stays yours.
  */
  worktree?: { path: string; branch: string; root?: string; made?: boolean; /** Made from another session's work (thread.create `asIs`): the project's setup never runs there by itself, nor when it is put back. */ asIs?: true };
  /** Why it's limited and when the window reopens, while `status` is "limited". `at`: when it was said (limitSaid), not there on one kept by an older Liner Code. */
  limit?: { message: string; until?: number; provider: string; at?: number };
  /**
    Why its last turn failed (TurnProblem), kept until a turn ends that didn't fail and wasn't stopped, so a session in `error`
    always says why: a short kind, the tool's own words, and for a tool that exited its exit code and last lines of stderr.
  */
  problem?: TurnProblem;
  /**
    How many turns in a row came back empty: done with 0 output tokens and nothing said or done (a throttled free model does
    this). Unset once a turn produces something.
  */
  emptyTurns?: number;
  /** What its last turn used, in tokens, for a view that shows the last turn beside the session's totals (`liner status ID`). */
  lastTurn?: { inputTokens: number; outputTokens: number };
  /**
    On a headless computer, a limited session retries by itself (headless/daemon.ts): when (`at`), which try is next (`n` of
    `of`). `gaveUp`: the tries ran out, said once on the timeline, and the session waits for a message.
  */
  retry?: { at: number; n: number; of: number; gaveUp?: true };
  /**
    On a headless computer: how long a turn may run before Liner tells the agent to wrap up (`wrapMs`) and before it stops the
    turn for good (`stopMs`), from `liner run --wrap-after` and `--stop-after`. Unset is off.
  */
  guard?: { wrapMs?: number; stopMs?: number };
  /**
    While a turn runs: how long it's expected to take (`ms`), from this session's last finished turns on the same model,
    else from yours on that tool and model over 30 days, and when its clock started (`from`, moved on by the time it
    waited on you). Unset with no record to go by, and once the turn ends.
  */
  eta?: { from: number; ms: number };
  /**
    How fast the model wrote, in tokens a second (speedOf): while a turn runs, from what its tool streams so far (`live`), and after it the
    last turn's. `whole`: counted over the whole turn, as its tool sends its words only at the end or wrote too little to time.
  */
  speed?: { tps: number; live?: true; whole?: true; /** Its sidekick's own in that turn (a pair), `live` while it writes a brief: then it, not the lead, is the one writing. `tps` above is 0 while only it has written. `ref`: which model it was. */ sidekick?: { tps: number; live?: true; whole?: true; ref?: string }; /** The turn all of it is of: the one that runs, once something of it was timed, or the last with something to time. Unset on one saved before this was kept. */ turn?: number };
  /** A goal it keeps working toward across turns (/goal), until it says the goal is met. */
  goal?: { text: string; status: "active" | "met" | "stopped"; turns: number; max: number };
  /** The provider's own session id, for resume. */
  providerSession?: string;
  /** The provider sessions of others who work here besides `agent` (the sidekick, as "@<ref>"), by who they are. */
  sessions?: Record<string, string>;
  /** Hermes ACP's last cumulative session token counters, kept so a resumed session subtracts what earlier turns already counted. */
  hermesCounted?: { input: number; output: number; reads: number };
  /** "Don't ask again … this session" grants saved with the thread so they survive engine restarts. */
  grants?: PersistedGrant[];
  /** A fork's first turn: the parent's provider session it continues from. */
  forkSession?: string;
  /**
    A side chat beside the session `sideOf`: a fork of it that only reads and answers, so you can
    ask about the session without stopping it or adding to it. It knows the session up to turn
    `sideFrom`; its own turns come after. It never shows in the sidebar.
  */
  sideOf?: string;
  sideFrom?: number;
  /**
    This session is on a server of the person's, or on its way there or back (contracts/src/trips.ts): nothing of it runs here, and what
    you write waits in its queue. `moveId` is the trip's id.
  */
  lives?: BotLives;
  /** Goes up each time it leaves for a server, and never down: of two copies, the higher one is the session. */
  epoch?: number;
  /** On a server's engine: whose session it is and under which trip, how it stands, and the rules it came with. */
  guest?: TripGuest;
  /** The person keeps it on this Mac while it sleeps. */
  staysHere?: true;
  /** It had Full access as it went to a server and works as Auto since it is back, until the person writes to it or picks a level: what goes on by itself goes on from a server's word. */
  fullAgain?: true;
  turns: number;
  usage: Usage;
  /** Where the spending cap stops this session now: the cap, plus another cap's worth each time you go on past it. */
  spendLimit?: number;
  createdAt: number;
  updatedAt: number;
};

/**
  What the person reads of a message Liner wrote for them (Liner Design's "Fix 1 check", "Build 2 frames"): a short line and
  chips for what it is about. Display only: the agent is sent `text` as it is, and this never reaches a provider.
*/
export type ShownChip = { kind: "check" | "frame" | "layer" | "compare" | "build"; label: string };
/**
  What one agent handed to another, when Liner wrote the message out of it (a team's posts woken into its coordinator): who
  from, to whom, the post's words (cut to REPORT_SHOWN_MAX) and how many lines it had whole. The rest is what the engine knew as
  it woke the lead, so the chat says what happened without reading anyone's words; none of it is there in what was saved before
  2026-12-26.
  `how`: "done" its turn is over, "cut" it couldn't finish or start, "pass" and "fail" a check's verdict, "unrun" a check that
  could not run what it had to, "join" the lead's own hand joined edits that met, "ask" it has a question or is blocked. None:
  it is still at work. `about`: whose work a check that did not pass is about, by roster name. `files`: what a joining changed,
  as paths. `secs`: how long its turn took. `same`: it had reported before and has changed nothing since, so it is no news.
*/
export type ReportHow = "done" | "cut" | "pass" | "fail" | "unrun" | "join" | "ask";
export type TeamReport = { from: string; to: string; text: string; lines: number; how?: ReportHow; about?: string[]; files?: string[]; secs?: number; same?: true };
/** `reports`: the team's posts this message was written out of. The chat says them in one line that opens in place. */
export type UserShown = { text: string; chips?: ShownChip[]; reports?: TeamReport[] };
/** How much of one report a message keeps for the person to read in the chat; the whole post stays on the team's board. */
export const REPORT_SHOWN_MAX = 4000;
/**
  files: what you attached, saved on disk, which go with the message when it's sent. `shown`: what the person reads of it (UserShown).
  `unsteered`: sent to steer the running turn, which its tool couldn't take mid-turn, so it waits here instead and its row says
  so; dropped once that turn has ended, when it only waits like any other. `from`: who sent it, when it isn't the person (Sender).
  `offline`: it was on its way as the computer had no internet, so it goes by itself when the line is back (engine/src/offline.ts),
  also after a restart, where a message that only waited stays for the person.
*/
export type QueuedMessage = { from?: Sender; id: string; text: string; at: number; files?: string[]; anchor?: { file: string; line: number; endLine?: number }; shown?: UserShown; unsteered?: boolean; offline?: true; /** Sent for one message on another model: it goes on its own, on that, and the session goes back after it. */ once?: OnceRun; /** The message it answers, in a bot's own chat (thread.send's `reply`): it goes on its own, or the quote would stand over other words too. */ reply?: ReplyTo };
/** What a session runs by itself: while one message is on its way on another model (Thread.onceFrom), what it goes back to and not that one. A fork or a side chat takes this. */
export const ownRun = (t: Pick<Thread, "model" | "effort" | "onceFrom">): Pick<Thread, "model" | "effort"> => ({
  model: t.onceFrom && t.model === t.onceFrom.once ? t.onceFrom.model : t.model,
  effort: t.onceFrom?.onceEffort !== undefined && (t.effort ?? "") === t.onceFrom.onceEffort ? t.onceFrom.effort : t.effort,
});
/**
  The level a pair's lead works at: never Claude Code's Ultracode, which lets it run workflows of agents of its own beside the sidekick
  it already has. It works at Extra high then, the level Ultracode stands on, however the word came to be on the session.
*/
export const pairLevel = (effort: Effort): Effort => (effort === "ultracode" ? "xhigh" : effort);
/**
  A change to who works, with what it does to the lead's level. The one place that decides it, for every way a pair begins or ends:
  Fusion's switch, a model picked to compare, the Demo run and a model after it, another app (thread.update). As a pair begins, the
  level the lead had alone (`now`), Ultracode too, is kept with the session, once: a new sidekick or another lead leaves it as it is.
  However the pair ends, the lead has that level again, whatever the pair's own was meanwhile and whoever set it, unless the change
  says another. A pair nothing was kept for stays at the level it is on. The level picked for a sidekick was for that model: another
  sidekick, or none, starts without it, unless the change says one for the new sidekick. Going through here twice changes nothing.
*/
export function throughPair<P extends { sidekick?: string | null; effort?: Effort; effortAlone?: Effort | null; sidekickEffort?: Effort | null }>(now: { sidekick?: string; effort?: Effort; effortAlone?: Effort; sidekickEffort?: Effort }, asked: P): P {
  if (!("sidekick" in asked)) return asked;
  const change = (asked.sidekick || undefined) !== now.sidekick && now.sidekickEffort !== undefined && (!asked.sidekick || asked.sidekickEffort === undefined) ? { ...asked, sidekickEffort: undefined } : asked;
  if (Boolean(change.sidekick) === Boolean(now.sidekick)) return change;
  if (change.sidekick) return { ...change, effortAlone: change.effortAlone ?? now.effort ?? "" };
  return { ...change, ...(change.effort === undefined && now.effortAlone !== undefined ? { effort: now.effortAlone } : {}), effortAlone: undefined };
}
/** Sessions Fast is never on in, whatever they hold: a bot's chat and its work, a side chat, and a scan or a question of Liner Security's. */
export const neverFast = (t: Pick<Thread, "bot" | "work" | "sideOf" | "security">) => t.bot !== undefined || t.work !== undefined || t.sideOf !== undefined || t.security?.kind === "scan" || t.security?.kind === "ask";
/**
  The tool's id for its faster way when a session's next turn runs with it, else undefined: turned on for this tool, on a model the
  tool lists it for, and, where it is billed extra, only once you were told so (`told`: Settings.fastTold). The engine sends by it
  and the switch shows by it, so the switch never says one thing while another is sent.
*/
export const runsFast = (o: { fast?: string; provider: string; model?: Pick<ModelInfo, "fast">; told?: string[] }): string | undefined =>
  o.model?.fast && o.fast === o.provider && (o.model.fast.cost !== "extra" || o.told?.includes(o.provider)) ? o.model.fast.id : undefined;
/** What one message runs on, and nothing after it: a model of the session's own tool ("<provider>:<model>") and an effort of it, "" for the tool's own default. */
export type OnceRun = { model: string; effort?: Effort };
/**
  `guess`: why the asker guessed this answer (Liner Security's security_ask: the first option is the scan's own guess, and
  this is its reason, "every alert is saved with its owner"); the card marks it "My guess". Set on one option at most.
*/
export type Question = { question: string; header?: string; options: { label: string; description?: string; suggested?: boolean; guess?: string }[]; multiSelect?: boolean };
/** What a bot is told for a question the person went past while they answered others on the same card: a gap would read as a fault. */
export const SKIPPED = "(Skipped)";
/** The answer kept for one question of a card so far (`partial`), if it is one: a question gone past has none. */
export const keptAnswer = (q: Question, partial: Record<string, string> | undefined): string | undefined => {
  const a = partial?.[q.question]?.trim();
  return a && (a !== SKIPPED || q.options.some((o) => o.label === SKIPPED)) ? a : undefined;
};
/** What is picked on a card so far, as the card itself would send it: every question, one with nothing said as skipped. None with nothing picked at all. */
export const keptAnswers = (questions: readonly Question[], partial: Record<string, string> | undefined): Record<string, string> | undefined =>
  questions.some((q) => keptAnswer(q, partial) !== undefined) ? Object.fromEntries(questions.map((q) => [q.question, keptAnswer(q, partial) ?? SKIPPED])) : undefined;

export type ToolKind = "read" | "edit" | "write" | "exec" | "search" | "fetch" | "think" | "task" | "web" | "other";
/**
  One step of an agent's own: what it did, as its row in the timeline would say it, and when it began (`at`, where the tool
  says). A thought it had between steps is a step of kind "think", its words as the title, never counted as a tool.
*/
export type AgentStep = { title: string; toolKind: ToolKind; status: "running" | "done" | "failed"; path?: string; at?: number };
/**
  An agent a model sent off to do part of the work (Claude Code's Agent tool), on that call's row:
  who it is, what it was asked, what it does now and what it sent back. The model that sent it
  waits for its report, unless it runs in the background.
*/
export type AgentRun = {
  /** What kind of agent: "Explore", "Test runner", "Subagent". */
  name: string;
  /** What it was sent to do, in a few words. */
  task?: string;
  /** The whole brief it was given. */
  brief?: string;
  /** The model it runs on, as a model ref ("claude:claude-haiku-5-5"), once it's known. */
  model?: string;
  /** The tool's id for its run: what stopping it stops. */
  taskId?: string;
  /** The row of the agent that sent this one, when an agent sent it. */
  parent?: string;
  /** What it's doing now, in words: its own one-line summary, or its last step. */
  now?: string;
  /** Its steps so far, the latest last (the last 40). */
  steps?: AgentStep[];
  tools?: number;
  tokens?: number;
  /** The model that sent it didn't wait for it. */
  background?: boolean;
  /** It takes a word from you while it works (Codex's agents do; Claude Code's don't). */
  steerable?: boolean;
  /**
    How the agent stands, when that isn't its call's: one in the background goes on after its call
    returned, and one stopped ended without failing its call. Unset, it's the row's status.
  */
  state?: "running" | "done" | "failed" | "stopped";
  /** A team's worker that waits for its turn: nothing runs for it yet, though its `state` is "running" for whoever only knows that. */
  waits?: true;
  /** What it sent back. */
  report?: string;
  /** The tool that can show its whole conversation (thread.agentChat), by its provider's id: Liner Code Cli, from the version that says so. */
  chat?: string;
  /** What it changed, as Liner Code measured it (a sidekick's brief), not as it said. */
  files?: FileChange[];
  /** The frames of design files it changed on the canvas, measured too (a sidekick's brief): `files` leaves .liner/ out. */
  frames?: { name: string; path: string }[];
  /**
    A sidekick's brief the lead took back: after it ended and before the lead's turn did, the lead
    itself changed a file this brief had changed, as the folder's snapshots measured it. Unset when
    the folder couldn't be snapshotted.
  */
  tookBack?: boolean;
};
/**
  One thing in the whole conversation of an agent a model sent off, as its tool keeps it: what it was asked, what it wrote, a line
  about the conversation itself, a call it made, and what came back from the call `id`. `cut`: the tool sent only part of it.
*/
export type AgentChatPart =
  | { kind: "asked" | "said" | "note"; text: string }
  | { kind: "call"; id: string; title: string; toolKind: ToolKind; path?: string; command?: string; change?: string; cut?: true }
  | { kind: "result"; id: string; text: string; failed?: true; cut?: true };
/** A stretch of it. `next`: where to ask on from, and `more`, that there is more right away. While the agent works, `writing` is its reply so far. */
export type AgentChat = { parts: AgentChatPart[]; next: number; more: boolean; working?: true; writing?: string };
/** Whether a session goes on working outside its own turn: agents at work, or a team with more to come. What settles, quits or ends things asks this, not the count that is shown. */
export const stillGoes = (t: { agentsAtWork?: number; teamGoes?: boolean }) => (t.agentsAtWork ?? 0) > 0 || t.teamGoes === true;
/** Whether its team's work waits on the person, between turns: it asks them as a question does. */
export const teamWaits = (t: { status?: string; teamAsks?: string }) => Boolean(t.teamAsks) && t.status !== "running";
/** Whether its last turn ended on a step its tool blocked, and you haven't seen that yet. There is nothing to answer, so opening the session is enough: its last line says what was blocked. */
export const blockedOn = (t: { status?: string; blocked?: string; unread?: boolean }) => Boolean(t.blocked && t.unread) && t.status === "done";
/** How an agent stands: its own word, else its call's. */
export const agentState = (it: { status: "running" | "done" | "failed" | "stopped"; agent?: AgentRun }) => it.agent?.state ?? it.status;
/** rel: the paths are already the project's own (every change written since they were), so none is stripped of its folder again. */
export type FileChange = { path: string; status: "added" | "modified" | "deleted" | "renamed"; added: number; removed: number; from?: string; rel?: true };
/**
  A file that changed between a session's turns, and what Liner knows of who changed it: outside this session's turns and
  nothing else known (`outside`: a person, a terminal, a background command), an Undo of turn `turn`, the turns taken back
  when you edited an earlier message (their files kept), a Keep from Compare, another session in the same folder (`title`),
  or a pull, merge or branch switch. Paths are the project's own.
*/
export type EditedFile = { path: string; status: FileChange["status"]; added: number; removed: number; from?: string; by: "outside" | "undo" | "rewind" | "keep" | "session" | "branch"; turn?: number; title?: string };
/**
  What the prompt check says of a draft (engine/src/precheck.ts): one suggestion, with its caption and its action's words.
  split: several independent tasks, one session each (`tasks`); unrelated: a new subject in a long session; heavy: the
  tool's top model or highest effort for a small ask, with the tool's fast `model` to use for this message.
*/
export type Precheck = { kind: "split" | "unrelated" | "heavy"; caption: string; action: string; tasks?: string[]; model?: string };
/** `owner`: who took it on, where the tool says (Claude Code's tasks carry an agent's name). */
export type PlanEntry = { title: string; status: "pending" | "in_progress" | "completed"; owner?: string };
export type Risk = "low" | "medium" | "high";
/** What a design is drawn for: the frame the Design surface shows it in, and its picture's size. */
export type DesignSize = "desktop" | "tablet" | "phone";
/** A design of a session, as the Design surface lists it: its latest version, and the version you had built, if you did. */
export type DesignInfo = { design: string; title: string; path: string; size: DesignSize; versions: number; built?: { version: number; at: number } };

/*
  Add-ons: what an agent makes for Liner Code, added only on your OK. Two kinds. A connection is an
  MCP server that every agent tool gets (Claude Code, Codex, OpenCode, Hermes): settings, and each
  tool starts the server itself. A panel is a small page of the agent's own (HTML, scripts,
  styles) that opens in the right dock, as a tab beside Chat, or as a page of its own from the
  left sidebar; it runs in a sealed frame in the window and touches only what its manifest lists.
  An agent writes its manifest in the session's folder (.liner/addons/<id>/addon.json, a panel's
  files beside it) and asks with addon_install; you add it on a card, and each install is kept as
  a version in ~/.liner-code/addons/<id>/v<n>/. Nothing an agent writes runs in the engine.
*/
/** How a connection's server is reached: a command on this Mac (stdio), or an address (streamable HTTP). */
export type AddonServer = { stdio: { command: string; args?: string[]; env?: Record<string, string> } } | { http: { url: string; headers?: Record<string, string> } };
/**
  A key a connection needs, named only: you type it on the install card, and it's sealed in the
  keychain. `optional`: its server works without one, and what names it is left out until you type it.
*/
export type AddonSecret = { name: string; label: string; optional?: boolean };
/** A connection's manifest, version 1. A secret is never written in: `${NAME}` in env or a header stands for it. */
export type ConnectionManifest = { apiVersion: 1; id: string; kind: "connection"; name: string; description?: string; summary?: string; server: AddonServer; secrets?: AddonSecret[]; dsh?: undefined };
/**
  A ported DeepSeek Harness plugin that gives tools to an agent and draws nothing: a connection
  whose server is its own program (engine/src/dsh-hosts.ts), which Liner Code serves to every
  agent tool as an MCP server. Only Liner Code writes one, like any `dsh` block.
*/
export type DshConnectionManifest = { apiVersion: 1; id: string; kind: "connection"; name: string; description?: string; summary?: string; dsh: DshToolsPlugin; secrets?: undefined };
/** A connection of either kind: a server it names, or a ported plugin's own program. */
export type AnyConnectionManifest = ConnectionManifest | DshConnectionManifest;
/**
  What a panel may touch: each is nothing unless its manifest says so, and the install card says
  every one. The panel's bridge (apiVersion 1) refuses whatever isn't here.
*/
export type PanelAccess = {
  /** The files of the session's project folder (its worktree, in one), to read. */
  files?: "project";
  /** Sessions: the one it's open beside ("this": its title, changes and commands), or every session's titles and changes ("all"). */
  sessions?: "this" | "all";
  /** It may put text in the composer, for you to send. */
  composer?: boolean;
  /** Its own storage, up to this many KB (1024 at most). */
  storage?: number;
  /** The one host it may reach, over https ("api.github.com"). No network when unset. */
  network?: string;
  /**
    It may ask a model: text in, text out, with no tools, files or agent. You pick which of your
    models when it first asks (Settings.addonModels), and it's billed to that model's account.
  */
  ai?: boolean;
};
/** Where a panel opens: the right dock beside a session, a tab beside Chat, or a page of its own from the left sidebar. */
export type PanelPlace = "dock" | "tab" | "page";
export const PANEL_ICONS = ["app", "blocks", "list", "notes", "chart", "check", "clock", "globe", "flask", "star", "bolt", "inbox"] as const;
export type PanelIcon = (typeof PANEL_ICONS)[number];
/**
  A DeepSeek Harness plugin, ported (engine/src/dsh.ts): the npm package it came from and its two
  halves. Its browser half is the panel's client.js, run in the sealed frame under a DSH-shaped
  loader (contracts/src/dsh.ts); its Node half, when it has one, runs in a process of its own beside
  the engine, never in it (engine/src/dsh-hosts.ts). Only Liner Code writes this block, from a
  package you chose: an agent's draft or an addon.json that has one is refused.
*/
export type DshPlugin = {
  package: string;
  version: string;
  /** The tarball's sha512, as npm gave it; a folder you chose has none. */
  integrity?: string;
  /** Its Node half: the file in the package that exports its plugin, run with `config`. */
  host?: string;
  config?: Record<string, unknown>;
  /**
    The tools its Node half gives DeepSeek Harness's agent (ctx.tools.register), as read from its
    code before it's added: what the card says it gives your agents, and all its program may give them.
  */
  tools?: DshTool[];
  /**
    What its program tells DSH's agent (ctx.systemPrompt.section), as read from its code before it's
    added: told to every agent with its tools as their MCP server's instructions, and only these
    words. `live`: some of it is worked out as it runs, which the card can't show, and that is told
    too. Only a plugin that gives tools has this.
  */
  instructions?: DshInstructions;
  /** The DSH slot its browser half draws in, which made `place`. */
  slot: DshSlot;
};
/**
  A tool a ported plugin gives your agents: its name, and what it says it does when that's plain text
  in its code. The text read here is what agents are told; a tool without one is described by its
  program as it runs.
*/
export type DshTool = { name: string; description?: string };
/** A ported plugin's words for every agent: each section's text as written in its code, and whether more is worked out as it runs. */
export type DshInstructions = { texts: string[]; live?: boolean };
/** The `dsh` block of a plugin that only gives tools: no slot, a program, and the tools it gives. */
export type DshToolsPlugin = Omit<DshPlugin, "slot" | "host" | "tools"> & { host: string; tools: DshTool[] };
/** The DeepSeek Harness slots a ported plugin can draw in: a sidebar page, a right-pane tab, a conversation view. */
export type DshSlot = "sidebar.panellist" | "sidebar.right.pane.tab" | "conversation.view";
/**
  What a ported plugin's frame needs beside its files: which package and slot to start, its config,
  and `base`, the engine's path for this run that reaches its Node half and its package's pictures
  (/dsh/<token>/), or `error`, why its Node half didn't start. `notice`, why it can't save where it
  would (the folder Liner Code would make for it in your Documents is one of yours already, or holds
  a project): its page says so, since what it then says itself is only "operation not permitted".
*/
export type DshFrame = { package: string; slot: DshSlot; config?: Record<string, unknown>; base?: string; error?: string; notice?: string };
/** A panel's manifest, version 1. `entry` is its HTML file, beside the manifest. */
export type PanelManifest = { apiVersion: 1; id: string; kind: "panel"; name: string; description?: string; summary?: string; place: PanelPlace; entry: string; icon?: PanelIcon; access: PanelAccess; dsh?: DshPlugin };
export type AddonManifest = ConnectionManifest | DshConnectionManifest | PanelManifest;
/** A session's mode: Standard ("standard", or unset), Workshop ("creator", once called Creator mode), or a custom one (`agent:<id>`, one of your named agents' instructions). */
export type SessionMode = "standard" | "creator" | `agent:${string}`;
/**
  The modes Liner Code comes with, as Settings › Modes and the new-session picker show them, with
  their guide: an intro, Mode details, and How to use with example tasks.
*/
export type ModeGuide = { id: "standard" | "creator"; name: string; blurb: string; intro: string; details: { h: string; p: string }[]; examples: { h: string; ask: string; expect: string }[] };
/** What Create your add-on writes in a new Workshop task's box, not sent. */
export const CREATE_ADDON_ASK = "Create a Liner Code add-on with a left sidebar entry.";
export const BUILTIN_MODES: ModeGuide[] = [
  {
    id: "standard",
    name: "Standard",
    blurb: "Work with code, files and information. Right for most tasks, with search, editing, terminal commands and Liner Code's own tools as needed.",
    intro: "Choose Standard mode for a new task. Describe what you want done, point to the files that matter, and say how to check the result.",
    details: [
      { h: "How it works", p: "The agent calls its tools directly to read and edit files, search, and run terminal commands, with Liner Code's own beside them: the Browser, the Design surface, pages in the chat, memory and earlier sessions. Which model works on it, alone or with a sidekick, is still your pick in the composer." },
      { h: "When to choose it", p: "Start here for everyday coding, file work and research. It can still offer to make an app at the end of a turn, on a card you answer." },
    ],
    examples: [
      { h: "Fix a bug", ask: "Find out why submitting the search form twice makes the results disappear. Fix it and run the relevant tests. Explain the cause and what changed.", expect: "A change, the tests it ran, and the cause in a few lines." },
      { h: "Sort out project notes", ask: "Read the Markdown notes in this project. Sum up the decisions we agreed and the open questions, with links to the files they're in.", expect: "A summary you can check against the notes it links to." },
    ],
  },
  {
    id: "creator",
    name: "Workshop",
    blurb: "Customize Liner Code through conversation. Let the agent make connections, panels and apps that add features or UI, or combine tools and prompts to make your own mode.",
    intro: "Choose Workshop for a new task. Describe what you want, where it should appear, and how you'll check it.",
    details: [
      { h: "What you can create", p: "Workshop has everything in Standard, plus a guide to Liner Code's add-ons that the agent reads a part at a time: what it can make, the panel bridge, the places an app can open, the manifest, the theme's tokens, a starter for each kind, how to check its work, and what's installed now." },
      { h: "Add-ons and modes", p: "An add-on adds to Liner Code: a connection every agent tool gets, a panel in the right dock, an app as a tab beside Chat or a page of its own from the left sidebar. A mode is a set of instructions for whichever model a session runs, which you pick when you start one." },
      { h: "How the result takes effect", p: "Ask it to add and check what it makes, not only to write the files. Nothing goes in without your yes on its card, and it gets only the access it lists. A panel or an app opens at once; a connection reaches agent tools now or from their next turn. A new mode is picked when you start a session. Its folder is the project you picked, or No project." },
    ],
    examples: [
      { h: "Add a page", ask: "Make a notes app with a left sidebar entry that opens a full-page editor. Keep my notes between sessions. Add it, and check that the page opens.", expect: "An app under Add-ons in the left sidebar, its page working, and what it checked." },
      { h: "Add a panel", ask: "Make a panel beside my sessions that lists the TODOs in this project, so I can send one to you. Check it, then ask me to add it.", expect: "A panel in the right dock, tried live as a preview before you add it." },
      { h: "Make my own mode", ask: "Make a “Code review” mode: prioritise likely bugs and missing tests, cite files and lines, and ask before changing anything. Save it as a mode I can pick.", expect: "A mode you pick when you start a session. Its instructions guide the model; Permissions still decide what it may do." },
    ],
  },
];
export const modeName = (mode: SessionMode | undefined, agents: { id: string; name: string }[]) => (!mode || mode === "standard" ? "Standard" : mode === "creator" ? "Workshop" : (agents.find((a) => `agent:${a.id}` === mode)?.name ?? "A custom mode"));

/** Where an offer to make an app stands: offered, being made and added, settled, or replaced by a newer offer. */
export type OfferState = "proposed" | "creating" | "installing" | "installed" | "kept" | "removed" | "dismissed" | "cancelled" | "failed" | "replaced";
/** A panel as Settings and the dock know it. */
export type PanelInfo = { place: PanelPlace; access: PanelAccess; icon?: PanelIcon; entry: string; dsh?: DshInfo };
/** A ported DeepSeek Harness plugin as the window knows it: its package, whether it runs a program of its own, and the tools it gives your agents. */
export type DshInfo = { package: string; version: string; host: boolean; tools?: string[] };
/** An add-on you have, as Settings lists it. */
export type AddonInfo = {
  id: string;
  kind: "connection" | "panel";
  name: string;
  description?: string;
  /** One plain sentence of what it does for you, for the Add-ons page (summaryOf has the fallback). */
  summary?: string;
  /** The version in use, and every one kept. */
  version: number;
  versions: number[];
  enabled: boolean;
  /** When you removed it: it stays on disk, off, until you restore it. */
  removed?: number;
  /** The one project it's for; every project when unset. */
  project?: string;
  /** The bots whose work alone gets it, by id: a connection that came with them. Everyone's when unset. */
  bots?: string[];
  /** Who added it, from which session, and when; `from`, the GitHub address or folder you added it from yourself. */
  by: { agent: string; threadId?: string; title?: string; from?: string; at: number };
  /** A connection's way in: a command (stdio) or an address (http). */
  transport?: "stdio" | "http";
  /** What it reaches: its address, or the command it runs; a panel's access, in words. */
  reaches: string;
  secrets: AddonSecret[];
  /** A panel's place, access, icon and entry file. */
  panel?: PanelInfo;
  /** A connection that's a ported DeepSeek Harness plugin's own program: its package and tools. */
  dsh?: DshInfo;
  /** Each kept version's date, by version. */
  dates?: Record<number, number>;
};
/** In AddonInfo.bots: every bot of yours, the ones made later too, and still no session you started yourself. */
export const ALL_BOTS = "*";
/** Whether a session gets this add-on by whose work it is: one that came with a bot is for that bot's work alone. */
export const addonFor = (a: Pick<AddonInfo, "bots">, botId?: string) => !a.bots || (botId !== undefined && (a.bots.includes(botId) || a.bots.includes(ALL_BOTS)));
/** Where a connection's key is kept: the keychain account (`key:` before it) and the engine's name for it. */
export const addonKey = (id: string, secret: string) => `addon.${id}.${secret}`;
/**
  What an add-on does for you, in one plain sentence, as the Add-ons page lists it: its own summary,
  else one from its kind and place. Never a server, a manifest or an access level.
*/
export function summaryOf(a: Pick<AddonInfo, "kind" | "name" | "summary" | "panel">) {
  if (a.summary?.trim()) return a.summary.trim();
  if (a.kind === "connection") return `Lets your agents work with ${a.name}.`;
  if (a.panel?.place === "page") return "A page of its own, opened from the sidebar.";
  if (a.panel?.place === "tab") return "A tab beside Chat in your sessions.";
  return "A panel beside your sessions, in the right dock.";
}
/** An agent asking to add an add-on: what the install card shows, and once added, as which version and where. */
export type AddonAsk = ConnectionAsk | PanelAsk;
type AskBase = {
  id: string;
  name: string;
  description?: string;
  /** The draft it was read from, in the session's folder. */
  path: string;
  /** The session's project, which the card offers beside every project. */
  project: { id: string; name: string };
  /** The manifest as checked, for Details. */
  manifest: string;
  /** The version you have now, when this one would replace it. */
  replaces?: number;
  scope?: "all" | "project";
  version?: number;
};
/**
  A panel's card: what it may touch, its files, what addon_check saw of it, and against the version
  in use, what it asks for that that one didn't (`wider`). One that asks for nothing more is put in
  without a card (`same`), and its line says so.
*/
export type PanelAsk = AskBase & { kind: "panel"; place: PanelPlace; access: PanelAccess; icon?: PanelIcon; entry: string; files: { path: string; size: number }[]; checked?: string; wider?: string[]; same?: boolean; next: number; dsh?: DshAsk };
/**
  A DeepSeek Harness plugin's card: its package, and when it runs a program of its own, what that
  program may do here (`sandbox`, in words). `left` is what of it Liner Code doesn't have, said plainly.
  `gives`: the tools it gives your agents, with what each says it does (one with no description is
  described by its program as it runs). `instructions`: what it tells every agent with its tools, as
  read from its code (sections apart by a blank line); `instructionsLive`, that its program works
  out more of it as it runs, which can't be shown here. `saves`, on a Mac, for a plugin with a page:
  the folder Liner Code makes for it in your Documents when it first runs (~/Documents/Media Desk),
  the one place there it may save text and save again; with `why`, it gets none (a folder of that
  name is yours already, or holds a project).
*/
export type DshAsk = DshInfo & { sandbox?: string; left: string[]; size: number; gives?: DshTool[]; instructions?: string; instructionsLive?: boolean; saves?: { path: string; why?: string } };
export type ConnectionAsk = AskBase & {
  kind?: "connection";
  transport: "stdio" | "http";
  /** Its address, or the command line it runs. */
  server: string;
  /** Where the version you have points, when this one points elsewhere: a key kept for that one is typed again, not sent here. */
  moved?: string;
  /** The variables a command gets, by name only (its keys among them), so you OK exactly what it's given. */
  env?: string[];
  /** The agent tools on this Mac it reaches ("Claude Code", "Codex"…). */
  reaches: string[];
  secrets: AddonSecret[];
  /** A ported DeepSeek Harness plugin whose own program is the server: its card says what that program gives your agents. */
  dsh?: DshAsk;
};

/**
  Why an ask came to you. `text` completes "… asks because " in lower case with no full stop ("it
  reaches images.unsplash.com"); `level` stands as its own sentence ("Manual asks before every
  command"); `undo` stands after "Can't be undone: " ("deletes files for good").
*/
export type ApprovalWhy = { kind: "undo" | "outside" | "network" | "changes" | "level"; text: string };
/**
  A "don't ask again this session" an ask can offer: `rule` a command (its parts, for a compound
  one), `skill` scripts in an installed skill's folder (Auto).
*/
export type GrantKind = "rule" | "skill";
export type ApprovalGrant = { kind: GrantKind; label: string };
/** A session approval grant as saved on its thread (rule parts or skill folder). */
export type PersistedGrant = { kind: GrantKind; label: string; parts: string[]; tool?: boolean };

type Base = { id: string; turn: number; at: number };
/** A move to another tool, as the timeline shows it (the notice that carries it). */
export type Handoff = { from?: string; to: string; effort?: Effort; note: string };
/**
  The model a session moves off as it switches to tool `to`: the newest turn on the tool its saved session is from (`held`,
  a providerSession such as "codex:th-1"), else the newest on any tool but `to`. Not just the newest turn: a first turn on the
  new tool that failed, or was a /compact, before that tool kept a session leaves the switch still to make, and that turn is
  the new model's own.
*/
export function switchedFrom(items: Item[], to: string, held?: string) {
  const tool = held ? held.slice(0, held.indexOf(":") + 1) : "";
  const turns = items.filter((x): x is Extract<Item, { kind: "turn" }> => x.kind === "turn" && !x.model.startsWith(`${to}:`));
  return (tool && turns.findLast((x) => x.model.startsWith(tool))?.model) || turns.at(-1)?.model;
}
export type Item =
  | (Base & {
      kind: "turn";
      /** Who worked this turn and on what, for the line above its work. */
      agent: string;
      model: string;
      /** In a group chat: the bot that led it then, so its words keep that bot's face after the lead is handed to another. */
      bot?: string;
      /**
        In a bot's chat: a turn the bot woke for by itself (contracts/src/wakes.ts): its run, and the routine or wait behind it.
        `quiet`: it found nothing worth telling, so nothing of the turn shows in the chat (the routine's row says when it checked).
      */
      wake?: { runId: string; routineId?: string; waitId?: string; quiet?: true };
      /** In a bot's chat, until the turn has ended: what Liner Code told the bot beside its words. One that got nowhere keeps it, and the next turn tells it again. */
      notes?: string;
      /** A planner's turn from before pairs, which ended in a plan rather than in edits: old timelines still draw it. */
      planning?: boolean;
      status: "running" | "done" | "stopped" | "error";
      seconds?: number;
      /** What this part of the turn cost, as its tool reported it (the same number its usage record has); none when it reported no cost. */
      costUsd?: number;
      /**
        A turn that carries on the one you started: the lead fixing what the Reviewer found ("fix").
        It shows as part of your turn, not a turn of its own. Older timelines have the other parts.
      */
      part?: TurnPart;
      /** Why this turn went to whom (what the Reviewer found), said when you ask, not on the timeline. */
      why?: string;
      /** Milliseconds this turn spent waiting on you (asks, questions, plans), settled; `seconds` leaves them out. */
      waited?: number;
      /** Set while at least one ask, question or plan of this turn is open: when the wait began. */
      waitingSince?: number;
      /** What went to the tool with this turn's message, in tokens as Liner Code reckons them: its own words around it, and attached files whose text is in it. */
      sent?: { ours?: number; files?: number };
      /** The tool's conversation began with this turn, knowing nothing of what was said before (engine/src/context-parts.ts). */
      opened?: ContextOpened;
    })
  | (Base & Reacted & {
      kind: "user";
      text: string;
      files?: string[];
      steer?: boolean;
      /** Asked about lines in the diff: the agent's answer belongs to this place. */
      anchor?: { file: string; line: number; endLine?: number };
      /** What the person reads of it, when Liner wrote `text` for them (UserShown); `text` is what the agent was told. */
      shown?: UserShown;
      /** The files that changed since the last turn, named to the agent ahead of `text` (Settings.shareEdits, engine/src/edits.ts). */
      edits?: EditedFile[];
      /** Who sent it, when it isn't the person (contracts/src/bots.ts Sender). */
      from?: Sender;
      /** In a bot's own chat: the message it answers, quoted to the bot ahead of `text` and shown over the bubble. */
      reply?: ReplyTo;
      /** In a bot's own chat: what was picked on a card that still asked as you wrote this. The card took it as its answers, and the bot is told them ahead of `text`. */
      answered?: Record<string, string>;
    })
  /** In a bot's chat: a piece of work it started (or that waits in line), as a row that opens its session. The task itself is live in the bots' state. */
  | (Base & { kind: "work"; taskId: string; title: string; projectId: string })
  /**
    In a bot's chat: what came back from work it started, put once (its id is the task's) and marked as not from the person.
    `heard`: the bot's model was given it, in the turn that began then, so it is never given it twice.
  */
  | (Base & { kind: "result"; taskId: string; title: string; state: "done" | "failed" | "stopped" | "gone"; text: string; files?: { count: number; added: number; removed: number }; heard?: boolean; /** The chat's turn it was given in: one cut before it said anything gives it again (bots.ts unheard). */ heardIn?: number; /** From a group's helper: the card shows its tool's logo, not the lead's face. */ helper?: true; /** What Liner itself saw of the work that doesn't fit "done" (bot-done.ts), said beside its words. */ facts?: string[]; /** The chat's turn in which the bot was to look again at those, as the person pressed. */ askedIn?: number; /** It ended as its turn got stuck: the chat shows that as its own card (botstuck). */ stuck?: true })
  /**
    In a group chat: where a plan card of the lead's sits (`kind: "plan"` is taken by an agent's step list). The card reads the plan
    and its tasks live from the group record; only the newest plan's card is drawn in full, an older one as one quiet line.
  */
  | (Base & { kind: "groupplan"; groupId: string; planId: string })
  /** In a group chat: a quiet centred line, such as "You pressed Start." or "Stopped by you." */
  /**
    Words said in a group chat by someone other than the lead's own turn: a member speaking from its seat (`by` its bot id), the lead
    asking a member (`ask`), or the person writing to one member with @ (`by` "you", `to` that member). `askId`: the ask it asks or answers.
  */
  | (Base & { kind: "groupsay"; by: string; to?: string; text: string; askId?: string; ask?: true })
  /**
    In a bot's chat: a routine the bot offers (bot_routine), as a card with Add routine and Not now. Nothing runs until the person presses the first,
    which makes the routine (`routineId`); `state` says how it was answered.
  */
  | (Base & { kind: "routineoffer"; draft: RoutineDraft; state: "asking" | "added" | "declined"; routineId?: string; /** The bot was told the answer, with its next turn. */ heard?: true })
  /**
    In a bot's chat: a skill the bot offers (bot_suggest), as a card with its whole text. It is saved only by the person's press.
    `was`: the skill it would change, as its words were then, so the card shows what changes. `replaced`: it offered newer words since.
  */
  | (Base & { kind: "skilloffer"; draft: SkillDraft; was?: SkillDraft & { id: string; v: number; /** It is switched off now: saving turns it on. */ off?: true }; /** You changed its words before you saved it. */ edited?: true; state: "asking" | "saved" | "declined" | "replaced"; heard?: true })
  /**
    In a bot's chat: a tool it asks to install because you asked it to (bot_install), with the exact command. Nothing runs before your press.
    `who`: whose work got it. `tools`: how many it gives, where it was started to see. `heardIn`: the turn that told the bot what came of it.
  */
  | (Base & { kind: "tooloffer"; draft: ToolDraft; state: "asking" | "adding" | "added" | "failed" | "declined" | "replaced"; who?: "one" | "all"; tools?: number; error?: string; heard?: true; heardIn?: number })
  /** In a bot's chat: a wait it set (bot_wait), as a row with the command that ends it. The wait itself is live in the bots' state. */
  | (Base & { kind: "botwait"; waitId: string })
  /** In a bot's chat, put by Liner: a stuck turn it stopped, a move to the backup model and back, what it saw beside a "done" (bot-safety.ts). */
  | (Base & BotSafetyItem)
  /** In a bot's chat, put by Liner: a customer on Telegram who waits for an answer, and those it answered by itself (telegram.ts). */
  | (Base & CustomerItem)
  /** In a bot's chat, put by Liner: what it asks to do in an app of the person's, an app it asks for, and what it read in one (apps.ts). */
  | (Base & AppItem)
  /** In a bot's chat, put by Liner: that it used its computer, and what it asks the person to do there (desk.ts). */
  | (Base & DeskItem)
  /** In a bot's own chat: where a plan of its sits (BotPlan). The card reads the plan and its work live; one it replaced is a quiet line. */
  | (Base & { kind: "botplan"; planId: string })
  /**
    In a bot's own chat: words that went between bots, as one centred line: it wrote to them (`sent`), one of them wrote to it
    (`got`: a question, or the answer to its own), or a quiet note (`note`, in the warning colour with `tone`). `text` is what was
    said, so a fresh context still has it; the message itself is live in the asks. `planId`: the briefs a plan's Start sent.
  */
  | (Base & { kind: "botline"; what: "sent" | "got" | "note"; bots?: string[]; text?: string; askId?: string; planId?: string; tone?: "warn" })
  | (Base & { kind: "groupnote"; text: string; /** The bot it is about ("Keel joined."), for its face. */ botId?: string; /** A failure or a limit, in the warning colour. */ tone?: "warn" })
  /** In a bot's chat: the bot changed its own job or memory, shown with Undo. `before`: what the job said. `change`: the memory change it undoes. */
  | (Base & { kind: "botchange"; what: "job"; before: string; after: string; undone?: boolean })
  | (Base & { kind: "botchange"; what: "memory"; op: "add" | "forget"; text: string; change: string; undone?: boolean })
  /** It kept an answer for customers that you gave it in the chat (bot_answer): `answer` is its id (BotAnswer), and Undo takes it out. `before`: the older answer it wrote over, which Undo brings back. */
  | (Base & { kind: "botchange"; what: "answer"; q: string; a: string; answer: string; before?: { q: string; a: string; at: number }; undone?: boolean })
  /** Your main bot took the name you gave it in the chat (bot_name). */
  | (Base & { kind: "botchange"; what: "name"; before: string; after: string; undone?: boolean })
  /**
    In a bot's chat: the bots it makes at your word (bot_make), as one card that asks what they should think with; your pick makes them there and
    then. `suggested`: the model you named when you asked for them, else the one of the bot that makes them. `asking` until you say; `made`, with
    `pick` and the bots by id and the name each was made with; `dropped` by Not now, or as a newer card names the same bots again. `heard`: the bot
    was told, with the turn that follows your pick or its next one. `rev`: how often the bot changed the card while it asked, so a press on
    what it said before makes nothing.
  */
  | (Base & { kind: "botmake"; drafts: BotDraft[]; rev?: number; suggested: BotPick; state: "asking" | "made" | "dropped"; pick?: BotPick; made?: { id: string; name: string }[]; heard?: true })
  /**
    In the main bot's chat, from before bots made them at once: bots it suggested, as a card with Make and Not now. `made`: the bots your press made, by
    id, and `madeNames` what each was called then, for one deleted since. `heard`: the bot was told the answer, with its next turn.
  */
  | (Base & { kind: "botproposal"; drafts: BotDraft[]; state: "asking" | "made" | "declined"; made?: string[]; madeNames?: string[]; heard?: true })
  /** In the main bot's chat: your projects as a card, each one yours to tick (bot_projects, Bot.folders). It reads the bot's record live. */
  | (Base & { kind: "botfolders" })
  | (Base & {
      kind: "review";
      /** Who reviewed, as "<provider>:<model>". */
      reviewer: string;
      round: number;
      status: "running" | "passed" | "blocked" | "error";
      findings: Finding[];
      summary?: string;
      seconds?: number;
      /** Its findings went to a model working on the change (a fix, a repair, your next message): not sent again. */
      heard?: boolean;
    })
  | (Base & Reacted & { kind: "text"; text: string; streaming: boolean })
  | (Base & { kind: "reasoning"; text: string; streaming: boolean; seconds?: number })
  | (Base & {
      kind: "tool";
      /** The provider's tool name, in mono: Bash, Edit, mcp__github__create_pr. */
      tool: string;
      toolKind: ToolKind;
      /** What it is doing, in words: "Run npm test", "Edit src/app.ts". */
      title: string;
      input?: string;
      output?: string;
      /** `output` is only its end, as a session opening sends a long one (thread.load); thread.output has the whole. */
      outputCut?: true;
      /** stopped: you stopped the turn (or it was ended for you) before the call finished. */
      status: "running" | "done" | "failed" | "stopped";
      /** The level, or you, said no to it: it never ran, whatever its tool says of its end. */
      refused?: true;
      seconds?: number;
      path?: string;
      /** The agent this call sent off, on a "task" row. */
      agent?: AgentRun;
      size?: CallSize;
    })
  | (Base & { kind: "plan"; entries: PlanEntry[] })
  /** A page the agent showed you: a chart, a table, a mockup. It runs sandboxed, in the app's colours. */
  | (Base & { kind: "page"; title: string; html: string })
  /**
    One version of a design an agent showed in the Design surface: a screen, a page, a prototype.
    `design` is the design's id, the same for all its versions; `path` its HTML file in the
    session's folder. The version itself is kept by the engine (engine/src/designs.ts).
  */
  | (Base & { kind: "design"; design: string; title: string; path: string; version: number; size: DesignSize; note?: string })
  /** You asked for a pull request in the chat: Liner's PR card opens it there. `demo` plays the story on the sample project. */
  | (Base & { kind: "pr"; demo?: boolean })
  | (Base & {
      kind: "approval";
      tool: string;
      title: string;
      description?: string;
      risk: Risk;
      fields: { label: string; value: string }[];
      state: "asking" | "approved" | "denied" | "expired";
      reason?: string;
      /** What "Don't ask again" would allow for the rest of the session, like "pnpm test": the `rule` grant's label, for older paths. */
      rule?: string;
      /** The agent's own words for what the command does (one line, at most 140 characters). Never Liner's own text. */
      says?: string;
      /** Why it came to you, read off the ask by the same checks that decided it, most important first. */
      why?: ApprovalWhy[];
      /** What "don't ask again this session" can be offered for, each saying exactly what it allows. None: nothing is offered. */
      grants?: ApprovalGrant[];
      /** What your yes stopped asking about, when it really took a grant: a rule or a skill (its label), or the rest of the turn. */
      granted?: { kind: GrantKind | "turn"; label?: string };
      /** Whether "don't ask again this turn" can be offered: a yes with `grant: "turn"` would be taken. */
      turnGrant?: boolean;
      answeredAt?: number;
      /** The tool call it was for: once answered, it folds into that call's row. */
      toolId?: string;
      /** The Reviewer's model, when it decided instead of you (Reviewer decides). */
      reviewer?: string;
      /** An add-on to add (addon_install): the install card, then its receipt. */
      addon?: AddonAsk;
      /** A secret an agent asks for by name (secret_ask): its card takes the value or a yes, which only vault.answer gives. */
      secret?: SecretAsk;
      /** A sign-in an agent asks for on the page in its Browser (browser_login): only vault.answer gives its yes, one fill at a time. */
      login?: LoginAsk;
    })
  /**
    An agent's offer, at the end of its turn, to make something as an app in Liner Code:
    what it would be, where it would go, what it would touch. Create makes
    it in a background session (`child`) and adds it as `addon`; Undo removes it and Restore brings
    it back. A newer offer in the session replaces one not yet started.
  */
  | (Base & {
      kind: "offer";
      name: string;
      brief: string;
      place: PanelPlace;
      access: PanelAccess;
      /** What it starts with, in the person's own items. */
      seed?: string[];
      state: OfferState;
      /** Write your own: where the person wants it, in their words. */
      custom?: string;
      child?: string;
      addon?: string;
      version?: number;
      /** Why it didn't make it, said to the person. */
      error?: string;
    })
  /** `partial`: the answers given so far while it still asks (question.partial), kept so they survive a reload; by question text. */
  | (Base & Reacted & { kind: "question"; questions: Question[]; state: "asking" | "answered" | "skipped" | "expired"; answers?: Record<string, string>; answeredAt?: number; partial?: Record<string, string>; /** A bot's: answered with what was picked on it so far, as the person sent something else, so no message of theirs says these answers and the card shows them all. */ kept?: true; /** An MCP server asked it through the tool (an elicitation), not the agent: a choice of one is the person's alone to answer (outside-tools.ts). */ elicited?: boolean })
  /** A plan to approve (a tool's own plan mode). `auto`: one from before pairs that nobody asked to see, handed straight on. */
  | (Base & { kind: "proposal"; title: string; plan: string; state: "asking" | "approved" | "changed" | "expired"; note?: string; auto?: boolean; answeredAt?: number })
  | (Base & {
      kind: "checkpoint";
      files: FileChange[];
      /** The snapshots before and after the turn (git commits under refs/liner/). */
      from?: string;
      to?: string;
      reverted?: boolean;
      /** Done on this server of the person's (by its name) and kept beside their files, so it isn't in the folder (trips.ts): `reverted` too, and not something they undid. */
      beside?: string;
      /** The commit these changes went into, once you committed them. */
      committed?: string;
      /** Files from this turn already committed with only some others: `files` keeps the rest, so they're what's left to commit or undo. */
      done?: FileChange[];
      /** Once undone: a snapshot (under refs/liner/) of the files as they were just before, so the undo can be taken back. */
      redo?: string;
      seconds?: number;
    })
  /**
    `why`: the provider refused the request under its usage policy, or it is overloaded or down, as the tool said it in a
    field of its own or in its own words (ErrorWhy). Such an error offers `fallback`, another ready tool's model, to carry
    on with; it never marks `provider` as out of usage.
  */
  | (Base & { kind: "error"; message: string; why?: ErrorWhy; provider?: string; fallback?: string })
  /** `fallback`: another ready tool's model that can carry on (another account of the same tool first). */
  | (Base & { kind: "limit"; message: string; until?: number; provider: string; fallback?: string })
  /**
    `handoff`: the session moved to another tool, and the one taking over was told the conversation so far as a note. `from`
    and `to` are model refs ("claude:opus", "codex:gpt-6.1-sol"), `effort` the level it runs at, `note` the words it was sent.
  */
  | (Base & { kind: "notice"; text: string; stop?: boolean; handoff?: Handoff; /** The session went to a server or came back: the line is drawn from this, not from its words. */ trip?: TripNote; /** A compaction: the line is drawn from this, and its words are for whoever reads the item elsewhere. */ compact?: CompactNote })
  /** Liner Security, in a scan's chat: a finding it reported, your answers saved, the second look, the scan's end (SecurityItem). Put by the engine. */
  | (Base & { kind: "security"; event: SecurityItem });

/** How much a session must hold, in tokens, before a cache that runs out is worth a compaction: under it, reading it all again costs little. */
export const COLD_TOKENS = 200_000;

/**
  One compaction, from its start to how it ended, on the one notice that tells it (the same key, so the line changes and none is added).
  `by`: the person asked for it, or it came by itself: the tool making room, or Liner Code before the cache ran out (Settings.compactAhead). The sizes are the tool's own, in tokens, and left out where it
  doesn't say; `why` is the tool's reason for one that failed. `kept`: what its tool kept of the turns it summed up, from the first size it said
  after (engine/src/context-parts.ts).
*/
export type CompactNote = { state: "working" | "done" | "failed"; by: "person" | "auto"; before?: number; after?: number; why?: string; kept?: number };
/**
  How long, in letters, what the model wrote for a call (`in`) and what it got back (`out`) are, where its row holds less of them, and how many
  pictures came back. For what fills the context alone.
*/
export type CallSize = { in?: number; out?: number; pictures?: number };
/**
  What a tool's conversation held as it began, in tokens. `base`: its prompt, its tools and the instructions it reads, as the first size it said
  tells, less the first message. The rest is reckoned: `ours`, what Liner Code tells it as it opens, `retold`, the conversation so far told again
  (another tool took over, a fork, a turn taken back), and the instruction files it reads, by name.
*/
export type ContextOpened = { base?: number; ours?: number; retold?: number; files?: { name: string; tokens: number }[] };

/** Why a turn failed, when it's a reason another tool could get round: the provider refused it, or is overloaded or down. */
export type ErrorWhy = "refusal" | "overloaded";

export type ItemKind = Item["kind"];
// PR_TEST_TOOL, the PR card's own tool, is in doing.ts (exported from here below), which tells steps from cards by it.
/** What a commit message, PR draft or Desk answer stopped by writer.cancel (or by a newer ask for the same) fails with: no error to show. */
export const WRITER_CANCELLED = "Stopped writing.";
/** Machine-readable codes carried beside `/rpc` error messages so callers don't have to parse sentinel strings. */
export type RpcErrorCode = "FRAME_CHANGED" | "WRITER_CANCELLED" | "BUSY" | "NOT_FOUND" | "UNAUTHORIZED" | "INVALID" | "CONFLICT" | "UNAVAILABLE";
/** An error carrying a typed `/rpc` code alongside its plain-sentence message. */
export class CodedError extends Error {
  readonly code: RpcErrorCode;
  constructor(code: RpcErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
/** Reads the typed code of an error thrown inside the engine or returned from `/rpc`. */
export function rpcErrorCode(e: unknown): RpcErrorCode | undefined {
  const code = (e as { code?: unknown } | null)?.code;
  if (typeof code === "string" && ["FRAME_CHANGED", "WRITER_CANCELLED", "BUSY", "NOT_FOUND", "UNAUTHORIZED", "INVALID", "CONFLICT", "UNAVAILABLE"].includes(code)) return code as RpcErrorCode;
  if (e instanceof Error) {
    if (e.message === WRITER_CANCELLED) return "WRITER_CANCELLED";
    if (e.message.startsWith("changed:")) return "FRAME_CHANGED";
  }
  return undefined;
}
export type PrTestResult = { state: "passed" | "failed" | "skipped"; command?: string; summary: string; seconds?: number };
export type Finding = { file: string; line?: number; endLine?: number; severity: "blocking" | "note"; note: string };

/** A changed file's text before and after. `status` is git's word for it: a missing side alone can't say, as a side git couldn't show (a submodule) is missing too. */
export type FileDiff = { path: string; before?: string; after?: string; from?: string; status?: FileChange["status"] };

/** Default and bounds for parallel read-only subagents per session (Settings.maxActiveSubagents). */
export const SUBAGENT_MAX_DEFAULT = 4;
export const SUBAGENT_MAX_MIN = 1;
export const SUBAGENT_MAX_LIMIT = 8;
export const clampSubagentMax = (n?: number) => (typeof n === "number" && Number.isFinite(n) ? Math.max(SUBAGENT_MAX_MIN, Math.min(SUBAGENT_MAX_LIMIT, Math.round(n))) : SUBAGENT_MAX_DEFAULT);

/** The languages of the app: what its own words are in, on screen, in system notifications and on the phone. English unless the person chose, also on a computer set to another one. */
export type Language = "en" | "id";
export const LANGUAGES: { id: Language; name: string }[] = [{ id: "en", name: "English" }, { id: "id", name: "Bahasa Indonesia" }];
export const languageOf = (x: unknown): Language => (x === "id" ? "id" : "en");
export type Settings = {
  /** Whether bots go to a computer that stays on by themselves (contracts/src/always-on.ts), and which: `serverId` is the person's pick. Unset: they do, to the first that suits. */
  alwaysOn?: { auto?: false; serverId?: string };
  /** What you are called, for your tile in the rail and at the foot of Settings. Kept on this computer: no agent, bot, count, computer or server is given it. Unset: no name. */
  name?: string;
  /** The language of the app's words; unset is English. A bot is told it too, and writes to the person in it. */
  language?: Language;
  /** Maintenance's clean-up rules for every project that doesn't have its own (Project.cleanup). */
  cleanup?: CleanupRules;
  /** When background checks run (BackgroundPolicy); unset is "balanced". */
  background?: BackgroundPolicy;
  /** You've been through the first run. */
  onboarded: boolean;
  /** Your lead, sidekick and Reviewer for new sessions (each automatic while unset). */
  picks?: ModelPicks;
  /** The Reviewer reads each change before it's yours: on unless false. A session's own `review` comes first. */
  review?: boolean;
  /**
    What a new session starts with: a pair (lead and sidekick), or one model ("@<provider>:<model>",
    picked in the same panel as the message box's). "best" and "fast", saved before, are the lead
    alone and the sidekick alone. Unset: a pair when two different models are ready, else one model.
  */
  start?: "pair" | "best" | "fast" | `@${string}`;
  /** Models you moved to another class as a sidekick, by model ref (tuning.ts, sidekickClassOf); the rest are placed by the lists. */
  classes?: Record<string, SidekickClass>;
  /**
    The source a person chose for a model that a tool offers from several, kept so the picker opens where they left it:
    "<tool>/<label>" for a model, "last:<tool>" for the source chosen last, "switch:<tool>" for where the source switch was
    left. Only strings are kept, and only so many (api.ts, settings.save).
  */
  modelSources?: Record<string, string>;
  /** Where a model's tool sums up a long conversation by itself, in tokens, by "<provider>:<model>", for every session on that model ("Auto-compact at" in the context pop-up). None: the tool's own. Set by thread.compactAt alone. */
  compactAt?: Record<string, number>;
  /** The tools ("claude") you were told bill their Fast extra, before it was turned on the first time; until then it isn't sent there (runsFast). */
  fastTold?: string[];
  /** How a pair's lead hands work over, unless a session says otherwise. Unset is automatic (tuning.ts, waysOf). */
  handOver?: HandOver;
  /** How each class of sidekick works in a pair, where you changed what the class gets of itself (tuning.ts, CLASS_WAYS). A session can still say otherwise. */
  classWays?: ClassWays;
  /** The effort a session gets when it becomes a pair, through nearestEffort for its lead's model. Unset: the lead model's default level where its tool lists one, else none (api.ts, draftThread). */
  pairEffort?: Effort;
  /** How many times the Reviewer sends blocking findings back before it's yours (default 2). */
  reviewRounds?: number;
  /** The Reviewer reads small changes too (SMALL_CHANGE lines or fewer, or only docs), which it otherwise lets through. */
  reviewSmall?: boolean;
  /** Agents outside Liner Code (Claude Code or Codex in a terminal) may list, read, start and message sessions, through its MCP server. */
  outside?: boolean;
  /** When a tool runs out of usage mid-session: wait for it to reset (the default), or carry on with another ready tool. */
  onLimit?: "wait" | "carry";
  /** A session out of usage carries on by itself when its window reopens, if the tool said when (off unless turned on). */
  resumeAtReset?: boolean;
  /** The backup model of every bot that has none of its own ("@codex:gpt-5.5"); unset: none, so a bot at its plan's limit waits for the reset. */
  botBackup?: string;
  /**
    Computers and devices, Where work runs: whether sessions go on on a server by themselves (on unless turned off), what they do as this
    Mac sleeps (go there unless "wait"), and whether each project is asked about before its code leaves (on unless turned off).
  */
  trips?: { auto?: boolean; sleep?: "go" | "wait"; ask?: boolean };
  /** A long, quiet session is compacted by itself a little before its prompt cache runs out (engine/src/compact-ahead.ts). Off unless true: it uses the plan whether or not the person comes back. */
  compactAhead?: boolean;
  /** A session Liner Code stopped mid-turn (it quit or crashed) carries on by itself when it starts again (on unless turned off). */
  continueAfterRestart?: boolean;
  /** Claude Code bills to your Claude plan, or to the Anthropic key you added. */
  claudeBilling: "plan" | "key";
  /** Settle sessions that wait on nothing from you after this many days (0: never, the default). */
  settleDays: number;
  /** Where to start from when you add a project. */
  projectsRoot?: string;
  /** Notify when a thread needs you or finishes while the app is in the background. */
  notify: boolean;
  /** Even in Full access, commands that can't be undone come back to you. */
  guardDestructive: boolean;
  /** What a new session may do without asking, until you change it in the session. */
  defaultAccess: Access;
  /** New sessions in a Git project start in a worktree of their own instead of this checkout. */
  worktrees: boolean;
  /** What a new worktree's branch starts with, before the session's id. */
  branchPrefix: string;
  /** The Dock icon counts the sessions that need you. */
  badge: boolean;
  /** A monthly budget in dollars, for the Usage page's pace line (0: none). */
  budgetUsd?: number;
  /** What one session, or one routine run, may spend before it stops and asks, in dollars (0: no cap). Only tools that report cost (Claude Code) can be held to it. */
  capUsd?: number;
  /** Keeps the Mac from sleeping while an agent works (on unless turned off). */
  keepAwake?: boolean;
  /** Carry on: three cards under Home's box, its row in the sidebar's Folders menu and the look for past sessions behind them (on unless turned off). */
  carryOn?: boolean;
  /** The menu bar item: what works and what needs you (on unless turned off). */
  menuBar?: boolean;
  /** Settle a session when its pull request merges, or when a routine run handled everything itself. Off unless you turn them on. */
  settleOnMerge?: boolean;
  settleOnRoutine?: boolean;
  /** 2 once settling became yours to do: the old defaults that settled sessions by themselves were switched off once. */
  settleVersion?: number;
  /** 2 once permissions came down to Auto, Manual, Reviewer decides and Full access (`fourLevels`). */
  accessVersion?: number;
  /** 1 once a session kept a number of its own for its team only where one was picked for it (store.ts). */
  swarmVersion?: number;
  /** 1 once Plan and Auto sessions became pairs and After became the Reviewer's switch (`toPairs`). */
  pairVersion?: number;
  /** Where new worktrees go (default: the Liner Code home's worktrees folder). */
  worktreeRoot?: string;
  /** Default worktree layout: "sibling" (Liner home / worktreeRoot) or "inside" (<repo>/.worktrees/). */
  worktreePlace?: "sibling" | "inside";
  /** Project IDs where the user explicitly trusted `.liner/worktree-setup.sh` lifecycle hooks. */
  worktreeHooksTrusted?: string[];
  /** Keep each project's default-branch checkout pulled (fast-forward only, when it's clean). */
  autoPull?: boolean;
  /** Maximum concurrent read-only subagents per session (1..8, default 4). */
  maxActiveSubagents?: number;
  /** Maximum active CLI worker processes in a Swarm at once (1..4, default 2 to keep RAM light), or "auto": as many as the job needs and the memory holds. */
  swarmMaxActive?: SwarmMax;
  /** Default model for Swarm & Teamwork workers ("<provider>:<model>"). Unset inherits the session's main model. */
  swarmWorkerModel?: string;
  /** Default model for read-only workers ("<provider>:<model>"), the auditor aside. Unset: the same as other workers. Off by default, since a model switched without asking is what must not happen. */
  swarmReaderModel?: string;
  /** "lower" runs read-only workers (the auditor aside) one effort level under the session's, among their own model's levels. Unset or "same": the session's. */
  swarmReaderEffort?: "same" | "lower";
  /** Seconds a waiting swarm worker stays open before closing to 0 MB RAM (0..300, default 30). */
  swarmHibernateSec?: number;
  /** Default workspace isolation for Swarm writers: isolated git worktree ("share") or shared folder ("inherit"). */
  swarmWorkspace?: SwarmWorkspace;
  /** Run Liner Code's deterministic engine stall monitor during swarms (0 MB RAM, 0 tokens; default true). */
  swarmStallMonitor?: boolean;
  /** Liner Code Cli looks again at what a fast model changed before it ends a turn, which takes about twice the time and requests (default true). */
  cliSecondLook?: boolean;
  /** Auto-post a worker's final reply to @coordinator when it finishes a turn without calling swarm_post (default true). */
  swarmAutoPost?: boolean;
  /** Last-match-wins glob permission rules, read before Auto's allowlists for each step an agent asks to take (`deny` refuses it; steps nobody is asked about never meet them). */
  permissionRules?: PermissionRule[];
  /** Models you starred, as "<provider>:<model>", first in every model picker. */
  favoriteModels?: string[];
  /** More accounts of a tool, each its own entry in the model picker. */
  accounts?: ToolAccount[];
  /** ACP agents you added. */
  addedAgents?: AddedAgent[];
  /** Model ids you added to a tool's list. */
  customModels?: CustomModel[];
  /** API endpoints you added, each run through the tool that speaks its protocol. */
  endpoints?: Endpoint[];
  /** Per tool model ("<provider>:<model>", toolPicturesKey), whether it takes pictures, as you set it. Unset: it does. API endpoints keep theirs on Endpoint.pictures. */
  toolPictures?: Record<string, boolean>;
  /** Liner Design's picture models (Settings › Agent tools › AI pictures), OpenAI-Images-compatible endpoints; their keys are in the keychain (pictureKey). */
  pictures?: PictureEndpoint[];
  /** A voucher was redeemed: its model (VOUCHER) is in the picker. */
  voucher?: boolean;
  /** The model each app that asks for one (access.ai) uses, by the app's id, as "<provider>:<model>": picked in the window when it first asks. */
  addonModels?: Record<string, string>;
  /** Your shortcuts, the way VS Code writes keybindings.json: keys for a command in place of its own, "-command" to take its keys away. */
  keybindings?: KeyBinding[];
  /** Liner Code's own releases: downloaded and put in when you quit or restart ("auto", the default), only told about, or not looked for. */
  updateApp?: UpdateMode;
  /** The agent tools' own updaters: run when no session is working on that tool, only told about ("notify", the default), or not looked for. */
  updateTools?: UpdateMode;
  /** The Demo (Demo run, its model, the sample project): hidden until you tap your name in the sidebar six times. */
  showDemo?: boolean;
  /** Agents may offer add-ons, each on a card for your OK ("ask", the default), or never. A read-only session never can. */
  addonOffers?: "ask" | "never";
  /** Panels that reach the internet may ask, held like a push ("ask", the default), or never. */
  addonNetwork?: "ask" | "never";
  /** The mode a new session starts in, unless you pick another (Settings › Modes): Standard when unset. */
  defaultMode?: SessionMode;
  /** Liner opens in (Settings › General): the Code face, the Design face on Design Home, or the Security face. Unset: "code". */
  openIn?: "code" | "design" | "security";
  /** Liner Security: API endpoints (Endpoint ids) you marked as a security model, offered for a Specialist scan. */
  securityEndpoints?: string[];
  /** A look at each draft before it goes (engine/src/precheck.ts): on unless false. */
  precheck?: boolean;
  /** Its one rule that asks the session tool's quick model (a new subject in a long session), on your plan or key: off unless true. */
  precheckModel?: boolean;
  /** The agent is told which files changed between its turns, names and line counts only (engine/src/edits.ts): on unless false. */
  shareEdits?: boolean;
  /** Once a day, anonymous counts go to linercode.dev: a random install id, the version, the OS and chip, and the tokens agents read and wrote (engine/src/usage-ping.ts). On unless false; off drops what was counted. */
  usagePing?: boolean;
  /** Liner Code may read the OpenCode Go key OpenCode or Hermes saved (READS_GO_KEY), to ask opencode.ai for Go's limits with it. Off unless true: another tool's sign-in is read only once you agree. */
  readGoKey?: boolean;
  /**
    Where a session an app starts through Liner MCP runs (contracts/src/computers.ts AppSessionsOn): "mac", or a paired
    computer's id. Unset is "mac", as before; a forgotten computer's id goes back to "mac".
  */
  appSessionsOn?: AppSessionsOn;
  /** The computer Home starts on for a new session (a computer paired or added over SSH, by id), and the server New bot starts on. Unset, or one no longer there: this computer. */
  newSessionsOn?: string;
  newBotsOn?: string;
  /** Settings › Bots (contracts/src/bots.ts BotDefaults): what the sessions bots start run on, and when a bot asks first. */
  botDefaults?: BotDefaults;
  /** Settings › Bots, "Show bots in the sidebar" (on unless false, botsShown): off, nothing offers bots, and those you have go on working. */
  showBots?: boolean;
  /** Settings › Liner MCP (contracts/src/mcp.ts): how apps on the internet reach the app listener (off unless picked), your own https address for "own", what a terminal agent on stdio may do (Trusted when unset), and the https address told when a session needs you. */
  mcpReach?: McpReach;
  mcpOwnUrl?: string;
  mcpStdioLevel?: McpLevel;
  mcpWebhook?: string;
  /** Settings › Source control & issues (sourcecontrol.ts, ScmSettings): each unset key is its SCM_DEFAULTS value (scmSettings). */
  mergeMethod?: ScmSettings["mergeMethod"];
  commitStyle?: ScmSettings["commitStyle"];
  commitInstructions?: string;
  followPrTemplates?: boolean;
  scanNewPrs?: boolean;
  worklistRefresh?: number;
  hosts?: ScmSettings["hosts"];
  trackers?: ScmSettings["trackers"];
};

/** The tools whose saved sign-in Liner Code reads for OpenCode Go's limits, and only with Settings.readGoKey. */
export const READS_GO_KEY = ["opencode", "hermes"] as const;

export type UpdateMode = "auto" | "notify" | "off";

/**
  A project's rules for agents, at its root: CLAUDE.md for Claude Code, AGENTS.md for Codex,
  OpenCode, Cursor and the rest. `linked`: CLAUDE.md only imports AGENTS.md (`@AGENTS.md`), so
  the two say the same.
*/
export type ProjectRules = { claude?: string; agents?: string; linked: boolean };

/** A past Claude Code or Codex session in a project's folder, that can be brought in to carry on here. */
export type ImportableSession = { tool: "claude" | "codex" | "opencode" | "hermes"; id: string; title: string; at: number };
/** One of them in the sidebar's Recent, with the project it was found in. */
export type RecentSession = ImportableSession & { projectId: string };

/** One row of what fills a session's context, as its tool counts it. "deferred" rows sit outside the window. */
export type ContextPart = { name: string; tokens: number; kind: "used" | "free" | "buffer" | "deferred" };

/**
  One thing in a session's context, by what it is: the tool's own prompt, its tools (`setup`), or both where it doesn't tell them apart
  (`system`); your project's (memory files, skills, agents, and what is added for the agent to go by); what you said, what it said, or both
  where that isn't told apart (`talk`); what its steps brought in (files, commands, the web, other tools); and what is left of turns that were
  summed up. detail says more, for a tooltip.
*/
export type ContextSource = { name: string; tokens: number; group: "prompt" | "setup" | "system" | "project" | "you" | "answers" | "talk" | "files" | "runs" | "web" | "tools" | "summary"; detail?: string };

/** What fills a session's context: how much and of how much as its tool counts it, the parts, and where it compacts. */
export type ContextUse = {
  used: number;
  max: number;
  parts: ContextPart[];
  /** What's in it, source by source: as the tool says (Claude Code), or worked out by Liner Code (`worked`) for one that gives only the total. */
  sources?: ContextSource[];
  worked?: true;
  /** Where the tool compacts older turns by itself, and whether it does. */
  compactAt?: number;
  autoCompact?: boolean;
  /** Tool descriptions kept out of the window until they're used. */
  deferred?: number;
};

/**
  "Auto-compact at" for the model a session is on: what is picked (none is Auto), where Auto is when that is known, and what can be
  picked, each with where the tool would really compact (`from`): with that much in the context already, it would at once.
  `unfit`: the pick is from when the model held more, so its tool isn't told it. `waits`: an open session goes on as it was until what it
  left running in the background has ended.
*/
export type CompactPick = { at?: number; unfit?: true; waits?: true; auto?: { at: number; from: number }; choices: { at: number; from: number }[] };

/** What a session says of itself from the engine: where a session runs, and what fills its context. */
export type SessionInfo = {
  machine: string;
  project: string;
  /** The folder the agent works in: the project, or the session's worktree. */
  path: string;
  worktree: boolean;
  branch?: string;
  /** The tool (its name and id) and the model the writer runs on. */
  tool: string;
  provider: ProviderId;
  model: string;
  access: Access;
  /** A session is open in the tool, so the context is what it says now. */
  live: boolean;
  /** From the tool now, by part (`measured`), or the last turn's total. None before the first turn. */
  context?: ContextUse & { measured: boolean };
  /** The tool compacts on request: the Compact button sends it `/compact`. */
  compact: boolean;
  /** Where its tool can be told to compact by itself. Unset for one that can't be told, or while how much its model holds isn't known. */
  compactPick?: CompactPick;
};

/** A change this many lines or under (added and removed together) is small: the Reviewer lets it through unless `reviewSmall`. */
export const SMALL_CHANGE = 6;

/** A change the Reviewer lets through: a few lines, or only docs. From `git diff --numstat` ("3\t1\tsrc/a.ts" a line; "-" for a binary). */
export function smallChange(numstat: string) {
  const files = numstat.split("\n").filter(Boolean).map((l) => l.split("\t"));
  if (!files.length) return true;
  const docs = files.every((f) => /\.(md|mdx|txt|rst|adoc)$/i.test(f[2] ?? "") || /^docs\//.test(f[2] ?? ""));
  const lines = files.reduce((n, f) => n + (f[0] === "-" ? Infinity : Number(f[0]) + Number(f[1])), 0);
  return docs || lines <= SMALL_CHANGE;
}

/** The update settings as they stand. Liner Code updates itself; the tools are yours, so it only says when one has something new until you choose Automatically. */
export const updateModes = (s: Pick<Settings, "updateApp" | "updateTools">): { app: UpdateMode; tools: UpdateMode } => ({ app: s.updateApp ?? "auto", tools: s.updateTools ?? "notify" });

/** Liner Code against its latest release on GitHub. */
export type AppUpdate = {
  current: string;
  /** "owner/name", where releases come from. None: this copy has no release feed. */
  repo?: string;
  latest?: string;
  /** The release's notes (Markdown) and its page. */
  notes?: string;
  url?: string;
  publishedAt?: number;
  state: "idle" | "current" | "available" | "downloading" | "ready" | "failed";
  /** 0–1 while it downloads, and the download's size in bytes. */
  progress?: number;
  size?: number;
  /**
    Whether this copy can put a new one in its own place: "install"; "source" runs from the repo
    (pull and build instead); "readonly" sits in a folder you can't write to; "translocated" runs
    from where macOS put a downloaded app that wasn't moved to Applications; "manual" is a packaged
    app that can't swap itself yet (Windows), so the new one comes from the release page.
  */
  can: "install" | "source" | "readonly" | "translocated" | "manual";
  error?: string;
  /** "failed" because this version downloaded but couldn't take this copy's place: it comes from the release page, by hand. */
  stuck?: boolean;
  /** "failed" because the downloaded copy didn't check out when it was looked at again (at launch, or by the shell right before the swap): it was removed, and downloads again. */
  refused?: boolean;
};

/** One agent tool, or Liner Code's own Liner Code Cli: what's here, what's out, and how its update is going. */
export type ToolUpdate = {
  id: BuiltinProvider | typeof LINER_CLI_PROVIDER;
  label: string;
  current?: string;
  latest?: string;
  /** The tool's own updater, as Liner Code runs it ("claude update"). Empty for one it can't update, and for Liner Code Cli, which it fetches itself. */
  command: string;
  /** waiting: asked for, until the sessions working on it finish (`busy` of them). */
  state: "current" | "available" | "waiting" | "updating" | "updated" | "failed";
  busy?: number;
  /** After an update: the version it came from. */
  from?: string;
  error?: string;
  at?: number;
  /** While updating: how far, 0 to 1, when the updater says (a percentage, or "12 MB / 40 MB"). */
  progress?: number;
  /** While updating: the last line the updater printed, like "Downloading 2.1.312". */
  step?: string;
};

/**
  The icons a release's notes may name (whats-new.json), by their names in the app's own set (docs/brand/icons/svg). A copy reads the notes
  of releases newer than itself, so one added here is known only from the next version on: until then those notes come from the release's text.
*/
export const NOTE_ICONS = ["add-on", "agents", "app-window", "archive", "bell", "book", "bot", "branch", "browser", "build", "calendar", "camera", "changes", "chat", "clock", "cloud", "code", "compass", "design", "download", "edit", "effort", "fast-forward", "files", "folder", "idea", "inbox", "key", "keyboard", "laptop", "layers", "library", "lightning", "link", "list", "lock", "memory", "notes", "open-link", "package", "phone", "play", "plug", "processor", "pull-request", "question", "refresh", "reviewer", "search", "server", "settings", "shapes", "share", "shield-check", "sidebar", "sliders", "sparkle", "split-view", "star", "team", "terminal", "timeline", "undo", "upload", "usage", "vault", "verified", "wand", "windows", "workflow", "wrench"] as const;
export type NoteIcon = (typeof NOTE_ICONS)[number];

/** What a release brings, in a few words (engine/src/release-notes.ts): its own files' where it carries them, else made from its text, which names no icons. */
export type ReleaseNotes = {
  version: string;
  /** The release's day and its page. */
  at?: number;
  url?: string;
  /** One sentence for the card. Empty for a release whose text says nothing. */
  line: string;
  /** Four at most. `words` can be empty where the title says it all. */
  points: { icon?: NoteIcon; title: string; words: string }[];
  /** It has a picture, asked for apart (updates.picture). */
  picture?: true;
};

/** One release's notes, and what is on either side of it. */
export type NotesView = {
  notes?: ReleaseNotes;
  /** The version before it; true while no list of releases was read, so whether there is one is found out on the press. */
  older?: string | true;
  newer?: string;
  /** Why what was asked for isn't here: updates are off, so nothing is asked; nothing answered; or there is no such release. `notes`, if any, are then the ones to stay on. */
  missing?: "off" | "offline" | "none";
};

export type Updates = {
  checkedAt?: number;
  checking: boolean;
  app: AppUpdate;
  tools: ToolUpdate[];
  /** What you put away, by "app" or tool id: the version, so a newer one shows again. */
  dismissed: Record<string, string>;
  /** Notes neither read nor put away: of a Liner Code that is out, or of this one after it updated. Kept by the engine, so every window and the next start agree. */
  unread?: { version: string; line: string; picture?: true };
};

/** "mod+shift+b" for "surface.browser"; `when` narrows where it works ("session", "composer && !review"). */
export type KeyBinding = { key: string; command: string; when?: string };

/** A project's command with a run button; `key` runs it from the keyboard in a session ("mod+shift+1"). */
export type ProjectScript = { id: string; name: string; command: string; onWorktree?: boolean; key?: string };
export type SidebarGroup = { id: string; name: string };

/** Carry on shows (Home's cards, the Folders menu's row, the look for past sessions) unless it was turned off in Settings. */
export const carryOnOn = (s: Pick<Settings, "carryOn">): boolean => s.carryOn !== false;

/* Routines: work that runs on its own. Models read and report; code in the engine decides. */
/**
  Routines are switched off (2026-11-10) while the owner thinks of what replaces them: no schedule,
  webhook or GitHub watch fires, Run now and Test answer that they're off, and the app offers them
  nowhere. Saved routines and past runs stay on disk as they are. True brings all of it back.
*/
export const ROUTINES_ON: boolean = false;

/**
  Group chats of bots (bots.ts BotGroup), behind one switch as Routines are. False: the app offers them nowhere, every
  `botGroups.*` press answers that they're off, no bot gets a `group_` tool, and nothing of a saved group goes on by itself (no
  carry-on after a restart, no work, ask, seat or wake). Saved groups, their chats and seats stay on disk as they are, and the work
  they did stays under Sessions, where it can still be landed. True brings all of it back. The engine reads it once, as it makes
  its bots (bots.ts Bots.groupsOn), so a test can run either way.
*/
export const GROUPS_ON: boolean = false;

/**
  Sessions that go on on a server of the person's and come back (engine/src/trips.ts): switched off, the whole of it, by hand too.
  While it is off the app shows nothing of it, no session goes and no server takes one; a trip that was under way still comes home.
*/
export const TRIPS_ON: boolean = false;
/** Whether it is on in this process: LINER_TRIPS=1 turns it on without a build, and a server set up by an app that has it on has it on too. */
export const tripsSwitch = (env: { LINER_TRIPS?: string }): boolean => TRIPS_ON || env.LINER_TRIPS === "1";
/** What a call of it says while it is off. */
export const TRIPS_OFF = "Going on on a server isn't part of this version of Liner Code.";

/** The name of the folder for sessions with no project of their own (project.scratch). It was "Scratch" before. */
export const NO_PROJECT = "No project";
export type Trigger =
  | { kind: "schedule"; every: "hour" | "day" | "weekday" | "week"; at?: string; day?: number }
  | { kind: "github"; event: "pr.opened" | "issue.opened"; outside?: boolean }
  | { kind: "webhook"; secret: string }
  | { kind: "manual" };
export type GateRule = { kind: "checks" } | { kind: "reviewer" } | { kind: "maxLines"; n: number } | { kind: "paths"; deny: string[] } | { kind: "knownAuthor" };
export type RoutineStep =
  | { kind: "ai"; role: "read" | "work" | "audit"; agent: string; prompt: string }
  | { kind: "gate"; rules: GateRule[] }
  | { kind: "action"; action: "merge" | "comment" | "label" | "close" | "inbox" | "notify"; arg?: string; when: "pass" | "fail" | "always" };
export type Routine = {
  id: string;
  name: string;
  on: boolean;
  projectId: string;
  trigger: Trigger;
  steps: RoutineStep[];
  /** Each run starts its own session, or adds a turn to one session. */
  runsGo: "own" | "one";
  threadId?: string;
  /** Pause after this many failures in a row (0: never). */
  pauseAfter: number;
  /** Most merges a day, and most tokens a run. */
  limits: { mergesPerDay: number; tokensPerRun: number };
  failures: number;
  lastRun?: number;
  nextRun?: number;
  createdAt: number;
};
export type RunStep = { label: string; detail?: string; model?: string; status: "running" | "done" | "failed" | "skipped"; seconds?: number; at: number };
export type RoutineRun = {
  id: string;
  routineId: string;
  at: number;
  /** What started it, in words: "Oskar opened #140", "Mondays at 9:00". */
  cause: string;
  status: "running" | "merged" | "handed" | "done" | "failed";
  outcome?: string;
  steps: RunStep[];
  threadId?: string;
  /** The pull request or issue it was about. */
  subject?: { kind: "pr" | "issue"; number: number; title: string; author?: string; url?: string };
  rules?: { label: string; ok: boolean; detail?: string }[];
  seconds?: number;
  tokens?: number;
  /** A test: it reads, audits and checks the gate, then says what it would have done. */
  test?: boolean;
};

/* Surfaces beside a session. */
export type PrInfo = {
  number: number;
  title: string;
  url: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  isDraft: boolean;
  head: string;
  base: string;
  additions: number;
  deletions: number;
  author?: string;
  mergeable?: string;
  reviewDecision?: string;
  commits: { sha: string; title: string }[];
  checks: { name: string; state: "pass" | "fail" | "pending" | "skipped"; detail?: string }[];
  reviews: { author: string; state: string; at?: string }[];
  requested: string[];
  threadId?: string;
};

/**
  How a session's pull request's checks stand, as its row says it: running while any hasn't ended, else failed (how many) or passed.
  While running, `since` is when Liner first read them running (keptSince), so the minute's watch follows them for two hours and no more.
*/
export type PrChecks = { state: "running" | "passed" | "failed"; failed?: number; since?: number };
/**
  A pull request's checks as one fact: running while any is still pending, else failed with how many failed, else passed;
  nothing when it has none (a skipped check neither passes nor fails it). The PR card's checks (PrInfo) and the watch's read
  of gh both come through here, so the row never disagrees with the card.
*/
export function prChecksOf(checks: Pick<PrInfo["checks"][number], "state">[]): PrChecks | undefined {
  const counted = checks.filter((c) => c.state !== "skipped");
  if (!counted.length) return undefined;
  if (counted.some((c) => c.state === "pending")) return { state: "running" };
  const failed = counted.filter((c) => c.state === "fail").length;
  return failed ? { state: "failed", failed } : { state: "passed" };
}
/**
  What a session that follows its pull request `pr` was told of it (engine/src/pr-follow.ts), kept so a restart tells nothing twice.
  `head`: the commit last read. `failed`: the failures told on it; `failedAt`: when one was first seen while other checks still ran.
  `passed`, `clash`: every check has passed, and it no longer merges. `seen`, `seenIds`: the newest comment's time, and the comments of
  that very moment. `fixes`, `talks`: turns in a row that tried to fix it, and that only answered comments. `turn`: the last turn it
  started, so a Stop of that one ends the following.
*/
export type PrFollow = { pr: number; head?: string; failed?: string[]; failedAt?: number; passed?: true; clash?: true; seen: number; seenIds?: string[]; fixes?: number; talks?: number; turn?: number };
/** Whether a session can follow its pull request: it has an open one, runs on this computer, and may change files (Read only fixes nothing). */
export const canFollow = (t: Pick<Thread, "pr" | "access" | "archived" | "remote" | "lives" | "bot" | "sideOf" | "security" | "imported">) =>
  t.pr?.state === "OPEN" && t.access !== "read" && !t.archived && !t.remote && !t.lives && t.bot === undefined && !t.sideOf && (!t.security || t.security.kind === "fix") && !t.imported;
/** Whether two readings of the checks say the same, so an unchanged one isn't saved again. */
export const sameChecks = (a?: PrChecks, b?: PrChecks) => a?.state === b?.state && a?.failed === b?.failed;
/** A new reading of the checks with when they were first read running carried over from the saved one, else now; nothing kept once they end. */
export const keptSince = (saved: PrChecks | undefined, read: PrChecks | undefined, now = Date.now()): PrChecks | undefined => (read?.state === "running" ? { ...read, since: saved?.state === "running" && saved.since ? saved.since : now } : read);
/**
  Words from outside as one line of at most `max` characters: a terminal's escapes, new lines, control characters and the marks that turn
  text round or show as nothing are out of it (the joiner inside an emoji stays). "" when nothing is left.
*/
export const plainLine = (text: string, max = 200): string =>
  [...text.slice(0, max * 20).replace(/\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_])/g, " ").replace(/(?:(?!\u200d)[\s\p{Cc}\p{Cf}\p{Cs}])+/gu, " ").trim()].slice(0, max).join("").trimEnd();
/** A pull request's title as a session keeps it (plainLine); undefined when there is none. */
export const prTitle = (title: unknown): string | undefined => (typeof title === "string" ? plainLine(title) || undefined : undefined);
/** What a pull request card draws: your commits over the base, what reached the base since, and where they clash. */
export type PrPicture = {
  branch: string;
  base: string;
  ahead: number;
  behind: number;
  branchCommits: { sha: string; title: string }[];
  baseCommits: { sha: string; title: string; who: string; when: string }[];
  /** One pair of lines per clash: the base's and yours, numbered in your file. */
  conflicts: { id: string; file: string; line: number; base: string; yours: string }[];
  diff: { add: number; del: number };
};
export type Device = { udid: string; name: string; runtime: string; state: string };

/**
  `worked`: set on a session's own turn (not the Reviewer's or a sidekick's), in seconds, the time it waited on you left out: what a turn's ETA is worked out from (Thread.eta).
  `turn`: the session's turn the record is for (a turn's own record). `late`: a count that came after that turn had ended and its record was written
  (OpenCode's for a stopped turn): more of the same turn, added to its record by what reads them, never a turn of its own. With no
  `turn`, what a compaction beside the chat used (Thread.compacting): counted, and no turn.
  `during`: on a sidekick's record, the session's turn its brief was part of; it is no turn of its own, so it has no `turn`.
  `first`: how long the first word of a session's own turn, or of a brief, took, in ms. `writing` and `wrote`: the seconds it spent writing, from the
  words its tool streamed with short gaps between them (WRITING_GAP_MS), and about how many tokens came in that time, for its speed (speedOf).
*/
export type UsageRecord = { at: number; threadId: string; projectId: string; agent: string; provider: ProviderId; model: string; inputTokens: number; outputTokens: number; cacheReadTokens: number; costUsd: number; seconds: number; worked?: number; turn?: number; late?: true; during?: number; first?: number; writing?: number; wrote?: number };

/**
  A gap between two streamed words longer than this is the tool doing something else (running a step, waiting): it isn't writing time.
  Tokens written are counted from the streamed words at CHARS_PER_TOKEN, since a tool's output count also holds what it never streams
  (the input of its steps, thinking it keeps to itself), which would make a turn that writes a file look a hundred times faster.
*/
export const WRITING_GAP_MS = 2000;
export const CHARS_PER_TOKEN = 4;
/** Less writing than this says too little to time. */
export const WRITING_MIN_S = 1;
/**
  How fast a turn wrote, in tokens a second: over the time it was writing when its tool streams its words, else over the whole turn
  (`whole`: a tool that sends its answer at the end, or too short an answer to time, so the time its steps ran is in it).
*/
export function speedOf(r: Pick<UsageRecord, "outputTokens" | "seconds" | "worked" | "writing" | "wrote">): { tps: number; whole?: true } | undefined {
  if (r.writing !== undefined && r.writing >= WRITING_MIN_S && r.wrote) return { tps: r.wrote / r.writing };
  const s = r.worked ?? r.seconds;
  if (r.outputTokens > 0 && s >= WRITING_MIN_S) return { tps: r.outputTokens / s, whole: true };
  return undefined;
}
/** Several turns' speed together: their writing over their time, or over their whole turns when none of them streamed. */
export function speedOver(rs: Pick<UsageRecord, "outputTokens" | "seconds" | "worked" | "writing" | "wrote">[]): { tps: number; whole?: true; turns: number } | undefined {
  const timed = rs.filter((r) => r.writing !== undefined && r.writing >= WRITING_MIN_S && r.wrote);
  if (timed.length) return { tps: timed.reduce((n, r) => n + r.wrote!, 0) / timed.reduce((n, r) => n + r.writing!, 0), turns: timed.length };
  const whole = rs.filter((r) => r.outputTokens > 0 && (r.worked ?? r.seconds) >= WRITING_MIN_S);
  if (!whole.length) return undefined;
  return { tps: whole.reduce((n, r) => n + r.outputTokens, 0) / whole.reduce((n, r) => n + (r.worked ?? r.seconds), 0), whole: true, turns: whole.length };
}
/** The figure the line under the box says: the sidekick's while it is the one writing, or alone has written, else the lead's. */
export const speedShown = (s: NonNullable<Thread["speed"]>): { tps: number; live?: true; whole?: true } => (s.sidekick && (s.sidekick.live || !s.tps) ? s.sidekick : s);
/** Turns a model needs on record before its usual speed means anything. */
export const USUAL_MIN_TURNS = 3;
/** Faster or slower than usual by more than this share; in between is its usual. */
export const USUAL_BAND = 0.15;
export function speedVerdict(tps: number, usual: number | undefined): "faster" | "usual" | "slower" | undefined {
  if (!usual || !(tps > 0)) return undefined;
  return tps > usual * (1 + USUAL_BAND) ? "faster" : tps < usual * (1 - USUAL_BAND) ? "slower" : "usual";
}
/**
  What the speed's pop-up says (usage.speed): the turn the session's figure is of (Thread.speed; not a later one with nothing to time) and how fast it was, the model's usual on this Mac
  over the last 7 days (other turns than this one, `undefined` with fewer than USUAL_MIN_TURNS), this session's own, and every model you
  used in those days side by side. `sidekick`: a pair's sidekick in that same turn, all its briefs together, with its own usual and its own
  figure over the session. A `whole` figure was counted over whole turns: its tool sends its words only at the end, or wrote too little to time.
*/
export type SpeedInsight = {
  sidekick?: { provider: ProviderId; model: string; tps?: number; whole?: true; first?: number; seconds: number; outputTokens: number; briefs: number; usual?: number; session?: { tps: number; whole?: true } };
  last?: { turn: number; provider: ProviderId; model: string; tps?: number; whole?: true; first?: number; seconds: number; outputTokens: number; wholeTps?: number };
  usual?: number;
  session?: { tps: number; whole?: true };
  models: { provider: ProviderId; model: string; tps: number; whole?: true; turns: number }[];
};
/** Which sessions Regenerate titles names: those whose name says little, or every one you haven't named yourself. */
export type TitlesWhich = "unclear" | "all";
/**
  A run of Regenerate titles: `done` of `of` sessions looked at, `id` the one being named now, `renamed` how many have another name for it.
  `failed`: it ended by itself after three in a row that no model could name, and `why` is what the last one said.
*/
export type TitlesRun = { which: TitlesWhich; state: "running" | "done" | "stopped" | "failed"; done: number; of: number; renamed: number; id?: string; why?: string };
/**
  What the card of Regenerate titles says (titles.look): how many sessions each choice would name, and the model that reads them (`by`; unset
  when each is read by its own). `demo`: there are sessions to name, and only the Demo to read them. `run`: the one under way. `back`: how many
  old names the last run took can still be put back, when it began, and whether Liner Code closed in the middle of it.
*/
export type TitlesLook = { unclear: number; all: number; by?: string; demo?: true; run?: TitlesRun; back?: { names: number; at: number; cut?: true } };
/** What one model used on one day. */
export type DayModelUse = { provider: ProviderId; model: string; costUsd: number; tokens: number };
/** Who gave a model its turns: the record's `agent`, every agent of a team as "swarm", and the bot (`bot`, its id) when it was one's own work. */
export type ModelUser = { agent: string; bot?: string; turns: number };
/**
  Tokens and cost over some days, for the Usage page and the pop-ups that read its totals. `days` has every day of the period, each with its
  use by model, and those add up to the day as the days do to the totals. `priciest` is the turn that cost the most, or with no cost
  reported the one with the most tokens: whose it was (the record's `agent`) and its session's name, when that session is still here.
  `paid` is the turns that said a cost alone, with what they cost and used: a tool on a plan says none, and its turns have no part in a
  turn's average cost. `byModel` has a row for a model in each tool it ran in, with who gave it its turns.
*/
export type UsageSummary = {
  from: number;
  to: number;
  totals: { costUsd: number; tokens: number; turns: number; cacheShare: number; perTurn: number; paid: { turns: number; costUsd: number; tokens: number }; priciest?: { costUsd: number; tokens: number; agent: string; title?: string } };
  days: { day: string; costUsd: number; tokens: number; turns: number; models: DayModelUse[] }[];
  byAgent: { agent: string; costUsd: number; tokens: number; turns: number }[];
  byModel: { model: string; provider: ProviderId; tokens: number; cacheShare: number; costUsd: number; turns: number; by: ModelUser[] }[];
};
/**
  A pair's use, by model, from its session's usage records: `tokens` as the Usage page counts them
  (input and output, cache reads in), `tokenShare` and `costShare` each model's part of the session's (0 to 1). `costShare` is from the
  cost each tool reported when every model listed reported some, else an estimate from list prices
  (`estimated`), and left out for a model with neither. `briefs`: how many the lead sent, how many
  ended done and stayed the sidekick's, and how many it took back (AgentRun.tookBack).
*/
export type PairShare = {
  models: { ref: string; role: "lead" | "sidekick"; tokens: number; costUsd: number; costShare?: number; tokenShare: number }[];
  estimated: boolean;
  briefs: { sent: number; kept: number; tookBack: number };
};

/** A slash command the tool (or Liner Code) understands, and a skill it can use. */
export type CommandInfo = { name: string; description: string; hint?: string; source: "tool" | "liner" };
export type SkillInfo = { name: string; description: string; path?: string };
/** One commit as a list shows it: its short sha, its subject, when, and its added and removed lines. */
export type GitCommit = { sha: string; subject: string; at: number; added?: number; removed?: number };
/** One of a plan's usage windows: which it is (the 5-hour one, the week, the month), how long it runs, how much is used. */
export type LimitWindow = { label: string; usedPercent: number; resetsAt?: number; kind?: "session" | "weekly" | "monthly"; minutes?: number };
/**
  A tool's plan windows, as the tool (or the API behind it) reports them. `models`: the windows
  count only for its models whose id starts so ("opencode-go": OpenCode Go's, not OpenCode Zen's).
*/
export type ToolLimits = { provider: ProviderId; label: string; plan?: string; windows: LimitWindow[]; detail?: string; at: number; models?: string };
export type FoundRepo = { path: string; name: string; branch?: string; lastCommitAt?: number; added: boolean; /** The project it already is here (`added`), whatever way that one's path was spelled. */ projectId?: string; remote?: string };
/** A repository on GitHub you can reach, and the project it already is here, if any. `path`: its clone on this Mac, a project or one projects.scan finds. */
export type GitHubRepo = { fullName: string; description?: string; private: boolean; url: string; pushedAt?: number; projectId?: string; path?: string };

export type Snapshot = {
  version: string;
  /** The number of the last event the engine sent when this was taken (EngineEvent's `seq`). */
  seq?: number;
  /** Which API keys are set (by provider), never the keys themselves. */
  keys: string[];
  home: string;
  /** The system the engine runs on (process.platform): whether two paths that differ in case alone are one folder is its disk's to say, not the window's. */
  platform?: string;
  /**
    Set when this engine is a server's (LINER_SERVER, contracts/src/servers.ts): the window that sees it says so, and Land pushes
    the work's branch instead of landing in a folder of the person's. `name` is the server's hostname.
  */
  server?: { name: string; zone: string };
  projects: Project[];
  threads: Thread[];
  agents: AgentProfile[];
  providers: ProviderInfo[];
  settings: Settings;
  groups: SidebarGroup[];
  routines: Routine[];
  runs: RoutineRun[];
  updates: Updates;
  /** Each tool's plan windows, as last asked. */
  limits?: ToolLimits[];
  /** Your add-ons, and whether this run started without them (Settings › Add-ons, Start without add-ons). */
  addons?: AddonInfo[];
  addonsOff?: boolean;
  /** Your bots, the deleted ones' names and faces included (Bot.retired), and the work they were asked for. */
  bots?: Bot[];
  botTasks?: BotTask[];
  /** Your folders in the Bots list, in your order, each with its bots in your order (BotFolder). */
  botFolders?: BotFolder[];
  /** Group chats of 1 to 6 bots and maybe a helper, the ended ones included (BotGroup.ended). */
  botGroups?: BotGroup[];
  /** Asks between bots in groups (BotAsk), the newest 200 kept. */
  botAsks?: BotAsk[];
  /** Plans bots made in their own chats, and what went between bots there since you last wrote (BotPlan, BotTalk). */
  botPlans?: BotPlan[];
  botTalks?: BotTalk[];
  /** Bots' routines, their waits, and the log of their wakes (contracts/src/wakes.ts), the newest WAKE_RUNS_MAX runs kept. */
  botRoutines?: BotRoutine[];
  botWaits?: BotWait[];
  wakeRuns?: WakeRun[];
  /** All bots paused (bot-safety.ts), and what a bot waits for that another has. */
  botsPause?: BotsPause;
  botHolds?: BotHold[];
  /** The apps bots may use, through the person's own Composio account (apps.ts). */
  apps?: AppsStatus;
  /** The computers of the bots here: whether they have any, and those that are awake (desk.ts). */
  desks?: DesksStatus;
  /** Sessions on their way to a server of the person's, there, or back, and how the ones before went (contracts/src/trips.ts). */
  trips?: Trip[];
  tripStrays?: TripStray[];
  /** Whether the feature is switched on here (tripsSwitch). */
  tripsOn?: true;
};

/** Engine → app, over the event stream. */
export type EngineEvent =
  | { type: "hello"; snapshot: Snapshot }
  | { type: "project"; project: Project }
  | { type: "project.removed"; id: string }
  | ImportsEvent
  | { type: "thread"; thread: Thread }
  /** A session deleted for good, or a side chat let go; an archived session comes as "thread". */
  | { type: "thread.removed"; id: string }
  | { type: "item"; threadId: string; item: Item }
  | { type: "delta"; threadId: string; itemId: string; text: string }
  /** A thread's whole timeline, after a rewind took turns off it. */
  | { type: "timeline"; threadId: string; items: Item[] }
  | { type: "agents"; agents: AgentProfile[] }
  | { type: "providers"; providers: ProviderInfo[] }
  /** Dynamic slash commands advertised by an active ACP agent via available_commands_update. */
  | { type: "commands"; provider: ProviderId; commands: CommandInfo[] }
  | { type: "settings"; settings: Settings }
  | { type: "notify"; threadId: string; title: string; body: string; kind: "waiting" | "done" | "error" }
  | { type: "keys"; keys: string[] }
  | { type: "groups"; groups: SidebarGroup[] }
  | { type: "routine"; routine: Routine }
  | { type: "routine.removed"; id: string }
  | { type: "run"; run: RoutineRun }
  /** `at`: how many characters the terminal had printed before this, so a Terminal that attached can skip what its backlog already held. */
  | { type: "term"; id: string; data: string; at?: number }
  | { type: "term.exit"; id: string; code: number }
  | { type: "devlog"; udid: string; lines: string[] }
  /** A launch.json server in `root` started, became ready, stopped or ended: Browsers list theirs again. */
  | { type: "launch"; root: string }
  /** Vault changed (contracts/src/vault.ts): the page asks for it again. Carries nothing. */
  | { type: "vault" }
  /** Regenerate titles moved on: another session is being named, or the run ended. */
  | { type: "titles"; run: TitlesRun }
  /** Something in the Library came, changed, was opened or went: the page and the sidebar's count read the list again. */
  | { type: "library" }
  | { type: "settled"; threadId: string; reason: string }
  | { type: "updates"; updates: Updates }
  /** Every tool's plan windows, after one was asked again (a turn on it ended, you pressed Look again). */
  | { type: "limits"; tools: ToolLimits[] }
  /** An agent uses the session's Browser; the app answers with agent.browser.reply. */
  | { type: "agent.browser"; id: string; threadId: string; op: AgentBrowserOp; args: Record<string, unknown> }
  /** A design's file changed on disk (the agent is editing it): a Design surface showing it draws it again. */
  | { type: "design.changed"; threadId: string; design: string; at: number }
  /** An add-on was added, switched, moved to another version, removed or restored. */
  | { type: "addons"; addons: AddonInfo[]; off: boolean }
  /** A piece of a model's answer to an app (liner.ai.ask with onText), for the window to pass to its frame. */
  | { type: "panel.ai"; call: string; text: string }
  /** Liner Design: a design file of a folder changed (a frame, when `frame`), by you in the editor or by an agent. The canvas draws it again, keeping the selection by data-l. */
  | { type: "canvas.changed"; cwd: string; file: string; frame?: string; by: "you" | "agent"; threadId?: string; at: number; /** The frame file's revision now (FrameRev), when it names a frame whose file is there. */ rev?: string; /** While watched: true when the design file itself went (its folder or design.json removed on disk), false when it came back; once per change, never with `frame`. */ gone?: boolean }
  /** An agent is writing a frame (on), or stopped (off): its outline and tag go on the frame, lead and sidekick each in their colour. */
  | ({ type: "canvas.presence" } & DesignPresence)
  /** A picture the picture model is making: `done` of `count`, for the pictures.make call `call`; `error` when it failed. */
  | { type: "pictures.progress"; threadId: string; call: string; done: number; count: number; at: number; error?: string }
  /** Liner Security: its findings, scans, free checks, a threat model or its project list changed (in `projectId`, when one): the face asks again. */
  | { type: "security.changed"; what: SecurityChange[]; projectId?: string; at: number }
  /** Liner Security: a scan moved on (started, asks, read an area, found, finished): its record as it is now. */
  | { type: "security.scan"; scan: ScanRecord }
  /** Liner Swarm: a session's message board, roster, plan or RAM pool changed. */
  | { type: "swarm.changed"; threadId: string; snapshot: SwarmSnapshot }
  /** Settings › Environments: a computer paired, renamed, heard from, changed or forgotten. The whole list as it is now. */
  | { type: "computers"; computers: Computer[] }
  /** A bot was made, changed, paused or deleted (Bot.retired); one deleted with no work left to name comes as bot.removed. */
  | { type: "bot"; bot: Bot }
  | { type: "bot.removed"; id: string }
  | { type: "bot.task"; task: BotTask }
  /** Your folders in the Bots list changed: the whole list as it is now, in your order. */
  | { type: "bot.folders"; folders: BotFolder[] }
  /** A group chat was made, changed, held, ended or brought back. */
  | { type: "bot.group"; group: BotGroup }
  | { type: "bot.group.removed"; id: string }
  | { type: "bot.ask"; ask: BotAsk }
  /** A plan in a bot's own chat was made, changed, started or ended; how the messages between bots from its chat stand changed. */
  | { type: "bot.plan"; plan: BotPlan }
  | { type: "bot.talk"; talk: BotTalk }
  /** A bot's routine was added, changed, run or stopped; removed ones come as bot.routine.removed. */
  | { type: "bot.routine"; routine: BotRoutine }
  | { type: "bot.routine.removed"; id: string }
  | { type: "bot.wait"; wait: BotWait }
  /** The Mac's servers and how their tunnels stand (contracts/src/servers.ts), whenever either changes. */
  | { type: "servers"; servers: BotServer[]; links: Record<string, ServerLink> }
  /** A run of adding or updating a server moved on a step. */
  | { type: "server.run"; run: ServerRun }
  /** The Instabox account, the computers made there and the run that makes one (instabox.ts). Not on a server. */
  | InstaboxEvent
  | AlwaysOnEvent
  /** A move between the Mac and a server, saved before each step. */
  | { type: "server.move"; move: MoveState }
  /** The backups on this Mac of bots that live on a server, whole, as any of it changes. */
  | { type: "server.backups"; backups: BotBackup[] }
  /** A session's trip to a server or back moved on, saved before each step. */
  | { type: "trip"; trip: Trip }
  | { type: "trip.strays"; strays: TripStray[] }
  | { type: "wake.run"; run: WakeRun }
  /** Every bot was paused, or resumed (null); and what bots wait for now, the whole list. */
  | { type: "bots.pause"; pause: BotsPause | null }
  | { type: "bots.holds"; holds: BotHold[] }
  /** Liner MCP: an app asks first, or signs in, and waits for you (AppAsk.tsx); or that ended. */
  | McpEvent
  | AppsEvent
  | DesksEvent;

/**
  `shot` isn't the Browser's: the app draws a page of this Mac out of sight and answers with its picture (a design's, for its agent).
  `form`, `fill` and `shown` are for Liner Code alone, never an agent's: which sign-in form the page has, filling it, and all the page
  shows, looked through before a picture of it is taken (engine/src/vault-login.ts).
*/
export type AgentBrowserOp = "open" | "read" | "click" | "type" | "press" | "screenshot" | "shot" | "form" | "fill" | "shown";

/** A terminal of a session's Terminal surface; `exited` once its shell has ended (it stays until its tab is closed). */
export type TermInfo = { id: string; title: string; cwd: string; at: number; command?: string; exited?: number };

/** A server listening on this Mac, as the Browser sees it. */
export type LocalServer = { port: number; process: string; url: string; owner: "session" | "project" | null; web: boolean };

/**
  A dev server of the session folder's .claude/launch.json (Claude Code's file, in its format),
  which the engine runs for the Browser. `port` is the entry's; `at` the port it runs on, or last
  ran on (another, when the entry's was taken). `ended` says why it isn't running; `asleep`, that
  it stopped while no one looked and starts again when a session in its folder is opened.
  `changed`: launch.json's entry isn't what it runs now. `problem`: an entry that can't run here.
  `ask`: what a press of Run or Restart would run, when nobody has said yes to it in this folder as
  the file says it now. In launch.start's and launch.restart's answer it means nothing ran: show it
  and run it only on a yes, by sending `ask.key` back as `allow`.
*/
export type LaunchServer = {
  name: string;
  port: number;
  at?: number;
  status: "stopped" | "starting" | "running";
  startedAt?: number;
  ended?: { reason: string; at: number; failed?: boolean; tail?: string[] };
  asleep?: boolean;
  changed?: boolean;
  problem?: string;
  ask?: LaunchAsk;
};
/**
  A launch.json entry as it would run, for you to see before it does: its command line, folder,
  environment (as written in the file, values and all) and port. `risky` names the variables that
  change what runs (NODE_OPTIONS, PATH, DYLD_*…), which make it high risk. `key` stands for exactly
  this: a yes trusts the entry as shown, and any change to the command, folder, environment or port
  asks again.
*/
export type LaunchAsk = { key: string; command: string; cwd: string; env: Record<string, string>; port: number; risk: Risk; risky?: string[] };

/**
  Check my tools (Settings › Agent tools, engine/src/doctor.ts): is each tool there, does it work, and does it still do what Liner
  Code tells it. Tier 1 is free and instant (found, version, sign-in, model list, Liner Code's tools). Tier 2 is free and takes
  a few seconds: the real tool is pointed at a test model inside the engine and asked to write a file and run a command at Read
  only and at Ask first. Tier 3 costs one short message per tool (two for an API endpoint), on your plan or key.
*/
export type CheckTier = 1 | 2 | 3;
/** passed; failed, with one plain sentence on what to do; skipped: not checked, with why. */
export type CheckState = "passed" | "failed" | "skipped";
/** One check's last result. `at`: when it ran. `seconds`: how long its tier took for this tool. */
export type ToolCheck = { id: string; label: string; tier: CheckTier; state: CheckState; detail?: string; at: number; seconds?: number };
/** A tool's row: every check that has run on it, in the order the checks are listed. `kind` says what sort of tool it is. */
export type ToolCheckRow = { tool: ProviderId; label: string; kind: "tool" | "account" | "agent" | "endpoint" | "demo"; checks: ToolCheck[] };

/** App → engine. Each method's params and result. */
export type Rpc = {
  "state.get": [Record<string, never>, Snapshot];
  "providers.refresh": [Record<string, never>, ProviderInfo[]];
  /** The ACP registry's agents (kept for a day), marked with what's runnable here and what you added. */
  "acp.registry": [{ force?: boolean }, { agents: RegistryAgent[]; at: number; error?: string }];
  /** Adds an agent from the registry (a binary one is downloaded and checked first), or a command of your own. */
  "acp.add": [{ registryId: string } | { label: string; command: string }, AddedAgent];
  "acp.remove": [{ id: string }, Settings];
  /** Liner Code's own Liner Code Cli (LINER_CLI_PROVIDER), fetched or taken off this computer: the tools as they are then. Throws where it couldn't be fetched, or doesn't run here. */
  "linerCli.install": [Record<string, never>, ProviderInfo[]];
  "linerCli.remove": [Record<string, never>, ProviderInfo[]];
  /** The app's answer to an agent.browser event. */
  "agent.browser.reply": [{ id: string; ok: boolean; value?: unknown; error?: string }, null];
  "project.add": [{ path: string; agent?: string }, Project];
  "project.update": [{ id: string; name?: string; agent?: string; setup?: string; scripts?: ProjectScript[]; cleanup?: ProjectCleanup; cleanupRules?: CleanupRules; /** true: off Recents from now (Project.offRecents); false: back at once. */ offRecents?: boolean }, Project];
  /** A project's package.json script names, read without git (Settings › Projects suggests `npm run` from them). */
  "project.npmScripts": [{ projectId: string }, string[]];
  /** The project's branches and worktrees, for starting a session from one. */
  "git.branches": [{ projectId: string }, { current?: string; base?: string; branches: { name: string; lastCommitAt?: number; sha?: string }[]; worktrees: { path: string; branch?: string; threadId?: string; sha?: string }[]; npmScripts: string[] }];
  /** Removes worktrees whose sessions are archived or gone. */
  /** `dry`: only count what a clean-up would take and keep, touching nothing, so Settings' confirm can name it. */
  /** `bytes`: what they took on disk, asked for with `sizes`, since measuring a large one takes a while. `only`: these and no others, the ones the person was asked about. */
  "worktrees.clean": [{ projectId?: string; dry?: boolean; sizes?: boolean; only?: string[] }, { removed: number; kept: number; bytes?: number; paths?: { path: string; bytes: number }[]; reasons?: { path: string; reason: string }[] }];
  "project.remove": [{ id: string }, null];
  /** A project whose folder moved or is gone, pointed at its folder again; its sessions stay. */
  "project.relocate": [{ id: string; path: string }, Project];
  /** Maintenance: the last clean-up, what is running, the Mac's load and this week's failures. */
  "maintenance.get": [Record<string, never>, { last: CleanupReport | null; running: RunningProcess[]; load: MachineLoad; failures: MaintenanceFailure[] }];
  /** Clean up now by the rules that are on; `dry` only says what it would remove and keep. */
  "maintenance.clean": [{ dry?: boolean }, CleanupReport];
  /** What Liner Code keeps for sessions takes on disk now, and what one press would free: by the rules that are on, and the worktrees of sessions put away. Measured when asked, so it can take seconds. */
  "maintenance.room": [Record<string, never>, StorageRoom];
  /** Stop one process from What's running (only one Liner started for an agent tool). */
  "maintenance.stop": [{ pid: number }, { ok: boolean }];
  /** The Mac's load alone, without what runs (no `ps`): what the app asks every couple of minutes to say when something is short. */
  "machine.load": [Record<string, never>, MachineLoad];
  /** The desktop shell's word on the Mac, as it changes: locked, on battery (Settings.background reads it). */
  "maintenance.power": [{ locked?: boolean; battery?: boolean }, null];
  /** A session moved to another project: its history comes with it; a worktree of its own stays where it is. */
  "thread.move": [{ id: string; projectId: string }, Thread];
  /** `asIs`: `base` is another session's work, so nothing of the project runs in the copy as it is made: no setup command, setup hook or changed submodule. */
  "thread.create": [{ asIs?: true; projectId: string; agent?: string; sidekick?: string; swarm?: SwarmConfig; review?: boolean; title?: string; forkOf?: string; /** When forking from an earlier turn, copy only items up to and including this turn. */ forkTurn?: number; id?: string; access?: Access; effort?: Effort; /** The level to go back to when Fusion goes off (Thread.effortAlone). */ effortAlone?: Effort; /** The tool Fast is turned on for (Thread.fast). */ fast?: string; model?: string; worktree?: boolean; base?: string; inWorktree?: string; mode?: SessionMode; /** Begun from a design (Thread.design); in a design project it defaults to the project's design file. */ design?: { file: string }; tuning?: PairTuning; /** The level of the pair's sidekick alone (Thread.sidekickEffort). */ sidekickEffort?: Effort; /** Liner Security's tag (Thread.security): a scan is made at Read only whatever `access` says. */ security?: SecurityTag }, Thread];
  "thread.update": [{ /** Kept on this Mac while it sleeps; null lets it go again. */ staysHere?: true | null; id: string; title?: string; /** null takes it away. */ icon?: SessionIconPick | null; archived?: boolean; access?: Access; model?: string | null; effort?: Effort; /** The level to go back to when Fusion goes off (Thread.effortAlone). */ effortAlone?: Effort | null; /** The tool to turn Fast on for in this session (Thread.fast); null turns it off. */ fast?: string | null; agent?: string; sidekick?: string | null; swarm?: SwarmConfig | null; connectionsOff?: string[] | null; review?: boolean | null; pinned?: boolean; snoozedUntil?: number | null; done?: boolean; unread?: boolean; group?: string | null; wake?: { kind: "checks" | "reply"; pr: number } | null; /** Whether the agent follows its pull request (Thread.follow). */ follow?: boolean; /** null clears the session's own. */ tuning?: PairTuning | null; /** The level of the pair's sidekick alone (Thread.sidekickEffort); null puts it back to its tool's own. */ sidekickEffort?: Effort | null; /** Per-session spend cap override in USD (null clears it). */ spendLimit?: number | null; toolPreset?: "standard" | "lean" | null; sidekickContext?: "isolated" | "fork" | null }, Thread];
  /** A new name from what was said in the session, by the quick model. `kept`: the one it has already fits. `yours`: you renamed it meanwhile, and that stands. */
  "thread.retitle": [{ id: string }, { title: string; state: "renamed" | "kept" | "yours" }];
  "titles.look": [{}, TitlesLook];
  /** Names them one after another, the newest first, and answers as it starts: how it goes comes as "titles" events. One run at a time: asked again, the one under way. */
  "titles.regenerate": [{ which: TitlesWhich }, TitlesRun];
  "titles.stop": [{}, null];
  /** Puts back the names the last run took, or with `id` the one thread.retitle took, but for a session renamed since. */
  "titles.undo": [{ id?: string }, { undone: number }];
  "thread.items": [{ id: string }, Item[]];
  /**
    A thread's timeline, with the number of the last event sent when it was read: events for it with
    a higher number came after it.
  */
  "thread.load": [{ id: string }, { items: Item[]; seq: number }];
  /** One call's whole output, for a row that was sent only its end (outputCut). */
  "thread.output": [{ threadId: string; itemId: string }, { output?: string }];
  /** Agents outside Liner Code: whether they may in, and the commands that add its MCP server to Claude Code and Codex. */
  "outside.info": [Record<string, never>, { on: boolean; claude: string; codex: string }];
  /**
    Liner MCP (engine/src/mcp-http.ts): its state for Settings; the cards waiting (an app asking first, an app signing in);
    a key for a new app (shown once); an app's level, revoked; your answer on a card (`trust`: it asks no more); your answer
    on a sign-in, at a level; the tunnel tried again.
  */
  "mcp.status": [Record<string, never>, McpStatus];
  "mcp.cards": [Record<string, never>, { asks: McpAsk[]; signIns: McpSignIn[] }];
  "mcp.addApp": [{ kind: McpAppKind; level: McpLevel; name?: string }, McpNewKey];
  "mcp.setLevel": [{ id: string; level: McpLevel }, McpApp];
  "mcp.revoke": [{ id: string }, null];
  "mcp.decide": [{ id: string; allow: boolean; trust?: boolean }, null];
  "mcp.signIn": [{ id: string; allow: boolean; level?: McpLevel }, null];
  "mcp.retry": [Record<string, never>, McpStatus];
  "mcp.checkAgain": [Record<string, never>, McpStatus];
  "mcp.halt": [Record<string, never>, McpStatus];
  /** A terminal agent you turned away, let in again; and a sign-in expected for the next 15 minutes (Add an app, an app that signs in itself). */
  "mcp.unblock": [{ id: string }, null];
  /** An app's name in Settings, changed (Another app 2 → Home Assistant). */
  "mcp.rename": [{ id: string; name: string }, McpApp];
  "mcp.expectSignIn": [{ kind: McpAppKind }, null];
  /**
    Settings › Environments (contracts/src/computers.ts): the computers that report here; a pairing code and the message for the bot
    (refused while Liner MCP's listener is off); what one may use, changed (sent to it as a config command); one forgotten (its
    key stops working at once and its mirrored sessions go).
  */
  "computers.list": [Record<string, never>, Computer[]];
  "computers.pair": [{ name?: string }, ComputerPairing];
  "computers.update": [{ id: string; name?: string; endpoints?: string[]; botAnswers?: boolean; keepKeys?: boolean; access?: Access; opencodeGo?: boolean; linerCli?: boolean }, Computer];
  /** Where the OpenCode Go key a computer would get comes from now (computers.ts goKey): asked as the page opens and after keys or settings change. */
  "computers.goSource": [Record<string, never>, GoKeySource];
  "computers.forget": [{ id: string }, null];
  /**
    A server of the person's own added with its address, username and password (contracts/src/vps.ts; engine/src/vps/). `look` asks what answers
    at an address and sends it nothing; `start` is the person's yes to its fingerprint, with the password, or without one for a server that was
    given `line` in its provider's console. `run` reads how it stands (a few times a second), `again` goes on from where it stopped, `cancel` stops it.
    `safer` turns password sign-in off there and puts the updates in; `done` is the press on Done, `bots` the tick that the bots go to live there.
    The password is in `start` and `again` alone, and in no answer. A problem of `look` is answered, never thrown.
  */
  "vps.look": [{ address: string; user: string }, VpsLook | { problem: VpsProblem }];
  "vps.line": [Record<string, never>, { line: string }];
  "vps.start": [{ lookId: string; password?: string }, { runId: string }];
  "vps.again": [{ runId: string; password?: string }, { runId: string }];
  "vps.run": [{ runId: string }, VpsRun];
  "vps.cancel": [{ runId: string }, null];
  "vps.safer": [{ runId: string }, null];
  "vps.done": [{ runId: string; bots: boolean }, null];
  /**
    Environments added over SSH (contracts/src/computers.ts SshRun; engine/src/ssh-env.ts). `hosts` lists the person's SSH
    config. `add` starts a run for a host and answers at once with its id; `run` reads how it stands (the dialog asks a few
    times a second); `cancel` stops one. `add` again with `fetchNode` carries on a run that stopped for want of Node, fetching
    Node into Liner Code's own folder there. `links` says how each SSH environment's tunnel stands, by computer id.
  */
  "environments.hosts": [Record<string, never>, SshHost[]];
  "environments.add": [{ target: string; fetchNode?: boolean }, { runId: string }];
  "environments.run": [{ runId: string }, SshRun];
  "environments.cancel": [{ runId: string }, null];
  "environments.links": [Record<string, never>, Record<string, SshLink>];
  /**
    A session of the person's own started on one of their environments from Home (the place chip): its mirror shows at once
    and the computer starts it from the project's git origin (cloned there), or a folder of the project's name without one.
    Nothing runs on this Mac. Words only: files picked on this Mac don't travel.
  */
  "environments.start": [{ computerId: string; projectId: string; text: string; /** What was attached to it (ComputerFacts.asks). */ files?: { name: string; data: string }[]; /** The model it runs on there, one of EnvTools' refs; none: that computer's first. */ agent?: string; /** How hard it thinks there, one of that model's levels (ToolModel). */ effort?: string }, Thread];
  /** By computer id, what a session there can run on, and what it runs on when none is picked (EnvTools). Every paired computer is in it. */
  "environments.agents": [Record<string, never>, Record<string, EnvTools>];
  /** Puts this Mac's Liner Code on an environment it reaches over SSH, and starts it again there: a run like add's, read with environments.run. Refused while a session works there. */
  "environments.update": [{ computerId: string }, { runId: string }];
  /** What agents remember about a project (memory_add), oldest first; add, and forget by place. */
  "memory.list": [{ projectId: string }, string[]];
  "memory.add": [{ projectId: string; fact: string }, string[]];
  "memory.forget": [{ projectId: string; fact: string }, string[]];
  /** Reads or writes the project's inspectable plain-text MEMORY.md file. */
  "memory.file.read": [{ projectId: string }, { exists: boolean; text: string; path: string }];
  "memory.file.write": [{ projectId: string; text: string }, { exists: boolean; text: string; path: string }];
  /** Manually distills concise session notes into the project's MEMORY.md file. */
  "memory.distill": [{ threadId: string }, { added: number; path: string; text: string }];
  /** A project's earlier sessions, searched: your messages and the agents' answers. `archived`: only its archived ones (Settings › Archive). */
  "sessions.search": [{ projectId: string; query: string; archived?: boolean }, { threadId: string; title: string; at: number; who: "you" | "agent"; snippet: string }[]];
  /**
    The person's search over everything (⌘K, engine/src/search.ts). Messages: one hit a session, in every open session and bot's
    chat. Files: by name and path, in your own projects. `more`: not all was read yet, so asked again it may hold more.
  */
  "search.messages": [{ query: string; limit?: number }, { hits: MessageHit[]; more?: true }];
  "search.files": [{ query: string; limit?: number }, { hits: FileHit[]; more?: true }];
  /** A limited session carries on with another tool's model (`model`, else the one its limit card offers). */
  "thread.carryOn": [{ id: string; model?: string }, null];
  /** After an overload, the same model goes on where it stopped (Runtime.tryAgain). */
  "thread.tryAgain": [{ id: string }, null];
  /** With no internet, as the app sees it: what waits in this session goes all the same, for a tool that answers from this computer without Liner Code knowing. */
  "thread.sendAnyway": [{ id: string }, null];
  /** The app's word on whether this computer has internet (navigator.onLine): said as it changes, and again while there is none. No request is made to find out. */
  "net.online": [{ online: boolean }, null];
  /** The languages speech is written down in, on this computer (voice.ts): asked again while one is on its way. */
  "voice.state": [{}, VoiceState];
  /** Downloads a pack, once; a second one asked for takes the first's place. Answers as it starts. */
  "voice.get": [{ pack: string }, VoiceState];
  "voice.cancel": [{}, VoiceState];
  "voice.remove": [{ pack: string }, VoiceState];
  "thread.send": [{ id: string; text: string; /** To a session on another computer alone: the model it goes on with from this message (EnvTools.switches). */ agent?: string; /** To such a session alone too: the level it thinks at from this message, "" for its model's own default (ToolModel). */ effort?: string; files?: { name: string; data: string }[]; mode?: "queue" | "steer"; anchor?: { file: string; line: number; endLine?: number }; /** Sent from Liner Design: the design file (its slug) and what is selected, for the turn's "## Design" note (lean.ts designNote). */ design?: { file: string; sel?: DesignSelection }; /** What the person reads of it (UserShown): kept on the item, never sent to the agent. */ shown?: UserShown; /** This message only, on this model of the session's own tool ("<provider>:<model>"): the prompt check's "Use <fast model>". With an effort too, it runs at that. */ once?: string | OnceRun; /** To a bot's chat, with @ in a session's box or on the New session page: where you wrote it, told to the bot beside your words. */ about?: { threadId?: string; projectId?: string }; /** In a bot's own chat: the id of the message there it answers. The engine reads and quotes its words itself, and refuses an id that isn't in the chat; a card with one question that still asks takes the words as its answer, with what is ticked on it. */ reply?: string }, null];
  /** Puts one of the reactions (reactions.ts isReaction) on a message of a bot's own chat, or takes it off (`on`: false). Starts no turn: the bot hears of it with the person's next message, once. */
  "thread.react": [{ id: string; itemId: string; emoji: string; on: boolean }, null];
  /** You started writing in a session: its tool opens ahead of the message (Runtime.warm). Answers at once. */
  "thread.warm": [{ id: string }, null];
  /**
    You started writing on Home: the session thread.create would make from these same fields opens its tool ahead, under `id`,
    which thread.create is then given (Runtime.warmNew). Sent again with the same id when a choice changes. Answers at once.
  */
  "thread.warmNew": [Rpc["thread.create"][0] & { id: string; /** Models picked to compare: a comparison makes its own sessions (compare.start), so nothing opens. */ compare?: boolean }, null];
  /** The draft thread.warmNew opened a session for went away (cleared, or Home left without starting it): that session closes. */
  "thread.unwarmNew": [{ id: string }, null];
  "thread.queue": [{ id: string; queue: QueuedMessage[] }, Thread];
  /** Rewinds to just before a message you sent: the turns from there come off, and with `files`, so do their changes. */
  "thread.rewind": [{ threadId: string; itemId: string; files: boolean; force?: boolean }, { turn: number; files: number; /** Claude's memory notes from the removed turns, put back or deleted. */ memory?: number }];
  /** `kept`: why the session's worktree stayed (another session works there, or it holds changes), to say so. */
  "thread.remove": [{ id: string }, { kept?: string } | null];
  /** The session's side chat, started now if it has none; `fresh` starts it again from where the session is. */
  "thread.side": [{ id: string; fresh?: boolean }, Thread];
  /** `app`: an app outside Liner Code stopped it (Liner MCP's liner_stop), not you, so its turn is news (Thread.stopped). */
  "thread.stop": [{ id: string; app?: boolean }, null];
  /**
    Compacts the conversation beside the chat (Thread.compacting), for the message box's Compact now once the cache expired: as
    /compact does it, with no message, turn or notification. Asked again while it goes it does nothing. `stop` ends it, and never a turn.
  */
  "thread.compact": [{ id: string; stop?: true }, null];
  /** Stops one agent a model sent off (`item`: its row), leaving the turn running. False when the tool can't stop it alone. */
  "thread.stopAgent": [{ id: string; item: string }, boolean];
  /**
    The whole conversation of one agent a model sent off (`item`: its row), from `from` on: nothing at first, then the `next` of the last
    answer. Asked only while someone has it open. Null when its tool can't show it, or no longer has it.
  */
  "thread.agentChat": [{ id: string; item: string; from?: number }, AgentChat | null];
  /** A word for one agent at work, read at its next step without stopping it. False when it couldn't take it (it had ended). */
  "thread.steerAgent": [{ id: string; item: string; text: string }, boolean];
  /** `scope`, for an add-on's install card: every project, or only the session's. */
  /** `always: true` is `grant: "rule"`. `grant: "turn"` lets this turn's ordinary asks go ahead until it ends. */
  "approval.answer": [{ threadId: string; itemId: string; allow: boolean; reason?: string; always?: boolean; grant?: GrantKind | "turn"; scope?: "all" | "project" }, null];
  /** What this session no longer asks about: its grants, and whether this turn goes ahead without asking. */
  "approval.rules": [{ threadId: string }, { grants: ApprovalGrant[]; turn: boolean }];
  /** Takes one grant back (`kind: "turn"` clears the turn's). */
  "approval.forget": [{ threadId: string; kind: GrantKind | "turn"; label: string }, null];
  /** Switches an add-on on or off, moves it to a kept version, removes it (it stays on disk) or restores it. `bots: null`: one that came with a bot is for every session from now on. */
  "addons.update": [{ id: string; enabled?: boolean; version?: number; removed?: boolean; project?: string | null; /** Whose work alone gets it: bots' ids, or ALL_BOTS. Null: every session. */ bots?: string[] | null }, AddonInfo[]];
  /** A connection you add by hand: its manifest, checked as an agent's would be. Its keys go to the keychain first, as on the card. */
  "addons.add": [{ manifest: string; project?: string }, AddonInfo[]];
  /** A panel's files to draw: one in use (or a kept `version`), or the draft on a card that's up (`threadId`, `itemId`), for its preview. */
  /**
    A panel's files for its frame. A ported DeepSeek Harness plugin also gets `dsh`: its slot, its
    host config, and with a Node half, where the frame reaches it (`base`, a path of the engine's
    made for this run) or why it couldn't start (`error`).
  */
  "addons.files": [{ id: string; version?: number } | { threadId: string; itemId: string }, { id: string; name: string; place: PanelPlace; entry: string; access: PanelAccess; files: Record<string, string>; version?: number; dsh?: DshFrame }];
  /**
    A panel's bridge call, passed on by the window for the frame that made it: the panel by id, the
    session it's beside (none on a page), or the card it's a preview on. The engine answers only
    what that panel's access allows.
  */
  "panel.call": [{ addon: string; threadId?: string; preview?: string; method: string; args?: unknown; apiVersion?: number }, unknown];
  /** Stops a model's answer to an app (its frame closed): `call` is the one the window gave its ai.ask. */
  "panel.cancel": [{ call: string }, null];
  /**
    An answer on a "Make it an app" card: Create (where to add it, or in your own words), Not now,
    Cancel while it's being made, and once added Keep, Undo (it's removed, its files kept) or Restore.
  */
  "offer.answer": [{ threadId: string; itemId: string; act: "create" | "dismiss" | "cancel" | "keep" | "undo" | "restore"; place?: PanelPlace; custom?: string }, null];
  /**
    An add-on someone else made, from a GitHub address (cloned, shallow, into a staging folder), a
    folder on this Mac, or a DeepSeek Harness plugin on npm ("dsh-media-desk", "npm i …"): checked as
    an agent's draft is, and shown on the same card. Nothing is added until addons.adopt;
    addons.drop lets it go.
  */
  "addons.source": [{ source: string }, { token: string; from: string; ask: AddonAsk }];
  "addons.adopt": [{ token: string }, AddonInfo[]];
  "addons.drop": [{ token: string }, null];
  /** Your add-ons as they are now, read again (the Add-ons page's refresh). */
  "addons.list": [Record<string, never>, AddonInfo[]];
  /** An add-on's manifest as kept (the version in use unless `version`), and its folder. */
  "addons.read": [{ id: string; version?: number }, { manifest: string; dir: string }];
  /**
    Start without add-ons: none from now on. With `next` (the app is about to open again) the next
    start has none either, and the one after brings them back; without, they're back at the next start.
  */
  "addons.off": [{ next?: boolean }, null];
  "question.answer": [{ threadId: string; itemId: string; answers?: Record<string, string> }, null];
  /** The answers so far to a question card that still asks (several questions, paged), kept on the item as `partial`: they survive a reload. Nothing goes to the agent until question.answer. */
  "question.partial": [{ threadId: string; itemId: string; answers: Record<string, string> }, null];
  "proposal.answer": [{ threadId: string; itemId: string; approve: boolean; note?: string; plan?: string }, null];
  /**
    A checkpoint's diff, by its item id; or one of three of its own: `all`, every turn of the session, from before the first
    to the folder as it is now; `branch`, what a pull request from this branch would carry, from where it left the main
    branch; `worktree`, what is changed and not committed, against the last commit (git's empty tree before the first one),
    none for a side chat or a Liner Security session that only reads. `files` stops at the first 60; `total` is how many changed.
  */
  "checkpoint.diff": [{ threadId: string; itemId: string }, { files: FileDiff[]; total: number; note?: string /* as git.status's */ }];
  /** Undoes a turn's changes. Refused when a file it changed was changed again after it, unless `force`. */
  "checkpoint.revert": [{ threadId: string; itemId: string; force?: boolean }, Item];
  /** Commits the session's open changes, or only `paths` of them. */
  "git.commit": [{ threadId: string; message?: string; paths?: string[] }, { sha: string; files: number }];
  /** Pushes the session's branch to origin, setting its upstream. */
  "git.push": [{ threadId: string }, { branch: string; remote: string }];
  /**
    What a push would send: the commits its remote hasn't got (before the first push, all since the
    base), newest first; the commit the branch left the base at (main, master, or the remote's
    HEAD); how many commits ahead of the base it is; how many the push carries in all (`commits` stops
    at thirty); and whether the branch has an upstream yet (without one, the push publishes it).
  */
  "git.outgoing": [{ threadId: string }, { branch: string; remote: string | null; commits: GitCommit[]; base?: GitCommit & { branch: string }; ahead: number; outgoing: number; published: boolean }];
  /** Switches the session's checkout to a branch, or to a new one made from where it is. */
  "git.switch": [{ threadId: string; branch: string; create?: boolean }, { branch: string }];
  /** The editors and terminals on this Mac that can open a folder, by bundle id. */
  "apps.editors": [Record<string, never>, { id: string; name: string; kind: "editor" | "terminal" }[]];
  /** What Liner Code needs from the Mac itself: Git (snapshots, undo, worktrees) and Python (the Terminal's pty). */
  "system.check": [Record<string, never>, SystemCheck];
  /** Opens a folder in one of them. */
  "apps.open": [{ path: string; app: string }, null];
  /** Pictures for behind the session: the landscapes this Mac keeps, and whether you've added one of your own. */
  "background.list": [Record<string, never>, { pictures: { id: string; name: string }[]; own: boolean }];
  /** One picture as a JPEG (base64), by id: "apple:<name>" or "own"; `dark` picks a dynamic wallpaper's night side. */
  "background.image": [{ id: string; dark?: boolean }, { data: string; type: string } | null];
  /** Keeps an image of your own (base64), made a JPEG. */
  "background.save": [{ data: string; name: string }, null];
  "background.remove": [Record<string, never>, null];
  /** The dots behind Home: whether a picture of their own is kept, and the AI pictures models from Settings › Agent tools (no url, no key). */
  "wallpaper.info": [Record<string, never>, { picture: boolean; models: { id: string; name: string }[] }];
  /** The dots' picture as a JPEG (base64), or null when there isn't one. */
  "wallpaper.image": [Record<string, never>, { data: string; type: string } | null];
  /** Keeps a picture of your own (base64) for the dots, made a JPEG; separate from the session background's own image. */
  "wallpaper.save": [{ data: string; name: string }, null];
  "wallpaper.remove": [Record<string, never>, null];
  /** One landscape picture from the words, by the AI pictures model (`model`, else the first), kept as the dots' picture. */
  "wallpaper.draw": [{ prompt: string; model?: string }, { model: string; ms: number; cost?: number }];
  /** A commit message written from the changes still to commit and what you asked for. */
  "git.message": [{ threadId: string }, { message: string; by: string }];
  /** A pull request title and description, from the branch's changes and the session. */
  "pr.draft": [{ threadId: string }, { title: string; body: string; by: string }];
  /** A question about a session's case on the Desk, answered by a quick model from the session and the case (`context`); the session itself carries on undisturbed. */
  /** Stops the commit message, PR draft or Desk answer being written for a session (its card closed): that call fails with WRITER_CANCELLED, which is no error to show. */
  "writer.cancel": [{ threadId: string; kind: "message" | "draft" }, null];
  /** The Session surface: where a session runs, and what fills its context. */
  "thread.info": [{ id: string }, SessionInfo];
  /** Where the tool of a session's model compacts by itself from now on, in every session on that model (Settings.compactAt); null is Auto. Only what thread.info offers. */
  "thread.compactAt": [{ id: string; at: number | null }, SessionInfo];
  /** A pair's use, by model, and how its briefs went: the crew chip's list. */
  "thread.shares": [{ id: string }, PairShare];
  /** The session as Markdown (or JSON), saved in Downloads or at a custom path; where it went. */
  /** `copy`: its words come back in the answer (`text`) and no file is saved. */
  "thread.export": [{ id: string; format?: "md" | "json"; copy?: true }, { path: string; text?: string }];
  /** Past Claude Code, Codex, OpenCode and Hermes sessions in the project's folder, newest first. */
  /** The newest of them across your code projects (`limit`, 6 by default), each with its project: Claude Code's folders and Codex's sessions read once for them all. */
  "sessions.recent": [{ limit?: number; each?: boolean }, RecentSession[]];
  /** Brings one in as a session here: its timeline, and its own id, so the next turn carries it on. */
  "sessions.import": [{ projectId: string; tool: ImportableSession["tool"]; id: string }, Thread];
  /** A project's rules for agents, as its CLAUDE.md and AGENTS.md say them. */
  "project.rules": [{ id: string }, ProjectRules];
  /** Writes the rules to AGENTS.md and makes CLAUDE.md point to it, so every tool reads the same. */
  "project.rules.save": [{ id: string; text: string }, ProjectRules];
  "projects.scan": [{ roots?: string[] }, FoundRepo[]];
  "project.clone": [{ url: string; into?: string }, Project];
  "github.repos": [Record<string, never>, { gh: "ready" | "missing" | "signed-out"; detail?: string; login?: string; repos: GitHubRepo[] }];
  "usage.summary": [{ days?: number; projectId?: string }, UsageSummary];
  /** Each signed-in plan's windows: how much is used and when it resets. */
  "usage.limits": [{ fresh?: boolean }, { tools: ToolLimits[] }];
  /** How fast a session's last turn wrote, against that model's usual and your other models' (the speed's pop-up). */
  "usage.speed": [{ threadId: string }, SpeedInsight];
  /** What `/` and `$` offer in the composer, for the tool an agent runs on in a project. */
  "agent.commands": [{ projectId: string; agent: string; threadId?: string; /** False from a box that never takes a team (a side chat before its first turn has no thread to say so). */ team?: boolean }, { commands: CommandInfo[]; skills: SkillInfo[] }];
  /** Why the tool's own Auto is off for a model in a project or a session's folder (Claude Code's settings turning auto mode off), read from its settings files; null when nothing says so. */
  "agent.autoOff": [{ projectId: string; model: string; threadId?: string }, { why: string | null }];
  /** The skill.md files an agent can be given: yours (Claude Code's and Codex's skills folders) and, with a project, its own. */
  "skills.list": [{ projectId?: string }, { yours: SkillInfo[]; project: SkillInfo[] }];
  "keys.set": [{ provider: string; key: string | null }, string[]];
  /** Vault (contracts/src/vault.ts): values go in and none comes back. `spot`: where a text holds a known value, by its name. */
  "vault.list": [Record<string, never>, VaultView];
  "vault.add": [{ name: string; value: string; note?: string; projects?: string[]; bots?: string[] | "all"; mine?: boolean; ask?: VaultAskFirst; threadId?: string; ok?: boolean; free?: boolean }, { name: string; view: VaultView }];
  "vault.replace": [{ id: string; value: string }, VaultView];
  "vault.update": [{ id: string; note?: string; projects?: string[]; bots?: string[] | "all"; mine?: boolean; ask?: VaultAskFirst }, VaultView];
  "vault.remove": [{ id: string }, VaultView];
  "vault.answer": [{ threadId: string; itemId: string; how: "save" | "once" | "no"; value?: string; login?: string; user?: string; password?: string }, null];
  /** Logins the Browser fills (contracts vault.ts VaultLogin): what was typed goes in, and no answer has a password in it. */
  "vault.login.add": [{ site: string; user: string; password: string; projects?: string[]; bots?: string[] | "all"; mine?: boolean }, VaultView];
  "vault.login.update": [{ id: string; user?: string; password?: string; projects?: string[]; bots?: string[] | "all"; mine?: boolean }, VaultView];
  "vault.login.remove": [{ id: string }, VaultView];
  "vault.spot": [{ text: string }, { name: string; from: number; to: number }[]];
  "vault.startOver": [Record<string, never>, VaultView];
  /** Checks a voucher with Liner Code's site and, when it's good, turns its model on (VOUCHER); the code is kept as its key. Off with { code: null }. */
  "voucher.redeem": [{ code: string | null }, Settings];
  "machine.info": [Record<string, never>, { name: string; user: string; home: string }];
  "agents.save": [{ agents: AgentProfile[] }, AgentProfile[]];
  "settings.save": [Partial<Settings>, Settings];
  /** The settings as they are before anyone changes one: what Settings compares a switch or a choice with. A setting it leaves out is unset by default. */
  "settings.defaults": [Record<string, never>, Settings];
  /** These settings back to the engine's own defaults, or, with `was`, to what they were (Restore defaults' Undo). Answers what they were just now. Only a place's switches and choices (restore.ts RESTORES): any other name is refused. */
  "settings.restore": [{ keys: Restored[]; was?: RestoredSettings }, RestoredSettings];
  "fs.files": [{ projectId: string; threadId?: string; query?: string; limit?: number; /** The folders too, as the message box's @ offers them. */ folders?: boolean }, { path: string; size: number; /** A folder: its path ends with "/". */ dir?: true }[]];
  "fs.tree": [{ projectId: string; threadId?: string }, TreeEntry[]];
  "fs.read": [{ threadId: string; path: string }, { text: string; size: number; binary: boolean }];
  /** A file's bytes (base64) for the Files preview, an image say: up to 10 MB, only inside the session's folder. */
  "files.raw": [{ threadId: string; path: string }, { data: string; mime: string; size: number }];
  /** A file you attached to a message (base64), for its thumbnail: only from the engine's attachments folder. */
  "attachment.read": [{ path: string }, { data: string; mime: string; size: number }];
  "groups.save": [{ groups: SidebarGroup[] }, SidebarGroup[]];
  "compare.start": [{ projectId: string; text: string; files?: { name: string; data: string }[]; models: string[]; effort?: Effort; access?: Access; /** The tool Fast is turned on for: each of the models it runs Fast on has it (Thread.fast), the others run as usual. */ fast?: string }, Thread[]];
  "compare.keep": [{ threadId: string }, { files: number }];
  "project.scratch": [Record<string, never>, Project];
  "term.open": [{ threadId: string; cols: number; rows: number; command?: string; title?: string }, { id: string; cwd: string }];
  /** A terminal's backlog (`end`: characters printed so far); its live output follows as `term` events. */
  "term.attach": [{ id: string }, { text: string; end: number; cwd: string; exited?: number }];
  /** A session's terminals, which outlive its Terminal surface: the tabs it shows when it comes back. */
  "term.list": [{ threadId: string }, TermInfo[]];
  "term.write": [{ id: string; data: string }, null];
  "term.resize": [{ id: string; cols: number; rows: number }, null];
  /** Forgets a terminal's backlog, so Clear stays cleared when its Terminal comes back. */
  "term.clear": [{ id: string }, null];
  "term.close": [{ id: string }, null];
  "pr.status": [{ threadId: string }, { pr: PrInfo | null; branch?: string; ahead?: number; gh: "ready" | "missing" | "signed-out" | "no-remote"; detail?: string }];
  "pr.create": [{ threadId: string; title: string; body: string; draft: boolean; base?: string; reviewers?: string[]; labels?: string[] }, PrInfo];
  "pr.list": [{ projectId: string }, { prs: PrInfo[]; gh: "ready" | "missing" | "signed-out" | "no-remote"; detail?: string }];
  "pr.merge": [{ projectId: string; number: number; method?: "squash" | "merge" | "rebase"; deleteBranch?: boolean }, null];
  /** The branch against its base, fetched at most once a minute, for the pull request card. */
  "pr.picture": [{ threadId: string }, PrPicture];
  /** Runs the project's tests on this Mac for the PR card `itemId`, asking first as the session's access says. */
  "pr.test": [{ threadId: string; itemId: string }, PrTestResult];
  /** Pull requests and issues across your projects (worklists.ts), and one of each with its detail. */
  "worklists.prs": [WorklistQuery, WorklistResult<PrItem>];
  "worklists.issues": [WorklistQuery, WorklistResult<IssueItem>];
  "worklists.pr": [{ projectId: string; number: number }, PrDetail];
  "worklists.issue": [{ projectId: string; key: string }, IssueItem];
  /**
    Inbox's detail and answer box (worklists.ts): a pull request's checks one by one, the log a failing one left (its last
    lines, "" when gh has none), a pull request's or issue's comments, and posting a comment or a review as you, through gh
    for GitHub and the Linear key for Linear.
  */
  "worklists.checks": [{ projectId: string; number: number }, { checks: PrCheck[] }];
  "worklists.checkLog": [{ projectId: string; number: number; check: string }, { log: string }];
  "worklists.comments": [WorkTarget, WorkComments];
  "worklists.comment": [WorkTarget & { body: string }, null];
  "worklists.review": [{ projectId: string; number: number; event: ReviewEvent; body: string }, null];
  /** Run checks on Instabox: the project's checks that could move there, and the pull request that moves the picked ones, opened as you through gh. */
  "worklists.runners": [{ projectId: string }, RunnerPlan];
  "worklists.moveChecks": [{ projectId: string; picks: RunnerPick[] }, MovedChecks];
  /** Settings › Source control & issues: the tools found on this Mac, and the two keys Liner keeps in the keychain (never returned). */
  "sourcecontrol.scan": [{ force?: boolean }, ScmTool[]];
  "sourcecontrol.setToken": [{ id: ScmTokenId; token: string }, ScmTool];
  "sourcecontrol.clearToken": [{ id: ScmTokenId }, null];
  /**
    The servers listening on this Mac. With a session: whose each is (`session`: its agent or its
    Terminal started it; `project`: it runs in the session's folder), the session's first, and
    which answer with a page (`web`).
  */
  "ports.list": [{ threadId?: string }, LocalServer[]];
  /** Stops a dev server of the session's (never another app's); answers with the ports it stopped. */
  "ports.stop": [{ threadId: string; port: number }, number[]];
  /** The session folder's .claude/launch.json servers, and whether the file is there (`error`: it couldn't be read). */
  "launch.list": [{ threadId: string }, { servers: LaunchServer[]; file: boolean; error?: string }];
  /**
    Runs one (the one that runs already, if it does); answers once it has got past starting up, or
    throws with why it didn't. One nobody has said yes to, or one whose entry changed since, doesn't
    run: the answer carries `ask`, and it runs (and is trusted from then on) only when that ask's
    key comes back as `allow`.
  */
  "launch.start": [{ threadId: string; name: string; allow?: string }, LaunchServer];
  /** Stops one, or (no name) every one in the session's folder; answers with how many stopped. */
  "launch.stop": [{ threadId: string; name?: string }, number];
  /** Stops it and runs the entry as the file says it now: like launch.start, an entry nobody said yes to comes back with `ask`, and the running one is left alone. */
  "launch.restart": [{ threadId: string; name: string; allow?: string }, LaunchServer];
  /** The app shows this session: its folder's servers stay up, and those stopped while no one looked start again. */
  "launch.seen": [{ threadId: string }, null];
  /** A proxy onto a local port, for the Browser surface: the page reports its console and answers picks. */
  "browser.proxy": [{ port: number; /** A session on another computer: the port is that computer's, reached through an SSH line of its own. */ threadId?: string }, { url: string }];
  /** The session folder's own files, served for the Browser (no dev server needed): `path` as asked, in the folder, and its HTML pages. */
  "browser.files": [{ threadId: string; path?: string }, { url: string; path: string; pages: string[] }];
  /**
    The models an API endpoint lists (its /models), to pick from. One you are adding is asked at the address given, with the key given.
    One you have is asked by its `id`: at its own saved address and with its own saved key, which never goes to an address a call names.
  */
  "endpoint.models": [{ id: string } | { url: string; protocol: EndpointProtocol; key?: string }, ListedModel[]];
  /** A session's designs, newest first. */
  "design.list": [{ threadId: string }, DesignInfo[]];
  /** A design's HTML: a kept version, or (no version) its file as it is now, with where it's served for the Design surface. */
  "design.read": [{ threadId: string; design: string; version?: number }, { html: string; path: string; version: number; url: string }];
  /** A page or HTML of yours as a design (a new version of `design`, when given). */
  "design.save": [{ threadId: string; title: string; html: string; design?: string; size?: DesignSize }, Item];
  /** Puts a kept version back in the design's file, as a new version. */
  "design.restore": [{ threadId: string; design: string; version: number }, Item];
  /** You asked the agent to build this version: remembered, so the surface can say when the design moved on since. */
  "design.built": [{ threadId: string; design: string; version: number }, DesignInfo[]];
  /** While a Design surface is open: tell it when a design's file changes. */
  "design.watch": [{ threadId: string; on: boolean }, null];
  /** Liner Design (contracts/src/design.ts). `cwd` is a project's folder or a session's worktree; `file`, a design file's slug in .liner/designs/. */
  "canvas.list": [{ cwd: string; /** A look only (the Code face's small view): nothing adopted, made or kept while listing. */ peek?: boolean }, DesignFileInfo[]];
  /** `base`: where the design's folder is served (the files proxy), for a frame's <base>. */
  "canvas.open": [{ cwd: string; file: string; /** A look only (the Code face's small view): read as it is, nothing adopted, written or marked as heard, and not taken as the one the person has open, which a design tool naming none would draw on. */ peek?: boolean }, { file: DesignFile; base: string; /** Each drawn frame's revision, by id. */ revs: Record<string, string> }];
  /** A new design file; with `size`, it starts with one empty frame of that size. */
  "canvas.create": [{ cwd: string; title: string; size?: DesignSize }, DesignFile];
  "icons.list": [IconLocation, IconSummary[]];
  "icons.read": [IconLocation & { id: string }, IconSource];
  "icons.save": [IconLocation & { previous?: { id: string; rev: string }; set: IconSet }, IconSource];
  "icons.draw": [IconLocation & { model: string; call: string; brief: IconBrief }, IconDrawing[]];
  "icons.stop": [{ call: string }, null];
  "icons.preview": [IconLocation & { frame: string; node?: string; base: string; drawing: IconDrawing; style: IconSet["style"]; size: number }, { html: string; op: FrameOp; layer: string }];
  "canvas.save": [{ cwd: string; file: string; patch: DesignPatch }, DesignFile];
  /** A new frame, never on top of another: `placed` says where it went (FramePlaced). */
  "canvas.frame.add": [{ cwd: string; file: string; frame: NewFrame; html?: string }, DesignFile & { placed: FramePlaced }];
  /** Takes a frame off the canvas into a trash under Liner Code's home (its entry and its HTML), from which canvas.frame.unremove puts it back. */
  "canvas.frame.remove": [{ cwd: string; file: string; frame: string }, DesignFile];
  /** Puts the frame removed last with this id back, with the same id, place and HTML. */
  "canvas.frame.unremove": [{ cwd: string; file: string; frame: string }, DesignFile];
  /** A copy of a frame beside it (or at x, y), with its HTML. */
  "canvas.frame.copy": [{ cwd: string; file: string; frame: string; x?: number; y?: number }, DesignFile];
  /** A frame's HTML, stamped with data-l ids, and its revision (FrameRev). */
  "canvas.frame.read": [{ cwd: string; file: string; frame: string; /** A look only (the Code face's small view): the frame as it is on disk, ids in the returned page only, nothing written or marked as heard. */ peek?: boolean }, { html: string; rev: string }];
  /**
    One element of a drawn frame as its file has it (by data-l, stamped), and the file's revision:
    the source the Code tab shows and edits and ⌘D copies, never the page as its scripts drew it.
    Refused when the file hasn't got that element (a page's script draws it).
  */
  "canvas.frame.node": [{ cwd: string; file: string; frame: string; id: string }, { html: string; rev: string }];
  /**
    The editor writes a frame whole: stamped, and canvas.changed goes out with by "you". With `base`,
    refused when the file's revision isn't that one any more (an error starting "changed:", FRAME_CHANGED).
    `from`: the revision of the bytes it wrote over ("" when there were none); when they weren't what
    the app was last told of, canvas.changed by "agent" went out for them first.
  */
  "canvas.frame.write": [{ cwd: string; file: string; frame: string; html: string; threadId?: string; base?: string }, { at: number; rev: string; from: string }];
  /**
    Changes to a frame's source, all or nothing, each touching only its element's bytes; refused, as
    canvas.frame.write is, when `base` isn't the file's revision. `undo`: the ops that put it back;
    `ids`: the data-l ids of the elements it added; `from`: the revision it started from, as for write.
  */
  "canvas.frame.apply": [{ cwd: string; file: string; frame: string; ops: FrameOp[]; base?: string; threadId?: string }, { at: number; rev: string; from: string; undo: FrameOp[]; ids: string[] }];
  /** While the canvas shows a design file: tell it when its files change. */
  "canvas.watch": [{ cwd: string; file: string; on: boolean; /** A watch that only looks (the Code face's small view), counted apart: alone on a folder it writes nothing and still announces changes. Turn it off with peek too. */ peek?: boolean }, null];
  /** A design file's kept states in a session, a copy per turn. */
  "canvas.versions": [{ threadId: string; file: string }, CanvasVersion[]];
  /** A kept copy as it was, to look at: its index and its drawn frames' HTML by id. By `key` (CanvasVersion.key), else by `turn`. Reads the session's copy only; one never kept is refused. */
  "canvas.version.read": [{ threadId: string; file: string; turn?: number; key?: string }, { file: DesignFile; html: Record<string, string> }];
  /** Puts the design file back as that copy (by `key`, else `turn`) has it, after keeping what's there now as a copy of its own ("before"). */
  "canvas.restore": [{ threadId: string; file: string; turn?: number; key?: string }, DesignFile];
  /** What is selected on the canvas now (null: nothing), for the session's design_selection. */
  "canvas.selection": [{ threadId: string; sel: DesignSelection | null }, null];
  /**
    A new design: with `projectId`, a design file in that project (as canvas.create), returning that
    project; without, a design on its own: a folder of its own in the designs home that is a project
    of kind "design", with its design file of the same slug. No session is made. Title defaults to
    "Untitled design"; "desktop+phone" starts with both frames side by side; slugs never collide.
  */
  "design.new": [{ title?: string; size?: DesignSize | "desktop+phone"; projectId?: string }, { project: Project; file: DesignFile }];
  /** Every project that has design files or designs its Code sessions showed, designs on their own first (always listed, even with none), then the rest; newest first inside each. `code`: what its Code sessions showed that its own folder has no design file of that title for yet (CodeDesignInfo), one per title (the session's that changed it last), newest first; a project with only these is listed too. */
  "design.all": [Record<string, never>, { project: Project; files: DesignFileInfo[]; code?: CodeDesignInfo[] }[]];
  /**
    Build in a project: moves a design on its own (`projectId`, a design project) into a project, an
    existing one or a folder that becomes one as project.add does. Its design files go into the
    target's .liner/designs/ (a slug suffixed on a clash), its sessions become the target's (each
    one's next turn starts from the conversation as text), and the emptied design project goes.
    `file`: its design file as it is in the target now. `moved`: the ids of the sessions that moved.
    `left`: said when the old folder stays because it holds files of its own besides the design.
    Refused with a plain sentence, nothing changed, while a turn runs in it, when the target is a
    design project, or when the move can't complete.
  */
  "design.attach": [{ projectId: string; to: { projectId: string } | { path: string } }, { project: Project; file: DesignFile; moved: string[]; left?: string }];
  /** Renames a design file; for a design on its own the title is the project's name too (its folder keeps its name). */
  "design.rename": [{ projectId: string; file: string; title: string }, { project: Project; file: DesignFile }];
  /**
    Removes a design file. In a project its folder goes to the trash under Liner Code's home (with
    its build copies and picture setting), from which design.unremove puts it back. A design on its
    own goes as project.remove takes a project: the project and its sessions, its folder left on disk.
    Refused while an agent draws in that file.
  */
  "design.remove": [{ projectId: string; file: string }, { ok: true }];
  /** Puts back the design file removed last with this slug in the project, as it was; refused when one of that slug is there again. */
  "design.unremove": [{ projectId: string; file: string }, { project: Project; file: DesignFile }];
  /**
    An untouched design on its own goes whole, its project and its folder: only when no session was
    ever made for it and its folder is exactly as design.new made it (title still "Untitled design").
    Otherwise refused with a plain sentence ("“X” is kept: …"), nothing changed.
  */
  "design.discard": [{ projectId: string }, { ok: true }];
  /** The Library (library.ts), newest first. It answers with what is known so far: `counting` while older sessions are still being read the first time. */
  "library.list": [Record<string, never>, { items: LibraryItem[]; counting?: true }];
  "library.read": [{ id: string }, LibraryContent];
  /** You opened it: it is no longer new until it changes again. */
  "library.seen": [{ id: string }, null];
  /** Runs an app, as the Browser's Run does: an entry nobody said yes to comes back with `ask` (LaunchServer), and `allow` is the yes to it. */
  "library.start": [{ id: string; allow?: string }, LaunchServer];
  "library.stop": [{ id: string }, null];
  /** Keeps an app's picture (a PNG in base64, 1280 by 800), which only the desktop app can take. */
  "library.shot": [{ id: string; png: string }, null];
  /** The still picture kept of a page or a design's frame, and whether to take it again. */
  "library.picture": [{ id: string; part?: string }, LibraryPicture];
  /** Keeps one the desktop app took (a JPEG in base64), with the `at` library.picture gave before it was taken. */
  "library.pictured": [{ id: string; part?: string; jpg: string; at: number }, null];
  /** Opens a file of it in the app this computer has for it (an .html page in the browser). */
  "library.open": [{ id: string }, null];
  /** Sends what to change to the session that made it, or to a new session in its project when that one is gone; answers with which. */
  "library.change": [{ id: string; text: string }, { threadId: string }];
  /** The lean a design file follows (the folder's, without `file`). */
  "lean.read": [{ cwd: string; file?: string }, Lean];
  /** Writes the project's DESIGN.md. */
  /** With `base` (a Lean's `rev`), refused (an error starting FRAME_CHANGED) when the file changed since it was read; nothing written. */
  "lean.write": [{ cwd: string; text: string; base?: string; /** The design file whose lean this is: written where lean.read with it read (Lean.writes). */ file?: string }, Lean];
  /** The design skills there are, each `loaded` or not for `file`. */
  /** With no `cwd` (Design Home, before a design has a folder): only your own skills and the built-in ones, none loaded. */
  "lean.skills": [{ cwd?: string; file?: string }, DesignSkill[]];
  "build.state": [{ cwd: string; file: string }, FrameBuild[]];
  /** Ties a frame to a project file (a path from the folder) as built now. */
  "build.link": [{ cwd: string; file: string; frame: string; path: string }, FrameBuild[]];
  "build.unlink": [{ cwd: string; file: string; frame: string }, FrameBuild[]];
  /** Who makes AI pictures: the endpoints Settings has, then ChatGPT via Codex when Codex is there and signed in. */
  "pictures.models": [Record<string, never>, PictureModel[]];
  /** Asks the picture model for `count` takes (1 when left out, at most 4) into the design's assets/: their paths from the design's folder. With `into`, the first take goes into that element as one undoable step (canvas.frame.apply's answer in `placed`). */
  "pictures.make": [{ threadId: string; /** The asker's own name for this call, which the engine's pictures.progress events carry back (else the engine makes one). */ call?: string; cwd: string; file: string; prompt: string; size: { w: number; h: number }; count?: number; model?: string; /** false: the lean's colours are left out of the ask. */ lean?: boolean; look?: PictureLook; into?: PictureLayer }, PicturesMade];
  /** Every picture in the design's assets/, newest first, and the folder they are in (for Show in Finder). */
  "pictures.list": [{ cwd: string; file: string }, { dir: string; pictures: PictureInfo[] }];
  /** Puts a picture of the design's assets/ (a take, say) into an element of a frame: one undoable step, answered as canvas.frame.apply is. */
  "pictures.place": [{ cwd: string; file: string; frame: string; id: string; path: string; base?: string; threadId?: string }, { at: number; rev: string; from: string; undo: FrameOp[]; ids: string[] }];
  /** A new picture made from one in assets/: cut out, extended, sharpened, recoloured to the lean, or a matching set of `count` (3 when left out). One plain sentence when the maker can't (pictures.models' `can`). */
  "pictures.change": [{ threadId: string; call?: string; cwd: string; file: string; path: string; how: PictureChange; words?: string; count?: number; model?: string; into?: PictureLayer }, PicturesMade];
  /** Stops the pictures.make or pictures.change whose `call` this is (name the call to stop it): Codex ends, an endpoint's request is let go, nothing half-made is kept, and that call rejects with "Stopped: no picture was made." One not running: nothing happens. */
  "pictures.stop": [{ call: string }, null];
  /** A picture file of the person's own into the design's assets/: its path from the design's folder, as pictures.make's. */
  "pictures.add": [PictureAdd, { path: string }];
  "device.list": [Record<string, never>, { devices: Device[]; ready: boolean; detail?: string }];
  "device.boot": [{ udid: string }, null];
  "device.shot": [{ udid: string }, { png: string }];
  "device.appearance": [{ udid: string; mode: "light" | "dark" }, null];
  "device.log": [{ udid: string; filter?: string; on: boolean }, null];
  "routine.save": [{ routine: Omit<Routine, "id" | "createdAt" | "failures"> & { id?: string } }, Routine];
  "routine.remove": [{ id: string }, null];
  "routine.run": [{ id: string }, RoutineRun];
  "routine.test": [{ id: string; number?: number }, RoutineRun];
  "routine.stop": [{ runId: string }, null];
  "git.status": [{ projectId: string; threadId?: string }, { branch?: string; ahead: number; behind: number; changes: FileChange[]; note?: string /* why files here may show as changed without being */ }];
  /** Fetches origin and pulls/rebases the current branch when behind. */
  "git.sync": [{ projectId: string; threadId?: string; rebase?: boolean }, { branch?: string; ahead: number; behind: number; pulled: boolean }];
  /** Lists, pushes, or pops git stashes in the project or session worktree. */
  "git.stash": [{ projectId: string; threadId?: string; action: "list" | "push" | "pop"; message?: string; ref?: string }, { stashes: { ref: string; message: string }[]; output?: string }];
  /** Lists open GitHub pull requests for the project (cached, fails soft to empty when gh is unavailable). */
  "git.prs": [{ projectId: string; query?: string }, { number: number; title: string; branch: string; url: string }[]];
  /** Looks for a new Liner Code and new versions of the agent tools now. */
  "updates.check": [Record<string, never>, Updates];
  /** Downloads the new Liner Code and makes it ready for the shell to put in. */
  "updates.download": [Record<string, never>, Updates];
  /** The shell refused the update waiting, right before the swap, and dropped it: the engine reads why (updates/refused.json) and says so. */
  "updates.refused": [Record<string, never>, Updates];
  /** Runs a tool's own updater (all the tools with one waiting, without `id`), once no session is working on it. */
  "updates.tool": [{ id?: ToolUpdate["id"] }, Updates];
  /** Cancels a queued tool update (all queued tools without `id`) before it starts running. */
  /** Puts an update's notice away until a newer version comes out. */
  "updates.dismiss": [{ key: "app" | ToolUpdate["id"] }, Updates];
  /**
    A release's notes: of `version`, else of the Liner Code that is out, else of this one. `step: "older"` answers with the release before
    `version`. Kept ones are read from disk; else the release feed is asked, and never while updates are off.
  */
  "updates.notes": [{ version?: string; step?: "older" }, NotesView];
  /** A release's picture, once its notes were read; null without one. */
  "updates.picture": [{ version: string }, { mime: "image/png"; data: string } | null];
  /** The notes of this version were opened, or their card put away: neither it nor an earlier one is shown by itself again. */
  "updates.notesSeen": [{ version: string }, Updates];
  /** Runs one tier of Check my tools on one tool, or on every tool without `tool`; answers with the rows it changed. */
  "tools.check": [{ tool?: ProviderId; tier: CheckTier }, ToolCheckRow[]];
  /** Every tool's row as last checked in this run of the engine (results are kept in memory only). */
  "tools.checked": [Record<string, never>, ToolCheckRow[]];
  /**
    The prompt check (engine/src/precheck.ts). `precheck.draft`: the rules that run as you type, no model asked; a session's
    draft by `threadId`, Home's by what it would start with. `precheck.send`: on Send, the one rule that may ask the quick
    model, three seconds at most. Null: nothing to say. `precheck.split`: one session per task, each in a worktree of its own
    from the commit the draft's folder is on (a session's worktree, else the project), with the same tool, model, Fast and access; a
    session's first message keeps the first task for itself. It answers with the sessions made and the tasks `left` unmade
    (and `why`), so a failure partway never starts a task twice.
  */
  "precheck.draft": [{ text: string; threadId?: string; projectId?: string; agent?: string; model?: string; effort?: Effort }, Precheck | null];
  "precheck.send": [{ threadId: string; text: string }, Precheck | null];
  /**
    Liner Security (contracts/src/security.ts; engine/src/security*.ts). Findings are per project, kept under the engine's
    home. `days` is the Overview's period (30 when unset); without `projectId`, every project. A finding id is unique across
    projects. `finding.fix` starts a session in a worktree with the finding as its brief; `finding.ask` a session with it as
    context. `checks.run` runs the free checks now; `bringin.*` import GitHub's alerts (through gh) or a SARIF file (a path
    you picked, or its text). `scan.options` is what Start a scan offers for a project (with the specialist models detected);
    `specialist.look` looks for them again (the CLIs' model lists asked again). `scan.start` with depth "checks" runs only the
    free checks and starts no session.
  */
  "security.overview": [{ days?: number; projectId?: string }, SecurityOverview];
  "security.side": [Record<string, never>, SecuritySide];
  "security.projects": [Record<string, never>, SecurityProject[]];
  "security.project.add": [{ path: string }, SecurityProject];
  "security.findings.list": [{ projectId?: string; state?: FindingState; scan?: string }, SecurityFinding[]];
  "security.finding.dismiss": [{ id: string; reason: DismissReason; note?: string }, SecurityFinding];
  "security.finding.reopen": [{ id: string }, SecurityFinding];
  "security.finding.note": [{ id: string; text: string }, SecurityFinding];
  "security.finding.look": [{ id: string; model?: string }, SecurityFinding];
  "security.finding.fix": [{ id: string; agent?: string; model?: string; effort?: Effort }, Thread];
  "security.finding.ask": [{ id: string; agent?: string; model?: string; text?: string }, Thread];
  "security.bringin.github": [{ projectId: string }, BringInResult];
  "security.bringin.sarif": [{ projectId: string; path?: string; text?: string }, BringInResult];
  "security.model.read": [{ projectId: string }, ThreatModel];
  "security.model.text": [{ projectId: string }, { file: string; exists: boolean; text: string; /** A hash of the text, "" when there is none: the write's `base`. */ rev: string }];
  /** With `base` (the text's `rev`), refused (an error starting FRAME_CHANGED) when the file changed since it was read; nothing written. */
  "security.model.write": [{ projectId: string; text: string; base?: string }, ThreatModel];
  "security.scan.options": [{ projectId: string }, ScanChoices];
  "security.scan.start": [ScanOptions, { scan: ScanRecord; thread?: Thread }];
  "security.scan.stop": [{ id: string }, ScanRecord];
  "security.scans.list": [{ projectId?: string }, ScanRecord[]];
  "security.specialist.look": [Record<string, never>, SpecialistSource[]];
  /**
    Liner Security on a pull request or an issue (engine/src/security-targets.ts): `scanTarget` starts a sealed, read only scan
    of one (`reader`: a model ref or a SpecialistSource id; the person's default when unset); `targetStatus` is each target's
    last scan, keyed by targetKey; `readers` who can scan one in a project (only sealable tools lead a Specialist scan);
    `targetComment` posts a short summary of a finished scan on its pull request or issue (gh), after the person's yes.
  */
  "security.scanTarget": [{ target: import("./security.ts").ScanTarget; reader?: string; /** false: no second look at its end (on unless said). */ look?: boolean; /** A level the reader's model lists (Who checks' Effort); one it doesn't list is dropped, never guessed. */ effort?: Effort }, { scanId: string; threadId: string }];
  "security.targetStatus": [{ targets: import("./security.ts").ScanTarget[] }, Record<string, import("./security.ts").ScanSummary>];
  "security.readers": [{ projectId: string }, import("./security.ts").ScanReaderChoice[]];
  "security.targetComment": [{ scanId: string }, { url?: string }];
  /** Fix them: a session in a worktree of its own on the pull request's branch, with what the scan found open as its brief. */
  "security.targetFix": [{ scanId: string; agent?: string }, Thread];
  "precheck.split": [{ projectId: string; threadId?: string; /** The draft as it is when Split is pressed: its tasks are read again from it (precheck.ts tasksOf). */ text?: string; tasks?: string[]; agent: string; sidekick?: string; model?: string; effort: Effort; /** Of a pair's lead, as in thread.create. */ effortAlone?: Effort; /** The tool Fast is turned on for, as in thread.create. */ fast?: string; access: Access; mode?: SessionMode; tuning?: PairTuning; /** Of a pair's sidekick, as in thread.create. */ sidekickEffort?: Effort; review?: boolean }, { made: Thread[]; left: string[]; why?: string }];
  /** Universal Liner-native Swarm & Teamwork controls. */
  "swarm.get": [{ threadId: string }, SwarmSnapshot | null];
  "swarm.enable": [{ threadId: string; enabled: boolean; mode?: SwarmMode; preset?: SwarmPreset; title?: string; maxActive?: SwarmMax; hibernateSec?: number }, SwarmSnapshot | null];
  "swarm.config": [{ threadId: string; maxActive?: SwarmMax; hibernateSec?: number; stallMonitor?: boolean; title?: string }, SwarmSnapshot];
  "swarm.post": [{ threadId: string; text: string; channel?: string }, SwarmSnapshot];
  "swarm.addWorker": [{ threadId: string; name: string; role?: string; model?: string; workspace?: SwarmWorkspace; mode?: "read" | "write"; channels?: string[]; brief: string; parent?: string; canDelegate?: boolean; n?: number; tasks?: string[]; fork?: string; /** The auditor: runs on the session's own model and effort. */ audit?: boolean; /** With audit: the worker whose work it checks, in that worker's worktree. */ of?: string }, SwarmSnapshot];
  "swarm.swapModel": [{ threadId: string; name: string; model: string; reason?: string }, SwarmSnapshot];
  "swarm.wake": [{ threadId: string; name: string; note?: string }, SwarmSnapshot];
  "swarm.hibernate": [{ threadId: string; name?: string }, SwarmSnapshot];
  "swarm.killWorker": [{ threadId: string; name: string }, SwarmSnapshot];
  /** Bring the team's work together in the session's folder again, after it had to ask the person ("Try again"). */
  "swarm.gather": [{ threadId: string }, SwarmSnapshot];
  "swarm.stopAll": [{ threadId: string }, SwarmSnapshot];
  "swarm.resume": [{ threadId: string }, SwarmSnapshot | null];
  /** Bots (contracts/src/bots.ts). With no job the new bot asks for one in its first message, which is one short turn of its model. */
  "bots.create": [
    {
      /** Left out only for your main bot, which asks you for one. */
      name?: string;
      face: BotFace;
      agent: string;
      effort?: Effort;
      job?: string;
      limit?: BotLimit;
      /** Your main bot, as the first-time page makes it: refused while you have one, and while its tool isn't signed in. */
      main?: boolean;
      /** Whether it speaks first, which is one short turn of its model. Unset: only when it has no job. */
      hello?: boolean;
      /** The role it starts from (contracts/src/bot-roles.ts): its skills come along, and its routine, switched off. */
      role?: string;
    },
    Bot,
  ];
  /** You pressed Wake it up on a bot that hasn't said anything yet: its first turn. Refused once its chat has anything in it. */
  "bots.hello": [{ id: string }, null];
  /** You made this bot your main one: its face turns black and white, and the one before gets its colour back. `on` false: it is main no more. */
  "bots.makeMain": [{ id: string; on?: boolean }, Bot];
  /** What the bots on a card of bot_make should think with, which makes them all, or none where one can't be; each says hello in its own chat. With no `pick`, Not now. */
  "bots.pickModel": [{ threadId: string; item: string; /** The card as you saw it (`botmake` rev). Refused where the bot changed it since. */ rev?: number; pick?: BotPick }, Bot[]];
  /** Your answer on a card of bots your main bot suggested, from before bots made them at once: `make` are the drafts to make, by their place, with another model where you picked one; none is Not now. */
  "bots.answerProposal": [{ threadId: string; item: string; make: { at: number; pick?: BotPick }[] }, Bot[]];
  /** Your answer to a piece of work that waits about its model (BotTask.ask): the model you said, or its usual one with none. `always`: this bot uses that model for tricky jobs without asking from now on. */
  "bots.answerModel": [{ taskId: string; pick?: BotPick; always?: boolean }, BotTask];
  /** Its name, face, model, limit, pause or job, as you changed it. A job you change here has Undo (bots.undoJob). */
  "bots.update": [{ id: string; name?: string; face?: BotFace; agent?: string; effort?: Effort; job?: string; limit?: BotLimit; paused?: boolean; /** Tokens all its wakes may use in a week (Bot.wakeCap). */ wakeCap?: number; /** What its sessions run on and when it asks (Bot.work, strong, asks): null goes back to Settings › Bots. */ work?: BotPick | null; strong?: BotPick | null; asks?: BotAsks | null; /** The projects it may start work in; null: all of yours. */ folders?: string[] | null } & BotKitFields, Bot];
  /** The job as it was before its last change; `item`: the row in its chat the change was shown on. */
  "bots.undoJob": [{ id: string; item?: string }, Bot];
  /** Deletes a bot: its chat, job and memory go for good, work still going stops, and the work it did stays under Sessions with its name. For one this Mac has only a backup of, whose server has it no more: that backup. */
  "bots.remove": [{ id: string }, null];
  /**
    Your Bots list (contracts/src/bots.ts BotFolder, Bot.hidden): the person's own sorting, which no agent tool reaches and which
    changes nothing a bot does. They work for a bot that lives on your server too, as the list is this computer's. A bot's pin and
    its unread mark are its chat's own: `thread.update` with `pinned` or `unread` on Bot.threadId. Pinning takes the bot out of its
    folder. `bots.hide` puts a bot out of the list or back in it; its pin and its folder wait for it.
  */
  "bots.hide": [{ id: string; hidden: boolean }, Bot];
  /** A new folder, the last in the list, with this bot in it if one is named (Move to › New folder). Its name is 1 to BOT_FOLDER_NAME_MAX characters. */
  "bots.folder.add": [{ name: string; botId?: string }, BotFolder];
  /** Another name for it, or folded shut or open. */
  "bots.folder.update": [{ id: string; name?: string; folded?: boolean }, BotFolder];
  /** Your order of the folders: the id of every one of them, once. */
  "bots.folder.order": [{ ids: string[] }, BotFolder[]];
  /** Deletes the folder and nothing else: its bots stay, in no folder. */
  "bots.folder.remove": [{ id: string }, BotFolder[]];
  /**
    Puts a bot in a folder (null: in none), out of the one it was in. `at`: its place among that folder's bots, 0 the first; left
    out, it goes last, or stays where it is in a folder it is in already. A pinned bot put in a folder is unpinned.
  */
  "bots.folder.put": [{ botId: string; folder: string | null; at?: number }, BotFolder[]];
  "bots.memory": [{ id: string }, { lines: BotMemory[]; changes: BotMemoryChange[] }];
  "bots.forget": [{ id: string; line: string }, { lines: BotMemory[]; changes: BotMemoryChange[] }];
  "bots.undoMemory": [{ id: string; change: string }, { lines: BotMemory[]; changes: BotMemoryChange[] }];
  /** Takes work that waits in line out of it, or stops work that is going. */
  "bots.stopTask": [{ taskId: string }, BotTask];
  /**
    What landing a bot's work would put in your folder: how many files, onto which branch; `can` false says `why` not now
    (nothing to land, its session still works, your folder is busy). Asked as its session is opened and after each turn.
  */
  "bots.landing": [{ taskId: string }, { files: number; added: number; removed: number; onto?: string; can: boolean; why?: string; /** Only this piece (its task's id) must land first: its copy was made from that one's work. */ needs?: string; /** Something to know before the press: the work it read changed after. */ note?: string }];
  /** You pressed Land: the work's copy is committed on its own branch and merged into your folder. No agent can call this. */
  "bots.land": [{ taskId: string }, { files: number; onto?: string }];
  /**
    A plan in a bot's own chat (BotPlan), all the person's own presses: no agent tool reaches them. `row` leaves a row out, or brings
    it back (rowKey); leaving one out takes the rows that wait for it along. `facts`: files you haven't committed (not in the
    copies), and whether the project has no commits, so the work would go in the folder itself: Start then needs `inFolder`, which
    the app sends only when its card said so.
  */
  "bots.plan.row": [{ id: string; row: string; out: boolean }, BotPlan];
  "bots.plan.facts": [{ id: string }, { left: number; noCommits: boolean }];
  "bots.plan.start": [{ id: string; inFolder?: boolean }, BotPlan];
  /** Not now: it stops asking, and Start still works. */
  "bots.plan.later": [{ id: string }, BotPlan];
  /** Tries a piece that failed or stopped again, or hands one that waits or is out of plan to a plain helper session, with the same brief. */
  "bots.plan.again": [{ id: string; taskId: string }, BotPlan];
  "bots.plan.toHelper": [{ id: string; taskId: string }, BotPlan];
  /** Stop and Go on (`id`: the bot): everything between bots that began in its chat, and the work of its plans, waits until you go on. */
  "bots.talk.stop": [{ id: string }, BotTalk];
  "bots.talk.goOn": [{ id: string }, BotTalk];
  /**
    Group chats (contracts/src/bots.ts BotGroup), all the person's own presses: no agent tool reaches them. `create` makes the group
    and its chat and sends `text` there as your message; the lead answers with a plan card, and nothing starts before `start`.
  */
  /**
    `leadId` leads; `others`: the other bots, in the order picked (at most GROUP_BOTS_MAX bots in all); `helper`: the helper is in
    it too, which it is by default when there are no others (a lead and the helper, as groups first were).
  */
  "botGroups.create": [{ leadId: string; others?: string[]; helper?: boolean; projectId: string; text: string; /** Attachments, as thread.send takes them: they go with the first message. */ files?: { name: string; data: string }[] }, BotGroup];
  "botGroups.update": [{ id: string; name: string }, BotGroup];
  /** Leaves a row of the plan that waits for Start out (`out`), or brings it back. `row`: its bot's id, or "helper" (rowKey). */
  "botGroups.row": [{ id: string; row: string; out: boolean }, BotGroup];
  /** Brings one of your bots into the group (at the end of its order), or the helper ("helper"). */
  "botGroups.bringIn": [{ id: string; botId: string }, BotGroup];
  /** Takes a bot (or "helper") out of the group: its unfinished work there stops for good; the lead's going hands the lead to the next bot. bringIn is its Undo. */
  "botGroups.takeOut": [{ id: string; botId: string }, BotGroup];
  /** Tries a piece of the group's work that failed or stopped again: new work for the same bot (or the helper), with the same brief. */
  "botGroups.again": [{ id: string; taskId: string }, BotGroup];
  /** A bot's piece that hasn't started (in line, or its bot paused) or whose session is out of plan goes to the helper instead. */
  "botGroups.toHelper": [{ id: string; taskId: string }, BotGroup];
  /**
    You wrote to one member with @ (`to`: its name or id): it goes to that member's seat alone, shown in the group chat, and the lead
    isn't woken. A name not in the group puts the note "Keel isn't in this group, so it did not get this." with Bring in.
  */
  "botGroups.say": [{ id: string; to: string; text: string }, BotGroup];
  /** For the Start box: files you haven't committed (not in the copies), and whether the project has no commits (the helper then works in the folder itself). */
  "botGroups.facts": [{ id: string }, { left: number; noCommits: boolean }];
  "botGroups.start": [{ id: string }, BotGroup];
  "botGroups.stop": [{ id: string }, BotGroup];
  "botGroups.goOn": [{ id: string }, BotGroup];
  /** Ends the group: unfinished work stops for good, its work stays under Sessions. `undoEnd` brings the chat back, not the stopped work. */
  "botGroups.end": [{ id: string }, BotGroup];
  "botGroups.undoEnd": [{ id: string }, BotGroup];
  /**
    A bot's routines (contracts/src/wakes.ts), all the person's own presses: the bot can only offer one (bot_routine), which
    becomes a routine, or changes one, on `answerRoutine` with yes. The app has no form for one: it is set up in the bot's chat.
  */
  "bots.addRoutine": [{ botId: string; title: string; what: string; when: WakeWhen; projectId?: string; atLimit?: "wait" | "skip"; missed?: "skip" | "once"; weekCap?: number }, BotRoutine];
  /** Its switch, words, time or policies; turning it on clears what stopped it (BotRoutine.stopped) and its failures. */
  "bots.updateRoutine": [{ id: string; on?: boolean; title?: string; what?: string; when?: WakeWhen; projectId?: string | null; atLimit?: "wait" | "skip"; missed?: "skip" | "once"; weekCap?: number }, BotRoutine];
  "bots.removeRoutine": [{ id: string }, null];
  /** Run now: one run, through the same gate as any wake (it waits for the bot's turn, and the person first); its caps still hold. */
  "bots.runRoutine": [{ id: string }, WakeRun];
  /** The person's answer on a bot's offer card (`item` in the bot's chat): Add makes the routine, or changes the one it names (RoutineDraft.changes), No declines it. */
  "bots.answerRoutine": [{ threadId: string; item: string; yes: boolean; /** The app's time zone (IANA), put on a daily routine made from the offer. */ zone?: string }, BotRoutine | null];
  /** Drops a wait: its command wakes nothing any more. */
  "bots.dropWait": [{ id: string }, BotWait];
  /** "While you were away": what the bots did since `since` (the app's last moment with the person), gathered. */
  "bots.away": [{ since: number }, AwayView];
  /** Ends a wait now, as its command would, with `words` as what it said: End it now on a wait's row, also from the Mac through the tunnel. */
  "bots.endWait": [{ id: string; words?: string }, BotWait];
  /** Pause all bots, or Resume (contracts/src/bot-safety.ts): the person's own press, which no agent has a tool for. */
  "bots.pauseAll": [{ on: boolean }, BotsPause | null];
  /** Try again on a stuck turn's card (`item` in the bot's chat): the same session goes on from where it was. */
  "bots.tryAgain": [{ botId: string; item: string }, null];
  /** The bot looks again at what it said, with the facts Liner saw (`item`: a botfacts row, or a result with facts, in its chat). One turn. */
  "bots.lookAgain": [{ botId: string; item: string }, null];
  /** A bot waiting for the Browser goes first (`first`), or waits no more and does without it (`stop`); one waiting for a folder can only stop. */
  "bots.hold": [{ id: string; do: "first" | "stop" }, null];
  /** Its backup model ("@codex:gpt-5.5"), "none", or null for the one in Settings (Settings.botBackup). `back`: Switch back now. */
  "bots.backup": [{ id: string; to?: string | null; back?: true }, Bot];
  /** What the backup picker offers: models on another plan first, then those that run out together with its own. No id: for Settings. */
  "bots.backups": [{ id?: string }, BackupChoice[]];
  /** Runs a check once, now, and says what it saw. Nothing wakes, and nothing is noted. */
  "bots.testCheck": [{ botId: string; command: string[]; projectId?: string }, CheckTest];
  /** At its weekly cap: let its routines go on this week, or wait until Monday. */
  "bots.capAnswer": [{ id: string; goOn: boolean }, Bot];
  /** Whether its routines pause themselves after posts the person didn't open, and after runs that fail the same way. */
  "bots.selfPause": [{ id: string; unread?: boolean; failures?: boolean }, Bot];
  /** Each bot's part of its tool's plan this week, by Liner's own count; null when the tool says no window. */
  "bots.planShares": [{ id: string }, PlanShares | null];

  /*
    Your server (contracts/src/servers.ts). `servers.*` are the Mac's: its list of servers, adding one over SSH (the six steps), the
    kept tunnels, moves and Land here. `move.*` are every engine's, the halves of a move the Mac drives (the Mac's own engine for
    its side, the server's through the tunnel for the other). `server.*` are a server engine's own.
  */
  "servers.hosts": [Record<string, never>, SshHost[]];
  "servers.list": [Record<string, never>, { servers: BotServer[]; links: Record<string, ServerLink> }];
  "servers.add": [{ target: string; fetchNode?: boolean; /** The pop-up said that their bots go to live there by themselves, with their chats and keys, and they left that on (BotServer.told). */ told?: true }, { runId: string }];
  "servers.run": [{ runId: string }, ServerRun];
  "servers.cancel": [{ runId: string }, null];
  /** Sends this Liner Code's server package and switches over once no bot turn runs there (server.restartWhenIdle). */
  "servers.update": [{ id: string }, { runId: string }];
  /** Forgets a server: refused while a bot lives there, a move with it is under way, or this Mac has a backup of a bot made there (`anyway` then says what becomes of it). Leaves the server's own files alone. */
  "servers.forget": [{ id: string; /** One that can't be reached, or that answers and runs no bot at all, let go of with what becomes here of each bot that went there, or was made there and is in this Mac's backups: awake here, or deleted. */ anyway?: true; bots?: Record<string, "here" | "delete"> }, null];
  /** A copy of one bot on a server newer than this Mac's (BotServer.twice): which one stays. */
  "servers.settle": [{ id: string; botId: string; use: "there" | "here" }, null];
  /** The frozen copy here of a bot whose server has it no more, or is in the list no more, awake again, from its backup where there is one. The same for a bot made there of which this Mac has only a backup. */
  "servers.wakeHere": [{ botId: string }, null];
  /** What this Mac has of the bots that live on servers, and how the last try went (engine/src/bot-backups.ts). */
  "servers.backups": [Record<string, never>, BotBackup[]];
  /** Back up now: every bot of a server that changed is copied, one after the other. It answers once all were tried; what failed is in the list. */
  "servers.backUp": [{ id: string }, BotBackup[]];
  /**
    Which of the person's API endpoints a server's bots may use, whether Go is on for them and whether it keeps the keys. One that sessions run on too is switched by its Computer (computers.update).
    `bot`, and nothing else: the model a bot is about to be made on there. What it runs on is switched on if it isn't, answered once that server has it; refused in words, with
    nothing switched on, where it can't run there.
  */
  "servers.mayUse": [{ id: string; bot?: string } & Partial<ServerMayUse>, null];
  /** The server's facts, read through the tunnel (or the last ones kept, with `stale`). */
  "servers.facts": [{ id: string }, { facts?: ServerFacts; at?: number; stale: boolean }];
  /** The bots living on a server and what each is doing, for the Mac's Bots list. Empty while it can't be reached. */
  "servers.bots": [{ id: string }, ServerBot[]];
  /** What moving `botId` (and all that must go with it) to or from the server would take, and whether it can now. */
  "servers.planMove": [{ botId: string; serverId: string; dir: "to" | "from"; /** From a server: each bot whole too (MovePlan.parts). */ parts?: true }, MovePlan];
  /** Starts the move; it goes on by itself, step by step (`server.move` events). One to the same computer as a move already going waits its turn at `prepare`. */
  "servers.move": [{ botId: string; serverId: string; dir: "to" | "from" }, MoveState];
  "servers.moves": [Record<string, never>, MoveState[]];
  /** A stuck move: repeat the step that was going, with the same id. */
  "servers.retryMove": [{ id: string }, MoveState];
  /** A stuck move: ask the target whether it holds the bots; unfreeze them here only on its "no". One still at `prepare`, where nothing is held yet, just ends. */
  "servers.keepHere": [{ id: string }, MoveState];
  /** Take it back anyway: a stuck move from a server that can't be reached, or one to a server stuck before live; the bots live here again with a higher epoch, and that server is told to freeze them before anything else when it next answers. */
  "servers.takeBack": [{ id: string }, MoveState];
  /** Land here: brings the commit `sha` a server pushed to `branch` (BotTask.pushed) into this Mac's own folder of the same repository, with Land's guards; refused when the branch holds anything else by now. */
  "servers.landHere": [{ origin: string; branch: string; sha: string }, { files: number; onto?: string; folder: string }];

  "move.plan": [{ botId: string; parts?: true }, MovePlan];
  /** Finds or clones each project by its remote; answers source project id → this engine's project id, and a problem for any it couldn't. */
  "move.prepare": [{ projects: MoveProject[] }, { map: Record<string, string>; problems: Record<string, string> }];
  /** Freezes the bots (Bot.lives leaving) and gives their bundle. The same moveId again gives the same bundle. */
  "move.out": [{ moveId: string; botIds: string[]; to: { id: string; name: string } }, MoveBundle];
  /** Takes a bundle, the bots arriving (frozen until move.live); the same moveId again is one adopt. Refused for a bot that is live here already, or one here with an epoch as high. */
  "move.adopt": [{ moveId: string; bundle: MoveBundle; projects: Record<string, string>; from: { id: string; name: string } }, { adopted: string[] }];
  /** The other side has them: the frozen records here are marked gone. */
  "move.gone": [{ moveId: string; /** What the target took beside the bundle: it goes from here, at once or, with `hold`, once the bots are awake there. */ took?: MoveTook; hold?: true }, null];
  /** What this engine would take beside a bundle (MoveAlong), asked before anything moves. An older engine has no such call, and all of it stays. */
  "move.takes": [MoveAlong, MoveTakes];
  /** What goes beside the bundle of bots frozen for a move, some of it at a time (`after`: the last one's `next`); null when nothing is held here for it. Only from one engine to another (server.ts): it holds a token and customers' words. */
  "move.carry": [{ moveId: string; give: MoveTakes; after?: string }, MoveCarry | null];
  /** Takes it in for bots that arrive under a move. Given the same move again it changes nothing. Answers what it has, once it has all of it. Only from one engine to another. */
  "move.take": [{ moveId: string; carry: MoveCarry }, MoveTook];
  /** A bot as it is now, for a backup on the Mac, while it goes on working here: nothing freezes. `have`: the mark of the copy the Mac has. */
  "move.copy": [{ botId: string; have?: string }, BotCopy];
  /** Its customers' chats on Telegram, for the same backup. */
  "move.copyChats": [{ botId: string; after?: string }, BotCopyMore];
  /** The move's last step, on the target once the source marked them gone: the arriving bots wake. The same moveId again does nothing. */
  "move.live": [{ moveId: string; /** What the Mac calls this computer, for the line in the bot's chat. Unset: its own name. */ name?: string }, null];
  /** Whether this engine holds live the bots of a move (adopted and not moved on), or holds them frozen. */
  "move.holds": [{ moveId: string }, { holds: boolean; state?: BotLives["state"] }];
  /** Unfreezes bots this engine froze for a move that never reached the other side. Refused once they are gone. */
  "move.keep": [{ moveId: string }, null];
  /** Freezes the bots adopted in a move that was taken back without this engine (servers.takeBack). */
  "move.disown": [{ moveId: string; to: { id: string; name: string }; /** Those bots as they live on the other computer now: any copy here with no higher number is held too, whichever move it is from. */ bots?: { id: string; epoch: number }[]; /** Those of them whose Telegram the other computer has: its token goes from here. */ telegram?: string[] }, null];
  /** The target of a move whose source still runs the bots lets go of the copies arriving under it: they never woke. */
  "move.letGo": [{ moveId: string }, null];
  /** Freezes a bot that runs here with an ownership number no higher than `epoch`, which the other computer holds awake: a copy that came back from a backup. Answers whether it is frozen (or not here) now. */
  "move.freeze": [{ botId: string; epoch: number; to: { id: string; name: string } }, { frozen: boolean }];
  /** The first of these bots whose name another bot here has, by the name of the one here: adopt would refuse it, so it is asked before anything freezes. */
  "move.taken": [{ bots: { id: string; name: string }[] }, { name?: string }];

  /*
    A session that goes on on a server (contracts/src/trips.ts). `trips.*` are the Mac's: what the app asks, and the shell's word of the
    Mac's sleep. `trip.*` are a server engine's, called by the Mac through the tunnel; each names the Mac by its own random id.
  */
  /** Whether a session could go on there now: why not (`stays`), or that the project hasn't been asked about yet (`ask`). */
  "trips.plan": [{ threadId: string; serverId?: string }, TripPlan];
  /** The one yes or no for a project's code on a server. A no takes what was copied there away. */
  "trips.answer": [{ projectId: string; serverId: string; yes: boolean }, null];
  /** Go on on NAME: the session goes as its running step ends (`trip` events say how far it is), or `stays` says why it can't. */
  "trips.send": [{ threadId: string; serverId?: string; /** What it left running may end (TripPlan's `ends`). */ ends?: true }, TripPlan];
  /** Bring it back, as its step there ends or (`now`) at once. */
  "trips.back": [{ threadId: string; now?: boolean; /** False: without its files, which stay where they are on that server. */ files?: false }, Trip];
  /** A session a server holds that this Mac doesn't know, or that lives here too: brought home, or left be with what it did there kept beside. */
  "trips.stray": [{ id: string; do: "bring" | "here" }, null];
  /** Go on here without it: only while that server doesn't answer. */
  "trips.here": [{ threadId: string }, Trip];
  /** What waits beside the person's files: put it in (a snapshot first) or leave it be. */
  "trips.use": [{ tripId: string; whose: "there" | "here" }, Trip];
  /** The shell: this Mac falls asleep, and waits a few seconds for this to answer; and it is awake with its display on. */
  "trips.sleep": [Record<string, never>, { went: number }];
  "trips.wake": [Record<string, never>, null];

  "trip.can": [{ mac: string; projectId: string; name: string; origin: string; branch?: string; tool: "claude" | "codex"; model: string }, TripCan];
  "trip.put": [{ mac: string; threadId: string; projectId: string; from: string; files?: TripPack; chat?: TripChat }, { ok: true } | { ok: false; words: string }];
  "trip.go": [{ mac: string; id: string; epoch: number; projectId: string; from: string; files: TripPack; chat: TripChat; thread: TripThread; rules: TripRules; left: string[]; wait: number }, TripGo];
  "trip.recall": [{ mac: string; id: string; threadId: string; epoch: number; now?: boolean; chat?: true }, TripAnswer];
  /** `have`: the commits the Mac has, when it no longer has the copy that left (put back from a backup): that copy comes along then. */
  "trip.out": [{ mac: string; id: string; have?: string[]; /** The whole chat, for a Mac that has none of it. */ whole?: true }, TripBack];
  "trip.done": [{ mac: string; id: string; /** The person hasn't seen yet what stayed there for its name: it isn't cleaned up. */ keep?: true; /** They have. */ seen?: true }, null];
  "trip.disown": [{ mac: string; threadId: string; epoch: number }, { id?: string; ran?: true; winding?: true; /** Its turn is still being ended. */ runs?: true }];
  "trip.held": [{ mac: string }, { held: TripHeld[]; now: number }];
  "trip.drop": [{ mac: string; from: string }, null];

  "server.facts": [Record<string, never>, ServerFacts];
  "server.bots": [Record<string, never>, ServerBot[]];
  /** Quits as soon as no bot turn runs, for systemd to start the newly installed engine; answers how many turns run now. */
  "server.restartWhenIdle": [Record<string, never>, { busy: number }];
  /** An API key the person typed for this server alone, for one tool there (null takes it away). It is never told again. */
  "server.setKey": [{ tool: ServerTool["id"]; key: string | null }, null];
  /** What the person's Mac lets the bots here use of its API endpoints and Go, whole each time (ServerModels). Only the Mac's own tunnel calls it. */
  "server.setModels": [ServerModels, null];
} & BotKitRpc & TelegramRpc & AppsRpc & DeskRpc & InstaboxRpc & AlwaysOnRpc & PhonesRpc & PhoneRpc & ImportsRpc;
export type RpcMethod = keyof Rpc;
export type RpcParams<M extends RpcMethod> = Rpc[M][0];
export type RpcResult<M extends RpcMethod> = Rpc[M][1];

export type TreeEntry = { path: string; dir: boolean; children?: TreeEntry[] };

/** Splits "claude:claude-opus-5-5" into its provider and model. An endpoint's id from when it ran through another tool is read as it is now (endpointRef). */
export function splitModel(ref: string): { provider: ProviderId; model: string } {
  const i = ref.indexOf(":");
  const provider = endpointRef(i < 0 ? ref : ref.slice(0, i)) as ProviderId;
  return { provider, model: i < 0 ? "" : ref.slice(i + 1) };
}

export const emptyUsage = (): Usage => ({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 });

/** The Mac app's bundle id and its folder's name: what the engine downloads and the shell puts in place (engine/updates.ts, desktop/update.ts). */
export const APP_BUNDLE_ID = "app.liner.code";
export const APP_BUNDLE_NAME = "Liner Code.app";

/** a is a later version than b, by their first "x.y.z" ("v0.2.0", "codex-cli 0.164.0"). The one compare the engine and the shell share, so both agree on what is newer. */
export function newerVersion(a?: string, b?: string) {
  const parts = (s?: string) => /(\d+)\.(\d+)\.(\d+)/.exec(s ?? "")?.slice(1).map(Number);
  const x = parts(a);
  const y = parts(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/** How an engine refused its home exits (engine/src/store.ts holdHome): the shell says why instead of starting it again (desktop/src/engine.ts). */
export const HOME_HELD = 3;

/** The Team ID in `codesign -dv --verbose=2`'s words; nothing for an ad-hoc or unsigned app. Shared, so the engine's check of a download and the shell's at the swap read it alike. */
export function teamIn(out: string) {
  const id = /^TeamIdentifier=(.+)$/m.exec(out)?.[1]?.trim();
  return id && id !== "not set" ? id : undefined;
}

/** "github:o/n", "o/n", "https://github.com/o/n.git", { url } → "o/n": where releases come from, read alike by the engine's updater and the shell's Help menu. */
export function repoName(v: unknown): string | undefined {
  const s = typeof v === "string" ? v : v && typeof v === "object" && typeof (v as { url?: unknown }).url === "string" ? (v as { url: string }).url : "";
  const m = /^(?:github:)?([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(s.trim()) ?? /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(s.trim());
  return m?.[1];
}
export * from "./cast.ts";
export * from "./lineup.ts";
export * from "./model-names.ts";
export * from "./model-limits.ts";
export * from "./tuning.ts";
export * from "./panel.ts";
export * from "./pace.ts";
export * from "./dsh.ts";
export * from "./design.ts";
export * from "./security.ts";
export * from "./doing.ts";
export * from "./swarm.ts";
export * from "./mcp.ts";
export * from "./worklists.ts";
export * from "./library.ts";
export * from "./search.ts";
export * from "./sourcecontrol.ts";
export * from "./computers.ts";
export * from "./bots.ts";
export * from "./bot-models.ts";
export * from "./wakes.ts";
export * from "./bot-safety.ts";
export * from "./bot-kit.ts";
export * from "./reactions.ts";
export * from "./telegram.ts";
export * from "./apps.ts";
export * from "./desk.ts";
export * from "./bot-roles.ts";
export * from "./servers.ts";
export * from "./vps.ts";
export * from "./instabox.ts";
export * from "./always-on.ts";
export * from "./phone.ts";
export * from "./trips.ts";
export * from "./vault.ts";
export * from "./restore.ts";
export * from "./imports.ts";
export * from "./voice.ts";
