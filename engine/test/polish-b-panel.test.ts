/*
  Board 4 of the approved polish boards (2026-12-04), "The panel": one tab row, one list of what opens, and a panel that
  never squeezes the chat. Over the whole window the panel's head row is the session's top row; the details card floats; the
  start page is the + menu laid open with each surface's key; an empty surface has no bar and its note starts on one line;
  Changes shows the working tree's own lines; Files wraps under Changes' switch; the Browser opens at the panel's width and
  says its real scale; its address list puts this session's servers first. The UI is read as source with small helpers, as
  line-and-dot.test.ts does; the working tree's diff is the engine's, run against a throwaway repository.
  Run with `node --test engine/test/polish-b-panel.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FileDiff, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { run } from "../src/exec.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { DESKTOP, frameBox, panelBox, scaleWord } from "../../ui/src/app/browserFrame.ts";
import { elsewhere, sessionPorts } from "../../ui/src/app/browser-list.ts";
import { pickOf, startPage, surfaceRows, type StartInput } from "../../ui/src/app/surface-row.ts";

const app = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
/** The text from `from` up to `to` (or the end). */
const span = (src: string, from: string, to?: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `no ${from}`);
  const b = to ? src.indexOf(to, a + from.length) : src.length;
  return src.slice(a, b < 0 ? src.length : b);
};
/** The body of the first rule with exactly this selector. */
const rule = (css: string, sel: string) => {
  const at = css.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `no rule ${sel}`);
  return css.slice(at, css.indexOf("\n}", at));
};
const value = (body: string, prop: string) => new RegExp(`(?:^|[\\s;{])${prop.replace(/[-]/g, "\\-")}:\\s*([^;]+);`).exec(body)?.[1]?.trim();

/* ---------- Topic 1: one row over the whole window ---------- */

