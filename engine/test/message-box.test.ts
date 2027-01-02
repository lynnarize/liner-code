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

test("The box is one card of the box's corner on the card fill with a 0.5px edge and no lift, and stands on the paper untinted on Home", () => {
  const css = sheet("app.css");
  // One card since "One card" (2026-12-14): the tray is the card, its corner 20 (--lc-r-box), and the field inside it has no
  // fill, edge or corner of its own.
  const tray = one(css, ".lc-tray");
  assert.equal(value(tray, "border-radius"), "var(--lc-r-box)", "the box isn't the box's 20 corner");
  assert.match(css, /--lc-r-box: 20px;/);
  // Flat on the sheet since the 2026-12-04 polish (CHAT-29): the card's own fill and ring, and no lift of its own.
  assert.equal(value(tray, "background"), "var(--lc-card)");
  assert.equal(value(tray, "box-shadow"), "var(--lc-tray-ring, var(--lc-card-ring))", "the box has no edge, or a lift again");
  const card = one(css, ".lc-card");
  for (const p of ["border-radius", "background", "box-shadow"]) assert.equal(value(card, p), undefined, `the field draws a ${p} of its own inside the card`);
  assert.doesNotMatch(sheet("app.css"), /--lc-raise/, "the box's old lift is still in the sheet");
  assert.equal(blocks(css, '.lc-tray[data-variant="home"]').length, 0, "Home's box sits in a tinted tray again");
  // The placeholder at 14 in grey.
  assert.equal(value(one(css, ".lc-field"), "font-size"), "14px");
  assert.equal(value(one(css, ".lc-field::placeholder"), "color"), "var(--l-ink-3)");
  // 752 at most in a session: 16 past the chat's measure on each side, inside the foot's 14 a side, nothing round it.
  assert.equal(value(one(css, ".lc-compose"), "max-width"), "calc(var(--lc-measure) + 32px + 28px)", "the box isn't 32 wider than the chat column");
});

test("The box's rows sit inside its card over the field: 38 high, 14 in, parted by a rule 8 in from the sides, and a docked ask is the card's first part", () => {
  // Board One card (2026-12-14): no tab on the top edge any more; the rows are a part of the one card, with no inset, fill,
  // ring or corner of their own, and no holder round the card.
  const css = sheet("app.css");
  const tray = one(css, ".lc-tray");
  assert.equal(value(tray, "padding"), undefined, "the card holds its parts in from its edge again");
  assert.doesNotMatch(css, /calc\(var\(--lc-r-sheet\) \+ 4px\)/, "the holder's corner round the box is back");
  const head = one(css, ".lc-tray-head");
  for (const p of ["margin", "border-radius", "box-shadow", "background", "clip-path", "overflow"]) assert.equal(value(head, p), undefined, `the rows draw a ${p} of their own, as the old tab did`);
  // The rule: between two rows and between the rows and the field, 8 short of each side so it never runs under the corner.
  const rule = one(css, ".lc-tray-head > * + *");
  // Painted, not a border: a newer Chromium draws a 0.5px border a whole pixel wide (measured at 2x, 2026-12-14).
  assert.equal(value(rule, "border-top"), undefined, "the rule is a 0.5px border again, a pixel wide");
  assert.equal(value(rule, "background"), "linear-gradient(var(--lc-hair) 0 0) center top / calc(100% - 16px) 0.5px no-repeat", "the rule isn't 0.5px, or doesn't stop 8 in from the card's sides");
  assert.ok(css.includes(".lc-tray > :is(.lc-tray-head:not(:empty), .lc-queued) ~ :is(.lc-queued, .lc-card) {"), "the rows aren't parted from the field by the rule");
  const row = one(css, ".lc-trow");
  assert.equal(value(row, "min-height"), "38px");
  assert.equal(value(row, "padding"), "0 6px 0 14px");
  assert.equal(value(row, "font-size"), "13px");
  // A docked ask is the first part of the card: the box's own rows step aside and the whole card waits in the ask's amber.
  const composer = code("Composer.tsx");
  assert.match(composer, /<div className="lc-tray-head" data-ask=\{ask \? "" : undefined\}>/, "the rows don't know an ask is docked");
  assert.equal(value(one(css, ".lc-tray-head[data-ask]:not(.ld-dock *) > .lc-trow"), "display"), "none", "the box's rows stay while an ask is docked");
  assert.equal(blocks(css, ".lc-tray-head[data-ask]").length, 0, "the ask stands over the box on its own again");
  assert.match(value(one(css, ".lc-tray:has(> .lc-tray-head > .lc-dask)"), "--lc-tray-ring") ?? "", /var\(--l-warn\) 45%/, "the card doesn't wait in amber while an ask is docked");
  // Nothing here asks a model for a commit message. What is to commit has no row over the box any more (the owner,
  // 2026-12-05, engine/test/polish-b-session-card.test.ts).
  assert.doesNotMatch(composer, /git\.message/, "the box asks a model for the commit message");
});

