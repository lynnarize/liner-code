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
import { QUIET_MARKS, stopOf } from "../../ui/src/app/side-folders.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const css = src("app.css").replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^()]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
// The value the last block for a selector sets, as the page would end up with it.
const one = (selector: string, property: string) => blocks(selector).map((b) => value(b, property)).filter((v) => v !== undefined).at(-1);
const t = (more: Partial<Thread> = {}): Thread => ({ id: "t", projectId: "p", title: "Work", agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });

test("A stopped session wears its grey middle row on its folder's line, in a put-away list and in ⌘K, and its words say Stopped, never Finished", () => {
  const stopped = t({ stopped: true });
  assert.equal(markStateOf(stopped), "stopped");
  assert.equal(markStateOf(stopped, { looking: true }), "stopped", "an opened stopped session lost its mark");
  // On a folder's line a quiet row's stop is its mark; ⌘K draws the same stop (SideList.tsx SessionMark goes by stopOf).
  assert.ok(QUIET_MARKS.has("stopped"));
  assert.equal(stopOf({ card: false, mark: "stopped", left: false }), "mark");
  assert.match(src("SideList.tsx"), /export function SessionMark[\s\S]*?const stop = stopOf\(/);
  // A put-away list's row (Settled, Snoozed, Archive) leads its words with the same mark, as it does for the other states.
  const side = src("Sidebar.tsx");
  assert.match(side, /const leadMark = [^\n]*mark === "fresh" \|\| mark === "stopped"\) \? <SideMark state=\{mark\} size=\{12\}/, "a put-away row says Stopped with no mark");
  assert.match(src("SideList.tsx"), /return \{ text: t\.stopped \? "Stopped" : "Finished" \};/);
  // The middle row in grey: the quietest mark, halted and not news.
  assert.equal(one('.lc-mk[data-s="stopped"]', "color"), "var(--l-ink-3)");
});

test("A working card's plan is a second line straight under its words, its running step in the live blue its Working mark wears", () => {
  assert.match(src("SideCards.tsx"), /if \(working && steps && steps\.total > 0\)[\s\S]*?<div className="lc-sb-go" data-k="steps">\s*<StepSquares steps=\{steps\} \/>/);
  assert.equal(one('.lc-sb-go[data-k="steps"]', "margin-top"), "0");
  assert.equal(one('.lc-sb-go[data-k="steps"]', "height"), "var(--lc-lh-meta)");
  assert.equal(one('.lc-sb-mt > [data-s="cur"]', "background"), "var(--lc-blue)", "the running step is still the progress yellow");
  assert.equal(one(".lc-sb-mt > i", "width"), "3px");
  assert.equal(one(".lc-sb-mt", "gap"), "1px");
  assert.equal(one(".lc-sb-stp", "font-size"), "var(--lc-t-meta)");
  // A card's answers sit 6 under its words, the first the one main button in the action red.
  assert.equal(one(".lc-sb-go", "margin-top"), "6px");
  assert.match(src("SideCards.tsx"), /data-kind=\{c\.primary \? "accent" : ask\.kind !== "question" \? "ghost" : undefined\}/);
});

