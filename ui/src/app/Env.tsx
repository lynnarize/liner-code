/*
  A session's menu and its details card. The menu, opened from its title, holds only what acts on the session itself:
  rename, pin, move, open beside. The card (the first toggle at the top row's right end) is the one place for where the
  session works: the Mac and the folder, the branch, your editor, project scripts, its changes and its pull request, then
  Context, Setup and its agents. A row's own list unfolds in the card under it (EnvPanel).
*/
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { isSwarm, type LocalServer, type Project, type RpcResult, type SessionInfo, type Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "./bridge";
import { type Then } from "./Commit";
import { askCommit } from "./commit-ask";
import { rpc, useEngine, useItemsWhere, useSwarm } from "./engine";
import { I, StateMark, StepMark } from "./icons";
import { EditorIcon } from "./editor-icons";
import { crewRows, isCrewItem, showAgent, useCrew } from "./Crew";
import { asksYou } from "./session-state";
import { agentsFact, atWorkRows, foldFinished, foldOf, hasAgents, sentBy, setFold, shownRows, swarmRows, type RowState } from "./agent-rows";
import { duration, plural } from "./model";
import { agentsWorked, folderName } from "./session-pop";
import { runScript } from "./Surfaces";
import { prEnd } from "./surface-row";
import { CardContext, CardFold, CardSetup } from "./DetailsParts";
import { copyText, Lines, MenuFoot, PanelHead, Pop, Row, saidCopied, Sep, useConfirm } from "./ui";
import * as os from "./os";

/** A row of the card whose own list unfolds under it. */
type More = "mac" | "editor" | "script" | "branch";
type Editor = RpcResult<"apps.editors">[number];

const tilde = os.tilde;
const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const saved = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // private window: remembered until it closes
  }
};
/**
  Whether the step after a commit can do anything: with files it commits; with none, a pull request can still be asked for,
  and a push carries only commits not pushed yet (`ahead`). Push with nothing to push, or Commit with nothing to commit,
  isn't shown, so the card never offers a press that does nothing.
*/
const commitShows = (files: number, then: Then, ahead: number) => files > 0 || then === "pr" || (then === "push" && ahead > 0);

/**
  The session's menu, opened from its title: only what acts on the session itself (Session.tsx hands the rows in). Where
  it works, its branch and its changes were here too, each a second time: they are the details card's alone now.
*/
export function EnvMenu({ thread, onRename, actions }: { thread: Thread; onRename: () => void; actions: (close: () => void) => ReactNode }) {
  // The session's title is the button, with a small chevron. A double-click still renames it.
  return (
    <Pop
      label={`${thread.title}: the session's menu, to rename it, pin it, move it or open another beside it`}
      align="start"
      width={240}
      className="lc-tt-pop"
      triggerClass="lc-tt"
      trigger={
        <>
          <span className="lc-title" key={thread.title} onDoubleClick={onRename}>
            {thread.title}
          </span>
          <I.caret size={16} />
        </>
      }
    >
      {(close) => <div className="lc-envp">{actions(close)}</div>}
    </Pop>
  );
}

