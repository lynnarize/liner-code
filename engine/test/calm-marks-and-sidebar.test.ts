/*
  2026-11-26, after "too much loading/progress animation", the Teamwork card kept over the chat, an agent's heading
  running under the panel's buttons, and a face menu that scrolled sideways: the fixes, read from the source.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const block = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `no ${selector} block`);
  return css.slice(at, css.indexOf("}", at));
};

test("The header's team and agents chips carry no working mark of their own: the live line and the session's row already move for it", () => {
  const crew = read("Crew.tsx");
  const chip = crew.slice(crew.indexOf("export function CrewChip("), crew.indexOf("export function CrewChip(") + 3200);
  assert.doesNotMatch(chip, /<StateMark/, "a chip still draws a moving mark");
});

test("A panel's heading gives way before its buttons: the quiet words shrink first and end in an ellipsis, with the whole line as their tooltip", () => {
  const css = read("pane.css");
  const words = block(css, ".lc-pane-words");
  assert.match(words, /min-width: 0;/);
  assert.match(words, /overflow: hidden;/);
  assert.match(words, /text-overflow: ellipsis;/);
  assert.match(block(css, ".lc-pane-shows"), /flex: 0 1000 auto;/, "the words don't give way before the name");
  assert.match(block(css, ".lc-pane-name"), /max-width: 60%;/, "a long name can still push the buttons off");
  assert.match(read("Pane.tsx"), /className="lc-pane-words" title=\{typeof children === "string" \? children : undefined\}/, "cut words have no tooltip");
});

// The menu that switched between Code, Design and Security is gone: they are icons of the rail (2026-12-22, rail.test.ts).

test("Every face's sidebar draws sessions and designs as Code's rows, never the wrapped one: Security's scans and fixes and Design's designs under the same folders", () => {
  // Since 2026-12-04 a scan, a fix and a question are Code's row on the line too (SideCards.tsx LineRow), never the older shared row.
  const security = read("security/Side.tsx");
  for (const key of ["key: `scan:${s.id}`", "key: `fix:${t.id}`", "key: `ask:${t.id}`"]) assert.ok(security.includes(key), `${key} has no row`);
  assert.match(security, /<LineRow\s+key=\{o\.key\}\s+className="lc-sb-row"/, "a scan or a fix in the sidebar isn't Code's row on the line");
  assert.doesNotMatch(security, /<SideRow\b|<SideFolder\b|<SideHead\b|<SideLabel\b/, "Security still draws the older shared rows");
  // Since 2026-12-25 a design beside the rail is Code's row too (Drawer.tsx SideDesign); its picture is the Library's (DesignRow).
  const drawer = read("design/Drawer.tsx");
  assert.match(drawer, /<LineRow\s+className="lc-sb-row"\s+data-dr=\{k\}/, "a design in the sidebar isn't Code's row");
  assert.match(drawer, /data-row=\{e\.code \? undefined : \(s\?\.id \?\? k\)\}\s*data-design-tab=\{e\.code \? undefined : k\}/, "a design's row has lost what ⌘1 to ⌘9 find it by");
  assert.match(drawer, /<div className="ld-dr-row" ref=\{watch\} data-dr=\{k\} data-row=\{s\?\.id \?\? k\} data-design-tab=\{k\}/, "a design in the Library's list has lost what the in-view watch finds it by");
  assert.doesNotMatch(drawer, /<SideRow\b[\s\S]*?\bwrap\b/, "a design's row still wraps");
});

test("Every list heading finds the same way: Security's Filter in its Scans and fixes menu and Design's in its Designs menu open the one field Code draws", () => {
  const security = read("security/Side.tsx");
  assert.match(security, /<Row title="Filter scans and fixes"[^\n]*onPick=\{\(\) => \(close\(\), setSearch\(/, "Security's heading has no Filter");
  assert.doesNotMatch(security, /"Find a session"/, "Find is still a row in Security's menu as well");
  assert.match(security, /<PaneField className="lc-sb-filter"/, "Security's field isn't Code's");
  // Design's heading is Code's shape since 2026-12-02 ("Designs ⌄", ··· and +): the filter is a row of its Designs menu, the only way to find a design by name.
  const drawer = read("design/Drawer.tsx");
  assert.match(drawer, /<Row title="Filter designs"[^\n]*onPick=\{\(\) => \(close\(\), setFiltering\(!filtering\), setQ\(""\)\)\}/, "Designs has no Filter");
  assert.match(drawer, /<PaneField className="lc-sb-filter"/, "Design's field isn't Code's");
  assert.doesNotMatch(read("design/design-face.css"), /\.ld-filter\b/, "Design's own field is still styled");
  // Design's rule that stretched every Pop across the list put the heading's ··· right after its name.
  assert.doesNotMatch(read("design/design-face.css"), /\.ld-side \.lc-pop \{/, "every Pop in Design's sidebar is still as wide as the list");
});

/* ---------- "audit all of the UI, make it calmer" (2026-11-26: two moving marks per working thread, none in the chat) ---------- */

