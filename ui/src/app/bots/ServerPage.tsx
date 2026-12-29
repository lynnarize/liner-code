/*
  A bot that lives on your server, in the window's own page (App.tsx, and a bot's own window, BotWindow.tsx): the window stays this
  Mac's, with its lists, and the chat, the profile and the sessions that bot runs there are a page of that server's, in a frame here
  (ServerFrame.tsx; place.ts says why two pages, server-page.ts what they say to each other). The frame talks to that server alone.

  The page of the computer your bots live on is loaded before it is asked for (server-frames.ts), so its chat is mostly there at once. Where it
  isn't, the chat as this Mac last had it stands here with its box till the page is up, however long that takes (Opening.tsx): it opens like any
  other and nothing jumps, its last line says that what is new isn't there yet, and what is being written goes on in the page. Of a bot that was
  made there this Mac has no chat: its name stands in the top row with the server's beside it, over a plain sentence on what is going on. A bot that was deleted there can be taken off this Mac's list.
  A bot's settings opened there stand over its chat, in the frame, and the lists beside it work on; what is opened from those is asked of
  them there. While a dialog is open in the frame the rest of the
  window dims with it, a press anywhere else closes the frame's menus and one in the frame closes the window's, and the window's
  shortcuts work from it. Styles: server-page.css.
*/
import { Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import type { Bot, BotServer } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { ConfirmDialog } from "../system";
import { keepShown, rereadDraft } from "../Composer";
import { getState, GO_PLACE, readServerBots, readServers, rpc, rpcMac, takeAlwaysOn, useEngine } from "../engine";
import { tr } from "../lang.ts";
import { askTitle } from "./apps/tool-title.ts";
import * as os from "../os";
import { AWAY_SAY_MS, awayWords } from "../place";
import { comesUp } from "./always-words";
import { copyHere, goesForGood } from "./backup-words";
import { BotFace } from "./Face";
import { DeskSetUp } from "./desk/DeskSetUp";
import { tintColour } from "./faces";
import { atItsEnd, pageGoes } from "./at-its-end";
import { askMove } from "./MoveBot";
import { sentSeen } from "./Moving";
import { Opening, type Opens } from "./Opening";
import { openBotPlaces } from "./places-nav";
import { leaveFrame, pageRests, sayTo, takeFrame, type Frame } from "./server-frames";
import { serverShows, TAKE_DRAFT, TAKE_KEYS, type Bar, type Show, type ToPage, type ToWindow } from "./server-page";
import { ServerChip } from "./ServerChip";
import { escapeBeside, LEAVE, leaveBotSettings, stepBotSettings } from "./settings/over-window";
import { useBox, wakeServer } from "../settings/InstaboxParts";
import { rests, sleeps } from "../settings/instabox-words.ts";
import "./bots.css";
import "./bot-page.css";
import "./server-page.css";

const NO_KEYS: never[] = [];
const ROW_MS = 4000;
/** How long a page that is loaded may take to show a bot before the chat stands here in its place: longer than it mostly needs, and too short to be seen. */
const SOON_MS = 120;

export function ServerPage({ server, show, bot, before, sidebar, onShow, onGo }: { server: BotServer; show: Show; /** This Mac's own record of the bot, or its row's name and face. */ bot: Pick<Bot, "id" | "name" | "face"> | undefined; /** Its chat as it was here before it moved, to read while the server can't be reached. */ before?: ReactNode; sidebar: boolean; onShow: (s: Show) => void; /** A bot that lives elsewhere. */ onGo: (place: string, botId: string) => void }) {
  const slot = useRef<HTMLDivElement>(null);
  const kept = useRef<Frame | null>(null);
  const page = () => kept.current?.el.contentWindow ?? null;
  const [up, setUp] = useState(0);
  const [at, setAt] = useState({ ready: false, gone: false });
  const [over, setOver] = useState(false);
  // Giving that server's bots computers was asked for in its page (desk/DeskRow.tsx).
  const [gives, setGives] = useState(false);
  const [bar, setBar] = useState<Bar[]>([]);
  // The bot whose chat from before it moved is read now: another one's page starts without.
  const [readingOf, setReading] = useState<string | null>(null);
  const reading = readingOf === show.bot;
  // Shown once it answered, and kept: a server that drops later says so in its own page, over the chat as it stands.
  const [shown, setShown] = useState(false);
  const keys = useEngine((s) => s.settings.keybindings) ?? NO_KEYS;
  const notify = useEngine((s) => s.settings.notify);
  const say = (m: ToPage) => sayTo(kept.current ?? undefined, m);

  const on = useRef({ onShow, onGo, notify, bot, shows: show.bot });
  on.current = { onShow, onGo, notify, bot, shows: show.bot };
  // The frame is put in its place before anything is painted, with what its page said of itself so far, and goes back as this goes.
  useLayoutEffect(() => {
    const f = takeFrame(server.id, slot.current!);
    kept.current = f;
    f.hear = (m: ToWindow) => {
      if (m.liner === "up") (setUp((n) => n + 1), setOver(false));
      // Drawn within this, so a letter typed into the chat that stands here is in its box by then, or comes after, and never in between.
      else if (m.liner === "state") flushSync(() => (setAt({ ready: m.ready, gone: m.gone }), m.ready && (setShown(true), setReading(null))));
      else if (m.liner === "open") on.current.onShow(m.show);
      else if (m.liner === "window") openBotPlaces({ add: m.ask === "places-add" });
      else if (m.liner === "settings") window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: m.place }));
      // Back to this Mac: the pop-up is the window's, over everything, and names the bot this page is of.
      else if (m.liner === "move" && on.current.bot?.id === m.bot) askMove({ bot: on.current.bot, serverId: server.id, dir: "from" });
      // Always on, switched off there: this Mac's engine brings it back, at a quiet moment. Or on again before that.
      else if ((m.liner === "off" || m.liner === "on") && on.current.bot?.id === m.bot) void (m.liner === "on" ? rpcMac("alwaysOn.on", { botId: m.bot }) : rpcMac("alwaysOn.off", { botId: m.bot })).then((r) => (takeAlwaysOn(r), readServers()), (e: unknown) => toast.error(e instanceof Error ? e.message : String(e)));
      else if (m.liner === "desk") setGives(true);
      else if (m.liner === "go") on.current.onGo(m.place, m.bot);
      else if (m.liner === "over") setOver(m.on);
      else if (m.liner === "bar") setBar(m.bar);
      // It is on screen here: told only while the window isn't the one in front.
      else if (m.liner === "notice" && on.current.notify && !document.hasFocus()) bridge.notify(tr(m.title, "EngineEvent.title"), askTitle(tr(m.body, "EngineEvent.body")), undefined, true);
    };
    setUp(f.now.up);
    setAt({ ready: f.now.ready, gone: f.now.gone });
    setOver(f.now.over);
    setBar(f.now.bar);
    return () => ((kept.current = null), pageGoes(on.current.shows), leaveFrame(f));
  }, []);
  useEffect(() => {
    // A press in the window's lists closes what is open in the page, which hears no press outside itself.
    const press = (e: PointerEvent) => e.isTrusted && say({ liner: "pressed" });
    window.addEventListener("pointerdown", press, true);
    // Open there, pressed in the chat from before the move: back to waiting for the server.
    const there = () => setReading(null);
    window.addEventListener(GO_PLACE, there);
    return () => {
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener(GO_PLACE, there);
    };
  }, []);
  // What it shows, told as the page comes up (also after it loaded again) and with every change.
  const told = JSON.stringify({ show, sidebar, keys });
  useEffect(() => {
    if (up) say({ liner: "show", ...(JSON.parse(told) as { show: Show; sidebar: boolean; keys: unknown[] }) });
  }, [up, told]);
  // The keyboard goes into the chat as it opens, as it does for a bot of this Mac's, unless it is in something else by then: the box of the copy
  // that stands here, too. The page has it as soon as its box is there, a moment before it is seen, so no letter of a quick hand is lost.
  useEffect(() => {
    const a = document.activeElement;
    if (up && (!a || a === document.body || a === kept.current?.el || a.closest(".lc-side"))) (page()?.focus(), page()?.dispatchEvent(new Event(TAKE_KEYS)));
  }, [up, at.ready, show.bot]);

  const link = useEngine((s) => s.serverLinks[server.id]);
  const connected = useEngine((s) => s.connected);
  const box = useBox(server.id);
  useEffect(() => {
    if (at.ready) (setShown(true), setReading(null));
  }, [at.ready]);
  // Its row in the list follows what is done here: read more often while its page is up (server-bots.ts reads every server now and then).
  useEffect(() => {
    if (!at.ready) return;
    const t = window.setInterval(() => document.visibilityState === "visible" && readServerBots(server.id, true), ROW_MS);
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
    const leaves = (e: Event) => {
      const w = page();
      if (w && !leaveBotSettings(w)) e.preventDefault();
    };
    // And Escape on the window's lists goes back a step in them, as in those of a bot that lives here.
    const back = (e: KeyboardEvent) => {
      const w = page();
      if (w && escapeBeside(e, document) && stepBotSettings(w)) (e.preventDefault(), e.stopPropagation());
    };
    window.addEventListener(LEAVE, leaves);
    document.addEventListener("keydown", back);
    return () => (window.removeEventListener(LEAVE, leaves), document.removeEventListener("keydown", back));
  }, [at.ready]);
  const name = bot?.name ?? "This bot";
  const app = document.querySelector(".lc-app");
  useEffect(() => void (kept.current && (kept.current.el.title = `${name}, on ${server.name}`)), [name, server.name]);
  const what = serverShows({ shown, gone: at.gone, reading });
  // Its chat as this Mac last had it, in the page's place till that is up: at once where the page has to load, or the bot came here a moment
  // ago, and else only once a moment passed, which one that is loaded doesn't need.
  const came = useEngine((s) => Boolean(comesUp(s.moves, show.bot, Date.now())));
  const [slow, setSlow] = useState(() => !pageRests(server.id));
  const [long, setLong] = useState(false);
  const waits = what === "waits";
  useEffect(() => {
    setLong(false);
    if (!waits) return setSlow(false);
    const t = [window.setTimeout(() => setSlow(true), SOON_MS), window.setTimeout(() => setLong(true), AWAY_SAY_MS)];
    return () => t.forEach((x) => clearTimeout(x));
  }, [waits, show.bot]);
  // For as long as the page doesn't come it stands, with its box and what was just sent, and its last line says how that computer is.
  const stands = waits && Boolean(before) && (came || slow);
  const how = awayWords(server.name, link, connected, long ? AWAY_SAY_MS : 0);
  const asleep = box && sleeps(box) ? box : undefined;
  // One that sleeps is answered for by what was last read of it (engine/src/instabox/last.ts), in a moment: only where there is none is it said.
  const [dozes, setDozes] = useState(false);
  useEffect(() => {
    if (!waits || !asleep) return setDozes(false);
    const t = window.setTimeout(() => setDozes(true), 1200);
    return () => clearTimeout(t);
  }, [waits, Boolean(asleep), show.bot]);
  const opens: Opens = { id: server.id, name: server.name, ...(asleep ? (dozes ? { away: { title: `${server.name} is asleep`, line: rests(asleep) ? asleep.why : undefined, wakes: !rests(asleep) } } : {}) : how.working && !how.line ? {} : { away: { title: how.title, line: how.line, sends: connected } }) };
  // The box this one takes the place of kept its last letters only as it went, which is after this one was drawn with those before them.
  useEffect(() => {
    // Right after this, as nothing can be drawn at once from inside an effect.
    if (stands) queueMicrotask(() => rereadDraft(getState().bots.find((b) => b.id === show.bot)?.threadId ?? ""));
  }, []);
  // And it stands at its newest message, as the page will, from when its messages are read.
  const stand = useRef<HTMLDivElement>(null);
  const read = useEngine((s) => s.items[s.bots.find((b) => b.id === show.bot)?.threadId ?? ""] !== undefined);
  useLayoutEffect(() => (stands && read && stand.current ? atItsEnd(stand.current) : undefined), [stands, read, show.bot]);
  const stood = useRef(false);
  useLayoutEffect(() => {
    // What was being written there is the page's now, and so is the keyboard, unless it is in something else: in the same moment, so no letter falls between the two.
    if (what === "frame" && stood.current) {
      keepShown(getState().bots.find((b) => b.id === show.bot)?.threadId ?? "");
      page()?.dispatchEvent(new Event(TAKE_DRAFT));
      if (!document.activeElement || document.activeElement === document.body) (page()?.focus(), page()?.dispatchEvent(new Event(TAKE_KEYS)));
    }
    stood.current = stands;
    if (what === "frame") sentSeen(show.bot);
  }, [what, stands, show.bot]);
  return (
    <div className="lc-srvp" data-on={what === "frame" || undefined}>
      <div ref={slot} className="lc-srvp-slot" />
      {/* The rest of the window dims with the page's own dialog, which dims the page itself. */}
      {over && app && createPortal(<i className="lc-srvp-dim" aria-hidden />, app)}
      {gives && <DeskSetUp server={server} onClose={() => setGives(false)} />}
      {bar.map((b, i) => (
        <i key={i} className="lc-srvp-bar" data-hole={b.hole} style={{ left: b.x, top: b.y, width: b.w, height: b.h }} aria-hidden />
      ))}
      {/* The link's own word: the page's stream can take most of a minute to notice that nothing comes any more. */}
      {what === "frame" && connected && link && link.state !== "connected" && !link.resting && (
        <div className="lc-offline lc-srvp-lost" role="status" title={link.error}>
          <span className="l-shimmer">Reconnecting to {server.name}</span>
        </div>
      )}
      {stands && (
        <div ref={stand} className="lc-srvp-came">
          {/* A wait of its own for its code: one further out would put this page away meanwhile, and its frame with it. */}
          <Suspense fallback={null}>
            <Opening.Provider value={opens}>{before}</Opening.Provider>
          </Suspense>
        </div>
      )}
      {what === "before" && (
        <div className="lc-srvp-came">
          <Suspense fallback={null}>{before}</Suspense>
        </div>
      )}
      {(what === "gone" || (waits && !stands)) && (
        <div className="lc-srvp-wait lc-session lc-botchat lc-onebot" style={bot && ({ "--lc-bot-tint": tintColour(bot.face.tint) } as CSSProperties)}>
          <header className="lc-top lc-bc-top" data-drag>
            <span className="lc-bc-side" data-drag />
            <h1 className="l-sr-only">{name}</h1>
            <span className="lc-bc-pill">
              {bot && <BotFace face={bot.face} who={bot.id} size={20} />}
              <span className="lc-bc-pn">{name}</span>
              <ServerChip id={server.id} name={server.name} instabox={Boolean(box)} />
            </span>
            <span className="lc-bc-side" data-drag />
          </header>
          {what === "gone" ? (
            <Gone name={name} server={server.name} botId={show.bot} known={Boolean(before)} onRead={before ? () => setReading(show.bot) : undefined} />
          ) : box && sleeps(box) ? (
            <Asleep key={box.id} name={server.name} serverId={server.id} why={rests(box) ? box.why : undefined} />
          ) : (
            <Waits name={server.name} link={link} mac={connected} />
          )}
        </div>
      )}
    </div>
  );
}