test("The sidebar keeps one type scale: places, titles and bots' names 13/500, second lines 12, folder names 12/600 and one heading 12/500 in the third ink", () => {
  assert.equal(one(".lc-sb-place", "font-size"), "13px");
  assert.equal(one(".lc-sb-place", "font-weight"), "500");
  for (const sel of [".lc-sb-ln-t", ".lc-sl-row[data-shape] .lc-sl-title", ".lc-sl-row[data-compact] .lc-sl-title", ".lc-sl-title", ".lc-sb-app", ".lc-sb-bot-n"]) {
    assert.equal(one(sel, "font-size"), "var(--lc-t-ui)", `${sel} is not 13`);
  }
  // A project's name as sidebar B draws it (2026-12-17): 12 at 600 in the third ink, a grey label its sessions stand under; its weight sets it apart from the 500 heading.
  assert.equal(one(".lc-sb-fd-n", "font-size"), "var(--lc-t-meta)");
  assert.equal(one(".lc-sb-fd-n", "font-weight"), "600", "a folder's name looks like the heading");
  assert.equal(one(".lc-sb-fd-n", "color"), "var(--l-ink-3)");
  assert.equal(one(".lc-sb-bot-s", "font-size"), "var(--lc-t-meta)");
  assert.equal(value(blocks(".lc-sb-fd-n")[0], "letter-spacing"), undefined);
  assert.equal(one(".lc-sb-ln-s", "font-size"), "var(--lc-t-meta)");
  assert.equal(one(".lc-sl-sub", "font-size"), "var(--lc-t-meta)");
  // The one heading: Sessions, a place's back row (Archive's) and the status bands alike.
  for (const sel of [".lc-sb-vw", ".lc-sb-lab", ".lc-sb-bh"]) {
    assert.equal(one(sel, "font-size"), "var(--lc-t-meta)", `${sel} is not 12`);
    assert.equal(one(sel, "font-weight"), "500", `${sel} is not 500`);
  }
  assert.equal(one(".lc-sb-vw", "color"), "var(--l-ink-3)");
  assert.equal(one(".lc-sb-lab", "color"), "var(--l-ink-3)");
  assert.equal(value(blocks(".lc-sb-lab")[0], "letter-spacing"), undefined);
  // Nothing in the sidebar's own rules is set at 11.5, 12.5, 13.5 or 14 any more (the tile's 8.5 letters and the brand's 16 stay).
  const odd = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.lc-(sb|sl)-/.test(m[1]) && !/\.lc-sl-head > h2/.test(m[1]) && /font-size:\s*(11\.5|12\.5|13\.5|14)px/.test(m[2])).map((m) => m[1].trim());
  assert.deepEqual(odd, [], "a sidebar rule is off the scale");
});

test("The Sessions heading's count of what needs you is the app's one tag in amber, and the sidebar's small buttons are 24 at the row corner with 14px icons", () => {
  const side = src("Sidebar.tsx");
  assert.match(side, /<Tag tone="warn">\s*\{\/\*[^*]*\*\/\}\s*\{waits\}\s*<span className="lc-sb-needs-w"> \{waits === 1 \? "needs" : "need"\} you<\/span>\s*<\/Tag>/);
  assert.doesNotMatch(side, /<span className="lc-sb-pill" data-k="warn">\{waits\}/, "the count is still a round pill");
  assert.equal(one(".lc-badge", "height"), "18px");
  assert.equal(one(".lc-badge", "border-radius"), "var(--lc-r-pill)");
  for (const sel of [".lc-sb-a", ".lc-sb-vw", ".lc-sb-lopt", ".lc-sb-lab .lc-ib"]) {
    assert.equal(one(sel, "height"), "24px", `${sel} is not 24`);
    assert.equal(one(sel, "border-radius"), "var(--lc-r-row)", `${sel} keeps a corner of its own`);
  }
  assert.equal(one(".lc-sb-a > svg", "width"), "14px");
  assert.equal(one(".lc-sb-lopt > svg", "width"), "14px");
  assert.equal(one(".lc-sb-lab .lc-ib > svg", "width"), "14px");
  // The place rows stand one under another; sidebar B's top row is a pill and round buttons, 32 high, 6 apart.
  assert.equal(one(".lc-sb-places", "gap"), "0");
  assert.equal(one(".lc-sb-tops", "gap"), "6px");
  assert.equal(one(".lc-sb-rb", "height"), "32px");
  assert.match(side, /aria-label="Search" title=\{`Search sessions, projects and commands \(\$\{os\.keys\("mod\+k"\)\}\)`\} onClick=\{onSearch\}>\s*<N\.search size=\{16\} \/>/);
});

