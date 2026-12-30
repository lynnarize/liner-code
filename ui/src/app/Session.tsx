/*
  An open session. Its top row (the redesign, 2026-12-22), --lc-top-row high with no rule under it: the session's own icon when it has
  one, its title (a double-click or F2 renames it), then its project in grey; the mode; and at its right end who runs it when a bot does,
  ··· (SessionTop.tsx: everything that acts on the session itself) and the panel's button. While the panel is away, "On this session"
  stands under that end: the one list of what the session has, wide or folded to a rail (OnSession.tsx, session-list.ts); the chat
  stands in the middle of what it leaves. Then the timeline and the composer, with one card over its box when something waits there:
  an ask, a tool that is signed out or no internet (StopCard.tsx), or a bot's work ready to land (LandCard.tsx).
  The row heads the thread's column only: the panel beside it is a full-height column of the paper with its own
  head row of tabs on the same line (Panel.tsx), and a 0.5px rule between them that is the resize grip. The full canvas
  gives the panel the paper under this row, and the panel's tabs, + and Back and Hide go into it (board 4 topic 1); so
  does a window too narrow for both, with the panel's own head row.
*/
import { memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode, type RefObject } from "react";
import { isPair, isSwarm, makerOf, reviewOn, type Item, type Project, type ProjectScript, type Thread } from "@contracts";
import { useStickToBottom } from "@liner/pro/agents/agents";
import { toast } from "@liner/components/toast/toast";
import { MarkdownLinks, type FileLink } from "@liner/pro/ai-kit/markdown";
import { prefersReducedMotion } from "@liner/lib/spring";
import { EngineAway, getState, isCheckpoint, isPrompt, loadItems, rpc, useEngine, useItemsWhere } from "./engine";
import { bridge } from "./bridge";
import { Composer, type Outgoing, type RunSettings } from "./Composer";
import { AskDock, useDockAsk } from "./Ask";
import { ShipCard } from "./Ship";
import { I, ModelMark } from "./icons";
import { computerOf, MirrorNote, useProjectOf, useThere } from "./mirror";
import { dockThere, hasSurface } from "./remote-panel.ts";
import { leaveProblem, sendsAs } from "./cloud-models.ts";
import { andList } from "./list-words";
import { agentOf, checkpointsOf, markOf, modelLabel, sumLines, threadModel } from "./model";
import { ModelPicker } from "./Models";
import { myPicks, reviewerFor, savePick } from "./Agentic";
import { Panel } from "./Panel";
import { TopToggles } from "./Switcher";
import { RunBy, SessionMore } from "./SessionTop";
import { SessionName } from "./Retitle";
import { OnSession, OnSessionRail, type ReviewerSay } from "./OnSession";
import { chatRoom, listShape, onFoldList, roomOfPage, setListSmall, useListSmall, type PageRoom } from "./session-list";
import { SessionIcon } from "./SessionIcon";
import { FromRow } from "./Imported";
import { StopCard, useStopCard } from "./StopCard";
import { stopWords } from "./stop-card";
import { LandCard } from "./LandCard";
import { boxWords } from "./run-by";
import * as os from "./os";
import { lazyAgain } from "./early";
import { Boundary } from "./Boundary";
import { FindBar, onComposerInsert, toComposer } from "./Find";
import { wordsPlace } from "./words-menu.ts";
import { revealFile } from "./reveal";
import { spotWaits } from "./message-spot.ts";
import { letGo, PROMPT_PAD, topOf, useSpot } from "./use-spot";
import { lastAtOrAbove, tickCount, tickGroups, tickOf } from "./prompt-at.ts";
import { onBrowserWanted } from "./agentBrowser";
import { is, matches } from "./keymap";
import { entering, readLook } from "./look";
import { keepDock, keptDock, PanelGrip, runScript, SURFACES, TerminalGrip, useBelowHeight, usePanelWidth, type Tab } from "./Surfaces";
import { useSeen } from "./launch";
import { useReadWhileShown } from "./unread";
import { closeTab, closeWhere, hideDock, openTab, paneOf, replaceTab, showDock, toggleTab, type DockState } from "./dock";
import { AddonView, appIcon, appsFor, isPanelAsk } from "./Addon";
import { toComposer as putInComposer } from "./Find";
import { onOpenSurface, SideKeys } from "./TopBar";
import { askPicker } from "./pr-pick";
import { ModeChip } from "./Modes";
import { useTripCard } from "./TripCard";
import { waitsAnswer } from "./session-state";
import { openAgents, pairOf, shortModel, showTeam } from "./Crew";
import { anyModal, MODAL, settingsOver } from "./menu-keys";
import { chatScrollKey } from "./composer-rules";
import { LiveLine, Timeline } from "./Timeline";
import { Disc, MenuFoot, MenuNone, PanelHead, Pop, Row, Sep, ShowSidebar, SubMenu, usePresence } from "./ui";
import { EXIT_SLACK, MOTION } from "./motion.ts";
import { partingOf } from "./glide";
import { endRide, keepPressed, keepReading, rideBelow, watchFoot, wordsOnce } from "./session-moves.ts";
import { AskedIn, readsLock, TalkChip } from "./bots/BotWork";
import { botById } from "./bots/words";
import "./session-page.css";

type Props = {
  thread: Thread;
  sidebar: boolean;
  onSidebar: () => void;
  onNewAgent: () => void;
  onOpenSession: (id: string, tab?: Tab) => void;
  onRoutine: (id?: string) => void;
  /** The page can hold a second session beside or under this one (App.tsx): its ··· menu offers both ways. */
  splits?: boolean;
  /** One of two on the page: its header closes this half, its list is the small rail, and it keys only while it has focus. */
  onCloseSide?: () => void;
  /** Whether the window's keys are this session's (false for the side you aren't in). */
  keys?: boolean;
  /** Liner Security's fix (security/ScanSession.tsx): what it adds to this view. Left out (every Code session), nothing changes. */
  slot?: SessionSlot;
};

/**
  What Liner Security puts in a fix's session view, which is otherwise this one: the head's title in its words ("Fix: admin
  role check"), a strip pinned under the head (`pin`), a card after the chat's last turn (`end`, handed a way to open the
  session's Changes or Pull request), its own drawing of items (`draw`, as the Timeline's), the message box's placeholder, and
  a class on the view's root for its styles.
*/
export type SessionSlot = { title?: string; pin?: ReactNode; end?: (open: (tab: "changes" | "pr") => void) => ReactNode; draw?: (it: Item) => ReactNode | null | undefined; placeholder?: string; className?: string };

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
/** Before the timeline has loaded, nothing has been seen. */
const NONE_SEEN = new Set<string>();
/** How long a shut dock stays while its column closes (the body's shutting transition, app.css). */
const PANEL_EXIT_MS = MOTION.sideShut + EXIT_SLACK;

/*
  Where you were in each session, while the app runs: opening one again puts you back there,
  and at the end only if you were at the end or its agent is working.
*/
const places = new Map<string, { top: number; atEnd: boolean; at?: { id: string; off: number } }>();
/** Which view of each session was up: Chat, or an app's tab beside it. */
const views = new Map<string, string>();
/** An app's tab up for a session that isn't on screen, for when it opens (the Add-ons page's Retry). */
export function showAppTab(threadId: string, addon: string) {
  views.set(threadId, addon);
}
/** Whether each session's bottom panel (its shells and runs) is up, while the app runs. */
const belows = new Map<string, boolean>();
/** The bottom panel up for a session that isn't on screen, for when it opens (⌘K's Open Terminal from Settings). */
export function showBelow(threadId: string) {
  belows.set(threadId, true);
}
const TerminalSurface = lazyAgain(() => import("./Terminal").then((m) => m.TerminalSurface));
/** The install previews that have come up by themselves once, while the app runs. */
const openedPreviews = new Set<string>();

/** Words picked out of an answer, as a quote in the message box: each line behind a >, and room to write after it. */
const quoted = (words: string) => `${words.split("\n").map((l) => `> ${l}`).join("\n")}\n\n`;

