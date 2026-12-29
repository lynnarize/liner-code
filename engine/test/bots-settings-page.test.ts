/*
  A bot's settings over its chat (ui/src/app/bots/BotSettings.tsx): the lists beside them stay in reach and the chat under them isn't, the
  way out asks about words that aren't saved, whose the bot is said to be, and the same in a server's page.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot } from "../../contracts/src/index.ts";
import { metByCustomers, whoseLine } from "../../ui/src/app/bots/server-words.ts";
import { readToWindow } from "../../ui/src/app/bots/server-page.ts";
import { BACK, escapeBeside, heldOver, keysInside, LEAVE, leaveBotSettings, stepBotSettings } from "../../ui/src/app/bots/settings/over-window.ts";
import { anyModal, butPages, MODAL } from "../../ui/src/app/menu-keys.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");

test("A bot's settings stand on the sheet of its chat, up to the lists and no further: the chat is out of reach under them, the lists and their edge aren't", () => {
  const s = ui("bots/BotSettings.tsx");
  const chat = ui("bots/BotChat.tsx");
  // In the chat's own box, so its place, corners and edge are the sheet's own and go with the lists' edge as that moves.
  assert.doesNotMatch(s, /createPortal|querySelector\("\.lc-app"\)/, "drawn outside the sheet, over the lists");
  const page = /\.lc-bsp \{([^}]*)\}/.exec(ui("bots/settings/page.css"))![1];
  assert.match(page, /position: absolute;\s*inset: 0;/);
  assert.doesNotMatch(page, /fixed|--lc-side|--lc-left/, "a width of the lists copied by hand");
  assert.match(ui("bots/bot-page.css"), /\.lc-onebot \{\s*position: relative;/);
  assert.match(/\.lc-paper \{([^}]*)\}/.exec(ui("app.css"))![1], /isolation: isolate;[\s\S]*overflow: clip;/, "the sheet no longer cuts them to its corners, nor keeps them under a list that floats");
  // What they cover, and only that: held as long as they are up, and let go of as they leave.
  assert.match(chat, /<div className="lc-body lc-bc-body" inert=\{settings \|\| undefined\}>/);
  assert.match(chat, /<\/div>\s*\{settingsLife\.mounted && <BotSettings bot=\{bot\} closing=\{settingsLife\.closing\} onClose=\{shutSettings\} \/>\}\s*<\/div>/, "inside what is out of reach");
  for (const f of ["bots/BotSettings.tsx", "bots/settings/over-window.ts", "bots/ServerPage.tsx"]) assert.doesNotMatch(ui(f), /lc-side\b[^\n]*inert|setAttribute\("inert"/, `${f} takes the lists out of reach`);
  // No dialog: a screen reader would be told that the lists aren't there.
  assert.match(s, /role="region"\s*aria-label=\{`\$\{bot\.name\}'s settings`\}/);
  assert.doesNotMatch(s, /role="dialog"|aria-modal/);
});

/** A page as the rules read it: what stands over it, and what has the keyboard. */
const over = (o: { settings?: boolean; menu?: boolean } = {}) => ({ querySelector: (q: string) => (o.settings && q === ".lc-st-pop" ? {} : null), querySelectorAll: () => (o.menu ? [{ closest: () => null, matches: () => false, checkVisibility: () => true }] : []) });
const escape = (o: object = {}) => ({ key: "Escape", defaultPrevented: false, isComposing: false, target: { closest: () => null }, ...o });

test("Escape goes back a step in a bot's settings from the lists beside them as well, but not from a field there, nor under a menu or a dialog", () => {
  assert.equal(escapeBeside(escape(), over()), true, "the keyboard on a bot's row does nothing");
  assert.equal(escapeBeside(escape({ target: { closest: () => ({}) } }), over()), false, "a folder's name being typed is left by it");
  for (const o of [{ key: "Enter" }, { defaultPrevented: true }, { isComposing: true }]) assert.equal(escapeBeside(escape(o), over()), false, JSON.stringify(o));
  assert.deepEqual([escapeBeside(escape(), over({ settings: true })), escapeBeside(escape(), over({ menu: true }))], [false, false], "what stands over them has its own");
  const s = ui("bots/BotSettings.tsx");
  assert.match(s, /if \(root\.current\?\.contains\(e\.target as Node\) \|\| !escapeBeside\(e, document\)\) return;/);
  // Asked for once more with their question on screen, the way out would drop the words with no answer.
  assert.match(s, /latest\.current = \(\) => \{\s*const asks = question\(\);\s*asks \? asks\.focus\(\) : leave\(\);\s*\};/);
});

