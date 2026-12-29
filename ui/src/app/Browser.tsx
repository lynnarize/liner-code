/*
  The Browser surface: your dev server, beside the session. The engine passes the page through
  a small proxy on this Mac, so the page can tell the app what it logs and which element you
  pointed at. A page that needs no server (an index.html) comes straight from the session's
  folder. It opens on its own only what is this session's: a server its agent or its Terminal
  started, one running in its folder, or the folder's own HTML; other servers on the Mac are
  offered, never picked. Pick an element and ask the agent about it; the question goes with the element's
  place in the page and its HTML. The page is as wide as the panel at first (Panel width, board 4 topic 5), drawn
  at its own pixels; Desktop, Tablet and Phone set the page's width (a panel narrower than the page shows it zoomed
  out, as it lays out on the device, and the menu says how far: "Desktop · 39%"); Offline makes
  the page's requests fail the way they would without a network. The ⋯ menu zooms the page and
  shows it light or dark. Where an agent clicks, its pointer glides there and pulses. A launch.json
  entry nobody has said yes to as it is now shows what it runs before it runs: its command, folder,
  environment and port, on a card to run or not.
*/
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LaunchAsk, LaunchServer, LocalServer, Thread } from "@contracts";
import { ApprovalCard } from "@liner/pro/approval-card/approval-card";
import { useFreshPress } from "./fresh-press";
import { toast } from "@liner/components/toast/toast";
import { bridge, isNative } from "./bridge";
import { onAgentBrowser, Refused, useHiddenBrowsers } from "./agentBrowser";
import { DESKTOP, frameBox, panelBox, scaleWord, widthUnseen } from "./browserFrame";
import { paceAgain } from "./pace";
import { rpc, useEngine } from "./engine";
import { serverName } from "./bots/server-words";
import { noPagesWords, PLACE } from "./place";
import { I, StateMark } from "./icons";
import { launchNote, useLaunch } from "./launch";
import { computerOf } from "./mirror";
import { SurfaceNote } from "./Surfaces";
import { EnvLine, MenuFoot, PanelHead, Pop, Row, Sep, SubMenu, usePresence } from "./ui";
import { Over, PANE_TOOL, PaneButton, PaneDrawer, PaneField, PaneHead, PaneNote, PaneTool } from "./Pane";
import { EXIT_SLACK, MOTION } from "./motion.ts";
import { elsewhere, runningNote, serverValue, sessionPorts } from "./browser-list.ts";
import { canBack, canForward, landed, landing, NO_TRAIL } from "./browser-trail.ts";
import { PageTalk, type Stand } from "./browser-page.ts";
import { ChoiceChip, SendBox } from "./Composer";
import * as os from "./os";
import { locale, tr } from "./lang.ts";

/** A console line; `n` names it for good, so the list keys stay put as old lines drop off its top. */
type Log = { level: string; text: string; at: number; n: number };
let logSeq = 0;
type Picked = { selector: string; path: string; text: string; html: string; rect: { x: number; y: number; w: number; h: number } };
type Width = "panel" | "desktop" | "tablet" | "phone";
/** A page width's own size; null for the panel's width and for Desktop, which browserFrame.ts sizes for the stage. */
const WIDTH: Record<Width, number | null> = { panel: null, desktop: null, tablet: 820, phone: 390 };

/** What the Browser shows: a page of a local port, or (port null) a page of the session's own folder; `server`, the launch.json server it's of, followed to another port if it moves. */
type Target = { port: number | null; path: string; server?: string };

/** A browser's zoom steps, as Chrome's. */
const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
type Scheme = "system" | "light" | "dark";
/** How long the agent's pointer takes to glide to a point, before the click lands there. */
const GLIDE_MS = 380;
/** How long one thing an agent asks may take here in all: the engine waits 25 s (agent-tools.ts browser), the Browser's own opening included. */
const ASKED_MS = 21_000;
/** A page point the agent acted on, and whether it clicked there (the pulse). seq tells one act from the next. */
type Pointer = { x: number; y: number; click: boolean; seq: number };

const kept = <T,>(key: string, fallback: T, ok: (v: unknown) => boolean): T => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null") as unknown;
    return ok(v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
};
const keep = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    // Shut storage: it lasts until the window closes.
  }
};

/** Ports the engine will pass through (proxy.ts): the rest are refused, so they aren't asked for. */
const servable = (port: number) => port >= 1024 && port <= 65535;

