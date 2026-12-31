/*
  The parts board 1 ("One system", 2026-12-04) asks every screen to draw the same way: the chip, the empty state, the page
  header, the dialog, the confirm for what can't be undone and the two-press button for what can. The tag (Tag), the
  state mark (StateMark) and the picked look (.lc-choice) are the others, in ui.tsx, icons.tsx and system.css. Each part is
  one component with one set of rules (system.css), so a screen drops it in and stops drawing its own. Numbers are board
  1's: corners, type and heights are the tokens at the top of app.css.
*/
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import { I } from "./icons";
import { closeSheet, openSheet, useSheetParting } from "./sheet";
import { POP_W } from "./menu-place";
import { AskWords, useConfirm } from "./ui";

export { Tag, type TagTone } from "./ui";

/**
  What a chip shows inside its button: a 14 icon, the words, a count in the fourth ink and a 12 caret. For a chip that
  opens a menu through Pop, give Pop `triggerClass="lc-chip"` and this as its trigger; Pop marks it open itself.
*/
export function ChipFace({ icon, count, caret, children }: { icon?: ReactNode; count?: ReactNode; caret?: boolean; children?: ReactNode }) {
  return (
    <>
      {icon && <span className="lc-chip-i">{icon}</span>}
      {children}
      {count !== undefined && <span className="lc-chip-n l-num">{count}</span>}
      {caret && <I.caret size={12} className="lc-chip-c" />}
    </>
  );
}

/**
  The one chip (board 2 topic 5): a small choice about what you see, Home's pickers, a list's filters.
  28 high, 13 at 400 in the second ink, 8 at its sides, the row corner; no fill at rest, the wash under the pointer, the
  second wash when it is open or picked (`on`, or the aria-selected a tab sets). `icon` 14, `caret` 12, `count` in the
  fourth ink after the words. Every other button attribute passes through (role="tab" and aria-selected for a tab).
*/
export function Chip({ icon, count, caret, on, className, children, ...rest }: { icon?: ReactNode; count?: ReactNode; caret?: boolean; on?: boolean; className?: string; children?: ReactNode } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">) {
  return (
    <button type="button" {...rest} className={className ? `lc-chip l-focus ${className}` : "lc-chip l-focus"} data-on={on || undefined}>
      <ChipFace icon={icon} count={count} caret={caret}>
        {children}
      </ChipFace>
    </button>
  );
}

/**
  The one empty state (board 2 topic 4): an icon 16 in the fourth ink, what is missing (13 at 500), one line (12, third
  ink) and at most one small button (24). `align` is "center" in a page and "left" in a list or the sidebar. Under a
  search field give it no icon: the field already says it is a search (the owner's choice 6), and the action is the way
  back ("Clear the search").
*/
export function Empty({ icon, title, line, action, align = "center", className }: { icon?: ReactNode; title: ReactNode; line?: ReactNode; action?: { label: ReactNode; onClick: () => void; icon?: ReactNode }; align?: "center" | "left"; className?: string }) {
  return (
    <div className={className ? `lc-empty ${className}` : "lc-empty"} data-align={align} role="status">
      {icon && (
        <span className="lc-empty-i" aria-hidden>
          {icon}
        </span>
      )}
      <b className="lc-empty-t">{title}</b>
      {line && <span className="lc-empty-l">{line}</span>}
      {action && (
        <button type="button" className="lc-btn lc-empty-b" data-size="sm" onClick={action.onClick}>
          {action.icon}
          {action.label}
        </button>
      )}
    </div>
  );
}

/**
  The empty state of a list beside the rail (Sessions and its put-away places, Design, Security): a row drawn as the list would
  have it, with another behind it, over the same words, in the middle of the list's free height. `mark` is what stands before the
  row's lines: the list's own icon, or a session's grey dot when left out. Never New's icon, which stands right above.
*/
export function EmptyList({ mark, title, line }: { mark?: ReactNode; title: ReactNode; line?: ReactNode }) {
  const row = (
    <span className="lc-ghost">
      <span className="lc-ghost-m">{mark ?? <i />}</span>
      <span className="lc-ghost-l" />
    </span>
  );
  return <Empty className="lc-sb-none" icon={row} title={title} line={line} />;
}

