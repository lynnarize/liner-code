/*
  The team in the session's list (OnSession.tsx draws the list and gives these their places): its rows at the foot, the same
  behind a button in the small rail, and right under Changes what its agents have ready. A Swarm, a Teamwork, and the agents a
  model sends by itself all read the same (team-list.ts, TeamRow.tsx). A session worked on from another computer has none:
  its team is told there.
*/
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { isSwarm, type Item, type Thread } from "@contracts";
import { press, showAgent, showTeamView, stopAgents, useTeam } from "./Crew";
import { isCheckpoint, rpc, useItemsWhere, useSwarm } from "./engine";
import { I, StateMark } from "./icons";
import { tr } from "./lang.ts";
import { JobLine, TeamBar, useMinute } from "./TeamRow";
import { cameIn, canPause, listed, putAway, readyOf, restWords, teamName, teamSays, worksIn, type Team } from "./team-list.ts";
import { Pop, Unfold } from "./ui";

/** `under`: what stands between the bar and the rows, in the rail's pop-up. `went`: a press took you somewhere, so the pop-up closes. */
function TeamPart({ thread, team, under, went }: { thread: Thread; team: Team; under?: ReactNode; went?: () => void }) {
  const [open, setOpen] = useState(false);
  const { rows, rest } = listed(team);
  const now = useMinute(team.rows);
  const says = teamSays(team);
  const plain = team.kind === "agents";
  const working = team.rows.filter((r) => r.stops);
  const act = plain ? (
    // One agent has its Stop on its own row.
    working.length > 1 && (
      <button type="button" className="lc-squad-act l-focus" aria-label={`Stop all ${working.length} agents`} onClick={() => stopAgents(thread.id, working.map((r) => r.item!))}>
        Stop
      </button>
    )
  ) : team.paused ? (
    <button type="button" className="lc-squad-act l-focus" data-on onClick={() => press(`resume:${thread.id}`, () => rpc("swarm.resume", { threadId: thread.id }))}>
      Carry on
    </button>
  ) : (
    canPause(team) && (
      <button type="button" className="lc-squad-act l-focus" onClick={() => press(`stopAll:${thread.id}`, () => rpc("swarm.stopAll", { threadId: thread.id }))}>
        Pause
      </button>
    )
  );
  const line = (r: Team["rows"][number]) => (
    <JobLine key={r.key} row={r} team={team.kind} now={now} onOpen={r.item ? () => (went?.(), showAgent(thread.id, r.item!)) : undefined} onStop={plain && r.stops ? () => stopAgents(thread.id, [r.item!]) : undefined} />
  );
  return (
    <div className="lc-squad" role="group" aria-label={teamName(team.kind)}>
      <div className="lc-squad-hold">
        <button type="button" className="lc-squad-row l-focus" aria-label={`${teamName(team.kind)}, ${says.words}`} onClick={() => (went?.(), showTeamView(thread.id, "all"))}>
          <I.agents size={16} />
          <span>{teamName(team.kind)}</span>
          <em data-asks={says.asks}>{says.words}</em>
        </button>
        {act}
      </div>
      <TeamBar team={team} />
      {under}
      {rows.map(line)}
      {rest.length > 0 && (
        <>
          <button type="button" className="lc-squad-row lc-squad-rest l-focus" aria-expanded={open} onClick={() => setOpen(!open)}>
            <I.chevR size={13} />
            <span>{restWords(rest)}</span>
          </button>
          <Unfold open={open}>{rest.map(line)}</Unfold>
        </>
      )}
    </div>
  );
}

/** The team at the list's foot: its name and how far it is, a bar, the agents at work, and everyone else in one line. Nothing with no team and no agents. */
export function TeamRows({ thread }: { thread: Thread }): ReactNode {
  const team = useTeam(thread);
  return team && !thread.remote ? <TeamPart thread={thread} team={team} /> : null;
}

