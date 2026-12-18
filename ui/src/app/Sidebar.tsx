/*
  The sidebar, in Liner 2.0, since 2026-11-26 in its own layout, 256 wide (224 to 420 by its edge), and since 2026-12-17 in
  sidebar B (the person's "create a new session to build it using sidebar B"): no colour but a session's state, a project's
  own and the tools' logos, space between its parts. Its top row has nothing but the traffic lights, then Hide and Search (⌘K,
  said in its title) beside them, the window's drag area, and Back and Forward at its end (every face has this row). Under it,
  in every face, one row: the face's new thing as a wide pill (Code's New with ⌘N in its tip, Design's New design, Security's
  Start a scan) and round buttons for its places beside it, the Library (a small dot while things are new to you, said in its
  label) and Add-ons, in Liner Design its own Library of designs. Liner Design's list is its recent designs (design/Drawer.tsx,
  two-line rows with a picture since 2026-12-13), drawn with Code's own parts; Liner Security's body is all there is under the
  top row. The name is at the foot, "Liner Code", "Liner Design" or "Liner Security", and it is the switch between the three,
  with Settings at the foot's end.
  The list, in Code, scrolls as one under the top row while the foot stays: Bots, then Sessions, each under a heading that
  scrolls with it. Bots (bots/BotList.tsx) folds from its heading and is kept so (folded, it says how many ask), its + makes a
  bot, and each bot is a row with its face, its name and one line of what it is doing, with Asks while it waits on you;
  deleted bots are not listed, and with none one quiet row offers to make the first. A bot's own chat is never a session here.
  The Sessions heading opens what the list shows (Snoozed, Archived, Carry on), its ··· holds Group by, Sort by with Needs you
  first, Look with the Project mark, and a new group, and its + adds a project. Under it, grouped by folder (the default):
  Pinned and your groups, then a folder for each project with a session to show (or the open session), live ones first and
  then by when you last used them, every one (side-folders.ts). One icon column 26 wide holds the bots' faces, the folders'
  icons (an open or closed folder in the project's colour by default) and the sessions' 3x3 state marks, and every name starts
  on one text column after it, so a folder's sessions are not indented. A live session is a card where it stands (answered
  and watched in place, SideCards.tsx), any other a quiet row, and each ends with who works in it: the bot's face for a bot's
  work, else the tool's logo in its own colours (colour-logos.tsx). Folded, a folder's label shows one mark for what waits
  inside. A folder you never toggled is open while it holds a live session or the open session. Grouped by status there are
  no folders: one flat list of every open session under the status headings (Needs you, Working, Done), each naming its
  project. Rows hold still under the pointer, and settle once it leaves.
  Snoozed, Settled and Archive take the folders' place as one flat list under "‹ Settled 12", each row three lines
  (SideList.tsx, shape "flat"): the project's tile and name with the time, the title, the state line; your add-ons under
  "‹ Add-ons". Carry on opens a panel beside the sidebar with the work begun elsewhere (changes not committed in the project
  you were last in, sessions in your other agent tools not brought in yet). The list dissolves where it runs on past an edge,
  so nothing draws a line.
  Pointing at a row shows its ··· in place of its end mark (Pin and Settle are in that menu, and on P and D); on a folder's
  label, its ··· and + before the chevron. The ··· opens the row's menu (the right-click's: pin, settle, the snoozes and the
  groups as lists in its place, rename, archive; P, S, D and F2 from the keyboard); resting on a row brings a card beside the
  sidebar with the rest of its story. The arrows walk the bots and the sessions as one list. The open session or bot stands on
  one plate. ⌘-click picks rows and ⇧-click a run of them; with more than one picked, a bar settles, snoozes, archives or
  moves them all at once. Esc lets them go.
*/
import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MutableRefObject, type ReactNode } from "react";
import { prefersReducedMotion } from "@liner/lib/spring";
import { createPortal } from "react-dom";
import type { AgentProfile, McpAsk, ProviderInfo, RoutineRun, Thread } from "@contracts";
import { bridge } from "./bridge";
import { getState, isSubagent, itemsWhere, rpc, useEngine } from "./engine";
import { useMcpCards } from "./mcp-cards";
import { appIcon } from "./Addon";
import { I, MARK_WORD, ModelMark, N, StateMark, type MarkKind } from "./icons";
import { agentOf, ago, bucketOf, designWhere, markOf, modelLabel, money, openWork, plural, providerLabel, since, toolMarkOf, type Bucket } from "./model";
import { ContextMenu, Num, PanelHead, Pop, Row, Sep, SubMenu, Tag } from "./ui";
import { Empty } from "./system";
import { groupValue, markUnread, stopShows, unreadRow } from "./row-menu";
import { snoozeTimes, snoozeWhere } from "./snooze.ts";
import { MoveToProject } from "./MoveProject";
import { EDGE as MENU_EDGE, type Box } from "./menu-place";
import { listArrows, rowWords, SideFacts, SideMark, SideRow, useFieldNewNow, useWindowFocused, type FieldNew } from "./SideList";
import { asleepNow, asksYou, liveRow, markLabelOf, markStateOf, needsYou, prLine, prSaid, seenAsk, statusKind, waitsOnYou, worksNow, type PrTone, type StatusKind } from "./session-state";
import { CardLive, FolderLabel, LineRow, ProjectTile, RowSteps, takeAnswered } from "./SideCards";
import { flatOrder, flipFolder, folderOrder, folderShown, folderSort, foldedMark, heldOrder, lastUsed, liveNow, rowPlace, rowShape, listedProjects, saysPlace, seedFromBefore, stopOf } from "./side-folders.ts";
import { appNotice, updates } from "./Updates";
import { pairOf } from "./Crew";
import { agentState, carryOnOn, isOwnProject, ROUTINES_ON, splitModel, updateModes, type Bot } from "@contracts";
import { FACE_NAME, type Face } from "./face";
import { openLibrary, useDesignCount } from "./design/library-nav";
import { freshCount, newWords, placesOf, type Place as PlaceRow } from "./library-ui";
import { shortcutOf } from "./keymap";
import * as os from "./os";
import { APP_LOGO } from "./app-logos";
import { appAskWords } from "./worklists-logic";
import { MOTION } from "./motion";
import { useInboxDot, useInboxWatch } from "./worklists-store";
import { FootUsage } from "./UsageRing";
import { look } from "./project-mark";
import { useProjectLook } from "./ProjectMark";
import "./sidebar-foot.css";
import { toast } from "@liner/components/toast/toast";
// Stop drawn in outline, as the menu's other icons are (I.stop is the message box's filled square).
import { StopIcon } from "@phosphor-icons/react";
// Carry on's panel (CarryOn.tsx): nothing of it is mounted while Settings has it off.
import { CarryOn } from "./CarryOn";
// Sidebar B (2026-12-17): the Bots list over Sessions, the face of the bot that does a piece of work, and the tools' logos in their makers' own colours at a row's end.
import { BotList, GroupList, useListedBots } from "./bots/BotList";
import { openBotPlaces } from "./bots/places-nav";
import { BotFace } from "./bots/Face";
import { botById } from "./bots/words";
import { fromGroupSaid, fromWords, groupById } from "./bots/groups";
import { ColourMark } from "./colour-logos";

type Props = {
  current: string | null;
  onOpen: (id: string) => void;
  onNew: (projectId?: string) => void;
  onSettings: () => void;
  onRoutines: () => void;
  routinesOn: boolean;
  /** The Library: what your agents made, across your projects. */
  onLibrary?: () => void;
  libraryOn?: boolean;
  onSearch: () => void;
  onHide: () => void;
  /** Home is on screen: New is the lit button. */
  homeOn?: boolean;
  /** Back and Forward through where you have been in this window; absent when there is nowhere to go. */
  onBack?: () => void;
  onForward?: () => void;
  /** An app's page of its own (an add-on panel placed "page"), and the one on screen. */
  onApp?: (id: string) => void;
  appOn?: string | null;
  /** The Add-ons page: everything your agents made for Liner Code. */
  onAddons?: () => void;
  addonsOn?: boolean;
  /** Build an add-on, the last row under Add-ons at the foot: the Add-ons page's Make one with an agent (App's createAddon). */
  onMakeAddon?: () => void;
  /** Opens a session beside the one on screen. */
  onBeside?: (id: string) => void;
  /** Inbox, the tray at the foot beside the usage ring and Settings, lit while its page is open. */
  onInbox?: () => void;
  inboxOn?: boolean;
  /** A session was archived from here: if it's on screen, the window moves off it. */
  onPutAway?: (id: string) => void;
  /** The bot whose chat is on screen: its row in Bots stands on the plate. */
  currentBot?: string | null;
  /** Opens a bot's chat, and New bot (the Bots heading's +, and the row that makes the first one). */
  onBot?: (id: string) => void;
  onNewBot?: () => void;
  /** The group chat on screen (its row in Bots on the plate), what opens one, and New group chat (the Bots heading's + menu). */
  currentGroup?: string | null;
  onGroup?: (id: string) => void;
  onNewGroup?: () => void;
  /** Liner Code, Liner Design or Liner Security: the switch under the name, the same in each. */
  face?: Face;
  onFace?: (face: Face) => void;
  /** In Design and Security, what the sidebar holds in place of the sessions (design/Drawer.tsx, security/Side.tsx). */
  faceBody?: ReactNode;
  /** Whether Liner Design's Library (its first page, design/DesignHome.tsx) is on screen: its Library row is lit then. */
  faceHomeOn?: boolean;
  /** The project you were last in: Recent offers to carry on its work that isn't committed. */
  recentProject?: string;
  /** Home in a project with an ask written in its box and not sent (Recent's Continue uncommitted work). */
  onCarryOn?: (projectId: string, text: string) => void;
};

/**
  What the list shows: the folders (the default), your add-ons (the foot's Add-ons row, when you have apps of your own), or one
  place sessions are put away in. Whether the first is folders or one flat list by status is its own choice (lc:sb-group).
*/
type View = "folder" | "addons" | "snoozed" | "settled" | "archive";
type PutAway = "snoozed" | "settled" | "archive";
/** The folders' list: the one group every design on its own is listed under. */
const DESIGNS = "designs";
/** Pinned's open state, kept with the folders' (lc:sb-open) under a name no project's id takes; a group's is "group:" and its id. */
const PINNED = "@pinned";
/** A place's name over its list ("‹ Settled 12", "‹ Add-ons") and in the list's menu. */
const PUT_AWAY: Record<PutAway | "addons", string> = { snoozed: "Snoozed", settled: "Settled", archive: "Archived", addons: "Add-ons" };
type Order = "activity" | "started";

/** A choice kept in localStorage, for how you like the list. */
function useStored<T extends string>(key: string, fallback: T, allowed: readonly T[]) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key) as T | null;
      return saved && allowed.includes(saved) ? saved : fallback;
    } catch {
      return fallback;
    }
  });
  const set = (v: T) => {
    setValue(v);
    try {
      localStorage.setItem(key, v);
    } catch {
      // private window: the choice lasts until the window closes
    }
  };
  return [value, set] as const;
}

export { asksYou, needsYou, waitsOnYou };
/**
  How a row and its card show a session on its shelf: a pinned one that waits on you as Needs you
  (its dot, its words, its mark): a row's state comes from the thread alone, its pin apart.
*/
const standing = (t: Thread, shelf: Bucket, now = Date.now()): Bucket => (shelf === "pinned" && waitsOnYou(t, now) ? "needs" : shelf);

