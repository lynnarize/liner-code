/*
  The Design face's one right panel: its tabs, as a list each feature adds one line to, and which of
  them shows. Design, Chat and Pictures are always in its tab row (`fixed`); Build, Checks, HTML, Lean
  and Versions come in from its + and go again with their ×, as a surface's tab does in Code's panel.
  `count` is a number beside the tab's name (Checks 4), read from the face's state; `shown: "checks"`
  is a tab that is there only while the checks are on.

  The small API the rest of the face calls, without importing the panel: openPanelTab(id) brings the
  panel in on that tab (even with nothing picked), and usePanelTab() says which tab shows and whether
  the panel is on screen. The old "ld:insp-tab" event still works: its ids from the inspector's day
  ("style", "code", "checks") are heard as the Design, HTML and Checks tabs.
*/
import { createElement, useSyncExternalStore, type ReactNode } from "react";
import type { DesignState } from "../store";
import { I } from "../../icons";
import { D } from "../Rail";
import { CodeTab } from "../CodeTab";
import { ChecksTab, checksCount } from "../ChecksTab";
import { checksOn } from "../checks";
import { atIn, rowOf } from "./at";
import { VersionsTab } from "../Versions";
import { DesignTab } from "../Inspector";
import { ChatTab } from "./Chat";
import { PicturesTab } from "./Pictures";
import { IconSets } from "../IconSets";
import { BuildTab } from "./Build";
import { LeanTab } from "./Lean";

export type PanelTabDef = {
  id: string;
  label: string;
  icon: (p: { size?: number }) => ReactNode;
  /** Always in the row, with no ×. */
  fixed?: boolean;
  /** What + says of it, under its name. */
  note?: string;
  count?: (s: DesignState) => number | undefined;
  shown?: "checks";
  render: () => ReactNode;
};

// Read when drawn, never as this module loads: the rail's glyphs come from a module that imports parts that import this one.
export const PANEL_TABS: PanelTabDef[] = [
  { id: "design", label: "Design", icon: I.layers, fixed: true, render: () => createElement(DesignTab) },
  { id: "chat", label: "Chat", icon: I.comment, fixed: true, render: () => createElement(ChatTab) },
  { id: "pictures", label: "Pictures", icon: (p) => createElement(D.picture, p), fixed: true, render: () => createElement(PicturesTab) },
  { id: "icons", label: "Icons", icon: I.blocks, note: "Draw matching SVGs and place them in a frame", render: () => createElement(IconSets) },
  { id: "build", label: "Build", icon: I.tool, note: "Frames against the project's files", render: () => createElement(BuildTab) },
  { id: "checks", label: "Checks", icon: I.shield, note: "Fit, contrast and touch, on this Mac", count: () => checksCount(), shown: "checks", render: () => createElement(ChecksTab) },
  { id: "code", label: "HTML", icon: I.code, note: "The picked layer as HTML, JSX or Tailwind", render: () => createElement(CodeTab) },
  { id: "lean", label: "Lean", icon: I.file, note: "DESIGN.md and the skills it loads", render: () => createElement(LeanTab) },
  { id: "versions", label: "Versions", icon: I.clock, note: "The kept copies, by turn", render: () => createElement(VersionsTab) },
];

export const tabDef = (id: string) => PANEL_TABS.find((t) => t.id === id);

/** The inspector's ids from before the panel, as the panel's tabs. */
const OLD: Record<string, string> = { style: "design", inspector: "design" };
const idOf = (id: string) => OLD[id] ?? id;

// ---------- Which tab shows, which came in from +, whether the panel is on screen, and whether it is wide

type State = { at: string; extra: string[]; open: boolean; wide: boolean };
const AT_KEY = "liner.ld.tab";
const EXTRA_KEY = "liner.ld.tabs";
const WIDE_KEY = "liner.ld.wide";
const read = <T,>(get: () => T, fallback: T): T => {
  try {
    return get();
  } catch {
    return fallback;
  }
};
const keep = (k: string, v: string) => {
  try {
    sessionStorage.setItem(k, v);
  } catch {
    // kept for this view only
  }
};
const known = (id: string) => Boolean(tabDef(id));
let state: State = {
  at: read(() => {
    const v = idOf(sessionStorage.getItem(AT_KEY) ?? "design");
    return known(v) ? v : "design";
  }, "design"),
  extra: read(() => (JSON.parse(sessionStorage.getItem(EXTRA_KEY) ?? "[]") as string[]).map(idOf).filter((id) => known(id) && !tabDef(id)!.fixed), []),
  open: false,
  wide: read(() => localStorage.getItem(WIDE_KEY) === "1", false),
};
// The tab kept as the one showing is in the row too; and one that isn't shown in it (Checks kept from before the checks
// were turned off) gives way to Design, so the face doesn't keep the panel up for a tab it can't show.
if (!tabDef(state.at)?.fixed && !state.extra.includes(state.at)) state.extra = [...state.extra, state.at];
state.at = atIn(state.at, rowOf(PANEL_TABS, state.extra, checksOn()));
const fns = new Set<() => void>();
const put = (p: Partial<State>) => {
  state = { ...state, ...p };
  if (p.at !== undefined) keep(AT_KEY, state.at);
  if (p.extra) keep(EXTRA_KEY, JSON.stringify(state.extra));
  if (p.wide !== undefined)
    try {
      localStorage.setItem(WIDE_KEY, state.wide ? "1" : "0");
    } catch {
      // the width lasts until the window closes
    }
  fns.forEach((f) => f());
};
const sub = (f: () => void) => (fns.add(f), () => void fns.delete(f));
export const getPanel = () => state;
export const usePanel = () => useSyncExternalStore(sub, getPanel);

/** Shows a tab in the panel without bringing the panel in (a press on a tab of the row). */
export function showPanelTab(id: string) {
  const t = idOf(id);
  if (!known(t)) return;
  put({ at: t, ...(tabDef(t)!.fixed || state.extra.includes(t) ? {} : { extra: [...state.extra, t] }) });
}

/** Takes a tab that came in from + out of the row; the one that showed gives way to Design. */
export function closePanelTab(id: string) {
  if (tabDef(id)?.fixed) return;
  put({ extra: state.extra.filter((x) => x !== id), ...(state.at === id ? { at: "design" } : {}) });
}

/** The face says whether the panel is on screen (DesignFace.tsx decides, from a pick, a tab asked for and its button). */
export const setPanelShown = (open: boolean) => void (state.open !== open && put({ open }));
export const setPanelWide = (wide: boolean) => put({ wide });

/** Brings the panel in on a tab, even with nothing picked (the face hears the event and brings it in), and turns to it. */
export const openPanelTab = (id: string) => window.dispatchEvent(new CustomEvent("ld:insp-tab", { detail: id }));

/** Which tab shows, and whether the panel is on screen. */
export function usePanelTab() {
  const s = usePanel();
  return { tab: s.at, open: s.open };
}

// The event, from anywhere (a frame's menu, slots.ts showInspectorTab): the tab turns. One listener per window, the newest
// module's, so a reload of this file in development never leaves an old one turning a state nothing reads.
const HEARD = "__ldPanelHeard";
if (typeof window !== "undefined") {
  const w = window as unknown as Record<string, EventListener | undefined>;
  if (w[HEARD]) window.removeEventListener("ld:insp-tab", w[HEARD]);
  w[HEARD] = (e) => {
    const id = (e as CustomEvent<unknown>).detail;
    if (typeof id === "string") showPanelTab(id);
  };
  window.addEventListener("ld:insp-tab", w[HEARD]);
}
