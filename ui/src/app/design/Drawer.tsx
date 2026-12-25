/*
  Liner Design's list beside the rail (Sidebar.tsx): its recent designs under New design, drawn with Code's own parts since
  2026-12-25 (SideCards.tsx LineRow and FolderLabel), so the lists read as one. Every design is in Design's own Library
  (DesignHome.tsx, Library.tsx), with its picture and its facts, which "Every design" in the heading's menu and "All N designs" at
  the list's end open, and which this file also
  feeds: the list from design.all, a design's facts, its picture and its menu are read here once for both.

  "Recent ⌄" over the list opens what it shows (the recent designs, every design in the Library) and the filter, the only
  way to find a design by its name in the sidebar; ··· holds Group by, Sort by and a new design in a folder. By folder (the default) the
  designs stand under their project's folder, those on their own under one of theirs, two lines each: the name and when it last
  changed, then what its session does or wants of you, else which computer it is on, and the logo of the model that draws it. With
  no folders a row has three, its project first. Its facts ("10 frames · 2 ahead") are in its tooltip. The list shows as many of the
  most recent as fit (eight at most), then "All N designs", which opens the Library scrolled to its list. A design whose session you
  settled leaves Recent (unless it is open) and is a filter of the Library's.

  A design's ··· and right-click open its menu (open, rename and F2, Show in Finder, Build in a project, settle, stop, remove
  or delete), the same in the Library (useDesignMenu). Its tab opens with it; the tabs themselves are the top row's title
  menu and ⌃Tab (Tabs.tsx), never a list here.

  Pictures cost what the Browser panel taught (memory "Browser panel perf"): a frame's HTML in a sandboxed iframe with no
  origin and no scripts, scaled by CSS zoom (never a transform, which kept a huge canvas once), clipped square; only rows and
  cards in view hold one, at most MAX_THUMBS rows and MAX_COVERS cards at once, the rest a flat tile, and none while the
  sidebar is hidden; a picture stands still (no animation, transition or video playing). Their pages and the build state
  are read only for what is in view, a few at a time, and kept by when the design last changed. The open design changes
  with every edit: its row takes them from the canvas's file once editing rests (touchOpen), with no design.all, so its
  picture and build facts are read again once. The order the list puts the designs in is ⌃Tab's too (Tabs.tsx setListOrder).
  Styles: drawer.css (class prefix ld-dr-), over Code's own lc-sb- parts in app.css.
*/
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";
import type { CodeDesignInfo, DesignFileInfo, FrameBuild, Project, Thread } from "@contracts";
import { DESIGNS_FOLDER, FRAME_SIZES } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { getState, onStream, rpc, subscribe as subscribeEngine, useEngine } from "../engine";
import { currentTab, getTabs, HOME_TAB, lastDesignTab, moveTab, openTab, showTab, tabKey, useTabs } from "../face";
import { useGlide } from "../glide";
import { I, MARK_WORD, ModelMark, N } from "../icons";
import { Late } from "../Late";
import { codeProjects, markOf, plural, threadModel } from "../model";
import * as os from "../os";
import { PaneField } from "../Pane";
import { ProjectQuickPick } from "../Projects";
import { AllowedHere } from "../Allowed";
import { projectTint } from "../project-tint";
import { FolderLabel, LineRow, ProjectTile } from "../SideCards";
import { listArrows, MakerMark, rowWords, SideMark, SideSign, useWindowFocused } from "../SideList";
import { asksYou, bucketOf, markLabelOf, markStateOf, worksNow, needsYou } from "../session-state";
import { foldedMark, hereIs, liveNow, QUIET_MARKS, rowAgo, rowLine, type RowLine } from "../side-folders.ts";
import { ConfirmRow, ContextMenu, Pop, Row, Sep, SubMenu } from "../ui";
import { Empty } from "../system";
import type { Box } from "../menu-place";
import { useChecks, useChecksOn, toFix } from "./checks";
import { noScripts } from "./thumb-doc";
import { D } from "./Rail";
import { buildIn, close as closeTabHere, setListOrder, useKept } from "./Tabs";
import { dropIfUntouched, knowProject, newDesign, untouched } from "./session";
import { design, getDesign } from "./store";
import { openLibrary, setDesignCount } from "./library-nav";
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
  The open design was written (your edit, its agent drawing, a frame added, pictures saved): nothing else in the list
  changed. Once editing rests (IDLE after the last change) its own row takes its time, its first frame and its count from
  the file the canvas holds at once; then one design.all for the whole rested burst, since how many pictures its assets/
  holds (pictures, shots) is known only to the engine and a picture run saves them with no frame changed.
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
    relist();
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
        setDesignCount(l.reduce((n, x) => n + x.files.length, 0));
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

/** Opens a design in its tab, from the sidebar's rows and the Library's cards. */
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

/* ---------- Pictures and build facts, read for rows and cards in view only ---------- */

