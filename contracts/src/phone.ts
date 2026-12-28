/*
  The person's phone: their bots that are always on (always-on.ts), in the phone's own browser, with the chats as they are.

  The computer the bots live on answers the phone itself, through a door of its own (engine/src/phone/): never the engine's own calls, only
  the few below, for a phone the person added. What a phone gets of a chat is made for it there (PhoneItem): words, what waits for an
  answer, and lines about the rest. It can write to a bot, stop it, and answer; it can't change what a bot is or may do, open a session or
  a file, or see a key.

  A phone is added on the Mac by a picture it points its camera at: an address with a code after `#`, which no server between sees. The code
  works once, for ten minutes; what the phone then holds is a cookie of its own, kept there only as its hash, and taken back on the Mac.

  How a phone reaches that computer is `PhoneReach`: Instabox gives one of its computers a private https address; a server of the person's
  is reached through their Tailscale, or an address they forward to the door themselves. Liner Code has no server in between.
*/
import type { Language } from "./index.ts";
import type { BotFace } from "./bots.ts";

/** Where the door's calls are, and the address a phone opens. */
export const PHONE_PATH = "/p";
/** The port the door listens on there; the next free one when it is taken. */
export const PHONE_PORT = 7328;
export const PHONE_CODE_MS = 10 * 60_000;
/** Phones a computer keeps at most. */
export const PHONES_MAX = 10;
/** How many items of a chat a phone is given at once. */
export const PHONE_PAGE = 40;

export type PhoneReach = "instabox" | "tailscale" | "own";
/** One phone as the Mac lists it. */
export type Phone = { id: string; name: string; addedAt: number; seenAt?: number; /** It can't come in until it is shown a new picture: another phone was taken away, and Instabox's way in was made anew so that one is stopped at its gate (phones.state). It keeps its place, and this goes once it came in. */ again?: true };
/** What the door says of itself to the Mac (phone.state, on the server's engine). */
export type PhoneDoor = { open: boolean; port?: number; phones: Phone[]; /** What the Mac asks an address with, to know that this very door answers it (engine/src/phone/look.ts): new for each run of the engine there, and never shown. */ look?: string };
/** What Add a phone and the row in Where bots live read (phones.state, on the Mac). */
export type PhonesState = {
  serverId: string;
  name: string;
  reach?: PhoneReach;
  url?: string;
  phones: Phone[];
  /** Why no phone can be added now, in one sentence, with a page or a line that mends it. `old`: that computer's Liner Code is older than this. */
  problem?: { why: "away" | "old" | "tailscale" | "funnel" | "address" | "plan" | "other"; message: string; link?: string; command?: string };
  /** Phones that were still let in there as this computer was added to the list here, by name: nobody here had them, so they were taken away. Until the next one is added. */
  dropped?: string[];
};

export type PhonesRpc = {
  "phones.state": [{ serverId: string }, PhonesState];
  /** Opens the way in where it isn't yet, and makes a code: `link` is what the picture says. Pressed again it makes a new code, and the one before is over. */
  "phones.add": [{ serverId: string; reach?: PhoneReach; /** The person's own https address, for `own`. */ url?: string }, { link: string; until: number } | { problem: NonNullable<PhonesState["problem"]> }];
  "phones.remove": [{ serverId: string; id: string }, PhonesState];
  /** Closes the way in, and forgets every phone. */
  "phones.close": [{ serverId: string }, PhonesState];
};
/** The server's own half, through the Mac's tunnel alone. */
export type PhoneRpc = {
  "phone.state": [Record<string, never>, PhoneDoor];
  /** Listens, and answers to the public hosts said. `everywhere`: on every address of that computer rather than its own loopback, where what forwards to it needs that. */
  "phone.open": [{ hosts: string[]; everywhere?: boolean }, PhoneDoor];
  "phone.code": [Record<string, never>, { code: string; until: number }];
  "phone.remove": [{ id: string }, PhoneDoor];
  "phone.close": [Record<string, never>, PhoneDoor];
  /** The person's bots that don't live there, by name and face alone, so the phone's list says where they are; and the language of the Mac's app. */
  "phone.others": [{ bots: { id: string; name: string; face: BotFace }[]; language?: Language; /** What the Mac calls that computer. Unset: its own name for itself. */ computer?: string }, null];
  /** The way in on that computer itself, through its Tailscale. What is missing comes as one of a few words: the Mac has its own sentence, page and line for each, and shows none of that computer's. */
  "phone.tailscale": [{ on: boolean }, { url?: string; no?: PhoneNoTailscale }];
};
/** `missing`: it isn't installed there. `out`: not running or not signed in. `tailnet`: HTTPS and Funnel aren't turned on for the tailnet. `taken`: it serves something of the person's at that address. `operator`: only root may change what it serves. `failed`: anything else. */
export type PhoneNoTailscale = "missing" | "out" | "tailnet" | "taken" | "operator" | "failed";

