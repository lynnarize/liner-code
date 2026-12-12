/*
  Code's left tab in lines with live sessions (2026-11-29, the owner's "ok this are good. build it" on the fused mockup): one
  Search field with New at its end and The Wall beside it; one "Folders" menu button over the list; no sections on top; each
  folder a label and, open, its sessions on one line down the 24 axis, a live session a card where it stands and any other a
  quiet row; a folded folder one mark; grouped by status one flat list; Add-ons among the places, Settled in the Sessions menu. The rules are
  side-folders.ts, which plain Node runs; the structure is read from Sidebar.tsx, SideCards.tsx and app.css. Run with
  `node --test engine/test/sidebar-lines-live.test.ts`. (It replaces sidebar-cards-folders.test.ts, which pinned the cards on top.)
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { cardsOf, flatOrder, flipFolder, folderOrder, folderShown, folderSort, foldedMark, lastUsed, liveNow, QUIET_MARKS, quietSays, listedProjects, rowPlace, rowShape, saysPlace, seedFromBefore, stepWords, stopOf, type FolderFacts } from "../../ui/src/app/side-folders.ts";
import { projectHue, projectTint, TINT_HUES } from "../../ui/src/app/project-tint.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const side = read("Sidebar.tsx");
const parts = read("SideCards.tsx");
const css = read("app.css");
const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
/** Every block whose selector list is exactly `selector`, joined. */
const block = (selector: string) => {
  const re = new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`, "g");
  const found = [...bare.matchAll(re)].map((m) => m[2]);
  assert.ok(found.length > 0, `no ${selector} block`);
  return found.join("\n");
};
const t = (id: string, more: Partial<Thread> = {}): Thread => ({ id, projectId: "p", title: id, agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });
const pr = (state: string, checks?: "running" | "passed" | "failed") => ({ number: 42, state, url: "https://example.test/pr/42", ...(checks ? { checks: { state: checks } } : {}) }) as unknown as NonNullable<Thread["pr"]>;
const f = (id: string, last: number | null, live = false, createdAt = 0): FolderFacts => ({ id, last, live, createdAt });
const now = 1_000_000;
const row = side.slice(side.indexOf("const SessionRow = memo("), side.indexOf("\n});\n", side.indexOf("const SessionRow = memo(")));
const lineRow = parts.slice(parts.indexOf("export const LineRow = "), parts.indexOf("\n});\n", parts.indexOf("export const LineRow = ")));
const label = parts.slice(parts.indexOf("export function FolderLabel("), parts.indexOf("\n}\n", parts.indexOf("export function FolderLabel(")));

/* ---------- 1. The tools row ---------- */

test("The face's New is a row of its own under the lights, with The Wall and Add-ons in the top nav strip below it, and no key cap is drawn", () => {
  const tools = side.slice(side.indexOf('<div className="lc-sb-tools">'), side.indexOf("{faceBody ? ("));
  assert.match(tools, /<button type="button" className="lc-sb-place l-focus" aria-current=\{fresh\.on \? "page" : undefined\} title=\{fresh\.title \?\? fresh\.label\} onClick=\{fresh\.onClick\}>[\s\S]{0,200}?\{fresh\.icon \?\? NEW_ICON\[face\]\}\s*<span>\{fresh\.label\}<\/span>/);
  // Search is an icon in the lights' row since 2026-12-03, not a field here.
  assert.doesNotMatch(tools, /aria-label="Search"|lc-sb-field/, "Search is still a field under the lights");
  assert.doesNotMatch(tools, /lc-sb-wall/, "The Wall is still squeezed into the New row");
  const places = side.slice(side.indexOf('<div className="lc-sb-places">'), side.indexOf('<div className="lc-sb-lrow">'));
  assert.match(places, /\{onWall && \(\s*<button\s+type="button"\s+className="lc-sb-place lc-sb-wall l-focus"\s+aria-current=\{wallOn \? "page" : undefined\}/);
  assert.match(places, /\{wallWaits > 0 \? <Tag tone="warn">\{wallWaits\} \{wallWaits === 1 \? "needs" : "need"\} you<\/Tag>/);
  assert.match(places, /\{onAddons && face !== "security" && \(\s*<button type="button" className="lc-sb-place l-focus" aria-current=\{view === "addons" \|\| addonsOn \? "page" : undefined\}[^\n]*onClick=\{openAddons\}>\s*<N\.puzzle size=\{14\} \/>\s*<span>Add-ons<\/span>/);
  assert.doesNotMatch(side, /lc-sb-kcap|lc-sb-new\b/, "the key cap or the solid New is still drawn");
  assert.doesNotMatch(css, /\.lc-sb-kcap|\.lc-sb-new\b/, "the key cap's or the solid New's style is left over");
  assert.match(block(".lc-sb-place"), /height: 30px;/);
});

/* ---------- 2. No sections on top ---------- */

test("Nothing sits over the folders: the Needs you and Working sections, their cards and the All clear line are gone", () => {
  const code = side.replace(/\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}|\/\/[^\n]*/g, "");
  assert.doesNotMatch(code, /lc-sb-now|lc-sb-clear|All clear|aria-label="Needs you"|aria-label="Working"|cards\.needs|cards\.working|carded/);
  assert.doesNotMatch(parts, /export (const|function) (SideCard|SideLine|FolderRow|Lights)\b/, "an old part of the cards on top is left");
  assert.doesNotMatch(css, /\.lc-sb-cd\b|\.lc-sb-cd-|\.lc-sb-px\b|\.lc-sb-now\b|\.lc-sb-clear\b/, "an old card or light style is left");
  // Each session is on the screen once, so every row carries data-row and ⌘1 to ⌘9 count each once.
  assert.match(row, /"data-row": t\.id,/);
  assert.match(row, /"aria-current": current \? \("page" as const\) : undefined,/);
  assert.doesNotMatch(side, /counted=|lineCounted|linesWithRow/);
});

/* ---------- 3. The label row ---------- */

test("The Sessions header splits scope (Active, Settled, Snoozed, Archive, Carry on) from display options (···) with no duplicate session filter", () => {
  const lrow = side.slice(side.indexOf('<div className="lc-sb-lrow">'), side.indexOf("<CarryOn "));
  assert.match(lrow, /triggerClass="lc-sb-vw"/);
  assert.match(lrow, /trigger=\{\s*<>\s*<span>Sessions<\/span>\s*\{groupBy === "status" && <span className="lc-sb-vw-note">· Status<\/span>\}\s*<I\.chevD size=\{12\} \/>/);
  assert.match(lrow, /triggerClass="lc-ib lc-sb-lopt"/);
  const order = ['<Row title="Active sessions"', '<Row title="Settled"', '<Row title="Snoozed"', '<Row title="Archived"', 'title="Carry on"', "<PanelHead>Group by</PanelHead>", '<Row title="Folder"', '<Row title="Status"', "<PanelHead>Sort by</PanelHead>", '<Row title="Needs you first"', "<PanelHead>Project mark</PanelHead>", '<Row title="Line down each folder"', '<Row title="New group"', '<Row title="Add a project"'];
  for (let i = 1; i < order.length; i++) assert.ok(lrow.indexOf(order[i - 1]) >= 0 && lrow.indexOf(order[i - 1]) < lrow.indexOf(order[i]), `${order[i - 1]} isn't before ${order[i]}`);
  assert.doesNotMatch(lrow, /Filter the list/, "a duplicate session filter is still in the Sessions header");
  assert.doesNotMatch(side, /lc-sb-filter/, "a separate session filter field is still drawn in Code's sidebar");
  assert.match(lrow, /<Row title="Line down each folder" keepIcon on=\{line === "on"\} onPick=\{\(\) => \(close\(\), setLine\(line === "on" \? "off" : "on"\)\)\} \/>/);
  assert.match(lrow, /<Row title="Add a project" icon=\{<I\.folder size=\{16\} \/>\} onPick=\{\(\) => \(close\(\), addProject\(\)\)\} \/>/);
  assert.match(side, /useStored<"on" \| "off">\("lc:sb-line", "on", \["on", "off"\]\)/);
  assert.doesNotMatch(side, /lc-sb-tab\b|lc-sb-tabs|lc-sb-lmore|lc-sb-ladd/);
  // Carry on's hidden opener stays, and its panel's keyboard goes back to the Sessions button.
  assert.match(side, /<\/Pop>\s*<\/>\s*\)\}\s*<CarryOn /);
  assert.match(read("CarryOn.tsx"), /side\(\)\?\.querySelector<HTMLElement>\("\.lc-sb-vw"\)/);
  // In a place, the row is its back row: "‹ Settled 12", "‹ Add-ons" with no count.
  assert.match(lrow, /\{away \? \(\s*<div className="lc-sb-lab lc-sb-back">/);
  assert.match(lrow, /\{\(away === "settled" \|\| away === "snoozed"\) && <em>\{away === "settled" \? byBucket\.settled\.length : byBucket\.snoozed\.length\}<\/em>\}/);
  assert.match(side, /const PUT_AWAY: Record<PutAway \| "addons", string> = \{ snoozed: "Snoozed", settled: "Settled", archive: "Archived", addons: "Add-ons" \};/);
});

