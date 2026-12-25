/*
  Board 1, "One system" (Phase B of the 2026-12-04 polish build), and the shared parts the other boards draw on it: the
  tokens (corners, type, the scrim), picked as ink, the state mark with a shape per state and its own Stopped, the one tag,
  chip, empty state, page header, dialog, confirm and two-press button. Read from the stylesheets and the parts' source as
  written, and the mark's state from the session logic itself. Run with `node --test engine/test/polish-b-system.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { markStateOf } from "../../ui/src/app/session-state.ts";
import { QUIET_MARKS } from "../../ui/src/app/side-folders.ts";
import { CONFIRM_LAPSE, confirmPress } from "../../ui/src/app/confirm.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(`app/${file}`).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^()]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const one = (css: string, selector: string, property: string) => {
  const found = blocks(css, selector).map((b) => value(b, property)).filter((v) => v !== undefined);
  return found[found.length - 1];
};
const t = (more: Partial<Thread> = {}): Thread => ({ id: "t", projectId: "p", title: "Work", agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });

test("The corner tokens follow board 1 and One card: a box 20, a menu 14 with its rows at 8, a field 8 like the button beside it, a tag 6 and a tick 4", () => {
  const css = sheet("app.css");
  const root = blocks(css, ":root").find((b) => value(b, "--lc-r-row")) ?? "";
  // One card (2026-12-14): what is as wide as the message box is 20. Every pop-up in one shape (2026-12-25): 14, its rows 5 in at 8.
  assert.equal(value(root, "--lc-r-box"), "20px");
  assert.equal(value(root, "--lc-r-menu"), "14px");
  assert.equal(value(root, "--lc-r-menu-row"), "8px");
  assert.equal(value(root, "--lc-r-row"), "8px");
  assert.equal(value(root, "--lc-r-field"), "8px");
  assert.equal(value(root, "--lc-r-card"), "12px");
  assert.equal(value(root, "--lc-r-sheet"), "16px");
  assert.equal(value(root, "--lc-r-tag"), "6px");
  assert.equal(value(root, "--lc-r-tick"), "4px");
  // The menu keeps its 5px inset round its 32 rows at the row corner.
  assert.ok(blocks(css, ".l-pop.lc-pop-panel").some((b) => value(b, "border-radius") === "var(--lc-r-menu)" && value(b, "padding") === "5px"));
});

test("A row or a tooltip never takes the menu's 16: ⌘K's rows and highlight sit at a menu row's 12, 4 in from its edge, and the start page's rows and both tooltips at the row corner", () => {
  const models = sheet("models.css");
  assert.equal(one(models, ".l-root .l-cmd__item", "border-radius"), "var(--lc-r-menu-row)");
  assert.equal(one(models, ".l-root .l-cmd__hl", "border-radius"), "var(--lc-r-menu-row)");
  assert.equal(one(sheet("dock.css"), ".lc-start-r", "border-radius"), "var(--lc-r-row)");
  assert.equal(one(sheet("app.css"), ".lc-tip", "border-radius"), "var(--lc-r-row)");
  assert.equal(one(sheet("security/overview.css"), ".lo-tip", "border-radius"), "var(--lc-r-row)");
});

test("The type scale is seven named sizes with their lines: 28, 20, 16, 14, 13, 12 and 11", () => {
  const root = blocks(sheet("app.css"), ":root").find((b) => value(b, "--lc-t-ui")) ?? "";
  const want: Record<string, [string, string]> = { display: ["28px", "34px"], page: ["20px", "28px"], title: ["16px", "22px"], read: ["14px", "22px"], ui: ["13px", "18px"], meta: ["12px", "16px"], tag: ["11px", "14px"] };
  for (const [name, [size, line]] of Object.entries(want)) {
    assert.equal(value(root, `--lc-t-${name}`), size, `--lc-t-${name} is not ${size}`);
    assert.equal(value(root, `--lc-lh-${name}`), line, `--lc-lh-${name} is not ${line}`);
  }
});

test("One scrim, a dark tint in both looks, under Liner's dialogs, the app's sheets and Settings alike", () => {
  const app = sheet("app.css");
  const surfaces = blocks(app, ":root").find((b) => value(b, "--lc-scrim")) ?? "";
  assert.equal(value(surfaces, "--lc-scrim"), "oklch(0.2 0.01 265 / 0.28)", "the light scrim is not the dark tint");
  assert.equal(value(surfaces, "--l-scrim"), "var(--lc-scrim)", "Liner's dialogs keep their white wash in the light look");
  assert.ok(blocks(app, '[data-theme="dark"]').some((b) => value(b, "--lc-scrim") === "oklch(0 0 0 / 0.55)"), "the dark scrim is not set");
  assert.equal(one(app, ".lc-sheet::backdrop", "background"), "var(--l-scrim)");
  const st = sheet("settings.css");
  assert.equal(one(st, ".lc-st-pop", "background"), "var(--lc-scrim)", "Settings dims with a scrim of its own");
  assert.equal(blocks(st, '[data-theme="dark"] .lc-st-pop').length, 0, "Settings sets its own dark scrim again");
});

test("What floats has the one float shadow: the Settings sheet and a toast lose their heavier drops", () => {
  assert.equal(one(sheet("settings.css"), ".lc-st-sheet", "box-shadow"), "var(--lc-float-shadow)");
  assert.equal(one(sheet("app.css"), ".l-toaster.lc-toaster .l-toast__body", "box-shadow"), "var(--lc-float-shadow)");
  assert.doesNotMatch(sheet("settings.css"), /0 24px 64px/);
});

test("A stopped session wears its own Stopped mark, read or not, wherever its words say Stopped and not its pull request or files left", () => {
  assert.equal(markStateOf(t({ stopped: true })), "stopped");
  // A stop you didn't make is news (Thread.stopped), but the row says Stopped, so the mark does too.
  assert.equal(markStateOf(t({ stopped: true, unread: true })), "stopped");
  assert.equal(markStateOf(t({ stopped: true, pr: { number: 4, url: "u", state: "OPEN" } })), "pr");
  assert.equal(markStateOf(t({ stopped: true, pr: { number: 4, url: "u", state: "MERGED" } })), "merged");
  assert.equal(markStateOf(t({ stopped: true, pr: { number: 4, url: "u", state: "CLOSED" } })), "done");
  // Files left to review are said before Stopped, so the row keeps the stop that says something is left for you.
  assert.equal(markStateOf(t({ stopped: true, toReview: 2 })), "done");
  assert.equal(markStateOf(t({ stopped: true, toReview: 2, unread: true })), "fresh");
  // What still asks or still works comes first, and a turn not stopped stays as it was.
  assert.equal(markStateOf(t({ stopped: true, status: "running" })), "working");
  assert.equal(markStateOf(t({ stopped: true, status: "error" })), "problem");
  assert.equal(markStateOf(t({ unread: true })), "fresh");
  assert.equal(markStateOf(t()), "done");
  // A row's sign is its own for it (the rail, 2026-12-22), so a stopped session never reads as Finished.
  assert.ok(QUIET_MARKS.has("stopped"));
  assert.match(src("app/SideList.tsx"), /stopped: I\.stopped,/);
  assert.match(src("app/icons.tsx"), /\n {2}stopped: "Stopped",\n/, "the mark has no words for a screen reader");
});

test("Each state is its own shape: needs you all nine in amber, working three going round in the live blue, failed an × in red, unread a cross in ink, stopped the middle row in grey", () => {
  const css = sheet("app.css");
  assert.match(css, /\.lc-mk:is\(\[data-s="needs"\], \[data-s="limit"\]\) > i,\s*\.lc-mk\[data-s="problem"\] > i:nth-child\(odd\),\s*\.lc-mk\[data-s="stopped"\] > i:is\(:nth-child\(4\), :nth-child\(5\), :nth-child\(6\)\),/, "the lit pixels are not one shape per state");
  assert.equal(one(css, '.lc-mk[data-s="problem"]', "color"), "var(--l-danger)");
  assert.equal(one(css, '.lc-mk[data-s="working"]', "color"), "var(--lc-blue)", "working is not in the live blue");
  assert.equal(one(css, '.lc-mk[data-s="held"]', "color"), "var(--lc-blue)", "working held is not in the live blue");
  assert.equal(one(css, '.lc-mk[data-s="fresh"]', "color"), "var(--l-ink-2)", "finished and unread is not in ink");
  assert.equal(one(css, '.lc-mk[data-s="stopped"]', "color"), "var(--l-ink-3)", "stopped is not grey");
  // The pixels a shape leaves out stay faint, so the box still reads as a box; failed no longer lights all nine.
  assert.match(css, /\.lc-mk\[data-s="problem"\] > i:nth-child\(even\),\s*\.lc-mk\[data-s="stopped"\] > i:is\(:nth-child\(1\), :nth-child\(2\), :nth-child\(3\), :nth-child\(7\), :nth-child\(8\), :nth-child\(9\)\),[^{]*\{\s*opacity: 0\.24;/);
  assert.doesNotMatch(css, /\[data-s="problem"\]\) > i/, "failed still lights all nine with needs you");
  // The live blue is the board's, in both looks.
  assert.ok(blocks(css, '[data-theme="dark"]').some((b) => value(b, "--lc-blue") === "oklch(0.77 0.11 264)"));
});

test("The one tag is 18 high, 11 at 500 and round, the neutral one on the wash with the chip's ring, the muted one the ring alone, the coloured tones a tint with no ring", () => {
  const css = sheet("app.css");
  const tag = blocks(css, ".lc-badge")[0] ?? "";
  assert.equal(value(tag, "height"), "18px");
  assert.equal(value(tag, "border-radius"), "var(--lc-r-pill)");
  assert.equal(value(tag, "font-size"), "var(--lc-t-tag)");
  assert.equal(value(tag, "font-weight"), "500");
  assert.equal(value(tag, "background"), "var(--l-wash)");
  assert.equal(value(tag, "box-shadow"), "inset 0 0 0 0.5px var(--lc-line2)");
  assert.equal(one(css, '.lc-badge:not([data-tone="neutral"], [data-tone="muted"])', "box-shadow"), "none", "a coloured tag draws a ring");
  assert.equal(one(css, '.lc-badge[data-tone="muted"]', "background"), "none");
  assert.equal(one(css, '.lc-badge[data-tone="muted"]', "color"), "var(--l-ink-3)");
  assert.ok(blocks(css, '.lc-badge:is([data-tone="new"], [data-tone="accent"])').length === 1, "New has no tone of its own");
  const ui = src("app/ui.tsx");
  assert.match(ui, /export type TagTone = "neutral" \| "new" \| "ok" \| "warn" \| "danger" \| "muted";/);
  assert.match(ui, /<Tag tone=\{tone === "accent" \? "new" : tone\} mark=\{mark\}>/, "Badge is not the tag");
});

test("Picked is ink: the second wash for a choice, a quiet 1px ring on a picture tile, a ticked box in ink, never the accent", () => {
  const css = sheet("system.css");
  const picked = '.lc-choice:is([data-on], [aria-pressed="true"], [aria-checked="true"], [aria-selected="true"])';
  assert.equal(one(css, picked, "background"), "var(--l-wash-2)");
  assert.equal(one(css, picked, "color"), "var(--l-ink)");
  assert.equal(one(css, '.lc-choice-tile:is([data-on], [aria-pressed="true"], [aria-checked="true"], [aria-selected="true"])', "box-shadow"), "inset 0 0 0 1px var(--l-ink-3)");
  assert.match(css, /\.lc-choice:hover:not\([^)]*\) \{\s*background: var\(--l-wash\);/, "hover is not the wash");
  assert.equal(one(css, ".l-root .l-check:is([data-on], [data-mixed]) .l-check__box", "background"), "var(--l-ink)", "a ticked box is not ink");
  assert.equal(one(css, ".l-root .l-check__box", "border-radius"), "var(--lc-r-tick)");
  assert.equal(one(sheet("app.css"), ".lc-check input", "accent-color"), "var(--l-ink)", "a native checkbox still ticks in the accent");
  assert.doesNotMatch(css, /--l-accent/, "a shared part draws a pick in the accent");
  // The parts load for the whole app, after app.css.
  const main = src("main.tsx");
  assert.ok(main.indexOf('import "./app/system.css";') > main.indexOf('import "./app/app.css";'), "system.css is not loaded after app.css");
});

test("The chip is 28 high at 13/400, 8 at its sides, quiet at rest, the wash on hover and the second wash when open or picked", () => {
  const css = sheet("system.css");
  const chip = blocks(css, ".lc-chip")[0] ?? "";
  assert.equal(value(chip, "height"), "28px");
  assert.equal(value(chip, "padding"), "0 8px");
  assert.equal(value(chip, "border-radius"), "var(--lc-r-row)");
  assert.equal(value(chip, "font-size"), "var(--lc-t-ui)");
  assert.equal(value(chip, "font-weight"), "400");
  assert.equal(value(chip, "background"), "none");
  assert.equal(value(chip, "color"), "var(--l-ink-2)");
  assert.equal(one(css, '.lc-chip:is([data-on], [data-open], [aria-selected="true"], [aria-expanded="true"])', "background"), "var(--l-wash-2)");
  assert.equal(one(css, ".lc-chip-n", "color"), "var(--l-ink-4)");
  const sys = src("app/system.tsx");
  assert.match(sys, /\{caret && <I\.caret size=\{12\} className="lc-chip-c" \/>\}/, "the caret is not 12");
});

test("The empty state is an icon 16 in the fourth ink, a 13/500 title, one 12 line and one 24 button, centred in a page and at the left in a list", () => {
  const css = sheet("system.css");
  assert.equal(one(css, ".lc-empty-i", "color"), "var(--l-ink-4)");
  assert.equal(one(css, ".lc-empty-i > svg", "width"), "16px");
  assert.equal(one(css, ".lc-empty-i", "margin-bottom"), "8px");
  assert.equal(one(css, ".lc-empty-t", "font-weight"), "500");
  assert.equal(one(css, ".lc-empty-l", "font-size"), "var(--lc-t-meta)");
  assert.equal(one(css, ".lc-empty-l", "margin-top"), "4px");
  assert.equal(one(css, ".lc-empty-b", "margin-top"), "12px");
  assert.equal(one(css, '.lc-empty[data-align="left"]', "align-items"), "flex-start");
  const sys = src("app/system.tsx");
  assert.match(sys, /<button type="button" className="lc-btn lc-empty-b" data-size="sm"/, "the empty state's button is not the 24 one");
  assert.match(sys, /\{icon && \(/, "an empty state can't leave its icon out under a search field");
});

test("The page header is the 44 top row with its title at 13/500 in ink and its count at 13/400 in the fourth ink", () => {
  const css = sheet("system.css");
  assert.equal(one(css, ".lc-phead-t", "font-size"), "var(--lc-t-ui)");
  assert.equal(one(css, ".lc-phead-t", "font-weight"), "500");
  assert.equal(one(css, ".lc-phead-t", "color"), "var(--l-ink)");
  assert.equal(one(css, ".lc-phead-n", "font-weight"), "400");
  assert.equal(one(css, ".lc-phead-n", "color"), "var(--l-ink-4)");
  const app = sheet("app.css");
  assert.equal(one(app, ".lc-top", "min-height"), "var(--lc-head)");
  assert.match(one(app, ".lc-top", "padding") ?? "", / 16px$/, "the title is not 16 from the sheet's edge");
  assert.match(src("app/system.tsx"), /<header className=\{className \? `lc-top lc-phead \$\{className\}` : "lc-top lc-phead"\} data-drag>/);
});

test("The dialog is at the box's corner with a 16/600 title, a 13 line, a 28 close, a foot under a rule 8 in and 32 buttons at the right, Cancel before the primary", () => {
  const css = sheet("system.css");
  // One card (2026-12-14): a dialog takes the box's 20, its words 20 in, its buttons 12 from the right and the bottom.
  assert.equal(one(css, ".lc-dlg-frame", "border-radius"), "var(--lc-r-box)");
  assert.equal(one(css, ".lc-dlg-t", "font-size"), "var(--lc-t-title)");
  assert.equal(one(css, ".lc-dlg-t", "font-weight"), "600");
  assert.equal(one(css, ".lc-dlg-d", "font-size"), "var(--lc-t-ui)");
  assert.equal(one(css, ".lc-dlg-d", "color"), "var(--l-ink-2)");
  assert.equal(one(css, ".lc-dlg-head", "padding"), "20px 12px 16px 20px");
  assert.equal(one(css, ".lc-dlg-body", "padding"), "0 20px 20px");
  assert.equal(one(css, ".lc-dlg-foot", "padding"), "12px 12px 12px 20px");
  assert.equal(one(css, ".lc-dlg-foot", "background"), "linear-gradient(var(--lc-hair) 0 0) center top / calc(100% - 16px) 0.5px no-repeat");
  assert.equal(one(css, ".lc-dlg-sum", "font-size"), "var(--lc-t-meta)");
  const sys = src("app/system.tsx");
  const foot = sys.slice(sys.indexOf('<div className="lc-dlg-foot">'), sys.indexOf("</dialog>"));
  assert.ok(foot.indexOf('data-kind="ghost" data-size="lg"') < foot.indexOf('data-kind={primary.danger ? "danger" : "accent"} data-size="lg"'), "Cancel does not come before the primary, both 32");
  assert.match(sys, /<button type="button" className="lc-ib l-focus lc-dlg-x" aria-label="Close" onClick=\{leave\}>\s*<I\.close size=\{16\} \/>/);
  // The app's sheets are dialogs too: the box's corner and the 16 title, as the Settings sheet, so none is rounder than it.
  const app = sheet("app.css");
  assert.equal(one(app, ".lc-sheet-frame", "border-radius"), "var(--lc-r-box)");
  // The sheets' own head and foot went when every sheet moved onto the one Dialog (its head is the 16 title).
  assert.equal(blocks(app, ".lc-sheet-head b").length + blocks(app, ".lc-sheet-foot").length, 0);
  assert.ok(blocks(sheet("settings.css"), ".lc-st-sheet").some((b) => value(b, "border-radius") === "var(--lc-r-box)"));
  assert.ok(!blocks(sheet("settings.css"), ".lc-st-sheet").some((b) => value(b, "border-radius") === "var(--lc-r-sheet)"), "the Settings sheet is rounder or less round than a dialog over it");
});

test("A delete that can't be undone asks in a small dialog with the safe way focused; what you can get back asks with two presses that lapse after 4 seconds", () => {
  const sys = src("app/system.tsx");
  const confirm = sys.slice(sys.indexOf("export function ConfirmDialog("), sys.indexOf("export function TwoPress("));
  assert.match(confirm, /confirm = "Delete for good", keep = "Keep it"/);
  assert.match(confirm, /primary=\{\{ label: confirm, onClick: onConfirm, danger: true \}\}/);
  assert.match(sys, /data-autofocus=\{primary\?\.danger \|\| undefined\}/, "the safe button does not take the focus in a confirm");
  const two = sys.slice(sys.indexOf("export function TwoPress("));
  assert.match(two, /data-kind=\{c\.asked \? "danger" : kind\}/, "an armed two-press button is not in the danger look");
  assert.match(two, /onBlur=\{c\.reset\}/, "leaving the button does not disarm it");
  assert.match(two, /\{c\.asked \? sure : children\}/, "the armed button does not say its consequence");
  // The lapse itself: a press past 4 seconds asks afresh, one inside it acts.
  assert.equal(CONFIRM_LAPSE, 4000);
  assert.equal(confirmPress(0, 3000), "do");
  assert.equal(confirmPress(0, 4000), "ask");
});