/**
  One of the card's lists, unfolded under its row (DetailsCard): the row is its head, so it has no way back of its own, and
  Escape or a pick folds it again. `look`: the card's Look again, at the foot of the Mac's list (where it runs is what it
  reads again, with the pull request).
*/
function EnvPanel({ thread, project, close, only, look }: { thread: Thread; project: Project; close: () => void; only: More; look?: { looking: boolean; onLook: () => void } }) {
  const [editors, setEditors] = useState<Editor[] | null>(null);
  const [git, setGit] = useState<RpcResult<"git.branches"> | null>(null);
  const [status, setStatus] = useState<RpcResult<"git.status"> | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [script, setScript] = useState({ name: "", command: "" });
  const [newBranch, setNewBranch] = useState("");
  const [busy, setBusy] = useState(false);
  const cwd = thread.worktree?.path ?? project.path;
  const branch = thread.worktree?.branch ?? project.branch;
  const running = thread.status === "running";
  const back = close;

  useEffect(() => {
    void rpc("apps.editors", {})
      .then(setEditors)
      .catch(() => setEditors([]));
    if (project.git) {
      void rpc("git.branches", { projectId: project.id }).then(setGit).catch(() => {});
      void rpc("git.status", { projectId: project.id, threadId: thread.id }).then(setStatus).catch(() => {});
    }
  }, [project.id, thread.id]);

  const syncBranch = async (rebase = false) => {
    setSyncing(true);
    try {
      const r = await rpc("git.sync", { projectId: project.id, threadId: thread.id, rebase });
      setStatus((prev) => ({ branch: r.branch, ahead: r.ahead, behind: r.behind, changes: prev?.changes ?? [] }));
      toast.success(r.pulled ? `Pulled ${r.branch ?? "branch"}` : "Up to date with origin");
    } catch (e) {
      fail(e);
    } finally {
      setSyncing(false);
    }
  };

  const editor = editors?.find((e) => e.id === saved("lc:editor")) ?? editors?.find((e) => e.kind === "editor") ?? editors?.[0];
  const openIn = (app?: Editor) => {
    close();
    if (!app) return bridge.openIn(cwd, "editor");
    keep("lc:editor", app.id);
    void rpc("apps.open", { path: cwd, app: app.id }).catch(fail);
  };

  const addScript = async (name: string, command: string) => {
    if (!name.trim() || !command.trim()) return;
    try {
      await rpc("project.update", { id: project.id, scripts: [...(project.scripts ?? []), { id: `s${Date.now().toString(36)}`, name: name.trim(), command: command.trim() }] });
      toast.success(`Added ${name.trim()}`, { description: "Run it from the play button in the bar." });
      setScript({ name: "", command: "" });
      back();
    } catch (e) {
      fail(e);
    }
  };
  const fromPackage = (git?.npmScripts ?? []).filter((n) => !(project.scripts ?? []).some((x) => x.command === `npm run ${n}`)).slice(0, 4);

  const switchTo = async (name: string, create = false) => {
    setBusy(true);
    try {
      const r = await rpc("git.switch", { threadId: thread.id, branch: name, create });
      toast.success(create ? `Made ${r.branch} and switched to it` : `Switched to ${r.branch}`);
      close();
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  };

  const ahead = status && (status.ahead > 0 || status.behind > 0) ? `↑${status.ahead} ↓${status.behind}` : undefined;
  const scriptReady = Boolean(script.name.trim() && script.command.trim());

  return (
    <div className="lc-envp" onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && (e.preventDefault(), back())}>
      {only === "mac" ? (
        <>
          <Row title={`Show in ${os.fileManager}`} icon={<I.folder size={14} />} onPick={() => (close(), bridge.openIn(cwd, "finder"))} />
          <Row title="Copy the path" icon={<I.copy size={14} />} onPick={() => (void copyText(cwd).then((ok) => ok && saidCopied("Copied the path")), close())} />
          <Row title="Open it in Terminal" icon={<I.terminal size={14} />} onPick={() => (close(), bridge.openIn(cwd, "terminal"))} />
          {look && <Row title="Look again" note="Reads where it runs, its context and its pull request again" icon={<I.refresh size={14} />} disabled={look.looking} onPick={() => (close(), look.onLook())} />}
          <MenuFoot>
            <span className="lc-mono">{tilde(cwd)}</span>
            {thread.worktree && <span className="lc-envp-why">A worktree of its own, so other sessions never edit these files.</span>}
          </MenuFoot>
        </>
      ) : only === "editor" ? (
        <>
          {(editors ?? []).map((e) => (
            <Row key={e.id} title={e.name} icon={<EditorIcon id={e.id} kind={e.kind} />} end={e.kind === "terminal" ? "Terminal" : undefined} on={e.id === editor?.id} onPick={() => openIn(e)} />
          ))}
        </>
      ) : only === "script" ? (
        <>
          <form
            className="lc-env-form"
            onSubmit={(e) => {
              e.preventDefault();
              void addScript(script.name, script.command);
            }}
          >
            <input className="lc-input" value={script.name} onChange={(e) => setScript((x) => ({ ...x, name: e.target.value }))} placeholder="Name, like Dev server" aria-label="Script name" />
            <input className="lc-input lc-mono" value={script.command} onChange={(e) => setScript((x) => ({ ...x, command: e.target.value }))} placeholder="npm run dev" aria-label="Command" />
            {/* Enter in either field adds it; the row under them does the same. */}
            <button type="submit" hidden disabled={!scriptReady} />
          </form>
          <Row title="Add it" icon={<I.plus size={14} />} disabled={!scriptReady} onPick={() => void addScript(script.name, script.command)} />
          {fromPackage.length > 0 && (
            <>
              <Sep />
              <PanelHead>From package.json</PanelHead>
              {fromPackage.map((n) => (
                <Row key={n} title={<span className="lc-mono">npm run {n}</span>} icon={<I.plus size={14} />} onPick={() => void addScript(n, `npm run ${n}`)} />
              ))}
            </>
          )}
        </>
      ) : (
        <>
          <Row title={status && status.behind > 0 ? `Fetch and pull (${status.behind} behind)` : "Fetch from origin"} icon={<I.refresh size={14} />} end={ahead} disabled={syncing || running} onPick={() => void syncBranch(false)} />
          {!thread.worktree &&
            (git?.branches ?? [])
              .filter((b) => !git?.worktrees.some((w) => w.branch === b.name))
              .slice(0, 8)
              .map((b) => <Row key={b.name} title={<span className="lc-mono">{b.name}</span>} icon={<I.branch size={14} />} on={b.name === branch} disabled={busy || running || b.name === branch} onPick={() => void switchTo(b.name)} />)}
          <Sep />
          <form
            className="lc-env-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (newBranch.trim()) void switchTo(newBranch.trim(), true);
            }}
          >
            <input className="lc-input lc-mono" value={newBranch} onChange={(e) => setNewBranch(e.target.value)} placeholder="new-branch-name" aria-label="New branch from here" disabled={running} />
            <button type="submit" hidden disabled={!newBranch.trim() || busy || running} />
          </form>
          <Row title={thread.worktree ? "New branch from here" : "New branch"} icon={<I.plus size={14} />} disabled={!newBranch.trim() || busy || running} onPick={() => void switchTo(newBranch.trim(), true)} />
          {running && <MenuFoot>Branch actions wait until the turn finishes.</MenuFoot>}
        </>
      )}
    </div>
  );
}

