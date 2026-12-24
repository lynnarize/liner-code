/*
  Deleting a session, asked the one way wherever it starts (board 5 topic 6, the owner's choice 2): the command menu's
  "Delete this session" and Settings › Archive's Delete both open this small dialog (system.tsx ConfirmDialog), as it
  can't be undone. Its title names the session, its line says what goes and what stays, Keep it has the keyboard, and a
  session not yet archived is offered Archive instead at the foot's left. The words are settings/asks.ts deleteAsk, so
  plain Node can read them (engine/test/polish-b-settings.test.ts).
*/
import type { Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc } from "./engine";
import { deleteAsk } from "./settings/asks";
import { ConfirmDialog } from "./system";

/**
  The ask itself. `onGone` runs once the session is deleted or archived (the command menu steps off it). Either answer is
  sent as it is pressed, and the dialog fades out as it does for Escape, the scrim, the × and Keep it.
*/
export function DeleteSession({ thread, onClose, onGone }: { thread: Thread; onClose: () => void; onGone?: () => void }) {
  const said = deleteAsk(thread);
  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
  return (
    <ConfirmDialog
      title={said.title}
      description={said.description}
      instead={
        thread.archived
          ? undefined
          : {
              label: "Archive instead",
              onClick: (done) => {
                void rpc("thread.update", { id: thread.id, archived: true })
                  .then(() => onGone?.())
                  .catch(fail);
                done();
              },
            }
      }
      onClose={onClose}
      onConfirm={(done) => {
        void rpc("thread.remove", { id: thread.id })
          .then((r) => (onGone?.(), toast(thread.title ? `Deleted ${thread.title}` : "Deleted the session", r?.kept ? { description: `Its worktree is kept: ${r.kept}` } : undefined)))
          .catch(fail);
        done();
      }}
    />
  );
}
