/*
  A list's own parts beside the rail: a folder's label, which folds and has its project's icon and name in its own colour; a
  session's row, two lines under its folder and three where there are no folders; and the answers a session that asks something
  offers right there. Code's sessions, Liner Design's designs and Liner Security's scans are all drawn with them. Which sessions and folders show, in what
  order, open or folded, and what a row's last line says is side-folders.ts; a session's row gathers it (Sidebar.tsx SessionRow).
  Every press target here is a stop of the list's ↑ and ↓ (.lc-sb-stop, SideList.tsx listArrows), in the order they show.
  Styles: app.css, the blocks "The lists beside the rail" (class prefix lc-sb-).
*/
import { forwardRef, useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { McpAsk, Thread } from "@contracts";
import { cx } from "@liner/lib/hooks";
import { prefersReducedMotion } from "@liner/lib/spring";
import { I } from "./icons";
import { listArrows } from "./SideList";
import { tileLetters } from "./letters";
import { tintOf, useProjectLook } from "./ProjectMark";
import { stepWords } from "./side-folders.ts";
import { rowLines, shows, type RowLook } from "./view-settings.ts";
import { answerHeld, useCardAsk, type CardSteps } from "./card-live";
import { pressTooSoon } from "./ask-text";
import { notYet } from "./fresh-press";

/** How long what is new in a row you already see takes to fade in: its words, and its answers. */
const NEW_WORDS_MS = 160;

/** A working session's plan: one square a step (done, the one running, and those to do), then "Step k of n". */
export function StepSquares({ steps }: { steps: NonNullable<CardSteps> }) {
  return (
    <>
      <span className="lc-sb-mt" aria-hidden>
        {Array.from({ length: steps.total }, (_, i) => (
          <i key={i} data-s={i === steps.current ? "cur" : i < steps.done ? "done" : undefined} />
        ))}
      </span>
      <span className="lc-sb-stp">{stepWords(steps)}</span>
    </>
  );
}

/*
  An answer pressed from the keyboard, or with the keyboard on the button: once its buttons go (the session moves on and its
  card has nothing more to answer), the list gives the keyboard a home (Sidebar.tsx): that session's own row, which stays
  where it is, else the next row, else the card on top. Kept here because the buttons that pressed it are gone by then.
*/
let answered: { el: HTMLButtonElement; threadId: string; after: string[] } | null = null;
/** The press to find the keyboard a home for, once its button has gone or come back after a refusal; null while it's still waiting on the stream. */
export function takeAnswered() {
  const a = answered;
  if (!a || (a.el.isConnected && a.el.disabled)) return null;
  answered = null;
  return a;
}

/**
  What a session's row offers under its words, only when there is something to answer: the buttons that answer what it asks, by
  the cards' gate (card-live.ts: a step, a question asked alone, or a plan's Approve and start and Not this), the first the solid
  one. With nothing to answer, nothing: a press on the row opens the session as always. Its own part, so the timelines are read
  only for the rows that ask for them.
*/
export function CardLive({ t, appAsk, title, arrives }: { t: Thread; appAsk?: McpAsk; title: string; /** Its row was in the list before it asked, so its buttons fade in; in a list just opened they are there. */ arrives?: boolean }) {
  const ask = useCardAsk(t, appAsk);
  const go = useRef<HTMLDivElement>(null);
  const offers = Boolean(ask?.choices.length);
  const watched = useRef(arrives);
  useLayoutEffect(() => {
    if (offers && watched.current && !prefersReducedMotion()) go.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: NEW_WORDS_MS, easing: "ease-out" });
    watched.current = true;
  }, [offers]);
  // A press is on its way: the buttons wait for it, and the card's own state takes over once it lands.
  const [sending, setSending] = useState(false);
  // When the ask under the buttons came into view: they are keyed by label, so the keyboard stays on them as the next one swaps in.
  const shown = useRef({ id: "", at: 0 });
  if (ask && shown.current.id !== ask.itemId) shown.current = { id: ask.itemId, at: Date.now() };
  if (ask && ask.choices.length)
    return (
      <div ref={go} className="lc-sb-go" role="group" aria-label={`Answer ${title} here`}>
        {ask.choices.map((c) => (
          <button
            key={c.label}
            type="button"
            // The app's small buttons: the first the one main button in the action red (board 2), an approval's or a plan's Not this as words alone, a question's other options soft.
            className="lc-btn lc-sb-bt l-focus"
            data-size="sm"
            data-kind={c.primary ? "accent" : ask.kind !== "question" ? "ghost" : undefined}
            // Off while its answer is on its way, and after the engine took it until the item's new state arrives (card-live.ts answerHeld).
            disabled={sending || answerHeld(ask.itemId)}
            aria-label={`${c.label}, ${title}`}
            // A held key clicks again on every repeat: only the first press answers.
            onKeyDown={(e) => e.repeat && (e.key === "Enter" || e.key === " ") && e.preventDefault()}
            onClick={(e) => {
              // A key pressed as this ask came was meant for the one before it (ask-text.ts pressTooSoon).
              if (pressTooSoon(e.detail, Date.now(), shown.current.at)) return notYet(e.currentTarget);
              const el = e.currentTarget;
              // From the keyboard (a click with no pointer) or with the keyboard on it: remember where its row stood among the others.
              if (e.detail === 0 || document.activeElement === el) {
                // Every session's row, on a folder's line or in three lines grouped by status (Sidebar.tsx), so the keyboard's next home is in either.
                const ids = [...(el.closest(".lc-sl-list")?.querySelectorAll<HTMLElement>(".lc-sb-row[data-row]") ?? [])].map((x) => x.dataset.row ?? "");
                answered = { el, threadId: t.id, after: ids.slice(ids.indexOf(t.id) + 1) };
              }
              setSending(true);
              void c.send().finally(() => setSending(false));
            }}
          >
            {c.label}
          </button>
        ))}
      </div>
    );
  return null;
}

