/*
  What the person sees in their own chat with the Telegram bot: a message for each customer who waits, with buttons, and what became
  of it. The words are here, and what a button holds; telegram.ts sends them and acts on what comes back.

  A button holds the ask's own random name, the number of the words it was shown with and what it does, never a word of anybody's. The
  customer's words stand in a quote of their own, marked by where they begin and end rather than by signs in them, so nothing a
  customer writes can look like the reply or like the bot. All of the reply is there to read, or there is no Send.

  No window stands between these words and their reader, so they go out in the language of Settings › General (`language`, English when
  it isn't said): each as a whole sentence, looked up with its gaps open (say.ts sayIn), so a customer's name stays theirs. What the
  engine keeps in English and shows here as well, why a send didn't go say, is said by say().
*/
import { createHash } from "node:crypto";
import type { CustomerAsk, Language } from "../../../contracts/src/index.ts";
import { languageOf, TELEGRAM_TEXT_MAX } from "../../../contracts/src/index.ts";
import { timeWords } from "../../../contracts/src/saying.ts";
import { say, sayIn } from "../say.ts";

/** The words of this file in a language. */
const wordsFor = (language: Language | undefined) => sayIn(language, "engine/src/telegram/phone.ts");
type Words = ReturnType<typeof wordsFor>;

