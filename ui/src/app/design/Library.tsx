/*
  The Library's list, "Your designs" (boards Library and LibraryAll of 2026-12-13): under the box on the Design face's first
  page (DesignHome.tsx), every design as a card, four across in a 912 column, or as the sidebar's two-line rows. Its heading
  row holds at the top of the page once it is scrolled to: the name, the filters (All, In a project, On their own, Pictures,
  and Settled while there are settled designs), and at the right the search, the sort and cards-or-rows.

  A card is a cover (16:10) of the design's first frames on the well colour, one wide frame, a wide one and a phone, or up
  to three phones (Drawer.tsx coverFrames); a design of pictures only shows up to four of its pictures. Under it the name
  with the model's mark, and one line of facts with where it lives. A design at work has a small "Drawing" tag on its cover.
  A press opens it; its ··· and right-click open the sidebar row's menu (Drawer.tsx useDesignMenu).

  Covers cost what the sidebar's pictures do (Drawer.tsx head note): only cards in view hold their pages, MAX_COVERS at
  most, the pages read a few at a time and kept by when the design last changed; a cover runs no script and stands still.
  Styles: library.css (class prefix ld-lib-).
*/
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { CodeDesignInfo, DesignFileInfo } from "@contracts";
import { DESIGNS_FOLDER } from "@contracts";
import { useTabs } from "../face";
import { useGlide } from "../glide";
import { I, N } from "../icons";
import { plural } from "../model";
import * as os from "../os";
import { SideMark, useWindowFocused } from "../SideList";
import { worksNow } from "../session-state";
import { Pop, Row } from "../ui";
import { bySort, DesignRow, factsOf, Framed, isSort, MAX_COVERS, openEntry, OWN, RenameField, useBuild, useCodePage, useCover, useDesignMenu, useDesigns, whereOf, WhoMark, type Cover, type Entry, type Sort } from "./Drawer";
import { useKept } from "./Tabs";
import "./library.css";

type Filter = "all" | "project" | "own" | "pictures" | "settled";
type Look = "cards" | "rows";
const isLook = (v: unknown): v is Look => v === "cards" || v === "rows";

/** Which designs a filter keeps: settled ones only under Settled, which shows while there are some. */
const keeps: Record<Filter, (e: Entry) => boolean> = {
  all: (e) => !e.settled,
  project: (e) => !e.settled && e.folder !== OWN,
  own: (e) => !e.settled && e.folder === OWN,
  pictures: (e) => !e.settled && (e.f.pictures ?? 0) > 0,
  settled: (e) => e.settled,
};

/** Which cards or rows are in the page's view, by its own scroll: only those read a cover or build facts. */
function useInView(root: RefObject<HTMLElement | null>) {
  const [inView, setInView] = useState<ReadonlySet<string>>(() => new Set());
  const io = useRef<IntersectionObserver | null>(null);
  const els = useRef(new Set<HTMLElement>());
  useEffect(() => {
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
      { root: root.current, rootMargin: "120px 0px" },
    );
    io.current = ob;
    for (const el of els.current) ob.observe(el);
    return () => ((io.current = null), ob.disconnect());
  }, []);
  // A card's ref: watched while it is on the page; gone, it is out of view.
  const watch = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const k = el.dataset.dr ?? "";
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

/**
  Where a cover's frames stand in a box `W` wide (16:10): one wide frame in the middle; a wide one at the left with a phone
  over its lower right; or up to three phones side by side. Each is cut at the box's height, its page fitted to its width.
*/
export function coverPlaces(frames: { w: number; h: number }[], W: number) {
  const H = W / 1.6;
  const fit = (w: number, f: { w: number; h: number }, most: number) => ({ w, h: Math.min(w * (f.h / f.w), most) });
  const [a, b] = frames;
  if (!a || !W) return [];
  if (b && a.w >= a.h && b.w < b.h) {
    const d = fit(W * 0.72, a, H * 0.78);
    const p = fit(W * 0.2, b, H * 0.76);
    return [
      { x: W * 0.07, y: H * 0.11, ...d },
      { x: W * 0.93 - p.w, y: H * 0.92 - p.h, ...p },
    ];
  }
  if (a.w < a.h) {
    const n = frames.length;
    const gap = W * 0.035;
    const w = Math.min(W * 0.24, (W * 0.86 - gap * (n - 1)) / n);
    const left = (W - (w * n + gap * (n - 1))) / 2;
    return frames.map((f, i) => ({ x: left + i * (w + gap), y: H * 0.09, ...fit(w, f, H * 0.82) }));
  }
  const one = fit(W * 0.8, a, H * 0.82);
  return [{ x: (W - one.w) / 2, y: H * 0.09, ...one }];
}

/** The cover's width, measured, for where its frames stand and how much each page is made smaller. */
function useWidth() {
  const el = useRef<HTMLSpanElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const box = el.current;
    if (!box) return;
    const look = () => setW(box.clientWidth);
    look();
    const ro = new ResizeObserver(look);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);
  return { el, w };
}

