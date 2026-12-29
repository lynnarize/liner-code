/*
  A design in the Library, drawn with Liner Design's own cover (design/Drawer.tsx: useCover, useCodePage, Framed): loaded
  only when the Library shows a design, so the Library never brings the Design face with it. Phones stand side by side and
  rise from the plate's bottom edge; anything wide floats in the middle as Liner Design's cards place it (coverPlaces).
*/
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { CodeDesignInfo, DesignFileInfo, LibraryItem, Project } from "@contracts";
import { I } from "./icons";
import { Framed, openEntry, useCodePage, useCover, useDesigns, type Entry, type Page } from "./design/Drawer";
import { coverPlaces } from "./design/Library";
import { useStill } from "./library-still";

/** The design file or the Code session's page an item stands for, in Liner Design's list. */
function useEntry(t: LibraryItem): Entry | undefined {
  const { entries } = useDesigns();
  const d = t.design;
  if (!d) return undefined;
  if ("file" in d) return entries.find((e) => !e.code && e.project.id === t.projectId && e.f.id === d.file);
  return entries.find((e) => e.code?.threadId === d.threadId && e.code.design === d.id);
}

const NO_FILE: DesignFileInfo = { id: "", title: "", frames: 0, updated: 0 };
const NO_CODE = { threadId: "", design: "", title: "", updated: 0, size: "desktop" } as unknown as CodeDesignInfo;
const NO_PROJECT = { path: "" } as Project;

/** The box it stands in, measured: the plate's stage, a row's thumb or the opened stage. */
function useBox() {
  const el = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const at = el.current;
    if (!at) return;
    const look = () => setBox({ w: at.clientWidth, h: at.clientHeight });
    look();
    const ro = new ResizeObserver(look);
    ro.observe(at);
    return () => ro.disconnect();
  }, []);
  return { el, box };
}

/** One frame of it: its page with nothing running, or, for a page that draws itself by script, the still picture of it once there is one. */
function Shown({ item, page, live, width, height }: { item: LibraryItem; page: NonNullable<Page>; live: boolean; width: number; height?: number }) {
  const { src } = useStill(item, page.runs ? { kind: "design", part: page.id, url: page.runs, w: page.w, h: page.h } : null, live);
  if (src) return <img className="lc-lib-dzshot" src={src} alt="" decoding="async" draggable={false} />;
  return <Framed page={page} width={width} height={height} />;
}

/** A design's cover. `live`: in view, so its frames are read and drawn. `big`: the opened thing, fitted whole into its stage. */
export function DesignArt({ item, live, big }: { item: LibraryItem; live: boolean; big?: boolean }) {
  const e = useEntry(item);
  const { el, box } = useBox();
  const cover = useCover(e?.project.path ?? NO_PROJECT.path, e?.f ?? NO_FILE, live && Boolean(e) && !e?.code);
  const code = useCodePage(e?.code ?? NO_CODE, live && Boolean(e?.code));
  const pages = e?.code ? (code ? [code] : []) : (cover?.pages ?? []);
  const shots = !e?.code && e && !e.f.frames && cover ? (e.f.shots ?? []) : [];
  const phones = pages.length > 0 && pages.every((p) => p.w < p.h);
  const { w: W, h: H } = box;
  let body = null;
  if (W && live && phones) {
    // Side by side: on a plate rising from its edge and cut there, opened as tall as the stage allows.
    const gap = big ? 32 : W * 0.04;
    const most = big ? H - 56 : Infinity;
    const pw = Math.min(big ? Infinity : W * 0.27, ...pages.map((p) => (most * p.w) / p.h), (W * 0.9 - gap * (pages.length - 1)) / pages.length);
    body = (
      <span className="lc-lib-phones" data-big={big || undefined} style={{ gap, paddingTop: big ? 0 : W * 0.15 }}>
        {pages.map((p, i) => (
          <span key={i} className="lc-lib-phone" style={{ width: pw, height: (pw * p.h) / p.w, marginTop: !big && i === 1 ? W * 0.06 : 0 }}>
            <Shown item={item} page={p} live={live} width={pw} />
          </span>
        ))}
      </span>
    );
  } else if (W && live && (pages.length || shots.length)) {
    // One wide frame, or a wide one with a phone over its corner: a window in the middle, as Liner Design's cards are.
    const fw = big ? Math.min(W - 64, (H - 56) * 1.6) : W * 0.78;
    const at = coverPlaces(pages, fw);
    const base = cover?.base.replace(/\/?$/, "/") ?? "";
    body = (
      <span className="lc-shelf-float lc-lib-dzf" data-big={big || undefined} style={{ width: fw }}>
        {shots.length ? <img src={base + shots[0]} alt="" decoding="async" draggable={false} /> : null}
        {pages.map((p, i) =>
          at[i] ? (
            <span key={i} className="lc-lib-dzframe" style={{ left: at[i].x, top: at[i].y, width: at[i].w, height: at[i].h }}>
              <Shown item={item} page={p} live={live} width={at[i].w} height={at[i].h} />
            </span>
          ) : null,
        )}
      </span>
    );
  } else if (W && live && cover && !pages.length) body = <I.design size={big ? 24 : 18} />;
  return (
    <span ref={el} className="lc-lib-dz" aria-hidden>
      {body}
    </span>
  );
}

/** Open in Liner Design, by the lists' own opener: the design in its tab, or a Code session's page brought in. */
export function DesignOpen({ item, className, children }: { item: LibraryItem; className: string; children: ReactNode }) {
  const e = useEntry(item);
  return (
    <button type="button" className={className} data-kind="secondary" data-size="sm" disabled={!e} title={e ? undefined : "Looking for it in Liner Design"} onClick={() => e && openEntry(e)}>
      {children}
    </button>
  );
}
