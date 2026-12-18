/*
  Liner Code. The window is one ground: the sidebar beside Home, a session or Usage, with
  nothing drawn between them. ⌘K reaches everything; the shell's menu bar sends the same commands.
*/
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AgentProfile, PanelPlace, RoutineRun, SessionMode, Thread } from "@contracts";
import { CREATE_ADDON_ASK, isOwnProject, ROUTINES_ON } from "@contracts";
import { CommandMenu, type CommandItem } from "@liner/pro/command-menu/command-menu";
import { Toaster, toast } from "@liner/components/toast/toast";
import { Tips } from "./Tips";
import { Boundary } from "./Boundary";
import { Backdrop, Scene } from "./Backdrop";
import { bridge, onCommand } from "./bridge";
import { EngineAway, getState, onNotify, onStream, RpcError, rpc, startEngine, useEngine } from "./engine";
import { useLoadWatch } from "./LoadWatch";
import { Home } from "./Home";
import { I } from "./icons";
import { ACCESS_LEVELS, agentOf, ago, markOf, openWork, threadModel } from "./model";
import { SessionMark } from "./SideList";
import { SideRail } from "./SideRail";
import { Session, showAppTab, showBelow } from "./Session";
import { applyLook, entering, readLook } from "./look";
import { SidebarHidden, usePresence, useSteady, type SidebarHiddenBar } from "./ui";
import { MOTION } from "./motion";
import { needsYou, Sidebar } from "./Sidebar";
import { reviewHeld, statusKind } from "./session-state";
import { early, lazyAgain } from "./early";
// The builder brings Liner's workflow canvas; it loads when you first edit a routine.
const RoutineBuilder = lazyAgain(() => import("./RoutineBuilder").then((m) => m.RoutineBuilder));
// Settings, Usage and the Library load once the app has started and is idle (App, below): early.ts.
const SettingsScreen = early(() => import("./Settings").then((m) => m.Settings));
const UsageScreen = early(() => import("./Usage").then((m) => m.Usage));
const LibraryScreen = early(() => import("./LibraryPage").then((m) => m.LibraryPage));
const Settings = SettingsScreen.View;
// The Add-ons page and the agent dialog open now and then: they load at idle too, never with launch.
const AddonsScreen = early(() => import("./AddonsPage").then((m) => m.AddonsPage));
const AddonsPage = AddonsScreen.View;
const AgentScreen = early(() => import("./AgentDialog").then((m) => m.AgentDialog));
const AgentDialog = AgentScreen.View;
// The Add-ons page shows Settings › Add-ons' own list.
const Setup = lazyAgain(() => import("./Setup").then((m) => m.Setup));
const Usage = UsageScreen.View;
const LibraryPage = LibraryScreen.View;
const RoutinesPage = lazyAgain(() => import("./Routines").then((m) => m.RoutinesPage));
const Compare = lazyAgain(() => import("./Compare").then((m) => m.Compare));
// Inbox, from the sidebar's foot: never with launch, fetched at idle with Settings (below), so the first open doesn't wait on it.
const InboxScreen = early(() => import("./Inbox").then((m) => m.Inbox));
const Inbox = InboxScreen.View;
import { keepDock, keptDock, SURFACES, type SurfaceId, type Tab } from "./Surfaces";
import { openTab } from "./dock";
import { openSurface } from "./TopBar";
import { showDetails } from "./pinned";
import { askPicker } from "./pr-pick";
import { AppPage } from "./Addon";
import { AppModelHost } from "./AppModel";
import { startAgentBrowser } from "./agentBrowser";
import { startDesigns } from "./Design";
import { HiddenBrowsers } from "./Browser";
import { is, matches, MENU_COMMANDS, menuKeys, pressed, setBindings, shortcutOf } from "./keymap";
import { currentTab, faceKept, getFace, HOME_TAB, openTab as openDesignTab, setFace, showTab, tabKey, toggleFace, useFace, useTabs } from "./face";
import { openLibrary } from "./design/library-nav";
import { designOnScreen, keptOnFaceChange, shownSessions } from "./face-pages";
import { besideSideOf, besideView } from "./beside";
import { keptRead, keptWrite, textRead, wordRead, wordWrite } from "./kept.ts";
// Liner Design's face: its tabs, Design Home and the canvas load the first time the window shows them.
const DesignShell = lazyAgain(() => import("./design/Shell").then((m) => m.DesignShell));
// Its sidebar body, your designs (the design's own lean, pages and layers are on the sheet, in the face), loads with it, never for someone who stays in Code.
const DesignDrawer = lazyAgain(() => import("./design/Drawer").then((m) => m.DesignDrawer));
/** Liner Design's session helpers, loaded only when the Design face is (or is about to be) up. */
const designSession = () => import("./design/session");
// Its first-open sheet, over whichever of the two shows.
// Liner Security's face and its sidebar body: loaded the first time the window shows Security, never for someone who doesn't.
const SecurityShell = lazyAgain(() => import("./security/Shell").then((m) => m.SecurityShell));
const SecuritySide = lazyAgain(() => import("./security/Side").then((m) => m.SecuritySide));
// The scans of pull requests and issues running in the background, bottom right, on every face.
const ScanDock = lazyAgain(() => import("./security/ScanDock").then((m) => m.ScanDock));
// An app outside Liner Code asking first, or signing in (Liner MCP), bottom right above the scans, on every face.
const AppAsk = lazyAgain(() => import("./AppAsk").then((m) => m.AppAsk));
const DesignIntro = lazyAgain(() => import("./design/Intro").then((m) => m.DesignIntro));
import * as os from "./os";
import { watchJumpHints } from "./jump-hints";
import { markUnread, stopShows, unreadRow } from "./row-menu";
import { anyModal, MODAL } from "./menu-keys";
import { toastRight } from "./toast-place";
import { DeleteSession } from "./DeleteSession";
import { BotFace } from "./bots/Face";
import { botAsks, liveBots } from "./bots/words";
import { liveGroups } from "./bots/groups";
import { watchHere } from "./bots/away-time";
import { PLACES_EVENT } from "./bots/places-nav";
import { placeOpenThere, takePlaceOpen, type PlaceOpenKept } from "./place";
// A bot's chat and New bot load the first time one is opened, never for someone with no bot.
const BotChat = lazyAgain(() => import("./bots/BotChat").then((m) => m.BotChat));
const BotWaits = lazyAgain(() => import("./bots/BotChat").then((m) => m.BotWaits));
const GroupChat = lazyAgain(() => import("./bots/GroupChat").then((m) => m.GroupChat));
const GroupWaits = lazyAgain(() => import("./bots/GroupChat").then((m) => m.GroupWaits));
const NewBot = lazyAgain(() => import("./bots/NewBot").then((m) => m.NewBot));
// Your server's parts (bots step 5) load when a window looks at a server, or Where bots live opens.
const PlaceStrip = lazyAgain(() => import("./bots/Places").then((m) => m.PlaceStrip));
const PlaceAway = lazyAgain(() => import("./bots/Places").then((m) => m.PlaceAway));
const BotPlaces = lazyAgain(() => import("./bots/BotPlaces").then((m) => m.BotPlaces));

/** ⌘K's row that asks before a session is deleted for good: it opens the small dialog every Delete asks in (DeleteSession.tsx). */
const DELETE_ASK = "Delete this session";

type View = { kind: "home"; projectId?: string; mode?: SessionMode; prompt?: { text: string; at: number }; /** The Bots +'s New group chat, when it was asked: With bots, the Helper on. */ group?: number } | { kind: "addons"; at?: number } | { kind: "session"; id: string; beside?: string } | { kind: "library"; at?: number } | { kind: "usage" } | { kind: "routines" } | { kind: "routine"; id?: string; projectId?: string; back?: View } | { kind: "compare"; id: string } | { kind: "app"; id: string; back?: View } | { kind: "inbox"; pick?: string; tab?: "pr" | "issue" } | { kind: "bot"; id: string } | { kind: "group"; id: string };

/** The same place: the same kind of screen, and the same session, app or comparison on it. */
const samePlace = (a: View, b: View) => a.kind === b.kind && ("id" in a ? a.id : undefined) === ("id" in b ? b.id : undefined);
/** A place as Back and Forward keep it: Home without the mode and words it opened with (Create add-on's), so going back doesn't start that again. */
const trailed = (v: View): View => (v.kind === "home" ? { kind: "home", projectId: v.projectId } : { ...v });

