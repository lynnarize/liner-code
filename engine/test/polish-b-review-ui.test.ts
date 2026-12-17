/*
  The review round of the board build (Phase B of the 2026-12-04 polish build), the app's own logic: Liner Design's small
  chat and a docked plan, Tab in a dialog over Settings, a locked dialog the browser closes by itself, the live turn line
  and its row, one h1 on Home, the focus a dialog's field takes, the focus after ⌘K's Delete ask, the hidden sidebar's
  count, the details card's Escape, and a design adopted under a squashed title. Read from the parts' source as written.
  Run with `node --test engine/test/polish-b-review-ui.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
// The code without its comments, so a sentence that says why can't pass for the code itself.
const code = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}|(^|[^:])\/\/[^\n]*/g, "$1");
// The body of a function or hook as written: from its head to the first line that closes at its own indent.
const fn = (text: string, head: string) => {
  const at = text.indexOf(head);
  assert.ok(at >= 0, `${head} is gone`);
  const end = text.indexOf("\n}\n", at);
  return text.slice(at, end < 0 ? undefined : end);
};

test("A plan waiting on you docks at the composer in Liner Design too, so it doesn't open the small chat by itself", () => {
  const chat = code("design/Chat.tsx");
  assert.match(chat, /import \{[^}]*\bisDockPlan\b[^}]*\} from "\.\.\/Ask";/, "Chat.tsx doesn't know which plans dock");
  const line = chat.match(/const isUndocked = \(it: Item\) => ([^\n]+);/)?.[1] ?? "";
  assert.ok(line, "isUndocked is gone");
  assert.match(line, /it\.kind === "proposal" && it\.state === "asking" && !isDockPlan\(it\)/, "a docked plan still counts as waiting in the conversation");
  assert.doesNotMatch(line, /\(it\.kind === "question" \|\| it\.kind === "proposal"\) && it\.state === "asking"/, "every plan asking still forces the chat open");
  assert.match(line, /it\.kind === "question" && it\.state === "asking"/, "a question stopped opening the chat");
});

test("Tab moves through a confirm dialog opened from Settings: the sheet's trap leaves a key pressed in an open dialog alone", () => {
  const settings = code("Settings.tsx");
  const trap = settings.slice(settings.indexOf("const trap = (e: ReactKeyboardEvent<HTMLDivElement>) =>"), settings.indexOf("const onFindKey"));
  assert.ok(trap.length > 0, "the sheet's trap is gone");
  const early = trap.indexOf('closest("dialog[open]")');
  assert.ok(early > 0, "the trap still takes Tab inside a dialog drawn in the sheet");
  assert.ok(early < trap.indexOf("querySelectorAll<HTMLElement>(TABBABLE)"), "the trap looks for the sheet's controls before it lets a dialog's Tab be");
  assert.match(trap, /if \(\(e\.target as HTMLElement\)\.closest\("dialog\[open\]"\)\) return;/);
});

test("A dialog the browser closes by itself (a second Escape) opens again while locked, and otherwise tells its owner it closed", () => {
  const sys = code("system.tsx");
  const dialog = fn(sys, "export function Dialog(");
  assert.match(dialog, /<dialog\s+ref=\{ref\}\s+onClose=\{closedByBrowser\}/, "the dialog's close event isn't heard");
  const heard = dialog.slice(dialog.indexOf("const closedByBrowser"), dialog.indexOf("return (", dialog.indexOf("const closedByBrowser")));
  assert.match(heard, /if \(ours\.current\) return void \(ours\.current = false\);/, "our own close would be taken for the browser's");
  assert.match(heard, /if \(locked\) ref\.current\?\.showModal\(\);/, "a locked dialog stays closed after a second Escape");
  assert.match(heard, /else onClose\(\);/, "a dialog the browser closed never tells React");
  // Each of our own ways out marks the close as ours first.
  assert.match(dialog, /const leave = \(\) => !locked && \(\(ours\.current = true\), closeSheet\(ref\.current, onClose\)\);/);
  assert.match(dialog, /if \(!open\) return void \(\(ours\.current = true\), closeSheet\(ref\.current\)\);/);
  assert.match(dialog, /ours\.current = false;\s+openSheet\(ref\.current\);/, "a dialog opened again keeps the last close's mark");
});