type Pick = HTMLAttributes<HTMLDivElement>;
/** The pick's own keys first (open, P, D, S, F2, the menu), then the list's ↑ and ↓. */
const keysThen = (pick?: Pick) => (e: KeyboardEvent<HTMLDivElement>) => (pick?.onKeyDown?.(e), listArrows(e));

type LineProps = Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
  /** Where it is, when no folder over the row says it: the row's first of three lines, its mark (ProjectTile) and its name in its colour. */
  project?: { name: string; mark: ReactNode; tint?: string };
  /** The icon you gave it (SessionIcon.tsx), in the column its folder's icon is in; before the title where there is no such column. */
  icon?: ReactNode;
  title: ReactNode;
  /** When it last moved, at the end of the first line. */
  ago?: ReactNode;
  /** What is happening, or which computer it rests on, and its tone where it asks something of you or went wrong. */
  words?: string;
  tone?: string;
  /**
    How it stands (SideList.tsx SideSign), or the face of the bot that is on it: right before the words, since the column its folder's
    icon is in is kept for a dot or the icon you gave it (the owner, 2026-12-29). With no line of words it stands in that column.
  */
  state?: ReactNode;
  /** `state` is a dot itself (SideList.tsx isDot), so it takes the small grey dot's place in that column, unless an icon you gave it is there. */
  dot?: boolean;
  /** Right before the words: where it is, a computer or a folder. */
  sign?: ReactNode;
  /** Ends the last line: the logo of whose model works on it (SideList.tsx MakerMark). */
  by?: ReactNode;
  /** Under the lines, only while it asks something that can be answered here (CardLive). Then its words show whatever the list is set to. */
  third?: ReactNode;
  /** Compact or not, and what stands on a row (view-settings.ts); left out, all of it. */
  look?: RowLook;
  /** Before the time, and there without it: a pinned one in a list that has no Pinned folder. */
  pinned?: boolean;
  current?: boolean;
  /** The ··· (or a row's one button), in the time's place while you point at the row or the keyboard is on it. */
  acts?: ReactNode;
  /** The part that opens it: the session's own control (role, tabIndex, onClick, onKeyDown). */
  pick?: Pick;
  /** Out of view in a long list (near-rows.ts): the same row, press and name, as high as ever, with the rest left out. */
  far?: boolean;
  children?: ReactNode;
};

