/*
  Fixes taken from an outside polish pass (2026-12-03), each read from the source or the stylesheet as written, as the UI has
  no DOM runner here (precedent: message-box.test.ts). The pass's other changes, the ones that undid approved sizes or
  blurred the box's tab, were left out; the tests that pin those stay as they were. Run with
  `node --test engine/test/ui-polish-port.test.ts`.
*/
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { whileBusy } from "../../ui/src/app/busy.ts";

const APP = fileURLToPath(new URL("../../ui/src/app/", import.meta.url));
const read = (file: string) => readFileSync(join(APP, file), "utf8");
const code = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
const sheet = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const one = (css: string, selector: string) => {
  const b = blocks(css, selector);
  assert.equal(b.length, 1, `one ${selector} block expected, found ${b.length}`);
  return b[0];
};
const span = (s: string, from: string, to: string) => {
  const i = s.indexOf(from);
  assert.ok(i >= 0, `${from} is gone`);
  return s.slice(i, s.indexOf(to, i + from.length));
};

test("The box's card, its rows with it, is the card's own solid fill, so the chat scrolled behind it never shows through its words", () => {
  const css = sheet("app.css");
  // Since "One card" (2026-12-14) the rows are a part of the card (.lc-tray), which carries the fill for them.
  assert.equal(value(one(css, ".lc-tray"), "background"), "var(--lc-card)");
  // The card's fill is solid in both looks, so the paper layer once laid under it showed nothing and is gone (the review round of 2026-12-04).
  const cards = blocks(css, ":root").concat(blocks(css, '[data-theme="dark"]')).map((b) => value(b, "--lc-card")).filter(Boolean);
  assert.deepEqual(cards, ["var(--l-raised)", "color-mix(in oklab, var(--l-ink) 6%, var(--lc-paper))"], "the card's fill can be seen through");
  assert.equal(blocks(css, ".lc-tray-head::before").length, 0, "a paper layer is still laid under the rows");
  assert.doesNotMatch(one(css, ".lc-tray-head"), /backdrop-filter|blur\(|background/, "the rows paint or blur over the card's own fill");
});

test("Nothing clips the box's card or its rows, so its half-pixel edge and an ask's menus are never cut", () => {
  const css = sheet("app.css");
  // The old tab clipped its foot with clip-path and hid its overflow; the one card's edge lies outside it and must stay whole.
  for (const sel of [".lc-tray", ".lc-tray-head"]) {
    const b = one(css, sel);
    for (const p of ["clip-path", "overflow", "contain"]) assert.equal(value(b, p), undefined, `${sel} sets ${p}, which would cut the card's edge`);
  }
  // A docked ask has no clip of its own either (it once hid its corner's halftone).
  for (const b of blocks(sheet("surfaces.css"), ".lc-dask")) assert.equal(value(b, "overflow"), undefined, "the docked ask clips what it holds");
  // Liner Design's dock undoes nothing of a tab any more.
  assert.equal(blocks(sheet("design/design-face.css"), ".ld-dock .lc-tray-head").length, 0);
});

test("A scan's question docked at the box waits in the card's amber edge as an ask does, though no ask is passed with it", () => {
  // security/ScanSession.tsx passes no ask while a question waits, and the question is the same part of the card (Questions.tsx).
  assert.match(code("security/ScanSession.tsx"), /ask=\{q \? undefined : \(asking \?\? undefined\)\}/);
  assert.match(code("security/Questions.tsx"), /className="lc-dask lsc-ask"/);
  // The card reads the ask by what its head holds, not by the word Composer passes, so a question waits the same way.
  assert.equal(blocks(sheet("app.css"), ".lc-tray:has(> .lc-tray-head > .lc-dask)").length, 1, "a docked question doesn't make the card wait");
});

test("Queue and Steer sit in a recessed track and the one in force is flat on the second wash, inside the row's 28", () => {
  const composer = code("Composer.tsx");
  assert.match(composer, /aria-pressed=\{mode === "queue"\}/);
  assert.match(composer, /aria-pressed=\{mode === "steer"\}/);
  const css = sheet("app.css");
  const track = one(css, ".lc-seg:has(> .lc-seg-b[aria-pressed])");
  assert.equal(value(track, "background"), "var(--lc-recess)");
  assert.equal(value(track, "padding"), "2px");
  assert.equal(value(one(css, ".lc-seg"), "height"), "28px", "the track grows the row past its 28");
  assert.equal(value(one(css, ".lc-seg > .lc-seg-b[aria-pressed]"), "height"), "24px", "the pills don't fit the track's 28 with its 2px");
  const on = one(css, '.lc-seg > .lc-seg-b[aria-pressed="true"]');
  assert.equal(on, one(css, '.lc-seg > .lc-seg-b[aria-pressed="true"]:hover'), "pointing at the one in force washes its pill away");
  // Flat on the second wash since the review round of 2026-12-04, as every picked thing of the sheet: no raised pill.
  assert.equal(value(on, "background"), "var(--l-wash-2)");
  assert.equal(value(on, "box-shadow"), "none");
  assert.equal(value(on, "color"), "var(--l-ink)");
  assert.equal(value(one(css, '.lc-card-row[data-give~="note"] .lc-seg > .lc-seg-b[aria-pressed]'), "padding"), "0 6px", "the pills don't give way with the note");
});

test("Tracks and wells sunk into the page take the recess, so the raised choice shows on light paper", () => {
  const css = sheet("app.css");
  const light = blocks(css, ":root").find((b) => value(b, "--lc-well")) ?? "";
  assert.equal(value(light, "--lc-recess"), "var(--l-wash)", "the light look's recess is white on white");
  assert.equal(value(blocks(css, '[data-theme="dark"]').find((b) => value(b, "--lc-well")) ?? "", "--lc-recess"), "var(--l-wash)");
  const insp = sheet("design/inspector.css");
  for (const sel of [".ld-stops", ".ld-panel .ld-seg", ".ld-g9"]) assert.equal(blocks(insp, sel).map((b) => value(b, "background")).filter(Boolean).join(), "var(--lc-recess)", `${sel} is white on the light inspector`);
  assert.equal(value(one(sheet("security/findings.css"), ".lf-x-agent"), "background"), "var(--lc-recess)");
});

test("A panel tab's close keeps its room while hidden, so pointing at a tab moves none after it, and the open tab shows it", () => {
  const css = sheet("dock.css");
  const x = one(css, ".lc-ptab-x");
  assert.equal(value(x, "display"), "inline-grid", "the close takes its room only while shown");
  assert.equal(value(x, "opacity"), "0");
  assert.equal(value(x, "pointer-events"), "none", "a hidden close takes a press");
  const shown = one(css, ".lc-ptab[data-on] .lc-ptab-x");
  assert.equal(shown, one(css, ".lc-ptab:hover .lc-ptab-x"));
  assert.equal(value(shown, "opacity"), "1");
  assert.equal(value(shown, "pointer-events"), "auto");
  // A shell tab's close shows its wash when pointed at, and is the panel tabs' 18 (the polish build's panel pass, PANEL-19).
  const surfaces = sheet("surfaces.css");
  assert.equal(value(one(surfaces, ".lc-terms-x:hover"), "background"), "var(--l-wash-2)");
  assert.equal(value(one(surfaces, ".lc-terms-x"), "width"), "18px");
});

test("Home scrolls when the window is too short for its headline, the box and the import banner", () => {
  const mid = blocks(sheet("app.css"), ".lc-home-in[data-mid]");
  const last = mid[mid.length - 1];
  assert.equal(value(last, "overflow-y"), "auto", "a short window cuts Home off with no way to reach the rest");
  assert.equal(value(last, "padding"), "0 24px 48px", "the last line sits on the window's edge");
});

test("A text box of several lines is a few lines tall, a step below any box's own class", () => {
  const css = sheet("app.css");
  const box = one(css, ":where(textarea).lc-input");
  assert.equal(value(box, "height"), "auto", "SECURITY.md's editor is a 30px field");
  assert.equal(value(box, "min-height"), "76px");
  assert.equal(value(box, "resize"), "vertical");
  assert.equal(blocks(css, "textarea.lc-input").length, 0, "the rule outweighs Rules' and a pull request body's own heights");
  assert.match(code("security/Projects.tsx"), /<textarea\s+className="lc-input lc-mono"/);
});

test("Liner Design's inspector puts the corners, the padding and the shadow's numbers two to a row", () => {
  const corners = code("design/inspect/Corners.tsx");
  assert.match(corners, /CORNERS\.slice\(from, from \+ 2\)/, "the four corners are in one cramped row");
  assert.match(corners, /value=\{each\[from \+ i\]\}/, "the second row reads the first row's corners");
  const layout = code("design/inspect/Layout.tsx");
  assert.match(layout, /SIDES\.slice\(from, from \+ 2\)/, "the four sides are in one cramped row");
  assert.match(layout, /value=\{pads\[from \+ i\]\}/, "the second row reads the first row's sides");
  const effects = code("design/inspect/Effects.tsx");
  const rows = effects.slice(effects.indexOf('name="Shadow across"')).split("<Row>");
  assert.ok(rows[0].includes('name="Shadow down"') && !rows[0].includes('name="Shadow blur"'), "across, down and blur share a row");
  assert.ok(rows[1].includes('name="Shadow blur"') && rows[1].includes('name="Shadow spread"') && !rows[1].includes("Shadow colour"), "blur and spread aren't a row of their own");
});

test("A design without a lean's colours types its text colour as hex, and Escape still puts back what was there", () => {
  const text = code("design/inspect/Text.tsx");
  assert.match(text, /lean\?\.colours\.length \? \([\s\S]*?<Swatches[\s\S]*?\) : \([\s\S]*?<Text prefix="#" name="Text colour, hex"/, "with no lean the text's colour can't be changed");
  // Escape leaves the field with the value it had: blurring it there would save the typed text (controls.tsx Text's onBlur).
  const field = span(code("design/inspect/controls.tsx"), "export function Text(", "\n}\n");
  assert.match(field, /if \(e\.key === "Escape"\) setText\(value\), setEditing\(false\);/);
  assert.doesNotMatch(field, /Escape[^\n]*blur\(\)/, "Escape saves what was typed");
});

test("No stylesheet leans on --l-shadow-lg, which nothing defines, so the narrow drawers have their edge and shadow", () => {
  assert.doesNotMatch(readFileSync(new URL("../../ui/src/liner/foundation.css", import.meta.url), "utf8"), /--l-shadow-lg:/);
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".css") ? [join(dir, e.name)] : []));
  for (const f of walk(APP)) assert.doesNotMatch(readFileSync(f, "utf8"), /var\(--l-shadow-lg\)/, `${f} uses --l-shadow-lg`);
});

