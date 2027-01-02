/*
  What a team says of itself, in the session's list, the small rail, the panel and the chat's card, as plain code so
  engine/test/team-list.test.ts runs it (no React, no alias imports): a Swarm's or a Teamwork's snapshot, or the agents a
  model sent by itself, turned into one shape. A row says the JOB first and who does it under that, so a narrow column needs
  no second column. Who works is said by its model's logo and by words, never by a mark that moves: that is the session's own.
*/
import { agentState, type AgentStep, type FileChange, type Item } from "../../../contracts/src/index.ts";
import { isSwarm, type SwarmGather, type SwarmMax, type SwarmMember, type SwarmPost, type SwarmSnapshot } from "../../../contracts/src/swarm.ts";
import { roleJob, roleSaid } from "./agent-rows.ts";
import { LANG, tr } from "./lang.ts";

/**
  How one of them stands: `ask` it asks the person, `run` it works, `held` its work stopped with the team's pause, `fail` it
  ran into a problem or never started for one, `ring` it waits its turn (or for the agents it sent), `tick` it finished,
  `stop` the person stopped it, `skip` the team found it needs none.
*/
export type JobKind = "ask" | "run" | "held" | "fail" | "ring" | "tick" | "stop" | "skip";
/** Which part of a Teamwork it is: who hands the work out, who does it, who checks it. */
export type JobGroup = "leads" | "builds" | "checks";
export type JobRow = {
  key: string;
  kind: JobKind;
  /** What it was given to do, in a few plain words; for one that asks, what it asks. */
  job: string;
  /** Who it is: "@chart" in a Swarm, its role in a Teamwork ("Writer"), its kind for an agent a model sent ("Explore"). */
  who: string;
  /** Its role, where `who` is its name. */
  role?: string;
  /** Since when it works (ms), while it does. */
  since?: number;
  /** How long it took, once it ended. */
  secs?: number;
  model?: string;
  /** Its row in the timeline, which its own page opens. */
  item?: string;
  /** What it is doing at this moment, for the row's tooltip. */
  now?: string;
  group: JobGroup;
  /** Not one of the agents counted: the lead, while it puts their work together or hands it out. */
  extra?: true;
  /** It can be stopped on its own. */
  stops?: true;
  /** Its turn comes by itself. One that never began in a team that is closed, or that was put to sleep, waits too, and for nothing that will happen. */
  next?: true;
  /** A Fusion's sidekick with a brief of its lead's, which is one pair at work and not agents sent. */
  side?: true;
};
export type Team = {
  kind: "swarm" | "teamwork" | "agents";
  rows: JobRow[];
  /** What the team is making, where it has said so. */
  goal?: string;
  paused?: SwarmSnapshot["paused"];
};

/** What a team is called wherever it is named: the mode the person picked, or just its agents. */
export const teamName = (kind: Team["kind"]) => (kind === "swarm" ? "Swarm" : kind === "teamwork" ? "Teamwork" : "Agents");
/** The same from the session alone, for the panel's tab and its rows in + and on the start page. */
export const agentsName = (t: Parameters<typeof isSwarm>[0]) => teamName(!isSwarm(t) ? "agents" : t.swarm?.mode === "swarm" ? "swarm" : "teamwork");

