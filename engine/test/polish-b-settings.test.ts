/*
  Board 5, "Settings and dialogs" (Phase B of the 2026-12-04 polish build): one dialog for every pop-up, one control height
  in a Settings row and one field, picked as ink, one tag with New once per feature, one home per setting, two ways to ask
  before a delete, and the smaller things the board lists (where you are in the places, logos in one ink, one tooltip,
  empty cards, one button per job, the type scale). The confirms' words are run; the looks are read from the stylesheets
  and the source as written, in the style of line-and-dot.test.ts. Run with `node --test engine/test/polish-b-settings.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { deleteAsk, removeAsk, removeLabel } from "../../ui/src/app/settings/asks.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
/** A selector list split at its own commas, not those inside :is(), :where() or :has(). */
const selectors = (list: string) => {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === "(") depth++;
    else if (list[i] === ")") depth--;
    else if (list[i] === "," && depth === 0) (out.push(list.slice(from, i)), (from = i + 1));
  }
  return [...out, list.slice(from)].map((s) => s.trim().replace(/\s+/g, " "));
};
// Every block whose selector list holds this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => selectors(m[1]).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim().replace(/\s+/g, " ");
// The value that draws: the last block's that sets it.
const one = (css: string, selector: string, property: string) => blocks(css, selector).map((b) => value(b, property)).filter((v) => v !== undefined).at(-1);
/** The text from `from` up to `to` (or the end). */
const span = (text: string, from: string, to?: string) => {
  const i = text.indexOf(from);
  assert.ok(i >= 0, `no ${from}`);
  const j = to ? text.indexOf(to, i + from.length) : -1;
  return text.slice(i, j < 0 ? undefined : j);
};
const FIELD_RING = "inset 0 0 0 1px color-mix(in oklab, var(--l-accent) 70%, transparent), 0 0 0 3px var(--l-accent-soft)";

/* ---------- 1. One dialog ---------- */

