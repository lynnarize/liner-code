/*
  The polish build of 2026-12-04, Home, The Wall, Pull requests, Issues, Add-ons and the session's header (the audit's
  SHELL findings): what Behind Home and the first-time card do, what keeps the sea and the dots off Home's words, the
  lists' counts and words, the title menu's rows, the Reviewer's word, and the Wall's pick. Read from the source as
  written, as the other UI tests are, and the small logic run as it is. Run with
  `node --test engine/test/polish-pages.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { headCount, prWhere } from "../../ui/src/app/worklists-logic.ts";
import { parentHint } from "../../ui/src/app/path-hint.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const has = (css: string, selector: string, property: string, want: string) => blocks(css, selector).some((b) => value(b, property) === want);
/** The text from `from` up to the first `to` after it. */
const span = (s: string, from: string, to: string) => {
  const a = s.indexOf(from);
  assert.ok(a >= 0, `${from} is missing`);
  const b = s.indexOf(to, a + from.length);
  return s.slice(a, b < 0 ? undefined : b);
};

test("The sea's first-time card is one line with Change… and ×, and opening it changes nothing behind Home", () => {
  const sea = src("Sea.tsx");
  const card = span(sea, '<div className="lc-sea-hello"', "</div>");
  assert.match(card, />\s*Change…\s*</, "the card has no Change…");
  for (const gone of ["Make your own", "Turn off", "Settings"]) assert.doesNotMatch(card, new RegExp(`>\\s*${gone}\\s*<`), `the card still offers ${gone}`);
  assert.equal(card.match(/<button/g)?.length, 2, "the card has more than Change… and ×");
  // Change… only opens the panel: the old Make your own switched Home to dots on the spot.
  assert.match(sea, /<Whale card=\{!open\} onChange=\{\(\) => setOpen\(true\)\} \/>/);
  assert.doesNotMatch(sea, /updateLook\(\{ home: "dots" \}\)/, "opening Behind Home from the card still commits your dots");
  // The dots' card is the same one line.
  const dots = span(src("Dots.tsx"), "export function DotsHello", "\n}\n");
  assert.match(dots, />\s*Change…\s*</);
  assert.doesNotMatch(dots, />\s*Settings\s*</, "the dots' card still has Settings beside Change…");
  // The card takes the card corner, and its buttons the row corner inside it.
  const css = sheet("app.css");
  assert.ok(has(css, ".lc-sea-hello", "border-radius", "var(--lc-r-card)"), "the card is not at the card corner");
  assert.ok(has(css, ".lc-sea-hello-act", "border-radius", "var(--lc-r-row)"));
});

test("Behind Home is a preview: Escape, × and a press outside put back what was there, and only Done keeps it", () => {
  const panel = span(src("Dots.tsx"), "export function BehindHome", "\n}\n");
  // What was there is taken as it opens, and put back through the look.
  assert.match(panel, /before\.current \?\?= \(\(\{ home, homeIn, dots \}\) => \(\{ home, homeIn, dots \}\)\)\(readLook\(\)\);/, "the panel doesn't keep what was behind Home as it opened");
  // A cancel waits while Done is sending a picture on trial to the engine; Done keeps at once when there's none (review round, 2026-12-04).
  assert.match(panel, /const cancel = \(\) => keeping\.current \|\| \(putBack\(\), onClose\(\)\);/);
  assert.match(panel, /if \(!t\) return void \(\(kept\.current = true\), onClose\(\)\);/);
  assert.match(panel, /e\.key === "Escape" && !e\.defaultPrevented && \(e\.stopPropagation\(\), cancel\(\)\)/, "Escape closes without putting back what was there");
  assert.match(panel, /className="lc-bh-x l-focus"[^>]*onClick=\{cancel\}/, "× closes without putting back what was there");
  assert.match(panel, /data-size="sm" disabled=\{keepingShown\} onClick=\{done\}>\s*\{keepingShown \? <span className="l-shimmer">Keeping it…<\/span> : "Done"\}/, "Done doesn't keep the choice");
  assert.doesNotMatch(panel, /onClick=\{onClose\}/, "a way out of the panel still keeps whatever was changed");
  // A press outside the panel, but not in a toast or a dialog over the page, is a cancel; so is the panel going without Done.
  assert.match(panel, /document\.addEventListener\("pointerdown", down, true\)/);
  assert.match(panel, /at\.closest\("\.lc-bh, \.l-toaster, dialog, \[role='dialog'\]"\)\) cancelNow\.current\(\)/);
  assert.match(panel, /useEffect\(\(\) => \(\) => void \(kept\.current \|\| keeping\.current \|\| putBack\(\)\), \[\]\);/);
});

