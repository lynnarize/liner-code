/*
  What the person sees in their own chat with the Telegram bot: a message for each customer who waits, with buttons, and what became
  of it. The words are here, and what a button holds; telegram.ts sends them and acts on what comes back.

  A button holds the ask's own random name, the number of the words it was shown with and what it does, never a word of anybody's. The
  customer's words stand in a quote of their own, marked by where they begin and end rather than by signs in them, so nothing a
  customer writes can look like the reply or like the bot. All of the reply is there to read, or there is no Send.
*/
import { createHash } from "node:crypto";
import type { CustomerAsk } from "../../../contracts/src/index.ts";
import { TELEGRAM_TEXT_MAX } from "../../../contracts/src/index.ts";

export const PHONE = {
  hello: "Hi! I know you now. When a customer writes, I’ll show you the reply here first.",
  howTo: "I only send what you write as an answer to one of my messages about a customer. This went to nobody.",
  edit: "Write it the way you want it sent.",
  pressEdit: "To change that reply, press Edit under it. This went to nobody.",
  wordsOnly: "I can only send words from here. This went to nobody.",
  again: "They wrote again. Look at the new reply.",
  over: "That one is over.",
  more: "They wrote more than fits here. All of it is in Liner Code.",
  forget: "Don’t remember",
  tookBack: "They took back what they wrote.",
};

export type Act = "send" | "edit" | "mine" | "forget";
const ACTS: Record<string, Act> = { s: "send", e: "edit", m: "mine", f: "forget" };
const letter = (a: Act) => a[0];
export const buttonData = (key: string, v: number, act: Act) => `${key}:${v}:${letter(act)}`;
export function readButton(data: unknown): { key: string; v: number; act: Act } | undefined {
  const m = typeof data === "string" ? /^([\w-]{12}):(\d{1,7}):([semf])$/.exec(data) : null;
  return m ? { key: m[1], v: Number(m[2]), act: ACTS[m[3]] } : undefined;
}

const TOPICS: Partial<Record<NonNullable<CustomerAsk["topic"]>, string>> = { refund: "Refunds always come to you.", complaint: "Complaints always come to you.", discount: "Discounts always come to you.", person: "They ask whether you are a bot. That always comes to you." };
const some = (list: string[]) => (list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : (list[0] ?? "something"));
const a = (w: string) => (/^(?:a|an|some) /.test(w) ? w : `${/^[aeio]/i.test(w) ? "an" : "a"} ${w}`);
/** "a photo", "2 photos and a voice message". */
const sent = (media: readonly string[], one = a) => [...new Set(media)].map((m) => ((n) => (n > 1 ? `${n} ${m}s` : one(m)))(media.filter((x) => x === m).length));

/** On an ask that follows one whose end nobody knows, here and on its card. */
export const MAY_HAVE = "The answer you sent before this may have reached them: Telegram didn’t say.";
/** On the bot's Telegram page, when its messages to the owner don't get there. */
export const phoneOff = (blocked: boolean, username: string) => `${blocked ? "You blocked the bot in Telegram" : "Telegram takes no messages to your chat with it"}, so nothing shows on your phone. Open @${username} there and press Start.`;

/** What the third button does: at the bot itself the person has no chat with the customer to answer in. */
const away = (x: Pick<CustomerAsk, "way">) => (x.way === "bot" ? "Don’t answer" : "I’ll answer");
/** Why it came to the person, in a line, where that isn't plain from the rest. */
function whyLine(x: CustomerAsk): string {
  if (x.held === "paused") return "I’m paused, so I wrote no reply.";
  if (x.held === "off") return "";
  if (x.odd?.length) return `Not in its knowledge: ${x.odd.join(", ")}. Check it before you send.`;
  if (x.why === "topic") return x.topic === "more" ? `You always want to be asked about this${x.more ? `: ${x.more}` : ""}.` : (TOPICS[x.topic ?? "plain"] ?? "");
  if (x.why === "media") {
    const what = `They sent ${some(sent(x.media ?? []))}`;
    const it = (x.media?.length ?? 0) > 1 ? "them" : "it";
    return !x.passedOn ? `${what}, which I can’t see.` : x.passedOn === true ? `${what}: look above. I can’t see ${it}.` : `${what}: the newest ${x.passedOn} ${x.passedOn > 1 ? "are" : "is"} above. I can’t see them.`;
  }
  if (x.why === "unsure") return "Check this one before you send.";
  if (x.why === "yours") return "You were writing there a moment ago.";
  if (x.why === "unknown") return x.draft ? "I’m not sure about this one." : "I don’t know this one.";
  if (x.why === "many") return "They wrote a lot today, so I wrote no reply.";
  if (x.note) return x.note;
  if (x.why === "limit") return "I’ve used up what I may use for now, so I wrote no reply.";
  if (x.why === "failed") return "I couldn’t write a reply.";
  return "";
}

