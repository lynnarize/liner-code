/*
  Past sessions from the other tools on this Mac, brought in: they wait together in one list ("Imported"), and one of them becomes a
  session here only once it is opened (engine/src/imported.ts keeps the list, engine/src/imports/ reads each tool's own store).
*/
import type { Thread } from "./index.ts";

/** Where past sessions can be brought in from. "t3" runs other tools: its sessions carry on in the tool that ran them. */
export type ImportSource = "claude" | "opencode" | "codex" | "t3" | "hermes";
/** The tools a brought-in session can go on in, each resuming it by its own id. */
export type ImportTool = "claude" | "opencode" | "codex" | "hermes";
/** Every source, in the order they are offered. */
export const IMPORT_SOURCES: readonly ImportSource[] = ["claude", "opencode", "codex", "t3", "hermes"];
/** What each source is called, for its row and the line over an opened session's message box. */
export const IMPORT_NAMES: Record<ImportSource, string> = { claude: "Claude Code", opencode: "OpenCode", codex: "Codex", t3: "T3 Code", hermes: "Hermes" };

/** A session brought in from another tool and not carried on yet: a light row, its transcript read only once it is opened. */
export type ImportedSession = {
  /** "<source>:<id>". */
  key: string;
  source: ImportSource;
  /** The tool that carries it on. */
  tool: ImportTool;
  /** That tool's own session id. */
  id: string;
  title: string;
  /** Its own last activity, never the time of the import. */
  at: number;
  /** Its folder. None: no project. */
  path?: string;
  /** The session here, once it was opened. */
  threadId?: string;
};

/**
  Whether a session is one the person only opened from Imported, or a side chat beside such a one, which holds a copy of its words: another
  tool's still, so no agent, app, add-on or other computer hears of it before a message carries it on.
*/
export const onlyOpened = (t: Pick<Thread, "imported" | "sideOf">, threads: readonly Pick<Thread, "id" | "imported">[]): boolean => Boolean(t.imported || (t.sideOf && threads.find((x) => x.id === t.sideOf)?.imported));

/** What the Imported list says when it changes, over the event stream: the app asks imports.list again where it shows the rows. `rev` only goes up. */
export type ImportsEvent = { type: "imports"; sources: ImportSource[]; count: number; rev: number };

export type ImportsRpc = {
  /**
    What each tool on this Mac has that isn't a session in Liner Code yet: only sources with something, in IMPORT_SOURCES' order. What
    waits in Imported is counted, so a source that stands says what it has too. `fresh` reads the stores again now, not within the minute.
  */
  "imports.sources": [{ fresh?: boolean }, { source: ImportSource; count: number }[]];
  /** The sources that stand from now on: brings what is there, and lets go of the rows of sources no longer named. */
  "imports.bring": [{ sources: ImportSource[] }, { count: number }];
  /** The rows that wait, newest first. Asking also brings the list in step with the tools' stores, once a minute at most; what is new comes as an `imports` event. */
  "imports.list": [Record<string, never>, { sources: ImportSource[]; sessions: ImportedSession[] }];
  /** Reads one's transcript and makes its session here (`imported` set, `updatedAt` its own time). A second call gives the same one. */
  "imports.open": [{ key: string }, Thread];
  /** Takes them all off. Sessions already carried on stay. */
  "imports.clear": [Record<string, never>, { count: number }];
};
