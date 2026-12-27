/*
  A bot that lives on your server, in the window's own page (App.tsx, and a bot's own window, BotWindow.tsx): the window stays this
  Mac's, with its lists, and the chat, the profile and the sessions that bot runs there are a page of that server's, in a frame here
  (ServerFrame.tsx; place.ts says why two pages, server-page.ts what they say to each other). The frame talks to that server alone.

  Until the server answers, its bot's name stands in the top row with the server's beside it, over a plain sentence on what is
  going on, and the chat as it was before the move can be read. A bot that was deleted there can be taken off this Mac's list.
  A bot's settings opened there stand over its chat, in the frame, and the lists beside it work on; what is opened from those is asked of
  them there. While a dialog is open in the frame the rest of the
  window dims with it, a press anywhere else closes the frame's menus and one in the frame closes the window's, and the window's
  shortcuts work from it. Styles: server-page.css.
*/
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Bot, BotServer } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { GO_PLACE, readServerBots, rpc, rpcMac, useEngine } from "../engine";
import { tr } from "../lang.ts";
import { askTitle } from "./apps/tool-title.ts";
import { awayWords, placeUrl, SERVER_FRAME } from "../place";
import { BotFace } from "./Face";
import { tintColour } from "./faces";
import { askMove } from "./MoveBot";
import { openBotPlaces } from "./places-nav";
import { heardFrom, readToWindow, serverShows, type Bar, type Show, type ToPage } from "./server-page";
import { ServerChip } from "./ServerChip";
import { escapeBeside, LEAVE, leaveBotSettings, stepBotSettings } from "./settings/over-window";
import { useBox, wakeServer } from "../settings/InstaboxParts";
import { rests, sleeps } from "../settings/instabox-words.ts";
import "./bots.css";
import "./bot-page.css";
import "./server-page.css";

const NO_KEYS: never[] = [];
const ROW_MS = 4000;

