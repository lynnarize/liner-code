/*
  The Design surface: the session's designs (engine/src/designs.ts), each drawn full size in a
  frame at the size it's made for (desktop, tablet, phone), fitted to the panel. Live is the
  design's file as it is now, served from the session's folder so its scripts and the pictures
  beside it work, and drawn again each time the agent edits it: the new drawing loads behind the
  old and takes its place when it's ready, so nothing flashes. A version is that state as it was
  kept, drawn on its own with no way into the app. Pick a part of it and say what should change:
  the comment goes to the agent with the element. Build hands the design to the agent to make it
  for real, and the surface remembers which version you had built.

  The timeline's card for each version (DesignCard) draws a small picture of it and opens it here.
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type TransitionEvent } from "react";
import { createPortal } from "react-dom";
import type { DesignInfo, DesignSize, Item, Thread } from "@contracts";
import { DESIGN_FRAME_STYLE, DESIGNS_FOLDER, PACE, paceName } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "./bridge";
import { designBox } from "./browserFrame";
import { langOf, linesOf, tokensOf, Toks } from "./code";
import { DesignMini, useSessionDesign } from "./DesignMini";
import { getState, onStream, rpc, useEngine } from "./engine";
import { PLACE } from "./place";
import { I } from "./icons";
import { setFace } from "./face";
import { agentOf } from "./model";
import { updateLook, useLook } from "./look";
import { SurfaceNote, useCwd, useKeptDock } from "./Surfaces";
import { copyText, PanelHead, Pop, Row, saidCopied, Sep, SubMenu, usePresence } from "./ui";
import { MOTION } from "./motion.ts";
import { Over, PANE_PICK, PANE_TOOL, PaneButton, PaneFoot, PaneHead, PaneTool } from "./Pane";
import * as os from "./os";
import { SendBox } from "./Composer";
import { LOCALE } from "./lang.ts";
import "./design.css";

type DesignItem = Extract<Item, { kind: "design" }>;
type Picked = { selector: string; path: string; text: string; html: string; rect: { x: number; y: number; w: number; h: number } };
type Scheme = "system" | "light" | "dark";

/** The frame each size is drawn in (the engine's DESIGN_FRAME). */
export const FRAME: Record<DesignSize, { width: number; height: number }> = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 834, height: 1112 },
  phone: { width: 390, height: 844 },
};

/** Each design of a session with all its versions, oldest first; the design shown last comes first. */
export function designsIn(items: Item[]) {
  const by = new Map<string, { versions: DesignItem[]; last: number }>();
  items.forEach((it, i) => {
    if (it.kind !== "design") return;
    const d = by.get(it.design) ?? { versions: [], last: i };
    d.versions.push(it);
    d.last = i;
    by.set(it.design, d);
  });
  return [...by.values()]
    .sort((a, b) => b.last - a.last)
    .map(({ versions }) => {
      const sorted = [...versions].sort((a, b) => a.version - b.version);
      return { item: sorted[sorted.length - 1], versions: sorted };
    });
}

/** A path in the session's folder as its address on the folder's server. */
const served = (base: string, path: string) => `${base}/${path.split("/").map(encodeURIComponent).join("/")}`;
const noQuery = (url: string) => url.replace(/\?.*$/, "");

/**
  A version drawn on its own (no origin of its own: it can't reach the app) can't use
  localStorage or sessionStorage, which throw there; a page that does gets ones that keep its
  values for as long as it's open. Its own scrollbar doesn't show down the frame's edge. First of all,
  how often it may move (contracts/src/pace.ts).
*/
export const SHIM = `<script>${PACE}</script><script>(()=>{const m=()=>{const s=new Map();return{getItem:k=>s.has(String(k))?s.get(String(k)):null,setItem:(k,v)=>void s.set(String(k),String(v)),removeItem:k=>void s.delete(String(k)),clear:()=>s.clear(),key:i=>[...s.keys()][i]??null,get length(){return s.size}}};for(const n of["localStorage","sessionStorage"]){try{void window[n].length}catch{try{Object.defineProperty(window,n,{value:m(),configurable:true})}catch{}}}})()</script>${DESIGN_FRAME_STYLE}`;
export const withShim = (html: string) => (/<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + SHIM) : SHIM + html);

/**
  A scaled design's box, in whole pixels and never past the design: the design covers it to its
  edges, with no sliver of what's behind it showing down one side.
*/
const px = (n: number) => Math.floor(n + 1e-6);
/*
  The room round the board in its stage (design.css .lc-dz-wrap: 24 either side; 24 over it, then 10, the 14px caption and 56
  under it). The board is centred by auto margins, so it lands on a whole pixel only when the room left over is even: a side
  of the board is made a pixel shorter where it would be odd (it stood on a half pixel, its ring soft).
*/
const WRAP_X = 48;
const WRAP_Y = 104;
const evenTo = (n: number, room: number) => (room > n && (room - n) % 2 ? n - 1 : n);

/** Versions' HTML, kept while the app is open: a version never changes. */
const kept = new Map<string, Promise<string>>();
export function versionHtml(threadId: string, design: string, version: number) {
  const key = `${threadId}:${design}:${version}`;
  let p = kept.get(key);
  if (!p) {
    p = rpc("design.read", { threadId, design, version }).then((r) => r.html);
    p.catch(() => kept.delete(key));
    kept.set(key, p);
  }
  return p;
}

/** The sizes a design is drawn at, with their icons. */
const SIZES: { id: DesignSize; label: string }[] = [
  { id: "desktop", label: "Desktop" },
  { id: "tablet", label: "Tablet" },
  { id: "phone", label: "Phone" },
];
const sizeWord = (id: DesignSize) => SIZES.find((x) => x.id === id)!.label.toLowerCase();
/** Zoom steps on the canvas; Fit leaves them for the panel's width. */
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2];