/** A list of ids kept in localStorage, for the folders you opened or folded and the forks you folded. */
function useIds(key: string) {
  const [ids, setIds] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
      return Array.isArray(saved) ? saved.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  const set = (next: string[]) => {
    setIds(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // private window: folds last until the window closes
    }
  };
  const toggle = (id: string) => set(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  return [ids, set, toggle] as const;
}

export function Sidebar({ current, onOpen, onNew, onLibrary, libraryOn, onSettings, onRoutines, routinesOn, onSearch, onHide, homeOn, onBack, onForward, onApp, appOn, onAddons, addonsOn, onMakeAddon, onBeside, onInbox, inboxOn, onPutAway, face = "code", onFace, faceBody, faceHomeOn, recentProject, onCarryOn, currentBot, onBot, onNewBot, currentGroup, onGroup, onNewGroup }: Props) {
  const addons = useEngine((s) => s.addons);
  const pages = addons.filter((a) => a.panel?.place === "page" && a.enabled && !a.removed);
  const update = useEngine((s) => s.updates);
  const updateMode = useEngine((s) => updateModes(s.settings).app);
  // Liner Security's scans, fixes and questions about a finding are listed in its own sidebar (security/Side.tsx), not among Code's sessions.
  // A bot's own chat is in Bots, never under Sessions nor in a count of them (engine.ts keeps them apart already; this holds if one slips in).
  const everyThread = useEngine((s) => s.threads);
  const threads = useMemo(() => everyThread.filter((t) => !t.security && !t.bot), [everyThread]);
  const groups = useEngine((s) => s.groups);
  const routines = useEngine((s) => s.routines);
  const runs = useEngine((s) => s.runs);
  // Where a session's menu opens: the pointer for a right-click, or under the row's ··· (`under`, and the row's box, `row`): menu-place.ts.
  const [menu, setMenu] = useState<{ t: Thread; x: number; y: number; under?: Box; row?: Box; w?: number } | null>(null);
  /*
    A menu hung from a ··· in the list: right-aligned to it and inside the sidebar, never past its edge onto the page. Its
    width gives way to fit between the sidebar's left inset and the ···'s right edge (menu-place.ts keeps it off the window's).
  */
  const menuWidth = (most: number, under: Box) => {
    const left = Math.max(MENU_EDGE, (nav.current?.getBoundingClientRect().left ?? 0) + 8);
    return Math.max(160, Math.min(most, Math.floor(under.right - left)));
  };
  const [naming, setNaming] = useState<{ forThread?: string } | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const projects = useEngine((s) => s.projects);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  // The agents at work in each working session ("Sonnet 5.5 + 3 agents"), from the sessions whose timeline is here; read as one line so a streamed word redraws nothing.
  const sentLine = useEngine((s) =>
    s.threads
      .filter((t) => t.status === "running" || t.agentsAtWork)
      .map((t) => `${t.id}=${Math.max(itemsWhere(s, t.id, isSubagent).filter((x) => x.kind === "tool" && agentState(x) === "running").length, t.agentsAtWork ?? 0)}`)
      .join(","),
  );
  const sent = useMemo(() => new Map(sentLine.split(",").filter(Boolean).map((x) => [x.split("=")[0], Number(x.split("=")[1])] as const)), [sentLine]);
  // The released build's choices, read once into today's keys before any of them is read (side-folders.ts seedFromBefore).
  useState(() => {
    try {
      seedFromBefore(localStorage);
    } catch {
      // private window: nothing was kept
    }
  });
  // A new key since the list's rebuild (lc:sb-view, which held All projects, is no longer read). Grouping by status is its own
  // choice (lc:sb-group), so a stored "status" isn't a view here: it reads as the folders, grouped by status.
  const [kept, setView] = useStored<View>("lc:sb-list", "folder", ["folder", "addons", "snoozed", "settled", "archive"]);
  // Add-ons kept from before, in a window with no Add-ons page to offer, reads as the folders rather than an empty list.
  const view: View = kept === "addons" && !onAddons ? "folder" : kept;
  const [order, setOrder] = useStored<Order>("lc:sb-order", "activity", ["activity", "started"]);
  // By folder (the default) or by status: every open session in one flat list with no folders and no line, live ones first (the owner, 2026-11-29).
  const [groupBy, setGroupBy] = useStored<"folder" | "status">("lc:sb-group", "folder", ["folder", "status"]);
  // A folder's mark before its name: the folder icon in the project's own colour, open or shut as the folder is (sidebar B, the
  // default since 2026-12-17), its initials on its colour, or nothing (the owner, 2026-11-29). Drawn by app.css from the nav's data-tile.
  // There is no line down a folder any more, so lc:sb-line and lc:sb-mark are no longer read.
  // Home's chip and the session's header follow the same choice (project-mark.ts).
  const tiles = useProjectLook();
  const setTiles = look.set;
  // The Bots list folded from its heading, kept as you left it; folded, the heading says how many ask.
  const [botsFold, setBotsFold] = useStored<"open" | "folded">("lc:sb-bots", "open", ["open", "folded"]);
  // Past six bots, the rest behind "N more", kept as the fold is.
  const [botsAll, setBotsAll] = useStored<"some" | "all">("lc:sb-bots-all", "some", ["some", "all"]);
  const listedBots = useListedBots();
  // Needs you first (on by default, as the list always sorted): in a folder or a group what needs you, then what works, then the
  // rest, and the folders with a live session first, each part in the time order picked; off, the time order alone. Grouped by
  // status its headings are that order. Sort by's side list ticks it under the time order, so it says the order it draws.
  const [needsFirst, setNeedsFirst] = useStored<"on" | "off">("lc:sb-bands", "on", ["on", "off"]);
  const first = needsFirst === "on";
  // A folder you never toggled is open while it holds a live session or the open session; a press flips it and that sticks, in
  // the folders you opened (lc:sb-open, kept from before) or those you folded (side-folders.ts folderShown).
  const [openFolders, setOpenFolders] = useIds("lc:sb-open");
  const [foldedFolders, setFoldedFolders] = useIds("lc:sb-folded");
  const [shutForks, , toggleForks] = useIds("lc:sb-shut-forks");
  // Which edges the list runs on past, for the blur that dissolves it there.
  const [edges, setEdges] = useState({ up: false, down: false });
  const [renaming, setRenaming] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const scroller = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  /*
    Rows don't move under the pointer (the owner's ruling, 2026-12-04): while it is over the list, and for HOLD_MS after you
    act on a row (open it, answer it, anything from its menu), every row, folder and status heading holds the place it has on
    screen; then the list settles, gliding as rows always move. `shown` is that order as last drawn (read after each draw, below).
  */
  const [held, setHeld] = useState(false);
  const over = useRef(false);
  const actedAt = useRef(0);
  const holdTimer = useRef(0);
  const shown = useRef<{ rows: string[]; folders: string[]; bands: Map<string, StatusKind> }>({ rows: [], folders: [], bands: new Map() });
  const settle = () => {
    window.clearTimeout(holdTimer.current);
    const left = actedAt.current + HOLD_MS - Date.now();
    if (left > 0) holdTimer.current = window.setTimeout(settle, left);
    setHeld(over.current || left > 0);
  };
  const acted = () => ((actedAt.current = Date.now()), settle());
  useEffect(() => () => window.clearTimeout(holdTimer.current), []);
  // The list goes while another face's body shows, and its pointerleave goes with it: the pointer is no longer over it, so the order settles.
  useEffect(() => {
    over.current = false;
    settle();
  }, [Boolean(faceBody)]);
  const hold = <T,>(xs: T[], id: (x: T) => string, of: "rows" | "folders") => (held ? heldOrder(xs, shown.current[of], id) : xs);
  const [plate, setPlate] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  // Rows drawn before: drawn again (in another place) they skip their entry fade, as does one first drawn already open (SessionRow and app.css, data-fresh).
  const seenRows = useRef(new Set<string>());
  // What the list draws, top to bottom, as this render builds it (rows, labels, folders): the plate and the rows' glide measure again only when it changes.
  const drawn: string[] = [];
  // What a row does, reached through one ref so the rows (memoised) take no new callbacks: each press reads what's current (set after the list is built, below).
  const ctl = useRef<RowCtl>(null as unknown as RowCtl);
  // Rows picked for one action on them all, and where a ⇧-click's run starts.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  /*
    Six taps on the name at the foot within a few seconds show the Demo, or hide it again (the
    head carried the name before; the "Liner" span keeps its class, lc-brand, for whoever looks
    for it). The name is also the Code and Design switch, so each tap opens or shuts its menu:
    six leave it shut, and if the sixth opened it after all, it shuts again, uncounted.
  */
  const showDemo = useEngine((s) => s.settings.showDemo === true);
  // Something that needs you and you haven't read (a review asked of you, an issue assigned to you): a blue dot on Inbox at the foot (worklists-store.ts says when it is read).
  useInboxWatch();
  const inboxDot = useInboxDot();
  // What apps outside Liner Code wait on you for (Liner MCP's Asks first): the session each is about says so in amber (board Approve).
  // Read again after a reconnect, as their card is (mcp-cards.ts): an ask that died with the engine leaves the row.
  const appAsks = useMcpCards().asks;
  const askFor = useMemo(() => new Map(appAsks.filter((a) => a.threadId).map((a) => [a.threadId!, a] as const)), [appAsks]);
  const taps = useRef<number[]>([]);
  const ownTap = useRef(false);
  const tapMe = (e: React.MouseEvent) => {
    // Clicks in the menu come through React's tree too (it's a portal): only the name counts.
    const name = (e.target as HTMLElement).closest<HTMLElement>(".lc-sb-name");
    if (!name || ownTap.current) return;
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 3000), now];
    if (taps.current.length < 6) return;
    taps.current = [];
    // Its open state is read before this tap's own toggle is drawn: shut then means this tap opened it.
    if (name instanceof HTMLButtonElement && !name.hasAttribute("data-open"))
      window.setTimeout(() => {
        ownTap.current = true;
        name.click();
        ownTap.current = false;
      });
    void rpc("settings.save", { showDemo: !showDemo });
    toast(showDemo ? "The Demo is hidden" : "The Demo is on", { description: showDemo ? "Bring it back in Settings › General, or tap Liner at the sidebar's foot six times." : "Demo run is in Who works on this, and the sample project on Home." });
  };

  // Times and snoozes move on their own.
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  // Latest activity first, or the newest session first.
  const newest = (a: Thread, b: Thread) => (order === "started" ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt);
  const list = useMemo(() => threads.filter((t) => !t.archived).sort(newest), [threads, order]);
  const archivedList = useMemo(() => threads.filter((t) => t.archived).sort(newest), [threads, order]);

  const place = (t: Thread): Bucket => bucketOf(t, now);
  const working = everyThread.filter((t) => !t.archived && t.status === "running").length;
  // Routines handed back to you wait on their icon as a dot; otherwise its tip says how many run.
  const handed = runs.filter((r) => r.status === "handed" && !r.test).length;
  const routinesNote = handed ? `${handed} waiting` : routines.length ? `${routines.filter((r) => r.on).length} on` : "";
  /*
    Needs you, in this panel, is needsYou (above), as Next session that needs you takes it: one asking you something, or
    finished and not read. bucketOf (Settle the project) also counts one not started; here that is
    under Finished, with its own words.
  */
  const needs = (t: Thread) => needsYou(t, now);
  // Working, in this panel: its turn runs, or agents it sent still work and it doesn't need you. One answered while you were away whose agents still work is working; it reads as answered once they're done. The cards, a folder's lights and order and the pill all take this one test.
  const works = worksNow;
  // The Sessions heading's pill: open work that needs you. Read from every session, but Liner Security's are left out
  // (openWork); the Dock and the menu bar item count those too, by the pill's test (statusKind).
  const openNow = threads.filter((t) => openWork(t, now));
  // The open session in a focused window is being looked at: never news, so its row and its folder show no amber for it (seenAsk).
  const focused = useWindowFocused();
  const looking = (t: Thread) => focused && t.id === current;
  // The pill counts what By status's Needs you counts (statusKind): every open session that asks you something, a question you
  // have opened too. A finished one you haven't read is news, not a need: its fresh mark says so, and the pill leaves it out.
  const waiting = openNow.filter((t) => statusKind(t, now) === "needs");
  const waits = waiting.length;
  // Pressed, it opens the first of them down the list as it shows, else the newest.
  const firstNeeds = () => {
    const order = [...(nav.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])].map((r) => r.dataset.row ?? "");
    const at = order.find((id) => waiting.some((t) => t.id === id)) ?? [...waiting].sort((a, b) => b.updatedAt - a.updatedAt)[0]?.id;
    if (at) onOpen(at);
  };
  // The Library's count: things new to you, said in grey ("2 new"), nothing when none.
  const libraryNew = useEngine((s) => freshCount(s.library));
  const machine = window.__LINER__?.machine ?? "This computer";
  const addProject = () =>
    void bridge.pickFolder().then((p) =>
      p
        ? rpc("project.add", { path: p }).then(
            (x) => onNew(x.id),
            (e: Error) => toast.error(e.message),
          )
        : undefined,
    );
  // A session in one of your groups sits there until it's snoozed or settled.
  const inGroup = (t: Thread, b: Bucket) => Boolean(t.group && groups.some((g) => g.id === t.group) && b !== "settled" && b !== "snoozed");
  const byBucket = useMemo(() => {
    const m: Record<Bucket, Thread[]> = { pinned: [], needs: [], working: [], open: [], snoozed: [], settled: [] };
    for (const t of list) {
      const b = place(t);
      if (!inGroup(t, b)) m[b].push(t);
    }
    return m;
  }, [list, now, groups]);
  /** What a folder's label reads of its sessions, worked out once per change rather than on every draw: whether one is live, whether it holds the open session, and its one folded mark (side-folders.ts). */
  const sums = (ts: Thread[]) => ({ live: ts.some((t) => liveNow(t, now)), holdsCurrent: ts.some((t) => t.id === current), mark: foldedMark(ts, looking) });
  // Each group's sessions, needs you first, then working, then the rest (Needs you first off, the time order alone); held while you point at the list.
  const byGroup = useMemo(
    () =>
      groups.map((g) => {
        const mine = list.filter((t) => t.group === g.id && inGroup(t, place(t)));
        const ts = hold(first ? folderSort(mine, now) : mine, (t) => t.id, "rows");
        return { g, list: ts, sum: sums(ts) };
      }),
    [groups, list, now, current, focused, first, held],
  );
  const pinnedList = useMemo(() => hold(first ? folderSort(byBucket.pinned, now) : byBucket.pinned, (t) => t.id, "rows"), [byBucket, now, first, held]);
  const pinnedSum = useMemo(() => sums(pinnedList), [pinnedList, now, current, focused]);
  const putAwayAll = { snoozed: byBucket.snoozed.length, settled: byBucket.settled.length, archive: archivedList.length };
  // Open as you left it, else open while it holds a live session or the open session.
  const folds = { opened: openFolders, folded: foldedFolders };
  const isOpen = (id: string, sum: { live: boolean; holdsCurrent: boolean }) => folderShown(id, folds, sum);

  // Project > session > its forks: every session that isn't pinned, in a group, snoozed or
  // settled, under its project in your projects' order; in each, what needs you first, then
  // what works, then the rest in the sort you picked. A fork sits under the session it came from
  // while that one is here too, in the order they were made.
  const tree = useMemo(() => {
    const rank = (t: Thread) => (!first ? 0 : needs(t) ? 0 : works(t) ? 1 : 2);
    const here = hold([...byBucket.needs, ...byBucket.working, ...byBucket.open].sort((a, b) => rank(a) - rank(b) || newest(a, b)), (t) => t.id, "rows");
    const ids = new Set(here.map((t) => t.id));
    const forks = new Map<string, Thread[]>();
    const folderOf = new Map(projects.map((p) => [p.id, p.kind === "design" ? DESIGNS : p.id]));
    const byFolder = new Map<string, Thread[]>();
    const add = (groups: Map<string, Thread[]>, id: string, t: Thread) => {
      const rows = groups.get(id);
      if (rows) rows.push(t);
      else groups.set(id, [t]);
    };
    for (const t of here) {
      add(byFolder, folderOf.get(t.projectId) ?? "", t);
      if (t.forkOf && ids.has(t.forkOf)) add(forks, t.forkOf, t);
    }
    for (const children of forks.values()) children.sort((a, b) => a.createdAt - b.createdAt);
    const section = (id: string) => {
      const all = byFolder.get(id);
      if (!all) return;
      const list = all.filter((t) => !t.forkOf || !ids.has(t.forkOf));
      if (list.length) return { list, all, sum: sums(all) };
    };
    // When each project was last used (its newest session that isn't archived, settled ones too), in one pass over the sessions.
    const last = new Map<string, number>();
    for (const t of threads) if (!t.archived && t.updatedAt > (last.get(t.projectId) ?? -Infinity)) last.set(t.projectId, t.updatedAt);
    return { section, forks, last, byFolder };
  }, [byBucket, projects, order, now, current, focused, threads, first, held]);

  /*
    The folders: one for each project with a session to show here or the open session, and no other (side-folders.ts
    listedProjects), live ones first and then by when you last used them (its newest session that isn't archived, settled
    ones too), all of them. While the Filter has words only those with a match show.
  */
  const folders = useMemo(() => {
    // Your own projects: not a design on its own, not a bot's hidden home, not the Demo's stand-in.
    const own = projects.filter(isOwnProject);
    const facts = own.map((p) => {
      const x = tree.section(p.id);
      return { id: p.id, name: p.name, createdAt: p.createdAt, last: tree.last.get(p.id) ?? null, live: Boolean(x?.sum.live), section: x };
    });
    // Only a project with something to show (side-folders.ts listedProjects), all of them, live first then last used.
    const listed = new Set(listedProjects(own.map((p) => p.id), threads, { now, current, groups: new Set(groups.map((g) => g.id)) }));
    // Needs you first off: by when each was last used alone, live or not. Held where they stand while you point at the list.
    const order = folderOrder(facts.filter((f) => listed.has(f.id)).map((f) => (first ? f : { ...f, live: false })));
    return { shown: hold(order, (f) => f.id, "folders"), none: tree.section("") };
  }, [projects, tree, current, threads, groups, now, first, held]);
  // Grouped by status: one flat list of every open session, live ones first, then the pinned, then the rest (side-folders.ts),
  // under the status headings (statusKind): Needs you, Working, then Done for the rest. Held while you point at the list, each
  // row under the heading it stood under.
  const flat = useMemo(() => hold(flatOrder(list, now), (t) => t.id, "rows"), [list, now, held]);
  const bands = useMemo(() => {
    const kind = (t: Thread) => (held && shown.current.bands.get(t.id)) || statusKind(t, now);
    return BANDS.map((b) => ({ ...b, list: flat.filter((t) => kind(t) === b.kind) })).filter((b) => b.list.length > 0);
  }, [flat, now, held]);

  useEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    const look = () => {
      const up = sc.scrollTop > 2;
      const down = sc.scrollTop + sc.clientHeight < sc.scrollHeight - 2;
      setEdges((e) => (e.up === up && e.down === down ? e : { up, down }));
    };
    look();
    sc.addEventListener("scroll", look, { passive: true });
    const ro = new ResizeObserver(look);
    ro.observe(sc);
    ro.observe(sc.firstElementChild as HTMLElement);
    return () => {
      sc.removeEventListener("scroll", look);
      ro.disconnect();
    };
    // Again when the list comes back from Design's body.
  }, [Boolean(faceBody)]);

  const act = async (t: Thread, what: "pin" | "settle" | "snooze" | "wake" | "unread", at?: number) => {
    acted();
    const settled = bucketOf(t, now) === "settled";
    // A snooze for a time, or waking it now, ends one that waited on a pull request (else that one still wakes it, and the row reads it).
    const patch =
      what === "pin" ? { pinned: !t.pinned } : what === "settle" ? { done: !settled, unread: false, pinned: false } : what === "snooze" ? { snoozedUntil: at!, wake: null } : what === "unread" ? { unread: unreadRow(t).unread } : { snoozedUntil: null, wake: null };
    const before = { pinned: t.pinned ?? false, done: t.done ?? false, snoozedUntil: t.snoozedUntil ?? null, unread: t.unread ?? false, wake: t.wake ?? null };
    // Marked unread by hand, the open session stays so until you leave it (row-menu.ts); Undo lets that go too.
    if (what === "unread") markUnread(t.id, unreadRow(t).unread);
    await rpc("thread.update", { id: t.id, ...patch });
    const where = what === "pin" ? (t.pinned ? "out of Pinned" : "to Pinned") : what === "settle" ? (settled ? "back to its project" : "to Settled") : what === "snooze" ? snoozeWhere(at!) : "back";
    toast(what === "unread" ? `Marked ${t.title} ${t.unread ? "read" : "unread"}` : `Moved ${t.title} ${where}`, { action: { label: "Undo", onClick: () => (what === "unread" && markUnread(t.id, before.unread), void rpc("thread.update", { id: t.id, ...before })) }, duration: 5000 });
  };

  const moveTo = async (t: Thread, groupId: string | null) => {
    acted();
    const before = t.group ?? null;
    await rpc("thread.update", { id: t.id, group: groupId });
    const name = groupId ? groups.find((g) => g.id === groupId)?.name : null;
    toast(name ? `Moved ${t.title} to ${name}` : `Took ${t.title} out of its group`, { action: { label: "Undo", onClick: () => void rpc("thread.update", { id: t.id, group: before }) }, duration: 5000 });
  };
  const wake = async (t: Thread, kind: "checks" | "reply") => {
    if (!t.pr) return;
    acted();
    const before = { wake: t.wake ?? null, snoozedUntil: t.snoozedUntil ?? null };
    await rpc("thread.update", { id: t.id, wake: { kind, pr: t.pr.number }, snoozedUntil: Date.now() + 30 * 86400000 });
    toast(`Moved ${t.title} to Snoozed`, { description: kind === "checks" ? `Back when the checks on #${t.pr.number} finish` : `Back when someone replies on #${t.pr.number}`, action: { label: "Undo", onClick: () => void rpc("thread.update", { id: t.id, ...before }) }, duration: 5000 });
  };
  const newGroup = async (name: string, forThread?: string) => {
    const id = `g${Date.now().toString(36)}`;
    await rpc("groups.save", { groups: [...groups, { id, name }] });
    if (forThread) await rpc("thread.update", { id: forThread, group: id });
  };
  const dropTo = async (id: string, target: string) => {
    const t = threads.find((x) => x.id === id);
    if (!t) return;
    // A drop puts it there: one already there stays (act() toggles, a drag doesn't).
    if (target === "pinned") return t.pinned ? undefined : act(t, "pin");
    if (target === "settled") return place(t) === "settled" ? undefined : act(t, "settle");
    if (target === "snoozed") return place(t) === "snoozed" ? undefined : act(t, "snooze", snoozeTimes()[0].at);
    if (target === "ungroup") return t.group ? moveTo(t, null) : undefined;
    if (target.startsWith("group:")) return t.group === target.slice(6) ? undefined : moveTo(t, target.slice(6));
  };
  const drop = (target: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("text/x-liner-session")) return;
      e.preventDefault();
      setDropOn(target);
    },
    onDragLeave: () => setDropOn((d) => (d === target ? null : d)),
    onDrop: (e: React.DragEvent) => {
      const id = e.dataTransfer.getData("text/x-liner-session");
      setDropOn(null);
      if (id) void dropTo(id, target);
    },
    "data-drop": dropOn === target || undefined,
  });

  /* ---------- Picking several rows ---------- */

  // Only sessions still in the list count: one archived elsewhere leaves the pick.
  const pickedThreads = useMemo(() => threads.filter((t) => picked.has(t.id) && !t.archived), [threads, picked]);
  const clearPicked = () => {
    setPicked((p) => (p.size ? new Set() : p));
    setAnchor(null);
  };
  const togglePick = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
    setAnchor(next.has(id) ? id : anchor);
  };
  /** ⇧-click: every row on screen from the anchor (or the open session) to this one, in the order they show. */
  const pickRun = (id: string) => {
    // A shelf folded away still holds its rows, out of sight: they aren't in the run.
    const order = [...(nav.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])].filter((el) => !el.closest("[inert]")).map((el) => el.dataset.row ?? "");
    const from = anchor ?? current;
    const a = from ? order.indexOf(from) : -1;
    const b = order.indexOf(id);
    const next = new Set(picked);
    if (a < 0 || b < 0) next.add(id);
    else for (const x of order.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(x);
    setPicked(next);
    setAnchor(a < 0 ? id : from);
  };
  useEffect(() => {
    if (!picked.size) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      // A menu closing on Escape has had it already.
      if (e.key !== "Escape" || e.defaultPrevented) return;
      clearPicked();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked.size]);

  /** One change for every picked session, with one Undo that puts each back as it was. */
  const bulk = async (what: string, patch: Omit<Parameters<typeof rpc<"thread.update">>[1], "id">, note?: string) => {
    const ts = pickedThreads;
    if (!ts.length) return;
    acted();
    const before = ts.map((t) => ({ id: t.id, pinned: t.pinned ?? false, done: t.done ?? false, snoozedUntil: t.snoozedUntil ?? null, unread: t.unread ?? false, archived: t.archived ?? false, group: t.group ?? null, wake: t.wake ?? null }));
    clearPicked();
    try {
      await Promise.all(ts.map((t) => rpc("thread.update", { id: t.id, ...patch })));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      return;
    }
    if (patch.archived) for (const t of ts) onPutAway?.(t.id);
    toast(`${what} ${plural(ts.length, "session")}`, { description: note, action: { label: "Undo", onClick: () => void Promise.all(before.map((b) => rpc("thread.update", b))) }, duration: 5000 });
  };

  const archive = async (t: Thread) => {
    acted();
    await rpc("thread.update", { id: t.id, archived: true });
    onPutAway?.(t.id);
    toast(`Archived ${t.title}`, { action: { label: "Undo", onClick: () => void rpc("thread.update", { id: t.id, archived: false }) } });
  };
  /** Out of Archive, back where it stood before. */
  const unarchive = async (t: Thread) => {
    acted();
    await rpc("thread.update", { id: t.id, archived: false });
    toast(`Brought ${t.title} back`, { description: "Out of Archive, back in the list.", action: { label: "Undo", onClick: () => void rpc("thread.update", { id: t.id, archived: true }) } });
  };

  /**
    Settles a whole project: every finished session under its header goes to Settled at once, with
    one Undo. Sessions still at work, and those waiting on you (an approval, a question, a plan, an
    answer you haven't read: whatever Needs you holds), stay where they are; settled, they'd leave
    Needs you and the Dock's count. With none left, the project leaves the list until it has a
    session again (settling passes over a pending request too).
  */
  const settleProject = async (projectId: string, name: string) => {
    const mine = tree.byFolder.get(projectId) ?? [];
    const go = mine.filter((t) => place(t) === "open");
    const busy = mine.filter((t) => place(t) === "working").length;
    const waiting = mine.length - go.length - busy;
    const stay = [busy ? `${plural(busy, "session")} still working` : "", waiting ? `${busy ? waiting : plural(waiting, "session")} waiting on you` : ""].filter(Boolean).join(" and ");
    const still = stay ? `${stay} ${busy + waiting === 1 ? "stays" : "stay"} in the list.` : undefined;
    if (!go.length) return void toast(`Nothing to settle in ${name}`, { description: still });
    acted();
    const before = go.map((t) => ({ id: t.id, done: t.done ?? false, unread: t.unread ?? false, pinned: t.pinned ?? false }));
    try {
      await Promise.all(go.map((t) => rpc("thread.update", { id: t.id, done: true, unread: false, pinned: false })));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      return;
    }
    toast(`Settled ${plural(go.length, "session")} in ${name}`, { description: still ?? "It comes back to the list with its next session.", action: { label: "Undo", onClick: () => void Promise.all(before.map((b) => rpc("thread.update", b))) }, duration: 6000 });
  };
  const [projMenu, setProjMenu] = useState<{ id: string; name: string; x: number; y: number; under?: Box; row?: Box; w?: number } | null>(null);

  const rowKeys = (e: KeyboardEvent, t: Thread) => {
    // ⌘, ⌃ and ⌥ keys are the app's (⌘⇧D opens Changes), not Pin, Snooze or Settle.
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return;
    // An archived session isn't pinned, snoozed or settled: it comes back first.
    if (t.archived && e.key.length === 1) return;
    if (e.key === "p" || e.key === "P") void act(t, "pin");
    else if (e.key === "d" || e.key === "D") void act(t, "settle");
    else if (e.key === "s" || e.key === "S") void act(t, "snooze", snoozeTimes()[0].at);
    else if (e.key === "F2") setRenaming(t.id);
    else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      // The row's box goes too, so a menu that must open above stands clear of the row rather than over it (menu-place.ts).
      setMenu({ t, x: r.left + 24, y: r.bottom, row: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } });
    }
    // ↑ and ↓ are SideRow's, as in every face's list, folder headers included (SideList.tsx, listArrows).
    else return;
    e.preventDefault();
  };

  /* ---------- The card a row shows when the pointer rests on it ---------- */

  // `fading`: on its way out (motion.ts cardAfter), still on screen and still the one the next row takes over from.
  const [card, setCard] = useState<{ id: string; el: HTMLElement; fading?: boolean } | null>(null);
  const showing = useRef(false);
  showing.current = card !== null;
  const cardTimer = useRef(0);
  const leaveTimer = useRef(0);
  // Nothing floats over a row while you rename, pick several, or have a menu open (a drag hides it as it starts).
  const busy = useRef(false);
  busy.current = renaming !== null || pickedThreads.length > 0 || menu !== null;
  // A menu on its way out (data-closing) no longer counts: the card may come back as it goes.
  const blocked = () => busy.current || document.querySelector(".lc-pop-panel:not([data-closing])") !== null;
  /** It fades now (a press, Escape, the list scrolling), and is gone once the fade has played. */
  const fadeCard = () => {
    window.clearTimeout(cardTimer.current);
    window.clearTimeout(leaveTimer.current);
    setCard((c) => (c && !c.fading ? { ...c, fading: true } : c));
    leaveTimer.current = window.setTimeout(() => setCard(null), MOTION.cardFade);
  };
  const hideCard = fadeCard;
  const pointAt = (id: string, el: HTMLElement) => {
    window.clearTimeout(cardTimer.current);
    window.clearTimeout(leaveTimer.current);
    if (blocked()) return;
    const show = () => !blocked() && el.isConnected && setCard({ id, el });
    // Once one shows (or is lingering, or fading), the next row's takes it over at once, as the pointer runs down the list.
    if (showing.current) show();
    else cardTimer.current = window.setTimeout(show, MOTION.cardWait);
  };
  // A moment's grace, so crossing the gap to the next row doesn't drop the card: it waits, then fades.
  const leaveRow = () => {
    window.clearTimeout(cardTimer.current);
    window.clearTimeout(leaveTimer.current);
    if (showing.current) leaveTimer.current = window.setTimeout(fadeCard, MOTION.cardLinger);
  };
  useEffect(() => {
    if (renaming !== null || picked.size > 0 || menu) hideCard();
  }, [renaming, picked.size, menu]);
  useEffect(
    () => () => {
      window.clearTimeout(cardTimer.current);
      window.clearTimeout(leaveTimer.current);
    },
    [],
  );
  // It goes on a click, a key's Escape, the list scrolling, or the window losing focus.
  useEffect(() => {
    if (!card) return;
    const off = () => hideCard();
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && off();
    const sb = nav.current;
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", off, true);
    window.addEventListener("blur", off);
    sb?.addEventListener("scroll", off, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", off, true);
      window.removeEventListener("blur", off);
      sb?.removeEventListener("scroll", off, true);
    };
  }, [card !== null]);

  /**
    The card's contents: only what the row doesn't say. The title in full, where it is (its project and branch), who works on
    it by name (the row has their mark only), the Mac and whether it has a worktree of its own, when it started and what it has
    used, and its pull request's number and how it stands (since the three-line shapes, the row's own words say it only when they're the pull
    request's). No keys: they're in Settings, Keyboard. How it stands, its changes and when it last moved are the row's.
  */
  const cardBody = (t: Thread) => {
    const project = projects.find((p) => p.id === t.projectId);
    const branch = t.worktree?.branch ?? project?.branch;
    const on = onIt(t, agents, providers);
    const coder = agentOf(t.agent, agents, providers);
    const ref = t.model ?? coder.model;
    const model = modelLabel(ref, providers);
    // "Opus 5.5 + Sol" for a pair; "Forge on Sonnet 5.5"; a model on its own is named once.
    const team = on.pair ? `${on.pair.name}: ${on.pair.lead} leads, ${on.pair.side} works` : coder.name === model ? model : `${coder.name} on ${model}`;
    const u = t.usage;
    const ctx = u?.contextTokens && u.contextWindow ? Math.round((u.contextTokens / u.contextWindow) * 100) : null;
    const used = [`Started ${agoLong(t.createdAt, now)}`, ctx !== null ? `${ctx}% of context` : "", u?.costUsd ? money(u.costUsd) : ""].filter(Boolean).join(" · ");
    return (
      <>
        <p className="lc-sbc-title">{t.title}</p>
        <p className="lc-sbc-where">
          <ProjectTile id={project?.id} name={project?.name ?? "No project"} neutral={Boolean(t.design)} />
          <span className="lc-sbc-pj">{t.design ? designWhere(t, projects) : (project?.name ?? "No project")}</span>
          {branch && (
            <>
              <span className="lc-sbc-dot">·</span>
              <span className="lc-sbc-branch">
                <I.branch size={12} />
                <span>{branch}</span>
              </span>
            </>
          )}
        </p>
        <div className="lc-sbc-facts">
          <span className="lc-sbc-i">
            <ModelMark kind={markOf(ref)} size={14} />
          </span>
          <span>{team}</span>
          <span className="lc-sbc-i">{t.remote ? <I.server size={14} /> : <I.laptop size={14} />}</span>
          {/* A mirrored session runs on the computer it came from, never on this one. */}
          <span>{t.remote ? `${remoteName(t) ?? "Another computer"} · runs there` : `${machine} · ${t.worktree ? "in its own worktree" : "in the project folder"}`}</span>
          <span className="lc-sbc-i">
            <I.clock size={14} />
          </span>
          <span>{used}</span>
          {/* The app that started it through Liner MCP: its row's state line says the state alone, so who started it is said here. */}
          {t.startedBy && (
            <>
              <span className="lc-sbc-i">
                <AppLogo kind={t.startedBy.kind} name={t.startedBy.name} />
              </span>
              <span>Started by {t.startedBy.name}</span>
            </>
          )}
          {/* Its pull request: a row saying something else carries no number. */}
          {t.pr && (
            <>
              <span className="lc-sbc-i">
                <I.pr size={14} />
              </span>
              <span>
                #{t.pr.number} · {prSaid(t.pr).text}
              </span>
            </>
          )}
        </div>
      </>
    );
  };

  /** Where a session is, said on its row when no folder over it says so: its project, or for a design where the design lives. */
  const whereOf = (t: Thread) => (t.design ? designWhere(t, projects) : (projects.find((p) => p.id === t.projectId)?.name ?? "No project"));
  /**
    A session's row (SessionRow, below the sidebar), with what it needs from here, in one of its shapes: on its open folder's
    line, in the flat list grouped by status (`loose`: no folder sits over it, so it names its project on its first line, in a
    put-away row's three lines), or a flat row in a put-away list (which names it on its first line too). Every row carries data-row: a session is on
    the screen once, so ⌘1 to ⌘9 count each session once.
  */
  const row = (t: Thread, shelf: Bucket, shape: RowShape, forks?: { n: number; open: boolean }) => {
    const named = shape === "flat" || shape === "loose";
    drawn.push(`${shape[0]}${t.id}`);
    return (
      <SessionRow
        key={t.id}
        t={t}
        shelf={shelf}
        shape={shape}
        where={named ? whereOf(t) : undefined}
        whereId={named ? (projects.find((p) => p.id === t.projectId)?.id ?? "") : undefined}
        whereNeutral={named ? Boolean(t.design || projects.find((p) => p.id === t.projectId)?.kind === "design") : undefined}
        now={now}
        agents={agents}
        providers={providers}
        run={t.routine ? runs.find((r) => r.id === t.routine!.run) : undefined}
        working={sent.get(t.id) ?? 0}
        current={t.id === current}
        renaming={renaming === t.id}
        picked={picked.has(t.id)}
        picking={picked.size > 0}
        described={card?.id === t.id}
        menuOpen={menu?.t.id === t.id}
        looking={looking(t)}
        appAsk={askFor.get(t.id)}
        forks={forks?.n}
        forksOpen={forks?.open}
        seen={seenRows.current}
        ctl={ctl}
      />
    );
  };

  /** A session on its open folder's line with its forks under it, 16 further in on a branch of their own, and theirs under them. */
  const branch = (t: Thread, depth = 0): ReactNode => {
    const kids = tree.forks.get(t.id) ?? [];
    const shut = shutForks.includes(t.id);
    return (
      <Fragment key={t.id}>
        {row(t, place(t), "line", kids.length ? { n: kids.length, open: !shut } : undefined)}
        {kids.length > 0 && !shut && (
          <div className="lc-sb-kids" style={{ "--lc-sb-in": `${(depth + 1) * 16}px` } as CSSProperties}>
            {kids.map((k) => branch(k, depth + 1))}
          </div>
        )}
      </Fragment>
    );
  };

  /** A put-away place's rows, flat, still named for a screen reader. */
  const block = (name: string, ts: Thread[], bucket?: Bucket) =>
    ts.length > 0 &&
    drawn.push(`§${name}`) > 0 && (
      <section key={name} className="lc-sb-sec" aria-label={name}>
        {ts.map((t) => row(t, bucket ?? place(t), "flat"))}
      </section>
    );
  /**
    One folder (SideCards.tsx FolderLabel), with what it needs from here: open or folded (side-folders.ts folderShown, over
    lc:sb-open and lc:sb-folded), its one folded mark, and open, its sessions on the line. No date and no count on the label
    (the owner, 2026-11-29: "remove date"): the order already says which was used last. `all` is every session it lists,
    forks too. Settled sessions are not under a folder: they are in the Settled place, from the Sessions menu (the owner,
    2026-12-15, taking away the folder's settled line).
  */
  const folderRow = (f: { id: string; name: string; tile: ReactNode; top: Thread[]; all: Thread[]; sum: ReturnType<typeof sums>; actions?: ReactNode; menu?: (e: React.MouseEvent<HTMLDivElement>) => void; empty?: ReactNode; drop?: ReturnType<typeof drop>; gone?: ReactNode }) => {
    const open = isOpen(f.id, f.sum);
    const m = f.sum.mark;
    drawn.push(`▸${f.id}:${open ? "open" : ""}`);
    return (
      <FolderLabel
        key={f.id || "none"}
        {...f.drop}
        // Where the keyboard goes back to once a fold moves the label (foldProject).
        data-fd={f.id}
        name={f.name}
        label={`${f.name}, ${plural(f.all.length, "session")}${m ? `, ${MARK_WORD[m.state].toLowerCase()}` : ""}`}
        tile={f.tile}
        // Folded, the one mark for what waits inside, moving while one of them works, the open session too (as its card's does).
        mark={m ? <SideMark state={m.state} size={12} /> : undefined}
        open={open}
        onToggle={() => foldProject(f.id, f.all.map((t) => t.id), open)}
        actions={f.actions}
        onContextMenu={f.menu}
      >
        {/* Built only while open: a folded folder's sessions cost nothing on each of the engine's events. */}
        {open && f.gone}
        {!open ? null : f.top.length ? f.top.map((t) => branch(t)) : f.empty}
      </FolderLabel>
    );
  };
  /** Pinned, a folder like a project's with its grey pin tile, which takes a session dropped on it. */
  const pinned = () =>
    pinnedList.length > 0 &&
    folderRow({
      id: PINNED,
      name: "Pinned",
      // A grey tile with the pin, in the place a project's tile takes, so Pinned lines up with them.
      tile: (
        <span className="lc-crumb-tile" data-neutral aria-hidden>
          <I.pin size={10} />
        </span>
      ),
      top: pinnedList,
      all: pinnedList,
      sum: pinnedSum,
      drop: drop("pinned"),
    });
  /** Takes a group away: its sessions go back to their projects, and Undo brings it back with them in it. */
  const removeGroup = (g: (typeof groups)[number]) => {
    const before = groups;
    void rpc("groups.save", { groups: groups.filter((x) => x.id !== g.id) }).then(
      () => toast(`Removed the ${g.name} group`, { description: "Its sessions are back in their projects.", action: { label: "Undo", onClick: () => void rpc("groups.save", { groups: before }) }, duration: 5000 }),
      (e: Error) => toast.error(e.message),
    );
  };
  /** Your groups, each a folder with a grey tile of its initials, taking a session dropped on it. */
  const groupBlocks = () =>
    byGroup.map(({ g, list: ts, sum }) =>
      folderRow({
        id: `group:${g.id}`,
        name: g.name,
        tile: <ProjectTile id={`group:${g.id}`} name={g.name} neutral />,
        top: ts,
        all: ts,
        sum,
        actions: (
          // Its one action, so its one button, before the chevron while you point at the label.
          <button type="button" className="lc-sb-a lc-sb-gx l-focus" aria-label={`Remove the ${g.name} group`} title="Remove the group: its sessions go back to their projects" onClick={() => removeGroup(g)}>
            <I.close size={16} />
          </button>
        ),
        empty: <p className="lc-sb-hint">Drag a session here, or right-click one.</p>,
        drop: drop(`group:${g.id}`),
      }),
    );
  /** A project whose folder is gone, pointed at the folder you pick (project.relocate); its sessions stay. */
  const findFolder = (id: string) =>
    void bridge.pickFolder().then((path) => {
      if (path)
        void rpc("project.relocate", { id, path }).then(
          (p) => toast.success(`Found ${p.name}`, { description: os.tilde(p.path) }),
          (e: Error) => toast.error(e.message),
        );
    });
  /** A project's folder, or Designs, or the sessions of no project: + starts a session in it (not in the last two) and ··· opens its menu, the right-click's. */
  const projectFolder = (x: { id: string; name: string; last: number | null; section?: ReturnType<typeof tree.section> }) =>
    folderRow({
      id: x.id,
      name: x.name,
      // The project's tile in its own colour (project-tint.ts); Designs and No project a grey one.
      tile: <ProjectTile id={x.id || undefined} name={x.name} neutral={x.id === DESIGNS} />,
      top: x.section?.list ?? [],
      all: x.section?.all ?? [],
      // A folder listed with nothing to show (it holds the open session, now settled or snoozed): never live, not holding what it doesn't list, no folded mark.
      sum: x.section?.sum ?? { live: false, holdsCurrent: false, mark: null },
      menu: (e) => (e.preventDefault(), setProjMenu({ id: x.id, name: x.name, x: e.clientX, y: e.clientY })),
      // Its folder gone (moved, renamed, deleted): one quiet line, and the way to point it at where the folder is now.
      gone: projects.find((p) => p.id === x.id)?.missing ? (
        <p className="lc-sb-hint">
          Folder not found ·{" "}
          <button type="button" className="lc-linkbtn l-focus" onClick={() => findFolder(x.id)}>
            Find it…
          </button>
        </p>
      ) : undefined,
      actions: (
        <>
          {/* One ··· opening the folder's menu, the right-click's: Settle the project (the + and the label itself start and fold). First, so the + sits by the chevron. */}
          <button
            type="button"
            className="lc-sb-a l-focus"
            aria-label={`Settle and more for ${x.name}`}
            title="Settle the project and more"
            aria-haspopup="menu"
            aria-expanded={projMenu?.id === x.id}
            data-open={projMenu?.id === x.id || undefined}
            onClick={(e) => {
              // Hung under the ···, right edges on one line (menu-place.ts), or from the folder's left edge with no room for that.
              const r = e.currentTarget.getBoundingClientRect();
              setProjMenu({ id: x.id, name: x.name, x: r.right, y: r.bottom, under: r, row: e.currentTarget.closest(".lc-sb-fd-h")?.getBoundingClientRect(), w: menuWidth(PROJ_MENU_W, r) });
            }}
          >
            <I.more size={16} />
          </button>
          {/* A + that starts a session in this project; not on Designs or on sessions of no project. */}
          {x.id && x.id !== DESIGNS && (
            <button type="button" className="lc-sb-a l-focus" data-new aria-label={`New chat in ${x.name}`} title={`New chat in ${x.name}`} onClick={() => onNew(x.id)}>
              <I.plus size={16} />
            </button>
          )}
        </>
      ),
    });
  /** A list with nothing in it, in the one empty state (system.tsx Empty, board 2 topic 4) at the sidebar's left: its own small icon, what's missing, one sentence on how to fill it, and at most one small button where there is a next step. */
  const none = (icon: ReactNode, what: string, how: string, next?: { label: string; onClick: () => void }) => <Empty className="lc-sb-none" align="left" icon={icon} title={what} line={how} action={next} />;
  const listed: Record<View, number> = {
    folder: groupBy === "status" ? flat.length : (byBucket.pinned.length ? 1 : 0) + byGroup.length + folders.shown.length + (folders.none ? 1 : 0),
    // Your add-ons are never empty: with no apps the list holds the one row to the Add-ons page.
    addons: 1,
    snoozed: byBucket.snoozed.length,
    settled: byBucket.settled.length,
    archive: archivedList.length,
  };
  const empty =
    listed[view] > 0
      ? null
      : view === "snoozed"
        ? none(<I.snooze size={16} />, "Nothing snoozed", "Snooze a session from its row (S), and it comes back by itself.")
        : view === "settled"
          ? none(<I.settle size={16} />, "Nothing settled", "Settle a finished session from its row (D) to put it out of the way.")
          : view === "archive"
            ? none(<I.box size={16} />, "Nothing archived", "Archive a session from its right-click menu. It waits here until you bring it back.")
            : // No session to show in any project, whether you have projects or not (a project with nothing to show has no folder): start one. Settled at the foot still counts what was put away.
              none(<I.compose size={16} />, "No sessions yet", "A session you start shows up here.", { label: "New", onClick: () => onNew() });
  // Carry on's count, for its row in the menu (CarryOn knows it before its panel opens), and the way to open that panel.
  const [carryCount, setCarryCount] = useState(0);
  // Carry on switched off in Settings: no row in either menu names it or opens its panel (its count from before may be left over).
  const carryOn = useEngine((s) => carryOnOn(s.settings));
  // The New button under the lights: Code's New, or what Design's or Security's body says is its own new thing (SideList.tsx useFieldNew).
  const faceNew = useFieldNewNow();
  // Liner Design's New design and Library open the same page, the Library (2026-12-13): the Library row is the one lit while it shows.
  // Code's says New since sidebar B (2026-12-17, the person accepted it): Home then offers a code session or one with bots.
  const fresh: FieldNew | null = faceBody ? (face === "design" && faceNew ? { ...faceNew, on: false } : faceNew) : { label: "New", title: `New (${os.keys(shortcutOf("new") ?? "mod+n")})`, on: homeOn, onClick: () => onNew() };
  const designCount = useDesignCount();
  const carryOpen = useRef<(() => void) | null>(null);
  // A put-away place, or your add-ons, shown in the folders' place with its back row over it.
  const away: PutAway | "addons" | null = view === "folder" ? null : view;
  const backToFolders = () => ((focusNext.current = ".lc-sb-vw"), setView("folder"));
  // The Add-ons place: with apps of your own it opens their list in the list's place, with none the Add-ons page; outside Code
  // (Liner Design shows the places too) always the page, as its body has no place for that list.
  const ownApps = !faceBody && Boolean(onApp) && pages.length > 0;
  const openAddons = () => (!ownApps ? onAddons?.() : view === "addons" ? backToFolders() : ((focusNext.current = ".lc-sb-backb"), setView("addons")));

  /*
    The places, round icon buttons at the end of the top row (sidebar B, 2026-12-17; library-ui.ts placesOf): the Library,
    Add-ons and Routines (while switched on), each named for a screen reader and in its tooltip, lit while its page shows.
    Liner Design shows its own Library of designs in the Library's place (⌘⇧O still opens the whole Library from there), and
    Liner Security the Library alone, over its own pages. What was a count beside a name is a small dot on the button now, and
    stays in its spoken name ("Library, 2 new").
  */
  const round = (key: string, icon: ReactNode, label: string, title: string, on: boolean | undefined, onClick: (() => void) | undefined, dot?: boolean, cls = "") =>
    onClick && (
      <button key={key} type="button" className={`lc-btn lc-sb-rb l-focus${cls}`} aria-current={on ? "page" : undefined} aria-label={label} title={title} onClick={onClick}>
        {icon}
        {dot && <span className="lc-sb-rb-dot" aria-hidden />}
      </button>
    );
  const placeRow: Record<PlaceRow, ReactNode> = {
    // Liner Design's Library, the face's first page with every design on it.
    designs: round("designs", <N.library size={16} />, `Library${designCount !== null ? `, ${designCount === 1 ? "1 design" : `${designCount} designs`}` : ""}`, "Library: every design", faceHomeOn, () => openLibrary("list")),
    library: round("library", <N.library size={16} />, `Library${libraryNew ? `, ${newWords(libraryNew)}` : ""}`, `Library: what your agents made (${os.keys(shortcutOf("library") ?? [])})`, libraryOn, onLibrary, libraryNew > 0, " lc-sb-lib"),
    addons: round("addons", <N.puzzle size={16} />, "Add-ons", "Add-ons: connections, panels and apps", view === "addons" || addonsOn, onAddons && openAddons),
    routines: round("routines", <N.routines size={16} />, `Routines${routinesNote ? `, ${routinesNote}` : ""}`, `Routines${routinesNote ? ` · ${routinesNote}` : ""}`, routinesOn, onRoutines, handed > 0),
  };
  /*
    How many need you, said once: on the Sessions heading while it shows (the pill), else as a quiet row under the top row, in
    Liner Design, Liner Security and a put-away place, where the heading isn't drawn. Pressed, either opens the first of them,
    in the Code face (App.tsx go).
  */
  const headingShown = !faceBody && !away;
  const needsWords = `${waits} ${waits === 1 ? "needs" : "need"} you`;
  const needsRow = waits > 0 && !headingShown && (
    <div className="lc-sb-places">
      <button type="button" className="lc-sb-place lc-sb-needrow l-focus" aria-label={`${needsWords}: open the first`} title="Open the first session that needs you" onClick={firstNeeds}>
        <StateMark state="needs" size={14} />
        <span>{needsWords}</span>
      </button>
    </div>
  );
  /*
    The top row under the lights, the same shape in every face (sidebar B): the face's new thing as one wide pill (Code's New,
    Design's New design, Security's Start a scan, their bodies say theirs with useFieldNew), under the same key (⌘N, App.tsx's
    "new" goes by the face), then the face's places as round buttons.
  */
  const topRow = (
    <div className="lc-sb-tops">
      {fresh && (
        <button type="button" className="lc-btn lc-sb-new l-focus" aria-current={fresh.on ? "page" : undefined} title={fresh.title ?? fresh.label} onClick={fresh.onClick}>
          {/* Each face's own: compose for New, the pen for New design, the shield for Start a scan, as that action shows elsewhere. */}
          {fresh.icon ?? NEW_ICON[face]}
          <span>{fresh.label}</span>
        </button>
      )}
      {placesOf(face, ROUTINES_ON).map((p) => placeRow[p])}
    </div>
  );

  const out = (
    <nav
      ref={nav}
      className="lc-sb"
      aria-label={face === "design" ? "Designs" : face === "security" ? "Security" : "Sessions"}
      // A folder's mark as the folder icon in its project's colour (the default), or none at all, in place of its initials (the list menu's Project mark).
      data-tile={tiles === "letters" ? undefined : tiles}
    >
      {/*
        The traffic lights, then Hide and Search beside them, the window's drag area, and Back and Forward at the row's end
        (2026-12-03, a cleaner top: Search is an icon, not a field). Search opens the command palette (⌘K, said in its title),
        which already searches sessions, projects and commands. The name is at the foot.
      */}
      <div className="lc-sb-head" data-drag>
        <button type="button" className="lc-ib lc-sb-hb l-focus" aria-label="Hide the sidebar" title="Hide the sidebar" onClick={onHide}>
          <N.sidebar size={16} />
        </button>
        <button type="button" className="lc-ib lc-sb-hb l-focus" aria-label="Search" title={`Search sessions, projects and commands (${os.keys("mod+k")})`} onClick={onSearch}>
          <N.search size={16} />
        </button>
        <span className="lc-grow" data-drag />
        <button type="button" className="lc-ib lc-sb-hb l-focus" aria-label="Back" title="Back" disabled={!onBack} onClick={onBack}>
          <N.back size={16} />
        </button>
        <button type="button" className="lc-ib lc-sb-hb l-focus" aria-label="Forward" title="Forward" disabled={!onForward} onClick={onForward}>
          <N.forward size={16} />
        </button>
      </div>

      {topRow}

      {faceBody ? (
        <>
        {/* Liner Design and Liner Security: how many need you under the top row, then the face's own body. */}
        {needsRow}
        <div className="lc-sb-design" data-face={face}>{faceBody}</div>
        </>
      ) : (
      <>
      {needsRow}
      {/*
        Bots and Sessions scroll as one list under the top row (sidebar B), and the foot stays. Each has its heading inside the
        list: Bots folds and its + is New bot; "Sessions" switches what the list shows (Active, Settled, Snoozed, Archive, Carry
        on), the ··· at its end holds how it is laid out (Group by ›, Sort by ›, Look ›, New group), and its + adds a project.
        In a put-away place or your add-ons the Sessions heading is that place's back row, "‹ Settled 12", "‹ Add-ons". The list
        dissolves where it runs on past an edge.
      */}
      <div
        ref={scroller}
        className="lc-sb-scroll"
        data-up={edges.up || undefined}
        data-down={edges.down || undefined}
        // The order holds while the pointer is over the list, and a moment after a press or a key acts on a row in it.
        onPointerEnter={() => ((over.current = true), settle())}
        onPointerLeave={() => ((over.current = false), settle())}
        onClickCapture={acted}
        onKeyDownCapture={(e) => (e.key === "Enter" || e.key === " ") && acted()}
      >
        <div className="lc-sb-inner lc-sl-list">
          <span className="lc-sb-plate" aria-hidden style={plate ? { transform: `translate(${plate.x}px, ${plate.y}px)`, width: plate.w, height: plate.h, opacity: 1 } : { opacity: 0 }} />
      {/* Bots stand over the folders only: a put-away place (Archived, Snoozed, Settled, Add-ons) shows its own list alone. */}
      {onBot && onNewBot && view === "folder" && (
        <section className="lc-sb-botsec" aria-label="Bots">
          <div className="lc-sb-lrow" data-k="bots">
            <button type="button" className="lc-sb-vw lc-sb-vfold l-focus" aria-expanded={botsFold === "open"} title={botsFold === "open" ? "Fold the bots" : "Show the bots"} onClick={() => setBotsFold(botsFold === "open" ? "folded" : "open")}>
              <span>Bots</span>
              {/* Folded, how many ask you something, so a question is never out of sight. */}
              {botsFold === "folded" && listedBots.asks > 0 && <span className="lc-sb-vw-note">· {listedBots.asks} {listedBots.asks === 1 ? "asks" : "ask"}</span>}
              <I.chevD size={12} />
            </button>
            <span className="lc-grow" />
            {onNewGroup && listedBots.live.length > 0 ? (
              // With a bot to lead one, the + offers a group chat too, and where your bots live (this Mac, your servers): a small menu.
              <Pop label="New bot or group chat" menu align="end" width={200} triggerClass="lc-ib lc-sb-lopt" triggerAttrs={{ title: "New bot or group chat" }} trigger={<N.plus size={16} />}>
                {(close) => (
                  <div className="lc-sb-menu lc-sl-menu">
                    <Row title="New bot" icon={<I.robot size={16} />} keepIcon onPick={() => (close(), onNewBot())} />
                    <Row title="New group chat" icon={<I.group size={16} />} keepIcon onPick={() => (close(), onNewGroup())} />
                    <Sep />
                    <Row title="Where bots live" icon={<I.server size={16} />} keepIcon onPick={() => (close(), openBotPlaces())} />
                  </div>
                )}
              </Pop>
            ) : (
              <button type="button" className="lc-ib lc-sb-lopt l-focus" aria-label="New bot" title="New bot" onClick={onNewBot}>
                <N.plus size={16} />
              </button>
            )}
          </div>
          {botsFold === "open" && drawn.push(`bots:${listedBots.live.map((b) => b.id).join(",")}`) > 0 && <BotList current={currentBot} onBot={onBot} onNewBot={onNewBot} now={now} all={botsAll === "all"} onAll={(on) => setBotsAll(on ? "all" : "some")} />}
          {/* Group chats, after the bots. */}
          {botsFold === "open" && onGroup && listedBots.groups.length > 0 && drawn.push(`groups:${listedBots.groups.map((g) => g.id).join(",")}`) > 0 && <GroupList current={currentGroup} onGroup={onGroup} />}
        </section>
      )}
      <div className="lc-sb-lrow" data-k="sessions">
        {away ? (
          <div className="lc-sb-lab lc-sb-back">
            <button type="button" className="lc-ib lc-sb-backb l-focus" aria-label="Back to sessions" title="Back to sessions" onClick={backToFolders}>
              <I.chevL size={16} />
            </button>
            <span>{PUT_AWAY[away]}</span>
            {(away === "settled" || away === "snoozed") && <em>{away === "settled" ? byBucket.settled.length : byBucket.snoozed.length}</em>}
          </div>
        ) : (
          <>
            <Pop
              // Its spoken name starts with the word it shows.
              label="Sessions: switch between active, settled, snoozed and archived sessions"
              menu
              align="start"
              width={220}
              triggerClass="lc-sb-vw"
              triggerAttrs={{ title: "Switch session view or carry on" }}
              trigger={
                <>
                  <span>Sessions</span>
                  {groupBy === "status" && <span className="lc-sb-vw-note">· Status</span>}
                  <I.chevD size={12} />
                </>
              }
            >
              {(close) => {
                const pick = (v: PutAway) => () => (close(), (focusNext.current = ".lc-sb-backb"), setView(v));
                return (
                  <div className="lc-sb-menu lc-sl-menu">
                    <Row title="Active sessions" icon={<I.list size={16} />} keepIcon on={view === "folder"} onPick={() => (close(), setView("folder"))} />
                    {putAwayAll.settled > 0 && <Row title="Settled" icon={<I.settle size={16} />} keepIcon end={putAwayAll.settled} onPick={pick("settled")} />}
                    {putAwayAll.snoozed > 0 && <Row title="Snoozed" icon={<I.snooze size={16} />} keepIcon end={putAwayAll.snoozed} onPick={pick("snoozed")} />}
                    <Row title="Archived" icon={<I.box size={16} />} keepIcon end={putAwayAll.archive || undefined} onPick={pick("archive")} />
                    {carryOn && (
                      <>
                        <Sep />
                        <Row
                          title="Carry on"
                          icon={<I.carry size={16} />}
                          keepIcon
                          end={carryCount > 0 ? <Num value={carryCount} /> : undefined}
                          opens="carry"
                          onPick={() => {
                            close();
                            // Once the menu has gone and given the keyboard back, the panel opens and takes it.
                            window.setTimeout(() => carryOpen.current?.());
                          }}
                        />
                      </>
                    )}
                  </div>
                );
              }}
            </Pop>
            <span className="lc-grow" />
            {/* How many sessions need you, amber, at the heading's end before its ···: pressed, the first of them opens. */}
            {waits > 0 && headingShown && (
              <button type="button" className="lc-sb-needs l-focus" aria-label={`${needsWords}: open the first`} title="Open the first session that needs you" onClick={firstNeeds}>
                <Tag tone="warn">
                  {/* Narrow, the tag says the number alone (app.css), so "Sessions" stays whole; its label keeps the words. */}
                  {waits}
                  <span className="lc-sb-needs-w"> {waits === 1 ? "needs" : "need"} you</span>
                </Tag>
              </button>
            )}
            {/*
              The list's ··· (the owner, 2026-12-15: "the 3 dot option session are too long"): five rows, each choice opening
              beside its row (ui.tsx SubMenu, as a row's Snooze until does), the one in use said at the row's end. A pick in a
              side list applies at once and leaves the menus open, so several can be set in one visit; New group closes them.
              The stored choices keep their keys (lc:sb-group, lc:sb-order, lc:sb-bands, lc:sb-tile). Add a project is the
              heading's own + beside it (sidebar B: one purpose, one control).
            */}
            <Pop
              label="List display and organization options"
              menu
              align="end"
              width={228}
              triggerClass="lc-ib lc-sb-lopt"
              triggerAttrs={{ title: "Group, sort and look" }}
              trigger={<N.more size={16} />}
            >
              {(close) => (
                <div className="lc-sb-menu lc-sl-menu">
                  <SubMenu title="Group by" value={groupBy === "folder" ? "Folder" : "Status"} label="Group by" width={180}>
                    {() => (
                      // In the list menu's own wrapper, so a side list is the same pop as the menu: its padding, corner and rows.
                      <div className="lc-sb-menu lc-sl-menu">
                        <Row title="Folder" keepIcon on={groupBy === "folder"} onPick={() => setGroupBy("folder")} />
                        <Row title="Status" keepIcon on={groupBy === "status"} onPick={() => setGroupBy("status")} />
                      </div>
                    )}
                  </SubMenu>
                  <SubMenu title="Sort by" value={order === "activity" ? "Last activity" : "Date started"} label="Sort by" width={196}>
                    {() => (
                      // In the list menu's own wrapper, so a side list is the same pop as the menu: its padding, corner and rows.
                      <div className="lc-sb-menu lc-sl-menu">
                        <Row title="Last activity" keepIcon on={order === "activity"} onPick={() => setOrder("activity")} />
                        <Row title="Date started" keepIcon on={order === "started"} onPick={() => setOrder("started")} />
                        {/* Ticked while what needs you leads in each folder; grouped by status its headings do that, so it shows only by folder. */}
                        {groupBy === "folder" && (
                          <>
                            <Sep />
                            <Row title="Needs you first" keepIcon on={first} onPick={() => setNeedsFirst(first ? "off" : "on")} />
                          </>
                        )}
                      </div>
                    )}
                  </SubMenu>
                  <SubMenu title="Look" label="Look" width={212}>
                    {() => (
                      // In the list menu's own wrapper, so a side list is the same pop as the menu: its padding, corner and rows.
                      <div className="lc-sb-menu lc-sl-menu">
                        {/* What stands before a project's name: its initials on its own colour, the usual folder icon, or nothing. */}
                        <PanelHead>Project mark</PanelHead>
                        <Row title="Initials" keepIcon on={tiles === "letters"} onPick={() => setTiles("letters")} />
                        <Row title="Folder" keepIcon on={tiles === "folder"} onPick={() => setTiles("folder")} />
                        <Row title="None" keepIcon on={tiles === "none"} onPick={() => setTiles("none")} />
                      </div>
                    )}
                  </SubMenu>
                  {/* Your groups are folders: by status nothing would show a new one, so grouped by status the menu ends at Look. */}
                  {groupBy === "folder" && (
                    <>
                      <Sep />
                      <Row title="New group" icon={<I.plus size={16} />} onPick={() => (close(), setNaming({}))} />
                    </>
                  )}
                </div>
              )}
            </Pop>
            <button type="button" className="lc-ib lc-sb-lopt l-focus" aria-label="Add a project" title="Add a project" onClick={addProject}>
              <N.plus size={16} />
            </button>
          </>
        )}
        <CarryOn projectId={recentProject} now={now} onOpen={onOpen} onCarryOn={onCarryOn} side={() => nav.current} onCount={setCarryCount} opener={carryOpen} />
      </div>

      {naming && (
        <form
          className="lc-sb-newg"
          onSubmit={(e) => {
            e.preventDefault();
            const v = new FormData(e.currentTarget).get("name")?.toString().trim();
            if (v) void newGroup(v, naming.forThread);
            setNaming(null);
          }}
        >
          <input name="name" autoFocus placeholder="Name the group, like Launch week" aria-label="The group's name" onKeyDown={(e) => e.key === "Escape" && setNaming(null)} onBlur={(e) => !e.target.value.trim() && setNaming(null)} />
        </form>
      )}

          {/* By status: no folders and no line, every open session under its heading (Needs you, Working, Done), live ones first, each naming its project. */}
          {view === "folder" &&
            groupBy === "status" &&
            bands.map(
              (b) =>
                drawn.push(`§${b.kind}`) > 0 && (
                  <section key={b.kind} className="lc-sb-rows" data-flat data-band={b.kind} aria-label={b.name}>
                    <h3 className="lc-sb-bh">{b.name}</h3>
                    {b.list.map((t) => row(t, place(t), "loose"))}
                  </section>
                ),
            )}
          {view === "folder" && groupBy === "folder" && (
            <>
              {pinned()}
              {groupBlocks()}
              {folders.shown.map(projectFolder)}
              {folders.none && projectFolder({ id: "", name: "No project", last: lastUsed(folders.none.all), section: folders.none })}
            </>
          )}
          {/*
            Your add-ons in the folders' place, under "‹ Add-ons": your apps (an add-on panel placed "page"), each with its own
            icon, then Build an add-on and the Add-ons page itself; with no apps, one row that opens that page (a choice kept
            from before, lc:sb-list "addons"). No app tracks anything new yet, so no row says "N new".
          */}
          {view === "addons" && onAddons && (
            <div className="lc-sb-apps" role="group" aria-label="Add-ons">
              {onApp &&
                pages.map((a) => {
                  // Its own icon, or a grey puzzle where it chose none.
                  const Icon = a.panel?.icon ? appIcon(a.panel.icon) : I.puzzle;
                  return (
                    <button key={a.id} type="button" className="lc-sb-app lc-sb-stop l-focus" aria-current={appOn === a.id ? "page" : undefined} title={a.name} onClick={() => onApp(a.id)} onKeyDown={listArrows}>
                      <Icon size={14} />
                      <span>{a.name}</span>
                    </button>
                  );
                })}
              {ownApps && (
                <button type="button" className="lc-sb-app lc-sb-stop l-focus" data-make title="Build an add-on with an agent" onClick={onMakeAddon ?? onAddons} onKeyDown={listArrows}>
                  <I.plus size={14} />
                  <span>Build an add-on</span>
                </button>
              )}
              <button type="button" className="lc-sb-app lc-sb-stop l-focus" aria-current={addonsOn ? "page" : undefined} title="Add-ons: connections, panels and apps" onClick={onAddons} onKeyDown={listArrows}>
                <N.puzzle size={14} />
                <span>{ownApps ? "All add-ons" : "Add-ons"}</span>
              </button>
            </div>
          )}
          {view === "snoozed" && block("Snoozed", byBucket.snoozed, "snoozed")}
          {view === "settled" && block("Settled", byBucket.settled, "settled")}
          {view === "archive" && block("Archive", archivedList)}
          {empty && drawn.push("none") > 0 && empty}
        </div>
        <div className="lc-sb-blur" aria-hidden />
      </div>

      {/* Several rows picked: one action for them all, as their own rows' buttons would do it one by one. */}
      {pickedThreads.length > 1 && (
        <div className="lc-sb-bulk" role="toolbar" aria-label={`${pickedThreads.length} sessions picked`}>
          <span className="lc-sb-bulk-n">{pickedThreads.length} picked</span>
          <button type="button" className="lc-sb-a l-focus" aria-label="Settle them" title="Settle them" onClick={() => void bulk("Settled", { done: true, unread: false, pinned: false })}>
            <I.settle size={16} />
          </button>
          <button
            type="button"
            className="lc-sb-a l-focus"
            aria-label="Snooze them for an hour"
            title="Snooze them for an hour"
            onClick={() => {
              const at = snoozeTimes()[0];
              void bulk("Snoozed", { snoozedUntil: at.at, wake: null }, `Back at ${at.note}`);
            }}
          >
            <I.snooze size={16} />
          </button>
          <button type="button" className="lc-sb-a l-focus" aria-label="Archive them" title="Archive them" onClick={() => void bulk("Archived", { archived: true })}>
            <I.box size={16} />
          </button>
          <Pop label="Move them to a group" side="top" align="center" width={230} triggerClass="lc-sb-a" trigger={<I.label size={16} />}>
            {(close) => (
              <div className="lc-sb-menu">
                <PanelHead>Group</PanelHead>
                {groups.map((g) => (
                  <Row key={g.id} title={g.name} onPick={() => (close(), void bulk("Moved", { group: g.id }, `To ${g.name}`))} />
                ))}
                {groups.length === 0 && <p className="lc-quiet lc-pop-note">No groups yet. Make one from a session's right-click menu.</p>}
                {pickedThreads.some((t) => t.group) && (
                  <>
                    <Sep />
                    <Row title="Take them out of their group" icon={<I.minus size={16} />} onPick={() => (close(), void bulk("Moved", { group: null }, "Out of their groups"))} />
                  </>
                )}
              </div>
            )}
          </Pop>
          <span className="lc-grow" />
          <button type="button" className="lc-sb-a l-focus" aria-label="Let go of them" title="Let go of them (Esc)" onClick={clearPicked}>
            <I.close size={16} />
          </button>
        </div>
      )}

      {(() => {
        const t = card && card.el.isConnected ? threads.find((x) => x.id === card.id && !x.archived) : undefined;
        return t && createPortal(<SessionCard el={card!.el} side={nav.current} fading={Boolean(card!.fading)}>{cardBody(t)}</SessionCard>, document.body);
      })()}

      {/* A folder's menu holds what its label's own buttons don't do: the + starts a chat in it and the label folds it (one purpose, one control). */}
      <ContextMenu at={projMenu} label={projMenu ? `Actions for ${projMenu.name}` : "A project"} onClose={() => setProjMenu(null)} width={projMenu?.w ?? PROJ_MENU_W}>
        {(close) =>
          projMenu && (
            <>
              <Row title="Settle the project" note="Its finished sessions go to Settled" icon={<I.settle size={16} />} onPick={() => (close(), void settleProject(projMenu.id, projMenu.name))} />
            </>
          )
        }
      </ContextMenu>

      <ContextMenu at={menu} label={menu ? `Actions for ${menu.t.title}` : "Actions"} onClose={() => setMenu(null)} width={menu?.w ?? ROW_MENU_W}>
        {(close) =>
          menu && (
            <SessionMenu
              key={menu.t.id}
              t={menu.t}
              now={now}
              groups={groups}
              close={close}
              beside={onBeside && current && current !== menu.t.id ? () => onBeside(menu.t.id) : undefined}
              act={act}
              wake={wake}
              moveTo={moveTo}
              newGroup={() => setNaming({ forThread: menu.t.id })}
              rename={() => setRenaming(menu.t.id)}
              archive={archive}
              unarchive={unarchive}
            />
          )
        }
      </ContextMenu>

      </>
      )}

      {/* A new Liner Code, ready or on its way: a card over the foot, until it goes in or you put it away (until a newer one). */}
      {(() => {
        const n = updateMode !== "off" && update.dismissed.app !== update.app.latest && (update.app.state === "ready" || update.app.state === "downloading") ? appNotice(update.app) : null;
        if (!n) return null;
        const busy = working > 0 && update.app.state === "ready" ? ` ${plural(working, "session")} ${working === 1 ? "is" : "are"} working.` : "";
        return (
          <div className="lc-sb-update" role="status">
            <I.download size={16} />
            <div className="lc-sb-update-t">
              <b>{n.title}</b>
              <span>{update.app.state === "ready" ? `Restart now, or it goes in when you next quit.${busy}` : n.body}</span>
            </div>
            {n.action && update.app.state === "ready" && (
              <button type="button" className="lc-sb-update-go l-focus" onClick={n.action.onClick}>
                Restart
              </button>
            )}
            <button type="button" className="lc-sb-a l-focus" aria-label="Put it away" title="Put it away until a newer version" onClick={() => updates.dismiss("app")}>
              <I.close size={16} />
            </button>
          </div>
        );
      })()}

      {/* Along the foot, under a hairline: the name, which is the Code, Design and Security switch, then Inbox and the usage ring in Code, then Settings (your account is in Settings). */}
      <div className="lc-sb-foot" onClick={tapMe}>
        {onFace ? (
          <Pop
            label={`Liner ${FACE_NAME[face]}. Switch between Code, Design and Security`}
            menu
            side="top"
            // As wide as the sidebar inside its insets, and never past its edge onto the paper.
            width="within"
            within={() => nav.current}
            triggerClass="lc-sb-facepick lc-sb-name"
            trigger={
              <>
                {/* "Liner" in ink and the face in grey after it, so it reads as the app's name; no tile. */}
                <span className="lc-brand">Liner</span>
                <span className="lc-sb-name-face">{FACE_NAME[face]}</span>
                <I.chevD size={12} />
              </>
            }
          >
            {(close) => (
              <div className="lc-sb-menu">
                <button type="button" role="menuitemradio" aria-checked={face === "code"} className="lc-face-opt l-focus" onClick={() => (close(), onFace("code"))}>
                  <span className="lc-face-tile" data-face="code"><I.terminal size={14} /></span>
                  <span className="lc-face-tx">
                    <b>Code</b>
                    <small>Sessions in your projects</small>
                  </span>
                  {face === "code" && <I.check size={12} />}
                </button>
                <button type="button" role="menuitemradio" aria-checked={face === "design"} className="lc-face-opt l-focus" onClick={() => (close(), onFace("design"))}>
                  <span className="lc-face-tile" data-face="design"><I.design size={14} /></span>
                  <span className="lc-face-tx">
                    <b>Design</b>
                    <small>Frames drawn with an agent</small>
                  </span>
                  {face === "design" && <I.check size={12} />}
                </button>
                <button type="button" role="menuitemradio" aria-checked={face === "security"} className="lc-face-opt l-focus" onClick={() => (close(), onFace("security"))}>
                  <span className="lc-face-tile" data-face="security"><I.shield size={14} /></span>
                  <span className="lc-face-tx">
                    <b>Security</b>
                    <small>Findings and scans</small>
                  </span>
                  {face === "security" && <I.check size={12} />}
                </button>
              </div>
            )}
          </Pop>
        ) : (
          // With nothing to switch to, the name alone, still the Demo's six taps.
          <span className="lc-sb-name" role="presentation">
            <span className="lc-brand">Liner</span>
            <span className="lc-sb-name-face">{FACE_NAME[face]}</span>
          </span>
        )}
        <span className="lc-grow" />
        {/* Inbox and the usage ring beside Settings (board Foot): Code's, so in Code alone (Design's and Security's longer names need the room). */}
        {onInbox && face === "code" && (
          <button type="button" className="lc-ib lc-sb-fi l-focus" aria-current={inboxOn ? "page" : undefined} aria-label={inboxDot ? "Inbox, something needs you" : "Inbox"} title={inboxDot ? "Inbox: something needs you" : "Inbox"} onClick={onInbox}>
            <N.inbox size={16} />
            {inboxDot && <span className="lc-sb-fdot" aria-hidden />}
          </button>
        )}
        {face === "code" && <FootUsage />}
        <button type="button" className="lc-ib l-focus" aria-label="Settings and your account" title="Settings and your account" onClick={onSettings}>
          <N.settings size={16} />
        </button>
      </div>
    </nav>
  );

  /*
    The keyboard's home when the control it was on goes as the list is drawn again: a place's back row takes it from the list's
    menu or the foot's Settled and Add-ons rows, the list's menu button from that back row, and an answered card's session
    (SideCards.tsx takeAnswered) its own row, which stays where it stands, else the next row, else the Library's. Only while the
    keyboard was in the sidebar and now has nowhere to be (the page itself): never taken from the message box or anything else
    that has it.
  */
  const focusNext = useRef<string | string[] | null>(null);
  /*
    The row the keyboard was last on. Rows in a folder sort themselves as sessions change, and a row React moves loses the
    keyboard with no blur (Chromium drops focus on a node moved in place): its id stays here, so the effect below puts the
    keyboard back on it. A real blur, the keyboard or a press going elsewhere, lets it go; a blur from a row taken out of the
    page (it is not connected as the event fires) keeps it.
  */
  const lastRow = useRef<string | null>(null);
  useEffect(() => {
    const side = nav.current;
    if (!side) return;
    const into = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      // A session's row in any shape (on a folder's line, or three lines grouped by status): its pick is .lc-sb-pick.
      lastRow.current = t.classList.contains("lc-sb-pick") ? (t.closest<HTMLElement>(".lc-sb-row[data-row]")?.dataset.row ?? null) : null;
    };
    const out = (e: FocusEvent) => (e.target as Node).isConnected && !side.contains(e.relatedTarget as Node | null) && (lastRow.current = null);
    side.addEventListener("focusin", into);
    side.addEventListener("focusout", out);
    return () => {
      side.removeEventListener("focusin", into);
      side.removeEventListener("focusout", out);
    };
  }, [Boolean(faceBody)]);
  useEffect(() => {
    const side = nav.current;
    const homeless = () => {
      const at = document.activeElement;
      return !at || at === document.body || Boolean(side?.contains(at));
    };
    const to = focusNext.current;
    focusNext.current = null;
    if (to && side && homeless()) for (const sel of Array.isArray(to) ? to : [to]) {
      const el = side.querySelector<HTMLElement>(sel);
      if (el) {
        el.focus();
        break;
      }
    }
    // A row moved in place lost the keyboard to nowhere: back onto it (never from the message box or anything outside the sidebar).
    const gone = document.activeElement === document.body || !document.activeElement;
    if (side && gone && lastRow.current) side.querySelector<HTMLElement>(`.lc-sb-row[data-row="${CSS.escape(lastRow.current)}"] .lc-sb-pick`)?.focus({ preventScroll: true });
    const done = takeAnswered();
    if (!done || !side || !homeless()) return;
    if (done.el.isConnected) return done.el.focus();
    const rowOf = (id: string) => side.querySelector<HTMLElement>(`.lc-sb-row[data-row="${CSS.escape(id)}"] .lc-sb-pick`);
    (rowOf(done.threadId) ?? done.after.map(rowOf).find(Boolean) ?? side.querySelector<HTMLElement>(".lc-sb-lib"))?.focus();
  });

  const layout = drawn.join("\n");
  // The plate follows the open session as rows arrive, leave and fold: measured again only when what the list draws changes
  // (`layout`, from this render's `drawn`), not for every word a session sends; its ResizeObserver covers the rest.
  useLayoutEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    // Measured from the list's own box, since a fork's row sits inside its parent's indent.
    const measure = () => {
      const inner = sc.firstElementChild as HTMLElement;
      // A flat row's alone: a card is raised and a line filled by their own styles (app.css).
      const row = current ? sc.querySelector<HTMLElement>(`.lc-sl-row[data-row="${CSS.escape(current)}"]`) : null;
      if (!row) return setPlate(null);
      // From the layout, not the screen: a row gliding to its place (below) is already there for the plate.
      const next = boxIn(row, inner);
      // The same place again (the list's first resize report, a row that didn't move) keeps the plate as it is, rather than drawing the whole sidebar again for it.
      setPlate((was) => (was && was.x === next.x && was.y === next.y && was.w === next.w && was.h === next.h ? was : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(sc.firstElementChild as HTMLElement);
    return () => ro.disconnect();
  }, [current, layout, view, renaming, Boolean(faceBody)]);

  /*
    Rows move rather than jump: one that changes place (it starts or stops working, a session is new
    or gone, its card goes from Needs you to Working) glides from where it was, and the plate with it
    while it's the open one. Not when the view changes or a folder or forks fold (those are new
    places, not moves), and not with Reduce motion.
  */
  const tops = useRef<{ key: string; at: Map<string, number> } | null>(null);
  const still = useRef(false);
  useLayoutEffect(() => {
    const inner = scroller.current?.firstElementChild as HTMLElement | null;
    if (!inner) return void (tops.current = null);
    for (const a of inner.getAnimations({ subtree: true })) if (a.id === GLIDE) a.finish();
    const at = new Map<string, number>();
    for (const el of inner.querySelectorAll<HTMLElement>("[data-row]")) at.set(el.dataset.row ?? "", boxIn(el, inner).y);
    // What is on screen now, top to bottom, and the heading each row is under: the order a hold keeps (above).
    const bands = new Map<string, StatusKind>();
    for (const sec of inner.querySelectorAll<HTMLElement>("[data-band]")) for (const el of sec.querySelectorAll<HTMLElement>("[data-row]")) bands.set(el.dataset.row ?? "", sec.dataset.band as StatusKind);
    shown.current = { rows: [...at.keys()], folders: [...inner.querySelectorAll<HTMLElement>("[data-fd]")].map((el) => el.dataset.fd ?? ""), bands };
    const key = `${view}:${Boolean(faceBody)}`;
    const was = tops.current;
    tops.current = { key, at };
    const skip = still.current;
    still.current = false;
    if (!was || was.key !== key || skip || prefersReducedMotion()) return;
    const glide = (el: Element, dy: number) => el.animate([{ translate: `0 ${dy}px` }, { translate: "0 0" }], { duration: 240, easing: "cubic-bezier(0.2, 0, 0, 1)", id: GLIDE });
    for (const [id, y] of at) {
      const from = was.at.get(id);
      if (from === undefined || Math.abs(from - y) < 1) continue;
      const el = inner.querySelector(`[data-row="${CSS.escape(id)}"]`);
      if (el) glide(el, from - y);
      const plateEl = inner.querySelector(".lc-sb-plate");
      if (id === current && plateEl) glide(plateEl, from - y);
    }
  }, [layout, view, Boolean(faceBody)]);
  /** A folder opened or shut: its rows are new there, and nothing glides for it. The choice sticks (side-folders.ts flipFolder). */
  const foldProject = (id: string, ids: string[], shown: boolean) => {
    still.current = true;
    // If the label is drawn anew, the keyboard goes back to it (only while it had nowhere else to be: focusNext).
    focusNext.current = `.lc-sb-fd[data-fd="${CSS.escape(id)}"] > .lc-sb-fd-h > .lc-sb-fd-b`;
    if (!shown) for (const x of ids) seenRows.current.delete(x);
    const next = flipFolder(folds, id, shown);
    setOpenFolders(next.opened);
    setFoldedFolders(next.folded);
  };
  ctl.current = {
    act,
    unarchive,
    archive,
    wake,
    hideCard,
    pointAt,
    leaveRow,
    menuAt: (t, x, y, under, row) => setMenu({ t, x, y, under, row, w: under ? menuWidth(ROW_MENU_W, under) : undefined }),
    togglePick,
    pickRun,
    clearPicked,
    open: (id) => (acted(), onOpen(id)),
    keys: rowKeys,
    rename: setRenaming,
    toggleForks: (id) => {
      still.current = true;
      if (shutForks.includes(id)) for (const x of tree.forks.get(id) ?? []) seenRows.current.delete(x.id);
      toggleForks(id);
    },
  };
  return out;
}

