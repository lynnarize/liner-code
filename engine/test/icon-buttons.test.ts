/*
  Icon buttons draw their icon at 16px across the app (the owner's ask, 2026-11-28): a button whose only
  content is an icon asks for `size={16}`, in every face, Settings, the panel, the session header, the message box, the
  details card, the Library and pop-ups. The size is asked for in the source, never shrunk by CSS, because the icon wrappers
  set the stroke from it (icons.tsx). A stylesheet can't say what a button holds, so this reads the .tsx sources.
  Run with `node --test engine/test/icon-buttons.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../ui/src/app/", import.meta.url));
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []));

/*
  The icon-only buttons that keep a smaller icon on purpose, each named by its file and a piece of its opening tag:
  - chip and tab crosses in buttons under 24px, where a 16px cross would crowd the chip or tab, and Stop comparing's
    cross in the 20px head over a compared frame (design/build.css);
  - disclosure chevrons, which are glyphs beside a row's words, not icons (a tree's twisty, a card's or a section's
    fold, the details card's ›, a split button's arrow);
  - a checkbox's tick, which is a state mark;
  - the info mark set in the Add-ons page's opening sentence, an inline glyph in text;
  - the model picker's stars, icons inside a menu's rows (14, as the lean menus have them);
  - the details card's buttons, which draw at 14 as the card is one of the lean, menu-like surfaces (lean-menus.test.ts);
  - Routines, switched off on purpose (ROUTINES_ON) and left as they are.
  Send is not here: since Stop can carry its clock (lit sheets, 2026-12-12) it holds words as well as its marks, so the scan
  no longer counts it as icon-only.
*/
const KEPT: [file: string, mark: string][] = [
  // The × of the card of what a release brings, in a circle of 22 on its picture, as the owner's board of 2026-12-29 draws it.
  ["NotesCard.tsx", 'className="lc-nc-x l-focus"'],
  // The import's round close buttons and the × on a row of the folder menu, at the sizes the owner's boards of 2026-12-28 draw them.
  ["ImportCard.tsx", 'className="lc-im-x l-focus"'],
  ["FolderMenu.tsx", 'className="lc-fm-x l-focus"'],
  // Stop on a row of the menu bar's panel, in a button of 24, as small as the rest of that compact list (2026-12-29).
  ["tray/TrayPanel.tsx", "lc-mbar-stop"],
  ["Composer.tsx", "aria-label={clear.label}"],
  ["Composer.tsx", "aria-label={`Remove ${file.name}`}"],
  ["design/Dock.tsx", "aria-label={`Leave ${nameOf(x.frame, x.node)} out`}"],
  // The same chip in the message box's picture mode (Pictures.tsx PictureAsk): its cross as small as the dock's.
  ["design/Pictures.tsx", "aria-label={`Leave ${name} out`}"],
  ["AgentDialog.tsx", "lc-ad-x"],
  ["design/Compare.tsx", 'aria-label="Stop comparing"'],
  ["Switcher.tsx", "lc-ptab-x"],
  // The Design panel's tab row is Code's (dock.css .lc-ptab-x): its × as small as Code's.
  ["design/panel/Panel.tsx", "lc-ptab-x"],
  ["Terminal.tsx", "lc-terms-x"],
  ["Pane.tsx", "lc-pane-fold"],
  ["Crew.tsx", "lc-ccard-fold"],
  ["design/Layers.tsx", "ld-ly-tw"],
  // The session's list folds and opens by a double arrow, smaller than the rows' own icons beside it (2026-12-26).
  ["OnSession.tsx", "lc-on-fd"],
  ["OnSession.tsx", "lc-on-big"],
  // Folded, the list's icons are its rows' own 18 (the owner, 2026-12-28).
  ["OnSession.tsx", 'triggerClass="lc-on-b"'],
  ["AddonsPage.tsx", "lc-ao-split-more"],
  ["Inbox.tsx", "lc-ibx-split-more"],
  ["Ask.tsx", "lc-dask-arrow"],
  ["Pane.tsx", "lc-pane-check"],
  ["Models.tsx", "lc-pk-star"],
  // Add a tool at the foot of the picker's rail: 14 as the tools' marks above it are (polish-composer's rail rule).
  ["Routines.tsx", 'aria-label="Open it on GitHub"'],
  // The Pull requests and Issues search's × in its 20px button (polish SHELL-07, 2026-12-04).
  ["worklists-parts.tsx", "lc-wl-clear"],
  // New bot: the cross that takes a role off, in the 16px button on its chip (2026-12-22).
  ["bots/NewBot.tsx", "lc-nb-rx"],
  // Buttons in a card are 24 with 14px icons (board 3 topic 5, 2026-12-05): a queued message's own and an error's Copy.
  ["Composer.tsx", 'aria-label="Steer" title="Steer it into this turn now"'],
  ["Composer.tsx", 'aria-label="Move up" onClick={() => setQueue('],
  ["Composer.tsx", 'aria-label="Move down" onClick={() => setQueue('],
  ["Composer.tsx", 'title="Edit it in place"'],
  ["Composer.tsx", 'aria-label="Remove"'],
  // Settings (2026-12-25): the small arrow beside a name that puts it back, the caret at a row's end that opens its page, and a robot for each worker at once, a picture at 20.
  ["settings/parts.tsx", "lc-st-back"],
  ["Modes.tsx", "lc-st-link l-focus"],
  ["settings/AgentTools.tsx", "lc-st-link l-focus"],
  ["bots/apps/ComposioRow.tsx", "lc-st-link l-focus"],
  ["Agentic.tsx", 'role="radio" className="l-focus"'],
  // The one Copy button draws its icon and its tick at the size it is given, 16 unless said: an error's, in a card, asks for 14.
  ["ui.tsx", "lc-ib lc-copy l-focus"],
  // The title of a list beside the rail: 18 in buttons of 30, beside words of 16 (the board Titles, 2026-12-28).
  ["TabTitle.tsx", "lc-lt-back"],
  ["TabTitle.tsx", "lc-lt-new"],
  ["TabTitle.tsx", "lc-lt-more"],
  ["ViewMenu.tsx", "lc-lt-view"],
];

