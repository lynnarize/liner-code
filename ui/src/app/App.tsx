/*
  Liner Code. The window is one ground: the rail and the list beside it (Rail.tsx, Sidebar.tsx), and Home, a session or Usage
  on their sheet, with nothing drawn between them. ⌘K reaches everything; the shell's menu bar sends the same commands.
*/
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import type { AgentProfile, BotGroup, PanelPlace, RoutineRun, SessionMode, Thread } from "@contracts";
import { botsShown, CREATE_ADDON_ASK, GROUPS_ON, isOwnProject, mainBot, ROUTINES_ON } from "@contracts";
import { Search, sessionRow, type SearchItem } from "./Search";
import { ImportAsk } from "./ImportCard";
import { PatchNotes } from "./PatchNotes";
import { askImport } from "./imported-store";
import { sessionFor } from "./search-rules.ts";
import { Toaster, toast } from "@liner/components/toast/toast";
import { Tips } from "./Tips";
import { WordsMenu } from "./WordsMenu";
import { Boundary } from "./Boundary";
import { Backdrop, Scene } from "./Backdrop";
import { bridge, onCommand } from "./bridge";
import { ARM, BLUE, CREASE, FAR } from "./bend-fold.ts";
import { useKeyBindings, useWindowStart } from "./window-start";
import { getState, GO_PLACE, onNotify, onStream, rpc, useEngine } from "./engine";
import { useLoadWatch } from "./LoadWatch";
import { Home } from "./Home";
import { I } from "./icons";
import { Late } from "./Late";
import { ACCESS_LEVELS, agentOf } from "./model";
import { SideRail } from "./SideRail";
import { Session, showAppTab, showBelow } from "./Session";
import { entering } from "./look";
import { listsMove } from "./list-move";
import { copyText, saidCopied, usePresence, useSteady } from "./ui";
import { MOTION } from "./motion";
import { needsYou, Sidebar } from "./Sidebar";
import { early, lazyAgain } from "./early";
// The builder brings Liner's workflow canvas; it loads when you first edit a routine.
const RoutineBuilder = lazyAgain(() => import("./RoutineBuilder").then((m) => m.RoutineBuilder));
// Settings, Usage and the Library load once the app has started and is idle (App, below): early.ts.
const SettingsScreen = early(() => import("./Settings").then((m) => m.Settings));
const UsageScreen = early(() => import("./Usage").then((m) => m.Usage));
const LibraryScreen = early(() => import("./LibraryPage").then((m) => m.LibraryPage));
const Settings = SettingsScreen.View;
// The agent dialog opens now and then: it loads at idle too, never with launch. Add-ons come with the Library, whose half they are.
const AgentScreen = early(() => import("./AgentDialog").then((m) => m.AgentDialog));
const AgentDialog = AgentScreen.View;
// The Add-ons page shows Settings › Add-ons' own list.
const Setup = lazyAgain(() => import("./Setup").then((m) => m.Setup));
const Usage = UsageScreen.View;
const LibraryPage = LibraryScreen.View;
const RoutinesPage = lazyAgain(() => import("./Routines").then((m) => m.RoutinesPage));
const Compare = lazyAgain(() => import("./Compare").then((m) => m.Compare));
// Inbox, from the rail's foot: never with launch, fetched at idle with Settings (below), so the first open doesn't wait on it.
const InboxScreen = early(() => import("./Inbox").then((m) => m.Inbox));
const Inbox = InboxScreen.View;
import { keepDock, keptDock, SURFACES, type SurfaceId, type Tab } from "./Surfaces";
import { openTab } from "./dock";
import { openSurface } from "./TopBar";
import { revealFile } from "./reveal";
import { foldList, showList } from "./session-list.ts";
import { notesWait, saveNotes } from "./DetailsParts";
import { addFive } from "./session-pop";
import { askPicker } from "./pr-pick";
import { AppPage } from "./Addon";
import { AppModelHost } from "./AppModel";
import { startAgentBrowser } from "./agentBrowser";
import { settledWords } from "./snooze";
import { startDesigns } from "./Design";
import { startPace } from "./pace";
import { HiddenBrowsers } from "./Browser";
import { is, matches, MENU_COMMANDS, pressed, shortcutOf } from "./keymap";
import { currentTab, faceKept, getFace, getPlace, HOME_TAB, openTab as openDesignTab, setFace, setPlace, showTab, tabKey, toggleFace, useFace, usePlaceNow, useTabs, type Face } from "./face";
import { askingChats, nextNeeding, placeNews, placeOfPage, trayOf, type RailPlace } from "./rail-rules.ts";
import { botsMenu } from "./bots-menu";
import { countNeedsYou } from "./inbox-list.ts";
import { hintKeys } from "./Rail";
import { openLibrary } from "./design/library-nav";
import { designOnScreen, keptOnFaceChange, shownSessions } from "./face-pages";
import { besideSideOf, closeHalf, keptSplit, putBeside, splitPage, wayOf, type SplitPage, type SplitWay } from "./beside";
import { HalfHead, HalfPick, Halves } from "./Halves";
import { SPLIT_EVENT, splitSession } from "./split";
import { keptRead, keptWrite, textRead, wordRead, wordWrite } from "./kept.ts";
// Liner Design's face: its tabs, Design Home and the canvas load the first time its place in the rail is pressed.
const DesignScreen = early(() => import("./design/Shell").then((m) => m.DesignShell));
const DesignShell = DesignScreen.View;
// Its sidebar body, your designs (the design's own lean, pages and layers are on the sheet, in the face), loads with it, never for someone who stays in Code.
const DesignList = early(() => import("./design/Drawer").then((m) => m.DesignDrawer));
const DesignDrawer = DesignList.View;
/** Liner Design's session helpers, loaded only when the Design face is (or is about to be) up. */
const designSession = () => import("./design/session");
// Its first-open sheet, over whichever of the two shows.
// Liner Security's face and its sidebar body: loaded the first time the window shows Security, never for someone who doesn't.
const SecurityScreen = early(() => import("./security/Shell").then((m) => m.SecurityShell));
const SecurityShell = SecurityScreen.View;
const SecurityList = early(() => import("./security/Side").then((m) => m.SecuritySide));
const SecuritySide = SecurityList.View;
// The scans of pull requests and issues running in the background, bottom right, on every face.
const ScanDock = lazyAgain(() => import("./security/ScanDock").then((m) => m.ScanDock));
// An app outside Liner Code asking first, or signing in (Liner MCP), bottom right above the scans, on every face.
const AppAsk = lazyAgain(() => import("./AppAsk").then((m) => m.AppAsk));
const DesignIntro = lazyAgain(() => import("./design/Intro").then((m) => m.DesignIntro));
import { tr } from "./lang.ts";
import * as os from "./os";
import { watchJumpHints } from "./jump-hints";
import { hasSurface, thereOf } from "./remote-panel";
import { inYourList, markUnread, stopShows, unreadRow } from "./row-menu";
import { anyModal, butList, butPages, MODAL } from "./menu-keys";
import { toastRight } from "./toast-place";
import { DeleteSession } from "./DeleteSession";
import { BotFace } from "./bots/Face";
import { liveBots } from "./bots/words";
import { liveGroups } from "./bots/groups";
import { togglePauseAll, usePauseMenu } from "./bots/pause-all";
import { leaveBotSettings } from "./bots/settings/over-window";
import { watchHere } from "./bots/away-time";
import { askTitle } from "./bots/apps/tool-title";
import { pageToKeep } from "./bots/always-words";
import { Opening } from "./bots/Opening";
import { keepPage } from "./bots/server-frames";
import { PLACES_EVENT } from "./bots/places-nav";
import { moveGoes } from "./bots/server-words";
import { openEnvPage } from "./EnvModel";
import { InstaboxLate } from "./settings/InstaboxParts";
import { bringsItself, broughtItself, hasBots } from "./bots/bring-rules";
import { BRING_EVENT, IMPORT_EVENT } from "./bots/import-nav";
import { botRows, ofRow, readShow, rowOf, thereOnly, whereLives, type Show } from "./bots/server-page";
import { useServerBots, useThere } from "./bots/server-bots";
// A bot's chat and New bot are fetched at idle where bots show, never for someone who has them off.
const BotChatScreen = early(() => import("./bots/BotChat").then((m) => m.BotChat));
const BotChat = BotChatScreen.View;
const BotWaits = lazyAgain(() => import("./bots/BotChat").then((m) => m.BotWaits));
const GroupChat = lazyAgain(() => import("./bots/GroupChat").then((m) => m.GroupChat));
const GroupWaits = lazyAgain(() => import("./bots/GroupChat").then((m) => m.GroupWaits));
const MainSetup = lazyAgain(() => import("./bots/MainSetup").then((m) => m.MainSetup));
const NewBotScreen = early(() => import("./bots/NewBot").then((m) => m.NewBot));
const NewBot = NewBotScreen.View;
// Your server's parts load when a bot that lives on one opens, or Where bots live does.
const ServerPageScreen = early(() => import("./bots/ServerPage").then((m) => m.ServerPage));
const ServerPage = ServerPageScreen.View;
const MoveHost = lazyAgain(() => import("./bots/MoveBot").then((m) => m.MoveHost));
const KeepHost = lazyAgain(() => import("./bots/KeepOn").then((m) => m.KeepHost));
const ImportBots = lazyAgain(() => import("./bots/ImportBots").then((m) => m.ImportBots));
const BringBots = lazyAgain(() => import("./bots/BringBots").then((m) => m.BringBots));
const BotPlaces = lazyAgain(() => import("./bots/BotPlaces").then((m) => m.BotPlaces));
const InstaboxDialog = lazyAgain(() => import("./settings/Instabox").then((m) => m.InstaboxDialog));

/** How long after you left the Bots list a server's page stays loaded, so going back and forth never waits for it. */
const KEPT_AFTER_MS = 10 * 60_000;
/** How long after a press in Design's or Security's list the page it asks for may still take you to that face: opening a design reads its files first. */
const PRESS_MS = 4000;

/** How long a session opened before the window has heard of it is waited for. */
const COMING_MS = 1500;

/** ⌘K's row that asks before a session is deleted for good: it opens the small dialog every Delete asks in (DeleteSession.tsx). */
const DELETE_ASK = "Delete this session";

type View = { kind: "home"; projectId?: string; mode?: SessionMode; prompt?: { text: string; at: number }; /** The Bots +'s New group chat, when it was asked: With bots, the Helper on. */ group?: number } | SplitPage | /** `part`: its Add-ons half; unset, what your agents made. */ { kind: "library"; part?: "addons"; at?: number } | { kind: "usage" } | { kind: "routines" } | { kind: "routine"; id?: string; projectId?: string; back?: View } | { kind: "compare"; id: string } | { kind: "app"; id: string; back?: View } | { kind: "inbox"; pick?: string; tab?: "pr" | "issue" } | /** `at`: the server it was asked for on, and `page` what of that server shows in its chat's place (bots/server-page.ts). */ { kind: "bot"; id: string; at?: string; page?: Show["page"] } | /** Your first bot, before there is one (bots/MainSetup.tsx). */ { kind: "firstbot" } | { kind: "group"; id: string };

const NO_GROUPS: BotGroup[] = [];

/** The same place: the same kind of screen, and the same session, app or comparison on it. */
const samePlace = (a: View, b: View) => a.kind === b.kind && ("id" in a ? a.id : undefined) === ("id" in b ? b.id : undefined) && pageKey(a) === pageKey(b);
/** What of a server shows in a bot's place, its chat or a session it runs there, as one word to compare. */
const pageKey = (v: View) => (v.kind === "bot" && v.page ? JSON.stringify(v.page) : "");
/** A place as Back and Forward keep it: Home without the mode and words it opened with (Create add-on's), so going back doesn't start that again. */
const trailed = (v: View): View => (v.kind === "home" ? { kind: "home", projectId: v.projectId } : { ...v });

/** A kept place is trusted only for its outer kind, the words the View type names: a corrupted value starts at Home instead of passing its cast into the code. */
const VIEW_KINDS = ["home", "session", "library", "usage", "routines", "routine", "compare", "app", "inbox", "bot", "firstbot", "group"];
/**
  Pull requests and Issues became one Inbox (2026-12-11): a place kept from before opens Inbox on that kind, the pull request it
  showed picked. The board of sessions that stood where the Library is went on 2026-12-15: a place kept from it opens Home.
*/
const OLD_KINDS = ["prs", "issues", "wall", "addons"];
const isView = (v: unknown): v is View => {
  const kind = typeof v === "object" && v !== null ? (v as { kind?: unknown }).kind : undefined;
  return typeof kind === "string" && (VIEW_KINDS.includes(kind) || OLD_KINDS.includes(kind));
};
const inboxOf = (v: View): View => {
  const old = v as unknown as { kind: string; pick?: unknown };
  if (old.kind === "prs") return { kind: "inbox", tab: "pr", ...(typeof old.pick === "string" && old.pick ? { pick: `pr:${old.pick}` } : {}) };
  if (old.kind === "issues") return { kind: "inbox", tab: "issue" };
  if (old.kind === "wall") return { kind: "home" };
  // Add-ons had a page of its own until 2026-12-23: it is the Library's second half now.
  if (old.kind === "addons") return { kind: "library", part: "addons" };
  // A group chat's page, kept from when they were on: they are switched off now.
  if (old.kind === "group" && !GROUPS_ON) return { kind: "home" };
  if (v.kind === "session") return keptSplit(v);
  return v;
};
const readView = (): View => inboxOf(keptRead<View>(sessionStorage, "lc:view", { kind: "home" }, isView));

