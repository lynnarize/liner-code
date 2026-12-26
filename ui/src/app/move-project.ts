/*
  Move to project, in a session's menu in the sidebar and Move to… in its page's ··· menu: which projects a session can move to, and
  whether it can move at all, in the engine's own rules (api.ts thread.move), so the menu offers only what will work. No
  React and no alias imports, so plain Node can test it (engine/test/move-and-relocate.test.ts).
*/
import type { Project, Thread } from "../../../contracts/src/index.ts";
import { isOwnProject } from "../../../contracts/src/bots.ts";

/**
  Why a session can't move now, in words for the row's note, or null when it can. A side chat goes with its session; a mirror
  is its computer's; a Security session, a team and a design kept in its project's folder stay with their project. One that
  works can move once it has stopped.
*/
export function cantMove(t: Thread, busy: boolean): string | null {
  if (t.sideOf || t.remote || t.security || t.swarm || (t.design && !t.worktree)) return "It stays with this project";
  if (busy) return "Stop it first";
  return null;
}

/**
  The projects a session can move to, by name: every one of the Code face's but its own, never a design on its own, the
  folders Liner Security's Demo made, or another computer's, known here by the mirrored sessions in it (the engine refuses
  one with none yet as well).
*/
export function moveTargets(t: Pick<Thread, "projectId">, projects: Project[], threads: Pick<Thread, "projectId" | "remote">[] = []): Project[] {
  const theirs = new Set(threads.flatMap((x) => (x.remote ? [x.projectId] : [])));
  return projects.filter((p) => p.id !== t.projectId && isOwnProject(p) && !theirs.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
}