/** What Build sends: make the design for real, with the project's own parts. */
const buildAsk = (d: DesignItem) =>
  `Build the design “${d.title}” into the app: version ${d.version}, in \`${d.path}\`. Read the design file first, then make the real thing with this project's own components, styles and conventions, matching its layout, spacing, type and colours closely. The design is a picture of the result, not code to paste in. When it's done, say what you couldn't match, if anything.`;
/** Hands a version to the agent to build, and remembers it was built. */
async function buildDesign(thread: Thread, d: DesignItem, agentName: string) {
  try {
    await rpc("thread.send", { id: thread.id, text: buildAsk(d), mode: thread.status === "running" ? "queue" : undefined });
    toast(`Asked ${agentName} to build “${d.title}”`);
  } catch (e) {
    toast.error(e instanceof Error ? e.message : String(e));
    return null;
  }
  return rpc("design.built", { threadId: thread.id, design: d.design, version: d.version }).catch(() => null);
}

/** In-flight Open in Liner Design calls, by thread, design and version, so a double-click doesn't adopt twice. */
const openingDesign = new Map<string, Promise<void>>();
/**
  "Open in Liner Design": the design as a frame of the folder's design file named after it (made the
  first time, its frame's HTML replaced after that), shown on the canvas in the same session.
*/
export function openInLinerDesign(thread: Thread, d: { design: string; title: string; size: DesignSize; version?: number }) {
  const key = `${thread.id}:${d.design}:${d.version ?? "live"}`;
  const inflight = openingDesign.get(key);
  if (inflight) return inflight;
  const run = (async () => {
    try {
      const html = d.version ? await versionHtml(thread.id, d.design, d.version) : (await rpc("design.read", { threadId: thread.id, design: d.design })).html;
      const cwd = thread.worktree?.path ?? getState().projects.find((p) => p.id === thread.projectId)?.path;
      if (!cwd) return;
      // Liner Design's store loads only now, when it's asked for.
      const { design } = await import("./design/store");
      const file = await design.adopt(cwd, { title: d.title, html, size: d.size, threadId: thread.id });
      window.dispatchEvent(new CustomEvent("lc:open-liner-design", { detail: { threadId: thread.id, cwd, file } }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      openingDesign.delete(key);
    }
  })();
  openingDesign.set(key, run);
  return run;
}

/** Designs open beside the chat or in it; a design's own menu changes it for all of them. */
function switchWhere(to: "panel" | "chat") {
  updateLook({ designs: to });
  toast(to === "chat" ? "Designs now show in the chat" : "Designs now open beside the chat", { description: "Settings › Appearance › Layout", duration: 3000 });
}

const ago = (at: number) => {
  const s = Math.round((Date.now() - at) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(at).toLocaleDateString(LOCALE);
};

/* ---------- Opening a design, from the timeline or when an agent shows one ---------- */

type Want = { threadId: string; design?: string; version?: number; auto?: boolean; at: number };
let waiting: Want | null = null;
const takers = new Map<(w: Want) => void, string>();
/** Brings up the session's Design surface on a design (a version of it, or its file now). */
export function openInDesign(threadId: string, design?: string, version?: number) {
  window.dispatchEvent(new CustomEvent("lc:open-design", { detail: { threadId, design, version } }));
}
window.addEventListener("lc:open-design", (e) => {
  const d = (e as CustomEvent<Omit<Want, "at">>).detail;
  if (!d?.threadId) return;
  const w: Want = { ...d, at: Date.now() };
  // On screen, it's taken now; else it waits for the Design surface the session is bringing up.
  // Another session's Design on screen (Open beside) doesn't count: it isn't asked (as Files.tsx's links).
  const here = [...takers].filter(([, id]) => id === w.threadId);
  if (here.length) for (const [f] of here) f(w);
  else waiting = w;
});
function takeWaiting(threadId: string) {
  const w = waiting;
  if (!w || w.threadId !== threadId) return null;
  waiting = null;
  return Date.now() - w.at < 10_000 ? w : null;
}
/** An agent showed a design: its session brings the Design surface up on it (Session.tsx decides whether to). */
export function startDesigns() {
  return onStream((e) => {
    if (e.type === "item" && e.item.kind === "design") window.dispatchEvent(new CustomEvent("lc:open-design", { detail: { threadId: e.threadId, design: e.item.design, auto: true } }));
  });
}

/* ---------- No designs yet: start one ---------- */

type StartSize = "desktop+phone" | DesignSize;
/** What a new design is drawn for, as Design Home offers it (design/DesignHome.tsx). */
const START_SIZES: { id: StartSize; label: string }[] = [
  { id: "desktop+phone", label: "Desktop and phone" },
  { id: "desktop", label: "Desktop" },
  { id: "tablet", label: "Tablet" },
  { id: "phone", label: "Phone" },
];

/**
  The surface with no design yet: the Design face's own start. Where it lives (this session's
  project, or on its own in Liner Designs) and what it's drawn for, then New design, which makes it
  as the Design face's New design does (design/session.ts newDesign) and shows it there: a design
  opens in its tab in Liner Design, so the window turns to that face.
*/
function DesignStart({ thread }: { thread: Thread }) {
  const project = useEngine((s) => s.projects.find((p) => p.id === thread.projectId));
  // A design on its own (or its session) has no project to put another in: those start on their own.
  const inProject = project && project.kind !== "design" ? project : undefined;
  const [here, setHere] = useState(!!inProject);
  const [size, setSize] = useState<StartSize>("desktop+phone");
  const [making, setMaking] = useState(false);
  const start = async () => {
    setMaking(true);
    try {
      const { newDesign } = await import("./design/session");
      await newDesign({ ...(here && inProject ? { projectId: inProject.id } : {}), size });
      setFace("design");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setMaking(false);
    }
  };
  return (
    <>
    <PaneHead />
    <SurfaceNote
      icon={<I.design size={20} />}
      title="No designs yet"
      action={
        <div className="lc-dz-start">
          {/* Where it lives, picked as Design Home picks it: one chip with a menu, beside what it's drawn for. */}
          {inProject && (
            <Pop label={`Where the design lives: ${here ? inProject.name : "on its own"}. Change it`} triggerClass="lc-pb" trigger={<><I.folder size={14} /><span className="lc-strip-cap">{here ? inProject.name : "On its own"}</span><I.chevD size={12} /></>} menu>
              {(close) => (
                <>
                  <Row title={inProject.name} note="Beside its code, ready to build" on={here} onPick={() => (close(), setHere(true))} />
                  <Row title="On its own" note={`In ${DESIGNS_FOLDER}. No project needed`} on={!here} onPick={() => (close(), setHere(false))} />
                </>
              )}
            </Pop>
          )}
          <Pop label={`What it's drawn for: ${START_SIZES.find((x) => x.id === size)?.label}. Change it`} triggerClass="lc-pb" trigger={<><I.monitor size={14} /><span className="lc-strip-cap">{START_SIZES.find((x) => x.id === size)?.label}</span><I.chevD size={12} /></>} menu>
            {(close) => START_SIZES.map((x) => <Row key={x.id} title={x.label} on={x.id === size} onPick={() => (close(), setSize(x.id))} />)}
          </Pop>
          <PaneButton ink icon={<I.plus size={14} />} disabled={making} onClick={() => void start()}>
            New design
          </PaneButton>
        </div>
      }
    >
      Start one here. It opens in Liner Design, where you draw it with the agent and have it built.
    </SurfaceNote>
    </>
  );
}

/* ---------- The surface ---------- */

/**
  The session's Liner Design file, when it has one (DesignMini.tsx): a small view of its canvas,
  kept in step, with Open in Liner Design. Designs an agent showed in the chat (design_show) are
  still there when the session has both, in the head's design picker beside the file; one you open
  from the timeline turns the surface to them (an agent showing one doesn't). With neither, the
  start below, as before.
*/
export function DesignSurface({ thread, items, agentName, visible }: { thread: Thread; items: Item[]; agentName: string; visible: boolean }) {
  const cwd = useCwd(thread);
  const file = useSessionDesign(thread, items, cwd, visible);
  const older = useMemo(() => designsIn(items).length, [items]);
  const [show, setShow] = useState<"canvas" | "older">("canvas");
  useEffect(() => {
    const on = (e: Event) => {
      // Asked for by you (the timeline's Open in the panel); an agent showing one doesn't take the canvas away.
      const d = (e as CustomEvent<{ threadId?: string; design?: string; auto?: boolean }>).detail;
      if (d?.threadId === thread.id && d.design && !d.auto) setShow("older");
    };
    window.addEventListener("lc:open-design", on);
    return () => window.removeEventListener("lc:open-design", on);
  }, [thread.id]);
  if (!file) return <OlderDesigns thread={thread} items={items} agentName={agentName} visible={visible} />;
  // Both: the head's design picker holds the canvas's file and the designs shown in chat, in place of a two-way switch.
  const chat = older > 0 ? designsIn(items) : [];
  if (chat.length && show === "older") return <OlderDesigns thread={thread} items={items} agentName={agentName} visible={visible} canvas={{ title: file, onPick: () => setShow("canvas") }} />;
  return <DesignMini thread={thread} items={items} cwd={cwd} file={file} agentName={agentName} visible={visible} chat={chat.map((x) => ({ design: x.item.design, title: x.item.title }))} onChat={(design) => (setShow("older"), openInDesign(thread.id, design))} />;
}

/** The designs an agent showed in the chat. `canvas`: the session's Liner Design file too, first in the head's picker. */
function OlderDesigns({ thread, items, agentName, visible, canvas }: { thread: Thread; items: Item[]; agentName: string; visible: boolean; canvas?: { title: string; onPick: () => void } }) {
  const designs = useMemo(() => designsIn(items), [items]);
  const where = useLook().designs;
  const cwd = useCwd(thread);
  const [sel, setSel] = useState<string | null>(null);
  const [version, setVersion] = useState<number | "live">("live");
  const [view, setView] = useState<"design" | "code">("design");
  const [sizes, setSizes] = useState<Record<string, DesignSize>>({});
  // Fit (null) follows the panel's width; a step on the zoom pill holds until you fit again.
  const [zoom, setZoom] = useState<number | null>(null);
  const [scheme, setScheme] = useState<Scheme>("system");
  const [info, setInfo] = useState<DesignInfo[]>([]);
  const [base, setBase] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  // Two frames that take turns: the one in front, and one loading the next drawing behind it.
  const [slots, setSlots] = useState<[string | null, string | null]>([null, null]);
  const [front, setFront] = useState<0 | 1>(0);
  const shown = slots[front];
  const [oldHtml, setOldHtml] = useState<string | null>(null);
  // The code shown, and which design and version it's of: another's isn't shown under this one's name.
  const [code, setCode] = useState<{ of: string; html: string; error?: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [comment, setComment] = useState("");
  const [box, setBox] = useState({ w: 0, h: 0 });
  const stage = useRef<HTMLDivElement>(null);
  const live = useRef<HTMLIFrameElement | null>(null);

  const d = designs.find((x) => x.item.design === sel) ?? designs[0];
  const latest = d?.item;
  const size: DesignSize = (latest && sizes[latest.design]) ?? latest?.size ?? "desktop";
  const shownVersion = version === "live" ? undefined : d?.versions.find((v) => v.version === version);
  const built = latest ? info.find((x) => x.design === latest.design)?.built : undefined;

  // Asked from elsewhere: the timeline's Open, or an agent showing one.
  useEffect(() => {
    const take = (w: Want) => {
      if (w.design) setSel(w.design);
      setVersion(w.version ?? "live");
      setPicked(null);
    };
    takers.set(take, thread.id);
    const w = takeWaiting(thread.id);
    if (w) take(w);
    return () => void takers.delete(take);
  }, [thread.id]);

  // The folder's server, once; the designs' files are watched while this is open. Both are asked again
  // after a reconnect: a restarted engine serves from a new port and watches nothing.
  const any = designs.length > 0;
  const connected = useEngine((s) => s.connected);
  useEffect(() => {
    if (!any || !connected) return;
    let live = true;
    void rpc("browser.files", { threadId: thread.id })
      .then((r) => live && setBase(r.url))
      .catch(() => live && setBase(null));
    void rpc("design.watch", { threadId: thread.id, on: true }).catch(() => {});
    return () => {
      live = false;
      void rpc("design.watch", { threadId: thread.id, on: false }).catch(() => {});
    };
  }, [thread.id, any, connected]);
  // Which version of each you had built: asked again when a version comes.
  const versions = designs.reduce((n, x) => n + x.versions.length, 0);
  useEffect(() => {
    if (!any) return;
    void rpc("design.list", { threadId: thread.id })
      .then(setInfo)
      .catch(() => {});
  }, [thread.id, versions]);

  // The agent editing the file: it's drawn again.
  useEffect(
    () =>
      onStream((e) => {
        if (e.type === "design.changed" && e.threadId === thread.id && e.design === latest?.design) setRev((r) => r + 1);
      }),
    [thread.id, latest?.design],
  );

  // Live: the file now. The same design drawn again loads in the frame behind and comes to the
  // front when it has loaded; another design takes the front frame at once. Neither frame moves
  // in the page (a frame that moves loads again).
  const liveSrc = base && latest ? `${served(base, latest.path)}?v=${latest.version}.${rev}` : null;
  const wanted = useRef(liveSrc);
  wanted.current = liveSrc;
  useEffect(() => {
    if (!liveSrc || liveSrc === slots[front]) return;
    const now = slots[front];
    if (now && noQuery(now) === noQuery(liveSrc)) setSlots((s) => (front === 0 ? [s[0], liveSrc] : [liveSrc, s[1]]));
    else setSlots((s) => (front === 0 ? [liveSrc, s[1]] : [s[0], liveSrc]));
  }, [liveSrc]);
  // The code view takes the frame away, and the picker with it.
  useEffect(() => {
    setPicked(null);
    setPicking(false);
  }, [latest?.design, version, shown, view]);

  // A version, or the code: read when it's what's shown.
  useEffect(() => {
    if (!latest || !shownVersion) return setOldHtml(null);
    let on = true;
    setOldHtml(null);
    void versionHtml(thread.id, latest.design, shownVersion.version)
      .then((h) => on && setOldHtml(h))
      .catch((e) => on && setOldHtml(`<p style="font:14px system-ui;color:#888;padding:24px">${String(e instanceof Error ? e.message : e)}</p>`));
    return () => {
      on = false;
    };
  }, [thread.id, latest?.design, shownVersion?.version]);
  const codeOf = `${latest?.design}:${shownVersion?.version ?? "live"}`;
  const codeNow = code?.of === codeOf ? code : null;
  useEffect(() => {
    if (view !== "code" || !latest) return;
    let on = true;
    void (shownVersion ? versionHtml(thread.id, latest.design, shownVersion.version) : rpc("design.read", { threadId: thread.id, design: latest.design }).then((r) => r.html))
      .then((html) => on && setCode({ of: codeOf, html }))
      .catch((e) => on && setCode({ of: codeOf, html: "", error: e instanceof Error ? e.message : String(e) }));
    return () => {
      on = false;
    };
  }, [view, thread.id, latest?.design, latest?.version, shownVersion?.version, rev]);

  // The stage's size, for fitting the frame.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [any, view]);

  // What the page says through the probe: the part you picked.
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== live.current?.contentWindow || !e.data?.__liner) return;
      const m = e.data as { kind: string } & Record<string, unknown>;
      if (m.kind === "picked") {
        setPicking(false);
        setPicked(m as unknown as Picked);
        setComment("");
      } else if (m.kind === "unpicked") setPicking(false);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);
  const cmd = (c: string) => live.current?.contentWindow?.postMessage({ __linerCmd: c }, "*");

  const { width: W, height: H } = FRAME[size];
  const fitScale = box.w ? Math.min(1, (box.w - 48) / W) : 1;
  const scale = zoom ?? fitScale;
  const zoomBy = (step: 1 | -1) => setZoom(() => (step > 0 ? ZOOMS.find((z) => z > scale + 0.001) : [...ZOOMS].reverse().find((z) => z < scale - 0.001)) ?? scale);
  // A desktop design fills the canvas's height, under its margins and caption; a tablet or phone keeps its screen.
  const frameH = size === "desktop" && box.h ? Math.max(H, Math.floor((box.h - 110) / scale)) : H;

  // The page is laid out at its new zoom at once, and only then glides there from the size it had, in step with its board
  // (design.css .lc-dz-board, whose own time and curve it takes: none while the panel is dragged or with Reduce motion).
  // The zoom itself is never eased: the page would lay out again, and its canvas be made anew, at every step of the way.
  const drawn = useRef<HTMLDivElement>(null);
  const was = useRef(0);
  useLayoutEffect(() => {
    const from = was.current;
    was.current = box.w ? scale : 0;
    const el = drawn.current;
    if (!el?.parentElement || !from || !box.w || from === scale) return;
    const cs = getComputedStyle(el.parentElement);
    const ms = parseFloat(cs.transitionDuration) * 1000;
    if (ms > 0) el.animate([{ transform: `scale(${from / scale})` }, { transform: "none" }], { duration: ms, easing: cs.transitionTimingFunction.split(/,(?![^(]*\))/)[0] });
  }, [scale, box.w]);

  // Where the comment card sits: under the part, inside the stage, past its scroll.
  const card = useMemo(() => {
    const st = stage.current;
    const f = live.current;
    if (!picked || !st || !f) return null;
    const fr = f.getBoundingClientRect();
    const sr = st.getBoundingClientRect();
    const left = Math.max(8, Math.min(fr.left - sr.left + picked.rect.x * scale, st.clientWidth - 328));
    const below = fr.top - sr.top + st.scrollTop + (picked.rect.y + picked.rect.h) * scale + 8;
    const top = below + 150 > st.scrollTop + st.clientHeight ? Math.max(st.scrollTop + 8, fr.top - sr.top + st.scrollTop + picked.rect.y * scale - 158) : below;
    return { left, top };
    // The zoom and the stage's size move the part, so the card goes with them, not only with the pick.
  }, [picked, scale, box]);

  const send = async (text: string, said: string) => {
    try {
      await rpc("thread.send", { id: thread.id, text, mode: thread.status === "running" ? "queue" : undefined });
      toast(said);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      return false;
    }
  };

  // Two quick Enters are one comment.
  const sending = useRef(false);
  const ask = async () => {
    if (!picked || !comment.trim() || !latest || sending.current) return;
    sending.current = true;
    const quote = picked.text ? ` (“${picked.text.slice(0, 80)}${picked.text.length > 80 ? "…" : ""}”)` : "";
    const text = `${comment.trim()}\n\nThat's about this part of the design “${latest.title}” (\`${latest.path}\`): \`${picked.selector}\`${quote}, at ${picked.path}:\n\n\`\`\`html\n${picked.html}\n\`\`\`\n\nChange the design's file, then show it again with design_show.`;
    if (await send(text, `Sent to ${agentName}`)) setPicked(null);
    sending.current = false;
  };

  const build = async () => {
    if (!latest) return;
    const now = await buildDesign(thread, latest, agentName);
    if (now) setInfo(now);
  };

  const restore = async () => {
    if (!latest || !shownVersion) return;
    try {
      await rpc("design.restore", { threadId: thread.id, design: latest.design, version: shownVersion.version });
      setVersion("live");
      toast(`Version ${shownVersion.version} is back`, { description: `As version ${latest.version + 1}, in ${latest.path}` });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const copy = async () => {
    if (!latest) return;
    try {
      const html = shownVersion ? await versionHtml(thread.id, latest.design, shownVersion.version) : (await rpc("design.read", { threadId: thread.id, design: latest.design })).html;
      if (await copyText(html)) saidCopied("Copied the design's HTML");
    } catch {
      toast.error("Couldn't copy it");
    }
  };

  if (!latest) return <DesignStart thread={thread} />;

  const toks = view === "code" && codeNow ? tokensOf(linesOf(codeNow.html), langOf("design.html")) : [];
  const frameStyle = { ...designBox(W, frameH, scale), colorScheme: scheme === "system" ? undefined : scheme };

  const builtNote = built ? (built.version < latest.version ? `built v${built.version}, changed since` : `built v${built.version}`) : null;

  const sizeLabel = SIZES.find((x) => x.id === size)?.label ?? size;
  const schemeLabel = scheme === "system" ? "As the app" : scheme === "light" ? "Light" : "Dark";
  return (
    <div className="lc-dz">
      {/* The frame's head: which design and which version, then the comment pick, the code and the rest under one ···. */}
      <PaneHead
        shows={
          <>
            <Pop label="Designs in this session" menu triggerClass={PANE_PICK} trigger={<><span className="lc-dz-pname">{latest.title}</span><I.chevD size={12} /></>}>
              {(close) => (
                <div className="lc-dz-menu">
                  {canvas && (
                    <>
                      <PanelHead>Liner Design</PanelHead>
                      <Row title={canvas.title} icon={<I.design size={14} />} onPick={() => (close(), canvas.onPick())} />
                      <Sep />
                    </>
                  )}
                  <PanelHead>{canvas ? "Shown in chat" : "Designs in this session"}</PanelHead>
                  {designs.map((x) => (
                    <Row
                      key={x.item.design}
                      title={x.item.title}
                      note={`${x.versions.length === 1 ? "1 version" : `${x.versions.length} versions`} · ${sizeWord(x.item.size)} · ${ago(x.item.at)}`}
                      end={ago(x.item.at)}
                      on={x.item.design === latest.design}
                      onPick={() => (setSel(x.item.design), setVersion("live"), close())}
                    />
                  ))}
                </div>
              )}
            </Pop>
            <Pop
              label="Versions"
              menu
              triggerClass={PANE_PICK}
              trigger={
                <>
                  {shownVersion ? `v${shownVersion.version}` : `v${latest.version}`}
                  {!shownVersion && <span className="lc-dz-wide"> · Live</span>}
                  <I.chevD size={12} />
                </>
              }
            >
              {(close) => (
                <div className="lc-dz-menu">
                  <Row title="Live" note={`${latest.path}, as it is now`} end="Now" on={version === "live"} onPick={() => (setVersion("live"), close())} />
                  {[...d.versions].reverse().map((v) => (
                    <Row
                      key={v.id}
                      title={`Version ${v.version}${built?.version === v.version ? " · built" : ""}`}
                      note={`${v.note ?? (v.version === 1 ? "The first draft" : "Changed")} · ${ago(v.at)}`}
                      end={ago(v.at)}
                      on={version === v.version}
                      onPick={() => (setVersion(v.version), close())}
                    />
                  ))}
                </div>
              )}
            </Pop>
          </>
        }
        tools={
          <>
            {view === "design" && version === "live" && (
              <PaneTool
                label={`Pick a part to comment on for ${agentName}`}
                icon={<I.comment size={16} />}
                pressed={picking}
                onClick={() => {
                  setPicked(null);
                  cmd(picking ? "unpick" : "pick");
                  setPicking(!picking);
                  live.current?.focus();
                }}
              />
            )}
            <PaneTool label={view === "code" ? "Show the design" : "Show its code"} icon={<I.code size={16} />} pressed={view === "code"} onClick={() => setView((v) => (v === "code" ? "design" : "code"))} />
            {/* The rest under one ···: what to do with it as rows, then how it's drawn, each a choice that opens to the side. */}
            <Pop label="More for the design" menu align="end" triggerClass={PANE_TOOL} triggerAttrs={{ title: "More" }} trigger={<I.more size={16} />}>
              {(close) => (
                <>
                  <Row title="Open in your browser" icon={<I.external size={14} />} disabled={!base} onPick={() => (base && bridge.openExternal(served(base, latest.path)), close())} />
                  <Row title="Copy its HTML" icon={<I.copy size={14} />} onPick={() => (void copy(), close())} />
                  <Row title={`Show in ${os.fileManager}`} icon={<I.folder size={14} />} disabled={!cwd} onPick={() => (bridge.reveal(`${cwd}/${latest.path}`), close())} />
                  <Sep />
                  {view === "design" && (
                    <SubMenu title="Drawn at" icon={<I.monitor size={14} />} value={sizeLabel} label="The size it's drawn at">
                      {() => SIZES.map((x) => <Row key={x.id} title={x.label} end={`${FRAME[x.id].width} × ${FRAME[x.id].height}`} on={x.id === size} onPick={() => (setSizes((s) => ({ ...s, [latest.design]: x.id })), setZoom(null), close())} />)}
                    </SubMenu>
                  )}
                  <SubMenu title="Theme" icon={<I.contrast size={14} />} value={schemeLabel} label="The design's theme">
                    {() =>
                      (["system", "light", "dark"] as const).map((x) => (
                        <Row key={x} title={x === "system" ? "As the app" : x === "light" ? "Light" : "Dark"} note="Its prefers-color-scheme follows this, for designs that draw both." on={x === scheme} onPick={() => (setScheme(x), close())} />
                      ))
                    }
                  </SubMenu>
                  <Sep />
                  <Row title={where === "chat" ? "Show beside the chat" : "Show in the chat"} note="Where designs open by default is in Settings › Appearance." icon={where === "chat" ? <I.panel size={14} /> : <I.notes size={14} />} onPick={() => (switchWhere(where === "chat" ? "panel" : "chat"), close())} />
                </>
              )}
            </Pop>
          </>
        }
      />
      {view === "code" ? (
        <div className="lc-dz-code">
          {!codeNow ? (
            <span className="l-shimmer lc-files-wait">Reading {latest.path}</span>
          ) : codeNow.error ? (
            <p className="lc-quiet lc-files-none">{codeNow.error}</p>
          ) : (
            <pre className="lc-code-view">
              {linesOf(codeNow.html).map((_, i) => (
                <div key={i} className="lc-cl">
                  <span className="lc-cl-n">{i + 1}</span>
                  <span className="lc-cl-t">
                    <Toks line={toks[i]} />
                    {"\n"}
                  </span>
                </div>
              ))}
            </pre>
          )}
        </div>
      ) : (
        <div className="lc-dz-canvas">
          {/* The canvas: edge to edge, nothing drawn round it; the design floats on it with its size under it. */}
          <div ref={stage} className="lc-dz-stage" data-size={size}>
            <div className="lc-dz-wrap">
              <div className="lc-dz-board" style={{ width: evenTo(px(W * scale), box.w - WRAP_X), height: evenTo(px(frameH * scale), box.h - WRAP_Y) }}>
                <div ref={drawn} className="lc-dz-frame" style={frameStyle}>
                  {shownVersion ? (
                    oldHtml === null ? (
                      <span className="l-shimmer lc-dz-wait">Opening version {shownVersion.version}</span>
                    ) : (
                      // A version on its own: scripts run, but it has no origin, so it can't reach the app.
                      <iframe key={`v${shownVersion.version}`} name={paceName(W)} className="lc-dz-f" title={`${latest.title}, version ${shownVersion.version}`} srcDoc={withShim(oldHtml)} sandbox="allow-scripts allow-forms allow-modals" />
                    )
                  ) : PLACE ? (
                    // Its live page is served on that server, where this window can't go; its versions, held as text, show.
                    <span className="lc-dz-wait">Its live page can't be shown here yet. Pick a version to see one.</span>
                  ) : (
                    <>
                      {([0, 1] as const).map((i) =>
                        slots[i] ? (
                          <iframe
                            key={`${i}:${slots[i]}`}
                            ref={i === front ? (el) => void (live.current = el) : undefined}
                            name={paceName(W)}
                            className="lc-dz-f"
                            data-behind={i !== front || undefined}
                            title={i === front ? latest.title : `${latest.title}, as it's being edited`}
                            src={slots[i]!}
                            // Served from the folder's own address, not the app's: it can't reach into the app.
                            sandbox="allow-scripts allow-same-origin allow-forms allow-modals"
                            tabIndex={i === front && visible ? 0 : -1}
                            aria-hidden={i !== front || undefined}
                            // Only the newest drawing comes to the front, never a stale one that loaded again.
                            onLoad={() => {
                              if (slots[i] !== wanted.current) return;
                              setFront(i);
                              // The drawing it takes the place of goes: a page drawn over many times kept two of itself, and two of its canvases.
                              setSlots((s) => (i === 0 ? [s[0], null] : [null, s[1]]));
                            }}
                          />
                        ) : null,
                      )}
                      {!shown && <span className="l-shimmer lc-dz-wait">Opening {latest.path}</span>}
                    </>
                  )}
                </div>
              </div>
              <span className="lc-dz-cap l-num">
                {sizeLabel} · {W} × {H}
              </span>
            </div>
            <Over plain open={picking} className="lc-br-hint l-glass">
              Point at a part of the design and click it. Escape stops.
            </Over>
            <Over open={Boolean(picked && card)} className="lc-br-ask l-glass" style={card ? { left: card.left, top: card.top } : undefined} role="dialog" aria-label={`Comment on this part for ${agentName}`}>
              {picked && (
                <>
                  <div className="lc-br-ask-h">
                    <span className="lc-code">{picked.selector}</span>
                    <span className="lc-quiet lc-br-ask-p">{picked.text ? `“${picked.text.slice(0, 48)}${picked.text.length > 48 ? "…" : ""}”` : picked.path}</span>
                    <button type="button" className="lc-ib l-focus" aria-label="Close" onClick={() => setPicked(null)}>
                      <I.close size={16} />
                    </button>
                  </div>
                  {/* The message box's field and Send: the part goes with your words. */}
                  <SendBox autoFocus value={comment} onChange={setComment} label={`What should change here? Sends the part with your comment to ${agentName}`} placeholder="What should change here?" onSend={() => void ask()} onEscape={() => setPicked(null)} />
                </>
              )}
            </Over>
          </div>
          <div className="lc-dz-zoom" role="group" aria-label="Zoom">
            <button type="button" className="l-focus" aria-label="Zoom out" title="Zoom out" disabled={scale <= ZOOMS[0] + 0.001} onClick={() => zoomBy(-1)}>
              <I.minus size={16} />
            </button>
            <span className="l-num" aria-live="polite">
              {Math.round(scale * 100)}%
            </span>
            <button type="button" className="l-focus" aria-label="Zoom in" title="Zoom in" disabled={scale >= ZOOMS[ZOOMS.length - 1] - 0.001} onClick={() => zoomBy(1)}>
              <I.plus size={16} />
            </button>
            <i aria-hidden />
            <button type="button" className="l-focus" aria-label="Fit it to the panel" title="Fit it to the panel" aria-pressed={zoom === null} onClick={() => setZoom(null)}>
              <I.fit size={16} />
            </button>
          </div>
        </div>
      )}
      {/* What it is and whether it was built, then Open in Liner Design, and the one action in ink: Build it, or Bring it back for an older version. */}
      <PaneFoot say={builtNote ? `Version ${shownVersion?.version ?? latest.version}, ${builtNote}` : shownVersion ? `Version ${shownVersion.version} of ${latest.version}` : `Version ${latest.version} · ${latest.path}`}>
        <PaneButton onClick={() => void openInLinerDesign(thread, latest)} title="Put it on the canvas, as a frame of this folder's design file">
          Open in Liner Design
        </PaneButton>
        {shownVersion ? (
          <PaneButton ink icon={<I.undo size={14} />} onClick={() => void restore()} aria-label={`Bring version ${shownVersion.version} back`} title={`Put version ${shownVersion.version} back in ${latest.path}`}>
            Bring it back
          </PaneButton>
        ) : (
          <PaneButton ink icon={<I.tool size={14} />} onClick={() => void build()} title={`Ask ${agentName} to build version ${latest.version} into the app`}>
            {built ? "Build again" : "Build it"}
          </PaneButton>
        )}
      </PaneFoot>
    </div>
  );
}

/* ---------- The timeline's card ---------- */

/**
  A version an agent showed, on the timeline. Beside the chat (Settings › Appearance), a small
  picture of it that opens it in the Design surface, and can show itself here instead. In the
  chat, the design itself, wide and with nothing drawn round it, as part of the answer, its
  buttons over it while you point at it. Drawn once it's in view.
*/
export function DesignCard({ threadId, it }: { threadId: string; it: DesignItem }) {
  const where = useLook().designs;
  const [here, setHere] = useState(false);
  const inline = where === "chat" || here;
  const box = useRef<HTMLElement | null>(null);
  const measure = (el: HTMLElement | null) => void (box.current = el);
  const [width, setWidth] = useState(0);
  const [seen, setSeen] = useState(false);
  const [html, setHtml] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const [full, setFull] = useState(false);
  const thread = useEngine((s) => s.threads.find((t) => t.id === threadId));
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    const io = new IntersectionObserver((es) => es.some((x) => x.isIntersecting) && (setSeen(true), io.disconnect()), { rootMargin: "200px" });
    io.observe(el);
    return () => (ro.disconnect(), io.disconnect());
  }, [inline]);
  useEffect(() => {
    if (!seen) return;
    let on = true;
    void versionHtml(threadId, it.design, it.version)
      .then((h) => on && (setBroken(false), setHtml(h)))
      .catch(() => on && setBroken(true));
    return () => {
      on = false;
    };
  }, [seen, threadId, it.design, it.version]);
  const { width: W, height: H } = FRAME[it.size];
  const size = SIZES.find((x) => x.id === it.size)?.label ?? it.size;
  const open = () => openInDesign(threadId, it.design, undefined);
  const agentName = thread ? agentOf(thread.agent, agents, providers).name : "the agent";
  // One row of actions (board 3 topic 6), each with its icon: where else to see it and Liner Design. Open in the panel only
  // while the panel is open on something else; Build it only while the panel is shut, as the panel's foot has it otherwise.
  const dock = useKeptDock(threadId);
  const inPanel = dock.open && !dock.panes.some((p) => p.tab === "design");
  const toPanel = inPanel && (
    <button type="button" className="lc-btn lc-dz-open" data-kind="ghost" data-size="sm" onClick={open}>
      <I.panel size={14} /> Open in the panel
    </button>
  );
  const toLiner = thread && (
    <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => void openInLinerDesign(thread, it)} title="Put it on the canvas, as a frame of this folder's design file">
      <I.external size={14} /> Open in Liner Design
    </button>
  );
  const toBuild = thread && !dock.open && (
    <button type="button" className="lc-btn lc-dz-buildsm" data-kind="ghost" data-size="sm" onClick={() => void buildDesign(thread, it, agentName)} title={`Ask ${agentName} to build version ${it.version} into the app`}>
      <I.tool size={14} /> Build it
    </button>
  );

  if (inline) {
    // A desktop design takes the width; a tablet or phone keeps its screen, no taller than 640.
    const scale = !width ? 0 : it.size === "desktop" ? width / W : Math.min(1, width / W, 640 / H);
    const bw = px(W * scale);
    const bh = px(H * scale);
    return (
      <figure ref={measure} className="lc-dz-inline" data-size={it.size}>
        <div className="lc-dz-in-band">
          <div className="lc-dz-in-board" style={{ width: bw || "100%", height: bh || 240 }}>
            {html !== null && scale > 0 ? (
              // Drawn on its own, with no origin: it can't reach the app.
              <iframe name={paceName(W)} className="lc-dz-in-f" title={`${it.title}, version ${it.version}`} srcDoc={withShim(html)} sandbox="allow-scripts allow-forms" style={designBox(W, H, scale)} />
            ) : broken ? (
              <span className="lc-quiet lc-dz-wait">This version can't be drawn: its file isn't there any more.</span>
            ) : (
              <span className="l-shimmer lc-dz-wait">Drawing {it.title}</span>
            )}
            <span className="lc-dz-chip">v{it.version}</span>
            <span className="lc-dz-over" role="group" aria-label={it.title}>
              <button type="button" className="l-focus" aria-label="Open in the panel" title="Open in the panel" onClick={open}>
                <I.panel size={16} />
              </button>
              <button type="button" className="l-focus" aria-label="Full screen" title="Full screen" disabled={html === null} onClick={() => setFull(true)}>
                <I.expand size={16} />
              </button>
            </span>
          </div>
        </div>
        <figcaption className="lc-dz-capline">
          <I.design size={14} />
          <b>{it.title}</b>
          <span className="lc-dz-capnote">
            · Version {it.version} · {size}
            {it.note ? ` · ${it.note}` : ""}
          </span>
          <span className="lc-grow" />
          {toPanel}
          {here && where === "panel" && (
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => setHere(false)}>
              <I.shrink size={14} /> Back to a card
            </button>
          )}
          {toLiner}
          {toBuild}
        </figcaption>
        <DesignFull show={full && html !== null} it={it} html={html ?? ""} onOpen={() => (setFull(false), open())} onClose={() => setFull(false)} />
      </figure>
    );
  }

  // A desktop design fills the card's width; a tablet or phone fits its whole screen in the card's height.
  const tall = 200;
  const scale = !width ? 0 : it.size === "desktop" ? width / W : Math.min(width / W, tall / H);
  return (
    <figure className="lc-dz-card">
      <button ref={measure} type="button" className="lc-dz-thumb l-focus" data-size={it.size} aria-label={`Open “${it.title}” in the Design surface`} onClick={open} style={{ height: it.size === "desktop" ? Math.min(tall, Math.round(H * scale) || tall) : tall }}>
        {broken && <span className="lc-quiet lc-dz-wait">This version can't be drawn: its file isn't there any more.</span>}
        {html !== null && scale > 0 && (
          <span className="lc-dz-thumb-in" style={{ width: px(W * scale), height: px(H * scale) }}>
            {/* Drawn on its own, with no origin: it can't reach the app. */}
            <iframe name={paceName(W)} className="lc-dz-thumb-f" title={`${it.title}, version ${it.version}`} srcDoc={withShim(html)} sandbox="allow-scripts" tabIndex={-1} aria-hidden data-pace="small" style={designBox(W, H, scale)} />
          </span>
        )}
      </button>
      <figcaption className="lc-dz-capline">
        <I.design size={14} />
        <b>{it.title}</b>
        <span className="lc-dz-capnote">
          · Version {it.version}
          {it.note ? ` · ${it.note}` : ""}
        </span>
        <span className="lc-grow" />
        {toPanel}
        <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => setHere(true)}>
          <I.expand size={14} /> Show it here
        </button>
        {toLiner}
        {toBuild}
      </figcaption>
    </figure>
  );
}