test("The Files tree draws a folder with nothing in it as a folder", () => {
  const tree = code("FileTree.tsx");
  assert.match(tree, /const isDir = Array\.isArray\(n\.children\);/);
  assert.match(tree, /\{isDir \? FOLDER : FILE\}/, "an empty folder wears a file's icon");
});

test("The permission levels move by the arrow keys, Home and End, as every menu's rows do", () => {
  const rows = span(code("Composer.tsx"), "export function PermissionRows(", "\n}\n");
  // They are menu rows since 2026-12-25, in a pop-up that is a menu both in the message box and in the New agent dialog: its keys walk them, past a level that is off.
  assert.match(rows, /<Row /);
  assert.doesNotMatch(rows, /role="radio"/);
  for (const file of ["Composer.tsx", "AgentDialog.tsx"]) {
    const s = code(file);
    const at = s.indexOf("<PermissionRows");
    assert.match(s.slice(s.lastIndexOf("<Pop", at), at), /\bmenu\b/, `${file}'s levels are in no menu`);
  }
  assert.match(code("ui.tsx"), /querySelectorAll<HTMLElement>\("\[role\^='menuitem'\]:not\(:disabled\)"\)/, "the keys reach a level that is off");
});

test("Reading the branches for a new worktree says when it failed, and Try again forgets the failed read", () => {
  const base = span(code("Home.tsx"), "function BaseRows(", "\n}\n");
  assert.doesNotMatch(base, /\(\) => \{\}\)/, "a failed read is swallowed and shimmers for good");
  assert.match(base, /<Row title="Try again"[^\n]*gitCache\.delete\(projectId\)/, "Try again gets the failed read back from the cache");
});

