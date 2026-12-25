/*
  What decides a session's trip to a server and back (contracts/src/trips.ts), with nothing asked and nothing done here: why one stays on
  this Mac, what a session is held to there, and what its agent is told as it goes and as it comes back. No model is asked. A wrong guess
  is cheap either way: a session kept here only waits, and one that went by mistake says so and stops.
*/
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, resolve } from "node:path";
import type { Access, Item, PermissionRule, Project, ServerFacts, Thread, TripGuest, TripRules, TripStay } from "../../contracts/src/index.ts";
import { callCommand, isSwarm } from "../../contracts/src/index.ts";
import { outside } from "./exec.ts";
import { commandParts } from "./providers/acp.ts";
import { evaluatePermissionMatrix } from "./risk.ts";

/** Programs only a Mac has. */
const MAC_ONLY = new Set(["xcodebuild", "xcrun", "codesign", "notarytool", "productbuild", "osascript", "open", "defaults", "launchctl", "hdiutil", "security", "sips", "pbcopy", "pbpaste"]);
/** Words before a program that run it, and a variable set for it. */
const AHEAD = /^(?:sudo|time|env|exec|command|nohup|nice|caffeinate)$/;
/** How many of a session's last turns are looked at. */
const TURNS = 3;

/** The program of a command only a Mac has, or undefined. */
export function macProgram(command: string): string | undefined {
  for (const part of commandParts(command)) {
    const words = part.replace(/^[({\s]+/, "").split(/\s+/);
    let i = 0;
    while (i < words.length && (AHEAD.test(words[i]) || /^[A-Za-z_]\w*=/.test(words[i]) || (i > 0 && words[i].startsWith("-")))) i++;
    const program = basename((words[i] ?? "").replace(/["']/g, ""));
    if (MAC_ONLY.has(program)) return program;
  }
  return undefined;
}

/** Liner Code's own tools a server has too: nothing of this Mac is used through any other. */
const THERE_TOO = /^(?:mcp__liner__|liner[._])(?:design_|show_page|subagent|server_)/;
/** What in a session's last turns, or its project, needs this Mac: a program, a tool of the app's or an add-on's, a file outside its folder. In a word or two, for the person. */
export function needsMac(o: { items: readonly Item[]; turns: number; cwd: string; secrets: boolean }): string | undefined {
  for (const x of o.items) {
    if (x.kind !== "tool" || x.turn <= o.turns - TURNS || x.refused) continue;
    if (x.toolKind === "exec") {
      const program = macProgram(callCommand(x));
      if (program) return program;
    }
    if ((/^(?:mcp_|liner[._])/.test(x.tool) || /^[\w-]+\.\w+$/.test(x.tool)) && !THERE_TOO.test(x.tool)) return x.tool.replace(/^mcp__/, "").replace(/__/g, " ").replace(/^liner[ ._]/, "").replace(/_/g, " ");
    if ((x.toolKind === "edit" || x.toolKind === "write") && x.path) {
      const at = resolve(o.cwd, x.path.replace(/^~(?=\/|$)/, homedir()));
      if ((isAbsolute(x.path) || x.path.startsWith("~") || x.path.startsWith("..")) && at !== o.cwd && outside(relativeOf(o.cwd, at))) return basename(at);
    }
  }
  if (o.secrets) return "Vault";
  try {
    const app = existsSync(o.cwd) ? readdirSync(o.cwd).find((f) => /\.(?:xcodeproj|xcworkspace)$/.test(f)) : undefined;
    if (app) return app;
  } catch {
    // a folder that can't be listed is refused as its files are read
  }
  return undefined;
}
const relativeOf = (from: string, to: string) => (to.startsWith(`${from}/`) ? to.slice(from.length + 1) : `../${basename(to)}`);

/** All staysWhy goes by, read by whoever asks. */
export type StayFacts = {
  by: "hand" | "sleep";
  /** Settings lets sessions go by themselves. */
  auto: boolean;
  thread: Thread;
  project?: Pick<Project, "id" | "kind" | "demoFor" | "missing" | "trips">;
  /** What it runs on, as the runtime resolved it, and whether it is one of the person's own agents. */
  provider: string;
  named: boolean;
  /** What of it needs this Mac (needsMac). */
  mac?: string;
  /** Why its files can't go (trip-copy.ts), in words. */
  git?: string;
  /** The server it would go to, whether it answers, and what it last said of itself. */
  server?: { id: string; connected: boolean; facts?: ServerFacts };
  /** Settings asks before a project's code leaves this Mac. */
  asks: boolean;
  /** Another session at work in the same folder, by its title. */
  shared?: string;
  /** Something of it waits for the person. */
  asking: boolean;
  /** Whether a turn runs, whether its last one was cut short, and whether something else of it is under way. */
  running: boolean;
  cut: boolean;
  busy: boolean;
};

/**
  Why a session stays on this Mac, the first that holds, or undefined when it can go. What it is comes before what it waits for, and
  the yes for its project's code last, so nobody is asked about a session that couldn't go anyway.
*/
export function staysWhy(f: StayFacts): { stays: TripStay; detail?: string } | undefined {
  const t = f.thread;
  if (f.by === "sleep" && !f.auto) return { stays: "off" };
  if (f.by === "sleep" && t.staysHere) return { stays: "here" };
  if (!f.project || f.project.kind || f.project.demoFor || t.bot !== undefined || t.work || t.sidekick || isSwarm(t) || t.goal?.status === "active" || t.sideOf || t.forkSession !== undefined || t.compare || t.routine || t.security || t.design || t.mode || t.remote || t.startedBy || t.guest || f.named) return { stays: "kind" };
  if (f.provider !== "claude" && f.provider !== "codex") return { stays: "tool" };
  if (f.mac) return { stays: "mac", detail: f.mac };
  if (f.git) return { stays: "git", detail: f.git };
  if (!f.server) return { stays: "server", detail: "none" };
  if (!f.server.connected) return { stays: "server", detail: "away" };
  if (!f.server.facts?.trips) return { stays: "server", detail: "old" };
  const tool = f.server.facts.tools.find((x) => x.id === f.provider);
  if (!tool?.installed) return { stays: "server", detail: "tool" };
  if (tool.signedIn === false && !tool.key) return { stays: "server", detail: "signin" };
  if (f.server.facts.room === 0) return { stays: "server", detail: "room" };
  if (f.shared !== undefined) return { stays: "shared", detail: f.shared };
  if (t.status === "limited") return { stays: "limit" };
  if (f.asking || t.status === "waiting") return { stays: "asks" };
  if (f.busy || t.onceFrom || t.lives) return { stays: "busy" };
  if (!f.running && !(f.by === "hand" && f.cut)) return { stays: "idle" };
  const said = mayGo(f.project, f.server.id, f.asks);
  return said ? undefined : { stays: f.project.trips?.[f.server.id] ? "no" : "ask" };
}

/** Whether a project's code may be copied to a server: the person's yes for that very server, or no answer where Settings asks for none. A no stays one. */
export const mayGo = (project: Pick<Project, "trips"> | undefined, serverId: string, asks: boolean): boolean => {
  const said = project?.trips?.[serverId];
  return said ? said.yes === true : Boolean(project) && !asks;
};

/* ---------- What it is held to there ---------- */

type Match = { action: PermissionRule["action"]; rule: PermissionRule } | null;
/** How strict a match is: with no rule a step is judged by the session's level, which is stricter than a rule that lets it by. */
const strict = (m: Match) => (m ? { allow: 0, ask: 2, deny: 3 }[m.action] : 1);
const stricter = (a: Match, b: Match): Match => (strict(b) > strict(a) ? b : a);

/**
  The rule a step on a server meets: that server's own (`own`), or the Mac's which came with the session, whichever is stricter. A step
  goes by without asking only where both let it: what no rule on the Mac speaks of is judged by the session's level, there too.
*/
export function heldRule(own: Match, rules: TripRules | undefined, target: { command?: string; path?: string }): Match {
  if (!rules) return own;
  const [person, project] = [evaluatePermissionMatrix(rules.person, target), evaluatePermissionMatrix(rules.project, target)];
  // As on the Mac (patches.ts permissionFor): the person's and the repository's each decide, and a repository's never lets a step by.
  const theirs = project?.action === "allow" ? null : project;
  return stricter(own, person && theirs ? stricter(person, theirs) : (person ?? theirs));
}
/** The spending cap of the two, or none where neither has one. */
export const heldCap = (own: number, rules: TripRules | undefined): number => ((all) => (all.length ? Math.min(...all) : 0))([own, rules?.capUsd ?? 0].filter((x) => x > 0));

/** Stands for the session's folder in the rules on their way: neither computer's path means anything on the other. */
export const TRIP_FOLDER = "$LINER_FOLDER";
/** Rules about places in the folder `from`, said of the folder `to`. */
export const rulesAt = (rules: TripRules, from: string, to: string): TripRules => {
  const at = (r: PermissionRule): PermissionRule => (r.kind === "path" && r.pattern.startsWith(`${from}/`) ? { ...r, pattern: `${to}${r.pattern.slice(from.length)}` } : r);
  return { ...rules, person: rules.person.map(at), project: rules.project.map(at) };
};

/** The level a session works at on a server: never higher than here. Full access was given for this Mac, where the person can see it, so it goes as Auto; Reviewer decides stays where that server has a Reviewer. */
export const levelThere = (access: Access, reviewer: boolean): Access => (access === "full" ? "auto" : access === "review" && !reviewer ? "auto" : access);

/** A Mac's word on its rules, kept to what rules are. */
export function rulesFrom(raw: unknown): TripRules {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = (v: unknown): PermissionRule[] =>
    (Array.isArray(v) ? v : []).slice(0, 2000).flatMap((x: Partial<PermissionRule> | null) => (x && (x.kind === "command" || x.kind === "path") && typeof x.pattern === "string" && x.pattern && (x.action === "allow" || x.action === "ask" || x.action === "deny") ? [{ ...x, kind: x.kind, pattern: x.pattern, action: x.action } as PermissionRule] : []));
  const cap = Number(r.capUsd);
  // A guard that isn't said to be off is on.
  return { person: list(r.person), project: list(r.project), guard: r.guard !== false, capUsd: Number.isFinite(cap) && cap > 0 ? cap : 0 };
}

/* ---------- What the agent is told ---------- */

const names = (list: string[]) => list.slice(0, 12).join(", ") + (list.length > 12 ? ` and ${list.length - 12} more` : "");
/** What was cut short, for the one who goes on with it. */
const CUT = { between: "Any command or background task you had running was stopped and won't report back: run again what you still need.", midstep: "Your last step was stopped before it finished: look at what it left, and run it again if you still need it." };

/** Told a session's agent as it begins on a server. */
export const thereNote = (g: Pick<TripGuest, "left" | "wait">, cut: keyof typeof CUT = "between") =>
  [
    `(You now work on a server of the person's${g.wait > 0 ? ", as their Mac went to sleep" : ", as they asked"}, in a copy of the project made for this session. When their Mac calls it back, what you changed goes into their folder there.`,
    CUT[cut],
    `The Browser, the simulator, add-ons and the person's Vault stayed on the Mac.${g.left.length ? ` So did these files: ${names(g.left)}.` : ""} Installed packages didn't come either: install them if a step needs them.`,
    "Don't commit, switch branches or push unless the person asked for that in this conversation. If what is left can only be done on the Mac, say so and stop.)",
  ].join(" ");

/** Told it as it goes on on the Mac: after work on the server, or when it never began there. */
export const homeNote = (o: { ran: boolean; cut?: keyof typeof CUT; left?: string[]; beside?: boolean }) =>
  o.ran
    ? `(You are back on the person's Mac, in their own folder. What you changed on the server ${o.beside ? "is kept beside it and isn't in this folder" : "is in it"}. ${CUT[o.cut ?? "between"]}${o.left?.length ? ` These files you made on the server stayed there, as their names say they hold secrets: ${names(o.left)}.` : ""})`
    : `(This session was about to go on on a server of the person's and didn't: nothing ran there, and you are still on their Mac. ${CUT[o.cut ?? "between"]})`;