/** The team in the small rail: how many work, a hand when one asks, a pause while it is held. Its rows open beside it. */
export function TeamRail({ thread }: { thread: Thread }): ReactNode {
  const team = useTeam(thread);
  const ready = useReady(thread);
  if (!team || thread.remote) return null;
  const asks = team.rows.filter((r) => r.kind === "ask").length + (ready?.kind === "asks" ? 1 : 0);
  const works = worksIn(team);
  const n = asks || (team.paused ? 0 : works);
  const words = asks ? `${asks} ${asks === 1 ? "asks" : "ask"} you` : team.paused ? "paused" : works ? `${works} working` : teamSays(team).words;
  const Icon = asks ? I.hand : team.paused ? I.pause : I.agents;
  return (
    <Pop
      side="left"
      label={`${teamName(team.kind)}, ${words}`}
      tip={`${teamName(team.kind)}, ${words}`}
      triggerClass="lc-squad-rail"
      triggerAttrs={{ "data-asks": asks > 0 || undefined }}
      trigger={
        <>
          <Icon size={16} />
          {n > 0 && <b>{n}</b>}
        </>
      }
    >
      {(close) => <TeamPart thread={thread} team={team} under={<ReadyLine thread={thread} went={close} />} went={close} />}
    </Pop>
  );
}

/** What each session's folder last had uncommitted, so a row drawn again starts from it. */
const trees = new Map<string, readonly string[]>();
/**
  The paths a session's folder has uncommitted now, for as long as they decide something (`on`). It is read as the Changes count is,
  when a turn or a change of the session's is recorded, and when you come back: to the window, to the list with the pointer, or
  to anything on the page with the keyboard. A commit made in a terminal or in another app is seen by then, and nothing polls.
*/
function useUncommitted(thread: Thread, on: boolean, when: unknown): readonly string[] | undefined {
  const [paths, setPaths] = useState(() => trees.get(thread.id));
  useEffect(() => {
    if (!on) return;
    let live = true;
    let asked = -Infinity;
    const look = () => {
      if (performance.now() - asked < 3000) return;
      asked = performance.now();
      void rpc("git.status", { projectId: thread.projectId, threadId: thread.id })
        .then((st) => {
          const now = st.changes.map((c) => c.path);
          trees.set(thread.id, now);
          if (live) setPaths(now);
        })
        .catch(() => {});
    };
    look();
    const near = (e: Event) => void (e.target instanceof Element && e.target.closest(".lc-on, .lc-on-rail, .lc-pop-panel") && look());
    window.addEventListener("focus", look);
    document.addEventListener("focusin", look);
    document.addEventListener("pointerover", near, { passive: true });
    return () => {
      live = false;
      window.removeEventListener("focus", look);
      document.removeEventListener("focusin", look);
      document.removeEventListener("pointerover", near);
    };
  }, [thread.id, thread.projectId, thread.turns, on, when]);
  return paths;
}

/** What is ready, for the row and the rail alike: news until nothing of what came in is left uncommitted, however it was committed or put away. */
function useReady(thread: Thread) {
  const on = isSwarm(thread) && !thread.remote;
  const swarm = useSwarm(thread.id, on);
  const turns = useItemsWhere(thread.id, isCheckpoint) as Extract<Item, { kind: "checkpoint" }>[];
  const came = useMemo(() => (swarm?.gather?.state === "ready" ? cameIn(turns, swarm.gather.at) : undefined), [turns, swarm?.gather?.state, swarm?.gather?.at]);
  const tree = useUncommitted(thread, on && Boolean(came?.length), came);
  return on && swarm ? readyOf(swarm, putAway(came, tree)) : null;
}

function ReadyLine({ thread, went }: { thread: Thread; went?: () => void }) {
  const ready = useReady(thread);
  if (!ready) return null;
  return (
    <button type="button" className="lc-squad-row lc-squad-ready l-focus" data-s={ready.kind} title={ready.kind === "asks" ? tr(ready.words) : ready.tip} onClick={() => (went?.(), showTeamView(thread.id, "worktrees"))}>
      {ready.kind === "busy" ? <StateMark state="working" size={16} /> : ready.kind === "asks" ? <I.hand size={16} /> : <I.merge size={16} />}
      <span>{ready.kind === "asks" ? tr(ready.words) : ready.words}</span>
    </button>
  );
}

/** Right under Changes: a part that is ready, the parts coming together, all of it ready, or what it asks. It opens what each agent changed. The rail has it behind the team's button. */
export function ReadyRow({ thread, rail }: { thread: Thread; rail?: boolean }): ReactNode {
  return rail ? null : <ReadyLine thread={thread} />;
}
