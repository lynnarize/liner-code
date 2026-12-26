/*
  Opening one page of a bot's settings from somewhere else: "Add what it knows" in its chat goes straight to Knowledge. The chat
  opens its panel on the settings (onBotPart), and the settings, there already or on their way in, take the page that was asked for
  (takePart, BotSettings.tsx). The pop-up that connects Telegram is asked for the same way (openConnect), wherever something says that it
  isn't finished: the chat has it (ConnectCard.tsx), so there is one of it. No React, so node can test it.
*/
export type BotPart = "about" | "skills" | "memory" | "files" | "telegram" | "tools" | "routines" | "home" | "limits";

// Kept until the settings take it: the panel may still be shut when it is asked for.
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

export function openBotPart(botId: string, part: BotPart) {
  wanted = { botId, part };
  tell(parts, botId);
}
/** Calls `go` whenever a page of this bot's settings is asked for. Gives back how to stop. */
export const onBotPart = (botId: string, go: () => void): (() => void) => hear(parts, botId, go);
/** Opens the pop-up that connects this bot to Telegram, at the step where that stands. */
export const openConnect = (botId: string) => tell(connects, botId);
export const onConnect = (botId: string, go: () => void): (() => void) => hear(connects, botId, go);
/** The page asked for of this bot, once: it is not opened again the next time the settings are. */
export function takePart(botId: string): BotPart | undefined {
  if (wanted?.botId !== botId) return undefined;
  const { part } = wanted;
  wanted = null;
  return part;
}