test("Over the whole window the panel's tabs and + go into the session's top row after its title, and Back and Hide into its right end, so there is one 44 row before the surface's own bar", () => {
  const sw = app("Switcher.tsx");
  const tabs = span(sw, "export function PanelTabs(", "function SurfaceMenu(");
  assert.match(tabs, /if \(dock\.full && into\)\s*return \(\s*<>\s*\{createPortal\(\s*<>\s*\{tabList\}\s*<SurfaceMenu [^\n]*\/>\s*<span className="lc-grow" data-drag \/>\s*<\/>,\s*into\.tabs,\s*\)\}\s*\{createPortal\(\s*<>\s*\{fill\}\s*\{hide\}\s*<\/>,\s*into\.end,/, "the head row doesn't go into the top row over the whole window");
  // The session gives it the two places only over the whole window, and hands them to the panel.
  const session = app("Session.tsx");
  assert.match(session, /const wide = dock\.open && dock\.full;/);
  assert.match(session, /\{wide && <span ref=\{setTabsAt\} className="lc-top-tabs" \/>\}\s*<span className="lc-grow" data-drag \/>/, "the tabs' place isn't after the title, before the row's own spacer");
  assert.match(session, /<TopToggles\s[\s\S]*?\/>\s*\)\}\s*\{\/\*[^\n]*\*\/\}\s*\{wide && <span ref=\{setEndAt\} className="lc-top-end" \/>\}/, "Back and Hide's place isn't after the row's own buttons");
  assert.match(session, /head=\{wide && tabsAt && endAt \? \{ tabs: tabsAt, end: endAt \} : null\}/);
  assert.match(app("Panel.tsx"), /<PanelTabs [^\n]*into=\{head\} \/>/);
  const css = app("app.css");
  // The tabs take the room the row's spacer had; the row's own spacer steps aside.
  assert.equal(value(rule(css, ".lc-session[data-wide] .lc-top > .lc-grow"), "display"), "none");
  assert.equal(value(rule(css, ".lc-top-tabs"), "flex"), "1 1 0");
  // Back lands where Fill the window was: both rows end 8 from the edge with Hide, Back 2 before it.
  assert.equal(value(rule(css, ".lc-top"), "padding"), "6px 8px 6px 16px");
  assert.equal(value(rule(app("dock.css"), ".lc-ptabs"), "padding"), "0 8px");
  assert.equal(value(rule(css, ".lc-top-tabs,\n.lc-top-end"), "gap"), "2px");
  // The panel still lies under that one row.
  assert.equal(value(rule(css, ".lc-session[data-wide] .lc-body > .lc-panel"), "margin-top"), "var(--lc-head)");
});

test("Over the whole window the top row's three toggles stay in reach and the details card still floats under its toggle, over the panel", () => {
  const css = app("app.css");
  assert.match(css, /\n\.lc-session\[data-wide\] \.lc-thread > :not\(\.lc-top\):not\(\.lc-pin\) \{\s*visibility: hidden;/, "the details card steps away with the chat over the whole window");
  const over = rule(css, ".lc-session[data-wide] .lc-body > .lc-thread");
  assert.ok(css.includes(".lc-session[data-wide] .lc-body > .lc-thread {\n  z-index: 3;\n  pointer-events: none;\n}"), "the thread is not drawn over the panel, or takes presses meant for the panel");
  assert.ok(over.length > 0);
  assert.equal(value(rule(css, ".lc-session[data-wide] .lc-thread > .lc-top"), "pointer-events"), "auto", "the top row takes no presses over the whole window");
});

/* ---------- Topic 2: the details card floats ---------- */

test("The details card floats with the float shadow, and the chat and the message box step left of it by the thread's word", () => {
  const css = app("app.css");
  const card = rule(css, ".lc-dcard");
  assert.equal(value(card, "box-shadow"), "var(--lc-float-shadow)");
  assert.equal(value(card, "background"), "var(--lc-float)");
  assert.equal(value(card, "border-radius"), "var(--lc-r-menu)");
  // The old gutter is not back; since 2026-12-05 the chat steps left of it by data-card (polish-b-session-card.test.ts).
  assert.doesNotMatch(css, /data-pinned|--lc-pin-gutter|--lc-pin-shift/);
  assert.doesNotMatch(app("Session.tsx"), /data-pinned=/);
  assert.match(app("Session.tsx"), /data-card=\{cardRoom\}/);
  // Its column starts under the top row and keeps the message box clear at its end, at every width.
  const pin = rule(css, ".lc-pin");
  assert.equal(value(pin, "top"), "var(--lc-head)");
  assert.equal(value(pin, "padding"), "6px 10px calc(var(--lc-dock-h, 132px) + 12px)");
  assert.equal(value(pin, "pointer-events"), "none", "the column round the card takes presses meant for the chat");
});

test("Escape inside the details card or its toggle put it away, and Escape is left to an open menu or a dialog first", () => {
  const session = app("Session.tsx");
  const effect = span(session, "  useEffect(() => {\n    if (!cardShown) return;", "}, [cardShown]);");
  // Since 2026-12-12 a press in the chat leaves the card up (popup-stays.test.ts).
  assert.match(effect, /if \(e\.key !== "Escape" \|\| e\.isComposing \|\| e\.defaultPrevented \|\| !keysOn\.current \|\| anyModal\(document\.querySelectorAll\(MODAL\)\)\) return;/, "Escape closes the card over a menu or a dialog, or after something else took it");
  assert.match(effect, /if \(!\(e\.target instanceof Element && e\.target\.closest\("\.lc-pin"\)\)\) return;/, "Escape outside the card, in a shell or the message box, closes the card");
  assert.match(session, /const toggleDetails = \(\) => toggleCard\(dock\.open, thread\.id\);/, "its toggle doesn't put it away");
  // The card is the thread's own child, before the stage that steps away over the whole window.
  const thread = span(session, '<section ref={threadRef} className="lc-thread"', "</section>");
  assert.ok(thread.indexOf('<aside className="lc-pin"') >= 0 && thread.indexOf('<aside className="lc-pin"') < thread.indexOf('<div className="lc-stage"'));
});

/* ---------- Topic 3: the start page is the + menu laid open ---------- */

const IDS = ["side", "browser", "design", "terminal", "files", "changes", "pr", "linked", "device", "agents"];
const LABEL: Record<string, string> = { agents: "Agents", pr: "Pull request", design: "Design", device: "Device", changes: "Changes", files: "Files", browser: "Browser" };
const input = (o: Partial<StartInput> = {}): StartInput => ({ ids: IDS, labelOf: (id) => LABEL[id] ?? id, now: { agents: false, pr: false, canvas: false, device: false }, changes: { files: 0, added: 0, removed: 0 }, servers: [], thread: {}, worked: 0, apps: [], ...o });

test("The start page lists what + lists in its order, with More laid open, and every surface's row ends in that surface's key", () => {
  const page = startPage(input({ now: { agents: true, pr: false, canvas: false, device: false }, worked: 3 }));
  assert.deepEqual(page.here.map((r) => r.title), ["Changes", "Files", "Browser", "New side chat", "New terminal"]);
  assert.deepEqual(page.session.map((r) => r.id), ["agents"]);
  // More is what + keeps under More, in its order, each pressing as its row there does.
  const { more } = surfaceRows(IDS, { agents: true, pr: false, canvas: false, device: false, open: [] });
  assert.deepEqual(page.more.map((r) => r.id), more, "the start page's More is not +'s");
  assert.deepEqual(page.more.map((r) => r.title), ["Pull request", "Design", "Device"]);
  for (const r of page.more) assert.deepEqual(r.pick, pickOf(r.id));
  // Each surface's row names its surface's key; an app and New add-on have none.
  for (const r of [...page.here, ...page.session, ...page.more]) assert.equal(r.key, r.id, `${r.title} doesn't end in its key`);
  for (const r of page.apps) assert.equal(r.key, undefined);
  // The agents row shows what +'s shows, with its fact; the mode is said to a screen reader.
  assert.deepEqual([page.session[0].note, page.session[0].end, page.session[0].name], [undefined, { kind: "agents", n: 3, working: false }, "Agents, Subagents, 3 worked"]);
  const start = app("PanelStart.tsx");
  assert.match(start, /\{page\.more\.length > 0 && <Group label="More" rows=\{page\.more\} press=\{press\} \/>\}/);
  assert.match(start, /\{r\.key && keys\(`surface\.\$\{r\.key\}`\) && \(\s*<span className="lc-start-key" aria-hidden>\s*\{keys\(`surface\.\$\{r\.key\}`\)\}/, "a row doesn't end in its key");
});

test("+ opens on the start page's rows, each surface ending in its key with its tick after it, New side chat is the bubble in both, and + itself is Open a tab", () => {
  const sw = app("Switcher.tsx");
  const list = span(sw, "function SurfaceList(", "function Listens(");
  assert.match(list, /end=\{keyEnd\(id\)\}/, "a surface's row doesn't end in its key");
  assert.match(list, /<Row title="New side chat" icon=\{<SIDE_ICON size=\{14\} \/>\}[^\n]*end=\{keyEnd\("side"\)\}/);
  assert.match(list, /<Row title="New terminal" icon=\{<I\.terminal size=\{14\} \/>\} end=\{keyEnd\("terminal"\)\}/);
  assert.match(sw, /export const SIDE_ICON = I\.comment;/, "New side chat is not the bubble");
  assert.match(app("PanelStart.tsx"), /const ICON: Record<string, \(p: \{ size\?: number \}\) => ReactNode> = \{ side: SIDE_ICON, terminal: I\.terminal \};/, "the start page draws New side chat with another icon than +");
  assert.match(sw, /<Pop label="Open a tab" menu[^\n]*triggerAttrs=\{\{ title: "Open a tab" \}\}/);
  assert.match(sw, /export const keyEnd = \(id: string\) => \{\s*const k = keys\(`surface\.\$\{id\}`\);\s*return k \? \(\s*<span className="lc-key-end">\s*<Kbd>\{k\}<\/Kbd>/);
  // The tick ends every picked row, a keyed one too: one column to look down (every pop-up in one shape, 2026-12-25).
  assert.doesNotMatch(app("dock.css"), /\.lc-row-on \{\s*order:/, "the tick comes before the key");
});

test("The panel has a key of its own, ⌥⌘\\, that nothing else uses, matched by the key's place since ⌥ makes it «, and Show and Hide the panel name it", () => {
  const keymap = app("keymap.ts");
  assert.match(keymap, /\{ id: "panel", label: "Show or hide the panel", group: "In a session", keys: \["mod\+alt\+\\\\"\], when: "session" \}/);
  assert.equal((keymap.match(/mod\+alt\+\\\\/g) ?? []).length, 1, "another command has ⌥⌘\\");
  // A Mac types « for ⌥\: the key is matched by its place, as letters are.
  assert.match(keymap, /const PLACES: Record<string, string> = \{ Backslash: "\\\\" \};/);
  assert.match(keymap, /: \(PLACES\[e\.code\] \?\? e\.key\.toLowerCase\(\)\);/, "the backslash is matched by what ⌥ types");
  const session = app("Session.tsx");
  assert.match(session, /if \(is\(e, "panel"\)\) return void \(e\.preventDefault\(\), !e\.repeat && setDock\(\(d\) => \(d\.open \? hideDock\(d\) : showDock\(d\)\)\)\);/, "the key doesn't show or hide the panel");
  const sw = app("Switcher.tsx");
  assert.match(sw, /aria-label="Show the panel" title=\{tip\("Show the panel", "panel"\)\}/);
  assert.match(sw, /aria-label="Hide the panel" title=\{tip\("Hide the panel", "panel"\)\}/);
});

test("An app's tile on the start page keeps letters at 11, the app's floor, not 9", () => {
  const tile = rule(app("dock.css"), ".lc-start-tile");
  assert.equal(value(tile, "font-size"), "var(--lc-t-tag)");
  assert.match(app("app.css"), /--lc-t-tag: 11px;/);
});

/* ---------- Topic 4: empty surfaces ---------- */

test("An empty surface draws no bar: Pull request's and Files' Look again is the note's own button, and the Browser keeps its bar to type an address in", () => {
  const pr = app("Pr.tsx");
  assert.match(pr, /if \(!st \|\| st\.gh !== "ready"\) return !st \? <SurfaceNote icon=\{<I\.pr size=\{20\} \/>\} title="Asking GitHub" \/> : <GhNote gh=\{st\.gh\} detail=\{st\.detail\} onRetry=\{again\} \/>;/, "Pull request's empty state has a bar, or its note no Look again");
  assert.doesNotMatch(pr, /<PaneHead tools=\{lookAgain\} \/>/, "Pull request still draws a bar with only a refresh");
  const files = app("Files.tsx");
  const empty = span(files, "if (tree && !tree.length && !err && !sel)", "const copy =");
  assert.doesNotMatch(empty, /\{head\}/, "an empty folder still draws Files' bar");
  assert.match(empty, /action=\{<PaneButton onClick=\{\(\) => setTreeTick\(\(n\) => n \+ 1\)\}>Look again<\/PaneButton>\}/);
  // The Browser's empty state keeps its bar: typing an address is how it fills.
  assert.match(span(app("Browser.tsx"), "if (!target) {", "return (\n    <div className=\"lc-br\">"), /\{head\}\s*<SurfaceNote/);
  // A note's action is plain; the red is a surface's one main action (Install it, Commit).
  assert.match(app("Device.tsx"), /action=\{<PaneButton onClick=\{\(\) => void load\(\)\}>Look again<\/PaneButton>\}/);
});

test("Every empty note in the panel starts on one line, 38% down the surface's room, in board 1's empty state type", () => {
  const css = app("app.css");
  assert.equal(value(rule(css, ".lc-surface > .lc-panel-empty"), "flex-direction"), "column");
  assert.equal(value(rule(css, ".lc-surface > .lc-panel-empty::before"), "flex"), "0 1 38%", "a note is centred, so notes of other heights start on other lines");
  assert.equal(value(rule(css, ".lc-panel .lc-panel-empty b"), "font-size"), "var(--lc-t-ui)");
  assert.equal(value(rule(css, ".lc-panel .lc-panel-empty p"), "font-size"), "var(--lc-t-meta)");
  assert.equal(value(rule(css, ".lc-panel .lc-panel-empty :is(.lc-pane-btn, .lc-btn)"), "height"), "32px");
  // Its one action is the neutral pill since the lit sheets (2026-12-12), from pane.css; the second wash it wore is gone.
  assert.equal(value(rule(css, ".lc-panel .lc-panel-empty .lc-pane-btn:not([data-ink])"), "background"), undefined);
  assert.equal(value(rule(app("pane.css"), ".lc-pane-btn"), "box-shadow"), "var(--lc-pill-shadow)");
});

test("A surface's one main action is ink in a panel and on Security's pages, and in Settings it takes the action colour, as its switches do", () => {
  // It was the red primary until 2026-12-23.
  const b = rule(app("pane.css"), ".lc-pane-btn[data-ink]");
  assert.equal(value(b, "background"), "var(--l-ink)");
  assert.equal(value(b, "color"), "var(--lc-paper)");
  // Security sets the colour on its buttons, never on a page: a message box there keeps its red Send.
  assert.match(app("security/security.css"), /:is\(\.ls-page, \.lf-x, \.lsc-scan, \.lsc-found\) \.lc-btn:is\([^{]*\) \{\s*--lc-act: var\(--l-ink\);/);
  // The approved boards of 2026-12-25 draw Settings' one main button in the action colour.
  assert.doesNotMatch(app("settings.css"), /--lc-act:/);
  assert.match(app("settings/parts.tsx"), /data-kind=\{danger \? "danger" : main \? "accent" : "box"\}/);
});

test("Agents' tasks name who took each in plain grey words, on This session's left edge", () => {
  const crew = app("crew.css");
  const own = rule(crew, ".lc-cr-own");
  assert.equal(value(own, "background"), undefined, "the role is still a chip");
  assert.equal(value(own, "border-radius"), undefined);
  assert.equal(value(own, "color"), "var(--l-ink-3)");
  // This session's PaneRows sit 8 out and 8 in, so their icons are on the column's edge; a task's icon is there too.
  assert.equal(value(rule(crew, ".lc-cr .lc-pane-row"), "margin"), "0 -8px");
  assert.equal(value(rule(crew, ".lc-cr-task"), "padding"), "0");
  assert.equal(value(rule(crew, ".lc-cr-task"), "min-height"), "30px");
});

test("The terminal row says its folder in the row's 12 sans, not the shell's mono", () => {
  assert.equal(value(rule(app("surfaces.css"), ".lc-below-tools .lc-term-where"), "font-family"), "inherit");
});

/* ---------- Topic 5: Changes, Files and the Browser show what they say ---------- */

const who = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
const git = async (cwd: string, ...args: string[]) => {
  const r = await run("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, env: { ...process.env, ...who } });
  assert.equal(r.code, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
};
const info = (id: ProviderInfo["id"], models: string[]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: models.map((m) => ({ id: m, label: m, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true } });

test("Changes before any turn shows the working tree's own lines against the last commit, the edits and a new file alike", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-panel-wt-")));
  await git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "tides.js"), "one\ntwo\nthree\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  // Edited and added by hand, with no turn behind them: what Changes counts as "+N −N" before any checkpoint.
  writeFileSync(join(dir, "tides.js"), "one\n2\nthree\nfour\n");
  writeFileSync(join(dir, "SECURITY.md"), "# Security\n");
  const store = new Store(realpathSync(mkdtempSync(join(tmpdir(), "lc-panel-wt-home-"))));
  store.putProject({ id: "p", name: "p", path: dir, git: true, createdAt: Date.now() });
  const env = { PATH: "/usr/bin:/bin", ...who };
  const runtime = new Runtime(store, env);
  runtime.providerInfo = [info("claude", ["claude-opus-5-5"])];
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  const t = (await api.call("thread.create", { projectId: "p", agent: "@claude:claude-opus-5-5", review: false })) as Thread;
  const d = (await api.call("checkpoint.diff", { threadId: t.id, itemId: "worktree" })) as { files: FileDiff[]; total: number };
  const byPath = new Map(d.files.map((f) => [f.path, f]));
  assert.equal(d.total, 2, "the working tree's two files aren't both there");
  assert.equal(byPath.get("tides.js")?.before, "one\ntwo\nthree\n", "the edit isn't against the last commit");
  assert.equal(byPath.get("tides.js")?.after, "one\n2\nthree\nfour\n");
  assert.equal(byPath.get("SECURITY.md")?.status, "added", "a new file isn't said as added");
  assert.equal(byPath.get("SECURITY.md")?.after, "# Security\n");
  // The folder itself is left as it was: the diff is read, nothing is committed or staged.
  assert.deepEqual((await git(dir, "status", "--porcelain")).split("\n").filter(Boolean).sort(), [" M tides.js", "?? SECURITY.md"]);
});

test("Changes asks for the working tree's diff when no turn has changed a file, draws it in the turn's own view, and says Open in Files where it can't", () => {
  const review = app("Review.tsx");
  assert.match(review, /void rpc\("checkpoint\.diff", \{ threadId: thread\.id, itemId: cps\.length \? pick : "worktree" \}\)/);
  const wt = span(review, "const wtFiles = wtStatus?.changes ?? [];", "<PaneFoot say=");
  assert.match(wt, /shown\.map\(\(p\) => \{[\s\S]*?<FileBody key=\{p\.file\.path\}/, "the working tree's files aren't drawn as a turn's are");
  assert.match(wt, /<PaneButton onClick=\{inFiles\}>\s*Open in Files\s*<I\.chevR size=\{12\} \/>/, "a row that can't show its lines doesn't say where it goes");
});

test("Files wraps long lines under Changes' one switch, so turning it off in one turns it off in both", () => {
  const pane = app("Pane.tsx");
  assert.match(pane, /const WRAP_KEY = "lc:review:wrap";/, "the switch isn't kept where Changes kept it");
  assert.match(pane, /const flip = \(v: boolean\) => \{\s*wordWrite\(localStorage, WRAP_KEY, v \? "1" : "0"\);\s*for \(const f of wrapHeard\) f\(v\);/, "a flip in one doesn't reach the other");
  assert.match(app("Review.tsx"), /const \[wrap, setWrap\] = useWrap\(\);/);
  const files = app("Files.tsx");
  assert.match(files, /const \[wrap, setWrap\] = useWrap\(\);/);
  assert.match(files, /\{asSource && <WrapTool on=\{wrap\} onFlip=\{setWrap\} \/>\}/, "Files' strip has no wrap switch");
  assert.match(files, /<pre ref=\{at\} className="lc-code-view" data-wrap=\{wrap \|\| undefined\}>/);
  const css = app("surfaces.css");
  assert.equal(value(rule(css, ".lc-code-view[data-wrap] .lc-cl-t"), "white-space"), "pre-wrap");
  assert.equal(value(rule(css, ".lc-code-view[data-wrap]"), "min-width"), "0");
});

test("The Browser opens at the panel's width at its own pixels, Desktop is one pick away, and the menu says the scale a page is really drawn at", () => {
  // Panel width: as wide as the stage, at the page's zoom only.
  assert.deepEqual(panelBox(1), { fit: 1, scale: 1, style: { width: "100%", height: "100%" } });
  assert.deepEqual(panelBox(1.25).style, { width: "100%", height: "100%", zoom: 1.25 });
  // Desktop in a 500px stage lays out 1280 and is drawn at 39%, and says so.
  assert.equal(scaleWord(frameBox(null, 1, 500).scale), "39%");
  assert.equal(scaleWord(frameBox(null, 1, DESKTOP).scale), "100%");
  const browser = app("Browser.tsx");
  assert.match(browser, /const \[width, setWidth\] = useState<Width>\("panel"\);/, "the Browser doesn't open at the panel's width");
  assert.match(browser, /const \{ fit, scale, style: box \} = width === "panel" \? panelBox\(zoom\) : frameBox\(w, zoom, room\);/);
  assert.match(browser, /value=\{fit < 1 \? `\$\{WIDTH_WORD\[width\]\} · \$\{scaleWord\(scale\)\}` : WIDTH_WORD\[width\]\}/, "Width doesn't say Desktop's scale");
  assert.match(browser, /<SubMenu title="Zoom" icon=\{<I\.search size=\{14\} \/>\} value=\{scaleWord\(scale\)\}/, "Zoom says 100% for a page drawn at 39%");
  assert.match(browser, /\(\["panel", "desktop", "tablet", "phone"\] as const\)/);
  assert.match(browser, /panel: "Panel width"/);
  assert.match(app("surfaces.css"), /\.lc-br-stage:is\(\[data-width="panel"\], \[data-width="desktop"\]\) \.lc-br-zoom \{/, "the page at the panel's width is drawn as a card");
});

test("The address list puts this session's servers first, says when none listens, and keeps other apps' ports behind one row", () => {
  const ports = [
    { port: 3000, web: true, owner: null, process: "another app" },
    { port: 5173, web: true, owner: "session" as const, process: "node" },
    { port: 9229, web: false, owner: "project" as const, process: "node" },
    { port: 4000, web: true, owner: "session" as const, process: "node" },
  ];
  // A launch.json server's own port is the Dev servers group's, not listed twice.
  assert.deepEqual(sessionPorts(ports, [{ status: "running", at: 4000 }]).map((p) => p.port), [5173, 9229]);
  assert.deepEqual(sessionPorts(ports, [{ status: "stopped", at: 4000 }]).map((p) => p.port), [5173, 4000, 9229]);
  assert.deepEqual(elsewhere(ports).map((p) => p.port), [3000]);
  const list = span(app("Browser.tsx"), "function AddressList(", "function ServerDown(");
  const order = ['tip="Servers come from .claude/launch.json and what this session starts.">This session</PanelHead>', 'title="No server listening yet"', "Dev servers\n", "<PanelHead>Pages in this folder</PanelHead>", '<SubMenu title="Other ports"'];
  order.reduce((was, s) => {
    const i = list.indexOf(s);
    assert.ok(i > was, `${s} is out of place in the address list`);
    return i;
  }, -1);
  assert.doesNotMatch(list, /Elsewhere on/, "other apps' ports are still rows of their own");
});
