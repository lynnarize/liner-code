/*
  Deleting a bot, asked first in one dialog with one set of words, from its ··· menu in its chat (BotChat.tsx) and from its row in
  the Bots list (BotList.tsx).
*/
import type { Bot } from "@contracts";
import { GROUPS_ON } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { ConfirmDialog } from "../system";
import { leavesWords } from "./groups";
import { workingTask } from "./words";

export function DeleteBot({ bot, onClose }: { bot: Bot; onClose: () => void }) {
  const working = useEngine((s) => workingTask(bot, s.botTasks));
  const groups = useEngine((s) => s.botGroups);
  const bots = useEngine((s) => s.bots);
  return (
    <ConfirmDialog
      title={`Delete ${bot.name}?`}
      description={[`Its chat, job, memory, skills, files and routines go. The work it did stays under Sessions, with its name.${working ? ` ${working.title} stops where it is.` : ""}`, GROUPS_ON ? leavesWords(bot, groups, bots) : ""].filter(Boolean).join(" ")}
      confirm="Delete"
      // Closed at the press: a bot at work takes about a second to stop, and the dialog stood there all that time as if it hadn't heard.
      onConfirm={(done) => (done(), void rpc("bots.remove", { id: bot.id }).catch((e: unknown) => void toast.error(e instanceof Error ? e.message : String(e))))}
      onClose={onClose}
    />
  );
}
