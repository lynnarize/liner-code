/*
  What the two halves of Telegram support ask of each other. The line (telegram.ts and the files beside it) talks to Telegram, keeps
  the customers' chats and carries the person's presses. The writing (draft.ts, checks.ts, knowledge.ts) makes a reply from what the
  person gave the bot, and says whether it may go by itself. The writing knows nothing of tokens, ids or other customers.
*/
import type { Bot, BotAnswer, BotKnowledge, CustomerSource, CustomerTopic, CustomerWhy, LineAbout, TelegramAlways } from "../../../contracts/src/index.ts";

/** One message as the writing sees it: the customer's, or an answer they were given. No ids, and no name but the one they show in Telegram. */
export type SaidLine = { by: "customer" | "us"; text: string; /** "photo", "voice message": what they sent that isn't words. */ media?: string; /** What a message of theirs replies to (LineAbout). `ours`: something the shop wrote. */ about?: LineAbout & { ours?: true } };
export type DraftAsk = {
  bot: Bot;
  /** The name the customer shows in Telegram: a stranger's words too. */
  name: string;
  /** Their chat so far, oldest first, the messages that wait for an answer last. */
  said: SaidLine[];
  /** How many of the last lines wait for an answer. */
  open: number;
  /** Those of their messages that wait and aren't in `said`, oldest first, before the ones that are: never given to the model, and looked over all the same. */
  alsoOpen?: Pick<SaidLine, "text" | "media" | "about">[];
  /** What always comes to the person. */
  always: TelegramAlways;
  more: string[];
  /** What was wrong with the reply before, when it is written anew. */
  signal: AbortSignal;
};
/** `why` unset: the engine's checks found nothing that needs the person, so with `self` it may go by itself (CustomerWhy "first" is the line's to say). */
export type Drafted = {
  draft?: string;
  from?: CustomerSource[];
  odd?: string[];
  topic: CustomerTopic;
  more?: string;
  question?: string;
  why?: CustomerWhy;
  /** How many of the oldest messages that wait the model didn't read (`alsoOpen`, and those cut to fit): the reply answers none of them, and `why` is always set. */
  unread?: number;
  /** What it cost, for the bot's week: as the wakes count (in, out and a tenth of what was read from the cache). */
  tokens: number;
};
/** It couldn't be written: the plan or the bot's week is used up (`limit`), or the model gave nothing to use (`failed`; `busy`: its service only had too much to do, so another try in a while may do it). `words` says it in a sentence. */
export class NoDraft extends Error {
  readonly why: "limit" | "failed";
  readonly tokens: number;
  readonly busy: boolean;
  constructor(why: "limit" | "failed", words: string, tokens = 0, busy = false) {
    super(words);
    this.why = why;
    this.tokens = tokens;
    this.busy = busy;
  }
}
export type Writer = {
  /** Writes one reply. Throws NoDraft, or the signal's own error when it was stopped. */
  draft(ask: DraftAsk): Promise<Drafted>;
  knowledge(botId: string): BotKnowledge;
  /** Keeps an answer of the person's: from the press on an ask, or the Knowledge page. Throws in words. */
  saveAnswer(botId: string, p: { answer?: string; q: string; a: string }): { knowledge: BotKnowledge; id: string; /** The answer it wrote over, if any. */ before?: BotAnswer };
  /** Whether words of the person's say something that isn't in what the bot knows for customers. `theirs`: what this customer wrote, which is no news. */
  isNew(botId: string, text: string, theirs: readonly string[]): boolean;
  /** Takes back an answer just kept, or brings the older one back. Throws in words when it was changed since; nothing for one gone already. */
  takeBack(botId: string, kept: { id: string; q: string; a: string; before?: Pick<BotAnswer, "q" | "a" | "at"> }): void;
  /** A print of all a reply is written from but the customer's chat (the job, how it talks, its skills, the files and answers for customers): another one means it changed. */
  stamp(botId: string): string;
};
