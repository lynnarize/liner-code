/*
  The one frame every surface in the right panel is drawn in (SPEC rule 3, boards Main, Files and
  Browser, 2026-11-25), so no surface draws its own head, rows or foot. Styles: pane.css.

  A surface is, top to bottom:

    <PaneHead name="Changes" shows={<TurnPicker … />} tools={<><PaneTool … /><PaneTool … /></>} />
    <PaneBody>
      <PaneFile status="M" path="src/tides.js" lines={{ added: 3, removed: 1 }}>…its own actions…</PaneFile>
      …or sections of rows:
      <PaneSection label="Commits" note="3">
        <PaneRow icon={<I.commit size={14} />} value="2m ago">Fix the wrap</PaneRow>
      </PaneSection>
    </PaneBody>
    <PaneFoot say="1 of 2 files viewed">
      <PaneButton icon={<I.undo size={14} />}>Undo turn 2</PaneButton>
      <PaneButton ink>Commit 2 files</PaneButton>
    </PaneFoot>

  The panel (Panel.tsx) puts each surface in a PaneFrame. Since line and dot (2026-11-27) the panel's own
  head row names the open surfaces as tabs and carries Fill the window and Hide the panel (Switcher.tsx
  PanelTabs), so inside the frame a PaneHead is the surface's own 40px bar under it: its way back, what it
  shows and at most three tools, and its name only where it says more than the tab (one agent's). A
  PaneHead with nothing of that draws nothing. Outside the panel (a popup, a page) there is no frame:
  PaneHead is then the 44px head it always was, with no Full canvas and no Close unless it is handed
  `onClose`, so the same surface can be drawn in the panel, the full canvas and a popup.
*/
import { createContext, forwardRef, useContext, useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode, type Ref, type RefObject } from "react";
import { cx } from "@liner/lib/hooks";
import { prefersReducedMotion } from "@liner/lib/spring";
import { partingOf } from "./glide";
import { I } from "./icons";
import { wordRead, wordWrite } from "./kept.ts";
import { EASE_IN, MOTION, SETTLE } from "./motion.ts";
import { Held, Lines, usePresence } from "./ui";
import "./pane.css";

/** What the panel tells a surface's head: its name, whether it fills the paper, and the panel's Full canvas and Close. */
type Frame = { name: string; full: boolean; onFull?: () => void; onClose?: () => void; claim: () => () => void };
const FrameCtx = createContext<Frame | null>(null);

/**
  The panel's frame round one surface (Panel.tsx uses it; a surface never does). The panel's head row says
  the surface's name and carries Fill the window and Hide the panel, so the frame draws no head of its own.
*/
export function PaneFrame({ name, full, onFull, onClose, children }: { name: string; full: boolean; onFull?: () => void; onClose?: () => void; children: ReactNode }) {
  const [claim] = useState(() => () => () => {});
  return <FrameCtx.Provider value={{ name, full, onFull, onClose, claim }}>{children}</FrameCtx.Provider>;
}

/** Whether a surface is drawn in the panel (and over the whole paper), or somewhere else (a popup, a page). */
export function usePaneFrame() {
  const f = useContext(FrameCtx);
  return { inPanel: Boolean(f), full: f?.full ?? false, close: f?.onClose, toggleFull: f?.onFull };
}