/** A cover of frames, or of pictures for a design of pictures only; the pen while nothing is drawn yet. */
function FramesCover({ cover, live, empty }: { cover?: Cover; live: boolean; empty: boolean }) {
  const { el, w } = useWidth();
  const pages = live && cover ? cover.pages : [];
  const at = coverPlaces(pages, w);
  return (
    <span ref={el} className="ld-lib-frames" data-empty={(empty && !pages.length) || undefined} aria-hidden>
      {empty && !pages.length && <I.design size={18} />}
      {pages.map((p, i) => (
        <span key={i} className="ld-lib-frame" style={{ left: at[i]?.x ?? 0, top: at[i]?.y ?? 0, width: at[i]?.w ?? 0, height: at[i]?.h ?? 0 }}>
          {at[i] && <Framed page={p} width={at[i].w} height={at[i].h} />}
        </span>
      ))}
    </span>
  );
}
function PicturesCover({ cover, f, live }: { cover?: Cover; f: DesignFileInfo; live: boolean }) {
  const shots = live && cover ? (f.shots ?? []) : [];
  const base = cover?.base.replace(/\/?$/, "/") ?? "";
  return (
    <span className="ld-lib-shots" data-n={Math.min(shots.length, 4) || undefined} aria-hidden>
      {shots.map((s) => (
        <img key={s} src={base + s} alt="" loading="lazy" decoding="async" draggable={false} />
      ))}
    </span>
  );
}
function CodeCover({ c, live }: { c: CodeDesignInfo; live: boolean }) {
  const page = useCodePage(c, live);
  return <FramesCover cover={page ? { base: "", pages: [page] } : undefined} live={live} empty={false} />;
}

/** A design as a card: its cover, its name with the model's mark, one line of facts and where it lives. */
function Card({ e, live, menu, watch }: { e: Entry; live: boolean; menu: ReturnType<typeof useDesignMenu>; watch: (el: HTMLDivElement | null) => void }) {
  const { project, f, k, s, code } = e;
  const build = useBuild(project.path, f, live && e.folder !== OWN && !code);
  const onlyPictures = !f.frames && (f.pictures ?? 0) > 0;
  const cover = useCover(project.path, f, live && !code);
  const busy = s ? worksNow(s) : false;
  const renaming = menu.renaming === k;
  const open = () => !renaming && openEntry(e);
  return (
    <div className="ld-lib-card" ref={watch} data-dr={k} onContextMenu={code ? undefined : (ev) => (ev.preventDefault(), menu.menuAt(project, f, ev.clientX, ev.clientY))}>
      <div role="button" tabIndex={0} className="ld-lib-pick l-focus" title={code ? `${f.title}, drawn in a Code session: open it here` : f.title} onClick={open} onDoubleClick={() => !code && menu.setRenaming(k)} onKeyDown={(ev) => ev.target === ev.currentTarget && (ev.key === "F2" && !code ? (ev.preventDefault(), menu.setRenaming(k)) : (ev.key === "Enter" || ev.key === " ") && (ev.preventDefault(), open()))}>
        <span className="ld-lib-cover">
          {code ? <CodeCover c={code} live={live} /> : onlyPictures ? <PicturesCover cover={cover} f={f} live={live} /> : <FramesCover cover={cover} live={live} empty={!f.unreadable && (!f.thumb || (cover !== undefined && !cover.pages.length))} />}
          {/* At work: a small tag on the cover. Its mark holds still: the sidebar's row is the one that moves. */}
          {busy && (
            <span className="ld-lib-tag">
              <SideMark state="working" size={12} still />
              Drawing
            </span>
          )}
        </span>
        <span className="ld-lib-nm">
          <span className="ld-lib-t">{renaming ? <RenameField title={f.title} onDone={(t) => void menu.rename(project, f, t)} /> : f.title}</span>
          <WhoMark s={s} />
        </span>
        <span className="ld-lib-ft">{code ? `From Code · ${project.name}` : `${factsOf(e, build)} · ${whereOf(e)}`}</span>
      </div>
      {!code && !renaming && (
        <button type="button" className="lc-sb-a ld-lib-more l-focus" aria-label={`Open, rename, show in ${os.fileManager} and more for ${f.title}`} title={`Open, rename, show in ${os.fileManager} and more`} aria-haspopup="menu" aria-expanded={menu.openKey === k} data-open={menu.openKey === k || undefined} onClick={(ev) => menu.fromButton(project, f, ev, ".ld-lib-card")}>
          <I.more size={16} />
        </button>
      )}
    </div>
  );
}

