/*
  The session's two rows of controls (line and dot, board Main, 2026-11-27).

  The chat's top row ends in ··· (SessionTop.tsx SessionMore: what acts on the session itself) and the panel's button, which shows only
  while the panel is hidden; open, the panel closes from its own head.

  The panel's head row (Panel.tsx draws it) always names its five main surfaces (surface-row.ts PANEL_FIRST), open or not, then
  whatever else is open, by name and a count where there is one, the one showing filled; then +, the start page as a menu (board 4 topic 3): the surfaces that hold
  something now with their keys, a tick on the open ones, More for the rest, and what listens. At its right end: fill the
  window, and × to close the panel (⌥⌘\ too). Over the whole window the row goes into the session's top row (board 4 topic 1).
  Pressing a tab shows it. The one on screen has its ×, one of the five too (its name stays), and + puts any away (its ticked row). Every surface is reachable from + (at
  most through More) and by its key (Session.tsx).
*/
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { isSwarm, type LocalServer, type Thread } from "@contracts";
import { isSubagent, rpc, useEngine, useItemsWhere } from "./engine";
import { I } from "./icons";
import { plural } from "./model";
import { appIcon, appsFor } from "./Addon";
import { usePins } from "./TopBar";
import { shortcutOf } from "./keymap";
import { runScript, SURFACES, surfaceOf, type Tab } from "./Surfaces";
import { closeTab, hideDock, onScreen, openTab, type DockState } from "./dock";
import { hasAgents } from "./agent-rows";
import { agentsName } from "./team-list.ts";
import { canPr, fadeOf, hasCanvas, isCanvasItem, moreRows, PANEL_FIRST, openInView, pickOf, SESSION_ONLY, surfaceRows, type RowPick } from "./surface-row";
import { useThere } from "./mirror";
import { Kbd, MenuFoot, Pop, Row, Sep, SubMenu } from "./ui";
import { followTabs } from "./session-moves.ts";
import * as os from "./os";

export const keys = (id: string) => os.keys(shortcutOf(id) ?? []) || undefined;

/**
  What a row's press does (surface-row.ts RowPick), for + and the panel's start page (PanelStart.tsx) alike, so the two
  never open a surface two ways: a surface showing now is put away, one behind another comes up, a new one opens as a tab.
*/
export function runPick({ thread, dock, onDock, onBelow, onMake }: { thread: Thread; dock: DockState; onDock: (d: DockState) => void; onBelow: (on: boolean) => void; onMake: () => void }, pick: RowPick) {
  if (pick.kind === "terminal") return (runScript(thread.id, { name: "Shell", command: "" }), onBelow(true));
  if (pick.kind === "make") return onMake();
  if (pick.kind === "side") return onDock(openTab(dock, "side"));
  const tab = pick.tab;
  onDock(onScreen(dock, tab) ? closeTab(dock, tab) : openTab(dock, tab));
}
/** "Show the panel (⌥⌘\)": a toggle's tooltip with its key, when it has one. Only the panel's toggles show a key in a tip. */
const tip = (words: string, id?: string) => (id && keys(id) ? `${words} (${keys(id)})` : words);

/** The top row's right end: ··· (`more`, SessionTop.tsx SessionMore), then the panel's button while the panel is hidden; none (`panel` left out) where the session's rail is the way into it. */
export function TopToggles({ more, panel }: { more: ReactNode; panel?: { open: boolean; onShow: () => void } }) {
  return (
    <div className="lc-sw" role="toolbar" aria-label="More for this session, and the panel">
      {more}
      {panel && !panel.open && (
        <button type="button" className="lc-sw-b l-focus" aria-pressed={false} aria-label="Show the panel" title={tip("Show the panel", "panel")} onClick={panel.onShow}>
          <I.panel size={16} />
        </button>
      )}
    </div>
  );
}

