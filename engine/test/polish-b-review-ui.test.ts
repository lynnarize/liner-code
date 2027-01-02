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

test("Home has one h1: the page header's title is plain words there", () => {
  const sys = code("system.tsx");
  const head = fn(sys, "export function PageHead(");
  assert.match(head, /plain\?: boolean/);
  assert.match(head, /\{plain \? <span className="lc-phead-t">\{title\}<\/span> : <h1 className="lc-phead-t">\{title\}<\/h1>\}/, "the page header's title is always a heading");
  const home = code("Home.tsx");
  assert.match(home, /<PageHead plain title=\{kindPick\}/, "Home's header still draws a second h1");
  // One at a time: its greeting, or with a bot, where there is none, words for a screen reader.
  assert.equal(home.match(/<h1\b/g)?.length, 2, "Home doesn't have its one h1 of its own");
  assert.match(home, /\{botsOn && <h1 className="l-sr-only">[^\n]*\s*\{botsOn && onBot \? \(\s*<StartBots/);
  assert.equal(home.match(/<Hello \/>/g)?.length, 1);
});

test("The field a dialog opens on takes the focus: each one with autoFocus in a dialog carries data-autofocus", () => {
  // The dialog's showModal() hands the focus to its first control after React's autoFocus ran; then it looks for [data-autofocus].
  assert.match(code("system.tsx"), /ref\.current\?\.querySelector<HTMLElement>\("\[data-autofocus\]"\)\?\.focus\(\);/);
  assert.match(code("AddonsPage.tsx"), /aria-label="Where the add-on is"[^\n]*autoFocus data-autofocus/, "Add an add-on's field loses the focus to the ×");
  const byHand = fn(code("settings/Addons.tsx"), "export function AddByHand(");
  assert.match(byHand, /aria-label="The connection's manifest"[\s\S]{0,300}(?:autoFocus|ref=\{takeFocus\})\s+data-autofocus/, "Connect a service's manifest loses the focus to the ×");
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

test("Inbox's name on the rail counts what its Needs you tab counts, wherever the list is, and the Dock's badge is the same number", () => {
  // The count moved from the hidden sidebar's button and the Sessions heading to the rail's Inbox (2026-12-22), which wears no dot for it since 2026-12-29.
  const app = code("App.tsx");
  assert.match(app, /const railNeeds = useMemo\(\(\) => countNeedsYou\(/);
  assert.match(app, /needs: railNeeds,/);
  // Every session that needs you, Liner Security's included, and every bot, on a server too.
  assert.match(app, /useEffect\(\(\) => bridge\.badge\(badgeOn \? railNeeds : 0\), \[railNeeds, badgeOn\]\);/);
  // The sessions' list leaves out only Liner Security's sessions and bots' chats.
  assert.match(code("Sidebar.tsx"), /const threads = useMemo\(\(\) => everyThread\.filter\(\(t\) => !t\.security && !t\.bot && !t\.imported\), \[everyThread\]\);/);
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
  assert.match(face, /<Over plain open=\{play\} className="ld-scrub ld-play"[\s\S]*?<kbd className="ld-kc">esc<\/kbd>/);
  const hints = readFileSync(new URL("./key-hints.test.ts", import.meta.url), "utf8");
  assert.match(hints, /const playCap = /, "the key-hints test no longer lets the one cap through");
});

test("Liner Design's sidebar says it has no designs in the one empty state, as Code's lists do", () => {
  const drawer = code("design/Drawer.tsx");
  assert.match(drawer, /import \{ EmptyList \} from "\.\.\/system";/);
  assert.match(drawer, /<EmptyList mark=\{<I\.design size=\{16\} \/>\} title="No designs yet" line="Say what to draw in the Library: \+ above opens it\." \/>/);
  assert.doesNotMatch(drawer, /<div className="lc-sb-none">/, "the old empty state, whose look is gone, is still drawn");
});

// The header's own New is gone: hidden, a list opens as a pop-up with its card on top (the rail, 2026-12-22): rail.test.ts.

test("Reading the Go key is a quiet consent in a note, not the Usage page's one main action", () => {
  const usage = code("Usage.tsx");
  assert.match(usage, /data-kind="plain" data-size="sm" onClick=\{\(\) => void rpc\("settings\.save", \{ readGoKey: true \}\)\}/, "Read the Go key draws as the main action");
});