/**
  The session details card: it floats under the top row's right end from its first toggle (Session.tsx), whether or not
  the panel is open, and it is the one place for everything about a session (the title's menu holds none of it). Every row
  has one shape: its icon, its name in ink, its one fact in grey at the right, at most one small button, then one chevron,
  ˅ for a list that unfolds under the row and › for what opens in the panel; a row that opens nothing ends in neither.
  Where it runs (the folder's name, or that it is a worktree of its own) with the Mac's own list under it (Look again at
  its foot), the branch, your editor with its own mark, the project's scripts (each runs in a shell of its own) and what of
  the session's listens, with its port, and Add a script. Then Changes with Commit, and the pull request; then Context and
  Setup, unfolding in place (DetailsParts.tsx); then the agents, while it has any. It says no money: what the session costs
  is Usage's to say.
*/
export function DetailsCard({ thread, project, files, lines, onChanges, onPr, onAgents, onTerminal }: { thread: Thread; project: Project; files: number; lines: { added: number; removed: number }; onChanges: () => void; onPr: () => void; onAgents: () => void; onTerminal: () => void }) {
  const [editors, setEditors] = useState<Editor[] | null>(null);
  const [servers, setServers] = useState<LocalServer[]>([]);
  const [info, setInfo] = useState<SessionInfo | null>(null);
  // Commits on the branch not pushed yet: Push shows only with some to carry (commitShows).
  const [ahead, setAhead] = useState(0);
  const [pushed, setPushed] = useState(0);
  const [looking, setLooking] = useState(false);
  const cwd = thread.worktree?.path ?? project.path;
  const branch = thread.worktree?.branch ?? project.branch;
  const running = thread.status === "running";
  useEffect(() => {
    void rpc("apps.editors", {}).then(setEditors, () => setEditors([]));
  }, []);
  // Only the latest ask is shown: one sent as a turn started can answer after the one sent as it ended.
  const asked = useRef(0);
  // The ask Look again started: its spinner stops when that ask ends, though an ask from a turn may come after it.
  const spin = useRef(0);
  /*
    What listens and how full the context is: asked when the card shows, and again as a turn starts or ends. Only what this
    session started is listed: a server another session, a terminal or another tool runs in the same folder isn't this
    session's. Look again (the Mac's list) asks once more, and asks GitHub how the pull request stands too; between, the
    engine's own watch keeps the pull request's row current.
  */
  const look = (again = false) => {
    const n = ++asked.current;
    if (again) (spin.current = n), setLooking(true);
    void rpc("ports.list", { threadId: thread.id }).then((l) => n === asked.current && setServers(l.filter((x) => x.owner === "session")), () => {});
    const reads: Promise<unknown>[] = [rpc("thread.info", { id: thread.id }).then((i) => n === asked.current && setInfo(i), () => {})];
    if (again && thread.pr) reads.push(rpc("pr.status", { threadId: thread.id }).catch(() => {}));
    if (again) void Promise.all(reads).finally(() => n === spin.current && setLooking(false));
  };
  useEffect(() => look(), [thread.id, thread.turns, running]);
  // Asked again as a turn starts or ends, when the last file is committed (a commit to push now), and after a push.
  useEffect(() => {
    if (!project.git) return;
    let live = true;
    void rpc("git.status", { projectId: project.id, threadId: thread.id }).then((g) => live && setAhead(g.ahead), () => {});
    return () => void (live = false);
  }, [thread.id, thread.turns, running, files === 0, pushed]);
  const editor = editors?.find((e) => e.id === saved("lc:editor")) ?? editors?.find((e) => e.kind === "editor") ?? editors?.[0];
  const openIn = (app?: Editor) => {
    if (!app) return bridge.openIn(cwd, "editor");
    keep("lc:editor", app.id);
    void rpc("apps.open", { path: cwd, app: app.id }).catch(fail);
  };
  // What follows a commit, as it was last chosen; the commit form in Changes asks again each time, so the card has no list for it.
  const then = (saved("lc:commit-then") as Then | null) ?? "push";
  // With files, Changes opens with its commit form; with none, the step after it.
  // The card stays up beside the chat, so a stray click is easy: a push or a turn sent to the agent waits for a second press.
  const outward = useConfirm();
  const commit = () => {
    if (files > 0) return (askCommit(thread.id, then), onChanges());
    if (then === "pr") return outward.press(() => void rpc("thread.send", { id: thread.id, text: "create pr" }).catch(fail));
    if (then === "push")
      outward.press(() =>
        void rpc("git.push", { threadId: thread.id })
          .then((p) => (toast.success(`Pushed ${p.branch} to ${p.remote}`), setPushed((x) => x + 1)))
          .catch(fail),
      );
  };
  /*
    A row's list unfolds in the card under its row, the card growing to hold it (the owner, 2026-12-06: "instead of showing a
    new pop up, just enlarge the session card"), one at a time; Context folds on its own, as before. A new session starts folded.
  */
  const [unfold, setUnfold] = useState<More | null>(null);
  useEffect(() => setUnfold(null), [thread.id]);
  const shut = () => setUnfold(null);
  const flip = (more: More) => setUnfold((u) => (u === more ? null : more));
  // The chevron of a row whose whole press unfolds its list: inside the row, turning as it opens.
  const turn = (
    <span className="lc-dr-v lc-dr-turn">
      <I.chevD size={14} />
    </span>
  );
  // A chevron that is a press of its own, where the row itself does something else (the editor's row opens the folder).
  const panel = (more: More, label: string) => (
    <button type="button" className="lc-dr-end lc-dr-fold l-focus" aria-expanded={unfold === more} aria-label={label} title={label} onClick={() => flip(more)}>
      <I.chevD size={14} />
    </button>
  );
  const list = (more: More) => (
    <CardFold open={unfold === more}>
      <EnvPanel thread={thread} project={project} close={shut} only={more} look={more === "mac" ? { looking, onLook: () => look(true) } : undefined} />
    </CardFold>
  );
  // Where a row has no chevron, its fact still ends where the others' do.
  const still = <span className="lc-dr-v lc-dr-still" aria-hidden />;
  const pr = thread.pr && prEnd(thread.pr);
  const changed = files > 0 || lines.added > 0 || lines.removed > 0;
  // A bot's work in its own copy reaches your folder by Land, at its box (bots/BotWork.tsx): the card offers no second way.
  const lands = Boolean(thread.work && thread.worktree);
  const step = !lands && files === 0 && project.git && commitShows(files, then, ahead);
  return (
    <div className="lc-dcard" role="group" aria-label="Session details">
      <div className="lc-dr">
        <button type="button" className="lc-dr-main l-focus" aria-expanded={unfold === "mac"} title={tilde(cwd)} onClick={() => flip("mac")}>
          <I.laptop size={14} />
          <span className="lc-dr-t">{os.here[0].toUpperCase() + os.here.slice(1)}</span>
          <em>{thread.worktree ? "its own worktree" : folderName(cwd)}</em>
          {turn}
        </button>
      </div>
      {list("mac")}
      {project.git && (
        <>
          <div className="lc-dr">
            <button type="button" className="lc-dr-main l-focus" aria-expanded={unfold === "branch"} onClick={() => flip("branch")}>
              <I.branch size={14} />
              <span className="lc-dr-t">Branch</span>
              <em className="lc-mono">{branch ?? "None"}</em>
              {turn}
            </button>
          </div>
          {list("branch")}
        </>
      )}
      <div className="lc-dr">
        <button type="button" className="lc-dr-main l-focus" onClick={() => openIn(editor)}>
          <EditorIcon id={editor?.id} kind={editor?.kind} />
          <span className="lc-dr-t">{editor ? `Open in ${editor.name}` : "Open in your editor"}</span>
        </button>
        {editors && editors.length > 1 && panel("editor", "Pick your editor")}
      </div>
      {editors && editors.length > 1 && list("editor")}
      {(project.scripts ?? []).map((x) => (
        <div key={x.id} className="lc-dr">
          <button type="button" className="lc-dr-main l-focus" title={x.command} onClick={() => (runScript(thread.id, x), onTerminal())}>
            <I.play size={14} />
            <span className="lc-dr-t lc-mono">{x.name}</span>
          </button>
        </div>
      ))}
      {servers.map((x) => (
        <div key={x.port} className="lc-dr">
          <span className="lc-dr-main" title={x.url}>
            <I.server size={14} />
            <span className="lc-dr-t lc-mono">{x.process}</span>
            <span className="lc-dr-v">
              <i className="lc-dr-dot" aria-hidden />
              <span className="l-num">{x.port}</span>
            </span>
          </span>
        </div>
      ))}
      <div className="lc-dr" data-quiet>
        <button type="button" className="lc-dr-main l-focus" aria-expanded={unfold === "script"} onClick={() => flip("script")}>
          <I.plus size={14} />
          <span className="lc-dr-t">Add a script</span>
        </button>
      </div>
      {list("script")}
      <span className="lc-dr-sep" role="separator" />
      {/* With nothing to commit, the step after a commit (a push, or a pull request) is a row of its own; with files, Commit is the Changes row's own button, so the card says Changes once. */}
      {step && (
        <div className="lc-dr">
          <button type="button" className="lc-dr-main l-focus" disabled={running} title={running ? "Once the turn ends" : undefined} data-danger={outward.asked || undefined} onBlur={outward.reset} onClick={commit}>
            {then === "pr" ? <I.pr size={14} /> : <I.push size={14} />}
            <span className="lc-dr-t">{outward.asked ? (then === "pr" ? "Press again to ask for a pull request" : "Press again to push") : then === "pr" ? "Open a pull request" : "Push"}</span>
            {then === "push" && !outward.asked && <em>{plural(ahead, "commit")}</em>}
            {still}
          </button>
        </div>
      )}
      {/* Changes says what isn't committed once, with Commit beside it as its button and › last, for the panel it opens. */}
      <div className="lc-dr">
        <button type="button" className="lc-dr-main l-focus" disabled={!changed} onClick={onChanges}>
          <I.changes size={14} />
          <span className="lc-dr-t">Changes</span>
          <em>{files > 0 ? plural(files, "file") : changed ? "Not committed" : "None"}</em>
          {changed && !(project.git && files > 0) && (
            <span className="lc-dr-v">
              <Lines {...lines} />
            </span>
          )}
          {!changed && still}
        </button>
        {project.git && files > 0 && !lands && (
          <button type="button" className="lc-dc-compact l-focus" disabled={running} title={running ? "Once the turn ends" : `Commit ${plural(files, "file")}`} onClick={commit}>
            Commit
          </button>
        )}
        {changed && (
          <button type="button" className="lc-dr-end lc-dr-go" tabIndex={-1} aria-hidden onClick={onChanges}>
            <I.chevR size={14} />
          </button>
        )}
      </div>
      {/* The pull request, as the panel's start page says it (surface-row.ts prEnd): its number in grey, its state in its colour. */}
      {thread.pr && pr && (
        <div className="lc-dr">
          <button type="button" className="lc-dr-main l-focus" title={thread.pr.checks?.failed ? `${plural(thread.pr.checks.failed, "check")} failed` : undefined} onClick={onPr}>
            <I.pr size={14} />
            <span className="lc-dr-t">Pull request</span>
            <em className="l-num">#{thread.pr.number}</em>
            <span className="lc-dr-v" data-tone={pr.tone}>
              {pr.word}
              <I.chevR size={14} />
            </span>
          </button>
        </div>
      )}
      <span className="lc-dr-sep" role="separator" />
      <CardContext thread={thread} info={info} />
      <CardSetup thread={thread} />
      <CardAgents thread={thread} onAgents={onAgents} />
    </div>
  );
}

