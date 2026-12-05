/*
  The session's two rows of controls (line and dot, board Main, 2026-11-27).

  The chat's top row ends in three toggles, each an icon button lit while what it stands for is up: the session details card
  (Session.tsx), the bottom panel with the shells, and the right panel. The panel's toggle stands in the panel's own head once
  the panel is open, so the top row shows it only while the panel is hidden.

  The panel's head row (Panel.tsx draws it) names the surfaces that are open as tabs, each with its icon, its name and a count
  where there is one, the one showing filled; then +, the start page as a menu (board 4 topic 3): the surfaces that hold
  something now with their keys, a tick on the open ones, More for the rest, and what listens. At its right end: fill the
  window, and hide the panel (⌥⌘\ too). Over the whole window the row goes into the session's top row (board 4 topic 1).
  Pressing a tab shows it; a tab closes from its own ×, which puts that surface away. Every surface is reachable from + (at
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
import { canPr, fadeOf, hasCanvas, isCanvasItem, moreRows, pickOf, scrollToShow, SESSION_ONLY, shortTabs, surfaceRows, type RowPick } from "./surface-row";
import { Kbd, MenuFoot, PanelHead, Pop, Row, Sep, SubMenu } from "./ui";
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
/** "Hide session details (⇧⌘I)": a toggle's tooltip with its key, when it has one. Only the panel's toggles show a key in a tip. */
const tip = (words: string, id?: string) => (id && keys(id) ? `${words} (${keys(id)})` : words);

/**
  The three toggles at the top row's right end. `details` is the session details card, which shows whether or not the panel
  is open; `panel` is shown only while the panel is hidden.
*/
export function TopToggles({ details, below, onBelow, panel }: {
  details: { on: boolean; onToggle: () => void };
  below: boolean;
  onBelow: () => void;
  panel: { open: boolean; onShow: () => void };
}) {
  return (
    <div className="lc-sw" role="toolbar" aria-label="Session details, the terminal and the panel">
      <button type="button" className="lc-sw-b l-focus" aria-pressed={details.on} aria-label={details.on ? "Hide session details" : "Show session details"} title={tip(details.on ? "Hide session details" : "Show session details", "surface.session")} onClick={details.onToggle}>
        <I.list size={16} />
      </button>
      <button type="button" className="lc-sw-b l-focus" aria-pressed={below} aria-label={below ? "Hide the terminal" : "Show the terminal"} title={tip(below ? "Hide the terminal" : "Show the terminal", "surface.terminal")} onClick={onBelow}>
        <I.panelBottom size={16} />
      </button>
      {!panel.open && (
        <button type="button" className="lc-sw-b l-focus" aria-pressed={false} aria-label="Show the panel" title={tip("Show the panel", "panel")} onClick={panel.onShow}>
          <I.panel size={16} />
        </button>
      )}
    </div>
  );
}

/** A tab's icon: a built-in surface's own, an add-on's, or the app mark for a run or a preview. */
function iconOf(t: Tab, addons: { id: string; panel?: { icon?: Parameters<typeof appIcon>[0] } }[]): (p: { size?: number }) => ReactNode {
  const s = surfaceOf(t);
  if (s) return s.icon;
  if (t.startsWith("app:")) return appIcon(addons.find((a) => a.id === t.slice(4))?.panel?.icon);
  return I.app;
}