export const PHONE = {
  hello: "Hi! I know you now. When a customer writes, I’ll show you the reply here first.",
  howTo: "I only send what you write as an answer to one of my messages about a customer. This went to nobody.",
  edit: "Write it the way you want it sent.",
  pressEdit: "To change that reply, press Edit under it. This went to nobody.",
  wordsOnly: "I can only send words from here. This went to nobody.",
  again: "They wrote again. Look at the new reply.",
  over: "That one is over.",
  more: "They wrote more than fits here. All of it is in Liner Code.",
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

/** The button under an answer that was kept for every customer, and what its message says once it was pressed. */
export const forgetButton = (language?: Language) => wordsFor(language)`Don’t remember`;
export const forgotten = (name: string, language?: Language) => wordsFor(language)`✓ Sent to ${name}. I won’t remember it.`;

const TOPICS: Partial<Record<NonNullable<CustomerAsk["topic"]>, string>> = { refund: "Refunds always come to you.", complaint: "Complaints always come to you.", discount: "Discounts always come to you.", person: "They ask whether you are a bot. That always comes to you." };
/**
  What a customer can send that isn't words, by the word telegram.ts keeps it under (MEDIA), in a language with no "a" and no plural of its own.
  English writes its own round the same words.
*/
export const THINGS: Record<string, (t: Words) => string> = {
  photo: (t) => t`photo`,
  GIF: (t) => t`GIF`,
  video: (t) => t`video`,
  "video message": (t) => t`video message`,
  "voice message": (t) => t`voice message`,
  "audio file": (t) => t`audio file`,
  file: (t) => t`file`,
  sticker: (t) => t`sticker`,
  contact: (t) => t`contact`,
  location: (t) => t`location`,
  poll: (t) => t`poll`,
  story: (t) => t`story`,
  game: (t) => t`game`,
  checklist: (t) => t`checklist`,
  gift: (t) => t`gift`,
  invoice: (t) => t`invoice`,
  message: (t) => t`message`,
  "message it can't read": (t) => t`message it can't read`,
  "message with no words in it": (t) => t`message with no words in it`,
};
/** More than one of those whose English isn't made with an "s" at the end. */
const MANY: Record<string, string> = { "message it can't read": "messages it can't read", "message with no words in it": "messages with no words in them" };
const inEnglish = (language: Language | undefined) => languageOf(language) === "en";
const a = (w: string, language: Language | undefined) => (!inEnglish(language) ? (THINGS[w]?.(wordsFor(language)) ?? w) : /^(?:a|an|some) /.test(w) ? w : `${/^[aeio]/i.test(w) ? "an" : "a"} ${w}`);
/** "a photo", "2 photos and a voice message"; with `bare`, as a list of what is there, "photo". In Indonesian one of a kind has its number too beside several of another: "2 foto dan 1 pesan suara". */
function sent(media: readonly string[], language: Language | undefined, bare = false): string[] {
  const kinds = [...new Set(media)].map((m) => [m, media.filter((x) => x === m).length] as const);
  if (inEnglish(language)) return kinds.map(([m, n]) => (n > 1 ? `${n} ${MANY[m] ?? `${m}s`}` : bare ? m : a(m, language)));
  return kinds.map(([m, n]) => (n > 1 || (!bare && kinds.some(([, k]) => k > 1)) ? `${n} ${a(m, language)}` : a(m, language)));
}
function some(list: string[], t: Words, language: Language | undefined): string {
  if (list.length < 2) return list[0] ?? t`something`;
  const [head, last] = [list.slice(0, -1).join(", "), list.at(-1)!];
  if (inEnglish(language)) return `${head} and ${last}`;
  return list.length > 2 ? `${head}, dan ${last}` : `${head} dan ${last}`;
}

/** On an ask that follows one whose end nobody knows, here and on its card. */
export const MAY_HAVE = "The answer you sent before this may have reached them: Telegram didn’t say.";
/** On the bot's Telegram page, when its messages to the owner don't get there. */
export const phoneOff = (blocked: boolean, username: string) => `${blocked ? "You blocked the bot in Telegram" : "Telegram takes no messages to your chat with it"}, so nothing shows on your phone. Open @${username} there and press Start.`;

/** What the third button does: at the bot itself the person has no chat with the customer to answer in. */
const away = (x: Pick<CustomerAsk, "way">, t: Words) => (x.way === "bot" ? t`Don’t answer` : t`I’ll answer`);
/** A value of Vault's that has no name there, as checks.ts and telegram.ts keep it among what isn't in the knowledge. */
const NAMELESS = "a value in Vault";
/** Why it came to the person, in a line, where that isn't plain from the rest. */
function whyLine(x: CustomerAsk, language: Language | undefined): string {
  const t = wordsFor(language);
  if (x.held === "paused") return t`I’m paused, so I wrote no reply.`;
  if (x.held === "off") return "";
  if (x.odd?.length) return t`Not in its knowledge: ${x.odd.map((o) => (o === NAMELESS ? t`a value in Vault` : o)).join(", ")}. Check it before you send.`;
  if (x.why === "topic") return x.topic === "more" ? (x.more ? t`You always want to be asked about this: ${x.more}.` : t`You always want to be asked about this.`) : say(TOPICS[x.topic ?? "plain"] ?? "", language);
  if (x.why === "media" && !x.media?.length) return t`They reply to ${a(x.about?.find((y) => !y.text)?.media ?? "message", language)} that I can’t see.`;
  if (x.why === "media") {
    const what = some(sent(x.media ?? [], language), t, language);
    if (!x.passedOn) return t`They sent ${what}, which I can’t see.`;
    if (x.passedOn === true) return (x.media?.length ?? 0) > 1 ? t`They sent ${what}: look above. I can’t see them.` : t`They sent ${what}: look above. I can’t see it.`;
    return x.passedOn > 1 ? t`They sent ${what}: the newest ${x.passedOn} are above. I can’t see them.` : t`They sent ${what}: the newest ${x.passedOn} is above. I can’t see them.`;
  }
  if (x.why === "unsure") return t`Check this one before you send.`;
  if (x.why === "yours") return t`You were writing there a moment ago.`;
  if (x.why === "unknown") return x.draft ? t`I’m not sure about this one.` : t`I don’t know this one.`;
  if (x.why === "many") return t`They send a lot of messages, so I wrote no reply for now.`;
  if (x.note) return say(x.note, language);
  if (x.why === "limit") return t`I’ve used up what I may use for now, so I wrote no reply.`;
  if (x.why === "failed") return t`I couldn’t write a reply.`;
  return "";
}

/** What became of it; undefined while it waits. */
export function outcome(x: CustomerAsk, language?: Language): string | undefined {
  const t = wordsFor(language);
  const n = x.name;
  if (x.tookBack && x.state === "waiting") return say(PHONE.tookBack, language);
  if (x.state === "sent" && x.trouble) return t`Sent to ${n}. ${say(x.trouble, language)}`;
  if (x.state === "sent") return x.kept ? t`Sent to ${n}, and I’ll remember it` : t`Sent to ${n}`;
  if (x.state === "mine") return x.way === "bot" ? t`Not answered` : t`${n} is yours`;
  if (x.state === "answered") return t`You answered ${n} yourself`;
  if (x.state === "replaced") return say(PHONE.again, language);
  if (x.state === "late") return t`Over 24 hours have passed, so Telegram takes no reply to ${n} here any more.`;
  if (x.state === "unsure") return x.way === "bot" ? t`Telegram didn’t say whether this reached ${n}. If you send it again, in Liner Code, they may get it twice.` : t`Telegram didn’t say whether this reached ${n}. Look in your chat with them.`;
  return undefined;
}

type Entity = { type: "bold" | "italic" | "blockquote"; offset: number; length: number };
export type PhoneView = { text: string; entities: Entity[]; reply_markup?: Record<string, unknown> };
/** Whether the phone shows less of what they wrote than there is: an answer from there is kept for nobody else then, as it may be to what isn't shown. */
export const isBrief = (x: { cut?: true; brief?: unknown }) => Boolean(x.cut || x.brief);

/** One ask as its message on the phone. `brief`: what of the customer's words stands there, where all of the card's don't fit. `near`: until when Telegram takes a reply, once that is soon. */
export function phoneView(x: CustomerAsk & { key: string; cut?: true; brief?: { said: string; about?: CustomerAsk["about"] }; near?: string; doubt?: true }, language?: Language): PhoneView {
  const t = wordsFor(language);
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
  // Within the quote, as it is a stranger's to choose what they reply to.
  const about = (x.tookBack ? [] : ((x.brief ? x.brief.about : x.about) ?? [])).map((y) => (y.text ? t`Replying to: ${y.text}` : t`Replying to ${a(y.media ?? "message", language)}`));
  put([...about, (x.brief?.said ?? x.said) || (x.media?.length ? `(${sent(x.media, language, true).join(", ")})` : "")].filter(Boolean).join("\n"), "blockquote", "\n");
  const end = outcome(x, language);
  const reply = x.sent?.text ?? x.draft;
  const why = whyLine(x, language);
  const ask = t`What should I tell ${x.name}?`;
  // The question an answer from here is kept under stands with it: the person's yes is to what they read.
  const keeps = !reply && x.question && !isBrief(x) ? t`I’ll remember your answer for: “${x.question}”` : "";
  const last = end ?? [x.trouble ? t`It didn’t go. ${say(x.trouble, language)}` : "", x.doubt ? say(MAY_HAVE, language) : "", isBrief(x) ? say(PHONE.more, language) : "", reply ? why : [why, ask].filter(Boolean).join(" "), keeps, x.near ? t`Telegram takes a reply until ${inEnglish(language) ? x.near : timeWords(x.near)}.` : ""].filter(Boolean).join("\n");
  const room = TELEGRAM_TEXT_MAX - text.length - last.length - 8;
  // The words that would be sent, whole: with no room for them there is no Send either, as nobody could have read them.
  const fits = !reply || reply.length <= room;
  if (reply) put(fits ? reply : end ? `${reply.slice(0, Math.max(0, room - 1))}…` : t`The reply is too long to show here. Read it and send it in Liner Code.`);
  put(last, reply ? "italic" : undefined);
  if (end) return { text, entities };
  const b = (words: string, act: Act) => ({ text: words, callback_data: buttonData(x.key, x.v, act) });
  const row = [...(reply ? [...(fits ? [b(t`Send`, "send")] : []), b(t`Edit`, "edit")] : []), b(away(x, t), "mine")];
  return { text, entities, reply_markup: { inline_keyboard: [row], ...(reply ? {} : { force_reply: true }) } };
}
/** A print of a view, to tell whether the message there says this already. */
export const printOf = (v: PhoneView) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);

/** The line in the box on the phone while it asks for words: 1 to 64 characters. */
export const placeholder = (name: string, language?: Language) => [...wordsFor(language)`Your reply to ${name}`].slice(0, 60).join("");
