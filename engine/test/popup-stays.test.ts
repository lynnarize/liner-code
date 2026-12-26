/*
  Two behaviours the person asked for on 2026-12-12, read as source as the other UI tests do: in a narrow session what lies over the chat
  leaves the top row in reach (the details card that was the other half of it went on 2026-12-26; session-list.test.ts has the list), and the
  Reviewer pop-up shuts when its "Reviewer settings" opens Settings, rather than stay over the page it opened.
  Run with `node --test engine/test/popup-stays.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const app = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const sheet = (path: string) => app(path).replace(/\/\*[\s\S]*?\*\//g, "");
const value = (body: string, prop: string) => body.match(new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+);`))?.[1].trim();

test("In a session too narrow for the panel beside the chat, the panel lies over the chat and the top row keeps its presses", () => {
  const css = sheet("app.css");
  const narrow = [...css.matchAll(/@container lc-session \(max-width: 786px\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  assert.match(narrow, /\.lc-session\[data-panel\] \.lc-thread > :not\(\.lc-top\) \{\s*visibility: hidden;/, "the chat stays in sight under a narrow session's panel");
  const thread = narrow.match(/\.lc-session\[data-panel\] \.lc-body > \.lc-thread \{([^}]*)\}/)?.[1] ?? "";
  assert.equal(value(thread, "z-index"), "3", "a narrow session's panel is drawn over the top row");
  assert.equal(value(thread, "pointer-events"), "none", "the thread drawn over a narrow session's panel takes the panel's presses");
  assert.match(narrow, /\.lc-session\[data-panel\] \.lc-thread > \.lc-top \{\s*pointer-events: auto;/, "the top row's buttons take no press over a narrow session's panel");
});

test("Pressing Reviewer settings shuts the Reviewer pop-up as Settings opens", () => {
  const session = app("Session.tsx");
  const menu = session.slice(session.indexOf("function ReviewerMenu("), session.indexOf("function ScriptsPick("));
  assert.match(menu, /<Row title="Reviewer settings"[^\n]*onPick=\{\(\) => \(close\(\), window\.dispatchEvent\(new CustomEvent\("lc:open-settings", \{ detail: "agentic" \}\)\)\)\} \/>/, "the Reviewer pop-up stays over Settings");
  assert.match(session, /<ReviewerMenu thread=\{thread\} on=\{on\} close=\{close\} \/>/, "the menu is not handed the pop-up's close");
});