/** A row's picture's width (drawer.css .ld-dr-th, 60 by 40): the page fitted to its width and cut at its foot. */
const TW = 60;
/** Library cards in view whose cover holds its pages (up to three iframes each), these many at most. */
export const MAX_COVERS = 12;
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

/** A frame's page as a picture gets it, and its size; null when there's nothing to draw (a live page, a file gone, a blank page). */
export type Page = { doc: string; w: number; h: number } | null;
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

/** A page a Code session showed, as its picture gets it: its own file in the session's folder, with that folder's address under it so its pictures load. */
async function readCodePage(c: CodeDesignInfo): Promise<Page> {
  const r = await rpc("design.read", { threadId: c.threadId, design: c.design });
  const dir = r.path.includes("/") ? r.path.slice(0, r.path.lastIndexOf("/") + 1) : "";
  return blank(r.html) ? null : { doc: docOf(r.html, r.url, dir), w: FRAME_SIZES[c.size].w, h: FRAME_SIZES[c.size].h };
}

/**
  A Library card's cover, read with one look at the design (peek) and its few frames: the first page's frames that make the
  picture (one wide frame, a wide one and a phone, or up to three phones: coverFrames), and the design's address, which a
  cover of pictures loads them from. Pages with nothing drawn are left out.
*/
export type Cover = { base: string; pages: NonNullable<Page>[] };
const covers = new Map<string, Cover>();
export function coverFrames<F extends { w: number; h: number }>(frames: F[]): F[] {
  const wide = frames.filter((f) => f.w >= f.h);
  const tall = frames.filter((f) => f.w < f.h);
  if (wide.length && tall.length) return [wide[0], tall[0]];
  if (tall.length) return tall.slice(0, 3);
  return wide.slice(0, 1);
}
async function readCover(cwd: string, file: string): Promise<Cover> {
  const r = await rpc("canvas.open", { cwd, file, peek: true });
  const first = r.file.pages[0]?.id;
  const drawn = r.file.frames.filter((f) => f.kind === "drawn" && !f.missing && f.w > 0 && f.h > 0 && (!first || f.page === first));
  const pages: NonNullable<Page>[] = [];
  for (const f of coverFrames(drawn)) {
    const { html } = await rpc("canvas.frame.read", { cwd, file, frame: f.id, peek: true });
    if (!blank(html)) pages.push({ doc: docOf(html, r.base), w: f.w, h: f.h });
  }
  return { base: r.base, pages };
}
/** A design's cover while its card is in view (`live`); kept by when the design last changed. */
export function useCover(cwd: string, f: DesignFileInfo, live: boolean) {
  return useRead(covers, live && !f.unreadable && (f.thumb || f.pictures) ? `${cwd}\n${f.id}\n${f.updated}` : null, () => readCover(cwd, f.id), 2000);
}
/** A Code session's page for its card, read the same way as its row's picture. */
export function useCodePage(c: CodeDesignInfo, live: boolean) {
  return useRead(pages, live ? `code\n${c.threadId}\n${c.design}\n${c.updated}` : null, () => readCodePage(c), 2000);
}

/** A design's first frame, small: its page while the row is in view (`live`), else a flat tile; for a design of pictures only its first picture; the pen when nothing is drawn in it yet. */
function Thumb({ cwd, f, live }: { cwd: string; f: DesignFileInfo; live: boolean }) {
  const key = live && f.thumb && !f.unreadable ? `${cwd}\n${f.id}\n${f.thumb}\n${f.updated}` : null;
  const page = useRead(pages, key, () => readPage(cwd, f.id, f.thumb!), 2000);
  const shot = !f.thumb && f.shots?.[0];
  const cover = useCover(cwd, f, live && Boolean(shot));
  if (shot)
    return (
      <span className="ld-dr-th" aria-hidden>
        {live && cover && <img className="ld-dr-shot" src={cover.base.replace(/\/?$/, "/") + shot} alt="" decoding="async" draggable={false} />}
      </span>
    );
  return <ThumbBox page={page} live={live} empty={!f.unreadable && (!f.thumb || page === null)} />;
}
/** A design a Code session drew, small, read the same way while its row is in view. */
function CodeThumb({ c, live }: { c: CodeDesignInfo; live: boolean }) {
  return <ThumbBox page={useCodePage(c, live)} live={live} empty={false} />;
}
/** The picture at a row's left: the page in it, a flat tile until it is read, or the pen for a design with nothing drawn yet. */
function ThumbBox({ page, live, empty }: { page: Page | undefined; live: boolean; empty: boolean }) {
  return (
    <span className="ld-dr-th" data-empty={empty || undefined} aria-hidden>
      {empty && <I.design size={14} />}
      {live && page && <Framed page={page} width={TW} />}
    </span>
  );
}
/** A page made small: at its own size in a frame that runs nothing, fitted to `width` by CSS zoom. */
export function Framed({ page, width, height }: { page: NonNullable<Page>; width: number; height?: number }) {
  const zoom = width / page.w;
  return (
    <iframe
      className="ld-dr-thf"
      title=""
      srcDoc={page.doc}
      // No origin and no scripts: it can't reach the app, and a page that moves by script stands still.
      sandbox=""
      tabIndex={-1}
      // Fitted by CSS zoom, never a transform: a transform keeps the frame's full-size layer. As tall as the box shows, no taller.
      style={{ width: page.w, height: height ? Math.min(page.h, Math.ceil(height / zoom) + 1) : page.h, zoom } as CSSProperties}
    />
  );
}

