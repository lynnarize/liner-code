/*
  Board 3, "Inside a session" (Phase B of the 2026-12-04 polish build): three kinds of box, one plan in one place, a turn
  whose first row only changes its words when it ends, the plan proposal docked on the message box, effort as one track,
  two small tokens, the design card's one row and the context meter's pop-up, and the chat's hairlines as inset shadows.
  Read from the stylesheets and the parts' source as written; the effort track from the picker's own logic. Run with
  `node --test engine/test/polish-b-session.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { effortShown, effortTrack, pressStop, releaseStop } from "../../ui/src/app/picker.ts";
import { tagsThatFit } from "../../ui/src/app/trail-words.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^()]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const one = (css: string, selector: string, property: string) => {
  const found = blocks(css, selector).map((b) => value(b, property)).filter((v) => v !== undefined);
  return found[found.length - 1];
};
// A function's source, from its head to the first line that closes it at the left edge.
const fn = (code: string, head: string) => {
  const at = code.indexOf(head);
  assert.ok(at >= 0, `${head} is gone`);
  return code.slice(at, code.indexOf("\n}\n", at));
};

test("Every box in a turn is a card, an inset or your bubble: the error is a card red only in its ring and icon, code and tables are insets, a queued message is a row of the box's card and a design is a card", () => {
  const app = sheet("app.css");
  // The error card: the card's fill and corner, its words in the ink, a red 0.5px ring, and the icon in the danger ink.
  assert.equal(one(app, ".lc-error", "background"), "var(--lc-card)", "the error is still a red tint");
  // The chat's cards' 20 corner since "One card" (2026-12-14).
  assert.equal(one(app, ".lc-error", "border-radius"), "var(--lc-r-box)");
  assert.equal(one(app, ".lc-error", "color"), "var(--l-ink)", "the error's words are still red");
  assert.match(one(app, ".lc-error", "box-shadow") ?? "", /^0 0 0 0\.5px color-mix\(in oklab, var\(--l-danger\)/, "the error card has no red ring");
  assert.equal(one(app, ".lc-error-ic", "color"), "var(--l-danger-text)");
  const tl = src("Timeline.tsx");
  assert.match(fn(tl, "function ErrorText("), /<I\.alert size=\{14\} className="lc-error-ic" \/>/, "the error has no warning icon");
  // Its buttons are its own row, 24 high, and none of them is the inverted ink.
  const card = fn(tl, "function ErrorCard(");
  assert.match(card, /<ErrorText message=\{it\.message\} note=/, "the error's buttons sit outside its card");
  assert.doesNotMatch(card, /data-kind="primary"/, "Try again is still the inverted ink");
  // Code, a bare pre and a table are insets: the wash at the row corner, no ring.
  for (const sel of [".lc-md .l-md-code", ".lc-thread .l-md.lc-md .l-md-table"]) {
    assert.equal(one(app, sel, "background"), "var(--l-wash)", `${sel} is not on the wash`);
    assert.equal(one(app, sel, "border-radius"), "var(--lc-r-row)", `${sel} is not at the row corner`);
    assert.equal(one(app, sel, "box-shadow"), "none", `${sel} still has a ring`);
  }
  assert.equal(one(app, ".lc-md pre", "border-radius"), "var(--lc-r-row)");
  assert.equal(one(app, ".lc-md .l-md-code-bar", "height"), "28px");
  assert.equal(one(app, ".lc-md .l-md-code-bar", "border-bottom"), undefined, "the code's head is still ruled off");
  // A queued message is a head row inside the box's card since One card (2026-12-14): no fill, edge or corner of its own.
  assert.equal(one(app, ".lc-queued-row", "background"), undefined, "a queued message is a card of its own again");
  assert.equal(one(app, ".lc-queued-row", "box-shadow"), undefined);
  assert.equal(one(app, ".lc-queued-row", "border-radius"), undefined);
  assert.equal(one(app, ".lc-queued-row", "min-height"), "38px");
  // A design shown in the chat is a card round its picture and its caption row.
  const t = sheet("timeline.css");
  assert.equal(one(t, ".lc-tl .lc-dz-card", "background"), "var(--lc-card)");
  assert.equal(one(t, ".lc-tl .lc-dz-card", "box-shadow"), "var(--lc-card-ring)");
  assert.equal(one(t, ".lc-tl .lc-dz-card > .lc-dz-capline", "height"), "36px");
});

test("An answered ask's receipt is a plain row on the column's edge, and a plan turned down without words says so", () => {
  const app = sheet("app.css");
  assert.equal(one(app, ".lc-answered", "background"), undefined, "the receipt is still a washed box");
  assert.equal(one(app, ".lc-answered", "padding"), "0", "the receipt's words start in from the column");
  assert.equal(one(app, ".lc-answered", "min-height"), "28px");
  assert.equal(one(app, ".lc-answered", "color"), "var(--l-ink-3)");
  const plan = fn(src("Timeline.tsx"), "export function Proposal(");
  assert.match(plan, /"You said no to the plan: "/, "a plain no reads as asking for changes with no changes");
});

test("The plan is one card in its own turn, under the turn's first row and above the answer, kept as you left it, and nothing lifts it to the chat's end", () => {
  const tl = src("Timeline.tsx");
  const cards = fn(tl, "function ChatCards(");
  assert.doesNotMatch(cards, /PlanCard/, "the plan is still lifted to the chat's end");
  assert.doesNotMatch(tl, /hidePlan/, "a turn still leaves its plan out for the chat's end");
  assert.doesNotMatch(tl, /function Todo\(/, "the plan still has a second form in older turns");
  const turn = fn(tl, "const Turn = memo(function Turn(");
  assert.match(turn, /else if \(it\.kind === "plan"\) plan = \{ it, part: partNow\(\) \};/, "the turn doesn't keep its one plan");
  assert.match(turn, /const line = blocks\.findIndex\(\(b\) => b\.key === `line-\$\{plan!\.part\}`\);\s*blocks\.splice\(line >= 0 \? line \+ 1 : rowOf\(plan\.part\), 0, \{ key: plan\.it\.id, node: <PlanCard /, "the plan card isn't put under its part's line");
  const card = fn(tl, "function PlanCard(");
  assert.match(card, /useCardFold\(threadId, `plan:\$\{it\.id\}`\)/, "a plan's fold isn't its own, so folding one folds every turn's");
  assert.doesNotMatch(card, /foldDone|doneOpen/, "finished steps still fold by themselves when you send again");
});

test("A working turn's live line is the turn's first row, on the folded line's own frame and key, so nothing under it moves when the turn ends", () => {
  const tl = src("Timeline.tsx");
  const turn = fn(tl, "const Turn = memo(function Turn(");
  // While it works: the live line at the part's first row, keyed as the folded line will be.
  assert.match(turn, /blocks\.splice\(rowOf\(busyPart\), 0, \{ key: `line-\$\{busyPart\}`, still: true, node: <TurnLive /, "the live line isn't in the turn");
  // Once over: the folded line at the same row, under the same key, never coming in with a fade.
  assert.match(turn, /blocks\.splice\(rowOf\(part\), 0, \{ key: `line-\$\{part\}`, id: firstOf\.get\(part\), part, still: true, trail: all \}\)/, "the folded line doesn't take the live line's place");
  // The live row and the folded line share one frame (.lc-trail): the same height either way.
  const live = fn(tl, "function TurnLive(");
  assert.match(live, /<div ref=\{row\} className="lc-trail" data-live>/);
  assert.match(live, /pin=\{false\} inTurn/);
  // What it did so far is on the live row as the folded line's tags.
  assert.match(fn(tl, "function Live("), /const tags = didTags\(tools, sent\);/, "the live row doesn't end with the tags the folded line will");
});

test("The live line over the message box is that row pinned: it shows only while the turn's own row is out of view", () => {
  const tl = src("Timeline.tsx");
  const line = fn(tl, "export function LiveLine(");
  assert.match(line, /pin = true/, "the line over the box isn't the pinned row by default");
  assert.match(line, /if \(!work \|\| !read \|\| \(pin && inView\)\) return null;/, "the line over the box shows while its row is in view");
  const watch = fn(tl, "function useTurnRowWatch(");
  // A row counts only while it is drawn between the top of what scrolls and the top of the box over its foot.
  assert.match(watch, /const shows = r\.height > 0 && r\.bottom > box\.top && r\.top < box\.bottom - foot;/);
  // The box's height is kept from its own size as it changes (polish-b-review-ui.test.ts), not read from the style each frame.
  assert.match(watch, /querySelector<HTMLElement>\("\.lc-thread-foot"\)/, "the box floating over the chat's foot isn't taken off the view");
  const css = sheet("surfaces.css");
  assert.equal(one(css, ".lc-trail", "box-shadow"), "inset 0 -0.5px 0 var(--lc-hair)");
  assert.equal(one(css, ".lc-trail", "border-bottom"), undefined);
});

test("A plan waiting for your yes docks on the message box like a command's ask: the box is its only field, and its answers are Not this, Edit steps and Approve and start in red, last", () => {
  const ask = src("Ask.tsx");
  assert.match(ask, /export const isDockPlan = \(it: Item\): it is Plan => it\.kind === "proposal" && it\.state === "asking" && !it\.auto;/);
  assert.match(fn(ask, "export function AskDock("), /if \(dock\.kind === "plan"\) return <Proposal threadId=\{dock\.threadId\} it=\{dock\.it\} who=\{dock\.who\} dock=\{dock\} \/>;/, "the dock doesn't draw a plan");
  const hook = fn(ask, "export function useDockAsk(");
  assert.match(hook, /hint: `Or tell \$\{who\} what to change`/, "the box doesn't say its words go back as changes");
  assert.match(hook, /rpc\("proposal\.answer", \{ threadId: thread\.id, itemId: id, approve, note: approve \? undefined : extra\.note/);
  // The box's Send and Enter take its words back as your changes, not as a message.
  assert.match(src("Composer.tsx"), /if \(ask\?\.kind === "plan" && ask\.takeSend\(\)\) return;/, "Send sends the changes as a message");
  // In the chat it is a row that waits, not a second card with a second field.
  const turn = fn(src("Timeline.tsx"), "const Turn = memo(function Turn(");
  assert.match(turn, /if \(!\(docked && isDockPlan\(it\)\)\) blocks\.push\(\{ key: it\.id, node: <Proposal /, "the plan still waits in the chat where the chat docks asks");
  const plan = fn(src("Timeline.tsx"), "export function Proposal(");
  const docked = plan.slice(plan.indexOf("if (dock)"), plan.indexOf("return (\n    <section className=\"lc-plan lc-frame\""));
  assert.match(docked, /className="lc-dask lc-dplan"/);
  assert.doesNotMatch(docked, /<input className="lc-input" aria-label=\{`Tell/, "the docked plan has a field of its own");
  // The foot row of the box's card (One card, 2026-12-14): the main answer last, at its right end.
  const order = ["Not this", "{editWord}", "Approve and start"].map((w) => docked.indexOf(w, docked.indexOf('<div className="lc-dask-acts">')));
  assert.ok(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1])), "the answers aren't Not this, Edit steps, Approve and start");
  assert.match(docked, /data-kind="accent" disabled=\{edit !== null && edit\.length === 0\} onClick=\{approve\}>\s*Approve and start/, "Approve and start isn't the one red button");
  // Edit steps reads Done editing until a step differs, then Undo edits.
  assert.match(plan, /const editWord = edit \? \(changed \? "Undo edits" : "Done editing"\) : "Edit steps";/);
  // Not this needs no words: the box's are sent with it when there are any.
  assert.match(plan, /const decline = \(\) => \(dock \? dock\.answer\(false, \{ note: dock\.box\.current\?\.take\(\) \}\)/);
  // A long plan scrolls inside the dock, so the box never leaves the foot.
  assert.equal(one(sheet("surfaces.css"), ".lc-dask-body.lc-dplan-body", "overflow-y"), "auto");
});

test("Effort is one track of exactly the levels its tool lists, with Ultracode as a switch beside it and no stop of its own", () => {
  // Claude Code's list for a model with extra high, as claude.ts builds it: its levels, then Ultracode and Ultrathink.
  const opus = [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }, { id: "high", label: "High" }, { id: "xhigh", label: "Extra high" }, { id: "max", label: "Max" }, { id: "ultracode", label: "Ultracode", extra: true }, { id: "ultrathink", label: "Ultrathink", extra: true }];
  const track = effortTrack(opus);
  assert.deepEqual(track.map((e) => e.id), ["low", "medium", "high", "xhigh", "max"], "the extras are stops of the track again");
  assert.deepEqual(effortShown(opus, "high", undefined), { at: 2, level: "high", extra: undefined, chosen: true });
  // Ultracode on stands the knob on Extra high, the level it runs at; any stop pressed is a level picked, which takes it off.
  assert.deepEqual(effortShown(opus, "ultracode", undefined), { at: 3, level: "xhigh", extra: "ultracode", chosen: false });
  assert.equal(pressStop(track, effortShown(opus, "ultracode", undefined), 3), "xhigh");
  assert.equal(releaseStop(track, effortShown(opus, "high", undefined), 2, 9, true), undefined, "a drag reaches a stop past Max");
  assert.equal(effortShown([], "high", undefined).at, -1, "a model of no levels shows a stop");
  const models = src("Models.tsx");
  for (const part of ["export function EffortPart(", "export function EffortLine("]) {
    const body = fn(models, part);
    assert.match(body, /const track = effortTrack\(list\);/, `${part} isn't one track`);
    assert.match(body, /\{ultra && <UltracodeSwitch /, `${part} has no Ultracode switch`);
  }
  // One line under the track says what the level does.
  assert.match(fn(models, "export function EffortLine("), /<p className="lc-pk-fl-say"/);
  // A model with no levels says it runs at its own default, with no track.
  assert.match(fn(models, "export function EffortLine("), /Its own default/);
});

test("Effort shows once, in the picker's foot: the model rows say no level", () => {
  const models = src("Models.tsx");
  assert.doesNotMatch(models, /effortWord/, "a model row still says its effort");
  assert.doesNotMatch(models, /effortWordOf/);
});

test("The effort track is today's solid slider at the board's size: 20 high, a flat 16 knob, a faint dot at each stop", () => {
  const css = sheet("models.css");
  assert.equal(one(css, ".lc-pk-slide", "height"), "var(--lc-pk-track, 20px)");
  assert.equal(one(css, ".lc-pk[data-side] .lc-pk-slide", "--lc-pk-track"), "26px", "the floating card's track isn't board SModelPick's");
  assert.equal(one(css, ".lc-pk-slide-fill", "background"), "var(--l-ink)", "the fill is no longer the solid slider's, in ink since the redesign");
  assert.equal(one(css, ".lc-pk-slide-knob", "width"), "calc(var(--lc-pk-track, 20px) - 4px)");
  assert.equal(one(css, ".lc-pk-slide-knob", "box-shadow"), undefined, "the knob still has a bevel");
  assert.equal(one(css, ".lc-pk-slide-stop::after", "height"), "2px", "a stop is still a tick, not a dot");
  assert.equal(one(css, ".lc-pk-fl", "min-height"), "28px");
  assert.equal(blocks(css, ".lc-pk-xr").length + blocks(css, ".lc-pk-fx").length, 0, "the old switches' rows are still drawn");
});

test("Two small tokens: trail tags, the plan's size and a step's answer are the app's Tag, inline code wears the tag's corner in 400, and an ask's main answer is its card's main button", () => {
  const tl = src("Timeline.tsx");
  assert.match(fn(tl, "function DidTags("), /<Tag key=\{t\} tone=\{bad\(i\) \? "danger" : "neutral"\} className="lc-trail-tag">/, "the folded line's tags are a pill of their own");
  assert.match(fn(tl, "function StepRow("), /<Tag key=\{t\} tone="muted" className="lc-wk-tag">/);
  assert.match(fn(tl, "export function Proposal("), /const size = \(\s*<Tag>/, "the plan's size is a pill with a ring");
  const surfaces = sheet("surfaces.css");
  assert.equal(one(surfaces, ".lc-badge.lc-trail-tag", "border-radius"), undefined, "the trail tag overrides the tag's corner");
  assert.equal(one(surfaces, ".lc-trail-tags", "gap"), "4px");
  const app = sheet("app.css");
  assert.equal(one(app, ".lc-md :where(:not(pre)) > code", "border-radius"), "var(--lc-r-tag)");
  assert.equal(one(app, ".lc-md :where(:not(pre)) > code", "font"), "400 13px/1 var(--l-font-mono)", "inline code is set bolder than the words round it");
  // The card's one main button is the app's own kind, which the card over the box draws in ink so that Send alone is red there
  // (session-page.css .lc-dock, the redesign); where the ask is still a row of the box it is red, as before.
  const ask = src("Ask.tsx");
  assert.doesNotMatch(ask, /data-kind="primary"|"data-kind": "primary"/, "an answer on the box is still the inverted ink");
  assert.match(ask, /data-kind="accent" \{\.\.\.press\(answers\[0\]\)\}>\s*\{letter\(0\)\}\s*\{yes\}/);
  assert.equal(one(sheet("session-page.css"), ".lc-dock", "--lc-act"), "var(--l-ink)");
});

test("The design card has one row of actions, each with its icon: Open in the panel only while the panel shows something else, and Build it only while the panel is shut", () => {
  const card = fn(src("Design.tsx"), "export function DesignCard(");
  assert.match(card, /const inPanel = dock\.open && !dock\.panes\.some\(\(p\) => p\.tab === "design"\);/);
  assert.match(card, /const toBuild = thread && !dock\.open && \(/, "Build it shows while the panel's foot has it");
  assert.match(card, /<I\.expand size=\{14\} \/> Show it here/, "Show it here has no icon");
  assert.match(card, /<I\.shrink size=\{14\} \/> Back to a card/, "Back to a card has no icon");
  assert.match(card, /<I\.external size=\{14\} \/> Open in Liner Design/);
  assert.equal((card.match(/Open in Liner Design/g) ?? []).length, 1, "Open in Liner Design is written twice");
  assert.equal((card.match(/> Build it/g) ?? []).length, 1, "Build it is written twice");
  // The dock the card reads is the session's own, watched (Surfaces.tsx).
  assert.match(src("Surfaces.tsx"), /export function useKeptDock\(threadId: string\): DockState/);
});

test("The context meter opens a pop-up over the box, so the chat never moves, instead of docking the session's details", () => {
  const composer = src("Composer.tsx");
  const under = composer.slice(composer.indexOf("const under = "), composer.indexOf("const ready = Boolean(text"));
  assert.doesNotMatch(under, /showDetails\(\{ context: true \}\)/, "the meter still docks the session's details");
  const pop = src("ContextPop.tsx");
  assert.match(pop, /<Pop label=\{`\$\{said\}\. What fills it, and Compact now`\} [^\n]*side="top" align="end"/);
  assert.match(pop, /rpc\("thread\.info", \{ id: thread\.id \}\)/, "the pop-up's figures aren't the tool's own");
});

test("The message box, with an ask docked in it, is one card of the box's corner, and the ask has no corner of its own", () => {
  assert.equal(one(sheet("app.css"), ".lc-tray", "border-radius"), "var(--lc-r-box)");
  assert.equal(one(sheet("app.css"), ".lc-card", "border-radius"), undefined, "the field inside the card is a card of its own again");
  assert.equal(one(sheet("surfaces.css"), ".lc-dask", "border-radius"), undefined, "the docked ask is a card of its own again");
});

test("Every hairline in the chat's own sheets is an inset 0.5px shadow, never a 0.5px border that a newer Chromium draws a pixel wide", () => {
  for (const f of ["timeline.css", "crew.css", "models.css"]) assert.doesNotMatch(sheet(f), /\b0?\.5px solid/, `${f} still draws a 0.5px border`);
  const app = sheet("app.css");
  assert.equal(one(app, ".lc-thread .l-md.lc-md hr", "box-shadow"), "inset 0 -0.5px 0 var(--lc-hair)");
  assert.equal(one(app, ".lc-thread .l-md.lc-md .l-md-table td + td", "box-shadow"), "inset 0 -0.5px 0 var(--lc-hair), inset 0.5px 0 0 var(--lc-hair)");
});

test("A line's tags that can't all fit end in a \"+2\" tag naming the rest, never a tag cut mid-word", () => {
  // Read 2 (44), Searched 1 (64), Edited 1 (52), Ran 1 (40), 4 apart; a "+2" tag is 24.
  const widths = [44, 64, 52, 40];
  assert.equal(tagsThatFit(widths, 400, 4, 24), 4, "all four fit and still a +N is drawn");
  assert.equal(tagsThatFit(widths, 44 + 4 + 64 + 4 + 52 + 4 + 40, 4, 24), 4, "four that fit exactly lose one");
  // Short of room: as many as leave room for the +N after them.
  assert.equal(tagsThatFit(widths, 150, 4, 24), 2, "the tags kept leave no room for +2");
  assert.equal(tagsThatFit(widths, 72, 4, 24), 1);
  assert.equal(tagsThatFit(widths, 71, 4, 24), 0);
  assert.equal(tagsThatFit(widths, 40, 4, 24), 0, "a tag is kept that can't fit whole beside the +N");
  assert.equal(tagsThatFit([], 0, 4, 24), 0);
  const tl = src("Timeline.tsx");
  const tags = fn(tl, "function DidTags(");
  assert.match(tags, /setFit\(tagsThatFit\(widths, el\.clientWidth, 4, more\)\);/, "the tags shown aren't the ones that fit");
  assert.match(tags, /title=\{rest\.join\(", "\)\}[^\n]*>\s*\+\{rest\.length\}/, "the +N tag doesn't name the rest on its tooltip");
  assert.match(tags, /<Tag tone=/, "the +N is not the app's one tag");
  // Both lines that carry tags use it: the folded line and the live line.
  assert.match(fn(tl, "function Summary("), /<DidTags tags=\{tags\} failed=\{failed\} \/>/);
  assert.match(fn(tl, "function Live("), /<DidTags tags=\{tags\} failed=\{failed\} className="lc-ll-tags" \/>/);
  const css = sheet("surfaces.css");
  assert.equal(one(css, ".lc-trail-tags", "flex"), "1 1 0", "the tags don't take the room the words leave, so there is nothing to measure");
  assert.equal(one(css, ".lc-trail-measure", "visibility"), "hidden");
});
