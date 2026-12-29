/*
  Bringing in other tools' sessions, in the app: what Home offers and when (import-words.ts), what stands after a press, and that a
  session brought in moves nothing in the list until it is carried on (side-folders.ts, Imported.tsx). The engine's half has tests of
  its own. Run with `node --test engine/test/import-card.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Thread } from "../../contracts/src/index.ts";
import { IMPORT_SOURCES } from "../../contracts/src/imports.ts";
import { BRANDS } from "../../ui/src/app/brands.ts";
import { agoWhole, cardRows, fromLine, IMPORT_MARK, offerOf, pressOf, standAfter } from "../../ui/src/app/import-words.ts";
import { inYourList } from "../../ui/src/app/row-menu.ts";
import { flatOrder, lastUsed, listedProjects, plainOrder } from "../../ui/src/app/side-folders.ts";

const app = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const found = [{ source: "claude", count: 363 }, { source: "codex", count: 41 }] as const;

test("Home offers the tools that aren't brought in, and once closed only when a tool it never offered has sessions", () => {
  assert.deepEqual(offerOf(found, [], []).map((o) => o.source), ["claude", "codex"]);
  assert.deepEqual(offerOf(found, [], ["claude", "codex"]), [], "a closed offer is back for tools it named");
  // Hermes turned up since: the offer names all that can be brought in, not the new one alone.
  assert.deepEqual(offerOf([...found, { source: "hermes", count: 1 }], [], ["claude", "codex"]).map((o) => o.source), ["claude", "codex", "hermes"]);
  assert.deepEqual(offerOf(found, ["claude"], []).map((o) => o.source), ["codex"], "a tool that was brought in is offered again");
  assert.deepEqual(offerOf([{ source: "t3", count: 0 }], [], []), []);
});

test("The card to choose tools again lists those that stand with what waits from them, in one order, and counts nothing twice", () => {
  const waiting = [{ source: "hermes" }, { source: "claude" }, { source: "claude" }] as const;
  assert.deepEqual(cardRows([{ source: "claude", count: 2 }, { source: "t3", count: 6 }], ["claude", "hermes"], waiting), [{ source: "claude", count: 2 }, { source: "t3", count: 6 }, { source: "hermes", count: 1 }]);
});

test("Bringing in one more tool from Home's offer keeps the tools brought in before, which that card doesn't list", () => {
  assert.deepEqual(standAfter(["claude"], [{ source: "codex" }, { source: "hermes" }], new Set(["codex"])), ["claude", "codex"]);
  // Chosen again from the Imported row, where every tool that stands is listed, an unticked one goes.
  assert.deepEqual(standAfter(["claude", "codex"], [{ source: "claude" }, { source: "codex" }], new Set(["codex"])), ["codex"]);
});

test("The line over the box says which tool a session is from, how long ago, and that writing goes on with it", () => {
  const now = 1_000 * 86_400_000;
  assert.equal(fromLine("codex", now - 86_400_000, now), "From Codex, 1 day ago. Your follow-up carries it on here.");
  assert.deepEqual([0, 60_000, 3 * 3_600_000, 42 * 86_400_000, 90 * 86_400_000].map((d) => agoWhole(now - d, now)), ["just now", "1 minute ago", "3 hours ago", "6 weeks ago", "3 months ago"]);
  assert.match(app("Session.tsx"), /top=\{thread\.imported \? <FromRow /);
});

test("Every source has a mark: its logo, or for T3 Code, whose logo is not ours to use, its name in the app's own type", () => {
  for (const s of IMPORT_SOURCES) assert.ok(BRANDS[IMPORT_MARK[s]].paths.length || BRANDS[IMPORT_MARK[s]].plain, `${s} has only a letter tile`);
  assert.deepEqual(BRANDS.t3, { name: "T3 Code", letters: "T3", plain: true, paths: [] }, "T3's drawing is in the app again");
  assert.match(readFileSync(new URL("../../THIRD_PARTY_NOTICES.md", import.meta.url), "utf8"), /no T3 artwork is in the app/);
});

test("The card's button says how many sessions come in, Update when tools are only taken away, and can't be pressed when nothing would change", () => {
  const press = (standing: string[], on: string[]) => pressOf([...found, { source: "hermes", count: 5 }], standing as never, new Set(on) as never);
  assert.deepEqual(press([], ["claude", "codex"]), { brings: 404, idle: false });
  assert.deepEqual(press([], []), { brings: null, idle: true });
  assert.deepEqual(press(["claude", "codex"], ["claude"]), { brings: null, idle: false });
  assert.deepEqual(press(["claude"], ["claude"]), { brings: null, idle: true });
  assert.deepEqual(press(["claude"], ["hermes"]), { brings: 5, idle: false }, "what is in already is counted as coming in");
  const card = app("ImportCard.tsx");
  assert.match(card, /: choosing \? "Update" : "Import"\}/);
  assert.match(card, /\{from\.length > 0 && <i className="lc-im-line" \/>\}/, "with no tool ticked a line still leads to the app's mark");
});

test("An import that failed can be tried again: its tools count as offered only once they came in", () => {
  const card = app("ImportCard.tsx");
  assert.match(card, /void bring\([^\n]*\)\.then\(\(came\) => came && offered\(/);
  const store = app("imported-store.ts");
  const bring = store.slice(store.indexOf("export async function bring("), store.indexOf("export async function clearImports("));
  assert.match(bring, /return true;[\s\S]*put\(before\);[\s\S]*return false;/);
  const clear = store.slice(store.indexOf("export async function clearImports("), store.indexOf("export async function openImported("));
  assert.ok(clear.indexOf("offered(sources)") > clear.indexOf('rpc("imports.clear"'), "taking them off counts before it worked");
});

test("With the left bar hidden the keyboard goes on to the message box as the import's card closes, not to the Imported row nobody sees", () => {
  // The row stays in the page while the bar is hidden, inert: focusing it does nothing, and the keyboard was left nowhere.
  assert.match(app("ImportCard.tsx"), /querySelector<HTMLElement>\("\.lc-sb-im \.lc-sb-fd-b:not\(\[inert\] \*\), \.lc-composer textarea\.lc-field"\)/);
  assert.match(app("Sidebar.tsx"), /inert=\{!p\.shown && p\.pop === null\}/);
});

test("After Not now there is a way back into the import: from the list's own menu and from ⌘K", () => {
  assert.match(app("Sidebar.tsx"), /<Row title="Import sessions…"[^\n]*askImport\(\)/);
  assert.match(app("App.tsx"), /id: "import", label: "Import sessions…"[^\n]*askImport\(\)/);
  assert.match(app("App.tsx"), /<ImportAsk \/>/);
});

test("A session opened from Imported offers no Pin, Settle, Snooze or move until it is carried on, as it is in no list where they would show", () => {
  assert.equal(inYourList({ imported: { source: "codex", at: 1 } }), false);
  assert.equal(inYourList({}), true);
  const top = app("SessionTop.tsx");
  for (const row of ['<Row title={t.pinned ? "Unpin" : "Pin"}', "(own || t.lives) && <ContinueOn", "<MoveTo t={t}"]) assert.ok(top.includes(`inYourList(t) && ${row}`), `${row} is still offered`);
  const all = app("App.tsx");
  const k = all.slice(all.indexOf("...(!inYourList(here) ? [] : ["), all.indexOf('{ id: "beside"'));
  for (const id of ["pin", "unread", "settle"]) assert.ok(k.includes(`{ id: "${id}"`), `⌘K still offers ${id}`);
});

test("Imported's rows are measured by their place in the list, not on screen where one may still be gliding, and Show fewer leaves the rest simply there", () => {
  const row = app("Imported.tsx");
  assert.match(row, /\(i\) => a\.offsetTop \+ i \* step, \{ top: sc\.scrollTop, height: sc\.clientHeight \}/);
  assert.doesNotMatch(row.slice(row.indexOf("const look = "), row.indexOf("look();")), /getBoundingClientRect/);
  const side = app("Sidebar.tsx");
  assert.match(side, /\(cut\.current = !all\)/);
  assert.match(side, /still: still \|\| /);
});

test("The first follow-up in an imported session brings its row, now in its folder, into view", () => {
  assert.match(app("Sidebar.tsx"), /if \(!sc \|\| !current \|\| was\.id !== current \|\| !was\.waited \|\| waited\) return;/);
});

test("A session opened from Imported lists no folder, is in no flat list and is no use of its folder, even while it is the one on screen", () => {
  const t = (id: string, more: Partial<Thread> = {}) => ({ id, projectId: `p-${id}`, status: "done", turns: 1, createdAt: 1, updatedAt: 5, ...more }) as Thread;
  const mine = t("mine");
  const brought = t("brought", { updatedAt: 9, imported: { source: "codex", at: 9 } });
  assert.deepEqual(listedProjects(["p-mine", "p-brought"], [mine, brought], { now: 10, current: "brought" }), ["p-mine"]);
  assert.deepEqual(flatOrder([brought, mine], 10).map((x) => x.id), ["mine"]);
  assert.deepEqual(plainOrder([brought, mine], 10).map((x) => x.id), ["mine"]);
  assert.equal(lastUsed([brought]), null);
  // Carried on, it is a session like any other.
  assert.deepEqual(listedProjects(["p-mine", "p-brought"], [mine, t("brought")], { now: 10 }), ["p-mine", "p-brought"]);
});

test("Imported is the last row of the list in every way it is laid out, folded until it is opened, and its sessions are not counted by ⌘1 to ⌘9", () => {
  const side = app("Sidebar.tsx");
  assert.ok(side.indexOf('{view === "folder" && <Imported ') > side.indexOf('{view === "archive" && block('), "something of the list stands under Imported");
  assert.match(side, /isOpen\(IMPORTED, \{ live: false, holdsCurrent: /);
  const row = app("Imported.tsx");
  assert.match(row, /data-imported=\{x\.key\}/);
  assert.doesNotMatch(row, /data-row=/);
  assert.match(row, /const FIRST = 8;/);
  assert.match(row, /title="Choose tools…"[\s\S]*title="Take them all off"/);
});

test("The import's card has no list for one tool, closes as its button is pressed, and says what went wrong after", () => {
  const card = app("ImportCard.tsx");
  assert.match(card, /\{!alone && rows\.length > 0 && \(\s*<div className="lc-im-box"/);
  assert.match(card, /void bring\(standAfter\([^\n]*\n\s*closeSheet\(ref\.current/, "the card waits for the import");
  assert.match(app("imported-store.ts"), /toast\.error\("The sessions weren’t brought in"/);
  assert.doesNotMatch(app("folders.css"), /radial-gradient|dotted/, "the line between the marks is dots again");
});

test("⌘K finds a session that was brought in, by its title or its tool, and never lists one among the recent", () => {
  const search = app("Search.tsx");
  assert.match(search, /const brought = !typed \? NONE : imported\.map\(/);
  assert.match(search, /threads\.filter\(\(t\) => !t\.archived && !t\.imported\)/);
});
