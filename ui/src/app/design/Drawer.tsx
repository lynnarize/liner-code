/*
  Liner Design's sidebar body since board A of 2026-12-02 ("the design lives on the sheet", the owner's "ok build it"): only
  your designs, built the way Code lists its sessions (Sidebar.tsx and SideCards.tsx, lines with live sessions). Code's places
  sit over it (Home, The Wall, Add-ons: Sidebar.tsx draws them for this face too); everything about the open design (its
  lean, pages and layers) is on the sheet, in the Design face's own column, never here.

  "Designs ⌄" over the list says what it shows (the active designs, or Settled) and opens the filter, the only way to find a
  design by its name (the search finds sessions, not designs); ··· holds Group by (Folder, Status), the sort and Thumbnails;
  + makes a new design in a folder. Grouped by folder (the default) each place is a folder on a line (FolderLabel): On its
  own first, then each project with designs, in design.all's order, open unless you folded it (and opened again when the
  design you open is in it); folded, its label shows one mark for what waits inside, as Code's do. Each design is a stop on
  its folder's line (LineRow): while its session is live (it works, or waits on you) a card where it stands, which says what
  it draws or asks and answers in place through the Wall's gate (CardLive, card-live.ts); any other design a quiet line with
  a thumbnail of its first frame at its stop. The open design is the current row, raised. Grouped by status there are no
  folders and no line: one flat list, the live ones first, each saying where it lives. Settled is one quiet row at the foot:
  the designs whose session you settled, in a flat list of their own under "‹ Settled".
  One quiet sign at a row's end, said once: the session's mark when it has one to show (a problem, a limit, finished while
  you were away) and the stop is a thumbnail, else a warn dot on the open design while the checks are on and find something
  to fix, else a check when every screen of it is built and in step with its file. No times and no counts on rows.

  A design's ··· and right-click open its menu (open, rename and F2, Show in Finder, Build in a project, settle, stop, remove
  or delete), as Design Home's list of every design had it. Its tab opens with it; the tabs themselves are the top row's
  title menu and ⌃Tab (Tabs.tsx), never a list here.

  Thumbnails cost what the Browser panel taught (memory "Browser panel perf"): a frame's HTML in a sandboxed iframe with no
  origin and no scripts, scaled by CSS zoom (never a transform, which kept a huge canvas once), clipped square; only rows in
  view hold one, at most MAX_THUMBS at once, the rest a flat tile, and none while the sidebar is hidden; a thumbnail stands
  still (no animation, transition or video playing). Their pages and the build state are read only for rows in view, a few
  at a time, and kept by when the design last changed. The open design changes with every edit: its row takes them from the
  canvas's file once editing rests (touchOpen), with no design.all, so its thumbnail and build sign are read again once.
  The order the list puts the designs in is ⌃Tab's too (Tabs.tsx setListOrder).
  Styles: drawer.css (class prefix ld-dr-), over Code's own lc-sb- parts in app.css.
*/
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { CodeDesignInfo, DesignFileInfo, FrameBuild, Project, Thread } from "@contracts";
import { DESIGNS_FOLDER, FRAME_SIZES } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { getState, onStream, rpc, subscribe as subscribeEngine, useEngine } from "../engine";
import { currentTab, getTabs, HOME_TAB, lastDesignTab, moveTab, openTab, showTab, tabKey, useTabs } from "../face";
import { I, MARK_WORD, N } from "../icons";
import { codeProjects, markOf, plural, threadModel } from "../model";
import * as os from "../os";
import { PaneField } from "../Pane";
import { ProjectChooser } from "../Projects";
import { projectTint } from "../project-tint";
import { tileLetters } from "../letters";
import { CardLive, FolderLabel, LineRow } from "../SideCards";
import { rowWords, SideMark, useFieldNew, useWindowFocused } from "../SideList";
import { bucketOf, markLabelOf, markStateOf, worksNow, needsYou } from "../session-state";
import { foldedMark, liveNow, QUIET_MARKS, stopOf } from "../side-folders.ts";
import { ConfirmRow, ContextMenu, PanelHead, Pop, Row, Sep, SubMenu } from "../ui";
import { Empty } from "../system";
import type { Box } from "../menu-place";
import { useChecks, useChecksOn, toFix } from "./checks";
import { noScripts } from "./thumb-doc";
import { D } from "./Rail";
import { buildIn, close as closeTabHere, isView, setListOrder, useKept, VIEW_KEY, type View } from "./Tabs";
import { dropIfUntouched, knowProject, newDesign, untouched } from "./session";
import { design, getDesign } from "./store";
import "./drawer.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

/* ---------- Every design, from design.all (one call for the sidebar, a moment after anything that may change it) ---------- */