/** Built and in step: every screen of the design built and none ahead of its file or behind it. */
const builtNow = (l: FrameBuild[]) => l.some((x) => x.screen !== false) && l.every((x) => x.screen === false || (x.state === "step" && !x.missing));
/** What a design's facts say of its code: how many screens are ahead of their files, and whether it is all built and in step. */
export type Build = { ahead: number; built: boolean };
const buildOf = (l: FrameBuild[]): Build => ({ ahead: l.filter((x) => x.screen !== false && x.state === "design-ahead" && !x.missing).length, built: builtNow(l) });
const builds = new Map<string, Build>();
/** A design in a project, against its code (a design on its own has no code to be built into): read while it is in view. */
export function useBuild(cwd: string, f: DesignFileInfo, on: boolean) {
  return useRead(builds, on && !f.unreadable ? `${cwd}\n${f.id}\n${f.updated}` : null, () => rpc("build.state", { cwd, file: f.id }).then(buildOf));
}

/* ---------- Every design, as the sidebar and the Library list it ---------- */

/** Designs on their own share one place, whichever design project each is. */
export const OWN = "own";
export type Sort = "changed" | "name";
export const isSort = (v: unknown): v is Sort => v === "changed" || v === "name";

/** A design as the lists draw it: where it lives, its tab's key, its session and how that stands; `code` for one a Code session drew that isn't brought in yet. */
export type Entry = { project: Project; f: DesignFileInfo; folder: string; k: string; s?: Thread; live: boolean; settled: boolean; code?: CodeDesignInfo };

/** Every design from design.all, each with its session: the one its open tab remembers, else the newest begun from it in its project (session.ts sessionOf). */
export function useDesigns() {
  const list = useListed();
  const threads = useEngine((s) => s.threads);
  const { list: tabs } = useTabs();
  const sessions = new Map<string, Thread>();
  for (const t of threads) {
    if (t.archived || t.sideOf || !t.design) continue;
    const k = tabKey({ projectId: t.projectId, file: t.design.file });
    const had = sessions.get(k);
    if (!had || t.updatedAt > had.updatedAt) sessions.set(k, t);
  }
  for (const tab of tabs) {
    const t = tab.threadId ? threads.find((x) => x.id === tab.threadId && !x.archived && !x.sideOf && x.projectId === tab.projectId) : undefined;
    if (t) sessions.set(tabKey(tab), t);
  }
  const now = Date.now();
  const entries: Entry[] = [];
  for (const x of list ?? [])
    for (const f of x.files) {
      const k = tabKey({ projectId: x.project.id, file: f.id });
      const s = sessions.get(k);
      entries.push({ project: x.project, f, folder: x.project.kind === "design" ? OWN : x.project.id, k, s, live: Boolean(s && liveNow(s, now)), settled: Boolean(s && bucketOf(s, now) === "settled") });
    }
  // What a Code session drew in a project, listed from the first open until it is brought in (design.all's code).
  for (const x of list ?? [])
    for (const c of x.code ?? []) entries.push({ project: x.project, f: { id: `code-${c.threadId}-${c.design}`, title: c.title, frames: 1, updated: c.updated }, folder: x.project.id, k: `code:${c.threadId}:${c.design}`, live: false, settled: false, code: c });
  return { list, failed: listFailed, entries, sessions };
}
export const bySort = (sort: Sort) => (a: Entry, b: Entry) => (sort === "name" ? a.f.title.localeCompare(b.f.title) : b.f.updated - a.f.updated);
/** Opens what a row or a card stands for: a design in its tab, or a Code session's design brought in. */
export const openEntry = (e: Entry) => (e.code ? openCode(e.code) : openDesign(e.project, e.f));
/** Where a design lives, in words: on its own, or its project's name. */
export const whereOf = (e: Entry) => (e.folder === OWN ? "on its own" : e.project.name);

/** A design's facts, one line: its frames (or for a design of pictures only, its pictures), then what its code says. */
export function factsOf(e: Entry, b?: Build) {
  if (e.code) return "From Code";
  const f = e.f;
  if (f.unreadable) return "Can't be read";
  const what = f.frames ? plural(f.frames, "frame") : f.pictures ? plural(f.pictures, "picture") : "Empty";
  return b?.ahead ? `${what} · ${b.ahead} ahead` : b?.built ? `${what} · built` : what;
}

