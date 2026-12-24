/*
  The 2026-12-04 polish of Settings, its dialogs and confirms (the audit's SETTINGS findings): what a destructive press
  says before it acts and what the engine then does, one list of the agent tools, and the looks the audit measured broken
  (a field cut short, fields that vanish in the light, a focus ring that never leaves, hairlines a 1x screen drops). The
  looks are read from the stylesheets and the source as written, in the style of line-and-dot.test.ts; the confirms'
  words and the tools' list are run, and Clean up's count is asked of the engine on a throwaway repository.
  Run with `node --test engine/test/polish-settings.test.ts`.
*/
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Thread } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { run } from "../src/exec.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { TOOLS as UPDATER_TOOLS } from "../src/updates.ts";
import { cleanLabel, REMOVE_NOTE, removedToast, removeLabel, sessionsGoing } from "../../ui/src/app/settings/asks.ts";
import { removeNote } from "../../ui/src/app/settings/upkeep.ts";
import { AGENT_TOOLS, ALL_TOOLS, andList, inToolOrder, orList, toolName, UPDATED_TOOLS } from "../../ui/src/app/settings/tools.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
/** A file's code without its block comments, so a comment's example words aren't read as what the code says. */
const code = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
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
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => selectors(m[1]).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim().replace(/\s+/g, " ");
const has = (css: string, selector: string, property: string, want: string) => blocks(css, selector).some((b) => value(b, property) === want);
/** A function's text, from its head to the next top-level function. */
const span = (code: string, head: string) => {
  const at = code.indexOf(head);
  assert.ok(at >= 0, `${head} is gone`);
  const next = code.slice(at + head.length).search(/\n(?:export )?function /);
  return code.slice(at, next < 0 ? undefined : at + head.length + next);
};

/* ---------- the engine, on a throwaway repository ---------- */

const who = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
const git = async (cwd: string, ...args: string[]) => {
  const r = await run("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, env: { ...process.env, ...who } });
  assert.equal(r.code, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
};
async function engine() {
  const dir = mkdtempSync(join(tmpdir(), "lc-ps-repo-"));
  await git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "a.txt"), "one\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  const home = mkdtempSync(join(tmpdir(), "lc-ps-home-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: dir, git: true, createdAt: Date.now() });
  // A bare PATH, so finding the agent tools doesn't start any.
  const env = { PATH: "/usr/bin:/bin", ...who };
  const runtime = new Runtime(store, env);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  const call = <T>(method: string, params: unknown) => api.call(method, params) as Promise<T>;
  return { dir, store, call };
}
const rootOf = (t: Thread) => t.worktree!.root ?? t.worktree!.path;

/* ---------- SETTINGS-01: Projects › Remove ---------- */

