/*
  The message box's keys and pastes: the `$` skill list that opened on prices and $PATH and took Enter from them, PageUp,
  PageDown, Home and End scrolling the chat from the box, a paste from Word or Keynote that came in as a picture, and Find's
  match styles costing every scroll even with Find closed. The deciding part runs as pure functions (composer-rules.ts); the
  wiring is read from the source as written (precedent: compact-button.test.ts). Run with
  `node --test engine/test/composer-keys.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { chatScrollKey, enterRow, htmlIsOnlyImage, isAmountQuery, mentionAt, pasteAttaches, skillsFor, stepRow, tabRow } from "../../ui/src/app/composer-rules.ts";

const source = (name: string) => readFileSync(new URL(`../../ui/src/app/${name}`, import.meta.url), "utf8");

test("A price or a shell variable after $ opens no skill list, while a skill's name still does", () => {
  for (const said of ["It costs $5", "about $12.50", "$10k a year", "$5-10", "$20/month", "half: $5-", "$1.", "echo $PATH", "cd $HOME", "$GITHUB_TOKEN"]) assert.equal(mentionAt(said), null, `${said} opened the list`);
  assert.deepEqual(mentionAt("use $pdf"), { start: 4, query: "pdf", kind: "$" });
  assert.deepEqual(mentionAt("$"), { start: 0, query: "", kind: "$" });
  assert.deepEqual(mentionAt("see $Pdf"), { start: 4, query: "Pdf", kind: "$" });
  // The other lists are as they were: a #PR is a number, and the files and commands open as before.
  assert.deepEqual(mentionAt("fixes #12"), { start: 6, query: "12", kind: "#" });
  assert.deepEqual(mentionAt("look at @src/a"), { start: 8, query: "src/a", kind: "@" });
  assert.deepEqual(mentionAt("/comp"), { start: 0, query: "comp", kind: "/" });
  assert.equal(isAmountQuery("pdf"), false);
});

test("Skills match by the start of their name, not by a word anywhere in the name or description", () => {
  const skills = [
    { name: "frontend-design", description: "Build a page" },
    { name: "pdf", description: "Read and fill PDF forms" },
    { name: "pdf-viewer:open", description: "Open a PDF" },
    { name: "docx", description: "Word documents with a pdf export" },
  ];
  assert.deepEqual(skillsFor(skills, "pdf").map((s) => s.name), ["pdf", "pdf-viewer:open"]);
  assert.deepEqual(skillsFor(skills, "design").map((s) => s.name), []);
  // A plugin's skill is found by its own name after the colon too, and the whole name typed comes first.
  assert.deepEqual(skillsFor(skills, "open").map((s) => s.name), ["pdf-viewer:open"]);
  assert.deepEqual(skillsFor([{ name: "pdf-tools" }, { name: "pdf" }], "pdf").map((s) => s.name), ["pdf", "pdf-tools"]);
});

test("Enter in the $ list sends the message unless an arrow moved in the list or the whole skill name was typed", () => {
  const rows = [{ key: "pdf" }, { key: "pdf-tools" }];
  // Typed and never moved in: no row is picked, so Enter sends.
  assert.equal(enterRow({ kind: "$", moved: false, query: "pd", rows, hl: 0 }), -1);
  assert.equal(enterRow({ kind: "$", moved: false, query: "", rows, hl: 0 }), -1);
  // The whole name: that skill, even when another row is lit.
  assert.equal(enterRow({ kind: "$", moved: false, query: "pdf-tools", rows, hl: 0 }), 1);
  assert.equal(enterRow({ kind: "$", moved: false, query: "PDF", rows, hl: 1 }), 0);
  // Moved in with an arrow: the lit row.
  assert.equal(enterRow({ kind: "$", moved: true, query: "pd", rows, hl: 1 }), 1);
  // The first arrow starts from the row Enter would pick, or from the list's end.
  assert.equal(stepRow(-1, true, 2), 0);
  assert.equal(stepRow(-1, false, 2), 1);
  assert.equal(stepRow(0, true, 2), 1);
  assert.equal(stepRow(1, true, 2), 0);
  // Files, commands and pull requests pick their lit row as they did.
  for (const kind of ["@", "/", "#"] as const) assert.equal(enterRow({ kind, moved: false, query: "x", rows, hl: 1 }), 1);
  assert.equal(enterRow({ kind: "$", moved: true, query: "x", rows: [], hl: 0 }), -1);
});

test("The message box asks the rules which $ row Enter picks, and lets a $ word it never moved in go with the send", () => {
  const box = source("Composer.tsx");
  assert.match(box, /setMention\(bot \? null : mentionAt\(v\.slice\(0, caret\)\)\)/);
  assert.match(box, /skillsFor\(tools\.skills, mention\.query\)/);
  assert.match(box, /e\.key === "Enter" && at >= 0/);
  assert.match(box, /<OptionRow [^\n]*lit=\{i === lit\}/);
  assert.match(source("ui.tsx"), /role="option" tabIndex=\{-1\} aria-selected=\{lit\}/, "the row Enter picks isn't said to a screen reader");
});

const keyOf = (key: string, mods: Partial<{ altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; composing: boolean; defaultPrevented: boolean }> = {}) => ({ key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, composing: false, defaultPrevented: false, ...mods });
const boxOf = (o: Partial<{ selectionStart: number; selectionEnd: number; length: number; scrollTop: number; scrollHeight: number; clientHeight: number }> = {}) => ({ selectionStart: 0, selectionEnd: 0, length: 0, scrollTop: 0, scrollHeight: 40, clientHeight: 40, ...o });

test("Tab in the $ list completes a skill even before an arrow moved in it, the lit row or else the first", () => {
  const rows = [{ key: "pdf" }, { key: "pdf-tools" }];
  assert.equal(tabRow({ kind: "$", moved: false, query: "pd", rows, hl: 0 }), 0);
  assert.equal(tabRow({ kind: "$", moved: false, query: "pdf-tools", rows, hl: 0 }), 1);
  assert.equal(tabRow({ kind: "$", moved: true, query: "pd", rows, hl: 1 }), 1);
  assert.equal(tabRow({ kind: "$", moved: false, query: "pd", rows: [], hl: 0 }), -1);
  const box = source("Composer.tsx");
  assert.match(box, /if \(e\.key === "Tab" && tabRow\(rule\) >= 0\) \{\s*e\.preventDefault\(\);\s*pickFile\(found\[tabRow\(rule\)\]\);/);
});

test("Pointing at a row of a list lights it as an arrow would, so Enter then picks it", () => {
  const box = source("Composer.tsx");
  // The / list and the rest are two maps over the one row (OptionRow, ui.tsx), which hands the pointer to onLit.
  const rows = [...box.matchAll(/<OptionRow [^\n]*lit=\{i === lit\}[^\n]*/g)].map((m) => m[0]);
  assert.equal(rows.length, 2);
  for (const row of rows) assert.match(row, /onLit=\{\(\) => \(setHl\(i\), setMoved\(true\)\)\}/);
  assert.match(source("ui.tsx"), /role="option"[^\n]*onMouseEnter=\{onLit\}/, "the row doesn't take the light from the pointer");
  // Once moved, the pointed row is the one Enter picks.
  assert.equal(enterRow({ kind: "$", moved: true, query: "pd", rows: [{ key: "pdf" }, { key: "pdf-tools" }], hl: 1 }), 1);
});

