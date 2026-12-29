/*
  Three things a bot's chat works out from all it holds, at every frame of a reply: where its time lines go, which of your messages are
  an answer its question's card shows already, and what a turn holds that came after it ended. Kept to a look or two at each item, since the chat never ends. No React and no words, so
  the tests run them (engine/test/bots-drawn-turns.test.ts).
*/
import type { Item } from "../../../../contracts/src/index.ts";
import { answersOf, questionRows } from "./page-words.ts";

/** Nothing said for this long, and the next message says when it came. */
export const QUIET_MS = 3_600_000;

/**
  Where a time line stands: over the first message, row or card of each day and again after a quiet hour, by its item, with when that was
  said. The words are made where the line is drawn (BotChat.tsx): worded here, every line of the chat was worded again at every frame.
  `lined`: whether an item can carry one. The bot's own words can't, but the talk was going on as it said them.
*/
export function dayLines(items: readonly Item[], lined: (it: Item) => boolean): Map<string, number> {
  const out = new Map<string, number>();
  // The day the last one was said on, from its first moment to the next day's.
  let day = { from: 0, till: 0 };
  let at = 0;
  for (const it of items) {
    if (!lined(it)) {
      if (it.kind === "text") at = it.at;
      continue;
    }
    const sameDay = it.at >= day.from && it.at < day.till;
    if (!sameDay || it.at - at >= QUIET_MS) out.set(it.id, it.at);
    if (!sameDay) {
      const d = new Date(it.at);
      day = { from: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), till: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() };
    }
    at = it.at;
  }
  return out;
}

/**
  A question answered while no turn waited comes back as your message "question\nanswer". Its card shows what you picked, so that message
  isn't drawn again (null); an answer in your own words is, as your bubble, and this is what it says. By the message's id.
*/
export function echoesOf(items: readonly Item[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  // Your messages by what they say, first said first: looked for once here, not through the whole chat for each question.
  let said: Map<string, Extract<Item, { kind: "user" }>[]> | undefined;
  for (const it of items) {
    if (it.kind !== "question") continue;
    const text = answersOf(it);
    if (text === undefined) continue;
    if (!said) {
      said = new Map();
      for (const x of items) if (x.kind === "user") said.has(x.text) ? said.get(x.text)!.push(x) : said.set(x.text, [x]);
    }
    const echo = said.get(text)?.find((x) => x.at >= it.at);
    if (!echo) continue;
    const own = questionRows(it).flatMap((r) => (r.said ? [r.said] : []));
    out.set(echo.id, it.questions.length === 1 && own.length ? own.join("\n") : null);
  }
  return out;
}

/**
  What stands at the foot of a turn and came after it ended, by id: a line of Liner's own is written into the bot's newest turn, however long
  that one is over (it lives on harbor now, it is back from its backup), and stands under how that turn ended. When it ended isn't always known
  (one cut by a crash or read back from a backup says no length): then such a line at the very foot counts, as nothing a turn does writes one.
*/
export function afterEnd(items: readonly Item[]): Set<string> {
  const end = items.findLast((x) => x.kind === "turn");
  const over = end?.kind === "turn" && end.seconds !== undefined ? end.at + end.seconds * 1000 : undefined;
  const out = new Set<string>();
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind !== "botline" || it.what !== "note" || (over !== undefined && it.at < over)) break;
    out.add(it.id);
  }
  return out;
}
