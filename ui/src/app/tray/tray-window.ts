/*
  The panel under the menu bar item: the desktop shell loads the app's page with `?tray=1` in a small window of its own
  (desktop/src/tray-panel.ts), and main.tsx then draws that panel alone (TrayPanel.tsx) in place of the app. No React and no alias
  imports, so plain Node can test it (engine/test/tray-panel.test.ts).
*/
import type { Thread } from "../../../../contracts/src/index.ts";
import type { ThereRow } from "../bots/server-page.ts";
import { inboxRows, type InboxState, type WaitRow } from "../inbox-list.ts";
import { trayOf } from "../rail-rules.ts";

/** Whether an address is the panel's. */
export const isTray = (search: string) => new URLSearchParams(search).get("tray") === "1";
/** Whether this window is the panel; read through globalThis, as the engine's tests, which have no page, read this file too. */
export const inTray = () => {
  const at = (globalThis as { location?: { search: string } }).location;
  return at ? isTray(at.search) : false;
};

/** What the panel lists: what needs you, each with its answers, as Inbox's own tab has it (inbox-list.ts), and under it what works. */
export function trayLists(s: InboxState, now = Date.now()): { needs: WaitRow[]; working: Thread[] } {
  const needs = inboxRows(s, {}, now).filter((r) => r.tab === "needs");
  const asks = new Set(needs.map((r) => r.threadId));
  const by = new Map([...s.threads, ...s.chats].map((t) => [t.id, t]));
  const { working } = trayOf({ threads: s.threads, sides: [], chats: s.chats, asking: [], there: [] });
  return { needs, working: working.flatMap((w) => (asks.has(w.id) ? [] : (by.get(w.id) ?? []))) };
}

/** The panel's first line. */
export const trayHead = (needs: number, working: number): string => (needs > 0 ? `${needs} ${needs === 1 ? "needs" : "need"} you` : working > 0 ? `${working} working` : "All quiet");

/** The chat a server's bot is opened by in the app's window, which knows it by its chat there. */
export const farChat = (there: readonly ThereRow[], place: string, id: string) => there.find((b) => b.on === place && b.id === id)?.threadId;
