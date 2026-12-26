/*
  The cards at the end of a chat (Timeline.tsx PlanCard, Crew.tsx CrewCard) folded to one line each, as the board Tray
  draws them folded, for the places too small for the cards themselves: Liner
  Design's chat at its smallest, over its live line. Read-only: the words are the cards' own folded heads
  (chat-cards.ts), and the cards show when these do. `onOpen` makes each line a button that opens where the cards are.
*/
import { useMemo } from "react";
import type { Item, Thread } from "@contracts";
import { useTeam } from "./Crew";
import { I } from "./icons";
import { planEnd, planStatus } from "./model";
import { planCard, planCount, planLine } from "./chat-cards";
import { cardShows, foldedSays, listed } from "./team-list.ts";

type Line = { key: string; name: string; counts: string; line?: string };

export function CardLines({ thread, items, onOpen, className }: { thread: Thread; items: Item[]; onOpen?: () => void; className?: string }) {
  const card = useMemo(() => planCard(items, (t) => planEnd(planStatus(items, t)) === "stopped"), [items]);
  const team = useTeam(thread);
  const lines: Line[] = [];
  if (card) lines.push({ key: "plan", name: "Plan", counts: planCount(card.plan.entries), line: planLine(card.plan.entries) });
  // As the agents' own card shows (Crew.tsx CrewCard), with the first job in sight for its line.
  if (team && cardShows(team, thread.status === "running")) lines.push({ key: "team", name: team.kind === "swarm" ? "Swarm" : team.kind === "teamwork" ? "Teamwork" : "Agents", counts: foldedSays(team), line: listed(team).rows[0]?.job });
  if (!lines.length) return null;
  return (
    <div className={className ? `lc-cardl ${className}` : "lc-cardl"} role="group" aria-label="The cards, folded">
      {lines.map((l) => {
        const words = (
          <>
            <b>{l.name}</b>
            {l.counts && <span className="lc-cardl-n">{l.counts}</span>}
            {l.line && <span className="lc-cardl-t">{l.line}</span>}
          </>
        );
        return onOpen ? (
          <button key={l.key} type="button" className="lc-cardl-r l-focus" title="Open the chat" onClick={onOpen}>
            {words}
            <I.chevR size={12} className="lc-cardl-go" />
          </button>
        ) : (
          <div key={l.key} className="lc-cardl-r">
            {words}
          </div>
        );
      })}
    </div>
  );
}
