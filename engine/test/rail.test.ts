/*
  The rail at the window's left edge and the lists beside it (the redesign, 22 December 2026): which list a page belongs to, what
  finished there while you were elsewhere, what Inbox's icon says, the round "next that needs you" goes, the
  width kept from before there was a rail, the keys that show while ⌘ is held, and what a session's row says. The rules run
  under plain Node (rail-rules.ts, side-folders.ts, side-width.ts); how they are drawn is read from the source.
  Run with `node --test engine/test/rail.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot, BotGroup, BotServer, ServerBot, Thread } from "../../contracts/src/index.ts";
import { askingChats, helpPage, inboxWords, nextNeeding, placeNews, placeOfPage, placeSays, railPlaces, trayOf } from "../../ui/src/app/rail-rules.ts";
import { countNeedsYou } from "../../ui/src/app/inbox-list.ts";
import { thereWaits } from "../../ui/src/app/bots/server-page.ts";
import { markStateOf, saysNothing } from "../../ui/src/app/session-state.ts";
import { botDoes, hereIs, rowLine, ROWS_SHOWN, shownRows } from "../../ui/src/app/side-folders.ts";
import { OLD_SIDE_KEY, SIDE_KEY, sideRead } from "../../ui/src/app/side-width.ts";
import { TINT_C, TINT_HUES } from "../../ui/src/app/project-tint.ts";

const read = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const bare = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, "");
const app = read("App.tsx");
const side = read("Sidebar.tsx");
const rail = read("Rail.tsx");
const css = bare("app.css");
const railCss = bare("rail.css");
const block = (sheet: string, sel: string) => {
  const m = sheet.match(new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`));
  assert.ok(m, `no rule for ${sel}`);
  return m[1];
};
const t = (id: string, o: Partial<Thread> = {}) => ({ id, projectId: "p", title: id, agent: "@claude:x", status: "done", access: "ask", turns: 2, createdAt: 1, updatedAt: 1, ...o }) as unknown as Thread;

/* ---------- The list and the page ---------- */

test("A page has one place, and pages of no place leave the open list alone", () => {
  assert.equal(placeOfPage("code", "home"), "code");
  assert.equal(placeOfPage("code", "session"), "code");
  assert.equal(placeOfPage("code", "compare"), "code");
  assert.equal(placeOfPage("design", "home"), "design", "Design Home is Liner Design's own page");
  assert.equal(placeOfPage("security", "session"), "security");
  assert.equal(placeOfPage("code", "bot"), "bots");
  assert.equal(placeOfPage("code", "group"), "bots");
  assert.equal(placeOfPage("design", "firstbot"), "bots", "the page that wakes your first bot leaves another place's list lit");
  for (const k of ["library", "inbox", "usage", "addons", "app", "routines"]) assert.equal(placeOfPage("code", k), undefined, `${k} took the list with it`);
});