/**
  The one page header (board 2 topic 3): the 44 top row every page starts with, its title 13 at 500 in ink 16 from the
  sheet's edge, what it counts after it in the fourth ink ("6 open in 3 projects"). `lead` goes before the title (Show the
  sidebar while it is hidden, a project's tile); `children` are the page's own controls, at the row's right end, 28 high.
  The row moves the window where nothing else is (data-drag), as every top row does. `plain` draws the title as words, not
  a heading, for a page whose own heading is its one h1 (Home's question).
*/
export function PageHead({ title, count, lead, children, className, plain }: { title: ReactNode; count?: ReactNode; lead?: ReactNode; children?: ReactNode; className?: string; plain?: boolean }) {
  return (
    <header className={className ? `lc-top lc-phead ${className}` : "lc-top lc-phead"} data-drag>
      {lead}
      {plain ? <span className="lc-phead-t">{title}</span> : <h1 className="lc-phead-t">{title}</h1>}
      {count !== undefined && count !== null && count !== "" && <span className="lc-phead-n">{count}</span>}
      <span className="lc-grow" data-drag />
      {children && <span className="lc-phead-end">{children}</span>}
    </header>
  );
}

/**
  Closes the dialog the button is in with the fade Cancel has, then calls the dialog's `onClose`, and then `then`: the step that
  takes the page under it away (back to the list a thing was removed from), which waits until the scrim has gone.
*/
export type Done = (then?: () => void) => void;
/**
  A dialog's main button: its words, what it does, and whether it is the danger kind (a delete) rather than the action colour.
  `onClick` is handed `done`. Call it at once where the thing can be sent off (`(done) => (send(), done())`), or once it worked
  where a failure must keep the form (`(done) => void save().then(() => done(), fail)`), and don't call `onClose` as well. After
  `done` the button takes no second press. One that ignores `done` works as it always has.
*/
export type DialogAction = { label: ReactNode; onClick: (done: Done) => void; disabled?: boolean; danger?: boolean };

