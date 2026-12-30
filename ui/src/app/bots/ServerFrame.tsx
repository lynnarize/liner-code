/*
  A server's page: the app inside the frame the window shows a server's bot in (ServerPage.tsx; place.ts says why). It talks to that
  one server's engine and draws what the window asks for: a bot's chat with its profile, a session it runs there with its panels,
  that server's usage, and over them that server's own Settings and New bot. What is the window's (Where bots live, the Move pop-up,
  a bot of another computer, a notice) it asks the window for, in the words of server-page.ts. It draws no lists and no ground: the
  sheet, and what is behind it, are the window's.

  The window's shortcuts work from here: a press with Command (or Ctrl) that nothing here took is made again in the window, and what
  the window took is no longer this page's. The person's shortcuts are this Mac's settings, so the window hands them over; this
  server's own are never read for it.

  Kept loaded out of sight (server-frames.ts) it shows no bot: it has the server's list and the newest chats read, so the one that is opened is
  there at once, and asks this Mac's engine nothing meanwhile.
*/
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { AgentProfile, KeyBinding } from "@contracts";
import { Toaster, toast } from "@liner/components/toast/toast";
import { startAgentBrowser } from "../agentBrowser";
import { Boundary } from "../Boundary";
import { lazyAgain } from "../early";
import { rereadDraft } from "../Composer";
import { openTab } from "../dock";
import { getState, GO_PLACE, herePlace, loadItems, onNotify, useEngine, watchMac } from "../engine";
import { wordWrite } from "../kept.ts";
import { setBindings } from "../keymap";
import { entering } from "../look";
import { anyModal, butPages, MODAL } from "../menu-keys";
import { noPagesWords, onThisComputer } from "../place.ts";
import { keepDock, keptDock, type Tab } from "../Surfaces";
import { Tips } from "../Tips";
import { useWindowStart } from "../window-start";
import { watchHere } from "./away-time";
import { BotChat, BotWaits } from "./BotChat";
import { PLACES_EVENT } from "./places-nav";
import { atItsEnd } from "./at-its-end";
import { macPlace, offMiddle, readToPage, sameShow, TAKE_DRAFT, TAKE_KEYS, TO_PAGE, windowsKey, type Bar, type Show } from "./server-page";
import { tell } from "./tell";
import "./server-page.css";

const Session = lazyAgain(() => import("../Session").then((m) => m.Session));
const Usage = lazyAgain(() => import("../Usage").then((m) => m.Usage));
const Settings = lazyAgain(() => import("../Settings").then((m) => m.Settings));
const AgentDialog = lazyAgain(() => import("../AgentDialog").then((m) => m.AgentDialog));
const NewBot = lazyAgain(() => import("./NewBot").then((m) => m.NewBot));
const AppAsk = lazyAgain(() => import("../AppAsk").then((m) => m.AppAsk));

const none = () => {};
/** How many chats are read ahead. */
const READ_AHEAD = 4;
/** What stands over the page and holds the keyboard or the eye: a dialog, a menu, Settings. */
const DIM = "dialog[open]:not([data-closing]), .lc-st-pop:not([data-closing])";

