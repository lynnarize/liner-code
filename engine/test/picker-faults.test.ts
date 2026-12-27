/*
  The model picker's faults found in review on 2026-11-21, where they live in a component or a stylesheet rather than in
  picker.ts (whose rules engine/test/picker.test.ts runs): each is read from the source as written, since a component
  needs a page to run. Run with `node --test engine/test/picker-faults.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const code = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
const sheet = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
// A function's body, from its head to the first line that closes it at the start of a line.
const body = (text: string, head: string) => {
  const at = text.indexOf(head);
  assert.ok(at >= 0, `${head} is gone`);
  return text.slice(at, text.indexOf("\n}\n", at));
};

test("Find resolves a model several sources offer the way the list does, so picking the session's ticked row never moves it to another source", () => {
  const models = code("Models.tsx");
  assert.match(body(models, "export function ModelSearch("), /useOffered\(value\)/, "Find merges without the session's own source");
  assert.match(body(models, "export function ModelPicker("), /useOffered\(value\)/, "the list merges without the session's own source");
  assert.equal(models.match(/mergeOffers\(/g)?.length, 1, "a model's row is merged in more than one place, which can disagree");
});

test("A row's note that tells it from another of the same name stays in sight at its end, and no note that isn't words is dropped", () => {
  const ui = code("ui.tsx");
  const row = body(ui, "export function Row(");
  assert.match(row, /className="lc-row-which" data-path=\{whichPath \|\| undefined\} title=\{which\}/, "what tells a row apart isn't on its line with its whole text in its tooltip");
  assert.match(row, /whichPath \? <bdi>\{which\}<\/bdi>/, "a path isn't kept in its own order when cut from its start");
  assert.match(row, /loose !== undefined \?/, "a note that isn't words is dropped");
  const css = sheet("app.css");
  const which = blocks(css, ".lc-row-which");
  assert.equal(which.length, 1);
  assert.equal(value(which[0], "color"), "var(--l-ink-3)");
  assert.equal(value(which[0], "text-overflow"), "ellipsis");
  assert.equal(value(which[0], "white-space"), "nowrap");
  assert.equal(value(blocks(css, ".lc-row-which[data-path]")[0] ?? "", "direction"), "rtl", "a path is cut from its end, hiding where it ends");
  // The rows that differ only by what the note says.
  // The full chooser's projects and Mac repositories, and Home's quick pick.
  assert.equal(code("Projects.tsx").match(/which=\{/g)?.length, 3, "same-named projects can't be told apart by path or remote");
  assert.match(code("security/StartScan.tsx"), /<Row key=\{p\.id\} title=\{p\.name\} which=\{shared\.has\(p\.id\) \? p\.path : undefined\} whichPath/, "a scan's projects can't be told apart by path");
  assert.equal(code("AgentDialog.tsx").match(/which=\{shared\.(yours|project)\.has\(x\.path \?\? ""\) \? (shortPath\()?x\.path/g)?.length, 2, "skills of one name can't be told apart by path");
  // The copies are rows of the panel's Versions tab since the redraw (2026-12-13): their frames and time are the row's value.
  assert.match(code("design/Versions.tsx"), /value=\{`\$\{v\.frames\}/, "a design's copies can't be told apart by their frames");
  // A picture's row is its path itself, cut from its start.
  assert.match(code("design/Pictures.tsx"), /<Row key=\{p\} title=\{p\} path note=\{p\}/, "pictures of one name can't be told apart by folder");
});

test("A tool of several sources shows them as one chip at the Find row's end with how many models that is, which opens them as a list in place", () => {
  const models = code("Models.tsx");
  assert.match(models, /\{plain && tool && stepped && \(\s*<button type="button" className="lc-pk-chip l-focus" data-view="sources"/, "no chip stands for the sources");
  assert.match(models, /sourceChip\(source === null \? null : sourceName\(source\), count\)/, "the chip doesn't count the models");
  assert.match(models, /view === "sources" && tool/, "the chip opens no list of sources in place");
  assert.match(models, /title=\{sourceName\(s\)\} value=\{listOf\(s\)\.count\}/, "a source doesn't say how many of the tool's models are its");
  const css = sheet("models.css");
  assert.equal(value(blocks(css, ".lc-pk-chip > span")[0] ?? "", "text-overflow"), "ellipsis", "a long source's name runs out of the chip");
  assert.equal(value(blocks(css, ".lc-pk-chip")[0], "height"), "22px");
});
test("A row offered by several sources is starred and unstarred by all its ids, in the list and in what Find finds", () => {
  const models = code("Models.tsx");
  assert.doesNotMatch(models, /star\((m|r\.pick)\.ref\)/, "a star still acts on one id of a row several sources offer");
  const picker = body(models, "export function ModelPicker(");
  assert.match(picker, /star=\{\{ on: isStarred\(r\), toggle: \(byKey\) => \(\(starring\.current = byKey \? nameOf\(r\.pick\) : null\), star\(\(rowsAll\.find\(\(x\) => x\.key === r\.key\) \?\? r\)\.offers\.map\(\(x\) => x\.ref\)\)\) \}\}/, "a row stars one id of its model");
  assert.match(picker, /starred: \(m\) => favs\.includes\(m\.ref\)/);
  assert.match(body(models, "export function ModelSearch("), /onStar=\{\(\) => star\(r\.offers\.map\(\(x\) => x\.ref\)\)\}/);
});
test("What stands under the list is about the model picked and never the one pointed at, and only beside its own tool's models", () => {
  const models = code("Models.tsx");
  const picker = body(models, "export function ModelPicker(");
  assert.match(picker, /const shownKey = side === "foot" \? footOf\(value, runs\) : null;/, "it doesn't follow the pick");
  assert.doesNotMatch(picker, /onPointerOver|onPointerLeave|onFocus=|aimOf|point\(/, "it turns to a row pointed at or focused");
  // Another tool's list with this model's effort under it would read as that tool's.
  assert.match(picker, /const shownHere = shownRow !== undefined && \(form \|\| \(Boolean\(tool\) && \(tabOfModel\(shownRow\.pick\.ref\) \?\? shownRow\.pick\.providerId\) === tool!\.id\)\);/);
  // A tool pressed on the rail changes the list alone; with Fusion on it shows that tool's models to lead.
  assert.match(picker, /const pickTool = \(id: string\) => \(leaveCallerList\(inList\), setToolId\(id\), setView\(""\), setQuery\(""\), setLeading\(paired\)\);/);
});
test("The arrow keys reach every row of the picker and Right goes under the list, Left and Escape there coming back to the row it left", () => {
  assert.match(code("Session.tsx"), /first=\{<Row title="Automatic" rove /, "the Reviewer's Automatic is skipped by Up and Down");
  assert.match(body(code("ui.tsx"), "export function Row("), /data-rove=\{rove \|\| undefined\}/, "a Row can't be one the arrows walk");
  const models = code("Models.tsx");
  // Every row and switch of the card is a CardRow, and every CardRow is one the arrows walk.
  assert.match(body(models, "export function CardRow("), /className="lc-row l-focus" data-rove /, "a row of the card is skipped by Up and Down");
  assert.match(body(models, "export function SwitchRow("), /<CardRow role="switch" aria-checked=\{on\}/, "a switch is skipped, or doesn't say it is on");
  const picker = body(models, "export function ModelPicker(");
  assert.match(picker, /det\.current\?\.querySelector<HTMLElement>\("\[data-rove\]:not\(:disabled\)"\)/, "Right doesn't go to the first control under the list");
  assert.match(picker, /leftRow\.current = from;/, "the row Right left from isn't kept for the way back");
  assert.match(picker, /if \(det\.current\?\.contains\(t\)\) \(e\.preventDefault\(\), backFromFoot\(\)\);/, "Escape there closes the picker instead of coming back to the row");
  assert.match(picker, /if \(e\.key === "ArrowLeft" && !typing\) \(e\.preventDefault\(\), backFromFoot\(\)\);/, "Left there doesn't come back to the row");
  assert.match(picker, /else rove\(e, mid\.current, det\.current\);/, "Up and Down in the list run on under it");
  // Left goes to the tool that is pressed, not to the rail's first.
  assert.match(picker, /const toRail = \(\) => \(rail\.current\?\.querySelector<HTMLElement>\("\[aria-pressed='true'\]"\) \?\? /);
});
test("The picker draws no price: no row, no search result, no source, nothing under the list and no pair says what a model costs", () => {
  const models = code("Models.tsx");
  assert.doesNotMatch(models, /\.price|isFree|FromSaid|fromWords/, "the picker draws a price");
  assert.match(body(models, "export function ModelRow("), /icon=\{<ModelMark kind=\{markOf\(id\)\} size=\{16\} \/>\}\s*title=\{label\}/, "a row isn't the mark and the name");
  assert.doesNotMatch(read("picker.ts"), /priceSaid|isFree|sourcesInOrder/, "a price's words are left with nothing using them");
  assert.doesNotMatch(code("Composer.tsx"), /PairCost|CostMini|costScale|pairCostOf|costOf/, "Fusion still draws its cost");
  assert.throws(() => read("PairCost.tsx"), "the pair's cost drawing is left with nothing using it");
  assert.doesNotMatch(sheet("app.css"), /\.lc-cost/, "the pair's cost look is left in the sheet");
  // The name has first call on the row: what stands at its end gives way to it, but never the tick, the switch or the ›.
  const css = sheet("models.css");
  assert.equal(value(blocks(css, ".lc-pk .lc-row-end")[0] ?? "", "flex"), "0 100000 auto");
  assert.equal(value(blocks(css, ".lc-pk .lc-row-end > :not(.lc-row-v)")[0] ?? "", "flex"), "none");
  assert.equal(value(blocks(css, ".lc-pk .lc-row-end:not(:has(> .lc-row-v))")[0] ?? "", "flex"), "none", "a tick beside words that wrap is cut");
});
test("The source switch's choice is written through contracts' Settings from the latest value, and nothing dead is left of the old picker", () => {
  const models = code("Models.tsx");
  assert.doesNotMatch(models, /WithSources|as Partial<EngineSettings>/, "the sources are still read through a local type");
  assert.match(models, /const writeSources = sourceWriter\(/, "a choice is written from the value one render saw");
  assert.doesNotMatch(models, /modelsOfTool/, "modelsOfTool is left with nothing using it");
  assert.doesNotMatch(sheet("models.css"), /lc-who-line\b/, ".lc-who-line is left with nothing using it");
  assert.match(body(models, "export function ModelPicker("), /const olderFoot = plain && !extra && !olderIn;/, "Older versions stands where its tool's list doesn't, or twice");
  assert.doesNotMatch(models, /rowsAll\.length/, "the tool's count counts what the source switch leaves out");
});

test("The picker's card keeps its one size whatever it shows but Fusion's rows, which it may stand taller for, and only a window with less room than that makes it lower", () => {
  const ui = code("ui.tsx");
  assert.match(ui, /panelSide\(\{ h, below, above, prefer, keep, keepMin: KEEP_MIN, whole, least: says === "all" \? h : says \? Number\(says\) : undefined \}\)/, "a Pop's side isn't chosen by panelSide");
  assert.match(ui, /\.\.\.\(at\.max !== undefined \? \{ "--lc-pop-room": `\$\{at\.max\}px` \}/, "the room isn't handed to the picker's card");
  assert.match(ui, /p\.style\.removeProperty\("--lc-pop-room"\)/, "the card is measured at the room it was fitted to");
  const css = sheet("models.css");
  const card = blocks(css, ".lc-pk[data-side]");
  assert.equal(card.length, 1);
  assert.equal(value(card[0], "height"), "min(var(--lc-pk-h, 400px), calc(100vh - 24px), var(--lc-pop-room, 100vh))");
  assert.equal(value(card[0], "width"), "min(var(--lc-pick-w), calc(100vw - 20px))", "the card has another width than the picker's one");
  const picker = body(code("Models.tsx"), "export function ModelPicker(");
  // It asks for all of its height wherever it opens, so it slides rather than being fitted beside its chip.
  assert.match(picker, /data-least=\{side \? "all" : undefined\} style=\{\{ "--lc-pk-h": `\$\{side \? \(tall\?\.px \?\? PICKER\.height\) : \(height \?\? PICKER\.height - 10\)\}px` \}/, "a caller or a state can size the card");
  // The one thing that may: what Fusion's rows need, measured from them and never under the card's own height (picker.ts pairTall).
  assert.match(picker, /if \(!tall \|\| !el \|\| !card \|\| !\(rows instanceof HTMLElement\) \|\| !\(form \|\| \(paired && inList\)\)\) return;\s*const px = pairTall\(/, "a list of models sizes the card");
  assert.doesNotMatch(css, /data-fits|--lc-pk-keep|--lc-pk-more|--lc-pk-tall/, "a state's own height is left in the sheet");
  // Its height is shared out inside: the list gives way first, down to two rows and a half, then what goes with the pick scrolls, and the last rows are never cut.
  assert.equal(value(blocks(css, ".lc-pk-scroll")[0], "flex"), "1 100000 0");
  assert.equal(value(blocks(css, ".lc-pk-scroll")[0], "min-height"), "80px");
  assert.equal(value(blocks(css, ".lc-pk-mid > .lc-pk-det")[0], "flex"), "0 1 auto");
  assert.equal(value(blocks(css, ".lc-pk-mid > .lc-pk-det")[0], "overflow"), "hidden auto");
  assert.equal(value(blocks(css, ".lc-pk-mid > *")[0], "flex"), "none");
});

test("The card's fixed parts leave the list Starred and five whole rows for OpenCode with its effort and sources, and four for a Claude model with both switches", () => {
  const css = sheet("models.css");
  const app = sheet("app.css");
  const px = (block: string, property: string, at = 0) => Number(value(block, property)?.split(/\s+/)[at].replace("px", ""));
  const rowHigh = px(blocks(app, ".lc-row")[0], "min-height");
  const sep = blocks(app, ".lc-sep")[0];
  const gap = px(sep, "margin");
  const line = px(sep, "height") + gap * 2;
  const label = px(blocks(css, ".lc-pk-lab")[0], "height");
  const slide = blocks(css, ".lc-pk-slide")[0];
  const track = 20 + px(slide, "margin") + px(slide, "margin", 2);
  // The line straight under the list has no gap over it, and Find's has 3.
  assert.equal(value(blocks(css, ".lc-pk-det > .lc-pk-fade > .lc-sep:first-child")[0] ?? "", "margin-top"), "0");
  const inside = 400 - 2 * px(blocks(css, ".lc-pk[data-side]")[0], "padding");
  const top = rowHigh + line - gap + 3;
  const openCode = inside - top - (line - gap + 2 * rowHigh + track) - (line + rowHigh);
  assert.ok(openCode >= label + line + 5 * rowHigh, `OpenCode's list has ${openCode}px, not Starred and five whole rows`);
  // Effort, Ultracode, and Fast with its line (46), over Older versions and Fusion.
  const claude = inside - top - (line - gap + 2 * rowHigh + track + 46) - (line + 2 * rowHigh);
  assert.ok(claude >= 4 * rowHigh, `a Claude model with both switches leaves the list ${claude}px, not four whole rows`);
  // A model with nothing to set has no part, and no line, of its own there.
  const picker = body(code("Models.tsx"), "export function ModelPicker(");
  assert.match(picker, /const under1 = side === "foot" && plain && !extra && shownHere && says && level;/);
  assert.match(code("Composer.tsx"), /detEnd=\{once\?\.offered && way !== "demo" \? <OnceSwitch/);
});
test("Effort is one row with the level it runs at at its end, whose levels they are and what this one does in its tooltip", () => {
  const part = body(code("Models.tsx"), "export function EffortPart(");
  assert.match(part, /const name = level \? levelName\(level\.label\) : "Its own default";/);
  assert.match(part, /<div className="lc-row" data-still title=\{\[does, tool && `The levels as \$\{tool\} lists them`\]\.filter\(Boolean\)\.join\("\. "\)\}>/, "nothing says whose levels they are, or what this one does");
  assert.match(part, /const does = levelSay\(level, shown\.extra \? ultra : undefined\);/, "the tooltip doesn't say what Ultracode does while it is on");
  assert.match(part, /<span className="lc-row-end" data-own=\{\(!level && !peeked\) \|\| undefined\}>/, "the tool's own default reads as a level picked");
  assert.match(code("Models.tsx"), /"Its default until you pick one"/);
});

test("Effort is one slider of the model's own levels with no shared list of levels, Ultracode a switch beside it, and no radio list of levels is left", () => {
  const models = code("Models.tsx");
  const part = body(models, "export function EffortPart(");
  // The levels come from the model's list as its tool gave it (effortsFor → model.efforts), exactly its own levels; Claude
  // Code's Ultracode is an on/off switch with it since 2026-12-05 (the owner's ask), and Ultrathink is never offered.
  assert.match(part, /const track = effortTrack\(list\);/, "the slider's stops aren't the model's own levels");
  assert.match(part, /<EffortSlider levels=\{track\}/);
  const slider = body(models, "function EffortSlider(");
  assert.match(slider, /role="slider"/);
  assert.match(slider, /tabIndex=\{0\}/, "the slider isn't one focus stop");
  assert.match(slider, /data-rove/, "Up and Down in the card skip the slider");
  assert.match(slider, /aria-valuemin=\{0\}\s+aria-valuemax=\{n - 1\}\s+aria-valuenow=\{sliderNow\(shown\.at\)\}\s+aria-valuetext=\{name\}/, "the slider doesn't say its value");
  assert.match(slider, /aria-label=\{label\}/);
  assert.match(slider, /setPointerCapture\(e\.pointerId\)/, "a drag leaves the track and is lost");
  assert.match(slider, /\{levels\.map\(\(e, i\) => \(\s*<span key=\{e\.id\} className="lc-pk-slide-stop" aria-hidden [^\n]*title=\{stopTitle\(e, i, shown, fallback\)\} \/>/, "a stop has no title for the mouse");
  assert.match(models, /press again for its own default/, "nothing says how to go back to the tool's own default");
  // Ultracode is the picker's own switch row, not the old extras' rows.
  assert.doesNotMatch(part, /NamedSwitch|lc-pk-xr/, "the old extras' rows are back beside the track");
  // No list of the app's own levels, and no radio rows of levels anywhere the picker is used.
  for (const f of ["Models.tsx", "Composer.tsx", "AgentDialog.tsx", "Agentic.tsx", "Settings.tsx", "settings/General.tsx", "settings/Appearance.tsx", "settings/Agents.tsx", "settings/Permissions.tsx", "settings/Addons.tsx", "settings/Worktrees.tsx", "settings/About.tsx", "settings/AppUpdates.tsx", "settings/Keyboard.tsx", "security/StartScan.tsx"]) {
    const text = code(f);
    assert.doesNotMatch(text, /EffortRows|EffortHead\b/, `${f} still draws the old list of levels`);
    assert.doesNotMatch(text, /"(low|medium|high|xhigh|max)",\s*"(low|medium|high|xhigh|max)"/, `${f} keeps a list of levels of its own`);
  }
  assert.doesNotMatch(models, /role="radiogroup" aria-label=\{label\}/, "a radio list of levels is left");
  assert.doesNotMatch(sheet("models.css"), /\.lc-pk-def\b/, ".lc-pk-def is left with nothing using it");
  // One Effort part for the card, a pair's lead and the chips that open it alone.
  assert.match(body(models, "function ModelUnder("), /<EffortPart list=\{list\}/, "the card doesn't hold the model's Effort");
  assert.match(body(models, "export function EffortPick("), /<EffortPart list=\{list\}/);
  // A model of none has no row and no track; a chip that would open nothing says why.
  assert.match(part, /\{track\.length > 0 && \(/, "a track is drawn for a model of none");
  assert.match(models, /disabled=\{!list\.length\} triggerAttrs=\{list\.length \? undefined : \{ title: noLevels\(tool, all\.said\) \}\}/);
  assert.doesNotMatch(models, /view === "effort"|effortOf/, "the narrow form's Effort view is left behind");
  // The fill moves only as decoration: Reduce motion stops it.
  assert.match(sheet("models.css"), /@media \(prefers-reduced-motion: reduce\) \{\s*\.lc-pk-slide-fill \{\s*transition: none;/);
  const css = sheet("models.css");
  // The owner's track (board 3 topic 4, the owner's choice 5): today's solid slider, round, 20 high; the fill solid accent,
  // running on round the knob to end as a half circle 2px outside it; a round white knob 16 across, 2 in.
  assert.equal(value(blocks(css, ".lc-pk-slide")[0], "height"), "var(--lc-pk-track, 20px)");
  assert.equal(value(blocks(css, ".lc-pk-slide")[0], "border-radius"), "999px", "the track isn't round");
  assert.match(slider, /<span className="lc-pk-slide-fill" aria-hidden>\s*<span className="lc-pk-slide-knob" \/>\s*<\/span>/, "the fill holds more than its knob, or is dotted again");
  assert.doesNotMatch(models, /lc-dither|DITHER/, "the fill is dotted again");
  // Always mounted, so it slides in and out; an empty track (the tool's own default) moves it wholly off.
  assert.doesNotMatch(slider, /\{at >= 0 && /, "the fill or the knob pops in and out instead of sliding");
  assert.equal(value(blocks(css, ".lc-pk-slide[data-empty] .lc-pk-slide-fill")[0] ?? "", "transform"), "translateX(-100%)", "an empty track still shows a fill");
  // The knob is the fill's child at its right end, so the two are one moving thing.
  // The owner, 2026-12-25: a colour for each model's maker, not muted. One known only in black takes the accent.
  assert.match(slider, /paint \? \{ "--lc-pk-paint": paint \} : \{\}/, "the fill has no colour of its maker's");
  assert.doesNotMatch(models, /lc-pk-slide-dots|const DOTS|lc-pk-slide-ascii|const RAMP/, "an older fill is left behind");
  const fill = blocks(css, ".lc-pk-slide-fill")[0];
  // The knob's centre travels from 10 to the width less 10; the fill, as wide as the track, is moved so its end is 2px past the knob.
  assert.equal(value(fill, "transform"), "translateX(calc((var(--lc-pk-fill, 0) - 1) * (100% - var(--lc-pk-track, 20px))))", "the fill doesn't end as a half circle just outside the knob");
  assert.equal(value(fill, "background"), "var(--lc-pk-paint, var(--l-accent))", "the fill is muted again");
  const knob = blocks(css, ".lc-pk-slide-knob")[0];
  assert.equal(value(knob, "right"), "2px", "the knob isn't at the fill's end, 2 in");
  assert.equal(value(knob, "width"), "calc(var(--lc-pk-track, 20px) - 4px)");
  assert.equal(value(knob, "height"), "calc(var(--lc-pk-track, 20px) - 4px)");
  assert.equal(value(knob, "border-radius"), "50%", "the knob isn't round");
  assert.equal(value(fill, "border-radius"), "999px", "the fill isn't round");
  // A dot at every level (the owner, 2026-12-25), where the knob's centre stands for it, and pointing at one names it in the row.
  assert.match(slider, /\{levels\.map\(\(e, i\) => \(\s*<span key=\{e\.id\} className="lc-pk-slide-dot"/, "the levels have to be guessed again");
  assert.equal(value(blocks(css, ".lc-pk-slide-dot")[0] ?? "", "left"), "calc(var(--lc-pk-track, 20px) / 2 - 2px + var(--lc-pk-at, 0) * (100% - var(--lc-pk-track, 20px)))", "a dot isn't where the knob stops");
  assert.match(models, /\{peeked \? levelName\(peeked\.label\) : level \? name : "Default"\}/, "a dot pointed at isn't named");
});

test("The Effort track moves its fill and knob by transform alone, in one 320ms move and none while dragged, never animating a width, a left or a cut", () => {
  const css = sheet("models.css");
  const track = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /lc-pk-slide/.test(m[1]));
  assert.ok(track.length > 5, "the track's rules are gone");
  for (const [, sel, decl] of track) {
    assert.doesNotMatch(decl, /transition:[^;]*\b(width|left|right|clip-path)\b/, `${sel.trim()} animates its size or place again, which jitters`);
    assert.doesNotMatch(decl, /(^|[;\s])(width|left):\s*calc\([^;]*--lc-pk-fill/, `${sel.trim()} sizes or places itself by the level again`);
  }
  const fill = blocks(css, ".lc-pk-slide-fill")[0];
  assert.equal(value(fill, "transition"), "transform 320ms var(--l-ease-out)");
  assert.equal(value(fill, "will-change"), "transform");
  assert.equal(value(blocks(css, ".lc-pk-slide[data-drag] .lc-pk-slide-fill")[0] ?? "", "transition"), "none", "a drag lags behind the pointer");
  // The fill is solid, so nothing is cut or masked while it moves.
  assert.doesNotMatch(fill, /clip-path|mask/, "the fill is cut or masked again as it moves");
});

test("Fusion is a switch at the card's very bottom, and while it is on the pair stands in the list's place: Lead, Effort, its switches, Sidekick and its Effort, what the sidekick does and How it works", () => {
  const panel = body(code("Composer.tsx"), "function WhoPanel(");
  assert.match(panel, /const fusionSwitch = <SwitchRow data-kind="fusion" icon=\{<I\.fusion size=\{16\} \/>\} title="Fusion" on=\{own\} disabled=\{!own && !freshSide\} tip=\{own \|\| freshSide \? "The lead plans, decides and reviews\. The sidekick does the work the lead hands it\." : "Needs two different models ready"\}/, "the switch isn't Fusion's mark, its name and a switch, with what it does as its tooltip");
  assert.match(panel, /footEnd=\{solo \|\| way === "demo" \? undefined : fusionSwitch\}/, "the Fusion switch is offered in a side chat or for the Demo run");
  assert.match(panel, /details=\{solo \? undefined : pairBlock\}/, "the card isn't the pair's while Fusion is on");
  const pair = panel.slice(panel.indexOf("const pairBlock ="), panel.indexOf("let pairList"));
  assert.match(pair, /own && lead && side\s*\?/, "the pair shows while Fusion is off");
  const order = ['title="Lead"', "{level}", "<Sep />", 'title="Sidekick"', "<EffortPart ", "<SharedBar ", 'title="How it works"'];
  let at = -1;
  for (const o of order) {
    const i = pair.indexOf(o);
    assert.ok(i > at, `${o} is not where the pair has it`);
    at = i;
  }
  // The list and the pair at once left each too little room (the owner, 2026-12-23): the lead is picked behind its row.
  assert.match(pair, /title="Lead" value=\{leadName\} opens data-view="lead" [^\n]*onClick=\{toLead\}/, "the lead's row doesn't open the models");
  const card = body(code("Models.tsx"), "export function ModelPicker(");
  assert.match(card, /const form = paired && !leading && !view && !inList;/);
  assert.match(card, /else if \(form\) body = <div className="lc-fc-pair" role="group" aria-label="Fusion">\{details!\(toLead, level\)\}<\/div>;/);
  assert.match(card, /const finds = !opened && !placeOpen && !form;/, "Find stands over the pair, with nothing to find among");
  // How the pair works opens in the list's place, with a way back on top.
  assert.match(panel, /title: "How it works",\s*onBack: shut,/, "how the pair works has no way back");
  assert.match(panel, /inList=\{solo \? undefined : pairList\}/);
  assert.match(card, /<BackRow name=\{over\.title\} onBack=\{over\.onBack\} \/>/);
  // The card's last rows: Older versions with its count, then the caller's switch.
  assert.match(card, /\{olderFoot && olderRow\}\s*\{!over && footEnd\}/, "Fusion isn't the card's last row");
});

test("With Fusion on Ultracode is off and not offered, and turning Fusion on and off hands the lead's level through the rules that bring it back", () => {
  const part = body(code("Models.tsx"), "export function EffortPart(");
  // It stood there grey, a row of the card that could do nothing (2026-12-27).
  assert.match(part, /\{ultra && !pair && <SwitchRow data-kind="ultracode" /, "Ultracode shows, or can be pressed, in a pair");
  assert.doesNotMatch(read("picker.ts"), /ultraOff/, "why it was grey is left with nothing using it");
  assert.match(part, /effortShown\(list, pair && value \? pairLevel\(value\) : value, fallback, held\)/, "a pair saved with Ultracode shows it on");
  const panel = body(code("Composer.tsx"), "function WhoPanel(");
  assert.match(panel, /pair: own,/);
  // Its level is kept and given back on the way out, by one rule for every way a pair begins or ends (pair-level.test.ts).
  // Kept with the session, so it comes back in another window or after a restart.
  assert.match(code("Session.tsx"), /if \("effortAlone" in patch\) p\.effortAlone = patch\.effortAlone \?\? null;/);
});

test("Fast is a switch only where the model's tool lists it, billed extra is said before it is first on, and the chip says while it is on", () => {
  const models = code("Models.tsx");
  const under = body(models, "function ModelUnder(");
  assert.match(under, /const quick = fast \? fastOf\(m\.ref, providers\) : undefined;/);
  assert.match(under, /\{quick && <SwitchRow data-kind="fast" /, "a model whose tool lists no Fast has a switch");
  assert.match(under, /next && quick\.cost === "extra" && !told\?\.includes\(m\.providerId\) \? onSay\(\) : fast!\.flip\(m\.ref, next\)/, "it goes on billed without a word");
  const picker = body(models, "export function ModelPicker(");
  // Kept as said first, then turned on: the engine sends none until it is.
  assert.match(picker, /rpc\("settings\.save", \{ fastTold: [^\n]*\)\s*\.then\(\(\) => fast\?\.flip\(sayFast\.ref, true\)\)/);
  // The keyboard waits on Not now, so a second Enter never turns on what is billed.
  assert.match(picker, /v === "fast" \? mid\.current\?\.querySelector<HTMLElement>\('\.lc-pk-acts \[data-kind="ghost"\]'\)/);
  const composer = code("Composer.tsx");
  assert.match(composer, /fast=\{!aside && !\(thread && neverFast\(thread\)\)\}/, "a side chat, a bot's work or a scan is offered Fast");
  assert.match(composer, /<span className="lc-who-fast" title="Fast is on">/);
  assert.match(composer, /return runsFast\(\{ fast, provider, model: [^\n]*, told \}\) !== undefined;/, "the switch shows by another rule than the engine sends by");
  for (const f of ["Session.tsx", "design/Dock.tsx"]) assert.match(code(f), /if \("fast" in patch\) p\.fast = patch\.fast \?\? null;/, `${f} drops the switch`);
});

test("With Fusion on the sidekick's row is grey, says Sidekick at its end and does not pick, and a key's pick of it is refused with the toast", () => {
  const composer = code("Composer.tsx");
  assert.match(body(composer, "function WhoPanel("), /refuse=\{own && settings\.sidekick \? \(ref\) => \(ref === settings\.sidekick \? "Sidekick" : undefined\) : once\?\.on \? \(ref\) => \(splitModel\(ref\)\.provider !== once\.tool \? OTHER_TOOL : undefined\) : undefined\}/, "the sidekick's row isn't refused while Fusion is on");
  const row = body(code("Models.tsx"), "export function ModelRow(");
  assert.match(row, /data-off=\{refused \|\| off \? true : undefined\}/);
  assert.match(row, /aria-disabled=\{refused \|\| off \? true : undefined\}/, "the refused row doesn't say it is unavailable");
  assert.match(row, /onClick=\{\(e\) => pressPicks\(Boolean\(refused \|\| off\), e\.detail === 0\) && onPick\(/, "a click on the refused row picks it");
  assert.match(row, /value=\{refused \?\? end\}/, "the refused row doesn't say why at its end");
  // A key's pick goes on to the panel, which says why with the toast it always gave.
  const one = composer.slice(composer.indexOf("const pickOne = "), composer.indexOf("const pickAgent = "));
  assert.match(one, /if \(sidekickAsLead\(ref\)\) return;/);
});

test("A click on a model picks it and leaves the one card open, while Enter or a second click closes it, wherever the card is opened", () => {
  const composer = code("Composer.tsx");
  const one = composer.slice(composer.indexOf("const pickOne = "), composer.indexOf("const pickAgent = "));
  assert.match(one, /if \(pickCloses\(how\)\) close\(\);/, "the who panel closes on every pick");
  assert.match(one, /if \(!pickSends\(how\)\) return close\(\);/, "a double click sends the pick twice");
  assert.doesNotMatch(one.replace("if (pickCloses(how)) close();", "").replace("if (!pickSends(how)) return close();", ""), /close\(\)/, "the who panel closes on a pick for some other reason");
  const models = code("Models.tsx");
  assert.match(body(models, "export function ModelPop("), /onPick=\{\(ref, how\) => \(pickSends\(how\) && onPick\(ref\), pickCloses\(how\) && close\(\)\)\}/, "a model's chip closes on every pick");
  assert.match(code("AgentDialog.tsx"), /onPick=\{\(r, how\) => \(pickSends\(how\) && setModel\(r\), pickCloses\(how\) && close\(\)\)\}/, "a new agent's picker closes on every pick");
  assert.match(code("AgentDialog.tsx"), /pick: \(ref, id\) => \(setModel\(ref\), pickLevel\(id\)\) \}/, "a level picked in a new agent's foot closes the picker");
  assert.match(code("security/StartScan.tsx"), /pickCloses\(how\) && close\(\)/, "a scan's picker closes on every pick");
  // The picker says how a pick came: a row's Enter comes as a click of detail 0, and a row already picked says so.
  assert.match(body(models, "export function ModelRow("), /onPick\(id, clickHow\(e\.detail, e\.shiftKey\)\)/);
  assert.match(body(models, "export function ModelPicker("), /onPick=\{\(ref, how\) => \(onPick\(ref, \{ \.\.\.how, again: Boolean\(value && r\.offers\.some\(\(m\) => m\.ref === value\)\) \}\), paired && toPair\(\)\)\}/, "a row already picked doesn't say so, or a new lead doesn't come back to the pair");
  assert.match(body(models, "export function ModelSearch("), /onPick\(rows\[hl\]\.pick\.ref, \{ shiftKey: e\.shiftKey, key: true, again: isOn\(rows\[hl\]\) \}\)/, "Enter in Find isn't a key's pick");
});
test("With a sidekick on, the message box shows one chip, Fusion with its two strokes, and never two models", () => {
  // The owner's ruling (SPEC 4.6, board Main).
  const composer = code("Composer.tsx");
  const chip = composer.slice(composer.indexOf("const whoChip = fused ? ("), composer.indexOf("const LevelIcon"));
  assert.match(composer, /const fused = Boolean\(settings\.sidekick\) && settings\.agent !== "demo";/);
  const on = chip.slice(0, chip.indexOf(") : ("));
  assert.match(on, /<FusionMark size=\{14\} \/>\s*<span className="lc-chip-name" title=\{whoNow\.full\}>\s*Fusion\s*<\/span>/, "the chip isn't Fusion's mark and its name");
  assert.doesNotMatch(on, /ModelMark|lc-who-eff|whoNow\.name|Glyph/, "the Fusion chip shows a model, an agent or an effort");
  const fz = body(code("Models.tsx"), "export function FusionMark(");
  assert.match(fz, /<path d="M3\.45 13\.05 7\.05 2\.95" stroke="currentColor" \/>\s*<path d="M8\.95 13\.05 12\.55 2\.95" stroke="var\(--lc-act\)" \/>/, "Fusion's mark isn't the two strokes, the second in the accent");
});

test("The rail stands at the card's left with a line at its right, its tools scrolling when there are many while your agents and Add a tool stay at its foot", () => {
  const css = sheet("models.css");
  assert.equal(value(blocks(css, ".lc-pk-rail")[0], "box-shadow"), "inset -1px 0 0 var(--lc-hair)", "nothing parts the rail from the list");
  assert.equal(value(blocks(css, ".lc-pk-tools")[0], "flex"), "1 1 0", "many tools push the rail's foot out of the card");
  assert.equal(value(blocks(css, ".lc-pk-tools")[0], "overflow"), "hidden auto");
  const rail = body(code("Models.tsx"), "function ToolRail(");
  const tools = rail.slice(rail.indexOf('<div className="lc-pk-tools">'), rail.indexOf("</div>"));
  assert.match(tools, /tools\.map/);
  assert.doesNotMatch(tools, /places\.map|lc-pk-add/, "your agents or Add a tool scrolls away with the tools");
});



test("A model several sources offer has a Runs from row naming the one that runs it, which opens them in place", () => {
  const models = code("Models.tsx");
  assert.match(body(models, "function ModelUnder("), /\{row\.offers\.length > 1 && <CardRow icon=\{<I\.layers size=\{16\} \/>\} title="Runs from" value=\{shortSource\(sourceOf\(m\), toolLabel\)\} opens data-view="runs"/);
  const picker = body(models, "export function ModelPicker(");
  assert.match(picker, /view === "runs" && shownRow\s*\? \{\s*title: "Runs from",\s*onBack: leave,/, "the row opens no list of sources in place");
  assert.match(picker, /onClick=\{\(\) => \(pickSource\(x\.ref\), leave\(\)\)\}/);
  // In OpenCode the source is who bills, so the only one is said too, as a fact with nothing to press.
  const under = body(models, "function ModelUnder(");
  assert.match(under, /\{onlySource\(row, providers\) && \(\s*<div className="lc-row" data-still data-view="from"[\s\S]*?<b>Runs from<\/b>[\s\S]*?\{shortSource\(sourceOf\(m\), toolLabel\)\}/, "a model of one source doesn't say who bills it");
  assert.match(body(models, "const onlySource ="), /row\.offers\.length === 1 && src !== "" && src !== /);
  assert.match(picker, /const says = shownRow && \(shownRow\.offers\.length > 1 \|\| onlySource\(shownRow, providers\) \|\|/, "with no levels and no switch the source isn't said");
});

test("Starring a model by a key keeps the keyboard on its star as the row moves, and the chip says Fast while any of the models compared runs in it", () => {
  const models = code("Models.tsx");
  assert.match(body(models, "function StarredRow("), /onClick=\{\(e\) => onStar\(e\.detail === 0\)\}/);
  const picker = body(models, "export function ModelPicker(");
  assert.match(picker, /starring\.current = byKey \? nameOf\(r\.pick\) : null/);
  assert.match(picker, /if \(mid\.current\?\.contains\(document\.activeElement\)\) return;[\s\S]*?row\?\.querySelector<HTMLElement>\("\.lc-pk-star"\) \?\? [\s\S]*?\}, \[favs\.join\("\\n"\)\]\);/, "the keyboard falls to the page");
  assert.match(code("Composer.tsx"), /\[model, \.\.\.compare\]\.some\(\(m\) => fastOn\(settings\.fast, m, providers, fastTold\)\)/);
  assert.match(code("Home.tsx"), /rpc\("compare\.start", \{[^\n]*fast: settings\.fast \}\)/, "a comparison goes without what the card shows");
});



test("Fusion turned off or on closes a list it had open in the list's place and clears its Find", () => {
  const panel = body(code("Composer.tsx"), "function WhoPanel(");
  assert.match(panel, /const closeLists = \(\) => setOpen\(""\);/);
  assert.match(panel, /const fusionOn = \(\) => \{\s*if \(solo \|\| own \|\| !freshSide\) return;\s*closeLists\(\);/, "turning Fusion on brings back the list left open");
  assert.match(panel, /const fusionOff = \(\) => \{\s*closeLists\(\);/, "turning Fusion off leaves the list open");
  assert.match(panel, /title="How it works" value=\{howEnd\(ways\)\}/, "How it works doesn't say whose ways they are");
  assert.match(panel, /runs=\{way === "demo" \? undefined : runs\}/, "the foot isn't the model the session runs");
});

test("While a list is open in place, a press on a rail tool or a place closes it first, and Find's results refuse the sidekick as the list does", () => {
  const picker = body(code("Models.tsx"), "export function ModelPicker(");
  // Whole, not one step back: from a line's choices one step is the lines, which still stand in the list's place.
  assert.match(picker, /const pickTool = \(id: string\) => \(leaveCallerList\(inList\), /, "a tool pressed leaves the caller's list open");
  assert.match(picker, /onPlace=\{\(id\) => \(leaveCallerList\(inList\), /, "a place pressed leaves the caller's list open");
  const who = body(code("Composer.tsx"), "function WhoPanel(");
  const lists = who.slice(who.indexOf("let pairList"), who.indexOf("const freshSide"));
  // How the pair works and one line's choices; who helps is the whole picker again (sidekick-pop.test.ts).
  assert.equal((lists.match(/onBack: /g) ?? []).length, 2);
  assert.equal((lists.match(/onClose: \(\) => closeLists\(\)/g) ?? []).length, 2, "a list of Fusion's has no way to be left whole");
  assert.match(picker, /<ModelSearch [^\n]*refuse=\{refuse\}/, "Find's results pick the sidekick");
  const search = body(code("Models.tsx"), "export function ModelSearch(");
  assert.match(search, /pressPicks\(Boolean\(refused\), e\.detail === 0\)/);
  assert.match(search, /value=\{refused \?\? m\.provider\}/);
});

test("Every place gives Effort the word it stores, never one resolved to the tool's default, and says which card holds it, so another model's level carried over is picked by a press", () => {
  const composer = code("Composer.tsx");
  const hook = composer.slice(composer.indexOf("const effort: EffortHook = {"), composer.indexOf("const agentsOn"));
  assert.match(hook, /of: \(\) => settings\.effort,\s*held: \(ref\) => ref === runs,/, "the session picker hands every card the session's level resolved for it, marked as chosen there");
  assert.doesNotMatch(hook, /effortIn\(/, "the session picker resolves the stored word before Effort sees it");
  const models = code("Models.tsx");
  assert.match(models, /<EffortPart list=\{list\} fallback=\{every\.fallback\} value=\{effort\.of\(m\.ref\)\} held=\{effort\.held\?\.\(m\.ref\) \?\? true\}/, "the card doesn't say whether the model holds the effort");
  const pick = body(models, "export function EffortPick(");
  assert.match(pick, /<EffortPart list=\{list\} fallback=\{fallback\} value=\{value\} held=\{held\}/, "EffortPick hands Effort the level resolved to the tool's default, so it reads as chosen");
  const dialog = code("AgentDialog.tsx");
  assert.match(dialog, /const holds = \(ref: string\) => ref === model && effortMine;/);
  assert.match(dialog, /effort=\{\{ of: effortHere, held: holds, pick:/, "the new agent's picker marks another model's level as chosen");
  assert.match(dialog, /<EffortPick modelRef=\{model\} value=\{effortHere\(model\)\} held=\{holds\(model\)\}/);
});

test("The pair in the card is always the session's own, and a level pressed there is the session's effort by its stored word", () => {
  const composer = code("Composer.tsx");
  // The pair draws the picker's own Effort, handed in as `level`, so there is one way a level is read and set.
  assert.match(composer, /\? \(toLead: \(\) => void, level: ReactNode\) => \(/);
  assert.match(composer, /pick: \(ref, id\) => \{\s*if \(ref === runs\) return onSettings\(\{ effort: id \}\);/);
  assert.doesNotMatch(composer, /pickFusion|mineOn|fusionCard/, "another tool's would-be pair is still drawn");
});
test("How Fusion works holds the pair's own ways alone: each effort is with the pair itself, under who it is for, and nowhere twice", () => {
  const composer = code("Composer.tsx");
  assert.doesNotMatch(composer, /line === "effort"/, "an effort is set in How it works too");
  // The lead's comes as the card's `level`; the one drawn here is the sidekick's own.
  assert.deepEqual([...composer.matchAll(/<EffortPart [^\n]*? say="([^"]+)"/g)].map((m) => m[1]), ["The sidekick's effort"], "the lead's effort is set in two places of one card");
  assert.doesNotMatch(composer, /EFFORT_NOTES/, "the old list's notes are left with nothing using them");
});

test("Settings' lead effort saves the tool's own default as no word, so pressing the chosen level again or Delete is saved and not refused", () => {
  const agentic = code("Agentic.tsx");
  assert.match(agentic, /<EffortPick modelRef=\{c\.lead\} value=\{effort\.value\} label="The lead's effort" leave=\{\["ultracode"\]\} onChange=\{\(v\) => save\(\{ pairEffort: settingLevel\(v\) \?\? UNSET \}\)\} \/>/, "Settings' lead effort sends \"\", which settings.save refuses");
});

test("The Effort knob is white in both looks and flat, with no shadow or bevel (board 3 topic 4)", () => {
  const knob = blocks(sheet("models.css"), ".lc-pk-slide-knob")[0];
  assert.equal(value(knob, "background"), "oklch(0.995 0 0)", "the knob isn't the white of the app's switch thumb");
  assert.equal(value(knob, "box-shadow"), undefined, "the knob is bevelled again");
});

test("The card's marks are in their makers' colours wherever it opens, a tool not signed in quieter, its corner is every pop-up's, and what changes fades instead of jumping", () => {
  const css = sheet("models.css");
  assert.equal(value(blocks(css, ".lc-pk .lc-row-tick > .lc-mark")[0] ?? "", "color"), "var(--l-ink)");
  assert.equal(value(blocks(css, ".lc-pk-tool[data-off]")[0] ?? "", "color"), "var(--l-ink-4)", "a tool not signed in reads as the others");
  for (const sel of [".lc-pk .lc-row:not([data-off]) .lc-row-tick > .lc-mark[data-brand]", ".lc-pk-tool:not([data-off]) > .lc-mark[data-brand]"]) assert.equal(value(blocks(css, sel)[0] ?? "", "fill"), "var(--lc-tint, currentColor)", `${sel} is muted again`);
  // The sidebar and the bots' chips still have them.
  assert.match(code("icons.tsx"), /"--lc-tint": typeof tint === "string" \? tint : `url\("#\$\{cut\}"\)`/, "a mark doesn't carry its colour, or Gemini's gradient");
  assert.match(read("brands.ts"), /claude: "#D97757"/);
  // ChatGPT's logo is black and white now (the owner, 2026-12-25), and never grey: black in the light look, white in the dark, its track too.
  for (const b of ["openai", "codex", "grok", "cursor", "ollama", "opencode", "opencodezen", "opencodego", "hermes"]) assert.match(read("brands.ts"), new RegExp(`\\n  ${b}: BLACK_WHITE,`), `${b} has a colour its maker doesn't use`);
  assert.deepEqual([...sheet("app.css").matchAll(/--lc-bw: ([^;]+);/g)].map((m) => m[1]), ["oklch(0.12 0 0)", "oklch(0.995 0 0)"]);
  assert.match(css, /\[data-theme="dark"\] \.lc-pk-slide\[data-bw\] :is\(\.lc-pk-slide-knob, \.lc-pk-slide-dot\[data-on\]\) \{\s*background: oklch\(0\.12 0 0\);/, "a white knob is lost on a white track in the dark");
  assert.equal(value(blocks(css, ".lc-pk[data-side]")[0] ?? "", "border-radius"), "var(--lc-r-menu)", "the card isn't in the pop-up shape");
  const picker = body(code("Models.tsx"), "export function ModelPicker(");
  assert.match(picker, /<div key=\{shownRow\?\.key \?\? ""\} className="lc-pk-fade">/, "what goes with the pick jumps to another model");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lc-pk-fade \{\s*animation: none;/);
});
test("Your agents is a place at the foot of the picker's rail, not a row of the list, and says when it holds the pick", () => {
  const models = code("Models.tsx");
  const rail = body(models, "function ToolRail(");
  assert.match(rail, /className="lc-pk-tool l-focus" data-view=\{p\.id\} data-on=\{p\.on \|\| undefined\} aria-pressed=\{open === p\.id\} aria-haspopup="true" aria-label=\{p\.on \? `\$\{say\}, picked` : say\}/, "a place isn't a rail button pressed while its list is open");
  const picker = body(models, "export function ModelPicker(");
  assert.match(picker, /<ToolRail tools=\{tools\} extras=\{railExtras\} places=\{places\} on=\{placeOpen \|\| form \|\| inList \? "" :/, "a tool stays pressed while a place's list or the pair shows");
  assert.doesNotMatch(picker, /\{places\.map\(\(p\) => \(\s*<button key=\{p\.id\} type="button" className="lc-who-row/, "a place is still a row at the foot");
  // Escape out of a place's list goes back to its rail button.
  assert.match(picker, /rail\.current\?\.querySelector<HTMLElement>\(`\[data-view="\$\{was\}"\]`\)/);
  assert.equal(value(blocks(sheet("models.css"), ".lc-pk-tool[data-on]")[0] ?? "", "color"), "var(--l-ink)", "a place that holds the pick reads as any other");
});

test("Liner's mark in the app is the line comment, two slanted strokes with the second in the accent, and the two turns are gone", () => {
  const icons = code("icons.tsx");
  assert.match(icons, /mark: \(p: P\) => <S \{\.\.\.p\} w=\{2\}><path d="M3\.45 13\.05 7\.05 2\.95" \/><path d="M8\.95 13\.05 12\.55 2\.95" stroke="var\(--l-accent\)" \/><\/S>,/, "the mark isn't the line comment");
  assert.match(icons, /markMono: \(p: P\) => <S \{\.\.\.p\} w=\{2\}>/);
  assert.doesNotMatch(icons, /\bturn(Mono)?: \(p: P\)/, "the two turns are still drawn");
  for (const f of ["AppModel.tsx", "Crew.tsx", "AddonsPage.tsx", "Home.tsx", "Addon.tsx", "Pr.tsx", "Page.tsx", "Models.tsx", "Composer.tsx"]) assert.doesNotMatch(code(f), /\bI\.turn(Mono)?\b/, `${f} still uses the two turns`);
  // The app icon is Bend since 2026-12-22 (the brand's own files, docs/brand/bend): run from source, the Dock gets its PNGs, which are
  // there. Which one, and that a packaged app on macOS 26 is left alone, is desktop/test/app-icon.test.ts's.
  const main = readFileSync(new URL("../../desktop/src/main.ts", import.meta.url), "utf8");
  assert.match(main, /"docs\/brand\/bend", `bend-\$\{finish\}\.png`/, "the Dock isn't given the app's icon when run from source");
  for (const finish of ["white", "sky", "cobalt", "dark"]) assert.ok(readFileSync(new URL(`../../docs/brand/bend/bend-${finish}.png`, import.meta.url)).length > 1000, `the ${finish} icon is missing`);
});

test("Picking an effort level on a model's card leaves the picker open, whether the model is the session's or another one it then picks", () => {
  const composer = code("Composer.tsx");
  const at = composer.indexOf("const effort: EffortHook = {");
  assert.ok(at >= 0, "the composer's effort hook is gone");
  const hook = composer.slice(at, composer.indexOf("\n  };", at));
  assert.match(hook, /if \(ref === runs\) return onSettings\(\{ effort: id \}\);/);
  // Another model's level picks that model to lead; with Fusion on, the sidekick stays.
  assert.match(hook, /onSettings\(\{ agent: `@\$\{ref\}`, \.\.\.\(own \? \{\} : \{ sidekick: undefined \}\), model: undefined, effort: id \}\);/, "another model's level doesn't pick that model");
});

test("With Fusion on, the sidekick's model is refused as the lead the same way whether picked in the list or at a level", () => {
  const composer = code("Composer.tsx");
  const refuse = composer.slice(composer.indexOf("const sidekickAsLead = (ref: string) => {"), composer.indexOf("const pickOne = "));
  assert.match(refuse, /if \(!own \|\| ref !== settings\.sidekick\) return false;\s*toast\("The lead and its sidekick are two different models"/, "the sidekick's model isn't refused with the toast");
  const one = composer.slice(composer.indexOf("const pickOne = "), composer.indexOf("const pickAgent = "));
  assert.match(one, /if \(sidekickAsLead\(ref\)\) return;/, "the list's pick of the sidekick's model isn't refused");
  const at = composer.indexOf("const effort: EffortHook = {");
  const hook = composer.slice(at, composer.indexOf("\n  };", at));
  // Refused before anything is changed: a level pick of the sidekick's model must not drop the sidekick and make it lead.
  assert.match(hook, /if \(sidekickAsLead\(ref\)\) return;\s*onSettings\(\{ agent: `@\$\{ref\}`/, "a level pick of the sidekick's model makes it lead, dropping the sidekick");
  assert.doesNotMatch(hook, /close\(\)|shut\(\)/, "an effort pick closes the picker");
});

test("A list that shows something else starts at its top, so a short list after a long one scrolled down never shows blank", () => {
  const picker = body(code("Models.tsx"), "export function ModelPicker(");
  assert.match(picker, /useLayoutEffect\(\(\) => \{\s*if \(scroll\.current\) scroll\.current\.scrollTop = 0;\s*\}, \[shownList\]\);/, "another list keeps the last one's scroll");
  assert.match(picker, /const shownList = listShown\(\{ tool: toolId, view, finding: Boolean\(query\.trim\(\)\), source, inList: inList\?\.title, pair: form \}\);/);
  // A row given the keyboard back in it (Older versions, at a long list's end) is brought into sight, and so is the pick when a row comes under the list.
  assert.match(picker, /if \(to && scroll\.current\?\.contains\(to\)\) to\.scrollIntoView\(\{ block: "nearest" \}\);/);
  assert.match(picker, /if \(extraRow\) pickedRow\(\)\?\.scrollIntoView\(\{ block: "nearest" \}\);/);
  // No scrollbar is drawn, so the last row fades while there is more below it.
  assert.match(picker, /data-more=\{more \|\| undefined\} onScroll=\{measure\}/);
  assert.match(value(blocks(sheet("models.css"), ".lc-pk-scroll[data-more]")[0] ?? "", "mask-image") ?? "", /^linear-gradient/);
});