/** A kept place is trusted only for its outer kind, the words the View type names: a corrupted value starts at Home instead of passing its cast into the code. */
const VIEW_KINDS = ["home", "addons", "session", "library", "usage", "routines", "routine", "compare", "app", "inbox", "bot", "group"];
/**
  Pull requests and Issues became one Inbox (2026-12-11): a place kept from before opens Inbox on that kind, the pull request it
  showed picked. The board of sessions that stood where the Library is went on 2026-12-15: a place kept from it opens Home.
*/
const OLD_KINDS = ["prs", "issues", "wall"];
const isView = (v: unknown): v is View => {
  const kind = typeof v === "object" && v !== null ? (v as { kind?: unknown }).kind : undefined;
  return typeof kind === "string" && (VIEW_KINDS.includes(kind) || OLD_KINDS.includes(kind));
};
const inboxOf = (v: View): View => {
  const old = v as unknown as { kind: string; pick?: unknown };
  if (old.kind === "prs") return { kind: "inbox", tab: "pr", ...(typeof old.pick === "string" && old.pick ? { pick: `pr:${old.pick}` } : {}) };
  if (old.kind === "issues") return { kind: "inbox", tab: "issue" };
  if (old.kind === "wall") return { kind: "home" };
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
  { root: ".lc-side:not([inert])", first: [".lc-sl-row[aria-current='page'] .lc-sl-pick", ".lc-sb-row[aria-current='page'] .lc-sb-pick", ".lc-sl-pick", ".lc-sb-pick", "button"] },
  { root: ".lc-thread .lc-scroll", first: [] },
  { root: ".lc-composer", first: ["textarea"] },
  { root: ".lc-panel", first: [".lc-surface:not([hidden]) textarea", ".lc-surface:not([hidden]) :is(input, select, button, [tabindex='0'])", "[role='tab'][aria-selected='true']"] },
  { root: ".ld-cv", first: ["[tabindex='0']", "button"] },
  { root: ".ld-dock", first: ["textarea", "button"] },
  { root: ".ls-scroll", first: ["button", "input", "a"] },
  { root: ".lf-x", first: ["button", "input", "textarea"] },
];
const lastIn = new Map<number, HTMLElement>();
const shows = (el: Element | null | undefined): el is HTMLElement => el instanceof HTMLElement && el.isConnected && el.checkVisibility();
const focusable = (el: Element | null | undefined): el is HTMLElement => shows(el) && el.tabIndex >= 0 && !el.matches(":disabled, [aria-disabled='true']") && !el.closest("[inert]");
const hasOpenModal = () => anyModal(document.querySelectorAll(MODAL));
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
    if (!shows(root)) continue;
    const kept = lastIn.get(i);
    const target = (focusable(kept) && root.contains(kept) && areaOf(kept) === i ? kept : undefined) ?? AREAS[i].first.map((q) => [...root.querySelectorAll(q)].find((el): el is HTMLElement => focusable(el) && areaOf(el) === i)).find(Boolean) ?? root;
    // The thread's scroller takes the keyboard too, so the arrows and Page Down read it.
    if (target === root && !root.hasAttribute("tabindex")) root.tabIndex = -1;
    target.focus({ preventScroll: target === root });
    return;
  }
}

/** A line of a message around what you searched for, for ⌘K. */
const around = (text: string, q: string) => {
  const at = text.toLowerCase().indexOf(q.toLowerCase().split(/\s+/)[0] ?? "");
  const from = Math.max(0, at - 30);
  const s = text.slice(from, from + 110).replace(/\s+/g, " ").trim();
  return `${from ? "…" : ""}${s}${from + 110 < text.length ? "…" : ""}`;
};
type Hit = { threadId: string; title: string; snippet: string };

