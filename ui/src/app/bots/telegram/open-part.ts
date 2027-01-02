/*
  Opening one part of a bot's settings from somewhere else: "Add what it knows" in its chat goes straight to Knowledge. The chat
  opens the settings over itself (onBotPart), and the settings, there already or on their way in, take the part that was asked for
  (takePart, BotSettings.tsx). The pop-up that connects Telegram is asked for the same way (openConnect), wherever something says that it
  isn't finished: the chat has it (ConnectCard.tsx), so there is one of it. No React, so node can test it.
*/
/** The parts that open as a step in. What isn't here stands on the page itself. */
export type BotPart = "about" | "skills" | "memory" | "files" | "telegram" | "tools";

// Kept until the settings take it: they may still be shut when it is asked for.
let wanted: { botId: string; part: BotPart } | null = null;
type Heard = Set<{ botId: string; go: () => void }>;
const tell = (heard: Heard, botId: string) => [...heard].forEach((l) => l.botId === botId && l.go());
const hear = (heard: Heard, botId: string, go: () => void) => {
  const l = { botId, go };
  heard.add(l);
  return () => void heard.delete(l);
};
const parts: Heard = new Set();
const connects: Heard = new Set();
const tools: Heard = new Set();

export function openBotPart(botId: string, part: BotPart) {
  wanted = { botId, part };
  tell(parts, botId);
}
/** Calls `go` whenever a part of this bot's settings is asked for. Gives back how to stop. */
export const onBotPart = (botId: string, go: () => void): (() => void) => hear(parts, botId, go);
/** Opens the pop-up that connects this bot to Telegram, at the step where that stands. */
export const openConnect = (botId: string) => tell(connects, botId);
export const onConnect = (botId: string, go: () => void): (() => void) => hear(connects, botId, go);
/** The part asked for of this bot, once: it is not opened again the next time the settings are. */
export function takePart(botId: string): BotPart | undefined {
  if (wanted?.botId !== botId) return undefined;
  const { part } = wanted;
  wanted = null;
  return part;
}
/** Shows this bot's Tools on the profile beside its chat, as one was just put in (../tools/ToolOffer.tsx). */
export const openTools = (botId: string) => tell(tools, botId);
export const onTools = (botId: string, go: () => void): (() => void) => hear(tools, botId, go);
