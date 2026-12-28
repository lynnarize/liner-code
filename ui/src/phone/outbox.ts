/*
  What the person wrote on the phone and isn't in the chat yet. It shows at once, and stays until the chat has it under the id the phone
  gave it (PhoneItem.sent). A message goes by itself only when it surely never arrived: it was never tried, or it was turned away before
  it was read. One whose answer was lost may have arrived: it is looked for in the chat first, and where it isn't, it says it didn't go and
  waits for a press. Kept for this tab alone (sessionStorage), so a page that loads again loses none of it.
  No React here, so plain Node can test it (engine/test/phone-page-rules.test.ts).
*/
import type { PhoneItem } from "../../../contracts/src/phone.ts";

/**
  `waits`: never arrived, and goes by itself once there is a way. `going`: on its way now. `there`: taken, and the chat will show it.
  `lost`: no answer came, so nobody knows yet. `no`: it didn't go, with why when that is known; only a press sends it again.
*/
export type Out = { id: string; bot: string; text: string; at: number; is: "waits" | "going" | "there" | "lost" | "no"; why?: string; /** The open question that was on the screen as it was written. It is never put in or changed later: a card that came since was not what these words are about. */ card?: string };
/** What came of one try. `clean`: turned away unread, or there was no way to begin with. `lost`: it went and no answer came. */
export type Came = { is: "ok" } | { is: "no"; why?: string } | { is: "clean" } | { is: "lost" };

export const OUT_KEY = "lc-phone:out";
/** The most kept, the oldest going first. */
export const OUT_MAX = 50;

export const put = (outs: readonly Out[], o: Out): Out[] => [...outs.filter((x) => x.id !== o.id), o].slice(-OUT_MAX);
const change = (outs: readonly Out[], id: string, to: (o: Out) => Out): Out[] => outs.map((o) => (o.id === id ? to(o) : o));
const as = (o: Out, is: Out["is"], why?: string): Out => ({ id: o.id, bot: o.bot, text: o.text, at: o.at, is, ...(why ? { why } : {}), ...(o.card ? { card: o.card } : {}) });

export const going = (outs: readonly Out[], id: string) => change(outs, id, (o) => as(o, "going"));
/** After a try. An answer for one the chat has shown meanwhile changes nothing: it isn't here any more. */
export const after = (outs: readonly Out[], id: string, came: Came) => change(outs, id, (o) => as(o, came.is === "ok" ? "there" : came.is === "clean" ? "waits" : came.is === "lost" ? "lost" : "no", came.is === "no" ? came.why : undefined));
/** The person presses Send again. */
export const again = (outs: readonly Out[], id: string) => change(outs, id, (o) => (o.is === "no" ? as(o, "waits") : o));
export const drop = (outs: readonly Out[], id: string) => outs.filter((o) => o.id !== id);

/** The phone's own ids of what an item holds: a message of the person's, others that went as one with it, or the words that answered a question. */
export const sentIn = (i: PhoneItem): string[] => (i.kind === "me" ? [...(i.sent ? [i.sent] : []), ...(i.also ?? [])] : i.kind === "ask" && i.sent ? [i.sent] : []);
/** Those the chat of `bot` has are done here, however they stood; and one that was taken so long ago that the chat begins after it. */
export function arrived(outs: readonly Out[], bot: string, items: readonly PhoneItem[]): readonly Out[] {
  const has = new Set(items.flatMap(sentIn));
  const over = (o: Out) => has.has(o.id) || (o.bot === bot && o.is === "there" && Boolean(items.length) && items[0].at > o.at);
  return outs.some(over) ? outs.filter((o) => !over(o)) : outs;
}
/** A chat was read anew, to its end: what was lost and isn't in it didn't go. Only those that were lost before the reading began (`since`). */
export const looked = (outs: readonly Out[], bot: string, lostBefore: ReadonlySet<string>): Out[] => outs.map((o) => (o.bot === bot && o.is === "lost" && lostBefore.has(o.id) ? as(o, "no") : o));

/**
  The next one to send by itself, if any: one at a time for each bot, in the order they were written, so two never change places. One that
  didn't go stops none behind it: the person sees it and goes on.
*/
export function next(outs: readonly Out[]): Out | undefined {
  const busy = new Set(outs.filter((o) => o.is === "going").map((o) => o.bot));
  return outs.find((o) => o.is === "waits" && !busy.has(o.bot));
}

/** As kept for this tab. What was on its way as the page went is lost until the chat says otherwise. What was taken stays taken: it can wait there for the bot's turn to end, in no chat yet. */
export function readOuts(raw: string | null): Out[] {
  try {
    const all = JSON.parse(raw ?? "[]") as unknown;
    if (!Array.isArray(all)) return [];
    return all
      .filter((o): o is Out => Boolean(o) && typeof o === "object" && [o.id, o.bot, o.text].every((x: unknown) => typeof x === "string" && x) && typeof o.at === "number" && ["waits", "going", "there", "lost", "no"].includes(o.is))
      .slice(-OUT_MAX)
      .map((o) => ({ ...o, card: typeof o.card === "string" && o.card ? o.card : undefined }))
      .map((o) => as(o, o.is === "going" ? "lost" : o.is, typeof o.why === "string" ? o.why : undefined));
  } catch {
    return [];
  }
}