/**
  The name while the engine starts, with the app's mark under it where a line of words used to say
  so: the slanted L and its blue stroke (site/public/brand/logo-duotone.svg), the stroke breathing
  while it waits. The label is still there for a screen reader. `still`: it's already in focus, so
  it doesn't come in again.
*/
function Boot({ label, still }: { label: string; still?: boolean }) {
  return (
    <div className="lc-boot" data-drag role="status" aria-label={label}>
      <span className="lc-boot-wm" data-still={still || undefined} aria-hidden>
        Liner Code
      </span>
      <svg className="lc-boot-mark" data-still={still || undefined} viewBox="0 0 64 64" fill="none" aria-hidden>
        <g transform="translate(32 32) skewX(-22) translate(-32 -32)">
          <path className="lc-boot-l" d="M17.6 12H22.9A2.6 2.6 0 0 1 25.5 14.6V40A1.5 1.5 0 0 0 27 41.5H46.4A2.6 2.6 0 0 1 49 44.1V49.4A2.6 2.6 0 0 1 46.4 52H18A3 3 0 0 1 15 49V14.6A2.6 2.6 0 0 1 17.6 12Z" />
          <rect className="lc-boot-bar" x="30.5" y="12" width="10.5" height="40" rx="2.6" />
        </g>
      </svg>
    </div>
  );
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
  const botGroups = useEngine((s) => s.botGroups);
  // The server whose engine this window looks at ("" for this Mac), and its name for the strip and the words below.
  const place = useEngine((s) => s.place);
  const placeName = useEngine((s) => (s.place ? (s.servers.find((x) => x.id === s.place)?.name ?? s.server?.name ?? "your server") : ""));
  const [view, setViewNow] = useState<View>(readView);
  /*
    The bot's or group's chat a switch of place asked for (engine.ts goPlace), read once and taken out of storage so a later reload
    doesn't open it again. Until it has come in, or its time is up, the window waits for it rather than going Home.
  */
  const [placeOpen, setPlaceOpen] = useState<PlaceOpenKept | null>(() => takePlaceOpen(sessionStorage, Date.now()));
  /*
    Where you have been in this window, for Back and Forward (the sidebar's head). Going to another place, or another session, leaves the one you were on behind
    you; a change within a place (Home's project, a session opened beside) does not.
  */
  const trail = useRef<{ back: View[]; forward: View[]; left?: View }>({ back: [], forward: [] });
  const setView = useCallback((next: View | ((v: View) => View)) => {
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
    if (v.kind === "bot") return s.bots.some((b) => b.id === v.id && !b.retired);
    // Nor is a group you ended.
    if (v.kind === "group") return s.botGroups.some((g) => g.id === v.id && !g.ended);
    if (v.kind === "app") return s.addons.some((a) => a.id === v.id && a.panel);
    if (v.kind === "compare") return s.threads.some((t) => t.compare?.id === v.id && !t.archived);
    if (v.kind === "routines") return ROUTINES_ON;
    if (v.kind === "routine") return ROUTINES_ON && (!v.id || s.routines.some((r) => r.id === v.id));
    return true;
  };
  const step = (from: View[], to: View[]) => {
    let v = from.pop();
    while (v && !stillThere(v)) v = from.pop();
    if (!v) return;
    to.push(trailed(view));
    setSettings(false);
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

  useEffect(() => startAgentBrowser(), []);
  // Files dropped where nothing takes them (the composer, the canvas and the panel take theirs) do nothing: the window never navigates to them.
  useEffect(() => {
    const none = (e: DragEvent) => {
      if (e.defaultPrevented || !e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      if (e.type === "dragover") e.dataTransfer.dropEffect = "none";
    };
    window.addEventListener("dragover", none);
    window.addEventListener("drop", none);
    return () => {
      window.removeEventListener("dragover", none);
      window.removeEventListener("drop", none);
    };
  }, []);
  // Settings, Usage, the Library and the pages from the sidebar's foot, fetched while nothing else is going on, a moment after the app is up.
  useEffect(() => {
    if (!ready || !onboarded) return;
    const idle = (fn: () => void) => (typeof requestIdleCallback === "function" ? requestIdleCallback(fn, { timeout: 4000 }) : window.setTimeout(fn, 0));
    const t = window.setTimeout(() => idle(() => void Promise.all([SettingsScreen.fetch(), UsageScreen.fetch(), LibraryScreen.fetch(), AddonsScreen.fetch(), AgentScreen.fetch(), InboxScreen.fetch()]).catch(() => {})), 1500);
    return () => clearTimeout(t);
  }, [ready, onboarded]);
  useEffect(() => startDesigns(), []);
  useEffect(() => {
    startEngine();
    applyLook(readLook());
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => readLook().theme === "system" && applyLook(readLook());
    mq.addEventListener("change", follow);
    // Reduce transparency turned on or off: the see-through window goes solid or comes back (look.ts, lessGlass).
    const glass = matchMedia("(prefers-reduced-transparency: reduce)");
    const again = () => applyLook(readLook());
    glass.addEventListener("change", again);
    return () => {
      mq.removeEventListener("change", follow);
      glass.removeEventListener("change", again);
    };
  }, []);
  // A command with no catch of its own (Pin, Stop, a rename) says when the engine turned it down, rather than nothing happening.
  useEffect(() => {
    const on = (e: PromiseRejectionEvent) => {
      if (!(e.reason instanceof RpcError)) return;
      e.preventDefault();
      if (!(e.reason instanceof EngineAway)) toast.error(e.reason.message);
    };
    window.addEventListener("unhandledrejection", on);
    return () => window.removeEventListener("unhandledrejection", on);
  }, []);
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
      if (detail && "securityThreadId" in detail) setSecThreadId(detail.securityThreadId);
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
  // The two sides' boxes: F6 moves through the areas of the side you're in.
  const besides = useRef<HTMLDivElement>(null);
  // At Quick motion a view you open shows as it is, in its first frame (look.ts, entering): another
  // session, Home, the Library, Usage, a page. Settings opens over them as a pop-up, so they stay as they are under it.
  const paper = useRef<HTMLElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const opened = `${face}:${view.kind}:${current?.id ?? ("id" in view ? view.id : "")}:${besideThread?.id ?? ""}`;
  useLayoutEffect(() => entering(paper.current), [opened, ready, onboarded]);
  useLayoutEffect(() => entering(side.current), [ready, onboarded]);
  const sideEl = () => (besideThread ? besides.current?.children[sideFocus] : undefined) ?? document;
  // A press or focus in a side gives it your keys. A menu or a Pop opened from a side is portaled out
  // of both (React still passes its events up through here): it leaves the keys where they are.
  const pickSide = (box: HTMLElement, target: EventTarget) => {
    const i = [...box.children].findIndex((c) => c.contains(target as Node));
    if (i >= 0) setSideFocus(i);
  };
  // The bot on screen, and its chat; a bot deleted (here or in another window) hands back to Home, in its place.
  const shownBot = view.kind === "bot" ? bots.find((b) => b.id === view.id && !b.retired) : undefined;
  const shownChat = shownBot ? chats.find((c) => c.id === shownBot.threadId) : undefined;
  // A bot just made opens before its own event reaches this window: wait for that one rather than send it to Home.
  const madeBot = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || view.kind !== "bot" || shownBot) return;
    if (view.id === madeBot.current && !bots.some((b) => b.id === view.id)) return;
    if (view.id === placeOpen?.id) return;
    setViewNow({ kind: "home" });
  }, [ready, view, shownBot, bots, placeOpen]);
  // The group chat on screen, and its chat; an ended one (here, by its lead's deletion, in another window) hands back to Home.
  const shownGroup = view.kind === "group" ? botGroups.find((g) => g.id === view.id && !g.ended) : undefined;
  const shownGroupChat = shownGroup ? chats.find((c) => c.id === shownGroup.threadId) : undefined;
  // A group just made opens before its own event reaches this window: wait for that one rather than send it to Home.
  const madeGroup = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || view.kind !== "group" || shownGroup) return;
    if (view.id === madeGroup.current && !botGroups.some((g) => g.id === view.id)) return;
    if (view.id === placeOpen?.id) return;
    setViewNow({ kind: "home" });
  }, [ready, view, shownGroup, botGroups, placeOpen]);
  // The chat a switch of place asked for opens as soon as its bot or group is in; past its time the window stays where it is.
  useEffect(() => {
    if (!placeOpen || !ready) return;
    if (placeOpenThere(placeOpen, bots, botGroups)) {
      setPlaceOpen(null);
      // As any other way of opening a bot: to the Code face, with Settings out of the way.
      go({ kind: placeOpen.kind, id: placeOpen.id });
      return;
    }
    const t = window.setTimeout(() => setPlaceOpen(null), Math.max(0, placeOpen.until - Date.now()));
    return () => clearTimeout(t);
  }, [placeOpen, ready, bots, botGroups]);
  // Where bots live, from the Bots + and a bot's home line (bots/places-nav.ts); `add` opens it on Add a server.
  const [placesDialog, setPlacesDialog] = useState<{ add?: boolean } | null>(null);
  useEffect(() => {
    const on = (e: Event) => setPlacesDialog({ add: (e as CustomEvent<{ add?: boolean } | undefined>).detail?.add });
    window.addEventListener(PLACES_EVENT, on);
    return () => window.removeEventListener(PLACES_EVENT, on);
  }, []);
  // New bot, and Change on a bot's page, from anywhere (the sidebar's Bots +, Home, ⌘K, the page's Edit).
  const [botDialog, setBotDialog] = useState<{ edit?: string } | null>(null);
  useEffect(() => {
    const on = (e: Event) => setBotDialog({ edit: (e as CustomEvent<{ edit?: string } | undefined>).detail?.edit });
    window.addEventListener("lc:new-bot", on);
    return () => window.removeEventListener("lc:new-bot", on);
  }, []);
  // A session that went away (removed elsewhere) hands back to the one beside it, or to Home, in its place: Back doesn't lead to it.
  useEffect(() => {
    if (!ready || view.kind !== "session" || current) return;
    forget(view.id);
    setViewNow(besideThread ? { kind: "session", id: besideThread.id } : { kind: "home" });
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
    if (was === face || !ready) return;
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

  // The Dock says how many sessions need you, as the sidebar's pill counts them (statusKind: asking you something;
  // a finished one you haven't read is news, not a need); notifications say which, while you're elsewhere. Pinned ones too,
  // and Liner Security's, which the pill leaves out.
  // A bot whose chat asks you counts once, as a session that asks does.
  // A group chat whose lead asks you counts too, once.
  const askingBots = chats.filter((c) => botAsks(c) && (bots.some((b) => b.threadId === c.id && !b.retired) || botGroups.some((g) => g.threadId === c.id && !g.ended)));
  const needs = threads.filter((t) => statusKind(t) === "needs").length + askingBots.length;
  useEffect(() => bridge.badge(badgeOn ? needs : 0), [needs, badgeOn]);
  // The hidden sidebar's dot and its "N need you" stand in for the sidebar's pill, so they count what it counts: open work that needs you.
  const pillNeeds = threads.filter((t) => openWork(t) && statusKind(t) === "needs").length;
  // The menu bar item says the same, with which sessions, while the window is out of sight.
  const menuBar = useEngine((s) => s.settings.menuBar !== false);
  const live = threads.filter((t) => !t.archived && !t.routine);
  const traySay = JSON.stringify({
    show: menuBar,
    working: live.filter((t) => t.status === "running" || t.agentsAtWork).map((t) => ({ id: t.id, title: t.title })),
    needs: [...live.filter((t) => statusKind(t) === "needs"), ...askingBots].map((t) => ({ id: t.id, title: t.title, waiting: t.status === "waiting" && !reviewHeld(t) })),
    // Every turn going, routines' and side chats' too: ⌘Q asks first while there are any.
    // Agents in the background count: quitting ends them.
    // Another computer's sessions (mirrors) aren't: quitting here ends nothing of theirs.
    running: [...threads, ...sides, ...chats].filter((t) => !t.archived && !t.remote && (t.status === "running" || t.agentsAtWork)).length,
    // Every session waiting on you, the same ones: ⌘Q asks first for those whose request still holds a turn open (the shell looks).
    asking: [...threads, ...sides, ...chats].filter((t) => !t.archived && !t.remote && t.status === "waiting" && !reviewHeld(t) && !t.agentsAtWork).map((t) => t.id),
  });
  useEffect(() => bridge.status(JSON.parse(traySay)), [traySay]);
  useEffect(() => {
    const off = onNotify((e) => {
      // A session counts as on screen only in the face that draws it: either side of Open beside in Code, the tab's in Design, the scan's in Security (face-pages.ts).
      const open = shownSessions(face, view, { besideId: besideThread?.id, designThreadId: designTab?.threadId, secThreadId, botChatId: shownChat?.id ?? shownGroupChat?.id }).includes(e.threadId) && document.hasFocus();
      if (open) return;
      if (notifyOn) bridge.notify(e.title, e.body, e.threadId);
      if (e.kind === "error" && document.hasFocus()) toast.error(e.title, { description: e.body });
    });
    return () => void off();
  }, [view, notifyOn, besideThread?.id, face, designTab?.threadId, secThreadId, shownChat?.id, shownGroupChat?.id]);

  // A session a rule settled says so, with an Undo. Its name is read as it comes, so the listener stays put.
  useEffect(
    () =>
      onStream((e) => {
        if (e.type !== "settled") return;
        const t = getState().threads.find((x) => x.id === e.threadId);
        toast(`Moved ${t?.title ?? "a session"} to Settled`, { description: e.reason, action: { label: "Undo", onClick: () => void rpc("thread.update", { id: e.threadId, done: false }) }, duration: 5000 });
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
      if (getFace() !== "code") setFace("code");
      setView((v) => (v.kind === "home" ? v : { kind: "home" }));
    };
    window.addEventListener("lc:behind-home", on);
    return () => window.removeEventListener("lc:behind-home", on);
  }, []);

  /** Going somewhere from ⌘K, the menu bar or the keys: Settings would otherwise stay over the place you went to. */
  const go = (v: View) => {
    setSettings(false);
    // A session opened by id (a notification, ⌘K, the next one that needs you, the sidebar) goes to the face it belongs to,
    // every time: a scan, fix or question about a finding (Thread.security) to Liner Security's own session page, with its
    // lock; any other session, asked for while Security shows, to Code.
    if (v.kind === "session") {
      // A bot's chat (a notification, ⌘K, the tray, the next that needs you) opens its bot.
      const chat = getState().chats.find((x) => x.id === v.id);
      // A group's chat (it has `bot` too, its lead) opens the group, not the lead's own chat.
      if (chat?.room) {
        if (getFace() !== "code") setFace("code");
        return setView({ kind: "group", id: chat.room });
      }
      // A member's seat in a group (it has `bot` too, the member) is never opened: the group it speaks in is.
      if (chat?.seat) {
        if (getFace() !== "code") setFace("code");
        return setView({ kind: "group", id: chat.seat });
      }
      if (chat?.bot) {
        if (getFace() !== "code") setFace("code");
        return setView({ kind: "bot", id: chat.bot });
      }
      const t = getState().threads.find((x) => x.id === v.id);
      if (t?.security) {
        if (getFace() !== "security") setFace("security");
        void import("./security/store").then((m) => m.goSecurity({ kind: "scan", threadId: t.id }));
        return;
      }
      if (t && getFace() !== "code") setFace("code");
    }
    // A bot lives in Code: opened from Design or Security (⌘K, the tray, a notification), it switches there as a session does.
    if (v.kind === "bot" && getFace() !== "code") setFace("code");
    if (v.kind === "group" && getFace() !== "code") setFace("code");
    setView(v);
  };
  const openSession = (id: string, tab?: Tab) => {
    // Session is no tab since 2026-11-27: a notification or a link that asks for it opens the session with its details card.
    if (tab === "session") showDetails({ session: id });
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
  const leaveLibrary = () => go(libraryBack.current);
  // The usage ring's pop-up at the sidebar's foot opens Usage and cost (UsageRing.tsx).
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
    if (getFace() !== "code") setFace("code");
    go({ kind: "home", projectId: projectId ?? (here?.projectId || lastProject) });
  };
  const addProject = () => void bridge.pickFolder().then((p) => (p ? rpc("project.add", { path: p }).then((x) => go({ kind: "home", projectId: x.id })) : undefined)).catch((e: Error) => toast.error(e.message));
  // Create your add-on (the sidebar's Add-ons menu, the Add-ons page): a new task in Workshop, in the
  // project New session would pick (Scratch when there's none), with an ask written in the
  // box and not sent, so you go on to say what it should be.
  const createAddon = async () => {
    try {
      const have = (id?: string) => (id && projects.some((p) => p.id === id && isOwnProject(p)) ? id : undefined);
      const projectId = have(here?.projectId) ?? have(lastProject) ?? projects.find((p) => p.agent !== "demo" && isOwnProject(p))?.id ?? (await rpc("project.scratch", {})).id;
      setView({ kind: "home", projectId, mode: "creator", prompt: { text: CREATE_ADDON_ASK, at: Date.now() } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  /** The rows as the active sidebar shows them, top to bottom: ⌘1 to ⌘9 and "next that needs you" go by it. */
  const sidebarRows = () => [...document.querySelectorAll<HTMLElement>(".lc-side [data-row]")];
  const sidebarOrder = () => sidebarRows().map((r) => r.dataset.row ?? "");
  // The next session that waits on you, down the sidebar from the one that's open, round to the top.
  const nextNeeds = () => {
    const order = sidebarOrder();
    const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
    // From the side your keys are in, beside another session.
    const from = here ? rank(here.id) : -1;
    const needs = [...threads.filter((t) => t.id !== here?.id && needsYou(t)), ...askingBots.filter((c) => c.id !== shownChat?.id)].sort((a, b) => rank(a.id) - rank(b.id));
    const next = needs.find((t) => rank(t.id) > from) ?? needs[0];
    if (next) {
      setSettings(false);
      openSession(next.id);
    } else toast(here && needsYou(here) ? "Nothing else needs you" : "Nothing needs you", { duration: 2500 });
  };
  /** Opens a surface in the open session's panel, or in its kept panel for when it opens; the Terminal, in its bottom panel. */
  const showSurface = (id: string, tab: SurfaceId) => {
    if (openSurface(id, tab)) return;
    if (tab === "terminal") (showBelow(id), openSession(id));
    // Linked pull requests is Pull request with its picker open, which it takes as it shows (pr-pick.ts).
    else if (tab === "linked") (askPicker(id), openSession(id, "pr"));
    else openSession(id, tab);
  };
  /*
    The title's ··· "Open another session beside it": ⌘K, with the sessions to pick from. The one
    you pick takes the other side (the right, from a session alone), as the sidebar's Open beside does.
  */
  const [besideOf, setBesideOf] = useState<number | null>(null);
  const pickBeside = (side: number) => {
    setBesideOf(side);
    setMenu(true);
  };
  const openBeside = (id: string, side: number) => {
    if (view.kind !== "session") return openSession(id);
    const next = besideView(view.id, besideThread?.id, id, side);
    if (!next) return;
    setSideFocus(next.focus);
    setView({ kind: "session", id: next.id, beside: next.beside });
  };
  /*
    What App hands a session, Settings and their panels, each with one identity for the window's life
    (useSteady: it calls the latest), so Session and Settings, which are memoised, redraw only for
    their own news. Each side of Open beside has its own, reading which session is on it as it's pressed.
  */
  const showSidebar = useCallback(() => setSidebar(true), []);
  // What the header keeps while the sidebar is hidden: the face's New as ⌘N makes it, Search as ⌘K opens it, and the pill's count of what needs you.
  const hiddenNew = useSteady(() => run("new"));
  const hiddenSearch = useSteady(() => (setBesideOf(null), setMenu(true)));
  const hiddenBar = useMemo<SidebarHiddenBar>(() => ({ face, needs: pillNeeds, onNew: hiddenNew, onSearch: hiddenSearch }), [face, pillNeeds, hiddenNew, hiddenSearch]);
  const newAgent = useCallback(() => setAgentDialog({ open: true }), []);
  const closeSettings = useCallback(() => setSettings(false), []);
  const settingsLife = usePresence(settings, MOTION.sheetOut);
  const editAgent = useCallback((agent?: AgentProfile) => setAgentDialog({ open: true, agent }), []);
  const steadyOpen = useSteady(openSession);
  const openFromSettings = useSteady((id: string) => (setSettings(false), openSession(id)));
  const sideThread = (i: number) => (i === 0 ? current : besideThread);
  const routineAt = [useSteady((id?: string) => editRoutine(id, sideThread(0)?.projectId)), useSteady((id?: string) => editRoutine(id, sideThread(1)?.projectId))];
  const besideAt = [useSteady(() => pickBeside(0)), useSteady(() => pickBeside(1))];
  // Closing a side leaves the other one on screen alone.
  const closeAt = [useSteady(() => besideThread && setView({ kind: "session", id: besideThread.id })), useSteady(() => current && setView({ kind: "session", id: current.id }))];
  // Parts that read the state themselves: one element each for the window's life, so App's own redraws pass them by.
  const still = useMemo(() => ({ hidden: <HiddenBrowsers />, scene: <Scene />, backdrop: <Backdrop />, host: <AppModelHost /> }), []);
  const copy = (text: string, what: string) =>
    void navigator.clipboard.writeText(text).then(
      () => toast(`Copied ${what}`, { description: text, duration: 2500 }),
      () => toast.error(`Couldn't copy ${what}`),
    );

  // Menu-bar commands from the shell, and the same commands from their keys.
  const run = (name: string) => {
    // Nothing of the window's while first run is up, or under a dialog that has the keyboard (⌘K toggles itself; a menu-bar item naming a session still opens it).
    if (!getState().settings.onboarded) return;
    if (hasOpenModal() && name !== "commands" && name !== "updates" && !name.startsWith("open:")) return;
    // ⌘N: the face's row 1 (board 6, FACES-20): Design Home while Liner Design shows, where you say what to draw; Start a scan in Liner Security; in Liner Code, a new session as ever.
    if (name === "new") getFace() === "design" ? (setSettings(false), openLibrary("top")) : getFace() === "security" ? void import("./security/store").then((m) => m.goSecurity({ kind: "start" })) : newSession();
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
    else if (name === "sidebar") setSidebar((s) => !s);
    else if (name === "usage") go({ kind: "usage" });
    else if (name === "library") view.kind === "library" && !settings ? leaveLibrary() : showLibrary();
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
  useEffect(() => onCommand((name) => runRef.current(name)), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ⌥⌘E: Liner Code and Liner Design, the same session under either.
      if (is(e, "face") && getState().settings.onboarded && !hasOpenModal()) {
        e.preventDefault();
        return toggleFace();
      }
      const name = pressed(e, MENU_COMMANDS);
      if (name) {
        e.preventDefault();
        return runRef.current(name);
      }
      // ⌘1 to ⌘9 open the items down the sidebar, unless something inside (a model picker's ⌘1–9) took the press or an overlay has the keyboard.
      const n = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((k) => matches(e, `mod+${k}`));
      if (!n || e.defaultPrevented || hasOpenModal()) return;
      e.preventDefault();
      const row = sidebarRows()[n - 1];
      if (!row) return;
      // Many bots over the list can push the row out of sight: it comes into view as it opens.
      row.scrollIntoView({ block: "nearest" });
      // A design's row opens it as a press on it does: one with no tab yet gets one (design/Drawer.tsx).
      if (row.dataset.designTab) (row.querySelector<HTMLElement>(".lc-sb-ln-p") ?? row).click();
      else if (row.dataset.row) runRef.current(`open:${row.dataset.row}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Held alone, ⌘ shows ⌘1 to ⌘9 on the rows they open; not over an overlay or in a terminal, where the keys aren't the sidebar's.
  useEffect(() => watchJumpHints({ mac: os.macKeys, rows: sidebarRows, label: (n) => os.keys(`mod+${n}`), blocked: () => hasOpenModal() || Boolean(document.activeElement?.closest(".xterm")) }), []);
  // F6 goes back to where you last were in each area.
  useEffect(() => {
    const on = (e: FocusEvent) => {
      const i = areaOf(e.target as Element | null);
      if (i >= 0 && e.target instanceof HTMLElement) lastIn.set(i, e.target);
    };
    document.addEventListener("focusin", on);
    return () => document.removeEventListener("focusin", on);
  }, []);

  // What the ⌘K field holds, for finding words inside messages (the menu keeps its query to itself).
  const [asked, setAsked] = useState("");
  useEffect(() => {
    if (!menu) return setAsked("");
    const on = (e: Event) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || !el.classList.contains("l-cmd__input")) return;
      // A page of its own (Permissions) searches only its own items.
      setAsked(document.querySelector(".l-cmd__crumb") ? "" : el.value.trim());
    };
    // Heard as the event bubbles out, after the menu's own onChange. Caught on the way in (capture),
    // this set state before React's listener ran: App re-rendered in between, the field was put back
    // to the menu's old query, and every keystroke but the last was lost.
    document.addEventListener("input", on);
    return () => document.removeEventListener("input", on);
  }, [menu]);
  /*
    The menu keeps its pages to itself as well. A page opening or closing (its crumb coming or going) clears the field with no
    input heard, so what it holds is read again then.
  */
  useEffect(() => {
    if (!menu) return;
    const panel = document.querySelector<HTMLElement>(".l-cmd .l-cmd__panel");
    const field = panel?.querySelector(".l-cmd__field");
    if (!panel || !field) return;
    const mo = new MutationObserver(() => {
      setAsked(field.querySelector(".l-cmd__crumb") ? "" : (field.querySelector<HTMLInputElement>(".l-cmd__input")?.value.trim() ?? ""));
    });
    mo.observe(field, { childList: true });
    return () => mo.disconnect();
  }, [menu]);
  // Timelines already loaded answer at once; the engine's search over every session follows,
  // a moment after you stop typing, one hit a session.
  const [found, setFound] = useState<Hit[]>([]);
  useEffect(() => {
    const q = asked.toLowerCase();
    if (q.length < 3) return setFound([]);
    const open = new Map(threads.filter((t) => !t.archived).map((t) => [t.id, t.title]));
    const now = new Map<string, Hit>();
    for (const [id, list] of Object.entries(getState().items)) {
      const title = open.get(id);
      if (title === undefined) continue;
      for (let i = list.length - 1; i >= 0; i--) {
        const it = list[i];
        if ((it.kind === "user" || it.kind === "text") && it.text.toLowerCase().includes(q)) {
          now.set(id, { threadId: id, title, snippet: around(it.text, q) });
          break;
        }
      }
      if (now.size === 10) break;
    }
    setFound([...now.values()]);
    if (now.size === 10) return;
    let live = true;
    const timer = setTimeout(() => {
      void Promise.all(projects.map((p) => rpc("sessions.search", { projectId: p.id, query: asked }).catch(() => []))).then((all) => {
        if (!live) return;
        for (const h of all.flat()) if (open.has(h.threadId) && !now.has(h.threadId)) now.set(h.threadId, { threadId: h.threadId, title: h.title, snippet: around(h.snippet, q) });
        setFound([...now.values()].slice(0, 10));
      });
    }, 220);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [asked]);
  // Your shortcuts: the keymap reads them, and the Mac app's menu takes the same keys.
  const keybindings = useEngine((s) => s.settings.keybindings);
  const [keysSeen, setKeysSeen] = useState(0);
  useEffect(() => {
    setBindings(keybindings);
    bridge.setMenuKeys(menuKeys());
    setKeysSeen((n) => n + 1);
  }, [JSON.stringify(keybindings ?? [])]);

  /*
    Built while ⌘K is open (and kept as it was while it closes): shut, a session's news doesn't
    rebuild up to 200 rows nobody sees. `whileOpen` stands each input in for nothing while it's shut.
  */
  const lastCommands = useRef<CommandItem[]>([]);
  const whileOpen = <T,>(x: T) => (menu ? x : null);
  // A session among the results reads as its row does (SideList.tsx): the state mark in its model's colour, the title, then where it is and the time since it last did something. Who works on it is still found by its name.
  const sessionPick = (t: Thread) => {
    const ref = threadModel(t, agents, providers);
    return {
      label: t.title || "New session",
      // What its row in the sidebar stands on: its state mark, or a quiet row's dot or ring (SideList.tsx SessionMark).
      icon: <SessionMark t={t} brand={ref ? markOf(ref) : undefined} />,
      hint: [projects.find((p) => p.id === t.projectId)?.name, ago(t.updatedAt)].filter(Boolean).join(" · "),
      keywords: [agentOf(t.agent, agents, providers).name],
    };
  };
  const commands = useMemo<CommandItem[]>(() => {
    if (!menu) return lastCommands.current;
    const items: CommandItem[] = [
      // "New", as the sidebar's button and the page it opens are named; a project's own row below keeps "New chat in …".
      { id: "new", label: "New", group: "Actions", icon: <I.compose size={16} />, keywords: ["new chat", "new session", "code session"], shortcut: shortcutOf("new"), onSelect: () => newSession() },
      { id: "next-needs", label: "Next session that needs you", group: "Actions", icon: <I.bell size={16} />, keywords: ["waiting", "jump"], shortcut: shortcutOf("next-needs"), onSelect: nextNeeds },
      { id: "library", label: "Library", group: "Actions", icon: <I.library size={16} />, keywords: ["made", "apps", "pages", "designs", "documents", "pictures", "files"], shortcut: shortcutOf("library"), onSelect: showLibrary },
      { id: "usage", label: "Usage and cost", group: "Actions", icon: <I.usage size={16} />, onSelect: () => go({ kind: "usage" }) },
      { id: "inbox", label: "Inbox", group: "Actions", icon: <I.inbox size={16} />, keywords: ["pr", "pull request", "issue", "review", "github", "linear", "merge", "bug"], onSelect: () => go({ kind: "inbox" }) },
      // Direct face switch commands, with ⌥⌘E shown on the next face in cycle.
      ...(face !== "code" ? [{ id: "face-code", label: "Switch to Liner Code", group: "Actions", icon: <I.code size={16} />, keywords: ["code", "sessions", "face"], shortcut: face === "security" ? shortcutOf("face") : undefined, onSelect: () => setFace("code") }] : []),
      ...(face !== "design" ? [{ id: "face-design", label: "Switch to Liner Design", group: "Actions", icon: <I.edit size={16} />, keywords: ["design", "canvas", "face"], shortcut: face === "code" ? shortcutOf("face") : undefined, onSelect: () => setFace("design") }] : []),
      ...(face !== "security" ? [{ id: "face-security", label: "Switch to Liner Security", group: "Actions", icon: <I.shield size={16} />, keywords: ["security", "scan", "findings", "face"], shortcut: face === "design" ? shortcutOf("face") : undefined, onSelect: () => setFace("security") }] : []),
      ...(ROUTINES_ON
        ? [
            { id: "routines", label: "Routines", group: "Actions", icon: <I.routines size={16} />, keywords: ["automation", "schedule", "webhook"], onSelect: () => go({ kind: "routines" }) },
            { id: "routine-new", label: "New routine", group: "Actions", icon: <I.plus size={16} />, onSelect: () => editRoutine() },
          ]
        : []),
      { id: "settings", label: "Settings", group: "Actions", icon: <I.settings size={16} />, shortcut: shortcutOf("settings"), onSelect: () => setSettings(true) },
      { id: "sidebar", label: sidebar ? "Hide the sidebar" : "Show the sidebar", group: "Actions", icon: <I.sidebar size={16} />, shortcut: shortcutOf("sidebar"), onSelect: () => setSidebar((s) => !s) },
      { id: "agent", label: "New agent", group: "Actions", icon: <I.plus size={16} />, onSelect: () => setAgentDialog({ open: true }) },
      { id: "project", label: "Add a project", group: "Actions", icon: <I.folder size={16} />, onSelect: addProject },
      // Last in Actions, so nothing moves for someone with no bot.
      { id: "new-bot", label: "New bot", group: "Actions", icon: <I.robot size={16} />, keywords: ["bot", "make a bot"], onSelect: () => setBotDialog({}) },
    ];
    if (here) {
      const branch = here.worktree?.branch ?? projects.find((p) => p.id === here.projectId)?.branch;
      items.push(
        // The panel's surfaces, opened beside this session.
        // The details card first, under the Session key it had as a surface: it shows wherever the panel stands.
        { id: "surface-session", label: "Show session details", group: "This session", icon: <I.details size={16} />, shortcut: shortcutOf("surface.session"), onSelect: () => openSession(here.id, "session") },
        ...SURFACES.map((s) => ({ id: `surface-${s.id}`, label: s.id === "linked" ? "Pick a pull request in this project" : `Open ${s.label}`, group: "This session", icon: <s.icon size={16} />, shortcut: shortcutOf(`surface.${s.id}`), onSelect: () => showSurface(here.id, s.id) })),
        ...(branch ? [{ id: "copy-branch", label: "Copy branch name", group: "This session", hint: branch, icon: <I.branch size={16} />, onSelect: () => copy(branch, "the branch name") }] : []),
        { id: "copy-id", label: "Copy session id", group: "This session", hint: here.id, icon: <I.copy size={16} />, onSelect: () => copy(here.id, "the session id") },
        // A session's own rows in the words and order of its row menu in the sidebar (board RowMenu, row-menu.ts): Pin, Mark unread, Settle; Open beside, Export as Markdown; Stop it while it works, Archive.
        { id: "pin", label: here.pinned ? "Unpin" : "Pin", group: "This session", icon: <I.pin size={16} />, onSelect: () => void rpc("thread.update", { id: here.id, pinned: !here.pinned }) },
        { id: "unread", label: unreadRow(here).title, group: "This session", icon: <I.bell size={16} />, onSelect: () => (markUnread(here.id, unreadRow(here).unread), void rpc("thread.update", { id: here.id, unread: unreadRow(here).unread })) },
        { id: "settle", label: "Settle", group: "This session", keywords: ["done"], icon: <I.settle size={16} />, onSelect: () => void rpc("thread.update", { id: here.id, done: true, unread: false }) },
        { id: "beside", label: "Open beside", group: "This session", keywords: ["split", "two sessions"], icon: <I.split size={16} />, keepOpen: true, onSelect: () => setBesideOf(besideSideOf(besideThread?.id, sideFocus)) },
        {
          id: "export",
          label: "Export as Markdown",
          group: "This session",
          hint: "Saved in Downloads",
          icon: <I.download size={16} />,
          onSelect: () =>
            void rpc("thread.export", { id: here.id }).then(
              ({ path }) => toast.success("Saved as Markdown", { description: os.tilde(path), action: { label: "Show", onClick: () => bridge.reveal(path) } }),
              (e: Error) => toast.error(e.message),
            ),
        },
        ...(stopShows(here) ? [{ id: "stop", label: "Stop it", group: "This session", keywords: ["cancel", "interrupt", "stop this session"], icon: <I.stop size={16} />, onSelect: () => void rpc("thread.stop", { id: here.id }) }] : []),
        { id: "archive", label: "Archive", group: "This session", keywords: ["put away", "hide"], icon: <I.box size={16} />, onSelect: () => void rpc("thread.update", { id: here.id, archived: true }).then(() => leave(here.id)) },
        {
          id: "fork",
          label: "Fork it",
          group: "This session",
          icon: <I.fork size={16} />,
          onSelect: () => void rpc("thread.create", { projectId: here.projectId, forkOf: here.id }).then((t) => openSession(t.id)),
        },
        {
          id: "access",
          label: "Permissions",
          group: "This session",
          keywords: ["access", "what it may do"],
          icon: <I.lock size={16} />,
          items: ACCESS_LEVELS.map((l) => ({ id: `access-${l.id}`, label: l.label, hint: l.note, onSelect: () => void rpc("thread.update", { id: here.id, access: l.id }) })),
        },
        {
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
        },
        {
          id: "delete",
          label: DELETE_ASK,
          group: "This session",
          icon: <I.trash size={16} />,
          // It can't be undone, so it asks first, in the small dialog every Delete asks in; Enter there keeps it.
          onSelect: () => setDeleting(here),
        },
      );
    }
    // With nothing typed, the five sessions last at work come first under Recent sessions, above the actions (the field says it
    // searches sessions), and the rest follow under Sessions. Once you type, a session that matches is under Sessions, wherever it was.
    const recent = asked ? [] : threads.filter((x) => !x.archived && !x.security && x.id !== here?.id).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5);
    items.unshift(...recent.map((t) => ({ id: `t-${t.id}`, ...sessionPick(t), group: "Recent sessions", onSelect: () => openSession(t.id) })));
    const first = new Set(recent.map((t) => t.id));
    for (const t of threads.filter((x) => !x.archived && !x.security && !first.has(x.id)).slice(0, 200)) items.push({ id: `t-${t.id}`, ...sessionPick(t), group: "Sessions", onSelect: () => openSession(t.id) });
    for (const t of threads.filter((x) => !x.archived && x.security).slice(0, 50)) {
      const p = sessionPick(t);
      items.push({ id: `t-${t.id}`, ...p, hint: ["Security", p.hint].filter(Boolean).join(" · "), group: "Security sessions", onSelect: () => openSession(t.id) });
    }
    // Words inside messages: the query itself is a keyword, so a hit stays listed while you type on.
    for (const h of found) items.push({ id: `m-${h.threadId}`, label: h.snippet, group: "In messages", hint: h.title, icon: <I.comment size={16} />, keywords: [asked.toLowerCase()], onSelect: () => openSession(h.threadId) });
    // Your bots by name: a press opens its chat.
    for (const b of liveBots(bots)) items.push({ id: `bot-${b.id}`, label: b.name, group: "Bots", icon: <BotFace face={b.face} size={16} />, hint: b.paused ? "Paused" : undefined, keywords: ["bot", b.job.slice(0, 80)], onSelect: () => go({ kind: "bot", id: b.id }) });
    // Your group chats by name, under the bots.
    for (const g of liveGroups(botGroups)) items.push({ id: `group-${g.id}`, label: g.name, group: "Bots", icon: <BotFace face={bots.find((b) => b.id === g.leadId)?.face} size={16} />, hint: "Group chat", keywords: ["group", "bots"], onSelect: () => go({ kind: "group", id: g.id }) });
    for (const p of projects) if (isOwnProject(p)) items.push({ id: `p-${p.id}`, label: `New chat in ${p.name}`, group: "Projects", icon: <I.folder size={16} />, onSelect: () => go({ kind: "home", projectId: p.id }) });
    for (const a of agents) items.push({ id: `a-${a.id}`, label: `Edit ${a.name}`, group: "Team", icon: <I.edit size={16} />, onSelect: () => setAgentDialog({ open: true, agent: a }) });
    lastCommands.current = items;
    return items;
    // New session and New routine read where you are and your last project, so they're here too.
  }, [menu, ...[threads, projects, agents, providers, current, here, sidebar, view, lastProject, found, asked, keysSeen, face, sideFocus, bots, botGroups].map(whileOpen)]);
  const besidePicks = useMemo<CommandItem[]>(
    () =>
      besideOf === null
        ? []
        : threads
            .filter((t) => !t.archived && !t.security && t.id !== current?.id && t.id !== besideThread?.id)
            .slice(0, 200)
            .map((t) => ({ id: `b-${t.id}`, ...sessionPick(t), group: "Open beside it", onSelect: () => openBeside(t.id, besideOf) })),
    [besideOf, threads, projects, agents, providers, current, besideThread, view],
  );

  // A server that hasn't answered says so under its strip, with the way back to this Mac, never an endless spinner.
  if (!ready)
    return place ? (
      <>
        <Suspense fallback={<Boot label={`Opening ${placeName}`} />}>
          <PlaceAway />
        </Suspense>
        {placesDialog && (
          <Suspense fallback={null}>
            <BotPlaces add={placesDialog.add} onClose={() => setPlacesDialog(null)} />
          </Suspense>
        )}
      </>
    ) : (
      <Boot label={connected ? "Opening" : "Starting the engine"} />
    );

  // Setup is this Mac's: a server's window shows the server's bots, whatever its own engine says of a first run.
  if (!onboarded && !place)
    return (
      <>
        <Boundary label="Setup" place="page">
          <Suspense fallback={<Boot label="Opening" still />}>
            <Setup onDone={() => setView({ kind: "home" })} />
          </Suspense>
        </Boundary>
        <Toaster className="lc-toaster" />
        <Tips />
      </>
    );

  const app = (
    <div className="lc-app" data-sidebar={sidebar || undefined}>
      {still.hidden}
      {still.scene}
      {/* The app stays under Settings, which opens over it as a pop-up (below); while it's open nothing under it takes the keyboard. */}
      {(
        <>
          <div ref={side} className="lc-side" inert={!sidebar || settings || undefined}>
            {/* Back and Forward walk Liner Code's places; Liner Design shows its own tabs over Home and a session alike, so there they rest. */}
            <Sidebar
              face={face}
              onFace={(f) => setFace(f)}
              // Recent's project: Home's, else the session's on screen, else the one you were last in.
              recentProject={view.kind === "home" ? (view.projectId ?? lastProject) : here?.projectId || lastProject}
              onCarryOn={(projectId, text) => go({ kind: "home", projectId, prompt: { text, at: Date.now() } })}
              faceBody={
                face === "security" ? (
                  <Boundary label="Liner Security" quiet>
                    <Suspense fallback={null}>
                      {/* The Library shows in Liner Security too: its list lights nothing while the Library or another page of the app's is up. */}
                      <SecuritySide away={view.kind !== "home" && view.kind !== "session"} />
                    </Suspense>
                  </Boundary>
                ) : face !== "design" ? undefined : (
                  // Your designs, as Code lists its sessions, under Code's places (the sidebar draws them for Liner Design too). The open
                  // design's lean, pages and layers are on the sheet beside its canvas, never here; the open tabs are the top row's title menu and ⌃Tab.
                  <Boundary label="Designs" quiet>
                    <Suspense fallback={null}>
                      <DesignDrawer shown={sidebar && !settings} />
                    </Suspense>
                  </Boundary>
                )
              }
              faceHomeOn={face === "design" && (view.kind === "home" || view.kind === "session") && !settings && designTabs.at === HOME_TAB}
              current={view.kind === "session" ? view.id : null} homeOn={view.kind === "home" && !settings} onBack={face === "code" && trail.current.back.some(stillThere) ? goBack : undefined} onForward={face === "code" && trail.current.forward.some(stillThere) ? goForward : undefined} onOpen={(id) => openSession(id)} onNew={newSession} onLibrary={() => (view.kind === "library" && !settings ? setView({ kind: "library", at: Date.now() }) : showLibrary())} libraryOn={view.kind === "library" && !settings} onSettings={() => setSettings(true)} onRoutines={() => setView({ kind: "routines" })} routinesOn={view.kind === "routines" || view.kind === "routine"} onSearch={() => (setBesideOf(null), setMenu(true))} onHide={() => setSidebar(false)} onApp={(id) => setView({ kind: "app", id, back: view.kind === "app" ? view.back : view })} appOn={view.kind === "app" ? view.id : null} onAddons={() => setView({ kind: "addons", at: Date.now() })} addonsOn={view.kind === "addons"} onMakeAddon={() => void createAddon()} onInbox={() => go({ kind: "inbox" })} inboxOn={view.kind === "inbox" && !settings} onPutAway={leave} onBeside={(id) => openBeside(id, besideSideOf(besideThread?.id, sideFocus))} currentBot={view.kind === "bot" && !settings ? view.id : null} onBot={(id) => go({ kind: "bot", id })} onNewBot={() => setBotDialog({})} currentGroup={view.kind === "group" && !settings ? view.id : null} onGroup={(id) => go({ kind: "group", id })} onNewGroup={() => go({ kind: "home", group: Date.now() })} />
          </div>
          {/* The sidebar's edge, to drag it wider or narrower (side-width.ts). */}
          <SideRail off={!sidebar || settings} />
          {/* With the sidebar hidden, every page's Show the sidebar keeps New and Search beside it, and an amber dot while something needs you (ui.tsx ShowSidebar). */}
          <SidebarHidden.Provider value={sidebar ? null : hiddenBar}>
          <main ref={paper} className="lc-paper" key={view.kind === "session" || view.kind === "bot" || view.kind === "group" ? "s" : view.kind} inert={settings || undefined}>
            {still.backdrop}
            {/* A page or session whose code didn't load (or that broke) says so in its place, and the sidebar goes on; another page tries again. */}
            <Boundary label={view.kind === "session" ? "This session" : view.kind === "bot" || view.kind === "group" ? "This chat" : "This page"} quiet place="page" resetKey={`${face}:${view.kind}:${view.kind === "session" || view.kind === "bot" || view.kind === "group" ? view.id : ""}`}>
            <Suspense fallback={<div className="lc-diff-wait"><span className="l-shimmer">Opening</span></div>}>
            {face === "security" && (view.kind === "home" || view.kind === "session") ? (
              // Liner Security: its Overview, Findings, Projects, Start a scan, or a scan's session. A fault in it stays in it.
              <Boundary label="Liner Security">
                <SecurityShell sidebar={sidebar} onSidebar={showSidebar} />
              </Boundary>
            ) : face === "design" && (view.kind === "home" || view.kind === "session") ? (
              // Liner Design: its tabs, Design Home or a design on its canvas. A fault in it stays in it: the sidebar and the Code face go on working.
              <Boundary label="Liner Design">
                <DesignShell sidebar={sidebar} onSidebar={showSidebar} onNewAgent={newAgent} />
              </Boundary>
            ) : view.kind === "session" && current ? (
              besideThread ? (
                // Two sessions side by side (Open beside): each has its header, its composer and its panels; keys go to the one you're in.
                <div ref={besides} className="lc-besides" onFocusCapture={(e) => pickSide(e.currentTarget, e.target)} onPointerDownCapture={(e) => pickSide(e.currentTarget, e.target)}>
                  {[current, besideThread].map((t, i) => (
                    <div key={t.id} className="lc-beside">
                      <Session key={t.id} thread={t} sidebar={sidebar || i > 0} onSidebar={showSidebar} onNewAgent={newAgent} onOpenSession={steadyOpen} onRoutine={routineAt[i]} onBeside={besideAt[i]} keys={sideFocus === i} onCloseSide={closeAt[i]} />
                    </div>
                  ))}
                </div>
              ) : (
              <Session key={current.id} thread={current} sidebar={sidebar} onSidebar={showSidebar} onNewAgent={newAgent} onOpenSession={steadyOpen} onRoutine={routineAt[0]} onBeside={besideAt[0]} />
              )
            ) : view.kind === "bot" ? (
              // A bot's chat, its page beside it. Gone (deleted), it hands back to Home (above).
              shownBot && shownChat ? (
                <BotChat key={shownBot.id} bot={shownBot} chat={shownChat} sidebar={sidebar} onSidebar={showSidebar} />
              ) : shownBot ? (
                // Its chat not in yet (the engine still sending it): the pill and a quiet line, never a blank page.
                <BotWaits bot={shownBot} />
              ) : null
            ) : view.kind === "group" ? (
              // A group chat. Ended, it hands back to Home (above); End itself goes to New with an Undo.
              shownGroup && shownGroupChat ? <GroupChat key={shownGroup.id} group={shownGroup} chat={shownGroupChat} sidebar={sidebar} onSidebar={showSidebar} onEnded={() => go({ kind: "home" })} onOpen={(id) => go({ kind: "group", id })} /> : shownGroup ? <GroupWaits group={shownGroup} /> : null
            ) : view.kind === "library" ? (
              // Drawn anew from the sidebar's Library row, so a press there from a thing opened comes back to the list.
              <LibraryPage key={view.at} sidebar={sidebar} onSidebar={showSidebar} onAsk={(text) => go({ kind: "home", prompt: { text, at: Date.now() } })} onOpenSession={steadyOpen} />
            ) : ROUTINES_ON && view.kind === "routines" ? (
              <RoutinesPage sidebar={sidebar} onSidebar={() => setSidebar(true)} onNew={() => editRoutine()} onEdit={(id) => editRoutine(id)} onOpenRun={openRun} />
            ) : ROUTINES_ON && view.kind === "routine" ? (
              <Suspense fallback={<div className="lc-diff-wait"><span className="l-shimmer">Opening the routine</span></div>}>
                <RoutineBuilder key={view.id ?? "new"} id={view.id} projectId={view.projectId} onClose={() => setView(view.back ?? { kind: "routines" })} onOpenRun={openRun} />
              </Suspense>
            ) : view.kind === "compare" ? (
              <Compare id={view.id} sidebar={sidebar} onSidebar={() => setSidebar(true)} onOpen={(id) => openSession(id)} onDone={(id) => openSession(id)} />
            ) : view.kind === "inbox" ? (
              <Inbox key={`${view.tab ?? ""}${view.pick ?? ""}`} sidebar={sidebar} onSidebar={() => setSidebar(true)} pick={view.pick} tab={view.tab} />
            ) : view.kind === "usage" ? (
              <Usage sidebar={sidebar} onSidebar={() => setSidebar(true)} />
            ) : view.kind === "addons" ? (
              // Drawn anew from the sidebar's Add-ons, so a press there from an add-on's own page comes back to the shelf.
              <AddonsPage key={view.at} sidebar={sidebar} onSidebar={() => setSidebar(true)} onMake={() => void createAddon()} />
            ) : view.kind === "app" ? (
              <AppPage
                key={view.id}
                id={view.id}
                back={view.back?.kind === "session" ? (threads.find((t) => t.id === (view.back as { id: string }).id)?.title ?? "Back") : view.back?.kind === "library" ? "Library" : view.back?.kind === "compare" ? "Comparison" : view.back?.kind === "usage" ? "Usage" : view.back?.kind === "routines" ? "Routines" : view.back?.kind === "addons" ? "Add-ons" : "Home"}
                onBack={() => setView(view.back ?? { kind: "home" })}
                sidebar={sidebar}
                onSidebar={() => setSidebar(true)}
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
                sidebar={sidebar}
                onSidebar={() => setSidebar(true)}
                onNewAgent={() => setAgentDialog({ open: true })}
                onBot={(id) => go({ kind: "bot", id })}
                onGroup={(id) => ((madeGroup.current = id), go({ kind: "group", id }))}
                startGroup={view.kind === "home" ? view.group : undefined}
              />
            )}
            </Suspense>
            </Boundary>
          </main>
          </SidebarHidden.Provider>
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
          <span className="l-shimmer">{place ? `Reconnecting to ${placeName}` : "Reconnecting to the engine"}</span>
        </div>
      )}
      <CommandMenu open={menu} onOpenChange={setMenu} items={besideOf === null ? commands : besidePicks} hotkey={null} placeholder={besideOf === null ? "Search sessions, projects and commands" : "Find a session to open beside it"} footer={<span className="lc-cmd-foot">Sessions, projects and commands</span>} />
      {/* Loaded the first time it opens (or at idle before), then kept, so it closes as it always has. */}
      {agentEver.current && (
        // Its code loads apart: one that didn't load says so over the window while it's asked for, never takes the window with it.
        <Boundary label="The agent dialog" quiet place="float" shown={agentDialog.open} onClose={() => setAgentDialog({ open: false })}>
          <Suspense fallback={null}>
            <AgentDialog open={agentDialog.open} agent={agentDialog.agent} onClose={() => setAgentDialog({ open: false })} />
          </Suspense>
        </Boundary>
      )}
      {deleting && <DeleteSession thread={deleting} onClose={deleteAsked} onGone={() => leave(deleting.id)} />}
      {botDialog && (
        <Boundary label="New bot" quiet place="float" onClose={() => setBotDialog(null)}>
          <Suspense fallback={null}>
            <NewBot edit={botDialog.edit ? bots.find((b) => b.id === botDialog.edit) : undefined} onClose={() => setBotDialog(null)} onMade={(id) => !botDialog.edit && ((madeBot.current = id), go({ kind: "bot", id }))} />
          </Suspense>
        </Boundary>
      )}
      {placesDialog && (
        <Boundary label="Where bots live" quiet place="float" onClose={() => setPlacesDialog(null)}>
          <Suspense fallback={null}>
            <BotPlaces add={placesDialog.add} onClose={() => setPlacesDialog(null)} />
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
    </div>
  );
  // A window that looks at a server's engine has the strip across its top, which says whose engine it is and leads back.
  return place ? (
    <div className="lc-placed">
      <Suspense fallback={<div className="lc-pstrip" data-drag />}>
        <PlaceStrip />
      </Suspense>
      {app}
    </div>
  ) : (
    app
  );
}
