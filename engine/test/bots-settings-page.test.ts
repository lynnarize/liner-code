/*
  A bot's settings over the whole window (ui/src/app/bots/BotSettings.tsx): what is under them is out of reach and comes back, the way
  out asks about words that aren't saved, whose the bot is said to be, and a server's page, whose frame fills the window for them.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot } from "../../contracts/src/index.ts";
import { metByCustomers, whoseLine } from "../../ui/src/app/bots/server-words.ts";
import { readToWindow } from "../../ui/src/app/bots/server-page.ts";
import { holdUnder, LEAVE, leaveBotSettings } from "../../ui/src/app/bots/settings/over-window.ts";
import { anyModal, butPages } from "../../ui/src/app/menu-keys.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");

/** A part of the shell: its class, whether it is inert, and who is told when that changes. */
class Part {
  private inert = false;
  heard: (() => void)[] = [];
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  matches(q: string) {
    return q.split(",").some((s) => s.trim() === `.${this.name}`);
  }
  hasAttribute(_: string) {
    return this.inert;
  }
  setAttribute(_: string, _v: string) {
    this.inert = true;
    this.heard.forEach((f) => f());
  }
  removeAttribute(_: string) {
    this.inert = false;
    this.heard.forEach((f) => f());
  }
}
/** The shell with the page in it, and whether the app's Settings are up; `go` runs with them in place of the browser's own. */
function shell(go: (s: { side: Part; edge: Part; sheet: Part; notices: Part; page: Part; hold: () => () => void; settings: (up: boolean) => void }) => void) {
  const [side, edge, sheet, notices, page] = ["lc-side", "lc-side-rail", "lc-paper", "l-toaster", "lc-bsp"].map((n) => new Part(n));
  const children = [side, edge, sheet, notices, page];
  let up = false;
  const g = globalThis as Record<string, unknown>;
  const was = { MutationObserver: g.MutationObserver, document: g.document };
  g.document = { querySelector: () => (up ? {} : null) };
  g.MutationObserver = class {
    private at: Part[] = [];
    private f: () => void;
    constructor(f: () => void) {
      this.f = f;
    }
    observe(el: Part) {
      this.at.push(el);
      el.heard.push(this.f);
    }
    disconnect() {
      for (const el of this.at) el.heard = el.heard.filter((f) => f !== this.f);
    }
  };
  try {
    go({ side, edge, sheet, notices, page, hold: () => holdUnder(Object.assign(page, { parentElement: { children } })), settings: (v) => void (up = v) });
  } finally {
    Object.assign(g, was);
  }
}
const held = (...p: Part[]) => p.map((x) => x.hasAttribute("inert"));

test("Under a bot's settings the lists and the chat are out of reach, notices aren't, and all of it is back once they close", () => {
  shell(({ side, edge, sheet, notices, page, hold }) => {
    const letGo = hold();
    assert.deepEqual(held(side, edge, sheet), [true, true, true]);
    assert.deepEqual(held(notices, page), [false, false]);
    letGo();
    assert.deepEqual(held(side, edge, sheet), [false, false, false]);
    // Let go of for good: what the app does with them afterwards is its own.
    side.setAttribute("inert", "");
    side.removeAttribute("inert");
    assert.deepEqual(held(side), [false]);
  });
});

