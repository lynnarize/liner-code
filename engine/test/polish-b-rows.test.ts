/*
  Every session row in Code's sidebar is two lines (the owner, 2026-12-05: "make default session is two row, not only when
  finished"): the title, then its state words where it has a state to say, else where it runs, led by that place's icon (this
  computer by its own name, not "Local"; a robot for an app that started it through Liner MCP; the branch mark for its own
  worktree). The place logic is side-folders.ts, run here for real; the rows' drawing is read from the source as written
  (precedent: sidebar-lines-live.test.ts). Run with `node --test engine/test/polish-b-rows.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { rowPlace, saysPlace, type Said } from "../../ui/src/app/side-folders.ts";

const read = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const side = read("Sidebar.tsx");
const cards = read("SideCards.tsx");
const folders = read("side-folders.ts");
const icons = read("icons.tsx");
const css = read("app.css").replace(/\/\*[\s\S]*?\*\//g, "");
/** One region of a file, from its marker to the next marker. */
const span = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};
const block = (selector: string) => {
  const m = css.match(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`));
  assert.ok(m, `no rule for ${selector}`);
  return m[2];
};
const t = (more: Partial<Thread> = {}): Thread => ({ id: "s", projectId: "p", title: "s", agent: "forge", status: "done", access: "edits", turns: 2, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });
const quiet = { busy: false };
const row = span(side, "const SessionRow = memo(", "\n});\n");
const lineRow = span(cards, "export const LineRow = forwardRef", "\n});\n");

test("A session on this computer says the computer's own name, and This Mac only where the shell gives none", () => {
  assert.deepEqual(rowPlace(t(), "Naufal's MacBook Air"), { kind: "local", name: "Naufal's MacBook Air" });
  assert.deepEqual(rowPlace(t()), { kind: "local", name: "This Mac" });
  assert.deepEqual(rowPlace(t(), "   "), { kind: "local", name: "This Mac" }, "a blank name is no name");
  assert.deepEqual(rowPlace(t(), undefined, "This PC"), { kind: "local", name: "This PC" });
  assert.doesNotMatch(folders.replace(/\/\*[\s\S]*?\*\//g, ""), /"Local"/, "the place is still called Local");
});

test("A session an app started through Liner MCP says that app, and one in its own worktree says its branch, before the computer", () => {
  const bot = { appId: "grok", name: "Grok Bot", kind: "grokbot" } as NonNullable<Thread["startedBy"]>;
  const wt = { path: "/w", branch: "fix-slider" };
  assert.deepEqual(rowPlace(t({ startedBy: bot, worktree: wt }), "Naufal's MacBook Air"), { kind: "app", name: "Grok Bot" });
  assert.deepEqual(rowPlace(t({ worktree: wt }), "Naufal's MacBook Air"), { kind: "branch", name: "fix-slider" });
});

test("A session mirrored from another computer says that computer's name, never this Mac's, even when an app started it or it has a branch", () => {
  const remote = { computerId: "c1", threadId: "t1" };
  const bot = { appId: "grok", name: "Grok Bot", kind: "grokbot" } as NonNullable<Thread["startedBy"]>;
  assert.deepEqual(rowPlace(t({ remote }), "Naufal's MacBook Air", "This Mac", "Grok Bot box"), { kind: "remote", name: "Grok Bot box" });
  assert.deepEqual(rowPlace(t({ remote, startedBy: bot, worktree: { path: "/w", branch: "fix" } }), "Naufal's MacBook Air", "This Mac", "Grok Bot box"), { kind: "remote", name: "Grok Bot box" });
  assert.deepEqual(rowPlace(t({ remote }), "Naufal's MacBook Air"), { kind: "remote", name: "Another computer" }, "with no name known it still isn't this Mac");
  assert.deepEqual(rowPlace(t(), "Naufal's MacBook Air", "This Mac", "Grok Bot box"), { kind: "local", name: "Naufal's MacBook Air" }, "a local session ignores the name");
  // The hover card says it too: the computer, and that it runs there.
  assert.match(side, /\{t\.remote \? <I\.server size=\{14\} \/> : <I\.laptop size=\{14\} \/>\}/);
});

test("A row says where it runs where its words would only say it ended or what is left, and keeps words that say a state", () => {
  const words = (x: Thread, said: Said, o: { busy: boolean; snoozed?: boolean } = quiet) => !saysPlace(x, said, o);
  // Where it runs: finished, never started, files left to review, a pull request (its number stays on the place line).
  assert.equal(saysPlace(t(), { text: "Finished" }, quiet), true);
  assert.equal(saysPlace(t({ turns: 0 }), { text: "Not started" }, quiet), true);
  assert.equal(saysPlace(t({ toReview: 3 }), { text: "3 files to review", tone: "strong" }, quiet), true);
  assert.equal(saysPlace(t({ pr: { number: 7, url: "", state: "MERGED" } }), { text: "Merged", pr: true }, quiet), true);
  assert.equal(saysPlace(t({ pr: { number: 7, url: "", state: "OPEN", checks: { state: "failed" } } }), { text: "Checks failed", tone: "danger", pr: true }, quiet), true);
  // Words: what it does while it works, a question (seen or not), the Reviewer's block, a problem, a limit, a snooze's end, Stopped.
  assert.ok(words(t({ status: "running" }), { text: "Reading a.ts" }, { busy: true }));
  assert.ok(words(t({ status: "waiting" }), { text: "Run npm test?", asks: true }));
  assert.ok(words(t({ status: "waiting", held: "review" }), { text: "Reviewer blocked it" }));
  assert.ok(words(t({ status: "error" }), { text: "Ran into a problem", tone: "danger" }));
  assert.ok(words(t({ status: "limited" }), { text: "Hit its plan's limit", tone: "warn" }));
  assert.ok(words(t({ snoozedUntil: 9e15 }), { text: "Until 09:00" }, { busy: false, snoozed: true }));
  assert.ok(words(t({ stopped: true }), { text: "Stopped" }));
  // A stopped turn that left files or a pull request says those first (rowWords), so it says where it runs.
  assert.equal(saysPlace(t({ stopped: true, toReview: 1 }), { text: "1 file to review", tone: "strong" }, quiet), true);
});

test("Every row on a folder's line or grouped by status draws its second line: a card's words, else a quiet row's words or its place", () => {
  // The second line is the words unless the row says its place, and then the place line is drawn: one of the two always is.
  assert.match(row, /const where = !card && saysPlace\(t, said, \{ busy \}\);/);
  assert.match(row, /const second = card \? words : where \? undefined : said\.pr && t\.pr \? prLine\(t\.pr\) : said\.text;/);
  assert.match(row, /const facts = where \? <RowFacts /);
  assert.doesNotMatch(row, /says \|\| shape === "loose"/, "a quiet row on a folder's line is one line again");
  // The line draws whichever it gets on the second line; rows are 5 + 18 + 16 + 5 = 44 high, one height whatever their state.
  assert.match(lineRow, /const two = facts !== undefined \|\| words !== undefined;/);
  assert.match(block(".lc-sb-ln-s"), /height: var\(--lc-lh-meta\);/);
});

test("Where a row runs leads with its own 14px icon: a laptop for this computer, a server for another one, a robot for an app, the branch mark for a worktree", () => {
  assert.match(icons, /robot: ph\(RobotIcon\),/);
  const icon = span(side, "function PlaceIcon(", "\n}\n");
  assert.match(icon, /const Icon = place\.kind === "remote" \? I\.server : place\.kind === "app" \? I\.robot : place\.kind === "branch" \? I\.branch : I\.laptop;/);
  assert.match(icon, /<Icon size=\{14\} \/>/);
  // This computer by the name the shell gives it; a mirrored session by its computer's name.
  assert.match(side, /const placeOf = \(t: Thread\) => rowPlace\(t, window\.__LINER__\?\.machine, os\.Here, remoteName\(t\)\);/);
  const facts = span(side, "function RowFacts(", "\n}\n");
  assert.match(facts, /const place = placeOf\(t\);/);
  assert.match(facts, /<PlaceIcon place=\{place\} \/>\s*<span>\{place\.name\}<\/span>/);
  // The icon in the words' ink and never squeezed; the name gives way.
  assert.match(block(".lc-sb-ln-fact > svg"), /flex: none;/);
  assert.doesNotMatch(side, /\bLocal\b/, "a row still says Local");
});

test("A put-away row says where it runs with the same icon where it would say Finished, and keeps a pull request's own words", () => {
  assert.match(row, /const here = !appAsk && !said\.pr && saysPlace\(t, said, \{ busy, snoozed: bucket === "snoozed" \}\) \? placeOf\(t\) : null;/);
  assert.match(row, /const lead = here \? <PlaceIcon place=\{here\} \/> :/);
  assert.match(row, /sub=\{here \? here\.name : words\}/);
  // Its hover facts don't say the place twice.
  assert.match(row, /const facts = here \? <SideFacts model=\{runs\.mark\} modelName=\{runs\.name\} \/> :/);
});

test("A working card's plan sits at its second line's end, so the card stays two lines as it works", () => {
  assert.match(row, /const steps = card && busy && !appAsk && t\.steps && t\.steps\.total > 0 \? <RowSteps steps=\{t\.steps\} \/> : undefined;/);
  assert.match(row, /steps=\{steps\}\s*third=\{card \? <CardLive [^\n]*plan=\{false\} \/> : undefined\}/);
  // Inside the second line, after the words.
  const second = span(lineRow, '<span className="lc-sb-ln-s">', "</span>\n        )}");
  assert.ok(second.indexOf("{steps}") > second.indexOf("lc-sb-ln-w"), "the plan isn't on the second line after the words");
  assert.match(cards, /export function CardLive\(\{ t, appAsk, working, title, plan = true \}/);
  assert.match(cards, /const steps = working && plan \? \(t\.steps \?\? null\) : null;/);
  assert.match(block(".lc-sb-ln-steps"), /flex: none;/);
});