export function ServerFrame() {
  useWindowStart();
  const ready = useEngine((s) => s.ready);
  const connected = useEngine((s) => s.connected);
  // An Instabox computer nothing uses now has its line down on purpose: its chat says so, and nothing is being mended.
  const resting = useEngine((s) => s.serverLinks[herePlace]?.resting === true);
  const name = useEngine((s) => s.servers.find((x) => x.id === s.place)?.name ?? s.server?.name ?? "your server");
  const [show, setShow] = useState<Show | null>(null);
  const [sidebar, setSidebar] = useState(true);
  const [settings, setSettings] = useState(false);
  const [making, setMaking] = useState<{ edit?: string } | null>(null);
  const [agent, setAgent] = useState<{ agent?: AgentProfile } | null>(null);
  const bots = useEngine((s) => s.bots);
  const bot = bots.find((b) => b.id === show?.bot && !b.retired);
  const chat = useEngine((s) => (bot ? s.chats.find((c) => c.id === bot.threadId) : undefined));
  const thread = useEngine((s) => (show?.page?.kind === "session" ? s.threads.find((t) => t.id === (show.page as { id: string }).id) : undefined));
  // One just made comes in a moment after the window was asked to show it: it is missing only once that has passed.
  const missing = ready && Boolean(show) && !bot;
  const [gone, setGone] = useState(false);
  useEffect(() => {
    setGone(false);
    if (!missing) return;
    const t = window.setTimeout(() => setGone(true), 1500);
    return () => clearTimeout(t);
  }, [missing, show?.bot]);

  // Its chat is waited for a moment too, so the page comes up with it and not as a blank one that fills.
  const [late, setLate] = useState(false);
  const loaded = useEngine((s) => !bot || Boolean(show?.page) || s.items[bot.threadId] !== undefined);
  useEffect(() => {
    if (!bot || loaded) return;
    const t = window.setTimeout(() => setLate(true), 1200);
    return () => clearTimeout(t);
  }, [Boolean(bot), loaded]);
  // And till it stands at its newest message: a long chat finds its height as it is laid out, and would be seen to run down to its end.
  const [laid, setLaid] = useState<string>();
  const drawn = ready && (loaded || late);
  const page = Boolean(show?.page);
  useEffect(() => {
    if (!bot) return setLaid(undefined);
    if (drawn && !page) return atItsEnd(document, () => setLaid(bot.id));
  }, [drawn, bot?.id, page]);
  const up = bot ? drawn && (page || laid === bot.id) : ready && gone;
  const rests = !show;
  useEffect(() => watchMac(!rests), [rests]);
  // The chats most likely to be opened next, one after the other: while it waits for a bot to show, and after the one that shows.
  useEffect(() => {
    if (!ready || !loaded) return;
    let on = true;
    void (async () => {
      const s = getState();
      const chats = s.bots.filter((b) => !b.retired).flatMap((b) => s.chats.find((c) => c.id === b.threadId) ?? []);
      for (const c of chats.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, READ_AHEAD)) if (on && !getState().items[c.id]) await loadItems(c.id).catch(() => {});
    })();
    return () => void (on = false);
  }, [ready, loaded, show?.bot]);
  useEffect(() => tell({ liner: "state", ready: up, gone }), [up, gone]);

  useEffect(() => {
    document.documentElement.dataset.framed = "";
    const hear = (e: Event) => {
      const m = readToPage((e as CustomEvent<unknown>).detail);
      if (m?.liner === "pressed") return void document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      // Out of sight, and still loaded: nothing of a bot's is on screen, so nothing of it is read or seen by being here.
      if (m?.liner === "rest") return void (setShow(null), setSettings(false), setMaking(null), setAgent(null));
      if (!m) return;
      setBindings(m.keys as KeyBinding[]);
      // Drawn before the window goes on, so the letter typed next is in this bot's box and not in the one before it.
      flushSync(() => {
        setSidebar(m.sidebar);
        setShow((was) => {
          if (was && sameShow(was, m.show)) return was;
          const p = m.show.page;
          if (p?.kind === "session" && p.tab) keepDock(p.id, openTab(keptDock(p.id), p.tab as Tab));
          return m.show;
        });
      });
    };
    window.addEventListener(TO_PAGE, hear);
    // What was being written in the window's own copy of this chat goes on here.
    const draft = () => at.current && rereadDraft(getState().bots.find((b) => b.id === at.current?.bot)?.threadId ?? "");
    window.addEventListener(TAKE_DRAFT, draft);
    const keys = () => (!document.activeElement || document.activeElement === document.body) && document.querySelector<HTMLElement>(".lc-botchat .lc-composer textarea.lc-field")?.focus({ preventScroll: true });
    window.addEventListener(TAKE_KEYS, keys);
    tell({ liner: "up" });
    // Who is there is the window's to say of itself. An agent there that asks for a Browser hears that there is none (agentBrowser.ts).
    const there = window.parent;
    const stops = [watchHere({ localStorage, document: there.document, setInterval: (f, ms) => window.setInterval(f, ms), clearInterval: (id) => window.clearInterval(id), addEventListener: (t, f) => there.addEventListener(t, f), removeEventListener: (t, f) => there.removeEventListener(t, f) }), startAgentBrowser(), onNotify((e) => tell({ liner: "notice", title: e.title, body: e.body }))];
    // The frame can go without any of this being cleaned up: what it left on the window is taken back as it does.
    const off = () => stops.splice(0).forEach((f) => typeof f === "function" && f());
    window.addEventListener("pagehide", off);
    return () => {
      off();
      window.removeEventListener(TO_PAGE, hear);
      window.removeEventListener(TAKE_DRAFT, draft);
      window.removeEventListener(TAKE_KEYS, keys);
      window.removeEventListener("pagehide", off);
    };
  }, []);

  // What the chat, a session or a card asks for elsewhere: this server's own in this page, the rest from the window.
  const at = useRef(show);
  at.current = show;
  useEffect(() => {
    const open = (id: string, tab?: string) => {
      const s = getState();
      const its = s.chats.find((c) => c.id === id)?.bot;
      if (its) return tell({ liner: "open", show: { bot: its } });
      if (at.current) tell({ liner: "open", show: { bot: s.threads.find((t) => t.id === id)?.work?.botId ?? at.current.bot, page: { kind: "session", id, ...(tab ? { tab } : {}) } } });
    };
    const on: Record<string, (d: { id?: string; tab?: string; add?: boolean; edit?: string; place?: string; open?: { kind: string; id: string } } | string | undefined) => void> = {
      "lc:open-session": (d) => typeof d === "object" && d.id && open(d.id),
      "lc:show-surface": (d) => typeof d === "object" && d.id && open(d.id, d.tab),
      // The keys it was given are this Mac's to change; the rest of its settings are its own.
      "lc:open-settings": (d) => typeof d === "string" && macPlace(d) ? tell({ liner: "settings", place: d }) : (wordWrite(sessionStorage, "lc:settings", typeof d === "string" ? d : "general"), setSettings(true)),
      "lc:usage": () => at.current && tell({ liner: "open", show: { bot: at.current.bot, page: { kind: "usage" } } }),
      "lc:new-bot": (d) => setMaking({ edit: typeof d === "object" ? d?.edit : undefined }),
      [PLACES_EVENT]: (d) => tell({ liner: "window", ask: typeof d === "object" && d?.add ? "places-add" : "places" }),
      [GO_PLACE]: (d) => typeof d === "object" && d.open?.kind === "bot" && tell({ liner: "go", place: d.place ?? "", bot: d.open.id }),
      "lc:open-liner-design": () => void toast(`Liner Design works on this Mac's files, not on ${name}'s`),
    };
    const hear = (e: Event) => on[e.type]((e as CustomEvent).detail);
    for (const k of Object.keys(on)) window.addEventListener(k, hear);
    return () => {
      for (const k of Object.keys(on)) window.removeEventListener(k, hear);
    };
  }, [name]);

  // A link to a localhost page in what was written there is a page of that server's: here it would open this Mac's.
  useEffect(() => {
    const press = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || !onThisComputer(a.href) || a.hasAttribute("download")) return;
      e.preventDefault();
      e.stopPropagation();
      toast(noPagesWords(name));
    };
    for (const t of ["click", "auxclick"] as const) window.addEventListener(t, press, true);
    return () => {
      for (const t of ["click", "auxclick"] as const) window.removeEventListener(t, press, true);
    };
  }, [name]);
  useWindowKeys();
  useEdges();
  useLights();
  useMiddle(show);
  // Once its own dialog closes, or the page changes, the chat has the room again.
  useEffect(() => setSettings(false), [show?.bot, JSON.stringify(show?.page)]);
  // What is opened here is there in its first frame at Quick, as in the window (App.tsx, look.ts), and so is a chat or a session that
  // comes in a moment after it was asked for.
  const paper = useRef<HTMLElement>(null);
  useLayoutEffect(() => entering(paper.current), [ready, show?.bot, show?.page?.kind, thread?.id, Boolean(bot && chat)]);

  return (
    <div className="lc-app lc-framed" data-sidebar={sidebar || undefined}>
      <main ref={paper} className="lc-paper" inert={settings || undefined}>
        <Boundary label={show?.page?.kind === "session" ? "This session" : show?.page ? "This page" : "This chat"} quiet place="page" resetKey={JSON.stringify(show)}>
          <Suspense fallback={<div className="lc-diff-wait"><span className="l-shimmer">Opening</span></div>}>
            {!ready || !show ? null : show.page?.kind === "usage" ? (
              <Usage sidebar onSidebar={none} />
            ) : show.page?.kind === "session" ? (
              thread ? (
                <Session key={thread.id} thread={thread} sidebar onSidebar={none} onNewAgent={() => setAgent({})} onRoutine={none} onOpenSession={(id) => tell({ liner: "open", show: { bot: show.bot, page: { kind: "session", id } } })} />
              ) : (
                <div className="lc-srvp-say" role="status">
                  <b>That session isn't on {name}</b>
                  <p>It was deleted there, or it stayed on the computer its bot moved from.</p>
                </div>
              )
            ) : bot && chat ? (
              <BotChat key={bot.id} bot={bot} chat={chat} sidebar onSidebar={none} />
            ) : bot ? (
              <BotWaits bot={bot} />
            ) : null}
          </Suspense>
        </Boundary>
      </main>
      <Boundary label="Settings" quiet place="float" onClose={() => setSettings(false)}>
        <Suspense fallback={null}>
          {settings && <Settings onClose={() => setSettings(false)} onAgent={(a) => setAgent({ agent: a })} onOpen={(id) => tell({ liner: "open", show: { bot: show?.bot ?? "", page: { kind: "session", id } } })} />}
          {agent && <AgentDialog open agent={agent.agent} onClose={() => setAgent(null)} />}
          {making && <NewBot edit={making.edit ? bots.find((b) => b.id === making.edit) : undefined} onClose={() => setMaking(null)} onMade={(id) => !making.edit && tell({ liner: "open", show: { bot: id } })} />}
          <AppAsk />
        </Suspense>
      </Boundary>
      {!connected && ready && !resting && (
        <div className="lc-offline" role="status">
          <span className="l-shimmer">Reconnecting to {name}</span>
        </div>
      )}
      <Toaster className="lc-toaster" />
      <Tips />
    </div>
  );
}

