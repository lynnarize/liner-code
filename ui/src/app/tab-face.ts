/*
  What a tab of the panel is called and which icon stands for it, the same in the panel's head (Panel.tsx) and among the open tabs that the
  session's list keeps while the panel is shut (OnSession.tsx).
*/
import type { ReactNode } from "react";
import type { Item, Thread } from "@contracts";
import { appIcon, isPanelAsk } from "./Addon";
import { useEngine, useItemsWhere } from "./engine";
import { I } from "./icons";
import { surfaceOf, type Tab } from "./Surfaces";
import { agentsName } from "./team-list.ts";

export function useTabFace(thread: Thread) {
  const runs = useEngine((s) => s.runs);
  const addons = useEngine((s) => s.addons);
  // Only the add-on asks a preview names are read of the timeline: a reply's words redraw nothing that uses this.
  const asks = useItemsWhere(thread.id, isPanelAsk) as Extract<Item, { kind: "approval" }>[];
  /** A surface's name: a built-in one's, a run's, an add-on's, or a preview's. */
  const nameOf = (t: Tab): string => {
    if (t.startsWith("run:")) {
      const r = runs.find((x) => x.id === t.slice(4));
      return r?.subject ? `Run on #${r.subject.number}` : "A run";
    }
    if (t.startsWith("app:")) return addons.find((x) => x.id === t.slice(4))?.name ?? "An add-on";
    if (t.startsWith("preview:")) return asks.find((x) => x.id === t.slice(8))?.addon?.name ?? "A preview";
    // The agents go by the mode the session works in: Swarm, Teamwork, else Agents.
    return t === "agents" ? agentsName(thread) : (surfaceOf(t)?.label ?? t);
  };
  const iconOf = (t: Tab): ((p: { size?: number }) => ReactNode) =>
    t.startsWith("run:") ? I.routines : t.startsWith("app:") ? appIcon(addons.find((x) => x.id === t.slice(4))?.panel?.icon) : (surfaceOf(t)?.icon ?? I.app);
  return { asks, nameOf, iconOf };
}
