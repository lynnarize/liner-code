/*
  What the person does with one message of a bot's own chat: answer it (ReplyTo) or react to it. The app shows the
  list and the engine takes nothing that isn't on it, so both read it here.
*/

/** The six in reach, then the rest behind the +, each with the name a screen reader says. */
export const REACTIONS_FIRST: readonly (readonly [string, string])[] = [["👍", "Thumbs up"], ["❤️", "Heart"], ["😂", "Laughing"], ["🎉", "Party"], ["👀", "Eyes"], ["🙏", "Thank you"]];
export const REACTIONS_MORE: readonly (readonly [string, string])[] = [
  ["🙂", "Smile"], ["😊", "Happy"], ["😉", "Wink"], ["😍", "Love it"], ["🤩", "Amazed"], ["😎", "Cool"], ["🥳", "Celebrating"], ["😅", "Relieved"],
  ["🤔", "Thinking"], ["😮", "Surprised"], ["🤯", "Mind blown"], ["😴", "Sleepy"], ["😢", "Sad"], ["😭", "Crying"], ["😬", "Awkward"], ["😡", "Angry"],
  ["👎", "Thumbs down"], ["👌", "Okay"], ["👏", "Clapping"], ["🙌", "Hands up"], ["💪", "Strong"], ["🤝", "Deal"], ["👋", "Wave"], ["🤞", "Fingers crossed"],
  ["✅", "Done"], ["❌", "No"], ["❓", "Question"], ["❗", "Important"], ["💯", "Hundred"], ["🔥", "Fire"], ["⭐", "Star"], ["✨", "Sparkles"],
  ["🚀", "Rocket"], ["💡", "Idea"], ["📌", "Pin"], ["⏰", "Alarm clock"], ["🐛", "Bug"], ["☕", "Coffee"], ["💔", "Broken heart"], ["💙", "Blue heart"],
];
const NAMES = new Map([...REACTIONS_FIRST, ...REACTIONS_MORE]);
export const isReaction = (x: unknown): x is string => typeof x === "string" && NAMES.has(x);
export const reactionName = (emoji: string) => NAMES.get(emoji) ?? emoji;

/** The most of a message its reply quotes, to the bot and over your bubble. */
export const REPLY_QUOTE_MAX = 400;
/**
  The message another one answers: its id, whose it was, and its words, cut to REPLY_QUOTE_MAX. The engine reads them from its own
  items as the reply is sent; the app only ever names the id.
*/
export type ReplyTo = { id: string; by: "you" | "bot"; text: string; /** It was said before the chat was last started fresh (Thread.freshAfter): the bot has this quote and nothing else of that time. */ before?: true };
/** On a message of a bot's own chat: what the person put on it (thread.react), the newest last. `reactionsTold`: those its bot has heard of, marked once a turn that carried them got somewhere, so each is told once. */
export type Reacted = { reactions?: string[]; reactionsTold?: string[] };