type Listed = { project: Project; files: DesignFileInfo[]; code?: CodeDesignInfo[] };
let listed: Listed[] | null = null;
// A failed design.all is said, not an endless "Looking for designs": its words stay until a read succeeds.
let listFailed: string | null = null;
const listFns = new Set<() => void>();
let asking = 0;
/** How long the open design must rest from edits before its row takes them: its time, and so its thumbnail and its build sign, read again once, not for every edit. */
const IDLE = 3000;
let resting = 0;
/**
  The open design was written (your edit, its agent drawing, a frame added): nothing else in the list changed, so no
  design.all. Once editing rests (IDLE after the last change) its own row takes its time, its first frame and its count
  from the file the canvas holds; a design not in the list yet is looked for with design.all.
*/
function touchOpen(cwd: string, file: string, at: number) {
  clearTimeout(resting);
  resting = window.setTimeout(() => {
    resting = 0;
    const s = getDesign();
    const open = s.cwd === cwd && s.file?.id === file ? s.file : undefined;
    const pid = currentTab()?.projectId;
    let hit = false;
    const next = (listed ?? []).map((x) => {
      if (x.project.path !== cwd && x.project.id !== pid) return x;
      const i = x.files.findIndex((f) => f.id === file);
      if (i < 0) return x;
      hit = true;
      const was = x.files[i];
      const now: DesignFileInfo = { ...was, updated: Math.max(was.updated, at), ...(open ? { frames: open.frames.length, thumb: open.frames[0]?.id } : {}) };
      return { ...x, files: x.files.map((f, j) => (j === i ? now : f)) };
    });
    if (!hit) return relist();
    listed = next;
    listFns.forEach((f) => f());
  }, IDLE);
}
/** design.all again, a moment after anything that may change it (one call for the sidebar). */
function relist() {
  clearTimeout(asking);
  asking = window.setTimeout(() => {
    void rpc("design.all", {}).then(
      (l) => {
        listed = l;
        listFailed = null;
        listFns.forEach((f) => f());
      },
      (e) => {
        listFailed = e instanceof Error ? e.message : String(e);
        listFns.forEach((f) => f());
      },
    );
  }, 150);
}
/** What hears for the list while anything shows it; let go with the last one that does. */
let hearing: (() => void) | undefined;
function useListed() {
  const [, redraw] = useState(0);
  useEffect(() => {
    const f = () => redraw((n) => n + 1);
    listFns.add(f);
    if (!hearing) {
      const offStream = onStream((e) => {
        if (e.type !== "canvas.changed") return;
        const s = getDesign();
        // The open design changing (it does, with every edit) changes only its own row: kept here until editing rests. A design
        // gone or come back, and any other design's change, is looked for again.
        if (e.gone === undefined && e.cwd === s.cwd && e.file === s.file?.id) touchOpen(e.cwd, e.file, e.at);
        else relist();
      });
      // A project come or gone (a design made, removed, moved into a project).
      let was = getState().projects;
      const offEngine = subscribeEngine(() => {
        const now = getState().projects;
        if (now !== was) (was = now), relist();
      });
      hearing = () => (offStream(), void offEngine(), clearTimeout(resting), (resting = 0));
    }
    relist();
    return () => {
      listFns.delete(f);
      if (!listFns.size && hearing) (hearing(), (hearing = undefined));
    };
  }, []);
  return listed;
}

/** Opens a design in its tab, from the sidebar's rows. */
function openDesign(project: Project, f: DesignFileInfo) {
  // A project made a moment ago may not be in the engine's list yet: known here, its tab isn't closed as gone (Shell.tsx).
  knowProject(project);
  const next = { projectId: project.id, file: f.id, title: f.title };
  // The design shown last (from Home, the one shown before it): opened in its place, an untouched one goes.
  const here = lastDesignTab();
  if (here && tabKey(here) === tabKey(next)) return showTab(tabKey(next));
  // Opened in the place of an untouched design: that one goes (it held nothing of yours), its tab becomes this one's.
  if (here?.fresh && !getTabs().list.some((t) => tabKey(t) === tabKey(next)))
    return void untouched(here).then((gone) => {
      if (!gone) return openTab(next);
      moveTab(tabKey(here), next);
      showTab(tabKey(next));
      design.forget(tabKey(here));
      void dropIfUntouched(here);
    });
  openTab(next);
}

/**
  Opens a design a Code session drew, listed "from Code": brought in as Open in Liner Design does (Design.tsx), a design file
  of its name in the session's folder, opened in its tab with that session; the list then shows that file in its place.
*/
function openCode(c: CodeDesignInfo) {
  const t = getState().threads.find((x) => x.id === c.threadId);
  if (!t) return void relist();
  void import("../Design").then((m) => m.openInLinerDesign(t, { design: c.design, title: c.title, size: c.size })).then(() => relist(), fail);
}

/* ---------- Thumbnails and build signs, read for rows in view only ---------- */

/** A thumbnail's width, at a design row's stop: it is 16 by 11 (drawer.css .ld-dr-th), in the 16 slot where Code draws a session's mark, the page fitted to its width and cut at its foot. */
const TW = 16;
/** Rows in view hold a live iframe, these many at most; the rest are a flat tile. */
const MAX_THUMBS = 12;
/** Reads at once, so a long list scrolled into view asks the engine a few at a time. */
const AT_ONCE = 3;
let busy = 0;
const waiting: (() => void)[] = [];
function slot<T>(f: () => Promise<T>): Promise<T> {
  return new Promise<T>((done, failed) => {
    const go = () => {
      busy++;
      f().then(done, failed).finally(() => {
        busy--;
        waiting.shift()?.();
      });
    };
    if (busy < AT_ONCE) go();
    else waiting.push(go);
  });
}
/** What was read, by where and when the design last changed; the oldest goes past KEEP, so a long session keeps no more than a list's worth. */
const KEEP = 64;
function keep<T>(cache: Map<string, T>, key: string, v: T) {
  cache.set(key, v);
  if (cache.size > KEEP) cache.delete(cache.keys().next().value!);
}
/**
  A value read once per key while `key` is set, kept in `cache`. The last value stays shown while a newer key is read (a
  design that changed keeps its old thumbnail until the new one is there); a value already shown waits `again` ms before it
  is read anew, so the open design's thumbnail is not read for every edit. A failed read keeps nothing and tries the next time.
*/
function useRead<T>(cache: Map<string, T>, key: string | null, read: () => Promise<T>, again = 0): T | undefined {
  const [got, setGot] = useState<{ key: string; value: T } | undefined>(() => (key && cache.has(key) ? { key, value: cache.get(key)! } : undefined));
  useEffect(() => {
    if (!key) return;
    if (cache.has(key)) return void setGot({ key, value: cache.get(key)! });
    let on = true;
    const t = window.setTimeout(
      () =>
        void slot(read).then(
          (v) => {
            keep(cache, key, v);
            if (on) setGot({ key, value: v });
          },
          () => {},
        ),
      got ? again : 0,
    );
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [key]);
  return got?.value;
}

/** A first frame's page as its thumbnail gets it, and its size; null when there's nothing to draw (a live page, a file gone, a blank page). */
type Page = { doc: string; w: number; h: number } | null;
const pages = new Map<string, Page>();
const LEAD = /^(\s*<!doctype[^>]*>)?(\s*<html(?=[\s/>])[^>]*>)?(\s*<head(?=[\s/>])[^>]*>)?/i;
/**
  The page with the canvas's <base> at the design's frames (so its pictures load), no scrollbars, and standing still (a
  thumbnail runs no animation or transition and plays no video: it is a picture under the sidebar's mask, not a page),
  after a leading doctype, <html> and <head>; a piece of a page gets a document round it.
*/
function docOf(html: string, base: string, under = "frames/") {
  const head = `${base ? `<base href="${base.replace(/\/?$/, "/")}${under}">` : ""}<style>html,body{overflow:hidden!important}*,*::before,*::after{animation:none!important;transition:none!important}</style>`;
  // Nothing runs here (sandbox=""), so the page's scripts go first: left in, each was refused with an error in the console.
  html = noScripts(html);
  // A video or a sound set to play by itself doesn't: its first picture is enough (scripts can't run here to start one).
  html = html.replace(/<(?:video|audio)\b[^>]*>/gi, (tag) => tag.replace(/\sautoplay(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]*))?(?=[\s/>])/gi, ""));
  if (!/<!doctype|<(html|head|body)[\s/>]/i.test(html)) return `<!doctype html><html><head>${head}</head><body>${html}</body></html>`;
  const at = LEAD.exec(html)?.[0].length ?? 0;
  return html.slice(0, at) + head + html.slice(at);
}
/** Nothing drawn in it yet (as store.ts blankHtml). */
const blank = (html: string) => !/<body[^>]*>[\s\S]*?<[a-z]/i.test(html.replace(/<script\b[\s\S]*?<\/script>/gi, ""));
/** Looks only (peek): nothing adopted, written or taken as the file you have open. */
async function readPage(cwd: string, file: string, thumb: string): Promise<Page> {
  const r = await rpc("canvas.open", { cwd, file, peek: true });
  const f = r.file.frames.find((x) => x.id === thumb) ?? r.file.frames[0];
  if (!f || f.kind === "live" || f.missing || !f.w || !f.h) return null;
  const { html } = await rpc("canvas.frame.read", { cwd, file, frame: f.id, peek: true });
  return blank(html) ? null : { doc: docOf(html, r.base), w: f.w, h: f.h };
}

