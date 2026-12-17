/*
  The Code face's own parts of its left tab since lines with live sessions (2026-11-29, the owner's "ok this are good. build
  it"): a folder's label, which folds and, folded, shows one mark for what waits inside; a session under its folder, as a
  card while it is live (answered and watched in place) or as a quiet row, its stop on the sidebar's icon axis with no line
  since sidebar B (2026-12-17); and a working card's plan as one small square a step. Liner Security keeps the shared rows (SideList.tsx); Liner Design's list of designs
  (design/Drawer.tsx, since 2026-12-02) is drawn with these same parts. Which sessions and folders show, in what order, open or folded, and what a row's stop is, is side-folders.ts;
  what a session's row says is SessionRow's (Sidebar.tsx), which hands its words, stop and buttons to these.
  Every press target here is a stop of the list's ↑ and ↓ (.lc-sb-stop, SideList.tsx listArrows), in the order they show.
  Styles: app.css, the block headed "Left tab: lines with live sessions" (class prefix lc-sb-).
*/
import { forwardRef, useRef, useState, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { McpAsk, Thread } from "@contracts";
import { cx } from "@liner/lib/hooks";
import { I } from "./icons";
import { listArrows } from "./SideList";
import { tileLetters } from "./letters";
import { projectTint } from "./project-tint";
import { stepWords, type Stop } from "./side-folders.ts";
import { answerHeld, useCardAsk, type CardSteps } from "./card-live";
import { keyPressTooSoon } from "./ask-text";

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

/** A working card's plan on its second line, at the end after its words (the owner, 2026-12-05: every row two lines), not a line of its own under them. */
export function RowSteps({ steps }: { steps: NonNullable<CardSteps> }) {
  return (
    <span className="lc-sb-ln-steps">
      <StepSquares steps={steps} />
    </span>
  );
}

/*
  An answer pressed from the keyboard, or with the keyboard on the button: once its buttons go (the session moves on and its
  card has nothing more to answer), the sidebar gives the keyboard a home (Sidebar.tsx): that session's own row, which stays
  where it is, else the next row, else the Library's. Kept here because the buttons that pressed it are gone by then.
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
  A card's third line, only when there is something for it: the buttons that answer what it asks, by the cards' gate
  (card-live.ts: a step, a question asked alone, or a plan's Approve and start and Not this), the first the solid one; or, while it works with a plan, its steps (`plan`: Code's rows draw those at their
  second line's end instead, RowSteps). With neither, nothing: a press on the card opens the session as always. Its own part,
  so the timelines are read only for the cards that ask for them.
*/
export function CardLive({ t, appAsk, working, title, plan = true }: { t: Thread; appAsk?: McpAsk; working: boolean; title: string; plan?: boolean }) {
  const ask = useCardAsk(t, appAsk);
  // Its plan's steps come on the thread (the engine counts them), so a working card reads no timeline.
  const steps = working && plan ? (t.steps ?? null) : null;
  // A press is on its way: the buttons wait for it, and the card's own state takes over once it lands.
  const [sending, setSending] = useState(false);
  // When the ask under the buttons came into view: they are keyed by label, so the keyboard stays on them as the next one swaps in.
  const shown = useRef({ id: "", at: 0 });
  if (ask && shown.current.id !== ask.itemId) shown.current = { id: ask.itemId, at: Date.now() };
  if (ask && ask.choices.length)
    return (
      <div className="lc-sb-go" role="group" aria-label={`Answer ${title} here`}>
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
              // A key pressed as this ask came was meant for the one before it (ask-text.ts keyPressTooSoon).
              if (keyPressTooSoon(e.detail, Date.now(), shown.current.at)) return;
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
  if (working && steps && steps.total > 0)
    return (
      // Its plan sits as a second line does, straight under the words (app.css .lc-sb-go[data-k="steps"]).
      <div className="lc-sb-go" data-k="steps">
        <StepSquares steps={steps} />
      </div>
    );
  return null;
}

type Pick = HTMLAttributes<HTMLDivElement>;
/** The pick's own keys first (open, P, D, S, F2, the menu), then the list's ↑ and ↓. */
const keysThen = (pick?: Pick) => (e: KeyboardEvent<HTMLDivElement>) => (pick?.onKeyDown?.(e), listArrows(e));

type LineProps = Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
  /** A card (live) or a quiet row: side-folders.ts rowShape. */
  shape: "card" | "quiet";
  /** What stands on the line in the gutter (side-folders.ts stopOf), and the state mark when that is a mark. */
  stop: Stop;
  mark?: ReactNode;
  title: ReactNode;
  /** The second line's words, when the row has one, and their tone (a card's state colour). */
  words?: string;
  /** A quiet row's second line as its facts instead of words (who runs it, where, its pull request: Sidebar.tsx RowFacts). */
  facts?: ReactNode;
  tone?: string;
  /** At the second line's end, where no folder over the row names its project (grouped by status): the project's tile or name. */
  where?: ReactNode;
  /** A working card's plan at its second line's end, after its words (RowSteps), so the card stays two lines as it works. */
  steps?: ReactNode;
  /** A card's third line (CardLive), when there is one. */
  third?: ReactNode;
  /** Who works in it, at the row's end and level with its two lines (Sidebar.tsx Who): a bot's face or the tool's logo. The ··· takes its place while you point at the row. */
  end?: ReactNode;
  current?: boolean;
  /** The ··· that takes the title's end while you point at the row or the keyboard is on it. */
  acts?: ReactNode;
  /** The part that opens it: the session's own control (role, tabIndex, onClick, onKeyDown). */
  pick?: Pick;
  children?: ReactNode;
};

/**
  A session under its folder, in one of two shapes that share one part, so a session that turns from live to quiet keeps
  its row and the keyboard on it. Its stop sits on the sidebar's icon axis, where the bots' faces and the folders' icons sit,
  level with the middle of its two lines (inside the pick, so a press on it opens the session); no line runs down a folder
  since sidebar B (2026-12-17), so nothing is indented and every title starts on one text column. A card's third line sits
  outside the pick, so its buttons are never inside another control; a press anywhere else on the row, its padding or beside
  its buttons, opens it as a press on its words does (the pick opens its own presses, and a button keeps its).
*/
export const LineRow = forwardRef<HTMLDivElement, LineProps>(function LineRow({ shape, stop, mark, title, words, facts, tone, where, steps, third, end, current, acts, pick, children, className, ...rest }, ref) {
  const two = facts !== undefined || words !== undefined;
  return (
    <div ref={ref} {...rest} className={cx("lc-sb-ln", className)} data-shape={shape} data-stop={stop} data-two={two || undefined} data-end={end !== undefined || undefined} data-current={current || undefined} onClick={(e: MouseEvent<HTMLDivElement>) => !(e.target as HTMLElement).closest("button, input, a, .lc-sb-ln-p") && pick?.onClick?.(e)}>
      <div {...pick} className={cx("lc-sb-ln-p lc-sb-stop", pick?.className)} onKeyDown={keysThen(pick)}>
        <span className="lc-sb-nd">
          <span className="lc-sb-nd-s">{stop === "mark" ? mark : <i className="lc-sb-st" data-k={stop} />}</span>
        </span>
        <span className="lc-sb-ln-t">{title}</span>
        {two && (
          <span className="lc-sb-ln-s">
            {facts !== undefined ? (
              <span className="lc-sb-ln-f">{facts}</span>
            ) : (
              // Drawn anew when it says something else, so the new words fade in where the old were (as a row's do).
              <span key={words} className="lc-sb-ln-w" data-tone={tone}>
                {words}
              </span>
            )}
            {steps}
            {where}
          </span>
        )}
      </div>
      {third}
      {end !== undefined && <span className="lc-sb-ln-end">{end}</span>}
      {acts && <span className="lc-sb-ln-acts">{acts}</span>}
      {children}
    </div>
  );
});

/**
  A folder's label: its mark on the sidebar's icon axis (the folder icon in the project's colour, open or shut as the folder is,
  or its initials), its name on the rows' text column, and folded, the one mark for what waits inside (side-folders.ts
  foldedMark); a small chevron at its end, down while open, right while folded (sidebar B, 2026-12-17).
  Pointed at or focused, its buttons (··· and +, a group's remove) take the room before the chevron, and they stay in the tab
  order while hidden. Open, its sessions follow on the line (`children`); `what` names them in its tip (Liner Design's are designs).
*/
export function FolderLabel({ name, label, tile, mark, open, onToggle, actions, onContextMenu, what = "sessions", children, ...rest }: Omit<HTMLAttributes<HTMLElement>, "children" | "onToggle" | "onContextMenu"> & {
  name: string;
  /** What a screen reader hears for the label: its name, how many sessions it holds and what waits in it. */
  label: string;
  tile: ReactNode;
  /** Folded, the 12px state mark for what waits inside, if anything does. */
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
        <button type="button" className="lc-sb-fd-b lc-sb-stop l-focus" aria-expanded={open} aria-label={label} title={open ? `Fold its ${what}` : `Show its ${what}`} onClick={onToggle} onKeyDown={listArrows}>
          <span className="lc-sb-fd-tile">{tile}</span>
          <span className="lc-sb-fd-n">{name}</span>
          {!open && mark && <span className="lc-sb-fd-mk">{mark}</span>}
          {/* The room its buttons take while you point at the label; nothing is written in it. */}
          <span className="lc-sb-fd-at" aria-hidden />
          <I.chevR size={10} />
        </button>
        {actions && <span className="lc-sb-fd-acts">{actions}</span>}
      </div>
      {open && <div className="lc-sb-rows">{children}</div>}
    </section>
  );
}

/**
  A project's tile in the sidebar and its hover card, as the session's header and Home draw it (.lc-crumb-tile): its letters
  (letters.ts tileLetters) in white on the project's own colour (project-tint.ts projectTint, from its id), so one project
  never shows two colours; a grey one with its letters for a design, and with a dash for no project. Where the sidebar asks for
  the folder icon instead (its default since sidebar B), the icon takes the project's colour, and an open folder's label shows it open.
*/
export function ProjectTile({ id, name, neutral }: { id?: string; name: string; neutral?: boolean }) {
  return (
    <span className="lc-crumb-tile" data-neutral={neutral || !id || undefined} style={id && !neutral ? ({ "--lc-tile": projectTint(id) } as CSSProperties) : undefined} aria-hidden>
      <span className="lc-tile-l">{id ? tileLetters(name) : "–"}</span>
      {/* The usual folder icon, shown in the letters' place where the sidebar asks for it (app.css, .lc-sb[data-tile="folder"]), and open on an open folder's label. */}
      <I.folder size={16} className="lc-tile-f" />
      <I.folderOpen size={16} className="lc-tile-fo" />
    </span>
  );
}