/** A design over the whole window, fitted to it; Escape or the close button puts it back. It fades in and out as a dialog does. */
function DesignFull({ show, ...p }: { show: boolean; it: DesignItem; html: string; onOpen: () => void; onClose: () => void }) {
  const life = usePresence(show, MOTION.sheetOut);
  return life.mounted ? <FullView {...p} closing={life.closing} onEnd={life.onEnd} /> : null;
}
function FullView({ it, html, closing, onEnd, onOpen, onClose }: { it: DesignItem; html: string; closing: boolean; onEnd: (e: TransitionEvent) => void; onOpen: () => void; onClose: () => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const close = useRef<HTMLButtonElement>(null);
  // Closing, it gives the keyboard back at the press and hears no more keys: Escape is the app's again while it fades.
  useLayoutEffect(() => {
    if (closing) return;
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    // Back where it was when this closes.
    const was = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => (ro.disconnect(), window.removeEventListener("keydown", onKey, true), was?.focus?.());
  }, [closing]);
  const { width: W, height: H } = FRAME[it.size];
  const scale = box.w ? Math.min(1, (box.w - 48) / W, (box.h - 48) / H) : 0;
  return createPortal(
    <div className="lc-dz-full" role="dialog" aria-modal="true" aria-label={`${it.title}, full screen`} data-closing={closing || undefined} inert={closing || undefined} onTransitionEnd={onEnd}>
      <div className="lc-dz-full-bar">
        <I.design size={14} />
        <b>{it.title}</b>
        <span className="lc-quiet">
          Version {it.version} · {FRAME[it.size].width} × {FRAME[it.size].height}
        </span>
        <span className="lc-grow" />
        <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={onOpen}>
          <I.panel size={14} /> Open in the panel
        </button>
        <button ref={close} type="button" className="lc-ib l-focus" aria-label="Close full screen" title="Close (Esc)" onClick={onClose}>
          <I.close size={16} />
        </button>
      </div>
      <div ref={stage} className="lc-dz-full-stage" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {scale > 0 && (
          <div className="lc-dz-in-board" style={{ width: px(W * scale), height: px(H * scale) }}>
            <iframe name={paceName(W)} className="lc-dz-in-f" title={`${it.title}, version ${it.version}`} srcDoc={withShim(html)} sandbox="allow-scripts allow-forms allow-modals" style={designBox(W, H, scale)} />
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