test("The box's chips are 28 high and its + and Send round and 32, no chip of the box ends in a chevron, and there is no microphone", () => {
  const css = sheet("app.css");
  assert.equal(value(one(css, ".lc-card-row"), "min-height"), "32px");
  assert.equal(value(blocks(css, ".lc-seg-b")[0], "height"), "28px", "the who and access chips aren't 28 high");
  for (const sel of [".lc-card-row .lc-plus-b", ".lc-card-row > .lc-send"]) {
    const b = blocks(css, sel).join("");
    assert.deepEqual([value(b, "width"), value(b, "height"), value(b, "border-radius")], ["32px", "32px", "50%"], `${sel} isn't a round 32`);
  }
  const composer = code("Composer.tsx");
  // The chips say what they hold and stop there (2026-12-14): the who chip, the access chip, and Liner Design's own (where a
  // design lives, its lean, its skills, a picture's maker and size).
  assert.doesNotMatch(composer, /lc-chip-cv/, "a chip of the box draws a chevron again");
  assert.doesNotMatch(css, /\.lc-chip-cv/, "the chevron's rule is still in the sheet");
  for (const file of ["design/DesignHome.tsx", "design/Skills.tsx", "design/Pictures.tsx"]) {
    for (const line of code(file).split("\n")) if (line.includes('triggerClass="lc-seg-b')) assert.doesNotMatch(line, /I\.chevD/, `a chip of the box in ${file} draws a chevron`);
  }
  assert.doesNotMatch(composer, /\bmic\b|[Dd]ictat/, "a microphone was added though the app has no dictation");
  // The + and Send stay, and Queue or Steer is no part of the row (2027-01-02: it is chosen after Enter); the usage ring went to the sidebar's foot (board Foot, 2026-12-11).
  for (const part of ['triggerClass="lc-plus-b"', "const sendButton = <SendButton"]) assert.ok(composer.includes(part), `the box lost ${part}`);
  assert.doesNotMatch(composer, /UsageRing/, "the box still draws the usage ring the sidebar's foot has");
});

test("The box's row runs as drawn: the +, the who chip, the access chip where no line stands under the box, then the gap, then the mic and Send", () => {
  const composer = code("Composer.tsx");
  const row = composer.slice(composer.indexOf('<div className="lc-card-row" ref={tray}>'), composer.indexOf("<input ref={clip}"));
  const order = ["{plus}", 'triggerClass="lc-seg-b lc-who"', "{!accessUnder && accessSaid && accessPick}", '{!homeRow && <span className="lc-grow" />}', "{talk.controls}", "{sendButton}"];
  let at = -1;
  for (const o of order) {
    const i = row.indexOf(o);
    assert.ok(i > at, `${o} is not where board Main puts it in the row`);
    at = i;
  }
  assert.match(row, /align=\{hang\} bare keep=/, "the picker doesn't hang from the side its chip stands on");
  // One Fusion mark everywhere: the icon set's is the chip's two strokes, the second in the accent.
  assert.match(read("icons.tsx"), /fusion: \(p: P\) => <S \{\.\.\.p\} w=\{2\}><path d="M3\.45 13\.05 7\.05 2\.95" \/><path d="M8\.95 13\.05 12\.55 2\.95" stroke="var\(--lc-act\)" \/><\/S>,/, "I.fusion is not the two-stroke mark");
});

