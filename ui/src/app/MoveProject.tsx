/*
  Move to project ›, in a session's menu in the sidebar, and Move to… › in the page's own ··· menu, which has the groups too: the other
  projects, by name with their tiles, opening to the menu's side as Snooze until does. Picked, the session moves with its conversation, its side chats and
  where you put it (Pinned, Snoozed, Settled), and a toast says where, with Undo, which moves it back (api.ts thread.move).
*/
import { useState } from "react";
import type { Project, Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "./bridge";
import { rpc, useEngine } from "./engine";
import { I } from "./icons";
import { ProjectRowMark } from "./ProjectMark";
import { MenuFoot, Row, Sep, SubMenu } from "./ui";
import { groupValue } from "./row-menu.ts";
import { cantMove, moveTargets } from "./move-project.ts";

/** Moves a session, and says so with a way back. */
export async function moveSession(t: Thread, to: Project) {
  const from = t.projectId;
  try {
    await rpc("thread.move", { id: t.id, projectId: to.id });
  } catch (e) {
    return void toast.error((e as Error).message);
  }
  toast(`Moved ${t.title} to ${to.name}`, { action: { label: "Undo", onClick: () => void rpc("thread.move", { id: t.id, projectId: from }).catch((e: Error) => toast.error(e.message)) }, duration: 5000 });
}

/** The row and the list it opens; none when there is no other project. While the session works it waits, and says why. */
export function MoveToProject({ t, close, size = 14 }: { t: Thread; close: () => void; size?: number }) {
  const projects = useEngine((s) => s.projects);
  const threads = useEngine((s) => s.threads);
  const targets = moveTargets(t, projects, threads);
  const why = cantMove(t, t.status === "running");
  if (!targets.length || why === "It stays with this project") return null;
  if (why) return <Row title="Move to project" icon={<I.folder size={size} />} note={why} disabled />;
  return (
    <SubMenu title="Move to project" icon={<I.folder size={size} />} label="Move to project">
      {() => (
        <>
          {targets.map((p) => (
            <Row key={p.id} title={p.name} icon={<ProjectRowMark id={p.id} name={p.name} />} onPick={() => (close(), void moveSession(t, p))} />
          ))}
        </>
      )}
    </SubMenu>
  );
}

const fail = (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e));

/** Puts a session in one of your groups, or in none, and says so with a way back. */
async function groupSession(t: Thread, group: { id: string; name: string } | null) {
  const before = t.group ?? null;
  try {
    await rpc("thread.update", { id: t.id, group: group?.id ?? null });
  } catch (e) {
    return fail(e);
  }
  toast(group ? `Moved ${t.title} to ${group.name}` : `Took ${t.title} out of its group`, { action: { label: "Undo", onClick: () => void rpc("thread.update", { id: t.id, group: before }).catch(fail) }, duration: 5000 });
}

/**
  Move to… in the page's ··· menu: the project it is in with a tick, the others, its group, and a folder that is no project yet, which is
  added and takes the session. A session that stays with its project has the group alone, and Liner Security's, which is in no list of groups,
  has no row at all; one at work says why it can't go yet.
*/
export function MoveTo({ t, close }: { t: Thread; close: () => void }) {
  const projects = useEngine((s) => s.projects);
  const threads = useEngine((s) => s.threads);
  const groups = useEngine((s) => s.groups);
  const [name, setName] = useState("");
  const here = projects.find((p) => p.id === t.projectId);
  const why = cantMove(t, t.status === "running");
  const stays = why === "It stays with this project";
  const add = async () => {
    close();
    try {
      const path = await bridge.pickFolder();
      if (!path) return;
      const p = await rpc("project.add", { path });
      if (p.id !== t.projectId) await moveSession(t, p);
    } catch (e) {
      fail(e);
    }
  };
  const make = async () => {
    const said = name.trim();
    if (!said) return;
    close();
    const g = { id: `g${Date.now().toString(36)}`, name: said };
    try {
      await rpc("groups.save", { groups: [...groups, g] });
      await groupSession(t, g);
    } catch (e) {
      fail(e);
    }
  };
  if (t.security) return null;
  return (
    <SubMenu title="Move to…" icon={<I.moveTo size={16} />} label="Move to another project or a group">
      {() => (
        <>
          {!stays && here && <Row title={here.name} icon={<ProjectRowMark id={here.id} name={here.name} />} on onPick={close} />}
          {!stays && moveTargets(t, projects, threads).map((p) => <Row key={p.id} title={p.name} icon={<ProjectRowMark id={p.id} name={p.name} />} disabled={Boolean(why)} onPick={() => (close(), void moveSession(t, p))} />)}
          {!stays && why && <MenuFoot>{why}</MenuFoot>}
          {!stays && <Sep />}
          <SubMenu title="Group" icon={<I.label size={16} />} value={groupValue(t, groups) ?? "None"} label="Group">
            {() => (
              <>
                {groups.map((g) => (
                  <Row key={g.id} title={g.name} icon={<I.label size={16} />} on={t.group === g.id} onPick={() => (close(), void groupSession(t, t.group === g.id ? null : g))} />
                ))}
                {t.group && <Row title="Take it out of its group" icon={<I.minus size={16} />} onPick={() => (close(), void groupSession(t, null))} />}
                {groups.length > 0 && <Sep />}
                <form className="lc-env-form" onSubmit={(e) => (e.preventDefault(), void make())}>
                  <input className="lc-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="New group, like Launch week" aria-label="The new group's name" />
                  <button type="submit" hidden disabled={!name.trim()} />
                </form>
                <Row title="New group" icon={<I.plus size={16} />} disabled={!name.trim()} onPick={() => void make()} />
              </>
            )}
          </SubMenu>
          {!stays && <Row title="Add a project" note="A folder, which takes this session" icon={<I.folderPlus size={16} />} disabled={Boolean(why)} onPick={() => void add()} />}
        </>
      )}
    </SubMenu>
  );
}