/**
  The session reads only the parts of the timeline it shows (its checkpoints, your messages, its
  subagents, how many items there are), so a streaming reply redraws the timeline and not the
  composer, the header and the rest; the timeline and the panel read the whole of it themselves.
  Memoised: App hands it callbacks that keep one identity, so another session's news (its doing
  line, its status) redraws that session's row and not this one.
*/
export const Session = memo(function Session({ thread, sidebar, onSidebar, onNewAgent, onOpenSession, onRoutine, splits, onCloseSide, keys = true, slot }: Props) {
  // Beside another session only the side you're in takes the window's keys.
  const keysOn = useRef(keys);
  keysOn.current = keys;
  // On screen: its folder's launch.json servers stay up, and those stopped while you were away start again.
  useSeen(thread.id);
  const cps = useItemsWhere(thread.id, isCheckpoint);
  const prompts = useItemsWhere(thread.id, isPrompt);
  const count = useEngine((s) => s.items[thread.id]?.length ?? 0);
  // Not fetched yet: a session with history isn't shown as a new one meanwhile.
  const loaded = useEngine((s) => s.items[thread.id] !== undefined);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const project = useProjectOf(thread);
  // What a session on another computer has here (remote-panel.ts); undefined for this Mac's own, which has all of it.
  const there = useThere(thread);
  const thereNow = useRef(there);
  thereNow.current = there;
  const bare = there?.surfaces.length === 0;
  // A kept layout that names Linked pull requests, gone into Pull request's picker on 2026-11-25, has Pull request in its place.
  // One that names Session, gone from the panel on 2026-11-27, loses it as it is read (dock.ts readDock).
  const [keptAs, setDockState] = useState<DockState>(() => replaceTab(keptDock(thread.id), "linked", "pr"));
  const dock = useMemo(() => dockThere(keptAs, there), [keptAs, there]);
  /*
    The list at the page's right: wide or its small rail, as you left it for every session, and the rail by itself in a half or a page too
    narrow for the wide one (session-list.ts). `over`: the wide one laid over the page, where the page has room for the rail alone.
  */
  const small = useListSmall();
  const half = Boolean(onCloseSide);
  const [room, setRoom] = useState<PageRoom>(lastRoom);
  const [over, setOver] = useState(false);
  const setDock = (d: DockState | ((d: DockState) => DockState)) =>
    setDockState((prev) => {
      const next = typeof d === "function" ? d(prev) : d;
      keepDock(thread.id, next);
      return next;
    });
  // Hidden, the dock stays a moment as it was while its column closes over it, then goes: taken
  // away in the frame it shut, the thread slid over an empty column.
  const [prevDock, setPrevDock] = useState(dock);
  const [leaving, setLeaving] = useState<DockState | null>(null);
  // The panel going from beside the chat to the whole window, or back: the columns are there at once for that change (app.css,
  // data-refit), so the top row's tabs and Back stand where they were pressed instead of sliding in with the column.
  const [refit, setRefit] = useState(false);
  if (prevDock !== dock) {
    setPrevDock(dock);
    if (prevDock.open !== dock.open) setLeaving(prevDock.open && !prefersReducedMotion() ? prevDock : null);
    setRefit(prevDock.open && dock.open && prevDock.full !== dock.full);
  }
  useLayoutEffect(() => {
    if (!refit) return;
    // Back beside the chat: the chat, out of sight until now, comes in where it stands.
    if (!dock.full && !prefersReducedMotion()) for (const el of threadRef.current?.querySelectorAll(":scope > :is(.lc-stage, .lc-thread-foot)") ?? []) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION.menuOut + 20, easing: "ease-out" });
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => setRefit(false))));
    return () => cancelAnimationFrame(frame);
  }, [refit, dock.full]);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setLeaving(null), PANEL_EXIT_MS);
    return () => clearTimeout(t);
  }, [leaving]);
  // The bottom panel (its shells and runs) is up or not on its own: the right panel stays open or hidden as you left it.
  const [below, setBelowState] = useState(() => belows.get(thread.id) ?? false);
  const setBelow = (v: boolean | ((b: boolean) => boolean)) =>
    setBelowState((prev) => {
      const next = typeof v === "function" ? v(prev) : v;
      belows.set(thread.id, next);
      return next;
    });
  /*
    A surface asked for (⌘K, an agent, a key): up in the right panel, but the Terminal comes up in
    the bottom panel and leaves the right panel be: the terminal is a drawer of its own, apart from the
    right panel.
  */
  // Linked pull requests is Pull request with its picker open (pr-pick.ts). Session, asked for as a surface still, is the list.
  const bring = (tab: Tab) => (tab === "terminal" ? setBelow(true) : tab === "session" ? openList() : tab === "linked" ? (askPicker(thread.id), setDock((d) => openTab(d, "pr"))) : setDock((d) => openTab(d, tab)));
  // The right panel's + (its guide) opens the Terminal below too, with the right panel as it was.
  const fromPanel = (d: DockState) => (paneOf(d, "terminal") >= 0 && paneOf(dock, "terminal") < 0 ? setBelow(true) : setDock(d));
  const [focus, setFocus] = useState<{ id: string; path?: string } | null>(null);
  const [renaming, setRenaming] = useState(false);
  /** Whether it can be renamed from here. */
  const named = !there || there.asks;
  // The panel's width, while you drag its edge and after: one width for every surface (the one you dragged it to, else 500),
  // so going from one surface to another never moves the edge. Changes once kept a width of its own, and the panel jumped each
  // time you went to it or from it.
  const body = useRef<HTMLDivElement>(null);
  const [panelW, setPanelW] = usePanelWidth();
  const [resizing, setResizing] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const { ref: scroller, contentRef, away, jump, stick, follow } = useStickToBottom();
  // The place you are reading, kept where it is while the chat's column changes its width (session-moves.ts), and until when the
  // panel or the card is moving it.
  const [reading] = useState(keepReading);
  const isAway = useRef(away);
  isAway.current = away;
  const moving = useRef(0);
  const jumpLife = usePresence(away, MOTION.menuOut);
  // The composer floats over the conversation; the text keeps room under it to scroll clear.
  const threadRef = useRef<HTMLElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const d = foot.current;
    if (!d) return;
    return watchFoot({ foot: d, thread: () => threadRef.current, chat: () => scroller.current, follow });
  }, []);

  // Opening a session loads its timeline (one already here and kept up is shown as it is); what was there already renders without animating.
  // One that didn't come because the engine is away comes with the reconnect, which fetches it again; one it refused says why, with Try again.
  const [failed, setFailed] = useState<string | null>(null);
  const load = (again = false) => {
    setFailed(null);
    void loadItems(thread.id, again).catch((e: unknown) => !(e instanceof EngineAway) && setFailed(e instanceof Error ? e.message : String(e)));
  };
  useEffect(() => {
    seen.current = null;
    setFocus(null);
    load();
  }, [thread.id]);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (loaded) return;
    const t = window.setTimeout(() => setSlow(true), 400);
    return () => clearTimeout(t);
  }, [loaded]);
  if (seen.current === null && count) seen.current = new Set((getState().items[thread.id] ?? []).map((x) => x.id));

  // Back where you were: once the timeline is there, before it paints. At the end (or working) it follows as before.
  const placed = useRef(false);
  const restoring = useRef<((block?: boolean) => number) | null>(null);
  useLayoutEffect(() => {
    if (placed.current || !count) return;
    placed.current = true;
    const el = scroller.current;
    const was = places.get(thread.id);
    // A message was asked for (⌘K) and is still there: it goes to that, not to where you were.
    const spot = spotWaits(thread.id);
    if (spot && getState().items[thread.id]?.some((x) => x.id === spot.itemId)) return;
    if (!el || !was || was.atEnd || thread.status === "running") return stick();
    // From the block you were at: turns far from the view keep a guessed height until they're near
    // it (surfaces.css, content-visibility), so the same number of pixels lands somewhere else
    // Deep in a long turn the place can lie past that turn's guess, where it stays undrawn: so the
    // block's own top comes first, which draws the turn, and the frames that follow go the rest of the way.
    const where = (block?: boolean) => {
      const t = was.at ? topOf(el, was.at.id) : null;
      return t === null ? was.top : block ? t : t - was.at!.off;
    };
    el.scrollTop = where(true);
    restoring.current = where;
  }, [count > 0]);
  // The stick-to-bottom hook starts listening in an effect of its own, which has run by now: it lets go here.
  useEffect(() => {
    const el = scroller.current;
    const where = restoring.current;
    if (!el || where === null) return;
    restoring.current = null;
    letGo(el);
    el.scrollTop = where(true);
    // Pictures, code and the turns coming in around it settle a frame later and can move it; it's set again until it holds, or you scroll.
    let n = 0;
    let frame = 0;
    const hold = () => {
      const top = where();
      if (Math.abs(el.scrollTop - top) > 1 && el.scrollHeight - el.clientHeight >= top) el.scrollTop = top;
      if (++n < 6) frame = requestAnimationFrame(hold);
    };
    frame = requestAnimationFrame(hold);
    const stop = () => cancelAnimationFrame(frame);
    el.addEventListener("wheel", stop, { once: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("wheel", stop);
    };
  }, [count > 0]);
  // A message found by the search: the chat comes back from an add-on's tab or from under a panel over the whole window, and scrolls to it.
  useSpot(thread.id, scroller, loaded, () => (setView("chat"), setDock((d) => (d.open && d.full ? { ...d, full: false } : d))));
  // Scrolling up by the keyboard (F6 puts it on the thread) or by dragging the scrollbar lets go too, not only the wheel.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (!keysOn.current) return;
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "PageUp" || e.key === "ArrowUp" || e.key === "Home" || (e.key === " " && e.shiftKey && e.target === el)) letGo(el);
    };
    // A press on the scroller itself (its scrollbar) that then moves it up.
    let held = false;
    let top = 0;
    const onDown = (e: PointerEvent) => ((held = e.target === el), (top = el.scrollTop));
    const onUp = () => (held = false);
    const onScroll = () => {
      if (held && el.scrollTop < top - 1) (letGo(el), (held = false));
      top = el.scrollTop;
    };
    el.addEventListener("keydown", onKey, { capture: true });
    el.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("keydown", onKey, { capture: true });
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      el.removeEventListener("scroll", onScroll);
    };
  }, []);
  // A row pressed to open near the end stays under the pointer.
  useEffect(() => (scroller.current ? keepPressed(scroller.current, letGo) : undefined), []);
  // Remembered as you scroll, so it's there whenever the session closes.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const keep = () => {
      if (!placed.current) return;
      const atEnd = el.scrollHeight - el.clientHeight - el.scrollTop < 30;
      places.set(thread.id, { top: el.scrollTop, atEnd, at: atEnd ? undefined : blockAt(el) });
    };
    el.addEventListener("scroll", keep, { passive: true });
    return () => el.removeEventListener("scroll", keep);
  }, [thread.id]);
  // Read only once you're looking: in the background it stays in Needs you, like the notification says (unread.ts).
  useReadWhileShown(thread.id, thread.unread);

  const coder = agentOf(thread.agent, agents, providers);
  // A pair, by name ("Opus 5.5 + Sol"); null for one model.
  const pair = pairOf(thread, agents, providers);
  // The composer's settings: who leads, the sidekick of a pair, the model, effort and access (the
  // sidekick goes in by a spread, so this compiles before and after the composer's type has it).
  const settings: RunSettings = { agent: thread.agent, model: thread.model, effort: thread.effort ?? coder.effort, access: thread.access, ...(thread.sidekick ? { sidekick: thread.sidekick } : {}), ...(thread.tuning ? { tuning: thread.tuning } : {}), ...(thread.sidekickEffort ? { sidekickEffort: thread.sidekickEffort } : {}), ...(thread.effortAlone !== undefined ? { effortAlone: thread.effortAlone } : {}), ...(thread.fast ? { fast: thread.fast } : {}) };
  const open = checkpointsOf(cps).filter((c) => !c.reverted && !c.committed);
  const lines = sumLines(open.flatMap((c) => c.files));
  const openFiles = new Set(open.flatMap((c) => c.files.map((f) => f.path))).size;
  const [wtChanges, setWtChanges] = useState(0);
  // The working tree's lines too, which Changes shows on each file, so the panel's start page says them as well ("2 files +4 −2").
  const [wtLines, setWtLines] = useState({ added: 0, removed: 0 });
  useEffect(() => {
    if (!project?.git || openFiles > 0) return void setWtChanges(0);
    let live = true;
    void rpc("git.status", { projectId: project.id, threadId: thread.id })
      .then((st) => live && (setWtChanges(st.changes.length), setWtLines(sumLines(st.changes))))
      .catch(() => live && setWtChanges(0));
    return () => {
      live = false;
    };
  }, [project?.id, project?.git, thread.id, thread.turns, openFiles]);
  const busy = thread.status === "running";

  // One identity for the session's life, so the timeline's turns don't redraw for a new one each time.
  const review = useCallback((id: string, path?: string) => {
    setFocus({ id, path });
    setDockState((prev) => {
      const next = openTab(prev, "changes");
      keepDock(thread.id, next);
      return next;
    });
  }, [thread.id]);

  // "Open it" on an app made from an offer: in the dock, or as a tab beside Chat (a page is App.tsx's).
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; place: string; threadId?: string }>).detail;
      if (d.threadId && d.threadId !== thread.id) return;
      if (d.place === "tab") setView(d.id);
      else if (d.place === "dock") setDock((x) => openTab(x, `app:${d.id}`));
    };
    window.addEventListener("lc:open-app", on);
    return () => window.removeEventListener("lc:open-app", on);
  }, [thread.id]);

  // ⌘K's "Open Browser" and the like reach this session's dock (its Terminal, the bottom panel).
  useEffect(() => onOpenSurface(thread.id, bring), [thread.id]);
  // Something put in the composer from an app's tab ("Ask … to fix it", composer.put): back to Chat, where it is.
  useEffect(() => onComposerInsert(thread.id, () => setView("chat")), [thread.id]);

  // A panel an agent asks to add comes up in the dock as a preview; once added, a dock panel is
  // itself in the same place (a tab or a page has its own), and a no (or a turn that ended) takes
  // the preview away.
  const panelAsks = useItemsWhere(thread.id, isPanelAsk) as Extract<Item, { kind: "approval" }>[];
  const addons = useEngine((s) => s.addons);
  // Apps placed as a tab beside Chat: each mounts the first time
  // you pick it and keeps running while you're back on Chat.
  const tabApps = appsFor(addons, thread.projectId).filter((a) => a.panel?.place === "tab");
  const [view, setViewState] = useState(() => views.get(thread.id) ?? "chat");
  const [seenViews, setSeenViews] = useState(() => new Set([view]));
  const setView = (v: string) => {
    views.set(thread.id, v);
    setViewState(v);
    setSeenViews((s) => (s.has(v) ? s : new Set(s).add(v)));
  };
  useEffect(() => {
    if (view !== "chat" && !tabApps.some((a) => a.id === view)) setView("chat");
  }, [view, tabApps.map((a) => a.id).join()]);
  // Chat again, or an app's tab: what it holds shows as it is at Quick motion (look.ts, entering).
  useLayoutEffect(() => entering(threadRef.current), [view]);
  useEffect(() => {
    // Each preview comes up once by itself; closed, it stays closed (its card opens it again), even after you've been to another session.
    const fresh = panelAsks.filter((a) => a.state === "asking" && !openedPreviews.has(`preview:${a.id}`)).map((a) => `preview:${a.id}`);
    for (const t of fresh) openedPreviews.add(t);
    setDock((d) => {
      let next = d;
      for (const a of panelAsks) {
        const tab = `preview:${a.id}`;
        if (a.state === "asking") {
          if (fresh.includes(tab) && paneOf(next, tab) < 0) next = openTab(next, tab);
        } else if (paneOf(next, tab) >= 0) next = a.state === "approved" && a.addon?.kind === "panel" && a.addon.place === "dock" ? replaceTab(next, tab, `app:${a.addon.id}`) : closeTab(next, tab);
      }
      // An add-on you removed takes its tabs with it; one only off stays, to say so.
      next = closeWhere(next, (t) => t.startsWith("app:") && Boolean(addons.find((x) => x.id === t.slice(4))?.removed));
      return next === d ? d : next;
    });
  }, [panelAsks, addons]);

  // A path in an answer or a terminal ("src/a.ts:42") brings up this session's Files, which opens the
  // file at its line (Files.tsx); one that names no session goes to the side of Open beside you're
  // in. A web address opens in the browser you use.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<{ path?: unknown; line?: unknown; threadId?: unknown } | undefined>).detail;
      if (d?.threadId ? d.threadId !== thread.id : !keysOn.current) return;
      if (revealFile(thread.id, d)) setDock((x) => openTab(x, "files"));
    };
    window.addEventListener("lc:open-file", onOpen);
    return () => window.removeEventListener("lc:open-file", onOpen);
  }, [thread.id]);
  const links = useMemo(
    () => ({
      openExternal: (href: string) => bridge.openExternal(href),
      openFile: (f: FileLink) => window.dispatchEvent(new CustomEvent("lc:open-file", { detail: { path: f.path, line: f.line, threadId: thread.id } })),
    }),
    [thread.id],
  );
  // The Terminal lives in the bottom panel (bring and fromPanel send it there); a layout kept from
  // before, with it in the right panel, moves it down too.
  useEffect(() => {
    if (paneOf(dock, "terminal") < 0) return;
    setDock((d) => closeTab(d, "terminal"));
    setBelow(true);
  }, [dock]);
  // ⌘F finds in the thread (Review has its own, over the diff). It counts, so ⌘F with the bar open takes you back to its field.
  const [finding, setFinding] = useState(0);
  const findLife = usePresence(finding > 0 && view === "chat", MOTION.menuOut);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!keysOn.current || e.defaultPrevented) return;
      if (!is(e, "find")) return;
      // Focus inside the side panel (Review) or bottom terminal keeps its own ⌘F find bar.
      if (e.target instanceof Element && e.target.closest(".lc-panel, .lc-below")) return;
      // The panel over the whole paper (Review has its own find), or the window too narrow for both,
      // or an app's tab: the chat isn't showing, and a bar opened over it couldn't be seen.
      if (view !== "chat" || (threadRef.current && getComputedStyle(threadRef.current).pointerEvents === "none")) return;
      e.preventDefault();
      setFinding((n) => n + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dock, view]);

  // Select part of an answer and Cite puts it in the composer as a quote. Only an answer of this
  // session's: beside another, a selection over there is that one's to cite.
  const [cite, setCite] = useState<{ text: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const onUp = () =>
      requestAnimationFrame(() => {
        const sel = window.getSelection();
        const text = sel?.toString().trim() ?? "";
        const node = sel?.anchorNode?.parentElement;
        if (!text || !sel?.rangeCount || !node?.closest(".lc-tl .lc-md") || !scroller.current?.contains(node)) return setCite(null);
        const r = sel.getRangeAt(0).getBoundingClientRect();
        // Kept in the window, for a selection that runs past its edge.
        setCite({ text, x: Math.min(Math.max(r.left + r.width / 2, 90), window.innerWidth - 90), y: Math.max(r.top, 48) });
      });
    // The button sits where the selection was; once the timeline moves or the selection goes, it's in the wrong place.
    // Only a scroll that moves the selection: a terminal or a panel printing beside it leaves it be.
    const onScroll = (e: Event) => {
      const at = window.getSelection()?.anchorNode;
      if (!at || (e.target instanceof Node && e.target.contains(at))) setCite(null);
    };
    const onSel = () => {
      if (window.getSelection()?.isCollapsed ?? true) setCite(null);
    };
    document.addEventListener("mouseup", onUp);
    // In capture, as the thread's own scroller's scroll doesn't bubble.
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("selectionchange", onSel);
    return () => {
      document.removeEventListener("mouseup", onUp);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("selectionchange", onSel);
    };
  }, []);

  // A right-click on words in the chat (WordsMenu.tsx) offers the same quote, and Find, which ⌘F opens.
  useEffect(() => {
    if (view !== "chat") return;
    return wordsPlace({ holds: (n: Node) => Boolean(scroller.current?.contains(n)), ask: (words) => words && toComposer(thread.id, quoted(words)), find: () => setFinding((n) => n + 1) });
  }, [thread.id, view]);

  // A project script with keys of its own runs from them, in a Terminal tab of its own.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A dialog (⌘K, a confirm) has the keyboard: a script's keys wait, as ⌘1 to ⌘9 do (App.tsx). So does Settings over the session.
      if (!keysOn.current || document.querySelector("dialog[open]") || settingsOver(e.target, document)) return;
      const x = (project?.scripts ?? []).find((s) => s.key && matches(e, s.key));
      if (!x) return;
      // Ahead of everything else, so a script's keys beat a command on the same ones.
      e.preventDefault();
      e.stopPropagation();
      runScript(thread.id, x);
      setBelow(true);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [thread.id, JSON.stringify(project?.scripts ?? [])]);

  // An agent that wants the Browser brings it up beside the session.
  useEffect(() => onBrowserWanted(thread.id, () => setDock((d) => openTab(d, "browser"))), [thread.id]);

  // A design to look at (the timeline's Open) brings the Design surface up. One an agent just
  // showed does too, when designs open beside the chat and you let the panel come up on its own,
  // unless you're working in another surface (the diff, a terminal): then its card on the
  // timeline opens it when you want. Shown in the chat, it stays there.
  useEffect(() => {
    const onDesign = (e: Event) => {
      const d = (e as CustomEvent<{ threadId?: string; auto?: boolean }>).detail;
      if (d?.threadId !== thread.id) return;
      const look = readLook();
      if (d.auto && (look.designs === "chat" || !look.designsAuto)) return;
      setDock((k) => (d.auto && k.open && !k.panes.some((p) => ["agents", "browser", "design"].includes(p.tab)) ? k : openTab(k, "design")));
    };
    window.addEventListener("lc:open-design", onDesign);
    return () => window.removeEventListener("lc:open-design", onDesign);
  }, [thread.id]);

  // A surface's key (⌘⇧ and its letter, unless you changed it) is its button in the bar, while the
  // session is open: up if it isn't showing, the panel away if it is (dock.ts, toggleTab).
  // Beside another session it's the side you're in that takes it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!keysOn.current) return;
      const has = thereNow.current;
      // One on another computer that neither answers for it nor lets this Mac in has no list, panel or terminal here.
      if (has && !has.surfaces.length) return;
      // The Session key (its id kept, so a binding of yours still works) folds the list and opens it.
      if (is(e, "surface.session")) return void (e.preventDefault(), !e.repeat && foldRef.current());
      // The panel's own key (⌥⌘\) is its toggle at the top row's right end, and Hide the panel in its head.
      if (is(e, "panel")) return void (e.preventDefault(), !e.repeat && setDock((d) => (d.open ? hideDock(d) : showDock(d))));
      const s = SURFACES.find((x) => is(e, `surface.${x.id}`));
      // A surface it doesn't have there keeps its key to itself: the Linked picker, the agents and the designs are this Mac's.
      if (!s || !hasSurface(has, s.id)) return;
      e.preventDefault();
      // The Terminal's key shows the bottom panel, and hides it when it's up, as its button's tip says.
      if (s.id === "terminal") setBelow((b) => !b);
      // The Linked key opens Pull request with its picker open (pr-pick.ts), the project's pull requests in it.
      else if (s.id === "linked") !e.repeat && (askPicker(thread.id), setDock((d) => openTab(d, "pr")));
      // The Agents key opens the agents (Crew.tsx openAgents).
      else if (s.id === "agents") !e.repeat && openAgents(thread.id);
      // Held down, a key repeats: one press is one change, not a panel that flickers.
      else if (!e.repeat) setDock((d) => toggleTab(d, s.id));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // F2 names the session you are in, as it names the row you are on in the list. A field, the terminal, a menu or a dialog that has the keyboard keeps its own F2.
  useEffect(() => {
    if (!named) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "F2" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented || !keysOn.current) return;
      if (anyModal(document.querySelectorAll(MODAL)) || settingsOver(e.target, document)) return;
      if (e.target instanceof Element && e.target !== document.body && (!body.current?.contains(e.target) || e.target.closest(".lc-panel, .lc-below, .lc-apptab"))) return;
      e.preventDefault();
      setRenaming(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [thread.id, named]);

  const send = async (m: { text: string; files: { name: string; data: string }[]; mode: "queue" | "steer"; once?: Outgoing["once"] }) => {
    try {
      const tw = !thread.sideOf && !thread.security && !thread.remote ? /^\/(teamwork|swarm)(?:\s+([\s\S]*))?$/i.exec(m.text.trim()) : null;
      if (tw) {
        const wantMode = tw[1].toLowerCase() === "swarm" ? "swarm" : "teamwork";
        if (!isSwarm(thread) || (thread.swarm?.mode ?? "teamwork") !== wantMode) await rpc("swarm.enable", { threadId: thread.id, enabled: true, mode: wantMode });
        // The team in the Agents panel (the right tab), which opens by itself when the team is turned on.
        showTeam(thread.id);
        const body = (tw[2] ?? "").trim();
        if (!body && !m.files.length) return;
        await rpc("thread.send", { id: thread.id, text: body, files: m.files, mode: m.mode, ...(m.once ? { once: m.once } : {}) });
        stick();
        return;
      }
      // To a session on another computer, the model picked for it in the box goes along (cloud-models.ts).
      const as = sendsAs(thread);
      await rpc("thread.send", { id: thread.id, text: m.text, ...as, files: m.files, mode: m.mode, ...(m.once ? { once: m.once } : {}) });
      if (as.agent) leaveProblem(thread);
      stick();
    } catch (e) {
      fail(e);
      // Thrown on, so the composer puts the message back.
      throw e;
    }
  };
  const update = (patch: Partial<RunSettings>) => {
    const p: Parameters<typeof rpc<"thread.update">>[1] = { id: thread.id };
    if ("agent" in patch) p.agent = patch.agent;
    // One model again is no sidekick (null), a pair its sidekick's model.
    if ("sidekick" in patch) p.sidekick = (patch as { sidekick?: string | null }).sidekick ?? null;
    // Picking who works clears the session's own model (one a usage limit moved it to): undefined would leave it.
    if ("model" in patch) p.model = patch.model ?? null;
    if ("effort" in patch) p.effort = patch.effort;
    if ("access" in patch) p.access = patch.access;
    // A pair's own ways: none left is automatic again (null).
    if ("tuning" in patch) p.tuning = patch.tuning ?? null;
    if ("sidekickEffort" in patch) p.sidekickEffort = patch.sidekickEffort ?? null;
    if ("effortAlone" in patch) p.effortAlone = patch.effortAlone ?? null;
    if ("fast" in patch) p.fast = patch.fast ?? null;
    void rpc("thread.update", p).catch(fail);
  };

  // The dock beside the thread, rather than over the whole paper.
  const beside = dock.open && !dock.full;
  // One on another computer that has none of what the list names has no list. Under an app's own view, and beside the open panel, it steps aside.
  const lists = !dock.open && !bare && view === "chat";
  const shape = lists ? listShape({ room, half, small }) : "none";
  if (over && shape !== "rail") setOver(false);
  /** The wide list, as « and ⌘K ask for it: over the page where the page has no room for it, and with the panel open in the panel's place. */
  const openList = () => {
    if (dock.open) setDock(hideDock);
    if (half || room !== "wide") return void (room !== "tight" && setOver(true));
    setListSmall(false);
  };
  const pressed = useRef(false);
  const fold = () => {
    // By its key or ⌘K with the keyboard in the list: what it was on goes with this shape, so it goes on on the other's arrow.
    if (document.activeElement?.closest(".lc-on-at")) pressed.current = true;
    if (over) return setOver(false);
    if (shape === "list") return setListSmall(true);
    openList();
  };
  const foldRef = useRef(fold);
  foldRef.current = fold;
  useEffect(() => onFoldList(() => (!keysOn.current || bare ? false : (foldRef.current(), true))), [bare]);
  // » and « are each where the other was not: the keyboard goes on on the one that took the pressed one's place.
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    body.current?.querySelector<HTMLElement>(over || shape === "list" ? ".lc-on:not([data-closing]) .lc-on-fd" : ".lc-on-big")?.focus({ preventScroll: true });
  }, [over, shape]);
  // The page's own width says what fits, not the chat's, which the panel takes past it on its way. Read before the first frame is drawn.
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const read = () => el.clientWidth > 0 && setRoom((lastRoom = roomOfPage(el.clientWidth)));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  /*
    While the list or the rail is up the chat and the message box stand in the middle of what it leaves (session-list.ts chatRoom), the room said on
    the thread as an attribute, never asked of it with :has() (app.css, .lc-thread[data-card]). "on" is one that was up as the session opened, so nothing slides each time one
    opens; "open" and "shut" are a change seen here, and ease the chat over (the same rules).
  */
  const roomOf = chatRoom(shape, room);
  const listWas = useRef(roomOf);
  const listMoved = useRef(false);
  // The first frames settle what fits this page: nothing was seen to move yet.
  const settled = useRef(false);
  useEffect(() => void (settled.current = true), []);
  if (listWas.current !== roomOf) {
    listWas.current = roomOf;
    if (settled.current) listMoved.current = true;
  }
  const cardRoom = roomOf ? (listMoved.current ? "open" : "on") : listMoved.current ? "shut" : undefined;
  // Whose room it is, or was until just now, so the chat eases back from the right one.
  const roomLast = useRef<Exclude<typeof roomOf, "">>("list");
  if (roomOf) roomLast.current = roomOf;
  // The column is about to take a new width, drawn frame by frame as the panel or the list comes and goes: the place you were
  // reading is read off the page as it still is, and kept there on the way.
  const widthKey = `${dock.open} ${dock.full} ${roomOf}`;
  const widthWas = useRef(widthKey);
  if (widthWas.current !== widthKey) {
    widthWas.current = widthKey;
    moving.current = performance.now() + MOTION.sideOpen + EXIT_SLACK;
    // At the end the follow keeps the end in view by itself, and the two would pull against each other.
    if (away) reading.take(scroller.current);
  }
  useLayoutEffect(() => {
    const ms = moving.current - performance.now();
    if (ms > 0) wordsOnce(body.current);
    if (ms > 0 && isAway.current) reading.keep(scroller.current, ms);
  }, [widthKey]);
  // The list at the left moving, or an edge dragged, changes the width too, and says nothing first.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let wide = el.clientWidth;
    const bar = () => el.style.setProperty("--lc-bar", `${el.offsetWidth - el.clientWidth}px`);
    bar();
    const ro = new ResizeObserver(() => {
      bar();
      const was = wide;
      wide = el.clientWidth;
      if (was && wide && was !== wide && isAway.current) reading.keep(el, 120);
    });
    ro.observe(el);
    return () => (ro.disconnect(), reading.stop());
  }, []);
  // Each fades where it stands, both ways: while the panel moves too, the thread's edge does, and the list with it if it hung from that.
  const listLife = usePresence(shape === "list", MOTION.menuOut);
  const railLife = usePresence(shape === "rail", MOTION.menuOut);
  const overLife = usePresence(over, MOTION.menuOut);
  // What the panel was shut with, for the list's "Open tabs".
  const tabs = dock.panes.flatMap((p) => p.tabs);
  /*
    Laid over the page the list goes at a press elsewhere, and at Escape once a menu or a dialog it opened, or the card over it, has had that
    Escape. What it opened stands in the layer above the window, so a press there is its own.
  */
  const overAt = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!over) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || overAt.current?.contains(e.target) || e.target.closest(".lc-layer, .lc-on-big, dialog")) return;
      setOver(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.defaultPrevented || anyModal(document.querySelectorAll(MODAL)) || document.querySelector(".lc-layer.lc-pop-panel:not([data-closing])") || overAt.current?.querySelector(".lc-on-card:not([data-closing])")) return;
      e.preventDefault();
      e.stopPropagation();
      pressed.current = true;
      setOver(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => (window.removeEventListener("pointerdown", onDown, true), window.removeEventListener("keydown", onKey, true));
  }, [over]);
  const reviewer = useReviewer(thread);
  /*
    What is pinned under the head (Liner Security's problem, `slot.pin`) runs over the chat and the list's side alike, as tall as its words
    make it: the list starts where the chat does, under it. The chat's own box says when that height changes, since it gets what is left.
  */
  const stageAt = useRef<HTMLDivElement>(null);
  const pinned = Boolean(slot?.pin);
  const [under, setUnder] = useState<number>();
  useLayoutEffect(() => {
    const el = stageAt.current;
    if (!pinned || !el) return setUnder(undefined);
    // Out of sight behind an app's own view it has no place, and nor has the list.
    const read = () => el.offsetParent && setUnder(el.offsetTop);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pinned]);
  // Over the whole window the panel's head row goes into the top row (Switcher.tsx PanelTabs `into`): its two places there.
  const [tabsAt, setTabsAt] = useState<HTMLElement | null>(null);
  const [endAt, setEndAt] = useState<HTMLElement | null>(null);
  const wide = dock.open && dock.full;
  // A pair is spoken to through its lead, which hands its sidekick the work.
  // A mirrored session's empty page names its computer (mirror.tsx), not one of this Mac's agents.
  const elsewhere = thread.remote ? (computerOf(thread)?.name ?? "another computer") : null;
  // What the box asks for: a card over it says it first (signed out, offline), then whose session it is.
  const stop = useStopCard(thread);
  const tripCard = useTripCard(thread, () => setDock((d) => openTab(d, "changes")));
  // An ask waiting on you sits at the composer, over the rest of the tray's head (Ask.tsx).
  const asking = useDockAsk(thread, pair?.lead ?? coder.name);
  const empty = loaded && count === 0;
  // Work a bot started (Thread.work): its bot, for the chip back to its chat and the words on a lock it holds.
  const workBot = useEngine((s) => botById(s.bots, thread.work?.botId));
  const placeholder = stop && !elsewhere ? stopWords(stop, os.here).box : (slot?.placeholder ?? boxWords(thread.work?.helper ? undefined : workBot));

  // ⌥↑ and ⌥↓ go to the prompt before or after the one you're reading (in the composer, only while it's empty).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!keysOn.current) return;
      if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      const t = e.target instanceof Element ? e.target : null;
      // The Terminal's field is always empty, and ⌥ and an arrow mean something to the shell.
      if (t?.closest("input, select, [contenteditable=''], [contenteditable='true'], .xterm") || (t instanceof HTMLTextAreaElement && t.value)) return;
      const el = scroller.current;
      if (!el || !prompts.length) return;
      e.preventDefault();
      // The nearest prompt that going to would move the view up, or down; past the last one is the latest answer.
      const tops = prompts.map((p) => (topOf(el, p.id) ?? 0) - PROMPT_PAD);
      const down = e.key === "ArrowDown";
      const below = el.scrollTop < el.scrollHeight - el.clientHeight - 2;
      const i = down ? (below ? tops.findIndex((t) => t > el.scrollTop + 2) : -1) : tops.findLastIndex((t) => t < el.scrollTop - 2);
      if (i >= 0) toPrompt(el, prompts[i].id);
      else if (down) jump();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prompts, jump]);

  // PageUp and PageDown in the message box scroll the chat above it, and Home and End from the box's start or end go to
  // the chat's top or end (composer-rules.ts chatScrollKey). Heard on the window, after the box's own keys had their say.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!keysOn.current) return;
      const box = e.target;
      const el = scroller.current;
      if (!(box instanceof HTMLTextAreaElement) || !el || !foot.current?.contains(box)) return;
      const go = chatScrollKey({ key: e.key, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, composing: e.isComposing || e.keyCode === 229, defaultPrevented: e.defaultPrevented }, { selectionStart: box.selectionStart, selectionEnd: box.selectionEnd, length: box.value.length, scrollTop: box.scrollTop, scrollHeight: box.scrollHeight, clientHeight: box.clientHeight });
      if (!go) return;
      e.preventDefault();
      if (go === "end") return jump();
      // A page is what shows above the box, which floats over the chat's foot, less a little to read on from.
      const page = Math.max(40, (el.clientHeight - (foot.current?.offsetHeight ?? 0)) * 0.9);
      if (go === "page-down") return el.scrollBy({ top: page, behavior: prefersReducedMotion() ? "auto" : "smooth" });
      // Going up lets go of the end, as a scroll up by hand does, or the next line of a reply pulls the chat back down. It
      // goes in one step: an eased one's first frames are still near the end, which the follow takes as back at the end.
      letGo(el);
      if (go === "top") el.scrollTop = 0;
      else el.scrollTop -= page;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [jump]);

  const [belowH, setBelowH] = useBelowHeight();
  /*
    The terminal comes up from the foot with the message box riding on it, and goes back down (session-moves.ts rideBelow). On its way
    ("over") it lies over the foot of a page laid out as if it weren't there; up, it has its own row. One that is up as the session
    opens is there at once, and so is one under Reduce motion.
  */
  const belowOn = below && hasSurface(there, "terminal");
  const [belowAt, setBelowAt] = useState<"shut" | "over" | "up">(belowOn ? "up" : "shut");
  const [belowWas, setBelowWas] = useState(belowOn);
  const belowTop = useRef(0);
  if (belowWas !== belowOn) {
    setBelowWas(belowOn);
    setBelowAt(prefersReducedMotion() ? (belowOn ? "up" : "shut") : "over");
    belowTop.current = scroller.current?.scrollTop ?? 0;
  }
  useLayoutEffect(() => {
    if (belowAt === "over" && threadRef.current) rideBelow(threadRef.current, belowOn, belowTop.current, () => setBelowAt(belowOn ? "up" : "shut"));
    else endRide(threadRef.current);
  }, [belowOn, belowAt]);
  // When the session is too narrow for thread + panel side by side (<= 786px), opening the bottom terminal yields the side panel instead of letting .lc-thread + .lc-below collapse to 0px.
  useEffect(() => {
    if (!below || !dock.open) return;
    const w = body.current?.clientWidth ?? 0;
    if (w > 0 && w <= 786) setDock((d) => ({ ...d, open: false }));
  }, [below]);

  return (
    <MarkdownLinks.Provider value={links}>
    <SideKeys.Provider value={keys}>
    <div
      className={slot?.className ? `lc-session ${slot.className}` : "lc-session"}
      data-panel={dock.open || undefined}
      data-wide={(dock.open && dock.full) || undefined}
      data-left-wide={leaving?.full || undefined}
      data-refit={refit || undefined}
      data-panes={dock.open && dock.panes.length > 1 ? 2 : undefined}
      data-beside={beside || undefined}
      data-resizing={resizing || undefined}
      style={panelW ? ({ "--lc-panel-w": `${panelW}px` } as CSSProperties) : undefined}
    >
      <div ref={body} className="lc-body">
        <section ref={threadRef} className="lc-thread" aria-label="Session" data-below={belowAt === "shut" ? undefined : belowAt} data-card={cardRoom} data-room={roomLast.current} style={belowAt !== "shut" && belowH ? ({ "--lc-below-h": `${belowH}px` } as CSSProperties) : undefined}>
          <header className="lc-top" data-drag>
            {!sidebar && (
              <ShowSidebar onShow={onSidebar} />
            )}
            {renaming ? (
              <input
                className="lc-title-edit"
                defaultValue={thread.title}
                aria-label="Session name"
                autoFocus
                // Its words are picked as it comes, so a new name takes their place as you type.
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  if (e.key === "Escape") setRenaming(false);
                }}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== thread.title) void rpc("thread.update", { id: thread.id, title: v }).catch(fail);
                  setRenaming(false);
                }}
              />
            ) : (
              <>
                {!slot && <SessionIcon thread={thread} size={17} />}
                {/* One on another computer is named there, which only a newer Liner Code there does for this Mac. */}
                <h1 className="lc-title" key={thread.title} onDoubleClick={named ? () => setRenaming(true) : undefined} title={named ? "Double-click to rename" : undefined}>
                  <SessionName id={thread.id}>{slot?.title ?? thread.title}</SessionName>
                </h1>
                {/* A mirror's project is its computer, which the line under its box names. */}
                {project && !thread.remote && <Where project={project} />}
              </>
            )}
            {!thread.remote && <ModeChip thread={thread} />}
            {tabApps.length > 0 && (
              <div className="lc-views" role="tablist" aria-label="Session views">
                {[{ id: "chat", name: "Chat", Icon: I.comment }, ...tabApps.map((a) => ({ id: a.id, name: a.name, Icon: appIcon(a.panel?.icon) }))].map((v) => (
                  <button key={v.id} type="button" role="tab" className="lc-view-b l-focus" aria-selected={view === v.id} onClick={() => setView(v.id)}>
                    <v.Icon size={14} />
                    <span>{v.name}</span>
                  </button>
                ))}
              </div>
            )}
            {/* Over the whole window: the panel's tabs and + after the title (board 4 topic 1). */}
            {wide && <span ref={setTabsAt} className="lc-top-tabs" />}
            <span className="lc-grow" data-drag />
            {/* Work of a group chat goes back to the group; any other bot's work says who runs it. */}
            {thread.work?.groupId ? <TalkChip thread={thread} /> : thread.work && <RunBy thread={thread} />}
            {/* In a half the rail holds the ways into the panel, so its button stays out. */}
            <TopToggles
              more={<SessionMore thread={thread} project={project} splits={splits} onRename={named ? () => setRenaming(true) : undefined} onOpen={onOpenSession} reviewer={shape === "none" && !there ? reviewer : undefined} />}
              panel={bare || (half && shape === "rail") ? undefined : { open: dock.open, onShow: () => setDock((d) => showDock(d)) }}
            />
            {/* …and Back beside the chat and Hide the panel at its end, where Fill the window and Hide were. */}
            {wide && <span ref={setEndAt} className="lc-top-end" />}
            {onCloseSide && (
              <button type="button" className="lc-tb l-focus" aria-label="Close this side" title="Close this side" onClick={onCloseSide}>
                <I.close size={16} />
              </button>
            )}
          </header>
          {slot?.pin}
          <div ref={stageAt} className="lc-stage" hidden={view !== "chat"}>
            <div ref={scroller} className="lc-scroll">
              <div ref={contentRef} className="lc-scroll-in">
                {empty ? (
                  <div className="lc-fresh">
                    {/* A model picked by itself, or leading a pair, shows its maker's mark as the picker draws it; one of your agents its own glyph. */}
                    {thread.agent.startsWith("@") ? (
                      <span className="lc-disc" style={{ width: 34, height: 34 }} aria-hidden>
                        <ModelMark kind={markOf(coder.model)} size={20} />
                      </span>
                    ) : (
                      <Disc agent={coder} size={34} />
                    )}
                    <b>{elsewhere ? `A session on ${elsewhere}` : `A new session with ${pair?.name ?? coder.name}`}</b>
                    <span>{pair ? `${pair.lead} leads and hands ${pair.side} the work it can spell out. ` : ""}Say what you need below. Anything that needs you will wait here as a card.</span>
                  </div>
                ) : !loaded && failed ? (
                  <div className="lc-tl-wait" role="alert">
                    <b>Couldn't open this session</b>
                    <span>{failed}</span>
                    <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => load(true)}>
                      Try again
                    </button>
                  </div>
                ) : !loaded ? (
                  // Still coming: a word only after a moment, so a quick open shows nothing in between.
                  <div className="lc-tl-wait" role="status">
                    {slow && <span className="l-shimmer">Opening the session</span>}
                  </div>
                ) : (
                  <>
                    {/* Work a group chat asked for says where, once, over its chat. */}
                    {thread.work?.groupId && <AskedIn thread={thread} />}
                    <Timeline threadId={thread.id} docked teamCard={false} seen={seen.current ?? NONE_SEEN} onReview={review} reviewing={dock.open && dock.panes.some((p) => p.tab === "changes") ? focus : null} onGrow={follow} draw={slot?.draw} />
                  </>
                )}
                {loaded && slot?.end?.((tab) => setDock((d) => openTab(d, tab)))}
                <ShipCard thread={thread} />
              </div>
            </div>
            <PromptMap prompts={prompts} scroller={scroller} />
          </div>
          <Announcer status={thread.status} turns={thread.turns} who={pair?.lead ?? coder.name} waits={Boolean(thread.problem?.waits)} asks={waitsAnswer(thread)} />
          {findLife.mounted && <FindBar root={contentRef} asked={finding} closing={findLife.closing} onClose={() => setFinding(0)} onMove={() => scroller.current && letGo(scroller.current)} />}
          {cite && (
            <button
              type="button"
              className="lc-cite l-glass l-focus"
              style={{ left: cite.x, top: cite.y }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                // Pressed, it fades where it is; gone with its selection or a scroll, it goes at once, as it would hang in the wrong place.
                partingOf(e.currentTarget, MOTION.menuOut);
                toComposer(thread.id, quoted(cite.text));
                window.getSelection()?.removeAllRanges();
                setCite(null);
              }}
            >
              <I.comment size={12} />
              Cite in composer
            </button>
          )}
          {tabApps.map((a) =>
            seenViews.has(a.id) ? (
              <div key={a.id} className="lc-apptab" role="tabpanel" aria-label={a.name} hidden={view !== a.id}>
                <AddonView addon={a.id} thread={thread} agentName={pair?.lead ?? coder.name} visible={view === a.id} />
              </div>
            ) : null,
          )}
          <div ref={foot} className="lc-thread-foot" hidden={view !== "chat"}>
            {jumpLife.mounted && (
              <button type="button" className="lc-jump l-glass l-focus" data-closing={jumpLife.closing || undefined} inert={jumpLife.closing || undefined} onClick={jump}>
                <I.chevD size={14} />
                Latest
              </button>
            )}
            {/* A working turn's live line, pinned over the tray only while the turn's own first row is scrolled out of view (Timeline.tsx TurnLive). */}
            {loaded && <LiveLine threadId={thread.id} />}
            {/* A mirrored session whose computer sleeps: said over its box, in amber (mirror.tsx). */}
            {thread.remote && <MirrorNote thread={thread} />}
            {thread.goal?.status === "active" && (
              <div className="lc-goal" role="status">
                <span className="lc-goal-k">Goal</span>
                <span className="lc-goal-t" title={thread.goal.text}>
                  {thread.goal.text}
                </span>
                <span className="lc-quiet lc-goal-n">
                  turn {thread.goal.turns} of {thread.goal.max}
                </span>
                <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => void rpc("thread.send", { id: thread.id, text: "/goal stop" }).catch(fail)}>
                  Stop the goal
                </button>
              </div>
            )}
            {project && (
              <div className="lc-compose">
                <Composer
                  variant="session"
                  project={project}
                  thread={thread}
                  settings={settings}
                  onSettings={update}
                  onSend={send}
                  onStop={() => void rpc("thread.stop", { id: thread.id }).catch(fail)}
                  onNewAgent={onNewAgent}
                  busy={busy}
                  placeholder={placeholder}
                  autoFocus
                  ask={asking ?? undefined}
                  // Opened from Imported and not carried on yet: whose it was, and that writing here goes on with it.
                  top={thread.imported ? <FromRow source={thread.imported.source} at={Math.min(thread.imported.at, thread.updatedAt)} /> : undefined}
                  // A bot's work that only reads stays at Read only, whatever asks for more: its page changes that.
                  accessLock={thread.work?.reads ? readsLock(workBot?.name ?? "This bot") : undefined}
                  // The one card over the box: an ask waiting on you, else why the session can't go on, else a bot's work ready to land.
                  // Who the work waits on is the card at the chat's end now (Crew.tsx
                  // CrewCard), not a strip here (SPEC rule 6). What is to commit has no row over the box any more (the owner,
                  // 2026-12-05): the list's Changes row, Changes' own foot and a typed ask reach it.
                  dock={asking ? <AskDock dock={asking} by={thread.work?.helper ? undefined : workBot} /> : tripCard ? tripCard : stop ? <StopCard thread={thread} card={stop} /> : thread.work ? <LandCard thread={thread} onLook={() => setDock((d) => openTab(d, "changes"))} onKeep={() => foot.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus()} /> : undefined}
                  mates={slot || thread.security || thread.remote ? undefined : { onHanded: (to) => toast(`Sent to ${andList(to.map((b) => b.name))}`, { description: "It answers in its own chat.", action: { label: "Open", onClick: () => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id: to[0].threadId } })) } }) }}
                />
              </div>
            )}
          </div>
          {belowAt !== "shut" && (
            <div className="lc-below" role="region" aria-label="Bottom panel" inert={!below || undefined}>
              <TerminalGrip thread={threadRef} height={belowH} onHeight={setBelowH} onDrag={setResizing} />
              {/* Its contents show as they are at Quick motion; the drawer itself moves (rideBelow). */}
              <div ref={entering} className="lc-below-in">
                <Boundary label="Terminal" quiet>
                  <Suspense fallback={null}>
                    <TerminalSurface thread={thread} visible below lead={project && !there && <ScriptsPick project={project} onRun={(x) => (runScript(thread.id, x), setBelow(true))} />} onHide={() => setBelow(false)} />
                  </Suspense>
                </Boundary>
              </div>
            </div>
          )}
        </section>
        {/* Over the page and not in the chat's column, whose edge moves with the panel: it stands still while it comes and goes. */}
        {(listLife.mounted || railLife.mounted || overLife.mounted) && (
          <div className="lc-on-at" data-below={belowAt === "up" || undefined} style={{ ...(under !== undefined ? { "--lc-on-top": `${under}px` } : {}), ...(belowAt === "up" && belowH ? { "--lc-below-h": `${belowH}px` } : {}) } as CSSProperties}>
            {railLife.mounted && <OnSessionRail thread={thread} changes={openFiles || wtChanges} reviewer={there ? undefined : reviewer} onOpen={bring} below={below} onBig={() => ((pressed.current = true), over ? setOver(false) : openList())} lit={over} came={listMoved.current} closing={railLife.closing} />}
            {listLife.mounted && <OnSession thread={thread} changes={openFiles || wtChanges} reviewer={there ? undefined : reviewer} onOpen={bring} tabs={tabs} below={below} onSmall={() => ((pressed.current = true), setListSmall(true))} came={listMoved.current} closing={listLife.closing} />}
            {overLife.mounted && (
              <div ref={overAt} className="lc-on-over" style={{ "--lc-on-foot": `${foot.current?.offsetHeight ?? 132}px` } as CSSProperties}>
                <OnSession thread={thread} changes={openFiles || wtChanges} reviewer={there ? undefined : reviewer} onOpen={(t) => (setOver(false), bring(t))} tabs={tabs} below={below} onSmall={() => ((pressed.current = true), setOver(false))} over came closing={overLife.closing} />
              </div>
            )}
          </div>
        )}
        {beside && <PanelGrip body={body} width={panelW} onWidth={setPanelW} onDrag={setResizing} />}
        {(dock.open || leaving) && (
          <SessionPanel
            thread={thread}
            dock={dock.open ? dock : leaving!}
            onDock={fromPanel}
            counts={{ changes: openFiles || wtChanges || undefined }}
            // The checkpoints' lines when the session's turns made the changes, else the working tree's, as Changes shows them.
            changes={{ files: openFiles || wtChanges, added: openFiles > 0 ? lines.added : wtLines.added, removed: openFiles > 0 ? lines.removed : wtLines.removed }}
            onBelow={setBelow}
            onMake={() => putInComposer(thread.id, "Make me a panel that ")}
            focus={focus}
            onFocus={setFocus}
            agentName={pair?.lead ?? coder.name}
            onOpenSession={onOpenSession}
            onRoutine={onRoutine}
            leaving={!dock.open}
            head={wide && tabsAt && endAt ? { tabs: tabsAt, end: endAt } : null}
          />
        )}
      </div>
    </div>
    </SideKeys.Provider>
    </MarkdownLinks.Provider>
  );
});

