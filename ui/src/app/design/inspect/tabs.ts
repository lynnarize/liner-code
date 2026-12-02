/*
  The inspector's tabs, in its top row, as a list each feature adds one line to: Style, HTML and
  Checks. `count` is a number beside the name (Checks 4), read from the Design face's state.
  `head: false` leaves out the selected layer's name row, for a tab about the whole file (Checks).
  `shown: "checks"` is a tab that is there only while the checks are on (checks.ts useChecksOn):
  Inspector.tsx leaves it out while they are off. Build is no tab: it is the top row's Build, in its
  popover (BuildTab.tsx TopBuild). A tab is shown whatever is selected, so its render says what it
  needs (Empty, from Inspector.tsx, says how to select). The other slots are in slots.ts.
*/
import { createElement, type ReactNode } from "react";
import type { DesignState } from "../store";
import { StyleTab } from "./Style";
import { CodeTab } from "../CodeTab";
import { ChecksTab, checksCount } from "../ChecksTab";

export type InspectorTab = { id: string; label: string; count?: (s: DesignState) => number | undefined; head?: false; shown?: "checks"; render: () => ReactNode };

export const TABS: InspectorTab[] = [
  { id: "style", label: "Style", render: () => createElement(StyleTab) },
  { id: "code", label: "HTML", render: () => createElement(CodeTab) },
  { id: "checks", label: "Checks", count: () => checksCount(), head: false, shown: "checks", render: () => createElement(ChecksTab) },
];