/*
  F6 and ⇧F6 move between the window's areas:
  the sidebar, the thread, the composer and the panel, skipping any that's hidden or absent, and
  back to where you last were in each. A dialog that's open (⌘K) keeps the keyboard. Beside another
  session, the thread, the composer and the panel are the side you're in (`side`).
*/
const AREAS: { root: string; first: string[] }[] = [
  { root: ".lc-side:not([inert])", first: [".lc-sb-row[aria-current='page'] .lc-sb-pick", ".lc-list [aria-current='page']", ".lc-list .lc-sb-stop", ".lc-rail-b[aria-current]", "button"] },
  { root: ".lc-thread .lc-scroll", first: [] },
  { root: ".lc-composer", first: ["textarea"] },
  { root: ".lc-half-pick", first: ["button"] },
  { root: ".lc-panel", first: [".lc-surface:not([hidden]) textarea", ".lc-surface:not([hidden]) :is(input, select, button, [tabindex='0'])", "[role='tab'][aria-selected='true']"] },
  { root: ".ld-cv", first: ["[tabindex='0']", "button"] },
  { root: ".ld-dock", first: ["textarea", "button"] },
  { root: ".ls-scroll", first: ["button", "input", "a"] },
  { root: ".lf-x", first: ["button", "input", "textarea"] },
  // A bot's settings, over its chat, whose own areas are out of reach under them.
  { root: ".lc-bsp:not([data-closing])", first: ["[role='tab'][aria-selected='true']", "button"] },
];
const lastIn = new Map<number, HTMLElement>();
const shows = (el: Element | null | undefined): el is HTMLElement => el instanceof HTMLElement && el.isConnected && el.checkVisibility();
const focusable = (el: Element | null | undefined): el is HTMLElement => shows(el) && el.tabIndex >= 0 && !el.matches(":disabled, [aria-disabled='true']") && !el.closest("[inert]");
const hasOpenModal = () => anyModal(butPages(document.querySelectorAll(MODAL)));
/** The same but for a place's list open over the page, whose own keys work in it: its rows', and these commands'. */
const heldOverList = () => anyModal(butList(document.querySelectorAll(MODAL)));
const LIST_KEYS = ["new", "sidebar"];
const areaOf = (el: Element | null) => {
  if (!el) return -1;
  let best = -1;
  let bestEl: Element | null = null;
  for (let i = 0; i < AREAS.length; i++) {
    const m = el.closest(AREAS[i].root);
    if (m && (!bestEl || bestEl.contains(m))) {
      best = i;
      bestEl = m;
    }
  }
  return best;
};
function moveFocus(step: 1 | -1, side: ParentNode = document) {
  if (hasOpenModal()) return;
  const here = areaOf(document.activeElement);
  const from = here >= 0 ? here : step > 0 ? -1 : AREAS.length;
  for (let n = 1; n <= AREAS.length; n++) {
    const i = (from + step * n + AREAS.length * 2) % AREAS.length;
    const root = (i === 0 ? document : side).querySelector(AREAS[i].root);
    if (!shows(root) || root.closest("[inert]")) continue;
    const kept = lastIn.get(i);
    const target = (focusable(kept) && root.contains(kept) && areaOf(kept) === i ? kept : undefined) ?? AREAS[i].first.map((q) => [...root.querySelectorAll(q)].find((el): el is HTMLElement => focusable(el) && areaOf(el) === i)).find(Boolean) ?? root;
    // The thread's scroller takes the keyboard too, so the arrows and Page Down read it.
    if (target === root && !root.hasAttribute("tabindex")) root.tabIndex = -1;
    target.focus({ preventScroll: target === root });
    return;
  }
}

/** The very first launch ever, as the page's head worked it out before anything here wrote a key (ui/index.html): read once, and taken off as soon as this page draws the cover itself. */
const FIRST = typeof document !== "undefined" && document.documentElement.hasAttribute("data-first");

/**
  The name while the engine starts, with the app's mark under it where a line of words used to say
  so: Bend (bend-fold.ts), its far arm breathing while it waits. The label is still there for a screen
  reader. `still`: it's already in focus, so it doesn't come in again. `cover`: the first-time setup's
  gradient alone, which its opening then brings the mark in on, so no other mark shows before it.
*/
function Boot({ label, still, cover }: { label: string; still?: boolean; cover?: boolean }) {
  if (cover) return <div className="lc-boot" data-cover data-drag role="status" aria-label={label} />;
  return (
    <div className="lc-boot" data-drag role="status" aria-label={label}>
      <span className="lc-boot-wm" data-still={still || undefined} aria-hidden>
        Liner Code
      </span>
      <svg className="lc-boot-mark" data-still={still || undefined} viewBox="0 0 128 128" aria-hidden>
        <path className="lc-boot-far" d={FAR} fill={BLUE.back} />
        <path d={ARM} fill={BLUE.main} />
        <path d={CREASE} fill={BLUE.crease} />
      </svg>
    </div>
  );
}

/** A run of the first-time setup: which one it is, whether it is on the window, and whether you have been through it, so it is on its way out. */
type SetupRun = { n: number; up: boolean; over: boolean };
/**
  The run there should be, by what the engine says now. Told you haven't been through it while one is on its way out (Start setup in
  another window, an engine back on an older save), it is a new run from the start: the old one's sheet is half gone and its buttons are off.
*/
function setupRun(was: SetupRun, ready: boolean, onboarded: boolean): SetupRun {
  if (!ready) return was;
  if (!onboarded) return was.up && !was.over ? was : { n: was.n + 1, up: true, over: false };
  return was.up && !was.over ? { ...was, over: true } : was;
}

/** The right edge of the chat column of a session whose panel is open, the rightmost of two beside each other; null when no panel shows. */
function columnRight() {
  const cols = [...document.querySelectorAll<HTMLElement>(".lc-session[data-panel] .lc-thread")];
  return cols.length ? Math.max(...cols.map((c) => c.getBoundingClientRect().right)) : null;
}
/** Keeps --lc-toast-right true (toast-place.ts): measured when a notice comes or goes, and when the window changes size. */
function useToastPlace() {
  useEffect(() => {
    const place = () => document.documentElement.style.setProperty("--lc-toast-right", `${toastRight(document.documentElement.clientWidth, columnRight())}px`);
    place();
    const off = toast.subscribe(place);
    window.addEventListener("resize", place);
    return () => {
      off();
      window.removeEventListener("resize", place);
    };
  }, []);
}

