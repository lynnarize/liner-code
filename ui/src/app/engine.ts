/*
  The app's view of the engine: one store fed by the event stream, and rpc() for commands.
  The engine owns the state; this keeps a copy and applies each event to it. Text deltas arrive
  many times a second, so listeners hear about changes once per frame.
*/
import { useEffect, useSyncExternalStore } from "react";
import { isAwake, whenAsleep } from "./session-state";
import { NO_APPS, WAKE_RUNS_MAX } from "@contracts";
import type { AddonInfo, AgentProfile, AlwaysOn, AppsStatus, Bot, BotAsk, BotBackup, BotFolder, BotGroup, BotHold, BotPlan, BotRoutine, BotServer, BotsPause, BotTalk, BotTask, BotWait, Computer, DesksStatus, EngineEvent, InstaboxState, Item, LibraryItem, MoveState, Project, ProviderInfo, Routine, RoutineRun, RpcErrorCode, RpcMethod, RpcParams, RpcResult, ServerBot, ServerLink, ServerRun, Settings, SidebarGroup, SwarmSnapshot, Thread, Trip, TripStray, ToolLimits, Updates, WakeRun } from "@contracts";
import { PLACE, placeBase } from "./place.ts";
import { WAYS } from "./key-gate.ts";
import { projectSaid } from "./no-project.ts";
import { oneAsk } from "./one-ask.ts";
import { titled } from "./security-title.ts";
import { tr } from "./lang.ts";
import { setEngineUp } from "./bots/away-time.ts";

declare global {
  interface Window {
    /** Set by the macOS shell: where the engine is and the token it expects. */
    __LINER__?: { base?: string; token?: string; machine?: string; user?: string; language?: string };
    /** The event stream as the page's head asked for it, before any of this was read (ui/index.html): the first connect's. */
    __LC_EVENTS__?: { cut: AbortController; answer: Promise<Response> };
  }
}

export type EngineState = {
  connected: boolean;
  ready: boolean;
  version: string;
  home: string;
  /** The system this page's engine runs on (Snapshot.platform). */
  platform?: string;
  projects: Project[];
  /** Your sessions. Side chats are kept apart (`sides`), so no list of sessions shows them. */
  threads: Thread[];
  sides: Thread[];
  /**
    Bots' own chats (Thread.bot), kept apart as side chats are, so no list of sessions, count or search of them holds one: the
    Bots list opens them. threadOf finds them.
  */
  chats: Thread[];
  /** Your bots, the deleted ones included (Bot.retired: their name and face stay on the work they did; liveBots leaves them out). */
  bots: Bot[];
  /** The work bots were asked for, going, in line and ended. */
  botTasks: BotTask[];
  /**
    Group chats of 1 to 6 bots and maybe the helper (BotGroup), the ended ones included: Undo brings one back. Their chats
    (Thread.room) and the members' seats in them (Thread.seat) are in `chats` with the bots' own, so no list of sessions holds one.
  */
  botGroups: BotGroup[];
  /** Your folders in the Bots list, in your order, each with its bots (contracts BotFolder). */
  botFolders: BotFolder[];
  /** Asks between bots in groups (BotAsk): a group's words show them as they happen; this keeps how each stands. */
  botAsks: BotAsk[];
  /** Plans bots made in their own chats, and what went between bots there since you last wrote (BotPlan, BotTalk). */
  botPlans: BotPlan[];
  botTalks: BotTalk[];
  /** Bots' routines, the waits a local command ends, and the log of their wakes (contracts/src/wakes.ts), for a bot's page and its chat. */
  botRoutines: BotRoutine[];
  botWaits: BotWait[];
  /** All bots paused, and what bots wait for (contracts/src/bot-safety.ts). */
  botsPause?: BotsPause;
  botHolds: BotHold[];
  wakeRuns: WakeRun[];
  /** The apps bots may use, through the person's own Composio account, and how that account stands (contracts/src/apps.ts). */
  apps: AppsStatus;
  /** The bots' computers: whether this engine has them, and those that are awake (contracts/src/desk.ts). */
  desks: DesksStatus;
  agents: AgentProfile[];
  providers: ProviderInfo[];
  settings: Settings;
  keys: string[];
  groups: SidebarGroup[];
  routines: Routine[];
  /** Recent routine runs, newest first. */
  runs: RoutineRun[];
  /** Liner Code's release and the agent tools' versions, and how their updates are going. */
  updates: Updates;
  /** Each tool's plan windows (5-hour, weekly), as the engine last asked them. */
  limits: ToolLimits[];
  /** Your add-ons, and whether this run started without them. */
  addons: AddonInfo[];
  addonsOff: boolean;
  /** Timelines of the threads that have been opened. */
  items: Record<string, Item[]>;
  /** Loaded Liner-native Swarm snapshots, keyed by thread id. */
  swarms: Record<string, SwarmSnapshot | null>;
  /**
    The other computers that report here (contracts/src/computers.ts), for the rows and chats of their mirrored sessions and
    Settings › Environments. Not in the snapshot: read once on each connect, then kept by the `computers` event.
  */
  computers: Computer[];
  /**
    The Library (contracts/src/library.ts), newest first: what agents made that you can open. Not in the snapshot: read at
    each hello and again when the engine says it changed (`library`), so the sidebar's "2 new" is live without the page.
    `libraryCounting` while the engine still reads older sessions the first time.
  */
  library: LibraryItem[];
  libraryCounting: boolean;
  /**
    Which engine this page talks to (place.ts): "" for this Mac's, as every window's own page does, or a server's id in the page
    that shows what lives there (bots/ServerFrame.tsx). It never changes while the page lives.
  */
  place: string;
  /** Set when this page's engine is a server's (Snapshot.server): what it shows says so, and Land pushes there. */
  server?: { name: string; zone: string };
  /**
    Your servers, as the Mac's engine keeps them (contracts/src/servers.ts), how each one's tunnel stands, the runs of adding or
    updating one, and the moves under way. Not in the snapshot: read from the Mac's engine on each connect and kept by its events,
    and read again every few seconds in a server's page, whose engine doesn't send the Mac's events. A server's
    engine has none of them ("Servers aren't available here."): they stay empty.
  */
  servers: BotServer[];
  serverLinks: Record<string, ServerLink>;
  /** The list of servers was read once: before that, one that isn't in it may only not have come yet. */
  serversRead?: true;
  serverRuns: Record<string, ServerRun>;
  moves: MoveState[];
  /** What this Mac has of the bots that live on servers (contracts/src/servers.ts BotBackup), from its own engine as the servers are; unset until it said, so that nothing is called missing before. */
  backups?: BotBackup[];
  /** Sessions on their way to a server, there, or back (contracts/src/trips.ts), and whether they go by themselves as this Mac sleeps. */
  trips: Trip[];
  tripsOn: boolean;
  /** Sessions a server holds that this computer doesn't know, or that live here too. */
  tripStrays: TripStray[];
  /** Whether the Mac's engine answered its last servers.list, in a server's page (undefined before it first did). */
  macAnswers?: boolean;
  /** Your Instabox account and the computers made there (contracts/src/instabox.ts), as the Mac's engine keeps them; unset until it said, or on an engine without it. */
  instabox?: InstaboxState;
  /** Which computer keeps your bots on, how each bot stands with it, and what you wrote to one on its way (contracts/src/always-on.ts), as the Mac's engine keeps it; unset until it said, or on an engine without it. */
  alwaysOn?: AlwaysOn;
  /** The bots living on each server and what each is doing (servers.bots), for the rows of the bots that moved there. */
  serverBots: Record<string, ServerBot[]>;
};