test("Home's words never sit on a full picture: the dots' calm takes in the headline and is as calm as the fade, in both looks", () => {
  const dots = src("Dots.tsx");
  assert.match(dots, /export const HOME_WORDS = "\.lc-home-h, \.lc-home-top, \.lc-ask-h, \.lc-home-compose, \.lc-noproj";/, "the headline is left out of the calm zone");
  assert.match(span(dots, "const measureBox = () => {", "\n  };"), /home\.querySelectorAll\(HOME_WORDS\)/);
  assert.match(dots, /const calmOf = \(o: Pick<Draw, "paper" \| "fade">\) => Math\.min\(CALM\[o\.paper\], 1 - o\.fade \/ 100\);/, "the calm zone doesn't follow Fades under the box");
  // In the dark too the layer is thinned under the words as a whole (soften), not dot by dot: dimmed dots still filled every cell.
  const soften = span(dots, "function soften(", "\n}\n");
  assert.match(soften, /const strength = o\.paper === "light" \? Math\.min\(1, o\.fade \/ 70\) : 0;/);
  assert.match(soften, /v\.fillStyle = `rgba\(0,0,0,\$\{1 - calmOf\(o\)\}\)`;/);
  const paint = span(dots, "function paint(c: CanvasRenderingContext2D", "\n}\n");
  assert.match(paint, /if \(o\.paper !== "light"\) drawDots\([^)]*\);\n\s*else if/, "the dark look's dots return before the calm is laid over them");
  assert.doesNotMatch(span(dots, "function drawDots(", "\n}\n"), /calmBy|cdy/, "the dark dots are still dimmed one by one under the words as well");
});

