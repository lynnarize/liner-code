/*
  What the bots on your servers are doing, for the window's lists (App.tsx starts it once). A server's events don't reach the window,
  so each linked server is asked (servers.bots): as its link comes up, then every so often, less while the window is out of sight. A
  bot that begins to wait for you there is told of as one here is, since nothing else would say so with its page closed.
*/
import { useEffect, useMemo, useRef } from "react";
import type { BotServer, ServerBot } from "@contracts";
import { bridge } from "../bridge";
import { getState, readServerBots, useEngine } from "../engine";
import { newlyAsking, thereWaits } from "./server-page";

const SEEN_MS = 20_000;
const HIDDEN_MS = 60_000;

/** The bots on your servers that ask you or wrote to you, for Inbox and its name on the rail. */
export function useThere() {
  const servers = useEngine((s) => s.servers);
  const serverBots = useEngine((s) => s.serverBots);
  const serverLinks = useEngine((s) => s.serverLinks);
  return useMemo(() => thereWaits({ servers, serverBots, serverLinks }), [servers, serverBots, serverLinks]);
}

/** `open`: the server's bot whose page is on screen: it says so itself. */
export function useServerBots(open: string | undefined) {
  const servers = useEngine((s) => s.servers);
  const links = useEngine((s) => s.serverLinks);
  const moves = useEngine((s) => s.moves);
  // The linked ones, as one word, so a link that comes up reads at once; and a move that ended reads both ways of it.
  const linked = servers.filter((x) => links[x.id]?.state === "connected").map((x) => x.id).join(",");
  const ended = moves.filter((m) => m.step === "done" || m.step === "forced").length;
  useEffect(() => {
    if (!linked) return;
    let last = 0;
    const read = () => {
      if (Date.now() - last < (document.visibilityState === "visible" ? SEEN_MS : HIDDEN_MS) - 500) return;
      last = Date.now();
      for (const id of linked.split(",")) if (getState().serverLinks[id]?.state === "connected") readServerBots(id, true);
    };
    read();
    const t = window.setInterval(read, SEEN_MS);
    document.addEventListener("visibilitychange", read);
    return () => (clearInterval(t), document.removeEventListener("visibilitychange", read));
  }, [linked, ended]);

  const lists = useEngine((s) => s.serverBots);
  const was = useRef<Record<string, ServerBot[]>>({});
  const at = useRef(open);
  at.current = open;
  useEffect(() => {
    const s = getState();
    const asking = newlyAsking(was.current, lists);
    was.current = lists;
    if (!s.settings.notify) return;
    for (const { server, bot } of asking) if (!(at.current === bot.id && document.hasFocus())) bridge.notify(`${bot.name} asks you`, `On ${s.servers.find((x: BotServer) => x.id === server)?.name ?? "your server"}`, bot.threadId);
  }, [lists]);
}
