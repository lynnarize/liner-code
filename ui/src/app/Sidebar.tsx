/*
  The list beside the rail (Rail.tsx), one for each of its places, and the window's own buttons over them: Hide, Search, Back and
  Forward. 252 wide until you drag its edge (SideRail.tsx), under its title (TabTitle.tsx), whose View (ViewMenu.tsx) holds how the list
  is shown and whose ··· what can be done with it. Bots, Design and Security make their new thing with the title's +, Sessions with a
  row under it. Every list has the same two columns: icons with their middle 16 from its edge, and words from 32. Only the open place's
  list is mounted.
  - Sessions (SessionList, here): New session, then, by folder (the default): Pinned and your
    groups, then each project with a session to show, its icon and name in its own colour, live ones first and then by when you last used
    them, and last what was brought in from other tools, folded (Imported.tsx). With no folders, by status, or in a put-away place, one flat list. A row is two lines under its folder, its title and what
    is happening or the computer it rests on, and three with no folder over it, its project first. Its sign stands right before its last
    words, the logo of whose model works on it ends them. Pointing at it brings its ··· in the time's place, holding ⌘ its number.
  - Bots (bots/BotList.tsx), Liner Design's designs (design/Drawer.tsx) and Liner Security's checks (security/Side.tsx).
  The same list floats over the page when you point at the icon of a place that is not open (Home and Bots), without going there,
  and with the lists hidden a press on an icon opens its list as a pop-up: one part drawn in another place, never a second copy.
  Rows hold still under the pointer, and settle once it leaves. Resting on a session brings a card beside the list with the rest
  of its story: who works on it, its model, its branch, its computer, when it began. The arrows walk a list. ⌘-click picks rows
  and ⇧-click a run of them; with more than one picked, a bar settles, snoozes, archives or moves them all at once.
*/
import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type KeyboardEvent, type MutableRefObject, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { AgentProfile, McpAsk, ProviderInfo, RoutineRun, Thread } from "@contracts";
import { AllowedHere } from "./Allowed";
import { bridge, byKeys } from "./bridge";
import { getState, isSubagent, itemsWhere, rpc, useEngine } from "./engine";
import { useMcpCards } from "./mcp-cards";
import { I, MARK_WORD, ModelMark, N } from "./icons";
import { agentOf, bucketOf, designWhere, levelWord, markOf, modelLabel, money, plural, since, threadModel, type Bucket } from "./model";
import { ContextMenu, Held, MenuFoot, Num, PanelHead, Pop, PopSay, PopTitle, Row, Sep, StillRow, SubMenu, usePresence } from "./ui";
import { Empty } from "./system";
import { groupValue, markUnread, stopShows, unreadRow } from "./row-menu";
import { ARCHIVE_LIST } from "./same-words";
import { snoozeTimes, snoozeWhere } from "./snooze.ts";
import { MoveToProject } from "./MoveProject";
import { RetitleRow, SessionName } from "./Retitle";
import { TripRows } from "./TripCard";
import { awayWords, tripOf, waitsBeside } from "./trip-card";
import type { Box } from "./menu-place";
import { isDot, listArrows, MakerMark, rowWords, saysWhere, SideSign, useWindowFocused } from "./SideList";
import { asleepNow, asksYou, markLabelOf, markStateOf, needsYou, prSaid, seenAsk, statusKind, waitsOnYou, worksNow, type StatusKind } from "./session-state";
import { CardLive, FolderLabel, LineRow, ProjectTile, StepSquares, takeAnswered } from "./SideCards";
import { agentsWorking, cardState, flatOrder, flipFolder, folderOrder, folderShown, folderSort, foldedMark, forksKept, heldOrder, hereIs, lastUsed, liveNow, listedProjects, nameOrder, plainOrder, rowAgo, rowLine, seedFromBefore, shownRows, withoutForks } from "./side-folders.ts";
import { pairOf } from "./Crew";
import { agentState, carryOnOn, GROUPS_ON, isOwnProject, isSwarm } from "@contracts";
import { shortcutOf } from "./keymap";
import * as os from "./os";
import { APP_LOGO } from "./app-logos";
import { appAskWords } from "./worklists-logic";
import { MOTION } from "./motion";
import { makeGlider } from "./glide";
import { comesAsColumn } from "./list-move";
import { look, type ProjectLook } from "./project-mark";
import { POP_W } from "./menu-place";
import { ProjectRowMark, tintOf, useProjectLook } from "./ProjectMark";
import { projectTint } from "./project-tint";
import { drawnAnew, nearRows, type NearRows } from "./near-rows.ts";
import { NEW_NAME, PLACE_NAME, type RailPlace } from "./rail-rules.ts";
import { Rail, type RailProps } from "./Rail";
import { newTip, TabTitle, TitledList, TitleMenu, type Away, type Make } from "./TabTitle";
import { PickRow, useRowLook, ViewMenu } from "./ViewMenu";
import { shows, type RowLook } from "./view-settings.ts";
import { botsMenu } from "./bots-menu";
import { usePauseMenu } from "./bots/pause-all";
import { RegenerateTitles, useUnclearTitles } from "./RegenerateTitles";
import "./rail.css";
import { toast } from "@liner/components/toast/toast";
// Carry on's panel (CarryOn.tsx): nothing of it is mounted while Settings has it off.
import { CarryOn } from "./CarryOn";
import { IMPORTED, Imported, importedOpen } from "./Imported";
import { askImport, useImports } from "./imported-store";
// The Bots list, and the face of the bot that is on a session.
import { BotList, GroupList } from "./bots/BotList";
import type { BotSort } from "./bots/list-rules";
import { AlwaysCard } from "./bots/AlwaysCard";
import { AppsPill } from "./bots/apps/AppsPill";
import { BotFace } from "./bots/Face";
import { botById } from "./bots/words";
import { fromGroupSaid, fromWords, groupById } from "./bots/groups";
import { locale } from "./lang.ts";
import { andList } from "./list-words";
import { EditIconMenu, SessionIcon } from "./SessionIcon";
import { drawnIcon } from "./session-icon.ts";
import { splitSession } from "./split";
import { NotesCard } from "./NotesCard";
import { UpdateButton } from "./UpdateButton";

type SessionsProps = {
  current: string | null;
  /** The session in the page's second half, when it is split: its row is lit too. */
  beside?: string;
  onOpen: (id: string) => void;
  onNew: (projectId?: string) => void;
  /** A session was archived from here: if it's on screen, the window moves off it. */
  onPutAway?: (id: string) => void;
  /** The project you were last in: Carry on offers its work that isn't committed. */
  recentProject?: string;
  /** Home in a project with an ask written in its box and not sent (Carry on's Continue uncommitted work). */
  onCarryOn?: (projectId: string, text: string) => void;
};

/**
  What the list shows: the folders (the default), or one place sessions are put away in. Whether the first is folders or one flat
  list by status is its own choice (lc:sb-group).
*/
type View = "folder" | "snoozed" | "settled" | "archive";
type PutAway = "snoozed" | "settled" | "archive";
/** The folders' list: the one group every design on its own is listed under, and what its colour is worked out from (not its id, which lands on No project's). */
const DESIGNS = "designs";
const DESIGNS_TINT = projectTint("own");
/** Pinned's open state, kept with the folders' (lc:sb-open) under a name no project's id takes; a group's is "group:" and its id. */
const PINNED = "@pinned";
/** A place's name over its list ("‹ Settled 12") and in the list's menu. */
const PUT_AWAY: Record<PutAway, string> = { snoozed: "Snoozed", settled: "Settled", archive: "Archived" };
type Order = "activity" | "started" | "name";
/** How the list is laid out: your projects as folders, no folders at all, or the three statuses. The words View says them by stand apart from the ids, which are what is kept. */
type GroupBy = "folder" | "none" | "status";
const ORDERS: readonly { id: Order; title: string }[] = [
  { id: "activity", title: "Last active" },
  { id: "started", title: "Date started" },
  { id: "name", title: "Name" },
];
const GROUPS: readonly { id: GroupBy; title: string }[] = [
  { id: "folder", title: "Folders" },
  { id: "status", title: "Status" },
  { id: "none", title: "None" },
];
const LOOK_WORD: Record<ProjectLook, string> = { folder: "Folder", letters: "Initials", none: "None" };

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

type Props = {
  /** The place whose list is open (face.ts), and the one shown as a pop-up while the lists are hidden. */
  place: RailPlace;
  pop: RailPlace | null;
  onPop: (place: RailPlace | null) => void;
  onPlace: (place: RailPlace) => void;
  /** Whether the list stands beside the rail (Hide and Show the sidebar). */
  shown: boolean;
  onShown: (shown: boolean) => void;
  /** Makes a place's own new thing: a session, a bot, a design, a check. `newOn`: its page is the one on screen. */
  onNewThing: (place: RailPlace) => void;
  newOn: RailPlace | null;
  onSearch: () => void;
  /** Back and Forward through where you have been in this window; absent when there is nowhere to go. */
  onBack?: () => void;
  onForward?: () => void;
  sessions: SessionsProps;
  /** The bot or the group chat on screen, and what opens one. */
  currentBot: string | null;
  onBot: (id: string) => void;
  /** The page that wakes your first bot is on screen (bots/MainSetup.tsx). */
  firstBotOn: boolean;
  currentGroup: string | null;
  onGroup: (id: string) => void;
  /** Liner Design's list and Liner Security's (design/Drawer.tsx, security/Side.tsx), which load the first time each is opened. */
  design: ReactNode;
  security: ReactNode;
  rail: Omit<RailProps, "at" | "shown" | "pop" | "onPlace">;
};

