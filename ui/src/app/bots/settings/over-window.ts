/*
  A page that fills the window (a bot's settings, BotSettings.tsx, in a server's page too: ServerPage.tsx): keeps what is under it out of
  reach while it is up (holdUnder), and makes way for what is opened from elsewhere (leaveBotSettings). No React, and the page's own things are read through globalThis, so plain Node can test it
  (engine/test/bots-settings-page.test.ts).
*/

type Part = { matches: (q: string) => boolean; hasAttribute: (k: string) => boolean; setAttribute: (k: string, v: string) => void; removeAttribute: (k: string) => void };
type Watch = { observe: (el: Part, o: { attributes: true; attributeFilter: string[] }) => void; disconnect: () => void };

/** The window's own parts, beside the page in the shell: the lists, their edge that can be dragged, and the sheet with the chat. */
const UNDER = ".lc-side, .lc-side-rail, .lc-paper";
/** Settings of the app, up: they can be opened from this page, and stand over it. */
const SETTINGS = ".lc-st-pop:not([data-closing])";

/** Asked of a bot's settings as something else is opened; taken back (preventDefault) by ones that stay. */
export const LEAVE = "lc:leave-bot-settings";
/**
  Before the window goes to another page, or to that bot's own chat, which they cover: a bot's settings that are up close as their ×
  closes them. False when they stay, for words that aren't saved: their question is on screen then, and the window stays with it.
  `at`: the window they are up in, for a server's page.
*/
export const leaveBotSettings = (at: EventTarget = globalThis as unknown as EventTarget): boolean => at.dispatchEvent(new Event(LEAVE, { cancelable: true }));

/**
  No press, no Tab and nothing read out under the page. Gives back how to let go. The app does the same to these parts for its own
  Settings and lets go of them as those close, over this page too, so they are held again then.
*/
export function holdUnder(page: { parentElement: { children: Iterable<unknown> } | null }): () => void {
  const { document, MutationObserver } = globalThis as unknown as { document: { querySelector: (q: string) => unknown }; MutationObserver: new (f: () => void) => Watch };
  const under = [...((page.parentElement?.children ?? []) as Iterable<Part>)].filter((el) => (el as unknown) !== page && el.matches(UNDER));
  const hold = () => under.forEach((el) => el.hasAttribute("inert") || el.setAttribute("inert", ""));
  const seen = new MutationObserver(hold);
  for (const el of under) seen.observe(el, { attributes: true, attributeFilter: ["inert"] });
  hold();
  return () => {
    seen.disconnect();
    if (!document.querySelector(SETTINGS)) for (const el of under) el.removeAttribute("inert");
  };
}
