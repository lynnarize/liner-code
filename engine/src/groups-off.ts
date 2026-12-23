/*
  Group chats switched off (contracts GROUPS_ON, read by Bots.groupsOn): the words every press answers with, and what may still go
  on by itself. Nothing of a group does: its chat and its seats start no turn, whoever asks (runtime.ts frozenWords), and its work
  goes in no line. What a group left behind is kept as it is, to come back when they are switched on again, but for its work that was
  going: that ends as the engine starts (bots.ts start), so nothing reads as working with nobody at it. The sessions of that work
  stay ordinary sessions of the person's: they can write there and land it.
*/
import type { BotTask, Item, Thread } from "../../contracts/src/index.ts";

/** What a press on a group answers, and a message to its chat. */
export const GROUPS_OFF = "Group chats are switched off for now. Your groups and what was said in them are kept, and the work they did is under Sessions, where you can still land it.";
/** What a group's work that was going as they were switched off says of its end. */
export const OFF_ENDED = "Group chats were switched off before this work ended. What it did so far is in its session.";

/**
  Whether a session of a group's work stays still with groups off, rather than carry on by itself after a restart or a usage reset:
  while its work hasn't ended, and after that unless the last words in it were the person's own, which make it theirs.
*/
export function offHolds(t: Pick<Thread, "work">, task: Pick<BotTask, "state"> | undefined, items: Item[]): boolean {
  if (!t.work?.groupId) return false;
  if (task && (task.state === "line" || task.state === "working")) return true;
  const last = items.findLast((x) => x.kind === "user");
  return last?.kind !== "user" || last.from !== undefined;
}
