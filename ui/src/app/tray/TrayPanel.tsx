/*
  The panel under the menu bar item (tray-window.ts says how the page knows it is one): what needs you, with its answers in it, then
  what works, each with Stop, then the switch that keeps this computer awake, Open Liner Code and Quit. The rows are Inbox's own
  (InboxWaits.tsx), so an answer here is the one the session's own button gives, a command is shown whole or not answered here, and
  nothing moves under the pointer. Whatever opens, opens in the app's window, and the shell puts the panel away as that comes forward.
  Like a bot's own window it writes over none of the app window's choices, and leaves the Dock, the menu bar and notices to it.
  The shell makes the panel as tall as this page says it is, up to what the screen has room for; past that the list scrolls.
  Styles: tray.css (class prefix lc-mbar-).
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Thread } from "@contracts";
import { toast, Toaster } from "@liner/components/toast/toast";
import { openSession } from "../Addon";
import { bridge } from "../bridge";
import { askMain } from "../bots/bot-window.ts";
import { BotFace } from "../bots/Face";
import { useThere } from "../bots/server-bots";
import { botById, jobLine } from "../bots/words";
import { getState, GO_PLACE, readServerBots, rpc, threadOf, useEngine } from "../engine";
import { I } from "../icons";
import { WaitList } from "../InboxWaits";
import { rowWords, SideSign } from "../SideList";
import { NamedSwitch } from "../ui";
import { useWindowStart } from "../window-start";
import { farChat, trayHead, trayLists } from "./tray-window.ts";
import "../inbox.css";
import "./tray.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const none = () => {};
/** The most its first height waits for what is asked. */
const FIRST_MS = 600;