test("Opening something takes the list to its place, and pressing an icon of the rail changes the list alone", () => {
  // setView, Back and Forward follow; a page that goes by itself (setViewNow alone) doesn't move the list you look at.
  assert.match(app, /const follow = \(v: View\) => \{\s*const to = placeOfPage\(getFace\(\), v\.kind, botsShown\(getState\(\)\.settings\)\);\s*if \(to\) setPlace\(to\);\s*setPop\(null\);\s*\};/);
  assert.match(app, /if \(typeof next !== "function"\) follow\(next\);/);
  assert.match(app, /follow\(v\);\s*setViewNow\(v\);\s*\};\s*const goBack = /, "Back leaves the list behind the page");
  const press = app.slice(app.indexOf("const openPlace = "), app.indexOf("const leaveFirst = "));
  assert.match(press, /if \(sidebar\) setPlace\(at\);\s*else setPop\(\(was\) => \(was === at \? null : at\)\);/);
  assert.doesNotMatch(press, /setView|toFace|go\(/, "pressing an icon leaves the page");
  // The one page an icon opens and leaves is the first-time one (step 2b): with no bot, Bots has nothing else to show, and Home goes back to your session.
  assert.match(press, /if \(at === "bots" && noBots && view\.kind !== "firstbot"\) return sidebar && setPlace\(at\), goFirst\(\);/);
  assert.match(press, /if \(at === "code" && sidebar && view\.kind === "firstbot"\) leaveFirst\(\);/);
  // A face asked for by name brings its list (⌥⌘E, ⌘K, Liner opens in).
  assert.match(read("face.ts"), /export function setFace\(next: Face\) \{\s*setPlace\(next\);/);
});

test("Something opened from another face is what shows, not the other face's view of what was on screen", () => {
  // Before the rail a session picked in ⌘K from Liner Design was followed by the open design's own session, which replaced it.
  assert.match(app, /const toFace = \(to: Face\) => \{\s*if \(getFace\(\) !== to\) chosen\.current = true;\s*setFace\(to\);/);
  assert.match(app, /const picked = chosen\.current;\s*chosen\.current = false;\s*if \(was === face \|\| !ready \|\| picked\) return;/);
  const go = app.slice(app.indexOf("  const go = (v: View) => {"), app.indexOf("  const openSession = ("));
  assert.doesNotMatch(go, /[^o]setFace\(/, "a session, a bot or Home is opened as a plain change of face");
  assert.match(go, /if \(v\.kind === "home" && getFace\(\) !== "code"\) toFace\("code"\);/);
  // A design or a check pressed in its list goes to its face; one that finishes opening by itself later does not take you there.
  assert.match(app, /else if \(pressedList\.current\.face === to && Date\.now\(\) - pressedList\.current\.at < PRESS_MS\) toFace\(to\);/);
});

test("⌘N and the card on top make the open list's own thing, and ⌘1 to ⌘9 open the open list's rows", () => {
  assert.match(app, /if \(name === "new"\) newThing\(pop \?\? getPlace\(\)\);/);
  assert.match(app, /if \(at === "code"\) return newSession\(\);\s*if \(at === "bots"\) return setPop\(null\), setBotDialog\(\{\}\);\s*if \(!leaveBotSettings\(\)\) return;\s*toFace\(at\);\s*if \(at === "design"\) openLibrary\("top"\);/);
  assert.match(app, /querySelectorAll<HTMLElement>\("\.lc-list :is\(\[data-row\], \[data-bot\], \[data-group\]\)"\)/);
  assert.match(app, /if \(row\.dataset\.designTab \|\| row\.dataset\.bot \|\| row\.dataset\.group\) row\.click\(\);/);
});

test("Only the open place's list is mounted, and Design's and Security's load as you reach for each the first time", () => {
  assert.match(side, /place === "code" \? \(\s*<SessionList /);
  assert.match(side, /\{place === "design" \? p\.design : p\.security\}/);
  assert.match(app, /const DesignDrawer = DesignList\.View;/);
  assert.match(app, /const SecuritySide = SecurityList\.View;/);
  // Asked for as the pointer or the keyboard comes to the icon: on the press the list stood empty for a third of a second.
  assert.match(app, /const nearPlace = \(at: RailPlace\) => void \(at === "design" \? DesignList\.fetch\(\) : at === "security" \? SecurityList\.fetch\(\) : undefined\)\?\.catch\(/);
  assert.match(app, /onNear: nearPlace,/);
  assert.match(rail, /onPointerEnter: \(\) => p\.onNear\(k\),\s*onFocus: \(\) => p\.onNear\(k\),/);
  // One part in both places: beside the rail and as a pop-up.
  assert.equal(side.split("<SessionList ").length - 1, 1);
  assert.equal(side.split("<BotsPane ").length - 1, 1);
});

/* ---------- No list floats ---------- */

test("Pointing at the rail opens nothing: no list floats over the page, and only a press shows one", () => {
  // Home's and Bots' lists floated as you pointed at their icons until the owner asked for it to go (2026-12-23).
  for (const [name, text] of Object.entries({ app, side, rail, rules: read("rail-rules.ts"), css: read("app.css"), railCss: read("rail.css"), list: read("bots/BotList.tsx") })) assert.doesNotMatch(text, /usePeek|keepsPeek|PEEK_|lc-peek\b|data-as="peek"|floating=|!floating/, `${name} still knows the floating list`);
  // It only has the list's code fetched (nearPlace, checked above), which shows nothing.
  assert.deepEqual(rail.match(/onPointerEnter[^\n]*/g), ["onPointerEnter: () => p.onNear(k),"]);
});

test("A pop-up takes the keyboard: focus goes in, Escape gives it back to the icon, and a press outside closes it", () => {
  const pop = side.slice(side.indexOf("function useListPop("), side.indexOf("/** Your bots under the New bot card"));
  assert.match(pop, /\?\? el\?\.querySelector<HTMLElement>\("\.lc-new, \.lc-lt-new"\)\)\?\.focus\(/);
  assert.match(pop, /e\.key !== "Escape" \|\| e\.defaultPrevented/);
  assert.match(pop, /icon\(\)\?\.focus\(/);
  assert.match(pop, /shut\.current\(null\)/);
  assert.match(side, /inert=\{!p\.shown && p\.pop === null\}/, "a hidden list can still be tabbed into");
});

test("Home and Bots tell a screen reader what finished while you were elsewhere, never what asks you, works, or was put away", () => {
  const news = (id: string, o: Partial<Thread> = {}) => t(id, { unread: true, ...o });
  const bot = (id: string, threadId: string, o: Partial<Bot> = {}) => ({ id, threadId, ...o }) as unknown as Bot;
  const threads = [news("a"), t("read"), news("runs", { status: "running" }), news("asks", { status: "waiting" }), news("settled", { done: true }), news("gone", { archived: true }), news("later", { snoozedUntil: 5000 }), news("work", { work: { botId: "b" } } as unknown as Partial<Thread>)];
  assert.equal(placeNews({ threads, chats: [], bots: [], now: 1000 }).code, 2, "the answer and the bot's work, whose rows wear the blue dot");
  const chats = [news("c1"), news("c2", { status: "waiting" }), news("c3", { status: "running" }), t("c4"), news("c5"), news("c6")];
  const bots = [bot("1", "c1"), bot("2", "c2"), bot("3", "c3"), bot("4", "c4"), bot("5", "c5", { retired: 1 } as unknown as Partial<Bot>), bot("6", "c6")];
  assert.equal(placeNews({ threads: [], chats, bots, asking: new Set(["c6"]) }).bots, 1);
  // What a server's list gives, as the page reads it: a bot that wrote, one that asks, and one with nothing to say.
  const far = (id: string, o: object) => ({ id, name: id, face: {}, ...o }) as unknown as ServerBot;
  const there = thereWaits({ servers: [{ id: "s", name: "harbor" }] as unknown as BotServer[], serverBots: { s: [far("wrote", { now: "idle", unread: true }), far("asks", { now: "needs", unread: true }), far("still", { now: "idle" })] }, serverLinks: { s: { state: "connected" } } });
  assert.equal(placeNews({ threads: [], chats: [], bots: [], there }).bots, 1, "a bot on your server that answered isn't news");
  // One you hid is out of sight on purpose: Inbox has its row.
  assert.equal(placeNews({ threads: [], chats, bots: [bot("6", "c6", { hidden: true })] }).bots, 0);
  const hid = (on: string) => placeNews({ threads: [], chats: [], bots: [bot("wrote", "t", { hidden: true, lives: { on } } as unknown as Partial<Bot>)], there }).bots;
  assert.equal(hid("s"), 0);
  assert.equal(hid("other"), 1, "a second server's bot of the same id has a row of its own");
  assert.equal(placeSays("code", 0), "Home, your sessions");
  assert.equal(placeSays("bots", 2), "Bots, 2 finished");
  assert.match(rail, /say: placeSays\(k, k === "code" \? done\.code : k === "bots" \? done\.bots : 0\)/);
  assert.match(app, /done: railDone,/);
});

test("A finished session you have opened shows no tick: ⌘K draws no sign for it, and its row says the computer it is on", () => {
  assert.equal(saysNothing(markStateOf(t("a"))), true);
  assert.equal(saysNothing(markStateOf(t("a", { pr: { number: 4, url: "u", state: "OPEN", checks: { state: "passed" } } } as unknown as Partial<Thread>))), true, "checks that passed");
  for (const o of [{ unread: true }, { status: "running" }, { status: "waiting", unread: true }, { status: "error" }, { status: "limited" }, { stopped: true }] as Partial<Thread>[]) assert.equal(saysNothing(markStateOf(t("a", o))), false, JSON.stringify(o));
  assert.deepEqual(rowLine(t("a"), { text: "Finished" }, { busy: false, mark: markStateOf(t("a")), here: "This computer" }), { sign: "here", text: "This computer" });
  // A window that shows a server's engine names the server, with a server's sign, on the row and on its hover card alike.
  const mac = { place: "", servers: [] };
  assert.deepEqual(hereIs(mac, "Lin's Mac"), { name: "Lin's Mac", onServer: false });
  assert.deepEqual(hereIs({ ...mac, server: { name: "ubuntu" }, place: "s", servers: [{ id: "s", name: "harbor" }] }, "Lin's Mac"), { name: "harbor", onServer: true });
  assert.deepEqual(rowLine(t("a"), { text: "Finished" }, { busy: false, mark: markStateOf(t("a")), here: "harbor", onServer: true }), { sign: "there", text: "harbor" });
  const side = read("Sidebar.tsx");
  assert.match(side, /const rests = useEngine\(\(s\) => hereIs\(s, window\.__LINER__\?\.machine\)\.name\);/, "the row says another place than its card");
  assert.match(side, /const rests = hereIs\(getState\(\), window\.__LINER__\?\.machine\);/);
  assert.match(side, /title=\{t\.remote \? remoteIn\(getState\(\), t\) : rests\.name\} icon=\{t\.remote \|\| rests\.onServer \?/);
  assert.match(read("SideList.tsx"), /if \(saysNothing\(mark\)\) return null;/, "⌘K still shows the tick the list has dropped");
});

/* ---------- The rail ---------- */

test("The rail holds Home, Bots, Design and Security, then your apps, and at its foot the Library, Inbox, plan usage and you", () => {
  assert.match(read("rail-rules.ts"), /export const RAIL_PLACES: readonly RailPlace\[\] = \["code", "bots", "design", "security"\];/);
  const order = ["railPlaces(showBots).map", "apps.map(", 'key: "routines"', 'key: "library"', 'key: "inbox"', "<RailUsage ", "<You "].map((x) => rail.indexOf(x));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), order.join());
  assert.match(rail, /a\.panel\?\.place === "page" && a\.enabled && !a\.removed/);
  assert.match(rail, /\{ROUTINES_ON && icon\(/, "Routines shows while it is switched off");
  // Every icon has a name, and says which is open.
  assert.match(rail, /aria-label=\{o\.say \?\? o\.name\} aria-current=\{o\.on \? \(o\.page \? "page" : "true"\) : undefined\}/);
  assert.match(block(railCss, ".lc-rail-b"), /width: 40px;\s*height: 40px;/);
  assert.match(block(railCss, ".lc-rail-b > svg"), /width: 22px;\s*height: 22px;/);
});

test("Inbox's name says how many sessions and bots need you, by the same count as its own Needs you tab", () => {
  assert.equal(inboxWords(0, false), "Inbox");
  assert.equal(inboxWords(1, false), "Inbox, 1 needs you");
  assert.equal(inboxWords(3, true), "Inbox, 3 need you");
  assert.equal(inboxWords(0, true), "Inbox, something there needs you");
  assert.match(app, /const railNeeds = useMemo\(\(\) => countNeedsYou\(\{ threads, chats, bots, botTasks, botPlans, botTalks, botRoutines, botGroups, there \}\)/);
  assert.match(rail, /key: "inbox", name: inbox,/);
  assert.match(rail, /key: "library", name: libraryNew \? `Library, \$\{newWords\(libraryNew\)\}` : "Library"/);
});

test("No icon on the rail wears a dot for news, nor does your circle with the lists hidden", () => {
  // The owner, 2026-12-29: "remove notification in icon", on a picture of the Library's blue dot and Inbox's amber one.
  assert.doesNotMatch(rail, /lc-rail-dot|\bdot[:?]/);
  assert.doesNotMatch(railCss, /lc-rail-dot|--lc-dot-/);
});

test("The next that needs you goes down the open list, then through every other one, and round again, whichever list is open", () => {
  const order = ["a", "b", "c"];
  assert.equal(nextNeeding(order, ["b", "c"], "b"), "c");
  assert.equal(nextNeeding(order, ["b", "c"], "c"), "b", "it doesn't go round to the top");
  // With the Bots list open no session is a row: three that wait are still all reached, one after the other.
  const seen: string[] = [];
  let at: string | undefined;
  for (let i = 0; i < 3; i++) seen.push((at = nextNeeding(["bot"], ["x", "y", "z"], at))!);
  assert.deepEqual(seen, ["x", "y", "z"], "only two of three were ever reached");
  assert.equal(nextNeeding(order, ["b"], "b"), undefined);
  assert.equal(nextNeeding([], [], "b"), undefined);
});

test("A bot or a group that asks counts once, and a deleted bot, an ended group and a seat in a group never", () => {
  const ask = (id: string, o: Partial<Thread> = {}) => t(id, { status: "waiting", unread: true, ...o });
  const chats = [ask("c1"), ask("c2"), ask("c3"), ask("g1"), ask("g2"), ask("seat", { seat: "g" } as Partial<Thread>), t("quiet")];
  const bots = [{ id: "b1", threadId: "c1" }, { id: "b2", threadId: "c2", retired: 1 }, { id: "b3", threadId: "quiet" }] as unknown as Bot[];
  const groups = [{ id: "g", threadId: "g1" }, { id: "h", threadId: "g2", ended: 1 }] as unknown as BotGroup[];
  assert.deepEqual(askingChats(chats, bots, groups, [], [], { talks: [], routines: [] }).map((c) => c.id), ["c1", "g1"]);
});

test("The menu of all your bots opens by a right-click on their icon and by the menu key, and ⌘K holds the same entries", () => {
  assert.match(rail, /e\.key !== "ContextMenu" && !\(e\.shiftKey && e\.key === "F10"\)/);
  assert.match(rail, /onContextMenu: \(e: MouseEvent<HTMLButtonElement>\) => \(e\.preventDefault\(\), openBotsMenu\(/);
  assert.match(rail, /botsMenu\(\{ bots: p\.bots, pause, onNewGroup: p\.onNewGroup \}\)\.map/);
  assert.match(app, /\.\.\.botsMenu\(\{ bots: liveBots\(bots\)\.length, shown: showBots, pause: pauseMenu, onNewGroup \}\)\.map/);
  // Each is in Search once, from this list alone.
  assert.doesNotMatch(app, /id: "(?:pause-bots|import-bots|bot-places)"/);
  const menu = read("bots-menu.tsx");
  assert.match(menu, /label: "Where bots live"/);
  assert.match(menu, /id: "import-bots", label: "Import bots"[^\n]*onPick: openImportBots/);
  assert.match(menu, /\.\.\.\(pause \? \[\{ id: "pause-bots", label: pause\.title/, "Pause all bots shows with no bot to pause");
  assert.match(menu, /GROUPS_ON && bots > 0 && onNewGroup/, "New group chat shows with group chats off, or with no bot to lead one");
});

test("Pause all bots says in its tooltip what it does", () => {
  assert.match(read("bots-menu.tsx"), /note: pause\.note, onPick: pause\.press/);
  // One line a row in the menu, as board PopRest has it (2026-12-25): what it does is said as you point at it.
  assert.match(rail, /icon=\{x\.icon\} note=\{x\.note\} onPick=/);
  // Its menu is the app's one pop-up, with no width of its own (2026-12-25).
  assert.doesNotMatch(rail, /width=/);
});

/* ---------- Bots switched off (Settings › Bots) ---------- */

test("With bots switched off the rail has no Bots icon, a bot's page takes no list with it, and on again it is all as it was", () => {
  assert.deepEqual(railPlaces(true), ["code", "bots", "design", "security"]);
  assert.deepEqual(railPlaces(false), ["code", "design", "security"]);
  for (const k of ["bot", "firstbot", "group"]) {
    assert.equal(placeOfPage("code", k, false), undefined, `${k} opened a list that has no icon`);
    assert.equal(placeOfPage("code", k, true), "bots");
  }
  assert.equal(placeOfPage("code", "session", false), "code");
  assert.match(rail, /\{railPlaces\(showBots\)\.map\(/);
  // A window that had their list open, beside the rail or as a pop-up, or the first bot's page, gives way to your sessions.
  assert.match(app, /if \(!ready \|\| showBots\) return;\s*if \(listAt === "bots"\) setPlace\("code"\);\s*if \(pop === "bots"\) setPop\(null\);\s*if \(view\.kind === "firstbot"\) setViewNow\(\{ kind: "home" \}\);/);
});

test("With bots switched off Search and the New session page offer none, and Pause all bots stays in Search", () => {
  assert.match(app, /\.\.\.\(showBots \? \[\{ id: "new-bot"/);
  assert.match(app, /if \(showBots\) for \(const b of liveBots\(botRows\(\{ bots, servers, serverBots \}\)\)\) items\.push/);
  assert.match(app, /onBot=\{showBots \? \(id\) => go\(\{ kind: "bot", id \}\) : undefined\}/);
  assert.match(read("Search.tsx"), /found\.messages\.filter\(\(m\) => showBots \|\| !m\.botId\)/, "words from bots' chats are still found");
  // The New session page draws neither the chip nor With a bot without a way to a bot.
  const home = read("Home.tsx");
  assert.match(home, /\{askBot && onBot && \(/);
  assert.match(home, /onBots=\{bots\.length > 0 && onBot \?/);
  const menu = read("bots-menu.tsx");
  assert.ok(menu.indexOf('id: "pause-bots"') < menu.indexOf("...(shown") && menu.indexOf("...(shown") < menu.indexOf('id: "bot-places"'), "Pause all bots went with the rest");
  // What needs you is counted with no look at the switch, so a bot that asks still reaches Inbox.
  assert.doesNotMatch(read("inbox-list.ts"), /botsShown|showBots/);
});

/* ---------- Your menu ---------- */

test("Your menu ends with Help, which holds the questions beside this copy's releases, What's new and the keyboard shortcuts, and Quit, only where the page can quit the app and by the quit that asks first", () => {
  assert.equal(helpPage("someone/liner-code"), "https://github.com/someone/liner-code/discussions");
  assert.equal(helpPage(undefined), "https://linercode.dev");
  const at = ['<Row title="Settings"', '<SubMenu title="Help"', 'title="Questions and answers"', `title="What's new"`, 'title="Keyboard shortcuts"', "</SubMenu>", 'title="Quit Liner"'].map((x) => rail.indexOf(x, rail.indexOf('<SubMenu title="Help"') * Number(x === "</SubMenu>")));
  assert.ok(at.every((x, i) => x > 0 && (!i || x > at[i - 1])), String(at));
  // What can't be used yet is no row of the menu you open every day (2026-12-25).
  assert.doesNotMatch(rail, /Liner plan/);
  assert.match(rail, /\{bridge\.canQuit\(\) && <Row title="Quit Liner"/);
  const main = readFileSync(new URL("../../desktop/src/main.ts", import.meta.url), "utf8");
  const quit = main.slice(main.indexOf('    case "quit":'), main.indexOf('    case "relaunch":'));
  assert.match(quit, /app\.quit\(\)/);
  // `quitting` set would skip the question before-quit asks while sessions or bots work.
  assert.doesNotMatch(quit, /quitting = true/);
});

/* ---------- The top row and the width ---------- */

test("The window's four buttons share the page's one line 31 from the top, stand in its top row while the lists are hidden, and are never under its drag region", () => {
  const gap = Number(css.match(/--lc-gap: (\d+)px;/)?.[1]);
  const head = Number(css.match(/--lc-head: (\d+)px;/)?.[1]);
  assert.equal(gap + head / 2, 31);
  assert.match(block(css, ".lc-app"), /--lc-top-row: var\(--lc-head\);/, "the session page reads the row's height from here");
  assert.match(block(railCss, ".lc-wb"), /top: calc\(var\(--lc-top-at\) \+ var\(--lc-top-row\) \/ 2 - 14px\);/);
  assert.match(css, /html \.lc-app:not\(\[data-sidebar\]\) :is\(\.lc-top:not\(\.lc-beside \+ \.lc-beside \.lc-top, \.lc-bc-top\), \.ld-bar\) \{\s*padding-left: var\(--lc-wb-in\);/);
  // After the page in the document, since the last word on a spot decides whether it drags.
  assert.ok(app.indexOf('className="lc-wb-hole"') > app.indexOf("          </main>\n"));
  assert.match(railCss, /\.lc-app:not\(\[data-sidebar\]\) > \.lc-wb-hole \{[^}]*pointer-events: none;\s*-webkit-app-region: no-drag;/);
  // They start after the window's lights (which end at 74), and over the icons' middle where there are none: Hide and Search stay there, the lists shown or hidden.
  assert.match(block(css, ".lc-app"), /--lc-wb-x: max\(20px, calc\(var\(--lc-lights-x, 0px\) \+ 12px\)\);/);
  assert.match(block(railCss, ".lc-wb"), /left: var\(--lc-wb-x\);/);
  assert.doesNotMatch(block(railCss, ".lc-app[data-sidebar] .lc-wb"), /left:|--lc-wb-x:/, "Hide and Search move as the lists hide");
  assert.match(block(railCss, ".lc-app:not([data-sidebar]) > .lc-wb-hole"), /left: var\(--lc-wb-x\);\s*display: block;\s*width: var\(--lc-wb-w\);/);
  // The row's own words start 10 after the four, told from where what is on the sheet starts.
  assert.match(block(css, ".lc-app"), /--lc-wb-in: calc\(var\(--lc-wb-x\) \+ var\(--lc-wb-w\) \+ 10px - var\(--lc-rail\)\);/);
});

test("Hiding the lists moves at Quick too, and with Reduce motion on it is there at once", () => {
  // Asked for on 2026-12-23; it had been at once at Quick for a day. How the parts keep together is in motion-left.test.ts.
  assert.match(css, /html\[data-motion="quick"\] \.lc-app \{\s*--lc-list-ms: 200ms;\s*\}\s*html\[data-motion="quick"\] \.lc-app\[data-sidebar\] \{\s*--lc-list-ms: 240ms;/);
  assert.doesNotMatch(css, /html\[data-motion="quick"\][^{]*\.lc-(?:list|rail|wb)[^{]*\{\s*transition: none;/, "Quick still cuts the lists' way short");
  assert.match(railCss, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lc-wb,\s*\.lc-rail-b,\s*\.lc-list,\s*\.lc-app \.lc-paper,/);
});

test("A width kept from before the rail becomes the list's own, once, and what is no width is dropped", () => {
  const store = (seed: Record<string, string>) => {
    const m = new Map(Object.entries(seed));
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
  };
  const s = store({ [OLD_SIDE_KEY]: "320" });
  assert.equal(sideRead(s), 320, "the rows changed width under someone who had set it");
  assert.equal(s.m.has(OLD_SIDE_KEY), false);
  assert.equal(s.m.get(SIDE_KEY), "320");
  s.m.set(SIDE_KEY, "300");
  assert.equal(sideRead(s), 300, "it was mapped twice");
  assert.equal(sideRead(store({ [OLD_SIDE_KEY]: "9000" })), undefined);
  assert.equal(sideRead(store({ [OLD_SIDE_KEY]: "wide" })), undefined);
  assert.equal(sideRead(store({ [OLD_SIDE_KEY]: "400", [SIDE_KEY]: "260" })), 260, "an old width won over the one set since");
});

test("While ⌘ is held New, Hide, Search and Settings wear their keys with the rows' numbers, and a command whose keys you took away wears none", () => {
  const hints = read("jump-hints.ts");
  assert.match(hints, /document\.querySelectorAll<HTMLElement>\("\[data-hint\]"\)/);
  assert.match(hints, /const keys = o\.named\(el\.dataset\.hint \?\? ""\);\s*if \(keys\) el\.dataset\.jump = keys;\s*return keys !== "";/);
  for (const id of ["new", "sidebar", "commands"]) assert.ok(side.includes(`data-hint="${id}"`), id);
  assert.match(rail, /"data-hint": "settings"/);
  assert.match(app, /named: \(id\) => \(hasOpenModal\(\) && id !== "commands" && !LIST_KEYS\.includes\(id\) \? "" : hintKeys\(id\)\),/);
  const { COMMANDS } = { COMMANDS: read("keymap.ts") };
  for (const id of ["new", "sidebar", "commands", "settings", "usage"]) assert.ok(COMMANDS.includes(`{ id: "${id}"`), `${id} is no command, so its hint says nothing`);
  // The key takes the time's place, and the row's words never move for it.
  assert.match(railCss, /\.lc-app \.lc-sb-ln\[data-jump\] :is\(\.lc-sb-ln-at, \.lc-sb-ln-acts\),[^{]*\{\s*visibility: hidden;/);
  // Settings is a file a place since step 7.
  assert.match(read("settings/Keyboard.tsx"), /See the keys in the window/);
});

/* ---------- A session's row ---------- */

const line = (x: Thread, text: string, o: Partial<Parameters<typeof rowLine>[2]> = {}, said: { tone?: string; pr?: boolean } = {}) => rowLine(x, { text, ...said }, { busy: false, here: "This computer", mark: markStateOf(x, { busy: o.busy }), ...o });

test("A row's last line says what is happening with its sign before it: what a bot does said of the bot, a question in amber, and a pull request with its number", () => {
  assert.equal(botDoes("Pilot", "Editing week.tsx"), "Pilot is editing week.tsx");
  assert.equal(botDoes("Pilot", "Working · 2 agents"), "Pilot is working · 2 agents");
  assert.equal(botDoes("Pilot", "2 agents working"), "Pilot: 2 agents working");
  assert.deepEqual(line(t("a", { status: "running" }), "Editing week.tsx", { busy: true, bot: "Pilot" }), { sign: "working", text: "Pilot is editing week.tsx", tone: undefined });
  assert.deepEqual(line(t("a", { status: "running" }), "Editing week.tsx", { busy: true }), { sign: "working", text: "Editing week.tsx", tone: undefined });
  assert.deepEqual(line(t("a", { status: "waiting", unread: true }), "Wants to run npm install", {}, { tone: "warn" }), { sign: "needs", text: "Wants to run npm install", tone: "warn" });
  const pr = (state: string, checks?: string) => ({ pr: { number: 42, url: "", state, ...(checks ? { checks: { state: checks } } : {}) } }) as unknown as Partial<Thread>;
  assert.deepEqual(line(t("a", pr("MERGED")), "Merged", {}, { pr: true }), { sign: "merged", text: "#42 merged", tone: undefined });
  assert.deepEqual(line(t("a", pr("OPEN")), "PR open", {}, { pr: true }), { sign: "pr", text: "#42 open", tone: undefined });
  assert.equal(line(t("a", pr("OPEN", "passed")), "Ready to merge", {}, { pr: true }).sign, "pr", "a pull request that passed isn't drawn as one");
  assert.equal(line(t("a", pr("OPEN", "running")), "Checks running", {}, { pr: true }).sign, "checks");
  assert.deepEqual(line(t("a", pr("OPEN", "failed")), "Checks failed", {}, { pr: true }), { sign: "problem", text: "#42 open, checks failed", tone: "danger" });
  // Work not begun that a bot has been given says whose it is.
  assert.equal(line(t("a", { turns: 0 }), "Not started", { bot: "Pilot" }).text, "Pilot: Not started");
  assert.deepEqual(line(t("a"), "Finished", { ask: "Muse wants to send a message" }), { sign: "needs", text: "Muse wants to send a message", tone: "warn" });
});

test("A session on another computer says that computer first, never its project, which the row's first line has, and never one name twice", () => {
  const works = (o: object) => line(t("a", { status: "running" }), "Editing week.tsx", { busy: true, ...o }).text;
  assert.equal(line(t("a"), "Finished", { elsewhere: "harbor" }).text, "harbor");
  assert.equal(works({ elsewhere: "harbor", project: "foreshore" }), "harbor · Editing week.tsx");
  assert.equal(works({ elsewhere: "harbor", project: "harbor" }), "Editing week.tsx", "its first line says harbor already");
  assert.equal(line(t("a"), "Finished", { elsewhere: "harbor", project: "harbor" }).text, "harbor", "at rest its line still says where it is");
  assert.match(side, /const elsewhere = useEngine\(\(s\) => \(t\.remote \? remoteIn\(s, t\) : undefined\)\);/);
});

test("A project shows its first six sessions, and past them what is live or kept, with the rest behind Show N more, never for one row alone", () => {
  const ts = Array.from({ length: 12 }, (_, i) => t(`s${i}`));
  assert.equal(ROWS_SHOWN, 6);
  assert.equal(shownRows(ts, { all: false, keep: () => false }).more, 6);
  assert.equal(shownRows(ts, { all: true, keep: () => false }).more, 0);
  assert.deepEqual(shownRows(ts.slice(0, 7), { all: false, keep: () => false }), { shown: ts.slice(0, 7), more: 0 });
  const live = ts.map((x, i) => (i === 9 ? t("s9", { status: "waiting", unread: true }) : x));
  assert.deepEqual(shownRows(live, { all: false, keep: (x) => x.id === "s11" }).shown.map((x) => x.id), ["s0", "s1", "s2", "s3", "s4", "s5", "s9", "s11"]);
});

test("A row is 52 high in its folder and 78 with none, and the time, the ··· and the key take turns at its first line's end, so none of the three moves its words", () => {
  // 8 + 20 + 16 + 8 = 52, its words where the folder's name starts; 8 + 20 + 4 + 20 + 2 + 16 + 8 = 78, all three lines from the row's edge.
  assert.match(block(css, ".lc-sb-ln-p"), /grid-template: 20px 16px \/ minmax\(0, 1fr\) auto;[^}]*height: 52px;\s*padding: 8px 8px 8px calc\(var\(--lc-sb-x\) \+ var\(--lc-sb-in, 0px\)\);/);
  assert.match(css, /\.lc-sb-ln\[data-lines="3"\] > \.lc-sb-ln-p \{\s*grid-template-rows: 20px 4px 20px 2px 16px;\s*height: 78px;\s*padding-left: 8px;/);
  assert.match(css, /--lc-sb-x: 32px;/);
  assert.doesNotMatch(css, /\.lc-sb-ln[^{]*(?::hover|\[data-jump\])[^{]*\.lc-sb-ln-(?:t|p)[^{]*\{[^}]*(?:padding|margin|mask)/, "pointing at a row or holding ⌘ moves or cuts its title");
  // Under the pointer the time only stops showing: it keeps its room.
  assert.match(css, /:has\(> \.lc-sb-ln-acts \[data-open\]\)\) \.lc-sb-ln-at \{\s*opacity: 0;/);
  // The face only while the bot is on it: work that is done says how it stands instead.
  assert.match(side, /const onIt = worker && !appAsk && \(busy \|\| \(t\.turns === 0 && !t\.archived\)\);/);
});

test("What a row no longer says is on its hover card: the model, the branch, the computer, when it began, the bot whose work it is and its plan", () => {
  const card = side.slice(side.indexOf("const cardBody = "), side.indexOf("/** Where a session is, said on its row"));
  for (const re of [/<ModelMark /, /end=\{branch\}/, /"Own worktree"/, /"Runs there"/, /Started \$\{agoLong\(/, /\$\{worker\.name\}'s work/, /worker\.retired \? "Deleted bot"/, /<StepSquares steps=\{t\.steps\} \/>/, /Started by \$\{t\.startedBy\.name\}/]) assert.match(card, re);
});

test("A project's name reads at 4.5:1 in its own colour on the lists' ground and on a menu, in every hue and both looks", () => {
  // The two mixes app.css writes, from the tile's hue and chroma; read there so they can't drift from this.
  const light = Number(css.match(/\n:is\(\.lc-sb-fd-b, \.lc-sb-ln-pj, \.lc-bl-h\)\[data-tint\] > :is\(\.lc-sb-fd-n, \.lc-sb-ln-pn, \.lc-bl-hn\) \{\s*color: oklch\(from var\(--lc-tile\) ([\d.]+) c h\);/)?.[1]);
  const [, dl, dc] = css.match(/\[data-theme="dark"\] :is\(\.lc-sb-fd-b, \.lc-sb-ln-pj, \.lc-bl-h\)\[data-tint\] > :is\(\.lc-sb-fd-n, \.lc-sb-ln-pn, \.lc-bl-hn\) \{\s*color: oklch\(from var\(--lc-tile\) ([\d.]+) ([\d.]+) h\);/)!.map(Number);
  const lum = (L: number, C: number, h: number) => {
    const a = C * Math.cos((h * Math.PI) / 180), b = C * Math.sin((h * Math.PI) / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((x) => Math.min(1, Math.max(0, x)));
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const hex = (x: string) => [1, 3, 5].map((i) => Number.parseInt(x.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  for (const h of TINT_HUES) {
    for (const g of ["#f3f3f4", "#ffffff"]) assert.ok(ratio(lum(light, TINT_C, h), hex(g)) >= 4.5, `hue ${h} is ${ratio(lum(light, TINT_C, h), hex(g)).toFixed(2)}:1 on ${g}`);
    for (const g of ["#111113", "#2b2b30"]) assert.ok(ratio(lum(dl, dc, h), hex(g)) >= 4.5, `hue ${h} is ${ratio(lum(dl, dc, h), hex(g)).toFixed(2)}:1 on ${g}`);
  }
});

test("Border around faces is off until you turn it on, stands behind the same face at four fifths, 76 on a profile, and leaves faces of 20 and under bare", () => {
  const look = read("look.ts");
  assert.match(look, /facesBox: false \};/);
  assert.match(look, /h\.toggleAttribute\("data-face-box", l\.facesBox\);/);
  const face = read("bots/Face.tsx");
  assert.match(face, /const BARE = 20;/);
  assert.match(face, /data-box=\{\(!drawn && !ring && size > BARE\) \|\| undefined\}/);
  const bots = bare("bots/bots.css");
  assert.match(block(bots, "html[data-face-box] .lc-face[data-box]"), /--lc-face-b: min\(76px, calc\(var\(--lc-face-n\) \* 1px - 2px\)\);\s*--lc-face-k: calc\(var\(--lc-face-b\) \* 0\.8\);/);
  // The profile's face is 60, so a square inside its own room came out at 58: there the square stands round the face, which keeps its size.
  assert.match(block(bots, "html[data-face-box] .lc-pf-who > .lc-face[data-box]"), /--lc-face-b: 76px;\s*--lc-face-k: calc\(var\(--lc-face-n\) \* 1px\);/);
  assert.match(read("bots/BotPage.tsx"), /<div className="lc-pf-who">\s*<BotFace [^\n]*size=\{64\} \/>/);
  assert.match(read("settings/Appearance.tsx"), /<SwitchRow title="Border around faces" [^\n]*checked=\{look\.facesBox\}/);
});

test("With the lists shown your circle says nothing of updates, which have a button beside it, and its menu is what is yours alone", () => {
  assert.match(rail, /const update = shown \? null : /);
  assert.doesNotMatch(rail, /appNotice|updates\.dismiss/, "the menu still has rows of its own for an update");
  for (const row of ["Agent tools", "Add-ons", "What's new"]) assert.ok(rail.includes(`title="${row}"`), row);
});

test("The parts other pages borrow from the lists' styles are still drawn: Settings' find field keeps its bare input", () => {
  // The old sidebar's rules went with it, and this one's name reads as the sidebar's own though only Settings uses it.
  assert.match(read("Settings.tsx"), /className="lc-sb-find lc-st-find"/);
  assert.match(block(css, ".lc-sb-find"), /display: flex;/);
  assert.match(block(css, ".lc-sb-find input"), /border: 0;\s*outline: none;\s*background: none;/);
});

test("Your folders of bots are kept as the engine sends them, whole and in your order, and none from an engine that knows no folders", () => {
  // The Bots list draws them later; the state is here so an open window doesn't miss what changes meanwhile.
  const engine = read("engine.ts");
  assert.match(engine, /botFolders: s\.botFolders \?\? \[\]/);
  assert.match(engine, /case "bot\.folders":\s*return set\(\{ botFolders: e\.folders \}\);/);
});

test("The rail's own names are used nowhere else: its account circle once shared your messages' name, and every message was drawn as wide as the circle", () => {
  const names = (sheet: string) => new Set([...sheet.matchAll(/(?:^|[},])\s*(\.lc-[\w-]+)(?=\s*[,{])/g)].map((m) => m[1]));
  // The window and its list are the same things in both sheets.
  const shared = new Set([".lc-app", ".lc-list", ".lc-rail"]);
  const app = names(css);
  assert.deepEqual([...names(railCss)].filter((n) => app.has(n) && !shared.has(n)), []);
  assert.match(read("Timeline.tsx"), /className="lc-you"/, "your messages have another name now: this test looks at the wrong one");
  assert.doesNotMatch(railCss, /\.lc-you\b/);
});

/* ---------- The menu bar item, the Dock and a quit ---------- */

test("The menu bar item says a bot is working while it answers in its chat, by its name, as the question a quit asks counts it", () => {
  const chats = [t("th_cove", { title: "Cove", bot: "cove", status: "running" }), t("th_pilot", { title: "Pilot", bot: "pilot", status: "idle", agentsAtWork: 2 }), t("th_quiet", { title: "Keel", bot: "keel", status: "idle" }), t("th_away", { title: "Far", bot: "far", status: "running", remote: { name: "box" } as never }), t("th_room", { title: "Room", bot: "cove", room: "g1", status: "running" })];
  const threads = [t("s1", { title: "Fix the tide", status: "running" }), t("s2", { status: "running", routine: "r1" as never })];
  const says = trayOf({ threads, sides: [], chats, asking: [], there: [] }, false);
  assert.deepEqual(says.working, [{ id: "s1", title: "Fix the tide" }, { id: "th_cove", title: "Cove" }, { id: "th_pilot", title: "Pilot" }], "it says Nothing working, and a quit asks all the same");
  assert.equal(says.running, 4);
  assert.deepEqual(trayOf({ threads: [], sides: [], chats: [t("th_quiet", { bot: "keel", status: "idle" })], asking: [], there: [] }), { working: [], needs: [], running: 0, asking: [] });
});

test("A bot on a server of yours that asks is in the Dock's number and in the menu bar item, which opens it and asks this computer's engine for nothing", () => {
  const server = { id: "srv", name: "box", bots: [] } as never;
  const there = thereWaits({ servers: [server], serverBots: { srv: [{ id: "b_far", name: "Harbour", face: { shape: "round", tint: "teal" }, now: "needs", threadId: "th_far" }, { id: "b_read", name: "Buoy", face: { shape: "round", tint: "teal" }, now: "idle", unread: true, threadId: "th_read" }] } as never, serverLinks: { srv: { state: "connected" } } });
  const threads = [t("s1", { status: "waiting", title: "Fix the tide" })];
  const says = trayOf({ threads, sides: [], chats: [], asking: [], there });
  assert.deepEqual(says.needs, [{ id: "s1", title: "Fix the tide", waiting: true }, { id: "th_far", title: "Harbour", waiting: false }]);
  assert.deepEqual([says.running, says.asking], [0, ["s1"]], "a bot elsewhere holds up a quit here");
  // The Dock's badge is the rail's own count.
  assert.equal(countNeedsYou({ threads, chats: [], bots: [], botTasks: [], botPlans: [], botTalks: [], botRoutines: [], botGroups: [], there }), 2);
  assert.match(app, /bridge\.badge\(badgeOn \? railNeeds : 0\)/);
  assert.match(app, /const far = !t && !chat && thereOnly\(getState\(\)\)\.find\(\(b\) => b\.threadId === v\.id\);/, "its row opens nothing");
});

test("The shell hears from the page whether Settings keeps this computer awake, and again as that changes", () => {
  const says = app.slice(app.indexOf("  const keepAwake = useEngine("), app.indexOf("  useEffect(() => bridge.status("));
  const told = (keepAwake?: boolean) => new Function("useEngine", "trayOf", "menuBar", "threads", "sides", "chats", "askingBots", "there", `${says}\nreturn JSON.parse(traySay).keepAwake;`)((f: (s: unknown) => unknown) => f({ settings: { keepAwake } }), trayOf, true, [], [], [], [], []) as boolean;
  assert.deepEqual([told(false), told(true), told()], [false, true, true], "off in Settings, the shell goes on holding this computer awake");
  assert.match(app, /useEffect\(\(\) => bridge\.status\(JSON\.parse\(traySay\)\), \[traySay\]\);/);
});

test("Restart without add-ons waits for a bot that answers in its chat as it waits for a session", () => {
  const line = read("settings/Addons.tsx").split("\n").find((l) => l.includes("const working = useEngine("))!;
  const counts = (state: unknown) => new Function("useEngine", `${line}\nreturn working;`)((f: (s: unknown) => number) => f(state)) as number;
  assert.equal(counts({ threads: [t("s1")], chats: [t("th_cove", { status: "running" })] }), 1, "the restart cuts the bot off");
  assert.equal(counts({ threads: [t("s1", { status: "running" })], chats: [t("th_cove")] }), 1);
});
