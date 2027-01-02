/*
  Who's on a session's work, and who sent whom. Liner Code puts models on a message (the lead, the
  Reviewer, and in a session from before pairs a planner and a builder), and those models send agents off to do parts of it
  (Claude Code's Agent tool: Explore, the Test runner, a general Subagent), each under the one that
  sent it, agents of agents included. All of it is read from the timeline: the turn items say who
  worked, the "task" rows say which agents were sent and carry what each was asked, does now and
  sent back (AgentRun). A pair's sidekick is one of them: the lead's call to Liner Code's sidekick
  tool is its row, named after its model, with the files it changed as Liner Code measured them;
  and it's named as the pair's even before its first brief. A Swarm and a Teamwork are read from their snapshot instead. Both become one shape
  (team-list.ts) and one row (TeamRow.tsx), shown in the session's list (TeamList.tsx), in the Agents surface here, where one agent
  opens on its own, and in the card at the end of a chat that has no list beside it. The agents a turn sent are said on that turn's own line, and open under it (SentButton, Fanout). An agent in the background (Claude Code's by
  default, Codex's past its turn) outlives the turn that sent it and ends on its own row, turns
  later: until then it counts wherever agents at work do, whichever message is the latest.
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { toast } from "@liner/components/toast/toast";
import { SWARM_SELF_TURNS_MAX, agentState, bareTitle as bare, isPair, isSwarm, type AgentProfile, type AgentStep, type FileChange, type Item, type PairShare, type PlanEntry, type ProviderInfo, type SwarmMax, type SwarmMember, type SwarmPost, type SwarmSnapshot, type Thread } from "@contracts";
import { getState, rpc, threadOf, useEngine, useItemsWhere, useSwarm } from "./engine";
import { I, ModelMark, StateMark, StepMark, type StepState } from "./icons";
import { bridge } from "./bridge";
import { useLaunch } from "./launch";
import * as os from "./os";
import { agentOf, compact, duration, isModelAgent, markOf, modelLabel, planEnd, planStatus, plural, sumLines, type PlanEnd } from "./model";
import { ModelPicker } from "./Models";
import { openSurface } from "./TopBar";
import { ConfirmRow, Lines, MenuFoot, Num, Pop, Row, Sep, StillRow, SubMenu, Unfold } from "./ui";
import { PANE_PICK, PANE_ROW, PANE_TOOL, PaneButton, PaneHead, PaneNote, PaneRow, PaneRowIn } from "./Pane";
import { agentsReach, firstSentence, leadSaid, leadTaken } from "./chat-cards";
import { AgentChatView, useAgentChat } from "./AgentChat";
import { crewMessages } from "./crew-messages.ts";
import { roleJob, roleSaid, WRITER_SAID } from "./agent-rows";
import { atOnce, canPause, cardShows, changeLetter, filesSaid, folderInTheWay, groupsOf, isLeadRow, jobOf, kindWords, LEAD, listed, memberName, noFiles, onePress, postText, postTo, postWho, restWords, sentSaid, sentTeam, stepWords, teamOf, teamSays, timeSaid, toldOthers, writtenSoFar, type JobRow, type Sent, type Team } from "./team-list.ts";
import { JobLine, TeamBar, useMinute } from "./TeamRow";
import { SendBox } from "./Composer";
import { locale, point, tr } from "./lang.ts";
import { andList } from "./list-words";
import "./crew.css";

type Tool = Extract<Item, { kind: "tool" }>;
type Turn = Extract<Item, { kind: "turn" }>;
type Review = Extract<Item, { kind: "review" }>;
type State = "running" | "done" | "failed" | "stopped";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

/** The items the crew is read from: who worked (turns, reviews), the agents they sent, and the task list. */
export const isCrewItem = (it: Item) => it.kind === "turn" || it.kind === "review" || it.kind === "plan" || (it.kind === "tool" && it.toolKind === "task");
export const isAgent = (it: Item): it is Tool => it.kind === "tool" && it.toolKind === "task";

/* ---------- one agent, in words ---------- */