/** "5173", "localhost:5173/notes?x=1", "http://127.0.0.1:3000#/x" → a port and a path; "index.html" or a file's path → a file; anything else stays a link. */
function parseAddress(s: string): { port: number; path: string } | { file: string } | { external: string } | null {
  const v = s.trim();
  if (!v) return null;
  if (/^\d{2,5}$/.test(v)) return servable(Number(v)) ? { port: Number(v), path: "/" } : null;
  const m = /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):(\d{2,5})([/?#].*)?$/i.exec(v);
  if (m) return servable(Number(m[1])) ? { port: Number(m[1]), path: m[2]?.startsWith("/") ? m[2] : `/${m[2] ?? ""}` } : null;
  if (/^file:\/\//i.test(v) || /\.html?(?:[?#].*)?$/i.test(v) || /^\.{0,2}\//.test(v)) return { file: v };
  if (/^https?:\/\//i.test(v) || /^[\w-]+(\.[\w-]+)+/.test(v)) return { external: /^https?:/i.test(v) ? v : `https://${v}` };
  return null;
}

/** The address bar's text for a target. */
const shown = (t: Target) => (t.port === null ? t.path.slice(1) || "index.html" : `localhost:${t.port}${t.path === "/" ? "" : t.path}`);

/**
  The Browsers the app keeps out of sight for sessions an agent drives while they aren't on
  screen. They sit behind the app, see-through, at a desktop size: inside the window, so the
  page's timers and animation frames keep running as they would for you.
*/
export function HiddenBrowsers() {
  const ids = useHiddenBrowsers();
  const all = useEngine((s) => s.threads);
  const sides = useEngine((s) => s.sides);
  const threads = useMemo(() => ids.map((id) => all.find((t) => t.id === id) ?? sides.find((t) => t.id === id)).filter((t): t is Thread => Boolean(t)), [ids, all, sides]);
  if (!threads.length) return null;
  return (
    <div className="lc-br-hidden" aria-hidden inert>
      {threads.map((t) => (
        <BrowserSurface key={t.id} thread={t} agentName="The agent" hidden />
      ))}
    </div>
  );
}

/** In a server's page (place.ts), where a localhost page would be this Mac's: a plain line, and no frame. */
function NoPages() {
  const server = useEngine((s) => serverName(s)) ?? "this server";
  return (
    <PaneNote icon={<I.globe size={20} />} title={noPagesWords(server)}>
      Agents there read their pages as text and go on.
    </PaneNote>
  );
}

export function BrowserSurface(p: { thread: Thread; agentName: string; hidden?: boolean }) {
  return PLACE ? <NoPages /> : <LocalBrowser {...p} />;
}

function LocalBrowser({ thread, agentName, hidden }: { thread: Thread; agentName: string; hidden?: boolean }) {
  // v2: before it, the first open could remember any dev server on the Mac, even another app's.
  const key = `lc:browse:v2:${thread.projectId}`;
  const [ports, setPorts] = useState<LocalServer[] | null>(null);
  const [pages, setPages] = useState<string[]>([]);
  const [target, setTarget] = useState<Target | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "null") as Target | null;
    } catch {
      return null;
    }
  });
  // The address the page is served from, with the place it was asked for: another server's isn't shown at this one's path.
  const [served, setServed] = useState<{ at: string | number; url: string } | null>(null);
  const connected = useEngine((s) => s.connected);
  const [address, setAddress] = useState("");
  // The panel's own width first: a page in a 500px panel reads as a page (board 4 topic 5); Desktop is one pick away.
  const [width, setWidth] = useState<Width>("panel");
  // The page's box glides to a width you pick, and only then. While its edge is dragged, or the window's, it keeps to the
  // panel frame for frame: eased towards each new width it trailed the drag, and the page inside was laid out too narrow or too wide.
  const [easing, setEasing] = useState(0);
  const pickWidth = (w: Width) => (setWidth(w), setEasing((n) => n + 1));
  useEffect(() => {
    if (!easing) return;
    const t = window.setTimeout(() => setEasing(0), MOTION.fold + EXIT_SLACK);
    return () => window.clearTimeout(t);
  }, [easing]);
  const [offline, setOffline] = useState(false);
  const [picking, setPicking] = useState(false);
  // Where this server's page has been, so Back and Forward show only with somewhere to go (browser-trail.ts).
  const [trail, setTrail] = useState(NO_TRAIL);
  // When the head's Back or Forward was last pressed and which way, so the page that loads after it reads as that step,
  // and a place both behind and ahead of this one is reached the way it was asked for.
  const stepped = useRef({ at: 0, step: 0 });
  useEffect(() => setTrail(NO_TRAIL), [target?.port]);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [question, setQuestion] = useState("");
  const [logs, setLogsState] = useState<Log[]>([]);
  /*
    Every line as it arrives, the newest 200: what the agent's read hears, current to the line. The
    surface hears them once a frame, not once a line: a page that logs in a loop set state up to 60
    times a second and redrew the bar, its menus and the stage each time.
  */
  const book = useRef<Log[]>([]);
  const flush = useRef(0);
  const addLog = (l: Log) => {
    book.current = [...book.current.slice(-199), l];
    if (!flush.current) flush.current = requestAnimationFrame(() => ((flush.current = 0), setLogsState(book.current)));
  };
  const setLogs = (l: Log[]) => ((book.current = l), setLogsState(l));
  useEffect(() => () => cancelAnimationFrame(flush.current), []);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [nonce, setNonce] = useState(0);
  /** Pressed to try an address that couldn't be opened: the same one, so `where` alone wouldn't ask again. */
  const [retry, setRetry] = useState(0);
  // A page the proxy couldn't reach, or a port it refused: said in the stage, not waited on.
  const [failed, setFailed] = useState<string | null>(null);
  // The page's zoom and its light or dark, kept per project.
  const [zoom, setZoomState] = useState(() => kept(`lc:browse:zoom:${thread.projectId}`, 1, (v) => typeof v === "number" && ZOOMS.includes(v)));
  const [scheme, setSchemeState] = useState<Scheme>(() => kept(`lc:browse:scheme:${thread.projectId}`, "system", (v) => v === "light" || v === "dark" || v === "system"));
  const setZoom = (z: number) => (setZoomState(z), keep(`lc:browse:zoom:${thread.projectId}`, z));
  const setScheme = (s: Scheme) => (setSchemeState(s), keep(`lc:browse:scheme:${thread.projectId}`, s));
  // Where the agent's pointer is, in page pixels; drawn over the frame while it drives.
  const [pointer, setPointer] = useState<Pointer | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  /** The page whose sign-in form this Browser told the engine of last (its probe's name for it): the only one a login is typed into. */
  const formSeen = useRef("");
  const where = target ? (target.port ?? `files:${thread.id}`) : null;
  const proxy = served && served.at === where ? served.url : null;
  // Whether the servers and the folder's pages were looked for since this Browser came up, and how often you or the agent opened something.
  const [looked, setLooked] = useState(false);
  const chosen = useRef(0);
  const [driving, setDriving] = useState(0);
  // The folder's launch.json servers: run from here, stopped by the engine while no one looks, back when you do.
  const [launch] = useLaunch(thread.id);
  // A session on another computer: the ports are that computer's, each reached through an SSH line of its own.
  const away = thread.remote ? (computerOf(thread)?.name ?? "that computer") : undefined;
  const proxied = (port: number) => rpc("browser.proxy", { port, ...(thread.remote ? { threadId: thread.id } : {}) });
  const servers = launch?.servers ?? [];
  // One you pressed Run on, to open once it answers (and when you pressed); a row a press is under way for ("*": all of them).
  const [opening, setOpening] = useState<{ name: string; at: number } | null>(null);
  const [pressing, setPressing] = useState<string | null>(null);
  // The address's list, opened by a press on the address or by the start page's note.
  const [listOpen, setListOpen] = useState(false);
  // The address field, for its list to open at its width.
  const field = useRef<HTMLDivElement>(null);
  // A Run or Restart the engine answered with what it would run, waiting on a yes.
  const [asked, setAsked] = useState<{ name: string; again: boolean; ask: LaunchAsk } | null>(null);
  useEffect(() => setAsked(null), [thread.id]);
  // The launch.json server the page is of: by name once opened from the list, else by the port it runs on.
  // A stopped one keeps the port it last ran on, but no longer claims it: what serves there now (your own npm run dev) is the page.
  const shownServer = target?.port != null ? (servers.find((s) => s.name === target.server) ?? servers.find((s) => s.at === target.port && s.status !== "stopped")) : undefined;
  const down = shownServer && shownServer.status !== "running" ? { name: shownServer.name, starting: shownServer.status === "starting" } : null;
  const now = useRef({ target, proxy, hidden, looked, failed, down, nonce });
  now.current = { target, proxy, hidden, looked, failed, down, nonce };
  /** How the page in the frame is asked, and when there is one to ask (browser-page.ts). */
  const talk = useRef<PageTalk>(null!);
  talk.current ??= new PageTalk(
    (): Stand => {
      const n = now.current;
      // What you or the agent opened stays, whatever the look at the servers finds: there is nothing to wait for.
      return { turn: n.nonce, looked: n.looked || chosen.current > 0, at: n.target && shown(n.target), file: n.target?.port === null, failed: n.failed, down: n.down, frame: frame.current };
    },
    (message, to) => frame.current?.contentWindow?.postMessage(message, to),
    async (anyway) => {
      const { target: t, proxy: had } = now.current;
      if (!t) return false;
      const { url } = await (t.port === null ? rpc("browser.files", { threadId: thread.id }) : proxied(t.port));
      if (url === had && !anyway) return false;
      setServed({ at: t.port ?? `files:${thread.id}`, url });
      setNonce((n) => n + 1);
      return true;
    },
  );
  // Once what changed is on screen, whoever waits for the page looks again.
  useEffect(() => talk.current.stir());
  // Put away in the middle of an agent's look: it hears so now, not once its time is up.
  useEffect(() => {
    const line = talk.current;
    line.open(true);
    return () => line.open(false);
  }, []);

  /** What could open: the servers on the Mac (the session's first) and the folder's HTML pages. */
  const look = () =>
    Promise.all([
      rpc("ports.list", { threadId: thread.id }).catch((): LocalServer[] => []),
      rpc("browser.files", { threadId: thread.id })
        .then((f) => f.pages)
        .catch((): string[] => []),
    ]).then(([p, f]) => {
      setPorts(p);
      setPages(f);
      return { p, f };
    });

  /**
    What to open by itself: the page you had open last in this project while its server still
    runs, else a server this session's agent or Terminal started, else one running in its folder,
    else the folder's index.html. Never someone else's server.
  */
  const pick = (p: LocalServer[], f: string[], last: Target | null): Target | null => {
    if (last && (last.port === null ? f.length > 0 : p.some((x) => x.port === last.port))) return last;
    const own = p.find((x) => x.owner === "session" && x.web) ?? p.find((x) => x.owner === "project" && x.web);
    if (own) return { port: own.port, path: "/" };
    return f.length ? { port: null, path: `/${f[0]}` } : null;
  };

  // On opening, and again when a turn ends: it may have made a page or started a server. The
  // folder's own pages have no hot reload, so one that's open reloads then, with the turn's edits.
  // Waiting on you is the middle of a turn, its edits half made; only a turn that's over counts.
  const seen = useRef({ id: "", status: thread.status });
  useEffect(() => {
    const was = seen.current;
    seen.current = { id: thread.id, status: thread.status };
    const busy = (s: Thread["status"]) => s === "running" || s === "waiting";
    if (was.id === thread.id && (busy(thread.status) || !busy(was.status))) return;
    if (was.id === thread.id && now.current.target?.port === null) cmd("reload");
    const before = chosen.current;
    void look().then(({ p, f }) => {
      setLooked(true);
      // What you or the agent opened while it looked stays: a server started a moment ago isn't on the list yet.
      if (chosen.current === before) setTarget((t) => pick(p, f, t));
    });
  }, [thread.id, thread.status]);

  // The page you're on is remembered as you go, its path too (a link followed in the page), not only the server it's on.
  useEffect(() => {
    if (target) keep(key, target);
  }, [key, target?.port, target?.path, target?.server]);
  useEffect(() => {
    if (!target) return;
    setAddress(shown(target));
    setFailed(null);
    // Asked again after a reconnect: a restarted engine serves from new ports.
    if (!connected) return;
    let live = true;
    void (target.port === null ? rpc("browser.files", { threadId: thread.id }) : proxied(target.port))
      .then((r) => live && setServed({ at: where!, url: r.url }))
      .catch((e) => live && setFailed(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [where, connected, retry]);

  // Nothing of this session's open yet: the server you start in the Terminal opens by itself, as
  // the note says it will, without waiting for a turn to end. Not for a Browser kept out of sight.
  const waiting = !target && !hidden;
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    const t = window.setInterval(() => {
      // Nobody is looking: the engine isn't asked to list this Mac's servers every five seconds for a hidden window.
      if (document.visibilityState !== "visible") return;
      void look().then(({ p, f }) => live && setTarget((now) => now ?? pick(p, f, null)));
    }, 5000);
    return () => {
      live = false;
      window.clearInterval(t);
    };
  }, [waiting]);

  // What the page says: console lines, where it went, what you picked.
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !e.data?.__liner) return;
      const d = e.data as { kind: string } & Record<string, unknown>;
      talk.current.heard(frame.current!, typeof d.doc === "string" ? d.doc : undefined);
      if (d.kind === "console") addLog({ level: String(d.level), text: String(d.text), at: Number(d.at), n: logSeq++ });
      else if (d.kind === "nav") {
        const path = String(d.path || "/");
        // A whole page that loads after the head's Back or Forward is that step; any other load is a new place (browser-trail.ts).
        const own = Date.now() - stepped.current.at < 5000 ? stepped.current.step : 0;
        const how = landing(d.how, own !== 0);
        stepped.current = { at: 0, step: 0 };
        // The page says which way its own step went where it can tell (proxy.ts); otherwise the head's press does.
        const step = typeof d.step === "number" && d.step ? d.step : own;
        setTrail((t) => landed(t, path, how, step));
        setTarget((t) => (t ? { ...t, path } : t));
        setAddress((a) => (document.activeElement?.classList.contains("lc-br-addr") ? a : shown({ port: now.current.target?.port ?? null, path })));
      } else if (d.kind === "picked") {
        setPicking(false);
        setPicked(d as unknown as Picked);
        setQuestion("");
      } else if (d.kind === "unpicked") setPicking(false);
      else if (d.kind === "agent") {
        if (d.took) talk.current.took(String(d.reqId));
        else talk.current.answered(String(d.reqId), { ok: Boolean(d.ok), value: d.value, error: d.error === undefined ? undefined : String(d.error) });
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [target?.port]);

  const cmd = (c: string, extra: Record<string, unknown> = {}) => frame.current?.contentWindow?.postMessage({ __linerCmd: c, ...extra }, "*");
  // A page with none of our script in it (one the browser put up itself, another site's) can't hear a reload: it's loaded afresh instead.
  const reload = () => {
    setLogs([]);
    setPicked(null);
    if (talk.current.speaks(frame.current)) cmd("reload");
    else {
      setNonce((n) => n + 1);
      setRetry((n) => n + 1);
    }
  };
  // A reload loses the page's state, so offline goes back to it after load.
  const onLoad = () => {
    talk.current.loaded(frame.current!);
    if (offline) cmd("offline", { on: true });
    // The load took the page's picker with it.
    if (picking) cmd("pick");
    cmd("hello");
  };

  // What an agent asks of the page, through the probe.
  useEffect(() => {
    const line = talk.current;
    const read = async (by: number) => {
      await line.ready({ by });
      let r = (await line.ask("read", {}, by)) as Record<string, unknown>;
      // Not laid out yet: the window is in the background, or the frame only just got its size.
      for (let i = 0; i < 10 && r.laidOut === false && Date.now() < by - 1000; i++) {
        await new Promise((ok) => setTimeout(ok, 300));
        r = (await line.ask("read", {}, by)) as Record<string, unknown>;
      }
      return { ...r, port: now.current.target?.port ?? undefined, errors: book.current.filter((l) => l.level === "error").slice(-10).map((l) => l.text) };
    };
    return onAgentBrowser(thread.id, async (op, args) => {
      if (!args.yours) setDriving(Date.now());
      const by = Date.now() + ASKED_MS;
      if (op === "open") {
        const a = parseAddress(String(args.url ?? ""));
        if (!a || "external" in a) throw new Refused(`Only pages on this ${os.machine}: localhost:<port>/<path>, a port, or an HTML file in this session's folder. For a page of the web use your own web tools, or curl.`, `Only pages on ${os.here}: localhost:<port>/<path>, a port, or an HTML file in this session's folder.`);
        // Asked afresh: the engine may have restarted since, with a new proxy for the port.
        const { url, path } = "file" in a ? await rpc("browser.files", { threadId: thread.id, path: a.file }) : { ...(await proxied(a.port)), path: a.path };
        const past = { turn: now.current.nonce, frame: frame.current };
        chosen.current++;
        setPicked(null);
        setLogs([]);
        setFailed(null);
        setServed({ at: "file" in a ? `files:${thread.id}` : a.port, url });
        setTarget({ port: "file" in a ? null : a.port, path });
        setNonce((n) => n + 1);
        // One you opened yourself (⌘-click in the Terminal) you see come up: nobody waits to be told what it shows.
        if (args.yours) return null;
        await line.ready({ by, past, whole: 15_000 });
        return read(by);
      }
      if (op === "read") return read(by);
      if (op === "shown") {
        await line.ready({ by });
        return line.ask("shown", { tags: args.tags }, by);
      }
      // A login of the person's (engine/src/vault-login.ts): which form the page has, then, after their yes, filling it. Asked only of a
      // page of the server shown here, by its exact address, so one that went elsewhere hears nothing. The window never has the password:
      // it passes a ticket the page fetches it with.
      if (op === "form" || op === "fill") {
        const { target: at, proxy: base } = now.current;
        if (!at || !base) throw new Error("No page is open in the Browser. Open the sign-in page first.");
        if (at.port === null) return { doc: "", path: at.path, part: null };
        if (op === "form") {
          await line.ready({ by });
          const seen = (await line.ask("form", { port: at.port }, by, new URL(now.current.proxy ?? base).origin)) as { doc: string };
          formSeen.current = seen.doc;
          return { ...seen, port: at.port };
        }
        // Another window of Liner Code has the page that was asked about: it answers (agent-tools.ts reply waits for it).
        if (args.doc !== formSeen.current) throw new Error("That page isn't open in Liner Code here.");
        if (args.port !== at.port) throw new Error("The Browser went to another server since the person said yes, so nothing was typed. Open the sign-in page again and ask once more.");
        return line.ask("fill", { doc: args.doc, path: args.path, ticket: args.ticket, port: at.port }, by, new URL(base).origin);
      }
      if (op === "click" || op === "type" || op === "press") {
        // The agent's pointer glides to where it acts and pulses on a click.
        // A point on the page is known before the click; for a
        // control, the probe says where it was, when it does (an `at` in its answer).
        const aimed = op === "click" && args.target === undefined && typeof args.x === "number" && typeof args.y === "number" ? { x: args.x, y: args.y } : null;
        const glide = async (at: { x: number; y: number }) => {
          setPointer((p) => ({ ...at, click: false, seq: (p?.seq ?? 0) + 1 }));
          await new Promise((r) => setTimeout(r, GLIDE_MS));
        };
        // The page first: with none there, or one that says nothing, the agent hears so and nothing is done.
        await line.ready({ by });
        if (aimed) await glide(aimed);
        const show = async (said: unknown) => {
          const answer = said as { at?: { x?: unknown; y?: unknown } } | null | undefined;
          const told = answer?.at && typeof answer.at.x === "number" && typeof answer.at.y === "number" ? { x: answer.at.x, y: answer.at.y } : null;
          const at = aimed ?? told;
          if (at && op !== "press") {
            if (!aimed) await glide(at);
            setPointer((p) => ({ ...at, click: op === "click", seq: (p?.seq ?? 0) + 1 }));
          }
          await new Promise((r) => setTimeout(r, 700));
        };
        return line.does(op, args, by, show, () => read(by));
      }
      if (op === "screenshot") {
        if (!isNative()) throw new Error("Screenshots of the Browser need the Liner Code app; this is its preview in a web browser.");
        await line.ready({ by, sight: true });
        const f = frame.current?.getBoundingClientRect();
        if (!f) throw new Error("No page is open in the Browser.");
        // Out of sight, the page is drawn again in a window of the shell's own, at the same address and size.
        // Read now, not when the agent first reached it: the panel's other tabs cover a Browser that's still laid out.
        const { proxy: base, target: at, hidden: away } = now.current;
        // The page's own size, not what it's drawn at: zoomed out (Desktop in a narrow panel, a phone that doesn't fit),
        // the picture is still the page's pixels, so a point on it is the point browser_click takes.
        const own = { width: frame.current!.clientWidth || Math.round(f.width), height: frame.current!.clientHeight || Math.round(f.height) };
        // Once a login was ever filled the engine asks for a look at all the page shows right before the picture and right after it (`look`),
        // by this window in this one answer: each names the page it looked at, and the engine gives the picture only when they agree.
        const look = args.look ? () => line.ask("shown", {}, by) : undefined;
        const before = await look?.();
        const port = at?.port ?? undefined;
        if (away) {
          const drawn = await bridge.shotUrl(base && at ? `${base}${at.path}` : frame.current!.src, own.width, own.height, Boolean(look));
          return { png: drawn.png, port, ...(look ? { looks: [[before, await look()], ...(drawn.looks ? [drawn.looks] : [[{ cut: true }, { cut: true }]])] } : {}) };
        }
        // A Mac's screen has two pixels for each of the page's: its picture came twice as wide as the page, and a point an agent took from
        // it was off the page, or on something else.
        const otherSize = window.devicePixelRatio !== 1 || Math.abs(f.width - own.width) > 1 || Math.abs(f.height - own.height) > 1;
        const png = await bridge.snapshot({ x: f.left, y: f.top, width: f.width, height: f.height }, otherSize ? own : undefined);
        return { png, port, ...(look ? { looks: [[before, await look()]] } : {}) };
      }
      throw new Error(`The Browser can't ${op}.`);
    });
  }, [thread.id]);
  useEffect(() => {
    if (!driving) return;
    const t = setTimeout(() => setDriving(0), 5000);
    return () => clearTimeout(t);
  }, [driving]);
  // The pointer goes once the agent lets go of the page, or the page changes under it.
  useEffect(() => {
    if (!driving) setPointer(null);
  }, [driving]);
  useEffect(() => setPointer(null), [where, nonce, width, zoom]);
  // Faint between acts: bright for a moment after each.
  const [pointerLit, setPointerLit] = useState(false);
  useEffect(() => {
    if (!pointer) return;
    setPointerLit(true);
    const t = setTimeout(() => setPointerLit(false), 900);
    return () => clearTimeout(t);
  }, [pointer?.seq]);

  const go = async (raw: string) => {
    const a = parseAddress(raw);
    if (!a) return toast("Type a port, a local address or a page", { description: "Like 5173, localhost:3000/settings, or index.html" });
    if ("external" in a) {
      bridge.openExternal(a.external);
      return toast("Opened in your browser", { description: `Only pages on ${away ?? os.here} open beside the session.` });
    }
    let next: Target;
    try {
      next = "file" in a ? { port: null, path: (await rpc("browser.files", { threadId: thread.id, path: a.file })).path } : a;
    } catch (e) {
      return toast.error(e instanceof Error ? e.message : String(e));
    }
    setPicked(null);
    setLogs([]);
    setFailed(null);
    chosen.current++;
    setTarget(next);
    if (target && next.port === target.port) {
      setNonce((n) => n + 1);
      setRetry((n) => n + 1);
    }
  };

  /** Opens a launch.json server's page, on the port it runs on now. */
  const openServer = (s: LaunchServer) => {
    if (!s.at) return;
    const same = target?.port === s.at;
    setOpening(null);
    setPicked(null);
    setLogs([]);
    setFailed(null);
    chosen.current++;
    setTarget({ port: s.at, path: same && target ? target.path : "/", server: s.name });
    if (same) {
      setNonce((n) => n + 1);
      setRetry((n) => n + 1);
    }
  };
  /**
    Runs one (again, restarting it, when `again`): it opens once it answers. One nobody has said yes
    to as the file says it now runs nothing and comes back with what it would run, for the card;
    the yes sends that back (`allow`), and an entry that changed in between asks again.
  */
  const runServer = async (name: string, again = false, allow?: string) => {
    const at = Date.now();
    setPressing(name);
    try {
      const s = await rpc(again ? "launch.restart" : "launch.start", { threadId: thread.id, name, ...(allow ? { allow } : {}) });
      if (s.ask) return setAsked({ name, again, ask: s.ask });
      setAsked(null);
      if (s.status === "running") openServer(s);
      else setOpening({ name, at });
    } catch (e) {
      const [first, ...rest] = (e instanceof Error ? e.message : String(e)).split("\n");
      toast.error(first, { description: rest.slice(-2).join(" · ") || undefined });
      // Said from the card, it stays up to try again.
      if (allow) throw e;
    } finally {
      setPressing(null);
    }
  };
  /** Stops one, or (no name) every one in the folder; none of them comes back by itself after that. */
  const stopServer = async (name?: string) => {
    setPressing(name ?? "*");
    try {
      const n = await rpc("launch.stop", { threadId: thread.id, name });
      if (!name) toast(n ? `Stopped ${n} ${n === 1 ? "server" : "servers"}` : "No server was running");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setPressing(null);
    }
  };
  // Pressed, it opens once it answers; if it ends first, the row says why.
  useEffect(() => {
    if (!opening) return;
    const s = servers.find((x) => x.name === opening.name);
    if (s?.status === "running") openServer(s);
    else if (!s || (s.status === "stopped" && (s.ended?.at ?? 0) >= opening.at)) setOpening(null);
  }, [opening, launch]);
  // One that moved to another port (taken when it came back) is followed there.
  useEffect(() => {
    if (shownServer?.status === "running" && shownServer.at && target && target.port !== shownServer.at) setTarget({ ...target, port: shownServer.at, server: shownServer.name });
  }, [shownServer?.status, shownServer?.at]);
  // Back up after it stopped (it slept while you were away, or you ran it again): the page loads afresh.
  const upBefore = useRef<{ where: unknown; status?: string }>({ where: null });
  useEffect(() => {
    const was = upBefore.current;
    upBefore.current = { where, status: shownServer?.status };
    if (was.where === where && was.status && was.status !== "running" && shownServer?.status === "running") {
      setFailed(null);
      setNonce((n) => n + 1);
      setRetry((n) => n + 1);
    }
  }, [where, shownServer?.status]);

  // A server the session started, or one running in its folder, can be stopped from here; no other.
  // One of launch.json's stops as launch.json's do, and stays on screen to run again.
  const own = target?.port != null ? ports?.find((p) => p.port === target.port && p.owner) : undefined;
  const stopIt = async () => {
    if (shownServer && shownServer.status !== "stopped") return stopServer(shownServer.name);
    if (!own) return;
    try {
      await rpc("ports.stop", { threadId: thread.id, port: own.port });
      toast(`Stopped localhost:${own.port}`, { description: own.process });
      setServed(null);
      const { p, f } = await look();
      setTarget(pick(p, f, null));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  // Two quick Enters are one question.
  const sending = useRef(false);
  const ask = async () => {
    if (!picked || !question.trim() || !target || sending.current) return;
    sending.current = true;
    const text = `${question.trim()}\n\nAbout the element \`${picked.selector}\` on ${shown(target)} (${picked.path}):\n\n\`\`\`html\n${picked.html}\n\`\`\``;
    try {
      await rpc("thread.send", { id: thread.id, text, mode: thread.status === "running" ? "queue" : undefined });
      toast(`Asked ${agentName}`, { description: picked.selector });
      setPicked(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      sending.current = false;
    }
  };

  const errors = logs.filter((l) => l.level === "error").length;
  const src = useMemo(() => (proxy && target ? `${proxy}${target.path}` : null), [proxy, where, nonce]);
  const w = WIDTH[width];
  // How wide the stage is: a page wider than it is drawn smaller (browserFrame.ts).
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [target !== null]);
  // What a page pixel is drawn at (its zoom, times the fit), and the frame's size and zoom for it.
  const { fit, scale, style: box } = width === "panel" ? panelBox(zoom) : frameBox(w, zoom, room);
  // While its session's agent works the page moves at the slower pace, unless you point at it (pace.ts).
  const working = thread.status === "running";
  useLayoutEffect(() => paceAgain(frame.current), [working]);
  // Offline from the ··· and from its chip in the top row alike.
  const setOff = (on: boolean) => {
    setOffline(on);
    cmd("offline", { on });
  };

  /*
    Where the ask card sits: under the element, inside the stage. The page's pixels are drawn at its
    scale. Placed again when what draws the page changes (its zoom, its width, the panel's room),
    once the frame has its new place, so it's measured after the render that moved it.
  */
  const [card, setCard] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!picked || !frame.current || !stage.current) return setCard(null);
    const f = frame.current.getBoundingClientRect();
    const s = stage.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(f.left - s.left + picked.rect.x * scale, s.width - 328));
    const below = f.top - s.top + (picked.rect.y + picked.rect.h) * scale + 8;
    const top = below + 150 > s.height ? Math.max(8, f.top - s.top + picked.rect.y * scale - 158) : below;
    setCard({ left, top });
  }, [picked, scale, width, room, easing]);
  // The agent's pointer, from page pixels to the stage's, past its scroll.
  const pointerAt = useMemo(() => {
    const st = stage.current;
    if (!pointer || !frame.current || !st) return null;
    const f = frame.current.getBoundingClientRect();
    const s = st.getBoundingClientRect();
    return { left: f.left - s.left + st.scrollLeft + pointer.x * scale, top: f.top - s.top + st.scrollTop + pointer.y * scale };
  }, [pointer, scale]);
  // Let go of, it fades where it last stood.
  const pointerLife = usePresence(pointerAt !== null, MOTION.menuOut);
  const lastPointer = useRef(pointerAt);
  if (pointerAt) lastPointer.current = pointerAt;
  const drawnPointer = lastPointer.current;

  // What runs the page shown: the dot in the field, and the server ··· can stop.
  const up = target?.port != null && (shownServer ? shownServer.status === "running" : Boolean(own));
  const stoppable = !away && target?.port != null && (own || (shownServer && shownServer.status !== "stopped"));
  const openPage = (t: Target) => {
    setPicked(null);
    setLogs([]);
    setFailed(null);
    chosen.current++;
    setTarget(t);
  };

  /*
    The head (Pane.tsx), the board's Browser: Back, Forward and Reload as the bar's own tools, then the field, built as Files'
    find is (its icon, then what it holds as its own text): a dot while its server runs, the address and the chips of what
    differs from the default. Pressing the address opens its list at the field's width (dev servers, pages in this folder,
    elsewhere on this Mac). Then Pick an element and ···.
  */
  const head = (
    <PaneHead
      lead={
        target ? (
          <>
            {/* Back and Forward only with somewhere to go, Reload only with a page open: in a narrow panel the address keeps the room. */}
            {canBack(trail) && <PaneTool label="Back" icon={<I.chevL size={16} />} onClick={() => ((stepped.current = { at: Date.now(), step: -1 }), cmd("back"))} />}
            {canForward(trail) && <PaneTool label="Forward" icon={<I.chevR size={16} />} onClick={() => ((stepped.current = { at: Date.now(), step: 1 }), cmd("forward"))} />}
            <PaneTool label="Reload" icon={<I.refresh size={16} />} onClick={reload} />
          </>
        ) : undefined
      }
      shows={
        <PaneField className="lc-br-field" icon={<I.globe size={14} />} boxRef={field}>
          {up && <span className="lc-br-dot" aria-label="Its server is running" />}
          <Pop
            label="Address and servers"
            open={listOpen}
            onOpenChange={setListOpen}
            // Hung from the field's own left edge, past the globe before the address.
            within={() => field.current?.parentElement ?? null}
            className="lc-br-addrpop"
            triggerClass="lc-br-addrb"
            trigger={target ? shown(target) : <span className="lc-br-addr0">Enter an address</span>}
          >
            {(close) => (
              <AddressList
                address={address}
                setAddress={setAddress}
                onGo={(a) => (close(), void go(a))}
                servers={servers}
                pressing={pressing}
                pages={pages}
                own={sessionPorts(ports, servers)}
                others={elsewhere(ports)}
                where={away ?? os.here}
                error={tr(launch?.error)}
                // Run closes the list: a run that needs a yes shows its card under where the list was.
                onRun={(n, again) => (close(), void runServer(n, again))}
                onStop={(n) => void stopServer(n)}
                onStopAll={() => void stopServer()}
                onOpenServer={(s) => (close(), openServer(s))}
                onOpenPage={(t) => (close(), openPage(t))}
              />
            )}
          </Pop>
          {/* The message box's rule: a choice under the ··· that differs from its default shows as a chip you can cross off. Offline shows nowhere in the page, and a phone or tablet drawn smaller to fit looks like Desktop (browserFrame.ts widthUnseen); zoom and the theme show in the page. */}
          {target && w !== null && widthUnseen(w, room) && <ChoiceChip className="lc-br-chip" icon={width === "phone" ? <I.device size={14} /> : <I.tablet size={14} />} label={width === "phone" ? "Phone" : "Tablet"} clear={{ label: "Back to the panel's width", onClear: () => pickWidth("panel") }} />}
          {offline && <ChoiceChip className="lc-br-chip" icon={<I.offline size={14} />} label="Offline" clear={{ label: "Go back online", onClear: () => setOff(false) }} />}
        </PaneField>
      }
      tools={
        <>
          <PaneTool
            label={`Pick an element to ask ${agentName} about`}
            icon={<I.target size={16} />}
            pressed={picking}
            disabled={!target}
            onClick={() => {
              setPicked(null);
              cmd(picking ? "unpick" : "pick");
              setPicking(!picking);
              frame.current?.focus();
            }}
          />
          {/* The rest under one ···, in the menu shape: open it in your browser, the page's width, theme and zoom as "Label  Value ›", offline, and stop its server. */}
          <Pop label="More for the page" menu align="end" triggerClass={PANE_TOOL} disabled={!target} trigger={<I.more size={16} />}>
            {(close) => (
              <>
                <Row title="Open in your browser" icon={<I.external size={14} />} disabled={!target || ((target.port === null || away !== undefined) && !proxy)} onPick={() => (close(), target && bridge.openExternal(target.port === null ? `${proxy}${target.path}` : away ? `${proxy?.replace(/\/\/[^/:]+/, "//localhost")}${target.path}` : `http://localhost:${target.port}${target.path}`))} />
                <Sep />
                {/* Each width with its size; one drawn smaller than its pixels says by how much, here and in Zoom, so no number in the menu is wrong. */}
                <SubMenu title="Width" icon={<I.device size={14} />} value={fit < 1 ? `${WIDTH_WORD[width]} · ${scaleWord(scale)}` : WIDTH_WORD[width]} label="Page width">
                  {() => (["panel", "desktop", "tablet", "phone"] as const).map((v) => <Row key={v} title={WIDTH_WORD[v]} end={v === "panel" ? (room ? String(room) : undefined) : String(WIDTH[v] ?? DESKTOP)} on={width === v} onPick={() => (close(), pickWidth(v))} />)}
                </SubMenu>
                <SubMenu title="Theme" icon={<I.contrast size={14} />} value={SCHEME_WORD[scheme]} label="Page theme">
                  {() => (["system", "light", "dark"] as const).map((v) => <Row key={v} title={SCHEME_WORD[v]} note="The page's prefers-color-scheme follows this" on={scheme === v} onPick={() => (close(), setScheme(v))} />)}
                </SubMenu>
                <SubMenu title="Zoom" icon={<I.search size={14} />} value={scaleWord(scale)} label="Page zoom">
                  {() => ZOOMS.map((z) => <Row key={z} title={`${Math.round(z * 100)}%`} on={zoom === z} onPick={() => (close(), setZoom(z))} />)}
                </SubMenu>
                <Row title="Offline" icon={<I.offline size={16} />} sw={offline} onPick={() => setOff(!offline)} />
                {stoppable && (
                  <>
                    <Sep />
                    <Row title={shownServer && shownServer.status !== "stopped" ? `Stop ${shownServer.name}` : `Stop localhost:${own!.port}`} note={shownServer ? undefined : own?.process} icon={<I.stopped size={16} />} red onPick={() => (close(), void stopIt())} />
                  </>
                )}
              </>
            )}
          </Pop>
        </>
      }
    />
  );

  if (!target) {
    // What a Run would run, in the page's place until it's answered.
    if (asked)
      return (
        <>
          {head}
          <div className="lc-br-start">
            <RunAsk asked={asked} onYes={() => runServer(asked.name, asked.again, asked.ask.key)} onNo={() => setAsked(null)} />
          </div>
        </>
      );
    // The servers, the folder's pages and the rest of the Mac are in the address's list; the note says so and opens it.
    return (
      <>
        {head}
        <SurfaceNote
          icon={<I.globe size={20} />}
          title={ports === null ? "Looking for a dev server" : "No dev server running in this session yet"}
          action={ports === null ? undefined : <PaneButton onClick={() => setListOpen(true)}>{servers.length ? "Run a dev server" : "Open a page"}</PaneButton>}
        >
          {ports === null ? null : launch?.error ? tr(launch.error) : servers.length ? <>Run one of the dev servers in its .claude/launch.json, open a page, or type an address.</> : <>Start the dev server in the Terminal or ask {agentName} to build a page; plain HTML opens without one.</>}
        </SurfaceNote>
      </>
    );
  }

  return (
    <div className="lc-br">
      {head}
      <div ref={stage} className="lc-br-stage" data-width={width} data-easing={easing > 0 || undefined}>
        {/* Over the page rather than in its place, so a No leaves it as it was. */}
        <Over plain open={asked !== null} className="lc-br-askover">
          {asked && <RunAsk asked={asked} onYes={() => runServer(asked.name, asked.again, asked.ask.key)} onNo={() => setAsked(null)} />}
        </Over>
        {shownServer && shownServer.status !== "running" ? (
          // Its server isn't up: why, and a press to run it again, in place of the proxy's "nothing answers".
          <ServerDown server={shownServer} pressing={pressing === shownServer.name} onRun={() => void runServer(shownServer.name)} />
        ) : src ? (
          // Zoomed as a browser zooms: the page lays out 1/zoom as wide and tall as the box it's
          // shown in and is drawn at zoom, so it reflows rather than only growing, and it's asked
          // for the pixels it's shown at, never more (browserFrame.ts).
          <div className="lc-br-zoom" style={w ? { width: w * fit } : undefined}>
            <iframe
              // Opened again at the same address (an agent checking its edit), it loads afresh.
              key={`${src}#${nonce}`}
              ref={frame}
              className="lc-br-frame"
              src={src}
              title="Page preview"
              data-pace={working ? "work" : undefined}
              onLoad={onLoad}
              // A frame's color-scheme is what the page inside reads as prefers-color-scheme.
              style={{ ...box, colorScheme: scheme === "system" ? undefined : scheme }}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
            />
          </div>
        ) : (
          <div className="lc-diff-wait">
            {failed ? <span className="lc-quiet">{failed}</span> : <span className="l-shimmer">Opening {shown(target)}</span>}
          </div>
        )}
        {drawnPointer && pointerLife.mounted && (
          <span className="lc-br-pointer" data-lit={pointerLit || undefined} data-closing={pointerLife.closing || undefined} style={{ transform: `translate3d(${drawnPointer.left}px, ${drawnPointer.top}px, 0)` }} aria-hidden>
            {pointer?.click && <span key={pointer.seq} className="lc-br-pointer-pulse" />}
            <svg width="18" height="18" viewBox="0 0 18 18">
              <path d="M2.5 1.75 15 8.1l-5.6 1.45L6.9 15Z" />
            </svg>
          </span>
        )}
        <Over plain open={picking} className="lc-br-hint l-glass">
          Point at an element and click it. Escape stops.
        </Over>
        <Over plain open={driving > 0 && !picking} className="lc-br-hint lc-br-agent l-glass" role="status">
          <StateMark state="working" size={12} />
          {agentName} is using this page
        </Over>
        <Over open={Boolean(picked && card)} className="lc-br-ask l-glass" style={card ? { left: card.left, top: card.top } : undefined} role="dialog" aria-label={`Ask ${agentName} about this element`}>
          {picked && (
            <>
              <div className="lc-br-ask-h">
                <span className="lc-code">{picked.selector}</span>
                <span className="lc-quiet lc-br-ask-p">{picked.text ? `“${picked.text.slice(0, 48)}${picked.text.length > 48 ? "…" : ""}”` : picked.path}</span>
                <button type="button" className="lc-ib l-focus" aria-label="Close" onClick={() => setPicked(null)}>
                  <I.close size={16} />
                </button>
              </div>
              {/* The message box's field and Send, as the canvas's comment card has them: the element goes with your words. */}
              <SendBox autoFocus value={question} onChange={setQuestion} label={`Ask ${agentName} about this. Sends the element and where it sits`} placeholder={`Ask ${agentName} about this`} onSend={() => void ask()} onEscape={() => setPicked(null)} />
            </>
          )}
        </Over>
      </div>
      {/* The surface's foot is the Console's toggle: its name, its counts, its last line; its drawer opens upward, over the toggle. */}
      <div className="lc-br-console" data-open={consoleOpen || undefined}>
        <PaneDrawer open={consoleOpen}>
          <div className="lc-br-logs" role="log" aria-label="Console">
            {logs.length === 0 ? <p className="lc-quiet">What the page logs shows up here.</p> : logs.map((l) => <LogLine key={l.n} l={l} />)}
          </div>
        </PaneDrawer>
        <button type="button" className="lc-br-console-h l-focus" aria-expanded={consoleOpen} onClick={() => setConsoleOpen((o) => !o)}>
          <I.chevU size={12} />
          <b>Console</b>
          <span className="lc-quiet">
            {logs.length ? `${logs.length} ${logs.length === 1 ? "line" : "lines"}, ${errors ? `${errors} ${errors === 1 ? "error" : "errors"}` : "no errors"}` : "Nothing yet"}
          </span>
          {!consoleOpen && logs.length > 0 && <span className="lc-mono lc-br-last" data-level={logs[logs.length - 1].level}>{logs[logs.length - 1].text}</span>}
        </button>
      </div>
    </div>
  );
}