/** This Mac's own engine, whichever this page talks to: servers.* and the moves are its own. */
const macBase = () => window.__LINER__?.base ?? "";
/** The engine this page talks to (place.ts PLACE, set for good by its address): the Mac's, or a server's through the Mac's (`/remote/<id>`), which swaps in the server's token. */
const base = () => placeBase(macBase(), PLACE);
const token = () => window.__LINER__?.token ?? "liner-dev";

let state: EngineState = {
  connected: false,
  ready: false,
  version: "",
  home: "",
  projects: [],
  threads: [],
  sides: [],
  chats: [],
  bots: [],
  botTasks: [],
  botGroups: [],
  botFolders: [],
  botAsks: [],
  botPlans: [],
  botTalks: [],
  botRoutines: [],
  botWaits: [],
  botHolds: [],
  wakeRuns: [],
  apps: NO_APPS,
  desks: { list: [] },
  agents: [],
  providers: [],
  settings: { onboarded: true, claudeBilling: "plan", settleDays: 0, notify: true, guardDestructive: true, defaultAccess: "ask", worktrees: false, branchPrefix: "liner/", badge: true },
  keys: [],
  groups: [],
  routines: [],
  runs: [],
  updates: { checking: false, app: { current: "", state: "idle", can: "source" }, tools: [], dismissed: {} },
  limits: [],
  addons: [],
  addonsOff: false,
  items: {},
  swarms: {},
  computers: [],
  library: [],
  libraryCounting: false,
  place: PLACE,
  servers: [],
  serverLinks: {},
  serverRuns: {},
  moves: [],
  trips: [],
  tripsOn: false,
  tripStrays: [],
  serverBots: {},
};
const listeners = new Set<() => void>();
/** Counts `computers` events, so a list read on connect that answers after one is known to be older. */
let computersAt = 0;
// A mirrored session whose computer sleeps isn't live anywhere (session-state.ts asleepNow); one whose computer isn't known yet is left as it says.
whenAsleep((t) => {
  const c = state.computers.find((x) => x.id === t.remote?.computerId);
  return Boolean(c) && !isAwake(c);
});

/*
  Text deltas wait for the frame and go in together: a reply streaming a hundred tokens a second
  copies its timeline once a frame, not once a token. Any other event takes them first, so
  nothing lands out of order.
*/
const deltas = new Map<string, Map<string, string>>();
function takeDeltas() {
  if (!deltas.size) return;
  const items = { ...state.items };
  for (const [threadId, texts] of deltas) {
    const list = items[threadId];
    if (!list) continue;
    const next = list.slice();
    for (const [itemId, text] of texts) {
      // The item that streams is nearly always the last one.
      const i = next.findLastIndex((x) => x.id === itemId);
      const it = next[i];
      if (it && (it.kind === "text" || it.kind === "reasoning")) next[i] = { ...it, text: it.text + text };
    }
    items[threadId] = next;
  }
  deltas.clear();
  set({ items });
}

// Listeners hear once per frame. A window that is hidden or covered paints no frames, so a timer
// stands in: the Dock badge and notifications keep up while you're in another app.
let pending = false;
let frame = 0;
let timer = 0;
const flush = () => {
  takeDeltas();
  if (!pending) return;
  pending = false;
  cancelAnimationFrame(frame);
  clearTimeout(timer);
  for (const l of listeners) l();
};
const notify = () => {
  if (pending) return;
  pending = true;
  frame = requestAnimationFrame(flush);
  timer = window.setTimeout(flush, 100);
};
const set = (patch: Partial<EngineState>) => {
  // While you were away counts the person as here only while this engine answers.
  if (patch.connected !== undefined && patch.connected !== state.connected) setEngineUp(patch.connected);
  state = { ...state, ...patch };
  notify();
};

const upsert = <T extends { id: string }>(list: T[], x: T) => {
  const i = list.findIndex((y) => y.id === x.id);
  if (i < 0) return [...list, x];
  const next = list.slice();
  next[i] = x;
  return next;
};