/** The model that draws a design, as its session has it: its maker's mark, at a row's or a card's end. */
export function WhoMark({ s }: { s?: Thread }) {
  const agents = useEngine((x) => x.agents);
  const providers = useEngine((x) => x.providers);
  const ref = s ? threadModel(s, agents, providers) : undefined;
  if (!ref) return null;
  return (
    <span className="ld-dr-who" title={ref}>
      <ModelMark kind={markOf(ref)} size={14} />
    </span>
  );
}

/** The name, as a field while it is renamed (F2, a double-click, the menu's Rename): Enter keeps it, Esc leaves it as it was. */
export function RenameField({ title, onDone }: { title: string; onDone: (title: string | null) => void }) {
  return (
    <input
      className="lc-sb-rename"
      aria-label={`Rename ${title}`}
      defaultValue={title}
      autoFocus
      onClick={(ev) => ev.stopPropagation()}
      onKeyDown={(ev) => {
        ev.stopPropagation();
        if (ev.nativeEvent.isComposing || ev.keyCode === 229) return;
        if (ev.key === "Escape") (ev.currentTarget.value = title), ev.currentTarget.blur();
        if (ev.key === "Enter") ev.currentTarget.blur();
      }}
      onBlur={(ev) => onDone(ev.target.value.trim() || null)}
    />
  );
}

type Menu = { project: Project; file: DesignFileInfo; x: number; y: number; under?: Box; row?: Box };
/** Where a design's files are: a design on its own is its own folder, one in a project is under .liner/designs. */
const folderOf = (p: Project, f: DesignFileInfo) => (p.kind === "design" ? p.path : `${p.path.replace(/\/+$/, "")}/.liner/designs/${f.id}`);