/** The rail, the window's own four buttons, and the open place's list: beside the rail, or as a pop-up while hidden. */
export function Sidebar(p: Props) {
  const list = useRef<HTMLDivElement>(null);
  // Hidden with a pop-up open, the list is that place's, and stays so while the pop-up fades out.
  const popLife = usePresence(p.pop !== null, MOTION.menuOut);
  const lastPop = useRef(p.pop);
  if (p.pop) lastPop.current = p.pop;
  const at = p.shown ? p.place : ((popLife.mounted ? lastPop.current : null) ?? p.place);
  // It keeps its place beside the rail while it fades out under the page, then takes the pop-up's.
  const col = usePresence(p.shown, MOTION.sideShut);
  const floats = !p.shown && (popLife.mounted || !col.mounted);
  useListPop(list, p.pop, p.onPop);
  const formWas = useRef(floats);
  useLayoutEffect(() => {
    if (formWas.current && !floats && list.current) comesAsColumn(list.current);
    formWas.current = floats;
  }, [floats]);

  // The place's own new thing: a row under the title in Sessions, and the title's + in the others.
  const make: Make = { on: p.newOn === at, onClick: () => p.onNewThing(at) };
  const listOf = (place: RailPlace) =>
    place === "code" ? (
      <SessionList {...p.sessions} make={make} />
    ) : place === "bots" ? (
      <BotsPane current={p.currentBot} onBot={p.onBot} onFirst={make.onClick} firstOn={p.firstBotOn} currentGroup={p.currentGroup} onGroup={p.onGroup} make={make} bots={p.rail.bots} onNewGroup={p.rail.onNewGroup} />
    ) : (
      <nav className="lc-sb" aria-label={place === "design" ? "Designs" : "Security"}>
        <TitledList key={place} place={place} make={make}>
          <div className="lc-sb-design">{place === "design" ? p.design : p.security}</div>
        </TitledList>
      </nav>
    );
  return (
    <>
      {/* The window moves by the strip over the rail and the list, and its four buttons stand on the page's own line; hidden, they go into the page's top row. */}
      <div className="lc-side-drag" data-drag aria-hidden />
      <div className="lc-wb" role="group" aria-label="Window" data-drag>
        <button type="button" className="lc-ib lc-wb-b l-focus" data-hint="sidebar" aria-label={p.shown ? "Hide the sidebar" : "Show the sidebar"} aria-expanded={p.shown} title={`${p.shown ? "Hide" : "Show"} the sidebar (${os.keys(shortcutOf("sidebar") ?? "mod+\\")})`} onClick={() => p.onShown(!p.shown)}>
          <N.sidebar size={16} />
        </button>
        <button type="button" className="lc-ib lc-wb-b l-focus" data-hint="commands" aria-label="Search" title={`Search sessions, messages, files and commands (${os.keys(shortcutOf("commands") ?? "mod+k")})`} onClick={p.onSearch}>
          <N.search size={16} />
        </button>
        <span className="lc-wb-gap" data-drag />
        <button type="button" className="lc-ib lc-wb-b l-focus" aria-label="Back" title="Back" disabled={!p.onBack} onClick={p.onBack}>
          <N.caretL size={16} />
        </button>
        <button type="button" className="lc-ib lc-wb-b l-focus" aria-label="Forward" title="Forward" disabled={!p.onForward} onClick={p.onForward}>
          <N.caretR size={16} />
        </button>
      </div>
      <Rail {...p.rail} at={p.pop ?? p.place} shown={p.shown} pop={p.pop} onPlace={p.onPlace} />
      <div
        ref={list}
        className="lc-list"
        data-as={floats ? "pop" : "column"}
        data-place={at}
        data-open={p.shown || p.pop !== null || undefined}
        inert={!p.shown && p.pop === null}
        {...(floats ? { role: "dialog", "aria-label": PLACE_NAME[at] } : {})}
      >
        {listOf(at)}
        <SideFoot bots={at === "bots"} column={!floats} shown={p.shown} seen={p.shown || p.pop !== null} />
      </div>
    </>
  );
}

/** Whether a press or the keyboard is in something opened from a list, which lives outside it in the page: a menu, a dialog, a card, a notice. */
const OPENED = ".lc-layer, .l-pop, dialog, [role='dialog'], .lc-sbc, .lc-toaster";

/**
  A list shown as a pop-up while the lists are hidden: the keyboard goes into it, onto the open row, else New; Escape gives it
  back to the icon, and a press anywhere else closes it. A menu opened from the list has Escape and the presses first.
*/
function useListPop(list: { current: HTMLDivElement | null }, pop: RailPlace | null, onPop: (place: RailPlace | null) => void) {
  const shut = useRef(onPop);
  shut.current = onPop;
  useEffect(() => {
    if (!pop) return;
    const el = list.current;
    (el?.querySelector<HTMLElement>(".lc-sb-stop[aria-current='page'], [aria-current='page'] .lc-sb-stop, [data-current] [tabindex='0']") ?? el?.querySelector<HTMLElement>(".lc-new, .lc-lt-new"))?.focus({ preventScroll: true });
    const icon = () => document.querySelector<HTMLElement>(`.lc-rail-b[data-place="${pop}"]`);
    const down = (e: globalThis.PointerEvent) => {
      const t = e.target as Element;
      if (el?.contains(t) || t.closest?.(`.lc-rail, ${OPENED}`)) return;
      shut.current(null);
    };
    const key = (e: globalThis.KeyboardEvent) => {
      // A menu closing on it, a name being typed or rows picked together have had it already.
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".lc-pop-panel:not([data-closing]), dialog[open]") || el?.querySelector(".lc-sb-bulk")) return;
      e.preventDefault();
      shut.current(null);
      icon()?.focus({ preventScroll: true });
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key);
    };
  }, [pop]);
}

/**
  What stands under every list, never scrolled away: the notes of a release you haven't read (NotesCard.tsx) over one line, which starts with
  Update, right after your circle (UpdateButton.tsx), and in Bots has the apps they can use, with the card about Always on over it. It is one
  part for all four lists, so going from one to another changes nothing of it but that. A list opened as a pop-up has no circle beside it:
  updates are in your menu then (Rail.tsx), and Bots' own two stay. `column`: the list stands beside the rail, or fades out from there; `shown`: it stays.
*/
function SideFoot({ bots, column, shown, seen }: { bots: boolean; column: boolean; shown: boolean; /** The list is on screen, beside the rail or as a pop-up. */ seen: boolean }) {
  return (
    <div className="lc-sb-foot">
      {bots && <AlwaysCard at="list" shown={seen} />}
      {column && (
        <div className="lc-sb-notes">
          <NotesCard />
        </div>
      )}
      <div className="lc-sb-foot-ln">
        {column && <UpdateButton shown={shown} />}
        {bots && <AppsPill />}
      </div>
    </div>
  );
}

/**
  Your bots under their title, and your group chats while those are switched on. The title's ··· is the menu of all your bots, the same as
  a right-click on their icon in the rail (bots-menu.tsx).
*/
function BotsPane({ current, onBot, onFirst, firstOn, currentGroup, onGroup, make, bots, onNewGroup }: { current: string | null; onBot: (id: string) => void; onFirst: () => void; firstOn: boolean; currentGroup: string | null; onGroup: (id: string) => void; make: Make; bots: number; onNewGroup?: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);
  const [sort, setSort] = useStored<BotSort>("lc:sb-bots-order", "added", ["added", "wrote", "name"]);
  const pause = usePauseMenu();
  const sc = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => void (sc.current && (sc.current.scrollTop = scrolled.get("bots") ?? 0)), []);
  return (
    <nav className="lc-sb" aria-label="Bots">
      <TabTitle place="bots" make={make}>
        <ViewMenu
          place="bots"
          label="View: how your bots are listed"
          rows={() => (
            <PickRow title="Sort" icon={<I.sort size={16} />} on={sort} options={BOT_ORDERS} onPick={setSort} />
          )}
        />
        <TitleMenu label="Bots: what to do with all of them" tip="All your bots">
          {(close) =>
            botsMenu({ bots, pause, onNewGroup }).map((x) => (
              <Fragment key={x.id}>
                {x.parts && <Sep />}
                <Row title={x.keys ? <span data-hint={x.keys} className="lc-hintable">{x.label}</span> : x.label} icon={x.icon} note={x.note} onPick={() => (close(), x.onPick())} />
              </Fragment>
            ))
          }
        </TitleMenu>
      </TabTitle>
      <div ref={sc} className="lc-sb-scroll" data-bots onScroll={(e) => scrolled.set("bots", e.currentTarget.scrollTop)}>
        <div className="lc-sb-inner lc-sl-list">
          <BotList current={current} onBot={onBot} onFirst={onFirst} firstOn={firstOn} now={now} sort={sort} />
          {GROUPS_ON && <GroupList current={currentGroup} onGroup={onGroup} />}
        </div>
      </div>
    </nav>
  );
}

/** The orders of your bots. The first is the one they always had: as they were made, and in a folder of yours as you put them there. */
const BOT_ORDERS: readonly { id: BotSort; title: string }[] = [
  { id: "added", title: "Date added" },
  { id: "wrote", title: "Last message" },
  { id: "name", title: "Name" },
];

/** Projects whose sessions past the first few you asked to see, for as long as the window is open. */
const wholeProjects = new Set<string>();
/** How far each list was scrolled as it was left, so coming back to it finds it as it was. */
const scrolled = new Map<string, number>();

