/*
  A chat as the phone holds it: the newest page the door gave, older ones put before it as the person scrolls up, and what the door says
  of each item as it changes, by its id. And what is drawn of it, in order: day lines, the items, what the person wrote and isn't there
  yet, and that the bot is at work. No React and no words here, so plain Node can test it (engine/test/phone-page-rules.test.ts).
*/
import type { PhoneBot, PhoneChat, PhoneItem } from "../../../contracts/src/phone.ts";
import { sentIn, type Out } from "./outbox.ts";

export type Chat = { items: readonly PhoneItem[]; more: boolean; /** The door said something was missed: what is here is drawn until it was read again. */ stale?: true };

/** A message that waits there for the bot's turn to end. As the bot reads it, it goes and comes back under an id of its own. */
export const waitsThere = (id: string) => id.startsWith("q_");
/**
  An item that is new, or that changed: in the place it has, else by when it was said, which is nearly always at the end. `more`: there are
  older ones than those here, so one that is older than all of them is a change of something never read, and is left.
*/
export function withItem(all: readonly PhoneItem[], it: PhoneItem, more = false): readonly PhoneItem[] {
  const at = all.findIndex((x) => x.id === it.id);
  if (at >= 0) return all.map((x, i) => (i === at ? it : x));
  if (more && all.length && it.at < all[0].at) return all;
  // What waited there and was read now takes the place of what it was, in one step.
  const sent = new Set(sentIn(it));
  const items = sent.size && !waitsThere(it.id) ? all.filter((x) => !(waitsThere(x.id) && sentIn(x).some((s) => sent.has(s)))) : all;
  let to = items.length;
  while (to > 0 && items[to - 1].at > it.at) to--;
  return [...items.slice(0, to), it, ...items.slice(to)];
}
export const without = (items: readonly PhoneItem[], id: string): readonly PhoneItem[] => (items.some((x) => x.id === id) ? items.filter((x) => x.id !== id) : items);

/** Older ones before those that are here. */
export function withOlder(chat: Chat, page: Pick<PhoneChat, "items" | "more">): Chat {
  const has = new Set(chat.items.map((x) => x.id));
  const older = page.items.filter((x) => !has.has(x.id));
  // A page that brings nothing new would be asked for again for ever.
  return { ...chat, items: [...older, ...chat.items], more: page.more && older.length > 0 };
}

/**
  The newest page, read again. What was loaded of older days stays when the page reaches back to it, so nothing moves under the
  person's thumb; where it doesn't, something between is missing and only the page is kept. `heard`: what the door said while the page was
  on its way, which is newer than the page: null for one that went.
*/
export function withNewest(chat: Chat | undefined, page: Pick<PhoneChat, "items" | "more">, heard: ReadonlyMap<string, PhoneItem | null> = new Map()): Chat {
  const first = page.items[0];
  const from = chat && first ? chat.items.findIndex((x) => x.id === first.id) : -1;
  let items: readonly PhoneItem[] = chat && from > 0 ? [...chat.items.slice(0, from), ...page.items] : page.items;
  const more = chat && from >= 0 ? chat.more : page.more;
  for (const [id, it] of heard) items = it ? withItem(items, it, more) : without(items, id);
  return { items, more };
}

/** The question words in the message box would answer: the newest one that is open, where it asks one thing. One with more pages is answered on its card alone. */
export function oneQuestion(items: readonly PhoneItem[]): string | undefined {
  const it = items.findLast((x) => x.kind === "ask" && x.open);
  return it?.kind === "ask" && it.questions.length === 1 ? it.id : undefined;
}
/**
  Which question what is typed is about, settled with its first letter and never later. `before` and `now` are the box's words, `card` what
  it was about until now, `sight` the question on the screen now. Emptied, it begins anew.
*/
export const aboutCard = (before: string, now: string, card: string | undefined, sight: string | undefined) => (!now.trim() ? undefined : before.trim() ? card : sight);

/* ---------- What is drawn ---------- */

/** Nothing said for this long, and the next thing says when it came. */
export const QUIET_MS = 3_600_000;
export type Row = { is: "when"; key: string; at: number } | { is: "item"; key: string; item: PhoneItem } | { is: "out"; key: string; out: Out } | { is: "works"; key: string };

const dayOf = (at: number) => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

export function rowsOf(items: readonly PhoneItem[], outs: readonly Out[], now: PhoneBot["now"] | undefined): Row[] {
  const rows: Row[] = [];
  let was: number | undefined;
  const when = (at: number, id: string) => {
    if (was === undefined || dayOf(at) !== dayOf(was) || at - was >= QUIET_MS) rows.push({ is: "when", key: `${id}/when`, at });
    was = at;
  };
  for (const item of items) {
    if (item.kind === "bot" && !item.text.trim()) continue;
    when(item.at, item.id);
    // One key from the moment it is sent to when the chat has it, so the bubble stays the one that was there.
    rows.push({ is: "item", key: item.kind === "me" && item.sent ? item.sent : item.id, item });
  }
  for (const out of outs) {
    when(out.at, out.id);
    rows.push({ is: "out", key: out.id, out });
  }
  // Where its next words will stand, until they do.
  const last = items.at(-1);
  if (now === "working" && !(last?.kind === "bot" && last.writing && last.text.trim())) rows.push({ is: "works", key: "works" });
  return rows;
}

/** The list: who said something last is first, and those that live on the Mac are under the rest, in the door's own order. */
export function listed(bots: readonly PhoneBot[]): PhoneBot[] {
  const here = bots.filter((b) => b.now !== "away");
  return [...here.map((b, i) => [b, i] as const).sort(([a, i], [b, j]) => (b.at ?? 0) - (a.at ?? 0) || i - j).map(([b]) => b), ...bots.filter((b) => b.now === "away")];
}