/** How much room the last page had, so the next one opens with what fits it. */
let lastRoom: PageRoom = "wide";

/** The project a session works in, in grey after its title. */
const Where = ({ project }: { project: Project }) => (
  <span className="lc-top-pj" title={os.tilde(project.path)}>
    {project.name}
  </span>
);

/** The dock: each of its surfaces reads only the part of the timeline it shows (Panel.tsx), so a reply's words don't redraw it. */
function SessionPanel(props: ComponentProps<typeof Panel>) {
  return <Panel {...props} />;
}


/**
  The block at the top of the view, and how far above the view's top it starts. The turn there first, by the turns' own boxes, then
  the block in it: a turn far from the view skips its layout (surfaces.css, content-visibility), and measuring blocks inside such
  turns laid each one out again, some 30ms at every scroll of a long chat.
*/
function blockAt(el: HTMLElement) {
  const top = el.getBoundingClientRect().top;
  const under = (all: NodeListOf<HTMLElement>) => {
    let lo = 0;
    let hi = all.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (all[m].getBoundingClientRect().bottom > top) hi = m;
      else lo = m + 1;
    }
    return all[lo];
  };
  const b = under((under(el.querySelectorAll<HTMLElement>(".lc-turn")) ?? el).querySelectorAll<HTMLElement>("[data-item]"));
  return b ? { id: b.dataset.item!, off: b.getBoundingClientRect().top - top } : undefined;
}
/**
  The prompt you're reading under: the last one that starts at the top of the view or above it,
  or, scrolled to the end where the last prompts can't reach the top, in its upper part. -1 above the first.
  `no`: each prompt's number by its item. This runs at every frame of a scroll, a reply's own following included, so the turn under
  the line is found by the turns' boxes and only the prompts in it are looked at, never one search of the page for each prompt.
*/
function promptAt(el: HTMLElement, no: ReadonlyMap<string, number>) {
  const end = el.scrollHeight - el.clientHeight - el.scrollTop < 4;
  const line = el.scrollTop + (end ? el.clientHeight * 0.6 : PROMPT_PAD + 24);
  const zero = el.getBoundingClientRect().top - el.scrollTop;
  const turns = el.querySelectorAll<HTMLElement>(".lc-turn");
  const under = lastAtOrAbove(turns.length, (i) => turns[i].getBoundingClientRect().top - zero, line);
  // A turn far from the view skips its layout (surfaces.css, content-visibility), and measuring a
  // block inside it lays the turn out again, every frame of a scroll. The turn's own box answers
  // whenever the line is outside it; only the turn the line crosses, which is drawn, is measured inside.
  const crossed = under >= 0 && turns[under].getBoundingClientRect().bottom - zero > line;
  for (let t = under; t >= 0; t--) {
    let at = -1;
    for (const b of turns[t].querySelectorAll<HTMLElement>("[data-item]")) {
      const i = no.get(b.dataset.item!);
      if (i !== undefined && i > at && (!crossed || t < under || b.getBoundingClientRect().top - zero <= line)) at = i;
    }
    if (at >= 0) return at;
  }
  return -1;
}
function toPrompt(el: HTMLElement, id: string) {
  const t = topOf(el, id);
  if (t === null) return;
  letGo(el);
  el.scrollTo({ top: Math.max(0, t - PROMPT_PAD), behavior: prefersReducedMotion() ? "auto" : "smooth" });
}

