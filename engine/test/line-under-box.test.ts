/*
  The line under a session's message box, as the owner approved the drawing (2026-12-06: "built as drawn, but can be
  deactivated in option, also remove the compact button"): at the right its pull request, a press away (what the session
  changed left the line with board Foot, 2026-12-11); the context only once it is nearly full, in amber, its pop-up holding Compact; no Compact of its own; and a
  switch in Settings, Appearance, that takes the pull request off. The rule runs as a pure function
  (composer-rules.ts); the wiring is read from the source. Run with `node --test engine/test/line-under-box.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CONTEXT_WARN, contextWarns } from "../../ui/src/app/composer-rules.ts";

const source = (name: string) => readFileSync(new URL(`../../ui/src/app/${name}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}/g, "");
const composer = source("Composer.tsx");
const under = composer.slice(composer.indexOf("const ctxPct = usage"), composer.indexOf("const ready = Boolean(text"));

test("The context shows under the box only from three quarters full, and not before the tool says how full it is", () => {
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
  assert.match(under, /onClick=\{facts!\.onPr\}>\s*<I\.pr size=\{12\} \/>\s*<span className="l-num">#\{thread\.pr\.number\}<\/span>/, "the pull request doesn't show its number or doesn't open it");
  assert.match(under, /<span className="lc-under-w" data-tone=\{pr\.tone\}>/, "the pull request's state isn't in its colour");
  // The session hands over only what opens its pull request in the panel.
  assert.match(source("Session.tsx"), /facts=\{\{ onPr: \(\) => setDock\(\(d\) => openTab\(d, "pr"\)\) \}\}/);
  // What it changed left the line (board Foot), so the session hands over nothing the line no longer reads.
  assert.match(composer, /facts\?: \{ onPr: \(\) => void \};/);
  // Liner Security's fix sessions hid the line's ring when it was there; it left the line, and so did that rule.
  assert.doesNotMatch(readFileSync(new URL("../../ui/src/app/security/scan.css", import.meta.url), "utf8"), /\.lc-under \.lc-uring/);
});

test("The line has no Compact of its own, and the context comes back only nearly full, its pop-up holding Compact", () => {
  assert.doesNotMatch(under, /Compact<\/button>|compactNow|compactButton/, "the line still has a Compact button");
  assert.match(under, /const warn = contextWarns\(ctxPct\);/);
  assert.match(under, /\{warn && !mirrored && \(\s*<Pop label="Context"/, "the context shows before it is nearly full, or opens nothing");
  assert.match(under, /\{\(\) => <ContextPop thread=\{thread\} \/>\}/);
  assert.match(under, /triggerAttrs=\{\{ "data-warn": "" \}\}/, "the nearly-full context isn't in amber");
  assert.match(source("app.css"), /\.lc-under-u\[data-warn\] \{\s*color: var\(--l-warn-text, var\(--l-warn\)\);/);
});

test("A switch in Appearance takes the pull request off the line, on until you turn it off", () => {
  assert.match(under, /const shown = look\.underFacts !== false && !mirrored && facts;/);
  assert.match(composer, /const look = useLook\(\);/);
  const settings = source("Settings.tsx");
  assert.match(settings, /<NamedSwitch name="Pull request under the message box" checked=\{look\.underFacts !== false\} onCheckedChange=\{\(on\) => set\(\{ underFacts: on \}\)\} \/>/);
  assert.match(settings, /dots: undefined, underFacts: undefined \}\)/, "Restore defaults doesn't turn it back on");
});

test("In a narrow box the words give way and the counts stay", () => {
  const css = source("app.css");
  assert.match(css, /\.lc-under \{\s*container-type: inline-size;/);
  assert.match(css, /@container \(max-width: 520px\) \{\s*\.lc-under-w \{\s*display: none;/);
});
