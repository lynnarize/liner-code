/*
  Board 2, "Shell and Home", the sidebar's part (Phase B of the 2026-12-04 polish build): every state wears its own mark in the
  sidebar's rows, its cards and ⌘K, a stopped one its grey middle row; one sidebar scale (places, titles and folder names
  13/500, second lines 12, one heading 12/500 in the third ink, one tag, 24 small buttons at the row corner, rows 44 high and 2
  apart); and with the sidebar hidden, New and Search stay in the header beside Show the sidebar, with an amber dot while
  something needs you. Read from the stylesheet and the parts' source as written, and the marks from the session logic itself.
  Run with `node --test engine/test/polish-b-sidebar.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { markStateOf } from "../../ui/src/app/session-state.ts";
import { QUIET_MARKS } from "../../ui/src/app/side-folders.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const css = src("app.css").replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^()]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
// The value the last block for a selector sets, as the page would end up with it.
const one = (selector: string, property: string) => blocks(selector).map((b) => value(b, property)).filter((v) => v !== undefined).at(-1);
const t = (more: Partial<Thread> = {}): Thread => ({ id: "t", projectId: "p", title: "Work", agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });

test("A stopped session wears its own sign in every list and in ⌘K, and its words say Stopped, never Finished", () => {
  const stopped = t({ stopped: true });
  assert.equal(markStateOf(stopped), "stopped");
  assert.equal(markStateOf(stopped, { looking: true }), "stopped", "an opened stopped session lost its mark");
  assert.ok(QUIET_MARKS.has("stopped"));
  // One sign at every row's end, and the same in ⌘K (the rail, 2026-12-22): an outlined square for one that was stopped.
  assert.match(src("SideList.tsx"), /stopped: I\.stopped,/);
  assert.match(src("SideList.tsx"), /export function SessionMark[\s\S]*?<SideSign state=\{mark\}/);
  assert.match(src("SideList.tsx"), /return \{ text: t\.stopped \? "Stopped" : "Finished" \};/);
  // The middle row in grey: the quietest mark, halted and not news.
  assert.equal(one('.lc-mk[data-s="stopped"]', "color"), "var(--l-ink-3)");
});

test("A working session's plan is on its hover card, its running step in the live blue its Working mark wears", () => {
  // It left the row with the rail (2026-12-22): a row is its title and what is happening.
  assert.match(src("Sidebar.tsx"), /<span className="lc-sbc-steps">\s*<StepSquares steps=\{t\.steps\} \/>/);
  assert.equal(one('.lc-sb-mt > [data-s="cur"]', "background"), "var(--lc-blue)", "the running step is still the progress yellow");
  assert.equal(one(".lc-sb-mt > i", "width"), "3px");
  assert.equal(one(".lc-sb-mt", "gap"), "1px");
  // A row's answers are still under its words, the first the one main button in the action red.
  assert.match(src("SideCards.tsx"), /data-kind=\{c\.primary \? "accent" : ask\.kind !== "question" \? "ghost" : undefined\}/);
});

test("The lists keep one type scale: rows' titles and bots' names 14, second lines 12, projects 13/600 in their colour, pages 13/500, and one heading in the name's type", () => {
  // The rail's board (2026-12-22): titles a step up to 14 (400, and 500 for a live one), so the two lines of a row stand apart by size.
  assert.equal(one(".lc-sb-place", "font-size"), "13px");
  assert.equal(one(".lc-sb-place", "font-weight"), "500");
  for (const sel of [".lc-sb-ln-t", ".lc-sb-bot-n"]) assert.equal(one(sel, "font-size"), "var(--lc-t-read)", `${sel} is not 14`);
  assert.equal(one(".lc-sb-ln[data-live] .lc-sb-ln-t", "font-weight"), "500");
  for (const sel of [".lc-sb-ln-s", ".lc-sb-bot-s", ".lc-sb-more"]) assert.ok(blocks(sel).some((b) => value(b, "font-size") === "var(--lc-t-meta)"), `${sel} is not 12`);
  // A project's, a group's and a status's name are one kind of label.
  for (const sel of [".lc-sb-fd-n", ".lc-sb-bh"]) {
    assert.equal(one(sel, "font-size"), "var(--lc-t-ui)", `${sel} is not 13`);
    assert.equal(one(sel, "font-weight"), "600", `${sel} is not 600`);
  }
  assert.equal(one(".lc-sb-vw", "font-family"), "var(--lc-font-name)");
  assert.equal(one(".lc-sb-vw", "font-weight"), "600");
  // Nothing in the lists' own rules is set at 11.5, 12.5, 13.5 or 14 by a number (the tile's 8.5 letters and the heading's 15 stay).
  const odd = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.lc-(sb|sl)-/.test(m[1]) && /font-size:\s*(11\.5|12\.5|13\.5|14)px/.test(m[2])).map((m) => m[1].trim());
  assert.deepEqual(odd, [], "a rule of the lists is off the scale");
});

test("A list's small buttons are 24 at the row corner, a row's with a 14px icon", () => {
  // The heading's amber count is Inbox's dot since the rail (2026-12-22), and its own words are 28 high in the name's type.
  assert.equal(one(".lc-badge", "height"), "18px");
  assert.equal(one(".lc-badge", "border-radius"), "var(--lc-r-pill)");
  for (const sel of [".lc-sb-a", ".lc-sb-lopt", ".lc-sb-lab .lc-ib"]) {
    assert.equal(one(sel, "height"), "24px", `${sel} is not 24`);
    assert.equal(one(sel, "border-radius"), "var(--lc-r-row)", `${sel} keeps a corner of its own`);
  }
  assert.equal(one(".lc-sb-a > svg", "width"), "14px");
  assert.equal(one(".lc-sb-places", "gap"), "0");
});

// A row is 46 high whatever it says (the rail, 2026-12-22): rail.test.ts adds up its lines.

// No page draws its own Show the sidebar: the window's four buttons stand in its top row, and Inbox's dot says what needs you (the rail, 2026-12-22): rail.test.ts.