/** What became of it; undefined while it waits. */
export function outcome(x: CustomerAsk): string | undefined {
  const n = x.name;
  if (x.tookBack && x.state === "waiting") return PHONE.tookBack;
  if (x.state === "sent" && x.trouble) return `Sent to ${n}. ${x.trouble}`;
  if (x.state === "sent") return x.kept ? `Sent to ${n}, and I’ll remember it` : `Sent to ${n}`;
  if (x.state === "mine") return x.way === "bot" ? "Not answered" : `${n} is yours`;
  if (x.state === "answered") return `You answered ${n} yourself`;
  if (x.state === "replaced") return PHONE.again;
  if (x.state === "late") return `Over 24 hours have passed, so Telegram takes no reply to ${n} here any more.`;
  if (x.state === "unsure") return x.way === "bot" ? `Telegram didn’t say whether this reached ${n}. If you send it again, in Liner Code, they may get it twice.` : `Telegram didn’t say whether this reached ${n}. Look in your chat with them.`;
  return undefined;
}

type Entity = { type: "bold" | "italic" | "blockquote"; offset: number; length: number };
export type PhoneView = { text: string; entities: Entity[]; reply_markup?: Record<string, unknown> };
/** Whether the phone shows less of what they wrote than there is: an answer from there is kept for nobody else then, as it may be to what isn't shown. */
export const isBrief = (x: { cut?: true; brief?: unknown }) => Boolean(x.cut || x.brief);

/** One ask as its message on the phone. `brief`: what of the customer's words stands there, where all of the card's don't fit. `near`: until when Telegram takes a reply, once that is soon. */
export function phoneView(x: CustomerAsk & { key: string; cut?: true; brief?: { said: string }; near?: string; doubt?: true }): PhoneView {
  const entities: Entity[] = [];
  let text = "";
  const put = (s: string, type?: Entity["type"], gap = "\n\n") => {
    if (!s) return;
    if (text) text += gap;
    // Telegram counts as JavaScript does, in UTF-16 units.
    if (type) entities.push({ type, offset: text.length, length: s.length });
    text += s;
  };
  put(x.name, "bold");
  put((x.brief?.said ?? x.said) || (x.media?.length ? `(${sent(x.media, (m) => m).join(", ")})` : ""), "blockquote", "\n");
  const end = outcome(x);
  const reply = x.sent?.text ?? x.draft;
  const why = whyLine(x);
  const ask = `What should I tell ${x.name}?`;
  // The question an answer from here is kept under stands with it: the person's yes is to what they read.
  const keeps = !reply && x.question && !isBrief(x) ? `I’ll remember your answer for: “${x.question}”` : "";
  const last = end ?? [x.trouble ? `It didn’t go. ${x.trouble}` : "", x.doubt ? MAY_HAVE : "", isBrief(x) ? PHONE.more : "", reply ? why : [why, ask].filter(Boolean).join(" "), keeps, x.near ? `Telegram takes a reply until ${x.near}.` : ""].filter(Boolean).join("\n");
  const room = TELEGRAM_TEXT_MAX - text.length - last.length - 8;
  // The words that would be sent, whole: with no room for them there is no Send either, as nobody could have read them.
  const fits = !reply || reply.length <= room;
  if (reply) put(fits ? reply : end ? `${reply.slice(0, Math.max(0, room - 1))}…` : "The reply is too long to show here. Read it and send it in Liner Code.");
  put(last, reply ? "italic" : undefined);
  if (end) return { text, entities };
  const b = (t: string, act: Act) => ({ text: t, callback_data: buttonData(x.key, x.v, act) });
  const row = [...(reply ? [...(fits ? [b("Send", "send")] : []), b("Edit", "edit")] : []), b(away(x), "mine")];
  return { text, entities, reply_markup: { inline_keyboard: [row], ...(reply ? {} : { force_reply: true }) } };
}
/** A print of a view, to tell whether the message there says this already. */
export const printOf = (v: PhoneView) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);

/** The line in the box on the phone while it asks for words: 1 to 64 characters. */
export const placeholder = (name: string) => [...`Your reply to ${name}`].slice(0, 60).join("");