/** A page a Code session showed, as its thumbnail gets it: its own file in the session's folder, with that folder's address under it so its pictures load. */
async function readCodePage(c: CodeDesignInfo): Promise<Page> {
  const r = await rpc("design.read", { threadId: c.threadId, design: c.design });
  const dir = r.path.includes("/") ? r.path.slice(0, r.path.lastIndexOf("/") + 1) : "";
  return blank(r.html) ? null : { doc: docOf(r.html, r.url, dir), w: FRAME_SIZES[c.size].w, h: FRAME_SIZES[c.size].h };
}

/** A design's first frame, small: its page while the row is in view (`live`), else a flat tile; the pen when nothing is drawn in it yet. */
function Thumb({ cwd, f, live }: { cwd: string; f: DesignFileInfo; live: boolean }) {
  const key = live && f.thumb && !f.unreadable ? `${cwd}\n${f.id}\n${f.thumb}\n${f.updated}` : null;
  const page = useRead(pages, key, () => readPage(cwd, f.id, f.thumb!), 2000);
  return <ThumbBox page={page} live={live} empty={!f.unreadable && (!f.thumb || page === null)} />;
}
/** A design a Code session drew, small, read the same way while its row is in view. */
function CodeThumb({ c, live }: { c: CodeDesignInfo; live: boolean }) {
  const page = useRead(pages, live ? `code\n${c.threadId}\n${c.design}\n${c.updated}` : null, () => readCodePage(c), 2000);
  return <ThumbBox page={page} live={live} empty={page === null} />;
}
/** The thumbnail's box at a row's stop: the page in it, a flat tile until it is read, or the pen for a design with nothing drawn yet (not a dark box). */
function ThumbBox({ page, live, empty }: { page: Page | undefined; live: boolean; empty: boolean }) {
  return (
    <span className="ld-dr-th" data-empty={empty || undefined} aria-hidden>
      {empty && <I.design size={14} />}
      {live && page && (
        <iframe
          className="ld-dr-thf"
          title=""
          srcDoc={page.doc}
          // No origin and no scripts: it can't reach the app, and a page that moves by script stands still.
          sandbox=""
          tabIndex={-1}
          // Fitted to the thumbnail's width by CSS zoom, never a transform: a transform keeps the frame's full-size layer.
          style={{ width: page.w, height: page.h, zoom: TW / page.w } as CSSProperties}
        />
      )}
    </span>
  );
}

/** Built and in step: every screen of the design built and none ahead of its file or behind it. */
const builtNow = (l: FrameBuild[]) => l.some((x) => x.screen !== false) && l.every((x) => x.screen === false || (x.state === "step" && !x.missing));
const builds = new Map<string, boolean>();
/** A design in a project, built (a design on its own has no code to be built into): read while its row is in view. */
function useBuilt(cwd: string, f: DesignFileInfo, on: boolean) {
  return useRead(builds, on && !f.unreadable ? `${cwd}\n${f.id}\n${f.updated}` : null, () => rpc("build.state", { cwd, file: f.id }).then(builtNow)) ?? false;
}

/* ---------- The list ---------- */

/** Designs on their own share one folder, whichever design project each is. */
const OWN = "own";
type Sort = "changed" | "name";
const isSort = (v: unknown): v is Sort => v === "changed" || v === "name";
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isIds = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** A design as the list draws it: where it lives, its tab's key, its session and how that stands; `code` for one a Code session drew that isn't brought in yet. */
type Entry = { project: Project; f: DesignFileInfo; folder: string; k: string; s?: Thread; live: boolean; settled: boolean; code?: CodeDesignInfo };

type Menu = { project: Project; file: DesignFileInfo; x: number; y: number; under?: Box; row?: Box };
/** Its ··· opens the row's menu here, its right edge under the button's, as a session row's does (Sidebar.tsx). */
const FILE_MENU_W = 260;