test("Settings opened from a bot's settings and closed again leave the chat under them out of reach, and closed first the app still holds it", () => {
  shell(({ side, sheet, hold, settings }) => {
    const letGo = hold();
    settings(true);
    // The app lets go of its own hold as its Settings close (App.tsx).
    settings(false);
    for (const p of [side, sheet]) p.removeAttribute("inert");
    assert.deepEqual(held(side, sheet), [true, true]);
    // The bot deleted while Settings stand over its page: the page goes, and what the app holds stays held.
    settings(true);
    letGo();
    assert.deepEqual(held(side, sheet), [true, true]);
  });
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

test("A server's page asks the window for its whole room while a bot's settings are up in it, and gives it back", () => {
  assert.deepEqual([readToWindow({ liner: "whole", on: true, x: 1 }), readToWindow({ liner: "whole", on: "yes" })], [{ liner: "whole", on: true }, { liner: "whole", on: false }]);
  assert.match(ui("bots/ServerFrame.tsx"), /if \(Boolean\(page\) !== whole\) tell\(\{ liner: "whole", on: \(whole = Boolean\(page\)\) \}\);/);
  // Its own top row moves the window then, in the place of the chat's.
  assert.match(ui("bots/ServerFrame.tsx"), /page \? page\.querySelectorAll<HTMLElement>\("\.lc-bsp-bar"\)/);
  assert.match(ui("bots/ServerPage.tsx"), /const letGo = holdUnder\(paper\);/);
  assert.match(ui("bots/server-page.css"), /\.lc-srvp\[data-whole\] \{\s*position: fixed;\s*inset: 0;/);
});

test("A bot's settings fill the window over everything but the app's Settings, menus and notices, and move the window by their top row", () => {
  const css = ui("bots/settings/page.css");
  const page = /\.lc-bsp \{([^}]*)\}/.exec(css)![1];
  assert.match(page, /position: fixed;\s*inset: 0;/);
  const z = (s: string) => Number(/z-index: (\d+);/.exec(s)![1]);
  assert.ok(z(page) < z(/\.lc-st-pop \{([^}]*)\}/.exec(ui("settings.css"))![1]), "Settings opened from it would be under it");
  assert.match(css, /max\(16px, calc\(var\(--lc-lights-x, 0px\) \+ 12px\)/, "the back arrow stands clear of the window's lights");
  const s = ui("bots/BotSettings.tsx");
  assert.match(s, /<header className="lc-bsp-bar" data-drag/);
  assert.match(s, /createPortal\([\s\S]*document\.querySelector\("\.lc-app"\) \?\? document\.body,\s*\);/, "outside the sheet, which is inert under it");
  assert.match(s, /role="dialog"\s*aria-modal="true"/, "the app's own keys are held as under any dialog");
});

test("The × of a bot's settings closes them from any part, asks first about words that aren't saved, and gives the focus back to what opened them", () => {
  const s = ui("bots/BotSettings.tsx");
  assert.match(s, /flushSync\(\(\) => inner\.current\?\.\(\)\);\s*if \(inner\.current\) return false;\s*onClose\(\);/);
  // Pressed twice, the question it asked was its own answer, and the words went.
  assert.match(s, /const asks = [^\n]*\[role="alertdialog"\][^\n]*\n\s*if \(asks\) return asks\.focus\(\), false;/);
  assert.match(s, /aria-label="Close its settings" title="Close" onClick=\{shut\}/);
  assert.match(s, /const leave = \(\) => \(inner\.current \? inner\.current\(\) : part \? setPart\(null\) : onClose\(\)\);/, "Escape goes back a step at a time");
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /if \(!settings\) opener\.current = from;/, "asked for again while they are up, it is still the first");
  assert.match(chat, /canTake\(opener\.current\) \? opener\.current : pill\.current/);
});

test("Going to another page, or to a bot's own chat under its settings, closes them first, and stays where they ask about words that aren't saved", () => {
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
  // Everywhere the window's own keys, its menus, a notice and ⌘K take it: a page, a face, back and forward, the lists nobody would see move.
  for (const from of ["const go = (v: View) => {", "const step = (from: View[], to: View[]) => {", "const newThing = (at: RailPlace) => {", "const toggleList = ", "const switchFace = ", 'if (is(e, "face")', "const row = sidebarRows()[n - 1];"]) assert.ok(asked(from), from);
  assert.doesNotMatch(app, /onSelect: \(\) => setFace\(/);
  // In a server's page they are up in its frame, which is asked there.
  assert.match(ui("bots/ServerPage.tsx"), /frame\.current\?\.contentWindow && !leaveBotSettings\(frame\.current\.contentWindow\) && e\.preventDefault\(\)/);
});

test("The app's shortcuts and menu items work over a bot's settings, as over the app's own, and a pop-up of theirs still holds them", () => {
  const el = (cls: string) => ({ matches: (q: string) => q === `.${cls}`, closest: () => null, checkVisibility: () => true });
  const [settings, dialog] = [el("lc-bsp"), el("lc-sheet")];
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

test("A server's page that loads again while a bot's settings filled the window gives the lists back", () => {
  assert.match(ui("bots/ServerPage.tsx"), /if \(m\.liner === "up"\) \(setUp\(\(n\) => n \+ 1\), setWhole\(false\), setOver\(false\)\);/);
});

test("A switch that is on has one colour in a bot's settings and in its profile, where the same routines stand", () => {
  assert.match(ui("bots/settings/settings.css"), /\.l-scope :is\(\.lc-bs, \.lc-pf\) \.l-switch\[data-on\] \{\s*background: var\(--l-accent\);/);
});