/* ---------- 4. Grouped by folder ---------- */

test("A folder's label is 30 high with its 16px tile on the 24 axis and its name at 13/500 in full ink, and its chevron shows only when pointed at or focused, folded or not", () => {
  assert.match(label, /<span className="lc-sb-fd-tile">\{tile\}<\/span>\s*<span className="lc-sb-fd-n">\{name\}<\/span>\s*\{!open && mark && <span className="lc-sb-fd-mk">\{mark\}<\/span>\}/);
  assert.match(label, /className="lc-sb-fd-b lc-sb-stop l-focus" aria-expanded=\{open\}/);
  const b = block(".lc-sb-fd-b");
  assert.match(b, /height: 30px;/);
  assert.match(b, /padding: 0 8px 0 calc\(var\(--lc-sb-axis\) - 8px\);/);
  assert.match(block(".lc-sb-fd-n"), /font-size: var\(--lc-t-ui\);\s*font-weight: 500;[\s\S]*color: var\(--l-ink\);/);
  assert.match(block(".lc-sb-fd-b > svg"), /opacity: 0;\s*rotate: 90deg;/);
  // A folded project shows no chevron at rest (lit sheets, 2026-12-12): its tile and name alone, as an open one.
  assert.match(bare, /\.lc-sb-fd-h:is\(:hover, :has\(:focus-visible\), :has\(\[data-open\]\)\) > \.lc-sb-fd-b > svg \{\s*opacity: 1;/);
  assert.doesNotMatch(bare, /\.lc-sb-fd:not\(\[data-open\]\) > \.lc-sb-fd-h > \.lc-sb-fd-b > svg,/, "a folded project still shows its chevron at rest");
  assert.match(block(".lc-sb-fd:not([data-open]) > .lc-sb-fd-h > .lc-sb-fd-b > svg"), /rotate: 0deg;/);
  // Its buttons lie over the label and show for the pointer and the keyboard, the folded mark giving way to them.
  assert.match(block(".lc-sb-fd-acts"), /position: absolute;[\s\S]*opacity: 0;\s*pointer-events: none;/);
  assert.match(bare, /\.lc-sb-fd-h:is\(:hover, :has\(:focus-visible\), :has\(\[data-open\]\)\):has\(> \.lc-sb-fd-acts\) \.lc-sb-fd-mk \{\s*display: none;/);
  // An open folder draws no card and no ring.
  assert.doesNotMatch(block(".lc-sb-rows"), /background|box-shadow|border/);
});

test("A folded folder shows one mark for what waits inside, the most urgent first, and none when nothing in it is live", () => {
  const ask = t("ask", { status: "waiting", unread: true });
  const bad = t("bad", { status: "error" });
  const limit = t("limit", { status: "limited" });
  const fresh = t("fresh", { unread: true });
  const ready = t("ready", { pr: pr("OPEN", "passed") });
  const runs = t("runs", { status: "running" });
  const checks = t("checks", { pr: pr("OPEN", "running") });
  assert.deepEqual(foldedMark([checks, runs, ready, fresh, bad, ask]), { state: "needs", id: "ask" });
  assert.deepEqual(foldedMark([checks, runs, ready, fresh, limit]), { state: "limit", id: "limit" });
  assert.deepEqual(foldedMark([checks, runs, ready, fresh]), { state: "fresh", id: "fresh" });
  assert.deepEqual(foldedMark([checks, runs, ready]), { state: "ready", id: "ready" });
  assert.deepEqual(foldedMark([checks, runs]), { state: "working", id: "runs" });
  assert.deepEqual(foldedMark([checks]), { state: "checks", id: "checks" });
  // Finished and read, merged, never started, a seen question: no mark.
  assert.equal(foldedMark([t("done"), t("m", { pr: pr("MERGED") }), t("n", { turns: 0 }), t("q", { status: "waiting", unread: false })]), null);
  // The open session in a focused window is being looked at: its finished news is no news.
  assert.equal(foldedMark([fresh], () => true), null);
  // Drawn as a 12px state mark at the label's end, replacing the single light.
  assert.match(side, /mark=\{m \? <SideMark state=\{m\.state\} size=\{12\} \/> : undefined\}/);
  assert.doesNotMatch(side + parts, /folderDot|lightsOf|<Lights/);
});

test("A folder you never toggled is open while it holds a live session or the open session, a press flips it and that sticks, and the Filter opens every match", () => {
  const none = { opened: [], folded: [] };
  assert.equal(folderShown("a", none, { live: true, holdsCurrent: false }), true);
  assert.equal(folderShown("a", none, { live: false, holdsCurrent: true }), true);
  assert.equal(folderShown("a", none, { live: false, holdsCurrent: false }), false);
  // A press flips what is shown, and the choice sticks whatever comes next.
  const folded = flipFolder(none, "a", true);
  assert.deepEqual(folded, { opened: [], folded: ["a"] });
  assert.equal(folderShown("a", folded, { live: true, holdsCurrent: true }), false);
  const opened = flipFolder(folded, "a", false);
  assert.deepEqual(opened, { opened: ["a"], folded: [] });
  assert.equal(folderShown("a", opened, { live: false, holdsCurrent: false }), true);
  // Kept in lc:sb-open (opened by you, from before) and lc:sb-folded (folded by you).
  assert.match(side, /const \[openFolders, setOpenFolders\] = useIds\("lc:sb-open"\);\s*const \[foldedFolders, setFoldedFolders\] = useIds\("lc:sb-folded"\);/);
  assert.match(side, /const isOpen = \(id: string, sum: \{ live: boolean; holdsCurrent: boolean \}\) => folderShown\(id, folds, sum\);/);
  assert.match(side, /const next = flipFolder\(folds, id, shown\);/);
});

test("Inside a folder what needs you comes first, then what works, then the rest; a live session is a card and any other a quiet row", () => {
  const ask = t("ask", { status: "waiting", unread: true });
  const runs = t("runs", { status: "running" });
  const agents = t("agents", { agentsAtWork: 2 });
  const done = t("done");
  assert.deepEqual(folderSort([done, runs, ask, agents], now).map((x) => x.id), ["ask", "runs", "agents", "done"]);
  assert.equal(rowShape(ask, now), "card");
  assert.equal(rowShape(runs, now), "card");
  assert.equal(rowShape(t("fresh", { unread: true }), now), "card", "finished and not read yet");
  assert.equal(rowShape(t("q", { status: "waiting", unread: false }), now), "card", "a question you have seen still waits on you");
  assert.equal(rowShape(done, now), "quiet");
  assert.equal(rowShape(t("ready", { pr: pr("OPEN", "passed") }), now), "quiet");
  assert.equal(rowShape(t("n", { turns: 0 }), now), "quiet", "never started");
  // A card goes to every session that needs you, then to every one that works, pinned or in a group too, and never to one put away.
  const { needs, working } = cardsOf([ask, runs, t("pin", { status: "error", pinned: true }), t("g", { status: "running", group: "g1" }), t("snz", { status: "waiting", snoozedUntil: now + 3600_000 }), t("set", { status: "running", done: true }), t("arc", { status: "waiting", archived: true })], now);
  assert.deepEqual(needs.map((x) => x.id), ["ask", "pin"]);
  assert.deepEqual(working.map((x) => x.id), ["runs", "g"]);
  assert.equal(liveNow(t("arc", { status: "running", archived: true }), now), false);
});

test("Every row's stop is its state mark, a quiet row's too, save a question you have seen, which keeps its calm grey dot; a quiet row has a second line only when it says more", () => {
  assert.equal(stopOf({ card: true, mark: "needs", left: false }), "mark");
  assert.equal(stopOf({ card: true, mark: "working", left: false }), "mark");
  assert.equal(stopOf({ card: true, mark: "seen", left: true }), "grey", "a question you have seen keeps its calm look");
  assert.equal(stopOf({ card: false, mark: "merged", left: false }), "mark");
  assert.equal(stopOf({ card: false, mark: "ready", left: true }), "mark");
  // The owner, 2026-12-12 ("unified 3x3 design"): finished is the box at rest, never a filled dot or a hollow ring in the mark's place.
  assert.equal(stopOf({ card: false, mark: "done", left: true }), "mark", "files left to review drew a filled dot");
  assert.equal(stopOf({ card: false, mark: "done", left: false }), "mark", "finished drew a hollow ring");
  assert.equal(stopOf({ card: false, mark: "new", left: false }), "mark", "never started drew a hollow ring");
  assert.equal(stopOf({ card: true, mark: "pr", left: false }), "mark", "a card with an open pull request drew a grey dot");
  assert.ok(!QUIET_MARKS.has("done") && !QUIET_MARKS.has("seen") && !QUIET_MARKS.has("new"));
  // The second line: files to review, an open pull request's words, a seen question, the Reviewer's block; never plain Finished, Merged or Not started.
  assert.equal(quietSays(t("a", { toReview: 2 }), { text: "2 files to review", tone: "strong" }), true);
  assert.equal(quietSays(t("b", { pr: pr("OPEN", "passed") }), { text: "Ready to merge", pr: true }), true);
  assert.equal(quietSays(t("c", { pr: pr("MERGED") }), { text: "Merged", pr: true }), false);
  assert.equal(quietSays(t("d", { pr: pr("CLOSED") }), { text: "PR closed", pr: true }), false);
  assert.equal(quietSays(t("e"), { text: "Finished" }), false);
  assert.equal(quietSays(t("f", { turns: 0 }), { text: "Not started" }), false);
  assert.equal(quietSays(t("g", { status: "waiting" }), { text: "Waits for your answer", asks: true }), true);
  assert.equal(quietSays(t("h", { status: "waiting", held: "review" }), { text: "Reviewer blocked it" }), true);
  // One line rows are 28 high, two-line rows 44 (board 2): the row's padding sets it, from one place, round a 13/18 title and a 12/16 second line.
  assert.match(block(".lc-sb-ln"), /--lc-sb-pad: 6px;[\s\S]*padding-bottom: 6px;/);
  assert.match(block(".lc-sb-ln-t"), /font-size: var\(--lc-t-ui\);[\s\S]*line-height: var\(--lc-lh-ui\);/);
  assert.match(block(".lc-sb-ln-s"), /height: var\(--lc-lh-meta\);/);
  assert.match(lineRow, /const two = facts !== undefined \|\| words !== undefined;[\s\S]*data-two=\{two \|\| undefined\}/);
});

test("A live session is a row like any other on the line, with no fill, ring or border of its own, its mark as its stop and what it can answer or watch under its words", () => {
  // The owner, 2026-12-03: the same two lines whether a session is live or not, and no border even when it ran into a problem.
  assert.doesNotMatch(bare, /\.lc-sb-ln\[data-shape[^{]*\{/, "a row on the line has a look of its own by its shape");
  assert.doesNotMatch(bare, /--lc-sb-card/);
  assert.match(block(".lc-sb-ln-p"), /padding: var\(--lc-sb-pad\) 8px 0 calc\(var\(--lc-sb-words\) \+ var\(--lc-sb-in, 0px\)\);/);
  // The words in the card's state colour, the same words and tone the top card showed; no tile, project name or time.
  assert.match(row, /tone=\{card \? tone : undefined\}/);
  assert.doesNotMatch(row.slice(row.indexOf("<LineRow"), row.indexOf("</LineRow>")), /ago=/, "a row on the line shows a time");
  // Its third line (CardLive) sits outside the pick, so its buttons are never inside the control that opens the row.
  assert.ok(lineRow.indexOf("{third}") > lineRow.indexOf("</div>"), "the third line is inside the pick");
  // Its plan is no third line here: it sits at its second line's end (RowSteps), so CardLive draws only the answers.
  assert.match(row, /third=\{card \? <CardLive t=\{t\} appAsk=\{appAsk\} working=\{busy\} title=\{t\.title \|\| "New session"\} plan=\{false\} \/> : undefined\}/);
  const live = parts.slice(parts.indexOf("export function CardLive("), parts.indexOf("\n}\n", parts.indexOf("export function CardLive(")));
  assert.match(live, /const ask = useCardAsk\(t, appAsk\);[\s\S]*?const steps = working && plan \? \(t\.steps \?\? null\) : null;/);
  assert.match(live, /data-kind=\{c\.primary \? "accent" : ask\.kind !== "question" \? "ghost" : undefined\}/);
  assert.match(live, /if \(working && steps && steps\.total > 0\)/);
  assert.equal(stepWords({ done: 2, current: 2, total: 5 }), "Step 3 of 5");
  assert.equal(stepWords({ done: 2, current: null, total: 5 }), "Step 3 of 5");
  assert.equal(stepWords({ done: 5, current: null, total: 5 }), "Step 5 of 5");
  // The stop sits in the pick, so a press on it opens the session, and the stop's column is on the axis.
  assert.match(lineRow, /<div \{\.\.\.pick\} className=\{cx\("lc-sb-ln-p lc-sb-stop", pick\?\.className\)\} onKeyDown=\{keysThen\(pick\)\}>\s*<span className="lc-sb-nd">/);
  assert.match(block(".lc-sb-nd"), /left: calc\(var\(--lc-sb-axis\) - 8px \+ var\(--lc-sb-in, 0px\)\);\s*width: 16px;/);
  assert.match(block(".lc-sb-nd-s"), /top: calc\(var\(--lc-sb-pad\) \+ 1px\);/);
});

test("The open session is a soft filled plate where it stands, with no ring or lift, joined to nothing, and its working mark keeps moving", () => {
  // At the row corner, on the plate fill (the lit sheets mockup, 2026-12-12).
  assert.match(block(".lc-sb-ln[data-current]"), /border-radius: var\(--lc-r-row\);\s*background: var\(--lc-plate\);\s*box-shadow: none;/);
  assert.match(block(".lc-sb-app[aria-current]"), /background: var\(--l-wash-2\);/);
  assert.doesNotMatch(block(".lc-sb-app[aria-current]"), /box-shadow/);
  assert.doesNotMatch(css, /--lc-sb-open-ring/, "the open row still has a ring and a lift");
  // Nothing of the sidebar reaches the sheet: no right overhang, no join, no plate behind a row on the line.
  assert.doesNotMatch(bare, /\.lc-sb-ln[^{]*\{[^}]*right: -\d/);
  // A card's mark moves, the open session's too (held, it read as the work paused: the owner, 2026-12-02); a quiet row's is held
  // (the held variant, never the moving mark put to sleep), and so is no folded folder's for being the open session's.
  assert.match(row, /<SideMark state=\{mark\} size=\{12\} brand=\{markOf\(on\.ref\)\} label=\{markLabelOf\(t, mark\)\} still=\{!card\} \/>/);
  assert.doesNotMatch(side, /still=\{current|still=\{m\.id === current\}/, "the open session's mark is held still, so it reads as paused");
  assert.match(read("icons.tsx"), /data-s=\{still && state === "working" \? "held" : state\}/);
  assert.match(css, /\.lc-mk\[data-s="held"\] \{\s*color: var\(--lc-blue\);\s*\}\s*\.lc-mk\[data-s="held"\] > i \{\s*opacity: 0\.22;\s*transform: none;\s*\}/);
  assert.doesNotMatch(css, /lc-sb-blink/);
  // In a flat put-away list the open row keeps the plate.
  assert.match(side, /sc\.querySelector<HTMLElement>\(`\.lc-sl-row\[data-row="\$\{CSS\.escape\(current\)\}"\]`\)/);
});

test("The line is 0.5px in the line colour on the axis, drawn a row at a time round each stop, ending at the last stop, and the Session line switch takes it away", () => {
  assert.match(css, /--lc-sb-rail: var\(--l-line-2\);/);
  assert.match(block(".lc-sb-nd::before,\n.lc-sb-nd::after"), /left: 7\.75px;\s*width: 0\.5px;\s*background: var\(--lc-sb-rail\);/);
  // From 1 above the row (rows stand 1 apart) to the stop's halo, and from the halo to the row's foot; the stop's middle is 9 under the pad.
  assert.match(block(".lc-sb-nd::before"), /top: -1px;\s*height: max\(0px, calc\(var\(--lc-sb-pad\) \+ 10px - var\(--lc-sb-gap\)\)\);/);
  assert.match(block(".lc-sb-nd::after"), /top: calc\(var\(--lc-sb-pad\) \+ 9px \+ var\(--lc-sb-gap\)\);\s*bottom: 0;/);
  // The last row's ends at its stop; a fork's first row has the branch instead.
  assert.match(block(".lc-sb-ln:last-child .lc-sb-nd::after,\n.lc-sb-kids > .lc-sb-ln:first-child .lc-sb-nd::before"), /display: none;/);
  // Each stop wears a halo the size of its mark, so the line never runs through it whatever the fill.
  assert.match(block('.lc-sb-ln[data-stop="mark"]'), /--lc-sb-gap: 9px;/);
  // Off: no line; marks and the seen question's grey dot stay where they are (no row draws a hollow ring since 2026-12-12).
  assert.match(side, /data-line=\{line === "off" \? "off" : undefined\}/);
  assert.match(bare, /\.lc-sb\[data-line="off"\] \.lc-sb-nd::before,\n\.lc-sb\[data-line="off"\] \.lc-sb-nd::after,/);
  assert.ok(!css.includes('data-k="ring"') && !css.includes('data-k="dot"'), "the dead ring and dot stops are still styled");
  // The axis, the words' edge and the line's colour have one home.
  for (const v of ["--lc-sb-axis: 16px;", "--lc-sb-words: 32px;"]) assert.equal(css.split(v).length - 1, 1, `${v} is set more than once`);
});

test("Pointing at a row brings its one ··· at the title's end, and the arrow keys walk labels and rows in the order they show", () => {
  assert.match(block(".lc-sb-ln-acts"), /position: absolute;[\s\S]*opacity: 0;\s*pointer-events: none;/);
  assert.match(bare, /\.lc-sb-ln:is\(:hover, :has\(:focus-visible\)\) > \.lc-sb-ln-acts,\n\.lc-sb-ln-acts:has\(\[data-open\]\) \{\s*opacity: 1;\s*pointer-events: auto;/);
  assert.match(bare, /\.lc-sb-ln:is\(:hover, :has\(:focus-visible\), :has\(> \.lc-sb-ln-acts \[data-open\]\)\) \.lc-sb-ln-t:not\(:has\(\.lc-sb-rename\)\) \{\s*mask-image:/);
  assert.match(read("SideList.tsx"), /querySelectorAll<HTMLElement>\("\.lc-sl-pick\[tabindex\]:not\(\[tabindex='-1'\]\), \.lc-sl-fold-b, \.lc-sb-stop"\)/);
  // The open row keeps the hook F6 lands on (App.tsx AREAS).
  assert.match(read("App.tsx"), /"\.lc-sb-row\[aria-current='page'\] \.lc-sb-pick"/);
  assert.match(side, /className: "lc-sb-pick l-focus",/);
  assert.match(row, /<LineRow\s+className="lc-sb-row"\s+\{\.\.\.root\}/);
  // No time and no count on a row or a label; Settled's row in the Sessions menu keeps its count.
  assert.doesNotMatch(label, /ago|count|Num/);
  assert.match(side, /<Row title="Settled"[^\n]*end=\{putAwayAll\.settled\}/);
});

test("After you answer an ask from its card the keyboard stays on that session's row, else the next row, else The Wall, and is never taken from anywhere else", () => {
  const live = parts.slice(parts.indexOf("export function CardLive("), parts.indexOf("\n}\n", parts.indexOf("export function CardLive(")));
  assert.match(live, /if \(e\.detail === 0 \|\| document\.activeElement === el\) \{/);
  // Every session's row, on a folder's line or in three lines grouped by status.
  assert.match(live, /querySelectorAll<HTMLElement>\("\.lc-sb-row\[data-row\]"\)/);
  assert.match(live, /disabled=\{sending \|\| answerHeld\(ask\.itemId\)\}/);
  const home = side.slice(side.indexOf("const focusNext = useRef<string | string[] | null>(null);"), side.indexOf("const layout = drawn.join"));
  assert.match(home, /return !at \|\| at === document\.body \|\| Boolean\(side\?\.contains\(at\)\);/);
  assert.match(home, /const rowOf = \(id: string\) => side\.querySelector<HTMLElement>\(`\.lc-sb-row\[data-row="\$\{CSS\.escape\(id\)\}"\] \.lc-sb-pick`\);/);
  assert.match(home, /\(rowOf\(done\.threadId\) \?\? done\.after\.map\(rowOf\)\.find\(Boolean\) \?\? side\.querySelector<HTMLElement>\("\.lc-sb-wall"\)\)\?\.focus\(\);/);
  // A card and a quiet row are one part, so a session that stops being live keeps its row and the keyboard on it.
  assert.match(row, /shape=\{card \? "card" : "quiet"\}/);
  // Back to folders goes to the menu button; the foot's rows and the menu's places go to the back button.
  assert.match(side, /const backToFolders = \(\) => \(\(focusNext\.current = "\.lc-sb-vw"\), setView\("folder"\)\);/);
  assert.match(side, /const pick = \(v: PutAway\) => \(\) => \(close\(\), \(focusNext\.current = "\.lc-sb-backb"\), setView\(v\)\);/);
});

test("A fork sits under its session 16 further in, on a short branch off its parent's stop, and folds as before", () => {
  assert.match(side, /<div className="lc-sb-kids" style=\{\{ "--lc-sb-in": `\$\{\(depth \+ 1\) \* 16\}px` \} as CSSProperties\}>/);
  assert.match(block(".lc-sb-kids::before"), /left: calc\(var\(--lc-sb-axis\) - 16\.25px \+ var\(--lc-sb-in\)\);[\s\S]*border-bottom: 0\.5px solid var\(--lc-sb-rail\);\s*border-left: 0\.5px solid var\(--lc-sb-rail\);\s*border-bottom-left-radius: 10px;/);
  // The parent's line runs on past its forks to the next row.
  assert.match(block(".lc-sb-kids:not(:last-child)::after"), /background: var\(--lc-sb-rail\);/);
  assert.match(side, /const \[shutForks, , toggleForks\] = useIds\("lc:sb-shut-forks"\);/);
  assert.match(row, /data-forks=\{forks !== undefined \? "" : undefined\}/);
});

test("Only a project with a session to show, or the open session, gets a folder, every one of them in order with no cap and no row for the rest", () => {
  const now2 = 1_000_000;
  const ts = [
    t("a1", { projectId: "a", updatedAt: 5 }),
    t("b1", { projectId: "b", done: true }),
    t("b2", { projectId: "b", snoozedUntil: now2 + 3600_000 }),
    t("b3", { projectId: "b", archived: true }),
    t("c1", { projectId: "c", pinned: true }),
    t("d1", { projectId: "d", group: "g1" }),
    t("e1", { projectId: "e", done: true }),
  ];
  // Snoozed or archived only, or none at all: not listed. Pinned or in a group: shown there, not as a folder. A settled one lists
  // its project (2026-12-12): it sits on the folder's settled line.
  assert.deepEqual(listedProjects(["a", "b", "c", "d", "e", "empty"], ts, { now: now2, groups: new Set(["g1"]) }), ["a", "b", "e"]);
  // Holding the open session lists it, whatever else it holds.
  assert.deepEqual(listedProjects(["a", "e"], ts, { now: now2, current: "e1" }), ["a", "e"]);
  // A group that is gone does not hide a session: its project lists it.
  assert.deepEqual(listedProjects(["d"], ts, { now: now2, groups: new Set() }), ["d"]);
  // No cap: ten folders with sessions are all listed, in the order given.
  const ten = Array.from({ length: 10 }, (_, i) => `p${i}`);
  assert.deepEqual(listedProjects(ten, ten.map((id) => t(`${id}-s`, { projectId: id })), { now: now2 }), ten);
  // The order: a live folder first, then by when it was last used.
  const order = folderOrder([f("old", 10), f("live-old", 5, true), f("new", 40), f("live-new", 30, true)]);
  assert.deepEqual(order.map((x) => x.id), ["live-new", "live-old", "new", "old"]);
  assert.equal(lastUsed([t("a", { updatedAt: 5 }), t("b", { updatedAt: 9, done: true }), t("c", { updatedAt: 20, archived: true })]), 9);
  assert.equal(lastUsed([]), null);
  assert.match(side, /const order = folderOrder\(facts\.filter\(\(f\) => listed\.has\(f\.id\)\)\.map\(\(f\) => \(first \? f : \{ \.\.\.f, live: false \}\)\)\);\s*return \{ shown: hold\(order, \(f\) => f\.id, "folders"\), none: sec\.get\(""\) \};/);
  assert.match(side, /listedProjects\(own\.map\(\(p\) => p\.id\), threads, \{ now, current, groups: new Set\(groups\.map\(\(g\) => g\.id\)\) \}\)/);
  const folders = side.slice(side.indexOf('{view === "folder" && groupBy === "folder" && ('), side.indexOf('{view === "addons" && onAddons && ('));
  const seq = ["{pinned()}", "{groupBlocks()}", "{folders.shown.map(projectFolder)}", "{(folders.none || settledBy.has(\"\")) &&"];
  // Code's folders leave designs to Liner Design (2026-12-03): no Designs folder.
  assert.doesNotMatch(folders, /folders\.designs|name: "Designs"/, "Code's list still draws a Designs folder");
  for (let i = 1; i < seq.length; i++) assert.ok(folders.indexOf(seq[i - 1]) >= 0 && folders.indexOf(seq[i - 1]) < folders.indexOf(seq[i]), `${seq[i - 1]} isn't before ${seq[i]}`);
});

test("No row stands for folders not shown: the more-folders row, lc:sb-more, the cap and their styles are gone, and an empty project folder's line with them", () => {
  const all = side + read("side-folders.ts") + parts;
  assert.doesNotMatch(all, /lc:sb-more|moreFolders|folders\.more|SHOWN_FOLDERS|shownFolders|more folder|lc-sb-mr\b/);
  assert.doesNotMatch(css, /\.lc-sb-mr\b|\.lc-sb-ln-none\b/);
  assert.doesNotMatch(side, /lc-sb-ln-none/);
  // With nothing to show the list says so, with the New chat button.
  assert.match(side, /none\(<I\.compose size=\{16\} \/>, "No sessions yet", "A session you start shows up here\.", \{ label: "New chat", onClick: \(\) => onNew\(\) \}\);/);
  assert.doesNotMatch(side, /"Nothing open"/);
});

/* ---------- 5. Grouped by status ---------- */

test("Grouped by status there are no folders and no line: one flat list under The Wall's headings, live first, then pinned, then the rest, each row naming its project on its first line", () => {
  const ask = t("ask", { status: "waiting", unread: true });
  const run = t("run", { status: "running" });
  const idle = t("idle");
  const pin = t("pin", { pinned: true });
  const grouped = t("grouped", { group: "g1" });
  const gone = t("gone", { done: true });
  const snz = t("snz", { snoozedUntil: now + 3600_000 });
  const boxed = t("boxed", { archived: true });
  assert.deepEqual(flatOrder([idle, pin, run, grouped, ask, gone, snz, boxed], now).map((x) => x.id), ["ask", "run", "pin", "idle", "grouped"]);
  assert.match(side, /<section key=\{b\.kind\} className="lc-sb-rows" data-flat data-band=\{b\.kind\} aria-label=\{b\.name\}>\s*<h3 className="lc-sb-bh">\{b\.name\}<\/h3>\s*\{b\.list\.map\(\(t\) => row\(t, place\(t\), "loose"\)\)\}/);
  assert.doesNotMatch(side, /block\("Pinned"|block\("Open"|looseOf/);
  // Every row says its words or where it runs (as everywhere), in three lines since 2026-12-05 with its project's name on the first
  // (polish-b-status-rows.test.ts); Code's rows no longer name it at a line's end. Liner Design's and Security's still do.
  assert.match(row, /const second = card \? words : where \? undefined : /);
  assert.doesNotMatch(row, /lc-sb-ln-pj/);
  assert.match(bare, /\.lc-sb:is\(\[data-tile="folder"\], \[data-tile="none"\]\) \.lc-sb-ln-pj > \.lc-sb-ln-pn \{\s*display: block;/);
  // No line in it.
  assert.match(bare, /\.lc-sb-rows\[data-flat\] \.lc-sb-nd::before,\n\.lc-sb-rows\[data-flat\] \.lc-sb-nd::after/);
  assert.match(side, /folder: groupBy === "status" \? flat\.length :/);
});

/* ---------- 6. The foot ---------- */

test("Add-ons lives in the top nav strip below The Wall, and Code's list has no Settled row at its foot", () => {
  const places = side.slice(side.indexOf('<div className="lc-sb-places">'), side.indexOf('<div className="lc-sb-lrow">'));
  assert.ok(places.indexOf("<span>The Wall</span>") > 0 && places.indexOf("<span>The Wall</span>") < places.indexOf("<span>Add-ons</span>"), "Add-ons isn't below The Wall in the top nav strip");
  assert.match(places, /\{onAddons && face !== "security" && \(\s*<button type="button" className="lc-sb-place l-focus" aria-current=\{view === "addons" \|\| addonsOn \? "page" : undefined\}[^\n]*onClick=\{openAddons\}>\s*<N\.puzzle size=\{14\} \/>\s*<span>Add-ons<\/span>/);
  assert.match(side, /const openAddons = \(\) => \(!ownApps \? onAddons\?\.\(\) : view === "addons" \? backToFolders\(\) : \(\(focusNext\.current = "\.lc-sb-backb"\), setView\("addons"\)\)\);/);
  // A stored "addons" from before still opens the list.
  assert.match(side, /useStored<View>\("lc:sb-list", "folder", \["folder", "addons", "snoozed", "settled", "archive"\]\)/);
  // Settled left the foot (2026-12-03): it opens from the Sessions menu.
  assert.doesNotMatch(side, /lc-sb-feet|lc-sb-fset/, "Settled still has a row at the list's foot");
});

/* ---------- What stays ---------- */

test("A folder's icon is its initials, the usual folder icon or nothing, and a project's hue still colours its tile with nothing drawn behind the head", () => {
  assert.match(side, /useStored<"letters" \| "folder" \| "none">\("lc:sb-tile", "letters", \["letters", "folder", "none"\]\)/);
  assert.match(side, /data-tile=\{tiles === "letters" \? undefined : tiles\}/);
  for (const [title, v] of [["Initials", "letters"], ["Folder", "folder"], ["None", "none"]]) assert.ok(side.includes(`<Row title="${title}" keepIcon on={tiles === "${v}"} onPick={() => (close(), setTiles("${v}"))} />`), `the menu has no ${title}`);
  assert.match(css, /\.lc-sb\[data-tile="none"\] \.lc-sb-fd-tile,\s*\.lc-sb\[data-tile="none"\] \.lc-sl-place > \.lc-crumb-tile \{\s*display: none;/);
  assert.match(parts, /<span className="lc-tile-l">\{id \? tileLetters\(name\) : "–"\}<\/span>[\s\S]{0,220}<I\.folder size=\{16\} className="lc-tile-f" \/>/);
  assert.match(side, /tile: <ProjectTile id=\{`group:\$\{g\.id\}`\} name=\{g\.name\} neutral \/>,/);
  for (const id of ["p1", "foreshore", "liner-code"]) {
    assert.ok((TINT_HUES as readonly number[]).includes(projectHue(id)));
    assert.ok(projectTint(id).endsWith(` ${projectHue(id)})`));
  }
  assert.doesNotMatch(side, /data-dots|--lc-sb-hue/);
});

test("No text in the left tab's block uses the fifth ink, which is for marks and rules only", () => {
  const part = bare.slice(bare.search(/\.lc-sb \{\s*--lc-sb-axis/), bare.indexOf(".lc-sb-feet {"));
  assert.ok(part.length > 1000, "the left tab's block isn't found");
  for (const m of part.matchAll(/(^|\n)([^{}\n][^{}]*?) \{([^}]*)\}/g)) assert.doesNotMatch(m[3], /(^|\s)color: var\(--l-ink-5\)/, `"${m[2].trim()}" sets text in the fifth ink`);
});

/* ---------- The fix round after the review (2026-11-29) ---------- */

test("A fold gives the keyboard back to that folder's label if it is drawn anew, only while it had nowhere else to be", () => {
  const fold = side.slice(side.indexOf("const foldProject = "), side.indexOf("/** Whether a folder shows open now"));
  assert.match(fold, /focusNext\.current = `\.lc-sb-fd\[data-fd="\$\{CSS\.escape\(id\)\}"\] > \.lc-sb-fd-h > \.lc-sb-fd-b`;/);
  assert.match(side, /data-fd=\{f\.id\}/);
  assert.match(side, /if \(to && side && homeless\(\)\) for \(const sel of Array\.isArray\(to\) \? to : \[to\]\) \{/);
});

test("A row React moves keeps the keyboard: the last focused row is put back when focus fell to nowhere, and never taken from outside the sidebar", () => {
  const home = side.slice(side.indexOf("const lastRow = useRef<string | null>(null);"), side.indexOf("const layout = drawn.join"));
  assert.match(home, /side\.addEventListener\("focusin", into\);/);
  // A blur to somewhere real lets it go; one from a row taken out of the page keeps it.
  assert.match(home, /const out = \(e: FocusEvent\) => \(e\.target as Node\)\.isConnected && !side\.contains\(e\.relatedTarget as Node \| null\) && \(lastRow\.current = null\);/);
  assert.match(home, /const gone = document\.activeElement === document\.body \|\| !document\.activeElement;/);
  assert.match(home, /if \(side && gone && lastRow\.current\) side\.querySelector<HTMLElement>\(`\.lc-sb-row\[data-row="\$\{CSS\.escape\(lastRow\.current\)\}"\] \.lc-sb-pick`\)\?\.focus\(\{ preventScroll: true \}\);/);
});

test("A question's choices wrap inside the card, and a long one is cut short rather than run past it", () => {
  assert.match(block(".lc-sb-go"), /flex-wrap: wrap;/);
  const bt = block(".lc-sb-bt");
  assert.match(bt, /flex: 0 1 auto;/);
  assert.match(bt, /min-width: 0;/);
  assert.match(bt, /max-width: 100%;/);
  assert.match(bt, /overflow: hidden;/);
  assert.match(bt, /text-overflow: ellipsis;/);
  assert.match(bt, /white-space: nowrap;/);
});

test("The released build's choices carry over once: its status list groups by status, and the folders it folded stay folded", () => {
  const store = (init: Record<string, string>) => {
    const m = new Map(Object.entries(init));
    return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  const old = store({ "lc:sb-list": "status", "lc:sb-shut": JSON.stringify(["p1", "@pinned", 3]) });
  seedFromBefore(old);
  assert.equal(old.m.get("lc:sb-group"), "status");
  assert.deepEqual(JSON.parse(old.m.get("lc:sb-folded")!), ["p1", "@pinned"]);
  // Never over a choice made since.
  const later = store({ "lc:sb-list": "status", "lc:sb-group": "folder", "lc:sb-shut": '["p1"]', "lc:sb-folded": '["p2"]' });
  seedFromBefore(later);
  assert.equal(later.m.get("lc:sb-group"), "folder");
  assert.equal(later.m.get("lc:sb-folded"), '["p2"]');
  // Nothing kept, nothing written; a broken list is left alone.
  const none = store({ "lc:sb-shut": "{oops" });
  seedFromBefore(none);
  assert.equal(none.m.has("lc:sb-group") || none.m.has("lc:sb-folded"), false);
  // Read before the stored choices are.
  assert.ok(side.indexOf("seedFromBefore(localStorage);") > 0 && side.indexOf("seedFromBefore(localStorage);") < side.indexOf('useStored<View>("lc:sb-list"'));
  assert.doesNotMatch(side, /By status is gone/);
});

test("A folded folder builds none of its rows", () => {
  // Its settled line and the settled rows under it too (2026-12-12): both are built only while the folder is open.
  assert.match(side, /\{!open \? null : f\.top\.length \? f\.top\.map\(\(t\) => branch\(t\)\) : !f\.settled\?\.list\.length && f\.empty\}/);
  assert.match(side, /\{open && f\.settled && f\.settled\.list\.length > 0 && settledLine\(/);
});

test("Any row you point at, live or quiet, shows it by the same wash and no ring", () => {
  assert.match(bare, /@media \(hover: hover\) \{\s*\.lc-sb-ln:not\(\[data-current\]\):hover \{\s*background: var\(--l-wash\);\s*\}/);
});

test("A press beside a card's buttons opens the session, a press on a button never does, and the menu button's spoken name starts with its word", () => {
  assert.match(lineRow, /onClick=\{\(e: MouseEvent<HTMLDivElement>\) => !\(e\.target as HTMLElement\)\.closest\("button, input, a, \.lc-sb-ln-p"\) && pick\?\.onClick\?\.\(e\)\}/);
  assert.match(side, /label="Sessions: switch between active, settled, snoozed and archived sessions"/);
});

test("Nothing dead is left: no rule for a markup that is gone, and no quiet mark a quiet row never reaches", () => {
  assert.doesNotMatch(css, /\.lc-sb-nend\b/);
  assert.ok(!QUIET_MARKS.has("working") && !QUIET_MARKS.has("needs"), "working and needs are always cards");
  assert.equal(css.includes(".lc-sb-kids > .lc-sl-row") || css.includes(".lc-sb-kids + .lc-sl-row"), false);
});


test("A quiet row with files left to review or a pull request shows where it runs with its icon, the pull request's number and its model's mark alone at its right end, not how many files or the tool", () => {
  // The words a row had: files to review (strong) and a pull request's say where it runs; a question, a block, Stopped stay words.
  const done = t("d", { turns: 2 });
  assert.equal(saysPlace(done, { text: "5 files to review", tone: "strong" }, { busy: false }), true);
  assert.equal(saysPlace(done, { text: "Open, checks passed", tone: "ok", pr: true }, { busy: false }), true);
  assert.equal(saysPlace(t("q", { turns: 2, status: "waiting" }), { text: "Which one?", asks: true }, { busy: false }), false);
  assert.equal(saysPlace(t("r", { turns: 2, status: "waiting", held: "review" }), { text: "Reviewer blocked it" }, { busy: false }), false);
  assert.equal(saysPlace(done, { text: "Finished" }, { busy: false }), true);
  // Where it runs: the app that started it (Grok Bot) first, then its own worktree's branch, then this computer by its name.
  assert.deepEqual(rowPlace(t("a", { startedBy: { appId: "grok", name: "Grok Bot", kind: "grokbot" }, worktree: { branch: "fix" } as Thread["worktree"] })), { kind: "app", name: "Grok Bot" });
  assert.deepEqual(rowPlace(t("b", { worktree: { branch: "fix-slider" } as Thread["worktree"] })), { kind: "branch", name: "fix-slider" });
  assert.deepEqual(rowPlace(t("c")), { kind: "local", name: "This Mac" });
  // The row draws them in the words' place, and only on a quiet row.
  // The model as its maker's mark alone, never the tool's ("Claude Code", "OpenCode"): its name ("Opus 5.5", "DeepSeek V4") is spoken and in the tip, not written on the row.
  assert.match(row, /const facts = where \? <RowFacts t=\{t\} mark=\{markOf\(on\.ref\)\} model=\{modelLabel\(on\.ref, providers\)\} tool=\{providerLabel\(on\.ref, providers\)\} \/> : undefined;/);
  const facts = side.slice(side.indexOf("function RowFacts("), side.indexOf("\n}\n", side.indexOf("function RowFacts(")));
  assert.match(facts, /<span className="lc-sb-ln-fact lc-sb-ln-who" role="img" aria-label=\{model\}[^>]*>\s*<ModelMark kind=\{mark\} size=\{12\} \/>\s*<\/span>/);
  // The mark is the row's last fact, at its right end, after where it runs and the pull request's number (the owner, 2026-12-04).
  assert.ok(facts.indexOf("lc-sb-ln-who") > facts.indexOf("data-k={place.kind}") && facts.indexOf("lc-sb-ln-who") > facts.indexOf("lc-sb-ln-pr"), "the model's mark isn't the row's last fact");
  assert.match(css, /\.lc-sb-ln-who \{[^}]*margin-left: auto;/, "the model's mark isn't pushed to the row's end");
  assert.match(css, /\.lc-sb-ln-pr \+ \.lc-sb-ln-who \{\s*margin-left: 0;/, "the mark doesn't sit beside the pull request's number");
  assert.doesNotMatch(facts, /<span>\{(model|tool)\}<\/span>/, "the row writes the model's or the tool's name beside the mark");
  // Where it runs leads with its own icon (the owner, 2026-12-05); the pull request is the mockup's chip at the row's end, its
  // open or merged mark before its number (lit sheets, 2026-12-12), and no other fact draws an icon.
  assert.match(facts, /<span className="lc-sb-ln-fact" data-k=\{place\.kind\}[^>]*>\s*<PlaceIcon place=\{place\} \/>\s*<span>\{place\.name\}<\/span>/);
  assert.doesNotMatch(facts.replace('{pr.num === "merged" ? <I.merge size={12} /> : <I.pr size={12} />}', ""), /<I\.|<N\.|<AppLogo/, "a fact draws an icon besides where it runs, the pull request and the model");
  assert.match(css, /\.lc-sb-ln-pr \{[^}]*margin-left: auto;/);
  assert.match(lineRow, /\{facts !== undefined \? \(\s*<span className="lc-sb-ln-f">\{facts\}<\/span>/);
  assert.doesNotMatch(lineRow.slice(lineRow.indexOf("lc-sb-ln-f")), /to review/);
});
