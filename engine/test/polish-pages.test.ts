/*
  The polish build of 2026-12-04, Home, Pull requests, Issues, Add-ons and the session's header (the audit's
  SHELL findings): what Behind Home and the first-time card do, what keeps the sea and the dots off Home's words, the
  lists' counts and words, the title menu's rows, and the Reviewer's word. Read from the source as
  written, as the other UI tests are, and the small logic run as it is. Run with
  `node --test engine/test/polish-pages.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { headCount, prWhere } from "../../ui/src/app/worklists-logic.ts";
import { parentHint, sharedNames } from "../../ui/src/app/path-hint.ts";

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
  // A press outside the panel, but not in a toast, a menu or a dialog over the page, is a cancel; so is the panel going without Done.
  assert.match(panel, /document\.addEventListener\("pointerdown", down, true\)/);
  assert.match(panel, /at\.closest\("\.lc-bh, \.l-toaster, \.lc-layer, dialog, \[role='dialog'\]"\)\) cancelNow\.current\(\)/);
  assert.match(panel, /useEffect\(\(\) => \(\) => void \(kept\.current \|\| keeping\.current \|\| putBack\(\)\), \[\]\);/);
});

test("Home's words never sit on a full picture: the dots' calm takes in the headline and is as calm as the fade, in both looks", () => {
  const dots = src("Dots.tsx");
  // The New session page has no headline and its pickers are in the box's own part (home.css), so the box and the ask to add a project are its words.
  assert.match(dots, /export const HOME_WORDS = "\.lc-ask-h, \.lc-home-compose, \.lc-noproj";/, "the box and its pickers are left out of the calm zone");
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

test("Home's pickers stand over the box on the edge of its words, and say No project where a folder isn't picked", () => {
  // Over the box since the New session page (board SHome, 2026-12-22); they were under it, below a headline that asked for a folder.
  const css = sheet("home.css");
  assert.ok(has(css, ".lc-home-pick", "padding", "0 8px"), "with the chip's own 8 the first mark isn't 16 in, as the words in the box are");
  assert.ok(has(css, ".lc-home-pick", "margin", "0 0 8px"));
  assert.match(src("Home.tsx"), /<span className="lc-home-cap">\{project\.name\}<\/span>/);
});

test("The project picker's hint is the folder above the project's, or nothing when it says the name again", () => {
  assert.equal(parentHint("Sample project", "~/Liner/Sample project"), "~/Liner");
  assert.equal(parentHint("foreshore", "~/code/foreshore/"), "~/code");
  assert.equal(parentHint("foreshore", "~/foreshore/foreshore"), undefined, "the hint repeats the name");
  assert.equal(parentHint("root", "/root"), undefined, "a folder at the top has nothing above it worth saying");
  assert.equal(parentHint("app", "C:\\work\\app"), "C:\\work");
  assert.deepEqual([...sharedNames([{ id: "a", name: "shop" }, { id: "b", name: "docs" }, { id: "c", name: "shop" }])], ["a", "c"]);
  assert.equal(sharedNames([{ id: "a", name: "shop" }, { id: "b", name: "docs" }]).size, 0, "a name of its own is given its folder too");
  // Said beside a name only where another project has it too; every row's tooltip has the whole path (2026-12-25).
  assert.match(src("Projects.tsx"), /which=\{shared\.has\(p\.id\) \? parentHint\(p\.name, tilde\(p\.path\)\) \?\? tilde\(p\.path\) : undefined\} whichPath note=\{tilde\(p\.path\)\}/, "the picker still shows the whole path, cut from the left");
});

test("Pull requests and Issues count the whole list in their head, and a search that hides it all says so and offers to clear", () => {
  assert.equal(headCount([{ projectId: "a" }, { projectId: "a" }, { projectId: "b" }], "open", 0), "3 open in 2 projects · 0 matches");
  assert.equal(headCount([{ projectId: "a" }, { projectId: "a" }], "open", 1), "2 open in 1 project · 1 match");
  assert.equal(headCount([{ projectId: "a" }], "open"), "1 open in 1 project", "a list with no search says only how many");
  assert.equal(headCount([], "open", 0), "Nothing open");
  // Pull requests and Issues are two of the Inbox's tabs since 2026-12-22. A tab's number is what waits in it (inbox-list.test.ts),
  // so what a search left is counted by the list's own group heads.
  const page = src("Inbox.tsx");
  assert.match(page, /const items = useMemo\(\(\) => matched\.filter\(\(i\) => i\.kind === kind\), \[matched, kind\]\);\s*const groups = useMemo\(\(\) => groupInbox\(items, sort\), \[items, sort\]\);/);
  assert.match(page, /<GroupHead name=\{g\.name\} count=\{g\.items\.length\} \/>/, "Inbox doesn't count what the search left");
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
  assert.match(chip, />\s*\{who\}\s*<\//, "its card doesn't name what it asks");
});

test("Add-ons' one action sits centred on the head's line, and Add one is the app's 28px main button", () => {
  const page = src("AddonsPage.tsx");
  // At the Library head's right since 2026-12-15 (shelf.css .lc-shelf-head centres them); Add one in the action colour (board 1).
  // Look again went into its menu, so the split is the one action left on the line.
  const acts = span(page, "<Shelf", "<ShelfTabs");
  assert.match(acts, /<button type="button" className="lc-btn l-focus" data-kind="accent" onClick=\{\(\) => setAdding\("source"\)\}>/, "Add one is not an .lc-btn main button");
  assert.match(acts, /triggerClass="lc-btn lc-ao-split-more" triggerAttrs=\{\{ "data-kind": "accent" \}\}/);
  const css = sheet("addons-page.css");
  assert.ok(has(sheet("shelf.css"), ".lc-shelf-head", "align-items", "center"), "the actions aren't centred on one line");
  assert.ok(has(css, ".lc-ao-split > button:first-child", "border-radius", "var(--lc-r-pill) 0 0 var(--lc-r-pill)"));
  assert.ok(has(css, ".lc-btn.lc-ao-split-more", "border-radius", "0 var(--lc-r-pill) var(--lc-r-pill) 0"));
  assert.equal(blocks(css, ".lc-ao-split > button").length, 0, "Add one is still drawn 36 high by a rule of its own");
});

test("The session's title menu holds only the session's own rows, touching; Push shows only with something to push, in the details card", () => {
  const env = src("Env.tsx");
  const main = span(env, "export function EnvMenu(", "\n}\n");
  assert.match(main, />\s*\{actions\}\s*<\/Pop>/, "the menu draws more than the rows it is handed");
  assert.doesNotMatch(main, /EnvPanel|This Mac|Open in|commit/i, "where it works is in the title menu again");
  // One test for what follows a commit: commitShows.
  assert.match(env, /const commitShows = \(files: number, then: Then, ahead: number\) => files > 0 \|\| then === "pr" \|\| \(then === "push" && ahead > 0\);/);
  assert.match(env, /const step = !lands && files === 0 && project\.git && commitShows\(files, then, ahead\);/, "Push shows with nothing to push");
  assert.doesNotMatch(env, /Nothing to commit/);
  assert.ok(has(sheet("app.css"), ".lc-envp", "gap", "0"), "the title menu's rows stand apart");
});

test("With nobody ready to read, the Reviewer's row in the session's menu says so, by its own menu's test", () => {
  const session = src("Session.tsx");
  const sw = span(session, "function ReviewerRow(", "\n}\n");
  assert.match(sw, /const nobody = on && !reviewerNow\(thread, myPicks\(settings\), agents, providers\)\.now;/, "the row doesn't ask who reads");
  // A row of the ··· menu since the redesign (2026-12-22), where it was a pill in the top row: its word stands at the row's end.
  assert.match(sw, /state === "nobody" \? "Nobody ready"/);
  assert.match(sw, /<SubMenu title="Reviewer" [^\n]*data-state=\{state\} title=\{tip\}>\{word\}/, "the row doesn't end in the Reviewer's last word");
  assert.match(span(session, "function ReviewerMenu(", "\n}\n"), /const \{ lead, writers, now \} = reviewerNow\(thread, picks, agents, providers\);/, "the menu's Nobody ready reads another test than the row");
  // Grey, as Off is: amber is for what waits on you.
  assert.doesNotMatch(sheet("session-page.css"), /\.lc-rvw-word\[data-state="nobody"\]/, "nobody ready doesn't read as quietly as off");
});

test("In a narrow header the title keeps its width and the project after it takes the ellipsis", () => {
  // The project came first and kept its width until the redesign (2026-12-22), whose row starts with the title.
  const css = sheet("session-page.css");
  assert.ok(has(css, ".lc-top-pj", "flex", "0 9999 auto"), "the title gives way before the project");
  assert.ok(has(css, ".lc-top-pj", "text-overflow", "ellipsis"));
});
