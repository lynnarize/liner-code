/*
  How the pages, Settings and the app's other pop-ups move (2026-12-23): a double-click never merges, the button that does the thing
  fades its dialog as Cancel does, what opens in place on a Settings page unrolls, a row that goes folds away, the fill behind the
  tabs travels, and a Select's list is one of the app's menus. The sums run from motion.ts and confirm.ts; the rest is read from the
  sources and sheets, since a stylesheet has nothing to run. Run with `node --test engine/test/motion-pages.test.ts`.
*/
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { CONFIRM_SETTLE, confirmPress } from "../../ui/src/app/confirm.ts";
import { originOf, rowsAfter, samePicture } from "../../ui/src/app/motion.ts";

const raw = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
/** A source without its comments, so words about the old way don't count as the old way. */
const src = (path: string) => raw(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const sheet = (path: string) => raw(path).replace(/\/\*[\s\S]*?\*\//g, "");
/** Every block whose selector list holds exactly `selector`, in file order. */
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string | undefined, property: string) => block?.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim().replace(/\s+/g, " ");
const fn = (code: string, name: string) => code.slice(code.indexOf(`function ${name}(`), code.indexOf("\n}\n", code.indexOf(`function ${name}(`)));
const settingsFiles = readdirSync(new URL("../../ui/src/app/settings/", import.meta.url)).filter((f) => f.endsWith(".tsx")).map((f) => `settings/${f}`);

/* ---------- Asking before it acts ---------- */

test("A double-click on Merge asks and never merges: the Inbox's button waits out the second click as every button that asks does", () => {
  const merge = fn(src("Inbox.tsx"), "MergeButton");
  assert.match(merge, /const c = useConfirm\(\)/, "the button keeps an ask of its own again");
  assert.match(merge, /onClick=\{\(\) => c\.press\(onConfirm\)\}/);
  assert.match(merge, /onBlur=\{c\.reset\}/, "an ask outlives the focus, and waits for a press meant for something else");
  assert.doesNotMatch(merge, /useState|setTimeout|armed/, "a hand-made ask is back, which merged on the second click of a double-click");
  assert.equal(merge.match(/onConfirm/g)?.length, 3, "something else in the button merges");
  // What useConfirm goes by: the first press asks, the second click of a double-click is let go by, a later press does it.
  assert.equal(confirmPress(null, 1000), "ask");
  assert.equal(confirmPress(1000, 1000 + CONFIRM_SETTLE - 1), "wait");
  assert.equal(confirmPress(1000, 1000 + CONFIRM_SETTLE), "do");
});

test("A button that asks fades its new words in where they change, the same in all three, and is simply there when first drawn", () => {
  for (const [file, name] of [["Inbox.tsx", "MergeButton"], ["system.tsx", "TwoPress"], ["ui.tsx", "SureButton"]]) assert.match(fn(src(file), name), /<AskWords asked=\{c\.asked\}>/, `${name} swaps its words in one frame`);
  assert.match(blocks(sheet("app.css"), ".lc-ask-w[data-turned]")[0], /animation: lc-fade 120ms/);
  assert.equal(blocks(sheet("app.css"), ".lc-ask-w").length, 0, "the words fade in as the page is drawn too");
});

/* ---------- Dialogs ---------- */

test("Delete, Remove, Forget and Save close their dialog with Cancel's fade, and the page under it changes only once the scrim has gone", () => {
  const del = src("DeleteSession.tsx");
  assert.equal(del.match(/done\(\);/g)?.length, 2, "Delete for good or Archive instead doesn't close by the fade");
  assert.doesNotMatch(del, /onConfirm=\{\(done\) => \{\s*onClose\(\)/, "the dialog is taken away as the press lands");
  assert.match(src("settings/Projects.tsx"), /onConfirm=\{\(done\) => \{[\s\S]*?project\.remove[\s\S]*?done\(\);/);
  const vault = src("settings/Vault.tsx");
  assert.equal(vault.match(/\.then\(\(\) => done\(onBack\), fail\)/g)?.length, 2, "a removed secret's page goes under its dialog");
  assert.equal(vault.match(/done\(\(\) => onAdded\(/g)?.length, 2, "a new secret's page comes before its dialog has gone");
  assert.equal(vault.match(/onEnter=\{\(\) => save\(done\)\}/g)?.length, 2, "Enter in the last field closes another way than Save");
  assert.match(src("ImportCard.tsx"), /\.then\([^\n]*\);\s*closeSheet\(ref\.current, onClose\);/);
  // A failed one keeps its form: done only ever follows success where the dialog waits for an answer.
  for (const line of vault.split("\n").filter((l) => l.includes("onConfirm={(done)"))) assert.match(line, /\.then\(\(\) => done\(/, "a failure closes the dialog");
});

/* ---------- What opens in place ---------- */

test("What a press opens in place on a Settings page unrolls and folds: no block is put in or taken out in one frame", () => {
  // The names each page keeps for "this is open": none may put in what it opens by itself, as a line of its own that starts with it.
  const open: [string, string][] = [
    ["settings/SourceControl.tsx", 'c\\.commitStyle === "custom"'],
    ["settings/AgentTools.tsx", 'adding(?: === "\\w+")? &&|older &&|\\(of\\(\\d\\)'],
    ["settings/Projects.tsx", 'open|memOpen|p\\.git && cleanup === "own"'],
    ["settings/Themes.tsx", "pasting \\?"],
    ["AddonsPage.tsx", "about|showRemoved"],
    ["Addon.tsx", 'seed|place === "custom"'],
    ["Setup.tsx", "keyFor"],
  ];
  for (const [file, bare] of open) {
    assert.deepEqual(src(file).match(new RegExp(`^\\s*\\{(?:${bare}) .*[(<].*$`, "gm")) ?? [], [], `${file} puts something in or takes it out in one frame`);
    assert.match(src(file), /<Unfold open=\{/, `${file} unrolls nothing`);
  }
  // What a pick in Appearance needs set, and the line of a clean-up rule turned on, are rows that come and go one at a time.
  const looks = src("settings/Appearance.tsx");
  const under = looks.slice(looks.indexOf('<UnfoldRows className="lc-st-unrows">'), looks.indexOf("</UnfoldRows>"));
  for (const row of ["Behind Home shows in", "Your dots", "Shows through", "Blur the desktop", "Blur"]) assert.ok(under.includes(`title="${row}"`), `${row} is put in or taken out in one frame`);
  assert.match(src("settings/Maintenance.tsx"), /<UnfoldRows className="lc-st-unrows">\s*\{status\.active && /);
  assert.match(src("Addon.tsx"), /<Unfold open=\{info\}/, "how an offer is made is put in at once");
});

test("A field in something that unrolls takes the focus without the browser scrolling to a box that is still shut", () => {
  assert.match(src("ui.tsx"), /export const takeFocus = \(el: HTMLElement \| null\) => el\?\.focus\(\{ preventScroll: true \}\)/);
  for (const file of settingsFiles) {
    const code = src(file);
    for (const m of code.matchAll(/<Unfold open[\s\S]*?<\/Unfold>/g)) assert.doesNotMatch(m[0], /\bautoFocus\b/, `${file} focuses a field in a fold the browser's way`);
  }
});

test("In a Settings card what unrolls keeps the card's hairlines: none over what goes on from its row, one between rows that unroll together", () => {
  const css = sheet("settings.css");
  assert.equal(value(blocks(css, ".lc-st-paper .lc-st-card > .lc-st-unfold::before")[0], "content"), "none");
  assert.equal(value(blocks(css, ".lc-st-unrows > .lc-fold > div > * + *::before")[0], "background"), "var(--lc-hair)");
  // The card has no side room of its own, so a fold's edge is the card's and the line in it runs the whole width.
  assert.equal(value(blocks(css, ".lc-st-paper .lc-st-card")[0], "padding"), "0");
  assert.equal(value(blocks(css, ".lc-st-unrows > .lc-fold > div > * + *::before")[0], "left"), "0");
});

test("A row that goes keeps its place while it folds, one that comes unrolls, and a list that is another list is simply there", () => {
  const a = rowsAfter(null, ["a", "b", "c"]);
  assert.deepEqual(a, [{ key: "a", here: true, still: true }, { key: "b", here: true, still: true }, { key: "c", here: true, still: true }], "a page's rows unroll as it opens");
  const b = rowsAfter(a, ["a", "c", "d"]);
  assert.deepEqual(b.map((r) => [r.key, r.here]), [["a", true], ["b", false], ["c", true], ["d", true]], "the row that went isn't held where it stood");
  assert.equal(b[3].still, false, "a row that came is there in one frame");
  // Drawn again for something else, it stays as it is; brought back while it folds, it is here again and nothing is doubled.
  assert.deepEqual(rowsAfter(b, ["a", "c", "d"]), b);
  assert.deepEqual(rowsAfter(b, ["a", "b", "c", "d"]).map((r) => [r.key, r.here]), [["a", true], ["b", true], ["c", true], ["d", true]]);
  // The first row of all, and two in a row.
  assert.deepEqual(rowsAfter(a, ["c"]).map((r) => r.key), ["a", "b", "c"]);
  assert.deepEqual(rowsAfter(a, ["w", "x", "y", "z"]), ["w", "x", "y", "z"].map((key) => ({ key, here: true, still: true })), "a whole new list unrolls row by row");
});

test("A permission rule is told apart by what it says, so taking one out folds that one and not the last", () => {
  const code = src("settings/Permissions.tsx");
  assert.match(code, /<UnfoldRows className="lc-st-unrows">\s*\{list\.map\(/);
  assert.match(code, /const key = `\$\{r\.kind\}:\$\{r\.pattern\}:/);
  assert.doesNotMatch(code, /const key = `\$\{i\}:/, "a rule is known by its place again: the one under it takes its key");
});

test("A row quieted by the setting it needs fades both ways, not only as it goes quiet", () => {
  assert.equal(value(blocks(sheet("settings.css"), ".lc-st-row .lc-st-t")[0], "transition"), "opacity 200ms ease");
  assert.equal(value(blocks(sheet("settings.css"), ".lc-st-row[data-off] .lc-st-t")[0], "transition"), undefined, "the fade is on the quiet state alone, so it snaps back");
});

/* ---------- Controls ---------- */

test("A switch's thumb and a segmented control's pill are where they are going within a quarter of a second", () => {
  const css = sheet("app.css");
  const thumb = value(blocks(css, ".l-scope .l-switch:not([data-dragging]) .l-switch__thumb")[0], "transition") ?? "";
  assert.match(thumb, /transform 220ms var\(--lc-ease-settle\)/, "the thumb is back on the library's 730ms spring");
  for (const s of [".l-scope .l-seg[data-ready] .l-seg__pill", '.l-scope .l-seg[data-ready] .l-seg__pill[data-dir="right"]', '.l-scope .l-seg[data-ready] .l-seg__pill[data-dir="left"]'])
    for (const ms of (value(blocks(css, s)[0], "transition-duration") ?? "999ms").split(",")) assert.ok(parseInt(ms) <= 240, `${s} takes ${ms}`);
});

test("The fill behind the Inbox's tabs and the Library's two halves is one pill that travels, and no picked tab draws one of its own", () => {
  assert.match(src("Inbox.tsx"), /className="lc-iw-tabs lc-tabpills"[\s\S]{0,120}<TabPill name="inbox" value=\{on\} \/>/);
  assert.match(src("shelf.tsx"), /<TabPill name=\{label\} value=\{value\} \/>/);
  assert.equal(value(blocks(sheet("inbox.css"), '.lc-iw-tab[aria-selected="true"]')[0], "background"), undefined);
  assert.equal(value(blocks(sheet("app.css"), '.lc-tabpills > .lc-shelf-tab[aria-pressed="true"]')[0], "background"), "none");
  const pill = src("TabPill.tsx");
  assert.match(pill, /prefersReducedMotion\(\) \|\|/, "it travels under Reduce motion");
  assert.match(pill, /< SAME_VISIT \? was : undefined/, "coming back to a page later plays the last move again");
  assert.match(pill, /\}, \[value\]\);[\s\S]*?useLayoutEffect\(\(\) => place\(\)\);/, "a tab that comes in before the picked one leaves the pill behind");
});

test("A row of the Inbox folding away takes neither the keyboard nor an arrow key: the row now in its place does", () => {
  assert.match(src("InboxWaits.tsx"), /on !== document\.body && !on\.closest\("\[inert\]"\)\)\) return;/);
  for (const file of ["InboxWaits.tsx", "worklists-parts.tsx"]) assert.match(src(file), /querySelectorAll<HTMLElement>\("\[data-pick\]"\)[^;\n]*\.filter\(\(x\) => !x\.closest\("\[inert\]"\)\);/, file);
});

test("From one of the Library's pages to another nothing plays the page's entrance again", () => {
  for (const file of ["AddonsPage.tsx", "LibraryPage.tsx"]) {
    assert.match(src(file), /<ShelfPage /);
    assert.doesNotMatch(src(file), /className="lc-apppage[ "]/, `${file} draws a page that enters each time`);
  }
  assert.equal(value(blocks(sheet("library.css"), ".lc-apppage[data-still]")[0], "animation"), "none");
});

test("A Select's list is one of the app's menus, so no page's edge cuts it and it closes with a fade", () => {
  for (const file of [...settingsFiles, "Settings.tsx"]) assert.doesNotMatch(src(file), /@liner\/components\/select/, `${file} opens a list inside its own row again`);
  const select = src("Select.tsx");
  assert.match(select, /<Pop\s+label=\{`\$\{name\}: \$\{chosen\?\.label \?\? placeholder\}`\}\s+menu/);
  assert.match(select, /first=\{o\.value === \(start \?\? chosen\?\.value\)\}/, "the keyboard starts on the first choice, not the one picked");
  assert.match(select, /ArrowDown/, "the arrows no longer open it");
});

test("A panel that slides over its own button grows from the button, wherever that is in it", () => {
  const button = { left: 344, top: 284, width: 96, height: 28 };
  assert.deepEqual(originOf("over", { left: 296, top: 230, width: 356, height: 320 }, button), { x: 96, y: 68 });
  assert.match(src("ui.tsx"), /grow\(slide \? "over" : side,/);
});

/* ---------- Copy ---------- */

test("A copy on these pages says so once: on the button that was pressed, or in the one toast that a repeat replaces", () => {
  for (const file of [...settingsFiles, "Env.tsx", "worklists-parts.tsx", "Inbox.tsx"]) assert.doesNotMatch(src(file), /clipboard/, `${file} copies by hand, and its toasts pile up`);
  assert.match(src("settings/LinerMcp.tsx"), /<CopyIcon text=\{up\.publicUrl\} label="Copy the address" \/>/);
});

/* ---------- A page as it opens ---------- */

const app = new URL("../../ui/src/app/", import.meta.url);
const files = (end: string) => (readdirSync(app, { recursive: true }) as string[]).filter((f) => f.endsWith(end));

test("Every page shows as it is at Quick, a page of Liner Security and Liner Design's first page too", () => {
  // Who opens each view that comes in with the page's fade: look.ts ends what it starts, before its first frame.
  const opens: Record<string, string> = { ".lc-session": "App.tsx", ".lc-home": "App.tsx", ".lc-usage": "App.tsx", ".lc-apppage": "App.tsx", ".lc-rb": "App.tsx", ".lc-bsp": "bots/BotSettings.tsx", ".ls-page": "security/Shell.tsx", ".ld-lib": "design/Shell.tsx" };
  const quick = new Set<string>();
  const plays = new Set<string>();
  for (const f of files(".css"))
    for (const [, selectors, block] of sheet(f).matchAll(/([^{}]+)\{([^{}]*)\}/g))
      for (const s of selectors.split(",").map((x) => x.trim().replace(/\s+/g, " "))) {
        if (/animation: lc-paper-in/.test(block)) plays.add(s);
        if (s.startsWith('html[data-motion="quick"] ') && /animation: none;/.test(block)) quick.add(s.slice('html[data-motion="quick"] '.length));
      }
  assert.ok(plays.has(".ls-page") && plays.has(".ld-lib"), "the sheets are not where they were looked for");
  for (const s of plays) if (!quick.has(s)) assert.match(src(opens[s] ?? assert.fail(`${s} fades in at Quick on every visit`)), /entering\(/, `${opens[s]} never opens ${s} as it is`);
  // A problem picked in Security is the same page: its panel still moves as you press.
  assert.doesNotMatch(/const shown = (.*);/.exec(src("security/Shell.tsx"))![1], /finding|state|source/);
});

test("Every window and frame that draws the page's sheet opens it as it is at Quick, a server's page and a bot's own window too", () => {
  const drawn = files(".tsx").filter((f) => /<main [^>]*className="lc-paper"/.test(src(f)));
  assert.ok(drawn.length >= 3, "the pages are not where they were looked for");
  for (const f of drawn) {
    assert.match(src(f), /<main ref=\{paper\} className="lc-paper"/, `${f} doesn't know its own sheet`);
    assert.match(src(f), /useLayoutEffect\(\(\) => entering\(paper\.current\), \[/, `${f} fades its page in on every visit`);
  }
});

test("The first design and the first Security page of a launch don't go through a blank page that says Opening", () => {
  const code = src("App.tsx");
  for (const [name, path, place] of [["DesignScreen", "design", "DesignShell"], ["SecurityScreen", "security", "SecurityShell"]]) assert.ok(code.includes(`const ${name} = early(() => import("./${path}/Shell").then((m) => m.${place}));`), `${place} can't be fetched ahead`);
  // By the press on its own place in the rail, a press before any page of it: someone who never goes there loads neither.
  assert.match(code, /listAt === "design" \? DesignScreen\.fetch\(\) : listAt === "security" \? SecurityScreen\.fetch\(\) : undefined\)\?\.catch\(\(\) => \{\}\), \[listAt\]\);/);
  assert.equal(code.match(/(Design|Security)Screen\.fetch\(\)/g)?.length, 2, "one of them is loaded for everyone");
  // React keeps a fallback up for 300ms once it has shown one, so words that come sooner would flash.
  assert.ok(Number(/<Late ms=\{(\d+)\}><span className="l-shimmer">Opening<\/span><\/Late>/.exec(code)?.[1]) > 300);
});

test("The picture behind the session stays as you go between Home and a session, and only another picture fades in", () => {
  assert.equal(samePicture(null, "blob:a"), false, "the first one is there at once");
  assert.equal(samePicture("blob:a", "blob:a"), true, "the same one goes and comes in again");
  assert.equal(samePicture("blob:a", "blob:b"), false, "another one is there at once");
  assert.match(src("Backdrop.tsx"), /data-still=\{samePicture\(last, url\) \|\| undefined\}/);
  assert.equal(value(blocks(sheet("app.css"), ".lc-bg[data-still]")[0], "animation"), "none");
});
