/*
  The team in the session's list (OnSession.tsx draws the list and gives these their places): at the foot its agents in groups by how
  they stand, so a hundred of them read as a few lines; its rows behind a button in the small rail; and right under Changes what its
  agents have ready. A Swarm, a Teamwork, and the agents a
  model sends by itself all read the same (team-list.ts, TeamRow.tsx). A session worked on from another computer has none:
  its team is told there.
*/
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isSwarm, type Item, type Thread } from "@contracts";
import { press, showAgent, showTeamView, stopAgents, useTeam } from "./Crew";
import { isCheckpoint, rpc, useEngine, useItemsWhere, useSwarm } from "./engine";
import { I, StateMark } from "./icons";
import { tr } from "./lang.ts";
import { modelLabel } from "./model";
import { TeamLoad } from "./TeamLoad";
import { AgentLine, JobLine, TeamBar, useMinute } from "./TeamRow";
import { cameIn, canPause, doneSays, doneShare, isCrowd, lineEnd, lineTip, listed, putAway, readyOf, restWords, standing, teamName, teamSays, worksIn, type JobKind, type JobRow, type Stand, type Team } from "./team-list.ts";
import { Pop, Unfold } from "./ui";

/** `grouped`: the wide list's shape, its agents in groups. `under`: what stands between the bar and the rows, in the rail's pop-up. `went`: a press took you somewhere, so the pop-up closes. */
function TeamPart({ thread, team, grouped, under, went }: { thread: Thread; team: Team; grouped?: boolean; under?: ReactNode; went?: () => void }) {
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
  return (
    <div className="lc-squad" role="group" aria-label={teamName(team.kind)}>
      <div className="lc-squad-hold">
        <button type="button" className="lc-squad-row l-focus" aria-label={`${teamName(team.kind)}, ${says.words}`} onClick={() => (went?.(), showTeamView(thread.id, "all"))}>
          <I.agents size={16} />
          <span>{teamName(team.kind)}</span>
          {/* In groups, who asks stands right under it in amber, so the row goes on to say how far the team is. */}
          {grouped ? <em>{doneSays(team)}</em> : <em data-asks={says.asks}>{says.words}</em>}
        </button>
        {act}
      </div>
      <TeamBar team={team} />
      {under}
      {grouped ? <TeamGroups thread={thread} team={team} /> : <TeamLines thread={thread} team={team} went={went} />}
    </div>
  );
}

/** The agents at work and everyone else in one folded line, each in two lines: the rail's pop-up. */
function TeamLines({ thread, team, went }: { thread: Thread; team: Team; went?: () => void }) {
  const [open, setOpen] = useState(false);
  const { rows, rest } = listed(team);
  const now = useMinute(team.rows);
  const plain = team.kind === "agents";
  const line = (r: Team["rows"][number]) => (
    <JobLine key={r.key} row={r} team={team.kind} now={now} onOpen={r.item ? () => (went?.(), showAgent(thread.id, r.item!)) : undefined} onStop={plain && r.stops ? () => stopAgents(thread.id, [r.item!]) : undefined} />
  );
  return (
    <>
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
    </>
  );
}

