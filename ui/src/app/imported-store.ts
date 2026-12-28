/*
  The sessions brought in from other tools, one copy for the window: the Imported row in the list (Imported.tsx), ⌘K and Home's offer
  read it. The engine keeps the list and says when it changed (the `imports` event); it is read again then, as the window connects, and
  when you come back to the window after a while, since asking is also what brings the list in step with the tools' own stores.
*/
import { useSyncExternalStore } from "react";
import type { ImportedSession, ImportSource, Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { getState, onStream, rpc, subscribe } from "./engine";
import type { Offer } from "./import-words.ts";

/** `coming`: how many a press on Import said it brings, until the list answers, so the row is there at once. */
type Imports = { /** The card that chooses the tools is asked for (ImportCard.tsx ImportAsk), from the Imported row's menu, the list's own or ⌘K. */ asking: boolean; /** The sources an offer has named, or you took off again. */ seen: string[]; read: boolean; sources: ImportSource[]; sessions: ImportedSession[]; coming?: number; found: Offer[] | null };
/** Kept on this computer: closed, used or undone, Home's offer is back only for a tool that is not among them. */
const SEEN = "lc.import.seen";
const seenOnes = (): string[] => {
  try {
    const xs: unknown = JSON.parse(localStorage.getItem(SEEN) ?? "[]");
    return Array.isArray(xs) ? xs.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};
let now: Imports = { asking: false, seen: seenOnes(), read: false, sources: [], sessions: [], found: null };
const heard = new Set<() => void>();
const put = (p: Partial<Imports>) => {
  now = { ...now, ...p };
  for (const f of heard) f();
};

/** These were offered: not again until another tool turns up. */
export function offered(sources: readonly ImportSource[]) {
  const seen = [...new Set([...now.seen, ...sources])];
  put({ seen });
  try {
    localStorage.setItem(SEEN, JSON.stringify(seen));
  } catch {
    // private window: it stays away until the window closes
  }
}

/** Opens the card that chooses which tools are brought in, or says it has gone. */
export const askImport = (asking = true) => put({ asking });

let reads = 0;
let readAt = 0;
/** Reads the list. An answer that a later read has overtaken is dropped. */
async function readList() {
  const n = ++reads;
  readAt = Date.now();
  try {
    const r = await rpc("imports.list", {});
    if (n === reads) put({ read: true, sources: r.sources, sessions: r.sessions, coming: undefined });
  } catch {
    // An engine without it (a server's older one) has nothing brought in.
    if (n === reads) put({ read: true, coming: undefined });
  }
}

/** Once a minute at most, however often the window comes back. */
const AGAIN = 60_000;
let started = false;
function start() {
  if (started) return;
  started = true;
  let was = false;
  // Several changes in a row (a tool writing its store) are one read.
  let soon = 0;
  onStream((e) => {
    if (e.type !== "imports") return;
    window.clearTimeout(soon);
    soon = window.setTimeout(() => void readList(), 60);
  });
  const look = () => {
    const on = getState().connected;
    if (on && !was) void readList();
    was = on;
  };
  subscribe(look);
  look();
  const back = () => document.visibilityState === "visible" && getState().connected && Date.now() - readAt > AGAIN && void readList();
  window.addEventListener("focus", back);
  document.addEventListener("visibilitychange", back);
}
const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
export function useImports(): Imports {
  start();
  return useSyncExternalStore(listen, () => now);
}

/** Asks which tools have sessions to bring in: Home's offer once the app is still, and the card as it opens (`fresh`). */
export async function lookSources(fresh?: boolean): Promise<Offer[]> {
  const found = await rpc("imports.sources", fresh ? { fresh } : {});
  put({ found });
  return found;
}

/** Brings in these sources and lets go of the rest. The row shows at once with what the card said; if it fails, that is said, all is as it was, and the answer is false, so what offered them offers them still. */
export async function bring(sources: ImportSource[], count: number): Promise<boolean> {
  const before = { sources: now.sources, coming: undefined };
  put({ sources, coming: count });
  try {
    await rpc("imports.bring", { sources });
    await readList();
    return true;
  } catch (e) {
    put(before);
    toast.error("The sessions weren’t brought in", { description: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

/** Takes them all off the list. What was carried on stays, and Home doesn't offer the same tools again at once. */
export async function clearImports() {
  const { sources } = now;
  try {
    await rpc("imports.clear", {});
    offered(sources);
    await readList();
  } catch (e) {
    toast.error(e instanceof Error ? e.message : String(e));
  }
}

/** One being opened now, by its key: its transcript is read first, so a second press sends nothing. */
const opening = new Set<string>();
/** Opens one: its session here, made the first time. Undefined when it couldn't be, which is said. */
export async function openImported(key: string): Promise<Thread | undefined> {
  if (opening.has(key)) return undefined;
  opening.add(key);
  try {
    return await rpc("imports.open", { key });
  } catch (e) {
    toast.error("That session couldn’t be opened", { description: e instanceof Error ? e.message : String(e) });
    return undefined;
  } finally {
    opening.delete(key);
  }
}