/** A row's state mark: the moving 3x3 at work (the one sign of that agent's work in view), a green tick, amber, red, or a quiet ring. */
const ROW_MARK: Record<RowState, ReactNode> = {
  working: <StepMark state="working" live size={12} label="Working" />,
  done: <StepMark state="done" tone="ok" size={12} label="Finished" />,
  waits: <StateMark state="needs" size={12} label="Waits for you" />,
  failed: <StateMark state="problem" size={12} label="Ran into a problem" />,
  idle: <StepMark state="skipped" size={12} label="Stopped, or not started" />,
};

/**
  The card's agents: only while the session has agents at all (agent-rows.ts hasAgents). One row like the card's others:
  what they are ("Agents", or the mode you picked: Fusion, Teamwork, Swarm), one fact (who waits on you, in amber; else how
  many work and how many finished; a pair's two names), and › for the Agents surface. Under it, in compact 28px rows: for a
  session with no mode, only the agents at work now, each with what it does (the model that sent them has no row: the
  message box names it, and a finished one is in the count); for a pair, its lead and its sidekick; for a team, its tree on
  a guide line, the finished of a level folded into one line. Eight rows at most. It reads what the app already holds.
*/
function CardAgents({ thread, onAgents }: { thread: Thread; onAgents: () => void }) {
  const providers = useEngine((s) => s.providers);
  const crew = useCrew(thread);
  const items = useItemsWhere(thread.id, isCrewItem);
  const swarmOn = isSwarm(thread);
  const swarm = useSwarm(thread.id, swarmOn);
  const [, refold] = useState(0);
  const { count: worked, seconds } = agentsWorked(items);
  if (!hasAgents({ sidekick: thread.sidekick, swarm: swarmOn, atWork: thread.agentsAtWork, worked })) return null;
  const asking = thread.status === "waiting" && asksYou(thread);
  const pair = Boolean(thread.sidekick) && !swarmOn;
  const team = swarmOn && swarm ? swarmRows(swarm.members, swarm.mode === "swarm", Boolean(swarm.paused)) : [];
  const sent = !swarmOn && crew ? crewRows(crew, providers, asking) : [];
  const roots = swarmOn ? foldFinished(team) : pair ? sent : atWorkRows(sent);
  const { rows, more } = shownRows(roots, (n) => foldOf(thread.id, n));
  const mode = swarmOn ? ((swarm?.mode ?? thread.swarm?.mode) === "swarm" ? "Swarm" : "Teamwork") : pair ? "Fusion" : "Agents";
  // A team counts its members; a session's own agents are the ones its models sent, never the models themselves.
  const fact = swarmOn ? agentsFact(team, 0) : agentsFact(sentBy(sent), worked);
  const words = pair && !fact.waits && crew?.pair ? crew.pair.name : fact.words;
  const open = (item?: string) => (item ? showAgent(thread.id, item) : onAgents());
  return (
    <>
      <span className="lc-dr-sep" role="separator" />
      <div className="lc-dr">
        {/* How long they worked is in its tip. */}
        <button type="button" className="lc-dr-main l-focus" title={worked > 0 && duration(seconds) ? `${plural(worked, "agent")} worked for ${duration(seconds)}. Open the Agents surface` : "Open the Agents surface"} onClick={onAgents}>
          {pair ? <I.mark size={14} /> : <I.agents size={14} />}
          <span className="lc-dr-t">{mode}</span>
          {words && <em data-tone={fact.waits ? "warn" : undefined}>{words}</em>}
          <span className="lc-dr-v">
            <I.chevR size={14} />
          </span>
        </button>
      </div>
      {rows.map(({ node, depth, count: under, open: unfolded, folds }) => (
        <div key={node.key} className="lc-da" style={{ "--lc-da-d": depth } as CSSProperties}>
          <button type="button" className="lc-da-main l-focus" title={node.now ? `${node.name}: ${node.now}` : node.name} onClick={() => open(node.item)}>
            {ROW_MARK[node.state]}
            <span className="lc-da-t">{node.name}</span>
            {node.role && <span className="lc-da-role">{node.role}</span>}
            {!under && node.now && <span className="lc-da-now">{node.now}</span>}
          </button>
          {folds ? (
            <button type="button" className="lc-da-fold l-focus" aria-expanded={unfolded} aria-label={`${unfolded ? "Fold" : "Unfold"} ${plural(under, "agent")} under ${node.name}`} onClick={() => (setFold(thread.id, node.key, !unfolded), refold((n) => n + 1))}>
              <span className="l-num">{under}</span>
              <I.chevD size={12} />
            </button>
          ) : under > 0 ? (
            <span className="lc-da-fold" data-still>
              <span className="l-num">{under}</span>
            </span>
          ) : null}
        </div>
      ))}
      {more > 0 && (
        <div className="lc-da">
          <button type="button" className="lc-da-main lc-da-more l-focus" onClick={onAgents}>
            {more} more
          </button>
        </div>
      )}
    </>
  );
}