/*
  Your prompts as a column of ticks at the thread's left edge, one each, the one you're reading
  under drawn darker: point at one to read it, press it to go there. Where there are more than the
  column has room for, neighbours share a tick, which goes to the first of them (prompt-at.ts).
  Fewer than three prompts need no map.
*/
function PromptMap({ prompts, scroller }: { prompts: Item[]; scroller: RefObject<HTMLDivElement | null> }) {
  const [at, setAt] = useState(-1);
  const [hover, setHover] = useState<number | null>(null);
  const many = prompts.length >= 3;
  const column = useRef<HTMLElement>(null);
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const el = column.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [many]);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !many) return;
    let frame = 0;
    const no = new Map(prompts.map((p, i) => [p.id, i] as const));
    const look = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setAt(promptAt(el, no)));
    };
    look();
    el.addEventListener("scroll", look, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", look);
    };
  }, [prompts, many]);
  if (!many) return null;
  const groups = tickGroups(prompts.length, tickCount(prompts.length, height));
  const now = at < 0 ? -1 : tickOf(at, prompts.length, groups.length);
  const name = (g: { first: number; last: number }) => (g.last > g.first ? `Prompts ${g.first + 1} to ${g.last + 1}` : `Prompt ${g.first + 1}`);
  // A tick pointed at as the window grew shorter may be gone.
  const over = hover !== null ? groups[hover] : undefined;
  const shown = over && prompts[over.first];
  const text = shown?.kind === "user" ? shown.text.replace(/\s+/g, " ").trim() : "";
  return (
    <nav ref={column} className="lc-pmap" aria-label="Your prompts" style={{ "--n": prompts.length, "--ticks": groups.length } as CSSProperties} onMouseLeave={() => setHover(null)}>
      {groups.map((g, i) => {
        const p = prompts[g.first];
        return (
          <button
            key={p.id}
            type="button"
            className="lc-pmap-tick l-focus"
            data-at={i === now || undefined}
            data-near={hover !== null && Math.abs(i - hover) === 1 ? true : undefined}
            data-hover={i === hover || undefined}
            aria-label={`${name(g)}: ${p.kind === "user" ? p.text.slice(0, 80) : ""}`}
            aria-current={i === now ? "location" : undefined}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            onClick={() => scroller.current && toPrompt(scroller.current, p.id)}
          />
        );
      })}
      {over && (
        <span className="lc-pmap-tip l-glass" style={{ "--i": hover } as CSSProperties} aria-hidden>
          <small className="l-num">{name(over)}</small>
          {text.length > 160 ? `${text.slice(0, 159)}…` : text || "A message with files"}
        </span>
      )}
    </nav>
  );
}

