/*
  The panel's head row as line and dot draws it (board Main and board Panel, 2026-11-27), read as text: the surfaces moved
  from icons in the chat's top row to named tabs in the panel's head, so every one of them must still be reachable by
  pointer and by its key; and the session details card, which took the Session surface's Context and Setup, carries two
  rulings of the app's owner, no Cost section and a Context bar of one colour a source. Run with `node --test engine/test/panel-tabs.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Item } from "../../contracts/src/index.ts";
import { changeKey, HELD_KEY } from "../../ui/src/app/commit-held.ts";
import { agentsName } from "../../ui/src/app/team-list.ts";
import { fadeOf, openInView, scrollToShow, surfaceRows } from "../../ui/src/app/surface-row.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const rule = (css: string, sel: string) => {
  const at = css.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `no rule ${sel}`);
  return css.slice(at, css.indexOf("\n}", at));
};

test("The details card's Context and Setup (the Session surface's, before it went) have no Cost section and say no money: no From cache row, no amounts, no cost", () => {
  const info = read("DetailsParts.tsx");
  assert.doesNotMatch(info, /From cache/, "the Cost section's From cache row is back");
  assert.doesNotMatch(info, /\bmoney\(/, "the card shows an amount of money");
  assert.doesNotMatch(info, /costUsd \?\? 0\)\}|cost=\{|\bCost\b/, "the card reads out what the session cost");
  // The spend limit stays a setting (nothing is lost), but its row says whether one is set, not how many dollars.
  assert.match(info, /value=\{thread\.spendLimit \? "Set" : "None"\}/, "the Spend limit row's value is an amount again");
});

test("The Context pop-up's bar is solid, one colour a part, and each part's square has its colour, with no dots", () => {
  // The person ruled dots out for the whole app on 2026-12-12: the one bar is session-page.css's. (The details card had it too, with every source on its own, until 2026-12-26.)
  const pop = read("ContextPop.tsx");
  assert.match(pop, /<div className="lc-ctxpop-bar" /);
  assert.match(pop, /<i key=\{r\.key\} data-k=\{r\.key\} style=\{\{ width: width\(r\.tokens\) \}\} \/>/);
  assert.match(pop, /mark=\{<i className="lc-ctxpop-k" data-k=\{r\.key\} aria-hidden \/>\}/, "a part's row has no square in its colour");
  for (const sheet of ["app.css", "session-page.css"]) assert.doesNotMatch(read(sheet), /lc-dotbar/, `${sheet} still has the bar of dots`);
  assert.doesNotMatch(rule(read("session-page.css"), ".lc-ctxpop-bar"), /mask|radial-gradient/, "the bar is cut into dots");
});

test("The panel's head row names the open surfaces as tabs, then +, Fill the window and Hide the panel, with a hairline under it", () => {
  const panel = read("Panel.tsx");
  assert.match(panel, /<aside ref=\{box\} className="lc-panel"[^>]*>\s*<PanelTabs /, "the panel doesn't start with its head row");
  const sw = read("Switcher.tsx");
  const tabs = sw.slice(sw.indexOf("export function PanelTabs("), sw.indexOf("/** The surfaces + lists"));
  assert.match(tabs, /role="tab" className="lc-ptab-b l-focus" aria-selected=\{on\}/);
  assert.match(tabs, /<SurfaceMenu /, "the head row has no +");
  assert.match(tabs, /"Fill the window"[\s\S]*?aria-label="Hide the panel"/, "the head row doesn't end in Fill the window and Hide the panel");
  const css = read("dock.css");
  assert.match(rule(css, ".lc-ptabs"), /height: var\(--lc-head\);[\s\S]*border-bottom: 0\.5px solid var\(--lc-hair\);/, "the head row is not on the top row's line with a hairline under it");
  // The app's one tab chip (the review round of 2026-12-04): 28 high at 13/500, as Security's and the inspector's tabs.
  assert.match(rule(css, ".lc-ptab"), /height: 28px;/);
  assert.match(rule(css, ".lc-ptab-b"), /font-size: 13px;\s*font-weight: 500;/);
  // The chat's top row keeps only its three toggles: no icon there opens a surface any more.
  assert.doesNotMatch(read("Session.tsx"), /<Switcher\b/, "the top row still has the row of surface icons");
});

test("Every surface stays reachable: + lists each one (at most under More) with its key at its end, the Terminal has its toggle and New terminal, and each key still works", () => {
  const surfaces = read("Surfaces.tsx");
  const ids = [...surfaces.matchAll(/\{ id: "(\w+)", label: "[^"]+", key: "\w"/g)].map((m) => m[1]);
  assert.ok(ids.length >= 11, "the surfaces could not be read");
  // The Terminal lives in the bottom panel (its toggle, + 's New terminal); Linked pull requests is Pull request's picker;
  // Side chat is + 's New side chat row. Every other surface is in + 's list or its More, in a session with nothing at all.
  const none = { agents: false, pr: false, canvas: false, device: false, open: [] };
  const { top, more } = surfaceRows(ids, none);
  for (const id of ids.filter((x) => x !== "terminal" && x !== "linked" && x !== "side")) assert.ok(top.includes(id) || more.includes(id), `+ doesn't reach ${id}`);
  const sw = read("Switcher.tsx");
  assert.match(sw, /\{more\.map\(surface\)\}/, "More doesn't list what + leaves out");
  // Board 4 topic 3 (2026-12-04): each row ends in its surface's real key, as the start page's do, so the keys get learned.
  assert.match(sw, /<Row key=\{id\} title=\{[^\n]*s\.label\} icon=\{<s\.icon size=\{14\} \/>\} on=\{open\.includes\(id\) \|\| undefined\} end=\{keyEnd\(id\)\}/, "+'s rows don't end in their keys");
  // + and the start page press through one runPick (surface-row.ts RowPick), so the opening itself is written once.
  assert.match(sw, /title="New side chat"[^\n]*run\(pickOf\("side"\)\)/, "+ has no New side chat");
  assert.match(sw, /if \(pick\.kind === "side"\) return onDock\(openTab\(dock, "side"\)\);/, "New side chat doesn't open the side chat");
  assert.match(sw, /title="New terminal"[^\n]*onPick=\{\(\) => run\(pickOf\("terminal"\)\)\}/, "+ has no New terminal, or it doesn't press through runPick");
  assert.match(sw, /if \(pick\.kind === "terminal"\) return \(runScript\(thread\.id, \{ name: "Shell", command: "" \}\), onBelow\(true\)\);/, "New terminal doesn't open a shell below");
  assert.doesNotMatch(sw, /"Show the terminal" \/>|title=\{below \? "Hide the terminal"/, "+ still has a Show the terminal row: the top row's toggle does that");
  // The panel's head and On this session name it (2026-12-26: it was a row of the ··· menu too).
  assert.match(read("Session.tsx"), /tab === "terminal" \? setBelow\(true\) :/, "the list's Terminal opens something else");
  assert.match(sw, /t === "terminal" \? onBelow\(true\) : onDock\(openTab\(dock, t\)\)/, "the panel's Terminal opens a terminal of its own instead of the one below");
  const session = read("Session.tsx");
  assert.match(session, /const s = SURFACES\.find\(\(x\) => is\(e, `surface\.\$\{x\.id\}`\)\);/, "the surfaces' keys are no longer read");
  assert.match(session, /else if \(!e\.repeat\) setDock\(\(d\) => toggleTab\(d, s\.id\)\);/, "a surface's key no longer shows or hides it");
  // An empty script is a plain shell, so New terminal opens one.
  assert.match(read("Terminal.tsx"), /command: x\.command \|\| undefined/);
});

test("The session's top row has no branch chip: the branch is on the line under the message box", () => {
  const session = read("Session.tsx");
  assert.doesNotMatch(session, /BranchChip/, "the top row draws a branch chip");
  assert.doesNotMatch(read("Env.tsx"), /export function BranchChip\(/);
  assert.doesNotMatch(read("app.css"), /\.lc-bchip/);
  // What can be done with it is a press away: the branch under the box opens its list (setup-homes.test.ts).
  assert.match(read("Env.tsx"), /export function BranchMenu\(/);
});

test("The Agents surface says no money: no Cost or From cache rows, no cost share, and its note speaks of tokens alone", () => {
  const crew = read("Crew.tsx");
  const use = crew.slice(crew.indexOf("function SessionUse("), crew.indexOf("/* ---------- Liner-native Swarm"));
  assert.doesNotMatch(use, /"Cost"|>Cost<|"From cache"|>From cache<|as="money"/, "This session shows what the session cost again");
  assert.doesNotMatch(crew, /Tokens and cost are as each tool reported them|Cost is an estimate from list prices/, "the note under Use by model speaks of cost");
  assert.doesNotMatch(crew, /of \{cost \? "cost" : "tokens"\}/, "Use by model shows a share of cost");
  // Its lanes are thin bars, the part still running a darker grey (2026-12-26).
  assert.match(crew, /className="lc-cr-bar" data-live=\{l\.live \|\| undefined\}/);
  assert.match(rule(read("crew.css"), ".lc-cr-track"), /height: 6px;/);
});

test("The commit form keeps its message for these very changes alone, and nothing on its way asks a model for one", () => {
  // The message box's commit tab is gone (the owner, 2026-12-05); the form still opens on the message it kept, by change set.
  const cp = (id: string, added: number) => ({ kind: "checkpoint", id, turn: 1, at: 1, to: "abc", files: [{ path: "src/tides.js", added, removed: 1 }] }) as unknown as Item;
  const now = [cp("c1", 3)];
  assert.equal(changeKey(now, 1), changeKey([cp("c1", 3)], 1), "the same changes make another key");
  assert.notEqual(changeKey(now, 1), changeKey([cp("c1", 4)], 1), "changed lines keep the key");
  assert.notEqual(changeKey(now, 1), changeKey([...now, cp("c2", 1)], 1), "a later turn's changes keep the key");
  assert.equal(HELD_KEY, "lc:commit-messages", "messages kept before are lost");
  const commit = read("Commit.tsx");
  assert.match(commit, /const SAVED = HELD_KEY;/);
  assert.match(commit, /const key = items \? changeKey\(items, files\) : null;/);
  assert.doesNotMatch(read("commit-held.ts"), /rpc\(|git\.message|fetch\(|heldMessage/, "the held message is asked for, or still read for a tab that is gone");
});

test("The agents' tab, its row in + and on the start page go by the session's mode: Swarm, Teamwork, else Agents", () => {
  assert.equal(agentsName({ swarm: { enabled: true, mode: "swarm" } } as never), "Swarm");
  assert.equal(agentsName({ swarm: { enabled: true, mode: "teamwork" } } as never), "Teamwork");
  assert.equal(agentsName({ swarm: { enabled: false, mode: "swarm" } } as never), "Agents", "a mode that is off still names the tab");
  assert.equal(agentsName({} as never), "Agents");
  assert.match(read("Panel.tsx"), /return t === "agents" \? agentsName\(thread\) :/);
  assert.match(read("Switcher.tsx"), /title=\{id === "agents" \? agentsName\(thread\) : s\.label\}/);
});

test("Many tabs: +, Fill and Hide never move; every tab keeps its name and the row scrolls, the open tab scrolled whole into view", () => {
  // The row scrolls, and the open tab is brought whole into view, at the nearer edge.
  assert.equal(scrollToShow(300, 80, 0, 320), 60, "a tab past the right edge is not brought into view");
  assert.equal(scrollToShow(20, 80, 150, 320), 20, "a tab cut at the left edge is not brought into view");
  assert.equal(scrollToShow(100, 80, 50, 320), 50, "a tab already in view moves the row");
  assert.deepEqual([fadeOf(0, 600, 300), fadeOf(150, 600, 300), fadeOf(300, 600, 300), fadeOf(0, 300, 300)], ["end", "both", "start", undefined]);
  // In the component: + sits outside the scrolling list, and the controls that never move never shrink.
  const sw = read("Switcher.tsx");
  const tabsRow = sw.slice(sw.indexOf("export function PanelTabs("), sw.indexOf("/** The surfaces + lists"));
  const listEnd = tabsRow.indexOf("</div>", tabsRow.indexOf('className="lc-ptabs-list"'));
  assert.ok(tabsRow.indexOf("<SurfaceMenu ") > listEnd, "+ scrolls away with the tabs");
  // Whole, its × too: clear of the fade at an end that has more, and right at the end where there is none.
  assert.equal(openInView(300, 80, 0, 320, 600), 88, "the open tab's × is under the fade");
  assert.equal(openInView(520, 80, 0, 320, 600), 280, "the last tab isn't at the row's end");
  assert.equal(openInView(100, 80, 150, 320, 600), 72);
  assert.equal(openInView(0, 80, 150, 320, 600), 0);
  assert.equal(openInView(100, 80, 50, 320, 600), 50, "a tab already whole moves the row");
  // A row with little more than the tab's own room still shows all of it.
  for (const [left, room] of [[200, 90], [200, 82], [0, 90], [520, 90]]) { const at = openInView(left, 80, 0, room, 600); assert.ok(at <= left && at + room >= left + 80, `cut in a row of ${room}`); }
  // As it opens, is picked, its words change, or the row gets another width; and only a row marked as having more can scroll, so that is on the page first.
  assert.match(tabsRow, /const bring = \(\) => \{[\s\S]*?fit\(\);\s*const to = openInView\(tab\.offsetLeft - first\.offsetLeft,/, "the open tab is sought before the row can scroll");
  assert.match(tabsRow, /if \(more\) el\.dataset\.fade = more;/);
  assert.match(tabsRow, /new ResizeObserver\(\(\) => \(bring\(\), /, "a narrower panel cuts the open tab");
  assert.match(tabsRow, /useLayoutEffect\(bring, \[shown, key, words, /, "a longer name cuts the open tab");
  assert.doesNotMatch(tabsRow, /behavior: "smooth"/, "the row glides while the panel is dragged");
  assert.doesNotMatch(tabsRow, /iconOnly|data-short|shortTabs/, "a tab can still drop its name to its icon, with its × where a press to open it lands");
  assert.match(tabsRow, /<span className="lc-ptab-n">\{name\}<\/span>/, "a tab doesn't always show its name");
  const css = read("dock.css");
  assert.match(css, /\.lc-ptabs > :not\(\.lc-ptabs-list, \.lc-grow\) \{\s*flex: none;/, "+, Fill and Hide can be squeezed");
  assert.match(css, /\.lc-ptabs-list\[data-fade="both"\] \{[^}]*mask-image: linear-gradient\(to right, #0000 0, #000 28px/, "the scrolled row has no fade");
});

test("Changes' file strips meet on one rule: none doubled between strips, none under the bar's own", () => {
  const pane = read("pane.css");
  const strip = rule(pane, ".lc-pane-file");
  assert.match(strip, /border-bottom: 0\.5px solid var\(--lc-hair\);/);
  assert.doesNotMatch(strip, /border-top/, "a strip has a rule over it too, so two strips meet on a doubled band");
  const surfaces = read("surfaces.css");
  // After a file's lines the next strip has a rule over it; after a folded file (its own rule already there) it doesn't.
  assert.match(surfaces, /\.lc-rv-file:has\(> \.lc-rv-fh\[data-open\]\) \+ \.lc-rv-file > \.lc-rv-fh \{\s*border-top: 0\.5px solid var\(--lc-hair\);/);
  assert.doesNotMatch(surfaces, /\.lc-rv-file:not\(:first-child\) > \.lc-rv-fh \{[^}]*border-top/, "every strip after the first gets a rule over it, folded or not");
});

test("Changes offers the white Commit in every view of it, now that no commit tab stands over the message box", () => {
  assert.doesNotMatch(read("Session.tsx"), /<ToCommit /, "the commit tab is back over the message box");
  const review = read("Review.tsx");
  // The working tree's own view (no turn made a change) has its foot with Commit.
  const wt = review.slice(review.indexOf("const wtFiles = wtStatus?.changes ?? [];"), review.indexOf("<SurfaceNote icon={<I.changes size={20} />} title=\"No changes yet\">"));
  assert.match(wt, /<PaneFoot [^>]*>\s*<CommitButton thread=\{thread\} files=\{wtFiles\.length\}/, "the working tree's view has no Commit");
  // The turns' view commits what is open, else what the working tree holds (every turn committed or undone): never Push
  // while there are files to commit.
  assert.match(review, /const toCommit = openFiles \|\| \(turnsOpen \? 0 : \(wtStatus\?\.changes\.length \?\? 0\)\);/);
  assert.match(review, /\{toCommit > 0 \? <CommitButton thread=\{thread\} files=\{toCommit\}/, "the turns' view offers Push while there are files to commit");
  assert.match(review, /if \(!project\?\.git \|\| turnsOpen\) return;/, "the working tree isn't read once every turn is committed");
  assert.match(read("Commit.tsx"), /triggerClass="lc-pane-btn" triggerAttrs=\{\{ "data-ink": true \}\}/, "Commit isn't the white button");
});

test("The foot of Changes holds only what you do with the change yourself: Undo, then Commit or Push, and never one of your bots", () => {
  const review = read("Review.tsx");
  const at = review.indexOf("<PaneFoot say={`${Math.min(seen, files.length)} of ${files.length} viewed`}>");
  assert.ok(at > 0, "the foot no longer says how many files you viewed");
  const foot = review.slice(at, review.indexOf("</PaneFoot>", at));
  assert.deepEqual([...foot.matchAll(/<([A-Z][A-Za-z]*)[\s>]/g)].map((m) => m[1]), ["PaneFoot", "PaneButton", "CommitButton", "PushButton"]);
  assert.match(foot, /Undo turn \{cp\.turn\}/);
});

test("Changes opens at the one width every surface in the panel shares, the stylesheet's 500 until you drag it, and keeps no width of its own", () => {
  const session = read("Session.tsx");
  // One width for every surface: the one you dragged the panel to, through its one grip.
  assert.match(session, /const \[panelW, setPanelW\] = usePanelWidth\(\);/);
  assert.match(session, /style=\{panelW \? \(\{ "--lc-panel-w": `\$\{panelW\}px` \} as CSSProperties\) : undefined\}/, "the panel's width isn't the one you dragged it to");
  assert.doesNotMatch(session, /changesW|CHANGES_W|lc:panel-w-changes|changesOwn/, "Changes keeps a width of its own again");
  assert.doesNotMatch(session, /PANEL_DEFAULT_W|bodyW \/ 2/, "Changes has a default of its own again");
  // Until you drag it, every surface opens at 500.
  assert.match(rule(read("app.css"), ".lc-session[data-panel] .lc-body"), /grid-template-columns: minmax\(420px, 1fr\) min\(var\(--lc-panel-w, 500px\), /);
});

test("Inside the panel a surface's own head is a 40px bar under the tabs, and draws nothing when it has nothing to show", () => {
  const pane = read("Pane.tsx");
  assert.match(pane, /if \(!lead && !own && !shows && !tools\) return null;/, "an empty bar still takes 40px");
  assert.match(pane, /className="lc-pane-head lc-pane-bar"/);
  assert.match(rule(read("pane.css"), ".lc-pane-head.lc-pane-bar"), /height: 40px;/);
  assert.doesNotMatch(pane, /own === 0 && <HeadRow/, "the frame still draws a head of its own over the tabs");
});

test("The Changes badge counts the whole working tree, so changes no turn of this session made stay one press away", () => {
  // The commit row over the message box that counted this session's own changes is gone (the owner, 2026-12-05).
  const session = read("Session.tsx");
  assert.match(session, /counts=\{\{ changes: openFiles \|\| wtChanges \|\| undefined \}\}/, "the Changes badge no longer counts the working tree");
});