test("PageUp and PageDown in the message box scroll the chat unless the box itself has a page to go", () => {
  assert.equal(chatScrollKey(keyOf("PageUp"), boxOf({ length: 12, selectionStart: 5, selectionEnd: 5 })), "page-up");
  assert.equal(chatScrollKey(keyOf("PageDown"), boxOf({ length: 12, selectionStart: 5, selectionEnd: 5 })), "page-down");
  // A long draft scrolled down in the box: PageUp is the box's until its top.
  assert.equal(chatScrollKey(keyOf("PageUp"), boxOf({ scrollTop: 80, scrollHeight: 300, clientHeight: 120 })), null);
  assert.equal(chatScrollKey(keyOf("PageDown"), boxOf({ scrollTop: 80, scrollHeight: 300, clientHeight: 120 })), null);
  assert.equal(chatScrollKey(keyOf("PageDown"), boxOf({ scrollTop: 180, scrollHeight: 300, clientHeight: 120 })), "page-down");
  // With a modifier, while composing, or once the box took it, the key stays the box's.
  assert.equal(chatScrollKey(keyOf("PageUp", { shiftKey: true }), boxOf()), null);
  assert.equal(chatScrollKey(keyOf("PageUp", { composing: true }), boxOf()), null);
  assert.equal(chatScrollKey(keyOf("PageUp", { defaultPrevented: true }), boxOf()), null);
  assert.equal(chatScrollKey(keyOf("ArrowUp"), boxOf()), null);
});

test("Home and End scroll the chat only from the box's own start or end with nothing selected", () => {
  assert.equal(chatScrollKey(keyOf("Home"), boxOf({ length: 9 })), "top");
  assert.equal(chatScrollKey(keyOf("End"), boxOf({ length: 9, selectionStart: 9, selectionEnd: 9 })), "end");
  assert.equal(chatScrollKey(keyOf("End"), boxOf()), "end", "an empty box is at its start and its end");
  // Mid-draft they move the caret first.
  assert.equal(chatScrollKey(keyOf("Home"), boxOf({ length: 9, selectionStart: 4, selectionEnd: 4 })), null);
  assert.equal(chatScrollKey(keyOf("End"), boxOf({ length: 9, selectionStart: 4, selectionEnd: 4 })), null);
  // A selection reaching the start or end is still a selection.
  assert.equal(chatScrollKey(keyOf("Home"), boxOf({ length: 9, selectionStart: 0, selectionEnd: 3 })), null);
  assert.equal(chatScrollKey(keyOf("End"), boxOf({ length: 9, selectionStart: 3, selectionEnd: 9 })), null);
  assert.equal(chatScrollKey(keyOf("Home", { shiftKey: true }), boxOf()), null);
  assert.equal(chatScrollKey(keyOf("End", { metaKey: true }), boxOf()), null);
});