test("A dots picture ends in no hard edge, no stray island and no dark mound", () => {
  const dots = src("Dots.tsx");
  // A faint dot for every cell with any light at all stopped in a hard line where a dark sea's light ran out.
  assert.match(dots, /const FAINT_THIN = 0\.12;/);
  assert.match(span(dots, "function drawDots(", "\n}\n"), /if \(k === 8 && \(light \|\| v < thin \* BAYER\[\(\(j & 3\) << 2\) \| \(i & 3\)\]\)\) \{/, "faint dots don't thin out as the light goes");
  const moon = span(dots, "function paintMoon(", "\nfunction ");
  assert.doesNotMatch(moon, /#07081a|A headland on the right/, "the moon still has its black headland");
  assert.match(moon, /for \(let k = 0; k < 18; k\+\+\)/, "the moon's road still runs on to the foot");
  assert.match(moon, /0\.9 \* \(1 - k \/ 18\) \*\* 1\.6/, "the moon's road doesn't fade out into the water");
});

test("The whale's water shows at 15% under the headline, the chips and the box, drawn so in its own loop rather than through a mask on its canvas", () => {
  const sea = src("Sea.tsx");
  const whale = span(sea, "function Whale(", "\n}\n");
  // The review round (2026-12-04): the same look, without a mask the compositor lays over a moving canvas.
  assert.match(whale, /const unmask = keepOffWords\(canvas, \(z\) => sea\.calm\(z\)\);/, "the sea isn't told where Home's words are");
  assert.match(whale, /sea\.stop\(\);\n\s*unmask\(\);/);
  assert.match(sea, /const CALM = 0\.15;\nconst CALM_EDGE = 24;/, "the water under the words isn't 15%, with a 24px edge");
  assert.match(sea, /ctx\.globalAlpha = Math\.min\(1, ALPHAS\[lv\] \* strength\) \* SHADE\[j % SHADES\];/, "the dots aren't drawn at their shade under the words");
  assert.match(sea, /shade\[r \* cols \+ c\] = Math\.round\(\(1 - down \* ramp\(\(c \+ 0\.5\) \* CELL, x0, x1\)\) \* \(SHADES - 1\)\);/);
  const keep = span(src("Dots.tsx"), "export function keepOffWords(", "\n}\n");
  assert.match(keep, /home\.querySelectorAll\(HOME_WORDS\)/);
  assert.doesNotMatch(keep, /data-calm|setInterval/, "the canvas still gets a mask, or the words are looked for on a timer");
  assert.match(keep, /window\.addEventListener\("resize", measure\);/);
});

test("Home asks for a folder only when there is none, and its chips start on the headline's edge", () => {
  const head = span(src("Home.tsx"), '<h1 className="lc-home-h">', "</h1>");
  assert.match(head, /What are we making\?\{project\.name === NO_PROJECT && <> <span>Pick a folder, say it plainly\.<\/span><\/>\}/, "the headline asks for a folder that is already picked");
  const css = sheet("app.css");
  assert.ok(has(css, ".lc-home-head > .lc-home-top", "margin", "0 -8px 6px"), "the chip row isn't pulled out by its chips' padding");
  assert.ok(has(css, ".lc-home-head > .lc-home-top", "padding", "0"));
});

test("The project picker's hint is the folder above the project's, or nothing when it says the name again", () => {
  assert.equal(parentHint("Sample project", "~/Liner/Sample project"), "~/Liner");
  assert.equal(parentHint("foreshore", "~/code/foreshore/"), "~/code");
  assert.equal(parentHint("foreshore", "~/foreshore/foreshore"), undefined, "the hint repeats the name");
  assert.equal(parentHint("root", "/root"), undefined, "a folder at the top has nothing above it worth saying");
  assert.equal(parentHint("app", "C:\\work\\app"), "C:\\work");
  assert.match(src("Projects.tsx"), /which=\{parentHint\(p\.name, tilde\(p\.path\)\)\} whichPath/, "the picker still shows the whole path, cut from the left");
});

test("Pull requests and Issues count the whole list in their head, and a search that hides it all says so and offers to clear", () => {
  assert.equal(headCount([{ projectId: "a" }, { projectId: "a" }, { projectId: "b" }], "open", 0), "3 open in 2 projects · 0 matches");
  assert.equal(headCount([{ projectId: "a" }, { projectId: "a" }], "open", 1), "2 open in 1 project · 1 match");
  assert.equal(headCount([{ projectId: "a" }], "open"), "1 open in 1 project", "a list with no search says only how many");
  assert.equal(headCount([], "open", 0), "Nothing open");
  // Pull requests and Issues are one Inbox since 2026-12-11: its kinds count what the search left, beside their names.
  const page = src("Inbox.tsx");
  assert.match(page, /\{ value: "all", label: "All", count: loaded \? counts\.all : undefined \}/, "Inbox doesn't count what the search left");
  assert.match(page, /const matched = useMemo\(\(\) => all\.filter\(\(it\) => \(!from \|\| sourceOf\(it\) === from\) && inboxMatches\(it, search\)\)/);
  // The one empty state since board 2 topic 4, its button Clear the search (polish-b-pages.test.ts holds its words).
  assert.ok(page.includes("onClear={q.trim() ? clear : undefined}"), "Inbox's empty note can't clear the search");
  const bar = span(src("worklists-parts.tsx"), "export function Toolbar", "\n}\n");
  assert.match(bar, /\{q && \(\s*<button type="button" className="lc-wl-clear l-focus" aria-label="Clear the search"/, "the search field has no ×");
  assert.ok(blocks(sheet("worklists.css"), ".lc-wl-clear").length === 1);
});

test("A pull request names its project beside its repository when the project holds several, and the head counts projects", () => {
  const names = new Map([["sp", "Sample project"], ["ls", "liner-site"]]);
  const all = [
    { projectId: "sp", project: "bonsai" },
    { projectId: "sp", project: "foreshore" },
    { projectId: "ls", project: "liner-site" },
  ];
  const where = prWhere(all, names);
  assert.equal(where(all[0]), "Sample project · bonsai");
  assert.equal(where(all[1]), "Sample project · foreshore");
  assert.equal(where(all[2]), "liner-site", "a project of one repository named twice");
  assert.equal(headCount(all, "open"), "3 open in 2 projects", "the head counts repositories as projects");
  // Linear's teams all come under one id, and each is a project of its own there.
  assert.equal(headCount([{ projectId: "linear", project: "Core", tracker: "linear" }, { projectId: "linear", project: "Web", tracker: "linear" }], "open"), "2 open in 2 projects");
  const page = src("Inbox.tsx");
  assert.match(page, /<InboxRow key=\{it\.key\} it=\{it\} where=\{it\.kind === "pr" \? where\(it\.pr\) : undefined\}/);
  assert.match(span(page, "function InboxRow(", "\n}\n"), /\{inboxWhere\(it, where\)\}/, "the row still names only the repository");
});

test("Inbox says Check for pull requests and issues alike, and its split half asks Who checks", () => {
  const inbox = src("Inbox.tsx");
  assert.equal(inbox.match(/<ScanChip verb="Check" /g)?.length, 2, "a pull request's or an issue's detail still says Scan");
  assert.doesNotMatch(inbox, /<ScanChip target=/);
  const chip = src("security/ScanChip.tsx");
  assert.match(chip, /const who = `Who \$\{verb === "Check" \? "checks" : "scans"\} \$\{name\}`;/);
  assert.match(chip, /label=\{who\}/, "the split half still says Who scans on a Check");
  assert.match(chip, /<div className="lst-mlab">\{who\}<\/div>/);
});

test("Add-ons' two actions sit centred on one line, and Add one is the app's 28px main button", () => {
  const page = src("AddonsPage.tsx");
  // In the one page header's row since board 2 topic 3, which centres them; Add one in the action colour (board 1).
  const acts = span(page, '<PageHead title="Add-ons"', "</PageHead>");
  assert.match(acts, /<LookAgain size="md" looking=\{looking\} onLook=\{refresh\} \/>/);
  assert.match(acts, /<button type="button" className="lc-btn l-focus" data-kind="accent" onClick=\{\(\) => setAdding\("source"\)\}>/, "Add one is not an .lc-btn main button");
  assert.match(acts, /triggerClass="lc-btn lc-ao-split-more" triggerAttrs=\{\{ "data-kind": "accent" \}\}/);
  const css = sheet("addons-page.css");
  assert.ok(has(sheet("system.css"), ".lc-phead-end", "align-items", "center"), "the actions aren't centred on one line");
  assert.ok(has(css, ".lc-ao-split > button:first-child", "border-radius", "var(--lc-r-pill) 0 0 var(--lc-r-pill)"));
  assert.ok(has(css, ".lc-btn.lc-ao-split-more", "border-radius", "0 var(--lc-r-pill) var(--lc-r-pill) 0"));
  assert.equal(blocks(css, ".lc-ao-split > button").length, 0, "Add one is still drawn 36 high by a rule of its own");
});

test("The session's title menu: no Push with nothing to push, one row for the editor, no dead Changes row, this checkout, rows touching", () => {
  const env = src("Env.tsx");
  const main = span(env, "{actions?.(close)}", "</>\n      )}");
  assert.match(main, /end=\{thread\.worktree \? "its own worktree" : "this checkout"\}/, "the menu says the checkout where Home says this checkout");
  assert.doesNotMatch(main, /No changes yet/, "the greyed No changes yet row is still there");
  assert.doesNotMatch(main, /title="Editor"/, "the editor still has a row of its own beside Open in");
  assert.match(main, /<div className="lc-envp-split">\s*<Row title=\{editor \? `Open in \$\{editor\.name\}` : "Open in your editor"\}[^\n]*onPick=\{\(\) => openIn\(editor\)\} \/>\s*\{editors && editors\.length > 1 && \(\s*<button type="button" className="lc-envp-more l-focus" role="menuitem" aria-haspopup="menu" data-opens="editor"/);
  // One test for the menu and the details card since the review round (2026-12-04): commitShows.
  assert.match(env, /const commitShows = \(files: number, then: Then, ahead: number\) => files > 0 \|\| then === "pr" \|\| \(then === "push" && ahead > 0\);/);
  assert.match(env, /const commitShown = commitShows\(files, then, status\?\.ahead \?\? 0\);/);
  assert.match(main, /\{project\.git && commitShown && <Row title=\{commitTitle\}/, "Push shows with nothing to push");
  assert.doesNotMatch(main, /Nothing to commit/);
  assert.ok(has(sheet("app.css"), ".lc-envp", "gap", "0"), "the title menu's rows stand apart");
});

test("With nobody ready to read, the bar's Reviewer says so, without its shield, by the menu's own test, as a small round pill 24 high", () => {
  const session = src("Session.tsx");
  const sw = span(session, "function ReviewerSwitch(", "\n}\n");
  assert.match(sw, /const nobody = on && !reviewerNow\(thread, myPicks\(settings\), agents, providers\)\.now;/, "the bar doesn't ask who reads");
  assert.match(sw, /state === "nobody" \? "Reviewer: nobody ready"/);
  assert.match(sw, /\{state !== "off" && state !== "nobody" && <I\.shield size=\{14\} \/>\}/, "the shield promises a reading nobody will do");
  assert.match(span(session, "function ReviewerMenu(", "\n}\n"), /const \{ lead, writers, now \} = reviewerNow\(thread, picks, agents, providers\);/, "the menu's Nobody ready reads another test than the bar");
  const css = sheet("app.css");
  assert.ok(has(css, ".lc-pick.lc-rvw", "height", "24px"), "the Reviewer is not the small button's 24");
  assert.ok(has(css, ".lc-pick.lc-rvw", "border-radius", "var(--lc-r-pill)") && has(css, ".lc-pick.lc-rvw", "box-shadow", "var(--lc-pill-shadow)"), "the Reviewer is not a pill");
  assert.match(css, /\.lc-rvw:is\(\[data-state="off"\], \[data-state="nobody"\]\) \{\s*color: var\(--l-ink-3\);/, "nobody ready doesn't read as quietly as off");
  assert.ok(has(css, ".lc-rvw > span", "white-space", "nowrap"), "the Reviewer's words wrap in a narrow bar");
});

test("In a narrow header the project keeps its width, up to 160, and the title takes the ellipsis", () => {
  const css = sheet("app.css");
  assert.ok(has(css, ".lc-crumb", "flex", "none"), "the project gives way before the title");
  assert.ok(has(css, ".lc-crumb", "max-width", "160px"));
});

test("The Wall rings its pick only once keys are used on it, with a line and a wash, and its rules are each written once", () => {
  const css = sheet("wall.css");
  for (const sel of [".lc-wt:hover", ".lc-wt-body"]) assert.equal(blocks(css, sel).length, 1, `${sel} is written ${blocks(css, sel).length} times`);
  assert.equal(blocks(css, ".lc-wt[data-picked]").length, 0, "the pick is drawn whether or not keys were used");
  const picked = blocks(css, ".lc-wall[data-keys] .lc-wt[data-picked]");
  assert.equal(picked.length, 1);
  assert.equal(value(picked[0], "box-shadow"), "0 0 0 1px var(--lc-line2)", "the pick is not a 1px line");
  assert.equal(value(picked[0], "background-image"), "linear-gradient(var(--l-wash), var(--l-wash))", "the pick has no wash");
  assert.ok(blocks(css, ".lc-wall[data-keys] .lc-wt[data-picked] .lc-wt-n").length === 1, "the pick's number is filled before keys are used");
  // The live value of the two copies: the body's padding the card's. The tabs are the one chip since board 2 topic 5, with no rule here.
  assert.equal(blocks(css, ".lc-wall-tab").length, 0);
  assert.equal(value(blocks(css, ".lc-wt-body")[0], "padding"), "10px 12px 0");
  const wall = src("Wall.tsx");
  assert.match(wall, /<div className="lc-wall" data-keys=\{keys \|\| undefined\} onPointerDown=\{\(\) => setKeys\(false\)\}>/, "a press of the pointer doesn't put the pick's ring away");
  // Only for keys the Wall itself takes: after a field's keys and a shortcut have gone their way (review round, 2026-12-04).
  assert.match(span(wall, "if (e.metaKey || e.ctrlKey || e.altKey) return;", 'if (e.key === "Escape") return void'), /setKeys\(true\)/, "a key on the Wall doesn't bring the pick's ring");
});

test("A Wall tile that waits drops the live line that never showed, and its Plan line stays clear of the top fade", () => {
  const wall = src("Wall.tsx");
  assert.match(wall, /const waits = Boolean\(ask \|\| question \|\| plan\) \|\| t\.status === "waiting";/);
  assert.match(wall, /\{kind !== "done" && !waits && <LiveLine threadId=\{t\.id\} items=\{items\} className="lc-wt-ll" \/>\}/, "a waiting tile still has a live line pushed out of sight");
  assert.match(wall, /<div className="lc-wt-body" data-waits=\{waits \|\| undefined\}>/);
  const css = sheet("wall.css");
  assert.ok(has(css, ".lc-wt-body[data-waits]::before", "content", "none"), "the fade still greys the top of a waiting tile");
  assert.ok(has(css, ".lc-wt-body[data-waits]", "container", "lc-wt-wait / size"));
  assert.match(css, /@container lc-wt-wait \(max-height: 180px\) \{\s*\.lc-wt-card \.lc-wt-why \{\s*display: none;/, "on a short tile the card's note pushes the Plan line under the rule");
});
