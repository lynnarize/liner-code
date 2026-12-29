/*
  The Library: what your agents made that you can open, across your projects (the mockup approved 2026-12-15). Never the
  sessions themselves and never every file they changed: an app they run, a page they showed you, a design, a document, a
  picture, one entry each (the engine keeps the list, engine/src/library.ts; the app keeps a copy, engine.ts). The newest
  three stand on plates, the rest are rows, each naming the bot that made it when one did; a thing opened grows to fill the page,
  with a box under it that sends what to change to the session that made it. Add-ons are its other half since 2026-12-23
  (AddonsPage.tsx), under a tab of their own, and the ones you have are listed at the foot of the first half too. The rules it
  follows are in library-ui.ts, the shared parts in shelf.tsx.
*/
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LaunchAsk, LibraryContent, LibraryItem } from "@contracts";
import { paceName } from "@contracts";
import { StreamedMarkdown } from "@liner/pro/ai-kit/streamed";
import { toast } from "@liner/components/toast/toast";
import { bridge, isNative } from "./bridge";
import { RunAsk } from "./Browser";
import { SendBox } from "./Composer";
import { rpc, useEngine } from "./engine";
import { I, StateMark } from "./icons";
import { documentOf } from "./page-doc";
import { settingsOver } from "./menu-keys";
import { theme, THEME_ATTRS } from "./Page";
import { ShowSidebar } from "./ui";
import { Plate, Plates, Shelf, ShelfPage, ShelfPick, ShelfRow, ShelfRows, ShelfTabs } from "./shelf";
import { AddonsPage, MyAddons, type LibraryTabs } from "./AddonsPage";
import { BotFace } from "./bots/Face";
import { botById } from "./bots/words";
import { useStill, type StillOf } from "./library-still";
import { ACTION_WORD, actionsOf, bringsAll, changeAt, changeWords, csvRows, extWords, framed, goesWords, headWords, IDEAS, ideasShown, KIND_WORD, makerOf, NONE_YET, nothingWords, partTabs, pick, plateWords, projectsWith, rowSub, split, stageSays, stateOf, TABS, toolsShown, wantsShot, whenWords, type Action, type ChangeAt, type Change, type Part, type StateWord, type Tab } from "./library-ui";
import * as os from "./os";
import "./library.css";

// A design is drawn by Liner Design's own cover, which loads only once the Library shows one.
const DesignArt = lazy(() => import("./library-design").then((m) => ({ default: m.DesignArt })));
const DesignOpen = lazy(() => import("./library-design").then((m) => ({ default: m.DesignOpen })));

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

/* ---------- What a thing holds, read once per version and kept ---------- */

/** What library.read gave, by the thing and when it last changed (and an app's picture), so a version is read once. */
const read = new Map<string, LibraryContent>();
const KEEP = 48;
const keyOf = (t: LibraryItem) => `${t.id}\n${t.at}\n${t.shot ?? ""}`;
/** Reads at once: a page scrolled into view asks a few at a time and never holds the page up. */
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
    if (busy < 3) go();
    else waiting.push(go);
  });
}
/** A thing's content while `on` (in view, or opened); the version before stays shown while a newer one is read. `why`: what the engine said when this version couldn't be read. */
function useContent(t: LibraryItem, on: boolean): { c?: LibraryContent; why?: string } {
  const key = keyOf(t);
  const [got, setGot] = useState<{ key: string; c: LibraryContent } | undefined>(() => (read.has(key) ? { key, c: read.get(key)! } : undefined));
  const [bad, setBad] = useState<{ key: string; why: string }>();
  useEffect(() => {
    if (!on) return;
    if (read.has(key)) return void setGot({ key, c: read.get(key)! });
    let live = true;
    void slot(() => rpc("library.read", { id: t.id })).then(
      (c) => {
        read.set(key, c);
        if (read.size > KEEP) read.delete(read.keys().next().value!);
        if (live) setGot({ key, c });
      },
      // The opened thing says it (Opened); a plate and a row keep their drawing.
      (e: unknown) => live && setBad({ key, why: e instanceof Error ? e.message : String(e) }),
    );
    return () => void (live = false);
  }, [key, on]);
  return { c: got?.c, why: bad?.key === key ? bad.why : undefined };
}