/** Hands the window the presses that are its shortcuts, and each press of the pointer, so its open menus close as they do for one outside them. */
function useWindowKeys() {
  useEffect(() => {
    const there = window.parent;
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
    const key = (e: KeyboardEvent) => {
      if (!windowsKey(e, typing(e)) || (e.key !== "Meta" && e.key !== "Control" && anyModal(butPages(document.querySelectorAll(MODAL))))) return;
      const again = new KeyboardEvent(e.type, { key: e.key, code: e.code, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, repeat: e.repeat, bubbles: true, cancelable: true });
      there.document.body.dispatchEvent(again);
      if (again.defaultPrevented) e.preventDefault();
    };
    // A press made by hand alone: the one the window passes on here (pressed) is not sent back to it.
    const press = (e: PointerEvent) => e.isTrusted && window.frameElement?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("pointerdown", press, true);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("pointerdown", press, true);
    };
  }, []);
}

/** Where the window's lights end, kept as the window has it: hidden, the lists leave the lights and the window's buttons on this page's top row, which starts after them (app.css --lc-wb-in), and the shell tells only the window's own page. */
function useLights() {
  useLayoutEffect(() => {
    const there = window.parent.document.documentElement;
    const read = () => document.documentElement.style.setProperty("--lc-lights-x", there.style.getPropertyValue("--lc-lights-x") || "0px");
    read();
    // They go in full screen and come back after it.
    const seen = new MutationObserver(read);
    seen.observe(there, { attributes: true, attributeFilter: ["style"] });
    return () => seen.disconnect();
  }, []);
}

