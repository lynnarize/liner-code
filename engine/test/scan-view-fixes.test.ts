/*
  Two faults in a Liner Security scan's view, found in the 2026-12-01 walk-through, each held here: the scan's Finished strip
  and the line under its message box had no ground, so the chat showed through them when scrolled up; and the live line's
  clock over a question kept the seconds the scan had worked before it asked ("3s" a minute later). These are SOURCE tests
  (the face is component markup and a stylesheet, so the wiring is read from the files as written; precedent:
  review-fixes-design-security.test.ts). Run with `node --test engine/test/scan-view-fixes.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const app = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => app(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
// One property's value in a block, or undefined.
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();

test("A scan's message box stands on the paper, so nothing scrolled up shows through the strip over it or the line under it", () => {
  const css = sheet("security/scan.css");
  // What scrolls up under the box ends on the paper before the box's row and the tab over it. Since 2026-12-27 every foot has that ground
  // (app.css), and the scan's and a fix's own copies of it are gone: with both, the box stood 14 lower for nothing.
  const ground = blocks(sheet("app.css"), ".lc-thread-foot::before");
  assert.ok(ground.some((b) => (value(b, "background") ?? "").includes("var(--lc-paper)")), "the foot has no ground of the paper under it, so the chat shows through the strip over the box");
  assert.doesNotMatch(css, /\.lc-thread-foot > [^{]*\{[^}]*background:/, "the scan paints a second ground");
  assert.match(app("security/ScanSession.tsx"), /className="lc-thread-foot"/, "the scan's box isn't in a foot, so it has no ground");
  // The line under the box (where it runs, the context) had no ground either: a scan has none.
  assert.ok(blocks(css, ".lsc-scan .lc-under").some((b) => value(b, "display") === "none"), "the line under a scan's box is still drawn, with nothing under its words");
  // The Finished strip in the tray is gone: a scan that has ended says how it went in the result card in the chat.
  const scan = app("security/ScanSession.tsx");
  assert.doesNotMatch(scan, /isScan && scan && finished \? \(/, "a finished scan still puts a status strip over its box");
  assert.doesNotMatch(scan, />\s*Open the findings\s*</, "the old Finished strip's Open the findings is still there");
  assert.match(scan, /<Result scan=\{scan\}/, "a finished scan has no result card to say how it went");
  // A fix is the session view with Security's class on it.
  assert.match(scan, /className: "lsf-fix"/, "a fix's session view doesn't carry Security's class, so its foot rules don't reach it");
});

test("A question that waits never shows a clock that stood still: the scan's live line says it waits, with no number", () => {
  // Since the polish audit (CHAT-10) no live line shows a number while it waits: "Waiting for you" stands alone everywhere,
  // the work time it stopped at in its tooltip. The scan's own rule below still holds for any number put back.
  const timeline = app("Timeline.tsx");
  assert.match(timeline, /<span className="lc-ll-clock l-num" data-wait=\{waiting \|\| undefined\}/, "the live line's clock no longer says it waits, so the scan's rule can't find it");
  assert.match(timeline, /\{waiting \? \(\s*<b>Waiting for you<\/b>\s*\) : \(/, "the waiting words carry a number again");
  // The scan's live line carries its own class, and under it the waiting clock's number isn't drawn.
  assert.match(app("security/ScanSession.tsx"), /<LiveLine threadId=\{thread\.id\}[^\n]*className="lsc-ll"/, "the scan's live line has no class of its own for the rule to hold");
  assert.ok(blocks(sheet("security/scan.css"), ".lsc-ll .lc-ll-clock[data-wait] > span").some((b) => value(b, "display") === "none"), "a scan waiting on your answer still shows the seconds it had worked before it asked");
});

/** One region of a file, from its marker to the next marker. */
const span = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};

test("A fix follows its problem: one marked not a problem, or closed as fixed another way, never stays on Review", () => {
  const scan = app("security/ScanSession.tsx");
  const stage = span(scan, "function stageOf(", "\n}\n");
  // The problem's own state is read before the fix's ready: a dismissed problem's fix stays "ready" in the record.
  const dismissed = stage.indexOf('if (f.state === "dismissed") return "dismissed";');
  assert.ok(dismissed >= 0, "a problem marked not a problem has no stage of its own, so its fix still reads Review");
  assert.ok(dismissed < stage.indexOf('if (f.fix?.state === "ready") return "review";'), "the fix's ready is read before the problem was marked not a problem");
  assert.ok(stage.indexOf('if (f.state === "fixed"') < stage.indexOf('return "review"'), "a problem fixed another way can still read Review");
  // The strip and the card say so, rather than "Fix ready to review".
  assert.match(span(scan, "function FixPin(", "\n}\n"), /stage === "dismissed" \?[\s\S]*Marked not a problem/, "the strip doesn't say the problem was marked not a problem");
  const card = span(scan, "function FixCard(", "\n}\n");
  assert.match(card, /if \(stage === "dismissed"\)[\s\S]*head="Marked not a problem"/, "the card says Fix ready to review for a problem marked not a problem");
  assert.match(card, /The problem was closed as fixed another way/, "a problem fixed another way is said to have had its pull request merged");
});

