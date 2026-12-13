/*
  The checks in Liner Design are a help, not a gate (2026-12-02, board A): one switch for the app turns them off whatever
  they found, and off they don't run and nothing about them shows; while on they are said once (since the redraw of
  2026-12-13 as the Checks tab of the right panel with its count, and a quiet count on the panel's + while that tab isn't
  open; the top row's chip is gone); the marks show on the canvas only while asked for; and the dock has no checks row. checks.ts runs only in the app (hidden frames, the bridge), so
  the wiring is read from the source as written (precedent: design-security-fix-round.test.ts).
  Run with `node --test engine/test/design-checks-switch.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { trayInk, type InkKind } from "../../ui/src/app/design/tray-ink.ts";

const app = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
/** One region of a file, from its marker to the next marker (or the end of the file). */
const span = (src: string, from: string, to?: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  if (to === undefined) return src.slice(a);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};

test("The checks switch is kept for the app under liner.ld.checks and is on until it is turned off", () => {
  const checks = app("design/checks.ts");
  assert.match(checks, /const ON_KEY = "liner\.ld\.checks";/, "the switch is not kept under liner.ld.checks");
  assert.match(checks, /return localStorage\.getItem\(ON_KEY\) !== "0";/, "the checks are not on by default");
  assert.match(checks, /export const useChecksOn = \(\): boolean => useSyncExternalStore\(subscribe, \(\) => on\);/, "the top row cannot read the switch");
  const set = span(checks, "export function setChecksOn(", "\n}\n");
  assert.match(set, /localStorage\.setItem\(ON_KEY, next \? "1" : "0"\)/, "turning the checks on or off is not kept");
});

