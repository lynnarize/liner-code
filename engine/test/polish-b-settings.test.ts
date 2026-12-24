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
  assert.match(src("AddonsPage.tsx"), /<AddByHand dialog onDone=\{\(\) => setAdding\(null\)\} \/>/);
  assert.match(src("settings/Addons.tsx").slice(src("settings/Addons.tsx").indexOf("export function AddByHand(")), /if \(dialog\)\s*return \(\s*<Dialog[\s\S]*?title="Connect a service"[\s\S]*?primary=\{\{ label: busy \? "Adding" : "Add it"/);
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
  assert.equal(one(sheet("settings.css"), ".lc-st-paper .lc-st-group > header h2", "font-size"), "13px");
  // The mode guide's title is the dialog's (16), and nothing in it outranks it: its headings 14, its words 13.
  assert.equal(one(sheet("system.css"), ".lc-dlg-t", "font-size"), "var(--lc-t-title)");
  const modes = sheet("modes.css");
  assert.equal(one(modes, ".lc-mode-guide-body h3", "font-size"), "var(--lc-t-read)");
  assert.equal(one(modes, ".lc-mode-guide-body p", "font-size"), "var(--lc-t-ui)");
  assert.match(src("Modes.tsx"), /<Chip role="tab" aria-selected=\{tab === "details"\} on=\{tab === "details"\}/, "the guide's tabs are still raised buttons of their own");
});

/* ---------- 2. One height, one field ---------- */

test("Anything with words in a Settings row is 28 high and a form's fields are 32, all in the one field's look with its ring only while typed in", () => {
  const app = sheet("app.css");
  const settings = sheet("settings.css");
  assert.equal(one(app, ".lc-input", "height"), "28px", "the shared field is still 30");
  assert.equal(one(app, ".lc-input[data-size=\"lg\"]", "height"), "32px");
  assert.equal(one(app, ".lc-dlg-body .lc-input", "height"), "32px", "a field in a dialog isn't a form's 32");
  assert.equal(one(sheet("surfaces.css"), ".lc-st-form .lc-input", "height"), "32px", "a form's field is still 34");
  assert.equal(one(settings, ".lc-st-c .lc-btn[data-size=\"sm\"]", "height"), "28px", "a row's small button is still 24");
  assert.equal(one(settings, ".lc-st-paper .lc-mpop", "height"), "28px", "the model pick is still 30");
  assert.equal(one(settings, ".lc-st-paper .lc-kb-rec", "height"), "28px", "the key recorder is still 30");
  const select = ":is(.lc-st-c, .lc-st-form, .lc-mem-add, .lc-dlg) .l-select .l-in-box";
  assert.equal(one(app, select, "--i-h"), "28px");
  assert.equal(one(app, ".lc-dlg .l-select .l-in-box", "--i-h"), "32px");
  // One field: the wash, a 0.5px line, the field corner; the ring only on :focus or :focus-within.
  for (const sel of [".lc-st-input", ".lc-keyin-f", ".lc-ad-in", ".lc-ad-dd", select]) {
    assert.equal(one(app, sel, "background"), "var(--l-wash)", `${sel} isn't on the wash`);
    assert.equal(one(app, sel, "box-shadow"), "inset 0 0 0 0.5px var(--lc-line2)", `${sel} rests with a ring that isn't the field's line`);
    assert.equal(one(app, sel, "border-radius"), "var(--lc-r-field)", `${sel} isn't at the field corner`);
  }
  for (const sel of [".lc-st-input:focus-within", ".lc-keyin-f:focus-within", ".lc-input:focus"]) assert.equal(one(app, sel, "box-shadow"), FIELD_RING, `${sel} isn't the field's ring`);
  assert.equal(one(app, ".lc-st-input", "height"), "28px");
  // Setup's key field rests as a field too, instead of always wearing the ring.
  const setup = sheet("setup.css");
  assert.equal(one(setup, ".lc-wel-keyf", "box-shadow"), "inset 0 0 0 0.5px var(--lc-line2)", "Setup's key field always wears the focus ring");
  assert.equal(one(setup, ".lc-wel-keyf:focus-within", "box-shadow"), FIELD_RING);
});

test("Text contrast and the backdrop's sliders are a compact slider in a row: a 4 track, a 14 thumb and the value at its end, with no label repeated inside", () => {
  const css = sheet("settings.css");
  assert.equal(one(css, ".lc-st-c .l-slider__bar", "height"), "16px", "the slider is still a 42 box");
  assert.equal(one(css, ".lc-st-c .l-slider__bar", "background"), "none");
  assert.equal(one(css, ".lc-st-c .l-slider__bar::before", "height"), "4px");
  assert.equal(one(css, ".lc-st-c .l-slider__fill", "height"), "4px");
  assert.equal(one(css, ".lc-st-c .l-slider__fill", "background"), "var(--l-ink-3)");
  assert.equal(one(css, ".lc-st-c .l-slider__edge", "width"), "14px", "the slider has no thumb");
  assert.equal(one(css, ".lc-st-c .l-slider__edge", "opacity"), "1");
  assert.equal(one(css, ".lc-st-c .l-slider__label", "clip-path"), "inset(50%)", "the row's title is still repeated inside the bar");
  assert.equal(one(css, ".lc-st-c .l-slider__value", "font-variant-numeric"), "tabular-nums");
  // All three are in Settings rows, where the compact look reaches them.
  const settings = src("settings/Appearance.tsx");
  for (const label of ["Text contrast", "Blur", "Shows through"]) assert.match(settings, new RegExp(`<Slider label="${label}"`));
});

/* ---------- 3. Picked is ink ---------- */

test("A pick is ink everywhere in Settings and its dialogs: picture cards, background tiles, role chips, an app's kind and level, a model chip", () => {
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
  assert.equal(one(sheet("settings.css"), ".lc-btn.lc-st-pick[aria-pressed=\"true\"]", "background"), "var(--l-wash-2)");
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
  // New is on the nav for what just arrived (Vault, Bots, since the twelve places of 2026-12-22), on Home and on Ping, and nowhere else in Settings.
  assert.deepEqual(
    (src("settings/places.ts").match(/id: "(\w+)"[^}]*tag: "new"/g) ?? []).map((m) => m.match(/id: "(\w+)"/)![1]),
    ["vault", "bots"],
  );
  assert.match(src("settings/Appearance.tsx"), /<Group title="Home" tag=\{<New \/>\}>/);
  assert.match(src("settings/LinerMcp.tsx"), /Ping an app when a session needs you <Tag tone="new">New<\/Tag>/);
  assert.equal(src("settings/LinerMcp.tsx").match(/tone="new"/g)?.length, 1, "From the internet still says New");
  assert.doesNotMatch(src("settings/SourceControl.tsx"), /tone="new"/, "Linear or Scan new pull requests still says New");
  assert.doesNotMatch(src("AgentDialog.tsx"), /lc-ad-new/, "a field in New agent still says New");
  assert.match(src("Modes.tsx"), /<Tag tone=\{isDefault \? "muted" : "neutral"\}>\{isDefault \? "Default" : badge\}<\/Tag>/);
});

