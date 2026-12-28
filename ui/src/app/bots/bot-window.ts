/*
  A bot's own window (New window in the Bots list): the desktop shell loads the app's page with the bot in its address, and
  main.tsx then draws that chat alone (BotWindow.tsx) in place of the app. No React and no alias imports, so plain Node can test
  it (engine/test/bots-list.test.ts).
*/

/** The bot an address names, when it is one's own window. */
export const botOf = (search: string) => {
  const id = new URLSearchParams(search).get("bot");
  return id && /^[A-Za-z0-9_-]{1,80}$/.test(id) ? id : undefined;
};
/** The bot this window is for; read through globalThis, as the engine's tests, which have no page, read this file too. */
export const botInWindow = () => {
  const at = (globalThis as { location?: { search: string } }).location;
  return at ? botOf(at.search) : undefined;
};

/**
  What the chat asks of the window round it that this one has no page for, as the word the app's own window takes (App.tsx run):
  a session opened, a page of Settings, New bot or this bot's own name and face, Where bots live. Undefined for its own chat, which is
  here already.
*/
export function askMain(event: string, detail: unknown, own: string | undefined): string | undefined {
  const d = (detail && typeof detail === "object" ? detail : {}) as { id?: unknown; add?: unknown; edit?: unknown };
  if (event === "lc:open-session" || event === "lc:show-surface") return typeof d.id === "string" && d.id !== own ? `open:${d.id}` : undefined;
  if (event === "lc:open-settings") return `settings:${typeof detail === "string" ? detail : "general"}`;
  if (event === "lc:bot-places") return d.add === "instabox" ? "places-instabox" : d.add ? "places-add" : "places";
  if (event === "lc:new-bot" && typeof d.edit === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(d.edit)) return `edit-bot:${d.edit}`;
  return event === "lc:new-bot" ? "new-bot" : event === "lc:usage" ? "usage" : undefined;
}
export const MAIN_EVENTS = ["lc:open-session", "lc:show-surface", "lc:open-settings", "lc:bot-places", "lc:new-bot", "lc:usage"] as const;
