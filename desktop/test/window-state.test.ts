import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterCrash, BOT_WINDOW, botFrame, BotWindows, closeOf, forMain, hideEvery, isId, MenuFaces, saysItself, senderOf, type Hideable } from "../src/window-state.ts";

test("a page that keeps going is loaded again three times a minute, then asked about once, not once a crash", () => {
  let gone: number[] = [];
  const steps: string[] = [];
  for (const at of [0, 1000, 2000]) {
    const s = afterCrash(gone, at, false);
    gone = s.gone;
    steps.push(s.then);
  }
  assert.deepEqual(steps, ["reload", "reload", "reload"]);
  const ask = afterCrash(gone, 3000, false);
  assert.equal(ask.then, "ask");
  // While that question is up, more crashes add no dialog over it.
  assert.equal(afterCrash(ask.gone, 4000, true).then, "nothing");
  // A minute later the count starts again.
  assert.equal(afterCrash(ask.gone, 70_000, false).then, "reload");
});

test("closing the last window open keeps the app as one window did, whichever window it is, and any other just closes", () => {
  // A New Window and the first one: the first closed for good, then the second, which was made as a secondary one, was
  // destroyed too on a Mac, leaving no window for the Dock to show; elsewhere it quit with sessions at work, unasked.
  assert.equal(closeOf({ open: 2, quitting: false, mac: true }), "close");
  assert.equal(closeOf({ open: 1, quitting: false, mac: true }), "hide");
  assert.equal(closeOf({ open: 1, quitting: false, mac: false }), "ask");
  assert.equal(closeOf({ open: 1, quitting: true, mac: true }), "close", "a quit closes it for good");
  // main.ts decides with it, by the windows open, never by which one was made first.
  const main = readFileSync(join(import.meta.dirname, "..", "src", "main.ts"), "utf8");
  // The app's own windows alone: a bot's window (below) shows one chat, and keeping only that would leave no way back into the app.
  assert.match(main, /closeOf\(\{ open: botWindows\.mains\(windows\.values\(\)\)\.length, quitting, mac: isMac \}\)/);
  assert.doesNotMatch(main, /if \(quitting \|\| secondary \|\| windows\.size > 1\) return;/);
});

/** A window as senderOf sees it: its page and that page's top frame. */
const pageWindow = (name: string) => {
  const mainFrame = { name: `${name}'s top frame` };
  return { name, gone: false, isDestroyed() { return this.gone; }, webContents: { mainFrame } };
};

test("a bridge call from any of the app's windows is that window's, focused or not, and one from anything else is no window's", () => {
  const first = pageWindow("first");
  const second = pageWindow("New Window");
  const windows = [first, second];
  // The New Window behind the first sends its status and badge: it's answered, as its own window.
  assert.equal(senderOf(windows, second.webContents, second.webContents.mainFrame), second);
  assert.equal(senderOf(windows, first.webContents, first.webContents.mainFrame), first);
  // A frame inside a window's page (the Browser surface's, a panel's) is never the window, nor is a gone frame.
  assert.equal(senderOf(windows, second.webContents, { name: "the Browser surface's frame" }), undefined);
  assert.equal(senderOf(windows, second.webContents, null), undefined);
  // One window's page can't speak with another's frame, and a page of no window (a snapshot's) is no one's.
  assert.equal(senderOf(windows, first.webContents, second.webContents.mainFrame), undefined);
  const shot = pageWindow("snapshot");
  assert.equal(senderOf(windows, shot.webContents, shot.webContents.mainFrame), undefined);
  // A window that has gone answers nothing.
  second.gone = true;
  assert.equal(senderOf(windows, second.webContents, second.webContents.mainFrame), undefined);
});