/* ---------- 5. One home per setting ---------- */

test("General shows what new sessions start with and where they work, with a › to the one page that changes each", () => {
  const general = src("settings/General.tsx");
  assert.doesNotMatch(general, /<StartPick|<Segmented[^>]*value=\{s\.worktrees/, "General still has its own control for a setting another page holds");
  assert.match(general, /aria-label=\{`New sessions start with \$\{starts\}\. Change it in Fusion and review`\} onClick=\{\(\) => go\("agents", "fusion"\)\}/);
  assert.match(general, /aria-label=\{`New sessions work in \$\{where\.toLowerCase\(\)\}\. Change it in Worktrees`\} onClick=\{\(\) => go\("projects", "worktrees"\)\}/);
  assert.match(general, /<Field title="New sessions start with" note="Who works on a new session, and whether a sidekick helps\.">/);
  assert.match(general, /const starts = !real \? "None ready" : real\.sidekick \? "Fusion" : shortName/);
  // Fusion keeps the pick and Worktrees the switch.
  assert.match(src("Agentic.tsx"), /<StartPick value=\{start\} onPick=\{\(v\) => save\(\{ start: v \}\)\} \/>/);
  assert.match(span(src("settings/Worktrees.tsx"), "function Git("), /<Field title="Start new sessions in a worktree" note="Each gets a branch and folder of its own\.">/);
  // The value reads in the second ink and its › in the third, as the board's link rows.
  assert.equal(one(sheet("app.css"), ".lc-st-link", "color"), "var(--l-ink-2)");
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

test("What you can get back asks with two presses in place: a key, an agent, a worktree's clean-up", () => {
  const sc = src("settings/SourceControl.tsx");
  assert.doesNotMatch(sc, /SureButton/);
  assert.equal(sc.match(/<TwoPress size="sm" sure="Remove the key\?"/g)?.length, 2);
  assert.match(src("AgentDialog.tsx"), /<TwoPress size="lg" sure=\{`Remove \$\{agent\.name\}\?`\}/);
  assert.match(span(src("settings/CleanWorktrees.tsx"), "function CleanWorktrees("), /confirmPress\(clean \? clean\.at : null/);
});

/* ---------- 7. The smaller things ---------- */

// The approved boards of 2026-12-22 keep one weight in the column: the open place is told by its plate and its ink, not by a heavier name.
test("Only the place you're on is in full ink on a plate, at the others' weight, and a page's title is the scale's 20", () => {
  const css = sheet("settings.css");
  assert.equal(one(css, ".lc-st-place", "font-weight"), "400", "every place is still 500");
  assert.equal(one(css, ".lc-st-place[aria-current]", "font-weight"), undefined);
  assert.equal(one(css, ".lc-st-place[aria-current]", "background"), "var(--l-wash-2)");
  assert.equal(one(css, ".lc-st-place[aria-current]", "color"), "var(--l-ink)");
  assert.equal(one(css, ".lc-st-place:not([aria-current]):hover", "color"), "var(--l-ink-2)", "a hovered place still darkens like the open one");
  assert.equal(one(css, ".lc-st-head h1", "font-size"), "var(--lc-t-page)", "the page title is off the scale");
});

test("Settings' type sits on the scale: no 11.5, 12.5, 13.5 or 14.5, the boxes' roles in sentence case, a mode card's name 13", () => {
  for (const file of ["settings.css", "agentic.css", "settings/liner-mcp.css", "settings/agent-tools.css", "modes.css"]) assert.doesNotMatch(sheet(file), /font-size: 1[1-4]\.5px/, `${file} still has a size off the scale`);
  assert.equal(blocks(sheet("agentic.css"), ".lc-ag .lc-st-box-k").length, 0, "Fusion's box roles are still in capitals");
  assert.equal(one(sheet("settings.css"), ".lc-st-box-k", "font-size"), "var(--lc-t-meta)");
  assert.equal(one(sheet("settings.css"), ".lc-st-box-h > b", "font-weight"), "500");
  assert.equal(one(sheet("modes.css"), ".lc-mode-card > header > b", "font-size"), "var(--lc-t-ui)");
});

test("Source control's logos are drawn in one ink, so the found dot is the only colour in the column", () => {
  assert.match(src("settings/parts.tsx"), /data-mono=\{mono \|\| undefined\}/);
  assert.match(src("settings/SourceControl.tsx"), /<HostTile mono on=/);
  const css = sheet("settings.css");
  assert.equal(one(css, ".lc-st-tile[data-mono] > svg :is(path, circle, rect, polygon, ellipse)[fill]:not([fill=\"none\"])", "fill"), "currentColor");
  assert.equal(one(css, ".lc-st-tile[data-mono] > svg :is(path, circle, rect, polygon, ellipse)[stroke]:not([stroke=\"none\"])", "stroke"), "currentColor");
  // The dot itself keeps its green.
  assert.equal(one(css, ".lc-st-dot[data-on]", "background"), "var(--l-ok)");
});

test("There is one tooltip look, and a button whose words already show drops its system tooltip", () => {
  const app = sheet("app.css");
  assert.equal(one(app, ".l-tip.l-glass", "background"), one(app, ".lc-tip", "background"), "Liner's tooltip is still an ink pill");
  assert.equal(one(app, ".l-tip.l-glass", "border-radius"), "var(--lc-r-row)");
  assert.equal(one(app, ".l-tip.l-glass", "box-shadow"), "var(--lc-float-shadow)");
  assert.equal(one(app, ".l-tip.l-glass", "font-size"), "12px");
  assert.match(src("Tips.tsx"), /if \(title !== null && !iconOnly\(b\) && sameWords\(splitTip\(title\)\.words, b\.textContent \?\? ""\)\) return void b\.removeAttribute\("title"\), null;/);
});

test("An empty Settings card is the app's one empty state, read as a row with its action at the right", () => {
  assert.match(src("settings/LinerMcp.tsx"), /<Empty align="left" title="No apps yet"/);
  assert.match(src("settings/AgentTools.tsx"), /<Empty align="left" title=\{`No agent tool on \$\{os\.here\} yet`\}/);
  const settings = src("settings/Addons.tsx");
  for (const title of ["No connections yet", "No panels yet"]) assert.match(settings, new RegExp(`<Empty align="left" title="${title}"`));
  assert.match(src("settings/Projects.tsx"), /<Empty align="left" title="No projects yet"/);
  assert.match(src("settings/Archive.tsx"), /<Empty icon=\{<I\.box size=\{16\} \/>\} title="Nothing archived"/);
  const css = sheet("settings.css");
  assert.equal(one(css, ".lc-st-paper .lc-st-card > .lc-empty", "grid-template-columns"), "minmax(0, 1fr) auto");
  assert.equal(one(css, ".lc-st-paper .lc-st-card > .lc-empty > .lc-empty-b", "grid-column"), "2");
});

test("Agent tools and Setup have one button per job: a wash 28 button for a row's action, and no pill buttons", () => {
  const at = src("settings/AgentTools.tsx");
  assert.doesNotMatch(at, /className="lc-btn" data-kind="ghost" data-size="sm" onClick=\{\(\) => setAdding\(/, "a row's Add is still a bare ghost");
  assert.match(at, /<Pop label="Install a tool" menu align="end" width=\{260\} triggerClass="lc-btn" triggerAttrs=\{\{ "data-kind": "plain", "data-size": "sm" \}\}/);
  const setup = sheet("setup.css");
  assert.equal(one(setup, ".lc-wel-tb", "height"), "28px", "Setup's row action is still 24");
  assert.equal(one(setup, ".lc-wel-tb", "background"), "var(--l-wash-2)");
  assert.equal(one(setup, ".lc-wel-pill", "border-radius"), "var(--lc-r-row)", "Setup still has pill buttons");
  assert.equal(one(setup, ".lc-wel-extras input", "background"), "var(--l-wash)", "the clone field isn't the one field");
});