/* ---------- Which plates and rows are in view ---------- */

/*
  Watched against the window, not the list's scroller: the scroller is drawn anew each time you come back from a thing, and an
  observer kept on the old one would see nothing in view again. The scroller still clips what it hides, so the answer is the same.
*/
function useInView() {
  const [inView, setInView] = useState<ReadonlySet<string>>(() => new Set());
  const io = useRef<IntersectionObserver | null>(null);
  const els = useRef(new Set<HTMLElement>());
  useEffect(() => {
    const ob = new IntersectionObserver(
      (es) =>
        setInView((was) => {
          let next: Set<string> | null = null;
          for (const e of es) {
            const k = (e.target as HTMLElement).dataset.lib ?? "";
            if (e.isIntersecting === was.has(k)) continue;
            next ??= new Set(was);
            if (e.isIntersecting) next.add(k);
            else next.delete(k);
          }
          return next ?? was;
        }),
      { rootMargin: "120px 0px" },
    );
    io.current = ob;
    for (const el of els.current) ob.observe(el);
    return () => ((io.current = null), ob.disconnect());
  }, []);
  const watch = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const k = el.dataset.lib ?? "";
    els.current.add(el);
    io.current?.observe(el);
    return () => {
      els.current.delete(el);
      io.current?.unobserve(el);
      setInView((was) => (was.has(k) ? new Set([...was].filter((x) => x !== k)) : was));
    };
  }, []);
  return { inView, watch };
}

/** An element's size, measured as it changes. */
function useSize<T extends HTMLElement>() {
  const el = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const at = el.current;
    if (!at) return;
    const look = () => setSize({ w: at.clientWidth, h: at.clientHeight });
    look();
    const ro = new ResizeObserver(look);
    ro.observe(at);
    return () => ro.disconnect();
  }, []);
  return { el, size };
}

/* ---------- The drawings ---------- */

/**
  A page in the sealed frame the chat's pages use (Page.tsx): scripts only, no same-origin, the strict content policy of
  documentOf, laid out 1280 wide and made smaller by CSS zoom. On a plate nothing in it takes the pointer or the keyboard, and it stands
  still once it has drawn (pace-rules.ts "still").
*/
function SealedPage({ id, html, title, live }: { id: string; html: string; title: string; live?: boolean }) {
  const { el, size } = useSize<HTMLSpanElement>();
  const frame = useRef<HTMLIFrameElement>(null);
  const doc = useMemo(() => documentOf(id, html, theme()), [id, html]);
  // Light and dark follow the app, as the chat's pages do.
  useEffect(() => {
    const mo = new MutationObserver(() => frame.current?.contentWindow?.postMessage({ __linerTheme: theme() }, "*"));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: THEME_ATTRS });
    return () => mo.disconnect();
  }, []);
  const zoom = size.w ? size.w / 1280 : 0;
  return (
    <span ref={el} className="lc-lib-sealed">
      {zoom > 0 && <iframe ref={frame} name={paceName(1280)} className="lc-lib-frame" title={title} sandbox="allow-scripts" srcDoc={doc} tabIndex={live ? undefined : -1} aria-hidden={live ? undefined : true} data-pace={live ? undefined : "still"} style={{ width: 1280, height: Math.ceil(size.h / zoom) || 800, zoom, pointerEvents: live ? undefined : "none" }} />}
    </span>
  );
}

/** A page drawn small and still, for a row's thumb and for a page whose frame isn't mounted: never a frame. */
const StillPage = () => (
  <span className="lc-lib-still" aria-hidden>
    <i />
    <i />
    <i />
  </span>
);