test("A session under its folder is 44 high with two lines and 28 with one, as a bot's row, rows touch, and its stop stays level with the middle of its lines", () => {
  // Sidebar B's rows (2026-12-17): 5 above and below, the second line right under the title.
  const row = blocks(".lc-sb-ln")[0];
  assert.equal(value(row, "--lc-sb-pad"), "5px");
  assert.equal(value(row, "padding-bottom"), "5px");
  assert.equal(one(".lc-sb-ln-s", "margin-top"), undefined);
  assert.equal(one(".lc-sb-ln-t", "line-height"), "var(--lc-lh-ui)");
  assert.equal(one(".lc-sb-ln-s", "height"), "var(--lc-lh-meta)");
  assert.equal(one(".lc-sb-ln-s", "line-height"), "var(--lc-lh-meta)");
  // 5 + 18 + 16 + 5 = 44 and 5 + 18 + 5 = 28, from the tokens; a bot's row is 44 too.
  const root = blocks(":root").find((b) => value(b, "--lc-lh-ui")) ?? "";
  const lh = (v: string) => Number.parseFloat(value(root, v) ?? "0");
  assert.equal(5 + lh("--lc-lh-ui") + lh("--lc-lh-meta") + 5, 44);
  assert.equal(5 + lh("--lc-lh-ui") + 5, 28);
  assert.equal(one(".lc-sb-bot", "height"), "44px");
  assert.equal(one(".lc-sb-rows", "gap"), undefined);
  assert.equal(one(".lc-sb-kids", "gap"), undefined);
  // The stop's 16 box sits on the title's middle on a one-line row, on the middle of both lines on a two-line row.
  assert.equal(one(".lc-sb-nd-s", "top"), "calc(var(--lc-sb-pad) + 1px)");
  assert.equal(one(".lc-sb-ln[data-two] .lc-sb-nd-s", "top"), "calc(var(--lc-sb-pad) + 9px)");
  assert.equal(one(".lc-sb-ln-t .lc-sb-rename", "height"), "var(--lc-lh-ui)", "renaming grows the row");
  assert.equal(one(".lc-sb-ln[data-current]", "border-radius"), "var(--lc-r-row)");
});

test("With the sidebar hidden, every page's Show the sidebar keeps New and Search beside it, and an amber dot that says how many need you", () => {
  const ui = src("ui.tsx");
  const part = ui.slice(ui.indexOf("export function ShowSidebar("), ui.indexOf("const NEW_THING"));
  assert.match(part, /const bar = useContext\(SidebarHidden\);/);
  assert.match(part, /const waits = bar && bar\.needs > 0 \? `\$\{bar\.needs\} \$\{bar\.needs === 1 \? "needs" : "need"\} you` : "";/);
  assert.match(part, /\{waits && <i className="lc-sb-hid-dot" aria-hidden \/>\}/);
  assert.match(part, /<span className="lc-sb-hid" role="group" aria-label="Sidebar">\s*\{show\}/);
  assert.match(part, /aria-label=\{fresh\.label\}[^\n]*onClick=\{bar\.onNew\}/);
  assert.match(part, /aria-label="Search" title=\{`Search sessions, projects and commands \(\$\{os\.keys\("mod\+k"\)\}\)`\} onClick=\{bar\.onSearch\}>\s*<N\.search size=\{16\} \/>/);
  // No Back or Forward: they stay in the sidebar's top row.
  assert.doesNotMatch(part, /aria-label="Back"|aria-label="Forward"/);
  // Each face's New in its own words, as ⌘N makes it.
  assert.match(ui, /code: \{ label: "New", icon: <I\.compose size=\{16\} \/> \}/);
  assert.match(ui, /design: \{ label: "New design"/);
  assert.match(ui, /security: \{ label: "Start a scan"/);
  // App hands it over only while the sidebar is hidden, with the Dock's count of what needs you, ⌘N's New and ⌘K's Search.
  const app = src("App.tsx");
  assert.match(app, /const hiddenNew = useSteady\(\(\) => run\("new"\)\);/);
  assert.match(app, /const hiddenSearch = useSteady\(\(\) => \(setBesideOf\(null\), setMenu\(true\)\)\);/);
  // It counts what the pill counts, open work that needs you (polish-b-review-ui.test.ts); the Dock keeps its own.
  assert.match(app, /\(\) => \(\{ face, needs: pillNeeds, onNew: hiddenNew, onSearch: hiddenSearch \}\)/);
  assert.match(app, /<SidebarHidden\.Provider value=\{sidebar \? null : hiddenBar\}>\s*\{\/\*[^\n]*\*\/\}\s*<main |<SidebarHidden\.Provider value=\{sidebar \? null : hiddenBar\}>\s*<main /);
  // Three 28 buttons 2 apart, 10 before what follows; the dot 6 across in amber, ringed in the sheet's colour.
  assert.equal(one(".lc-sb-hid", "gap"), "2px");
  assert.equal(one(".lc-sb-hid", "margin-right"), "6px");
  assert.equal(one(".lc-sb-hid-dot", "width"), "6px");
  assert.equal(one(".lc-sb-hid-dot", "background"), "var(--l-warn)");
  assert.equal(one(".lc-sb-hid-dot", "box-shadow"), "0 0 0 1.5px var(--lc-paper)");
});
