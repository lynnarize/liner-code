/*
  The message box and its menus in the line-and-dot look (boards Main, Home, Details and Menus, 2026-11-27): the box's
  shape, its row of controls, Send and Stop, the line under it in a session, the access menu and ⌘K. The UI has no DOM
  runner here, so each is read from the source as written (precedent: picker-faults.test.ts). The owner's rulings on the
  who chip, Enable Fusion and the Effort track are pinned in picker-faults.test.ts.
  Run with `node --test engine/test/message-box.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const code = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
const sheet = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "");
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const one = (css: string, selector: string) => {
  const b = blocks(css, selector);
  assert.equal(b.length, 1, `one ${selector} block expected, found ${b.length}`);
  return b[0];
};

test("The box is the card corner on the card fill with a 0.5px edge and no lift, and stands on the paper untinted on Home", () => {
  const css = sheet("app.css");
  const card = one(css, ".lc-card");
  // The card's 12 since board 1 (the message box and the asks docked on it), not the sheet's 16.
  assert.equal(value(card, "border-radius"), "var(--lc-r-card)", "the box isn't the card's 12 corner");
  // Flat on the sheet since the 2026-12-04 polish (CHAT-29): the card's own fill and ring, and no lift of its own.
  assert.equal(value(card, "background"), "var(--lc-card)");
  assert.equal(value(card, "box-shadow"), "var(--lc-card-ring)", "the box has no edge, or a lift again");
  assert.doesNotMatch(sheet("app.css"), /--lc-raise/, "the box's old lift is still in the sheet");
  assert.equal(blocks(css, '.lc-tray[data-variant="home"]').length, 0, "Home's box sits in a tinted tray again");
  // The placeholder at 14 in grey.
  assert.equal(value(one(css, ".lc-field"), "font-size"), "14px");
  assert.equal(value(one(css, ".lc-field::placeholder"), "color"), "var(--l-ink-3)");
  // 752 at most in a session: 16 past the chat's measure on each side, inside the foot's 14 a side, nothing round it.
  assert.equal(value(one(css, ".lc-compose"), "max-width"), "calc(var(--lc-measure) + 32px + 28px)", "the box isn't 32 wider than the chat column");
});

test("Nothing holds the box: the tab rests on its top edge 12 in from its sides, 32 high with the card's round top corners, and steps aside for a docked ask", () => {
  // Board Details: .dock-in holds the tab, the box and the line under it, with nothing wrapping them (round 3, the owner).
  const css = sheet("app.css");
  const tray = one(css, ".lc-tray");
  assert.equal(value(tray, "padding"), undefined, "a holder wraps the box again");
  assert.equal(value(tray, "background"), undefined, "a holder is tinted round the box again");
  assert.doesNotMatch(css, /\.lc-tray:has\(> \.lc-tray-head > \*\)/, "the tray is still drawn as a holder while it carries a row");
  assert.doesNotMatch(css, /calc\(var\(--lc-r-sheet\) \+ 4px\)/, "the holder's corner round the box is back");
  const tab = one(css, ".lc-tray-head");
  assert.equal(value(tab, "margin"), "0 12px", "the tab isn't 12 in from the box's sides");
  // The card's fill and ring with its 12 top corners since the 2026-12-04 polish (CHAT-33): the half-tint read faint in dark.
  assert.equal(value(tab, "border-radius"), "var(--lc-r-card) var(--lc-r-card) 0 0", "the tab isn't round at its top corners only");
  assert.equal(value(tab, "box-shadow"), "var(--lc-card-ring)");
  assert.equal(value(tab, "background"), "var(--lc-card)");
  assert.equal(value(one(css, ".lc-tray-head > * + *"), "border-top"), "0.5px solid var(--lc-hair)", "several rows aren't parted by a rule");
  const row = one(css, ".lc-trow");
  assert.equal(value(row, "height"), "32px");
  assert.equal(value(row, "padding"), "0 6px 0 12px");
  assert.equal(value(row, "font-size"), "13px");
  // A docked ask has the place alone: the rows step aside and the ask stands over the box at its width.
  const composer = code("Composer.tsx");
  assert.match(composer, /<div className="lc-tray-head" data-ask=\{ask \? "" : undefined\}>/, "the tab doesn't know an ask is docked");
  assert.equal(value(one(css, ".lc-tray-head[data-ask]:not(.ld-dock *) > .lc-trow"), "display"), "none", "the tab's rows stay while an ask is docked");
  assert.equal(value(one(css, ".lc-tray-head[data-ask]"), "margin"), "0 0 8px");
  // Nothing here asks a model for a commit message. What is to commit has no row over the box any more (the owner,
  // 2026-12-05, engine/test/polish-b-session-card.test.ts).
  assert.doesNotMatch(composer, /git\.message/, "the box asks a model for the commit message");
});

test("The box's controls are 28 high, no chip of the box ends in a chevron, and there is no microphone", () => {
  const css = sheet("app.css");
  assert.equal(value(one(css, ".lc-card-row"), "min-height"), "28px");
  assert.equal(value(blocks(css, ".lc-seg-b")[0], "height"), "28px", "the who and access chips aren't 28 high");
  assert.equal(value(blocks(css, ".lc-plus-b").at(-1) ?? "", "height"), "28px", "the + isn't 28 square");
  const composer = code("Composer.tsx");
  // The chips say what they hold and stop there (2026-12-14): the who chip, the access chip, and Liner Design's own (where a
  // design lives, its lean, its skills, a picture's maker and size).
  assert.doesNotMatch(composer, /lc-chip-cv/, "a chip of the box draws a chevron again");
  assert.doesNotMatch(css, /\.lc-chip-cv/, "the chevron's rule is still in the sheet");
  for (const file of ["design/DesignHome.tsx", "design/Skills.tsx", "design/Pictures.tsx"]) {
    for (const line of code(file).split("\n")) if (line.includes('triggerClass="lc-seg-b')) assert.doesNotMatch(line, /I\.chevD/, `a chip of the box in ${file} draws a chevron`);
  }
  assert.doesNotMatch(composer, /\bmic\b|[Dd]ictat/, "a microphone was added though the app has no dictation");
  // Queue and Steer, the + and Send all stay; the usage ring went to the sidebar's foot (board Foot, 2026-12-11).
  for (const part of ['aria-label="Mid-turn delivery"', 'triggerClass="lc-plus-b"', "const sendButton = <SendButton"]) assert.ok(composer.includes(part), `the box lost ${part}`);
  assert.doesNotMatch(composer, /UsageRing/, "the box still draws the usage ring the sidebar's foot has");
});

test("The box's row runs as drawn: the +, the who chip, the access chip, then the gap, then what Enter does and Send", () => {
  const composer = code("Composer.tsx");
  const row = composer.slice(composer.indexOf('<div className="lc-card-row" ref={tray}>'), composer.indexOf("<input ref={clip}"));
  const order = ["{plus}", 'triggerClass="lc-seg-b lc-who"', "{accessPick}", '<span className="lc-grow" />', "{steerNote}", "{sendButton}"];
  let at = -1;
  for (const o of order) {
    const i = row.indexOf(o);
    assert.ok(i > at, `${o} is not where board Main puts it in the row`);
    at = i;
  }
  assert.match(row, /align="start"[^\n]*out=\{pickerOut\("start"\)\}/, "the picker still hangs from the chip's right edge");
  // One Fusion mark everywhere: the icon set's is the chip's two strokes, the second in the accent.
  assert.match(read("icons.tsx"), /fusion: \(p: P\) => <S \{\.\.\.p\} w=\{2\}><path d="M3\.45 13\.05 7\.05 2\.95" \/><path d="M8\.95 13\.05 12\.55 2\.95" stroke="var\(--lc-act\)" \/><\/S>,/, "I.fusion is not the two-stroke mark");
});

test("Send is 28 square at the row corner and flat: quiet on a wash until there is something to send, then the accent, and Stop is a white square on the same accent", () => {
  // The 2026-12-04 polish (CHAT-20, CHAT-30, SHELL-09): no bevel or glow, and an empty box's Send says it does nothing yet.
  const css = sheet("app.css");
  const send = blocks(css, ".lc-send").filter((b) => value(b, "border-radius")).at(-1) ?? "";
  assert.equal(value(send, "border-radius"), "var(--lc-r-row)", "Send isn't at the row corner");
  assert.equal(blocks(css, ".lc-send").map((b) => value(b, "background")).find(Boolean), "var(--l-wash)", "an empty box's Send isn't quiet");
  assert.match(css, /\.lc-send:is\(\[data-ready\], \[data-stop\]\) \{\s*background: var\(--lc-act\);/, "Send with something to send, or Stop, isn't the accent");
  assert.doesNotMatch(css, /\.lc-send[^{]*\{[^}]*box-shadow: inset/, "Send is lit from its top edge again");
  const stop = one(css, ".lc-send[data-stop]");
  assert.equal(value(stop, "background"), undefined, "Stop is drawn on a wash instead of the accent");
  assert.equal(value(stop, "color"), "var(--lc-act-ink)", "Stop's square isn't white on the accent");
  const base = blocks(css, ".lc-send").find((b) => value(b, "width")) ?? "";
  assert.equal(value(base, "width"), "28px", "Send isn't 28 square");
  assert.equal(value(base, "height"), "28px");
});

test("A session's box has one grey line under it: where it runs, the agents at work with a green dot, and the context as a ring and its share once nearly full", () => {
  const composer = code("Composer.tsx");
  const under = composer.slice(composer.indexOf("const under = "), composer.indexOf("const ready = Boolean(text"));
  assert.match(under, /variant === "session" && thread && !canvas && !aside/, "the line shows in the side chat or Liner Design's dock, or on Home");
  assert.match(under, /thread\.worktree \? thread\.worktree\.branch : os\.Here/, "the line doesn't say where it runs");
  assert.match(under, /\{working > 0 && \(/, "the agents' count shows with none at work");
  assert.match(under, /<i className="lc-under-dot" aria-hidden \/>/, "no green dot while agents work");
  assert.match(under, /\{ctxPct\}%<span className="lc-under-w">· compacts soon<\/span>/, "the context isn't said as a share");
  assert.match(under, /\{warn && !mirrored && \(/, "the context shows before it is nearly full");
  // The plan's ring is at the sidebar's foot since board Foot (2026-12-11), not on the line or in the row.
  assert.doesNotMatch(composer, /UsageRing/, "the plan's usage ring is still drawn in the box");
  assert.match(composer, /<\/div>\s*\{under\}\s*<\/div>\s*\);\s*\}/, "the line isn't under the tray");
  const css = sheet("app.css");
  assert.equal(value(one(css, ".lc-under"), "font-size"), "12px");
  assert.equal(value(one(css, ".lc-under"), "color"), "var(--l-ink-3)");
  assert.equal(value(one(css, ".lc-under-dot"), "background"), "var(--l-ok)");
  assert.equal(value(one(css, ".lc-under-dot"), "border-radius"), "50%");
  assert.match(value(one(css, ".lc-under-ring"), "background") ?? "", /^conic-gradient\(var\(--l-ink-2\) var\(--lc-v, 0%\)/);
});

test("The access menu shows each level as its bare icon, its name and one grey line, its number key, a tick on the chosen one, and a grey foot line", () => {
  // Bare 14px icons as every composer menu's, and each keyed level's number at its end, since the 2026-12-04 polish (CHAT-24, CHAT-36).
  const composer = code("Composer.tsx");
  const rows = composer.slice(composer.indexOf("export function PermissionRows("));
  assert.match(rows, /<span className="lc-perm-i" aria-hidden>/, "a level has no icon");
  assert.doesNotMatch(rows, /lc-perm-tile/, "a level's icon sits on a tile");
  assert.match(rows, /\{value === a && <I\.check size=\{14\} \/>\}/, "the chosen level has no tick");
  assert.match(rows, /<span className="lc-perm-k" aria-hidden>\{i \+ 1\}<\/span>/, "a level doesn't show its key");
  assert.match(rows, /<MenuFoot>\{`1 to \$\{levels\.length\} picks a level while this is open`\}<\/MenuFoot>/, "no foot line");
  // The number keys still pick a level.
  assert.match(rows, /const l = levels\[Number\(e\.key\) - 1\];/, "the number keys no longer pick a level");
  const css = sheet("app.css");
  assert.equal(blocks(css, ".lc-perm-tile").length, 0, "the old tile is left with nothing using it");
  assert.equal(blocks(css, ".lc-perm-i").map((b) => value(b, "color")).find(Boolean), "var(--lc-icon)");
});

test("Search and commands is the menu's fill at the card corner with no blur, a 44px field, rows 38 high at a menu's corner, and a grey foot line", () => {
  const css = sheet("models.css");
  const panel = one(css, ".l-root .l-cmd__panel");
  assert.equal(value(panel, "border-radius"), "var(--lc-r-card)");
  assert.equal(value(panel, "background"), "var(--lc-float)");
  assert.equal(value(panel, "backdrop-filter"), "none", "the palette blurs what is behind it");
  assert.equal(value(one(css, ".l-root .l-cmd::backdrop"), "backdrop-filter"), "none", "the page behind the palette is blurred");
  assert.doesNotMatch(css, /@keyframes lc-cmd-in \{[^}]*filter/, "the palette blurs on its way in");
  assert.equal(value(one(css, ".l-root .l-cmd__field"), "height"), "44px");
  const item = one(css, ".l-root .l-cmd__item");
  assert.equal(value(item, "min-height"), "38px");
  // A row in ⌘K is a row (8), in the palette's card (12): board 1.
  assert.equal(value(item, "border-radius"), "var(--lc-r-row)");
  assert.equal(value(one(css, ".l-root .l-cmd__heading"), "color"), "var(--l-ink-3)");
  assert.equal(value(one(css, ".l-root .l-cmd__foot"), "box-shadow"), "inset 0 0.5px 0 var(--lc-line2)");
});

test("In Liner Design's dock a docked ask hides nothing: its chat and its rows stay, and the dock's head is a part of its card, not a tab", () => {
  // Review R1 M2: hiding every child but the ask hid the design chat (design/Dock.tsx puts its quiet row, ChatMin, in the head).
  const css = sheet("app.css");
  assert.equal(blocks(css, ".lc-tray-head[data-ask] > :not(.lc-dask)").length, 0, "a docked ask hides everything else in the head, the design chat too");
  assert.doesNotMatch(css, /\.lc-tray-head\[data-ask\][^{]*:not\(\.lc-dask\)/, "a docked ask hides everything else in the head");
  for (const sel of [".lc-tray-head[data-ask]:not(.ld-dock *) > .lc-trow", ".lc-tray-head[data-ask]:not(.ld-dock *) > .lc-pcheck-box"]) assert.equal(blocks(css, sel).length, 1, `only the tab's own rows step aside, and never in Liner Design's dock: ${sel}`);
  // Since the redraw (2026-12-13) the head's rows are one value, the box's quiet row first, given to the plain box and to a
  // picked picture's box alike, so an ask docks beside the row in both.
  const dock = code("design/Dock.tsx");
  assert.match(dock, /const top = <>\{chat\}\{asking && <AskDock dock=\{asking\} \/>\}/, "the design chat isn't in the dock's head beside the ask");
  assert.match(dock, /\btop=\{top\}\s/, "the plain box doesn't get the head's rows");
  assert.match(dock, /<PictureBox [^>]*top=\{top\}/, "a picked picture's box drops the ask and the quiet row");
  const design = sheet("design/design-face.css");
  const head = one(design, ".ld-dock .lc-tray-head");
  assert.equal(value(head, "margin"), "0", "the dock's rows are inset as a tab inside its card");
  assert.equal(value(head, "background"), "none");
  assert.equal(value(head, "box-shadow"), "none");
  const card = one(design, ".ld-dock .lc-tray");
  assert.equal(value(card, "padding"), "4px", "the box touches the dock card's edge");
  assert.equal(value(card, "background"), "var(--lc-well)");
});

test("The line under the box says where it runs in the platform's own word, never a hard-coded Mac", () => {
  const composer = code("Composer.tsx");
  const under = composer.slice(composer.indexOf("const under = "), composer.indexOf("const ready = Boolean(text"));
  assert.doesNotMatch(under, /This Mac|this Mac/, "the line says Mac on every platform");
  assert.match(under, /thread\.worktree \? thread\.worktree\.branch : os\.Here/);
  assert.match(under, /`In the project's own folder on \$\{os\.here\}`/);
});

test("Effort takes no maker's colour: the prop is gone and nothing computes it for the track", () => {
  const models = code("Models.tsx");
  assert.doesNotMatch(models.slice(models.indexOf("export function EffortPart("), models.indexOf("export function EffortPart(") + 400), /tint/, "EffortPart still takes a tint it ignores");
  for (const f of ["Models.tsx", "Composer.tsx"]) assert.doesNotMatch(code(f), /<EffortPart [^\n]*tint=/, `${f} still computes a tint for Effort`);
  assert.doesNotMatch(sheet("app.css"), /\.lc-way-marks/, "rules for the who chip's old sidekick mark are left");
});

test("The side chat's box keeps a session's 752 at most, centred, however wide its pane grows", () => {
  // Review R2 B9: in Fill the window the side chat's box spanned the sheet, its pane having no thread measure.
  const css = sheet("app.css");
  const sc = one(css, ".lc-sc .lc-composer");
  assert.equal(value(sc, "max-width"), "752px");
  assert.equal(value(sc, "margin-inline"), "auto");
  assert.match(code("SideChat.tsx"), /<div className="lc-sc">/, "the side chat's root class moved");
});

test("The picker's tool row is gone into the Find row, whose end carries the tool's plan, read only from what the engine already holds", () => {
  // Review R2 B6; board B moved the tool's plan to the Find row's end and dropped its count.
  const css = sheet("models.css");
  assert.equal(blocks(css, ".lc-pk-head").length, 0, "the separate tool row is left in the sheet");
  const plan = one(css, ".lc-pk-plan");
  assert.equal(value(plan, "font-size"), "12px");
  assert.equal(value(one(css, ".lc-pk .lc-pk-top"), "color"), "var(--l-ink-3)", "the plan's name is in ink, not grey");
  assert.equal(value(one(css, ".lc-pk-on"), "background"), "var(--l-ok)", "no green dot while signed in");
  const picker = code("Models.tsx");
  assert.doesNotMatch(picker, /lc-pk-head|lc-pk-count/, "the tool's row or its count is still drawn");
  assert.match(picker, /\{ends && \(plan \|\| signed\) && \(\s*<span className="lc-pk-plan" title=\{signed \? `\$\{tool\.label\} is signed in` : undefined\}>/, "the plan isn't at the Find row's end with what it said on its tooltip");
  assert.match(picker, /const plan = tool \? limits\.find\(\(l\) => l\.provider === tool\.id && l\.plan\)\?\.plan : undefined;/, "the plan isn't the one the engine already holds");
  const p = picker.slice(picker.indexOf("export function ModelPicker("), picker.indexOf("export type PickChoice"));
  assert.doesNotMatch(p, /rpc\(/, "the picker reads something new for the plan");
});


test("A pop-up never scrolls sideways: its one column is no wider than it, and the project picker's find line and foot reach its edges and no further", () => {
  const css = sheet("app.css");
  // An auto column grew to a row's unwrapped words (a picture maker's "via Codex · your ChatGPT plan"), and the panel scrolled.
  assert.equal(value(one(css, ".l-pop.lc-pop-panel"), "grid-template-columns"), "minmax(0, 1fr)");
  // The panel's padding is 4px: at -6px the find line stuck out 2px a side.
  assert.equal(value(one(css, ".l-pop.lc-pop-panel"), "padding"), "4px");
  assert.equal(value(one(css, ".lc-qp > .lc-pk-top"), "margin"), "-4px -4px 4px");
  assert.equal(value(one(css, ".lc-qp-foot"), "margin"), "4px -4px 0", "the project picker's foot sticks out past the panel");
});