/**
  The one dialog (board 5 topic 1): the card corner (12; the Settings sheet alone keeps 16), on the one scrim. Its head is
  the title (16 at 600) at the top left with one 13 line under it (`description`) and the close button (28, a 16 icon) at
  the top right; the body is 24 in at the sides; the foot sits under a hairline: `summary` at its left in 12 (or `aside`,
  a quiet action such as "Archive instead"), then Cancel and the primary at its right, both 32, never full width. Leave
  `primary` out for a dialog that only shows something (its Cancel then says Close). `actions` replaces Cancel and the
  primary where a dialog needs its own.
  It opens with the app's sheet motion and leaves through it (sheet.ts): Escape, a press on the scrim, the ×, and Cancel
  all fade it out and then call `onClose`, which should stop rendering it or set `open` false. Setting `open` false from
  outside fades it out too. `width` is its width at most (440 unless said), less in a narrow window. `locked` holds it
  open while what it started is under way (sessions on their way in): Escape, the scrim, the × and Cancel do nothing then.
  The main button closes it through `done` (DialogAction), and so can anything in `actions`, `aside` or the body given as a function (Enter in its last field).
  A caller that simply stops drawing it is covered too: a picture of it finishes the fade over a page that is live already.
*/
export function Dialog({ open = true, onClose, title, description, children, summary, aside, primary, cancel, actions, width = 440, locked, className }: { open?: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children?: ReactNode | ((done: Done) => ReactNode); summary?: ReactNode; aside?: ReactNode | ((done: Done) => ReactNode); primary?: DialogAction; cancel?: ReactNode; actions?: ReactNode | ((done: Done) => ReactNode); width?: number; locked?: boolean; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  // A press that starts on the scrim and ends on it, not a drag out of a field that lets go over it.
  const pressedOutside = useRef(false);
  const id = useId();
  // Set while the dialog closes by our own hand, so its close event is known from one the browser makes by itself.
  const ours = useRef(false);
  // Set once `done` was called, so a second press or Enter during the fade doesn't do the thing twice.
  const doing = useRef(false);
  useSheetParting(ref);
  useEffect(() => {
    if (!open) return void ((ours.current = true), closeSheet(ref.current));
    ours.current = false;
    openSheet(ref.current);
    doing.current = false;
    // The modal gives the focus to its first control, the ×; a confirm hands it to its safe button instead (data-autofocus).
    ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [open]);
  const leave = () => !locked && ((ours.current = true), closeSheet(ref.current, onClose));
  // The thing is done: the same way out, `locked` or not, since what held it open has ended.
  const done: Done = (then) => {
    const d = ref.current;
    doing.current = true;
    // Already leaving by Cancel or Escape: that exit calls onClose, and the step after it still has to follow.
    if (d?.hasAttribute("data-closing")) return void (then && d.addEventListener("close", () => then(), { once: true }));
    ours.current = true;
    closeSheet(d, () => (onClose(), then?.()));
  };
  // A second Escape soon after one we held back closes the dialog without asking (the browser's rule against pages that trap
  // Escape), and nothing of ours runs: a locked dialog opens again at once, any other is told it is closed.
  const closedByBrowser = () => {
    if (ours.current) return void (ours.current = false);
    if (locked) ref.current?.showModal();
    else onClose();
  };
  return (
    <dialog
      ref={ref}
      onClose={closedByBrowser}
      className={className ? `lc-sheet lc-dlg ${className}` : "lc-sheet lc-dlg"}
      style={{ "--lc-dlg-w": `${width}px` } as CSSProperties}
      aria-labelledby={`${id}-t`}
      aria-describedby={description ? `${id}-d` : undefined}
      onCancel={(e) => (e.preventDefault(), leave())}
      onPointerDown={(e) => (pressedOutside.current = e.target === ref.current)}
      onClick={(e) => e.target === ref.current && pressedOutside.current && leave()}
    >
      <div className="lc-sheet-frame lc-dlg-frame">
        <div className="lc-dlg-head">
          <div className="lc-dlg-words">
            <h2 id={`${id}-t`} className="lc-dlg-t">
              {title}
            </h2>
            {description && (
              <p id={`${id}-d`} className="lc-dlg-d">
                {description}
              </p>
            )}
          </div>
          <button type="button" className="lc-ib l-focus lc-dlg-x" aria-label="Close" onClick={leave}>
            <I.close size={16} />
          </button>
        </div>
        {children && <div className="lc-dlg-body">{typeof children === "function" ? children(done) : children}</div>}
        <div className="lc-dlg-foot">
          {(typeof aside === "function" ? aside(done) : aside) ?? <span className="lc-dlg-sum">{summary}</span>}
          <span className="lc-grow" />
          {(typeof actions === "function" ? actions(done) : actions) ?? (
            <>
              <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" data-autofocus={primary?.danger || undefined} onClick={leave}>
                {cancel ?? (primary ? "Cancel" : "Close")}
              </button>
              {primary && (
                <button type="button" className="lc-btn" data-kind={primary.danger ? "danger" : "accent"} data-size="lg" disabled={primary.disabled} onClick={() => !doing.current && primary.onClick(done)}>
                  {primary.label}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}

/**
  The small card for a delete that can't be undone, in the pop-ups' one shape and width in the middle of the window, over the scrim (the owner's choice 2): a session's Delete, Archive's Delete, a
  project's Remove, which deletes its sessions. The one dialog with no body: its title asks ("Delete “Fix the tide
  time”?"), its line says what goes and what stays, Cancel is the safe way and has the focus (`keep`, "Keep it" unless
  said), and the danger button does it (`confirm`, "Delete for good"). `instead` is a gentler way at the foot's left
  ("Archive instead"). Both are handed `done` (DialogAction), which closes it with Cancel's fade. Anything you can get back asks with TwoPress instead.
*/
export function ConfirmDialog({ open = true, title, description, confirm = "Delete for good", keep = "Keep it", instead, onConfirm, onClose }: { open?: boolean; title: ReactNode; description: ReactNode; confirm?: ReactNode; keep?: ReactNode; instead?: { label: ReactNode; onClick: (done: Done) => void }; onConfirm: (done: Done) => void; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      className="lc-cfm"
      width={POP_W}
      cancel={keep}
      primary={{ label: confirm, onClick: onConfirm, danger: true }}
      aside={
        instead &&
        ((done) => (
          <button type="button" className="lc-btn lc-cfm-instead" data-kind="ghost" data-size="lg" onClick={() => instead.onClick(done)}>
            {instead.label}
          </button>
        ))
      }
    />
  );
}

/**
  The two-press button (the owner's choice 2) for a remove you can get back: a key, Archive, a worktree whose branch stays.
  The first press arms it in place, turning its words into the consequence (`sure`: "Remove the key?") in the danger
  look; a second press does it. It disarms after 4 seconds (confirm.ts CONFIRM_LAPSE) or when the focus leaves it, and
  the second click of a double-click never counts (CONFIRM_SETTLE). `size` is the button's (24 small, 28, 32 large);
  at rest it is a ghost button, or `kind` says otherwise.
*/
export function TwoPress({ sure, onConfirm, children, size, kind = "ghost", icon, disabled, title, className }: { sure: ReactNode; onConfirm: () => void; children: ReactNode; size?: "sm" | "lg"; kind?: "ghost" | "secondary"; icon?: ReactNode; disabled?: boolean; title?: string; className?: string }) {
  const c = useConfirm();
  return (
    <button
      type="button"
      className={className ? `lc-btn lc-twopress ${className}` : "lc-btn lc-twopress"}
      data-kind={c.asked ? "danger" : kind}
      data-size={size}
      data-armed={c.asked || undefined}
      disabled={disabled}
      title={title}
      aria-live="polite"
      onBlur={c.reset}
      onClick={() => c.press(onConfirm)}
    >
      {!c.asked && icon}
      <AskWords asked={c.asked}>{c.asked ? sure : children}</AskWords>
    </button>
  );
}
