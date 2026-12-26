/*
  What a session a bot works in says of that bot: who runs it (its pill in the top row), who a message over the chat is from, whom
  an ask is for, and what its message box invites. No React, so node tests the words.

  Only what is true today: a bot sends its work one brief and hears its last words when it ends (engine/src/bots.ts brief, end). It
  is not shown what you write in the session, and no message it sends is one of yours passed on, so neither is said anywhere.
*/
import type { Bot, Sender } from "../../../contracts/src/index.ts";

type Named = Pick<Bot, "name" | "retired">;

/** Its pill in the top row. */
export const runsWords = (b: Named) => (b.retired ? `By ${b.name}` : `${b.name} runs this`);
/** Over a message in the chat, when a bot sent it; nothing over the person's own. */
export const askedWords = (from: Sender | undefined, b: Named | undefined) => (from?.kind === "bot" && b ? `${b.name} asked` : undefined);
/** At the head of an ask, whose work wants it: the ask comes from the session straight to you, never through the bot. */
export const forWords = (b: Named) => `For ${b.name}`;
/** The message box's grey words in a session, when nothing more pressing (an ask, a card over it) has its own. */
export const boxWords = (b: Named | undefined) => (b && !b.retired ? "Step in: write to this session" : "Write to this session");
