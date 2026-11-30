/*
  What apps outside Liner Code wait on you for (Liner MCP's Asks first, and the apps signing in), one copy for the window:
  the card at the bottom right (AppAsk.tsx) and the sidebar's rows (Sidebar.tsx) read the same list. The asks live only in
  the engine's memory and the stream's hello carries none, so the list is read again each time the window connects, the
  first time and after every reconnect (a crashed engine started again on the same port loses its asks without the window
  reloading), and kept from then on by the engine's "mcp" events.
*/
import { useSyncExternalStore } from "react";
import type { McpAsk, McpSignIn } from "@contracts";
import { getState, onStream, rpc, subscribe } from "./engine";

type Cards = { asks: McpAsk[]; signIns: McpSignIn[] };

let cards: Cards = { asks: [], signIns: [] };
const listeners = new Set<() => void>();
const put = (c: Cards) => {
  cards = c;
  for (const f of listeners) f();
};

let started = false;
let wasConnected = false;
// Each read, counted: an "mcp" event that lands while one is out is newer than its answer, which is then dropped.
let reads = 0;
function start() {
  if (started) return;
  started = true;
  onStream((e) => {
    if (e.type !== "mcp") return;
    reads++;
    put({ asks: e.asks, signIns: e.signIns });
  });
  const look = () => {
    const on = getState().connected;
    if (on && !wasConnected) {
      const n = ++reads;
      void rpc("mcp.cards", {}).then(
        (c) => n === reads && put(c),
        () => {},
      );
    }
    wasConnected = on;
  };
  subscribe(look);
  look();
}

const listen = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

/** The cards waiting on you, read as the window connects or reconnects and kept by the engine's "mcp" events. */
export function useMcpCards(): Cards {
  start();
  return useSyncExternalStore(listen, () => cards);
}
