/*
  Keys are not hinted all over the app (the owner's ask, 2026-11-28): no key at a menu row's end, on an ask's buttons, in the
  session card or in a plain button's tip. What stays: the panel toggles' tips name their keys, and the
  sidebar's ⌘1 to ⌘9 come up only while ⌘ is held alone. Settings, Keyboard and the ⌘K list still list every key.
  Run with `node --test engine/test/key-hints.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { heldAlone, JUMP_WAIT, keepsHints } from "../../ui/src/app/jump-keys.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");

test("No menu row, ask button, session card or plain tip in the app names a key", () => {
  // The panel's + menu and its start page are the exception board 4 topic 3 approved (2026-12-04): each surface's row ends in
  // its key, so the keys get learned (polish-b-panel.test.ts holds that).
  const files = ["Sidebar.tsx", "Composer.tsx", "Ask.tsx", "Session.tsx", "Terminal.tsx", "security/Questions.tsx", "design/Tabs.tsx", "design/Layers.tsx", "design/DesignFace.tsx", "design/Intro.tsx"];
  // Liner Design's Play banner is the other: board 6 (FACES-12) approved its Esc key cap beside Stop, as the way out of Play
  // isn't on the canvas while a press runs the screen. Only that one cap is let through.
  const playCap = /(<Over plain open=\{play\} className="ld-scrub ld-play"[\s\S]*?)<kbd className="ld-kc">esc<\/kbd>/;
  for (const f of files) {
    const src = read(f).replace(/\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}|\/\/[^\n]*/g, "").replace(f === "design/DesignFace.tsx" ? playCap : /$^/, "$1");
    assert.doesNotMatch(src, /<kbd|<Kbd/, `${f} draws a key`);
    assert.doesNotMatch(src, /end=\{(keys|keysOf)\(|end=\{mac \? "⌘|end=\{<span className="ld-k">/, `${f} ends a menu row in its key`);
  }
  // Settings, Keyboard is where the keys are listed; its Find field says nothing of ⌘F.
  assert.doesNotMatch(read("Settings.tsx"), /lc-sb-key|isMac \? "⌘F"/, "Settings' Find field names its key");
  const sidebar = read("Sidebar.tsx");
  assert.doesNotMatch(sidebar, /lc-sbc-keys|<kbd>P<\/kbd>/, "the session card still lists P, S, D and ⌘ and its number");
  assert.doesNotMatch(read("Session.tsx"), /Back to the Wall \(Esc\)/, "The Wall's way back names Esc");
  assert.doesNotMatch(read("Composer.tsx"), /Queue for next turn \(Enter\)|\(\$\{os\.mod\}\$\{os\.shift\}Enter\)/, "the queue's buttons name their keys");
});

test("The panel's button keeps its key in its tip", () => {
  const sw = read("Switcher.tsx");
  assert.match(sw, /title=\{tip\("Show the panel", "panel"\)\}/, "the panel's button lost its key");
  // The ··· menu names the two keys the approved drawing has in it (2026-12-26), Split right's and Rename's, and no other. The session's list
  // shows a row's key only while the row is pointed at or reached.
  assert.deepEqual([...read("SessionTop.tsx").matchAll(/<Row title="([^"]+)"[^\n]* end=\{?(?:keys\(|"F2")/g)].map((m) => m[1]), ["Split right", "Rename"], "another row of the session's menu names a key");
  assert.match(read("session-page.css"), /\n\.lc-on-k \{\s*display: none;/, "the session's list shows every key at once");
  // One button shows and hides the list since the rail (2026-12-22), wherever it stands, and names its key both ways.
  assert.match(read("Sidebar.tsx"), /title=\{`\$\{p\.shown \? "Hide" : "Show"\} the sidebar \(\$\{os\.keys\(shortcutOf\("sidebar"\)/, "Show the sidebar lost its key");
  // Shown, on with nothing picked, and off each say so, and each names the key.
  // The inspector is the right panel's Design tab since the redraw (2026-12-13): the button is the panel's.
  assert.match(read("design/DesignFace.tsx"), /title=\{inspShown \? `Hide the panel: it stays away until you show it \(\$\{os\.keys\("mod\+alt\+i"\)\}\)` : inspOff \? `Panel off: show it, and on a pick \(\$\{os\.keys\("mod\+alt\+i"\)\}\)` : `Show the panel: it comes in on a pick \(\$\{os\.keys\("mod\+alt\+i"\)\}\)`\}/, "the panel's toggle lost its key");
});

test("⌘ held alone counts for the sidebar's jump badges, and any other key with it is a shortcut that hides them", () => {
  const k = (o: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }>) => ({ metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...o });
  assert.equal(heldAlone(k({ metaKey: true }), true), true);
  assert.equal(heldAlone(k({ metaKey: true, shiftKey: true }), true), false, "⇧⌘ shows the badges");
  assert.equal(heldAlone(k({ metaKey: true, altKey: true }), true), false, "⌥⌘ shows the badges");
  assert.equal(heldAlone(k({ ctrlKey: true }), true), false, "Ctrl on a Mac shows the badges");
  assert.equal(heldAlone(k({ ctrlKey: true }), false), true, "Ctrl off the Mac doesn't");
  assert.equal(heldAlone(k({ metaKey: true }), false), false, "the Windows key off the Mac does");
  for (const key of ["Meta", "Control", "1", "9"]) assert.equal(keepsHints(key), true, `${key} takes the badges away`);
  for (const key of ["c", "k", "0", "Enter", "Shift"]) assert.equal(keepsHints(key), false, `⌘${key} leaves the badges up`);
  assert.equal(JUMP_WAIT, 200, "the wait isn't 200 ms");
});

test("The badges go on the rows ⌘1 to ⌘9 open, take the time's place, and are kept from overlays and terminals", () => {
  const app = read("App.tsx");
  // The open list's rows, whichever place it is (the rail, 2026-12-22): a bot's and a group's have no data-row (rail.test.ts).
  assert.match(app, /const sidebarRows = \(\) => \[\.\.\.document\.querySelectorAll<HTMLElement>\("\.lc-list :is/);
  assert.match(app, /watchJumpHints\(\{ mac: os\.macKeys, rows: sidebarRows, label: \(n\) => os\.keys\(`mod\+\$\{n\}`\), named: \(id\) => \(hasOpenModal\(\) && id !== "commands" && !LIST_KEYS\.includes\(id\) \? "" : hintKeys\(id\)\), blocked: \(\) => heldOverList\(\) \|\| Boolean\(document\.activeElement\?\.closest\("\.xterm"\)\) \}\)/, "the badges aren't on ⌘1 to ⌘9's rows, or show over an overlay or a terminal");
  const css = read("rail.css");
  assert.match(css, /\.lc-app \[data-jump\]::after,\s*\.lc-pop-panel \[data-jump\]::after \{\s*content: attr\(data-jump\);/, "nothing draws the badge");
  assert.match(css, /\.lc-app \.lc-sb-ln\[data-jump\] :is\(\.lc-sb-ln-at, \.lc-sb-ln-acts\),[^{]*\{\s*visibility: hidden;/, "the badge is drawn over the row's time or actions");
  const hints = read("jump-hints.ts");
  // The window's watcher takes its rules from the module the tests run, so the two can't drift apart.
  assert.match(hints, /import \{ heldAlone, JUMP_WAIT, keepsHints \} from "\.\/jump-keys\.ts";/);
  assert.match(hints, /addEventListener\("blur", away\)/, "the badges stay up when the window loses the key's release");
});