/*
  Says out loud, once, when the agent finishes, needs you or runs into a problem: a polite live
  region VoiceOver reads without moving you.
  It's written straight to the page, so speaking redraws nothing, and cleared after a while so it
  isn't read again when focus comes back.
*/
function Announcer({ status, turns, who, waits, asks }: { status: Thread["status"]; turns: number; who: string; /** It waits on an answer, which its team's work can come to after the turn. */ asks: boolean; /** Cut as the internet went: the card over the box says so itself, and it is no problem of the agent's. */ waits?: boolean }) {
  const region = useRef<HTMLDivElement>(null);
  const was = useRef({ status, turns, asks });
  const clear = useRef(0);
  useEffect(() => {
    const before = was.current;
    was.current = { status, turns, asks };
    const el = region.current;
    if ((before.status === status && before.turns === turns && (before.asks || !asks)) || !el) return;
    // A short turn can start and end between two looks (a window out of sight looks less often): a new turn that ended counts too.
    const ran = before.status === "running" || turns > before.turns;
    const text =
      asks ? `${who} needs you` : status === "error" ? (waits ? null : `${who} ran into a problem`) : status === "limited" ? `${who} hit its usage limit` : ran && (status === "idle" || status === "done") ? `${who} finished` : null;
    if (!text) return;
    window.clearTimeout(clear.current);
    // The same words twice count as new with a space after them.
    el.textContent = el.textContent === text ? `${text}\u00a0` : text;
    clear.current = window.setTimeout(() => (el.textContent = ""), 7000);
  }, [status, turns, who, asks]);
  useEffect(() => () => window.clearTimeout(clear.current), []);
  // No role="status": a live region alone is read the same, without being taken for a status bar.
  return <div ref={region} className="l-sr-only" aria-live="polite" />;
}

