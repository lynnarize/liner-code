/*
  Places in the inspector other parts fill, a line each:
  - STYLE_TOP, sections at the top of Style for a node of some kinds (a picture's "Made by / Asked
    for"), above the inspector's own. `render` gets the target (the selected nodes and how to
    change them, target.ts).
  - FOOT, what sits in the foot of the column (Checks' Fix all): each slot draws a whole PaneFoot,
    or nothing, for the tab that shows (`tab`), so one foot shows at a time with its one ink action.
    With nothing to do, no foot is drawn. Build has no foot here: it is the top row's, in its popover.
  And `showInspectorTab`, how the rest of the face asks for a tab without importing the inspector: the
  face brings the column in for it, even with nothing picked, and Inspector.tsx turns to it.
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

