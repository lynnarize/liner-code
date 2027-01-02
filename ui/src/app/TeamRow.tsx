/*
  One agent as a row, and a team's bar: the parts the session's list (TeamList.tsx), the panel and the chat's card (Crew.tsx)
  share, so an agent looks the same wherever it is. The job stands first and who does it under that, in one column, so nothing
  is squeezed at any width. In the column of signs stands its model's logo: in its colour while it works, faint while it waits,
  is paused or finished, and a hand in amber when it asks. Nothing here moves: the one mark that does is the session's.
  In the session's list, whose groups say how they stand, one at work is a single line (AgentLine) and the rest is in its tooltip.
  What the rows say is in team-list.ts.
*/
import { memo, useEffect, useState } from "react";
import { agentClock } from "./agent-clock.ts";
import { I, ModelMark } from "./icons";
import { markOf } from "./model";
import { barParts, teamSays, whoLine, type JobRow, type Team } from "./team-list.ts";
import "./team-list.css";

const clock = agentClock({ now: Date.now, set: (run, ms) => window.setTimeout(run, ms), clear: (t) => window.clearTimeout(t as number), hidden: () => document.hidden });
document.addEventListener("visibilitychange", clock.wake);

/** The time now, for rows that say how long someone has worked: read as they are drawn, and again as the one shared clock says that a time has moved on. */
export function useMinute(rows: readonly JobRow[]): number {
  const [, again] = useState(0);
  const since = rows.flatMap((r) => (r.since !== undefined ? [r.since] : []));
  const key = since.join(" ");
  useEffect(() => clock.watch(since, () => again((n) => n + 1)), [key]);
  return Date.now();
}

/** How far a team is, as one thin bar with a piece for each agent, or in a crowd one for all that stand alike. */
export function TeamBar({ team }: { team: Team }) {
  const pieces = barParts(team);
  if (!pieces.length) return null;
  return (
    <div className="lc-squad-bar" role="img" aria-label={teamSays(team).words}>
      {pieces.map((p, i) => (
        <i key={i} data-k={p.kind} style={p.n > 1 ? { flexGrow: p.n } : undefined} />
      ))}
    </div>
  );
}

/** Whose model it is, in the column of signs; a hand in amber when it asks. */
export const Sign = ({ row }: { row: Pick<JobRow, "kind" | "model"> }) => (
  <span className="lc-squad-sign" aria-hidden>
    {row.kind === "ask" ? <I.hand size={16} /> : row.model ? <ModelMark kind={markOf(row.model)} size={15} /> : <I.agents size={15} />}
  </span>
);

/**
  One agent in one line, under a heading that says how it stands: its model's logo, its job and its time. Given only words,
  so of a hundred of them the ones whose words changed are drawn again and no other. `onStop` is there for one that can be stopped here.
*/
export const AgentLine = memo(function AgentLine({ kind, model, job, who, end, tip, item, onOpen, onStop }: Pick<JobRow, "kind" | "model" | "job" | "who" | "item"> & { end: string; tip: string; onOpen: (item: string) => void; onStop?: (item: string) => void }) {
  const inner = (
    <>
      <Sign row={{ kind, model }} />
      <span className="lc-squad-j">{job}</span>
      {end && <em>{end}</em>}
    </>
  );
  const line = item ? (
    <button type="button" className="lc-squad-line l-focus" data-k={kind} title={tip} onClick={() => onOpen(item)}>
      {inner}
    </button>
  ) : (
    <div className="lc-squad-line" data-k={kind} title={tip}>
      {inner}
    </div>
  );
  if (!onStop || !item) return line;
  return (
    <div className="lc-squad-hold">
      {line}
      <button type="button" className="lc-squad-act l-focus" aria-label={`Stop ${who || job}`} onClick={() => onStop(item)}>
        Stop
      </button>
    </div>
  );
});

/** One agent. `big`: the panel's size. `onOpen` left out, it is words and no button. `onStop`: it can be stopped here, for an agent with no page of its own on this face. */
export function JobLine({ row, team, now, big, role, bare, onOpen, onStop }: { row: JobRow; team: Team["kind"]; now: number; big?: boolean; role?: boolean; bare?: boolean; onOpen?: () => void; onStop?: () => void }) {
  const { who, how } = whoLine(row, now, { role, bare, team });
  const inner = (
    <>
      <Sign row={row} />
      <span className="lc-squad-j">{row.job}</span>
      {/* Only the name gives way in a narrow row: how long, and that it asks you, always show. */}
      <span className="lc-squad-w">
        {who && <span title={who}>{who}</span>}
        {how && <span>{who ? ` · ${how}` : how}</span>}
      </span>
    </>
  );
  const line = onOpen ? (
    <button type="button" className="lc-squad-job l-focus" data-k={row.kind} data-big={big || undefined} title={row.now ? `${row.job}\nNow: ${row.now}` : row.job} onClick={onOpen}>
      {inner}
    </button>
  ) : (
    <div className="lc-squad-job" data-k={row.kind} data-big={big || undefined} title={row.job}>
      {inner}
    </div>
  );
  if (!onStop) return line;
  return (
    <div className="lc-squad-hold">
      {line}
      <button type="button" className="lc-squad-act l-focus" aria-label={`Stop ${row.who || row.job}`} onClick={onStop}>
        Stop
      </button>
    </div>
  );
}
