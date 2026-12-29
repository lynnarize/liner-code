/*
  The one place for updates (ui/src/app/update-notices.ts, drawn by Updates.tsx and UpdateButton.tsx): what is counted, what every state of
  Liner Code and of a tool says and offers, the order Update all starts them in, and what is put away, switched off or didn't go in. The
  list is worked out apart from the page and runs here; where it stands is read from the source.
  Run with `node --test engine/test/update-button.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AppUpdate, Thread, ToolUpdate, Updates } from "../../contracts/src/index.ts";
import { atWork, footLine, putAway, runAfter, startOrder, updateFace, updateRows, wideButton, type UpdateId } from "../../ui/src/app/update-notices.ts";

const read = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const app = (o: Partial<AppUpdate> = {}): AppUpdate => ({ current: "0.3.9", latest: "0.4.0", state: "available", can: "install", size: 296e6, url: "https://x/r", ...o });
const NONE = app({ latest: "0.3.9", state: "current" });
const claude = (o: Partial<ToolUpdate> = {}): ToolUpdate => ({ id: "claude", label: "Claude Code", current: "2.1.358", latest: "2.1.364", command: "claude update", state: "available", ...o });
const codex = (o: Partial<ToolUpdate> = {}): ToolUpdate => ({ id: "codex", label: "Codex CLI", current: "0.180.0", latest: "0.181.0", command: "codex update", state: "available", ...o });
const ON = { app: "auto", tools: "notify" };
const rows = (a: AppUpdate, tools: ToolUpdate[] = [], o: { dismissed?: Updates["dismissed"]; modes?: typeof ON; native?: boolean; kept?: UpdateId[] } = {}) =>
  updateRows({ app: a, tools, dismissed: o.dismissed ?? {} }, o.modes ?? ON, { native: o.native ?? true, kept: new Set(o.kept ?? []) });
const face = (rs: ReturnType<typeof rows>, run: UpdateId[] = runAfter([], rs)) => updateFace(rs, run);

test("Liner Code and the tools are counted together, and with nothing to say there is no button", () => {
  const all = rows(app(), [claude(), codex()]);
  assert.deepEqual(all.map((r) => [r.name, r.say, r.act]), [["Liner Code", "0.3.9 to 0.4.0, 296 MB", "update"], ["Claude Code", "2.1.358 to 2.1.364", "update"], ["Codex CLI", "0.180.0 to 0.181.0", "update"]]);
  assert.deepEqual(face(all), { kind: "out", word: "Update", count: "3" });
  assert.equal(face(rows(NONE, [claude({ state: "current" })])), null);
  // One that went in is no longer something to press, so it alone brings no button up.
  assert.equal(face(rows(NONE, [claude({ state: "updated", from: "2.1.358", current: "2.1.364" })])), null);
});

test("What you put away stays away until a newer version, and what is switched off in Settings is never offered", () => {
  assert.deepEqual(rows(app(), [claude(), codex()], { dismissed: { app: "0.4.0", claude: "2.1.364" } }).map((r) => r.id), ["codex"]);
  assert.deepEqual(rows(app({ latest: "0.4.1" }), [claude({ latest: "2.1.365" })], { dismissed: { app: "0.4.0", claude: "2.1.364" } }).map((r) => r.id), ["app", "claude"]);
  // A failure is news, even at a version put away.
  assert.deepEqual(rows(NONE, [claude({ state: "failed", error: "x" })], { dismissed: { claude: "2.1.364" } }).map((r) => r.state), ["failed"]);
  assert.deepEqual(rows(app(), [claude()], { modes: { app: "off", tools: "notify" } }).map((r) => r.id), ["claude"]);
  assert.deepEqual(rows(app(), [claude()], { modes: { app: "auto", tools: "off" } }).map((r) => r.id), ["app"]);
});

test("Every state of Liner Code says how it stands and offers what that state can do", () => {
  const one = (o: Partial<AppUpdate>, native = true) => rows(app(o), [], { native })[0];
  assert.deepEqual([one({ state: "downloading", progress: 0.62 }).say, one({ state: "downloading" }).act], ["Downloading, 62%", undefined]);
  assert.match(one({ state: "downloading", progress: 0.62 }).tip!, /0\.4\.0, 296 MB\. It goes in when you restart or quit\./);
  assert.deepEqual([one({ state: "ready" }).say, one({ state: "ready" }).act], ["0.4.0 is ready", "restart"]);
  // A page in a browser has no app to restart: it says to.
  assert.deepEqual([one({ state: "ready" }, false).act, one({ state: "ready" }, false).note], [undefined, "Restart Liner Code to start using it."]);
  const bad = one({ state: "failed", error: "No SHA-256." });
  assert.deepEqual([bad.say, bad.note, bad.act], ["0.4.0 didn't download", "No SHA-256.", "again"]);
  assert.deepEqual([one({ state: "failed", refused: true, error: "x" }).say, one({ state: "failed", refused: true, error: "x" }).act], ["0.4.0 didn't check out", "again"]);
  assert.deepEqual([one({ state: "failed", stuck: true, error: "x" }).say, one({ state: "failed", stuck: true, error: "x" }).act], ["0.4.0 couldn't go in", "page"]);
  for (const [can, words] of [["source", /pull and build/], ["manual", /release page/], ["translocated", /Applications/], ["readonly", /can't write/]] as const) {
    const r = one({ can });
    assert.match(r.note!, words);
    assert.deepEqual([r.state, r.act], ["hand", "page"], can);
  }
  assert.equal(one({ can: "source", url: undefined }).act, "details", "with no page to open, Settings has the story");
  // A look that couldn't reach anything, with nothing newer known, is no update that failed.
  assert.deepEqual(rows(app({ latest: undefined, state: "failed", error: "Couldn't reach GitHub" })), []);
});

test("A release with nothing in it for this computer offers its page, not an Update that would do nothing", () => {
  const r = rows(app({ error: "This release has no download for this Mac yet." }))[0];
  assert.deepEqual([r.act, r.note], ["page", "This release has no download for this Mac yet."]);
  assert.deepEqual(startOrder([r]), []);
});

test("Every state of a tool says how it stands, and a failure keeps the updater's own words whole", () => {
  const one = (o: Partial<ToolUpdate>) => rows(NONE, [claude(o)], { kept: ["claude"] })[0];
  assert.equal(one({ state: "waiting", busy: 1 }).say, "Waits for the session working on it");
  assert.equal(one({ state: "waiting", busy: 2 }).say, "Waits for the 2 sessions working on it");
  assert.equal(one({ state: "waiting", busy: 0 }).say, "Waits its turn");
  assert.equal(one({ state: "updating", progress: 0.4 }).say, "Updating, 40%");
  assert.deepEqual([one({ state: "updating", step: "Downloading 2.1.364" }).say, one({ state: "updating", step: "Downloading 2.1.364" }).tip], ["Updating to 2.1.364", "Downloading 2.1.364"]);
  assert.match(one({ state: "updating" }).tip!, /^Running claude update/);
  const long = `error: ${"a very long reason ".repeat(20)}`;
  assert.deepEqual([one({ state: "failed", error: long }).say, one({ state: "failed", error: long }).note, one({ state: "failed" }).act], ["2.1.364 didn't go in", long, "again"]);
  assert.deepEqual([one({ state: "updated", from: "2.1.358", current: "2.1.364" }).say, one({ state: "updated" }).state], ["On 2.1.364", "done"]);
  assert.equal(one({ state: "current" }).tip, "Its updater found nothing newer.");
  assert.match(one({ state: "available" }).tip!, /claude update once no session is working on it/);
});

test("Update all starts the tools first and Liner Code's download beside them, each by its own name, so none you put away goes along", () => {
  assert.deepEqual(startOrder(rows(app(), [claude(), codex({ state: "failed", error: "x" })])), ["claude", "codex", "app"]);
  assert.deepEqual(startOrder(rows(app(), [claude(), codex()], { dismissed: { codex: "0.181.0" } })), ["claude", "app"]);
  assert.deepEqual(startOrder(rows(app({ state: "ready" }), [claude()])), ["claude"], "a restart is never part of it");
  const src = read("Updates.tsx");
  assert.match(src, /startOrder\(rows\)\.forEach\(start\)/);
  assert.match(src, /const start = \(id: UpdateId\) => \(id === "app" \? updates\.download\(\) : updates\.tool\(id\)\);/);
});

test("As they go it says which of how many, the ones that are in still counted, and Restart only once none goes", () => {
  let run: UpdateId[] = [];
  const at = (a: AppUpdate, tools: ToolUpdate[]) => {
    const rs = rows(a, tools);
    run = runAfter(run, rs);
    return { face: updateFace(rs, run), wide: wideButton(rs, run) };
  };
  const going = app({ state: "downloading", progress: 0.1 });
  const inNow = claude({ state: "updated", from: "2.1.358", current: "2.1.364" });
  assert.deepEqual(at(going, [claude({ state: "updating" }), codex({ state: "waiting", busy: 0 })]), { face: { kind: "going", word: "Updating", count: "1 of 3" }, wide: { act: "still", word: "Updating 1 of 3" } });
  assert.equal(at(going, [inNow, codex({ state: "updating" })]).face?.count, "2 of 3");
  assert.equal(at(app({ state: "ready" }), [inNow, codex({ state: "updating" })]).face?.count, "3 of 3", "Restart came up while a tool still went");
  assert.deepEqual(at(app({ state: "ready" }), [inNow, codex({ state: "updated", current: "0.181.0" })]), { face: { kind: "ready", word: "Restart" }, wide: { act: "restart", word: "Restart to update", for: "app" } });
  assert.deepEqual(run, [], "the next run would count the ones of this");
  // One alone is counted from nothing, and one that only waits for a session moves nothing.
  assert.deepEqual(at(NONE, [claude({ state: "waiting", busy: 1 })]).face, { kind: "waits", word: "Updating", count: undefined });
});

test("One that didn't go in is said by the button, and by its face whatever else goes on", () => {
  const bad = codex({ state: "failed", error: "x" });
  assert.deepEqual(face(rows(NONE, [bad])), { kind: "failed", word: "Update", count: "1", bad: "Codex CLI" });
  assert.deepEqual(face(rows(app({ state: "ready" }), [bad])), { kind: "ready", word: "Restart", bad: "Codex CLI" });
  assert.equal(face(rows(NONE, [claude({ state: "updating" }), bad]))?.bad, "Codex CLI");
});

test("What went in stays in the open list with a tick, and is gone the next time it opens", () => {
  const tools = [claude({ state: "updated", from: "2.1.358", current: "2.1.364" }), codex()];
  assert.deepEqual(rows(NONE, tools, { kept: ["claude", "codex"] }).map((r) => [r.id, r.state]), [["claude", "done"], ["codex", "out"]]);
  assert.deepEqual(rows(NONE, tools).map((r) => r.id), ["codex"]);
  // The list's memory is its own, made as it opens.
  assert.match(read("Updates.tsx"), /const kept = useRef\(new Set<UpdateId>\(\)\);\s*const \{ rows, run \} = useUpdates\(kept\.current\);/);
});

test("The wide button is there where it does more than a row's own, and for one row alone it is that row's", () => {
  assert.deepEqual(wideButton(rows(app(), [claude()]), []), { act: "all", word: "Update all 2" });
  assert.deepEqual(wideButton(rows(NONE, [claude()]), []), { act: "all", word: "Update", for: "claude" });
  assert.deepEqual(wideButton(rows(NONE, [claude({ state: "failed" })]), []), { act: "all", word: "Try again", for: "claude" });
  assert.equal(wideButton(rows(app({ can: "manual" })), []), null);
  assert.equal(wideButton(rows(app({ can: "manual" }), [claude()]), []), null, "it would say all and start one");
  assert.match(read("Updates.tsx"), /\{r\.act && wide\?\.for !== r\.id && \(/);
});

test("Wherever a Restart is on screen, the line says what it does to the sessions at work, by whether they carry on after one", () => {
  const only = rows(app({ state: "ready" }));
  // A row's own Restart is live while a tool still waits for its session, or is only offered.
  for (const rs of [only, rows(app({ state: "ready" }), [claude({ state: "waiting", busy: 1 })]), rows(app({ state: "ready" }), [claude()])]) {
    assert.ok(rs.some((r) => r.act === "restart"));
    assert.equal(footLine(rs, { working: 1, carryOn: true }), "The session at work carries on after a restart.");
    assert.equal(footLine(rs, { working: 2, carryOn: true }), "The 2 sessions at work carry on after a restart.");
    assert.equal(footLine(rs, { working: 1, carryOn: false }), "A restart stops the session at work.");
    assert.equal(footLine(rs, { working: 2, carryOn: false }), "A restart stops the 2 sessions at work.");
  }
  assert.equal(footLine(only, { working: 0, carryOn: false }), "Or it goes in when you next quit.");
  assert.equal(footLine(rows(app(), [claude()]), { working: 2, carryOn: true }), "A tool updates once no session is working on it.");
  assert.equal(footLine(rows(app()), { working: 2, carryOn: true }), "It goes in when you restart or quit.");
  assert.match(read("Updates.tsx"), /s\.settings\.continueAfterRestart !== false/);
});

test("Counted as at work is all that a restart would cut: one that waits for your answer, a bot's chat and a side chat too", () => {
  const t = (o: object) => ({ id: "x", status: "idle", ...o }) as unknown as Thread;
  assert.equal(atWork([t({ status: "running" }), t({ status: "waiting" }), t({ agentsAtWork: 1 }), t({}), t({ status: "running", archived: true }), t({ status: "running", remote: { computerId: "c" } })]), 3);
  assert.match(read("Updates.tsx"), /atWork\(s\.threads\) \+ atWork\(s\.sides\) \+ atWork\(s\.chats\)/);
});

test("With Liner Code ready and tools still offered, Update counts what is left and Update all is for the tools, then both become Restart", () => {
  const ready = app({ state: "ready" });
  const all = rows(ready, [claude(), codex()]);
  assert.deepEqual(face(all), { kind: "out", word: "Update", count: "3" });
  assert.deepEqual(wideButton(all, []), { act: "all", word: "Update all 2" });
  assert.deepEqual(startOrder(all), ["claude", "codex"]);
  assert.equal(all[0].act, "restart", "its row lost its Restart");
  // Not now puts the tools away and leaves Restart, which a second one puts away.
  assert.deepEqual(putAway(all), { word: "Not now", ids: ["claude", "codex"] });
  const after = rows(ready, [claude(), codex()], { dismissed: { claude: "2.1.364", codex: "0.181.0" } });
  assert.equal(face(after)?.word, "Restart");
  assert.equal(wideButton(after, [])?.act, "restart");
  assert.deepEqual(putAway(after), { word: "Not now", ids: ["app"] });
  // One that failed isn't offered: it doesn't hold Restart back.
  assert.equal(wideButton(rows(ready, [codex({ state: "failed", error: "x" })]), [])?.act, "restart");
});

test("Not now puts away what is offered, never what is on its way, and what goes by itself can be hidden", () => {
  assert.deepEqual(putAway(rows(app({ state: "ready" }), [claude({ state: "updating" }), codex({ state: "failed" })])), { word: "Not now", ids: ["codex"] });
  assert.deepEqual(putAway(rows(NONE, [claude({ state: "waiting", busy: 1 })])), { word: "Hide", ids: ["claude"] });
  assert.equal(putAway(rows(NONE, [claude({ state: "updated" })], { kept: ["claude"] })), null);
});

test("Restart wears the warning sign when one didn't go in, and its name says which", () => {
  const src = read("Updates.tsx");
  assert.match(src, /face\.kind === "ready" && !face\.bad \? <I\.refresh size=\{size\} \/> : face\.bad \? <I\.alert /);
  const button = read("UpdateButton.tsx");
  assert.match(button, /const bad = face\.bad && `\$\{face\.bad\} didn't go in`;/);
  assert.match(button, /label=\{\[names \? `\$\{words\}: \$\{names\}` : words, bad\]\.filter\(Boolean\)\.join\("\. "\)\}/);
  // On the main colour the sign is in the button's own ink, or red would stand on red.
  assert.match(read("updates.css"), /\.lc-up-b\[data-is="ready"\] > \.lc-up-bad \{\s*color: inherit;/);
});

test("The button stands at the start of every list's foot and nowhere else, and Home has no notices of its own", () => {
  const side = read("Sidebar.tsx");
  const foot = side.slice(side.indexOf("function SideFoot("), side.indexOf("\n}\n", side.indexOf("function SideFoot(")));
  assert.match(foot, /<div className="lc-sb-foot-ln">\s*\{column && <UpdateButton shown=\{shown\} \/>\}\s*\{bots && <AppsPill \/>\}/);
  // One part for the four lists, after whichever is open, so it isn't drawn anew from one to the next.
  assert.match(side, /\{listOf\(at\)\}\s*<SideFoot bots=\{at === "bots"\} column=\{!floats\} shown=\{p\.shown\}/);
  assert.doesNotMatch(read("Home.tsx") + read("Updates.tsx"), /HomeUpdates|NoticeStack/);
  // A press on Restart, and nothing else, restarts.
  assert.equal(read("Updates.tsx").match(/updates\.restart\(\)/g)?.length, 2, "the row's Restart and the wide one");
  const css = read("rail.css");
  assert.match(css, /@media \(max-height: 639px\) \{\s*\.lc-sb-notes \{\s*display: none;/, "the notes take a low window's room");
});
