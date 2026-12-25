/*
  What every page in Settings is made of: a group (its name in bold over a card) and in it rows of a name, one short grey line and one control
  at the right. A press anywhere on a row works its control. A switch or a choice that differs from its default has an arrow beside its name
  that puts it back. A picture stands in its group's own card, only where it is the control. The look is in settings.css (.lc-st-*).
  A line is one line, about eight words. What must be said in more (something that opens a door, something that will be deleted) goes in
  the row's second state or in the step that asks.
  While a search is on, Settings draws every page at once inside SearchIn: groups and pictures step aside, and only the rows that fit are drawn, each
  the live one, usable where it stands, with where it lives as its line. So a row needs nothing done to be found, but the words people would
  type that it doesn't say (`words`).
*/
import { createContext, isValidElement, useContext, useId, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import type { Restored, Settings } from "@contracts";
import { I } from "../icons";
import { Select, type SelectOption } from "../Select";
import { NamedSwitch, takeFocus } from "../ui";
import { useSetting } from "./defaults";
import { PLACES, type SettingsPage } from "./places";
import { named } from "./enter-search.ts";
import { tieLine } from "./tie-line.ts";

/** A search under way: what was typed, what fits it, the place whose page is being drawn for it, and the way to a group of it. None while no search is on. */
export type Searching = { typed?: string; fits: (words: string) => boolean; page: SettingsPage; place: string; open: (at: string) => void };
export const SearchIn = createContext<Searching | null>(null);
/** The group a row is in, by its name and its `at`, for a search. */
const GroupIn = createContext<{ title: string; at?: string }>({ title: "" });

/** The words in what a row was given to show, for a search: what is written there, in the language it is written in. */
export function wordsOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(wordsOf).join(" ");
  if (isValidElement<{ children?: ReactNode }>(node)) return wordsOf(node.props.children);
  return "";
}

/** The name a page inside a place gives itself, shown in the bar after the place's own (Settings.tsx). A page places.ts names needs none. */
export const NameInside = createContext<(name: string) => void>(() => {});
export function useInsideName(name: string) {
  const say = useContext(NameInside);
  useLayoutEffect(() => (say(name), () => say("")), [name]);
}

/** The page inside this place that is open (its `at` in places.ts, or a tool's or a project's id), the way into one and back, and the heading such a page may draw itself. */
export const InsidePage = createContext<{ open: string | null; onOpen: (id: string | null) => void; heading?: RefObject<HTMLHeadingElement | null> }>({ open: null, onOpen: () => {} });
export const useInsidePage = () => useContext(InsidePage);

/**
  A group: its name in bold, and its rows on a card. `anchor` is its `at` in places.ts, which the list at the left, an old link and a search go
  to. `end` sits at the right of the name; `aside` is quiet words there; `note` is one quiet line under the name, for what holds for the whole
  group. `flush` drops the card's side padding, for a list that draws its own; `bare` drops the card, for cards of their own.
*/
export function Section({ title, tag, note, aside, end, anchor, flush, bare, children }: { title?: string; tag?: ReactNode; note?: ReactNode; aside?: ReactNode; end?: ReactNode; anchor?: string; flush?: boolean; bare?: boolean; children: ReactNode }) {
  const search = useContext(SearchIn);
  const over = useContext(GroupIn);
  if (search) {
    const part = anchor && PLACES.find((p) => p.id === search.page)?.parts.find((p) => p.at === anchor);
    return (
      <GroupIn value={title || anchor ? { title: title ?? over.title, at: anchor ?? over.at } : over}>
        <div className="lc-st-hitgroup">
          {children}
          {/* Found by the group's own words and by no row in it: the way to the group. The style sheet draws it only when no row beside it fits. */}
          {part && search.fits(`${part.label} ${part.words}`) && <OpenRow go title={part.label} onOpen={() => search.open(part.at)} />}
        </div>
      </GroupIn>
    );
  }
  return (
    <section className="lc-st-group" data-anchor={anchor}>
      {title && (
        <header>
          <span>
            <h2 data-title={title}>
              {title}
              {tag}
            </h2>
            {note && <p>{note}</p>}
          </span>
          {aside && <span className="lc-st-aside">{aside}</span>}
          {end}
        </header>
      )}
      {bare ? (
        children
      ) : (
        <div className="lc-st-card" data-flush={flush || undefined}>
          {children}
        </div>
      )}
    </section>
  );
}