/** Who an agent is by its kind ("Explore"), or by its role in a team, which the engine names in English. */
export const agentName = (t: Tool) => (t.agent?.name ? roleSaid({ role: t.agent.name }) : t.title.split(":")[0].trim() || "Agent");
/** What an agent was sent to do. A team's member whose role says it ("Writer: next high tide") has it there in fewer words than its brief. */
export const agentTask = (t: Tool) => jobOf(roleJob({ role: t.agent?.name ?? "" })) || t.agent?.task || t.title.split(":").slice(1).join(":").trim();
/** An agent sent, as the live line says it: who, and what it was given ("Writer: Writes the labels next"). From its row's own facts, since its title is the engine's English; a row from before they were kept has only that. */
export const agentSent = (t: Tool) => (t.agent?.task ? `${agentName(t)}: ${agentTask(t)}` : bare(t.title) ? undefined : t.title);
export const stateOf = (t: Tool): State => agentState(t);
/** A path's last part: "src/tides.js" is tides.js. */
const nameOf = (path: string) => path.split("/").pop() || path;
/** The frames a sidekick drew on the canvas (AgentRun.frames), said as a row says files: by name for one or two. */
const drewSaid = (frames: { name: string }[], after = false) => `${frames.length <= 2 ? (after ? "drew" : "Drew") : after ? "changed" : "Changed"} ${frames.length <= 2 ? andList(frames.map((f) => f.name)) : plural(frames.length, "frame")}`;
/** "+3 −1" in words, for a screen reader: "3 lines added, 1 removed". */
const linesSaid = ({ added, removed }: { added: number; removed: number }) => [added > 0 && `${plural(added, "line")} added`, removed > 0 && `${added > 0 ? removed : plural(removed, "line")} removed`].filter(Boolean).join(", ");
const FILE_WORD: Record<string, string> = { added: "Added", deleted: "Deleted", renamed: "Renamed" };
/** A pair's sidekick on a brief: the lead's call to Liner Code's sidekick tool, by any tool's name for it (mcp__liner__sidekick, liner.sidekick, liner_sidekick). */
export const isSidekick = (t: Tool) => /(?:^|[._])sidekick$/.test(t.tool);
/** A brief or subagent stopped while it waited its turn: it never started. */
const unstarted = (t: Tool) => (isSidekick(t) || /(?:^|[._])subagent$/.test(t.tool)) && stateOf(t) === "stopped" && !t.agent?.tools && !t.agent?.steps?.length;
/** Who an agent is, by name: a sidekick by its model ("GPT-6.1 Sol"), the rest by their kind ("Explore"). */
export const whoIs = (t: Tool, providers: ProviderInfo[]) => (isSidekick(t) ? (t.agent?.model ? modelLabel(t.agent.model, providers) : "Sidekick") : agentName(t));
/**
  A model's name, short, for a pair said in one breath: "GPT-6.1 Sol" is Sol, "DeepSeek V4.1 Flash"
  DeepSeek Flash, "GLM-5.3 Flash" GLM Flash; a name with nothing after its version ("Opus 5.5") stays.
*/
export const shortModel = (label: string) => label.replace(/^GPT-[\d.]+\s+(?=\S)/i, "").replace(/^(\S+?)[\s-]+v?\d[\d.]*\s+(?=\S)/i, "$1 ");
/**
  A pair, by name: its lead (the model, or your agent) and its sidekick, and the two in one breath
  ("Opus 5.5 + Sol"). The same model on both sides is named once ("Demo", not "Demo + Demo": the same ref or the same full label, since short names drop versions), and
  `same` says so, for the faces that would show it twice. Null for a session of one model.
*/
export function pairOf(t: Thread, agents: AgentProfile[], providers: ProviderInfo[]) {
  if (!isPair(t)) return null;
  const a = agentOf(t.agent, agents, providers);
  const bare = isModelAgent(t.agent) || t.agent === "demo";
  const leadRef = t.model ?? a.model;
  const lead = bare ? modelLabel(leadRef, providers) : a.name;
  const side = modelLabel(t.sidekick!, providers);
  const same = bare && (leadRef === t.sidekick || lead === side);
  return { lead, leadRef, side, sideRef: t.sidekick!, same, name: same ? shortModel(lead) : `${bare ? shortModel(lead) : lead} + ${shortModel(side)}` };
}
export type PairNames = NonNullable<ReturnType<typeof pairOf>>;
/** Its first line said plainly: no list marks, headings, code ticks or bold. */
const firstLine = (s?: string) => s?.split("\n").map((x) => x.replace(/^[#>*\-\s]+/, "").replace(/`|\*\*/g, "").trim()).find(Boolean);
/** What it's doing now, or how it ended. */
export function agentNow(t: Tool) {
  const s = stateOf(t);
  if (t.agent?.waits && s === "running") return "Waits its turn";
  if (s === "running") return t.agent?.now ?? "Starting";
  if (unstarted(t)) return "Stopped before it started";
  if (s === "stopped") return "Stopped before it finished";
  if (s === "failed") return firstLine(t.output) ?? "Ran into a problem";
  // A row from before agents said how they ended: its call returned and nothing more was heard.
  if (t.agent?.background && t.agent.state === undefined && !t.agent.report) return "Working in the background";
  // A team's agent reports with a post, which often begins with whom it is for on a line of its own.
  if (t.agent?.report && t.agent.taskId?.startsWith("swarm:")) return firstSentence(t.agent.report, [], true) || "Finished";
  return firstLine(t.agent?.report) ?? firstLine(t.output) ?? "Finished";
}
/** How long it has run: its clock while it's at work (in the background too), else what the engine kept at its end. */
const secsOf = (t: Tool, now: number) => (stateOf(t) === "running" ? Math.max(0, (now - t.at) / 1000) : t.seconds);
/** "12 tools · 18k" */
const agentCounts = (t: Tool) => [t.agent?.tools ? plural(t.agent.tools, "tool") : null, t.agent?.tokens ? compact(t.agent.tokens) : null].filter(Boolean).join(" · ");
/** "12 tools · 18k · 41s" */
export const agentStats = (t: Tool, now: number) => [agentCounts(t), duration(secsOf(t, now))].filter(Boolean).join(" · ");

/* ---------- the crew of the latest message ---------- */

export type AgentNode = { it: Tool; kids: AgentNode[] };
export type Member = { key: string; agent: string; model: string; name: string; tag?: string; role?: string; status: Turn["status"]; at: number; seconds?: number; agents: AgentNode[] };
/** `earlier`: agents an earlier message sent that are still at work, in the background past their turn. */
export type Crew = { turn: number; mode: string; members: Member[]; reviews: Review[]; agents: Tool[]; earlier: Tool[]; plan?: PlanEntry[]; /** How the run that made the plan ended (model.ts planEnd). */ planEnd?: PlanEnd; start: number; lead?: Member; pair: PairNames | null };

/** What a part of a turn did, for a session from before too (a planner, a builder, a refiner). */
const ROLE: Record<string, string> = { build: "Builder", refine: "Refiner", repair: "Fixer", fix: "Fixer", revise: "Reviser", takeover: "Took over" };

/**
  Who worked on your latest message: each model's part (the lead, its fix after the Reviewer), with the
  agents it sent (in order, under the one that sent each), and the Reviewer's rounds. The model
  at work, or the last one, leads. With them, the agents of earlier messages still at work: a new
  turn (one Claude Code starts by itself when one of them ends, too) doesn't make them leave.
*/
export function crewOf(items: Item[], thread: Thread, profiles: AgentProfile[], providers: ProviderInfo[]): Crew | null {
  let turn = -1;
  for (const it of items) if (it.kind === "turn" && it.turn > turn) turn = it.turn;
  if (turn < 0) return null;
  const members: Member[] = [];
  const reviews: Review[] = [];
  const agents: Tool[] = [];
  const earlier: Tool[] = [];
  const nodes = new Map<string, AgentNode>();
  let plan: PlanEntry[] | undefined;
  let cur: Member | undefined;
  const pair = pairOf(thread, profiles, providers);
  for (const it of items) {
    if (it.turn !== turn) {
      if (isAgent(it) && stateOf(it) === "running") earlier.push(it);
      continue;
    }
    if (it.kind === "turn") {
      const role = it.planning ? "Planner" : it.part ? ROLE[it.part] : pair && it.agent === thread.agent ? "Lead" : undefined;
      // A part goes on after an answer of yours as another turn item: it's the same member.
      const same = members.find((m) => m.agent === it.agent && m.model === it.model && m.role === role);
      if (same) {
        same.status = it.status;
        same.seconds = it.seconds === undefined ? undefined : (it.at - same.at) / 1000 + it.seconds;
        cur = same;
        continue;
      }
      const a = agentOf(it.agent, profiles, providers);
      const label = modelLabel(it.model, providers);
      const bare = isModelAgent(it.agent) || it.agent === "demo";
      cur = { key: it.id, agent: it.agent, model: it.model, name: bare ? label : a.name, tag: bare ? undefined : label, role, status: it.status, at: it.at, seconds: it.seconds, agents: [] };
      members.push(cur);
    } else if (isAgent(it)) {
      agents.push(it);
      const node: AgentNode = { it, kids: [] };
      nodes.set(it.id, node);
      const parent = it.agent?.parent ? nodes.get(it.agent.parent) : undefined;
      if (parent) parent.kids.push(node);
      else cur?.agents.push(node);
    } else if (it.kind === "review") reviews.push(it);
    else if (it.kind === "plan") plan = it.entries;
  }
  if (!members.length) return null;
  const mode = pair || agents.some(isSidekick) ? "Fusion" : "One model";
  return { turn, mode, members, reviews, agents, earlier, plan, planEnd: planEnd(planStatus(items, turn)), start: members[0].at, lead: members.findLast((m) => m.status === "running") ?? members.at(-1), pair };
}

/** The crew of a session, read from only the items that make it (not every streamed word). */
export function useCrew(thread: Thread) {
  const items = useItemsWhere(thread.id, isCrewItem);
  const profiles = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  return useMemo(() => crewOf(items, thread, profiles, providers), [items, thread.sidekick, thread.sideOf, thread.agent, thread.model, profiles, providers]);
}

/** The agents of a message as team-list.ts takes them: each agent sent, agents of agents too, then those an earlier message left at work. */
const sentIn = (crew: Crew, providers: ProviderInfo[]): Sent[] =>
  [...everyAgent(crew.members.flatMap((m) => m.agents)), ...crew.earlier].filter((t) => !isLeadRow(t)).map((t) => ({
    id: t.id,
    name: isSidekick(t) ? "Sidekick" : whoIs(t, providers),
    task: agentTask(t),
    state: stateOf(t),
    at: t.at,
    seconds: t.seconds,
    model: t.agent?.model ?? crew.lead?.model,
    now: running(t) ? agentNow(t) : undefined,
    stops: Boolean(t.agent?.taskId),
    side: isSidekick(t),
  }));

/** What a team is read from besides its snapshot: the rows of its agents, and what waits on the person's answer. */
const isTeamItem = (it: Item) => isCrewItem(it) || (it.kind === "approval" && it.state === "asking");
/**
  The team of a session, the one source of the list, the rail, the panel and the chat's card (team-list.ts): its Swarm or
  its Teamwork, else the agents its models sent in the latest message. Null while it has neither.
*/
export function useTeam(thread: Thread): Team | null {
  const items = useItemsWhere(thread.id, isTeamItem);
  const crew = useCrew(thread);
  const providers = useEngine((s) => s.providers);
  const on = isSwarm(thread);
  const swarm = useSwarm(thread.id, on && !thread.remote);
  const asking = thread.status === "waiting" && items.some((it) => it.kind === "approval" && it.state === "asking");
  return useMemo(() => {
    if (on) return swarm ? teamOf(swarm, items) : null;
    const sent = crew ? sentIn(crew, providers) : [];
    return sent.length ? sentTeam(sent, asking) : null;
  }, [on, swarm, items, crew, providers, asking]);
}

/** A clock that ticks each second while `on`. */
function useNow(on: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [on]);
  return now;
}

const running = (t: Tool) => stateOf(t) === "running";
/** Running and holding up the model that sent it: one in the background doesn't. */
const holding = (t: Tool) => running(t) && t.status === "running";
/** At work and not waited on: in the background, its call returned (or its turn over), on until it ends. */
const behind = (t: Tool) => running(t) && !holding(t);
/** Every agent under these, agents of agents too: a model waits on the Subagent its Explore sent as much as on the Explore. */
const everyAgent = (nodes: AgentNode[]): Tool[] => nodes.flatMap((n) => [n.it, ...everyAgent(n.kids)]);
/** Every agent at work now: the latest message's, and those earlier ones left in the background. */
const atWork = (crew: Crew) => [...crew.agents.filter(running), ...crew.earlier];
/** Who's held up on, said as the work is: "its sidekick", "2 agents", "its sidekick and an agent". */
function onWhom(tools: Tool[]) {
  const side = tools.some(isSidekick);
  const rest = tools.filter((t) => !isSidekick(t)).length;
  return side ? (rest ? `its sidekick and ${plural(rest, "agent")}` : "its sidekick") : plural(rest, "agent");
}
/** "waiting on its sidekick · 2 in the background", "waiting on 1 agent", or either half, or nothing. */
const waitWords = (waited: Tool[], back: number) => [waited.length ? `waiting on ${onWhom(waited)}` : "", back ? `${back} in the background` : ""].filter(Boolean).join(" · ");
/** One thing asked of a team or an agent: pressed again while the first is on its way, it is not asked twice. */
export const press = (what: string, act: () => Promise<unknown>) => void onePress(what, act).catch(fail);
/** Stops agents by their rows: each hears it alone, and the model that sent it is told. */
export const stopAgents = (threadId: string, ids: readonly string[]) => {
  for (const item of ids) press(`stopAgent:${threadId}:${item}`, () => rpc("thread.stopAgent", { id: threadId, item }));
};
const stopAll = (threadId: string, tools: Tool[]) => stopAgents(threadId, tools.filter((x) => running(x) && x.agent?.taskId).map((t) => t.id));

/* ---------- which agent the Agents surface shows ---------- */

const shown = new Map<string, string | null>();
const watchers = new Set<() => void>();
/** Opens one agent in the Agents surface (null: the whole crew again). */
export function showAgent(threadId: string, itemId: string | null) {
  shown.set(threadId, itemId);
  for (const w of watchers) w();
  if (itemId !== null) agentsSurface(threadId);
}
/**
  The Agents surface of this session's panel. The chat cards show in Liner Design and in a side chat too, where no Code
  session of this thread is on screen to open it (openSurface finds none): there App opens the session in Liner Code with
  the surface showing (chat-cards.ts agentsReach), so the press is never lost.
*/
function agentsSurface(threadId: string) {
  const t = getState().threads.find((x) => x.id === threadId);
  if (agentsReach(openSurface(threadId, "agents"), Boolean(t?.security)) === "code") window.dispatchEvent(new CustomEvent("lc:show-surface", { detail: { id: threadId, tab: "agents" } }));
}
function useShownAgent(threadId: string) {
  return useSyncExternalStore(
    (w) => (watchers.add(w), () => void watchers.delete(w)),
    () => shown.get(threadId) ?? null,
  );
}

/* ---------- small parts ---------- */

/**
  An agent's kind, as a mark: Explore (Codex's Explorer) looks, the Test runner runs tests, the rest
  do what they're sent to, one Codex calls by a nickname ("Planck") as well.
*/
function Kind({ name, size = 12 }: { name: string; size?: number }) {
  const Icon = /^explor/i.test(name) ? I.search : /^test/i.test(name) ? I.flask : I.mark;
  return <Icon size={size} />;
}
/** An agent's face: a sidekick's is its model's mark, the rest their kind's. */
function Face({ t, size = 12 }: { t: Tool; size?: number }) {
  return isSidekick(t) && t.agent?.model ? <ModelMark kind={markOf(t.agent.model)} size={size} /> : <Kind name={t.agent?.name ?? t.title} size={size} />;
}
const STATE_WORD: Record<State, string> = { running: "Working", done: "Finished", failed: "Ran into a problem", stopped: "Stopped" };
const STEP_OF: Record<State, StepState> = { running: "working", done: "done", failed: "failed", stopped: "skipped" };
/**
  How it stands, as the Plan list's marks (icons.tsx StepMark, the state mark): the working light
  at work, the finished shape when done, the problem shape when it ran into one, the faint shape
  when it was stopped or hasn't started (its words tell those two apart).
*/
export function Mark({ state, waiting }: { state: State; waiting?: boolean }) {
  return <StepMark className="lc-cr-mark" size={14} state={waiting ? "waiting" : STEP_OF[state]} label={waiting ? "Waiting" : STATE_WORD[state]} />;
}

/* ---------- which of a team's views the Agents surface shows ---------- */

/** Everyone in the team, what they tell each other, what each one changed, or the form that adds one. */
export type TeamView = "all" | "board" | "worktrees" | "add";
const teamViews = new Map<string, TeamView>();
const viewWatchers = new Set<() => void>();
/** Opens a team's view in the Agents surface: the list's team row and what is ready under Changes. */
export function showTeamView(threadId: string, view: TeamView) {
  teamViews.set(threadId, view);
  shown.set(threadId, null);
  for (const w of [...viewWatchers, ...watchers]) w();
  agentsSurface(threadId);
}
function useTeamView(threadId: string): [TeamView, (v: TeamView) => void] {
  const v = useSyncExternalStore(
    (w) => (viewWatchers.add(w), () => void viewWatchers.delete(w)),
    () => teamViews.get(threadId) ?? "all",
  );
  return [v, (to) => (teamViews.set(threadId, to), viewWatchers.forEach((w) => w()))];
}
/** Opens the agents of a session in its panel: the Agents key, a card's name, and what turning Teamwork or a Swarm on shows. */
export function openAgents(threadId: string) {
  showTeamView(threadId, "all");
}
export function showTeam(threadId: string) {
  showTeamView(threadId, "all");
}

/** Why a team waits for you, in a few words. */
const pausedWords = (swarm: SwarmSnapshot) => (swarm.paused?.reason === "limit" ? `Paused after ${swarm.paused.turns ?? SWARM_SELF_TURNS_MAX} turns it started by itself` : swarm.paused?.reason === "restart" ? "Paused: Liner Code restarted" : "Paused by you");

/* ---------- the card in the chat ---------- */

/** Each card's folded or open, by session and card, kept in this browser (a per-viewer convenience; it may come back empty). */
const FOLD_KEY = "lc-card-fold";
const folds: Record<string, boolean> = (() => {
  try {
    return JSON.parse(localStorage.getItem(FOLD_KEY) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
})();
const foldWatchers = new Set<() => void>();
/** A card's open state for this session, remembered: open until you fold it. */
export function useCardFold(threadId: string, card: string): [boolean, (open: boolean) => void] {
  const key = `${threadId}:${card}`;
  const shut = useSyncExternalStore(
    (w) => (foldWatchers.add(w), () => void foldWatchers.delete(w)),
    () => folds[key] === true,
  );
  return [
    !shut,
    (open) => {
      if (open) delete folds[key];
      else folds[key] = true;
      try {
        localStorage.setItem(FOLD_KEY, JSON.stringify(folds));
      } catch {}
      for (const w of foldWatchers) w();
    },
  ];
}

/**
  The agents at work, as a card at the chat's end, for the faces with no list beside the chat: Liner Design's chat, a Liner
  Security scan, the side chat. Its rows are the list's own (TeamRow.tsx), so nothing in it moves but its fold. A Code session
  has the list and the panel, so its chat has no card.
*/
export function CrewCard({ threadId, team = true }: { threadId: string; team?: boolean }) {
  const thread = useEngine((s) => threadOf(s, threadId));
  if (!thread || !team) return null;
  return <CrewCardOf thread={thread} />;
}
function CrewCardOf({ thread }: { thread: Thread }) {
  const team = useTeam(thread);
  const [open, setOpen] = useCardFold(thread.id, team?.kind === "agents" ? "crew" : "team");
  const now = useMinute(team?.rows ?? []);
  if (!team || !cardShows(team, thread.status === "running")) return null;
  // A scan's card has nowhere to open its agents (agentsReach): its rows say who works and are not buttons.
  const still = agentsReach(false, Boolean(thread.security)) === "none";
  const plain = team.kind === "agents";
  const name = plain ? "Agents" : team.kind === "swarm" ? "Swarm" : "Teamwork";
  const says = teamSays(team);
  const { rows, rest } = listed(team);
  const working = team.rows.filter((r) => r.stops);
  const act = plain ? (
    working.length > 0 && (
      <button type="button" className="lc-ccard-act l-focus" onClick={() => stopAgents(thread.id, working.map((r) => r.item!))}>
        Stop
      </button>
    )
  ) : team.paused ? (
    <button type="button" className="lc-ccard-act l-focus" onClick={() => press(`resume:${thread.id}`, () => rpc("swarm.resume", { threadId: thread.id }))}>
      Carry on
    </button>
  ) : (
    canPause(team) && (
      <button type="button" className="lc-ccard-act l-focus" onClick={() => press(`stopAll:${thread.id}`, () => rpc("swarm.stopAll", { threadId: thread.id }))}>
        Pause
      </button>
    )
  );
  return (
    <section className="lc-ccard" aria-label={name} data-open={open || undefined}>
      <div className="lc-ccard-h">
        <button type="button" className="lc-ccard-fold l-focus" aria-expanded={open} aria-label={open ? `Fold the ${name} card` : `Open the ${name} card`} onClick={() => setOpen(!open)}>
          <I.chevR size={12} className="lc-sum-chev" />
        </button>
        <button type="button" className="lc-ccard-name l-focus" disabled={still} onClick={() => openAgents(thread.id)}>
          <b>{name}</b>
          <span className="lc-quiet">{says.words}</span>
        </button>
        {!open && rows[0] && <span className="lc-ccard-line">{rows[0].job}</span>}
        <span className="lc-grow" />
        {act}
      </div>
      <Unfold open={open}>
        <div className="lc-ccard-team">
          <TeamBar team={team} />
          {rows.map((r) => (
            <JobLine key={r.key} row={r} team={team.kind} now={now} onOpen={!still && r.item ? () => showAgent(thread.id, r.item!) : undefined} />
          ))}
          {rest.length > 0 && (
            <button type="button" className="lc-squad-row lc-squad-rest l-focus" disabled={still} onClick={() => openAgents(thread.id)}>
              <I.chevR size={13} />
              <span>{restWords(rest)}</span>
            </button>
          )}
        </div>
      </Unfold>
    </section>
  );
}

/** "88%": a share (0 to 1) as a whole percent, never 0% for a part that used something. */
const pct = (share: number) => `${share > 0 && share < 0.01 ? "<1" : Math.round(share * 100)}%`;

/** A pair's token breakdown only opens when the engine has per-model figures. */
function PairTokens({ thread, total }: { thread: Thread; total: ReactNode }) {
  const [open, setOpen] = useState(false);
  const providers = useEngine((s) => s.providers);
  const [shares, setShares] = useState<PairShare | null>(null);
  // The engine counts finished turns only (a lead's use is recorded at its turn's end), so a turn at work isn't in yet.
  const live = thread.status === "running" || thread.status === "waiting";
  // Read once per open, and again when a turn is added or the session's status moves (a turn ends). Each read
  // reads the whole usage log, so never per usage tick. A reply to an older read than the latest is dropped.
  useEffect(() => {
    let gone = false;
    void rpc("thread.shares", { id: thread.id })
      .then((s) => !gone && setShares(s))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [thread.id, thread.turns, thread.status]);
  if (!shares?.models.length) return <PaneRow icon={<I.usage size={14} />} value={total}>Tokens</PaneRow>;
  const { sent, kept, tookBack } = shares.briefs;
  return (
    <>
      <button type="button" className="lc-pane-row l-focus" aria-expanded={open} onClick={() => setOpen(!open)}>
        <PaneRowIn icon={<I.usage size={14} />} value={<>{total}<I.chevR size={12} className="lc-sum-chev" /></>}>Tokens</PaneRowIn>
      </button>
      <Unfold open={open}>
        <div className="lc-crp">
          {shares.models.map((m) => {
            const name = modelLabel(m.ref.replace(/^@/, ""), providers);
            const role = m.role === "lead" ? "Lead" : "Sidekick";
            return (
              <div key={`${m.role}:${m.ref}`} className="lc-cr-line">
                <span title={`${name} · ${role}`}>{name} <span className="lc-cr-role">{role}</span></span>
                <span className="lc-cr-n">{pct(m.tokenShare)} · {compact(m.tokens)}</span>
              </div>
            );
          })}
          {sent > 0 && <div>{`${plural(sent, "brief")} · ${kept} kept · ${tookBack} taken back`}</div>}
          {thread.spendLimit !== undefined && thread.spendLimit > 0 && (
            <div>
              Spend cap: ${point(thread.spendLimit.toFixed(2))}
              {thread.usage?.costUsd ? ` ($${point(thread.usage.costUsd.toFixed(2))} used)` : ""}
            </div>
          )}
          {live && <div>Through the last finished turn.</div>}
          {shares.estimated && <div>Includes estimates for unreported tokens.</div>}
        </div>
      </Unfold>
    </>
  );
}

/**
  How a model's part stands, its agents counted as the composer's line counts them: every one at
  work under it, not only those it sent itself, those it waits on apart from those in the background.
  The lead's count takes in an earlier message's still at work too (`earlier`): it's the one that hears when they end.
*/
function memberWord(m: Member, earlier = 0) {
  const all = everyAgent(m.agents);
  const back = all.filter(behind).length + earlier;
  const also = back ? ` · ${back} in the background` : "";
  const waited = all.filter(holding);
  if (m.status === "running") return waited.length ? waitWords(waited, back) : `${m.role === "Planner" ? "planning" : "working"}${also}`;
  if (m.status === "stopped") return `stopped${also}`;
  if (m.status === "error") return `stopped with an error${also}`;
  return (m.role === "Planner" ? "planned it" : m.agents.length ? `worked with ${onWhom(m.agents.map((n) => n.it))}` : "done") + also;
}
/** Stop for what's at work: a pair's sidekick alone is "Stop the sidekick". */
const stopWord = (tools: Tool[], many: string) => (tools.filter(running).every(isSidekick) ? "Stop the sidekick" : many);
function reviewWord(r: Review) {
  if (r.status === "running") return "reading the change";
  if (r.status === "passed") return r.findings.length ? `verified, ${plural(r.findings.length, "note")}` : "verified";
  if (r.status === "blocked") return `blocked in round ${r.round}`;
  return "no verdict";
}

/* ---------- the agents a turn sent, on its line and under it ---------- */

/**
  The agents a part of a turn sent, on that part's own line after its time (Timeline.tsx Live, Summary): "3 agents, 1 failed ›". They had a
  line of their own under it, pushed in and saying the same count a second time (the owner, 2026-12-28). All of a part's agents are said here
  together, wherever between its steps they were sent. A press opens them under the line; the steps have the button before it, and
  neither opens the other. `first`: nothing stands before it on the line, so no dot does either.
*/
export function SentButton({ tools, live, open, first, onOpen }: { tools: Tool[]; live?: boolean; open: boolean; first?: boolean; onOpen: () => void }) {
  const { head, bad, rest } = sentSaid(tools, isSidekick, Boolean(live));
  const words = [head, ...bad, ...rest].join(", ");
  return (
    <>
      {!first && (
        <span className="lc-sentb-dot" aria-hidden>
          ·
        </span>
      )}
      <button type="button" className="lc-sentb l-focus" aria-expanded={open} aria-label={`${words}: ${live ? "what each is doing" : "what each sent back"}`} title={words} onClick={onOpen}>
        <span className="lc-sentb-t l-num">
          {head}
          {bad.length > 0 && <>, <b>{bad[0]}</b></>}
          {rest.length > 0 && `, ${rest.join(", ")}`}
        </span>
        <I.chevR size={12} className="lc-sum-chev" />
      </button>
    </>
  );
}

/**
  Those agents, opened under the line: each on a row from the text's own edge, one that another sent on a branch under it, with what
  it's doing now, and once it's done what it sent back. A row is as high at work as it is after, so one that ends moves nothing. Pressing one opens its newest steps in place (Peek),
  with Open in Agents for its whole trail in the Agents surface. Whether they're at work is theirs to say, not the turn's: one that is
  over may have left some in the background. A pair's sidekick reads as itself: its model, its brief, its steps live, and once it's
  back its report and the files it changed, as Liner Code measured them. `kept`: which rows are open, carried from the live line to the
  folded one that takes its place (turn-steps.ts).
*/
export function Fanout({ threadId, tools, kept }: { threadId: string; tools: Tool[]; kept?: { peeked: string[] } }) {
  const providers = useEngine((s) => s.providers);
  const [peeked, setPeeked] = useState<ReadonlySet<string>>(() => new Set(kept?.peeked));
  const peek = (id: string) => {
    const next = new Set(peeked);
    if (!next.delete(id)) next.add(id);
    if (kept) kept.peeked = [...next];
    setPeeked(next);
  };
  const anyRunning = tools.some(running);
  const now = useNow(anyRunning);
  const roots = useMemo(() => {
    const nodes = new Map(tools.map((it) => [it.id, { it, kids: [] as AgentNode[] }]));
    const out: AgentNode[] = [];
    for (const n of nodes.values()) {
      const parent = n.it.agent?.parent ? nodes.get(n.it.agent.parent) : undefined;
      if (parent) parent.kids.push(n);
      else out.push(n);
    }
    return out;
  }, [tools]);
  const branch = (nodes: AgentNode[]): ReactNode =>
    nodes.map((n, i) => {
      const t = n.it;
      const st = stateOf(t);
      const side = isSidekick(t);
      const model = t.agent?.model ? modelLabel(t.agent.model, providers) : undefined;
      const task = agentTask(t);
      const on = st === "running";
      const files = side && !on ? t.agent?.files : undefined;
      // A design's frames aren't in its files (the snapshot leaves .liner/ out): measured on their own, said beside them.
      const frames = side && !on ? (t.agent?.frames ?? []) : [];
      // Said as one sentence: read from its parts, the mark and a report that starts "Done." said it twice, and "measured" hung on the end.
      const doing = agentNow(t);
      const word = STATE_WORD[st];
      const said = [
        `${whoIs(t, providers)}${side ? ", the sidekick" : ""}`,
        on ? `${word} on: ${task}. Now: ${doing}` : doing.toLowerCase().startsWith(word.toLowerCase()) ? doing : `${word}: ${doing}`,
        on ? agentStats(t, now) : duration(secsOf(t, now)),
        files && !unstarted(t) ? (files.length ? `Changed ${files.length <= 2 ? andList(files.map((f) => nameOf(f.path))) : plural(files.length, "file")}, ${linesSaid(sumLines(files))}` : frames.length ? null : "Changed no file") : null,
        frames.length && !unstarted(t) ? drewSaid(frames) : null,
      ]
        .filter((x): x is string => Boolean(x))
        .map((x) => x.replace(/[.\s]+$/, ""))
        .join(". ");
      return (
        <div key={t.id} className="lc-fan-kid" data-last={i === nodes.length - 1 || undefined}>
          <button type="button" className="lc-fan-ag l-focus" data-on={on || undefined} data-side={side || undefined} data-open={peeked.has(t.id) || undefined} onClick={() => peek(t.id)} aria-expanded={peeked.has(t.id)} aria-label={said} title={peeked.has(t.id) ? "Hide its steps" : "Show its steps"}>
            <span className="lc-fan-1">
              <Mark state={st} waiting={on && t.agent?.waits} />
              {side && <Face t={t} size={12} />}
              <b>{whoIs(t, providers)}</b>
              {n.kids.length > 0 && <span className="lc-quiet">({plural(n.kids.length, "subagent")})</span>}
              {side && <span className="lc-fan-tag">Sidekick</span>}
              <span className="lc-fan-task">{side && on ? task : doing}</span>
              <span className="lc-fan-m l-num">{duration(secsOf(t, now))}</span>
            </span>
            {/* A sidekick's row has a second line at work too, where what it changed will stand: one that ends moves nothing under it. */}
            {side && on && (
              <span className="lc-fan-2">
                <span className="lc-fan-now">{doing}</span>
              </span>
            )}
            {(files || frames.length > 0) && !unstarted(t) && (
              <span className="lc-fan-2">
                <span className="lc-fan-now">
                  {files?.length ? <>Changed {files.length <= 2 ? andList(files.map((f) => nameOf(f.path))) : plural(files.length, "file")} <Lines {...sumLines(files)} /></> : frames.length ? null : "Changed no file"}
                  {frames.length > 0 && (files?.length ? `; ${drewSaid(frames, true)}` : drewSaid(frames))}
                </span>
                <span className="lc-fan-m">measured</span>
              </span>
            )}
          </button>
          <Unfold open={peeked.has(t.id)}>
            <Peek threadId={threadId} t={t} about={[!(side && on) && task, !side && model, agentCounts(t)].filter(Boolean).join(" · ")} />
          </Unfold>
          {n.kids.length > 0 && <div className="lc-fan-kids">{branch(n.kids)}</div>}
        </div>
      );
    });
  return (
    <div className="lc-fan" role="group" aria-label={tools.every(isSidekick) ? "Handed to its sidekick" : "The agents it sent"}>
      {branch(roots)}
    </div>
  );
}

/** How many steps an agent took that its row no longer holds: its tool counts them all, the row keeps its last 40. */
function earlierOf(t: Tool, kept: AgentStep[]) {
  const calls = kept.filter((s) => s.toolKind !== "think").length;
  return Math.max(0, (t.agent?.tools ?? calls) - calls);
}
/** When something was done or said: "10:02". */
const clockAt = (at: number) => new Date(at).toLocaleTimeString(locale("en-GB"), { hour: "2-digit", minute: "2-digit" });

/**
  An agent's row opened in place: what it was sent to do, on which model and its counts (`about`), then its last few steps, a thought in quiet italics, the one at
  work with its mark, how many came before, and Open in Agents for the whole trail. The same for every tool; one whose tool
  says nothing of its steps (OpenCode, Antigravity) says so.
*/
function Peek({ threadId, t, about }: { threadId: string; t: Tool; about: string }) {
  const steps = t.agent?.steps ?? [];
  const shown = steps.slice(-4);
  const earlier = earlierOf(t, shown);
  return (
    <div className="lc-fan-peek">
      {about && <span className="lc-fan-more l-num">{about}</span>}
      {earlier > 0 && <span className="lc-fan-more">+ {plural(earlier, "earlier step")}</span>}
      {shown.length ? (
        <ul className="lc-fan-steps" role="list">
          {shown.map((s, i) => (
            <li key={i} data-think={s.toolKind === "think" || undefined} data-state={s.status}>
              {s.status === "running" ? <Mark state="running" /> : <span className="lc-fan-hook" aria-hidden>⎿</span>}
              <span>{stepWords(s.title, s.status === "running")}</span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="lc-fan-more">{stateOf(t) === "running" ? "No steps yet." : "Its tool doesn't say what it did, step by step."}</span>
      )}
      <button type="button" className="lc-fan-open l-focus" onClick={() => showAgent(threadId, t.id)}>
        Open in Agents
      </button>
    </div>
  );
}

/* ---------- one agent while the turn runs ---------- */

/** Exactly one agent at work while the turn runs: the live line says what it does, so the strip stays away. */
const lone = (thread: Thread, working: Tool[]) => working.length === 1 && thread.status === "running";

/**
  With one agent at work while the turn runs, the live line carries it (Timeline.tsx LiveLine): its newest step says what
  the agent is doing, and this, in its `end`, stops it ("Stop the sidekick"), on the faces that don't list their agents beside the chat. Where they are listed each row has its own Stop, and two or more have the card's.
*/
export function LoneStop({ thread }: { thread: Thread }) {
  const crew = useCrew(thread);
  const working = crew ? atWork(crew) : [];
  if (!lone(thread, working) || !working[0].agent?.taskId) return null;
  return (
    <button type="button" className="lc-crs-stop l-focus" onClick={() => stopAll(thread.id, working)}>
      {stopWord(working, "Stop the agent")}
    </button>
  );
}

/* ---------- the Agents surface ---------- */

/** The message picker follows new messages until you pick an older one. Keep that choice while inspecting an agent. */
export function AgentsSurface({ thread }: { thread: Thread }) {
  return <AgentsPanel key={thread.id} thread={thread} />;
}

function AgentsPanel({ thread }: { thread: Thread }) {
  const items = useItemsWhere(thread.id, isTeamItem);
  const profiles = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const [selected, select] = useState<number | null>(null);
  const [timeline, setTimeline] = useState(false);
  const { messages, latest, historical, items: visible } = useMemo(() => crewMessages(items, selected), [items, selected]);
  // A previous message only records agents that actually ran. Today's sidekick might not have been paired then.
  const crew = useMemo(() => crewOf(visible, historical ? { ...thread, sidekick: undefined } : thread, profiles, providers), [visible, historical, thread.sidekick, thread.sideOf, thread.agent, thread.model, profiles, providers]);
  const picked = useShownAgent(thread.id);
  const swarmOn = isSwarm(thread);
  const swarm = useSwarm(thread.id, swarmOn);
  const [view, setView] = useTeamView(thread.id);
  const agent = picked ? items.find((x): x is Tool => x.id === picked && isAgent(x)) : undefined;
  if (agent) return <AgentView key={agent.id} thread={thread} crew={crew} it={agent} items={items} swarm={swarmOn ? swarm : null} />;
  if (swarmOn && swarm) return <SwarmSurface thread={thread} swarm={swarm} items={items} view={view} onView={setView} />;
  const pair = crew ? crew.pair : pairOf(thread, profiles, providers);
  const at = crew ? atWork(crew).filter((t) => t.agent?.taskId) : [];
  const message = crew && `Message ${crew.turn}`;
  return (
    <>
      <PaneHead
        name="Agents"
        shows={crew && (
          messages.length > 1 ? (
            <Pop menu triggerClass={PANE_PICK} label="Choose message" trigger={<><span className="lc-cr-pick">{message}</span><I.chevD size={12} /></>}>
              {(close) => messages.map((m) => (
                <Row key={m.turn} title={`Message ${m.turn}`} end={runWord[turnState(m.status)]} on={m.turn === crew.turn} onPick={() => (close(), select(m.turn === latest ? null : m.turn))} />
              ))}
            </Pop>
          ) : undefined
        )}
        tools={
          <>
            {at.length > 1 && (
              <button type="button" className="lc-squad-pill l-focus" onClick={() => stopAll(thread.id, at)}>
                Stop
              </button>
            )}
            <Pop menu align="end" triggerClass={PANE_TOOL} label="More about these agents" trigger={<I.more size={16} />}>
              {(close) => (
                <>
                  {crew && <Row title="Who worked when" icon={<I.timeline size={16} />} sw={timeline} onPick={() => (close(), setTimeline(!timeline))} />}
                  <UseMenu thread={thread} />
                </>
              )}
            </Pop>
          </>
        }
      />
      <CrewView key={crew?.turn} thread={thread} crew={crew} pair={pair} timeline={timeline} asking={thread.status === "waiting" && items.some((it) => it.kind === "approval")} />
    </>
  );
}

/** What the session has used, one press away in a team's ··· menu. */
const UseMenu = ({ thread }: { thread: Thread }) => (
  <SubMenu title="Used so far" icon={<I.usage size={16} />} label="What this session has used">
    {() => <SessionUse thread={thread} />}
  </SubMenu>
);

type RunState = State | "idle";
const runWord: Record<RunState, string> = { running: "Working", done: "Done", failed: "Failed", stopped: "Stopped", idle: "Idle" };
const turnState = (status: Turn["status"]): State => status === "error" ? "failed" : status;

type Run = {
  key: string;
  name: string;
  role?: string;
  icon: ReactNode;
  state: RunState;
  at?: number;
  seconds?: number;
  detail: string;
  tool?: Tool;
  sender?: string;
  agents?: AgentNode[];
};

const elapsed = (seconds?: number) => seconds === 0 ? "0s" : duration(seconds);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Keep the sender in the details instead of indenting the name again for every level of delegation. */
function runsOf(crew: Crew | null, pair: PairNames | null, providers: ProviderInfo[], now: number) {
  const runs: Run[] = [];
  const addAgents = (nodes: AgentNode[], sender: string) => {
    for (const { it, kids } of nodes) {
      const name = whoIs(it, providers);
      const role = isSidekick(it) ? "Sidekick" : it.agent?.model ? modelLabel(it.agent.model, providers) : undefined;
      runs.push({ key: it.id, name, role, icon: <Face t={it} size={14} />, state: stateOf(it), at: it.at, seconds: secsOf(it, now), detail: agentNow(it), tool: it, sender });
      addAgents(kids, name);
    }
  };
  if (!crew && pair) runs.push({ key: "lead", name: pair.lead, role: "Lead", icon: <ModelMark kind={markOf(pair.leadRef)} size={14} />, state: "idle", detail: "Waiting for your first message" });
  for (const m of crew?.members ?? []) {
    const role = [m.role ?? (crew?.mode === "Fusion" && m === crew.lead ? "Lead" : undefined), m.tag].filter(Boolean).join(" · ");
    const seconds = m.status === "running" ? Math.max(0, (now - m.at) / 1000) : m.seconds;
    const detail = capital(memberWord(m, m === crew?.lead ? crew.earlier.length : 0));
    runs.push({ key: m.key, name: m.name, role, icon: <ModelMark kind={markOf(m.model)} size={14} />, state: turnState(m.status), at: m.at, seconds, detail, agents: m.agents });
    addAgents(m.agents, m.name);
  }
  if (pair && !crew?.agents.some(isSidekick)) {
    const waiting = !crew || crew.lead?.status === "running";
    runs.push({ key: "sidekick", name: pair.side, role: "Sidekick", icon: <ModelMark kind={markOf(pair.sideRef)} size={14} />, state: "idle", detail: waiting ? "Waiting for a brief" : "No brief received" });
  }
  const r = crew?.reviews.at(-1);
  if (r) {
    const seconds = r.status === "running" ? Math.max(0, (now - r.at) / 1000) : r.seconds;
    runs.push({ key: r.id, name: modelLabel(r.reviewer, providers), role: "Reviewer", icon: <I.reviewer size={14} />, state: r.status === "running" ? "running" : r.status === "passed" ? "done" : "failed", at: r.at, seconds, detail: capital(reviewWord(r)) });
  }
  return runs;
}

/**
  The agents a model sent by itself, in the panel: the list's rows at the panel's size, by how they stand; under them the
  tasks with who took each, and the servers the session keeps running. `timeline`: who worked when, the models with them.
*/
function CrewView({ thread, crew, pair, timeline, asking }: { thread: Thread; crew: Crew | null; pair: PairNames | null; timeline: boolean; asking: boolean }) {
  const providers = useEngine((s) => s.providers);
  const live = timeline && Boolean(crew && (crew.members.some((m) => m.status === "running") || atWork(crew).length || crew.reviews.some((r) => r.status === "running")));
  const tick = useNow(live);
  const [launch, again] = useLaunch(thread.id);
  const servers = launch?.servers.filter((s) => s.status !== "stopped") ?? [];
  const sent = useMemo(() => (crew ? sentIn(crew, providers) : []), [crew, providers]);
  const team = useMemo(() => sentTeam(sent, asking), [sent, asking]);
  const now = useMinute(team.rows);
  const plan = crew?.plan ?? [];
  if (timeline && crew)
    return (
      <div className="lc-squad-body" data-list>
        <RunTimeline crew={crew} runs={runsOf(crew, pair, providers, tick)} now={tick} threadId={thread.id} />
      </div>
    );
  if (!sent.length && !plan.length && !servers.length)
    return (
      <PaneNote icon={<I.agents size={20} />} title="No agents yet">
        {pair && !pair.same ? `${pair.lead} leads. ${pair.side} shows here once it is given something to do.` : "When a model sends agents to do part of the work, each one shows here."}
      </PaneNote>
    );
  return (
    <div className="lc-squad-body">
      {sent.length > 0 && (
        <>
          <p className="lc-squad-goal lc-squad-count">{teamSays(team).words}</p>
          <TeamBar team={team} />
          <TeamGroups thread={thread} team={team} now={now} />
        </>
      )}
      {plan.length > 0 && (
        <>
          <div className="lc-cr-h">
            Tasks<span className="lc-cr-rule" />
            <span>
              {crew?.planEnd === "stopped" ? "Stopped at " : ""}
              {plan.filter((p) => p.status === "completed").length} of {plan.length}
              {crew?.planEnd === "stopped" ? "" : " done"}
            </span>
          </div>
          {/* The Plan list's rule: once the run that made it is over, a step not done reads as skipped (stopped) or left open (finished). */}
          {plan.map((p, i) => (
            <div key={`${i}${p.title}`} className="lc-cr-task" data-state={p.status}>
              {p.status !== "completed" && crew?.planEnd ? <StepMark className="lc-cr-mark" size={14} state="skipped" label={crew.planEnd === "open" ? "Left open" : "Skipped"} /> : <Mark state={p.status === "completed" ? "done" : "running"} waiting={p.status === "pending"} />}
              <span className="lc-cr-task-t">{p.title}</span>
              {p.owner && <span className="lc-cr-own">{p.owner}</span>}
            </div>
          ))}
        </>
      )}
      {servers.length > 0 && (
        <>
          <div className="lc-cr-h">Servers</div>
          {servers.map((s) => (
            <div key={s.name} className="lc-cr-bg">
              <I.server size={14} />
              <span className="lc-cr-t">
                <b className="lc-mono">{s.name}</b>
                <small>{[s.at ? `localhost:${s.at}` : s.status === "starting" ? "Starting" : undefined, s.startedAt ? timeSaid((now - s.startedAt) / 1000) : undefined].filter(Boolean).join(" · ")}</small>
              </span>
              <PaneButton onClick={() => void rpc("launch.stop", { threadId: thread.id, name: s.name }).then(again).catch(fail)}>Stop</PaneButton>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

/** A team's rows under their headings (team-list.ts groupsOf). Pressing one opens it. */
function TeamGroups({ thread, team, now }: { thread: Thread; team: Team; now: number }) {
  return groupsOf(team).map((g) => (
    <section key={g.key} aria-label={g.name}>
      <h3 className="lc-squad-gh">{g.name}</h3>
      {g.rows.map((r) => (
        <JobLine key={r.key} row={r} team={team.kind} now={now} big role bare={team.kind !== "teamwork"} onOpen={r.item ? () => showAgent(thread.id, r.item!) : undefined} onStop={team.kind === "agents" && r.stops ? () => stopAgents(thread.id, [r.item!]) : undefined} />
      ))}
    </section>
  ));
}

/** The list shows each run's own clock. The timeline puts all starts and outcomes on the same clock. */
function RunTimeline({ crew, runs, now, threadId }: { crew: Crew; runs: Run[]; now: number; threadId: string }) {
  const timed = runs.filter((run): run is Run & { at: number } => run.at !== undefined);
  const events: { run: Run; at: number; started: boolean; text: string }[] = [];
  for (const run of timed) {
    if (!run.tool || !unstarted(run.tool)) events.push({ run, at: run.at, started: true, text: run.sender ? `Sent by ${run.sender}` : "Started work" });
    events.push({ run, at: run.at + (run.seconds ?? 0) * 1000, started: false, text: run.detail });
  }
  events.sort((a, b) => a.at - b.at);
  return (
    <>
      {timed.length > 1 && <Lanes runs={timed} now={now} />}
      <div className="lc-cr-events">
        {events.map(({ run, at, started, text }) => (
          <PaneRow key={run.key + (started ? "-start" : "-end")} icon={started ? <I.play size={14} /> : <Mark state={run.state === "idle" ? "stopped" : run.state} />}
            value={<span className="lc-cr-n">{started || run.seconds !== undefined ? elapsed(Math.max(0, at - crew.start) / 1000) : ""}</span>}
            title={`${run.name} · ${text}`} onClick={run.tool ? () => showAgent(threadId, run.key) : undefined}>
            {run.name} {run.role && <span className="lc-cr-role">{run.role}</span>}
            <span className="lc-cr-event-text">{text}</span>
          </PaneRow>
        ))}
      </div>
    </>
  );
}

/**
  Who worked when, in lanes: each model's part, each agent's run (agents of agents under them),
  the Reviewer's reading. Where a model waits on its agents, its lane is hatched.
*/
function Lanes({ runs, now }: { runs: (Run & { at: number })[]; now: number }) {
  const lanes = runs.map((run) => {
    const held = run.agents?.map((n) => n.it).filter((t) => !t.agent?.background);
    const wait = held?.length ? [Math.min(...held.map((t) => t.at)), Math.max(...held.map((t) => holding(t) ? now : t.at + (t.seconds ?? 0) * 1000))] : undefined;
    return { key: run.key, label: run.name, from: run.at, to: run.at + Math.max(500, (run.seconds ?? 0) * 1000), live: run.state === "running", wait };
  });
  const start = Math.min(...lanes.map((l) => l.from));
  const end = Math.max(...lanes.map((l) => l.to), start + 1000);
  const span = end - start;
  const pct = (t: number) => `${(((t - start) / span) * 100).toFixed(2)}%`;
  const width = (a: number, b: number) => `${((Math.max(0, b - a) / span) * 100).toFixed(2)}%`;
  // Marks at a round step: 15 seconds, a minute, five, ten.
  const step = [5, 15, 30, 60, 120, 300, 600, 1800].find((s) => span / 1000 / s <= 4) ?? 3600;
  const ticks = Array.from({ length: Math.floor(span / 1000 / step) + 1 }, (_, i) => i * step);
  const tokens = runs.reduce((n, r) => n + (r.tool?.agent?.tokens ?? 0), 0);
  return (
    <>
      <div className="lc-cr-h">
        Timeline<span className="lc-cr-rule" />
        <span className="l-num">
          {duration(span / 1000)}
          {tokens > 0 && ` · agents used ${compact(tokens)} tokens`}
        </span>
      </div>
      <div className="lc-cr-lanes">
        <span />
        <div className="lc-cr-axis l-num" aria-hidden>
          {ticks.map((s) => (
            <span key={s} style={{ left: `${Math.min(92, (s * 1000 * 100) / span)}%` }}>
              {s === 0 ? "0" : s < 60 ? `${s}s` : `${Math.round(s / 60)}m`}
            </span>
          ))}
        </div>
        {lanes.map((l) => (
          <LaneRow key={l.key} label={l.label}>
            {/* Work is grey: the part still running is a step darker than one that ended. */}
            <span className="lc-cr-bar" data-live={l.live || undefined} style={{ left: pct(l.from), width: width(l.from, l.to) }} />
            {l.wait && <span className="lc-cr-bar" data-wait style={{ left: pct(Math.max(l.from, l.wait[0])), width: width(Math.max(l.from, l.wait[0]), Math.min(l.to, l.wait[1])) }} title="Waiting on its agents" />}
          </LaneRow>
        ))}
      </div>
    </>
  );
}
const LaneRow = ({ label, children }: { label: string; children: ReactNode }) => (
  <>
    <span className="lc-cr-ll" title={label}>
      {label}
    </span>
    <div className="lc-cr-track">{children}</div>
  </>
);

/** Strips a redundant leading `cd "<cwd>" && ` from shell step titles so narrow agent panels show the real command. Its first word is kept as it came: written here, the build would translate it, and stepWords goes by the engine's. */
function cleanStepTitle(title: string, cwd: string): string {
  if (!title.startsWith("Run ")) return title;
  const m = title.slice(4).trimStart().match(/^cd\s+(?:"([^"]+)"|'([^']+)'|((?:\\.|[^\s;&])+))\s*(?:&&|;)\s*([\s\S]+)$/);
  if (!m) return title;
  const rawDir = m[1] ?? m[2] ?? (m[3] ?? "").replace(/\\ /g, " ");
  const norm = (p: string) => p.replace(/\/+$/, "");
  return norm(rawDir) === norm(cwd) ? title.slice(0, 4) + m[4].trimStart() : title;
}

/** What a step was, as its icon: a file read, an edit, a command, a search, a page, a thought, a word to the others. */
const STEP_ICON: Record<AgentStep["toolKind"], typeof I.file> = { read: I.file, edit: I.edit, write: I.edit, exec: I.terminal, search: I.search, fetch: I.globe, web: I.globe, think: I.bulb, task: I.agents, other: I.tool };
/** One step: its icon, what it was with a file's name in mono, and when. The one it is on has the session's moving mark and says now. */
function Step({ s, now, cwd, at }: { s: AgentStep; now: boolean; cwd: string; at?: RefObject<HTMLLIElement | null> }) {
  const told = toldOthers(s.title);
  const Icon = told ? I.comment : STEP_ICON[s.toolKind];
  // Past what it did and now what it does ("Edited", "Editing"); another language says the title as its own words have it.
  const title = cleanStepTitle(s.title, cwd);
  const words = told ?? stepWords(title, now);
  const file = s.path && !told ? nameOf(s.path) : "";
  const cut = file && words.endsWith(file) ? words.slice(0, -file.length).replace(/\S*\/$/, "") : undefined;
  return (
    <li ref={at} className="lc-squad-step" data-now={now || undefined} data-think={s.toolKind === "think" || undefined} data-bad={s.status === "failed" || undefined}>
      {now ? <StateMark state="working" size={16} label="Working" /> : <Icon size={16} />}
      <span title={tr(s.title, 'Item.title<"tool">')}>
        {cut !== undefined ? (
          <>
            {cut}
            <code>{file}</code>
          </>
        ) : (
          words
        )}
        {s.status === "failed" && <span className="l-sr-only">, it did not work</span>}
      </span>
      {(now || s.at !== undefined) && <time dateTime={s.at !== undefined ? new Date(s.at).toISOString() : undefined}>{now ? "now" : clockAt(s.at!)}</time>}
    </li>
  );
}

/**
  One agent opened: what it was given, its role and how long, then what it did, step by step; under that what it was
  asked in full, whom it sent, what it sent back, and for a pair's sidekick the files its brief changed as Liner Code measured
  them. Its model stands at the bar's end (a team's own agent changes it there), and what can be done to it is in ···. The
  field at the foot reaches it, or the model that sent it where its tool can't take a word.
*/
function AgentView({ thread, crew, it, items, swarm }: { thread: Thread; crew: Crew | null; it: Tool; items: Item[]; swarm: SwarmSnapshot | null }) {
  const providers = useEngine((s) => s.providers);
  const profiles = useEngine((s) => s.agents);
  const cwd = useEngine((s) => s.projects.find((p) => p.id === thread.projectId)?.path ?? "");
  const [say, setSay] = useState("");
  const [asked, setAsked] = useState(false);
  const a = it.agent;
  const side = isSidekick(it);
  const m = swarm?.members.find((x) => x.itemId === it.id && x.state !== "killed");
  const lead = m?.name === "coordinator" || isLeadRow(it);
  // A team's agent is said as its row says it; one a model sent by itself, by its own row in the timeline.
  const row = useMemo(() => (m && swarm ? teamOf(swarm, items).rows.find((r) => r.key === m.name) : undefined), [m, swarm, items]);
  const st = stateOf(it);
  const on = row ? row.kind === "run" || row.kind === "ask" : st === "running";
  const name = m && swarm ? memberName(m, swarm.mode === "swarm") : lead ? LEAD : whoIs(it, providers);
  const now = useMinute(on ? [{ since: row?.since ?? it.at } as JobRow] : []);
  // Who sent it: the agent above it, else the model whose part it came in.
  const parent = a?.parent ? items.find((x): x is Tool => x.id === a.parent && isAgent(x) && !isLeadRow(x)) : undefined;
  const owner = crew?.members.find((x) => {
    const has = (ns: AgentNode[]): boolean => ns.some((n) => n.it.id === it.id || has(n.kids));
    return has(x.agents);
  });
  // One an earlier message sent, still at work: the model whose part of that turn it came in.
  const part = !parent && !owner ? items.findLast((x): x is Turn => x.kind === "turn" && x.turn === it.turn && x.at <= it.at) : undefined;
  const sender = parent ? whoIs(parent, providers) : m ? "the lead" : (owner?.name ?? (part ? (isModelAgent(part.agent) || part.agent === "demo" ? modelLabel(part.model, providers) : agentOf(part.agent, profiles, providers).name) : "the model"));
  const kids = items.filter((x): x is Tool => isAgent(x) && x.agent?.parent === it.id);
  const steps = a?.steps ?? [];
  const earlier = earlierOf(it, steps);
  // While it works the newest step stays in view as it comes, until you scroll up to read back; at the foot again, it follows on.
  const body = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLLIElement>(null);
  const follow = useRef(true);
  const last = steps.at(-1);
  // Its whole chat, where its tool keeps one: it stands in place of the steps, which are only the last of it.
  const chat = useAgentChat(thread.id, it.id, Boolean(a?.chat), on);
  const whole = chat.state === "here";
  useEffect(() => {
    if (follow.current && on && !whole) end.current?.scrollIntoView({ block: "nearest" });
  }, [on, whole, steps.length, last?.status, last?.title]);
  // A chat opens at its end, as a session does.
  useLayoutEffect(() => {
    if (follow.current && whole && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [whole, chat.rows, chat.writing]);
  // An agent whose tool takes a word mid-run (Codex's) hears it at its next step; another's goes to the model that sent it.
  const direct = Boolean(a?.steerable && a.taskId);
  const [heard, setHeard] = useState<string[]>([]);
  const send = () => {
    const text = say.trim();
    if (!text) return;
    setSay("");
    // Not sent: your words come back to the box, unless you have begun others.
    const back = (e: unknown) => (setSay((cur) => cur || text), fail(e));
    // A team's agent is told by name on the board: at work it reads it at its next stop, at rest it is woken by it.
    if (m && !lead) void rpc("swarm.wake", { threadId: thread.id, name: m.name, note: text }).then(() => setHeard((x) => [...x, text])).catch(back);
    else if (direct)
      void rpc("thread.steerAgent", { id: thread.id, item: it.id, text })
        .then((ok) => (ok ? setHeard((x) => [...x, text]) : toast.error(`${name} had finished, so it didn't hear that.`)))
        .catch(back);
    else void rpc("thread.send", { id: thread.id, text: side ? `About the brief you gave your sidekick${a?.task ? ` (${a.task})` : ""}: ${text}` : `About the ${a?.name ?? "other"} agent you sent${a?.task ? ` (${a.task})` : ""}: ${text}`, mode: "steer" }).catch(back);
  };
  const stops = st === "running" && a?.taskId && !lead;
  const steerable = m ? !lead && m.state !== "skipped" : st === "running" && (direct || (!parent && (thread.status === "running" || it.status !== "running")));
  const model = m?.model ?? a?.model;
  const logo = model && (
    <>
      <ModelMark kind={markOf(model)} size={14} />
      {shortModel(modelLabel(model, providers))}
    </>
  );
  const used = [a?.tools ? plural(a.tools, "step") : "", a?.tokens ? `${compact(a.tokens)} tokens` : ""].filter(Boolean).join(" · ");
  const time = timeSaid(on ? (now - (row?.since ?? it.at)) / 1000 : (row?.secs ?? it.seconds));
  const ended = row ? kindWords(row.kind) : ENDED[st];
  const how = unstarted(it) ? "never started" : on ? (row?.kind === "ask" ? kindWords("ask") : it.status !== "running" && !m ? `in the background, ${time} so far` : `${time} so far`) : ended && time ? `${ended} in ${time}` : ended;
  const who = m ? roleSaid(m) || name : `Sent by ${sender}`;
  const back = parent ? `Back to ${whoIs(parent, providers)}` : "Back to the agents";
  // One that goes by its job has it over the pane already.
  const job = row?.job ?? (jobOf(agentTask(it)) || name);
  const report = a?.report ?? (on ? undefined : it.output);
  return (
    <>
      <PaneHead
        lead={
          // Named for where it goes: back to the list, or to the agent that sent it.
          <button type="button" className="lc-pane-tool l-focus" aria-label={back} title={back} onClick={() => showAgent(thread.id, parent ? parent.id : null)}>
            <I.chevL size={16} />
          </button>
        }
        name={name}
        tools={
          <>
            {logo &&
              (m && !lead && m.state !== "skipped" ? (
                <Pop label={`Model for ${name}: ${modelLabel(model, providers)}. Change it`} align="end" triggerClass="lc-squad-model" trigger={logo}>
                  {(close) => <ModelPicker value={m.model} autoFocus onClose={close} onPick={(ref) => (void rpc("swarm.swapModel", { threadId: thread.id, name: m.name, model: ref }).catch(fail), close())} />}
                </Pop>
              ) : (
                <span className="lc-squad-model">{logo}</span>
              ))}
            {(stops || (m && !lead) || used) && (
              <Pop menu align="end" triggerClass={PANE_TOOL} label={`More about ${name}`} trigger={<I.more size={16} />}>
                {(close) => (
                  <>
                    {stops && <Row title="Stop" icon={<I.stopped size={16} />} onPick={() => (close(), press(`stopAgent:${thread.id}:${it.id}`, () => rpc("thread.stopAgent", { id: thread.id, item: it.id }).then((ok) => !ok && toast.error(`${name} has already stopped.`))))} />}
                    {m && !lead && m.state !== "skipped" && (
                      <>
                        {m.state === "working" || m.state === "queued" || m.state === "waiting" ? (
                          <Row title="Put to sleep" note="It rests until someone writes to it" icon={<I.snooze size={16} />} onPick={() => (close(), press(`hibernate:${thread.id}:${m.name}`, () => rpc("swarm.hibernate", { threadId: thread.id, name: m.name })))} />
                        ) : (
                          <Row title="Wake it" icon={<I.play size={16} />} onPick={() => (close(), press(`wake:${thread.id}:${m.name}`, () => rpc("swarm.wake", { threadId: thread.id, name: m.name })))} />
                        )}
                        {m.worktreePath && <Row title="Open its folder" note={[m.branch, os.tilde(m.worktreePath)].filter(Boolean).join("\n")} icon={<I.folder size={16} />} onPick={() => (close(), bridge.openIn(m.worktreePath!, "finder"))} />}
                        <Sep />
                        {/* It can't be woken again, so it asks once more, as Turn it off does. */}
                        <ConfirmRow title="End it" icon={<I.close size={16} />} sure={`End ${name}: it stops for good`} red onConfirm={() => (close(), press(`killWorker:${thread.id}:${m.name}`, () => rpc("swarm.killWorker", { threadId: thread.id, name: m.name }).then(() => showAgent(thread.id, null))))} />
                      </>
                    )}
                    {used && <MenuFoot>{used}</MenuFoot>}
                  </>
                )}
              </Pop>
            )}
          </>
        }
      />
      <div
        ref={body}
        className="lc-squad-body"
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 40;
        }}
      >
        <div className="lc-squad-goal">
          {job !== name && <b>{job}</b>}
          <span>{[who, how].filter(Boolean).join(" · ")}</span>
        </div>
        {whole && <AgentChatView read={chat} on={on} icons={STEP_ICON} />}
        {chat.state === "none" && <p className="lc-squad-none">Its whole chat can't be read any more. These are its last steps.</p>}
        {!whole && earlier > 0 && <p className="lc-squad-none">{plural(earlier, "earlier step")}, no longer kept here</p>}
        {whole ? null : steps.length ? (
          // role="list": WebKit drops a list's role once its bullets are styled away, and VoiceOver stops saying "list, 4 items".
          <ul className="lc-squad-steps" role="list">
            {steps.map((s, i) => (
              <Step key={i} s={s} cwd={cwd} now={on && i === steps.length - 1 && s.status === "running"} at={i === steps.length - 1 ? end : undefined} />
            ))}
          </ul>
        ) : (
          <p className="lc-squad-none">{on ? "No steps yet." : unstarted(it) ? "It was stopped while it waited its turn, so nothing was done." : m && row?.kind === "ring" ? "It has not started yet." : lead ? "The lead's own steps are in the chat." : "Its tool doesn't say what it did, step by step."}</p>
        )}
        <div className="lc-squad-more">
          {(a?.brief || side) && !whole && (
            <>
              <button type="button" className="lc-squad-fold l-focus" aria-expanded={asked} onClick={() => setAsked(!asked)}>
                <I.chevR size={13} />
                {side ? "The brief" : "What it was asked"}
              </button>
              <Unfold open={asked}>
                <div className="lc-cr-brief">{a?.brief ?? agentTask(it)}</div>
              </Unfold>
            </>
          )}
          {/* Its parts are headings, so a screen reader can go from the steps to the report to the files. */}
          {kids.length > 0 && (
            <>
              <div className="lc-cr-h" role="heading" aria-level={3}>It sent {plural(kids.length, "agent")}</div>
              <KidRows thread={thread} kids={kids} />
            </>
          )}
          {/* The chat ends with its report. */}
          {report && !unstarted(it) && !(whole && chat.rows.at(-1)?.kind === "said") && (
            <>
              <div className="lc-cr-h" role="heading" aria-level={3}>Report</div>
              <div className="lc-cr-report">{m && swarm ? leadSaid(report, leadTaken(swarm.members.map((x) => x.name))) : report}</div>
            </>
          )}
          {side && !unstarted(it) && !on && <Measured threadId={thread.id} files={a?.files} frames={a?.frames} />}
          {heard.map((w, i) => (
            <div key={i} className="lc-cr-heard">
              <I.check size={14} />
              <span>“{w}”</span>
              <span className="lc-quiet">{m && !on ? "it wakes for this" : "at its next step"}</span>
            </div>
          ))}
        </div>
      </div>
      {/* One at work in the background past its turn takes a word too: to the model that sent it, as your next message. The box is the surface's foot. */}
      {steerable && (
        <div className="lc-squad-say">
          {/* The message box's field and Send, as every place that writes to an agent has them. */}
          <SendBox value={say} onChange={setSay} label={direct || m ? `Tell ${name} something` : `Tell ${sender} what ${name} should do instead`} placeholder={direct || m ? `Tell ${name} something` : `Tell ${sender} what ${name} should do instead`} onSend={send} />
          {!direct && !m && <p>{`This goes to ${sender}, who can stop ${name} and send a new one.`}</p>}
        </div>
      )}
    </>
  );
}

/** How an agent a model sent ended, before how long it took ("finished in 2m"). */
const ENDED: Record<State, string> = { running: "", done: "finished", failed: "ran into a problem", stopped: "stopped" };

/** The agents this one sent, as rows of the panel. */
function KidRows({ thread, kids }: { thread: Thread; kids: Tool[] }) {
  const providers = useEngine((s) => s.providers);
  const team = sentTeam(kids.map((t) => ({ id: t.id, name: whoIs(t, providers), task: agentTask(t), state: stateOf(t), at: t.at, seconds: t.seconds, model: t.agent?.model, now: running(t) ? agentNow(t) : undefined, stops: false })), false);
  const now = useMinute(team.rows);
  return team.rows.map((r) => <JobLine key={r.key} row={r} team="agents" now={now} big onOpen={() => showAgent(thread.id, r.item!)} />);
}

/**
  What a sidekick's brief changed, as Liner Code measured it from snapshots before and after (its
  report is its own claim). A file opens in Files; unmeasured (no git here), it says so.
*/
function Measured({ threadId, files, frames = [] }: { threadId: string; files?: FileChange[]; frames?: { name: string; path: string }[] }) {
  return (
    <>
      {/* The canvas's frames are measured apart (the snapshot leaves .liner/ out): a brief that only drew says what it drew. */}
      {frames.length > 0 && (
        <>
          <div className="lc-cr-h" role="heading" aria-level={3}>
            Frames it changed<span className="lc-cr-rule" />
            <span>measured</span>
          </div>
          <ul className="lc-cr-files" role="list">
            {frames.map((f) => (
              <li key={f.path}>
                <span className="lc-cr-file" title={f.path}>
                  <span className="lc-cr-fs" data-s="modified">F</span>
                  <span className="lc-cr-fp">{f.name}</span>
                  <span className="lc-cr-fp lc-mono">{f.path}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="lc-cr-h" role="heading" aria-level={3}>
        Files it changed<span className="lc-cr-rule" />
        <span>{files?.length ? <Lines {...sumLines(files)} /> : "measured"}</span>
      </div>
      {!files ? (
        <p className="lc-cr-none">Not measured: this folder couldn't be snapshotted.</p>
      ) : !files.length ? (
        <p className="lc-cr-none">{frames.length ? "No file outside the design's frames." : "None."} Measured from the folder before and after its brief.</p>
      ) : (
        <ul className="lc-cr-files" role="list">
          {files.map((f) => (
            <li key={f.path}>
              <button type="button" className="lc-cr-file l-focus" title={`Open ${f.path}`} aria-label={`${[`${FILE_WORD[f.status] ?? "Modified"}: ${f.path}`, linesSaid(f)].filter(Boolean).join(", ")}. Open it`} onClick={() => window.dispatchEvent(new CustomEvent("lc:open-file", { detail: { path: f.path, threadId } }))}>
                <span className="lc-cr-fs" data-s={f.status}>
                  {f.status === "added" ? "A" : f.status === "deleted" ? "D" : f.status === "renamed" ? "R" : "M"}
                </span>
                <span className="lc-cr-fp lc-mono">{f.path}</span>
                <Lines added={f.added} removed={f.removed} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** What the session has used: tokens, the context, the tools (no money: the Usage and cost page, ⌘⇧U, has that). */
/** SessionUse's view: every tool call and every turn, and no reply's words. */
const isToolOrTurn = (it: Item) => it.kind === "tool" || it.kind === "turn";
function SessionUse({ thread }: { thread: Thread }) {
  const items = useItemsWhere(thread.id, isToolOrTurn);
  const u = thread.usage;
  const tools = items.filter((x) => x.kind === "tool").length;
  const total = <Num as="compact" value={u.inputTokens + u.cacheReadTokens + u.outputTokens} />;
  return (
    <>
      {isPair(thread) ? <PairTokens key={thread.id} thread={thread} total={total} /> : <StillRow icon={<I.usage size={16} />} title="Tokens" end={total} />}
      {/* No Cost and no From cache (line and dot, the owner's ruling on this panel): the Usage and cost page (⌘⇧U) says what a session spent. */}
      {u.contextWindow ? (
        <StillRow icon={<I.chip size={16} />} title="Context" end={<>{compact(u.contextTokens ?? 0)} of {compact(u.contextWindow)}</>} />
      ) : null}
      <StillRow icon={<I.tool size={16} />} title="Tool calls" end={<Num value={tools} />} />
    </>
  );
}

/* ---------- Liner-native Swarm & Teamwork ---------- */

/**
  A Swarm or a Teamwork in the panel, one column at any width from 300 up: who does what (a Swarm by how each stands, a
  Teamwork by who leads, builds and checks), what they tell each other (a Swarm's board), and what each one changed. In the
  bar its views and Pause or Carry on; in ··· what is seldom needed. Its agents' work comes together in the session's folder by
  itself once everyone is done, so nothing here has to be landed: Worktrees says what is ready, and what stands in the way.
*/
function SwarmSurface({ thread, swarm, items, view, onView }: { thread: Thread; swarm: SwarmSnapshot; items: Item[]; view: TeamView; onView: (v: TeamView) => void }) {
  const swarmMode = swarm.mode === "swarm";
  const team = useMemo(() => teamOf(swarm, items), [swarm, items]);
  const now = useMinute(team.rows);
  const workers = swarm.members.filter((m) => m.name !== "coordinator" && m.state !== "killed");
  const at: TeamView = view === "board" && !swarmMode ? "all" : view;
  const label = swarmMode ? "Swarm" : "Teamwork";
  const views: [TeamView, string][] = [["all", "Agents"], ...(swarmMode ? ([["board", "Board"]] as [TeamView, string][]) : []), ["worktrees", "Worktrees"]];
  const most: SwarmMax = swarm.auto ? "auto" : swarm.maxActive;
  const atMost = (close: () => void) => (["auto", 1, 2, 3, 4] as const).map((v) => <Row key={v} title={atOnce(v)} on={most === v} onPick={() => (close(), void rpc("swarm.config", { threadId: thread.id, maxActive: v }).catch(fail))} />);
  return (
    <>
      <PaneHead
        name={label}
        hideName
        shows={
          <div className="lc-squad-views" role="tablist" aria-label={`${label} views`}>
            {views.map(([v, word]) => (
              <button key={v} type="button" role="tab" className="l-focus" aria-selected={at === v || (v === "all" && at === "add")} onClick={() => onView(v)}>
                {word}
              </button>
            ))}
          </div>
        }
        tools={
          <>
            {swarm.paused ? (
              <button type="button" className="lc-squad-pill l-focus" onClick={() => press(`resume:${thread.id}`, () => rpc("swarm.resume", { threadId: thread.id }))}>
                Carry on
              </button>
            ) : (
              canPause(team) && (
                <button type="button" className="lc-squad-pill lc-squad-pause l-focus" aria-label={`Pause the ${label}`} title="Pause: everyone stops until you carry on" onClick={() => press(`stopAll:${thread.id}`, () => rpc("swarm.stopAll", { threadId: thread.id }))}>
                  <I.pause size={16} />
                  <span>Pause</span>
                </button>
              )
            )}
            <Pop menu align="end" triggerClass={PANE_TOOL} label={`More about the ${label}`} trigger={<I.more size={16} />}>
              {(close) => (
                <>
                  {!swarmMode && <Row title="Add an agent" icon={<I.plus size={16} />} onPick={() => (close(), onView("add"))} />}
                  {swarmMode && (
                    <SubMenu title="How many at once" icon={<I.agents size={16} />} value={most === "auto" ? "Auto" : String(most)} label="How many agents work at once">
                      {() => atMost(close)}
                    </SubMenu>
                  )}
                  <Row title="Nudge a stuck agent" note="After a while with no answer" icon={<I.clock size={16} />} sw={swarm.stallMonitor} onPick={() => void rpc("swarm.config", { threadId: thread.id, stallMonitor: !swarm.stallMonitor }).catch(fail)} />
                  {workers.some((m) => m.state === "working" || m.state === "waiting") && <Row title="Put all to sleep" note="Each rests until someone writes to it" icon={<I.snooze size={16} />} onPick={() => (close(), press(`hibernate:${thread.id}`, () => rpc("swarm.hibernate", { threadId: thread.id })))} />}
                  <Sep />
                  {(swarm.plan?.threads.length ?? 0) > 0 && (
                    <SubMenu title="The plan" icon={<I.list size={16} />} label="What the work was split into">
                      {() => swarm.plan!.threads.map((th) => <StillRow key={th.id} title={th.title} tip={[th.goal, th.tasks.map((k) => `@${k}`).join(", ")].filter(Boolean).join("\n")} end={partStands(th.tasks, team)} />)}
                    </SubMenu>
                  )}
                  <UseMenu thread={thread} />
                  <Sep />
                  <ConfirmRow title={swarmMode ? "Turn the swarm off" : "Turn Teamwork off"} sure="Turn it off: every agent stops" icon={<I.close size={16} />} red onConfirm={() => (close(), press(`enable:${thread.id}`, () => rpc("swarm.enable", { threadId: thread.id, enabled: false })))} />
                </>
              )}
            </Pop>
          </>
        }
      />
      {at === "add" ? (
        <AddAgent thread={thread} swarm={swarm} done={() => onView("all")} />
      ) : at === "board" ? (
        <TeamBoard thread={thread} swarm={swarm} />
      ) : at === "worktrees" ? (
        <TeamParts thread={thread} swarm={swarm} team={team} items={items} now={now} />
      ) : (
        <>
          {workers.length ? (
            <div className="lc-squad-body">
              <div className="lc-squad-goal" title={swarm.plan?.goal.line || undefined}>
                <b>{team.goal || thread.title}</b>
                <span>{teamSays(team).words}</span>
                {/* The person's own Stop needs no line: they know they pressed it. */}
                {swarm.paused && swarm.paused.reason !== "stopped" && <span>{pausedWords(swarm)}</span>}
              </div>
              <TeamBar team={team} />
              <TeamGroups thread={thread} team={team} now={now} />
            </div>
          ) : (
            <PaneNote icon={<I.agents size={20} />} title="No agents yet">
              Say in the chat what you want done. The lead splits the work, and each agent shows here with its part.
            </PaneNote>
          )}
          <div className="lc-squad-foot">
            {/* Why the rest wait, where it is this computer's doing and not the lead's. */}
            <span>{swarm.short ? "The rest wait for free memory" : atOnce(most)}</span>
            {swarmMode ? (
              <button type="button" className="lc-squad-pill l-focus" onClick={() => onView("add")}>
                Add an agent
              </button>
            ) : (
              <Pop menu align="end" side="top" triggerClass="lc-squad-pill" label="How many agents work at once" trigger="Change">
                {atMost}
              </Pop>
            )}
          </div>
        </>
      )}
    </>
  );
}

/** How a part of the plan stands, from the agents on it. */
function partStands(names: string[], team: Team) {
  const on = team.rows.filter((r) => names.includes(r.key));
  if (on.some((r) => r.kind === "ask")) return kindWords("ask");
  if (on.some((r) => r.kind === "run")) return "working";
  return on.length > 0 && on.every((r) => r.kind === "tick") ? kindWords("tick") : kindWords("ring");
}

/** A new agent for the team: its name, its role, where it works, what it knows as it starts, and what it is to do. */
function AddAgent({ thread, swarm, done }: { thread: Thread; swarm: SwarmSnapshot; done: () => void }) {
  const [name, setName] = useState("");
  // Unset, it is the engine's own Writer: shown in the window's language, and sent as the engine and the agents know it.
  const [role, setRole] = useState<string>();
  const [ws, setWs] = useState<"share" | "inherit">("share");
  const [fork, setFork] = useState("");
  const [brief, setBrief] = useState("");
  const live = swarm.members.filter((m) => m.state !== "killed");
  const swarmMode = swarm.mode === "swarm";
  const [adding, setAdding] = useState(false);
  const add = () => {
    if (!name.trim() || !brief.trim()) return toast.error("Give it a short name and say what it is to do.");
    setAdding(true);
    press(`addWorker:${thread.id}`, () => rpc("swarm.addWorker", { threadId: thread.id, name: name.trim(), role: role?.trim() || "Writer", workspace: ws, mode: ws === "share" ? "write" : "read", brief: brief.trim(), ...(fork ? { fork } : {}) }).then(done).finally(() => setAdding(false)));
  };
  return (
    <>
      <div className="lc-squad-body">
        <div className="lc-squad-goal">
          <b>Add an agent</b>
          <span>It starts as soon as there is room for one more.</span>
        </div>
        <div className="lc-squad-form">
          <div className="lc-sw-fgrid">
            <input type="text" className="lc-sw-in l-focus" autoFocus aria-label="Its name" placeholder="Name, like tests" value={name} onChange={(e) => setName(e.target.value)} />
            <input type="text" className="lc-sw-in l-focus" aria-label="Its role" placeholder="Role, like Writer" value={role ?? WRITER_SAID} onChange={(e) => setRole(e.target.value)} />
          </div>
          <textarea rows={4} className="lc-sw-in l-focus" aria-label="What it is to do" placeholder="What it is to do, and what done looks like" value={brief} onChange={(e) => setBrief(e.target.value)} />
        </div>
        {/* A choice among several is a row with its value and a menu, never a segmented control or a native select. */}
        <Pop menu triggerClass={PANE_ROW} label="Where it works" trigger={<PaneRowIn icon={<I.branch size={14} />} value={ws === "share" ? "A copy of its own" : "This folder, reads only"} quiet opens>Where it works</PaneRowIn>}>
          {(close) => (
            <>
              <Row title="A copy of its own" note="It writes there, and its work joins yours when everyone is done" on={ws === "share"} onPick={() => (close(), setWs("share"))} />
              <Row title="This folder, reads only" on={ws === "inherit"} onPick={() => (close(), setWs("inherit"))} />
            </>
          )}
        </Pop>
        {live.length > 0 && (
          <Pop menu triggerClass={PANE_ROW} label="What it knows as it starts" trigger={<PaneRowIn icon={<I.fork size={14} />} value={fork ? postWho(fork) : "Nothing"} quiet opens>What it knows</PaneRowIn>}>
            {(close) => (
              <>
                <Row title="Nothing: it starts fresh" on={!fork} onPick={() => (close(), setFork(""))} />
                {live.map((m) => (
                  <Row key={m.name} title={`What ${memberName(m, true)} knows`} on={fork === m.name} onPick={() => (close(), setFork(m.name))} />
                ))}
              </>
            )}
          </Pop>
        )}
      </div>
      <div className="lc-squad-foot">
        <button type="button" className="lc-squad-pill l-focus" onClick={done}>
          Cancel
        </button>
        <button type="button" className="lc-squad-pill l-focus" data-ink disabled={adding} onClick={add}>
          {swarmMode ? "Add it to the swarm" : "Add it to the team"}
        </button>
      </div>
    </>
  );
}

/** What they tell each other: who, to whom and when, in the order it was said, with a field that writes to all of them, or to one by name. */
function TeamBoard({ thread, swarm }: { thread: Thread; swarm: SwarmSnapshot }) {
  const [channel, setChannel] = useState("all");
  const [draft, setDraft] = useState("");
  const channels = useMemo(() => [...new Set(["main", ...swarm.posts.map((p) => p.channel)])], [swarm.posts]);
  const posts = channel === "all" ? swarm.posts : swarm.posts.filter((p) => p.channel === channel);
  // The newest is at the foot, so the board opens there and stays there as more is said, unless you scrolled up to read.
  const body = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  useLayoutEffect(() => {
    if (stuck.current && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [posts.length, channel]);
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    stuck.current = true;
    void rpc("swarm.post", { threadId: thread.id, text, ...(channel !== "all" ? { channel } : {}) }).catch((e) => (setDraft((cur) => cur || text), fail(e)));
  };
  const taken = leadTaken(swarm.members.map((m) => m.name));
  const markFor = (p: SwarmPost) => {
    const m = swarm.members.find((x) => x.name === p.from);
    return m ? <ModelMark kind={markOf(m.model)} size={12} /> : p.from === "you" ? <I.person size={13} /> : <I.markMono size={12} />;
  };
  return (
    <>
      {posts.length === 0 && channel === "all" ? (
        <PaneNote icon={<I.comment size={20} />} title="Nothing said yet">What the agents tell each other shows here, and you can write to all of them.</PaneNote>
      ) : (
        <div
          ref={body}
          className="lc-squad-body"
          data-list
          onScroll={(e) => {
            const el = e.currentTarget;
            stuck.current = el.scrollHeight - el.clientHeight - el.scrollTop < 40;
          }}
        >
          {channels.length > 1 && (
            <Pop menu triggerClass={PANE_ROW} label="Which channel" trigger={<PaneRowIn icon={<I.comment size={14} />} value={channel === "all" ? "All" : `#${channel}`} quiet opens>Channel</PaneRowIn>}>
              {(close) => [{ value: "all", label: "All" }, ...channels.map((c) => ({ value: c, label: `#${c}` }))].map((c) => <Row key={c.value} title={c.label} on={channel === c.value} onPick={() => (close(), setChannel(c.value))} />)}
            </Pop>
          )}
          {posts.map((p) => (
            <article key={p.seq} className="lc-squad-post">
              <span>
                {markFor(p)}
                <b>{postWho(p.from)}</b>
                <em>
                  to {postTo(p)}
                  {p.channel !== "main" && ` in #${p.channel}`}
                </em>
              </span>
              <time dateTime={new Date(p.at).toISOString()}>{clockAt(p.at)}</time>
              <p>{leadSaid(p.from === "system" ? tr(postText(p)) : postText(p), taken)}</p>
            </article>
          ))}
        </div>
      )}
      <div className="lc-squad-say">
        <SendBox value={draft} onChange={setDraft} label="Write to the team. A name with @ reaches that one, and wakes it" placeholder="Write to the team" onSend={send} />
      </div>
    </>
  );
}

/** How many files a finished part shows before they fold. */
const FILES_SHOWN = 8;

/** What each one changed, a part each; over them how it all comes together, and what stands in the way when it can't. */
function TeamParts({ thread, swarm, team, items, now }: { thread: Thread; swarm: SwarmSnapshot; team: Team; items: Item[]; now: number }) {
  const parts = swarm.members.filter((m) => m.name !== "coordinator" && m.state !== "killed" && m.workspace === "share" && !team.rows.some((r) => r.key === m.name && r.extra));
  return (
    <div className="lc-squad-body" data-list>
      {swarm.gather && <Gathered thread={thread} swarm={swarm} />}
      {!parts.length ? (
        <PaneNote icon={<I.branch size={20} />} title="Nothing changed yet">Each agent that writes works in a copy of its own. What it changes shows here.</PaneNote>
      ) : (
        parts.map((m) => {
          const row = team.rows.find((r) => r.key === m.name);
          const it = items.find((x): x is Tool => x.id === m.itemId && isAgent(x));
          return row && <Part key={m.name} thread={thread} team={team} m={m} row={row} wrote={writtenSoFar(it?.agent?.steps)} now={now} />;
        })
      )}
    </div>
  );
}

function Part({ thread, team, m, row, wrote, now }: { thread: Thread; team: Team; m: SwarmMember; row: JobRow; wrote: string[]; now: number }) {
  const done = row.kind === "tick" || row.kind === "stop";
  const files: { path: string; status: FileChange["status"]; added?: number; removed?: number }[] = m.files?.length ? m.files : wrote.map((path) => ({ path: m.worktreePath && path.startsWith(`${m.worktreePath}/`) ? path.slice(m.worktreePath.length + 1) : path, status: "modified" as const }));
  const sums = m.files?.length ? sumLines(m.files) : undefined;
  const folds = !done || files.length > FILES_SHOWN;
  const [open, setOpen] = useState(false);
  const list = (
    <ul className="lc-squad-files" role="list">
      {files.map((f) => {
        const [name, ...up] = f.path.split("/").reverse();
        const words = (
          <>
            <i>{changeLetter(f.status)}</i>
            <span>
              {name}
              {up.length > 0 && <u>{up.reverse().join("/")}</u>}
            </span>
            {f.added !== undefined && <Lines added={f.added} removed={f.removed ?? 0} />}
          </>
        );
        const said = [`${FILE_WORD[f.status] ?? "Modified"}: ${f.path}`, f.added !== undefined ? linesSaid({ added: f.added, removed: f.removed ?? 0 }) : ""].filter(Boolean).join(", ");
        return (
          <li key={f.path}>
            {/* Only what is in the session's folder can be opened from it. */}
            {m.landed && f.status !== "deleted" ? (
              <button type="button" className="lc-squad-file l-focus" title={f.path} aria-label={`${said}. Open it`} onClick={() => window.dispatchEvent(new CustomEvent("lc:open-file", { detail: { path: f.path, threadId: thread.id } }))}>
                {words}
              </button>
            ) : (
              <div className="lc-squad-file" title={f.path} aria-label={said}>
                {words}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
  return (
    <section className="lc-squad-part" aria-label={row.job}>
      <JobLine row={row} team={team.kind} now={now} big onOpen={row.item ? () => showAgent(thread.id, row.item!) : undefined} />
      {!files.length ? (
        <p className="lc-squad-none">{noFiles(m, done)}</p>
      ) : folds ? (
        <>
          <button type="button" className="lc-squad-file l-focus" aria-expanded={open} onClick={() => setOpen(!open)}>
            <i>
              <I.chevR size={11} />
            </i>
            <span>{filesSaid(files.length, done)}</span>
            {sums && <Lines {...sums} />}
          </button>
          <Unfold open={open}>{list}</Unfold>
        </>
      ) : (
        list
      )}
    </section>
  );
}

/** How the parts come together in the session's folder. It happens by itself; only when it can't does it ask, with what to do about it. */
function Gathered({ thread, swarm }: { thread: Thread; swarm: SwarmSnapshot }) {
  const g = swarm.gather!;
  const [trying, setTrying] = useState(false);
  const folder = folderInTheWay(swarm);
  if (g.state === "asks")
    return (
      <section className="lc-squad-gather" data-s="asks" role="alert">
        <I.hand size={16} />
        <div>{g.text ? tr(g.text) : "The parts could not be put together."}</div>
        <div className="lc-squad-acts">
          <button
            type="button"
            className="lc-squad-pill l-focus"
            data-ink
            disabled={trying}
            onClick={() => {
              setTrying(true);
              void rpc("swarm.gather", { threadId: thread.id })
                .catch(fail)
                .finally(() => setTrying(false));
            }}
          >
            Try again
          </button>
          {folder && (
            <button type="button" className="lc-squad-pill l-focus" title={os.tilde(folder)} onClick={() => bridge.openIn(folder, "finder")}>
              Open the folder
            </button>
          )}
        </div>
      </section>
    );
  if (g.state !== "ready")
    return (
      <section className="lc-squad-gather" data-s="busy" role="status">
        <StateMark state="working" size={16} />
        <div>Putting it together</div>
        {g.state === "sorting" && g.files?.length ? <p>{`Two agents changed the same lines in ${andList(g.files.map(nameOf))}. The lead joins them.`}</p> : null}
      </section>
    );
  return (
    <section className="lc-squad-gather" data-s="ready" role="status">
      <I.merge size={16} />
      <div>{g.left?.length ? "Ready, with something left out" : "Everything is ready"}</div>
      {/* True after you commit too: this part stays until the next round. */}
      <p>{g.count ? `${plural(g.count, "file")} came into your folder. Nothing was committed for you.` : "It is in your folder. Nothing was committed for you."}</p>
      {g.left?.map((l) => (
        <p key={l.name}>
          {postWho(l.name)} was left out: {tr(l.why)}
        </p>
      ))}
    </section>
  );
}