/** A line of someone's words as a job: its first sentence, with no list marks, headings, code ticks or full stop. */
export function jobOf(text?: string): string {
  const line = text?.split("\n").map((l) => l.replace(/^[#>*\-\s]+/, "").replace(/`|\*\*/g, "").trim()).find(Boolean) ?? "";
  const first = /^(.+?[.!?])(?:\s|$)/.exec(line)?.[1] ?? line;
  const said = first.replace(/[.:\s]+$/, "").replace(/^(?:your (?:job|task) is to|(?:task|goal|job|brief):)\s+/i, "");
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/** Who asks the person now, by roster name, and what: a worker's ask comes to the session as "@chart: Run npm install" (engine/src/runtime.ts). */
export function asksOf(items: readonly Item[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const it of items) {
    if (it.kind !== "approval" || it.state !== "asking") continue;
    const m = /^@([a-z0-9][a-z0-9_-]*): ([\s\S]+)$/.exec(it.title);
    if (m && !out.has(m[1])) out.set(m[1], m[2]);
  }
  return out;
}

type Members = Pick<SwarmSnapshot, "members"> & { active?: boolean };
const atWork = (m: SwarmMember) => m.state === "working" || m.state === "queued";
/** Its last turn ended with a report on the board: what tells one that had finished before a Stop from one that a Stop on its own row cut off. */
const reported = (m: SwarmMember) => m.startedAt !== undefined && (m.lastPostAt ?? 0) >= m.startedAt;

/**
  How a member of a team stands. Once its turn is over it is done, warm or asleep, unless agents it sent still work. While the
  team is paused the engine says who was cut off or never got its turn (`held`); only the first of those reads as paused.
*/
export function kindOf(m: SwarmMember, team: Members, asks: ReadonlyMap<string, string>): JobKind {
  if (m.state === "skipped") return "skip";
  if (m.state === "working") return asks.has(m.name) ? "ask" : "run";
  if (m.state === "queued") return "ring";
  if (m.held) return m.startedAt === undefined ? "ring" : "held";
  if (m.landed || m.ready) return "tick";
  // The engine's own words for a turn that never began, as it keeps them (failTurn).
  if (m.state === "stopped" && m.now?.startsWith("Could not start")) return "fail";
  if (team.members.some((k) => k.parent === m.name && atWork(k))) return "ring";
  if (m.state === "stopped") return reported(m) ? "tick" : "stop";
  if (m.startedAt !== undefined) return "tick";
  // The lead closed the team before this one's turn came: it was not needed, and waits for nothing.
  return team.active === false ? "skip" : "ring";
}

const groupOf = (m: SwarmMember): JobGroup => (m.name === "coordinator" || m.canDelegate ? "leads" : m.audit || /audit|verif|review|check|test|\bqa\b/i.test(m.role.split(":")[0]) ? "checks" : "builds");
/** The lead of the team: the session's own model, or the agent it put on two edits that met. */
export const LEAD = "Lead";

/** The few words someone gave a member's work: the plan's, the lead's own (`job`), or what its role says after a colon. */
const namedJob = (m: SwarmMember, swarm: Pick<SwarmSnapshot, "plan">): string => jobOf(swarm.plan?.tasks[m.name]) || jobOf(m.job) || jobOf(roleJob(m));
const sentencesOf = (text: string): string[] => text.split(/(?<=[.!?])\s+|\n+/).map(jobOf).filter(Boolean);
/**
  What a member was given: the few words someone gave it, else the first sentence of its brief. One that another member's brief
  has too says what the project is and not what this one does ("Small Node ESM project"), so it is passed over.
*/
export function memberJob(m: SwarmMember, swarm: Pick<SwarmSnapshot, "plan" | "members">): string {
  const named = namedJob(m, swarm);
  if (named) return named;
  const said = saidBy(swarm.members);
  return sentencesOf(m.brief).find((s) => said.get(s) === 1) || roleSaid(m);
}
/** In how many members' briefs each sentence stands. Counted once for a snapshot: asked anew for each of a hundred members, it read every brief a hundred times. */
const counts = new WeakMap<readonly SwarmMember[], Map<string, number>>();
function saidBy(members: readonly SwarmMember[]): Map<string, number> {
  let n = counts.get(members);
  if (n) return n;
  n = new Map();
  for (const m of members) if (m.name !== "coordinator") for (const s of new Set(sentencesOf(m.brief))) n.set(s, (n.get(s) ?? 0) + 1);
  counts.set(members, n);
  return n;
}
/** "@chart" in a Swarm, where they go by name; its role in a Teamwork. */
export const memberName = (m: Pick<SwarmMember, "name" | "role">, swarmMode: boolean) => (m.name === "coordinator" ? LEAD : swarmMode ? `@${m.name}` : roleSaid(m) || `@${m.name}`);

/**
  The lead's own hand: the agent the app adds on the lead's model to join edits that met (engine/src/swarm.ts). It has a row
  while it does and is never one more agent to be done with; the snapshot names it (`gather.by`) only while it works.
*/
export const isJoiner = (m: SwarmMember) => m.parent === "coordinator" && /^lead(?:-\d+)?$/.test(m.name) && /^Lead$/.test(m.role);
/** What the lead does while two agents' edits meet, and what it did once they are one: how many files is what it was given, then what it changed. */
const joinWords = (g: SwarmGather) => ((g.files?.length ?? 1) > 1 ? `Joining edits in ${g.files!.length} files` : "Joining two edits");
export const joinedWords = (m: Pick<SwarmMember, "files">) => ((m.files?.length ?? 1) > 1 ? `Joined edits in ${m.files!.length} files` : "Joined two edits");

/**
  A Swarm or a Teamwork. The lead is not one of the agents counted; it has a row while it joins two edits, and in a Teamwork
  with nobody else to hand the work out. `items` are the session's: each member's row there says how long it took.
*/
export function teamOf(swarm: SwarmSnapshot, items: readonly Item[]): Team {
  const swarmMode = swarm.mode === "swarm";
  const asks = asksOf(items);
  const ran = new Map(items.flatMap((it) => (it.kind === "tool" && it.toolKind === "task" ? [[it.id, it.seconds] as const] : [])));
  const live = swarm.members.filter((m) => m.state !== "killed");
  const joins = swarm.gather?.state === "sorting" ? swarm.gather : undefined;
  const byHand = Boolean(joins?.by && joins.by !== "coordinator");
  const rows = live
    .filter((m) => m.name !== "coordinator")
    .map((m): JobRow => {
      const kind = kindOf(m, swarm, asks);
      const lead = m.name === swarm.gather?.by || isJoiner(m);
      return {
        key: m.name,
        kind,
        job: kind === "ask" ? asks.get(m.name)! : lead ? (joins ? joinWords(joins) : joinedWords(m)) : memberJob(m, swarm),
        who: lead ? LEAD : memberName(m, swarmMode),
        ...(swarmMode && !lead && m.role ? { role: roleSaid(m) } : {}),
        ...(kind === "run" || kind === "ask" ? { since: m.startedAt } : { secs: m.itemId ? ran.get(m.itemId) : undefined }),
        model: m.model,
        item: m.itemId,
        now: kind === "run" ? m.now : undefined,
        group: lead ? "leads" : groupOf(m),
        ...(lead ? { extra: true as const } : {}),
        ...(m.state === "queued" && swarm.active ? { next: true as const } : {}),
      };
    });
  const c = live.find((m) => m.name === "coordinator");
  if (c && joins && !byHand) rows.unshift({ key: c.name, kind: "run", job: joinWords(joins), who: LEAD, since: joins.at, model: c.model, item: c.itemId, group: "leads", extra: true });
  else if (c && !swarmMode && rows.length && !rows.some((r) => r.group === "leads")) {
    const works = c.state === "working";
    rows.unshift({ key: c.name, kind: works ? "run" : rows.every((r) => over(r)) ? "tick" : "ring", job: "Hands out the work", who: LEAD, ...(works ? { since: c.startedAt } : {}), model: c.model, item: c.itemId, group: "leads", extra: true });
  }
  return { kind: swarmMode ? "swarm" : "teamwork", rows, goal: swarm.plan?.goal.title || swarm.title, paused: swarm.paused };
}

/** An agent a model sent off by itself, as Crew.tsx reads it from its row. */
export type Sent = { id: string; name: string; task: string; state: "running" | "done" | "failed" | "stopped"; at: number; seconds?: number; model?: string; now?: string; stops: boolean; /** It is a Fusion's sidekick. */ side?: boolean };
/** About as much of a job as its row has room for beside the chat. */
const ROW_START = 20;
const countBy = <T>(all: readonly T[], of: (x: T) => string) => all.reduce((n, x) => n.set(of(x), (n.get(of(x)) ?? 0) + 1), new Map<string, number>());
/** The agents a session with no mode sent, as the same rows. `asking`: the session waits on an answer, which is the one agent's at work where there is one. */
export function sentTeam(sent: readonly Sent[], asking: boolean): Team {
  const one = sent.filter((s) => s.state === "running").length === 1;
  // Many sent at once are often briefed in the same first words ("In the folder /…, read …"), which is all a narrow row shows: those
  // go by their names first, where each has its own, so you can tell which one you stop.
  const starts = (s: Sent) => jobOf(s.task).slice(0, ROW_START);
  const same = countBy(sent, starts), named = countBy(sent, (s) => s.name);
  const job = (s: Sent) => (jobOf(s.task) && same.get(starts(s))! > 1 && named.get(s.name) === 1 ? `${s.name}: ${jobOf(s.task)}` : jobOf(s.task) || s.name);
  return {
    kind: "agents",
    rows: sent.map((s) => ({
      key: s.id,
      kind: s.state === "running" ? (asking && one ? "ask" : "run") : s.state === "done" ? "tick" : s.state === "failed" ? "fail" : "stop",
      job: job(s),
      // One that goes by its job (Liner Code Cli's), or has only a name, has nothing more to say beside it.
      who: job(s) === s.name ? "" : s.name,
      ...(s.state === "running" ? { since: s.at } : { secs: s.seconds }),
      model: s.model,
      item: s.id,
      now: s.state === "running" ? s.now : undefined,
      group: "builds",
      ...(s.state === "running" && s.stops ? { stops: true as const } : {}),
      ...(s.side ? { side: true as const } : {}),
    })),
  };
}

/** Its part is over, however it ended. */
const over = (r: JobRow) => r.kind === "tick" || r.kind === "stop" || r.kind === "skip" || r.kind === "fail";
/** The agents a team counts: not its lead, and not a part it found it did not need. */
const counted = (t: Team) => t.rows.filter((r) => !r.extra && r.kind !== "skip");

/** How many work now. The lead is the session itself, so it is never one of them, in the list, the rail or the chat. */
export const worksIn = (t: Team): number => t.rows.filter((r) => r.key !== "coordinator" && (r.kind === "run" || r.kind === "ask")).length;

/** Whether there is anything to pause: someone of the team works, asks or is next in line. One whose turn is over has nothing to stop, however warm its tool, and nor has one whose turn never comes. */
export const canPause = (t: Team): boolean => !t.paused && t.rows.some((r) => r.kind === "run" || r.kind === "ask" || r.next);
/**
  Whether the session's list makes room for these agents (session-list.ts asideIn): a team while it goes on, or two agents and more that a
  model has at work at once. For one alone, or a sidekick's brief, the rows would go and come back at every hand-over.
*/
export const takesList = (t: Team): boolean => (t.kind === "agents" ? t.rows.filter((r) => !r.side && (r.kind === "run" || r.kind === "ask")).length > 1 : canPause(t));

/** A folded card's count, where no rows stand under it (Liner Design's small chat): that it is held comes before how far it is, but not before an ask. */
export const foldedSays = (t: Team): string => (t.paused && !teamSays(t).asks ? kindWords("held") : teamSays(t).words);

type AgentItem = Extract<Item, { kind: "tool" }>;
/** The lead's own row in the timeline, which its agents' rows hang under (engine/src/swarm.ts syncRootItem): the session, not an agent it sent. */
export const isLeadRow = (t: AgentItem): boolean => t.agent?.taskId === "swarm:coordinator";
/**
  The agents a turn sent, as its line in the chat counts them. A team's member that waits for its turn has a row that says it
  runs and that it waits (AgentRun.waits); `back` are those whose call returned while they go on.
*/
export function sentStand(tools: readonly AgentItem[]): { sent: number; working: number; waits: number; back: number; done: number } {
  const all = tools.filter((t) => !isLeadRow(t));
  const on = all.filter((t) => agentState(t) === "running");
  const waits = on.filter((t) => t.agent?.waits).length;
  const back = on.filter((t) => !t.agent?.waits && t.status !== "running").length;
  return { sent: all.length, working: on.length - waits - back, waits, back, done: all.length - on.length };
}

/**
  The agents a turn sent, in the few words its own line has for them (Crew.tsx SentButton): how many, then what isn't as it should be, first
  so that it is never what a narrow line cuts, then how far they are. `live`: the turn still works, so that they do goes without saying and
  how many are done is news; once it is over it is the other way round. A team's agents report later, in lines of their own (SentBack.tsx), so
  the turn only started them. `side`: which of them are the lead's own sidekick, which was handed briefs and is no agent sent.
*/
export function sentSaid(tools: readonly AgentItem[], side: (t: AgentItem) => boolean, live: boolean): { head: string; bad: string[]; rest: string[] } {
  const all = tools.filter((t) => !isLeadRow(t));
  const n = all.length;
  const briefs = all.filter(side).length;
  const others = n - briefs;
  const agents = others === 1 ? "1 agent" : `${others} agents`;
  const team = all.every((t) => t.agent?.taskId?.startsWith("swarm:"));
  const head = briefs && others ? `its sidekick and ${agents}` : briefs ? (briefs === 1 ? "1 brief to its sidekick" : `${briefs} briefs to its sidekick`) : !team ? agents : others === 1 ? "started 1 agent" : `started ${others} agents`;
  const { working, waits, back, done } = sentStand(all);
  const failed = all.filter((t) => agentState(t) === "failed").length;
  const stopped = all.filter((t) => agentState(t) === "stopped").length;
  const well = done - failed - stopped;
  const on = working + back;
  // Of one alone the number is said already.
  const one = n === 1;
  const say = (k: number, words: string, alone: string) => (k > 0 ? [one ? alone : words] : []);
  return {
    head,
    bad: say(failed, `${failed} failed`, "failed"),
    rest: [
      ...say(stopped, `${stopped} stopped`, "stopped"),
      ...(live ? (on + waits > 0 && !one ? say(well, `${well} done`, "done") : []) : say(on, `${on} still working`, "still working")),
      ...say(waits, waits === 1 ? "1 waits" : `${waits} wait`, "waits its turn"),
      ...(live ? say(back, `${back} in the background`, "in the background") : []),
    ],
  };
}

/** How far it is, at the end of the team's row: who asks first (in amber), else how many of them are done. */
export function teamSays(t: Team): { words: string; asks?: true } {
  const all = counted(t);
  const asks = t.rows.filter((r) => r.kind === "ask").length;
  if (asks) return { words: `${asks} ${asks === 1 ? "asks" : "ask"} you`, asks: true };
  if (!all.length) return { words: "No agents yet" };
  const done = all.filter((r) => r.kind === "tick").length;
  return { words: done === all.length ? "All done" : `${done} of ${all.length} done` };
}
/** The same where those who ask have rows of their own right under it (the session's list): only how many are done, so an ask never hides how far a big team is. */
export const doneSays = (t: Team): string => teamSays({ ...t, rows: t.rows.map((r) => (r.kind === "ask" ? { ...r, kind: "run" as const } : r)) }).words;

/** From this many agents a team is a crowd, those that wait for their turn too: the list says what it takes of the computer, and the small rail how much is done in percent. */
export const CROWD = 20;
export const isCrowd = (t: Team): boolean => counted(t).length >= CROWD;
/** How much of a team is done, in whole percent, and never 100 before all of it is. */
export const doneShare = (t: Team): number => Math.floor((100 * counted(t).filter((r) => r.kind === "tick").length) / Math.max(1, counted(t).length));

/** The bar's pieces, one for each agent: the finished first, then who asks, then who works, then the rest. */
const PIECE: Record<JobKind, number> = { tick: 0, ask: 1, run: 2, held: 3, fail: 3, ring: 3, stop: 3, skip: 3 };
export const barOf = (t: Team): JobKind[] =>
  counted(t)
    .map((r) => r.kind)
    .sort((a, b) => PIECE[a] - PIECE[b]);
/** The most agents that have a piece of the bar each. Past it the pieces are as wide as the gaps between them, and the bar a row of dots. */
const PIECES_MAX = 12;
/** The bar as it is drawn: a piece for each agent, and in a crowd one for all that stand alike, as wide as they are many. */
export function barParts(t: Team): { kind: JobKind; n: number }[] {
  const all = barOf(t);
  if (all.length <= PIECES_MAX) return all.map((kind) => ({ kind, n: 1 }));
  const parts: { kind: JobKind; n: number }[] = [];
  for (const kind of all) {
    const last = parts.at(-1);
    if (last && PIECE[last.kind] === PIECE[kind]) last.n++;
    else parts.push({ kind, n: 1 });
  }
  return parts;
}

/** The most rows of agents at work the list shows: past it the rest are counted in the folded line, so a crowd never fills the page. */
export const SHOWN_MAX = 6;
const FIRST: Partial<Record<JobKind, number>> = { ask: 0, run: 1, held: 1, fail: 2 };
/** The rows in sight (who asks first, then who works), and everyone else, whom one folded line counts. */
export function listed(t: Team): { rows: JobRow[]; rest: JobRow[]; more: number } {
  const up = t.rows.filter((r) => FIRST[r.kind] !== undefined).sort((a, b) => FIRST[a.kind]! - FIRST[b.kind]!);
  const rows = up.slice(0, SHOWN_MAX);
  const order: JobKind[] = ["ask", "run", "held", "fail", "ring", "tick", "stop", "skip"];
  // The lead is in sight while it works and counts as nobody's agent once it doesn't.
  const rest = [...up.slice(SHOWN_MAX), ...t.rows.filter((r) => FIRST[r.kind] === undefined && !r.extra)].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return { rows, rest, more: up.length - rows.length };
}
/** The folded line: "1 waits, 2 finished". */
export function restWords(rest: readonly JobRow[]): string {
  const n = (...k: JobKind[]) => rest.filter((r) => k.includes(r.kind)).length;
  const more = n("ask", "run", "held", "fail");
  const waits = n("ring");
  const done = n("tick");
  const stopped = n("stop");
  const not = n("skip");
  return [more && `${more} more`, waits && `${waits} ${waits === 1 ? "waits" : "wait"}`, done && `${done} finished`, stopped && `${stopped} stopped`, not && `${not} not needed`].filter(Boolean).join(", ");
}

/** The panel's groups: a Teamwork by who leads, builds and checks, the rest by how they stand. A group with nobody in it is left out. */
export function groupsOf(t: Team): { key: string; name: string; rows: JobRow[] }[] {
  const all: { key: string; name: string; keep: (r: JobRow) => boolean }[] =
    t.kind === "teamwork"
      ? [
          { key: "leads", name: "Leads", keep: (r) => r.group === "leads" },
          { key: "builds", name: "Builds", keep: (r) => r.group === "builds" },
          { key: "checks", name: "Checks", keep: (r) => r.group === "checks" },
        ]
      : [
          { key: "run", name: "Working", keep: (r) => r.kind === "ask" || r.kind === "run" || r.kind === "held" || r.kind === "fail" },
          { key: "ring", name: "Waiting", keep: (r) => r.kind === "ring" },
          { key: "tick", name: "Finished", keep: (r) => r.kind === "tick" || r.kind === "stop" || r.kind === "skip" },
        ];
  return all.map(({ keep, ...g }) => ({ ...g, rows: t.rows.filter(keep) })).filter((g) => g.rows.length);
}

/** A group of the session's list: `n` counts its agents, `rows` has the lead first where it works on something itself. `open`: it stands open until you fold it. */
export type Stand = { key: JobKind; name: string; rows: JobRow[]; n: number; open: boolean; most: number };
/**
  The groups of the session's list, for a Swarm, a Teamwork and the agents a model sent alike, in the panel's order. Those that are paused,
  that failed and that were stopped have a name of their own here: folded under Finished, nobody would see that they aren't.
*/
const STANDS: { key: JobKind; name: string; open: boolean }[] = [
  { key: "run", name: "Working", open: true },
  { key: "held", name: "Paused", open: true },
  { key: "fail", name: "Failed", open: true },
  { key: "ring", name: "Waiting", open: false },
  { key: "stop", name: "Stopped", open: false },
  { key: "tick", name: "Finished", open: false },
  { key: "skip", name: "Not needed", open: false },
];
/** The most rows a group shows before "N more", of those it opens by itself and of those you open. */
const FOLDED_MAX = 8;
/** Who asks, always in sight, and everyone else by how they stand. The lead is in sight while it works and counts as nobody's agent. */
export function standing(t: Team): { asks: JobRow[]; groups: Stand[] } {
  const groups = STANDS.map(({ key, name, open }): Stand => {
    const all = t.rows.filter((r) => r.kind === key);
    const agents = all.filter((r) => !r.extra);
    return { key, name, open, rows: FIRST[key] === undefined ? agents : [...all.filter((r) => r.extra), ...agents], n: agents.length, most: open ? SHOWN_MAX : FOLDED_MAX };
  });
  return { asks: t.rows.filter((r) => r.kind === "ask"), groups: groups.filter((g) => g.rows.length) };
}
/** The end of a one-line row, whose heading says how it stands: how long it works, has worked or took. One that waits for its turn has none to say. */
export const lineEnd = (r: JobRow, now: number): string => (r.kind === "ring" || r.kind === "skip" ? "" : timeSaid(r.since !== undefined ? (now - r.since) / 1000 : r.secs));
/** What a one-line row leaves to its tooltip: the whole job, who does it on which model, and what it does now. */
export const lineTip = (r: JobRow, model?: string): string => {
  const said = `${r.job}\n${[r.who, r.role, model].filter(Boolean).join(" · ")}`;
  return r.now ? `${said}\nNow: ${r.now}` : said;
};

/** An agent's time: "48s" under a minute, then "4m", then "1h 5m". When it moves on is agent-clock.ts's; only the chat's live line counts seconds. */
export function timeSaid(seconds?: number): string {
  if (seconds === undefined) return "";
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}
/** How one stands, in the words that take its time's place. One at work says its time. */
export function kindWords(kind: JobKind, team: Team["kind"] = "swarm"): string {
  switch (kind) {
    case "run":
      return "";
    case "ask":
      return "asks you";
    case "held":
      return "paused";
    case "ring":
      return "waits";
    case "tick":
      return "finished";
    case "stop":
      return "stopped";
    case "skip":
      return "not needed";
    case "fail":
      return team === "agents" ? "ran into a problem" : "could not start";
  }
}
/**
  Under a job: who, their role where asked for (`role`, the panel), and how long or how it stands. `bare`: under a heading
  that says how it stands already, a finished one says how long it took and a waiting one nothing. In two pieces, since only a
  long name gives way in a narrow row: how long it has worked, and that it asks you, always show.
*/
export function whoLine(r: JobRow, now: number, o: { role?: boolean; bare?: boolean; team?: Team["kind"] } = {}): { who: string; how: string } {
  const time = timeSaid(r.since !== undefined ? (now - r.since) / 1000 : r.secs);
  const how = r.kind === "run" ? time : o.bare && r.kind === "ring" ? "" : o.bare && r.kind === "tick" ? time || kindWords("tick") : kindWords(r.kind, o.team);
  return { who: [r.who, o.role ? r.role : ""].filter(Boolean).join(" · "), how };
}

/** "Two work at once", at the panel's foot; on Auto the lead finds how many. */
export const atOnce = (n: SwarmMax): string => n === "auto" ? "As many as the job needs" : ["One works at once", "Two work at once", "Three work at once", "Four work at once"][Math.max(1, Math.min(4, n)) - 1];

/* ---------- What is ready, right under Changes ---------- */

export type Ready = { kind: "ready" | "busy" | "asks"; words: string; tip?: string };
/** A few words that can stand before "is ready": a thing ("Year data"), not an order ("Load the year") or a sentence. */
const thing = (title: string) => title.length <= 15 && !/^(?:add|build|change|check|clean|create|draw|explore|find|fix|load|look|make|move|read|remove|rename|review|run|save|set|show|sort|split|test|tidy|turn|update|use|verify|write)\b/i.test(title);
/**
  News, not a step for the person: what the agents have ready, that it comes together, that all of it is in the folder, or
  what stands in the way. `committed`: the person has committed since it came in, so there is nothing left to say.
*/
export function readyOf(swarm: Pick<SwarmSnapshot, "mode" | "members" | "gather" | "plan">, committed: boolean): Ready | null {
  const g = swarm.gather;
  if (g?.state === "asks") return { kind: "asks", words: g.text || "The parts could not be put together" };
  if (g?.state === "joining" || g?.state === "sorting") return { kind: "busy", words: "Putting it together" };
  if (g?.state === "ready") {
    if (committed) return null;
    const left = g.left?.length ?? 0;
    return left ? { kind: "ready", words: left === 1 ? "Ready, 1 part left out" : `Ready, ${left} parts left out` } : { kind: "ready", words: "Everything is ready" };
  }
  const parts = swarm.members.filter((m) => m.ready && m.state !== "killed");
  if (!parts.length) return null;
  if (parts.length > 1) return { kind: "ready", words: `${parts.length} parts are ready` };
  const title = namedJob(parts[0], swarm);
  return { kind: "ready", words: title && thing(title) ? `${title} is ready` : `${memberName(parts[0], swarm.mode === "swarm")}'s work is ready`, tip: title || undefined };
}

type Checkpoint = Extract<Item, { kind: "checkpoint" }>;
/**
  The files that came in when the team's work was put together, and what is left of them by the session's own account: the changes
  recorded since (engine/src/runtime.ts `gathered`, or the turn that brought them in), without what was undone or committed from
  Liner Code. Undefined until such a change is recorded: then it is too soon to say anything of it.
*/
export function cameIn(changes: readonly Checkpoint[], since: number): string[] | undefined {
  const all = changes.filter((c) => c.at >= since);
  return all.length ? [...new Set(all.filter((c) => !c.reverted && !c.committed).flatMap((c) => c.files.map((f) => f.path)))] : undefined;
}
/**
  Whether nothing of what came in is uncommitted any more. `tree`: what the folder has uncommitted now, unset while that isn't
  known. Git names a new folder as one entry, and in a project that is a part of its repository it names paths from the top.
*/
export function putAway(came: readonly string[] | undefined, tree: readonly string[] | undefined): boolean {
  if (!came || (came.length && !tree)) return false;
  const names = (path: string) => [path, ...[...path.matchAll(/\//g)].map((m) => path.slice(0, m.index + 1))];
  return !came.some((path) => names(path).some((n) => tree!.some((t) => t === n || t.endsWith(`/${n}`))));
}

/* ---------- One press, asked once ---------- */

const going = new Set<string>();
/** Runs what a button asks, unless the same thing is on its way already: a double press adds one agent, not two. */
export async function onePress(what: string, act: () => Promise<unknown>): Promise<void> {
  if (going.has(what)) return;
  going.add(what);
  try {
    await act();
  } finally {
    going.delete(what);
  }
}

/* ---------- The board, and what each one changed ---------- */

/** Who a post is from or to, by name: a team member with its @, the lead by its role, the app by its own. */
export const postWho = (name: string): string => (name === "you" ? "You" : name === "coordinator" ? LEAD : name === "system" || name === "monitor" ? "Liner Code" : `@${name}`);
/** Whom a post is for, said after who wrote it. */
export const postTo = (p: Pick<SwarmPost, "to" | "from">): string => {
  const to = p.to.filter((n) => n !== p.from);
  return to.length && !to.includes("all") ? to.map((n) => (n === "coordinator" ? "the lead" : postWho(n))).join(", ") : "everyone";
};
/** The names a post, or a line of it, begins with. */
export const NAMED_FIRST = /^(?:@[\w.-]+[,:;]?(?:\s+[—–-]+)?(?:\s+|$))+/;
/** A post's words without the names it begins with, which the line over it says already. */
export const postText = (p: Pick<SwarmPost, "text">): string => p.text.replace(NAMED_FIRST, "") || p.text;

/** The files an agent has written so far, read from its steps, since they are measured only when its turn ends. */
export const writtenSoFar = (steps: readonly AgentStep[] = []): string[] => [...new Set(steps.flatMap((s) => (s.path && (s.toolKind === "edit" || s.toolKind === "write") && s.status !== "failed" ? [s.path] : [])))];
/** "2 files so far", or "2 files" once it is done. */
export const filesSaid = (n: number, done: boolean): string => (done ? `${n} ${n === 1 ? "file" : "files"}` : `${n} ${n === 1 ? "file" : "files"} so far`);
/** In the place of a part's files when it has none: one that is ready or in, whose work was not measured, did change something. */
export const noFiles = (m: Pick<SwarmMember, "ready" | "landed">, done: boolean): string => (!done ? "No files yet" : m.ready || m.landed ? "It changed files, which weren't counted" : "It changed no files");
/** The letter a file's change goes by. */
export const changeLetter = (s: FileChange["status"]) => (s === "added" ? "A" : s === "deleted" ? "D" : s === "renamed" ? "R" : "M");
/** The folder the person has to look in when the parts could not be put together: the first of those parts' that is still there. */
export const folderInTheWay = (swarm: Pick<SwarmSnapshot, "gather" | "members">): string | undefined => {
  const named = [...(swarm.gather?.by ? [swarm.gather.by] : []), ...(swarm.gather?.parts ?? [])];
  return named.map((n) => swarm.members.find((m) => m.name === n)?.worktreePath).find(Boolean);
};

/**
  Whether the chat's card shows, on the faces that have it: a team while anyone works or is next in line, while it is paused, or while
  the lead's turn runs; agents a model sent while two or more work, or one goes on past its turn (one alone is the live line's
  to say).
*/
export function cardShows(t: Team, running: boolean): boolean {
  const works = t.rows.filter((r) => r.kind === "run" || r.kind === "ask").length;
  if (t.kind === "agents") return works > 1 || (works === 1 && !running);
  return t.rows.some((r) => !r.extra) && (works > 0 || Boolean(t.paused) || running || t.rows.some((r) => r.next));
}

/** A step that spoke to the team, in plain words: the engine names the tool it used ("Post to the swarm board", engine/src/agent-tools.ts). */
export const toldOthers = (title: string): string | undefined => (/^Post to (?:the swarm board|#\S+)$/.test(title) ? "Told the others" : /^Read the swarm board$/.test(title) ? "Read what the others said" : undefined);

/** English after a step's verb, which that verb can't be put into another language in front of ("List the dev servers"). */
const ENGLISH = /(?:^|\s)(?:the|a|an|for|in|of|on|to|from|with|and|its|your)\s/i;
/** A step's verb with what it was done to: done, and while it goes on. Whole sentences, so each is said as its language says it. */
const STEPS: Record<string, (what: string, now: boolean) => string> = {
  Read: (what, now) => (now ? `Reading ${what}` : `Read ${what}`),
  Edit: (what, now) => (now ? `Editing ${what}` : `Edited ${what}`),
  Write: (what, now) => (now ? `Writing ${what}` : `Wrote ${what}`),
  Run: (what, now) => (now ? `Running ${what}` : `Ran ${what}`),
  Search: (what, now) => (now ? `Searching ${what}` : `Searched ${what}`),
  Find: (what, now) => (now ? `Finding ${what}` : `Found ${what}`),
  Fetch: (what, now) => (now ? `Fetching ${what}` : `Fetched ${what}`),
  List: (what, now) => (now ? `Listing ${what}` : `Listed ${what}`),
  Create: (what, now) => (now ? `Creating ${what}` : `Created ${what}`),
  Delete: (what, now) => (now ? `Deleting ${what}` : `Deleted ${what}`),
  Update: (what, now) => (now ? `Updating ${what}` : `Updated ${what}`),
  Open: (what, now) => (now ? `Opening ${what}` : `Opened ${what}`),
};
/**
  A step as a log says it: "Edited Chart.tsx", and "Editing YearView.tsx" for the one it is on. In another language the verb turns
  only before a name; a title with more English in it is said whole where it is known, never half.
*/
export function stepWords(title: string, now: boolean): string {
  const m = /^(\S+)\s([\s\S]+)$/.exec(title);
  const say = m && (LANG === "en" || !ENGLISH.test(title)) ? STEPS[m[1]] : undefined;
  return say ? say(m![2], now) : tr(title, 'Item.title<"tool">');
}