export function ServerPage({ server, show, bot, before, sidebar, onShow, onGo }: { server: BotServer; show: Show; /** This Mac's own record of the bot, or its row's name and face. */ bot: Pick<Bot, "id" | "name" | "face"> | undefined; /** Its chat as it was here before it moved, to read while the server can't be reached. */ before?: ReactNode; sidebar: boolean; onShow: (s: Show) => void; /** A bot that lives elsewhere. */ onGo: (place: string, botId: string) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [up, setUp] = useState(0);
  const [at, setAt] = useState({ ready: false, gone: false });
  const [over, setOver] = useState(false);
  const [bar, setBar] = useState<Bar[]>([]);
  // The bot whose chat from before it moved is read now: another one's page starts without.
  const [readingOf, setReading] = useState<string | null>(null);
  const reading = readingOf === show.bot;
  const keys = useEngine((s) => s.settings.keybindings) ?? NO_KEYS;
  const notify = useEngine((s) => s.settings.notify);
  const say = (m: ToPage) => frame.current?.contentWindow?.postMessage(m, location.origin);

  const on = useRef({ onShow, onGo, notify, bot });
  on.current = { onShow, onGo, notify, bot };
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (!heardFrom(e, frame.current?.contentWindow, location.origin)) return;
      const m = readToWindow(e.data);
      if (!m) return;
      // Loaded anew, nothing is up in it, whatever the page before it had said.
      if (m.liner === "up") (setUp((n) => n + 1), setOver(false));
      else if (m.liner === "state") setAt({ ready: m.ready, gone: m.gone });
      else if (m.liner === "open") on.current.onShow(m.show);
      else if (m.liner === "window") openBotPlaces({ add: m.ask === "places-add" });
      else if (m.liner === "settings") window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: m.place }));
      // Back to this Mac: the pop-up is the window's, over everything, and names the bot this page is of.
      else if (m.liner === "move" && on.current.bot?.id === m.bot) askMove({ bot: on.current.bot, serverId: server.id, dir: "from" });
      else if (m.liner === "go") on.current.onGo(m.place, m.bot);
      else if (m.liner === "over") setOver(m.on);
      else if (m.liner === "bar") setBar(m.bar);
      // It is on screen here: told only while the window isn't the one in front.
      else if (m.liner === "notice" && on.current.notify && !document.hasFocus()) bridge.notify(tr(m.title, "EngineEvent.title"), askTitle(tr(m.body, "EngineEvent.body")), undefined, true);
    };
    window.addEventListener("message", hear);
    // A press in the window's lists closes what is open in the page, which hears no press outside itself.
    const press = (e: PointerEvent) => e.isTrusted && say({ liner: "pressed" });
    window.addEventListener("pointerdown", press, true);
    // Open there, pressed in the chat from before the move: back to waiting for the server.
    const there = () => setReading(null);
    window.addEventListener(GO_PLACE, there);
    return () => {
      window.removeEventListener("message", hear);
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener(GO_PLACE, there);
    };
  }, []);
  // What it shows, told as the page comes up (also after it loaded again) and with every change.
  const told = JSON.stringify({ show, sidebar, keys });
  useEffect(() => {
    if (up) say({ liner: "show", ...(JSON.parse(told) as { show: Show; sidebar: boolean; keys: unknown[] }) });
  }, [up, told]);
  // The keyboard goes into the chat as it opens, as it does for a bot of this Mac's, unless it is in something else by then.
  useEffect(() => {
    const a = document.activeElement;
    if (at.ready && (!a || a === document.body || a.closest(".lc-side"))) frame.current?.contentWindow?.focus();
  }, [at.ready, show.bot]);

  const link = useEngine((s) => s.serverLinks[server.id]);
  const connected = useEngine((s) => s.connected);
  const box = useBox(server.id);
  // Shown once it answered, and kept: a server that drops later says so in its own page, over the chat as it stands.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (at.ready) (setShown(true), setReading(null));
  }, [at.ready]);
  // Its row in the list follows what is done here: read more often while its page is up (server-bots.ts reads every server now and then).
  useEffect(() => {
    if (!at.ready) return;
    const t = window.setInterval(() => document.visibilityState === "visible" && readServerBots(server.id), ROW_MS);
    return () => clearInterval(t);
  }, [at.ready, server.id]);
  // While the lists dim, the page stands over the dim (server-page.css). Taken off as the page goes too, with a dialog still open in it.
  useLayoutEffect(() => {
    const app = over ? document.querySelector(".lc-app") : null;
    app?.setAttribute("data-srv-dim", "");
    return () => app?.removeAttribute("data-srv-dim");
  }, [over]);
  // Something else opened in the window is asked of a bot's settings that are up in the page, there, in their own window.
  useEffect(() => {
    if (!at.ready) return;
    const leaves = (e: Event) => frame.current?.contentWindow && !leaveBotSettings(frame.current.contentWindow) && e.preventDefault();
    // And Escape on the window's lists goes back a step in them, as in those of a bot that lives here.
    const back = (e: KeyboardEvent) => frame.current?.contentWindow && escapeBeside(e, document) && stepBotSettings(frame.current.contentWindow) && (e.preventDefault(), e.stopPropagation());
    window.addEventListener(LEAVE, leaves);
    document.addEventListener("keydown", back);
    return () => (window.removeEventListener(LEAVE, leaves), document.removeEventListener("keydown", back));
  }, [at.ready]);
  const name = bot?.name ?? "This bot";
  const app = document.querySelector(".lc-app");
  const what = serverShows({ shown, gone: at.gone, reading });
  if (what === "before") return before;
  return (
    <div className="lc-srvp" data-on={what === "frame" || undefined}>
      <iframe ref={frame} key={server.id} className={SERVER_FRAME} src={placeUrl(server.id)} title={`${name}, on ${server.name}`} />
      {/* The rest of the window dims with the page's own dialog, which dims the page itself. */}
      {over && app && createPortal(<i className="lc-srvp-dim" aria-hidden />, app)}
      {bar.map((b, i) => (
        <i key={i} className="lc-srvp-bar" data-hole={b.hole} style={{ left: b.x, top: b.y, width: b.w, height: b.h }} aria-hidden />
      ))}
      {/* The link's own word: the page's stream can take most of a minute to notice that nothing comes any more. */}
      {what === "frame" && connected && link && link.state !== "connected" && !link.resting && (
        <div className="lc-offline lc-srvp-lost" role="status" title={link.error}>
          <span className="l-shimmer">Reconnecting to {server.name}</span>
        </div>
      )}
      {what !== "frame" && (
        <div className="lc-srvp-wait lc-session lc-botchat lc-onebot" style={bot && ({ "--lc-bot-tint": tintColour(bot.face.tint) } as CSSProperties)}>
          <header className="lc-top lc-bc-top" data-drag>
            <span className="lc-bc-side" data-drag />
            <h1 className="l-sr-only">{name}</h1>
            <span className="lc-bc-pill">
              {bot && <BotFace face={bot.face} who={bot.id} size={20} />}
              <span className="lc-bc-pn">{name}</span>
              <ServerChip name={server.name} instabox={Boolean(box)} />
            </span>
            <span className="lc-bc-side" data-drag />
          </header>
          {what === "gone" ? (
            <Gone name={name} server={server.name} botId={show.bot} known={Boolean(before)} onRead={before ? () => setReading(show.bot) : undefined} />
          ) : box && sleeps(box) ? (
            <Asleep key={box.id} name={server.name} serverId={server.id} why={rests(box) ? box.why : undefined} onRead={before ? () => setReading(show.bot) : undefined} />
          ) : (
            <Waits name={server.name} link={link} mac={connected} onRead={before ? () => setReading(show.bot) : undefined} />
          )}
        </div>
      )}
    </div>
  );
}