const WIDTH_WORD: Record<Width, string> = { panel: "Panel width", desktop: "Desktop", tablet: "Tablet", phone: "Phone" };
const SCHEME_WORD: Record<Scheme, string> = { system: "As the app", light: "Light", dark: "Dark" };

/** One console line, drawn once: a new line doesn't redraw the 199 before it. */
const LogLine = memo(function LogLine({ l }: { l: Log }) {
  return (
    <div className="lc-br-log lc-mono" data-level={l.level}>
      <time>{new Date(l.at).toLocaleTimeString(locale("en-GB"))}</time>
      <span>{l.text}</span>
    </div>
  );
});

/** What Run says on an entry that would show what it runs before it does. */
const FIRST = "Shows what it runs first";

/**
  An entry of launch.json before it runs, as the engine would run it: the command, the folder, the
  environment as the file writes it (a variable that changes what runs is said so) and the port.
  High risk (such a variable, or a command that is) holds to run, as an add-on with a program
  holds to allow. `key` makes each ask its own card, so one the file changed under comes up afresh.
*/
export function RunAsk({ asked: { name, ask }, onYes, onNo }: { asked: { name: string; ask: LaunchAsk }; onYes: () => Promise<void>; onNo: () => void }) {
  const env = Object.entries(ask.env);
  const high = ask.risk === "high";
  const fresh = useFreshPress(ask.key);
  return (
    <div className="lc-br-run-fresh" {...fresh}>
    <ApprovalCard
      key={ask.key}
      className="lc-br-run-ask"
      ask="From .claude/launch.json"
      title={`Run ${name}?`}
      description="Liner Code hasn't run this entry as it is now."
      icon={<I.server size={16} />}
      risk={ask.risk}
      hold={high}
      fields={[
        { label: "Command", value: <code className="lc-ask-cmd">{ask.command}</code> },
        { label: "Where", value: <code className="lc-ask-cmd">{os.tilde(ask.cwd)}</code> },
        ...(env.length
          ? [
              {
                label: "Environment",
                value: (
                  <span className="lc-br-env">
                    {env.map(([k, v]) => (
                      <span key={k} className="lc-br-envrow">
                        <code className="lc-ask-cmd">
                          <EnvLine k={k} v={v} />
                        </code>
                        {ask.risky?.includes(k) && <span className="lc-br-risky">changes what runs</span>}
                      </span>
                    ))}
                  </span>
                ),
              },
            ]
          : []),
        { label: "Port", value: <span className="l-num">{ask.port}</span> },
      ]}
      approveLabel={high ? "Hold to run" : "Run it"}
      denyLabel="Not now"
      explain={false}
      onApprove={onYes}
      onDeny={onNo}
      approvedText={`Running ${name}`}
      deniedText="Not run"
    />
    </div>
  );
}

