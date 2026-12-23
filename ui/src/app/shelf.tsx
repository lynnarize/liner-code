/*
  The parts the Library's two halves are made of, what agents made and your add-ons (the mockups of 2026-12-15 and 12-21): one
  large title with the page's search at its right, the two halves as plain text tabs with only the open one filled and the menus
  that narrow the list at the row's end, up to three things standing on quiet plates, and the rest as open rows on hairlines, with
  no box round the list. Both halves use these, so they read as one place.
  Styles: shelf.css (class prefix lc-shelf-).
*/
import { useLayoutEffect, useState, type ReactNode, type Ref } from "react";
import { I } from "./icons";
import { TabPill } from "./TabPill";
import { Pop, Row, Unfold } from "./ui";
import "./shelf.css";

/** How many things stand on plates, and how many rows follow before the rest fold behind "Show N older". */
export const PLATES = 3;
export const ROWS = 4;
/** The first rows of a list, and how many more there are. One left over is shown rather than folded: a button would take its room. */
export function folded<T>(rows: T[], all: boolean, keep = ROWS): { rows: T[]; more: number } {
  return all || rows.length <= keep + 1 ? { rows, more: 0 } : { rows: rows.slice(0, keep), more: rows.length - keep };
}

/** How many of the Library's pages are drawn now: two for the moment one takes another's place. */
let up = 0;
/**
  The page's frame, for the Library's two halves, a thing opened in it and an add-on's story. Coming to the Library it enters as any page;
  from one of its own pages to another it is simply there (data-still), or each tab and each way back played the page's entrance again.
*/
export function ShelfPage({ className, root, children }: { className: string; root?: Ref<HTMLDivElement>; children: ReactNode }) {
  const [still] = useState(() => up > 0);
  useLayoutEffect(() => {
    up++;
    return () => void up--;
  }, []);
  return (
    <div ref={root} className={`lc-apppage ${className}`} data-still={still || undefined}>
      {children}
    </div>
  );
}

/**
  The page: the empty top row, which moves the window and holds Show the sidebar while it is hidden (`lead`), then the one
  scroller with its column. `end`: the page's own controls, after the search.
*/
export function Shelf({ title, lead, end, search, children }: { title: string; lead?: ReactNode; end?: ReactNode; search?: { value: string; onChange: (v: string) => void; label: string }; children: ReactNode }) {
  return (
    <ShelfPage className="lc-shelf">
      <header className="lc-top lc-shelf-top" data-drag>
        {lead}
        <span className="lc-grow" data-drag />
      </header>
      <div className="lc-shelf-scroll">
        <div className="lc-shelf-col">
          <div className="lc-shelf-head">
            <h1>{title}</h1>
            <span className="lc-grow" />
            {search && (
              <label className="lc-shelf-find">
                <I.search size={16} />
                <input
                  type="text"
                  placeholder="Search"
                  aria-label={search.label}
                  spellCheck={false}
                  value={search.value}
                  onChange={(e) => search.onChange(e.target.value)}
                  onKeyDown={(e) => {
                    // Escape clears the words first; with none it goes on to whatever else Escape does here.
                    if (e.key !== "Escape" || !search.value) return;
                    e.preventDefault();
                    e.stopPropagation();
                    search.onChange("");
                  }}
                />
                {search.value && (
                  <button type="button" className="lc-shelf-clear l-focus" aria-label="Clear the search" onClick={() => search.onChange("")}>
                    <I.close size={16} />
                  </button>
                )}
              </label>
            )}
            {end}
          </div>
          {children}
        </div>
      </div>
    </ShelfPage>
  );
}