test("Working in a row of a list stands still, the ring lit and not moving; only a row that is the lone sign of work keeps moving", () => {
  const icons = read("icons.tsx");
  assert.match(icons, /export function StepMark\(\{ state, size = 16, label, tone, live, className \}/);
  assert.match(icons, /live \? "lc-mk-live" : ""/, "live isn't passed to the mark");
  const css = read("app.css");
  // Line and dot (2026-11-27): a row's working step is no box of pixels at all but a still ring with its middle lit.
  assert.match(icons, /if \(state === "working" && live\) return <StateMark state="working"/, "a row's working step is still the moving box");
  assert.doesNotMatch(block(css, '.lc-mk[data-step="now"]'), /animation/, "a row's working mark moves");
  for (const [file, re] of [
    ["settings/AgentTools.tsx", /<StepMark state="working" size=\{14\} live \/>/],
    ["Ship.tsx", /<StepMark state="working" size=\{14\} live \/>\s*Committing/],
    ["security/ScanSession.tsx", /\{!liveShown && <StepMark state="working" size=\{14\} live \/>\}/],
  ] as const)
    assert.match(read(file), re, `${file}'s lone working row stopped moving`);
  // The plan being written sits over the live line, which moves for the turn.
  assert.match(read("Timeline.tsx"), /function PlanDraft[\s\S]*?<StepMark state="working" size=\{14\} \/>/);
});

test("The header's Reviewer chip keeps its shield while it reads; the chip at the chat's foot is the one that moves", () => {
  const session = read("Session.tsx");
  assert.doesNotMatch(session, /state === "checking" \? <StateMark/, "the header's Reviewer loops beside the chat's own");
});

test("The live line's clock says whole seconds once a second, not tenths ten times a second", () => {
  const timeline = read("Timeline.tsx");
  assert.doesNotMatch(timeline, /every=\{100\}/);
  assert.match(timeline, /const \{ waiting, word, clock: secs \} = liveOf\(marks, turn\);/);
});

test("What enters the chat and the panel fades in short with no blur: blocks, streamed words, cards that ask, the panel, the hover card; Send no longer lifts", () => {
  const css = read("app.css");
  for (const name of ["lc-focus-in", "lc-ask-in", "lc-sbc-in", "lc-chunk-in"]) {
    const kf = css.slice(css.indexOf(`@keyframes ${name} {`), css.indexOf("}\n}", css.indexOf(`@keyframes ${name} {`)));
    assert.ok(kf.length > 0, `no ${name}`);
    assert.doesNotMatch(kf, /blur/, `${name} still blurs`);
  }
  assert.match(block(css, ".lc-blk[data-fresh]"), /animation: lc-focus-in 200ms/);
  assert.match(block(css, ".l-scope .l-chunk"), /animation: lc-chunk-in 180ms/);
  // The panel's fade is the motion study's since 2026-11-27: 240ms from 60ms in, opacity only, never a slide. A transition since 2026-12-23, so it can turn round.
  assert.match(css, /\.lc-panel \{\s*min-width: 0;\s*min-height: 0;\s*(?:\/\*[^*]*\*\/\s*)?transition: opacity var\(--lc-panel-show\) var\(--lc-ease-out\) var\(--lc-panel-show-after\);/);
  assert.match(css, /--lc-panel-show: 240ms;/);
  assert.match(css, /--lc-panel-show-after: 60ms;/);
  assert.doesNotMatch(css, /lc-lift/, "Send still lifts each time the box gets words");
});

test("Things that said 'working' twice say it once: no flowing dash under a pull request or a push, still lines while a commit message is written, no fade on the open row's step", () => {
  const css = read("app.css");
  assert.doesNotMatch(css, /lc-ship-flow/, "the line to the base still flows beside the card's moving mark");
  assert.doesNotMatch(read("surfaces.css"), /lc-commit-type/, "the commit message's lines still type themselves beside the mark");
  // The fade is set going as the words change (SideCards.tsx), never by a rule on them, which played again as the row stopped being the open one (motion-left.test.ts).
  assert.doesNotMatch(block(css, ".lc-sb-ln-w"), /animation/);
  assert.match(read("SideCards.tsx"), /if \(!current && !prefersReducedMotion\(\)\) line\.current\?\.animate\(/);
  assert.doesNotMatch(read("design/Pictures.tsx"), /ld-pic-making l-shimmer/, "a picture's place shimmers beside the dock's moving row");
});

test("Look again's arrow turns only after its own press, not each time the list is read again in the background", () => {
  for (const file of ["Inbox.tsx"]) assert.match(read(file), /lookFresh\.current = false;\s*\/\/[^\n]*\n\s*setLooking\(fresh\);/, `${file} spins on every read`);
});

test("Bars and tags that aren't alerts are grey, not the accent", () => {
  const crew = read("crew.css");
  // A running lane is in the working yellow, never the accent; plain since the dots went (2026-12-25).
  assert.doesNotMatch(block(crew, ".lc-cr-bar[data-live]"), /--l-accent|--lc-act/);
  assert.match(block(crew, ".lc-cr-bar[data-live]"), /background: var\(--lc-progress\);/, "a running lane takes a colour other than the working yellow");
  assert.doesNotMatch(block(crew, ".lc-cr-bar[data-wait]"), /--l-accent/);
  // A queued message's note (why a steer waits) is grey words; the Editing tag it once had went in the 2026-12-04 polish.
  assert.match(block(read("app.css"), ".lc-queued-why"), /color: var\(--l-ink-3\);/);
});

test("A session's row says how it stands with one sign whatever its state, and only what works moves or wants you is in colour", () => {
  // Every row has its sign right before its last words (2026-12-25): a finished one the computer it is on, in the icons' grey.
  // Colour is kept for what wants you, works, went wrong or landed.
  const css = read("app.css");
  const list = read("SideList.tsx");
  for (const s of ["needs", "seen", "done", "new", "pr", "checks", "ready", "merged", "problem", "limit", "stopped"]) assert.match(list, new RegExp(`\\n  ${s}: I\\.`), `${s} has no sign`);
  for (const s of ["here", "there"]) assert.match(list, new RegExp(`\\n  ${s}: I\\.`), `${s} has no sign`);
  // At work it is three small squares in the progress yellow, and with Reduce motion they stand still.
  assert.match(list, /if \(s === "working"\)\s*return \(\s*<span className="lc-sb-run" data-still=\{still \|\| undefined\} role="img" aria-label=\{word\}/);
  assert.match(block(css, ".lc-sb-run > i"), /width: 3px;[^}]*background: var\(--lc-progress\);/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.lc-sb-run:not\(\[data-still\]\) > i \{\s*animation: lc-sb-run /);
  assert.match(css, /\.lc-sign:is\(\[data-s="ready"\], \[data-s="done"\], \[data-s="new"\], \[data-s="seen"\], \[data-s="stopped"\]\) \{\s*color: var\(--l-ink-4\);/);
  assert.match(block(css, '.lc-sign[data-s="needs"]'), /color: var\(--lc-amber\);/);
});

test("Nothing in the app comes in from a blur: answered asks, plan steps and the commit and pull request cards fade in like every other block", () => {
  // Every sheet of the app's own (Liner UI's copy in ui/src/liner keeps its blurred keyframes; the app no longer runs them).
  const dir = new URL("../../ui/src/app/", import.meta.url);
  const sheets = (readdirSync(dir, { recursive: true }) as string[]).filter((p) => p.endsWith(".css"));
  assert.ok(sheets.length > 20, "the app's sheets were not found");
  // The boot screen's name is the one thing that still comes into focus, while the engine starts (app.css .lc-boot-wm).
  const kept = new Set(["lc-wm"]);
  for (const path of sheets) {
    const css = read(path);
    css.split("\n").forEach((line, i) => assert.doesNotMatch(line, /animation:[^;]*\b(l-unblur|l-blur-in)\b/, `${path}:${i + 1} still comes in from a blur`));
    for (const m of css.matchAll(/@keyframes ([\w-]+) \{/g)) {
      if (kept.has(m[1])) continue;
      const body = css.slice(m.index, css.indexOf("}\n}", m.index));
      assert.doesNotMatch(body, /blur\(/, `@keyframes ${m[1]} in ${path} still blurs`);
    }
  }
  const app = read("app.css");
  assert.match(block(app, ".lc-answered"), /animation: lc-focus-in 200ms/, "an answered ask doesn't fade in as a new block does");
  assert.match(block(app, ".lc-prc"), /animation: lc-focus-in 200ms/, "the pull request card doesn't fade in as a new block does");
});
