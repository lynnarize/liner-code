/*
  What the person's search over everything finds (⌘K: ui/src/app/Search.tsx, engine/src/search.ts): words said in a session or in a
  bot's chat, and a project's file by its name.
*/

/** The best message of one session for what was typed. `itemId`: that message in its timeline, where the app takes you. `botId`: it is that bot's own chat, which opens the bot. `snippet`: the words around the first one found. */
export type MessageHit = { threadId: string; itemId: string; title: string; at: number; who: "you" | "agent"; snippet: string; botId?: string };
/** A file of a project, by its path in the project's folder. */
export type FileHit = { projectId: string; path: string };