test("Escape on the window's lists goes back a step in the settings of a bot on a server too, one at a time, and is the window's own while none are up there", () => {
  const frame = new EventTarget();
  assert.equal(stepBotSettings(frame), false, "with none up the key is taken from the window");
  // As BotSettings.tsx hears it: a part open, then the page itself.
  let depth = 2;
  let menu = false;
  frame.addEventListener(BACK, (e) => heldOver(over({ menu })) || (e.preventDefault(), depth--));
  assert.deepEqual([stepBotSettings(frame), depth], [true, 1]);
  menu = true;
  assert.deepEqual([stepBotSettings(frame), depth], [false, 1], "a menu open in the frame has its own Escape");
  assert.match(ui("bots/BotSettings.tsx"), /const back = \(e: Event\) => heldOver\(document\) \|\| \(e\.preventDefault\(\), latest\.current\(\)\);[\s\S]{0,120}window\.addEventListener\(BACK, back\);/, "words that aren't saved are asked about on the way, as inside");
  assert.match(ui("bots/ServerPage.tsx"), /const w = page\(\);\s*if \(w && escapeBeside\(e, document\) && stepBotSettings\(w\)\) \(e\.preventDefault\(\), e\.stopPropagation\(\)\);[\s\S]{0,120}document\.addEventListener\("keydown", back\);/);
});

