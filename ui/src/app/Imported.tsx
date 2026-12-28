/*
  The sessions brought in from other tools, as the last row of the list of sessions: "Imported" and how many, folded. Open, each is a
  row of two lines, its title and its own time, then its folder and the mark of the tool it came from, the newest first: eight, then all
  of them behind Show more. A press opens one: its transcript is read then, and it stays here until you write in it, when it goes to its
  folder at the top of the list. Its menu (the ··· or a right-click) chooses the tools again or takes them all off.
  The list keeps to the parts every list has (SideCards.tsx LineRow, the folder's label), and rows far from the view are drawn light, as
  the list's own long folders are. Styles: folders.css.
*/
import { memo, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { IMPORT_NAMES, type ImportedSession, type ImportSource } from "@contracts";
import { getState, useEngine } from "./engine";
import { isNoProject, pathKey } from "./folder-list.ts";
import { I, ModelMark } from "./icons";
import { fromLine, IMPORT_MARK } from "./import-words.ts";
import { askImport, clearImports, openImported, useImports } from "./imported-store";
import type { Box } from "./menu-place";
import { useEvery } from "./mirror";
import { NO_PROJECT_SAID } from "./no-project.ts";
import { nearRows, type NearRows } from "./near-rows.ts";
import { LineRow, ProjectTile } from "./SideCards";
import { rowAgo } from "./side-folders.ts";
import { listArrows } from "./SideList";
import { ContextMenu, Row } from "./ui";
import { useRowLook } from "./ViewMenu";
import { shows, type RowLook } from "./view-settings.ts";
import "./folders.css";

/** Its id among the folders you opened (lc:sb-open), under a name no project's id takes. */
export const IMPORTED = "@imported";
/** How many show before Show more. */
const FIRST = 8;

/** A row's folder as it is named here: the project of that path, else the folder's own name, and none for a session of no project. */
export type Place = { id?: string; name: string };
/** Finds each path's folder once for the whole list. */
export function usePlaces(): (path: string | undefined) => Place {
  const projects = useEngine((s) => s.projects);
  const platform = useEngine((s) => s.platform);
  return useMemo(() => {
    const by = new Map(projects.filter((p) => !p.kind && !isNoProject(p)).map((p) => [pathKey(p.path, platform), { id: p.id, name: p.name }]));
    // One that is no project yet has a colour from its path, the same wherever it is listed.
    return (path) => (!path ? { name: NO_PROJECT_SAID } : (by.get(pathKey(path, platform)) ?? { id: path, name: path.split(/[\\/]/).filter(Boolean).pop() ?? path }));
  }, [projects, platform]);
}

/** The session open now, if it is one of these: its row is lit, and is there also when it isn't among the first. */
export const importedOpen = (sessions: readonly ImportedSession[], current: string | null) => (current ? sessions.find((x) => x.threadId === current) : undefined);

type Props = {
  now: number;
  current: string | null;
  open: boolean;
  onFold: () => void;
  onOpen: (threadId: string) => void;
  /** All of them, or the first few: kept by the list for as long as the window is open. */
  all: boolean;
  onAll: (all: boolean) => void;
};
export function Imported({ now, current, open, onFold, onOpen, all, onAll }: Props) {
  const { sessions, coming } = useImports();
  const placeOf = usePlaces();
  // They are drawn as the list they are in.
  const look = useRowLook("code");
  const [menu, setMenu] = useState<{ x: number; y: number; under?: Box; row?: Box } | null>(null);
  const box = useRef<HTMLElement>(null);
  const head = useRef<HTMLButtonElement>(null);
  const near = useRef<NearRows | null>(null);
  near.current ??= nearRows();
  const count = coming ?? sessions.length;
  const lit = importedOpen(sessions, current);
  const rows = !open ? [] : all ? sessions : sessions.filter((x, i) => i < FIRST || x === lit);
  // Which rows are near the view, looked at again as the list scrolls or changes. Every row is one height, so the first one's place says every
  // other's: its place in the list, and not on screen, where a row that still glides to its place (glide.ts) stands somewhere else.
  useLayoutEffect(() => {
    const el = box.current;
    const sc = el?.closest<HTMLElement>(".lc-sb-scroll");
    if (!el || !sc || !rows.length) return;
    const look = () => {
      const [a, b] = el.querySelectorAll<HTMLElement>("[data-imported]");
      if (!a) return;
      const step = b ? b.offsetTop - a.offsetTop : a.offsetHeight;
      const at = document.activeElement?.closest<HTMLElement>("[data-imported]")?.dataset.imported;
      near.current!.look(rows.map((x) => x.key), (i) => a.offsetTop + i * step, { top: sc.scrollTop, height: sc.clientHeight }, (k) => k === at);
    };
    look();
    sc.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    return () => {
      sc.removeEventListener("scroll", look);
      window.removeEventListener("resize", look);
    };
  });
  const [busy, setBusy] = useState<string | null>(null);
  const take = useRef<(x: ImportedSession) => void>(() => {});
  take.current = (x) => {
    // Opened before, its session is here already; else its transcript is read first.
    if (x.threadId && getState().threads.some((t) => t.id === x.threadId)) return onOpen(x.threadId);
    setBusy(x.key);
    void openImported(x.key).then((t) => (setBusy(null), t && onOpen(t.id)));
  };
  if (!count) return null;
  const atHead = (under?: HTMLElement) => {
    const r = head.current!.getBoundingClientRect();
    const u = under?.getBoundingClientRect();
    setMenu(u ? { x: u.right, y: u.bottom, under: u, row: r } : { x: r.left + 24, y: r.bottom, row: r });
  };
  return (
    <section ref={box} className="lc-sb-fd lc-sb-im" data-fd={IMPORTED} data-open={open || undefined} aria-label="Imported">
      <div className="lc-sb-fd-h" onContextMenu={(e) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY }))}>
        <button
          ref={head}
          type="button"
          className="lc-sb-fd-b lc-sb-stop l-focus"
          aria-expanded={open}
          aria-label={`Imported, ${count === 1 ? "1 session" : `${count} sessions`}`}
          title={open ? "Fold its sessions" : "Show its sessions"}
          onClick={onFold}
          onKeyDown={(e) => {
            if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) (e.preventDefault(), atHead());
            else listArrows(e);
          }}
        >
          <span className="lc-sb-fd-tile">
            <I.download size={16} />
          </span>
          <span className="lc-sb-fd-n">
            Imported<em>{count}</em>
          </span>
          {open ? <I.chevD size={14} /> : <I.chevR size={14} />}
        </button>
        <span className="lc-sb-fd-acts">
          <button type="button" className="lc-sb-a l-focus" aria-label="Choose tools and more for Imported" title="Choose tools and more" aria-haspopup="menu" aria-expanded={menu !== null} data-open={menu ? true : undefined} onClick={(e) => atHead(e.currentTarget)}>
            <I.more size={16} />
          </button>
        </span>
      </div>
      {rows.length > 0 && (
        // A right-click on one opens the same menu: it is no session of yours yet, with nothing of its own to pin or settle.
        <div className="lc-sb-rows" onContextMenu={(e) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY }))}>
          {rows.map((x) => (
            <ImportedRow key={x.key} x={x} place={placeOf(x.path)} ago={rowAgo(x.at, now)} look={look} current={x === lit} busy={busy === x.key} near={near.current!} take={take} />
          ))}
          {sessions.length > FIRST && (
            <button type="button" className="lc-sb-more lc-sb-stop l-focus" onClick={() => onAll(!all)} onKeyDown={listArrows}>
              {all ? "Show fewer" : "Show more"}
            </button>
          )}
        </div>
      )}
      <ContextMenu at={menu} label="Imported" onClose={() => setMenu(null)}>
        {(close) => (
          <>
            <Row title="Choose tools…" icon={<I.download size={16} />} onPick={() => (close(), askImport())} />
            <Row title="Take them all off" note="Those you carried on stay" icon={<I.close size={16} />} onPick={() => (close(), void clearImports())} />
          </>
        )}
      </ContextMenu>
    </section>
  );
}

