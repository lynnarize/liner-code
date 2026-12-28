/*
  What a server's page asks of the window it is in (server-page.ts has the words, ServerPage.tsx hears them). In a file of its own,
  so a part that is drawn in both pages (a bot's Computer card) can ask without the frame's whole page.
*/
import type { ToWindow } from "./server-page.ts";

/** Whether this page is on screen now, and not loaded out of sight or behind the window's own copy of the chat. */
export const pageSeen = () => Boolean(window.frameElement?.closest(".lc-srvp[data-on]"));
export const tell = (m: ToWindow) => window.parent.postMessage(m, location.origin);