/** Where the middle of the window is, for this page's dialogs (server-page.css): the page covers the sheet alone, beside the lists. Read as its size changes, and as it is shown, since a page that rested out of sight comes back somewhere else at the same size. */
function useMiddle(show: Show | null) {
  useLayoutEffect(() => {
    const read = () => {
      const f = window.frameElement?.getBoundingClientRect();
      if (f) document.documentElement.style.setProperty("--lc-mid-x", `${offMiddle(f, window.parent.innerWidth)}px`);
    };
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, [show]);
}

/** Tells the window when a dialog stands over the page, and where the top row moves the window: the shell reads none of it from a frame. */
function useEdges() {
  useEffect(() => {
    let over = false;
    let bar = "";
    let frame = 0;
    const look = () => {
      frame = 0;
      const now = Boolean(document.querySelector(DIM));
      if (now !== over) tell({ liner: "over", on: (over = now) });
      // A bot's settings stand over its chat, whose top row is under theirs.
      const page = document.querySelector<HTMLElement>(".lc-bsp:not([data-closing])");
      // Nothing moves the window from under a dialog or a menu, as in the window's own page.
      const next: Bar[] = [];
      if (!anyModal(butPages(document.querySelectorAll(MODAL))) && !now)
        for (const top of page ? page.querySelectorAll<HTMLElement>(".lc-bsp-bar") : document.querySelectorAll<HTMLElement>(".lc-top[data-drag]")) {
          const r = top.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          next.push({ x: r.x, y: r.y, w: r.width, h: r.height });
          for (const b of top.querySelectorAll<HTMLElement>("button, a, input, [role], [tabindex], [title]")) {
            const h = b.getBoundingClientRect();
            if (h.width && h.height) next.push({ x: h.x, y: h.y, w: h.width, h: h.height, hole: true });
          }
        }
      const said = JSON.stringify(next);
      if (said !== bar) tell({ liner: "bar", bar: ((bar = said), next) });
    };
    const soon = () => (frame ||= requestAnimationFrame(look));
    const seen = new MutationObserver(soon);
    seen.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "data-closing", "hidden"] });
    window.addEventListener("resize", soon);
    soon();
    return () => {
      seen.disconnect();
      window.removeEventListener("resize", soon);
      cancelAnimationFrame(frame);
    };
  }, []);
}
