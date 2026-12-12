/*
  Move to project ›, in a session's ··· menu in the sidebar and in its title menu: the other projects, by name with their
  tiles, opening to the menu's side as Snooze until does. Picked, the session moves with its conversation, its side chats and
  where you put it (Pinned, Snoozed, Settled), and a toast says where, with Undo, which moves it back (api.ts thread.move).
*/
import type { Project, Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "./engine";
import { I } from "./icons";
import { ProjectTile } from "./SideCards";
import { Row, SubMenu } from "./ui";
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
    <SubMenu title="Move to project" icon={<I.folder size={size} />} label="Move to project" width={240}>
      {() => (
        <div className="lc-sb-menu">
          {targets.map((p) => (
            <Row key={p.id} title={p.name} icon={<ProjectTile id={p.id} name={p.name} />} onPick={() => (close(), void moveSession(t, p))} />
          ))}
        </div>
      )}
    </SubMenu>
  );
}
