/*
  What Settings' two-press confirms say (confirm.ts holds when a press asks and when it acts): Projects' Remove and
  Worktrees' Clean up. Each names what it takes on its second press, so the press that acts has said so first. No React
  here, so plain Node can test it (engine/test/polish-settings.test.ts).
*/

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What a project's Remove takes: every session in it, archived ones too (a side chat goes with its session). */
export const sessionsGoing = (threads: readonly { projectId?: string | null; sideOf?: string }[], projectId: string) => threads.filter((t) => t.projectId === projectId && !t.sideOf).length;

/** The engine deletes a removed project's sessions (api.ts project.remove), so the note says so, not that it only forgets it. */
export const REMOVE_NOTE = "Removing a project deletes its sessions here, with their history and the worktrees Liner made. Its folder stays.";

/** Remove's words: "Remove", and once pressed, the sessions it deletes ("Delete 18 sessions and remove"), or "Remove" again when it has none. */
export const removeLabel = (armed: boolean, sessions: number) => (armed && sessions ? `Delete ${count(sessions, "session")} and remove` : "Remove");

/** The toast once it's done: what went, and that the folder stayed. */
export const removedToast = (name: string, sessions: number) => ({ title: `Removed ${name}`, description: sessions ? `${count(sessions, "session")} deleted with it. Its folder stays.` : "Its folder stays." });

/** Clean up's words: "Clean up", and once pressed and counted, the worktrees it removes ("Remove 3 worktrees"). */
export const cleanLabel = (armed: number | null) => (armed ? `Remove ${count(armed, "worktree")}` : "Clean up");
