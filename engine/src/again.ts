/*
  What a session is told as it goes on after a turn that failed before it did anything (its tool was signed out, the line was
  gone): the message that failed, once more. "Continue where you left off" says nothing to a tool that never heard the message.
  A turn that had begun its work goes on with CONTINUE, as after a limit.
*/
import type { Item } from "../../contracts/src/index.ts";

type User = Extract<Item, { kind: "user" }>;

/**
  Whether turn `turn` had said or done something, so it goes on rather than being told its message again. What it did in the person's
  apps, the bots it made or asked about, and what it asked them, count without the step it came by: told whole again, it would send or ask it a second time.
*/
export const begun = (items: readonly Item[], turn: number) => items.some((x) => x.turn === turn && ((x.kind === "text" && Boolean(x.text.trim())) || x.kind === "tool" || x.kind === "question" || x.kind === "appuse" || x.kind === "appask" || x.kind === "deskuse" || x.kind === "deskask" || x.kind === "botmake"));

/** Whether turn `turn` failed, or Liner Code itself stopped in it (its mark was left at work, so it has no length: store.ts timeline), before it said or did anything. Not one the person or Liner Code ended. */
export const gotNowhere = (items: readonly Item[], turn: number) => items.some((x) => x.kind === "turn" && x.turn === turn && (x.status === "error" || (x.status === "stopped" && x.seconds === undefined))) && !begun(items, turn);
/** The same of a turn Liner Code ended itself too (Pause all, one that got stuck), as something has it go on: only the person's own Stop says that its message is done with. */
export const cutNowhere = (items: readonly Item[], turn: number) => items.some((x) => x.kind === "turn" && x.turn === turn && (x.status === "error" || x.status === "stopped")) && !begun(items, turn) && !items.some((x) => x.kind === "notice" && x.turn === turn && x.text === "You stopped this turn.");

/**
  The message to send again after turn `turn`, or null when the turn had begun its work or no message is there. A turn that was
  itself a message sent again shows none (it is in the chat once), so the one before it that got nowhere is asked too.
*/
export function sendAgain(items: readonly Item[], turn: number): User | null {
  for (let n = turn; n > 0; n--) {
    if (begun(items, n)) return null;
    // A steer was said into a turn that was already at work; the message that began the turn is the one before it.
    const said = items.find((x): x is User => x.kind === "user" && x.turn === n && !x.steer);
    if (said) return (n === turn || cutNowhere(items, n)) && (said.text.trim() || said.files?.length) ? said : null;
    // One a bot woke for has no message, and what came before it was heard. One Liner Code stopped in may be the message before it, sent again as an earlier stop like it had cut that.
    if (items.some((x) => x.kind === "turn" && x.turn === n && (x.wake || !cutNowhere(items, n)))) return null;
  }
  return null;
}

/** What was said into turn `turn` while it ran, and into those since `from` that were the same message: a turn given again is told it too, or it would be lost. */
export const steersOf = (items: readonly Item[], turn: number, from = turn) => items.filter((x): x is User => x.kind === "user" && x.turn >= from && x.turn <= turn && Boolean(x.steer));

/** What Liner Code told a bot beside the turns right before turn `turn` that got nowhere (the person's answer on a card of its): each of those is told once, so it is told with this turn. The newest that has any has those before it. */
export function leftNotes(items: readonly Item[], turn: number, freshAfter = -1): string | undefined {
  for (let n = turn - 1; n > Math.max(0, freshAfter) && cutNowhere(items, n); n--) {
    const mark = items.find((x) => x.kind === "turn" && x.turn === n);
    if (mark?.kind === "turn" && mark.notes) return mark.notes;
  }
  return undefined;
}

/**
  What the person said into the turns right before turn `turn` that no message of theirs began (a routine's run, a hello, what came
  back from work) and that got nowhere. What such a turn was for is given again by what woke the bot, or never; their words only here.
  `again`: the turn is a message sent again, so it is those before that message's own turn.
*/
export function leftUnheard(items: readonly Item[], turn: number, freshAfter = -1, again = false): User[] {
  const nowhere = (n: number) => n > Math.max(0, freshAfter) && cutNowhere(items, n);
  const own = (n: number) => items.some((x) => x.kind === "user" && x.turn === n && !x.steer && !x.from);
  let to = turn;
  while (again && nowhere(to - 1) && !own(to)) to--;
  let from = to;
  while (nowhere(from - 1) && !own(from - 1)) from--;
  return from < to ? steersOf(items, to - 1, from) : [];
}

/**
  The person's own messages of the turns right before turn `turn` that Liner Code ended before anything was said or done, in an engine
  that is gone (each began before `since`), and that nothing carried on: Settings says cut work stays, or the person wrote again while all
  bots were paused. A tool that was still starting never had them, what knew so went with that engine, and the chat shows them. `again`:
  the turn is a message sent again, so it is those before that message's own turn.
*/
export function leftCut(items: readonly Item[], turn: number, since: number, freshAfter = -1, again = false): User[] {
  const said = (n: number) => items.some((x) => x.kind === "user" && x.turn === n && !x.from && !x.steer);
  let to = turn;
  if (again) do to--; while (to > 0 && !said(to));
  let from = to;
  // One with no message of its own may be such a message sent again: the one before it is it. What was said into any other is leftUnheard's.
  while (from - 1 > Math.max(0, freshAfter) && cutNowhere(items, from - 1) && items.some((x) => x.kind === "turn" && x.turn === from - 1 && x.status === "stopped" && x.at < since && (said(from - 1) || !x.wake))) from--;
  return from < to ? items.filter((x): x is User => x.kind === "user" && x.turn >= from && x.turn < to && !x.from && (!x.steer || said(x.turn))) : [];
}
