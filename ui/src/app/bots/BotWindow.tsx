/*
  One bot's chat in a window of its own (New window in the Bots list; bot-window.ts says how the page knows). The same chat and
  profile as in the app's window, with no rail and no lists round them. What the chat opens elsewhere (a session, a page of
  Settings, New bot) opens in the app's own window, which comes forward. It keeps nothing of that window's: which list, page and
  face show there is untouched, and only that window counts what needs you for the Dock, the menu bar and notices. Its bot deleted,
  the window closes. A bot that lives on your server shows that server's page here as it does in the app's window (ServerPage.tsx).
  Styles: bot-window.css.
*/
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Toaster } from "@liner/components/toast/toast";
import { Backdrop } from "../Backdrop";
import { Boundary } from "../Boundary";
import { bridge } from "../bridge";
import { useEngine } from "../engine";
import { is } from "../keymap";
import { entering } from "../look";
import { lazyAgain } from "../early";
import { Tips } from "../Tips";
import { WordsMenu } from "../WordsMenu";
import { useKeyBindings, useWindowStart } from "../window-start";
import { watchHere } from "./away-time";
import { BotChat, BotWaits } from "./BotChat";
import { askMain, MAIN_EVENTS } from "./bot-window.ts";
import { Opening } from "./Opening";
import { togglePauseAll } from "./pause-all";
import { whereLives, type Show } from "./server-page";
import "./bot-window.css";

const ServerPage = lazyAgain(() => import("./ServerPage").then((m) => m.ServerPage));
const MoveHost = lazyAgain(() => import("./MoveBot").then((m) => m.MoveHost));
const none = () => {};

export function BotWindow({ id }: { id: string }) {
  useWindowStart();
  useKeyBindings();
  const ready = useEngine((s) => s.ready);
  const connected = useEngine((s) => s.connected);
  const servers = useEngine((s) => s.servers);
  const bot = useEngine((s) => s.bots.find((b) => b.id === id && !b.retired));
  const chat = useEngine((s) => (bot ? s.chats.find((c) => c.id === bot.threadId) : undefined));
  const on = bot && whereLives(bot.id, { bots: [bot], servers, serverBots: {} });
  // Not yet said which servers there are, as in the app's window (App.tsx): one that lives on one is never shown as one whose server is gone.
  const listed = useEngine((s) => Boolean(s.serversRead));
  // What of its server shows in the chat's place, a session it runs there; this window has no Back, so its name in the row leads back.
  const [page, setPage] = useState<Show["page"]>();
  const own = bot?.threadId;
  useEffect(() => watchHere(window), []);
  useEffect(() => {
    if (bot) document.title = bot.name;
  }, [bot?.name]);
  const gone = ready && !bot;
  useEffect(() => {
    if (gone) bridge.closeWindow();
  }, [gone]);
  useEffect(() => {
    const on = (e: Event) => {
      const command = askMain(e.type, (e as CustomEvent<unknown>).detail, own);
      if (command) bridge.inMain(command);
    };
    for (const name of MAIN_EVENTS) window.addEventListener(name, on);
    return () => {
      for (const name of MAIN_EVENTS) window.removeEventListener(name, on);
    };
  }, [own]);
  useEffect(() => {
    // Pause all bots is on no menu of the shell's, so its keys are heard here as in the app's window.
    const on = (e: KeyboardEvent) => is(e, "pause-bots") && (e.preventDefault(), togglePauseAll());
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  const backdrop = useMemo(() => <Backdrop />, []);
  // The chat is there in its first frame at Quick, as in the app's window (App.tsx, look.ts).
  const paper = useRef<HTMLElement>(null);
  useLayoutEffect(() => entering(paper.current), [ready, Boolean(chat)]);
  const chatHere = bot && chat && <BotChat key={bot.id} bot={bot} chat={chat} sidebar onSidebar={none} />;
  return (
    <div className="lc-app lc-solo">
      <main ref={paper} className="lc-paper">
        {backdrop}
        <Boundary label="This chat" place="page">
          {bot && on ? (
            <Suspense fallback={chatHere ? <Opening.Provider value={{ id: on.id, name: on.name }}>{chatHere}</Opening.Provider> : <BotWaits bot={bot} />}>
              <ServerPage server={on} bot={bot} show={{ bot: bot.id, ...(page ? { page } : {}) }} before={chatHere} sidebar onShow={(s) => (s.bot === bot.id ? setPage(s.page) : bridge.inMain(`open:${s.bot}`))} onGo={() => setPage(undefined)} />
            </Suspense>
          ) : chatHere ? <Opening.Provider value={!listed && bot.lives?.state === "gone" ? { id: bot.lives.on, name: bot.lives.name } : undefined}>{chatHere}</Opening.Provider> : bot ? <BotWaits bot={bot} /> : <div className="lc-solo-wait" data-drag role="status">{gone ? "This bot was deleted." : "Opening the chat…"}</div>}
        </Boundary>
      </main>
      {!connected && ready && (
        <div className="lc-offline" role="status">
          <span className="l-shimmer">Reconnecting to the engine</span>
        </div>
      )}
      <Boundary label="The move" quiet place="float">
        <Suspense fallback={null}>
          <MoveHost />
        </Suspense>
      </Boundary>
      <Toaster className="lc-toaster" />
      <Tips />
      <WordsMenu />
    </div>
  );
}
