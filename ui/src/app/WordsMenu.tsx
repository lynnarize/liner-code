/*
  The menu of a right-click on words, or in a field: the app's own, in the shape of all its others, where the system drew one of its
  own look. The shell says what can be done and does it (bridge.ts words); the page draws the rows. Cut, paste and a spelling go to whatever
  has the keyboard, so a field keeps it all the while (keep-field.ts): many save and close as they lose it. For words of the page the menu has
  the keyboard as any other does, and it and what was picked out are put back before the shell is asked. In a browser (dev) the browser's own
  menu comes up as ever. Mounted once in each window.
*/
import { Fragment, useEffect, useRef, useState } from "react";
import { bridge } from "./bridge";
import { shortcutOf } from "./keymap";
import { I } from "./icons";
import { inText } from "./menu-keys.ts";
import * as os from "./os";
import { ContextMenu, Row, Sep } from "./ui";
import { placeOf, wordsGroups, type WordsAsk, type WordsPlace, type WordsRow } from "./words-menu.ts";

const ICON = { learn: I.plus, cut: I.cut, copy: I.copy, paste: I.paste, all: I.selectAll, ask: I.quote, find: I.search, link: I.link, book: I.book, inspect: I.code } as const;

/** Where the keyboard was as the menu came up; what of the page was picked out, and the way back to both. `keep`: it was in the field pressed, and stays there. */
type Was = { focus: HTMLElement | null; keep: boolean; ranges: Range[]; words: string };
function whereNow(field: boolean): Was {
  const el = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const sel = window.getSelection();
  // Words picked in the page and not in a field: a field may still have the keyboard then (the message box keeps it), and is not what is asked about.
  return { focus: el, keep: field && inText(el), ranges: sel ? Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i).cloneRange()) : [], words: sel?.toString().trim() ?? "" };
}
function putBack(was: Was) {
  was.focus?.focus({ preventScroll: true });
  const sel = window.getSelection();
  if (!sel || !was.ranges.length) return;
  sel.removeAllRanges();
  for (const r of was.ranges) sel.addRange(r);
}

export function WordsMenu() {
  const [open, setOpen] = useState<{ ask: WordsAsk; place?: WordsPlace } | null>(null);
  const was = useRef<Was | null>(null);
  useEffect(
    () =>
      bridge.words.on((ask) => {
        was.current = whereNow(ask.field);
        setOpen({ ask, place: placeOf(window.getSelection()?.anchorNode ?? null) });
      }),
    [],
  );
  const pick = (r: WordsRow) => {
    const { ask, place } = open!;
    const before = was.current;
    setOpen(null);
    // The field never lost the keyboard, nor its marks or what is picked out in it. Where it did after all, what was meant for it goes nowhere else.
    if (before?.keep) return void ("act" in r && document.activeElement === before.focus && bridge.words.pick(ask.id, r.act, r.at));
    // Once the menu has given the keyboard back: what the shell does goes to what has it.
    requestAnimationFrame(() => {
      if (before) putBack(before);
      if ("act" in r) return bridge.words.pick(ask.id, r.act, r.at);
      if (r.here === "ask") place?.ask?.(before?.words ?? "");
      else place?.find?.();
    });
  };
  return (
    <ContextMenu at={open ? { x: open.ask.x, y: open.ask.y } : null} label="What to do with the words" keep={was.current?.keep} onClose={() => setOpen(null)}>
      {() =>
        open &&
        wordsGroups(open.ask, open.place).map((g, i) => (
          <Fragment key={i}>
            {i > 0 && <Sep />}
            {g.map((r) => {
              const Icon = r.icon && ICON[r.icon];
              const keys = r.keys === "find" ? shortcutOf("find") : r.keys;
              return <Row key={r.title} title={r.title} icon={Icon && <Icon size={16} />} end={keys ? os.keys(keys) : undefined} disabled={r.off} onPick={() => pick(r)} />;
            })}
          </Fragment>
        ))
      }
    </ContextMenu>
  );
}