/** A session's menu and a folder's: their widths, so a row's or a folder's ··· can hang it from its right edge. */
const ROW_MENU_W = 250;
const PROJ_MENU_W = 250;
/** How long the list holds its order after you act on a row, so the row you pressed doesn't leave from under the pointer. */
const HOLD_MS = 2000;
/** The face's New row's icon when its body gives none (SideList.tsx FieldNew). */
const NEW_ICON: Record<Face, ReactNode> = { code: <I.compose size={14} />, design: <I.design size={14} />, security: <N.shieldPlus size={14} /> };
/** Grouped by status, its headings in their order (statusKind), and the rest under a plain word. No counts. */
const BANDS: readonly { kind: StatusKind; name: string }[] = [
  { kind: "needs", name: "Needs you" },
  { kind: "working", name: "Working" },
  { kind: "done", name: "Done" },
];
/** The rows' glide (WAAPI's id for it), so a new one finishes the last first. */
const GLIDE = "lc-sb-glide";
/** Where an element sits in `root` by the layout (offsets, which a glide's translate doesn't move), with its size. */
function boxIn(el: HTMLElement, root: HTMLElement) {
  let x = 0;
  let y = 0;
  for (let n: HTMLElement | null = el; n && n !== root; n = n.offsetParent as HTMLElement | null) {
    x += n.offsetLeft;
    y += n.offsetTop;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

/*
  A session's ··· and right-click menu (board RowMenu, SPEC rule 9, 2026-11-25), one line a row as every menu's:
  Pin (P), Mark unread, Settle (D), Snooze until ›, Group › (its value the group it is in), Move to project ›; a rule; Open beside,
  Rename (F2), Export as Markdown; a rule; Stop it, in red and only while it works (the message box's own stop,
  row-menu.ts stopShows), and Archive. Snooze until and Group open to their side (ui.tsx SubMenu), the keyboard
  on their first row, and ← or Escape back on the row that opened them.
  A row's states keep their rows: a settled one's Bring it back in Settle's place, Wake it now with the snooze
  times, Take it out of its group with the groups, and an archived one's Bring it back in Archive's. S still
  snoozes for an hour from the row itself (rowKeys); the hour's row says so.
*/
function SessionMenu({ t, now, groups, close, beside, act, wake, moveTo, newGroup, rename, archive, unarchive }: {
  t: Thread;
  now: number;
  groups: { id: string; name: string }[];
  close: () => void;
  beside?: () => void;
  act: (t: Thread, what: "pin" | "settle" | "snooze" | "wake" | "unread", at?: number) => Promise<void>;
  wake: (t: Thread, kind: "checks" | "reply") => Promise<void>;
  moveTo: (t: Thread, groupId: string | null) => Promise<void>;
  newGroup: () => void;
  rename: () => void;
  archive: (t: Thread) => Promise<void>;
  unarchive: (t: Thread) => Promise<void>;
}) {
  const settled = bucketOf(t, now) === "settled";
  const snoozed = Boolean(t.snoozedUntil && t.snoozedUntil > now);
  const day = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short" });
  return (
    <div className="lc-sb-menu">
      {!t.archived && (
        <>
          <Row title={t.pinned ? "Unpin" : "Pin"} icon={<I.pin size={14} />} end="P" onPick={() => (close(), void act(t, "pin"))} />
          <Row title={unreadRow(t).title} icon={<I.dot size={14} />} onPick={() => (close(), void act(t, "unread"))} />
          <Row title={settled ? "Bring it back" : "Settle"} note={settled ? "Back to its project" : "Out of the way until it's busy again"} icon={settled ? <I.undo size={14} /> : <I.settle size={14} />} end="D" onPick={() => (close(), void act(t, "settle"))} />
          <SubMenu title="Snooze until" icon={<I.snooze size={14} />} label="Snooze until" width={250}>
            {() => (
              // In the sidebar's menu wrapper, so its times keep the icons' column beside Wake it now (app.css).
              <div className="lc-sb-menu">
                {snoozeTimes().map((s, i) => (
                  // The hour's key is the row's own S (rowKeys), said before its clock time; the others say their day and time, and the one with no end says none.
                  <Fragment key={s.label}>
                    {s.forever && <Sep />}
                    <Row title={s.label} note={s.forever ? "Only you wake it, or a turn starting in it" : undefined} end={s.forever ? undefined : i === 0 ? `S  ${s.note}` : `${day(new Date(s.at))} ${s.note}`} onPick={() => (close(), void act(t, "snooze", s.at))} />
                  </Fragment>
                ))}
                {t.pr?.state === "OPEN" && (
                  <>
                    <Sep />
                    <PanelHead>Or until, on its pull request</PanelHead>
                    <Row title="Its checks finish" end={`#${t.pr.number}`} onPick={() => (close(), void wake(t, "checks"))} />
                    <Row title="Someone replies" end={`#${t.pr.number}`} onPick={() => (close(), void wake(t, "reply"))} />
                  </>
                )}
                {snoozed && (
                  <>
                    <Sep />
                    <Row title="Wake it now" icon={<I.undo size={14} />} onPick={() => (close(), void act(t, "wake"))} />
                  </>
                )}
              </div>
            )}
          </SubMenu>
          <SubMenu title="Group" icon={<I.label size={14} />} value={groupValue(t, groups)} label="Group" width={240}>
            {() => (
              <div className="lc-sb-menu">
                {groups.map((g) => (
                  <Row key={g.id} title={g.name} on={t.group === g.id} onPick={() => (close(), void moveTo(t, t.group === g.id ? null : g.id))} />
                ))}
                {groups.length > 0 && <Sep />}
                <Row title="New group" icon={<I.plus size={14} />} onPick={() => (close(), newGroup())} />
                {t.group && <Row title="Take it out of its group" icon={<I.minus size={14} />} onPick={() => (close(), void moveTo(t, null))} />}
              </div>
            )}
          </SubMenu>
          <MoveToProject t={t} close={close} />
          <Sep />
        </>
      )}
      {beside && <Row title="Open beside" note="Next to the session on screen" icon={<I.split size={14} />} onPick={() => (close(), beside())} />}
      <Row title="Rename" icon={<I.edit size={14} />} end="F2" onPick={() => (close(), rename())} />
      <Row title="Export as Markdown" note="Asks, plans, answers and diffs, saved in Downloads" icon={<I.download size={14} />} onPick={() => (close(), exportSession(t.id))} />
      <Sep />
      {stopShows(t) && <Row title="Stop it" icon={<StopIcon size={14} weight="regular" aria-hidden focusable={false} />} red onPick={() => (close(), void rpc("thread.stop", { id: t.id }).catch((e: Error) => toast.error(e.message)))} />}
      {t.archived ? <Row title="Bring it back" note="Out of Archive, back in the list" icon={<I.undo size={14} />} onPick={() => (close(), void unarchive(t))} /> : <Row title="Archive" icon={<I.box size={14} />} onPick={() => (close(), void archive(t))} />}
    </div>
  );
}

/** Saves a session as Markdown in Downloads, and says where with a way to show it. */
function exportSession(threadId: string) {
  void rpc("thread.export", { id: threadId }).then(
    ({ path }) => toast.success("Saved as Markdown", { description: os.tilde(path), action: { label: "Show", onClick: () => bridge.reveal(path) } }),
    (e: Error) => toast.error(e.message),
  );
}


/*
  A session's row, in one of its shapes. On its folder's line (lines with live sessions, 2026-11-29, SideCards.tsx LineRow): a
  card while it is live, its state mark as its stop, the title, the state words in their tone (what it waits on you for in
  its own words, what it does now, a problem) and, when there is one, what can be answered or watched from here (CardLive); or
  a quiet row, its stop its state mark too (side-folders.ts stopOf; finished is the box at rest), its title, and a second line
  only when that says something the stop does not. Grouped by status (2026-12-05) a put-away row's three lines with the same words and answers.
  In a put-away list (SideRow, three-line shapes since 2026-11-28) three lines: the project's tile and name with the time, the
  title, the state line, led by the state mark or its pull request's mark (rowWords; a pull request as "#131 open, checks
  passed", prLine), and while you point at it or the keyboard is on it the tool that runs it and where at its end (SideFacts).
  Pointing at any row, the ··· that opens its menu (Pin and Settle are there) takes its title's end. A question is amber until
  you open the session, grey after and while you look at it (seenAsk). Who works on it by name, where, when it started and
  what it has used are in the card a resting pointer brings.
  Its own memoised part: a session's news redraws its row alone, never the list; what it does is
  reached through `ctl`, which the sidebar keeps current, so the row takes no new callbacks.
*/
type RowCtl = {
  act: (t: Thread, what: "pin" | "settle" | "snooze" | "wake" | "unread", at?: number) => Promise<void>;
  unarchive: (t: Thread) => Promise<void>;
  archive: (t: Thread) => Promise<void>;
  wake: (t: Thread, kind: "checks" | "reply") => Promise<void>;
  hideCard: () => void;
  pointAt: (id: string, el: HTMLElement) => void;
  leaveRow: () => void;
  menuAt: (t: Thread, x: number, y: number, under?: Box, row?: Box) => void;
  togglePick: (id: string) => void;
  pickRun: (id: string) => void;
  clearPicked: () => void;
  open: (id: string) => void;
  keys: (e: KeyboardEvent, t: Thread) => void;
  rename: (id: string | null) => void;
  toggleForks: (id: string) => void;
};
/**
  Where a session's row stands in Code's list: on its open folder's line, in the flat list grouped by status (`loose`, three
  lines as a put-away row has, saying what a row on the line says), or a flat row in Snoozed, Settled and Archive.
*/
type RowShape = "flat" | "line" | "loose";
type RowProps = {
  t: Thread;
  shelf: Bucket;
  shape: RowShape;
  /** Its project's name, when no folder over the row says it (grouped by status, the put-away views): both name it on their first line. */
  where?: string;
  /** That project's id ("" for none), for its tile's colour, and whether its tile is the grey one (a design). */
  whereId?: string;
  whereNeutral?: boolean;
  now: number;
  agents: AgentProfile[];
  providers: ProviderInfo[];
  run?: RoutineRun;
  /** Agents it sent at work now. */
  working: number;
  current: boolean;
  renaming: boolean;
  picked: boolean;
  /** Some row is picked: every row says whether it is. */
  picking: boolean;
  /** The resting pointer's card tells about it. */
  described: boolean;
  /** Its menu is open, from the ··· or a right-click. */
  menuOpen: boolean;
  /** The open session in a focused window: being looked at, so nothing in it is news (session-state.ts, seenAsk). */
  looking: boolean;
  /** An app outside Liner Code waits on you to allow something for it (Liner MCP): its row says so in amber. */
  appAsk?: McpAsk;
  /** Its forks, and whether they show. */
  forks?: number;
  forksOpen?: boolean;
  /** Rows drawn before, for the life of the sidebar. */
  seen: Set<string>;
  ctl: MutableRefObject<RowCtl>;
};
const SessionRow = memo(function SessionRow({ t, shelf, shape, where: loose, whereId, whereNeutral, now, agents, providers, run, working, current, renaming, picked, picking, described, menuOpen, looking, appAsk, forks, forksOpen, seen, ctl }: RowProps) {
  // Pinned is where it's kept, not how it stands: one that waits on you shows it, as the Dock counts it.
  const bucket = standing(t, shelf, now);
  const on = onIt(t, agents, providers);
  // Finished and nothing waits on you, or settled: the title steps back.
  const title =
    renaming ? (
      <input
        className="lc-sb-rename"
        aria-label={`Rename ${t.title || "New session"}`}
        defaultValue={t.title}
        autoFocus
        // All of it picked, its start in view: the caret at the start, so a long title doesn't open scrolled to its end.
        onFocus={(e) => (e.currentTarget.setSelectionRange(0, e.currentTarget.value.length, "backward"), (e.currentTarget.scrollLeft = 0))}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          // The Enter that confirms an IME composition is not the end of the rename.
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key !== "Enter" && e.key !== "Escape") return;
          // Back to the row, not nowhere: Enter saves as the field loses focus, Escape puts the title back first.
          if (e.key === "Escape") e.currentTarget.value = t.title;
          e.currentTarget.closest<HTMLElement>(".lc-sb-pick")?.focus();
        }}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v && v !== t.title) void rpc("thread.update", { id: t.id, title: v });
          ctl.current.rename(null);
        }}
      />
    ) : (
      // A session the engine hasn't named yet still reads as one.
      t.title || "New session"
    );
  // A pair's sidekick is in its name already: the agents besides it are counted.
  const agentsNow = Math.max(0, working - (on.pair ? 1 : 0));
  // A mirror whose computer sleeps isn't working, whatever it last said (session-state.ts asleepNow): its row rests as it is grouped, under Done.
  const busy = !t.archived && !asleepNow(t) && (t.status === "running" || run?.status === "running" || (working > 0 && !asksYou(t)));
  // A row that first comes already open (a session just sent from Home) is there at once, so the plate under it is never empty; one drawn
  // before (a card going from Needs you to Working is drawn anew) doesn't fade in again. Either keeps that for this row's life, so nothing plays when it changes.
  const [fresh] = useState(() => seen.has(t.id) || current);
  useEffect(() => void seen.add(t.id), []);
  // A question you've opened and left: no mark and grey words, as any second line (seenAsk, markStateOf's "seen"). It still waits, in Needs you.
  const seenQ = seenAsk(t, looking);
  // The mark: finished while you were elsewhere is fresh until you open it, and its pull request shows once nothing else is news. Nothing at the row's end says state.
  const mark = markStateOf(t, { busy, looking });
  // Work a group chat asked for says where it came from, "From Release 0.5", unless its words say something you need to see.
  const fromGroup = useEngine((s) => (t.work?.groupId ? fromWords(groupById(s.botGroups, t.work.groupId)) : undefined));
  const said = fromGroupSaid(rowWords(t, { busy, agents: agentsNow, seenQ, snoozed: bucket === "snoozed", now }), fromGroup);
  /*
    The state line carries the state alone (2026-11-28): no project (a folder or the flat row's first line says
    it) and not the app that started it (the hover card says that). A pull request is said once, "#131 open, checks passed",
    after its mark and in its colour; an app waiting on your yes for this session says only that, in amber.
  */
  const text = said.pr && t.pr ? prLine(t.pr) : said.text;
  const words = appAsk ? appAskWords(appAsk.appName, appAsk.tool) : text;
  /*
    Live or finished (session-state.ts liveRow) differ by colour alone, never by height: a finished one's title steps back to
    the second ink and its words are grey, with no mark. One with forks counts as live, as before.
  */
  const live = Boolean(appAsk) || forks !== undefined || liveRow(t, { busy, snoozed: bucket === "snoozed", looking });
  // What it does while it works reads in the live blue, what it wants of you in amber (line and dot, board Main), a pull request in its own colour.
  const prTone = said.pr && t.pr ? PR_TONE[prSaid(t.pr).num] : undefined;
  const tone = !live ? undefined : appAsk ? "warn" : busy ? "live" : (prTone ?? said.tone);
  // Where its words would only say it ended or what is left, a put-away row says where it runs instead, as a row on the line does
  // (side-folders.ts saysPlace); its pull request keeps its own words and mark there, which carry the number.
  const here = !appAsk && !said.pr && saysPlace(t, said, { busy, snoozed: bucket === "snoozed" }) ? placeOf(t) : null;
  const lead = here ? <PlaceIcon place={here} /> : said.pr && !appAsk ? <N.pr size={14} /> : undefined;
  // The state mark leads the line where it says something (working, needs you, a limit, a problem, finished and not opened, stopped); not for
  // files to review or a pull request (its own mark leads those words), and none for a seen question. Stopped wears its grey middle row
  // here too (board 2), so a put-away row never says Stopped with no mark beside it.
  const leadMark = appAsk ? <SideMark state="needs" size={12} label={appAskWords(appAsk.appName, appAsk.tool)} /> : !said.pr && (mark === "working" || mark === "needs" || mark === "limit" || mark === "problem" || mark === "fresh" || mark === "stopped") ? <SideMark state={mark} size={12} brand={markOf(on.ref)} label={markLabelOf(t, mark)} /> : undefined;
  // Pointing at a row or the keyboard on it, the state line's end says who runs it and where (this Mac, or a worktree of its own); its pull request is in the words or the card.
  const runs = toolOn(on.ref, providers);
  // Who works in it, at the row's end (sidebar B): the bot's face for a bot's work, a deleted bot's too, else the tool's logo in its maker's colours.
  const workBot = useEngine((s) => (t.work ? botById(s.bots, t.work.botId) : undefined));
  // A group's helper is a plain session on its lead's model (`helper`): its tool's logo, never the lead's face.
  const who = <Who bot={workBot} mark={runs.mark} model={modelLabel(on.ref, providers)} tool={providerLabel(on.ref, providers)} helper={t.work?.helper} />;
  const facts = here ? <SideFacts model={runs.mark} modelName={runs.name} /> : <SideFacts model={runs.mark} modelName={runs.name} branch={t.worktree?.branch} local={!t.worktree} />;
  // A flat row's first line: the project's tile, in its own colour as in By folder, and its name.
  const place = loose ? (
    <>
      <ProjectTile id={whereId || undefined} name={loose} neutral={whereNeutral} />
      <span className="lc-sl-place-n">{loose}</span>
    </>
  ) : undefined;
  // In the time's place while you point at it or the keyboard is on it (board RowMenu): only the ··· that opens the row's menu (the right-click's), hung under it.
  // No Pin or Settle button (the owner, 2026-11-28: "remove pin and settled session as they included in three dot menu"): Pin or
  // Unpin and Settle or Bring it back are the menu's rows, and P and D from the keyboard; Archive is in the menu too. An archived row has one, its way back.
  const acts = t.archived ? (
    <button type="button" className="lc-sb-a l-focus" aria-label="Bring it back" title="Bring it back from Archive" onClick={() => void ctl.current.unarchive(t)}>
      <I.undo size={16} />
    </button>
  ) : (
    <>
      <button
        type="button"
        className="lc-sb-a l-focus"
        aria-label={`Pin, settle, snooze, rename and more for ${t.title || "New session"}`}
        title="Pin, settle, snooze, rename and more"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        data-open={menuOpen || undefined}
        onClick={(e) => {
          ctl.current.hideCard();
          // Hung under the button, right edges on one line, or from the row's left edge with no room for that (menu-place.ts).
          const r = e.currentTarget.getBoundingClientRect();
          ctl.current.menuAt(t, r.right, r.bottom, r, e.currentTarget.closest(".lc-sb-row")?.getBoundingClientRect());
        }}
      >
        <I.more size={16} />
      </button>
    </>
  );
  // What every shape does alike: the row ⌘1 to ⌘9 count (each session is on the screen once), a pick, the drag, the hover card and the right-click menu on its root.
  const root = {
    "data-row": t.id,
    "data-picked": picked || undefined,
    "aria-current": current ? ("page" as const) : undefined,
    draggable: !renaming && !t.archived,
    onDragStart: (e: React.DragEvent<HTMLDivElement>) => {
      ctl.current.hideCard();
      e.dataTransfer.setData("text/x-liner-session", t.id);
      e.dataTransfer.effectAllowed = "move";
    },
    // A mouse at rest over the row: not a touch, and no button held (a drag, a selection).
    onPointerEnter: (e: React.PointerEvent<HTMLDivElement>) => e.pointerType === "mouse" && e.buttons === 0 && ctl.current.pointAt(t.id, e.currentTarget),
    onPointerLeave: () => ctl.current.leaveRow(),
    onPointerDown: () => ctl.current.hideCard(),
    onContextMenu: (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      ctl.current.hideCard();
      ctl.current.menuAt(t, e.clientX, e.clientY);
    },
  };
  const pick: React.HTMLAttributes<HTMLDivElement> = {
    role: "button",
    tabIndex: 0,
    className: "lc-sb-pick l-focus",
    "aria-pressed": picking ? picked : undefined,
    "aria-describedby": described ? CARD_ID : undefined,
    // ⇧ would select the text between the rows; the run is the selection here.
    onMouseDown: (e) => e.shiftKey && e.preventDefault(),
    onClick: (e) => {
      if (e.metaKey || e.ctrlKey) return ctl.current.togglePick(t.id);
      if (e.shiftKey) return ctl.current.pickRun(t.id);
      // A plain click opens the session, and lets go of any picked rows.
      ctl.current.clearPicked();
      ctl.current.open(t.id);
    },
    onKeyDown: (e) => {
      if (e.key !== "Enter" && e.key !== " ") return ctl.current.keys(e, t);
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      ctl.current.clearPicked();
      ctl.current.open(t.id);
    },
    onDoubleClick: (e) => !(e.metaKey || e.ctrlKey || e.shiftKey) && ctl.current.rename(t.id),
  };
  const forksButton = forks !== undefined && (
    <button type="button" className="lc-sb-forks l-focus" aria-expanded={forksOpen} aria-label={`${plural(forks, "fork")} of ${t.title}`} title={forksOpen ? "Fold its forks" : "Show its forks"} onClick={() => ctl.current.toggleForks(t.id)}>
      <I.chevR size={12} />
      <I.fork size={12} />
      {forks}
    </button>
  );
  /*
    On a folder's line or in the flat list by status (lines with live sessions, 2026-11-29): a card while it is live, else a
    quiet row (side-folders.ts rowShape). No time on either, and no project where a folder over it says so.
  */
  if (shape === "line" || shape === "loose") {
    const card = Boolean(appAsk) || rowShape(t, now) === "card";
    // Every row's stop is its state mark, a quiet one's too, save a question you have seen (side-folders.ts stopOf).
    const stop = appAsk ? "mark" : stopOf({ card, mark });
    // A card's mark moves, the open session's too: held while it was open, it read as the work paused (the owner, 2026-12-02). A quiet row's is held.
    const stopMark = appAsk ? leadMark : stop === "mark" ? <SideMark state={mark} size={12} brand={markOf(on.ref)} label={markLabelOf(t, mark)} still={!card} /> : undefined;
    // Every row two lines (the owner, 2026-12-05): a card's words; a quiet row's where they say a state (a question, the Reviewer's block, Stopped), else
    // where it runs with its icon, its pull request's number and its model's mark (side-folders.ts saysPlace), in every list alike.
    const where = !card && saysPlace(t, said, { busy });
    const second = card ? words : where ? undefined : said.pr && t.pr ? prLine(t.pr) : said.text;
    const facts = where ? <RowFacts t={t} /> : undefined;
    // A working card's plan at its second line's end, so the card keeps its two lines as it works (no line of steps under them).
    const steps = card && busy && !appAsk && t.steps && t.steps.total > 0 ? <RowSteps steps={t.steps} /> : undefined;
    /*
      Grouped by status (the owner, 2026-12-05: "three row, just like in archived"), a put-away row's three lines and parts:
      its project's tile (the folder icon where the list draws folders) and name as a put-away row has them, and the model's mark
      in the time's place; while it works, its moving state mark in the tile's place (the owner, 2026-12-05: the mark only while
      it runs; needs you, a problem, Stopped and the rest are said by line three's words and colour); the title; then the same words a row on the line says (a question, what it does with its plan's steps at
      the end, a problem, Stopped), else where it runs with its icon and its pull request's number at the end. What a card answers
      in place (a command, an edit, a plan to approve: CardLive) follows under them, as on a folder's line, so both say and do the same.
    */
    if (shape === "loose") {
      const runs = placeOf(t);
      const pr = t.pr && prSaid(t.pr);
      return (
        <SideRow
          className="lc-sb-row"
          {...root}
          data-fresh={fresh || undefined}
          // A press beside its answers opens it, as a press on its words does (a button keeps its own).
          onClick={(e) => !(e.target as HTMLElement).closest("button, input, a, .lc-sl-pick") && pick.onClick?.(e)}
          compact
          shape="flat"
          // Line one leads with its project's tile, or its moving mark while it works: the state line has no mark of its own, its words say the rest.
          mark={undefined}
          place={
            mark === "working" && !appAsk ? (
              <>
                <span className="lc-sl-place-i">
                  <SideMark state={mark} size={12} brand={markOf(on.ref)} label={markLabelOf(t, mark)} />
                </span>
                <span className="lc-sl-place-n">{loose}</span>
              </>
            ) : (
              place
            )
          }
          end={who}
          current={current}
          quiet={!live}
          loud={live}
          title={title}
          sub={where ? runs.name : second}
          // A card's words in its state's colour, except what it does now: grey, as on a folder's line, its moving mark says it works.
          tone={where || (card && busy && !appAsk) ? undefined : tone}
          lead={where ? <PlaceIcon place={runs} /> : undefined}
          after={
            where
              ? t.pr && pr && (
                  <span className="lc-sl-pr" data-s={pr.num} aria-label={`Pull request #${t.pr.number}, ${pr.text.toLowerCase()}`} title={pr.text}>
                    #{t.pr.number}
                  </span>
                )
              : steps
          }
          acts={renaming ? undefined : acts}
          pick={pick}
        >
          {card && <CardLive t={t} appAsk={appAsk} working={busy} title={t.title || "New session"} plan={false} />}
        </SideRow>
      );
    }
    return (
      <LineRow
        className="lc-sb-row"
        {...root}
        data-forks={forks !== undefined ? "" : undefined}
        shape={card ? "card" : "quiet"}
        stop={stop}
        mark={stopMark}
        current={current}
        title={title}
        words={second}
        facts={facts}
        // A card's words in its state's colour, as the card on top had them; a quiet row's in the third ink.
        tone={card ? tone : undefined}
        steps={steps}
        third={card ? <CardLive t={t} appAsk={appAsk} working={busy} title={t.title || "New session"} plan={false} /> : undefined}
        end={who}
        acts={renaming ? undefined : acts}
        pick={pick}
      >
        {forksButton}
      </LineRow>
    );
  }
  return (
    <SideRow
      className="lc-sb-row"
      {...root}
      data-forks={forks !== undefined ? "" : undefined}
      data-fresh={fresh || undefined}
      compact
      shape="flat"
      place={place}
      current={current}
      // A finished row's title steps back; a live one's is in full ink, as the open one's.
      quiet={!live}
      loud={live}
      mark={leadMark}
      title={title}
      // The time on the first line of every row; the state is the last line's.
      ago={ago(t.updatedAt, now)}
      sub={here ? here.name : words}
      tone={here ? undefined : tone}
      lead={lead}
      // Renaming in place, the field has the title's whole line: no buttons or facts drawn over it.
      facts={renaming ? undefined : facts}
      acts={renaming ? undefined : acts}
      pick={pick}
    >
      {forksButton}
    </SideRow>
  );
});

