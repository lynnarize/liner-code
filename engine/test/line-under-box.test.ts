/*
  The line under a session's message box, as the owner approved the drawing (2026-12-06: "built as drawn, but can be
  deactivated in option, also remove the compact button"): at the right how full the context is as a small pill (the redesign, 2026-12-22; it came back only nearly full before), amber once nearly full, its pop-up holding Compact; no Compact of its own. Its pull request left the line for the
  session's list on 2026-12-28, and its switch in Settings with it. The rule runs as a pure function
  (composer-rules.ts); the wiring is read from the source. Run with `node --test engine/test/line-under-box.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CONTEXT_WARN, contextWarns } from "../../ui/src/app/composer-rules.ts";

const source = (name: string) => readFileSync(new URL(`../../ui/src/app/${name}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}/g, "");
const composer = source("Composer.tsx");
const under = composer.slice(composer.indexOf("const server = useEngine"), composer.indexOf("const ready = Boolean(text"));

test("The context turns amber from three quarters full, and not before the tool says how full it is", () => {
  assert.equal(CONTEXT_WARN, 75);
  assert.equal(contextWarns(undefined), false);
  assert.equal(contextWarns(21), false);
  assert.equal(contextWarns(74), false);
  assert.equal(contextWarns(75), true);
  assert.equal(contextWarns(100), true);
});

test("The line says neither the session's pull request nor what it changed: both have their row in the list on the session (the owner, 2026-12-28)", () => {
  assert.doesNotMatch(under, /I\.pr\b|thread\.pr\b|onPr|<Lines |I\.changes/, "the same thing stands on the page twice again");
  assert.doesNotMatch(composer, /facts\?:/, "the session still hands over what the line no longer reads");
  assert.doesNotMatch(source("settings/Appearance.tsx") + source("look.ts"), /underFacts|Pull request under the box/, "a switch in Settings for what is gone");
  assert.match(source("session-list.ts"), /"pr"/, "the list on the session doesn't have it either");
  // Liner Security's fix sessions hid the line's ring when it was there; it left the line, and so did that rule.
  assert.doesNotMatch(readFileSync(new URL("../../ui/src/app/security/scan.css", import.meta.url), "utf8"), /\.lc-under \.lc-uring/);
});

test("The line has no Compact of its own: the context is a pill once the tool has said how full it is, amber with words when nearly full, and its pop-up holds Compact", () => {
  assert.doesNotMatch(under, /Compact<\/button>|compactNow|compactButton/, "the line still has a Compact button");
  // Speed, then the context, last on the line.
  assert.match(under, /<Speed thread=\{thread\} model=\{modelNow\} \/>\}\s*\{accessUnder && accessPick\}\s*<ContextPill thread=\{thread\} still=\{mirrored\} \/>\s*<\/div>/);
  const pop = source("ContextPop.tsx");
  assert.match(pop, /if \(pct === undefined\) return null;/, "a pill shows with no figure from the tool behind it");
  assert.match(pop, /const warn = contextWarns\(towardsCompact\(thread\.usage\)\);/, "it warns by the whole window, not by where the tool compacts");
  assert.match(pop, /\{warn && \([\s\S]*?· compacts soon/, "the nearly-full context isn't said in words");
  assert.match(pop, /triggerAttrs=\{\{ "data-warn": warn \? "" : undefined \}\}/, "the nearly-full context isn't in amber");
  assert.match(source("app.css"), /\.lc-under-u\[data-warn\] \{\s*color: var\(--l-warn-text, var\(--l-warn\)\);/);
});

test("The project on the line has its folder in its own colour, as in the sidebar and every menu", () => {
  assert.match(under, /data-k="project">\s*<ProjectRowMark id=\{project\.id\} name=\{project\.name\} size=\{16\} \/>/, "the project's folder is grey on the line");
  assert.match(source("ProjectMark.tsx"), /export function ProjectRowMark\([\s\S]*?"--lc-tile": tintOf\(id, name\)/);
});

test("In a narrow box the words give way and the counts stay", () => {
  const css = source("app.css");
  assert.match(css, /\.lc-under \{\s*container-type: inline-size;/);
  // Each step comes where the words are 14 and no longer 12 (2026-12-28), measured with long names and every figure on the line: the words
  // of a full context go first, then the computer and the project, last the speed (the access level has no icon to stand for its word), and the branch gives way in between, never to nothing.
  assert.match(css, /@container \(max-width: 700px\) \{\s*\.lc-under-w \{\s*display: none;/);
  const page = source("session-page.css");
  assert.match(page, /@container \(max-width: 600px\) \{\s*\.lc-under-at > \.lc-under-u:not\(:last-child\) \{\s*display: none;/);
  assert.match(page, /@container \(max-width: 350px\) \{\s*\.lc-under > \.lc-under-pre \{\s*display: none;/);
  assert.match(css, /\.lc-under-u \{[^}]*white-space: nowrap;/, "a name on the line wraps");
});
