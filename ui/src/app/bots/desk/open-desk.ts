/*
  Opening the view of a bot's computer from its row or a card in its chat. The chat has the one view (DeskView.tsx), so it stays when the
  card that opened it folds away. No React, so plain Node can test it.
*/
/** `take`: with control taken at once, since the bot asked for exactly that; handed back, the view closes. */
export type DeskAsk = { take?: true };
const heard = new Set<{ botId: string; go: (ask: DeskAsk) => void }>();
export const openDesk = (botId: string, ask: DeskAsk = {}) => [...heard].forEach((l) => l.botId === botId && l.go(ask));
export function onOpenDesk(botId: string, go: (ask: DeskAsk) => void): () => void {
  const l = { botId, go };
  heard.add(l);
  return () => void heard.delete(l);
}