/**
  The panel's head row: the five main surfaces, then a tab for each other one the panel holds in the order they were opened, +,
  then fill the window and close the panel. `counts` are the numbers a tab carries ("Changes 3").
*/
export function PanelTabs({ thread, dock, onDock, nameOf, counts, onBelow, onMake, into }: {
  thread: Thread;
  dock: DockState;
  onDock: (d: DockState) => void;
  nameOf: (t: Tab) => string;
  counts: Partial<Record<string, number>>;
  onBelow: (on: boolean) => void;
  /** New add-on: asks the agent for one in the composer. */
  onMake: () => void;
  /** Over the whole window: the session's top row's two places, after its title and at its right end, where the row goes. */
  into?: { tabs: HTMLElement; end: HTMLElement } | null;
}) {
  const shown = dock.panes[dock.at]?.tab;
  const open = [...new Set(dock.panes.flatMap((p) => p.tabs))];
  // The five the head always names come first, open or not; anything else open follows in the order it was opened.
  // One on another computer has the few it has there, all of them named, so it needs no + to open another.
  const there = useThere(thread);
  const first: readonly string[] = there ? there.surfaces : PANEL_FIRST;
  const tabs: Tab[] = [...first, ...open.filter((t) => !first.includes(t))];
  /*
    Too many tabs for the room left of +, Fill and Hide (which never move): the row scrolls, with a fade at each end that
    has more, and the open tab is scrolled whole into view whenever it changes. A tab always keeps its name: one shrunk to
    its icon put its × right where a press meant to open it landed (the owner's ask, 2026-12-05).
  */
  const list = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState<ReturnType<typeof fadeOf>>(undefined);
  const key = tabs.join("|");
  const [follow] = useState(followTabs);
  const PICK = ".lc-ptab, .lc-ptab-plus";
  // By the tabs' own places: a tab on its way to its place reaches past them, and counted as more to scroll to.
  const wideOf = (el: HTMLElement) => {
    const [first, last] = [el.firstElementChild, el.lastElementChild] as (HTMLElement | null)[];
    return first && last ? last.offsetLeft + last.offsetWidth - first.offsetLeft : 0;
  };
  const fit = () => {
    const el = list.current;
    if (!el) return;
    const more = fadeOf(el.scrollLeft, wideOf(el), el.clientWidth);
    // On the page at once, not with the next draw: only a row that says it has more scrolls (dock.css), and the open tab is brought into view right after.
    if (more) el.dataset.fade = more;
    else delete el.dataset.fade;
    setFade(more);
  };
  useLayoutEffect(fit);
  // The tab you are on, whole, its × too: from its place in the row, which starts some way into what the browser measures it from.
  const bring = () => {
    const el = list.current;
    const tab = el?.querySelector<HTMLElement>(":scope > .lc-ptab[data-on]");
    const first = el?.firstElementChild as HTMLElement | null | undefined;
    if (!el || !tab || !first) return;
    fit();
    const to = openInView(tab.offsetLeft - first.offsetLeft, tab.offsetWidth, el.scrollLeft, el.clientWidth, wideOf(el));
    if (Math.abs(to - el.scrollLeft) >= 1) (el.scrollLeft = to), fit();
  };
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const ro = new ResizeObserver(() => (bring(), follow.keep(el.parentElement, PICK)));
    ro.observe(el.parentElement ?? el);
    return () => ro.disconnect();
  }, [key, shown, dock.full, into]);
  // Opened, picked, or a tab's words got longer (Agents is Teamwork now, Changes has a count); a new width is the observer's, a frame at a time as the panel is dragged, so nothing jumps.
  const words = tabs.map((t) => `${nameOf(t)} ${counts[t] ?? ""}`).join("|");
  useLayoutEffect(bring, [shown, key, words, dock.full, into]);
  // A tab opened fades in, one closed fades where it stood, and what is after it, + too, moves up; into the top row and back they are simply there.
  useLayoutEffect(() => follow.pass(list.current?.parentElement ?? null, PICK), [key, shown, dock.full, into]);
  const tabList = (
    <div ref={list} className="lc-ptabs-list" role="tablist" aria-label="Surfaces" data-fade={fade} onScroll={(e) => (fit(), follow.keep(e.currentTarget.parentElement, PICK))}>
        {tabs.map((t) => {
          const name = nameOf(t);
          const n = counts[t];
          const on = t === shown;
          const own = !first.includes(t);
          return (
            <span key={t} className="lc-ptab" data-tab={t} data-on={on || undefined} data-own={own || undefined}>
              {/* The Terminal is the drawer under the chat, not a surface here: its name shows it there (Session.tsx fromPanel). */}
              <button type="button" role="tab" className="lc-ptab-b l-focus" aria-selected={on} title={name} onClick={() => (t === "terminal" ? onBelow(true) : onDock(openTab(dock, t)))}>
                <span className="lc-ptab-n">{name}</span>
                {n ? <span className="lc-ptab-ct l-num">{n}</span> : null}
              </button>
              {/* The five keep their names here when shut; the one on screen has its × all the same, to be done with it (the owner's ask, 2026-12-23). */}
              {(own || on) && (
                <button type="button" className="lc-ptab-x l-focus" aria-label={`Close ${name}`} title={`Close ${name}`} onClick={() => onDock(closeTab(dock, t))}>
                  <I.close size={12} />
                </button>
              )}
            </span>
          );
        })}
    </div>
  );
  const fill = (
    <button type="button" className="lc-sw-b l-focus" aria-pressed={dock.full} aria-label={dock.full ? "Back beside the chat" : "Fill the window"} title={dock.full ? "Back beside the chat" : "Fill the window"} onClick={() => onDock({ ...dock, full: !dock.full })}>
      {dock.full ? <I.shrink size={16} /> : <I.expand size={16} />}
    </button>
  );
  const hide = (
    <button type="button" className="lc-sw-b l-focus" aria-label="Hide the panel" title={tip("Hide the panel", "panel")} onClick={() => onDock(hideDock(dock))}>
      <I.close size={16} />
    </button>
  );
  /*
    Over the whole window (board 4 topic 1) there is one 44 row: the session's top row, with the tabs and + after its title
    and Back and Hide at its right end, past the header's own toggles. Back lands where Fill the window was, so the button you
    just pressed is still under the pointer; the surface's own bar follows under the row.
  */
  if (dock.full && into)
    return (
      <>
        {createPortal(
          <>
            {tabList}
            {!there && <SurfaceMenu thread={thread} dock={dock} onDock={onDock} onBelow={onBelow} onMake={onMake} />}
            <span className="lc-grow" data-drag />
          </>,
          into.tabs,
        )}
        {createPortal(
          <>
            {fill}
            {hide}
          </>,
          into.end,
        )}
      </>
    );
  return (
    // With nothing open none of the five is lit, and there is no rule under the head: the start page shows below (PanelStart.tsx).
    <div className="lc-ptabs" data-empty={open.length === 0 || undefined}>
      {tabList}
      {/* +, Fill the window and Hide the panel stay where they are, outside the tabs' scrolling row. */}
      {!there && <SurfaceMenu thread={thread} dock={dock} onDock={onDock} onBelow={onBelow} onMake={onMake} />}
      <span className="lc-grow" />
      {fill}
      {hide}
    </div>
  );
}