/** What a press on a row works: its switch, its boxed choice, or the button that says it stands for the row (`data-row`). Not a small button, which has to be meant. */
const WORKS = '[role="switch"]:not(:disabled), .lc-sel:not(:disabled), .lc-mpop:not(:disabled), [data-row]:not(:disabled)';
/** What answers a press by itself wherever it stands. */
const ITSELF = "a, button, input, textarea, select, label, summary, [role='switch'], [role='radio'], [contenteditable], [role='slider']";

export type RowProps = {
  title: ReactNode;
  /** One short line on what it is. */ note?: ReactNode;
  /** An icon or a mark before the words, 18. */ lead?: ReactNode;
  /** The control goes under the words: a field or a list too wide to stand beside them. */ below?: boolean;
  /** It doesn't apply now. */ off?: boolean;
  /** More words a search finds it by. */ words?: string;
  /** Puts it back to its default; given only while it differs. */ back?: () => void;
  children?: ReactNode;
};
/** One setting: its name, its one line, and its control at the right. */
export function Row({ title, note, lead, below, off, words, back, go, children }: RowProps & { /** A search's way to a group, drawn when no row of it fits. */ go?: boolean }) {
  const search = useContext(SearchIn);
  const group = useContext(GroupIn);
  // Whether its list was open as the press came down: that press shuts it, and the click after it mustn't open it again.
  const [was, setWas] = useState(false);
  // The line is read out with the control it is about, on every page: a switch says "Dock count, on" and then what it counts.
  const said = useId();
  const box = useRef<HTMLDivElement>(null);
  const line = search ? (go || !group.title ? search.place : `${search.place}, ${group.title}`) : note;
  useLayoutEffect(() => tieLine(box.current, said, Boolean(line)));
  if (search && !go && !search.fits([wordsOf(title), wordsOf(note), words ?? "", group.title, search.place].join(" "))) return null;
  const down = (e: PointerEvent<HTMLDivElement>) => setWas(e.currentTarget.querySelector(WORKS)?.getAttribute("aria-expanded") === "true");
  const press = (e: MouseEvent<HTMLDivElement>) => {
    const on = e.target as HTMLElement;
    if (below || was || e.defaultPrevented || on.closest(ITSELF) || !e.currentTarget.contains(on) || String(getSelection() ?? "")) return;
    const works = e.currentTarget.querySelector<HTMLElement>(WORKS);
    if (works) (works.focus({ preventScroll: true }), works.click());
  };
  return (
    <div ref={box} className="lc-st-row" data-below={below || undefined} data-off={off || undefined} data-go={go || undefined} data-place={search?.page} data-at={search ? group.at : undefined} data-named={search?.typed ? named(wordsOf(title), search.typed) : undefined} onPointerDown={down} onClick={press}>
      {lead && <span className="lc-st-lead">{lead}</span>}
      <span className="lc-st-t">
        <b>
          <span className="lc-st-n">{title}</span>
          {back && <BackArrow name={wordsOf(title)} onBack={back} />}
        </b>
        {line && <small id={said} title={typeof line === "string" ? line : undefined}>{line}</small>}
      </span>
      {children && <span className="lc-st-c">{children}</span>}
    </div>
  );
}

