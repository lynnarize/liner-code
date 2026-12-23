/*
  The message box, its asks, the model picker and the box's menus after the 2026-12-04 polish (the QA audit's CHAT-04 to
  CHAT-52 in the composer): how each is drawn, read from the stylesheets and the source as written, and Steer offered only
  while the running tool can take a message mid-turn, as the engine does it. Run with
  `node --test engine/test/polish-composer.test.ts`.
*/
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { providers, Runtime } from "../src/runtime.ts";
import type { Provider, ProviderSession } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/${file}`, import.meta.url), "utf8");
const code = (file: string) => src(`app/${file}`);
const sheet = (file: string) => src(`app/${file}`).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const one = (css: string, selector: string, property: string) => {
  const found = blocks(css, selector).map((b) => value(b, property)).filter((v) => v !== undefined);
  return found[found.length - 1];
};
const appSheets = () => {
  const root = new URL("../../ui/src/app/", import.meta.url);
  const files: URL[] = [];
  const walk = (d: URL) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = new URL(e.name + (e.isDirectory() ? "/" : ""), d); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".css")) files.push(p); } };
  walk(root);
  return files;
};

/* The box. */

test("The message box sits flat on the sheet: the card's fill and its 0.5px ring, no shadow or blur of its own, and no lift left for anything to use", () => {
  const css = sheet("app.css");
  // One card (2026-12-14): the tray is the card; the field and its controls (.lc-card) are its last part, 16 in.
  assert.equal(value(blocks(css, ".lc-tray")[0], "background"), "var(--lc-card)", "the box isn't the card's fill");
  assert.equal(value(blocks(css, ".lc-tray")[0], "box-shadow"), "var(--lc-tray-ring, var(--lc-card-ring))", "the box has a shadow, not just its ring");
  assert.equal(value(blocks(css, ".lc-card")[0], "padding"), "12px 10px 10px 16px", "the box's words don't start 16 in");
  for (const sel of [".lc-tray", ".lc-card"]) assert.equal(value(blocks(css, sel)[0], "backdrop-filter"), undefined, "the box blurs what is under it by default");
  // Glass is the person's own choice (Settings › Appearance): only its Tinted and Clear looks see through.
  for (const [sel, body] of [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]] as const)) {
    if (/\.lc-(card|tray)\b/.test(sel) && /backdrop-filter/.test(body)) assert.match(sel, /data-composer="(tinted|clear)"/, `${sel} blurs the box without the person asking`);
  }
  for (const file of appSheets()) assert.doesNotMatch(readFileSync(file, "utf8"), /--lc-raise/, `${file.pathname.split("/app/")[1]} still uses the box's old lift`);
  // An ask docked in the box has no edge of its own: the card round it waits in its amber edge only, no shadow beside it.
  assert.equal(value(blocks(sheet("surfaces.css"), ".lc-dask")[0], "box-shadow"), undefined, "the ask draws an edge of its own inside the card");
  let edge = value(blocks(css, ".lc-tray:has(> .lc-tray-head > .lc-dask)")[0] ?? "", "--lc-tray-ring") ?? "";
  while (/\([^()]*\)/.test(edge)) edge = edge.replace(/\([^()]*\)/g, "");
  assert.equal(edge, "0 0 0 0.5px color-mix", "the waiting card has a shadow beside its edge");
  // In the Design dock the tray is the one card floating on the canvas; the box in it draws no edge of its own.
  assert.equal(blocks(css, ".ld-dock .lc-card").length, 0, "the dock still undoes an edge the field no longer has");
  assert.match(blocks(sheet("design/design-face.css"), ".ld-dock .lc-tray").map((b) => value(b, "box-shadow")).join(" "), /var\(--lc-float-shadow\)/, "the Design dock doesn't float as one card");
});