/**
  The address's list (board 4 topic 5): it answers "where is my app?". The address itself to type into, then this session's
  own servers first (what its agent, its Terminal or its folder started; "No server listening yet" while there is none),
  the folder's launch.json servers (each opens to the side: Open, Run, Restart, Stop) and its own pages; ports other apps
  hold on this Mac wait behind one row, Other ports on this Mac, since they are almost never it; and a grey foot line on
  where this session's servers come from.
*/
function AddressList({ address, setAddress, onGo, servers, pressing, pages, own, others, where, error, onRun, onStop, onStopAll, onOpenServer, onOpenPage }: { address: string; setAddress: (a: string) => void; onGo: (a: string) => void; servers: LaunchServer[]; pressing: string | null; pages: string[]; own: LocalServer[]; others: LocalServer[]; /** The computer they are on. */ where: string; error?: string; onRun: (name: string, again?: boolean) => void; onStop: (name: string) => void; onStopAll: () => void; onOpenServer: (s: LaunchServer) => void; onOpenPage: (t: Target) => void }) {
  const running = servers.filter((s) => s.status !== "stopped" && !s.problem).length;
  // With a launch.json server up, the Dev servers group says where the app is; else the first group says nothing listens yet.
  const none = own.length === 0 && running === 0;
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onGo(address);
        }}
      >
        <label className="lc-pop-find">
          <I.globe size={16} />
          <input type="text" data-autofocus value={address} onChange={(e) => setAddress(e.target.value)} placeholder="A port, an address or a file" aria-label="Address" title="5173, localhost:3000 or index.html" spellCheck={false} />
        </label>
      </form>
      {(own.length > 0 || none) && (
        <>
          <Sep />
          <PanelHead tip="Servers come from .claude/launch.json and what this session starts.">This session</PanelHead>
          {own.map((p) => (
            <Row key={p.port} title={`localhost:${p.port}`} icon={<I.globe size={14} />} end={p.process} onPick={() => onOpenPage({ port: p.port, path: "/" })} />
          ))}
          {own.length === 0 && <Row title="No server listening yet" icon={<I.globe size={14} />} disabled />}
        </>
      )}
      {servers.length > 0 && (
        <>
          <Sep />
          <PanelHead end={runningNote(servers)} tip="From .claude/launch.json">
            Dev servers
          </PanelHead>
          {servers.map((s) => {
            const busy = pressing === s.name || pressing === "*";
            const note = launchNote(s);
            return (
              <SubMenu key={s.name} title={s.name} icon={s.status === "starting" || busy ? <StateMark state="working" size={14} /> : <I.server size={14} />} value={serverValue(s)} label={s.name}>
                {() => (
                  <>
                    {s.status === "running" && <Row title="Open its page" icon={<I.globe size={14} />} end={`:${s.at}`} onPick={() => onOpenServer(s)} />}
                    {s.status === "stopped" ? (
                      <Row title="Run" icon={<I.play size={14} />} note={s.problem ?? (s.ask ? FIRST : undefined)} keepNote={Boolean(s.problem)} disabled={busy || Boolean(s.problem)} onPick={() => onRun(s.name)} />
                    ) : (
                      <>
                        {s.status === "running" && <Row title="Restart" icon={<I.refresh size={14} />} note={s.ask ? FIRST : s.changed ? "With launch.json as it is now" : undefined} disabled={busy} onPick={() => onRun(s.name, true)} />}
                        <Sep />
                        <Row title="Stop" icon={<I.stopped size={16} />} red disabled={busy} onPick={() => onStop(s.name)} />
                      </>
                    )}
                    {note && (
                      <>
                        <MenuFoot>
                          <span title={s.ended?.tail?.slice(-6).join("\n")}>{note}</span>
                        </MenuFoot>
                      </>
                    )}
                  </>
                )}
              </SubMenu>
            );
          })}
          {running > 1 && <Row title="Stop all" icon={<I.stopped size={16} />} red disabled={pressing === "*"} onPick={onStopAll} />}
        </>
      )}
      {pages.length > 0 && (
        <>
          <Sep />
          <PanelHead>Pages in this folder</PanelHead>
          {pages.slice(0, 8).map((f) => (
            <Row key={f} title={f} icon={<I.file size={14} />} onPick={() => onOpenPage({ port: null, path: `/${f}` })} />
          ))}
        </>
      )}
      {others.length > 0 && (
        <>
          <Sep />
          <SubMenu title="Other ports" note={`What else listens on ${where}`} icon={<I.globe size={14} />} value={others.length} label={`Other ports on ${where}`}>
            {() =>
              others.map((p) => <Row key={p.port} title={`localhost:${p.port}`} icon={<I.globe size={14} />} end={p.process} onPick={() => onOpenPage({ port: p.port, path: "/" })} />)
            }
          </SubMenu>
        </>
      )}
      {error && <MenuFoot>{error}</MenuFoot>}
    </>
  );
}

/** Where the page would be while its launch.json server is starting or stopped: why, what it last printed when it failed, and Run. */
function ServerDown({ server: s, pressing, onRun }: { server: LaunchServer; pressing: boolean; onRun: () => void }) {
  if (s.status === "starting")
    return (
      <div className="lc-diff-wait">
        <span className="l-shimmer">Starting {s.name}</span>
      </div>
    );
  const why = s.asleep ? "It stopped while no session in this folder was on screen. It starts again in a moment." : (tr(s.ended?.reason.split("\n")[0]) ?? "It isn't running.");
  return (
    <div className="lc-br-down">
      <I.server size={20} />
      <b>{s.name} isn't running</b>
      <p>{why}</p>
      {s.ended?.failed && s.ended.tail?.length ? <pre className="lc-br-tail lc-mono">{s.ended.tail.slice(-8).join("\n")}</pre> : null}
      {!s.asleep && (
        <button type="button" className="lc-btn" data-kind="primary" data-size="sm" title={s.ask ? FIRST : undefined} disabled={pressing || Boolean(s.problem)} onClick={onRun}>
          <I.play size={12} />
          Run {s.name}
        </button>
      )}
    </div>
  );
}
