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
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import type { Thread } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { run } from "../src/exec.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { TOOLS as UPDATER_TOOLS } from "../src/updates.ts";
import { REMOVE_NOTE, removedToast, removeLabel, sessionsGoing } from "../../ui/src/app/settings/asks.ts";
import { freeAsk, freeLabel, removeNote } from "../../ui/src/app/settings/upkeep.ts";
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
  assert.match(projects, /note=\{<span className="lc-st-whole">\{removeNote\(sessionsGoing\(threads, p\.id\)\)\}<\/span>\}/, "the Remove row's line isn't the true one");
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

/* ---------- SETTINGS-40: Maintenance › Storage ---------- */

test("Freeing space first counts what it would remove without touching anything, and only a yes in its dialog removes them", async () => {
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
  // The words and the press: the button says what it frees, counted without touching anything, and asks in the small dialog before it takes it.
  const room = (free: { bytes: number; worktrees: number; others: number }) => ({ worktrees: 0, snapshots: 0, pictures: 0, logs: 0, free });
  assert.equal(freeLabel(room({ bytes: 3.5e9, worktrees: 3, others: 0 })), "Free 3.5 GB");
  assert.equal(freeLabel(room({ bytes: 0, worktrees: 0, others: 1 })), "Clean up");
  assert.equal(freeLabel(room({ bytes: 0, worktrees: 0, others: 0 })), "All tidy");
  assert.deepEqual(freeAsk(room({ bytes: 3.5e9, worktrees: 3, others: 1 })), { title: "Free 3.5 GB?", description: "Deletes 3 worktrees, of sessions you archived or deleted or that your rules name. Their branches stay, with every commit, and any with edits not committed is kept. Liner's own old files that your rules name go too." });
  assert.match(freeAsk(room({ bytes: 1, worktrees: 1, others: 0 })).description, /^Deletes the worktree of a session .* Its branch stays, with every commit\.$/);
  const place = span(src("settings/Maintenance.tsx"), "function Storage(");
  assert.match(place, /onClick=\{\(\) => setAsking\(true\)\}/, "the button frees at one press");
  assert.match(place, /<ConfirmDialog \{\.\.\.freeAsk\(room\)\} confirm=\{freeLabel\(room\)\} keep="Leave it" onConfirm=\{\(done\) => done\(\(\) => void free\(room\)\)\}/);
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
  assert.match(at, /const missing = inToolOrder\(builtins\.filter\(\(p\) => isMissing\(p, rowOf\(p\.id\)\)\)\);/);
  assert.match(at, /missing\.map\(\(p\) => \(\s*<ToolRow [^\n]*label=\{toolName\(p\.id, p\.label\)\}/);
  // Setup's rows are the list; the MCP note, Add-ons and About take it, and no hand-written four-tool list is left.
  assert.match(src("Setup.tsx"), /= AGENT_TOOLS\.map\(/);
  for (const f of ["settings/Addons.tsx", "settings/AppUpdates.tsx", "AddonsPage.tsx", "Setup.tsx"]) assert.doesNotMatch(code(f), /Claude Code, Codex, OpenCode and Hermes|None of Claude Code, Codex/, `${f} still lists the tools by hand`);
  assert.match(src("settings/Addons.tsx"), /<span className="lc-st-whole">\{ALL_TOOLS\}, in every project\.<\/span>/);
  assert.match(src("settings/AppUpdates.tsx"), /None of the tools Liner Code keeps up to date, \$\{orList\(UPDATED_TOOLS\)\}, is on/);
  assert.match(src("AddonsPage.tsx"), /\["Works with", ALL_TOOLS\]/);
});

/* ---------- broken on screen ---------- */

test("The field for the folder copies are kept in is as wide as its row, so a long path is read whole", () => {
  const css = sheet("settings/worktrees.css");
  assert.ok(has(css, ".lc-copies", "width", "100%"));
  assert.ok(has(css, ".lc-copies > .lc-input", "flex", "1"));
  assert.ok(has(css, ".lc-copies > .lc-input", "min-width", "0"));
});

test("The New agent dialog's fields, pickers, text boxes and chips sink into the wash with a 0.5px line in the light, so they don't vanish into the white dialog", () => {
  const css = sheet("app.css");
  // Since board 5 they are the one field in both looks: the wash and a 0.5px line, as .lc-input draws.
  for (const sel of [".lc-ad-in", ".lc-ad-code", ".lc-ad-chip", ".lc-ad .lc-subs"]) {
    assert.ok(has(css, sel, "background", "var(--l-wash)"), `${sel} in the light dialog is still the dialog's white`);
    assert.ok(has(css, sel, "box-shadow", "inset 0 0 0 0.5px var(--lc-line2)"), `${sel} in the light dialog has no edge`);
  }
  // Its two pickers that aren't a Select (the model, the permissions) are drawn as the Select beside them (board PopBox, 2026-12-25): a card with a whole pixel round it, which the white dialog doesn't swallow.
  const box = blocks(css, ".lc-sel:not([data-plain])")[0];
  for (const p of ["background", "box-shadow", "border-radius", "height"]) assert.equal(blocks(css, ".lc-ad-dd").map((b) => value(b, p)).find(Boolean), value(box, p), `.lc-ad-dd's ${p} isn't the Select's`);
  assert.match(value(box, "box-shadow") ?? "", /inset 0 0 0 1px var\(--lc-line2\)/);
});

test("A key field in a row is the app's one field, as every other in Settings is, and as tall as the buttons beside it", () => {
  assert.match(span(src("settings/AgentTools.tsx"), "function Typed("), /<input className="lc-input" /, "a key is typed in a field of another look");
  assert.ok(has(sheet("settings/agent-tools.css"), ".lc-at-typed > .lc-input", "height", "30px"));
});

test("A row that opens a field under itself keeps its logo beside its title, and only the field spans under both", () => {
  const css = sheet("app.css");
  assert.ok(has(css, ".lc-st-row[data-below]:has(> .lc-st-lead)", "grid-template-columns", "auto minmax(0, 1fr)"), "the logo tile takes a line of its own");
  assert.ok(has(css, ".lc-st-row[data-below] > .lc-st-c", "grid-column", "1 / -1"));
});

test("A project's Rules editor unrolls under its row, wide enough to write in, and Cancel keeps what you wrote", () => {
  const editor = span(src("settings/Projects.tsx"), "function RulesEditor(");
  assert.match(editor, /<Unfold open=\{open\} className="lc-st-unfold">\s*<RulesForm project=\{project\} start=\{draft\.current \?\? start\}/);
  assert.doesNotMatch(editor, /<Pop /, "no pop-up is wide enough for it");
  assert.match(editor, /onDraft=\{\(t\) => \(draft\.current = t\)\} onCancel=\{\(\) => setOpen\(false\)\}/);
});

test("The hairlines between a Settings card's rows are drawn so a 1x screen keeps them wherever a row starts", () => {
  const settings = sheet("settings.css");
  // A 0.5px stop in a 1px border image is lost between device pixels; none is left in Settings.
  for (const f of ["settings.css", "settings/agent-tools.css", "agentic.css"]) assert.doesNotMatch(sheet(f), /border-image:\s*linear-gradient\(var\(--lc-hair\) 0\.5px/, `${f} still draws a rule as a half-pixel border image`);
  for (const sel of [".lc-st-paper .lc-st-card > * + *::before"]) {
    assert.ok(has(settings, sel, "height", "1px"), `${sel} isn't a whole pixel tall`);
    assert.ok(has(settings, sel, "transform", "scaleY(0.5)"), `${sel} isn't scaled to half a pixel`);
    assert.ok(has(settings, sel, "background", "var(--lc-hair)"));
  }
  // The card has no side room of its own (each row has its own), so a rule at its edges runs its whole width.
  assert.ok(has(settings, ".lc-st-paper .lc-st-card", "padding", "0"));
  assert.ok(has(settings, ".lc-st-paper .lc-st-card > * + *::before", "left", "0"), "the rule no longer meets the card's edges");
  // What a row opens goes on from it with no rule between.
  assert.ok(has(settings, ".lc-st-paper .lc-st-card > .lc-st-unfold::before", "content", "none"));
  // What unrolls stands in a wrapper of its own (ui.tsx Unfold, 2026-12-23): rows that unroll together have the card's rule between them.
  assert.ok(has(settings, ".lc-st-unrows > .lc-fold > div > * + *::before", "transform", "scaleY(0.5)"));
  assert.ok(has(settings, ".lc-st-unrows > .lc-fold > div > * + *::before", "left", "0"));
});

/* ---------- one look ---------- */

test("A Select is one box wherever it stands: 30 high at the field corner in 14px words, with no size or line of its own in a row, a form or a dialog", () => {
  const css = sheet("app.css");
  // Board PopBox (2026-12-25). Until then it was the library's, sized again by each place it stood in.
  const box = ".lc-sel:not([data-plain])";
  assert.ok(has(css, box, "height", "30px"));
  assert.ok(has(css, box, "border-radius", "var(--lc-r-field)"));
  assert.ok(has(css, box, "font-size", "14px"));
  for (const file of ["app.css", "settings.css", "system.css", "bots/bots.css"]) assert.doesNotMatch(sheet(file), /\.l-select\b|\.lc-st-[\w-]+ \.lc-sel(:not\(\[data-plain\]\))? \{/, `${file} draws a Select of its own`);
});

test("A place's New tag is set by one rule, and the tooltip takes the row corner", () => {
  // A place's New is a quiet word at its end (the approved boards of 2026-12-25), set by one rule.
  assert.equal(blocks(sheet("settings.css"), ".lc-st-place > small").length, 1, "two rules still set a place's tag");
  assert.match(src("Settings.tsx"), /\{p\.tag && <small>\{p\.tag === "new" \? "New" : "Soon"\}<\/small>\}/);
  assert.ok(has(sheet("app.css"), ".lc-tip", "border-radius", "var(--lc-r-row)"), "the tooltip is not at the row corner (board 1)");
});

test("A mode is a row whose press opens its guide, with Make default as a button of its own, and only a mode of yours says its id", () => {
  assert.ok(has(sheet("app.css"), ".lc-st-mode", "border-radius", "var(--lc-r-card)"), "a picture card's corner is still 14");
  assert.ok(has(sheet("app.css"), ".lc-st-mode", "box-shadow", "var(--lc-st-ring, var(--lc-card-ring))"));
  const row = span(src("Modes.tsx"), "function ModeRow(");
  assert.match(row, /className="lc-st-link l-focus" data-row aria-label=\{`About \$\{name\}`\}[^\n]*onClick=\{\(\) => setOpen\("details"\)\}/);
  assert.match(row, /label=\{`Make \$\{name\} the default for new sessions`\}/, "Make default says of which");
  // Only your own modes say theirs, in the guide: Workshop's old id `creator` stays out of sight.
  const place = span(src("Modes.tsx"), "export function ModesPlace(");
  assert.equal(place.match(/h: "Its id"/g)?.length, 1);
  assert.ok(place.indexOf('h: "Its id"') > place.indexOf("customs(agents).map("));
  assert.match(place, /onEdit=\{\(\) => onAgent\(a\)\}/, "one of yours is changed from its guide");
});

test("A code host that isn't on this Mac has no switch that can't move: its row says Set up, and its page how to get it", () => {
  const sc = src("settings/SourceControl.tsx");
  assert.match(sc, /return tools && !\(t\?\.found && t\.signedIn !== false\) \? <ActionRow key=\{id\} \{\.\.\.row\} action="Set up"/);
  const other = span(sc, "function OtherHost(");
  assert.match(other, /if \(waiting \|\| !t\?\.found\) return <FactRow /, "a host that isn't found still shows a switch that can't move");
  assert.match(other, /<Hint text=\{tr\(t\?\.how\)\} \/>/, "its line says how to get it");
  // GitHub's page keeps its two switches in their places while gh is missing, off and quiet, with what they wait for.
  assert.match(sc, /<SwitchRow title="Issues in your Inbox" note=\{ready \? "Through the same sign-in\." : "Once gh is signed in\."\}[^\n]*disabled=\{!ready\} off=\{!ready\}/);
});

/* ---------- words ---------- */

test("Settings names places and its looks the same way everywhere", () => {
  const settings = ["General", "Appearance", "Permissions", "About"].map((f) => src(`settings/${f}.tsx`)).join("\n");
  // Where a session works is a copy of its own or your folder, in General as in the picture in Projects and git.
  assert.match(settings, /\{ value: "folder", label: "Your folder" \}, \{ value: "copy", label: "A copy each" \}/);
  // Agent tools' look for the tools again is Look again, as on every other page; Check is a tool page's test.
  const at = src("settings/AgentTools.tsx");
  assert.doesNotMatch(at, /"Check again"\}\s*<\/button>\s*<Pop label="More checks"|press Check again/, "Agent tools still calls its look Check again");
  // Permissions: a rule does one of three things, in the words of the picture over it, and is for a command or a file.
  assert.match(settings, /\{ value: "ask", label: "Always asks" \},\s*\{ value: "deny", label: "Never" \},\s*\{ value: "allow", label: "Goes ahead" \}/);
  assert.match(settings, /\{ value: "command", label: "Command" \}, \{ value: "path", label: "File" \}/);
  // The Demo says it is scripted and needs no account.
  assert.match(at, /if \(p\.id === "demo"\) return \{ line: "Ready\. Scripted, no account\." \};/);
  // A colour of your own is the last of each set of colours, named for a screen reader by what it colours.
  assert.match(settings, /aria-label=\{`A colour of your own for \$\{label\.toLowerCase\(\)\}`\}/);
});

test("What holds whatever you set is said as a fact with no control, and Permissions says only what is so: Liner itself never commits, pushes or merges, not that an agent can't", () => {
  const settings = src("settings/Permissions.tsx");
  assert.match(settings, /<FactRow title="Commit, push and merge" note="Liner never does these by itself\."/);
  // At Auto a commit of the project's own goes ahead, and at Full access a push does (engine/src/risk.ts routine, leavesMac).
  assert.doesNotMatch(settings, /Agents never commit/);
  // A fact row has no control to press.
  assert.match(src("settings/parts.tsx"), /export function FactRow\(\{ fact, \.\.\.row \}[^\n]*\{\s*return <Row \{\.\.\.row\}>\{fact !== undefined && <span className="lc-st-fact">\{fact\}<\/span>\}<\/Row>;/);
});

test("The Reviewer shows what you chose and can still be turned off while nobody is ready to read a change, and says it needs a second tool", () => {
  const trio = span(src("Agentic.tsx"), "export function FusionGroup(");
  assert.match(trio, /!now \? "Needs a second tool"/);
  // The review round's ruling (2026-12-04): held off and disabled, a switch that was on could never be turned off.
  assert.match(trio, /<ModelPop label="Reviewer" value=\{on \? \(picks\.checker \?\? "auto"\) : NOBODY\} choices=\{\[automatic\(auto\), \{ id: NOBODY, title: "Nobody" \}\]\}/, "it can't be turned off while nobody can read");
  assert.match(trio, /if \(v === NOBODY\) return review\.set\(false\);\s*if \(!on\) review\.set\(true\);/, "a pick after Nobody turns it on again");
});

test("Let other apps in says what its switch does now, and the way in from the internet is a row only once one is picked", () => {
  const mcp = src("settings/LinerMcp.tsx");
  assert.match(mcp, /title="Let other apps in" note=\{on \? "They read and start sessions\." : "Nothing outside can reach Liner Code\."\}/, "the line says it's off while it's on");
  assert.match(mcp, /\{reach !== "off" && <OpenRow title="The way in"/, "a row says Off under a choice that says Off");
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
  assert.ok(has(sheet("settings/liner-mcp.css"), ".lc-st-paper .lc-input.lc-mcp-own", "width", "300px"), "Address and Secret are boxes of two widths");
  assert.equal(span(src("settings/LinerMcp.tsx"), "export function PingPage(").match(/className="lc-input[^"]* ?lc-mcp-own"/g)?.length, 2);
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