test("As a bot's settings close, the keyboard goes back to what opened them only from inside them or from nowhere: on a row you pressed it stays there", () => {
  const body = {};
  const on = (what?: string) => ({ document: { body, activeElement: what === undefined ? null : what === "body" ? (body as { closest: () => null }) : { closest: (q: string) => (q === what ? {} : null) } } });
  assert.deepEqual([keysInside(on(".lc-bsp")), keysInside(on("body")), keysInside(on())], [true, true, true]);
  assert.equal(keysInside(on(".lc-side")), false, "a row of the list loses the keyboard to the chat");
  // In a server's page the frame still names what had the keyboard in it, whichever has it in the window.
  const framed = (outside: string) => ({ ...on(".lc-bsp"), frameElement: {}, parent: on(outside) });
  assert.deepEqual([keysInside(framed(".lc-srvp-f")), keysInside(framed(".lc-side")), keysInside(framed("body"))], [true, false, true]);
  assert.match(ui("bots/BotChat.tsx"), /const back = keysInside\(window\);\s*setSettings\(false\);\s*if \(back\) requestAnimationFrame\(/, "asked before they go");
});

test("Under a bot's name its settings say whose it is and where it lives, and not that it is private once customers write to it", () => {
  const telegram = { needs: [] } as unknown as Bot["telegram"];
  const lives = (state: string, name = "harbor", on = "s1") => ({ lives: { on, name, state, moveId: "", at: 0 } }) as Pick<Bot, "lives">;
  assert.equal(whoseLine({}, undefined, "this Mac"), "Private to you, on this Mac");
  assert.equal(whoseLine({}, undefined, "this PC"), "Private to you, on this PC");
  assert.equal(whoseLine({}, "harbor", "this Mac"), "Private to you, on harbor");
  assert.equal(whoseLine(lives("gone"), undefined, "this Mac"), "Private to you, on harbor");
  assert.equal(whoseLine(lives("leaving"), undefined, "this Mac"), "Private to you. Moving to harbor…");
  assert.equal(whoseLine({ telegram }, undefined, "this Mac"), "Your customers write to it on Telegram. It lives on this Mac");
  assert.equal(whoseLine({ telegram: { needs: ["start"] } as unknown as Bot["telegram"] }, undefined, "this Mac"), "Private to you, on this Mac", "nobody can write to it before the last step");
  assert.equal(metByCustomers({ telegram, ...lives("gone") }), false, "one that moved answers them there");
});

test("A bot's settings in a server's page keep to their frame, and what is pressed in the window's lists asks them first", () => {
  assert.equal(readToWindow({ liner: "whole", on: true }), undefined, "the frame no longer grows over the lists");
  for (const f of ["bots/ServerFrame.tsx", "bots/ServerPage.tsx", "bots/server-page.css"]) assert.doesNotMatch(ui(f), /"whole"|data-whole|srv-whole/, f);
  // Their own top row moves the window, in the place of the chat's under it.
  assert.match(ui("bots/ServerFrame.tsx"), /page \? page\.querySelectorAll<HTMLElement>\("\.lc-bsp-bar"\)/);
  // Asked in the frame's own window for as long as its page is there: nothing tells this one when they are up.
  assert.match(ui("bots/ServerPage.tsx"), /if \(!at\.ready\) return;\s*const leaves = \(e: Event\) => \{\s*const w = page\(\);\s*if \(w && !leaveBotSettings\(w\)\) e\.preventDefault\(\);\s*\};[\s\S]{0,500}window\.addEventListener\(LEAVE, leaves\);/);
});

test("The top row of a bot's settings moves the window and starts clear of what stands over it: the window's buttons with the lists hidden, its lights in a bot's own window", () => {
  const css = ui("bots/settings/page.css");
  assert.match(css, /max\(calc\(var\(--lc-in\) \+ 16px\), var\(--lc-bsp-in, 0px\), calc\(\(100% \+ var\(--lc-in\) - 752px\) \/ 2 \+ 14px\)\)/);
  assert.match(css, /\.lc-app:not\(\[data-sidebar\]\) \.lc-bsp \{\s*--lc-bsp-in: calc\(var\(--lc-in\) \+ var\(--lc-wb-in\)\);/);
  const [hidden, solo] = [css.indexOf(".lc-app:not([data-sidebar]) .lc-bsp"), css.indexOf(".lc-app.lc-solo .lc-bsp")];
  assert.ok(hidden > 0 && solo > hidden, "a bot's own window says nothing of lists, and its lights would lose to the buttons it hasn't");
  assert.match(css.slice(solo), /^[^{]*\{\s*--lc-bsp-in: calc\(var\(--lc-lights-x, 0px\) \+ 4px\);/);
  assert.match(ui("bots/BotSettings.tsx"), /<header className="lc-bsp-bar" data-drag/);
  // By the sheet's width and not the window's: the lists take their part of it.
  assert.match(css, /@container lc-session \(max-width: 560px\) \{\s*\.lc-bsp-pick/);
  assert.doesNotMatch(css, /@media \((?:max|min)-width/);
});

test("The × of a bot's settings closes them from any part, asks first about words that aren't saved, and gives the focus back to what opened them", () => {
  const s = ui("bots/BotSettings.tsx");
  assert.match(s, /flushSync\(\(\) => inner\.current\?\.\(\)\);\s*if \(inner\.current\) return false;\s*onClose\(\);/);
  // Pressed twice, the question it asked was its own answer, and the words went.
  assert.match(s, /const question = \(\) => [^\n]*\[role="alertdialog"\][^\n]*\n\s*const shut = \(\): boolean => \{\s*const asks = question\(\);\s*if \(asks\) return asks\.focus\(\), false;/);
  assert.match(s, /aria-label="Close its settings" title="Close" onClick=\{shut\}/);
  assert.match(s, /const leave = \(\) => \(inner\.current \? inner\.current\(\) : part \? setPart\(null\) : onClose\(\)\);/, "Escape goes back a step at a time");
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /if \(!settings\) opener\.current = from;/, "asked for again while they are up, it is still the first");
  assert.match(chat, /canTake\(opener\.current\) \? opener\.current : pill\.current/);
});

test("Another bot's row, a session, the rail, Hide and every other way to another page ask a bot's settings first, and stay where words there aren't saved", () => {
  const at = new EventTarget();
  assert.equal(leaveBotSettings(at), true, "with none up there is nothing in the way");
  let typed = true;
  let closed = 0;
  // As BotSettings.tsx hears it.
  at.addEventListener(LEAVE, (e) => (typed ? e.preventDefault() : closed++));
  assert.deepEqual([leaveBotSettings(at), closed], [false, 0]);
  typed = false;
  assert.deepEqual([leaveBotSettings(at), closed], [true, 1]);
  assert.match(ui("bots/BotSettings.tsx"), /const leaves = \(e: Event\) => way\.current\(\) \|\| e\.preventDefault\(\);\s*window\.addEventListener\(LEAVE, leaves\);/);
  const app = ui("App.tsx");
  const asked = (from: string) => {
    const i = app.indexOf(from);
    assert.ok(i > 0, from);
    return app.slice(i, i + 420).includes("leaveBotSettings()");
  };
  // Everywhere the lists, the rail, the window's own keys, its menus, a notice and ⌘K take it: a page, a face, back and forward.
  assert.match(app, /onBot=\{\(row\) => go\(\{ kind: "bot", \.\.\.ofRow\(row\) \}\)\}/, "a row in the list, that bot's own too");
  assert.match(app, /onApp: \(id\) => leaveBotSettings\(\) && setView\(/);
  assert.match(app, /if \(e\.type === "click" && !\(e\.target as Element\)\.closest\("\[aria-haspopup\]"\) && !leaveBotSettings\(\)\) return void \(e\.preventDefault\(\), e\.stopPropagation\(\)\);\s*pressedList/, "a design's row, whose page comes by itself a moment later");
  for (const from of ["const go = (v: View) => {", "const splitOn = (id: string, way: SplitWay) => {", "const step = (from: View[], to: View[]) => {", "const newThing = (at: RailPlace) => {", "const switchFace = ", 'if (is(e, "face")', "const row = sidebarRows()[n - 1];"]) assert.ok(asked(from), from);
  assert.doesNotMatch(app, /onSelect: \(\) => setFace\(/);
  // Hiding the list takes nothing from them: they stay, with what is being written there, and fill the room it leaves.
  // Another list takes no page's place: an icon of the rail asks nothing by itself, and where a page goes with it, go does (above).
  const place = app.slice(app.indexOf("const openPlace = (at: RailPlace) => {"), app.indexOf("const leaveFirst = "));
  assert.ok(place.length > 100 && !place.includes("leaveBotSettings"), "the settings leave for a list beside them");
  assert.doesNotMatch(place, /setView\(/, "a page opened there without go drops the words");
  assert.match(app, /const toggleList = \(\) => \(setPop\(null\), setSidebar\(/);
});

test("The app's shortcuts and menu items work over a bot's settings, as over the app's own, and a pop-up of theirs still holds them", () => {
  const el = (cls: string) => ({ matches: (q: string) => q === `.${cls}`, closest: () => null, checkVisibility: () => true });
  const [settings, dialog] = [el("lc-bsp"), el("lc-sheet")];
  assert.ok(MODAL.split(", ").includes(".lc-bsp"), "no dialog any more, they are looked for by name");
  assert.equal(anyModal([settings]), true, "the chat under them stays quiet");
  assert.equal(anyModal(butPages([settings])), false, "⌘, ⌘N and the menu bar do nothing over them");
  assert.equal(anyModal(butPages([settings, dialog])), true);
  assert.match(ui("App.tsx"), /const hasOpenModal = \(\) => anyModal\(butPages\(document\.querySelectorAll\(MODAL\)\)\);/);
  assert.match(ui("bots/ServerFrame.tsx"), /e\.key !== "Control" && anyModal\(butPages\(document\.querySelectorAll\(MODAL\)\)\)/, "and a server's page hands them on to the window");
});

test("A double click on the × of a bot's settings closes them alone, not the profile whose × is under it, nor opens it", () => {
  assert.match(ui("bots/BotPage.tsx"), /lc-pf-x" aria-label="Close" title="Close" onClick=\{\(e\) => e\.detail < 2 && onClose\(\)\}/);
  assert.match(ui("bots/BotChat.tsx"), /title="Show its profile" onClick=\{\(e\) => e\.detail < 2 && beside\("profile"\)\}/);
});

test("F6 goes from the lists to a bot's settings and back, past the chat that is out of reach under them", () => {
  const app = ui("App.tsx");
  assert.match(app, /\{ root: "\.lc-bsp:not\(\[data-closing\]\)", first: \[/);
  assert.match(app, /if \(!shows\(root\) \|\| root\.closest\("\[inert\]"\)\) continue;/);
});

test("A switch that is on has one colour in a bot's settings and in its profile, where the same routines stand", () => {
  assert.match(ui("bots/settings/settings.css"), /\.l-scope :is\(\.lc-bs, \.lc-pf\) \.l-switch\[data-on\] \{\s*background: var\(--l-accent\);/);
});

test("The band in the bot's colour reaches both edges of its settings: it stands behind what scrolls, where the room kept for the scrollbar can't cut it short", () => {
  const page = ui("bots/BotSettings.tsx");
  const css = ui("bots/settings/page.css");
  assert.match(page, /className="lc-bsp-band" aria-hidden \/>\s*<div ref=\{scroller\} className="lc-bs-scroll lc-bsp-scroll"/, "the band is inside what scrolls again, with a white strip at each side of it");
  assert.match(page, /className="lc-bs-scroll lc-bsp-scroll" onScroll=\{look\}>\s*<div className="lc-bsp-room" aria-hidden \/>/, "nothing keeps the band's height in the column");
  assert.match(page, /band\.current\.style\.translate = `0 \$\{-Math\.max\(0, at\)\}px`/, "the band no longer goes up with the page");
  assert.match(/\n\.lc-bsp-band \{([^}]*)\}/.exec(css)![1], /position: absolute;\s*top: 0;\s*right: 0;\s*left: 0;/);
  for (const at of ["", ".lc-bsp[data-in] "]) {
    const height = (part: string) => /height: ([^;]+);/.exec(css.slice(css.indexOf(`\n${at}${part} {`)))![1];
    assert.equal(height(".lc-bsp-room"), height(".lc-bsp-band"), "the column and the band don't agree on its height");
  }
});

test("A model's name too long for its chip is cut inside it, so the arrow stays in the box", () => {
  const css = ui("models.css");
  assert.match(css, /\.lc-mpop > \.lc-model \{\s*flex: 0 1 auto;\s*min-width: 0;\s*\}/);
  assert.match(css, /\.lc-mpop > \.lc-model > \.lc-pc-m \{\s*min-width: 0;\s*overflow: hidden;\s*text-overflow: ellipsis;/);
});