test("Send is flat, 28 square at the row corner where a small box holds it: quiet on a wash until there is something to send, then the accent, and Stop is a white square on the same accent", () => {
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

test("A session's box has one grey line under it: where it runs and how full the context is as a small pill, and never who works, which the list on the session says", () => {
  const composer = code("Composer.tsx");
  const under = composer.slice(composer.indexOf("const under = "), composer.indexOf("const ready = Boolean(text"));
  assert.match(under, /variant === "session" && thread && !canvas && !aside/, "the line shows in the side chat or Liner Design's dock, or on Home");
  // Three parts since the redesign (2026-12-22): the computer, the project, the branch.
  // A session that went on on a server of the person's runs there now (trips.ts).
  assert.match(under, /\{thread\.lives\?\.name \?\? server \?\? os\.Here\}[\s\S]*\{project\.name\}[\s\S]*\{branch\}/, "the line doesn't say where it runs");
  assert.match(composer, /const branch = thread\?\.worktree\?\.branch \?\? \(project\.git \? project\.branch : undefined\);/, "the branch isn't the copy's own, or the project's");
  // The team is in the list on the session, and work is grey with no dot of its own (the owner, 2026-12-26).
  assert.doesNotMatch(under, /agentsAtWork|I\.agents|\} working|lc-under-dot/, "the line counts the agents at work again");
  assert.match(under, /<ContextPill /, "the line doesn't say how full the context is");
  // The plan's ring is at the sidebar's foot since board Foot (2026-12-11), not on the line or in the row.
  assert.doesNotMatch(composer, /UsageRing/, "the plan's usage ring is still drawn in the box");
  assert.match(composer, /<\/div>\s*\{under\}\s*<\/div>\s*\);\s*\}/, "the line isn't under the tray");
  const css = sheet("app.css");
  // 14 since the page's words grew (the owner, 2026-12-28), and the pill thinner beside them.
  assert.equal(value(one(css, ".lc-under"), "font-size"), "var(--lc-t-read)");
  assert.equal(value(one(css, ".lc-under"), "color"), "var(--l-ink-3)");
  const page = sheet("session-page.css");
  assert.equal(value(one(page, ".lc-ctxp"), "width"), "34px");
  assert.equal(value(one(page, ".lc-ctxp::before"), "width"), "var(--lc-v, 0%)", "the pill isn't as full as the context");
});

test("The access menu shows each level as its bare icon, its name and one grey line, its number key, a tick on the chosen one, and nothing under the levels", () => {
  // A level is a menu row like every other (ui.tsx Row) since every pop-up took one shape (2026-12-25): its icon, its name over one kept line, its number, its tick.
  const composer = code("Composer.tsx");
  const from = composer.indexOf("export function PermissionRows(");
  const rows = composer.slice(from, composer.indexOf("\n}\n", from));
  assert.match(rows, /<Row key=\{l\.id\} title=\{l\.label\} icon=\{<Icon size=\{16\} \/>\} note=\{noteOf\(l\)\} tip=\{tipOf\(l\)\} keepNote end=\{key\} on=\{value === l\.id\}/, "a level isn't a row with its icon, its line, its key and its tick");
  assert.match(rows, /\{levels\.map\(\(l, i\) => row\(l, levels\.length > 1 \? String\(i \+ 1\) : undefined\)\)\}/, "a level doesn't show its key");
  // The levels are all there is in it (the owner, 2026-12-25): the keys stand on the rows, so no foot line counts them, and what the session no longer
  // asks about is in the session's own menus (Allowed.tsx; allowed-here.test.ts).
  assert.doesNotMatch(rows, /MenuFoot|<Sep /, "something stands under the levels again");
  assert.equal(rows.match(/<Row /g)?.length, 1, "a row that is no level is in the menu");
  assert.doesNotMatch(composer, /no longer asks about/, "the menu lists what the session no longer asks about again");
  // The number keys still pick a level.
  assert.match(rows, /const l = levels\[Number\(e\.key\) - 1\];/, "the number keys no longer pick a level");
  assert.doesNotMatch(sheet("app.css"), /\.lc-perm-(tile|r|i|k|tick)\b/, "the levels have a look of their own again");
});

