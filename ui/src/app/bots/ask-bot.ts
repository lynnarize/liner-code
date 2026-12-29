/*
  What the bot's profile and settings ask it for in your name: a routine, a change to one, what it can do for your meetings. A press
  puts the words in the chat's box, ready to send and yours to change first, and the bot asks for the rest in the chat: no form says
  what it needs to know as well as it can ask. The chat has the box (BotChat.tsx onAskBot). No React, so node can test it.
*/
/** Asks for a new routine. The bot asks back, and offers it as a card (engine/src/bot-wake-tools.ts). */
export const routineAsk = () => "Help me set up a routine. Ask me what it should do and when it should run, and suggest a few ideas I can start from.";
/** Names the routine to change, with the caret after it for what should differ. Sent as it is, the bot asks. */
export const changeAsk = (title: string) => `Change the routine “${title}”: `;
/** A bot can't sit in a call, so it is asked for what it can do around one. */
export const meetingsAsk = () => "Help me with my meetings. Tell me what you can do before and after one and what you need from me, and suggest a few ideas I can start from.";

const heard = new Set<{ botId: string; put: (words: string) => void }>();
/** Puts words in the box of this bot's chat, over which its settings may stand. */
export const askBot = (botId: string, words: string) => [...heard].forEach((l) => l.botId === botId && l.put(words));
/** Calls `put` with each. Gives back how to stop. */
export function onAskBot(botId: string, put: (words: string) => void): () => void {
  const l = { botId, put };
  heard.add(l);
  return () => void heard.delete(l);
}
/** What the box holds then: the words alone in an empty box or in place of an ask that still stands there as it was put, else after what you were writing. */
export const withAsk = (had: string, words: string, last: string | undefined) => (!had.trim() || had === last ? words : `${had.trimEnd()}\n\n${words}`);
