/*
  The title on top of each list beside the rail, the one View menu, and the rows a list set to Compact or with some of its parts off has
  (2026-12-28). What is kept and how high a row is are view-settings.ts, the order of bots list-rules.ts and which forks show
  side-folders.ts, which plain Node runs; the rows are drawn from Code's own list (sidebar-load.ts); the rest is read as written.
  Run with `node --test engine/test/tab-titles.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot } from "../../contracts/src/index.ts";
import { botList, sortBots } from "../../ui/src/app/bots/list-rules.ts";
import { NEW_NAME, RAIL_PLACES } from "../../ui/src/app/rail-rules.ts";
import { folderOrder, forksKept, nameOrder, withoutForks } from "../../ui/src/app/side-folders.ts";
import { partsOf, rowHeight, rowLines, rowLooks, ROWS_KEY, shows, type RowLook } from "../../ui/src/app/view-settings.ts";
import { anyModal, butList, butPages } from "../../ui/src/app/menu-keys.ts";
import { drawList, session } from "./sidebar-load.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const css = read("tab-title.css").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (sheet: string, selector: string) => {
  const at = sheet.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `no ${selector} rule`);
  return sheet.slice(at, sheet.indexOf("}", at));
};
const store = (kept: Record<string, string> = {}) => ({ kept, getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => void (kept[k] = v) });
const WHOLE: RowLook = { compact: false, hid: [] };

/* ---------- What is kept ---------- */

test("A list nobody changed is drawn as it always was: every part on a row, and a bot's row without a time", () => {
  const looks = rowLooks(() => store());
  for (const place of ["code", "design", "security"] as const) assert.deepEqual(looks.get(place), WHOLE);
  assert.deepEqual(looks.get("bots"), { compact: false, hid: ["when"] });
  assert.equal(looks.same(), false);
});

test("Each list keeps its own rows, and what is kept comes back in the next window", () => {
  const s = store();
  const looks = rowLooks(() => s);
  looks.set("code", { compact: true });
  looks.set("design", { hid: ["maker"] });
  assert.deepEqual(looks.get("security"), WHOLE);
  const next = rowLooks(() => s);
  assert.deepEqual([next.get("code").compact, next.get("design").hid, next.get("bots").compact], [true, ["maker"], false]);
});

test("With Same in every tab on, all four lists take the one it was turned on in and follow every change; off, that one stays and the others go back to their own", () => {
  const looks = rowLooks(() => store());
  looks.set("design", { hid: ["maker"] });
  looks.set("code", { compact: true });
  looks.setSame("code", true);
  for (const place of RAIL_PLACES) assert.deepEqual(looks.get(place), { compact: true, hid: [] }, place);
  looks.set("bots", { hid: ["doing"] });
  for (const place of RAIL_PLACES) assert.deepEqual(looks.get(place), { compact: true, hid: ["doing"] }, place);
  looks.setSame("bots", false);
  assert.deepEqual(looks.get("bots"), { compact: true, hid: ["doing"] });
  assert.deepEqual(looks.get("code"), { compact: true, hid: [] });
  assert.deepEqual(looks.get("design"), { compact: false, hid: ["maker"] });
});

test("Anything unreadable in the kept choice is left for the default, and a store that throws is not an error", () => {
  for (const bad of ["no", "{}", '{"same":true}', '{"same":false,"all":{"compact":false,"hid":["dots"]},"own":{}}', '{"same":false,"all":{"compact":false,"hid":[]},"own":{"code":3}}']) assert.deepEqual(rowLooks(() => store({ [ROWS_KEY]: bad })).get("code"), WHOLE, bad);
  const shut = rowLooks(() => { throw new Error("private window"); });
  assert.deepEqual(shut.get("code"), WHOLE);
  shut.set("code", { compact: true });
  assert.equal(shut.get("code").compact, true, "the choice doesn't last until the window closes");
});

test("The same object is given until the choice changes, so a row redraws for its own news alone", () => {
  const looks = rowLooks(() => store());
  let heard = 0;
  const off = looks.on(() => heard++);
  const before = looks.get("code");
  assert.equal(looks.get("code"), before);
  looks.set("design", { compact: true });
  assert.equal(looks.get("code"), before);
  assert.equal(heard, 1);
  off();
  looks.set("code", { compact: true });
  assert.equal(heard, 1);
});

test("Shown on a row offers only what changes something: a bot has no model to show, and a compact row no line for what it is doing", () => {
  assert.deepEqual(partsOf("code", WHOLE), ["when", "doing", "maker"]);
  assert.deepEqual(partsOf("bots", WHOLE), ["when", "doing"]);
  assert.deepEqual(partsOf("security", { compact: true }), ["when", "maker"]);
  assert.equal(shows({ hid: ["when"] }, "when"), false);
});

