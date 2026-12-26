/*
  What agents sent back to their lead, in the chat (board Reports, A, the owner's pick of 2026-12-26): one quiet line that says
  what happened and not who wrote to whom, "2 agents done" and their jobs, on the left as the turn's other lines are. Pressed, it
  opens in place to the agents behind it, each with a sentence of what it said, and one of those opens the agent's own page with
  its whole report. What the lines say, and when there is none, is chat-cards.ts's. Styles: sent-back.css.
*/
import { useMemo, useState } from "react";
import type { Item, TeamReport } from "@contracts";
import { agentsReach, sentBack, type BackLine } from "./chat-cards";
import { showAgent } from "./Crew";
import { threadOf, useEngine, useItemsWhere, useSwarm } from "./engine";
import { I, ModelMark } from "./icons";
import { markOf } from "./model";
import { Unfold } from "./ui";
import "./sent-back.css";

type Tool = Extract<Item, { kind: "tool" }>;
/** A team's rows in the timeline: who they were stays there once the team is off. */
const isTeamRow = (it: Item) => it.kind === "tool" && it.toolKind === "task" && Boolean(it.agent?.taskId?.startsWith("swarm:"));

export function SentBack({ threadId, reports }: { threadId: string; reports: TeamReport[] }) {
  const swarm = useSwarm(threadId);
  const rows = useItemsWhere(threadId, isTeamRow) as Tool[];
  const lines = useMemo(() => sentBack(reports, swarm, rows), [reports, swarm, rows]);
  // A Liner Security scan has no page of its agents to open, so there its rows are words (agentsReach).
  const opens = useEngine((s) => agentsReach(false, Boolean(threadOf(s, threadId)?.security)) !== "none");
  return (
    <div className="lc-back">
      {lines.map((l) => (
        <Line key={l.key} threadId={threadId} line={l} opens={opens} />
      ))}
    </div>
  );
}

/** How many logos a line shows: past three they are a row of pictures and no longer say who. */
const LOGOS = 3;
function Line({ threadId, line, opens }: { threadId: string; line: BackLine; opens: boolean }) {
  const [open, setOpen] = useState(false);
  // Each maker's logo once, however many of its models worked.
  const logos = [...new Set(line.rows.flatMap((r) => (r.model ? [markOf(r.model)] : [])))].slice(0, LOGOS);
  return (
    <div>
      <button type="button" className="lc-back-h l-focus" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="lc-back-by" aria-hidden>
          {line.warn ? <I.alert size={15} /> : logos.length ? logos.map((k) => <ModelMark key={k} kind={k} size={15} />) : <I.agents size={15} />}
        </span>
        <b>{line.head}</b>
        {line.rest && !open && <span className="lc-back-of">{line.rest}</span>}
        <I.chevR size={12} className="lc-sum-chev" />
      </button>
      <Unfold open={open}>
        <div className="lc-back-rows">
          {line.rows.map((r) => {
            const inner = (
              <>
                <span className="lc-back-by" aria-hidden>
                  {r.model ? <ModelMark kind={markOf(r.model)} size={14} /> : <I.agents size={14} />}
                </span>
                <span className="lc-back-j">{r.job}</span>
                <span className="lc-back-w">{[r.who, r.time].filter(Boolean).join(" · ")}</span>
                {r.said && <span className="lc-back-s">{r.said}</span>}
              </>
            );
            return opens && r.item ? (
              <button key={r.name} type="button" className="lc-back-r l-focus" title="Open this agent and its whole report" onClick={() => showAgent(threadId, r.item!)}>
                {inner}
              </button>
            ) : (
              <div key={r.name} className="lc-back-r">
                {inner}
              </div>
            );
          })}
        </div>
      </Unfold>
    </div>
  );
}
