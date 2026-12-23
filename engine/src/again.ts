/*
  What a session is told as it goes on after a turn that failed before it did anything (its tool was signed out, the line was
  gone): the message that failed, once more. "Continue where you left off" says nothing to a tool that never heard the message.
  A turn that had begun its work goes on with CONTINUE, as after a limit.
*/
import type { Item } from "../../contracts/src/index.ts";

type User = Extract<Item, { kind: "user" }>;

/** Whether turn `turn` had said or done something, so it goes on rather than being told its message again. */
export const begun = (items: readonly Item[], turn: number) => items.some((x) => x.turn === turn && ((x.kind === "text" && Boolean(x.text.trim())) || x.kind === "tool"));

/**
  The message to send again after turn `turn`, or null when the turn had begun its work or no message is there. A turn that was
  itself a message sent again shows none (it is in the chat once), so the one before it that got nowhere is asked too.
*/
export function sendAgain(items: readonly Item[], turn: number): User | null {
  for (let n = turn; n > 0; n--) {
    if (begun(items, n)) return null;
    // A steer was said into a turn that was already at work; the message that began the turn is the one before it.
    const said = items.find((x): x is User => x.kind === "user" && x.turn === n && !x.steer);
    if (said) return said.text.trim() || said.files?.length ? said : null;
    // One a bot woke for has no message, and what came before it was heard.
    if (items.some((x) => x.kind === "turn" && x.turn === n && (x.wake || x.status !== "error"))) return null;
  }
  return null;
}

/** What was said into turn `turn` while it ran: a turn given again is told it too, or it would be lost. */
export const steersOf = (items: readonly Item[], turn: number) => items.filter((x): x is User => x.kind === "user" && x.turn === turn && Boolean(x.steer));