/**
  The panel's head row: a tab for each surface the panel holds (`tabs`, in the order they were opened), +, then fill the window
  and hide the panel. `counts` are the numbers a tab carries ("Changes 3").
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
  const addons = useEngine((s) => s.addons);
  const shown = dock.panes[dock.at]?.tab;
  const tabs = [...new Set(dock.panes.flatMap((p) => p.tabs))];
  /*
    Too many tabs for the room left of +, Fill and Hide (which never move): first the tabs drop their names to their icons,
    from the far end inwards, the open one keeping its name; past that the row scrolls, with a fade at each end that has
    more, and the open tab is scrolled whole into view whenever it changes.
  */
  const list = useRef<HTMLDivElement>(null);
  const full = useRef<Record<string, number>>({});
  const [short, setShort] = useState<Set<string>>(() => new Set());
  const [fade, setFade] = useState<ReturnType<typeof fadeOf>>(undefined);
  const key = tabs.join("|");
  const fit = () => {
    const el = list.current;
    if (!el) return;
    // Each tab whole, with its name and the room its × keeps while hidden (dock.css): that room is drawn whether or not the ×
    // shows, so pointing never refits the row, and left out it made the row scroll before any name had dropped.
    for (const tab of el.querySelectorAll<HTMLElement>(":scope > .lc-ptab:not([data-short])")) full.current[tab.dataset.tab!] = tab.offsetWidth;
    // The room is the head row's, less its padding, its gaps and the controls that never move: the list itself is only as
    // wide as its tabs, so its own width can't say how much room a tab could take back.
    const row = el.parentElement!;
    const cs = getComputedStyle(row);
    const others = [...row.children].filter((c) => c !== el && !c.classList.contains("lc-grow")) as HTMLElement[];
    const room = row.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - others.reduce((n, c) => n + c.offsetWidth, 0) - parseFloat(cs.columnGap || "0") * others.length - 1;
    const next = shortTabs(tabs, shown, full.current, room);
    setShort((was) => ([...was].sort().join() === [...next].sort().join() ? was : next));
    setFade(fadeOf(el.scrollLeft, el.scrollWidth, el.clientWidth));
  };
  useLayoutEffect(fit);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const ro = new ResizeObserver(() => fit());
    ro.observe(el.parentElement ?? el);
    return () => ro.disconnect();
  }, [key, shown, dock.full, into]);
  useLayoutEffect(() => {
    const el = list.current;
    const tab = el?.querySelector<HTMLElement>(":scope > .lc-ptab[data-on]");
    if (!el || !tab) return;
    el.scrollLeft = scrollToShow(tab.offsetLeft, tab.offsetWidth, el.scrollLeft, el.clientWidth);
    setFade(fadeOf(el.scrollLeft, el.scrollWidth, el.clientWidth));
  }, [shown, key, short]);
  const tabList = (
    <div ref={list} className="lc-ptabs-list" role="tablist" hidden={tabs.length === 0} aria-label="Open surfaces" data-fade={fade} onScroll={(e) => setFade(fadeOf(e.currentTarget.scrollLeft, e.currentTarget.scrollWidth, e.currentTarget.clientWidth))}>
        {tabs.map((t) => {
          const Icon = iconOf(t, addons);
          const name = nameOf(t);
          const n = counts[t];
          const on = t === shown;
          const iconOnly = short.has(t) && !on;
          return (
            <span key={t} className="lc-ptab" data-tab={t} data-on={on || undefined} data-short={iconOnly || undefined}>
              <button type="button" role="tab" className="lc-ptab-b l-focus" aria-selected={on} aria-label={iconOnly ? (n ? `${name}, ${n}` : name) : undefined} title={name} onClick={() => onDock(openTab(dock, t))}>
                <Icon size={iconOnly ? 16 : 14} />
                {!iconOnly && <span className="lc-ptab-n">{name}</span>}
                {n && !iconOnly ? <span className="lc-ptab-ct l-num">{n}</span> : null}
              </button>
              <button type="button" className="lc-ptab-x l-focus" aria-label={`Close ${name}`} title={`Close ${name}`} onClick={() => onDock(closeTab(dock, t))}>
                <I.close size={12} />
              </button>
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
    <button type="button" className="lc-sw-b l-focus" aria-pressed aria-label="Hide the panel" title={tip("Hide the panel", "panel")} onClick={() => onDock(hideDock(dock))}>
      <I.panel size={16} />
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
            <SurfaceMenu thread={thread} dock={dock} onDock={onDock} onBelow={onBelow} onMake={onMake} />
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
    // With nothing open the head is +, Fill and Hide alone, with no rule under it: the start page shows below (PanelStart.tsx).
    <div className="lc-ptabs" data-empty={tabs.length === 0 || undefined}>
      {tabList}
      {/* +, Fill the window and Hide the panel stay where they are, outside the tabs' scrolling row. */}
      <SurfaceMenu thread={thread} dock={dock} onDock={onDock} onBelow={onBelow} onMake={onMake} />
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
    <Pop label="Open a tab" menu align="start" width={280} triggerClass="lc-ptab-plus" triggerAttrs={{ title: "Open a tab" }} trigger={<I.plus size={16} />}>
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
    return s && <Row key={id} title={s.label} icon={<s.icon size={14} />} on={open.includes(id) || undefined} end={keyEnd(id)} onPick={() => pick(id)} />;
  };
  const app = (a: (typeof rows.apps)[number]) => {
    const Icon = appIcon(addons.find((x) => x.id === a.id)?.panel?.icon);
    return <Row key={a.id} title={a.name} icon={<Icon size={14} />} on={open.includes(a.tab) || undefined} onPick={() => pick(a.tab)} />;
  };
  // The start page's groups: what every session has first, then what this one holds now.
  const session = top.filter((id) => SESSION_ONLY.includes(id));
  return (
    <>
      <PanelHead>Open in the panel</PanelHead>
      {top.filter((id) => !SESSION_ONLY.includes(id) && id !== "side").map(surface)}
      <Row title="New side chat" icon={<SIDE_ICON size={14} />} on={open.includes("side") || undefined} end={keyEnd("side")} onPick={() => run(pickOf("side"))} />
      {/* The Terminal's key shows the bottom panel, which starts a shell when it has none: New terminal's key, as the board draws it. */}
      <Row title="New terminal" icon={<I.terminal size={14} />} end={keyEnd("terminal")} onPick={() => run(pickOf("terminal"))} />
      {rows.apps.filter((a) => open.includes(a.tab)).map(app)}
      {session.length > 0 && (
        <>
          <Sep />
          <PanelHead>In this session</PanelHead>
          {session.map(surface)}
        </>
      )}
      <Sep />
      <SubMenu title="More" icon={<I.more size={14} />} label="More surfaces" width={250}>
        {() => (
          <>
            {more.map(surface)}
            <SubMenu title="Your apps" icon={<I.app size={14} />} value={rows.appOn ? <I.check size={14} className="lc-row-on" /> : apps.length || undefined} label="Your apps" width={250}>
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
      <Sep />
      <MenuFoot>{ports.length === 0 ? "No server listening yet" : `${plural(ports.length, "server")} ${ports.length === 1 ? "listens" : "listen"} on ${ports.join(", ")}`}</MenuFoot>
    </>
  );
}