/** The logo of the app that started a session through Liner MCP (app-logos.ts), or a terminal's or a cube's mark for one without (as Settings and the ask card draw it). */
function AppLogo({ kind, name }: { kind: NonNullable<Thread["startedBy"]>["kind"]; name: string }) {
  const src = APP_LOGO[kind];
  if (src) return <img className="lc-sb-applogo" src={src} alt="" title={`Started by ${name}`} draggable={false} />;
  return <span className="lc-sb-applogo" data-none title={`Started by ${name}`}>{kind === "terminal" ? <I.terminal size={12} /> : <I.cube size={12} />}</span>;
}

/**
  Where a session runs (side-folders.ts rowPlace), this computer by the name the shell gives it (window.__LINER__.machine), else
  "This Mac"; a mirrored session by the name of the computer it runs on, else its project's, which is named for that computer.
*/
const placeOf = (t: Thread) => rowPlace(t, window.__LINER__?.machine, os.Here, remoteName(t));
const remoteName = (t: Thread) => {
  if (!t.remote) return undefined;
  const s = getState();
  return s.computers.find((c) => c.id === t.remote!.computerId)?.name ?? s.projects.find((p) => p.id === t.projectId)?.name;
};
type Place = ReturnType<typeof placeOf>;
/** Where it runs, said in full in its tip. */
const placeTip = (p: Place) => (p.kind === "remote" ? `On ${p.name}, another computer: it runs there, and ${os.here} shows it` : p.kind === "app" ? `Started by ${p.name}` : p.kind === "branch" ? `In its own worktree, on ${p.name}` : `On ${p.name === os.Here ? os.here : p.name}, in the project's folder`);
/** The 14px icon before where a row says it runs, in the words' ink: a laptop for this computer, a server for another one (as Settings › Environments draws it), a robot for an app that started it through Liner MCP, the branch mark for its own worktree. */
function PlaceIcon({ place }: { place: Place }) {
  const Icon = place.kind === "remote" ? I.server : place.kind === "app" ? I.robot : place.kind === "branch" ? I.branch : I.laptop;
  return <Icon size={14} />;
}

