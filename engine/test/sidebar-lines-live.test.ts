/*
  Code's left tab in lines with live sessions (2026-11-29, the owner's "ok this are good. build it" on the fused mockup): one
  Search field with New at its end; one "Folders" menu button over the list; no sections on top; each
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
import { agentsWorking, cardsOf, flatOrder, flipFolder, folderOrder, folderShown, folderSort, foldedMark, lastUsed, liveNow, QUIET_MARKS, listedProjects, seedFromBefore, stepWords, type FolderFacts } from "../../ui/src/app/side-folders.ts";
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

test("The place's own new thing is one row over its list, 36 high, that never scrolls away, and no key cap is drawn until the key is held", () => {
  // The pill and its round neighbours went with the rail (2026-12-22): the Library is in the rail, Add-ons in your menu.
  assert.match(side, /<button type="button" className="lc-new l-focus"[\s\S]{0,260}\{NEW_ICON\[at\]\}\s*<span>\{NEW_NAME\[at\]\}<\/span>/);
  assert.match(read("rail.css"), /\n\.lc-new \{[^}]*flex: none;[^}]*height: 36px;/);
  assert.doesNotMatch(side + read("rail.css"), /lc-sb-kcap|<Kbd>/, "a key cap is still drawn");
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

test("The Sessions header splits scope (Active, Settled, Snoozed, Archive, Carry on) from display options (···) with no duplicate session filter, and Add a project is its last", () => {
  const lrow = side.slice(side.indexOf('<div className="lc-sb-lrow" data-k="sessions">'), side.indexOf("<CarryOn "));
  assert.match(lrow, /triggerClass="lc-sb-vw"/);
  assert.match(lrow, /trigger=\{\s*<>\s*<span>Sessions<\/span>\s*<I\.chevD size=\{12\} \/>/);
  assert.match(lrow, /triggerClass="lc-ib lc-sb-lopt"/);
  const order = ['<Row title="Active sessions"', '<Row title="Settled"', '<Row title="Snoozed"', '<Row title="Archived"', 'title="Carry on"', // The ··· menu's rows, each choice in a side list beside its row.
    '<SubMenu title="Group by"', 'title={GROUP_WORD[g]}', '<SubMenu title="Sort by"', '<Row title="Needs you first"', '<SubMenu title="Look"', 'title={LOOK_WORD[l]}', '<Row title="New group"', '<Row title="Add a project"'];
  for (let i = 1; i < order.length; i++) assert.ok(lrow.indexOf(order[i - 1]) >= 0 && lrow.indexOf(order[i - 1]) < lrow.indexOf(order[i]), `${order[i - 1]} isn't before ${order[i]}`);
  assert.doesNotMatch(lrow, /Filter the list/, "a duplicate session filter is still in the Sessions header");
  assert.doesNotMatch(side, /lc-sb-filter/, "a separate session filter field is still drawn in Code's sidebar");
  // No line down a folder, so its switches are gone; Add a project is in the ··· and the + beside it went (the rail, 2026-12-22).
  assert.doesNotMatch(side, /Line down each folder|State mark on the line|setLine\(|setMarkAt\(/);
  assert.doesNotMatch(lrow, /aria-label="Add a project"/);
  assert.doesNotMatch(side, /lc-sb-tab\b|lc-sb-tabs|lc-sb-lmore|lc-sb-ladd/);
  // Carry on's hidden opener stays, and its panel's keyboard goes back to the Sessions button.
  assert.match(side, /<\/Pop>\s*<\/>\s*\)\}\s*<CarryOn /);
  assert.match(read("CarryOn.tsx"), /side\(\)\?\.querySelector<HTMLElement>\("\.lc-sb-vw"\)/);
  // In a place, the row is its back row: "‹ Settled 12".
  assert.match(lrow, /\{away \? \(\s*<div className="lc-sb-lab lc-sb-back">/);
  assert.match(lrow, /\{\(away === "settled" \|\| away === "snoozed"\) && <em>\{away === "settled" \? byBucket\.settled\.length : byBucket\.snoozed\.length\}<\/em>\}/);
  assert.match(side, /const PUT_AWAY: Record<PutAway, string> = \{ snoozed: "Snoozed", settled: "Settled", archive: "Archived" \};/);
});

/* ---------- 4. Grouped by folder ---------- */