/**
  Your designs, under the box. `root`: the page's scroller, for what is in view. `head`: the section's element, for the page
  to scroll to (Library and All N designs open it there).
*/
export function YourDesigns({ root, head }: { root: RefObject<HTMLDivElement | null>; head: RefObject<HTMLElement | null> }) {
  const { list, entries, sessions } = useDesigns();
  const { at } = useTabs();
  const focused = useWindowFocused();
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useKept<Sort>("ld:lib-sort", "changed", isSort);
  const [look, setLook] = useKept<Look>("ld:lib-look", "cards", isLook);
  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  const menu = useDesignMenu(sessions);
  const { inView, watch } = useInView(root);
  const now = Date.now();

  const settled = entries.filter((e) => e.settled).length;
  // Settled gone (its last design brought back): the list shows All again.
  useEffect(() => void (filter === "settled" && !settled && setFilter("all")), [settled, filter]);
  const count = (fl: Filter) => entries.filter(keeps[fl]).length;
  const items = entries.filter((e) => keeps[filter](e) && (!q || e.f.title.toLowerCase().includes(q.toLowerCase()))).sort(bySort(sort));
  // The cards in view hold their covers, in the list's order, MAX_COVERS at most.
  const live = new Set(items.filter((e) => inView.has(e.k)).slice(0, MAX_COVERS).map((e) => e.k));
  // One settled, deleted, brought back or made: the rest glide to their new places. Another filter, order or look is another list, there at once.
  const grid = useRef<HTMLDivElement>(null);
  useGlide(
    () => grid.current,
    () => ({ pick: ":scope > [data-dr]", key: (el) => el.dataset.dr, view: [filter, sort, look, q].join("|"), scroller: root.current, went: {} }),
    [items.map((e) => e.k).join("|"), filter, sort, look, q],
  );
  if (list === null || !entries.length) return null;

  const designs = entries.filter((e) => !e.code);
  const own = designs.filter((e) => e.folder === OWN).length;
  const chips: { id: Filter; label: string; n?: number }[] = [
    { id: "all", label: "All", n: count("all") },
    { id: "project", label: "In a project" },
    { id: "own", label: "On their own" },
    { id: "pictures", label: "Pictures" },
    ...(settled ? [{ id: "settled" as const, label: "Settled", n: settled }] : []),
  ];
  return (
    <section ref={head} className="ld-lib-all" aria-label="Your designs">
      <div className="ld-lib-h">
        <h2>Your designs</h2>
        <div className="ld-lib-chips" role="radiogroup" aria-label="Which designs">
          {chips.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={filter === c.id} className="ld-lib-chip l-focus" data-on={filter === c.id || undefined} onClick={() => setFilter(c.id)}>
              {c.label}
              {c.n !== undefined && <span>{c.n}</span>}
            </button>
          ))}
        </div>
        <span className="lc-grow" />
        {searching && (
          <input className="ld-lib-q" value={q} autoFocus placeholder="Find a design" aria-label="Find a design by its name" onChange={(ev) => setQ(ev.target.value)} onKeyDown={(ev) => ev.key === "Escape" && (ev.preventDefault(), setQ(""), setSearching(false))} onBlur={(ev) => !ev.target.value.trim() && setSearching(false)} />
        )}
        {/* The focus stays in the field as it is pressed: else the field's blur shut an empty search first, and the press opened it again. */}
        <button type="button" className="lc-ib l-focus" aria-label="Find a design" title="Find a design by its name" aria-pressed={searching} onMouseDown={(ev) => ev.preventDefault()} onClick={() => (setSearching(!searching), setQ(""))}>
          <N.search size={16} />
        </button>
        <Pop label="Sort the designs" menu align="end" width={200} triggerClass="lc-ib" triggerAttrs={{ title: "Sort" }} trigger={<I.sort size={16} />}>
          {(close) => (
            <div className="lc-sb-menu lc-sl-menu">
              <Row title="Last changed" keepIcon on={sort === "changed"} onPick={() => (close(), setSort("changed"))} />
              <Row title="Name" keepIcon on={sort === "name"} onPick={() => (close(), setSort("name"))} />
            </div>
          )}
        </Pop>
        <button type="button" className="lc-ib l-focus" aria-label={look === "cards" ? "Show as rows" : "Show as cards"} title={look === "cards" ? "Show as rows" : "Show as cards"} onClick={() => setLook(look === "cards" ? "rows" : "cards")}>
          {look === "cards" ? <I.list size={16} /> : <N.tiles size={16} />}
        </button>
      </div>
      {!items.length ? (
        <p className="ld-lib-none">{q ? "No design has that in its name." : filter === "pictures" ? "No design has pictures yet." : filter === "project" ? "No design is in a project yet." : filter === "own" ? "Every design is in a project." : "Nothing here."}</p>
      ) : look === "cards" ? (
        <div ref={grid} className="ld-lib-cards">
          {items.map((e) => (
            <Card key={e.k} e={e} live={live.has(e.k)} menu={menu} watch={watch} />
          ))}
        </div>
      ) : (
        <div ref={grid} className="ld-lib-rows">
          {items.map((e) => (
            <div key={e.k} ref={watch} data-dr={e.k}>
              <DesignRow e={e} current={e.k === at} live={live.has(e.k)} inView={inView.has(e.k)} looking={focused && e.k === at} menu={menu} now={now} />
            </div>
          ))}
        </div>
      )}
      <p className="ld-lib-end">
        {plural(designs.length, "design")} · {own === designs.length ? `saved in ~/${DESIGNS_FOLDER}` : own ? `${own} in ~/${DESIGNS_FOLDER}, the rest in their projects` : "saved in their projects"}
      </p>
      {menu.node}
    </section>
  );
}