test("Search and commands is the menu's fill at the box's corner with no blur, a 44px field over a rule 8 in, rows 38 high at a menu row's corner, and a grey foot line", () => {
  const css = sheet("models.css");
  const panel = one(css, ".l-root .l-cmd__panel");
  // One card (2026-12-14): ⌘K is as wide as the message box, so it takes the box's 20.
  assert.equal(value(panel, "border-radius"), "var(--lc-r-box)");
  assert.equal(value(panel, "background"), "var(--lc-float)");
  assert.equal(value(panel, "backdrop-filter"), "none", "the palette blurs what is behind it");
  assert.equal(value(one(css, ".l-root .l-cmd::backdrop"), "backdrop-filter"), "none", "the page behind the palette is blurred");
  assert.doesNotMatch(css, /@keyframes lc-cmd-in \{[^}]*filter/, "the palette blurs on its way in");
  const field = one(css, ".l-root .l-cmd__field");
  assert.equal(value(field, "height"), "44px");
  // Its search line is its head row: the rule under it is painted 8 in from the card's sides, never under the corner.
  assert.match(value(field, "background") ?? "", /var\(--lc-hair\) 50%\) center bottom \/ calc\(100% - 16px\) 1px no-repeat/);
  const item = one(css, ".l-root .l-cmd__item");
  assert.equal(value(item, "min-height"), "38px");
  // A row in ⌘K is 4 in from the card's edge, so its corner is a menu row's 12, as the plate that lights it is.
  assert.equal(value(item, "border-radius"), "var(--lc-r-menu-row)");
  assert.equal(value(one(css, ".l-root .l-cmd__hl"), "border-radius"), "var(--lc-r-menu-row)");
  assert.equal(value(one(css, ".l-root .l-cmd__heading"), "color"), "var(--l-ink-3)");
  assert.match(value(one(css, ".l-root .l-cmd__foot"), "background") ?? "", /var\(--lc-hair\) 0 0\) center top \/ calc\(100% - 16px\) 0.5px no-repeat/);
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
  // Since "One card" (2026-12-14) the dock's shape is every box's (app.css): the dock keeps only what floats.
  const design = sheet("design/design-face.css");
  assert.equal(blocks(design, ".ld-dock .lc-tray-head").length, 0, "the dock undoes a tab of its own again: the rows are every box's now");
  const card = one(design, ".ld-dock .lc-tray");
  assert.equal(value(card, "padding"), undefined, "the dock holds the box 4 in from its edge again, a card in a card");
  assert.equal(value(card, "background"), "var(--lc-well)");
  assert.equal(value(card, "box-shadow"), "var(--lc-tray-ring, 0 0 #0000), var(--lc-float-shadow)", "the dock loses its float shadow, or a waiting ask's edge over it");
});

test("The line under the box says where it runs in the platform's own word, never a hard-coded Mac", () => {
  const composer = code("Composer.tsx");
  const under = composer.slice(composer.indexOf("const under = "), composer.indexOf("const ready = Boolean(text"));
  assert.doesNotMatch(under, /This Mac|this Mac/, "the line says Mac on every platform");
  // On a server the window looks at, that server's name: the session runs there, not here.
  assert.match(under, /\{thread\.lives\?\.name \?\? server \?\? os\.Here\}/);
  assert.match(under, /`In the project's own folder on \$\{server \?\? os\.here\}`/);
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

test("The picker's Find row holds no tool row, plan or signed-in dot: the plan is in the usage pop-up (board SModelPick)", () => {
  const css = sheet("models.css");
  for (const old of [".lc-pk-head", ".lc-pk-plan", ".lc-pk-on"]) assert.equal(blocks(css, old).length, 0, `${old} is left in the sheet`);
  const picker = code("Models.tsx");
  assert.doesNotMatch(picker, /lc-pk-head|lc-pk-count|lc-pk-plan|lc-pk-on"/, "the tool's row, its count, its plan or its dot is still drawn");
  const p = picker.slice(picker.indexOf("export function ModelPicker("), picker.indexOf("export type PickChoice"));
  // What it asks of the engine is to keep a choice of its own (a source, that Fast's cost was said), never the plan.
  assert.doesNotMatch(p, /rpc\("(?!settings\.save")|s\.limits/, "the picker reads the plan");
});


test("A pop-up never scrolls sideways: its one column is no wider than it, and its find line stands in as its rows do", () => {
  const css = sheet("app.css");
  // An auto column grew to a row's unwrapped words (a picture maker's "via Codex · your ChatGPT plan"), and the panel scrolled.
  assert.equal(value(one(css, ".l-pop.lc-pop-panel"), "grid-template-columns"), "minmax(0, 1fr)");
  assert.equal(value(one(css, ".l-pop.lc-pop-panel"), "padding"), "5px");
  // The find line is the rows' height and starts where their words do, with no margin that could stick out past the panel.
  const find = one(css, ".lc-pop-find");
  assert.equal(value(find, "height"), "32px");
  assert.equal(value(find, "padding"), "0 9px");
  assert.equal(value(find, "margin"), undefined, "the find line sticks out past the panel");
});