test("Removing a project says it deletes the project's sessions, names how many on its second press, and the engine does delete them while the folder stays", async () => {
  // The words: the note no longer says it only forgets the project, and the press that acts names what it deletes.
  assert.match(REMOVE_NOTE, /deletes its sessions here, with their history and the worktrees Liner made/);
  assert.match(REMOVE_NOTE, /Its folder stays/);
  assert.doesNotMatch(REMOVE_NOTE, /only forgets/);
  assert.equal(removeLabel(false, 18), "Remove", "the first press asks with the plain word");
  assert.equal(removeLabel(true, 18), "Delete 18 sessions and remove");
  assert.equal(removeLabel(true, 1), "Delete 1 session and remove");
  assert.equal(removeLabel(true, 0), "Remove", "a project with no sessions has nothing to name");
  assert.deepEqual(removedToast("Tide", 2), { title: "Removed Tide", description: "2 sessions deleted with it. Its folder stays." });
  assert.deepEqual(removedToast("Tide", 0), { title: "Removed Tide", description: "Its folder stays." });
  // Archived sessions go too, and a side chat goes with its session rather than being counted twice.
  assert.equal(sessionsGoing([{ projectId: "p" }, { projectId: "p" }, { projectId: "p", sideOf: "t1" }, { projectId: "q" }], "p"), 2);
  // A project's Remove is on its own page (settings/Projects.tsx), its line counting what goes.
  const settings = src("settings/Projects.tsx");
  const projects = span(settings, "function ProjectPage(");
  assert.match(projects, /note=\{removeNote\(sessionsGoing\(threads, p\.id\)\)\}/, "the Remove row's line isn't the true one");
  assert.equal(removeNote(2), "Deletes its 2 sessions here, their history and the worktrees Liner made. The folder stays.");
  assert.equal(removeNote(1), "Deletes its session here, its history and any worktree Liner made. The folder stays.");
  assert.match(removeNote(0), /The folder stays\.$/);
  // Since board 5 (the owner's choice 2) Remove asks in the small dialog, whose button names what it deletes.
  assert.match(projects, /confirm=\{removeLabel\(true, sessionsGoing\(threads, asking\.id\)\)\}/, "Remove's ask doesn't name what it deletes");
  assert.match(projects, /\{\.\.\.removeAsk\(asking\.name, sessionsGoing\(threads, asking\.id\)\)\}/);
  assert.doesNotMatch(settings, /Forgot \$\{p\.name\}|"Remove it"\s*:\s*"Remove"/, "the toast or the confirm still says it only forgets");
  // The engine: what the note says is what happens.
  const { dir, store, call } = await engine();
  const a = await call<Thread>("thread.create", { projectId: "p", agent: "demo" });
  const b = await call<Thread>("thread.create", { projectId: "p", agent: "demo" });
  await call("thread.update", { id: b.id, archived: true });
  assert.equal(sessionsGoing(store.threads, "p"), 2);
  await call("project.remove", { id: "p" });
  assert.ok(!store.threads.some((t) => t.id === a.id || t.id === b.id), "the project's sessions, archived ones too, are deleted");
  assert.ok(existsSync(join(dir, "a.txt")), "the project's folder stays");
});

/* ---------- SETTINGS-40: Worktrees › Clean up ---------- */