/** Your sessions, under their title and New session. */
function SessionList({ current, beside, onOpen, onNew, onPutAway, recentProject, onCarryOn, make }: SessionsProps & { make: Make }) {
  // Liner Security's scans, fixes and questions about a finding are listed in its own sidebar (security/Side.tsx), not among Code's sessions.
  // A bot's own chat is in Bots, never under Sessions nor in a count of them (engine.ts keeps them apart already; this holds if one slips in).
  const everyThread = useEngine((s) => s.threads);
  // One opened from Imported and not written in yet is in that row alone (Imported.tsx).
  const threads = useMemo(() => everyThread.filter((t) => !t.security && !t.bot && !t.imported), [everyThread]);
  const groups = useEngine((s) => s.groups);
  const runs = useEngine((s) => s.runs);
  // Where a session's menu opens: the pointer for a right-click, or under the row's ··· (`under`, and the row's box, `row`): menu-place.ts.
  const [menu, setMenu] = useState<{ t: Thread; x: number; y: number; under?: Box; row?: Box } | null>(null);
  const [naming, setNaming] = useState<{ forThread?: string } | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const projects = useEngine((s) => s.projects);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  // The agents at work in each working session ("Sonnet 5.5 + 3 agents"), from the sessions whose timeline is here; read as one line so a streamed word redraws nothing.
  const sentLine = useEngine((s) =>
    s.threads
      .filter((t) => t.status === "running" || t.agentsAtWork)
      .map((t) => `${t.id}=${agentsWorking(t, () => itemsWhere(s, t.id, isSubagent).filter((x) => x.kind === "tool" && agentState(x) === "running").length)}`)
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
  // Add-ons were a view of it once: kept from before, that reads as the folders.
  const [view, setView] = useStored<View>("lc:sb-list", "folder", ["folder", "snoozed", "settled", "archive"]);
  const [order, setOrder] = useStored<Order>("lc:sb-order", "activity", ["activity", "started", "name"]);
  // By folder (the default), with no folders, every open session in one list as they last moved, or by status, live ones first (the owner, 2026-11-29).
  const [groupBy, setGroupBy] = useStored<GroupBy>("lc:sb-group", "folder", ["folder", "none", "status"]);
  // A folder's mark before its name: the folder icon in the project's colour (the default), its initials on it, or nothing.
  // Home's chip and the session's header follow the same choice (project-mark.ts).
  const tiles = useProjectLook();
  const setTiles = look.set;
  // Needs you first (on by default, as the list always sorted): in a folder or a group what needs you, then what works, then the
  // rest, and the folders with a live session first, each part in the time order picked; off, the time order alone. Grouped by
  // status its headings are that order, and with no folders the list is the time order. View has it as a switch.
  const [needsFirst, setNeedsFirst] = useStored<"on" | "off">("lc:sb-bands", "on", ["on", "off"]);
  const first = needsFirst === "on";
  // Forks stand under the session they came from; off, only those that are live, open or being used here do (side-folders.ts forksKept).
  const [showForks, setShowForks] = useStored<"on" | "off">("lc:sb-forks", "on", ["on", "off"]);
  const forksOn = showForks === "on";
  // Compact or not, and what stands on a row (ViewMenu.tsx).
  const rowLook = useRowLook("code");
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
  const hold = <T,>(xs: T[], id: (x: T) => string, of: "rows" | "folders") => (held ? heldOrder(xs, shown.current[of], id) : xs);
  // What the list draws, top to bottom, as this render builds it (rows, labels, folders): the rows' glide measures again only when it changes.
  const drawn: string[] = [];
  /*
    The row the keyboard was last on. Rows in a folder sort themselves as sessions change, and a row React moves loses the
    keyboard with no blur (Chromium drops focus on a node moved in place): its id stays here, so the effect below puts the
    keyboard back on it. A real blur, the keyboard or a press going elsewhere, lets it go. A row that is moved or taken out of the page blurs too, and
    is still in the page as it does, so a blur to nowhere is judged once the list is drawn: the row is then gone, or has the keyboard again.
  */
  const lastRow = useRef<string | null>(null);
  // The rows this render draws anew rather than have React move the many they passed (near-rows.ts drawnAnew), and how often each has been: that is in its key.
  const anew = new Set<string>();
  const times = useRef(new Map<string, number>());
  // What a row does, reached through one ref so the rows (memoised) take no new callbacks: each press reads what's current (set after the list is built, below).
  const ctl = useRef<RowCtl>(null as unknown as RowCtl);
  // Rows picked for one action on them all, and where a ⇧-click's run starts.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  // What apps outside Liner Code wait on you for (Liner MCP's Asks first): the session each is about says so in amber (board Approve).
  // Read again after a reconnect, as their card is (mcp-cards.ts): an ask that died with the engine leaves the row.
  const appAsks = useMcpCards().asks;
  const askFor = useMemo(() => new Map(appAsks.filter((a) => a.threadId).map((a) => [a.threadId!, a] as const)), [appAsks]);
  // Times and snoozes move on their own.
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  // Latest activity first, or the newest session first, or by name.
  const newest = (a: Thread, b: Thread) => (order === "name" && nameOrder(a.title, b.title)) || (order === "started" ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt);
  const list = useMemo(() => threads.filter((t) => !t.archived).sort(newest), [threads, order]);
  const archivedList = useMemo(() => threads.filter((t) => t.archived).sort(newest), [threads, order]);

  const place = (t: Thread): Bucket => bucketOf(t, now);
  /*
    Needs you, in this panel, is needsYou (above), as Next session that needs you takes it: one asking you something, or
    finished and not read. bucketOf (Settle the project) also counts one not started; here that is
    under Finished, with its own words.
  */
  const needs = (t: Thread) => needsYou(t, now);
  // Working, in this panel: its turn runs, or agents it sent still work and it doesn't need you. One answered while you were away whose agents still work is working; it reads as answered once they're done. A folder's sign and order take this one test.
  const works = worksNow;
  // The open session in a focused window is being looked at: never news, so its row and its folder show no amber for it (seenAsk).
  const focused = useWindowFocused();
  const looking = (t: Thread) => focused && (t.id === current || t.id === beside);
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
  const sums = (ts: Thread[]) => ({ live: ts.some((t) => liveNow(t, now)), holdsCurrent: ts.some((t) => t.id === current || t.id === beside), mark: foldedMark(ts, looking) });
  // Each group's sessions, needs you first, then working, then the rest (Needs you first off, the time order alone); held while you point at the list.
  const byGroup = useMemo(
    () =>
      groups.map((g) => {
        const mine = list.filter((t) => t.group === g.id && inGroup(t, place(t)));
        const ts = hold(first ? folderSort(mine, now) : mine, (t) => t.id, "rows");
        return { g, list: ts, sum: sums(ts) };
      }),
    [groups, list, now, current, beside, focused, first, held],
  );
  const pinnedList = useMemo(() => hold(first ? folderSort(byBucket.pinned, now) : byBucket.pinned, (t) => t.id, "rows"), [byBucket, now, first, held]);
  const pinnedSum = useMemo(() => sums(pinnedList), [pinnedList, now, current, beside, focused]);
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
  }, [byBucket, projects, order, now, current, beside, focused, threads, first, held]);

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
    const inOrder = folderOrder(facts.filter((f) => listed.has(f.id)).map((f) => (first ? f : { ...f, live: false })), order === "name");
    return { shown: hold(inOrder, (f) => f.id, "folders"), none: tree.section("") };
  }, [projects, tree, current, threads, groups, now, first, held, order]);
  // With no folders: one flat list of every open session, the pinned on top, then as they last moved (side-folders.ts plainOrder).
  // Grouped by status: live ones first, then the pinned, then the rest (flatOrder),
  // under the status headings (statusKind): Needs you, Working, then Done for the rest. Held while you point at the list, each
  // row under the heading it stood under.
  /** A fork that is listed with Show forks off too: it is live, on screen, or being used here. */
  const keepFork = (t: Thread) => t.id === current || t.id === beside || t.id === renaming || picked.has(t.id) || Boolean(t.pinned) || liveNow(t, now);
  // What keepFork reads counts only while forks are off; the list of what this goes by stays one length, as React asks.
  const flat = useMemo(() => {
    const all = groupBy === "none" ? plainOrder(list, now) : flatOrder(list, now);
    return hold(forksOn ? all : withoutForks(all, keepFork), (t) => t.id, "rows");
  }, [list, now, held, groupBy, forksOn, forksOn || current, forksOn || beside, forksOn || renaming, forksOn || picked]);
  const bands = useMemo(() => {
    const kind = (t: Thread) => (held && shown.current.bands.get(t.id)) || statusKind(t, now);
    return BANDS.map((b) => ({ ...b, list: flat.filter((t) => kind(t) === b.kind) })).filter((b) => b.list.length > 0);
  }, [flat, now, held]);

  // Every session has its row in the page, and those near the view are drawn whole (near-rows.ts): looked at again as the list scrolls, changes or is made another size.
  const near = useRef<NearRows | null>(null);
  near.current ??= nearRows();
  const rowsNow = useRef<HTMLElement[]>([]);
  const lookNear = () => {
    const sc = scroller.current;
    const els = rowsNow.current;
    const at = document.activeElement?.closest<HTMLElement>("[data-row]")?.dataset.row;
    if (sc) near.current!.look(els.map((el) => el.dataset.row ?? ""), (i) => els[i].offsetTop, { top: sc.scrollTop, height: sc.clientHeight }, (id) => id === at);
  };
  useEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    const look = () => {
      lookNear();
      scrolled.set("code", sc.scrollTop);
      const up = sc.scrollTop > 2;
      const down = sc.scrollTop + sc.clientHeight < sc.scrollHeight - 2;
      setEdges((e) => (e.up === up && e.down === down ? e : { up, down }));
    };
    // Back where you left it: the list is taken out of the page while another place's is open.
    sc.scrollTop = scrolled.get("code") ?? 0;
    look();
    sc.addEventListener("scroll", look, { passive: true });
    // Its height changing on its own (a row's answers coming or going) moves the rows under it as a change of order does.
    const ro = new ResizeObserver(() => (follow.current(), look()));
    ro.observe(sc);
    ro.observe(sc.firstElementChild as HTMLElement);
    return () => {
      sc.removeEventListener("scroll", look);
      ro.disconnect();
    };
  }, []);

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
  const bulkBar = usePresence(pickedThreads.length > 1, MOTION.menuOut);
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

  /** One change for every picked session, with one Undo that puts each back as it was. `said` is what is said of them, a whole line: the count stands elsewhere in another language. */
  const bulk = async (said: (n: string) => string, patch: Omit<Parameters<typeof rpc<"thread.update">>[1], "id">, note?: string) => {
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
    toast(said(plural(ts.length, "session")), { description: note, action: { label: "Undo", onClick: () => void Promise.all(before.map((b) => rpc("thread.update", b))) }, duration: 5000 });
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
    const stay = andList([busy ? `${plural(busy, "session")} still working` : "", waiting ? `${busy ? waiting : plural(waiting, "session")} waiting on you` : ""].filter(Boolean));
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
  const [projMenu, setProjMenu] = useState<{ id: string; name: string; x: number; y: number; under?: Box; row?: Box } | null>(null);

  /** The folder a row goes to as it is pinned, or back from Pinned: opened for it, unless you folded it yourself, so the keyboard can stay on the row; in one you folded it goes to the folder's name. */
  const keepRow = (t: Thread) => {
    const to = t.pinned ? (groups.some((g) => g.id === t.group) ? t.group! : t.projectId) : PINNED;
    lastRow.current = t.id;
    movedTo.current = to;
    if (groupBy === "folder" && !openFolders.includes(to) && !foldedFolders.includes(to)) setOpenFolders([...openFolders, to]);
  };
  const rowKeys = (e: KeyboardEvent, t: Thread) => {
    // ⌘, ⌃ and ⌥ keys are the app's (⌘⇧D opens Changes), not Pin, Snooze or Settle.
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return;
    // An archived session isn't pinned, snoozed or settled: it comes back first.
    if (t.archived && e.key.length === 1) return;
    if (e.key === "p" || e.key === "P") (keepRow(t), void act(t, "pin"));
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
  // It goes on a click, a key's Escape, the list scrolling, or the window losing focus. Where it was the arrows that scrolled the list, it comes back for the row they are on.
  useEffect(() => {
    if (!card) return;
    const off = () => hideCard();
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && off();
    const sb = nav.current;
    const scrolls = () => {
      off();
      const el = byKeys() && document.activeElement?.closest<HTMLElement>(".lc-sb-row[data-row]");
      if (el) cardTimer.current = window.setTimeout(() => pointAt(el.dataset.row!, el), MOTION.cardWait);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", off, true);
    window.addEventListener("blur", off);
    sb?.addEventListener("scroll", scrolls, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", off, true);
      window.removeEventListener("blur", off);
      sb?.removeEventListener("scroll", scrolls, true);
    };
  }, [card !== null]);

  /**
    The card's contents: what the row has no room for. The title in full, where it is (its project and branch), how it stands and
    the files it left (a row at rest says only its computer), who works on it by name (the row has their logo only), the Mac and
    whether it has a worktree of its own, when it started and what it has used, and its pull request's number and how it stands. No
    keys: they're in Settings, Keyboard. When it last moved is the row's.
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
    const worker = t.work && !t.work.helper ? botById(getState().bots, t.work.botId) : undefined;
    const busy = !t.archived && works(t);
    const mark = markStateOf(t, { busy, looking: looking(t) });
    const rests = hereIs(getState(), window.__LINER__?.machine);
    const used = [`Started ${agoLong(t.createdAt, now)}`, ctx !== null ? `${ctx}% of context` : "", u?.costUsd ? money(u.costUsd) : ""].filter(Boolean).join(" · ");
    return (
      <>
        <PopTitle>{t.title}</PopTitle>
        <PopSay>{cardState(t, rowWords(t, { busy, agents: sent.get(t.id) ?? 0, seenQ: mark === "seen", now }), { busy })}</PopSay>
        {t.status === "running" && t.steps && t.steps.total > 0 && (
          <span className="lc-sbc-steps">
            <StepSquares steps={t.steps} />
          </span>
        )}
        <StillRow title={t.design ? designWhere(t, projects) : (project?.name ?? "No project")} icon={<ProjectRowMark id={project?.kind === "design" ? undefined : project?.id} name={project?.name} />} end={branch} />
        <StillRow title={team} icon={<ModelMark kind={markOf(ref)} size={16} />} end={t.effort ? levelWord(t.effort) : undefined} />
        {/* A mirrored session runs on the computer it came from, never on this one; the rest where the row says. */}
        <StillRow title={t.remote ? remoteIn(getState(), t) : rests.name} icon={t.remote || rests.onServer ? <I.server size={16} /> : <I.laptop size={16} />} end={t.remote ? "Runs there" : t.worktree ? "Own worktree" : undefined} />
        {/* The bot whose work it is, a deleted one's too: the row has no room for it. */}
        {worker && <StillRow title={`${worker.name}'s work`} icon={<BotFace face={worker.face} size={16} />} end={worker.retired ? "Deleted bot" : undefined} />}
        {/* The app that started it through Liner MCP. */}
        {t.startedBy && <StillRow title={`Started by ${t.startedBy.name}`} icon={<AppLogo kind={t.startedBy.kind} name={t.startedBy.name} />} />}
        {/* Its pull request: a row saying something else carries no number. */}
        {t.pr && <StillRow title={prSaid(t.pr).text} icon={<I.pr size={16} />} end={`#${t.pr.number}`} />}
        <MenuFoot>{used}</MenuFoot>
      </>
    );
  };

  /** Where a session is, said on its row when no folder over it says so: its project, or for a design where the design lives. */
  const whereOf = (t: Thread) => (t.design ? designWhere(t, projects) : (projects.find((p) => p.id === t.projectId)?.name ?? "No project"));
  /** The project whose colour that line takes: none for a session of no project, nor for a design on its own. */
  const whereId = (t: Thread) => projects.find((p) => p.id === t.projectId && p.kind !== "design")?.id;
  /**
    A session's row (SessionRow, below the list), with what it needs from here. `named`: no folder sits over it (no folders, by
    status, a put-away place), so its first of three lines is its project. Every row carries data-row: a session is in the list
    once, so ⌘1 to ⌘9 count each session once.
  */
  const row = (t: Thread, shelf: Bucket, named: boolean, forks?: { n: number; open: boolean }) => {
    drawn.push(`${named ? "n" : "l"}${t.id}`);
    const nth = (times.current.get(t.id) ?? 0) + (anew.has(t.id) ? 1 : 0);
    return (
      <SessionRow
        key={nth ? `${t.id}~${nth}` : t.id}
        again={nth > 0}
        t={t}
        shelf={shelf}
        where={named ? whereOf(t) : undefined}
        whereId={named ? whereId(t) : undefined}
        ago={rowAgo(order === "started" ? t.createdAt : t.updatedAt, now)}
        now={now}
        run={t.routine ? runs.find((r) => r.id === t.routine!.run) : undefined}
        working={sent.get(t.id) ?? 0}
        // Whose sidekick is among the agents counted, so the row takes it off: a team's count has its workers alone.
        pair={Boolean(sent.get(t.id) && !isSwarm(t) && pairOf(t, agents, providers))}
        current={t.id === current || t.id === beside}
        look={rowLook}
        renaming={renaming === t.id}
        picked={picked.has(t.id)}
        picking={picked.size > 0}
        described={card?.id === t.id}
        menuOpen={menu?.t.id === t.id}
        looking={looking(t)}
        appAsk={askFor.get(t.id)}
        forks={forks?.n}
        forksOpen={forks?.open}
        near={near.current!}
        ctl={ctl}
      />
    );
  };

  /** A flat list's rows, each naming its project. */
  const rows = (ts: Thread[], shelf?: Bucket) => {
    for (const id of drawnAnew(shown.current.rows, ts.map((t) => t.id), (id) => id === lastRow.current || id === renaming || id === menu?.t.id)) anew.add(id);
    return ts.map((t) => row(t, shelf ?? place(t), true));
  };

  /** A session with its forks under it, 16 further in, and theirs under them. */
  const branch = (t: Thread, depth = 0): ReactNode => {
    // With Show forks off, what still shows has no count to fold it by.
    const kids = forksOn ? (tree.forks.get(t.id) ?? []) : forksKept(t.id, tree.forks, keepFork);
    const shut = forksOn && shutForks.includes(t.id);
    return (
      <Fragment key={t.id}>
        {row(t, place(t), false, kids.length && forksOn ? { n: kids.length, open: !shut } : undefined)}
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
        {rows(ts, bucket)}
      </section>
    );
  /**
    One folder (SideCards.tsx FolderLabel), with what it needs from here: open or folded (side-folders.ts folderShown, over
    lc:sb-open and lc:sb-folded), its one folded mark, and open, its sessions on the line. No date and no count on the label
    (the owner, 2026-11-29: "remove date"): the order already says which was used last. `all` is every session it lists,
    forks too. Settled sessions are not under a folder: they are in the Settled place, from View's Filter (the owner,
    2026-12-15, taking away the folder's settled line).
  */
  const folderRow = (f: { id: string; name: string; tile?: (open: boolean) => ReactNode; tint?: string; /** Its rows past the first few: how many wait behind Show N more, or none while they all show. */ whole?: { more: number }; top: Thread[]; all: Thread[]; sum: ReturnType<typeof sums>; actions?: ReactNode; menu?: (e: React.MouseEvent<HTMLDivElement>) => void; empty?: ReactNode; drop?: ReturnType<typeof drop>; gone?: ReactNode }) => {
    const open = isOpen(f.id, f.sum);
    const m = f.sum.mark;
    drawn.push(`▸${f.id}:${open ? "open" : ""}${f.whole ? f.whole.more : ""}`);
    return (
      <FolderLabel
        key={f.id || "none"}
        {...f.drop}
        // Where the keyboard goes back to once a fold moves the label (foldProject).
        data-fd={f.id}
        name={f.name}
        label={`${f.name}, ${plural(f.all.length, "session")}${m ? `, ${MARK_WORD[m.state].toLowerCase()}` : ""}`}
        // With no mark (Look's None) its column stays empty, so the name still starts where the rows' titles do.
        tile={tiles === "none" ? undefined : f.tile?.(open)}
        tint={f.tint}
        // Folded, the one sign for what waits inside, moving while one of them works.
        mark={m ? <SideSign state={m.state} /> : undefined}
        open={open}
        onToggle={() => foldProject(f.id, open)}
        actions={f.actions}
        onContextMenu={f.menu}
      >
        {/* Built only while open: a folded folder's sessions cost nothing on each of the engine's events. */}
        {open && f.gone}
        {!open ? null : f.top.length ? f.top.map((t) => branch(t)) : f.empty}
        {open && f.whole && (
          <button type="button" className="lc-sb-more lc-sb-stop l-focus" onClick={() => (f.whole!.more ? wholeProjects.add(f.id) : wholeProjects.delete(f.id), (folding.current = FOLD_WAIT), setNow(Date.now()))} onKeyDown={listArrows}>
            {f.whole.more ? `Show ${f.whole.more} more` : "Show fewer"}
          </button>
        )}
      </FolderLabel>
    );
  };
  /** Pinned, a folder like a project's with a pin in the icons' column, which takes a session dropped on it. */
  const pinned = () =>
    pinnedList.length > 0 &&
    folderRow({
      id: PINNED,
      name: "Pinned",
      tile: () => <I.pin size={16} />,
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
  /** Your groups, each a folder as a project's is, in a colour of its own from its id, taking a session dropped on it. */
  const groupBlocks = () =>
    byGroup.map(({ g, list: ts, sum }) =>
      folderRow({
        id: `group:${g.id}`,
        name: g.name,
        tile: (open) => <ProjectTile id={`group:${g.id}`} name={g.name} open={open} />,
        tint: projectTint(`group:${g.id}`),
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
  const projectFolder = (x: { id: string; name: string; last: number | null; section?: ReturnType<typeof tree.section> }) => {
    const all = wholeProjects.has(x.id);
    const top = x.section?.list ?? [];
    const { shown, more } = shownRows(top, { all, keep: (t) => t.id === current || t.id === beside || t.id === renaming || picked.has(t.id) || (tree.forks.get(t.id) ?? []).some((k) => k.id === current || k.id === beside), now });
    return folderRow({
      id: x.id,
      name: x.name,
      // The project's icon and name in its own colour (project-tint.ts), Designs and No project each in one that is always theirs.
      tile: (open) => <ProjectTile id={x.id === DESIGNS ? "own" : x.id || undefined} name={x.name} open={open} />,
      tint: x.id === DESIGNS ? DESIGNS_TINT : tintOf(x.id, x.name),
      top: shown,
      whole: more > 0 || (all && shownRows(top, { all: false, keep: () => false, now }).more > 0) ? { more } : undefined,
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
          {/* A + that starts a session in this project, first at the name's end; not on Designs or on sessions of no project. */}
          {x.id && x.id !== DESIGNS && (
            <button type="button" className="lc-sb-a l-focus" data-new aria-label={`New session in ${x.name}`} title={`New session in ${x.name}`} onClick={() => onNew(x.id)}>
              <I.plus size={16} />
            </button>
          )}
          {/* One ··· opening the folder's menu, the right-click's. */}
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
              setProjMenu({ id: x.id, name: x.name, x: r.right, y: r.bottom, under: r, row: e.currentTarget.closest(".lc-sb-fd-h")?.getBoundingClientRect() });
            }}
          >
            <I.more size={16} />
          </button>
        </>
      ),
    });
  };
  /** A list with nothing in it, in the one empty state (system.tsx Empty, board 2 topic 4) at the sidebar's left: its own small icon, what's missing, one sentence on how to fill it, and at most one small button where there is a next step. */
  const none = (icon: ReactNode, what: string, how: string, next?: { label: string; onClick: () => void }) => <Empty className="lc-sb-none" align="left" icon={icon} title={what} line={how} action={next} />;
  const listed: Record<View, number> = {
    folder: groupBy !== "folder" ? flat.length : (byBucket.pinned.length ? 1 : 0) + byGroup.length + folders.shown.length + (folders.none ? 1 : 0),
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
            : // No session to show in any project, whether you have projects or not (a project with nothing to show has no folder): start one. View's Filter still counts what was put away.
              none(<I.compose size={16} />, "No sessions yet", "A session you start shows up here.");
  // Imported is folded until you open it, or while it holds the session on screen, as a folder is.
  const imports = useImports();
  const importsOpen = isOpen(IMPORTED, { live: false, holdsCurrent: Boolean(importedOpen(imports.sessions, current)) });
  if (view === "folder" && (imports.coming ?? imports.sessions.length)) drawn.push(`▸${IMPORTED}:${importsOpen ? (wholeProjects.has(IMPORTED) ? "all" : "open") : ""}${imports.coming ?? imports.sessions.map((x) => x.key).join()}`);
  /*
    A first follow-up takes the session on screen out of Imported and into its folder, near the top, with the list still scrolled to where
    it was opened: it is brought into view there, its folder's name with it.
  */
  const waited = useEngine((s) => Boolean(s.threads.find((t) => t.id === current)?.imported));
  const waitedWas = useRef<{ id: string | null; waited: boolean }>({ id: current, waited });
  useEffect(() => {
    const was = waitedWas.current;
    waitedWas.current = { id: current, waited };
    const sc = scroller.current;
    if (!sc || !current || was.id !== current || !was.waited || waited) return;
    const row = sc.querySelector<HTMLElement>(`[data-row="${CSS.escape(current)}"]`);
    const fd = row?.closest<HTMLElement>(".lc-sb-fd") ?? [...sc.querySelectorAll<HTMLElement>(".lc-sb-fd")].find((x) => x.dataset.fd === getState().threads.find((t) => t.id === current)?.projectId);
    const at = row ?? fd;
    if (!at || (at.offsetTop >= sc.scrollTop && at.offsetTop + at.offsetHeight <= sc.scrollTop + sc.clientHeight)) return;
    // The first in the list shows the heading over it too.
    const top = fd && at.offsetTop - fd.offsetTop < sc.clientHeight / 2 ? fd.offsetTop : at.offsetTop;
    sc.scrollTop = top < 80 ? 0 : top - 24;
  }, [current, waited]);
  // Carry on's count, for its row in the menu (CarryOn knows it before its panel opens), and the way to open that panel.
  const [carryCount, setCarryCount] = useState(0);
  // Carry on switched off in Settings: no row in either menu names it or opens its panel (its count from before may be left over).
  const carryOn = useEngine((s) => carryOnOn(s.settings));
  const carryOpen = useRef<(() => void) | null>(null);
  // A put-away place, shown in the folders' place with its back row over it.
  const away: PutAway | null = view === "folder" ? null : view;
  const backToFolders = () => ((focusNext.current = ".lc-lt-view"), setView("folder"));
  const awayTitle: Away | undefined = away ? { name: PUT_AWAY[away], count: away === "archive" ? undefined : putAwayAll[away], back: "Back to sessions", onBack: backToFolders } : undefined;
  const out = (
    <nav ref={nav} className="lc-sb" aria-label="Sessions">
      {/*
        The title stands still over the list: View holds how it is shown (what is in it, its order, how it is grouped, what stands on a
        row) and ··· what can be done with it. In a put-away place the title is that place's, "‹ Settled 12", and what has no
        meaning in one flat list of it leaves View. The list dissolves where it runs on past an edge.
      */}
      <TabTitle place="code" away={awayTitle}>
        <ViewMenu
          place="code"
          label="View: what the list shows and how"
          rows={() => (
            <>
              <PickRow title="Sort" icon={<I.sort size={16} />} on={order} options={ORDERS} onPick={setOrder} />
              <PickRow
                title="Filter"
                icon={<I.filter size={16} />}
                on={view}
                options={[
                  { id: "folder", title: "Active", count: list.length - putAwayAll.settled - putAwayAll.snoozed },
                  { id: "settled", title: "Settled", count: putAwayAll.settled },
                  { id: "snoozed", title: "Snoozed", count: putAwayAll.snoozed },
                  { id: "archive", title: "Archived", count: putAwayAll.archive },
                ]}
                onPick={setView}
              />
              {!away && <PickRow title="Group" icon={<N.tiles size={16} />} on={groupBy} options={GROUPS} onPick={setGroupBy} />}
            </>
          )}
          onRow={
            <>
              <Sep />
              {/* What stands before a project's name: the folder icon in its colour, its initials on that colour, or nothing. */}
              <PanelHead>Before a folder's name</PanelHead>
              {(["folder", "letters", "none"] as const).map((l) => (
                <Row key={l} title={LOOK_WORD[l]} on={tiles === l} onPick={() => setTiles(l)} />
              ))}
            </>
          }
          switches={
            !away && (
              <>
                {/* On, what needs you leads in each folder. By status its headings do that, and a list with no folders is the order you picked, so it is there only by folder. */}
                {groupBy === "folder" && <Row title="Needs you first" icon={<I.hand size={16} />} sw={first} onPick={() => setNeedsFirst(first ? "off" : "on")} />}
                <Row title="Show forks" note="Off, only those that are live or open" icon={<I.fork size={16} />} sw={forksOn} onPick={() => setShowForks(forksOn ? "off" : "on")} />
              </>
            )
          }
          last={(close) => (
            <TitlesRow close={close} />
          )}
        />
        <TitleMenu label="Sessions: add, import and carry on" tip="Add, import and carry on">
          {(close) => (
            <>
              {/* Your groups are folders: in a flat list nothing would show a new one. */}
              {view === "folder" && groupBy === "folder" && <Row title="New group" icon={<I.plus size={16} />} onPick={() => (close(), setNaming({}))} />}
              <Row title="Add a project" icon={<I.folderPlus size={16} />} onPick={() => (close(), addProject())} />
              <Row title="Import sessions…" note="From your other agent tools" icon={<I.download size={16} />} onPick={() => (close(), askImport())} />
              {carryOn && (
                <Row
                  title="Carry on"
                  icon={<I.carry size={16} />}
                  end={carryCount > 0 ? <Num value={carryCount} /> : undefined}
                  opens="carry"
                  onPick={() => {
                    close();
                    // Once the menu has gone and given the keyboard back, the panel opens and takes it.
                    window.setTimeout(() => carryOpen.current?.());
                  }}
                />
              )}
            </>
          )}
        </TitleMenu>
        <CarryOn projectId={recentProject} now={now} onOpen={onOpen} onCarryOn={onCarryOn} side={() => nav.current} onCount={setCarryCount} opener={carryOpen} />
      </TabTitle>
      <button type="button" className="lc-new l-focus" data-hint="new" aria-current={make.on ? "page" : undefined} title={newTip("code")} onClick={make.onClick}>
        <N.newSession size={18} />
        <span>{NEW_NAME.code}</span>
      </button>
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

          {/* No folders: every open session in one list as they last moved, each naming its project. */}
          {view === "folder" && groupBy === "none" && flat.length > 0 && (
            <section className="lc-sb-rows" data-flat aria-label="Sessions">
              {rows(flat)}
            </section>
          )}
          {/* By status: every open session under its heading (Needs you, Working, Done), live ones first, each naming its project. */}
          {view === "folder" &&
            groupBy === "status" &&
            bands.map(
              (b) =>
                drawn.push(`§${b.kind}`) > 0 && (
                  <section key={b.kind} className="lc-sb-rows" data-flat data-band={b.kind} aria-label={b.name}>
                    <h3 className="lc-sb-bh">{b.name}</h3>
                    {rows(b.list)}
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
          {view === "snoozed" && block("Snoozed", byBucket.snoozed, "snoozed")}
          {view === "settled" && block("Settled", byBucket.settled, "settled")}
          {view === "archive" && block(ARCHIVE_LIST, archivedList)}
          {empty && drawn.push("none") > 0 && empty}
          {/* What was brought in from other tools, last in the list however it is laid out, and not in a put-away place. */}
          {view === "folder" && <Imported now={now} current={current} open={importsOpen} onFold={() => foldProject(IMPORTED, importsOpen)} onOpen={(id) => (acted(), onOpen(id))} all={wholeProjects.has(IMPORTED)} onAll={(all) => (all ? wholeProjects.add(IMPORTED) : wholeProjects.delete(IMPORTED), (cut.current = !all), (folding.current = 0), setNow(Date.now()))} />}
        </div>
      </div>

      {/* Several rows picked: one action for them all, as their own rows' buttons would do it one by one. */}
      {bulkBar.mounted && (
        <div className="lc-sb-bulk" role="toolbar" aria-label={`${pickedThreads.length} sessions picked`} data-closing={bulkBar.closing || undefined} inert={bulkBar.closing} onTransitionEnd={bulkBar.onEnd}>
          {/* Let go of or acted on, it fades as it was, with the count it had. */}
          <Held hold={bulkBar.closing}>
          <span className="lc-sb-bulk-n">{pickedThreads.length} picked</span>
          <button type="button" className="lc-sb-a l-focus" aria-label="Settle them" title="Settle them" onClick={() => void bulk((n) => `Settled ${n}`, { done: true, unread: false, pinned: false })}>
            <I.settle size={16} />
          </button>
          <button
            type="button"
            className="lc-sb-a l-focus"
            aria-label="Snooze them for an hour"
            title="Snooze them for an hour"
            onClick={() => {
              const at = snoozeTimes()[0];
              void bulk((n) => `Snoozed ${n}`, { snoozedUntil: at.at, wake: null }, `Back at ${at.note}`);
            }}
          >
            <I.snooze size={16} />
          </button>
          <button type="button" className="lc-sb-a l-focus" aria-label="Archive them" title="Archive them" onClick={() => void bulk((n) => `Archived ${n}`, { archived: true })}>
            <I.box size={16} />
          </button>
          <Pop label="Move them to a group" side="top" align="center" triggerClass="lc-sb-a" trigger={<I.label size={16} />}>
            {(close) => (
              <div className="lc-sb-menu">
                <PanelHead>Group</PanelHead>
                {groups.map((g) => (
                  <Row key={g.id} title={g.name} icon={<I.label size={16} />} onPick={() => (close(), void bulk((n) => `Moved ${n}`, { group: g.id }, `To ${g.name}`))} />
                ))}
                {groups.length === 0 && <p className="lc-quiet lc-pop-note">No groups yet. Make one from a session's right-click menu.</p>}
                {pickedThreads.some((t) => t.group) && (
                  <>
                    <Sep />
                    <Row title="Out of their group" icon={<I.minus size={16} />} onPick={() => (close(), void bulk((n) => `Moved ${n}`, { group: null }, "Out of their groups"))} />
                  </>
                )}
              </div>
            )}
          </Pop>
          <span className="lc-grow" />
          <button type="button" className="lc-sb-a l-focus" aria-label="Let go of them" title="Let go of them (Esc)" onClick={clearPicked}>
            <I.close size={16} />
          </button>
          </Held>
        </div>
      )}

      {(() => {
        const t = card && card.el.isConnected ? threads.find((x) => x.id === card.id && !x.archived) : undefined;
        return t && createPortal(<SessionCard el={card!.el} side={nav.current} fading={Boolean(card!.fading)}>{cardBody(t)}</SessionCard>, document.body);
      })()}

      <ContextMenu at={projMenu} label={projMenu ? `Actions for ${projMenu.name}` : "A project"} onClose={() => setProjMenu(null)}>
        {(close) =>
          projMenu && (
            <>
              {/* Not on Designs or on sessions of no project, which have no folder to start one in. */}
              {projMenu.id && projMenu.id !== DESIGNS && <Row title="New session here" icon={<I.plus size={16} />} onPick={() => (close(), onNew(projMenu.id))} />}
              <Row title="Settle the project" note="Its finished sessions go to Settled" icon={<I.settle size={16} />} onPick={() => (close(), void settleProject(projMenu.id, projMenu.name))} />
            </>
          )
        }
      </ContextMenu>

      <ContextMenu at={menu} label={menu ? `Actions for ${menu.t.title}` : "Actions"} onClose={() => setMenu(null)}>
        {(close) =>
          menu && (
            <SessionMenu
              key={menu.t.id}
              t={menu.t}
              now={now}
              groups={groups}
              close={close}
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
    </nav>
  );

  /*
    The keyboard's home when the control it was on goes as the list is drawn again: a place's back row takes it from the list's
    menu or the foot's Settled and Add-ons rows, the list's menu button from that back row, and an answered card's session
    (SideCards.tsx takeAnswered) its own row, which stays where it stands, else the next row, else the card on top. Only while the
    keyboard was in the list and now has nowhere to be (the page itself): never taken from the message box or anything else
    that has it.
  */
  const focusNext = useRef<string | string[] | null>(null);
  /** The folder that row was just sent to by a key (keepRow), for where the row doesn't show. */
  const movedTo = useRef<string | null>(null);
  useEffect(() => {
    const side = nav.current;
    if (!side) return;
    const into = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      // A session's row in any shape (on a folder's line, or three lines grouped by status): its pick is .lc-sb-pick.
      movedTo.current = null;
      lastRow.current = t.classList.contains("lc-sb-pick") ? (t.closest<HTMLElement>(".lc-sb-row[data-row]")?.dataset.row ?? null) : null;
    };
    const out = (e: FocusEvent) => {
      const el = e.target as Node;
      if (side.contains(e.relatedTarget as Node | null)) return;
      if (e.relatedTarget) return void (lastRow.current = null);
      queueMicrotask(() => el.isConnected && document.activeElement === document.body && (lastRow.current = null));
    };
    side.addEventListener("focusin", into);
    side.addEventListener("focusout", out);
    return () => {
      side.removeEventListener("focusin", into);
      side.removeEventListener("focusout", out);
    };
  }, []);
  // As the list is drawn, before anything is told of a blur (`out`).
  useLayoutEffect(() => {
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
    if (side && gone && lastRow.current) (side.querySelector<HTMLElement>(`.lc-sb-row[data-row="${CSS.escape(lastRow.current)}"] .lc-sb-pick`) ?? (movedTo.current ? side.querySelector<HTMLElement>(`.lc-sb-fd[data-fd="${CSS.escape(movedTo.current)}"] .lc-sb-fd-b`) : null))?.focus({ preventScroll: true });
    const done = takeAnswered();
    if (!done || !side || !homeless()) return;
    if (done.el.isConnected) return done.el.focus();
    const rowOf = (id: string) => side.querySelector<HTMLElement>(`.lc-sb-row[data-row="${CSS.escape(id)}"] .lc-sb-pick`);
    (rowOf(done.threadId) ?? done.after.map(rowOf).find(Boolean) ?? side.querySelector<HTMLElement>(".lc-new"))?.focus();
  });

  // How a row is drawn is part of it: rows of another height are other places to look near.
  const drawnAs = `${rowLook.compact}|${rowLook.hid.join()}`;
  // The rows that wait on you, too: one's answers going as another's come leaves the list as tall as it was.
  const layout = `${drawn.join("\n")}\n?${threads.filter((t) => t.status === "waiting" || askFor.has(t.id)).map((t) => t.id).join()}`;
  /*
    The list moves rather than jumps (glide.ts): a row that changes place (it starts or stops working, a session is new or gone,
    a folder over it folds) glides from where it was, and so do the folders' labels, the status headings and Show N more, so a
    folder never comes apart from its rows. A row that is new fades in, and one you just settled, put away or snoozed fades out
    where it stood. A folder that opens fades its rows in once what stood there has moved on; folded, they go at once and the
    rest closes up, or fade when nothing stands under them. Not when the view changes, which is another list, and not with Reduce motion.
  */
  const glider = useRef<ReturnType<typeof makeGlider> | null>(null);
  glider.current ??= makeGlider();
  /** A fold was pressed (a folder, a session's forks, Show N more), and the next draw is its answer: how long its new rows wait for what stood there to move on. */
  const folding = useRef<number | null>(null);
  /** The next draw is Imported's Show fewer: hundreds of rows go and the list is pulled up by thousands of pixels, so what is left is simply there. Gliding, it came from far off and the list stood empty meanwhile. */
  const cut = useRef(false);
  const follow = useRef(() => {});
  follow.current = () => {
    const inner = scroller.current?.firstElementChild as HTMLElement | null;
    const fold = folding.current;
    folding.current = null;
    const still = cut.current;
    cut.current = false;
    return void glider.current!.pass(inner, {
      pick: "[data-row], [data-imported], .lc-sb-fd-h, .lc-sb-bh, .lc-sb-more, .lc-sb-hint, .lc-sb-newg, .lc-sb-none",
      key: placeKey,
      view: `${view}|${drawnAs}`,
      scroller: scroller.current,
      // The edge being dragged: every name is cut again under the pointer, and nothing glides for that.
      still: still || Boolean(inner?.closest(".lc-app[data-sizing]")),
      came: fold !== null ? { most: Infinity, wait: fold } : {},
      went: fold !== null ? { most: Infinity, alone: true } : Date.now() - actedAt.current < HOLD_MS ? {} : false,
    });
  };
  useLayoutEffect(() => {
    const inner = scroller.current?.firstElementChild as HTMLElement | null;
    if (!inner) return;
    follow.current();
    rowsNow.current = [...inner.querySelectorAll<HTMLElement>("[data-row]")];
    lookNear();
    for (const id of anew) times.current.set(id, (times.current.get(id) ?? 0) + 1);
    // What is on screen now, top to bottom, and the heading each row is under: the order a hold keeps (above).
    const bands = new Map<string, StatusKind>();
    for (const sec of inner.querySelectorAll<HTMLElement>("[data-band]")) for (const el of sec.querySelectorAll<HTMLElement>("[data-row]")) bands.set(el.dataset.row ?? "", sec.dataset.band as StatusKind);
    shown.current = { rows: rowsNow.current.map((el) => el.dataset.row ?? ""), folders: [...inner.querySelectorAll<HTMLElement>("[data-fd]")].map((el) => el.dataset.fd ?? ""), bands };
  }, [layout, view, drawnAs]);
  useLayoutEffect(() => () => glider.current!.forget(), []);
  /** A folder opened or shut: what stands under it moves over for its rows, or up after them. The choice sticks (side-folders.ts flipFolder). */
  const foldProject = (id: string, shown: boolean) => {
    // With no folder under it there is nothing to wait for.
    folding.current = nav.current?.querySelector(`.lc-sb-fd[data-fd="${CSS.escape(id)}"] + *`) ? FOLD_WAIT : 0;
    // If the label is drawn anew, the keyboard goes back to it (only while it had nowhere else to be: focusNext).
    focusNext.current = `.lc-sb-fd[data-fd="${CSS.escape(id)}"] > .lc-sb-fd-h > .lc-sb-fd-b`;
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
    menuAt: (t, x, y, under, row) => setMenu({ t, x, y, under, row }),
    togglePick,
    pickRun,
    clearPicked,
    open: (id) => (acted(), onOpen(id)),
    keys: rowKeys,
    rename: setRenaming,
    toggleForks: (id) => {
      folding.current = FOLD_WAIT;
      toggleForks(id);
    },
  };
  return out;
}

/** Regenerate titles in View, with how many names say little at its end: asked for as the menu opens, not while the list only stands there. */
function TitlesRow({ close }: { close: () => void }) {
  const unclear = useUnclearTitles();
  return (
    <SubMenu title="Regenerate titles" icon={<I.refresh size={16} />} value={unclear ? String(unclear) : undefined} label="Regenerate titles">
      {() => <RegenerateTitles close={close} />}
    </SubMenu>
  );
}

/** How long the list holds its order after you act on a row, so the row you pressed doesn't leave from under the pointer. */
const HOLD_MS = 2000;
/** Grouped by status, its headings in their order (statusKind), and the rest under a plain word. No counts. */
const BANDS: readonly { kind: StatusKind; name: string }[] = [
  { kind: "needs", name: "Needs you" },
  { kind: "working", name: "Working" },
  { kind: "done", name: "Done" },
];
/** How long the rows of a fold that opens wait, so the labels passing over their place have cleared it. */
const FOLD_WAIT = 120;
/** What a part of the list is to the glide, for as long as it is the same thing: a session's row, a folder's label or its Show N more, a status heading, a line of words. */
function placeKey(el: HTMLElement) {
  if (el.dataset.row !== undefined) return `row:${el.dataset.row}`;
  if (el.dataset.imported !== undefined) return `in:${el.dataset.imported}`;
  const part = el.classList.contains("lc-sb-bh") ? "band" : el.classList.contains("lc-sb-more") ? "more" : el.classList.contains("lc-sb-hint") ? "hint" : el.classList.contains("lc-sb-newg") ? "name" : el.classList.contains("lc-sb-none") ? "none" : "fd";
  return `${part}:${el.closest<HTMLElement>("[data-band]")?.dataset.band ?? el.closest<HTMLElement>("[data-fd]")?.dataset.fd ?? ""}`;
}

/*
  A session's ··· and right-click menu (board RowMenu, SPEC rule 9, 2026-11-25), one line a row as every menu's:
  Pin (P), Mark unread, Settle (D), Snooze until ›, Group › (its value the group it is in), Move to project ›, Allowed here › while there is something (Allowed.tsx); a rule; Split right, Split down,
  Rename (F2), Regenerate title, Edit icon ›, Export as Markdown; a rule; Stop it, in red and only while it works (the message box's own stop,
  row-menu.ts stopShows), and Archive. Snooze until and Group open to their side (ui.tsx SubMenu), the keyboard
  on their first row, and ← or Escape back on the row that opened them.
  A row's states keep their rows: a settled one's Bring it back in Settle's place, Wake it now with the snooze
  times, Take it out of its group with the groups, and an archived one's Bring it back in Archive's. S still
  snoozes for an hour from the row itself (rowKeys); the hour's row says so.
*/
function SessionMenu({ t, now, groups, close, act, wake, moveTo, newGroup, rename, archive, unarchive }: {
  t: Thread;
  now: number;
  groups: { id: string; name: string }[];
  close: () => void;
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
  const day = (d: Date) => d.toLocaleDateString(locale("en-GB"), { weekday: "short" });
  return (
    <div className="lc-sb-menu">
      {!t.archived && (
        <>
          <Row title={t.pinned ? "Unpin" : "Pin"} icon={<I.pin size={14} />} end="P" onPick={() => (close(), void act(t, "pin"))} />
          <Row title={unreadRow(t).title} icon={<I.dot size={14} />} onPick={() => (close(), void act(t, "unread"))} />
          <Row title={settled ? "Bring it back" : "Settle"} note={settled ? "Back to its project" : "Out of the way until it's busy again"} icon={settled ? <I.undo size={14} /> : <I.settle size={14} />} end="D" onPick={() => (close(), void act(t, "settle"))} />
          <SubMenu title="Snooze until" icon={<I.snooze size={14} />} label="Snooze until">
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
          <SubMenu title="Group" icon={<I.label size={14} />} value={groupValue(t, groups) ?? "None"} label="Group">
            {() => (
              <div className="lc-sb-menu">
                {groups.map((g) => (
                  <Row key={g.id} title={g.name} icon={<I.label size={14} />} on={t.group === g.id} onPick={() => (close(), void moveTo(t, t.group === g.id ? null : g.id))} />
                ))}
                {groups.length > 0 && <Sep />}
                <Row title="New group" icon={<I.plus size={14} />} onPick={() => (close(), newGroup())} />
                {t.group && <Row title="Take it out of its group" icon={<I.minus size={14} />} onPick={() => (close(), void moveTo(t, null))} />}
              </div>
            )}
          </SubMenu>
          <MoveToProject t={t} close={close} />
          <TripRows t={t} close={close} />
          <AllowedHere thread={t} close={close} />
          <Sep />
        </>
      )}
      {/* Next to or under the session on screen, or with room asked for one when it is the one there (beside.ts). */}
      {!t.archived && <Row title="Split right" icon={<I.split size={14} />} onPick={() => (close(), splitSession(t.id, "right"))} />}
      {!t.archived && <Row title="Split down" icon={<I.splitDown size={14} />} onPick={() => (close(), splitSession(t.id, "down"))} />}
      <Row title="Rename" icon={<I.edit size={14} />} end="F2" onPick={() => (close(), rename())} />
      <RetitleRow t={t} close={close} size={14} />
      <SubMenu title="Edit icon" icon={<I.smile size={14} />} label="Edit icon">
        {() => <EditIconMenu thread={t} close={close} />}
      </SubMenu>
      <Row title="Export as Markdown" note="Asks, plans, answers and diffs, saved in Downloads" icon={<I.download size={14} />} onPick={() => (close(), exportSession(t.id))} />
      <Sep />
      {stopShows(t) && <Row title="Stop it" icon={<I.stopped size={14} />} red onPick={() => (close(), void rpc("thread.stop", { id: t.id }).catch((e: Error) => toast.error(e.message)))} />}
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
  A session's row (SideCards.tsx LineRow): its title and when it last moved, then its sign (its state's, or the face of the bot that is
  on it), what is happening or the computer it rests on (side-folders.ts rowLine), and the logo of whose model works on it. How it
  ended, the files it left and its branch are on the card a resting pointer brings. Another computer it runs on comes first of its
  last words, since a press there acts on that computer. A question is amber until you open the session, grey after and while you look at it (seenAsk).
  What asks for one press can be answered under its words (CardLive).
  Its own memoised part: a session's news redraws its row alone, never the list; what it does is
  reached through `ctl`, which the list keeps current, so the row takes no new callbacks.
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
type RowProps = {
  t: Thread;
  shelf: Bucket;
  /** Its project's name, when no folder over the row says it (no folders, by status, the put-away places), and that project's id, for its colour. */
  where?: string;
  whereId?: string;
  /** When it last moved, or began while the list is sorted by that. */
  ago: string;
  now: number;
  run?: RoutineRun;
  /** Agents it sent at work now. */
  working: number;
  /** It runs as a pair, so one of those agents is its sidekick. */
  pair: boolean;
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
  /** Compact or not, and what stands on a row. */
  look: RowLook;
  /** Drawn anew where it went (near-rows.ts drawnAnew): it was in the list all along. */
  again: boolean;
  /** Which rows are near the view, told to each alone. */
  near: NearRows;
  ctl: MutableRefObject<RowCtl>;
};
/** Whether this row is near the view. It hears of it before the change is painted, so no row is ever seen without its parts. */
function useNear(near: NearRows, id: string) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => near.on(id, redraw), [near, id]);
  return near.is(id);
}
const SessionRow = memo(function SessionRow({ t, shelf, where, whereId, ago, now, run, working, pair, current, renaming, picked, picking, described, menuOpen, looking, appAsk, forks, forksOpen, look, again, near, ctl }: RowProps) {
  // What asks can be answered under its words, which makes its row taller: it is whole wherever it is, so the rows under it never jump as it comes near.
  const far = !useNear(near, t.id) && !renaming && !menuOpen && !appAsk && t.status !== "waiting";
  // Pinned is where it's kept, not how it stands: one that waits on you shows it, as the Dock counts it.
  const bucket = standing(t, shelf, now);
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
      <SessionName id={t.id}>{t.title || "New session"}</SessionName>
    );
  // A pair's sidekick is part of it: the agents besides it are counted.
  const agentsNow = Math.max(0, working - (pair ? 1 : 0));
  // A mirror whose computer sleeps isn't working, whatever it last said (session-state.ts asleepNow): its row rests as it is grouped, under Done.
  const busy = !t.archived && !asleepNow(t) && (t.status === "running" || run?.status === "running" || (working > 0 && !asksYou(t)));
  // A question you've opened and left: no mark and grey words, as any second line (seenAsk, markStateOf's "seen"). It still waits, in Needs you.
  const seenQ = seenAsk(t, looking);
  // The mark: finished while you were elsewhere is fresh until you open it, and its pull request shows once nothing else is news.
  const mark = markStateOf(t, { busy, looking });
  // Work a group chat asked for says where it came from, "From Release 0.5", unless its words say something you need to see.
  const fromGroup = useEngine((s) => (!far && t.work?.groupId ? fromWords(groupById(s.botGroups, t.work.groupId)) : undefined));
  const said = fromGroupSaid(rowWords(t, { busy, agents: agentsNow, seenQ, snoozed: bucket === "snoozed", now }), fromGroup);
  // Work a bot does is said of the bot, and its face is the row's sign while it is on it. A group's helper is a plain session on its lead's model, never the lead's own.
  const worker = useEngine((s) => (!far && t.work && !t.work.helper ? botById(s.bots, t.work.botId) : undefined));
  const elsewhere = useEngine((s) => (t.remote ? remoteIn(s, t) : undefined));
  const rests = useEngine((s) => hereIs(s, window.__LINER__?.machine).name);
  const onServer = useEngine((s) => hereIs(s).onServer);
  // One that is on a server of yours says where and how it stands there; one whose changes wait beside yours, that it waits for you.
  const trip = useEngine((s) => tripOf(s.trips, t.id));
  const away = useEngine((s) => awayWords(t, trip, trip ? s.serverLinks[trip.serverId]?.state === "connected" : false, os.here));
  const line = rowLine(t, said, { busy, mark, here: rests, onServer, away: away && t.lives ? `${t.lives.name} \u00b7 ${away}` : undefined, beside: waitsBeside(trip) ? trip!.server : undefined, bot: worker?.name, elsewhere, project: where, ask: appAsk && appAskWords(appAsk.appName, appAsk.tool), snoozed: bucket === "snoozed" });
  const stands = cardState(t, said, { busy });
  const model = useEngine((s) => threadModel(t, s.agents, s.providers));
  // Something to answer here: it asks you, seen or not, or an app does for it.
  const asksNow = Boolean(appAsk) || (!busy && !t.archived && waitsOnYou(t, now) && t.status === "waiting");
  const onIt = worker && !appAsk && (busy || (t.turns === 0 && !t.archived));
  // Where it is, how it stands or the bot on it: by its words, but for the blue dot, which stands before its title (LineRow).
  const resting = !onIt && saysWhere(line.sign);
  const sign = onIt ? (
    <span className="lc-sb-who" role="img" aria-label={`${worker.name} is on it`} title={`${worker.name} is on it`}>
      <BotFace face={worker.face} who={worker.id} state={busy ? "working" : "awake"} size={16} />
    </span>
  ) : (
    <SideSign state={line.sign} label={line.sign === mark ? markLabelOf(t, mark) : undefined} size={14} />
  );
  // In the time's place while you point at it or the keyboard is on it: only the ··· that opens the row's menu (the right-click's), hung under it.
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
  // Whether its words are drawn: a compact list has none but on a row that asks.
  const worded = asksNow || (shows(look, "doing") && !look.compact);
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
    // How it stands is on the card that comes with the pointer or the keyboard; until then a screen reader has it from the row.
    // A list that shows no words has them said here too.
    "aria-description": !far && stands === line.text && worded ? undefined : stands,
    onFocus: (e) => byKeys() && ctl.current.pointAt(t.id, e.currentTarget.closest<HTMLElement>("[data-row]") ?? e.currentTarget),
    onBlur: () => ctl.current.leaveRow(),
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
  // In the list already, so answers it comes to offer are news (CardLive).
  const wasHere = useRef(again);
  useEffect(() => void (wasHere.current = true), []);
  const tiles = useProjectLook();
  const forksButton = forks !== undefined && (
    <button type="button" className="lc-sb-forks l-focus" aria-expanded={forksOpen} aria-label={`${plural(forks, "fork")} of ${t.title}`} title={forksOpen ? "Fold its forks" : "Show its forks"} onClick={() => ctl.current.toggleForks(t.id)}>
      <I.chevR size={12} />
      <I.fork size={12} />
      {forks}
    </button>
  );
  return (
    <LineRow
      className="lc-sb-row"
      {...root}
      data-forks={forks !== undefined ? "" : undefined}
      current={current}
      project={where === undefined ? undefined : { name: where, mark: tiles === "none" ? undefined : <ProjectTile id={whereId ?? (t.design ? "own" : undefined)} name={where} />, tint: !whereId && t.design ? DESIGNS_TINT : tintOf(whereId, where) }}
      icon={drawnIcon(t.icon) && <SessionIcon thread={t} />}
      title={title}
      look={look}
      // With no folders the pinned lead whenever they moved, so each says it is one.
      pinned={where !== undefined && t.pinned}
      ago={ago}
      words={line.text}
      tone={line.tone}
      state={resting ? undefined : sign}
      dot={!onIt && isDot(line.sign)}
      sign={resting ? sign : undefined}
      by={<MakerMark model={model} />}
      third={asksNow ? <CardLive t={t} appAsk={appAsk} title={t.title || "New session"} arrives={wasHere.current} /> : undefined}
      acts={renaming ? undefined : acts}
      pick={pick}
      far={far}
    >
      {forksButton}
    </LineRow>
  );
});

/** The logo of the app that started a session through Liner MCP (app-logos.ts), or a terminal's or a cube's mark for one without (as Settings and the ask card draw it). */
function AppLogo({ kind, name }: { kind: NonNullable<Thread["startedBy"]>["kind"]; name: string }) {
  const src = APP_LOGO[kind];
  if (src) return <img className="lc-sb-applogo" src={src} alt="" title={`Started by ${name}`} draggable={false} />;
  return <span className="lc-sb-applogo" data-none title={`Started by ${name}`}>{kind === "terminal" ? <I.terminal size={12} /> : <I.cube size={12} />}</span>;
}

/** The computer a session mirrored here runs on, by its name, else its project's, which is named for that computer. */
const remoteIn = (s: ReturnType<typeof getState>, t: Thread) => s.computers.find((c) => c.id === t.remote!.computerId)?.name ?? s.projects.find((p) => p.id === t.projectId)?.name ?? "Another computer";

/** Who's on a session (a pair as one: "Opus 5.5 + Sol"), and the model its lead runs on. */
function onIt(t: Thread, agents: AgentProfile[], providers: ProviderInfo[]) {
  const a = agentOf(t.agent, agents, providers);
  // A thread's own model stands in for its agent's.
  const ref = t.model ?? a.model;
  const pair = pairOf(t, agents, providers);
  return { who: pair?.name ?? a.name, ref, pair };
}

/** "just now", "4 min ago", "2 hours ago", "yesterday". */
const agoLong = (at: number, now: number) => {
  const m = Math.floor((now - at) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : since(at, now);
};

const CARD_ID = "lc-sb-card";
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
    // No room beside the sidebar: better none than one over the row, or one narrower than every other pop-up (app.css, .lc-sbc).
    card.style.visibility = room < POP_W ? "hidden" : "";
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