/** The arrow beside a name that isn't at its default (a row's, or one in a picture): puts it back. */
export function BackArrow({ name, onBack }: { name: string; onBack: () => void }) {
  return (
    <button type="button" className="lc-st-back l-focus" aria-label={`Put ${name} back`} title="Put it back" onClick={onBack}>
      <I.undo size={13} />
    </button>
  );
}

/** A switch's row. */
export function SwitchRow({ checked, onChange, disabled, ...row }: Omit<RowProps, "children" | "below"> & { checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <Row {...row}>
      <NamedSwitch name={wordsOf(row.title)} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </Row>
  );
}
/** How wide a boxed choice is in a row. */
export const CHOICE_W = 196;
/** A choice's row: a box with the pick in it, and a list under it. */
export function ChoiceRow<T extends string>({ value, options, onPick, disabled, placeholder, ...row }: Omit<RowProps, "children" | "below"> & { value: T | undefined; options: (SelectOption & { value: T })[]; onPick: (value: T) => void; disabled?: boolean; placeholder?: string }) {
  return (
    <Row {...row}>
      <Select name={wordsOf(row.title)} width={CHOICE_W} options={options} value={value} onValueChange={(v) => onPick(v as T)} disabled={disabled} placeholder={placeholder} />
    </Row>
  );
}
/** A row that opens a page: what it holds now, and a caret. `to` is that page's `at` in places.ts, whose words a search finds the row by. */
export function OpenRow({ value, onOpen, to, ...row }: Omit<RowProps, "children" | "below"> & { value?: ReactNode; onOpen: () => void; to?: string; go?: boolean }) {
  const inside = to === undefined ? undefined : PLACES.flatMap((p) => p.parts).find((p) => p.at === to);
  return (
    <Row {...row} words={inside ? `${row.words ?? ""} ${inside.label} ${inside.words}` : row.words}>
      <button type="button" className="lc-st-link l-focus" data-row aria-label={[wordsOf(row.title), wordsOf(value)].filter(Boolean).join(", ")} onClick={onOpen}>
        {value}
        <I.chevR size={14} />
      </button>
    </Row>
  );
}
/** A row with one small button. The button alone answers: it does something, and a press on the words beside it mustn't. */
export function ActionRow({ action, onAct, disabled, busy, main, danger, asked, onBlur, title: said, ...row }: Omit<RowProps, "children" | "below" | "title"> & { title: ReactNode; action: ReactNode; onAct: () => void; disabled?: boolean; busy?: boolean; /** The page's one main action, in the action colour. */ main?: boolean; danger?: boolean; /** It stands in for what was just pressed, and takes the keyboard from it. */ asked?: boolean; onBlur?: () => void }) {
  return (
    <Row title={said} {...row}>
      <SmallButton label={`${wordsOf(action)}: ${wordsOf(said)}`} onClick={onAct} onBlur={onBlur} disabled={disabled} busy={busy} main={main} danger={danger} asked={asked}>
        {action}
      </SmallButton>
    </Row>
  );
}
/** The small button of a row: 30 high, a hairline edge, or the action colour for a page's one main action. */
export function SmallButton({ children, onClick, onBlur, disabled, busy, main, danger, asked, label }: { children: ReactNode; onClick: () => void; onBlur?: () => void; disabled?: boolean; busy?: boolean; main?: boolean; danger?: boolean; asked?: boolean; label?: string }) {
  return (
    <button ref={asked ? takeFocus : undefined} type="button" onBlur={onBlur} className="lc-btn lc-st-btn l-focus" data-kind={danger ? "danger" : main ? "accent" : "box"} disabled={disabled} aria-busy={busy || undefined} aria-label={label} onClick={onClick}>
      {children}
    </button>
  );
}
/** A row that only says something: its fact in grey at the right. */
export function FactRow({ fact, ...row }: Omit<RowProps, "children" | "below" | "back"> & { fact?: ReactNode }) {
  return <Row {...row}>{fact !== undefined && <span className="lc-st-fact">{fact}</span>}</Row>;
}

