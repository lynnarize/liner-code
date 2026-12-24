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
  assert.match(code("security/StartScan.tsx"), /<Row key=\{p\.id\} title=\{p\.name\} which=\{p\.path\} whichPath/, "a scan's projects can't be told apart by path");
  assert.equal(code("AgentDialog.tsx").match(/which=\{(shortPath\()?x\.path/g)?.length, 2, "skills of one name can't be told apart by path");
  // The copies are rows of the panel's Versions tab since the redraw (2026-12-13): their frames and time are the row's value.
  assert.match(code("design/Versions.tsx"), /value=\{`\$\{v\.frames\}/, "a design's copies can't be told apart by their frames");
  assert.match(code("design/Pictures.tsx"), /which=\{p\} whichPath/, "pictures of one name can't be told apart by folder");
});

test("A tool of several sources shows them as one chip at the Find row's end, which opens them as a list in place", () => {
  const models = code("Models.tsx");
  // The row of buttons doesn't fit beside Find, so the chip is the switch however many sources there are.
  assert.match(models, /\{ends && stepped && \(\s*<button type="button" className="lc-pk-chip lc-pk-srcchip/, "no chip stands for the sources");
  assert.doesNotMatch(models, /className="lc-pk-src"|switchAsChip/, "the sources are still a row of buttons for two");
  assert.doesNotMatch(read("picker.ts"), /switchAsChip|SWITCH_BUTTONS/, "the rule for buttons or a chip is left with nothing using it");
  assert.match(models, /view === "sources" && tool/, "the chip opens no list of sources in place");
  const css = sheet("models.css");
  assert.equal(value(blocks(css, ".lc-pk-chip.lc-pk-srcchip")[0] ?? "", "min-width"), "0");
  assert.equal(value(blocks(css, ".lc-pk-chip")[0], "height"), "24px");
  assert.equal(value(blocks(css, ".lc-pk-chip")[0], "border-radius"), "var(--lc-pk-r)", "the chip's corner isn't the picker's rows'");
});
test("A row offered by several sources is starred and unstarred by all its ids, the foot's star pressed as the list's Starred has it", () => {
  const models = code("Models.tsx");
  assert.doesNotMatch(models, /star\((m|r\.pick)\.ref\)/, "a star still acts on one id of a row several sources offer");
  assert.match(body(models, "export function StarButton("), /const fav = refs\.some\(\(r\) => favs\.includes\(r\)\);[\s\S]*star\(refs\)/, "the foot's star isn't the row's");
  assert.match(body(models, "function ModelFoot("), /<StarButton refs=\{row\.offers\.map\(\(x\) => x\.ref\)\} \/>/, "the foot stars one id of its model");
  assert.match(body(models, "export function ModelPicker("), /starred: \(m\) => favs\.includes\(m\.ref\)/);
});
test("The foot shows the model picked and never the one pointed at, so nothing in the picker follows the pointer but the hover plate", () => {
  const models = code("Models.tsx");
  const picker = body(models, "export function ModelPicker(");
  assert.match(picker, /const shownKey = withFoot \? footOf\(value, runs, details !== undefined\) : null;/, "the foot doesn't follow the pick");
  assert.doesNotMatch(picker, /onPointerOver|onPointerLeave|onFocus=|aimOf|point\(/, "the foot turns to a row pointed at or focused");
  assert.doesNotMatch(models, /\bDwell\b|aimAt|settle\(|DWELL_MS|useEasedHeight|overCard|data-aim|onLit|cardKey/, "the pointer's dwell is left behind");
  assert.doesNotMatch(read("picker.ts"), /DWELL_MS|export function settle|cardKey/, "the dwell's rules are left with nothing using them");
  // A tool pressed on the rail changes the list, never the foot; with Fusion on it shows that tool's models to lead.
  assert.match(picker, /const pickTool = \(id: string\) => \(leaveCallerList\(callerList\), setToolId\(id\), setView\(""\), setQuery\(""\), setLeading\(paired\)\);/);
});
test("The arrow keys reach every row of the picker and Right goes into its foot, Left and Escape there coming back to the row it left", () => {
  assert.match(code("Session.tsx"), /first=\{<Row title="Automatic" rove /, "the Reviewer's Automatic is skipped by Up and Down");
  assert.match(body(code("ui.tsx"), "export function Row("), /data-rove=\{rove \|\| undefined\}/, "a Row can't be one the arrows walk");
  const models = code("Models.tsx");
  assert.match(body(models, "export function StarButton("), /className="lc-pk-ib l-focus" data-rove/, "the foot's star is skipped by Up and Down");
  assert.match(body(models, "function ModelFoot("), /className="lc-pk-segb l-focus" data-rove aria-pressed=\{x\.ref === m\.ref\}/, "the foot's sources are skipped, or don't say which runs it");
  const picker = body(models, "export function ModelPicker(");
  assert.match(picker, /det\.current\?\.querySelector<HTMLElement>\("\[data-rove\]:not\(:disabled\)"\)/, "Right doesn't go to the foot's first control");
  assert.match(picker, /leftRow\.current = from;/, "the row Right left from isn't kept for the way back");
  assert.match(picker, /if \(det\.current\?\.contains\(t\)\) \(e\.preventDefault\(\), backFromFoot\(\)\);/, "Escape in the foot closes the picker instead of coming back to the row");
  assert.match(picker, /if \(e\.key === "ArrowLeft" && !typing\) \(e\.preventDefault\(\), backFromFoot\(\)\);/, "Left in the foot doesn't come back to the row");
  // The list's walk leaves the foot to its own keys.
  assert.match(picker, /else rove\(e, mid\.current, det\.current\);/, "Up and Down in the list run on into the foot");
});
test("The picker draws no price: no row, no search result, no source, no foot and no pair says what a model costs", () => {
  const models = code("Models.tsx");
  assert.doesNotMatch(models, /price|isFree|lc-pk-from|FromSaid|fromWords/, "the picker still draws a price or a row's sources");
  const row = body(models, "export function ModelRow(");
  assert.match(row, /<Mark kind=\{markOf\(id\)\} size=\{14\} \/>\s*<span className="lc-who-row-t">\{label\}<\/span>/, "a row isn't the mark and the name");
  const picker = read("picker.ts");
  assert.doesNotMatch(picker, /priceSaid|isFree|sourcesInOrder/, "a price's words are left with nothing using them");
  const composer = code("Composer.tsx");
  assert.doesNotMatch(composer, /PairCost|CostMini|costScale|pairCostOf|costOf/, "Fusion still draws its cost");
  assert.throws(() => read("PairCost.tsx"), "the pair's cost drawing is left with nothing using it");
  const css = sheet("models.css");
  assert.doesNotMatch(css, /lc-pk-price|lc-pk-from|lc-pk-runs|lc-pk-meter/, "the price's look is left in the sheet");
  assert.doesNotMatch(sheet("app.css"), /\.lc-cost/, "the pair's cost look is left in the sheet");
  // The name has first call on the room left: it shrinks only once nothing else on the row can.
  assert.equal(value(blocks(css, ".lc-pk-row > .lc-who-row-t")[0] ?? "", "flex"), "0 1 auto");
});
test("The source switch's choice is written through contracts' Settings from the latest value, and nothing dead is left of the old picker", () => {
  const models = code("Models.tsx");
  assert.doesNotMatch(models, /WithSources|as Partial<EngineSettings>/, "the sources are still read through a local type");
  assert.match(models, /const writeSources = sourceWriter\(/, "a choice is written from the value one render saw");
  assert.doesNotMatch(models, /modelsOfTool/, "modelsOfTool is left with nothing using it");
  assert.doesNotMatch(sheet("models.css"), /lc-who-line\b/, ".lc-who-line is left with nothing using it");
  assert.match(body(models, "export function ModelPicker("), /const olderHere = older\.length > 0 && !form && !inList;/);
  assert.doesNotMatch(models, /rowsAll\.length/, "the tool's count counts what the source switch leaves out");
});

test("The picker's card is never taller than the room its bare Pop was given, only the models' part giving way", () => {
  const ui = code("ui.tsx");
  assert.match(ui, /panelSide\(\{ h, below, above, prefer, keep, keepMin: KEEP_MIN, whole, least: says === "all" \? h : says \? Number\(says\) : undefined \}\)/, "a Pop's side isn't chosen by panelSide");
  assert.match(ui, /within, bare, out, least\);/, "a bare Pop isn't placed as a whole panel");
  assert.match(ui, /\.\.\.\(at\.max !== undefined \? \{ "--lc-pop-room": `\$\{at\.max\}px` \}/, "the room isn't handed to the picker's card");
  assert.match(ui, /p\.style\.removeProperty\("--lc-pop-room"\)/, "the card is measured at the room it was fitted to");
  const css = sheet("models.css");
  assert.equal(value(blocks(css, ".lc-pk")[0], "--lc-pk-tall"), "min(var(--lc-pk-h, 480px), calc(100vh - 96px), var(--lc-pop-room, 100vh))", "the card keeps 480 whatever room it was given");
  // The list hugs its rows up to that room since the 2026-12-04 polish (CHAT-22); the rail runs the card's height, whichever is taller.
  assert.equal(value(blocks(css, ".lc-pk-mid")[0], "max-height"), "var(--lc-pk-tall)");
  assert.equal(value(blocks(css, ".lc-pk[data-side] .lc-pk-rail")[0], "align-self"), "stretch", "the rail doesn't run the card's height");
  assert.equal(value(blocks(css, ".lc-pk-rail")[0], "max-height"), "var(--lc-pk-tall)");
  assert.equal(value(blocks(css, ".lc-pk-scroll")[0], "flex"), "1 100000 auto", "the models' part doesn't give way before the foot does");
});
test("The Effort head is one line: the label, whose levels they are going whole when there is no room, and the level at the right, never cut", () => {
  const css = sheet("models.css");
  const head = blocks(css, ".lc-pk-eh")[0];
  assert.equal(value(head, "flex-direction"), undefined, "the head is a column of two lines again");
  assert.equal(value(head, "align-items"), "center");
  // Whose levels wraps onto a line the head hides, rather than being cut to "from Cl…".
  const left = blocks(css, ".lc-pk-eh-l")[0];
  assert.equal(value(left, "flex-wrap"), "wrap", "whose levels is cut mid-word instead of going whole");
  assert.equal(value(left, "height"), "20px");
  assert.equal(value(left, "overflow"), "hidden");
  assert.equal(value(blocks(css, ".lc-pk-eh-by")[0], "flex"), "none");
  assert.equal(value(blocks(css, ".lc-pk-eh-by")[0], "white-space"), "nowrap");
  assert.equal(value(blocks(css, ".lc-pk-eh-now")[0], "flex"), "none", "the level is cut");
  assert.equal(value(blocks(css, ".lc-pk-eh-now")[0], "font-weight"), "500");
  assert.equal(value(blocks(css, ".lc-pk-eh-now[data-own]")[0], "color"), "var(--l-ink-3)", "the tool's own default isn't in the third ink");
  const part = body(code("Models.tsx"), "export function EffortPart(");
  assert.match(part, /<span className="lc-pk-eh-l">\s*<b>\{label\}<\/b>\s*\{tool && <span className="lc-pk-eh-by">from \{tool\}<\/span>\}\s*<\/span>\s*<span className="lc-pk-eh-now" data-own=\{!level \|\| undefined\}>\s*\{name\}/, "the head isn't the label, whose levels, then the level");
  assert.match(part, /const name = level \? levelName\(level\.label\) : "Its own default";/);
  assert.match(part, /Its own default until you pick one/, "the head's tooltip lost its ending while the tool's own default runs");
  // What the level does is one grey line under the track (board 3 topic 4), Ultracode's words while it is on; the old extras' rows are gone.
  assert.match(part, /<p className="lc-pk-esay">\{levelSay\(level, shown\.extra \? ultra : undefined\)\}<\/p>/);
  assert.equal(blocks(css, ".lc-pk-xr-t > span").length, 0, "the extras' switch rows are still drawn");
  // How it works › The lead's effort uses the same part.
  assert.match(code("Composer.tsx"), /<EffortPart list=\{efforts\.list\} [^\n]*label="The lead's effort"/);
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
  // The foot's Effort line is the same slider of the model's own levels, drawn 18 high with a 14px knob 2 in.
  assert.match(body(models, "function ModelFoot("), /<EffortLine list=\{list\}/, "the foot doesn't hold the model's Effort");
  // A model of none says it runs at its own default, with no track (Fusion's keyed lines leave it out).
  assert.match(body(models, "export function EffortLine("), /const track = effortTrack\(list\);[\s\S]*if \(!track\.length\)\s*return keyed \? null : \([\s\S]*Its own default[\s\S]*<EffortSlider levels=\{track\}/, "the foot's Effort isn't the model's own levels, or draws a track for a model of none");
  assert.doesNotMatch(models, /view === "effort"|effortOf/, "the narrow form's Effort view is left behind");
  const foot = sheet("models.css");
  // One track size in the app: the foot's is the 24px track EffortPart draws elsewhere, with nothing of its own but its room on the line.
  const footTrack = [...foot.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.lc-pk-fl [^,{]*(lc-pk-slide|lc-dither)/.test(m[1]));
  assert.deepEqual(footTrack.map((m) => m[1].trim()), [".lc-pk-fl .lc-pk-slide"], "the foot's track has a size or motion of its own again");
  assert.equal(value(footTrack[0][2], "height"), undefined, "the foot's track has a height of its own again");
  assert.doesNotMatch(foot, /100% - 18px|right: 9px/, "the 18px track's maths is left behind");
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
  assert.doesNotMatch(slider, /--lc-pk-tint/, "the fill takes the model's maker's colour again, not the one accent");
  assert.doesNotMatch(models, /lc-pk-slide-dots|const DOTS|lc-pk-slide-ascii|const RAMP/, "an older fill is left behind");
  const fill = blocks(css, ".lc-pk-slide-fill")[0];
  // The knob's centre travels from 10 to the width less 10; the fill, as wide as the track, is moved so its end is 2px past the knob.
  assert.equal(value(fill, "transform"), "translateX(calc((var(--lc-pk-fill, 0) - 1) * (100% - var(--lc-pk-track, 20px))))", "the fill doesn't end as a half circle just outside the knob");
  // Ink since the redesign (2026-12-22): the one red thing by the box is Send.
  assert.equal(value(fill, "background"), "var(--l-ink)", "the fill isn't the solid ink");
  const knob = blocks(css, ".lc-pk-slide-knob")[0];
  assert.equal(value(knob, "right"), "2px", "the knob isn't at the fill's end, 2 in");
  assert.equal(value(knob, "width"), "calc(var(--lc-pk-track, 20px) - 4px)");
  assert.equal(value(knob, "height"), "calc(var(--lc-pk-track, 20px) - 4px)");
  assert.equal(value(knob, "border-radius"), "50%", "the knob isn't round");
  assert.equal(value(fill, "border-radius"), "999px", "the fill isn't round");
  // Every stop's dot (2 by 2 since board 3) is always drawn, under the fill (which comes after the stops), so none appears or goes on its own.
  assert.doesNotMatch(slider, /data-tick/, "a tick still comes and goes with the level");
  assert.ok(slider.indexOf('className="lc-pk-slide-stop"') < slider.indexOf('className="lc-pk-slide-fill"'), "the fill is drawn under the ticks");
  assert.equal(value(blocks(css, ".lc-pk-slide-stop::after")[0], "width"), "2px");
  assert.equal(value(blocks(css, ".lc-pk-slide-stop::after")[0], "height"), "2px");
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

test("Fusion is a switch at the card's very bottom beside Older versions, and while it is on the card opens on the pair alone: Lead, Effort, Sidekick and How it works", () => {
  // Board B: no Fusion row pinned under Find, no card under a side card, no cost.
  const composer = code("Composer.tsx");
  const panel = body(composer, "function WhoPanel(");
  assert.doesNotMatch(panel, /data-way="pair"|const fusionRow|first=\{solo \? undefined : fusionRow\}|Enable Fusion|lc-pk-sidek/, "Fusion is still a row under Find, or its old card");
  assert.match(panel, /<button type="button" role="switch" aria-checked=\{own\} className="lc-who-row lc-pk-fzrow l-focus"[^\n]*title=\{own \|\| freshSide \? "The lead plans, decides and reviews\. The sidekick does the work the lead hands it\." : "Needs two different models ready"\}[^\n]*>\s*<FusionMark size=\{14\} \/>\s*<span className="lc-who-row-t">Fusion<\/span>\s*<span className="lc-pk-sw" data-on=\{own \|\| undefined\} aria-hidden \/>/, "the switch isn't Fusion's mark, its name and a switch, with what it does as its tooltip");
  assert.match(panel, /footEnd=\{solo \|\| way === "demo" \? undefined : fusionSwitch\}/, "the Fusion switch is offered in a side chat or for the Demo run");
  assert.match(panel, /details=\{solo \? undefined : pairBlock\}/, "the card isn't the pair's while Fusion is on");
  const pair = panel.slice(panel.indexOf("const pairBlock ="), panel.indexOf("let pairList"));
  assert.match(pair, /own && lead && side \?/, "the pair shows while Fusion is off");
  assert.match(pair, /<span className="lc-pk-k">Lead<\/span>/);
  // The list and the pair at once left each too little room, with two scrollers (the owner, 2026-12-23): the lead is picked behind its row.
  assert.match(pair.slice(0, pair.indexOf("<EffortLine")), /<button type="button" className="lc-who-row l-focus" data-rove data-view="lead" [^\n]*onClick=\{toLead\}>/, "the lead's row doesn't open the models");
  const card = body(code("Models.tsx"), "export function ModelPicker(");
  assert.match(card, /const form = paired && !leading && !view && !query\.trim\(\) && !callerList;/);
  assert.match(card, /const shows = withFoot && !paired && !inList && shownRow !== undefined;/, "a foot stands under the pair's rows or under how it works");
  assert.match(card, /data-fits=\{fits \|\| undefined\} data-least=\{side \? \(fits \? "all" : WHOLE_MIN\) : undefined\}/, "the card doesn't ask for the room its rows need");
  assert.match(sheet("models.css"), /\.lc-pk\[data-side\]\[data-fits\] \.lc-pk-mid \{\s*align-self: stretch;\s*height: auto;/);
  assert.match(pair, /<EffortLine list=\{efforts\.list\} [^\n]*label="Effort" say="The lead's effort" keyed/, "the lead's effort isn't the foot's Effort line");
  // Since 2026-12-12 the Sidekick line opens a pop-up of its own, the whole picker (sidekick-pop.test.ts).
  assert.match(pair, /\{sideChooser\(side\)\}/, "the sidekick's row doesn't open its chooser");
  // How it works is labelled as Lead and Sidekick are since the 2026-12-04 polish (CHAT-37).
  assert.match(pair, /<span className="lc-pk-k lc-pk-how">How it works<\/span>/);
  // How the pair works opens in the list's place, the Find row turning to a back arrow and its title.
  assert.match(panel, /title: "How Fusion works here",\s*onBack: shut,/, "how the pair works has no way back");
  assert.match(panel, /inList=\{solo \? undefined : pairList\}/);
  const models = code("Models.tsx");
  const picker = body(models, "export function ModelPicker(");
  assert.match(picker, /if \(inList\) body = inList\.body;/, "a caller's list doesn't take the list's place");
  assert.match(picker, /<button type="button" className="lc-pk-ib lc-pk-back l-focus" aria-label=\{`Back from \$\{inList\.title\}`\}/, "the Find row doesn't turn to a back arrow");
  // At the foot row: Older versions with its count and no chevron, then the caller's switch.
  const foot = picker.slice(picker.indexOf('<div className="lc-pk-foot">'));
  assert.match(foot, /<span className="lc-who-row-n">\{older\.length\}<\/span>\s*<\/button>\s*\)\}\s*\{footEnd\}/, "Older versions keeps its chevron, or the switch isn't at its right");
  // The switch is drawn as the app's: the control fill off, the accent on.
  const css = sheet("models.css");
  assert.equal(value(blocks(css, ".lc-pk-sw")[0], "background"), "var(--lc-g4)");
  assert.equal(value(blocks(css, ".lc-pk-sw[data-on]")[0], "background"), "var(--lc-act)");
  assert.equal(value(blocks(css, ".lc-pk-foot > .lc-pk-fzrow")[0] ?? "", "margin-left"), "auto", "with no older versions the switch doesn't stand at the right");
  // StartPick's pinned Fusion choice (Settings) keeps its pair cut with an ellipsis.
  assert.match(models, /<span className="lc-pk-pair" title=\{c\.note\}>/, "a pinned choice's note is clipped mid-letter");
});

test("With Fusion on the sidekick's row is grey, says Sidekick at its end and does not pick, and a key's pick of it is refused with the toast", () => {
  const composer = code("Composer.tsx");
  assert.match(body(composer, "function WhoPanel("), /refuse=\{own && settings\.sidekick \? \(ref\) => \(ref === settings\.sidekick \? "Sidekick" : undefined\) : once\?\.on \? \(ref\) => \(splitModel\(ref\)\.provider !== once\.tool \? OTHER_TOOL : undefined\) : undefined\}/, "the sidekick's row isn't refused while Fusion is on");
  const row = body(code("Models.tsx"), "export function ModelRow(");
  assert.match(row, /data-off=\{refused \? true : undefined\}/);
  assert.match(row, /aria-disabled=\{refused \? true : undefined\}/, "the refused row doesn't say it is unavailable");
  assert.match(row, /onClick=\{\(e\) => pressPicks\(Boolean\(refused\), e\.detail === 0\) && onPick\(/, "a click on the refused row picks it");
  assert.match(row, /\{refused && <span className="lc-pk-eff lc-pk-end">\{refused\}<\/span>\}/, "the refused row doesn't say why at its end");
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
  assert.match(body(models, "export function ModelPicker("), /onPick=\{\(ref, how\) => \(onPick\(ref, \{ \.\.\.how, again: on \}\), paired && toPair\(\)\)\}/, "a row already picked doesn't say so, or a new lead doesn't come back to the pair");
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

test("The rail and the cards start on one line, and a hairline parts the models' scroll from the foot rows", () => {
  const css = sheet("models.css");
  assert.equal(value(blocks(css, ".lc-pk")[0], "align-items"), "start", "the rail and the cards don't share their top");
  for (const sel of [".lc-pk-rail", ".lc-pk-mid", ".lc-pk-side"]) for (const b of blocks(css, sel)) assert.equal(value(b, "margin-top") ?? value(b, "margin"), undefined, `${sel} is moved off the shared top`);
  assert.equal(value(blocks(css, ".lc-pk-foot")[0], "box-shadow"), "inset 0 0.5px 0 var(--lc-line2)", "nothing parts the scroll from the foot rows");
  assert.equal(value(blocks(css, ".lc-pk-scroll")[0], "min-height"), "92px", "short of room the list can be pushed to nothing");
});

test("Short of room the foot gives way and scrolls inside itself, the list keeps three rows and the foot row is never cut", () => {
  const css = sheet("models.css");
  // A Pop given less than about 300px (Claude Code leading a pair, a 143px pair block) pushed the list to nothing and cut the Fusion row.
  const det = blocks(css, ".lc-pk-mid > .lc-pk-det")[0] ?? "";
  assert.equal(value(det, "flex"), "0 1 auto", "the foot doesn't give way");
  assert.equal(value(det, "min-height"), "0");
  assert.equal(value(det, "overflow"), "hidden auto", "the foot is cut instead of scrolling");
  // Three menu rows (28) and the 4 the list stands in at its top and foot.
  assert.equal(value(blocks(css, ".lc-pk-scroll")[0], "min-height"), "92px", "the list doesn't keep three rows");
  assert.equal(value(blocks(css, ".lc-pk-scroll")[0], "padding"), "4px");
  assert.equal(value(blocks(css, ".lc-pk-mid > *")[0], "flex"), "none", "the foot row gives way");
  assert.equal(blocks(css, ".lc-pk-mid > .lc-pk-foot").length, 0, "the foot row is let shrink");
});

test("The foot's first line keeps its star and eight letters of the name whatever the sources, three or more being one chip that opens them in place", () => {
  const css = sheet("models.css");
  assert.equal(value(blocks(css, ".lc-pk-sh-t")[0], "min-width"), "8ch", "the name can shrink to nothing");
  assert.equal(value(blocks(css, ".lc-pk-seg")[0], "flex"), "0 1 auto", "the source chips push the star out");
  assert.equal(value(blocks(css, ".lc-pk-sh > .lc-pk-ib")[0] ?? "", "flex"), "none", "the star can be cut");
  const models = code("Models.tsx");
  assert.match(body(models, "function ModelFoot("), /\{sourcesAsChip\(row\.offers\.length\) \? \(\s*<button type="button" className="lc-pk-chip lc-pk-srcchip l-focus" data-rove data-view="runs"/, "three sources or more are not one chip");
  const picker = body(models, "export function ModelPicker(");
  assert.match(picker, /view === "runs" && shownRow\s*\? \{\s*title: "Where it runs from",\s*onBack: leave,/, "the chip opens no list of sources in place");
  assert.match(picker, /onClick=\{\(\) => \(pickSource\(x\.ref\), leave\(\)\)\}/);
});

test("The Effort line's label and level column are whole pixels wide and the column fits the model's widest level, so nothing is cut and the knob stays sharp", () => {
  const css = sheet("models.css");
  assert.equal(value(blocks(css, ".lc-pk-fl-l")[0], "width"), "40px", "the label leaves the track on a fraction of a pixel");
  assert.equal(value(blocks(css, ".lc-pk-fl-now")[0], "display"), "inline-grid", "the level names aren't stacked, so the widest can't set the width");
  assert.equal(value(blocks(css, ".lc-pk-fl-now > span")[0], "grid-area"), "1 / 1");
  assert.equal(value(blocks(css, ".lc-pk-fl-now > span:not([data-now])")[0], "visibility"), "hidden");
  const line = body(code("Models.tsx"), "export function EffortLine(");
  assert.match(line, /const names = levelNames\(track\);/, "the column doesn't hold every level's name");
  assert.match(line, /el\.style\.width = `\$\{Math\.ceil\(el\.getBoundingClientRect\(\)\.width\)\}px`;/, "the column's width isn't rounded to a whole pixel");
  assert.doesNotMatch(css, /\.lc-pk-fl-now \{[^}]*width: 52px/, "the column is a fixed width that cuts Extra high");
});

test("Fusion turned off or on closes a list it had open in the list's place and clears its Find", () => {
  const panel = body(code("Composer.tsx"), "function WhoPanel(");
  // The sidekick's list and its Find left the list's place on 2026-12-12 for a pop-up of their own (sidekick-pop.test.ts).
  assert.match(panel, /const closeLists = \(\) => setOpen\(""\);/);
  assert.match(panel, /const fusionOn = \(\) => \{\s*if \(solo \|\| own \|\| !freshSide\) return;\s*closeLists\(\);/, "turning Fusion on brings back the list left open");
  assert.match(panel, /const fusionOff = \(\) => \{\s*closeLists\(\);/, "turning Fusion off leaves the list open");
  assert.match(panel, /howNote\(CLASS_TAG\[ways\.cls\], changed, CLASS_WORD\[ways\.cls\]\)/, "How it works cuts its count");
  assert.match(panel, /runs=\{way === "demo" \? undefined : runs\}/, "the foot isn't the model the session runs");
});

test("While a list is open in place, a press on a rail tool or a place closes it first, and Find's results refuse the sidekick as the list does", () => {
  const picker = body(code("Models.tsx"), "export function ModelPicker(");
  // Whole, not one step back: from a line's choices one step is the lines, which still stand in the list's place.
  assert.match(picker, /const pickTool = \(id: string\) => \(leaveCallerList\(callerList\), /, "a tool pressed leaves the caller's list open");
  assert.match(picker, /onPlace=\{\(id\) => \(callerList \? \(leaveCallerList\(callerList\), enter\(id\)\)/, "a place pressed leaves the caller's list open");
  const who = body(code("Composer.tsx"), "function WhoPanel(");
  const lists = who.slice(who.indexOf("let pairList"), who.indexOf("const freshSide"));
  // Two since 2026-12-12: how the pair works and one line's choices; the sidekick is picked in a pop-up of its own.
  assert.equal((lists.match(/onBack: /g) ?? []).length, 2);
  assert.equal((lists.match(/onClose: \(\) => closeLists\(\)/g) ?? []).length, 2, "a list of Fusion's has no way to be left whole");
  assert.match(picker, /<ModelSearch [^\n]*refuse=\{refuse\}/, "Find's results pick the sidekick");
  const search = body(code("Models.tsx"), "export function ModelSearch(");
  assert.match(search, /pressPicks\(Boolean\(refused\), e\.detail === 0\)/);
  assert.match(search, /\{refused \?\? r\.pick\.provider\}/);
});

test("Every place gives Effort the word it stores, never one resolved to the tool's default, and says which card holds it, so another model's level carried over is picked by a press", () => {
  const composer = code("Composer.tsx");
  const hook = composer.slice(composer.indexOf("const effort: EffortHook = {"), composer.indexOf("const agentsOn"));
  assert.match(hook, /of: \(\) => settings\.effort,\s*held: \(ref\) => ref === runs,/, "the session picker hands every card the session's level resolved for it, marked as chosen there");
  assert.doesNotMatch(hook, /effortIn\(/, "the session picker resolves the stored word before Effort sees it");
  const models = code("Models.tsx");
  assert.match(models, /<EffortLine list=\{list\} fallback=\{fallback\} value=\{effort\.of\(m\.ref\)\} held=\{effort\.held\?\.\(m\.ref\) \?\? true\}/, "the foot doesn't say whether the model holds the effort");
  const pick = body(models, "export function EffortPick(");
  assert.match(pick, /<EffortPart list=\{list\} fallback=\{fallback\} value=\{value\} held=\{held\}/, "EffortPick hands Effort the level resolved to the tool's default, so it reads as chosen");
  const dialog = code("AgentDialog.tsx");
  assert.match(dialog, /const holds = \(ref: string\) => ref === model && effortMine;/);
  assert.match(dialog, /effort=\{\{ of: effortHere, held: holds, pick:/, "the new agent's picker marks another model's level as chosen");
  assert.match(dialog, /<EffortPick modelRef=\{model\} value=\{effortHere\(model\)\} held=\{holds\(model\)\}/);
});

test("The pair in the foot is always the session's own and hands the lead's Effort its stored word", () => {
  const composer = code("Composer.tsx");
  assert.match(composer, /<EffortLine list=\{efforts\.list\} fallback=\{efforts\.fallback\} value=\{settings\.effort\} [^\n]*onPick=\{\(id\) => onSettings\(\{ effort: id \}\)\}/, "the pair's Effort resolves the stored word or doesn't set the session's effort");
  assert.doesNotMatch(composer, /pickFusion|mineOn|fusionCard/, "another tool's would-be pair is still drawn");
});
test("Fusion's How it works picks the lead's effort with the same slider and switches as Fusion's card, not a list of levels of its own", () => {
  const composer = code("Composer.tsx");
  assert.match(composer, /line === "effort" && \(\s*<>\s*<EffortPart list=\{efforts\.list\} fallback=\{efforts\.fallback\} value=\{settings\.effort\} label="The lead's effort"[^\n]*onPick=\{\(id\) => pickLine\("effort", id\)\} \/>/, "How it works › The lead's effort isn't the shared Effort part");
  assert.doesNotMatch(composer, /effortParts\(efforts\.list\)\.levels\.map/, "How it works keeps its own list of effort levels");
  assert.doesNotMatch(composer, /EFFORT_NOTES/, "the old list's notes are left with nothing using them");
});

test("Settings' lead effort saves the tool's own default as no word, so pressing the chosen level again or Delete is saved and not refused", () => {
  const agentic = code("Agentic.tsx");
  assert.match(agentic, /<EffortPick modelRef=\{c\.lead\} value=\{settings\.pairEffort \?\? ""\} label="The lead's effort" onChange=\{\(v\) => save\(\{ pairEffort: settingLevel\(v\) \?\? UNSET \}\)\} \/>/, "Settings' lead effort sends \"\", which settings.save refuses");
});

test("The Effort knob is white in both looks and flat, with no shadow or bevel (board 3 topic 4)", () => {
  const knob = blocks(sheet("models.css"), ".lc-pk-slide-knob")[0];
  assert.equal(value(knob, "background"), "oklch(0.995 0 0)", "the knob isn't the white of the app's switch thumb");
  assert.equal(value(knob, "box-shadow"), undefined, "the knob is bevelled again");
});

test("In the picker the marks are in their makers' colours, a row's corner follows the card's, and the hover plate and the fades move instead of jumping", () => {
  const css = sheet("models.css");
  // Colour only in the picker, only on a logo (a stroke icon such as the cube would fill solid), and grey for a tool not signed in.
  assert.equal(value(blocks(css, ".lc-pk .lc-mark[data-brand]")[0] ?? "", "fill"), "var(--lc-tint, currentColor)", "the picker's marks aren't in their makers' colours");
  assert.equal(value(blocks(css, ".lc-pk-tool[data-off] .lc-mark[data-brand]")[0] ?? "", "fill"), "currentColor", "a tool not signed in is drawn in colour");
  assert.equal(blocks(css, ".lc-pk .lc-mark").length, 0, "a stroke icon in the picker is filled solid");
  assert.match(code("icons.tsx"), /"--lc-tint": typeof tint === "string" \? tint : `url\("#\$\{cut\}"\)`/, "a mark doesn't carry its colour, or Gemini's gradient");
  const brands = read("brands.ts");
  assert.match(brands, /claude: "#D97757"/);
  assert.match(brands, /gemini: \[/, "Gemini isn't its gradient");
  assert.doesNotMatch(brands, /\n  (openai|grok|cursor|opencode|ollama): "#/, "a maker drawn in black is given a colour");
  // A small control keeps the row token; a row and its plate 4 in from the card's 16 take the menu row's 12 (One card,
  // 2026-12-14), and a list row's 8 where the picker is drawn flat in a dialog.
  assert.equal(value(blocks(css, ".lc-pk")[0] ?? "", "--lc-pk-r"), "var(--lc-r-row)", "a small control's corner isn't the row's");
  assert.equal(value(blocks(css, ".lc-pk")[0] ?? "", "--lc-pk-row"), "var(--lc-r-row)", "a row drawn flat isn't a list row's 8");
  assert.equal(value(blocks(css, ".lc-pk[data-side]")[0] ?? "", "--lc-pk-row"), "var(--lc-r-menu-row)", "a row in the card isn't 12 inside the 16");
  assert.equal(value(blocks(css, ".lc-pk .lc-who-row")[0], "border-radius"), "var(--lc-pk-row)");
  assert.equal(value(blocks(css, ".lc-pk-plate")[0], "border-radius"), "var(--lc-pk-row)");
  assert.equal(value(blocks(css, ".lc-pk-ib")[0], "border-radius"), "var(--lc-pk-r)");
  assert.equal(value(blocks(css, ".lc-pk[data-side]")[0] ?? "", "border-radius"), "var(--lc-r-menu)", "the card isn't in the menu shape");
  // One plate slides under the rows; the rows in the list don't light themselves.
  const models = code("Models.tsx");
  const picker = body(models, "export function ModelPicker(");
  assert.match(picker, /<HoverPlate within=\{scroll\} reset=/, "the list has no sliding plate");
  assert.match(value(blocks(css, ".lc-pk-plate")[0], "transition") ?? "", /transform 160ms/);
  assert.equal(value(blocks(css, ".lc-pk-scroll .lc-who-row:not(:disabled):hover")[0] ?? "", "background"), "none", "a row lights itself under the plate");
  // The foot's words fade in afresh when the pick turns to another model, and Reduce motion stops the fades and the plate.
  assert.match(picker, /<div key=\{shownRow\?\.key \?\? ""\} className="lc-pk-det-in lc-pk-fade">/, "the foot jumps to another model");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lc-pk-fade \{\s*animation: none;\s*\}\s*\.lc-pk-plate \{\s*transition: none;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lc-pk-sw,\s*\.lc-pk-sw::after \{\s*transition: none;/);
});
test("Your agents is a place on the picker's rail under the tools, not a row at the list's foot, so the models keep the card's height", () => {
  const models = code("Models.tsx");
  const rail = body(models, "function ToolRail(");
  assert.match(rail, /\{places\.length > 0 && <span className="lc-pk-rail-rule" role="presentation" \/>\}/, "nothing parts the tools from the places");
  assert.match(rail, /className="lc-pk-tool l-focus" data-view=\{p\.id\} data-on=\{p\.on \|\| undefined\} aria-pressed=\{open === p\.id\}/, "a place isn't a rail button pressed while its list is open");
  const picker = body(models, "export function ModelPicker(");
  assert.match(picker, /<ToolRail tools=\{tools\} extras=\{railExtras\} places=\{places\} on=\{placeOpen \|\| fits \? "" :/, "a tool stays pressed while a place's list or the pair shows");
  assert.match(picker, /const hasFoot = olderHere \|\| Boolean\(footEnd\);/, "the foot row still holds the places");
  assert.doesNotMatch(picker, /\{places\.map\(\(p\) => \(\s*<button key=\{p\.id\} type="button" className="lc-who-row/, "a place is still a row at the foot");
  // Escape out of a place's list goes back to its rail button.
  assert.match(picker, /rail\.current\?\.querySelector<HTMLElement>\(`\[data-view="\$\{was\}"\]`\)/);
  assert.equal(value(blocks(sheet("models.css"), ".lc-pk-tool[data-on]::after")[0] ?? "", "border-radius"), "50%", "a place that holds the pick has no dot");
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

test("A list that shows something else starts at its top, and the hover plate left at an old row's place can't hold it taller than its rows", () => {
  // OpenCode's long list scrolled down, then the Demo pressed: the plate stayed translated to row 40 at that row's size, an
  // absolute box inside the scroller that kept its scroll height, so the short list showed blank until scrolled up.
  const models = code("Models.tsx");
  const plate = body(models, "function HoverPlate(");
  const reset = plate.slice(plate.indexOf("useLayoutEffect(() => {"));
  assert.match(reset, /if \(within\.current\) within\.current\.scrollTop = 0;/, "the list keeps its old scroll when it shows something else");
  for (const prop of ["transform", "width", "height"]) assert.match(reset, new RegExp(`el\\.style\\.${prop} = "";`), `the put-away plate keeps its ${prop}, holding the scroll area tall`);
  assert.match(reset, /\}, \[reset\]\);/);
  const picker = body(models, "export function ModelPicker(");
  assert.match(picker, /const shownList = listShown\(\{ tool: toolId, view, finding: Boolean\(query\.trim\(\)\), source, inList: inList\?\.title, pair: form \}\);/, "what counts as another list isn't picker.ts listShown");
  assert.match(picker, /<HoverPlate within=\{scroll\} reset=\{shownList\} \/>/);
  // Put away, the plate has no size of its own to hold anything open.
  const css = sheet("models.css");
  for (const prop of ["width", "height", "min-height", "min-width"]) assert.equal(value(blocks(css, ".lc-pk-plate")[0], prop), undefined, `the plate has a ${prop} of its own`);
});