/**
  The Reviewer as its row on the session's list says it: its last word on this session's changes (Reading, Passed, Blocked, the words
  a turn's last line uses) in its colour, else the model that will read them, or Off when it doesn't read here. Pressed, its own menu opens beside: read each
  change or not, for this session (thread.update's review), who reads (your pick for every session, or Automatic), what it does, and
  the way to its settings. Its findings stay on each turn's last line. On, with nobody ready to read (the menu's "Nobody ready",
  reviewerNow), it says so rather than promise a reading that won't come.
*/
function useReviewer(thread: Thread): ReviewerSay {
  const settings = useEngine((s) => s.settings);
  const providers = useEngine((s) => s.providers);
  const agents = useEngine((s) => s.agents);
  const on = reviewOn(thread, settings);
  const v = thread.verdict;
  const { now } = reviewerNow(thread, myPicks(settings), agents, providers);
  const state = v?.state === "checking" ? "checking" : !on ? "off" : v?.state ?? (now ? undefined : "nobody");
  // With nothing newer to say, who will read says more than that it is on: your pick, or the one Automatic finds now.
  const who = !state && now ? modelLabel(now, providers) : undefined;
  const word = who ?? (state === "checking" ? "Reading" : state === "verified" ? "Passed" : state === "blocked" ? "Blocked" : state === "off" ? "Off" : "Nobody ready");
  const tip = who ? `${who} reads each change before it's yours` : state === "checking" ? "The Reviewer is reading the changes" : state === "off" ? "The Reviewer doesn't read this session's changes" : state === "nobody" ? "Nobody else is ready to read changes yet: sign in to another tool, or pick one here" : v?.note || "The Reviewer reads each change before it's yours";
  return { on, state, word, ...(who ? { short: shortModel(who) } : {}), tip, menu: (close) => <ReviewerMenu thread={thread} on={on} close={close} /> };
}