test("Send is 28 square at the row corner with no bevel or glow: quiet and aria-disabled while the box is empty, the action colour once there is something to send", () => {
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-send", "width"), "28px");
  assert.equal(one(css, ".lc-send", "height"), "28px");
  assert.equal(one(css, ".lc-send", "border-radius"), "var(--lc-r-row)");
  assert.equal(one(css, ".lc-send", "background"), "var(--l-wash)", "an empty box's Send isn't quiet");
  assert.equal(one(css, ".lc-send", "color"), "var(--l-ink-3)");
  assert.match(css, /\.lc-send:is\(\[data-ready\], \[data-stop\]\) \{[^}]*background: var\(--lc-act\);/, "Send with something to send isn't the action colour");
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/\.lc-send\b/.test(m[1])) assert.doesNotMatch(m[2], /box-shadow:[^;]*inset|drop-shadow|box-shadow:[^;]*\d+px \d+px [1-9]/, `${m[1].trim()} gives Send a bevel or a glow`);
  assert.match(code("ui.tsx"), /aria-disabled=\{\(!stopping && !\(ready && !disabled\)\) \|\| undefined\}/, "an empty box's Send doesn't say it does nothing yet");
});

/* Steer. */

test("Steer is offered only while the running tool can take a message mid-turn, and in Steer the box says what Steer does", () => {
  const composer = code("Composer.tsx");
  assert.match(composer, /const canSteer = turning && Boolean\(thread\?\.steers\);/, "the box offers Steer whatever the tool");
  assert.match(composer, /const steerNote = !bot && !editing && !handed\.length && canSteer && \(/, "the Queue and Steer switch shows for a tool that can't steer");
  assert.match(composer, /onSend=\{\(\) => void send\(enterMode\)\}/, "Send steers into a tool that can't take it");
  assert.match(composer, /"Write to steer: read at the turn's next step"/, "in Steer the box doesn't say what Steer does");
  // The switch is a 28 track holding 24 buttons, as the app's segmented controls are.
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-seg", "height"), "28px");
  assert.equal(one(css, ".lc-seg > .lc-seg-b[aria-pressed]", "height"), "24px");
});

const info = (id: ProviderInfo["id"], models: string[]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: models.map((m) => ({ id: m, label: m, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true } });
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 300 && !ok(); i++) await tick();
  assert.ok(ok(), what);
}
/** A tool whose first turn runs until let go; `steer` is what it does with a message mid-turn, none for a tool that can't take one. */
function tool(steer?: (text: string) => boolean) {
  const sent: string[] = [];
  const steered: string[] = [];
  let release = () => {};
  const p: Provider = {
    id: "claude",
    detect: async () => info("claude", []),
    open: () =>
      ({
        close: () => {},
        ...(steer ? { steer: async (text: string) => (steered.push(text), steer(text)) } : {}),
        turn: async (text: string) => {
          sent.push(text);
          if (sent.length === 1) await new Promise<void>((r) => (release = r));
        },
      }) as unknown as ProviderSession,
  };
  const saved = providers.claude;
  providers.claude = p;
  return { sent, steered, release: () => release(), restore: () => (providers.claude = saved) };
}
function session() {
  const home = mkdtempSync(join(tmpdir(), "lc-polish-composer-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-polish-composer-dir-")), git: false, createdAt: Date.now() });
  const t: Thread = { id: "t", projectId: "p", title: "Work", agent: "forge", status: "idle", access: "ask", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() };
  store.putThread(t);
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = [info("claude", ["claude-opus-5-5"])];
  return { store, runtime, home };
}

test("A tool that takes a steer is said to while its turn runs, a steer goes into that turn rather than the queue, and once the turn ends nothing offers Steer", async () => {
  const t = tool(() => true);
  try {
    const { store, runtime } = session();
    const first = runtime.send("t", "first");
    await until(() => t.sent.length === 1, "the turn runs");
    await until(() => store.thread("t").steers === true, "the box isn't told the tool can steer");
    await runtime.send("t", "only the tests", "steer");
    assert.equal(t.steered.length, 1, "the steer didn't reach the turn");
    assert.equal(store.thread("t").queue?.length ?? 0, 0, "a steer the tool took waits in the queue too");
    t.release();
    await first;
    await until(() => !runtime.isRunning("t"), "the turn ends");
    assert.equal(store.thread("t").steers, undefined, "a session with no turn running still offers Steer");
  } finally {
    t.restore();
  }
});