type NotifyEvent = Extract<EngineEvent, { type: "notify" }>;
const notifyListeners = new Set<(e: NotifyEvent) => void>();
export const onNotify = (fn: (e: NotifyEvent) => void) => {
  notifyListeners.add(fn);
  return () => notifyListeners.delete(fn);
};

/*
  Streams that don't belong in the state: terminal output, device logs, sessions that settled, an
  agent using a Browser, a design's file changing, Liner Design's canvas (a design file changed, who
  is drawing which frame, a picture being made), Liner Security's findings and scans changing, Regenerate titles going through its sessions. A design shown (an item) goes to the state and
  here too, so the session can bring its Design surface up.
*/
type Stream = Extract<EngineEvent, { type: "term" | "term.exit" | "devlog" | "launch" | "settled" | "agent.browser" | "design.changed" | "panel.ai" | "canvas.changed" | "canvas.presence" | "pictures.progress" | "security.changed" | "security.scan" | "commands" | "mcp" | "computers" | "vault" | "imports" | "titles" }> | Extract<EngineEvent, { type: "item" }>;
const streamListeners = new Set<(e: Stream) => void>();
export const onStream = (fn: (e: Stream) => void) => {
  streamListeners.add(fn);
  return () => void streamListeners.delete(fn);
};

/**
  Timelines being fetched, and what came for them meanwhile. Each event is numbered (`seq`); once the
  timeline is in, only those after the moment it was read are applied, so none is lost or applied twice.
*/
type Numbered = EngineEvent & { seq?: number };
const loading = new Map<string, { events: Numbered[]; done: Promise<void>; mark: object }>();
/** Every timeline asked for, so one whose fetch failed is fetched again on reconnect. */
const wanted = new Set<string>();
/** Where each fetched timeline was read: an event numbered at or before it is already in it, however late it comes. */
const cursor = new Map<string, number>();
/*
  Which timelines are on screen: how many readers (useItems, useItemsWhere) hold each one now. A
  reconnect fetches those again at once and the rest one after another; and of the rest only the
  newest KEEP stay, so a day of opening sessions doesn't keep every timeline in the window for good.
  One let go is fetched again when it's next opened.
*/
const held = new Map<string, number>();
/** When each timeline was last let go by its last reader (or fetched), for which goes first. */
const touched = new Map<string, number>();
const KEEP = 20;
/*
  Timelines the app let go of itself (letGoOld, or one asked for that a reconnect gave up on): a reader
  that comes on screen for one asks for it again (holdItems), since whoever fetched it first may have
  done so once, in an effect that doesn't run again. Asked for once per reader that mounts, never per
  render, so one that fails to load isn't asked for again until something new shows it.
*/
const dropped = new Set<string>();
let pruning = 0;
function letGoOld() {
  pruning = 0;
  const idle = Object.keys(state.items).filter((id) => !held.has(id) && !loading.has(id));
  if (idle.length <= KEEP) return;
  idle.sort((a, b) => (touched.get(a) ?? 0) - (touched.get(b) ?? 0));
  const items = { ...state.items };
  for (const id of idle.slice(0, idle.length - KEEP)) {
    delete items[id];
    forgetTimeline(id);
    dropped.add(id);
  }
  set({ items });
}
/** What the app keeps for a timeline besides the timeline itself. */
function forgetTimeline(id: string) {
  wanted.delete(id);
  loading.delete(id);
  cursor.delete(id);
  deltas.delete(id);
  touched.delete(id);
  dropped.delete(id);
  for (const m of views.values()) m.delete(id);
}
/** A reader of a timeline came on screen (an effect, so it's counted once it's there) and, from its clean-up, went. */
function holdItems(threadId: string) {
  held.set(threadId, (held.get(threadId) ?? 0) + 1);
  // One the app let go comes back for the reader that shows it (`dropped`, above).
  if (dropped.has(threadId) && !state.items[threadId] && !loading.has(threadId)) void loadItems(threadId).catch(() => {});
  return () => {
    const n = (held.get(threadId) ?? 1) - 1;
    if (n > 0) return void held.set(threadId, n);
    held.delete(threadId);
    touched.set(threadId, Date.now());
    // A moment later, so the session opened in its place has taken hold of its own first.
    if (!pruning) pruning = window.setTimeout(letGoOld, 1000);
  };
}
/** After a reconnect, the timelines no one is looking at are fetched again one at a time, not all at once. */
let catchingUp = 0;
async function catchUp(ids: string[]) {
  const round = ++catchingUp;
  for (const id of ids) {
    if (round !== catchingUp) return;
    // Opened meanwhile (fetched as it opened), or let go since: nothing to do.
    if (!state.items[id] || cursor.has(id) || loading.has(id)) continue;
    await loadItems(id, true).catch(() => {});
  }
}

