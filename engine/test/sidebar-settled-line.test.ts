/*
  The guide and the settled line in Code's sidebar (lit sheets, 2026-12-12, the owner's "Build it"): a thin plain line ties a
  folder's sessions to it, and its settled sessions fold into one quiet last line under its rows ("4 settled") that unfolds
  them in place. The grouping and the words are side-folders.ts, which plain Node runs; the structure is read from Sidebar.tsx
  and side-guide.css. Run with `node --test engine/test/sidebar-settled-line.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { listedProjects, settledByFolder, settledWords } from "../../ui/src/app/side-folders.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const side = read("Sidebar.tsx");
const guide = read("side-guide.css").replace(/\/\*[\s\S]*?\*\//g, "");
const t = (id: string, more: Partial<Thread> = {}): Thread => ({ id, projectId: "p", title: id, agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });
const now = 1_000_000;

test("Settled sessions are counted under the folder they belong to, a project the app no longer knows under No project, and nothing snoozed, archived or still open is among them", () => {
  const ts = [
    t("a", { done: true }),
    t("b", { done: true, projectId: "q" }),
    t("c"),
    t("d", { done: true, archived: true }),
    t("e", { done: true, snoozedUntil: now + 60_000 }),
    t("f", { done: true, projectId: "gone" }),
    t("g", { done: true }),
  ];
  const by = settledByFolder(ts, new Set(["p", "q"]), now);
  assert.deepEqual(by.get("p")?.map((x) => x.id), ["a", "g"], "the list's own order is kept");
  assert.deepEqual(by.get("q")?.map((x) => x.id), ["b"]);
  assert.deepEqual(by.get("")?.map((x) => x.id), ["f"], "a session of a removed project went missing");
  assert.equal([...by.values()].flat().some((x) => ["c", "d", "e"].includes(x.id)), false);
  assert.equal(settledByFolder([t("x")], new Set(["p"]), now).size, 0, "a folder with nothing settled has an entry");
});

test("The settled line says how many in a few words, and its button says whole what a press does, for one or many, in a project or in none", () => {
  assert.deepEqual(settledWords(4, "Sample project", false), { text: "4 settled", label: "Show 4 settled sessions in Sample project" });
  assert.deepEqual(settledWords(4, "Sample project", true), { text: "4 settled", label: "Fold the 4 settled sessions in Sample project" });
  assert.equal(settledWords(1, "foreshore-api", false).label, "Show 1 settled session in foreshore-api");
  assert.equal(settledWords(2, "", false).label, "Show 2 settled sessions with no project");
});

test("A folder's settled line is the last thing under its rows, a button on the list's arrow keys that unfolds ordinary rows in place, kept open per folder, and never on Designs", () => {
  const line = side.slice(side.indexOf("const settledLine = "), side.indexOf("const folderRow = "));
  assert.match(line, /<button type="button" className="lc-sb-settled lc-sb-stop l-focus" data-open=\{open \|\| undefined\} aria-expanded=\{open\} aria-label=\{w\.label\}/);
  assert.match(line, /onKeyDown=\{listArrows\}/, "the line is not a stop of the list's arrow keys");
  assert.match(line, /<I\.chevR size=\{11\} \/>/);
  // The same row part as any session on the line, so its menu, keys and mark are a row's.
  assert.match(line, /\{open && ts\.map\(\(t\) => row\(t, "settled", "line"\)\)\}/);
  assert.match(side, /const \[settledOpen, , toggleSettled\] = useIds\("lc:sb-settled-open"\);/, "its open state is not kept as a folder's is");
  // After the folder's rows, and only while the folder is open and has settled sessions.
  assert.match(side, /\{!open \? null : f\.top\.length \? f\.top\.map\(\(t\) => branch\(t\)\) : !f\.settled\?\.list\.length && f\.empty\}\n\s*\{open && f\.settled && f\.settled\.list\.length > 0 && settledLine\(f\.id, f\.settled\.folder, f\.settled\.list\)\}/);
  assert.match(side, /settled: x\.id === DESIGNS \? undefined : \{ folder: x\.id \? x\.name : "", list: settledBy\.get\(x\.id\) \?\? \[\] \}/);
  // Settled in the Sessions menu stays, and no Snoozed line is added under a folder.
  assert.match(side, /putAwayAll\.settled > 0 && <Row title="Settled"/);
  assert.match(side, /putAwayAll\.snoozed > 0 && <Row title="Snoozed"/, "Snooze's own row in the menu went");
  assert.doesNotMatch(side, /className="lc-sb-snoozed/, "a Snoozed line was added");
});

test("The guide is a plain 0.5px line in the line colour on the marks' axis, through the settled line to its caret, and the Session line switch still takes it away", () => {
  // The line's colour and weight live in app.css's own block (folded in from this sheet's overrides).
  const app = readFileSync(new URL("../../ui/src/app/app.css", import.meta.url), "utf8");
  assert.match(app, /--lc-sb-rail: var\(--l-line-2\);/);
  assert.match(app, /\.lc-sb-nd::before,\n\.lc-sb-nd::after \{\s*content: "";\s*position: absolute;\s*left: 7\.75px;\s*width: 0\.5px;/);
  // The State mark choice (2026-12-12) moves the line's pieces here, but never its colour or weight.
  assert.doesNotMatch(guide, /--lc-sb-rail:|\.lc-sb-nd::[^{]*\{[^}]*(background|width):/, "the guide sheet still overrides app.css's line");
  assert.match(guide, /\.lc-sb-settled::before,\n\.lc-sb-settled::after \{[^}]*left: calc\(var\(--lc-sb-axis\) - 0\.25px\);\s*width: 0\.5px;\s*background: var\(--lc-sb-rail\);/);
  assert.match(guide, /\.lc-sb-settled:last-child::after,\n\.lc-sb\[data-line="off"\] \.lc-sb-settled::before,\n\.lc-sb\[data-line="off"\] \.lc-sb-settled::after \{\s*display: none;/);
  // A plain line: no dots, no dashes, no gradient.
  assert.doesNotMatch(guide, /dotted|dashed|gradient/);
  // 26 high, its words on the rows' words edge at 12/16 in the fourth ink; its caret turns with no motion under Reduce motion.
  assert.match(guide, /\.lc-sb-settled \{[^}]*height: 26px;[^}]*padding: 0 8px 0 var\(--lc-sb-words\);[^}]*font-size: var\(--lc-t-meta\);\s*line-height: var\(--lc-lh-meta\);\s*color: var\(--l-ink-4\);/);
  assert.match(guide, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lc-sb-settled-c > svg \{\s*transition: none;/);
  assert.match(side, /import "\.\/side-guide\.css";/);
});

test("A project whose only sessions are settled keeps its folder, so its settled line shows, while one with only snoozed or archived sessions, or none, still has no folder", () => {
  const ts = [t("s1", { projectId: "set", done: true }), t("z1", { projectId: "snz", snoozedUntil: now + 60_000 }), t("a1", { projectId: "arc", done: true, archived: true })];
  assert.deepEqual(listedProjects(["set", "snz", "arc", "none"], ts, { now }), ["set"]);
  // No project too: its folder is drawn while it holds settled sessions alone, and a folder holding the open settled session is open.
  assert.match(side, /\{\(folders\.none \|\| settledBy\.has\(""\)\) && projectFolder\(\{ id: "", name: "No project"/);
  assert.match(side, /holdsCurrent: Boolean\(current && settledBy\.get\(x\.id\)\?\.some\(\(t\) => t\.id === current\)\)/);
});