/** What goes on while the server hasn't answered yet, of a bot this Mac has no copy of the chat of: in a sentence, with what can be done meanwhile once it takes long. */
function Waits({ name, link, mac }: { name: string; link: Parameters<typeof awayWords>[1]; mac: boolean }) {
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
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={() => openBotPlaces()}>
            Where bots live
          </button>
        </span>
      )}
    </div>
  );
}

/** An Instabox computer that sleeps, and whose bot's chat this Mac has no copy of: opening it needs the computer awake, so that is the person's press, never this page's own doing. */
function Asleep({ name, serverId, why }: { name: string; serverId: string; why?: string }) {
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
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy || Boolean(why)} aria-busy={busy || undefined} onClick={wake}>
          Wake it
        </button>
      </span>
    </div>
  );
}

/** The server answered and has no such bot: it was deleted there. This Mac's row of it goes on your press. */
function Gone({ name, server, botId, known, onRead }: { name: string; server: string; botId: string; known: boolean; onRead?: () => void }) {
  const moved = useEngine((s) => s.bots.find((b) => b.id === botId)?.lives?.at);
  const at = useEngine((s) => s.backups?.find((b) => b.botId === botId)?.at);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const act = (work: () => Promise<unknown>) => () => {
    setBusy(true);
    void work()
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="lc-srvp-say" role="status">
      <b>{`${name} isn't on ${server} any more`}</b>
      <p>{known || at !== undefined ? `It was deleted there, or ${server} was set up afresh. ${copyHere({ at, moved }, os.Here, Date.now())}.` : "It was deleted there."}</p>
      {(known || at !== undefined) && (
        <span className="lc-srvp-acts">
          {onRead && (
            <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={onRead}>
              {at === undefined ? "Read that chat" : "Read the chat from before it moved"}
            </button>
          )}
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => setSure(true)}>
            Take it off the list
          </button>
          <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={busy} onClick={act(() => rpcMac("servers.wakeHere", { botId }))}>
            {`Wake it on ${os.here}`}
          </button>
        </span>
      )}
      {sure && <ConfirmDialog title={`Take ${name} off the list?`} description={goesForGood({ chat: known, backups: at !== undefined }, os.here)} confirm="Take it off" onConfirm={(done) => (done(), act(() => rpc("bots.remove", { id: botId }))())} onClose={() => setSure(false)} />}
    </div>
  );
}