/**
  A row's place line (side-folders.ts saysPlace): where it runs as its icon and name (PlaceIcon: this computer by its own name,
  its worktree's branch, or the app that started it through Liner MCP, such as Grok Bot; the owner, 2026-12-05), and its pull
  request's number in the pull request's colour. Who works in it is no longer here: since sidebar B (2026-12-17) its mark stands
  at the row's end on every row (Who). Small and grey; each says the rest in its tip.
*/
function RowFacts({ t }: { t: Thread }) {
  const place = placeOf(t);
  const pr = t.pr && prSaid(t.pr);
  return (
    <>
      <span className="lc-sb-ln-fact" data-k={place.kind} title={placeTip(place)}>
        <PlaceIcon place={place} />
        <span>{place.name}</span>
      </span>
      {/* Its pull request as the mockup's chip at the line's end: the open or merged mark, then the number, in its tone (lit sheets, 2026-12-12). */}
      {t.pr && pr && (
        <span className="lc-sb-ln-fact lc-sb-ln-pr" data-tone={PR_TONE[pr.num]} title={pr.text} aria-label={`Pull request #${t.pr.number}, ${pr.text.toLowerCase()}`}>
          {pr.num === "merged" ? <I.merge size={12} /> : <I.pr size={12} />}
          <span>{t.pr.number}</span>
        </span>
      )}
    </>
  );
}