/** How you left each session's groups: which stand open, and which show every row. Kept while the app is open, so the list comes back as it was after the panel. */
const folds = new Map<string, Partial<Record<JobKind, { open?: boolean; all?: boolean }>>>();
/** Who asks, then the others under how they stand, one line each and the crowd of a group behind "N more". */
function TeamGroups({ thread, team }: { thread: Thread; team: Team }) {
  const id = thread.id;
  const [left, setLeft] = useState(() => folds.get(id) ?? {});
  const leave = (key: JobKind, next: { open?: boolean; all?: boolean }) => {
    const all = { ...folds.get(id), [key]: next };
    folds.set(id, all);
    setLeft(all);
  };
  const providers = useEngine((s) => s.providers);
  const { asks, groups } = standing(team);
  const isOpen = (g: Stand) => left[g.key]?.open ?? g.open;
  // One past the most has its own row: "1 more" would take as much room and say less.
  const shown = (g: Stand) => (!isOpen(g) ? [] : left[g.key]?.all || g.rows.length === g.most + 1 ? g.rows : g.rows.slice(0, g.most));
  // Only the times that can be read keep the clock going.
  const now = useMinute([...asks, ...groups.flatMap(shown)]);
  const open = useCallback((item: string) => showAgent(id, item), [id]);
  const stop = useCallback((item: string) => stopAgents(id, [item]), [id]);
  const plain = team.kind === "agents";
  // "N more" goes as it is pressed, so the keyboard goes on on the first of those it brought.
  const more = useRef<{ box: Element; at: number } | null>(null);
  useLayoutEffect(() => {
    const m = more.current;
    more.current = null;
    if (m) m.box.querySelectorAll<HTMLElement>("button:is(.lc-squad-line, .lc-squad-job)")[m.at]?.focus({ preventScroll: true });
  }, [left]);
  // Two lines for what you may have to do something about: who asks what, and who failed at what.
  const whole = (r: JobRow) => <JobLine key={r.key} row={r} team={team.kind} now={now} onOpen={r.item ? () => open(r.item!) : undefined} onStop={plain && r.stops ? () => stop(r.item!) : undefined} />;
  return (
    <>
      {asks.map(whole)}
      {groups.map((g) => {
        const rows = shown(g);
        return (
          <div key={g.key} role="group" aria-label={g.name}>
            {/* Folded and opened again, a crowd is its first few rows once more. */}
            <button type="button" className="lc-squad-row lc-squad-rest lc-squad-stand l-focus" data-k={g.key} aria-expanded={isOpen(g)} onClick={() => leave(g.key, { open: !isOpen(g) })}>
              <I.chevR size={13} />
              <span>{g.name}</span>
              {g.n > 0 && <em>{g.n}</em>}
            </button>
            <Unfold open={isOpen(g)}>
              {rows.map((r) =>
                r.kind === "fail" ? whole(r) : <AgentLine key={r.key} kind={r.kind} model={r.model} job={r.job} who={r.who} item={r.item} end={lineEnd(r, now)} tip={lineTip(r, r.model && modelLabel(r.model, providers))} onOpen={open} onStop={plain && r.stops ? stop : undefined} />,
              )}
              {rows.length < g.rows.length && (
                <button type="button" className="lc-squad-line lc-squad-past l-focus" onClick={(e) => ((more.current = { box: e.currentTarget.parentElement!, at: rows.length }), leave(g.key, { open: true, all: true }))}>
                  {`${g.rows.length - rows.length} more`}
                </button>
              )}
            </Unfold>
          </div>
        );
      })}
    </>
  );
}

/**
  The team at the list's foot: its name and how far it is, a bar, who asks, and everyone else in groups. Nothing with no team and no agents.
  `works`: it is at work as the list has it (session-list.ts asideIn), when a crowd has what it takes of this computer over it; a session
  that went on on a server takes nothing here.
*/
export function TeamRows({ thread, team, works }: { thread: Thread; team: Team | null; works: boolean }): ReactNode {
  return team && !thread.remote ? (
    <>
      {works && isCrowd(team) && !thread.lives && <TeamLoad thread={thread} />}
      <TeamPart thread={thread} team={team} grouped />
    </>
  ) : null;
}

/** The team in the small rail: how many work, or of a crowd how much is done in percent, a hand when one asks, a pause while it is held. Its rows open beside it. */
export function TeamRail({ thread }: { thread: Thread }): ReactNode {
  const team = useTeam(thread);
  const ready = useReady(thread);
  if (!team || thread.remote) return null;
  const asks = team.rows.filter((r) => r.kind === "ask").length + (ready?.kind === "asks" ? 1 : 0);
  const works = worksIn(team);
  // How many of a hundred work says little of it, and it stands in the tip.
  const far = !asks && isCrowd(team) && canPause(team) ? `${doneShare(team)}%` : undefined;
  const n = asks || (team.paused ? 0 : works);
  const words = asks ? `${asks} ${asks === 1 ? "asks" : "ask"} you` : team.paused ? "paused" : far && works ? `${works} working, ${teamSays(team).words}` : works ? `${works} working` : teamSays(team).words;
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
          {(far || n > 0) && <b>{far ?? n}</b>}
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