test("The result card's Fix opens the problem with its \"Fix this problem?\" showing, as the Overview's Fix does", () => {
  const result = span(app("security/ScanSession.tsx"), "function Result(", "\n}\n");
  assert.match(result, /onClick=\{\(\) => \(fixIt \? askToFix\(r\.id, r\.f\?\.projectId \?\? scan\.projectId\) : open\(r\)\)\}/, "a row's Fix opens the problem without its ask");
  assert.match(result, /onClick=\{\(\) => askToFix\(toFix\[0\]\.id, scan\.projectId\)\}/, "Fix the double-checked one opens the problem without its ask");
  assert.match(app("security/parts.tsx"), /export function askToFix\(findingId: string, projectId\?: string\)/, "the Overview's hand-off is gone from parts.tsx");
});

test("The fix card counts what changed as the chat's change card does, every file once with the new tests among them", () => {
  const card = span(app("security/ScanSession.tsx"), "function FixCard(", "\n}\n");
  // "Changed 1 file · added 1 test" under "2 files changed" read as two different counts.
  assert.doesNotMatch(card, /files\.length - tests/, "the card leaves the new tests out of its file count, so it disagrees with the change card");
  assert.match(card, /\$\{plural\(files\.length, "file"\)\} changed/, "the card doesn't count every changed file, as the change card does");
  assert.match(card, /1 of them a new test/, "the new tests aren't said as some of those files");
});

test("A fix whose change isn't committed yet asks to commit first, since its pull request carries only what's committed", () => {
  // The pull request step says "Nothing is committed on this branch yet" and stops (Pr.tsx): the card's one next step commits.
  assert.match(app("Pr.tsx"), /if \(!pic\.ahead\) \{[\s\S]{0,200}Nothing is committed on this branch yet/, "the pull request step commits for you now: the card's commit step would be one too many");
  const card = span(app("security/ScanSession.tsx"), "function FixCard(", "\n}\n");
  assert.match(card, /filter\(\(c\) => !c\.committed\)/, "the card doesn't know what is still to commit");
  // The one main step is the red primary since board 1 retired the ink kind (the polish build's second phase).
  assert.match(card, /\{toCommit \? \([\s\S]*data-kind="accent"[^>]*onClick=\{\(\) => open\("changes"\)\}>\s*Review and commit/, "with work to commit, the card's one primary step isn't Review and commit");
});

test("Start a scan says another maker's double-check shares no blind spots only when the makers differ", () => {
  const start = app("security/StartScan.tsx");
  assert.match(start, /const sameMaker = /, "Start a scan doesn't tell a double-check by the scan's own maker apart");
  assert.match(start, /sameMaker \? "the same maker as the scan, so it may share its blind spots" : "another maker, so they don't share blind spots"/, "the same maker's double-check is said to share no blind spots");
});

test("A scan and Start a scan name every tool as Security says it, never with \"CLI\" after it", () => {
  const scan = app("security/ScanSession.tsx");
  // The double-check's voice and the result card ("Codex double-checked"), and the scan's own name.
  assert.match(span(scan, "function useLookName(", "\n}\n"), /toolName\(label\)/, "the double-check is named by its tool's raw label (\"Codex CLI\")");
  assert.match(span(scan, "function useReader(", "\n}\n"), /toolName\(tool\.label\)/, "the scan's tool is named by its raw label");
  const start = app("security/StartScan.tsx");
  assert.match(start, /const lookName = look \? \(lookTool \? toolName\(lookTool\.label\)/, "Start a scan's sentence names the double-check's tool by its raw label");
  assert.match(start, /const ownLabel = ownTool \? toolName\(ownTool\.label\)/, "Start a scan names the scan's tool by its raw label");
});

test("A double-check's saved words are read through lookText, so one saved before the plain words reads in today's", () => {
  const voice = span(app("security/ScanSession.tsx"), "function Voice(", "\n}\n");
  assert.match(voice, /lookText\(\{ words: ev\.words\?\.trim\(\) \}\)/, "the double-check's voice shows its stored words as they were saved");
  assert.match(voice, /lookText\(\{ words: r\.words \}\)/, "each result's stored words are shown as they were saved");
  assert.doesNotMatch(voice, /\[r\.words\]/, "a result's raw words still reach the chat");
  const found = app("security/FoundPanel.tsx");
  assert.match(found, /lookText\(f\.look\)/, "the Found panel shows a problem's double-check words as they were saved");
  assert.doesNotMatch(found, /<\/span> \{f\.look\.words\}/, "the Found panel still shows the raw words");
});