test("A steer to a tool that can't take one mid-turn waits in the queue marked so, a plain queued message isn't, and a new engine offers Steer nowhere", async () => {
  const t = tool();
  try {
    const { store, runtime, home } = session();
    const first = runtime.send("t", "first");
    await until(() => t.sent.length === 1, "the turn runs");
    await tick(30);
    assert.notEqual(store.thread("t").steers, true, "the box offers Steer for a tool that can't take one");
    await runtime.send("t", "only the tests", "steer");
    await runtime.send("t", "and then the docs");
    const queue = store.thread("t").queue ?? [];
    assert.equal(queue.length, 2);
    assert.equal(queue[0].unsteered, true, "the steer that couldn't go in doesn't say why it waits");
    assert.equal(queue[1].unsteered, undefined, "a message queued on purpose says it couldn't steer");
    // A steer saved while a turn ran is gone with that turn when the engine starts again.
    store.patchThread("t", { steers: true });
    store.flush();
    assert.equal(new Store(home).thread("t").steers, undefined, "a new engine offers Steer on a session with no turn running");
    t.release();
    await first;
  } finally {
    t.restore();
  }
});

test("A steer the tool turned down waits in the queue saying so, as one it has no way to take does", async () => {
  const t = tool(() => false);
  try {
    const { store, runtime } = session();
    const first = runtime.send("t", "first");
    await until(() => store.thread("t").steers === true, "the tool can steer");
    await runtime.send("t", "only the tests", "steer");
    assert.equal(store.thread("t").queue?.[0]?.unsteered, true, "a refused steer waits without saying why");
    t.release();
    await first;
  } finally {
    t.restore();
  }
});