function apply(e: Numbered) {
  if (e.type !== "delta") takeDeltas();
  if ((e.type === "item" || e.type === "delta" || e.type === "timeline") && (e.seq ?? Infinity) <= (cursor.get(e.threadId) ?? -1)) return;
  if ((e.type === "item" || e.type === "delta" || e.type === "timeline") && loading.has(e.threadId)) {
    loading.get(e.threadId)!.events.push(e);
    return;
  }
  switch (e.type) {
    case "hello": {
      const s = e.snapshot;
      // A reconnect starts from the snapshot; timelines held are fetched again, and show as they were meanwhile.
      // A session that's gone takes its timeline with it, rather than being asked for again on every reconnect.
      const there = new Set(s.threads.map((t) => t.id));
      const open = [...new Set([...Object.keys(state.items), ...wanted])].filter((id) => there.has(id));
      for (const id of wanted) if (!there.has(id)) wanted.delete(id);
      for (const id of dropped) if (!there.has(id)) dropped.delete(id);
      const kept = Object.fromEntries(Object.entries(state.items).filter(([id]) => there.has(id)));
      // A restarted engine numbers its events from 0 again; each timeline gets a fresh cursor when it's fetched again below.
      // Until then one has none, so opening it fetches it (loadItems). The teams held go too: useSwarm asks for one it holds
      // nothing for, and a team kept from before the gap would show as it was then.
      cursor.clear();
      set({ items: kept, swarms: {}, connected: true, ready: true, version: s.version, home: s.home, platform: s.platform, projects: s.projects.map(named), threads: s.threads.filter((t) => !t.sideOf && !t.bot && !t.room && !t.seat).map(titled), sides: s.threads.filter((t) => t.sideOf), chats: s.threads.filter((t) => (t.bot || t.room || t.seat) && !t.sideOf), bots: s.bots ?? [], botTasks: s.botTasks ?? [], botGroups: s.botGroups ?? [], botFolders: s.botFolders ?? [], botAsks: s.botAsks ?? [], botPlans: s.botPlans ?? [], botTalks: s.botTalks ?? [], botRoutines: s.botRoutines ?? [], botWaits: s.botWaits ?? [], wakeRuns: s.wakeRuns ?? [], botsPause: s.botsPause, botHolds: s.botHolds ?? [], apps: s.apps ?? NO_APPS, desks: s.desks ?? { list: [] }, trips: s.trips ?? [], tripsOn: s.tripsOn ?? false, tripStrays: s.tripStrays ?? [], agents: s.agents, providers: s.providers, settings: s.settings, keys: s.keys, groups: s.groups ?? [], routines: s.routines ?? [], runs: [...(s.runs ?? [])].sort((a, b) => b.at - a.at), ...(s.updates ? { updates: s.updates } : {}), limits: s.limits ?? [], addons: s.addons ?? [], addonsOff: s.addonsOff ?? false, server: s.server });
      // What's on screen at once; the rest after it, one at a time, newest first. One asked for that never came and that nobody shows waits until something shows it (`dropped`).
      for (const id of open) if (held.has(id)) void loadItems(id, true).catch(() => {});
      // A fetch still out from before the gap would land a read from then as current, with its old cursor, and the cursor
      // then keeps it from being fetched again: it's asked for again (`again`, a new mark, so the old answer is thrown away).
      for (const id of open) if (!held.has(id) && loading.has(id)) void loadItems(id, true).catch(() => {});
      const rest = open.filter((id) => !held.has(id) && kept[id]).sort((a, b) => (touched.get(b) ?? 0) - (touched.get(a) ?? 0));
      for (const id of open) if (!held.has(id) && !kept[id] && !loading.has(id)) wanted.delete(id), dropped.add(id);
      void catchUp(rest);
      // An event that comes before this read answers is newer than the answer, which is then dropped.
      const asked = computersAt;
      void rpc("computers.list", {})
        .then((computers) => asked === computersAt && set({ computers }))
        .catch(() => {});
      readLibrary();
      // This Mac's servers and moves, from its own engine; a server's page reads them on its own clock (watchMac).
      if (!PLACE) readServers();
      if (!PLACE) readInstabox();
      if (!PLACE) readAlwaysOn();
      return;
    }
    case "project":
      return set({ projects: upsert(state.projects, named(e.project)) });
    case "project.removed":
      return set({ projects: state.projects.filter((p) => p.id !== e.id), threads: state.threads.filter((t) => t.projectId !== e.id), sides: state.sides.filter((t) => t.projectId !== e.id), chats: state.chats.filter((t) => t.projectId !== e.id) });
    case "thread":
      gone.delete(e.thread.id);
      // A side chat comes out of the session list if it was ever there.
      if (e.thread.sideOf) {
        const sides = upsert(state.sides, e.thread);
        return set(state.threads.some((t) => t.id === e.thread.id) ? { sides, threads: state.threads.filter((t) => t.id !== e.thread.id) } : { sides });
      }
      // A bot's chat, a group's (it has `bot` too, its lead) and a member's seat in a group are never in the session list.
      if (e.thread.bot || e.thread.room || e.thread.seat) return set({ chats: upsert(state.chats, e.thread) });
      return set({ threads: upsert(state.threads, titled(e.thread)) });
    case "thread.removed": {
      gone.add(e.id);
      // A session deleted for good (or a side chat let go) goes, with its timeline; an archived one comes as "thread".
      forgetTimeline(e.id);
      const { [e.id]: _gone, ...items } = state.items;
      const { [e.id]: _swGone, ...swarms } = state.swarms;
      return set({ threads: state.threads.filter((t) => t.id !== e.id), sides: state.sides.filter((t) => t.id !== e.id && t.sideOf !== e.id), chats: state.chats.filter((t) => t.id !== e.id), items, swarms });
    }
    case "item": {
      if (e.item.kind === "design") for (const fn of streamListeners) fn(e);
      const list = state.items[e.threadId];
      if (!list) return;
      return set({ items: { ...state.items, [e.threadId]: upsert(list, e.item) } });
    }
    case "timeline":
      if (!state.items[e.threadId]) return;
      return set({ items: { ...state.items, [e.threadId]: e.items } });
    case "delta": {
      if (!state.items[e.threadId]) return;
      let texts = deltas.get(e.threadId);
      if (!texts) deltas.set(e.threadId, (texts = new Map()));
      texts.set(e.itemId, (texts.get(e.itemId) ?? "") + e.text);
      return notify();
    }
    case "agents":
      return set({ agents: e.agents });
    case "providers":
      return set({ providers: e.providers });
    case "settings":
      return set({ settings: e.settings });
    case "keys":
      return set({ keys: e.keys });
    case "notify":
      for (const fn of notifyListeners) fn(e);
      return;
    case "groups":
      return set({ groups: e.groups });
    case "routine":
      return set({ routines: upsert(state.routines, e.routine) });
    case "routine.removed":
      return set({ routines: state.routines.filter((r) => r.id !== e.id), runs: state.runs.filter((r) => r.routineId !== e.id) });
    case "run": {
      const i = state.runs.findIndex((r) => r.id === e.run.id);
      const runs = i < 0 ? [e.run, ...state.runs].slice(0, 200) : state.runs.map((r) => (r.id === e.run.id ? e.run : r));
      return set({ runs });
    }
    case "updates":
      return set({ updates: e.updates });
    case "limits":
      return set({ limits: e.tools });
    case "addons":
      return set({ addons: e.addons, addonsOff: e.off });
    case "swarm.changed":
      return set({ swarms: { ...state.swarms, [e.threadId]: e.snapshot } });
    case "term":
    case "term.exit":
    case "devlog":
    case "launch":
    case "settled":
    case "agent.browser":
    case "design.changed":
    case "panel.ai":
    case "canvas.changed":
    case "canvas.presence":
    case "pictures.progress":
    case "security.changed":
    case "security.scan":
    case "commands":
    case "mcp":
    case "vault":
    case "imports":
    case "titles":
      for (const fn of streamListeners) fn(e);
      return;
    case "library":
      return readLibrary();
    case "bot":
      return set({ bots: upsert(state.bots, e.bot) });
    case "bot.removed":
      return set({ bots: state.bots.filter((b) => b.id !== e.id), botTasks: state.botTasks.filter((t) => t.botId !== e.id), botRoutines: state.botRoutines.filter((r) => r.botId !== e.id), botWaits: state.botWaits.filter((w) => w.botId !== e.id), botPlans: state.botPlans.filter((p) => p.botId !== e.id), botTalks: state.botTalks.filter((t) => t.botId !== e.id) });
    case "bot.task":
      return set({ botTasks: upsert(state.botTasks, e.task) });
    // The whole list each time, in your order.
    case "bot.folders":
      return set({ botFolders: e.folders });
    case "bot.group":
      return set({ botGroups: upsert(state.botGroups, e.group) });
    case "bot.group.removed":
      return set({ botGroups: state.botGroups.filter((g) => g.id !== e.id) });
    case "bot.ask":
      return set({ botAsks: upsert(state.botAsks, e.ask) });
    case "bot.plan":
      return set({ botPlans: upsert(state.botPlans, e.plan) });
    case "bot.talk":
      return set({ botTalks: [...state.botTalks.filter((t) => t.botId !== e.talk.botId), e.talk] });
    case "bot.routine":
      return set({ botRoutines: upsert(state.botRoutines, e.routine) });
    case "bot.routine.removed":
      return set({ botRoutines: state.botRoutines.filter((r) => r.id !== e.id) });
    case "bot.wait":
      return set({ botWaits: upsert(state.botWaits, e.wait) });
    case "bots.pause":
      return set({ botsPause: e.pause ?? undefined });
    case "bots.holds":
      return set({ botHolds: e.holds });
    // Who may use which app, and how connecting goes, whole each time.
    case "apps":
      return set({ apps: e.status });
    case "desks":
      return set({ desks: e.desks });
    case "wake.run":
      // The engine keeps the newest WAKE_RUNS_MAX; so does the app, over a long run of a window.
      return set({ wakeRuns: upsert(state.wakeRuns, e.run).slice(-WAKE_RUNS_MAX) });
    case "computers":
      computersAt++;
      set({ computers: e.computers });
      for (const fn of streamListeners) fn(e);
      return;
    case "servers":
      serversAt++;
      return set({ servers: e.servers, serverLinks: e.links, serversRead: true });
    case "instabox":
      instaboxAt++;
      return set({ instabox: e.state });
    case "alwaysOn":
      alwaysOnAt++;
      return set({ alwaysOn: e.state });
    case "server.run":
      return set({ serverRuns: { ...state.serverRuns, [e.run.id]: e.run } });
    case "server.move":
      movesAt++;
      return set({ moves: upsert(state.moves, e.move) });
    case "server.backups":
      backupsAt++;
      return set({ backups: e.backups });
    case "trip":
      return set({ trips: upsert(state.trips, e.trip) });
    case "trip.strays":
      return set({ tripStrays: e.strays });
  }
}