test("Every pop-up in the app is the one dialog, and none is still Liner's own with its 28 frame and its own title sizes", () => {
  for (const file of ["CarryOn.tsx", "Modes.tsx", "AddonsPage.tsx", "AppModel.tsx", "Timeline.tsx"]) {
    const code = src(file);
    assert.doesNotMatch(code, /from "@liner\/components\/dialog\/dialog"/, `${file} still draws Liner's dialog`);
    assert.match(code, /import \{[^}]*\bDialog\b[^}]*\} from "\.\/system";/, `${file} doesn't use the one dialog`);
  }
  // The two that drew their own sheet: New agent and Add an app.
  assert.match(src("AgentDialog.tsx"), /<Dialog\s+open=\{open\}\s+onClose=\{onClose\}\s+locked=\{busy\}\s+width=\{1000\}/);
  assert.doesNotMatch(src("AgentDialog.tsx"), /className="lc-sheet lc-ad"/);
  assert.match(src("settings/LinerMcp.tsx"), /<Dialog onClose=\{closed\} width=\{620\} className="lc-mcp-add" title="Add an app"/);
  assert.doesNotMatch(src("settings/LinerMcp.tsx"), /className="lc-sheet lc-mcp-add"/);
  // Connect a service is drawn by its form, so its Add it sits in the dialog's foot.
  assert.match(src("AddonsPage.tsx"), /<AddByHand onDone=\{\(\) => setAdding\(null\)\} \/>/);
  assert.match(src("settings/Addons.tsx").slice(src("settings/Addons.tsx").indexOf("export function AddByHand(")), /return \(\s*<Dialog[\s\S]*?title="Connect a service"[\s\S]*?primary=\{\{ label: busy \? "Adding" : "Add it"/);
});

test("Import sessions starts at its title like every dialog: no picture over it, and Bring in is the foot's primary, never a full-width bar", () => {
  const dlg = span(src("CarryOn.tsx"), "function ImportDialog(", "\n}\n");
  assert.doesNotMatch(dlg, /icon=\{<ImportPair/, "the tools' picture still leads the dialog");
  assert.doesNotMatch(dlg, /lc-imp-go|data-kind="ink"/, "Bring in is still a full-width ink bar");
  assert.match(dlg, /summary=\{on\.length \? `\$\{on\.length\} selected`/, "the foot doesn't say how many are ticked");
  assert.match(dlg, /primary=\{\{ label: busy \? "Bringing in…" : on\.length \? `Bring in \$\{plural\(on\.length, "session"\)\}` : "Bring in", disabled: !on\.length \|\| busy/);
  // While sessions are on their way in, the dialog can't be left half done.
  assert.match(dlg, /locked=\{busy\}/);
  assert.match(src("system.tsx"), /const leave = \(\) => !locked && \(\(ours\.current = true\), closeSheet\(ref\.current, onClose\)\);/);
  // The tools are the shared chip, with their count in it.
  assert.match(dlg, /<Chip key=\{id \|\| "all"\} icon=\{icon\} count=\{n\} on=\{tool === id\}/);
  const css = sheet("app.css");
  assert.equal(blocks(css, ".lc-imp-dlg .l-dialog__icon").length + blocks(css, ".lc-imp-dlg .lc-imp-go").length, 0, "the old centred picture or the wide button is still styled");
});

test("A dialog shown from inside Settings keeps its 16 title: the groups' heading rule reaches only a group's own header", () => {
  for (const file of ["settings.css", "app.css"]) {
    const css = sheet(file);
    assert.equal(blocks(css, ".lc-st-paper .lc-st-group h2").length + blocks(css, ".lc-st-group h2").length, 0, `${file} still sizes every h2 in a group, the mode guide's title too`);
  }
  assert.equal(one(sheet("settings.css"), ".lc-st-paper .lc-st-group > header :is(h2, h3)", "font-size"), "var(--lc-t-title)");
  // The mode guide's title is the dialog's (16), and nothing in it outranks it: its headings 14, its words 13.
  assert.equal(one(sheet("system.css"), ".lc-dlg-t", "font-size"), "var(--lc-t-title)");
  const modes = sheet("modes.css");
  assert.equal(one(modes, ".lc-mode-guide-body h3", "font-size"), "var(--lc-t-read)");
  assert.equal(one(modes, ".lc-mode-guide-body p", "font-size"), "var(--lc-t-ui)");
  assert.match(src("Modes.tsx"), /<Chip role="tab" aria-selected=\{tab === "details"\} on=\{tab === "details"\}/, "the guide's tabs are still raised buttons of their own");
});

/* ---------- 2. One height, one field ---------- */

test("Anything with words in a Settings row is 30 high, a boxed choice and a small button alike, and a form's fields are in the one field's look with its ring only while typed in", () => {
  const app = sheet("app.css");
  const settings = sheet("settings.css");
  assert.equal(one(app, ".lc-input", "height"), "28px", "the shared field is still 30");
  assert.equal(one(app, ".lc-input[data-size=\"lg\"]", "height"), "32px");
  assert.equal(one(app, ".lc-dlg-body .lc-input", "height"), "32px", "a field in a dialog isn't a form's 32");
  assert.equal(one(sheet("surfaces.css"), ".lc-st-form .lc-input", "height"), "32px", "a form's field is still 34");
  for (const sel of [".lc-st-c .lc-btn[data-size=\"sm\"]", ".lc-st-paper .lc-btn.lc-st-btn", ".lc-st-paper :is(.lc-st-modelpick, .lc-st-c) .lc-mpop", ".lc-st-amount .lc-input"]) assert.equal(one(settings, sel, "height"), "30px", `${sel} is another height`);
  assert.equal(one(app, ".lc-sel:not([data-plain])", "height"), "30px", "a boxed choice is another height");
  // One field: the wash, a 0.5px line, the field corner; the ring only on :focus or :focus-within.
  for (const sel of [".lc-st-input", ".lc-ad-in"]) {
    assert.equal(one(app, sel, "background"), "var(--l-wash)", `${sel} isn't on the wash`);
    assert.equal(one(app, sel, "box-shadow"), "inset 0 0 0 0.5px var(--lc-line2)", `${sel} rests with a ring that isn't the field's line`);
    assert.equal(one(app, sel, "border-radius"), "var(--lc-r-field)", `${sel} isn't at the field corner`);
  }
  for (const sel of [".lc-st-input:focus-within", ".lc-input:focus"]) assert.equal(one(app, sel, "box-shadow"), FIELD_RING, `${sel} isn't the field's ring`);
  assert.equal(one(app, ".lc-st-input", "height"), "28px");
  // Setup's key field rests as a field too, instead of always wearing the ring.
  const setup = sheet("setup.css");
  assert.equal(one(setup, ".lc-wel-keyf", "box-shadow"), "inset 0 0 0 0.5px var(--lc-line2)", "Setup's key field always wears the focus ring");
  assert.equal(one(setup, ".lc-wel-keyf:focus-within", "box-shadow"), FIELD_RING);
});

test("Text contrast and the backdrop's sliders are one thick bar filled in ink up to its knob, with the value beside it, and each is named for its row", () => {
  const css = sheet("settings/appearance.css");
  assert.equal(one(css, ".lc-st-range", "height"), "20px");
  assert.equal(one(css, ".lc-st-range", "width"), "220px");
  assert.equal(one(css, ".lc-st-range::-webkit-slider-thumb", "width"), "20px");
  assert.equal(one(css, ".lc-st-rangev", "font-variant-numeric"), "tabular-nums");
  const settings = src("settings/Appearance.tsx");
  assert.match(settings, /<input type="range" className="lc-st-range" [^\n]*aria-label=\{typeof row\.title === "string" \? row\.title : undefined\} aria-valuetext=/);
  for (const label of ["Text contrast", "Blur", "Shows through"]) assert.match(settings, new RegExp(`<SliderRow (?:key="[\\w-]+" )?title="${label}"`));
});

/* ---------- 3. Picked is ink ---------- */

test("A pick is ink everywhere in Settings and its dialogs: picture cards, background tiles, role chips, an app's kind and level, a model's tick", () => {
  const app = sheet("app.css");
  assert.equal(one(app, ".lc-st-mode[data-on]", "box-shadow"), "inset 0 0 0 1px var(--l-ink-3)", "a picked picture card is still ringed in the accent");
  assert.equal(one(app, ".lc-st-tick", "background"), "var(--l-ink)", "the picked card's tick is still the accent");
  assert.match(one(app, ".lc-bgs-t[data-on]::after", "box-shadow") ?? "", /^inset 0 0 0 2px var\(--l-ink\)/, "a picked background is still ringed in the accent");
  assert.doesNotMatch(blocks(app, ".lc-spec[data-on]").join(""), /accent/, "New agent's role chip still picks in the accent");
  assert.match(src("AgentDialog.tsx"), /className="lc-spec lc-choice l-focus"/);
  const mcp = sheet("settings/liner-mcp.css");
  assert.doesNotMatch(blocks(mcp, ".lc-mcp-kind[data-on]").join(""), /accent/, "an app's kind still picks in the accent");
  assert.equal(one(mcp, ".lc-mcp-level[data-on] .lc-mcp-radio", "box-shadow"), "inset 0 0 0 4px var(--l-ink)");
  assert.match(src("settings/LinerMcp.tsx"), /className="lc-mcp-kind lc-choice l-focus"/);
  // A service's models are ticked in the app's one tick box, which fills with ink.
  assert.match(src("settings/ModelScan.tsx"), /<span className="lc-pane-check" aria-checked=\{on\} aria-hidden>/);
  assert.equal(one(sheet("pane.css"), ".lc-pane-check[aria-checked=\"true\"]", "background"), "var(--l-ink)");
  assert.equal(one(sheet("setup.css"), ".lc-wel-pill[data-on]", "background"), "var(--l-wash-2)");
  // The red stays for the switch and the one main button: no inverted ink button and no outline left in these screens.
  for (const file of ["Settings.tsx", "settings/General.tsx", "settings/Appearance.tsx", "settings/Agents.tsx", "settings/Permissions.tsx", "settings/Addons.tsx", "settings/Worktrees.tsx", "settings/About.tsx", "settings/AppUpdates.tsx", "settings/Keyboard.tsx", "settings/AgentTools.tsx", "settings/SourceControl.tsx", "settings/LinerMcp.tsx", "Projects.tsx", "Setup.tsx", "AgentDialog.tsx", "CarryOn.tsx", "AppModel.tsx", "Modes.tsx"]) {
    assert.doesNotMatch(src(file), /data-kind="(?:ink|primary|outline)"|"data-kind": "(?:ink|primary)"/, `${file} still has an inverted ink or outline button`);
  }
  assert.match(src("Setup.tsx"), /className="lc-btn" data-kind="accent" data-size="lg" disabled=\{busy\} [^\n]*onClick=\{next\}>\s*\{words\}/, "the way on is not Setup's one main button");
});

/* ---------- 4. One tag ---------- */

test("Settings' tags are the app's one tag, New shows once per feature, and the default mode says Default in a muted tag", () => {
  assert.match(src("settings/parts.tsx"), /export \{ Tag \} from "\.\.\/ui";/, "Settings still draws a tag of its own");
  assert.equal(sheet("settings.css").match(/\.lc-st-tag/g)?.length ?? 0, 0, "the old tag's rules are still written");
  // New is in the list for what just arrived (Vault, Bots), and nowhere else in Settings.
  assert.deepEqual(
    (src("settings/places.ts").match(/id: "(\w+)"[^}]*tag: "new"/g) ?? []).map((m) => m.match(/id: "(\w+)"/)![1]),
    ["vault", "bots"],
  );
  assert.doesNotMatch(src("settings/Appearance.tsx"), /<New \/>|tone="new"/, "Appearance says New of something a year old");
  assert.doesNotMatch(src("settings/LinerMcp.tsx"), /tone="new"/, "an app's row still says New");
  assert.doesNotMatch(src("settings/SourceControl.tsx"), /tone="new"/, "Linear or Scan new pull requests still says New");
  assert.doesNotMatch(src("AgentDialog.tsx"), /lc-ad-new/, "a field in New agent still says New");
  assert.match(src("Modes.tsx"), /\{isDefault \? <span className="lc-st-fact">Default<\/span> : <SmallButton [^\n]*>Make default<\/SmallButton>\}/, "the default mode says so in grey, where the others have their button");
});

/* ---------- 5. One home per setting ---------- */

test("General has the pick of what new sessions start with, where they work and what they may do, each the same setting the page that explains it changes", () => {
  const general = src("settings/General.tsx");
  assert.match(general, /<StartPick value=\{start\.value \?\? \(real\?\.sidekick \? "pair" : "best"\)\} onPick=\{\(v\) => start\.set\(v\)\} \/>/);
  assert.match(general, /const start = useSetting\("start", /);
  assert.match(general, /<SettingChoice title="Works in" [^\n]*keys="worktrees" /);
  assert.match(general, /title="Permissions" [^\n]*keys="defaultAccess" /);
  // One setting, so two controls can never disagree: neither page keeps it anywhere but the engine.
  assert.match(src("settings/Permissions.tsx"), /useSetting\("defaultAccess", \(s\) => s\.defaultAccess\)/);
  assert.doesNotMatch(general, /useState/);
});

/* ---------- 6. Confirming ---------- */

test("A project's Remove and a session's Delete ask in the small dialog, naming what goes, and say what stays", () => {
  assert.deepEqual(removeAsk("Tide", 18), { title: "Remove “Tide”?", description: "Its 18 sessions are deleted here, with their history and the worktrees Liner made. Its folder stays." });
  assert.deepEqual(removeAsk("Tide", 1), { title: "Remove “Tide”?", description: "Its 1 session is deleted here, with their history and the worktrees Liner made. Its folder stays." });
  assert.deepEqual(removeAsk("Tide", 0), { title: "Remove “Tide”?", description: "It has no sessions here. Its folder stays." });
  assert.equal(removeLabel(true, 18), "Delete 18 sessions and remove", "the dialog's button doesn't name what it deletes");
  assert.deepEqual(deleteAsk({ title: "Fix the tide time after midnight" }), { title: "Delete “Fix the tide time after midnight”?", description: "Its timeline goes for good; your files stay." });
  assert.equal(deleteAsk({ title: "", worktree: { path: "/w" } }).title, "Delete “New session”?");
  assert.match(deleteAsk({ title: "x", worktree: { path: "/w" } }).description, /Its worktree is kept if it has changes\./);
  // One look wherever Delete starts: the command menu and Archive both open DeleteSession, the ConfirmDialog with Archive instead.
  const del = src("DeleteSession.tsx");
  assert.match(del, /<ConfirmDialog/);
  assert.match(del, /label: "Archive instead"/);
  assert.match(del, /thread\.archived\s*\?\s*undefined/, "an archived session is offered Archive instead");
  assert.match(src("App.tsx"), /\{deleting && <DeleteSession thread=\{deleting\}/);
  assert.match(src("settings/Archive.tsx"), /\{deleting && <DeleteSession thread=\{deleting\}/);
  // A project's Remove is on its own page since Settings › Projects became a list of pages (settings/Projects.tsx).
  assert.match(span(src("settings/Projects.tsx"), "function ProjectPage(", "function worktreeRules("), /<ConfirmDialog\s+\{\.\.\.removeAsk\(/);
});

test("What you can get back asks with two presses in place, a key and an agent, and a clean-up asks in the small dialog", () => {
  const sc = src("settings/SourceControl.tsx");
  assert.doesNotMatch(sc, /SureButton/);
  assert.equal(sc.match(/<TwoPress size="sm" sure="Remove the key\?"/g)?.length, 1, "Bitbucket's and Linear's keys are one page (KeyedPage)");
  assert.match(src("AgentDialog.tsx"), /<TwoPress size="lg" sure=\{`Remove \$\{agent\.name\}\?`\}/);
  // The worktrees a clean-up takes are asked about in the small dialog, which says how many and what stays.
  assert.match(src("settings/Maintenance.tsx"), /\{asking && room && <ConfirmDialog \{\.\.\.freeAsk\(room\)\}/);
});

/* ---------- 7. The smaller things ---------- */

// The open place is told by its plate and its icon's ink, not by a heavier name.
test("The place you're on is on a plate at the others' weight, the group you're at is quieter than it in the bar, and a page's own title is the scale's 20", () => {
  const css = sheet("settings.css");
  assert.equal(one(css, ".lc-st-place[aria-current]", "font-weight"), undefined);
  assert.match(one(css, ".lc-st-place[aria-current]", "background") ?? "", /--lc-pill-current-on-ground/);
  assert.match(one(css, ".lc-st-place:not([aria-current]):hover", "background") ?? "", /--lc-pill-hover-on-ground/, "a hovered place still looks like the open one");
  assert.equal(one(css, ".lc-st-place[aria-current] .lc-st-place-i", "color"), "var(--l-ink)");
  assert.equal(one(css, ".lc-st-crumbs > :is(h1, span)", "color"), "var(--l-ink)");
  assert.equal(one(css, ".lc-st-crumb.lc-st-atb", "color"), "var(--l-ink-2)");
  assert.equal(one(css, ".lc-st-head h1", "font-size"), "var(--lc-t-page)", "the page title is off the scale");
});

test("Settings' type sits on the scale: no 11.5, 12.5, 13.5 or 14.5, and a picture's cards read as rows do", () => {
  for (const file of ["settings.css", "agentic.css", "settings/liner-mcp.css", "settings/agent-tools.css", "modes.css"]) assert.doesNotMatch(sheet(file), /font-size: 1[1-4]\.5px/, `${file} still has a size off the scale`);
  // The cards of Fusion's three and of the ways to add a computer: the name as a row's, the line under it as a row's line.
  assert.equal(one(sheet("settings/pictures.css"), ".lc-node > b", "font-size"), "var(--lc-t-read)");
  assert.equal(one(sheet("settings/pictures.css"), ".lc-node > small", "font-size"), "var(--lc-t-ui)");
});

test("Source control's logos are drawn in one ink, with no dot on them", () => {
  assert.match(src("settings/parts.tsx"), /data-mono=\{mono \|\| undefined\}/);
  assert.match(src("settings/SourceControl.tsx"), /<HostTile mono label=/);
  const css = sheet("settings.css");
  assert.equal(one(css, ".lc-st-tile[data-mono] > svg :is(path, circle, rect, polygon, ellipse)[fill]:not([fill=\"none\"])", "fill"), "currentColor");
  assert.equal(one(css, ".lc-st-tile[data-mono] > svg :is(path, circle, rect, polygon, ellipse)[stroke]:not([stroke=\"none\"])", "stroke"), "currentColor");
  // How a host stands is said in its line: no dot on its logo.
  assert.equal(blocks(css, ".lc-st-dot").length, 0);
});

test("There is one tooltip look, and a button whose words already show drops its system tooltip", () => {
  const app = sheet("app.css");
  // Ink with the paper's words in both looks (board PopCards, 2026-12-25), so a tip is never taken for a menu; it needs no shadow to stand off the page.
  assert.equal(one(app, ".lc-tip", "background"), "var(--l-ink)");
  assert.equal(one(app, ".lc-tip", "color"), "var(--lc-paper)");
  assert.equal(one(app, ".l-tip.l-glass", "background"), one(app, ".lc-tip", "background"), "Liner's tooltip has a look of its own");
  assert.equal(one(app, ".l-tip.l-glass", "color"), one(app, ".lc-tip", "color"));
  assert.equal(one(app, ".l-tip.l-glass", "border-radius"), "var(--lc-r-row)");
  assert.equal(one(app, ".l-tip.l-glass", "box-shadow"), "none");
  assert.equal(one(app, ".l-tip.l-glass", "font-size"), one(app, ".lc-tip", "font-size"));
  assert.match(src("Tips.tsx"), /if \(title !== null && !iconOnly\(b\) && sameWords\(splitTip\(title\)\.words, b\.textContent \?\? ""\)\) return void b\.removeAttribute\("title"\), null;/);
});

test("An empty Settings card is the app's one empty state, read as a row with its action at the right", () => {
  // A list that ends in a row that adds to it (a tool, a project, a service, an app) says enough by that row; panels, which only an agent makes, say so.
  for (const [file, add] of [["settings/AgentTools.tsx", "Model from an API key"], ["settings/Projects.tsx", "Add a project"], ["settings/Addons.tsx", "Connect a service"], ["settings/LinerMcp.tsx", "Add an app"]]) assert.ok(src(file).includes(`title="${add}"`), `${file} has no row that adds one`);
  assert.match(src("settings/Addons.tsx"), /<FactRow title="No panels yet" note="Ask an agent to make you one\." \/>/);
  assert.match(src("settings/Archive.tsx"), /<Empty icon=\{<I\.box size=\{16\} \/>\} title="Nothing archived"/);
  const css = sheet("settings.css");
  assert.equal(one(css, ".lc-st-paper .lc-st-card > .lc-empty", "grid-template-columns"), "minmax(0, 1fr) auto");
  assert.equal(one(css, ".lc-st-paper .lc-st-card > .lc-empty > .lc-empty-b", "grid-column"), "2");
});

test("Agent tools and Setup have one button per job: a wash 28 button for a row's action, and no pill buttons", () => {
  const at = src("settings/AgentTools.tsx");
  // Every button in a row is Settings' own small one (parts.tsx SmallButton), one a tool: Sign in, Install or none.
  assert.doesNotMatch(at, /className="lc-btn"/, "a row still has a button of another kind");
  assert.match(at, /<SmallButton label=\{`Install \$\{label\}, in the Terminal`\} onClick=\{\(\) => bridge\.runInTerminal\(install\)\}>\s*Install/);
  const setup = sheet("setup.css");
  assert.equal(one(setup, ".lc-wel-tb", "height"), "28px", "Setup's row action is still 24");
  assert.equal(one(setup, ".lc-wel-tb", "background"), "var(--l-wash-2)");
  assert.equal(one(setup, ".lc-wel-pill", "border-radius"), "var(--lc-r-row)", "Setup still has pill buttons");
  assert.equal(one(setup, ".lc-wel-extras input", "background"), "var(--l-wash)", "the clone field isn't the one field");
});