/**
  +, the panel's start page as a menu (board 4 topic 3, PanelStart.tsx): its head says what it does, "Open in the panel";
  then the start page's rows in its order, with its icons and each one's key at its end, the open ones ticked: Changes,
  Files, Browser, New side chat and New terminal; In this session, the surfaces that hold something now (surface-row.ts
  surfaceRows); More, to the side, with every other surface and Your apps; and a grey line saying what listens. Showing or
  hiding the terminal is the top row's toggle and its key, not a row here.
*/
function SurfaceMenu({ thread, dock, onDock, onBelow, onMake }: { thread: Thread; dock: DockState; onDock: (d: DockState) => void; onBelow: (on: boolean) => void; onMake: () => void }) {
  return (
    <Pop label="Open a tab" menu align="start" triggerClass="lc-ptab-plus" triggerAttrs={{ title: "Open a tab" }} trigger={<I.plus size={16} />}>
      {(close) => <SurfaceList thread={thread} dock={dock} onDock={onDock} onBelow={onBelow} onMake={onMake} close={close} />}
    </Pop>
  );
}

/** Whether a simulator is running, as the Device surface would show it: kept between opens, so + doesn't redraw as it opens. */
let booted = false;
export function useBooted() {
  const [on, setOn] = useState(booted);
  useEffect(() => {
    let live = true;
    // A local look (xcrun), no network; where there is no Xcode it fails and Device stays under More.
    void rpc("device.list", {}).then((d) => {
      booted = d.devices.some((x) => x.state === "Booted");
      if (live) setOn(booted);
    }, () => {});
    return () => {
      live = false;
    };
  }, []);
  return on;
}

/** A surface's key at its row's end, in + and on the start page alike: plain grey glyphs, as Settings, Keyboard has it. */
export const keyEnd = (id: string) => {
  const k = keys(`surface.${id}`);
  return k ? (
    <span className="lc-key-end">
      <Kbd>{k}</Kbd>
    </span>
  ) : undefined;
};

