/*
  One choice from a list, as a field: Liner's Select as the app draws it (app.css, .l-select), its list one of the app's menus.
  Liner's own opens inside the row it is in, so a page's scroller cut it at the edge and a fold cut all of it, and it went in one
  frame. This one is a Pop: in the layer above the window, out of its field and back into it, over a dialog when it is in one.
  Typing jumps to a name, and ↓ or ↑ opens it, as before.
*/
import { Fragment, useRef } from "react";
import "@liner/components/select/options.css";
import "@liner/lib/field.css";
import { cx } from "@liner/lib/hooks";
import { feedback } from "@liner/lib/feedback";
import { PanelHead, Pop, Row } from "./ui";

export type SelectOption = { value: string; label: string; /** A quiet line under the name. */ hint?: string; /** Rows of one group stand together under its name. */ group?: string };

/** `name` is what it chooses, for a screen reader; the pick is read after it. */
export function Select({ name, options, value, onValueChange, placeholder = "Choose…", className }: { name: string; options: SelectOption[]; value?: string; onValueChange?: (value: string) => void; placeholder?: string; className?: string }) {
  const chosen = options.find((o) => o.value === value);
  const typed = useRef({ words: "", at: 0 });
  // Letters typed within a breath of each other are one name to look for.
  const jump = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key.length !== 1 || e.key === " " || e.metaKey || e.ctrlKey || e.altKey) return;
    typed.current = { words: (e.timeStamp - typed.current.at < 700 ? typed.current.words : "") + e.key.toLowerCase(), at: e.timeStamp };
    const { words } = typed.current;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[role^='menuitem']")];
    const from = rows.indexOf(document.activeElement as HTMLElement);
    // One letter goes on to the next name that starts with it; more of them may be the name it is on.
    for (let n = words.length === 1 ? 1 : 0; n <= rows.length; n++) {
      const row = rows[(Math.max(0, from) + n) % rows.length];
      if (row?.textContent?.toLowerCase().startsWith(words)) return row.focus();
    }
  };
  return (
    <div
      className={cx("l-in l-select", className)}
      onKeyDown={(e) => {
        const t = e.target as HTMLElement;
        if ((e.key === "ArrowDown" || e.key === "ArrowUp") && t.getAttribute("aria-expanded") === "false" && e.currentTarget.contains(t)) (e.preventDefault(), t.click());
      }}
    >
      <Pop
        label={`${name}: ${chosen?.label ?? placeholder}`}
        menu
        width="trigger"
        least={options.some((o) => o.hint) ? 240 : 180}
        triggerClass="l-in-box l-trigger"
        trigger={
          <>
            <span className="l-trigger-value" data-placeholder={!chosen || undefined}>
              {chosen?.label ?? placeholder}
            </span>
            <svg viewBox="0 0 16 16" fill="none" aria-hidden className="l-trigger-chev">
              <path d="M5 6.5 8 9.5l3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </>
        }
      >
        {(close) => (
          <div onKeyDown={jump}>
            {options.map((o, i) => (
              <Fragment key={o.value}>
                {o.group && o.group !== options[i - 1]?.group && <PanelHead>{o.group}</PanelHead>}
                <Row title={o.label} first={o.value === chosen?.value} note={o.hint} keepNote={Boolean(o.hint)} on={o.value === chosen?.value} onPick={() => (onValueChange?.(o.value), feedback.play("tick", 4), close())} />
              </Fragment>
            ))}
          </div>
        )}
      </Pop>
    </div>
  );
}