/**
  Who works in a session, at its row's end (sidebar B, 2026-12-17): the face of the bot whose work it is (from the store, a
  deleted bot's too, whose name and face stay on its old work), else the logo of the tool that runs it in its maker's own
  colours (colour-logos.tsx; an API endpoint shows its service's, toolOn). Its name and the model are in its spoken name and tip.
*/
function Who({ bot: worker, mark, model, tool, helper }: { bot?: Bot; mark: MarkKind; model: string; tool: string; /** A group's helper, whose `work.botId` is its lead's: the tool's logo, not the lead's face. */ helper?: boolean }) {
  const bot = helper ? undefined : worker;
  const words = bot ? `${bot.name}'s work${bot.retired ? " (deleted bot)" : ""}, on ${model}` : model === tool ? `Runs through ${tool}` : `${model}, through ${tool}`;
  return (
    <span className="lc-sb-who" data-bot={bot ? "" : undefined} role="img" aria-label={words} title={words}>
      {bot ? <BotFace face={bot.face} size={14} /> : <ColourMark kind={mark} size={12} />}
    </span>
  );
}

/** Who's on a session (a pair as one: "Opus 5.5 + Sol"), and the model its lead runs on. */
function onIt(t: Thread, agents: AgentProfile[], providers: ProviderInfo[]) {
  const a = agentOf(t.agent, agents, providers);
  // A thread's own model stands in for its agent's.
  const ref = t.model ?? a.model;
  const pair = pairOf(t, agents, providers);
  return { who: pair?.name ?? a.name, ref, pair };
}

