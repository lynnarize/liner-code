/*
  Places in the right panel other parts fill, a line each:
  - STYLE_TOP, sections at the top of Style for a node of some kinds (a picture's "Made by / Asked
    for"), above the inspector's own. `render` gets the target (the selected nodes and how to
    change them, target.ts).
  - FOOT, what sits in the panel's foot (Checks' Fix all): each slot draws a whole PaneFoot, or
    nothing, for the tab that shows (`tab`), so one foot shows at a time with its one ink action.
    With nothing to do, no foot is drawn. Build's foot is one of these slots too ("build", panel/Build.tsx), shown on
    the panel's Build tab, which the top row's Build pill opens.
  And `showInspectorTab`, the older name of panel/tabs.ts openPanelTab: the "ld:insp-tab" event it
  sends brings the panel in on that tab, even with nothing picked.
*/
import type { ReactNode } from "react";
import type { NodeRef } from "@contracts";
import type { Target } from "./target";

export type StyleSlot = { id: string; kinds?: NodeRef["kind"][]; render: (t: Target) => ReactNode };
export const STYLE_TOP: StyleSlot[] = [];

export type FootSlot = { id: string; render: (tab: string) => ReactNode };
export const FOOT: FootSlot[] = [];

/** Asks for one of the inspector's tabs: the face brings the column in for it (even with nothing picked), and the inspector turns to it. */
export const showInspectorTab = (id: string) => window.dispatchEvent(new CustomEvent("ld:insp-tab", { detail: id }));