export function TrayPanel() {
  useWindowStart();
  const ready = useEngine((s) => s.ready);
  const connected = useEngine((s) => s.connected);
  const threads = useEngine((s) => s.threads);
  const chats = useEngine((s) => s.chats);
  const bots = useEngine((s) => s.bots);
  const botTasks = useEngine((s) => s.botTasks);
  const botPlans = useEngine((s) => s.botPlans);
  const botTalks = useEngine((s) => s.botTalks);
  const botRoutines = useEngine((s) => s.botRoutines);
  const botGroups = useEngine((s) => s.botGroups);
  const keepAwake = useEngine((s) => s.settings.keepAwake !== false);
  const there = useThere();
  const { needs, working } = useMemo(() => trayLists({ threads, chats, bots, botTasks, botPlans, botTalks, botRoutines, botGroups, there }), [threads, chats, bots, botTasks, botPlans, botTalks, botRoutines, botGroups, there]);

  // What a row opens is a page of the app's window, which comes forward for it.
  const known = useRef(there);
  known.current = there;
  useEffect(() => {
    const open = (e: Event) => {
      const command = askMain(e.type, (e as CustomEvent<unknown>).detail, undefined);
      if (command) bridge.inMain(command);
    };
    const go = (e: Event) => {
      const { place, open: what } = (e as CustomEvent<{ place: string; open: { id: string } }>).detail;
      const chat = farChat(known.current, place, what.id);
      if (chat) bridge.inMain(`open:${chat}`);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && bridge.tray.hide();
    window.addEventListener("lc:open-session", open);
    window.addEventListener(GO_PLACE, go);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("lc:open-session", open);
      window.removeEventListener(GO_PLACE, go);
      window.removeEventListener("keydown", esc);
    };
  }, []);

  // The bots on your servers are read as the panel opens: the app's own window reads them for itself alone.
  const servers = useEngine((s) => s.servers);
  const links = useEngine((s) => s.serverLinks);
  const linked = servers.filter((x) => links[x.id]?.state === "connected").map((x) => x.id).join(",");
  useEffect(() => {
    if (!linked) return;
    const read = () => document.visibilityState === "visible" && linked.split(",").forEach((id) => getState().serverLinks[id]?.state === "connected" && readServerBots(id));
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [linked]);

  // What is asked is read as the panel opens (InboxWaits.tsx), so its first height waits a moment for it, or it would open short and jump.
  const read = useEngine((s) => needs.every((r) => !r.threadId || threadOf(s, r.threadId)?.status !== "waiting" || s.items[r.threadId]));
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(() => setWaited(true), FIRST_MS);
    return () => window.clearTimeout(t);
  }, [ready]);
  const drawn = useRef(false);
  drawn.current ||= ready && (read || waited);

  // As tall as what is in it: the head and the foot, and the whole of the list, however much of that shows.
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const [b, l, i] = [box.current, list.current, inner.current];
    if (!b || !l || !i || !drawn.current) return;
    let last = 0;
    const say = () => {
      const rest = [...b.children].reduce((n, x) => n + (x === l ? 0 : (x as HTMLElement).offsetHeight), 0);
      const tall = Math.ceil(rest + i.offsetHeight);
      if (tall !== last) bridge.tray.height((last = tall));
    };
    const ro = new ResizeObserver(say);
    for (const x of [...b.children, i]) ro.observe(x);
    say();
    return () => ro.disconnect();
  }, [drawn.current]);

  if (!ready) return <div className="lc-mbar" role="status" aria-label="Opening" />;
  return (
    <div className="lc-mbar" role="dialog" aria-label="Liner Code">
      <div ref={box} className="lc-mbar-in">
        <header className="lc-mbar-head">
          <h1>{trayHead(needs.length, working.length)}</h1>
          {working.length > 0 && <span>{working.length} working</span>}
        </header>
        <div ref={list} className="lc-mbar-list">
          <div ref={inner} className="lc-mbar-rows">
            {needs.length > 0 && <WaitList rows={needs} bar onItem={none} />}
            {working.length > 0 && (
              <section aria-labelledby={needs.length > 0 ? "lc-mbar-work" : undefined} aria-label={needs.length > 0 ? undefined : "Working"}>
                {needs.length > 0 && <h2 id="lc-mbar-work">Working</h2>}
                <ul className="lc-mbar-work">
                  {working.map((t) => (
                    <Works key={t.id} t={t} />
                  ))}
                </ul>
              </section>
            )}
            {needs.length + working.length === 0 && <p className="lc-mbar-none">Sessions and bots that work or need you show here.</p>}
          </div>
        </div>
        <footer className="lc-mbar-foot">
          <label className="lc-mbar-awake">
            <span>Keep awake while working</span>
            <NamedSwitch name="Keep awake while working" checked={keepAwake} onCheckedChange={(on) => void rpc("settings.save", { keepAwake: on }).catch(fail)} />
          </label>
          <div className="lc-mbar-acts">
            <button type="button" className="lc-btn l-focus" data-kind="plain" onClick={() => bridge.tray.open()}>
              Open Liner Code
            </button>
            <button type="button" className="lc-btn l-focus" data-kind="ghost" aria-label="Quit Liner Code" onClick={() => bridge.tray.quit()}>
              Quit
            </button>
          </div>
        </footer>
      </div>
      {!connected && (
        <div className="lc-offline" role="status">
          <span className="l-shimmer">Reconnecting to the engine</span>
        </div>
      )}
      <Toaster className="lc-toaster" />
    </div>
  );
}

/** A session or a bot at work: what it is doing now, and Stop. */
function Works({ t }: { t: Thread }) {
  const bot = useEngine((s) => (t.bot ? botById(s.bots, t.bot) : undefined));
  const project = useEngine((s) => (t.bot ? undefined : s.projects.find((p) => p.id === t.projectId)?.name));
  const where = bot ? jobLine(bot.job) : project;
  const doing = rowWords(t, { busy: true, agents: t.agentsAtWork }).text;
  return (
    <li className="lc-mbar-row">
      <button type="button" className="lc-mbar-go l-focus" onClick={() => openSession(t.id)}>
        <span className="lc-mbar-mark">{bot ? <BotFace face={bot.face} who={bot.id} state="working" size={20} /> : <SideSign state="working" />}</span>
        <span className="lc-mbar-words">
          <span className="lc-mbar-t">{t.title}</span>
          <span className="lc-mbar-s">{[where, doing].filter(Boolean).join(" · ")}</span>
        </span>
      </button>
      <button type="button" className="lc-ib lc-mbar-stop l-focus" aria-label={`Stop ${t.title}`} title="Stop" onClick={() => void rpc("thread.stop", { id: t.id }).catch(fail)}>
        <I.stop size={16} />
      </button>
    </li>
  );
}