/** Sessions deleted since the window opened, so an answer on its way as one went doesn't bring it back (takeMade). */
const gone = new Set<string>();
/** The calls that answer with a session of this engine's they may just have made, and where in the answer it is. */
const MADE: { [M in RpcMethod]?: (r: RpcResult<M>) => (Thread | undefined)[] } = {
  "thread.create": (r) => [r],
  "thread.side": (r) => [r],
  "thread.move": (r) => [r],
  "environments.start": (r) => [r],
  "sessions.import": (r) => [r],
  "imports.open": (r) => [r],
  "compare.start": (r) => r,
  "precheck.split": (r) => r.made,
  "security.finding.fix": (r) => [r],
  "security.finding.ask": (r) => [r],
  "security.targetFix": (r) => [r],
  "security.scan.start": (r) => [r.thread],
};
export { NO_PROJECT_SAID } from "./no-project.ts";
/** A project, a security one too, by the name it has on screen. */
export const named = <P extends { name: string }>(p: P): P => (projectSaid(p.name) === p.name ? p : { ...p, name: projectSaid(p.name) });
/** The calls that answer with projects, whose names are shown. An older engine on a server may leave the list out, and a name never fails a call. */
const NAMED: { [M in RpcMethod]?: (r: RpcResult<M>) => RpcResult<M> } = {
  "project.add": named,
  "project.scratch": named,
  "design.all": (r) => (Array.isArray(r) ? r.map((x) => (x.project ? { ...x, project: named(x.project) } : x)) : r),
  "security.projects": (r) => (Array.isArray(r) ? r.map(named) : r),
  "security.overview": (r) => (Array.isArray(r.byProject) ? { ...r, byProject: r.byProject.map(named) } : r),
};
/**
  A session just made is here from the moment the call that made it answers. The engine says it by an event too, but sends its
  events in small batches, so the answer mostly comes first, and whoever opened the session from it opened one the window didn't
  know yet. Only one that isn't here is taken from the answer: the stream's own is never older than it.
*/
function takeMade<M extends RpcMethod>(method: M, r: RpcResult<M>): RpcResult<M> {
  for (const t of MADE[method]?.(r) ?? []) if (t?.id && !gone.has(t.id) && !threadOf(state, t.id)) apply({ type: "thread", thread: t });
  return (r && NAMED[method]?.(r)) ?? r;
}