const ImportedRow = memo(
  function ImportedRow({ x, place, ago, look, current, busy, near, take }: { x: ImportedSession; place: Place; ago: string; look: RowLook; current: boolean; busy: boolean; near: NearRows; take: { current: (x: ImportedSession) => void } }) {
    const [, redraw] = useReducer((n: number) => n + 1, 0);
    useLayoutEffect(() => near.on(x.key, redraw), [near, x.key]);
    const far = !near.is(x.key);
    const from = IMPORT_NAMES[x.source];
    return (
      <LineRow
        // Not data-row: ⌘1 to ⌘9 and the picks count your own sessions alone.
        data-imported={x.key}
        className="lc-sb-row"
        current={current}
        aria-current={current ? "page" : undefined}
        aria-busy={busy || undefined}
        title={x.title}
        look={look}
        ago={ago}
        sign={<ProjectTile id={place.id} name={place.name} />}
        words={busy ? "Opening" : place.name}
        by={
          <span className="lc-sb-ln-by" role="img" aria-label={`From ${from}`} title={`From ${from}`}>
            <ModelMark kind={IMPORT_MARK[x.source]} size={14} />
          </span>
        }
        far={far}
        pick={{
          role: "button",
          tabIndex: 0,
          className: "lc-sb-pick l-focus",
          // With no line of words its folder is in the tip.
          title: shows(look, "doing") && !look.compact ? x.title : `${x.title}\n${place.name}`,
          onClick: () => take.current(x),
          onKeyDown: (e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            take.current(x);
          },
        }}
      />
    );
  },
  (a, b) => a.x === b.x && a.place.id === b.place.id && a.place.name === b.place.name && a.ago === b.ago && a.look === b.look && a.current === b.current && a.busy === b.busy,
);

/** Over the message box of one opened from Imported and not carried on yet: whose it was, when it last moved, and what writing in it does. */
export function FromRow({ source, at }: { source: ImportSource; /** Its own last activity. */ at: number }) {
  const now = useEvery(60_000);
  return (
    <div className="lc-trow lc-im-from" role="note">
      <ModelMark kind={IMPORT_MARK[source]} size={16} />
      <span className="lc-trow-t">{fromLine(source, at, now)}</span>
    </div>
  );
}