/* ---------- What the phone and the door say to each other, all under PHONE_PATH ---------- */

/** One row of the phone's list. `away`: it lives on the person's Mac, and can't be written to from here. */
export type PhoneBot = { id: string; name: string; face: BotFace; main?: true; now: "idle" | "working" | "needs" | "paused" | "away"; /** The number of the turn that goes, while it works: a stop names it. */ turn?: number; /** The last thing said, on one line. */ last?: string; at?: number; unread?: true };
/**
  A piece of a chat as the phone draws it. `ask`: a question of the bot's, one page at a time; `customer`: a reply to a customer on Telegram,
  shown before it goes out; `app`: something it wants to do in an app of the person's; `other`: something only the Mac can answer.
*/
export type PhoneItem = { id: string; at: number } & (
  | { kind: "me"; text: string; files?: string[]; /** The id the phone gave it, so what it shows as on its way is known again. */ sent?: string; /** The ids of others that went as one message with it, as they waited for the same turn to end. */ also?: string[] }
  | { kind: "bot"; text: string; writing?: true }
  | { kind: "line"; text: string; warn?: true }
  | { kind: "ask"; open: boolean; questions: { header?: string; q: string; options: { label: string; note?: string }[]; several?: true }[]; answers?: string[]; /** The id the phone gave to the message that answered it: words sent while it asked one question are its answer, and no message of their own. */ sent?: string }
  | { kind: "customer"; open: boolean; key: string; v: number; from: string; said: string[]; reply?: string; note?: string; /** They write to the bot itself, where the person has no chat with them: left alone (`mine`), they get no answer at all. Unset: to the person's own account. */ way?: "bot" }
  | { kind: "app"; open: boolean; app: string; title: string; fields: { label: string; value: string; /** It says nothing of who gets it, what it says or what it costs, so it may stand behind a press; any other is always in sight. */ aside?: true; /** Who gets it by this field, each as they are written there and whole (AppField.to): what the phone says beside the button. An open ask that sends and names nobody in any field gets no yes on the phone, but for a `public` one. */ to?: string[] }[]; sends?: true; /** An open ask that posts for everybody to read (AppAskItem.public): the row with the button says that in place of who gets it. */ public?: true; /** The pictures or videos that go with such a post, each by its whole name. */ media?: string[]; /** What a yes does, so its button says that: "send", "delete", or anything else ("do"). */ verb?: "send" | "delete" | "do"; outcome?: string }
  | { kind: "other"; open: boolean; title: string }
);
export type PhoneState = { v: 1; seq: number; computer: string; language?: Language; bots: PhoneBot[] };
export type PhoneChat = { bot: PhoneBot; items: PhoneItem[]; /** There are older ones (GET …/chat?bot=&before=<item id>). */ more: boolean };
/** Sent down GET …/events, one JSON line each, numbered; a blank line now and then says the way is up. `again`: read the state and the open chat anew. `out`: this phone was just taken away, the last thing it is told: with no phone left the door shuts, and nobody would be there to say so. */
export type PhoneEvent = { seq: number } & ({ type: "bots"; bots: PhoneBot[] } | { type: "item"; bot: string; item: PhoneItem } | { type: "gone"; bot: string; id: string } | { type: "again" } | { type: "out" });
/** What the phone posts to …/do. Every one names the bot, and what stood on the screen as it was pressed: a press can be minutes on its way. `send` carries an id the phone made, and the same id again changes nothing. */
export type PhoneDo =
  /** `card`: the open question on the screen as the words were written, which they answer. Left out, they are a message and answer nothing. */
  | { do: "send"; bot: string; id: string; text: string; card?: string }
  /** `turn`: the turn it was pressed for (PhoneBot.turn): one that began since goes on. */
  | { do: "stop"; bot: string; turn?: number }
  /** `last`: the newest item on the screen: what came after it stays unread. */
  | { do: "seen"; bot: string; last?: string }
  | { do: "answer"; bot: string; item: string; answers: string[][] }
  | { do: "customer"; bot: string; key: string; v: number; what: "send" | "mine"; text?: string }
  | { do: "app"; bot: string; item: string; yes: boolean };
/** Its answer. `over`: it was answered elsewhere, or it stopped waiting. */
export type PhoneDone = { ok: true } | { ok: false; why: "over" | "away" | "paused" | "other"; message: string };