/** The one icon for New side chat, in + and on the start page (it was a + in one and a bubble in the other). */
export const SIDE_ICON = I.comment;

/** What + holds while it is open (its own part, so what it reads is read only then). */
function SurfaceList({ thread, dock, onDock, onBelow, onMake, close }: { thread: Thread; dock: DockState; onDock: (d: DockState) => void; onBelow: (on: boolean) => void; onMake: () => void; close: () => void }) {
  const addons = useEngine((s) => s.addons);
  const project = useEngine((s) => s.projects.find((p) => p.id === thread.projectId));
  const pins = usePins();
  const sent = useItemsWhere(thread.id, isSubagent).length;
  const drew = useItemsWhere(thread.id, isCanvasItem);
  const device = useBooted();
  const apps = appsFor(addons, thread.projectId);
  const rows = moreRows(dock, apps, pins);
  const open = dock.panes.flatMap((p) => p.tabs);
  const { top, more } = surfaceRows(
    SURFACES.map((s) => s.id),
    { agents: hasAgents({ sidekick: thread.sidekick, swarm: isSwarm(thread), atWork: thread.agentsAtWork, worked: sent }), pr: canPr(thread, project), canvas: hasCanvas(thread, drew), device, open },
  );
  // A ticked surface that shows now is put away from here; one behind another tab comes up (runPick).
  const run = (p: RowPick) => (close(), runPick({ thread, dock, onDock, onBelow, onMake }, p));
  const pick = (tab: Tab) => run(pickOf(tab));
  const surface = (id: string) => {
    const s = surfaceOf(id);
    return s && <Row key={id} title={id === "agents" ? agentsName(thread) : s.label} icon={<s.icon size={14} />} on={open.includes(id) || undefined} end={keyEnd(id)} onPick={() => pick(id)} />;
  };
  const app = (a: (typeof rows.apps)[number]) => {
    const Icon = appIcon(addons.find((x) => x.id === a.id)?.panel?.icon);
    return <Row key={a.id} title={a.name} icon={<Icon size={14} />} on={open.includes(a.tab) || undefined} onPick={() => pick(a.tab)} />;
  };
  // The start page's groups: what every session has first, then what this one holds now.
  const session = top.filter((id) => SESSION_ONLY.includes(id));
  return (
    <>
      {top.filter((id) => !SESSION_ONLY.includes(id) && id !== "side").map(surface)}
      <Row title="New side chat" icon={<SIDE_ICON size={14} />} on={open.includes("side") || undefined} end={keyEnd("side")} onPick={() => run(pickOf("side"))} />
      {/* The Terminal's key shows the bottom panel, which starts a shell when it has none: New terminal's key, as the board draws it. */}
      <Row title="New terminal" icon={<I.terminal size={14} />} end={keyEnd("terminal")} onPick={() => run(pickOf("terminal"))} />
      {rows.apps.filter((a) => open.includes(a.tab)).map(app)}
      {session.length > 0 && (
        <>
          <Sep />
          {session.map(surface)}
        </>
      )}
      <Sep />
      <SubMenu title="More" icon={<I.more size={14} />} label="More surfaces">
        {() => (
          <>
            {more.map(surface)}
            <SubMenu title="Your apps" icon={<I.app size={14} />} value={apps.length || undefined} label="Your apps">
              {() => (
                <>
                  {rows.apps.map(app)}
                  {rows.apps.length > 0 && <Sep />}
                  <Row title="New add-on" icon={<I.plus size={14} />} onPick={() => run(pickOf("make"))} />
                </>
              )}
            </SubMenu>
          </>
        )}
      </SubMenu>
      <Listens thread={thread} />
    </>
  );
}

/** The menu's foot: what listens for this session, in grey, once ports.list has answered. */
function Listens({ thread }: { thread: Thread }) {
  const [servers, setServers] = useState<LocalServer[] | null>(null);
  useEffect(() => {
    let live = true;
    void rpc("ports.list", { threadId: thread.id }).then((l) => live && setServers(l.filter((s) => s.owner !== null)), () => live && setServers([]));
    return () => {
      live = false;
    };
  }, [thread.id]);
  if (servers === null) return null;
  const ports = servers.map((s) => s.port);
  return (
    <>
      <MenuFoot>{ports.length === 0 ? "No server listening yet" : `${plural(ports.length, "server")} ${ports.length === 1 ? "listens" : "listen"} on ${ports.join(", ")}`}</MenuFoot>
    </>
  );
}