export function App() {
  useToastPlace();
  // From its first frame this page draws the cover itself where there is one, so what the head painted comes off here, whatever shows next: the setup, or the app when it was set up all along.
  useLayoutEffect(() => document.documentElement.removeAttribute("data-first"), []);
  // A word when the Mac runs short of memory, disk or processor, once a day for each.
  useLoadWatch();
  const ready = useEngine((s) => s.ready);
  const connected = useEngine((s) => s.connected);
  const onboarded = useEngine((s) => s.settings.onboarded);
  const notifyOn = useEngine((s) => s.settings.notify);
  const badgeOn = useEngine((s) => s.settings.badge);
  const threads = useEngine((s) => s.threads);
  const sides = useEngine((s) => s.sides);
  const projects = useEngine((s) => s.projects);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const bots = useEngine((s) => s.bots);
  const chats = useEngine((s) => s.chats);
  // While group chats are switched off none of them is anywhere in the window: no row, no page, no count.
  const botGroups = useEngine((s) => (GROUPS_ON ? s.botGroups : NO_GROUPS));
  const botTasks = useEngine((s) => s.botTasks);
  const botPlans = useEngine((s) => s.botPlans);
  // Your servers and the bots on them: one that lives there opens in this window all the same (bots/ServerPage.tsx).
  const servers = useEngine((s) => s.servers);
  const serverBots = useEngine((s) => s.serverBots);
  const [view, setViewNow] = useState<View>(readView);
  /*
    Where you have been in this window, for Back and Forward (the sidebar's head). Going to another place, or another session, leaves the one you were on behind
    you; a change within a place (Home's project, a session opened beside) does not.
  */
  const trail = useRef<{ back: View[]; forward: View[]; left?: View }>({ back: [], forward: [] });
  /*
    The list beside the rail follows the page you open: its own place's, whatever list was open (rail-rules.ts placeOfPage). Only
    what you open does this. A page that goes by itself (a session deleted elsewhere) leaves the list you are looking at alone.
  */
  const follow = (v: View) => {
    const to = placeOfPage(getFace(), v.kind, botsShown(getState().settings));
    if (to) setPlace(to);
    setPop(null);
  };
  const setView = useCallback((next: View | ((v: View) => View)) => {
    if (typeof next !== "function") follow(next);
    setViewNow((was) => {
      const v = typeof next === "function" ? next(was) : next;
      const t = trail.current;
      // The updater may run twice (StrictMode): the place is kept once.
      if (!samePlace(was, v) && t.left !== was) {
        t.left = was;
        t.back.push(trailed(was));
        if (t.back.length > 60) t.back.shift();
        t.forward = [];
      }
      return v;
    });
  }, []);
  // Back and Forward step over a session or a page that has gone since (deleted, removed elsewhere).
  const stillThere = (v: View) => {
    const s = getState();
    if (v.kind === "session") return s.threads.some((t) => t.id === v.id);
    // A bot you deleted is no place to go back to.
    if (v.kind === "bot") return s.bots.some((b) => b.id === v.id && !b.retired) || Boolean(whereLives(v.id, s, v.at));
    // Nor is a group you ended.
    if (v.kind === "group") return GROUPS_ON && s.botGroups.some((g) => g.id === v.id && !g.ended);
    if (v.kind === "app") return s.addons.some((a) => a.id === v.id && a.panel);
    if (v.kind === "compare") return s.threads.some((t) => t.compare?.id === v.id && !t.archived);
    if (v.kind === "routines") return ROUTINES_ON;
    if (v.kind === "routine") return ROUTINES_ON && (!v.id || s.routines.some((r) => r.id === v.id));
    return true;
  };
  const step = (from: View[], to: View[]) => {
    if (!leaveBotSettings()) return;
    let v = from.pop();
    while (v && !stillThere(v)) v = from.pop();
    if (!v) return;
    to.push(trailed(view));
    setSettings(false);
    follow(v);
    setViewNow(v);
  };
  const goBack = () => step(trail.current.back, trail.current.forward);
  const goForward = () => step(trail.current.forward, trail.current.back);
  /** A session put away or gone: no longer a place Back or Forward goes; beside another, the other stays. */
  const forget = (id: string) => {
    const t = trail.current;
    const keep = (list: View[]) => list.filter((v) => !(v.kind === "session" && v.id === id)).map((v) => (v.kind === "session" && v.beside === id ? { kind: "session" as const, id: v.id } : v));
    t.back = keep(t.back);
    t.forward = keep(t.forward);
  };
  // Liner Code or Liner Design: the same sessions under either, remembered per window.
  const face = useFace();
  // Which list stands beside the rail, and, while the lists are hidden, the one open as a pop-up.
  const listAt = usePlaceNow();
  const [pop, setPop] = useState<RailPlace | null>(null);
  const [sidebar, setSidebar] = useState(() => wordRead(localStorage, "lc:sidebar", ["0", "1"], "1") !== "0");
  const [menu, showMenu] = useState(false);
  // Where the keyboard was as ⌘K opened: the menu that had it is gone by the time its Delete ask closes, so the ask hands it back here.
  const menuFrom = useRef<Element | null>(null);
  const menuShown = useRef(false);
  menuShown.current = menu;
  const setMenu = (on: boolean) => {
    if (on && !menuShown.current) menuFrom.current = document.activeElement;
    showMenu(on);
  };
  const [settings, setSettings] = useState(false);
  const [agentDialog, setAgentDialog] = useState<{ open: boolean; agent?: AgentProfile }>({ open: false });
  // The session ⌘K's Delete is asking about, in the small dialog.
  const [deleting, setDeleting] = useState<Thread | null>(null);
  // Closed either way, the focus goes back where it was before ⌘K opened, or to the message box when that has gone with the session.
  const deleteAsked = () => {
    setDeleting(null);
    const from = menuFrom.current;
    requestAnimationFrame(() => (focusable(from) ? from : [...document.querySelectorAll(".lc-composer textarea")].find(focusable))?.focus({ preventScroll: true }));
  };
  const agentEver = useRef(false);
  if (agentDialog.open) agentEver.current = true;
  const [lastProject, setLastProject] = useState<string | undefined>(() => textRead(localStorage, "lc:project", null) ?? undefined);
  // The first-time setup is up from when the engine says you haven't been through it until it has left the window, a moment after you have.
  const [setupWas, setSetupRun] = useState<SetupRun>({ n: 0, up: false, over: false });
  const setupIs = setupRun(setupWas, ready, onboarded);
  if (setupIs !== setupWas) setSetupRun(setupIs);
  // It opens on its cover only where the cover, or the app itself, stood before it (Start setup in Settings). Over the boot screen, for a
  // setup left half way or one that comes back in another language, the cover would be a flash of blue: it is simply there.
  const seenApp = useRef(false);
  if (ready && onboarded) seenApp.current = true;
  const cover = FIRST || seenApp.current;
  const endSetup = (n: number) => setSetupRun((r) => (r.n === n ? { ...r, up: false } : r));
  // It takes itself away; one that couldn't (its code never came, and another window finished the setup) must not stay over the app.
  useEffect(() => {
    if (!setupIs.up || !setupIs.over) return;
    const t = window.setTimeout(() => endSetup(setupIs.n), 2500);
    return () => clearTimeout(t);
  }, [setupIs.n, setupIs.up, setupIs.over]);

  useEffect(() => startAgentBrowser(), []);
  // How often the pages it shows may move, by whether you are at it.
  useEffect(() => startPace(), []);
  useWindowStart();
  // Settings, Usage, the Library and the pages from the rail's foot, fetched while nothing else is going on, a moment after the app is up.
  useEffect(() => {
    if (!ready || !onboarded) return;
    const idle = (fn: () => void) => (typeof requestIdleCallback === "function" ? requestIdleCallback(fn, { timeout: 4000 }) : window.setTimeout(fn, 0));
    const t = window.setTimeout(() => idle(() => void Promise.all([SettingsScreen.fetch(), UsageScreen.fetch(), LibraryScreen.fetch(), AgentScreen.fetch(), InboxScreen.fetch()]).catch(() => {})), 1500);
    return () => clearTimeout(t);
  }, [ready, onboarded]);
  // A bot's chat and New bot the same way, where bots show: the first chat opened said Opening for a third of a second.
  const showBots = useEngine((s) => botsShown(s.settings));
  useEffect(() => {
    if (!ready || !onboarded || !showBots) return;
    const t = window.setTimeout(() => void Promise.all([BotChatScreen.fetch(), NewBotScreen.fetch()]).catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [ready, onboarded, showBots]);
  // Liner Design and Security as their own list comes up in the rail, a press before any page of theirs: the first one opened went blank
  // and said Opening for a third of a second. Someone who never goes there loads neither.
  useEffect(() => void (listAt === "design" ? DesignScreen.fetch() : listAt === "security" ? SecurityScreen.fetch() : undefined)?.catch(() => {}), [listAt]);
  useEffect(() => startDesigns(), []);
  useEffect(() => keptWrite(sessionStorage, "lc:view", view), [view]);
  useEffect(() => wordWrite(localStorage, "lc:sidebar", sidebar ? "1" : "0"), [sidebar]);
  useEffect(() => {
    if (lastProject) wordWrite(localStorage, "lc:project", lastProject);
  }, [lastProject]);

  const current = view.kind === "session" ? threads.find((t) => t.id === view.id) : undefined;
  // The design tab Liner Design shows (Design Home when none), for its session and the sidebar's Home place.
  const designTabs = useTabs();
  const designTab = designTabs.list.find((t) => tabKey(t) === designTabs.at);
  // The session open beside it, if any, and which side has your keys.
  const besideThread = view.kind === "session" && view.beside && view.beside !== view.id ? threads.find((t) => t.id === view.beside && !t.archived) : undefined;
  const [sideFocus, setSideFocus] = useState(0);
  // The active Security scan/fix thread, tracked via lc:face-nav so ⌘K's "This session" works in Security without eagerly loading security/store.
  const [secThreadId, setSecThreadId] = useState<string | undefined>(() => {
    const p = keptRead<{ kind?: string; threadId?: string } | null>(sessionStorage, "liner.security-page", null, (v): v is { kind?: string; threadId?: string } | null => v === null || (typeof v === "object" && v !== null));
    return p?.kind === "scan" && typeof p.threadId === "string" ? p.threadId : undefined;
  });
  useEffect(() => {
    const onNav = (e: Event) => {
      const detail = (e as CustomEvent<{ securityThreadId?: string }>).detail;
      const to: Face = detail && "securityThreadId" in detail ? "security" : "design";
      if (to === "security") setSecThreadId(detail.securityThreadId);
      // A design or a Security page pressed in its list while another face's page shows: that face, with the page asked for. Not when
      // the event comes by itself (a design that finished opening after you left it): only a press in the list a moment ago goes there.
      if (getFace() === to) setPop(null);
      else if (pressedList.current.face === to && Date.now() - pressedList.current.at < PRESS_MS) toFace(to);
      setView((v) => (keptOnFaceChange(v.kind) ? v : { kind: "home" }));
    };
    window.addEventListener("lc:face-nav", onNav);
    return () => window.removeEventListener("lc:face-nav", onNav);
  }, []);
  // The session your keys are in: the one open, or beside another the side you're in, or the active Design/Security session. ⌘K's "This session" is that one.
  const here =
    face === "security"
      ? (secThreadId ? threads.find((t) => t.id === secThreadId) : undefined)
      : face === "design"
        ? (designTab?.threadId ? threads.find((t) => t.id === designTab.threadId) : current)
        : besideThread && sideFocus === 1
          ? besideThread
          : current;
  // What it has, when it runs on another computer.
  const hereThere = useEngine((s) => (here ? thereOf(here, s.computers) : undefined));
  // What the second half shows while it has no session: the question what goes there, or a new session. One whose session has gone shows none.
  const half = view.kind === "session" && !besideThread && current ? view.other : undefined;
  const split = Boolean(besideThread || half);
  // The two sides' boxes: F6 moves through the areas of the side you're in.
  const besides = useRef<HTMLDivElement>(null);
  // At Quick motion a view you open shows as it is, in its first frame (look.ts, entering): another
  // session, Home, the Library, Usage, a page. Settings opens over them as a pop-up, so they stay as they are under it.
  const paper = useRef<HTMLElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const opened = `${face}:${view.kind}:${current?.id ?? ("id" in view ? view.id : "")}:${besideThread?.id ?? ""}`;
  useLayoutEffect(() => entering(paper.current), [opened, ready, onboarded]);
  useLayoutEffect(() => entering(side.current), [ready, onboarded]);
  // The lists hidden or shown again: what the stylesheet can't move is held for it (list-move.ts). Not as the window comes up.
  const listsWere = useRef(sidebar);
  useLayoutEffect(() => {
    if (listsWere.current === sidebar) return;
    listsWere.current = sidebar;
    if (side.current?.parentElement) listsMove(side.current.parentElement);
  }, [sidebar]);
  const sideEl = () => (split ? besides.current?.children[sideFocus] : undefined) ?? document;
  // A press or focus in a side gives it your keys. A menu or a Pop opened from a side is portaled out
  // of both (React still passes its events up through here): it leaves the keys where they are.
  const pickSide = (target: EventTarget) => {
    const i = [...(besides.current?.children ?? [])].findIndex((c) => c.contains(target as Node));
    // The edge between them, dragged or reached with the keyboard, is neither's.
    if (i === 0 || i === 1) setSideFocus(i);
  };
  // The bot on screen, and its chat; a bot deleted (here or in another window) hands back to Home, in its place.
  const shownBot = view.kind === "bot" ? bots.find((b) => b.id === view.id && !b.retired) : undefined;
  // The server it lives on, when it does: its chat is that server's then, and this Mac's copy is from before it moved.
  const shownOn = view.kind === "bot" ? whereLives(view.id, { bots, servers, serverBots }, view.at) : undefined;
  useServerBots(shownOn && view.kind === "bot" ? view.id : undefined);
  // Its page's code, before a bot there is opened: with a server in the list, or one on its way to it, and at once where the window opens on a bot.
  const reaches = useEngine((s) => s.servers.length > 0 || s.moves.some(moveGoes));
  useEffect(() => {
    if (reaches || view.kind === "bot") void ServerPageScreen.fetch().catch(() => {});
  }, [reaches]);
  // And the page itself of the computer your bots live on, loaded and out of sight, while the Bots list is up and a while after (bots/server-frames.ts).
  const [botsUp, setBotsUp] = useState(listAt === "bots");
  useEffect(() => {
    if (listAt === "bots" || view.kind === "bot") return setBotsUp(true);
    const t = window.setTimeout(() => setBotsUp(false), KEPT_AFTER_MS);
    return () => clearTimeout(t);
  }, [listAt, view.kind]);
  const pageKept = useEngine((s) => pageToKeep(s, botsUp && botsShown(s.settings)));
  useEffect(() => {
    if (!pageKept) return keepPage(undefined);
    // Once what is on screen has settled.
    const t = window.setTimeout(() => keepPage(pageKept), 300);
    return () => clearTimeout(t);
  }, [pageKept]);
  // Not yet said which servers there are: a bot that lives on one is drawn as its page there will be, and never as one whose server is gone.
  const listed = useEngine((s) => Boolean(s.serversRead));
  // Its server's list isn't in yet as the window opens: it is waited for, a while.
  const [listsWait, setListsWait] = useState(true);
  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(() => setListsWait(false), 5000);
    return () => clearTimeout(t);
  }, [ready]);
  const shownChat = shownBot ? chats.find((c) => c.id === shownBot.threadId) : undefined;
  // A bot just made opens before its own event reaches this window: wait for that one rather than send it to Home.
  const madeBot = useRef<string | null>(null);
  useEffect(() => {
    // Once it has come it is waited for no longer: deleted after that, from its own chat, its page is left like any other's.
    if (shownBot && madeBot.current === shownBot.id) madeBot.current = null;
    if (!ready || view.kind !== "bot" || shownBot || shownOn || (view.at && listsWait)) return;
    if (view.id === madeBot.current && !bots.some((b) => b.id === view.id)) return;
    setViewNow({ kind: "home" });
  }, [ready, view, shownBot, shownOn, bots, listsWait]);
  // The group chat on screen, and its chat; an ended one (here, by its lead's deletion, in another window) hands back to Home.
  const shownGroup = view.kind === "group" ? botGroups.find((g) => g.id === view.id && !g.ended) : undefined;
  const shownGroupChat = shownGroup ? chats.find((c) => c.id === shownGroup.threadId) : undefined;
  // A group just made opens before its own event reaches this window: wait for that one rather than send it to Home.
  const madeGroup = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || view.kind !== "group" || shownGroup) return;
    if (view.id === madeGroup.current && !botGroups.some((g) => g.id === view.id)) return;
    setViewNow({ kind: "home" });
  }, [ready, view, shownGroup, botGroups]);
  // A bot's chat asked for where it lives (engine.ts goPlace): in this window, whichever computer that is.
  useEffect(() => {
    const on = (e: Event) => {
      const { place, open } = (e as CustomEvent<{ place: string; open: { kind: "bot" | "group"; id: string } }>).detail;
      go(open.kind === "group" ? { kind: "group", id: open.id } : { kind: "bot", id: open.id, ...(place ? { at: place } : {}) });
    };
    window.addEventListener(GO_PLACE, on);
    return () => window.removeEventListener(GO_PLACE, on);
  }, []);
  // Where bots live, from the Bots + and a bot's switch (bots/places-nav.ts); `add` opens it on Add a server or on which kind to add, or the pop-up that makes a computer at Instabox.
  const [placesDialog, setPlacesDialog] = useState<{ add?: boolean | "instabox" | "ways" } | null>(null);
  useEffect(() => {
    const on = (e: Event) => setPlacesDialog({ add: (e as CustomEvent<{ add?: boolean | "instabox" | "ways" } | undefined>).detail?.add });
    window.addEventListener(PLACES_EVENT, on);
    return () => window.removeEventListener(PLACES_EVENT, on);
  }, []);
  // Import bots, from the Bots icon's menu and Search (bots/import-nav.ts).
  const [importing, setImporting] = useState<{ ways?: boolean } | null>(null);
  // The same as a welcome, from Settings › Bots and that pop-up, and once by itself (below).
  const [bringing, setBringing] = useState(false);
  useEffect(() => {
    const on = (e: Event) => setImporting({ ways: (e as CustomEvent<{ ways?: boolean } | null>).detail?.ways });
    const bring = () => setBringing(true);
    window.addEventListener(IMPORT_EVENT, on);
    window.addEventListener(BRING_EVENT, bring);
    return () => (window.removeEventListener(IMPORT_EVENT, on), window.removeEventListener(BRING_EVENT, bring));
  }, []);
  // New bot, and Change on a bot's page, from anywhere (the sidebar's Bots +, Home, ⌘K, the page's Edit).
  const [botDialog, setBotDialog] = useState<{ edit?: string } | null>(null);
  useEffect(() => {
    const on = (e: Event) => setBotDialog({ edit: (e as CustomEvent<{ edit?: string } | undefined>).detail?.edit });
    window.addEventListener("lc:new-bot", on);
    return () => window.removeEventListener("lc:new-bot", on);
  }, []);
  // With no bot yet, New bot is the first-time page, which wakes your main bot; once there is one, the page gives way to it.
  const noBots = ready && !liveBots(bots).length;
  // Where you were as that page opened: Home takes you back there, and the setup waits as you left it.
  const beforeFirst = useRef<View>({ kind: "home" });
  const goFirst = () => {
    if (view.kind !== "firstbot") beforeFirst.current = view;
    go({ kind: "firstbot" });
  };
  useEffect(() => {
    if (botDialog && !botDialog.edit && noBots) (setBotDialog(null), goFirst());
  }, [botDialog, noBots]);
  useEffect(() => {
    if (view.kind !== "firstbot" || !ready || noBots) return;
    const main = mainBot(bots);
    setViewNow(main ? { kind: "bot", id: main.id } : { kind: "home" });
  }, [view.kind, ready, noBots]);
  // The first time that page is up with bots in your other apps, they are offered over it, in a pop-up. Once: Not now leaves you on the page.
  const offers = view.kind === "firstbot" && noBots && showBots && !settings && !importing && !bringing && !setupIs.up;
  useEffect(() => {
    if (!offers || !bringsItself(localStorage)) return;
    let on = true;
    void rpc("bots.importFound", {}).then(
      (f) => on && hasBots(f) && (broughtItself(localStorage), setBringing(true)),
      () => {},
    );
    return () => void (on = false);
  }, [offers]);
  // Bots switched off (Settings › Bots): their list gives way to your sessions, and so does the page that wakes a first one. A bot's own page stays, for one that needs you.
  useLayoutEffect(() => {
    if (!ready || showBots) return;
    if (listAt === "bots") setPlace("code");
    if (pop === "bots") setPop(null);
    if (view.kind === "firstbot") setViewNow({ kind: "home" });
  }, [ready, showBots, listAt, pop, view.kind]);
  /*
    A session that went away (removed elsewhere) hands back to the one beside it, or to Home, in its place: Back doesn't lead to it.
    Only one that was here can have gone: one opened before the window has heard of it (just made, on this computer or another) is
    waited for, and one that never comes hands back all the same. The one the window came up on is told by the first snapshot.
  */
  const wasHere = useRef(view.kind === "session" ? view.id : "");
  useLayoutEffect(() => {
    if (!ready || view.kind !== "session") return;
    if (current) return void (wasHere.current = view.id);
    const handBack = () => {
      forget(view.id);
      setViewNow(besideThread ? { kind: "session", id: besideThread.id } : { kind: "home" });
    };
    if (wasHere.current === view.id) return handBack();
    const t = window.setTimeout(handBack, COMING_MS);
    return () => clearTimeout(t);
  }, [ready, view, current, besideThread]);
  /** A session put away (archived, deleted): beside another, that one stays on screen; alone, back to Home. Either way in its place, and Back and Forward forget it. */
  const leave = (id: string) => {
    forget(id);
    setViewNow((v) => {
      if (v.kind !== "session" || (v.id !== id && v.beside !== id)) return v;
      const other = v.id === id ? v.beside : v.id;
      return other && other !== id && getState().threads.some((t) => t.id === other && !t.archived) ? { kind: "session", id: other } : { kind: "home" };
    });
  };

  /*
    Goes to a face for something of its own that you opened (a session, a bot, a design, a check), as setFace does, and says the
    page is chosen already: the effect below then doesn't look for the other face's view of what was on screen, which would take
    you from what you pressed to that.
  */
  const chosen = useRef(false);
  const toFace = (to: Face) => {
    if (getFace() !== to) chosen.current = true;
    setFace(to);
    setPop(null);
  };
  // The last press in Design's or Security's list, for the page it asks for a moment later (lc:face-nav above).
  const pressedList = useRef<{ face: Face | null; at: number }>({ face: null, at: 0 });
  const pressIn = (at: Face) => (e: SyntheticEvent) => {
    // A design or a check would take the place of a bot's settings beside the list too: words there that aren't saved hold the press. A
    // button that opens a menu takes the place of nothing.
    if (e.type === "click" && !(e.target as Element).closest("[aria-haspopup]") && !leaveBotSettings()) return void (e.preventDefault(), e.stopPropagation());
    pressedList.current = { face: at, at: Date.now() };
  };
  /*
    The two faces of the same work. Design from a session begun from a design (Thread.design) shows
    that design's tab; from another session, its folder's latest design file with that session, as
    before; from anywhere else, the tab Liner Design last showed. Code from a design's tab shows its
    session, made on the way if it has none yet; from Design Home, Liner Code's Home.
  */
  const lastFace = useRef(face);
  // While a design shows in Liner Design, File › Close Design takes ⌘W (Close Window moves to ⇧⌘W); anywhere else ⌘W closes the window as ever.
  // Not while the Library, Add-ons or Settings is over it: the design is out of sight there (face-pages.ts designOnScreen).
  const designShown = designOnScreen(face, view, { settings, tab: designTabs.at, home: HOME_TAB });
  useEffect(() => bridge.setMenuFace(face, designShown), [face, designShown]);
  useEffect(() => {
    const was = lastFace.current;
    lastFace.current = face;
    const picked = chosen.current;
    chosen.current = false;
    if (was === face || !ready || picked) return;
    // A page that belongs to no face (Add-ons, Usage, the Library, an app) is left behind with the face it was opened from.
    if (!keptOnFaceChange(view.kind)) setView({ kind: "home" });
    // Liner Security has its own pages and sessions: going to it or leaving it makes nothing and opens nothing of Design's.
    if (face === "security" || was === "security") return;
    const s = getState();
    if (face === "design") {
      const t = view.kind === "session" ? s.threads.find((x) => x.id === (sideFocus === 1 && view.beside ? view.beside : view.id)) : undefined;
      if (!t) return;
      const tab = currentTab();
      if (tab && tab.projectId === t.projectId && (tab.threadId === t.id || tab.file === t.design?.file)) return;
      if (t.design) return openDesignTab({ projectId: t.projectId, file: t.design.file, threadId: t.id });
      const cwd = t.worktree?.path ?? s.projects.find((p) => p.id === t.projectId)?.path;
      if (!cwd) return;
      void rpc("canvas.list", { cwd }).then((files) => {
        const latest = [...files].sort((a, b) => b.updated - a.updated)[0];
        if (latest && getFace() === "design") openDesignTab({ projectId: t.projectId, file: latest.id, title: latest.title, threadId: t.id });
        else if (getFace() === "design") showTab(HOME_TAB);
      }, () => {});
      return;
    }
    const tab = currentTab();
    if (!tab) return void (view.kind === "session" && s.projects.find((p) => p.id === current?.projectId)?.kind === "design" && setView({ kind: "home" }));
    // Never create a phantom empty thread on a casual Design -> Code switch: open an existing session if one exists, else land on Code Home with the project preselected.
    void designSession()
      .then((m) => {
        if (getFace() !== "code") return;
        const existing = m.sessionOf(tab, getState().threads);
        if (existing) go({ kind: "session", id: existing.id });
        else {
          const proj = getState().projects.find((p) => p.id === tab.projectId);
          go({ kind: "home", projectId: proj && isOwnProject(proj) ? proj.id : undefined });
        }
      })
      .catch((e: Error) => toast.error(e.message));
  }, [face]);
  // Code never shows a scan, fix or question about a finding (Thread.security): one left up when you came back from Security goes Home.
  useEffect(() => {
    if (face !== "code" || view.kind !== "session" || !ready) return;
    if (getState().threads.some((t) => t.id === view.id && t.security)) setView({ kind: "home" });
  }, [view.kind === "session" ? view.id : "", face, ready]);
  // Settings' "Liner opens in": a fresh start (not a reload of this window) opens in Liner Design, on Design Home, or in Liner Security.
  const openIn = useEngine((s) => s.settings.openIn);
  const started = useRef(false);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    if (!faceKept() && openIn === "design") {
      showTab(HOME_TAB);
      setFace("design");
    } else if (!faceKept() && openIn === "security") setFace("security");
  }, [ready]);

  // A bot whose chat asks you counts once, as a session that asks does.
  // A group chat whose lead asks you counts too, once.
  const botTalks = useEngine((s) => s.botTalks);
  const botRoutines = useEngine((s) => s.botRoutines);
  const askingBots = askingChats(chats, bots, botGroups, botTasks, botPlans, { talks: botTalks, routines: botRoutines });
  // What Inbox's name on the rail says: the count of Inbox's own Needs you tab, so the two never disagree (inbox-list.ts).
  const there = useThere();
  const railNeeds = useMemo(() => countNeedsYou({ threads, chats, bots, botTasks, botPlans, botTalks, botRoutines, botGroups, there }), [threads, chats, bots, botTasks, botPlans, botTalks, botRoutines, botGroups, there]);
  // The Dock says the same number (statusKind: asking you something; a finished one you haven't read is news, not a need), a bot on a
  // server of yours that asks among them; notifications say which, while you're elsewhere.
  useEffect(() => bridge.badge(badgeOn ? railNeeds : 0), [railNeeds, badgeOn]);
  // What finished and you haven't opened, for what a screen reader hears on Home and Bots.
  const railDone = useMemo(() => placeNews({ threads, chats, bots, there, asking: new Set(askingBots.map((c) => c.id)) }), [threads, chats, bots, there, railNeeds]);
  // The menu bar item says the same, with which sessions, while the window is out of sight.
  const menuBar = useEngine((s) => s.settings.menuBar !== false);
  // And whether this computer is kept awake while they work, which the shell does too.
  const keepAwake = useEngine((s) => s.settings.keepAwake !== false);
  const traySay = JSON.stringify({ show: menuBar, keepAwake, ...trayOf({ threads, sides, chats, asking: askingBots, there }) });
  useEffect(() => bridge.status(JSON.parse(traySay)), [traySay]);
  useEffect(() => {
    const off = onNotify((e) => {
      // A session counts as on screen only in the face that draws it: either side of Open beside in Code, the tab's in Design, the scan's in Security (face-pages.ts).
      const open = shownSessions(face, view, { besideId: besideThread?.id, designThreadId: designTab?.threadId, secThreadId, botChatId: shownChat?.id ?? shownGroupChat?.id }).includes(e.threadId) && document.hasFocus();
      if (open) return;
      if (notifyOn) bridge.notify(tr(e.title, "EngineEvent.title"), askTitle(tr(e.body, "EngineEvent.body")), e.threadId);
      if (e.kind === "error" && document.hasFocus()) toast.error(tr(e.title, "EngineEvent.title"), { description: tr(e.body, "EngineEvent.body") });
    });
    return () => void off();
  }, [view, notifyOn, besideThread?.id, face, designTab?.threadId, secThreadId, shownChat?.id, shownGroupChat?.id]);

  // A session a rule settled says so, with an Undo. Its name is read as it comes, so the listener stays put.
  useEffect(
    () =>
      onStream((e) => {
        if (e.type !== "settled") return;
        const t = getState().threads.find((x) => x.id === e.threadId);
        toast(t ? `Moved ${t.title} to Settled` : "Moved a session to Settled", { description: settledWords(e.reason), action: { label: "Undo", onClick: () => void rpc("thread.update", { id: e.threadId, done: false }) }, duration: 5000 });
      }),
    [],
  );

  // "Set up a way of working" in the composer opens Settings on that place.
  useEffect(() => {
    const on = (e: Event) => {
      wordWrite(sessionStorage, "lc:settings", String((e as CustomEvent).detail ?? "general"));
      setSettings(true);
    };
    window.addEventListener("lc:open-settings", on);
    return () => window.removeEventListener("lc:open-settings", on);
  }, []);
  // "Change on Home" in Settings, Appearance: Home, where the Behind Home panel opens as it comes (Dots.tsx).
  useEffect(() => {
    const on = () => {
      setSettings(false);
      if (!leaveBotSettings()) return;
      if (getFace() !== "code") toFace("code");
      setPlace("code");
      setView((v) => (v.kind === "home" ? v : { kind: "home" }));
    };
    window.addEventListener("lc:behind-home", on);
    return () => window.removeEventListener("lc:behind-home", on);
  }, []);

  /** Going somewhere from ⌘K, the menu bar or the keys: Settings would otherwise stay over the place you went to, and a bot's own settings over its chat. */
  const go = (v: View) => {
    setSettings(false);
    // Words there that aren't saved are asked about, and nothing is left before that is answered.
    if (!leaveBotSettings()) return;
    // A session opened by id (a notification, ⌘K, the next one that needs you, the sidebar) goes to the face it belongs to,
    // every time: a scan, fix or question about a finding (Thread.security) to Liner Security's own session page, with its
    // lock; any other session, asked for while Security shows, to Code.
    if (v.kind === "session") {
      // A bot's chat (a notification, ⌘K, the tray, the next that needs you) opens its bot.
      const chat = getState().chats.find((x) => x.id === v.id);
      // Nothing opens a group while they are switched off: an old notice of one leads Home.
      if ((chat?.room || chat?.seat) && !GROUPS_ON) return go({ kind: "home" });
      // A group's chat (it has `bot` too, its lead) opens the group, not the lead's own chat.
      if (chat?.room) {
        if (getFace() !== "code") toFace("code");
        return setView({ kind: "group", id: chat.room });
      }
      // A member's seat in a group (it has `bot` too, the member) is never opened: the group it speaks in is.
      if (chat?.seat) {
        if (getFace() !== "code") toFace("code");
        return setView({ kind: "group", id: chat.seat });
      }
      if (chat?.bot) {
        if (getFace() !== "code") toFace("code");
        return setView({ kind: "bot", id: chat.bot });
      }
      const t = getState().threads.find((x) => x.id === v.id);
      // The chat of a bot that lives on a server and that this Mac never had (a notice that it asks you).
      const far = !t && !chat && thereOnly(getState()).find((b) => b.threadId === v.id);
      if (far) return go({ kind: "bot", id: far.id, at: far.lives!.on });
      if (t?.security) {
        if (getFace() !== "security") toFace("security");
        void import("./security/store").then((m) => m.goSecurity({ kind: "scan", threadId: t.id }));
        return;
      }
      if (t && getFace() !== "code") toFace("code");
    }
    // A bot lives in Code: opened from Design or Security (⌘K, the tray, a notification), it switches there as a session does.
    if (v.kind === "bot" && getFace() !== "code") toFace("code");
    if (v.kind === "group" && getFace() !== "code") toFace("code");
    // Liner Code's Home (a new session, one in a project) from another face: its own page, not that face's first one.
    if (v.kind === "home" && getFace() !== "code") toFace("code");
    setView(v);
  };
  const openSession = (id: string, tab?: Tab) => {
    // Session is no tab since 2026-11-27: a notification or a link that asks for it opens the session with its list open.
    if (tab === "session") showList();
    else if (tab) keepDock(id, openTab(keptDock(id), tab));
    go({ kind: "session", id });
  };
  // When you were last here, for a bot chat's While you were away: watched from the start, bots or not, so the first chat
  // opened after a time away knows since when.
  useEffect(() => watchHere(window), []);
  // An app made from an offer, opened on its page, and the session that made it ("Open it" on the offer), or
  // where a panel ran, with it up there (the Add-ons page's Retry).
  useEffect(() => {
    const app = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; place: string }>).detail;
      if (d.place !== "page") return;
      setSettings(false);
      if (!leaveBotSettings()) return;
      setView((v) => ({ kind: "app", id: d.id, back: v.kind === "app" ? v.back : v }));
    };
    const session = (e: Event) => {
      const { id, panel } = (e as CustomEvent<{ id: string; panel?: { id: string; place: PanelPlace } }>).detail;
      if (panel?.place === "tab") showAppTab(id, panel.id);
      openSession(id, panel?.place === "dock" ? `app:${panel.id}` : undefined);
    };
    // "Open in Liner Design" (the timeline's design card, the Design surface): the canvas, on that session's folder and design file.
    const inDesign = (e: Event) => {
      const d = (e as CustomEvent<{ threadId?: string; cwd?: string; file?: string }>).detail ?? {};
      // That design file in its tab, with that session; the face then has nothing more to find.
      const t = d.threadId ? getState().threads.find((x) => x.id === d.threadId) : undefined;
      if (t && d.file) openDesignTab({ projectId: t.projectId, file: d.file, threadId: t.id });
      if (d.threadId) openSession(d.threadId);
      // openSession chose Liner Code for it: this is that session's design, so the way there is Design's own again.
      chosen.current = lastFace.current !== "design" && Boolean(t && d.file);
      setFace("design");
    };
    window.addEventListener("lc:open-app", app);
    // A chat card's agents pressed where no Code session of that thread shows (Liner Design, a side chat: Crew.tsx
    // agentsSurface): the session in Liner Code, with that surface in its panel.
    const surface = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; tab: Tab }>).detail;
      openSession(d.id, d.tab);
    };
    window.addEventListener("lc:open-session", session);
    window.addEventListener("lc:open-liner-design", inDesign);
    window.addEventListener("lc:show-surface", surface);
    return () => {
      window.removeEventListener("lc:open-app", app);
      window.removeEventListener("lc:open-session", session);
      window.removeEventListener("lc:open-liner-design", inDesign);
      window.removeEventListener("lc:show-surface", surface);
    };
  }, []);
  /*
    The Library, and back (⌘⇧O again, or its row in the sidebar while it shows): back is where you were before it.
  */
  const libraryBack = useRef<View>({ kind: "home" });
  const showLibrary = () => {
    if (view.kind === "library") return setSettings(false);
    libraryBack.current = view;
    go({ kind: "library", at: Date.now() });
  };
  /** Its Add-ons half: your menu's Add-ons and ⌘K's. Drawn anew, so a press there from an add-on's own page comes back to the list. */
  const showAddons = () => {
    if (view.kind !== "library") libraryBack.current = view;
    go({ kind: "library", part: "addons", at: Date.now() });
  };
  // Not through go: the Home it may lead back to is Liner Design's or Security's own first page, when it was opened from there.
  const leaveLibrary = () => (setSettings(false), setView(libraryBack.current));
  // The usage pie's pop-up in the rail opens Usage and cost (UsageRing.tsx).
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    const on = () => goRef.current({ kind: "usage" });
    window.addEventListener("lc:usage", on);
    return () => window.removeEventListener("lc:usage", on);
  }, []);
  // Routines switched off (contracts, ROUTINES_ON): a run's session still opens, to read, without the run's tab.
  const openRun = (run: RoutineRun) => (!ROUTINES_ON ? run.threadId && openSession(run.threadId) : run.threadId ? openSession(run.threadId, `run:${run.id}`) : go({ kind: "routines" }));
  const editRoutine = (id?: string, projectId?: string) => go({ kind: "routine", id, projectId: projectId ?? (here?.projectId || lastProject), back: view.kind === "routine" ? undefined : view });
  const newSession = (projectId?: string) => {
    go({ kind: "home", projectId: projectId ?? (here?.projectId || lastProject) });
  };
  const addProject = () => void bridge.pickFolder().then((p) => (p ? rpc("project.add", { path: p }).then((x) => go({ kind: "home", projectId: x.id })) : undefined)).catch((e: Error) => toast.error(e.message));
  // Create your add-on (the Add-ons page): a new task in Workshop, in the
  // project New session would pick (Scratch when there's none), with an ask written in the
  // box and not sent, so you go on to say what it should be.
  const createAddon = async () => {
    try {
      const have = (id?: string) => (id && projects.some((p) => p.id === id && isOwnProject(p)) ? id : undefined);
      const projectId = have(here?.projectId) ?? have(lastProject) ?? projects.find((p) => p.agent !== "demo" && isOwnProject(p))?.id ?? (await rpc("project.scratch", {})).id;
      go({ kind: "home", projectId, mode: "creator", prompt: { text: CREATE_ADDON_ASK, at: Date.now() } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  /** The open list's rows, top to bottom (never those of a list that only floats): ⌘1 to ⌘9 open them, and "next that needs you" goes by them. */
  const sidebarRows = () => [...document.querySelectorAll<HTMLElement>(".lc-list :is([data-row], [data-bot], [data-group])")];
  // The next session or bot that waits on you: down the open list from the one on screen, then the rest, newest first, round to the top.
  const nextNeeds = () => {
    const chatOf = (r: HTMLElement) => r.dataset.row ?? bots.find((b) => b.id === r.dataset.bot)?.threadId ?? botGroups.find((g) => g.id === r.dataset.group)?.threadId ?? "";
    const at = shownChat?.id ?? shownGroupChat?.id ?? here?.id;
    const waits = [...threads.filter((t) => needsYou(t)), ...askingBots];
    const rest = [...threads.filter((t) => !t.archived), ...askingBots].sort((a, b) => b.updatedAt - a.updatedAt).map((t) => t.id);
    const next = nextNeeding([...sidebarRows().map(chatOf), ...rest], waits.map((t) => t.id), at);
    if (next) {
      setSettings(false);
      openSession(next);
    } else toast(waits.length ? "Nothing else needs you" : "Nothing needs you", { duration: 2500 });
  };
  /** Opens a surface in the open session's panel, or in its kept panel for when it opens; the Terminal, in its bottom panel. */
  const showSurface = (id: string, tab: SurfaceId) => {
    if (id === here?.id && !hasSurface(hereThere, tab)) return;
    if (openSurface(id, tab)) return;
    if (tab === "terminal") (showBelow(id), openSession(id));
    // Linked pull requests is Pull request with its picker open, which it takes as it shows (pr-pick.ts).
    else if (tab === "linked") (askPicker(id), openSession(id, "pr"));
    else openSession(id, tab);
  };
  /** A file found by the search, in the Files of a session of its project (search-rules.ts sessionFor); a project with no session shows it in its folder. */
  const openFile = (projectId: string, path: string) => {
    const t = sessionFor(projectId, threads, here?.id);
    const p = projects.find((x) => x.id === projectId);
    if (!t) return p && bridge.reveal(`${p.path}/${path}`);
    revealFile(t.id, { path });
    if (view.kind !== "session" || face !== "code" || !openSurface(t.id, "files")) openSession(t.id, "files");
    else setSettings(false);
  };
  // ⌘K's Open beside: the same menu with the sessions to pick from. The one you pick takes the half you aren't in, beside a session alone.
  const [besideOf, setBesideOf] = useState<number | null>(null);
  // The half given the keys is brought into view in a window too small for both (Halves.tsx).
  const bring = useRef(false);
  /** A name being typed is kept before the page is drawn anew in halves or in one, as going anywhere else keeps it: a field that is simply gone never says it was left. */
  const keepTyped = () => {
    const el = document.activeElement;
    if (el instanceof HTMLInputElement && paper.current?.contains(el)) el.blur();
  };
  const openBeside = (id: string, side: number) => {
    if (view.kind !== "session") return openSession(id);
    const next = putBeside({ ...view, beside: besideThread?.id }, id, side);
    if (!next) return;
    keepTyped();
    bring.current = true;
    setSideFocus(next.focus);
    setView(next.page);
  };
  /** Split right and Split down, from anywhere (split.ts). A session Liner Security has opens there, whole: its page has no halves. */
  const splitOn = (id: string, way: SplitWay) => {
    const t = getState().threads.find((x) => x.id === id);
    if (!t) return;
    // One put away has no second half: nothing that asks for one is offered on it, and its key does nothing.
    if (t.archived) return;
    if (t.security) return openSession(id);
    if (!leaveBotSettings()) return;
    const at = view.kind === "session" && current && face === "code" ? { ...view, beside: besideThread?.id } : null;
    const next = splitPage(at, id, way, sideFocus);
    keepTyped();
    bring.current = true;
    setSettings(false);
    if (getFace() !== "code") toFace("code");
    setSideFocus(next.focus);
    setView(next.page);
  };
  const splitRef = useRef(splitOn);
  splitRef.current = splitOn;
  useEffect(() => {
    const on = (e: Event) => {
      const { id, way } = (e as CustomEvent<{ id: string; way: SplitWay }>).detail;
      splitRef.current(id, way);
    };
    window.addEventListener(SPLIT_EVENT, on);
    return () => window.removeEventListener(SPLIT_EVENT, on);
  }, []);
  // A session put away from its own ··· menu: the page goes on without it, as it does from the sidebar's.
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    const on = (e: Event) => leaveRef.current((e as CustomEvent<{ id: string }>).detail.id);
    window.addEventListener("lc:put-away", on);
    return () => window.removeEventListener("lc:put-away", on);
  }, []);
  /** Changes the open split and nothing else of the page: what the empty half shows, or where the edge between them is. */
  const inSplit = (patch: Partial<SplitPage>) => setView((v) => (v.kind === "session" ? { ...v, ...patch } : v));
  // The project a new session in the second half starts in: the one of the session beside it until you pick another.
  const [halfProject, setHalfProject] = useState<string | undefined>();
  // Only a half that still waits for one: a session that starts after you closed the half or went to another page stays in the list.
  const fillHalf = (id: string) => ((bring.current = true), setSideFocus(1), setView((v) => (v.kind === "session" && v.other ? { ...v, beside: id, other: undefined } : v)));
  /*
    What App hands a session, Settings and their panels, each with one identity for the window's life
    (useSteady: it calls the latest), so Session and Settings, which are memoised, redraw only for
    their own news. Each side of Open beside has its own, reading which session is on it as it's pressed.
  */
  // The window's own buttons stand in a page's top row while the list is hidden (Sidebar.tsx), so no page draws a way to show it: each is told it shows.
  const showSidebar = useCallback(() => setSidebar(true), []);
  const newAgent = useCallback(() => setAgentDialog({ open: true }), []);
  const closeSettings = useCallback(() => setSettings(false), []);
  const settingsLife = usePresence(settings, MOTION.sheetOut);
  const editAgent = useCallback((agent?: AgentProfile) => setAgentDialog({ open: true, agent }), []);
  const steadyOpen = useSteady(openSession);
  const openFromSettings = useSteady((id: string) => (setSettings(false), openSession(id)));
  const sideThread = (i: number) => (i === 0 ? current : besideThread);
  const routineAt = [useSteady((id?: string) => editRoutine(id, sideThread(0)?.projectId)), useSteady((id?: string) => editRoutine(id, sideThread(1)?.projectId))];
  // Closing a side leaves the other one on screen alone.
  const closeSide = (side: number) => (keepTyped(), setSideFocus(0), view.kind === "session" && setView(closeHalf({ ...view, beside: besideThread?.id }, side)));
  const closeAt = [useSteady(() => closeSide(0)), useSteady(() => closeSide(1))];
  // Parts that read the state themselves: one element each for the window's life, so App's own redraws pass them by.
  const still = useMemo(() => ({ hidden: <HiddenBrowsers />, scene: <Scene />, backdrop: <Backdrop />, host: <AppModelHost /> }), []);
  const copy = (text: string, what: string) => void copyText(text).then((ok) => ok && saidCopied(`Copied ${what}`, { description: text, duration: 2500 }));

  /** The card on top of each list, and ⌘N: a session on Home; New bot; Liner Design's first page, where you say what to draw; Liner Security's Start a scan. */
  const newThing = (at: RailPlace) => {
    setSettings(false);
    if (at === "code") return newSession();
    if (at === "bots") return setPop(null), setBotDialog({});
    if (!leaveBotSettings()) return;
    toFace(at);
    if (at === "design") openLibrary("top");
    else void import("./security/store").then((m) => m.goSecurity({ kind: "start" }));
  };
  /**
    An icon of the rail: its list, and the page stays. Hidden, that list as a pop-up, and the same icon again closes it. With no
    bot yet, Bots has the page that wakes your main one with its list, and Home goes back from that page to where you were.
  */
  const openPlace = (at: RailPlace) => {
    // Another list takes no page's place, so a bot's settings stay beside it. Where a page goes with it (below), go asks them.
    if (at === "bots" && noBots && view.kind !== "firstbot") return sidebar && setPlace(at), goFirst();
    if (sidebar) setPlace(at);
    else setPop((was) => (was === at ? null : at));
    if (at === "code" && sidebar && view.kind === "firstbot") leaveFirst();
  };
  // The pointer or the keyboard on the icon of Design or Security: its list's code comes now, before the press. Fetched on the press
  // the list stood empty for a third of a second, which is how long React holds an empty place it has shown.
  const nearPlace = (at: RailPlace) => void (at === "design" ? DesignList.fetch() : at === "security" ? SecurityList.fetch() : undefined)?.catch(() => {});
  const leaveFirst = () => {
    const v = beforeFirst.current;
    // Home is your sessions: a page of another place that was up before gives way to New session.
    go(stillThere(v) && v.kind !== "firstbot" && getFace() === "code" ? v : { kind: "home" });
    setPlace("code");
  };
  const onNewGroup = () => go({ kind: "home", group: Date.now() });
  // A bot's settings stay: they stand beside the list and take the room it leaves.
  const toggleList = () => (setPop(null), setSidebar((s) => !s));
  /** Another face from a key or ⌘K. */
  const switchFace = (to: Face) => leaveBotSettings() && setFace(to);

  /**
    A session's link (session-link.ts), pressed anywhere on this computer: that session is shown, and nothing else happens. One this
    window doesn't have, deleted or another computer's, leaves the page as it is and says so. A link that opened the app comes before
    the sessions have, so it waits for them.
  */
  const linkWaits = useRef<string | null>(null);
  const openLink = (id: string) => {
    const s = getState();
    if (!s.ready || !s.settings.onboarded) return void (linkWaits.current = id);
    if (s.threads.some((t) => t.id === id) || s.chats.some((t) => t.id === id)) openSession(id);
    else toast(`That session isn't on ${os.here}`, { description: "It may have been deleted, or the link is from another computer." });
  };
  useEffect(() => {
    const id = linkWaits.current;
    if (!ready || !onboarded || !id) return;
    linkWaits.current = null;
    openLink(id);
  }, [ready, onboarded]);

  // Menu-bar commands from the shell, and the same commands from their keys.
  const run = (name: string) => {
    // Nothing of the window's while first run is up, or under a dialog that has the keyboard (⌘K toggles itself; a menu-bar item naming a session still opens it).
    if (name.startsWith("link:")) return openLink(name.slice(5));
    if (!getState().settings.onboarded) return;
    // Over a list open as a pop-up two still work: showing the lists puts it back beside the rail, and New makes that list's own thing.
    if ((LIST_KEYS.includes(name) ? heldOverList() : hasOpenModal()) && name !== "commands" && name !== "updates" && !name.startsWith("open:")) return;
    // ⌘N makes the open list's own thing, as the card on top of it does.
    if (name === "new") newThing(pop ?? getPlace());
    else if (name === "commands") {
      if (!menu) setBesideOf(null);
      setMenu(!menu);
    }
    else if (name === "settings") setSettings((o) => !o);
    else if (name === "updates") {
      window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "updates" }));
      void rpc("updates.check", {}).catch(() => {});
    }
    // ⌘W from the menu while a design shows: its tab closes (design/Tabs.tsx close: an untouched new design goes with it).
    else if (name === "close-design") {
      // Only the design on screen: a menu built a moment before, or by another window, never closes one behind another page.
      const t = designShown ? currentTab() : undefined;
      if (t) void import("./design/Tabs").then((m) => m.close(tabKey(t)));
    }
    else if (name === "sidebar") toggleList();
    else if (name === "usage") go({ kind: "usage" });
    else if (name === "library") view.kind === "library" && !settings ? leaveLibrary() : showLibrary();
    // From a bot's own window, which has no pages (bots/BotWindow.tsx).
    else if (name.startsWith("settings:")) window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: name.slice(9) }));
    else if (name === "new-bot") setBotDialog({});
    // Its name and face, asked for in its own window. One that was deleted meanwhile is nothing to edit, never a new one.
    else if (name.startsWith("edit-bot:")) getState().bots.some((b) => b.id === name.slice(9) && !b.retired) && setBotDialog({ edit: name.slice(9) });
    else if (name === "places" || name === "places-add" || name === "places-instabox") setPlacesDialog({ add: name === "places-instabox" ? "instabox" : name === "places-add" });
    else if (name === "open-project") addProject();
    else if (name === "next-needs") nextNeeds();
    else if (name === "focus.next") moveFocus(1, sideEl());
    else if (name === "focus.prev") moveFocus(-1, sideEl());
    else if (name.startsWith("open:")) openSession(name.slice(5));
    else if (name.startsWith("open-path:")) {
      const target = name.slice(10).trim();
      // The shell asked first when the folder came in a link (desktop deeplink.ts, launchQuestion): Home opens on it.
      if (target) void rpc("project.add", { path: target }).then((p) => go({ kind: "home", projectId: p.id })).catch((e: Error) => toast.error(e.message));
    }
  };
  // The listeners stay; each press reaches what's current through the ref.
  const runRef = useRef(run);
  runRef.current = run;
  const hereRef = useRef<Thread | undefined>(undefined);
  hereRef.current = view.kind === "session" ? here : undefined;
  useEffect(() => onCommand((name) => runRef.current(name)), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ⌥⌘E: Liner Code and Liner Design, the same session under either.
      if (is(e, "face") && getState().settings.onboarded && !hasOpenModal()) {
        e.preventDefault();
        return leaveBotSettings() ? toggleFace() : undefined;
      }
      if (is(e, "pause-bots") && getState().settings.onboarded && !hasOpenModal()) {
        e.preventDefault();
        return togglePauseAll();
      }
      // Split right (⌘D), the session you are in. Liner Design's own ⌘D copies what is picked on its canvas.
      if (is(e, "split") && getFace() === "code" && hereRef.current && getState().settings.onboarded && !hasOpenModal()) {
        e.preventDefault();
        return splitSession(hereRef.current.id, "right");
      }
      const name = pressed(e, MENU_COMMANDS);
      if (name) {
        e.preventDefault();
        return runRef.current(name);
      }
      // ⌘1 to ⌘9 open the rows down the open list, unless something inside (a model picker's ⌘1–9) took the press or an overlay has the keyboard.
      const n = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((k) => matches(e, `mod+${k}`));
      if (!n || e.defaultPrevented || heldOverList()) return;
      e.preventDefault();
      const row = sidebarRows()[n - 1];
      if (!row || !leaveBotSettings()) return;
      // A long list can have it out of sight: it comes into view as it opens.
      row.scrollIntoView({ block: "nearest" });
      // A design's row, a bot's and a group's open as a press on them does: a design with no tab yet gets one (design/Drawer.tsx), a bot on a server opens there.
      if (row.dataset.designTab || row.dataset.bot || row.dataset.group) row.click();
      else if (row.dataset.row) runRef.current(`open:${row.dataset.row}`);
      // One open over the page has done its work, also when the row is the page that shows already.
      setPop(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Held alone, ⌘ shows ⌘1 to ⌘9 on the rows they open and the keys of the card, Hide, Search and Settings on their buttons; not over an overlay or in a terminal, where the keys aren't the window's.
  useEffect(() => watchJumpHints({ mac: os.macKeys, rows: sidebarRows, label: (n) => os.keys(`mod+${n}`), named: (id) => (hasOpenModal() && id !== "commands" && !LIST_KEYS.includes(id) ? "" : hintKeys(id)), blocked: () => heldOverList() || Boolean(document.activeElement?.closest(".xterm")) }), []);
  // F6 goes back to where you last were in each area.
  useEffect(() => {
    const on = (e: FocusEvent) => {
      const i = areaOf(e.target as Element | null);
      if (i >= 0 && e.target instanceof HTMLElement) lastIn.set(i, e.target);
    };
    document.addEventListener("focusin", on);
    return () => document.removeEventListener("focusin", on);
  }, []);

  const keysSeen = useKeyBindings();

  /*
    Built while ⌘K is open (and kept as it was while it closes): shut, a session's news doesn't
    rebuild up to 200 rows nobody sees. `whileOpen` stands each input in for nothing while it's shut.
  */
  const lastCommands = useRef<SearchItem[]>([]);
  const whileOpen = <T,>(x: T) => (menu ? x : null);
  const pauseMenu = usePauseMenu();
  const commands = useMemo<SearchItem[]>(() => {
    if (!menu) return lastCommands.current;
    const items: SearchItem[] = [
      // "New session", as the card on top of the list says; a project's own row below names the project.
      { id: "new", label: "New session", group: "Do", icon: <I.newSession size={16} />, keywords: ["new chat", "new", "code session"], shortcut: shortcutOf("new"), onSelect: () => newSession() },
      { id: "next-needs", label: "Next session that needs you", group: "Do", icon: <I.bell size={16} />, keywords: ["waiting", "jump"], shortcut: shortcutOf("next-needs"), onSelect: nextNeeds },
      { id: "library", label: "Library", group: "Do", icon: <I.library size={16} />, keywords: ["made", "apps", "pages", "designs", "documents", "pictures", "files"], shortcut: shortcutOf("library"), onSelect: showLibrary },
      { id: "addons", label: "Add-ons", group: "Do", icon: <I.puzzle size={16} />, keywords: ["connections", "panels", "apps", "plugins"], onSelect: showAddons },
      { id: "usage", label: "Usage and cost", group: "Do", icon: <I.usage size={16} />, onSelect: () => go({ kind: "usage" }) },
      { id: "inbox", label: "Inbox", group: "Do", icon: <I.inbox size={16} />, keywords: ["pr", "pull request", "issue", "review", "github", "linear", "merge", "bug"], onSelect: () => go({ kind: "inbox" }) },
      // Direct face switch commands, with ⌥⌘E shown on the next face in cycle.
      ...(face !== "code" ? [{ id: "face-code", label: "Switch to Liner Code", group: "Do", icon: <I.code size={16} />, keywords: ["code", "sessions", "face"], shortcut: face === "security" ? shortcutOf("face") : undefined, onSelect: () => switchFace("code") }] : []),
      ...(face !== "design" ? [{ id: "face-design", label: "Switch to Liner Design", group: "Do", icon: <I.edit size={16} />, keywords: ["design", "canvas", "face"], shortcut: face === "code" ? shortcutOf("face") : undefined, onSelect: () => switchFace("design") }] : []),
      ...(face !== "security" ? [{ id: "face-security", label: "Switch to Liner Security", group: "Do", icon: <I.shield size={16} />, keywords: ["security", "scan", "findings", "face"], shortcut: face === "design" ? shortcutOf("face") : undefined, onSelect: () => switchFace("security") }] : []),
      ...(ROUTINES_ON
        ? [
            { id: "routines", label: "Routines", group: "Do", icon: <I.routines size={16} />, keywords: ["automation", "schedule", "webhook"], onSelect: () => go({ kind: "routines" }) },
            { id: "routine-new", label: "New routine", group: "Do", icon: <I.plus size={16} />, onSelect: () => editRoutine() },
          ]
        : []),
      { id: "settings", label: "Settings", group: "Do", icon: <I.settings size={16} />, shortcut: shortcutOf("settings"), onSelect: () => setSettings(true) },
      { id: "sidebar", label: sidebar ? "Hide the sidebar" : "Show the sidebar", group: "Do", icon: <I.sidebar size={16} />, shortcut: shortcutOf("sidebar"), onSelect: toggleList },
      { id: "agent", label: "New agent", group: "Do", icon: <I.plus size={16} />, onSelect: () => setAgentDialog({ open: true }) },
      { id: "project", label: "Add a project", group: "Do", icon: <I.folder size={16} />, onSelect: addProject },
      { id: "import", label: "Import sessions…", group: "Do", icon: <I.download size={16} />, keywords: ["claude code", "codex", "opencode", "hermes", "t3 code", "bring in", "other tools"], onSelect: () => askImport() },
      // Last in Do, so nothing moves for someone with no bot; with bots switched off only Pause all bots is left.
      ...(showBots ? [{ id: "new-bot", label: "New bot", group: "Do", icon: <I.robot size={16} />, keywords: ["bot", "make a bot"], onSelect: () => setBotDialog({}) }] : []),
      // The Bots icon's right-click menu, whole.
      ...botsMenu({ bots: liveBots(bots).length, shown: showBots, pause: pauseMenu, onNewGroup }).map(({ parts: _parts, note: _note, keys, onPick, ...x }) => ({ ...x, group: "Do", ...(x.id === "pause-bots" ? { care: true as const } : {}), shortcut: keys ? shortcutOf(keys) : undefined, onSelect: onPick })),
    ];
    if (here) {
      const branch = here.remote ? here.there?.branch : here.worktree?.branch ?? projects.find((p) => p.id === here.projectId)?.branch;
      items.push(
        // The panel's surfaces, opened beside this session.
        // The list on the session first, under the Session key it had as a surface. Only where one is on the page: in Liner Design it would
        // only turn the choice kept for the next page. Another computer's session has only what that computer answers for (remote-panel.ts).
        ...(face === "code" && view.kind === "session" ? [{ id: "surface-session", label: "Fold or open the session's list", group: "This session", keywords: ["session details", "on this session"], icon: <I.details size={16} />, shortcut: shortcutOf("surface.session"), onSelect: () => foldList() }] : []),
        ...SURFACES.filter((s) => hasSurface(hereThere, s.id)).map((s) => ({ id: `surface-${s.id}`, label: s.id === "linked" ? "Pick a pull request in this project" : `Open ${s.label}`, group: "This session", icon: <s.icon size={16} />, shortcut: shortcutOf(`surface.${s.id}`), onSelect: () => showSurface(here.id, s.id) })),
        ...(branch ? [{ id: "copy-branch", label: "Copy branch name", group: "This session", hint: branch, icon: <I.branch size={16} />, onSelect: () => copy(branch, "the branch name") }] : []),
        { id: "copy-id", label: "Copy session id", group: "This session", hint: here.id, icon: <I.copy size={16} />, onSelect: () => copy(here.id, "the session id") },
        // A session's own rows in the words and order of its row menu in the sidebar (board RowMenu, row-menu.ts): Pin, Mark unread, Settle; Open beside, Export as Markdown; Stop it while it works, Archive.
        // `care`: it changes something, so the search puts it after the rows that only open one, and Enter runs it only once you moved to it.
        // Not for one opened from Imported and not carried on: it is in no list of yours yet, so none of the three would show.
        ...(!inYourList(here) ? [] : [
        { id: "pin", label: here.pinned ? "Unpin" : "Pin", group: "This session", care: true, icon: <I.pin size={16} />, onSelect: () => void rpc("thread.update", { id: here.id, pinned: !here.pinned }) },
        { id: "unread", label: unreadRow(here).title, group: "This session", care: true, icon: <I.bell size={16} />, onSelect: () => (markUnread(here.id, unreadRow(here).unread), void rpc("thread.update", { id: here.id, unread: unreadRow(here).unread })) },
        { id: "settle", label: "Settle", group: "This session", care: true, keywords: ["done"], icon: <I.settle size={16} />, onSelect: () => void rpc("thread.update", { id: here.id, done: true, unread: false }) },
        ]),
        { id: "beside", label: "Open beside", group: "This session", keywords: ["split", "two sessions"], icon: <I.split size={16} />, keepOpen: true, onSelect: () => setBesideOf(besideSideOf(besideThread?.id, sideFocus)) },
        ...(here.remote ? [] : [{
          id: "export",
          label: "Export as Markdown",
          group: "This session",
          care: true,
          hint: "Saved in Downloads",
          icon: <I.download size={16} />,
          onSelect: () =>
            void rpc("thread.export", { id: here.id }).then(
              ({ path }) => toast.success("Saved as Markdown", { description: os.tilde(path), action: { label: "Show", onClick: () => bridge.reveal(path) } }),
              (e: Error) => toast.error(e.message),
            ),
        }]),
        // Search is the one place the spend limit is set and cleared, so it is here for every session of this computer, whatever its tool has said of its context.
        ...(here.remote || here.lives
          ? []
          : [
              { id: "limit", label: here.spendLimit ? "Add $5 to the spend limit" : "Set a spend limit of $5 more", group: "This session", care: true, keywords: ["spend limit", "budget", "cost"], icon: <I.shield size={16} />, onSelect: () => void rpc("thread.update", { id: here.id, spendLimit: addFive(here.spendLimit, here.usage?.costUsd ?? 0) }).catch((e: Error) => toast.error(e.message)) },
              ...(here.spendLimit ? [{ id: "limit-off", label: "Clear the spend limit", group: "This session", care: true, keywords: ["spend limit", "budget"], icon: <I.close size={16} />, onSelect: () => void rpc("thread.update", { id: here.id, spendLimit: null }).catch((e: Error) => toast.error(e.message)) }] : []),
            ]),
        // What the session worked out, kept for later ones; where it can't be yet, the row says when and a press says it again.
        ...(here.remote ? [] : [{ id: "notes", label: "Save notes to MEMORY.md", group: "This session", care: true, keywords: ["memory", "remember", "distill"], hint: notesWait(here) ?? "For later sessions", icon: <I.notes size={16} />, onSelect: () => (notesWait(here) ? toast(`Its notes can be saved ${notesWait(here)!.toLowerCase()}`) : saveNotes(here.id)) }]),
        ...(stopShows(here) ? [{ id: "stop", label: "Stop it", group: "This session", care: true, keywords: ["cancel", "interrupt", "stop this session"], icon: <I.stop size={16} />, onSelect: () => void rpc("thread.stop", { id: here.id }) }] : []),
        { id: "archive", label: "Archive", group: "This session", care: true, keywords: ["put away", "hide"], icon: <I.box size={16} />, onSelect: () => void rpc("thread.update", { id: here.id, archived: true }).then(() => leave(here.id)) },
        ...(here.remote ? [] : [{
          id: "fork",
          label: "Fork it",
          group: "This session",
          care: true,
          icon: <I.fork size={16} />,
          onSelect: () => void rpc("thread.create", { projectId: here.projectId, forkOf: here.id }).then((t) => openSession(t.id)),
        }]),
        ...(hereThere && !hereThere.asks ? [] : [{
          id: "access",
          label: "Permissions",
          group: "This session",
          keywords: ["access", "what it may do"],
          icon: <I.lock size={16} />,
          items: ACCESS_LEVELS.map((l) => ({ id: `access-${l.id}`, care: true, label: l.label, hint: l.note, onSelect: () => void rpc("thread.update", { id: here.id, access: l.id }).catch((e: Error) => toast.error(e.message)) })),
        }]),
        // Its folder is on that computer: this Mac has nothing of it to show or to open a terminal in.
        ...(here.remote ? [] : [{
          id: "reveal",
          label: `Show the project in ${os.fileManager}`,
          group: "This session",
          icon: <I.folder size={16} />,
          onSelect: () => {
            const p = projects.find((x) => x.id === here.projectId);
            if (p) bridge.openIn(here.worktree?.path ?? p.path, "finder");
          },
        },
        {
          id: "terminal",
          label: "Open a terminal here",
          group: "This session",
          hint: "In Terminal",
          icon: <I.terminal size={16} />,
          onSelect: () => {
            const p = projects.find((x) => x.id === here.projectId);
            if (p) bridge.openIn(here.worktree?.path ?? p.path, "terminal");
          },
        }]),
        {
          id: "delete",
          label: DELETE_ASK,
          group: "This session",
          care: true,
          icon: <I.trash size={16} />,
          // It can't be undone, so it asks first, in the small dialog every Delete asks in; Enter there keeps it.
          onSelect: () => setDeleting(here),
        },
      );
    }
    // Your bots by name: a press opens its chat.
    if (showBots) for (const b of liveBots(botRows({ bots, servers, serverBots }))) items.push({ id: `bot-${b.id}`, label: b.name, group: "Bots", icon: <BotFace face={b.face} size={16} />, hint: b.paused ? "Paused" : undefined, keywords: ["bot", b.job.slice(0, 80)], onSelect: () => go({ kind: "bot", ...ofRow(b.id) }) });
    // Your group chats by name, under the bots.
    if (showBots) for (const g of liveGroups(botGroups)) items.push({ id: `group-${g.id}`, label: g.name, group: "Bots", icon: <BotFace face={bots.find((b) => b.id === g.leadId)?.face} size={16} />, hint: "Group chat", keywords: ["group", "bots"], onSelect: () => go({ kind: "group", id: g.id }) });
    for (const p of projects) if (isOwnProject(p)) items.push({ id: `p-${p.id}`, label: `New session in ${p.name}`, group: "Projects", icon: <I.folder size={16} />, onSelect: () => go({ kind: "home", projectId: p.id }) });
    for (const a of agents) items.push({ id: `a-${a.id}`, label: `Edit ${a.name}`, group: "Team", icon: <I.edit size={16} />, onSelect: () => setAgentDialog({ open: true, agent: a }) });
    lastCommands.current = items;
    return items;
    // New session and New routine read where you are and your last project, so they're here too.
  }, [menu, ...[threads, projects, agents, providers, current, here, hereThere, sidebar, view, lastProject, keysSeen, face, sideFocus, bots, botGroups, showBots, pauseMenu?.title].map(whileOpen)]);
  const besidePicks = useMemo<SearchItem[]>(
    () =>
      besideOf === null
        ? []
        : threads
            .filter((t) => !t.archived && !t.security && t.id !== current?.id && t.id !== besideThread?.id)
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .slice(0, 200)
            .map((t) => ({ ...sessionRow(t, projects.find((p) => p.id === t.projectId)?.name, agentOf(t.agent, agents, providers).name), id: `b-${t.id}`, group: "Open beside it", onSelect: () => openBeside(t.id, besideOf) })),
    [besideOf, threads, projects, agents, providers, current, besideThread, view],
  );

  if (!ready) return <Boot label={connected ? "Opening" : "Starting the engine"} cover={FIRST} />;

  // The first-time setup, and for the moment it takes to leave the same one over the app, which is mounted under it (Setup.tsx).
  const setup = setupIs.up && (
    <Boundary key={`setup-${setupIs.n}`} label="Setup" place="page">
      <Suspense fallback={<Boot label="Opening" still cover={cover} />}>
        <Setup cover={cover} leaving={setupIs.over} onDone={() => setView({ kind: "home" })} onGone={() => endSetup(setupIs.n)} />
      </Suspense>
    </Boundary>
  );
  if (!onboarded)
    return (
      <>
        {setup}
        <Toaster className="lc-toaster" />
        <Tips />
        <WordsMenu />
      </>
    );

  return (
    <>
    <div className="lc-app" data-sidebar={sidebar || undefined} data-pop={pop ?? undefined}>
      {still.hidden}
      {still.scene}
      {/* The app stays under Settings, which opens over it as a pop-up (below); while it's open nothing under it takes the keyboard. */}
      {(
        <>
          <div ref={side} className="lc-side" inert={settings || undefined}>
            <Sidebar
              place={listAt}
              pop={pop}
              onPop={setPop}
              onPlace={openPlace}
              shown={sidebar}
              onShown={toggleList}
              onNewThing={newThing}
              newOn={view.kind === "home" && !settings && (face === "code" || (face === "design" && designTabs.at === HOME_TAB)) ? face : null}
              onSearch={() => (setBesideOf(null), setMenu(true))}
              // Back and Forward walk Liner Code's places; Liner Design shows its own tabs over Home and a session alike, so there they rest.
              onBack={face === "code" && trail.current.back.some(stillThere) ? goBack : undefined}
              onForward={face === "code" && trail.current.forward.some(stillThere) ? goForward : undefined}
              sessions={{
                // Lit only while Liner Code draws it: Design and Security keep a Code session as the view under their own page.
                current: view.kind === "session" && face === "code" ? view.id : null,
                beside: face === "code" ? besideThread?.id : undefined,
                onOpen: (id) => openSession(id),
                onNew: newSession,
                onPutAway: leave,
                // Carry on's project: Home's, else the session's on screen, else the one you were last in.
                recentProject: view.kind === "home" ? (view.projectId ?? lastProject) : here?.projectId || lastProject,
                onCarryOn: (projectId, text) => go({ kind: "home", projectId, prompt: { text, at: Date.now() } }),
              }}
              currentBot={view.kind === "bot" && !settings ? (shownOn ? rowOf(view.id, shownOn.id) : view.id) : null}
              onBot={(row) => go({ kind: "bot", ...ofRow(row) })}
              firstBotOn={view.kind === "firstbot" && !settings}
              currentGroup={view.kind === "group" && !settings ? view.id : null}
              onGroup={(id) => go({ kind: "group", id })}
              design={
                // Your designs, as Code lists its sessions. The open design's lean, pages and layers are on the sheet beside its
                // canvas, never here; the open tabs are the top row's title menu and ⌃Tab.
                <Boundary label="Designs" quiet>
                  <Suspense fallback={null}>
                    <div className="lc-sb-face" onClickCapture={pressIn("design")} onKeyDownCapture={pressIn("design")}>
                      <DesignDrawer shown={(sidebar || pop === "design") && !settings} away={face !== "design" || !keptOnFaceChange(view.kind)} />
                    </div>
                  </Suspense>
                </Boundary>
              }
              security={
                <Boundary label="Liner Security" quiet>
                  <Suspense fallback={null}>
                    <div className="lc-sb-face" onClickCapture={pressIn("security")} onKeyDownCapture={pressIn("security")}>
                      {/* Its list lights nothing while another face's page or a page of the app's is up. */}
                      <SecuritySide away={face !== "security" || !keptOnFaceChange(view.kind)} />
                    </div>
                  </Suspense>
                </Boundary>
              }
              rail={{
                bots: liveBots(bots).length,
                needs: railNeeds,
                done: railDone,
                onApp: (id) => leaveBotSettings() && setView({ kind: "app", id, back: view.kind === "app" ? view.back : view }),
                appOn: view.kind === "app" && !settings ? view.id : null,
                onLibrary: () => (view.kind === "library" && !settings ? setView({ kind: "library", at: Date.now() }) : showLibrary()),
                libraryOn: view.kind === "library" && !settings,
                onInbox: () => go({ kind: "inbox" }),
                inboxOn: view.kind === "inbox" && !settings,
                onRoutines: () => setView({ kind: "routines" }),
                routinesOn: view.kind === "routines" || view.kind === "routine",
                onSettings: () => (setPop(null), setSettings(true)),
                onAddons: showAddons,
                onUsage: () => go({ kind: "usage" }),
                onNewGroup,
                onNear: nearPlace,
              }}
            />
          </div>
          {/* The list's edge, to drag it wider or narrower (side-width.ts). */}
          <SideRail off={!sidebar || settings} />
          <main ref={paper} className="lc-paper" key={view.kind === "session" || view.kind === "bot" || view.kind === "group" ? "s" : view.kind} data-two={(view.kind === "session" && face === "code" && split) || undefined} inert={settings || undefined}>
            {still.backdrop}
            {/* A page or session whose code didn't load (or that broke) says so in its place, and the sidebar goes on; another page tries again. */}
            <Boundary label={view.kind === "session" ? "This session" : view.kind === "bot" || view.kind === "group" ? "This chat" : "This page"} quiet place="page" resetKey={`${face}:${view.kind}:${view.kind === "session" || view.kind === "bot" || view.kind === "group" ? view.id : ""}`}>
            {/* Said only past the 300ms React keeps a fallback up for once it has shown one (early.ts), or a quick load would flash it. */}
            <Suspense fallback={<div className="lc-diff-wait"><Late ms={350}><span className="l-shimmer">Opening</span></Late></div>}>
            {face === "security" && (view.kind === "home" || view.kind === "session") ? (
              // Liner Security: its Overview, Findings, Projects, Start a scan, or a scan's session. A fault in it stays in it.
              <Boundary label="Liner Security">
                <SecurityShell sidebar onSidebar={showSidebar} />
              </Boundary>
            ) : face === "design" && (view.kind === "home" || view.kind === "session") ? (
              // Liner Design: its tabs, Design Home or a design on its canvas. A fault in it stays in it: the sidebar and the Code face go on working.
              <Boundary label="Liner Design">
                <DesignShell sidebar onSidebar={showSidebar} onNewAgent={newAgent} />
              </Boundary>
            ) : view.kind === "session" && current ? (
              split ? (
                // Two sessions at once (Split right, Split down, Open beside): each has its header, its composer and its panels; keys go to the one you're in.
                <Halves box={besides} way={wayOf(view)} part={view.part} keys={sideFocus} bring={bring} onPart={(part) => inSplit({ part })} onSide={pickSide}>
                  <Session key={current.id} thread={current} sidebar onSidebar={showSidebar} onNewAgent={newAgent} onOpenSession={steadyOpen} onRoutine={routineAt[0]} splits keys={sideFocus === 0} onCloseSide={closeAt[0]} />
                  {besideThread ? (
                    <Session key={besideThread.id} thread={besideThread} sidebar onSidebar={showSidebar} onNewAgent={newAgent} onOpenSession={steadyOpen} onRoutine={routineAt[1]} splits keys={sideFocus === 1} onCloseSide={closeAt[1]} />
                  ) : half === "new" ? (
                    <div className="lc-half-new">
                      <HalfHead onClose={closeAt[1]} />
                      <Home
                        projectId={halfProject ?? current.projectId}
                        onProject={setHalfProject}
                        onStarted={(id) => {
                          const t = getState().threads.find((x) => x.id === id);
                          if (t) setLastProject(t.projectId);
                          fillHalf(id);
                        }}
                        onCompare={(id) => setView({ kind: "compare", id })}
                        sidebar
                        onSidebar={showSidebar}
                        onNewAgent={newAgent}
                      />
                    </div>
                  ) : (
                    <HalfPick open={current} onNew={() => (setHalfProject(undefined), inSplit({ other: "new" }))} onPick={fillHalf} onClose={closeAt[1]} />
                  )}
                </Halves>
              ) : (
              <Session key={current.id} thread={current} sidebar onSidebar={showSidebar} onNewAgent={newAgent} onOpenSession={steadyOpen} onRoutine={routineAt[0]} splits />
              )
            ) : view.kind === "session" ? (
              // Not in the window yet (COMING_MS above): its place stays empty for it, never Home for a moment.
              null
            ) : view.kind === "bot" ? (
              // A bot's chat, its page beside it: that server's own, for one that lives there. Gone (deleted), it hands back to Home (above).
              shownOn ? (
                <ServerPage
                  key={shownOn.id}
                  server={shownOn}
                  bot={thereOnly({ bots, servers, serverBots }).find((b) => b.id === view.id && b.lives!.on === shownOn.id) ?? shownBot}
                  show={{ bot: view.id, ...(readShow({ bot: view.id, page: view.page })?.page ? { page: view.page } : {}) }}
                  before={shownBot && shownChat && <BotChat key={shownBot.id} bot={shownBot} chat={shownChat} sidebar onSidebar={showSidebar} />}
                  sidebar={sidebar}
                  onShow={(s) => go({ kind: "bot", id: s.bot, at: shownOn.id, ...(s.page ? { page: s.page } : {}) })}
                  onGo={(at, id) => go({ kind: "bot", id, ...(at ? { at } : {}) })}
                />
              ) : shownBot && shownChat ? (
                <Opening.Provider value={!listed && shownBot.lives?.state === "gone" ? { id: shownBot.lives.on, name: shownBot.lives.name } : undefined}>
                  <BotChat key={shownBot.id} bot={shownBot} chat={shownChat} sidebar onSidebar={showSidebar} />
                </Opening.Provider>
              ) : shownBot ? (
                // Its chat not in yet (the engine still sending it): the pill and a quiet line, never a blank page.
                <BotWaits bot={shownBot} />
              ) : null
            ) : view.kind === "firstbot" ? (
              <MainSetup sidebar={sidebar} onSidebar={showSidebar} onMade={(id) => ((madeBot.current = id), go({ kind: "bot", id }))} />
            ) : view.kind === "group" ? (
              // A group chat. Ended, it hands back to Home (above); End itself goes to New with an Undo.
              shownGroup && shownGroupChat ? <GroupChat key={shownGroup.id} group={shownGroup} chat={shownGroupChat} sidebar onSidebar={showSidebar} onEnded={() => go({ kind: "home" })} onOpen={(id) => go({ kind: "group", id })} /> : shownGroup ? <GroupWaits group={shownGroup} /> : null
            ) : view.kind === "library" ? (
              // Drawn anew from the sidebar's Library row, so a press there from a thing opened comes back to the list.
              <LibraryPage key={view.at} part={view.part ?? "made"} onPart={(part) => setView((v) => (v.kind === "library" ? { kind: "library", at: v.at, ...(part === "addons" ? { part } : {}) } : v))} onMake={() => void createAddon()} sidebar onSidebar={showSidebar} onAsk={(text) => go({ kind: "home", prompt: { text, at: Date.now() } })} onOpenSession={steadyOpen} />
            ) : ROUTINES_ON && view.kind === "routines" ? (
              <RoutinesPage sidebar onSidebar={showSidebar} onNew={() => editRoutine()} onEdit={(id) => editRoutine(id)} onOpenRun={openRun} />
            ) : ROUTINES_ON && view.kind === "routine" ? (
              <Suspense fallback={<div className="lc-diff-wait"><span className="l-shimmer">Opening the routine</span></div>}>
                <RoutineBuilder key={view.id ?? "new"} id={view.id} projectId={view.projectId} onClose={() => setView(view.back ?? { kind: "routines" })} onOpenRun={openRun} />
              </Suspense>
            ) : view.kind === "compare" ? (
              <Compare id={view.id} sidebar onSidebar={showSidebar} onOpen={(id) => openSession(id)} onDone={(id) => openSession(id)} />
            ) : view.kind === "inbox" ? (
              <Inbox key={`${view.tab ?? ""}${view.pick ?? ""}`} sidebar onSidebar={showSidebar} pick={view.pick} tab={view.tab} />
            ) : view.kind === "usage" ? (
              <Usage sidebar onSidebar={showSidebar} />
            ) : view.kind === "app" ? (
              <AppPage
                key={view.id}
                id={view.id}
                back={view.back?.kind === "session" ? (threads.find((t) => t.id === (view.back as { id: string }).id)?.title ?? "Back") : view.back?.kind === "library" ? (view.back.part ? "Add-ons" : "Library") : view.back?.kind === "compare" ? "Comparison" : view.back?.kind === "usage" ? "Usage" : view.back?.kind === "routines" ? "Routines" : "Home"}
                onBack={() => setView(view.back ?? { kind: "home" })}
                sidebar
                onSidebar={showSidebar}
              />
            ) : (
              <Home
                projectId={view.kind === "home" ? (view.projectId ?? lastProject) : undefined}
                onProject={(id) => {
                  setLastProject(id);
                  setView({ kind: "home", projectId: id });
                }}
                onStarted={(id) => {
                  // Read now: Home's start() holds the render it began in, before this session existed.
                  const t = getState().threads.find((x) => x.id === id);
                  if (t) setLastProject(t.projectId);
                  openSession(id);
                }}
                onCompare={(id) => setView({ kind: "compare", id })}
                startMode={view.kind === "home" ? view.mode : undefined}
                startPrompt={view.kind === "home" ? view.prompt : undefined}
                sidebar
                onSidebar={showSidebar}
                onNewAgent={() => setAgentDialog({ open: true })}
                onBot={showBots ? (id) => go({ kind: "bot", id }) : undefined}
                onGroup={(id) => ((madeGroup.current = id), go({ kind: "group", id }))}
                startGroup={view.kind === "home" ? view.group : undefined}
              />
            )}
            </Suspense>
            </Boundary>
          </main>
          {/* The window's four buttons stand over the page's top row while the list is hidden, and that row drags the window: this keeps the part under them out of it. After the page, as the last word on a spot is the one that counts. */}
          <i className="lc-wb-hole" aria-hidden />
          {/* And the rail's icons: a bot's settings have a top row that reaches the first of them. */}
          <i className="lc-rail-hole" aria-hidden />
          {face === "design" && (view.kind === "home" || (view.kind === "session" && current)) && (
            <Boundary label="Liner Design's introduction" shown={false}>
            <Suspense fallback={null}>
              <DesignIntro agent={view.kind === "session" && current ? agentOf((here ?? current).agent, agents, providers).name : undefined} />
            </Suspense>
            </Boundary>
          )}
        </>
      )}
      {settingsLife.mounted && (
        // Its own code loads apart (early.ts): one that didn't load says so over the window, with Try again and Close.
        // Shut, it stays for its fade (a dialog's 160ms, usePresence) and then goes.
        <Boundary label="Settings" quiet place="float" onClose={closeSettings}>
          <Suspense fallback={null}>
            <Settings onClose={closeSettings} onAgent={editAgent} onOpen={openFromSettings} closing={settingsLife.closing} />
          </Suspense>
        </Boundary>
      )}
      {!connected && (
        <div className="lc-offline" role="status">
          <span className="l-shimmer">Reconnecting to the engine</span>
        </div>
      )}
      <Search
        open={menu}
        onOpenChange={setMenu}
        items={besideOf === null ? commands : besidePicks}
        only={besideOf !== null}
        placeholder={besideOf === null ? "Search sessions, messages, files and commands" : "Find a session to open beside it"}
        here={here?.id}
        onSession={openSession}
        onBeside={view.kind === "session" && face === "code" ? (id) => openBeside(id, besideSideOf(besideThread?.id, sideFocus)) : undefined}
        onFile={openFile}
      />
      {/* Loaded the first time it opens (or at idle before), then kept, so it closes as it always has. */}
      {agentEver.current && (
        // Its code loads apart: one that didn't load says so over the window while it's asked for, never takes the window with it.
        <Boundary label="The agent dialog" quiet place="float" shown={agentDialog.open} onClose={() => setAgentDialog({ open: false })}>
          <Suspense fallback={null}>
            <AgentDialog open={agentDialog.open} agent={agentDialog.agent} onClose={() => setAgentDialog({ open: false })} />
          </Suspense>
        </Boundary>
      )}
      {/* The card that brings in other tools' sessions, asked for from the list's menus or ⌘K. */}
      <ImportAsk />
      {/* What a release brings, asked for from its card over the list's foot and from What's new. */}
      <PatchNotes />
      {deleting && <DeleteSession thread={deleting} onClose={deleteAsked} onGone={() => leave(deleting.id)} />}
      {botDialog && !(noBots && !botDialog.edit) && (
        <Boundary label="New bot" quiet place="float" onClose={() => setBotDialog(null)}>
          <Suspense fallback={null}>
            <NewBot edit={botDialog.edit ? bots.find((b) => b.id === botDialog.edit) : undefined} onClose={() => setBotDialog(null)} onMade={(id) => !botDialog.edit && ((madeBot.current = id), go({ kind: "bot", id }))} />
          </Suspense>
        </Boundary>
      )}
      {placesDialog && (
        <Boundary label="Where bots live" quiet place="float" onClose={() => setPlacesDialog(null)}>
          <Suspense fallback={null}>
            {placesDialog.add === "instabox" ? (
              <InstaboxDialog stays onClose={() => setPlacesDialog(null)} onOwn={() => setPlacesDialog({ add: true })} onOpenBox={(id) => openEnvPage(id, "keys")} />
            ) : (
              <BotPlaces add={placesDialog.add} onClose={() => setPlacesDialog(null)} />
            )}
          </Suspense>
        </Boundary>
      )}
      <InstaboxLate />
      {servers.length > 0 && (
        <Boundary label="The move" quiet place="float">
          <Suspense fallback={null}>
            <MoveHost />
          </Suspense>
        </Boundary>
      )}
      {servers.length > 0 && (
        <Boundary label="Always on" quiet place="float">
          <Suspense fallback={null}>
            <KeepHost />
          </Suspense>
        </Boundary>
      )}
      {importing && (
        <Boundary label="Import bots" quiet place="float" onClose={() => setImporting(null)}>
          <Suspense fallback={null}>
            <ImportBots ways={importing.ways} onClose={() => setImporting(null)} onOpen={(id) => go({ kind: "bot", id })} />
          </Suspense>
        </Boundary>
      )}
      {bringing && (
        <Boundary label="Bring your bots" quiet place="float" onClose={() => setBringing(false)}>
          <Suspense fallback={null}>
            <BringBots onClose={() => setBringing(false)} onOpen={(id) => go({ kind: "bot", id })} />
          </Suspense>
        </Boundary>
      )}
      {still.host}
      <Boundary label="The scans in the background" quiet place="float">
        <Suspense fallback={null}>
          <ScanDock />
        </Suspense>
      </Boundary>
      <Boundary label="An app asking first" quiet place="float">
        <Suspense fallback={null}>
          <AppAsk />
        </Suspense>
      </Boundary>
      <Toaster className="lc-toaster" />
      <Tips />
      <WordsMenu />
    </div>
    {setup}
    </>
  );
}