test("the bridge in main.ts takes a call from any of its windows and acts on the window it came from", () => {
  const main = readFileSync(join(import.meta.dirname, "..", "src", "main.ts"), "utf8");
  assert.match(main, /const w = senderOf\(windows\.values\(\), e\.sender, e\.senderFrame\);\n  if \(!w \|\| !ours\(e\.senderFrame\?\.url \?\? ""\)\) return \{ ok: false, value: "Not the app's page\." \};/);
  assert.doesNotMatch(main, /e\.sender !== win\.webContents/);
  assert.match(main, /await handle\(str\(method\), \(params \?\? \{\}\) as Record<string, unknown>, w\)/);
  // A snapshot, a zoom and a folder dialog are the calling window's, not whichever was focused last.
  assert.match(main, /from\.webContents\.capturePage\(/);
  assert.match(main, /return from\.isMaximized\(\) \? from\.unmaximize\(\) : from\.maximize\(\);/);
  assert.match(main, /dialog\.showOpenDialog\(from, /);
});

/** A window as hideEvery sees it, writing down what was done to it. */
class FakeWindow implements Hideable {
  did: string[] = [];
  full: boolean;
  gone = false;
  leave: (() => void) | undefined;
  constructor(full = false) {
    this.full = full;
  }
  isDestroyed() {
    return this.gone;
  }
  isFullScreen() {
    return this.full;
  }
  setFullScreen(on: boolean) {
    this.did.push(on ? "full screen" : "leave full screen");
  }
  once(_event: "leave-full-screen", f: () => void) {
    this.leave = f;
  }
  hide() {
    this.did.push("hide");
  }
}

test("a quit that waits puts every window out of sight, a New Window too, and says which it hid", () => {
  const first = new FakeWindow();
  const second = new FakeWindow();
  const gone = new FakeWindow();
  gone.gone = true;
  const hid = hideEvery([first, second, gone], () => true);
  assert.deepEqual(first.did, ["hide"]);
  assert.deepEqual(second.did, ["hide"], "the window not focused is hidden as well");
  assert.deepEqual(gone.did, []);
  assert.deepEqual(hid, [first, second], "to be shown again if the quit is called off");
});

test("a full-screen window leaves full screen first and is hidden once out of it, unless the quit was called off by then", () => {
  const full = new FakeWindow(true);
  let waiting = true;
  hideEvery([full], () => waiting);
  assert.deepEqual(full.did, ["leave full screen"]);
  full.leave?.();
  assert.deepEqual(full.did, ["leave full screen", "hide"]);
  const back = new FakeWindow(true);
  hideEvery([back], () => waiting);
  waiting = false;
  back.leave?.();
  assert.deepEqual(back.did, ["leave full screen"], "you came back meanwhile: it stays");
});

test("main.ts hides and brings back every window for a quit that waits, and puts the material and lights on each window", () => {
  const main = readFileSync(join(import.meta.dirname, "..", "src", "main.ts"), "utf8");
  assert.match(main, /hidForWaiting = hideEvery\(windows\.values\(\), \(\) => !!waiting\);/);
  assert.match(main, /for \(const w of hidForWaiting\) if \(!w\.isDestroyed\(\) && w !== win\) w\.showInactive\(\);/);
  // The material is each window's: the one being made, shown or going full screen, and every window when Settings picks one.
  assert.match(main, /function applyMaterial\(w: BrowserWindow\)/);
  assert.doesNotMatch(main, /applyMaterial\(\)/);
  assert.match(main, /case "setMaterial": \{[\s\S]*?return applyMaterialEverywhere\(\);/);
  assert.match(main, /for \(const w of windows\.values\(\)\) applyMaterial\(w\);/);
  // The lights go to the page of the window they were read from.
  assert.match(main, /const syncLights = \(w: BrowserWindow\) => !w\.isDestroyed\(\) && w\.webContents\.send\("liner:lights", lights\(w\)\);/);
  assert.doesNotMatch(main, /syncLights\(\)/);
});

test("the File menu follows the window in front: a New Window in Code leaves ⌘W as Close Design in the window showing a design", () => {
  const faces = new MenuFaces();
  // The first window, in front, shows a design: File › Close Design takes ⌘W.
  assert.equal(faces.set(1, { face: "design", design: true }, true), true, "the menu isn't built for the design that shows");
  assert.deepEqual(faces.shown, { face: "design", design: true });
  // A New Window opens in Code and comes to the front: ⌘W is Close Window there.
  assert.equal(faces.focus(2), true);
  assert.equal(faces.set(2, { face: "code", design: false }, true), false, "the window's own face was already shown");
  assert.deepEqual(faces.shown, { face: "code", design: false });
  // Back in the first window, still showing its design: ⌘W closes the design again, not the whole window.
  assert.equal(faces.focus(1), true);
  assert.deepEqual(faces.shown, { face: "design", design: true });
  // A window behind that changes what it shows changes nothing in the menu until it comes to the front.
  assert.equal(faces.set(2, { face: "security", design: false }, false), false);
  assert.deepEqual(faces.shown, { face: "design", design: true });
  assert.equal(faces.focus(2), true);
  assert.deepEqual(faces.shown, { face: "security", design: false });
  // A window gone is forgotten; one never heard from reads as Code.
  faces.forget(1);
  assert.equal(faces.focus(1), true);
  assert.deepEqual(faces.shown, { face: "code", design: false });
});

test("main.ts keeps each window's face and builds the menu for the one in front", () => {
  const main = readFileSync(join(import.meta.dirname, "..", "src", "main.ts"), "utf8");
  assert.match(main, /if \(menuFaces\.set\(from\.id, \{ face: next, design \}, from\.isFocused\(\)\)\) buildMenu\(\);/, "setMenuFace isn't kept per window");
  assert.match(main, /w\.on\("focus", \(\) => \(bot \|\| \(win = w\), emitWindowState\(\), menuFaces\.focus\(w\.id\) && buildMenu\(\)\)\);/, "the menu doesn't follow the window brought to the front");
  assert.match(main, /menuFaces\.forget\(w\.id\);/);
  assert.match(main, /const \{ face: menuFace, design: menuDesign \} = menuFaces\.shown;/);
  assert.doesNotMatch(main, /^let menuFace\b|^let menuDesign\b/m, "one face for the whole app is still kept");
});

/* ---------- A bot's chat in a window of its own (New window in the Bots list) ---------- */

test("a bot has one window of its own at most, found by its bot and by its chat, and never counted among the app's own", () => {
  const main = pageWindow("main");
  const cove = pageWindow("Cove");
  const pilot = pageWindow("Pilot");
  const bots = new BotWindows<typeof main>();
  bots.add({ bot: "bot_cove", thread: "th_cove", w: cove });
  bots.add({ bot: "bot_pilot", thread: "th_pilot", w: pilot });
  assert.equal(bots.get("bot_cove"), cove, "a second press made a second window");
  assert.equal(bots.withChat("th_pilot"), pilot);
  assert.equal(bots.withChat("th_other"), undefined);
  assert.equal(bots.withChat(undefined), undefined);
  assert.equal(bots.shown(main), undefined);
  assert.deepEqual(bots.mains([main, cove, pilot]), [main]);
  // The app's window closed beside them: it is the last of its own, so a Mac hides it and the app goes on.
  assert.equal(closeOf({ open: bots.mains([main, cove, pilot]).length, quitting: false, mac: true }), "hide");
  bots.forget(cove);
  assert.equal(bots.get("bot_cove"), undefined);
  pilot.gone = true;
  assert.equal(bots.get("bot_pilot"), undefined, "a window that has gone is brought forward");
});

test("a notice shows while a bot's own window is in front, unless it is about that window's chat, and never over the app's own window", () => {
  const thread = "th_cove";
  assert.equal(saysItself(undefined, thread), false, "in another app nothing here says it");
  assert.equal(saysItself({}, "th_other"), true, "the app's lists say it");
  assert.equal(saysItself({ bot: { thread } }, thread), true);
  // That window has no list: a session that asked, with the app's window hidden, was said nowhere.
  assert.equal(saysItself({ bot: { thread } }, "th_other"), false);
  assert.equal(saysItself({ bot: { thread } }, undefined), false);
});

test("a bot's window asks the app's own only for the few things it has no page for, and its address takes an id and nothing else", () => {
  for (const c of ["open:th_1", "settings:tools", "settings:projects", "usage", "new-bot", "edit-bot:b_cove", "places", "places-add"]) assert.equal(forMain(c), c);
  for (const c of ["", "open:", "open:a b", "open-path:/etc", "close-design", "settings:../x", "settings:Tools", "updates", "usage\nopen:x", "edit-bot:", "edit-bot:../x", "edit-bot:a b", `edit-bot:${"x".repeat(81)}`]) assert.equal(forMain(c), undefined, c);
  assert.ok(isId("bot_cove") && isId("th_mxynfnhteinllo"));
  for (const v of ["", "../x", "a&token=1", "a b", "x".repeat(81)]) assert.equal(isId(v), false, v);
});

test("a bot's window opens where the last one was left, a step aside of one that stands there, and in the middle when that is off the screen", () => {
  const area = { x: 0, y: 25, width: 1440, height: 875 };
  const kept = { x: 100, y: 60, width: 480, height: 760 };
  assert.equal(botFrame(undefined, [], area), undefined);
  assert.deepEqual(botFrame(kept, [], area), kept);
  assert.deepEqual(botFrame(kept, [kept], area), { ...kept, x: 126, y: 86 }, "the second hid the first");
  assert.deepEqual(botFrame(kept, [kept, { ...kept, x: 126, y: 86 }], area), { ...kept, x: 152, y: 112 });
  assert.equal(botFrame({ ...kept, x: 3000 }, [], area), undefined, "it opened on a screen that is gone");
  assert.equal(botFrame({ ...kept, width: 200 }, [], area), undefined);
  assert.ok(BOT_WINDOW.minWidth <= BOT_WINDOW.width && BOT_WINDOW.minHeight <= BOT_WINDOW.height);
});

test("a bot's window is made as every window is, with the same preload, sandbox and guards, and takes nothing of the app's own window", () => {
  const main = readFileSync(join(import.meta.dirname, "..", "src", "main.ts"), "utf8");
  // One place makes the app's windows, so navigation, new windows, webviews and the bridge's check hold for this one too.
  assert.equal(main.match(/webPreferences: \{ preload:/g)?.length, 1);
  assert.match(main, /const w = createWindow\(true, \{ bot, thread \}\);\s*void w\.loadURL\(pageOf\(w\)\);/);
  assert.match(main, /if \(!isId\(bot\) \|\| !isId\(thread\) \|\| !appOrigin\) throw/);
  assert.match(main, /const there = botWindows\.get\(bot\);\s*if \(there\) return front\(there\);/);
  // It is never the window the menu's commands, a link and the Dock go to, it keeps its place apart, and it just closes.
  assert.match(main, /if \(bot\) botWindows\.add\(\{ \.\.\.bot, w \}\);\s*else if \(!win \|\| !secondary\) win = w;/);
  assert.match(main, /w\.on\("focus", \(\) => \(bot \|\| \(win = w\),/);
  assert.match(main, /if \(bot\) prefs\.botBounds = w\.getNormalBounds\(\);\s*if \(bot\) return savePrefs\(\);/);
  assert.match(main, /w\.on\("close", \(e\) => \{\s*if \(bot\) return;/);
  // An engine back on another port moves it with its bot in the address.
  assert.match(main, /for \(const w of windows\.values\(\)\) if \(!w\.isDestroyed\(\)\) void w\.loadURL\(pageOf\(w\)\);/);
  // The page can close no window but one of these.
  assert.match(main, /case "closeWindow":\s*if \(botWindows\.shown\(from\)\) from\.close\(\);/);
});