/** What goes on while the server hasn't answered yet, in a sentence, with what can be done meanwhile once it takes long. */
function Waits({ name, link, mac, onRead }: { name: string; link: Parameters<typeof awayWords>[1]; mac: boolean; onRead?: () => void }) {
  const [since] = useState(() => Date.now());
  const [now, setNow] = useState(since);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const w = awayWords(name, link, mac, now - since);
  // The first moments of a server that is there show nothing: the chat is about to come.
  if (w.working && !w.line && now - since < 1000) return <div className="lc-srvp-say" />;
  return (
    <div className="lc-srvp-say" role="status">
      <b>{w.title}</b>
      {w.line && <p>{w.line}</p>}
      {(!w.working || w.line) && (
        <span className="lc-srvp-acts">
          {onRead && (
            <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={onRead}>
              Read its chat from before it moved
            </button>
          )}
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={() => openBotPlaces()}>
            Where bots live
          </button>
        </span>
      )}
    </div>
  );
}

/** An Instabox computer that sleeps, and whose bot's chat this Mac has no copy of: opening it needs the computer awake, so that is the person's press, never this page's own doing. */
function Asleep({ name, serverId, why, onRead }: { name: string; serverId: string; why?: string; onRead?: () => void }) {
  const [busy, setBusy] = useState(false);
  // Its chat as last read mostly comes in a moment, and then stands here in place of this.
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setLate(true), 1200);
    return () => clearTimeout(t);
  }, []);
  const wake = () => {
    setBusy(true);
    void wakeServer(serverId)
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  if (!late) return <div className="lc-srvp-say" />;
  return (
    <div className="lc-srvp-say" role="status">
      <b>{busy ? `Waking ${name}` : `${name} is asleep`}</b>
      <p>{why ?? "Its files are kept. The chat opens once it is awake."}</p>
      <span className="lc-srvp-acts">
        {onRead && (
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={onRead}>
            Read its chat from before it moved
          </button>
        )}
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy || Boolean(why)} aria-busy={busy || undefined} onClick={wake}>
          Wake it
        </button>
      </span>
    </div>
  );
}

/** The server answered and has no such bot: it was deleted there. This Mac's row of it goes on your press. */
function Gone({ name, server, botId, known, onRead }: { name: string; server: string; botId: string; known: boolean; onRead?: () => void }) {
  const [busy, setBusy] = useState(false);
  const act = (work: () => Promise<unknown>) => () => {
    setBusy(true);
    void work()
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="lc-srvp-say" role="status">
      <b>{`${name} isn't on ${server} any more`}</b>
      <p>{known ? `It was deleted there, or ${server} was set up afresh. This Mac still has it as it was before it moved.` : "It was deleted there."}</p>
      {known && (
        <span className="lc-srvp-acts">
          {onRead && (
            <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={onRead}>
              Read that chat
            </button>
          )}
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={act(() => rpc("bots.remove", { id: botId }))}>
            Take it off the list
          </button>
          <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={busy} onClick={act(() => rpcMac("servers.wakeHere", { botId }))}>
            Wake it on this Mac
          </button>
        </span>
      )}
    </div>
  );
}