// An icon from the app's families (I, N, the Design rail's D) or one handed in as a component (`Icon`, `p.icon`).
const ICON = /<(?:[IND]\.[A-Za-z]+|Icon|[a-z]\w*\.(?:icon|Icon))\b[^<>]*?\/>/g;
// N is drawn on a 20px grid and defaults to 20, so it must ask for 16; the others default to 16.
const at16 = (icon: string) => /\bsize=\{16\}/.test(icon) || (!/\bsize=/.test(icon) && /^<[ID]\./.test(icon));

// The index just past a JSX opening tag that starts at `i`, skipping what is inside braces and quotes.
function tagEnd(s: string, i: number) {
  let depth = 0;
  let quote = "";
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j];
    if (quote) {
      if (c === quote && s[j - 1] !== "\\") quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return { end: j + 1, self: s[j - 1] === "/" };
  }
  return null;
}

// The icons in `inner` if it holds icons and nothing else (an icon, or icons picked by a condition); else null.
function iconsOnly(inner: string) {
  const body = inner.replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  const icons = body.match(ICON) ?? [];
  if (!icons.length) return null;
  const rest = body.replace(ICON, "");
  if (/</.test(rest)) return null;
  // What is left of each expression once its icons are out must be only the condition that picks them
  // ({open ? <I.chevU /> : <I.chevD />}, {on && <I.check />}); anything else ({label}, {asked ? "Remove it" : …}) is words.
  let outside = "";
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] !== "{") {
      outside += rest[i];
      continue;
    }
    let depth = 0;
    let j = i;
    for (; j < rest.length; j++) {
      if (rest[j] === "{") depth++;
      else if (rest[j] === "}" && --depth === 0) break;
    }
    const expr = rest.slice(i + 1, j).trim();
    if (!/^[^?]+\?\s*:\s*$/.test(expr) && !/^[^&]+&&\s*$/.test(expr)) return null;
    i = j;
  }
  return outside.trim() ? null : icons;
}

type Found = { file: string; line: number; open: string; icons: string[] };
function iconButtons() {
  const found: Found[] = [];
  for (const path of walk(root)) {
    const file = relative(root, path).split("\\").join("/");
    const s = readFileSync(path, "utf8");
    const lineOf = (i: number) => s.slice(0, i).split("\n").length;
    for (const m of s.matchAll(/<(button|div|span|a)\b/g)) {
      const t = tagEnd(s, m.index);
      if (!t || t.self) continue;
      const open = s.slice(m.index, t.end);
      if (m[1] !== "button" && !/role="button"/.test(open)) continue;
      // Its closing tag, counting the same tag opened inside it.
      const same = new RegExp(`<${m[1]}\\b|</${m[1]}>`, "g");
      same.lastIndex = t.end;
      let depth = 1;
      let close = -1;
      for (let n = same.exec(s); n; n = same.exec(s)) {
        if (n[0].startsWith("</")) {
          if (--depth === 0) {
            close = n.index;
            break;
          }
        } else if (!tagEnd(s, n.index)?.self) depth++;
      }
      if (close < 0) continue;
      const icons = iconsOnly(s.slice(t.end, close));
      if (icons) found.push({ file, line: lineOf(m.index), open, icons });
    }
    // A pop-up's trigger that is one icon, and a pane head's tool, are icon buttons too (Pop and PaneTool draw the button).
    for (const m of s.matchAll(/<(Pop|PaneTool)\b/g)) {
      const t = tagEnd(s, m.index);
      if (!t) continue;
      const open = s.slice(m.index, t.end);
      const one = open.match(m[1] === "Pop" ? /\btrigger=\{\s*(<[^<>]*?\/>)\s*\}/ : /\bicon=\{\s*(<[^<>]*?\/>)\s*\}/);
      if (one && new RegExp(`^${ICON.source}$`).test(one[1])) found.push({ file, line: lineOf(m.index), open, icons: [one[1]] });
    }
  }
  return found;
}

test("Every icon-only button draws its icon at 16px, but for the few of another size on purpose and named here", () => {
  const found = iconButtons();
  // The scan must see the app's icon buttons at all, or it would pass for the wrong reason.
  assert.ok(found.length > 120, `only ${found.length} icon buttons were found: the scan is broken`);
  const kept = (b: Found) => KEPT.some(([file, mark]) => file === b.file && b.open.includes(mark));
  const small = found.filter((b) => !kept(b) && !b.icons.every(at16)).map((b) => `${b.file}:${b.line} ${b.icons.join(" ")}`);
  assert.deepEqual(small, [], "icon-only buttons whose icon isn't asked for at 16");
});

test("Each icon button of another size is still in the app, so the list of exceptions doesn't outlive them", () => {
  const found = iconButtons();
  const stale = KEPT.filter(([file, mark]) => !found.some((b) => b.file === file && b.open.includes(mark))).map(([file, mark]) => `${file} ${mark}`);
  assert.deepEqual(stale, []);
});