/** A project's tile as Code's sidebar draws it (Sidebar.tsx ProjectTile): its letters on its own colour, or the folder icon where the sidebar asks for it. */
function Tile({ project }: { project: Project }) {
  return (
    <span className="lc-crumb-tile" style={{ "--lc-tile": projectTint(project.id) } as CSSProperties} aria-hidden>
      <span className="lc-tile-l">{tileLetters(project.name)}</span>
      <I.folder size={16} className="lc-tile-f" />
    </span>
  );
}

/**
  The Design face's sidebar body. `shown`: the sidebar is on screen; hidden, no thumbnail holds an iframe and none is read.
*/
export function DesignDrawer({ shown }: { shown: boolean }) {
  const list = useListed();
  const threads = useEngine((s) => s.threads);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const projects = useEngine((s) => s.projects);
  const { list: tabs, at } = useTabs();
  const [group, setGroup] = useKept<View>(VIEW_KEY, "folder", isView);
  const [sort, setSort] = useKept<Sort>("ld:sb-sort", "changed", isSort);
  const [thumbs, setThumbs] = useKept<boolean>("ld:sb-thumbs", true, isBool);
  const [shut, setShut] = useKept<string[]>("ld:sb-shut", [], isIds);
  const [settledView, setSettledView] = useState(false);
  const [q, setQ] = useState("");
  const [filtering, setFiltering] = useState(false);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [choose, setChoose] = useState(false);
  // New design sits in the sidebar's field, where Code's New chat is (SideList.tsx useFieldNew), under the same ⌘N: it opens Design
  // Home, where you say what to draw, as New chat opens Code's Home; nothing is made until you send (board 6, FACES-20).
  useFieldNew({ label: "New design", title: "New design: say what to draw", onClick: () => showTab(HOME_TAB) });
  const focused = useWindowFocused();
  // The checks are run for the open design only, and say nothing anywhere while they are off (checks.ts).
  const checksOn = useChecksOn();
  const checksFile = useChecks((s) => s.file);
  const toFixNow = useChecks((s) => toFix(s).length);

  // Each design's session: the one its open tab remembers, else the newest begun from it in its project (session.ts sessionOf).
  const sessions = useMemo(() => {
    const m = new Map<string, Thread>();
    for (const t of threads) {
      if (t.archived || t.sideOf || !t.design) continue;
      const k = tabKey({ projectId: t.projectId, file: t.design.file });
      const had = m.get(k);
      if (!had || t.updatedAt > had.updatedAt) m.set(k, t);
    }
    for (const tab of tabs) {
      const t = tab.threadId ? threads.find((x) => x.id === tab.threadId && !x.archived && !x.sideOf && x.projectId === tab.projectId) : undefined;
      if (t) m.set(tabKey(tab), t);
    }
    return m;
  }, [threads, tabs]);
  const now = Date.now();
  const entries: Entry[] = useMemo(() => {
    const out: Entry[] = [];
    for (const x of list ?? [])
      for (const f of x.files) {
        const k = tabKey({ projectId: x.project.id, file: f.id });
        const s = sessions.get(k);
        out.push({ project: x.project, f, folder: x.project.kind === "design" ? OWN : x.project.id, k, s, live: Boolean(s && liveNow(s, now)), settled: Boolean(s && bucketOf(s, now) === "settled") });
      }
    // What a Code session drew in a project, listed under it from the first open until it is brought in (design.all's code).
    for (const x of list ?? [])
      for (const c of x.code ?? []) out.push({ project: x.project, f: { id: `code-${c.threadId}-${c.design}`, title: c.title, frames: 1, updated: c.updated }, folder: x.project.id, k: `code:${c.threadId}:${c.design}`, live: false, settled: false, code: c });
    return out;
  }, [list, sessions]);
  const match = (e: Entry) => !q || e.f.title.toLowerCase().includes(q.toLowerCase());
  const bySort = (a: Entry, b: Entry) => (sort === "name" ? a.f.title.localeCompare(b.f.title) : b.f.updated - a.f.updated);
  // A settled design leaves the list for Settled, unless it is the one open.
  const active = entries.filter((e) => match(e) && (!e.settled || e.k === at));
  const settled = entries.filter((e) => e.settled).sort(bySort);
  const looking = (e: Entry) => focused && e.k === at;
  const lookingAt = (t: Thread) => focused && sessions.get(at)?.id === t.id;

  // The folders: On its own first, then each project with designs, in design.all's order.
  const folders: { id: string; name: string; project?: Project; items: Entry[] }[] = [];
  {
    const out = folders;
    for (const e of active) {
      let fd = out.find((x) => x.id === e.folder);
      if (!fd) out.push((fd = { id: e.folder, name: e.folder === OWN ? "On its own" : e.project.name, project: e.folder === OWN ? undefined : e.project, items: [] }));
      fd.items.push(e);
    }
    out.sort((a, b) => Number(b.id === OWN) - Number(a.id === OWN));
    for (const fd of out) fd.items.sort(bySort);
  }
  // A design opened (or come to with ⌃Tab) in a folded folder: the folder opens to show it.
  const openFolder = entries.find((e) => e.k === at)?.folder;
  useEffect(() => void (openFolder && shut.includes(openFolder) && setShut(shut.filter((x) => x !== openFolder))), [at, openFolder]);

  // Which rows are in view, by the list's own scroll: only those read a thumbnail or a build state, and hold an iframe.
  const scroll = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState<ReadonlySet<string>>(() => new Set());
  const [edges, setEdges] = useState({ up: false, down: false });
  // The rows that show a thumbnail, in the order this draw puts them (each pushes its key as it is drawn).
  const thumbOrder: string[] = [];
  // Which rows are in view: one observer while the sidebar shows, and each row watched from the moment it is on the page
  // until it leaves it (its ref, below), so rows drawn anew in the same order (Group by Folder and Status swapped) are
  // watched too. A report that changes nothing draws nothing.
  const io = useRef<IntersectionObserver | null>(null);
  const rows = useRef(new Set<HTMLElement>());
  useEffect(() => {
    const root = scroll.current;
    if (!root || !shown) return;
    const ob = new IntersectionObserver(
      (es) =>
        setInView((was) => {
          let next: Set<string> | null = null;
          for (const e of es) {
            const k = (e.target as HTMLElement).dataset.dr ?? "";
            if (e.isIntersecting === was.has(k)) continue;
            next ??= new Set(was);
            if (e.isIntersecting) next.add(k);
            else next.delete(k);
          }
          return next ?? was;
        }),
      { root, rootMargin: "24px 0px" },
    );
    io.current = ob;
    for (const el of rows.current) ob.observe(el);
    return () => ((io.current = null), ob.disconnect());
  }, [shown]);
  // A row's ref: watched while it is on the page; gone, it is out of view until its next element says otherwise.
  const watch = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const k = el.dataset.dr ?? "";
    rows.current.add(el);
    io.current?.observe(el);
    return () => {
      rows.current.delete(el);
      io.current?.unobserve(el);
      setInView((was) => (was.has(k) ? new Set([...was].filter((x) => x !== k)) : was));
    };
  }, []);
  // The thumbnails that hold a live iframe: the rows in view, in the list's order as it was last drawn (the observer reports
  // a row once it is on the page), MAX_THUMBS at most, and none while the sidebar is hidden.
  const lastOrder = useRef<string[]>([]);
  const liveThumbs = new Set(shown ? lastOrder.current.filter((k) => inView.has(k)).slice(0, MAX_THUMBS) : []);
  // The list dissolves where it runs on past an edge, as Code's does (app.css .lc-sb-scroll).
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const look = () => {
      const up = el.scrollTop > 1;
      const down = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      setEdges((was) => (was.up === up && was.down === down ? was : { up, down }));
    };
    look();
    el.addEventListener("scroll", look, { passive: true });
    const ro = new ResizeObserver(look);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => (el.removeEventListener("scroll", look), ro.disconnect());
  }, [list === null]);

  const rename = async (project: Project, f: DesignFileInfo, title: string) => {
    if (!title || title === f.title) return;
    try {
      await rpc("design.rename", { projectId: project.id, file: f.id, title });
      relist();
    } catch (e) {
      fail(e);
    }
  };
  const menuAt = (project: Project, f: DesignFileInfo, x: number, y: number, under?: Box, row?: Box) => (setChoose(false), setMenu({ project, file: f, x, y, under, row }));
  const m = menu;
  const mk = m ? tabKey({ projectId: m.project.id, file: m.file.id }) : "";
  const open = openDesign;

  /**
    A design on its folder's line (`line`), in the flat list by status (`loose`, saying where it lives) or in Settled (`flat`).
    A card while its session is live; else a quiet line whose stop is its thumbnail (Thumbnails on) or Code's stop.
  */
  const row = (e: Entry, shape: "line" | "loose" | "flat") => {
    if (e.code) return codeRow(e, e.code, shape);
    const { project, f, k, s } = e;
    const cwd = project.path;
    const card = e.live && shape !== "flat";
    const busyNow = s ? worksNow(s) : false;
    const mark = s ? markStateOf(s, { busy: busyNow, looking: looking(e) }) : "done";
    // A card's words are Code's (SideList.tsx rowWords): what it draws now, what it asks, a problem, Finished. A question you've
    // looked at is still waiting, but no longer news: grey words and no mark (session-state.ts seenAsk).
    const said: { text?: string; tone?: string } = f.unreadable ? { text: "Can't be read", tone: "danger" } : s ? rowWords(s, { busy: busyNow, seenQ: mark === "seen", now }) : {};
    const ref = s ? threadModel(s, agents, providers) : undefined;
    const current = k === at;
    const thumb = thumbs && !card;
    if (thumb) thumbOrder.push(k);
    const stop = thumb ? "mark" : stopOf({ card, mark });
    // One moving mark a session: the open design's holds still (the live line over its box moves), a quiet row's too.
    const stopMark = thumb ? <Thumb cwd={cwd} f={f} live={liveThumbs.has(k)} /> : stop === "mark" ? <SideMark state={mark} size={12} brand={ref ? markOf(ref) : undefined} label={s ? markLabelOf(s, mark) : undefined} still={current || !card} /> : undefined;
    const where = e.folder === OWN ? "On its own" : project.name;
    // The second line: a card's words (what it draws, what it asks), an unreadable design's, and where it lives when no folder over it says so.
    const words = card ? said.text : f.unreadable ? said.text : shape !== "line" ? where : undefined;
    const title =
      renaming === k ? (
        <input
          className="lc-sb-rename"
          aria-label={`Rename ${f.title}`}
          defaultValue={f.title}
          autoFocus
          onClick={(ev) => ev.stopPropagation()}
          onKeyDown={(ev) => {
            ev.stopPropagation();
            if (ev.nativeEvent.isComposing || ev.keyCode === 229) return;
            if (ev.key === "Escape") (ev.currentTarget.value = f.title), ev.currentTarget.blur();
            if (ev.key === "Enter") ev.currentTarget.blur();
          }}
          onBlur={(ev) => (setRenaming(null), void rename(project, f, ev.target.value.trim()))}
        />
      ) : (
        f.title
      );
    return (
      <LineRow
        key={k}
        className="lc-sb-row"
        ref={watch}
        data-row={s?.id ?? k}
        data-design-tab={k}
        data-dr={k}
        data-thumb={thumb || undefined}
        aria-current={current ? "page" : undefined}
        shape={card ? "card" : "quiet"}
        stop={stop}
        mark={stopMark}
        current={current}
        title={title}
        words={words}
        tone={card || f.unreadable ? said.tone : undefined}
        where={card && shape === "loose" ? <span className="lc-sb-ln-pj" title={where}>{e.folder === OWN ? <span className="lc-crumb-tile" data-neutral aria-hidden><I.edit size={10} /></span> : <Tile project={project} />}</span> : undefined}
        third={card && s ? <CardLive t={s} working={busyNow} title={f.title} /> : undefined}
        onContextMenu={(ev) => (ev.preventDefault(), menuAt(project, f, ev.clientX, ev.clientY))}
        pick={{
          role: "button",
          tabIndex: 0,
          className: "lc-sb-pick l-focus",
          title: f.title,
          onClick: () => renaming !== k && open(project, f),
          onDoubleClick: () => setRenaming(k),
          // F2 renames, as a session's row in Code's sidebar does.
          onKeyDown: (e) => e.target === e.currentTarget && (e.key === "F2" ? (e.preventDefault(), setRenaming(k)) : (e.key === "Enter" || e.key === " ") && (e.preventDefault(), open(project, f))),
        }}
        acts={
          renaming === k ? undefined : (
            <button
              type="button"
              className="lc-sb-a l-focus"
              aria-label={`Open, rename, show in ${os.fileManager} and more for ${f.title}`}
              title={`Open, rename, show in ${os.fileManager} and more`}
              aria-haspopup="menu"
              aria-expanded={mk === k}
              data-open={mk === k || undefined}
              onClick={(ev) => {
                // Hung under the ···, right edges on one line (menu-place.ts).
                const r = ev.currentTarget.getBoundingClientRect();
                menuAt(project, f, r.right, r.bottom, r, ev.currentTarget.closest(".lc-sb-ln")?.getBoundingClientRect());
              }}
            >
              <I.more size={16} />
            </button>
          )
        }
      >
        {!card && <EndSign cwd={cwd} f={f} inProject={e.folder !== OWN} inView={shown && inView.has(k)} mark={thumb && s && QUIET_MARKS.has(mark) ? <SideMark state={mark} size={12} label={markLabelOf(s, mark)} still /> : undefined} fix={current && checksOn && checksFile === f.id ? toFixNow : 0} />}
      </LineRow>
    );
  };
  /**
    A design a Code session drew, not brought in yet: a quiet row with its thumbnail (or Code's stop) and "from Code" at its end.
    Opening it brings it in (openCode); it has no menu until then, as there is no design file to rename, move or remove.
  */
  const codeRow = (e: Entry, c: CodeDesignInfo, shape: "line" | "loose" | "flat") => {
    const thumb = thumbs;
    if (thumb) thumbOrder.push(e.k);
    return (
      <LineRow
        key={e.k}
        className="lc-sb-row"
        ref={watch}
        data-dr={e.k}
        data-thumb={thumb || undefined}
        data-code=""
        shape="quiet"
        stop={thumb ? "mark" : stopOf({ card: false, mark: "done" })}
        // Thumbnails off, the state mark at rest, as every quiet row's stop is now (side-folders.ts stopOf): a "mark" stop with no mark left a gap on the line.
        mark={thumb ? <CodeThumb c={c} live={liveThumbs.has(e.k)} /> : <SideMark state="done" size={12} still />}
        title={c.title}
        words={shape !== "line" ? e.project.name : undefined}
        pick={{
          role: "button",
          tabIndex: 0,
          className: "lc-sb-pick l-focus",
          title: `${c.title}, drawn in a Code session: open it here`,
          onClick: () => openCode(c),
          onKeyDown: (ev) => ev.target === ev.currentTarget && (ev.key === "Enter" || ev.key === " ") && (ev.preventDefault(), openCode(c)),
        }}
      >
        <span className="ld-dr-from">from Code</span>
      </LineRow>
    );
  };
  /** One folder on a line, with its + (a new design in it) before the chevron while you point at its label. */
  const folder = (fd: (typeof folders)[number]) => {
    const open = !shut.includes(fd.id);
    const waits = foldedMark(fd.items.flatMap((e) => (e.s ? [e.s] : [])), lookingAt);
    return (
      <FolderLabel
        key={fd.id}
        data-fd={fd.id}
        name={fd.name}
        what="designs"
        label={`${fd.name}, ${plural(fd.items.length, "design")}${waits ? `, ${MARK_WORD[waits.state].toLowerCase()}` : ""}`}
        tile={fd.project ? <Tile project={fd.project} /> : <span className="ld-dr-own" aria-hidden><I.folder size={14} /></span>}
        mark={waits ? <SideMark state={waits.state} size={12} still /> : undefined}
        open={open}
        onToggle={() => setShut(open ? [...shut, fd.id] : shut.filter((x) => x !== fd.id))}
        actions={
          <button type="button" className="lc-sb-a l-focus" data-new aria-label={`New design ${fd.project ? `in ${fd.name}` : "on its own"}`} title={`New design ${fd.project ? `in ${fd.name}` : "on its own"}`} onClick={() => void newDesign(fd.project ? { projectId: fd.project.id } : {}).catch(fail)}>
            <I.plus size={16} />
          </button>
        }
      >
        {/* Built only while open: a folded folder's designs cost nothing, and read no thumbnail. */}
        {open ? fd.items.map((e) => row(e, "line")) : null}
      </FolderLabel>
    );
  };
  // By status: the ones waiting on you, then those at work, then the rest in the list's sort.
  const rank = (e: Entry) => (!e.s || !e.live ? 2 : needsYou(e.s) ? 0 : 1);
  const flat = [...active].sort((a, b) => rank(a) - rank(b) || bySort(a, b));

  // The one empty state at the sidebar's left, as Code's lists draw theirs (Sidebar.tsx `none`).
  const none = <Empty className="lc-sb-none" align="left" icon={<I.design size={16} />} title="No designs yet" line="Say what to draw on Design Home: New design above opens it." />;
  const body =
    list === null ? (
      listFailed ? (
        <div className="ld-dr-none">
          <p className="lc-sinfo-note" role="alert">
            {listFailed} <button type="button" className="lc-link l-focus" onClick={() => relist()}>Look again</button>
          </p>
        </div>
      ) : (
        <div className="ld-dr-none l-shimmer">Looking for designs</div>
      )
    ) : settledView ? (
      settled.length ? (
        <section className="lc-sb-rows" data-flat aria-label="Settled designs">
          {settled.filter(match).map((e) => row(e, "flat"))}
        </section>
      ) : (
        <p className="ld-dr-none">Nothing settled. Settle a design's session from its menu to put it out of the way.</p>
      )
    ) : !entries.length ? (
      none
    ) : !active.length ? (
      <p className="ld-dr-none">{q ? "No design has that in its name." : "Every design is settled."}</p>
    ) : group === "status" ? (
      <section className="lc-sb-rows" data-flat aria-label="Designs">
        {flat.map((e) => row(e, "loose"))}
      </section>
    ) : (
      folders.map(folder)
    );
  // The thumbnail rows drawn this time: when they are not the ones the live set was worked out from, it is worked out again
  // (one more draw), so a row that became a thumbnail while already in view gets its page without waiting for a scroll.
  const [, redraw] = useState(0);
  const order = thumbOrder.join("\n");
  useEffect(() => {
    if (lastOrder.current.join("\n") === order) return;
    lastOrder.current = thumbOrder;
    redraw((n) => n + 1);
  }, [order]);
  // The order the list puts every design in (folded folders too), for ⌃Tab to walk the open ones as they stand here (Tabs.tsx).
  const listOrder = (group === "status" ? flat : folders.flatMap((fd) => fd.items)).map((e) => e.k).join("\n");
  useEffect(() => setListOrder(listOrder ? listOrder.split("\n") : []), [listOrder]);

  const projectsHere = codeProjects(projects);
  return (
    <div className="ld-dr" data-thumbs={thumbs || undefined}>
      {/* The list header, the shape of Code's "Sessions": what it shows and the filter on the left, ··· at its end; in Settled its back row. */}
      <div className="lc-sb-lrow">
        {settledView ? (
          <div className="lc-sb-lab lc-sb-back">
            <button type="button" className="lc-ib lc-sb-backb l-focus" aria-label="Back to designs" title="Back to designs" onClick={() => setSettledView(false)}>
              <I.chevL size={16} />
            </button>
            <span>Settled</span>
            <em>{settled.length}</em>
          </div>
        ) : (
          <>
            <Pop
              label="Designs: what the list shows, and the filter"
              menu
              align="start"
              width={220}
              triggerClass="lc-sb-vw"
              triggerAttrs={{ title: "What the list shows" }}
              trigger={
                <>
                  <span>Designs</span>
                  {group === "status" && <span className="lc-sb-vw-note">· Status</span>}
                  <I.chevD size={12} />
                </>
              }
            >
              {(close) => (
                <div className="lc-sb-menu lc-sl-menu">
                  <Row title="Active designs" icon={<I.list size={16} />} keepIcon on onPick={close} />
                  {settled.length > 0 && <Row title="Settled" icon={<I.settle size={16} />} keepIcon end={settled.length} onPick={() => (close(), setSettledView(true))} />}
                  <Sep />
                  {/* The filter: the only way to find a design by its name (the search finds sessions, not designs). */}
                  <Row title="Filter designs" icon={<N.search size={16} />} keepIcon on={filtering} onPick={() => (close(), setFiltering(!filtering), setQ(""))} />
                </div>
              )}
            </Pop>
            <span className="lc-grow" />
            <Pop label="Group, sort and thumbnails" menu align="end" width={228} triggerClass="lc-ib lc-sb-lopt" triggerAttrs={{ title: "Group, sort and thumbnails" }} trigger={<N.more size={16} />}>
              {(close) => (
                <div className="lc-sb-menu lc-sl-menu">
                  <PanelHead>Group by</PanelHead>
                  <Row title="Folder" keepIcon on={group === "folder"} onPick={() => (close(), setGroup("folder"))} />
                  <Row title="Status" keepIcon on={group === "status"} onPick={() => (close(), setGroup("status"))} />
                  <Sep />
                  <PanelHead>Sort by</PanelHead>
                  <Row title="Last changed" keepIcon on={sort === "changed"} onPick={() => (close(), setSort("changed"))} />
                  <Row title="Name" keepIcon on={sort === "name"} onPick={() => (close(), setSort("name"))} />
                  <Sep />
                  {/* Off, a design is the plain line Code draws, its stop on the line. */}
                  <Row title="Thumbnails" keepIcon on={thumbs} onPick={() => (close(), setThumbs(!thumbs))} />
                  <Sep />
                  {/* One New design control in the list (the row in the field, under ⌘N); where else to start one lives here, as Code's ··· holds its folder actions. */}
                  <SubMenu title="New design in a folder" icon={<I.plus size={16} />} label="New design in a folder" width={260}>
                    {() => (
                      <>
                        <Row title="On its own" note={`In ${DESIGNS_FOLDER}. No project needed`} icon={<I.edit size={16} />} onPick={() => (close(), void newDesign().catch(fail))} />
                        {projectsHere.slice(0, 6).map((p) => (
                          <Row key={p.id} title={p.name} note="Beside its code, ready to build" icon={<I.folder size={16} />} onPick={() => (close(), void newDesign({ projectId: p.id }).catch(fail))} />
                        ))}
                        <Sep />
                        <SubMenu title="Another project" icon={<I.plus size={16} />} label="Another project" width={400}>
                          {() => <ProjectChooser onPick={(p) => (close(), void newDesign({ projectId: p.id }).catch(fail))} />}
                        </SubMenu>
                      </>
                    )}
                  </SubMenu>
                </div>
              )}
            </Pop>
          </>
        )}
      </div>
      {filtering && (
        <PaneField className="lc-sb-filter" icon={<N.search size={14} />}>
          <input value={q} autoFocus onChange={(ev) => setQ(ev.target.value)} placeholder="Filter designs" aria-label="Filter designs" onKeyDown={(ev) => ev.key === "Escape" && (ev.preventDefault(), setQ(""), setFiltering(false))} onBlur={(ev) => !ev.target.value.trim() && setFiltering(false)} />
        </PaneField>
      )}

      {/* One list, scrolling as one: the folders and their lines, the flat list by status, or Settled. Its end dissolves at the foot. */}
      <div ref={scroll} className="lc-sb-scroll" data-up={edges.up || undefined} data-down={edges.down || undefined}>
        <div className="lc-sb-inner lc-sl-list">{body}</div>
      </div>

      {/* Settled, one quiet row at the foot, as Code's: the designs whose session you settled. */}
      {(settled.length > 0 || settledView) && (
        <div className="lc-sb-feet">
          <button type="button" className="lc-sb-frow lc-sb-fset l-focus" aria-current={settledView ? "page" : undefined} aria-label={`Settled, ${plural(settled.length, "design")}`} title="Settled: designs whose session you put out of the way" onClick={() => setSettledView(!settledView)}>
            <I.settle size={14} />
            <span>Settled</span>
            <span className="lc-sb-fcount">{settled.length}</span>
          </button>
        </div>
      )}

      <ContextMenu at={m ? { x: m.x, y: m.y, under: m.under, row: m.row } : null} label={m ? `${m.file.title}: what to do with it` : "Design"} onClose={() => (setMenu(null), setChoose(false))} width={choose ? 400 : FILE_MENU_W}>
        {(close) =>
          m && choose ? (
            <ProjectChooser
              onPick={(p) => (close(), void buildIn({ projectId: m.project.id, file: m.file.id, title: m.file.title }, { projectId: p.id }).then(relist, fail))}
              extra={<Row title="Another folder" note="One that isn't a project yet" icon={<I.plus size={16} />} onPick={() => (close(), void bridge.pickFolder().then((path) => (path ? buildIn({ projectId: m.project.id, file: m.file.id, title: m.file.title }, { path }).then(relist) : undefined)).catch(fail))} />}
            />
          ) : m && (
            <>
              <Row title="Open" icon={<D.frame size={16} />} onPick={() => (close(), open(m.project, m.file))} />
              <Row title="Rename" icon={<I.edit size={16} />} end="F2" onPick={() => (close(), setRenaming(mk))} />
              <Row title={`Show in ${os.fileManager}`} icon={<I.folder size={16} />} onPick={() => (close(), bridge.reveal(folderOf(m.project, m.file)))} />
              {m.project.kind === "design" && (
                <>
                  <Sep />
                  <Row
                    title="Build in a project"
                    note="It moves into the project, conversation and all"
                    icon={<I.link size={16} />}
                    onPick={() => setChoose(true)}
                  />
                </>
              )}
              <Sep />
              {/* While its session draws, the same stop as the message box's, in red (a session's row menu in Code has it too). */}
              {(() => {
                const t = sessions.get(mk);
                return t?.status === "running" ? <Row title="Stop it" icon={<I.stop size={16} />} red onPick={() => (close(), void rpc("thread.stop", { id: t.id }).catch(fail))} /> : null;
              })()}
              {/* Settled is where a design goes once its session is done with, as a session in Code goes; Bring it back puts it in the list again. */}
              {(() => {
                const t = sessions.get(mk);
                if (!t) return null;
                if (t.done) return <Row title="Bring it back" icon={<I.undo size={16} />} onPick={() => (close(), void rpc("thread.update", { id: t.id, done: false }).catch(fail))} />;
                return t.status === "running" || t.status === "waiting" ? null : <Row title="Settle" note="Out of the list, under Settled" icon={<I.settle size={16} />} onPick={() => (close(), void rpc("thread.update", { id: t.id, done: true, unread: false, pinned: false }).catch(fail))} />;
              })()}
              {m.project.kind === "design" ? (
                // On its own: out of Liner Design, asked once more as every Remove is ("Remove", then "Remove it"); its folder stays where it is.
                // Through the confirm row, so the second click of a double-click on Remove doesn't remove it; keyed by the design, so
                // the ask never carries over to another design's menu.
                <ConfirmRow
                  key={mk}
                  title="Remove"
                  sure="Remove it"
                  note="From Liner Design; its files stay"
                  sureNote={`Its sessions go. Its files stay in its folder in ${DESIGNS_FOLDER}`}
                  icon={<I.trash size={16} />}
                  red
                  onConfirm={() => {
                    close();
                    void rpc("design.remove", { projectId: m.project.id, file: m.file.id })
                      .then(() => (closeTabHere(mk), relist(), toast(`Removed ${m.file.title}`, { description: `Its files are still in ${DESIGNS_FOLDER}.` })))
                      .catch(fail);
                  }}
                />
              ) : (
                // In a project: it goes to Liner Code's trash, and Undo puts it back as it was.
                <Row
                  title="Delete"
                  icon={<I.trash size={16} />}
                  red
                  onPick={() => {
                    close();
                    const { project, file } = m;
                    // Its tab, if it had one, closes at once; Undo puts the design back and opens it again.
                    const had = getTabs().list.find((t) => tabKey(t) === mk);
                    void rpc("design.remove", { projectId: project.id, file: file.id })
                      .then(() => {
                        closeTabHere(mk);
                        relist();
                        toast(`Deleted ${file.title}`, { duration: 6000, action: { label: "Undo", onClick: () => void rpc("design.unremove", { projectId: project.id, file: file.id }).then((r) => (relist(), had && openTab({ projectId: r.project.id, file: r.file.id, title: r.file.title })), fail) } });
                      })
                      .catch(fail);
                  }}
                />
              )}
            </>
          )
        }
      </ContextMenu>
    </div>
  );
}