/** A list nobody changed: every part on, none of them compact. */
const WHOLE: RowLook = { compact: false, hid: [] };

/**
  A session's row, one shape whatever its state, so a session that starts or stops keeps its row and the keyboard on it. Under its
  folder it has two lines: its title and when it last moved, then its sign, its words and whose model it is, all starting where the
  folder's name does. With no folder over it (`project`) it has three, the project's own first, and all three start at the row's
  edge. The time, the row's button under the pointer and the shortcut while ⌘ is held (rail.css [data-jump]) take
  turns at the end of the first line, so none of them moves the words. In a list set to Compact it has one line (view-settings.ts
  rowLines): its mark, its title, and at the end its project's icon where no folder says it, the logo and the time. The answers under it sit outside the pick, so its buttons are
  never inside another control; a press anywhere else on the row opens it as a press on its words does (the pick opens its own
  presses, and a button keeps its).
*/
export const LineRow = forwardRef<HTMLDivElement, LineProps>(function LineRow({ project, icon, title, ago, words, tone, state, dot, sign, by, third, look = WHOLE, pinned, current, acts, pick, far, children, className, ...rest }, ref) {
  /*
    New words fade in where the old were, but on the open row, whose words the page says too. Set going from here as the words change
    and not by a rule on them: a rule plays again whenever the row stops being the open one, is moved in the list, or the list is opened.
  */
  const line = useRef<HTMLSpanElement>(null);
  const said = useRef(words);
  useLayoutEffect(() => {
    if (said.current === words) return;
    said.current = words;
    if (!current && !prefersReducedMotion()) line.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: NEW_WORDS_MS, easing: "ease-out" });
  }, [words]);
  const { lines, bare } = rowLines(look, { project: Boolean(project), asks: Boolean(third) });
  // With no line of words its mark is in the column its folder's icon is in, and before the title where an icon you gave it is there.
  const wordless = lines === 1 || bare;
  const inColumn = wordless || dot;
  const before = sign || ((icon || project || !inColumn) && state);
  const at = ago !== undefined && shows(look, "when") ? ago : undefined;
  const logo = shows(look, "maker") ? by : undefined;
  return (
    <div ref={ref} {...rest} className={cx("lc-sb-ln", className)} data-lines={lines} data-bare={bare || undefined} data-still={(at === undefined && !pinned) || undefined} data-current={current || undefined} onClick={(e: MouseEvent<HTMLDivElement>) => !(e.target as HTMLElement).closest("button, input, a, .lc-sb-ln-p") && pick?.onClick?.(e)}>
      <div {...pick} className={cx("lc-sb-ln-p lc-sb-stop", pick?.className)} onKeyDown={keysThen(pick)}>
        {project && lines > 1 && !far && (
          <span className="lc-sb-ln-pj" data-tint={project.tint ? "" : undefined} style={project.tint ? ({ "--lc-tile": project.tint } as CSSProperties) : undefined}>
            {project.mark}
            <span className="lc-sb-ln-pn" title={project.name}>
              {project.name}
            </span>
          </span>
        )}
        {(icon || !project || wordless) && !far && <span className="lc-sb-ln-ic">{icon || (inColumn && state) || <i className="lc-sb-dot" aria-hidden />}</span>}
        {far ? (
          title
        ) : (
          <span className="lc-sb-ln-t">
            {wordless && icon && state && <span className="lc-sb-ln-sg">{state}</span>}
            {title}
          </span>
        )}
        {project?.mark && lines === 1 && !far && (
          <span className="lc-sb-ln-in" role="img" aria-label={project.name} title={project.name}>
            {project.mark}
          </span>
        )}
        {wordless && !far && logo}
        {(at !== undefined || pinned) && !far && (
          <span className="lc-sb-ln-at">
            {pinned && <I.pin size={12} />}
            {at}
          </span>
        )}
        {!wordless && !far && (
          <span className="lc-sb-ln-s">
            {before && <span className="lc-sb-ln-sg">{before}</span>}
            <span ref={line} className="lc-sb-ln-w" data-tone={tone}>
              {words}
            </span>
            {logo}
          </span>
        )}
      </div>
      {acts && !far && <span className="lc-sb-ln-acts">{acts}</span>}
      {third}
      {!far && children}
    </div>
  );
});