/* ---------- The rows ---------- */

test("A row's lines go by the list's choices, and the height a list counts with is the one the stylesheets give it", () => {
  const compact = { compact: true, hid: [] }, bare: RowLook = { compact: false, hid: ["doing"] };
  assert.deepEqual([rowLines(WHOLE, { project: false, asks: false }).lines, rowLines(WHOLE, { project: true, asks: false }).lines], [2, 3]);
  assert.deepEqual([rowLines(compact, { project: false, asks: false }).lines, rowLines(compact, { project: true, asks: false }).lines], [1, 1]);
  assert.deepEqual([rowLines(bare, { project: false, asks: false }), rowLines(bare, { project: true, asks: false })], [{ lines: 1, bare: true }, { lines: 2, bare: true }]);
  const app = read("app.css");
  const high = (sheet: string, selector: string) => Number(rule(sheet, selector).match(/[\s;{]height: (\d+)px/)?.[1]);
  assert.equal(rowHeight(WHOLE, false), high(app, ".lc-sb-ln-p"));
  assert.equal(rowHeight(WHOLE, true), high(app, '.lc-sb-ln[data-lines="3"] > .lc-sb-ln-p'));
  for (const project of [false, true]) assert.equal(rowHeight(compact, project), high(css, '.lc-sb-ln[data-lines="1"] > .lc-sb-ln-p'));
  assert.equal(rowHeight(bare, false), high(css, '.lc-sb-ln[data-lines="1"][data-bare] > .lc-sb-ln-p'));
  assert.equal(rowHeight(bare, true), high(css, '.lc-sb-ln[data-lines="2"][data-bare] > .lc-sb-ln-p'));
});

const at = (html: string, part: string) => html.includes(`class="${part}"`);
test("A compact row is one line with its mark, its name, its logo and its time, and what it is doing is still said to a screen reader", async () => {
  const threads = [session("rests"), session("works", { status: "running", doing: { text: "Editing 3 files", at: 1 } as never }), session("news", { unread: true })];
  const { rows } = await drawList({ threads }, {}, { compact: true });
  for (const id of ["rests", "works", "news"]) {
    assert.match(rows[id], /data-lines="1"/, id);
    assert.ok(at(rows[id], "lc-sb-ln-t") && at(rows[id], "lc-sb-ln-by") && at(rows[id], "lc-sb-ln-at") && !at(rows[id], "lc-sb-ln-s"), id);
  }
  assert.match(rows.works, /class="lc-sb-ln-ic"><span class="lc-sign" data-s="working"/);
  assert.match(rows.works, /aria-description="Editing 3 files"/);
  assert.match(rows.news, /class="lc-sb-ln-ic"><span class="lc-sign" data-s="fresh"/);
  assert.match(rows.rests, /class="lc-sb-ln-ic"><i class="lc-sb-dot"/);
  // A list nobody changed has the line, as before.
  const whole = await drawList({ threads });
  assert.match(whole.rows.works, /data-lines="2"/);
  assert.match(whole.rows.works, /class="lc-sb-ln-w"[^>]*>Editing 3 files</);
});

test("A row that asks you something keeps its words in every list, so an answer is never offered without its question", async () => {
  const asks = [session("asks", { status: "waiting", unread: true })];
  for (const look of [{ compact: true }, { hid: ["doing"] }]) {
    const { rows } = await drawList({ threads: asks }, {}, look);
    assert.match(rows.asks, /data-lines="2"/);
    assert.ok(at(rows.asks, "lc-sb-ln-w"), "its words are gone");
  }
});

test("In one flat compact list a row says its project by the project's icon and name, and a pinned one still says it is pinned with the times off", async () => {
  const threads = [session("a"), session("b", { pinned: true })];
  const { rows } = await drawList({ threads }, { "lc:sb-group": "none" }, { compact: true, hid: ["when"] });
  assert.match(rows.a, /class="lc-sb-ln-in" role="img" aria-label="foreshore"/);
  assert.ok(!at(rows.a, "lc-sb-ln-at") && at(rows.b, "lc-sb-ln-at"));
});

test("Each part of a row goes when it is turned off", async () => {
  const threads = [session("s")];
  for (const [part, box] of [["when", "lc-sb-ln-at"], ["maker", "lc-sb-ln-by"], ["doing", "lc-sb-ln-w"]] as const) {
    // Its folder open, as a folder with nothing live is folded until you open it.
    const drawn = async (hid: string[]) => (await drawList({ threads }, { "lc:sb-open": '["p"]' }, { hid })).rows.s;
    assert.ok(at(await drawn([]), box), `${part} isn't there to begin with`);
    assert.ok(!at(await drawn([part]), box), `${part} is still there`);
  }
});

/* ---------- Orders and forks ---------- */

test("Sorted by name, sessions and their folders go by their names, 10 after 9 and capitals no different, with what needs you still first while that is on", async () => {
  assert.deepEqual(["b 10", "B 9", "a"].sort(nameOrder), ["a", "B 9", "b 10"]);
  const f = (name: string, last: number, live = false) => ({ id: name, name, createdAt: 0, last, live });
  assert.deepEqual(folderOrder([f("Tide", 9), f("harbor", 1), f("Zed", 0, true)], true).map((x) => x.id), ["Zed", "harbor", "Tide"]);
  assert.deepEqual(folderOrder([f("Tide", 9), f("harbor", 1)]).map((x) => x.id), ["Tide", "harbor"]);
  const { parts } = await drawList({ threads: [session("Step 10"), session("step 9", { updatedAt: 5 }), session("Ask", { status: "waiting", unread: true, updatedAt: 1 })] }, { "lc:sb-order": "name" });
  assert.deepEqual(parts.foreshore, ["Ask", "step 9", "Step 10"]);
});

test("With Show forks off a fork leaves the list, but never one that is live or in use, which comes up in its parent's place", async () => {
  const forks = new Map([["a", [{ id: "b" }, { id: "c" }]], ["b", [{ id: "d" }]]]);
  assert.deepEqual(forksKept("a", forks, () => false), []);
  assert.deepEqual(forksKept("a", forks, (t) => t.id === "d" || t.id === "c").map((t) => t.id), ["d", "c"]);
  assert.deepEqual(withoutForks([{ id: "a" }, { id: "b", forkOf: "a" }, { id: "x", forkOf: "gone" }], () => false).map((t) => t.id), ["a", "x"]);
  const threads = [session("own"), session("still", { forkOf: "own" }), session("runs", { forkOf: "own", status: "running" })];
  assert.deepEqual((await drawList({ threads }, { "lc:sb-forks": "off" })).parts.foreshore.sort(), ["own", "runs"]);
  assert.deepEqual((await drawList({ threads })).parts.foreshore.sort(), ["own", "runs", "still"]);
});

test("Your bots stay in the order they always had until you sort them, and then the main one still leads the pinned", () => {
  const bot = (id: string, name: string, more: Partial<Bot> = {}) => ({ id, name, threadId: `t-${id}`, ...more }) as Bot;
  const bots = [bot("1", "Quill"), bot("2", "Cove", { main: true }), bot("3", "gull 10"), bot("4", "Gull 9")];
  const last: Record<string, number> = { "1": 5, "3": 9 };
  const when = (b: Bot) => last[b.id];
  assert.deepEqual(sortBots(bots, "added", when).map((b) => b.id), ["1", "2", "3", "4"]);
  assert.deepEqual(sortBots(bots, "wrote", when).map((b) => b.id), ["3", "1", "2", "4"]);
  assert.deepEqual(sortBots(bots, "name", when).map((b) => b.id), ["2", "4", "3", "1"]);
  const chats = ["1", "2"].map((id) => session(`t-${id}`, { bot: id, pinned: true }));
  const list = botList({ bots, chats, folders: [], tasks: [], plans: [], threads: [], talks: [], routines: [], sorted: (bs) => sortBots(bs, "wrote", when) }, { none: false, hidden: true });
  assert.deepEqual(list.pins.map((b) => b.id), ["2", "1"]);
  assert.deepEqual(list.parts[0].bots.map((b) => b.id), ["3", "4"]);
});

/* ---------- The title ---------- */

test("Every list has a title with View and ···, and in Bots, Design and Security the + is New, with its name, its key and its page lit", () => {
  const title = read("TabTitle.tsx");
  assert.deepEqual(RAIL_PLACES.map((p) => NEW_NAME[p]), ["New session", "New bot", "New design", "New check"]);
  assert.match(title, /data-hint="new" aria-label=\{NEW_NAME\[place\]\} aria-current=\{make\.on \? "page" : undefined\} title=\{newTip\(place\)\} onClick=\{make\.onClick\}/);
  const side = read("Sidebar.tsx");
  assert.match(side, /<TabTitle place="bots" make=\{make\}>/);
  assert.match(side, /<TitledList key=\{place\} place=\{place\} make=\{make\}>/);
  // Sessions has its row for that, so its title has no +.
  assert.match(side, /<TabTitle place="code" away=\{awayTitle\}>/);
  for (const [file, place] of [["Sidebar.tsx", "code"], ["Sidebar.tsx", "bots"], ["design/Drawer.tsx", "design"], ["security/Side.tsx", "security"]]) assert.match(read(file), new RegExp(`<ViewMenu\\s+place="${place}"`), `${place} has no View`);
  // The menu of all your bots is one list, for the title's ···, the rail's right-click and ⌘K.
  assert.match(side, /botsMenu\(\{ bots, pause, onNewGroup \}\)\.map/);
  // No squares stand for anything here.
  // No title has a squares icon (the owner, 2026-12-28: "delete this", in Bots and in Design). It is on the View menu's Group row alone, as drawn.
  for (const f of ["TabTitle.tsx", "ViewMenu.tsx", "Sidebar.tsx", "design/Drawer.tsx", "security/Side.tsx"]) assert.doesNotMatch(read(f).replaceAll('<PickRow title="Group" icon={<N.tiles size={16} />}', ""), /[IN]\.(?:tiles|guide)\b/, f);
});

test("Escape in the filter of Design or Security gives the keyboard to View, which opened it, as the field goes", () => {
  assert.match(read("ViewMenu.tsx"), /export const toView = \(\) => document\.querySelector<HTMLElement>\("\.lc-lt-view"\)\?\.focus\(/);
  for (const f of ["design/Drawer.tsx", "security/Side.tsx"]) assert.match(read(f), /=== "Escape" && \([^\n]*, toView\(\)\)\}/, f);
});

test("The title is 36 high in the title's type with buttons of 30 and icons of 18, and its middle is the rail's first icon's", () => {
  const box = rule(css, ".lc-lt");
  assert.match(box, /height: 36px;/);
  assert.match(rule(css, ".lc-lt-n"), /font-size: var\(--lc-t-title\);\s*font-weight: 600;/);
  assert.match(rule(css, ".lc-lt .lc-lt-b"), /width: 30px;\s*height: 30px;/);
  assert.match(rule(css, ".lc-lt .lc-lt-b > svg"), /width: 18px;/);
  // The rail starts right under the top row with buttons of 40; the list starts 2 over it.
  const top = (sheet: string, sel: string) => Number(rule(sheet, sel).match(/top: calc\(var\(--lc-top-at\) \+ var\(--lc-top-row\)(?: ([+-] \d+)px)?\)/)![1]?.replace(" ", "") ?? 0);
  const over = Number(box.match(/margin: (\d+)px 0;/)![1]);
  assert.equal(top(read("app.css"), ".lc-list") + over + 18, top(read("rail.css"), ".lc-rail") + 20);
});

test("A list that loads by itself has its title at once, and puts its View, its ··· and the put-away list that is open on it", () => {
  const title = read("TabTitle.tsx");
  assert.match(title, /return host\?\.ends \? createPortal\(children, host\.ends\) : null;/);
  assert.match(read("security/Side.tsx"), /<TitleEnds away=\{put\}>/);
  assert.match(read("security/Side.tsx"), /const put: Away \| undefined = showArchived \? \{ name: "Archived", count: archivedCount, back: "Back to scans and fixes"/);
  assert.match(read("design/Drawer.tsx"), /<TitleEnds>/);
});

test("While a list is open over the page ⌘N and ⌘1 to ⌘9 are its own and shut it, a menu opened from it holds them, and every other key waits as before", () => {
  const el = (is: string) => ({ matches: (s: string) => s === is, closest: () => null });
  const list = el(".lc-list"), menu = el(".l-pop");
  assert.equal(anyModal(butList([list])), false, "the list holds its own keys");
  assert.equal(anyModal(butList([list, menu])), true, "a menu over the list lets its keys through");
  assert.equal(anyModal(butPages([list])), true, "the page behind the list takes keys");
  const app = read("App.tsx");
  assert.match(app, /const LIST_KEYS = \["new", "sidebar"\];/);
  assert.match(app, /if \(\(LIST_KEYS\.includes\(name\) \? heldOverList\(\) : hasOpenModal\(\)\) &&/);
  assert.match(app, /if \(name === "new"\) newThing\(pop \?\? getPlace\(\)\);/);
  const digits = app.slice(app.indexOf("const n = [1, 2, 3, 4, 5, 6, 7, 8, 9]"), app.indexOf('window.addEventListener("keydown", onKey);', app.indexOf("const n = [1, 2, 3, 4, 5, 6, 7, 8, 9]")));
  assert.match(digits, /if \(!n \|\| e\.defaultPrevented \|\| heldOverList\(\)\) return;/);
  assert.match(digits, /setPop\(null\);\s*\};\s*$/, "a row opened by its number leaves the list over the page");
});

test("What a memo of the list goes by is one length whatever is switched, so Show forks logs no error", () => {
  assert.doesNotMatch(read("Sidebar.tsx"), /\}, \[[^\]\n]*\.\.\./, "a dependency list is spread, so its length changes");
});