test("A commit or push that didn't go through says why on the card, not only in Dismiss's tooltip", () => {
  const ship = code("Ship.tsx");
  assert.match(ship, /\{s\.error && \(\s*<span className="lc-ship-err" title=\{s\.error\}>\s*\{s\.error\}/);
  assert.doesNotMatch(ship, /<PaneButton className="lc-ship-next"[^>]*title=\{s\.error\}/);
  assert.equal(value(one(sheet("app.css"), ".lc-ship-err"), "color"), "var(--l-danger-text)");
});

test("A session hidden behind another keeps its text's room under the message box", () => {
  assert.match(code("Session.tsx"), /watchFoot\(\{ foot: d, thread: \(\) => threadRef\.current,/);
  assert.match(code("session-moves.ts"), /if \(!foot\.offsetHeight\) return;[\s\S]*?setProperty\("--lc-dock-h"/, "a hidden session's 0 takes the room away");
  assert.match(code("security/ScanSession.tsx"), /watchFoot\(\{ foot: d, thread: \(\) => threadRef\.current,/);
});

test("A problem's panel in a narrow scan starts under the top row, not over its buttons", () => {
  assert.equal(value(one(sheet("security/scan.css"), ".lsc-scan[data-narrow] .lsc-found"), "top"), "var(--lc-head)");
});

test("The Browser's Run ask has a class of its own, so the element ask stays the 320 card its place is worked out for", () => {
  assert.match(span(code("Browser.tsx"), "function RunAsk(", "\n}\n"), /className="lc-br-run-ask"/);
  const css = sheet("surfaces.css");
  assert.equal(value(one(css, ".lc-br-run-ask"), "width"), "min(460px, 100%)");
  for (const b of blocks(css, ".lc-br-ask")) assert.notEqual(value(b, "width"), "min(460px, 100%)", "the Run ask's width still reaches the element ask");
  assert.equal(value(blocks(css, ".lc-br-ask")[0], "width"), "320px");
  // The Design comment card is placed for that 320 (328 with its gap), and moves with the zoom and the stage.
  const design = code("Design.tsx");
  assert.match(design, /st\.clientWidth - 328/);
  assert.match(design, /\}, \[picked, scale, box\]\);/, "the comment card stays where the part was before a zoom");
});

test("The simulator's bezel stays dark glass in the dark look, and the terminal holds its own find bar", () => {
  const css = sheet("surfaces.css");
  assert.doesNotMatch(value(one(css, ".lc-dev-screen"), "box-shadow") ?? "", /--l-ink/, "the bezel turns white in the dark look");
  assert.equal(value(one(css, ".lc-term"), "position"), "relative", "the terminal's find bar is placed by some other ancestor");
});

test("Inbox's detail draws one hairline, lies over the list's rows when narrow, and its toolbar wraps", () => {
  const css = sheet("worklists.css");
  // The detail is Inbox's since 2026-12-11 (inbox.css); the toolbar is still the worklists' own.
  const inbox = sheet("inbox.css");
  assert.doesNotMatch(inbox, /inset 0\.5px 0 0 var\(--lc-hair\),\s*inset 0\.5px 0 0 var\(--lc-hair\)/, "the detail's edge is drawn twice");
  const narrow = inbox.slice(inbox.indexOf("@media (max-width: 980px)"));
  assert.equal(value(blocks(narrow, ".lc-ibx-det:not(.lc-ibx-none)")[0] ?? "", "z-index"), "20", "a narrow detail falls under the list's placed rows");
  const tools = one(css, ".lc-wl-tools");
  assert.equal(value(tools, "flex-wrap"), "wrap");
  assert.equal(value(tools, "min-height"), "52px");
  assert.equal(value(tools, "height"), undefined, "a wrapped toolbar spills out of its 52");
});

test("Usage stops at a readable width in the page's middle and a long name ends in an ellipsis", () => {
  const css = sheet("usage.css");
  // Its first block: a second one, for a very narrow page, only takes the sides in.
  assert.equal(value(blocks(css, ".lc-usage-in")[0], "padding"), "8px max(24px, calc((100% - 1192px) / 2)) 14px");
  // A model's name, with its tool and turns after it in the same line, gives way before the numbers do.
  const cut = one(css, ".lc-ug-model > span:not(.l-sr-only)");
  assert.equal(value(cut, "min-width"), "0");
  assert.equal(value(cut, "text-overflow"), "ellipsis");
  assert.equal(value(one(css, ".lc-ug-list"), "table-layout"), "fixed", "a long name pushes the numbers along");
  assert.match(code("Usage.tsx"), /<span>\s*\{r\.name\}\s*<small>/);
});

test("A question's own-answer box shows its accent ring only while you write in it", () => {
  const css = sheet("app.css");
  const boxes = blocks(css, ".lc-else");
  for (const b of boxes) assert.doesNotMatch(value(b, "box-shadow") ?? "", /--l-accent/, "the box looks focused before it is");
  assert.equal(boxes.filter((b) => value(b, "box-shadow")).length, 1, "a later .lc-else rule's shadow still overrides the ring");
  assert.match(value(one(css, ".lc-else:focus-visible"), "box-shadow") ?? "", /var\(--l-accent\)/);
});

test("The hover note floats on the app's own float fill and edge", () => {
  const note = one(sheet("app.css"), ".lc-hnote");
  assert.equal(value(note, "background"), "var(--lc-float)");
  assert.equal(value(note, "box-shadow"), "var(--lc-float-shadow)");
});

test("An add-on's versions say their date once, at the row's end", () => {
  assert.match(code("Addon.tsx"), /note=\{v === a\.version \? "In use" : undefined\} end=\{a\.dates\?\.\[v\] \? dayOf\(a\.dates\[v\]\) : undefined\}/, "Addon.tsx says the date in the note and at the end");
  // In Settings a version is a choice, ticked where it is in use.
  assert.match(code("settings/Addons.tsx"), /label: `v\$\{v\}`, end: a\.dates\?\.\[v\] \? dayOf\(a\.dates\[v\]\) : undefined \}/);
});

test("The key, voucher, budget and MEMORY.md forms each have a Cancel beside their action", () => {
  const tools = code("settings/AgentTools.tsx");
  // The key's and the voucher's are one part (Typed), whose main action is the action colour.
  assert.match(tools, /<SmallButton disabled=\{busy\} onClick=\{onCancel\}>\s*Cancel\s*<\/SmallButton>\s*<SmallButton main [^\n]*>\s*\{action\}/, "they have no Cancel");
  assert.match(tools, /action="Save" onSave=\{\(key\) => void saveKey\(id, key\)\} onCancel=\{\(\) => setKeyFor\(null\)\}/);
  assert.match(tools, /action="Redeem" onSave=\{\(c\) => void redeem\(c\)\} onCancel=\{\(\) => setOpen\(false\)\}/);
  assert.match(code("Usage.tsx"), /onClick=\{\(\) => onEdit\(false\)\}>\s*Cancel\s*<\/button>\s*<button type="submit"[^>]*>\s*Set it/, "the budget's form has no Cancel");
  assert.match(code("settings/Projects.tsx"), /onClick=\{\(\) => \(setMemDraft\(memFile\?\.text \?\? ""\), setMemOpen\(false\)\)\}>\s*Cancel/, "MEMORY.md's editor has no Cancel");
});

test("An app's ask and the scans' dock move with a message box as it grows, not a second later", () => {
  const ask = span(code("AppAsk.tsx"), "function usePlace(", "\n}\n");
  assert.match(ask, /new ResizeObserver\(place\)/);
  assert.match(ask, /ro\?\.disconnect\(\)/);
  const dock = code("security/ScanDock.tsx");
  assert.match(dock, /new ResizeObserver\(place\)/);
  assert.match(dock, /ro\?\.disconnect\(\)/);
});

test("An add-on's story is an article named by its title, and claims no modal it doesn't hold", () => {
  // Since the magazine build (2026-12-06) the story is the page itself, not a sheet over it, so it is no dialog.
  const page = code("AddonsPage.tsx");
  assert.match(page, /<article className="lc-ao-col lc-ao-story" aria-labelledby="lc-ao-story-t">/);
  assert.match(page, /<h2 id="lc-ao-story-t">/);
  assert.doesNotMatch(page, /aria-modal|role="dialog"/, "the story says it is a dialog or modal");
});

test("The scripts menu says it is reading package.json before it says there are none", () => {
  const menu = span(code("Session.tsx"), "function ScriptsMenu(", "\n}\n");
  assert.match(menu, /scripts\.length === 0 && npm === null && <MenuNone busy>/);
  // And only with none to add from it either (the polish build's panel pass, PANEL-34).
  assert.match(menu, /scripts\.length === 0 && npm !== null && fresh\.length === 0 && <MenuNone>No scripts yet/, "No scripts yet shows while package.json is read");
});

test("whileBusy runs one thing at a time and is free again after one that went through and after one that failed", async () => {
  const flag = { current: false };
  const said: boolean[] = [];
  let release = () => {};
  const first = whileBusy(flag, (on) => said.push(on), () => new Promise<void>((r) => (release = r)));
  let ran = false;
  assert.equal(await whileBusy(flag, () => {}, async () => void (ran = true)), false, "a second press while one runs is sent");
  assert.equal(ran, false);
  release();
  assert.equal(await first, true);
  assert.deepEqual(said, [true, false], "a save that went through leaves the buttons on Saving…");
  assert.equal(flag.current, false);
  await assert.rejects(whileBusy(flag, (on) => said.push(on), async () => Promise.reject(new Error("no"))));
  assert.deepEqual(said, [true, false, true, false], "a save that failed leaves the buttons on Saving…");
  assert.equal(flag.current, false);
});

test("Remove in the agent dialog asks twice and leaves the dialog free once it went through, so it never opens again on Saving…", () => {
  const dialog = code("AgentDialog.tsx");
  // The shared two-press button since board 5 (system.tsx TwoPress).
  assert.match(dialog, /<TwoPress size="lg" sure=\{`Remove \$\{agent\.name\}\?`\} disabled=\{busy\} onConfirm=\{\(\) => void remove\(\)\}>/, "one stray press removes the agent");
  // The dialog stays on the page shut, so whatever the buttons draw from has to end free whichever way the work went.
  assert.match(dialog, /const save = \(\) =>\s*whileBusy\(running, setBusy, async \(\) =>/);
  assert.match(dialog, /const remove = \(\) =>\s*whileBusy\(running, setBusy, async \(\) =>/, "a Remove that went through leaves the dialog busy");
  assert.doesNotMatch(dialog, /setBusy\(true\)/, "busy is set by hand, apart from whileBusy");
  const opening = span(read("AgentDialog.tsx"), "// Opening fills the form", "}, [open, agent?.id]);");
  assert.match(opening, /setBusy\(running\.current\);/, "opening keeps a busy left from before");
  assert.match(dialog, /disabled=\{busy\} onClick=\{onClose\}>\s*Cancel/);
  assert.match(dialog, /\{busy \? "Saving…" : agent \? "Save" : "Add to the team"\}/);
});