test("The live turn's row is watched before the first paint, finds its scroller again, hears every scroll and keeps the box's height", () => {
  const tl = code("Timeline.tsx");
  const watch = fn(tl, "function useTurnRowWatch(");
  assert.match(watch, /^function useTurnRowWatch[^\n]*\n  useLayoutEffect\(\(\) => \{/, "the row is told after the paint, so the pinned line and the row can show together for a frame");
  assert.match(watch, /if \(scroller\?\.isConnected\) return;\s+const s = scrollerOf\(el\);/, "a scroller that left the page is kept");
  assert.match(watch, /const check = \(\) => \{\s+frame = 0;\s+find\(\);/, "check doesn't look for the scroller again");
  assert.match(watch, /document\.addEventListener\("scroll", soon, \{ capture: true, passive: true \}\);/, "scrolls aren't heard on the document as they pass");
  assert.match(watch, /document\.removeEventListener\("scroll", soon, \{ capture: true \}\);/, "the document's scroll listener is left behind");
  assert.doesNotMatch(watch, /scroller\?\.addEventListener\("scroll"/, "only the scroller found at mount is heard");
  // The foot's height comes from a ResizeObserver, never from the style on each scrolled frame.
  const check = watch.slice(watch.indexOf("const check = () =>"), watch.indexOf("function soon()"));
  assert.doesNotMatch(check, /getComputedStyle|--lc-dock-h/, "the box's height is read from the style every frame");
  assert.match(watch, /const measureFoot = \(\) => void \(footEl && footEl\.offsetHeight > 0 && \(foot = footEl\.offsetHeight\)\);/);
  assert.match(watch, /const ro = new ResizeObserver\(\(\) => \(measureFoot\(\), soon\(\)\)\);/);
  assert.match(watch, /if \(f\) \(ro\.observe\(f\), measureFoot\(\)\);/, "the foot isn't observed");
  // Observed once each, when it changes: observing again each check would report its size and check again, every frame.
  assert.match(watch, /if \(s !== scroller\) \{/);
  assert.match(watch, /if \(f === footEl\) return;/);
  // One subscribe for every reader, not a new one each render.
  assert.match(tl, /\nconst watchRows = \(w: \(\) => void\) => \(rowWatchers\.add\(w\), \(\) => void rowWatchers\.delete\(w\)\);/);
  assert.match(fn(tl, "function useTurnRowInView("), /useSyncExternalStore\(watchRows, /, "useTurnRowInView subscribes anew on each render");
});

test("Home has one h1: the page header's title is plain words there", () => {
  const sys = code("system.tsx");
  const head = fn(sys, "export function PageHead(");
  assert.match(head, /plain\?: boolean/);
  assert.match(head, /\{plain \? <span className="lc-phead-t">\{title\}<\/span> : <h1 className="lc-phead-t">\{title\}<\/h1>\}/, "the page header's title is always a heading");
  const home = code("Home.tsx");
  assert.match(home, /<PageHead plain title="New"/, "Home's header still draws a second h1");
  assert.equal(home.match(/<h1\b/g)?.length, 1, "Home doesn't have its one h1 of its own");
});

test("The field a dialog opens on takes the focus: each one with autoFocus in a dialog carries data-autofocus", () => {
  // The dialog's showModal() hands the focus to its first control after React's autoFocus ran; then it looks for [data-autofocus].
  assert.match(code("system.tsx"), /ref\.current\?\.querySelector<HTMLElement>\("\[data-autofocus\]"\)\?\.focus\(\);/);
  assert.match(code("AddonsPage.tsx"), /aria-label="Where the add-on is"[^\n]*autoFocus data-autofocus/, "Add an add-on's field loses the focus to the ×");
  const byHand = fn(code("Settings.tsx"), "export function AddByHand(");
  assert.match(byHand, /aria-label="The connection's manifest"[\s\S]{0,300}autoFocus\s+data-autofocus/, "Connect a service's manifest loses the focus to the ×");
  // A picker in a dialog marks its own search field.
  assert.match(code("Models.tsx"), /data-autofocus=\{autoFocus \|\| undefined\}/);
});

test("After ⌘K's Delete ask closes, the focus goes back where it was before ⌘K opened, else to the message box", () => {
  const app = code("App.tsx");
  assert.match(app, /const \[menu, showMenu\] = useState\(false\);/);
  assert.match(app, /const setMenu = \(on: boolean\) => \{\s+if \(on && !menuShown\.current\) menuFrom\.current = document\.activeElement;\s+showMenu\(on\);\s+\};/, "where the focus was as ⌘K opened isn't kept");
  assert.match(app, /menuShown\.current = menu;/);
  const asked = app.slice(app.indexOf("const deleteAsked = () =>"), app.indexOf("};", app.indexOf("const deleteAsked = () =>")));
  assert.match(asked, /setDeleting\(null\);/);
  assert.match(asked, /focusable\(from\) \? from : \[\.\.\.document\.querySelectorAll\("\.lc-composer textarea"\)\]\.find\(focusable\)/, "the focus isn't handed back, or has nowhere to go when the session went");
  assert.match(app, /<DeleteSession thread=\{deleting\} onClose=\{deleteAsked\}/, "the Delete ask's close leaves the focus on the page");
});

test("With the sidebar hidden, its dot and its \"N need you\" count what the Sessions heading's pill counts; the Dock keeps its own", () => {
  const app = code("App.tsx");
  assert.match(app, /const pillNeeds = threads\.filter\(\(t\) => openWork\(t\) && statusKind\(t\) === "needs"\)\.length;/);
  assert.match(app, /needs: pillNeeds, onNew: hiddenNew, onSearch: hiddenSearch \}\), \[face, pillNeeds, hiddenNew, hiddenSearch\]\)/, "the hidden sidebar counts Security's sessions and settled ones");
  // The Dock badge and the menu bar item count every session that needs you, Liner Security's included.
  assert.match(app, /const needs = threads\.filter\(\(t\) => statusKind\(t\) === "needs"\)\.length \+ askingBots\.length;\s+useEffect\(\(\) => bridge\.badge\(badgeOn \? needs : 0\), \[needs, badgeOn\]\);/);
  // The Sessions heading's pill reads the same test.
  // It reads the sidebar's own list, which leaves out only Liner Security's sessions (openWork leaves those out besides) and bot chats.
  assert.match(code("Sidebar.tsx"), /const threads = useMemo\(\(\) => everyThread\.filter\(\(t\) => !t\.security && !t\.bot\), \[everyThread\]\);/);
  assert.match(code("Sidebar.tsx"), /const openNow = threads\.filter\(\(t\) => openWork\(t, now\)\);[\s\S]*const waiting = openNow\.filter\(\(t\) => statusKind\(t, now\) === "needs"\);/);
});

test("The details card's Escape skips an input method's and closes the card first, open at mount or not", () => {
  const session = code("Session.tsx");
  const at = session.indexOf("const onKey = (e: KeyboardEvent) => {\n      if (e.key !== \"Escape\"");
  assert.ok(at > 0, "the card's Escape is gone");
  const block = session.slice(at, session.indexOf("}, [cardShown]);", at));
  assert.match(block, /e\.key !== "Escape" \|\| e\.isComposing \|\|/, "an Escape that ends a composition closes the card");
  assert.match(block, /window\.addEventListener\("keydown", onKey, true\);/, "the card hears Escape after the rest, in an order that depends on when it opened");
  assert.match(block, /window\.removeEventListener\("keydown", onKey, true\);/, "the capture listener is left behind");
});

test("Open in Liner Design finds a design stored under its squashed title instead of making it again", () => {
  const store = code("design/store.ts");
  assert.match(store, /const keptTitle = \(t: string\) => t\.replace\(\/\\s\+\/g, " "\)\.trim\(\)\.slice\(0, 120\);/);
  const adopt = fn(store, "async function adoptOne(");
  assert.match(adopt, /files\.find\(\(f\) => keptTitle\(f\.title\) === keptTitle\(d\.title\)\)/, "a title over two lines or past 120 never meets the one stored");
  // The same rule the helper runs, on a title as a card could give it.
  const kept = (t: string) => t.replace(/\s+/g, " ").trim().slice(0, 120);
  assert.equal(kept("  Tide\n  tables  "), "Tide tables");
  assert.equal(kept("x".repeat(130)).length, 120);
});

test("The key-hints test lets Liner Design's Play banner keep its one Esc key cap, which board 6 approved", () => {
  const face = src("design/DesignFace.tsx");
  assert.equal(face.match(/<kbd\b/g)?.length, 1, "the Play banner's Esc cap is gone, or another key cap came");
  assert.match(face, /<div className="ld-scrub ld-play"[\s\S]*?<kbd className="ld-kc">esc<\/kbd>/);
  const hints = readFileSync(new URL("./key-hints.test.ts", import.meta.url), "utf8");
  assert.match(hints, /const playCap = /, "the key-hints test no longer lets the one cap through");
});

test("Liner Design's sidebar says it has no designs in the one empty state, as Code's lists do", () => {
  const drawer = code("design/Drawer.tsx");
  assert.match(drawer, /import \{ Empty \} from "\.\.\/system";/);
  assert.match(drawer, /<Empty className="lc-sb-none" align="left" icon=\{<I\.design size=\{16\} \/>\} title="No designs yet" line="Say what to draw in the Library: New design above opens it\." \/>/);
  assert.doesNotMatch(drawer, /<div className="lc-sb-none">/, "the old empty state, whose look is gone, is still drawn");
});

test("With the sidebar hidden, Start a scan has the sidebar row's shield with a plus", () => {
  assert.match(code("ui.tsx"), /security: \{ label: "Start a scan", icon: <N\.shieldPlus size=\{16\} \/> \}/, "the hidden sidebar's Start a scan draws the plain shield");
  assert.match(code("Sidebar.tsx"), /security: <N\.shieldPlus size=\{14\} \/>/);
});

test("Reading the Go key is a quiet consent in a note, not the Usage page's one main action", () => {
  const usage = code("Usage.tsx");
  assert.match(usage, /data-kind="plain" data-size="sm" onClick=\{\(\) => void rpc\("settings\.save", \{ readGoKey: true \}\)\}/, "Read the Go key draws as the main action");
});