test("A folder's label is one line: its name at 13/600 in the project's own colour where the rows' titles start, folded one sign and a chevron, and its buttons in their place under the pointer", () => {
  // Its icon has a column of its own, its middle 16 in, and names and titles share one edge, 32 in; an open project draws no chevron.
  assert.match(label, /<span className="lc-sb-fd-tile">\{tile\}<\/span>\s*<span className="lc-sb-fd-n">\{name\}<\/span>\s*\{!open && mark && <span className="lc-sb-fd-mk">\{mark\}<\/span>\}\s*\{!open && <I\.chevR size=\{12\} \/>\}/);
  assert.match(label, /className="lc-sb-fd-b lc-sb-stop l-focus" data-tint=\{tint \? "" : undefined\}/);
  assert.match(block(".lc-sb-fd-b"), /gap: 8px;[\s\S]*height: 32px;[\s\S]*padding: 0 8px;[\s\S]*color: var\(--l-ink-3\);/);
  assert.match(block(".lc-sb-fd-tile"), /width: 16px;/);
  assert.match(block(".lc-sb-ln-p"), /calc\(var\(--lc-sb-x\) \+ var\(--lc-sb-in, 0px\)\)/);
  assert.match(block(".lc-sb-fd-n"), /font-size: var\(--lc-t-ui\);\s*font-weight: 600;/);
  assert.match(side, /tint: x\.id === DESIGNS \? DESIGNS_TINT : x\.id \? projectTint\(x\.id\) : NO_PROJECT_TINT,/);
  // Its buttons lie over the label and show for the pointer and the keyboard, the folded sign and the chevron giving way to them.
  assert.match(block(".lc-sb-fd-acts"), /position: absolute;[\s\S]*opacity: 0;\s*pointer-events: none;/);
  assert.match(bare, /:has\(> \.lc-sb-fd-acts\) > \.lc-sb-fd-b > :is\(\.lc-sb-fd-mk, svg\) \{\s*display: none;/);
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
  // Drawn as the sign its session's row has (the rail, 2026-12-22).
  assert.match(side, /mark=\{m \? <SideSign state=\{m\.state\} \/> : undefined\}/);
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

test("Inside a folder what needs you comes first, then what works, then the rest; what needs you or works is live, pinned or in a group too, and nothing put away is", () => {
  const ask = t("ask", { status: "waiting", unread: true });
  const runs = t("runs", { status: "running" });
  const agents = t("agents", { agentsAtWork: 2 });
  const done = t("done");
  assert.deepEqual(folderSort([done, runs, ask, agents], now).map((x) => x.id), ["ask", "runs", "agents", "done"]);
  // One row whatever its state since the rail (2026-12-22): live says only what stays out from behind Show N more, and which project floats up.
  assert.equal(liveNow(ask, now), true);
  assert.equal(liveNow(runs, now), true);
  assert.equal(liveNow(t("fresh", { unread: true }), now), true, "finished and not read yet");
  assert.equal(liveNow(t("q", { status: "waiting", unread: false }), now), true, "a question you have seen still waits on you");
  assert.equal(liveNow(done, now), false);
  assert.equal(liveNow(t("ready", { pr: pr("OPEN", "passed") }), now), false);
  assert.equal(liveNow(t("n", { turns: 0 }), now), false, "never started");
  // Live is every session that needs you, then to every one that works, pinned or in a group too, and never to one put away.
  const { needs, working } = cardsOf([ask, runs, t("pin", { status: "error", pinned: true }), t("g", { status: "running", group: "g1" }), t("snz", { status: "waiting", snoozedUntil: now + 3600_000 }), t("set", { status: "running", done: true }), t("arc", { status: "waiting", archived: true })], now);
  assert.deepEqual(needs.map((x) => x.id), ["ask", "pin"]);
  assert.deepEqual(working.map((x) => x.id), ["runs", "g"]);
  assert.equal(liveNow(t("arc", { status: "running", archived: true }), now), false);
});

test("A team's row counts its workers at work alone, never its lead or one still queued, and says nothing of agents while only the lead works", () => {
  const team = { enabled: true } as Thread["swarm"];
  // Four of its rows run on the timeline (the lead's own and a queued one among them), and two workers work.
  assert.equal(agentsWorking(t("team", { swarm: team, agentsAtWork: 2 }), () => 4), 2);
  assert.equal(agentsWorking(t("lead", { swarm: team, status: "running" }), () => 1), 0, "the lead was counted as an agent of its own");
  // Plain agents, and a session whose team is off, count as they did: whichever knows of more.
  assert.equal(agentsWorking(t("plain", { agentsAtWork: 1 }), () => 3), 3);
  assert.equal(agentsWorking(t("plain", { agentsAtWork: 2 }), () => 0), 2);
  assert.equal(agentsWorking(t("off", { swarm: { enabled: false } as Thread["swarm"] }), () => 2), 2);
  assert.match(side, /\$\{t\.id\}=\$\{agentsWorking\(t, \(\) => itemsWhere\(s, t\.id, isSubagent\)/);
  // A sidekick is taken off the count it is in, and a team's count never had it.
  assert.match(side, /pair=\{Boolean\(sent\.get\(t\.id\) && !isSwarm\(t\) && pairOf\(/);
  // With none to count the row says what the session does, or Working, as any other.
  assert.match(read("SideList.tsx"), /if \(agents > 0 && t\.status === "running"[\s\S]*?const doing = t\.status === "running" \? t\.doing\?\.text \|\| "Working" : "Working";\s*return \{ text: agents > 0 \? [^\n]* : doing \};/);
});

// A row ends with one sign for its state, never a stop in a column before it (the rail, 2026-12-22): calm-marks-and-sidebar.test.ts and rail.test.ts.

test("A live session is a row like any other, with no fill, ring or border of its own, and what it asks is answered under its words", () => {
  // The owner, 2026-12-03: the same two lines whether a session is live or not, and no border even when it ran into a problem.
  assert.doesNotMatch(bare + parts + side, /data-live/, "a live row has a look of its own");
  // Its answers (CardLive) sit outside the pick, so its buttons are never inside the control that opens the row, and only while it asks.
  assert.ok(lineRow.indexOf("{third}") > lineRow.indexOf("</div>"), "the answers are inside the pick");
  assert.match(row, /third=\{asksNow \? <CardLive t=\{t\} appAsk=\{appAsk\} title=\{t\.title \|\| "New session"\} arrives=\{wasHere\.current\} \/> : undefined\}/);
  assert.match(row, /const asksNow = Boolean\(appAsk\) \|\| \(!busy && !t\.archived && waitsOnYou\(t, now\) && t\.status === "waiting"\);/);
  const live = parts.slice(parts.indexOf("export function CardLive("), parts.indexOf("\n}\n", parts.indexOf("export function CardLive(")));
  assert.match(live, /const ask = useCardAsk\(t, appAsk\);/);
  assert.match(live, /data-kind=\{c\.primary \? "accent" : ask\.kind !== "question" \? "ghost" : undefined\}/);
  assert.equal(stepWords({ done: 2, current: 2, total: 5 }), "Step 3 of 5");
  assert.equal(stepWords({ done: 2, current: null, total: 5 }), "Step 3 of 5");
  assert.equal(stepWords({ done: 5, current: null, total: 5 }), "Step 5 of 5");
  assert.match(lineRow, /<div \{\.\.\.pick\} className=\{cx\("lc-sb-ln-p lc-sb-stop", pick\?\.className\)\} onKeyDown=\{keysThen\(pick\)\}>\s*\{project && !far && \(/);
});

test("The open session is a plain fill where it stands, with no ring or lift, joined to nothing, and its working mark keeps moving", () => {
  assert.match(block(".lc-sb-ln[data-current]"), /background: var\(--lc-plate\);/);
  assert.match(block(".lc-sb-ln"), /border-radius: var\(--lc-r-row\);/);
  assert.doesNotMatch(css, /--lc-sb-open-ring/, "the open row still has a ring and a lift");
  // Nothing of the list reaches the sheet: no right overhang, no join.
  assert.doesNotMatch(bare, /\.lc-sb-ln[^{]*\{[^}]*right: -\d/);
  // Its sign moves while it works, as any other's (held, it read as the work paused: the owner, 2026-12-02).
  assert.doesNotMatch(row, /still=/, "the open session's mark is held still, so it reads as paused");
  assert.doesNotMatch(read("icons.tsx"), /\bstill\?: boolean/, "a working mark can be held still again");
  assert.doesNotMatch(css, /lc-sb-blink/);
});

test("No line runs down a project and no state's mark stands in a column before its rows: the sign is inside the last line, right before its words", () => {
  assert.match(lineRow, /<span className="lc-sb-ln-s">\s*\{sign && <span className="lc-sb-ln-sg">\{sign\}<\/span>\}\s*<span ref=\{line\} className="lc-sb-ln-w" data-tone=\{tone\}>/);
  assert.doesNotMatch(bare, /--lc-sb-rail|--lc-sb-gap|--lc-sb-axis|--lc-sb-words|\.lc-sb-nd\b|\.lc-sb-kids::before|\.lc-sb-kids::after|data-line\b|data-mark/);
  assert.doesNotMatch(side + parts, /data-line=|data-mark=|lc-sb-nd/);
});

test("Pointing at a row brings its one ··· in the place of its time, and the arrow keys walk the labels, rows and Show N more in the order they show", () => {
  assert.match(block(".lc-sb-ln-acts"), /position: absolute;[\s\S]*opacity: 0;\s*pointer-events: none;/);
  assert.match(bare, /\.lc-sb-ln:is\(:hover, :has\(:focus-visible\)\) > \.lc-sb-ln-acts,\n\.lc-sb-ln-acts:has\(\[data-open\]\) \{\s*opacity: 1;\s*pointer-events: auto;/);
  // The time gives way to it, only on a row that has a button, and the title is never touched.
  assert.match(bare, /\.lc-sb-ln:has\(> \.lc-sb-ln-acts\):is\(:hover, :has\(:focus-visible\), :has\(> \.lc-sb-ln-acts \[data-open\]\)\) \.lc-sb-ln-at \{\s*opacity: 0;/);
  assert.match(read("SideList.tsx"), /querySelectorAll<HTMLElement>\("\.lc-sb-stop"\)/);
  assert.match(side, /className="lc-sb-more lc-sb-stop l-focus"[^\n]*onKeyDown=\{listArrows\}/);
  // A bot's row is a stop of the same walk, inside the same list.
  assert.match(read("bots/BotList.tsx"), /className="lc-sb-bot lc-sb-stop l-focus"[\s\S]*?onKeyDown=\{listArrows\}/);
  // The open row keeps the hook F6 lands on (App.tsx AREAS).
  assert.match(read("App.tsx"), /"\.lc-sb-row\[aria-current='page'\] \.lc-sb-pick"/);
  assert.match(side, /className: "lc-sb-pick l-focus",/);
  assert.match(row, /<LineRow\s+className="lc-sb-row"\s+\{\.\.\.root\}/);
  // No time and no count on a label; Settled's row in the Sessions menu keeps its count.
  assert.doesNotMatch(label, /ago|count|Num/);
  assert.match(side, /<Row title="Settled"[^\n]*end=\{putAwayAll\.settled\}/);
});

test("After you answer an ask from its card the keyboard stays on that session's row, else the next row, else New on top, and is never taken from anywhere else", () => {
  const live = parts.slice(parts.indexOf("export function CardLive("), parts.indexOf("\n}\n", parts.indexOf("export function CardLive(")));
  assert.match(live, /if \(e\.detail === 0 \|\| document\.activeElement === el\) \{/);
  // Every session's row, on a folder's line or in three lines grouped by status.
  assert.match(live, /querySelectorAll<HTMLElement>\("\.lc-sb-row\[data-row\]"\)/);
  assert.match(live, /disabled=\{sending \|\| answerHeld\(ask\.itemId\)\}/);
  const home = side.slice(side.indexOf("const focusNext = useRef<string | string[] | null>(null);"), side.indexOf("const layout = drawn.join"));
  assert.match(home, /return !at \|\| at === document\.body \|\| Boolean\(side\?\.contains\(at\)\);/);
  assert.match(home, /const rowOf = \(id: string\) => side\.querySelector<HTMLElement>\(`\.lc-sb-row\[data-row="\$\{CSS\.escape\(id\)\}"\] \.lc-sb-pick`\);/);
  assert.match(home, /\(rowOf\(done\.threadId\) \?\? done\.after\.map\(rowOf\)\.find\(Boolean\) \?\? side\.querySelector<HTMLElement>\("\.lc-new"\)\)\?\.focus\(\);/);
  // One part whatever its state, so a session that stops being live keeps its row and the keyboard on it.
  assert.equal(row.split(/<LineRow\s/).length - 1, 1);
  // Back to folders goes to the menu button; the foot's rows and the menu's places go to the back button.
  assert.match(side, /const backToFolders = \(\) => \(\(focusNext\.current = "\.lc-sb-vw"\), setView\("folder"\)\);/);
  assert.match(side, /const pick = \(v: PutAway\) => \(\) => \(close\(\), \(focusNext\.current = "\.lc-sb-backb"\), setView\(v\)\);/);
});

test("A fork sits under its session 16 further in, with no branch drawn, and folds as before", () => {
  assert.match(side, /<div className="lc-sb-kids" style=\{\{ "--lc-sb-in": `\$\{\(depth \+ 1\) \* 16\}px` \} as CSSProperties\}>/);
  // Its words move 16 in by --lc-sb-in, and its answers with them; no line or branch is drawn.
  assert.match(block(".lc-sb-ln-p"), /calc\(var\(--lc-sb-x\) \+ var\(--lc-sb-in, 0px\)\)/);
  assert.match(block(".lc-sb-go"), /calc\(var\(--lc-sb-x\) \+ var\(--lc-sb-in, 0px\)\)/);
  assert.doesNotMatch(bare, /\.lc-sb-kids::before|\.lc-sb-kids:not\(:last-child\)::after/);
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
  // Settled, snoozed or archived only, or none at all: not listed (settled ones are in the Settled place alone since 2026-12-15).
  // Pinned or in a group: shown there, not as a folder.
  assert.deepEqual(listedProjects(["a", "b", "c", "d", "e", "empty"], ts, { now: now2, groups: new Set(["g1"]) }), ["a"]);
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
  assert.match(side, /const order = folderOrder\(facts\.filter\(\(f\) => listed\.has\(f\.id\)\)\.map\(\(f\) => \(first \? f : \{ \.\.\.f, live: false \}\)\)\);\s*return \{ shown: hold\(order, \(f\) => f\.id, "folders"\), none: tree\.section\(""\) \};/);
  assert.match(side, /listedProjects\(own\.map\(\(p\) => p\.id\), threads, \{ now, current, groups: new Set\(groups\.map\(\(g\) => g\.id\)\) \}\)/);
  const folders = side.slice(side.indexOf('{view === "folder" && groupBy === "folder" && ('), side.indexOf('{view === "addons" && onAddons && ('));
  const seq = ["{pinned()}", "{groupBlocks()}", "{folders.shown.map(projectFolder)}", "{folders.none && projectFolder("];
  // Code's folders leave designs to Liner Design (2026-12-03): no Designs folder.
  assert.doesNotMatch(folders, /folders\.designs|name: "Designs"/, "Code's list still draws a Designs folder");
  for (let i = 1; i < seq.length; i++) assert.ok(folders.indexOf(seq[i - 1]) >= 0 && folders.indexOf(seq[i - 1]) < folders.indexOf(seq[i]), `${seq[i - 1]} isn't before ${seq[i]}`);
});

test("No row stands for folders not shown: the more-folders row, lc:sb-more, the cap and their styles are gone, and an empty project folder's line with them", () => {
  const all = side + read("side-folders.ts") + parts;
  assert.doesNotMatch(all, /lc:sb-more|moreFolders|folders\.more|SHOWN_FOLDERS|shownFolders|more folder|lc-sb-mr\b/);
  assert.doesNotMatch(css, /\.lc-sb-mr\b|\.lc-sb-ln-none\b/);
  assert.doesNotMatch(side, /lc-sb-ln-none/);
  // With nothing to show the list says so, under New session.
  assert.match(side, /none\(<I\.compose size=\{16\} \/>, "No sessions yet", "A session you start shows up here\."\);/);
  assert.doesNotMatch(side, /"Nothing open"/);
});

/* ---------- 5. Grouped by status ---------- */

test("Grouped by status there are no folders and no line: one flat list under the status headings, live first, then pinned, then the rest, each row naming its project on a first line of its own", () => {
  const ask = t("ask", { status: "waiting", unread: true });
  const run = t("run", { status: "running" });
  const idle = t("idle");
  const pin = t("pin", { pinned: true });
  const grouped = t("grouped", { group: "g1" });
  const gone = t("gone", { done: true });
  const snz = t("snz", { snoozedUntil: now + 3600_000 });
  const boxed = t("boxed", { archived: true });
  assert.deepEqual(flatOrder([idle, pin, run, grouped, ask, gone, snz, boxed], now).map((x) => x.id), ["ask", "run", "pin", "idle", "grouped"]);
  assert.match(side, /<section key=\{b\.kind\} className="lc-sb-rows" data-flat data-band=\{b\.kind\} aria-label=\{b\.name\}>\s*<h3 className="lc-sb-bh">\{b\.name\}<\/h3>\s*\{rows\(b\.list\)\}/);
  assert.doesNotMatch(side, /block\("Pinned"|block\("Open"|looseOf/);
  // Three lines with no folder over them (sidebar-two-shapes.test.ts).
  assert.match(row, /project=\{where === undefined \? undefined : \{ name: where, /);
  assert.match(side, /folder: groupBy !== "folder" \? flat\.length :/);
});

/* ---------- 6. The foot ---------- */

test("Add-ons is a row of your menu and in ⌘K, each app has an icon of its own in the rail, and Code's list has no Settled row at its foot", () => {
  // The round button and the "‹ Add-ons" list went with the rail (2026-12-22); Build an add-on is the Add-ons page's own Make one.
  const rail = read("Rail.tsx");
  assert.match(rail, /<Row title="Add-ons" icon=\{<I\.puzzle size=\{16\} \/>\} onPick=\{pick\(onAddons\)\} \/>/);
  assert.match(read("App.tsx"), /\{ id: "addons", label: "Add-ons"/);
  assert.match(rail, /const Icon = a\.panel\?\.icon \? appIcon\(a\.panel\.icon\) : I\.puzzle;/);
  assert.match(read("App.tsx"), /<LibraryPage [^\n]*onMake=\{\(\) => void createAddon\(\)\}/);
  // Settled left the foot (2026-12-03): it opens from the Sessions menu.
  assert.doesNotMatch(side, /lc-sb-feet|lc-sb-fset/, "Settled still has a row at the list's foot");
});

/* ---------- What stays ---------- */

test("A folder's mark is its folder icon in the project's colour by default (open while open), its initials or nothing, and a project's hue colours its name either way", () => {
  // The folder is the default for who never chose (2026-12-25); a choice kept from before stands.
  assert.match(side, /const tiles = useProjectLook\(\);\s*const setTiles = look\.set;/); // its key, values and default: project-mark.test.ts
  assert.match(side, /const LOOK_WORD: Record<ProjectLook, string> = \{ folder: "Folder", letters: "Initials", none: "None" \};/);
  assert.match(side, /\(\["folder", "letters", "none"\] as const\)\.map\(\(l\) => \(\s*<Row key=\{l\} title=\{LOOK_WORD\[l\]\} on=\{tiles === l\} onPick=\{\(\) => setTiles\(l\)\} \/>/);
  // With None nothing stands before the name, whose column stays empty, so it still starts over the rows' titles.
  assert.match(side, /tile=\{tiles === "none" \? undefined : f\.tile\?\.\(open\)\}/);
  // One part draws a project wherever a list names it, by the one choice: letters only for who picked them, else the icon, open while its folder is.
  const tile = parts.slice(parts.indexOf("export function ProjectTile("));
  assert.match(tile, /const letters = useProjectLook\(\) === "letters";/);
  assert.match(tile, /className="lc-pmark" style=\{style\} aria-hidden>\s*\{open \? <I\.folderOpen size=\{16\} \/> : <I\.folder size=\{16\} \/>\}/);
  assert.match(block(".lc-pmark"), /color: var\(--lc-tile, var\(--l-ink-3\)\);/);
  // Your groups are folders like the projects', each in a colour of its own.
  assert.match(side, /tile: \(open\) => <ProjectTile id=\{`group:\$\{g\.id\}`\} name=\{g\.name\} open=\{open\} \/>,\s*tint: projectTint\(`group:\$\{g\.id\}`\),/);
  for (const id of ["p1", "foreshore", "liner-code"]) {
    assert.ok((TINT_HUES as readonly number[]).includes(projectHue(id)));
    assert.ok(projectTint(id).endsWith(` ${projectHue(id)})`));
  }
  assert.doesNotMatch(side, /data-dots|--lc-sb-hue/);
});

test("No text in the left tab's block uses the fifth ink, which is for marks and rules only", () => {
  const part = bare.slice(bare.search(/\.lc-sb \{\s*--lc-plate/), bare.indexOf(".lc-sb-feet {"));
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
  // A blur to somewhere real lets it go. One to nowhere is judged once the list is drawn: a row being moved or taken out blurs while it is still in the page.
  assert.match(home, /if \(e\.relatedTarget\) return void \(lastRow\.current = null\);\s*queueMicrotask\(\(\) => el\.isConnected && document\.activeElement === document\.body && \(lastRow\.current = null\)\);/);
  assert.match(home, /const gone = document\.activeElement === document\.body \|\| !document\.activeElement;/);
  // Put back before the blur is judged, and onto the folder's name where the folder it went to is folded.
  assert.match(home, /useLayoutEffect\(\(\) => \{\s*const side = nav\.current;\s*const homeless/);
  assert.match(home, /if \(side && gone && lastRow\.current\) \(side\.querySelector<HTMLElement>\(`\.lc-sb-row\[data-row="\$\{CSS\.escape\(lastRow\.current\)\}"\] \.lc-sb-pick`\) \?\? \(movedTo\.current \? side\.querySelector<HTMLElement>\(`\.lc-sb-fd\[data-fd="\$\{CSS\.escape\(movedTo\.current\)\}"\] \.lc-sb-fd-b`\) : null\)\)\?\.focus\(\{ preventScroll: true \}\);/);
  // P sends a row to Pinned or back: that folder opens for it, unless you folded it, so the row the keyboard is on is still in sight.
  assert.match(side, /if \(e\.key === "p" \|\| e\.key === "P"\) \(keepRow\(t\), void act\(t, "pin"\)\);/);
  assert.match(side, /if \(groupBy === "folder" && !openFolders\.includes\(to\) && !foldedFolders\.includes\(to\)\) setOpenFolders\(\[\.\.\.openFolders, to\]\);/);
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
  assert.match(side, /\{!open \? null : f\.top\.length \? f\.top\.map\(\(t\) => branch\(t\)\) : f\.empty\}/);
});

test("Any row you point at, live or quiet, shows it by the same wash and no ring", () => {
  assert.match(bare, /@media \(hover: hover\) \{\s*\.lc-sb-ln:not\(\[data-current\]\):hover \{\s*background: var\(--l-wash\);\s*\}/);
});

test("A press beside a card's buttons opens the session, a press on a button never does, and the menu button's spoken name starts with its word", () => {
  assert.match(lineRow, /onClick=\{\(e: MouseEvent<HTMLDivElement>\) => !\(e\.target as HTMLElement\)\.closest\("button, input, a, \.lc-sb-ln-p"\) && pick\?\.onClick\?\.\(e\)\}/);
  assert.match(side, /label="Sessions: switch between active, settled, snoozed and archived sessions"/);
});

test("Nothing dead is left: no rule for a markup that is gone, and no quiet mark for what is live", () => {
  assert.doesNotMatch(css, /\.lc-sb-nend\b/);
  assert.ok(!QUIET_MARKS.has("working") && !QUIET_MARKS.has("needs"), "working and needs are live, never quiet");
  assert.equal(css.includes(".lc-sb-kids > .lc-sl-row") || css.includes(".lc-sb-kids + .lc-sl-row"), false);
});

// What a row says when it is done, and what moved to its hover card: polish-b-rows.test.ts and rail.test.ts.

