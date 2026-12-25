/*
  Opening the pop-up Connect an app from a card in a bot's chat or from its settings. The chat has the one pop-up (AppsPopUp.tsx), so
  it stays when the card that opened it folds away, and there is never a second. No React, so plain Node can test it.
*/
import type { App } from "./app-words.ts";

/** `app`: for this one alone. `go`: the press that opened it was already the yes to connect it. `settings`: opened from the bot's settings, where the keyboard goes back to. `look`: a name that was typed and isn't among the known ones, looked for on Composio once the person is signed in there. */
export type AppsAsk = { app?: App; go?: true; settings?: true; look?: string };
const heard = new Set<{ botId: string; go: (ask: AppsAsk) => void }>();
export const openApps = (botId: string, ask: AppsAsk = {}) => [...heard].forEach((l) => l.botId === botId && l.go(ask));
export function onOpenApps(botId: string, go: (ask: AppsAsk) => void): () => void {
  const l = { botId, go };
  heard.add(l);
  return () => void heard.delete(l);
}