type OfEngine<T> = Omit<RowProps, "children" | "below" | "back"> & { /** The settings it is kept in, the first being its own. */ keys: Restored | Restored[]; read: (s: Settings) => T; write?: (value: T) => Partial<Settings>; disabled?: boolean };
/** A switch kept by the engine: read out of its settings, saved to them, and put back to the engine's own default. */
export function SettingSwitch({ keys, read, write, ...row }: OfEngine<boolean>) {
  const s = useSetting(keys, read, write);
  return <SwitchRow {...row} checked={s.value} onChange={s.set} back={s.back} />;
}
/** The same for a choice. */
export function SettingChoice<T extends string>({ keys, read, write, options, ...row }: OfEngine<T> & { options: (SelectOption & { value: T })[] }) {
  const s = useSetting(keys, read, write);
  return <ChoiceRow {...row} options={options} value={s.value} onPick={s.set} back={s.back} />;
}

/** A picture in a group's card, over its rows: the thing itself is the control. A search has a line for it instead (places.ts `finds`). */
export function Picture({ children, className }: { children: ReactNode; className?: string }) {
  if (useContext(SearchIn)) return null;
  return <div className={className ? `lc-st-picture ${className}` : "lc-st-picture"}>{children}</div>;
}
/** The grey name over a picture's part, when a card has more than one. */
export const PictureName = ({ children }: { children: ReactNode }) => <p className="lc-st-picname">{children}</p>;
/** One picture to pick, its name under it: ringed in ink when it is the pick. `on` false for all when something else holds the choice. */
export function PictureTile({ label, on, onPick, height, children, style, disabled, title }: { label: ReactNode; on: boolean; onPick: () => void; height: number; children?: ReactNode; style?: React.CSSProperties; disabled?: boolean; title?: string }) {
  return (
    <button type="button" role="radio" aria-checked={on} className="lc-st-tileb l-focus" data-on={on || undefined} aria-disabled={disabled || undefined} title={title} onClick={disabled ? undefined : onPick}>
      <span className="lc-st-tilef" style={{ height, ...style }} aria-hidden>
        {children}
      </span>
      <span className="lc-st-tilen">{label}</span>
    </button>
  );
}
/** Tiles side by side, one of them picked. The arrows walk them, as in any group of radios. */
export function PictureTiles({ label, columns, children }: { label: string; columns: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // One stop for Tab: the pick, or the first while something else holds the choice.
  useLayoutEffect(() => {
    const all = [...(box.current?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
    const stop = all.find((el) => el.getAttribute("aria-checked") === "true") ?? all[0];
    for (const el of all) el.tabIndex = el === stop ? 0 : -1;
  });
  return (
    <div
      ref={box}
      className="lc-st-tiles"
      role="radiogroup"
      aria-label={label}
      style={{ "--n": columns } as React.CSSProperties}
      onKeyDown={(e) => {
        const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
        const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([aria-disabled])')];
        const at = all.indexOf(e.target as HTMLElement);
        if (!by || at < 0) return;
        e.preventDefault();
        const next = all[(at + by + all.length) % all.length];
        next.focus();
        next.click();
      }}
    >
      {children}
    </div>
  );
}

/**
  A logo before a row's words, bare, in the text's ink (`mono`) or its own colours. How the thing stands is the row's to say, in its line; `label` says
  it for a screen reader where the logo alone does.
*/
export function HostTile({ children, label, mono }: { children: ReactNode; on?: boolean; label?: string; mono?: boolean }) {
  return (
    <span className="lc-st-tile" data-mono={mono || undefined} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {children}
    </span>
  );
}

/** A small tag beside a name or a title: the app's one tag (ui.tsx Tag). */
export { Tag } from "../ui";

/** A version or a command in a row's name or line, in mono and quiet. */
export function Mono({ children }: { children: ReactNode }) {
  return <code className="lc-st-code">{children}</code>;
}