/** Count `servers`, `server.move` and `server.backups` events, so a list read that answers after one is known to be older. */
let serversAt = 0;
let movesAt = 0;
let backupsAt = 0;
/**
  Reads the Mac's servers, moves and backups of bots from its own engine. Quietly: an engine with no servers (a server's own, or one before them)
  leaves them empty. `watching`: a server's page, which keeps whether the Mac answered for the words it shows meanwhile.
*/
export function readServers(watching = Boolean(PLACE)) {
  const asked = serversAt;
  void rpcMac("servers.list", {}).then(
    (r) => asked === serversAt && set({ servers: r.servers, serverLinks: r.links, serversRead: true, ...(watching ? { macAnswers: true } : {}) }),
    (e: unknown) => watching && set({ macAnswers: !(e instanceof EngineAway) }),
  );
  const movesAsked = movesAt;
  void rpcMac("servers.moves", {}).then(
    (moves) => movesAsked === movesAt && set({ moves }),
    () => {},
  );
  const backupsAsked = backupsAt;
  void rpcMac("servers.backups", {}).then(
    (backups) => backupsAsked === backupsAt && set({ backups }),
    () => {},
  );
}
/** What Back up now answered with, taken at once, as takeInstabox does. */
export const takeBackups = (r: BotBackup[]) => (backupsAt++, set({ backups: r }), r);
let instaboxAt = 0;
/** Reads Instabox's state from the Mac's own engine. `fresh`: it asks Instabox again now, which never wakes a computer. */
export function readInstabox(fresh?: true) {
  const asked = instaboxAt;
  void rpcMac("instabox.state", fresh ? { fresh } : {}).then(
    (r) => asked === instaboxAt && set({ instabox: r }),
    () => {},
  );
}
/** What a call to it answered with, taken at once: the event with the same may come a moment later. */
export const takeInstabox = (r: InstaboxState) => (instaboxAt++, set({ instabox: r }), r);
let alwaysOnAt = 0;
/** Reads how your bots stand with the computer that keeps them on, from the Mac's own engine. */
export function readAlwaysOn() {
  const asked = alwaysOnAt;
  void rpcMac("alwaysOn.state", {}).then(
    (r) => asked === alwaysOnAt && set({ alwaysOn: r }),
    () => {},
  );
}
/** What a call to it answered with, taken at once, as takeInstabox does. */
export const takeAlwaysOn = (r: AlwaysOn) => (alwaysOnAt++, set({ alwaysOn: r }), r);
/** The Mac's events don't reach a server's page: its servers, links and moves are read every few seconds, and how its bots stand with it. */
const WATCH_MAC_MS = 4000;
let macWatched = true;
/** Off while the page is only kept loaded (bots/server-frames.ts): nothing of it is on screen, and it is all read again as it comes back. */
export function watchMac(on: boolean) {
  if (!PLACE || on === macWatched) return;
  macWatched = on;
  if (on) readMac();
}
const readMac = () => (readServers(true), readInstabox(), readAlwaysOn());
function startMac() {
  if (macWatched) readMac();
  window.setInterval(() => macWatched && readMac(), WATCH_MAC_MS);
}

/** Reads the bots living on a server and what each is doing, for the Bots list (bots/server-bots.ts). */
export function readServerBots(id: string, /** Only a look every few seconds, which can wait for the next: let go while an answer is still due. */ tick?: true) {
  let ask = botsAsk.get(id);
  if (!ask) botsAsk.set(id, (ask = oneAsk(() => rpcMac("servers.bots", { id }).then((list) => set({ serverBots: { ...state.serverBots, [id]: list } })))));
  ask(tick ? undefined : "after");
}
const botsAsk = new Map<string, ReturnType<typeof oneAsk>>();

/** The window hears where to open a bot's chat (App.tsx, or bots/ServerFrame.tsx, which passes it on to the window). */
export const GO_PLACE = "lc:go-place";
/**
  Opens a bot's chat where it lives ("" for this Mac, or a server's id), in the window as it is: the window stays this Mac's and
  shows a server's bot in its page (bots/ServerPage.tsx).
*/
export const goPlace = (place: string, open: { kind: "bot" | "group"; id: string }) => void window.dispatchEvent(new CustomEvent(GO_PLACE, { detail: { place, open } }));

/** How long the event stream may say nothing, heartbeats included, before the engine counts as gone. */
const SILENT_MS = 45_000;

/*
  The Library's list, read again at most once at a time: news that comes while a read is out asks for one more after it,
  so a burst of changes (a turn adding files) makes two reads, not one each. An engine without the call leaves it empty.
*/
let libraryAsking = false;
let libraryAgain = false;
function readLibrary() {
  if (libraryAsking) return void (libraryAgain = true);
  libraryAsking = true;
  libraryAgain = false;
  void rpc("library.list", {})
    .then((r) => set({ library: r.items, libraryCounting: Boolean(r.counting) }))
    .catch(() => {})
    .finally(() => {
      libraryAsking = false;
      if (libraryAgain) readLibrary();
    });
}