/**
  The tool that runs a session, by the model its lead runs on: its own brand mark (brands.ts, through ModelMark) and its
  name, "Claude Code", "Codex". An API endpoint isn't the tool it runs through, so it shows its service's logo, as the
  model picker's rail does (model.ts markOf).
*/
function toolOn(ref: string, providers: ProviderInfo[]): { mark: MarkKind; name: string } {
  const { provider } = splitModel(ref);
  const name = providerLabel(ref, providers);
  return { mark: /\.api-/.test(provider) ? markOf(ref) : toolMarkOf(provider), name: `Runs through ${name}` };
}


/** "just now", "4 min ago", "2 hours ago", "yesterday". */
const agoLong = (at: number, now: number) => {
  const m = Math.floor((now - at) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : since(at, now);
};

const CARD_ID = "lc-sb-card";
/** A pull request's words on a live row take the colour its number had (prSaid's `num`): green open or ready, red when its checks failed, grey while they run. */
const PR_TONE: Record<PrTone, "ok" | "merged" | "danger" | undefined> = { open: "ok", merged: "merged", bad: "danger", checks: undefined, closed: undefined };
const EDGE = 10;

/**
  The card beside the sidebar, level with the row it tells about, above everything and kept
  inside the window. It follows its row as the list moves, and glides from one row to the next.
*/
function SessionCard({ el, side, fading, children }: { el: HTMLElement; side: HTMLElement | null; fading: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  // Taken over by another row while it faded: back from where the fade had got to, not from nothing.
  const faded = useRef(false);
  if (fading) faded.current = true;
  useLayoutEffect(() => {
    const card = ref.current;
    if (!card) return;
    const r = el.getBoundingClientRect();
    const left = Math.round((side ?? el).getBoundingClientRect().right + 8);
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const room = vw - EDGE - left;
    // No room beside the sidebar: better none than one over the row.
    card.style.visibility = room < 220 ? "hidden" : "";
    card.style.width = `${Math.min(320, room)}px`;
    card.style.left = `${left}px`;
    const top = Math.round(Math.max(EDGE, Math.min(r.top - 6, vh - EDGE - card.offsetHeight)));
    if (placed.current) card.dataset.glide = "";
    card.style.top = `${top}px`;
    placed.current = true;
  });
  return (
    <div ref={ref} id={CARD_ID} role="tooltip" className="lc-sbc" data-closing={fading || undefined} data-again={(!fading && faded.current) || undefined}>
      {children}
    </div>
  );
}
