/*
  The line under a session's message box, as the owner approved the drawing (2026-12-06: "built as drawn, but can be
  deactivated in option, also remove the compact button"): at the right its pull request, a press away (what the session
  changed left the line with board Foot, 2026-12-11); how full the context is as a small pill (the redesign, 2026-12-22; it came back only nearly full before), amber once nearly full, its pop-up holding Compact; no Compact of its own; and a
  switch in Settings, Appearance, that takes the pull request off. The rule runs as a pure function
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

test("The line says its pull request and opens it, and no longer what the session changed (board Foot, 2026-12-11)", () => {
  // The changes have their own place in the panel's Changes tab; on the line they were a second door to it.
  assert.doesNotMatch(under, /facts\.onChanges|<Lines |I\.changes/, "the line still shows what the session changed");
  assert.match(under, /onClick=\{facts!\.onPr\}>\s*<I\.pr size=\{14\} \/>\s*<span className="l-num">#\{thread\.pr\.number\}<\/span>/, "the pull request doesn't show its number or doesn't open it");
  assert.match(under, /<span className="lc-under-w" data-tone=\{pr\.tone\}>/, "the pull request's state isn't in its colour");
  // The session hands over only what opens its pull request in the panel.
  assert.match(source("Session.tsx"), /facts=\{\{ onPr: \(\) => setDock\(\(d\) => openTab\(d, "pr"\)\) \}\}/);
  // What it changed left the line (board Foot), so the session hands over nothing the line no longer reads.
  assert.match(composer, /facts\?: \{ onPr: \(\) => void \};/);
  // Liner Security's fix sessions hid the line's ring when it was there; it left the line, and so did that rule.
  assert.doesNotMatch(readFileSync(new URL("../../ui/src/app/security/scan.css", import.meta.url), "utf8"), /\.lc-under \.lc-uring/);
});

test("The line has no Compact of its own: the context is a pill once the tool has said how full it is, amber with words when nearly full, and its pop-up holds Compact", () => {
  assert.doesNotMatch(under, /Compact<\/button>|compactNow|compactButton/, "the line still has a Compact button");
  // Speed, then the context, last on the line.
  assert.match(under, /<Speed thread=\{thread\} model=\{modelNow\} \/>\}\s*\{accessUnder && accessPick\}\s*<ContextPill thread=\{thread\} model=\{modelNow\} still=\{mirrored\} \/>\s*<\/div>/);
  const pop = source("ContextPop.tsx");
  assert.match(pop, /if \(pct === undefined\) return null;/, "a pill shows with no figure from the tool behind it");
  assert.match(pop, /const warn = contextWarns\(towardsCompact\(thread\.usage\)\);/, "it warns by the whole window, not by where the tool compacts");
  assert.match(pop, /\{warn && \([\s\S]*?· compacts soon/, "the nearly-full context isn't said in words");
  assert.match(pop, /triggerAttrs=\{\{ "data-warn": warn \? "" : undefined \}\}/, "the nearly-full context isn't in amber");
  assert.match(source("app.css"), /\.lc-under-u\[data-warn\] \{\s*color: var\(--l-warn-text, var\(--l-warn\)\);/);
});

test("A switch in Appearance takes the pull request off the line, on until you turn it off", () => {
  assert.match(under, /const shown = look\.underFacts !== false && !mirrored && facts;/);
  assert.match(composer, /const look = useLook\(\);/);
  const settings = source("settings/Appearance.tsx");
  assert.match(settings, /<SwitchRow title="Pull request under the box" [^\n]*checked=\{look\.underFacts !== false\} onChange=\{\(on\) => set\(\{ underFacts: on \}\)\}/);
  // Restore defaults turns it back on: the look it goes back to has no word of it.
  assert.doesNotMatch(source("look.ts").match(/export const LOOK_DEFAULT: Look = \{[^}]*\}/)![0], /underFacts/);
});

test("The project on the line has its folder in its own colour, as in the sidebar and every menu", () => {
  assert.match(under, /data-k="project">\s*<ProjectRowMark id=\{project\.id\} name=\{project\.name\} size=\{14\} \/>/, "the project's folder is grey on the line");
  assert.match(source("ProjectMark.tsx"), /export function ProjectRowMark\([\s\S]*?"--lc-tile": id \? projectTint\(id\) : NO_PROJECT_TINT/);
});

test("In a narrow box the words give way and the counts stay", () => {
  const css = source("app.css");
  assert.match(css, /\.lc-under \{\s*container-type: inline-size;/);
  assert.match(css, /@container \(max-width: 520px\) \{\s*\.lc-under-w \{\s*display: none;/);
});