/** Where a design's files are: a design on its own is its own folder, one in a project is under .liner/designs. */
const folderOf = (p: Project, f: DesignFileInfo) => (p.kind === "design" ? p.path : `${p.path.replace(/\/+$/, "")}/.liner/designs/${f.id}`);

/**
  One quiet sign at a row's end, said once (the first that holds): its session's mark when the stop is a thumbnail, a warn
  dot while the open design has checks to fix, a check when the design is built and in step. The build state is read only
  while the row is in view, and only for a design in a project (on its own there's no code to build into).
*/
function EndSign({ cwd, f, inProject, inView, mark, fix }: { cwd: string; f: DesignFileInfo; inProject: boolean; inView: boolean; mark?: ReactNode; fix: number }) {
  const built = useBuilt(cwd, f, inProject && inView && !mark && !fix);
  if (mark) return <span className="ld-dr-end">{mark}</span>;
  if (fix > 0)
    return (
      <span className="ld-dr-end" role="img" aria-label={`${plural(fix, "check")} to fix`} title={`${plural(fix, "check")} to fix`}>
        <i className="ld-dr-warn" />
      </span>
    );
  if (built)
    return (
      <span className="ld-dr-end" role="img" aria-label="Built" title="Built: every screen is in its code and in step">
        <I.check size={14} />
      </span>
    );
  return null;
}