/**
  A surface's head. In the panel it is the surface's own 40px bar under the head row's tabs (Panel.tsx), with no
  Full canvas or Close: the head row has Fill the window and Hide the panel, and the tab its ×. Outside the panel
  it is 44px with a hairline under it:
  - `name`: the surface's name (13.5px, 600). Left out, the panel's name for it.
  - `lead`: before the name, for a way back (one agent's back arrow).
  - `shows`: the one thing it shows: a picker (a Pop with triggerClass PANE_PICK), a field (PaneField),
    or a few quiet words (PaneWords).
  - `tools`: at most three icon buttons that act on the view (PaneTool, or a Pop with triggerClass PANE_TOOL).
  Then, a little apart, Close where there is no panel, when it is handed `onClose` (a popup). `closeLabel` is
  the Close's own name and tooltip where it hides something other than the panel ("Hide inspector (⌥⌘I)").
  `hideName` keeps the name for a screen reader only, where what it shows already says it (the inspector's tabs).
*/
export function PaneHead({ name, lead, shows, tools, onClose, closeLabel, hideName }: { name?: ReactNode; lead?: ReactNode; shows?: ReactNode; tools?: ReactNode; onClose?: () => void; closeLabel?: string; hideName?: boolean }) {
  const frame = useContext(FrameCtx);
  useLayoutEffect(() => frame?.claim(), [frame?.claim]);
  if (frame) {
    // In the panel: the surface's own bar, under the head row's tabs. The name only where it is not the tab's.
    const own = name !== undefined && name !== frame.name && !hideName ? name : null;
    if (!lead && !own && !shows && !tools) return null;
    return (
      <div className="lc-pane-head lc-pane-bar">
        {lead}
        {own !== null && <h2 className="lc-pane-name">{own}</h2>}
        {shows && <div className="lc-pane-shows">{shows}</div>}
        <span className="lc-grow" />
        {tools && <div className="lc-pane-tools">{tools}</div>}
      </div>
    );
  }
  // Outside the panel: the 44px head, with Close only where it is handed one.
  const label = closeLabel ?? "Close the panel";
  return (
    <div className="lc-pane-head">
      {lead}
      <h2 className={hideName ? "lc-pane-name l-sr-only" : "lc-pane-name"}>{name ?? ""}</h2>
      {shows && <div className="lc-pane-shows">{shows}</div>}
      <span className="lc-grow" />
      {tools && <div className="lc-pane-tools">{tools}</div>}
      {onClose && (
        <div className="lc-pane-end">
          <button type="button" className="lc-pane-tool l-focus" aria-label={label} title={label} onClick={onClose}>
            <I.close size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

/** The class for a Pop that is one of a head's tools: `<Pop triggerClass={PANE_TOOL} menu trigger={<I.sliders size={16} />} …>`. */
export const PANE_TOOL = "lc-pane-tool";
/** The class for a Pop that is the head's picker ("Turn 2 of 2 ⌄", "#128 ⌄"): quiet 13px words and a small chevron. */
export const PANE_PICK = "lc-pane-pick";

/** One of a head's tools: a 28px icon button with its name for a screen reader and as its tooltip. `pressed` for a toggle (Files' "only changed files"). */
export function PaneTool({ label, icon, pressed, disabled, onClick }: { label: string; icon: ReactNode; pressed?: boolean; disabled?: boolean; onClick?: () => void }) {
  return (
    <button type="button" className="lc-pane-tool l-focus" aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      {icon}
    </button>
  );
}

/*
  Wrap long lines: one switch for Changes and Files (board 4 topic 5), so the same code reads the same way in both and
  turning it off in one turns it off in the other, at once where both are open. It starts on for someone who never chose;
  a choice is kept through kept.ts under Changes' own key, so one made before Files had the switch stands.
*/
const WRAP_KEY = "lc:review:wrap";
const wrapHeard = new Set<(on: boolean) => void>();
export function useWrap() {
  const [on, set] = useState(() => wordRead(localStorage, WRAP_KEY, ["1", "0"], "1") === "1");
  useEffect(() => {
    wrapHeard.add(set);
    return () => void wrapHeard.delete(set);
  }, []);
  const flip = (v: boolean) => {
    wordWrite(localStorage, WRAP_KEY, v ? "1" : "0");
    for (const f of wrapHeard) f(v);
  };
  return [on, flip] as const;
}
/** The wrap switch, the same tool in Changes' bar and on Files' file strip. */
export const WrapTool = ({ on, onFlip }: { on: boolean; onFlip: (v: boolean) => void }) => <PaneTool label="Wrap long lines" icon={<I.wrap size={16} />} pressed={on} onClick={() => onFlip(!on)} />;

/** Quiet words in the head or a foot ("2 files", "+12 −1", "Knows up to turn 4"). */
export const PaneWords = ({ children }: { children: ReactNode }) => (
  // Cut to an ellipsis in a narrow panel, so the whole line is its tooltip.
  <span className="lc-pane-words" title={typeof children === "string" ? children : undefined}>
    {children}
  </span>
);

/**
  A field in the head (Files' find, the Browser's address): 30px on a wash, a 10px corner, its icon then what it holds; it
  takes the room left. `boxRef` is the field itself, for a list that opens under it at its width (the Browser's addresses).
*/
export const PaneField = ({ icon, children, className, boxRef }: { icon?: ReactNode; children: ReactNode; className?: string; boxRef?: Ref<HTMLDivElement> }) => (
  <div ref={boxRef} className={cx("lc-pane-field", className)}>
    {icon}
    {children}
  </div>
);

/** What a surface shows under its head: a column that scrolls, no boxes, wells or tables. Its ref is the scroller, for a surface that scrolls to a row. */
export const PaneBody = forwardRef<HTMLDivElement, { children: ReactNode; className?: string }>(function PaneBody({ children, className }, ref) {
  return (
    <div ref={ref} className={cx("lc-pane-body", className)}>
      {children}
    </div>
  );
});

/**
  A section of the body: its label (12.5px, 600, second ink) with a quiet `note` at its right end, then its
  rows. Every section after the first has an inset hairline over its label. Anything else (an aria-label, a
  data attribute a test or a style reads) goes on the section itself.
*/
export function PaneSection({ label, note, children, className, ...rest }: { label: ReactNode; note?: ReactNode; children?: ReactNode; className?: string } & Omit<HTMLAttributes<HTMLElement>, "children" | "className">) {
  return (
    <section {...rest} className={cx("lc-pane-sec", className)}>
      <div className="lc-pane-lab">
        <span>{label}</span>
        {note !== undefined && note !== null && note !== false && <span>{note}</span>}
      </div>
      {children}
    </section>
  );
}

/**
  The inside of a body's row: a 14px icon, the words, and the value at the right end (`value`, in ink, or
  grey with `quiet`), with a › when it opens a menu or another place (`opens`). PaneRow draws it; a Pop
  that is a setting draws it as its trigger: `<Pop triggerClass={PANE_ROW} trigger={<PaneRowIn icon={…} value="Off" opens>Multi-agent</PaneRowIn>} …>`.
*/
export function PaneRowIn({ icon, value, quiet, opens, children }: { icon?: ReactNode; value?: ReactNode; quiet?: boolean; opens?: boolean; children: ReactNode }) {
  return (
    <>
      {icon && <span className="lc-pane-ri">{icon}</span>}
      <span className="lc-pane-rt">{children}</span>
      {(value !== undefined || opens) && (
        <span className="lc-pane-rv" data-quiet={quiet || undefined}>
          {value}
          {opens && <I.chevR size={14} />}
        </span>
      )}
    </>
  );
}
/** The class for a Pop drawn as a body's row (a setting): see PaneRowIn. */
export const PANE_ROW = "lc-pane-row";

/**
  A row of the body, 30px: a 14px icon, the words, the value at the right end, a › when it opens something.
  With `onClick` it is a button; without, a plain line. A setting is such a row, never a loose ghost button.
*/
export function PaneRow({ icon, value, quiet, opens, title, onClick, children }: { icon?: ReactNode; value?: ReactNode; quiet?: boolean; opens?: boolean; title?: string; onClick?: () => void; children: ReactNode }) {
  const inner = (
    <PaneRowIn icon={icon} value={value} quiet={quiet} opens={opens}>
      {children}
    </PaneRowIn>
  );
  return onClick ? (
    <button type="button" className="lc-pane-row l-focus" title={title} onClick={onClick}>
      {inner}
    </button>
  ) : (
    <div className="lc-pane-row" title={title}>
      {inner}
    </div>
  );
}

/** The letter a file's status is shown by, in its colour: M amber, A green, D red, the rest grey. */
export const PaneStatus = ({ status }: { status: string }) => (
  <span className="lc-pane-st" data-st={status} aria-label={STATUS_WORD[status] ?? status}>
    {status}
  </span>
);
const STATUS_WORD: Record<string, string> = { M: "Modified", A: "Added", D: "Deleted", R: "Renamed", U: "Untracked", "?": "Untracked" };

/**
  A file's own row, the same in Changes and Files: a strip tinted with the well, ruled above and below,
  36px in mono. `fold` puts a fold chevron first (Changes); then the status letter, the path (its folder
  grey, its name in ink), the lines, and at the right end the file's own actions (`children`: Open in
  your editor, a PaneCheck for Viewed, a `···`). `onOpen` makes the path a button (scroll to it, open it).
*/
export function PaneFile({ path, status, lines, fold, onOpen, children, className }: { path: string; status?: string; lines?: { added: number; removed: number }; fold?: { open: boolean; onToggle: () => void }; onOpen?: () => void; children?: ReactNode; className?: string }) {
  const cut = path.lastIndexOf("/") + 1;
  const words = (
    <span className="lc-pane-path" title={path}>
      <span className="lc-pane-dir">{path.slice(0, cut)}</span>
      <span>{path.slice(cut)}</span>
    </span>
  );
  return (
    <div className={cx("lc-pane-file", className)} data-open={fold ? fold.open || undefined : undefined}>
      {fold && (
        <button type="button" className="lc-pane-fold l-focus" aria-expanded={fold.open} aria-label={fold.open ? `Fold ${path}` : `Unfold ${path}`} onClick={fold.onToggle}>
          <I.chevD size={14} />
        </button>
      )}
      {status && <PaneStatus status={status} />}
      {onOpen ? (
        <button type="button" className="lc-pane-pathb l-focus" onClick={onOpen}>
          {words}
        </button>
      ) : (
        words
      )}
      {lines && (lines.added > 0 || lines.removed > 0) && <Lines {...lines} />}
      {children && <span className="lc-pane-fend">{children}</span>}
    </div>
  );
}

/** Asked for again while it closes, a part is the same one still: its field (or its heading, `data-back`), which lost the focus as it began to go, has it back. */
function useFieldBack(me: RefObject<HTMLElement | null>, open: boolean, closing: boolean) {
  const left = useRef(false);
  useLayoutEffect(() => {
    if (open && left.current) me.current?.querySelector<HTMLElement>("[data-back], input, textarea")?.focus({ preventScroll: true });
    left.current = closing;
  }, [open]);
}

/**
  Something of a surface's own that lies over it and is no menu (an ask card on a page, a hint, a bar on the canvas): it comes
  and goes as the app's menus do (pane.css .lc-over), and closing it shows what it last held, where it stood, and takes no
  press. `plain`: a fade alone, for what fills its place (a scrim, a whole page) or stands centred on it. Its own class gives
  its place and look. `boxRef` is the box itself, for one that is measured.
*/
export function Over({ open, plain, boxRef, className, style, children, ...rest }: { open: boolean; plain?: boolean; boxRef?: RefObject<HTMLDivElement | null>; children?: ReactNode } & Omit<HTMLAttributes<HTMLDivElement>, "children">) {
  const life = usePresence(open, MOTION.menuOut);
  const own = useRef<HTMLDivElement>(null);
  const me = boxRef ?? own;
  useFieldBack(me, open, life.closing);
  const at = useRef(style);
  if (open) at.current = style;
  if (!life.mounted) return null;
  return (
    <div {...rest} ref={me} className={cx("lc-over", className)} style={at.current} data-plain={plain || undefined} data-closing={life.closing || undefined} inert={life.closing || rest.inert || undefined} aria-hidden={life.closing || undefined} onTransitionEnd={life.onEnd}>
      <Held hold={life.closing}>{life.closing ? null : children}</Held>
    </div>
  );
}

/** ui.tsx's Parting for a part that fills its place, or stands centred on it: taken away by its owner while it shows, a picture of it fades there and nothing shrinks. Drawn inside it. */
export function Fades({ of, ms = MOTION.menuOut }: { of: RefObject<HTMLElement | null>; ms?: number }) {
  const el = useRef<HTMLElement | null>(null);
  useEffect(() => void (el.current = of.current), []);
  useLayoutEffect(
    () => () => {
      const into = el.current?.parentElement;
      if (el.current && into) partingOf(el.current, ms, { into, put: (picture) => picture });
    },
    [],
  );
  return null;
}

/**
  What opens over a surface's foot (the Browser's console, the Device's log). It slides up from behind the foot over what is
  above, and only once it stands does it take its room from it, under itself, so nothing is seen to jump; shut, the room goes
  back first and it slides away. A page above it is laid out once each way, not on every frame of the move.
*/
export function PaneDrawer({ open, children }: { open: boolean; children: ReactNode }) {
  const life = usePresence(open, MOTION.fold);
  const me = useRef<HTMLDivElement>(null);
  // There as the surface opens, it is simply there; and under Reduce motion nothing slides.
  const [moving, setMoving] = useState(false);
  const [was, setWas] = useState(open);
  if (was !== open) {
    setWas(open);
    setMoving(!prefersReducedMotion());
  }
  const run = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const el = me.current;
    if (!moving || !el) return;
    // Turned round halfway, it goes on from where it is.
    const now = run.current?.playState === "running" ? getComputedStyle(el).translate : open ? "0 100%" : "0 0";
    run.current?.cancel();
    const a = el.animate([{ translate: now }, { translate: open ? "0 0" : "0 100%" }], { duration: open ? MOTION.fold : MOTION.sheetOut, easing: open ? SETTLE : EASE_IN, fill: "forwards" });
    run.current = a;
    a.onfinish = () => {
      setMoving(false);
      if (open) a.cancel();
      else life.onEnd({ target: el, currentTarget: el });
    };
  }, [open, moving]);
  if (!life.mounted || (life.closing && !moving)) return null;
  return (
    <div className="lc-drawer" data-moving={moving || undefined} inert={life.closing || undefined} aria-hidden={life.closing || undefined}>
      <div ref={me}>
        <Held hold={life.closing}>{life.closing ? null : children}</Held>
      </div>
    </div>
  );
}

/**
  Something that opens under what was pressed in a list (a comment box on a line, a question just asked): it unrolls as it is
  put there and folds away before it goes, on the app's fold (app.css .lc-unfold). `still`: it was there already, so it is
  simply open. ui.tsx's Unfold is for a part whose place is always there; this one's place comes and goes with it.
*/
export function PaneFold({ open, still = false, children }: { open: boolean; still?: boolean; children: ReactNode }) {
  const life = usePresence(open, MOTION.fold);
  const there = useRef(still);
  if (!open) there.current = false;
  const me = useRef<HTMLDivElement>(null);
  useFieldBack(me, open, life.closing);
  if (!life.mounted) return null;
  return (
    <div ref={me} className="lc-unfold" data-open={open || undefined} data-still={there.current || undefined}>
      <div className="lc-fold">
        <div inert={life.closing || undefined} aria-hidden={life.closing || undefined}>
          <Held hold={life.closing}>{life.closing ? null : children}</Held>
        </div>
      </div>
    </div>
  );
}

/** A bare tick box (Changes' Viewed): its name only in its tooltip and for a screen reader. */
export function PaneCheck({ checked, label, onChange }: { checked: boolean; label: string; onChange: (checked: boolean) => void }) {
  return (
    <button type="button" role="checkbox" className="lc-pane-check l-focus" aria-checked={checked} aria-label={label} title={label} onClick={() => onChange(!checked)}>
      <I.check size={12} />
    </button>
  );
}

/**
  A surface's foot, 48px with a hairline over it, only when there is something to do: where things stand on
  the left (`say`), the buttons on the right (`children`, PaneButton), at most one of them ink, and last.
*/
export function PaneFoot({ say, children, className }: { say?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cx("lc-pane-foot", className)}>
      <span className="lc-pane-say">{say}</span>
      {children}
    </div>
  );
}

/** A foot's button, 28 high: quiet, or `ink` for the one main action of the surface, in the red primary (board 1). */
export function PaneButton({ ink, icon, children, className, ...rest }: { ink?: boolean; icon?: ReactNode; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={cx("lc-pane-btn l-focus", className)} data-ink={ink || undefined}>
      {icon}
      {children}
    </button>
  );
}

/**
  The one empty or waiting state of every surface: an icon, what is missing, a line on how to fill it, and at
  most one action. (Surfaces.tsx's SurfaceNote is this part.) `loading`: what it waits for is on its way
  ("Reading the findings"), so its title shimmers as the app's other waits do, with no icon. In the panel a surface
  showing only this draws no bar over it, and its one action is the note's button (board 4 topic 4): every such
  note starts on the same line (app.css), so going from one empty surface to another nothing jumps.
*/
export function PaneNote({ icon, title, children, action, loading }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode; loading?: boolean }) {
  return (
    <div className="lc-panel-empty" aria-busy={loading || undefined}>
      {!loading && icon}
      {loading ? <b className="l-shimmer">{title}</b> : <b>{title}</b>}
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