test("The session scrolls its chat for the box's keys, and lets go of the end on the way up", () => {
  const session = source("Session.tsx");
  const at = session.indexOf("chatScrollKey({");
  assert.ok(at > 0, "Session.tsx doesn't ask chatScrollKey");
  const handler = session.slice(session.lastIndexOf("useEffect(", at), at + 1600);
  assert.match(handler, /box instanceof HTMLTextAreaElement\) \|\| !el \|\| !foot\.current\?\.contains\(box\)/);
  assert.match(handler, /go === "end"\) return jump\(\)/);
  assert.match(handler, /letGo\(el\);\s*if \(go === "top"\) el\.scrollTop = 0;/);
});

test("Text copied from an office app pastes as text, while a screenshot, a browser's Copy Image and a Finder copy attach", () => {
  const png = { name: "image.png" };
  // Word, Excel, PowerPoint, Keynote, Pages and Numbers: the text and a picture of it.
  assert.equal(pasteAttaches({ files: [png], plain: "Quarterly numbers\nUp 4%", html: "<html><body><p>Quarterly numbers</p><p>Up 4%</p></body></html>" }), false);
  assert.equal(pasteAttaches({ files: [png], plain: "A1\tB1", html: "<table><tr><td>A1</td><td>B1</td></tr></table>" }), false);
  assert.equal(pasteAttaches({ files: [png], plain: "Slide title", html: "" }), false);
  // A screenshot: a picture alone.
  assert.equal(pasteAttaches({ files: [png], plain: "", html: "" }), true);
  // A browser's Copy Image: an <img> alone in the HTML, its address as the text.
  assert.equal(pasteAttaches({ files: [png], plain: "https://example.com/cat.png", html: '<meta charset="utf-8"><img src="https://example.com/cat.png" alt="A cat">' }), true);
  assert.equal(pasteAttaches({ files: [png], plain: "", html: '<img src="https://example.com/cat.png">' }), true);
  // A copy in the Finder: the files' names as the text.
  assert.equal(pasteAttaches({ files: [{ name: "a.pdf" }, { name: "b.txt" }], plain: "a.pdf\nb.txt", html: "" }), true);
  // The Finder can part the names with a bare \r.
  assert.equal(pasteAttaches({ files: [{ name: "a.pdf" }, { name: "b.txt" }], plain: "a.pdf\rb.txt", html: "" }), true);
  assert.equal(pasteAttaches({ files: [{ name: "a.pdf" }, { name: "b.txt" }], plain: "a.pdf\r\nb.txt\r", html: "" }), true);
  // Plain text, no files: the text path, as always.
  assert.equal(pasteAttaches({ files: [], plain: "hello", html: "" }), false);
  assert.equal(htmlIsOnlyImage("<p>Hi <img src=x></p>"), false);
  assert.equal(htmlIsOnlyImage("<p>Hi</p>"), false);
  assert.equal(htmlIsOnlyImage("<!-- StartFragment --><img src=x>&nbsp;<!-- EndFragment -->"), true);
  assert.match(source("Composer.tsx"), /if \(pasteAttaches\(\{ files: \[\.\.\.e\.clipboardData\.files\], plain: e\.clipboardData\.getData\("text\/plain"\), html: e\.clipboardData\.getData\("text\/html"\) \}\)\)/);
});

test("Find's match styles hold only under the marker Find puts on the text while it paints, and takes off when it closes", () => {
  const css = source("models.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]*::highlight\([^{}]*)\{/g)].flatMap((m) => m[1].split(",").map((s) => s.trim()));
  assert.ok(rules.length >= 4, "no find highlight rules found");
  for (const sel of rules) assert.match(sel, /\[data-lc-find\] ?::highlight\(lc-find(-on)?\)$/, `a bare highlight rule: ${sel}`);
  const find = source("Find.tsx");
  assert.match(find, /const MARK = "data-lc-find";/);
  assert.match(find, /el\.setAttribute\(MARK, ""\)/);
  assert.match(find, /marked\.current\?\.removeAttribute\(MARK\);\s*marked\.current = null;/);
  // Nothing else paints these highlights, so no other place needs the marker.
  for (const other of ["Session.tsx", "Review.tsx", "Terminal.tsx", "Timeline.tsx"]) assert.doesNotMatch(source(other), /highlights\??\.set\(/, `${other} paints highlights of its own`);
});