test("Turning the checks off never waits for anything to be fixed first", () => {
  const set = span(app("design/checks.ts"), "export function setChecksOn(", "\n}\n");
  assert.doesNotMatch(set, /toFix|findings|byFrame\[/, "turning the checks off looks at what they found");
  const tab = span(app("design/ChecksTab.tsx"), "export function ChecksTab(", "\n}\n");
  const row = tab.split("\n").find((l) => l.includes("Turn checks off"));
  assert.ok(row, "the Checks tab has no Turn checks off");
  assert.match(row!, /onClick=\{\(\) => setChecksOn\(false\)\}/, "Turn checks off does not turn them off");
  assert.doesNotMatch(row!, /disabled|all\.length/, "Turn checks off depends on what is left to fix");
});

test("With the checks off they don't run, and no count, frame label, Layers count, chip or take line shows", () => {
  const checks = app("design/checks.ts");
  // Off, nothing runs: not the open file's first run, not a frame that changed.
  assert.match(span(checks, "export async function runChecks(", "\n}\n"), /if \(!on \|\| !s\.file\) return;/, "a run starts with the checks off");
  assert.match(span(checks, "const look = () => {", "subscribeDesign(look);"), /^\s*if \(!on\) return;/m, "a frame's change is checked with the checks off");
  // Off, a run under way lands nowhere and the hidden frames go.
  const set = span(checks, "export function setChecksOn(", "\n}\n");
  assert.match(set, /epoch\+\+/, "a run under way still lands after the checks are turned off");
  assert.match(set, /detach\(sl\.key, sl\.el\)/, "the hidden frames stay after the checks are turned off");
  assert.match(set, /set\(\{ byFrame: \{\}, running: 0, ms: undefined \}\)/, "what was found stays after the checks are turned off");
  // Off, every count is 0.
  assert.match(span(checks, "export function toFix(", "\n}\n"), /if \(!on\) return \[\];/, "there is something to fix with the checks off");
  assert.match(checks, /export const countFor = \(frame: string\) => \(on \?/, "a frame has a count with the checks off");
  const tab = app("design/ChecksTab.tsx");
  assert.match(tab, /export const checksCount = \(\) => \(checksOn\(\) \? toFix\(\)\.length : 0\);/, "the Checks tab has a count with the checks off");
  // Off, a frame's name, Layers, the panel's + and a take say nothing about checks.
  const label = span(tab, "export function CheckLabel(", "\n}\n");
  // Since the redraw (2026-12-13) a frame's name says it only while the Checks tab is in front: usePins, false with the checks off.
  assert.ok(label.indexOf("if (!up) return null;") >= 0 && label.indexOf("if (!up) return null;") < label.indexOf("notAScreen("), "a frame's name still says how its checks stand, or why it isn't checked, with them off or at rest");
  assert.match(label, /const up = usePins\(\);/);
  assert.match(span(tab, "export function LayerChecks(", "\n}\n"), /if \(!up \|\| !r/, "Layers shows a count with the checks off or at rest");
  const panel = app("design/panel/Panel.tsx");
  assert.match(panel, /const checks = useDesign\(\(\) => checksCount\(\)\);/, "the panel's + doesn't count through checksCount, which is 0 with the checks off");
  assert.match(app("design/Ways.tsx"), /\{checking && <span>\{n \? `\$\{plural\(n, "check"\)\} to fix` : "Checks passed"\}<\/span>\}/, "a take says Checks passed with the checks off");
});

test("The numbered marks show on the canvas only while asked for, never by default", () => {
  const checks = app("design/checks.ts");
  assert.match(checks, /^let pins = false;/m, "the marks show by default");
  assert.match(checks, /export const usePins = \(\): boolean => useSyncExternalStore\(subscribe, \(\) => on && \(pins \|\| tabsUp > 0\)\);/, "the marks show for something other than the chip or the Checks tab, or with the checks off");
  // Another design opens without them.
  assert.match(span(checks, "if (file !== seenFile) {", "return;\n    }"), /pins = false;/, "the marks asked for in one design still show in the next");
  const canvas = app("design/Canvas.tsx");
  assert.match(canvas, /const pins = usePins\(\);/, "the canvas does not ask whether to show the marks");
  assert.match(canvas, /\{pins && <CheckMarks frames=\{onPage\} boxOf=\{boxOf\} \/>\}/, "the canvas draws the marks whether or not they were asked for");
  assert.equal(canvas.match(/<CheckMarks /g)?.length, 1, "the marks are drawn somewhere else on the canvas too");
  // The Checks tab showing shows them: only while it is the tab in front, not while it waits mounted behind another.
  const tab = app("design/ChecksTab.tsx");
  assert.match(span(tab, "function MarksUp(", "\n}\n"), /^\s*useChecksTabUp\(\);/m, "the Checks tab up does not show its marks");
  assert.match(span(tab, "export function ChecksTab(", "\n}\n"), /const up = useTabShown\(\);[\s\S]*\{up && <MarksUp \/>\}/, "the Checks tab shows its marks while it is out of sight");
});

test("The checks are said once, as the panel's Checks tab with its count and the count on + menu's Checks row, and the dock has no checks row", () => {
  const tab = app("design/ChecksTab.tsx");
  assert.doesNotMatch(tab, /function ChecksRow\(/, "the dock's checks row is still there");
  assert.doesNotMatch(app("design/Dock.tsx"), /ChecksRow/, "the dock still shows a checks row");
  assert.doesNotMatch(tab, /function ChecksChip\(/, "the top row's chip is still there");
  const panel = app("design/panel/Panel.tsx");
  // The tab's count is on the tab, and on the + menu's Checks row: never beside +, where it read as that many more tabs.
  assert.match(panel, /trigger=\{<I\.plus size=\{16\} \/>\}/, "+ carries a count beside it");
  assert.match(panel, /end=\{t\.id === "checks" && checks \? checks : undefined\}/, "the + menu's Checks row has no count");
  assert.match(app("design/panel/tabs.ts"), /id: "checks"[^\n]*count: \(\) => checksCount\(\)/, "the Checks tab has no count");
  // Fix all is the tab's foot, its one ink action, while something waits to be fixed.
  assert.match(span(tab, "function ChecksFoot(", "\n}\n"), /if \(!all\.length\) return null;[\s\S]*<PaneButton ink[^\n]*fixAll\(\)/, "Fix all isn't the tab's foot");
  // With no tray row the checks claim no ink there: "fix" is no tray kind any more.
  const kinds: InkKind[] = ["send", "update", "load", "keep"];
  assert.ok(kinds.every((k) => trayInk(k, [k], [])));
  assert.doesNotMatch(app("design/tray-ink.ts"), /"fix"/, "tray-ink.ts still has a kind for a checks row that is gone");
});
