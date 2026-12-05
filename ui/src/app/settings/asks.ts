/*
  What Settings' confirms say. Worktrees' Clean up is two presses in place (confirm.ts holds when a press asks and when it
  acts) and names what it takes on its second press. What can't be undone asks in the small dialog (system.tsx
  ConfirmDialog, the owner's choice 2): a project's Remove, which deletes its sessions, and a session's Delete
  (DeleteSession.tsx), each naming what goes. No React here, so plain Node can test it (engine/test/polish-settings.test.ts,
  engine/test/polish-b-settings.test.ts).
*/

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What a project's Remove takes: every session in it, archived ones too (a side chat goes with its session). */
export const sessionsGoing = (threads: readonly { projectId?: string | null; sideOf?: string }[], projectId: string) => threads.filter((t) => t.projectId === projectId && !t.sideOf).length;

/** The engine deletes a removed project's sessions (api.ts project.remove), so the note says so, not that it only forgets it. */
export const REMOVE_NOTE = "Removing a project deletes its sessions here, with their history and the worktrees Liner made. Its folder stays.";

/** Remove's words: "Remove", and once pressed, the sessions it deletes ("Delete 18 sessions and remove"), or "Remove" again when it has none. */
export const removeLabel = (armed: boolean, sessions: number) => (armed && sessions ? `Delete ${count(sessions, "session")} and remove` : "Remove");

/** Remove's ask, in the small dialog: the project in the question, then how many sessions go with it and that the folder stays. */
export const removeAsk = (name: string, sessions: number) => ({
  title: `Remove “${name}”?`,
  description: sessions ? `Its ${count(sessions, "session")} ${sessions === 1 ? "is" : "are"} deleted here, with their history and the worktrees Liner made. Its folder stays.` : "It has no sessions here. Its folder stays.",
});

/** A session's Delete, in the small dialog: its title in the question, and what goes and what stays under it. */
export const deleteAsk = (t: { title?: string; worktree?: unknown }) => ({
  title: `Delete “${t.title || "New session"}”?`,
  description: t.worktree ? "Its timeline goes for good. Its worktree is kept if it has changes." : "Its timeline goes for good; your files stay.",
});

/** The toast once it's done: what went, and that the folder stayed. */
export const removedToast = (name: string, sessions: number) => ({ title: `Removed ${name}`, description: sessions ? `${count(sessions, "session")} deleted with it. Its folder stays.` : "Its folder stays." });

/** Clean up's words: "Clean up", and once pressed and counted, the worktrees it removes ("Remove 3 worktrees"). */
export const cleanLabel = (armed: number | null) => (armed ? `Remove ${count(armed, "worktree")}` : "Clean up");