test("Clean up worktrees first counts what it would remove without touching anything, and only its second press removes them", async () => {
  const { call } = await engine();
  const clean = await call<Thread>("thread.create", { projectId: "p", agent: "demo", worktree: true });
  const dirty = await call<Thread>("thread.create", { projectId: "p", agent: "demo", worktree: true });
  writeFileSync(join(rootOf(dirty), "wip.txt"), "not committed\n");
  await call("thread.update", { id: clean.id, archived: true });
  await call("thread.update", { id: dirty.id, archived: true });
  const counted = await call<{ removed: number; kept: number; reasons: { path: string; reason: string }[] }>("worktrees.clean", { projectId: "p", dry: true });
  assert.equal(counted.removed, 1, "the count isn't the one worktree a clean-up would take");
  assert.equal(counted.kept, 1);
  assert.match(counted.reasons[0]?.reason ?? "", /changes that aren't committed/);
  assert.ok(existsSync(rootOf(clean)) && existsSync(rootOf(dirty)), "counting removed a worktree");
  const done = await call<{ removed: number }>("worktrees.clean", { projectId: "p" });
  assert.equal(done.removed, 1, "the clean-up didn't take what it counted");
  assert.ok(!existsSync(rootOf(clean)) && existsSync(join(rootOf(dirty), "wip.txt")));
  // The words and the press: Clean up, then the count it removes; the first press asks the engine for a dry run.
  assert.equal(cleanLabel(null), "Clean up");
  assert.equal(cleanLabel(3), "Remove 3 worktrees");
  assert.equal(cleanLabel(1), "Remove 1 worktree");
  // The press is with the rest of the tidying, in About and upkeep, since 2026-12-22.
  const place = span(src("settings/CleanWorktrees.tsx"), "function CleanWorktrees(");
  assert.match(place, /rpc\("worktrees\.clean", \{ dry: true \}\)/, "the first press doesn't count first");
  assert.match(place, /confirmPress\(clean \? clean\.at : null/, "Clean up isn't the two-press confirm Remove is");
  assert.match(place, /\{cleanLabel\(clean\?\.n \?\? null\)\}/);
  assert.match(place, /data-kind=\{clean \? "danger" : "plain"\}/);
});

/* ---------- SETTINGS-32: one list of the agent tools ---------- */

test("Every sentence that lists the agent tools reads one ordered list, by the names the tools go by", () => {
  assert.deepEqual(AGENT_TOOLS.map((t) => t.id), ["claude", "codex", "opencode", "hermes", "cursor", "grok", "antigravity"]);
  assert.equal(ALL_TOOLS, "Claude Code, Codex CLI, OpenCode, Hermes, Cursor, Grok Build and Antigravity CLI");
  // The tools Liner keeps up to date are the updater's own rows, by its own labels.
  assert.deepEqual(AGENT_TOOLS.filter((t) => t.updated).map((t) => t.id), UPDATER_TOOLS.map((t) => t.id));
  assert.deepEqual(UPDATED_TOOLS, UPDATER_TOOLS.map((t) => t.label));
  assert.equal(orList(["a", "b", "c"]), "a, b or c");
  assert.equal(andList(["a"]), "a");
  assert.equal(toolName("codex", "x"), "Codex CLI");
  assert.equal(toolName("acp.goose", "Goose"), "Goose");
  // The foot of Agent tools lists the missing ones in the list's order, whatever order the engine found them in.
  assert.deepEqual(inToolOrder([{ id: "hermes" }, { id: "acp.x" }, { id: "claude" }, { id: "opencode" }]).map((t) => t.id), ["claude", "opencode", "hermes", "acp.x"]);
  const at = src("settings/AgentTools.tsx");
  assert.match(span(at, "function NotInstalled("), /const tools = inToolOrder\(found\)/);
  assert.match(span(at, "function NotInstalled("), /andList\(tools\.map\(\(p\) => toolName\(p\.id, p\.label\)\)\)/);
  // Setup's rows are the list; the MCP note, Add-ons and About take it, and no hand-written four-tool list is left.
  assert.match(src("Setup.tsx"), /= AGENT_TOOLS\.map\(/);
  for (const f of ["settings/Addons.tsx", "settings/AppUpdates.tsx", "AddonsPage.tsx", "Setup.tsx"]) assert.doesNotMatch(code(f), /Claude Code, Codex, OpenCode and Hermes|None of Claude Code, Codex/, `${f} still lists the tools by hand`);
  assert.match(src("settings/Addons.tsx"), /note=\{`Every agent tool gets them: \$\{ALL_TOOLS\}\.`\}/);
  assert.match(src("settings/AppUpdates.tsx"), /None of the tools Liner Code keeps up to date, \$\{orList\(UPDATED_TOOLS\)\}, is on/);
  assert.match(src("AddonsPage.tsx"), /\["Works with", ALL_TOOLS\]/);
});

/* ---------- broken on screen ---------- */

test("The worktree folder's field fills its widened box and a long path ends in an ellipsis", () => {
  const css = sheet("surfaces.css");
  assert.ok(has(css, ".lc-st-input.lc-st-wide input", "width", "100%"), "the input stays 120px inside a 240px box");
  assert.ok(has(css, ".lc-st-input.lc-st-wide input", "min-width", "0"));
  assert.ok(has(css, ".lc-st-input.lc-st-wide input", "text-overflow", "ellipsis"), "a long path is cut hard");
});

test("The New agent dialog's fields, pickers, text boxes and chips sink into the wash with a 0.5px line in the light, so they don't vanish into the white dialog", () => {
  const css = sheet("app.css");
  // Since board 5 they are the one field in both looks: the wash and a 0.5px line, as .lc-input draws.
  for (const sel of [".lc-ad-in", ".lc-ad-dd", ".lc-ad-code", ".lc-ad-chip", ".lc-ad .lc-subs"]) {
    assert.ok(has(css, sel, "background", "var(--l-wash)"), `${sel} in the light dialog is still the dialog's white`);
    assert.ok(has(css, sel, "box-shadow", "inset 0 0 0 0.5px var(--lc-line2)"), `${sel} in the light dialog has no edge`);
  }
});

test("A billing key field rests like every other Settings field and wears the accent ring only while it has the keys", () => {
  const css = sheet("app.css");
  // At rest the one field's 0.5px line (board 5), and the field's ring only while it has the keys.
  assert.ok(has(css, ".lc-keyin-f", "box-shadow", "inset 0 0 0 0.5px var(--lc-line2)"), "the key field always wears the focus ring");
  assert.ok(has(css, ".lc-keyin-f:focus-within", "box-shadow", "inset 0 0 0 1px color-mix(in oklab, var(--l-accent) 70%, transparent), 0 0 0 3px var(--l-accent-soft)"));
});

test("A row that opens a field under itself keeps its logo beside its title, and only the field spans under both", () => {
  const css = sheet("app.css");
  assert.ok(has(css, ".lc-st-row[data-below]:has(> .lc-st-lead)", "grid-template-columns", "auto minmax(0, 1fr)"), "the logo tile takes a line of its own");
  assert.ok(has(css, ".lc-st-row[data-below] > .lc-st-c", "grid-column", "1 / -1"));
});

test("A project's Rules editor opens over its button where there's room, and is never taller than a third of a short window", () => {
  assert.match(span(src("settings/Projects.tsx"), "function RulesEditor("), /<Pop label=\{`Rules for \$\{project\.name\}`\} side="top"/, "the editor still hangs under its button past the sheet");
  assert.ok(has(sheet("surfaces.css"), ".lc-rules-t", "height", "min(260px, 32vh)"));
});

test("The hairlines between a Settings card's rows are drawn so a 1x screen keeps them wherever a row starts", () => {
  const settings = sheet("settings.css");
  // A 0.5px stop in a 1px border image is lost between device pixels; none is left in Settings.
  for (const f of ["settings.css", "settings/agent-tools.css", "agentic.css"]) assert.doesNotMatch(sheet(f), /border-image:\s*linear-gradient\(var\(--lc-hair\) 0\.5px/, `${f} still draws a rule as a half-pixel border image`);
  for (const sel of [".lc-st-paper .lc-st-card > * + *::before", ".lc-st-fold-in > * + *::before"]) {
    assert.ok(has(settings, sel, "height", "1px"), `${sel} isn't a whole pixel tall`);
    assert.ok(has(settings, sel, "transform", "scaleY(0.5)"), `${sel} isn't scaled to half a pixel`);
    assert.ok(has(settings, sel, "background", "var(--lc-hair)"));
  }
  assert.ok(has(settings, ".lc-st-paper .lc-st-card > * + *::before", "left", "-16px"), "the rule no longer meets the card's edges");
  // What drew no rule before still draws none, and a fold, already the card's whole width, reaches no further.
  assert.ok(has(settings, ".lc-st-paper .lc-st-card > .lc-st-more::before", "content", "none"));
  assert.ok(has(settings, ".lc-st-paper .lc-st-card > .lc-st-fold::before", "left", "0"));
  // What unrolls stands in a wrapper of its own (ui.tsx Unfold, 2026-12-23): a check's results still draw no rule over them, in the
  // card or after the row they unroll with, and rows that unroll together have the card's rule between them.
  assert.ok(has(settings, ".lc-st-paper .lc-st-card > .lc-st-unfold::before", "content", "none"));
  assert.ok(has(sheet("settings/agent-tools.css"), ".lc-st-paper .lc-st-unrows > .lc-fold > div > .lc-at-sub::before", "content", "none"));
  assert.ok(has(settings, ".lc-st-unrows > .lc-fold > div > * + *::before", "transform", "scaleY(0.5)"));
  assert.ok(has(settings, ".lc-st-unrows > .lc-fold > div > * + *::before", "left", "-16px"));
  assert.ok(has(sheet("settings/agent-tools.css"), ".lc-st-paper .lc-st-card.lc-at-note > p + p::before", "content", "none"));
});

/* ---------- one look ---------- */

test("A Liner Select in Settings is drawn as the field beside it: 28 high in a row at the field corner in 13px words, 32 in a form", () => {
  const css = sheet("app.css");
  // Board 5 topic 2: 28 for anything with words in a row, 32 in a form or a dialog, one field look.
  const row = ":is(.lc-st-c, .lc-st-form, .lc-mem-add, .lc-dlg) .l-select .l-in-box";
  assert.ok(has(css, row, "--i-h", "28px"), "the select is still Liner's 44px");
  assert.ok(has(css, row, "border-radius", "var(--lc-r-field)"));
  assert.ok(has(css, row, "box-shadow", "inset 0 0 0 0.5px var(--lc-line2)"));
  assert.ok(has(css, ":is(.lc-st-c, .lc-st-form, .lc-mem-add, .lc-dlg) .l-select .l-trigger-value", "font-size", "13px"), "its words are still 15px");
  assert.ok(has(css, ".lc-st-form .l-select .l-in-box", "--i-h", "32px"), "in a form it isn't as tall as the text boxes there");
  assert.ok(has(css, ":is(.lc-st-form, .lc-mem-add) .l-select .l-in-box", "border-radius", "var(--lc-r-field)"));
});

test("A place's New tag is set by one rule, and the tooltip takes the row corner", () => {
  // Since board 5 a place's New is the app's one tag (ui.tsx Tag, .lc-badge); one rule puts it at the place's end.
  assert.equal(blocks(sheet("settings.css"), ".lc-st-place .lc-badge").length, 1, "two rules still set a place's tag");
  assert.ok(has(sheet("settings.css"), ".lc-st-place .lc-badge", "margin-left", "auto"));
  assert.ok(has(sheet("app.css"), ".lc-tip", "border-radius", "var(--lc-r-row)"), "the tooltip is not at the row corner (board 1)");
});

test("Mode cards and picture cards wear the corner and ring of the Settings cards beside them, and the default mode card is a plain card", () => {
  const modes = sheet("modes.css");
  assert.ok(has(modes, ".lc-mode-card", "border-radius", "var(--lc-r-card)"));
  assert.ok(has(modes, ".lc-mode-card", "box-shadow", "var(--lc-st-ring, var(--lc-card-ring))"), "a mode card's ring isn't the Settings cards'");
  assert.equal(blocks(modes, ".lc-mode-card[data-default]").length, 0, "the default card is still filled grey");
  assert.equal(blocks(modes, ".lc-mode-badge[data-on]").length, 0, "the default's badge is still an ink pill");
  assert.ok(has(sheet("app.css"), ".lc-st-mode", "border-radius", "var(--lc-r-card)"), "a picture card's corner is still 14");
  assert.ok(has(sheet("app.css"), ".lc-st-mode", "box-shadow", "var(--lc-st-ring, var(--lc-card-ring))"));
  const card = span(src("Modes.tsx"), "function ModeCard(");
  assert.match(card, /<Tag tone=\{isDefault \? "muted" : "neutral"\}>\{isDefault \? "Default" : badge\}<\/Tag>/, "the default doesn't carry a quiet Default tag");
  assert.match(card, /\{showId && <code>\{id\}<\/code>\}/, "a built-in mode still shows its id");
  assert.match(card, /Make default\s*<\/button>/, "Make default is still an unlabelled icon");
  assert.doesNotMatch(card, /I\.notes/);
  // Only your own modes pass showId: Workshop's old id `creator` stays out of sight.
  const place = span(src("Modes.tsx"), "export function ModesPlace(");
  assert.equal(place.match(/\bshowId\b/g)?.length, 1);
  assert.doesNotMatch(place.split("<span className=\"lc-modes-k\">Custom</span>")[0], /showId/);
});

test("A source control host that isn't on this Mac shows a quiet Not found where its switch was, and its line says how to get it", () => {
  const sc = src("settings/SourceControl.tsx");
  assert.match(sc, /if \(t && !t\.found\) return <Tag>Not found<\/Tag>;/);
  assert.doesNotMatch(sc, /<NamedSwitch name=\{`Use \$\{SCM_NAME\[id\]\}`\} disabled/, "a host that isn't found still shows a switch that can't move");
  assert.doesNotMatch(sc, /<NamedSwitch name="Use GitHub" disabled/);
  assert.match(sc, /\{gh && !ghUsable \? <Tag>\{gh\.found \? "Needs sign-in" : "Needs gh"\}<\/Tag>/, "GitHub Issues still shows a switch that can't move");
  // The tag already says Not found, so the line doesn't say it again.
  assert.match(sc, /const NOT_FOUND = "Not found\.";/);
  assert.match(sc, /return t && !t\.found && how\?\.startsWith\(NOT_FOUND\) \? how\.slice\(NOT_FOUND\.length\)\.trimStart\(\) : how;/);
});

/* ---------- words ---------- */

test("Settings names places and its looks the same way everywhere", () => {
  // One file a place since 2026-12-22: these are the ones whose words are held here.
  const settings = ["General", "Appearance", "Permissions", "Worktrees", "About"].map((f) => src(`settings/${f}.tsx`)).join("\n");
  // Since board 5 the Worktrees switch is the one control for where sessions work, and General's rows name it and Fusion by their places.
  assert.match(settings, /<Field title="Start new sessions in a worktree" note="Each gets a branch and folder of its own\.">/);
  assert.match(settings, /<Field title="Where they work"/);
  assert.match(settings, /Change it in Fusion and review`\} onClick=\{\(\) => go\("agents", "fusion"\)\}/);
  assert.match(src("settings/places.ts"), /label: "Fusion and review"/);
  // Agent tools' look for the tools again is Look again, as on every other page; Check is a tool page's test.
  const at = src("settings/AgentTools.tsx");
  assert.doesNotMatch(at, /"Check again"\}\s*<\/button>\s*<Pop label="More checks"|press Check again/, "Agent tools still calls its look Check again");
  assert.match(at, /<LookAgain looking=\{looking \|\| busyOn\(1\)\} onLook=\{\(\) => void again\(\)\}/);
  // Permissions: the first group named for what it holds, the rule pickers in sentence case.
  const safety = span(src("settings/Permissions.tsx"), "function Safety(");
  assert.match(safety, /<Group title="New sessions"/);
  assert.doesNotMatch(safety, /<Group title="Permissions"/);
  assert.match(settings, /\{ value: "command", label: "Command" \}, \{ value: "path", label: "Path" \}/);
  assert.match(settings, /\{ value: "deny", label: "Deny" \}, \{ value: "ask", label: "Ask" \}, \{ value: "allow", label: "Allow" \}/);
  // The four copy faults: the Demo's line, AI pictures' repeated subtitle, two rows of one name, a line left hanging.
  assert.match(at, /if \(p\.id === "demo"\) return \{ tone: "ok", pill: "Ready", line: "Scripted, no account", ready: true \};/);
  assert.doesNotMatch(span(at, "function PicturesPage("), /Optional\. A model that/, "AI pictures says Optional twice");
  assert.match(settings, /<Field title="A button colour of your own"/);
  assert.equal(settings.match(/<Field title="A colour of your own"/g)?.length, 1);
  assert.doesNotMatch(settings, /\{plural\(threads, "session"\)\} · <span/, "the About line still ends on a hanging ·");
});

test("Statements with nothing to change live in their group's note, not in a card row of their own", () => {
  const settings = src("settings/Permissions.tsx") + src("settings/Worktrees.tsx");
  for (const title of ["Committing, pushing and merging", "Every turn is kept", "Folders that aren't repositories"]) assert.doesNotMatch(settings, new RegExp(`<Field title="${title}"`), `"${title}" is still a row with no control`);
  assert.match(settings, /<Group title="Always asks" note="Agents never commit, push or merge on their own: Commit stays a press in the Changes panel\.">/);
  assert.match(settings, /<Group title="Snapshots" bare note="Every turn is kept as a commit under refs\/liner\//);
});

test("The Reviewer's switch shows what you chose and still turns off while nobody is ready to read a change, and its note says review starts when a second tool is ready", () => {
  const trio = span(src("Agentic.tsx"), "function Trio(");
  assert.match(trio, /const nobody = !now;/);
  assert.match(trio, /nobody \? "Reads each change once a second tool is ready\."/);
  // The review round's ruling (2026-12-04): held off and disabled, a switch that was on could never be turned off.
  assert.match(trio, /<NamedSwitch name="Read each change" size="sm" checked=\{on\} onCheckedChange=/, "the switch can't be turned off while nobody can read");
  assert.doesNotMatch(trio, /disabled=\{nobody\}/);
});

test("Liner MCP's line follows its switch, and the reach pill isn't drawn while the reach is off", () => {
  const mcp = src("settings/LinerMcp.tsx");
  assert.match(mcp, /note=\{on \? `Apps on \$\{os\.here\} can reach it/, "the line says it's off while it's on");
  assert.match(span(mcp, "function ReachPill("), /if \(reach === "off"\) return null;/, "an Off pill sits over an Off menu");
});

test("The delete ask from the command menu doesn't read as a search", () => {
  // Since board 5 it is no page of the command menu at all, so no search field shows over it: Delete this session opens the
  // small dialog every Delete asks in (DeleteSession.tsx).
  const css = sheet("app.css");
  assert.doesNotMatch(css, /aria-label="Back from Delete this session"|\[id\$="-delete-keep"\]|data-delete-ask/, "the ask is still a page of the command menu");
  assert.match(src("App.tsx"), /const DELETE_ASK = "Delete this session";/);
  assert.match(src("App.tsx"), /label: DELETE_ASK,/);
  assert.doesNotMatch(src("App.tsx"), /\{ id: "delete-keep", label: "Keep it"/);
  assert.match(src("DeleteSession.tsx"), /<ConfirmDialog/);
});

/* ---------- small things ---------- */

test("Make one theme's Base keeps its own width, Ping's two fields line up, and a dark swatch keeps an edge in the dark", () => {
  assert.ok(has(sheet("surfaces.css"), ".lc-st-form-g > label > .l-seg", "justify-self", "start"), "the Base seg stretches over its column");
  const mcp = sheet("settings/liner-mcp.css");
  assert.ok(has(mcp, ".lc-st-sub-v > .lc-mcp-own", "width", "320px"), "Address and Secret are boxes of two widths");
  assert.ok(has(mcp, ".lc-st-sub-v > .lc-mcp-own input", "flex", "1"));
  assert.ok(has(sheet("settings.css"), '[data-theme="dark"] .lc-st-paper .lc-swatch:not([data-on])', "box-shadow", "inset 0 0 0 1px var(--l-line-2), 0 0 0 1px var(--l-line-strong)"), "the Ink swatch sinks into the dark card");
});

test("Liner Design's first sheet opens with the keyboard on the sheet, not a ringed Start drawing, and its playing point is filled to its edges", () => {
  const intro = src("design/Intro.tsx");
  assert.doesNotMatch(intro, /data-kind="ink" autoFocus/, "Start drawing still takes the focus, and its ring, as the sheet opens");
  assert.match(intro, /frame\.current\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(intro, /className="lc-sheet-frame ld-in-frame" tabIndex=\{-1\}/);
  assert.match(intro, /e\.key === "Enter" && e\.target === e\.currentTarget/, "Enter on the sheet no longer starts");
  const css = sheet("design/intro.css");
  assert.ok(has(css, ".ld-in-frame:focus", "outline", "none"));
  assert.ok(has(css, '.ld-in-pt[data-auto][aria-pressed="true"]', "background", "var(--lc-plate)"), "the playing point is bare under its growing wash, which reads as a fill cut short");
});