/** Reads the event stream, reconnecting with a short backoff when the engine restarts or stops answering. */
async function connect() {
  let wait = 300;
  let first = true;
  for (;;) {
    // The engine writes at least a heartbeat every 15 seconds: three missed means it has stopped answering
    // (frozen, or the connection is half open), so the stream is dropped and the app says it's reconnecting
    const early = window.__LC_EVENTS__;
    delete window.__LC_EVENTS__;
    const cut = early?.cut ?? new AbortController();
    let quiet = 0;
    const listen = () => {
      clearTimeout(quiet);
      quiet = window.setTimeout(() => cut.abort(), SILENT_MS);
    };
    listen();
    try {
      // A server's page says once that the person opened it: a computer that sleeps until it is used is kept for that, never for a reconnect (engine/src/instabox/boxes.ts).
      const opened = PLACE && first ? "?opened=1" : "";
      first = false;
      const res = await (early?.answer ?? fetch(`${base()}/events${opened}`, { headers: { "x-liner-token": token() }, signal: cut.signal }));
      if (!res.ok || !res.body) throw new Error(String(res.status));
      wait = 300;
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        listen();
        buf += value;
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (line) apply(JSON.parse(line) as EngineEvent);
        }
      }
    } catch (e) {
      // the engine isn't up yet, went away, or stopped answering
      if (import.meta.env.DEV) console.warn("[liner] event stream:", e);
    } finally {
      clearTimeout(quiet);
      // Closed on every way out, a listener that threw included, so the engine doesn't keep writing into it.
      cut.abort();
    }
    set({ connected: false });
    await new Promise((r) => setTimeout(r, wait));
    wait = Math.min(wait * 2, 4000);
  }
}
let started = false;
export function startEngine() {
  if (started) return;
  started = true;
  void connect();
  if (PLACE) startMac();
}

export class RpcError extends Error {
  readonly code?: RpcErrorCode;
  /** The engine's own English, for code that goes by what it said; `message` is in the language on screen. */
  readonly said: string;
  constructor(message: string, code?: RpcErrorCode, said = message) {
    super(message);
    this.code = code;
    this.said = said;
  }
}
/** The call never got an answer: the app's own Reconnecting pill says so already. */
export class EngineAway extends RpcError {}
/** What a failed call was told, in the engine's own English: code that goes by the words of a refusal reads this, never `message`, which is in the language on screen. */
export const saidBy = (e: unknown): string => (e instanceof RpcError ? e.said : e instanceof Error ? e.message : String(e));

export const rpc = <M extends RpcMethod>(method: M, params: RpcParams<M>): Promise<RpcResult<M>> => (guard && carriesWords(method) ? guard(method, params).then((p) => call(base(), method, p)) : call(base(), method, params)).then((r) => takeMade(method, r));
/** The check for keys in front of every call that carries a person's words (key-gate.ts), set once as the app loads (VaultGate.tsx). `away`: they go to another computer's engine. */
let guard: (<M extends RpcMethod>(method: M, params: RpcParams<M>, away?: boolean) => Promise<RpcParams<M>>) | undefined;
export const guardCalls = (fn: typeof guard) => void (guard = fn);
/** The words of a message as they may go, asked about now rather than as they are sent: for one whose sending first takes something back. */
export const wordsMayGo = async (id: string, text: string): Promise<string> => (guard ? (await guard("thread.send", { id, text })).text : text);
const carriesWords = (method: RpcMethod) => method === "question.partial" || Object.hasOwn(WAYS, method);
/** A call to this Mac's own engine, whichever this page talks to: servers.*, the moves and Land here are the Mac's. */
export const rpcMac = <M extends RpcMethod>(method: M, params: RpcParams<M>): Promise<RpcResult<M>> => call(macBase(), method, params);

/** Where a language's pack is read from (voice/listener.ts): this Mac's own engine, whichever this page talks to. A thread has no page address of its own, so it is whole. */
export const voiceAt = (file: string) => ({ url: new URL(`${macBase()}/voice/${file}`, location.href).href, token: token() });

/** The place this page is for: "" for this Mac, or a server's id. */
export const herePlace = PLACE;
/** A call to the engine of one place, named at the call (New bot, on another computer), with the same look for keys in its words. */
export const rpcAt = async <M extends RpcMethod>(place: string, method: M, params: RpcParams<M>): Promise<RpcResult<M>> => call(placeBase(macBase(), place), method, guard && carriesWords(method) ? await guard(method, params, place !== PLACE) : params);

async function call<M extends RpcMethod>(at: string, method: M, params: RpcParams<M>): Promise<RpcResult<M>> {
  // The engine away, or an answer that isn't its own (401 is plain text): said in words, not "Failed to fetch".
  // Only no answer at all is EngineAway, which the app leaves to its Reconnecting pill: a refusal is said out loud.
  let res: Response;
  try {
    res = await fetch(`${at}/rpc`, { method: "POST", headers: { "content-type": "application/json", "x-liner-token": token() }, body: JSON.stringify({ method, params }) });
  } catch {
    throw new EngineAway("The engine isn't answering. Try again in a moment.");
  }
  if (!res.ok) throw new RpcError(res.status === 401 ? "The engine turned this window away (401). Quit and open Liner Code again." : `The engine answered with an error (${res.status}). Try again in a moment.`, res.status === 401 ? "UNAUTHORIZED" : undefined);
  let body: { ok: boolean; result?: RpcResult<M>; error?: string; code?: RpcErrorCode };
  try {
    body = (await res.json()) as typeof body;
  } catch {
    throw new EngineAway("The engine isn't answering. Try again in a moment.");
  }
  if (!body.ok) throw new RpcError(tr(body.error, "Error") ?? "Something went wrong.", body.code, body.error);
  return body.result as RpcResult<M>;
}

