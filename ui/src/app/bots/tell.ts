/*
  What a server's page asks of the window it is in (server-page.ts has the words, ServerPage.tsx hears them). In a file of its own,
  so a part that is drawn in both pages (a bot's Computer card) can ask without the frame's whole page.
*/
import type { ToWindow } from "./server-page.ts";

export const tell = (m: ToWindow) => window.parent.postMessage(m, location.origin);
