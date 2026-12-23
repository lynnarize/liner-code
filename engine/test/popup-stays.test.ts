/*
  Two pop-up behaviours the person asked for on 2026-12-12, read as source as the other UI tests do. The session details card
  stays up while the person works elsewhere and keeps its whole width in a narrow chat, lying over the panel beside it; the
  Reviewer pop-up shuts when its "Reviewer settings" opens Settings, rather than stay over the page it opened.
  Run with `node --test engine/test/popup-stays.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const app = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const sheet = (path: string) => app(path).replace(/\/\*[\s\S]*?\*\//g, "");
/** The body of the first rule whose selector is exactly `sel`, from `css`. */
const rule = (css: string, sel: string) => {
  const at = css.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `no rule ${sel}`);
  return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
};
const value = (body: string, prop: string) => body.match(new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+);`))?.[1].trim();

test("The details card stays up when the person presses in the chat, the panel or the message box", () => {
  const session = app("Session.tsx");
  const at = session.indexOf("  useEffect(() => {\n    if (!cardShown) return;");
  assert.ok(at >= 0, "the card's own effect is gone");
  const effect = session.slice(at, session.indexOf("}, [cardShown]);", at));
  assert.doesNotMatch(effect, /pointerdown|onDown/, "a press outside the card still puts it away");
  assert.doesNotMatch(session, /closest\("\.lc-stage, \.lc-thread-foot"\)/, "a press in the chat or the message box still puts the card away");
  // Its toggle, the top row's button and ⇧⌘I, still flips it.
  assert.match(session, /const toggleDetails = \(\) => toggleCard\(dock\.open, thread\.id\);/);
});

test("Escape puts the details card away only while focus is in it, so Escape in the message box is the message box's", () => {
  const session = app("Session.tsx");
  const at = session.indexOf("  useEffect(() => {\n    if (!cardShown) return;");
  const effect = session.slice(at, session.indexOf("}, [cardShown]);", at));
  const guard = effect.indexOf('if (!(e.target instanceof Element && e.target.closest(".lc-pin"))) return;');
  assert.ok(guard >= 0, "Escape anywhere in the window puts the card away");
  assert.ok(guard < effect.indexOf("setSessionOpen(false);"), "the card shuts before it asks where the Escape came from");
  // A menu or a dialog opened from inside the card has the Escape first.
  assert.match(effect, /anyModal\(document\.querySelectorAll\(MODAL\)\)\) return;/);
  // It takes no focus as it opens, so the message box keeps the caret.
  assert.doesNotMatch(app("Env.tsx").slice(app("Env.tsx").indexOf("export function DetailsCard")), /autoFocus|\.focus\(/, "the card pulls the focus in as it opens");
});

test("In a chat narrower than the details card the card keeps its whole width and lies over the panel beside it", () => {
  const css = sheet("app.css");
  const pin = rule(css, ".lc-pin");
  assert.equal(value(pin, "width"), "calc(var(--lc-pin-w) + 20px)");
  assert.equal(value(pin, "max-width"), undefined, "the card is squeezed into the chat's column");
  assert.equal(value(pin, "right"), "min(0px, 100cqi - var(--lc-pin-w) - 20px)", "a card wider than the thread is cut at the thread's left end rather than run on over the panel");
  assert.equal(value(pin, "overflow"), "visible", "the column clips the card");
  // Beside the panel the thread is drawn over it while the card is up, so the card is not under the panel where they meet.
  assert.equal(value(rule(css, '.lc-session .lc-body > .lc-thread[data-room="card"]:is([data-card="on"], [data-card="open"])'), "z-index"), "3", "the panel is drawn over the card");
  // With the panel over the paper (a session under 786) the card still floats over it, as over the whole window.
  const narrow = [...css.matchAll(/@container lc-session \(max-width: 786px\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  assert.match(narrow, /\.lc-session\[data-panel\] \.lc-thread > :not\(\.lc-top\):not\(\.lc-pin\) \{\s*visibility: hidden;/, "the card is hidden with the chat under a narrow session's panel");
  const thread = narrow.match(/\.lc-session\[data-panel\] \.lc-body > \.lc-thread \{([^}]*)\}/)?.[1] ?? "";
  assert.equal(value(thread, "z-index"), "3", "a narrow session's panel is drawn over the card");
  assert.equal(value(thread, "pointer-events"), "none", "the thread drawn over a narrow session's panel takes the panel's presses");
  assert.match(narrow, /\.lc-session\[data-panel\] \.lc-thread > \.lc-top \{\s*pointer-events: auto;/, "the top row's buttons take no press over a narrow session's panel");
});

test("Pressing Reviewer settings shuts the Reviewer pop-up as Settings opens", () => {
  const session = app("Session.tsx");
  const menu = session.slice(session.indexOf("function ReviewerMenu("), session.indexOf("function ScriptsPick("));
  assert.match(menu, /className="lc-rvm-link l-focus" onClick=\{\(\) => \(close\(\), window\.dispatchEvent\(new CustomEvent\("lc:open-settings", \{ detail: "agentic" \}\)\)\)\}>\s*Reviewer settings/, "the Reviewer pop-up stays over Settings");
  // The Reviewer's menu opens beside the ··· menu's row: what it is handed closes that menu, and itself with it.
  assert.match(session, /reviewer=\{\(close\) => <ReviewerRow thread=\{thread\} close=\{close\} \/>\}/, "the row is not handed the menu's close");
  assert.match(session, /<ReviewerMenu thread=\{thread\} on=\{on\} close=\{close\} \/>/, "the menu is not handed the pop-up's close");
});