/**
  A folder's label: its mark (`tile`, a folder in its own colour unless Look says otherwise) and its name in that colour (`tint`), in
  the two columns every list has, the icon's middle 16 in and the words 32. A press folds it; folded, it shows one sign for what waits inside
  (side-folders.ts foldedMark) and a small chevron at its end. Pointed at or focused, its buttons take the end (a project's +, a
  group's remove, the ···), and they stay in the tab order while hidden. Open, its sessions follow (`children`); `what` names
  them in its tip.
*/
export function FolderLabel({ name, label, tile, tint, mark, open, onToggle, actions, onContextMenu, what = "sessions", children, ...rest }: Omit<HTMLAttributes<HTMLElement>, "children" | "onToggle" | "onContextMenu"> & {
  name: string;
  /** What a screen reader hears for the label: its name, how many sessions it holds and what waits in it. */
  label: string;
  tile?: ReactNode;
  /** Its colour (project-tint.ts), for its name. */
  tint?: string;
  /** Folded, the sign for what waits inside, if anything does. */
  mark?: ReactNode;
  open: boolean;
  onToggle: () => void;
  actions?: ReactNode;
  onContextMenu?: (e: MouseEvent<HTMLDivElement>) => void;
  what?: string;
  children?: ReactNode;
}) {
  return (
    <section {...rest} className="lc-sb-fd" aria-label={name} data-open={open || undefined}>
      <div className="lc-sb-fd-h" onContextMenu={onContextMenu}>
        <button type="button" className="lc-sb-fd-b lc-sb-stop l-focus" data-tint={tint ? "" : undefined} style={tint ? ({ "--lc-tile": tint } as CSSProperties) : undefined} aria-expanded={open} aria-label={label} title={open ? `Fold its ${what}` : `Show its ${what}`} onClick={onToggle} onKeyDown={listArrows}>
          <span className="lc-sb-fd-tile">{tile}</span>
          <span className="lc-sb-fd-n">{name}</span>
          {!open && mark && <span className="lc-sb-fd-mk">{mark}</span>}
          {!open && <I.chevR size={12} />}
        </button>
        {actions && <span className="lc-sb-fd-acts">{actions}</span>}
      </div>
      {open && <div className="lc-sb-rows">{children}</div>}
    </section>
  );
}

/**
  A project's mark wherever a list names projects (the lists beside the rail, their cards, Settings): a folder in the project's own
  colour (project-tint.ts, from its id), open where the list is under it (`open`), or its letters on that colour for those who
  picked Initials in Look, so one project never shows two marks. No project has a folder of its own colour too. `neutral`: grey.
*/
export function ProjectTile({ id, name, neutral, open }: { id?: string; name: string; neutral?: boolean; open?: boolean }) {
  const letters = useProjectLook() === "letters";
  const tint = neutral ? undefined : tintOf(id, name);
  const style = tint ? ({ "--lc-tile": tint } as CSSProperties) : undefined;
  if (letters)
    return (
      <span className="lc-crumb-tile" data-neutral={neutral || !id || undefined} style={id ? style : undefined} aria-hidden>
        {id ? tileLetters(name) : "–"}
      </span>
    );
  return (
    <span className="lc-pmark" style={style} aria-hidden>
      {open ? <I.folderOpen size={16} /> : <I.folder size={16} />}
    </span>
  );
}