/** A document's words on a paper page, laid out 640 wide and made smaller to fit: markdown as the app draws it, a csv as a small table. */
function Paper({ t, c, big }: { t: LibraryItem; c: LibraryContent | undefined; big?: boolean }) {
  const { el, size } = useSize<HTMLSpanElement>();
  const zoom = big ? 1 : size.w ? size.w / 640 : 0;
  let words: ReactNode;
  if (c?.kind === "text" && t.ext === "csv") {
    const rows = csvRows(c.text, big ? 40 : 10, big ? 8 : 4);
    words = (
      <table className="lc-lib-csv">
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((x, j) => (i === 0 ? <th key={j}>{x}</th> : <td key={j}>{x}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  } else if (c?.kind === "text") words = t.ext === "txt" ? <p className="lc-lib-txt">{c.text}</p> : <StreamedMarkdown className="lc-md" text={c.text} streaming={false} animate={false} />;
  else if (c)
    words = (
      <span className="lc-lib-file">
        <b>{t.name}</b>
        <em>{extWords(t.ext)}</em>
      </span>
    );
  return (
    <span ref={el} className="lc-lib-paper" data-big={big || undefined}>
      {zoom > 0 && (
        <span className="lc-lib-sheet" style={{ zoom }}>
          {words}
          {c?.kind === "text" && c.cut && big && <span className="lc-lib-cut">This is its start. Open it to read the rest.</span>}
        </span>
      )}
    </span>
  );
}

/** An app with no picture yet: a quiet window with its name. */
const QuietWindow = ({ name }: { name: string }) => (
  <span className="lc-lib-quiet" aria-hidden>
    <span className="lc-lib-bar" />
    <b>{name}</b>
  </span>
);

const dataUrl = (c: LibraryContent | undefined) => (c?.kind === "data" ? `data:${c.mime};base64,${c.data}` : undefined);

/** A page in a file is shown as a still picture (library-still.ts); one shown in a chat has no file, and everything it needs is in it. */
const PAGE_STILL: StillOf = { kind: "page", w: 1280, h: 800 };
const stillOf = (t: LibraryItem) => (t.kind === "page" && !t.shown ? PAGE_STILL : null);

/** What a thing looks like on a plate: `live` while in view, `frame` when its page may hold its sealed frame. */
function PlateArt({ t, live, frame }: { t: LibraryItem; live: boolean; frame: boolean }) {
  const still = useStill(t, stillOf(t), live);
  // A page's own words are read only where no picture of it can be had.
  const { c } = useContent(t, live && t.kind !== "design" && (!stillOf(t) || Boolean(still.none)));
  if (t.kind === "design")
    return (
      <Suspense fallback={null}>
        <DesignArt item={t} live={live} />
      </Suspense>
    );
  if (t.kind === "document")
    return (
      <span className="lc-shelf-rise">
        <Paper t={t} c={c} />
      </span>
    );
  const src = still.src ?? dataUrl(c);
  return (
    <span className="lc-shelf-float" data-off={(t.kind === "app" && t.app?.state !== "running") || undefined}>
      {src ? <img src={src} alt="" decoding="async" draggable={false} /> : t.kind === "page" ? frame && c?.kind === "html" ? <SealedPage id={t.id} html={c.html} title={t.name} /> : <StillPage /> : t.kind === "app" ? <QuietWindow name={t.name} /> : null}
    </span>
  );
}

/** A row's small picture: a picture, an app's shot or a page's still as it is, the rest as still drawings. */
function ThumbArt({ t, live }: { t: LibraryItem; live: boolean }) {
  const { c } = useContent(t, live && (t.kind === "picture" || (t.kind === "app" && Boolean(t.shot))));
  const still = useStill(t, stillOf(t), live);
  const src = still.src ?? dataUrl(c);
  if (src) return <img className="lc-lib-th" src={src} alt="" decoding="async" draggable={false} />;
  return <span className="lc-lib-th" data-kind={t.kind}>{t.kind === "document" ? <span className="lc-lib-thpaper" /> : t.kind === "design" ? <span className="lc-lib-thgrid" /> : <StillPage />}</span>;
}

/** A state as a plain coloured word after the name; Changing with the working mark. */
function Word({ s }: { s: StateWord }) {
  if (!s) return null;
  return (
    <span className="lc-shelf-word" data-tone={s.tone}>
      {s.word === "Changing" && <StateMark state="working" size={12} />}
      {s.word}
    </span>
  );
}

/* ---------- What a change is doing, kept while the app runs ---------- */

/** Changes sent from here, by the thing: the session each went to and when. Kept in memory, so the page can come and go. */
const changes = new Map<string, Change>();

/* ---------- App pictures, taken quietly in the desktop app ---------- */

/** Apps whose picture was taken in this run of theirs; an app that stops is let go, so its next run gets one. */
const shot = new Set<string>();
let shooting = false;
function shootApps(items: readonly LibraryItem[]) {
  for (const t of items) if (t.kind === "app" && t.app?.state !== "running") shot.delete(t.id);
  if (!isNative() || shooting) return;
  const t = items.find((x) => wantsShot(x, shot));
  if (!t?.app?.url) return;
  shooting = true;
  shot.add(t.id);
  // A moment after it runs, so the page has drawn; a failure says nothing.
  const url = t.app.url;
  window.setTimeout(
    () =>
      void bridge
        .shotUrl(url, 1280, 800)
        .then(({ png }) => rpc("library.shot", { id: t.id, png }))
        .catch(() => {})
        .finally(() => {
          shooting = false;
        }),
    1500,
  );
}

/* ---------- The page ---------- */

type Props = { sidebar: boolean; onSidebar: () => void; onAsk: (text: string) => void; onOpenSession: (id: string) => void; /** The half that is open, kept with the place you are in, so Back, a reload and ⌘K's Add-ons come to it. */ part: Part; onPart: (part: Part) => void; /** Make an add-on with an agent (Workshop). */ onMake: () => void };

export function LibraryPage({ sidebar, onSidebar, onAsk, onOpenSession, part, onPart, onMake }: Props) {
  const items = useEngine((s) => s.library);
  const counting = useEngine((s) => s.libraryCounting);
  const projects = useEngine((s) => s.projects);
  const threads = useEngine((s) => s.threads);
  const bots = useEngine((s) => s.bots);
  const botName = useCallback((id: string | undefined) => botById(bots, id)?.name, [bots]);
  const addonCount = useEngine((s) => s.addons.reduce((n, a) => n + (a.removed ? 0 : 1), 0));
  // An add-on's story, opened from either half: back is where it was opened from.
  const [addon, setAddon] = useState<string | null>(null);
  const projectName = useCallback((id: string) => projects.find((p) => p.id === id)?.name ?? "Its project", [projects]);
  const [tab, setTab] = useState<Tab>("all");
  const [project, setProject] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [, redraw] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const scroller = () => root.current?.querySelector(".lc-shelf-scroll") ?? null;
  const { inView, watch } = useInView();
  const now = Date.now();

  useEffect(() => shootApps(items), [items]);
  // A change's word goes once its session is done with it.
  useEffect(() => {
    let left = false;
    for (const [id, c] of changes) {
      const s = threads.find((x) => x.id === c.threadId);
      if (!changeAt(c, s)) changes.delete(id);
      else left = true;
    }
    if (!left) return;
    const t = window.setTimeout(() => redraw((n) => n + 1), 2000);
    return () => clearTimeout(t);
  });
  const sessionOf = (id: string) => threads.find((x) => x.id === changes.get(id)?.threadId);
  const changing = (id: string) => changeAt(changes.get(id), sessionOf(id), now);

  // A project that has nothing left falls back to all of them.
  const listed = useMemo(() => projectsWith(items, projectName), [items, projectName]);
  const pj = project && listed.some((p) => p.id === project) ? project : null;
  const found = useMemo(() => pick(items, { tab, project: pj, q, projectName, botName }), [items, tab, pj, q, projectName, botName]);
  const { plates, rows } = split(found);
  const frames = framed(
    plates.filter((t) => t.kind === "page").map((t) => t.id),
    inView,
  );
  const tools = toolsShown(items);
  const opened = openId ? items.find((t) => t.id === openId) : undefined;

  // Back at the list, at the same scroll as you left it.
  const kept = useRef(0);
  const open = (t: LibraryItem) => {
    kept.current = scroller()?.scrollTop ?? 0;
    setOpenId(t.id);
  };
  const close = () => setOpenId(null);
  useLayoutEffect(() => {
    if (openId) return;
    const s = scroller();
    if (s) s.scrollTop = kept.current;
  }, [openId]);
  // A thing that went while it was open: back to the list.
  useEffect(() => {
    if (openId && !opened && items.length) setOpenId(null);
  }, [openId, opened, items.length]);

  const lead = !sidebar && <ShowSidebar onShow={onSidebar} />;
  const tabsRow: LibraryTabs = { tabs: partTabs(items.length, addonCount), value: part, onPick: (p) => (setQ(""), onPart(p)) };
  if (part === "addons" || addon) return <AddonsPage sidebar={sidebar} onSidebar={onSidebar} onMake={onMake} part={tabsRow} open={addon} onOpen={setAddon} />;
  if (opened)
    return (
      <ShelfPage root={root} className="lc-lib-page">
        <Opened t={opened} lead={lead} projectName={projectName(opened.projectId)} bot={botName(opened.botId)} changing={changing(opened.id)} changeLine={changeWords(changing(opened.id), sessionOf(opened.id))} onBack={close} onOpenSession={onOpenSession} onSent={() => redraw((n) => n + 1)} />
      </ShelfPage>
    );

  const word = (t: LibraryItem) => <Word s={stateOf(t, changing(t.id))} />;
  const label = (t: LibraryItem) => {
    const s = stateOf(t, changing(t.id));
    const by = botName(t.botId);
    return `${t.name}, ${KIND_WORD[t.kind]}${by ? ` by ${by}` : ""}, ${projectName(t.projectId)}, ${whenWords(t.at, now)}${s ? `, ${s.word}` : ""}`;
  };
  const filters = tools && (
    <>
      <ShelfPick label="Which kind" options={TABS} value={tab} onPick={setTab} />
      {listed.length > 1 && <ShelfPick label="Which project" options={[{ id: "", label: "All projects" }, ...listed.map((p) => ({ id: p.id, label: p.name }))]} value={pj ?? ""} onPick={(id) => setProject(id || null)} />}
    </>
  );
  const ideas = ideasShown(items) && !(counting && !items.length);
  const ideaPlates = (
    <Plates label="Things to ask for">
      {IDEAS.map((x) => (
        <Plate key={x.art} name={x.text} sub={x.kind} label={`Ask for it: ${x.text}. Opens a new chat with these words, not sent`} open={() => onAsk(x.text)}>
          <Idea art={x.art} />
        </Plate>
      ))}
    </Plates>
  );
  return (
    <div ref={root} className="lc-lib-page lc-lib-list">
      <Shelf title="Library" lead={lead} search={tools ? { value: q, onChange: setQ, label: "Search the Library" } : undefined}>
        <ShelfTabs label="Library" {...tabsRow} end={filters} />
        {!items.length ? (
          <>
            <p className="lc-shelf-none lc-lib-lead">{counting ? "Looking through your sessions for what your agents made." : NONE_YET}</p>
            {!counting && ideaPlates}
          </>
        ) : !found.length ? (
          <p className="lc-shelf-none">{nothingWords({ q, tab, projectName: pj ? projectName(pj) : undefined })}</p>
        ) : (
          <>
            <Plates label="The newest">
              {plates.map((t) => (
                <Plate key={t.id} name={t.name} sub={<By bot={t.botId} words={plateWords(t, projectName(t.projectId), botName(t.botId), now)} />} word={word(t)} label={label(t)} open={() => open(t)} dim={t.kind === "app" && t.app?.state !== "running" && !t.shot}>
                  <span className="lc-lib-in" ref={watch} data-lib={t.id}>
                    <PlateArt t={t} live={inView.has(t.id)} frame={frames.has(t.id)} />
                  </span>
                </Plate>
              ))}
            </Plates>
            <ShelfRows
              items={rows}
              row={(t) => (
                <ShelfRow
                  key={t.id}
                  name={t.name}
                  sub={<By bot={t.botId} words={rowSub(t, botName(t.botId), now)} />}
                  word={word(t)}
                  facts={[projectName(t.projectId)]}
                  label={label(t)}
                  open={() => open(t)}
                  thumb={
                    <span className="lc-lib-in" ref={watch} data-lib={t.id}>
                      <ThumbArt t={t} live={inView.has(t.id)} />
                    </span>
                  }
                />
              )}
            />
          </>
        )}
        {tab === "all" && !pj && <MyAddons q={q} onOpen={setAddon} onMore={() => tabsRow.onPick("addons")} />}
        {items.length > 0 && ideas && (
          <section className="lc-shelf-sec" aria-label="Try asking for">
            <h2>Try asking for</h2>
            {ideaPlates}
          </section>
        )}
      </Shelf>
    </div>
  );
}

/** The line under a thing's name, with the small face of the bot that made it before its words, which start with its name. */
function By({ bot: id, words }: { bot: string | undefined; words: string }) {
  const bot = useEngine((s) => botById(s.bots, id));
  return (
    <>
      {bot && <BotFace face={bot.face} size={14} />}
      {words}
    </>
  );
}

/** An idea's outline on its plate: a site, a report, a chart, in quiet shapes. */
function Idea({ art }: { art: "site" | "report" | "chart" }) {
  if (art === "report")
    return (
      <span className="lc-lib-gh lc-shelf-rise" data-art="report">
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
      </span>
    );
  if (art === "chart")
    return (
      <span className="lc-lib-gh lc-shelf-float" data-art="chart">
        {[34, 52, 44, 70, 60, 92].map((h) => (
          <i key={h} style={{ height: `${h}%` }} />
        ))}
      </span>
    );
  return (
    <span className="lc-lib-gh lc-shelf-float" data-art="site">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

/* ---------- One thing, opened ---------- */

function Opened({ t, lead, projectName, bot, changing, changeLine, onBack, onOpenSession, onSent }: { t: LibraryItem; lead: ReactNode; projectName: string; /** The name of the bot that made it. */ bot?: string; changing: ChangeAt; changeLine: string; onBack: () => void; onOpenSession: (id: string) => void; onSent: () => void }) {
  const { c, why } = useContent(t, t.kind !== "design");
  // A page that has all it needs in it runs here, as in a chat. One that names files or a library beside it is its picture, and Open runs it.
  const still = useStill(t, c?.kind === "html" && !bringsAll(c.html) ? stillOf(t) : null, true);
  const { el, size } = useSize<HTMLDivElement>();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [asked, setAsked] = useState<LaunchAsk | null>(null);
  const [pressing, setPressing] = useState(false);
  const field = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);

  // Opening it marks it seen, and so does each change to it while it is open.
  useEffect(() => {
    if (t.fresh) void rpc("library.seen", { id: t.id }).catch(() => {});
  }, [t.id, t.at, t.fresh]);
  // Escape goes back to the list, unless something it was pressed in has a use for it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || settingsOver(e.target, document)) return;
      const at = e.target instanceof Element ? e.target : null;
      // In the run ask, Escape puts the ask away and leaves you on Start, where it came from; the thing stays open.
      if (at?.closest(".lc-lib-ask")) {
        e.preventDefault();
        setAsked(null);
        requestAnimationFrame(() => document.querySelector<HTMLElement>('.lc-lib-act[data-act="start"]')?.focus());
        return;
      }
      if (at?.closest("input, textarea, select, [contenteditable='true'], [role='menu'], [role='dialog'], [role='listbox'], dialog")) return;
      if (document.querySelector("dialog[open], .lc-st-side")) return;
      e.preventDefault();
      onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  const start = async (allow?: string) => {
    setPressing(true);
    try {
      const s = await rpc("library.start", { id: t.id, ...(allow ? { allow } : {}) });
      setAsked(s.ask ?? null);
    } catch (e) {
      fail(e);
      // Said from the card, it stays up to try again.
      if (allow) throw e;
    } finally {
      setPressing(false);
    }
  };
  const act = (a: Action) => {
    if (a === "start") return void start();
    if (a === "stop") return void rpc("library.stop", { id: t.id }).catch(fail);
    if (a === "browser") return t.app?.url && bridge.openExternal(t.app.url);
    if (a === "open") return void rpc("library.open", { id: t.id }).catch(fail);
  };
  const send = async () => {
    const words = text.trim();
    if (!words || sending) return;
    setSending(true);
    setError("");
    try {
      const { threadId } = await rpc("library.change", { id: t.id, text: words });
      changes.set(t.id, { threadId, at: Date.now() });
      setText("");
      onSent();
    } catch (e) {
      // The words stay in the box, and the line under it says why.
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };
  const maker = makerOf(t);
  const goneTo = changes.get(t.id)?.threadId;
  const W = size.w;
  const H = size.h;
  // The thing as large as the stage allows, 16 by 10, as it stood on its plate.
  const fit = { width: Math.max(0, Math.min(W - 64, (H - 56) * 1.6)) };
  const src = still.src ?? dataUrl(c);
  const says = stageSays(t.kind, c, why);
  let art: ReactNode = null;
  if (says)
    art = (
      <div className="lc-lib-why" role="status">
        <p>{says}</p>
        {actionsOf(t).includes("open") && (
          <button type="button" className="lc-btn" data-kind="secondary" data-size="sm" onClick={() => act("open")}>
            {ACTION_WORD.open}
            <I.external size={12} />
          </button>
        )}
      </div>
    );
  else if (t.kind === "design")
    art = (
      <Suspense fallback={null}>
        <DesignArt item={t} live big />
      </Suspense>
    );
  else if (t.kind === "document") art = <Paper t={t} c={c} big />;
  else if (W && H)
    art = (
      <span className="lc-lib-big" data-kind={t.kind} data-off={(t.kind === "app" && t.app?.state !== "running") || undefined} style={fit}>
        {t.kind === "page" && !src ? c?.kind === "html" && (still.none || !stillOf(t) || bringsAll(c.html)) ? <SealedPage id={t.id} html={c.html} title={t.name} live /> : <StillPage /> : src ? <img src={src} alt={t.kind === "picture" ? t.name : `${t.name}, as it last looked`} draggable={false} /> : t.kind === "app" ? <QuietWindow name={t.name} /> : null}
      </span>
    );
  return (
    <>
      <header className="lc-top lc-lib-head" data-drag>
        {lead}
        <button type="button" className="lc-ib l-focus" aria-label="Back to the Library" title="Back to the Library (Esc)" onClick={onBack}>
          <I.chevL size={16} />
        </button>
        <b className="lc-lib-name">{t.name}</b>
        <span className="lc-lib-state">{changing ? <Word s={stateOf(t, changing)} /> : headWords(t, projectName, Date.now(), os.here, bot)}</span>
        <span className="lc-grow" data-drag />
        {actionsOf(t).map((a) =>
          a === "design" ? (
            <Suspense key={a} fallback={null}>
              <DesignOpen item={t} className="lc-btn lc-lib-act">
                {ACTION_WORD[a]}
                <I.external size={12} />
              </DesignOpen>
            </Suspense>
          ) : (
            <button key={a} type="button" className="lc-btn lc-lib-act" data-act={a} data-kind="secondary" data-size="sm" disabled={(a === "start" && pressing) || (a === "browser" && !t.app?.url)} onClick={() => act(a)}>
              {ACTION_WORD[a]}
              {(a === "browser" || a === "open") && <I.external size={12} />}
            </button>
          ),
        )}
      </header>
      <div ref={el} className="lc-lib-stage" data-kind={t.kind}>
        {art}
        {asked && (
          <div className="lc-lib-ask">
            <RunAsk asked={{ name: t.name, ask: asked }} onYes={() => start(asked.key)} onNo={() => setAsked(null)} />
          </div>
        )}
      </div>
      <div className="lc-lib-say">
        {changing && (
          <div className="lc-lib-now" role="status">
            <StateMark state={changing === "needs" ? "needs" : "working"} size={14} />
            <span className="lc-grow">{changeLine}</span>
            {goneTo && (
              <button type="button" className="lc-lib-link l-focus" onClick={() => onOpenSession(goneTo)}>
                Open the session
              </button>
            )}
          </div>
        )}
        {error && (
          <p className="lc-lib-err" role="alert">
            {error}
          </p>
        )}
        <SendBox className="lc-lib-box" lines={2} field={field} value={text} onChange={setText} onSend={() => void send()} placeholder="Say what to change" label={`Say what to change in ${t.name}`} disabled={sending} onEscape={() => (text ? field.current?.blur() : onBack())} />
        <p className="lc-lib-from">
          {maker ? (
            <>
              Goes to the session that made it:{" "}
              <button type="button" className="lc-lib-link l-focus" onClick={() => onOpenSession(maker.threadId)}>
                {maker.title}
              </button>
            </>
          ) : (
            goesWords(t, projectName)
          )}
        </p>
      </div>
    </>
  );
}