/** Who reads this session's changes now: your pick, else the one Automatic finds; null when nobody is ready. The bar's word and its menu read it alike. */
function reviewerNow(thread: Thread, picks: ReturnType<typeof myPicks>, agents: Parameters<typeof threadModel>[1], providers: Parameters<typeof threadModel>[2]) {
  // The lead writes the change, and in a pair its sidekick too: the Reviewer is chosen against both, the lead first.
  const lead = threadModel(thread, agents, providers);
  const writers = lead ? [lead, ...(isPair(thread) ? [thread.sidekick!] : [])] : [];
  return { lead, writers, now: writers.length ? reviewerFor(writers, providers, picks) : null };
}

function ReviewerMenu({ thread, on, close }: { thread: Thread; on: boolean; /** The menu's own close: the picker's Add a tool and Reviewer settings shut it before Settings opens. */ close: () => void }) {
  const settings = useEngine((s) => s.settings);
  const providers = useEngine((s) => s.providers);
  const agents = useEngine((s) => s.agents);
  const picks = myPicks(settings);
  const { lead, writers, now } = reviewerNow(thread, picks, agents, providers);
  const auto = writers.length ? reviewerFor(writers, providers, picks, true) : null;
  const mine = picks.checker && now === picks.checker ? picks.checker : undefined;
  const label = (ref: string) => modelLabel(ref, providers);
  const pick = (ref: string | undefined, done: () => void) => (savePick(settings, "checker", ref), done());
  return (
    <>
      <Row title="Read each change" sw={on} onPick={() => void rpc("thread.update", { id: thread.id, review: !on }).catch(fail)} />
      {on && (
        <SubMenu title="Who reads" value={now ? (mine ? label(now) : "Automatic") : "Nobody ready"} note="For new sessions and the ones you have" label={`Default reviewer for new sessions: ${now ? (mine ? label(now) : `Automatic, ${label(now)}`) : "nobody ready"}. Change it`}>
          {/* Automatic is a row over the short list, in the one panel, as the who panel has Fusion there. */}
          {(done) => <ModelPicker value={mine} autoFocus onClose={close} onPick={(ref) => pick(ref, done)} first={<Row title="Automatic" rove note={auto ? (lead && makerOf(auto) === makerOf(lead) ? `${label(auto)} now: nothing of another maker is ready` : `${label(auto)} now: another maker than the lead's`) : "Nobody else is ready"} end={auto ? label(auto) : "None ready"} on={!mine} onPick={() => pick(undefined, done)} />} />}
        </SubMenu>
      )}
      <MenuFoot>
        {on && !now
          ? "Nobody else is ready to read changes yet: sign in to another tool, or pick one here."
          : on
          ? `${now && lead && makerOf(now) === makerOf(lead) ? label(now) : "Another maker than the lead's"} reads each change before it's yours, and sends back what must be fixed.${settings.reviewSmall ? "" : " A few lines, or docs alone, go through."}`
          : "Changes are yours as they are."}
      </MenuFoot>
      <Sep />
      {/* The pop-up shuts as Settings opens, so it isn't left over the page it opened (the person, 2026-12-12). */}
      <Row title="Reviewer settings" icon={<I.settings size={16} />} onPick={() => (close(), window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "agentic" })))} />
    </>
  );
}

