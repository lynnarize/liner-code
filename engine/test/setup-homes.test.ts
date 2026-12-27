/*
  Where a session's settings live since the details card went (2026-12-26): what its tool is given in the message box's +, its branch
  on the line under the box, and its spend limit and saving its notes in ⌘K. The parts are
  DetailsParts.tsx's. Run with `node --test engine/test/setup-homes.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ContextUse } from "../../contracts/src/index.ts";
import { contextRows } from "../../ui/src/app/context-use.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const composer = read("Composer.tsx");
const app = read("App.tsx");

test("The + of a session's own box has its tool preset, its connections and its sidekick's context, each a row that opens to the side", () => {
  const plus = composer.slice(composer.indexOf("function PlusMenu("), composer.indexOf("\n}\n", composer.indexOf("function PlusMenu(")));
  assert.match(plus, /<ToolPreset thread=\{session\} \/>\s*<Connections thread=\{session\} \/>\s*<SidekickContext thread=\{session\} \/>/);
  // Not on Home, a design's dock or a side chat, nor for a session another computer runs, which would refuse it.
  assert.match(composer, /session=\{variant === "session" && thread && !canvas && !aside && !mirrored && !thread\.lives \? thread : undefined\}/);
  const parts = read("DetailsParts.tsx");
  for (const part of ["ToolPreset", "Connections", "SidekickContext"]) {
    const from = parts.indexOf(`export function ${part}(`);
    assert.ok(from >= 0, `${part} is gone`);
    assert.match(parts.slice(from, parts.indexOf("\n}\n", from)), /<SubMenu /, `${part} no longer opens to the side`);
  }
});

test("The spend limit is out of the context pop-up, and ⌘K sets it and clears one that is set, in a session whose context is known as in any other", () => {
  const pop = read("ContextPop.tsx");
  assert.doesNotMatch(pop, /[Ss]pend/, "the context pop-up still speaks of the spend limit");
  assert.doesNotMatch(read("DetailsParts.tsx"), /SpendLimit|spendLimit/, "the row is gone from the pop-up and its part is left behind");
  assert.match(pop, /<EffortMoved thread=\{thread\} \/>/);
  // While the pop-up had it, ⌘K offered it only to a session whose tool had said nothing of its context: left so, a limit already set could never be cleared.
  assert.match(app, /\.\.\.\(here\.remote \|\| here\.lives\s*\? \[\]\s*: \[\s*\{ id: "limit", label: here\.spendLimit \? "Add \$5 to the spend limit" : "Set a spend limit of \$5 more"/);
  assert.match(app, /\.\.\.\(here\.spendLimit \? \[\{ id: "limit-off", label: "Clear the spend limit"[^\n]*spendLimit: null \}\)/);
  assert.doesNotMatch(app, /contextPct/, "how full the context is decides again whether the limit can be set");
  // Five dollars from what is already spent, never a limit the session is past (session-pop.ts addFive).
  assert.match(app, /spendLimit: addFive\(here\.spendLimit, here\.usage\?\.costUsd \?\? 0\)/);
});

test("⌘K saves the session's notes to MEMORY.md, and says when it can't yet instead of trying", () => {
  assert.match(app, /label: "Save notes to MEMORY\.md", group: "This session", care: true/);
  assert.match(app, /onSelect: \(\) => \(notesWait\(here\) \? toast\([^\n]*\) : saveNotes\(here\.id\)\)/);
});

test("The branch under the box opens the ways to fetch, switch and make one, and only says its name for a session on a server", () => {
  assert.match(composer, /triggerClass="lc-under-u lc-under-b lc-under-br"[^\n]*\n\s*\{\(close\) => <BranchMenu thread=\{thread\} project=\{project\} close=\{close\} \/>\}/);
  assert.match(composer, /\(thread\.lives \? \(\s*<span className="lc-under-u" data-k="branch">/);
  // The middle dot stands between two parts of the line, each a child of it: the button is inside the branch's own part, or the dot before it went with it.
  assert.match(composer, /<span className="lc-under-u" data-k="branch">\s*<Pop label=/);
  assert.match(read("session-page.css"), /\.lc-under-at > \.lc-under-u \+ \.lc-under-u::before \{\s*content: "·";/);
  // A long branch name gives way to the figures and ends in an ellipsis: the pop-up's own box and the button both shrink (they overprinted the speed).
  const page = read("session-page.css");
  assert.match(page, /\.lc-under-at > \.lc-under-u > \.lc-pop \{\s*display: flex;\s*min-width: 0;/);
  assert.match(page, /\.lc-under-u\.lc-under-br \{\s*flex: 0 1 auto;\s*min-width: 0;/);
  assert.match(page, /\.lc-under-at > \.lc-under-u:not\(\[data-k="branch"\]\) \{\s*flex-shrink: 0;/, "the computer and the project lose letters to a long branch");
  // A Security fix hides the line's figures, not where it works.
  assert.match(read("security/scan.css"), /\.lsf-fix \.lc-under \.lc-under-b:not\(\.lc-under-br\) \{\s*display: none;/);
  // The figures at the line's other end slide for each other; the branch isn't one of them.
  assert.match(composer, /pick: "\.lc-under-b:not\(\.lc-under-br\), /);
});

test("Each part of the context says in its tip every source in it with its tokens, as the details card listed them", () => {
  const use: ContextUse = { used: 9000, max: 20000, parts: [], sources: [{ name: "Files read", tokens: 5000, group: "files" }, { name: "Commands", tokens: 1200, group: "runs" }, { name: "Your messages", tokens: 2800, group: "talk" }] };
  assert.deepEqual(contextRows(use).rows.map((r) => r.of), [[{ name: "Your messages", tokens: 2800 }], [{ name: "Files read", tokens: 5000 }, { name: "Commands", tokens: 1200 }]]);
  const pop = read("ContextPop.tsx");
  assert.match(pop, /title=\{r\.of\?\.map\(\(s\) => `\$\{s\.name\}  \$\{compact\(s\.tokens\)\}`\)\.join\("\\n"\)\}/);
  assert.doesNotMatch(pop, /details\s+card/);
});
