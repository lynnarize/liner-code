/*
  The lists beside the rail as drawn on 2026-12-25 (boards Sessions, SessionsBoth, NewEvery and NewButton): one pair of columns in
  Code, Bots, Design and Security, icons with their middle 16 from a row's edge and words from 32; a session's row two lines under its
  folder and three where there are no folders; New a row like the ones under it. The orders and words are side-folders.ts, run here;
  what is drawn is read from the source and the sheets. What a row's last line says: polish-b-rows.test.ts and rail.test.ts.
  Run with `node --test engine/test/sidebar-two-shapes.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { plainOrder, rowAgo } from "../../ui/src/app/side-folders.ts";
import { NO_PROJECT_TINT, projectTint, TINT_C, TINT_HUES, TINT_L } from "../../ui/src/app/project-tint.ts";
import { NEW_NAME, RAIL_PLACES } from "../../ui/src/app/rail-rules.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const side = read("Sidebar.tsx");
const cards = read("SideCards.tsx");
const icons = read("icons.tsx");
const bots = read("bots/BotList.tsx");
const bare = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "");
const block = (css: string, selector: string) => {
  const re = new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`, "g");
  const found = [...css.matchAll(re)].map((m) => m[2]);
  assert.ok(found.length > 0, `no ${selector} block`);
  return found.join("\n");
};
/** A pixel value a block sets, from its own shorthand's `at`th part, with the words' column put in for its name. */
const px = (body: string, prop: string, at = 0) => {
  const v = body.match(new RegExp(`(?:^|\\n)\\s*${prop}: ([^;]+);`))?.[1];
  assert.ok(v, `no ${prop} in ${body}`);
  return parseFloat(v.replace(/var\(--lc-sb-x\)/g, "32px").split(/\s+(?![^(]*\))/)[at]);
};
const app = bare("app.css");
const rail = bare("rail.css");
const botCss = bare("bots/bot-list.css");
const t = (id: string, more: Partial<Thread> = {}): Thread => ({ id, projectId: "p", title: id, agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });
const now = 1_000_000_000_000;