/** A bot's computer as this page's engine shows it, for one view (desk.watch), till `off`: its screen's own bytes, or one JPEG after another (engine/src/desk/service.ts). */
export const deskStream = (botId: string, view: string, off: AbortSignal) => fetch(`${base()}/desk/${encodeURIComponent(botId)}/live?view=${encodeURIComponent(view)}`, { headers: { "x-liner-token": token() }, signal: off });
/** What the person's mouse and keys do there. */
export const deskHand = (botId: string, view: string, body: BodyInit) => fetch(`${base()}/desk/${encodeURIComponent(botId)}/hand?view=${encodeURIComponent(view)}`, { method: "POST", headers: { "x-liner-token": token() }, body });

/**
  Fetches a thread's timeline. Until it's in, the thread has none in the state (a session shows no
  "new session" screen meanwhile), and what comes for it waits. Asking again while it's fetched waits
  for the same fetch, unless `again` (after a reconnect, when events may have been missed). One
  already here and kept up by the stream (it has a cursor) isn't fetched again: opening a session
  you've been in shows it as it is, and its live words don't wait on a fetch.
*/
export function loadItems(threadId: string, again = false): Promise<void> {
  wanted.add(threadId);
  // Asked for is used: it's the newest to keep, never the first let go (letGoOld), even before a reader holds it.
  if (!again && state.items[threadId] && cursor.has(threadId)) return void touched.set(threadId, Date.now()), Promise.resolve();
  const going = loading.get(threadId);
  if (going && !again) return going.done;
  // After a reconnect only the new stream counts: what the old one left here is in the fresh read, and a
  // restarted engine counts from 0 again, so its high numbers would pass as new and write old text twice.
  const held: Numbered[] = again ? [] : (going?.events ?? []);
  const mark = {};
  const done = (async () => {
    try {
      const { items, seq } = await rpc("thread.load", { id: threadId });
      // A newer fetch (after a reconnect) stands instead.
      if (loading.get(threadId)?.mark !== mark) return;
      loading.delete(threadId);
      dropped.delete(threadId);
      cursor.set(threadId, seq);
      touched.set(threadId, Date.now());
      takeDeltas();
      set({ items: { ...state.items, [threadId]: items } });
      for (const e of held) if ((e.seq ?? Infinity) > seq) apply(e);
    } catch (err) {
      if (loading.get(threadId)?.mark === mark) loading.delete(threadId);
      throw err;
    }
  })();
  loading.set(threadId, { events: held, done, mark });
  return done;
}

/** Calls back on every change to the engine's state; returns the unsubscribe. */
export const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const getState = () => state;

/** Reads a slice of the engine's state; re-renders when that slice changes. */
export function useEngine<T>(pick: (s: EngineState) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state));
}

/** A session, a side chat or a bot's chat, by id. */
export const threadOf = (s: EngineState, id: string) => s.threads.find((t) => t.id === id) ?? s.sides.find((t) => t.id === id) ?? s.chats.find((t) => t.id === id);

const EMPTY: Item[] = [];
/** Counts the reader as holding the timeline while it's mounted (`held`, above). */
const useHold = (threadId: string | undefined) => useEffect(() => (threadId ? holdItems(threadId) : undefined), [threadId]);
/** For a reader that selects `s.items` itself (a list of sessions' timelines, or the whole map): holds each of these while it's mounted, as useItems does. */
export function useHoldItems(threadIds: readonly (string | undefined)[]) {
  const key = threadIds.filter(Boolean).join("\n");
  useEffect(() => {
    const lets = key ? key.split("\n").map(holdItems) : [];
    return () => lets.forEach((f) => f());
  }, [key]);
}
export const useItems = (threadId: string | undefined) => {
  useHold(threadId);
  return useEngine((s) => (threadId ? (s.items[threadId] ?? EMPTY) : EMPTY));
};

/*
  Some of a thread's items, as one array that stays the same while those items do: a streamed
  word changes the thread's list, not its checkpoints or your messages, so whoever reads only
  those doesn't redraw with every frame of a reply. `keep` is a function made once (at the top of
  a module), since it names the view; one filter a frame serves everyone who reads it.
*/
const views = new Map<(it: Item) => boolean, Map<string, { src: Item[]; out: Item[] }>>();
export function itemsWhere(s: EngineState, threadId: string | undefined, keep: (it: Item) => boolean): Item[] {
  if (!threadId) return EMPTY;
  const src = s.items[threadId] ?? EMPTY;
  let byThread = views.get(keep);
  if (!byThread) views.set(keep, (byThread = new Map()));
  const was = byThread.get(threadId);
  if (was?.src === src) return was.out;
  const out = src.filter(keep);
  const same = was !== undefined && was.out.length === out.length && out.every((x, i) => x === was.out[i]);
  byThread.set(threadId, { src, out: same ? was.out : out });
  return same ? was.out : out;
}
export const useItemsWhere = (threadId: string | undefined, keep: (it: Item) => boolean) => {
  useHold(threadId);
  return useEngine((s) => itemsWhere(s, threadId, keep));
};

/** Views for useItemsWhere. */
export const isCheckpoint = (it: Item) => it.kind === "checkpoint";
/** A message of yours (or a bot's to the session): never a team's reports woken into its lead, which the chat says in a line of their own (SentBack.tsx). */
export const isPrompt = (it: Item) => it.kind === "user" && !it.shown?.reports;
export const isSubagent = (it: Item) => it.kind === "tool" && it.toolKind === "task";

/** Lazily loads and subscribes to a thread's Liner-native Swarm snapshot while Swarm is enabled. */
export function useSwarm(threadId: string | undefined, enabled = true): SwarmSnapshot | null {
  const cached = useEngine((s) => (threadId ? s.swarms[threadId] : undefined));
  useEffect(() => {
    if (!threadId || !enabled || cached !== undefined) return;
    let gone = false;
    void rpc("swarm.get", { threadId })
      .then((snap) => {
        if (!gone) set({ swarms: { ...state.swarms, [threadId]: snap } });
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [threadId, enabled, cached]);
  return cached ?? null;
}