test("A queued steer the tool couldn't take says so on its row, an edited row is marked by its fainter words and its pressed Edit, and Send now is a small app button", () => {
  const composer = code("Composer.tsx");
  assert.match(composer, /\{q\.unsteered && \(\s*<span className="lc-queued-why"[^>]*>\s*\{toolName\} can't take a message mid-turn: queued\s*<\/span>/, "the row doesn't say why the steer waits");
  assert.doesNotMatch(composer, /lc-queued-tag|>Editing</, "a queued message being edited is announced twice");
  assert.match(composer, /\{!\(busy && q\.once\) && \(!busy \|\| thread\?\.steers\) && !q\.offline && \(\s*<button type="button" className="lc-btn l-focus" data-size="sm" title=\{busy \? "Steer it into this turn now" : "Send it now"\} onClick=\{\(\) => sendNow\(q\)\}>\s*Send now/, "Send now isn't the app's small button, or offers a steer the tool can't take");
  const css = sheet("app.css");
  // A head row inside the box's card since One card (2026-12-14): a wash on the row would poke out past the card's corner, so
  // the row being edited keeps the card's fill, its words go fainter (they are in the box now) and its Edit stays pressed.
  assert.equal(one(css, ".lc-queued-row[data-editing]", "background"), undefined, "the row being edited paints a wash inside the card");
  assert.equal(one(css, ".lc-queued-row[data-editing]", "box-shadow"), undefined, "the row being edited glows");
  assert.equal(one(css, ".lc-queued-row[data-editing] .lc-queued-t", "color"), "var(--l-ink-5)", "the row being edited doesn't step back");
  assert.match(code("Composer.tsx"), /aria-label="Edit" aria-pressed=\{editing\?\.id === q\.id\}/, "the row's Edit doesn't say it is pressed");
  assert.equal(one(css, '.lc-queued-row[data-editing] .lc-ib[aria-pressed="true"]', "background"), "var(--l-wash-2)", "the row's pressed Edit isn't on the second wash");
  assert.equal(blocks(css, ".lc-queued-now").length, 0, "Send now's own look is left behind");
});

/* The rows over the field. */

test("The rows over the field are parts of the box's card at 13px, with no corner, fill or edge of their own", () => {
  // Its commit row is gone (the owner, 2026-12-05); since One card (2026-12-14) the rows it still carries sit inside the card.
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-tray-head", "border-radius"), undefined, "the rows are a tab with round top corners again");
  assert.equal(one(css, ".lc-tray-head", "background"), undefined);
  assert.equal(one(css, ".lc-tray-head", "box-shadow"), undefined);
  assert.equal(one(css, ".lc-trow", "font-size"), "13px");
});

/* The ask. */

test("The ask has no Say something else, shows its arrow only when there is a way to say yes for longer, and its answers are the app's 28 buttons on the box's text edge", () => {
  const ask = code("Ask.tsx");
  assert.doesNotMatch(ask, /Say something else|lc-dask-say/, "the ask repeats what the box under it says");
  // One grant has a button of its own that says it all, so the arrow is for what the buttons don't say: this turn, several, a skill's folder.
  assert.match(ask, /export const hasWays = \(it: Ask\) => offersTurn\(it\) \|\| \(it\.grants\?\.length \?\? 0\) > 1 \|\| Boolean\(it\.grants\?\.some\(\(g\) => g\.kind === "skill"\)\);/);
  assert.match(ask, /\{!high && hasWays\(it\) \? \(\s*<span className="lc-dask-split">/, "the arrow shows with nothing to offer but Allow again");
  const ways = ask.slice(ask.indexOf("function Ways("), ask.indexOf("export const hasWays"));
  assert.doesNotMatch(ways, /no longer asks about|<Sep \/>/, "the ask's menu still holds what the session no longer asks about");
  const dock = ask.slice(ask.indexOf("export function AskDock("));
  assert.doesNotMatch(dock, /lc-dask-run|lc-dask-ghost/, "an answer has a look of its own");
  // One main answer each way: Allow (with its arrow or alone) while you choose, Send it back while you write.
  assert.equal((dock.match(/className="lc-btn l-focus" data-kind="accent"/g) ?? []).length, 3, "Allow and Send it back aren't the one main button");
  // No is one press since the redesign, with the box's words if there are any; writing in the box still sends it back with them.
  assert.match(dock, /data-kind="plain" \{\.\.\.press\(answers\[no\]\)\}>\s*\{letter\(no\)\}\s*\{NO_WORD\}/);
  assert.match(dock, /, dock\.sendBack\];/, "Don't allow isn't the last answer, or drops the box's words");
  assert.match(dock, /triggerClass="lc-btn lc-dask-arrow" triggerAttrs=\{\{ "data-kind": "accent" \}\}/, "the arrow isn't the red button's other half");
  const css = sheet("surfaces.css");
  assert.equal(one(css, ".lc-dask-top", "padding"), "12px 16px 4px", "the ask's head isn't on the box's text edge");
  assert.equal(one(css, ".lc-dask-body", "padding"), "0 16px 10px");
  // The foot row of the box's card (One card, 2026-12-14): its note from the 16 edge, its buttons 8 from the card's edges.
  assert.equal(one(css, ".lc-dask-acts", "padding"), "0 8px 8px 16px");
  assert.equal(one(css, ".lc-dask-h", "font-size"), "14px", "the ask's head is between the text sizes");
  assert.equal(blocks(css, ".lc-dask-run").length, 0, "the old white button is left behind");
  // The Security face's question card stands in the same 16.
  assert.equal(one(sheet("security/scan.css"), ".lsc-ask > .lc-dask-h", "padding"), "2px 16px 6px");
});

test("What this session no longer asks about opens from the access menu, beside the levels its grants are exceptions to", () => {
  const composer = code("Composer.tsx");
  assert.match(composer, /import \{ Rules, type BoxAsk \} from "\.\/Ask";/);
  const menu = composer.slice(composer.indexOf("function AccessMenu("));
  assert.match(menu.slice(0, menu.indexOf("\n}\n")), /<Rules threadId=\{threadId\} back="Back to the permissions"[\s\S]*<Row title="What this session no longer asks about"/);
  assert.match(composer, /<AccessMenu threadId=\{variant === "session" \? thread\?\.id : undefined\}>/, "Home's box offers a session's grants");
  // In the menu's place, not a menu's item: its Forget is a plain button.
  assert.doesNotMatch(code("Ask.tsx"), /lc-dask-forget l-focus" role="menuitem"/);
});

test("Each access level keeps one icon everywhere, Manual's lock and the Reviewer's shield, bare at 14 in the menu and on the ask's line", () => {
  const composer = code("Composer.tsx");
  // A leaf of its own since the review round, so the ask and the message box don't import each other for it.
  assert.match(code("access-icons.ts"), /ACCESS_ICONS: Record<Access, \(p: \{ size\?: number \}\) => ReactNode> = \{[^}]*ask: I\.lock,[^}]*review: I\.shield,/);
  const ask = code("Ask.tsx");
  assert.doesNotMatch(ask, /level: <I\.shield/, "the ask draws the Reviewer's shield for every level");
  assert.match(ask, /const LevelIcon = ACCESS_ICONS\[dock\.access\] \?\? I\.shield;/);
  assert.match(ask, /\{why\.kind === "level" \? <LevelIcon size=\{14\} \/> : WHY_ICON\[why\.kind\]\}/);
  assert.match(ask, /access: accessOf\(thread\.access\)\.id,/);
  const rows = composer.slice(composer.indexOf("export function PermissionRows("));
  assert.doesNotMatch(rows, /lc-perm-tile/, "a level's icon sits on a tile");
  assert.equal(blocks(sheet("app.css"), ".lc-perm-tile").length, 0);
});

test("The access menu shows each keyed level's number, keeps the tick in a column of its own, and gives Full access a line of what it does", () => {
  const composer = code("Composer.tsx");
  const rows = composer.slice(composer.indexOf("export function PermissionRows("), composer.indexOf("function AccessMenu("));
  assert.match(rows, /\{levels\.length > 1 && <span className="lc-perm-k" aria-hidden>\{i \+ 1\}<\/span>\}/, "a level doesn't show its key");
  assert.equal((rows.match(/\{tick\((l|apart)\.id\)\}/g) ?? []).length, 2, "a row draws its tick in its own place");
  assert.match(rows, /<b>\{apart\.label\}<\/b>\s*<small>\{noteOf\(apart\)\}<\/small>/, "Full access says nothing of what it does");
  assert.doesNotMatch(rows, /Enable/);
  assert.match(rows, /<MenuFoot>\{`1 to \$\{levels\.length\} picks a level while this is open`\}<\/MenuFoot>/);
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-perm-r", "grid-template-columns"), "14px minmax(0, 1fr) auto 16px", "the tick's column comes and goes");
  assert.equal(one(css, ".lc-perm-tick", "grid-column"), "4");
  assert.equal(one(css, ".lc-perm-r", "border-radius"), "var(--lc-r-row)");
});

/* The box's menus and chips. */

test("The + menu and the / and @ lists are one menu shape: the menu corner, rows at the menu row's corner lit as every menu's are, 14px icons 8 from the words, all starting on the box's edge", () => {
  const css = sheet("app.css");
  // A row is 8 alone; in a menu, 4 in from its 16, a menu row's 12 (One card, 2026-12-14).
  assert.equal(one(css, ".lc-row", "border-radius"), "var(--lc-r-row)", "a row isn't at the row corner");
  assert.equal(one(css, ".l-pop.lc-pop-panel .lc-row", "border-radius"), "var(--lc-r-menu-row)", "a menu row isn't 12 inside the menu's 16");
  assert.equal(one(css, ".lc-mention", "border-radius"), "var(--lc-r-menu)");
  assert.equal(one(css, ".lc-mention", "left"), "0", "the list stands in from the box's edge");
  assert.equal(one(css, ".lc-mention", "max-width"), "100%");
  assert.equal(one(sheet("surfaces.css"), '.lc-mention[aria-label="Commands"]', "right"), "0");
  assert.equal(one(css, ".lc-mention-row", "border-radius"), "var(--lc-r-menu-row)");
  assert.equal(one(css, ".lc-mention-row", "gap"), "8px");
  assert.equal(one(css, ".lc-mention-row > svg", "width"), "14px");
  assert.equal(one(css, ".lc-mention-row > svg", "color"), "var(--lc-icon)", "the list's icons aren't the menus' grey");
  // One lit row in every menu (the review round, 2026-12-04): the menu's highlight, not the second wash a picked thing wears.
  assert.equal(one(css, '.lc-mention-row[aria-selected="true"]', "background"), "var(--lc-menu-hl)");
  assert.equal(blocks(css, ".lc-plus-menu .lc-row:focus-visible").length + blocks(css, ".lc-plus-menu .lc-row:hover:not([data-danger]):not(:disabled)").length, 0, "the + menu lights its rows apart from every other menu");
  assert.equal(one(css, ".lc-row:focus-visible", "background"), "var(--lc-menu-hl)");
  assert.equal(one(sheet("surfaces.css"), '.lc-mention-row[data-kind="@"] .lc-mention-n', "font-size"), "13px", "a file's name is smaller than the menu rows'");
  const composer = code("Composer.tsx");
  assert.match(composer, /width=\{272\} out=\{10\} triggerClass="lc-plus-b"/, "the + menu starts at the +, 10 in from the box's edge");
  // The list opens with its first row lit.
  assert.equal((composer.match(/setHl\(0\);/g) ?? []).length >= 3, true);
});

test("A file in the box is its one chip: the wash with no ring, the row corner, 28 high, a 20px cross in the third ink and a picture's thumb 2 in on every side", () => {
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-file-chip", "background"), "var(--l-wash)");
  assert.equal(one(css, ".lc-file-chip", "box-shadow"), undefined, "the file chip keeps a ring");
  assert.equal(one(css, ".lc-file-chip", "border-radius"), "var(--lc-r-row)");
  assert.equal(one(css, ".lc-file-chip", "height"), "28px");
  assert.equal(one(css, ".lc-file-chip > svg", "color"), "var(--l-ink-3)");
  assert.equal(one(css, ".lc-file-chip button", "width"), "20px");
  assert.equal(one(css, ".lc-file-chip button", "height"), "20px");
  assert.equal(one(css, ".lc-file-chip button", "border-radius"), "4px");
  assert.equal(one(css, ".lc-file-chip button", "color"), "var(--l-ink-3)");
  assert.equal(one(css, ".lc-plus-chip > button", "width"), one(css, ".lc-file-chip button", "width"), "the two chips' crosses differ");
  assert.equal(one(sheet("models.css"), ".lc-file-chip[data-image]", "padding-left"), "2px");
  assert.equal(one(sheet("models.css"), ".lc-file-thumb", "height"), "24px");
});

test("Where the session runs reads as words under the box, starting on its text edge, while the context's share stays a button", () => {
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-under", "padding"), "4px 12px 0 16px");
  assert.equal(one(css, ".lc-under-u", "padding"), "0 6px 0 0", "where it runs is inset as a button is");
  assert.equal(one(css, ".lc-under-u", "border-radius"), undefined, "where it runs has a button's corner");
  assert.equal(one(css, ".lc-under-b", "padding"), "0 6px");
  assert.match(code("Composer.tsx"), /<span className="lc-under-at" title=\{thread\.worktree/, "where it runs became a button");
});

/* The model picker. */

test("The model picker shows the tool picked on the second wash, has 28px square rail buttons and 14px icons, and is only as tall as its rows", () => {
  const css = sheet("models.css");
  assert.equal(one(css, ".lc-pk-tool", "width"), "28px");
  assert.equal(one(css, ".lc-pk-tool", "height"), "28px");
  assert.equal(one(css, ".lc-pk-tool", "border-radius"), "var(--lc-r-row)");
  assert.equal(one(css, '.lc-pk-tool[aria-pressed="true"]', "background"), "var(--l-wash-2)", "the tool picked is on the card's own fill");
  assert.equal(one(css, '.lc-pk-tool[aria-pressed="true"]', "color"), "var(--l-ink)");
  assert.equal(one(css, '.lc-pk-tool:hover:not([aria-pressed="true"])', "background"), "var(--l-wash)", "a hover is louder than the pick");
  assert.equal(one(css, ".lc-pk-mid", "height"), undefined, "the list keeps one height whatever it holds");
  assert.equal(one(css, ".lc-pk-mid", "max-height"), "var(--lc-pk-tall)");
  assert.equal(one(css, ".lc-pk[data-side] .lc-pk-rail", "height"), undefined, "the rail holds the card at its full height");
  assert.equal(one(css, ".lc-pk", "--lc-pk-r"), "var(--lc-r-row)");
  const models = code("Models.tsx");
  const rail = models.slice(models.indexOf("function ToolRail("), models.indexOf("function ToolRail(") + 2000);
  assert.doesNotMatch(rail, /size=\{16\}/, "a rail mark is drawn at 16");
  assert.match(models, /label=\{form \? "Find a model to lead" : tool \? `Find in \$\{tool\.label\}` : "Find a model"\} icon=\{paired && leading \? 0 : 14\} autoFocus/, "Find's icon is 16");
  const composer = code("Composer.tsx");
  assert.match(composer, /icon: <I\.group size=\{14\} \/>,\s*on: agentsOn,/);
  assert.match(composer, /\{way === "demo" && <I\.check size=\{14\} className="lc-who-tick" \/>\}/, "the Demo run's tick is 16");
});

test("Your agents in the picker is a list of its own with no back row and no search: the rail is its way back", () => {
  const models = code("Models.tsx");
  assert.match(models, /else if \(placeOpen\) body = placeOpen\.body;/);
  assert.doesNotMatch(models, /<BackRow name=\{placeOpen\.label\}/, "your agents has a way back besides the rail");
  assert.match(models, /\) : placeOpen \? \(\s*(?:\/\/[^\n]*\n\s*)*<div className="lc-pk-top" data-place>\s*<span className="lc-pk-top-t">\{placeOpen\.label\}<\/span>/, "your agents has Find over it");
});

test("Fusion's card names both models at 500, labels every line in the small grey and draws every line 28 high; an empty session shows the chosen model's mark", () => {
  const composer = code("Composer.tsx");
  assert.match(composer, /<span className="lc-who-row-t lc-pk-name">\{label\(side\)\}<\/span>/);
  assert.match(composer, /<span className="lc-pk-k lc-pk-how">How it works<\/span>/, "How it works is a label of its own look");
  const css = sheet("models.css");
  assert.equal(one(css, ".lc-who-row-t.lc-pk-name", "font-weight"), "500");
  assert.equal(one(css, ".lc-pk-k", "font-size"), "12px");
  assert.equal(one(css, ".lc-pk-k", "color"), "var(--l-ink-3)");
  assert.equal(one(css, ".lc-pk-det[data-pair] .lc-pk-fl", "min-height"), "28px", "Fusion's effort lines are shorter than its rows");
  // Its rows are the card's whole content since 2026-12-23, with no list over them.
  assert.match(code("Models.tsx"), /className="lc-pk-det lc-pk-form" data-pair role="group" aria-label="Fusion">\{details!\(toLead\)\}</);
  const fresh = code("Session.tsx").slice(code("Session.tsx").indexOf('<div className="lc-fresh">'));
  assert.match(fresh.slice(0, 600), /thread\.agent\.startsWith\("@"\) \? \(\s*<span className="lc-disc"[^>]*>\s*<ModelMark kind=\{markOf\(coder\.model\)\} size=\{20\} \/>/, "an empty session shows a glyph, not the model's mark");
});
