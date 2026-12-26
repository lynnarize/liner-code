/*
  Where a session works, as two short lists: its branch (what the branch on the line under the message box opens, Composer.tsx) and the
  apps its folder opens in (Open in, in the page's ··· menu, SessionTop.tsx). They were in the session details card until it went on 2026-12-26.
*/
import { useEffect, useState } from "react";
import type { Project, RpcResult, Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "./bridge";
import { rpc } from "./engine";
import { I } from "./icons";
import { EditorIcon } from "./editor-icons";
import { MenuFoot, Row, Sep } from "./ui";
import * as os from "./os";

type Editor = RpcResult<"apps.editors">[number];

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const LAST = "lc:editor";
const lastEditor = () => {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
};
const keepEditor = (id: string) => {
  try {
    localStorage.setItem(LAST, id);
  } catch {
    // private window: remembered until it closes
  }
};

/** The folder a session works in: its own worktree, else the project's. */
export const folderOf = (thread: Thread, project: Project) => thread.worktree?.path ?? project.path;

/** The session's branch: bring in what origin has, go to another, or make one. While a turn runs it waits, and says so. */
export function BranchMenu({ thread, project, close }: { thread: Thread; project: Project; close: () => void }) {
  const [git, setGit] = useState<RpcResult<"git.branches"> | null>(null);
  const [status, setStatus] = useState<RpcResult<"git.status"> | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [newBranch, setNewBranch] = useState("");
  const [busy, setBusy] = useState(false);
  const branch = thread.worktree?.branch ?? project.branch;
  const running = thread.status === "running";

  useEffect(() => {
    void rpc("git.branches", { projectId: project.id }).then(setGit).catch(() => {});
    void rpc("git.status", { projectId: project.id, threadId: thread.id }).then(setStatus).catch(() => {});
  }, [project.id, thread.id]);

  const syncBranch = async () => {
    setSyncing(true);
    try {
      const r = await rpc("git.sync", { projectId: project.id, threadId: thread.id, rebase: false });
      setStatus((prev) => ({ branch: r.branch, ahead: r.ahead, behind: r.behind, changes: prev?.changes ?? [] }));
      toast.success(r.pulled ? `Pulled ${r.branch ?? "branch"}` : "Up to date with origin");
    } catch (e) {
      fail(e);
    } finally {
      setSyncing(false);
    }
  };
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
  const named = newBranch.trim();
  return (
    <>
      <Row title={status && status.behind > 0 ? `Fetch and pull (${status.behind} behind)` : "Fetch from origin"} icon={<I.refresh size={16} />} end={ahead} disabled={syncing || running} onPick={() => void syncBranch()} />
      {!thread.worktree &&
        (git?.branches ?? [])
          .filter((b) => !git?.worktrees.some((w) => w.branch === b.name))
          .slice(0, 8)
          .map((b) => <Row key={b.name} title={<span className="lc-mono">{b.name}</span>} icon={<I.branch size={16} />} on={b.name === branch} disabled={busy || running || b.name === branch} onPick={() => void switchTo(b.name)} />)}
      <Sep />
      <form
        className="lc-env-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (named) void switchTo(named, true);
        }}
      >
        <input className="lc-input lc-mono" value={newBranch} onChange={(e) => setNewBranch(e.target.value)} placeholder="new-branch-name" aria-label="New branch from here" disabled={running} />
        {/* Enter in the field makes it; the row under it does the same. */}
        <button type="submit" hidden disabled={!named || busy || running} />
      </form>
      <Row title={thread.worktree ? "New branch from here" : "New branch"} icon={<I.plus size={16} />} disabled={!named || busy || running} onPick={() => void switchTo(named, true)} />
      {running && <MenuFoot>Branch actions wait until the turn finishes.</MenuFoot>}
    </>
  );
}

/** What the engine named last, so the list is whole from its first frame the second time. */
let known: Editor[] = [];

/** Your editors for a session's folder, the one used last ticked, then the terminals and the file manager. */
export function OpenInRows({ cwd, close }: { cwd: string; close: () => void }) {
  const [apps, setApps] = useState<Editor[]>(known);
  useEffect(() => {
    void rpc("apps.editors", {}).then((l) => ((known = l), setApps(l)), () => {});
  }, []);
  const editors = apps.filter((a) => a.kind === "editor");
  const shells = apps.filter((a) => a.kind === "terminal");
  const last = editors.find((e) => e.id === lastEditor()) ?? editors[0];
  const open = (app: Editor) => {
    close();
    if (app.kind === "editor") keepEditor(app.id);
    void rpc("apps.open", { path: cwd, app: app.id }).catch(fail);
  };
  const row = (a: Editor) => <Row key={a.id} title={a.name} icon={<EditorIcon id={a.id} kind={a.kind} size={16} />} on={a.id === last?.id} onPick={() => open(a)} />;
  return (
    <>
      {editors.map(row)}
      {editors.length > 0 && <Sep />}
      {/* The system's own terminal where the engine named none. */}
      {shells.length > 0 ? shells.map(row) : <Row title="Terminal" icon={<I.terminal size={16} />} onPick={() => (close(), bridge.openIn(cwd, "terminal"))} />}
      <Row title={os.fileManager} icon={<I.folderOpen size={16} />} onPick={() => (close(), bridge.openIn(cwd, "finder"))} />
    </>
  );
}