/** The project's scripts, each a press away; a new one can come straight from package.json. */
function ScriptsPick({ project, onRun }: { project: Project; onRun: (s: { name: string; command: string }) => void }) {
  const [npm, setNpm] = useState<string[] | null>(null);
  const scripts = project.scripts ?? [];
  const add = (name: string) => void rpc("project.update", { id: project.id, scripts: [...scripts, { id: `s${Date.now().toString(36)}`, name, command: `npm run ${name}` }] }).catch((e) => toast.error(String(e?.message ?? e)));
  // Run is the first thing in the bottom panel's row, at its left end, so its menu opens from there rightwards.
  return (
    <Pop
      label="Run a script"
      menu
      align="start"
      triggerClass="lc-ib lc-terms-run"
      trigger={
        <>
          <I.play size={12} />
          Run
        </>
      }
    >
      {(close) => (
        <ScriptsMenu
          scripts={scripts}
          npm={npm}
          onOpen={() => {
            // A statement, not `npm === null && …`: an effect's return is its clean-up, and `false` isn't one.
            if (npm === null) void rpc("project.npmScripts", { projectId: project.id }).then(setNpm).catch(() => setNpm([]));
          }}
          onRun={(x) => (close(), onRun(x))}
          onAdd={add}
        />
      )}
    </Pop>
  );
}
function ScriptsMenu({ scripts, npm, onOpen, onRun, onAdd }: { scripts: ProjectScript[]; npm: string[] | null; onOpen: () => void; onRun: (s: ProjectScript) => void; onAdd: (name: string) => void }) {
  useEffect(onOpen, []);
  const fresh = (npm ?? []).filter((n) => !scripts.some((x) => x.command === `npm run ${n}`));
  return (
    <>
      {scripts.map((x) => (
        <Row key={x.id} title={x.name} end={x.command} note={x.command} icon={<I.play size={16} />} onPick={() => onRun(x)} />
      ))}
      {/* Until package.json has been read there may be scripts to offer: it says it is reading, not that there are none. */}
      {scripts.length === 0 && npm === null && <MenuNone busy>Reading package.json</MenuNone>}
      {/* "No scripts yet" only when there are none to run and none to add: over package.json's own scripts it said the opposite of the rows under it. */}
      {scripts.length === 0 && npm !== null && fresh.length === 0 && <MenuNone>No scripts yet. Add one from package.json, or in Settings, Projects.</MenuNone>}
      {fresh.length > 0 && (
        <>
          {scripts.length > 0 && <Sep />}
          <PanelHead>From package.json</PanelHead>
          {fresh.slice(0, 6).map((n) => (
            <Row key={n} title={n} note={`Add npm run ${n} as a script`} icon={<I.plus size={16} />} onPick={() => onAdd(n)} />
          ))}
        </>
      )}
    </>
  );
}