/** The tabs: plain words, only the picked one on a soft pill. `end` sits at the row's right, for a filter of another sort. */
export function ShelfTabs<T extends string>({ label, tabs, value, onPick, end }: { label: string; tabs: { id: T; label: string }[]; value: T; onPick: (id: T) => void; end?: ReactNode }) {
  return (
    <div className="lc-shelf-tabs">
      <div className="lc-shelf-tabset lc-tabpills" role="group" aria-label={label}>
        <TabPill name={label} value={value} />
        {tabs.map((t) => (
          <button key={t.id} type="button" className="lc-shelf-tab l-focus" aria-pressed={t.id === value} onClick={() => onPick(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <span className="lc-grow" />
      {end}
    </div>
  );
}

/** A menu at the tabs' end that narrows the list to one of its options, the first of which is all of them: its name is what is picked. */
export function ShelfPick<T extends string>({ label, options, value, onPick }: { label: string; options: { id: T; label: string }[]; value: T; onPick: (id: T) => void }) {
  return (
    <Pop
      label={label}
      menu
      align="end"
      width={208}
      triggerClass="lc-shelf-tab lc-shelf-pick l-focus"
      trigger={
        <>
          <span>{(options.find((o) => o.id === value) ?? options[0]).label}</span>
          <I.chevD size={12} />
        </>
      }
    >
      {(close) => (
        <div className="lc-sb-menu lc-sl-menu">
          {options.map((o) => (
            <Row key={o.id} title={o.label} keepIcon on={o.id === value} onPick={() => (close(), onPick(o.id))} />
          ))}
        </div>
      )}
    </Pop>
  );
}

/** The plates' grid, three across and fewer in a narrow paper. */
export const Plates = ({ children, label }: { children: ReactNode; label?: string }) => (
  <div className="lc-shelf-plates" role={label ? "group" : undefined} aria-label={label}>
    {children}
  </div>
);

/**
  One thing on its plate. `children` is the thing itself, standing on the plate. `word` is its one state, a plain coloured
  word after its name ("Running", "New"), never a badge. `act` (a switch) sits at the name's right, outside the press.
*/
export function Plate({ name, sub, word, act, open, label, dim, children }: { name: string; sub: ReactNode; word?: ReactNode; act?: ReactNode; open: () => void; label?: string; dim?: boolean; children: ReactNode }) {
  return (
    <article className="lc-shelf-plate" data-dim={dim || undefined}>
      <button type="button" className="lc-shelf-press l-focus" aria-label={label} onClick={open}>
        <span className="lc-shelf-stage" aria-hidden>
          {children}
        </span>
        <span className="lc-shelf-nm">
          <b>{name}</b>
          {word}
        </span>
        <span className="lc-shelf-sub">{sub}</span>
      </button>
      {act && <span className="lc-shelf-act">{act}</span>}
    </article>
  );
}

/** The rows on hairlines, folded after a few so the page never runs on by itself. */
export function ShelfRows<T>({ items, row, noun = "older", keep }: { items: T[]; row: (x: T) => ReactNode; noun?: string; keep?: number }) {
  const [all, setAll] = useState(false);
  const { rows, more } = folded(items, false, keep);
  if (!items.length) return null;
  return (
    <>
      <div className="lc-shelf-rows">
        {rows.map(row)}
        <Unfold open={all && more > 0}>{items.slice(rows.length).map(row)}</Unfold>
      </div>
      {more > 0 && !all && (
        <button type="button" className="lc-shelf-more l-focus" onClick={() => setAll(true)}>
          Show {more} {noun}
          <I.chevD size={12} />
        </button>
      )}
    </>
  );
}

/** One row: its small picture, its name over what it is, two facts in columns, and an act of its own (a switch) at the end. */
export function ShelfRow({ name, sub, word, facts = [], act, open, label, thumb, dim }: { name: string; sub: ReactNode; word?: ReactNode; facts?: ReactNode[]; act?: ReactNode; open: () => void; label?: string; thumb: ReactNode; dim?: boolean }) {
  return (
    <div className="lc-shelf-row" data-dim={dim || undefined} data-act={act ? true : undefined}>
      <button type="button" className="lc-shelf-rowpress l-focus" aria-label={label} onClick={open}>
        <span className="lc-shelf-thumb" aria-hidden>
          {thumb}
        </span>
        <span className="lc-shelf-words">
          <span className="lc-shelf-nm">
            <b>{name}</b>
            {word}
          </span>
          <span className="lc-shelf-sub">{sub}</span>
        </span>
        {facts.map((f, i) => (
          <span key={i} className="lc-shelf-fact">
            {f}
          </span>
        ))}
      </button>
      {act && <span className="lc-shelf-rowact">{act}</span>}
    </div>
  );
}
