/*
  One choice from a list, as a box in a form or at a row's end: 30 high, the field's corner, a hairline edge and a small caret at its right (app.css, .lc-sel).
  Its list is one of the app's pop-ups (a Pop): the one shape and width, in the layer above the window, out of its box and back into
  it, over a dialog when it is in one, the pick ticked at its end. No list in the app is the system's own.
  By the keyboard as a list in a form always was: ↓ or ↑ opens it, typing goes to a name (and opens it there), Enter or space picks, Escape
  leaves it as it was, and a screen reader hears what it chooses and what is chosen.
*/
import { Fragment, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cx } from "@liner/lib/hooks";
import { feedback } from "@liner/lib/feedback";
import { I } from "./icons";
import { typedRow } from "./menu-keys";
import { PanelHead, Pop, Row, Sep } from "./ui";

export type SelectOption = {
  value: string;
  label: string;
  /** A quiet line under the name, about thirty letters. */ hint?: string;
  /** Rows of one group stand together under its name. */ group?: string;
  /** A mark or an icon before the name, 16. */ icon?: ReactNode;
  /** A short grey value at the row's end. */ end?: ReactNode;
  disabled?: boolean;
};

/**
  `name` is what it chooses, for a screen reader; the pick is read after it. `width` is its box's (196 in Settings' rows); without one it is as wide
  as what it stands in. Its list is every pop-up's width and hangs from the box's right edge when the box has a width of its own, else
  from its left (`align` says otherwise). `plain` leaves the box's look to its caller's own `boxClass` (the design inspector's fields).
  `prefix` is a short word before the pick, inside the box ("Weight").
*/
export function Select({ name, options, value, onValueChange, placeholder = "Choose…", width, align, className, boxClass, plain, prefix, disabled, invalid, title }: { name: string; options: SelectOption[]; value?: string; onValueChange?: (value: string) => void; placeholder?: string; width?: number; align?: "start" | "end"; className?: string; boxClass?: string; plain?: boolean; prefix?: string; disabled?: boolean; invalid?: boolean; title?: string }) {
  const chosen = options.find((o) => o.value === value);
  const typed = useRef({ words: "", at: 0 });
  // Where the keyboard starts as it opens: the pick, or the name typed at the closed box.
  const [start, setStart] = useState<string>();
  const words = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key.length !== 1 || e.key === " " || e.metaKey || e.ctrlKey || e.altKey) return undefined;
    // Letters typed within a breath of each other are one name to look for.
    typed.current = { words: (e.timeStamp - typed.current.at < 700 ? typed.current.words : "") + e.key.toLowerCase(), at: e.timeStamp };
    return typed.current.words;
  };
  const jump = (e: React.KeyboardEvent<HTMLElement>) => {
    const said = words(e);
    if (said === undefined) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[role^='menuitem']:not(:disabled)")];
    rows[typedRow(rows.map((r) => r.querySelector("b")?.textContent ?? ""), rows.indexOf(document.activeElement as HTMLElement), said)]?.focus();
  };
  return (
    <div
      className={cx("lc-selw", className)}
      style={width === undefined ? undefined : ({ width } as CSSProperties)}
      onKeyDown={(e) => {
        const t = e.target as HTMLElement;
        if (disabled || t.getAttribute("aria-expanded") !== "false" || !e.currentTarget.contains(t)) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") return void (e.preventDefault(), t.click());
        const said = words(e);
        if (said === undefined) return;
        const open = options.filter((o) => !o.disabled);
        const at = typedRow(open.map((o) => o.label), open.findIndex((o) => o.value === value), said);
        if (at >= 0) (e.preventDefault(), setStart(open[at].value), t.click());
      }}
    >
      <Pop
        label={`${name}: ${chosen?.label ?? placeholder}`}
        menu
        align={align ?? (width === undefined ? "start" : "end")}
        triggerClass={cx("lc-sel", boxClass)}
        triggerAttrs={{ "data-plain": plain || undefined, "data-bad": invalid || undefined, title }}
        disabled={disabled}
        // What was typed at the box is spent once its list has opened or shut: the next letter starts a new name.
        onOpenChange={(o) => ((typed.current = { words: "", at: 0 }), !o && setStart(undefined))}
        trigger={
          <>
            {prefix && (
              <span className="lc-sel-p" aria-hidden>
                {prefix}
              </span>
            )}
            {chosen?.icon && <span className="lc-sel-i">{chosen.icon}</span>}
            <span className="lc-sel-v" data-placeholder={!chosen || undefined}>
              {chosen?.label ?? placeholder}
            </span>
            <I.chevD size={12} className="lc-sel-c" />
          </>
        }
      >
        {(close) => (
          <div onKeyDown={jump}>
            {options.map((o, i) => (
              <Fragment key={o.value}>
                {i > 0 && o.group !== options[i - 1].group && <Sep />}
                {o.group && o.group !== options[i - 1]?.group && <PanelHead>{o.group}</PanelHead>}
                <Row title={o.label} icon={o.icon} end={o.end} disabled={o.disabled} first={o.value === (start ?? chosen?.value)} note={o.hint} keepNote={Boolean(o.hint)} on={o.value === chosen?.value} onPick={() => (onValueChange?.(o.value), feedback.play("tick", 4), close())} />
              </Fragment>
            ))}
          </div>
        )}
      </Pop>
    </div>
  );
}