test("New session is one row with no edge or fill until you point at it, and each place's New has its own name", () => {
  assert.deepEqual(RAIL_PLACES.map((p) => NEW_NAME[p]), ["New session", "New bot", "New design", "New check"]);
  for (const n of ["newSession: n(set.NewSession)", "newBot: n(set.NewBot)", "newDesign: n(set.NewDesign)", "shieldPlus: n(set.NewScan)"]) assert.ok(icons.includes(n), n);
  // Each is one whole drawing of the set (2026-12-28): no corner is cut from another icon by a mask, so two on one page share nothing.
  assert.doesNotMatch(icons, /withPlus|corner\(/);
  // The one row, in Sessions; in the other lists New is the title's + (tab-titles.test.ts).
  assert.equal(side.split('className="lc-new l-focus"').length - 1, 1);
  const row = block(rail, ".lc-new");
  assert.match(row, /background: none;/);
  assert.match(row, /border: 0;/);
  assert.doesNotMatch(row, /box-shadow/, "New still has an edge");
  assert.equal(px(row, "height"), 36);
  assert.match(rail, /\.lc-new:hover \{\s*background: var\(--l-wash-2\);/);
  assert.doesNotMatch(rail + app, /\.lc-list\[data-as="pop"\] \.lc-new|\.lc-new > i\b/, "an old look of the card is left");
});

test("New, a folder and a bots' folder stand in the same two columns: an icon's middle 16 from the edge, words at 32", () => {
  assert.match(block(app, ".lc-sb"), /--lc-sb-x: 32px;/);
  const column = (pad: number, icon: number, gap: number, pull = 0) => ({ middle: pad - pull + icon / 2, words: pad - pull + icon - pull + gap });
  const at = { middle: 16, words: 32 };
  const row = block(rail, ".lc-new");
  assert.deepEqual(column(px(row, "padding", 1), 18, px(row, "gap"), -px(block(rail, ".lc-new > svg"), "margin", 1)), at, "New");
  const folder = block(app, ".lc-sb-fd-b");
  assert.deepEqual(column(px(folder, "padding", 1), px(block(app, ".lc-sb-fd-tile"), "width"), px(folder, "gap")), at, "a project's folder");
  const botFolder = block(botCss, ".lc-bl-h");
  assert.deepEqual(column(px(botFolder, "padding", 1), px(block(app, ".lc-pmark"), "width"), px(botFolder, "gap")), at, "a bots' folder");
  for (const p of ["height", "margin-top"]) assert.equal(px(botFolder, p), p === "height" ? px(folder, p) : px(block(app, ".lc-sb-fd + .lc-sb-fd"), p), `a bots' folder's ${p}`);
  // A row that names its project itself has the same two on its first line.
  assert.equal(px(block(app, ".lc-sb-ln-pj"), "gap"), 8);
  // Security's pages, whose icons are 16.
  for (const sel of [".lc-sb-place"]) assert.deepEqual(column(px(block(app, sel), "padding", 1), 16, px(block(app, sel), "gap")), at, sel);
  assert.doesNotMatch(read("security/Side.tsx").slice(read("security/Side.tsx").indexOf('className="lc-sb-places"')), /<[IN]\.(?:shield|folder|findings|branch|file) size=\{14\}/);
});

test("Under its folder a session's row is its title and time, then its words and logo; with no folder its project's icon and name stand over them on a line of their own", () => {
  const row = cards.slice(cards.indexOf("export const LineRow = "), cards.indexOf("\n});\n", cards.indexOf("export const LineRow = ")));
  assert.match(row, /data-lines=\{lines\}/); // three with its project over it and two without, in a list nobody changed: tab-titles.test.ts
  const order = ["{project.mark}", "{project.name}", 'className="lc-sb-ln-t"', 'className="lc-sb-ln-at"', "{before}", "{words}", "{logo}"];
  for (let i = 1; i < order.length; i++) assert.ok(row.indexOf(order[i - 1]) >= 0 && row.indexOf(order[i - 1]) < row.indexOf(order[i]), `${order[i - 1]} isn't before ${order[i]}`);
  // Every list hands its row a project only where no folder over it says it.
  assert.match(side, /where=\{named \? whereOf\(t\) : undefined\}/);
  assert.match(read("design/Drawer.tsx"), /project=\{flat \? \{ name: folderName\(e\)/);
  assert.match(read("security/Side.tsx"), /project=\{o\.shape === "loose" \? \{ name: project/);
  // 20/4/20/2/16 between 8 and 8 is 78, the title and the last line across the whole row.
  const three = app.match(/\.lc-sb-ln\[data-lines="3"\] > \.lc-sb-ln-p \{([^}]*)\}/)![1];
  const lines = three.match(/grid-template-rows: ([^;]+);/)![1].split(" ").map(parseFloat);
  assert.equal(lines.reduce((a, b) => a + b, 16), px(three, "height"));
  assert.match(app, /\[data-lines="3"\] > \.lc-sb-ln-p > \.lc-sb-ln-t \{\s*grid-area: 3 \/ 1 \/ auto \/ -1;/);
  // The sign and the logo are 14 each, 6 from the words.
  assert.equal(px(block(app, ".lc-sb-ln-s"), "gap"), 6);
  assert.match(app, /\.lc-sb-ln-sg,\s*\.lc-sb-ln-by \{[^}]*width: 14px;/);
});

test("With no folders the list is every open session as it last moved, the pinned on top, and nothing put away is in it", () => {
  const ts = [t("newest", { status: "running" }), t("asks", { status: "waiting", unread: true }), t("grouped", { group: "g" }), t("pin", { pinned: true }), t("old"), t("set", { done: true }), t("box", { archived: true }), t("later", { snoozedUntil: now + 9 })];
  assert.deepEqual(plainOrder(ts, now).map((x) => x.id), ["pin", "newest", "asks", "grouped", "old"]);
  assert.match(side, /\{view === "folder" && groupBy === "none" && flat\.length > 0 && \(\s*<section className="lc-sb-rows" data-flat aria-label="Sessions">\s*\{rows\(flat\)\}/);
  // A pinned one leads whenever it moved, so it says that it is pinned where no Pinned folder does.
  assert.match(side, /pinned=\{where !== undefined && t\.pinned\}/);
});

test("A row's time is as short as its place: now, minutes, hours, days for a week, then weeks and years, of what the list is sorted by", () => {
  const M = 60_000, H = 60 * M, D = 24 * H;
  for (const [ago, says] of [[0, "now"], [59_000, "now"], [M, "1m"], [59 * M, "59m"], [H, "1h"], [23 * H, "23h"], [D, "1d"], [6 * D, "6d"], [7 * D, "1w"], [60 * D, "8w"], [400 * D, "1y"], [-5000, "now"]] as const) assert.equal(rowAgo(now - ago, now), says);
  assert.match(side, /ago=\{rowAgo\(order === "started" \? t\.createdAt : t\.updatedAt, now\)\}/);
});

test("A bots' folder is drawn as a project's: its icon and name in a colour of its own that is always the same, a caret when folded, and No folder and Hidden in the same column", () => {
  const mark = bots.slice(bots.indexOf("function PartMark("), bots.indexOf("\n}\n", bots.indexOf("function PartMark(")));
  assert.match(mark, /<ProjectTile id=\{part\.own \? part\.id : undefined\} name=\{part\.name\} open=\{!part\.folded\} \/>/);
  assert.match(mark, /if \(part\.id === HIDDEN\) return <I\.eyeOff size=\{16\}/);
  assert.match(bots, /const tint = part\.own \? projectTint\(part\.id\) : part\.id === HIDDEN \? undefined : NO_PROJECT_TINT;/);
  assert.match(bots, /\{part\.folded && <I\.chevR size=\{12\} className="lc-bl-hc" \/>\}/);
  // The same id lands on the same colour each time, and what has no project or folder on one of its own.
  assert.equal(projectTint("fo_1"), projectTint("fo_1"));
  assert.ok((TINT_HUES as readonly number[]).includes(Number(NO_PROJECT_TINT.match(/ (\d+)\)$/)![1])) && NO_PROJECT_TINT.startsWith(`oklch(${TINT_L} ${TINT_C} `));
  // Renamed in place, its icon stays and the field's words stand where the name's were.
  assert.match(bots, /<div className="lc-bl-naming">\s*<PartMark part=\{part\} \/>\s*<FolderName /);
  const field = block(botCss, ".lc-bl-name");
  assert.equal(px(block(botCss, ".lc-bl-naming"), "padding-left") + 16 + px(field, "margin-left") + px(field, "padding", 3), 32);
});

test("The apps your bots can use stand at the foot of the Bots list, outside what scrolls, and leave no gap when there is nothing to show", () => {
  // The foot is one part for every list since 2026-12-29, after the list and never in what scrolls: Update starts its line, and in Bots the apps share it.
  const foot = side.slice(side.indexOf("function SideFoot("), side.indexOf("\n}\n", side.indexOf("function SideFoot(")));
  assert.match(foot, /<div className="lc-sb-foot">\s*\{bots && <AlwaysCard at="list" shown=\{seen\} \/>\}[\s\S]*\{bots && <AppsPill \/>\}\s*<\/div>\s*<\/div>/);
  assert.match(rail, /\.lc-sb-notes:empty,\s*\.lc-sb-foot-ln:empty \{\s*display: none;/);
});

test("The Apps button and your circle stand on one line with a bot's message box", () => {
  // They stood 9 and 10 lower than the box, and the button was 6 less high (the owner, 2026-12-31).
  const box = px(block(bare("bots/bot-page.css"), '.lc-onebot .lc-composer[data-box="one"] .lc-card'), "min-height");
  const under = px(block(app, ".lc-compose"), "padding", 2);
  assert.ok(block(app, ".lc-app").includes(`--lc-foot-mid: calc(var(--lc-gap) + ${under}px + ${box / 2}px);`), "the line isn't the box's middle");
  const line = block(rail, ".lc-sb-foot-ln");
  assert.equal(px(line, "height"), box);
  assert.match(line, new RegExp(`margin: 8px 0 calc\\(var\\(--lc-foot-mid\\) - ${box / 2}px\\);`));
  assert.equal(px(block(bare("bots/apps/apps.css"), ".lc-pick.lc-apps-pill"), "height"), box);
  // Your circle is the last button of the rail, so half of that button is left out.
  const half = px(block(rail, ".lc-rail-b"), "height") / 2;
  assert.ok(block(rail, ".lc-rail").includes(`bottom: calc(var(--lc-foot-mid) - ${half}px);`), "your circle is off the line");
  // And it is big enough to hold its own beside them: 24 looked lost there (the owner, 2026-12-31).
  assert.ok(px(block(rail, ".lc-rail-mark"), "height") >= 32, "your circle is small beside the box");
});

test("No pop-up of the lists or the rail gives itself a width", () => {
  for (const file of ["Sidebar.tsx", "Rail.tsx", "bots/BotList.tsx", "design/Drawer.tsx", "security/Side.tsx"]) {
    for (const m of read(file).matchAll(/<(Pop|SubMenu|ContextMenu)\b[^>]*?\bwidth=/g)) assert.fail(`${file}: ${m[0].slice(0, 90)}`);
  }
});