/**
  A design's menu, from its ··· or a right-click, the same in the sidebar and the Library: open, rename (F2), Show in Finder,
  Build in a project, stop, settle or bring back, remove or delete. `renaming` is the key of the design whose name is a field.
*/
export function useDesignMenu(sessions: Map<string, Thread>) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [choose, setChoose] = useState(false);
  const rename = async (project: Project, f: DesignFileInfo, title: string | null) => {
    setRenaming(null);
    if (!title || title === f.title) return;
    try {
      await rpc("design.rename", { projectId: project.id, file: f.id, title });
      relist();
    } catch (e) {
      fail(e);
    }
  };
  const menuAt = (project: Project, f: DesignFileInfo, x: number, y: number, under?: Box, row?: Box) => (setChoose(false), setMenu({ project, file: f, x, y, under, row }));
  /** From a ··· button: hung under it, right edges on one line (menu-place.ts). */
  const fromButton = (project: Project, f: DesignFileInfo, ev: ReactMouseEvent<HTMLElement>, rowSel: string) => {
    const r = ev.currentTarget.getBoundingClientRect();
    menuAt(project, f, r.right, r.bottom, r, ev.currentTarget.closest(rowSel)?.getBoundingClientRect());
  };
  const m = menu;
  const mk = m ? tabKey({ projectId: m.project.id, file: m.file.id }) : "";
  const open = openDesign;
  const node = (
      <ContextMenu at={m ? { x: m.x, y: m.y, under: m.under, row: m.row } : null} label={m ? `${m.file.title}: what to do with it` : "Design"} onClose={() => (setMenu(null), setChoose(false))}>
        {(close) =>
          m && choose ? (
            <ProjectQuickPick close={close} onPick={(p) => (close(), void buildIn({ projectId: m.project.id, file: m.file.id, title: m.file.title }, { projectId: p.id }).then(relist, fail))} />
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
              {sessions.has(mk) && <AllowedHere key={mk} thread={sessions.get(mk)!} close={close} />}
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
  );
  return { menuAt, fromButton, node, renaming, setRenaming, rename, openKey: mk };
}

/**
  A design on two lines in the Library's list: its picture at the left, its name and the moving
  mark while it works, its facts (or what its session asks you), the model's mark at the end, where its ··· shows while you
  point at the row. `live`: its picture holds a page now; `inView`: its build facts may be read.
*/
export function DesignRow({ e, current, live, inView, looking, fix = 0, menu, watch, now }: { e: Entry; current: boolean; live: boolean; inView: boolean; looking: boolean; fix?: number; menu: ReturnType<typeof useDesignMenu>; watch?: (el: HTMLDivElement | null) => void; now: number }) {
  const { project, f, k, s } = e;
  const build = useBuild(project.path, f, inView && e.folder !== OWN && !e.code);
  if (e.code) return <CodeRow e={e} c={e.code} live={live} watch={watch} />;
  const busyNow = s ? worksNow(s) : false;
  const mark = s ? markStateOf(s, { busy: busyNow, looking }) : "done";
  // While its session asks you something, line two says what (Code's words, SideList.tsx rowWords); a question you have looked
  // at is grey. Finished and not opened yet is news, not an ask: the facts stay, with its quiet mark after the name.
  const asks = Boolean(s && e.live && asksYou(s) && needsYou(s, now));
  const said = asks && s ? rowWords(s, { busy: busyNow, seenQ: mark === "seen", now }) : undefined;
  // One moving mark a session: the open design's holds still (the live line over its box moves).
  const sign = busyNow ? <SideMark state="working" size={12} still={current} label={s ? markLabelOf(s, mark) : undefined} /> : s && (asks || QUIET_MARKS.has(mark)) ? <SideMark state={mark} size={12} still label={markLabelOf(s, mark)} /> : null;
  const renaming = menu.renaming === k;
  return (
    // A press on the row itself (⌘1 to ⌘9 click it, App.tsx) opens the design as a press on its name does.
    <div className="ld-dr-row" ref={watch} data-dr={k} data-row={s?.id ?? k} data-design-tab={k} data-current={current || undefined} onClick={(ev) => ev.target === ev.currentTarget && !renaming && openDesign(project, f)} onContextMenu={(ev) => (ev.preventDefault(), menu.menuAt(project, f, ev.clientX, ev.clientY))}>
      <div
        role="button"
        tabIndex={0}
        className="ld-dr-pick l-focus"
        aria-current={current ? "page" : undefined}
        title={f.title}
        onClick={() => !renaming && openDesign(project, f)}
        onDoubleClick={() => menu.setRenaming(k)}
        // F2 renames, as a session's row in Code's sidebar does.
        onKeyDown={(ev) => ev.target === ev.currentTarget && (ev.key === "F2" ? (ev.preventDefault(), menu.setRenaming(k)) : (ev.key === "Enter" || ev.key === " ") && (ev.preventDefault(), openDesign(project, f)))}
      >
        <Thumb cwd={project.path} f={f} live={live} />
        <span className="ld-dr-tx">
          <span className="ld-dr-l1">
            <span className="ld-dr-name">{renaming ? <RenameField title={f.title} onDone={(t) => void menu.rename(project, f, t)} /> : f.title}</span>
            {sign}
          </span>
          <span className="ld-dr-l2" data-tone={said?.tone}>
            {/* What the checks found is said in the facts' own quiet ink, never as an amber dot (the redraw has no amber counts). */}
            <span className="ld-dr-facts">{said?.text ?? (fix > 0 ? `${factsOf(e, build)} · ${fix} to fix` : factsOf(e, build))}</span>
          </span>
        </span>
      </div>
      <span className="ld-dr-end">
        <WhoMark s={s} />
      </span>
      {!renaming && (
        <button
          type="button"
          className="lc-sb-a ld-dr-more l-focus"
          aria-label={`Open, rename, show in ${os.fileManager} and more for ${f.title}`}
          title={`Open, rename, show in ${os.fileManager} and more`}
          aria-haspopup="menu"
          aria-expanded={menu.openKey === k}
          data-open={menu.openKey === k || undefined}
          onClick={(ev) => menu.fromButton(project, f, ev, ".ld-dr-row")}
        >
          <I.more size={16} />
        </button>
      )}
    </div>
  );
}
/** A design a Code session drew, not brought in yet: its picture and "From Code" with its project. Opening it brings it in (openCode); it has no menu until then. */
function CodeRow({ e, c, live, watch }: { e: Entry; c: CodeDesignInfo; live: boolean; watch?: (el: HTMLDivElement | null) => void }) {
  return (
    <div className="ld-dr-row" ref={watch} data-dr={e.k} data-code="">
      <div role="button" tabIndex={0} className="ld-dr-pick l-focus" title={`${c.title}, drawn in a Code session: open it here`} onClick={() => openCode(c)} onKeyDown={(ev) => ev.target === ev.currentTarget && (ev.key === "Enter" || ev.key === " ") && (ev.preventDefault(), openCode(c))}>
        <CodeThumb c={c} live={live} />
        <span className="ld-dr-tx">
          <span className="ld-dr-l1">
            <span className="ld-dr-name">{c.title}</span>
          </span>
          <span className="ld-dr-l2">
            <span className="ld-dr-facts">From Code · {e.project.name}</span>
          </span>
        </span>
      </div>
    </div>
  );
}

/* ---------- The sidebar ---------- */

/** The heights of a row under its folder and of one with none, and of a folder's label with the space over the next (app.css), for how many fit. */
const ROW_H = 52;
const FLAT_H = 78;
const FOLDER_H = 32;
const FOLDER_GAP = 10;
/** The most rows Recent shows, however tall the window. */
const MOST = 8;
/** And the fewest, in a short window (the list scrolls then). */
const FEWEST = 3;

type GroupBy = "folder" | "none";
const GROUP_WORD: Record<GroupBy, string> = { folder: "Folder", none: "No folders" };
const isGroupBy = (v: unknown): v is GroupBy => v === "folder" || v === "none";
const isIds = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const folderName = (e: Entry) => (e.folder === OWN ? "On their own" : e.project.name);

/**
  A design in the sidebar, drawn as Code draws a session (Sidebar.tsx SessionRow): its name and when it last changed, then what its
  session does or wants of you, else the computer it is on. `flat`: no folder over it names its project, so its row does. One a Code
  session drew says so, as opening it brings it in, and it has no menu until then.
*/
function SideDesign({ e, flat, current, inView, looking, fix, menu, now }: { e: Entry; flat: boolean; current: boolean; inView: boolean; looking: boolean; fix: number; menu: ReturnType<typeof useDesignMenu>; now: number }) {
  const { project, f, k, s } = e;
  const build = useBuild(project.path, f, inView && e.folder !== OWN && !e.code);
  const model = useEngine((x) => (s ? threadModel(s, x.agents, x.providers) : undefined));
  const busy = s ? worksNow(s) : false;
  const mark = s ? markStateOf(s, { busy, looking }) : "done";
  const here = useEngine((x) => hereIs(x, window.__LINER__?.machine).name);
  const onServer = useEngine((x) => hereIs(x).onServer);
  // A session that was opened and never asked anything says nothing of the design, which may be full of frames.
  const line: RowLine = f.unreadable ? { sign: "problem", text: "Can't be read", tone: "danger" } : s && (s.turns > 0 || busy) ? rowLine(s, rowWords(s, { busy, seenQ: mark === "seen", now }), { busy, mark, here, onServer }) : { sign: onServer ? "there" : "here", text: here };
  const renaming = menu.renaming === k;
  const open = () => !renaming && openEntry(e);
  const facts = `${factsOf(e, build)}${fix > 0 ? ` · ${fix} to fix` : ""}`;
  return (
    <LineRow
      className="lc-sb-row"
      data-dr={k}
      data-code={e.code ? "" : undefined}
      data-row={e.code ? undefined : (s?.id ?? k)}
      data-design-tab={e.code ? undefined : k}
      aria-current={current ? "page" : undefined}
      onContextMenu={(ev) => (ev.preventDefault(), !e.code && menu.menuAt(project, f, ev.clientX, ev.clientY))}
      current={current}
      project={flat ? { name: folderName(e), mark: <ProjectTile id={e.folder} name={folderName(e)} />, tint: projectTint(e.folder) } : undefined}
      title={renaming ? <RenameField title={f.title} onDone={(t) => void menu.rename(project, f, t)} /> : <span title={e.code ? `${f.title}, drawn in a Code session: open it here` : `${f.title}: ${facts}`}>{f.title}</span>}
      ago={rowAgo(f.updated, now)}
      words={e.code ? "From Code" : line.text}
      tone={line.tone}
      // One moving mark a session: the open design's holds still (the live line over its box moves).
      sign={e.code ? <span className="lc-sign" aria-hidden><I.code size={14} /></span> : <SideSign state={line.sign} label={s && line.sign === mark ? markLabelOf(s, mark) : undefined} size={14} still={current} />}
      by={model ? <MakerMark model={model} /> : undefined}
      acts={
        renaming || e.code ? undefined : (
          <button
            type="button"
            className="lc-sb-a l-focus"
            aria-label={`Open, rename, show in ${os.fileManager} and more for ${f.title}`}
            title={`Open, rename, show in ${os.fileManager} and more`}
            aria-haspopup="menu"
            aria-expanded={menu.openKey === k}
            data-open={menu.openKey === k || undefined}
            onClick={(ev) => menu.fromButton(project, f, ev, ".lc-sb-ln")}
          >
            <I.more size={16} />
          </button>
        )
      }
      pick={{
        role: "button",
        tabIndex: 0,
        className: "lc-sb-pick l-focus",
        onClick: open,
        onDoubleClick: () => !e.code && menu.setRenaming(k),
        // F2 renames, as a session's row in Code's sidebar does.
        onKeyDown: (ev) => ev.target === ev.currentTarget && (ev.key === "F2" && !e.code ? (ev.preventDefault(), menu.setRenaming(k)) : (ev.key === "Enter" || ev.key === " ") && (ev.preventDefault(), open())),
      }}
    />
  );
}

/**
  Liner Design's list. `shown`: it is on screen; hidden, no design's facts are read for it. `away`: another face's page,
  or a page of the app's, is on the sheet while this list is open, so no design is lit as the open one.
*/
export function DesignDrawer({ shown, away = false }: { shown: boolean; away?: boolean }) {
  const { list, failed, entries, sessions } = useDesigns();
  const projects = useEngine((s) => s.projects);
  const { at: tabAt } = useTabs();
  const at = away ? HOME_TAB : tabAt;
  const [sort, setSort] = useKept<Sort>("ld:sb-sort", "changed", isSort);
  const [groupBy, setGroupBy] = useKept<GroupBy>("ld:sb-group", "folder", isGroupBy);
  // The folders you folded; any other is open.
  const [shut, setShut] = useKept<string[]>("ld:sb-shut", [], isIds);
  const [q, setQ] = useState("");
  const [filtering, setFiltering] = useState(false);
  const menu = useDesignMenu(sessions);
  const focused = useWindowFocused();
  // The checks are run for the open design only, and say nothing anywhere while they are off (checks.ts).
  const checksOn = useChecksOn();
  const checksFile = useChecks((s) => s.file);
  const toFixNow = useChecks((s) => toFix(s).length);
  const now = Date.now();

  const match = (e: Entry) => !q || e.f.title.toLowerCase().includes(q.toLowerCase());
  // A settled design leaves Recent for the Library's Settled, unless it is the one open.
  const active = entries.filter((e) => !e.settled || e.k === at).sort(bySort(sort));
  const found = active.filter(match);

  // As many rows as fit the list's height, their folders counted, eight at most: measured, so the list never needs to scroll in a usual window.
  const box = useRef<HTMLDivElement>(null);
  const [high, setHigh] = useState(10_000);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const look = () => setHigh(el.clientHeight);
    look();
    const ro = new ResizeObserver(look);
    ro.observe(el);
    return () => ro.disconnect();
  }, [list === null]);
  const byFolder = groupBy === "folder";
  let fit = 0;
  // 28 is All N designs, at the end.
  for (let left = high - 28, seen = new Set<string>(); fit < Math.min(MOST, found.length); fit++) {
    const { folder } = found[fit];
    left -= !byFolder ? FLAT_H : (seen.has(folder) ? 0 : FOLDER_H + (seen.size ? FOLDER_GAP : 0)) + (shut.includes(folder) ? 0 : ROW_H);
    if (left < 0 && fit >= FEWEST) break;
    seen.add(folder);
  }
  let rows = found.slice(0, fit);
  // The open design is always one of them: past the cut, it takes the last place.
  const openOne = found.find((e) => e.k === at);
  if (openOne && !rows.includes(openOne)) rows = [...rows.slice(0, fit - 1), openOne];
  /** Entries under their folders, the folder of the first entry first. */
  const inFolders = (es: Entry[]) => [...new Set(es.map((e) => e.folder))].map((id) => ({ id, entries: es.filter((e) => e.folder === id) }));
  // A design that changes goes to the top, and one deleted or settled leaves: the rows under it glide to their new places.
  const recent = useRef<HTMLElement>(null);
  /** A folder was just pressed, and the next draw is its answer (Sidebar.tsx's folders move the same way). */
  const folding = useRef(false);
  useGlide(
    () => recent.current,
    () => ({
      pick: ".lc-sb-row, .lc-sb-fd-h, .lc-sb-more",
      key: (el) => el.dataset.dr ?? (el.classList.contains("lc-sb-fd-h") ? `fd:${el.parentElement?.dataset.fd}` : "all"),
      view: `${sort}|${groupBy}|${q}`,
      scroller: box.current,
      came: folding.current ? { most: Infinity, wait: 120 } : {},
      went: folding.current ? { most: Infinity, alone: true } : {},
    }),
    [rows.map((e) => e.k).join("|"), sort, groupBy, shut.join("|"), q],
  );
  useLayoutEffect(() => void (folding.current = false), [shut]);
  const designs = entries.filter((e) => !e.code).length;
  // The order the list puts every design in, for ⌃Tab to walk the open ones as they stand here (Tabs.tsx).
  const listOrder = (byFolder ? inFolders(active).flatMap((x) => x.entries) : active).map((e) => e.k).join("\n");
  useEffect(() => setListOrder(listOrder ? listOrder.split("\n") : []), [listOrder]);

  const projectsHere = codeProjects(projects);
  // The one empty state at the sidebar's left, as Code's lists draw theirs (Sidebar.tsx `none`).
  const none = <Empty className="lc-sb-none" align="left" icon={<I.design size={16} />} title="No designs yet" line="Say what to draw in the Library: New design above opens it." />;
  const row = (e: Entry) => <SideDesign key={e.k} e={e} flat={!byFolder} current={e.k === at} inView={shown} looking={focused && e.k === at} fix={e.k === at && checksOn && checksFile === e.f.id ? toFixNow : 0} menu={menu} now={now} />;
  const body =
    list === null ? (
      failed ? (
        <div className="ld-dr-none">
          <p className="lc-sinfo-note" role="alert">
            {failed} <button type="button" className="lc-link l-focus" onClick={() => relist()}>Look again</button>
          </p>
        </div>
      ) : (
        <Late>
          <div className="ld-dr-none l-shimmer">Looking for designs</div>
        </Late>
      )
    ) : !entries.length ? (
      none
    ) : !found.length ? (
      <p className="ld-dr-none">{q ? "No design has that in its name." : "Every design is settled. The Library has them."}</p>
    ) : (
      <section ref={recent} className="ld-dr-rows" aria-label="Recent designs">
        {!byFolder && rows.map(row)}
        {byFolder &&
          inFolders(rows).map(({ id, entries: es }) => {
            const open = !shut.includes(id);
            const waits = foldedMark(es.flatMap((e) => (e.s ? [e.s] : [])), (t) => focused && es.some((e) => e.s === t && e.k === at));
            const name = folderName(es[0]);
            return (
              <FolderLabel
                key={id}
                data-fd={id}
                name={name}
                what="designs"
                label={`${name}, ${plural(es.length, "design")}${waits ? `, ${MARK_WORD[waits.state].toLowerCase()}` : ""}`}
                tile={<ProjectTile id={id} name={name} open={open} />}
                tint={projectTint(id)}
                mark={waits ? <SideSign state={waits.state} /> : undefined}
                open={open}
                onToggle={() => ((folding.current = true), setShut(open ? [...shut, id] : shut.filter((x) => x !== id)))}
              >
                {es.map(row)}
              </FolderLabel>
            );
          })}
        {/* Every design is a press away: the Library, scrolled to its list. */}
        {(designs > rows.length || q) && (
          <button type="button" className="lc-sb-more lc-sb-stop l-focus" onClick={() => openLibrary("list")} onKeyDown={listArrows}>
            {designs === 1 ? "The design in the Library" : `All ${designs} designs`}
          </button>
        )}
      </section>
    );

  return (
    <div className="ld-dr">
      {/* The list header, the shape of Code's "Sessions": what it shows and the filter on the left, ··· at its end. */}
      <div className="lc-sb-lrow">
        <Pop
          label="Recent: what the list shows, and the filter"
          menu
          align="start"
          triggerClass="lc-sb-vw"
          triggerAttrs={{ title: "What the list shows" }}
          trigger={
            <>
              <span>Recent</span>
              <I.chevD size={12} />
            </>
          }
        >
          {(close) => (
            <div className="lc-sb-menu lc-sl-menu">
              <Row title="Recent designs" icon={<I.clock size={16} />} keepIcon on onPick={close} />
              <Row title="Every design" note="In the Library" icon={<N.library size={16} />} keepIcon end={designs || undefined} onPick={() => (close(), openLibrary("list"))} />
              <Sep />
              {/* The filter: the only way to find a design by its name here (the search finds sessions, not designs). */}
              <Row title="Filter designs" icon={<N.search size={16} />} keepIcon on={filtering} onPick={() => (close(), setFiltering(!filtering), setQ(""))} />
            </div>
          )}
        </Pop>
        <span className="lc-grow" />
        <Pop label="Group, sort, and a new design in a folder" menu align="end" triggerClass="lc-ib lc-sb-lopt" triggerAttrs={{ title: "Group, sort, and a new design in a folder" }} trigger={<N.more size={16} />}>
          {(close) => (
            <div className="lc-sb-menu lc-sl-menu">
              <SubMenu title="Group by" value={GROUP_WORD[groupBy]} label="Group by">
                {() => (["folder", "none"] as const).map((g) => <Row key={g} title={GROUP_WORD[g]} on={groupBy === g} onPick={() => setGroupBy(g)} />)}
              </SubMenu>
              <SubMenu title="Sort by" value={sort === "changed" ? "Last changed" : "Name"} label="Sort by">
                {() => (
                  <>
                    <Row title="Last changed" on={sort === "changed"} onPick={() => setSort("changed")} />
                    <Row title="Name" on={sort === "name"} onPick={() => setSort("name")} />
                  </>
                )}
              </SubMenu>
              <Sep />
              {/* One New design control in the list (the row in the field, under ⌘N); where else to start one lives here, as Code's ··· holds its folder actions. */}
              <SubMenu title="New design in a folder" icon={<I.plus size={16} />} label="New design in a folder">
                {() => (
                  <>
                    <Row title="On its own" note={`In ${DESIGNS_FOLDER}. No project needed`} icon={<I.edit size={16} />} onPick={() => (close(), void newDesign().catch(fail))} />
                    {projectsHere.slice(0, 6).map((p) => (
                      <Row key={p.id} title={p.name} note="Beside its code, ready to build" icon={<I.folder size={16} />} onPick={() => (close(), void newDesign({ projectId: p.id }).catch(fail))} />
                    ))}
                    <Sep />
                    <SubMenu title="Another project" icon={<I.plus size={16} />} label="Another project">
                      {() => <ProjectQuickPick close={close} onPick={(p) => (close(), void newDesign({ projectId: p.id }).catch(fail))} />}
                    </SubMenu>
                  </>
                )}
              </SubMenu>
            </div>
          )}
        </Pop>
      </div>
      {filtering && (
        <PaneField className="lc-sb-filter" icon={<N.search size={14} />}>
          <input value={q} autoFocus onChange={(ev) => setQ(ev.target.value)} placeholder="Filter designs" aria-label="Filter designs" onKeyDown={(ev) => ev.key === "Escape" && (ev.preventDefault(), setQ(""), setFiltering(false))} onBlur={(ev) => !ev.target.value.trim() && setFiltering(false)} />
        </PaneField>
      )}

      {/* The recent designs, as many as fit, then All N designs. */}
      <div ref={box} className="ld-dr-list">
        <div className="lc-sb-inner lc-sl-list">{body}</div>
      </div>
      {menu.node}
    </div>
  );
}
