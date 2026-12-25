/*
  The fix round of the right-panel build in Liner Design and Liner Security: Build stays in reach while Send or Update
  has the inspector foot's ink, the dock's tray shows at most one ink button and never the foot's own action twice,
  Dismiss › Other dismisses with no note again, a finding opened in a narrow window is a drawer of the paper, and the
  Design pages draw Show the sidebar with the one shared part. The pure logic is run; the wiring in the components is
  read from the source as written (precedent: review-fixes-design-security.test.ts).
  Run with `node --test engine/test/design-security-fix-round.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { footButtons } from "../../ui/src/app/design/build-foot.ts";
import { claimInk, inkClaims, trayInk } from "../../ui/src/app/design/tray-ink.ts";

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
const sheet = (file: string) => app(file).replace(/\/\*[\s\S]*?\*\//g, "");

test("A frame not built yet can still be built while another frame is ahead of the code or live changes wait", () => {
  // Since the redraw (2026-12-13, board Build) one ink action builds every ticked frame: the ones ahead of their files and the
  // new ones go in one ask, so a frame not built yet beside one ahead is built by the same press.
  assert.deepEqual(footButtons({ waiting: 0, ticked: 2, open: 2, screens: 2 }), { ink: "build", quietBuild: false });
  // Live changes waiting: Send to code has the ink and Build sits beside it, quiet, while anything could be built.
  assert.deepEqual(footButtons({ waiting: 3, ticked: 2, open: 2, screens: 2 }), { ink: "send", quietBuild: true });
  assert.deepEqual(footButtons({ waiting: 3, ticked: 0, open: 1, screens: 2 }), { ink: "send", quietBuild: true });
  // Nothing left to build: no quiet Build beside Send.
  assert.deepEqual(footButtons({ waiting: 1, ticked: 0, open: 0, screens: 2 }), { ink: "send", quietBuild: false });
  // Frames to build but none ticked: Build stays (the foot disables it); no screens yet: Build, with nothing to act on.
  assert.deepEqual(footButtons({ waiting: 0, ticked: 0, open: 1, screens: 2 }), { ink: "build", quietBuild: false });
  assert.deepEqual(footButtons({ waiting: 0, ticked: 0, open: 0, screens: 0 }), { ink: "build", quietBuild: false });
  // Every screen built and in step is words with no button.
  assert.deepEqual(footButtons({ waiting: 0, ticked: 0, open: 0, screens: 2 }), { quietBuild: false });

  const tsx = app("design/BuildTab.tsx");
  const foot = span(tsx, "export function BuildFoot(", "export function TopBuild(");
  assert.match(foot, /footButtons\(\{ waiting, ticked: ticked\.length, open: ahead\.length \+ none\.length, screens: screens\.length \}\)/, "the foot does not ask build-foot.ts what it offers");
  // Build N frames sends the ticked frames ahead (only what changed) and the ticked new ones (whole) in one ask.
  assert.match(foot, /buildAllAsk\(tickedAhead\.map\(\(f\) => \(\{ f, b: builds\[f\.id\] \}\)\), tickedNew\)/, "Build N frames does not send the ticked frames");
  const all = span(tsx, "export function buildAllAsk(", "\n}\n");
  assert.match(all, /updateAsk\(ahead\)/, "Build N frames does not carry only what changed for the frames ahead");
  assert.match(all, /buildAsk\(none\)/, "Build N frames does not build the frames not built yet");
  const quiet = span(foot, "const quietBuild", "if (offer.ink === \"send\")");
  assert.match(quiet, /<PaneButton disabled=/, "the foot's Build beside Send is gone");
  assert.ok(!/<PaneButton ink/.test(quiet), "the foot's Build beside Send is ink: two ink buttons in one foot");
  // The quiet Build comes before the ink button, so the ink one stays last.
  const branch = span(foot, 'if (offer.ink === "send")', "Send to code");
  assert.match(branch, /\{quietBuild\}\s*<PaneButton ink/, "Send to code has no quiet Build before it");
});

test("The Design dock's tray shows one ink button at most, and none that repeats the inspector foot's ink action", () => {
  // Alone in the tray and not the foot's: ink.
  assert.equal(trayInk("keep", ["keep"], []), true);
  // Two rows with a button: both quiet.
  assert.equal(trayInk("keep", ["load", "keep"], []), false);
  assert.equal(trayInk("load", ["load", "keep"], []), false);
  // The foot shows Update code in ink: the tray's Update code is quiet, and what is left alone may be ink.
  assert.equal(trayInk("update", ["update"], ["update"]), false);
  assert.equal(trayInk("update", ["update", "keep"], ["update"]), false);
  assert.equal(trayInk("keep", ["update", "keep"], ["update"]), true);
  assert.equal(trayInk("send", ["send"], ["send"]), false);
  // Claims come and go with the rows and the foot.
  const before = inkClaims();
  const off = [claimInk("tray", "send"), claimInk("foot", "send")];
  assert.deepEqual(inkClaims().tray.length - before.tray.length, 1);
  assert.equal(trayInk("send", inkClaims().tray, inkClaims().foot), false);
  off.forEach((f) => f());
  assert.deepEqual(inkClaims(), before);

  // Every tray row with a button asks tray-ink.ts, and none is ink by a literal any more.
  const rows: [string, string, string, string][] = [
    ["design/Ways.tsx", "export function WaysRow(", "useTrayInk(picked ? \"keep\"", "Keep"],
    ["design/Skills.tsx", "function FitRow(", "useTrayInk(fit && place === \"dock\" ? \"load\"", "Load it"],
  ];
  // Build has no tray row since the box keeps one quiet row: what waits for the code is the top row's pill and the Build tab's foot.
  assert.doesNotMatch(app("design/BuildTab.tsx"), /useTrayInk\(|export function WaitRow\(/, "Build still draws a row in the box's tray");
  for (const [file, from, hook] of rows) {
    const row = span(app(file), from, "\n}\n");
    assert.ok(row.includes(hook), `${from} in ${file} does not claim its ink from tray-ink.ts`);
    assert.ok(!row.includes('data-kind="ink"'), `${from} in ${file} still draws its button in ink whatever else shows`);
  }
  // The foot claims what it shows in ink: Send or Update from BuildFoot. The checks have no tray row, so their foot's Fix all claims nothing.
  assert.match(span(app("design/BuildTab.tsx"), "export function BuildFoot(", "export function TopBuild("), /useInkClaim\("foot", [^;]*offer\.ink === "send" \? "send" : offer\.ink === "build" && tickedAhead\.length \? "update"/, "BuildFoot does not claim its Send, or the Update its Build carries");
  assert.doesNotMatch(span(app("design/ChecksTab.tsx"), "function ChecksFoot(", "\n}\n"), /useInkClaim/, "the Checks foot still claims an ink no tray row shares");
});

test("Not a problem › Other marks it without a note while the note is empty, since the message box sends only words", () => {
  // The menu is Dismiss in the code (stored as "dismissed"); the person reads Not a problem, and this row in those words.
  const dismiss = span(app("security/FindingPanel.tsx"), "function Dismiss(", "export function FindingPanel(");
  // Other opens beside the reasons since every pop-up took one shape (2026-12-25).
  const other = span(dismiss, "<SubMenu title={DISMISS_LABEL.other}", "</SubMenu>");
  const row = span(other, "{!note.trim() && ", "</>");
  assert.match(row, /<Row title="Mark it without a note"/, "Other has no way to mark it not a problem with an empty note");
  assert.match(row, /onDismiss\("other"\)/, "the row does not dismiss as Other");
  assert.match(row, /close\(\)/, "the row leaves the menu open after it dismissed");
});

test("A finding opened in a narrow window is a drawer of the paper, so the list and the page head never show through", () => {
  const css = sheet("security/findings.css");
  const narrow = span(css, "@container lf-page (max-width: 920px)");
  const drawer = narrow.match(/\.lf-x\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(drawer, /position:\s*absolute;/, "the narrow finding is no longer the drawer this test is about");
  assert.match(drawer, /background:\s*var\(--lc-paper\);/, "the drawer over the list has no background");
  assert.match(drawer, /z-index:\s*20;/, "the drawer no longer sits over the page head");
});

test("Liner Design's Home and Lean page draw Show the sidebar with the one shared part", () => {
  for (const file of ["design/LeanPage.tsx", "design/DesignHome.tsx"]) {
    const src = app(file);
    assert.match(src, /\{!sidebar && <ShowSidebar onShow=\{onSidebar\} \/>\}/, `${file} does not use ShowSidebar`);
    assert.ok(!/aria-label="Show the sidebar"/.test(src), `${file} still draws its own Show the sidebar button`);
  }
});
